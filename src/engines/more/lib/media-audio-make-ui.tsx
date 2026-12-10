// Shared parts of the media-audio-make hands-on tools: the sound output, a file decoder that stays responsive,
// a player with a moving cursor, the microphone, a level meter, a frequency box, keys and counting a use.
// Only the components in src/components/custom/more/ import this.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { recordUse } from '@/lib/history';
import { downloadBlob } from '@/lib/download';
import { baseName } from '@/lib/format';
import { Dropzone } from '@/components/ui/Dropzone';
import { Button } from '@/components/ui/Button';
import { FileName } from '@/components/custom/shared';
import { inspectAudio, type AudioInfo } from './media-audio-make-tags';
import {
  addLevels, createSummary, encodeWav, fillSummary, finishLevels, newLevelSum, peaks, toDb, type Levels, type Summary,
} from './media-audio-make';

// ---------- small hooks ----------

/** Counts one use of the tool per visit, the first time it is really used. Never passes names or content. */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

/** True when the person asked their device for less motion. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return;
    const update = () => setReduce(q.matches);
    update();
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return reduce;
}

/**
 * Single-key shortcuts ("space", "t", "arrowup"). Ignored while typing in a box, with Ctrl, Alt or Cmd held, and
 * when Space or Enter would press the focused button anyway. Return true from the handler when the key was used.
 */
export function useKeys(handler: (key: string, e: KeyboardEvent) => boolean | void) {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input:not([type="range"]), textarea, select, [contenteditable="true"]')) return;
      const key = e.key === ' ' ? 'space' : e.key.toLowerCase();
      if ((key === 'space' || key === 'enter') && t?.closest('button, a, summary, [role="button"], [role="switch"], [role="radio"]')) return;
      if (t?.closest('input[type="range"]') && key.startsWith('arrow')) return;
      if (e.repeat && key === 'space') return;
      if (ref.current(key, e)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** A sound output made on the first click (browsers only allow sound after the person acts) and closed on leaving. */
export function useAudioOut() {
  const ref = useRef<AudioContext | null>(null);
  useEffect(() => () => { const c = ref.current; ref.current = null; if (c && c.state !== 'closed') void c.close(); }, []);
  return useCallback((): AudioContext => {
    if (!ref.current || ref.current.state === 'closed') ref.current = new AudioContext({ latencyHint: 'interactive' });
    if (ref.current.state === 'suspended') void ref.current.resume();
    return ref.current;
  }, []);
}

/** Re-renders every animation frame (or four times a second with reduced motion) while `on`. */
export function useFrame(on: boolean, reduce = false): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    let raf = 0, iv = 0;
    if (reduce) iv = window.setInterval(() => setT(performance.now()), 250);
    else { const loop = () => { setT(performance.now()); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
    return () => { cancelAnimationFrame(raf); clearInterval(iv); };
  }, [on, reduce]);
  return t;
}

/** Lets the page draw and respond between pieces of a long job. */
export const yieldToPage = () => new Promise<void>((r) => setTimeout(r, 0));

/** Saves a 16-bit WAV. */
export function saveWav(channels: Float32Array[], sampleRate: number, name: string) {
  downloadBlob(new Blob([encodeWav(channels, sampleRate)], { type: 'audio/wav' }), name);
}

/** The width of an element in CSS pixels, kept up to date. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    setW(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// ---------- opening an audio file ----------

export const AUDIO_ACCEPT = 'audio/*,.mp3,.wav,.ogg,.oga,.opus,.m4a,.m4b,.mp4,.aac,.flac,.webm,.aif,.aiff,.aifc';
export const AUDIO_LABEL = 'MP3 · WAV · OGG · M4A · FLAC';
/** Larger files are refused: their decoded sound would not fit in a browser tab. */
export const MAX_FILE = 512 * 1024 * 1024;
/** Decoded samples kept in memory (all channels): 100 million floats is 400 MB. Longer files are decoded at a lower rate. */
const SAMPLE_BUDGET = 100_000_000;

export interface Decoded {
  info: AudioInfo;
  buffer: AudioBuffer;
  channels: Float32Array[];
  summary: Summary;
  levels: Levels[];
  /** Set when the file was decoded at a lower rate than its own to save memory. */
  reduced?: number;
}
export type FileState =
  | { status: 'idle' }
  | { status: 'working'; step: string; progress: number }
  | { status: 'ready'; data: Decoded }
  | { status: 'error'; message: string; info?: AudioInfo };

/** Reads the header, decodes the sound and measures it, a piece at a time, with progress. */
export function useAudioFile(file: File | null, measure = false): FileState {
  const [state, setState] = useState<FileState>({ status: 'idle' });
  useEffect(() => {
    if (!file) { setState({ status: 'idle' }); return; }
    let alive = true;
    (async () => {
      if (file.size > MAX_FILE) { setState({ status: 'error', message: 'This file is larger than 512 MB, which is too large to open in a browser tab.' }); return; }
      setState({ status: 'working', step: 'Reading the file', progress: 0 });
      let info: AudioInfo | undefined;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!alive) return;
        info = inspectAudio(bytes);
        const ch = info.channels ?? 2, own = info.sampleRate ?? 48000;
        let rate = Math.min(192000, Math.max(8000, own));
        if (info.duration && info.duration * rate * ch > SAMPLE_BUDGET) rate = Math.max(8000, Math.floor(SAMPLE_BUDGET / (info.duration * ch)));
        if (info.duration && info.duration * rate * ch > SAMPLE_BUDGET * 1.2) {
          const maxHours = (SAMPLE_BUDGET * 1.2) / (8000 * ch) / 3600;
          setState({ status: 'error', message: `This recording is ${Math.round(info.duration / 60)} minutes long, which is too long to open in a browser tab. ${ch > 1 ? 'With this many channels, files' : 'Files'} up to about ${maxHours >= 2 ? Math.floor(maxHours) : Math.round(maxHours * 60)} ${maxHours >= 2 ? 'hours' : 'minutes'} work.`, info });
          return;
        }
        setState({ status: 'working', step: 'Decoding the sound', progress: 0.1 });
        const ctx = new OfflineAudioContext(1, 1, rate);
        const buffer = await ctx.decodeAudioData(bytes.buffer);
        if (!alive) return;
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
        const summary = createSummary(buffer.length);
        const sums = channels.map(() => newLevelSum());
        // Measure in pieces of about a second of work, so the page stays responsive on long files.
        const step = 4096;
        let t0 = performance.now();
        for (let b = 0; b < summary.min.length; b += step) {
          fillSummary(summary, channels, b, b + step);
          if (measure) channels.forEach((x, c) => addLevels(sums[c], x, b * summary.block, Math.min(x.length, (b + step) * summary.block)));
          if (performance.now() - t0 > 30) {
            setState({ status: 'working', step: 'Measuring the sound', progress: 0.5 + 0.5 * (b / summary.min.length) });
            await yieldToPage();
            if (!alive) return;
            t0 = performance.now();
          }
        }
        if (!info.duration) info.duration = buffer.duration;
        if (!info.sampleRate) info.sampleRate = buffer.sampleRate;
        if (!info.channels) info.channels = buffer.numberOfChannels;
        if (!info.bitrate && info.duration) info.bitrate = Math.round((file.size * 8) / info.duration);
        setState({ status: 'ready', data: { info, buffer, channels, summary, levels: sums.map(finishLevels), reduced: rate < own ? rate : undefined } });
      } catch {
        if (!alive) return;
        setState({ status: 'error', message: 'This browser could not decode the sound in this file. It may be damaged, or use a codec the browser does not play.', info });
      }
    })();
    return () => { alive = false; };
  }, [file, measure]);
  return state;
}

/** The drop area before a file is chosen. */
export function AudioDrop({ onFile, title, hint }: { onFile: (f: File) => void; title: string; hint: string }) {
  return <Dropzone onFiles={(f) => { if (f[0]) onFile(f[0]); }} accept={AUDIO_LABEL} acceptTypes={AUDIO_ACCEPT} multiple={false} title={title} hint={hint} buttonLabel="Choose a file" />;
}

/** The file's name and a way to choose another, above the results. */
export function FileBar({ file, meta, onClear, children }: { file: File; meta?: ReactNode; onClear: () => void; children?: ReactNode }) {
  return (
    <div className="mam-filebar">
      <div className="mam-filebar__doc">
        <FileName name={file.name} className="mam-filebar__name" />
        {meta ? <span className="mam-filebar__meta">{meta}</span> : null}
      </div>
      <Button variant="ghost" size="sm" icon="refresh" onClick={onClear}>Choose another</Button>
      {children}
    </div>
  );
}

export function Progress({ step, progress }: { step: string; progress: number }) {
  return (
    <div className="mam-card mam-progress" role="status">
      <p className="mam-progress__text">{step}…</p>
      <div className="mam-bar" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
    </div>
  );
}

export const outName = (file: File, suffix: string, ext: string) => `${baseName(file.name)}-${suffix}.${ext}`;

// ---------- playing a decoded file ----------

/** Plays an AudioBuffer from any point. `position()` is the time in seconds, also while playing. */
export function usePlayer(buffer: AudioBuffer | null, getOut: () => AudioContext) {
  const [playing, setPlaying] = useState(false);
  const [, bump] = useState(0);
  const src = useRef<AudioBufferSourceNode | null>(null);
  const startedAt = useRef(0);
  const offset = useRef(0);
  const ctxRef = useRef<AudioContext | null>(null);

  const stopSource = () => {
    const s = src.current;
    src.current = null;
    if (s) { s.onended = null; try { s.stop(); } catch { /* already stopped */ } s.disconnect(); }
  };
  const position = useCallback(() => {
    if (!buffer) return 0;
    const p = src.current && ctxRef.current ? offset.current + (ctxRef.current.currentTime - startedAt.current) : offset.current;
    return Math.min(buffer.duration, Math.max(0, p));
  }, [buffer]);

  const play = useCallback((from?: number) => {
    if (!buffer) return;
    const ctx = getOut();
    ctxRef.current = ctx;
    const at = Math.min(Math.max(0, from ?? position()), buffer.duration);
    stopSource();
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.connect(ctx.destination);
    const start = at >= buffer.duration - 0.01 ? 0 : at;
    s.start(0, start);
    s.onended = () => { if (src.current === s) { src.current = null; offset.current = 0; setPlaying(false); } };
    src.current = s;
    startedAt.current = ctx.currentTime;
    offset.current = start;
    setPlaying(true);
  }, [buffer, getOut, position]);

  const pause = useCallback(() => {
    offset.current = position();
    stopSource();
    setPlaying(false);
  }, [position]);

  const seek = useCallback((t: number) => {
    if (src.current) play(t);
    else { offset.current = Math.max(0, t); bump((n) => n + 1); }
  }, [play]);

  // A new file starts from the beginning; leaving the page stops the sound.
  useEffect(() => { stopSource(); offset.current = 0; setPlaying(false); }, [buffer]);
  useEffect(() => () => stopSource(), []);
  return { playing, play, pause, seek, position, toggle: () => (src.current ? pause() : play()) };
}

// ---------- microphone ----------

export type MicError = { title: string; text: string };

/** False when the site's permissions policy turns the microphone off (then no prompt is ever shown). */
export function micAllowedByPolicy(): boolean {
  const d = document as Document & { permissionsPolicy?: { allowsFeature(f: string): boolean }; featurePolicy?: { allowsFeature(f: string): boolean } };
  const policy = d.permissionsPolicy ?? d.featurePolicy;
  try { return policy ? policy.allowsFeature('microphone') : true; } catch { return true; }
}

function micErrorFor(e: unknown): MicError {
  const name = e instanceof DOMException ? e.name : '';
  if (!micAllowedByPolicy()) return { title: 'The microphone is turned off for this site', text: 'This page is not allowed to use a microphone, so the browser never asks. Nothing can be recorded here.' };
  if (name === 'NotAllowedError' || name === 'SecurityError') return { title: 'The microphone was blocked', text: 'Allow the microphone for this site in your browser’s address bar or settings, then try again.' };
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { title: 'No microphone found', text: 'Plug in or turn on a microphone, then try again.' };
  if (name === 'NotReadableError' || name === 'AbortError') return { title: 'The microphone is busy', text: 'Another app or tab may be using it. Close that, then try again.' };
  return { title: 'The microphone could not be opened', text: 'This browser may not support recording. Try a current version of Chrome, Edge, Firefox or Safari.' };
}

export interface MicOptions { deviceId: string; processing: boolean }

/**
 * The microphone: the list of inputs, opening one, and closing it. Every track is stopped when the stream is
 * closed, when another is opened and when the tool is left, so the browser's recording light goes off.
 */
export function useMic() {
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<MicError | null>(null);
  const [opening, setOpening] = useState(false);
  const live = useRef<MediaStream | null>(null);
  // False once the tool is closed; `asked` numbers each request, so only the latest one keeps its stream.
  const mounted = useRef(true);
  const asked = useRef(0);

  const list = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const mics = all.filter((d) => d.kind === 'audioinput');
      setDevices(mics.map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === 'default' || i === 0 ? 'Default microphone' : `Microphone ${i + 1}`) })));
    } catch { /* no device list */ }
  }, []);

  const close = useCallback(() => {
    asked.current++;
    live.current?.getTracks().forEach((t) => t.stop());
    live.current = null;
    setStream(null);
    setOpening(false);
  }, []);

  const open = useCallback(async (o: MicOptions): Promise<MediaStream | null> => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) { setError(micErrorFor(null)); return null; }
    if (!micAllowedByPolicy()) { setError(micErrorFor(null)); return null; }
    setOpening(true);
    const ask = ++asked.current;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: o.deviceId && o.deviceId !== 'default' ? { exact: o.deviceId } : undefined,
          echoCancellation: o.processing, noiseSuppression: o.processing, autoGainControl: o.processing,
        },
      });
      // The tool was closed, or the microphone closed or asked for again, while the browser was asking: let this one go.
      if (!mounted.current || ask !== asked.current) { s.getTracks().forEach((t) => t.stop()); return null; }
      live.current?.getTracks().forEach((t) => t.stop());
      live.current = s;
      setStream(s);
      // When the microphone is unplugged or the browser revokes it, show that it stopped.
      s.getAudioTracks()[0]?.addEventListener('ended', () => { if (live.current === s) close(); });
      void list();
      return s;
    } catch (e) {
      if (mounted.current && ask === asked.current) setError(micErrorFor(e));
      return null;
    } finally {
      if (mounted.current && ask === asked.current) setOpening(false);
    }
  }, [close, list]);

  useEffect(() => {
    if (!navigator.mediaDevices) return;
    void list();
    navigator.mediaDevices.addEventListener?.('devicechange', list);
    return () => navigator.mediaDevices.removeEventListener?.('devicechange', list);
  }, [list]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; asked.current++; live.current?.getTracks().forEach((t) => t.stop()); live.current = null; };
  }, []);

  return { devices, stream, error, setError, opening, open, close };
}

/** Facts about the open microphone track. */
export function trackFacts(stream: MediaStream | null, ctxRate?: number): { label: string; sampleRate?: number; channels?: number; processing?: boolean } | null {
  const t = stream?.getAudioTracks()[0];
  if (!t) return null;
  const s = t.getSettings() as MediaTrackSettings & { sampleRate?: number; channelCount?: number };
  return { label: t.label || 'Microphone', sampleRate: s.sampleRate || ctxRate, channels: s.channelCount, processing: Boolean(s.echoCancellation ?? s.noiseSuppression) };
}

/** The best recording type this browser offers: WebM with Opus where it can. */
export function recorderType(): { mime: string; ext: string; label: string } {
  const options: [string, string, string][] = [
    ['audio/webm;codecs=opus', 'webm', 'WebM (Opus)'], ['audio/ogg;codecs=opus', 'ogg', 'Ogg (Opus)'],
    ['audio/webm', 'webm', 'WebM'], ['audio/mp4', 'm4a', 'M4A (AAC)'],
  ];
  for (const [mime, ext, label] of options) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return { mime, ext, label };
  return { mime: '', ext: 'webm', label: 'Original' };
}

/** Decodes a recording and saves it as a 16-bit WAV at its own sample rate. */
export async function recordingToWav(blob: Blob, rate: number): Promise<Blob> {
  const ctx = new OfflineAudioContext(1, 1, rate);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  return new Blob([encodeWav(chans, buf.sampleRate)], { type: 'audio/wav' });
}

/**
 * A level meter for a live stream: a bar for the RMS level, a mark for the recent peak, and the numbers. It reads
 * the analyser every frame and writes to the page directly, so nothing else re-renders.
 */
export function LevelMeter({ analyser, label = 'Input level', onLevel }: { analyser: AnalyserNode | null; label?: string; onLevel?: (peakDb: number) => void }) {
  const bar = useRef<HTMLSpanElement>(null);
  const hold = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const cb = useRef(onLevel);
  useEffect(() => { cb.current = onLevel; });
  useEffect(() => {
    if (!analyser) {
      if (bar.current) bar.current.style.width = '0%';
      if (hold.current) hold.current.style.left = '0%';
      if (text.current) text.current.textContent = 'Off';
      return;
    }
    const data = new Float32Array(analyser.fftSize);
    let raf = 0, peakHold = -100, heldAt = 0, lastText = 0;
    const pos = (db: number) => Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
    const loop = (now: number) => {
      analyser.getFloatTimeDomainData(data);
      let peak = 0, sq = 0;
      for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; sq += data[i] * data[i]; }
      const rmsDb = toDb(Math.sqrt(sq / data.length)), peakDb = toDb(peak);
      if (peakDb > peakHold || now - heldAt > 1500) { peakHold = peakDb; heldAt = now; }
      if (bar.current) bar.current.style.width = `${pos(rmsDb)}%`;
      if (hold.current) hold.current.style.left = `${pos(peakHold)}%`;
      meter.current?.setAttribute('data-level', peakHold > -1 ? 'clip' : peakHold > -12 ? 'hot' : 'ok');
      if (now - lastText > 200 && text.current) {
        text.current.textContent = Number.isFinite(peakHold) && peakHold > -90 ? `${peakHold.toFixed(0)} dB peak` : 'Silent';
        meter.current?.setAttribute('aria-valuenow', String(Math.round(Math.max(-60, peakHold))));
        lastText = now;
      }
      cb.current?.(peakDb);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);
  return (
    <div className="mam-meter-wrap">
      <div className="mam-meter__head"><span className="field__label">{label}</span><span className="mam-meter__value" ref={text}>Off</span></div>
      <div className="mam-meter" ref={meter} role="meter" aria-label={label} aria-valuemin={-60} aria-valuemax={0} aria-valuenow={-60}>
        <span className="mam-meter__bar" ref={bar} />
        <span className="mam-meter__hold" ref={hold} />
      </div>
      <div className="mam-meter__scale" aria-hidden="true"><span>-60</span><span>-40</span><span>-20</span><span>0 dB</span></div>
    </div>
  );
}

/** An analyser on a stream (not connected to the speakers, so there is no echo). */
export function useAnalyser(stream: MediaStream | null, getOut: () => AudioContext, fftSize = 2048): AnalyserNode | null {
  const [node, setNode] = useState<AnalyserNode | null>(null);
  useEffect(() => {
    if (!stream) { setNode(null); return; }
    const ctx = getOut();
    const src = ctx.createMediaStreamSource(stream);
    const a = ctx.createAnalyser();
    a.fftSize = fftSize;
    src.connect(a);
    setNode(a);
    return () => { src.disconnect(); a.disconnect(); setNode(null); };
  }, [stream, getOut, fftSize]);
  return node;
}

// ---------- controls ----------

const F_MIN = 20, F_MAX = 20000;
const toSlider = (f: number) => Math.round((Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * 1000);
const fromSlider = (v: number) => F_MIN * (F_MAX / F_MIN) ** (v / 1000);

/** A frequency: a box to type hertz in and a slider that moves evenly through the octaves. */
export function FreqField({ label, value, onChange, min = 1, max = 22000 }: { label: string; value: number; onChange: (f: number) => void; min?: number; max?: number }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(Math.round(value * 100) / 100)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (f: number) => Math.min(max, Math.max(min, f));
  const nice = (f: number) => (f < 100 ? Math.round(f * 10) / 10 : Math.round(f));
  return (
    <div className="field mam-freq">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div className="mam-freq__row">
        <div className="number">
          <input id={id} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} value={text}
            onChange={(e) => { const t = e.target.value.replace(',', '.'); setText(t); const n = Number(t); if (t.trim() && Number.isFinite(n) && n >= min && n <= max) onChange(n); }}
            onBlur={() => { const n = Number(text); const v = clamp(Number.isFinite(n) && text.trim() ? n : value); setText(String(v)); if (v !== value) onChange(v); }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const v = clamp(nice(value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 100 : 1)));
              setText(String(v)); onChange(v);
            }} />
          <span>Hz</span>
        </div>
        <input className="range" type="range" min={0} max={1000} step={1} aria-label={`${label} slider`}
          value={toSlider(Math.min(F_MAX, Math.max(F_MIN, value)))}
          onChange={(e) => onChange(clamp(nice(fromSlider(Number(e.target.value)))))} />
      </div>
    </div>
  );
}

/** A labelled slider with its value shown, like the other Locraft settings. */
export function Slider({ label, value, min, max, step = 1, suffix = '', onChange, show }: { label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (v: number) => void; show?: string }) {
  const id = useId();
  return (
    <div className="field">
      <div className="field__row"><label className="field__label" htmlFor={id}>{label}</label><span className="field__value">{show ?? `${value}${suffix}`}</span></div>
      <input id={id} className="range" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

/** A choice of a few options, as a row of buttons that acts as one radio group. */
export function Choice<T extends string>({ label, value, options, onChange, hideLabel }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const id = useId();
  return (
    <div className="field">
      <span className={hideLabel ? 'lc-sr' : 'field__label'} id={id}>{label}</span>
      <div className="seg" role="radiogroup" aria-labelledby={id} onKeyDown={(e) => {
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const i = Math.max(0, options.findIndex(([v]) => v === value));
        const next = (i + dir + options.length) % options.length;
        onChange(options[next][0]);
        (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
      }}>
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} tabIndex={v === value ? 0 : -1} className={v === value ? 'on' : undefined} onClick={() => onChange(v)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

/** A labelled select box. */
export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

/** A labelled on/off switch. */
export function Toggle({ label, on, onChange, hint }: { label: string; on: boolean; onChange: (on: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="mam-switch">
      <span className="mam-switch__text">
        <span className="field__label" id={id}>{label}</span>
        {hint ? <span className="mam-switch__hint">{hint}</span> : null}
      </span>
      <button type="button" role="switch" aria-checked={on} aria-labelledby={id} className="switch" onClick={() => onChange(!on)} />
    </div>
  );
}

/** A whole-number box that passes on only numbers in range and pulls the box back into range when it loses focus. */
export function NumberBox({ label, value, min, max, onChange, suffix, step = 1 }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; suffix?: string; step?: number }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const decimals = step < 1;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      <div className="number">
        <input id={id} type="text" inputMode={decimals ? 'decimal' : 'numeric'} autoComplete="off" spellCheck={false} value={text}
          onChange={(e) => { const t = e.target.value.replace(',', '.').replace(decimals ? /[^\d.]/g : /[^\d]/g, '').slice(0, 8); setText(t); const n = Number(t); if (t !== '' && n >= min && n <= max) onChange(n); }}
          onBlur={() => { const n = clamp(text === '' || !Number.isFinite(Number(text)) ? value : Number(text)); setText(String(n)); if (n !== value) onChange(n); }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            const n = clamp(Number(((Number(text) || 0) + (e.key === 'ArrowUp' ? step : -step)).toFixed(4)));
            setText(String(n)); onChange(n);
          }} />
        {suffix ? <span>{suffix}</span> : null}
      </div>
    </div>
  );
}

/** Rows of label and value. */
export function Facts({ rows, className }: { rows: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={['mam-facts', className].filter(Boolean).join(' ')}>
      {rows.map(([k, v]) => <div key={k} className="mam-facts__row"><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

/** A colour from the page's tokens, for drawing on a canvas. */
export function tokenColour(el: Element | null, name: string, fallback: string): string {
  if (!el) return fallback;
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

// ---------- drawing a waveform ----------

export interface WaveColours { wave: string; played?: string; background?: string | null; centre?: string }

/**
 * Draws samples `start`..`end` of the channels as a min/max waveform filling w × h CSS pixels. `playedTo` (a sample)
 * colours the part before it with `played`.
 */
export function drawWave(g: CanvasRenderingContext2D, channels: Float32Array[], summary: Summary, start: number, end: number, w: number, h: number, c: WaveColours, playedTo = -1) {
  const cols = Math.max(1, Math.round(w));
  const { min, max } = peaks(channels, summary, start, end, cols);
  if (c.background) { g.fillStyle = c.background; g.fillRect(0, 0, w, h); } else g.clearRect(0, 0, w, h);
  if (c.centre) { g.fillStyle = c.centre; g.fillRect(0, Math.floor(h / 2), w, 1); }
  const mid = h / 2, amp = (h / 2) * 0.95;
  const split = playedTo >= start && c.played ? Math.round(((playedTo - start) / (end - start)) * cols) : -1;
  for (const [from, to, colour] of [[0, split, c.played], [Math.max(0, split), cols, c.wave]] as [number, number, string | undefined][]) {
    if (!colour || to <= from) continue;
    g.fillStyle = colour;
    for (let x = from; x < to; x++) {
      const top = mid - Math.max(0.5, max[x] * amp), bottom = mid - Math.min(-0.5, min[x] * amp);
      g.fillRect(x, top, 1, Math.max(1, bottom - top));
    }
  }
}
