import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { MockupStyles, Seg, SelectField, Toggle, fmtPx, useRecordOnce } from '@/engines/more/lib/image-mockups-ui';

type Status = 'idle' | 'starting' | 'live' | 'paused' | 'denied' | 'missing' | 'error';
interface Photo { id: number; blob: Blob; url: string; w: number; h: number; at: Date }
const MAX_PHOTOS = 40;
let seq = 0;

const stamp = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;

/** Camera preview, countdown, capture and a strip of photos, all kept in this tab. The camera stops when you leave. */
export default function WebcamPhoto({ slug }: { slug: string; name: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const photosRef = useRef<Photo[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [mirror, setMirror] = useState(true);
  const [delay, setDelay] = useState<'0' | '3' | '10'>('0');
  const [count, setCount] = useState<number | null>(null);
  const [flash, setFlash] = useState(0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [said, setSaid] = useState('');
  const [res, setRes] = useState<{ w: number; h: number } | null>(null);
  const record = useRecordOnce(slug);
  photosRef.current = photos;
  const statusRef = useRef<Status>('idle');
  statusRef.current = status;

  const stopTimer = () => { if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; } setCount(null); };
  // Bumped by every start and stop: a camera that is granted after Stop, a hidden page or closing the tool is turned off at once.
  const genRef = useRef(0);
  const stop = useCallback(() => {
    genRef.current++;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    stopTimer();
  }, []);

  const start = useCallback(async (id = deviceId) => {
    if (!navigator.mediaDevices?.getUserMedia) { setStatus('missing'); return; }
    stop();
    const mine = ++genRef.current;
    setStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (mine !== genRef.current || document.hidden) {
        stream.getTracks().forEach((t) => t.stop());
        if (mine === genRef.current) setStatus('paused');
        return;
      }
      streamRef.current = stream;
      const v = videoRef.current;
      if (v) { v.srcObject = stream; await v.play().catch(() => {}); }
      const s = stream.getVideoTracks()[0]?.getSettings();
      if (s?.deviceId) setDeviceId(s.deviceId);
      setRes(s?.width && s?.height ? { w: s.width, h: s.height } : null);
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      if (mine !== genRef.current) return;
      setDevices(list);
      setStatus('live');
      setSaid('Camera on.');
    } catch (e) {
      if (mine !== genRef.current) return;
      const n = (e as DOMException)?.name;
      setStatus(n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'missing' : 'error');
    }
  }, [deviceId, stop]);

  // The camera stops when the page is hidden and when the tool closes; photos are released too.
  useEffect(() => {
    const onHide = () => { if (document.hidden && (streamRef.current || statusRef.current === 'starting')) { stop(); setStatus('paused'); } };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', stop);
      stop();
      for (const p of photosRef.current) URL.revokeObjectURL(p.url);
    };
  }, [stop]);

  const snap = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d')!;
    if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    const w = c.width, h = c.height;
    c.width = 0; c.height = 0;
    if (!blob) return;
    const photo: Photo = { id: ++seq, blob, url: URL.createObjectURL(blob), w, h, at: new Date() };
    setPhotos((list) => {
      const next = [photo, ...list];
      for (const old of next.slice(MAX_PHOTOS)) URL.revokeObjectURL(old.url);
      return next.slice(0, MAX_PHOTOS);
    });
    setSelected(photo.id);
    setFlash((f) => f + 1);
    setSaid(`Photo taken, ${w} by ${h} pixels.`);
    record(0);
  }, [mirror, record]);

  const capture = () => {
    if (status !== 'live') return;
    if (count !== null) { stopTimer(); setSaid('Countdown cancelled.'); return; }
    const n = Number(delay);
    if (!n) { void snap(); return; }
    let left = n;
    setCount(left);
    setSaid(`Taking a photo in ${n} seconds.`);
    timerRef.current = window.setInterval(() => {
      left -= 1;
      if (left <= 0) { stopTimer(); void snap(); } else setCount(left);
    }, 1000);
  };

  // Space or Enter takes a photo; Escape cancels a countdown. Buttons and boxes keep their own keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest('button, a, input, select, textarea, [role="radio"], [role="switch"]')) return;
      if (e.key === 'Escape' && count !== null) { e.preventDefault(); stopTimer(); setSaid('Countdown cancelled.'); }
      else if ((e.key === ' ' || e.key === 'Enter') && status === 'live') { e.preventDefault(); capture(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const current = photos.find((p) => p.id === selected) ?? null;
  const download = async () => {
    if (!current) return;
    let blob = current.blob;
    if (format === 'jpg') {
      const bmp = await createImageBitmap(current.blob);
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0); bmp.close();
      blob = (await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92))) ?? blob;
      c.width = 0;
    }
    downloadBlob(blob, `photo-${stamp(current.at)}.${format}`);
  };
  const remove = (id: number) => {
    setPhotos((list) => {
      const gone = list.find((p) => p.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      const next = list.filter((p) => p.id !== id);
      setSelected(next[0]?.id ?? null);
      return next;
    });
  };

  const live = status === 'live';
  const message = status === 'denied' ? 'The browser was not allowed to use the camera. Allow it in the address bar or site settings, then start again.'
    : status === 'missing' ? 'No camera was found, or this browser cannot use one here.'
    : status === 'error' ? 'The camera could not start. It may be in use by another app.'
    : status === 'paused' ? 'The camera was turned off while the page was hidden.'
    : status === 'starting' ? 'Waiting for the camera…'
    : 'The camera starts only when you press Start camera. Photos stay in this tab; nothing is uploaded.';

  return (
    <div className="imk">
      <MockupStyles />
      <div className="wcp">
        <div className="imk-group">
          <div className="wcp-stage">
            <video ref={videoRef} className={mirror ? 'is-mirrored' : undefined} playsInline muted hidden={!live} aria-label="Camera preview" />
            {!live ? (
              <div className="wcp-stage__msg">
                <p>{message}</p>
                {status !== 'starting' ? <Button variant="primary" onClick={() => { void start(); }}>{status === 'idle' ? 'Start camera' : 'Start camera again'}</Button> : null}
              </div>
            ) : null}
            {count !== null ? <div className="wcp-count" aria-hidden="true">{count}</div> : null}
            {flash ? <div key={flash} className="wcp-flash" aria-hidden="true" /> : null}
          </div>
          <div className="wcp-controls">
            <Button variant="primary" size="lg" onClick={capture} disabled={!live}>{count !== null ? 'Cancel countdown' : 'Take photo'}</Button>
            {live ? <Button variant="ghost" onClick={() => { stop(); setStatus('idle'); setSaid('Camera off.'); }}>Stop camera</Button> : null}
          </div>
          <p className="wcp-note">Keys: <kbd>Space</kbd> or <kbd>Enter</kbd> takes a photo, <kbd>Esc</kbd> cancels a countdown.{res && live ? ` Camera: ${fmtPx(res.w)} × ${fmtPx(res.h)} px.` : ''}</p>
        </div>
        <div className="imk-panel">
          <section className="imk-group" aria-label="Camera settings">
            {devices.length > 1 ? (
              <SelectField label="Camera" value={deviceId} options={devices.map((d, i) => [d.deviceId, d.label || `Camera ${i + 1}`])} onChange={(id) => { setDeviceId(id); void start(id); }} />
            ) : null}
            <Toggle label="Mirror" value={mirror} onChange={setMirror} />
            <Seg<'0' | '3' | '10'> label="Countdown" value={delay} options={[['0', 'Off'], ['3', '3 seconds'], ['10', '10 seconds']]} onChange={setDelay} />
          </section>
          <section className="imk-group wcp-photos" aria-label="Photos">
            <h3 className="imk-group__title">Photos{photos.length ? ` (${photos.length})` : ''}</h3>
            {photos.length ? (
              <>
                <div className="wcp-strip">
                  {photos.map((p, i) => (
                    <button key={p.id} type="button" className="wcp-photo" aria-pressed={p.id === selected} aria-label={`Photo ${photos.length - i}`} onClick={() => setSelected(p.id)}>
                      <img src={p.url} alt="" />
                    </button>
                  ))}
                </div>
                {current ? (
                  <div className="wcp-selected">
                    <Seg<'png' | 'jpg'> label="Format" value={format} options={[['png', 'PNG'], ['jpg', 'JPG']]} onChange={setFormat} />
                    <div className="wcp-row">
                      <Button variant="primary" icon="download" onClick={() => { void download(); }}>Download</Button>
                      <Button variant="ghost" icon="trash" onClick={() => remove(current.id)}>Remove</Button>
                    </div>
                    <p className="wcp-note">{fmtPx(current.w)} × {fmtPx(current.h)} px. Mirrored photos are saved the way the preview shows them.</p>
                  </div>
                ) : null}
              </>
            ) : <p className="wcp-note">Photos you take appear here. Up to {MAX_PHOTOS} are kept while this tab is open.</p>}
          </section>
        </div>
      </div>
      <Alert tone="info" title="Nothing is uploaded">The camera picture goes only to this page. Photos are kept in this tab and are gone when you leave, unless you download them.</Alert>
      <p className="lc-sr" role="status">{said}</p>
    </div>
  );
}
