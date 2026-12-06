// Lays out document blocks (headings, paragraphs, lists, tables, code) onto PDF pages with
// pdf-lib's built-in fonts. Simple, readable styling; no browser print dialog needed.
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Block, Run } from './docmodel';
import { PAPER, safeText } from './pdfedit';

export interface PdfLayout { size: string; margin: number; fontSize: number; family: 'sans' | 'serif' | 'mono'; pageNumbers: boolean; title?: string }

const MM = 72 / 25.4;
const INK = rgb(0.13, 0.12, 0.15), MUTED = rgb(0.38, 0.36, 0.42), LINK = rgb(0.2, 0.32, 0.72), RULE = rgb(0.82, 0.8, 0.85), CODE_BG = rgb(0.95, 0.945, 0.96);

interface Fonts { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont; mono: PDFFont; monoBold: PDFFont }
interface Word { text: string; font: PDFFont; size: number; color: ReturnType<typeof rgb>; link?: string; strike?: boolean; space: boolean; width: number; br?: boolean }

export async function blocksToPdf(blocks: Block[], o: PdfLayout, progress?: (f: number) => void): Promise<Blob> {
  const doc = await PDFDocument.create();
  const F = (name: StandardFonts) => doc.embedFont(name);
  const fam = o.family === 'serif'
    ? [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic]
    : o.family === 'mono' ? [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique]
      : [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique];
  const fonts: Fonts = { regular: await F(fam[0]), bold: await F(fam[1]), italic: await F(fam[2]), boldItalic: await F(fam[3]), mono: await F(StandardFonts.Courier), monoBold: await F(StandardFonts.CourierBold) };
  const [PW, PH] = PAPER[o.size] ?? PAPER.a4;
  const M = o.margin * MM;
  const width = PW - 2 * M;
  const base = o.fontSize;
  let page!: PDFPage;
  let y = 0;
  const newPage = () => { page = doc.addPage([PW, PH]); y = PH - M; };
  newPage();
  const need = (h: number) => { if (y - h < M + (o.pageNumbers ? base : 0)) newPage(); };

  const fontFor = (r: Run, bold = false): PDFFont => {
    if (r.code) return r.bold || bold ? fonts.monoBold : fonts.mono;
    const b = r.bold || bold, i = r.italic;
    return b && i ? fonts.boldItalic : b ? fonts.bold : i ? fonts.italic : fonts.regular;
  };

  /** Splits runs into measured words, keeping each run's style. */
  const words = (runs: Run[], size: number, bold = false, color = INK): Word[] => {
    const out: Word[] = [];
    for (const r of runs) {
      const font = fontFor(r, bold);
      const sz = r.code ? size * 0.92 : size;
      const parts = r.text.split(/(\n| +)/);
      for (const p of parts) {
        if (!p) continue;
        if (p === '\n') { out.push({ text: '', font, size: sz, color, space: false, width: 0, br: true }); continue; }
        if (/^ +$/.test(p)) { if (out.length) out[out.length - 1].space = true; continue; }
        const text = safeText(font, p);
        out.push({ text, font, size: sz, color: r.link ? LINK : color, link: r.link, strike: r.strike, space: false, width: font.widthOfTextAtSize(text, sz) });
      }
    }
    return out;
  };

  /** Breaks long words that do not fit on a line at all. */
  const fitWord = (w: Word, max: number): Word[] => {
    if (w.width <= max) return [w];
    const pieces: Word[] = [];
    let cur = '';
    for (const ch of w.text) {
      if (w.font.widthOfTextAtSize(cur + ch, w.size) > max && cur) { pieces.push({ ...w, text: cur, space: false, width: w.font.widthOfTextAtSize(cur, w.size) }); cur = ''; }
      cur += ch;
    }
    pieces.push({ ...w, text: cur, width: w.font.widthOfTextAtSize(cur, w.size) });
    return pieces;
  };

  const addLink = (x: number, yy: number, w: number, h: number, url: string) => {
    if (!/^(https?:|mailto:)/i.test(url)) return;
    const annot = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, yy - h * 0.25, x + w, yy + h * 0.85], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) } });
    const ref = doc.context.register(annot);
    const annots = page.node.Annots();
    if (annots) annots.push(ref); else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
  };

  /** Lays out a paragraph of words within [x, x + w], drawing as it goes. */
  const paragraph = (list: Word[], x: number, w: number, lineH: number, align: 'left' | 'center' = 'left') => {
    const all = list.flatMap((wd) => fitWord(wd, w));
    let i = 0;
    while (i < all.length) {
      let lineW = 0, j = i;
      while (j < all.length && !all[j].br) {
        const add = all[j].width + (j > i && all[j - 1].space ? all[j - 1].font.widthOfTextAtSize(' ', all[j - 1].size) : 0);
        if (lineW + add > w && j > i) break;
        lineW += add; j++;
      }
      const lineSize = Math.max(...all.slice(i, Math.max(j, i + 1)).map((wd) => wd.size), 1);
      need(lineH);
      y -= lineSize * 1.05;
      let cx = align === 'center' ? x + (w - lineW) / 2 : x;
      for (let k = i; k < j; k++) {
        const wd = all[k];
        if (k > i && all[k - 1].space) cx += all[k - 1].font.widthOfTextAtSize(' ', all[k - 1].size);
        if (wd.text) page.drawText(wd.text, { x: cx, y, size: wd.size, font: wd.font, color: wd.color });
        if (wd.link) { page.drawLine({ start: { x: cx, y: y - 1.5 }, end: { x: cx + wd.width, y: y - 1.5 }, thickness: 0.5, color: LINK }); addLink(cx, y, wd.width, wd.size, wd.link); }
        if (wd.strike) page.drawLine({ start: { x: cx, y: y + wd.size * 0.3 }, end: { x: cx + wd.width, y: y + wd.size * 0.3 }, thickness: 0.6, color: wd.color });
        cx += wd.width;
      }
      y -= lineH - lineSize * 1.05;
      i = j < all.length && all[j].br ? j + 1 : Math.max(j, i + 1);
    }
  };

  const HEADING = [0, 2, 1.6, 1.3, 1.15, 1.05, 1];

  const render = (list: Block[], x: number, w: number, depth = 0) => {
    for (const b of list) {
      switch (b.type) {
        case 'heading': {
          const size = base * HEADING[Math.min(6, b.level)];
          need(size * 3);
          y -= size * 0.6;
          paragraph(words(b.runs, size, true), x, w, size * 1.3);
          if (b.level <= 2) { y -= size * 0.25; page.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 0.6, color: RULE }); }
          y -= size * 0.35;
          break;
        }
        case 'paragraph':
          paragraph(words(b.runs, base), x, w, base * 1.45);
          y -= base * 0.6;
          break;
        case 'text': {
          // Plain text: keep every line and its leading spaces.
          const font = o.family === 'mono' ? fonts.mono : fonts.regular;
          for (const line of b.text.split('\n')) {
            const lead = /^ */.exec(line)![0].length;
            const indent = font.widthOfTextAtSize(' ', base) * lead;
            if (!line.trim()) { need(base * 1.4); y -= base * 1.4; continue; }
            paragraph(words([{ text: line.trimStart() }], base), x + Math.min(indent, w / 2), w - Math.min(indent, w / 2), base * 1.4);
          }
          break;
        }
        case 'list':
          b.items.forEach((item, n) => {
            const marker = b.ordered ? `${b.start + n}.` : depth % 2 ? '–' : '•';
            const indent = base * 1.6;
            need(base * 1.5);
            const startY = y;
            page.drawText(safeText(fonts.regular, marker), { x: x + (b.ordered ? 0 : base * 0.3), y: y - base * 1.05, size: base, font: fonts.regular, color: MUTED });
            const before = y;
            render(item.map((blk) => (blk.type === 'paragraph' ? blk : blk)), x + indent, w - indent, depth + 1);
            if (y === before) y = startY - base * 1.45;
            y += base * 0.35; // tighter list items
          });
          y -= base * 0.4;
          break;
        case 'code': {
          const size = base * 0.88, lh = size * 1.4;
          const lines = b.text.replace(/\t/g, '    ').split('\n');
          y -= base * 0.2;
          for (const raw of lines) {
            const chunks: string[] = [];
            const t = safeText(fonts.mono, raw);
            const perLine = Math.max(10, Math.floor((w - 16) / fonts.mono.widthOfTextAtSize('M', size)));
            for (let k = 0; k < Math.max(1, t.length); k += perLine) chunks.push(t.slice(k, k + perLine));
            for (const c of chunks) {
              need(lh);
              page.drawRectangle({ x, y: y - lh, width: w, height: lh, color: CODE_BG });
              page.drawText(c, { x: x + 8, y: y - lh + size * 0.45, size, font: fonts.mono, color: INK });
              y -= lh;
            }
          }
          y -= base * 0.8;
          break;
        }
        case 'quote': {
          const top = y;
          const startPage = page;
          render(b.blocks, x + base * 1.2, w - base * 1.2, depth);
          if (page === startPage) page.drawLine({ start: { x: x + 2, y: top - base * 0.2 }, end: { x: x + 2, y: y + base * 0.5 }, thickness: 2, color: RULE });
          break;
        }
        case 'hr':
          need(base * 1.5);
          y -= base * 0.7;
          page.drawLine({ start: { x, y }, end: { x: x + w, y }, thickness: 0.8, color: RULE });
          y -= base * 0.8;
          break;
        case 'table': {
          const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
          if (!cols) break;
          const size = base * 0.9, pad = 4, lh = size * 1.35;
          const colW = w / cols;
          const rowHeight = (cells: Run[][], bold: boolean) => Math.max(...Array.from({ length: cols }, (_, c) => {
            const ws = words(cells[c] ?? [], size, bold).flatMap((wd) => fitWord(wd, colW - 2 * pad));
            let lines = 1, lw = 0;
            for (const wd of ws) { const add = wd.width + wd.font.widthOfTextAtSize(' ', size); if (lw + add > colW - 2 * pad && lw) { lines++; lw = 0; } lw += add; }
            return lines;
          })) * lh + pad * 2;
          const drawRow = (cells: Run[][], bold: boolean) => {
            const h = rowHeight(cells, bold);
            need(h);
            const top = y;
            if (bold) page.drawRectangle({ x, y: top - h, width: w, height: h, color: CODE_BG });
            for (let c = 0; c < cols; c++) {
              page.drawRectangle({ x: x + c * colW, y: top - h, width: colW, height: h, borderColor: RULE, borderWidth: 0.6 });
              y = top - pad;
              paragraph(words(cells[c] ?? [], size, bold), x + c * colW + pad, colW - 2 * pad, lh);
            }
            y = top - h;
          };
          y -= base * 0.2;
          if (b.header.some((h) => h.length)) drawRow(b.header, true);
          for (const r of b.rows) drawRow(r, false);
          y -= base * 0.9;
          break;
        }
      }
    }
  };

  render(blocks, M, width);
  progress?.(0.9);
  const pages = doc.getPages();
  if (o.pageNumbers) {
    pages.forEach((p, i) => {
      const label = `${i + 1} / ${pages.length}`;
      const lw = fonts.regular.widthOfTextAtSize(label, base * 0.8);
      p.drawText(label, { x: (PW - lw) / 2, y: M / 2, size: base * 0.8, font: fonts.regular, color: MUTED });
    });
  }
  if (o.title) doc.setTitle(o.title);
  doc.setProducer('Locraft');
  doc.setCreator('Locraft');
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });
}
