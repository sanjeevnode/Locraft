import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { colorAt, gradientCss, n, paintGradient, sortStops, type Gradient, type GradientType, type Stop, withAlpha } from '@/engines/more/lib/design-css';
import { canvasPng, ColorInput, GenLayout, Group, MAX_PIXELS, Presets, saveBlob, Seg, SizeFields, Slider, useDragPoints, useFlash, useRecordOnce } from '@/engines/more/lib/design-css-ui';

const S = (id: number, color: string, pos: number, alpha = 1): Stop => ({ id, color, pos, alpha });
const PRESETS: Record<string, Omit<Gradient, 'stops'> & { stops: Stop[] }> = {
  dusk: { type: 'linear', angle: 135, shape: 'circle', x: 50, y: 50, stops: [S(1, '#ff7e5f', 0), S(2, '#feb47b', 100)] },
  lagoon: { type: 'linear', angle: 90, shape: 'circle', x: 50, y: 50, stops: [S(1, '#00c6a7', 0), S(2, '#1e4bd2', 100)] },
  aurora: { type: 'linear', angle: 160, shape: 'circle', x: 50, y: 50, stops: [S(1, '#2b1055', 0), S(2, '#7597de', 55), S(3, '#a8ffd9', 100)] },
  sun: { type: 'radial', angle: 0, shape: 'circle', x: 50, y: 40, stops: [S(1, '#fff4c2', 0), S(2, '#f2c14e', 35), S(3, '#e4572e', 100)] },
  wheel: { type: 'conic', angle: 0, shape: 'circle', x: 50, y: 50, stops: [S(1, '#ff4d4d', 0), S(2, '#ffd84d', 17), S(3, '#4dff88', 33), S(4, '#4dd2ff', 50), S(5, '#6b4dff', 67), S(6, '#ff4dd8', 83), S(7, '#ff4d4d', 100)] },
};

export default function GradientGenerator({ slug, name }: { slug: string; name: string }) {
  const [g, setG] = useState<Gradient>(() => ({ ...PRESETS.aurora, stops: PRESETS.aurora.stops.map((s) => ({ ...s })) }));
  const [sel, setSel] = useState(2);
  const [preset, setPreset] = useState('aurora');
  const [w, setW] = useState(1920);
  const [h, setH] = useState(1080);
  const [busy, setBusy] = useState(false);
  const [msg, flash] = useFlash(4000);
  const record = useRecordOnce(slug);
  const bar = useRef<HTMLDivElement>(null);
  const nextId = useRef(100);

  const set = (patch: Partial<Gradient>) => { setPreset(''); setG((x) => ({ ...x, ...patch })); };
  const setStop = (id: number, patch: Partial<Stop>) => { setPreset(''); setG((x) => ({ ...x, stops: x.stops.map((s) => (s.id === id ? { ...s, ...patch } : s)) })); };
  const removeStop = (id: number) => {
    if (g.stops.length <= 2) return;
    const rest = g.stops.filter((s) => s.id !== id);
    set({ stops: rest });
    setSel(sortStops(rest)[0].id);
  };
  const stop = g.stops.find((s) => s.id === sel) ?? sortStops(g.stops)[0];
  const value = useMemo(() => gradientCss(g), [g]);
  const barValue = useMemo(() => gradientCss({ ...g, type: 'linear', angle: 90 }), [g]);
  const drag = useDragPoints(bar, (id, x) => setStop(id, { pos: x }), {
    axis: 'x',
    onKey: (id, e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && g.stops.length > 2) { e.preventDefault(); removeStop(id); return true; }
      return false;
    },
  });

  // A click on the bar (not on a stop) adds a stop there, in the colour the gradient already has at that point.
  const addAt = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target !== bar.current || e.button !== 0) return;
    const r = bar.current.getBoundingClientRect();
    const pos = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
    const c = colorAt(g.stops, pos);
    const id = nextId.current++;
    set({ stops: [...g.stops, { id, pos, color: c.color, alpha: Math.round(c.alpha * 100) / 100 }] });
    setSel(id);
  };
  const addMiddle = () => {
    const s = sortStops(g.stops);
    // Into the widest gap between two stops.
    let best = 1;
    for (let i = 2; i < s.length; i++) if (s[i].pos - s[i - 1].pos > s[best].pos - s[best - 1].pos) best = i;
    const pos = s.length > 1 ? Math.round((s[best - 1].pos + s[best].pos) / 2) : 50;
    const c = colorAt(g.stops, pos);
    const id = nextId.current++;
    set({ stops: [...g.stops, { id, pos, color: c.color, alpha: c.alpha }] });
    setSel(id);
  };
  const reverse = () => set({ stops: g.stops.map((s) => ({ ...s, pos: 100 - s.pos })) });

  const download = async () => {
    if (w * h > MAX_PIXELS) { flash('That is over 40 megapixels. Make the image smaller to save it.'); return; }
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This browser could not make the image.');
      if (!paintGradient(ctx, g, w, h)) { flash('This browser cannot draw conic gradients into an image. The CSS still works.'); return; }
      saveBlob(await canvasPng(canvas), `gradient-${w}x${h}.png`);
      canvas.width = 0; canvas.height = 0;
      record();
      flash(`Saved a ${w} × ${h} PNG.`);
    } catch (e) {
      flash((e as Error).message || 'The image could not be saved.');
    } finally { setBusy(false); }
  };

  const code = `.gradient {\n  background: ${value};\n}`;
  const sorted = sortStops(g.stops);

  return (
    <GenLayout
      name={name}
      code={code}
      onCopy={record}
      stageClass="dcss__stage--flush"
      preview={<div className="dcss__fill" data-testid="gradient-preview" style={{ background: value }} />}
      previewActions={<Button size="sm" variant="primary" icon="download" onClick={download} disabled={busy} aria-busy={busy || undefined}>{busy ? 'Saving…' : 'Download PNG'}</Button>}
      previewNote={msg || `PNG size ${w} × ${h} px. Set it under Save as PNG.`}
      controls={<>
        <Group title="Type">
          <Presets items={[['dusk', 'Dusk'], ['lagoon', 'Lagoon'], ['aurora', 'Aurora'], ['sun', 'Sun'], ['wheel', 'Colour wheel']]} active={preset} onPick={(k) => {
            const p = PRESETS[k];
            setG({ ...p, stops: p.stops.map((s) => ({ ...s })) });
            setSel(p.stops[0].id);
            setPreset(k);
          }} />
          <Seg<GradientType> label="Gradient type" value={g.type} choices={[['linear', 'Linear'], ['radial', 'Radial'], ['conic', 'Conic']]} onChange={(type) => set({ type })} />
          {g.type === 'linear' ? <Slider label="Angle" value={g.angle} min={0} max={360} unit="°" onChange={(angle) => set({ angle })} /> : null}
          {g.type === 'radial' ? <Seg label="Shape" value={g.shape} choices={[['circle', 'Circle'], ['ellipse', 'Ellipse']]} onChange={(shape) => set({ shape })} /> : null}
          {g.type === 'conic' ? <Slider label="Start angle" value={g.angle} min={0} max={360} unit="°" onChange={(angle) => set({ angle })} /> : null}
          {g.type !== 'linear' ? (
            <div className="dcss__stack">
              <Slider label="Centre X" value={g.x} min={0} max={100} unit="%" onChange={(x) => set({ x })} />
              <Slider label="Centre Y" value={g.y} min={0} max={100} unit="%" onChange={(y) => set({ y })} />
            </div>
          ) : null}
        </Group>
        <Group title="Colour stops" actions={<Button size="sm" variant="ghost" icon="refresh" onClick={reverse}>Reverse</Button>}>
          <div className="dcss__bar-wrap">
            <div className="dcss__bar" ref={bar} style={{ '--bar': barValue } as CSSProperties} onPointerDown={addAt} role="group" aria-label="Colour stops: click the bar to add a stop">
              {sorted.map((s, i) => (
                <button key={s.id} type="button" className="dcss__handle" aria-pressed={s.id === stop.id}
                  aria-label={`Stop ${i + 1}: ${s.color} at ${n(s.pos)}%`}
                  style={{ left: `${s.pos}%`, background: withAlpha(s.color, s.alpha) }}
                  onFocus={() => setSel(s.id)}
                  {...drag(s.id, s.pos, 50)} />
              ))}
            </div>
          </div>
          <p className="dcss__hint">Click the bar to add a stop. Drag a stop, or use the arrow keys, to move it. Delete removes it.</p>
          <div className="dcss__actions">
            <Button size="sm" variant="secondary" icon="plus" onClick={addMiddle} disabled={g.stops.length >= 16}>Add stop</Button>
            <Button size="sm" variant="ghost" icon="trash" onClick={() => removeStop(stop.id)} disabled={g.stops.length <= 2}>Remove stop</Button>
          </div>
          <ColorInput label="Stop colour" value={stop.color} onChange={(color) => setStop(stop.id, { color })} />
          <div className="dcss__stack">
            <Slider label="Position" value={Math.round(stop.pos * 10) / 10} min={0} max={100} unit="%" onChange={(pos) => setStop(stop.id, { pos })} />
            <Slider label="Opacity" value={Math.round(stop.alpha * 100)} min={0} max={100} unit="%" onChange={(a) => setStop(stop.id, { alpha: a / 100 })} />
          </div>
        </Group>
        <Group title="Save as PNG">
          <SizeFields w={w} h={h} onW={setW} onH={setH} />
        </Group>
      </>}
    />
  );
}
