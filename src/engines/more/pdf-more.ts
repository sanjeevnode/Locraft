// Engines for src/tools/more/pdf-more.ts. File tools only: the inspectors, viewer, presentation mode, PDF to HTML
// and the folder tools are hands-on (src/components/custom/more). Libraries load inside run().
import { ACCEPT, MIME, asBlob, num, renamed, seg, sel, tog, txt, type Engine } from '../kit';
import { ToolError } from '../errors';

const PAPER: [string, string][] = [['a4', 'A4'], ['letter', 'Letter'], ['a3', 'A3'], ['a5', 'A5'], ['legal', 'Legal']];

async function pdfLib() { return import('./lib/pdf-more-pdf'); }

export const FILE_ENGINES: Record<string, () => Engine> = {
  'n-up-pdf': () => ({
    mode: 'each', accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label,
    options: [
      seg('per', 'Pages per sheet', '4', [['2', '2'], ['4', '4'], ['6', '6'], ['8', '8'], ['9', '9'], ['16', '16']]),
      sel('sheet', 'Sheet size', 'a4', [...PAPER.slice(0, 3), ['original', 'Same as the pages']]),
      seg('orientation', 'Sheet orientation', 'auto', [['auto', 'Best fit'], ['portrait', 'Portrait'], ['landscape', 'Landscape']]),
      seg('order', 'Page order', 'across', [['across', 'Across, then down'], ['down', 'Down, then across']]),
      num('margin', 'Margin', 0, 50, 8, 'mm'),
      num('gap', 'Gap between pages', 0, 30, 4, 'mm'),
      tog('borders', 'Draw a border round each page', false),
    ],
    action: (n) => (n > 1 ? `Make ${n} N-up PDFs` : 'Make N-up PDF'),
    note: 'Pages keep their shape and are scaled down to fit. Text stays sharp and selectable.',
    run: async (file, o, progress) => {
      const { openPdf, nUp } = await pdfLib();
      const src = await openPdf(await file.arrayBuffer(), file.name);
      const { doc } = await nUp(src, {
        perSheet: Number(o.per), sheet: String(o.sheet), orientation: o.orientation as 'auto', order: o.order as 'across',
        marginMm: Number(o.margin), gapMm: Number(o.gap), borders: !!o.borders,
      }, (f) => progress(f * 0.9));
      return { blob: asBlob((await doc.save()) as BlobPart, MIME.pdf), name: renamed(file, 'pdf', `${o.per}-up`) };
    },
  }),

  'pdf-booklet-maker': () => ({
    mode: 'combine', minFiles: 1, maxFiles: 1, accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label,
    options: [
      sel('sheet', 'Sheet size', 'original', [['original', 'Twice the page width'], ['a4', 'A4 landscape'], ['letter', 'Letter landscape'], ['a3', 'A3 landscape'], ['tabloid', 'Tabloid landscape']]),
      sel('signature', 'Sheets per signature', '0', [['0', 'All in one booklet'], ['2', '2 sheets (8 pages)'], ['3', '3 sheets (12 pages)'], ['4', '4 sheets (16 pages)'], ['5', '5 sheets (20 pages)'], ['8', '8 sheets (32 pages)']]),
      tog('cover', 'Keep the last page on the back cover', true),
    ],
    action: () => 'Make booklet',
    note: 'Print on both sides and flip on the short edge. Creep for thick booklets is not adjusted.',
    run: async ([file], o, progress) => {
      const { openPdf, booklet } = await pdfLib();
      const src = await openPdf(await file.arrayBuffer(), file.name);
      const { doc, plan, sheetSize } = await booklet(src, { sheet: String(o.sheet), signature: Number(o.signature), backCover: !!o.cover }, (f) => progress(f * 0.9));
      const bytes = await doc.save();
      const mm = (pt: number) => Math.round(pt / (72 / 25.4));
      const sigs = plan.signatures;
      return {
        outputs: [{ blob: asBlob(bytes as BlobPart, MIME.pdf), name: renamed(file, 'pdf', 'booklet') }],
        info: {
          tone: 'success',
          note: `${plan.sheets.length} ${plan.sheets.length === 1 ? 'sheet' : 'sheets'} of paper, printed on both sides.`,
          rows: [
            ['Print on', `Both sides, flip on short edge`],
            ['Paper', `${mm(sheetSize[0])} × ${mm(sheetSize[1])} mm, landscape`],
            ['Scale', 'Actual size (100%), not "fit to page"'],
            ['Pages', `${src.getPageCount()} + ${plan.blanks} blank = ${plan.total}`],
            ['Signatures', sigs === 1 ? '1: fold the whole stack in half' : `${sigs}: fold each in half, then stack them in order`],
            ['Then', 'Staple along the fold'],
          ],
        },
      };
    },
  }),

  'word-to-pdf': () => ({
    mode: 'each', accept: ACCEPT.DOCX.types, acceptLabel: ACCEPT.DOCX.label,
    options: [
      sel('size', 'Page size', 'a4', PAPER),
      seg('margin', 'Margins', '20', [['12', 'Narrow'], ['20', 'Normal'], ['28', 'Wide']]),
      seg('family', 'Font', 'serif', [['serif', 'Serif'], ['sans', 'Sans serif'], ['mono', 'Monospace']]),
      sel('font', 'Text size', '11', [['10', '10 pt'], ['11', '11 pt'], ['12', '12 pt'], ['14', '14 pt']]),
      tog('numbers', 'Page numbers', true),
    ],
    action: (n) => (n > 1 ? `Convert ${n} files` : 'Convert to PDF'),
    note: 'Complex layout is simplified: headings, paragraphs, lists, tables and links are kept; images, columns, text boxes and exact fonts are not.',
    run: async (file, o, progress) => {
      const { docxToHtmlBody } = await import('../docs');
      const { htmlToBlocks, titleOf } = await import('../docmodel');
      const { blocksToPdf } = await import('../pdfwrite');
      const html = await docxToHtmlBody(file, false);
      progress(0.3);
      const blocks = await htmlToBlocks(html);
      if (!blocks.length) throw new ToolError('invalid_input', `“${file.name}” has no text to convert.`);
      progress(0.5);
      const blob = await blocksToPdf(blocks, {
        size: String(o.size), margin: Number(o.margin), fontSize: Number(o.font), family: o.family as 'serif', pageNumbers: !!o.numbers,
        title: titleOf(blocks, file.name.replace(/\.[^.]+$/, '')),
      }, (f) => progress(0.5 + f * 0.5));
      return { blob, name: renamed(file, 'pdf') };
    },
  }),

  'excel-to-pdf': () => ({
    mode: 'each', accept: ACCEPT.XLSX.types, acceptLabel: ACCEPT.XLSX.label,
    options: [
      txt('sheets', 'Sheets', '', 'All sheets, or names or numbers: 1, Costs'),
      sel('size', 'Page size', 'a4', PAPER),
      tog('landscape', 'Landscape', true),
      tog('fit', 'Fit columns to the page width', true),
      tog('header', 'Repeat the first row on every page', true),
      tog('grid', 'Gridlines', true),
      tog('names', 'Sheet names as titles', true),
      sel('font', 'Text size', '9', [['7', '7 pt'], ['8', '8 pt'], ['9', '9 pt'], ['10', '10 pt'], ['11', '11 pt']]),
    ],
    action: (n) => (n > 1 ? `Convert ${n} files` : 'Convert to PDF'),
    note: 'Cell values are printed as a plain table. Colours, merged cells, charts and pictures are not kept. Hidden rows and columns are left out.',
    run: async (file, o, progress) => {
      const { readWorkbook, plainValue, pickSheets } = await import('../sheets');
      const { cellText } = await import('./lib/pdf-more');
      const { tablesToPdf } = await pdfLib();
      const wb = await readWorkbook(file);
      progress(0.2);
      const names = wb.worksheets.map((w) => w.name);
      const spec = String(o.sheets).trim();
      const chosen = spec ? [...new Set(pickSheets(names, spec))] : names.map((_, i) => i);
      let cells = 0;
      const sheets = chosen.map((i) => {
        const ws = wb.worksheets[i];
        const cols = ws.actualColumnCount || ws.columnCount;
        const hiddenCol = new Set<number>();
        for (let c = 1; c <= cols; c++) if (ws.getColumn(c).hidden) hiddenCol.add(c);
        const rows: string[][] = [];
        ws.eachRow({ includeEmpty: true }, (row, n) => {
          if (row.hidden) return;
          const out: string[] = [];
          for (let c = 1; c <= cols; c++) if (!hiddenCol.has(c)) out.push(cellText(plainValue(row.getCell(c).value)));
          rows[n - 1] = out;
        });
        const dense = rows.filter(Boolean);
        while (dense.length && dense[dense.length - 1].every((v) => !v)) dense.pop();
        // Columns empty in every row are dropped from the right.
        let width = Math.max(0, ...dense.map((r) => r.length));
        while (width > 0 && dense.every((r) => !r[width - 1])) width--;
        cells += dense.length * width;
        return { name: ws.name, rows: dense.map((r) => r.slice(0, width)) };
      });
      if (cells > 400_000) throw new ToolError('too_large', `These sheets have about ${cells.toLocaleString('en-US')} cells. Choose fewer sheets, or split the workbook first: up to 400,000 cells can be printed at once.`);
      if (!sheets.some((s) => s.rows.length)) throw new ToolError('invalid_input', 'The chosen sheets are empty.');
      const bytes = await tablesToPdf(sheets, {
        sheet: String(o.size), landscape: !!o.landscape, fit: !!o.fit, header: !!o.header, gridlines: !!o.grid,
        fontSize: Number(o.font), names: !!o.names, marginMm: 10,
      }, (f) => progress(0.2 + f * 0.8));
      return { blob: asBlob(bytes as BlobPart, MIME.pdf), name: renamed(file, 'pdf') };
    },
  }),
};
