import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { area, col, rng, seg, sel } from '@/engines/kit';
import { messageFor } from '@/engines/errors';
import { downloadBlob } from '@/lib/download';
import { useHandoff } from '@/lib/handoff';
import { baseName } from '@/lib/format';
import { clamp } from '@/engines/more/lib/image-social';
import { canvasOf, encode, nextFrame, type FontKey, type SaveType } from '@/engines/more/lib/image-social-draw';
import { drawMeme, type MemeBox, type MemeRect, type MemeStyle } from '@/engines/more/lib/image-social-compose';
import { FileBar, Group, Opt, Start, Studio, firstImage, useDraw, useFonts, useRecordOnce, useSource } from '@/engines/more/lib/image-social-ui';
// Inlined, so these styles load only on this page, not on every tool page.
import css from './image-social.css?inline';

const MAX_BOXES = 6;
const START_BOXES: MemeBox[] = [
  { id: 'top', text: 'When the file never leaves', cx: 0.5, cy: 0.03, anchor: 'top' },
  { id: 'bottom', text: 'your own computer', cx: 0.5, cy: 0.97, anchor: 'bottom' },
];
const S = {
  font: sel('font', 'Font', 'display', [['display', 'Bricolage Grotesque'], ['sans', 'Instrument Sans'], ['mono', 'JetBrains Mono']]),
  size: rng('size', 'Text size', 4, 16, 10, '', 0.5),
  color: col('color', 'Text colour', '#ffffff'),
  outline: col('outline', 'Outline colour', '#000000'),
  upper: seg('upper', 'Case', 'upper', [['upper', 'UPPER CASE'], ['typed', 'As typed']]),
  format: seg('format', 'Save as', 'jpg', [['jpg', 'JPG'], ['png', 'PNG']]),
};
let seq = 0;

export default function MemeGenerator({ slug, name }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const { src, error, loading } = useSource(file);
  const [boxes, setBoxes] = useState<MemeBox[]>(START_BOXES);
  const [style, setStyle] = useState<MemeStyle>({ font: 'display', size: 10, color: '#ffffff', outline: '#000000', upper: true });
  const [format, setFormat] = useState<SaveType>('jpg');
  const [rects, setRects] = useState<MemeRect[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fonts = useFonts([800]);
  const view = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; pointer: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const record = useRecordOnce(slug);

  const open = (f: File | null) => {
    setFile(f); setNotice(null); setSelected(null);
    if (f) setFormat(/png|webp|gif/i.test(f.type) ? 'png' : 'jpg');
  };
  useHandoff((files) => open(firstImage(files)));

  const W = src?.preview.width ?? 1, H = src?.preview.height ?? 1;
  useDraw(view, (c) => {
    const ctx = c.getContext('2d');
    if (!ctx || !src) return;
    setRects(drawMeme(ctx, src.preview, c.width, c.height, boxes, style));
  }, [src, boxes, style, fonts]);

  const update = (id: string, patch: Partial<MemeBox>) => setBoxes((list) => list.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const add = () => {
    const id = `t${++seq}`;
    setBoxes((list) => [...list, { id, text: 'Your text', cx: 0.5, cy: 0.5, anchor: 'middle' }]);
    setSelected(id);
  };
  const remove = (id: string) => { setBoxes((list) => list.filter((b) => b.id !== id)); if (selected === id) setSelected(null); };
  const labelOf = (b: MemeBox, i: number) => (b.id === 'top' ? 'Top text' : b.id === 'bottom' ? 'Bottom text' : `Text ${i + 1}`);

  const onDown = (b: MemeBox) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stageRef.current!.setPointerCapture(e.pointerId);
    (e.currentTarget as HTMLElement).focus({ preventScroll: true });
    setSelected(b.id);
    drag.current = { id: b.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, cx: b.cx, cy: b.cy };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const r = stageRef.current!.getBoundingClientRect();
    update(d.id, { cx: clamp(d.cx + (e.clientX - d.x) / r.width, 0.05, 0.95), cy: clamp(d.cy + (e.clientY - d.y) / r.height, 0, 1) });
  };
  const onUp = () => { drag.current = null; };
  const onKey = (b: MemeBox) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (m[e.key]) { e.preventDefault(); update(b.id, { cx: clamp(b.cx + m[e.key][0], 0.05, 0.95), cy: clamp(b.cy + m[e.key][1], 0, 1) }); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && b.id !== 'top' && b.id !== 'bottom') { e.preventDefault(); remove(b.id); }
    if (e.key === 'Escape') { setSelected(null); (e.currentTarget as HTMLElement).blur(); }
  };

  async function download() {
    if (!src || !file) return;
    setBusy(true); setNotice(null);
    try {
      await nextFrame();
      const { canvas, ctx } = canvasOf(src.full.width, src.full.height);
      drawMeme(ctx, src.full, canvas.width, canvas.height, boxes, style);
      downloadBlob(await encode(canvas, format, 0.9), `${baseName(file.name)}-meme.${format}`);
      record();
    } catch (e) { setNotice(messageFor(e).message); }
    setBusy(false);
  }

  if (!file) return <><style>{css}</style><Start onFile={open} title="Drop a picture to make a meme" hint="Use your own picture. It stays on this device." error={error} /></>;

  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const stage = (
    <>
      {src ? (
        <div className="isx-view">
          <div className="isx-frame" style={{ width: `min(100%, calc(64vh * ${(W / H).toFixed(4)}))` }}>
            <canvas ref={view} className="isx-canvas" width={W} height={H} role="img" aria-label={`Meme: ${boxes.map((b) => b.text).join(' / ')}`} />
            <div ref={stageRef} className="isx-drag" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
              onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
              {boxes.map((b, i) => {
                const r = rects.find((x) => x.id === b.id);
                if (!r) return null;
                const box: CSSProperties = { left: pct(r.x, W), top: pct(r.y, H), width: pct(r.w, W), height: pct(r.h, H) };
                return (
                  <div key={b.id} className={['isx-box', selected === b.id ? 'isx-box--on' : '', drag.current?.id === b.id ? 'isx-box--drag' : ''].join(' ')} style={box}
                    tabIndex={0} role="button" aria-label={`${labelOf(b, i)}. Drag or use the arrow keys to move it.`}
                    onPointerDown={onDown(b)} onFocus={() => setSelected(b.id)} onKeyDown={onKey(b)} />
                );
              })}
            </div>
          </div>
        </div>
      ) : <div className="isx-view"><p className="isx-note">{loading ? 'Opening the picture…' : ''}</p></div>}
      {error ? <Alert tone="danger" title="Could not open this file">{error}</Alert> : null}
      <p className="isx-note">Drag any text to move it. Long text gets smaller to fit in three lines.</p>
    </>
  );

  const panel = (
    <>
      <Group title="Text" id="meme-text">
        <div className="isx-boxes">
          {boxes.map((b, i) => (
            <div key={b.id} className={b.id === 'top' || b.id === 'bottom' ? undefined : 'isx-boxrow'}>
              <Opt spec={area(`box-${b.id}`, labelOf(b, i), '', b.id === 'top' ? 'Top text' : b.id === 'bottom' ? 'Bottom text' : 'Text', 2)} value={b.text} set={(v) => update(b.id, { text: v })} />
              {b.id === 'top' || b.id === 'bottom' ? null : <Button size="sm" variant="ghost" onClick={() => remove(b.id)} aria-label={`Remove ${labelOf(b, i).toLowerCase()}`}>Remove</Button>}
            </div>
          ))}
        </div>
        <Button size="sm" icon="plus" onClick={add} disabled={boxes.length >= MAX_BOXES}>Add text box</Button>
      </Group>
      <Group title="Style" id="meme-style">
        <Opt spec={S.font} value={style.font} set={(v) => setStyle((s) => ({ ...s, font: v as FontKey }))} />
        <Opt spec={S.size} value={style.size} set={(v) => setStyle((s) => ({ ...s, size: v }))} />
        <div className="isx-pair">
          <Opt spec={S.color} value={style.color} set={(v) => setStyle((s) => ({ ...s, color: v }))} />
          <Opt spec={S.outline} value={style.outline} set={(v) => setStyle((s) => ({ ...s, outline: v }))} />
        </div>
        <Opt spec={S.upper} value={style.upper ? 'upper' : 'typed'} set={(v) => setStyle((s) => ({ ...s, upper: v === 'upper' }))} />
      </Group>
      <Group title="Download" id="meme-save">
        <Opt spec={S.format} value={format} set={(v) => setFormat(v as SaveType)} />
        <Button variant="primary" size="lg" block icon="download" onClick={download} disabled={!src || busy} aria-busy={busy || undefined}>{busy ? 'Working…' : 'Download'}</Button>
        {notice ? <Alert tone="danger" title="Could not save the meme">{notice}</Alert> : null}
        <p className="isx-note">Saved at the picture’s own size, made on this device.</p>
      </Group>
    </>
  );

  return (
    <>
      <style>{css}</style>
      <Studio label={name} head={<FileBar file={file} src={src} onFile={open} />} stage={stage} panel={panel} />
    </>
  );
}
