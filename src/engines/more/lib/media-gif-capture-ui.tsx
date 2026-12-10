// Shared React parts of the media-gif-capture batch: opening a video, seeking it frame by frame, recording with
// MediaRecorder, and the small layout pieces every tool here uses. Only the components in
// src/components/custom/more/ import this.
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Dropzone } from '@/components/ui/Dropzone';
import { Button } from '@/components/ui/Button';
import { recordUse } from '@/lib/history';
import { formatBytes } from '@/lib/format';
import { clockTime, pickRecorderType, recordableFormats } from '../media-gif-capture';
import { withWebmDuration } from './media-gif-capture-webm';

export const VIDEO_ACCEPT = { label: 'MP4, WebM, MOV', types: 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v' };

/** Counts a use once, with no file names or content. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

/** An object URL for a blob, revoked when it changes or the tool closes. */
export function useBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export interface VideoInfo { duration: number; width: number; height: number }

/** Opens a video file in a <video> element the tool owns (for seeking and drawing). */
export function useVideoFile(file: File | null) {
  const url = useBlobUrl(file);
  const ref = useRef<HTMLVideoElement | null>(null);
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setInfo(null); setError(null); }, [url]);
  const onMeta = async () => {
    const v = ref.current;
    if (!v) return;
    if (!v.videoWidth || !v.videoHeight) { setError('This file has no picture this browser can show.'); return; }
    let d = v.duration;
    if (!Number.isFinite(d) || d <= 0) {
      // Browser recordings often have no length written in. Seeking far past the end makes the browser find it.
      d = await new Promise<number>((resolve) => {
        const done = () => { v.removeEventListener('durationchange', check); clearTimeout(timer); resolve(Number.isFinite(v.duration) ? v.duration : 0); };
        const check = () => { if (Number.isFinite(v.duration) && v.duration > 0) done(); };
        const timer = window.setTimeout(done, 8000);
        v.addEventListener('durationchange', check);
        v.currentTime = 1e7;
      });
      await seekVideo(v, 0);
    }
    if (ref.current !== v) return;
    if (!(d > 0)) { setError('The length of this video could not be read.'); return; }
    setInfo({ duration: d, width: v.videoWidth, height: v.videoHeight });
  };
  const onError = () => setError('This browser cannot play this video. Try an MP4 (H.264) or WebM file.');
  return { url, ref, info, error, onMeta, onError };
}

/** Moves a video to a time and waits until that frame can be drawn. */
export function seekVideo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(t, (Number.isFinite(v.duration) ? v.duration : t) - 0.001));
    let done = false;
    const finish = () => { if (done) return; done = true; v.removeEventListener('seeked', finish); clearTimeout(timer); resolve(); };
    const timer = window.setTimeout(finish, 4000);
    v.addEventListener('seeked', finish);
    if (Math.abs(v.currentTime - target) < 0.0005 && v.readyState >= 2) { finish(); return; }
    v.currentTime = target;
  });
}

/** Draws the video's current frame into a new canvas `w` × `h`. */
export function grabFrame(v: HTMLVideoElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(v, 0, 0, w, h);
  return c;
}

export const canvasBlob = (c: HTMLCanvasElement, type = 'image/png', q = 0.92) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the image.'))), type, q));

/** Lets the page breathe between heavy steps. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** "clip.mp4" → "clip". */
export const baseName = (name: string) => name.replace(/\.[^.]+$/, '') || 'video';

/** Before a file: one drop area. With a file: its name, size, and Choose another. */
export function FileStart({ file, onFile, accept, title, hint, meta, multiple, children }: {
  file: File | null; onFile: (f: File | null, all?: File[]) => void; accept: { label: string; types: string }; title: string; hint: string; meta?: ReactNode; multiple?: boolean; children?: ReactNode;
}) {
  if (!file) return <Dropzone onFiles={(f) => onFile(f[0] ?? null, f)} accept={accept.label} acceptTypes={accept.types} multiple={!!multiple} title={title} hint={hint} buttonLabel={multiple ? 'Choose files' : 'Choose a file'} />;
  return (
    <div className="mg">
      <div className="mg-top">
        <div className="mg-top__doc">
          <span className="mg-top__name" title={file.name}>{file.name}</span>
          <span className="mg-top__meta">{meta ?? formatBytes(file.size)}</span>
        </div>
        <Button variant="ghost" size="sm" icon="refresh" onClick={() => onFile(null)}>Choose another</Button>
      </div>
      {children}
    </div>
  );
}

/** A labelled control row. */
export function Field({ label, htmlFor, children, note }: { label: string; htmlFor?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="mg-field">
      <label className="mg-field__label" htmlFor={htmlFor}>{label}</label>
      {children}
      {note ? <span className="mg-note">{note}</span> : null}
    </div>
  );
}

/**
 * A number box that lets you type freely: the value is used once it reads as a number in range, and the box
 * goes back to the value in use when it loses focus. (Clamping on every key press turns "300" into "163".)
 */
export function NumInput({ id, value, onValue, min, max, step, integer, className = 'mg-input', ...rest }: {
  id?: string; value: number; onValue: (n: number) => void; min: number; max: number; step?: number; integer?: boolean; className?: string; placeholder?: string; 'aria-label'?: string;
}) {
  const [text, setText] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(String(value)); }, [value]);
  const read = (t: string) => { const n = Number(t.replace(',', '.')); return t.trim() !== '' && Number.isFinite(n) ? (integer ? Math.round(n) : n) : NaN; };
  return (
    <input id={id} className={className} type="number" inputMode={integer ? 'numeric' : 'decimal'} min={min} max={max} step={step} value={text} {...rest}
      onFocus={() => { focused.current = true; }}
      onChange={(e) => { setText(e.target.value); const n = read(e.target.value); if (n >= min && n <= max) onValue(n); }}
      onBlur={() => { focused.current = false; const n = read(text); const v = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : value; onValue(v); setText(String(v)); }} />
  );
}

/** A row of choice buttons (radio semantics). */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="mg-field" role="radiogroup" aria-label={label}>
      <span className="mg-field__label">{label}</span>
      <div className="mg-seg">
        {options.map(([v, text]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} className={`mg-seg__btn${v === value ? ' is-on' : ''}`} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- recording

export type RecState = 'idle' | 'recording' | 'paused' | 'done';

export const isTypeSupported = (t: string) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t);
export const supportedFormats = () => (typeof MediaRecorder === 'undefined' ? [] : recordableFormats(isTypeSupported));

/** Stops every track of a stream. */
export const stopStream = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());

/**
 * Records a stream with MediaRecorder: start, pause, resume and stop, an exact timer that leaves out paused time,
 * and the finished file (WebM gets its duration written in, so players can seek it).
 */
export function useRecorder(onDone?: () => void) {
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const [state, setState] = useState<RecState>('idle');
  const [result, setResult] = useState<{ blob: Blob; ext: string; ms: number; sound: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clock = useRef({ banked: 0, since: 0 });
  const [, setTick] = useState(0);
  useEffect(() => {
    if (state !== 'recording') return;
    const iv = window.setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(iv);
  }, [state]);
  const elapsed = () => clock.current.banked + (state === 'recording' ? performance.now() - clock.current.since : 0);

  const start = (stream: MediaStream, want: 'mp4' | 'webm') => {
    setError(null); setResult(null);
    const sound = stream.getAudioTracks().length > 0;
    const type = pickRecorderType(isTypeSupported, want, sound);
    if (!type) { setError('This browser cannot record video.'); return false; }
    let r: MediaRecorder;
    try { r = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 5_000_000 }); }
    catch { setError('This browser cannot record in this format.'); return false; }
    chunks.current = [];
    r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    r.onstop = async () => {
      const ms = clock.current.banked + (clock.current.since ? performance.now() - clock.current.since : 0);
      clock.current.since = 0; clock.current.banked = ms;
      let blob = new Blob(chunks.current, { type: type.mime.split(';')[0] });
      chunks.current = [];
      if (type.ext === 'webm') blob = await withWebmDuration(blob, ms);
      setResult({ blob, ext: type.ext, ms, sound });
      setState('done');
      onDone?.();
    };
    clock.current = { banked: 0, since: performance.now() };
    r.start(1000);
    rec.current = r;
    setState('recording');
    return true;
  };
  const pause = () => {
    const r = rec.current;
    if (!r || r.state !== 'recording') return;
    r.pause();
    clock.current.banked += performance.now() - clock.current.since; clock.current.since = 0;
    setState('paused');
  };
  const resume = () => {
    const r = rec.current;
    if (!r || r.state !== 'paused') return;
    r.resume();
    clock.current.since = performance.now();
    setState('recording');
  };
  const stop = () => {
    const r = rec.current;
    if (!r || r.state === 'inactive') return;
    if (r.state === 'recording') { clock.current.banked += performance.now() - clock.current.since; clock.current.since = 0; }
    r.stop();
    rec.current = null;
  };
  const reset = () => { setResult(null); setState('idle'); clock.current = { banked: 0, since: 0 }; };
  useEffect(() => () => { const r = rec.current; if (r && r.state !== 'inactive') { r.onstop = null; r.stop(); } }, []);
  return { state, result, error, setError, elapsed, start, pause, resume, stop, reset };
}

/** "0:12" while recording. */
export const recTime = (ms: number) => clockTime(ms / 1000, false);

/** Lists cameras or microphones (names appear once permission is given). */
export async function listDevices(kind: MediaDeviceKind): Promise<MediaDeviceInfo[]> {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === kind); } catch { return []; }
}

export const RESOLUTIONS: [string, string][] = [['480', '480p'], ['720', '720p'], ['1080', '1080p']];

/**
 * A live camera (and optionally microphone) stream for the chosen devices and height. It restarts when a choice
 * changes, and every track is stopped when the tool closes or `on` turns false.
 */
export function useCamera(on: boolean, o: { camera: string; mic: string; height: number; audio: boolean }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [noMic, setNoMic] = useState(false);
  useEffect(() => {
    if (!on) { setStream(null); setNoMic(false); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot use a camera.'); return; }
    let alive = true, got: MediaStream | null = null;
    setError(null);
    (async () => {
      const video: MediaTrackConstraints = { height: { ideal: o.height }, width: { ideal: Math.round((o.height * 16) / 9) } };
      if (o.camera) video.deviceId = { exact: o.camera };
      let mute = false;
      try {
        got = await navigator.mediaDevices.getUserMedia({ video, audio: o.audio ? (o.mic ? { deviceId: { exact: o.mic } } : true) : false });
      } catch (e) {
        // No usable microphone: try the camera alone, so a computer without one can still record.
        let fallback: MediaStream | null = null;
        if (o.audio && alive) { try { fallback = await navigator.mediaDevices.getUserMedia({ video }); } catch { fallback = null; } }
        if (!fallback) { if (alive) { setError(mediaError(e, o.audio ? 'camera or microphone' : 'camera')); setStream(null); } return; }
        got = fallback; mute = true;
      }
      if (!alive) { stopStream(got); return; }
      setNoMic(mute);
      setStream(got);
      setCameras(await listDevices('videoinput'));
      if (o.audio) setMics(await listDevices('audioinput'));
    })();
    return () => { alive = false; stopStream(got); };
  }, [on, o.camera, o.mic, o.height, o.audio]);
  return { stream, error, cameras, mics, noMic };
}

/** Puts a stream into a <video> element. */
export function useStreamIn(ref: RefObject<HTMLVideoElement | null>, stream: MediaStream | null) {
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.srcObject = stream;
    if (stream) v.play().catch(() => {});
  }, [ref, stream]);
}

/** A friendly message for getUserMedia and getDisplayMedia errors. */
export function mediaError(e: unknown, what: string): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return `Access to the ${what} was not allowed. Allow it in your browser's site settings and try again.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} was found that matches these settings.`;
  if (name === 'NotReadableError' || name === 'AbortError') return `The ${what} is in use by another app or could not start.`;
  return `The ${what} could not start in this browser.`;
}
