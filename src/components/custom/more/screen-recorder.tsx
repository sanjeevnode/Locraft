import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/format';
import { recordingName } from '@/engines/more/media-gif-capture';
import { Choice, mediaError, recTime, stopStream, supportedFormats, useBlobUrl, useRecordOnce, useRecorder } from '@/engines/more/lib/media-gif-capture-ui';
import css from './media-gif-capture.css?inline';

/** getDisplayMedia, an optional microphone mixed with the shared sound, and MediaRecorder. */
export default function ScreenRecorder({ slug }: { slug: string; name: string }) {
  const [formats, setFormats] = useState<('mp4' | 'webm')[]>([]);
  const [format, setFormat] = useState<'mp4' | 'webm'>('webm');
  const [mic, setMic] = useState(false);
  const [sound, setSound] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const streams = useRef<MediaStream[]>([]);
  const audioCtx = useRef<AudioContext | null>(null);
  const preview = useRef<HTMLVideoElement | null>(null);
  const record = useRecordOnce(slug);
  const release = () => {
    streams.current.forEach(stopStream); streams.current = [];
    audioCtx.current?.close().catch(() => {}); audioCtx.current = null;
    if (preview.current) preview.current.srcObject = null;
  };
  const rec = useRecorder(() => { release(); setSaid('Recording stopped.'); });
  const url = useBlobUrl(rec.result?.blob ?? null);
  // Known only in the browser, so the first render matches the server's.
  const [canShare, setCanShare] = useState(true);

  useEffect(() => {
    setCanShare(!!navigator.mediaDevices?.getDisplayMedia);
    const f = supportedFormats();
    setFormats(f);
    if (f.length && !f.includes('webm')) setFormat(f[0]);
    return release;
  }, []);

  const start = async () => {
    setError(null);
    let screen: MediaStream;
    try {
      screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: sound });
    } catch (e) {
      if ((e as { name?: string })?.name !== 'NotAllowedError') setError(mediaError(e, 'screen'));
      return;
    }
    streams.current.push(screen);
    let voice: MediaStream | null = null;
    if (mic) {
      try { voice = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); streams.current.push(voice); }
      catch (e) { setError(`${mediaError(e, 'microphone')} Recording without it.`); }
    }
    const tracks: MediaStreamTrack[] = [...screen.getVideoTracks()];
    const audio = [...screen.getAudioTracks(), ...(voice?.getAudioTracks() ?? [])];
    if (audio.length > 1) {
      // Two sound sources: mix them into one track, as MediaRecorder records only one.
      const ctx = new AudioContext();
      audioCtx.current = ctx;
      // A context made after the share picker may start suspended, which would record silence.
      await ctx.resume().catch(() => {});
      const dest = ctx.createMediaStreamDestination();
      for (const t of audio) ctx.createMediaStreamSource(new MediaStream([t])).connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
    } else tracks.push(...audio);
    const stream = new MediaStream(tracks);
    // Ending the share from the browser's own bar stops the recording cleanly.
    screen.getVideoTracks()[0]?.addEventListener('ended', () => rec.stop());
    if (preview.current) { preview.current.srcObject = screen; preview.current.play().catch(() => {}); }
    if (rec.start(stream, format)) { record(); setSaid('Recording.'); }
    else release();
  };

  const s = rec.state;
  const live = s === 'recording' || s === 'paused';
  return (
    <>
      <style>{css}</style>
      <div className="mg">
        {!canShare ? <Alert tone="warning" title="Screen recording is not available here">This browser cannot share the screen. Try a desktop version of Chrome, Edge, Firefox or Safari.</Alert> : null}
        <div className="mg-split">
          <div className="mg-card">
            <div className="mg-stage">
              {url && s === 'done' ? <video src={url} controls playsInline aria-label="Your recording" /> : null}
              {/* Always mounted, so "Record again" can show the new share straight away. */}
              <video ref={preview} muted playsInline aria-label="Live preview" hidden={!live} />
              {!live && !url ? <p className="mg-note">The preview appears here while you record.</p> : null}
            </div>
            <div className="mg-status" aria-live="polite">
              {live ? <span className={`mg-dot${s === 'recording' ? ' mg-dot--live' : ''}`} aria-hidden="true" /> : null}
              <p className={`mg-timer${s === 'recording' ? ' mg-timer--rec' : ''}`} role="timer">{recTime(rec.elapsed())}</p>
              <span className="mg-note">{s === 'paused' ? 'Paused' : s === 'recording' ? 'Recording' : s === 'done' ? 'Finished' : 'Ready'}</span>
              <span className="mg-sr">{said}</span>
            </div>
          </div>
          <div className="mg-card">
            {!live ? (
              <>
                <label className="mg-check"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />Tab or system sound, where the browser offers it</label>
                <label className="mg-check"><input type="checkbox" checked={mic} onChange={(e) => setMic(e.target.checked)} />Microphone</label>
                {formats.length > 1 ? <Choice label="Save as" value={format} onChange={setFormat} options={formats.map((f) => [f, f === 'mp4' ? 'MP4' : 'WebM'] as ['mp4' | 'webm', string])} />
                  : <p className="mg-note">Saves as {formats[0] === 'mp4' ? 'MP4' : 'WebM'}. {formats[0] === 'mp4' ? 'WebM' : 'MP4'} is not available in this browser.</p>}
                <Button variant={rec.result ? 'secondary' : 'primary'} disabled={!canShare || !formats.length} onClick={start}>{rec.result ? 'Record again' : 'Start recording'}</Button>
              </>
            ) : (
              <div className="mg-actions">
                {s === 'recording' ? <Button onClick={() => { rec.pause(); setSaid('Paused.'); }}>Pause</Button> : <Button onClick={() => { rec.resume(); setSaid('Recording again.'); }}>Resume</Button>}
                <Button variant="danger" onClick={rec.stop}>Stop</Button>
              </div>
            )}
            {rec.result && s === 'done' ? (
              <>
                <p className="mg-note"><b>{formatBytes(rec.result.blob.size)}</b>, {recTime(rec.result.ms)}, {rec.result.ext.toUpperCase()}{rec.result.sound ? '' : ', no sound'}.</p>
                <Button variant="primary" icon="download" onClick={() => downloadBlob(rec.result!.blob, recordingName('Screen recording', new Date(), rec.result!.ext))}>Download</Button>
              </>
            ) : null}
            {error || rec.error ? <Alert tone="danger" title="Something went wrong">{error ?? rec.error}</Alert> : null}
            <p className="mg-note">Nothing is uploaded. The recording stays in this tab until you download it. System sound is offered by some browsers on some systems only.</p>
          </div>
        </div>
      </div>
    </>
  );
}
