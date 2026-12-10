// Shared React parts of the business document editors: form fields, the sender's details (with the optional
// "remember on this device"), the logo, the live preview drawn from the same sheet as the PDF, and the download
// and print actions. Only the hands-on components in src/components/custom/more/ load this.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { recordUse } from '@/lib/history';
import {
  CURRENCIES, DATE_STYLES, NUMBER_STYLES, emptyParty, pdfSafe, type DateStyle, type Logo, type NumberStyle, type PageSize, type Party, type Sheet,
} from './business-docs';
import css from '@/components/custom/more/business-docs.css?inline';

export { css as businessDocsCss };

// ---------- small form controls (the site's own field styles) ----------

export function TextInput({ label, value, onChange, type = 'text', placeholder, wide, mode, hint, max = 200, list, labelHidden }: {
  label: string; value: string; onChange: (v: string) => void; type?: 'text' | 'date' | 'email' | 'tel'; placeholder?: string; wide?: boolean;
  mode?: 'decimal' | 'text'; hint?: string; max?: number; list?: string; labelHidden?: boolean;
}) {
  const id = useId();
  return (
    <div className={['field', wide ? 'bd-wide' : ''].join(' ')}>
      <label className={labelHidden ? 'lc-sr' : 'field__label'} htmlFor={id}>{label}</label>
      <input id={id} className="textfield" type={type} value={value} placeholder={placeholder} inputMode={mode} maxLength={max} list={list}
        autoComplete="off" spellCheck={type === 'text' && mode !== 'decimal' ? undefined : false} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined} />
      {hint ? <span className="bd-hint" id={`${id}-hint`}>{hint}</span> : null}
    </div>
  );
}

export function AreaInput({ label, value, onChange, placeholder, rows = 3, max = 2000 }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; max?: number }) {
  const id = useId();
  return (
    <div className="field bd-wide">
      <label className="field__label" htmlFor={id}>{label}</label>
      <textarea id={id} className="textfield textfield--area" rows={rows} value={value} placeholder={placeholder} maxLength={max} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function SelectInput<T extends string>({ label, value, onChange, options, wide }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; wide?: boolean }) {
  const id = useId();
  return (
    <div className={['field', wide ? 'bd-wide' : ''].join(' ')}>
      <label className="field__label" htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

export function Segmented<T extends string>({ label, value, onChange, options, wide }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][]; wide?: boolean }) {
  const id = useId();
  return (
    <div className={['field', wide ? 'bd-wide' : ''].join(' ')}>
      <span className="field__label" id={id}>{label}</span>
      <div className="seg" role="radiogroup" aria-labelledby={id} onKeyDown={(e) => {
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const i = Math.max(0, options.findIndex(([v]) => v === value));
        const next = (i + dir + options.length) % options.length;
        onChange(options[next][0]);
        (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
      }}>
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={value === v ? 0 : -1} className={value === v ? 'on' : undefined} onClick={() => onChange(v)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint, wide = true }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; wide?: boolean }) {
  const id = useId();
  return (
    <div className={['bd-switch', wide ? 'bd-wide' : ''].join(' ')}>
      <span className="bd-switch__text">
        <span className="field__label" id={id}>{label}</span>
        {hint ? <span className="bd-hint">{hint}</span> : null}
      </span>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} className="switch" onClick={() => onChange(!checked)} />
    </div>
  );
}

export function Card({ title, children, actions, id }: { title: string; children: ReactNode; actions?: ReactNode; id?: string }) {
  const hid = useId();
  return (
    <section className="bd-card" aria-labelledby={hid} id={id}>
      <div className="bd-card__head">
        <h2 className="bd-card__title" id={hid}>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

// ---------- the sender: remembered on this device only if asked ----------

const SENDER_KEY = 'locraft-business-sender';
export function readSender(): Party | null {
  try {
    const v = JSON.parse(localStorage.getItem(SENDER_KEY) || 'null');
    if (!v || typeof v !== 'object') return null;
    const p = emptyParty();
    for (const k of Object.keys(p) as (keyof Party)[]) if (typeof v[k] === 'string') p[k] = v[k].slice(0, 2000);
    return p;
  } catch { return null; }
}

/**
 * The sender's details, kept in localStorage only while "Remember" is on. Nothing else about a document is stored:
 * not the client, the items, the numbers or the logo.
 */
export function useSender(from: Party, setFrom: (p: Party) => void) {
  const [remember, setRemember] = useState(false);
  const loaded = useRef(false);
  useEffect(() => {
    const saved = readSender();
    if (saved) { setFrom(saved); setRemember(true); }
    loaded.current = true;
    // Only once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loaded.current || !remember) return;
    try { localStorage.setItem(SENDER_KEY, JSON.stringify(from)); } catch { /* storage full or blocked */ }
  }, [from, remember]);
  const forget = useCallback(() => {
    try { localStorage.removeItem(SENDER_KEY); } catch { /* blocked */ }
    setRemember(false);
  }, []);
  const toggle = useCallback((on: boolean) => { if (on) setRemember(true); else forget(); }, [forget]);
  return { remember, toggle, forget };
}

export function PartyFields({ value, onChange, taxLabel, prefix, short }: { value: Party; onChange: (p: Party) => void; taxLabel: string; prefix: string; short?: boolean }) {
  const set = (k: keyof Party) => (v: string) => onChange({ ...value, [k]: v });
  return (
    <div className="bd-grid">
      <TextInput label={`${prefix} name`} value={value.name} onChange={set('name')} wide max={120} />
      <AreaInput label={`${prefix} address`} value={value.address} onChange={set('address')} rows={short ? 2 : 3} max={600} />
      {short ? null : <>
        <TextInput label={`${prefix} email`} type="email" value={value.email} onChange={set('email')} max={160} />
        <TextInput label={`${prefix} phone`} type="tel" value={value.phone} onChange={set('phone')} max={60} />
        <TextInput label={`${prefix} ${taxLabel}`} value={value.taxId} onChange={set('taxId')} wide max={60} />
      </>}
    </div>
  );
}

export function SenderCard({ title, value, onChange, taxLabel, logo, onLogo, prefix = 'Your' }: { title: string; value: Party; onChange: (p: Party) => void; taxLabel: string; logo: Logo | null; onLogo: (l: Logo | null) => void; prefix?: string }) {
  const { remember, toggle, forget } = useSender(value, onChange);
  return (
    <Card title={title}>
      <PartyFields value={value} onChange={onChange} taxLabel={taxLabel} prefix={prefix} />
      <LogoField logo={logo} onLogo={onLogo} />
      <div className="bd-remember">
        <Toggle label="Remember my business details on this device" checked={remember} onChange={toggle}
          hint="Keeps only the name, address, email, phone and tax ID in this browser. The logo and everything else are not stored." />
        {remember ? <Button variant="ghost" size="sm" onClick={forget}>Forget my details</Button> : null}
      </div>
    </Card>
  );
}

// ---------- the logo: kept in memory only ----------

const LOGO_MAX = 800;
export async function readLogo(file: File): Promise<Logo> {
  if (file.size > 15 * 1024 * 1024) throw new Error('This image is larger than 15 MB. Choose a smaller logo.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 300, h0 = img.naturalHeight || 150;
    const k = Math.min(1, LOGO_MAX / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('This browser cannot read the image.');
    const jpg = /jpe?g/i.test(file.type);
    if (jpg) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: c.toDataURL(jpg ? 'image/jpeg' : 'image/png', 0.9), kind: jpg ? 'jpg' : 'png', w, h };
  } catch (e) {
    throw new Error(e instanceof Error && /15 MB|cannot read/.test(e.message) ? e.message : 'This file could not be opened as an image. Use PNG, JPG, WebP or SVG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LogoField({ logo, onLogo }: { logo: Logo | null; onLogo: (l: Logo | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const id = useId();
  return (
    <div className="bd-logo">
      <span className="field__label" id={id}>Logo</span>
      <div className="bd-logo__row">
        {logo ? <img className="bd-logo__img" src={logo.dataUrl} alt="Your logo" /> : <span className="bd-hint">PNG, JPG, WebP or SVG. It stays in this tab and goes into the PDF.</span>}
        <div className="bd-logo__actions">
          <Button variant="secondary" size="sm" icon="upload" onClick={() => input.current?.click()} aria-describedby={id}>{logo ? 'Change logo' : 'Add a logo'}</Button>
          {logo ? <Button variant="ghost" size="sm" onClick={() => onLogo(null)}>Remove logo</Button> : null}
        </div>
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" className="lc-sr" tabIndex={-1} aria-label="Logo image" data-testid="logo-input"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try { setError(''); onLogo(await readLogo(f)); } catch (err) { setError(err instanceof Error ? err.message : 'This image could not be opened.'); }
        }} />
      {error ? <Alert tone="danger" title="Could not use this logo">{error}</Alert> : null}
    </div>
  );
}

// ---------- money settings shared by the editors ----------

export const CURRENCY_OPTIONS: [string, string][] = CURRENCIES.map((c) => [c.code, `${c.code}, ${c.name}`]);
export const PAGE_OPTIONS: [PageSize, string][] = [['a4', 'A4'], ['letter', 'US Letter'], ['a5', 'A5']];
export const NUMBER_OPTIONS = NUMBER_STYLES as [NumberStyle, string][];
export const DATE_OPTIONS = DATE_STYLES as [DateStyle, string][];

// ---------- the preview ----------

const PAGE_PX: Record<PageSize, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792], a5: [419.53, 595.28] };

/** The document as HTML, with the PDF's sizes (one CSS pixel per point), fonts and layout. */
export function Paper({ sheet, paperRef }: { sheet: Sheet; paperRef?: React.Ref<HTMLDivElement> }) {
  const [w, h] = PAGE_PX[sheet.page] ?? PAGE_PX.a4;
  const style = { '--bd-w': `${w}px`, '--bd-h': `${h}px`, '--bd-accent': /^#[0-9a-f]{6}$/i.test(sheet.accent) ? sheet.accent : '#3d3553' } as CSSProperties;
  const blocks = sheet.blocks.length;
  return (
    <div className={['bd-paper', sheet.compact ? 'bd-paper--compact' : ''].join(' ')} style={style} ref={paperRef} data-page={sheet.page}>
      <header className="bd-p-head">
        <div className="bd-p-from">
          {sheet.logo ? <img className="bd-p-logo" src={sheet.logo.dataUrl} alt="" /> : null}
          {sheet.from.name ? <p className="bd-p-name">{sheet.from.name}</p> : <p className="bd-p-name bd-p-ph">Your business</p>}
          {sheet.from.lines.map((l, i) => <p key={i} className="bd-p-muted">{l}</p>)}
        </div>
        <div className="bd-p-titlebox">
          <h3 className="bd-p-title">{sheet.title}</h3>
          <dl className="bd-p-meta">
            {sheet.meta.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
      </header>
      {blocks ? (
        <div className={['bd-p-blocks', blocks > 2 ? 'bd-p-blocks--3' : ''].join(' ')}>
          {sheet.blocks.map((b) => (
            <div key={b.label} className="bd-p-block">
              <p className="bd-p-label">{b.label}</p>
              {b.name ? <p className="bd-p-strong">{b.name}</p> : null}
              {b.lines.map((l, i) => <p key={i}>{l}</p>)}
            </div>
          ))}
        </div>
      ) : null}
      {sheet.highlight ? <div className="bd-p-highlight"><span>{sheet.highlight[0]}</span><strong>{sheet.highlight[1]}</strong></div> : null}
      <table className="bd-p-table">
        <colgroup>{sheet.cols.map((c, i) => <col key={i} style={c.width ? { width: `${c.width}px` } : undefined} />)}</colgroup>
        <thead><tr>{sheet.cols.map((c, i) => <th key={i} className={c.align === 'right' ? 'r' : undefined} scope="col">{c.label}</th>)}</tr></thead>
        <tbody>
          {sheet.rows.length ? sheet.rows.map((r, i) => (
            <tr key={i}>{r.map((t, j) => <td key={j} className={sheet.cols[j]?.align === 'right' ? 'r' : undefined}>{t}</td>)}</tr>
          )) : <tr><td colSpan={sheet.cols.length} className="bd-p-muted">No items yet</td></tr>}
        </tbody>
      </table>
      <div className="bd-p-sum">
        <div className="bd-p-words">
          {sheet.words ? <><p className="bd-p-label">Amount in words</p><p>{sheet.words}</p></> : null}
        </div>
        <dl className="bd-p-totals">
          {sheet.totals.map((t, i) => (
            <div key={i} className={t.strong ? 'bd-p-strongrow' : t.muted ? 'bd-p-mutedrow' : undefined}><dt>{t.label}</dt><dd>{t.value}</dd></div>
          ))}
        </dl>
      </div>
      {sheet.sections.map((s) => (
        <div key={s.label} className="bd-p-section">
          <p className="bd-p-label">{s.label}</p>
          <p className="bd-p-pre">{s.text}</p>
        </div>
      ))}
      {sheet.signatures.length ? (
        <div className="bd-p-signs">{sheet.signatures.map((s) => <div key={s} className="bd-p-sign"><span>{s}</span></div>)}</div>
      ) : null}
      <footer className="bd-p-foot"><span>{sheet.footer}</span></footer>
    </div>
  );
}

/** The paper scaled to fit its column, so the whole width is always in view. */
export function Preview({ sheet, paperRef }: { sheet: Sheet; paperRef: React.RefObject<HTMLDivElement | null> }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, x: 0, height: 0 });
  const [w] = PAGE_PX[sheet.page] ?? PAGE_PX.a4;
  useLayoutEffect(() => {
    const el = box.current, paper = paperRef.current;
    if (!el || !paper) return;
    const update = () => {
      const k = Math.min(1.2, el.clientWidth / w);
      setFit({ scale: k, x: Math.max(0, (el.clientWidth - w * k) / 2), height: paper.offsetHeight * k });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    ro.observe(paper);
    return () => ro.disconnect();
  }, [w, paperRef]);
  return (
    <div className="bd-preview" ref={box} style={{ height: fit.height || undefined }} aria-label="Preview of the document" role="figure">
      <div className="bd-preview__inner" style={{ transform: `translateX(${fit.x}px) scale(${fit.scale})`, width: `${w}px` }}>
        <Paper sheet={sheet} paperRef={paperRef} />
      </div>
    </div>
  );
}

/** Characters in the sheet that the PDF's font cannot draw (they print as "?"). */
export function missingChars(sheet: Sheet): string[] {
  const set = new Set<string>();
  const all = [sheet.title, sheet.from.name, ...sheet.from.lines, ...sheet.meta.flat(), ...sheet.blocks.flatMap((b) => [b.label, b.name, ...b.lines]),
    ...sheet.rows.flat(), ...sheet.totals.flatMap((t) => [t.label, t.value]), sheet.words, ...sheet.sections.flatMap((s) => [s.label, s.text]), sheet.footer];
  for (const t of all) pdfSafe(t, set);
  return [...set].slice(0, 12);
}

// ---------- download, print, record ----------

export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Prints the preview on its own: a hidden frame with just the paper, at its real size. */
export function printPaper(paper: HTMLElement, sheet: Sheet) {
  const [w, h] = PAGE_PX[sheet.page] ?? PAGE_PX.a4;
  const margin = sheet.compact ? 28 : 44;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.className = 'bd-print-frame';
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
  const print = `@page{size:${w}pt ${h}pt;margin:${margin}pt}html,body{margin:0;background:#fff}
.bd-paper{zoom:1.3333;width:auto;min-height:0;padding:0;box-shadow:none;border-radius:0}.bd-p-foot{display:none}.bd-p-table tr{break-inside:avoid}
.bd-p-sum,.bd-p-signs{break-inside:avoid}`;
  frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${sheet.footer.replace(/[<&]/g, '')}</title><style>${css}${print}</style></head><body>${paper.outerHTML}</body></html>`;
  frame.addEventListener('load', () => {
    const win = frame.contentWindow;
    const done = () => setTimeout(() => frame.remove(), 500);
    if (!win) { frame.remove(); return; }
    win.addEventListener('afterprint', done);
    win.focus();
    win.print();
    // Some browsers do not fire afterprint; the frame goes after a minute either way.
    setTimeout(() => frame.isConnected && frame.remove(), 60_000);
  }, { once: true });
  document.body.appendChild(frame);
}

export function ActionBar({ onDownload, onPrint, busy, extra, status, label = 'Download PDF' }: {
  onDownload: () => void; onPrint: () => void; busy: boolean; extra?: ReactNode; status: string; label?: string;
}) {
  return (
    <div className="bd-actions">
      <div className="bd-actions__row">
        <Button variant="primary" icon="download" onClick={onDownload} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Making the PDF…' : label}</Button>
        <Button variant="secondary" onClick={onPrint}>Print</Button>
        {extra}
      </div>
      <p className="bd-status" role="status">{status}</p>
    </div>
  );
}
