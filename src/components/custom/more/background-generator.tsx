import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { col, num, rng, seg, sel } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { BG_PRESETS, drawBackground, newSeed, randomPalette, seeded, sizeProblem, type BgStyle } from '@/engines/more/lib/design-graphics-gen';
import { canvasToBlob, Fields, nextFrame, useOptions, useRecordOnce } from '@/engines/more/lib/design-graphics-ui';
// Inlined, so these styles load only on this page.
import css from './design-graphics.css?inline';

const STYLES: [BgStyle, string][] = [['gradient', 'Gradient'], ['mesh', 'Mesh'], ['noise', 'Noise'], ['waves', 'Waves'], ['blobs', 'Blobs'], ['lowpoly', 'Low-poly']];
const ANGLED = new Set(['gradient', 'noise', 'waves', 'lowpoly']);
const DETAILED = new Set(['mesh', 'waves', 'blobs', 'lowpoly']);
const SPECS = [
  sel('style', 'Style', 'mesh', STYLES),
  sel('preset', 'Size', 'desktop', BG_PRESETS.map(([id, label]) => [id, label])),
  num('width', 'Width', 16, 8192, 2560, 'px', (o) => o.preset === 'custom'),
  num('height', 'Height', 16, 8192, 1440, 'px', (o) => o.preset === 'custom'),
  col('c1', 'Colour 1', '#2b2350'),
  col('c2', 'Colour 2', '#7d6ca0'),
  col('c3', 'Colour 3', '#f2c14e'),
  rng('angle', 'Angle', 0, 360, 135, '°', 1, (o) => ANGLED.has(String(o.style))),
  rng('detail', 'Detail', 1, 10, 5, '', 1, (o) => DETAILED.has(String(o.style))),
  rng('grain', 'Grain', 0, 100, 0, '', 1),
  seg('format', 'Format', 'png', [['png', 'PNG'], ['jpg', 'JPG']]),
];
const PREVIEW_MAX = 960;

export default function BackgroundGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, set, setAll] = useOptions(SPECS);
  const [seed, setSeed] = useState(2024);
  const [seedText, setSeedText] = useState('2024');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const record = useRecordOnce(slug);

  const preset = BG_PRESETS.find(([id]) => id === o.preset) ?? BG_PRESETS[0];
  const w = preset[0] === 'custom' ? Math.round(Number(o.width)) : preset[2];
  const h = preset[0] === 'custom' ? Math.round(Number(o.height)) : preset[3];
  const problem = sizeProblem(w, h);
  const opts = useMemo(() => ({
    style: o.style as BgStyle, colors: [String(o.c1), String(o.c2), String(o.c3)] as [string, string, string],
    seed, angle: Number(o.angle), detail: Number(o.detail), grain: Number(o.grain),
  }), [o.style, o.c1, o.c2, o.c3, seed, o.angle, o.detail, o.grain]);

  // The preview: the same drawing, made smaller.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || problem) return undefined;
    const raf = requestAnimationFrame(() => {
      const scale = Math.min(1, PREVIEW_MAX / Math.max(w, h));
      const pw = Math.max(1, Math.round(w * scale)), ph = Math.max(1, Math.round(h * scale));
      canvas.width = pw; canvas.height = ph;
      const ctx = canvas.getContext('2d', { willReadFrequently: opts.grain > 0 || opts.style === 'noise' });
      if (ctx) drawBackground(ctx, pw, ph, opts);
    });
    return () => cancelAnimationFrame(raf);
  }, [opts, w, h, problem]);

  // A grainy style needs some grain to show.
  useEffect(() => { if (o.style === 'noise' && Number(o.grain) === 0) set('grain', 35); }, [o.style]); // eslint-disable-line react-hooks/exhaustive-deps

  const randomise = () => {
    const s = newSeed();
    const [c1, c2, c3] = randomPalette(seeded(s * 7 + 1));
    setSeed(s); setSeedText(String(s));
    setAll((cur) => ({ ...cur, c1, c2, c3 }));
  };

  const download = async () => {
    if (problem) return;
    setBusy(true); setError(''); setSaved('');
    await nextFrame();
    const canvas = document.createElement('canvas');
    try {
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('This browser could not make a canvas this large.');
      drawBackground(ctx, w, h, opts);
      const jpg = o.format === 'jpg';
      const blob = await canvasToBlob(canvas, jpg ? 'image/jpeg' : 'image/png', jpg ? 0.92 : undefined);
      const file = `background-${o.style}-${w}x${h}.${jpg ? 'jpg' : 'png'}`;
      downloadBlob(blob, file);
      setSaved(`Saved ${file} (${formatBytes(blob.size)}).`);
      record();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The image could not be made.');
    } finally {
      canvas.width = canvas.height = 0;
      setBusy(false);
    }
  };

  return (
    <div className="dg dg--maker">
      <style>{css}</style>
      <section className="dg-card dg-stage" aria-label="Preview">
        <div className={['dg-canvas', h > w ? 'dg-canvas--tall' : ''].join(' ')}>
          {problem ? <Alert tone="danger" title="This size cannot be made">{problem}</Alert> : <canvas ref={canvasRef} role="img" aria-label={`Preview of the ${String(o.style)} background`} />}
        </div>
        <div className="dg-split">
          <p className="dg-meta"><b>{w.toLocaleString('en-US')} × {h.toLocaleString('en-US')}</b> pixels{Math.max(w, h) > PREVIEW_MAX ? ', previewed smaller' : ''}. Seed {seed}.</p>
          <div className="dg-actions">
            <Button variant="secondary" icon="refresh" onClick={randomise}>Randomise</Button>
            <Button variant="primary" icon="download" onClick={download} disabled={busy || Boolean(problem)} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
          </div>
        </div>
        {error ? <Alert tone="danger" title="The image could not be made">{error}</Alert> : null}
        {saved ? <p className="dg-meta" role="status">{saved}</p> : null}
      </section>
      <section className="dg-card dg-controls" aria-label={`${name} settings`}>
        <Fields specs={SPECS.slice(0, 2)} values={o} onChange={set} />
        {o.preset === 'custom' ? <div className="dg-row"><Fields specs={SPECS.slice(2, 4)} values={o} onChange={set} /></div> : null}
        <Fields specs={SPECS.slice(4, 10)} values={o} onChange={set} />
        <div className="field">
          <label className="field__label" htmlFor="dg-seed">Seed</label>
          <div className="number">
            <input id="dg-seed" type="text" inputMode="numeric" autoComplete="off" value={seedText}
              onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 7); setSeedText(t); if (t) setSeed(Number(t)); }}
              onBlur={() => { if (!seedText) setSeedText(String(seed)); }} />
          </div>
        </div>
        <Fields specs={SPECS.slice(10)} values={o} onChange={set} />
        <p className="dg-note">The same seed and settings always give the same picture. JPG files are smaller; PNG keeps every colour exact.</p>
      </section>
    </div>
  );
}
