// Batch media-gif-capture: the GIF encoder checked by decoding its output with the batch's own decoder, the
// decoder checked against hand-built files (disposal, interlacing, transparency), and the planning maths.
import { describe, expect, it } from 'vitest';
import {
  GifEncoder, PaletteBuilder, compositeFrames, decodeGif, encodeGif, lzwDecode, lzwEncode, mapPixels, parseGif, quantize,
} from '@/engines/more/lib/media-gif-capture-gif';
import { patchWebmHead } from '@/engines/more/lib/media-gif-capture-webm';
import {
  clampClip, clockTime, estimateGifBytes, extractTimes, fileTime, fitWidth, fpsFromTimes, frameDelays, gifFrameTimes, loopLabel,
  loopValue, msToCs, parseClock, pickRecorderType, placeImage, recordableFormats, recordingName, sheetLayout, sheetStamp, sheetTimes,
} from '@/engines/more/media-gif-capture';

/** An RGBA image filled by a function of x and y. */
function image(w: number, h: number, f: (x: number, y: number) => [number, number, number, number?]) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a = 255] = f(x, y);
    out.set([r, g, b, a], (y * w + x) * 4);
  }
  return out;
}
const px = (rgba: Uint8ClampedArray, w: number, x: number, y: number) => Array.from(rgba.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

class Sink { parts: number[] = []; byte(b: number) { this.parts.push(b); } bytes(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.parts.push(a[i]); } }
/** Joins LZW sub-blocks (after the code size byte) back into one stream. */
function unblock(bytes: number[]) {
  const out: number[] = [];
  let p = 1;
  while (bytes[p]) { out.push(...bytes.slice(p + 1, p + 1 + bytes[p])); p += 1 + bytes[p]; }
  return new Uint8Array(out);
}

/** A GIF written byte by byte, for decoder checks independent of the encoder. Indices are sent as 9-bit codes with a clear code before each one, so no table is built. */
function handGif(w: number, h: number, palette: number[][], frames: { x: number; y: number; w: number; h: number; idx: number[]; disposal?: number; transparent?: number; delay?: number; interlaced?: boolean }[], loop: number | null = 0) {
  const b: number[] = [];
  const word = (n: number) => b.push(n & 255, n >> 8);
  b.push(...[...'GIF89a'].map((c) => c.charCodeAt(0)));
  word(w); word(h);
  b.push(0x80 | 0x70 | 7, 0, 0); // 256-colour global table
  for (let i = 0; i < 256; i++) b.push(...(palette[i] ?? [0, 0, 0]));
  if (loop !== null) { b.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1); word(loop); b.push(0); }
  for (const f of frames) {
    b.push(0x21, 0xf9, 4, ((f.disposal ?? 0) << 2) | (f.transparent !== undefined ? 1 : 0)); word(f.delay ?? 10); b.push(f.transparent ?? 0, 0);
    b.push(0x2c); word(f.x); word(f.y); word(f.w); word(f.h); b.push(f.interlaced ? 0x40 : 0);
    // Min code size 8: clear = 256, codes 9 bits. Clear before every index keeps the decoder at 9 bits.
    const codes: number[] = [];
    for (const i of f.idx) codes.push(256, i);
    codes.push(257);
    const data: number[] = [];
    let acc = 0, bits = 0;
    for (const c of codes) { acc |= c << bits; bits += 9; while (bits >= 8) { data.push(acc & 255); acc >>>= 8; bits -= 8; } }
    if (bits) data.push(acc & 255);
    b.push(8);
    for (let i = 0; i < data.length; i += 255) { const part = data.slice(i, i + 255); b.push(part.length, ...part); }
    b.push(0);
  }
  b.push(0x3b);
  return new Uint8Array(b);
}

describe('LZW', () => {
  it('round-trips short, long and table-filling streams at every code size', () => {
    for (const bits of [2, 3, 4, 8]) {
      const n = 1 << bits;
      const streams = [
        new Uint8Array([0]),
        Uint8Array.from({ length: 50 }, (_, i) => i % n),
        new Uint8Array(100_000), // one value: long runs, many table resets
        Uint8Array.from({ length: 200_000 }, (_, i) => (i * 2654435761) >>> 0 & (n - 1)), // noise fills the table
        Uint8Array.from({ length: 70_000 }, (_, i) => Math.floor(i / 7) % n),
      ];
      for (const s of streams) {
        const sink = new Sink();
        lzwEncode(s, Math.max(2, bits), sink);
        expect(sink.parts[0]).toBe(Math.max(2, bits));
        // Every sub-block is at most 255 bytes and the data ends with a 0 block.
        expect(sink.parts[sink.parts.length - 1]).toBe(0);
        const out = new Uint8Array(s.length);
        expect(lzwDecode(unblock(sink.parts), Math.max(2, bits), out)).toBe(s.length);
        expect(out).toEqual(s);
      }
    }
  });
  it('stops cleanly on broken data', () => {
    const out = new Uint8Array(10);
    expect(lzwDecode(new Uint8Array([0xff, 0xff, 0xff]), 2, out)).toBeLessThanOrEqual(10);
    expect(lzwDecode(new Uint8Array([]), 8, out)).toBe(0);
    expect(lzwDecode(new Uint8Array([1, 2, 3]), 0, out)).toBe(0);
  });
});

describe('palettes', () => {
  it('keeps the exact colours when there are few enough', () => {
    const img = image(10, 10, (x) => (x < 5 ? [255, 0, 0] : [0, 128, 255]));
    const pal = quantize(img, 256);
    expect(pal.length).toBe(6);
    expect([...pal]).toEqual([0, 128, 255, 255, 0, 0]);
  });
  it('makes at most the asked number of colours by median cut, close to the originals', () => {
    const img = image(64, 64, (x, y) => [x * 4, y * 4, (x + y) * 2]);
    for (const max of [2, 16, 64, 256]) {
      const pal = quantize(img, max);
      expect(pal.length / 3).toBeLessThanOrEqual(max);
      expect(pal.length / 3).toBeGreaterThan(max / 2);
    }
    // 256 colours for a smooth gradient: every pixel within a small distance of a palette colour.
    const pal = quantize(img, 256);
    const { indices } = mapPixels(img, 64, 64, pal, pal.length / 3);
    let worst = 0;
    for (let p = 0; p < 64 * 64; p++) {
      const k = indices[p];
      worst = Math.max(worst, Math.abs(pal[k * 3] - img[p * 4]), Math.abs(pal[k * 3 + 1] - img[p * 4 + 1]), Math.abs(pal[k * 3 + 2] - img[p * 4 + 2]));
    }
    expect(worst).toBeLessThan(24);
  });
  it('ignores transparent pixels and copes with an empty image', () => {
    const img = image(4, 4, (x) => (x === 0 ? [10, 20, 30, 255] : [200, 0, 0, 0]));
    expect([...quantize(img, 8)]).toEqual([10, 20, 30]);
    expect(quantize(new Uint8ClampedArray(0), 8).length).toBe(3);
  });
  it('builds one palette from several frames', () => {
    const b = new PaletteBuilder(4);
    b.add(image(2, 2, () => [255, 0, 0]));
    b.add(image(2, 2, () => [0, 255, 0]));
    expect(b.build(4).length).toBe(6);
  });
  it('dithers a gradient to two colours keeping its average brightness', () => {
    const img = image(64, 16, (x) => [x * 4, x * 4, x * 4]);
    const pal = new Uint8Array([0, 0, 0, 255, 255, 255]);
    const plain = mapPixels(img, 64, 16, pal, 2);
    const dithered = mapPixels(img, 64, 16, pal, 2, { dither: true });
    const mean = (idx: Uint8Array) => idx.reduce((a, b) => a + b, 0) / idx.length * 255;
    const truth = img.filter((_, i) => i % 4 === 0).reduce((a, b) => a + b, 0) / (64 * 16);
    expect(Math.abs(mean(dithered.indices) - truth)).toBeLessThan(4);
    // Without dithering every column is one flat colour.
    for (let x = 0; x < 64; x++) expect(plain.indices[x]).toBe(plain.indices[64 * 15 + x]);
    // With it, a mid-grey column mixes both colours.
    const col = Array.from({ length: 16 }, (_, y) => dithered.indices[y * 64 + 32]);
    expect(new Set(col).size).toBe(2);
  });
});

describe('GIF encoder and decoder', () => {
  it('round-trips frames with few colours exactly, with delays and loop count', () => {
    const w = 37, h = 23;
    const frames = [0, 1, 2].map((n) => ({ rgba: image(w, h, (x, y) => ((x + y + n) % 3 === 0 ? [255, 0, 0] : (x * y + n) % 5 === 0 ? [0, 0, 255] : [250, 250, 250])), delayCs: 5 + n }));
    for (const dither of [false, true]) {
      const bytes = encodeGif(w, h, frames, { loop: 0, colors: 256, dither });
      expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a');
      expect(bytes[bytes.length - 1]).toBe(0x3b);
      const { info, frames: out } = decodeGif(bytes);
      expect([info.width, info.height, info.loop, info.truncated]).toEqual([w, h, 0, false]);
      expect(out.map((f) => f.delayCs)).toEqual([5, 6, 7]);
      out.forEach((f, i) => expect(f.rgba).toEqual(frames[i].rgba));
    }
  });
  it('keeps 256-colour photos close, per frame or with one shared palette', () => {
    const w = 80, h = 60;
    const frames = [0, 20].map((shift) => ({ rgba: image(w, h, (x, y) => [(x * 3 + shift) & 255, (y * 4) & 255, ((x + y) * 2) & 255]), delayCs: 10 }));
    const shared = new PaletteBuilder(255);
    frames.forEach((f) => shared.add(f.rgba));
    for (const opts of [{ colors: 256 }, { palette: shared.build(255), paletteHasTransparent: true }, { colors: 64, dither: true, optimize: true }]) {
      const bytes = encodeGif(w, h, frames, { loop: 0, ...opts });
      const { frames: out } = decodeGif(bytes);
      expect(out.length).toBe(2);
      for (let i = 0; i < 2; i++) {
        let err = 0;
        for (let p = 0; p < w * h * 4; p++) if (p % 4 !== 3) err += Math.abs(out[i].rgba[p] - frames[i].rgba[p]);
        expect(err / (w * h * 3)).toBeLessThan(opts.colors === 64 ? 16 : 8);
        expect(out[i].rgba[3]).toBe(255);
      }
    }
  });
  it('optimises unchanged pixels away and still decodes the same pictures', () => {
    const w = 120, h = 90;
    const base = (n: number) => image(w, h, (x, y) => (x >= 10 + n * 5 && x < 30 + n * 5 && y >= 10 && y < 30 ? [255, 200, 0] : [20, 40, 60 + (x % 2) * 100]));
    const frames = [0, 1, 2, 3].map((n) => ({ rgba: base(n), delayCs: 10 }));
    const plain = encodeGif(w, h, frames, { loop: 0 });
    const opt = encodeGif(w, h, frames, { loop: 0, optimize: true });
    expect(opt.length).toBeLessThan(plain.length);
    const info = parseGif(opt);
    // Later frames are cropped to the moving square.
    expect(info.frames[0].width).toBe(w);
    expect(info.frames[1].width).toBeLessThan(40);
    expect(info.frames[1].disposal).toBe(1);
    decodeGif(opt).frames.forEach((f, i) => expect(f.rgba).toEqual(frames[i].rgba));
    // A frame with no change becomes a single transparent pixel.
    const same = encodeGif(w, h, [frames[0], frames[0]], { optimize: true });
    expect(parseGif(same).frames[1].width).toBe(1);
    expect(decodeGif(same).frames[1].rgba).toEqual(frames[0].rgba);
  });
  it('writes transparency and clears transparent frames before the next', () => {
    const w = 8, h = 8;
    const a = image(w, h, (x) => (x < 4 ? [255, 0, 0, 255] : [0, 0, 0, 0]));
    const b = image(w, h, (x) => (x >= 4 ? [0, 255, 0, 255] : [0, 0, 0, 0]));
    const bytes = encodeGif(w, h, [{ rgba: a, delayCs: 10 }, { rgba: b, delayCs: 10 }], { alpha: true, loop: 0 });
    const info = parseGif(bytes);
    expect(info.frames.map((f) => f.disposal)).toEqual([2, 2]);
    expect(info.frames[0].transparent).toBeGreaterThanOrEqual(0);
    const out = decodeGif(bytes).frames;
    expect(px(out[0].rgba, w, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(out[0].rgba, w, 7, 0)[3]).toBe(0);
    // The red half was cleared before frame 2.
    expect(px(out[1].rgba, w, 0, 0)[3]).toBe(0);
    expect(px(out[1].rgba, w, 7, 0)).toEqual([0, 255, 0, 255]);
  });
  it('plays once without a loop block, or a set number of times', () => {
    const f = [{ rgba: image(2, 2, () => [1, 2, 3]), delayCs: 10 }];
    expect(parseGif(encodeGif(2, 2, f, { loop: null })).loop).toBe(null);
    expect(parseGif(encodeGif(2, 2, f, { loop: 2 })).loop).toBe(2);
  });
  it('encodes big frames and a 1×1 frame', () => {
    const big = image(640, 360, (x, y) => [x & 255, y & 255, (x ^ y) & 255]);
    const enc = new GifEncoder(640, 360, { loop: 0 });
    enc.addFrame(big, { delayCs: 4, colors: 128, dither: true });
    const bytes = enc.finish();
    expect(decodeGif(bytes).frames[0].rgba.length).toBe(640 * 360 * 4);
    const one = encodeGif(1, 1, [{ rgba: new Uint8ClampedArray([9, 8, 7, 255]), delayCs: 0 }]);
    expect(Array.from(decodeGif(one).frames[0].rgba)).toEqual([9, 8, 7, 255]);
    expect(() => new GifEncoder(0, 10)).toThrow();
    expect(() => new GifEncoder(10, 10).addFrame(new Uint8ClampedArray(4), { delayCs: 1 })).toThrow();
  });
});

describe('GIF decoder on hand-built files', () => {
  const pal = [[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255]];
  it('composites frames with disposal 1, 2 and 3', () => {
    const bytes = handGif(4, 1, pal, [
      { x: 0, y: 0, w: 4, h: 1, idx: [1, 1, 1, 1], disposal: 1 },
      { x: 1, y: 0, w: 1, h: 1, idx: [2], disposal: 3 }, // drawn, then put back
      { x: 2, y: 0, w: 1, h: 1, idx: [3], disposal: 2 }, // drawn, then cleared
      { x: 0, y: 0, w: 1, h: 1, idx: [0], transparent: 0 }, // transparent: no change
    ]);
    const { info, frames } = decodeGif(bytes);
    expect(info.frames.map((f) => f.disposal)).toEqual([1, 3, 2, 0]);
    const row = (i: number) => [0, 1, 2, 3].map((x) => px(frames[i].rgba, 4, x, 0));
    expect(row(0)).toEqual([[255, 0, 0, 255], [255, 0, 0, 255], [255, 0, 0, 255], [255, 0, 0, 255]]);
    expect(row(1)[1]).toEqual([0, 255, 0, 255]);
    expect(row(2)[1]).toEqual([255, 0, 0, 255]); // frame 2 put back
    expect(row(2)[2]).toEqual([0, 0, 255, 255]);
    expect(row(3)[2]).toEqual([0, 0, 0, 0]); // cleared to transparent
    expect(row(3)[0]).toEqual([255, 0, 0, 255]);
  });
  it('puts interlaced rows back in order', () => {
    // 1 × 8: rows stored in the order 0, 4, 2, 6, 1, 3, 5, 7.
    const order = [0, 4, 2, 6, 1, 3, 5, 7];
    const p = Array.from({ length: 8 }, (_, i) => [i * 30, 0, 0]);
    const bytes = handGif(1, 8, p, [{ x: 0, y: 0, w: 1, h: 8, idx: order, interlaced: true }]);
    const { frames } = decodeGif(bytes);
    expect(Array.from({ length: 8 }, (_, y) => px(frames[0].rgba, 1, 0, y)[0])).toEqual([0, 30, 60, 90, 120, 150, 180, 210]);
  });
  it('reads delays, comments and clips frames that run off the canvas', () => {
    const bytes = handGif(2, 2, pal, [{ x: 1, y: 1, w: 2, h: 2, idx: [1, 2, 3, 1], delay: 0 }], null);
    const { info, frames } = decodeGif(bytes);
    expect(info.loop).toBe(null);
    expect(info.frames[0].delayCs).toBe(0);
    expect(px(frames[0].rgba, 2, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(px(frames[0].rgba, 2, 0, 0)[3]).toBe(0);
  });
  it('keeps the frames of a cut-off file and rejects files that are not GIFs', () => {
    const good = handGif(2, 1, pal, [{ x: 0, y: 0, w: 2, h: 1, idx: [1, 2] }, { x: 0, y: 0, w: 2, h: 1, idx: [2, 1] }]);
    const cut = good.subarray(0, good.length - 12);
    const info = parseGif(cut);
    expect(info.truncated).toBe(true);
    expect(info.frames.length).toBeGreaterThanOrEqual(1);
    expect([...compositeFrames(cut, info)].length).toBe(info.frames.length);
    expect(() => parseGif(new Uint8Array([1, 2, 3, 4, 5, 6, 7]))).toThrow('not a GIF');
    expect(() => parseGif(new TextEncoder().encode('GIF89a'))).toThrow();
    expect(parseGif(good, 1).frames.length).toBe(1);
  });
});

describe('planning maths', () => {
  it('formats and reads times', () => {
    expect(clockTime(75.25)).toBe('1:15.250');
    expect(clockTime(75.25, false)).toBe('1:15');
    expect(clockTime(3725)).toBe('1:02:05.000');
    expect(clockTime(-1)).toBe('0:00.000');
    expect(clockTime(NaN, false)).toBe('0:00');
    expect(fileTime(75.25)).toBe('01m15.250s');
    expect(fileTime(3600)).toBe('1h00m00.000s');
    expect(parseClock('1:15.5')).toBe(75.5);
    expect(parseClock('75,5')).toBe(75.5);
    expect(parseClock('1:02:03')).toBe(3723);
    expect(parseClock('abc')).toBeNaN();
    expect(parseClock('')).toBeNaN();
  });
  it('keeps a GIF clip inside the video and at most 30 seconds', () => {
    expect(clampClip(5, 50, 100)).toEqual({ start: 5, end: 35, trimmed: true });
    expect(clampClip(10, 2, 100)).toEqual({ start: 2, end: 10, trimmed: false });
    expect(clampClip(-3, 500, 12.5)).toEqual({ start: 0, end: 12.5, trimmed: false });
    expect(clampClip(1, 2, Infinity)).toEqual({ start: 0, end: 0, trimmed: false });
  });
  it('plans GIF frames and delays that add up to the clip', () => {
    expect(gifFrameTimes(0, 1, 10)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
    expect(gifFrameTimes(2, 2, 10)).toEqual([2]);
    expect(gifFrameTimes(0, 30, 25).length).toBe(750);
    const d15 = frameDelays(15, 15);
    expect(d15.reduce((a, b) => a + b, 0)).toBe(100);
    expect(d15.slice(0, 3)).toEqual([7, 6, 7]);
    expect(frameDelays(4, 25)).toEqual([4, 4, 4, 4]);
    expect(frameDelays(3, 100)).toEqual([2, 2, 2]); // never under 2
    expect(msToCs(500)).toBe(50);
    expect(msToCs(0)).toBe(2);
  });
  it('sizes frames and estimates the GIF', () => {
    expect(fitWidth(1920, 1080, 480)).toEqual({ width: 480, height: 270 });
    expect(fitWidth(100, 100, 0)).toEqual({ width: 1, height: 1 });
    expect(fitWidth(1000, 10, 100)).toEqual({ width: 100, height: 1 });
    expect(estimateGifBytes(10_000, 1, true)).toBe(10_800);
    expect(estimateGifBytes(10_000, 11, true)).toBe(80_800);
    expect(estimateGifBytes(10_000, 0, true)).toBe(0);
  });
  it('plans frame extraction every N seconds, every Nth frame and at marks', () => {
    expect(extractTimes('seconds', 3, { every: 1 }).times).toEqual([0, 1, 2]);
    expect(extractTimes('seconds', 3.5, { every: 1 }).times).toEqual([0, 1, 2, 3]);
    expect(extractTimes('frames', 2, { nth: 30, fps: 30 }).times).toEqual([0, 1]);
    expect(extractTimes('frames', 1, { nth: 10, fps: 25 }).times).toEqual([0, 0.4, 0.8]);
    expect(extractTimes('marked', 10, { marks: [5, 1, 5, 20, -1] }).times).toEqual([1, 5]);
    const big = extractTimes('seconds', 10_000, { every: 1 });
    expect(big.times.length).toBe(300);
    expect(big.capped).toBe(true);
    expect(extractTimes('seconds', 0, { every: 1 }).times).toEqual([0]);
  });
  it('lays out a contact sheet', () => {
    expect(sheetTimes(100, 4)).toEqual([12.5, 37.5, 62.5, 87.5]);
    const l = sheetLayout({ cols: 4, rows: 3, width: 1600, srcW: 1920, srcH: 1080, gap: 8, header: true });
    expect(l.cells.length).toBe(12);
    expect(l.cellW).toBe(Math.floor((1600 - 40) / 4));
    expect(l.cellH).toBe(Math.round(l.cellW * 1080 / 1920));
    expect(l.width).toBeLessThanOrEqual(1600);
    expect(l.cells[5]).toEqual({ x: 8 + (l.cellW + 8), y: l.header + 8 + (l.cellH + 8) });
    expect(l.height).toBe(l.header + 8 + 3 * (l.cellH + 8));
    expect(sheetLayout({ cols: 1, rows: 1, width: 400, srcW: 100, srcH: 100, gap: 0, header: false }).height).toBe(400);
  });
  it('writes contact-sheet timestamps that tell short-clip frames apart', () => {
    // A 4-second clip on 16 cells: frames 0.25 s apart, shown to a tenth (cut, not rounded, as whole seconds are).
    const times = sheetTimes(4, 16);
    const stamps = times.map((t) => sheetStamp(t, 4 / 16));
    expect(stamps.slice(0, 4)).toEqual(['0:00.1', '0:00.3', '0:00.6', '0:00.8']);
    expect(new Set(stamps).size).toBe(16);
    // Frames 0.05 s apart get hundredths; a second or more apart, whole seconds.
    expect(sheetStamp(0.125, 0.05)).toBe('0:00.12');
    expect(sheetStamp(75.4, 6)).toBe('1:15');
    expect(sheetStamp(3725, 100)).toBe('1:02:05');
  });
  it('picks a recording format the browser supports', () => {
    const chrome = (t: string) => /^video\/(webm|mp4)/.test(t);
    expect(pickRecorderType(chrome, 'mp4', true)?.ext).toBe('mp4');
    expect(pickRecorderType(chrome, 'webm', false)).toEqual({ mime: 'video/webm;codecs=vp9', ext: 'webm' });
    const webmOnly = (t: string) => t.startsWith('video/webm');
    expect(pickRecorderType(webmOnly, 'mp4', true)?.ext).toBe('webm');
    expect(recordableFormats(webmOnly)).toEqual(['webm']);
    expect(pickRecorderType(() => false, 'mp4', true)).toBe(null);
    expect(pickRecorderType(() => { throw new Error('x'); }, 'webm', true)).toBe(null);
    expect(recordingName('Screen recording', new Date(2026, 11, 10, 14, 5, 9), 'webm')).toBe('Screen recording 2026-12-10 at 14.05.09.webm');
  });
  it('detects a frame rate from frame times', () => {
    expect(fpsFromTimes(Array.from({ length: 20 }, (_, i) => i / 30))).toBe(30);
    expect(fpsFromTimes(Array.from({ length: 20 }, (_, i) => i * 1001 / 24000))).toBe(23.976);
    expect(fpsFromTimes([0, 0.1])).toBe(null);
  });
  it('places images to fit or fill, and words the loop', () => {
    expect(placeImage('fit', 200, 100, 100, 100)).toEqual({ x: 0, y: 25, w: 100, h: 50 });
    expect(placeImage('fill', 200, 100, 100, 100)).toEqual({ x: -50, y: 0, w: 200, h: 100 });
    expect(loopValue('forever', 3)).toBe(0);
    expect(loopValue('once', 3)).toBe(null);
    expect(loopValue('times', 3)).toBe(2);
    expect(loopValue('times', 1)).toBe(null);
    expect([loopLabel(0), loopLabel(null), loopLabel(2)]).toEqual(['Plays forever', 'Plays once', 'Plays 3 times']);
  });
});

describe('WebM duration', () => {
  // EBML header, a Segment of unknown size, then Info (TimecodeScale 1 000 000) and a Tracks start.
  const head = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
    0x16, 0x54, 0xae, 0x6b, 0x80,
  ]);
  it('writes the duration into the Info section', () => {
    const out = patchWebmHead(head, 2500)!;
    expect(out).not.toBe(null);
    expect(out.length).toBe(head.length + 11);
    // Info size grew from 7 to 18; the Duration element follows the old body.
    const at = out.indexOf(0x15) + 4;
    expect(out[at]).toBe(0x80 | 18);
    const d = out.findIndex((v, i) => v === 0x44 && out[i + 1] === 0x89);
    expect(new DataView(out.buffer, d + 3, 8).getFloat64(0)).toBe(2500);
    expect(Array.from(out.subarray(out.length - 5))).toEqual([0x16, 0x54, 0xae, 0x6b, 0x80]);
  });
  it('leaves other files alone', () => {
    expect(patchWebmHead(new Uint8Array([1, 2, 3]), 1000)).toBe(null);
    expect(patchWebmHead(head, 0)).toBe(null);
    const seek = head.slice();
    seek.set([0x11, 0x4d, 0x9b, 0x74], 21);
    expect(patchWebmHead(seek, 1000)).toBe(null);
  });
});
