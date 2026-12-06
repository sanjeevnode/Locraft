// Image utilities: layout (collage, join, split), favicons, metadata, QR codes, Base64.
// Everything runs on canvas and plain byte parsing in this tab.
import { decodeImage, encodeCanvas, makeCanvas, outputName, sameFormat, type OutputType } from './image';
import { ToolError } from './errors';
import type { InfoRow, InspectResult, Output } from './kit';
import { baseName, extensionOf, formatBytes } from '@/lib/format';

const MAX_PIXELS = 16_777_216;

// ---------- drawing helpers ----------

interface Box { x: number; y: number; w: number; h: number }

/** Draws an image into a box: 'cover' fills it (cropping), 'contain' fits it (letterbox). */
export function drawFitted(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, box: Box, fit: 'cover' | 'contain') {
  const s = fit === 'cover' ? Math.max(box.w / sw, box.h / sh) : Math.min(box.w / sw, box.h / sh);
  const dw = sw * s, dh = sh * s;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.drawImage(src, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
  ctx.restore();
}

/** Scale that keeps a canvas within the safe pixel limit. */
const fitLimit = (w: number, h: number) => Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));

function outputTypeFor(files: File[]): OutputType {
  return files.every((f) => sameFormat(f) === 'image/jpeg') ? 'image/jpeg' : 'image/png';
}

// ---------- watermark and border ----------

export interface WatermarkOptions { text: string; size: number; opacity: number; color: string; position: string; angle: number }

export function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, o: WatermarkOptions) {
  const fontSize = Math.max(8, Math.round((Math.min(w, h) * o.size) / 100));
  ctx.save();
  ctx.globalAlpha = o.opacity / 100;
  ctx.fillStyle = o.color;
  ctx.font = `600 ${fontSize}px "Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  // A faint outline in the opposite tone keeps the mark readable on any photo.
  const dark = parseInt(o.color.slice(1), 16) < 0x808080;
  ctx.shadowColor = dark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = fontSize / 10;
  const text = o.text || ' ';
  const tw = ctx.measureText(text).width;
  const angle = (o.angle * Math.PI) / 180;
  const stamp = (x: number, y: number) => { ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.fillText(text, 0, 0); ctx.restore(); };
  if (o.position === 'tile') {
    const gapX = tw + fontSize * 3, gapY = fontSize * 4;
    for (let y = -h; y < h * 2; y += gapY) for (let x = -w, row = 0; x < w * 2; x += gapX, row++) stamp(x + ((y / gapY) % 2 ? gapX / 2 : 0), y);
  } else {
    const m = fontSize * 0.9;
    const [v, hz] = o.position.split('-');
    const x = hz === 'left' ? m + tw / 2 : hz === 'right' ? w - m - tw / 2 : w / 2;
    const y = v === 'top' ? m + fontSize / 2 : v === 'bottom' ? h - m - fontSize / 2 : h / 2;
    stamp(x, y);
  }
  ctx.restore();
}

export async function watermarkImage(file: File, o: WatermarkOptions): Promise<Output> {
  const img = await decodeImage(file);
  try {
    const { canvas, ctx } = makeCanvas(img.width, img.height);
    const type = sameFormat(file);
    if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, img.width, img.height); }
    ctx.drawImage(img.source, 0, 0);
    if ('fonts' in document) await document.fonts.ready;
    drawWatermark(ctx, img.width, img.height, o);
    return { blob: await encodeCanvas(canvas, type, 0.92), name: outputName(file, type) };
  } finally { img.close(); }
}

export async function borderImage(file: File, o: { size: number; unit: string; color: string; radius: number }): Promise<Output> {
  const img = await decodeImage(file);
  try {
    const b = Math.round(o.unit === 'percent' ? (Math.min(img.width, img.height) * o.size) / 100 : o.size);
    const W = img.width + b * 2, H = img.height + b * 2;
    const { canvas, ctx } = makeCanvas(W, H);
    const r = (Math.min(W, H) * o.radius) / 200;
    const type = r > 0 ? 'image/png' : sameFormat(file);
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, r);
    ctx.clip();
    ctx.fillStyle = o.color;
    ctx.fillRect(0, 0, W, H);
    const ir = Math.max(0, r - b);
    ctx.beginPath();
    ctx.roundRect(b, b, img.width, img.height, ir);
    ctx.clip();
    ctx.drawImage(img.source, b, b);
    return { blob: await encodeCanvas(canvas, type, 0.92), name: outputName(file, type) };
  } finally { img.close(); }
}

// ---------- upscale ----------

export async function upscaleImage(file: File, scale: number, mode: 'photo' | 'pixel', progress: (f: number) => void): Promise<Output> {
  const img = await decodeImage(file);
  try {
    const W = Math.round(img.width * scale), H = Math.round(img.height * scale);
    if (W * H > MAX_PIXELS) {
      const max = Math.floor(Math.sqrt(MAX_PIXELS / (img.width * img.height)) * 10) / 10;
      throw new ToolError('too_large', `At ${scale}× this image would be ${W}×${H}, more than this device can safely make. Try ${max >= 1.5 ? `${max}× or ` : ''}a smaller image.`);
    }
    const type = sameFormat(file);
    if (mode === 'pixel') {
      const { canvas, ctx } = makeCanvas(W, H);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img.source, 0, 0, W, H);
      return { blob: await encodeCanvas(canvas, type, 0.95), name: `${baseName(file.name)}-${scale}x.${outputName(file, type).split('.').pop()}` };
    }
    // Enlarge in steps of at most 2× (smoother than one big jump), then sharpen.
    let src: CanvasImageSource = img.source;
    let w = img.width, h = img.height;
    let canvas: HTMLCanvasElement | null = null;
    while (w < W) {
      const nw = Math.min(W, w * 2), nh = nw === W ? H : Math.round(h * (nw / w));
      const step = makeCanvas(nw, nh);
      step.ctx.imageSmoothingEnabled = true;
      step.ctx.imageSmoothingQuality = 'high';
      step.ctx.drawImage(src, 0, 0, nw, nh);
      src = step.canvas; canvas = step.canvas; w = nw; h = nh;
    }
    progress(0.6);
    const out = canvas ?? makeCanvas(W, H).canvas;
    const ctx = out.getContext('2d')!;
    const { sharpen } = await import('./pixels');
    const data = ctx.getImageData(0, 0, W, H);
    sharpen(data, 0.55, Math.max(0.8, scale * 0.45), 3);
    ctx.putImageData(data, 0, 0);
    return { blob: await encodeCanvas(out, type, 0.95), name: `${baseName(file.name)}-${scale}x.${outputName(file, type).split('.').pop()}` };
  } finally { img.close(); }
}

// ---------- collage, join, split ----------

export async function collage(files: File[], o: { columns: number; cell: string; gap: number; background: string; width: number; fit: 'cover' | 'contain' }, progress: (f: number) => void): Promise<Output> {
  const n = files.length;
  const cols = o.columns > 0 ? Math.min(o.columns, n) : Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const ratio = o.cell === '4:3' ? 3 / 4 : o.cell === '3:4' ? 4 / 3 : o.cell === '16:9' ? 9 / 16 : 1;
  let W = o.width;
  let cellW = (W - o.gap * (cols + 1)) / cols;
  let cellH = cellW * ratio;
  let H = Math.round(rows * cellH + o.gap * (rows + 1));
  const s = fitLimit(W, H);
  if (s < 1) { W = Math.floor(W * s); cellW *= s; cellH *= s; H = Math.floor(H * s); }
  const gap = o.gap * s;
  const { canvas, ctx } = makeCanvas(W, H);
  ctx.fillStyle = o.background;
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  for (let i = 0; i < n; i++) {
    const img = await decodeImage(files[i]);
    try {
      const r = Math.floor(i / cols), c = i % cols;
      // Centre a short last row.
      const inRow = r === rows - 1 ? n - r * cols : cols;
      const offset = ((cols - inRow) * (cellW + gap)) / 2;
      drawFitted(ctx, img.source, img.width, img.height, { x: offset + gap + c * (cellW + gap), y: gap + r * (cellH + gap), w: cellW, h: cellH }, o.fit);
    } finally { img.close(); }
    progress((i + 1) / (n + 1));
  }
  const type = outputTypeFor(files);
  return { blob: await encodeCanvas(canvas, type, 0.92), name: `collage.${type === 'image/jpeg' ? 'jpg' : 'png'}` };
}

export async function joinImages(files: File[], o: { direction: 'horizontal' | 'vertical'; gap: number; background: string; match: boolean; align: string }, progress: (f: number) => void): Promise<Output> {
  const imgs = [];
  try {
    for (const f of files) imgs.push(await decodeImage(f));
    const horiz = o.direction === 'horizontal';
    // Optionally scale every image to the same height (side by side) or width (stacked).
    const target = horiz ? Math.min(...imgs.map((i) => i.height)) : Math.min(...imgs.map((i) => i.width));
    const sizes = imgs.map((i) => {
      if (!o.match) return { w: i.width, h: i.height };
      const s = target / (horiz ? i.height : i.width);
      return { w: Math.round(i.width * s), h: Math.round(i.height * s) };
    });
    let W = horiz ? sizes.reduce((a, s) => a + s.w, 0) + o.gap * (imgs.length - 1) : Math.max(...sizes.map((s) => s.w));
    let H = horiz ? Math.max(...sizes.map((s) => s.h)) : sizes.reduce((a, s) => a + s.h, 0) + o.gap * (imgs.length - 1);
    const k = fitLimit(W, H);
    W = Math.floor(W * k); H = Math.floor(H * k);
    const { canvas, ctx } = makeCanvas(W, H);
    ctx.fillStyle = o.background;
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    let at = 0;
    imgs.forEach((img, i) => {
      const w = sizes[i].w * k, h = sizes[i].h * k;
      const free = horiz ? H - h : W - w;
      const cross = o.align === 'start' ? 0 : o.align === 'end' ? free : free / 2;
      if (horiz) { ctx.drawImage(img.source, at, cross, w, h); at += w + o.gap * k; }
      else { ctx.drawImage(img.source, cross, at, w, h); at += h + o.gap * k; }
      progress((i + 1) / (imgs.length + 1));
    });
    const type = outputTypeFor(files);
    return { blob: await encodeCanvas(canvas, type, 0.92), name: `joined.${type === 'image/jpeg' ? 'jpg' : 'png'}` };
  } finally { imgs.forEach((i) => i.close()); }
}

export async function splitImage(file: File, rows: number, cols: number, progress: (f: number) => void): Promise<Output[]> {
  const img = await decodeImage(file);
  try {
    const type = sameFormat(file);
    const ext = outputName(file, type).split('.').pop();
    const out: Output[] = [];
    const xs = Array.from({ length: cols + 1 }, (_, i) => Math.round((img.width * i) / cols));
    const ys = Array.from({ length: rows + 1 }, (_, i) => Math.round((img.height * i) / rows));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const w = xs[c + 1] - xs[c], h = ys[r + 1] - ys[r];
        const { canvas, ctx } = makeCanvas(w, h);
        ctx.drawImage(img.source, xs[c], ys[r], w, h, 0, 0, w, h);
        out.push({ blob: await encodeCanvas(canvas, type, 0.95), name: `${baseName(file.name)}-r${r + 1}-c${c + 1}.${ext}` });
        progress(out.length / (rows * cols));
      }
    }
    return out;
  } finally { img.close(); }
}

// ---------- comparison ----------

export async function compareImages(a: File, b: File, sensitivity: number): Promise<{ outputs: Output[]; info: InspectResult }> {
  const A = await decodeImage(a), B = await decodeImage(b);
  try {
    const w = A.width, h = A.height;
    const resized = B.width !== w || B.height !== h;
    const scale = fitLimit(w, h);
    const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
    const ca = makeCanvas(W, H), cb = makeCanvas(W, H);
    ca.ctx.drawImage(A.source, 0, 0, W, H);
    cb.ctx.drawImage(B.source, 0, 0, W, H);
    const da = ca.ctx.getImageData(0, 0, W, H).data, db = cb.ctx.getImageData(0, 0, W, H).data;
    const out = ca.ctx.createImageData(W, H);
    const o = out.data;
    const threshold = 2 + (100 - sensitivity) * 0.6;
    let changed = 0, total = 0;
    for (let i = 0; i < da.length; i += 4) {
      const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) + Math.abs(da[i + 3] - db[i + 3])) / 4;
      total += d;
      const grey = (0.2126 * da[i] + 0.7152 * da[i + 1] + 0.0722 * da[i + 2]) * 0.35 + 160;
      if (d > threshold) { changed++; o[i] = 236; o[i + 1] = 72; o[i + 2] = 153; o[i + 3] = 255; }
      else { o[i] = o[i + 1] = o[i + 2] = grey; o[i + 3] = 255; }
    }
    ca.ctx.putImageData(out, 0, 0);
    const pixels = W * H;
    const pct = (changed / pixels) * 100;
    const same = changed === 0;
    const rows: InfoRow[] = [
      ['First image', `${A.width}×${A.height} · ${formatBytes(a.size)}`],
      ['Second image', `${B.width}×${B.height} · ${formatBytes(b.size)}${resized ? ' (scaled to match)' : ''}`],
      ['Pixels that differ', `${pct < 0.01 && changed ? '<0.01' : pct.toFixed(2)}% (${changed.toLocaleString('en')} of ${pixels.toLocaleString('en')})`],
      ['Average difference', `${((total / pixels / 255) * 100).toFixed(2)}%`],
    ];
    return {
      info: { tone: same ? 'success' : 'warning', note: same ? 'These images look identical.' : 'Differences are shown in pink on the difference map.', rows },
      outputs: [{ blob: await encodeCanvas(ca.canvas, 'image/png'), name: `difference-${baseName(a.name)}-vs-${baseName(b.name)}.png` }],
    };
  } finally { A.close(); B.close(); }
}

// ---------- favicon ----------

/** Packs PNG images into one .ico file (PNG-compressed entries, supported since Windows Vista). */
export function buildIco(pngs: { size: number; bytes: Uint8Array }[]): Blob {
  const header = new Uint8Array(6 + 16 * pngs.length);
  const v = new DataView(header.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, pngs.length, true);
  let offset = header.length;
  pngs.forEach((p, i) => {
    const e = 6 + i * 16;
    header[e] = p.size >= 256 ? 0 : p.size;
    header[e + 1] = p.size >= 256 ? 0 : p.size;
    v.setUint16(e + 4, 1, true);
    v.setUint16(e + 6, 32, true);
    v.setUint32(e + 8, p.bytes.length, true);
    v.setUint32(e + 12, offset, true);
    offset += p.bytes.length;
  });
  return new Blob([header, ...pngs.map((p) => p.bytes as BlobPart)], { type: 'image/x-icon' });
}

export async function favicons(file: File, o: { padding: number; background: string; transparent: boolean; radius: number; name: string }, progress: (f: number) => void): Promise<Output[]> {
  const img = await decodeImage(file, 8);
  try {
    const render = async (size: number, opaque: boolean) => {
      const { canvas, ctx } = makeCanvas(size, size);
      const r = (size * o.radius) / 200;
      if (!o.transparent || opaque) {
        ctx.beginPath();
        ctx.roundRect(0, 0, size, size, opaque && o.transparent ? 0 : r);
        ctx.fillStyle = o.transparent ? '#ffffff' : o.background;
        ctx.fill();
      }
      const pad = (size * o.padding) / 100;
      ctx.imageSmoothingQuality = 'high';
      drawFitted(ctx, img.source, img.width, img.height, { x: pad, y: pad, w: size - pad * 2, h: size - pad * 2 }, 'contain');
      return encodeCanvas(canvas, 'image/png');
    };
    const out: Output[] = [];
    const icoParts: { size: number; bytes: Uint8Array }[] = [];
    for (const s of [16, 32, 48]) icoParts.push({ size: s, bytes: new Uint8Array(await (await render(s, false)).arrayBuffer()) });
    out.push({ blob: buildIco(icoParts), name: 'favicon.ico' });
    progress(0.3);
    const pngs: [number, string, boolean][] = [[16, 'favicon-16x16.png', false], [32, 'favicon-32x32.png', false], [180, 'apple-touch-icon.png', true], [192, 'android-chrome-192x192.png', false], [512, 'android-chrome-512x512.png', false]];
    for (const [size, name, opaque] of pngs) out.push({ blob: await render(size, opaque), name });
    progress(0.8);
    const appName = o.name.trim() || 'My site';
    const manifest = {
      name: appName, short_name: appName.slice(0, 12),
      icons: [{ src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' }, { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }],
      theme_color: o.transparent ? '#ffffff' : o.background, background_color: o.transparent ? '#ffffff' : o.background, display: 'standalone',
    };
    out.push({ blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/manifest+json' }), name: 'site.webmanifest' });
    const html = `<!-- Put the files in your site's root folder, then add these lines inside <head> -->
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
`;
    out.push({ blob: new Blob([html], { type: 'text/html;charset=utf-8' }), name: 'favicon-code.html' });
    return out;
  } finally { img.close(); }
}

// ---------- Base64 ----------

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

const short = (s: string, n = 96) => (s.length > n ? `${s.slice(0, n)}… (${s.length.toLocaleString('en')} characters)` : s);

export async function imageToBase64(file: File): Promise<InspectResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { detectType } = await import('./files');
  const mime = file.type || detectType(bytes)?.mime || 'application/octet-stream';
  const b64 = bytesToBase64(bytes);
  const url = `data:${mime};base64,${b64}`;
  const rows: InfoRow[] = [
    ['Data URL', short(url), url],
    ['Base64 only', short(b64), b64],
    ['CSS', short(`background-image: url("${url}");`), `background-image: url("${url}");`],
    ['HTML', short(`<img src="${url}" alt="">`), `<img src="${url}" alt="">`],
    ['Size', `${formatBytes(file.size)} → ${formatBytes(url.length)} as text (+${Math.round(((url.length - file.size) / Math.max(1, file.size)) * 100)}%)`],
  ];
  return { rows, note: file.size > 100 * 1024 ? 'Base64 is about a third larger than the file. For images over ~100 KB a normal file is usually better.' : undefined, tone: file.size > 100 * 1024 ? 'warning' : undefined };
}

// ---------- metadata ----------

const EXIF_SKIP = new Set(['MakerNote', 'UserComment', 'thumbnail', 'ImageDescription', 'PrintIM', 'ApplicationNotes', 'ComponentsConfiguration']);

function fmtValue(v: unknown): string {
  if (v instanceof Date) return v.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });
  if (v instanceof Uint8Array || ArrayBuffer.isView(v)) return `(${(v as Uint8Array).length} bytes of data)`;
  if (Array.isArray(v)) return v.length > 12 ? `${v.slice(0, 12).join(', ')}…` : v.join(', ');
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 10000) / 10000);
  if (v && typeof v === 'object') return JSON.stringify(v).slice(0, 200);
  return String(v);
}

export async function readMetadata(file: File): Promise<InspectResult> {
  const exifr = (await import('exifr')).default;
  let data: Record<string, unknown> | undefined;
  try {
    data = await exifr.parse(file, { tiff: true, exif: true, gps: true, iptc: true, xmp: true, icc: false, jfif: true, ihdr: true, interop: false, translateValues: true, reviveValues: true, mergeOutput: true });
  } catch { data = undefined; }
  let dims = '';
  try { const img = await decodeImage(file); dims = `${img.width} × ${img.height} px`; img.close(); } catch { /* not decodable here */ }
  const rows: InfoRow[] = [];
  if (dims) rows.push(['Dimensions', dims]);
  rows.push(['File size', formatBytes(file.size)]);
  if (!data || !Object.keys(data).length) return { tone: 'success', note: 'No camera or location metadata found in this image.', rows };
  const g = (k: string) => data![k];
  const add = (label: string, v: unknown) => { if (v !== undefined && v !== null && v !== '') rows.push([label, fmtValue(v)]); };
  add('Camera', [g('Make'), g('Model')].filter(Boolean).join(' ') || undefined);
  add('Lens', g('LensModel') ?? g('Lens'));
  add('Taken', g('DateTimeOriginal') ?? g('CreateDate') ?? g('DateTime'));
  const et = g('ExposureTime') as number | undefined;
  add('Exposure', et ? (et < 1 ? `1/${Math.round(1 / et)} s` : `${et} s`) : undefined);
  add('Aperture', g('FNumber') ? `f/${g('FNumber')}` : undefined);
  add('ISO', g('ISO'));
  add('Focal length', g('FocalLength') ? `${g('FocalLength')} mm${g('FocalLengthIn35mmFormat') ? ` (${g('FocalLengthIn35mmFormat')} mm in 35 mm terms)` : ''}` : undefined);
  add('Flash', g('Flash'));
  const lat = g('latitude') as number | undefined, lon = g('longitude') as number | undefined;
  if (typeof lat === 'number' && typeof lon === 'number') {
    rows.push(['Location (GPS)', `${lat.toFixed(6)}, ${lon.toFixed(6)}`]);
    add('Altitude', g('GPSAltitude') ? `${Math.round(g('GPSAltitude') as number)} m` : undefined);
  }
  add('Orientation', g('Orientation'));
  add('Software', g('Software'));
  add('Artist', g('Artist') ?? g('creator') ?? g('Byline'));
  add('Copyright', g('Copyright') ?? g('rights'));
  const shown = new Set(['Make', 'Model', 'LensModel', 'Lens', 'DateTimeOriginal', 'CreateDate', 'DateTime', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'FocalLengthIn35mmFormat', 'Flash', 'latitude', 'longitude', 'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef', 'GPSAltitude', 'Orientation', 'Software', 'Artist', 'Copyright', 'creator', 'rights', 'Byline']);
  for (const [k, v] of Object.entries(data)) {
    if (shown.has(k) || EXIF_SKIP.has(k) || v === undefined || v === null || v === '') continue;
    if (rows.length > 90) break;
    rows.push([k.replace(/([a-z])([A-Z])/g, '$1 $2'), fmtValue(v)]);
  }
  const hasGps = typeof lat === 'number';
  return {
    tone: hasGps ? 'warning' : undefined,
    note: hasGps ? 'This photo contains the exact place it was taken. Remove the metadata before sharing it publicly.' : `${rows.length} details found.`,
    rows,
  };
}

// Lossless metadata removal: the compressed image data is copied byte for byte.

function readOrientation(app1: Uint8Array): number {
  // "Exif\0\0" then a TIFF header.
  if (app1.length < 14 || String.fromCharCode(...app1.subarray(0, 4)) !== 'Exif') return 1;
  const t = app1.subarray(6);
  const le = t[0] === 0x49;
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (o: number) => v.getUint16(o, le);
  const u32 = (o: number) => v.getUint32(o, le);
  try {
    const ifd = u32(4);
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) return u16(e + 8);
    }
  } catch { /* malformed: treat as upright */ }
  return 1;
}

function orientationApp1(orientation: number): Uint8Array {
  const b = new Uint8Array(36);
  b.set([0xff, 0xe1, 0, 34], 0);
  b.set([0x45, 0x78, 0x69, 0x66, 0, 0], 4); // Exif\0\0
  b.set([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8], 10); // big-endian TIFF, IFD at 8
  b.set([0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0], 18);
  return b;
}

export function stripJpeg(bytes: Uint8Array, keepColor: boolean): { bytes: Uint8Array; removed: number } {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new ToolError('damaged_file', 'This JPG is damaged: it does not start like a JPG file.');
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2, removed = 0, orientation = 1, jfifEnd = -1;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) throw new ToolError('damaged_file', 'This JPG is damaged and could not be cleaned.');
    const marker = bytes[i + 1];
    if (marker === 0xd9 || marker === 0xda) { parts.push(bytes.subarray(i)); break; }
    if (marker === 0xff) { i++; continue; }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    const seg = bytes.subarray(i, i + 2 + len);
    const body = seg.subarray(4);
    const isIcc = marker === 0xe2 && String.fromCharCode(...body.subarray(0, 11)) === 'ICC_PROFILE';
    const drop = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee && !(isIcc && keepColor)) || marker === 0xfe;
    if (marker === 0xe1) orientation = Math.max(orientation, readOrientation(body));
    if (drop) removed += seg.length;
    else { parts.push(seg); if (marker === 0xe0) jfifEnd = parts.length; }
    i += 2 + len;
  }
  // Keep the photo upright: write back only the orientation tag.
  if (orientation > 1 && orientation <= 8) parts.splice(jfifEnd > 0 ? jfifEnd : 1, 0, orientationApp1(orientation));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return { bytes: out, removed };
}

const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME', 'dSIG']);
export function stripPng(bytes: Uint8Array, keepColor: boolean): { bytes: Uint8Array; removed: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let i = 8, removed = 0;
  while (i + 12 <= bytes.length) {
    const len = v.getUint32(i);
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
    const chunk = bytes.subarray(i, i + 12 + len);
    if (PNG_DROP.has(type) || (!keepColor && type === 'iCCP')) removed += chunk.length;
    else parts.push(chunk);
    i += 12 + len;
    if (type === 'IEND') break;
  }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return { bytes: out, removed };
}

export function stripWebp(bytes: Uint8Array, keepColor: boolean): { bytes: Uint8Array; removed: number } {
  const tag = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP') throw new ToolError('damaged_file', 'This WebP file is damaged.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [];
  let i = 12, removed = 0;
  while (i + 8 <= bytes.length) {
    const t = tag(i);
    const len = v.getUint32(i + 4, true);
    const chunk = bytes.subarray(i, i + 8 + len + (len & 1));
    if (t === 'EXIF' || t === 'XMP ' || (!keepColor && t === 'ICCP')) removed += chunk.length;
    else parts.push(new Uint8Array(chunk));
    i += 8 + len + (len & 1);
  }
  for (const p of parts) {
    if (String.fromCharCode(...p.subarray(0, 4)) === 'VP8X') p[8] &= ~(0x08 | 0x04 | (keepColor ? 0 : 0x20));
  }
  const size = 4 + parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(8 + size);
  out.set(bytes.subarray(0, 12));
  new DataView(out.buffer).setUint32(4, size, true);
  let at = 12;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return { bytes: out, removed };
}

export async function removeMetadata(file: File, keepColor: boolean): Promise<Output> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = extensionOf(file.name);
  const { detectType } = await import('./files');
  const kind = detectType(bytes)?.ext ?? ext;
  if (kind === 'jpg') return { blob: new Blob([stripJpeg(bytes, keepColor).bytes as BlobPart], { type: 'image/jpeg' }), name: file.name };
  if (kind === 'png') return { blob: new Blob([stripPng(bytes, keepColor).bytes as BlobPart], { type: 'image/png' }), name: file.name };
  if (kind === 'webp') return { blob: new Blob([stripWebp(bytes, keepColor).bytes as BlobPart], { type: 'image/webp' }), name: file.name };
  if (kind === 'heic' || ext === 'heic' || ext === 'heif') {
    const { convertHeic } = await import('./formats');
    return { blob: await convertHeic(file, 'image/jpeg', 0.92), name: `${baseName(file.name)}.jpg` };
  }
  if (kind === 'tiff' || ext === 'tif' || ext === 'tiff') {
    const { convertTiff } = await import('./formats');
    return { blob: await convertTiff(file, 'image/png'), name: `${baseName(file.name)}.png` };
  }
  // Other formats are redrawn, which drops everything but the pixels.
  const img = await decodeImage(file);
  try {
    const { canvas, ctx } = makeCanvas(img.width, img.height);
    ctx.drawImage(img.source, 0, 0);
    return { blob: await encodeCanvas(canvas, 'image/png'), name: `${baseName(file.name)}.png` };
  } finally { img.close(); }
}

// ---------- dimensions ----------

function gcd(a: number, b: number): number { return b ? gcd(b, a % b) : a; }
export function aspectLabel(w: number, h: number): string {
  const g = gcd(w, h);
  const [a, b] = [w / g, h / g];
  if (a <= 32 && b <= 32) return `${a}:${b}`;
  const known: [number, string][] = [[1, '1:1'], [4 / 3, '4:3'], [3 / 2, '3:2'], [16 / 9, '16:9'], [16 / 10, '16:10'], [21 / 9, '21:9'], [5 / 4, '5:4'], [3 / 4, '3:4'], [2 / 3, '2:3'], [9 / 16, '9:16'], [4 / 5, '4:5']];
  const r = w / h;
  const near = known.find(([k]) => Math.abs(k - r) / k < 0.01);
  return near ? `≈ ${near[1]} (${r.toFixed(3)})` : `${r.toFixed(3)} : 1`;
}

export async function imageDimensions(file: File): Promise<InspectResult> {
  let w = 0, h = 0;
  try { const img = await decodeImage(file); w = img.width; h = img.height; img.close(); }
  catch {
    const exifr = (await import('exifr')).default;
    const d = await exifr.parse(file, { tiff: true, exif: true, ihdr: true, mergeOutput: true }).catch(() => undefined);
    w = (d?.ExifImageWidth ?? d?.ImageWidth ?? 0) as number; h = (d?.ExifImageHeight ?? d?.ImageHeight ?? 0) as number;
    if (!w || !h) throw new ToolError('unsupported_format', 'This browser could not read the size of this image.');
  }
  const rows: InfoRow[] = [
    ['Dimensions', `${w} × ${h} px`],
    ['Megapixels', `${((w * h) / 1e6).toFixed(2)} MP`],
    ['Aspect ratio', aspectLabel(w, h)],
    ['Orientation', w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait'],
  ];
  try {
    const exifr = (await import('exifr')).default;
    const d = await exifr.parse(file, { tiff: true, jfif: true, ihdr: true, mergeOutput: true }).catch(() => undefined);
    let dpi = (d?.XResolution as number | undefined) ?? undefined;
    if (d?.ResolutionUnit === 'Centimeter' || d?.ResolutionUnit === 3) dpi = dpi ? dpi * 2.54 : undefined;
    if (!dpi && d?.XDensity && (d?.Units === 1 || d?.ResolutionUnit === 1)) dpi = d.XDensity as number;
    if (dpi && dpi > 1) {
      rows.push(['Resolution', `${Math.round(dpi)} DPI`]);
      rows.push(['Print size at that DPI', `${(w / dpi).toFixed(2)} × ${(h / dpi).toFixed(2)} in · ${((w / dpi) * 2.54).toFixed(1)} × ${((h / dpi) * 2.54).toFixed(1)} cm`]);
    }
  } catch { /* no resolution info */ }
  rows.push(['At 300 DPI prints', `${(w / 300).toFixed(2)} × ${(h / 300).toFixed(2)} in · ${((w / 300) * 2.54).toFixed(1)} × ${((h / 300) * 2.54).toFixed(1)} cm`]);
  rows.push(['File size', formatBytes(file.size)]);
  return { rows };
}

// ---------- QR codes ----------

export function describeQr(text: string): InfoRow[] {
  const rows: InfoRow[] = [['Content', text]];
  if (/^https?:\/\//i.test(text)) rows.push(['Type', 'Web link']);
  else if (/^WIFI:/i.test(text)) {
    rows.push(['Type', 'Wi-Fi network']);
    const field = (k: string) => new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`, 'i').exec(text)?.[1]?.replace(/\\(.)/g, '$1');
    const ssid = field('S'), pass = field('P'), sec = field('T');
    if (ssid) rows.push(['Network name', ssid]);
    if (pass) rows.push(['Password', pass]);
    if (sec) rows.push(['Security', sec]);
  } else if (/^mailto:/i.test(text)) rows.push(['Type', 'Email address'], ['Email', text.replace(/^mailto:/i, '').split('?')[0]]);
  else if (/^tel:/i.test(text)) rows.push(['Type', 'Phone number'], ['Number', text.slice(4)]);
  else if (/^BEGIN:VCARD/i.test(text)) rows.push(['Type', 'Contact card (vCard)']);
  else if (/^BEGIN:VEVENT|^BEGIN:VCALENDAR/i.test(text)) rows.push(['Type', 'Calendar event']);
  else if (/^geo:/i.test(text)) rows.push(['Type', 'Map location'], ['Coordinates', text.slice(4)]);
  else rows.push(['Type', 'Text']);
  return rows;
}

export async function readQr(file: File): Promise<InspectResult> {
  const jsQR = (await import('jsqr')).default;
  const img = await decodeImage(file);
  try {
    // Try a few sizes: very large photos and tiny screenshots both read better rescaled.
    const longest = Math.max(img.width, img.height);
    const targets = [Math.min(longest, 1600), 1000, 600, Math.min(longest * 2, 1600)].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
    for (const t of targets) {
      const s = t / longest;
      const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
      const { ctx } = makeCanvas(w, h);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img.source, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      const code = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (code?.data) return { tone: 'success', note: 'QR code found.', rows: describeQr(code.data) };
    }
  } finally { img.close(); }
  return { tone: 'warning', note: 'No QR code found. Try a sharper, closer photo with the whole code visible.', rows: [] };
}

export async function makeQr(text: string, o: { format: 'png' | 'svg'; size: number; level: string; margin: number; dark: string; light: string }): Promise<Blob> {
  const QRCode = (await import('qrcode')).default;
  const opts = { errorCorrectionLevel: o.level as 'L' | 'M' | 'Q' | 'H', margin: o.margin, color: { dark: o.dark, light: o.light } };
  if (o.format === 'svg') return new Blob([await QRCode.toString(text, { ...opts, type: 'svg', width: o.size })], { type: 'image/svg+xml' });
  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, text, { ...opts, width: o.size });
  return encodeCanvas(canvas, 'image/png');
}
