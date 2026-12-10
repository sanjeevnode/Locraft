import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { GifError, compositeFrames, parseGif, type GifInfo } from '@/engines/more/lib/media-gif-capture-gif';
import { MAX_GIF_FRAMES, loopLabel } from '@/engines/more/media-gif-capture';
import { FileStart, baseName, breathe, canvasBlob, useRecordOnce } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

interface Frame { index: number; delayCs: number; blob: Blob; url: string }
const PREVIEW_MAX = 200;
const MAX_PIXELS = 4096 * 4096;

/** Decodes a GIF with the batch's own decoder: every frame drawn with its disposal, as browsers play it. */
export default function GifFrameExtractor({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<GifInfo | null>(null);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const live = useRef<Frame[]>([]);
  live.current = frames;
  const run = useRef(0);
  const record = useRecordOnce(slug);
  useEffect(() => () => { run.current++; for (const f of live.current) URL.revokeObjectURL(f.url); }, []);

  const open = async (f: File | null) => {
    const id = ++run.current;
    for (const x of live.current) URL.revokeObjectURL(x.url);
    setFrames([]); setInfo(null); setError(null); setFile(f);
    if (!f) return;
    record();
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const gi = parseGif(bytes, MAX_GIF_FRAMES);
      if (gi.width * gi.height > MAX_PIXELS) throw new GifError('This GIF is too large to open here.');
      if (!gi.frames.length) throw new GifError('This GIF has no frames.');
      if (id !== run.current) return;
      setInfo(gi);
      setProgress(0);
      const c = document.createElement('canvas');
      c.width = gi.width; c.height = gi.height;
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(gi.width, gi.height);
      const out: Frame[] = [];
      for (const fr of compositeFrames(bytes, gi)) {
        // A newer file was opened: let go of what this run made.
        if (id !== run.current) { for (const x of out) URL.revokeObjectURL(x.url); return; }
        img.data.set(fr.rgba);
        ctx.putImageData(img, 0, 0);
        const blob = await canvasBlob(c);
        out.push({ index: fr.index, delayCs: fr.frame.delayCs, blob, url: URL.createObjectURL(blob) });
        setProgress((fr.index + 1) / gi.frames.length);
        if (fr.index % 8 === 7) { setFrames(out.slice()); await breathe(); }
      }
      setFrames(out.slice());
    } catch (e) {
      if (id === run.current) setError(e instanceof GifError ? e.message : 'This GIF could not be read.');
    } finally { if (id === run.current) setProgress(null); }
  };

  const nameOf = (f: Frame) => `${baseName(file?.name ?? 'gif')} frame ${String(f.index + 1).padStart(3, '0')}.png`;
  const zip = async () => {
    setZipBusy(true);
    try {
      const { zipSync } = await import('fflate');
      const entries: Record<string, Uint8Array> = {};
      for (const f of frames) entries[nameOf(f)] = new Uint8Array(await f.blob.arrayBuffer());
      downloadBlob(new Blob([zipSync(entries, { level: 0 }) as BlobPart], { type: 'application/zip' }), `${baseName(file?.name ?? 'gif')} frames.zip`);
    } catch {
      setError('The ZIP could not be made. Save the frames one by one instead.');
    } finally { setZipBusy(false); }
  };

  const totalCs = info ? info.frames.reduce((s, f) => s + (f.delayCs < 2 ? 10 : f.delayCs), 0) : 0;
  return (
    <>
      <style>{css}</style>
      <FileStart file={file} onFile={open} accept={{ label: 'GIF', types: 'image/gif,.gif' }} title="Drop a GIF to split into frames" hint="Each frame is saved as a PNG. The GIF stays on this device."
        meta={info ? `${info.width} × ${info.height} px, ${info.frames.length} frames, ${formatBytes(file?.size ?? 0)}` : undefined}>
        {error ? <Alert tone="danger" title="Could not open this GIF">{error}</Alert> : null}
        {info ? (
          <div className="mg-card">
            <dl className="mg-stats">
              <div className="mg-stat"><dt>Frames</dt><dd>{info.frames.length}</dd></div>
              <div className="mg-stat"><dt>Length</dt><dd>{(totalCs / 100).toFixed(2)} s</dd></div>
              <div className="mg-stat"><dt>Size</dt><dd>{info.width} × {info.height}</dd></div>
              <div className="mg-stat"><dt>Loop</dt><dd>{loopLabel(info.loop)}</dd></div>
            </dl>
            {info.truncated ? <Alert tone="warning" title="This GIF is cut short">The frames that could be read are shown.</Alert> : null}
            {info.frames.length >= MAX_GIF_FRAMES ? <p className="mg-note">Only the first {MAX_GIF_FRAMES} frames are read.</p> : null}
            {progress !== null ? <div className="mg-progress" role="status"><span className="mg-note">Reading frames: {Math.round(progress * 100)}%</span><progress max={1} value={progress} /></div> : null}
            {frames.length && progress === null ? <Button variant="primary" icon="download" disabled={zipBusy} onClick={zip}>{zipBusy ? 'Working…' : 'Download all (ZIP)'}</Button> : null}
          </div>
        ) : null}
        {frames.length ? (
          <ul className="mg-grid" aria-label="Frames">
            {frames.slice(0, PREVIEW_MAX).map((f) => (
              <li key={f.index} className="mg-frame">
                <img src={f.url} alt={`Frame ${f.index + 1}`} loading="lazy" />
                <div className="mg-frame__meta"><span>{f.index + 1}: {f.delayCs * 10} ms</span><button type="button" className="mg-link" onClick={() => downloadBlob(f.blob, nameOf(f))}>Save</button></div>
              </li>
            ))}
          </ul>
        ) : null}
        {frames.length > PREVIEW_MAX ? <p className="mg-note">The first {PREVIEW_MAX} are shown. The ZIP has all {frames.length}.</p> : null}
      </FileStart>
    </>
  );
}
