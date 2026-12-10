// Shared parts of the design-calc hands-on tools (contrast, palette, type scale, spacing): a colour box that reads
// any CSS colour, copy and download buttons, an export panel and counting a use once.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/tool/Field';
import type { OptionSpec, OptionValue } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { recordUse } from '@/lib/history';
import { parseColor, toHex, type RGB } from './design-calc';

/** Counts one use of the tool, the first time the person changes or takes something. Never passes what they typed. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** A "Copy" button that says "Copied" for a moment. */
export function CopyButton({ text, label = 'Copy', onCopy, variant = 'ghost' }: { text: string; label?: string; onCopy?: () => void; variant?: 'ghost' | 'secondary' }) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Button size="sm" variant={variant} icon={done ? 'check' : 'copy'} onClick={async () => {
      if (!(await copyText(text))) return;
      onCopy?.();
      setDone(true);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setDone(false), 1500);
    }}>{done ? 'Copied' : label}</Button>
  );
}

/** The site's own setting controls, kept in a plain object of values. */
export function Fields({ specs, values, onChange }: { specs: OptionSpec[]; values: Record<string, OptionValue>; onChange: (id: string, v: OptionValue) => void }) {
  return <>{specs.filter((s) => !s.when || s.when(values)).map((s) => <Field key={s.id} spec={s} value={values[s.id]} onChange={(v) => onChange(s.id, v)} />)}</>;
}

/**
 * A colour box that takes hex, rgb(), hsl(), oklch() or a basic name, with the browser's picker beside it.
 * While the text cannot be read, the last good colour stays in use and a note says what to type.
 */
export function ColorInput({ label, text, onText }: { label: string; text: string; onText: (t: string) => void }) {
  const id = useId();
  const parsed = useMemo(() => parseColor(text), [text]);
  const last = useRef<RGB>({ r: 0, g: 0, b: 0, a: 1 });
  if (parsed) last.current = parsed;
  const hex6 = toHex({ ...last.current, a: 1 });
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div className="colorfield">
        <input type="color" aria-label={`${label} picker`} value={hex6} onChange={(e) => onText(e.target.value)} />
        <input id={id} className="textfield textfield--mono" type="text" spellCheck={false} autoComplete="off" autoCapitalize="off"
          value={text} aria-invalid={!parsed || undefined} aria-describedby={parsed ? undefined : `${id}-err`} onChange={(e) => onText(e.target.value)} />
      </div>
      {parsed ? null : <p className="field__error" id={`${id}-err`}>Use a hex, rgb(), hsl() or oklch() code</p>}
    </div>
  );
}
/** The colour a ColorInput's text stands for, or the fallback while it cannot be read. */
export function useColor(text: string, fallback: RGB): RGB {
  const parsed = useMemo(() => parseColor(text), [text]);
  const last = useRef(fallback);
  if (parsed) last.current = parsed;
  return parsed ?? last.current;
}

export interface ExportFormat { id: string; label: string; text: string; file: string; type: string }
/** Code to take away: a choice of formats, the code itself, Copy and one Download. */
export function ExportPanel({ title, formats, extra, onTake }: { title: string; formats: ExportFormat[]; extra?: ReactNode; onTake?: () => void }) {
  const [pick, setPick] = useState(formats[0].id);
  const f = formats.find((x) => x.id === pick) ?? formats[0];
  const headId = useId();
  return (
    <section className="dc__panel dc__export" aria-labelledby={headId}>
      <div className="dc__export-head">
        <h2 className="dc__title" id={headId}>{title}</h2>
        <div className="dc__export-actions">
          <CopyButton text={f.text} variant="secondary" onCopy={onTake} />
          <Button size="sm" variant="primary" icon="download" onClick={() => { onTake?.(); downloadBlob(new Blob([f.text], { type: f.type }), f.file); }}>Download</Button>
        </div>
      </div>
      <div className="dc__export-opts">
        {formats.length > 1 ? (
          <Field spec={{ kind: 'segmented', id: `${headId}-format`, label: 'Format', default: formats[0].id, choices: formats.map((x) => ({ value: x.id, label: x.label })) }} value={pick} onChange={(v) => setPick(String(v))} />
        ) : null}
        {extra}
      </div>
      <textarea className="textarea textarea--mono dc__code" readOnly value={f.text} aria-label={`${f.label} code`} spellCheck={false} rows={Math.min(14, f.text.split('\n').length)} />
    </section>
  );
}
