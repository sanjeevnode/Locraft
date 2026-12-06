import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { defaultOptions, type Options } from '@/engines';
import { textEngineFor, type TextResult } from '@/engines/text';
import { downloadBlob } from '@/lib/download';
import { Field } from './Field';

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Text and developer tools: live input → result, entirely in this tab. */
export default function TextRunner({ slug, name }: { slug: string; name: string }) {
  const engine = useMemo(() => textEngineFor(slug), [slug]);
  const [options, setOptions] = useState<Options>(() => (engine ? defaultOptions(engine) : {}));
  const [input, setInput] = useState('');
  const [result, setResult] = useState<TextResult>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const outputId = useId();

  useEffect(() => {
    if (!engine) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await engine.run(input, options);
        if (id === seq.current) setResult(r);
      } catch (e) {
        if (id === seq.current) setResult({ message: { tone: 'danger', title: 'Something went wrong', text: String((e as Error)?.message || e) } });
      }
    }, engine.input === 'none' ? 0 : 120);
    return () => clearTimeout(t);
  }, [engine, input, options, nonce]);

  if (!engine) return <Alert tone="info" title="Coming soon">This tool is not ready yet.</Alert>;

  const flash = (key: string) => { setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500); };
  const openFile = async (file: File | undefined) => { if (file) setInput(await file.text()); };
  const hasResult = result.output !== undefined || result.stats || result.rows || result.message;

  return (
    <div className={['text-runner', engine.input === 'none' ? 'text-runner--generator' : ''].join(' ')}>
      {engine.options.length > 0 && (
        <div className="text-options" aria-label={`${name} settings`}>
          {engine.options.map((spec) => (
            <Field key={spec.id} spec={spec} value={options[spec.id]} onChange={(v) => setOptions((o) => ({ ...o, [spec.id]: v }))} />
          ))}
          {engine.input === 'none' && <div className="text-options__action"><Button variant="primary" icon="sparkle" onClick={() => setNonce((n) => n + 1)}>{engine.action ?? 'Generate'}</Button></div>}
        </div>
      )}

      <div className="text-panels">
        {engine.input === 'text' && (
          <section className="panel">
            <div className="panel__head">
              <label className="panel__title" htmlFor={inputId}>Input</label>
              <div className="panel__actions">
                {engine.sample && !input && <Button size="sm" variant="ghost" onClick={() => setInput(engine.sample!)}>Try an example</Button>}
                <Button size="sm" variant="ghost" icon="upload" onClick={() => fileRef.current?.click()}>Open file</Button>
                {input && <Button size="sm" variant="ghost" onClick={() => setInput('')}>Clear</Button>}
              </div>
            </div>
            <textarea
              id={inputId} className="textarea" value={input} placeholder={engine.placeholder} spellCheck={false}
              onChange={(e) => setInput(e.target.value)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); openFile(f); } }}
            />
            <input ref={fileRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept={engine.accept ?? '.txt,text/*'} onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ''; }} />
          </section>
        )}

        <section className="panel" aria-live="polite">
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
          {result.output !== undefined ? <textarea className="textarea textarea--mono" readOnly value={result.output} aria-labelledby={outputId} spellCheck={false} /> : null}
          {!hasResult ? <p className="panel__empty"><Icon name="sparkle" size={16} />{engine.input === 'none' ? 'Press Generate.' : 'The result appears here as you type.'}</p> : null}
        </section>
      </div>
      <p className="runner__note"><Icon name="shield" size={16} />Runs in this tab. Nothing you type is sent anywhere.</p>
    </div>
  );
}
