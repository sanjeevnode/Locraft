// Pure maths for the media-video batch: sizes, crops, bitrates, times and a WAV encoder.
// No browser APIs here, so all of it is unit tested. The pipeline that plays and records is in media-video-render.ts.

export type Turn = 0 | 90 | 180 | 270;

/** What the video tools open. */
export const VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg,.mp4,.m4v,.webm,.mov,.mkv,.ogv';
export const VIDEO_LABEL = 'MP4, WebM, MOV, MKV';
export interface Box { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }

/** Video encoders want even sizes: rounds to the nearest even number, at least 2. */
export const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The size after a quarter turn swaps width and height. */
export function turned(s: Size, turn: Turn): Size {
  return turn === 90 || turn === 270 ? { w: s.h, h: s.w } : { ...s };
}

/** Largest output allowed: 4K UHD in either orientation (browsers' encoders and canvases manage this). */
export const MAX_SIDE = 3840;
export const MAX_PIXELS = 3840 * 2160;

/** Scales a size down (never up) so it fits the limits above, keeping the ratio, with even sides. */
export function capSize(s: Size): Size {
  let k = Math.min(1, MAX_SIDE / Math.max(s.w, s.h), Math.sqrt(MAX_PIXELS / (s.w * s.h)));
  if (!Number.isFinite(k) || k <= 0) k = 1;
  return { w: even(s.w * k), h: even(s.h * k) };
}

export type SizeTarget = { kind: 'keep' } | { kind: 'short'; px: number } | { kind: 'width'; px: number } | { kind: 'height'; px: number };

/**
 * The output size for a target, keeping the ratio. "short" is a preset such as 720p: the shorter side becomes
 * 720 (720 tall for a landscape clip, 720 wide for a portrait one). Sides are even and within 4K.
 */
export function targetSize(src: Size, t: SizeTarget): Size {
  if (src.w <= 0 || src.h <= 0) return { w: 2, h: 2 };
  const r = src.w / src.h;
  let w = src.w, h = src.h;
  if (t.kind === 'short') { if (src.w >= src.h) { h = t.px; w = t.px * r; } else { w = t.px; h = t.px / r; } }
  else if (t.kind === 'width') { w = t.px; h = t.px / r; }
  else if (t.kind === 'height') { h = t.px; w = t.px * r; }
  return capSize({ w, h });
}

/** Resolution presets, named by the shorter side. */
export const PRESETS = [2160, 1080, 720, 480, 360] as const;
export const presetLabel = (p: number) => (p === 2160 ? '2160p (4K)' : `${p}p`);

/** A centred crop box with the given width:height ratio, as large as the frame allows. Null ratio: the whole frame. */
export function ratioBox(src: Size, ratio: number | null): Box {
  if (!ratio || ratio <= 0) return { x: 0, y: 0, w: src.w, h: src.h };
  let w = src.w, h = src.w / ratio;
  if (h > src.h) { h = src.h; w = src.h * ratio; }
  w = Math.floor(w); h = Math.floor(h);
  return { x: Math.floor((src.w - w) / 2), y: Math.floor((src.h - h) / 2), w, h };
}

/** Keeps a crop box inside the frame and at least `min` pixels on each side, with whole-pixel values. */
export function fitBox(b: Box, src: Size, min = 16): Box {
  const w = clamp(Math.round(b.w), Math.min(min, src.w), src.w);
  const h = clamp(Math.round(b.h), Math.min(min, src.h), src.h);
  return { x: clamp(Math.round(b.x), 0, src.w - w), y: clamp(Math.round(b.y), 0, src.h - h), w, h };
}

/**
 * Resizes a crop box from one corner or edge while keeping a ratio (when given). `edge` names the sides being
 * moved: 'nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'. dx and dy are in video pixels.
 */
export function dragEdge(b: Box, edge: string, dx: number, dy: number, src: Size, ratio: number | null, min = 16): Box {
  let { x, y, w, h } = b;
  const right = x + w, bottom = y + h;
  if (edge.includes('w')) { x = clamp(x + dx, 0, right - min); w = right - x; }
  if (edge.includes('e')) { w = clamp(w + dx, min, src.w - x); }
  if (edge.includes('n')) { y = clamp(y + dy, 0, bottom - min); h = bottom - y; }
  if (edge.includes('s')) { h = clamp(h + dy, min, src.h - y); }
  if (ratio) {
    // The side that moved most leads; the other follows the ratio, anchored on the opposite side.
    const horizontal = edge === 'e' || edge === 'w' || (edge.length === 2 && Math.abs(dx) >= Math.abs(dy));
    if (horizontal) h = w / ratio; else w = h * ratio;
    // Shrink both to fit the frame if the follower ran out of room.
    const maxW = edge.includes('w') ? right : src.w - x;
    const maxH = edge.includes('n') ? bottom : src.h - y;
    const k = Math.min(1, maxW / w, maxH / h);
    w *= k; h *= k;
    if (edge.includes('w')) x = right - w;
    if (edge.includes('n')) y = bottom - h;
    if (edge === 'n' || edge === 's') x = clamp(b.x + (b.w - w) / 2, 0, src.w - w);
    if (edge === 'e' || edge === 'w') y = clamp(b.y + (b.h - h) / 2, 0, src.h - h);
  }
  return fitBox({ x, y, w, h }, src, Math.min(min, src.w, src.h));
}

/** Crop ratio presets. */
export const RATIOS: [id: string, label: string, ratio: number | null][] = [
  ['free', 'Free', null], ['16:9', '16:9', 16 / 9], ['9:16', '9:16', 9 / 16], ['1:1', '1:1', 1], ['4:5', '4:5', 4 / 5],
];

// ---------- bitrates and sizes ----------

/** Bits per pixel per frame for each quality step (VP9, VP8 and H.264 at these rates look good to poor). */
export const QUALITY = { high: 0.1, medium: 0.06, low: 0.035, smallest: 0.02 } as const;
export type Quality = keyof typeof QUALITY;
export const MIN_VIDEO_BPS = 150_000;
export const MAX_VIDEO_BPS = 50_000_000;

/** A video bitrate for a size, frame rate and quality step. */
export function qualityBitrate(s: Size, fps: number, q: Quality): number {
  const f = clamp(fps || 30, 1, 120);
  return Math.round(clamp(s.w * s.h * f * QUALITY[q], MIN_VIDEO_BPS, MAX_VIDEO_BPS));
}

/**
 * A bitrate that keeps the look of the source: the source's video bitrate scaled to the new number of pixels,
 * kept between half and twice the "high" step so a very lean or very fat source does not mislead it.
 */
export function keepBitrate(src: Size, out: Size, fps: number, sourceVideoBps: number | null): number {
  const high = qualityBitrate(out, fps, 'high');
  if (!sourceVideoBps || !Number.isFinite(sourceVideoBps) || sourceVideoBps <= 0) return high;
  const scaled = sourceVideoBps * ((out.w * out.h) / Math.max(1, src.w * src.h)) * 1.1;
  return Math.round(clamp(scaled, Math.max(MIN_VIDEO_BPS, high / 2), Math.min(MAX_VIDEO_BPS, high * 2)));
}

/** The video bitrate that lands a file near `bytes` for a clip of `seconds`, after the sound's share. */
export function bitrateForSize(bytes: number, seconds: number, audioBps: number): number {
  if (seconds <= 0) return MIN_VIDEO_BPS;
  // Containers add about 2% on top of the streams.
  const total = (bytes * 8 * 0.98) / seconds;
  return Math.round(clamp(total - audioBps, MIN_VIDEO_BPS, MAX_VIDEO_BPS));
}

/** Expected file size of a recording. */
export const estimateBytes = (videoBps: number, audioBps: number, seconds: number) => Math.round(((videoBps + audioBps) * seconds) / 8 * 1.02);

/** "2.5 Mbit/s", "800 kbit/s". */
export function bitrateText(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return 'Unknown';
  if (bps >= 1e6) return `${(bps / 1e6).toFixed(bps >= 1e7 ? 0 : 1)} Mbit/s`;
  return `${Math.round(bps / 1000)} kbit/s`;
}

// ---------- times ----------

/** 65.3 → "1:05.3"; 3723 → "1:02:03". `tenths` adds one decimal. */
export function clockText(sec: number, tenths = false): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const t = tenths ? Math.round(sec * 10) / 10 : Math.floor(sec + 1e-6);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Reads "1:05.3", "65.3", "1:02:03" or "01:02:03.5" as seconds. NaN when it is not a time. */
export function parseClock(text: string): number {
  const t = text.trim().replace(',', '.');
  if (!/^\d+(?:\.\d*)?$|^\d+:\d{1,2}(?:\.\d*)?$|^\d+:\d{1,2}:\d{1,2}(?:\.\d*)?$/.test(t)) return NaN;
  const parts = t.split(':').map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** "about 2 minutes", "about 40 seconds", for how long an export takes. */
export function aboutText(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'a moment';
  if (sec < 60) { const s = Math.max(1, Math.round(sec)); return `about ${s} ${s === 1 ? 'second' : 'seconds'}`; }
  if (sec < 3600) { const m = Math.round(sec / 60); return `about ${m} ${m === 1 ? 'minute' : 'minutes'}`; }
  const h = sec / 3600;
  return `about ${h < 10 ? h.toFixed(1).replace(/\.0$/, '') : Math.round(h)} hours`;
}

/** "Video 1:30" style time left: "1 min 05 s left", "12 s left". */
export function leftText(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '';
  const s = Math.ceil(sec);
  if (s < 60) return `${s} s left`;
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min left` : `${m} min ${String(s % 60).padStart(2, '0')} s left`;
}

// ---------- output formats ----------

export type Container = 'mp4' | 'webm';
export interface FormatChoice { id: Container; mime: string; label: string; ext: string }

const CANDIDATES: Record<Container, { av: string[]; v: string[] }> = {
  mp4: {
    av: ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4'],
    v: ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'],
  },
  webm: {
    av: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
    v: ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'],
  },
};

/** The recording formats this browser can make, MP4 first. `supported` is MediaRecorder.isTypeSupported. */
export function formatChoices(supported: (mime: string) => boolean, withAudio: boolean): FormatChoice[] {
  const out: FormatChoice[] = [];
  for (const id of ['mp4', 'webm'] as Container[]) {
    const mime = CANDIDATES[id][withAudio ? 'av' : 'v'].find((m) => { try { return supported(m); } catch { return false; } });
    if (mime) out.push({ id, mime, ext: id, label: codecLabel(mime) });
  }
  return out;
}

/** "MP4 (H.264)", "WebM (VP9)". */
export function codecLabel(mime: string): string {
  const m = mime.toLowerCase();
  const box = m.includes('mp4') ? 'MP4' : 'WebM';
  const v = /avc1/.test(m) ? 'H.264' : /vp9|vp09/.test(m) ? 'VP9' : /vp8/.test(m) ? 'VP8' : /av01|av1/.test(m) ? 'AV1' : '';
  return v ? `${box} (${v})` : box;
}

/** `holiday.mov` → `holiday-trimmed.webm`. */
export function outName(file: string, suffix: string, ext: string): string {
  const base = file.replace(/\.[^.]*$/, '') || 'video';
  return `${base}${suffix ? `-${suffix}` : ''}.${ext}`;
}

// ---------- WAV ----------

/** 16-bit PCM WAV from planar float samples (-1 to 1). */
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array {
  const n = channels.length ? channels[0].length : 0;
  const ch = Math.max(1, channels.length);
  const data = n * ch * 2;
  const out = new Uint8Array(44 + data);
  writeWavHeader(out, ch, sampleRate, data);
  const view = new DataView(out.buffer);
  writeSamples(view, 44, channels, 0, n);
  return out;
}

export function writeWavHeader(out: Uint8Array, ch: number, sampleRate: number, dataBytes: number) {
  const v = new DataView(out.buffer, out.byteOffset, 44);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, dataBytes, true);
}

/** Interleaves frames [from, to) of the channels into 16-bit samples at `offset`. */
export function writeSamples(view: DataView, offset: number, channels: Float32Array[], from: number, to: number) {
  const ch = Math.max(1, channels.length);
  let o = offset + from * ch * 2;
  for (let i = from; i < to; i++) {
    for (let c = 0; c < ch; c++) {
      const s = channels.length ? channels[c][i] : 0;
      const x = s <= -1 ? -32768 : s >= 1 ? 32767 : Math.round(s < 0 ? s * 32768 : s * 32767);
      view.setInt16(o, x, true);
      o += 2;
    }
  }
}

/** Averages channels into one. */
export function downmix(channels: Float32Array[]): Float32Array {
  if (channels.length <= 1) return channels[0] ?? new Float32Array(0);
  const n = channels[0].length, out = new Float32Array(n), k = 1 / channels.length;
  for (const c of channels) for (let i = 0; i < n; i++) out[i] += c[i] * k;
  return out;
}
