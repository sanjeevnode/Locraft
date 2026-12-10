// A small reader for audio file headers and tags, for the Audio Inspector: MP3 (MPEG frame header, Xing/VBRI,
// ID3v2 and ID3v1), AAC (ADTS), WAV (fmt, data, LIST INFO, id3), AIFF, FLAC (STREAMINFO, Vorbis comments,
// pictures), Ogg (Vorbis, Opus, FLAC; Vorbis comments; duration from the last page) and MP4/M4A (mvhd, mdhd,
// stsd, esds, alac, ilst tags). It reads bytes only; decoding the sound is left to the browser.
import { ascii } from './media-audio-make';

export interface AudioInfo {
  /** "MP3", "WAV", "FLAC"… */
  container: string;
  /** "MPEG-1 Layer III", "AAC LC", "PCM 16-bit"… */
  codec: string;
  duration?: number;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  /** Bits per second. */
  bitrate?: number;
  /** "Variable (VBR)", "Constant (CBR)" */
  bitrateMode?: string;
  /** Other facts: channel mode, encoder, brand… */
  details: [string, string][];
  /** Tags in a readable order: [label, value, from]. */
  tags: { label: string; value: string; from: string }[];
  /** Notes about things that could not be read. */
  notes: string[];
}

const u32be = (b: Uint8Array, p: number) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const u32le = (b: Uint8Array, p: number) => b[p] + (b[p + 1] << 8) + (b[p + 2] << 16) + ((b[p + 3] << 24) >>> 0);
const u16be = (b: Uint8Array, p: number) => (b[p] << 8) | b[p + 1];
const u16le = (b: Uint8Array, p: number) => b[p] | (b[p + 1] << 8);
const u24be = (b: Uint8Array, p: number) => (b[p] << 16) | (b[p + 1] << 8) | b[p + 2];
const u64be = (b: Uint8Array, p: number) => u32be(b, p) * 2 ** 32 + u32be(b, p + 4);
const u64le = (b: Uint8Array, p: number) => u32le(b, p) + u32le(b, p + 4) * 2 ** 32;
const syncsafe = (b: Uint8Array, p: number) => ((b[p] & 0x7f) << 21) | ((b[p + 1] & 0x7f) << 14) | ((b[p + 2] & 0x7f) << 7) | (b[p + 3] & 0x7f);
const utf8 = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b);
const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const clean = (s: string) => s.replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ---------- tag names ----------

/** The usual ID3v1 genre numbers (0–79), also used by ID3v2 "(17)" genres and MP4 gnre atoms. */
export const GENRES = ['Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise', 'Alternative Rock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave', 'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic', 'Rave', 'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock'];

const ID3_NAMES: Record<string, string> = {
  TIT2: 'Title', TT2: 'Title', TPE1: 'Artist', TP1: 'Artist', TALB: 'Album', TAL: 'Album', TPE2: 'Album artist', TP2: 'Album artist',
  TYER: 'Year', TYE: 'Year', TDRC: 'Date', TDRL: 'Release date', TRCK: 'Track', TRK: 'Track', TPOS: 'Disc', TPA: 'Disc', TCON: 'Genre', TCO: 'Genre',
  TCOM: 'Composer', TCM: 'Composer', TBPM: 'BPM', TBP: 'BPM', TKEY: 'Key', TENC: 'Encoded by', TEN: 'Encoded by', TSSE: 'Encoder settings', TSS: 'Encoder settings',
  TCOP: 'Copyright', TCR: 'Copyright', TPUB: 'Publisher', TPB: 'Publisher', TLAN: 'Language', TLEN: 'Length (ms)', TIT1: 'Grouping', TIT3: 'Subtitle',
  TPE3: 'Conductor', TPE4: 'Remixed by', TEXT: 'Lyricist', TSRC: 'ISRC', TMOO: 'Mood', TSOA: 'Album sort', TSOP: 'Artist sort', TSOT: 'Title sort',
  COMM: 'Comment', COM: 'Comment', USLT: 'Lyrics', ULT: 'Lyrics', APIC: 'Cover art', PIC: 'Cover art', WXXX: 'Link', TXXX: 'Custom',
};
const VORBIS_NAMES: Record<string, string> = {
  TITLE: 'Title', ARTIST: 'Artist', ALBUM: 'Album', ALBUMARTIST: 'Album artist', 'ALBUM ARTIST': 'Album artist', DATE: 'Date', YEAR: 'Year',
  TRACKNUMBER: 'Track', TRACKTOTAL: 'Tracks', TOTALTRACKS: 'Tracks', DISCNUMBER: 'Disc', GENRE: 'Genre', COMPOSER: 'Composer', COMMENT: 'Comment',
  DESCRIPTION: 'Comment', COPYRIGHT: 'Copyright', ORGANIZATION: 'Publisher', LABEL: 'Publisher', ENCODER: 'Encoder', ENCODED_BY: 'Encoded by',
  BPM: 'BPM', LYRICS: 'Lyrics', ISRC: 'ISRC', PERFORMER: 'Performer', LANGUAGE: 'Language', METADATA_BLOCK_PICTURE: 'Cover art',
};
const RIFF_NAMES: Record<string, string> = {
  INAM: 'Title', IART: 'Artist', IPRD: 'Album', ICRD: 'Date', IGNR: 'Genre', ICMT: 'Comment', ISFT: 'Software', ITRK: 'Track', IPRT: 'Track',
  ICOP: 'Copyright', IENG: 'Engineer', ISBJ: 'Subject', IKEY: 'Keywords', ISRC: 'Source',
};
const MP4_NAMES: Record<string, string> = {
  '©nam': 'Title', '©ART': 'Artist', '©alb': 'Album', aART: 'Album artist', '©day': 'Date', trkn: 'Track', disk: 'Disc', '©gen': 'Genre', gnre: 'Genre',
  '©wrt': 'Composer', '©cmt': 'Comment', '©too': 'Encoder', '©lyr': 'Lyrics', cprt: 'Copyright', tmpo: 'BPM', covr: 'Cover art', '©grp': 'Grouping',
  desc: 'Description', soar: 'Artist sort', sonm: 'Title sort', soal: 'Album sort', cpil: 'Compilation', pgap: 'Gapless',
};

/** Tags people care about first; the rest follow in file order. */
const ORDER = ['Title', 'Artist', 'Album', 'Album artist', 'Track', 'Tracks', 'Disc', 'Year', 'Date', 'Genre', 'Composer', 'Comment'];
function sortTags(tags: AudioInfo['tags']): AudioInfo['tags'] {
  const rank = (l: string) => { const i = ORDER.indexOf(l); return i < 0 ? ORDER.length : i; };
  return tags.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t.label) - rank(b.t.label) || a.i - b.i).map(({ t }) => t);
}
const genreName = (v: string) => v.replace(/^\((\d+)\)(.*)$/, (_, n, rest) => rest || GENRES[Number(n)] || n).replace(/^(\d+)$/, (n) => GENRES[Number(n)] ?? n);

// ---------- ID3 ----------

function id3Text(b: Uint8Array, enc: number): string {
  if (enc === 0) return clean(latin1(b));
  if (enc === 3) return clean(utf8(b));
  // UTF-16: with a BOM (1) or big-endian (2).
  let le = enc === 1, start = 0;
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) { le = true; start = 2; } else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) { le = false; start = 2; }
  const n = Math.floor((b.length - start) / 2);
  let s = '';
  for (let i = 0; i < n; i++) {
    const c = le ? u16le(b, start + i * 2) : u16be(b, start + i * 2);
    s += String.fromCharCode(c);
  }
  return clean(s.replace(/﻿/g, ''));
}

/** Where a text with this encoding ends (a 0 byte, or 0 0 on a 2-byte boundary for UTF-16). */
function termEnd(b: Uint8Array, from: number, enc: number): [end: number, next: number] {
  if (enc === 1 || enc === 2) {
    for (let i = from; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return [i, i + 2];
    return [b.length, b.length];
  }
  for (let i = from; i < b.length; i++) if (b[i] === 0) return [i, i + 1];
  return [b.length, b.length];
}

/** Reads an ID3v2 tag at `at`. Returns its full size (0 if there is none). */
export function readId3v2(b: Uint8Array, at: number, tags: AudioInfo['tags'], details?: [string, string][]): number {
  if (at + 10 > b.length || ascii(b, at, 3) !== 'ID3') return 0;
  const ver = b[at + 3], flags = b[at + 5];
  const size = syncsafe(b, at + 6);
  const total = 10 + size + (flags & 0x10 ? 10 : 0);
  if (ver < 2 || ver > 4) return total;
  details?.push(['Tag', `ID3v2.${ver}`]);
  let body = b.subarray(at + 10, Math.min(b.length, at + 10 + size));
  // Unsynchronisation over the whole tag (v2.2 and v2.3): FF 00 back to FF.
  if (flags & 0x80 && ver < 4) {
    const out: number[] = [];
    for (let i = 0; i < body.length; i++) { out.push(body[i]); if (body[i] === 0xff && body[i + 1] === 0) i++; }
    body = Uint8Array.from(out);
  }
  let p = 0;
  // Skip an extended header.
  if (flags & 0x40 && ver >= 3) p += ver === 4 ? syncsafe(body, 0) : u32be(body, 0) + 4;
  const idLen = ver === 2 ? 3 : 4, headLen = ver === 2 ? 6 : 10;
  while (p + headLen <= body.length) {
    const id = ascii(body, p, idLen);
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
    const fsize = ver === 2 ? u24be(body, p + 3) : ver === 4 ? syncsafe(body, p + 4) : u32be(body, p + 4);
    const fflags = ver === 2 ? 0 : u16be(body, p + 8);
    let data = body.subarray(p + headLen, Math.min(body.length, p + headLen + fsize));
    p += headLen + fsize;
    if (fsize <= 0) continue;
    // Compressed or encrypted frames are skipped; a data length indicator (v2.4) is stepped over.
    if (ver === 4 && fflags & 0x000c) continue;
    if (ver === 3 && fflags & 0x00c0) continue;
    if (ver === 4 && fflags & 0x0001) data = data.subarray(4);
    const label = ID3_NAMES[id];
    const enc = data[0];
    if (id === 'APIC' || id === 'PIC') {
      let mime: string, q: number;
      if (id === 'PIC') { mime = ascii(data, 1, 3); q = 4; } else { const e = termEnd(data, 1, 0); mime = latin1(data.subarray(1, e[0])); q = e[1]; }
      const kind = data[q];
      const [, next] = termEnd(data, q + 1, enc);
      const type = /png/i.test(mime) ? 'PNG' : /jpe?g/i.test(mime) ? 'JPEG' : mime.replace(/^image\//, '').toUpperCase() || 'image';
      tags.push({ label: 'Cover art', value: `${type}, ${kb(data.length - next)}${kind === 3 ? ', front cover' : ''}`, from: 'ID3v2' });
    } else if (id === 'COMM' || id === 'COM' || id === 'USLT' || id === 'ULT') {
      const [dEnd, next] = termEnd(data, 4, enc);
      const desc = id3Text(data.subarray(4, dEnd), enc);
      const text = id3Text(data.subarray(next), enc);
      if (!text) continue;
      if (label === 'Lyrics') tags.push({ label, value: text.length > 160 ? `${text.slice(0, 160)}…` : text, from: 'ID3v2' });
      // iTunes keeps technical notes in comments named iTunNORM, iTunSMPB…; those are not shown.
      else if (!/^iTun/.test(desc)) tags.push({ label: desc && desc !== 'Comment' ? `Comment (${desc})` : 'Comment', value: text, from: 'ID3v2' });
    } else if (id === 'TXXX' || id === 'TXX') {
      const [dEnd, next] = termEnd(data, 1, enc);
      const desc = id3Text(data.subarray(1, dEnd), enc), text = id3Text(data.subarray(next), enc);
      if (text) tags.push({ label: desc || 'Custom', value: text, from: 'ID3v2' });
    } else if (id[0] === 'T' && label) {
      let text = id3Text(data.subarray(1), enc);
      if (label === 'Genre') text = genreName(text);
      if (text) tags.push({ label, value: text, from: 'ID3v2' });
    }
  }
  return total;
}

/** The 128-byte ID3v1 tag at the end of a file. Returns true if there was one. */
export function readId3v1(b: Uint8Array, tags: AudioInfo['tags']): boolean {
  if (b.length < 128) return false;
  const p = b.length - 128;
  if (ascii(b, p, 3) !== 'TAG') return false;
  const field = (o: number, n: number) => clean(latin1(b.subarray(p + o, p + o + n)).replace(/\0.*$/s, ''));
  const add = (label: string, value: string) => { if (value) tags.push({ label, value, from: 'ID3v1' }); };
  add('Title', field(3, 30)); add('Artist', field(33, 30)); add('Album', field(63, 30)); add('Year', field(93, 4));
  const v11 = b[p + 125] === 0 && b[p + 126] !== 0;
  add('Comment', field(97, v11 ? 28 : 30));
  if (v11) add('Track', String(b[p + 126]));
  if (b[p + 127] < GENRES.length) add('Genre', GENRES[b[p + 127]]);
  return true;
}

// ---------- Vorbis comments ----------

/** A Vorbis comment block (little-endian lengths): vendor, then KEY=value pairs. */
function readVorbisComments(b: Uint8Array, at: number, from: string, tags: AudioInfo['tags'], details: [string, string][]) {
  if (at + 8 > b.length) return;
  const vlen = u32le(b, at);
  const vendor = utf8(b.subarray(at + 4, at + 4 + vlen));
  if (vendor) details.push(['Vendor', vendor]);
  let p = at + 4 + vlen;
  const count = u32le(b, p); p += 4;
  for (let i = 0; i < count && p + 4 <= b.length; i++) {
    const len = u32le(b, p); p += 4;
    const raw = b.subarray(p, Math.min(b.length, p + len)); p += len;
    const eq = raw.indexOf(0x3d);
    if (eq < 0) continue;
    const key = latin1(raw.subarray(0, eq)).toUpperCase();
    if (key === 'METADATA_BLOCK_PICTURE') { tags.push({ label: 'Cover art', value: `Embedded picture, ${kb((raw.length - eq) * 0.75)}`, from }); continue; }
    let value = utf8(raw.subarray(eq + 1)).trim();
    if (!value) continue;
    const label = VORBIS_NAMES[key] ?? key.charAt(0) + key.slice(1).toLowerCase().replace(/_/g, ' ');
    if (label === 'Genre') value = genreName(value);
    if (label === 'Lyrics' && value.length > 160) value = `${value.slice(0, 160)}…`;
    tags.push({ label, value, from });
  }
}

// ---------- MP3 and AAC ----------

const BITRATES: Record<string, number[]> = {
  '1-1': [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  '1-2': [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  '1-3': [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  '2-1': [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  '2-2': [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES: Record<string, number[]> = { '1': [44100, 48000, 32000], '2': [22050, 24000, 16000], '2.5': [11025, 12000, 8000] };
const MODES = ['Stereo', 'Joint stereo', 'Dual channel', 'Mono'];

export interface MpegFrame { version: '1' | '2' | '2.5'; layer: 1 | 2 | 3; bitrate: number; sampleRate: number; padding: number; mode: number; length: number; samples: number }

/** Reads an MPEG audio frame header at p, or null. */
export function mpegFrame(b: Uint8Array, p: number): MpegFrame | null {
  if (p + 4 > b.length || b[p] !== 0xff || (b[p + 1] & 0xe0) !== 0xe0) return null;
  const vBits = (b[p + 1] >> 3) & 3, lBits = (b[p + 1] >> 1) & 3;
  if (vBits === 1 || lBits === 0) return null;
  const version = vBits === 3 ? '1' : vBits === 2 ? '2' : '2.5';
  const layer = (4 - lBits) as 1 | 2 | 3;
  const bi = b[p + 2] >> 4, si = (b[p + 2] >> 2) & 3;
  if (bi === 0 || bi === 15 || si === 3) return null;
  const table = version === '1' ? `1-${layer}` : layer === 1 ? '2-1' : '2-2';
  const bitrate = BITRATES[table][bi] * 1000, sampleRate = RATES[version][si];
  const padding = (b[p + 2] >> 1) & 1, mode = b[p + 3] >> 6;
  const samples = layer === 1 ? 384 : layer === 2 || version === '1' ? 1152 : 576;
  const length = layer === 1 ? Math.floor((12 * bitrate) / sampleRate + padding) * 4 : Math.floor((samples / 8) * bitrate / sampleRate) + padding;
  return { version, layer, bitrate, sampleRate, padding, mode, length, samples };
}

function readMp3(b: Uint8Array, start: number, info: AudioInfo, hasV1: boolean) {
  // The first frame header that is followed by another one where its length says.
  let p = start, f: MpegFrame | null = null;
  const limit = Math.min(b.length - 4, start + 256 * 1024);
  for (; p < limit; p++) {
    if (b[p] !== 0xff) continue;
    const a = mpegFrame(b, p);
    if (!a || a.length < 24) continue;
    const next = mpegFrame(b, p + a.length);
    if (next && next.version === a.version && next.layer === a.layer && next.sampleRate === a.sampleRate) { f = a; break; }
    if (p + a.length >= b.length) { f = a; break; }
  }
  if (!f) { info.notes.push('No MPEG audio frames were found.'); return; }
  info.codec = `MPEG-${f.version} Layer ${['I', 'II', 'III'][f.layer - 1]}`;
  info.container = f.layer === 3 ? 'MP3' : f.layer === 2 ? 'MP2' : 'MP1';
  info.sampleRate = f.sampleRate;
  info.channels = f.mode === 3 ? 1 : 2;
  info.details.push(['Channel mode', MODES[f.mode]]);
  const audioBytes = b.length - p - (hasV1 ? 128 : 0);
  // Xing / Info (LAME) or VBRI headers give the frame count of the whole file.
  const side = f.version === '1' ? (f.mode === 3 ? 17 : 32) : (f.mode === 3 ? 9 : 17);
  const x = p + 4 + side;
  const tag = ascii(b, x, 4);
  let frames = 0, bytes = 0;
  if (tag === 'Xing' || tag === 'Info') {
    const flags = u32be(b, x + 4);
    let q = x + 8;
    if (flags & 1) { frames = u32be(b, q); q += 4; }
    if (flags & 2) { bytes = u32be(b, q); q += 4; }
    if (flags & 4) q += 100;
    if (flags & 8) q += 4;
    const enc = ascii(b, q, 9).replace(/[^\x20-\x7e]/g, '').trim();
    if (/^(LAME|Lavf|Lavc|GOGO)/.test(enc)) info.details.push(['Encoder', enc]);
    info.bitrateMode = tag === 'Xing' ? 'Variable (VBR)' : 'Constant (CBR)';
  } else if (ascii(b, p + 36, 4) === 'VBRI') {
    bytes = u32be(b, p + 36 + 10); frames = u32be(b, p + 36 + 14);
    info.bitrateMode = 'Variable (VBR)';
  }
  if (frames) {
    info.duration = (frames * f.samples) / f.sampleRate;
    info.bitrate = Math.round(((bytes || audioBytes) * 8) / info.duration);
  } else {
    info.bitrateMode ??= 'Constant (CBR)';
    info.bitrate = f.bitrate;
    info.duration = (audioBytes * 8) / f.bitrate;
    info.notes.push('The length is worked out from the bitrate of the first frame. For a variable-bitrate file without a Xing header it is an estimate.');
  }
}

const ADTS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const AAC_PROFILES = ['AAC Main', 'AAC LC', 'AAC SSR', 'AAC LTP'];
function readAdts(b: Uint8Array, start: number, info: AudioInfo) {
  info.container = 'AAC (ADTS)';
  const profile = b[start + 2] >> 6, si = (b[start + 2] >> 2) & 15, ch = ((b[start + 2] & 1) << 2) | (b[start + 3] >> 6);
  info.codec = AAC_PROFILES[profile];
  info.sampleRate = ADTS_RATES[si];
  info.channels = ch || undefined;
  // Count every frame for the length: each one is 1024 samples.
  let p = start, frames = 0;
  while (p + 7 <= b.length && b[p] === 0xff && (b[p + 1] & 0xf6) === 0xf0) {
    const len = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5);
    if (len < 7) break;
    frames++; p += len;
  }
  if (info.sampleRate && frames) {
    info.duration = (frames * 1024) / info.sampleRate;
    info.bitrate = Math.round(((p - start) * 8) / info.duration);
  }
}

// ---------- WAV and AIFF ----------

const WAV_FORMATS: Record<number, string> = { 1: 'PCM', 2: 'Microsoft ADPCM', 3: 'IEEE float', 6: 'A-law', 7: 'µ-law', 0x11: 'IMA ADPCM', 0x31: 'GSM 6.10', 0x50: 'MPEG', 0x55: 'MP3' };
function readWav(b: Uint8Array, info: AudioInfo) {
  info.container = ascii(b, 0, 4) === 'RF64' ? 'WAV (RF64)' : 'WAV';
  let p = 12, byteRate = 0, dataSize = 0;
  while (p + 8 <= b.length) {
    const id = ascii(b, p, 4);
    let size = u32le(b, p + 4);
    const body = p + 8;
    if (id === 'ds64' && size >= 16) dataSize = u64le(b, body + 8);
    if (id === 'fmt ' && size >= 16) {
      let format = u16le(b, body);
      if (format === 0xfffe && size >= 26) { format = u16le(b, body + 24); info.details.push(['Header', 'Extensible']); }
      info.channels = u16le(b, body + 2);
      info.sampleRate = u32le(b, body + 4);
      byteRate = u32le(b, body + 8);
      const bits = u16le(b, body + 14);
      if (format === 1 || format === 3) info.bitDepth = bits;
      info.codec = `${WAV_FORMATS[format] ?? `Format 0x${format.toString(16)}`}${format === 1 || format === 3 ? ` ${bits}-bit` : ''}`;
      info.bitrate = byteRate * 8;
      info.bitrateMode = 'Constant (CBR)';
    } else if (id === 'data') {
      if (size !== 0xffffffff || !dataSize) dataSize = size;
      // A data chunk that runs to the end: stop here, there is nothing after it worth reading.
      size = Math.min(dataSize, b.length - body);
    } else if (id === 'LIST' && ascii(b, body, 4) === 'INFO') {
      let q = body + 4;
      while (q + 8 <= body + size && q + 8 <= b.length) {
        const sid = ascii(b, q, 4), slen = u32le(b, q + 4);
        const value = clean(utf8(b.subarray(q + 8, Math.min(b.length, q + 8 + slen))));
        if (value) tags_push(info, RIFF_NAMES[sid] ?? sid, value, 'RIFF INFO');
        q += 8 + slen + (slen & 1);
      }
    } else if (id === 'id3 ' || id === 'ID3 ') {
      readId3v2(b, body, info.tags);
    }
    p = body + size + (size & 1);
  }
  if (byteRate && dataSize) info.duration = dataSize / byteRate;
  if (!info.sampleRate) info.notes.push('The WAV format chunk is missing.');
}
function tags_push(info: AudioInfo, label: string, value: string, from: string) { info.tags.push({ label, value, from }); }

/** An 80-bit IEEE extended float (AIFF sample rates). */
function ext80(b: Uint8Array, p: number): number {
  const exp = ((b[p] & 0x7f) << 8) | b[p + 1];
  const hi = u32be(b, p + 2), lo = u32be(b, p + 6);
  if (!exp && !hi && !lo) return 0;
  return (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63) * (b[p] & 0x80 ? -1 : 1);
}
function readAiff(b: Uint8Array, info: AudioInfo) {
  const aifc = ascii(b, 8, 4) === 'AIFC';
  info.container = aifc ? 'AIFF-C' : 'AIFF';
  info.codec = 'PCM (big-endian)';
  let p = 12;
  while (p + 8 <= b.length) {
    const id = ascii(b, p, 4), size = u32be(b, p + 4), body = p + 8;
    if (id === 'COMM') {
      info.channels = u16be(b, body);
      const frames = u32be(b, body + 2);
      info.bitDepth = u16be(b, body + 6);
      info.sampleRate = Math.round(ext80(b, body + 8));
      if (info.sampleRate) info.duration = frames / info.sampleRate;
      if (aifc) { const c = ascii(b, body + 18, 4); info.codec = c === 'NONE' ? 'PCM (big-endian)' : c === 'sowt' ? 'PCM (little-endian)' : c === 'fl32' ? 'IEEE float' : c; }
      info.codec += ` ${info.bitDepth}-bit`;
      if (info.sampleRate && info.channels) info.bitrate = info.sampleRate * info.channels * info.bitDepth;
    } else if (['NAME', 'AUTH', '(c) ', 'ANNO'].includes(id)) {
      const label = { NAME: 'Title', AUTH: 'Artist', '(c) ': 'Copyright', ANNO: 'Comment' }[id]!;
      const value = clean(latin1(b.subarray(body, body + size)));
      if (value) info.tags.push({ label, value, from: 'AIFF' });
    } else if (id === 'ID3 ') readId3v2(b, body, info.tags);
    p = body + size + (size & 1);
  }
}

// ---------- FLAC ----------

function readFlac(b: Uint8Array, start: number, info: AudioInfo) {
  info.container = 'FLAC';
  info.codec = 'FLAC (lossless)';
  let p = start + 4, last = false;
  while (!last && p + 4 <= b.length) {
    last = (b[p] & 0x80) !== 0;
    const type = b[p] & 0x7f, len = u24be(b, p + 1), body = p + 4;
    if (type === 0 && len >= 18) readStreamInfo(b, body, info);
    else if (type === 4) readVorbisComments(b, body, 'Vorbis comment', info.tags, info.details);
    else if (type === 6) {
      const mlen = u32be(b, body + 4);
      const mime = latin1(b.subarray(body + 8, body + 8 + mlen));
      const dlen = u32be(b, body + 8 + mlen);
      const q = body + 12 + mlen + dlen + 16;
      info.tags.push({ label: 'Cover art', value: `${/png/i.test(mime) ? 'PNG' : /jpe?g/i.test(mime) ? 'JPEG' : mime}, ${kb(u32be(b, q))}`, from: 'FLAC picture' });
    }
    p = body + len;
  }
  if (info.duration) info.bitrate = Math.round(((b.length - p) * 8) / info.duration);
  info.bitrateMode = 'Variable (VBR)';
}
function readStreamInfo(b: Uint8Array, p: number, info: AudioInfo) {
  info.sampleRate = (b[p + 10] << 12) | (b[p + 11] << 4) | (b[p + 12] >> 4);
  info.channels = ((b[p + 12] >> 1) & 7) + 1;
  info.bitDepth = (((b[p + 12] & 1) << 4) | (b[p + 13] >> 4)) + 1;
  const total = (b[p + 13] & 15) * 2 ** 32 + u32be(b, p + 14);
  if (total && info.sampleRate) info.duration = total / info.sampleRate;
}

// ---------- Ogg ----------

/** The first `max` packets of the first logical stream. */
function oggPackets(b: Uint8Array, max: number): Uint8Array[] {
  const packets: Uint8Array[] = [];
  let cur: Uint8Array[] = [], p = 0, serial = -1;
  while (p + 27 <= b.length && packets.length < max && ascii(b, p, 4) === 'OggS') {
    const segs = b[p + 26], s = u32le(b, p + 14);
    if (serial < 0) serial = s;
    let q = p + 27 + segs;
    for (let i = 0; i < segs; i++) {
      const len = b[p + 27 + i];
      if (s === serial) cur.push(b.subarray(q, q + len));
      q += len;
      if (len < 255 && s === serial) {
        const total = cur.reduce((a, c) => a + c.length, 0);
        const out = new Uint8Array(total);
        let o = 0;
        for (const c of cur) { out.set(c, o); o += c.length; }
        packets.push(out); cur = [];
        if (packets.length >= max) break;
      }
    }
    p = q;
  }
  return packets;
}
/** The granule position on the last page of the stream, found by searching back from the end. */
function lastGranule(b: Uint8Array): number {
  for (let p = b.length - 27; p >= Math.max(0, b.length - 256 * 1024); p--) {
    if (b[p] === 0x4f && b[p + 1] === 0x67 && b[p + 2] === 0x67 && b[p + 3] === 0x53) {
      const g = u64le(b, p + 6);
      if (g < 2 ** 52) return g;
    }
  }
  return 0;
}
function readOgg(b: Uint8Array, info: AudioInfo) {
  info.container = 'Ogg';
  const [head, comments] = oggPackets(b, 2);
  if (!head) { info.notes.push('The Ogg pages could not be read.'); return; }
  let preSkip = 0, rate = 0;
  if (ascii(head, 0, 7) === '\x01vorbis') {
    info.codec = 'Vorbis';
    info.channels = head[11];
    info.sampleRate = rate = u32le(head, 12);
    const nominal = u32le(head, 20);
    if (nominal > 0 && nominal < 2 ** 31) info.details.push(['Nominal bitrate', `${Math.round(nominal / 1000)} kbps`]);
    if (comments && ascii(comments, 0, 7) === '\x03vorbis') readVorbisComments(comments, 7, 'Vorbis comment', info.tags, info.details);
  } else if (ascii(head, 0, 8) === 'OpusHead') {
    info.codec = 'Opus';
    info.channels = head[9];
    preSkip = u16le(head, 10);
    rate = 48000;
    info.sampleRate = 48000;
    const input = u32le(head, 12);
    if (input) info.details.push(['Original sample rate', `${input.toLocaleString('en-US')} Hz`]);
    if (comments && ascii(comments, 0, 8) === 'OpusTags') readVorbisComments(comments, 8, 'Opus tags', info.tags, info.details);
  } else if (ascii(head, 0, 5) === '\x7fFLAC') {
    info.codec = 'FLAC (lossless)';
    readStreamInfo(head, 13 + 4, info);
    rate = info.sampleRate ?? 0;
    if (comments && (comments[0] & 0x7f) === 4) readVorbisComments(comments, 4, 'Vorbis comment', info.tags, info.details);
  } else if (ascii(head, 0, 8) === 'Speex   ') {
    info.codec = 'Speex';
    info.sampleRate = rate = u32le(head, 36);
    info.channels = u32le(head, 48);
  } else {
    info.codec = 'Unknown Ogg codec';
  }
  const g = lastGranule(b);
  if (rate && g > preSkip) {
    info.duration = (g - preSkip) / rate;
    info.bitrate = Math.round((b.length * 8) / info.duration);
    info.bitrateMode = 'Variable (VBR)';
  }
}

// ---------- MP4 / M4A ----------

interface Box { type: string; start: number; body: number; end: number }
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let p = from;
  while (p + 8 <= to) {
    let size = u32be(b, p);
    const type = latin1(b.subarray(p + 4, p + 8));
    let body = p + 8;
    if (size === 1) { size = u64be(b, p + 8); body = p + 16; } else if (size === 0) size = to - p;
    if (size < 8 || p + size > to + 8) { out.push({ type, start: p, body, end: to }); break; }
    out.push({ type, start: p, body, end: Math.min(to, p + size) });
    p += size;
  }
  return out;
}
const child = (b: Uint8Array, box: Box | undefined, type: string, skip = 0) => box && boxes(b, box.body + skip, box.end).find((x) => x.type === type);

const AOT: Record<number, string> = { 1: 'AAC Main', 2: 'AAC LC', 3: 'AAC SSR', 4: 'AAC LTP', 5: 'HE-AAC (SBR)', 23: 'AAC LD', 29: 'HE-AAC v2 (PS)', 39: 'AAC ELD', 42: 'xHE-AAC (USAC)' };

/** The length and start of an MPEG-4 descriptor at p: tag, then a size in up to four 7-bit bytes. */
function descriptor(b: Uint8Array, p: number): { tag: number; len: number; body: number } {
  const tag = b[p];
  let len = 0, q = p + 1;
  for (let i = 0; i < 4; i++) { const c = b[q++]; len = (len << 7) | (c & 0x7f); if (!(c & 0x80)) break; }
  return { tag, len, body: q };
}
function readEsds(b: Uint8Array, box: Box, info: AudioInfo) {
  let p = box.body + 4;
  let d = descriptor(b, p);
  if (d.tag === 3) { p = d.body + 3; const flags = b[d.body + 2]; if (flags & 0x80) p += 2; if (flags & 0x40) p += 1 + b[p]; if (flags & 0x20) p += 2; d = descriptor(b, p); }
  if (d.tag !== 4) return;
  const oti = b[d.body];
  const avg = u32be(b, d.body + 9);
  if (avg) info.bitrate = avg;
  if (oti === 0x69 || oti === 0x6b) { info.codec = 'MP3 (in MP4)'; return; }
  const ds = descriptor(b, d.body + 13);
  if (ds.tag === 5 && ds.len >= 2) {
    let aot = b[ds.body] >> 3;
    if (aot === 31) aot = 32 + (((b[ds.body] & 7) << 3) | (b[ds.body + 1] >> 5));
    info.codec = AOT[aot] ?? `AAC (object type ${aot})`;
  }
}
function readMp4(b: Uint8Array, info: AudioInfo) {
  const top = boxes(b, 0, b.length);
  const ftyp = top.find((x) => x.type === 'ftyp');
  const brand = ftyp ? ascii(b, ftyp.body, 4).trim() : '';
  info.container = brand === 'M4A' ? 'M4A (MPEG-4 audio)' : brand === 'M4B' ? 'M4B (audiobook)' : `MP4${brand ? ` (${brand})` : ''}`;
  if (brand) info.details.push(['Brand', brand]);
  const moov = top.find((x) => x.type === 'moov');
  if (!moov) { info.notes.push('The file has no moov box, so its details cannot be read.'); return; }
  const mvhd = child(b, moov, 'mvhd');
  if (mvhd) {
    const v = b[mvhd.body];
    const scale = v === 1 ? u32be(b, mvhd.body + 20) : u32be(b, mvhd.body + 12);
    const dur = v === 1 ? u64be(b, mvhd.body + 24) : u32be(b, mvhd.body + 16);
    if (scale) info.duration = dur / scale;
  }
  // The first sound track.
  for (const trak of boxes(b, moov.body, moov.end).filter((x) => x.type === 'trak')) {
    const mdia = child(b, trak, 'mdia');
    const hdlr = child(b, mdia, 'hdlr');
    if (!hdlr || ascii(b, hdlr.body + 8, 4) !== 'soun') continue;
    const mdhd = child(b, mdia, 'mdhd');
    if (mdhd) {
      const v = b[mdhd.body];
      const scale = v === 1 ? u32be(b, mdhd.body + 20) : u32be(b, mdhd.body + 12);
      const dur = v === 1 ? u64be(b, mdhd.body + 24) : u32be(b, mdhd.body + 16);
      if (scale && dur) info.duration = dur / scale;
    }
    const stsd = child(b, child(b, child(b, mdia, 'minf'), 'stbl'), 'stsd');
    if (stsd) {
      const entry = boxes(b, stsd.body + 8, stsd.end)[0];
      if (entry) {
        const e = entry.body;
        info.codec = { mp4a: 'AAC', alac: 'Apple Lossless (ALAC)', 'ac-3': 'Dolby Digital (AC-3)', 'ec-3': 'Dolby Digital Plus (E-AC-3)', Opus: 'Opus', fLaC: 'FLAC (lossless)', '.mp3': 'MP3 (in MP4)' }[entry.type] ?? entry.type;
        info.channels = u16be(b, e + 16);
        info.bitDepth = entry.type === 'alac' || entry.type === 'fLaC' ? u16be(b, e + 18) : undefined;
        info.sampleRate = u32be(b, e + 24) >>> 16 || undefined;
        const inner = boxes(b, e + 28, entry.end);
        const esds = inner.find((x) => x.type === 'esds');
        if (esds) readEsds(b, esds, info);
        const alac = inner.find((x) => x.type === 'alac');
        if (alac && alac.end - alac.body >= 28) {
          info.bitDepth = b[alac.body + 4 + 5];
          info.channels = b[alac.body + 4 + 9];
          info.sampleRate = u32be(b, alac.body + 4 + 20);
        }
      }
    }
    break;
  }
  if (info.duration && !info.bitrate) {
    const mdat = top.find((x) => x.type === 'mdat');
    if (mdat) info.bitrate = Math.round(((mdat.end - mdat.body) * 8) / info.duration);
  }
  // Tags: moov > udta > meta > ilst. The meta box is a full box (4 bytes of version and flags) in MP4 files.
  const udta = child(b, moov, 'udta');
  const meta = udta && boxes(b, udta.body, udta.end).find((x) => x.type === 'meta');
  if (!meta) return;
  const skip = ascii(b, meta.body + 4, 4) === 'hdlr' ? 0 : 4;
  const ilst = child(b, meta, 'ilst', skip);
  if (!ilst) return;
  for (const item of boxes(b, ilst.body, ilst.end)) {
    const inner = boxes(b, item.body, item.end);
    const data = inner.find((x) => x.type === 'data');
    if (!data) continue;
    const type = u32be(b, data.body) & 0xffffff, payload = b.subarray(data.body + 8, data.end);
    let label = MP4_NAMES[item.type], value = '';
    if (item.type === '----') {
      const name = inner.find((x) => x.type === 'name');
      const n = name ? utf8(b.subarray(name.body + 4, name.end)) : 'Custom';
      if (/^iTun/.test(n)) continue;
      label = n; value = utf8(payload);
    } else if (item.type === 'trkn' || item.type === 'disk') {
      const n = u16be(payload, 2), of = u16be(payload, 4);
      value = of ? `${n} of ${of}` : String(n);
    } else if (item.type === 'gnre') value = GENRES[u16be(payload, 0) - 1] ?? '';
    else if (item.type === 'covr') value = `${type === 14 ? 'PNG' : type === 13 ? 'JPEG' : 'Image'}, ${kb(payload.length)}`;
    else if (type === 1) value = utf8(payload);
    else if (type === 21 || type === 0) value = payload.length === 1 ? (item.type === 'cpil' || item.type === 'pgap' ? (payload[0] ? 'Yes' : 'No') : String(payload[0])) : payload.length === 2 ? String(u16be(payload, 0)) : payload.length === 4 ? String(u32be(payload, 0)) : '';
    if (!label) label = item.type.replace(/^©/, '');
    value = clean(value);
    if (!value) continue;
    if (label === 'Lyrics' && value.length > 160) value = `${value.slice(0, 160)}…`;
    if (label === 'Encoder') { info.details.push(['Encoder', value]); continue; }
    info.tags.push({ label, value, from: 'MP4 tags' });
  }
}

// ---------- WebM ----------

function readWebm(b: Uint8Array, info: AudioInfo) {
  const head = latin1(b.subarray(0, Math.min(b.length, 65536)));
  info.container = head.includes('webm') ? 'WebM' : 'Matroska';
  const codec = head.match(/A_(OPUS|VORBIS|AAC|FLAC|MPEG\/L3|PCM\/INT\/LIT)/);
  info.codec = codec ? ({ OPUS: 'Opus', VORBIS: 'Vorbis', AAC: 'AAC', FLAC: 'FLAC (lossless)', 'MPEG/L3': 'MP3', 'PCM/INT/LIT': 'PCM' }[codec[1]] ?? codec[1]) : 'Unknown';
  info.notes.push('WebM files are read in less detail: the length and sample rate come from decoding the sound.');
}

// ---------- entry ----------

/** Reads what the file's bytes say about its sound and tags. Never throws; unknown files get a note. */
export function inspectAudio(bytes: Uint8Array): AudioInfo {
  const info: AudioInfo = { container: 'Unknown', codec: 'Unknown', details: [], tags: [], notes: [] };
  try {
    const b = bytes;
    const id3Size = readId3v2(b, 0, info.tags, info.details);
    const start = id3Size;
    const hasV1 = readId3v1(b, info.tags);
    const at = (s: string, p = start) => ascii(b, p, s.length) === s;
    if (at('RIFF', 0) || at('RF64', 0)) { if (ascii(b, 8, 4) === 'WAVE') readWav(b, info); else info.notes.push('This RIFF file is not a WAV file.'); }
    else if (at('FORM', 0) && /^AIF[FC]$/.test(ascii(b, 8, 4))) readAiff(b, info);
    else if (at('fLaC')) readFlac(b, start, info);
    else if (at('OggS')) readOgg(b, info);
    else if (ascii(b, 4, 4) === 'ftyp') readMp4(b, info);
    else if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) readWebm(b, info);
    else if (b[start] === 0xff && (b[start + 1] & 0xf6) === 0xf0) readAdts(b, start, info);
    else readMp3(b, start, info, hasV1);
  } catch {
    info.notes.push('Part of the header could not be read; the file may be damaged.');
  }
  info.tags = sortTags(info.tags);
  return info;
}
