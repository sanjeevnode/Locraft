// Draws a business document sheet (src/engines/more/lib/business-docs.ts) as a PDF with pdf-lib: selectable text,
// pages that break between table rows with the table header repeated, and page numbers. Loaded only when someone
// downloads, so pdf-lib stays out of the editor's first load.
//
// The PDF uses Helvetica, which covers WinAnsi (Latin-1 and a few more). @pdf-lib/fontkit can read the site's own
// fonts in public/fonts, but none of them has the rupee, naira, peso or taka sign (a unit test checks this), so
// embedding one would not help. Signs the font lacks are written as the currency code (INR) and other missing
// characters as "?". The editor warns about those before you download.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import { pdfSafe, type PageSize, type Sheet } from './business-docs';

export const PAGE_PT: Record<PageSize, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792], a5: [419.53, 595.28] };

/** Sizes in points, shared with the preview (which draws one CSS pixel per point). */
export function metrics(s: Pick<Sheet, 'page' | 'compact'>) {
  const [w, h] = PAGE_PT[s.page] ?? PAGE_PT.a4;
  const c = s.compact;
  return {
    w, h,
    margin: c ? 28 : 44,
    size: c ? 8 : 9,
    lh: c ? 12 : 13,
    title: c ? 18 : 22,
    name: c ? 11 : 12,
    logoW: c ? 110 : 150,
    logoH: c ? 40 : 56,
    totalsW: c ? 190 : 236,
    gap: c ? 14 : 20,
  };
}

const INK = rgb(0.137, 0.125, 0.157);
const MUTED = rgb(0.4, 0.38, 0.43);
const RULE = rgb(0.85, 0.84, 0.87);

export function hexColor(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0.24, 0.21, 0.33];
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
/** The accent, lightened towards white for the table header's band. */
export const tintOf = ([r, g, b]: [number, number, number], k = 0.9): [number, number, number] => [r + (1 - r) * k, g + (1 - g) * k, b + (1 - b) * k];

export function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  const fits = (t: string) => font.widthOfTextAtSize(t, size) <= width;
  for (const para of text.split('\n')) {
    let line = '';
    for (let word of para.split(/ +/)) {
      // A word wider than the column is cut where it fills the line.
      while (word && !fits(word)) {
        if (line) { out.push(line); line = ''; }
        let n = word.length - 1;
        while (n > 1 && !fits(word.slice(0, n))) n--;
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (fits(next)) line = next;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export interface PdfResult { bytes: Uint8Array; pages: number; replaced: string[] }

export async function sheetToPdf(sheet: Sheet, info: { title: string; author?: string }): Promise<PdfResult> {
  const replaced = new Set<string>();
  const safe = (t: string) => pdfSafe(t, replaced);
  const m = metrics(sheet);
  const doc = await PDFDocument.create();
  doc.setTitle(safe(info.title), { showInWindowTitleBar: true });
  if (info.author) doc.setAuthor(safe(info.author));
  doc.setCreator('Locraft');
  doc.setProducer('Locraft');
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const accent = hexColor(sheet.accent);
  const ACCENT = rgb(...accent);
  const TINT = rgb(...tintOf(accent));

  let logo: PDFImage | null = null;
  if (sheet.logo) {
    try {
      const bytes = Uint8Array.from(atob(sheet.logo.dataUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0));
      logo = sheet.logo.kind === 'jpg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    } catch { logo = null; }
  }

  const { w: W, h: H, margin: M, size: S, lh: LH } = m;
  const left = M, right = W - M, CW = right - left;
  const bottom = M + 14;
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - M; };
  newPage();

  /** Draws one line of text in a line box whose top is `top`. */
  const line = (t: string, x: number, top: number, o: { font?: PDFFont; size?: number; color?: RGB; align?: 'left' | 'right'; lh?: number } = {}) => {
    const font = o.font ?? reg, size = o.size ?? S, lh = o.lh ?? LH;
    const text = safe(t);
    if (!text) return;
    const wdt = font.widthOfTextAtSize(text, size);
    const baseline = top - lh / 2 - size * 0.35;
    page.drawText(text, { x: o.align === 'right' ? x - wdt : x, y: baseline, size, font, color: o.color ?? INK });
  };
  const wrap = (t: string, font: PDFFont, size: number, width: number) => wrapText(safe(t), font, size, width);

  // ---- header: logo and sender on the left, title and numbers on the right ----
  const top = y;
  let ly = top;
  const leftW = CW * 0.55;
  if (logo) {
    const k = Math.min(m.logoW / logo.width, m.logoH / logo.height, 1);
    const lw = logo.width * k, lhgt = logo.height * k;
    page.drawImage(logo, { x: left, y: ly - lhgt, width: lw, height: lhgt });
    ly -= lhgt + 10;
  }
  if (sheet.from.name) {
    for (const l of wrap(sheet.from.name, bold, m.name, leftW)) { line(l, left, ly, { font: bold, size: m.name, lh: m.name + 4 }); ly -= m.name + 4; }
    ly -= 2;
  }
  for (const t of sheet.from.lines) for (const l of wrap(t, reg, S, leftW)) { line(l, left, ly, { color: MUTED }); ly -= LH; }

  let ry = top;
  const titleW = CW - leftW - 12;
  for (const l of wrap(sheet.title, bold, m.title, Math.max(titleW, 120))) { line(l, right, ry, { font: bold, size: m.title, color: ACCENT, align: 'right', lh: m.title + 4 }); ry -= m.title + 4; }
  ry -= 6;
  const valW = Math.min(Math.max(70, ...sheet.meta.map(([, v]) => bold.widthOfTextAtSize(safe(v), S))), 170);
  for (const [k, v] of sheet.meta) {
    const vals = wrap(v, bold, S, valW);
    line(k, right - valW - 12, ry, { color: MUTED, align: 'right' });
    vals.forEach((vl, i) => line(vl, right, ry - i * LH, { font: bold, align: 'right' }));
    ry -= LH * vals.length + 2;
  }
  y = Math.min(ly, ry) - m.gap;

  // ---- who the document is for ----
  if (sheet.blocks.length) {
    const n = sheet.blocks.length, gap = 16;
    const bw = (CW - gap * (n - 1)) / Math.max(n, 2);
    let low = y;
    sheet.blocks.forEach((b, i) => {
      const x = left + i * (bw + gap);
      let by = y;
      line(b.label, x, by, { font: bold, size: S - 0.5, color: MUTED }); by -= LH + 2;
      if (b.name) for (const l of wrap(b.name, bold, S + 1, bw)) { line(l, x, by, { font: bold, size: S + 1, lh: LH + 1 }); by -= LH + 1; }
      for (const t of b.lines) for (const l of wrap(t, reg, S, bw)) { line(l, x, by); by -= LH; }
      low = Math.min(low, by);
    });
    y = low - m.gap;
  }

  // ---- receipts: the amount, large ----
  if (sheet.highlight) {
    const hh = 40;
    page.drawRectangle({ x: left, y: y - hh, width: CW, height: hh, color: TINT });
    line(sheet.highlight[0], left + 12, y - (hh - LH) / 2, { font: bold, color: MUTED });
    line(sheet.highlight[1], right - 12, y - (hh - 24) / 2, { font: bold, size: 18, lh: 24, align: 'right' });
    y -= hh + m.gap;
  }

  // ---- the items ----
  const pad = 6;
  const fixed = sheet.cols.reduce((a, c) => a + c.width, 0);
  const widths = sheet.cols.map((c) => c.width || Math.max(CW - fixed, 40));
  const xs = widths.map((_, i) => left + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const headH = LH + 10;
  const head = () => {
    page.drawRectangle({ x: left, y: y - headH, width: CW, height: headH, color: TINT });
    sheet.cols.forEach((c, i) => line(c.label, c.align === 'right' ? xs[i] + widths[i] - pad : xs[i] + pad, y - 5, { font: bold, size: S - 0.5, align: c.align }));
    y -= headH;
  };
  if (y - headH - LH - 10 < bottom) newPage();
  head();
  if (!sheet.rows.length) {
    line('No items yet', left + pad, y - 5, { color: MUTED });
    y -= LH + 10;
    page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: RULE });
  }
  for (const r of sheet.rows) {
    const cells = r.map((t, i) => (sheet.cols[i]?.align === 'right' ? [safe(t)] : wrap(t, reg, S, widths[i] - pad * 2)));
    const rh = Math.max(...cells.map((c) => c.length)) * LH + 10;
    if (y - rh < bottom) { newPage(); head(); }
    cells.forEach((ls, i) => {
      const c = sheet.cols[i];
      ls.forEach((l, j) => line(l, c.align === 'right' ? xs[i] + widths[i] - pad : xs[i] + pad, y - 5 - j * LH, { align: c.align }));
    });
    y -= rh;
    page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: RULE });
  }
  y -= 12;

  // ---- totals on the right, the amount in words on the left ----
  const TW = m.totalsW;
  const rowsH = sheet.totals.map((t) => (t.strong ? LH + 12 : LH + 4));
  const totH = rowsH.reduce((a, b) => a + b, 0);
  const wordsW = CW - TW - 24;
  const words = sheet.words ? wrap(sheet.words, reg, S, wordsW) : [];
  const wordsH = words.length ? LH + 2 + words.length * LH : 0;
  if (y - Math.max(totH, wordsH) < bottom) newPage();
  const startY = y;
  if (words.length) {
    let wy = startY - 2;
    line('Amount in words', left, wy, { font: bold, size: S - 0.5, color: MUTED }); wy -= LH + 2;
    for (const l of words) { line(l, left, wy); wy -= LH; }
  }
  let ty = startY;
  let wordsLow = startY - wordsH;
  sheet.totals.forEach((t, i) => {
    const h = rowsH[i];
    // A long list of totals (an expense report with many categories) continues on the next page.
    if (ty - h < bottom) { newPage(); ty = y; wordsLow = y; }
    if (t.strong) {
      page.drawLine({ start: { x: right - TW, y: ty }, end: { x: right, y: ty }, thickness: 0.75, color: INK });
      line(t.label, right - TW, ty - 6, { font: bold, size: S + 1.5, lh: LH });
      line(t.value, right, ty - 6, { font: bold, size: S + 1.5, lh: LH, align: 'right' });
    } else {
      line(t.label, right - TW, ty - 2, { color: MUTED });
      line(t.value, right, ty - 2, { align: 'right', color: t.muted ? MUTED : INK });
    }
    ty -= h;
  });
  y = Math.min(ty, wordsLow) - m.gap;

  // ---- notes, terms, payment details ----
  for (const sct of sheet.sections) {
    const ls = wrap(sct.text, reg, S, CW);
    if (y - LH * 3 < bottom) newPage();
    line(sct.label, left, y, { font: bold, size: S - 0.5, color: MUTED }); y -= LH + 2;
    for (const l of ls) { if (y - LH < bottom) newPage(); line(l, left, y); y -= LH; }
    y -= 10;
  }

  // ---- signature lines ----
  if (sheet.signatures.length) {
    const n = sheet.signatures.length, gap = 24;
    const sw = Math.min(170, (CW - gap * (n - 1)) / n);
    const need = 36 + LH;
    if (y - need < bottom) newPage();
    y -= 26;
    sheet.signatures.forEach((label, i) => {
      const x = left + i * (sw + gap);
      page.drawLine({ start: { x, y }, end: { x: x + sw, y }, thickness: 0.75, color: MUTED });
      line(label, x, y - 2, { size: S - 0.5, color: MUTED });
    });
    y -= LH + 4;
  }

  // ---- footers ----
  pages.forEach((p, i) => {
    page = p;
    const fy = M - 6;
    line(sheet.footer, left, fy, { size: S - 1.5, color: MUTED });
    line(`Page ${i + 1} of ${pages.length}`, right, fy, { size: S - 1.5, color: MUTED, align: 'right' });
  });

  const bytes = await doc.save();
  return { bytes, pages: pages.length, replaced: [...replaced] };
}
