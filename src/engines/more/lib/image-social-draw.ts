// Canvas drawing shared by the image-social tools: the site's own fonts, fitted and filled images, blurred
// backgrounds, wrapped text and saving. Browser only; the maths it uses lives in ./image-social.ts.
import { blur } from '@/engines/pixels';
import { containRect, coverCrop, wrapText, type Rect } from './image-social';

export type FontKey = 'display' | 'sans' | 'serif' | 'mono';
/** Only the fonts in public/fonts: they are already declared by the site's stylesheet. */
export const FONTS: Record<FontKey, { family: string; label: string; weight: number; italic?: boolean }> = {
  display: { family: '"Bricolage Grotesque"', label: 'Bricolage Grotesque', weight: 700 },
  sans: { family: '"Instrument Sans"', label: 'Instrument Sans', weight: 600 },
  serif: { family: '"Instrument Serif"', label: 'Instrument Serif italic', weight: 400, italic: true },
  mono: { family: '"JetBrains Mono"', label: 'JetBrains Mono', weight: 600 },
};
export const FONT_CHOICES: [FontKey, string][] = (Object.keys(FONTS) as FontKey[]).map((k) => [k, FONTS[k].label]);

export function fontCss(key: FontKey, size: number, weight?: number): string {
  const f = FONTS[key] ?? FONTS.sans;
  const w = f.italic ? 400 : weight ?? f.weight;
  return `${f.italic ? 'italic ' : ''}${w} ${Math.max(1, Math.round(size))}px ${f.family}, system-ui, sans-serif`;
}

/** Waits for the fonts to be ready, so the first drawing does not use a fallback font. */
export async function loadFonts(keys: FontKey[] = ['display', 'sans', 'serif', 'mono'], weights: number[] = []): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const wanted = keys.flatMap((k) => [fontCss(k, 32), ...weights.map((w) => fontCss(k, 32, w))]);
  await Promise.all(wanted.map((f) => document.fonts.load(f).catch(() => [])));
}

export function canvasOf(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device ran out of memory for the image.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

export type Drawable = HTMLCanvasElement | ImageBitmap | HTMLImageElement;
const sizeOf = (s: Drawable) => (s instanceof HTMLImageElement ? { w: s.naturalWidth, h: s.naturalHeight } : { w: s.width, h: s.height });

/** Fills the box with the image, cropped around the focal point. */
export function drawCover(ctx: CanvasRenderingContext2D, src: Drawable, box: Rect, fx = 0.5, fy = 0.5) {
  const { w, h } = sizeOf(src);
  const c = coverCrop(w, h, box.w, box.h, fx, fy);
  ctx.drawImage(src, c.x, c.y, c.w, c.h, box.x, box.y, box.w, box.h);
}

/** Fits the whole image inside the box, centred. */
export function drawContain(ctx: CanvasRenderingContext2D, src: Drawable, box: Rect) {
  const { w, h } = sizeOf(src);
  const r = containRect(w, h, box.w, box.h);
  ctx.drawImage(src, box.x + r.x, box.y + r.y, r.w, r.h);
}

const blurCache = new WeakMap<object, Map<string, HTMLCanvasElement>>();
/**
 * A soft, blurred copy of the image filling a w × h frame. It is made small (so it is quick even for a large photo)
 * and drawn back up, which smooths it further. Cached per image and shape.
 */
export function blurredCover(src: Drawable, w: number, h: number): HTMLCanvasElement {
  const key = (w / h).toFixed(3);
  let byShape = blurCache.get(src);
  if (!byShape) { byShape = new Map(); blurCache.set(src, byShape); }
  const hit = byShape.get(key);
  if (hit) return hit;
  const small = 64;
  const sw = w >= h ? small : Math.max(8, Math.round((small * w) / h));
  const sh = w >= h ? Math.max(8, Math.round((small * h) / w)) : small;
  const { canvas, ctx } = canvasOf(sw, sh);
  drawCover(ctx, src, { x: 0, y: 0, w: sw, h: sh });
  const img = ctx.getImageData(0, 0, sw, sh);
  ctx.putImageData(blur(img, 2.5), 0, 0);
  byShape.set(key, canvas);
  return canvas;
}

export type Align = 'left' | 'center' | 'right';

export interface TextStyle { font: FontKey; size: number; color: string; weight?: number; lineGap?: number }
/** Wraps and measures a block of text for a width, without drawing it. */
export function layoutText(ctx: CanvasRenderingContext2D, text: string, width: number, s: TextStyle) {
  ctx.font = fontCss(s.font, s.size, s.weight);
  const lines = text.trim() ? wrapText(text, width, (t) => ctx.measureText(t).width) : [];
  const lineHeight = s.size * (s.lineGap ?? 1.15);
  return { lines, lineHeight, height: lines.length * lineHeight };
}

/** Draws lines of text from `top`, aligned within [x, x + width]. Optional outline (meme style) and shadow. */
export function drawLines(ctx: CanvasRenderingContext2D, lines: string[], x: number, top: number, width: number, align: Align, s: TextStyle, extra: { outline?: string; outlineWidth?: number; shadow?: boolean } = {}) {
  ctx.save();
  ctx.font = fontCss(s.font, s.size, s.weight);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const lh = s.size * (s.lineGap ?? 1.15);
  const ax = align === 'left' ? x : align === 'right' ? x + width : x + width / 2;
  if (extra.shadow) { ctx.shadowColor = 'rgba(0, 0, 0, 0.35)'; ctx.shadowBlur = s.size * 0.25; ctx.shadowOffsetY = s.size * 0.04; }
  lines.forEach((line, i) => {
    const y = top + lh * i + lh / 2;
    if (extra.outline && extra.outlineWidth) {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth = extra.outlineWidth;
      ctx.strokeStyle = extra.outline;
      ctx.strokeText(line, ax, y);
    }
    ctx.fillStyle = s.color;
    ctx.fillText(line, ax, y);
  });
  ctx.restore();
}

/** Fills a rectangle with a straight gradient at an angle (degrees, 0 = left to right). */
export function fillGradient(ctx: CanvasRenderingContext2D, box: Rect, from: string, to: string, angle: number) {
  const a = (angle * Math.PI) / 180;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  // Half the length of the box's projection on the gradient line, so the colours reach the corners.
  const half = (Math.abs(box.w * Math.cos(a)) + Math.abs(box.h * Math.sin(a))) / 2;
  const g = ctx.createLinearGradient(cx - Math.cos(a) * half, cy - Math.sin(a) * half, cx + Math.cos(a) * half, cy + Math.sin(a) * half);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  ctx.fillStyle = g;
  ctx.fillRect(box.x, box.y, box.w, box.h);
}

export type SaveType = 'png' | 'jpg';
export const MIME_OF: Record<SaveType, 'image/png' | 'image/jpeg'> = { png: 'image/png', jpg: 'image/jpeg' };

/** Encodes a canvas. JPG gets a white backing for any see-through parts. */
export async function encode(canvas: HTMLCanvasElement, type: SaveType | 'webp', quality = 0.92): Promise<Blob> {
  const { encodeCanvas } = await import('@/engines/image');
  let src = canvas;
  if (type === 'jpg') {
    const { canvas: flat, ctx } = canvasOf(canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(canvas, 0, 0);
    src = flat;
  }
  return encodeCanvas(src, type === 'webp' ? 'image/webp' : MIME_OF[type], type === 'png' ? undefined : quality);
}

/** Lets the page paint (a busy button, a progress bar) before heavy work starts. */
export const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));
