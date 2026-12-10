// Shared parts of the design-graphics hands-on tools: settings drawn with the site's own fields, counting a use
// once, copying, canvas helpers and the SVG code panel. Only components in src/components/custom/more/ import this.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import type { OptionSpec, Options, OptionValue } from '@/engines/kit';
import { recordUse } from '@/lib/history';

/** Counts one use of a tool per visit. Only the tool's name is sent, never what the person made. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return undefined;
    const update = () => setReduce(q.matches);
    update();
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return reduce;
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
/** A Copy button that says "Copied" for a moment. */
export function CopyButton({ text, label = 'Copy', size = 'sm', variant = 'secondary' }: { text: string; label?: string; size?: 'sm' | 'md'; variant?: 'secondary' | 'ghost' }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(false), 1500); return () => clearTimeout(t); }, [done]);
  return <Button size={size} variant={variant} icon={done ? 'check' : 'copy'} onClick={async () => { if (await copyText(text)) setDone(true); }}>{done ? 'Copied' : label}</Button>;
}

/** Settings drawn with the same fields as every other tool. Hidden ones (their `when` is false) are left out. */
export function Fields({ specs, values, onChange }: { specs: OptionSpec[]; values: Options; onChange: (id: string, v: OptionValue) => void }) {
  return (
    <>
      {specs.filter((s) => !s.when || s.when(values)).map((spec) => (
        <Field key={spec.id} spec={spec} value={values[spec.id]} onChange={(v) => onChange(spec.id, v)} />
      ))}
    </>
  );
}

export function useOptions(specs: OptionSpec[], initial?: Partial<Options>) {
  const [values, setValues] = useState<Options>(() => ({ ...Object.fromEntries(specs.map((s) => [s.id, s.default])), ...initial } as Options));
  const set = useCallback((id: string, v: OptionValue) => setValues((o) => ({ ...o, [id]: v })), []);
  return [values, set, setValues] as const;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This browser could not make the image.'))), type, quality));
}
/** Lets the page paint (a "Working…" label) before heavy work starts. */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Draws an SVG string into a new canvas of the given size, through an image (so nothing inside it runs). */
export async function svgToCanvas(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/** A box for SVG code: type or paste, open a file, or drop one on it. */
export function SvgCodePanel({ value, onChange, onFile, sample, label = 'SVG code', actions }: {
  value: string; onChange: (v: string) => void; onFile?: (name: string) => void; sample?: string; label?: string; actions?: ReactNode;
}) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const open = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (file.size > 30 * 1024 * 1024) { setError('This file is larger than 30 MB, too large to work on here.'); return; }
    const text = await file.text();
    onChange(text);
    onFile?.(file.name);
  };
  return (
    <section className="panel dg-code">
      <div className="panel__head">
        <label className="panel__title" htmlFor={id}>{label}</label>
        <div className="panel__actions">
          {sample && !value ? <Button size="sm" variant="ghost" onClick={() => { onChange(sample); onFile?.('example.svg'); }}>Try an example</Button> : null}
          <Button size="sm" variant="ghost" icon="upload" onClick={() => fileRef.current?.click()}>Open file</Button>
          {value ? <Button size="sm" variant="ghost" onClick={() => { onChange(''); onFile?.(''); }}>Clear</Button> : null}
          {actions}
        </div>
      </div>
      <textarea
        id={id} className="textarea textarea--mono dg-code__area" value={value} spellCheck={false} placeholder="Paste SVG code here, or drop an .svg file"
        onChange={(e) => onChange(e.target.value)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); open(f); } }}
      />
      {error ? <p className="dg-error" role="alert">{error}</p> : null}
      <input ref={fileRef} type="file" className="lc-sr" tabIndex={-1} aria-hidden="true" accept=".svg,image/svg+xml" data-testid="svg-file-input" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} />
    </section>
  );
}

/** A choice of a few options as a row of buttons (a radio group), for toolbars outside the settings card. */
export function Choice<T extends string>({ label, value, options, onChange, hideLabel }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const id = useId();
  return (
    <div className="dg-choice">
      <span id={id} className={hideLabel ? 'lc-sr' : 'dg-choice__label'}>{label}</span>
      <div className="seg" role="radiogroup" aria-labelledby={id} onKeyDown={(e) => {
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const i = Math.max(0, options.findIndex(([v]) => v === value));
        const next = (i + dir + options.length) % options.length;
        onChange(options[next][0]);
        (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
      }}>
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1} className={v === value ? 'on' : undefined} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}
