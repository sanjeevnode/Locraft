// The Social Image Maker's and OG Image Maker's drawings: one function each that paints a whole design onto a canvas
// in output pixels. The preview calls it on a scaled canvas; the download calls it at full size.
import { contrast, keepInside } from './image-social';
import { drawContain, drawCover, drawLines, fillGradient, layoutText, type Align, type Drawable, type FontKey } from './image-social-draw';

export type Layout = 'middle' | 'bottom' | 'top' | 'split';
export const LAYOUTS: [Layout, string][] = [['middle', 'Middle'], ['bottom', 'Bottom'], ['top', 'Top'], ['split', 'Split']];
/** The alignment each layout starts with. */
export const LAYOUT_ALIGN: Record<Layout, Align> = { middle: 'center', bottom: 'left', top: 'left', split: 'left' };

export interface Design {
  layout: Layout;
  bg: 'color' | 'gradient' | 'photo';
  color1: string;
  color2: string;
  angle: string;
  fit: 'fill' | 'fit';
  dim: number;
  headline: string;
  subtitle: string;
  headFont: FontKey;
  subFont: FontKey;
  /** Text sizes in percent of the image's size (the square root of its area). */
  headSize: number;
  subSize: number;
  color: string;
  align: Align;
  logoSize: number;
}

export interface Assets { photo: Drawable | null; logo: Drawable | null; fx?: number; fy?: number }

const dims = (s: Drawable) => (s instanceof HTMLImageElement ? { w: s.naturalWidth, h: s.naturalHeight } : { w: s.width, h: s.height });

/** Paints the design. Returns true when the text had to be made smaller than asked so that it fits. */
export function drawSocial(ctx: CanvasRenderingContext2D, W: number, H: number, d: Design, a: Assets): { shrunk: boolean } {
  const short = Math.min(W, H);
  const base = Math.sqrt(W * H);
  const m = Math.round(short * 0.08);
  const split = d.layout === 'split';
  const wide = W >= H;
  // In the split layout the text sits on a plain panel and the background fills the other part.
  const panel = split ? (wide ? { x: 0, y: 0, w: Math.round(W * 0.5), h: H } : { x: 0, y: Math.round(H * 0.55), w: W, h: H - Math.round(H * 0.55) }) : null;
  const art = split ? (wide ? { x: panel!.w, y: 0, w: W - panel!.w, h: H } : { x: 0, y: 0, w: W, h: Math.round(H * 0.55) }) : { x: 0, y: 0, w: W, h: H };

  ctx.save();
  ctx.fillStyle = d.color1;
  ctx.fillRect(0, 0, W, H);
  const photo = d.bg === 'photo' && a.photo ? a.photo : null;
  if (photo) {
    if (d.fit === 'fill') drawCover(ctx, photo, art, a.fx ?? 0.5, a.fy ?? 0.5);
    else { ctx.fillStyle = d.color2; ctx.fillRect(art.x, art.y, art.w, art.h); drawContain(ctx, photo, art); }
    if (d.dim > 0) { ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.9, d.dim / 100)})`; ctx.fillRect(art.x, art.y, art.w, art.h); }
  } else if (d.bg === 'gradient' || (d.bg === 'photo' && !a.photo)) {
    fillGradient(ctx, art, d.color1, d.color2, Number(d.angle) || 0);
  } else if (split) {
    ctx.fillStyle = d.color2;
    ctx.fillRect(art.x, art.y, art.w, art.h);
  }
  if (panel) { ctx.fillStyle = d.color1; ctx.fillRect(panel.x, panel.y, panel.w, panel.h); }
  ctx.restore();

  // The text block's box.
  const box = panel
    ? { x: panel.x + m, y: panel.y + m, w: panel.w - m * 2, h: panel.h - m * 2 }
    : { x: m, y: m, w: W - m * 2, h: H - m * 2 };
  // A ragged left or right edge reads better a little narrower than the whole width.
  const textW = d.layout === 'bottom' || d.layout === 'top' ? box.w * (d.align === 'center' ? 1 : 0.86) : box.w;
  const textX = d.align === 'right' ? box.x + box.w - textW : d.align === 'center' ? box.x + (box.w - textW) / 2 : box.x;

  // The logo: in the stack for Middle and Split, in a corner for Bottom (top) and Top (bottom).
  let logo: { w: number; h: number } | null = null;
  if (a.logo) {
    const { w, h } = dims(a.logo);
    const lh = Math.max(4, (base * d.logoSize) / 100);
    const lw = Math.min((w / h) * lh, box.w * 0.6);
    logo = { w: lw, h: (lw * h) / w };
  }
  const logoInStack = d.layout === 'middle' || d.layout === 'split';
  const avail = box.h - (logo && !logoInStack ? logo.h + m * 0.5 : 0);

  // Text sizes, made smaller step by step until the block fits its box.
  let k = 1, shrunk = false;
  let head = layoutText(ctx, d.headline, textW, { font: d.headFont, size: (base * d.headSize) / 100, color: d.color, lineGap: 1.08 });
  let sub = layoutText(ctx, d.subtitle, textW, { font: d.subFont, size: (base * d.subSize) / 100, color: d.color, lineGap: 1.3 });
  const gapOf = (hs: number) => (head.lines.length && sub.lines.length ? hs * 0.45 : 0);
  const stackH = () => head.height + gapOf(head.lineHeight) + sub.height + (logo && logoInStack ? logo.h * k + m * 0.4 : 0);
  for (let i = 0; i < 40 && stackH() > avail && (base * d.headSize * k) / 100 > 8; i++) {
    k *= 0.92; shrunk = true;
    head = layoutText(ctx, d.headline, textW, { font: d.headFont, size: (base * d.headSize * k) / 100, color: d.color, lineGap: 1.08 });
    sub = layoutText(ctx, d.subtitle, textW, { font: d.subFont, size: Math.max(6, (base * d.subSize * k) / 100), color: d.color, lineGap: 1.3 });
  }
  const total = stackH();
  let y = d.layout === 'bottom' ? box.y + box.h - total : d.layout === 'top' ? box.y : box.y + (box.h - total) / 2;
  if (d.layout === 'bottom' && logo) y = Math.max(y, box.y + logo.h + m * 0.5);

  const onPhoto = !!photo && !split;
  const lowContrast = onPhoto || contrast(d.color, d.color1) < 3;
  const logoX = (w: number) => (d.align === 'right' ? box.x + box.w - w : d.align === 'center' ? box.x + (box.w - w) / 2 : box.x);
  if (logo && a.logo) {
    const lw = logoInStack ? logo.w * k : logo.w, lh = logoInStack ? logo.h * k : logo.h;
    const ly = logoInStack ? y : d.layout === 'bottom' ? box.y : box.y + box.h - lh;
    ctx.drawImage(a.logo, logoX(lw), ly, lw, lh);
    if (logoInStack) y += lh + m * 0.4;
  }
  drawLines(ctx, head.lines, textX, y, textW, d.align, { font: d.headFont, size: head.lineHeight / 1.08, color: d.color, lineGap: 1.08 }, { shadow: onPhoto && lowContrast });
  y += head.height + gapOf(head.lineHeight);
  ctx.save();
  ctx.globalAlpha = 0.88;
  drawLines(ctx, sub.lines, textX, y, textW, d.align, { font: d.subFont, size: sub.lineHeight / 1.3, color: d.color, lineGap: 1.3 }, { shadow: onPhoto && lowContrast });
  ctx.restore();
  return { shrunk };
}

// ---------- OG images ----------

export type OgTemplate = 'classic' | 'bold' | 'card' | 'side';
export const OG_TEMPLATES: [OgTemplate, string][] = [['classic', 'Classic'], ['bold', 'Bold'], ['card', 'Card'], ['side', 'Side bar']];
export interface OgDesign { template: OgTemplate; theme: 'light' | 'dark'; accent: string; title: string; description: string; site: string; font: FontKey }

export const OG_W = 1200, OG_H = 630;
const THEME = {
  light: { bg: '#faf8f3', panel: '#ffffff', ink: '#1c1b19', muted: '#5f5b53', line: '#e4dfd4' },
  dark: { bg: '#15161a', panel: '#202228', ink: '#f4f2ec', muted: '#b1ada3', line: '#33363d' },
};

/** Paints a 1200 × 630 link preview. */
export function drawOg(ctx: CanvasRenderingContext2D, d: OgDesign, logo: Drawable | null): void {
  const t = THEME[d.theme];
  const W = OG_W, H = OG_H, m = 72;
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  let box = { x: m, y: m, w: W - m * 2, h: H - m * 2 };
  let titleColor = t.ink, mutedColor = t.muted;

  if (d.template === 'bold') {
    fillGradient(ctx, { x: 0, y: 0, w: W, h: H }, d.accent, d.theme === 'dark' ? '#000000' : shade(d.accent, -0.35), 35);
    const light = contrast('#ffffff', d.accent) >= contrast('#111111', d.accent);
    titleColor = light ? '#ffffff' : '#111111';
    mutedColor = light ? 'rgba(255, 255, 255, 0.82)' : 'rgba(17, 17, 17, 0.78)';
  } else if (d.template === 'card') {
    fillGradient(ctx, { x: 0, y: 0, w: W, h: H }, d.accent, shade(d.accent, d.theme === 'dark' ? -0.5 : 0.35), 120);
    const c = { x: 56, y: 56, w: W - 112, h: H - 112 };
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.18)'; ctx.shadowBlur = 32; ctx.shadowOffsetY = 8;
    ctx.fillStyle = t.panel;
    roundRect(ctx, c.x, c.y, c.w, c.h, 24);
    ctx.fill();
    ctx.restore();
    box = { x: c.x + 56, y: c.y + 52, w: c.w - 112, h: c.h - 104 };
  } else if (d.template === 'side') {
    ctx.fillStyle = d.accent;
    ctx.fillRect(0, 0, 24, H);
    box = { x: m + 24, y: m, w: W - m * 2 - 24, h: H - m * 2 };
  } else {
    ctx.fillStyle = d.accent;
    ctx.fillRect(m, m, 96, 8);
    box = { x: m, y: m + 40, w: W - m * 2, h: H - m * 2 - 40 };
  }

  // Footer: logo and site name on one line at the bottom of the box.
  const footH = 56;
  let fx = box.x;
  if (logo) {
    const { w, h } = dims(logo);
    const lh = footH, lw = Math.min((w / h) * lh, 240);
    ctx.drawImage(logo, fx, box.y + box.h - (lw * h) / w - (lh - (lw * h) / w) / 2, lw, (lw * h) / w);
    fx += lw + 20;
  }
  if (d.site.trim()) {
    const s = layoutText(ctx, d.site.trim(), box.x + box.w - fx, { font: 'sans', size: 28, color: mutedColor });
    drawLines(ctx, s.lines.slice(0, 1), fx, box.y + box.h - footH / 2 - s.lineHeight / 2, box.x + box.w - fx, 'left', { font: 'sans', size: 28, color: mutedColor });
  }

  // Title and description fill the rest, the title made smaller until it fits in three lines.
  const room = box.h - footH - 32;
  let size = 76, title = layoutText(ctx, d.title, box.w, { font: d.font, size, color: titleColor, lineGap: 1.1 });
  const desc = () => layoutText(ctx, d.description, box.w, { font: 'sans', size: Math.max(22, Math.round(size * 0.42)), color: mutedColor, lineGap: 1.35 });
  let dsc = desc();
  const fits = () => title.lines.length <= 3 && title.height + (dsc.lines.length ? 24 + Math.min(dsc.lines.length, 3) * dsc.lineHeight : 0) <= room;
  while (!fits() && size > 36) {
    size -= 4;
    title = layoutText(ctx, d.title, box.w, { font: d.font, size, color: titleColor, lineGap: 1.1 });
    dsc = desc();
  }
  const tLines = title.lines.slice(0, 3);
  const maxDesc = Math.max(0, Math.min(3, Math.floor((room - tLines.length * title.lineHeight - 24) / dsc.lineHeight)));
  const dLines = ellipsize(ctx, dsc.lines, maxDesc);
  drawLines(ctx, ellipsize(ctx, title.lines, 3), box.x, box.y, box.w, 'left', { font: d.font, size, color: titleColor, lineGap: 1.1 });
  if (dLines.length) drawLines(ctx, dLines, box.x, box.y + tLines.length * title.lineHeight + 24, box.w, 'left', { font: 'sans', size: dsc.lineHeight / 1.35, color: mutedColor, lineGap: 1.35 });
}

/** Keeps the first `n` lines, ending the last with "…" when text was cut. */
function ellipsize(ctx: CanvasRenderingContext2D, lines: string[], n: number): string[] {
  if (lines.length <= n) return lines;
  const out = lines.slice(0, n);
  if (n > 0) out[n - 1] = `${out[n - 1].replace(/[\s,.;:]*$/, '')}…`;
  void ctx;
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Lighter (amount above 0) or darker (below 0) version of a colour. */
export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount)));
  return `#${ch.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

// ---------- memes ----------

export interface MemeBox { id: string; text: string; cx: number; cy: number; anchor: 'top' | 'middle' | 'bottom' }
export interface MemeStyle { font: FontKey; size: number; color: string; outline: string; upper: boolean }
export interface MemeRect { id: string; x: number; y: number; w: number; h: number }

/** Paints the picture and its text boxes. Returns where each box's text landed, in canvas pixels, for dragging. */
export function drawMeme(ctx: CanvasRenderingContext2D, src: Drawable, W: number, H: number, boxes: MemeBox[], s: MemeStyle): MemeRect[] {
  ctx.drawImage(src, 0, 0, W, H);
  const width = W * 0.92;
  const want = Math.max(8, (Math.min(W, H * 1.2) * s.size) / 100);
  const out: MemeRect[] = [];
  for (const b of boxes) {
    const text = s.upper ? b.text.toUpperCase() : b.text;
    // Large at first, smaller until it fits in three lines.
    let size = want;
    let t = layoutText(ctx, text, width, { font: s.font, size, color: s.color, weight: 800, lineGap: 1.08 });
    while (t.lines.length > 3 && size > want * 0.45) {
      size *= 0.9;
      t = layoutText(ctx, text, width, { font: s.font, size, color: s.color, weight: 800, lineGap: 1.08 });
    }
    const h = Math.max(t.height, size * 1.08);
    const outlineWidth = Math.max(2, size * 0.16);
    // Measured before drawing, so text moved near a side is kept whole on the picture instead of running off it.
    let lw = 0;
    for (const l of t.lines) lw = Math.max(lw, ctx.measureText(l).width);
    const cx = keepInside(b.cx * W, lw / 2 + outlineWidth, W);
    const top = b.anchor === 'top' ? b.cy * H : b.anchor === 'bottom' ? b.cy * H - h : b.cy * H - h / 2;
    const y = Math.max(0, Math.min(H - h, top));
    drawLines(ctx, t.lines, cx - width / 2, y, width, 'center', { font: s.font, size, color: s.color, weight: 800, lineGap: 1.08 }, { outline: s.outline, outlineWidth });
    const bw = Math.max(lw, size * 2) + size * 0.4;
    out.push({ id: b.id, x: cx - bw / 2, y: y - size * 0.1, w: bw, h: h + size * 0.2 });
  }
  return out;
}
