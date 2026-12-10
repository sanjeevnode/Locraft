import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from 'react';
import { Field } from '@/components/tool/Field';
import { capSize, dragEdge, fitBox, keepBitrate, ratioBox, RATIOS, type Box } from '@/engines/more/lib/media-video';
import { basePlan, ExportPanel, liveCanvas, Preview, ResultCard, useFormats, useStudio, VideoBench } from '@/engines/more/lib/media-video-studio';

const EDGES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
const EDGE_POS: Record<string, [number, number]> = { nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50] };
const lower2 = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** Cut a video down to part of its frame, with ratio presets for wide, tall, square and 4:5 posts. */
export default function VideoCropper({ slug, name }: { slug: string; name: string }) {
  const { v, player, exporter } = useStudio(slug);
  const src = v.src;
  const [ratioId, setRatioId] = useState('16:9');
  const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 0, h: 0 });
  const ratio = RATIOS.find((r) => r[0] === ratioId)?.[2] ?? null;
  useEffect(() => { if (src) setBox(ratioBox(src.size, ratio)); }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  const formats = useFormats(Boolean(src?.hasAudio));
  const frame = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ edge: string; x: number; y: number; box: Box } | null>(null);

  const pickRatio = (id: string) => {
    setRatioId(id);
    if (src) setBox(ratioBox(src.size, RATIOS.find((r) => r[0] === id)?.[2] ?? null));
  };
  const scale = () => (frame.current && src ? frame.current.getBoundingClientRect().width / src.size.w : 1);
  const down = (edge: string) => (e: RPointerEvent) => {
    e.stopPropagation(); e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { edge, x: e.clientX, y: e.clientY, box };
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || !src) return;
    const k = scale();
    const dx = (e.clientX - d.x) / k, dy = (e.clientY - d.y) / k;
    if (d.edge === 'move') setBox(fitBox({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, src.size));
    else setBox(dragEdge(d.box, d.edge, dx, dy, src.size, ratio));
  };
  const up = () => { drag.current = null; };
  const key = (e: RKeyboardEvent) => {
    if (!src) return;
    const step = e.shiftKey ? 20 : 2;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    setBox((b) => fitBox({ ...b, x: b.x + d[0], y: b.y + d[1] }, src.size));
  };
  const setField = (k: keyof Box, n: number) => {
    if (!src) return;
    const next = { ...box, [k]: n };
    if (ratio && k === 'w') next.h = n / ratio;
    if (ratio && k === 'h') next.w = n * ratio;
    setBox(fitBox(next, src.size));
  };

  const out = capSize({ w: lower2(box.w), h: lower2(box.h) });
  const plan = src ? (box.w < 16 || box.h < 16 ? { problem: 'Make the crop box at least 16 pixels wide and tall.' } : { ...basePlan(src), crop: box, out, videoBps: keepBitrate(src.size, out, src.fps, src.videoBps), suffix: 'cropped' }) : null;
  const pc = (n: number, of: number) => `${(n / of) * 100}%`;
  return (
    <VideoBench label={name} v={v} hint="Drag the box over the part to keep, or pick a shape, then export." below={<ResultCard exporter={exporter} />}>
      {src && plan ? (
        <>
          <Preview src={src} player={player} live={liveCanvas(exporter)} overlay={
            <div ref={frame} className="mv-cropframe" style={{ position: 'absolute', inset: 0 }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <div className="mv-crop" role="group" tabIndex={0} aria-label={`Crop box, ${box.w} by ${box.h} pixels. Arrow keys move it.`} onKeyDown={key} onPointerDown={down('move')}
                style={{ left: pc(box.x, src.size.w), top: pc(box.y, src.size.h), width: pc(box.w, src.size.w), height: pc(box.h, src.size.h) }}>
                {[1, 2].map((i) => <span key={`v${i}`} className="mv-crop__third" style={{ left: `${(i * 100) / 3}%`, top: 0, bottom: 0, width: 1 }} />)}
                {[1, 2].map((i) => <span key={`h${i}`} className="mv-crop__third" style={{ top: `${(i * 100) / 3}%`, left: 0, right: 0, height: 1 }} />)}
                {EDGES.filter((e) => !ratio || e.length === 2).map((e) => (
                  <span key={e} className={`mv-crop__h mv-crop__h--${e}`} style={{ left: `${EDGE_POS[e][0]}%`, top: `${EDGE_POS[e][1]}%` }} onPointerDown={down(e)} aria-hidden="true" />
                ))}
              </div>
            </div>
          } />
          <ExportPanel src={src} plan={plan} exporter={exporter} formats={formats}>
            <Field spec={{ kind: 'segmented', id: 'ratio', label: 'Shape', default: '16:9', choices: RATIOS.map(([id, label]) => ({ value: id, label })) }} value={ratioId} onChange={(x) => pickRatio(String(x))} />
            <div className="mv-grid2">
              <Field spec={{ kind: 'number', id: 'cx', label: 'Left', min: 0, max: src.size.w, default: 0, suffix: 'px' }} value={box.x} onChange={(n) => setField('x', Number(n))} />
              <Field spec={{ kind: 'number', id: 'cy', label: 'Top', min: 0, max: src.size.h, default: 0, suffix: 'px' }} value={box.y} onChange={(n) => setField('y', Number(n))} />
              <Field spec={{ kind: 'number', id: 'cw', label: 'Width', min: 16, max: src.size.w, default: src.size.w, suffix: 'px' }} value={box.w} onChange={(n) => setField('w', Number(n))} />
              <Field spec={{ kind: 'number', id: 'ch', label: 'Height', min: 16, max: src.size.h, default: src.size.h, suffix: 'px' }} value={box.h} onChange={(n) => setField('h', Number(n))} />
            </div>
            <p className="mv-note">Sizes are in the video's own pixels ({src.size.w} × {src.size.h}). The saved size is rounded down to even numbers.</p>
          </ExportPanel>
        </>
      ) : null}
    </VideoBench>
  );
}
