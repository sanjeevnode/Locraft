// Batch pdf-more: layouts, the PDF inspectors and the converters against hand-checked values and real PDFs made here.
import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDocument, PDFName, StandardFonts, degrees, rgb } from 'pdf-lib';
import { deflateSync } from 'node:zlib';
import { defaultOptions, type CombineResult, type EachEngine, type CombineEngine } from '@/engines/kit';
import { FILE_ENGINES } from '@/engines/more/pdf-more';
import {
  bestSheetOrientation, bookletPlan, cellText, colorOps, csvLine, fitInto, folderStats, groupBy, headingLevels, bodySize, linesToHtml, nUpGrid,
  nUpSlots, pageRanges, paperName, planColumns, reclaimable, sameSizeGroups, treeText, tsvLine, type TextLine,
} from '@/engines/more/lib/pdf-more';
import { booklet, colorReport, fontReport, nUp, openPdf, pageSizeReport, sizeReport, tablesToPdf, visualSize } from '@/engines/more/lib/pdf-more-pdf';

const A4: [number, number] = [595.28, 841.89];
const LETTER: [number, number] = [612, 792];
const enc = new TextEncoder();

/** A small RGB PNG (noise, so it does not compress away). */
function png(w: number, h: number) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length); const v = new DataView(out.buffer);
    v.setUint32(0, data.length); out.set(enc.encode(type), 4); out.set(data, 8); v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const raw = new Uint8Array((w * 3 + 1) * h);
  let seed = 7;
  for (let i = 0; i < raw.length; i++) { seed = (seed * 1103515245 + 12345) >>> 0; raw[i] = i % (w * 3 + 1) === 0 ? 0 : seed >>> 24; }
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 2;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array())];
  const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return all;
}

async function samplePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage(A4).drawText('First page', { x: 50, y: 780, size: 20, font });
  doc.addPage(A4).drawText('Second page', { x: 50, y: 780, size: 12, font, color: rgb(1, 0, 0) });
  const land = doc.addPage([LETTER[1], LETTER[0]]);
  land.drawText('Letter landscape', { x: 50, y: 500, size: 12, font });
  const rotated = doc.addPage(A4);
  rotated.setRotation(degrees(90));
  rotated.drawText('Turned', { x: 50, y: 780, size: 12, font });
  doc.addPage(A4).setTrimBox(10, 10, 575, 821);
  return doc.save();
}

describe('paper sizes', () => {
  it('names standard papers either way round, within 3 mm', () => {
    expect(paperName(...A4)).toBe('A4');
    expect(paperName(A4[1], A4[0])).toBe('A4');
    expect(paperName(...LETTER)).toBe('Letter');
    expect(paperName(612, 1008)).toBe('Legal');
    expect(paperName(841.89, 1190.55)).toBe('A3');
    expect(paperName(595.28 + 8, 841.89)).toBe('A4'); // 2.8 mm wider
    expect(paperName(595.28 + 12, 841.89)).toBeNull(); // 4.2 mm wider
    expect(paperName(600, 600)).toBeNull();
    expect(paperName(720, 405)).toBe('Slide 16:9');
  });
});

describe('N-up layout', () => {
  it('uses more columns on landscape sheets and more rows on portrait ones', () => {
    expect(nUpGrid(2, true)).toEqual([2, 1]);
    expect(nUpGrid(2, false)).toEqual([1, 2]);
    expect(nUpGrid(6, false)).toEqual([2, 3]);
    expect(nUpGrid(16, true)).toEqual([4, 4]);
  });
  it('fills slots across then down, or down then across, from the top left', () => {
    const across = nUpSlots(4, 600, 800, 0, 0, 'across');
    expect(across.map((s) => [s.x, s.y])).toEqual([[0, 400], [300, 400], [0, 0], [300, 0]]);
    const down = nUpSlots(4, 600, 800, 0, 0, 'down');
    expect(down.map((s) => [s.x, s.y])).toEqual([[0, 400], [0, 0], [300, 400], [300, 0]]);
    const gap = nUpSlots(2, 800, 600, 10, 20, 'across');
    expect(gap[0]).toEqual({ x: 10, y: 10, w: 380, h: 580 });
    expect(gap[1].x).toBe(410);
  });
  it('fits a page into a slot, centred, keeping its shape', () => {
    expect(fitInto(100, 200, { x: 0, y: 0, w: 100, h: 100 })).toEqual({ x: 25, y: 0, w: 50, h: 100, scale: 0.5 });
  });
  it('turns the sheet the way that makes pages largest', () => {
    expect(bestSheetOrientation(2, A4, A4, 0, 0)).toBe('landscape');
    expect(bestSheetOrientation(4, A4, A4, 0, 0)).toBe('portrait');
    expect(bestSheetOrientation(4, A4, [A4[1], A4[0]], 0, 0)).toBe('landscape');
  });
});

describe('booklet imposition', () => {
  it('orders 8 pages for saddle stitching', () => {
    const p = bookletPlan(8);
    expect(p.sheets).toEqual([{ front: [7, 0], back: [1, 6] }, { front: [5, 2], back: [3, 4] }]);
    expect([p.blanks, p.total, p.signatures]).toEqual([0, 8, 1]);
  });
  it('pads with blanks at the end, or before the back cover', () => {
    expect(bookletPlan(5).sheets).toEqual([{ front: [-1, 0], back: [1, -1] }, { front: [-1, 2], back: [3, 4] }]);
    expect(bookletPlan(5, 0, true).sheets).toEqual([{ front: [4, 0], back: [1, -1] }, { front: [-1, 2], back: [3, -1] }]);
    expect(bookletPlan(1).total).toBe(4);
  });
  it('splits into signatures that each fold on their own', () => {
    const p = bookletPlan(16, 2);
    expect(p.signatures).toBe(2);
    expect(p.sheets[0]).toEqual({ front: [7, 0], back: [1, 6] });
    expect(p.sheets[2]).toEqual({ front: [15, 8], back: [9, 14] });
    // Every page appears exactly once.
    const all = p.sheets.flatMap((s) => [...s.front, ...s.back]).sort((a, b) => a - b);
    expect(all).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });
});

describe('content stream colours', () => {
  it('counts colour operators and skips strings, comments and inline image data', () => {
    const content = enc.encode('1 0 0 rg 0 0 10 10 re f (rg k g G) Tj % 1 1 1 rg\n0 0 0 1 k /CS0 cs 1 scn /Sh0 sh BI /W 1 /H 1 /CS /RGB /BPC 8 ID \x00rg\x01 EI 0.5 g /GS1 gs <72672067> Tj');
    const ops = colorOps(content);
    expect([ops.rgb, ops.cmyk, ops.gray]).toEqual([1, 1, 1]);
    expect([...ops.spaces]).toEqual(['CS0']);
    expect([...ops.shadings]).toEqual(['Sh0']);
    expect([...ops.inline]).toEqual(['RGB']);
    expect(colorOps(new Uint8Array()).rgb).toBe(0);
  });
});

describe('PDF text to HTML', () => {
  const L = (y: number, size: number, text: string, extra: Partial<TextLine> = {}): TextLine => ({ page: 1, x: 72, y, size, runs: [{ text }], ...extra });
  const lines: TextLine[] = [
    L(780, 22, 'Annual report'),
    L(740, 15, 'Summary'),
    L(710, 11, 'This year went well and the team grew to'),
    L(697, 11, 'twelve people <with> care.'),
    L(660, 11, 'A second para-'),
    L(647, 11, 'graph follows.'),
    L(620, 11, '• First point'),
    L(607, 11, '• Second point that wraps'),
    L(594, 11, 'onto a second line', { x: 84 }),
    L(570, 11, '1. Step one'),
    L(557, 11, '2. Step two'),
    { page: 1, x: 72, y: 530, size: 11, runs: [{ text: 'Read ' }, { text: 'the site', href: 'https://example.com/a?b=1&c=2' }, { text: ' or ' }, { text: 'this', href: 'javascript:alert(1)' }] },
  ];
  it('finds the body size and ranks larger sizes as headings', () => {
    expect(bodySize(lines)).toBe(11);
    expect([...headingLevels(lines, 11)]).toEqual([[22, 1], [15, 2]]);
  });
  it('builds headings, paragraphs, lists and safe links', () => {
    const html = linesToHtml(lines);
    expect(html).toContain('<h1>Annual report</h1>');
    expect(html).toContain('<h2>Summary</h2>');
    expect(html).toContain('<p>This year went well and the team grew to twelve people &lt;with&gt; care.</p>');
    expect(html).toContain('<p>A second paragraph follows.</p>');
    expect(html).toContain('<ul>\n  <li>First point</li>\n  <li>Second point that wraps onto a second line</li>\n</ul>');
    expect(html).toContain('<ol>\n  <li>Step one</li>\n  <li>Step two</li>\n</ol>');
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2">the site</a>');
    expect(html).not.toContain('javascript:');
    expect(linesToHtml([])).toBe('');
  });
  it('places images where they sit and marks page breaks', () => {
    const html = linesToHtml([L(700, 11, 'Above'), L(300, 11, 'Below'), { ...L(700, 11, 'Page two'), page: 2 }], [{ page: 1, y: 500, src: 'data:image/jpeg;base64,AA', width: 10, height: 10, alt: 'Image 1' }]);
    expect(html.indexOf('Above')).toBeLessThan(html.indexOf('<figure>'));
    expect(html.indexOf('<figure>')).toBeLessThan(html.indexOf('Below'));
    expect(html).toContain('<hr data-page="2">');
  });
});

describe('tables and text', () => {
  it('plans columns: spare room shared, scaled to fit, or split into groups', () => {
    expect(planColumns([100, 100], 400, true, 300).widths).toEqual([200, 200]);
    const fit = planColumns([300, 300, 300], 600, true, 400);
    expect(fit.scale).toBeCloseTo(0.6667, 3);
    expect(fit.groups).toHaveLength(1);
    const split = planColumns([300, 300, 300], 600, false, 400);
    expect(split.groups).toEqual([[0, 1], [2]]);
    expect(planColumns([3000], 600, false, 400).widths).toEqual([400]);
  });
  it('prints cells without float noise', () => {
    expect(cellText(0.1 + 0.2)).toBe('0.3');
    expect(cellText(42)).toBe('42');
    expect(cellText(true)).toBe('TRUE');
    expect(cellText(null)).toBe('');
  });
  it('writes CSV safely and TSV on one line', () => {
    expect(csvLine(['a,b', 'say "hi"', 3])).toBe('"a,b","say ""hi""",3');
    expect(csvLine(['=SUM(A1)', '@x'])).toBe("'=SUM(A1),'@x");
    expect(tsvLine(['a\tb', 'c\nd'])).toBe('a b\tc d');
  });
  it('shortens page lists to ranges', () => {
    expect(pageRanges([1, 2, 3, 5, 7, 8, 3])).toBe('1–3, 5, 7–8');
    expect(pageRanges([])).toBe('');
  });
});

describe('files and folders', () => {
  const files = [
    { path: 'photos/a.jpg', size: 3000 }, { path: 'photos/b.JPG', size: 3000 }, { path: 'photos/old/c.jpg', size: 3000 },
    { path: 'docs/report.pdf', size: 1000 }, { path: 'docs/notes.txt', size: 10 }, { path: 'README', size: 0 }, { path: 'empty', size: 0 },
  ];
  it('finds same-size candidates, groups by hash and counts the space to free', () => {
    const cands = sameSizeGroups(files);
    expect(cands.map((g) => g.length)).toEqual([3]);
    const groups = groupBy(cands[0], (f) => (f.path.includes('old') ? 'x' : 'y'));
    expect(groups.map((g) => g.length)).toEqual([2]);
    expect(reclaimable(cands)).toBe(6000);
    expect(sameSizeGroups([])).toEqual([]);
    // 100,000 files of one size are grouped at once (in place, not copied per file).
    const many = Array.from({ length: 100_000 }, (_, i) => ({ path: `f${i}`, size: 4096 }));
    const t0 = Date.now();
    expect(sameSizeGroups(many)[0]).toHaveLength(100_000);
    expect(groupBy(many, (f) => String(Number(f.path.slice(1)) % 2))).toHaveLength(2);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('sums a folder by type, size and depth', () => {
    const s = folderStats(files);
    expect([s.count, s.total, s.folders, s.maxDepth]).toEqual([7, 10010, 3, 3]);
    expect(s.byExt[0]).toEqual({ ext: 'jpg', count: 3, size: 9000 });
    expect(s.byExt.find((e) => e.ext === '')).toEqual({ ext: '', count: 2, size: 0 });
    expect(s.deepest[0].path).toBe('photos/old/c.jpg');
  });
  it('draws a capped text tree with folders first', () => {
    const tree = treeText(files, (b) => `${b} B`);
    expect(tree.split('\n')[0]).toBe('├── docs/  (2 files, 1010 B)');
    expect(tree).toContain('│   ├── old/  (1 file, 3000 B)\n│   │   └── c.jpg  (3000 B)');
    expect(treeText(files, (b) => `${b}`, 3).split('\n').pop()).toMatch(/cut at 3 lines/);
    const many = Array.from({ length: 30 }, (_, i) => ({ path: `f${String(i).padStart(2, '0')}.txt`, size: 1 }));
    expect(treeText(many, String, 400, 25)).toContain('└── … 5 more files');
  });
});

describe('PDF layouts with pdf-lib', () => {
  it('puts four pages on each A4 sheet, upright, rotated pages included', async () => {
    const src = await openPdf(await samplePdf());
    expect(visualSize(src.getPage(3))).toMatchObject({ w: 841.89, h: 595.28, rot: 90 });
    const { doc, sheets } = await nUp(src, { perSheet: 4, sheet: 'a4', orientation: 'auto', order: 'across', marginMm: 8, gapMm: 4, borders: true });
    expect(sheets).toBe(2);
    const out = await PDFDocument.load(await doc.save());
    expect(out.getPageCount()).toBe(2);
    expect(out.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
    const two = await nUp(src, { perSheet: 2, sheet: 'letter', orientation: 'landscape', order: 'down', marginMm: 0, gapMm: 0, borders: false });
    expect(two.doc.getPageCount()).toBe(3);
    expect(two.doc.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
    const orig = await nUp(src, { perSheet: 16, sheet: 'original', orientation: 'portrait', order: 'across', marginMm: 5, gapMm: 2, borders: false });
    expect(orig.doc.getPageCount()).toBe(1);
  });
  it('makes a booklet of landscape sheets, two pages side by side', async () => {
    const src = await openPdf(await samplePdf());
    const { doc, plan, sheetSize } = await booklet(src, { sheet: 'original', signature: 0, backCover: true });
    expect(plan.total).toBe(8);
    expect(doc.getPageCount()).toBe(4);
    expect(sheetSize[0]).toBeCloseTo(841.89 * 2, 1);
    const a4 = await booklet(src, { sheet: 'a4', signature: 0, backCover: false });
    expect(a4.doc.getPage(0).getSize()).toEqual({ width: 841.89, height: 595.28 });
  });
  it('refuses a damaged file with a clear message', async () => {
    await expect(openPdf(enc.encode('not a pdf'), 'x.pdf')).rejects.toThrow(/could not be read/);
  });
});

describe('PDF inspectors', () => {
  it('lists page sizes, rotation, boxes and mixed sizes', async () => {
    const r = await pageSizeReport(await openPdf(await samplePdf()));
    expect(r.pages).toBe(5);
    expect(r.tables[0].rows[0]).toEqual(['1', '595.3 × 841.9', '210 × 297', '8.27 × 11.69', 'A4', 'Portrait', 'None', 'Same as page']);
    expect(r.tables[0].rows[2].slice(4, 6)).toEqual(['Letter', 'Landscape']);
    expect(r.tables[0].rows[3].slice(4, 7)).toEqual(['A4', 'Landscape', '90°']);
    expect(r.tables[0].rows[4][7]).toBe('Trim 575 × 821 pt');
    expect(r.notes[0]).toMatchObject({ tone: 'warning', title: 'Mixed page sizes: 3 kinds' });
    expect(r.notes[0].text).toContain('A4 portrait: pages 1–2, 5');
    expect(r.stats).toContainEqual(['Rotated', '1']);
  });
  it('finds fonts and warns about the ones not embedded', async () => {
    const r = await fontReport(await openPdf(await samplePdf()));
    expect(r.tables[0].rows).toEqual([['Helvetica', 'Type1', 'WinAnsiEncoding', 'No', 'No', 'No', '1–4']]);
    expect(r.notes[0].tone).toBe('warning');
    expect(r.notes[0].text).toMatch(/standard PDF fonts/);
    expect(r.tables[1].rows).toHaveLength(4);
    const empty = await fontReport(await PDFDocument.create().then((d) => { d.addPage(); return d; }));
    expect(empty.notes[0].title).toBe('No fonts found');
  });
  it('shows that images take the space and suggests the compressor', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedPng(png(200, 150));
    doc.addPage(A4).drawImage(img, { x: 0, y: 0, width: 200, height: 150 });
    const bytes = await doc.save();
    // Sizes are measured from the objects; the file size only decides whether advice is worth giving.
    const r = await sizeReport(await openPdf(bytes), 5 * 1024 * 1024);
    expect(r.shares.Images).toBeGreaterThan(80);
    expect(r.notes[0].title).toMatch(/^Images use \d+% of the space$/);
    expect(r.notes[0].text).toContain('PDF Compressor');
    const small = await sizeReport(await openPdf(bytes), bytes.length);
    expect(small.notes[0].tone).toBe('success');
    expect(small.notes[0].text).toMatch(/already small/);
    expect(r.tables[1].rows[0].slice(1, 3)).toEqual(['Images', '1']);
    expect(r.tables[1].rows[0][5]).toBe('200 × 150 px, Flate');
  });
  it('counts page dictionaries as page content, not other objects', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 6; i++) doc.addPage(A4).drawText(`Page ${i + 1} of a plain text report`, { x: 50, y: 700, size: 11, font });
    const bytes = await doc.save();
    const r = await sizeReport(await openPdf(bytes), bytes.length);
    const byKind = Object.fromEntries(r.tables[0].rows.map((row) => [row[0], row]));
    expect(byKind['Page content'][1]).toBe('13'); // 6 content streams, 6 page dictionaries, 1 page tree
    expect(r.shares.Other).toBeLessThan(20);
    expect(r.notes[0].title).toMatch(/^Page content uses \d+% of the space$/);
  });
  it('tells RGB from CMYK and names spot colours', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage(A4);
    page.drawRectangle({ x: 10, y: 10, width: 50, height: 50, color: rgb(1, 0, 0) });
    const img = await doc.embedPng(png(20, 10));
    page.drawImage(img, { x: 100, y: 100, width: 20, height: 10 });
    const rgbOnly = await colorReport(await openPdf(await doc.save()));
    expect(rgbOnly.model).toBe('RGB');
    expect(rgbOnly.tables[0].rows).toContainEqual(['1', expect.stringMatching(/^Image /), 'DeviceRGB', '3', '8-bit', '20 × 10', 'Flate']);
    // Add CMYK and a spot colour.
    const sep = doc.context.obj([PDFName.of('Separation'), PDFName.of('PANTONE 185 C'), PDFName.of('DeviceCMYK'), doc.context.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 0.91, 0.76, 0], N: 1 })]);
    page.node.Resources()!.set(PDFName.of('ColorSpace'), doc.context.obj({ CS9: sep }));
    const content = doc.context.flateStream('/CS9 cs 1 scn 0 0 5 5 re f 0 1 1 0 k');
    const ref = doc.context.register(content);
    const contents = page.node.Contents();
    if (contents instanceof PDFArray) contents.push(ref); else page.node.set(PDFName.of('Contents'), doc.context.obj([page.node.get(PDFName.of('Contents'))!, ref]));
    const mixed = await colorReport(await openPdf(await doc.save()));
    expect(mixed.model).toBe('Mixed');
    expect(mixed.notes.map((n) => n.title)).toEqual(['This PDF mixes RGB and CMYK', '1 spot colour']);
    expect(mixed.notes[1].text).toContain('PANTONE 185 C');
    expect(mixed.tables[0].rows.find((r) => r[1] === 'Text and vector art')?.[2]).toContain('Separation (PANTONE 185 C)');
  });
});

describe('tables to PDF', () => {
  it('repeats the header on every page and splits wide tables into column groups', async () => {
    const rows = [['Name', 'Amount', 'Note'], ...Array.from({ length: 150 }, (_, i) => [`Row ${i + 1}`, String(i * 10.5), 'Some text that is a little long'])];
    const pdf = await PDFDocument.load(await tablesToPdf([{ name: 'Sales', rows }], { sheet: 'a4', landscape: false, fit: true, header: true, gridlines: true, fontSize: 9, names: true, marginMm: 10 }));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(3);
    const wide = [Array.from({ length: 30 }, (_, i) => `Column heading ${i + 1}`)];
    const split = await PDFDocument.load(await tablesToPdf([{ name: 'Wide', rows: wide }, { name: 'Empty', rows: [] }], { sheet: 'a4', landscape: true, fit: false, header: false, gridlines: false, fontSize: 10, names: false, marginMm: 10 }));
    expect(split.getPageCount()).toBeGreaterThan(1);
    expect(split.getPage(0).getSize().width).toBeCloseTo(841.89, 1);
    await expect(tablesToPdf([{ name: 'Empty', rows: [] }], { sheet: 'a4', landscape: false, fit: true, header: true, gridlines: true, fontSize: 9, names: true, marginMm: 10 })).rejects.toThrow(/empty/);
  });
});

describe('file engines', () => {
  const pdfFile = async () => new File([(await samplePdf()) as BlobPart], 'sample.pdf', { type: 'application/pdf' });
  it('N-up PDF names and builds its output', async () => {
    const e = FILE_ENGINES['n-up-pdf']() as EachEngine;
    const out = await e.run(await pdfFile(), { ...defaultOptions(e), per: '2' }, () => {});
    expect(out.name).toBe('sample-2-up.pdf');
    expect((await PDFDocument.load(await out.blob.arrayBuffer())).getPageCount()).toBe(3);
  });
  it('Booklet Maker gives the PDF and the print settings', async () => {
    const e = FILE_ENGINES['pdf-booklet-maker']() as CombineEngine;
    const r = await e.run([await pdfFile()], defaultOptions(e), () => {}) as CombineResult;
    expect(r.outputs[0].name).toBe('sample-booklet.pdf');
    expect(r.info?.rows).toContainEqual(['Print on', 'Both sides, flip on short edge']);
    expect(r.info?.rows).toContainEqual(['Pages', '5 + 3 blank = 8']);
  });
  it('Excel to PDF prints chosen sheets and refuses unknown ones', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Costs');
    ws.addRow(['Item', 'Price']); ws.addRow(['Tea', 2.5]); ws.addRow(['Cake', 0.1 + 0.2]);
    wb.addWorksheet('Notes').addRow(['Hello']);
    const file = new File([await wb.xlsx.writeBuffer() as ArrayBuffer], 'book.xlsx');
    const e = FILE_ENGINES['excel-to-pdf']() as EachEngine;
    const out = await e.run(file, defaultOptions(e), () => {});
    expect(out.name).toBe('book.pdf');
    expect((await PDFDocument.load(await out.blob.arrayBuffer())).getPageCount()).toBe(2);
    const one = await e.run(file, { ...defaultOptions(e), sheets: 'Costs' }, () => {});
    expect((await PDFDocument.load(await one.blob.arrayBuffer())).getPageCount()).toBe(1);
    await expect(e.run(file, { ...defaultOptions(e), sheets: 'Missing' }, () => {})).rejects.toThrow(/no sheet called/);
  });
  // Word to PDF runs mammoth's browser build (it reads an ArrayBuffer), so it is checked in the e2e suite.
});
