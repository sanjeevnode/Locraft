// Image processing with the browser's own decoders and a canvas. Runs on this device only.
import { ToolError } from './errors';
import { baseName, extensionOf } from '@/lib/format';

export type OutputType = 'image/png' | 'image/jpeg' | 'image/webp';
const EXT: Record<OutputType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
/** Safe canvas limit across browsers (iOS Safari is the strictest). */
const MAX_PIXELS = 16_777_216;

export interface Decoded { source: CanvasImageSource; width: number; height: number; close(): void }

function isSvg(file: File) {
  return file.type === 'image/svg+xml' || extensionOf(file.name) === 'svg';
}

async function svgSize(file: File): Promise<{ width: number; height: number }> {
  const text = await file.text();
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName.toLowerCase() !== 'svg') throw new ToolError('unsupported_format', 'This file is not a valid SVG.');
  const num = (v: string | null) => (v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : NaN);
  const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const w = num(svg.getAttribute('width')) || (vb.length === 4 ? vb[2] : NaN);
  const h = num(svg.getAttribute('height')) || (vb.length === 4 ? vb[3] : NaN);
  return { width: w > 0 ? w : 512, height: h > 0 ? h : 512 };
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode failed'));
    img.src = url;
  });
}

/** Decodes any image the browser understands. SVGs are rendered at `svgScale`. */
export async function decodeImage(file: File, svgScale = 1): Promise<Decoded> {
  if (isSvg(file)) {
    const size = await svgSize(file);
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      return { source: img, width: Math.round(size.width * svgScale), height: Math.round(size.height * svgScale), close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new ToolError('unsupported_format', 'This SVG could not be drawn. It may use external files or be damaged.');
    }
  }
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new ToolError('unsupported_format', 'This file could not be opened as an image. It may be damaged or in a format this browser cannot read.');
    }
  }
}

export function makeCanvas(width: number, height: number) {
  if (width < 1 || height < 1) throw new ToolError('damaged_file', 'This image has no size, so it cannot be processed.');
  if (width * height > MAX_PIXELS) throw new ToolError('too_large', `This image is ${width}×${height}, which is too large for this device to process. Try a smaller image.`);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ToolError('too_large', 'This device ran out of memory for this image.');
  return { canvas, ctx };
}

export function encodeCanvas(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new ToolError('too_large', 'This device could not save the image. It may be too large.'));
      else if (blob.type !== type) reject(new ToolError('unsupported_format', `This browser cannot save ${EXT[type].toUpperCase()} images. Try another output format.`));
      else resolve(blob);
    }, type, quality);
  });
}

/** Output type that keeps the input format when the browser can write it, otherwise PNG. */
export function sameFormat(file: File): OutputType {
  const t = file.type;
  if (t === 'image/jpeg' || t === 'image/png' || t === 'image/webp') return t;
  const ext = extensionOf(file.name);
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'jfif') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  return 'image/png';
}

export const outputName = (file: File, type: OutputType) => `${baseName(file.name)}.${EXT[type]}`;

export interface DrawOptions {
  type: OutputType;
  quality?: number;
  width?: number;
  height?: number;
  rotate?: 0 | 90 | 180 | 270;
  flip?: 'horizontal' | 'vertical';
  grayscale?: boolean;
  svgScale?: number;
  /** Fill colour behind transparent pixels. JPG always gets one (white by default). */
  background?: string;
}

/** Decode → transform → encode. The core of every canvas image tool. */
export async function processImage(file: File, o: DrawOptions): Promise<Blob> {
  const img = await decodeImage(file, o.svgScale ?? 1);
  try {
    const w = Math.max(1, Math.round(o.width ?? img.width));
    const h = Math.max(1, Math.round(o.height ?? img.height));
    const quarter = o.rotate === 90 || o.rotate === 270;
    const { canvas, ctx } = makeCanvas(quarter ? h : w, quarter ? w : h);
    const bg = o.background ?? (o.type === 'image/jpeg' ? '#ffffff' : undefined);
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (o.rotate) ctx.rotate((o.rotate * Math.PI) / 180);
    if (o.flip === 'horizontal') ctx.scale(-1, 1);
    if (o.flip === 'vertical') ctx.scale(1, -1);
    if (o.grayscale) ctx.filter = 'grayscale(100%)';
    ctx.drawImage(img.source, -w / 2, -h / 2, w, h);
    if (o.grayscale && ctx.filter !== 'grayscale(100%)') {
      // Older Safari has no canvas filters: convert the pixels directly.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = data.data;
      for (let i = 0; i < d.length; i += 4) {
        const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        d[i] = d[i + 1] = d[i + 2] = y;
      }
      ctx.putImageData(data, 0, 0);
    }
    return await encodeCanvas(canvas, o.type, o.quality);
  } finally {
    img.close();
  }
}
