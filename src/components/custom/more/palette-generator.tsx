import { useMemo, useRef, useState, useEffect } from 'react';
import { Alert } from '@/components/ui/Alert';
import { ColorInput, CopyButton, ExportPanel, Fields, useColor, useRecordOnce } from '@/engines/more/lib/design-calc-ui';
import { seg, txt, type OptionValue } from '@/engines/kit';
import {
  colorText, contrast, makePalette, paletteCss, paletteJson, paletteTailwind, rgbToOklch, toHex, type ColorFormat, type RGB,
} from '@/engines/more/lib/design-calc';
import css from './design-calc.css?inline';

const SPECS = [
  txt('name', 'Colour name', 'brand', 'brand'),
  seg('format', 'Values as', 'hex', [['hex', 'Hex'], ['oklch', 'OKLCH'], ['rgb', 'RGB'], ['hsl', 'HSL']]),
];
const BLUE: RGB = { r: 59, g: 107, b: 223, a: 1 };
const ink = (c: RGB) => (contrast({ r: 255, g: 255, b: 255, a: 1 }, c) >= contrast({ r: 17, g: 17, b: 17, a: 1 }, c) ? '#ffffff' : '#111111');

const turnLabel = (t: number) => (t === 0 ? 'Base' : `${t > 0 ? '+' : '−'}${Math.abs(t)}°`);

function Swatch({ color, title, label = title, note, onCopy }: { color: RGB; title: string; label?: string; note?: string; onCopy: (hex: string, title: string) => void }) {
  const hex = toHex(color);
  return (
    <li>
      <button type="button" className="pg__swatch" style={{ background: hex, color: ink(color) }} onClick={() => onCopy(hex, label)} aria-label={`${label}, ${hex}${note ? `, ${note}` : ''}. Copy`}>
        <span className="pg__swatch-step">{title}</span>
        {note ? <span className="pg__swatch-base">{note}</span> : null}
        <span className="pg__swatch-hex">{hex}</span>
      </button>
    </li>
  );
}

export default function PaletteGenerator({ slug, name }: { slug: string; name: string }) {
  const [text, setText] = useState('#3b6bdf');
  const [opts, setOpts] = useState<Record<string, OptionValue>>({ name: 'brand', format: 'hex' });
  const [said, setSaid] = useState('');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const record = useRecordOnce(slug);
  const base = useColor(text, BLUE);
  const format = String(opts.format) as ColorFormat;
  const palette = useMemo(() => makePalette(base, String(opts.name)), [base, opts.name]);
  const grey = rgbToOklch(base).c < 0.02;

  const copy = async (hex: string, title: string) => {
    try { await navigator.clipboard.writeText(hex); } catch { return; }
    record();
    setSaid(`Copied ${hex} (${title})`);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaid(''), 2000);
  };
  const file = palette.name;

  return (
    <div className="dc" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="dc__panel dc__side">
        <h2 className="dc__title">Settings</h2>
        <ColorInput label="Base colour" text={text} onText={(t) => { setText(t); record(); }} />
        <Fields specs={SPECS} values={opts} onChange={(id, v) => { setOpts((o) => ({ ...o, [id]: v })); record(); }} />
        <dl className="dc__codes">
          <div className="dc__code-row"><dt>Hex</dt><dd>{toHex({ ...base, a: 1 })}</dd><CopyButton text={toHex({ ...base, a: 1 })} onCopy={record} /></div>
          <div className="dc__code-row"><dt>OKLCH</dt><dd>{colorText(base, 'oklch')}</dd><CopyButton text={colorText(base, 'oklch')} onCopy={record} /></div>
        </dl>
      </div>

      <div className="dc__main">
        <section className="dc__panel" aria-labelledby="pg-scale">
          <div className="dc__head">
            <h2 className="dc__title" id="pg-scale">Shade scale</h2>
            <p className="dc__hint" aria-live="polite">{said || 'Select a swatch to copy its hex code.'}</p>
          </div>
          <ul className="pg__scale">
            {palette.scale.map((s) => <Swatch key={s.step} color={s.color} title={String(s.step)} note={s.base ? 'Base' : undefined} onCopy={copy} />)}
          </ul>
        </section>

        <section className="dc__panel" aria-labelledby="pg-harmonies">
          <h2 className="dc__title" id="pg-harmonies">Harmonies</h2>
          {grey ? <Alert tone="info" title="This colour is almost grey">A grey has no clear hue, so its harmonies look alike. Pick a more colourful base to see them differ.</Alert> : null}
          <div className="pg__harmonies">
            {palette.harmonies.map((h) => (
              <div className="pg__harmony" key={h.id}>
                <h3 className="pg__harmony-name">{h.label}</h3>
                <ul className="pg__harmony-row">
                  {h.colors.map((c, i) => <Swatch key={i} color={c} title={turnLabel(h.turns[i])} label={`${h.label} ${i + 1}`} onCopy={copy} />)}
                </ul>
              </div>
            ))}
          </div>
          <p className="dc__hint">Hues are turned on the OKLCH colour wheel, keeping the base colour’s lightness. Very vivid colours may lose a little chroma to fit the sRGB screen range.</p>
        </section>

        <ExportPanel
          title="Export"
          onTake={record}
          formats={[
            { id: 'css', label: 'CSS', text: paletteCss(palette, format), file: `${file}-palette.css`, type: 'text/css;charset=utf-8' },
            { id: 'tailwind', label: 'Tailwind', text: paletteTailwind(palette, format), file: `${file}-tailwind.config.js`, type: 'text/javascript;charset=utf-8' },
            { id: 'json', label: 'JSON', text: paletteJson(palette, format), file: `${file}-palette.json`, type: 'application/json' },
          ]}
        />
      </div>
    </div>
  );
}
