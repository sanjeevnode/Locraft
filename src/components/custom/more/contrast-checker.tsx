import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { ColorInput, CopyButton, useColor, useRecordOnce } from '@/engines/more/lib/design-calc-ui';
import {
  contrast, over, passingTextColors, ratioText, rounded, toHex, toHslText, toOklchText, toRgbText, wcagChecks, type RGB, type Suggestion,
} from '@/engines/more/lib/design-calc';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './design-calc.css?inline';

const BLACK: RGB = { r: 0, g: 0, b: 0, a: 1 };
const WHITE: RGB = { r: 255, g: 255, b: 255, a: 1 };

function Codes({ title, color }: { title: string; color: RGB }) {
  const rows: [string, string][] = [['Hex', toHex(color)], ['RGB', toRgbText(color)], ['HSL', toHslText(color)], ['OKLCH', toOklchText(color)]];
  return (
    <div className="dc__panel">
      <h2 className="dc__title">{title}</h2>
      <dl className="dc__codes">
        {rows.map(([k, v]) => (
          <div className="dc__code-row" key={k}><dt>{k}</dt><dd>{v}</dd><CopyButton text={v} /></div>
        ))}
      </dl>
    </div>
  );
}

function Fix({ s, bg, onUse, need }: { s: Suggestion; bg: RGB; onUse: (hex: string) => void; need: string }) {
  return (
    <div className="cc__fix">
      <span className="cc__chip" style={{ background: toHex(bg), color: s.hex }} aria-hidden="true">Aa</span>
      <span className="cc__fix-text">
        <span className="cc__fix-hex">{s.hex}</span>
        <span className="cc__fix-note">{s.direction === 'lighter' ? 'Lighter' : 'Darker'}, {ratioText(s.ratio)} ({need})</span>
      </span>
      <Button size="sm" variant="secondary" onClick={() => onUse(s.hex)} aria-label={`Use ${s.hex} as the text colour`}>Use this colour</Button>
    </div>
  );
}

export default function ContrastChecker({ slug, name }: { slug: string; name: string }) {
  const [fgText, setFg] = useState('#767676');
  const [bgText, setBg] = useState('#ffffff');
  const record = useRecordOnce(slug);
  const fg = useColor(fgText, BLACK);
  const bg = useColor(bgText, WHITE);
  const setFgText = (t: string) => { setFg(t); record(); };
  const setBgText = (t: string) => { setBg(t); record(); };

  const ratio = contrast(fg, bg);
  const checks = wcagChecks(ratio);
  const aa = ratio >= 4.5;
  // What is really drawn: a see-through background over white, see-through text over the background.
  const shownBg = bg.a < 1 ? over(rounded(bg), WHITE) : rounded(bg);
  const shownFg = fg.a < 1 ? over(rounded(fg), shownBg) : rounded(fg);
  const fixesAA = useMemo(() => (aa ? [] : passingTextColors(fg, bg, 4.5)), [fg, bg, aa]);
  const fixesAAA = useMemo(() => (ratio >= 7 ? [] : passingTextColors(fg, bg, 7)), [fg, bg, ratio]);
  const passed = checks.filter((c) => c.pass).length;

  return (
    <div className="dc" role="region" aria-label={name}>
      <style>{css}</style>
      <div className="dc__panel dc__side">
        <h2 className="dc__title">Colours</h2>
        <ColorInput label="Text colour" text={fgText} onText={setFgText} />
        <ColorInput label="Background colour" text={bgText} onText={setBgText} />
        <Button size="sm" variant="secondary" className="cc__swap" onClick={() => { setFg(bgText); setBg(fgText); record(); }}>Swap colours</Button>
        <p className="dc__hint">Text with transparency is blended over the background first, and a see-through background over white.</p>
      </div>

      <div className="dc__main">
        <div className="cc__sample" style={{ background: toHex(shownBg), color: toHex(shownFg) }}>
          <p className="cc__large">Large text reads clearly at this size <span className="cc__size">24px</span></p>
          <p className="cc__bold">Bold text at 19px also counts as large <span className="cc__size">19px bold</span></p>
          <p className="cc__normal">Normal body text needs more contrast to stay easy to read for everyone. <span className="cc__size">16px</span></p>
          <div className="cc__ui" aria-hidden="true">
            <span className="cc__fake-button">Button</span>
            <span className="cc__fake-box" />
            <span className="cc__fake-line" />
          </div>
        </div>

        <section className="dc__panel" aria-live="polite">
          <div className="cc__ratio">
            <p className="cc__ratio-value" data-testid="ratio">{ratioText(ratio)}</p>
            <p className="cc__ratio-label">Contrast ratio. Passes {passed} of {checks.length} checks.</p>
          </div>
          <ul className="cc__checks">
            {checks.map((c) => (
              <li key={c.id} className="cc__check">
                <span className="cc__check-name">{c.label}</span>
                <span className="cc__check-need">Needs {c.need}:1</span>
                <span className={`cc__badge cc__badge--${c.pass ? 'pass' : 'fail'}`}>{c.pass ? 'Pass' : 'Fail'}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="dc__panel">
          <h2 className="dc__title">Nearest passing text colour</h2>
          {aa ? (
            <p className="dc__hint">The text colour already passes AA for normal text.</p>
          ) : (
            <>
              <p className="dc__hint">Only the lightness changes (in OKLCH), so the hue stays the same. AA for normal text needs 4.5:1.</p>
              <div className="cc__fixes">{fixesAA.map((s) => <Fix key={s.direction} s={s} bg={shownBg} need="AA" onUse={setFgText} />)}</div>
            </>
          )}
          {ratio < 7 && fixesAAA.length ? (
            <>
              <p className="dc__hint">For AAA (7:1), the nearest is:</p>
              <div className="cc__fixes"><Fix s={fixesAAA[0]} bg={shownBg} need="AAA" onUse={setFgText} /></div>
            </>
          ) : null}
          {ratio < 7 && !fixesAAA.length ? <p className="dc__hint">No text colour of this hue reaches AAA (7:1) on this background.</p> : null}
        </section>

        <div className="dc__twin">
          <Codes title="Text colour codes" color={fg} />
          <Codes title="Background colour codes" color={bg} />
        </div>
      </div>
    </div>
  );
}
