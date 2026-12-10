import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import { ErrorNote, Workbench } from '@/components/custom/shared';
import { ACCEPT, rng, seg, tog, txt, type Options } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { baseName, formatBytes } from '@/lib/format';
import { CHARSETS, asciiHtml, asciiRuns, rampFor, toAscii } from '@/engines/more/lib/image-effects-ascii';
import { useOnce, usePicture } from '@/engines/more/lib/image-effects-ui';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-effects.css?inline';

const OPTIONS = [
  rng('columns', 'Width in characters', 20, 300, 100, '', 2),
  seg('charset', 'Characters', 'standard', [...Object.entries(CHARSETS).map(([k, v]) => [k, v[0]] as [string, string]), ['custom', 'Your own']]),
  txt('custom', 'Your characters, darkest first', '#*+-. ', 'e.g. #*+-. ', (o) => o.charset === 'custom', true),
  tog('invert', 'Light text on dark', false),
  tog('colour', 'Show colours', false),
];
const DEFAULTS: Options = Object.fromEntries(OPTIONS.map((s) => [s.id, s.default]));

// The preview shows the same paper as the saved page: white, or black for light text.
const PAGE_LIGHT = { background: '#ffffff', color: '#111111' };
const PAGE_DARK = { background: '#000000', color: '#f2f2f2' };

export default function ImageToAsciiArt({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { pic, error, loading } = usePicture(file, 1600);
  const [o, setO] = useState<Options>(DEFAULTS);
  const [copied, setCopied] = useState<'ok' | 'blocked' | null>(null);
  const [fontSize, setFontSize] = useState(8);
  const boxRef = useRef<HTMLDivElement>(null);
  const once = useOnce();

  const customBad = o.charset === 'custom' && !rampFor({ charset: 'custom', custom: String(o.custom) });
  const art = useMemo(() => (pic ? toAscii(pic.img, { columns: Number(o.columns), charset: customBad ? 'standard' : String(o.charset), custom: String(o.custom), invert: Boolean(o.invert) }) : null), [pic, o.columns, o.charset, o.custom, o.invert, customBad]);
  const text = art ? art.lines.join('\n') : '';
  const html = useMemo(() => (art ? asciiHtml(art, Boolean(o.invert), file ? `${baseName(file.name)}, ASCII art` : 'ASCII art') : ''), [art, o.invert, file]);
  // The coloured preview is built as React elements (never as markup), so typed characters stay plain text.
  const runs = useMemo(() => (art && o.colour ? asciiRuns(art) : []), [art, o.colour]);
  const cols = art?.columns ?? 100;

  // Fit the characters to the width of the box: a monospaced character is about 0.6 of the font size wide.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth - 32;
      setFontSize(Math.max(2, Math.min(14, Math.floor((w / (cols * 0.6)) * 10) / 10)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cols, pic]);

  const open = (f: File | null) => { setFile(f); setCopied(null); once.reset(); };
  const used = () => once.run(() => recordUse(slug, 1, {}));
  const save = (kind: 'txt' | 'html') => {
    if (!file || !art) return;
    const blob = kind === 'txt' ? new Blob([`${text}\n`], { type: 'text/plain;charset=utf-8' }) : new Blob([html], { type: 'text/html;charset=utf-8' });
    downloadBlob(blob, `${baseName(file.name)}-ascii.${kind}`);
    used();
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied('ok'); used(); } catch { setCopied('blocked'); }
    setTimeout(() => setCopied(null), 1800);
  };

  const dark = Boolean(o.invert);
  return (
    <>
      <style>{css}</style>
      <Workbench
        label={name}
        file={file}
        onFile={open}
        accept={ACCEPT.IMAGES.label}
        acceptTypes={ACCEPT.IMAGES.types}
        dropTitle="Drop a picture to turn into text"
        dropHint="Draws it with characters you can copy, or save as a text file or a coloured web page."
        meta={pic ? `${pic.width} × ${pic.height} px, ${formatBytes(file?.size ?? 0)}` : undefined}
        loading={loading}
      >
        <ErrorNote text={error} />
        {pic && art ? (
          <div className="ascii">
            <section className="fx__panel ascii__panel" aria-label="ASCII art settings">
              {OPTIONS.filter((s) => !s.when || s.when(o)).map((spec) => (
                <Field key={spec.id} spec={spec} value={o[spec.id]} onChange={(v) => setO((cur) => ({ ...cur, [spec.id]: v }))} />
              ))}
              {customBad ? <p className="ascii__warn" role="alert">Type at least two characters. Until then the standard set is used.</p> : null}
            </section>
            <div className="ascii__result">
              <div className="ascii__bar">
                <p className="ascii__size">{art.columns} × {art.rows} characters</p>
                <div className="ascii__actions">
                  <Button size="sm" variant="secondary" icon={copied === 'ok' ? 'check' : 'copy'} onClick={copy}>{copied === 'ok' ? 'Copied' : 'Copy text'}</Button>
                  <Button size="sm" variant="secondary" icon="download" onClick={() => save('txt')}>Download TXT</Button>
                  <Button size="sm" variant="primary" icon="download" onClick={() => save('html')}>Download HTML</Button>
                </div>
              </div>
              {copied === 'blocked' ? <Alert tone="warning" title="Copying was blocked">Select the text below and copy it with your keyboard instead.</Alert> : null}
              <div ref={boxRef} className={['ascii__box', dark ? 'ascii__box--dark' : ''].join(' ')} style={dark ? PAGE_DARK : PAGE_LIGHT}>
                {o.colour
                  ? (
                    <pre className="ascii__out" style={{ fontSize, lineHeight: `${fontSize * 1.2}px` }} aria-label="ASCII art in colour" tabIndex={0}>
                      {runs.map((line, r) => <Fragment key={r}>{line.map((run, i) => (run.colour ? <span key={i} style={{ color: run.colour }}>{run.text}</span> : run.text))}{'\n'}</Fragment>)}
                    </pre>
                  )
                  : <pre className="ascii__out" style={{ fontSize, lineHeight: `${fontSize * 1.2}px` }} aria-label="ASCII art" tabIndex={0}>{text}</pre>}
              </div>
              <p className="ascii__note">The text file has no colours. The HTML page keeps them{dark ? ', on a black background' : ''}.</p>
            </div>
          </div>
        ) : null}
      </Workbench>
    </>
  );
}
