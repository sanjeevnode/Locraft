// Video Metadata: turns what the container readers found, and what the browser measured, into labelled rows.
import { formatBytes } from '@/lib/format';
import { bitrateText, clockText } from './media-video';
import type { ContainerInfo, TrackInfo } from './media-video-parse';

export type Row = [label: string, value: string, copy?: string];
export interface Measured { duration: number; width: number; height: number; fps: number | null }

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** 1920 × 1080 → "16:9"; awkward sizes → "1.85:1". */
export function aspectText(w: number, h: number): string {
  if (!w || !h) return '';
  const g = gcd(w, h), a = w / g, b = h / g;
  if (a <= 32 && b <= 32) return `${a}:${b}`;
  const known: [number, string][] = [[16 / 9, '16:9'], [9 / 16, '9:16'], [4 / 3, '4:3'], [3 / 4, '3:4'], [21 / 9, '21:9'], [1, '1:1'], [4 / 5, '4:5']];
  const near = known.find(([r]) => Math.abs(r - w / h) < 0.01);
  return near ? `${near[1]} (about)` : `${(w / h).toFixed(2)}:1`;
}

/** 29.97002997 → "29.97 fps"; 30 → "30 fps". */
export const fpsText = (fps: number) => `${Number(fps.toFixed(fps % 1 ? 3 : 0)).toString()} fps`;

const channelText = (n?: number) => (!n ? '' : n === 1 ? 'mono' : n === 2 ? 'stereo' : n === 6 ? '5.1 surround' : n === 8 ? '7.1 surround' : `${n} channels`);
const khz = (hz?: number) => (hz ? `${Number((hz / 1000).toFixed(hz % 1000 ? 1 : 0))} kHz` : '');
const langName = (code?: string) => {
  if (!code) return '';
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
};

/** One line about a track: "H.264 (AVC), High profile, 1920 × 1080, 29.97 fps". */
export function trackText(t: TrackInfo): string {
  const kind = t.kind === 'video' ? 'Video' : t.kind === 'audio' ? 'Sound' : t.kind === 'subtitle' ? 'Subtitles' : 'Data';
  const bits = [t.codec];
  if (t.kind === 'video' && t.width && t.height) bits.push(`${t.width} × ${t.height}`);
  if (t.kind === 'video' && t.fps) bits.push(fpsText(t.fps));
  if (t.kind === 'audio') { const k = khz(t.sampleRate); if (k) bits.push(k); const c = channelText(t.channels); if (c) bits.push(c); }
  if (t.bitrate) bits.push(bitrateText(t.bitrate));
  const lang = langName(t.language);
  if (lang) bits.push(lang);
  if (t.name) bits.push(`“${t.name}”`);
  return `${kind}: ${bits.filter(Boolean).join(', ')}`;
}

const when = (d: Date) => `${d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`;

/** All rows for one file. `info` is null when the container could not be read; `m` when the browser could not play it. */
export function metadataRows(fileSize: number, info: ContainerInfo | null, m: Measured | null): Row[] {
  const rows: Row[] = [];
  const v = info?.tracks.find((t) => t.kind === 'video');
  const a = info?.tracks.find((t) => t.kind === 'audio');
  if (info) rows.push(['Container', info.brand && !/MOV/.test(info.container) ? `${info.container} (brand ${info.brand})` : info.container]);
  const duration = m?.duration || info?.duration || v?.duration || 0;
  if (duration) rows.push(['Duration', `${clockText(duration, true)} (${duration.toFixed(3)} s)`, duration.toFixed(3)]);
  const w = m?.width || v?.width || 0, h = m?.height || v?.height || 0;
  if (w && h) {
    rows.push(['Dimensions', `${w} × ${h}`, `${w}x${h}`]);
    rows.push(['Aspect ratio', aspectText(w, h)]);
  }
  if (info?.rotation) rows.push(['Rotation', `${info.rotation}° clockwise (players turn the picture when showing it)`, String(info.rotation)]);
  if (v?.fps) rows.push(['Frame rate', fpsText(v.fps), v.fps.toFixed(3)]);
  else if (m?.fps) rows.push(['Frame rate', `About ${fpsText(Math.round(m.fps * 100) / 100)} (measured while playing)`, m.fps.toFixed(2)]);
  if (v) rows.push(['Video codec', v.codecId && v.codecId !== v.codec ? `${v.codec} (${v.codecId})` : v.codec]);
  if (a) rows.push(['Audio codec', [a.codecId && a.codecId !== a.codec ? `${a.codec} (${a.codecId})` : a.codec, khz(a.sampleRate), channelText(a.channels)].filter(Boolean).join(', ')]);
  else if (info) rows.push(['Audio', 'No sound track']);
  if (duration) rows.push(['Overall bitrate', bitrateText((fileSize * 8) / duration)]);
  if (v?.bitrate) rows.push(['Video bitrate', bitrateText(v.bitrate)]);
  if (a?.bitrate) rows.push(['Audio bitrate', bitrateText(a.bitrate)]);
  if (info?.created && info.created.getUTCFullYear() > 1971) rows.push(['Created', when(info.created), info.created.toISOString()]);
  if (info?.title) rows.push(['Title', info.title]);
  if (info?.app) rows.push(['Made with', info.app]);
  if (info?.fragmented) rows.push(['Layout', 'Fragmented (made for streaming)']);
  if (info?.tracks.length) {
    rows.push(['Tracks', String(info.tracks.length)]);
    info.tracks.forEach((t, i) => rows.push([`Track ${t.id || i + 1}`, trackText(t)]));
  }
  rows.push(['File size', `${formatBytes(fileSize)} (${fileSize.toLocaleString('en')} bytes)`, String(fileSize)]);
  return rows;
}
