// Image makers of the design-graphics batch: a seeded random source, colour helpers, the six background
// styles, seamless pattern tiles, grain noise and placeholder images. The geometry and pixel maths are pure
// (unit tested); the drawing functions take any 2D canvas context.

// ---------- random ----------

/** A small, fast seeded random source (mulberry32): the same seed always gives the same numbers. */
export function seeded(seed: number): () => number {
  let a = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const newSeed = () => 1 + Math.floor(Math.random() * 999_999);

// ---------- colour ----------

export type RGB = [number, number, number];
export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);
export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  return [parseInt(full.slice(0, 2), 16) || 0, parseInt(full.slice(2, 4), 16) || 0, parseInt(full.slice(4, 6), 16) || 0];
}
export const rgbToHex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
export function hslToHex(h: number, s: number, l: number): string {
  const hh = ((h % 360) + 360) % 360, ss = Math.max(0, Math.min(1, s)), ll = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return rgbToHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}
export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? ((G - B) / d + (G < B ? 6 : 0)) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** A colour along evenly spaced stops. */
export function sampleStops(colors: string[], t: number): RGB {
  const c = colors.map(hexToRgb);
  if (c.length === 1) return c[0];
  const x = Math.max(0, Math.min(1, t)) * (c.length - 1);
  const i = Math.min(c.length - 2, Math.floor(x));
  return mixRgb(c[i], c[i + 1], x - i);
}
/** Lighter (positive) or darker (negative), by a share of the way to white or black. */
export function shade(rgb: RGB, amount: number): RGB {
  return amount >= 0 ? mixRgb(rgb, [255, 255, 255], amount) : mixRgb(rgb, [0, 0, 0], -amount);
}
/** Three colours that sit well together: a base hue with an analogous or split-complementary pair. */
export function randomPalette(rand: () => number): [string, string, string] {
  const h = rand() * 360;
  const scheme = rand();
  const spread = scheme < 0.5 ? 30 + rand() * 30 : 150 + rand() * 40;
  const s = 0.55 + rand() * 0.35;
  const dark = rand() < 0.35;
  return [
    hslToHex(h, s, dark ? 0.16 + rand() * 0.1 : 0.5 + rand() * 0.12),
    hslToHex(h + spread * 0.5, s, dark ? 0.32 + rand() * 0.12 : 0.6 + rand() * 0.12),
    hslToHex(h + spread, Math.min(1, s + 0.1), dark ? 0.55 + rand() * 0.1 : 0.72 + rand() * 0.1),
  ];
}

// ---------- sizes ----------

export const BG_PRESETS: [id: string, label: string, w: number, h: number][] = [
  ['desktop', 'Desktop 1920 × 1080', 1920, 1080],
  ['4k', '4K 3840 × 2160', 3840, 2160],
  ['phone', 'Phone 1170 × 2532', 1170, 2532],
  ['tablet', 'Tablet 1640 × 2360', 1640, 2360],
  ['square', 'Social square 1080 × 1080', 1080, 1080],
  ['custom', 'Custom size', 0, 0],
];
export const MAX_SIDE = 8192;
export const MAX_PIXELS = 40_000_000;
/** Null when a size can be made, else why not. */
export function sizeProblem(w: number, h: number): string | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 16 || h < 16) return 'Use at least 16 pixels on each side.';
  if (w > MAX_SIDE || h > MAX_SIDE) return `Use at most ${MAX_SIDE.toLocaleString('en-US')} pixels on each side.`;
  if (w * h > MAX_PIXELS) return `That is ${Math.round((w * h) / 1e6)} megapixels. Up to 40 megapixels can be made in a browser tab.`;
  return null;
}

// ---------- backgrounds ----------

export type BgStyle = 'gradient' | 'mesh' | 'noise' | 'waves' | 'blobs' | 'lowpoly';
export interface BgOptions { style: BgStyle; colors: [string, string, string]; seed: number; angle: number; detail: number; grain: number }

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Start and end of a CSS-style linear gradient: 0° points up, 90° to the right; the line spans the whole box. */
export function gradientLine(w: number, h: number, angle: number): [number, number, number, number] {
  const a = (angle * Math.PI) / 180;
  const len = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
  const dx = (Math.sin(a) * len) / 2, dy = (-Math.cos(a) * len) / 2;
  return [w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy];
}
/** Where a point falls along that line, 0 to 1. */
export function gradientT(w: number, h: number, angle: number, x: number, y: number): number {
  const [x0, y0, x1, y1] = gradientLine(w, h, angle);
  const vx = x1 - x0, vy = y1 - y0;
  return Math.max(0, Math.min(1, ((x - x0) * vx + (y - y0) * vy) / (vx * vx + vy * vy || 1)));
}

/** Low-poly triangles over a jittered grid. Edge points stay on the edges, so the triangles cover the whole area. */
export function lowPolyTriangles(w: number, h: number, cols: number, rand: () => number): number[][] {
  const cw = w / cols;
  const rows = Math.max(1, Math.round(h / cw));
  const ch = h / rows;
  const pts: [number, number][][] = [];
  for (let j = 0; j <= rows; j++) {
    const row: [number, number][] = [];
    for (let i = 0; i <= cols; i++) {
      const jx = i > 0 && i < cols ? (rand() - 0.5) * cw * 0.7 : 0;
      const jy = j > 0 && j < rows ? (rand() - 0.5) * ch * 0.7 : 0;
      row.push([i * cw + jx, j * ch + jy]);
    }
    pts.push(row);
  }
  const tris: number[][] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i];
      if (rand() < 0.5) { tris.push([...a, ...b, ...c], [...a, ...c, ...d]); } else { tris.push([...a, ...b, ...d], [...b, ...c, ...d]); }
    }
  }
  return tris;
}
export const triangleArea = (t: number[]) => Math.abs((t[2] - t[0]) * (t[5] - t[1]) - (t[4] - t[0]) * (t[3] - t[1])) / 2;

/** Layered waves: each a closed path from a smooth curve down to the bottom edge. */
export function wavePaths(w: number, h: number, layers: number, rand: () => number): string[] {
  const out: string[] = [];
  for (let k = 0; k < layers; k++) {
    const base = h * (0.35 + (0.55 * (k + 1)) / (layers + 1));
    const amp = h * (0.03 + rand() * 0.05);
    const waves = 1 + rand() * 2;
    const phase = rand() * Math.PI * 2;
    const steps = 48;
    let d = `M0 ${h}L0 ${(base + amp * Math.sin(phase)).toFixed(2)}`;
    for (let s = 1; s <= steps; s++) {
      const x = (w * s) / steps;
      const y = base + amp * Math.sin(phase + (waves * Math.PI * 2 * s) / steps) + amp * 0.35 * Math.sin(phase * 1.7 + (waves * 5.1 * s) / steps);
      d += `L${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    out.push(`${d}L${w} ${h}Z`);
  }
  return out;
}

/** A smooth closed blob: points round a circle, pushed in and out, joined with Catmull-Rom curves. */
export function blobPath(cx: number, cy: number, r: number, rand: () => number, points = 7, wobble = 0.35): string {
  const p: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const rr = r * (1 - wobble / 2 + rand() * wobble);
    p.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  const f = (n: number) => n.toFixed(2);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < points; i++) {
    const p0 = p[(i - 1 + points) % points], p1 = p[i], p2 = p[(i + 1) % points], p3 = p[(i + 2) % points];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

/** Adds film grain to pixels already drawn: `amount` 0 to 100. Same seed, same grain. */
export function addGrain(data: Uint8ClampedArray, amount: number, rand: () => number) {
  const a = (amount / 100) * 64;
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 2 * a;
    data[i] += n; data[i + 1] += n; data[i + 2] += n;
  }
}

/** Draws a background of the chosen style over the whole w × h canvas. */
export function drawBackground(ctx: Ctx, w: number, h: number, o: BgOptions) {
  const rand = seeded(o.seed);
  const cols = o.colors;
  const rgb = cols.map(hexToRgb);
  const css = (c: RGB, alpha = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${alpha})`;
  const linear = () => {
    const [x0, y0, x1, y1] = gradientLine(w, h, o.angle);
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
    return g;
  };
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  const detail = Math.max(1, Math.min(10, Math.round(o.detail)));
  const m = Math.max(w, h);
  switch (o.style) {
    case 'gradient':
    case 'noise':
      ctx.fillStyle = linear();
      ctx.fillRect(0, 0, w, h);
      break;
    case 'mesh': {
      ctx.fillStyle = cols[0];
      ctx.fillRect(0, 0, w, h);
      const n = 3 + Math.round(detail / 2);
      for (let k = 0; k < n; k++) {
        const x = rand() * w, y = rand() * h, r = m * (0.35 + rand() * 0.45);
        const c = rgb[(k % 2) + 1 + (k % 3 === 2 ? -1 : 0)] ?? rgb[1];
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, css(c, 0.9));
        g.addColorStop(0.55, css(c, 0.35));
        g.addColorStop(1, css(c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case 'waves': {
      ctx.fillStyle = linear();
      ctx.fillRect(0, 0, w, h);
      const layers = 2 + Math.round(detail / 1.6);
      wavePaths(w, h, layers, rand).forEach((d, k) => {
        const t = (k + 1) / layers;
        ctx.fillStyle = css(shade(sampleStops([cols[1], cols[2]], t), -0.12 * t), 0.75 + 0.25 * t);
        ctx.fill(new Path2D(d));
      });
      break;
    }
    case 'blobs': {
      ctx.fillStyle = cols[0];
      ctx.fillRect(0, 0, w, h);
      const n = 3 + detail;
      for (let k = 0; k < n; k++) {
        const r = m * (0.08 + rand() * 0.22);
        const d = blobPath(rand() * w, rand() * h, r, rand, 6 + Math.floor(rand() * 4));
        const c = shade(rgb[1 + (k % 2)], (rand() - 0.5) * 0.3);
        ctx.fillStyle = css(c, 0.55 + rand() * 0.35);
        ctx.fill(new Path2D(d));
      }
      break;
    }
    case 'lowpoly': {
      // The gradient underneath fills any hairline gaps between triangles, so the picture stays fully opaque.
      ctx.fillStyle = linear();
      ctx.fillRect(0, 0, w, h);
      const colsN = 4 + detail * 3;
      for (const t of lowPolyTriangles(w, h, colsN, rand)) {
        const cx = (t[0] + t[2] + t[4]) / 3, cy = (t[1] + t[3] + t[5]) / 3;
        const c = shade(sampleStops(cols, gradientT(w, h, o.angle, cx, cy)), (rand() - 0.5) * 0.16);
        ctx.fillStyle = css(c);
        ctx.strokeStyle = css(c);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(t[0], t[1]); ctx.lineTo(t[2], t[3]); ctx.lineTo(t[4], t[5]); ctx.closePath();
        ctx.fill();
        // A hairline of the same colour hides the anti-aliased seams between triangles.
        ctx.stroke();
      }
      break;
    }
    default: break;
  }
  ctx.restore();
  const grain = o.style === 'noise' ? Math.max(o.grain, 1) : o.grain;
  if (grain > 0) {
    const img = ctx.getImageData(0, 0, w, h);
    addGrain(img.data, grain, seeded(o.seed + 7));
    ctx.putImageData(img, 0, 0);
  }
}

// ---------- seamless patterns ----------

export type PatternKind = 'dots' | 'stripes' | 'grid' | 'checks' | 'waves' | 'triangles' | 'hexagons' | 'plus' | 'circles';
export interface PatternOptions { kind: PatternKind; size: number; weight: number; rotation: number; fg: string; bg: string; transparent: boolean }
export interface PatternTile { svg: string; width: number; height: number; rotation: number }

const f2 = (n: number) => String(Math.round(n * 1000) / 1000);
/** One motif in a cell of cw × ch, drawn at the cell's top-left corner (x, y). */
function motif(kind: PatternKind, x: number, y: number, cw: number, ch: number, w: number, fg: string): string {
  const s = Math.min(cw, ch);
  const cx = x + cw / 2, cy = y + ch / 2;
  const line = `fill="none" stroke="${fg}" stroke-width="${f2(w)}"`;
  switch (kind) {
    case 'dots': return `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(Math.min(w, s / 2))}" fill="${fg}"/>`;
    case 'stripes': return `<rect x="${f2(x - 0.5)}" y="${f2(cy - w / 2)}" width="${f2(cw + 1)}" height="${f2(Math.min(w, ch))}" fill="${fg}"/>`;
    case 'grid': return `<rect x="${f2(x - 0.5)}" y="${f2(cy - w / 2)}" width="${f2(cw + 1)}" height="${f2(w)}" fill="${fg}"/><rect x="${f2(cx - w / 2)}" y="${f2(y - 0.5)}" width="${f2(w)}" height="${f2(ch + 1)}" fill="${fg}"/>`;
    case 'checks': return `<rect x="${f2(x)}" y="${f2(y)}" width="${f2(cw / 2)}" height="${f2(ch / 2)}" fill="${fg}"/><rect x="${f2(cx)}" y="${f2(cy)}" width="${f2(cw / 2)}" height="${f2(ch / 2)}" fill="${fg}"/>`;
    case 'waves': {
      const a = ch / 5;
      return `<path d="M${f2(x)} ${f2(cy)}Q${f2(x + cw / 4)} ${f2(cy - a)} ${f2(cx)} ${f2(cy)}T${f2(x + cw)} ${f2(cy)}" ${line} stroke-linecap="round"/>`;
    }
    case 'triangles': {
      const r = s * 0.3;
      return `<path d="M${f2(cx)} ${f2(cy - r)}L${f2(cx + r * 0.866)} ${f2(cy + r / 2)}L${f2(cx - r * 0.866)} ${f2(cy + r / 2)}Z" ${line} stroke-linejoin="round"/>`;
    }
    case 'plus': {
      const r = s * 0.22;
      return `<path d="M${f2(cx - r)} ${f2(cy)}H${f2(cx + r)}M${f2(cx)} ${f2(cy - r)}V${f2(cy + r)}" ${line} stroke-linecap="square"/>`;
    }
    case 'circles': return `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="${f2(s * 0.32)}" ${line}/>`;
    case 'hexagons': {
      // Flat-topped hexagons in a honeycomb: the cell is 3R wide and as tall as one hexagon.
      const R = cw / 3, H = ch / 2;
      const hex = (px: number, py: number) => `M${f2(px - R)} ${f2(py)}L${f2(px - R / 2)} ${f2(py - H)}L${f2(px + R / 2)} ${f2(py - H)}L${f2(px + R)} ${f2(py)}L${f2(px + R / 2)} ${f2(py + H)}L${f2(px - R / 2)} ${f2(py + H)}Z`;
      return `<path d="${hex(x, y)}${hex(x + cw * 0.5, y + ch * 0.5)}" ${line} stroke-linejoin="round"/>`;
    }
    default: return '';
  }
}

/** Turns allowed for a pattern: hexagons only in quarter turns (their cell is not square). */
export const rotationsFor = (kind: PatternKind) => (kind === 'hexagons' ? [0, 90] : [0, 45, 90, 135]);

/**
 * A seamless tile. Square cells turned by 45° repeat every cell × √2, so the tile is made that size (rounded
 * to whole pixels, with the cell scaled to match), and every copy of the motif that touches it is drawn.
 */
export function patternTile(o: PatternOptions): PatternTile {
  const rotation = rotationsFor(o.kind).includes(o.rotation) ? o.rotation : 0;
  const size = Math.max(4, Math.min(400, Math.round(o.size)));
  const w = Math.max(0.5, Math.min(size, o.weight));
  let cw = size, ch = size;
  if (o.kind === 'hexagons') { cw = Math.round(size * 1.5); ch = Math.round(size * Math.sqrt(3) / 2); }
  let tw: number, th: number;
  const diagonal = rotation === 45 || rotation === 135;
  if (diagonal) { tw = th = Math.round(size * Math.SQRT2); cw = ch = tw / Math.SQRT2; }
  else if (rotation === 90) { tw = ch; th = cw; }
  else { tw = cw; th = ch; }
  const shapes: string[] = [];
  const a = (rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  // Lattice cells (i, j), turned about the origin, that can touch the tile.
  const reach = Math.ceil((Math.hypot(tw, th) + Math.hypot(cw, ch)) / Math.min(cw, ch)) + 1;
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      const ox = i * cw, oy = j * ch;
      const corners = [[ox, oy], [ox + cw, oy], [ox, oy + ch], [ox + cw, oy + ch]].map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]);
      const pad = w + Math.max(cw, ch) * 0.1;
      const minX = Math.min(...corners.map((c) => c[0])) - pad, maxX = Math.max(...corners.map((c) => c[0])) + pad;
      const minY = Math.min(...corners.map((c) => c[1])) - pad, maxY = Math.max(...corners.map((c) => c[1])) + pad;
      if (maxX < 0 || maxY < 0 || minX > tw || minY > th) continue;
      shapes.push(motif(o.kind, ox, oy, cw, ch, w, o.fg));
    }
  }
  const rot = rotation ? ` transform="rotate(${rotation})"` : '';
  const back = o.transparent ? '' : `<rect width="${tw}" height="${th}" fill="${o.bg}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}" viewBox="0 0 ${tw} ${th}"><defs><clipPath id="t"><rect width="${tw}" height="${th}"/></clipPath></defs>${back}<g clip-path="url(#t)"><g${rot}>${shapes.join('')}</g></g></svg>`;
  return { svg, width: tw, height: th, rotation };
}

// ---------- noise ----------

export interface NoiseOptions { width: number; height: number; base: string; mono: boolean; intensity: number; scale: number; tileable: boolean; transparent: boolean; seed: number }

/**
 * Grain as RGBA pixels. Each channel is value noise on a lattice `scale` pixels apart, smoothly blended; a
 * tileable texture wraps its lattice at the edges so copies meet without a seam.
 */
export function noisePixels(o: NoiseOptions): Uint8ClampedArray<ArrayBuffer> {
  const { width: W, height: H } = o;
  const rand = seeded(o.seed);
  const scale = Math.max(1, Math.min(32, o.scale));
  const gw = o.tileable ? Math.max(1, Math.round(W / scale)) : Math.ceil(W / scale) + 1;
  const gh = o.tileable ? Math.max(1, Math.round(H / scale)) : Math.ceil(H / scale) + 1;
  const channels = o.mono ? 1 : 3;
  const lattice = Array.from({ length: channels }, () => { const a = new Float32Array(gw * gh); for (let i = 0; i < a.length; i++) a[i] = rand(); return a; });
  const out = new Uint8ClampedArray(W * H * 4);
  const [br, bg, bb] = hexToRgb(o.base);
  const amp = (Math.max(0, Math.min(100, o.intensity)) / 100) * 255;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sx = o.tileable ? gw / W : 1 / scale, sy = o.tileable ? gh / H : 1 / scale;
  const v = new Float32Array(3);
  for (let y = 0; y < H; y++) {
    const fy = y * sy, y0 = Math.floor(fy), ty = scale === 1 && !o.tileable ? 0 : smooth(fy - y0);
    const r0 = (o.tileable ? y0 % gh : Math.min(y0, gh - 1)) * gw, r1 = (o.tileable ? (y0 + 1) % gh : Math.min(y0 + 1, gh - 1)) * gw;
    for (let x = 0; x < W; x++) {
      const fx = x * sx, x0 = Math.floor(fx), tx = scale === 1 && !o.tileable ? 0 : smooth(fx - x0);
      const c0 = o.tileable ? x0 % gw : Math.min(x0, gw - 1), c1 = o.tileable ? (x0 + 1) % gw : Math.min(x0 + 1, gw - 1);
      for (let c = 0; c < channels; c++) {
        const L = lattice[c];
        const top = L[r0 + c0] + (L[r0 + c1] - L[r0 + c0]) * tx;
        const bot = L[r1 + c0] + (L[r1 + c1] - L[r1 + c0]) * tx;
        v[c] = top + (bot - top) * ty;
      }
      if (channels === 1) { v[1] = v[0]; v[2] = v[0]; }
      const i = (y * W + x) * 4;
      if (o.transparent) {
        out[i] = v[0] * 255; out[i + 1] = v[1] * 255; out[i + 2] = v[2] * 255; out[i + 3] = amp;
      } else {
        out[i] = br + (v[0] - 0.5) * amp; out[i + 1] = bg + (v[1] - 0.5) * amp; out[i + 2] = bb + (v[2] - 0.5) * amp; out[i + 3] = 255;
      }
    }
  }
  return out;
}

// ---------- placeholder images ----------

export const PLACEHOLDER_PRESETS: [id: string, label: string, w: number, h: number][] = [
  ['social', 'Social card 1200 × 630', 1200, 630],
  ['square', 'Square post 1080 × 1080', 1080, 1080],
  ['story', 'Story 1080 × 1920', 1080, 1920],
  ['hd', 'HD video 1280 × 720', 1280, 720],
  ['fullhd', 'Full HD 1920 × 1080', 1920, 1080],
  ['banner', 'Leaderboard banner 728 × 90', 728, 90],
  ['rect', 'Medium rectangle 300 × 250', 300, 250],
  ['thumb', 'Thumbnail 150 × 150', 150, 150],
  ['avatar', 'Avatar 400 × 400', 400, 400],
  ['custom', 'Custom size', 0, 0],
];
export const PLACEHOLDER_FONT = '"Instrument Sans", system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
/** The label size that fits: about a fifth of the height, and no wider than 80% of the image. */
export function fitFontSize(w: number, h: number, label: string): number {
  const chars = Math.max(1, [...label].length);
  return Math.max(4, Math.floor(Math.min(h * 0.22, (w * 0.8) / (chars * 0.56))));
}
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function placeholderSvg(o: { width: number; height: number; bg: string; fg: string; label: string; fontSize: number }): string {
  const { width: w, height: h } = o;
  const text = o.label ? `<text x="50%" y="50%" fill="${o.fg}" font-family='${PLACEHOLDER_FONT}' font-size="${o.fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escXml(o.label)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${o.bg}"/>${text}</svg>`;
}
