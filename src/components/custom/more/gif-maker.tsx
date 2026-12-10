import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { GifEncoder } from '@/engines/more/lib/media-gif-capture-gif';
import { loopLabel, loopValue, msToCs, placeImage } from '@/engines/more/media-gif-capture';
import { Choice, Field, NumInput, breathe, useRecordOnce } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

type Fit = 'fit' | 'fill' | 'first';
type Loop = 'forever' | 'once' | 'times';
interface Frame { id: number; file: File; url: string; bitmap: ImageBitmap; delay: number | null }
const MAX_FRAMES = 200;
/** Longest side kept in memory per image. The GIF is at most 1600 px, so a 24-megapixel photo is shrunk on opening. */
const MAX_SIDE = 1600;
let nextId = 1;

/** Images in, one animated GIF out: reorder, set each frame's time, fit them to one size. */
export default function GifMaker({ slug }: { slug: string; name: string }) {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [delay, setDelay] = useState(500);
  const [fit, setFit] = useState<Fit>('fit');
  const [width, setWidth] = useState(480);
  const [height, setHeight] = useState(480);
  const [bg, setBg] = useState('#ffffff');
  const [loop, setLoop] = useState<Loop>('forever');
  const [times, setTimes] = useState(3);
  const [dither, setDither] = useState(true);
  const [gif, setGif] = useState<Blob | null>(null);
  // What the GIF was made from, so the line under it stays true after the frames or settings change.
  const [made, setMade] = useState<{ w: number; h: number; count: number; ms: number; loop: number | null } | null>(null);
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const record = useRecordOnce(slug);
  const live = useRef<Frame[]>([]);
  live.current = frames;

  useEffect(() => () => { for (const f of live.current) { URL.revokeObjectURL(f.url); f.bitmap.close(); } }, []);
  useEffect(() => {
    if (!gif) { setGifUrl(null); return; }
    const u = URL.createObjectURL(gif); setGifUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [gif]);

  const add = async (files: File[]) => {
    setNote(null);
    const room = MAX_FRAMES - frames.length;
    const added: Frame[] = [];
    let failed = 0;
    for (const file of files.slice(0, Math.max(0, room))) {
      try {
        let bitmap = await createImageBitmap(file);
        const side = Math.max(bitmap.width, bitmap.height);
        if (side > MAX_SIDE) {
          const k = MAX_SIDE / side;
          const small = await createImageBitmap(bitmap, { resizeWidth: Math.max(1, Math.round(bitmap.width * k)), resizeHeight: Math.max(1, Math.round(bitmap.height * k)), resizeQuality: 'high' });
          bitmap.close();
          bitmap = small;
        }
        added.push({ id: nextId++, file, url: URL.createObjectURL(file), bitmap, delay: null });
      } catch { failed++; }
    }
    if (files.length > room) setNote(`Only the first ${MAX_FRAMES} images are used.`);
    else if (failed) setNote(`${failed} file${failed > 1 ? 's' : ''} could not be opened as an image.`);
    if (!frames.length && added.length) { setWidth(Math.min(800, added[0].bitmap.width)); setHeight(Math.round(Math.min(800, added[0].bitmap.width) * added[0].bitmap.height / added[0].bitmap.width)); }
    setFrames((f) => [...f, ...added]);
    setGif(null);
  };
  const move = (i: number, d: number) => setFrames((f) => { const n = f.slice(); const j = i + d; if (j < 0 || j >= n.length) return f; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const remove = (i: number) => setFrames((f) => { const gone = f[i]; URL.revokeObjectURL(gone.url); gone.bitmap.close(); return f.filter((_, k) => k !== i); });
  const setFrameDelay = (i: number, v: number | null) => setFrames((f) => f.map((x, k) => (k === i ? { ...x, delay: v } : x)));

  const first = frames[0]?.bitmap;
  const W = fit === 'first' && first ? first.width : Math.max(16, Math.min(1600, Math.round(width)));
  const H = fit === 'first' && first ? first.height : Math.max(16, Math.min(1600, Math.round(height)));

  const make = async () => {
    if (!frames.length) return;
    record();
    setProgress(0); setGif(null); setMade(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const enc = new GifEncoder(W, H, { loop: loopValue(loop, times) });
      for (let i = 0; i < frames.length; i++) {
        const f = frames[i];
        ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
        const p = placeImage(fit === 'fill' ? 'fill' : 'fit', f.bitmap.width, f.bitmap.height, W, H);
        ctx.drawImage(f.bitmap, p.x, p.y, p.w, p.h);
        enc.addFrame(ctx.getImageData(0, 0, W, H).data, { delayCs: msToCs(f.delay ?? delay), dither, optimize: true });
        setProgress((i + 1) / frames.length);
        await breathe();
      }
      setGif(new Blob([enc.finish() as BlobPart], { type: 'image/gif' }));
      setMade({ w: W, h: H, count: frames.length, ms: total, loop: loopValue(loop, times) });
    } catch {
      setNote('The GIF could not be made. Try fewer or smaller images.');
    } finally { setProgress(null); }
  };

  const total = frames.reduce((s, f) => s + (f.delay ?? delay), 0);
  return (
    <>
      <style>{css}</style>
      <div className="mg">
        <Dropzone onFiles={add} accept="JPG, PNG, WebP" acceptTypes="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple title={frames.length ? 'Add more images' : 'Drop images to make a GIF'} hint="Each image becomes one frame. They stay on this device." buttonLabel="Choose images" compact={frames.length > 0} />
        {note ? <Alert tone="info" title="Note">{note}</Alert> : null}
        {frames.length ? (
          <div className="mg-split">
            <div className="mg-card">
              <h2 className="mg-card__title">Frames ({frames.length})</h2>
              <ol className="mg-thumbs">
                {frames.map((f, i) => (
                  <li key={f.id} className="mg-thumb">
                    <img src={f.url} alt="" />
                    <div className="mg-thumb__body">
                      <span className="mg-thumb__name" title={f.file.name}>{i + 1}. {f.file.name}</span>
                      <label className="mg-thumb__time">Time in ms
                        <FrameTime value={f.delay} fallback={delay} label={`Time for frame ${i + 1} in milliseconds`} onValue={(v) => setFrameDelay(i, v)} />
                      </label>
                    </div>
                    <div className="mg-thumb__tools">
                      <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move frame ${i + 1} up`}>Up</Button>
                      <Button size="sm" variant="ghost" disabled={i === frames.length - 1} onClick={() => move(i, 1)} aria-label={`Move frame ${i + 1} down`}>Down</Button>
                      <Button size="sm" variant="ghost" onClick={() => remove(i)} aria-label={`Remove frame ${i + 1}`}>Remove</Button>
                    </div>
                  </li>
                ))}
              </ol>
              {gifUrl ? (
                <div className="mg-field">
                  <span className="mg-field__label">Your GIF</span>
                  <div className="mg-stage mg-stage--check"><img src={gifUrl} alt="The animated GIF" width={made?.w} height={made?.h} /></div>
                  {made ? <p className="mg-note"><b>{formatBytes(gif!.size)}</b>, {made.w} × {made.h} px, {made.count} frames, {(made.ms / 1000).toFixed(2)} s, {loopLabel(made.loop).toLowerCase()}.</p> : null}
                </div>
              ) : null}
            </div>
            <div className="mg-card">
              <Field label="Time per frame in ms" htmlFor="gm-delay" note="Frames with their own time keep it.">
                <NumInput id="gm-delay" min={20} max={60000} step={10} integer value={delay} onValue={setDelay} />
              </Field>
              <Choice label="Size" value={fit} onChange={setFit} options={[['fit', 'Fit'], ['fill', 'Fill'], ['first', 'First image']]} />
              {fit !== 'first' ? (
                <div className="mg-row">
                  <Field label="Width" htmlFor="gm-w"><NumInput id="gm-w" min={16} max={1600} integer value={width} onValue={setWidth} /></Field>
                  <Field label="Height" htmlFor="gm-h"><NumInput id="gm-h" min={16} max={1600} integer value={height} onValue={setHeight} /></Field>
                </div>
              ) : <p className="mg-note">{W} × {H} px, the size of the first image (up to {MAX_SIDE} px). Others are fitted inside it.</p>}
              <Field label="Background" htmlFor="gm-bg"><input id="gm-bg" className="mg-input" type="color" value={bg} onChange={(e) => setBg(e.target.value)} /></Field>
              <Choice label="Loop" value={loop} onChange={setLoop} options={[['forever', 'Forever'], ['once', 'Once'], ['times', 'Times']]} />
              {loop === 'times' ? <Field label="Plays" htmlFor="gm-times"><NumInput id="gm-times" min={2} max={100} integer value={times} onValue={setTimes} /></Field> : null}
              <label className="mg-check"><input type="checkbox" checked={dither} onChange={(e) => setDither(e.target.checked)} />Dithering (smoother photos)</label>
              {progress !== null ? (
                <div className="mg-progress" role="status"><span className="mg-note">Making the GIF: {Math.round(progress * 100)}%</span><progress max={1} value={progress} /></div>
              ) : <Button variant={gif ? 'secondary' : 'primary'} onClick={make}>{gif ? 'Make it again' : 'Make GIF'}</Button>}
              {gif ? <Button variant="primary" icon="download" onClick={() => downloadBlob(gif, 'animation.gif')}>Download</Button> : null}
              <p className="mg-note">GIFs have at most 256 colours per frame, so photos may look grainy.</p>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}

/** A frame's own time: empty means it uses the time for every frame. Typing is free; the value is kept within 20–60000 ms. */
function FrameTime({ value, fallback, label, onValue }: { value: number | null; fallback: number; label: string; onValue: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const read = (t: string) => { const n = Math.round(Number(t)); return t.trim() !== '' && Number.isFinite(n) ? n : NaN; };
  return (
    <input className="mg-input" type="number" inputMode="numeric" min={20} max={60000} step={10} placeholder={String(fallback)} value={text} aria-label={label}
      onChange={(e) => { setText(e.target.value); const n = read(e.target.value); if (e.target.value.trim() === '') onValue(null); else if (n >= 20 && n <= 60000) onValue(n); }}
      onBlur={() => { const n = read(text); if (!Number.isFinite(n)) { setText(''); onValue(null); } else { const v = Math.max(20, Math.min(60000, n)); setText(String(v)); onValue(v); } }} />
  );
}
