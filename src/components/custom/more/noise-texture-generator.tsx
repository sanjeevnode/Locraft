import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { col, num, rng, sel, tog } from '@/engines/kit';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { newSeed, noisePixels } from '@/engines/more/lib/design-graphics-gen';
import { canvasToBlob, Fields, useOptions, useRecordOnce } from '@/engines/more/lib/design-graphics-ui';
import css from './design-graphics.css?inline';

const SIZES: [string, string][] = [['256', '256 × 256'], ['512', '512 × 512'], ['1024', '1024 × 1024'], ['2048', '2048 × 2048'], ['custom', 'Custom size']];
const SPECS = [
  col('base', 'Base colour', '#3a3349'),
  rng('intensity', 'Amount', 0, 100, 28, '%'),
  rng('scale', 'Grain size', 1, 8, 1, ' px'),
  tog('colour', 'Coloured grain', false),
  tog('tileable', 'Tileable', true),
  tog('transparent', 'Grain only, see-through', false),
  sel('size', 'Size', '512', SIZES),
  num('width', 'Width', 16, 4096, 800, 'px', (o) => o.size === 'custom'),
  num('height', 'Height', 16, 4096, 600, 'px', (o) => o.size === 'custom'),
];

export default function NoiseTextureGenerator({ slug, name }: { slug: string; name: string }) {
  const [o, set] = useOptions(SPECS);
  const [seed, setSeed] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const texture = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const record = useRecordOnce(slug);

  const w = o.size === 'custom' ? Math.round(Number(o.width)) : Number(o.size);
  const h = o.size === 'custom' ? Math.round(Number(o.height)) : Number(o.size);
  const ok = w >= 16 && h >= 16 && w <= 4096 && h <= 4096;

  // Makes the texture at its real size, then fills the preview with copies of it, so seams would show.
  useEffect(() => {
    if (!ok) return undefined;
    const t = setTimeout(() => {
      const px = noisePixels({ width: w, height: h, base: String(o.base), mono: !o.colour, intensity: Number(o.intensity), scale: Number(o.scale), tileable: Boolean(o.tileable), transparent: Boolean(o.transparent), seed });
      const tex = texture.current ?? document.createElement('canvas');
      texture.current = tex;
      tex.width = w; tex.height = h;
      tex.getContext('2d')!.putImageData(new ImageData(px, w, h), 0, 0);
      const view = viewRef.current;
      if (!view) return;
      const box = view.parentElement!.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(box.width - 2)), ch = Math.max(240, Math.min(480, Math.round(cw * 0.6)));
      view.style.width = `${cw}px`; view.style.height = `${ch}px`;
      view.width = Math.round(cw * dpr); view.height = Math.round(ch * dpr);
      const ctx = view.getContext('2d')!;
      ctx.clearRect(0, 0, view.width, view.height);
      ctx.fillStyle = ctx.createPattern(tex, 'repeat')!;
      ctx.fillRect(0, 0, view.width, view.height);
    }, w * h > 1_000_000 ? 120 : 16);
    return () => clearTimeout(t);
  }, [w, h, ok, o.base, o.colour, o.intensity, o.scale, o.tileable, o.transparent, seed]);

  useEffect(() => () => { if (texture.current) { texture.current.width = 0; texture.current.height = 0; } }, []);

  const download = async () => {
    if (!texture.current) return;
    setBusy(true); setError(''); setSaved('');
    try {
      const blob = await canvasToBlob(texture.current, 'image/png');
      const file = `noise-${w}x${h}${o.tileable ? '-tileable' : ''}.png`;
      downloadBlob(blob, file);
      setSaved(`Saved ${file} (${formatBytes(blob.size)}).`);
      record();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The texture could not be made.');
    } finally { setBusy(false); }
  };

  return (
    <div className="dg dg--maker">
      <style>{css}</style>
      <section className="dg-card dg-stage" aria-label="Preview">
        <div className="dg-canvas" style={{ padding: 0, overflow: 'hidden' }}>
          {ok ? <canvas ref={viewRef} role="img" aria-label="Preview of the texture, repeated" style={{ borderRadius: 0, boxShadow: 'none' }} /> : <Alert tone="danger" title="This size cannot be made">Use 16 to 4,096 pixels on each side.</Alert>}
        </div>
        <div className="dg-split">
          <p className="dg-meta">The texture is <b>{w} × {h}</b> pixels, shown repeated at full size.</p>
          <div className="dg-actions">
            <Button variant="secondary" icon="refresh" onClick={() => setSeed(newSeed())}>New grain</Button>
            <Button variant="primary" icon="download" onClick={download} disabled={busy || !ok} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
          </div>
        </div>
        {error ? <Alert tone="danger" title="The texture could not be made">{error}</Alert> : null}
        {saved ? <p className="dg-meta" role="status">{saved}</p> : null}
      </section>
      <section className="dg-card dg-controls" aria-label={`${name} settings`}>
        <Fields specs={SPECS.slice(0, 7)} values={o} onChange={set} />
        {o.size === 'custom' ? <div className="dg-row"><Fields specs={SPECS.slice(7)} values={o} onChange={set} /></div> : null}
        <p className="dg-note">Tileable textures wrap at the edges, so copies side by side meet without a seam. Saves as PNG.</p>
      </section>
    </div>
  );
}
