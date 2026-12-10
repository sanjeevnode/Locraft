// Pure maths for the design-css batch: colours, gradients, shadows, radii, blobs, patterns and noise.
// No DOM here (unit tested). The hands-on generators in src/components/custom/more/ build their CSS from these.

// ---------- numbers and colours ----------

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** A number for CSS: at most 2 decimals, no trailing zeros, no "-0". */
export const n = (v: number, digits = 2) => {
  const r = Number(v.toFixed(digits));
  return String(Object.is(r, -0) ? 0 : r);
};
/** px for CSS: "0" stays bare, other lengths get "px". */
export const px = (v: number) => (Number(n(v)) === 0 ? '0' : `${n(v)}px`);

export interface Rgb { r: number; g: number; b: number }
const HEX6 = /^#?([0-9a-f]{6})$/i;
const HEX3 = /^#?([0-9a-f]{3})$/i;

/** "#3a7" or "#33aa77" (with or without #) as numbers; null when it is not a hex colour. */
export function parseHex(hex: string): Rgb | null {
  const t = hex.trim();
  const m3 = HEX3.exec(t);
  const full = m3 ? m3[1].split('').map((c) => c + c).join('') : HEX6.exec(t)?.[1];
  if (!full) return null;
  const v = parseInt(full, 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}
export const toHex = ({ r, g, b }: Rgb) => `#${[r, g, b].map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0')).join('')}`;
/** A normalised lower-case "#rrggbb", or the fallback for anything else. */
export const normHex = (hex: string, fallback = '#000000') => { const c = parseHex(hex); return c ? toHex(c) : fallback; };

/** A colour with opacity (0 to 1): the hex when it is opaque, rgb(r g b / a) otherwise. */
export function withAlpha(hex: string, alpha: number): string {
  const c = parseHex(hex) ?? { r: 0, g: 0, b: 0 };
  const a = clamp(alpha, 0, 1);
  if (a >= 1) return toHex(c);
  return `rgb(${c.r} ${c.g} ${c.b} / ${n(a, 2)})`;
}
/** The same in the older comma form, which canvas gradients and every browser accept. */
export function rgbaComma(hex: string, alpha = 1): string {
  const c = parseHex(hex) ?? { r: 0, g: 0, b: 0 };
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${n(clamp(alpha, 0, 1), 3)})`;
}

/** Lighter (amount > 0) or darker (amount < 0), by scaling each channel: -0.2 is 20% darker. */
export function shade(hex: string, amount: number): string {
  const c = parseHex(hex) ?? { r: 0, g: 0, b: 0 };
  const f = (v: number) => clamp(Math.round(v + v * amount), 0, 255);
  // Pure black cannot get lighter by scaling, so lift it towards white instead.
  if (amount > 0 && c.r + c.g + c.b < 30) return toHex({ r: c.r + 255 * amount * 0.5, g: c.g + 255 * amount * 0.5, b: c.b + 255 * amount * 0.5 });
  return toHex({ r: f(c.r), g: f(c.g), b: f(c.b) });
}
/** A straight mix of two colours, t from 0 (a) to 1 (b). */
export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a) ?? { r: 0, g: 0, b: 0 }, y = parseHex(b) ?? { r: 0, g: 0, b: 0 };
  const k = clamp(t, 0, 1);
  return toHex({ r: x.r + (y.r - x.r) * k, g: x.g + (y.g - x.g) * k, b: x.b + (y.b - x.b) * k });
}
/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const c = parseHex(hex) ?? { r: 0, g: 0, b: 0 };
  const lin = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}
/** WCAG contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Black or white text, whichever reads better on the colour. */
export const readableOn = (hex: string) => (contrast(hex, '#000000') >= contrast(hex, '#ffffff') ? '#000000' : '#ffffff');

// ---------- seeded random (repeatable shapes and tests) ----------

/** mulberry32: a small, fast generator; the same seed always gives the same numbers. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

// ---------- gradients ----------

export interface Stop { id: number; color: string; alpha: number; pos: number }
export type GradientType = 'linear' | 'radial' | 'conic';
export interface Gradient {
  type: GradientType;
  /** Linear: direction. Conic: where the turn starts. In degrees, 0 = up, clockwise. */
  angle: number;
  /** Radial: circle or ellipse. */
  shape: 'circle' | 'ellipse';
  /** Radial and conic: the centre, in % of the box. */
  x: number;
  y: number;
  stops: Stop[];
}

export const sortStops = (stops: Stop[]) => [...stops].sort((a, b) => a.pos - b.pos || a.id - b.id);

/**
 * The colour between two stops the way CSS mixes it: in premultiplied alpha, so a fade to a see-through stop
 * keeps the opaque stop's colour instead of passing through the other colour (CSS Images 4, "color stop" interpolation).
 */
export function lerpPremul(a: { color: string; alpha: number }, b: { color: string; alpha: number }, t: number): { color: string; alpha: number } {
  const x = parseHex(a.color) ?? { r: 0, g: 0, b: 0 }, y = parseHex(b.color) ?? { r: 0, g: 0, b: 0 };
  const k = clamp(t, 0, 1);
  const alpha = a.alpha + (b.alpha - a.alpha) * k;
  if (alpha <= 0) return { color: toHex(k < 0.5 ? x : y), alpha: 0 };
  const ch = (p: number, q: number) => (p * a.alpha + (q * b.alpha - p * a.alpha) * k) / alpha;
  return { color: toHex({ r: ch(x.r, y.r), g: ch(x.g, y.g), b: ch(x.b, y.b) }), alpha };
}

/** The colour at a position (0 to 100) between the stops, for a stop added by clicking the bar. */
export function colorAt(stops: Stop[], pos: number): { color: string; alpha: number } {
  const s = sortStops(stops);
  if (!s.length) return { color: '#000000', alpha: 1 };
  if (pos <= s[0].pos) return { color: s[0].color, alpha: s[0].alpha };
  for (let i = 1; i < s.length; i++) {
    if (pos <= s[i].pos) {
      const a = s[i - 1], b = s[i];
      const t = b.pos === a.pos ? 0 : (pos - a.pos) / (b.pos - a.pos);
      return lerpPremul(a, b, t);
    }
  }
  const last = s[s.length - 1];
  return { color: last.color, alpha: last.alpha };
}

const stopList = (stops: Stop[], unit = '%') => sortStops(stops).map((s) => `${withAlpha(s.color, s.alpha)} ${n(s.pos)}${unit}`).join(', ');

/** The CSS value: linear-gradient(…), radial-gradient(…) or conic-gradient(…). */
export function gradientCss(g: Gradient): string {
  const stops = stopList(g.stops);
  if (g.type === 'linear') return `linear-gradient(${n(g.angle)}deg, ${stops})`;
  const at = `at ${n(g.x)}% ${n(g.y)}%`;
  if (g.type === 'radial') return `radial-gradient(${g.shape} ${at}, ${stops})`;
  return `conic-gradient(from ${n(g.angle)}deg ${at}, ${stops})`;
}

/**
 * Where CSS puts a linear gradient's line in a w × h box: through the centre, at the angle, long enough that
 * the corners get the first and last colours (CSS Images 3, "gradient line").
 */
export function linearLine(angleDeg: number, w: number, h: number) {
  const a = (angleDeg * Math.PI) / 180;
  const len = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
  const dx = (Math.sin(a) * len) / 2, dy = (-Math.cos(a) * len) / 2;
  return { x0: w / 2 - dx, y0: h / 2 - dy, x1: w / 2 + dx, y1: h / 2 + dy, len };
}

/** The default radial size, farthest-corner: the distance from the centre to the farthest corner. */
export function farthestCorner(cx: number, cy: number, w: number, h: number) {
  const dx = Math.max(cx, w - cx), dy = Math.max(cy, h - cy);
  return { circle: Math.hypot(dx, dy), rx: dx * Math.SQRT2, ry: dy * Math.SQRT2 };
}

/** Minimal canvas surface the painters need (a real 2D context, or a test double). */
export interface Paint2D {
  fillStyle: unknown;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient;
  createConicGradient?: (start: number, x: number, y: number) => CanvasGradient;
  fillRect(x: number, y: number, w: number, h: number): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
}

/**
 * Canvas colour stops for the gradient. Canvas mixes colours without premultiplying alpha, CSS with it; where two
 * neighbouring stops differ in opacity, extra stops in between make the PNG match what the CSS shows.
 */
export function canvasStops(stops: Stop[]): [number, string][] {
  const s = sortStops(stops);
  const out: [number, string][] = [];
  for (let i = 0; i < s.length; i++) {
    const cur = s[i];
    out.push([clamp(cur.pos / 100, 0, 1), rgbaComma(cur.color, cur.alpha)]);
    const next = s[i + 1];
    if (!next || next.alpha === cur.alpha || next.pos <= cur.pos) continue;
    const steps = 24;
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const c = lerpPremul(cur, next, t);
      out.push([clamp((cur.pos + (next.pos - cur.pos) * t) / 100, 0, 1), rgbaComma(c.color, c.alpha)]);
    }
  }
  return out;
}

/** Paints the gradient onto a w × h canvas the way the browser draws the CSS. False when the browser cannot (conic). */
export function paintGradient(ctx: Paint2D, g: Gradient, w: number, h: number): boolean {
  const add = (grad: CanvasGradient) => {
    for (const [offset, color] of canvasStops(g.stops)) grad.addColorStop(offset, color);
    return grad;
  };
  const cx = (g.x / 100) * w, cy = (g.y / 100) * h;
  if (g.type === 'linear') {
    const l = linearLine(g.angle, w, h);
    ctx.fillStyle = add(ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1));
    ctx.fillRect(0, 0, w, h);
    return true;
  }
  if (g.type === 'radial') {
    const fc = farthestCorner(cx, cy, w, h);
    if (g.shape === 'circle' || fc.rx === 0 || fc.ry === 0) {
      ctx.fillStyle = add(ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(fc.circle, 0.001)));
      ctx.fillRect(0, 0, w, h);
      return true;
    }
    // An ellipse is a circle stretched on one axis.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, fc.ry / fc.rx);
    ctx.fillStyle = add(ctx.createRadialGradient(0, 0, 0, 0, 0, fc.rx));
    const k = fc.rx / fc.ry;
    ctx.fillRect(-cx, -cy * k, w, h * k);
    ctx.restore();
    return true;
  }
  if (!ctx.createConicGradient) return false;
  // Canvas measures from 3 o'clock; CSS from 12 o'clock.
  ctx.fillStyle = add(ctx.createConicGradient(((g.angle - 90) * Math.PI) / 180, cx, cy));
  ctx.fillRect(0, 0, w, h);
  return true;
}

// ---------- mesh gradients ----------

export interface MeshPoint { id: number; x: number; y: number; color: string }
/** Layered radial gradients, each fading to clear at `spread` % of its reach, over a base colour. */
export function meshLayers(points: MeshPoint[], spread: number): string[] {
  return points.map((p) => `radial-gradient(circle at ${n(p.x)}% ${n(p.y)}%, ${toHex(parseHex(p.color) ?? { r: 0, g: 0, b: 0 })} 0%, ${rgbaHexClear(p.color)} ${n(spread)}%)`);
}
/** The point's own colour at zero opacity, so the fade never passes through grey. */
const rgbaHexClear = (hex: string) => withAlpha(hex, 0);

export function meshCss(base: string, points: MeshPoint[], spread: number): string {
  return [`background-color: ${normHex(base)};`, `background-image:\n    ${meshLayers(points, spread).join(',\n    ')};`].join('\n  ');
}

export function paintMesh(ctx: Paint2D, base: string, points: MeshPoint[], spread: number, w: number, h: number) {
  ctx.fillStyle = normHex(base);
  ctx.fillRect(0, 0, w, h);
  // CSS draws the first layer on top, so paint from the last.
  for (const p of [...points].reverse()) {
    const cx = (p.x / 100) * w, cy = (p.y / 100) * h;
    const r = Math.max(farthestCorner(cx, cy, w, h).circle, 0.001);
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, rgbaComma(p.color, 1));
    grad.addColorStop(clamp(spread / 100, 0.001, 1), rgbaComma(p.color, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}

/** 3 to 6 points with pleasant, related colours, spread over the box. */
export function randomMesh(seed: number, count = 4): { base: string; points: MeshPoint[] } {
  const rnd = seeded(seed);
  const hue = rnd() * 360;
  const k = clamp(Math.round(count), 3, 6);
  const points: MeshPoint[] = [];
  for (let i = 0; i < k; i++) {
    const h = (hue + i * (360 / k) * (0.35 + rnd() * 0.4)) % 360;
    points.push({ id: i + 1, x: Math.round(5 + rnd() * 90), y: Math.round(5 + rnd() * 90), color: hslHex(h, 70 + rnd() * 25, 55 + rnd() * 20) });
  }
  return { base: hslHex(hue, 60, 88), points };
}

/** HSL (degrees, %, %) as hex. */
export function hslHex(h: number, s: number, l: number): string {
  const S = clamp(s, 0, 100) / 100, L = clamp(l, 0, 100) / 100;
  const k = (m: number) => (m + ((((h % 360) + 360) % 360) / 30)) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (m: number) => L - a * Math.max(-1, Math.min(k(m) - 3, 9 - k(m), 1));
  return toHex({ r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 });
}

// ---------- shadows ----------

export interface ShadowLayer { id: number; x: number; y: number; blur: number; spread: number; color: string; alpha: number; inset: boolean }
export const boxShadowValue = (layers: ShadowLayer[]) =>
  layers.length ? layers.map((l) => `${l.inset ? 'inset ' : ''}${px(l.x)} ${px(l.y)} ${px(l.blur)} ${px(l.spread)} ${withAlpha(l.color, l.alpha)}`).join(',\n    ') : 'none';

export const BOX_PRESETS: Record<string, Omit<ShadowLayer, 'id'>[]> = {
  soft: [
    { x: 0, y: 1, blur: 2, spread: 0, color: '#1f2433', alpha: 0.06, inset: false },
    { x: 0, y: 4, blur: 8, spread: -2, color: '#1f2433', alpha: 0.08, inset: false },
    { x: 0, y: 12, blur: 24, spread: -6, color: '#1f2433', alpha: 0.12, inset: false },
  ],
  sharp: [{ x: 6, y: 6, blur: 0, spread: 0, color: '#1f2433', alpha: 1, inset: false }],
  floating: [
    { x: 0, y: 2, blur: 4, spread: 0, color: '#1f2433', alpha: 0.08, inset: false },
    { x: 0, y: 24, blur: 48, spread: -12, color: '#1f2433', alpha: 0.35, inset: false },
  ],
  inner: [{ x: 0, y: 2, blur: 6, spread: 0, color: '#1f2433', alpha: 0.25, inset: true }],
};

export interface TextShadowLayer { id: number; x: number; y: number; blur: number; color: string; alpha: number }
export const textShadowValue = (layers: TextShadowLayer[]) =>
  layers.length ? layers.map((l) => `${px(l.x)} ${px(l.y)} ${px(l.blur)} ${withAlpha(l.color, l.alpha)}`).join(',\n    ') : 'none';

/** Preset layers and the text and page colours that suit them. */
export function textPreset(name: string): { layers: Omit<TextShadowLayer, 'id'>[]; text: string; bg: string } {
  const L = (x: number, y: number, blur: number, color: string, alpha = 1) => ({ x, y, blur, color, alpha });
  switch (name) {
    case 'glow': return { text: '#ffffff', bg: '#1d1b2e', layers: [L(0, 0, 8, '#ffd27a', 0.9), L(0, 0, 24, '#ffb347', 0.6)] };
    case 'long': return { text: '#ffffff', bg: '#e4572e', layers: Array.from({ length: 24 }, (_, i) => L(i + 1, i + 1, 0, '#a83a1c')) };
    case '3d': return { text: '#f4f2ee', bg: '#5aa9e6', layers: [...Array.from({ length: 6 }, (_, i) => L(0, i + 1, 0, shade('#2f6fa3', -i * 0.06))), L(0, 8, 12, '#000000', 0.35)] };
    case 'outline': return { text: '#ffffff', bg: '#f2c14e', layers: [L(-2, -2, 0, '#28282e'), L(2, -2, 0, '#28282e'), L(-2, 2, 0, '#28282e'), L(2, 2, 0, '#28282e'), L(0, 2, 0, '#28282e'), L(0, -2, 0, '#28282e'), L(2, 0, 0, '#28282e'), L(-2, 0, 0, '#28282e')] };
    case 'neon': return { text: '#fdf6ff', bg: '#120d1f', layers: [L(0, 0, 4, '#ffffff', 0.9), L(0, 0, 10, '#ff4fd8'), L(0, 0, 20, '#ff4fd8'), L(0, 0, 40, '#b026ff'), L(0, 0, 80, '#b026ff', 0.8)] };
    default: return { text: '#28282e', bg: '#f4f2ee', layers: [L(2, 2, 4, '#000000', 0.3)] };
  }
}

// ---------- border radius ----------

/** Shortest form of four values, clockwise from the top left (the CSS margin rules). */
export function shortFour(v: string[]): string {
  const [a, b, c, d] = v;
  if (a === b && b === c && c === d) return a;
  if (a === c && b === d) return `${a} ${b}`;
  if (b === d) return `${a} ${b} ${c}`;
  return `${a} ${b} ${c} ${d}`;
}
export interface Corners { tl: number; tr: number; br: number; bl: number }
/** border-radius value; with `vertical`, the 8-value elliptical form "h h h h / v v v v". */
export function radiusValue(h: Corners, unit: 'px' | '%', vertical?: Corners): string {
  const u = (x: number) => (x === 0 ? '0' : `${n(x)}${unit}`);
  const hs = shortFour([h.tl, h.tr, h.br, h.bl].map(u));
  if (!vertical) return hs;
  const vs = shortFour([vertical.tl, vertical.tr, vertical.br, vertical.bl].map(u));
  return hs === vs ? hs : `${hs} / ${vs}`;
}

// ---------- blobs ----------

/** An organic shape from the 8-value border-radius: each side's two radii add up to 100%. */
export function blobRadius(seed: number, wobble = 50): { h: Corners; v: Corners; css: string } {
  const rnd = seeded(seed);
  const spanH = clamp(wobble, 0, 100) * 0.45;
  const pick = () => Math.round(50 + (rnd() * 2 - 1) * spanH);
  const [a, b, c, d] = [pick(), pick(), pick(), pick()];
  const h = { tl: a, tr: 100 - a, br: 100 - b, bl: b };
  const v = { tl: c, tr: d, br: 100 - d, bl: 100 - c };
  return { h, v, css: `${h.tl}% ${h.tr}% ${h.br}% ${h.bl}% / ${v.tl}% ${v.tr}% ${v.br}% ${v.bl}%` };
}

/** Points around a circle with random distances, joined by a smooth closed curve (Catmull-Rom as Béziers). */
export function blobPath(seed: number, opts: { points?: number; wobble?: number; size?: number } = {}): string {
  const rnd = seeded(seed);
  const k = clamp(Math.round(opts.points ?? 6), 3, 12);
  const size = opts.size ?? 200;
  const c = size / 2, base = size * 0.4;
  const wob = clamp(opts.wobble ?? 50, 0, 100) / 100;
  const pts: [number, number][] = [];
  for (let i = 0; i < k; i++) {
    const ang = (i / k) * Math.PI * 2 - Math.PI / 2;
    const r = base * (1 - wob * 0.45 + rnd() * wob * 0.45 * 2) ;
    pts.push([c + Math.cos(ang) * Math.min(r, size * 0.49), c + Math.sin(ang) * Math.min(r, size * 0.49)]);
  }
  const P = (i: number) => pts[(i + k) % k];
  let d = `M${n(P(0)[0])},${n(P(0)[1])}`;
  for (let i = 0; i < k; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${n(c1[0])},${n(c1[1])} ${n(c2[0])},${n(c2[1])} ${n(p2[0])},${n(p2[1])}`;
  }
  return `${d}Z`;
}

export interface Fill { kind: 'solid' | 'gradient'; a: string; b: string; angle: number }
export function blobSvg(path: string, fill: Fill, size = 200): string {
  const grad = fill.kind === 'gradient';
  const l = linearLine(fill.angle, size, size);
  const defs = grad
    ? `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${n(l.x0)}" y1="${n(l.y0)}" x2="${n(l.x1)}" y2="${n(l.y1)}"><stop offset="0" stop-color="${normHex(fill.a)}"/><stop offset="1" stop-color="${normHex(fill.b)}"/></linearGradient></defs>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${defs}<path d="${path}" fill="${grad ? 'url(#g)' : normHex(fill.a)}"/></svg>`;
}
export const fillCss = (f: Fill) => (f.kind === 'gradient' ? `linear-gradient(${n(f.angle)}deg, ${normHex(f.a)}, ${normHex(f.b)})` : normHex(f.a));

// ---------- buttons ----------

export interface ButtonStyle {
  label: string; padX: number; padY: number; radius: number; fontSize: number; weight: string;
  bg: string; ink: string; borderW: number; borderC: string; shadow: 'none' | 'soft' | 'lifted' | 'hard';
  hoverBg: string; lift: boolean; focus: string;
}
const BUTTON_SHADOW: Record<ButtonStyle['shadow'], [string, string, string]> = {
  // rest, hover, pressed
  none: ['none', 'none', 'none'],
  soft: ['0 1px 2px rgb(0 0 0 / 0.12), 0 2px 6px rgb(0 0 0 / 0.08)', '0 2px 4px rgb(0 0 0 / 0.12), 0 6px 14px rgb(0 0 0 / 0.12)', '0 1px 2px rgb(0 0 0 / 0.16)'],
  lifted: ['0 6px 16px -4px rgb(0 0 0 / 0.3)', '0 10px 24px -6px rgb(0 0 0 / 0.35)', '0 2px 6px -2px rgb(0 0 0 / 0.3)'],
  hard: ['4px 4px 0 #000000', '6px 6px 0 #000000', '0 0 0 #000000'],
};

/** The button's CSS: rest, :hover, :active, :focus-visible and the reduced-motion rule. */
export function buttonCss(s: ButtonStyle, sel = '.button', states = { hover: `${sel}:hover`, active: `${sel}:active`, focus: `${sel}:focus-visible` }): string {
  const [rest, hover, pressed] = BUTTON_SHADOW[s.shadow];
  const border = s.borderW > 0 ? `${px(s.borderW)} solid ${normHex(s.borderC)}` : 'none';
  return [
    `${sel} {`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  padding: ${px(s.padY)} ${px(s.padX)};`,
    `  border: ${border};`,
    `  border-radius: ${px(s.radius)};`,
    `  background: ${normHex(s.bg)};`,
    `  color: ${normHex(s.ink)};`,
    `  font-family: inherit;`,
    `  font-size: ${px(s.fontSize)};`,
    `  font-weight: ${s.weight};`,
    `  line-height: 1.2;`,
    `  box-shadow: ${rest};`,
    `  cursor: pointer;`,
    `  transition: background-color 150ms ease, box-shadow 150ms ease, transform 150ms ease;`,
    `}`,
    `${states.hover} {`,
    `  background: ${normHex(s.hoverBg)};`,
    `  box-shadow: ${hover};${s.lift ? '\n  transform: translateY(-1px);' : ''}`,
    `}`,
    `${states.active} {`,
    `  background: ${shade(s.hoverBg, -0.08)};`,
    `  box-shadow: ${pressed};`,
    `  transform: ${s.shadow === 'hard' ? 'translate(4px, 4px)' : 'translateY(1px)'};`,
    `}`,
    `${states.focus} {`,
    `  outline: 3px solid ${withAlpha(s.focus, 1)};`,
    `  outline-offset: 3px;`,
    `}`,
    `@media (prefers-reduced-motion: reduce) {`,
    `  ${sel} { transition: none; }`,
    `}`,
  ].join('\n');
}

// ---------- neumorphism ----------

export type NeuShape = 'flat' | 'concave' | 'convex' | 'pressed';
export type LightFrom = 'top-left' | 'top-right' | 'bottom-right' | 'bottom-left';
export interface Neu { color: string; size: number; radius: number; distance: number; intensity: number; blur: number; shape: NeuShape; light: LightFrom }

/** The background and box-shadow of a soft "extruded" shape lit from one corner. */
export function neumorph(o: Neu): { background: string; boxShadow: string; light: string; dark: string } {
  const base = normHex(o.color);
  const dark = shade(base, -o.intensity), light = shade(base, o.intensity);
  // The shadow falls away from the light.
  const sx = o.light.endsWith('left') ? 1 : -1, sy = o.light.startsWith('top') ? 1 : -1;
  const d = o.distance, b = o.blur;
  const outer = `${px(sx * d)} ${px(sy * d)} ${px(b)} ${dark},\n    ${px(-sx * d)} ${px(-sy * d)} ${px(b)} ${light}`;
  const inner = `inset ${px(sx * d)} ${px(sy * d)} ${px(b)} ${dark},\n    inset ${px(-sx * d)} ${px(-sy * d)} ${px(b)} ${light}`;
  // A gradient towards the shadow side, matching the angle of the light.
  const angle = { 'top-left': 145, 'top-right': 225, 'bottom-right': 325, 'bottom-left': 45 }[o.light];
  const soft = o.intensity * 0.45;
  let background = base;
  if (o.shape === 'concave') background = `linear-gradient(${angle}deg, ${shade(base, -soft)}, ${shade(base, soft)})`;
  if (o.shape === 'convex') background = `linear-gradient(${angle}deg, ${shade(base, soft)}, ${shade(base, -soft)})`;
  return { background, boxShadow: o.shape === 'pressed' ? inner : outer, light, dark };
}

// ---------- patterns ----------

export type PatternKind = 'stripes' | 'diagonal' | 'dots' | 'polka' | 'grid' | 'checks' | 'zigzag' | 'cross' | 'triangles';
export const PATTERNS: [PatternKind, string][] = [
  ['stripes', 'Stripes'], ['diagonal', 'Diagonal stripes'], ['dots', 'Dots'], ['polka', 'Polka dots'], ['grid', 'Grid'],
  ['checks', 'Checks'], ['zigzag', 'Zigzag'], ['cross', 'Crosses'], ['triangles', 'Triangles'],
];
export interface Pattern { kind: PatternKind; fg: string; bg: string; size: number; opacity: number }
export interface PatternCss { color: string; image: string; size: string; position?: string }

/** A pure CSS pattern: background-color under one or more gradient layers. */
export function patternCss(p: Pattern): PatternCss {
  const S = clamp(Math.round(p.size), 4, 400);
  const fg = withAlpha(p.fg, p.opacity / 100), bg = normHex(p.bg);
  const h = n(S / 2);
  const dot = n(Math.max(1, S * 0.18));
  const line = n(Math.max(1, Math.round(S / 16)));
  const sz = `${S}px ${S}px`;
  switch (p.kind) {
    case 'stripes': return { color: bg, image: `linear-gradient(0deg, ${fg} 50%, transparent 50%)`, size: sz };
    case 'diagonal': {
      // A 45° line repeats every S / √2 along itself, so the stripes tile with no seam in an S × S cell.
      const step = S / Math.SQRT2;
      return { color: bg, image: `repeating-linear-gradient(45deg, ${fg} 0 ${n(step / 2)}px, transparent ${n(step / 2)}px ${n(step)}px)`, size: sz };
    }
    case 'dots': return { color: bg, image: `radial-gradient(circle, ${fg} ${dot}px, transparent ${n(Number(dot) + 0.5)}px)`, size: sz };
    case 'polka': {
      const d = `radial-gradient(circle, ${fg} ${dot}px, transparent ${n(Number(dot) + 0.5)}px)`;
      return { color: bg, image: `${d}, ${d}`, size: sz, position: `0 0, ${h}px ${h}px` };
    }
    case 'grid': return { color: bg, image: `linear-gradient(${fg} ${line}px, transparent ${line}px), linear-gradient(90deg, ${fg} ${line}px, transparent ${line}px)`, size: sz };
    case 'checks': return { color: bg, image: `repeating-conic-gradient(${fg} 0 25%, transparent 0 50%)`, size: sz };
    case 'zigzag': return {
      color: bg,
      image: [`linear-gradient(135deg, ${fg} 25%, transparent 25%)`, `linear-gradient(225deg, ${fg} 25%, transparent 25%)`, `linear-gradient(315deg, ${fg} 25%, transparent 25%)`, `linear-gradient(45deg, ${fg} 25%, transparent 25%)`].join(', '),
      size: sz, position: `-${h}px 0, -${h}px 0, 0 0, 0 0`,
    };
    case 'cross': {
      // Two bars make a plus; the two outer layers paint the page colour over the tile edges, so the arms stop short.
      const t = Math.max(1, S * 0.06), m = S * 0.2;
      const a = n(S / 2 - t), b = n(S / 2 + t);
      return {
        color: bg,
        image: [
          `linear-gradient(90deg, ${bg} ${n(m)}px, transparent 0 ${n(S - m)}px, ${bg} 0)`,
          `linear-gradient(0deg, ${bg} ${n(m)}px, transparent 0 ${n(S - m)}px, ${bg} 0)`,
          `linear-gradient(90deg, transparent ${a}px, ${fg} 0 ${b}px, transparent 0)`,
          `linear-gradient(0deg, transparent ${a}px, ${fg} 0 ${b}px, transparent 0)`,
        ].join(', '),
        size: sz,
      };
    }
    case 'triangles': return { color: bg, image: `conic-gradient(from 135deg at 50% 0, ${fg} 90deg, transparent 0)`, size: `${S}px ${h}px` };
  }
}
export function patternBlock(c: PatternCss): string {
  const layers = c.image.split(/,\s(?=(?:repeating-)?(?:linear|radial|conic)-gradient)/);
  const lines = [`background-color: ${c.color};`, layers.length > 1 ? `background-image:\n    ${layers.join(',\n    ')};` : `background-image: ${c.image};`, `background-size: ${c.size};`];
  if (c.position) lines.push(`background-position: ${c.position};`);
  return lines.join('\n  ');
}

// ---------- noise ----------

export interface Noise { frequency: number; octaves: number; opacity: number; tint: string; mono: boolean; size: number; seed: number }

/** An SVG tile of fractal noise (feTurbulence), grey or in one colour. */
export function noiseSvg(o: Noise): string {
  const s = clamp(Math.round(o.size), 16, 1024);
  const c = parseHex(o.tint) ?? { r: 0, g: 0, b: 0 };
  // Grey: no colour. Tinted: the tint everywhere, with the noise as its opacity.
  const matrix = o.mono
    ? `<feColorMatrix type="saturate" values="0"/>`
    : `<feColorMatrix type="matrix" values="0 0 0 0 ${n(c.r / 255, 3)} 0 0 0 0 ${n(c.g / 255, 3)} 0 0 0 0 ${n(c.b / 255, 3)} 1.6 0 0 0 -0.4"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${n(o.frequency, 3)}" numOctaves="${clamp(Math.round(o.octaves), 1, 8)}" seed="${Math.round(o.seed) % 1000}" stitchTiles="stitch"/>${matrix}</filter><rect width="100%" height="100%" filter="url(#n)" opacity="${n(clamp(o.opacity, 0, 100) / 100, 2)}"/></svg>`;
}
/** An SVG as a CSS-safe data URI: only the characters that need it are escaped, so it stays short and readable. */
export function svgDataUri(svg: string): string {
  const body = svg.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').replace(/[%#<>{}]/g, (ch) => encodeURIComponent(ch));
  return `data:image/svg+xml,${body}`;
}

// ---------- CSS formatter checks ----------

export interface CssProblem { line: number; message: string }

/**
 * Structural checks before formatting: unclosed comments and strings, braces that do not pair up. A formatter
 * would otherwise reflow broken CSS into something that looks right but is not.
 */
export function checkCss(src: string): CssProblem | null {
  let line = 1, depth = 0;
  const open: number[] = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\n') { line++; continue; }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return { line, message: 'A comment starts here and is never closed with */.' };
      line += (src.slice(i, end).match(/\n/g) ?? []).length;
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const start = line;
      let j = i + 1;
      for (; j < src.length; j++) {
        if (src[j] === '\\') { if (src[j + 1] === '\n') line++; j++; continue; }
        if (src[j] === ch) break;
        if (src[j] === '\n') return { line: start, message: `A text in ${ch === '"' ? 'double' : 'single'} quotes is not closed on this line.` };
      }
      if (j >= src.length) return { line: start, message: 'A text in quotes is never closed.' };
      i = j;
      continue;
    }
    if (ch === '{') { depth++; open.push(line); }
    if (ch === '}') {
      if (depth === 0) return { line, message: 'There is a } here with no { before it.' };
      depth--; open.pop();
    }
  }
  if (depth > 0) return { line: open[open.length - 1], message: `A { opened here is never closed${depth > 1 ? ` (${depth} blocks are open at the end)` : ''}.` };
  return null;
}
/**
 * Splits CSS after top-level closing braces into pieces of about `target` characters. js-beautify slows down
 * with the square of its input, so formatting piece by piece keeps a large stylesheet fast. Comments and strings
 * are skipped, so a brace inside them never splits. Run after checkCss (the braces pair up).
 */
export function splitTopLevel(src: string, target = 16_000): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 1; continue; }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      for (; j < src.length && src[j] !== ch; j++) if (src[j] === '\\') j++;
      i = j;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && i + 1 - from >= target) { out.push(src.slice(from, i + 1)); from = i + 1; }
    }
  }
  if (from < src.length) out.push(src.slice(from));
  return out.filter((p) => p.trim());
}

/** True when the text has something CSS-like in it: a block or a property. */
export const looksLikeCss = (src: string) => /[{}]/.test(src) || /^\s*[-a-z]+\s*:\s*[^;]+;?\s*$/im.test(src) || /@import|@charset/i.test(src);

// ---------- declarations ----------

export type Decl = [prop: string, value: string];
export const declBlock = (sel: string, decls: Decl[]) => `${sel} {\n${decls.map(([p, v]) => `  ${p}: ${v};`).join('\n')}\n}`;
/** React style keys for declarations: "-webkit-backdrop-filter" → "WebkitBackdropFilter". */
export function declStyle(decls: Decl[]): Record<string, string> {
  return Object.fromEntries(decls.map(([p, v]) => [p.replace(/^-webkit-/, 'Webkit-').replace(/-([a-zA-Z])/g, (_, c: string) => c.toUpperCase()), v.replace(/\n\s*/g, ' ')]));
}

// ---------- glass ----------

export interface Glass { blur: number; alpha: number; saturate: number; tint: string; borderAlpha: number; borderW: number; radius: number; shadow: boolean }
/** A frosted panel: a see-through tint with the backdrop blurred, and the -webkit- prefix for Safari. */
export function glassDecls(g: Glass): Decl[] {
  const filter = `blur(${px(g.blur)}) saturate(${n(g.saturate)}%)`;
  const d: Decl[] = [
    ['background', withAlpha(g.tint, g.alpha / 100)],
    ['backdrop-filter', filter],
    ['-webkit-backdrop-filter', filter],
    ['border', g.borderW > 0 ? `${px(g.borderW)} solid ${withAlpha(g.tint, g.borderAlpha / 100)}` : 'none'],
    ['border-radius', px(g.radius)],
  ];
  if (g.shadow) d.push(['box-shadow', '0 8px 32px rgb(0 0 0 / 0.18)']);
  return d;
}

// ---------- neo-brutalism ----------

export interface Brutal { fill: string; card: string; ink: string; border: number; dx: number; dy: number; radius: number }
export const BRUTAL_PRESETS: Record<string, Brutal> = {
  lemon: { fill: '#ffde59', card: '#fff8e1', ink: '#111111', border: 3, dx: 4, dy: 4, radius: 8 },
  bubblegum: { fill: '#ff90e8', card: '#fff0fb', ink: '#111111', border: 3, dx: 5, dy: 5, radius: 12 },
  mint: { fill: '#7df9c1', card: '#effff7', ink: '#111111', border: 2, dx: 4, dy: 4, radius: 4 },
  sky: { fill: '#6ec3ff', card: '#eef8ff', ink: '#111111', border: 4, dx: 6, dy: 6, radius: 0 },
  tomato: { fill: '#ff6b4a', card: '#fff1ec', ink: '#111111', border: 3, dx: 8, dy: 8, radius: 0 },
};
/** Thick borders and a hard, unblurred offset shadow; pressing moves the button onto its shadow. */
export function brutalCss(b: Brutal): string {
  const ink = normHex(b.ink);
  const edge = `${px(b.border)} solid ${ink}`;
  const shadow = `${px(b.dx)} ${px(b.dy)} 0 ${ink}`;
  return [
    declBlock('.brutal-card', [['padding', '24px'], ['border', edge], ['border-radius', px(b.radius)], ['background', normHex(b.card)], ['color', ink], ['box-shadow', shadow]]),
    declBlock('.brutal-button', [
      ['padding', '12px 24px'], ['border', edge], ['border-radius', px(b.radius)], ['background', normHex(b.fill)], ['color', ink],
      ['font-family', 'inherit'], ['font-size', '16px'], ['font-weight', '700'], ['box-shadow', shadow], ['cursor', 'pointer'],
      ['transition', 'transform 100ms ease, box-shadow 100ms ease'],
    ]),
    declBlock('.brutal-button:hover', [['transform', 'translate(-2px, -2px)'], ['box-shadow', `${px(b.dx + 2)} ${px(b.dy + 2)} 0 ${ink}`]]),
    declBlock('.brutal-button:active', [['transform', `translate(${px(b.dx)}, ${px(b.dy)})`], ['box-shadow', `0 0 0 ${ink}`]]),
    declBlock('.brutal-button:focus-visible', [['outline', `${px(Math.max(2, b.border))} dashed ${ink}`], ['outline-offset', '4px']]),
    `@media (prefers-reduced-motion: reduce) {\n  .brutal-button { transition: none; }\n}`,
  ].join('\n\n');
}
