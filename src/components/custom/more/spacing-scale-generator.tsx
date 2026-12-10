import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { ExportPanel, Fields, useRecordOnce } from '@/engines/more/lib/design-calc-ui';
import { area, dec, num, sel, seg, txt, type OptionValue, type Options } from '@/engines/kit';
import { SPACING_PRESETS, num as show, parseMultipliers, spacingCss, spacingScale, spacingTailwind } from '@/engines/more/lib/design-calc';
import css from './design-calc.css?inline';

const usesBase = (o: Options) => o.kind === 'linear' || o.kind === 'tshirt' || o.kind === 'custom';
const SPECS = [
  sel('kind', 'Scale', 'linear', Object.entries(SPACING_PRESETS).map(([id, p]) => [id, p.label] as [string, string])),
  dec('base', 'Base unit', 0.5, 256, 4, 0.5, 'px', usesBase),
  num('steps', 'Number of steps', 1, 64, 12, '', (o) => o.kind === 'linear'),
  area('mult', 'Multipliers', '0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16', '0, 1, 2, 4, 8', 3, true, (o) => o.kind === 'custom'),
  txt('prefix', 'Variable name', 'space', 'space'),
  dec('root', 'Root font size', 1, 200, 16, 1, 'px'),
];
const DEFAULTS: Options = Object.fromEntries(SPECS.map((s) => [s.id, s.default]));
const NOTES: Record<string, string> = {
  '4pt': 'Steps of 4px up to 32, then wider steps. The base unit is fixed at 4px.',
  '8pt': 'Multiples of 8px with a 4px half step. The base unit is fixed at 8px.',
  tshirt: 'Named sizes from 3xs to 4xl, as multiples of the base unit (md is 4 units).',
};
// Bars wider than this are drawn at this width and marked, so a long scale still fits the screen.
const MAX_BAR = 480;

export default function SpacingScaleGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, setO] = useState<Options>(DEFAULTS);
  const [unit, setUnit] = useState<'rem' | 'px'>('px');
  const record = useRecordOnce(slug);
  const custom = useMemo(() => parseMultipliers(String(o.mult)), [o.mult]);
  const steps = useMemo(() => spacingScale(String(o.kind), Number(o.base), Number(o.steps), custom.values), [o.kind, o.base, o.steps, custom]);
  const root = Number(o.root);
  const prefix = String(o.prefix);

  return (
    <div className="dc" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="dc__panel dc__side">
        <h2 className="dc__title">Settings</h2>
        <Fields specs={SPECS} values={o} onChange={(id: string, v: OptionValue) => { setO((cur) => ({ ...cur, [id]: v })); record(); }} />
        {NOTES[String(o.kind)] ? <p className="dc__hint">{NOTES[String(o.kind)]}</p> : null}
      </div>

      <div className="dc__main">
        <section className="dc__panel" aria-labelledby="sp-preview">
          <div className="dc__head">
            <h2 className="dc__title" id="sp-preview">Preview</h2>
            <p className="dc__hint">{steps.length} steps, drawn to size</p>
          </div>
          {o.kind === 'custom' && custom.skipped ? <Alert tone="warning" title={`Skipped ${custom.skipped === 1 ? '1 multiplier' : `${custom.skipped} multipliers`}`}>Use numbers of 0 or more, each one once, separated by commas or spaces. Up to 100 steps.</Alert> : null}
          {steps.length ? (
            <ol className="sp__list">
              {steps.map((s, i) => (
                <li key={`${s.name}-${i}`} className="sp__row">
                  <span className="sp__name">{s.name}</span>
                  <span className="sp__val">{show(s.px, 3)}px, {show(s.px / root, 4)}rem</span>
                  <span className="sp__track" aria-hidden="true">
                    <span className={s.px === 0 ? 'sp__bar sp__bar--zero' : 'sp__bar'} style={s.px ? { width: `${Math.min(s.px, MAX_BAR)}px` } : undefined} />
                    {s.px > MAX_BAR ? <span className="sp__more">wider than shown</span> : null}
                  </span>
                </li>
              ))}
            </ol>
          ) : <p className="dc__hint">Type some multipliers to see the scale.</p>}
        </section>

        <ExportPanel
          title="Export"
          onTake={record}
          formats={[
            { id: 'css', label: 'CSS', text: spacingCss(steps, unit, prefix, root), file: 'spacing.css', type: 'text/css;charset=utf-8' },
            { id: 'tailwind', label: 'Tailwind', text: spacingTailwind(steps, unit, root), file: 'spacing.tailwind.config.js', type: 'text/javascript;charset=utf-8' },
          ]}
          extra={<Fields specs={[seg('unit', 'Units', 'px', [['px', 'px'], ['rem', 'rem']])]} values={{ unit }} onChange={(_id, v) => setUnit(v === 'rem' ? 'rem' : 'px')} />}
        />
      </div>
    </div>
  );
}
