import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { ExportPanel, Fields, useRecordOnce } from '@/engines/more/lib/design-calc-ui';
import { dec, num, seg, sel, txt, type OptionValue, type Options } from '@/engines/kit';
import { RATIOS, num as show, typeScale, typeScaleCss } from '@/engines/more/lib/design-calc';
import css from './design-calc.css?inline';

const FONTS: Record<string, string> = { display: 'var(--font-display)', sans: 'var(--font-sans)', serif: 'var(--font-serif)', mono: 'var(--font-mono)' };
const SPECS = [
  dec('base', 'Base size', 4, 200, 16, 1, 'px'),
  sel('ratio', 'Ratio', '1.25', [...RATIOS.map(([id, label]) => [id, label] as [string, string]), ['custom', 'Custom ratio']]),
  dec('custom', 'Custom ratio', 1.001, 4, 1.3, 0.01, '', (o: Options) => o.ratio === 'custom'),
  num('above', 'Steps above', 0, 12, 5),
  num('below', 'Steps below', 0, 6, 2),
  dec('root', 'Root font size', 1, 200, 16, 1, 'px'),
  seg('naming', 'Names', 'size', [['size', 'Size names'], ['step', 'Numbers']]),
  sel('font', 'Preview font', 'display', [['display', 'Bricolage Grotesque'], ['sans', 'Instrument Sans'], ['serif', 'Instrument Serif'], ['mono', 'JetBrains Mono']]),
  txt('sample', 'Sample text', 'The quick brown fox jumps over the lazy dog'),
];
const DEFAULTS: Options = Object.fromEntries(SPECS.map((s) => [s.id, s.default]));

export default function TypeScaleGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, setO] = useState<Options>(DEFAULTS);
  const [unit, setUnit] = useState<'rem' | 'px'>('rem');
  const record = useRecordOnce(slug);
  const ratio = o.ratio === 'custom' ? Number(o.custom) : Number(o.ratio);
  const steps = useMemo(() => typeScale(Number(o.base), ratio, Number(o.above), Number(o.below), Number(o.root)), [o.base, ratio, o.above, o.below, o.root]);
  const naming = o.naming === 'step' ? 'step' : 'size';
  const largest = steps[0]?.px ?? 0;
  const sample = String(o.sample).trim() || 'The quick brown fox jumps over the lazy dog';

  return (
    <div className="dc" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="dc__panel dc__side">
        <h2 className="dc__title">Settings</h2>
        <Fields specs={SPECS} values={o} onChange={(id: string, v: OptionValue) => { setO((cur) => ({ ...cur, [id]: v })); record(); }} />
      </div>

      <div className="dc__main">
        <section className="dc__panel" aria-labelledby="ts-preview">
          <div className="dc__head">
            <h2 className="dc__title" id="ts-preview">Preview</h2>
            <p className="dc__hint">Ratio {show(ratio, 3)}, {steps.length} sizes from {show(steps[steps.length - 1]?.px ?? 0, 2)}px to {show(largest, 2)}px</p>
          </div>
          {largest > 160 ? <Alert tone="info" title="Large sizes wrap">The biggest steps are larger than most screens show on one line, so their sample text wraps.</Alert> : null}
          <ol className="ts__list">
            {steps.map((s) => (
              <li key={s.step} className={['ts__step', s.step === 0 ? 'ts__step--base' : ''].join(' ')}>
                <span className="ts__meta">
                  <span className="ts__name">{naming === 'step' ? `step ${s.step}` : s.name}</span>
                  <span>{show(s.px, 2)}px</span>
                  <span>{show(s.rem, 4)}rem</span>
                </span>
                <p className="ts__sample" style={{ fontSize: `${s.px}px`, fontFamily: FONTS[String(o.font)] ?? FONTS.display }}>{sample}</p>
              </li>
            ))}
          </ol>
        </section>

        <ExportPanel
          title="CSS variables"
          onTake={record}
          formats={[{ id: 'css', label: 'CSS variables', text: typeScaleCss(steps, naming, unit), file: 'type-scale.css', type: 'text/css;charset=utf-8' }]}
          extra={<Fields specs={[seg('unit', 'Units', 'rem', [['rem', 'rem'], ['px', 'px']])]} values={{ unit }} onChange={(_id, v) => setUnit(v === 'px' ? 'px' : 'rem')} />}
        />
      </div>
    </div>
  );
}
