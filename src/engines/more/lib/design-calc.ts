// Maths for the design-calc batch: colour (sRGB, linear light, HSL, OKLab and OKLCH, WCAG contrast), palettes,
// type and spacing scales, clamp(), units, aspect ratios and print sizes. Pure functions, unit tested.

// ---------- numbers ----------

/** A number with at most `max` decimals, trailing zeros dropped, no grouping: 0.833333 → "0.8333", 2 → "2". */
export function num(n: number, max = 4): string {
  if (!Number.isFinite(n)) return '—';
  let s = n.toFixed(max);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}
/** Grouped digits for reading: 12345.678 → "12,345.68". */
export function nice(n: number, max = 2): string {
  if (!Number.isFinite(n)) return '—';
  const s = new Intl.NumberFormat('en-US', { maximumFractionDigits: max }).format(n);
  return s === '-0' ? '0' : s;
}
export function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
  while (b) [a, b] = [b, a % b];
  return a;
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// ---------- colour: parsing and formatting ----------

/** Red, green and blue from 0 to 255 (not rounded), alpha from 0 to 1. */
export interface RGB { r: number; g: number; b: number; a: number }
export interface OKLCH { l: number; c: number; h: number }

const NAMES: Record<string, string> = {
  black: '000000', white: 'ffffff', red: 'ff0000', lime: '00ff00', green: '008000', blue: '0000ff', yellow: 'ffff00',
  cyan: '00ffff', aqua: '00ffff', magenta: 'ff00ff', fuchsia: 'ff00ff', orange: 'ffa500', purple: '800080', pink: 'ffc0cb',
  gray: '808080', grey: '808080', silver: 'c0c0c0', maroon: '800000', navy: '000080', teal: '008080', olive: '808000',
  brown: 'a52a2a', gold: 'ffd700', indigo: '4b0082', violet: 'ee82ee', coral: 'ff7f50', salmon: 'fa8072', tomato: 'ff6347',
  crimson: 'dc143c', turquoise: '40e0d0', rebeccapurple: '663399', slategray: '708090', slategrey: '708090',
};

function parseHex(s: string): RGB | null {
  const m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (!m) return null;
  let h = m[1];
  if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
  const v = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return { r: v(0), g: v(2), b: v(4), a: h.length === 8 ? v(6) / 255 : 1 };
}
/** "50%" → 0.5 of `full`; "128" → 128; "none" → 0. NaN when it is not a number. */
function part(s: string, full: number): number {
  if (s === 'none') return 0;
  if (s.endsWith('%')) return (Number(s.slice(0, -1)) / 100) * full;
  return s === '' ? NaN : Number(s);
}
function hue(s: string): number {
  if (s === 'none') return 0;
  const m = /^(-?[\d.]+(?:e-?\d+)?)(deg|turn|rad|grad)?$/i.exec(s);
  if (!m) return NaN;
  const n = Number(m[1]), u = (m[2] ?? 'deg').toLowerCase();
  return u === 'turn' ? n * 360 : u === 'rad' ? (n * 180) / Math.PI : u === 'grad' ? n * 0.9 : n;
}
/** The arguments of "rgb(1, 2, 3)", "rgb(1 2 3 / 50%)" and the like. */
function args(s: string, fn: RegExp): string[] | null {
  const m = fn.exec(s);
  if (!m) return null;
  return m[1].trim().split(/\s*[,/]\s*|\s+/).filter(Boolean);
}

/**
 * Reads a CSS colour: hex (#rgb, #rrggbb, with or without alpha and #), rgb(), hsl(), oklch() or a basic colour
 * name. Null when it cannot be read.
 */
export function parseColor(input: string): RGB | null {
  const s = input.trim().toLowerCase().replace(/;$/, '');
  if (!s) return null;
  if (NAMES[s]) return parseHex(NAMES[s]);
  const hex = parseHex(s);
  if (hex) return hex;
  const alpha = (p?: string) => (p === undefined ? 1 : clamp01(part(p, 1)));
  let a = args(s, /^rgba?\((.*)\)$/);
  if (a) {
    if (a.length < 3 || a.length > 4) return null;
    const [r, g, b] = a.slice(0, 3).map((p) => part(p, 255));
    const al = alpha(a[3]);
    if (![r, g, b, al].every(Number.isFinite)) return null;
    return { r: Math.min(255, Math.max(0, r)), g: Math.min(255, Math.max(0, g)), b: Math.min(255, Math.max(0, b)), a: al };
  }
  a = args(s, /^hsla?\((.*)\)$/);
  if (a) {
    if (a.length < 3 || a.length > 4) return null;
    const h = hue(a[0]), sat = part(a[1].endsWith('%') ? a[1] : `${a[1]}%`, 1), l = part(a[2].endsWith('%') ? a[2] : `${a[2]}%`, 1);
    const al = alpha(a[3]);
    if (![h, sat, l, al].every(Number.isFinite)) return null;
    return { ...hslToRgb(h, clamp01(sat) * 100, clamp01(l) * 100), a: al };
  }
  a = args(s, /^oklch\((.*)\)$/);
  if (a) {
    if (a.length < 3 || a.length > 4) return null;
    const l = part(a[0], 1), c = part(a[1], 0.4), h = hue(a[2]);
    const al = alpha(a[3]);
    if (![l, c, h, al].every(Number.isFinite)) return null;
    return { ...oklchToRgb({ l: clamp01(l), c: Math.max(0, c), h }), a: al };
  }
  return null;
}

const byte = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
const hx = (v: number) => byte(v).toString(16).padStart(2, '0');
/** "#1a2b3c", with two more digits for alpha when it is not opaque. */
export const toHex = (c: RGB) => `#${hx(c.r)}${hx(c.g)}${hx(c.b)}${c.a < 1 ? hx(c.a * 255) : ''}`;
export const toRgbText = (c: RGB) => (c.a < 1 ? `rgb(${byte(c.r)} ${byte(c.g)} ${byte(c.b)} / ${num(c.a, 2)})` : `rgb(${byte(c.r)}, ${byte(c.g)}, ${byte(c.b)})`);
export function toHslText(c: RGB): string {
  const { h, s, l } = rgbToHsl(c);
  return `hsl(${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%)`;
}
export function toOklchText(c: RGB | OKLCH): string {
  const o = 'r' in c ? rgbToOklch(c) : c;
  const h = o.c < 0.0005 ? 0 : o.h;
  return `oklch(${num(o.l, 3)} ${num(o.c, 3)} ${num(h, 2)})`;
}
/** Rounds each channel to a whole number, as a hex code does. */
export const rounded = (c: RGB): RGB => ({ r: byte(c.r), g: byte(c.g), b: byte(c.b), a: c.a });

// ---------- HSL ----------

export function rgbToHsl({ r, g, b }: RGB): { h: number; s: number; l: number } {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: s * 100, l: l * 100 };
}
export function hslToRgb(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255, a: 1 };
}

// ---------- linear light, luminance and WCAG contrast ----------

/** sRGB channel (0 to 1) to linear light, as in the sRGB standard. */
export const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const fromLinear = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(c: RGB): number {
  return 0.2126 * toLinear(c.r / 255) + 0.7152 * toLinear(c.g / 255) + 0.0722 * toLinear(c.b / 255);
}
/** A see-through colour laid over another, as a browser draws it. */
export function over(top: RGB, bottom: RGB): RGB {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}
const WHITE: RGB = { r: 255, g: 255, b: 255, a: 1 };
/**
 * WCAG 2.2 contrast ratio, 1 to 21. A see-through background is laid over white, and see-through text over the
 * background, before measuring. Channels are rounded to whole numbers first, as the hex code would be.
 */
export function contrast(fg: RGB, bg: RGB): number {
  const back = bg.a < 1 ? over(rounded(bg), WHITE) : rounded(bg);
  const front = fg.a < 1 ? over(rounded(fg), back) : rounded(fg);
  const l1 = luminance(front), l2 = luminance(back);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
/** A ratio as WCAG tools show it: cut (not rounded) to two decimals, so 4.499 never shows as 4.5. */
export const ratioText = (r: number) => `${num(Math.floor(r * 100 + 1e-9) / 100, 2)}:1`;

export interface Check { id: string; label: string; need: number; pass: boolean }
export function wcagChecks(ratio: number): Check[] {
  const c = (id: string, label: string, need: number): Check => ({ id, label, need, pass: ratio >= need });
  return [
    c('aa', 'AA normal text', 4.5), c('aa-large', 'AA large text', 3), c('aaa', 'AAA normal text', 7), c('aaa-large', 'AAA large text', 4.5),
    c('ui', 'UI components', 3),
  ];
}

// ---------- OKLab and OKLCH ----------

export function rgbToOklab(c: RGB): { l: number; a: number; b: number } {
  const r = toLinear(c.r / 255), g = toLinear(c.g / 255), b = toLinear(c.b / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}
/** OKLab to linear sRGB (0 to 1 when in gamut). */
function oklabToLinear(L: number, A: number, B: number): [number, number, number] {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
export function rgbToOklch(c: RGB): OKLCH {
  const { l, a, b } = rgbToOklab(c);
  const ch = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l, c: ch, h: ch < 1e-4 ? 0 : h };
}
function lchLinear(l: number, c: number, h: number) {
  const r = (h * Math.PI) / 180;
  return oklabToLinear(l, c * Math.cos(r), c * Math.sin(r));
}
const inGamut = (v: number[]) => v.every((x) => x >= -1e-5 && x <= 1 + 1e-5);
/** True when an OKLCH colour can be shown in sRGB without changing it. */
export const oklchInGamut = ({ l, c, h }: OKLCH) => inGamut(lchLinear(l, c, h));
/**
 * OKLCH to sRGB. A colour outside sRGB keeps its lightness and hue and loses chroma until it fits (found by
 * halving), which keeps it as close to what was asked as a screen can show.
 */
export function oklchToRgb({ l, c, h }: OKLCH): RGB {
  if (l >= 1) return { ...WHITE };
  if (l <= 0) return { r: 0, g: 0, b: 0, a: 1 };
  let lin = lchLinear(l, c, h);
  if (!inGamut(lin)) {
    let lo = 0, hi = c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(lchLinear(l, mid, h))) lo = mid; else hi = mid;
    }
    lin = lchLinear(l, lo, h);
  }
  const [r, g, b] = lin.map((v) => fromLinear(clamp01(v)) * 255);
  return { r, g, b, a: 1 };
}
/** Distance between two colours in OKLab (ΔE OK): under 0.02 is hard to see. */
export function deltaE(x: RGB, y: RGB): number {
  const p = rgbToOklab(x), q = rgbToOklab(y);
  return Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b);
}

// ---------- nearest passing colour ----------

export interface Suggestion { color: RGB; hex: string; ratio: number; deltaL: number; direction: 'lighter' | 'darker' }

/**
 * The text colour closest to `fg` (changing only its OKLCH lightness) that reaches `target` against `bg`,
 * in each direction. The hex code it gives is checked again, so rounding never makes it fall short.
 */
export function passingTextColors(fg: RGB, bg: RGB, target: number): Suggestion[] {
  const back = bg.a < 1 ? over(rounded(bg), WHITE) : rounded(bg);
  const front = fg.a < 1 ? over(rounded(fg), back) : rounded(fg);
  const start = rgbToOklch(front);
  // A grey stays exactly grey: its tiny leftover chroma would tint the suggestion.
  const chroma = start.c < 0.002 ? 0 : start.c;
  const make = (l: number) => rounded(oklchToRgb({ l, c: chroma, h: start.h }));
  const passes = (l: number) => contrast(make(l), back) >= target;
  const out: Suggestion[] = [];
  for (const dir of [1, -1] as const) {
    const end = dir > 0 ? 1 : 0;
    if (!passes(end)) continue;
    // Walk out in small steps to the first lightness that passes, then narrow it down by halving.
    let fail = start.l, ok = end;
    for (let l = start.l; dir > 0 ? l <= 1 : l >= 0; l += dir * 0.01) {
      if (passes(l)) { ok = l; break; }
      fail = l;
    }
    for (let i = 0; i < 20; i++) {
      const mid = (fail + ok) / 2;
      if (passes(mid)) ok = mid; else fail = mid;
    }
    const color = make(ok);
    out.push({ color, hex: toHex(color), ratio: contrast(color, back), deltaL: ok - start.l, direction: dir > 0 ? 'lighter' : 'darker' });
  }
  return out.sort((a, b) => Math.abs(a.deltaL) - Math.abs(b.deltaL));
}

// ---------- palettes ----------

export const HARMONIES: { id: string; label: string; turns: number[] }[] = [
  { id: 'complementary', label: 'Complementary', turns: [0, 180] },
  { id: 'analogous', label: 'Analogous', turns: [-30, 0, 30] },
  { id: 'triadic', label: 'Triadic', turns: [0, 120, 240] },
  { id: 'tetradic', label: 'Tetradic', turns: [0, 90, 180, 270] },
  { id: 'split', label: 'Split complementary', turns: [0, 150, 210] },
];
/** The base colour turned around the OKLCH hue wheel, keeping its lightness and chroma where sRGB allows. */
export function harmony(base: RGB, turns: number[]): RGB[] {
  const o = rgbToOklch(base);
  return turns.map((t) => (t === 0 ? rounded({ ...base, a: 1 }) : rounded(oklchToRgb({ l: o.l, c: o.c, h: (((o.h + t) % 360) + 360) % 360 }))));
}

export const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
// Lightness and relative chroma of each step, close to the curves of widely used open-source palettes.
const STEP_L = [0.971, 0.936, 0.885, 0.808, 0.704, 0.637, 0.577, 0.505, 0.444, 0.396, 0.27];
const STEP_C = [0.06, 0.14, 0.27, 0.5, 0.79, 1, 1.08, 1, 0.84, 0.64, 0.41];

export interface ScaleStep { step: number; color: RGB; hex: string; base: boolean }
/**
 * A tint and shade scale from 50 to 950 in OKLCH: lightness follows a fixed curve, chroma rises to the middle
 * and falls at both ends, and hue stays the base colour's. The base colour itself takes the step nearest its
 * own lightness, unchanged.
 */
export function shadeScale(base: RGB): ScaleStep[] {
  const b = rounded({ ...base, a: 1 });
  const o = rgbToOklch(b);
  let anchor = 0;
  STEP_L.forEach((l, i) => { if (Math.abs(l - o.l) < Math.abs(STEP_L[anchor] - o.l)) anchor = i; });
  return STEPS.map((step, i) => {
    const color = i === anchor ? b : rounded(oklchToRgb({ l: STEP_L[i], c: (o.c * STEP_C[i]) / STEP_C[anchor], h: o.h }));
    return { step, color, hex: toHex(color), base: i === anchor };
  });
}
/** "Brand Blue!" → "brand-blue"; empty → the fallback. */
export function cssName(s: string, fallback = 'brand'): string {
  const n = s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return n ? (/^\d/.test(n) ? `c-${n}` : n) : fallback;
}
export interface Palette { name: string; base: RGB; scale: ScaleStep[]; harmonies: { id: string; label: string; turns: number[]; colors: RGB[] }[] }
export function makePalette(base: RGB, name: string): Palette {
  return {
    name: cssName(name), base: rounded({ ...base, a: 1 }), scale: shadeScale(base),
    harmonies: HARMONIES.map((h) => ({ id: h.id, label: h.label, turns: h.turns, colors: harmony(base, h.turns) })),
  };
}
export type ColorFormat = 'hex' | 'oklch' | 'rgb' | 'hsl';
export const colorText = (c: RGB, f: ColorFormat) => (f === 'oklch' ? toOklchText(c) : f === 'rgb' ? toRgbText(c) : f === 'hsl' ? toHslText(c) : toHex(c));

export function paletteCss(p: Palette, f: ColorFormat = 'hex'): string {
  const lines = p.scale.map((s) => `  --color-${p.name}-${s.step}: ${colorText(s.color, f)};`);
  for (const h of p.harmonies) h.colors.forEach((c, i) => lines.push(`  --color-${p.name}-${h.id}-${i + 1}: ${colorText(c, f)};`));
  return `:root {\n${lines.join('\n')}\n}\n`;
}
export function paletteTailwind(p: Palette, f: ColorFormat = 'hex'): string {
  const key = /^[a-z_$][a-z0-9_$]*$/i.test(p.name) ? p.name : `'${p.name}'`;
  const steps = p.scale.map((s) => `          ${s.step}: '${colorText(s.color, f)}',`).join('\n');
  return `/** @type {import('tailwindcss').Config} */\nexport default {\n  theme: {\n    extend: {\n      colors: {\n        ${key}: {\n${steps}\n          DEFAULT: '${colorText(p.base, f)}',\n        },\n      },\n    },\n  },\n};\n`;
}
export function paletteJson(p: Palette, f: ColorFormat = 'hex'): string {
  return `${JSON.stringify({
    name: p.name,
    base: colorText(p.base, f),
    scale: Object.fromEntries(p.scale.map((s) => [String(s.step), colorText(s.color, f)])),
    harmonies: Object.fromEntries(p.harmonies.map((h) => [h.id, h.colors.map((c) => colorText(c, f))])),
  }, null, 2)}\n`;
}

// ---------- type scale ----------

export const RATIOS: [id: string, label: string, value: number][] = [
  ['1.067', 'Minor second (1.067)', 1.067], ['1.125', 'Major second (1.125)', 1.125], ['1.2', 'Minor third (1.2)', 1.2],
  ['1.25', 'Major third (1.25)', 1.25], ['1.333', 'Perfect fourth (1.333)', 1.333], ['1.414', 'Augmented fourth (1.414)', 1.414],
  ['1.5', 'Perfect fifth (1.5)', 1.5], ['1.618', 'Golden ratio (1.618)', 1.618],
];
export interface TypeStep { step: number; name: string; px: number; rem: number }
const SIZE_NAMES_UP = ['base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl', '10xl', '11xl'];
const SIZE_NAMES_DOWN = ['sm', 'xs', '2xs', '3xs', '4xs', '5xs'];
export const sizeName = (n: number) => (n >= 0 ? SIZE_NAMES_UP[n] ?? `${n - 1}xl` : SIZE_NAMES_DOWN[-n - 1] ?? `${-n - 1}xs`);
/** Sizes from `below` steps under the base to `above` steps over it, largest first. */
export function typeScale(base: number, ratio: number, above: number, below: number, root = 16, decimals = 2): TypeStep[] {
  const out: TypeStep[] = [];
  for (let n = above; n >= -below; n--) {
    const px = Number((base * ratio ** n).toFixed(decimals));
    out.push({ step: n, name: sizeName(n), px, rem: Number((px / root).toFixed(4)) });
  }
  return out;
}
export function typeScaleCss(steps: TypeStep[], naming: 'step' | 'size', unit: 'rem' | 'px', prefix = 'font-size'): string {
  const p = cssName(prefix, 'font-size');
  const lines = steps.map((s) => {
    const name = naming === 'step' ? `--${p}-step-${s.step < 0 ? `-${-s.step}` : s.step}` : `--${p}-${s.name}`;
    return unit === 'rem' ? `  ${name}: ${num(s.rem, 4)}rem; /* ${num(s.px, 2)}px */` : `  ${name}: ${num(s.px, 2)}px;`;
  });
  return `:root {\n${lines.join('\n')}\n}\n`;
}

// ---------- spacing scale ----------

export const SPACING_PRESETS: Record<string, { label: string; values?: number[]; mult?: number[]; names?: string[] }> = {
  linear: { label: 'Linear' },
  '4pt': { label: '4-point', values: [0, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96] },
  '8pt': { label: '8-point', values: [0, 4, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 128, 160] },
  tshirt: { label: 'T-shirt', mult: [0.5, 1, 2, 3, 4, 6, 8, 12, 16, 24], names: ['3xs', '2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl'] },
  custom: { label: 'Custom' },
};
export interface SpaceStep { name: string; px: number }
export const MAX_MULTIPLIERS = 100;
/**
 * Parses "0, 0.5, 1, 2" into multipliers, skipping anything that is not a number 0 or more, repeats (they would
 * give two variables with one name) and anything past the first 100.
 */
export function parseMultipliers(s: string): { values: number[]; skipped: number } {
  const parts = s.split(/[\s,;]+/).filter(Boolean);
  const seen = new Set<string>();
  const values: number[] = [];
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isFinite(n) || n < 0 || values.length >= MAX_MULTIPLIERS) continue;
    const key = num(n, 3);
    if (seen.has(key)) continue;
    seen.add(key);
    values.push(n);
  }
  return { values, skipped: parts.length - values.length };
}
const spaceKey = (n: number) => num(n, 3).replace('.', '_');
export function spacingScale(kind: string, base: number, steps: number, custom: number[] = []): SpaceStep[] {
  const preset = SPACING_PRESETS[kind];
  if (kind === '4pt' || kind === '8pt') return preset.values!.map((px) => ({ name: spaceKey(px / 4), px }));
  if (kind === 'tshirt') return preset.mult!.map((m, i) => ({ name: preset.names![i], px: Number((m * base).toFixed(3)) }));
  if (kind === 'custom') return custom.map((m) => ({ name: spaceKey(m), px: Number((m * base).toFixed(3)) }));
  return Array.from({ length: steps + 1 }, (_, i) => ({ name: String(i), px: Number((i * base).toFixed(3)) }));
}
export function spacingCss(steps: SpaceStep[], unit: 'px' | 'rem', prefix = 'space', root = 16): string {
  const p = cssName(prefix, 'space');
  const v = (px: number) => (px === 0 ? '0' : unit === 'rem' ? `${num(px / root, 4)}rem` : `${num(px, 3)}px`);
  return `:root {\n${steps.map((s) => `  --${p}-${s.name}: ${v(s.px)};`).join('\n')}\n}\n`;
}
export function spacingTailwind(steps: SpaceStep[], unit: 'px' | 'rem', root = 16): string {
  const v = (px: number) => (px === 0 ? '0px' : unit === 'rem' ? `${num(px / root, 4)}rem` : `${num(px, 3)}px`);
  const key = (k: string) => (/^[a-z_$][a-z0-9_$]*$/i.test(k) ? k : `'${k.replace('_', '.')}'`);
  return `/** @type {import('tailwindcss').Config} */\nexport default {\n  theme: {\n    extend: {\n      spacing: {\n${steps.map((s) => `        ${key(s.name)}: '${v(s.px)}',`).join('\n')}\n      },\n    },\n  },\n};\n`;
}

// ---------- clamp() ----------

export interface Clamp { lower: number; upper: number; slope: number; intercept: number; css: string; preferred: string }
/**
 * A fluid size that is `minSize` at `minVw` and `maxSize` at `maxVw` (all in px), as clamp() with rem and vw.
 * Null when the two viewport widths are the same or the wrong way round.
 */
export function fluidClamp(minSize: number, maxSize: number, minVw: number, maxVw: number, root = 16, decimals = 4): Clamp | null {
  if (!(maxVw > minVw) || root <= 0) return null;
  const slope = (maxSize - minSize) / (maxVw - minVw);
  const intercept = minSize - slope * minVw;
  const lower = Math.min(minSize, maxSize), upper = Math.max(minSize, maxSize);
  const rem = (px: number) => `${num(px / root, decimals)}rem`;
  const vw = num(slope * 100, decimals);
  const b = num(intercept / root, decimals);
  const preferred = slope === 0 ? rem(intercept) : b === '0' ? `${vw}vw` : `${b}rem ${slope < 0 ? '-' : '+'} ${vw.replace('-', '')}vw`;
  return { lower, upper, slope, intercept, preferred, css: `clamp(${rem(lower)}, ${preferred}, ${rem(upper)})` };
}
export const clampAt = (c: Clamp, width: number) => Math.min(c.upper, Math.max(c.lower, c.intercept + c.slope * width));

// ---------- aspect ratio ----------

/** 1920 × 1080 → [16, 9]. Decimals are scaled up to whole numbers first (1.5 × 1 → 3:2). */
export function simplifyRatio(w: number, h: number): [number, number] | null {
  if (!(w > 0) || !(h > 0)) return null;
  let k = 1;
  while (k < 1e6 && (Math.abs(w * k - Math.round(w * k)) > 1e-9 || Math.abs(h * k - Math.round(h * k)) > 1e-9)) k *= 10;
  const a = Math.round(w * k), b = Math.round(h * k), g = gcd(a, b) || 1;
  return [a / g, b / g];
}
export const COMMON_RATIOS: [w: number, h: number, use: string][] = [
  [1, 1, 'Square posts, avatars'], [4, 5, 'Portrait posts'], [2, 3, 'Portrait photos'], [9, 16, 'Stories and short video'],
  [5, 4, 'Large-format prints'], [4, 3, 'Older screens, tablets'], [3, 2, '35 mm photos'], [16, 10, 'Laptop screens'],
  [16, 9, 'HD video, most screens'], [1.85, 1, 'Cinema (flat)'], [2, 1, 'Wide banners'], [21, 9, 'Ultrawide screens'], [2.39, 1, 'Cinema (scope)'],
];
/** The common ratio nearest to w:h, and how far off it is (as a fraction). */
export function nearestCommon(w: number, h: number): { w: number; h: number; off: number } {
  const r = w / h;
  let best = { w: 1, h: 1, off: Infinity };
  for (const [a, b] of COMMON_RATIOS) {
    const off = Math.abs(r - a / b) / (a / b);
    if (off < best.off) best = { w: a, h: b, off };
  }
  return best;
}

// ---------- print size ----------

export const CM_PER_IN = 2.54;
export interface PaperSize { name: string; w: number; h: number; unit: 'in' | 'mm' }
export const PAPER_SIZES: PaperSize[] = [
  { name: 'Wallet photo', w: 2.5, h: 3.5, unit: 'in' }, { name: '4 × 6 in photo', w: 4, h: 6, unit: 'in' }, { name: '5 × 7 in photo', w: 5, h: 7, unit: 'in' },
  { name: '8 × 10 in photo', w: 8, h: 10, unit: 'in' }, { name: 'US Letter', w: 8.5, h: 11, unit: 'in' }, { name: '11 × 14 in', w: 11, h: 14, unit: 'in' },
  { name: 'Tabloid (11 × 17 in)', w: 11, h: 17, unit: 'in' }, { name: '16 × 20 in poster', w: 16, h: 20, unit: 'in' }, { name: '24 × 36 in poster', w: 24, h: 36, unit: 'in' },
  { name: 'A6', w: 105, h: 148, unit: 'mm' }, { name: 'A5', w: 148, h: 210, unit: 'mm' }, { name: 'A4', w: 210, h: 297, unit: 'mm' },
  { name: 'A3', w: 297, h: 420, unit: 'mm' }, { name: 'A2', w: 420, h: 594, unit: 'mm' }, { name: 'A1', w: 594, h: 841, unit: 'mm' },
];
export const paperInches = (p: PaperSize): [number, number] => (p.unit === 'in' ? [p.w, p.h] : [p.w / 25.4, p.h / 25.4]);
/**
 * The DPI an image reaches when printed to fill a paper size, turning it to suit the paper (a landscape photo
 * on a portrait sheet is turned). The image is scaled to cover the paper, so the tighter side decides.
 */
export function dpiOnPaper(pxW: number, pxH: number, inW: number, inH: number): number {
  const fit = (a: number, b: number) => Math.min(a / inW, b / inH);
  return Math.max(fit(pxW, pxH), fit(pxH, pxW));
}
export function printQuality(dpi: number): string {
  if (dpi >= 300) return 'Sharp, even up close';
  if (dpi >= 240) return 'Good for most prints';
  if (dpi >= 150) return 'Fine from arm’s length';
  if (dpi >= 100) return 'Soft up close, fine for posters';
  return 'Likely to look blurry';
}

// ---------- grids ----------

export type SnapMode = 'nearest' | 'up' | 'down';
/** A value snapped to a grid. Halfway values go up. */
export function snap(value: number, grid: number, mode: SnapMode): number {
  const q = value / grid;
  const k = mode === 'up' ? Math.ceil(q - 1e-9) : mode === 'down' ? Math.floor(q + 1e-9) : Math.floor(q + 0.5 + 1e-9);
  return k * grid + 0; // + 0 turns -0 into 0
}

// ---------- golden ratio ----------

export const PHI = (1 + Math.sqrt(5)) / 2;
/** A whole length split into its larger and smaller golden parts. */
export const goldenSplit = (whole: number) => ({ whole, larger: whole / PHI, smaller: whole / PHI / PHI });
