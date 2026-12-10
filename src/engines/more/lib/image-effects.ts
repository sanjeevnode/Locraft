// Image effects: plain loops over RGBA bytes, shared by the file tools and the hands-on Image Effects tool.
// No DOM here, so the maths can be unit tested. Every effect works row by row and calls `tick`, which hands
// control back to the browser every few milliseconds: a 24-megapixel photo never freezes the page.
import { col, rng, seg, sel, tog, type OptionSpec, type Options } from '../../kit';

export interface Img { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }
/** Reports progress (0–1); returns a promise when it is time to let the browser breathe. */
export type Tick = (fraction: number) => Promise<void> | void;
export interface RunCtx {
  /** Working size ÷ original size: sizes given in pixels of the original are multiplied by it (previews). */
  scale: number;
  tick: Tick;
}

export class Aborted extends Error { constructor() { super('Stopped'); this.name = 'Aborted'; } }

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** A tick that yields about every `budget` ms, reports progress then, and stops when `signal` is aborted. */
export function makeTick(progress?: (f: number) => void, signal?: { aborted: boolean }, budget = 20): Tick {
  let last = now();
  return (f) => {
    if (signal?.aborted) throw new Aborted();
    if (now() - last < budget) return undefined;
    progress?.(Math.max(0, Math.min(1, f)));
    return new Promise<void>((resolve, reject) => setTimeout(() => {
      last = now();
      if (signal?.aborted) reject(new Aborted()); else resolve();
    }, 0));
  };
}
export const noTick: Tick = () => undefined;

/** Runs `fn` for every row, ticking between rows; progress goes from `from` to `to`. */
async function rows(h: number, tick: Tick, fn: (y: number) => void, from = 0, to = 1) {
  for (let y = 0; y < h; y++) {
    fn(y);
    const p = tick(from + ((to - from) * (y + 1)) / h);
    if (p) await p;
  }
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Rec. 709 luma on the stored (gamma-encoded) values, as the site's greyscale tool uses. */
export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export type RGB = [number, number, number];
export function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  const v = m ? parseInt(m[1], 16) : 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Applies one lookup table per channel (alpha untouched). */
async function lut3(img: Img, tick: Tick, r: Uint8ClampedArray, g = r, b = r) {
  const d = img.data, w = img.width;
  await rows(img.height, tick, (y) => {
    for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) { d[i] = r[d[i]]; d[i + 1] = g[d[i + 1]]; d[i + 2] = b[d[i + 2]]; }
  });
}

/** One grey value per pixel (typed arrays of this kind round to the nearest whole number). */
async function greyOf(img: Img, tick: Tick, from: number, to: number): Promise<Uint8ClampedArray> {
  const { data: d, width: w, height: h } = img;
  const out = new Uint8ClampedArray(w * h);
  await rows(h, tick, (y) => {
    for (let p = y * w, i = p * 4, end = p + w; p < end; p++, i += 4) out[p] = luma(d[i], d[i + 1], d[i + 2]);
  }, from, to);
  return out;
}

// ---------- point effects ----------

export async function invert(img: Img, amount: number, tick: Tick = noTick) {
  const k = clamp01(amount / 100);
  const t = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) t[v] = Math.round(v + (255 - 2 * v) * k);
  await lut3(img, tick, t);
}

export async function sepia(img: Img, amount: number, tick: Tick = noTick) {
  const k = clamp01(amount / 100);
  const d = img.data, w = img.width;
  await rows(img.height, tick, (y) => {
    for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = r + (Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b) - r) * k;
      d[i + 1] = g + (Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b) - g) * k;
      d[i + 2] = b + (Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b) - b) * k;
    }
  });
}

/** Otsu's method: the grey level t that best splits a histogram in two (values ≤ t are dark). */
export function otsu(hist: ArrayLike<number>): number {
  let total = 0, sum = 0;
  for (let v = 0; v < 256; v++) { total += hist[v]; sum += v * hist[v]; }
  if (!total) return 127;
  let wB = 0, sumB = 0, best = -1, at = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; at = t; }
  }
  return at;
}

export function lumaHistogram(img: Img): Uint32Array {
  const d = img.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) hist[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++;
  return hist;
}

/** Pixels at or above the cutoff turn white, the rest black. Returns the cutoff used. */
export async function threshold(img: Img, cutoff: number | 'auto', tick: Tick = noTick): Promise<number> {
  const c = cutoff === 'auto' ? otsu(lumaHistogram(img)) + 1 : Math.round(cutoff);
  const d = img.data, w = img.width;
  await rows(img.height, tick, (y) => {
    for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) {
      // Rounded as in the histogram, so the automatic cutoff splits pixels exactly where Otsu's method did.
      const v = Math.round(luma(d[i], d[i + 1], d[i + 2])) >= c ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  });
  return c;
}

export function posterizeTable(levels: number): Uint8ClampedArray {
  const n = Math.max(2, Math.min(256, Math.round(levels)));
  const t = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) t[v] = Math.round((Math.round((v * (n - 1)) / 255) * 255) / (n - 1));
  return t;
}
export const posterize = (img: Img, levels: number, tick: Tick = noTick) => lut3(img, tick, posterizeTable(levels));

/** Values above the threshold are inverted, as when film is briefly exposed to light. */
export function solarizeTable(at: number): Uint8ClampedArray {
  const t = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) t[v] = v >= at ? 255 - v : v;
  return t;
}
export const solarize = (img: Img, at: number, tick: Tick = noTick) => lut3(img, tick, solarizeTable(at));

export const DUOTONES: Record<string, [label: string, shadow: string, highlight: string]> = {
  'navy-pink': ['Navy and pink', '#1d2b64', '#f8cdda'],
  'teal-gold': ['Teal and gold', '#0f3d3e', '#f2c14e'],
  'plum-peach': ['Plum and peach', '#3a1c4a', '#ffb48f'],
  'forest-mint': ['Forest and mint', '#10331f', '#b8f2c9'],
  'ink-paper': ['Ink and paper', '#1a1a1a', '#f3ead8'],
  'red-cream': ['Red and cream', '#5c0f14', '#fff1d6'],
};

/** Maps dark to the shadow colour and light to the highlight colour. */
export async function duotone(img: Img, shadow: RGB, highlight: RGB, amount: number, tick: Tick = noTick) {
  const k = clamp01(amount / 100);
  const map = [0, 1, 2].map((c) => {
    const t = new Float32Array(256);
    for (let v = 0; v < 256; v++) t[v] = shadow[c] + ((highlight[c] - shadow[c]) * v) / 255;
    return t;
  });
  const d = img.data, w = img.width;
  await rows(img.height, tick, (y) => {
    for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) {
      const l = Math.round(luma(d[i], d[i + 1], d[i + 2]));
      d[i] += (map[0][l] - d[i]) * k; d[i + 1] += (map[1][l] - d[i + 1]) * k; d[i + 2] += (map[2][l] - d[i + 2]) * k;
    }
  });
}

// ---------- neighbourhood effects ----------

export interface EdgeOptions { strength: number; threshold: number; invert: boolean; colour: boolean }

/** Sobel edge detection on brightness, or on each colour channel. */
export async function edges(img: Img, o: EdgeOptions, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  const k = o.strength / 100 / 4;
  const channels = o.colour ? 3 : 1;
  const src: Uint8ClampedArray[] = [];
  if (o.colour) {
    for (let c = 0; c < 3; c++) {
      const s = new Uint8ClampedArray(w * h);
      for (let p = 0; p < w * h; p++) s[p] = d[p * 4 + c];
      src.push(s);
    }
  } else src.push(await greyOf(img, tick, 0, 0.25));
  await rows(h, tick, (y) => {
    const up = (y > 0 ? y - 1 : 0) * w, mid = y * w, dn = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const l = x > 0 ? x - 1 : 0, r = x < w - 1 ? x + 1 : x;
      const i = (mid + x) * 4;
      let grey = 0;
      for (let c = 0; c < channels; c++) {
        const s = src[c];
        const gx = s[up + r] + 2 * s[mid + r] + s[dn + r] - s[up + l] - 2 * s[mid + l] - s[dn + l];
        const gy = s[dn + l] + 2 * s[dn + x] + s[dn + r] - s[up + l] - 2 * s[up + x] - s[up + r];
        let v = Math.sqrt(gx * gx + gy * gy) * k;
        if (o.threshold > 0) v = v >= o.threshold ? 255 : 0;
        if (o.invert) v = 255 - v;
        if (o.colour) d[i + c] = v; else grey = v;
      }
      if (!o.colour) d[i] = d[i + 1] = d[i + 2] = grey;
    }
  }, o.colour ? 0 : 0.25, 1);
}

/** Raised relief lit from `angle` degrees (0 = from the right, 90 = from the top). */
export async function emboss(img: Img, angle: number, strength: number, keepColour: boolean, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  const g = await greyOf(img, tick, 0, 0.3);
  const a = (angle * Math.PI) / 180;
  const cx = Math.cos(a), cy = -Math.sin(a);
  // Weights of the 3×3 neighbours: the brightness change along the light direction.
  const wt: number[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) wt.push(dx * cx + dy * cy);
  const k = strength / 100 / 3;
  await rows(h, tick, (y) => {
    const rowsAt = [(y > 0 ? y - 1 : 0) * w, y * w, (y < h - 1 ? y + 1 : y) * w];
    for (let x = 0; x < w; x++) {
      const cols = [x > 0 ? x - 1 : 0, x, x < w - 1 ? x + 1 : x];
      let s = 0;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) s += wt[j * 3 + i] * g[rowsAt[j] + cols[i]];
      const relief = s * k;
      const p = (y * w + x) * 4;
      if (keepColour) { d[p] = d[p] + relief; d[p + 1] = d[p + 1] + relief; d[p + 2] = d[p + 2] + relief; }
      else d[p] = d[p + 1] = d[p + 2] = 128 + relief;
    }
  }, 0.3, 1);
}

/** A small, fast, seeded random number generator, so the same settings give the same grain. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GrainOptions { amount: number; size: number; colour: boolean; seed?: number }

/** Film grain: soft random noise, strongest in the midtones. `size` is the grain size in pixels. */
export async function grain(img: Img, o: GrainOptions, scale = 1, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  const rand = mulberry32(o.seed ?? 1234567);
  const gauss = () => (rand() + rand() + rand() - 1.5) * 2;
  const s = Math.max(0.05, o.size * scale);
  // Grains smaller than a pixel average out: weaker noise, one value per pixel.
  const amp = (o.amount / 100) * 56 * Math.min(1, s);
  const ch = o.colour ? 3 : 1;
  const weight = new Float32Array(256);
  for (let v = 0; v < 256; v++) { const t = (v / 255) * 2 - 1; weight[v] = 0.45 + 0.55 * (1 - t * t); }
  if (s < 2) {
    await rows(h, tick, (y) => {
      for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) {
        const wv = weight[Math.round(luma(d[i], d[i + 1], d[i + 2]))] * amp;
        if (ch === 1) { const n = gauss() * wv; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
        else { d[i] += gauss() * wv; d[i + 1] += gauss() * wv; d[i + 2] += gauss() * wv; }
      }
    });
    return;
  }
  // Larger grain: a coarse noise grid, made two rows at a time and smoothed between grid points.
  const gw = Math.ceil(w / s) + 2;
  const makeRow = () => { const r = new Float32Array(gw * ch); for (let i = 0; i < r.length; i++) r[i] = gauss(); return r; };
  let gy = 0, top = makeRow(), bottom = makeRow();
  const k = amp * 1.6; // smoothing lowers the spread; bring it back
  await rows(h, tick, (y) => {
    const fy = y / s;
    while (gy + 1 < fy) { top = bottom; bottom = makeRow(); gy++; }
    const ty = fy - gy;
    for (let x = 0; x < w; x++) {
      const fx = x / s, gx = Math.floor(fx), tx = fx - gx;
      const i = (y * w + x) * 4;
      const wv = weight[Math.round(luma(d[i], d[i + 1], d[i + 2]))] * k;
      for (let c = 0; c < ch; c++) {
        const a = top[gx * ch + c] + (top[(gx + 1) * ch + c] - top[gx * ch + c]) * tx;
        const b = bottom[gx * ch + c] + (bottom[(gx + 1) * ch + c] - bottom[gx * ch + c]) * tx;
        const n = (a + (b - a) * ty) * wv;
        if (ch === 1) { d[i] += n; d[i + 1] += n; d[i + 2] += n; } else d[i + c] += n;
      }
    }
  });
}

export interface VignetteOptions { amount: number; size: number; roundness: number; colour: RGB }

/** Darkens (or tints) the edges. Size is how far the clear middle reaches; roundness 100 is a circle. */
export async function vignette(img: Img, o: VignetteOptions, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  const r = clamp01(o.roundness / 100);
  const m = (w + h) / 4;
  const ax = w / 2 + (m - w / 2) * r, ay = h / 2 + (m - h / 2) * r;
  const inner = 0.25 + clamp01(o.size / 100) * 0.95;
  const outer = inner + 0.85;
  const k = clamp01(o.amount / 100);
  const [cr, cg, cb] = o.colour;
  await rows(h, tick, (y) => {
    const dy = (y + 0.5 - h / 2) / ay;
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / ax;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= inner) continue;
      const t = clamp01((dist - inner) / (outer - inner));
      const f = t * t * (3 - 2 * t) * k;
      const i = (y * w + x) * 4;
      d[i] += (cr - d[i]) * f; d[i + 1] += (cg - d[i + 1]) * f; d[i + 2] += (cb - d[i + 2]) * f;
    }
  });
}

/** Mosaic: every block becomes its average colour (weighted by opacity, so see-through edges do not darken). */
export async function pixelate(img: Img, block: number, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  const b = Math.max(1, Math.round(block));
  if (b === 1) return;
  const by = Math.ceil(h / b);
  for (let j = 0; j < by; j++) {
    const y0 = j * b, y1 = Math.min(h, y0 + b);
    for (let x0 = 0; x0 < w; x0 += b) {
      const x1 = Math.min(w, x0 + b);
      let r = 0, g = 0, bl = 0, a = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) {
        const al = d[i + 3];
        r += d[i] * al; g += d[i + 1] * al; bl += d[i + 2] * al; a += al; n++;
      }
      const R = a ? r / a : 0, G = a ? g / a : 0, B = a ? bl / a : 0, A = a / n;
      for (let y = y0; y < y1; y++) for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) { d[i] = R; d[i + 1] = G; d[i + 2] = B; d[i + 3] = A; }
    }
    const p = tick((j + 1) / by);
    if (p) await p;
  }
}

// ---------- blur on one channel (three box passes ≈ Gaussian) ----------

function boxSizes(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => Math.max(0, ((i < m ? wl : wu) - 1) / 2));
}

/** Gaussian-like blur of a single-channel image, done row by row so it can yield. */
export async function blurChannel(src: Uint8ClampedArray, w: number, h: number, sigma: number, tick: Tick = noTick, from = 0, to = 1): Promise<Uint8ClampedArray> {
  if (sigma < 0.3) return src;
  let a = src, b = new Uint8ClampedArray(w * h);
  const radii = boxSizes(sigma).map(Math.round).filter((r) => r > 0);
  const steps = radii.length * 2;
  let step = 0;
  const part = (k: number) => from + ((to - from) * k) / steps;
  for (const r of radii) {
    const inv = 1 / (2 * r + 1);
    // Across each row.
    await rows(h, tick, (y) => {
      const base = y * w;
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += a[base + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        b[base + x] = acc * inv;
        acc += a[base + Math.min(w - 1, x + r + 1)] - a[base + Math.max(0, x - r)];
      }
    }, part(step), part(step + 1));
    step++;
    // Down each column, kept row by row with one running sum per column.
    const acc = new Float64Array(w);
    for (let k = -r; k <= r; k++) { const row = Math.min(h - 1, Math.max(0, k)) * w; for (let x = 0; x < w; x++) acc[x] += b[row + x]; }
    const out = a === src ? new Uint8ClampedArray(w * h) : a;
    await rows(h, tick, (y) => {
      const add = Math.min(h - 1, y + r + 1) * w, sub = Math.max(0, y - r) * w, at = y * w;
      for (let x = 0; x < w; x++) { out[at + x] = acc[x] * inv; acc[x] += b[add + x] - b[sub + x]; }
    }, part(step), part(step + 1));
    step++;
    a = out;
  }
  return a;
}

export interface SketchOptions { blur: number; darkness: number; colour: boolean }

/** Pencil sketch: greyscale, invert, blur, then colour dodge the blur onto the greyscale. `blur` is % of the long side. */
export async function pencil(img: Img, o: SketchOptions, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  const grey = await greyOf(img, tick, 0, 0.1);
  const inv = new Uint8ClampedArray(grey.length);
  for (let p = 0; p < grey.length; p++) inv[p] = 255 - grey[p];
  const sigma = Math.max(0.5, (Math.max(w, h) * o.blur) / 100 / 2);
  const soft = await blurChannel(inv, w, h, sigma, tick, 0.1, 0.8);
  const gamma = 1 + (o.darkness / 100) * 3;
  const curve = new Float32Array(256);
  for (let v = 0; v < 256; v++) curve[v] = 255 * Math.pow(v / 255, gamma);
  await rows(h, tick, (y) => {
    for (let p = y * w, end = p + w; p < end; p++) {
      const g = grey[p], bl = soft[p];
      const dodge = g === 0 ? 0 : bl >= 255 ? 255 : Math.min(255, (g * 255) / (255 - bl));
      const v = curve[Math.round(dodge)];
      const i = p * 4;
      if (o.colour) {
        // Coloured pencil: the photo's colours, lightened like paper, under the pencil lines.
        const k = v / 255;
        d[i] = (255 - (255 - d[i]) * 0.65) * k; d[i + 1] = (255 - (255 - d[i + 1]) * 0.65) * k; d[i + 2] = (255 - (255 - d[i + 2]) * 0.65) * k;
      } else d[i] = d[i + 1] = d[i + 2] = v;
    }
  }, 0.8, 1);
}

// ---------- halftone ----------

/** Dot radius, in cells, that covers `dark` (0–1) of a cell: exact area while dots are apart, then growing to fill. */
export function dotRadius(dark: number): number {
  const t = clamp01(dark);
  if (t <= 0.5) return Math.sqrt(t / Math.PI);
  const r0 = Math.sqrt(0.5 / Math.PI);
  return r0 + ((t - 0.5) / 0.5) * (Math.SQRT1_2 - r0);
}

export interface HalftoneOptions { size: number; angle: number; mode: 'mono' | 'cmyk' }

/** Halftone screen: one black screen on white, or four CMYK-style screens at their classic angles. */
export async function halftone(img: Img, o: HalftoneOptions, scale = 1, tick: Tick = noTick) {
  const { data: d, width: w, height: h } = img;
  // Keep the number of cells in reason on huge images (memory), and dots at least 2 pixels.
  const cell = Math.max(2, o.size * scale, Math.sqrt((w * h * 2) / 1_500_000));
  const inks = o.mode === 'cmyk' ? [o.angle - 30, o.angle + 30, o.angle - 45, o.angle] : [o.angle]; // C, M, Y, K
  const ink = (i: number, r: number, g: number, b: number, k: number) => {
    if (o.mode === 'mono') return 1 - luma(r, g, b) / 255;
    if (i === 3) return k;
    const v = i === 0 ? r : i === 1 ? g : b;
    return k >= 1 ? 0 : clamp01((1 - v / 255 - k) / (1 - k));
  };
  const blackOf = (r: number, g: number, b: number) => 1 - Math.max(r, g, b) / 255;
  const grids = inks.map((deg) => {
    const a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const u = (x * cos + y * sin) / cell, v = (-x * sin + y * cos) / cell;
      umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
    }
    const u0 = Math.floor(umin) - 1, v0 = Math.floor(vmin) - 1;
    const gu = Math.ceil(umax) - u0 + 2, gv = Math.ceil(vmax) - v0 + 2;
    return { cos, sin, u0, v0, gu, gv, sum: new Float32Array(gu * gv), n: new Float32Array(gu * gv) };
  });
  // Pass 1: how much ink each cell needs (its average).
  await rows(h, tick, (y) => {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2], k = blackOf(r, g, b);
      for (let s = 0; s < grids.length; s++) {
        const G = grids[s];
        const px = x + 0.5, py = y + 0.5;
        const cu = Math.floor((px * G.cos + py * G.sin) / cell) - G.u0, cv = Math.floor((-px * G.sin + py * G.cos) / cell) - G.v0;
        const c = cv * G.gu + cu;
        G.sum[c] += ink(s, r, g, b, k); G.n[c]++;
      }
    }
  }, 0, 0.45);
  // Less than half a level of ink is paper.
  for (const G of grids) for (let c = 0; c < G.sum.length; c++) { const ink = G.n[c] ? G.sum[c] / G.n[c] : 0; G.sum[c] = ink < 0.5 / 255 ? 0 : dotRadius(ink) * cell; }
  // Pass 2: paint the dots, each pixel covered by its own cell's dot or a neighbour's.
  const NB = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
  await rows(h, tick, (y) => {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5, py = y + 0.5;
      const cover = [0, 0, 0, 0];
      for (let s = 0; s < grids.length; s++) {
        const G = grids[s];
        const u = (px * G.cos + py * G.sin) / cell - G.u0, v = (-px * G.sin + py * G.cos) / cell - G.v0;
        const cu = Math.floor(u), cv = Math.floor(v);
        let best = 0;
        for (const [du, dv] of NB) {
          const iu = cu + du, iv = cv + dv;
          if (iu < 0 || iv < 0 || iu >= G.gu || iv >= G.gv) continue;
          const rad = G.sum[iv * G.gu + iu];
          if (!rad) continue;
          const dist = Math.hypot(u - iu - 0.5, v - iv - 0.5) * cell;
          // A one-pixel soft edge; a dot smaller than a pixel covers no more than its own area.
          const c = Math.min(clamp01(rad - dist + 0.5), Math.PI * rad * rad);
          if (c > best) best = c;
        }
        cover[s] = best;
      }
      const i = (y * w + x) * 4;
      if (o.mode === 'mono') { d[i] = d[i + 1] = d[i + 2] = 255 * (1 - cover[0]); }
      else {
        const kk = 1 - cover[3];
        d[i] = 255 * (1 - cover[0]) * kk; d[i + 1] = 255 * (1 - cover[1]) * kk; d[i + 2] = 255 * (1 - cover[2]) * kk;
      }
    }
  }, 0.45, 1);
}

// ---------- colour vision deficiency ----------

export type CvdType = 'protanopia' | 'deuteranopia' | 'tritanopia' | 'protanomaly' | 'deuteranomaly' | 'tritanomaly' | 'achromatopsia';

/** Machado, Oliveira and Fernandes (2009): severity 1.0 for the -opias, 0.6 for the -omalies. In linear RGB. */
export const CVD_MATRICES: Record<Exclude<CvdType, 'achromatopsia'>, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  protanomaly: [0.38545, 0.769005, -0.154455, 0.100526, 0.829802, 0.069673, -0.007442, -0.02219, 1.029632],
  deuteranomaly: [0.547494, 0.607765, -0.155259, 0.181692, 0.781742, 0.036566, -0.01041, 0.027275, 0.983136],
  tritanomaly: [1.104996, -0.046633, -0.058363, -0.032137, 0.971635, 0.060503, 0.001336, 0.317922, 0.680742],
};
export const CVD_TYPES: [CvdType, string, string][] = [
  ['protanopia', 'Protanopia', 'no red cones'],
  ['deuteranopia', 'Deuteranopia', 'no green cones'],
  ['tritanopia', 'Tritanopia', 'no blue cones'],
  ['protanomaly', 'Protanomaly', 'weak red'],
  ['deuteranomaly', 'Deuteranomaly', 'weak green, the most common'],
  ['tritanomaly', 'Tritanomaly', 'weak blue'],
  ['achromatopsia', 'Achromatopsia', 'no colour'],
];

export const toLinear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
export const fromLinear = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const LIN = Float64Array.from({ length: 256 }, (_, v) => toLinear(v));
// Fine enough that the darkest tones (where sRGB is steepest) land on the right level: 1/65535 is 0.05 of a level.
const ENC_STEPS = 65535;
const ENC = Uint8ClampedArray.from({ length: ENC_STEPS + 1 }, (_, i) => Math.round(fromLinear(i / ENC_STEPS)));

/** One colour as seen with a colour vision deficiency (for tests and swatches). */
export function simulateRgb(rgb: RGB, type: CvdType): RGB {
  const [r, g, b] = rgb.map((v) => toLinear(v));
  if (type === 'achromatopsia') { const y = 0.2126 * r + 0.7152 * g + 0.0722 * b; const v = Math.round(fromLinear(y)); return [v, v, v]; }
  const M = CVD_MATRICES[type];
  return [0, 1, 2].map((row) => Math.round(clamp255(fromLinear(clamp01(M[row * 3] * r + M[row * 3 + 1] * g + M[row * 3 + 2] * b))))) as RGB;
}

export async function simulateCvd(img: Img, type: CvdType, tick: Tick = noTick) {
  const d = img.data, w = img.width;
  const M = type === 'achromatopsia' ? [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722] : CVD_MATRICES[type];
  const enc = (c: number) => ENC[Math.round(clamp01(c) * ENC_STEPS)];
  await rows(img.height, tick, (y) => {
    for (let i = y * w * 4, end = i + w * 4; i < end; i += 4) {
      const r = LIN[d[i]], g = LIN[d[i + 1]], b = LIN[d[i + 2]];
      d[i] = enc(M[0] * r + M[1] * g + M[2] * b);
      d[i + 1] = enc(M[3] * r + M[4] * g + M[5] * b);
      d[i + 2] = enc(M[6] * r + M[7] * g + M[8] * b);
    }
  });
}

// ---------- the effects, with their settings ----------

export type EffectId = 'invert' | 'sepia' | 'threshold' | 'posterize' | 'solarize' | 'duotone' | 'edges' | 'emboss' | 'grain' | 'vignette' | 'halftone' | 'pencil' | 'pixelate' | 'cvd';

export interface Effect {
  id: EffectId;
  /** Short name in the Image Effects picker. */
  label: string;
  /** The file tool's slug. */
  slug: string;
  /** Button verb: "Invert 2 images". */
  verb: string;
  /** Added to output file names: photo-sepia.png. */
  suffix: string;
  options: OptionSpec[];
  note?: string;
  apply: (img: Img, o: Options, ctx: RunCtx) => Promise<unknown>;
}

const n = (v: unknown) => Number(v);

export const EFFECTS: Effect[] = [
  { id: 'invert', label: 'Invert', slug: 'invert-colors', verb: 'Invert', suffix: 'inverted',
    options: [rng('amount', 'Strength', 0, 100, 100, '%')],
    apply: (img, o, c) => invert(img, n(o.amount), c.tick) },
  { id: 'sepia', label: 'Sepia', slug: 'sepia-filter', verb: 'Apply sepia to', suffix: 'sepia',
    options: [rng('amount', 'Strength', 0, 100, 100, '%')],
    apply: (img, o, c) => sepia(img, n(o.amount), c.tick) },
  { id: 'threshold', label: 'Black and white', slug: 'black-and-white-threshold', verb: 'Convert', suffix: 'threshold',
    options: [seg('mode', 'Cutoff', 'auto', [['auto', 'Automatic (Otsu)'], ['manual', 'Set by hand']]), rng('cutoff', 'Cutoff level', 1, 255, 128, '', 1, (o) => o.mode === 'manual')],
    note: 'Pixels at or above the cutoff turn white and the rest black. The automatic cutoff picks the level that best splits light from dark.',
    apply: (img, o, c) => threshold(img, o.mode === 'manual' ? n(o.cutoff) : 'auto', c.tick) },
  { id: 'posterize', label: 'Posterize', slug: 'posterize-image', verb: 'Posterize', suffix: 'posterized',
    options: [rng('levels', 'Levels per channel', 2, 16, 4)],
    apply: (img, o, c) => posterize(img, n(o.levels), c.tick) },
  { id: 'solarize', label: 'Solarize', slug: 'solarize-effect', verb: 'Solarize', suffix: 'solarized',
    options: [rng('at', 'Threshold', 0, 255, 128)],
    note: 'Tones brighter than the threshold are inverted. A lower threshold changes more of the picture.',
    apply: (img, o, c) => solarize(img, n(o.at), c.tick) },
  { id: 'duotone', label: 'Duotone', slug: 'duotone-effect', verb: 'Apply duotone to', suffix: 'duotone',
    options: [
      sel('preset', 'Colours', 'navy-pink', [...Object.entries(DUOTONES).map(([k, v]) => [k, v[0]] as [string, string]), ['custom', 'Your own colours']]),
      col('shadow', 'Shadow colour', '#1d2b64', (o) => o.preset === 'custom'),
      col('highlight', 'Highlight colour', '#f8cdda', (o) => o.preset === 'custom'),
      rng('amount', 'Strength', 0, 100, 100, '%'),
    ],
    apply: (img, o, c) => {
      const p = DUOTONES[String(o.preset)];
      return duotone(img, hexToRgb(p ? p[1] : String(o.shadow)), hexToRgb(p ? p[2] : String(o.highlight)), n(o.amount), c.tick);
    } },
  { id: 'edges', label: 'Edges', slug: 'edge-detection', verb: 'Find edges in', suffix: 'edges',
    options: [rng('strength', 'Strength', 25, 400, 100, '%', 5), rng('cutoff', 'Threshold', 0, 255, 0), tog('invert', 'Dark lines on white', false), tog('colour', 'Colour edges', false)],
    note: 'Uses the Sobel operator. A threshold above 0 makes every line pure black or white.',
    apply: (img, o, c) => edges(img, { strength: n(o.strength), threshold: n(o.cutoff), invert: Boolean(o.invert), colour: Boolean(o.colour) }, c.tick) },
  { id: 'emboss', label: 'Emboss', slug: 'emboss-effect', verb: 'Emboss', suffix: 'embossed',
    options: [rng('angle', 'Light angle', 0, 359, 135, '°'), rng('strength', 'Strength', 25, 500, 150, '%', 5), tog('colour', 'Keep colours', false)],
    apply: (img, o, c) => emboss(img, n(o.angle), n(o.strength), Boolean(o.colour), c.tick) },
  { id: 'grain', label: 'Film grain', slug: 'film-grain-effect', verb: 'Add grain to', suffix: 'grain',
    options: [rng('amount', 'Amount', 0, 100, 35, '%'), rng('size', 'Grain size', 1, 8, 1.5, 'px', 0.5), seg('tone', 'Grain', 'mono', [['mono', 'Monochrome'], ['colour', 'Colour']])],
    apply: (img, o, c) => grain(img, { amount: n(o.amount), size: n(o.size), colour: o.tone === 'colour' }, c.scale, c.tick) },
  { id: 'vignette', label: 'Vignette', slug: 'vignette-effect', verb: 'Add vignette to', suffix: 'vignette',
    options: [rng('amount', 'Amount', 0, 100, 60, '%'), rng('size', 'Clear middle', 0, 100, 45, '%'), rng('roundness', 'Roundness', 0, 100, 40, '%'), col('colour', 'Colour', '#000000')],
    note: 'Roundness 0 follows the shape of the picture; 100 is a circle.',
    apply: (img, o, c) => vignette(img, { amount: n(o.amount), size: n(o.size), roundness: n(o.roundness), colour: hexToRgb(String(o.colour)) }, c.tick) },
  { id: 'halftone', label: 'Halftone', slug: 'halftone-effect', verb: 'Apply halftone to', suffix: 'halftone',
    options: [seg('mode', 'Screen', 'mono', [['mono', 'Black on white'], ['cmyk', 'Colour (CMYK)']]), rng('size', 'Dot size', 3, 64, 10, 'px'), rng('angle', 'Angle', 0, 90, 45, '°')],
    note: 'Colour uses four dot screens (cyan, magenta, yellow and black) at classic print angles. On photos over a few megapixels the smallest dots are made a little larger, to keep memory use in check.',
    apply: (img, o, c) => halftone(img, { size: n(o.size), angle: n(o.angle), mode: o.mode === 'cmyk' ? 'cmyk' : 'mono' }, c.scale, c.tick) },
  { id: 'pencil', label: 'Pencil sketch', slug: 'pencil-sketch-effect', verb: 'Sketch', suffix: 'sketch',
    options: [rng('blur', 'Line softness', 0.2, 4, 1, '%', 0.1), rng('darkness', 'Pencil darkness', 0, 100, 40, '%'), tog('colour', 'Keep colours', false)],
    apply: (img, o, c) => pencil(img, { blur: n(o.blur), darkness: n(o.darkness), colour: Boolean(o.colour) }, c.tick) },
  { id: 'pixelate', label: 'Pixelate', slug: 'pixelate-image', verb: 'Pixelate', suffix: 'pixelated',
    options: [rng('block', 'Block size', 2, 200, 16, 'px')],
    note: 'Pixelates the whole picture. To cover only part of it, use the Image Redactor.',
    apply: (img, o, c) => pixelate(img, Math.max(1, n(o.block) * c.scale), c.tick) },
  { id: 'cvd', label: 'Colour blindness', slug: 'color-blindness-simulator', verb: 'Simulate', suffix: 'cvd',
    options: [sel('type', 'Type', 'deuteranopia', CVD_TYPES.map(([v, l, why]) => [v, `${l} (${why})`]))],
    apply: (img, o, c) => simulateCvd(img, (CVD_TYPES.some(([v]) => v === o.type) ? o.type : 'deuteranopia') as CvdType, c.tick) },
];
export const effectById = (id: string) => EFFECTS.find((e) => e.id === id);
export const defaultsOf = (e: Effect): Options => Object.fromEntries(e.options.map((s) => [s.id, s.default]));
