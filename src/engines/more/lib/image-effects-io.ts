// Opening and saving pictures for the image effects, in this tab only.
// Most photos go through the site's readPixels and writePixels. Photos over 16 megapixels (the limit those
// keep for phones) are opened at full size where the browser can hold them, and scaled down where it cannot.
import { seg, type Options, type OptionSpec } from '../../kit';
import { ToolError } from '../../errors';
import type { OutputType } from '../../image';
import type { Pixels } from '../../pixels';
import { baseName } from '@/lib/format';

export const FORMAT_OPTION: OptionSpec = seg('format', 'Save as', 'same', [['same', 'Original'], ['image/png', 'PNG'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']]);

export interface Opened extends Pixels {
  /** True when the photo had to be made smaller to fit in memory. */
  scaled: boolean;
  /** Width of the original picture. */
  originalWidth: number;
  /** False when the big-photo path made the canvas (writePixels makes a second canvas, which may not fit). */
  standard: boolean;
}

const LIMIT = 16_777_216;

export async function openFull(file: File): Promise<Opened> {
  const { readPixels } = await import('../../pixels');
  try {
    const p = await readPixels(file);
    return { ...p, scaled: false, originalWidth: p.width, standard: true };
  } catch (e) {
    if (!(e instanceof ToolError) || e.code !== 'too_large') throw e;
  }
  const { decodeImage } = await import('../../image');
  const img = await decodeImage(file);
  try {
    const W = img.width, H = img.height;
    const tryAt = (w: number, h: number): Pixels | null => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img.source, 0, 0, w, h);
        const image = ctx.getImageData(0, 0, w, h);
        return { canvas, ctx, image, width: w, height: h };
      } catch { return null; }
    };
    // Up to 64 megapixels at full size; beyond that, or when the browser refuses, the safe 16 megapixels.
    const full = W * H <= 4 * LIMIT ? tryAt(W, H) : null;
    if (full) return { ...full, scaled: false, originalWidth: W, standard: false };
    const k = Math.sqrt(LIMIT / (W * H)) * 0.999;
    const small = tryAt(Math.max(1, Math.floor(W * k)), Math.max(1, Math.floor(H * k)));
    if (!small) throw new ToolError('too_large', `This image is ${W}×${H}, which is too large for this device to process. Try a smaller image.`);
    return { ...small, scaled: true, originalWidth: W, standard: false };
  } finally {
    img.close();
  }
}

export function outputType(o: Options, file: File, sameFormat: (f: File) => OutputType): OutputType {
  const f = String(o.format ?? 'same');
  return f === 'image/png' || f === 'image/jpeg' || f === 'image/webp' ? f : sameFormat(file);
}

const EXT: Record<OutputType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const effectName = (file: File | string, suffix: string, type: OutputType) => `${baseName(typeof file === 'string' ? file : file.name)}-${suffix}.${EXT[type]}`;

/** Saves the pixels. JPG has no transparency, so see-through parts go on white. */
export async function saveFull(p: Opened, type: OutputType): Promise<Blob> {
  const quality = type === 'image/png' ? undefined : 0.92;
  if (p.standard) {
    const { writePixels } = await import('../../pixels');
    return writePixels(p, p.image, type, quality);
  }
  const d = p.image.data;
  if (type === 'image/jpeg') {
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      if (a < 1) { d[i] = d[i] * a + 255 * (1 - a); d[i + 1] = d[i + 1] * a + 255 * (1 - a); d[i + 2] = d[i + 2] * a + 255 * (1 - a); d[i + 3] = 255; }
    }
  }
  p.ctx.putImageData(p.image, 0, 0);
  const { encodeCanvas } = await import('../../image');
  return encodeCanvas(p.canvas, type, quality);
}

/** Lets go of a big canvas at once instead of waiting for the garbage collector. */
export function release(p: Pixels) { p.canvas.width = 1; p.canvas.height = 1; }
