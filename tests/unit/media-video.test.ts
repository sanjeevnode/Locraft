// Batch media-video: size and crop maths, bitrates, times, the WAV writer, the MP4 and WebM readers,
// the WebM duration fix and the metadata rows. Container files are built byte by byte here.
import { describe, expect, it } from 'vitest';
import {
  aboutText, bitrateForSize, bitrateText, capSize, clockText, codecLabel, dragEdge, downmix, encodeWav, estimateBytes, even, fitBox, formatChoices,
  keepBitrate, leftText, outName, parseClock, qualityBitrate, ratioBox, targetSize, turned,
} from '@/engines/more/lib/media-video';
import { fixWebmDuration, parseContainer, readSize, readerFor, sniff, writeSize } from '@/engines/more/lib/media-video-parse';
import { aspectText, fpsText, metadataRows } from '@/engines/more/lib/media-video-meta';
import { FILE_ENGINES } from '@/engines/more/media-video';

// ---------- builders ----------
const cat = (...parts: Uint8Array[]) => { const n = parts.reduce((s, p) => s + p.length, 0); const o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
const be = (n: number, bytes: number) => { const o = new Uint8Array(bytes); let x = n; for (let i = bytes - 1; i >= 0; i--) { o[i] = x % 256; x = Math.floor(x / 256); } return o; };
const str = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const zeros = (n: number) => new Uint8Array(n);
const box = (type: string, ...parts: Uint8Array[]) => { const body = cat(...parts); return cat(be(body.length + 8, 4), str(type), body); };
const full = (type: string, version: number, ...parts: Uint8Array[]) => box(type, new Uint8Array([version, 0, 0, 0]), ...parts);
const fixed = (n: number) => be(Math.round(n * 65536) >>> 0, 4);
/** A tkhd matrix for a turn: [a b u; c d v; x y w]. */
const matrix = (deg: number) => {
  const r = (deg * Math.PI) / 180, a = Math.round(Math.cos(r)), b = Math.round(Math.sin(r));
  return cat(fixed(a), fixed(b), zeros(4), fixed(-b), fixed(a), zeros(4), zeros(8), be(0x40000000, 4));
};

function mp4(): Uint8Array {
  const created = 2082844800 + 1_700_000_000;
  const mvhd = full('mvhd', 0, be(created, 4), be(created, 4), be(1000, 4), be(10_000, 4), zeros(80));
  const avc = box('avc1', zeros(6), be(1, 2), zeros(16), be(1920, 2), be(1080, 2), zeros(50), box('avcC', new Uint8Array([1, 100, 0, 40, 0xff])));
  const vtrak = box('trak',
    full('tkhd', 0, zeros(8), be(1, 4), zeros(4), be(10_000, 4), zeros(16), matrix(90), fixed(1920), fixed(1080)),
    box('mdia',
      full('mdhd', 0, zeros(8), be(30_000, 4), be(300_300, 4), be(((5 << 10) | (14 << 5) | 7), 2), zeros(2)), // "eng"
      full('hdlr', 0, zeros(4), str('vide'), zeros(12), str('VideoHandler\0')),
      box('minf', box('stbl',
        full('stsd', 0, be(1, 4), avc),
        full('stts', 0, be(1, 4), be(300, 4), be(1001, 4)),
        full('stsz', 0, be(5000, 4), be(300, 4)),
      ))));
  const esds = full('esds', 0, new Uint8Array([0x03, 0x19, 0, 1, 0, 0x04, 0x11, 0x40, 0x15, 0, 0, 0, 0, 1, 0xf4, 0, 0, 1, 0xf4, 0, 0x05, 0x02, 0x11, 0x90, 0x06, 0x01, 0x02]));
  const mp4a = box('mp4a', zeros(6), be(1, 2), zeros(8), be(2, 2), be(16, 2), zeros(4), fixed(48000), esds);
  const atrak = box('trak',
    full('tkhd', 0, zeros(8), be(2, 4), zeros(4), be(10_000, 4), zeros(16), matrix(0), zeros(8)),
    box('mdia',
      full('mdhd', 0, zeros(8), be(48_000, 4), be(480_000, 4), be(0x55c4, 2), zeros(2)), // "und"
      full('hdlr', 0, zeros(4), str('soun'), zeros(12), str('Stereo mix\0')),
      box('minf', box('stbl', full('stsd', 0, be(1, 4), mp4a), full('stts', 0, be(1, 4), be(469, 4), be(1024, 4)), full('stsz', 0, be(400, 4), be(469, 4))))));
  return cat(box('ftyp', str('isom'), be(512, 4), str('isomiso2avc1mp41')), box('moov', mvhd, vtrak, atrak), box('mdat', zeros(64)));
}

// EBML: IDs are written with their marker bits; sizes use writeSize.
const el = (id: number, ...parts: Uint8Array[]) => { const body = cat(...parts); const idb = be(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1); return cat(idb, writeSize(body.length), body); };
const unknownEl = (id: number, ...parts: Uint8Array[]) => cat(be(id, 4), new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), ...parts);
const uintEl = (id: number, n: number, bytes = 4) => el(id, be(n, bytes));
const f64 = (n: number) => { const o = new Uint8Array(8); new DataView(o.buffer).setFloat64(0, n); return o; };
const block = (track: number, rel: number) => el(0xa3, new Uint8Array([0x80 | track, (rel >> 8) & 0xff, rel & 0xff, 0x80]), zeros(12));

function webm(withDuration = false): Uint8Array {
  const header = el(0x1a45dfa3, el(0x4286, be(1, 1)), el(0x4282, str('webm')));
  const info = el(0x1549a966, uintEl(0x2ad7b1, 1_000_000, 3), el(0x4d80, str('Chrome')), el(0x5741, str('Chrome')), ...(withDuration ? [el(0x4489, f64(5000))] : []));
  const tracks = el(0x1654ae6b,
    el(0xae, uintEl(0xd7, 1, 1), uintEl(0x83, 1, 1), el(0x86, str('V_VP9')), el(0xe0, uintEl(0xb0, 640, 2), uintEl(0xba, 360, 2))),
    el(0xae, uintEl(0xd7, 2, 1), uintEl(0x83, 2, 1), el(0x86, str('A_OPUS')), el(0x22b59c, str('fra')), el(0xe1, el(0xb5, f64(48000)), uintEl(0x9f, 2, 1))));
  const clusters: Uint8Array[] = [];
  for (let c = 0; c < 2; c++) {
    const blocks: Uint8Array[] = [];
    for (let i = 0; i < 30; i++) blocks.push(block(1, i * 33));
    for (let i = 0; i < 50; i++) blocks.push(block(2, i * 20));
    clusters.push(unknownEl(0x1f43b675, uintEl(0xe7, c * 1000, 2), ...blocks));
  }
  return cat(header, unknownEl(0x18538067, info, tracks, ...clusters));
}

// ---------- tests ----------
describe('sizes and crops', () => {
  it('keeps sizes even and within 4K', () => {
    expect(even(721)).toBe(722);
    expect(even(0)).toBe(2);
    expect(capSize({ w: 8000, h: 4000 })).toEqual({ w: 3840, h: 1920 });
    expect(capSize({ w: 1281, h: 721 })).toEqual({ w: 1282, h: 722 });
    expect(turned({ w: 1920, h: 1080 }, 90)).toEqual({ w: 1080, h: 1920 });
    expect(turned({ w: 1920, h: 1080 }, 180)).toEqual({ w: 1920, h: 1080 });
  });
  it('sizes presets by the shorter side and keeps the ratio', () => {
    expect(targetSize({ w: 1920, h: 1080 }, { kind: 'short', px: 720 })).toEqual({ w: 1280, h: 720 });
    expect(targetSize({ w: 1080, h: 1920 }, { kind: 'short', px: 720 })).toEqual({ w: 720, h: 1280 });
    expect(targetSize({ w: 1920, h: 1080 }, { kind: 'width', px: 1000 })).toEqual({ w: 1000, h: 562 });
    expect(targetSize({ w: 1920, h: 1080 }, { kind: 'height', px: 480 })).toEqual({ w: 854, h: 480 });
    expect(targetSize({ w: 1920, h: 1080 }, { kind: 'short', px: 2160 })).toEqual({ w: 3840, h: 2160 });
    expect(targetSize({ w: 0, h: 0 }, { kind: 'keep' })).toEqual({ w: 2, h: 2 });
  });
  it('centres the largest box of a ratio', () => {
    expect(ratioBox({ w: 1920, h: 1080 }, 1)).toEqual({ x: 420, y: 0, w: 1080, h: 1080 });
    expect(ratioBox({ w: 1920, h: 1080 }, 9 / 16)).toEqual({ x: 656, y: 0, w: 607, h: 1080 });
    expect(ratioBox({ w: 1080, h: 1920 }, 16 / 9)).toEqual({ x: 0, y: 656, w: 1080, h: 607 });
    expect(ratioBox({ w: 640, h: 480 }, null)).toEqual({ x: 0, y: 0, w: 640, h: 480 });
  });
  it('keeps a dragged box inside the frame and on its ratio', () => {
    const src = { w: 1000, h: 500 };
    expect(fitBox({ x: 900, y: -20, w: 300, h: 100 }, src)).toEqual({ x: 700, y: 0, w: 300, h: 100 });
    const free = dragEdge({ x: 100, y: 100, w: 200, h: 200 }, 'se', 50, 20, src, null);
    expect(free).toEqual({ x: 100, y: 100, w: 250, h: 220 });
    const square = dragEdge({ x: 100, y: 100, w: 200, h: 200 }, 'se', 100, 10, src, 1);
    expect(square.w).toBe(square.h);
    expect(square.y + square.h).toBeLessThanOrEqual(500);
    const west = dragEdge({ x: 100, y: 100, w: 200, h: 100 }, 'w', -500, 0, src, null);
    expect(west).toEqual({ x: 0, y: 100, w: 300, h: 100 });
  });
});

describe('bitrates', () => {
  it('works out quality steps and target sizes', () => {
    expect(qualityBitrate({ w: 1280, h: 720 }, 30, 'high')).toBe(2_764_800);
    expect(qualityBitrate({ w: 16, h: 16 }, 30, 'smallest')).toBe(150_000);
    expect(bitrateForSize(10e6, 100, 128_000)).toBe(656_000);
    expect(bitrateForSize(10e6, 0, 0)).toBe(150_000);
    expect(estimateBytes(1_000_000, 0, 8)).toBe(1_020_000);
    expect(keepBitrate({ w: 1920, h: 1080 }, { w: 1920, h: 1080 }, 30, null)).toBe(6_220_800);
    // A 4 Mbit/s source halved in pixels: about 2.2 Mbit/s, inside the 720p range.
    expect(keepBitrate({ w: 1920, h: 1080 }, { w: 1280, h: 720 }, 30, 4_000_000)).toBeCloseTo(4_000_000 * (1280 * 720) / (1920 * 1080) * 1.1, -2);
    expect(bitrateText(2_500_000)).toBe('2.5 Mbit/s');
    expect(bitrateText(800_000)).toBe('800 kbit/s');
    expect(bitrateText(NaN)).toBe('Unknown');
  });
});

describe('times and names', () => {
  it('writes and reads clock times', () => {
    expect(clockText(65.34, true)).toBe('1:05.3');
    expect(clockText(3723)).toBe('1:02:03');
    expect(clockText(-4)).toBe('0:00');
    expect(clockText(59.96, true)).toBe('1:00.0');
    expect(parseClock('1:05.3')).toBeCloseTo(65.3);
    expect(parseClock('65,5')).toBe(65.5);
    expect(parseClock('01:02:03.5')).toBe(3723.5);
    expect(parseClock('1:75')).toBeNaN();
    expect(parseClock('abc')).toBeNaN();
    expect(parseClock('')).toBeNaN();
  });
  it('says how long things take', () => {
    expect(aboutText(120)).toBe('about 2 minutes');
    expect(aboutText(40)).toBe('about 40 seconds');
    expect(aboutText(0)).toBe('a moment');
    expect(aboutText(5400)).toBe('about 1.5 hours');
    expect(leftText(65)).toBe('1 min 05 s left');
    expect(leftText(9.2)).toBe('10 s left');
  });
  it('names files and formats', () => {
    expect(outName('holiday.mov', 'trimmed', 'webm')).toBe('holiday-trimmed.webm');
    expect(outName('a.b.mp4', '', 'mp4')).toBe('a.b.mp4');
    expect(codecLabel('video/webm;codecs=vp9,opus')).toBe('WebM (VP9)');
    expect(codecLabel('video/mp4;codecs=avc1.42E01E')).toBe('MP4 (H.264)');
    const webmOnly = formatChoices((m) => m.startsWith('video/webm;codecs=vp8'), true);
    expect(webmOnly.map((f) => [f.id, f.mime])).toEqual([['webm', 'video/webm;codecs=vp8,opus']]);
    expect(formatChoices(() => true, false).map((f) => f.id)).toEqual(['mp4', 'webm']);
    expect(formatChoices(() => { throw new Error('no'); }, true)).toEqual([]);
  });
});

describe('WAV writer', () => {
  it('writes a standard 16-bit PCM file', () => {
    const n = 8000, left = new Float32Array(n), right = new Float32Array(n);
    for (let i = 0; i < n; i++) { left[i] = Math.sin((2 * Math.PI * 440 * i) / 8000); right[i] = -left[i]; }
    left[0] = 1.5; right[0] = -2;
    const wav = encodeWav([left, right], 8000);
    const v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
    expect(v.getUint32(4, true)).toBe(wav.length - 8);
    expect(String.fromCharCode(...wav.subarray(8, 16))).toBe('WAVEfmt ');
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(8000);
    expect(v.getUint32(28, true)).toBe(32000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(n * 4);
    expect(wav.length).toBe(44 + n * 4);
    // Clipped, then the next frame decodes back within one step.
    expect(v.getInt16(44, true)).toBe(32767);
    expect(v.getInt16(46, true)).toBe(-32768);
    expect(v.getInt16(48, true) / 32767).toBeCloseTo(left[1], 3);
    expect(v.getInt16(50, true) / 32768).toBeCloseTo(right[1], 3);
  });
  it('handles empty sound and mono', () => {
    expect(encodeWav([], 44100).length).toBe(44);
    expect(Array.from(downmix([new Float32Array([1, 0]), new Float32Array([0, 0])]))).toEqual([0.5, 0]);
  });
});

describe('container readers', () => {
  it('reads MP4 boxes: brand, duration, rotation, codecs, frame rate and tracks', async () => {
    const bytes = mp4();
    expect(sniff(bytes)).toBe('mp4');
    const info = (await parseContainer(readerFor(bytes), bytes.length))!;
    expect(info.container).toBe('MP4');
    expect(info.brand).toBe('isom');
    expect(info.duration).toBe(10);
    expect(info.rotation).toBe(90);
    expect(info.created?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
    const [v, a] = info.tracks;
    expect(v).toMatchObject({ id: 1, kind: 'video', codecId: 'avc1.640028', codec: 'H.264 (AVC), High profile', width: 1920, height: 1080, language: 'eng', frames: 300 });
    expect(v.fps).toBeCloseTo(29.97, 2);
    expect(v.bitrate).toBeCloseTo((5000 * 300 * 8) / 10.01, 0);
    expect(a).toMatchObject({ id: 2, kind: 'audio', codecId: 'mp4a.40.2', codec: 'AAC (LC)', sampleRate: 48000, channels: 2, name: 'Stereo mix' });
    expect(a.language).toBeUndefined();
  });
  it('reads the WebM header, info and tracks', async () => {
    const bytes = webm(true);
    expect(sniff(bytes)).toBe('ebml');
    const info = (await parseContainer(readerFor(bytes), bytes.length))!;
    expect(info.container).toBe('WebM');
    expect(info.duration).toBe(5);
    expect(info.app).toBe('Chrome');
    expect(info.tracks).toEqual([
      { id: 1, kind: 'video', codec: 'VP9', codecId: 'V_VP9', width: 640, height: 360 },
      { id: 2, kind: 'audio', codec: 'Opus', codecId: 'A_OPUS', language: 'fra', sampleRate: 48000, channels: 2 },
    ]);
  });
  it('gives up quietly on files that are not videos', async () => {
    expect(await parseContainer(readerFor(str('hello world, not a video')), 24)).toBeNull();
    expect(await parseContainer(readerFor(new Uint8Array(0)), 0)).toBeNull();
    // A cut-off MP4 still gives what it has.
    const cut = mp4().subarray(0, 40);
    expect((await parseContainer(readerFor(cut), cut.length))?.tracks).toEqual([]);
  });
  it('reads and writes EBML sizes', () => {
    expect(Array.from(writeSize(5))).toEqual([0x85]);
    expect(Array.from(writeSize(500))).toEqual([0x41, 0xf4]);
    expect(Array.from(writeSize(5, 4))).toEqual([0x10, 0, 0, 5]);
    expect(readSize(writeSize(123456), 0)).toEqual([123456, 3]);
    expect(readSize(new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), 0)).toEqual([-1, 8]);
  });
});

describe('WebM duration fix', () => {
  it('writes the length of a recording that has none', async () => {
    const bytes = webm(false);
    expect((await parseContainer(readerFor(bytes), bytes.length))!.duration).toBeUndefined();
    const fixedBytes = fixWebmDuration(bytes);
    expect(fixedBytes.length).toBe(bytes.length + 11);
    const info = (await parseContainer(readerFor(fixedBytes), fixedBytes.length))!;
    // The last block is at 1000 + 49 × 20 = 1980 ms; one video frame (33 ms) is added.
    expect(info.duration).toBeCloseTo(2.013, 3);
    expect(info.tracks).toHaveLength(2);
  });
  it('leaves files alone when they already have a length or are not WebM', () => {
    const has = webm(true);
    expect(fixWebmDuration(has)).toBe(has);
    const junk = str('not webm at all');
    expect(fixWebmDuration(junk)).toBe(junk);
  });
  it('uses the given length when there are no blocks', async () => {
    const header = el(0x1a45dfa3, el(0x4282, str('webm')));
    const bytes = cat(header, unknownEl(0x18538067, el(0x1549a966, uintEl(0x2ad7b1, 1_000_000, 3))));
    const out = fixWebmDuration(bytes, 1500);
    expect((await parseContainer(readerFor(out), out.length))!.duration).toBe(1.5);
  });
});

describe('Video Metadata rows', () => {
  it('lists the facts with plain labels', async () => {
    const bytes = mp4();
    const info = await parseContainer(readerFor(bytes), bytes.length);
    const rows = Object.fromEntries(metadataRows(25_000_000, info, { duration: 10, width: 1080, height: 1920, fps: null }).map(([k, v]) => [k, v]));
    expect(rows.Container).toBe('MP4 (brand isom)');
    expect(rows.Duration).toBe('0:10.0 (10.000 s)');
    expect(rows.Dimensions).toBe('1080 × 1920');
    expect(rows['Aspect ratio']).toBe('9:16');
    expect(rows.Rotation).toMatch(/^90°/);
    expect(rows['Frame rate']).toBe('29.97 fps');
    expect(rows['Video codec']).toBe('H.264 (AVC), High profile (avc1.640028)');
    expect(rows['Audio codec']).toBe('AAC (LC) (mp4a.40.2), 48 kHz, stereo');
    expect(rows['Overall bitrate']).toBe('20 Mbit/s');
    expect(rows.Created).toBe('14 Nov 2023, 22:13 UTC');
    expect(rows.Tracks).toBe('2');
    expect(rows['Track 1']).toMatch(/^Video: H\.264 \(AVC\), High profile, 1920 × 1080, 29\.97 fps/);
    expect(rows['Track 2']).toMatch(/^Sound: AAC \(LC\), 48 kHz, stereo/);
    expect(rows['File size']).toContain('25,000,000 bytes');
  });
  it('falls back to what the browser measured', () => {
    const rows = Object.fromEntries(metadataRows(1000, null, { duration: 2, width: 640, height: 360, fps: 24.98 }).map(([k, v]) => [k, v]));
    expect(rows['Frame rate']).toBe('About 24.98 fps (measured while playing)');
    expect(rows.Container).toBeUndefined();
    expect(metadataRows(10, null, null)).toEqual([['File size', '10 B (10 bytes)', '10']]);
  });
  it('names ratios and frame rates', () => {
    expect(aspectText(1920, 1080)).toBe('16:9');
    expect(aspectText(1366, 768)).toBe('16:9 (about)');
    expect(aspectText(1000, 543)).toBe('1.84:1');
    expect(fpsText(30)).toBe('30 fps');
    expect(fpsText(30000 / 1001)).toBe('29.97 fps');
  });
  it('is a file tool that inspects videos', () => {
    const e = FILE_ENGINES['video-metadata']();
    expect(e.mode).toBe('inspect');
    expect(e.action(2)).toBe('Read 2 videos');
    expect(e.accept).toContain('.webm');
  });
});

describe('frame drawing', () => {
  /** A 2D context that only keeps the transform, and reports where the source's top-left corner lands. */
  function fakeCtx() {
    let m = [1, 0, 0, 1, 0, 0];
    const mul = (n: number[]) => { const [a, b, c, d, e, f] = m; m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f]; };
    const hits: [number, number][] = [];
    const ctx = {
      fillStyle: '', imageSmoothingQuality: 'low',
      setTransform: (...n: number[]) => { m = n; },
      translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]),
      rotate: (r: number) => mul([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
      scale: (x: number, y: number) => mul([x, 0, 0, y, 0, 0]),
      fillRect: () => undefined,
      drawImage: (_v: unknown, _sx: number, _sy: number, _sw: number, _sh: number, dx: number, dy: number) => {
        hits.push([Math.round(m[0] * dx + m[2] * dy + m[4]), Math.round(m[1] * dx + m[3] * dy + m[5])]);
      },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, hits };
  }
  const corner = async (turn: 0 | 90 | 180 | 270, flipH: boolean, flipV: boolean) => {
    const { drawFrame } = await import('@/engines/more/lib/media-video-render');
    const { ctx, hits } = fakeCtx();
    const out = turned({ w: 4, h: 2 }, turn);
    drawFrame(ctx, {} as CanvasImageSource, { crop: { x: 0, y: 0, w: 4, h: 2 }, turn, flipH, flipV, out });
    return hits[0];
  };
  it('turns clockwise: the top-left corner of a 4 × 2 frame moves to the right place', async () => {
    expect(await corner(0, false, false)).toEqual([0, 0]);
    expect(await corner(90, false, false)).toEqual([2, 0]);
    expect(await corner(180, false, false)).toEqual([4, 2]);
    expect(await corner(270, false, false)).toEqual([0, 4]);
  });
  it('flips the saved picture after the turn, so left to right stays left to right', async () => {
    expect(await corner(0, true, false)).toEqual([4, 0]);
    expect(await corner(0, false, true)).toEqual([0, 2]);
    // 90° right puts the corner top right; flipping left to right brings it back to the top left.
    expect(await corner(90, true, false)).toEqual([0, 0]);
    expect(await corner(90, false, true)).toEqual([2, 4]);
  });
});
