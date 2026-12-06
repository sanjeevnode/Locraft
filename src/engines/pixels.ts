// Pixel operations for the image editing tools. Plain loops over RGBA bytes: no library,
// no server, and they run the same in every browser (Safari has no canvas filters).
import { decodeImage, encodeCanvas, makeCanvas, type OutputType } from './image';

export interface Pixels { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; image: ImageData; width: number; height: number }

/** Decodes a file into editable pixels, optionally scaled. */
export async function readPixels(file: File, scale = 1, svgScale = 1): Promise<Pixels> {
  const img = await decodeImage(file, svgScale);
  try {
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const { canvas, ctx } = makeCanvas(width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, 0, 0, width, height);
    return { canvas, ctx, image: ctx.getImageData(0, 0, width, height), width, height };
  } finally {
    img.close();
  }
}

export function writePixels(p: Pixels, image: ImageData, type: OutputType, quality?: number, background?: string): Promise<Blob> {
  if (type === 'image/jpeg' || background) {
    // Flatten transparency onto a background first: JPG has no alpha.
    const { canvas: tmp, ctx: t } = makeCanvas(p.width, p.height);
    t.putImageData(image, 0, 0);
    p.ctx.save();
    p.ctx.setTransform(1, 0, 0, 1, 0, 0);
    p.ctx.globalCompositeOperation = 'copy';
    p.ctx.fillStyle = background ?? '#ffffff';
    p.ctx.fillRect(0, 0, p.width, p.height);
    p.ctx.globalCompositeOperation = 'source-over';
    p.ctx.drawImage(tmp, 0, 0);
    p.ctx.restore();
  } else {
    p.ctx.putImageData(image, 0, 0);
  }
  return encodeCanvas(p.canvas, type, quality);
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

export interface Adjustments {
  /** −100 (black) … 100 (white) */ brightness?: number;
  /** −100 … 100 */ contrast?: number;
  /** −100 (grey) … 100 */ saturation?: number;
  /** −100 (cool) … 100 (warm) */ warmth?: number;
  /** degrees, −180 … 180 */ hue?: number;
}

/** Brightness, contrast, warmth, saturation and hue in one pass. */
export function adjust(image: ImageData, a: Adjustments): ImageData {
  const d = image.data;
  const b = (a.brightness ?? 0) / 100;
  const c = (a.contrast ?? 0) * 2.55;
  const cf = (259 * (c + 255)) / (255 * (259 - c));
  const w = (a.warmth ?? 0) * 0.3;
  const lut = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  for (let v = 0; v < 256; v++) {
    let x = b >= 0 ? v + (255 - v) * b : v * (1 + b);
    x = (x - 128) * cf + 128;
    lut[0][v] = clamp(x + w);
    lut[1][v] = clamp(x + w * 0.15);
    lut[2][v] = clamp(x - w);
  }
  // Saturation and hue as one colour matrix (the same maths as CSS filters).
  const s = 1 + (a.saturation ?? 0) / 100;
  const h = ((a.hue ?? 0) * Math.PI) / 180;
  const cos = Math.cos(h), sin = Math.sin(h);
  const H = [
    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.140, 0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
  ];
  const S = [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ];
  const M = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) M[r * 3 + k] = S[r * 3] * H[k] + S[r * 3 + 1] * H[3 + k] + S[r * 3 + 2] * H[6 + k];
  const matrix = s !== 1 || h !== 0;
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[0][d[i]], g = lut[1][d[i + 1]], bl = lut[2][d[i + 2]];
    if (matrix) {
      const nr = M[0] * r + M[1] * g + M[2] * bl;
      const ng = M[3] * r + M[4] * g + M[5] * bl;
      const nb = M[6] * r + M[7] * g + M[8] * bl;
      r = nr; g = ng; bl = nb;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = bl;
  }
  return image;
}

function boxesForGauss(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  return Array.from({ length: n }, (_, i) => ((i < m ? wl : wu) - 1) / 2);
}

function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, horizontal: boolean) {
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const step = horizontal ? 4 : w * 4;
  const scale = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * w * 4 : line * 4;
    for (let ch = 0; ch < 4; ch++) {
      const at = (k: number) => src[base + Math.min(len - 1, Math.max(0, k)) * step + ch];
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += at(k);
      for (let x = 0; x < len; x++) {
        dst[base + x * step + ch] = acc * scale;
        acc += at(x + r + 1) - at(x - r);
      }
    }
  }
}

/** Gaussian-like blur (three box passes each way). Transparent edges do not darken. */
export function blur(image: ImageData, sigma: number): ImageData {
  if (sigma <= 0) return image;
  const { width: w, height: h, data } = image;
  const a = new Float32Array(data.length);
  const b = new Float32Array(data.length);
  let alpha = false;
  for (let i = 0; i < data.length; i += 4) {
    const al = data[i + 3] / 255;
    if (al < 1) alpha = true;
    a[i] = data[i] * al; a[i + 1] = data[i + 1] * al; a[i + 2] = data[i + 2] * al; a[i + 3] = data[i + 3];
  }
  for (const r of boxesForGauss(sigma)) {
    if (r < 1) continue;
    boxPass(a, b, w, h, Math.round(r), true);
    boxPass(b, a, w, h, Math.round(r), false);
  }
  for (let i = 0; i < data.length; i += 4) {
    const al = a[i + 3] / 255;
    const k = alpha ? (al > 0 ? 1 / al : 0) : 1;
    data[i] = clamp(a[i] * k); data[i + 1] = clamp(a[i + 1] * k); data[i + 2] = clamp(a[i + 2] * k); data[i + 3] = clamp(a[i + 3]);
  }
  return image;
}

const copyOf = (image: ImageData) => new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);

/** Unsharp mask: adds back the difference between the image and a blurred copy. */
export function sharpen(image: ImageData, amount: number, radius = 1, threshold = 2): ImageData {
  const soft = blur(copyOf(image), radius);
  const d = image.data, s = soft.data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = d[i + c] - s[i + c];
      if (Math.abs(diff) > threshold) d[i + c] = clamp(d[i + c] + diff * amount);
    }
  }
  return image;
}

/** Smooths flat areas while keeping edges (soft threshold on the blurred difference). */
export function denoise(image: ImageData, strength: number): ImageData {
  const soft = blur(copyOf(image), 1.2);
  const d = image.data, s = soft.data;
  const t = 6 + strength * 18;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = d[i + c] - s[i + c];
      const ad = Math.abs(diff);
      if (ad < t) d[i + c] = s[i + c] + diff * (ad / t);
    }
  }
  return image;
}

/** Stretches each channel between its darkest and brightest values (auto levels and colour). */
export function autoLevels(image: ImageData, strength = 1, clip = 0.004): ImageData {
  const d = image.data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    hist[0][d[i]]++; hist[1][d[i + 1]]++; hist[2][d[i + 2]]++; n++;
  }
  if (!n) return image;
  const cut = n * clip;
  const luts = hist.map((hst) => {
    let lo = 0, hi = 255, acc = 0;
    while (lo < 255 && (acc += hst[lo]) <= cut) lo++;
    acc = 0;
    while (hi > 0 && (acc += hst[hi]) <= cut) hi--;
    const lut = new Uint8ClampedArray(256);
    const range = Math.max(hi - lo, 32);
    for (let v = 0; v < 256; v++) lut[v] = clamp(v + (((v - lo) * 255) / range - v) * strength);
    return lut;
  });
  for (let i = 0; i < d.length; i += 4) { d[i] = luts[0][d[i]]; d[i + 1] = luts[1][d[i + 1]]; d[i + 2] = luts[2][d[i + 2]]; }
  return image;
}

/** Boosts muted colours more than strong ones. */
export function vibrance(image: ImageData, amount: number): ImageData {
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    const k = amount * (1 - sat);
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    d[i] = clamp(l + (r - l) * (1 + k)); d[i + 1] = clamp(l + (g - l) * (1 + k)); d[i + 2] = clamp(l + (b - l) * (1 + k));
  }
  return image;
}

export type RGB = [number, number, number];

/** The most common colour around the edges of the image: usually the background. */
export function edgeColor(image: ImageData): RGB {
  const { width: w, height: h, data: d } = image;
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const visit = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 128) return;
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2];
    buckets.set(key, e);
  };
  const step = Math.max(1, Math.floor((w + h) / 2000));
  for (let x = 0; x < w; x += step) { visit(x, 0); visit(x, h - 1); }
  for (let y = 0; y < h; y += step) { visit(0, y); visit(w - 1, y); }
  let best = { n: 0, r: 255, g: 255, b: 255 };
  for (const e of buckets.values()) if (e.n > best.n) best = e;
  return best.n ? [best.r / best.n, best.g / best.n, best.b / best.n] : [255, 255, 255];
}

/** Perceptual-ish colour distance on a 0–100 scale. */
function distance(d: Uint8ClampedArray, i: number, c: RGB) {
  const dr = d[i] - c[0], dg = d[i + 1] - c[1], db = d[i + 2] - c[2];
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db) / 7.65;
}

export interface MaskOptions {
  /** 0–100: how different from the background a pixel may be and still count as background. */
  tolerance: number;
  /** 0–100: width of the soft edge. */
  softness: number;
  /** 'edges' removes only background connected to the border; 'all' removes that colour everywhere. */
  mode: 'edges' | 'all';
  color?: RGB;
}

/**
 * Foreground alpha (0 = background, 255 = keep) for photos on a plain background.
 * Background is found from the image border, then flood-filled inward.
 */
export function backgroundMask(image: ImageData, o: MaskOptions): { alpha: Uint8ClampedArray; color: RGB } {
  const { width: w, height: h, data: d } = image;
  const color = o.color ?? edgeColor(image);
  const T = o.tolerance * 0.6;
  const S = Math.max(0.5, o.softness * 0.25);
  const n = w * h;
  const alpha = new Uint8ClampedArray(n).fill(255);
  const level = (p: number) => {
    const dist = distance(d, p * 4, color);
    return dist <= T ? 0 : dist >= T + S ? 255 : ((dist - T) / S) * 255;
  };
  if (o.mode === 'all') {
    for (let p = 0; p < n; p++) alpha[p] = d[p * 4 + 3] < 8 ? 0 : level(p);
  } else {
    const seen = new Uint8Array(n);
    const stack = new Int32Array(n);
    let top = 0;
    const push = (p: number) => { if (!seen[p]) { seen[p] = 1; stack[top++] = p; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (top) {
      const p = stack[--top];
      const a = d[p * 4 + 3] < 8 ? 0 : level(p);
      if (a >= 255) continue; // a foreground pixel: stop here
      alpha[p] = a;
      const x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < n - w) push(p + w);
    }
  }
  return { alpha, color };
}

/** Applies a mask as transparency and removes the background colour bleeding into soft edges. */
export function applyMask(image: ImageData, alpha: Uint8ClampedArray, bg: RGB): ImageData {
  const d = image.data;
  for (let p = 0, i = 0; p < alpha.length; p++, i += 4) {
    const a = (alpha[p] / 255) * (d[i + 3] / 255);
    if (a > 0 && a < 1) {
      for (let c = 0; c < 3; c++) d[i + c] = clamp((d[i + c] - bg[c] * (1 - a)) / a);
    }
    d[i + 3] = a * 255;
  }
  return image;
}

/** Smooths a mask's edge by a pixel or two so cut-outs do not look jagged. */
export function featherMask(alpha: Uint8ClampedArray, w: number, h: number, sigma: number): Uint8ClampedArray {
  if (sigma <= 0) return alpha;
  const img = new ImageData(w, h);
  for (let p = 0; p < alpha.length; p++) { const i = p * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = alpha[p]; img.data[i + 3] = 255; }
  blur(img, sigma);
  const out = new Uint8ClampedArray(alpha.length);
  for (let p = 0; p < alpha.length; p++) out[p] = img.data[p * 4];
  return out;
}

export function parseHex(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const v = m ? parseInt(m[1], 16) : 0xffffff;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
export const toHex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
