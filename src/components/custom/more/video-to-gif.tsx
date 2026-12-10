import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { GifEncoder, PaletteBuilder } from '@/engines/more/lib/media-gif-capture-gif';
import { MAX_GIF_SECONDS, clampClip, clockTime, estimateGifBytes, fitWidth, frameDelays, gifFrameTimes, loopLabel, loopValue, parseClock } from '@/engines/more/media-gif-capture';
import { Choice, Field, FileStart, NumInput, VIDEO_ACCEPT, baseName, breathe, grabFrame, seekVideo, useBlobUrl, useRecordOnce, useVideoFile } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

type Loop = 'forever' | 'once' | 'times';
type Colors = '32' | '64' | '128' | '256';

/** Seeks the video to each frame time, draws it, and writes it into the GIF straight away, so memory stays small. */
export default function VideoToGif({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const vid = useVideoFile(file);
  const [startText, setStartText] = useState('0');
  const [endText, setEndText] = useState('5');
  const [fps, setFps] = useState(12);
  const [width, setWidth] = useState(480);
  const [loop, setLoop] = useState<Loop>('forever');
  const [times, setTimes] = useState(3);
  const [colors, setColors] = useState<Colors>('256');
  const [palette, setPalette] = useState<'frame' | 'shared'>('frame');
  const [dither, setDither] = useState(true);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [gif, setGif] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gifUrl = useBlobUrl(gif);
  const cancel = useRef(false);
  // The size estimate seeks the same video, so making the GIF waits for it and it never runs during one.
  const estimating = useRef<Promise<void> | null>(null);
  const making = useRef(false);
  const record = useRecordOnce(slug);
  const info = vid.info;

  // A fresh video: the clip is its first five seconds and the width at most 480.
  useEffect(() => {
    if (!info) return;
    setStartText('0');
    setEndText(String(Math.min(5, Math.floor(info.duration * 10) / 10)));
    setWidth(Math.min(480, info.width));
  }, [info]);
  useEffect(() => () => { cancel.current = true; }, []);

  const clip = clampClip(parseClock(startText), parseClock(endText), info?.duration ?? 0);
  const badTime = !Number.isFinite(parseClock(startText)) || !Number.isFinite(parseClock(endText));
  const frameTimes = gifFrameTimes(clip.start, clip.end, fps);
  const size = info ? fitWidth(info.width, info.height, width, Math.min(1280, info.width)) : { width: 0, height: 0 };
  const settings = `${clip.start}|${clip.end}|${fps}|${size.width}|${colors}|${dither}|${palette}`;

  // The size estimate: one frame from the middle of the clip, encoded with these settings. It waits while a GIF is
  // being made and runs again afterwards.
  useEffect(() => {
    const v = vid.ref.current;
    if (!info || !v || progress !== null || badTime) return;
    setEstimate(null);
    let alive = true;
    const t = window.setTimeout(() => {
      if (making.current) return;
      estimating.current = (async () => {
        const keep = v.currentTime;
        await seekVideo(v, (clip.start + clip.end) / 2);
        if (!alive || making.current) return;
        const c = grabFrame(v, size.width, size.height);
        const enc = new GifEncoder(size.width, size.height, {});
        enc.addFrame(c.getContext('2d')!.getImageData(0, 0, size.width, size.height).data, { delayCs: 10, colors: Number(colors), dither });
        await seekVideo(v, keep);
        if (alive) setEstimate(estimateGifBytes(enc.size, frameTimes.length, true));
      })().catch(() => {}).finally(() => { estimating.current = null; });
    }, 400);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, info, progress === null]);

  const open = (f: File | null) => { cancel.current = true; setFile(f); setGif(null); setError(null); setEstimate(null); setProgress(null); };

  const make = async () => {
    const v = vid.ref.current;
    if (!v || !info) return;
    record();
    cancel.current = false;
    making.current = true;
    setGif(null); setError(null); setProgress(0);
    v.pause();
    try {
      if (estimating.current) await estimating.current;
      const w = size.width, h = size.height;
      const loopV = loopValue(loop, times);
      let shared: Uint8Array | undefined;
      if (palette === 'shared') {
        // One palette for the whole GIF, from up to 12 frames spread over the clip.
        const pb = new PaletteBuilder(Number(colors));
        const picks = frameTimes.filter((_, i) => i % Math.max(1, Math.ceil(frameTimes.length / 12)) === 0);
        for (const t of picks) {
          if (cancel.current) return;
          await seekVideo(v, t);
          pb.add(grabFrame(v, w, h).getContext('2d')!.getImageData(0, 0, w, h).data, 2);
        }
        shared = pb.build(Number(colors));
      }
      const enc = new GifEncoder(w, h, { loop: loopV, palette: shared });
      const delays = frameDelays(frameTimes.length, fps);
      for (let i = 0; i < frameTimes.length; i++) {
        if (cancel.current) { setProgress(null); return; }
        await seekVideo(v, frameTimes[i]);
        const data = grabFrame(v, w, h).getContext('2d')!.getImageData(0, 0, w, h).data;
        enc.addFrame(data, { delayCs: delays[i], colors: Number(colors), dither, optimize: true });
        setProgress((i + 1) / frameTimes.length);
        await breathe();
      }
      setGif(new Blob([enc.finish() as BlobPart], { type: 'image/gif' }));
    } catch {
      setError('The GIF could not be made. Try a shorter clip or a smaller width.');
    } finally {
      making.current = false;
      setProgress(null);
    }
  };

  const busy = progress !== null;
  return (
    <>
      <style>{css}</style>
      <FileStart file={file} onFile={open} accept={VIDEO_ACCEPT} title="Drop a video to turn into a GIF" hint={`Choose up to ${MAX_GIF_SECONDS} seconds. The video stays on this device.`}
        meta={info ? `${clockTime(info.duration)}, ${info.width} × ${info.height} px, ${formatBytes(file?.size ?? 0)}` : undefined}>
        {vid.error ? <Alert tone="danger" title="Could not open this video">{vid.error}</Alert> : null}
        <div className="mg-split">
          <div className="mg-card">
            <div className="mg-stage">
              {vid.url ? <video ref={vid.ref} src={vid.url} controls muted playsInline preload="auto" onLoadedMetadata={vid.onMeta} onError={vid.onError} aria-label="The video" /> : null}
            </div>
            <div className="mg-actions">
              <Button size="sm" disabled={!info} onClick={() => vid.ref.current && setStartText(String(Math.round(vid.ref.current.currentTime * 100) / 100))}>Start here</Button>
              <Button size="sm" disabled={!info} onClick={() => vid.ref.current && setEndText(String(Math.round(vid.ref.current.currentTime * 100) / 100))}>End here</Button>
              <span className="mg-note">Play or scrub the video, then mark the start and end.</span>
            </div>
            {gifUrl ? (
              <div className="mg-field">
                <span className="mg-field__label">Your GIF</span>
                <div className="mg-stage mg-stage--check"><img src={gifUrl} alt="The animated GIF" width={size.width} height={size.height} /></div>
                <p className="mg-note"><b>{formatBytes(gif!.size)}</b>, {size.width} × {size.height} px, {frameTimes.length} frames, {loopLabel(loopValue(loop, times)).toLowerCase()}.</p>
              </div>
            ) : null}
          </div>
          <div className="mg-card">
            <div className="mg-row">
              <Field label="Start" htmlFor="vg-start"><input id="vg-start" className="mg-input" inputMode="decimal" value={startText} onChange={(e) => setStartText(e.target.value)} /></Field>
              <Field label="End" htmlFor="vg-end"><input id="vg-end" className="mg-input" inputMode="decimal" value={endText} onChange={(e) => setEndText(e.target.value)} /></Field>
            </div>
            {badTime ? <p className="mg-note">Write times as seconds (12.5) or minutes and seconds (1:05).</p>
              : <p className="mg-note"><b>{clockTime(clip.end - clip.start)}</b> from {clockTime(clip.start)}.{clip.trimmed ? ` Shortened to ${MAX_GIF_SECONDS} seconds, the longest a GIF can be here.` : ''}</p>}
            <Field label={`Frames per second: ${fps}`} htmlFor="vg-fps"><input id="vg-fps" className="mg-range" type="range" min={5} max={25} value={fps} onChange={(e) => setFps(Number(e.target.value))} /></Field>
            <Field label="Width in pixels" htmlFor="vg-width" note={info ? `${size.width} × ${size.height} px` : undefined}>
              <NumInput id="vg-width" min={32} max={1280} step={10} integer value={width} onValue={setWidth} />
            </Field>
            <Choice label="Colours" value={colors} onChange={setColors} options={[['32', '32'], ['64', '64'], ['128', '128'], ['256', '256']]} />
            <Choice label="Palette" value={palette} onChange={setPalette} options={[['frame', 'Per frame'], ['shared', 'One for all']]} />
            <label className="mg-check"><input type="checkbox" checked={dither} onChange={(e) => setDither(e.target.checked)} />Dithering (smoother gradients)</label>
            <Choice label="Loop" value={loop} onChange={setLoop} options={[['forever', 'Forever'], ['once', 'Once'], ['times', 'Times']]} />
            {loop === 'times' ? <Field label="Plays" htmlFor="vg-times"><NumInput id="vg-times" min={2} max={100} integer value={times} onValue={setTimes} /></Field> : null}
            <dl className="mg-stats">
              <div className="mg-stat"><dt>Frames</dt><dd>{info && !badTime ? frameTimes.length : '–'}</dd></div>
              <div className="mg-stat"><dt>About</dt><dd>{estimate ? formatBytes(estimate) : '–'}</dd></div>
            </dl>
            {busy ? (
              <div className="mg-progress" role="status">
                <span className="mg-note">Making the GIF: {Math.round(progress! * 100)}%</span>
                <progress max={1} value={progress!} />
                <Button size="sm" variant="ghost" onClick={() => { cancel.current = true; }}>Cancel</Button>
              </div>
            ) : (
              <Button variant={gif ? 'secondary' : 'primary'} disabled={!info || badTime} onClick={make}>{gif ? 'Make it again' : 'Make GIF'}</Button>
            )}
            {gif ? <Button variant="primary" icon="download" onClick={() => downloadBlob(gif, `${baseName(file!.name)}.gif`)}>Download</Button> : null}
            {error ? <Alert tone="danger" title="Something went wrong">{error}</Alert> : null}
            <p className="mg-note">The size is a guess from one frame. Busy scenes make bigger GIFs.</p>
          </div>
        </div>
      </FileStart>
    </>
  );
}
