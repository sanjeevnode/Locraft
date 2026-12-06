// PDF editing with pdf-lib (MIT): stamps, page numbers, cropping, sizes, metadata, bookmarks,
// flattening, repair and compression. Loads only when one of these tools runs.
import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFHexString, StandardFonts,
  concatTransformationMatrix, degrees, drawObject, popGraphicsState, pushGraphicsState, rgb, type PDFFont, type PDFPage,
} from 'pdf-lib';
import { loadPdf, savePdf } from './pdf';
import { parsePages } from './pages';
import { ToolError } from './errors';
import { baseName } from '@/lib/format';

type Progress = (f: number) => void;

// ---------- drawing in "what you see" coordinates ----------

/** The visible page box after rotation: width, height and how to map visual points to PDF points. */
function visualFrame(page: PDFPage) {
  const box = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const W = box.width, H = box.height;
  const vw = rot % 180 ? H : W, vh = rot % 180 ? W : H;
  const toPdf = (vx: number, vy: number): [number, number] => {
    if (rot === 90) return [box.x + W - vy, box.y + vx];
    if (rot === 180) return [box.x + W - vx, box.y + H - vy];
    if (rot === 270) return [box.x + vy, box.y + H - vx];
    return [box.x + vx, box.y + vy];
  };
  return { vw, vh, rot, toPdf };
}

export function hexToRgb(hex: string) {
  const v = parseInt(hex.replace('#', ''), 16) || 0;
  return rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
}

/** WinAnsi-only standard fonts cannot draw every character: replace the ones they cannot. */
export function safeText(font: PDFFont, text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    try { font.encodeText(ch); out += ch; } catch { out += ch.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?') || '?'; }
  }
  return out;
}

interface Stamp { font: PDFFont; size: number; color: string; opacity?: number }

/** Draws text centred on a visual point, turned by `angle` degrees, so it reads upright on rotated pages too. */
function stampAt(page: PDFPage, text: string, s: Stamp, cx: number, cy: number, angle = 0, align: 'left' | 'center' | 'right' = 'center') {
  const f = visualFrame(page);
  const t = safeText(s.font, text);
  const w = s.font.widthOfTextAtSize(t, s.size);
  const capH = s.font.heightAtSize(s.size, { descender: false }) * 0.7;
  const a = (angle * Math.PI) / 180;
  const ox = align === 'left' ? 0 : align === 'right' ? -w : -w / 2;
  // Baseline start in visual space, rotated around the anchor.
  const vx = cx + ox * Math.cos(a) - (-capH / 2) * Math.sin(a);
  const vy = cy + ox * Math.sin(a) + (-capH / 2) * Math.cos(a);
  const [x, y] = f.toPdf(vx, vy);
  page.drawText(t, { x, y, size: s.size, font: s.font, color: hexToRgb(s.color), opacity: s.opacity ?? 1, rotate: degrees(angle + f.rot) });
}

export type Spot = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
function spotPoint(page: PDFPage, spot: Spot, margin: number, size: number) {
  const { vw, vh } = visualFrame(page);
  const [v, h] = spot.split('-');
  const x = h === 'left' ? margin : h === 'right' ? vw - margin : vw / 2;
  const y = v === 'top' ? vh - margin - size / 2 : margin + size / 2;
  return { x, y, align: (h === 'center' ? 'center' : h) as 'left' | 'center' | 'right' };
}

const fill = (template: string, n: number, total: number, file: string) => template
  .replace(/\{(n|page)\}/g, String(n)).replace(/\{(total|pages)\}/g, String(total))
  .replace(/\{date\}/g, new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))
  .replace(/\{file\}/g, baseName(file));

const MM = 72 / 25.4;

export async function addPageNumbers(file: File, o: { spot: Spot; format: string; start: number; size: number; margin: number; skipFirst: boolean; pages: string }) {
  const doc = await loadPdf(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const count = doc.getPageCount();
  const chosen = new Set(parsePages(o.pages || 'all', count));
  let n = o.start;
  doc.getPages().forEach((page, i) => {
    if (o.skipFirst && i === 0) return;
    if (!chosen.has(i)) return;
    const total = count - (o.skipFirst ? 1 : 0) + o.start - 1;
    const p = spotPoint(page, o.spot, o.margin * MM, o.size);
    stampAt(page, fill(o.format, n, total, file.name), { font, size: o.size, color: '#333333' }, p.x, p.y, 0, p.align);
    n++;
  });
  return savePdf(doc);
}

export async function addWatermark(file: File, o: { text: string; size: number; opacity: number; color: string; angle: number; layout: 'center' | 'tile'; pages: string }) {
  if (!o.text.trim()) throw new ToolError('invalid_input', 'Type the watermark text first.');
  const doc = await loadPdf(file);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const chosen = new Set(parsePages(o.pages || 'all', doc.getPageCount()));
  const s: Stamp = { font, size: o.size, color: o.color, opacity: o.opacity / 100 };
  doc.getPages().forEach((page, i) => {
    if (!chosen.has(i)) return;
    const { vw, vh } = visualFrame(page);
    if (o.layout === 'tile') {
      const w = font.widthOfTextAtSize(safeText(font, o.text), o.size);
      const stepX = w + o.size * 3, stepY = o.size * 5;
      for (let y = stepY / 2, row = 0; y < vh + stepY; y += stepY, row++) {
        for (let x = (row % 2 ? stepX / 2 : 0); x < vw + stepX; x += stepX) stampAt(page, o.text, s, x, y, o.angle);
      }
    } else {
      // Shrink to fit so a long word never runs off a small page.
      const w = font.widthOfTextAtSize(safeText(font, o.text), o.size);
      const room = o.angle ? 0.85 * Math.hypot(vw, vh) * Math.min(1, vh / vw, vw / vh) ** 0.5 : 0.9 * vw;
      const size = w > room ? (o.size * room) / w : o.size;
      stampAt(page, o.text, { ...s, size }, vw / 2, vh / 2, o.angle);
    }
  });
  return savePdf(doc);
}

export async function addHeaderFooter(file: File, o: { header: string; headerAlign: string; footer: string; footerAlign: string; size: number; margin: number; skipFirst: boolean }) {
  if (!o.header.trim() && !o.footer.trim()) throw new ToolError('invalid_input', 'Type a header, a footer, or both.');
  const doc = await loadPdf(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const total = doc.getPageCount();
  doc.getPages().forEach((page, i) => {
    if (o.skipFirst && i === 0) return;
    for (const [text, align, v] of [[o.header, o.headerAlign, 'top'], [o.footer, o.footerAlign, 'bottom']] as const) {
      if (!text.trim()) continue;
      const p = spotPoint(page, `${v}-${align}` as Spot, o.margin * MM, o.size);
      stampAt(page, fill(text, i + 1, total, file.name), { font, size: o.size, color: '#444444' }, p.x, p.y, 0, p.align);
    }
  });
  return savePdf(doc);
}

// ---------- page boxes and sizes ----------

export interface Box { x: number; y: number; width: number; height: number }

/** Crops pages to the given boxes (PDF points), or by margins in mm. */
export async function cropPages(file: File, o: { pages: string; margins?: [number, number, number, number]; boxes?: (Box | null)[] }) {
  const doc = await loadPdf(file);
  const chosen = new Set(parsePages(o.pages || 'all', doc.getPageCount()));
  doc.getPages().forEach((page, i) => {
    if (!chosen.has(i)) return;
    let b: Box | null = null;
    if (o.boxes) b = o.boxes[i] ?? null;
    else if (o.margins) {
      const c = page.getCropBox();
      const f = visualFrame(page);
      // Margins are given as the reader sees the page: top, right, bottom, left.
      let [t, r, btm, l] = o.margins.map((m) => m * MM);
      if (f.rot === 90) [t, r, btm, l] = [l, t, r, btm];
      else if (f.rot === 180) [t, r, btm, l] = [btm, l, t, r];
      else if (f.rot === 270) [t, r, btm, l] = [r, btm, l, t];
      b = { x: c.x + l, y: c.y + btm, width: c.width - l - r, height: c.height - t - btm };
    }
    if (!b) return;
    if (b.width < 10 || b.height < 10) throw new ToolError('invalid_input', `Those margins leave nothing of page ${i + 1}. Use smaller margins.`);
    page.setMediaBox(b.x, b.y, b.width, b.height);
    page.setCropBox(b.x, b.y, b.width, b.height);
    page.node.delete(PDFName.of('TrimBox'));
    page.node.delete(PDFName.of('BleedBox'));
    page.node.delete(PDFName.of('ArtBox'));
  });
  return savePdf(doc);
}

export async function duplicatePages(file: File, o: { pages: string; copies: number; where: 'after' | 'end' }) {
  const doc = await loadPdf(file);
  const count = doc.getPageCount();
  const chosen = parsePages(o.pages || 'all', count);
  const copies = Math.max(1, Math.min(20, o.copies));
  if (count + chosen.length * copies > 5000) throw new ToolError('too_large', 'That would make more than 5000 pages. Choose fewer pages or copies.');
  if (o.where === 'end') {
    for (let c = 0; c < copies; c++) for (const p of await doc.copyPages(doc, chosen)) doc.addPage(p);
  } else {
    // Work from the back so earlier insertions do not shift later page numbers.
    for (const idx of [...chosen].sort((a, b) => b - a)) {
      const dupes = await doc.copyPages(doc, Array(copies).fill(idx));
      dupes.forEach((p, k) => doc.insertPage(idx + 1 + k, p));
    }
  }
  return savePdf(doc);
}

export const PAPER: Record<string, [number, number]> = {
  a3: [841.89, 1190.55], a4: [595.28, 841.89], a5: [419.53, 595.28], letter: [612, 792], legal: [612, 1008], tabloid: [792, 1224],
};

export async function resizePages(file: File, o: { size: string; orientation: 'auto' | 'portrait' | 'landscape'; fit: 'fit' | 'fill' | 'none'; margin: number }, progress: Progress) {
  const src = await loadPdf(file);
  const out = await PDFDocument.create();
  const pages = src.getPages();
  const embedded = await out.embedPages(pages);
  const [pw, ph] = PAPER[o.size] ?? PAPER.a4;
  pages.forEach((page, i) => {
    const f = visualFrame(page);
    const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && f.vw > f.vh);
    const W = landscape ? ph : pw, H = landscape ? pw : ph;
    const m = o.margin * MM;
    const scale = o.fit === 'none' ? 1 : (o.fit === 'fit' ? Math.min : Math.max)((W - 2 * m) / f.vw, (H - 2 * m) / f.vh);
    const target = out.addPage([W, H]);
    // Draw the page upright: undo its /Rotate, then centre it.
    const e = embedded[i];
    const sw = e.width * scale, sh = e.height * scale;
    const vw = f.vw * scale, vh = f.vh * scale;
    const left = (W - vw) / 2, bottom = (H - vh) / 2;
    const [x, y] = f.rot === 90 ? [left, bottom + vh] : f.rot === 180 ? [left + vw, bottom + vh] : f.rot === 270 ? [left + vw, bottom] : [left, bottom];
    target.drawPage(e, { x, y, width: sw, height: sh, rotate: degrees(-f.rot) });
    progress((i + 1) / pages.length);
  });
  return savePdf(out);
}

// ---------- metadata ----------

const infoDict = (doc: PDFDocument) => (doc as unknown as { getInfoDict(): PDFDict }).getInfoDict();

export async function readPdfInfo(file: File) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false, ignoreEncryption: true });
  return {
    title: doc.getTitle() ?? '', author: doc.getAuthor() ?? '', subject: doc.getSubject() ?? '', keywords: doc.getKeywords() ?? '',
    creator: doc.getCreator() ?? '', producer: doc.getProducer() ?? '', created: doc.getCreationDate(), modified: doc.getModificationDate(),
    pages: doc.getPageCount(), encrypted: doc.isEncrypted,
  };
}

const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped'];

export async function writePdfInfo(file: File, o: { title: string; author: string; subject: string; keywords: string; creator: string; clearOthers: boolean }) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }).catch(() => loadPdf(file));
  const info = infoDict(doc);
  const set = (key: string, v: string) => {
    if (v.trim()) info.set(PDFName.of(key), PDFHexString.fromText(v.trim()));
    else info.delete(PDFName.of(key));
  };
  set('Title', o.title); set('Author', o.author); set('Subject', o.subject); set('Keywords', o.keywords); set('Creator', o.creator);
  if (o.clearOthers) {
    for (const key of info.keys()) if (!INFO_KEYS.slice(0, 5).includes(key.decodeText())) info.delete(key);
    doc.catalog.delete(PDFName.of('Metadata'));
  }
  doc.setModificationDate(new Date());
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
}

/** Removes the document information and XMP metadata (author, software, dates). */
export async function stripPdfMetadata(file: File) {
  const doc = await loadPdf(file);
  const info = infoDict(doc);
  for (const key of info.keys()) info.delete(key);
  doc.catalog.delete(PDFName.of('Metadata'));
  doc.catalog.delete(PDFName.of('PieceInfo'));
  for (const page of doc.getPages()) { page.node.delete(PDFName.of('Metadata')); page.node.delete(PDFName.of('PieceInfo')); }
  return new Blob([(await doc.save({ useObjectStreams: true })) as BlobPart], { type: 'application/pdf' });
}

// ---------- bookmarks ----------

export interface Bookmark { title: string; page: number; level: number }

/** "Title | page" lines; each two spaces (or "-") of indent nests one level deeper. */
export function parseBookmarks(text: string, pageCount: number): Bookmark[] {
  const out: Bookmark[] = [];
  text.replace(/\r\n?/g, '\n').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const indent = /^[\s-]*/.exec(line)![0];
    const level = Math.min(8, (indent.match(/-/g)?.length ?? 0) + Math.floor(indent.replace(/-/g, '').replace(/\t/g, '  ').length / 2));
    const body = line.slice(indent.length);
    const m = /^(.*?)\s*[|:]\s*(\d+)\s*$/.exec(body) ?? /^(.*?)\s+(\d+)\s*$/.exec(body);
    if (!m || !m[1].trim()) throw new ToolError('invalid_input', `Line ${i + 1} needs a title and a page number, like "Introduction | 3".`);
    const page = Number(m[2]);
    if (page < 1 || page > pageCount) throw new ToolError('invalid_input', `Line ${i + 1} points at page ${page}, but this PDF has ${pageCount} page${pageCount === 1 ? '' : 's'}.`);
    out.push({ title: m[1].trim(), page, level: out.length ? Math.min(level, out[out.length - 1].level + 1) : 0 });
  });
  return out;
}

export function formatBookmarks(items: Bookmark[]): string {
  return items.map((b) => `${'  '.repeat(b.level)}${b.title} | ${b.page}`).join('\n');
}

export async function writeBookmarks(file: File, text: string) {
  const doc = await loadPdf(file);
  const items = parseBookmarks(text, doc.getPageCount());
  const ctx = doc.context;
  doc.catalog.delete(PDFName.of('Outlines'));
  if (!items.length) return savePdf(doc);
  const pageRefs = doc.getPages().map((p) => p.ref);
  const root = ctx.obj({ Type: 'Outlines' }) as PDFDict;
  const rootRef = ctx.register(root);
  type Node = { item?: Bookmark; ref: PDFRef; dict: PDFDict; children: Node[] };
  const top: Node = { ref: rootRef, dict: root, children: [] };
  const stack: Node[] = [top];
  for (const item of items) {
    const dict = ctx.obj({}) as PDFDict;
    dict.set(PDFName.of('Title'), PDFHexString.fromText(item.title));
    dict.set(PDFName.of('Dest'), ctx.obj([pageRefs[item.page - 1], PDFName.of('XYZ'), null, null, null]));
    const node: Node = { item, ref: ctx.register(dict), dict, children: [] };
    while (stack.length > item.level + 1) stack.pop();
    const parent = stack[stack.length - 1];
    dict.set(PDFName.of('Parent'), parent.ref);
    parent.children.push(node);
    stack.push(node);
  }
  const link = (n: Node): number => {
    let total = 0;
    n.children.forEach((c, i) => {
      if (i > 0) c.dict.set(PDFName.of('Prev'), n.children[i - 1].ref);
      if (i < n.children.length - 1) c.dict.set(PDFName.of('Next'), n.children[i + 1].ref);
      total += 1 + link(c);
    });
    if (n.children.length) {
      n.dict.set(PDFName.of('First'), n.children[0].ref);
      n.dict.set(PDFName.of('Last'), n.children[n.children.length - 1].ref);
      // Top-level entries start expanded (positive count); nested ones collapsed.
      n.dict.set(PDFName.of('Count'), PDFNumber.of(n === top || (n.item?.level ?? 0) === 0 ? total : -total));
    }
    return total;
  };
  link(top);
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
  return savePdf(doc);
}

// ---------- flatten ----------

function num(a: PDFArray | undefined, i: number) { const v = a?.get(i); return v instanceof PDFNumber ? v.asNumber() : 0; }

/** Draws each annotation's appearance into the page itself, then removes the annotation. */
export async function flattenPdf(file: File, o: { forms: boolean; annotations: boolean }) {
  const doc = await loadPdf(file);
  if (o.forms) {
    try { doc.getForm().flatten({ updateFieldAppearances: true }); } catch { /* no form, or one pdf-lib cannot redraw */ }
  }
  let flattened = 0;
  if (o.annotations) {
    for (const page of doc.getPages()) {
      const annots = page.node.Annots();
      if (!annots) continue;
      const keep: PDFRef[] = [];
      for (let i = 0; i < annots.size(); i++) {
        const ref = annots.get(i);
        const annot = doc.context.lookup(ref);
        if (!(annot instanceof PDFDict)) continue;
        const subtype = annot.get(PDFName.of('Subtype'))?.toString();
        if (subtype === '/Link' || subtype === '/Popup' || subtype === '/Widget') { if (ref instanceof PDFRef) keep.push(ref); continue; }
        const flags = (annot.get(PDFName.of('F')) as PDFNumber | undefined)?.asNumber() ?? 0;
        const ap = annot.lookup(PDFName.of('AP'));
        let normal = ap instanceof PDFDict ? ap.get(PDFName.of('N')) : undefined;
        const resolved = normal instanceof PDFRef ? doc.context.lookup(normal) : normal;
        if (resolved instanceof PDFDict && !(resolved instanceof PDFRawStream)) {
          const state = annot.get(PDFName.of('AS'));
          normal = state ? resolved.get(state as PDFName) : undefined;
        }
        if (!(flags & 2) && normal instanceof PDFRef) {
          const stream = doc.context.lookup(normal);
          if (stream instanceof PDFRawStream) {
            const rect = annot.lookup(PDFName.of('Rect'), PDFArray);
            const bbox = stream.dict.lookup(PDFName.of('BBox'), PDFArray);
            const m = stream.dict.lookup(PDFName.of('Matrix'));
            const M = m instanceof PDFArray ? [0, 1, 2, 3, 4, 5].map((k) => num(m, k)) : [1, 0, 0, 1, 0, 0];
            const corners = [[num(bbox, 0), num(bbox, 1)], [num(bbox, 2), num(bbox, 1)], [num(bbox, 0), num(bbox, 3)], [num(bbox, 2), num(bbox, 3)]]
              .map(([x, y]) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]]);
            const bx1 = Math.min(...corners.map((c) => c[0])), bx2 = Math.max(...corners.map((c) => c[0]));
            const by1 = Math.min(...corners.map((c) => c[1])), by2 = Math.max(...corners.map((c) => c[1]));
            const rx1 = Math.min(num(rect, 0), num(rect, 2)), rx2 = Math.max(num(rect, 0), num(rect, 2));
            const ry1 = Math.min(num(rect, 1), num(rect, 3)), ry2 = Math.max(num(rect, 1), num(rect, 3));
            const sx = bx2 > bx1 ? (rx2 - rx1) / (bx2 - bx1) : 1, sy = by2 > by1 ? (ry2 - ry1) / (by2 - by1) : 1;
            const name = page.node.newXObject('Flat', normal);
            page.pushOperators(pushGraphicsState(), concatTransformationMatrix(sx, 0, 0, sy, rx1 - bx1 * sx, ry1 - by1 * sy), drawObject(name), popGraphicsState());
            flattened++;
          }
        }
      }
      if (keep.length) page.node.set(PDFName.of('Annots'), doc.context.obj(keep));
      else page.node.delete(PDFName.of('Annots'));
    }
  }
  if (o.forms) doc.catalog.delete(PDFName.of('AcroForm'));
  return { blob: await savePdf(doc), flattened };
}

// ---------- repair ----------

export async function repairPdf(file: File, progress: Progress): Promise<{ blob: Blob; method: 'rebuilt' | 'rendered' }> {
  const bytes = await file.arrayBuffer();
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false, throwOnInvalidObject: false, updateMetadata: false });
    if (!doc.getPageCount()) throw new Error('no pages');
    // Copy every page into a fresh file: this rebuilds the cross-reference table and drops broken leftovers.
    const out = await PDFDocument.create();
    const pages = await out.copyPages(doc, doc.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    const t = doc.getTitle(); if (t) out.setTitle(t);
    progress(0.8);
    return { blob: await savePdf(out), method: 'rebuilt' };
  } catch (e) {
    if (/encrypt/i.test(String((e as Error)?.message))) throw new ToolError('password_protected', 'This PDF is password-protected. Remove the password first.');
    // pdf.js reads badly damaged files that pdf-lib cannot: save what it can see as images.
    const { rasterizePdf } = await import('./pdfjs');
    return { blob: await rasterizePdf(file, { scale: 2, gray: false, quality: 0.85 }, progress), method: 'rendered' };
  }
}

// ---------- compression ----------

async function recompressJpeg(bytes: Uint8Array, maxSide: number, quality: number): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' })); } catch { return null; }
  try {
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
    return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), width: w, height: h } : null;
  } finally { bmp.close(); }
}

export async function compressPdf(file: File, level: 'light' | 'balanced' | 'strong', progress: Progress): Promise<{ blob: Blob; images: number }> {
  const doc = await loadPdf(file);
  const settings = { light: { max: 2400, q: 0.82 }, balanced: { max: 1600, q: 0.7 }, strong: { max: 1100, q: 0.55 } }[level];
  const objects = doc.context.enumerateIndirectObjects();
  let done = 0, images = 0;
  for (const [ref, obj] of objects) {
    done++;
    if (done % 25 === 0) progress(0.1 + (done / objects.length) * 0.8);
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    if (d.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue;
    const filter = d.get(PDFName.of('Filter'));
    const isDct = filter?.toString() === '/DCTDecode' || (filter instanceof PDFArray && filter.size() === 1 && filter.get(0).toString() === '/DCTDecode');
    if (!isDct || d.has(PDFName.of('Decode')) || d.get(PDFName.of('ImageMask'))?.toString() === 'true') continue;
    const cs = d.lookup(PDFName.of('ColorSpace'));
    const csName = cs instanceof PDFArray ? cs.get(0).toString() : cs?.toString();
    if (csName === '/DeviceCMYK' || csName === '/Indexed' || csName === '/Separation' || csName === '/DeviceN') continue;
    if (cs instanceof PDFArray && csName === '/ICCBased') {
      const icc = doc.context.lookup(cs.get(1));
      const n = icc instanceof PDFRawStream ? (icc.dict.get(PDFName.of('N')) as PDFNumber | undefined)?.asNumber() : undefined;
      if (n === 4) continue;
    }
    const before = obj.contents.length;
    if (before < 20 * 1024) continue;
    const r = await recompressJpeg(obj.contents, settings.max, settings.q);
    if (!r || r.bytes.length > before * 0.9) continue;
    const nd = d.clone(doc.context);
    nd.set(PDFName.of('Width'), PDFNumber.of(r.width));
    nd.set(PDFName.of('Height'), PDFNumber.of(r.height));
    nd.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
    nd.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    nd.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
    nd.delete(PDFName.of('DecodeParms'));
    nd.set(PDFName.of('Length'), PDFNumber.of(r.bytes.length));
    doc.context.assign(ref, PDFRawStream.of(nd, r.bytes));
    images++;
  }
  doc.catalog.delete(PDFName.of('PieceInfo'));
  const blob = await savePdf(doc, true);
  progress(1);
  return { blob: blob.size < file.size ? blob : file, images };
}

// ---------- passwords ----------

export async function protectPdf(file: File, o: { password: string; owner: string; print: boolean; copy: boolean; edit: boolean }) {
  if (o.password.length < 1) throw new ToolError('invalid_input', 'Type a password to lock the PDF with.');
  const { PDFDocument: Doc } = await import('@cantoo/pdf-lib');
  let doc;
  try { doc = await Doc.load(await file.arrayBuffer()); } catch (e) {
    if (/encrypt/i.test(String((e as Error)?.message))) throw new ToolError('password_protected', 'This PDF already has a password. Remove it first, then add a new one.');
    throw new ToolError('damaged_file', 'This file could not be read as a PDF. It may be damaged.');
  }
  const owner = o.owner || Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(36).padStart(2, '0')).join('');
  doc.encrypt({
    userPassword: o.password, ownerPassword: owner,
    permissions: { printing: o.print ? 'highResolution' : false, copying: o.copy, modifying: o.edit, annotating: o.edit, fillingForms: true, contentAccessibility: true, documentAssembly: o.edit },
  });
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
}

export async function unlockPdf(file: File, password: string) {
  const { PDFDocument: Doc, PDFDict: Dict, PDFName: Name, PDFRawStream: Raw } = await import('@cantoo/pdf-lib');
  const bytes = await file.arrayBuffer();
  let probe;
  try { probe = await Doc.load(bytes, { ignoreEncryption: true, updateMetadata: false }); } catch { throw new ToolError('damaged_file', 'This file could not be read as a PDF. It may be damaged.'); }
  if (!probe.isEncrypted) throw new ToolError('invalid_input', 'This PDF has no password, so there is nothing to remove.');
  let doc;
  try { doc = await Doc.load(bytes, { password, updateMetadata: false }); } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/password/i.test(msg)) throw new ToolError('password_protected', password ? 'That password is not right for this PDF. Check it and try again.' : 'This PDF needs its password to open. Type it in the settings.');
    throw new ToolError('damaged_file', 'This PDF could not be unlocked. It may use an encryption this tool does not support.');
  }
  // Drop leftovers that still point at the old encryption (old cross-reference streams, the key dictionary).
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof Raw ? obj.dict : obj instanceof Dict ? obj : null;
    if (!dict) continue;
    const type = dict.get(Name.of('Type'))?.toString();
    const isKey = dict.get(Name.of('Filter'))?.toString() === '/Standard' && dict.has(Name.of('O')) && dict.has(Name.of('U'));
    if (type === '/XRef' || isKey || (dict.has(Name.of('Encrypt')) && dict.has(Name.of('Root')))) doc.context.delete(ref);
  }
  return new Blob([(await doc.save({ useObjectStreams: true })) as BlobPart], { type: 'application/pdf' });
}


// ---------- hands-on edits (PDF Editor and Signer) ----------

/** An object placed on a page, in normalised coordinates of the page as displayed (origin top-left). */
export interface PlacedObject {
  page: number;
  kind: 'text' | 'box' | 'whiteout' | 'highlight' | 'ellipse' | 'image';
  x: number; y: number; w: number; h: number;
  text?: string;
  /** Text size as a fraction of the page height. */
  size?: number;
  color?: string;
  font?: 'sans' | 'serif' | 'mono';
  bold?: boolean;
  /** PNG or JPG bytes for images and signatures. */
  image?: { bytes: Uint8Array; type: 'png' | 'jpg' };
}

export async function applyEdits(file: File, objects: PlacedObject[]): Promise<Blob> {
  const doc = await loadPdf(file);
  const fontCache = new Map<string, PDFFont>();
  const fontFor = async (o: PlacedObject) => {
    const name = o.font === 'serif' ? (o.bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman)
      : o.font === 'mono' ? (o.bold ? StandardFonts.CourierBold : StandardFonts.Courier)
        : o.bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
    if (!fontCache.has(name)) fontCache.set(name, await doc.embedFont(name));
    return fontCache.get(name)!;
  };
  const pages = doc.getPages();
  for (const o of objects) {
    const page = pages[o.page];
    if (!page) continue;
    const f = visualFrame(page);
    const left = o.x * f.vw, top = (1 - o.y) * f.vh, w = o.w * f.vw, h = o.h * f.vh;
    const [bx, by] = f.toPdf(left, top - h);
    const rotate = degrees(f.rot);
    const color = hexToRgb(o.color ?? '#000000');
    if (o.kind === 'whiteout') page.drawRectangle({ x: bx, y: by, width: w, height: h, rotate, color: rgb(1, 1, 1) });
    else if (o.kind === 'highlight') page.drawRectangle({ x: bx, y: by, width: w, height: h, rotate, color: hexToRgb(o.color ?? '#ffe14d'), opacity: 0.4 });
    else if (o.kind === 'box') page.drawRectangle({ x: bx, y: by, width: w, height: h, rotate, borderColor: color, borderWidth: Math.max(1, f.vw / 400) });
    else if (o.kind === 'ellipse') {
      const [cx, cy] = f.toPdf(left + w / 2, top - h / 2);
      page.drawEllipse({ x: cx, y: cy, xScale: (f.rot % 180 ? h : w) / 2, yScale: (f.rot % 180 ? w : h) / 2, borderColor: color, borderWidth: Math.max(1, f.vw / 400) });
    } else if (o.kind === 'image' && o.image) {
      const img = o.image.type === 'png' ? await doc.embedPng(o.image.bytes) : await doc.embedJpg(o.image.bytes);
      page.drawImage(img, { x: bx, y: by, width: w, height: h, rotate });
    } else if (o.kind === 'text' && o.text) {
      const font = await fontFor(o);
      const size = (o.size ?? 0.02) * f.vh;
      o.text.split('\n').forEach((line, i) => {
        const [x, y] = f.toPdf(left, top - size * 0.86 - i * size * 1.2);
        page.drawText(safeText(font, line), { x, y, size, font, color, rotate });
      });
    }
  }
  return savePdf(doc);
}

// ---------- form filling ----------

export interface FormFieldInfo { name: string; label: string; kind: 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'list'; value: string | boolean; options: string[]; page: number; readOnly: boolean; maxLength?: number }

export async function readForm(file: File): Promise<FormFieldInfo[]> {
  const doc = await loadPdf(file);
  const { PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } = await import('pdf-lib');
  let form;
  try { form = doc.getForm(); } catch { return []; }
  const pageOf = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
  const out: FormFieldInfo[] = [];
  for (const field of form.getFields()) {
    const widgets = field.acroField.getWidgets();
    const pref = widgets[0]?.P();
    let page = pref ? pageOf.get(pref.toString()) ?? -1 : -1;
    if (page < 0) {
      // Some files leave out the widget's page: find the page that lists it.
      doc.getPages().forEach((p, i) => { const annots = p.node.Annots(); if (annots && widgets.some((w) => annots.asArray().some((a) => doc.context.lookup(a) === w.dict))) page = i; });
    }
    const name = field.getName();
    const label = (name.split('.').pop() || name).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    const base = { name, label: label.charAt(0).toUpperCase() + label.slice(1), page: Math.max(0, page), readOnly: field.isReadOnly() };
    if (field instanceof PDFTextField) out.push({ ...base, kind: field.isMultiline() ? 'multiline' : 'text', value: field.getText() ?? '', options: [], maxLength: field.getMaxLength() });
    else if (field instanceof PDFCheckBox) out.push({ ...base, kind: 'checkbox', value: field.isChecked(), options: [] });
    else if (field instanceof PDFRadioGroup) out.push({ ...base, kind: 'radio', value: field.getSelected() ?? '', options: field.getOptions() });
    else if (field instanceof PDFDropdown) out.push({ ...base, kind: 'dropdown', value: field.getSelected()[0] ?? '', options: field.getOptions() });
    else if (field instanceof PDFOptionList) out.push({ ...base, kind: 'list', value: field.getSelected()[0] ?? '', options: field.getOptions() });
  }
  return out.sort((a, b) => a.page - b.page);
}

export async function fillForm(file: File, values: Record<string, string | boolean>, flatten: boolean): Promise<Blob> {
  const doc = await loadPdf(file);
  const { PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } = await import('pdf-lib');
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const field of form.getFields()) {
    const v = values[field.getName()];
    if (v === undefined || field.isReadOnly()) continue;
    try {
      if (field instanceof PDFTextField) field.setText(safeText(font, String(v)) || undefined);
      else if (field instanceof PDFCheckBox) { if (v) field.check(); else field.uncheck(); }
      else if (field instanceof PDFRadioGroup) { if (v) field.select(String(v)); else field.clear(); }
      else if (field instanceof PDFDropdown || field instanceof PDFOptionList) { if (v) field.select(String(v)); else field.clear(); }
    } catch { /* a value the field rejects (too long, unknown option) is skipped */ }
  }
  form.updateFieldAppearances(font);
  if (flatten) form.flatten();
  return savePdf(doc);
}
