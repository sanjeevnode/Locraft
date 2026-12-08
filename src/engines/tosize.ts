// Compress an image to fit a size limit (such as "under 100 KB" on an upload form). Runs on this device only.
import { ToolError } from './errors';
import { decodeImage, encodeCanvas, makeCanvas, type OutputType } from './image';

/** One kilobyte here is 1,000 bytes, so the file passes both kinds of upload check (1,000 or 1,024). */
export const KB = 1000;

export interface Attempt { blob: Blob; quality: number; scale: number }
type Encode = (scale: number, quality: number) => Promise<Blob>;

const Q_TOP = 0.92;
/** Below this, JPG and WebP look blocky: make the picture smaller instead, until it reaches the smallest size. */
const Q_GOOD = 0.4;
const Q_FLOOR = 0.05;

/**
 * Finds the best quality at the largest size that fits in `target` bytes.
 * Full size is tried first. When even a low quality is too big, the picture shrinks by the square root
 * of how far off it is, then the search runs again. Returns null when it cannot fit at `minScale`.
 */
export async function fitSize(encode: Encode, target: number, minScale: number, step: () => void = () => {}): Promise<Attempt | null> {
  let scale = 1;
  for (let round = 0; round < 12; round++) {
    const top = await encode(scale, Q_TOP);
    step();
    if (top.size <= target) return { blob: top, quality: Q_TOP, scale };
    const lowest = scale <= minScale ? Q_FLOOR : Q_GOOD;
    const low = await encode(scale, lowest);
    step();
    if (low.size <= target) {
      let best: Attempt = { blob: low, quality: lowest, scale };
      let lo = lowest;
      let hi = Q_TOP;
      for (let i = 0; i < 6; i++) {
        const q = (lo + hi) / 2;
        const b = await encode(scale, q);
        step();
        if (b.size <= target) { lo = q; best = { blob: b, quality: q, scale }; } else hi = q;
      }
      return best;
    }
    if (scale <= minScale) return null;
    scale = Math.max(minScale, scale * Math.min(0.9, Math.sqrt(target / low.size) * 0.95));
  }
  return null;
}

/** The smallest picture the search will make: 32 px on the longest side (or the picture itself, if smaller). */
export const minScaleFor = (width: number, height: number) => Math.min(1, 32 / Math.max(width, height));

export async function compressToSize(file: File, targetBytes: number, type: OutputType, progress: (f: number) => void): Promise<{ blob: Blob; width: number; height: number }> {
  const img = await decodeImage(file);
  try {
    const cache = new Map<number, HTMLCanvasElement>();
    const draw = (scale: number) => {
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const key = w * 100000 + h;
      let canvas = cache.get(key);
      if (!canvas) {
        const made = makeCanvas(w, h);
        // JPG has no see-through pixels: put white behind them, as the other tools do.
        if (type === 'image/jpeg') { made.ctx.fillStyle = '#ffffff'; made.ctx.fillRect(0, 0, w, h); }
        made.ctx.imageSmoothingEnabled = true;
        made.ctx.imageSmoothingQuality = 'high';
        made.ctx.drawImage(img.source, 0, 0, w, h);
        canvas = made.canvas;
        cache.clear();
        cache.set(key, canvas);
      }
      return canvas;
    };
    let steps = 0;
    const found = await fitSize((scale, q) => encodeCanvas(draw(scale), type, q), targetBytes, minScaleFor(img.width, img.height), () => progress(Math.min(0.95, 0.1 + ++steps * 0.04)));
    if (!found) throw new ToolError('invalid_input', 'This picture cannot get that small. Choose a bigger size.');
    return { blob: found.blob, width: Math.max(1, Math.round(img.width * found.scale)), height: Math.max(1, Math.round(img.height * found.scale)) };
  } finally {
    img.close();
  }
}
