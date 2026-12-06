// Document and spreadsheet tools. CSV ↔ JSON are text tools (see defs/text-more.ts).
import { ACCEPT, MIME, num, plural, rng, seg, sel, tog, txt, renamed, type EachEngine, type Engine, type InspectEngine, type OptionSpec } from '../kit';
import { textToPdf } from './pdf';
import { ToolError } from '../errors';
import { extensionOf } from '@/lib/format';

const docs = () => import('../docs');
const sheets = () => import('../sheets');
const model = () => import('../docmodel');

const docxOpts: OptionSpec[] = [
  sel('font', 'Font', 'Calibri', [['Calibri', 'Calibri'], ['Arial', 'Arial'], ['Times New Roman', 'Times New Roman'], ['Georgia', 'Georgia'], ['Consolas', 'Consolas (monospace)']]),
  rng('size', 'Text size', 8, 16, 11, 'pt'),
];

/** TXT, Markdown or HTML → Word. */
function toDocx(kind: 'txt' | 'md' | 'html'): EachEngine {
  const accept = kind === 'txt' ? ACCEPT.TXT : kind === 'md' ? ACCEPT.MD : ACCEPT.HTML;
  return {
    mode: 'each', accept: accept.types, acceptLabel: accept.label, options: docxOpts,
    note: kind === 'html' ? 'Keeps headings, paragraphs, lists, links and tables. Page styling and images are not copied.' : kind === 'md' ? 'Headings, bold, italics, lists, links, code and tables become real Word formatting.' : undefined,
    action: (n) => `Convert ${plural(n, 'file')}`,
    run: async (file, o, progress) => {
      const m = await model();
      const text = await file.text();
      const blocks = kind === 'txt' ? m.textToBlocks(text) : kind === 'md' ? await m.markdownToBlocks(text) : await m.htmlToBlocks(text);
      progress(0.4);
      const blob = await (await docs()).blocksToDocx(blocks, { font: String(o.font), size: Number(o.size) }, m.titleOf(blocks, file.name));
      return { blob, name: renamed(file, 'docx') };
    },
  };
}

const sheetChoice = seg('which', 'Sheets', 'all', [['all', 'Every sheet'], ['first', 'First sheet only']]);
const delimiter = (def = ','): OptionSpec => sel('delimiter', 'Delimiter', def, [[',', 'Comma ,'], [';', 'Semicolon ; (Excel in many countries)'], ['\t', 'Tab'], ['|', 'Pipe |']]);

function inspectDocs(verb: string, accept: { types: string; label: string }, run: InspectEngine['run'], summary?: InspectEngine['summary']): InspectEngine {
  return { mode: 'inspect', accept: accept.types, acceptLabel: accept.label, options: [], action: (n) => `${verb} ${plural(n, 'document')}`, run, summary };
}

// Counts are remembered so the summary can add them up.
const wordTotals = new WeakMap<File, number>();
const pageTotals = new WeakMap<File, { count: number; unit: string }>();

export const DOC_ENGINES: Record<string, () => Engine> = {
  'txt-to-pdf': () => textToPdf('txt'),
  'markdown-to-pdf': () => textToPdf('md'),
  'txt-to-docx': () => toDocx('txt'),
  'markdown-to-docx': () => toDocx('md'),
  'html-to-docx': () => toDocx('html'),

  'docx-to-txt': () => ({
    mode: 'each', accept: ACCEPT.DOCX.types, acceptLabel: ACCEPT.DOCX.label, options: [],
    action: (n) => `Convert ${plural(n, 'document')}`,
    run: async (file, _o, progress) => { progress(0.3); return { blob: new Blob([`${await (await docs()).docxToText(file)}\n`], { type: MIME.txt }), name: renamed(file, 'txt') }; },
  }),

  'docx-to-html': () => ({
    mode: 'each', accept: ACCEPT.DOCX.types, acceptLabel: ACCEPT.DOCX.label,
    options: [tog('images', 'Include images (inside the HTML file)', true), tog('page', 'Full web page (not just the content)', true)],
    note: 'Keeps headings, lists, tables, links and bold or italic text. The exact page layout is not kept.',
    action: (n) => `Convert ${plural(n, 'document')}`,
    run: async (file, o, progress) => {
      const d = await docs();
      progress(0.3);
      const body = await d.docxToHtmlBody(file, Boolean(o.images));
      return { blob: new Blob([o.page ? d.htmlPage(file.name.replace(/\.docx$/i, ''), body) : body], { type: MIME.html }), name: renamed(file, 'html') };
    },
  }),

  'docx-to-markdown': () => ({
    mode: 'each', accept: ACCEPT.DOCX.types, acceptLabel: ACCEPT.DOCX.label, options: [],
    note: 'Keeps headings, lists, tables, links and bold or italic text. Images are left out.',
    action: (n) => `Convert ${plural(n, 'document')}`,
    run: async (file, _o, progress) => {
      progress(0.3);
      const html = await (await docs()).docxToHtmlBody(file, false);
      const md = await (await model()).htmlToMarkdown(html);
      return { blob: new Blob([`${md.trim()}\n`], { type: MIME.md }), name: renamed(file, 'md') };
    },
  }),

  'excel-to-csv': () => ({
    mode: 'expand', accept: ACCEPT.XLSX.types, acceptLabel: ACCEPT.XLSX.label, options: [sheetChoice, delimiter()],
    note: 'Formulas are saved as their results. Each sheet becomes its own CSV file.',
    action: (n) => `Convert ${plural(n, 'workbook')}`,
    run: async (file, o, progress) => { progress(0.3); return (await sheets()).excelToCsv(file, { which: o.which as 'all', delimiter: String(o.delimiter) }); },
  }),

  'csv-to-excel': () => ({
    mode: 'each', accept: ACCEPT.CSV.types, acceptLabel: ACCEPT.CSV.label,
    options: [sel('delimiter', 'Delimiter', 'auto', [['auto', 'Detect automatically'], [',', 'Comma ,'], [';', 'Semicolon ;'], ['\t', 'Tab'], ['|', 'Pipe |']]), tog('types', 'Turn numbers into real numbers', true), tog('header', 'First row is a header (bold and frozen)', true)],
    action: (n) => `Convert ${plural(n, 'file')}`,
    run: async (file, o, progress) => { progress(0.3); return (await sheets()).csvToExcel(file, { delimiter: String(o.delimiter), types: Boolean(o.types), header: Boolean(o.header) }); },
  }),

  'excel-to-json': () => ({
    mode: 'each', accept: ACCEPT.XLSX.types, acceptLabel: ACCEPT.XLSX.label,
    options: [sheetChoice, tog('header', 'Use the first row as names', true), seg('indent', 'Indent', '2', [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tab']])],
    action: (n) => `Convert ${plural(n, 'workbook')}`,
    run: async (file, o, progress) => { progress(0.3); return (await sheets()).excelToJson(file, { which: o.which as 'all', header: Boolean(o.header), indent: String(o.indent) }); },
  }),

  'json-to-excel': () => ({
    mode: 'each', accept: ACCEPT.JSON.types, acceptLabel: ACCEPT.JSON.label, options: [],
    note: 'A list of objects becomes rows; nested values become columns like address.city. An object of lists becomes one sheet per list.',
    action: (n) => `Convert ${plural(n, 'file')}`,
    run: async (file, _o, progress) => { progress(0.3); return (await sheets()).jsonToExcel(file); },
  }),

  'excel-sheet-merger': () => ({
    mode: 'combine', minFiles: 2, accept: ACCEPT.XLSX.types, acceptLabel: ACCEPT.XLSX.label,
    options: [seg('mode', 'Combine as', 'sheets', [['sheets', 'Separate sheets'], ['stack', 'One sheet, rows stacked']])],
    note: 'Separate sheets keeps each sheet with its formatting. One sheet adds all rows under one header.',
    action: (n) => `Merge ${plural(n, 'workbook')}`,
    run: async (files, o, progress) => (await sheets()).mergeWorkbooks(files, { mode: o.mode as 'sheets' }, progress),
  }),

  'excel-sheet-extractor': () => ({
    mode: 'expand', accept: ACCEPT.XLSX.types, acceptLabel: ACCEPT.XLSX.label,
    options: [txt('sheets', 'Sheets to keep (names or numbers)', '1', 'Sales, 3'), seg('each', 'Save as', 'one', [['one', 'One workbook'], ['each', 'A workbook per sheet']])],
    note: 'The list shows the sheets in the first workbook. Delete the ones you do not want.',
    prefill: async (file) => ({ sheets: (await (await sheets()).sheetNames(file)).join(', ') }),
    action: (n) => `Extract sheets from ${plural(n, 'workbook')}`,
    run: async (file, o, progress) => { progress(0.3); return (await sheets()).extractSheets(file, { sheets: String(o.sheets), each: o.each === 'each' }); },
  }),

  'csv-merger': () => ({
    mode: 'combine', minFiles: 2, accept: ACCEPT.CSV.types, acceptLabel: ACCEPT.CSV.label,
    options: [tog('header', 'Files have a header row', true), tog('addSource', 'Add a column with the file name', false)],
    note: 'With header rows, columns are matched by name, so their order may differ between files.',
    action: (n) => `Merge ${plural(n, 'file')}`,
    run: async (files, o, progress) => { progress(0.3); return (await sheets()).mergeCsv(files, { header: Boolean(o.header), addSource: Boolean(o.addSource) }); },
  }),

  'csv-splitter': () => ({
    mode: 'expand', accept: ACCEPT.CSV.types, acceptLabel: ACCEPT.CSV.label,
    options: [
      seg('by', 'Split by', 'rows', [['rows', 'Rows per file'], ['parts', 'Number of files']]),
      num('rows', 'Rows per file', 1, 10_000_000, 1000, '', (o) => o.by === 'rows'),
      num('parts', 'Number of files', 2, 1000, 4, '', (o) => o.by === 'parts'),
      tog('header', 'Repeat the header row in every file', true),
    ],
    action: (n) => `Split ${plural(n, 'file')}`,
    run: async (file, o, progress) => { progress(0.3); return (await sheets()).splitCsv(file, { by: o.by as 'rows', rows: Number(o.rows), parts: Number(o.parts), header: Boolean(o.header) }); },
  }),

  'document-word-counter': () => inspectDocs('Count words in', ACCEPT.DOCS, async (file, _o, progress) => {
    progress(0.3);
    const d = await docs();
    const { text, pages } = await d.documentText(file);
    const c = d.documentCounts(text);
    wordTotals.set(file, c.words);
    const rows: [string, string][] = [
      ['Words', c.words.toLocaleString('en')], ['Characters', c.chars.toLocaleString('en')], ['Characters without spaces', c.noSpace.toLocaleString('en')],
      ['Sentences', c.sentences.toLocaleString('en')], ['Paragraphs', c.paragraphs.toLocaleString('en')],
      ['Reading time', d.readingTime(c.words, 238)], ['Speaking time', d.readingTime(c.words, 140)],
    ];
    if (pages) rows.push(['Pages', String(pages)]);
    if (!c.words && extensionOf(file.name) === 'pdf') return { tone: 'warning', note: 'No text found. This PDF may be a scan: run PDF OCR first.', rows };
    return { rows };
  }, (files) => `${plural(files.length, 'document')}: ${files.reduce((s, f) => s + (wordTotals.get(f) ?? 0), 0).toLocaleString('en')} words in total.`),

  'document-page-counter': () => inspectDocs('Count pages in', { types: '.pdf,application/pdf,.docx,.pptx,.xlsx', label: 'PDF · DOCX · PPTX · XLSX' }, async (file) => {
    const ext = extensionOf(file.name);
    if (ext === 'pdf' || file.type === 'application/pdf') {
      const { PDFDocument } = await import('pdf-lib');
      let count: number;
      try { count = (await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true, updateMetadata: false })).getPageCount(); }
      catch { count = (await (await import('../pdfjs')).pdfStats(file)).pages; }
      pageTotals.set(file, { count, unit: 'page' });
      return { rows: [['Pages', String(count)]] };
    }
    const r = await (await docs()).officePageCount(file);
    if (!r) throw new ToolError('unsupported_format', 'This document does not store a page count. Open it in Word once and save it, or export it as PDF.');
    pageTotals.set(file, r);
    return { rows: [[r.unit === 'page' ? 'Pages' : r.unit === 'slide' ? 'Slides' : 'Sheets', String(r.count)]], note: r.unit === 'page' ? 'The page count Word saved last time; it can differ on another computer.' : undefined };
  }, (files) => {
    const pages = files.reduce((s, f) => s + (pageTotals.get(f)?.unit === 'page' ? pageTotals.get(f)!.count : 0), 0);
    return `${plural(files.length, 'document')}: ${pages.toLocaleString('en')} pages in total.`;
  }),

  'document-metadata-viewer': () => inspectDocs('Read', ACCEPT.OFFICE, async (file) => {
    if (extensionOf(file.name) === 'pdf' || file.type === 'application/pdf') {
      const { readPdfInfo } = await import('../pdfedit');
      const i = await readPdfInfo(file);
      const date = (d?: Date) => (d ? d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '');
      const rows = ([['Title', i.title], ['Author', i.author], ['Subject', i.subject], ['Keywords', i.keywords], ['Created with', i.creator], ['Produced by', i.producer], ['Created', date(i.created)], ['Modified', date(i.modified)], ['Pages', String(i.pages)], ['Password-protected', i.encrypted ? 'Yes' : 'No']] as [string, string][]).filter(([, v]) => v);
      const personal = Boolean(i.author);
      return { rows, tone: personal ? 'warning' : 'success', note: personal ? 'This PDF names its author. Remove the metadata before sharing it publicly.' : 'No author name found.' };
    }
    return (await docs()).officeMetadata(file);
  }),

  'document-metadata-remover': () => ({
    mode: 'each', accept: ACCEPT.OFFICE.types, acceptLabel: ACCEPT.OFFICE.label, options: [],
    note: 'Removes author names, company, editing time, dates and custom properties. The content itself is not changed.',
    action: (n) => `Clean ${plural(n, 'document')}`,
    run: async (file, _o, progress) => {
      progress(0.3);
      if (extensionOf(file.name) === 'pdf' || file.type === 'application/pdf') return { blob: await (await import('../pdfedit')).stripPdfMetadata(file), name: file.name };
      const d = await docs();
      if (!d.isOffice(file)) throw new ToolError('unsupported_format', 'Choose a PDF, DOCX, XLSX or PPTX file.');
      return { blob: await d.stripOfficeMetadata(file), name: file.name };
    },
  }),
};
