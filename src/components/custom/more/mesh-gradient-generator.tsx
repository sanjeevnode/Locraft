import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { hslHex, meshCss, meshLayers, n, newSeed, normHex, paintMesh, randomMesh, type MeshPoint } from '@/engines/more/lib/design-css';
import { canvasPng, ColorInput, GenLayout, Group, MAX_PIXELS, saveBlob, SizeFields, Slider, useDragPoints, useFlash, useRecordOnce } from '@/engines/more/lib/design-css-ui';

const START: { base: string; points: MeshPoint[] } = {
  base: '#f6e7ff',
  points: [
    { id: 1, x: 12, y: 18, color: '#ff8fb1' },
    { id: 2, x: 85, y: 12, color: '#7c9cff' },
    { id: 3, x: 78, y: 86, color: '#5ee7c8' },
    { id: 4, x: 18, y: 82, color: '#ffd36e' },
  ],
};

export default function MeshGradientGenerator({ slug, name }: { slug: string; name: string }) {
  const [base, setBase] = useState(START.base);
  const [points, setPoints] = useState<MeshPoint[]>(START.points);
  const [spread, setSpread] = useState(60);
  const [sel, setSel] = useState(1);
  const [w, setW] = useState(1920);
  const [h, setH] = useState(1080);
  const [busy, setBusy] = useState(false);
  const [msg, flash] = useFlash(4000);
  const record = useRecordOnce(slug);
  const stage = useRef<HTMLDivElement>(null);
  const nextId = useRef(10);

  const move = (id: number, x: number, y: number) => setPoints((ps) => ps.map((p) => (p.id === id ? { ...p, x, y } : p)));
  const drag = useDragPoints(stage, move);
  const point = points.find((p) => p.id === sel) ?? points[0];
  const background = useMemo(() => `${meshLayers(points, spread).join(', ')}, ${normHex(base)}`, [points, spread, base]);

  const setCount = (k: number) => {
    setPoints((ps) => {
      if (k < ps.length) return ps.slice(0, k);
      const more = [...ps];
      while (more.length < k) {
        const id = nextId.current++;
        more.push({ id, x: Math.round(20 + Math.random() * 60), y: Math.round(20 + Math.random() * 60), color: hslHex(Math.random() * 360, 80, 65) });
      }
      return more;
    });
  };
  const randomise = () => {
    const r = randomMesh(newSeed(), points.length);
    setBase(r.base);
    setPoints(r.points.map((p) => ({ ...p, id: nextId.current++ })));
  };

  const download = async () => {
    if (w * h > MAX_PIXELS) { flash('That is over 40 megapixels. Make the image smaller to save it.'); return; }
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This browser could not make the image.');
      paintMesh(ctx, base, points, spread, w, h);
      saveBlob(await canvasPng(canvas), `mesh-gradient-${w}x${h}.png`);
      canvas.width = 0; canvas.height = 0;
      record();
      flash(`Saved a ${w} × ${h} PNG.`);
    } catch (e) {
      flash((e as Error).message || 'The image could not be saved.');
    } finally { setBusy(false); }
  };

  const code = `.mesh-gradient {\n  ${meshCss(base, points, spread)}\n}`;

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--flush"
      preview={
        <div className="dcss__fill" ref={stage} data-testid="mesh-preview" style={{ background }} role="group" aria-label="Colour points: drag them, or focus one and use the arrow keys">
          {points.map((p, i) => (
            <button key={p.id} type="button" className="dcss__handle" aria-pressed={p.id === point?.id}
              aria-label={`Point ${i + 1}: ${p.color} at ${n(p.x)}%, ${n(p.y)}%`}
              style={{ left: `${p.x}%`, top: `${p.y}%`, background: p.color }}
              onFocus={() => setSel(p.id)}
              {...drag(p.id, p.x, p.y)} />
          ))}
        </div>
      }
      previewActions={<>
        <Button size="sm" variant="secondary" icon="refresh" onClick={randomise}>Randomise</Button>
        <Button size="sm" variant="primary" icon="download" onClick={download} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Saving…' : 'Download PNG'}</Button>
      </>}
      previewNote={msg || 'Drag the points to move the colours.'}
      controls={<>
        <Group title="Colours">
          <Slider label="Points" value={points.length} min={3} max={6} onChange={setCount} />
          <ColorInput label="Base colour" value={base} onChange={setBase} />
          <Slider label="Spread" value={spread} min={20} max={100} unit="%" onChange={setSpread} hint="How far each colour reaches before it fades out." />
        </Group>
        {point ? (
          <Group title={`Point ${points.indexOf(point) + 1}`}>
            <div className="dcss__chips" role="group" aria-label="Choose a point">
              {points.map((p, i) => (
                <button key={p.id} type="button" className="dcss__chip" aria-pressed={p.id === point.id} onClick={() => setSel(p.id)}>Point {i + 1}</button>
              ))}
            </div>
            <ColorInput label="Point colour" value={point.color} onChange={(color) => setPoints((ps) => ps.map((p) => (p.id === point.id ? { ...p, color } : p)))} />
            <div className="dcss__stack">
              <Slider label="Across" value={point.x} min={0} max={100} unit="%" onChange={(x) => move(point.id, x, point.y)} />
              <Slider label="Down" value={point.y} min={0} max={100} unit="%" onChange={(y) => move(point.id, point.x, y)} />
            </div>
          </Group>
        ) : null}
        <Group title="Save as PNG">
          <SizeFields w={w} h={h} onW={setW} onH={setH} />
        </Group>
      </>}
    />
  );
}
