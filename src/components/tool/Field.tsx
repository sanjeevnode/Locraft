import { useEffect, useState } from 'react';
import type { OptionSpec } from '@/engines';
import { IconButton } from '@/components/ui/IconButton';

const HEX = /^#[0-9a-f]{6}$/i;

/** A password: hidden while typing, with a button to show it. Its value lives only in this tab's memory. */
function SecretField({ id, spec, value, onChange }: { id: string; spec: Extract<OptionSpec, { kind: 'text' }>; value: string; onChange: (v: string) => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{spec.label}</label>
      <div className="field__secret">
        <input id={id} className="textfield" type={shown ? 'text' : 'password'} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          autoComplete={spec.autoComplete ?? 'off'} value={value} placeholder={spec.placeholder} onChange={(e) => onChange(e.target.value)} />
        <IconButton icon={shown ? 'eye-off' : 'eye'} label={shown ? 'Hide password' : 'Show password'} aria-controls={id} onClick={() => setShown((s) => !s)} />
      </div>
    </div>
  );
}

/**
 * A number box that lets people type freely ("2.", "-", an empty box) and only passes on real numbers.
 * Out-of-range values are pulled back into range when the box loses focus.
 */
function NumberField({ id, spec, value, onChange }: { id: string; spec: Extract<OptionSpec, { kind: 'number' }>; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(() => String(value));
  // Follow outside changes (Use again, a reset) without fighting the person typing.
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]);
  const clamp = (n: number) => Math.max(spec.min, Math.min(spec.max, n));
  const typed = Number(text);
  // A number outside the range is not used: say so under the box, so the result above is not mistaken for it.
  const outside = text.trim() !== '' && Number.isFinite(typed) && (typed < spec.min || typed > spec.max);
  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 });
  // Phone keyboards: the decimal pad on iPhones has no minus key, so boxes that take negatives get the full keyboard.
  const mode = spec.min < 0 ? 'text' : spec.step && spec.step < 1 ? 'decimal' : 'numeric';
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{spec.label}</label>
      <div className="number">
        <input id={id} type="text" inputMode={mode} autoComplete="off" spellCheck={false}
          aria-invalid={outside || undefined} aria-describedby={outside ? `${id}-range` : undefined}
          value={text}
          onChange={(e) => {
            const t = e.target.value.replace(',', '.');
            setText(t);
            const n = Number(t);
            if (t.trim() !== '' && Number.isFinite(n) && n >= spec.min && n <= spec.max) onChange(n);
          }}
          onBlur={() => { const n = Number(text); const v = clamp(text.trim() === '' || !Number.isFinite(n) ? value : n); setText(String(v)); if (v !== value) onChange(v); }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            const step = spec.step ?? 1;
            // Add the step to what is in the box (36.6 goes to 37.6), keeping away from float noise.
            const fixed = Number(clamp((Number.isFinite(typed) ? typed : value) + (e.key === 'ArrowUp' ? step : -step)).toFixed(10));
            setText(String(fixed)); onChange(fixed);
          }} />
        {spec.suffix ? <span>{spec.suffix}</span> : null}
      </div>
      {outside ? <p className="field__error" id={`${id}-range`}>Enter {typed < spec.min ? `${fmt(spec.min)} or more` : `${fmt(spec.max)} or less`}</p> : null}
    </div>
  );
}

/** One setting control: segmented choice, select, range, number, text, colour or switch. */
export function Field({ spec, value, onChange }: { spec: OptionSpec; value: string | number | boolean; onChange: (v: string | number | boolean) => void }) {
  const id = `opt-${spec.id}`;
  if (spec.kind === 'segmented') {
    return (
      <div className="field">
        <span className="field__label" id={`${id}-label`}>{spec.label}</span>
        <div className="seg" role="radiogroup" aria-labelledby={`${id}-label`} onKeyDown={(e) => {
          // Arrow keys move the choice, as in any radio group; only the chosen button is in the Tab order.
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!dir) return;
          e.preventDefault();
          const i = Math.max(0, spec.choices.findIndex((c) => c.value === value));
          const n = spec.choices.length;
          const next = (i + dir + n) % n;
          onChange(spec.choices[next].value);
          (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
        }}>
          {spec.choices.map((c, i) => {
            const on = value === c.value || (i === 0 && !spec.choices.some((x) => x.value === value));
            return (
              <button key={c.value} type="button" role="radio" aria-checked={value === c.value} tabIndex={on ? 0 : -1} className={value === c.value ? 'on' : undefined} onClick={() => onChange(c.value)}>
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  if (spec.kind === 'range') {
    return (
      <div className="field">
        <div className="field__row"><label className="field__label" htmlFor={id}>{spec.label}</label><span className="field__value">{value}{spec.suffix}</span></div>
        <input id={id} className="range" type="range" min={spec.min} max={spec.max} step={spec.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
      </div>
    );
  }
  if (spec.kind === 'number') return <NumberField id={id} spec={spec} value={Number(value)} onChange={onChange} />;
  if (spec.kind === 'date' || spec.kind === 'time') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <input id={id} className="textfield" type={spec.kind} value={String(value)} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (spec.kind === 'select') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <select id={id} className="select" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {spec.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
    );
  }
  if (spec.kind === 'text' && spec.secret) return <SecretField id={id} spec={spec} value={String(value)} onChange={onChange} />;
  if (spec.kind === 'text') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <input id={id} className={spec.mono ? 'textfield textfield--mono' : 'textfield'} type="text" spellCheck={false} autoComplete="off" value={String(value)} placeholder={spec.placeholder} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (spec.kind === 'textarea') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <textarea id={id} className={spec.mono ? 'textfield textfield--area textfield--mono' : 'textfield textfield--area'} rows={spec.rows ?? 5} spellCheck={false} value={String(value)} placeholder={spec.placeholder} onChange={(e) => onChange(e.target.value)} />
      </div>
    );
  }
  if (spec.kind === 'color') {
    const v = String(value);
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <div className="colorfield">
          <input type="color" aria-label={`${spec.label} picker`} value={HEX.test(v) ? v : '#000000'} onChange={(e) => onChange(e.target.value)} />
          <input id={id} className="textfield textfield--mono" type="text" spellCheck={false} autoComplete="off" maxLength={7} value={v}
            onChange={(e) => onChange(e.target.value)}
            onBlur={(e) => { const t = e.target.value.trim(); const full = /^#?[0-9a-f]{3}$/i.test(t) ? `#${t.replace('#', '').split('').map((c) => c + c).join('')}` : t.startsWith('#') ? t : `#${t}`; onChange(HEX.test(full) ? full.toLowerCase() : spec.default); }} />
        </div>
      </div>
    );
  }
  return (
    <div className="field field__row">
      <span className="field__label" id={`${id}-label`}>{spec.label}</span>
      <button type="button" role="switch" aria-checked={Boolean(value)} aria-labelledby={`${id}-label`} className="switch" onClick={() => onChange(!value)} />
    </div>
  );
}
