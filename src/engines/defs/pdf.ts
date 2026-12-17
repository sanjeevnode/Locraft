// PDF tools added in Milestone 3 (the PDF editor, signer, redactor and form filler live in components/custom).
import { ACCEPT, area, col, num, plural, rng, seg, sel, tog, txt, renamed, type EachEngine, type Engine, type Options, type OptionSpec, type Output } from '../kit';
import { ToolError } from '../errors';

const edit = () => import('../pdfedit');
const pdfjs = () => import('../pdfjs');

function pdfTool(verb: string, options: OptionSpec[], make: (file: File, o: Options, progress: (f: number) => void) => Promise<Blob | Output>, suffix: string, extra: Partial<EachEngine> = {}): EachEngine {
  return {
    mode: 'each', accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label, options,
    action: (n) => `${verb} ${plural(n, 'PDF')}`,
    run: async (file, o, progress) => {
      progress(0.1);
      const r = await make(file, o, progress);
      return r instanceof Blob ? { blob: r, name: renamed(file, 'pdf', suffix) } : r;
    },
    ...extra,
  };
}

const pagesOpt = (def = 'all') => txt('pages', 'Pages (all, or 1-3, 5)', def, 'all');
const SPOTS: [string, string][] = [['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-center', 'Top centre'], ['top-right', 'Top right'], ['top-left', 'Top left']];
const ALIGN: [string, string][] = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
const PAPER_CHOICES: [string, string][] = [['a4', 'A4 (210 × 297 mm)'], ['letter', 'US Letter (8.5 × 11 in)'], ['legal', 'US Legal (8.5 × 14 in)'], ['a3', 'A3 (297 × 420 mm)'], ['a5', 'A5 (148 × 210 mm)'], ['tabloid', 'Tabloid (11 × 17 in)']];
const layoutOpts: OptionSpec[] = [
  sel('size', 'Page size', 'a4', PAPER_CHOICES),
  seg('family', 'Font', 'sans', [['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']]),
  rng('fontSize', 'Text size', 8, 16, 11, 'pt'),
  rng('margin', 'Margins', 10, 40, 20, 'mm'),
  tog('pageNumbers', 'Number the pages', true),
];
const layoutOf = (o: Options) => ({ size: String(o.size), family: o.family as 'sans', fontSize: Number(o.fontSize), margin: Number(o.margin), pageNumbers: Boolean(o.pageNumbers) });

/** Text-like files (TXT, Markdown, HTML) laid out as a PDF. */
export function textToPdf(kind: 'txt' | 'md' | 'html'): EachEngine {
  const accept = kind === 'txt' ? ACCEPT.TXT : kind === 'md' ? ACCEPT.MD : ACCEPT.HTML;
  return {
    mode: 'each', accept: accept.types, acceptLabel: accept.label,
    options: kind === 'txt' ? layoutOpts.map((s) => (s.id === 'family' ? { ...s, default: 'mono' } as OptionSpec : s)) : layoutOpts,
    note: kind === 'html' ? 'Keeps headings, paragraphs, lists, links and tables with simple styling. Page designs, colours and images are not copied.' : 'Text in Latin alphabets prints as typed; other scripts are not supported by the built-in PDF fonts yet.',
    action: (n) => `Convert ${plural(n, 'file')}`,
    run: async (file, o, progress) => {
      const model = await import('../docmodel');
      const text = await file.text();
      const blocks = kind === 'txt' ? model.textToBlocks(text) : kind === 'md' ? await model.markdownToBlocks(text) : await model.htmlToBlocks(text);
      progress(0.3);
      const { blocksToPdf } = await import('../pdfwrite');
      const htmlTitle = kind === 'html' ? /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim() : undefined;
      return { blob: await blocksToPdf(blocks, { ...layoutOf(o), title: htmlTitle || model.titleOf(blocks, file.name) }, progress), name: renamed(file, 'pdf') };
    },
  };
}

export const PDF_ENGINES: Record<string, () => Engine> = {
  'html-to-pdf': () => textToPdf('html'),

  'pdf-to-word': () => ({
    mode: 'each', accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label,
    options: [tog('pageBreaks', 'Start each PDF page on a new page', true), tog('pictures', 'Keep pictures', true)],
    note: 'Text, tables and pictures come across, set out again for Word, so the pages will not match the PDF line for line. Charts and drawings made of lines are left out. Scanned PDFs have no text, so run PDF OCR first.',
    action: (n) => `Convert ${plural(n, 'PDF')}`,
    run: async (file, o, progress) => ({ blob: await (await import('../pdfword')).pdfToDocx(file, { pageBreaks: Boolean(o.pageBreaks), pictures: o.pictures !== false }, progress), name: renamed(file, 'docx') }),
  }),

  'pdf-page-number-generator': () => pdfTool('Number', [
    sel('spot', 'Position', 'bottom-center', SPOTS),
    sel('format', 'Format', '{n}', [['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 9'], ['{n} / {total}', '1 / 9'], ['- {n} -', '- 1 -']]),
    num('start', 'Start at', 0, 9999, 1),
    rng('size', 'Text size', 6, 24, 10, 'pt'),
    rng('margin', 'Distance from edge', 5, 40, 12, 'mm'),
    tog('skipFirst', 'Leave the first page unnumbered', false),
    pagesOpt(),
  ], async (file, o) => (await edit()).addPageNumbers(file, { spot: o.spot as 'bottom-center', format: String(o.format), start: Number(o.start), size: Number(o.size), margin: Number(o.margin), skipFirst: Boolean(o.skipFirst), pages: String(o.pages) }), 'numbered'),

  'pdf-watermark-tool': () => pdfTool('Watermark', [
    txt('text', 'Watermark text', 'CONFIDENTIAL', 'DRAFT'),
    seg('layout', 'Layout', 'center', [['center', 'Once, centred'], ['tile', 'Repeated']]),
    rng('size', 'Text size', 12, 160, 64, 'pt'),
    rng('opacity', 'Opacity', 5, 100, 20, '%'),
    seg('angle', 'Angle', '45', [['0', 'Level'], ['45', 'Diagonal']]),
    col('color', 'Colour', '#d22d2d'),
    pagesOpt(),
  ], async (file, o) => (await edit()).addWatermark(file, { text: String(o.text), size: Number(o.size), opacity: Number(o.opacity), color: String(o.color), angle: Number(o.angle), layout: o.layout as 'center', pages: String(o.pages) }), 'watermarked'),

  'pdf-header-and-footer-editor': () => pdfTool('Add header and footer to', [
    txt('header', 'Header', '{file}', 'Leave empty for none'),
    seg('headerAlign', 'Header position', 'left', ALIGN),
    txt('footer', 'Footer', 'Page {page} of {pages}', 'Leave empty for none'),
    seg('footerAlign', 'Footer position', 'right', ALIGN),
    rng('size', 'Text size', 6, 18, 9, 'pt'),
    rng('margin', 'Distance from edge', 5, 30, 10, 'mm'),
    tog('skipFirst', 'Skip the first page', false),
  ], async (file, o) => (await edit()).addHeaderFooter(file, { header: String(o.header), headerAlign: String(o.headerAlign), footer: String(o.footer), footerAlign: String(o.footerAlign), size: Number(o.size), margin: Number(o.margin), skipFirst: Boolean(o.skipFirst) }), 'header-footer', {
    note: 'You can use {page}, {pages}, {date} and {file} in the text.',
  }),

  'pdf-page-cropper': () => pdfTool('Crop', [
    seg('mode', 'Crop', 'auto', [['auto', 'Trim white margins'], ['margins', 'Set margins']]),
    rng('padding', 'Keep a border of', 0, 20, 4, 'mm', 1, (o) => o.mode === 'auto'),
    num('top', 'Top', 0, 200, 10, 'mm', (o) => o.mode === 'margins'),
    num('right', 'Right', 0, 200, 10, 'mm', (o) => o.mode === 'margins'),
    num('bottom', 'Bottom', 0, 200, 10, 'mm', (o) => o.mode === 'margins'),
    num('left', 'Left', 0, 200, 10, 'mm', (o) => o.mode === 'margins'),
    pagesOpt(),
  ], async (file, o, progress) => {
    const e = await edit();
    if (o.mode === 'margins') return e.cropPages(file, { pages: String(o.pages), margins: [Number(o.top), Number(o.right), Number(o.bottom), Number(o.left)] });
    const { parsePages } = await import('../pages');
    const { readPdfInfo } = e;
    const count = (await readPdfInfo(file)).pages;
    const boxes = await (await pdfjs()).contentBoxes(file, new Set(parsePages(String(o.pages) || 'all', count)), Number(o.padding) * (72 / 25.4), (f) => progress(f * 0.8));
    return e.cropPages(file, { pages: String(o.pages), boxes });
  }, 'cropped'),

  'pdf-page-duplicator': () => pdfTool('Duplicate pages in', [
    txt('pages', 'Pages to duplicate', '1', '1, 3-4'),
    num('copies', 'Copies of each', 1, 20, 1),
    seg('where', 'Put copies', 'after', [['after', 'Right after the page'], ['end', 'At the end']]),
  ], async (file, o) => (await edit()).duplicatePages(file, { pages: String(o.pages), copies: Number(o.copies), where: o.where as 'after' }), 'duplicated'),

  'pdf-page-size-converter': () => pdfTool('Resize', [
    sel('size', 'New page size', 'a4', PAPER_CHOICES),
    seg('orientation', 'Orientation', 'auto', [['auto', 'Match each page'], ['portrait', 'Portrait'], ['landscape', 'Landscape']]),
    seg('fit', 'Content', 'fit', [['fit', 'Scale to fit'], ['none', 'Keep size, centre']]),
    rng('margin', 'Margin', 0, 30, 0, 'mm'),
  ], async (file, o, progress) => (await edit()).resizePages(file, { size: String(o.size), orientation: o.orientation as 'auto', fit: o.fit as 'fit', margin: Number(o.margin) }, progress), 'resized'),

  'pdf-metadata-editor': () => pdfTool('Save', [
    txt('title', 'Title', ''), txt('author', 'Author', ''), txt('subject', 'Subject', ''), txt('keywords', 'Keywords', '', 'comma, separated'), txt('creator', 'Created with', ''),
    tog('clearOthers', 'Also remove hidden XMP metadata', false),
  ], async (file, o) => (await edit()).writePdfInfo(file, { title: String(o.title), author: String(o.author), subject: String(o.subject), keywords: String(o.keywords), creator: String(o.creator), clearOthers: Boolean(o.clearOthers) }), 'edited', {
    note: 'The fields show what the first PDF has now. Empty fields are removed.',
    prefill: async (file) => {
      const i = await (await edit()).readPdfInfo(file);
      return { title: i.title, author: i.author, subject: i.subject, keywords: i.keywords, creator: i.creator };
    },
    action: (n) => `Save ${plural(n, 'PDF')}`,
  }),

  'pdf-bookmark-editor': () => pdfTool('Save bookmarks in', [
    area('bookmarks', 'Bookmarks: one per line, "Title | page". Indent with two spaces to nest.', '', 'Introduction | 1\nChapter 1 | 2\n  Part A | 3', 10, true),
  ], async (file, o) => (await edit()).writeBookmarks(file, String(o.bookmarks)), 'bookmarked', {
    note: 'The list shows the first PDF\'s current bookmarks. Leave it empty to remove them all.',
    prefill: async (file) => {
      const list = await (await pdfjs()).readOutline(file);
      return { bookmarks: list.length ? (await edit()).formatBookmarks(list) : '' };
    },
  }),

  'pdf-comparison-tool': () => ({
    mode: 'combine', minFiles: 2, maxFiles: 2, accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label, options: [],
    note: 'Add the original first, then the changed version. You get a list of changed words and pictures of pages that look different.',
    action: () => 'Compare the PDFs',
    run: async (files, _o, progress) => (await pdfjs()).comparePdfs(files[0], files[1], progress),
  }),

  'pdf-compressor': () => pdfTool('Compress', [
    seg('level', 'Compression', 'balanced', [['light', 'Light'], ['balanced', 'Balanced'], ['strong', 'Strong'], ['scan', 'Smallest']]),
  ], async (file, o, progress) => {
    if (o.level === 'scan') {
      const blob = await (await pdfjs()).rasterizePdf(file, { scale: 1.5, gray: false, quality: 0.6 }, progress);
      return blob.size < file.size ? blob : file;
    }
    return (await (await edit()).compressPdf(file, o.level as 'balanced', progress)).blob;
  }, 'compressed', {
    note: 'Light, Balanced and Strong shrink the photos inside and keep text selectable. Smallest turns every page into a picture: best for scans, but text can no longer be selected. If a PDF cannot get smaller, you get the original back.',
  }),

  'pdf-password-protector': () => pdfTool('Lock', [
    txt('password', 'Password to open', '', 'At least 6 characters is best'),
    tog('print', 'Allow printing', true),
    tog('copy', 'Allow copying text', true),
    tog('edit', 'Allow editing and comments', false),
    txt('owner', 'Owner password (optional)', '', 'Needed to change the permissions'),
  ], async (file, o) => (await edit()).protectPdf(file, { password: String(o.password), owner: String(o.owner), print: Boolean(o.print), copy: Boolean(o.copy), edit: Boolean(o.edit) }), 'locked', {
    note: 'Uses AES-256 encryption. Keep the password safe: it cannot be recovered.',
  }),

  'pdf-password-remover': () => pdfTool('Unlock', [txt('password', 'Current password', '', 'The password you open it with')],
    async (file, o) => (await edit()).unlockPdf(file, String(o.password)), 'unlocked', {
      note: 'Only works when you know the password. The saved copy opens without one.',
    }),

  'pdf-ocr': () => pdfTool('Make searchable', [tog('skipText', 'Skip pages that already have text', true)],
    async (file, o, progress) => (await pdfjs()).ocrPdf(file, { skipText: Boolean(o.skipText) }, progress), 'searchable', {
      note: 'Reads English text and adds an invisible text layer, so you can search and copy. Pages look exactly the same. The first time, the reading engine (about 6 MB) loads from Locraft.',
      action: (n) => `Make ${plural(n, 'PDF')} searchable`,
    }),

  'pdf-repair-tool': () => pdfTool('Repair', [], async (file, _o, progress) => (await (await edit()).repairPdf(file, progress)).blob, 'repaired', {
    note: 'Rebuilds the file structure. If a file is badly damaged, pages that can still be seen are saved as pictures.',
  }),

  'pdf-flattening-tool': () => pdfTool('Flatten', [tog('forms', 'Form fields', true), tog('annotations', 'Comments, highlights and stamps', true)],
    async (file, o) => {
      if (!o.forms && !o.annotations) throw new ToolError('invalid_input', 'Choose what to flatten.');
      return (await (await edit()).flattenPdf(file, { forms: Boolean(o.forms), annotations: Boolean(o.annotations) })).blob;
    }, 'flattened', { note: 'Filled-in fields and comments become part of the page, so they cannot be changed. Links keep working.' }),

  'pdf-grayscale-converter': () => pdfTool('Convert', [seg('dpi', 'Quality', '2', [['1.5', 'Smaller file'], ['2', 'Normal'], ['3', 'Sharp']])],
    async (file, o, progress) => (await pdfjs()).rasterizePdf(file, { scale: Number(o.dpi), gray: true, quality: 0.85 }, progress), 'grayscale', {
      note: 'Pages are redrawn in shades of grey as pictures, so text can no longer be selected.',
    }),

  'pdf-image-extractor': () => ({
    mode: 'expand', accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label,
    options: [seg('format', 'Save as', 'png', [['png', 'PNG'], ['jpg', 'JPG']]), seg('minSize', 'Skip images smaller than', '32', [['1', 'Keep all'], ['32', '32 px'], ['100', '100 px']])],
    action: (n) => `Extract images from ${plural(n, 'PDF')}`,
    run: async (file, o, progress) => (await pdfjs()).extractImages(file, { format: o.format as 'png', minSize: Number(o.minSize) }, progress),
  }),

  'pdf-attachment-extractor': () => ({
    mode: 'expand', accept: ACCEPT.PDF.types, acceptLabel: ACCEPT.PDF.label, options: [],
    note: 'Attached files are saved exactly as they are. Only open files you trust.',
    action: (n) => `Extract attachments from ${plural(n, 'PDF')}`,
    run: async (file, _o, progress) => { progress(0.3); return (await pdfjs()).extractAttachments(file); },
  }),
};
