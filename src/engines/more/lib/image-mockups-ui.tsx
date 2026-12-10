// Batch image-mockups: shared React parts. Settings fields, the live preview, opening a screenshot and the PNG download.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { FileName } from '@/components/custom/shared';
import { ACCEPT } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { baseName, formatBytes } from '@/lib/format';
import { recordUse } from '@/lib/history';
import { useHandoff } from '@/lib/handoff';
import { GRADIENTS, safeScale, type Background, type BgKind, type Env, type Shot, type Size } from './image-mockups-draw';
// Inlined, so these styles load only on this batch's pages, not on every tool page.
import css from '@/components/custom/more/image-mockups.css?inline';

export const MockupStyles = () => <style>{css}</style>;
export const fmtPx = (n: number) => Math.round(n).toLocaleString('en-US');

/** Counts one use per visit, the first time something is saved. Only the tool's name and a file count are sent. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback((files = 1) => { if (done.current) return; done.current = true; recordUse(slug, files); }, [slug]);
}

/** True when the person asked for less motion. */
export function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduce(mq.matches);
    on(); mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduce;
}

/** Waits for the site's own fonts, so canvas text is drawn in them. Returns a number that changes once they are in. */
export function useFonts(specs: string[]) {
  const [n, setN] = useState(0);
  const key = specs.join('|');
  useEffect(() => {
    let alive = true;
    Promise.all(specs.map((s) => document.fonts.load(s).catch(() => []))).then(() => { if (alive) setN((x) => x + 1); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return n;
}
/** Bezel colours offered for phones and tablets. */
export const BODY_COLOURS: [string, string][] = [['#1f1f23', 'Black'], ['#e4e2df', 'Silver'], ['#4b4f58', 'Graphite'], ['#c9b8a6', 'Sand'], ['#3b4a63', 'Navy']];
export const MOCKUP_FONTS =['500 16px "Instrument Sans"', '600 16px "Instrument Sans"', '650 40px "Bricolage Grotesque"'];

// ---------- fields ----------

export function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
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

export function Range({ label, value, min, max, step = 1, suffix = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="field">
      <div className="field__row"><label className="field__label" htmlFor={id}>{label}</label><span className="field__value">{value}{suffix}</span></div>
      <input id={id} className="range" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="field field__row imk-toggle">
      <span className="field__label" id={id}>{label}</span>
      <button type="button" role="switch" aria-checked={value} aria-labelledby={id} className="switch" onClick={() => onChange(!value)} />
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
export function ColorField({ label, value, onChange, presets }: { label: string; value: string; onChange: (v: string) => void; presets?: [string, string][] }) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      {presets ? (
        <div className="imk-swatches" role="radiogroup" aria-label={`${label} presets`}>
          {presets.map(([c, name]) => (
            <button key={c} type="button" role="radio" aria-checked={value.toLowerCase() === c} aria-label={name} title={name} className="imk-swatch" style={{ background: c }} onClick={() => onChange(c)} />
          ))}
        </div>
      ) : null}
      <div className="colorfield">
        <input type="color" aria-label={`${label} picker`} value={HEX.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value)} />
        <input id={id} className="textfield textfield--mono" type="text" spellCheck={false} autoComplete="off" maxLength={7} value={text}
          onChange={(e) => { setText(e.target.value); const t = e.target.value.trim(); const full = t.startsWith('#') ? t : `#${t}`; if (HEX.test(full)) onChange(full.toLowerCase()); }}
          onBlur={() => setText(value)} />
      </div>
    </div>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

export function TextField({ label, value, onChange, placeholder, maxLength = 200 }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <input id={id} className="textfield" type="text" spellCheck={false} autoComplete="off" maxLength={maxLength} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section className="imk-group"><h3 className="imk-group__title">{title}</h3>{children}</section>;
}

/** Gradient presets as named swatches; arrow keys move between them. */
export function GradientPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="imk-swatches" role="radiogroup" aria-label="Gradient" onKeyDown={(e) => {
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const i = Math.max(0, GRADIENTS.findIndex((g) => g.id === value));
      const next = (i + dir + GRADIENTS.length) % GRADIENTS.length;
      onChange(GRADIENTS[next].id);
      (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
    }}>
      {GRADIENTS.map((g) => (
        <button key={g.id} type="button" role="radio" aria-checked={value === g.id} tabIndex={value === g.id ? 0 : -1} aria-label={g.name} title={g.name}
          className="imk-swatch" style={{ background: `linear-gradient(${g.angle}deg, ${g.stops.join(', ')})` }} onClick={() => onChange(g.id)} />
      ))}
    </div>
  );
}

/** Background kind, its colour or gradient, and padding. `image` adds a picture choice (Screenshot Beautifier). */
export function BackgroundFields({ bg, onBg, padding, onPadding, maxPadding = 200, image }: {
  bg: Background; onBg: (b: Background) => void; padding: number; onPadding: (v: number) => void; maxPadding?: number;
  image?: { name: string | null; onFile: (f: File | null) => void };
}) {
  const kinds: [BgKind, string][] = [['none', 'None'], ['solid', 'Colour'], ['gradient', 'Gradient']];
  if (image) kinds.push(['image', 'Image']);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Group title="Background">
      <Seg label="Type" value={bg.kind} options={kinds} onChange={(kind) => onBg({ ...bg, kind })} />
      {bg.kind === 'solid' ? <ColorField label="Background colour" value={bg.color} onChange={(color) => onBg({ ...bg, color })} /> : null}
      {bg.kind === 'gradient' ? <GradientPicker value={bg.gradient} onChange={(gradient) => onBg({ ...bg, gradient })} /> : null}
      {bg.kind === 'image' && image ? (
        <div className="imk-bgimage">
          <input ref={inputRef} type="file" accept={ACCEPT.IMAGES.types} hidden aria-hidden="true" data-testid="bg-input" onChange={(e) => { image.onFile(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          <Button size="sm" variant="secondary" icon="image" onClick={() => inputRef.current?.click()}>{image.name ? 'Choose another image' : 'Choose an image'}</Button>
          {image.name ? <span className="imk-muted"><FileName name={image.name} /></span> : <span className="imk-muted">No image yet. The gradient shows until you choose one.</span>}
        </div>
      ) : null}
      <Range label="Padding" value={padding} min={0} max={maxPadding} step={4} suffix=" px" onChange={onPadding} />
    </Group>
  );
}

// ---------- the picture ----------

const PREVIEW_MAX = 1800;
export interface Loaded { full: Shot; preview: Shot; close: () => void }
/** Decodes an image (any kind the browser opens, and SVG) once, with a smaller copy for quick previews. */
export async function loadShot(file: File): Promise<Loaded> {
  const { decodeImage } = await import('@/engines/image');
  const img = await decodeImage(file, 2);
  let full: CanvasImageSource = img.source;
  let closeFull = () => img.close();
  if (!(img.source instanceof ImageBitmap)) {
    // SVG and other <img> pictures: draw once into a canvas so redraws are quick and the object URL can go.
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d')!.drawImage(img.source, 0, 0, img.width, img.height);
    img.close();
    full = c; closeFull = () => { c.width = 0; c.height = 0; };
  }
  const long = Math.max(img.width, img.height);
  let preview: CanvasImageSource = full;
  let closePreview = () => {};
  if (long > PREVIEW_MAX) {
    const k = PREVIEW_MAX / long;
    const bmp = await createImageBitmap(full as ImageBitmap | HTMLCanvasElement, { resizeWidth: Math.max(1, Math.round(img.width * k)), resizeHeight: Math.max(1, Math.round(img.height * k)), resizeQuality: 'high' });
    preview = bmp; closePreview = () => bmp.close();
  }
  const size = { w: img.width, h: img.height };
  return { full: { ...size, img: full }, preview: { ...size, img: preview }, close: () => { closePreview(); closeFull(); } };
}

/** Holds one opened picture and releases it when replaced or when the tool closes. */
export function useShot() {
  const [file, setFile] = useState<File | null>(null);
  const [shot, setShot] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const current = useRef<Loaded | null>(null);
  // Each open gets a number; a slow decode that finishes after a newer choice (or after the tool closed) is dropped.
  const seq = useRef(0);
  const open = useCallback(async (f: File | null) => {
    const mine = ++seq.current;
    setFile(f); setError(null);
    current.current?.close(); current.current = null; setShot(null);
    if (!f) { setLoading(false); return; }
    setLoading(true);
    try {
      const s = await loadShot(f);
      if (mine !== seq.current) { s.close(); return; }
      current.current = s; setShot(s);
    } catch (e) { if (mine === seq.current) setError(messageFor(e).message); }
    if (mine === seq.current) setLoading(false);
  }, []);
  useEffect(() => () => { seq.current++; current.current?.close(); current.current = null; }, []);
  return { file, shot, error, loading, open };
}

/** Opens a picture pasted with Ctrl+V or Cmd+V anywhere on the page (not into a text box). */
export function usePaste(onFile: (f: File) => void) {
  const ref = useRef(onFile);
  ref.current = onFile;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest('input, textarea, [contenteditable="true"]')) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
      const f = item?.getAsFile();
      if (f) { e.preventDefault(); ref.current(new File([f], f.name && f.name !== 'image.png' ? f.name : 'pasted-screenshot.png', { type: f.type })); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
}

// ---------- preview and download ----------

/** A canvas that fits its box and redraws the scene whenever `draw` changes. */
export function Preview({ size, draw, label, checker }: { size: Size; draw: (env: Env) => void; label: string; checker?: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: Math.min(window.innerHeight * 0.72, 760) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = box.w > 0 ? Math.min(box.w / size.w, box.h / size.h, 1) : 0;
  const cssW = Math.max(1, Math.floor(size.w * fit)), cssH = Math.max(1, Math.floor(size.h * fit));
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !fit) return;
    const raf = requestAnimationFrame(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(cssW * dpr); c.height = Math.round(cssH * dpr);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const s = c.width / size.w;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.setTransform(s, 0, 0, s, 0, 0);
      try { draw({ ctx, scale: s }); } catch { /* a half-typed setting; the next change redraws */ }
    });
    return () => cancelAnimationFrame(raf);
  }, [draw, cssW, cssH, size.w, size.h, fit]);
  return (
    <div ref={boxRef} className="imk-preview">
      <canvas ref={canvasRef} className={checker ? 'imk-canvas imk-canvas--checker' : 'imk-canvas'} style={{ width: cssW, height: cssH }} role="img" aria-label={label} data-testid="mockup-preview" />
    </div>
  );
}

/** Draws the scene at full size into a new canvas and encodes it. Very large results are made smaller and say so. */
export async function renderScene(size: Size, draw: (env: Env) => void, wanted: number, type: 'image/png' | 'image/jpeg' = 'image/png') {
  const s = safeScale(size.w, size.h, wanted);
  const W = Math.max(1, Math.round(size.w * s)), H = Math.max(1, Math.round(size.h * s));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('This browser could not make a canvas that large.');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); }
  ctx.setTransform(W / size.w, 0, 0, H / size.h, 0, 0);
  draw({ ctx, scale: W / size.w });
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res, type, 0.92));
  c.width = 0; c.height = 0;
  if (!blob) throw new Error('This browser could not save an image that large. Try 1× or less padding.');
  return { blob, w: W, h: H, reduced: s < wanted - 1e-6 };
}

export interface Saved { w: number; h: number; reduced: boolean; bytes: number; name: string }
export function SavedNote({ saved, error }: { saved: Saved | null; error: string | null }) {
  if (error) return <Alert tone="danger" title="Could not save">{error}</Alert>;
  if (!saved) return null;
  return saved.reduced
    ? <Alert tone="warning" title="Saved at a smaller size">The full size was too large for the browser, so it was saved at {fmtPx(saved.w)} × {fmtPx(saved.h)} px ({formatBytes(saved.bytes)}).</Alert>
    : <Alert tone="success" title="Image saved">{fmtPx(saved.w)} × {fmtPx(saved.h)} px, {formatBytes(saved.bytes)}. Made on this device; nothing was uploaded.</Alert>;
}

/**
 * The layout shared by the mockup tools: a drop area first; then a bar (file, Choose another, 1× or 2×, Download),
 * the live preview and the settings beside it (below it on phones).
 */
export function MockupShell({ slug, name, dropTitle, dropHint, suffix, panel, size, draw, state, checker }: {
  slug: string; name: string; dropTitle: string; dropHint: string; suffix: string; panel: ReactNode;
  size: Size | null; draw: ((env: Env, full: boolean) => void) | null; state: ReturnType<typeof useShot>; checker?: boolean;
}) {
  const { file, shot, error, loading, open } = state;
  const [scale, setScale] = useState<'1' | '2'>('2');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const record = useRecordOnce(slug);
  useHandoff((files) => { if (files[0]) void open(files[0]); });
  usePaste((f) => { void open(f); });
  useEffect(() => { setSaved(null); setSaveError(null); }, [file]);
  const previewDraw = useCallback((env: Env) => draw?.(env, false), [draw]);

  if (!file) {
    return (
      <div className="imk">
        <MockupStyles />
        <Dropzone onFiles={(f) => { void open(f[0] ?? null); }} accept={`${ACCEPT.IMAGES.label} · SVG`} acceptTypes={`${ACCEPT.IMAGES.types},image/svg+xml,.svg`} multiple={false} title={dropTitle} hint={dropHint} buttonLabel="Choose a screenshot" />
        <p className="imk-muted imk-center">You can also paste a screenshot with Ctrl+V or ⌘V. Everything happens on this device.</p>
      </div>
    );
  }
  // The size the file will really have: very large results are made smaller (see renderScene).
  const outScale = size ? safeScale(size.w, size.h, Number(scale)) : 1;
  const out = size ? { w: Math.max(1, Math.round(size.w * outScale)), h: Math.max(1, Math.round(size.h * outScale)) } : null;
  const outReduced = outScale < Number(scale) - 1e-6;
  const download = async () => {
    if (!size || !draw || !file) return;
    setBusy(true); setSaveError(null);
    try {
      const r = await renderScene(size, (env) => draw(env, true), Number(scale));
      const fileName = `${baseName(file.name)}-${suffix}${scale === '2' && !r.reduced ? '@2x' : ''}.png`;
      downloadBlob(r.blob, fileName);
      record(1);
      setSaved({ w: r.w, h: r.h, reduced: r.reduced, bytes: r.blob.size, name: fileName });
    } catch (e) { setSaveError(messageFor(e).message); }
    setBusy(false);
  };
  return (
    <div className="imk">
      <MockupStyles />
      <div className="imk-bar">
        <div className="imk-bar__doc">
          <FileName name={file.name} className="imk-bar__name" />
          <span className="imk-muted">{shot ? `${fmtPx(shot.full.w)} × ${fmtPx(shot.full.h)} px, ${formatBytes(file.size)}` : formatBytes(file.size)}</span>
        </div>
        <Button variant="ghost" size="sm" icon="refresh" onClick={() => { void open(null); }}>Choose another</Button>
        <div className="imk-bar__save">
          <div className="seg imk-scale" role="radiogroup" aria-label="Download scale">
            {(['1', '2'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={scale === v} className={scale === v ? 'on' : undefined} onClick={() => setScale(v)}>{v}×</button>
            ))}
          </div>
          <Button variant="primary" icon="download" onClick={download} disabled={!shot || busy} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
        </div>
      </div>
      {error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      <SavedNote saved={saved} error={saveError} />
      <div className="imk-grid">
        <div className="imk-stage">
          {shot && size && draw ? <Preview size={size} draw={previewDraw} label={`${name} preview`} checker={checker} /> : <p className="imk-muted">{loading ? 'Opening…' : error ? 'Choose another picture to try again.' : ''}</p>}
          {out ? <p className="imk-muted imk-stage__size">Saves as PNG, {fmtPx(out.w)} × {fmtPx(out.h)} px{outReduced ? ' (made smaller to stay within browser limits)' : ''}</p> : null}
        </div>
        <div className="imk-panel">{panel}</div>
      </div>
    </div>
  );
}
