// Pure maths for the image-social tools: crops, fits, grids, carousel slices, text wrapping and the meta tags
// snippet. No canvas here, so all of it is unit tested.

export interface Rect { x: number; y: number; w: number; h: number }

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The part of a source image (sw × sh) that fills a dw × dh frame without stretching ("fill" or "cover").
 * The focal point (fx, fy from 0 to 1) is kept as near the middle of the crop as the edges allow.
 */
export function coverCrop(sw: number, sh: number, dw: number, dh: number, fx = 0.5, fy = 0.5): Rect {
  const target = dw / dh;
  let w = sw, h = sh;
  if (sw / sh > target) w = sh * target; else h = sw / target;
  const x = clamp(fx * sw - w / 2, 0, sw - w);
  const y = clamp(fy * sh - h / 2, 0, sh - h);
  return { x, y, w, h };
}

/** Moves the centre of something `half` wide on each side so it stays inside 0 to `total` (centred when it is wider). */
export const keepInside = (center: number, half: number, total: number) => (half * 2 >= total ? total / 2 : clamp(center, half, total - half));

/** Where a source image (sw × sh) sits when it fits inside a dw × dh frame whole ("fit" or "contain"), centred. */
export function containRect(sw: number, sh: number, dw: number, dh: number): Rect {
  const s = Math.min(dw / sw, dh / sh);
  const w = sw * s, h = sh * s;
  return { x: (dw - w) / 2, y: (dh - h) / 2, w, h };
}

/**
 * Cuts a crop into a rows × cols grid of equal cells, in reading order (left to right, top to bottom).
 * Cells share their edges exactly, so neighbouring tiles join without a gap or an overlap.
 */
export function splitRect(r: Rect, rows: number, cols: number): Rect[] {
  const out: Rect[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const x0 = r.x + (r.w * j) / cols, x1 = r.x + (r.w * (j + 1)) / cols;
      const y0 = r.y + (r.h * i) / rows, y1 = r.y + (r.h * (i + 1)) / rows;
      out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }
  return out;
}

/**
 * Instagram shows the newest post first, at the top left of the profile. So the tile at the bottom right is posted
 * first and the top-left tile last. Returns the posting number (1 = post first) of each tile in reading order.
 */
export function postingOrder(rows: number, cols: number): number[] {
  const n = rows * cols;
  return Array.from({ length: n }, (_, i) => n - i);
}

export interface GridPlan { crop: Rect; cells: Rect[]; order: number[]; tileW: number; tileH: number }
/** A profile grid: the part of the image used (filled, around the focal point), its tiles and their posting order. */
export function gridPlan(sw: number, sh: number, rows: number, cols: number, tile: 'square' | 'portrait', fx = 0.5, fy = 0.5): GridPlan {
  const tileW = 1080, tileH = tile === 'square' ? 1080 : 1350;
  const crop = coverCrop(sw, sh, cols * tileW, rows * tileH, fx, fy);
  return { crop, cells: splitRect(crop, rows, cols), order: postingOrder(rows, cols), tileW, tileH };
}

export interface CarouselPlan { crop: Rect; slides: Rect[]; slideW: number; slideH: number }
/** A seamless carousel: the image filled across `count` slides side by side, cut into equal slides. */
export function carouselPlan(sw: number, sh: number, count: number, slide: 'square' | 'portrait', fy = 0.5, fx = 0.5): CarouselPlan {
  const slideW = 1080, slideH = slide === 'square' ? 1080 : 1350;
  const crop = coverCrop(sw, sh, count * slideW, slideH, fx, fy);
  return { crop, slides: splitRect(crop, 1, count), slideW, slideH };
}

/** How many slides suit an image: its width over one slide's width at the image's height, from 2 to 10. */
export function suggestedSlides(sw: number, sh: number, slide: 'square' | 'portrait'): number {
  const one = sh * (1080 / (slide === 'square' ? 1080 : 1350));
  return clamp(Math.round(sw / one), 2, 10);
}

/** How much a crop enlarges the source to reach the output size (above 1 means the result is softer). */
export const upscaleFactor = (crop: Rect, outW: number) => outW / crop.w;

/**
 * Wraps text into lines no wider than `max`, measured by `measure`. Line breaks typed by the person are kept.
 * A word longer than a whole line is broken between characters, so nothing runs off the edge.
 */
export function wrapText(text: string, max: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, '\n').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= max) { line = next; continue; }
      if (line) out.push(line);
      if (measure(word) <= max) { line = word; continue; }
      // Break a long word (a URL, a hashtag) into pieces that fit.
      let piece = '';
      for (const ch of Array.from(word)) {
        if (piece && measure(piece + ch) > max) { out.push(piece); piece = ch; } else piece += ch;
      }
      line = piece;
    }
    out.push(line);
  }
  // Leading and trailing empty lines add nothing but space.
  while (out.length && !out[0]) out.shift();
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

/**
 * The largest font size, from `max` down to `min`, at which the text wraps into at most `maxLines` lines that fit
 * `width`. `measureAt(size)` returns a measure function for that size.
 */
export function fitFontSize(text: string, width: number, maxLines: number, min: number, max: number, measureAt: (size: number) => (s: string) => number): { size: number; lines: string[] } {
  let size = max;
  for (; size > min; size = Math.max(min, Math.floor(size * 0.92))) {
    const lines = wrapText(text, width, measureAt(size));
    if (lines.length <= maxLines) return { size, lines };
  }
  return { size: min, lines: wrapText(text, width, measureAt(min)) };
}

export type TextCase = 'upper' | 'as-typed' | 'lower' | 'title';
export function applyCase(text: string, c: TextCase): string {
  if (c === 'upper') return text.toUpperCase();
  if (c === 'lower') return text.toLowerCase();
  if (c === 'title') return text.toLowerCase().replace(/(^|[\s\-"(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  return text;
}

// ---------- caption layout ----------

export type CaptionPosition = 'above' | 'below' | 'top' | 'bottom';
export interface CaptionLayout {
  /** Size of the finished image. */
  width: number; height: number;
  /** Where the original image is drawn. */
  imageY: number;
  /** The caption band. */
  band: Rect;
  /** Baseline-free text block: the top of the first line and the line height. */
  textTop: number; lineHeight: number;
}
/** Where the caption band and its lines go, for an image of w × h with `lines` lines of `fontSize` text. */
export function captionLayout(w: number, h: number, position: CaptionPosition, lines: number, fontSize: number, padding: number, lineGap = 1.25): CaptionLayout {
  const lineHeight = Math.round(fontSize * lineGap);
  const bandH = Math.round(Math.max(1, lines) * lineHeight + padding * 2);
  const bar = position === 'above' || position === 'below';
  const height = bar ? h + bandH : h;
  const imageY = position === 'above' ? bandH : 0;
  const bandY = position === 'above' || position === 'top' ? 0 : position === 'below' ? h : h - bandH;
  return { width: w, height, imageY, band: { x: 0, y: bandY, w, h: bandH }, textTop: bandY + padding, lineHeight };
}

// ---------- meta tags ----------

/** Escapes text for an HTML attribute value in double quotes. */
export const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface MetaInput { title: string; description: string; siteName: string; pageUrl: string; imageUrl: string; imageAlt: string; width: number; height: number }
/** The link-preview tags for a page's <head>: Open Graph, plus the X (Twitter) card. Empty values are left out. */
export function metaTags(m: MetaInput): string {
  const tags: [string, string, string][] = [
    ['property', 'og:type', 'website'],
    ['property', 'og:title', m.title.trim()],
    ['property', 'og:description', m.description.trim()],
    ['property', 'og:site_name', m.siteName.trim()],
    ['property', 'og:url', m.pageUrl.trim()],
    ['property', 'og:image', m.imageUrl.trim()],
    ['property', 'og:image:width', String(m.width)],
    ['property', 'og:image:height', String(m.height)],
    ['property', 'og:image:alt', m.imageAlt.trim()],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', m.title.trim()],
    ['name', 'twitter:description', m.description.trim()],
    ['name', 'twitter:image', m.imageUrl.trim()],
  ];
  return tags.filter(([, , v]) => v).map(([k, n, v]) => `<meta ${k}="${n}" content="${escapeAttr(v.replace(/\s+/g, ' '))}">`).join('\n');
}

/** A safe file name from a title: "Hello, World!" → "hello-world". */
export const slugName = (s: string, fallback = 'image') => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || fallback;

// ---------- colours ----------

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
