// A small GIF encoder and decoder, written for the media-gif-capture batch. No libraries and no DOM: pixels in,
// bytes out (and back). Used by Video to GIF, GIF Maker and GIF Frame Extractor, and by the unit tests.
//
// Encoder: median-cut palettes (per frame or shared), optional Floyd–Steinberg dithering, LZW, frame delays,
// loop count, disposal, transparency, and an optimiser that leaves unchanged pixels transparent and crops each
// frame to what changed. Decoder: every block of GIF87a and GIF89a, interlacing, local and global colour tables,
// and frames composited with their disposal methods, the way browsers show them.

/** RGB triples: [r0, g0, b0, r1, g1, b1, …]. */
export type Palette = Uint8Array;
type Pixels = Uint8Array | Uint8ClampedArray;

// ---------------------------------------------------------------- byte writer

class Bytes {
  buf = new Uint8Array(1 << 16);
  length = 0;
  private grow(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }
  byte(b: number) { this.grow(1); this.buf[this.length++] = b & 255; }
  word(w: number) { this.grow(2); this.buf[this.length++] = w & 255; this.buf[this.length++] = (w >> 8) & 255; }
  bytes(a: ArrayLike<number>) { this.grow(a.length); this.buf.set(a, this.length); this.length += a.length; }
  ascii(s: string) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); }
  result() { return this.buf.slice(0, this.length); }
}

// ---------------------------------------------------------------- palettes

const BINS = 1 << 15; // 5 bits per channel

/**
 * Collects the colours of one or more images, then builds a palette of at most `max` colours. When the images
 * use that few colours or fewer, the palette holds them exactly; otherwise median cut picks the colours.
 * Pixels with alpha below 128 are ignored (they become the transparent colour).
 */
export class PaletteBuilder {
  private count = new Float64Array(BINS);
  private sr = new Float64Array(BINS);
  private sg = new Float64Array(BINS);
  private sb = new Float64Array(BINS);
  private exact: Set<number> | null = new Set();
  constructor(private readonly limit = 256) {}

  /** Adds an image's pixels; `step` samples every nth pixel, for speed on big frames. */
  add(rgba: Pixels, step = 1) {
    const { count, sr, sg, sb } = this;
    const stride = Math.max(1, Math.floor(step)) * 4;
    let exact = this.exact;
    for (let i = 0; i < rgba.length; i += stride) {
      if (rgba[i + 3] < 128) continue;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      if (exact) {
        exact.add((r << 16) | (g << 8) | b);
        if (exact.size > this.limit) exact = this.exact = null;
      }
      const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      count[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
    }
  }

  build(max: number): Palette {
    max = Math.max(1, Math.min(256, Math.floor(max)));
    if (this.exact && this.exact.size <= max) {
      const out = new Uint8Array(Math.max(1, this.exact.size) * 3);
      let i = 0;
      for (const c of [...this.exact].sort((a, b) => a - b)) { out[i++] = c >> 16; out[i++] = (c >> 8) & 255; out[i++] = c & 255; }
      return out;
    }
    return medianCut(this.count, this.sr, this.sg, this.sb, max);
  }
}

/** A palette of at most `max` colours for one image. */
export function quantize(rgba: Pixels, max: number, step = 1): Palette {
  const b = new PaletteBuilder(max);
  b.add(rgba, step);
  return b.build(max);
}

const ch = (k: number, c: number) => (c === 0 ? k >> 10 : c === 1 ? (k >> 5) & 31 : k & 31);

function medianCut(count: Float64Array, sr: Float64Array, sg: Float64Array, sb: Float64Array, max: number): Palette {
  const used: number[] = [];
  for (let k = 0; k < BINS; k++) if (count[k] > 0) used.push(k);
  if (!used.length) return new Uint8Array(3);
  const bins = Int32Array.from(used);
  interface Box { start: number; end: number; n: number; axis: number; range: number }
  const describe = (start: number, end: number): Box => {
    const lo = [31, 31, 31], hi = [0, 0, 0];
    let n = 0;
    for (let i = start; i < end; i++) {
      const k = bins[i];
      n += count[k];
      for (let c = 0; c < 3; c++) { const v = ch(k, c); if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
    }
    // Green counts most to the eye, blue least.
    const spans = [(hi[0] - lo[0]) * 1.0, (hi[1] - lo[1]) * 1.2, (hi[2] - lo[2]) * 0.8];
    const axis = spans[1] >= spans[0] && spans[1] >= spans[2] ? 1 : spans[0] >= spans[2] ? 0 : 2;
    return { start, end, n, axis, range: spans[axis] };
  };
  const boxes: Box[] = [describe(0, bins.length)];
  while (boxes.length < max) {
    // Split the box where a colour stands for the most pixels over the widest span.
    let pick = -1, best = 0;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.end - b.start < 2 || b.range === 0) continue;
      const score = b.range * Math.sqrt(b.n);
      if (score > best) { best = score; pick = i; }
    }
    if (pick < 0) break;
    const b = boxes[pick];
    const axis = b.axis;
    // Sort the box's bins along the axis: numeric keys (value, then bin) sort fastest.
    const part = bins.subarray(b.start, b.end);
    for (let i = 0; i < part.length; i++) part[i] = (ch(part[i], axis) << 15) | part[i];
    part.sort();
    for (let i = 0; i < part.length; i++) part[i] &= 0x7fff;
    let acc = 0, mid = b.start + 1;
    for (let i = b.start; i < b.end; i++) {
      acc += count[bins[i]];
      if (acc >= b.n / 2) { mid = i + 1; break; }
    }
    mid = Math.min(b.end - 1, Math.max(b.start + 1, mid));
    // Keep equal values together, so the two halves really differ along the axis.
    const v = ch(bins[mid - 1], axis);
    if (ch(bins[mid], axis) === v) {
      let up = mid; while (up < b.end && ch(bins[up], axis) === v) up++;
      let down = mid; while (down > b.start && ch(bins[down - 1], axis) === v) down--;
      mid = up < b.end ? up : down > b.start ? down : mid;
    }
    boxes.splice(pick, 1, describe(b.start, mid), describe(mid, b.end));
  }
  const out = new Uint8Array(boxes.length * 3);
  boxes.forEach((b, i) => {
    let n = 0, r = 0, g = 0, bl = 0;
    for (let j = b.start; j < b.end; j++) { const k = bins[j]; n += count[k]; r += sr[k]; g += sg[k]; bl += sb[k]; }
    out[i * 3] = Math.round(r / n); out[i * 3 + 1] = Math.round(g / n); out[i * 3 + 2] = Math.round(bl / n);
  });
  return out;
}

/** Finds the nearest palette colour quickly: colours sorted by green, searched outwards, results cached. */
class Matcher {
  private r: Int32Array; private g: Int32Array; private b: Int32Array; private idx: Int32Array;
  private cache = new Int16Array(1 << 18).fill(-1);
  private exact: Map<number, number> | null;
  constructor(palette: Palette, count: number, exact: boolean) {
    const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => palette[a * 3 + 1] - palette[b * 3 + 1]);
    this.idx = Int32Array.from(order);
    this.r = Int32Array.from(order, (i) => palette[i * 3]);
    this.g = Int32Array.from(order, (i) => palette[i * 3 + 1]);
    this.b = Int32Array.from(order, (i) => palette[i * 3 + 2]);
    this.exact = exact ? new Map(Array.from({ length: count }, (_, i) => [(palette[i * 3] << 16) | (palette[i * 3 + 1] << 8) | palette[i * 3 + 2], i])) : null;
  }
  nearest(r: number, g: number, b: number): number {
    if (this.exact) {
      const hit = this.exact.get((r << 16) | (g << 8) | b);
      if (hit !== undefined) return hit;
    }
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    const cached = this.cache[key];
    if (cached >= 0 && !this.exact) return cached;
    const { r: pr, g: pg, b: pb, idx } = this;
    const n = pg.length;
    let lo = 0, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pg[m] < g) lo = m + 1; else hi = m; }
    let best = Infinity, bi = 0, up = lo, down = lo - 1;
    while (up < n || down >= 0) {
      if (up < n) {
        const dg = pg[up] - g;
        if (4 * dg * dg >= best) up = n;
        else { const dr = pr[up] - r, db = pb[up] - b, d = 2 * dr * dr + 4 * dg * dg + 3 * db * db; if (d < best) { best = d; bi = up; } up++; }
      }
      if (down >= 0) {
        const dg = g - pg[down];
        if (4 * dg * dg >= best) down = -1;
        else { const dr = pr[down] - r, db = pb[down] - b, d = 2 * dr * dr + 4 * dg * dg + 3 * db * db; if (d < best) { best = d; bi = down; } down--; }
      }
    }
    const out = idx[bi];
    if (!this.exact) this.cache[key] = out;
    return out;
  }
}

/** True when every opaque pixel's colour is in the palette (then no dithering is needed and none is done). */
function coversExactly(rgba: Pixels, palette: Palette, count: number): boolean {
  const set = new Set<number>();
  for (let i = 0; i < count; i++) set.add((palette[i * 3] << 16) | (palette[i * 3 + 1] << 8) | palette[i * 3 + 2]);
  for (let i = 0; i < rgba.length; i += 4) if (rgba[i + 3] >= 128 && !set.has((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2])) return false;
  return true;
}

export interface MapOptions {
  dither?: boolean;
  /** Pixels with alpha below 128 get this index. */
  transparent?: number;
  /** The colours already on screen (RGB per pixel): pixels that would not change get the transparent index. */
  previous?: Uint8Array | null;
}

/**
 * Maps RGBA pixels to palette indices, with optional Floyd–Steinberg dithering (serpentine). Returns the indices
 * and the RGB colours now on screen, for the next frame's comparison.
 */
export function mapPixels(rgba: Pixels, width: number, height: number, palette: Palette, count: number, o: MapOptions = {}): { indices: Uint8Array; shown: Uint8Array } {
  const exact = coversExactly(rgba, palette, count);
  const m = new Matcher(palette, count, exact);
  const dither = !!o.dither && !exact;
  const indices = new Uint8Array(width * height);
  const shown = new Uint8Array(width * height * 3);
  const prev = o.previous ?? null;
  const t = o.transparent ?? -1;
  let cur = new Float32Array((width + 2) * 3), next = new Float32Array((width + 2) * 3);
  for (let y = 0; y < height; y++) {
    const ltr = (y & 1) === 0;
    for (let s = 0; s < width; s++) {
      const x = ltr ? s : width - 1 - s;
      const p = y * width + x, i = p * 4, e = (x + 1) * 3;
      if (rgba[i + 3] < 128 && t >= 0) {
        indices[p] = t;
        if (prev) { shown[p * 3] = prev[p * 3]; shown[p * 3 + 1] = prev[p * 3 + 1]; shown[p * 3 + 2] = prev[p * 3 + 2]; }
        continue;
      }
      let r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      if (dither) {
        r = Math.max(0, Math.min(255, Math.round(r + cur[e])));
        g = Math.max(0, Math.min(255, Math.round(g + cur[e + 1])));
        b = Math.max(0, Math.min(255, Math.round(b + cur[e + 2])));
      }
      const k = m.nearest(r, g, b);
      const cr = palette[k * 3], cg = palette[k * 3 + 1], cb = palette[k * 3 + 2];
      if (prev && t >= 0 && prev[p * 3] === cr && prev[p * 3 + 1] === cg && prev[p * 3 + 2] === cb) indices[p] = t;
      else indices[p] = k;
      shown[p * 3] = cr; shown[p * 3 + 1] = cg; shown[p * 3 + 2] = cb;
      if (dither) {
        const er = r - cr, eg = g - cg, eb = b - cb;
        const f = ltr ? 3 : -3; // one pixel forward, in channels
        cur[e + f] += er * 7 / 16; cur[e + f + 1] += eg * 7 / 16; cur[e + f + 2] += eb * 7 / 16;
        next[e - f] += er * 3 / 16; next[e - f + 1] += eg * 3 / 16; next[e - f + 2] += eb * 3 / 16;
        next[e] += er * 5 / 16; next[e + 1] += eg * 5 / 16; next[e + 2] += eb * 5 / 16;
        next[e + f] += er / 16; next[e + f + 1] += eg / 16; next[e + f + 2] += eb / 16;
      }
    }
    if (dither) { const tmp = cur; cur = next; next = tmp; next.fill(0); }
  }
  return { indices, shown };
}

// ---------------------------------------------------------------- LZW

// Code table lookups: key = prefix code (12 bits) and next index (8 bits). A stamp per key means the table is
// emptied by bumping a number, not by clearing a megabyte.
let stamp: Int32Array | null = null, codes: Int16Array | null = null, generation = 0;

/** LZW-compresses palette indices the GIF way, writing the minimum code size and the data sub-blocks. */
export function lzwEncode(indices: Uint8Array, minCodeSize: number, out: { byte(b: number): void; bytes(a: ArrayLike<number>): void }) {
  stamp ??= new Int32Array(1 << 20);
  codes ??= new Int16Array(1 << 20);
  if (generation > 2e9) { stamp.fill(0); generation = 0; }
  const st = stamp, cd = codes;
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let size = minCodeSize + 1, max = (1 << size) - 1, next = eoi + 1, resetting = false;
  let gen = ++generation;
  const block = new Uint8Array(255);
  let used = 0, acc = 0, bits = 0;
  out.byte(minCodeSize);
  const flushBlock = () => { if (!used) return; out.byte(used); out.bytes(block.subarray(0, used)); used = 0; };
  const emit = (code: number) => {
    acc |= code << bits; bits += size;
    while (bits >= 8) { block[used++] = acc & 255; acc >>>= 8; bits -= 8; if (used === 255) flushBlock(); }
    if (resetting) { size = minCodeSize + 1; max = (1 << size) - 1; resetting = false; }
    else if (next > max && size < 12) { size++; max = size === 12 ? 4096 : (1 << size) - 1; }
  };
  emit(clear);
  if (indices.length) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i], key = (prefix << 8) | k;
      if (st[key] === gen) { prefix = cd[key]; continue; }
      emit(prefix);
      if (next < 4096) { st[key] = gen; cd[key] = next++; }
      else { next = eoi + 1; resetting = true; gen = ++generation; emit(clear); }
      prefix = k;
    }
    emit(prefix);
  }
  emit(eoi);
  if (bits > 0) { block[used++] = acc & 255; if (used === 255) flushBlock(); }
  flushBlock();
  out.byte(0);
}

/** Decompresses GIF LZW data (the sub-blocks already joined) into `pixels` indices. Returns how many were written. */
export function lzwDecode(data: Uint8Array, minCodeSize: number, pixels: Uint8Array): number {
  if (minCodeSize < 1 || minCodeSize > 11) return 0;
  const clear = 1 << minCodeSize, eoi = clear + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = minCodeSize + 1, mask = (1 << size) - 1, avail = clear + 2, old = -1, first = 0;
  let acc = 0, bits = 0, pos = 0, out = 0;
  const total = pixels.length;
  while (out < total) {
    while (bits < size) {
      if (pos >= data.length) return out;
      acc |= data[pos++] << bits; bits += 8;
    }
    let code = acc & mask;
    acc >>>= size; bits -= size;
    if (code === clear) { size = minCodeSize + 1; mask = (1 << size) - 1; avail = clear + 2; old = -1; continue; }
    if (code === eoi) break;
    if (old === -1) {
      if (code >= clear) return out; // broken data
      pixels[out++] = code; old = code; first = code;
      continue;
    }
    const inCode = code;
    let sp = 0;
    if (code >= avail) {
      if (code > avail) return out; // broken data
      stack[sp++] = first; code = old;
    }
    while (code >= clear) { stack[sp++] = suffix[code]; code = prefix[code]; }
    first = suffix[code];
    stack[sp++] = first;
    if (avail < 4096) {
      prefix[avail] = old; suffix[avail] = first; avail++;
      if ((avail & mask) === 0 && avail < 4096) { size++; mask += avail; }
    }
    old = inCode;
    while (sp > 0 && out < total) pixels[out++] = stack[--sp];
  }
  return out;
}

// ---------------------------------------------------------------- encoder

export interface GifOptions {
  /** 0 plays forever; a number n plays n + 1 times; null plays once (no loop block). */
  loop?: number | null;
  /** One palette for every frame (written as the global colour table). */
  palette?: Palette;
  /** True when the shared palette's last slot is kept for transparency. */
  paletteHasTransparent?: boolean;
}

export interface FrameOptions {
  /** Delay before the next frame, in hundredths of a second (browsers show 0 and 1 as 10). */
  delayCs: number;
  /** For a palette made for this frame: how many colours (2–256). */
  colors?: number;
  dither?: boolean;
  /** Keep pixels with alpha below 128 transparent (frames are then cleared before the next one). */
  alpha?: boolean;
  /** Leave pixels that did not change transparent and crop the frame to what changed (opaque frames only). */
  optimize?: boolean;
}

const tableBits = (n: number) => { let b = 1; while ((1 << b) < n) b++; return b; };

function writeTable(w: Bytes, palette: Palette, size: number) {
  const bits = tableBits(size);
  const table = new Uint8Array((1 << bits) * 3);
  table.set(palette.subarray(0, Math.min(palette.length, table.length)));
  w.bytes(table);
}

/** Writes a GIF frame by frame. Call finish() for the file. */
export class GifEncoder {
  private w = new Bytes();
  private shown: Uint8Array | null = null;
  private globalCount = 0;
  private globalTransparent = false;
  frames = 0;
  constructor(readonly width: number, readonly height: number, private readonly o: GifOptions = {}) {
    if (!(width >= 1 && height >= 1 && width <= 65535 && height <= 65535)) throw new RangeError('GIF size out of range');
    const w = this.w;
    w.ascii('GIF89a');
    w.word(width); w.word(height);
    if (o.palette) {
      this.globalTransparent = !!o.paletteHasTransparent && o.palette.length / 3 < 256;
      this.globalCount = o.palette.length / 3 + (this.globalTransparent ? 1 : 0);
      const bits = tableBits(Math.max(2, this.globalCount));
      w.byte(0x80 | ((bits - 1) << 4) | (bits - 1));
      w.byte(0); w.byte(0);
      writeTable(w, o.palette, Math.max(2, this.globalCount));
    } else {
      w.byte(0); w.byte(0); w.byte(0);
    }
    if (o.loop !== null && o.loop !== undefined) {
      w.byte(0x21); w.byte(0xff); w.byte(11); w.ascii('NETSCAPE2.0');
      w.byte(3); w.byte(1); w.word(Math.max(0, Math.min(65535, Math.round(o.loop)))); w.byte(0);
    }
  }

  get size() { return this.w.length; }

  addFrame(rgba: Pixels, f: FrameOptions) {
    const { width, height } = this;
    if (rgba.length < width * height * 4) throw new RangeError('Frame is smaller than the GIF');
    const hasAlpha = !!f.alpha && hasTransparentPixels(rgba);
    const optimize = !!f.optimize && !hasAlpha && this.shown !== null;
    const needTransparent = hasAlpha || optimize;
    let palette: Palette, count: number, local: boolean, transparent = -1;
    if (this.o.palette) {
      palette = this.o.palette; count = this.o.palette.length / 3; local = false;
      if (needTransparent && this.globalTransparent) transparent = count;
    } else {
      const colors = Math.max(2, Math.min(256, Math.round(f.colors ?? 256)));
      const step = width * height > 600_000 ? 3 : width * height > 150_000 ? 2 : 1;
      palette = quantize(rgba, needTransparent ? colors - 1 : colors, step);
      count = palette.length / 3; local = true;
      if (needTransparent) transparent = count;
    }
    const canSkip = optimize && transparent >= 0;
    const { indices, shown } = mapPixels(rgba, width, height, palette, count, { dither: f.dither, transparent: hasAlpha ? transparent : canSkip ? transparent : -1, previous: canSkip ? this.shown : null });
    // An optimised frame is cropped to the pixels that changed.
    let x0 = 0, y0 = 0, x1 = width - 1, y1 = height - 1;
    if (canSkip) {
      x0 = width; y0 = height; x1 = -1; y1 = -1;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (indices[row + x] === transparent) continue;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
    }
    const fw = x1 - x0 + 1, fh = y1 - y0 + 1;
    let data = indices;
    if (fw !== width || fh !== height) {
      data = new Uint8Array(fw * fh);
      for (let y = 0; y < fh; y++) data.set(indices.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + fw), y * fw);
    }
    const cleared = hasAlpha && transparent >= 0;
    this.shown = cleared ? null : shown;
    const w = this.w;
    // Graphic control: disposal 2 (clear) for transparent frames, 1 (keep) otherwise.
    const disposal = cleared ? 2 : 1;
    w.byte(0x21); w.byte(0xf9); w.byte(4);
    w.byte((disposal << 2) | (transparent >= 0 ? 1 : 0));
    w.word(Math.max(0, Math.min(65535, Math.round(f.delayCs))));
    w.byte(transparent >= 0 ? transparent : 0);
    w.byte(0);
    // Image descriptor, then the local colour table if this frame has its own palette.
    w.byte(0x2c); w.word(x0); w.word(y0); w.word(fw); w.word(fh);
    const tableSize = Math.max(2, count + (transparent >= 0 && local ? 1 : 0));
    if (local) {
      const bits = tableBits(tableSize);
      w.byte(0x80 | (bits - 1));
      writeTable(w, palette, tableSize);
    } else w.byte(0);
    const bits = tableBits(local ? tableSize : Math.max(2, this.globalCount));
    lzwEncode(data, Math.max(2, bits), w);
    this.frames++;
  }

  finish(): Uint8Array {
    this.w.byte(0x3b);
    return this.w.result();
  }
}

function hasTransparentPixels(rgba: Pixels) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 128) return true;
  return false;
}

/** Encodes whole frames in one go (tests and small jobs). */
export function encodeGif(width: number, height: number, frames: { rgba: Pixels; delayCs: number }[], o: GifOptions & Omit<FrameOptions, 'delayCs'> = {}): Uint8Array {
  const enc = new GifEncoder(width, height, o);
  for (const f of frames) enc.addFrame(f.rgba, { ...o, delayCs: f.delayCs });
  return enc.finish();
}

// ---------------------------------------------------------------- decoder

export interface GifFrameInfo {
  x: number; y: number; width: number; height: number;
  /** Delay in hundredths of a second, as stored. */
  delayCs: number;
  disposal: number;
  transparent: number;
  interlaced: boolean;
  palette: Palette | null;
  minCodeSize: number;
  /** Where the data sub-blocks start. */
  dataStart: number;
}

export interface GifInfo {
  width: number; height: number;
  globalPalette: Palette | null;
  background: number;
  /** null: plays once; 0: forever; n: n + 1 times. */
  loop: number | null;
  frames: GifFrameInfo[];
  comments: string[];
  /** True when the file ended early or had a broken block; the frames found so far are kept. */
  truncated: boolean;
}

export class GifError extends Error {}

/** Reads the structure of a GIF without decompressing anything. */
export function parseGif(bytes: Uint8Array, maxFrames = Infinity): GifInfo {
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  if (sig !== 'GIF89a' && sig !== 'GIF87a') throw new GifError('This is not a GIF file.');
  if (bytes.length < 13) throw new GifError('This GIF file is cut short.');
  const word = (p: number) => bytes[p] | (bytes[p + 1] << 8);
  const width = word(6), height = word(8), packed = bytes[10];
  let p = 13;
  let globalPalette: Palette | null = null;
  if (packed & 0x80) {
    const n = 2 << (packed & 7);
    globalPalette = bytes.slice(p, p + n * 3);
    p += n * 3;
  }
  const info: GifInfo = { width, height, globalPalette, background: bytes[11], loop: null, frames: [], comments: [], truncated: false };
  let gce = { delayCs: 0, disposal: 0, transparent: -1 };
  const skipBlocks = (q: number) => {
    while (q < bytes.length) { const n = bytes[q]; q += 1 + n; if (n === 0) return q; }
    return -1;
  };
  while (p < bytes.length) {
    const b = bytes[p];
    if (b === 0x3b) return info;
    if (b === 0x21) {
      const label = bytes[p + 1];
      if (label === 0xf9 && bytes[p + 2] >= 4) {
        const f = bytes[p + 3];
        gce = { disposal: (f >> 2) & 7, delayCs: word(p + 4), transparent: f & 1 ? bytes[p + 6] : -1 };
      } else if (label === 0xff && bytes[p + 2] === 11) {
        const app = String.fromCharCode(...bytes.subarray(p + 3, p + 14));
        if ((app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0') && bytes[p + 14] >= 3 && bytes[p + 15] === 1) info.loop = word(p + 16);
      } else if (label === 0xfe) {
        let q = p + 2, s = '';
        while (q < bytes.length && bytes[q] !== 0 && s.length < 2000) { const n = bytes[q]; s += String.fromCharCode(...bytes.subarray(q + 1, q + 1 + n)); q += 1 + n; }
        info.comments.push(s);
      }
      const end = skipBlocks(p + 2);
      if (end < 0) { info.truncated = true; return info; }
      p = end;
      continue;
    }
    if (b === 0x2c) {
      if (p + 10 > bytes.length) { info.truncated = true; return info; }
      const f = bytes[p + 9];
      let q = p + 10;
      let palette: Palette | null = null;
      if (f & 0x80) { const n = 2 << (f & 7); palette = bytes.slice(q, q + n * 3); q += n * 3; }
      const frame: GifFrameInfo = {
        x: word(p + 1), y: word(p + 3), width: word(p + 5), height: word(p + 7),
        interlaced: !!(f & 0x40), palette, minCodeSize: bytes[q], dataStart: q + 1, ...gce,
      };
      const end = skipBlocks(q + 1);
      if (end < 0) { info.truncated = true; if (frame.width && frame.height) info.frames.push(frame); return info; }
      info.frames.push(frame);
      gce = { delayCs: 0, disposal: 0, transparent: -1 };
      p = end;
      if (info.frames.length >= maxFrames) return info;
      continue;
    }
    // Anything else is not GIF data: stop with what was found.
    info.truncated = true;
    return info;
  }
  info.truncated = true;
  return info;
}

function frameData(bytes: Uint8Array, start: number): Uint8Array {
  let total = 0, q = start;
  while (q < bytes.length && bytes[q] !== 0) { total += bytes[q]; q += 1 + bytes[q]; }
  const out = new Uint8Array(total);
  let o = 0; q = start;
  while (q < bytes.length && bytes[q] !== 0) { const n = bytes[q]; out.set(bytes.subarray(q + 1, Math.min(bytes.length, q + 1 + n)), o); o += n; q += 1 + n; }
  return out;
}

/** Decodes one frame's palette indices, in row order (interlaced rows put back in place). */
export function frameIndices(bytes: Uint8Array, f: GifFrameInfo): Uint8Array {
  const raw = new Uint8Array(f.width * f.height);
  lzwDecode(frameData(bytes, f.dataStart), f.minCodeSize, raw);
  if (!f.interlaced) return raw;
  const out = new Uint8Array(raw.length);
  let row = 0;
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) {
    for (let y = start; y < f.height; y += step) { out.set(raw.subarray(row * f.width, (row + 1) * f.width), y * f.width); row++; }
  }
  return out;
}

/**
 * Composites the frames one at a time, as browsers show them: each frame drawn over the last, then cleared
 * (disposal 2) or put back (disposal 3) before the next. The RGBA buffer passed to `onFrame` is reused.
 */
export function* compositeFrames(bytes: Uint8Array, info: GifInfo): Generator<{ index: number; rgba: Uint8ClampedArray; frame: GifFrameInfo }> {
  const { width: W, height: H } = info;
  const canvas = new Uint8ClampedArray(W * H * 4);
  let saved: Uint8ClampedArray | null = null;
  let prev: GifFrameInfo | null = null;
  for (let index = 0; index < info.frames.length; index++) {
    const f = info.frames[index];
    if (prev) {
      if (prev.disposal === 2) clearRect(canvas, W, H, prev);
      else if (prev.disposal === 3 && saved) canvas.set(saved);
    }
    saved = f.disposal === 3 ? canvas.slice() : null;
    const pal = f.palette ?? info.globalPalette;
    const idx = frameIndices(bytes, f);
    const colours = pal ? pal.length / 3 : 0;
    for (let y = 0; y < f.height; y++) {
      const cy = f.y + y;
      if (cy >= H) break;
      for (let x = 0; x < f.width; x++) {
        const cx = f.x + x;
        if (cx >= W) break;
        const k = idx[y * f.width + x];
        if (k === f.transparent) continue;
        const o = (cy * W + cx) * 4;
        if (pal && k < colours) { canvas[o] = pal[k * 3]; canvas[o + 1] = pal[k * 3 + 1]; canvas[o + 2] = pal[k * 3 + 2]; }
        else { canvas[o] = 0; canvas[o + 1] = 0; canvas[o + 2] = 0; }
        canvas[o + 3] = 255;
      }
    }
    yield { index, rgba: canvas, frame: f };
    prev = f;
  }
}

function clearRect(canvas: Uint8ClampedArray, W: number, H: number, f: GifFrameInfo) {
  for (let y = f.y; y < Math.min(H, f.y + f.height); y++) {
    const start = (y * W + f.x) * 4, end = (y * W + Math.min(W, f.x + f.width)) * 4;
    if (end > start) canvas.fill(0, start, end);
  }
}

/** Decodes every frame (copies). For tests and small files; the tools use compositeFrames to stay light. */
export function decodeGif(bytes: Uint8Array): { info: GifInfo; frames: { rgba: Uint8ClampedArray; delayCs: number }[] } {
  const info = parseGif(bytes);
  const frames: { rgba: Uint8ClampedArray; delayCs: number }[] = [];
  for (const f of compositeFrames(bytes, info)) frames.push({ rgba: f.rgba.slice(), delayCs: f.frame.delayCs });
  return { info, frames };
}
