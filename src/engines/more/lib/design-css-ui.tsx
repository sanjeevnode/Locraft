// Shared parts of the design-css generators: the layout (controls, live preview, CSS below), small controls,
// copy and download helpers. Only the hands-on components in src/components/custom/more/ import this.
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/Button';
import { recordUse } from '@/lib/history';
// Inlined, so these styles load only on the generator pages, not on every tool page.
import css from '@/components/custom/more/design-css.css?inline';
import { clamp, normHex } from './design-css';

/** Counts one use of the tool, the first time something is copied or downloaded. Nothing about the content is sent. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

/** Saves a blob as a file; the object URL is released straight after. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export const canvasPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('This image is too large for this browser to save.'))), 'image/png'));

/** The largest picture saved as PNG: 8192 on a side and 40 million pixels, which phones can still draw. */
export const MAX_SIDE = 8192;
export const MAX_PIXELS = 40_000_000;

// ---------- layout ----------

export interface GenLayoutProps {
  name: string;
  controls: ReactNode;
  /** The stage: what the CSS looks like. */
  preview: ReactNode;
  /** Buttons over the preview (randomise, the PNG download…). */
  previewActions?: ReactNode;
  /** A quiet line under the preview. */
  previewNote?: ReactNode;
  code: string;
  codeTitle?: string;
  onCopy?: () => void;
  /** More under the code: a second block (SVG), notes. */
  after?: ReactNode;
  /** Extra class on the stage, for tools that set its background. */
  stageClass?: string;
  stageStyle?: CSSProperties;
}

export function GenLayout(p: GenLayoutProps) {
  // Set once the page has hydrated and the controls respond (the HTML is rendered on the server first).
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="dcss" role="region" aria-label={p.name} data-ready={ready || undefined}>
      <style>{css}</style>
      <section className="dcss__controls" aria-label="Settings">{p.controls}</section>
      <div className="dcss__main">
        <section className="dcss__view" aria-label="Preview">
          <div className="dcss__head">
            <h2 className="dcss__title">Preview</h2>
            {p.previewActions ? <div className="dcss__actions">{p.previewActions}</div> : null}
          </div>
          <div className={['dcss__stage', p.stageClass].filter(Boolean).join(' ')} style={p.stageStyle}>{p.preview}</div>
          {p.previewNote ? <p className="dcss__note">{p.previewNote}</p> : null}
        </section>
        <CodeBlock title={p.codeTitle ?? 'CSS'} code={p.code} onCopy={p.onCopy} />
        {p.after}
      </div>
    </div>
  );
}

/** Code with a Copy button. If the browser blocks the clipboard, the code is selected for copying by hand. */
export function CodeBlock({ title, code, onCopy, copyLabel, actions }: { title: string; code: string; onCopy?: () => void; copyLabel?: string; actions?: ReactNode }) {
  const [state, setState] = useState<'idle' | 'copied' | 'blocked'>('idle');
  const pre = useRef<HTMLPreElement>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const id = useId();
  const copy = async () => {
    onCopy?.();
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
    } catch {
      const sel = window.getSelection();
      if (pre.current && sel) { const r = document.createRange(); r.selectNodeContents(pre.current); sel.removeAllRanges(); sel.addRange(r); }
      setState('blocked');
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2000);
  };
  const label = copyLabel ?? `Copy ${title}`;
  return (
    <section className="dcss__code" aria-labelledby={`${id}-t`}>
      <div className="dcss__head">
        <h2 className="dcss__title" id={`${id}-t`}>{title}</h2>
        <div className="dcss__actions">
          {actions}
          <Button size="sm" variant="secondary" icon={state === 'copied' ? 'check' : 'copy'} onClick={copy} aria-label={label}>
            {state === 'copied' ? 'Copied' : label}
          </Button>
        </div>
      </div>
      <pre className="dcss__pre" ref={pre} tabIndex={0} aria-label={`${title} code`}><code>{code}</code></pre>
      <p className="dcss__status" aria-live="polite">{state === 'blocked' ? 'This browser blocked copying. The code is selected: press Ctrl+C or Cmd+C.' : ''}</p>
    </section>
  );
}

/** A titled group of controls. */
export function Group({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const id = useId();
  return (
    <div className="dcss__group" role="group" aria-labelledby={id}>
      <div className="dcss__group-head">
        <h3 className="dcss__group-title" id={id}>{title}</h3>
        {actions ? <div className="dcss__actions">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

// ---------- controls ----------

/**
 * A slider with a number box beside it. The visible label names the number box (type an exact value); the
 * slider is named "<label> slider". Typed numbers outside the range are pulled back in when the box loses focus.
 */
export function Slider({ label, value, min, max, step = 1, unit = '', onChange, hint }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; hint?: string }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]);
  const commit = (raw: string) => {
    const v = Number(raw.replace(',', '.'));
    if (raw.trim() !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v);
  };
  return (
    <div className="dcss__slider">
      <div className="dcss__slider-top">
        <label className="field__label" htmlFor={id}>{label}</label>
        <span className="dcss__num">
          <input id={id} type="text" inputMode={min < 0 ? 'text' : step < 1 ? 'decimal' : 'numeric'} autoComplete="off" spellCheck={false}
            value={text}
            aria-describedby={hint ? `${id}-h` : undefined}
            onChange={(e) => { setText(e.target.value); commit(e.target.value); }}
            onBlur={() => { const v = Number(text.replace(',', '.')); const c = clamp(Number.isFinite(v) && text.trim() !== '' ? v : value, min, max); setText(String(c)); if (c !== value) onChange(c); }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const k = (e.shiftKey ? 10 : 1) * step * (e.key === 'ArrowUp' ? 1 : -1);
              const c = Number(clamp(value + k, min, max).toFixed(4));
              setText(String(c)); onChange(c);
            }} />
          {/* Always there, so number boxes with and without a unit line up. */}
          <span aria-hidden="true">{unit}</span>
        </span>
      </div>
      <input className="range" type="range" aria-label={`${label} slider`} min={min} max={max} step={step} value={clamp(value, min, max)} onChange={(e) => onChange(Number(e.target.value))} />
      {hint ? <p className="dcss__hint" id={`${id}-h`}>{hint}</p> : null}
    </div>
  );
}

/** A colour: the browser's picker and a hex box. The visible label names the hex box. */
export function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => { if (normHex(text, '') !== value) setText(value); }, [value]);
  return (
    <div className="field dcss__color">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div className="colorfield">
        <input type="color" aria-label={`${label} picker`} value={normHex(value)} onChange={(e) => { setText(e.target.value); onChange(e.target.value); }} />
        <input id={id} className="textfield textfield--mono" type="text" spellCheck={false} autoComplete="off" maxLength={7} value={text}
          onChange={(e) => { setText(e.target.value); const h = normHex(e.target.value, ''); if (h && /^#?[0-9a-f]{6}$/i.test(e.target.value.trim())) onChange(h); }}
          onBlur={() => { const h = normHex(text, ''); if (h) { setText(h); onChange(h); } else setText(value); }} />
      </div>
    </div>
  );
}

/** A segmented choice (radio buttons), with arrow keys as in any radio group. */
export function Seg<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <span className="field__label" id={id}>{label}</span>
      <div className="seg dcss__seg" role="radiogroup" aria-labelledby={id} onKeyDown={(e) => {
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const i = Math.max(0, choices.findIndex(([v]) => v === value));
        const next = (i + dir + choices.length) % choices.length;
        onChange(choices[next][0]);
        (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
      }}>
        {choices.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={value === v ? 0 : -1} className={value === v ? 'on' : undefined} onClick={() => onChange(v)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="field field__row dcss__toggle">
      <span className="field__label" id={id}>{label}</span>
      <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} className="switch" onClick={() => onChange(!checked)} />
    </div>
  );
}

export function Select<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {choices.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

/** Preset buttons in a wrapping row. */
export function Presets({ label = 'Presets', items, active, onPick }: { label?: string; items: [string, string][]; active?: string; onPick: (id: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <span className="field__label" id={id}>{label}</span>
      <div className="dcss__chips" role="group" aria-labelledby={id}>
        {items.map(([k, l]) => (
          <button key={k} type="button" className="dcss__chip" aria-pressed={active === k} onClick={() => onPick(k)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

/** Layer picker for stacked shadows: one button per layer, plus Add and Remove. */
export function Layers({ count, selected, onSelect, onAdd, onRemove, max = 8, noun = 'Layer' }: { count: number; selected: number; onSelect: (i: number) => void; onAdd: () => void; onRemove: () => void; max?: number; noun?: string }) {
  const id = useId();
  return (
    <div className="field">
      <span className="field__label" id={id}>{noun}s</span>
      <div className="dcss__layers">
        {count > 6 ? (
          // Many layers (a long shadow has dozens): a list instead of a row of buttons.
          <select className="select" aria-labelledby={id} value={selected} onChange={(e) => onSelect(Number(e.target.value))}>
            {Array.from({ length: count }, (_, i) => <option key={i} value={i}>{noun} {i + 1}</option>)}
          </select>
        ) : (
          <div className="dcss__chips" role="group" aria-labelledby={id}>
            {Array.from({ length: count }, (_, i) => (
              <button key={i} type="button" className="dcss__chip" aria-pressed={selected === i} onClick={() => onSelect(i)}>{noun} {i + 1}</button>
            ))}
          </div>
        )}
        <div className="dcss__layer-actions">
          <Button size="sm" variant="ghost" icon="plus" onClick={onAdd} disabled={count >= max}>Add</Button>
          <Button size="sm" variant="ghost" icon="trash" onClick={onRemove} disabled={count <= 1}>Remove</Button>
        </div>
      </div>
    </div>
  );
}

/** Width and height boxes for a PNG download, with the limits said under them. */
export function SizeFields({ w, h, onW, onH }: { w: number; h: number; onW: (v: number) => void; onH: (v: number) => void }) {
  const big = w * h > MAX_PIXELS;
  return (
    <div className="dcss__size">
      <Slider label="Image width" value={w} min={16} max={MAX_SIDE} unit="px" onChange={onW} />
      <Slider label="Image height" value={h} min={16} max={MAX_SIDE} unit="px" onChange={onH} />
      {big ? <p className="field__error" role="alert">That is over 40 megapixels. Make the image smaller to save it.</p> : null}
    </div>
  );
}

// ---------- dragging points on a stage ----------

/**
 * Pointer dragging in a box, in % of its size (0 to 100). Returns props for each handle. Arrow keys move the
 * focused handle by 1% (10% with Shift).
 */
export function useDragPoints(box: RefObject<HTMLElement | null>, move: (id: number, x: number, y: number) => void, opts: { axis?: 'x' | 'both'; onKey?: (id: number, e: KeyboardEvent) => boolean } = {}) {
  const dragging = useRef<number | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return { x: clamp(((e.clientX - r.left) / r.width) * 100, 0, 100), y: clamp(((e.clientY - r.top) / r.height) * 100, 0, 100) };
  };
  return (id: number, x: number, y: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      dragging.current = id;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus();
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (dragging.current !== id) return;
      const p = at(e);
      if (p) move(id, Math.round(p.x * 10) / 10, opts.axis === 'x' ? y : Math.round(p.y * 10) / 10);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => { dragging.current = null; e.currentTarget.releasePointerCapture?.(e.pointerId); },
    onPointerCancel: () => { dragging.current = null; },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (opts.onKey?.(id, e)) return;
      const k = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] }[e.key];
      if (!d) return;
      if (opts.axis === 'x' && d[0] === 0) return;
      e.preventDefault();
      move(id, clamp(Math.round(x + d[0]), 0, 100), opts.axis === 'x' ? y : clamp(Math.round(y + d[1]), 0, 100));
    },
  });
}

/** True when the person asked their device for less motion. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return;
    const update = () => setReduce(q.matches);
    update();
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return reduce;
}

/** A short-lived message under an action ("Saved", "Too large"). */
export function useFlash(ms = 2500): [string, (s: string) => void] {
  const [msg, setMsg] = useState('');
  const t = useRef(0);
  useEffect(() => () => clearTimeout(t.current), []);
  return [msg, (s: string) => { setMsg(s); clearTimeout(t.current); if (s) t.current = window.setTimeout(() => setMsg(''), ms); }];
}
