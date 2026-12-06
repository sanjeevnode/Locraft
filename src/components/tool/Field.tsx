import type { OptionSpec } from '@/engines';

/** One setting control: segmented choice, select, range, number, text or switch. */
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
          <input id={id} type="number" inputMode="numeric" min={spec.min} max={spec.max} value={Number(value)} onChange={(e) => onChange(Math.max(spec.min, Math.min(spec.max, Number(e.target.value) || 0)))} />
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
  if (spec.kind === 'text') {
    return (
      <div className="field">
        <label className="field__label" htmlFor={id}>{spec.label}</label>
        <input id={id} className={spec.mono ? 'textfield textfield--mono' : 'textfield'} type="text" spellCheck={false} autoComplete="off" value={String(value)} placeholder={spec.placeholder} onChange={(e) => onChange(e.target.value)} />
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
