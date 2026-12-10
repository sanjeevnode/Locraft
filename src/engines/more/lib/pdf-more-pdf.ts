// PDF work for the pdf-more batch with pdf-lib (MIT): N-up and booklet layouts, the four inspectors
// (page sizes, fonts, what takes the space, colour spaces) and a table writer for Excel to PDF.
// Loaded only inside run() or by the batch's hands-on tools, never on other pages.
import {
  PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObject, PDFRawStream, PDFRef, PDFStream, PDFBool,
  StandardFonts, decodePDFRawStream, degrees, rgb, type PDFFont, type PDFPage,
} from 'pdf-lib';
import { ToolError } from '@/engines/errors';
import {
  PT_PER_MM, SHEETS, bestSheetOrientation, bookletPlan, colorOps, fitInto, inOf, mmOf, nUpSlots, num, orientationOf, pageRanges,
  paperName, planColumns, tsvLine, type BookletPlan,
} from './pdf-more';

export type Progress = (f: number) => void;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const N = (s: string) => PDFName.of(s);

/** A finished inspection: headline figures, notes, and one or more tables (the first is shown first). */
export interface Report {
  pages?: number;
  stats: [label: string, value: string][];
  notes: { tone: 'success' | 'info' | 'warning' | 'danger'; title: string; text?: string }[];
  tables: { id: string; label: string; columns: string[]; rows: string[][]; numeric?: number[] }[];
}
export const reportTsv = (t: Report['tables'][number]) => [tsvLine(t.columns), ...t.rows.map((r) => tsvLine(r))].join('\n') + '\n';

/** Opens a PDF with pdf-lib. Inspectors may read encrypted files (names and sizes are not encrypted). */
export async function openPdf(bytes: ArrayBuffer | Uint8Array, name = 'This file', forReading = false): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: forReading, throwOnInvalidObject: false });
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/encrypt/i.test(msg)) throw new ToolError('password_protected', `“${name}” is password-protected. Remove the password with the PDF Password Remover first.`);
    throw new ToolError('damaged_file', `“${name}” could not be read as a PDF. It may be damaged: try the PDF Repair Tool.`);
  }
}

// ---------- page geometry ----------

/** The visible size of a page (crop box, turned by its rotation). */
export function visualSize(page: PDFPage): { w: number; h: number; rot: number; box: { x: number; y: number; width: number; height: number } } {
  const box = page.getCropBox();
  const rot = (((page.getRotation().angle % 360) + 360) % 360);
  return rot % 180 ? { w: box.height, h: box.width, rot, box } : { w: box.width, h: box.height, rot, box };
}

const hasContents = (page: PDFPage) => !!page.node.Contents();

/** Draws an embedded page upright into a box of the visible size `w × h` at (x, y), whatever its rotation. */
function drawUpright(target: PDFPage, emb: Awaited<ReturnType<PDFDocument['embedPage']>>, rot: number, x: number, y: number, scale: number, w: number, h: number) {
  // pdf-lib rotates counter-clockwise; /Rotate turns the page clockwise for display.
  if (rot === 90) target.drawPage(emb, { x, y: y + h, xScale: scale, yScale: scale, rotate: degrees(-90) });
  else if (rot === 180) target.drawPage(emb, { x: x + w, y: y + h, xScale: scale, yScale: scale, rotate: degrees(180) });
  else if (rot === 270) target.drawPage(emb, { x: x + w, y, xScale: scale, yScale: scale, rotate: degrees(90) });
  else target.drawPage(emb, { x, y, xScale: scale, yScale: scale });
}

async function embedAll(out: PDFDocument, pages: PDFPage[]) {
  const list: (Awaited<ReturnType<PDFDocument['embedPage']>> | null)[] = [];
  for (const p of pages) {
    if (!hasContents(p)) { list.push(null); continue; }
    const b = p.getCropBox();
    try { list.push(await out.embedPage(p, { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height })); } catch { list.push(null); }
  }
  return list;
}

// ---------- N-up ----------

export interface NUpOptions { perSheet: number; sheet: string; orientation: 'auto' | 'portrait' | 'landscape'; order: 'across' | 'down'; marginMm: number; gapMm: number; borders: boolean }

export async function nUp(src: PDFDocument, o: NUpOptions, progress: Progress = () => {}): Promise<{ doc: PDFDocument; sheets: number; sheetName: string }> {
  const pages = src.getPages();
  if (!pages.length) throw new ToolError('invalid_input', 'This PDF has no pages.');
  const first = visualSize(pages[0]);
  const base: [number, number] = o.sheet === 'original' ? [first.w, first.h] : SHEETS[o.sheet] ?? SHEETS.a4;
  const margin = o.marginMm * PT_PER_MM, gap = o.gapMm * PT_PER_MM;
  const turn = o.orientation === 'auto' ? bestSheetOrientation(o.perSheet, base, [first.w, first.h], margin, gap) : o.orientation;
  const [a, b] = [Math.min(...base), Math.max(...base)];
  const [W, H] = turn === 'landscape' ? [b, a] : [a, b];
  const out = await PDFDocument.create();
  const embedded = await embedAll(out, pages);
  const slots = nUpSlots(o.perSheet, W, H, margin, gap, o.order);
  let sheet: PDFPage | null = null;
  for (let i = 0; i < pages.length; i++) {
    if (i % o.perSheet === 0) sheet = out.addPage([W, H]);
    const v = visualSize(pages[i]);
    const f = fitInto(v.w, v.h, slots[i % o.perSheet]);
    const emb = embedded[i];
    if (emb) drawUpright(sheet!, emb, v.rot, f.x, f.y, f.scale, f.w, f.h);
    if (o.borders) sheet!.drawRectangle({ x: f.x, y: f.y, width: f.w, height: f.h, borderColor: rgb(0.55, 0.55, 0.58), borderWidth: 0.6 });
    if (i % 20 === 19) { progress((i + 1) / pages.length); await tick(); }
  }
  out.setProducer('Locraft');
  const sheetName = o.sheet === 'original' ? 'original size' : o.sheet === 'letter' || o.sheet === 'legal' || o.sheet === 'tabloid' ? o.sheet[0].toUpperCase() + o.sheet.slice(1) : o.sheet.toUpperCase();
  return { doc: out, sheets: out.getPageCount(), sheetName: `${sheetName} ${turn}` };
}

// ---------- booklets ----------

export interface BookletOptions { sheet: string; signature: number; backCover: boolean }

export async function booklet(src: PDFDocument, o: BookletOptions, progress: Progress = () => {}): Promise<{ doc: PDFDocument; plan: BookletPlan; sheetSize: [number, number] }> {
  const pages = src.getPages();
  if (!pages.length) throw new ToolError('invalid_input', 'This PDF has no pages.');
  const sizes = pages.map(visualSize);
  const pw = Math.max(...sizes.map((s) => s.w)), ph = Math.max(...sizes.map((s) => s.h));
  let W: number, H: number;
  if (o.sheet === 'original') { W = pw * 2; H = ph; } else { const [a, b] = SHEETS[o.sheet] ?? SHEETS.a4; W = b; H = a; }
  const plan = bookletPlan(pages.length, o.signature, o.backCover);
  const out = await PDFDocument.create();
  const embedded = await embedAll(out, pages);
  const half = W / 2;
  const place = (side: PDFPage, index: number, left: boolean) => {
    if (index < 0) return;
    const v = sizes[index];
    // Pages sit against the fold, so a smaller page lines up with the spine.
    const scale = Math.min(half / v.w, H / v.h);
    const w = v.w * scale, h = v.h * scale;
    const x = left ? half - w : half, y = (H - h) / 2;
    const emb = embedded[index];
    if (emb) drawUpright(side, emb, v.rot, x, y, scale, w, h);
  };
  plan.sheets.forEach((s, i) => {
    const front = out.addPage([W, H]);
    place(front, s.front[0], true); place(front, s.front[1], false);
    const back = out.addPage([W, H]);
    place(back, s.back[0], true); place(back, s.back[1], false);
    progress((i + 1) / plan.sheets.length);
  });
  out.setProducer('Locraft');
  return { doc: out, plan, sheetSize: [W, H] };
}

// ---------- page sizes ----------

const box = (b: { width: number; height: number }) => `${num(b.width)} × ${num(b.height)} pt`;
const same = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.width - b.width) < 0.01 && Math.abs(a.height - b.height) < 0.01;

export async function pageSizeReport(doc: PDFDocument, progress: Progress = () => {}): Promise<Report> {
  const pages = doc.getPages();
  const rows: string[][] = [];
  const kinds = new Map<string, number[]>();
  let rotated = 0;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const v = visualSize(p);
    const paper = paperName(v.w, v.h);
    const orient = orientationOf(v.w, v.h);
    if (v.rot) rotated++;
    const crop = v.box, media = p.getMediaBox();
    const extra: string[] = [];
    if (!same(media, crop)) extra.push(`Media ${box(media)}`);
    const bleed = p.getBleedBox(), trim = p.getTrimBox(), art = p.getArtBox();
    if (!same(bleed, crop)) extra.push(`Bleed ${box(bleed)}`);
    if (!same(trim, crop)) extra.push(`Trim ${box(trim)}`);
    if (!same(art, crop)) extra.push(`Art ${box(art)}`);
    const label = `${paper ?? `${num(mmOf(v.w), 0)} × ${num(mmOf(v.h), 0)} mm`} ${orient.toLowerCase()}`;
    kinds.set(label, [...(kinds.get(label) ?? []), i + 1]);
    rows.push([
      String(i + 1), `${num(v.w)} × ${num(v.h)}`, `${num(mmOf(v.w))} × ${num(mmOf(v.h))}`, `${num(inOf(v.w), 2)} × ${num(inOf(v.h), 2)}`,
      paper ?? 'Custom', orient, v.rot ? `${v.rot}°` : 'None', extra.join('; ') || 'Same as page',
    ]);
    if (i % 50 === 49) { progress((i + 1) / pages.length); await tick(); }
  }
  const groups = [...kinds].sort((a, b) => b[1].length - a[1].length);
  const notes: Report['notes'] = [];
  if (groups.length === 1) notes.push({ tone: 'success', title: pages.length === 1 ? `The page is ${groups[0][0]}` : `All ${pages.length} pages are ${groups[0][0]}` });
  else notes.push({ tone: 'warning', title: `Mixed page sizes: ${groups.length} kinds`, text: groups.map(([k, ps]) => `${k}: ${ps.length === 1 ? 'page' : 'pages'} ${pageRanges(ps)}`).join('. ') + '.' });
  if (rotated) notes.push({ tone: 'info', title: `${rotated} ${rotated === 1 ? 'page is' : 'pages are'} rotated`, text: 'Sizes are shown as the page appears on screen, after rotation.' });
  return {
    pages: pages.length,
    stats: [['Pages', num(pages.length, 0)], ['Sizes', num(groups.length, 0)], ['Most common', groups[0]?.[0] ?? '–'], ['Rotated', num(rotated, 0)]],
    notes,
    tables: [{ id: 'pages', label: 'Pages', columns: ['Page', 'Points', 'Millimetres', 'Inches', 'Paper', 'Orientation', 'Rotation', 'Other boxes'], rows, numeric: [0] }],
  };
}

// ---------- object walking ----------

type Ctx = PDFDocument['context'];
const look = (ctx: Ctx, o: PDFObject | undefined): PDFObject | undefined => (o instanceof PDFRef ? ctx.lookup(o) : o);
const dictOf = (o: PDFObject | undefined): PDFDict | undefined => (o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : undefined);
const nameOf = (o: PDFObject | undefined) => (o instanceof PDFName ? o.decodeText() : '');
const numOf = (o: PDFObject | undefined) => (o instanceof PDFNumber ? o.asNumber() : undefined);

/** The entries of a resource subdictionary (Font, XObject, ColorSpace…), resolved. */
function resourceEntries(ctx: Ctx, res: PDFDict | undefined, key: string): [string, PDFObject | undefined, PDFRef | undefined][] {
  const sub = dictOf(look(ctx, res?.get(N(key))));
  if (!sub) return [];
  return sub.entries().map(([k, v]) => [k.decodeText(), look(ctx, v), v instanceof PDFRef ? v : undefined]);
}

/** Calls `fn` with each resource dictionary used by a page: the page's own, then those of its form XObjects and patterns. */
function walkResources(ctx: Ctx, res: PDFDict | undefined, fn: (res: PDFDict | undefined, form?: PDFStream) => void, seen = new Set<PDFObject>()) {
  if (!res || seen.has(res)) return;
  seen.add(res);
  fn(res);
  for (const key of ['XObject', 'Pattern']) {
    for (const [, obj] of resourceEntries(ctx, res, key)) {
      if (!(obj instanceof PDFStream) || seen.has(obj)) continue;
      if (key === 'XObject' && nameOf(obj.dict.get(N('Subtype'))) !== 'Form') continue;
      seen.add(obj);
      const inner = dictOf(look(ctx, obj.dict.get(N('Resources'))));
      if (inner && !seen.has(inner)) walkResources(ctx, inner, (r, f) => fn(r, f ?? obj), seen);
      else fn(inner, obj);
    }
  }
}

// ---------- fonts ----------

const STANDARD_14 = new Set(['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Symbol', 'ZapfDingbats']);

export interface FontInfo { name: string; type: string; encoding: string; embedded: string; subset: boolean; unicode: boolean; isEmbedded: boolean; standard: boolean; pages: number[] }

function fontInfo(ctx: Ctx, font: PDFDict): Omit<FontInfo, 'pages'> {
  const subtype = nameOf(font.get(N('Subtype'))) || 'Unknown';
  let name = nameOf(look(ctx, font.get(N('BaseFont')))) || (subtype === 'Type3' ? 'Type 3 font' : 'Unnamed font');
  let descriptor = dictOf(look(ctx, font.get(N('FontDescriptor'))));
  let type = subtype;
  if (subtype === 'Type0') {
    const desc = look(ctx, font.get(N('DescendantFonts')));
    const cid = dictOf(desc instanceof PDFArray ? look(ctx, desc.get(0)) : desc);
    if (cid) {
      descriptor = dictOf(look(ctx, cid.get(N('FontDescriptor'))));
      const cidType = nameOf(cid.get(N('Subtype')));
      type = `Type0 (${cidType === 'CIDFontType2' ? 'TrueType' : cidType === 'CIDFontType0' ? 'CFF' : 'CID'})`;
      if (!name || name === 'Unnamed font') name = nameOf(look(ctx, cid.get(N('BaseFont')))) || name;
    }
  }
  const encObj = look(ctx, font.get(N('Encoding')));
  let encoding = 'Built-in';
  if (encObj instanceof PDFName) encoding = encObj.decodeText();
  else if (encObj instanceof PDFStream) encoding = 'Embedded CMap';
  else if (encObj instanceof PDFDict) {
    const base = nameOf(encObj.get(N('BaseEncoding')));
    encoding = `${base || 'Built-in'}${encObj.get(N('Differences')) ? ' with differences' : ''}`;
  }
  let file = '';
  if (descriptor) {
    if (descriptor.get(N('FontFile'))) file = 'Type 1';
    else if (descriptor.get(N('FontFile2'))) file = 'TrueType';
    else if (descriptor.get(N('FontFile3'))) {
      const ff = look(ctx, descriptor.get(N('FontFile3')));
      const st = ff instanceof PDFStream ? nameOf(ff.dict.get(N('Subtype'))) : '';
      file = st === 'OpenType' ? 'OpenType' : 'CFF';
    }
  }
  const isEmbedded = subtype === 'Type3' || !!file;
  const plain = name.replace(/^[A-Z]{6}\+/, '');
  return {
    name, type, encoding, subset: /^[A-Z]{6}\+/.test(name), unicode: !!font.get(N('ToUnicode')),
    embedded: subtype === 'Type3' ? 'Yes (drawn in the PDF)' : file ? `Yes (${file})` : 'No',
    isEmbedded, standard: STANDARD_14.has(plain),
  };
}

export async function fontReport(doc: PDFDocument, progress: Progress = () => {}): Promise<Report> {
  const ctx = doc.context;
  const pages = doc.getPages();
  const fonts = new Map<PDFObject, FontInfo>();
  const byPage: string[][] = [];
  for (let i = 0; i < pages.length; i++) {
    const onPage = new Set<PDFObject>();
    walkResources(ctx, pages[i].node.Resources(), (res) => {
      for (const [, obj] of resourceEntries(ctx, res, 'Font')) {
        const d = dictOf(obj);
        if (!d || onPage.has(d)) continue;
        onPage.add(d);
        let info = fonts.get(d);
        if (!info) { info = { ...fontInfo(ctx, d), pages: [] }; fonts.set(d, info); }
        info.pages.push(i + 1);
      }
    });
    for (const d of onPage) {
      const f = fonts.get(d)!;
      byPage.push([String(i + 1), f.name, f.type, f.embedded, f.subset ? 'Yes' : 'No']);
    }
    if (i % 50 === 49) { progress((i + 1) / pages.length); await tick(); }
  }
  const list = [...fonts.values()].sort((a, b) => Number(a.isEmbedded) - Number(b.isEmbedded) || a.name.localeCompare(b.name));
  const missing = list.filter((f) => !f.isEmbedded);
  const notes: Report['notes'] = [];
  if (!list.length) notes.push({ tone: 'info', title: 'No fonts found', text: 'This PDF has no text, or its text was turned into shapes or images. A scan has no fonts.' });
  else if (!missing.length) notes.push({ tone: 'success', title: `All ${list.length === 1 ? 'fonts are' : `${list.length} fonts are`} embedded`, text: 'The text will look the same on every device and printer.' });
  else {
    const std = missing.filter((f) => f.standard);
    notes.push({
      tone: 'warning', title: `${missing.length} ${missing.length === 1 ? 'font is' : 'fonts are'} not embedded`,
      text: `${missing.map((f) => f.name).join(', ')}. Other devices will swap in a similar font, so text can look or wrap differently.${std.length ? ` ${std.length === missing.length ? 'They are' : `${std.length} of them are`} standard PDF fonts, which most readers have, but print shops often ask for every font to be embedded.` : ''}`,
    });
  }
  const noMap = list.filter((f) => !f.unicode && f.type.startsWith('Type0'));
  if (noMap.length) notes.push({ tone: 'info', title: `${noMap.length} ${noMap.length === 1 ? 'font has' : 'fonts have'} no Unicode map`, text: 'Text in these fonts may not copy or search correctly.' });
  return {
    pages: pages.length,
    stats: [['Fonts', num(list.length, 0)], ['Embedded', num(list.length - missing.length, 0)], ['Not embedded', num(missing.length, 0)], ['Subsets', num(list.filter((f) => f.subset).length, 0)]],
    notes,
    tables: [
      { id: 'fonts', label: 'All fonts', columns: ['Font', 'Type', 'Encoding', 'Embedded', 'Subset', 'Unicode map', 'Pages'], rows: list.map((f) => [f.name, f.type, f.encoding, f.embedded, f.subset ? 'Yes' : 'No', f.unicode ? 'Yes' : 'No', pageRanges(f.pages)]) },
      { id: 'pages', label: 'By page', columns: ['Page', 'Font', 'Type', 'Embedded', 'Subset'], rows: byPage, numeric: [0] },
    ],
  };
}

// ---------- what takes the space ----------

type Kind = 'Images' | 'Fonts' | 'Page content' | 'Metadata' | 'Attachments' | 'Other';
const KINDS: Kind[] = ['Images', 'Fonts', 'Page content', 'Metadata', 'Attachments', 'Other'];

const filterOf = (d: PDFDict, ctx: Ctx) => {
  const f = look(ctx, d.get(N('Filter')));
  if (f instanceof PDFName) return f.decodeText();
  if (f instanceof PDFArray) return f.asArray().map((x) => nameOf(look(ctx, x))).join(', ');
  return '';
};
const FILTER_LABEL: Record<string, string> = { DCTDecode: 'JPEG', JPXDecode: 'JPEG 2000', FlateDecode: 'Flate', JBIG2Decode: 'JBIG2', CCITTFaxDecode: 'CCITT fax', LZWDecode: 'LZW', RunLengthDecode: 'Run length' };

export async function sizeReport(doc: PDFDocument, fileSize: number, progress: Progress = () => {}): Promise<Report & { shares: Record<Kind, number> }> {
  const ctx = doc.context;
  const kind = new Map<PDFRef, Kind>();
  const page = new Map<PDFRef, number>();
  const detail = new Map<PDFRef, string>();
  const mark = (o: PDFObject | undefined, k: Kind, p?: number, d?: string) => {
    if (!(o instanceof PDFRef)) return;
    if (!kind.has(o) || kind.get(o) === 'Other') kind.set(o, k);
    if (p && !page.has(o)) page.set(o, p);
    if (d && !detail.has(o)) detail.set(o, d);
  };
  const markFont = (ref: PDFObject | undefined, p: number) => {
    const font = dictOf(look(ctx, ref));
    if (!font) return;
    const name = nameOf(look(ctx, font.get(N('BaseFont')))) || nameOf(font.get(N('Subtype')));
    mark(ref, 'Fonts', p, name);
    const parts: PDFObject[] = [];
    const desc = look(ctx, font.get(N('DescendantFonts')));
    if (desc instanceof PDFArray) for (const d of desc.asArray()) { parts.push(d); const dd = dictOf(look(ctx, d)); if (dd) parts.push(...['FontDescriptor', 'W', 'CIDToGIDMap', 'CIDSystemInfo'].map((k) => dd.get(N(k))).filter((x): x is PDFObject => !!x)); }
    parts.push(...['FontDescriptor', 'ToUnicode', 'Encoding', 'Widths', 'CharProcs', 'Resources'].map((k) => font.get(N(k))).filter((x): x is PDFObject => !!x));
    for (const part of parts) {
      mark(part, 'Fonts', p, name);
      const d = dictOf(look(ctx, part));
      if (!d) continue;
      for (const k of ['FontFile', 'FontFile2', 'FontFile3', 'CIDSet']) mark(d.get(N(k)), 'Fonts', p, `${name} (font file)`);
      for (const k of ['FontDescriptor']) { const fd = d.get(N(k)); mark(fd, 'Fonts', p, name); const fdd = dictOf(look(ctx, fd)); if (fdd) for (const kk of ['FontFile', 'FontFile2', 'FontFile3']) mark(fdd.get(N(kk)), 'Fonts', p, `${name} (font file)`); }
      if (part === font.get(N('CharProcs'))) for (const [, v] of d.entries()) mark(v, 'Fonts', p, `${name} (glyph)`);
    }
  };
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const p = i + 1;
    const node = pages[i].node;
    const contents = node.get(N('Contents'));
    if (contents instanceof PDFRef) mark(contents, 'Page content', p, 'Page content stream');
    const arr = look(ctx, contents);
    if (arr instanceof PDFArray) for (const c of arr.asArray()) mark(c, 'Page content', p, 'Page content stream');
    mark(node.get(N('Thumb')), 'Images', p, 'Page thumbnail');
    walkResources(ctx, node.Resources(), (res) => {
      const xobj = dictOf(look(ctx, res?.get(N('XObject'))));
      for (const [, v] of xobj?.entries() ?? []) {
        const s = look(ctx, v);
        if (!(s instanceof PDFStream)) continue;
        const sub = nameOf(s.dict.get(N('Subtype')));
        if (sub === 'Image') {
          const w = numOf(look(ctx, s.dict.get(N('Width')))), h = numOf(look(ctx, s.dict.get(N('Height'))));
          const f = filterOf(s.dict, ctx);
          mark(v, 'Images', p, `${w ?? '?'} × ${h ?? '?'} px${f ? `, ${FILTER_LABEL[f] ?? f}` : ''}`);
          mark(s.dict.get(N('SMask')), 'Images', p, 'Transparency mask');
          mark(s.dict.get(N('Mask')), 'Images', p, 'Image mask');
        } else mark(v, 'Page content', p, 'Form (reused drawing)');
      }
      const fonts = dictOf(look(ctx, res?.get(N('Font'))));
      for (const [, v] of fonts?.entries() ?? []) markFont(v, p);
    });
    for (const a of node.Annots()?.asArray() ?? []) {
      mark(a, 'Other', p, 'Annotation or form field');
      const ad = dictOf(look(ctx, a));
      const ap = dictOf(look(ctx, ad?.get(N('AP'))));
      for (const [, v] of ap?.entries() ?? []) {
        if (v instanceof PDFRef) mark(v, 'Other', p, 'Annotation appearance');
        const sub = dictOf(look(ctx, v));
        if (sub && !(look(ctx, v) instanceof PDFStream)) for (const [, vv] of sub.entries()) mark(vv, 'Other', p, 'Annotation appearance');
      }
    }
    if (i % 50 === 49) { progress(((i + 1) / pages.length) * 0.5); await tick(); }
  }
  // Page dictionaries and the page tree describe the pages, so they count as page content, not "Other".
  pages.forEach((pg, i) => mark(pg.ref, 'Page content', i + 1, 'Page dictionary'));
  mark(doc.catalog.get(N('Pages')), 'Page content', undefined, 'Page tree');
  mark(doc.catalog.get(N('Metadata')), 'Metadata', undefined, 'XMP metadata');
  mark(ctx.trailerInfo.Info, 'Metadata', undefined, 'Document information');

  // Every object, measured; anything not reached from a page is classified by what it is.
  const totals: Record<Kind, number> = { Images: 0, Fonts: 0, 'Page content': 0, Metadata: 0, Attachments: 0, Other: 0 };
  const counts: Record<Kind, number> = { Images: 0, Fonts: 0, 'Page content': 0, Metadata: 0, Attachments: 0, Other: 0 };
  const all: { ref: PDFRef; size: number; kind: Kind }[] = [];
  const objects = ctx.enumerateIndirectObjects();
  objects.forEach(([ref, obj], n) => {
    let k = kind.get(ref);
    if (!k) {
      const d = dictOf(obj);
      const type = nameOf(d?.get(N('Type'))), sub = nameOf(d?.get(N('Subtype')));
      if (sub === 'Image') k = 'Images';
      else if (type === 'Font' || type === 'FontDescriptor' || (obj instanceof PDFStream && (d?.get(N('Length1')) || ['Type1C', 'CIDFontType0C', 'OpenType'].includes(sub)))) k = 'Fonts';
      else if (type === 'Metadata') k = 'Metadata';
      else if (type === 'EmbeddedFile' || type === 'Filespec') k = 'Attachments';
      else if (sub === 'Form' || type === 'Pages' || type === 'Page') k = 'Page content';
      else k = 'Other';
      if (type === 'EmbeddedFile') detail.set(ref, 'Attached file');
    }
    let size = 0;
    try { size = obj.sizeInBytes(); } catch { size = 0; }
    totals[k] += size; counts[k]++;
    all.push({ ref, size, kind: k });
    if (n % 2000 === 1999) progress(0.5 + (n / objects.length) * 0.5);
  });
  const measured = KINDS.reduce((s, k) => s + totals[k], 0) || 1;
  const pct = (k: Kind) => (totals[k] / measured) * 100;
  const fmtB = (b: number) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${num(b / 1024, 1)} KB` : `${num(b / 1024 / 1024, 1)} MB`);
  const largest = all.sort((a, b) => b.size - a.size).slice(0, 20);
  const notes: Report['notes'] = [];
  const top = [...KINDS].sort((a, b) => totals[b] - totals[a])[0];
  const share = Math.round(pct(top));
  const advice: Record<Kind, string> = {
    Images: 'Try the PDF Compressor, which makes images smaller.',
    Fonts: 'Fully embedded fonts are large. Saving the PDF again with font subsetting, from the app that made it, keeps only the letters used.',
    'Page content': 'Pages with detailed vector drawings take space. The PDF Compressor packs page content tighter.',
    Metadata: 'The Document Metadata Remover can strip it.',
    Attachments: 'Save the attached files with the PDF Attachment Extractor and share them separately.',
    Other: 'This is usually annotations, form fields, bookmarks or tags. The PDF Flattening Tool can merge notes and fields into the page.',
  };
  // A small file has little to gain, whatever its largest part is.
  const small = fileSize > 0 && fileSize < 200 * 1024;
  const title = `${top === 'Other' ? 'Other objects' : top} ${top === 'Page content' || top === 'Metadata' ? 'uses' : 'use'} ${share}% of the space`;
  notes.push(small
    ? { tone: 'success', title, text: `At ${fmtB(fileSize)} this file is already small, so there is little to gain by making it smaller.` }
    : { tone: share >= 50 ? 'warning' : 'info', title, text: advice[top] });
  if (doc.isEncrypted) notes.push({ tone: 'info', title: 'This PDF is encrypted', text: 'Sizes are measured as stored, which is how they count towards the file size.' });
  notes.push({ tone: 'info', title: 'How this is measured', text: 'Each object is measured as stored in the file. Small objects packed in compressed object streams are counted before compression, so the parts can add up to more than the file size.' });
  const pageOf = (r: PDFRef) => (page.has(r) ? String(page.get(r)) : '–');
  return {
    pages: pages.length,
    shares: Object.fromEntries(KINDS.map((k) => [k, pct(k)])) as Record<Kind, number>,
    stats: [['File size', fmtB(fileSize)], ['Images', `${num(pct('Images'), 0)}%`], ['Fonts', `${num(pct('Fonts'), 0)}%`], ['Page content', `${num(pct('Page content'), 0)}%`]],
    notes,
    tables: [
      { id: 'kinds', label: 'By kind', columns: ['Kind', 'Objects', 'Size', 'Share'], numeric: [1, 2, 3], rows: KINDS.filter((k) => counts[k] || k !== 'Attachments').map((k) => [k, num(counts[k], 0), fmtB(totals[k]), `${num(pct(k), 1)}%`]) },
      { id: 'largest', label: '20 largest objects', columns: ['Object', 'Kind', 'Page', 'Size', 'Share', 'Details'], numeric: [3, 4], rows: largest.map((o) => [`${o.ref.objectNumber} ${o.ref.generationNumber}`, o.kind, pageOf(o.ref), fmtB(o.size), `${num((o.size / measured) * 100, 1)}%`, detail.get(o.ref) ?? '']) },
    ],
  };
}

// ---------- colour spaces ----------

type Family = 'rgb' | 'cmyk' | 'gray' | 'lab' | 'spot' | 'pattern' | 'unknown';
export interface SpaceInfo { name: string; channels: number | null; families: Set<Family>; spots: string[] }

const PROCESS = new Set(['Cyan', 'Magenta', 'Yellow', 'Black']);

/** Describes a colour space object: its name, channel count, families (RGB, CMYK…) and spot colour names. */
export function describeSpace(ctx: Ctx, cs: PDFObject | undefined, named?: PDFDict, depth = 0): SpaceInfo {
  const o = look(ctx, cs);
  const info = (name: string, channels: number | null, fams: Family[], spots: string[] = []): SpaceInfo => ({ name, channels, families: new Set(fams), spots });
  if (depth > 4 || !o) return info('Unknown', null, ['unknown']);
  if (o instanceof PDFName) {
    const n = o.decodeText();
    if (n === 'DeviceRGB' || n === 'RGB') return info('DeviceRGB', 3, ['rgb']);
    if (n === 'DeviceCMYK' || n === 'CMYK') return info('DeviceCMYK', 4, ['cmyk']);
    if (n === 'DeviceGray' || n === 'G') return info('DeviceGray', 1, ['gray']);
    if (n === 'Pattern') return info('Pattern', null, ['pattern']);
    const res = named?.get(N(n));
    if (res) return describeSpace(ctx, res, undefined, depth + 1);
    return info(n, null, ['unknown']);
  }
  if (o instanceof PDFArray && o.size()) {
    const kind = nameOf(look(ctx, o.get(0)));
    if (kind === 'ICCBased') {
      const s = look(ctx, o.get(1));
      const n = s instanceof PDFStream ? numOf(look(ctx, s.dict.get(N('N')))) ?? null : null;
      return info(`ICCBased (${n ?? '?'} ${n === 1 ? 'channel' : 'channels'})`, n, [n === 4 ? 'cmyk' : n === 1 ? 'gray' : n === 3 ? 'rgb' : 'unknown']);
    }
    if (kind === 'Indexed' || kind === 'I') {
      const base = describeSpace(ctx, o.get(1), named, depth + 1);
      const hival = numOf(look(ctx, o.get(2)));
      return { ...base, name: `Indexed (${base.name}${hival !== undefined ? `, ${hival + 1} colours` : ''})`, channels: 1 };
    }
    if (kind === 'Separation') {
      const spot = nameOf(look(ctx, o.get(1)));
      if (spot === 'All') return info('Separation (All, registration)', 1, ['cmyk']);
      if (spot === 'None') return info('Separation (None)', 1, []);
      if (PROCESS.has(spot)) return info(`Separation (${spot})`, 1, ['cmyk']);
      return info(`Separation (${spot})`, 1, ['spot'], [spot]);
    }
    if (kind === 'DeviceN') {
      const names = look(ctx, o.get(1));
      const list = names instanceof PDFArray ? names.asArray().map((x) => nameOf(look(ctx, x))) : [];
      const spots = list.filter((x) => !PROCESS.has(x) && x !== 'None');
      return info(`DeviceN (${list.join(', ')})`, list.length, [...(list.some((x) => PROCESS.has(x)) ? ['cmyk' as Family] : []), ...(spots.length ? ['spot' as Family] : [])], spots);
    }
    if (kind === 'CalRGB') return info('CalRGB', 3, ['rgb']);
    if (kind === 'CalGray') return info('CalGray', 1, ['gray']);
    if (kind === 'Lab') return info('Lab', 3, ['lab']);
    if (kind === 'Pattern') {
      const base = o.size() > 1 ? describeSpace(ctx, o.get(1), named, depth + 1) : null;
      return info(base ? `Pattern (${base.name})` : 'Pattern', null, base ? [...base.families] : ['pattern'], base?.spots ?? []);
    }
    return describeSpace(ctx, o.get(0), named, depth + 1);
  }
  return info('Unknown', null, ['unknown']);
}

function contentBytes(ctx: Ctx, obj: PDFObject | undefined): Uint8Array[] {
  const o = look(ctx, obj);
  const list = o instanceof PDFArray ? o.asArray().map((x) => look(ctx, x)) : [o];
  const out: Uint8Array[] = [];
  for (const s of list) {
    if (!(s instanceof PDFRawStream)) continue;
    try { out.push(decodePDFRawStream(s).decode()); } catch { /* an unsupported filter: skip this stream */ }
  }
  return out;
}

export async function colorReport(doc: PDFDocument, progress: Progress = () => {}): Promise<Report & { model: string }> {
  const ctx = doc.context;
  const pages = doc.getPages();
  const rows: string[][] = [];
  const families = new Set<Family>();
  const spots = new Set<string>();
  let images = 0;
  const seenImages = new Map<PDFObject, string>();
  for (let i = 0; i < pages.length; i++) {
    const p = String(i + 1);
    const node = pages[i].node;
    const vector = { rgb: 0, cmyk: 0, gray: 0, named: new Map<string, SpaceInfo>() };
    const scan = (streams: Uint8Array[], res: PDFDict | undefined) => {
      const named = dictOf(look(ctx, res?.get(N('ColorSpace'))));
      for (const bytes of streams) {
        const ops = colorOps(bytes);
        vector.rgb += ops.rgb; vector.cmyk += ops.cmyk; vector.gray += ops.gray;
        for (const n of ops.spaces) vector.named.set(n, describeSpace(ctx, N(n), named));
        for (const n of ops.inline) {
          const sp = describeSpace(ctx, N(n), named);
          rows.push([p, 'Inline image', sp.name, sp.channels === null ? '–' : String(sp.channels), '–', '–', '–']);
          sp.families.forEach((f) => families.add(f)); sp.spots.forEach((s) => spots.add(s));
        }
        for (const sh of ops.shadings) {
          const shading = dictOf(look(ctx, dictOf(look(ctx, res?.get(N('Shading'))))?.get(N(sh))));
          if (shading) vector.named.set(`shading ${sh}`, describeSpace(ctx, shading.get(N('ColorSpace')), named));
        }
      }
    };
    scan(contentBytes(ctx, node.get(N('Contents'))), node.Resources());
    walkResources(ctx, node.Resources(), (res, form) => {
      if (form) scan(form instanceof PDFRawStream ? contentBytes(ctx, form) : [], res);
      const named = dictOf(look(ctx, res?.get(N('ColorSpace'))));
      const xobj = dictOf(look(ctx, res?.get(N('XObject'))));
      for (const [key, v] of xobj?.entries() ?? []) {
        const s = look(ctx, v);
        if (!(s instanceof PDFStream) || nameOf(s.dict.get(N('Subtype'))) !== 'Image') continue;
        const d = s.dict;
        const w = numOf(look(ctx, d.get(N('Width')))), h = numOf(look(ctx, d.get(N('Height'))));
        const bpc = numOf(look(ctx, d.get(N('BitsPerComponent'))));
        const filter = filterOf(d, ctx);
        const mask = look(ctx, d.get(N('ImageMask')));
        let sp: SpaceInfo;
        if (mask instanceof PDFBool && mask.asBoolean()) sp = { name: 'Stencil mask (no colour)', channels: 1, families: new Set(), spots: [] };
        else if (!d.get(N('ColorSpace')) && filter.includes('JPXDecode')) sp = { name: 'Inside the JPEG 2000 image', channels: null, families: new Set(['unknown']), spots: [] };
        else sp = describeSpace(ctx, d.get(N('ColorSpace')), named);
        const id = `${key.decodeText()}`;
        if (seenImages.has(s) && seenImages.get(s) === p) continue;
        seenImages.set(s, p);
        images++;
        sp.families.forEach((f) => families.add(f)); sp.spots.forEach((x) => spots.add(x));
        rows.push([p, `Image ${id}`, sp.name, sp.channels === null ? '–' : String(sp.channels), bpc ? `${bpc}-bit` : '1-bit', `${w ?? '?'} × ${h ?? '?'}`, filter ? FILTER_LABEL[filter] ?? filter : 'None']);
      }
    });
    const parts: string[] = [];
    if (vector.rgb) { parts.push(`DeviceRGB (${vector.rgb}×)`); families.add('rgb'); }
    if (vector.cmyk) { parts.push(`DeviceCMYK (${vector.cmyk}×)`); families.add('cmyk'); }
    if (vector.gray) { parts.push(`DeviceGray (${vector.gray}×)`); families.add('gray'); }
    for (const [, sp] of vector.named) { parts.push(sp.name); sp.families.forEach((f) => families.add(f)); sp.spots.forEach((s) => spots.add(s)); }
    if (parts.length) rows.push([p, 'Text and vector art', [...new Set(parts)].join('; '), '–', '–', '–', '–']);
    if (i % 25 === 24) { progress((i + 1) / pages.length); await tick(); }
  }
  const hasRgb = families.has('rgb') || families.has('lab'), hasCmyk = families.has('cmyk');
  const model = hasRgb && hasCmyk ? 'Mixed' : hasCmyk ? 'CMYK' : hasRgb ? 'RGB' : families.has('gray') ? 'Grey only' : rows.length ? 'Unknown' : 'No colour';
  const notes: Report['notes'] = [];
  if (model === 'Mixed') notes.push({ tone: 'warning', title: 'This PDF mixes RGB and CMYK', text: 'Print shops usually want one colour model. RGB parts will be converted when printed, and colours may shift.' });
  else if (model === 'CMYK') notes.push({ tone: 'success', title: 'This PDF uses CMYK', text: 'It is set up for printing presses.' });
  else if (model === 'RGB') notes.push({ tone: 'info', title: 'This PDF uses RGB', text: 'Good for screens and office printers. A print shop may ask for CMYK.' });
  else if (model === 'Grey only') notes.push({ tone: 'success', title: 'This PDF uses only grey', text: 'It prints in black and white without changes.' });
  else notes.push({ tone: 'info', title: 'No colours were found', text: 'The pages may be empty, or their colours are set in a way this check does not read.' });
  if (spots.size) notes.push({ tone: 'info', title: `${spots.size} spot ${spots.size === 1 ? 'colour' : 'colours'}`, text: `${[...spots].join(', ')}. Each prints as its own ink.` });
  return {
    pages: pages.length,
    model,
    stats: [['Colour model', model], ['Images', num(images, 0)], ['Spot colours', num(spots.size, 0)], ['Pages', num(pages.length, 0)]],
    notes,
    tables: [{ id: 'colours', label: 'Images and colours', columns: ['Page', 'Item', 'Colour space', 'Channels', 'Bit depth', 'Size (px)', 'Compression'], rows, numeric: [0] }],
  };
}

// ---------- tables to PDF (Excel to PDF) ----------

export interface TableSheet { name: string; rows: string[][] }
export interface TableOptions { sheet: string; landscape: boolean; fit: boolean; header: boolean; gridlines: boolean; fontSize: number; names: boolean; marginMm: number }

/** Characters the standard fonts cannot draw become close plain ones (é stays é; emoji become ?). */
export function winAnsi(font: PDFFont, text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    if (ch === '\t') { out += ' '; continue; }
    try { font.encodeText(ch); out += ch; } catch { out += ch.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?') || '?'; }
  }
  return out;
}

const NUMERIC = /^[-+−]?[$€£¥₹]?\d[\d,]*(\.\d+)?%?$/;
const colName = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

export async function tablesToPdf(sheets: TableSheet[], o: TableOptions, progress: Progress = () => {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [a, b] = SHEETS[o.sheet] ?? SHEETS.a4;
  const [PW, PH] = o.landscape ? [b, a] : [a, b];
  const M = o.marginMm * PT_PER_MM;
  const avail = PW - 2 * M;
  const INK = rgb(0.12, 0.12, 0.14), MUTED = rgb(0.4, 0.4, 0.44), GRID = rgb(0.78, 0.78, 0.8), HEAD = rgb(0.93, 0.93, 0.95);
  const totalRows = sheets.reduce((s, sh) => s + sh.rows.length, 0) || 1;
  let done = 0;
  const footers: { page: PDFPage; label: string }[] = [];
  for (const sh of sheets) {
    const cols = Math.max(0, ...sh.rows.map((r) => r.length));
    if (!cols || !sh.rows.length) continue;
    const rows = sh.rows.map((r) => Array.from({ length: cols }, (_, c) => winAnsi(font, r[c] ?? '')));
    const head = o.header && rows.length > 1 ? rows[0] : null;
    const body = head ? rows.slice(1) : rows;
    const pad = 3;
    // Natural widths at the chosen size (the first 3,000 rows are enough to size the columns).
    const natural = Array.from({ length: cols }, (_, c) => {
      let w = 0;
      for (let r = 0; r < Math.min(rows.length, 3000); r++) w = Math.max(w, (head && r === 0 ? bold : font).widthOfTextAtSize(rows[r][c], o.fontSize));
      return w + 2 * pad;
    });
    const plan = planColumns(natural, avail, o.fit, Math.max(avail * 0.45, 60), 0.55);
    const size = o.fontSize * plan.scale;
    const lh = size * 1.3;
    const wrap = (text: string, width: number, f: PDFFont): string[] => {
      const lines: string[] = [];
      for (const para of text.split(/\r?\n/)) {
        let cur = '';
        for (const word of para.split(/ +/)) {
          const cand = cur ? `${cur} ${word}` : word;
          if (f.widthOfTextAtSize(cand, size) <= width) { cur = cand; continue; }
          if (cur) lines.push(cur);
          // A word wider than the column is broken between letters.
          cur = '';
          for (const ch of word) { if (cur && f.widthOfTextAtSize(cur + ch, size) > width) { lines.push(cur); cur = ''; } cur += ch; }
        }
        lines.push(cur);
      }
      return lines.length > 12 ? [...lines.slice(0, 11), `${lines[11]}...`] : lines;
    };
    for (let g = 0; g < plan.groups.length; g++) {
      const group = plan.groups[g];
      const widths = group.map((c) => plan.widths[c]);
      const tableW = widths.reduce((s, w) => s + w, 0);
      const groupLabel = plan.groups.length > 1 ? ` (columns ${colName(group[0])}–${colName(group[group.length - 1])})` : '';
      let page!: PDFPage;
      let y = 0;
      const drawRow = (cells: string[], isHead: boolean) => {
        const f = isHead ? bold : font;
        const wrapped = group.map((c, k) => wrap(cells[c], widths[k] - 2 * pad, f));
        const h = Math.max(...wrapped.map((l) => l.length)) * lh + 2 * pad;
        if (y - h < M + 14) newPage();
        if (isHead) page.drawRectangle({ x: M, y: y - h, width: tableW, height: h, color: HEAD });
        let x = M;
        group.forEach((c, k) => {
          const right = !isHead && NUMERIC.test(cells[c].trim());
          wrapped[k].forEach((line, li) => {
            const tw = f.widthOfTextAtSize(line, size);
            page.drawText(line, { x: right ? x + widths[k] - pad - tw : x + pad, y: y - pad - li * lh - size * 0.9, size, font: f, color: INK });
          });
          if (o.gridlines) page.drawRectangle({ x, y: y - h, width: widths[k], height: h, borderColor: GRID, borderWidth: 0.5 });
          x += widths[k];
        });
        if (!o.gridlines && isHead) page.drawLine({ start: { x: M, y: y - h }, end: { x: M + tableW, y: y - h }, thickness: 0.8, color: MUTED });
        y -= h;
      };
      const newPage = () => {
        page = doc.addPage([PW, PH]);
        y = PH - M;
        footers.push({ page, label: `${sh.name}${groupLabel}` });
        if (o.names) {
          page.drawText(winAnsi(bold, `${sh.name}${groupLabel}`), { x: M, y: y - 11, size: 11, font: bold, color: INK });
          y -= 22;
        }
        if (head) drawRow(head, true);
      };
      newPage();
      for (let r = 0; r < body.length; r++) {
        drawRow(body[r], false);
        if (r % 200 === 199) { progress(Math.min(0.99, (done + r) / totalRows / plan.groups.length)); await tick(); }
      }
    }
    done += rows.length;
  }
  if (!doc.getPageCount()) throw new ToolError('invalid_input', 'The chosen sheets are empty.');
  const total = doc.getPageCount();
  footers.forEach(({ page, label }, i) => {
    const text = `${i + 1} / ${total}`;
    const tw = font.widthOfTextAtSize(text, 8);
    page.drawText(text, { x: PW - M - tw, y: M / 2, size: 8, font, color: MUTED });
    page.drawText(winAnsi(font, label), { x: M, y: M / 2, size: 8, font, color: MUTED });
  });
  doc.setProducer('Locraft');
  return doc.save();
}
