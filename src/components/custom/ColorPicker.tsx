import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ACCEPT } from '@/engines/kit';
import { formatBytes } from '@/lib/format';
import { recordUse } from '@/lib/history';
import { useHandoff } from '@/lib/handoff';
import { CanvasView, ErrorNote, Workbench, useImageCanvas } from './shared';

type RGB = [number, number, number];
const hex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
function hsl([r, g, b]: RGB) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
}
const rgb = ([r, g, b]: RGB) => `rgb(${r} ${g} ${b})`;

/** Dominant colours by k-means on a small copy of the image. */
export function palette(data: Uint8ClampedArray, k = 6): RGB[] {
  const pts: RGB[] = [];
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) pts.push([data[i], data[i + 1], data[i + 2]]);
  if (!pts.length) return [];
  // Spread the starting centres through the brightness range.
  const sorted = [...pts].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  let centres: RGB[] = Array.from({ length: Math.min(k, pts.length) }, (_, i) => sorted[Math.floor(((i + 0.5) * sorted.length) / k)]);
  let counts: number[] = [];
  for (let iter = 0; iter < 10; iter++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let best = 0, bd = Infinity;
      centres.forEach((c, j) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = j; } });
      const s = sums[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    counts = sums.map((s) => s[3]);
    centres = sums.map((s, j) => (s[3] ? [Math.round(s[0] / s[3]), Math.round(s[1] / s[3]), Math.round(s[2] / s[3])] : centres[j]) as RGB);
  }
  return centres.map((c, j) => ({ c, n: counts[j] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.c);
}

function Swatch({ color, onRemove, className }: { color: RGB; onRemove?: () => void; className?: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const values = [['HEX', hex(color)], ['RGB', rgb(color)], ['HSL', hsl(color)]];
  return (
    <div className={['pick', className].filter(Boolean).join(' ')}>
      <span className="pick__chip" style={{ background: hex(color) }} aria-hidden="true" />
      <div className="pick__values">
        {values.map(([k, v]) => (
          <button key={k} type="button" className="pick__value" onClick={async () => { try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1200); } catch { /* blocked */ } }} aria-label={`Copy ${k} ${v}`}>
            <span className="pick__key">{copied === k ? 'Copied' : k}</span><code>{v}</code>
          </button>
        ))}
      </div>
      {onRemove ? <IconButton size="sm" icon="x" label={`Remove ${hex(color)}`} onClick={onRemove} /> : null}
    </div>
  );
}

export default function ColorPicker({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  useHandoff((files) => setFile(files[0] ?? null));
  const { canvas, error, loading } = useImageCanvas(file);
  const [hover, setHover] = useState<{ c: RGB; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<RGB[]>([]);
  const [dominant, setDominant] = useState<RGB[]>([]);
  const [copiedCss, setCopiedCss] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);

  useEffect(() => {
    setPicked([]); setHover(null); setDominant([]);
    if (!canvas) return;
    ctxRef.current = canvas.getContext('2d', { willReadFrequently: true });
    const s = Math.min(1, 120 / Math.max(canvas.width, canvas.height));
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(canvas.width * s)); small.height = Math.max(1, Math.round(canvas.height * s));
    const c = small.getContext('2d')!;
    c.drawImage(canvas, 0, 0, small.width, small.height);
    setDominant(palette(c.getImageData(0, 0, small.width, small.height).data));
  }, [canvas]);

  const sample = (e: PointerEvent): { c: RGB; x: number; y: number } | null => {
    if (!canvas || !wrapRef.current || !ctxRef.current) return null;
    const box = wrapRef.current.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * canvas.width);
    const y = Math.floor(((e.clientY - box.top) / box.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return null;
    const d = ctxRef.current.getImageData(x, y, 1, 1).data;
    return { c: [d[0], d[1], d[2]], x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const cssVars = [...picked, ...dominant].map((c, i) => `  --color-${i + 1}: ${hex(c)};`).join('\n');
  const copyCss = async () => { try { await navigator.clipboard.writeText(`:root {\n${cssVars}\n}`); setCopiedCss(true); setTimeout(() => setCopiedCss(false), 1500); } catch { /* blocked */ } };

  // Width and height of the image, except for SVGs (drawn at twice their size, so the numbers would mislead).
  const meta = file && canvas && !/svg/i.test(file.type) ? `${canvas.width} × ${canvas.height} px, ${formatBytes(file.size)}` : undefined;

  // The bar under the top bar: how to pick (then the last colour picked, ready to copy), and the image's main colours.
  // It keeps its height when the first colour comes in, so the image does not move under the pointer.
  const subbar = canvas ? (
    <div className="color-bar">
      <div className="color-bar__now" aria-live="polite">
        {picked.length
          ? <Swatch color={picked[0]} className="pick--bar" />
          : <p className="color-bar__hint"><Icon name="pipette" size={16} />Click anywhere on the image to pick its colour</p>}
      </div>
      {dominant.length ? (
        <div className="color-bar__main">
          <span className="color-bar__label" id="color-main">Main colours</span>
          <ul className="palette color-bar__chips" aria-labelledby="color-main">
            {dominant.map((c) => (
              <li key={hex(c)}>
                <button type="button" className="palette__chip" style={{ background: hex(c) }} title={hex(c)} aria-label={`Add ${hex(c)} to picked colours`} onClick={() => setPicked((p) => [c, ...p].slice(0, 12))} />
              </li>
            ))}
          </ul>
          <Button size="sm" variant="secondary" icon={copiedCss ? 'check' : 'copy'} className="color-bar__css" onClick={copyCss}>{copiedCss ? 'Copied' : 'Copy as CSS variables'}</Button>
        </div>
      ) : null}
    </div>
  ) : undefined;

  const below = picked.length ? (
    <section className="picks" aria-labelledby="color-picked">
      <h2 className="overline" id="color-picked">Picked colours</h2>
      <div className="picks__grid">
        {picked.map((c, i) => <Swatch key={`${hex(c)}-${i}`} color={c} onRemove={() => setPicked((p) => p.filter((_, j) => j !== i))} />)}
      </div>
    </section>
  ) : null;

  return (
    <Workbench
      label={name}
      file={file}
      onFile={setFile}
      accept={ACCEPT.IMAGES.label}
      acceptTypes={ACCEPT.IMAGES.types}
      dropTitle="Drop an image here"
      dropHint="Pick any colour in your image and copy it as HEX, RGB or HSL, along with the image's main colours."
      meta={meta}
      loading={loading}
      subbar={subbar}
      below={below}
    >
      {error ? <div className="color-stage__note"><ErrorNote text={error} /></div> : null}
      {canvas ? (
        <div className="color-stage">
          <div
            className={['picker', Math.max(canvas.width, canvas.height) <= 256 ? 'picker--pixels' : ''].join(' ')}
            ref={wrapRef}
            style={{ '--ratio': canvas.width / canvas.height } as CSSProperties}
            onPointerMove={(e) => setHover(sample(e))}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => { const s = sample(e as unknown as PointerEvent); if (s) { if (!picked.length) recordUse(slug, 1); setPicked((p) => [s.c, ...p].slice(0, 12)); } }}
          >
            <CanvasView canvas={canvas} className="color-stage__image" label="Image. Click to pick a colour." />
            {hover ? <span className="picker__loupe" style={{ left: hover.x, top: hover.y, background: hex(hover.c) }} aria-hidden="true"><span>{hex(hover.c)}</span></span> : null}
          </div>
        </div>
      ) : null}
    </Workbench>
  );
}
