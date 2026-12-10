import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { recordingName } from '@/engines/more/media-gif-capture';
import { Choice, Field, RESOLUTIONS, canvasBlob, useBlobUrl, useCamera, useRecordOnce, useStreamIn } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

const FACING: Record<string, string> = { user: 'Front (towards you)', environment: 'Back (away from you)', left: 'Left', right: 'Right' };

/** A live camera check: the real resolution and frame rate, measured as frames arrive, and a snapshot. */
export default function CameraTest({ slug }: { slug: string; name: string }) {
  const [on, setOn] = useState(false);
  const [camera, setCamera] = useState('');
  const [height, setHeight] = useState('720');
  const [mirror, setMirror] = useState(true);
  const [fps, setFps] = useState<number | null>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  const [shot, setShot] = useState<Blob | null>(null);
  const shotUrl = useBlobUrl(shot);
  const cam = useCamera(on, { camera, mic: '', height: Number(height), audio: false });
  const video = useRef<HTMLVideoElement | null>(null);
  useStreamIn(video, cam.stream);
  const record = useRecordOnce(slug);

  // Frame rate from the frames the page really gets, averaged over a second.
  useEffect(() => {
    const v = video.current;
    setFps(null); setSize(null);
    if (!v || !cam.stream) return;
    record();
    // Frames are counted as they are shown (requestVideoFrameCallback), or from the decoder's own count.
    let alive = true, count = 0, handle = 0, t0 = performance.now();
    const withRvfc = 'requestVideoFrameCallback' in v;
    const decoded = () => v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0;
    let lastDecoded = decoded();
    const onFrame = () => { count++; if (alive) handle = v.requestVideoFrameCallback(onFrame); };
    if (withRvfc) handle = v.requestVideoFrameCallback(onFrame);
    const iv = window.setInterval(() => {
      const now = performance.now(), d = decoded();
      const n = withRvfc && count ? count : d - lastDecoded;
      if (n > 0) setFps(Math.round((n * 1000) / (now - t0)));
      count = 0; lastDecoded = d; t0 = now;
      if (v.videoWidth) setSize((s) => (s && s[0] === v.videoWidth && s[1] === v.videoHeight ? s : [v.videoWidth, v.videoHeight]));
      if (v.paused) v.play().catch(() => {});
    }, 1000);
    return () => { alive = false; clearInterval(iv); if (withRvfc) v.cancelVideoFrameCallback(handle); };
  }, [cam.stream, record]);

  const snap = async () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d')!;
    if (mirror) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, 0, 0);
    setShot(await canvasBlob(c));
  };

  const set = cam.stream?.getVideoTracks()[0]?.getSettings();
  const label = cam.stream?.getVideoTracks()[0]?.label;
  return (
    <>
      <style>{css}</style>
      <div className="mg">
        <div className="mg-split">
          <div className="mg-card">
            <div className="mg-stage">
              <video ref={video} autoPlay muted playsInline aria-label="Camera preview" className={mirror ? 'mg-mirror' : undefined} hidden={!cam.stream} />
              {!cam.stream ? <p className="mg-note">{on && !cam.error ? 'Starting the camera…' : 'Turn the camera on to check it.'}</p> : null}
            </div>
            <dl className="mg-stats" aria-live="polite">
              <div className="mg-stat"><dt>Resolution</dt><dd>{size ? `${size[0]} × ${size[1]}` : '–'}</dd></div>
              <div className="mg-stat"><dt>Frame rate</dt><dd>{fps !== null ? `${fps} fps` : '–'}</dd></div>
              <div className="mg-stat"><dt>Set to</dt><dd>{set?.frameRate ? `${Math.round(set.frameRate)} fps` : '–'}</dd></div>
              <div className="mg-stat"><dt>Facing</dt><dd>{set?.facingMode ? FACING[set.facingMode] ?? set.facingMode : cam.stream ? 'Not reported' : '–'}</dd></div>
            </dl>
            {label ? <p className="mg-note">Camera: <b>{label}</b></p> : null}
          </div>
          <div className="mg-card">
            {!on ? <Button variant="primary" onClick={() => setOn(true)}>Turn on camera</Button> : <Button variant="secondary" onClick={() => { setOn(false); }}>Turn off camera</Button>}
            {on && cam.cameras.length > 1 ? <Field label="Camera" htmlFor="ct-cam"><select id="ct-cam" className="mg-select" value={camera} onChange={(e) => setCamera(e.target.value)}><option value="">Default</option>{cam.cameras.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}</select></Field> : null}
            <Choice label="Ask for" value={height} onChange={setHeight} options={RESOLUTIONS} />
            <label className="mg-check"><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />Mirror the picture</label>
            <Button disabled={!cam.stream} onClick={snap}>Take a snapshot</Button>
            {shotUrl ? (
              <>
                <div className="mg-stage"><img src={shotUrl} alt="Your snapshot" /></div>
                <Button variant="primary" icon="download" onClick={() => downloadBlob(shot!, recordingName('Snapshot', new Date(), 'png'))}>Download</Button>
              </>
            ) : null}
            {cam.error ? <Alert tone="danger" title="The camera did not start">{cam.error}</Alert> : null}
            <p className="mg-note">Nothing is recorded or sent anywhere. The camera turns off when you leave this page. A camera may give a lower resolution than asked for.</p>
          </div>
        </div>
      </div>
    </>
  );
}
