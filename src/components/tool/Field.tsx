import { useState } from 'react';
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

/** One setting control: segmented choice, select, range, number, text, colour or switch. */
export function Field({ spec, value, onChange }: { spec: OptionSpec; value: string | number | boolean; onChange: (v: string | number | boolean) => void }) {
  const id = `opt-${spec.id}`;
  if (spec.kind === 'segmented') {
    return (
      <div className="field">
        <span className="field__label" id={`${id}-label`}>{spec.label}</span>
        <div className="seg" role="radiogroup" aria-labelledby={`${id}-label`}>
          {spec.choices.map((c) => (
            <button key={c.value} type="button" role="radio" aria-checked={value === c.value} className={value === c.value ? 'on' : undefined} onClick={() => onChange(c.value)}>
              {c.label}
            </button>
          ))}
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
  if (spec.kind === 'number') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <div className="number">
          <input id={id} type="number" inputMode={spec.step && spec.step < 1 ? 'decimal' : 'numeric'} min={spec.min} max={spec.max} step={spec.step ?? 1} value={Number(value)} onChange={(e) => onChange(Math.max(spec.min, Math.min(spec.max, Number(e.target.value) || 0)))} />
          {spec.suffix ? <span>{spec.suffix}</span> : null}
        </div>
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
