import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { MAX_SHEET_HEIGHT, clockTime, sheetLayout, sheetStamp, sheetTimes } from '@/engines/more/media-gif-capture';
import { Choice, Field, FileStart, NumInput, VIDEO_ACCEPT, baseName, breathe, canvasBlob, seekVideo, useBlobUrl, useRecordOnce, useVideoFile } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

const FONT = "'Instrument Sans', system-ui, sans-serif";

/** A contact sheet: N × M frames at even times, each with its timestamp, under a header about the file. */
export default function VideoThumbnailSheet({ slug }: { slug: string; name: string }) {
  const [file, setFile] = useState<File | null>(null);
  const vid = useVideoFile(file);
  const [cols, setCols] = useState(4);
  const [rows, setRows] = useState(4);
  const [width, setWidth] = useState(1600);
  const [bg, setBg] = useState('#111111');
  const [ink, setInk] = useState('#ffffff');
  const [header, setHeader] = useState(true);
  const [stamps, setStamps] = useState(true);
  const [format, setFormat] = useState<'png' | 'jpg'>('jpg');
  const [sheet, setSheet] = useState<Blob | null>(null);
  // What the sheet was made with, so the note and the file name stay true after the settings change.
  const [made, setMade] = useState<{ ext: 'png' | 'jpg'; frames: number; w: number; h: number; narrowed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const url = useBlobUrl(sheet);
  const cancel = useRef(false);
  const record = useRecordOnce(slug);
  const info = vid.info;
  useEffect(() => () => { cancel.current = true; }, []);
  const open = (f: File | null) => { cancel.current = true; setSheet(null); setMade(null); setError(null); setFile(f); };

  /** The layout for these settings, made narrower when it would be taller than a browser can draw. */
  const layoutFor = (srcW: number, srcH: number) => {
    const opts = (w: number) => ({ cols, rows, width: w, srcW, srcH, gap: Math.max(4, Math.round(w / 160)), header });
    let L = sheetLayout(opts(width));
    let narrowed = false;
    for (let w = width; L.height > MAX_SHEET_HEIGHT && w > 200; ) {
      w = Math.max(200, Math.floor(w * (MAX_SHEET_HEIGHT / L.height) * 0.98));
      L = sheetLayout(opts(w));
      narrowed = true;
    }
    return { L, narrowed };
  };

  const make = async () => {
    const v = vid.ref.current;
    if (!v || !info || !file) return;
    record();
    cancel.current = false;
    setSheet(null); setMade(null); setError(null); setProgress(0);
    v.pause();
    const ext = format;
    try {
      const { L, narrowed } = layoutFor(info.width, info.height);
      const c = document.createElement('canvas');
      c.width = L.width; c.height = L.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = bg; ctx.fillRect(0, 0, L.width, L.height);
      if (header) {
        const big = Math.round(L.header * 0.34), small = Math.round(L.header * 0.24);
        ctx.fillStyle = ink; ctx.textBaseline = 'alphabetic';
        ctx.font = `600 ${big}px ${FONT}`;
        let title = file.name;
        while (title.length > 4 && ctx.measureText(title).width > L.width - 32) title = `${title.slice(0, Math.floor(title.length / 2) - 2)}…${title.slice(Math.floor(title.length / 2) + 1)}`;
        ctx.fillText(title, 16, Math.round(L.header * 0.46));
        ctx.font = `400 ${small}px ${FONT}`;
        ctx.globalAlpha = 0.75;
        ctx.fillText(`${clockTime(info.duration, false)}   ${info.width} × ${info.height} px   ${formatBytes(file.size)}`, 16, Math.round(L.header * 0.82));
        ctx.globalAlpha = 1;
      }
      const times = sheetTimes(info.duration, cols * rows);
      const gap = info.duration / (cols * rows);
      for (let i = 0; i < times.length; i++) {
        if (cancel.current) return;
        await seekVideo(v, times[i]);
        const { x, y } = L.cells[i];
        ctx.drawImage(v, x, y, L.cellW, L.cellH);
        if (stamps) {
          const fs = Math.max(11, Math.round(L.cellW / 14));
          ctx.font = `600 ${fs}px ${FONT}`;
          const text = sheetStamp(times[i], gap);
          const tw = ctx.measureText(text).width;
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(x + L.cellW - tw - fs, y + L.cellH - fs * 1.6, tw + fs * 0.8, fs * 1.4);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(text, x + L.cellW - tw - fs * 0.6, y + L.cellH - fs * 0.5);
        }
        setProgress((i + 1) / times.length);
        await breathe();
      }
      setSheet(await canvasBlob(c, ext === 'png' ? 'image/png' : 'image/jpeg', 0.9));
      setMade({ ext, frames: times.length, w: L.width, h: L.height, narrowed });
    } catch {
      setError('The sheet could not be made. Try fewer rows or a smaller width.');
    } finally { setProgress(null); }
  };

  return (
    <>
      <style>{css}</style>
      <FileStart file={file} onFile={open} accept={VIDEO_ACCEPT} title="Drop a video to make a contact sheet" hint="One image with a grid of frames. The video stays on this device."
        meta={info ? `${clockTime(info.duration)}, ${info.width} × ${info.height} px, ${formatBytes(file?.size ?? 0)}` : undefined}>
        {vid.error ? <Alert tone="danger" title="Could not open this video">{vid.error}</Alert> : null}
        <div className="mg-split">
          <div className="mg-card">
            <div className="mg-stage">
              {url ? <img src={url} alt="The contact sheet" /> : null}
              {vid.url ? <video ref={vid.ref} src={vid.url} muted playsInline preload="auto" onLoadedMetadata={vid.onMeta} onError={vid.onError} hidden={!!url} controls aria-label="The video" /> : null}
            </div>
            {sheet && made ? <p className="mg-note"><b>{formatBytes(sheet.size)}</b>, {made.w} × {made.h} px, {made.frames} frames.{made.narrowed ? ` Made narrower to stay under ${MAX_SHEET_HEIGHT.toLocaleString('en-GB')} px tall.` : ''}</p> : null}
          </div>
          <div className="mg-card">
            <div className="mg-row">
              <Field label="Columns" htmlFor="ts-cols"><NumInput id="ts-cols" min={1} max={10} integer value={cols} onValue={setCols} /></Field>
              <Field label="Rows" htmlFor="ts-rows"><NumInput id="ts-rows" min={1} max={20} integer value={rows} onValue={setRows} /></Field>
            </div>
            <Field label="Sheet width in pixels" htmlFor="ts-width"><NumInput id="ts-width" min={400} max={4000} step={100} integer value={width} onValue={setWidth} /></Field>
            <div className="mg-row">
              <Field label="Background" htmlFor="ts-bg"><input id="ts-bg" className="mg-input" type="color" value={bg} onChange={(e) => setBg(e.target.value)} /></Field>
              <Field label="Text" htmlFor="ts-ink"><input id="ts-ink" className="mg-input" type="color" value={ink} onChange={(e) => setInk(e.target.value)} /></Field>
            </div>
            <label className="mg-check"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />Header with name, length and size</label>
            <label className="mg-check"><input type="checkbox" checked={stamps} onChange={(e) => setStamps(e.target.checked)} />Timestamps on frames</label>
            <Choice label="Format" value={format} onChange={setFormat} options={[['jpg', 'JPG'], ['png', 'PNG']]} />
            {progress !== null ? (
              <div className="mg-progress" role="status"><span className="mg-note">Taking frames: {Math.round(progress * 100)}%</span><progress max={1} value={progress} /></div>
            ) : <Button variant={sheet ? 'secondary' : 'primary'} disabled={!info} onClick={make}>{sheet ? 'Make it again' : 'Make sheet'}</Button>}
            {sheet && made ? <Button variant="primary" icon="download" onClick={() => downloadBlob(sheet, `${baseName(file!.name)} sheet.${made.ext}`)}>Download</Button> : null}
            {error ? <Alert tone="danger" title="Something went wrong">{error}</Alert> : null}
          </div>
        </div>
      </FileStart>
    </>
  );
}
