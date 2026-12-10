// The planning maths of the media-gif-capture batch: which frames to take, how long each GIF frame shows, how big
// things come out, and how a contact sheet is laid out. Every tool in this batch is hands-on (its component is in
// src/components/custom/more/<slug>.tsx), so there are no FILE_ENGINES or TEXT_ENGINES here; the components and
// the unit tests import these functions directly.

/** Longest GIF Video to GIF makes, in seconds. */
export const MAX_GIF_SECONDS = 30;
/** Most frames one extraction takes. */
export const MAX_EXTRACT_FRAMES = 300;
/** Most frames GIF Frame Extractor lists. */
export const MAX_GIF_FRAMES = 2000;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** 75.25 → "1:15.250"; with `ms` false → "1:15". Hours appear when needed. */
export function clockTime(seconds: number, ms = true): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = ms ? Math.round(seconds * 1000) : Math.floor(seconds) * 1000;
  const h = Math.floor(total / 3_600_000), m = Math.floor((total % 3_600_000) / 60_000), s = Math.floor((total % 60_000) / 1000), f = total % 1000;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}${ms ? `.${String(f).padStart(3, '0')}` : ''}`;
}

/** A time for a file name: 75.25 → "01m15.250s". */
export function fileTime(seconds: number): string {
  const total = Math.round(Math.max(0, seconds) * 1000);
  const h = Math.floor(total / 3_600_000), m = Math.floor((total % 3_600_000) / 60_000), s = Math.floor((total % 60_000) / 1000), f = total % 1000;
  return `${h ? `${h}h` : ''}${String(m).padStart(2, '0')}m${String(s).padStart(2, '0')}.${String(f).padStart(3, '0')}s`;
}

/** Reads "1:15.5", "75.5" or "1:02:03" as seconds; NaN when it is not a time. */
export function parseClock(text: string): number {
  const t = text.trim();
  if (!/^\d+(?::\d{1,2}){0,2}(?:[.,]\d+)?$/.test(t)) return NaN;
  const parts = t.replace(',', '.').split(':').map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/**
 * Puts a start and end inside the video and at most `max` seconds apart. Returns the clip and whether the end
 * had to move.
 */
export function clampClip(start: number, end: number, duration: number, max = MAX_GIF_SECONDS): { start: number; end: number; trimmed: boolean } {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0;
  let s = Math.max(0, Math.min(Number.isFinite(start) ? start : 0, d));
  let e = Math.max(0, Math.min(Number.isFinite(end) ? end : d, d));
  if (e < s) [s, e] = [e, s];
  let trimmed = false;
  if (e - s > max) { e = s + max; trimmed = true; }
  return { start: round3(s), end: round3(e), trimmed };
}

/** The times to grab for a GIF: from `start`, every 1/fps seconds, before `end` (always at least one). */
export function gifFrameTimes(start: number, end: number, fps: number): number[] {
  const step = 1 / Math.max(1, fps);
  const out: number[] = [];
  const span = Math.max(0, end - start);
  const count = Math.max(1, Math.ceil(span / step - 1e-9));
  for (let i = 0; i < count; i++) out.push(round3(start + i * step));
  return out;
}

/**
 * How long each frame shows, in hundredths of a second (the GIF unit). The rounding is carried from frame to
 * frame, so 15 frames per second gives 7, 7, 6, 7, 7, 6… and the whole GIF lasts exactly as long as the clip.
 * Browsers show delays under 2 as 10, so 2 is the shortest.
 */
export function frameDelays(count: number, fps: number): number[] {
  const out: number[] = [];
  let shown = 0;
  for (let i = 1; i <= count; i++) {
    const target = Math.round((i * 100) / fps);
    const d = Math.max(2, target - shown);
    out.push(d);
    shown += d;
  }
  return out;
}

/** Hundredths of a second from milliseconds, never under 2 (see frameDelays). */
export const msToCs = (ms: number) => Math.max(2, Math.round(ms / 10));

/** A width and the matching height, keeping the shape. Never 0, never wider than `maxWidth`. */
export function fitWidth(srcW: number, srcH: number, width: number, maxWidth = 4096): { width: number; height: number } {
  const w = Math.max(1, Math.min(maxWidth, Math.round(width)));
  return { width: w, height: Math.max(1, Math.round((srcH / Math.max(1, srcW)) * w)) };
}

/** The whole GIF's size from one sample frame: the first frame costs the full sample, later ones about 70%. */
export function estimateGifBytes(sampleFrameBytes: number, frames: number, optimised: boolean): number {
  if (frames <= 0) return 0;
  const later = optimised ? 0.7 : 1;
  return Math.round(800 + sampleFrameBytes * (1 + (frames - 1) * later));
}

export type ExtractMode = 'seconds' | 'frames' | 'marked';

/** Frame times for Video Frame Extractor. Times are kept a little inside the video so the last one decodes. */
export function extractTimes(mode: ExtractMode, duration: number, o: { every?: number; nth?: number; fps?: number; marks?: number[] }, cap = MAX_EXTRACT_FRAMES): { times: number[]; capped: boolean } {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const last = Math.max(0, d - 0.001);
  let times: number[] = [];
  if (mode === 'marked') {
    times = [...new Set((o.marks ?? []).filter((t) => Number.isFinite(t) && t >= 0 && t <= d).map(round3))].sort((a, b) => a - b);
  } else {
    const step = mode === 'seconds' ? Math.max(0.04, o.every ?? 1) : Math.max(1, Math.round(o.nth ?? 1)) / Math.max(1, o.fps ?? 30);
    for (let i = 0; ; i++) {
      const t = round3(i * step);
      if (t > last + 1e-9 || times.length > cap) break;
      times.push(Math.min(t, round3(last)));
    }
  }
  const capped = times.length > cap;
  return { times: capped ? times.slice(0, cap) : times, capped };
}

/** Evenly spread times for a contact sheet: the middle of each of `count` equal parts. */
export function sheetTimes(duration: number, count: number): number[] {
  const d = Number.isFinite(duration) && duration > 0 ? duration : 0;
  return Array.from({ length: Math.max(0, count) }, (_, i) => round3((d * (i + 0.5)) / count));
}

/**
 * A contact-sheet timestamp. Whole seconds when frames are a second or more apart; otherwise tenths or hundredths,
 * so a short clip does not show "0:00" on every frame. Digits are cut, not rounded, as whole seconds are.
 */
export function sheetStamp(t: number, gap: number): string {
  if (!(gap < 1)) return clockTime(t, false);
  const digits = gap >= 0.1 ? 1 : 2;
  const full = clockTime(t, true);
  return full.slice(0, full.length - (3 - digits));
}

/** Tallest contact sheet made, in pixels (browsers cannot draw much larger canvases). */
export const MAX_SHEET_HEIGHT = 16000;

export interface SheetLayout {
  width: number; height: number;
  cellW: number; cellH: number;
  header: number;
  cells: { x: number; y: number }[];
}

/** Where each thumbnail goes on a contact sheet of `cols` × `rows`, `width` pixels wide. */
export function sheetLayout(o: { cols: number; rows: number; width: number; srcW: number; srcH: number; gap: number; header: boolean }): SheetLayout {
  const cols = Math.max(1, Math.round(o.cols)), rows = Math.max(1, Math.round(o.rows));
  const gap = Math.max(0, Math.round(o.gap));
  const cellW = Math.max(16, Math.floor((o.width - gap * (cols + 1)) / cols));
  const cellH = Math.max(9, Math.round((cellW * Math.max(1, o.srcH)) / Math.max(1, o.srcW)));
  const width = cellW * cols + gap * (cols + 1);
  const header = o.header ? Math.max(56, Math.round(width * 0.045)) : 0;
  const cells: { x: number; y: number }[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ x: gap + c * (cellW + gap), y: header + gap + r * (cellH + gap) });
  return { width, height: header + gap + rows * (cellH + gap), cellW, cellH, header, cells };
}

/** Picks the type MediaRecorder will use. MP4 first when asked for and supported, else WebM. */
export function pickRecorderType(isSupported: (t: string) => boolean, want: 'mp4' | 'webm', audio: boolean): { mime: string; ext: 'mp4' | 'webm' } | null {
  const mp4 = audio
    ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4;codecs=avc1,mp4a', 'video/mp4']
    : ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'];
  const webm = audio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const order = want === 'mp4' ? [...mp4, ...webm] : [...webm, ...mp4];
  for (const t of order) {
    let ok = false;
    try { ok = isSupported(t); } catch { ok = false; }
    if (ok) return { mime: t, ext: t.startsWith('video/mp4') ? 'mp4' : 'webm' };
  }
  return null;
}

/** Which formats this browser can record. */
export function recordableFormats(isSupported: (t: string) => boolean): ('mp4' | 'webm')[] {
  const out: ('mp4' | 'webm')[] = [];
  if (pickRecorderType(isSupported, 'mp4', false)?.ext === 'mp4') out.push('mp4');
  if (pickRecorderType(isSupported, 'webm', false)?.ext === 'webm') out.push('webm');
  return out;
}

/** "Screen recording 2026-12-10 at 14.05.09.webm" (no characters file systems dislike). */
export function recordingName(kind: string, at: Date, ext: string): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${kind} ${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} at ${p(at.getHours())}.${p(at.getMinutes())}.${p(at.getSeconds())}.${ext}`;
}

/** The median gap between frame times, as frames per second (for detecting a video's frame rate). */
export function fpsFromTimes(times: number[]): number | null {
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) { const g = times[i] - times[i - 1]; if (g > 0.001 && g < 1) gaps.push(g); }
  if (gaps.length < 3) return null;
  gaps.sort((a, b) => a - b);
  const fps = 1 / gaps[Math.floor(gaps.length / 2)];
  // Snap to the nearest usual rate when close.
  let best: number | null = null;
  for (const r of [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120]) if (Math.abs(fps - r) / r < 0.02 && (best === null || Math.abs(fps - r) < Math.abs(fps - best))) best = r;
  return best ?? Math.round(fps * 100) / 100;
}

/** Sizes of GIF Maker frames: "fit" (inside, with borders), "fill" (cover, cropped) or "first" (first image's size). */
export function placeImage(mode: 'fit' | 'fill' | 'first', srcW: number, srcH: number, boxW: number, boxH: number): { x: number; y: number; w: number; h: number } {
  const scale = mode === 'fill' ? Math.max(boxW / srcW, boxH / srcH) : Math.min(boxW / srcW, boxH / srcH);
  const w = srcW * scale, h = srcH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

/** "Plays forever", "Plays once", "Plays 3 times" for a loop setting; and the GIF loop value for it. */
export function loopValue(mode: 'forever' | 'once' | 'times', times: number): number | null {
  if (mode === 'forever') return 0;
  if (mode === 'once') return null;
  const n = Math.max(1, Math.min(65536, Math.round(times)));
  return n === 1 ? null : n - 1;
}
export function loopLabel(loop: number | null): string {
  if (loop === 0) return 'Plays forever';
  if (loop === null) return 'Plays once';
  return `Plays ${loop + 1} times`;
}
