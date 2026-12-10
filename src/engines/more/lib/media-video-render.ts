// The in-browser video pipeline of the media-video batch. There is no video library: the file plays in a hidden
// <video>, each frame is drawn to a canvas (cropped, scaled, turned or flipped there) and the canvas stream,
// with the sound routed through Web Audio, is recorded with MediaRecorder. This runs at playback speed.
import { encodeWav, writeSamples, writeWavHeader, downmix, type Box, type Turn, type Size } from './media-video';
import { fixWebmDuration } from './media-video-parse';

export interface RenderJob {
  src: string;
  start: number;
  end: number;
  /** The clip's full length, for files that do not say it themselves (recorded WebM). */
  duration?: number;
  /** The part of the frame to keep, in video pixels. */
  crop: Box;
  turn: Turn;
  flipH: boolean;
  flipV: boolean;
  out: Size;
  /** Playback rate: 0.25 to 4. */
  speed: number;
  /** keep: sound at the new speed with its pitch kept; shift: pitch follows the speed; mute: no sound. */
  sound: 'keep' | 'shift' | 'mute';
  mime: string;
  videoBps: number;
  audioBps: number;
  /** Draw into this canvas, so the page can show the frames as they are made. */
  canvas?: HTMLCanvasElement;
}
export interface Progress { fraction: number; elapsed: number; left: number }
export interface Rendered { blob: Blob; duration: number; size: Size }

export const abortError = () => new DOMException('Cancelled', 'AbortError');
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** A <video> kept in the page (some browsers stop decoding detached ones) but invisible and silent to clicks. */
export function hiddenVideo(src: string): HTMLVideoElement {
  const v = document.createElement('video');
  v.setAttribute('aria-hidden', 'true');
  v.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
  v.playsInline = true;
  v.preload = 'auto';
  v.src = src;
  document.body.appendChild(v);
  return v;
}
export function dropVideo(v: HTMLVideoElement) {
  try { v.pause(); } catch { /* already gone */ }
  v.removeAttribute('src');
  try { v.load(); } catch { /* nothing loaded */ }
  v.remove();
}

/** Waits for one of a media element's events, failing on 'error', after `ms`, or when cancelled. */
export function once(el: HTMLMediaElement, event: string, ms = 20000, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => { clearTimeout(t); el.removeEventListener(event, ok); el.removeEventListener('error', bad); signal?.removeEventListener('abort', stop); fn(); };
    const ok = () => done(resolve);
    const bad = () => done(() => reject(new Error('This video could not be read. It may be damaged, or use a format this browser cannot play.')));
    const stop = () => done(() => reject(abortError()));
    const t = setTimeout(() => done(() => reject(new Error('The video took too long to respond.'))), ms);
    el.addEventListener(event, ok, { once: true });
    el.addEventListener('error', bad, { once: true });
    signal?.addEventListener('abort', stop, { once: true });
  });
}

export async function seek(v: HTMLVideoElement, t: number, signal?: AbortSignal) {
  if (Math.abs(v.currentTime - t) < 1e-3 && v.readyState >= 2) return;
  const p = once(v, 'seeked', 15000, signal);
  v.currentTime = t;
  await p;
}

export interface Probe { duration: number; width: number; height: number }

/** Duration and picture size, as the browser plays it (rotation already applied). */
export async function probe(src: string, signal?: AbortSignal): Promise<Probe> {
  const v = hiddenVideo(src);
  v.muted = true;
  try {
    if (v.readyState < 1) await once(v, 'loadedmetadata', 20000, signal);
    let duration = v.duration;
    // Recorded WebM files often have no duration: jumping far ahead makes the browser find the end.
    if (!Number.isFinite(duration)) {
      const p = once(v, 'durationchange', 8000, signal).catch(() => undefined);
      v.currentTime = 1e9;
      await p;
      duration = v.duration;
      v.currentTime = 0;
    }
    if (!v.videoWidth || !v.videoHeight) throw new Error('This file has no picture this browser can show. It may be audio only, or use a video format the browser cannot play.');
    return { duration: Number.isFinite(duration) ? duration : 0, width: v.videoWidth, height: v.videoHeight };
  } finally { dropVideo(v); }
}

/** Measures the frame rate by playing about a second without sound. Null if the browser cannot tell. */
export async function measureFps(src: string, signal?: AbortSignal): Promise<number | null> {
  const v = hiddenVideo(src);
  v.muted = true;
  try {
    if (!('requestVideoFrameCallback' in v)) return null;
    if (v.readyState < 2) await once(v, 'loadeddata', 15000, signal);
    const times: number[] = [];
    await new Promise<void>((resolve) => {
      const stop = setTimeout(resolve, 2500);
      const cb = (_n: number, m: VideoFrameCallbackMetadata) => {
        times.push(m.mediaTime);
        if (times.length >= 40 || v.ended) { clearTimeout(stop); resolve(); return; }
        v.requestVideoFrameCallback(cb);
      };
      v.requestVideoFrameCallback(cb);
      v.play().catch(() => { clearTimeout(stop); resolve(); });
    });
    const gaps = times.slice(1).map((t, i) => t - times[i]).filter((d) => d > 0.001).sort((a, b) => a - b);
    if (gaps.length < 4) return null;
    const mid = gaps[Math.floor(gaps.length / 2)];
    return 1 / mid;
  } finally { dropVideo(v); }
}

/** Small pictures along the clip, for a timeline. Calls `onThumb` as each one is ready. */
export async function thumbnails(src: string, duration: number, count: number, height: number, onThumb: (i: number, url: string) => void, signal?: AbortSignal) {
  const v = hiddenVideo(src);
  v.muted = true;
  try {
    if (v.readyState < 1) await once(v, 'loadedmetadata', 15000, signal);
    const w = Math.max(2, Math.round((height * v.videoWidth) / Math.max(1, v.videoHeight)));
    const c = document.createElement('canvas');
    c.width = w * 2; c.height = height * 2;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    for (let i = 0; i < count; i++) {
      if (signal?.aborted) return;
      await seek(v, Math.min(duration - 0.05, ((i + 0.5) * duration) / count), signal).catch(() => undefined);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      onThumb(i, c.toDataURL('image/jpeg', 0.7));
    }
  } finally { dropVideo(v); }
}

/** Draws one frame with the job's crop, turn and flips. */
export function drawFrame(ctx: CanvasRenderingContext2D, v: CanvasImageSource, job: Pick<RenderJob, 'crop' | 'turn' | 'flipH' | 'flipV' | 'out'>) {
  const { w, h } = job.out;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  // Flips act on the saved picture (after the turn), so "left to right" means left to right in the new file.
  ctx.scale(job.flipH ? -1 : 1, job.flipV ? -1 : 1);
  ctx.rotate((job.turn * Math.PI) / 180);
  const side = job.turn === 90 || job.turn === 270;
  const dw = side ? h : w, dh = side ? w : h;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(v, job.crop.x, job.crop.y, job.crop.w, job.crop.h, -dw / 2, -dh / 2, dw, dh);
}

/**
 * Plays the part from `start` to `end` and records it. Resolves with the new file, rejects with an AbortError
 * when cancelled. Keep the tab visible: browsers slow hidden tabs down.
 */
export async function renderVideo(job: RenderJob, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<Rendered> {
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record video. Try a current version of Chrome, Edge, Firefox or Safari.');
  const v = hiddenVideo(job.src);
  const canvas = job.canvas ?? document.createElement('canvas');
  canvas.width = job.out.w; canvas.height = job.out.h;
  const ctx = canvas.getContext('2d', { alpha: false });
  let audio: AudioContext | null = null;
  let stream: MediaStream | null = null;
  const cleanups: (() => void)[] = [];
  try {
    if (!ctx) throw new Error('This browser could not make a drawing surface for the video.');
    if (v.readyState < 1) await once(v, 'loadedmetadata', 20000, signal);
    const length = Number.isFinite(v.duration) ? v.duration : job.duration || Infinity;
    const start = Math.max(0, Math.min(job.start, length));
    const end = Math.max(start + 0.05, Math.min(job.end, length));
    const toEnd = end >= length - 0.05;

    const tracks: MediaStreamTrack[] = [];
    if (job.sound === 'mute') v.muted = true;
    else {
      audio = new AudioContext();
      await audio.resume().catch(() => undefined);
      const source = audio.createMediaElementSource(v);
      const dest = audio.createMediaStreamDestination();
      source.connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
    }
    v.playbackRate = job.speed;
    v.defaultPlaybackRate = job.speed;
    const keep = job.sound !== 'shift';
    (v as HTMLVideoElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = keep;
    (v as HTMLVideoElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = keep;

    await seek(v, start, signal);
    if (v.readyState < 2) await once(v, 'canplay', 15000, signal);
    drawFrame(ctx, v, job);

    stream = canvas.captureStream();
    for (const t of tracks) stream.addTrack(t);
    const recorder = new MediaRecorder(stream, { mimeType: job.mime, videoBitsPerSecond: job.videoBps, audioBitsPerSecond: job.sound === 'mute' ? undefined : job.audioBps });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
    const t0 = performance.now();
    let paused = 0, pausedAt = 0;

    const finished = new Promise<void>((resolve, reject) => {
      let over = false;
      const finish = () => { if (over) return; over = true; resolve(); };
      const report = (t: number) => {
        const fraction = Math.max(0, Math.min(1, (t - start) / (end - start)));
        onProgress({ fraction, elapsed: (performance.now() - t0) / 1000, left: Math.max(0, (end - t) / job.speed) });
      };
      const onFrame = (t: number) => {
        if (over) return;
        if (!toEnd && t >= end - 0.001) { finish(); return; }
        drawFrame(ctx, v, job);
        report(t);
      };
      if (typeof (v as HTMLVideoElement).requestVideoFrameCallback === 'function') {
        const cb = (_n: number, m: VideoFrameCallbackMetadata) => { onFrame(m.mediaTime); if (!over) v.requestVideoFrameCallback(cb); };
        v.requestVideoFrameCallback(cb);
      } else {
        let raf = 0;
        const loop = () => { onFrame(v.currentTime); if (!over) raf = requestAnimationFrame(loop); };
        raf = requestAnimationFrame(loop);
        cleanups.push(() => cancelAnimationFrame(raf));
      }
      const onTime = () => { if (!toEnd && v.currentTime >= end) finish(); };
      const onEnded = () => finish();
      // Pause the recording while the video waits for data, so the wait is not recorded as a frozen picture.
      const onWait = () => { if (recorder.state === 'recording') { recorder.pause(); pausedAt = performance.now(); } };
      const onPlay = () => { if (recorder.state === 'paused') { recorder.resume(); paused += performance.now() - pausedAt; } };
      // Browsers stop drawing frames (and may pause the video) in a hidden tab, so pause there and carry on on return.
      let away = false;
      const onVisibility = () => {
        if (over) return;
        if (document.hidden) {
          away = true;
          if (recorder.state === 'recording') { recorder.pause(); pausedAt = performance.now(); }
          v.pause();
        } else if (away) {
          away = false;
          void v.play().catch(() => undefined);
        }
      };
      const onError = () => { over = true; reject(new Error('The video stopped playing part way. It may be damaged.')); };
      const onAbort = () => { over = true; reject(abortError()); };
      v.addEventListener('timeupdate', onTime);
      v.addEventListener('ended', onEnded);
      v.addEventListener('waiting', onWait);
      v.addEventListener('playing', onPlay);
      v.addEventListener('error', onError);
      signal.addEventListener('abort', onAbort);
      document.addEventListener('visibilitychange', onVisibility);
      cleanups.push(() => {
        document.removeEventListener('visibilitychange', onVisibility);
        v.removeEventListener('timeupdate', onTime); v.removeEventListener('ended', onEnded); v.removeEventListener('waiting', onWait);
        v.removeEventListener('playing', onPlay); v.removeEventListener('error', onError); signal.removeEventListener('abort', onAbort);
      });
    });

    recorder.start(1000);
    try { await v.play(); }
    catch (e) {
      // Playing with sound needs a click on the page. Without one, carry on silently rather than fail.
      if (e instanceof DOMException && e.name === 'NotAllowedError' && !v.muted) { v.muted = true; await v.play(); }
      else throw e;
    }
    try { await finished; }
    finally { v.pause(); if (recorder.state !== 'inactive') recorder.stop(); await stopped; }
    if (signal.aborted) throw abortError();
    onProgress({ fraction: 1, elapsed: (performance.now() - t0) / 1000, left: 0 });
    const type = job.mime.split(';')[0];
    let blob = new Blob(chunks, { type });
    const seconds = (end - start) / job.speed;
    void paused;
    if (type.includes('webm') && blob.size < 1.5 * 1024 ** 3) blob = new Blob([fixWebmDuration(new Uint8Array(await blob.arrayBuffer()), seconds * 1000) as BlobPart], { type });
    return { blob, duration: seconds, size: job.out };
  } finally {
    for (const c of cleanups) c();
    stream?.getTracks().forEach((t) => t.stop());
    if (audio) await audio.close().catch(() => undefined);
    dropVideo(v);
  }
}

// ---------------------------------------------------------------- sound

export interface AudioOut { blob: Blob; ext: string; duration: number; sampleRate?: number; channels?: number; recorded: boolean }

/**
 * Decodes the soundtrack and saves it as WAV, which is fast. `rate` keeps the file's own sample rate when it
 * is known (the decoder would otherwise resample to the device's rate).
 */
export async function decodeToWav(file: Blob, rate: number | undefined, mono: boolean, onProgress: (f: number) => void, signal: AbortSignal): Promise<AudioOut> {
  const data = await file.arrayBuffer();
  if (signal.aborted) throw abortError();
  onProgress(0.2);
  const sampleRate = rate && rate >= 8000 && rate <= 192000 ? Math.round(rate) : 48000;
  const ctx = new OfflineAudioContext(1, 1, sampleRate);
  const buf = await ctx.decodeAudioData(data);
  if (signal.aborted) throw abortError();
  onProgress(0.5);
  let channels: Float32Array[] = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
  if (mono) channels = [downmix(channels)];
  const n = channels[0]?.length ?? 0;
  if (n < 2_000_000) {
    const wav = encodeWav(channels, buf.sampleRate);
    onProgress(1);
    return { blob: new Blob([wav as BlobPart], { type: 'audio/wav' }), ext: 'wav', duration: buf.duration, sampleRate: buf.sampleRate, channels: channels.length, recorded: false };
  }
  // Long sound: write in slices and let the page breathe between them.
  const bytes = new Uint8Array(44 + n * channels.length * 2);
  writeWavHeader(bytes, channels.length, buf.sampleRate, n * channels.length * 2);
  const view = new DataView(bytes.buffer);
  const step = 1_000_000;
  for (let i = 0; i < n; i += step) {
    if (signal.aborted) throw abortError();
    writeSamples(view, 44, channels, i, Math.min(n, i + step));
    onProgress(0.5 + (0.5 * Math.min(n, i + step)) / n);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { blob: new Blob([bytes as BlobPart], { type: 'audio/wav' }), ext: 'wav', duration: buf.duration, sampleRate: buf.sampleRate, channels: channels.length, recorded: false };
}

/** The slow way, when decoding fails: plays the video and records just its sound (WebM with Opus, or M4A). */
export async function recordAudio(src: string, onProgress: (p: Progress) => void, signal: AbortSignal, knownDuration = 0): Promise<AudioOut> {
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('This browser cannot record sound, so the soundtrack cannot be saved here.');
  const v = hiddenVideo(src);
  const audio = new AudioContext();
  let stream: MediaStream | null = null;
  try {
    await audio.resume().catch(() => undefined);
    if (v.readyState < 1) await once(v, 'loadedmetadata', 20000, signal);
    // Recorded WebM files may not say their length; the length found when the file was opened stands in.
    const length = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : knownDuration;
    const source = audio.createMediaElementSource(v);
    const dest = audio.createMediaStreamDestination();
    source.connect(dest);
    stream = dest.stream;
    const recorder = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 160_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((r) => { recorder.onstop = () => r(); });
    const t0 = performance.now();
    const timer = setInterval(() => onProgress({ fraction: length ? v.currentTime / length : 0, elapsed: (performance.now() - t0) / 1000, left: Math.max(0, length - v.currentTime) }), 250);
    try {
      recorder.start(1000);
      const ended = once(v, 'ended', Math.max(30000, length * 1000 * 3), signal);
      await v.play();
      await ended;
    } finally { clearInterval(timer); v.pause(); if (recorder.state !== 'inactive') recorder.stop(); await stopped; }
    const type = mime.split(';')[0];
    let blob = new Blob(chunks, { type });
    if (type.includes('webm') && length > 0 && blob.size < 1.5 * 1024 ** 3) blob = new Blob([fixWebmDuration(new Uint8Array(await blob.arrayBuffer()), length * 1000) as BlobPart], { type });
    return { blob, ext: type.includes('webm') ? 'webm' : 'm4a', duration: length, recorded: true };
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    await audio.close().catch(() => undefined);
    dropVideo(v);
  }
}
