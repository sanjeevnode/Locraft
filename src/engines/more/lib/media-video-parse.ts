// Small readers for video containers: MP4 and MOV boxes (ftyp, moov, mvhd, tkhd, mdhd, hdlr, stsd, stts, stsz)
// and the WebM / Matroska EBML header, Info and Tracks. They read only the parts they need, so a large file
// is never loaded whole. Also: a fix that writes the missing duration into a browser-recorded WebM file.

export type TrackKind = 'video' | 'audio' | 'subtitle' | 'other';
export interface TrackInfo {
  id: number;
  kind: TrackKind;
  /** Plain name: "H.264 (AVC)", "Opus". */
  codec: string;
  /** As stored: "avc1.64001F", "V_VP9". */
  codecId: string;
  width?: number; height?: number;
  fps?: number;
  sampleRate?: number; channels?: number; bitDepth?: number;
  language?: string; name?: string;
  duration?: number;
  bitrate?: number;
  frames?: number;
}
export interface ContainerInfo {
  /** "MP4", "QuickTime (MOV)", "WebM", "Matroska (MKV)". */
  container: string;
  brand?: string;
  duration?: number;
  created?: Date;
  rotation?: number;
  app?: string;
  title?: string;
  fragmented?: boolean;
  tracks: TrackInfo[];
}
export type Reader = (offset: number, length: number) => Promise<Uint8Array>;

export const readerFor = (bytes: Uint8Array): Reader => async (o, l) => bytes.subarray(o, Math.min(bytes.length, o + l));
export const fileReader = (file: Blob): Reader => async (o, l) => new Uint8Array(await file.slice(o, Math.min(file.size, o + l)).arrayBuffer());

const ascii = (b: Uint8Array, o: number, n: number) => { let s = ''; for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]); return s; };
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u64 = (b: Uint8Array, o: number) => u32(b, o) * 2 ** 32 + u32(b, o + 4);
const s32 = (b: Uint8Array, o: number) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

/** Which family a file's first bytes belong to. */
export function sniff(head: Uint8Array): 'mp4' | 'ebml' | null {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'ebml';
  if (head.length >= 8 && /^(ftyp|moov|mdat|free|wide|skip|pnot)$/.test(ascii(head, 4, 4))) return 'mp4';
  return null;
}

/** Reads a video file's container. Null when it is neither MP4/MOV nor WebM/Matroska, or is damaged. */
export async function parseContainer(read: Reader, size: number): Promise<ContainerInfo | null> {
  const head = await read(0, 16);
  const kind = sniff(head);
  try {
    if (kind === 'mp4') return await parseMp4(read, size);
    if (kind === 'ebml') return await parseEbml(read, size);
  } catch { return null; }
  return null;
}

// ---------------------------------------------------------------- MP4 / MOV

const VIDEO_CODECS: Record<string, string> = {
  avc1: 'H.264 (AVC)', avc3: 'H.264 (AVC)', hvc1: 'H.265 (HEVC)', hev1: 'H.265 (HEVC)', av01: 'AV1', vp09: 'VP9', vp08: 'VP8',
  mp4v: 'MPEG-4 Part 2', jpeg: 'Motion JPEG', mjpa: 'Motion JPEG', s263: 'H.263', dvh1: 'Dolby Vision (HEVC)', dvhe: 'Dolby Vision (HEVC)',
  apcn: 'Apple ProRes 422', apch: 'Apple ProRes 422 HQ', apcs: 'Apple ProRes 422 LT', apco: 'Apple ProRes 422 Proxy', ap4h: 'Apple ProRes 4444',
};
const AUDIO_CODECS: Record<string, string> = {
  mp4a: 'AAC', Opus: 'Opus', opus: 'Opus', 'ac-3': 'Dolby Digital (AC-3)', 'ec-3': 'Dolby Digital Plus (E-AC-3)', fLaC: 'FLAC', alac: 'Apple Lossless (ALAC)',
  '.mp3': 'MP3', lpcm: 'PCM', sowt: 'PCM', twos: 'PCM', in24: 'PCM', fl32: 'PCM', samr: 'AMR', ulaw: 'μ-law', alaw: 'A-law',
};

interface Box { type: string; start: number; size: number; header: number }
/** The boxes inside `b` from `from` to `to`. */
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  let o = from;
  while (o + 8 <= to) {
    let size = u32(b, o), header = 8;
    const type = ascii(b, o + 4, 4);
    if (size === 1) { size = u64(b, o + 8); header = 16; } else if (size === 0) size = to - o;
    if (size < header || o + size > to + 8) break;
    out.push({ type, start: o, size: Math.min(size, to - o), header });
    o += size;
  }
  return out;
}
const child = (b: Uint8Array, parent: Box, type: string) => boxes(b, parent.start + parent.header, parent.start + parent.size).find((x) => x.type === type);
const children = (b: Uint8Array, parent: Box, type: string) => boxes(b, parent.start + parent.header, parent.start + parent.size).filter((x) => x.type === type);
const path = (b: Uint8Array, parent: Box | undefined, ...types: string[]) => types.reduce<Box | undefined>((p, t) => (p ? child(b, p, t) : undefined), parent);

const MAC_EPOCH = 2082844800; // seconds from 1904-01-01 to 1970-01-01

async function parseMp4(read: Reader, size: number): Promise<ContainerInfo> {
  // Walk the top-level boxes by reading just their headers.
  let o = 0, moov: Uint8Array | null = null, ftyp: Uint8Array | null = null, fragmented = false, mdat = 0;
  for (let i = 0; i < 100_000 && o + 8 <= size; i++) {
    const h = await read(o, 16);
    if (h.length < 8) break;
    let len = u32(h, 0);
    const type = ascii(h, 4, 4);
    if (len === 1) len = u64(h, 8); else if (len === 0) len = size - o;
    if (len < 8) break;
    if (type === 'ftyp') ftyp = await read(o, Math.min(len, 4096));
    else if (type === 'moov') { if (len > 256 * 1024 * 1024) throw new Error('moov too large'); moov = await read(o, len); }
    else if (type === 'moof') fragmented = true;
    else if (type === 'mdat') mdat += len;
    o += len;
    if (moov && ftyp && mdat && o > size / 2 && fragmented) break;
  }
  let brand = '', container = 'MP4';
  if (ftyp) {
    brand = ascii(ftyp, 8, 4).trim();
    const compat: string[] = [];
    for (let p = 16; p + 4 <= ftyp.length; p += 4) compat.push(ascii(ftyp, p, 4));
    if (brand === 'qt') container = 'QuickTime (MOV)';
    else if (/^3g/.test(brand)) container = '3GP';
    else if (brand === 'M4V' || brand === 'M4VH') container = 'MP4 (M4V)';
    else if (/^(M4A|M4B)/.test(brand)) container = 'MP4 audio (M4A)';
    else if (brand === 'crx') container = 'Canon RAW video';
  } else container = 'QuickTime (MOV)';
  const info: ContainerInfo = { container, brand: brand || undefined, fragmented, tracks: [] };
  if (!moov) return info;
  const b = moov;
  const root: Box = { type: 'moov', start: 0, size: b.length, header: 8 };
  if (fragmented || child(b, root, 'mvex')) info.fragmented = true;

  const mvhd = child(b, root, 'mvhd');
  if (mvhd) {
    const p = mvhd.start + mvhd.header, v = b[p];
    const created = v === 1 ? u64(b, p + 4) : u32(b, p + 4);
    const scale = v === 1 ? u32(b, p + 20) : u32(b, p + 12);
    const dur = v === 1 ? u64(b, p + 24) : u32(b, p + 16);
    if (scale && dur && dur !== 0xffffffff) info.duration = dur / scale;
    if (created > MAC_EPOCH) info.created = new Date((created - MAC_EPOCH) * 1000);
  }
  const too = path(b, root, 'udta', 'meta');
  if (too) {
    // iTunes-style metadata: meta is a full box (4 bytes of version and flags) holding ilst.
    const ilst = boxes(b, too.start + too.header + 4, too.start + too.size).find((x) => x.type === 'ilst');
    if (ilst) {
      for (const item of boxes(b, ilst.start + 8, ilst.start + ilst.size)) {
        const data = child(b, item, 'data');
        if (!data) continue;
        const text = new TextDecoder().decode(b.subarray(data.start + 16, data.start + data.size)).trim();
        if (item.type === '©too' && text) info.app = text;
        if (item.type === '©nam' && text) info.title = text;
      }
    }
  }

  for (const trak of children(b, root, 'trak')) {
    const t: TrackInfo = { id: 0, kind: 'other', codec: 'Unknown', codecId: '' };
    const tkhd = child(b, trak, 'tkhd');
    if (tkhd) {
      const p = tkhd.start + tkhd.header, v = b[p];
      t.id = v === 1 ? u32(b, p + 20) : u32(b, p + 12);
      const m = p + (v === 1 ? 52 : 40);
      const a = s32(b, m) / 65536, bb = s32(b, m + 4) / 65536;
      const deg = Math.round((Math.atan2(bb, a) * 180) / Math.PI);
      const rot = ((deg % 360) + 360) % 360;
      const w = u32(b, m + 36) / 65536, h = u32(b, m + 40) / 65536;
      if (w && h) { t.width = Math.round(w); t.height = Math.round(h); }
      if (rot && info.rotation === undefined && w && h) info.rotation = rot;
    }
    const mdia = child(b, trak, 'mdia');
    const mdhd = mdia && child(b, mdia, 'mdhd');
    let scale = 0;
    if (mdhd) {
      const p = mdhd.start + mdhd.header, v = b[p];
      scale = v === 1 ? u32(b, p + 20) : u32(b, p + 12);
      const dur = v === 1 ? u64(b, p + 24) : u32(b, p + 16);
      if (scale && dur && dur !== 0xffffffff) t.duration = dur / scale;
      const lang = u16(b, p + (v === 1 ? 32 : 20));
      const code = String.fromCharCode(((lang >> 10) & 31) + 0x60, ((lang >> 5) & 31) + 0x60, (lang & 31) + 0x60);
      if (/^[a-z]{3}$/.test(code) && code !== 'und') t.language = code;
    }
    const hdlr = mdia && child(b, mdia, 'hdlr');
    if (hdlr) {
      const p = hdlr.start + hdlr.header;
      const h = ascii(b, p + 8, 4);
      t.kind = h === 'vide' ? 'video' : h === 'soun' ? 'audio' : h === 'sbtl' || h === 'text' || h === 'subt' || h === 'clcp' ? 'subtitle' : 'other';
      const name = new TextDecoder().decode(b.subarray(p + 24, hdlr.start + hdlr.size)).replace(/\0.*$/s, '').replace(/^[\x00-\x1f]+/, '').trim();
      if (name && !/handler$/i.test(name)) t.name = name;
    }
    const stbl = mdia && path(b, mdia, 'minf', 'stbl');
    const stsd = stbl && child(b, stbl, 'stsd');
    if (stsd) {
      const entry = boxes(b, stsd.start + stsd.header + 8, stsd.start + stsd.size)[0];
      if (entry) describeEntry(b, entry, t);
    }
    const stts = stbl && child(b, stbl, 'stts');
    if (stts && scale) {
      const p = stts.start + stts.header;
      const n = u32(b, p + 4);
      let frames = 0, ticks = 0;
      for (let i = 0; i < n && p + 8 + i * 8 + 8 <= stts.start + stts.size; i++) { const c = u32(b, p + 8 + i * 8); frames += c; ticks += c * u32(b, p + 12 + i * 8); }
      if (frames) {
        t.frames = frames;
        if (t.kind === 'video' && ticks) t.fps = (frames * scale) / ticks;
      }
    }
    const stsz = stbl && child(b, stbl, 'stsz');
    if (stsz && t.duration) {
      const p = stsz.start + stsz.header;
      const one = u32(b, p + 4), n = u32(b, p + 8);
      let bytes = one * n;
      if (!one) for (let i = 0; i < n && p + 12 + i * 4 + 4 <= stsz.start + stsz.size; i++) bytes += u32(b, p + 12 + i * 4);
      if (bytes) t.bitrate = (bytes * 8) / t.duration;
    }
    info.tracks.push(t);
  }
  return info;
}

/** The first sample description: codec, picture size or sound format. */
function describeEntry(b: Uint8Array, e: Box, t: TrackInfo) {
  const fourcc = ascii(b, e.start + 4, 4);
  const p = e.start + 8;
  t.codecId = fourcc;
  if (t.kind === 'video' || VIDEO_CODECS[fourcc]) {
    t.kind = 'video';
    t.codec = VIDEO_CODECS[fourcc] ?? fourcc.trim();
    const w = u16(b, p + 24), h = u16(b, p + 26);
    if (w && h && !t.width) { t.width = w; t.height = h; }
    const inner = boxes(b, p + 78, e.start + e.size);
    const avcC = inner.find((x) => x.type === 'avcC');
    if (avcC) { const q = avcC.start + 8; t.codecId = `${fourcc}.${hex2(b[q + 1])}${hex2(b[q + 2])}${hex2(b[q + 3])}`; t.codec = `H.264 (AVC), ${avcProfile(b[q + 1])} profile`; }
    const hvcC = inner.find((x) => x.type === 'hvcC');
    if (hvcC) { const prof = b[hvcC.start + 9] & 31; t.codec = `H.265 (HEVC)${prof === 2 ? ', Main 10 profile' : prof === 1 ? ', Main profile' : ''}`; }
    return;
  }
  if (t.kind === 'audio' || AUDIO_CODECS[fourcc]) {
    t.kind = 'audio';
    t.codec = AUDIO_CODECS[fourcc] ?? fourcc.trim();
    const version = u16(b, p + 8);
    t.channels = u16(b, p + 16);
    t.bitDepth = u16(b, p + 18);
    t.sampleRate = u32(b, p + 24) / 65536;
    const after = p + 28 + (version === 1 ? 16 : version === 2 ? 36 : 0);
    if (version === 2) { const dv = new DataView(b.buffer, b.byteOffset); t.sampleRate = dv.getFloat64(p + 32); t.channels = u32(b, p + 40); }
    const esds = boxes(b, after, e.start + e.size).find((x) => x.type === 'esds') ?? findBox(b, after, e.start + e.size, 'esds');
    if (esds && fourcc === 'mp4a') {
      const aac = readEsds(b, esds.start + 12, esds.start + esds.size);
      if (aac.oti === 0x69 || aac.oti === 0x6b) { t.codec = 'MP3'; t.codecId = 'mp4a.6B'; }
      else if (aac.oti === 0x40) { t.codecId = `mp4a.40.${aac.aot}`; t.codec = aac.aot === 5 ? 'AAC (HE-AAC)' : aac.aot === 29 ? 'AAC (HE-AAC v2)' : aac.aot === 2 ? 'AAC (LC)' : 'AAC'; }
    }
    if (t.sampleRate === 0) delete t.sampleRate;
    if (t.kind === 'audio' && (t.bitDepth === 16 && !/PCM/.test(t.codec))) delete t.bitDepth;
    return;
  }
  if (fourcc === 'tx3g' || fourcc === 'wvtt' || fourcc === 'c608' || fourcc === 'stpp') { t.kind = 'subtitle'; t.codec = fourcc === 'wvtt' ? 'WebVTT' : fourcc === 'c608' ? 'CEA-608 captions' : fourcc === 'stpp' ? 'TTML' : 'Timed text'; return; }
  if (fourcc === 'tmcd') { t.codec = 'Timecode'; return; }
  t.codec = fourcc.trim() || 'Unknown';
}

/** Some MOV files wrap esds in a 'wave' box. */
function findBox(b: Uint8Array, from: number, to: number, type: string): Box | undefined {
  for (const x of boxes(b, from, to)) {
    if (x.type === type) return x;
    if (x.type === 'wave') { const y = findBox(b, x.start + 8, x.start + x.size, type); if (y) return y; }
  }
  return undefined;
}

function avcProfile(p: number): string {
  return ({ 66: 'Baseline', 77: 'Main', 88: 'Extended', 100: 'High', 110: 'High 10', 122: 'High 4:2:2', 244: 'High 4:4:4' } as Record<number, string>)[p] ?? `${p}`;
}

/** The MPEG-4 descriptors in an esds box: object type (0x40 is AAC) and the AAC audio object type. */
function readEsds(b: Uint8Array, from: number, to: number): { oti: number; aot: number } {
  let o = from, oti = 0, aot = 0;
  const len = () => { let n = 0; for (let i = 0; i < 4 && o < to; i++) { const c = b[o++]; n = (n << 7) | (c & 0x7f); if (!(c & 0x80)) break; } return n; };
  while (o < to) {
    const tag = b[o++];
    const n = len();
    if (tag === 0x03) { const flags = b[o + 2]; o += 3; if (flags & 0x80) o += 2; if (flags & 0x40) o += 1 + b[o]; if (flags & 0x20) o += 2; continue; }
    if (tag === 0x04) { oti = b[o]; o += 13; continue; }
    if (tag === 0x05) { aot = b[o] >> 3; if (aot === 31) aot = 32 + (((b[o] & 7) << 3) | (b[o + 1] >> 5)); break; }
    o += n;
  }
  return { oti, aot };
}

// ---------------------------------------------------------------- WebM / Matroska (EBML)

const ID = {
  EBML: 0x1a45dfa3, DocType: 0x4282, Segment: 0x18538067, SeekHead: 0x114d9b74, Seek: 0x4dbb, SeekPosition: 0x53ac,
  Info: 0x1549a966, TimecodeScale: 0x2ad7b1, Duration: 0x4489, DateUTC: 0x4461, Title: 0x7ba9, MuxingApp: 0x4d80, WritingApp: 0x5741,
  Tracks: 0x1654ae6b, TrackEntry: 0xae, TrackNumber: 0xd7, TrackType: 0x83, CodecID: 0x86, Name: 0x536e, Language: 0x22b59c, LanguageBCP47: 0x22b59d,
  DefaultDuration: 0x23e383, Video: 0xe0, PixelWidth: 0xb0, PixelHeight: 0xba, Audio: 0xe1, SamplingFrequency: 0xb5, Channels: 0x9f, BitDepth: 0x6264,
  Cluster: 0x1f43b675, Timecode: 0xe7, SimpleBlock: 0xa3, BlockGroup: 0xa0, Block: 0xa1, Cues: 0x1c53bb6b, Tags: 0x1254c367, Chapters: 0x1043a770,
  Attachments: 0x1941a469, Void: 0xec,
} as const;
const LEVEL1 = new Set<number>([ID.SeekHead, ID.Info, ID.Tracks, ID.Cluster, ID.Cues, ID.Tags, ID.Chapters, ID.Attachments]);
const UNKNOWN = -1;

/** An EBML element ID (marker bits kept) and its length in bytes. */
export function readId(b: Uint8Array, o: number): [id: number, len: number] {
  const first = b[o];
  if (first === undefined) return [0, 0];
  const len = first & 0x80 ? 1 : first & 0x40 ? 2 : first & 0x20 ? 3 : first & 0x10 ? 4 : 0;
  if (!len || o + len > b.length) return [0, 0];
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[o + i];
  return [id, len];
}
/** An EBML size: value (UNKNOWN for "all ones") and its length in bytes. */
export function readSize(b: Uint8Array, o: number): [size: number, len: number] {
  const first = b[o];
  if (first === undefined) return [0, 0];
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || o + len > b.length) return [0, 0];
  let v = first & (0xff >> len), ones = v === (0xff >> len);
  for (let i = 1; i < len; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 0xff) ones = false; }
  return [ones ? UNKNOWN : v, len];
}
/** Encodes a size in exactly `len` bytes (or the fewest needed). */
export function writeSize(v: number, len = 0): Uint8Array {
  let n = 1;
  while (n < 8 && v >= 2 ** (7 * n) - 1) n++;
  if (len && len >= n) n = len;
  const out = new Uint8Array(n);
  let x = v;
  for (let i = n - 1; i >= 0; i--) { out[i] = x % 256; x = Math.floor(x / 256); }
  out[0] |= 0x80 >> (n - 1);
  return out;
}

interface El { id: number; start: number; data: number; size: number; end: number }
/** The elements between `from` and `to`. An element of unknown size runs until the next level-1 element. */
function elements(b: Uint8Array, from: number, to: number): El[] {
  const out: El[] = [];
  let o = from;
  while (o < to) {
    const [id, il] = readId(b, o);
    if (!il) break;
    const [size, sl] = readSize(b, o + il);
    if (!sl) break;
    const data = o + il + sl;
    let end = size === UNKNOWN ? to : data + size;
    if (size === UNKNOWN && id !== ID.Segment) {
      // Find where this element stops: the next level-1 element ID.
      let p = data;
      while (p < to) {
        const [cid, cl] = readId(b, p);
        if (!cl || LEVEL1.has(cid)) break;
        const [cs, csl] = readSize(b, p + cl);
        if (!csl || cs === UNKNOWN) break;
        p += cl + csl + cs;
      }
      end = Math.min(p, to);
    }
    out.push({ id, start: o, data, size: size === UNKNOWN ? UNKNOWN : size, end: Math.min(end, to) });
    if (end > to) break;
    o = end;
  }
  return out;
}
const uint = (b: Uint8Array, e: El) => { let v = 0; for (let i = e.data; i < e.end; i++) v = v * 256 + b[i]; return v; };
const float = (b: Uint8Array, e: El) => { const dv = new DataView(b.buffer, b.byteOffset); const n = e.end - e.data; return n === 4 ? dv.getFloat32(e.data) : n === 8 ? dv.getFloat64(e.data) : NaN; };
const text = (b: Uint8Array, e: El) => new TextDecoder().decode(b.subarray(e.data, e.end)).replace(/\0+$/, '');
const int64 = (b: Uint8Array, e: El) => { const dv = new DataView(b.buffer, b.byteOffset); return e.end - e.data === 8 ? Number(dv.getBigInt64(e.data)) : uint(b, e); };

const MKV_CODECS: Record<string, string> = {
  V_VP8: 'VP8', V_VP9: 'VP9', V_AV1: 'AV1', 'V_MPEG4/ISO/AVC': 'H.264 (AVC)', 'V_MPEGH/ISO/HEVC': 'H.265 (HEVC)', V_THEORA: 'Theora', 'V_MPEG4/ISO/ASP': 'MPEG-4 Part 2',
  'V_MPEG2': 'MPEG-2', V_MJPEG: 'Motion JPEG', 'V_MS/VFW/FOURCC': 'Video for Windows',
  A_OPUS: 'Opus', A_VORBIS: 'Vorbis', A_AAC: 'AAC', 'A_MPEG/L3': 'MP3', 'A_MPEG/L2': 'MP2', A_FLAC: 'FLAC', A_AC3: 'Dolby Digital (AC-3)', A_EAC3: 'Dolby Digital Plus (E-AC-3)',
  'A_PCM/INT/LIT': 'PCM', 'A_PCM/FLOAT/IEEE': 'PCM (float)', A_DTS: 'DTS', A_TRUEHD: 'Dolby TrueHD',
  'S_TEXT/UTF8': 'SubRip text', 'S_TEXT/WEBVTT': 'WebVTT', 'S_TEXT/ASS': 'ASS', 'S_TEXT/SSA': 'SSA', S_HDMV_PGS: 'PGS images', S_VOBSUB: 'VobSub images',
};

async function parseEbml(read: Reader, size: number): Promise<ContainerInfo> {
  // Headers come first in these files; 8 MB is plenty and keeps huge files from being read whole.
  const b = await read(0, Math.min(size, 8 * 1024 * 1024));
  const top = elements(b, 0, b.length);
  const header = top.find((e) => e.id === ID.EBML);
  let doc = 'matroska';
  if (header) for (const e of elements(b, header.data, header.end)) if (e.id === ID.DocType) doc = text(b, e);
  const info: ContainerInfo = { container: doc === 'webm' ? 'WebM' : 'Matroska (MKV)', tracks: [] };
  const seg = top.find((e) => e.id === ID.Segment);
  if (!seg) return info;
  let scale = 1_000_000;
  for (const e of elements(b, seg.data, seg.end)) {
    if (e.id === ID.Info) {
      let dur = NaN;
      for (const c of elements(b, e.data, e.end)) {
        if (c.id === ID.TimecodeScale) scale = uint(b, c) || scale;
        else if (c.id === ID.Duration) dur = float(b, c);
        else if (c.id === ID.DateUTC) { const ns = int64(b, c); info.created = new Date(Date.UTC(2001, 0, 1) + ns / 1e6); }
        else if (c.id === ID.Title) info.title = text(b, c) || undefined;
        else if (c.id === ID.WritingApp) info.app = text(b, c) || undefined;
        else if (c.id === ID.MuxingApp && !info.app) info.app = text(b, c) || undefined;
      }
      if (Number.isFinite(dur) && dur > 0) info.duration = (dur * scale) / 1e9;
    } else if (e.id === ID.Tracks) {
      for (const te of elements(b, e.data, e.end)) {
        if (te.id !== ID.TrackEntry) continue;
        const t: TrackInfo = { id: 0, kind: 'other', codec: 'Unknown', codecId: '' };
        for (const c of elements(b, te.data, te.end)) {
          if (c.id === ID.TrackNumber) t.id = uint(b, c);
          else if (c.id === ID.TrackType) { const k = uint(b, c); t.kind = k === 1 ? 'video' : k === 2 ? 'audio' : k === 17 ? 'subtitle' : 'other'; }
          else if (c.id === ID.CodecID) { t.codecId = text(b, c); t.codec = MKV_CODECS[t.codecId] ?? t.codecId; }
          else if (c.id === ID.Name) t.name = text(b, c) || undefined;
          else if (c.id === ID.Language || c.id === ID.LanguageBCP47) { const l = text(b, c); if (l && l !== 'und') t.language = l; }
          else if (c.id === ID.DefaultDuration) { const ns = uint(b, c); if (ns) t.fps = 1e9 / ns; }
          else if (c.id === ID.Video) for (const v of elements(b, c.data, c.end)) { if (v.id === ID.PixelWidth) t.width = uint(b, v); if (v.id === ID.PixelHeight) t.height = uint(b, v); }
          else if (c.id === ID.Audio) for (const a of elements(b, c.data, c.end)) { if (a.id === ID.SamplingFrequency) t.sampleRate = float(b, a); if (a.id === ID.Channels) t.channels = uint(b, a); if (a.id === ID.BitDepth) t.bitDepth = uint(b, a); }
        }
        if (t.kind !== 'video') delete t.fps;
        info.tracks.push(t);
      }
    } else if (e.id === ID.Cluster) break;
  }
  return info;
}

/**
 * Browsers record WebM as a live stream: the file has no duration, so players show no length and cannot seek
 * well. This writes the duration into the Info element. It is worked out from the last block's time, plus one
 * frame; `fallbackMs` is used if the clusters cannot be read. Returns the bytes unchanged if anything looks odd.
 */
export function fixWebmDuration(bytes: Uint8Array, fallbackMs = 0): Uint8Array {
  try {
    const top = elements(bytes, 0, bytes.length);
    const seg = top.find((e) => e.id === ID.Segment);
    if (!seg) return bytes;
    const kids = elements(bytes, seg.data, seg.end);
    const info = kids.find((e) => e.id === ID.Info);
    if (!info || info.size === UNKNOWN) return bytes;
    if (kids.some((e) => e.id === ID.Cues)) return bytes;
    let scale = 1_000_000;
    for (const c of elements(bytes, info.data, info.end)) {
      if (c.id === ID.Duration && float(bytes, c) > 0) return bytes;
      if (c.id === ID.TimecodeScale) scale = uint(bytes, c) || scale;
    }
    // The picture's track number, so one frame's length can be added after the last block.
    let videoTrack = 0;
    const tracks = kids.find((e) => e.id === ID.Tracks);
    if (tracks) for (const te of elements(bytes, tracks.data, tracks.end)) {
      if (te.id !== ID.TrackEntry) continue;
      const f = elements(bytes, te.data, te.end);
      const num = f.find((x) => x.id === ID.TrackNumber), type = f.find((x) => x.id === ID.TrackType);
      if (num && type && uint(bytes, type) === 1 && !videoTrack) videoTrack = uint(bytes, num);
    }
    const ms = lastTimeMs(bytes, kids, scale, videoTrack) || fallbackMs;
    if (!(ms > 0)) return bytes;
    // The Duration element: ID 0x4489, size 8, a big-endian float64 in TimecodeScale units.
    const dur = new Uint8Array(11);
    dur.set([0x44, 0x89, 0x88]);
    new DataView(dur.buffer).setFloat64(3, (ms * 1e6) / scale);
    const body = new Uint8Array(info.end - info.data + dur.length);
    body.set(bytes.subarray(info.data, info.end));
    body.set(dur, info.end - info.data);
    const [, idLen] = readId(bytes, info.start);
    const sizeBytes = writeSize(body.length, info.data - info.start - idLen);
    const head = bytes.subarray(info.start, info.start + idLen);
    const newInfo = new Uint8Array(head.length + sizeBytes.length + body.length);
    newInfo.set(head); newInfo.set(sizeBytes, head.length); newInfo.set(body, head.length + sizeBytes.length);
    const delta = newInfo.length - (info.end - info.start);
    const out = new Uint8Array(bytes.length + delta);
    out.set(bytes.subarray(0, info.start));
    out.set(newInfo, info.start);
    out.set(bytes.subarray(info.end), info.start + newInfo.length);
    // A known segment size grows by the same amount, written in the same number of bytes.
    if (seg.size !== UNKNOWN) {
      const [, il] = readId(out, seg.start);
      const [, sl] = readSize(out, seg.start + il);
      const n = seg.size + delta;
      if (n >= 2 ** (7 * sl) - 1) return bytes;
      out.set(writeSize(n, sl), seg.start + il);
    }
    // Seek entries that point past Info move by the same amount.
    const seekHead = kids.find((e) => e.id === ID.SeekHead);
    if (seekHead && seekHead.start < info.start) {
      const rel = info.start - seg.data;
      for (const s of elements(bytes, seekHead.data, seekHead.end)) {
        if (s.id !== ID.Seek) continue;
        for (const p of elements(bytes, s.data, s.end)) {
          if (p.id !== ID.SeekPosition) continue;
          const v = uint(bytes, p);
          if (v <= rel) continue;
          const n = v + delta, len = p.end - p.data;
          if (n >= 2 ** (8 * len)) return bytes;
          let x = n;
          for (let i = len - 1; i >= 0; i--) { out[p.data + i] = x % 256; x = Math.floor(x / 256); }
        }
      }
    }
    return out;
  } catch { return bytes; }
}

/** The time of the last block in milliseconds, plus the usual gap between video frames. */
function lastTimeMs(b: Uint8Array, kids: El[], scale: number, videoTrack: number): number {
  let last = 0;
  const times = new Map<number, number[]>();
  for (const cl of kids) {
    if (cl.id !== ID.Cluster) continue;
    let base = 0;
    for (const c of elements(b, cl.data, cl.end)) {
      if (c.id === ID.Timecode) base = uint(b, c);
      let blk: El | undefined = c.id === ID.SimpleBlock ? c : undefined;
      if (c.id === ID.BlockGroup) blk = elements(b, c.data, c.end).find((x) => x.id === ID.Block);
      if (!blk) continue;
      const [track, tl] = readSize(b, blk.data);
      const rel = (b[blk.data + tl] << 8 | b[blk.data + tl + 1]) << 16 >> 16;
      const t = base + rel;
      if (t > last) last = t;
      const list = times.get(track) ?? [];
      if (list.length < 4000) list.push(t);
      times.set(track, list);
    }
  }
  if (!last) return 0;
  // One frame's length, from the track with the most blocks (the picture, in a video).
  let gap = 0;
  const busiest = times.get(videoTrack) ?? [...times.values()].sort((x, y) => y.length - x.length)[0];
  if (busiest && busiest.length > 2) {
    const d = busiest.slice(1).map((t, i) => t - busiest[i]).filter((x) => x > 0).sort((x, y) => x - y);
    gap = d[Math.floor(d.length / 2)] ?? 0;
  }
  return ((last + gap) * scale) / 1e6;
}
