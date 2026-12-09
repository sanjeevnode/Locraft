import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { defaultOptions, withoutSecrets, type Options } from '@/engines/kit';
import { textEngineFor, type TextEngine, type TextResult } from '@/engines/text';
import { loadTextEngine } from '@/engines/more';
import { Loading } from '@/components/ui/PaperStack';
import { useEngine } from './useEngine';
import { downloadBlob } from '@/lib/download';
import { recordUse, repeatOptions } from '@/lib/history';
import { useHandoff } from '@/lib/handoff';
import { formatBytes } from '@/lib/format';
import { Field } from './Field';
import { JsonTree } from './JsonTree';
import { ResultPreview } from './ResultPreview';
import { ContinueWith } from './ContinueWith';

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function InputPanel({ label, value, onChange, engine, sample }: { label: string; value: string; onChange: (v: string) => void; engine: TextEngine; sample?: string }) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // Text typed before the page's script started is still in the box: take it.
  useEffect(() => {
    const v = areaRef.current?.value;
    if (v && !value) onChange(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const openFile = async (file: File | undefined) => { if (file) onChange(await file.text()); };
  return (
    <section className="panel">
      <div className="panel__head">
        <label className="panel__title" htmlFor={id}>{label}</label>
        <div className="panel__actions">
          {sample && !value && <Button size="sm" variant="ghost" onClick={() => onChange(sample)}>Try an example</Button>}
          <Button size="sm" variant="ghost" icon="upload" onClick={() => fileRef.current?.click()}>Open file</Button>
          {value && <Button size="sm" variant="ghost" onClick={() => onChange('')}>Clear</Button>}
        </div>
      </div>
      <textarea
        id={id} ref={areaRef} className="textarea" value={value} placeholder={engine.placeholder} spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); openFile(f); } }}
      />
      <input ref={fileRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept={engine.accept ?? '.txt,text/*'} onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ''; }} />
    </section>
  );
}

const TABLE_LIMIT = 500;
// A cell that reads as a number or amount ("1,234.50", "-3%", "$12", "5:00") is right-aligned with its column.
const NUMERIC = /^[−+-]?[$€£₹¥]?\d[\d,.:\s]*(%|[a-z]{0,3})?$/i;

/** Tab-separated results (schedules, splits, tables of values) shown as a table. Copy and Download still give the TSV. */
function TsvTable({ text, labelledBy }: { text: string; labelledBy: string }) {
  const [head = [], ...body] = text.replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
  const shown = body.slice(0, TABLE_LIMIT);
  const numeric = head.map((_, c) => shown.length > 0 && shown.every((r) => !r[c] || NUMERIC.test(r[c].trim())));
  return (
    <>
      <div className="result-table" role="region" aria-labelledby={labelledBy} tabIndex={0}>
        <table>
          <thead><tr>{head.map((h, c) => <th key={c} scope="col" className={numeric[c] ? 'num' : undefined}>{h}</th>)}</tr></thead>
          <tbody>{shown.map((r, i) => <tr key={i}>{head.map((_, c) => <td key={c} className={numeric[c] ? 'num' : undefined}>{r[c] ?? ''}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {body.length > TABLE_LIMIT ? <p className="result-table__more">Showing the first {TABLE_LIMIT} of {body.length.toLocaleString('en-US')} rows. Copy or download to get them all.</p> : null}
    </>
  );
}

/** Text and developer tools: live input → result, entirely in this tab. */
export default function TextRunner({ slug, name }: { slug: string; name: string }) {
  const engine = useEngine(slug, textEngineFor, loadTextEngine);
  if (engine === undefined) return <Loading label={`Opening ${name}`} />;
  if (!engine) return <Alert tone="info" title="Coming soon">This tool is not ready yet.</Alert>;
  return <TextTool slug={slug} name={name} engine={engine} />;
}

function TextTool({ slug, name, engine }: { slug: string; name: string; engine: TextEngine }) {
  const [options, setOptions] = useState<Options>(() => (engine ? defaultOptions(engine) : {}));
  const [input, setInput] = useState('');
  const [second, setSecond] = useState('');
  const [result, setResult] = useState<TextResult>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const recorded = useRef(false);
  useEffect(() => { const o = repeatOptions(); if (o) setOptions((cur) => ({ ...cur, ...o })); }, []);
  // Opened with a file from the home page or another tool: its text becomes the input.
  useHandoff((files) => { files[0]?.text().then(setInput).catch(() => {}); });
  const outputId = useId();

  useEffect(() => {
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await engine.run(input, options, second);
        if (id === seq.current) setResult(r);
        // Count a use once per visit, when something real came out (not for an empty box).
        if (!recorded.current && (input.trim() || engine.input === 'none') && (r.output || r.file || r.stats || r.diff || r.tree !== undefined) && r.message?.tone !== 'danger') {
          recorded.current = true;
          setTimeout(() => recordUse(slug, 0, withoutSecrets(engine.options, options)), 0);
        }
      } catch (e) {
        if (id === seq.current) setResult({ message: { tone: 'danger', title: 'Something went wrong', text: String((e as Error)?.message || e) } });
      }
    }, engine.input === 'none' ? 0 : 160);
    return () => clearTimeout(t);
  }, [engine, input, second, options, nonce]);


  const flash = (key: string) => { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500); };
  const hasResult = result.output !== undefined || result.stats || result.rows || result.message || result.file || result.diff || result.tree !== undefined;
  const pair = engine.input === 'pair';
  const [label1, label2] = engine.labels ?? ['Original', 'Changed'];

  return (
    <div className={['text-runner', engine.input === 'none' ? 'text-runner--generator' : '', engine.live ? 'text-runner--calc' : ''].join(' ')}>
      {engine.options.length > 0 && (
        <div className="text-options" aria-label={`${name} settings`}>
          {engine.options.filter((o) => !o.when || o.when(options)).map((spec) => (
            <Field key={spec.id} spec={spec} value={options[spec.id]} onChange={(v) => setOptions((o) => ({ ...o, [spec.id]: v }))} />
          ))}
          {engine.input === 'none' && !engine.live && <div className="text-options__action"><Button variant="primary" icon="sparkle" onClick={() => setNonce((n) => n + 1)}>{engine.action ?? 'Generate'}</Button></div>}
        </div>
      )}

      <div className={['text-panels', pair ? 'text-panels--pair' : ''].join(' ')}>
        {engine.input !== 'none' && <InputPanel label={pair ? label1 : 'Input'} value={input} onChange={setInput} engine={engine} sample={engine.sample} />}
        {pair && <InputPanel label={label2} value={second} onChange={setSecond} engine={engine} sample={!input && !second ? undefined : engine.sample2} />}

        <section className="panel panel--result" aria-live="polite">
          <div className="panel__head">
            <span className="panel__title" id={outputId}>Result</span>
            {result.output ? (
              <div className="panel__actions">
                <Button size="sm" variant="secondary" icon={copied === 'out' ? 'check' : 'copy'} onClick={async () => { if (await copy(result.output!)) flash('out'); }}>{copied === 'out' ? 'Copied' : 'Copy'}</Button>
                <Button size="sm" variant="ghost" icon="download" onClick={() => downloadBlob(new Blob([result.output!], { type: 'text/plain;charset=utf-8' }), result.outputName ?? 'result.txt')}>Download</Button>
              </div>
            ) : null}
          </div>
          {result.message ? <Alert tone={result.message.tone} title={result.message.title}>{result.message.text}</Alert> : null}
          {result.file ? (
            <div className="result-file">
              {result.file.blob.type.startsWith('image/') ? <ResultPreview blob={result.file.blob} name={result.file.name} as="image" /> : null}
              <div className="preview__actions">
                <span className="preview__name">{result.file.name} · {formatBytes(result.file.blob.size)}</span>
                <Button variant="primary" icon="download" onClick={() => downloadBlob(result.file!.blob, result.file!.name)}>Download</Button>
              </div>
            </div>
          ) : null}
          {result.swatch ? <div className="swatch" style={{ background: result.swatch }} role="img" aria-label="Colour preview" /> : null}
          {result.stats ? (
            <dl className="stats">
              {result.stats.map(([k, v]) => <div key={k} className="stat"><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          ) : null}
          {result.rows ? (
            <div className="kv">
              {result.rows.map(([k, v], i) => (
                <div key={`${k}-${i}`} className="kv__row">
                  <span className="kv__key">{k}</span>
                  <code className="kv__value">{v}</code>
                  <IconButton size="sm" icon={copied === `r${i}` ? 'check' : 'copy'} label={`Copy ${k}`} onClick={async () => { if (await copy(v)) flash(`r${i}`); }} />
                </div>
              ))}
            </div>
          ) : null}
          {result.diff ? (
            <pre className={['diff', result.diff.lines ? 'diff--lines' : ''].join(' ')} aria-label="Differences">
              {result.diff.parts.map((p, i) => (p.added ? <ins key={i}>{p.value}</ins> : p.removed ? <del key={i}>{p.value}</del> : <span key={i}>{p.value}</span>))}
            </pre>
          ) : null}
          {result.tree !== undefined ? <JsonTree value={result.tree} /> : null}
          {result.output !== undefined ? (result.outputName?.endsWith('.tsv') && result.output.includes('\t')
            ? <TsvTable text={result.output} labelledBy={outputId} />
            : <textarea className="textarea textarea--mono" readOnly value={result.output} aria-labelledby={outputId} spellCheck={false} />) : null}
          {result.file ? <ContinueWith slug={slug} results={[result.file]} /> : result.output ? <ContinueWith slug={slug} results={[{ blob: new Blob([result.output], { type: 'text/plain' }), name: result.outputName ?? 'result.txt' }]} /> : null}
          {!hasResult ? <p className="panel__empty"><Icon name="sparkle" size={16} />{engine.live ? 'Fill in the numbers above. The result appears here.' : engine.input === 'none' ? 'Press Generate.' : pair ? 'Paste both texts. The differences appear here.' : 'The result appears here as you type.'}</p> : null}
        </section>
      </div>
      <p className="runner__note"><Icon name="shield" size={16} />Nothing you type leaves this tab</p>
    </div>
  );
}
