import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import { FileName } from '@/components/custom/shared';
import { messageFor } from '@/engines/errors';
import { formatBytes, extensionOf } from '@/lib/format';
import { useHandoff } from '@/lib/handoff';
import { MockupStyles, fmtPx, useRecordOnce } from '@/engines/more/lib/image-mockups-ui';
import { clamp } from '@/engines/more/lib/image-mockups-draw';

const TYPES = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp,image/svg+xml,image/x-icon,image/heic,image/heif,image/tiff,.jpg,.jpeg,.jfif,.png,.webp,.gif,.avif,.bmp,.svg,.ico,.heic,.heif,.tif,.tiff';
const LABEL = 'JPG · PNG · WebP · GIF · AVIF · BMP · SVG · HEIC · TIFF';
const MIN_ZOOM = 0.02, MAX_ZOOM = 32;
const isHeic = (f: File) => /^image\/hei[cf]$/.test(f.type) || /\.(heic|heif)$/i.test(f.name);
const isTiff = (f: File) => f.type === 'image/tiff' || /\.tiff?$/i.test(f.name);
const isSvg = (f: File) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
const typeName = (f: File) => (f.type ? f.type.replace('image/', '').replace('svg+xml', 'svg').replace('x-icon', 'ico').toUpperCase() : extensionOf(f.name).toUpperCase() || 'Unknown');

interface Details { rows: [string, string][] }
/** Camera, lens, date and exposure from the file's own EXIF block, read on this device. */
async function readDetails(f: File): Promise<[string, string][]> {
  if (isSvg(f) || /gif|bmp|icon/.test(f.type)) return [];
  try {
    const exifr = (await import('exifr')).default;
    const d = await exifr.parse(f, { tiff: true, exif: true, gps: false, xmp: false, icc: false, iptc: false, mergeOutput: true, reviveValues: true });
    if (!d) return [];
    const rows: [string, string][] = [];
    const camera = [d.Make, d.Model].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (camera) rows.push(['Camera', camera]);
    if (d.LensModel) rows.push(['Lens', String(d.LensModel)]);
    const date = d.DateTimeOriginal ?? d.CreateDate ?? d.ModifyDate;
    if (date instanceof Date && !Number.isNaN(date.getTime())) rows.push(['Taken', date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })]);
    const exp: string[] = [];
    if (typeof d.ExposureTime === 'number') exp.push(d.ExposureTime >= 1 ? `${d.ExposureTime} s` : `1/${Math.round(1 / d.ExposureTime)} s`);
    if (typeof d.FNumber === 'number') exp.push(`f/${d.FNumber}`);
    if (d.ISO) exp.push(`ISO ${d.ISO}`);
    if (typeof d.FocalLength === 'number') exp.push(`${Math.round(d.FocalLength)} mm`);
    if (exp.length) rows.push(['Exposure', exp.join(', ')]);
    return rows;
  } catch { return []; }
}

/** A picture the browser can show: the file itself, or a PNG made from HEIC and TIFF. */
async function viewable(f: File): Promise<Blob> {
  if (isHeic(f)) return (await import('@/engines/formats')).convertHeic(f, 'image/png');
  if (isTiff(f)) return (await import('@/engines/formats')).convertTiff(f, 'image/png');
  return f;
}
async function makeThumb(f: File): Promise<string | null> {
  if (isHeic(f) || isTiff(f)) return null;
  if (isSvg(f)) return URL.createObjectURL(f);
  try {
    const bmp = await createImageBitmap(f, { resizeHeight: 112, resizeQuality: 'medium' });
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.8));
    c.width = 0;
    return blob ? URL.createObjectURL(blob) : null;
  } catch { return null; }
}

/** Opens one or many pictures: zoom, pan, fit, actual size, rotate, next and previous, full screen and details. */
export default function ImageViewer({ slug }: { slug: string; name: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [index, setIndex] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const [details, setDetails] = useState<Details | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [rot, setRot] = useState(0);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [said, setSaid] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const urls = useRef<Set<string>>(new Set());
  const record = useRecordOnce(slug);
  const file = files[index] ?? null;

  const addFiles = useCallback((list: File[]) => {
    const imgs = list.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|jfif|png|webp|gif|avif|bmp|svg|ico|heic|heif|tiff?)$/i.test(f.name));
    if (!imgs.length) { setError('None of these files is a picture this viewer can open.'); return; }
    setError(null);
    setFiles((prev) => { if (!prev.length) setIndex(0); return [...prev, ...imgs].slice(0, 500); });
    record(imgs.length);
  }, [record]);
  useHandoff(addFiles);
  const closeAll = () => {
    for (const u of urls.current) URL.revokeObjectURL(u);
    urls.current.clear();
    setFiles([]); setThumbs({}); setUrl(null); setNatural(null); setIndex(0); setDetails(null); setError(null);
  };
  useEffect(() => () => { for (const u of urls.current) URL.revokeObjectURL(u); urls.current.clear(); }, []);

  // The shown picture: one object URL at a time.
  useEffect(() => {
    if (!file) return;
    let alive = true, made: string | null = null;
    setLoading(true); setError(null); setNatural(null); setDetails(null); setRot(0); setFitMode(true); setOff({ x: 0, y: 0 });
    (async () => {
      try {
        const blob = await viewable(file);
        if (!alive) return;
        made = URL.createObjectURL(blob);
        urls.current.add(made);
        setUrl(made);
      } catch (e) { if (alive) { setError(messageFor(e).message); setUrl(null); setLoading(false); } }
      const rows = await readDetails(file);
      if (alive) setDetails({ rows });
    })();
    return () => { alive = false; if (made) { URL.revokeObjectURL(made); urls.current.delete(made); } };
  }, [file]);

  // Thumbnails, one after another so a big folder does not stall the page.
  useEffect(() => {
    let alive = true;
    (async () => {
      for (let i = 0; i < Math.min(files.length, 200); i++) {
        if (!alive) return;
        if (i in thumbs) continue;
        const t = await makeThumb(files[i]);
        if (t) urls.current.add(t);
        if (!alive) { if (t) { URL.revokeObjectURL(t); urls.current.delete(t); } return; }
        setThumbs((prev) => ({ ...prev, [i]: t }));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [files.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const turned = rot % 180 !== 0;
  const fitZoom = natural && stage.w ? Math.min((stage.w - 32) / (turned ? natural.h : natural.w), (stage.h - 32) / (turned ? natural.w : natural.h), 1) : 1;
  const z = fitMode ? fitZoom : zoom;
  const zoomTo = useCallback((next: number, at?: { x: number; y: number }) => {
    const nz = clamp(next, MIN_ZOOM, MAX_ZOOM);
    const p = at ?? { x: 0, y: 0 };
    setOff((o) => ({ x: p.x - (p.x - o.x) * (nz / z), y: p.y - (p.y - o.y) * (nz / z) }));
    setZoom(nz); setFitMode(false);
    setSaid(`Zoom ${Math.round(nz * 100)}%`);
  }, [z]);
  const fit = () => { setFitMode(true); setOff({ x: 0, y: 0 }); setSaid('Fitted to the window'); };
  const actual = () => { setZoom(1); setFitMode(false); setOff({ x: 0, y: 0 }); setSaid('Actual size'); };
  const rotate = () => { setRot((r) => (r + 90) % 360); setOff({ x: 0, y: 0 }); setSaid('Rotated a quarter turn'); };
  const go = (d: number) => { if (files.length > 1) setIndex((i) => (i + d + files.length) % files.length); };
  const full = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => setSaid('Full screen is not available here'));
  };

  // Wheel zoom around the pointer (a non-passive listener, so the page does not scroll).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!natural) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
      zoomTo(z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), at);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [natural, z, zoomTo]);

  // Keys work anywhere on the page except in text boxes.
  useEffect(() => {
    if (!files.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest('input, textarea, select, [contenteditable="true"]')) return;
      const k = e.key;
      const handled = k === 'ArrowRight' ? (go(1), true) : k === 'ArrowLeft' ? (go(-1), true)
        : k === '+' || k === '=' ? (zoomTo(z * 1.25), true) : k === '-' || k === '_' ? (zoomTo(z / 1.25), true)
        : k === '0' ? (fit(), true) : k === '1' ? (actual(), true) : k.toLowerCase() === 'r' ? (rotate(), true) : k.toLowerCase() === 'f' ? (full(), true) : false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => { if (files.length > 1) setSaid(`Picture ${index + 1} of ${files.length}`); }, [index, files.length]);

  const drag = useRef<{ x: number; y: number; ox: number; oy: number; id: number } | null>(null);
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (!natural || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y, id: e.pointerId };
    if (fitMode) { setZoom(fitZoom); setFitMode(false); }
    setDragging(true);
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setOff({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y });
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => { if (drag.current?.id === e.pointerId) { drag.current = null; setDragging(false); } };

  if (!files.length) {
    return (
      <div className="imk">
        <MockupStyles />
        <Dropzone onFiles={addFiles} accept={LABEL} acceptTypes={TYPES} multiple title="Drop pictures to view" hint="Open one or many. Zoom, pan, rotate and see camera details. Nothing is uploaded." buttonLabel="Choose pictures" />
        {error ? <Alert tone="danger" title="Could not open">{error}</Alert> : null}
      </div>
    );
  }
  const zoomPct = `${Math.round(z * 100)}%`;
  const pixel = z >= 4;
  return (
    <div className="imv">
      <MockupStyles />
      <div className="imv-tools" role="toolbar" aria-label="Viewer">
        <IconButton icon="arrow-left" label="Previous picture" onClick={() => go(-1)} disabled={files.length < 2} />
        <IconButton icon="arrow-right" label="Next picture" onClick={() => go(1)} disabled={files.length < 2} />
        <span className="imv-tools__sep" aria-hidden="true" />
        <IconButton icon="zoom-out" label="Zoom out" onClick={() => zoomTo(z / 1.25)} disabled={!natural} />
        <span className="imv-tools__zoom" aria-label={`Zoom ${zoomPct}`}>{zoomPct}</span>
        <IconButton icon="zoom-in" label="Zoom in" onClick={() => zoomTo(z * 1.25)} disabled={!natural} />
        <Button size="sm" variant="ghost" onClick={fit} disabled={!natural} aria-pressed={fitMode}>Fit</Button>
        <Button size="sm" variant="ghost" onClick={actual} disabled={!natural}>Actual size</Button>
        <IconButton icon="rotate-cw" label="Rotate" onClick={rotate} disabled={!natural} />
        <Button size="sm" variant="ghost" onClick={full} disabled={!natural}>Full screen</Button>
        <div className="imv-tools__end">
          <input ref={addRef} type="file" multiple accept={TYPES} hidden aria-hidden="true" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <Button size="sm" variant="secondary" icon="plus" onClick={() => addRef.current?.click()}>Add pictures</Button>
          <Button size="sm" variant="ghost" icon="x" onClick={closeAll}>Close all</Button>
        </div>
      </div>
      <div className="imv-body">
        <div
          ref={stageRef}
          className={['imv-stage', dragging ? 'is-dragging' : '', pixel ? 'is-pixel' : ''].join(' ')}
          tabIndex={0}
          role="img"
          aria-label={file ? `${file.name}${natural ? `, ${natural.w} by ${natural.h} pixels` : ''}. Drag to move, use the wheel or plus and minus to zoom.` : 'Picture'}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onDoubleClick={() => (fitMode ? actual() : fit())}
        >
          {url ? (
            <img
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => { const im = e.currentTarget; setNatural({ w: im.naturalWidth || 300, h: im.naturalHeight || 150 }); setLoading(false); }}
              onError={() => { setError('This browser could not show this picture. It may be damaged or in a format it cannot read.'); setLoading(false); }}
              style={natural ? { width: natural.w, height: natural.h, transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px) rotate(${rot}deg) scale(${z})` } : { opacity: 0 }}
            />
          ) : null}
          {loading && !error ? <div className="imv-stage__msg">Opening…</div> : null}
          {error ? <div className="imv-stage__msg">{error}</div> : null}
          {files.length > 1 ? <span className="imv-stage__count">{index + 1} / {files.length}</span> : null}
        </div>
        <aside className="imv-info" aria-label="Details">
          {file ? (
            <dl>
              <dt>Name</dt><dd><FileName name={file.name} /></dd>
              <dt>Type</dt><dd>{typeName(file)}</dd>
              <dt>File size</dt><dd>{formatBytes(file.size)}</dd>
              {natural ? <><dt>Dimensions</dt><dd data-testid="viewer-dims">{fmtPx(natural.w)} × {fmtPx(natural.h)} px</dd><dt>Megapixels</dt><dd>{((natural.w * natural.h) / 1e6).toFixed(2)} MP</dd></> : null}
              {details?.rows.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
            </dl>
          ) : null}
          {details && !details.rows.length && file && !isSvg(file) ? <p className="imv-keys">No camera details in this file.</p> : null}
          <p className="imv-keys">Keys: <kbd>←</kbd> <kbd>→</kbd> previous and next, <kbd>+</kbd> <kbd>−</kbd> zoom, <kbd>0</kbd> fit, <kbd>1</kbd> actual size, <kbd>R</kbd> rotate, <kbd>F</kbd> full screen. Double-click switches between fit and actual size.</p>
        </aside>
      </div>
      {files.length > 1 ? (
        <div className="imv-strip" aria-label="Pictures">
          {files.map((f, i) => (
            <button key={`${i}-${f.name}`} type="button" className="imv-thumb" aria-current={i === index} aria-label={`Show ${f.name}`} title={f.name} onClick={() => setIndex(i)}>
              {thumbs[i] ? <img src={thumbs[i]!} alt="" /> : <span>{extensionOf(f.name).toUpperCase() || 'IMG'}</span>}
            </button>
          ))}
        </div>
      ) : null}
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
