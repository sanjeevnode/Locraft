import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { recordingName } from '@/engines/more/media-gif-capture';
import { Choice, Field, RESOLUTIONS, recTime, supportedFormats, useBlobUrl, useCamera, useRecordOnce, useRecorder, useStreamIn } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

/** Camera and microphone through MediaRecorder, with device choice, a mirrored preview, pause and resume. */
export default function WebcamRecorder({ slug }: { slug: string; name: string }) {
  const [on, setOn] = useState(false);
  const [camera, setCamera] = useState('');
  const [mic, setMic] = useState('');
  const [height, setHeight] = useState('720');
  const [mirror, setMirror] = useState(true);
  const [formats, setFormats] = useState<('mp4' | 'webm')[]>([]);
  const [format, setFormat] = useState<'mp4' | 'webm'>('webm');
  const cam = useCamera(on, { camera, mic, height: Number(height), audio: true });
  const preview = useRef<HTMLVideoElement | null>(null);
  useStreamIn(preview, cam.stream);
  const record = useRecordOnce(slug);
  const rec = useRecorder();
  const url = useBlobUrl(rec.result?.blob ?? null);
  useEffect(() => { const f = supportedFormats(); setFormats(f); if (f.length && !f.includes('webm')) setFormat(f[0]); }, []);

  const s = rec.state;
  const live = s === 'recording' || s === 'paused';
  const showResult = s === 'done' && url;
  const track = cam.stream?.getVideoTracks()[0];
  const set = track?.getSettings();
  return (
    <>
      <style>{css}</style>
      <div className="mg">
        <div className="mg-split">
          <div className="mg-card">
            <div className="mg-stage">
              {showResult ? <video src={url!} controls playsInline aria-label="Your recording" /> : null}
              <video ref={preview} autoPlay muted playsInline aria-label="Camera preview" className={mirror ? 'mg-mirror' : undefined} hidden={!!showResult || !cam.stream} />
              {!cam.stream && !showResult ? <p className="mg-note">{on && !cam.error ? 'Starting the camera…' : 'Turn the camera on to see yourself here.'}</p> : null}
            </div>
            <div className="mg-status" aria-live="polite">
              {live ? <span className={`mg-dot${s === 'recording' ? ' mg-dot--live' : ''}`} aria-hidden="true" /> : null}
              <p className={`mg-timer${s === 'recording' ? ' mg-timer--rec' : ''}`} role="timer">{recTime(rec.elapsed())}</p>
              <span className="mg-note">{s === 'paused' ? 'Paused' : s === 'recording' ? 'Recording' : s === 'done' ? 'Finished' : set ? `${set.width} × ${set.height}` : 'Ready'}</span>
            </div>
          </div>
          <div className="mg-card">
            {!on ? <Button variant="primary" onClick={() => setOn(true)}>Turn on camera</Button> : null}
            {cam.noMic ? <Alert tone="info" title="No microphone">The microphone could not be used, so recordings have no sound.</Alert> : null}
            {on && !live ? (
              <>
                {cam.cameras.length > 1 ? <Field label="Camera" htmlFor="wr-cam"><select id="wr-cam" className="mg-select" value={camera} onChange={(e) => setCamera(e.target.value)}><option value="">Default</option>{cam.cameras.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}</select></Field> : null}
                {cam.mics.length > 1 ? <Field label="Microphone" htmlFor="wr-mic"><select id="wr-mic" className="mg-select" value={mic} onChange={(e) => setMic(e.target.value)}><option value="">Default</option>{cam.mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone ${i + 1}`}</option>)}</select></Field> : null}
                <Choice label="Resolution" value={height} onChange={setHeight} options={RESOLUTIONS} />
                <label className="mg-check"><input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} />Mirror the preview (the recording is not mirrored)</label>
                {formats.length > 1 ? <Choice label="Save as" value={format} onChange={setFormat} options={formats.map((f) => [f, f === 'mp4' ? 'MP4' : 'WebM'] as ['mp4' | 'webm', string])} />
                  : <p className="mg-note">Saves as {formats[0] === 'mp4' ? 'MP4' : 'WebM'}. {formats[0] === 'mp4' ? 'WebM' : 'MP4'} is not available in this browser.</p>}
                <Button variant={rec.result ? 'secondary' : 'primary'} disabled={!cam.stream || !formats.length} onClick={() => { if (cam.stream && rec.start(cam.stream, format)) record(); }}>{rec.result ? 'Record again' : 'Start recording'}</Button>
                <Button variant="ghost" onClick={() => setOn(false)}>Turn off camera</Button>
              </>
            ) : null}
            {live ? (
              <div className="mg-actions">
                {s === 'recording' ? <Button onClick={rec.pause}>Pause</Button> : <Button onClick={rec.resume}>Resume</Button>}
                <Button variant="danger" onClick={rec.stop}>Stop</Button>
              </div>
            ) : null}
            {rec.result && s === 'done' ? (
              <>
                <p className="mg-note"><b>{formatBytes(rec.result.blob.size)}</b>, {recTime(rec.result.ms)}, {rec.result.ext.toUpperCase()}{rec.result.sound ? '' : ', no sound'}.</p>
                <Button variant="primary" icon="download" onClick={() => downloadBlob(rec.result!.blob, recordingName('Webcam recording', new Date(), rec.result!.ext))}>Download</Button>
              </>
            ) : null}
            {cam.error || rec.error ? <Alert tone="danger" title="Something went wrong">{cam.error ?? rec.error}</Alert> : null}
            <p className="mg-note">Nothing is uploaded. The camera turns off when you leave this page.</p>
          </div>
        </div>
      </div>
    </>
  );
}
