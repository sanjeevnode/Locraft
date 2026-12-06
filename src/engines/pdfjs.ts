// Rendering and text extraction with pdf.js (Apache-2.0). Its worker and assets are served from Locraft itself.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ToolError } from './errors';
import { encodeCanvas, makeCanvas, type OutputType } from './image';
import { baseName } from '@/lib/format';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const VENDOR = '/vendor/pdfjs/';

export async function open(file: File, password?: string) {
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await pdfjs.getDocument({
      data,
      password,
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      cMapUrl: `${VENDOR}cmaps/`,
      wasmUrl: `${VENDOR}wasm/`,
      iccUrl: `${VENDOR}iccs/`,
      enableScripting: false,
    } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'PasswordException') throw new ToolError('password_protected', `“${file.name}” is password-protected. Remove the password first, then try again.`);
    throw new ToolError('damaged_file', `“${file.name}” could not be read as a PDF. It may be damaged.`);
  }
}

export async function renderPdf(file: File, type: OutputType, scale: number, onProgress: (f: number) => void) {
  const doc = await open(file);
  const outputs: { blob: Blob; name: string }[] = [];
  const digits = String(doc.numPages).length;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale });
      const { canvas, ctx } = makeCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const ext = type === 'image/png' ? 'png' : 'jpg';
      outputs.push({ blob: await encodeCanvas(canvas, type, type === 'image/jpeg' ? 0.9 : undefined), name: `${baseName(file.name)}-page-${String(n).padStart(digits, '0')}.${ext}` });
      page.cleanup();
      onProgress(n / doc.numPages);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  return outputs;
}

export async function pdfToText(file: File, onProgress: (f: number) => void): Promise<string> {
  const doc = await open(file);
  const pages: string[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        text += item.str + (item.hasEOL ? '\n' : '');
      }
      pages.push(text.replace(/[ \t]+\n/g, '\n').trim());
      onProgress(n / doc.numPages);
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  const all = pages.join('\n\n');
  if (!all.trim()) throw new ToolError('unsupported_format', 'This PDF has no selectable text. It may be a scan: use PDF OCR to make it searchable first.');
  return all;
}

// ---------- Milestone 3: rendering-based PDF tools ----------

type Doc = Awaited<ReturnType<typeof open>>;
type Page = Awaited<ReturnType<Doc['getPage']>>;
type Progress = (f: number) => void;

async function withDoc<T>(file: File, fn: (doc: Doc) => Promise<T>, password?: string): Promise<T> {
  const doc = await open(file, password);
  try { return await fn(doc); } finally { await doc.loadingTask.destroy(); }
}

/** Renders one page onto a white canvas. */
export async function renderPage(page: Page, scale: number) {
  const viewport = page.getViewport({ scale });
  const { canvas, ctx } = makeCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return { canvas, ctx, viewport };
}

/** Normalised rectangles (0–1, origin top-left of the page as displayed). */
export interface NRect { x: number; y: number; w: number; h: number }

/**
 * Turns pages into images. Used for grayscale, damaged files and redaction: what is not drawn
 * can never be copied back out. `only` limits it to some pages; others are copied unchanged.
 */
export async function rasterizePdf(file: File, o: { scale: number; gray: boolean; quality: number; boxes?: Map<number, NRect[]>; only?: Set<number> }, progress: Progress): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const original = o.only ? await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }) : null;
  const out = await PDFDocument.create();
  return withDoc(file, async (doc) => {
    for (let n = 1; n <= doc.numPages; n++) {
      if (original && !o.only!.has(n - 1)) {
        const [copy] = await out.copyPages(original, [n - 1]);
        out.addPage(copy);
        progress(n / doc.numPages);
        continue;
      }
      const page = await doc.getPage(n);
      const { canvas, ctx, viewport } = await renderPage(page, o.scale);
      for (const r of o.boxes?.get(n - 1) ?? []) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
      }
      if (o.gray) {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = data.data;
        for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = y; }
        ctx.putImageData(data, 0, 0);
      }
      const jpg = await encodeCanvas(canvas, 'image/jpeg', o.quality);
      const img = await out.embedJpg(await jpg.arrayBuffer());
      const w = viewport.width / o.scale, h = viewport.height / o.scale;
      out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
      page.cleanup();
      progress(n / doc.numPages);
    }
    out.setProducer('Locraft');
    return new Blob([(await out.save()) as BlobPart], { type: 'application/pdf' });
  });
}

/** Finds the printed area of each page (everything that is not white), in PDF points. */
export async function contentBoxes(file: File, pages: Set<number>, paddingPt: number, progress: Progress) {
  return withDoc(file, async (doc) => {
    const boxes: ({ x: number; y: number; width: number; height: number } | null)[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      if (!pages.has(n - 1)) { boxes.push(null); continue; }
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2, 900 / Math.max(base.width, base.height));
      const { canvas, ctx, viewport } = await renderPage(page, scale);
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const i = (y * canvas.width + x) * 4;
          if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
      }
      if (x1 < 0) { boxes.push(null); continue; }
      const pad = paddingPt * scale;
      const a = viewport.convertToPdfPoint(Math.max(0, x0 - pad), Math.max(0, y0 - pad));
      const b = viewport.convertToPdfPoint(Math.min(canvas.width, x1 + 1 + pad), Math.min(canvas.height, y1 + 1 + pad));
      boxes.push({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]) });
      page.cleanup();
      progress(n / doc.numPages);
    }
    return boxes;
  });
}

/** Every distinct image drawn on the pages, saved as PNG or JPG. */
export async function extractImages(file: File, o: { format: 'png' | 'jpg'; minSize: number }, progress: Progress) {
  const outputs: { blob: Blob; name: string }[] = [];
  await withDoc(file, async (doc) => {
    const seen = new Set<string>();
    const pad = String(doc.numPages).length;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const ops = await page.getOperatorList();
      let k = 0;
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        if (fn !== pdfjs.OPS.paintImageXObject && fn !== pdfjs.OPS.paintInlineImageXObject) continue;
        const arg = ops.argsArray[i][0];
        let img: { width: number; height: number; bitmap?: ImageBitmap; data?: Uint8ClampedArray; kind?: number } | null = null;
        if (typeof arg === 'string') {
          if (seen.has(arg)) continue;
          seen.add(arg);
          const store = arg.startsWith('g_') ? page.commonObjs : page.objs;
          img = await new Promise((resolve) => { try { store.get(arg, resolve); } catch { resolve(null); } });
        } else img = arg;
        if (!img || img.width < o.minSize || img.height < o.minSize) continue;
        const { canvas, ctx } = makeCanvas(img.width, img.height);
        if (o.format === 'jpg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, img.width, img.height); }
        if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
        else if (img.data) {
          const rgba = new Uint8ClampedArray(img.width * img.height * 4);
          const src = img.data;
          if (img.kind === 3) rgba.set(src.subarray(0, rgba.length));
          else if (img.kind === 2) { for (let p = 0, q = 0; q < rgba.length; p += 3, q += 4) { rgba[q] = src[p]; rgba[q + 1] = src[p + 1]; rgba[q + 2] = src[p + 2]; rgba[q + 3] = 255; } }
          else { // 1 bit per pixel, packed rows
            const rowBytes = Math.ceil(img.width / 8);
            for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
              const bit = (src[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
              const q = (y * img.width + x) * 4; const v = bit ? 255 : 0;
              rgba[q] = rgba[q + 1] = rgba[q + 2] = v; rgba[q + 3] = 255;
            }
          }
          const tmp = makeCanvas(img.width, img.height);
          tmp.ctx.putImageData(new ImageData(rgba, img.width, img.height), 0, 0);
          ctx.drawImage(tmp.canvas, 0, 0);
        } else continue;
        k++;
        const type = o.format === 'jpg' ? 'image/jpeg' : 'image/png';
        outputs.push({ blob: await encodeCanvas(canvas, type, 0.92), name: `${baseName(file.name)}-page-${String(n).padStart(pad, '0')}-image-${k}.${o.format}` });
      }
      page.cleanup();
      progress(n / doc.numPages);
    }
  });
  if (!outputs.length) throw new ToolError('invalid_input', 'No images were found in this PDF (pictures smaller than the minimum size are skipped).');
  return outputs;
}

/** Files attached to the PDF, both document attachments and attachment notes on pages. */
export async function extractAttachments(file: File) {
  const outputs: { blob: Blob; name: string }[] = [];
  const used = new Set<string>();
  const add = (name: string, content: Uint8Array) => {
    let n = (name || 'attachment').split(/[\\/]/).pop()!;
    for (let i = 2; used.has(n); i++) n = n.replace(/(\.[^.]*)?$/, ` (${i})$1`);
    used.add(n);
    outputs.push({ blob: new Blob([content as BlobPart]), name: n });
  };
  await withDoc(file, async (doc) => {
    // pdf.js 6 lists attachments in a Map and loads each one's bytes on request.
    const all = (await doc.getAttachments()) as Map<string, { filename: string; content?: Uint8Array | null }> | Record<string, { filename: string; content?: Uint8Array | null }> | null;
    const entries = all instanceof Map ? [...all.entries()] : Object.entries(all ?? {});
    for (const [id, a] of entries) {
      const content = a.content ?? await (doc as unknown as { getAttachmentContent(id: string): Promise<Uint8Array | null> }).getAttachmentContent(id);
      if (content) add(a.filename, content);
    }
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      for (const an of (await page.getAnnotations()) as { annotationType: number; file?: { filename: string; content: Uint8Array } }[]) {
        if (an.annotationType === 17 && an.file?.content) add(an.file.filename, an.file.content);
      }
    }
  });
  if (!outputs.length) throw new ToolError('invalid_input', 'This PDF has no attached files.');
  return outputs;
}

/** The current bookmarks as title, page and nesting level. */
export async function readOutline(file: File) {
  return withDoc(file, async (doc) => {
    const out: { title: string; page: number; level: number }[] = [];
    const walk = async (items: { title: string; dest: unknown; items: unknown[] }[] | null, level: number) => {
      for (const it of items ?? []) {
        let page = 1;
        try {
          const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
          if (Array.isArray(dest) && dest[0]) page = (typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0])) + 1;
        } catch { /* broken destination: keep page 1 */ }
        out.push({ title: it.title.trim() || 'Untitled', page, level });
        await walk(it.items as never, level + 1);
      }
    };
    await walk((await doc.getOutline()) as never, 0);
    return out;
  });
}

/** Text pieces with their position on the displayed page (normalised, origin top-left). */
export async function textItems(page: Page): Promise<{ str: string; rect: NRect }[]> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const out: { str: string; rect: NRect }[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue;
    const tx = pdfjs.Util.transform(viewport.transform, item.transform);
    const h = Math.hypot(tx[2], tx[3]) || 10;
    const w = item.width * viewport.scale;
    out.push({ str: item.str, rect: { x: tx[4] / viewport.width, y: (tx[5] - h * 0.85) / viewport.height, w: w / viewport.width, h: (h * 1.15) / viewport.height } });
  }
  return out;
}

/** Areas of each page where the text matches (whole items are narrowed to the matching characters). */
export async function findText(file: File, pattern: RegExp): Promise<Map<number, NRect[]>> {
  return withDoc(file, async (doc) => {
    const found = new Map<number, NRect[]>();
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      for (const it of await textItems(page)) {
        pattern.lastIndex = 0;
        for (const m of it.str.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`))) {
          const start = m.index ?? 0, len = m[0].length;
          if (!len) continue;
          const per = it.rect.w / it.str.length;
          const list = found.get(n - 1) ?? [];
          list.push({ x: it.rect.x + per * start, y: it.rect.y, w: per * len, h: it.rect.h });
          found.set(n - 1, list);
        }
      }
    }
    return found;
  });
}

/** Adds an invisible, searchable text layer over scanned pages, using OCR. The pages look the same. */
export async function ocrPdf(file: File, o: { skipText: boolean }, progress: Progress) {
  const { PDFDocument, StandardFonts, pushGraphicsState, popGraphicsState, beginText, endText, setFontAndSize, setTextRenderingMode, TextRenderingMode, setTextMatrix, showText, setCharacterSqueeze } = await import('pdf-lib');
  const { recognize } = await import('./ocr');
  const out = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
  const font = await out.embedFont(StandardFonts.Helvetica);
  let done = 0;
  await withDoc(file, async (doc) => {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (o.skipText && (await page.getTextContent()).items.some((it) => 'str' in it && it.str.trim())) { progress(n / doc.numPages); continue; }
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, 2400 / Math.max(base.width, base.height));
      const { canvas, viewport } = await renderPage(page, scale);
      const result = await recognize(canvas, (f) => progress((n - 1 + f) / doc.numPages));
      const target = out.getPage(n - 1);
      const fontKey = target.node.newFontDictionary(font.name, font.ref);
      const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
      for (const line of result.lines) for (const w of line.words) {
        const text = w.text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');
        if (!text.trim() || w.confidence < 30) continue;
        const [x0, y0] = viewport.convertToPdfPoint(w.bbox.x0, w.bbox.y1);
        const [x1, y1] = viewport.convertToPdfPoint(w.bbox.x1, w.bbox.y1);
        const [x2, y2] = viewport.convertToPdfPoint(w.bbox.x0, w.bbox.y0);
        const len = Math.hypot(x1 - x0, y1 - y0), height = Math.hypot(x2 - x0, y2 - y0);
        const size = Math.max(1, height * 0.9);
        const natural = font.widthOfTextAtSize(text, size);
        const cos = (x1 - x0) / (len || 1), sin = (y1 - y0) / (len || 1);
        ops.push(setFontAndSize(fontKey, size), setCharacterSqueeze(natural ? Math.max(10, Math.min(500, (len / natural) * 100)) : 100), setTextMatrix(cos, sin, -sin, cos, x0, y0), showText(font.encodeText(text)));
      }
      ops.push(endText(), popGraphicsState());
      target.pushOperators(...ops);
      done++;
      page.cleanup();
    }
  });
  if (!done) throw new ToolError('invalid_input', 'Every page already has selectable text, so there was nothing to read. Turn off "Skip pages that already have text" to read them anyway.');
  out.setProducer('Locraft');
  return new Blob([(await out.save()) as BlobPart], { type: 'application/pdf' });
}

/** Compares two PDFs page by page: changed words, and a picture of what moved or changed. */
export async function comparePdfs(a: File, b: File, progress: Progress) {
  const { diffWords } = await import('diff');
  const report: string[] = [`Comparison of “${a.name}” and “${b.name}”`, ''];
  const outputs: { blob: Blob; name: string }[] = [];
  const rows: [string, string][] = [];
  const da = await open(a), db = await open(b);
  try {
    const pages = Math.max(da.numPages, db.numPages);
    let changedPages = 0, added = 0, removed = 0;
    for (let n = 1; n <= pages; n++) {
      if (n > da.numPages || n > db.numPages) {
        changedPages++;
        report.push(`Page ${n}: only in ${n > da.numPages ? 'the second' : 'the first'} PDF.`, '');
        continue;
      }
      const [pa, pb] = [await da.getPage(n), await db.getPage(n)];
      const text = async (p: Page) => ((await p.getTextContent()).items as { str?: string; hasEOL?: boolean }[]).map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim();
      const parts = diffWords(await text(pa), await text(pb));
      const changes = parts.filter((p) => p.added || p.removed);
      // Visual difference at a modest resolution.
      const ra = await renderPage(pa, 1.25), rb = await renderPage(pb, 1.25);
      const w = ra.canvas.width, h = ra.canvas.height;
      const dataA = ra.ctx.getImageData(0, 0, w, h);
      const tmp = makeCanvas(w, h);
      tmp.ctx.drawImage(rb.canvas, 0, 0, w, h);
      const dataB = tmp.ctx.getImageData(0, 0, w, h).data;
      const d = dataA.data;
      let diffPx = 0;
      for (let i = 0; i < d.length; i += 4) {
        const delta = Math.abs(d[i] - dataB[i]) + Math.abs(d[i + 1] - dataB[i + 1]) + Math.abs(d[i + 2] - dataB[i + 2]);
        const grey = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * 0.3 + 178;
        if (delta > 60) { diffPx++; d[i] = 236; d[i + 1] = 72; d[i + 2] = 153; }
        else { d[i] = d[i + 1] = d[i + 2] = grey; }
      }
      const visual = diffPx / (w * h);
      if (changes.length || visual > 0.0005) {
        changedPages++;
        report.push(`Page ${n}:`);
        for (const c of changes) {
          const words = c.value.trim().split(/\s+/).filter(Boolean).length;
          if (c.added) added += words; else removed += words;
          report.push(`  ${c.added ? '+ added' : '- removed'}: ${c.value.trim().slice(0, 300)}`);
        }
        if (!changes.length) report.push('  The text is the same, but the page looks different (layout, images or drawings).');
        report.push('');
        if (visual > 0.0005) {
          ra.ctx.putImageData(dataA, 0, 0);
          outputs.push({ blob: await encodeCanvas(ra.canvas, 'image/png'), name: `differences-page-${n}.png` });
        }
      }
      pa.cleanup(); pb.cleanup();
      progress(n / pages);
    }
    if (!changedPages) report.push('No differences found.');
    rows.push(['Pages', `${da.numPages} and ${db.numPages}`], ['Pages with changes', String(changedPages)], ['Words added', String(added)], ['Words removed', String(removed)]);
    outputs.unshift({ blob: new Blob([report.join('\n')], { type: 'text/plain;charset=utf-8' }), name: 'comparison-report.txt' });
    return {
      outputs,
      info: { tone: changedPages ? 'warning' as const : 'success' as const, note: changedPages ? `${changedPages} page${changedPages === 1 ? '' : 's'} changed. Pink marks differences on the page pictures.` : 'These PDFs look the same.', rows },
    };
  } finally {
    await da.loadingTask.destroy();
    await db.loadingTask.destroy();
  }
}

/** Page count and text of a PDF, for the document counters. */
export async function pdfStats(file: File) {
  return withDoc(file, async (doc) => {
    let text = '';
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      text += ((await page.getTextContent()).items as { str?: string; hasEOL?: boolean }[]).map((i) => (i.str ?? '') + (i.hasEOL ? '\n' : ' ')).join('') + '\n\n';
      page.cleanup();
    }
    const meta = await doc.getMetadata().catch(() => null);
    return { pages: doc.numPages, text, info: (meta?.info ?? {}) as Record<string, unknown>, xmp: meta?.metadata ?? null };
  });
}
