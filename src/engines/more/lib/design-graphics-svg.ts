// SVG maths for the design-graphics batch: path and transform parsing, the SVG Optimizer, the facts the SVG
// Inspector reports and the two kinds of data URI. Pure functions over the small XML tree in
// ./design-graphics-xml.ts, so everything here is unit tested without a browser.
import {
  attr, elementsOf, localName, parseXml, prefixOf, removeAttr, serializeXml, setAttr, textOf, walk,
  type XDocument, type XElement, type XNode,
} from './design-graphics-xml';

// ---------- numbers ----------

/** A number with at most `d` decimals, written as short as possible: 0.50 → .5, -0.25 → -.25, 3.000 → 3. */
export function fmtNum(v: number, d: number): string {
  if (!Number.isFinite(v)) return String(v);
  const f = 10 ** d;
  let r = Math.round(v * f) / f;
  if (Object.is(r, -0) || Math.abs(r) < 0.5 / f) r = 0;
  let s = Math.abs(r) >= 1e21 ? String(r) : r.toFixed(d);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s.replace(/^(-?)0\./, '$1.');
}
/** Six significant figures, for scale and rotation factors. */
export const fmtSig = (v: number) => {
  if (v === 0 || !Number.isFinite(v)) return fmtNum(v, 0);
  const digits = Math.max(0, 6 - Math.ceil(Math.log10(Math.abs(v))));
  return fmtNum(v, Math.min(digits, 12));
};
/** Joins numbers with the fewest separators: no space before a minus sign or before ".5" after "1.5". */
export function joinNums(parts: string[]): string {
  let out = '';
  for (const p of parts) {
    if (!out) { out = p; continue; }
    const prevHasDot = /\.\d*$/.test(out) && !/[a-zA-Z]$/.test(out);
    out += p.startsWith('-') || (p.startsWith('.') && prevHasDot) || /[a-zA-Z]$/.test(out) ? p : ` ${p}`;
  }
  return out;
}
/** Decimals that keep rounding below 1/10,000 of a drawing this size. */
export const neededDecimals = (size: number) => Math.max(0, Math.min(8, Math.ceil(-Math.log10(Math.max(size, 1e-9) * 1e-4))));

// ---------- path data ----------

export interface PathSeg { cmd: string; args: number[] }
const ARG_COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

/** Parses SVG path data. Returns null when it is not valid all the way through (it is then left alone). */
export function parsePath(d: string): PathSeg[] | null {
  const segs: PathSeg[] = [];
  let i = 0;
  const n = d.length;
  const space = () => { while (i < n && /[\s]/.test(d[i])) i++; };
  const sep = () => { space(); if (d[i] === ',') { i++; space(); return true; } return false; };
  const num = (): number | null => {
    NUM.lastIndex = i;
    const m = NUM.exec(d);
    if (!m) return null;
    i = NUM.lastIndex;
    return Number(m[0]);
  };
  const flag = (): number | null => { const c = d[i]; if (c === '0' || c === '1') { i++; return Number(c); } return null; };
  const group = (cmd: string): number[] | null => {
    const up = cmd.toUpperCase();
    const args: number[] = [];
    for (let k = 0; k < ARG_COUNT[up]; k++) {
      if (k > 0) sep();
      const v = up === 'A' && (k === 3 || k === 4) ? flag() : num();
      if (v === null) return null;
      if (up === 'A' && (k === 0 || k === 1) && v < 0) return null;
      args.push(v);
    }
    return args;
  };
  space();
  while (i < n) {
    const c = d[i];
    if (!/[MmZzLlHhVvCcSsQqTtAa]/.test(c)) return null;
    if (!segs.length && c !== 'M' && c !== 'm') return null;
    i++;
    if (c === 'Z' || c === 'z') { segs.push({ cmd: c, args: [] }); space(); continue; }
    let cmd = c;
    space();
    const first = group(cmd);
    if (!first) return null;
    segs.push({ cmd, args: first });
    for (;;) {
      const comma = sep();
      if (i >= n || /[MmZzLlHhVvCcSsQqTtAa]/.test(d[i])) { if (comma) return null; break; }
      if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
      const more = group(cmd);
      if (!more) return null;
      segs.push({ cmd, args: more });
    }
    space();
  }
  return segs;
}

/** Absolute end points of every segment (and arc radii), to compare two paths in tests. */
export function absolutePoints(segs: PathSeg[]): number[][] {
  let x = 0, y = 0, sx = 0, sy = 0;
  const out: number[][] = [];
  for (const { cmd, args } of segs) {
    const rel = cmd === cmd.toLowerCase();
    const up = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    const pts: number[] = [];
    if (up === 'Z') { x = sx; y = sy; out.push([x, y]); continue; }
    if (up === 'H') { x = ox + args[0]; pts.push(x, y); }
    else if (up === 'V') { y = oy + args[0]; pts.push(x, y); }
    else if (up === 'A') { pts.push(args[0], args[1], args[2], args[3], args[4]); x = ox + args[5]; y = oy + args[6]; pts.push(x, y); }
    else {
      for (let k = 0; k < args.length; k += 2) pts.push(ox + args[k], oy + args[k + 1]);
      x = pts[pts.length - 2]; y = pts[pts.length - 1];
    }
    if (up === 'M') { sx = x; sy = y; }
    out.push(pts);
  }
  return out;
}

/**
 * Writes path data back with numbers rounded to `d` decimals. Relative coordinates are rounded against the
 * rounded position so far, so rounding errors never add up along a long path.
 */
export function roundPath(segs: PathSeg[], d: number): string {
  const r = (v: number) => Math.round(v * 10 ** d) / 10 ** d;
  let tx = 0, ty = 0, rx = 0, ry = 0, stx = 0, sty = 0, srx = 0, sry = 0;
  let out = '';
  let prev = '';
  for (const { cmd, args } of segs) {
    const up = cmd.toUpperCase();
    const rel = cmd !== up;
    const nums: string[] = [];
    if (up === 'Z') {
      out += cmd; prev = cmd;
      tx = stx; ty = sty; rx = srx; ry = sry;
      continue;
    }
    // A point (true position px, py) written relative to the rounded position, or absolute.
    const point = (px: number, py: number) => {
      const wx = rel ? r(px - rx) : r(px), wy = rel ? r(py - ry) : r(py);
      nums.push(fmtNum(wx, d), fmtNum(wy, d));
      return [rel ? rx + wx : wx, rel ? ry + wy : wy];
    };
    const bx = rel ? tx : 0, by = rel ? ty : 0;
    let end: number[];
    if (up === 'H') {
      const px = bx + args[0];
      const w = rel ? r(px - rx) : r(px);
      nums.push(fmtNum(w, d));
      end = [rel ? rx + w : w, ry]; tx = px;
    } else if (up === 'V') {
      const py = by + args[0];
      const w = rel ? r(py - ry) : r(py);
      nums.push(fmtNum(w, d));
      end = [rx, rel ? ry + w : w]; ty = py;
    } else if (up === 'A') {
      nums.push(fmtNum(args[0], d), fmtNum(args[1], d), fmtSig(args[2]), String(args[3]), String(args[4]));
      end = point(bx + args[5], by + args[6]);
      tx = bx + args[5]; ty = by + args[6];
    } else {
      end = [rx, ry];
      for (let k = 0; k < args.length; k += 2) {
        const p = point(bx + args[k], by + args[k + 1]);
        if (k === args.length - 2) end = p;
      }
      tx = bx + args[args.length - 2]; ty = by + args[args.length - 1];
    }
    rx = end[0]; ry = end[1];
    if (up === 'M') { stx = tx; sty = ty; srx = rx; sry = ry; }
    // A repeated command letter can be left out, except after a moveto (extra pairs there mean lineto).
    const letter = cmd === prev && up !== 'M' ? '' : cmd;
    const body = joinNums(nums);
    out += letter ? letter + body : (body.startsWith('-') || (body.startsWith('.') && /\.\d*$/.test(out)) ? body : ` ${body}`);
    prev = cmd === 'M' ? 'L' : cmd === 'm' ? 'l' : cmd;
  }
  return out;
}

// ---------- transforms ----------

export type Matrix = [number, number, number, number, number, number];
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export interface TransformFn { name: string; args: number[] }
const T_ARGS: Record<string, number[]> = { matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewX: [1], skewY: [1] };

export function parseTransform(t: string): TransformFn[] | null {
  const out: TransformFn[] = [];
  const re = /\s*,?\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^()]*)\)\s*/gy;
  let i = 0;
  const s = t.trim();
  if (!s) return [];
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) return null;
    const body = m[2].trim();
    const nums = (body.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
    // Nothing but numbers and separators may be inside the brackets.
    if (body.replace(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g, ' ').replace(/[\s,]+/g, '') !== '') return null;
    if (nums.some((v) => !Number.isFinite(v)) || !T_ARGS[m[1]].includes(nums.length)) return null;
    out.push({ name: m[1], args: nums });
    i = re.lastIndex;
  }
  return out;
}
export function fnMatrix({ name, args: a }: TransformFn): Matrix {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  switch (name) {
    case 'matrix': return [a[0], a[1], a[2], a[3], a[4], a[5]];
    case 'translate': return [1, 0, 0, 1, a[0], a[1] ?? 0];
    case 'scale': return [a[0], 0, 0, a[1] ?? a[0], 0, 0];
    case 'rotate': {
      const c = Math.cos(rad(a[0])), s = Math.sin(rad(a[0]));
      const cx = a[1] ?? 0, cy = a[2] ?? 0;
      return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy];
    }
    case 'skewX': return [1, 0, Math.tan(rad(a[0])), 1, 0, 0];
    default: return [1, Math.tan(rad(a[0])), 0, 1, 0, 0];
  }
}
export const transformMatrix = (fns: TransformFn[]) => fns.reduce((m, f) => multiply(m, fnMatrix(f)), IDENTITY);
/** How much a transform enlarges things (the larger of its two axis scales). */
export const matrixScale = (m: Matrix) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) || 1;

const isIdentityFn = (f: TransformFn) => {
  const a = f.args;
  if (f.name === 'translate') return a[0] === 0 && (a[1] ?? 0) === 0;
  if (f.name === 'scale') return a[0] === 1 && (a[1] ?? 1) === 1;
  if (f.name === 'rotate' || f.name === 'skewX' || f.name === 'skewY') return a[0] % 360 === 0;
  return a[0] === 1 && a[1] === 0 && a[2] === 0 && a[3] === 1 && a[4] === 0 && a[5] === 0;
};

/** A transform list written short: translations rounded like coordinates, the rest to six significant figures. */
export function writeTransform(fns: TransformFn[], d: number | null): string {
  const kept = fns.filter((f) => !isIdentityFn(f));
  const pos = (v: number) => (d === null ? String(v) : fmtNum(v, d));
  const sig = (v: number) => (d === null ? String(v) : fmtSig(v));
  return kept.map((f) => {
    const a = f.args;
    let nums: string[];
    if (f.name === 'translate') nums = (a[1] ?? 0) === 0 ? [pos(a[0])] : [pos(a[0]), pos(a[1])];
    else if (f.name === 'scale') nums = a.length === 2 && a[0] !== a[1] ? [sig(a[0]), sig(a[1])] : [sig(a[0])];
    else if (f.name === 'rotate') nums = a.length === 3 ? [sig(a[0]), pos(a[1]), pos(a[2])] : [sig(a[0])];
    else if (f.name === 'matrix') nums = [sig(a[0]), sig(a[1]), sig(a[2]), sig(a[3]), pos(a[4]), pos(a[5])];
    else nums = [sig(a[0])];
    return `${f.name}(${joinNums(nums)})`;
  }).join(' ');
}

// ---------- colours ----------

export const NAMED_COLORS: Record<string, string> = {
  aliceblue: '#f0f8ff', antiquewhite: '#faebd7', aqua: '#00ffff', aquamarine: '#7fffd4', azure: '#f0ffff', beige: '#f5f5dc', bisque: '#ffe4c4', black: '#000000',
  blanchedalmond: '#ffebcd', blue: '#0000ff', blueviolet: '#8a2be2', brown: '#a52a2a', burlywood: '#deb887', cadetblue: '#5f9ea0', chartreuse: '#7fff00',
  chocolate: '#d2691e', coral: '#ff7f50', cornflowerblue: '#6495ed', cornsilk: '#fff8dc', crimson: '#dc143c', cyan: '#00ffff', darkblue: '#00008b',
  darkcyan: '#008b8b', darkgoldenrod: '#b8860b', darkgray: '#a9a9a9', darkgreen: '#006400', darkgrey: '#a9a9a9', darkkhaki: '#bdb76b', darkmagenta: '#8b008b',
  darkolivegreen: '#556b2f', darkorange: '#ff8c00', darkorchid: '#9932cc', darkred: '#8b0000', darksalmon: '#e9967a', darkseagreen: '#8fbc8f',
  darkslateblue: '#483d8b', darkslategray: '#2f4f4f', darkslategrey: '#2f4f4f', darkturquoise: '#00ced1', darkviolet: '#9400d3', deeppink: '#ff1493',
  deepskyblue: '#00bfff', dimgray: '#696969', dimgrey: '#696969', dodgerblue: '#1e90ff', firebrick: '#b22222', floralwhite: '#fffaf0', forestgreen: '#228b22',
  fuchsia: '#ff00ff', gainsboro: '#dcdcdc', ghostwhite: '#f8f8ff', gold: '#ffd700', goldenrod: '#daa520', gray: '#808080', green: '#008000',
  greenyellow: '#adff2f', grey: '#808080', honeydew: '#f0fff0', hotpink: '#ff69b4', indianred: '#cd5c5c', indigo: '#4b0082', ivory: '#fffff0', khaki: '#f0e68c',
  lavender: '#e6e6fa', lavenderblush: '#fff0f5', lawngreen: '#7cfc00', lemonchiffon: '#fffacd', lightblue: '#add8e6', lightcoral: '#f08080',
  lightcyan: '#e0ffff', lightgoldenrodyellow: '#fafad2', lightgray: '#d3d3d3', lightgreen: '#90ee90', lightgrey: '#d3d3d3', lightpink: '#ffb6c1',
  lightsalmon: '#ffa07a', lightseagreen: '#20b2aa', lightskyblue: '#87cefa', lightslategray: '#778899', lightslategrey: '#778899', lightsteelblue: '#b0c4de',
  lightyellow: '#ffffe0', lime: '#00ff00', limegreen: '#32cd32', linen: '#faf0e6', magenta: '#ff00ff', maroon: '#800000', mediumaquamarine: '#66cdaa',
  mediumblue: '#0000cd', mediumorchid: '#ba55d3', mediumpurple: '#9370db', mediumseagreen: '#3cb371', mediumslateblue: '#7b68ee', mediumspringgreen: '#00fa9a',
  mediumturquoise: '#48d1cc', mediumvioletred: '#c71585', midnightblue: '#191970', mintcream: '#f5fffa', mistyrose: '#ffe4e1', moccasin: '#ffe4b5',
  navajowhite: '#ffdead', navy: '#000080', oldlace: '#fdf5e6', olive: '#808000', olivedrab: '#6b8e23', orange: '#ffa500', orangered: '#ff4500', orchid: '#da70d6',
  palegoldenrod: '#eee8aa', palegreen: '#98fb98', paleturquoise: '#afeeee', palevioletred: '#db7093', papayawhip: '#ffefd5', peachpuff: '#ffdab9', peru: '#cd853f',
  pink: '#ffc0cb', plum: '#dda0dd', powderblue: '#b0e0e6', purple: '#800080', rebeccapurple: '#663399', red: '#ff0000', rosybrown: '#bc8f8f', royalblue: '#4169e1',
  saddlebrown: '#8b4513', salmon: '#fa8072', sandybrown: '#f4a460', seagreen: '#2e8b57', seashell: '#fff5ee', sienna: '#a0522d', silver: '#c0c0c0', skyblue: '#87ceeb',
  slateblue: '#6a5acd', slategray: '#708090', slategrey: '#708090', snow: '#fffafa', springgreen: '#00ff7f', steelblue: '#4682b4', tan: '#d2b48c', teal: '#008080',
  thistle: '#d8bfd8', tomato: '#ff6347', turquoise: '#40e0d0', violet: '#ee82ee', wheat: '#f5deb3', white: '#ffffff', whitesmoke: '#f5f5f5', yellow: '#ffff00',
  yellowgreen: '#9acd32',
};
const SHORT_NAME: Record<string, string> = {};
for (const [name, hex] of Object.entries(NAMED_COLORS)) {
  const short = shortHex(hex);
  if (name.length < short.length && !SHORT_NAME[short]) SHORT_NAME[short] = name;
}
function shortHex(hex: string): string {
  const h = hex.toLowerCase();
  return /^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/.test(h) ? `#${h[1]}${h[3]}${h[5]}` : h;
}
/** The same colour, written as short as possible: rgb(255,255,255) → #fff, #FF0000 → red. Unknown values pass through. */
export function minifyColor(v: string): string {
  const t = v.trim();
  let hex: string | null = null;
  if (/^#[0-9a-f]{6}$/i.test(t) || /^#[0-9a-f]{3}$/i.test(t)) hex = t.length === 4 ? `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase() : t.toLowerCase();
  else if (NAMED_COLORS[t.toLowerCase()]) hex = NAMED_COLORS[t.toLowerCase()];
  else {
    const m = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(t);
    if (m && [m[1], m[2], m[3]].every((x) => Number(x) <= 255)) hex = `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  }
  if (!hex) return v;
  const short = shortHex(hex);
  const best = SHORT_NAME[short] ?? short;
  return best.length <= t.length ? best : t;
}

// ---------- the optimiser ----------

/** Namespaces that only editors read. Their elements and attributes never change how an SVG looks. */
export const EDITOR_NS = new Set([
  'http://www.inkscape.org/namespaces/inkscape', 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd', 'http://inkscape.sourceforge.net/DTD/sodipodi-0.dtd',
  'http://ns.adobe.com/AdobeIllustrator/10.0/', 'http://ns.adobe.com/Graphs/1.0/', 'http://ns.adobe.com/AdobeSVGViewerExtensions/3.0/',
  'http://ns.adobe.com/Variables/1.0/', 'http://ns.adobe.com/SaveForWeb/1.0/', 'http://ns.adobe.com/Extensibility/1.0/', 'http://ns.adobe.com/Flows/1.0/',
  'http://ns.adobe.com/ImageReplacement/1.0/', 'http://ns.adobe.com/GenericCustomNamespace/1.0/', 'http://ns.adobe.com/XPath/1.0/',
  'http://schemas.microsoft.com/visio/2003/SVGExtensions/', 'http://taptrix.com/vectorillustrator/svg_extensions', 'http://www.figma.com/figma/ns',
  'http://www.bohemiancoding.com/sketch/ns', 'http://www.serif.com/', 'http://www.vector.evaxdesign.sk', 'http://www.sketchapp.com/',
  'http://purl.org/dc/elements/1.1/', 'http://creativecommons.org/ns#', 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'http://web.resource.org/cc/',
]);

/** Inherited presentation attributes, with their initial values. */
const INHERITED: Record<string, string[]> = {
  fill: ['#000'], 'fill-opacity': ['1'], 'fill-rule': ['nonzero'], 'clip-rule': ['nonzero'], stroke: ['none'], 'stroke-width': ['1', '1px'],
  'stroke-opacity': ['1'], 'stroke-linecap': ['butt'], 'stroke-linejoin': ['miter'], 'stroke-miterlimit': ['4'], 'stroke-dasharray': ['none'],
  'stroke-dashoffset': ['0', '0px'], visibility: ['visible'], 'font-style': ['normal'], 'font-weight': ['normal', '400'], 'font-variant': ['normal'],
  'font-stretch': ['normal'], 'text-anchor': ['start'], 'letter-spacing': ['normal'], 'word-spacing': ['normal'], 'color-interpolation-filters': ['linearRGB'],
  'color-interpolation': ['sRGB'], 'paint-order': ['normal'], 'shape-rendering': ['auto'], 'text-rendering': ['auto'], 'image-rendering': ['auto'],
  color: [], cursor: [], direction: [], 'font-family': [], 'font-size': [], 'font-size-adjust': [], marker: [], 'marker-start': [], 'marker-mid': [], 'marker-end': [],
  'pointer-events': [], 'writing-mode': [], 'glyph-orientation-vertical': [], 'glyph-orientation-horizontal': [], 'color-rendering': [], font: [],
};
const NOT_INHERITED = new Set(['alignment-baseline', 'baseline-shift', 'clip', 'clip-path', 'display', 'dominant-baseline', 'enable-background', 'filter',
  'flood-color', 'flood-opacity', 'lighting-color', 'mask', 'opacity', 'overflow', 'stop-color', 'stop-opacity', 'text-decoration', 'transform', 'unicode-bidi',
  'mix-blend-mode', 'isolation', 'vector-effect', 'transform-origin', 'transform-box']);
const PRESENTATION = new Set([...Object.keys(INHERITED), ...NOT_INHERITED]);
const COLOR_ATTRS = new Set(['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color']);
const ANIMATION = new Set(['animate', 'set', 'animateTransform', 'animateMotion', 'animateColor']);
/** Defaults of attributes that are not inherited, by element ('*' = any). Gradients and patterns only when they do not borrow from another. */
const DEFAULTS: Record<string, Record<string, string[]>> = {
  '*': { opacity: ['1'], display: ['inline'], preserveAspectRatio: ['xMidYMid meet', 'xMidYMid'] },
  rect: { x: ['0'], y: ['0'] }, image: { x: ['0'], y: ['0'] }, use: { x: ['0'], y: ['0'] }, foreignObject: { x: ['0'], y: ['0'] },
  circle: { cx: ['0'], cy: ['0'] }, ellipse: { cx: ['0'], cy: ['0'] }, line: { x1: ['0'], y1: ['0'], x2: ['0'], y2: ['0'] },
  stop: { 'stop-opacity': ['1'], 'stop-color': ['#000'] },
  clipPath: { clipPathUnits: ['userSpaceOnUse'] },
  mask: { maskUnits: ['objectBoundingBox'], maskContentUnits: ['userSpaceOnUse'], x: ['-10%'], y: ['-10%'], width: ['120%'], height: ['120%'] },
  marker: { markerUnits: ['strokeWidth'], refX: ['0'], refY: ['0'], markerWidth: ['3'], markerHeight: ['3'], orient: ['0'] },
  feFlood: { 'flood-opacity': ['1'], 'flood-color': ['#000'] },
};
const HREF_DEFAULTS: Record<string, Record<string, string[]>> = {
  linearGradient: { x1: ['0', '0%'], y1: ['0', '0%'], x2: ['100%', '1'], y2: ['0', '0%'], gradientUnits: ['objectBoundingBox'], spreadMethod: ['pad'] },
  radialGradient: { cx: ['50%', '.5'], cy: ['50%', '.5'], r: ['50%', '.5'], gradientUnits: ['objectBoundingBox'], spreadMethod: ['pad'] },
  pattern: { patternUnits: ['objectBoundingBox'], patternContentUnits: ['userSpaceOnUse'], x: ['0'], y: ['0'] },
  filter: { filterUnits: ['objectBoundingBox'], primitiveUnits: ['userSpaceOnUse'], x: ['-10%'], y: ['-10%'], width: ['120%'], height: ['120%'] },
};
const POSITION_ATTRS = new Set(['x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr', 'stroke-width',
  'stroke-dashoffset', 'font-size', 'refX', 'refY', 'markerWidth', 'markerHeight', 'dx', 'dy', 'stroke-dasharray', 'startOffset', 'textLength']);
const OPACITY_ATTRS = new Set(['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity', 'flood-opacity']);
const TAKES_TRANSFORM = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use', 'image', 'a', 'switch']);
const KEEP_TEXT = new Set(['text', 'tspan', 'textPath', 'title', 'desc', 'style', 'script', 'foreignObject']);
const NUMBER_RE = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)(px|%|em|ex|pt|pc|cm|mm|in|deg)?\s*$/;

export type Precision = number | 'auto' | null;
export interface OptimizeOptions {
  /** Decimal places for numbers, 'auto' to choose from the drawing's size, null to leave numbers alone. */
  precision: Precision;
  collapseGroups: boolean;
  removeDefaults: boolean;
  removeUnusedIds: boolean;
  pretty?: boolean;
}
export const OPTIMIZE_DEFAULTS: OptimizeOptions = { precision: 'auto', collapseGroups: true, removeDefaults: true, removeUnusedIds: true, pretty: false };

export interface OptimizeResult {
  output: string;
  before: number;
  after: number;
  /** Decimal places used for the drawing's own coordinates (null when numbers were kept). */
  decimals: number | null;
  changes: string[];
}

/** Splits a style attribute into declarations, keeping semicolons inside brackets and quotes. */
export function parseStyle(style: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0, quote = '', cur = '';
  const push = () => {
    const k = cur.indexOf(':');
    if (k > 0) out.push([cur.slice(0, k).trim().toLowerCase(), cur.slice(k + 1).trim()]);
    cur = '';
  };
  for (const c of style) {
    if (quote) { if (c === quote) quote = ''; cur += c; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) { push(); continue; }
    cur += c;
  }
  push();
  return out;
}
const styleValue = (el: XElement, prop: string) => {
  const s = attr(el, 'style');
  if (!s) return undefined;
  const found = parseStyle(s).filter(([k]) => k === prop);
  return found.length ? found[found.length - 1][1] : undefined;
};
const bytes = (s: string) => new TextEncoder().encode(s).length;
const byteLen = bytes;

function rootSize(root: XElement): number {
  const vb = (attr(root, 'viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return Math.max(vb[2], vb[3]);
  const w = parseFloat(attr(root, 'width') ?? ''), h = parseFloat(attr(root, 'height') ?? '');
  const m = Math.max(Number.isFinite(w) ? w : 0, Number.isFinite(h) ? h : 0);
  return m > 0 && !/%/.test(`${attr(root, 'width')}${attr(root, 'height')}`) ? m : 100;
}
const viewBoxSize = (el: XElement): number | null => {
  const vb = (attr(el, 'viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  return vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 ? Math.max(vb[2], vb[3]) : null;
};
const hasHref = (el: XElement) => el.attrs.some((a) => a.name === 'href' || a.name === 'xlink:href');

export function optimizeSvg(source: string, opts: OptimizeOptions = OPTIMIZE_DEFAULTS): OptimizeResult {
  const doc: XDocument = parseXml(source);
  const root = doc.root;
  if (localName(root.name) !== 'svg') throw new Error('This is XML, but not an SVG: its root element is not <svg>.');
  const counts = { comments: 0, metadata: 0, editor: 0, empty: 0, defaults: 0, groups: 0, ids: 0, whitespace: 0 };

  // Facts about the whole document that decide which changes are safe.
  let hasStyle = false, hasUse = false, hasScript = false, hasAnimation = false, hasSymbol = false;
  walk(root, (e) => {
    const n = localName(e.name);
    if (n === 'style') hasStyle = true;
    if (n === 'use') hasUse = true;
    if (n === 'script') hasScript = true;
    if (ANIMATION.has(n)) hasAnimation = true;
    if (n === 'symbol' || n === 'view') hasSymbol = true;
  });

  // Prefixes that point at editor namespaces.
  const editorPrefixes = new Set<string>();
  walk(root, (e) => { for (const a of e.attrs) if (a.name.startsWith('xmlns:') && EDITOR_NS.has(a.value)) editorPrefixes.add(a.name.slice(6)); });
  const isEditor = (name: string) => editorPrefixes.has(prefixOf(name));

  // Top level: drop the XML declaration, the doctype (its entities are already expanded) and comments.
  doc.children = doc.children.filter((n) => {
    if (n.type === 'pi' && n.target.toLowerCase() === 'xml') return false;
    if (n.type === 'doctype') return false;
    if (n.type === 'comment' && !n.value.startsWith('!')) { counts.comments++; return false; }
    return true;
  });

  const base = rootSize(root);
  const baseDecimals = opts.precision === null ? null : opts.precision === 'auto' ? neededDecimals(base) : opts.precision;
  const decimalsFor = (size: number) => (baseDecimals === null ? null : Math.max(0, Math.min(10, baseDecimals + neededDecimals(size) - neededDecimals(base))));

  const roundNumberAttr = (value: string, d: number | null, pctD: number | null): string => {
    if (d === null) return value;
    if (value.includes(',') || /\s\S/.test(value.trim())) {
      const parts = value.trim().split(/[\s,]+/);
      if (!parts.every((p) => NUMBER_RE.test(p))) return value;
      return parts.map((p) => roundNumberAttr(p, d, pctD)).join(' ');
    }
    const m = NUMBER_RE.exec(value);
    if (!m) return value;
    const unit = m[2] ?? '';
    const dd = unit === '%' ? (pctD ?? d) : d;
    const n = fmtNum(Number(m[1]), dd);
    return n + (n === '0' && unit !== '%' && unit !== 'deg' ? '' : unit);
  };

  interface Ctx { size: number; inherited: Map<string, string>; text: boolean; foreign: boolean; bbox: boolean }

  const process = (el: XElement, ctx: Ctx, parent: XElement | null) => {
    const name = localName(el.name);

    // Attributes: editor data, empty values, colours, numbers, defaults.
    const next: typeof el.attrs = [];
    const href = hasHref(el);
    for (const a of el.attrs) {
      let v = a.value;
      const n = a.name;
      if (isEditor(n) || (n.startsWith('xmlns:') && EDITOR_NS.has(v))) { counts.editor++; continue; }
      if (ctx.foreign) { next.push(a); continue; }
      if (n === 'enable-background' || (n === 'version' && !parent) || (n === 'xml:space' && !parent && !hasTextBelow(el))) { counts.editor++; continue; }
      if (v.trim() === '' && (PRESENTATION.has(n) || n === 'id' || n === 'class' || n === 'style')) { counts.empty++; continue; }
      if (n === 'style') {
        const decls = parseStyle(v).filter(([k, val]) => k !== 'enable-background' && val !== '');
        if (!decls.length) { counts.empty++; continue; }
        v = decls.map(([k, val]) => `${k}:${COLOR_ATTRS.has(k) ? minifyColor(val) : val}`).join(';');
      }
      if (COLOR_ATTRS.has(n)) v = minifyColor(v);
      next.push({ name: n, value: v });
    }
    el.attrs = next;
    if (ctx.foreign) { cleanChildren(el, ctx, parent); return; }

    // The size of this element's own coordinate system, for rounding.
    const tAttr = name === 'linearGradient' || name === 'radialGradient' ? 'gradientTransform' : name === 'pattern' ? 'patternTransform' : 'transform';
    const tfns = attr(el, tAttr) !== undefined ? parseTransform(attr(el, tAttr)!) : [];
    let own = ctx.size;
    const isGradient = name === 'linearGradient' || name === 'radialGradient';
    if (isGradient && (attr(el, 'gradientUnits') ?? 'objectBoundingBox') === 'objectBoundingBox') own = 1;
    if (tfns) own = own / matrixScale(transformMatrix(tfns));
    const d = decimalsFor(own);
    const parentD = decimalsFor(isGradient && (attr(el, 'gradientUnits') ?? 'objectBoundingBox') === 'objectBoundingBox' ? 1 : ctx.size);
    const pctD = decimalsFor(100);
    // The element's own box (x, y, width, height) of masks, patterns and filters is in their *Units.
    const unitsBox = (name === 'mask' && (attr(el, 'maskUnits') ?? 'objectBoundingBox') === 'objectBoundingBox')
      || (name === 'pattern' && (attr(el, 'patternUnits') ?? 'objectBoundingBox') === 'objectBoundingBox')
      || (name === 'filter' && (attr(el, 'filterUnits') ?? 'objectBoundingBox') === 'objectBoundingBox');

    for (const a of el.attrs) {
      const n = a.name;
      if (n === tAttr && tfns) a.value = writeTransform(tfns, parentD);
      else if (n === 'd' && name === 'path' && d !== null) { const segs = parsePath(a.value); if (segs) a.value = roundPath(segs, d); }
      else if ((n === 'points') && d !== null && (name === 'polyline' || name === 'polygon')) {
        const nums = a.value.trim().split(/[\s,]+/).map(Number);
        if (nums.length % 2 === 0 && nums.every(Number.isFinite)) a.value = joinNums(nums.map((v) => fmtNum(v, d)));
      } else if (n === 'viewBox' && d !== null) {
        const vb = a.value.trim().split(/[\s,]+/).map(Number);
        const vd = decimalsFor(viewBoxSize(el) ?? own);
        if (vb.length === 4 && vb.every(Number.isFinite) && vd !== null) a.value = vb.map((v) => fmtNum(v, vd)).join(' ');
      } else if (OPACITY_ATTRS.has(n) && d !== null) a.value = roundNumberAttr(a.value, Math.max(3, baseDecimals ?? 3), 1);
      else if (n === 'offset' && name === 'stop' && d !== null) a.value = roundNumberAttr(a.value, decimalsFor(1), pctD);
      else if (POSITION_ATTRS.has(n) && d !== null && (name !== 'svg' || parent)) {
        const box = unitsBox && ['x', 'y', 'width', 'height'].includes(n);
        a.value = roundNumberAttr(a.value, box ? decimalsFor(1) : d, pctD);
      }
    }
    if (attr(el, tAttr) === '') { removeAttr(el, tAttr); counts.defaults++; }

    // Defaults that are not inherited: always safe to drop.
    if (opts.removeDefaults) {
      const lists = [DEFAULTS['*'], DEFAULTS[name], href ? undefined : HREF_DEFAULTS[name]];
      if (name === 'svg') lists.push({ x: ['0', '0px'], y: ['0', '0px'] });
      el.attrs = el.attrs.filter((a) => {
        for (const l of lists) if (l?.[a.name]?.includes(a.value.trim())) { counts.defaults++; return false; }
        return true;
      });
      // Inherited ones: only when the value is what the element would inherit anyway, and nothing else
      // (a stylesheet, or a <use> passing its own values down) could step in.
      if (!hasStyle && !hasUse) {
        el.attrs = el.attrs.filter((a) => {
          const init = INHERITED[a.name];
          if (!init || !init.length) return true;
          if (styleValue(el, a.name) !== undefined) return true;
          const from = ctx.inherited.get(a.name);
          const same = from !== undefined ? norm(from) === norm(a.value) : init.map(norm).includes(norm(a.value));
          if (same) { counts.defaults++; return false; }
          return true;
        });
      }
    }

    // What children inherit from here.
    const inherited = new Map(ctx.inherited);
    for (const a of el.attrs) if (INHERITED[a.name]) inherited.set(a.name, a.value);
    const style = attr(el, 'style');
    if (style) for (const [k, v] of parseStyle(style)) if (INHERITED[k]) inherited.set(k, v);

    // The size of the coordinate system the children draw in.
    const vbs = viewBoxSize(el);
    let childSize = isGradient ? ctx.size : own;
    if (vbs !== null && (name === 'svg' || name === 'symbol' || name === 'marker' || name === 'pattern')) childSize = vbs;
    else if (name === 'clipPath' && attr(el, 'clipPathUnits') === 'objectBoundingBox') childSize = 1;
    else if (name === 'mask' && attr(el, 'maskContentUnits') === 'objectBoundingBox') childSize = 1;
    else if (name === 'pattern' && attr(el, 'patternContentUnits') === 'objectBoundingBox') childSize = 1;
    else if (name === 'filter') childSize = attr(el, 'primitiveUnits') === 'objectBoundingBox' ? 1 : ctx.size;
    const childCtx: Ctx = {
      size: childSize, inherited,
      // Only text elements show their white space; xml:space on a container changes nothing outside them.
      text: ctx.text || KEEP_TEXT.has(name),
      foreign: name === 'foreignObject', bbox: ctx.bbox,
    };
    cleanChildren(el, childCtx, parent);
  };

  const cleanChildren = (el: XElement, ctx: Ctx, _parent: XElement | null) => {
    const name = localName(el.name);
    const kept: XNode[] = [];
    for (const c of el.children) {
      if (c.type === 'comment') { if (c.value.startsWith('!')) kept.push(c); else counts.comments++; continue; }
      if (c.type === 'text') {
        if (!ctx.text && !ctx.foreign && c.value.trim() === '') { counts.whitespace++; continue; }
        kept.push(c); continue;
      }
      if (c.type !== 'element') { kept.push(c); continue; }
      const cn = localName(c.name);
      if (!ctx.foreign && (isEditor(c.name) || (cn === 'metadata' && !prefixOf(c.name)))) { counts.metadata++; continue; }
      if (!ctx.foreign && cn === 'desc' && /^\s*(Created|Generated) (with|by|using)\b/i.test(textOf(c))) { counts.metadata++; continue; }
      process(c, ctx, el);
      kept.push(c);
    }
    el.children = kept;
    if (ctx.foreign) return;

    // Empty groups and empty <defs> draw nothing.
    el.children = el.children.filter((c) => {
      if (c.type !== 'element') return true;
      const cn = localName(c.name);
      const empty = c.children.every((x) => x.type === 'text' && x.value.trim() === '');
      if (empty && ((cn === 'g' && attr(c, 'id') === undefined) || cn === 'defs')) { counts.empty++; return false; }
      return true;
    });

    // Collapse groups: a <g> with no attributes is replaced by its children; a <g> with only a transform and
    // inherited values around one child passes them to that child.
    if (opts.collapseGroups && !hasStyle && name !== 'switch' && !ctx.text) {
      const out: XNode[] = [];
      for (const c of el.children) {
        if (c.type !== 'element' || localName(c.name) !== 'g' || prefixOf(c.name)) { out.push(c); continue; }
        const kids = elementsOf(c);
        const onlyElements = c.children.every((x) => x.type === 'element');
        const animated = kids.some((k) => ANIMATION.has(localName(k.name)));
        if (!onlyElements || animated) { out.push(c); continue; }
        if (c.attrs.length === 0) { out.push(...c.children); counts.groups++; continue; }
        if (kids.length !== 1) { out.push(c); continue; }
        const child = kids[0];
        const movable = c.attrs.every((a) => a.name === 'transform' || (INHERITED[a.name] !== undefined && a.name !== 'font'));
        if (!movable || attr(child, 'id') !== undefined || !TAKES_TRANSFORM.has(localName(child.name)) || prefixOf(child.name)) { out.push(c); continue; }
        if (attr(c, 'transform') !== undefined && styleValue(child, 'transform') !== undefined) { out.push(c); continue; }
        for (const a of c.attrs) {
          if (a.name === 'transform') {
            const own = attr(child, 'transform');
            setAttr(child, 'transform', own ? `${a.value} ${own}` : a.value);
            const moved = child.attrs.find((x) => x.name === 'transform')!;
            child.attrs = [moved, ...child.attrs.filter((x) => x !== moved)];
          } else if (attr(child, a.name) === undefined) child.attrs.push({ name: a.name, value: a.value });
        }
        out.push(child);
        counts.groups++;
      }
      el.children = out;
    }
  };

  // The root: its own attributes, then everything below it.
  process(root, { size: base, inherited: new Map(), text: false, foreign: false, bbox: false }, null);

  // Ids nothing points at (not in files with styles, scripts, animation or symbols, where they may be used).
  if (opts.removeUnusedIds && !hasStyle && !hasScript && !hasAnimation && !hasSymbol) {
    const used = new Set<string>();
    walk(root, (e) => {
      for (const a of e.attrs) {
        for (const m of a.value.matchAll(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g)) used.add(m[1]);
        if ((a.name === 'href' || a.name === 'xlink:href') && a.value.startsWith('#')) used.add(a.value.slice(1));
        if (a.name === 'aria-labelledby' || a.name === 'aria-describedby') for (const id of a.value.split(/\s+/)) used.add(id);
      }
    });
    walk(root, (e) => {
      const id = attr(e, 'id');
      if (id !== undefined && !used.has(id) && localName(e.name) !== 'svg') { removeAttr(e, 'id'); counts.ids++; }
    });
  }

  // Namespace declarations nothing uses any more.
  const usedPrefixes = new Set<string>();
  walk(root, (e) => { usedPrefixes.add(prefixOf(e.name)); for (const a of e.attrs) if (!a.name.startsWith('xmlns')) usedPrefixes.add(prefixOf(a.name)); });
  walk(root, (e) => { e.attrs = e.attrs.filter((a) => !a.name.startsWith('xmlns:') || usedPrefixes.has(a.name.slice(6)) || a.name === 'xmlns:xml'); });

  const output = serializeXml(doc, { pretty: opts.pretty });
  const changes: string[] = [];
  if (counts.comments) changes.push(`${counts.comments} comment${counts.comments === 1 ? '' : 's'}`);
  if (counts.metadata) changes.push(`${counts.metadata} metadata or editor element${counts.metadata === 1 ? '' : 's'}`);
  if (counts.editor) changes.push(`${counts.editor} editor attribute${counts.editor === 1 ? '' : 's'}`);
  if (counts.defaults) changes.push(`${counts.defaults} default value${counts.defaults === 1 ? '' : 's'}`);
  if (counts.empty) changes.push(`${counts.empty} empty attribute${counts.empty === 1 ? '' : 's'} or group${counts.empty === 1 ? '' : 's'}`);
  if (counts.groups) changes.push(`${counts.groups} group${counts.groups === 1 ? '' : 's'} collapsed`);
  if (counts.ids) changes.push(`${counts.ids} unused id${counts.ids === 1 ? '' : 's'}`);
  return { output, before: byteLen(source), after: byteLen(output), decimals: baseDecimals, changes };
}

const norm = (v: string) => {
  const t = minifyColor(v.trim().toLowerCase());
  const m = NUMBER_RE.exec(t);
  return m && (!m[2] || m[2] === 'px') ? String(Number(m[1])) : t;
};
function hasTextBelow(el: XElement): boolean {
  let found = false;
  walk(el, (e) => { if (KEEP_TEXT.has(localName(e.name)) && localName(e.name) !== 'title' && localName(e.name) !== 'desc') found = true; });
  return found;
}

// ---------- the inspector ----------

export interface SvgImage { kind: string; size: string; external: boolean }
export interface SvgReport {
  width?: string; height?: string; viewBox?: string;
  total: number;
  counts: [string, number][];
  ids: string[];
  colours: string[];
  fonts: string[];
  images: SvgImage[];
  scripts: number;
  handlers: string[];
  externalLinks: string[];
  foreignObjects: number;
  jsUrls: number;
  embeddedFonts: number;
  hasNamespace: boolean;
}

const COLOUR_RE = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{4}\b|#[0-9a-f]{3}\b|\b(?:rgba?|hsla?)\([^)]*\)|\b[a-z]{3,20}\b/gi;
const PAINT_PROPS = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color'];

/** Colours named in a CSS value (hex, rgb(), hsl() or a colour name). */
export function coloursIn(value: string): string[] {
  const out: string[] = [];
  const v = value.replace(/url\([^)]*\)/gi, ' ');
  for (const m of v.matchAll(COLOUR_RE)) {
    const t = m[0].toLowerCase();
    if (t.startsWith('#') || t.startsWith('rgb') || t.startsWith('hsl')) out.push(t.replace(/\s+/g, ''));
    else if (NAMED_COLORS[t]) out.push(t);
  }
  return out;
}
/** The colour as #rrggbb when it is one (names and short hex), else as written. */
export function canonicalColour(c: string): string {
  if (NAMED_COLORS[c]) return NAMED_COLORS[c];
  if (/^#[0-9a-f]{3}$/.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  const m = /^rgba?\((\d{1,3}),(\d{1,3}),(\d{1,3})(?:,(?:1|1\.0+))?\)$/.exec(c);
  if (m && [m[1], m[2], m[3]].every((x) => Number(x) <= 255)) return `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  return c;
}
const isExternal = (url: string) => {
  const u = url.trim();
  return u !== '' && !u.startsWith('#') && !/^data:/i.test(u) && !/^javascript:/i.test(u);
};

/** Facts about an SVG tree: what it holds, the colours and fonts it uses, and anything that could run or load. */
export function inspectSvg(root: XElement): SvgReport {
  const counts = new Map<string, number>();
  const ids: string[] = [];
  const colours = new Set<string>();
  const fonts = new Set<string>();
  const images: SvgImage[] = [];
  const handlers: string[] = [];
  const links = new Set<string>();
  let scripts = 0, foreign = 0, jsUrls = 0, embeddedFonts = 0, total = 0;
  const addFonts = (v: string) => { for (const f of v.split(',')) { const t = f.trim().replace(/^["']|["']$/g, ''); if (t && !/^(inherit|initial)$/i.test(t)) fonts.add(t); } };
  const readCss = (css: string) => {
    for (const m of css.matchAll(/(?:^|[;{\s])(fill|stroke|stop-color|flood-color|lighting-color|color|background(?:-color)?)\s*:\s*([^;}]+)/gi)) for (const c of coloursIn(m[2])) colours.add(c);
    for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/gi)) if (!/@font-face/i.test(css.slice(Math.max(0, (m.index ?? 0) - 200), m.index))) addFonts(m[1]);
    for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) { if (/^javascript:/i.test(m[1])) jsUrls++; else if (isExternal(m[1])) links.add(m[1]); }
    for (const m of css.matchAll(/@import\s+(?:url\()?\s*['"]?([^'");\s]+)/gi)) links.add(m[1]);
    embeddedFonts += (css.match(/@font-face/gi) ?? []).length;
  };
  walk(root, (e) => {
    total++;
    const n = localName(e.name);
    counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
    if (n === 'script') scripts++;
    if (n === 'foreignObject') foreign++;
    if (n === 'style') readCss(textOf(e));
    for (const a of e.attrs) {
      const an = a.name.toLowerCase();
      if (an === 'id') ids.push(a.value);
      if (/^on[a-z]+$/.test(an)) handlers.push(`${a.name} on <${e.name}>`);
      if (PAINT_PROPS.includes(an)) for (const c of coloursIn(a.value)) colours.add(c);
      if (an === 'font-family') addFonts(a.value);
      if (an === 'style') readCss(a.value);
      if (an === 'href' || an === 'xlink:href' || an === 'src') {
        if (/^\s*javascript:/i.test(a.value)) jsUrls++;
        else if ((n === 'image' || n === 'feImage') && /^data:/i.test(a.value.trim())) {
          const m = /^data:([^;,]*)(;base64)?,(.*)$/is.exec(a.value.trim());
          const raw = m?.[3] ?? '';
          const b64 = raw.replace(/\s/g, '');
          const size = m?.[2] ? Math.floor((b64.length * 3) / 4) - (b64.match(/=+$/)?.[0].length ?? 0) : decodeURIComponentSafe(raw).length;
          images.push({ kind: m?.[1] || 'unknown type', size: fmtBytes(size), external: false });
        } else if (isExternal(a.value)) {
          links.add(a.value.trim());
          if (n === 'image' || n === 'feImage') images.push({ kind: 'linked file', size: a.value.trim(), external: true });
        }
      }
    }
  });
  return {
    width: attr(root, 'width'), height: attr(root, 'height'), viewBox: attr(root, 'viewBox'),
    total,
    counts: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    ids, colours: [...colours], fonts: [...fonts], images, scripts, handlers, externalLinks: [...links], foreignObjects: foreign, jsUrls, embeddedFonts,
    hasNamespace: attr(root, 'xmlns') === 'http://www.w3.org/2000/svg',
  };
}
const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

// ---------- data URIs ----------

export interface DataUris { encoded: string; base64: string; quotes: 'swapped' | 'encoded' | 'none'; tidied: boolean }

/**
 * Two data URIs for an SVG. The URL-encoded one keeps the text readable and is usually smaller: runs of white
 * space become one space (unless the file keeps its spacing), double quotes become single quotes where the
 * file has none of its own, and only the characters that must be escaped are.
 */
export function svgDataUris(svg: string): DataUris {
  const trimmed = svg.replace(/^﻿/, '').trim();
  const keepSpace = /xml:space\s*=\s*["']preserve|white-space\s*:\s*pre/i.test(trimmed);
  let t = keepSpace ? trimmed : trimmed.replace(/\s+/g, ' ');
  let quotes: DataUris['quotes'] = 'none';
  if (t.includes('"')) {
    // Only quotes around attribute values may change. A quote in the text (or in CDATA) is shown or read as written.
    const content = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<(?!!\[CDATA\[)[^>]*>/g, '');
    if (!t.includes("'") && !content.includes('"')) { t = t.replace(/"/g, "'"); quotes = 'swapped'; } else quotes = 'encoded';
  }
  const encoded = t.replace(/[%#<>"{}|\\^`[\]\r\n\t]|[^\x20-\x7e]/gu, (c) => encodeURIComponent(c));
  const utf8 = new TextEncoder().encode(trimmed);
  let bin = '';
  for (let i = 0; i < utf8.length; i += 0x8000) bin += String.fromCharCode(...utf8.subarray(i, i + 0x8000));
  return { encoded: `data:image/svg+xml,${encoded}`, base64: `data:image/svg+xml;base64,${btoa(bin)}`, quotes, tidied: !keepSpace && t.length !== trimmed.length };
}

/** Reads a data URI back to text (for checks). */
export function decodeSvgDataUri(uri: string): string {
  const m = /^data:image\/svg\+xml(;base64)?,(.*)$/s.exec(uri);
  if (!m) throw new Error('Not an SVG data URI');
  if (m[1]) { const bin = atob(m[2]); return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))); }
  return decodeURIComponent(m[2]);
}

export { bytes as utf8Length };
