import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { MAX_EXTRACT_FRAMES, clockTime, extractTimes, fileTime, type ExtractMode } from '@/engines/more/media-gif-capture';
import { Choice, Field, FileStart, NumInput, VIDEO_ACCEPT, baseName, breathe, canvasBlob, grabFrame, seekVideo, useRecordOnce, useVideoFile } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

interface Shot { t: number; blob: Blob; url: string; ext: 'png' | 'jpg' }
const PREVIEW_MAX = 120;

/** Frames every N seconds, every Nth frame, or at marked times, as PNG or JPG, one by one or in a ZIP. */
export default function VideoFrameExtractor({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const vid = useVideoFile(file);
  const [mode, setMode] = useState<ExtractMode>('seconds');
  const [every, setEvery] = useState(1);
  const [nth, setNth] = useState(10);
  const [fps, setFps] = useState(30);
  const [marks, setMarks] = useState<number[]>([]);
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [shots, setShots] = useState<Shot[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef(false);
  const shotsRef = useRef<Shot[]>([]);
  shotsRef.current = shots;
  const record = useRecordOnce(slug);
  const info = vid.info;

  const clear = () => { for (const s of shotsRef.current) URL.revokeObjectURL(s.url); setShots([]); };
  useEffect(() => () => { cancel.current = true; for (const s of shotsRef.current) URL.revokeObjectURL(s.url); }, []);
  const open = (f: File | null) => { cancel.current = true; clear(); setMarks([]); setFile(f); };

  const plan = extractTimes(mode, info?.duration ?? 0, { every, nth, fps, marks });
  const mark = () => { const v = vid.ref.current; if (v) setMarks((m) => [...m, Math.round(v.currentTime * 1000) / 1000]); };

  const run = async () => {
    const v = vid.ref.current;
    if (!v || !info || !plan.times.length) return;
    record();
    cancel.current = false;
    clear();
    setError(null);
    v.pause();
    setProgress(0);
    const out: Shot[] = [];
    const ext = format;
    try {
      for (let i = 0; i < plan.times.length; i++) {
        if (cancel.current) break;
        await seekVideo(v, plan.times[i]);
        const c = grabFrame(v, info.width, info.height);
        const blob = await canvasBlob(c, ext === 'png' ? 'image/png' : 'image/jpeg', 0.92);
        out.push({ t: plan.times[i], blob, url: URL.createObjectURL(blob), ext });
        setProgress((i + 1) / plan.times.length);
        if (i % 4 === 3) setShots(out.slice());
        await breathe();
      }
      setShots(out.slice());
    } catch {
      setShots(out.slice());
      setError('Some frames could not be saved. The video may be too large for this device.');
    } finally { setProgress(null); }
  };

  const nameOf = (s: Shot) => `${baseName(file?.name ?? 'video')} ${fileTime(s.t)}.${s.ext}`;
  const zip = async () => {
    setZipBusy(true);
    try {
      const { zipSync } = await import('fflate');
      const entries: Record<string, Uint8Array> = {};
      for (const s of shots) entries[nameOf(s)] = new Uint8Array(await s.blob.arrayBuffer());
      const bytes = zipSync(entries, { level: 0 });
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/zip' }), `${baseName(file?.name ?? 'video')} frames.zip`);
    } catch {
      setError('The ZIP could not be made. Save the frames one by one, or take fewer.');
    } finally { setZipBusy(false); }
  };

  const total = shots.reduce((s, x) => s + x.blob.size, 0);
  return (
    <>
      <style>{css}</style>
      <FileStart file={file} onFile={open} accept={VIDEO_ACCEPT} title="Drop a video to take frames from" hint="Save stills as PNG or JPG. The video stays on this device."
        meta={info ? `${clockTime(info.duration)}, ${info.width} × ${info.height} px, ${formatBytes(file?.size ?? 0)}` : undefined}>
        {vid.error ? <Alert tone="danger" title="Could not open this video">{vid.error}</Alert> : null}
        <div className="mg-split">
          <div className="mg-card">
            <div className="mg-stage">
              {vid.url ? <video ref={vid.ref} src={vid.url} controls muted playsInline preload="auto" onLoadedMetadata={vid.onMeta} onError={vid.onError} aria-label="The video" /> : null}
            </div>
            {mode === 'marked' ? (
              <div className="mg-actions">
                <Button size="sm" disabled={!info} onClick={mark}>Mark this moment</Button>
                <span className="mg-note">{marks.length ? `${marks.length} marked: ${marks.slice(-4).map((m) => clockTime(m)).join(', ')}` : 'Play or scrub, then mark the moments you want.'}</span>
                {marks.length ? <Button size="sm" variant="ghost" onClick={() => setMarks([])}>Clear marks</Button> : null}
              </div>
            ) : null}
          </div>
          <div className="mg-card">
            <Choice label="Take a frame" value={mode} onChange={setMode} options={[['seconds', 'By time'], ['frames', 'By count'], ['marked', 'At marks']]} />
            {mode === 'seconds' ? <Field label="Seconds between frames" htmlFor="fe-every"><NumInput id="fe-every" min={0.1} max={3600} step={0.1} value={every} onValue={setEvery} /></Field> : null}
            {mode === 'frames' ? (
              <div className="mg-row">
                <Field label="Every Nth frame" htmlFor="fe-nth"><NumInput id="fe-nth" min={1} max={100000} integer value={nth} onValue={setNth} /></Field>
                <Field label="Video frame rate" htmlFor="fe-fps"><NumInput id="fe-fps" min={1} max={240} step={0.01} value={fps} onValue={setFps} /></Field>
              </div>
            ) : null}
            <Choice label="Format" value={format} onChange={setFormat} options={[['png', 'PNG'], ['jpg', 'JPG']]} />
            <p className="mg-note">{info ? <><b>{plan.times.length}</b> frames at {info.width} × {info.height} px.</> : 'Loading the video…'}{plan.capped ? ` Only the first ${MAX_EXTRACT_FRAMES} are taken.` : ''}</p>
            {progress !== null ? (
              <div className="mg-progress" role="status">
                <span className="mg-note">Taking frames: {Math.round(progress * 100)}%</span>
                <progress max={1} value={progress} />
                <Button size="sm" variant="ghost" onClick={() => { cancel.current = true; }}>Stop</Button>
              </div>
            ) : <Button variant={shots.length ? 'secondary' : 'primary'} disabled={!info || !plan.times.length} onClick={run}>Take frames</Button>}
            {shots.length && progress === null ? <Button variant="primary" icon="download" disabled={zipBusy} onClick={zip}>{zipBusy ? 'Working…' : `Download all (ZIP, ${formatBytes(total)})`}</Button> : null}
            {error ? <Alert tone="danger" title="Something went wrong">{error}</Alert> : null}
          </div>
        </div>
        {shots.length ? (
          <div className="mg-card">
            <h2 className="mg-card__title">{shots.length} frames</h2>
            <ul className="mg-grid">
              {shots.slice(0, PREVIEW_MAX).map((s) => (
                <li key={s.t} className="mg-frame">
                  <img src={s.url} alt={`Frame at ${clockTime(s.t)}`} loading="lazy" />
                  <div className="mg-frame__meta"><span>{clockTime(s.t)}</span><button type="button" className="mg-link" onClick={() => downloadBlob(s.blob, nameOf(s))}>Save</button></div>
                </li>
              ))}
            </ul>
            {shots.length > PREVIEW_MAX ? <p className="mg-note">The first {PREVIEW_MAX} are shown. The ZIP has all {shots.length}.</p> : null}
          </div>
        ) : null}
      </FileStart>
    </>
  );
}
