import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { col, rng, seg, tog } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { patternTile, rotationsFor, type PatternKind } from '@/engines/more/lib/design-graphics-gen';
import { svgDataUris } from '@/engines/more/lib/design-graphics-svg';
import { canvasToBlob, CopyButton, Fields, svgToCanvas, useOptions, useRecordOnce } from '@/engines/more/lib/design-graphics-ui';
import css from './design-graphics.css?inline';

const KINDS: [PatternKind, string][] = [
  ['dots', 'Dots'], ['stripes', 'Stripes'], ['grid', 'Grid'], ['checks', 'Checks'], ['waves', 'Waves'],
  ['triangles', 'Triangles'], ['hexagons', 'Hexagons'], ['plus', 'Plus signs'], ['circles', 'Circles'],
];
const SPECS = [
  rng('size', 'Size', 8, 120, 28, ' px'),
  rng('weight', 'Stroke', 1, 24, 3, ' px'),
  col('fg', 'Pattern colour', '#7d6ca0'),
  col('bg', 'Background', '#f4f2ee'),
  tog('transparent', 'See-through background', false),
  seg('format', 'Download as', 'svg', [['svg', 'SVG'], ['png', 'PNG']]),
  seg('scale', 'PNG size', '2', [['1', '1×'], ['2', '2×'], ['4', '4×']], (o) => o.format === 'png'),
];

export default function PatternGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, set] = useOptions(SPECS);
  const [kind, setKind] = useState<PatternKind>('dots');
  const [rotation, setRotation] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kindsRef = useRef<HTMLDivElement>(null);
  const record = useRecordOnce(slug);

  const turns = rotationsFor(kind);
  const turn = turns.includes(rotation) ? rotation : 0;
  const settings = { size: Number(o.size), weight: Number(o.weight), rotation: turn, fg: String(o.fg), bg: String(o.bg), transparent: Boolean(o.transparent) };
  const tile = useMemo(() => patternTile({ kind, ...settings }), [kind, settings.size, settings.weight, turn, settings.fg, settings.bg, settings.transparent]); // eslint-disable-line react-hooks/exhaustive-deps
  const uri = useMemo(() => svgDataUris(tile.svg).encoded, [tile]);
  const cssText = `background-image: url("${uri}");\nbackground-size: ${tile.width}px ${tile.height}px;${settings.transparent ? '' : `\nbackground-color: ${settings.bg};`}`;
  // Small pictures of each pattern for the choices.
  const thumbs = useMemo(() => Object.fromEntries(KINDS.map(([k]) => {
    const t = patternTile({ kind: k, size: 14, weight: 2, rotation: 0, fg: settings.fg, bg: settings.bg, transparent: false });
    return [k, { uri: svgDataUris(t.svg).encoded, w: t.width, h: t.height }];
  })), [settings.fg, settings.bg]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKindKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const cols = 3;
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? cols : e.key === 'ArrowUp' ? -cols : 0;
    if (!dir) return;
    e.preventDefault();
    const i = KINDS.findIndex(([k]) => k === kind);
    const next = (i + dir + KINDS.length) % KINDS.length;
    setKind(KINDS[next][0]);
    (kindsRef.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  const download = async () => {
    setBusy(true); setError('');
    const base = `pattern-${kind}-${tile.width}x${tile.height}`;
    try {
      if (o.format === 'svg') downloadBlob(new Blob([tile.svg], { type: 'image/svg+xml' }), `${base}.svg`);
      else {
        const k = Number(o.scale);
        const canvas = await svgToCanvas(tile.svg, tile.width * k, tile.height * k);
        const blob = await canvasToBlob(canvas, 'image/png');
        canvas.width = canvas.height = 0;
        downloadBlob(blob, `${base}${k > 1 ? `@${k}x` : ''}.png`);
      }
      record();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The tile could not be made.');
    } finally { setBusy(false); }
  };

  return (
    <div className="dg dg--maker">
      <style>{css}</style>
      <section className="dg-card dg-stage" aria-label="Preview">
        <div className="dg-tiles" role="img" aria-label={`Preview of the ${kind} pattern, repeated`}
          style={{ backgroundColor: settings.transparent ? undefined : settings.bg, backgroundImage: `url("${uri}")`, backgroundSize: `${tile.width}px ${tile.height}px` }} />
        <div className="dg-split">
          <p className="dg-meta">One tile is <b>{tile.width} × {tile.height}</b> pixels{o.format === 'svg' ? `, ${formatBytes(new Blob([tile.svg]).size)} as SVG` : ''}.</p>
          <Button variant="primary" icon="download" onClick={download} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
        </div>
        {error ? <Alert tone="danger" title="The tile could not be made">{error}</Alert> : null}
        <hr className="dg-divider" />
        <div className="dg-split">
          <label className="dg-card__title" htmlFor="dg-css">CSS</label>
          <CopyButton text={cssText} label="Copy CSS" />
        </div>
        <textarea id="dg-css" className="textarea textarea--mono dg-css" readOnly value={cssText} spellCheck={false} />
      </section>
      <section className="dg-card dg-controls" aria-label={`${name} settings`}>
        <div className="field">
          <span className="field__label" id="dg-kind-label">Pattern</span>
          <div className="dg-kinds" role="radiogroup" aria-labelledby="dg-kind-label" ref={kindsRef} onKeyDown={onKindKey}>
            {KINDS.map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={k === kind} tabIndex={k === kind ? 0 : -1} className="dg-kind" onClick={() => setKind(k)}>
                <span className="dg-kind__pic" aria-hidden="true" style={{ backgroundImage: `url("${thumbs[k].uri}")`, backgroundSize: `${thumbs[k].w}px ${thumbs[k].h}px` }} />
                {label}
              </button>
            ))}
          </div>
        </div>
        <Fields specs={SPECS.slice(0, 2)} values={o} onChange={set} />
        <div className="field">
          <span className="field__label" id="dg-turn-label">Turn</span>
          <div className="seg" role="radiogroup" aria-labelledby="dg-turn-label" onKeyDown={(e) => {
            const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!dir) return;
            e.preventDefault();
            const i = turns.indexOf(turn);
            const next = (i + dir + turns.length) % turns.length;
            setRotation(turns[next]);
            (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
          }}>
            {turns.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={r === turn} tabIndex={r === turn ? 0 : -1} className={r === turn ? 'on' : undefined} onClick={() => setRotation(r)}>{r}°</button>
            ))}
          </div>
          {kind === 'hexagons' ? <p className="dg-note">Hexagons turn in quarter turns, so the tile still repeats exactly.</p> : null}
        </div>
        <Fields specs={SPECS.slice(2)} values={o} onChange={set} />
        <p className="dg-note">Every tile repeats without a seam. Turns of 45° make the tile about 1.4 times larger, so it still meets its copies exactly.</p>
      </section>
    </div>
  );
}
