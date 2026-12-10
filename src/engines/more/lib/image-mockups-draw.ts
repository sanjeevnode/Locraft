// Batch image-mockups: frames, devices and backgrounds drawn with plain canvas shapes (no bundled artwork, no logos).
// Every scene is laid out in "1×" units; the caller scales the context for previews and 2× downloads.

export type Ctx = CanvasRenderingContext2D;
export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }
/** A picture to place: its natural size, and something drawImage can take (possibly a smaller copy for previews). */
export interface Shot extends Size { img: CanvasImageSource }
/** What draw functions need besides the context: the current scale (canvas shadows ignore the transform). */
export interface Env { ctx: Ctx; scale: number }

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---------- colours ----------

export function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const toHex = (rgb: number[]) => `#${rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = parseHex(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
/** WCAG contrast ratio between two colours (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Dark or light text, whichever reads better on this colour. */
export const inkOn = (hex: string) => (contrast(hex, '#ffffff') >= contrast(hex, '#1c1b20') ? '#ffffff' : '#1c1b20');
/** Mixes a colour toward white (amount > 0) or black (amount < 0). */
export function shade(hex: string, amount: number): string {
  const t = amount < 0 ? 0 : 255, p = Math.abs(amount);
  return toHex(parseHex(hex).map((c) => c + (t - c) * p));
}
export const mix = (a: string, b: string, t: number) => { const A = parseHex(a), B = parseHex(b); return toHex(A.map((c, i) => c + (B[i] - c) * t)); };

// ---------- backgrounds ----------

export interface Gradient { id: string; name: string; stops: string[]; angle: number }
export const GRADIENTS: Gradient[] = [
  { id: 'dusk', name: 'Dusk', stops: ['#6b5b8c', '#e89a7e'], angle: 135 },
  { id: 'sea', name: 'Sea', stops: ['#1f4e6b', '#4fa39b'], angle: 135 },
  { id: 'peach', name: 'Peach', stops: ['#ffd8a8', '#f89cb4'], angle: 135 },
  { id: 'mint', name: 'Mint', stops: ['#c6f1d9', '#7cc2e6'], angle: 135 },
  { id: 'lilac', name: 'Lilac', stops: ['#e2c6fb', '#8fc4fb'], angle: 135 },
  { id: 'sun', name: 'Sun', stops: ['#f7d56a', '#f79a7d'], angle: 135 },
  { id: 'forest', name: 'Forest', stops: ['#164b59', '#73b07f'], angle: 135 },
  { id: 'night', name: 'Night', stops: ['#1d1e26', '#44465a'], angle: 160 },
  { id: 'slate', name: 'Slate', stops: ['#e9ecf1', '#c3cad6'], angle: 160 },
];
export const gradientById = (id: string) => GRADIENTS.find((g) => g.id === id) ?? GRADIENTS[0];
/** A CSS-style linear-gradient line across a box: 0° points up, 90° points right, and the line reaches the far corners. */
export function gradientLine(w: number, h: number, angle: number): [number, number, number, number] {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a), dy = -Math.cos(a);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = w / 2, cy = h / 2;
  return [cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half];
}
/** The average colour of a gradient: used to pick a caption colour that reads on it. */
export const gradientMid = (g: Gradient) => mix(g.stops[0], g.stops[g.stops.length - 1], 0.5);

export type BgKind = 'none' | 'solid' | 'gradient' | 'image';
export interface Background { kind: BgKind; color: string; gradient: string; image?: Shot | null }
export const DEFAULT_BG: Background = { kind: 'gradient', color: '#e9e6ef', gradient: 'dusk' };

export function paintBackground(ctx: Ctx, w: number, h: number, bg: Background) {
  if (bg.kind === 'none') return;
  if (bg.kind === 'solid') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, w, h); return; }
  if (bg.kind === 'image' && bg.image) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    drawCover(ctx, bg.image, { x: 0, y: 0, w, h });
    return;
  }
  const g = gradientById(bg.gradient);
  const grad = ctx.createLinearGradient(...gradientLine(w, h, g.angle));
  g.stops.forEach((c, i) => grad.addColorStop(i / Math.max(1, g.stops.length - 1), c));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}
export const INK_DARK = '#1c1b20';
/**
 * Caption colour for a background: white or near-black, whichever has the better worst-case contrast
 * against every colour the text may sit on (both ends of a gradient).
 */
export function captionInk(bg: Background): string {
  if (bg.kind === 'none') return INK_DARK;
  if (bg.kind === 'image') return '#ffffff';
  const tones = bg.kind === 'solid' ? [bg.color] : gradientById(bg.gradient).stops;
  const worst = (ink: string) => Math.min(...tones.map((t) => contrast(ink, t)));
  return worst('#ffffff') >= worst(INK_DARK) ? '#ffffff' : INK_DARK;
}
/** The colour text sits on: for captions and contrast notes. */
export function backgroundTone(bg: Background): string {
  if (bg.kind === 'solid') return bg.color;
  if (bg.kind === 'gradient') return gradientMid(gradientById(bg.gradient));
  if (bg.kind === 'image') return '#555555';
  return '#ffffff';
}

// ---------- shapes ----------

export type Radii = number | [number, number, number, number];
/** A rounded rectangle path (corners: top-left, top-right, bottom-right, bottom-left), radii clamped to fit. */
export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: Radii) {
  const max = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = (typeof r === 'number' ? [r, r, r, r] : r).map((v) => clamp(v, 0, max));
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr); else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br); else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl); else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl); else ctx.lineTo(x, y);
  ctx.closePath();
}
export function circle(ctx: Ctx, cx: number, cy: number, r: number, fill: string) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
}
export function line(ctx: Ctx, pts: number[], color: string, width: number) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
}

/** Shadow settings for a strength from 0 to 100, in 1× units times `u`. */
export function shadowFor(strength: number, u: number) {
  const s = clamp(strength, 0, 100) / 100;
  return { blur: (12 + 78 * s) * u, y: (4 + 30 * s) * u, alpha: 0.12 + 0.33 * s };
}
/** Runs `fn` (which should fill a shape) with a drop shadow. Shadows are in device pixels, so they take env.scale. */
export function withShadow(env: Env, strength: number, u: number, fn: () => void) {
  const { ctx } = env;
  ctx.save();
  if (strength > 0) {
    const s = shadowFor(strength, u);
    ctx.shadowColor = `rgba(12, 10, 20, ${s.alpha.toFixed(3)})`;
    ctx.shadowBlur = s.blur * env.scale;
    ctx.shadowOffsetY = s.y * env.scale;
  }
  fn();
  ctx.restore();
}

// ---------- pictures ----------

/** The part of the source to show so it covers the box (centred crop). */
export function coverCrop(sw: number, sh: number, bw: number, bh: number): Rect {
  const s = Math.max(bw / sw, bh / sh);
  const w = bw / s, h = bh / s;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}
/** Where the whole source sits inside the box (letterboxed, centred). */
export function containRect(sw: number, sh: number, box: Rect): Rect {
  const s = Math.min(box.w / sw, box.h / sh);
  const w = sw * s, h = sh * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}
/** Source coordinates of a shot (it may be a smaller copy of the natural-size picture). */
function srcSize(s: Shot): Size {
  const img = s.img as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number };
  const w = Number(img.naturalWidth || img.videoWidth || img.width || s.w);
  const h = Number(img.naturalHeight || img.videoHeight || img.height || s.h);
  return { w, h };
}
export function drawCover(ctx: Ctx, shot: Shot, box: Rect) {
  const src = srcSize(shot);
  const c = coverCrop(src.w, src.h, box.w, box.h);
  ctx.drawImage(shot.img, c.x, c.y, c.w, c.h, box.x, box.y, box.w, box.h);
}
export type Fit = 'fill' | 'fit';
export function drawShot(ctx: Ctx, shot: Shot, box: Rect, fit: Fit, backdrop = '#000000') {
  if (fit === 'fill') { drawCover(ctx, shot, box); return; }
  ctx.fillStyle = backdrop; ctx.fillRect(box.x, box.y, box.w, box.h);
  const r = containRect(shot.w, shot.h, box);
  ctx.drawImage(shot.img, r.x, r.y, r.w, r.h);
}

// ---------- text ----------

export const UI_FONT = '"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
export const DISPLAY_FONT = '"Bricolage Grotesque", "Instrument Sans", system-ui, sans-serif';
/** Cuts text with "…" so it fits `max` (measure gives a width). */
export function ellipsize(text: string, max: number, measure: (s: string) => number): string {
  if (measure(text) <= max) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (measure(text.slice(0, mid) + '…') <= max) lo = mid; else hi = mid - 1; }
  return lo ? `${text.slice(0, lo).trimEnd()}…` : '';
}
/** Splits text into at most `maxLines` lines that fit `max`; the last line gets "…" when something is left over. */
export function wrapText(text: string, max: number, measure: (s: string) => number, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (measure(next) <= max || !cur) { cur = next; continue; }
    lines.push(cur);
    cur = words[i];
    if (lines.length === maxLines) { cur = ''; lines[maxLines - 1] = ellipsize(`${lines[maxLines - 1]} ${words.slice(i).join(' ')}`, max, measure); break; }
  }
  if (cur) lines.push(cur);
  return lines.map((l) => ellipsize(l, max, measure));
}

// ---------- output size ----------

/** Largest side and area a browser canvas handles reliably. */
export const MAX_SIDE = 12000;
export const MAX_AREA = 50_000_000;
/** The scale actually used for a download: the one asked for, or less when the result would be too large. */
export function safeScale(w: number, h: number, wanted: number): number {
  const bySide = MAX_SIDE / Math.max(w, h);
  const byArea = Math.sqrt(MAX_AREA / Math.max(1, w * h));
  return Math.min(wanted, bySide, byArea);
}

// ---------- shared window pieces ----------

/** How big window chrome is drawn for a picture of this width: a 1280 px wide screenshot gets 1. */
export const unitFor = (w: number) => clamp(w / 1280, 0.5, 4);

export type Theme = 'light' | 'dark';
export type Dots = 'colour' | 'grey' | 'none';
export const DOT_COLOURS = ['#ff5f57', '#febc2e', '#28c840'];
/** Three round window buttons, left to right from (x, cy). Returns the x after the last one. */
export function windowDots(ctx: Ctx, x: number, cy: number, u: number, style: Dots, theme: Theme): number {
  if (style === 'none') return x;
  const r = 6 * u, gap = 20 * u;
  for (let i = 0; i < 3; i++) {
    const cx = x + r + i * gap;
    circle(ctx, cx, cy, r, style === 'colour' ? DOT_COLOURS[i] : theme === 'dark' ? '#5a5a62' : '#cfcfd4');
    if (style === 'colour') { ctx.lineWidth = 0.75 * u; ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.beginPath(); ctx.arc(cx, cy, r - 0.4 * u, 0, Math.PI * 2); ctx.stroke(); }
  }
  return x + 2 * r + 2 * gap;
}

// ============================================================================================
// Browser window
// ============================================================================================

export interface BrowserOptions {
  theme: Theme; tabs: boolean; title: string; url: string; dots: Dots;
  radius: number; shadow: number; padding: number; bg: Background;
}
export function browserLayout(shot: Size, o: Pick<BrowserOptions, 'tabs' | 'padding'>) {
  const u = unitFor(shot.w);
  const tabH = o.tabs ? 40 * u : 0, barH = 48 * u, pad = o.padding * u;
  const win: Rect = { x: pad, y: pad, w: shot.w, h: shot.h + tabH + barH };
  return { u, tabH, barH, pad, win, content: { x: pad, y: pad + tabH + barH, w: shot.w, h: shot.h }, w: shot.w + 2 * pad, h: win.h + 2 * pad };
}
const BROWSER = {
  light: { strip: '#dfe1e6', bar: '#ffffff', field: '#eff1f4', ink: '#202124', muted: '#5f6368', line: '#d5d7db' },
  dark: { strip: '#1f2023', bar: '#35363a', field: '#202124', ink: '#e8eaed', muted: '#9aa0a6', line: '#2b2c30' },
};
export function drawBrowser(env: Env, shot: Shot, o: BrowserOptions) {
  const { ctx } = env;
  const L = browserLayout(shot, o);
  const { u, win } = L;
  const c = BROWSER[o.theme];
  const r = o.radius * u;
  paintBackground(ctx, L.w, L.h, o.bg);
  withShadow(env, o.shadow, u, () => { roundRect(ctx, win.x, win.y, win.w, win.h, r); ctx.fillStyle = c.bar; ctx.fill(); });
  ctx.save();
  roundRect(ctx, win.x, win.y, win.w, win.h, r);
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(L.content.x, L.content.y, L.content.w, L.content.h);
  drawShot(ctx, shot, L.content, 'fill');
  const font = (size: number, weight = 500) => `${weight} ${size * u}px ${UI_FONT}`;
  const measure = (s: string) => ctx.measureText(s).width;
  let y = win.y;
  let x = win.x + 16 * u;
  if (o.tabs) {
    ctx.fillStyle = c.strip; ctx.fillRect(win.x, y, win.w, L.tabH);
    x = windowDots(ctx, x, y + L.tabH / 2, u, o.dots, o.theme) + (o.dots === 'none' ? 0 : 20 * u);
    // The open tab: rounded top corners, joined to the toolbar.
    const tw = Math.min(240 * u, win.w - (x - win.x) - 60 * u);
    if (tw > 60 * u) {
      roundRect(ctx, x, y + 8 * u, tw, L.tabH - 8 * u, [10 * u, 10 * u, 0, 0]);
      ctx.fillStyle = c.bar; ctx.fill();
      // A plain round "page" mark instead of a site's own icon.
      circle(ctx, x + 18 * u, y + 8 * u + (L.tabH - 8 * u) / 2, 6 * u, o.theme === 'dark' ? '#5f6368' : '#c4c7cc');
      ctx.font = font(12.5); ctx.fillStyle = c.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillText(ellipsize(o.title || 'New tab', tw - 64 * u, measure), x + 32 * u, y + 8 * u + (L.tabH - 8 * u) / 2);
      const cx = x + tw - 18 * u, cy = y + 8 * u + (L.tabH - 8 * u) / 2, k = 4 * u;
      line(ctx, [cx - k, cy - k, cx + k, cy + k], c.muted, 1.4 * u);
      line(ctx, [cx + k, cy - k, cx - k, cy + k], c.muted, 1.4 * u);
      const px = x + tw + 20 * u, py = y + L.tabH / 2 + 4 * u, p = 6 * u;
      if (px + p < win.x + win.w - 8 * u) { line(ctx, [px - p, py, px + p, py], c.muted, 1.5 * u); line(ctx, [px, py - p, px, py + p], c.muted, 1.5 * u); }
    }
    y += L.tabH;
    x = win.x + 16 * u;
  }
  // The toolbar: back, forward, reload, the address field and a menu.
  ctx.fillStyle = c.bar; ctx.fillRect(win.x, y, win.w, L.barH);
  ctx.fillStyle = c.line; ctx.fillRect(win.x, y + L.barH - Math.max(1, u), win.w, Math.max(1, u));
  const cy = y + L.barH / 2;
  if (!o.tabs) x = windowDots(ctx, x, cy, u, o.dots, o.theme) + (o.dots === 'none' ? 0 : 20 * u);
  const a = 6 * u, sw = 1.6 * u;
  const room = win.w - (x - win.x);
  if (room > 240 * u) {
    line(ctx, [x + a, cy - a, x, cy, x + a, cy + a], c.muted, sw); line(ctx, [x, cy, x + 2 * a, cy], c.muted, sw); x += 32 * u;
    line(ctx, [x + a, cy - a, x + 2 * a, cy, x + a, cy + a], c.muted, sw); line(ctx, [x, cy, x + 2 * a, cy], c.muted, sw); x += 32 * u;
    ctx.beginPath(); ctx.arc(x + a, cy, a, -Math.PI * 0.35, Math.PI * 1.45); ctx.strokeStyle = c.muted; ctx.lineWidth = sw; ctx.lineCap = 'round'; ctx.stroke();
    line(ctx, [x + a + a * 0.55, cy - a * 1.35, x + a + a * 0.95, cy - a * 0.75, x + a + a * 0.25, cy - a * 0.55], c.muted, sw);
    x += 32 * u;
  }
  const right = win.x + win.w - 40 * u;
  const fh = 32 * u, fw = Math.max(40 * u, right - x - 8 * u);
  roundRect(ctx, x, cy - fh / 2, fw, fh, fh / 2);
  ctx.fillStyle = c.field; ctx.fill();
  // A small padlock: a rounded body and a loop.
  const lx = x + 16 * u, ly = cy + 1 * u;
  roundRect(ctx, lx - 4.5 * u, ly - 2 * u, 9 * u, 7 * u, 1.5 * u); ctx.fillStyle = c.muted; ctx.fill();
  ctx.beginPath(); ctx.arc(lx, ly - 2 * u, 3 * u, Math.PI, 0); ctx.strokeStyle = c.muted; ctx.lineWidth = 1.4 * u; ctx.stroke();
  ctx.font = font(13.5, 450); ctx.fillStyle = c.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText(ellipsize(o.url, fw - 44 * u, measure), x + 32 * u, cy + 0.5 * u);
  const mx = win.x + win.w - 22 * u;
  for (let i = -1; i <= 1; i++) circle(ctx, mx, cy + i * 5 * u, 1.6 * u, c.muted);
  ctx.restore();
  // A hairline around the window so light windows stand apart from light backgrounds.
  roundRect(ctx, win.x + 0.5 * u, win.y + 0.5 * u, win.w - u, win.h - u, Math.max(0, r - 0.5 * u));
  ctx.strokeStyle = o.theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.1)'; ctx.lineWidth = u; ctx.stroke();
}

// ============================================================================================
// macOS-style and Windows 11-style windows
// ============================================================================================

export interface WindowOptions { theme: Theme; title: string; radius: number; shadow: number; padding: number; bg: Background; dots: Dots }
export function windowLayout(shot: Size, padding: number, bar = 40) {
  const u = unitFor(shot.w);
  const barH = bar * u, pad = padding * u;
  return { u, barH, pad, win: { x: pad, y: pad, w: shot.w, h: shot.h + barH } as Rect, content: { x: pad, y: pad + barH, w: shot.w, h: shot.h } as Rect, w: shot.w + 2 * pad, h: shot.h + barH + 2 * pad };
}
const MAC = { light: { bar: '#f2f1f4', ink: '#3b3a40', line: '#dcdbe0' }, dark: { bar: '#2c2b31', ink: '#d9d8de', line: '#18181b' } };
export function drawMacWindow(env: Env, shot: Shot, o: WindowOptions) {
  const { ctx } = env;
  const L = windowLayout(shot, o.padding, 40);
  const { u, win } = L;
  const c = MAC[o.theme];
  const r = o.radius * u;
  paintBackground(ctx, L.w, L.h, o.bg);
  withShadow(env, o.shadow, u, () => { roundRect(ctx, win.x, win.y, win.w, win.h, r); ctx.fillStyle = c.bar; ctx.fill(); });
  ctx.save();
  roundRect(ctx, win.x, win.y, win.w, win.h, r); ctx.clip();
  drawShot(ctx, shot, L.content, 'fill');
  ctx.fillStyle = c.bar; ctx.fillRect(win.x, win.y, win.w, L.barH);
  ctx.fillStyle = c.line; ctx.fillRect(win.x, win.y + L.barH - Math.max(1, u), win.w, Math.max(1, u));
  const after = windowDots(ctx, win.x + 14 * u, win.y + L.barH / 2, u, o.dots, o.theme);
  if (o.title) {
    ctx.font = `600 ${13 * u}px ${UI_FONT}`; ctx.fillStyle = c.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const room = win.w - 2 * Math.max(after - win.x + 12 * u, 16 * u);
    if (room > 20 * u) ctx.fillText(ellipsize(o.title, room, (s) => ctx.measureText(s).width), win.x + win.w / 2, win.y + L.barH / 2 + 0.5 * u);
  }
  ctx.restore();
  roundRect(ctx, win.x + 0.5 * u, win.y + 0.5 * u, win.w - u, win.h - u, Math.max(0, r - 0.5 * u));
  ctx.strokeStyle = o.theme === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)'; ctx.lineWidth = u; ctx.stroke();
}

const WIN = { light: { bar: '#f3f3f3', ink: '#1b1b1b', line: '#e1e1e1' }, dark: { bar: '#202020', ink: '#f3f3f3', line: '#2d2d2d' } };
/** Minimise, maximise and close, drawn as thin lines in three 46-unit buttons at the right of the title bar. */
export function windowsGlyphs(ctx: Ctx, right: number, cy: number, u: number, ink: string) {
  const bw = 46 * u, k = 5 * u, sw = Math.max(1, u);
  const centres = [right - bw * 2.5, right - bw * 1.5, right - bw * 0.5];
  line(ctx, [centres[0] - k, cy, centres[0] + k, cy], ink, sw);
  roundRect(ctx, centres[1] - k, cy - k, 2 * k, 2 * k, 1.5 * u); ctx.strokeStyle = ink; ctx.lineWidth = sw; ctx.stroke();
  line(ctx, [centres[2] - k, cy - k, centres[2] + k, cy + k], ink, sw);
  line(ctx, [centres[2] + k, cy - k, centres[2] - k, cy + k], ink, sw);
  return centres;
}
export function drawWindowsWindow(env: Env, shot: Shot, o: WindowOptions) {
  const { ctx } = env;
  const L = windowLayout(shot, o.padding, 40);
  const { u, win } = L;
  const c = WIN[o.theme];
  const r = o.radius * u;
  paintBackground(ctx, L.w, L.h, o.bg);
  withShadow(env, o.shadow, u, () => { roundRect(ctx, win.x, win.y, win.w, win.h, r); ctx.fillStyle = c.bar; ctx.fill(); });
  ctx.save();
  roundRect(ctx, win.x, win.y, win.w, win.h, r); ctx.clip();
  drawShot(ctx, shot, L.content, 'fill');
  ctx.fillStyle = c.bar; ctx.fillRect(win.x, win.y, win.w, L.barH);
  const glyphs = win.w > 180 * u;
  if (glyphs) windowsGlyphs(ctx, win.x + win.w, win.y + L.barH / 2, u, c.ink);
  if (o.title) {
    ctx.font = `400 ${12.5 * u}px ${UI_FONT}`; ctx.fillStyle = c.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const room = win.w - 16 * u - (glyphs ? 150 * u : 16 * u);
    if (room > 20 * u) ctx.fillText(ellipsize(o.title, room, (s) => ctx.measureText(s).width), win.x + 16 * u, win.y + L.barH / 2 + 0.5 * u);
  }
  ctx.restore();
  roundRect(ctx, win.x + 0.5 * u, win.y + 0.5 * u, win.w - u, win.h - u, Math.max(0, r - 0.5 * u));
  ctx.strokeStyle = o.theme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.16)'; ctx.lineWidth = u; ctx.stroke();
}

// ============================================================================================
// Phones and tablets: a slab with a screen, a camera and side buttons
// ============================================================================================

export type Camera = 'notch' | 'island' | 'dot' | 'none';
export type Orientation = 'portrait' | 'landscape';
export interface SlabSpec { screenW: number; screenH: number; bezel: number; outerR: number; screenR: number; button: number }
export const PHONE: SlabSpec = { screenW: 600, screenH: 1300, bezel: 22, outerR: 92, screenR: 72, button: 6 };
export const TABLET: SlabSpec = { screenW: 820, screenH: 1180, bezel: 36, outerR: 56, screenR: 24, button: 5 };
export interface SlabOptions {
  color: string; camera: Camera; buttons: boolean; orientation: Orientation; fit: Fit;
  shadow: number; padding: number; bg: Background;
}
/** Device body size (portrait), the margin side buttons need on every side, and the output size. */
export function slabLayout(spec: SlabSpec, o: Pick<SlabOptions, 'buttons' | 'orientation' | 'padding'>) {
  const bodyW = spec.screenW + 2 * spec.bezel, bodyH = spec.screenH + 2 * spec.bezel;
  const m = o.buttons ? spec.button : 0;
  const devW = bodyW + 2 * m, devH = bodyH + 2 * m;
  const land = o.orientation === 'landscape';
  const pad = o.padding;
  const w = (land ? devH : devW) + 2 * pad, h = (land ? devW : devH) + 2 * pad;
  // Portrait point (x, y) lands at (y, devW - x) in landscape. The screen and body in output coordinates (upright):
  const sx = m + spec.bezel, sy = m + spec.bezel;
  const screen: Rect = land
    ? { x: pad + sy, y: pad + (devW - sx - spec.screenW), w: spec.screenH, h: spec.screenW }
    : { x: pad + sx, y: pad + sy, w: spec.screenW, h: spec.screenH };
  const body: Rect = land ? { x: pad + m, y: pad + m, w: bodyH, h: bodyW } : { x: pad + m, y: pad + m, w: bodyW, h: bodyH };
  return { bodyW, bodyH, m, devW, devH, pad, w, h, screen, body, land };
}
/** Side buttons on a phone (left: action, volume up, volume down; right: power) as [side, top, length]. */
const PHONE_BUTTONS: ['l' | 'r', number, number][] = [['l', 230, 60], ['l', 330, 104], ['l', 456, 104], ['r', 380, 160]];
const TABLET_BUTTONS: ['l' | 'r' | 't', number, number][] = [['t', 680, 90], ['r', 120, 70], ['r', 210, 70]];

export function drawSlab(env: Env, shot: Shot, spec: SlabSpec, o: SlabOptions, kind: 'phone' | 'tablet') {
  const { ctx } = env;
  const L = slabLayout(spec, o);
  paintBackground(ctx, L.w, L.h, o.bg);
  const u = 1;
  const rim = shade(o.color, luminance(o.color) > 0.4 ? -0.18 : 0.22);
  // Draw the device upright in portrait coordinates, turned for landscape.
  const inDevice = (fn: () => void) => {
    ctx.save();
    ctx.translate(L.pad, L.pad);
    if (L.land) { ctx.translate(0, L.devW); ctx.rotate(-Math.PI / 2); }
    fn();
    ctx.restore();
  };
  const bx = L.m, by = L.m;
  inDevice(() => {
    if (o.buttons) {
      const list = kind === 'phone' ? PHONE_BUTTONS : TABLET_BUTTONS;
      ctx.fillStyle = rim;
      for (const [side, top, len] of list) {
        if (side === 't') roundRect(ctx, bx + top, 0, len, spec.button + 2, [3, 3, 0, 0]);
        else if (side === 'l') roundRect(ctx, 0, by + top, spec.button + 2, len, [3, 0, 0, 3]);
        else roundRect(ctx, bx + L.bodyW - 2, by + top, spec.button + 2, len, [0, 3, 3, 0]);
        ctx.fill();
      }
    }
  });
  // The body with its shadow (in output coordinates for an upright shadow).
  const body = L.body;
  withShadow(env, o.shadow, u, () => { roundRect(ctx, body.x, body.y, body.w, body.h, spec.outerR); ctx.fillStyle = o.color; ctx.fill(); });
  // A rim: a slightly lighter or darker edge, then the black glass around the screen.
  roundRect(ctx, body.x + 1.5, body.y + 1.5, body.w - 3, body.h - 3, spec.outerR - 1.5); ctx.strokeStyle = rim; ctx.lineWidth = 3; ctx.stroke();
  const glass = 5;
  roundRect(ctx, body.x + glass, body.y + glass, body.w - 2 * glass, body.h - 2 * glass, spec.outerR - glass); ctx.fillStyle = '#0b0b0d'; ctx.fill();
  // The screen.
  ctx.save();
  roundRect(ctx, L.screen.x, L.screen.y, L.screen.w, L.screen.h, spec.screenR); ctx.clip();
  drawShot(ctx, shot, L.screen, o.fit, '#000000');
  ctx.restore();
  // The camera, upright in device coordinates.
  inDevice(() => {
    const cx = bx + L.bodyW / 2, top = by + spec.bezel;
    if (o.camera === 'notch') {
      const nw = 220, nh = 44;
      roundRect(ctx, cx - nw / 2, top - 1, nw, nh + 1, [0, 0, 24, 24]); ctx.fillStyle = '#0b0b0d'; ctx.fill();
      circle(ctx, cx + 52, top + nh / 2 - 2, 9, '#1d2230'); circle(ctx, cx + 52, top + nh / 2 - 2, 4, '#2f3a55');
    } else if (o.camera === 'island') {
      roundRect(ctx, cx - 92, top + 22, 184, 54, 27); ctx.fillStyle = '#000000'; ctx.fill();
      circle(ctx, cx + 58, top + 49, 10, '#141824'); circle(ctx, cx + 58, top + 49, 4.5, '#28324a');
    } else if (o.camera === 'dot' && kind === 'tablet') {
      circle(ctx, cx, by + spec.bezel / 2 + 1, 6, '#1b1e26'); circle(ctx, cx, by + spec.bezel / 2 + 1, 2.5, '#33405e');
    } else if (o.camera === 'dot') {
      circle(ctx, cx, top + 34, 13, '#000000'); circle(ctx, cx, top + 34, 5, '#1d2433');
    }
  });
}

// ============================================================================================
// Laptop: a lid with a screen, and a base
// ============================================================================================

export interface LaptopOptions { color: string; fit: Fit; shadow: number; padding: number; bg: Background; camera: boolean }
export const LAPTOP = { screenW: 1440, screenH: 900, side: 26, top: 34, bottom: 36, baseH: 30, overhang: 0.085 };
export function laptopLayout(o: Pick<LaptopOptions, 'padding'>) {
  const S = LAPTOP;
  const lidW = S.screenW + 2 * S.side, lidH = S.screenH + S.top + S.bottom;
  const baseW = Math.round(lidW * (1 + 2 * S.overhang));
  const pad = o.padding;
  const w = baseW + 2 * pad, h = lidH + S.baseH + 2 * pad;
  const lid: Rect = { x: pad + (baseW - lidW) / 2, y: pad, w: lidW, h: lidH };
  const screen: Rect = { x: lid.x + S.side, y: lid.y + S.top, w: S.screenW, h: S.screenH };
  const base: Rect = { x: pad, y: pad + lidH, w: baseW, h: S.baseH };
  return { lidW, lidH, baseW, pad, w, h, lid, screen, base };
}
export function drawLaptop(env: Env, shot: Shot, o: LaptopOptions) {
  const { ctx } = env;
  const L = laptopLayout(o);
  paintBackground(ctx, L.w, L.h, o.bg);
  const edge = shade(o.color, luminance(o.color) > 0.4 ? -0.2 : 0.18);
  withShadow(env, o.shadow, 1, () => {
    roundRect(ctx, L.lid.x, L.lid.y, L.lid.w, L.lid.h, [30, 30, 6, 6]); ctx.fillStyle = o.color; ctx.fill();
    roundRect(ctx, L.base.x, L.base.y, L.base.w, L.base.h, [4, 4, 22, 22]); ctx.fill();
  });
  // Lid: a thin outer edge in the body colour, then the black bezel.
  roundRect(ctx, L.lid.x + 5, L.lid.y + 5, L.lid.w - 10, L.lid.h - 10, [26, 26, 3, 3]); ctx.fillStyle = '#0c0c0e'; ctx.fill();
  ctx.save();
  roundRect(ctx, L.screen.x, L.screen.y, L.screen.w, L.screen.h, 4); ctx.clip();
  drawShot(ctx, shot, L.screen, o.fit, '#000000');
  ctx.restore();
  if (o.camera) { circle(ctx, L.lid.x + L.lid.w / 2, L.lid.y + LAPTOP.top / 2 + 2, 5, '#1b1e26'); circle(ctx, L.lid.x + L.lid.w / 2, L.lid.y + LAPTOP.top / 2 + 2, 2, '#33405e'); }
  // Base: a lit top edge, a darker front and a finger groove in the middle.
  const b = L.base;
  const grad = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  grad.addColorStop(0, shade(o.color, 0.25)); grad.addColorStop(0.3, o.color); grad.addColorStop(1, edge);
  roundRect(ctx, b.x, b.y, b.w, b.h, [4, 4, 22, 22]); ctx.fillStyle = grad; ctx.fill();
  ctx.fillStyle = shade(o.color, -0.12); ctx.fillRect(b.x + 8, b.y + 9, b.w - 16, 1.5);
  roundRect(ctx, b.x + b.w / 2 - 120, b.y, 240, 12, [0, 0, 10, 10]); ctx.fillStyle = edge; ctx.fill();
}

// ============================================================================================
// Screenshot Beautifier
// ============================================================================================

export interface Aspect { id: string; label: string; ratio?: number; size?: Size }
export const ASPECTS: Aspect[] = [
  { id: 'auto', label: 'Auto' },
  { id: '16:9', label: 'Wide 16:9', ratio: 16 / 9 },
  { id: '4:3', label: 'Classic 4:3', ratio: 4 / 3 },
  { id: '1:1', label: 'Square 1:1', ratio: 1 },
  { id: 'post', label: 'Square post (1080 × 1080)', size: { w: 1080, h: 1080 } },
  { id: 'portrait', label: 'Portrait post (1080 × 1350)', size: { w: 1080, h: 1350 } },
  { id: 'story', label: 'Story (1080 × 1920)', size: { w: 1080, h: 1920 } },
  { id: 'link', label: 'Link preview (1200 × 630)', size: { w: 1200, h: 630 } },
  { id: 'banner', label: 'Banner (1500 × 500)', size: { w: 1500, h: 500 } },
];
export type Bar = 'none' | 'light' | 'dark';
export interface BeautyOptions {
  bg: Background; padding: number; radius: number; shadow: number; inset: number; bar: Bar;
  aspect: string; caption: string; captionAt: 'top' | 'bottom'; captionColor?: 'auto' | 'light' | 'dark';
}
/** Lays out the card (inset, bar, picture), the caption and the canvas. `measure` sizes caption text at the given font size. */
export function beautyLayout(shot: Size, o: BeautyOptions, measure?: (s: string, size: number) => number) {
  const u = unitFor(shot.w);
  const inset = o.inset * u, barH = o.bar === 'none' ? 0 : 36 * u, pad = o.padding * u;
  const card: Size = { w: shot.w + 2 * inset, h: shot.h + barH + 2 * inset };
  const capSize = 40 * u, capLine = capSize * 1.2, gap = 28 * u;
  const lines = o.caption.trim() ? wrapText(o.caption, Math.max(card.w, 320 * u), (s) => (measure ? measure(s, capSize) : s.length * capSize * 0.5), 2) : [];
  const capH = lines.length ? lines.length * capLine + gap : 0;
  const blockW = card.w, blockH = card.h + capH;
  let w = blockW + 2 * pad, h = blockH + 2 * pad;
  const a = ASPECTS.find((x) => x.id === o.aspect) ?? ASPECTS[0];
  const ratio = a.size ? a.size.w / a.size.h : a.ratio;
  if (ratio) { if (w / h < ratio) w = h * ratio; else h = w / ratio; }
  // Fixed sizes: the scene is drawn scaled by k so the canvas is exactly that size.
  const k = a.size ? a.size.w / w : 1;
  const out: Size = a.size ? { ...a.size } : { w: Math.round(w), h: Math.round(h) };
  const bx = (w - blockW) / 2, by = (h - blockH) / 2;
  const cardRect: Rect = { x: bx, y: by + (o.captionAt === 'top' ? capH : 0), w: card.w, h: card.h };
  const shotRect: Rect = { x: cardRect.x + inset, y: cardRect.y + inset + barH, w: shot.w, h: shot.h };
  const capY = o.captionAt === 'top' ? by : by + card.h + gap;
  return { u, inset, barH, pad, scene: { w, h }, k, out, card: cardRect, shot: shotRect, lines, capSize, capLine, capY, cx: w / 2 };
}
export function drawBeauty(env: Env, shot: Shot, o: BeautyOptions) {
  const { ctx } = env;
  ctx.font = `650 ${40}px ${DISPLAY_FONT}`;
  const measure = (s: string, size: number) => { ctx.font = `650 ${size}px ${DISPLAY_FONT}`; return ctx.measureText(s).width; };
  const L = beautyLayout(shot, o, measure);
  ctx.save();
  ctx.scale(L.k, L.k);
  const sub: Env = { ctx, scale: env.scale * L.k };
  paintBackground(ctx, L.scene.w, L.scene.h, o.bg);
  const u = L.u, r = o.radius * u;
  const innerR = Math.max(0, r - L.inset * 0.6);
  const inner: Rect = { x: L.shot.x, y: L.shot.y - L.barH, w: L.shot.w, h: L.shot.h + L.barH };
  if (L.inset > 0) {
    roundRect(ctx, L.card.x, L.card.y, L.card.w, L.card.h, r);
    ctx.fillStyle = 'rgba(255,255,255,0.34)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = u; ctx.stroke();
  }
  const rr = L.inset > 0 ? innerR : r;
  withShadow(sub, o.shadow, u, () => { roundRect(ctx, inner.x, inner.y, inner.w, inner.h, rr); ctx.fillStyle = o.bar === 'dark' ? '#2c2b31' : '#ffffff'; ctx.fill(); });
  ctx.save();
  roundRect(ctx, inner.x, inner.y, inner.w, inner.h, rr); ctx.clip();
  drawShot(ctx, shot, L.shot, 'fill');
  if (L.barH) {
    const c = MAC[o.bar === 'dark' ? 'dark' : 'light'];
    ctx.fillStyle = c.bar; ctx.fillRect(inner.x, inner.y, inner.w, L.barH);
    windowDots(ctx, inner.x + 14 * u, inner.y + L.barH / 2, u * 0.9, 'colour', o.bar === 'dark' ? 'dark' : 'light');
  }
  ctx.restore();
  if (L.lines.length) {
    const ink = o.captionColor === 'light' ? '#ffffff' : o.captionColor === 'dark' ? INK_DARK : captionInk(o.bg);
    ctx.font = `650 ${L.capSize}px ${DISPLAY_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = ink;
    // A soft halo keeps light text readable on busy pictures and mixed gradients.
    if (ink === '#ffffff' && o.bg.kind !== 'solid') { ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 10 * u * sub.scale; }
    L.lines.forEach((t, i) => ctx.fillText(t, L.cx, L.capY + i * L.capLine + (L.capLine - L.capSize) / 2));
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}
