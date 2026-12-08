// Which engine runs each working tool, what it accepts, and the settings it shows.
import type { OutputType } from './image';
import { baseName, extensionOf, formatBytes } from '@/lib/format';
import { ToolError } from './errors';
import { ACCEPT, plural, secret, seg, type Engine, type EachEngine, type ExpandEngine, type InspectEngine, type Options, type OptionSpec } from './kit';
import { IMAGE_ENGINES } from './defs/image';
import { PDF_ENGINES } from './defs/pdf';
import { DOC_ENGINES } from './defs/docs';
import { MORE_ENGINES } from './defs/more';

export * from './kit';

const image = () => import('./image');

const quality = (def: number, when?: (o: Options) => boolean): OptionSpec =>
  ({ kind: 'range', id: 'quality', label: 'Quality', min: 40, max: 100, step: 1, default: def, suffix: '%', when });
const svgScale: OptionSpec = { kind: 'segmented', id: 'scale', label: 'Size', default: '2', choices: [{ value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '4', label: '4×' }] };

/** Conversions that need a dedicated decoder (HEIC, TIFF). */
function convertWith(from: 'HEIC' | 'TIFF', to: OutputType): EachEngine {
  const lossy = to !== 'image/png';
  return {
    mode: 'each',
    accept: ACCEPT[from].types,
    acceptLabel: ACCEPT[from].label,
    options: lossy ? [quality(90)] : [],
    action: (n) => `Convert ${plural(n, 'file')}`,
    run: async (file, o, progress) => {
      const { convertHeic, convertTiff } = await import('./formats');
      const { outputName } = await image();
      progress(0.2);
      const q = lossy ? Number(o.quality) / 100 : undefined;
      const blob = from === 'HEIC' ? await convertHeic(file, to, q) : await convertTiff(file, to, q);
      return { blob, name: outputName(file, to) };
    },
  };
}

function convert(from: keyof typeof ACCEPT, to: OutputType): EachEngine {
  const lossy = to !== 'image/png';
  const isSvg = from === 'SVG';
  return {
    mode: 'each',
    accept: ACCEPT[from].types,
    acceptLabel: ACCEPT[from].label,
    options: [...(isSvg ? [svgScale] : []), ...(lossy ? [quality(to === 'image/jpeg' ? 90 : 85)] : [])],
    action: (n) => `Convert ${plural(n, 'file')}`,
    run: async (file, o, progress) => {
      const { processImage, outputName } = await image();
      progress(0.3);
      const blob = await processImage(file, { type: to, quality: lossy ? Number(o.quality) / 100 : undefined, svgScale: isSvg ? Number(o.scale) : 1 });
      return { blob, name: outputName(file, to) };
    },
  };
}

function edit(action: string, options: OptionSpec[], draw: (o: Options, w: number, h: number) => Record<string, unknown>): EachEngine {
  return {
    mode: 'each',
    accept: ACCEPT.IMAGES.types,
    acceptLabel: ACCEPT.IMAGES.label,
    options,
    action: (n) => `${action} ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const { decodeImage, processImage, sameFormat, outputName } = await image();
      const probe = await decodeImage(file);
      const { width, height } = probe;
      probe.close();
      progress(0.3);
      const type = sameFormat(file);
      const blob = await processImage(file, { type, quality: type === 'image/png' ? undefined : 0.92, ...draw(o, width, height) });
      return { blob, name: outputName(file, type) };
    },
  };
}

const pagesOpt = (label: string, def: string, placeholder: string): OptionSpec => ({ kind: 'text', id: 'pages', label, default: def, placeholder });

function pdfEach(verb: string, options: OptionSpec[], make: (file: File, o: Options) => Promise<Blob>, suffix: string): EachEngine {
  return {
    mode: 'each',
    accept: ACCEPT.PDF.types,
    acceptLabel: ACCEPT.PDF.label,
    options,
    action: (n) => `${verb} ${plural(n, 'PDF')}`,
    run: async (file, o, progress) => {
      progress(0.3);
      return { blob: await make(file, o), name: `${baseName(file.name)}-${suffix}.pdf` };
    },
  };
}

function pdfRender(type: OutputType): ExpandEngine {
  return {
    mode: 'expand',
    accept: ACCEPT.PDF.types,
    acceptLabel: ACCEPT.PDF.label,
    options: [{ kind: 'segmented', id: 'scale', label: 'Resolution', default: '2', choices: [{ value: '1', label: '72 dpi' }, { value: '2', label: '144 dpi' }, { value: '3', label: '216 dpi' }] }],
    action: (n) => `Convert ${plural(n, 'PDF')}`,
    run: async (file, o, progress) => (await import('./pdfjs')).renderPdf(file, type, Number(o.scale), progress),
  };
}

const files_ = () => import('./files');
const levelOpt: OptionSpec = { kind: 'segmented', id: 'level', label: 'Compression', default: '6', choices: [{ value: '1', label: 'Fast' }, { value: '6', label: 'Normal' }, { value: '9', label: 'Smallest' }] };
function decimalSize(n: number) {
  const u = ['bytes', 'kB', 'MB', 'GB', 'TB'];
  let v = n, i = 0;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return i ? `${v >= 100 ? Math.round(v) : v.toFixed(2)} ${u[i]}` : `${n} bytes`;
}
function detector(kind: 'mime' | 'format'): InspectEngine {
  return {
    mode: 'inspect', accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label, options: [],
    action: (n) => `Check ${plural(n, 'file')}`,
    run: async (file) => {
      const { detectFile, mimeForExtension } = await files_();
      const d = await detectFile(file);
      const ext = extensionOf(file.name);
      const expectedMime = mimeForExtension(file.name);
      if (!d) return { tone: 'warning', note: 'Unknown binary format: no known signature was found.', rows: [['Your file extension', ext ? `.${ext}` : '(none)'], ['Browser reports', file.type || '(nothing)']] };
      const sameExt = !ext || d.ext === ext || (d.ext === 'jpg' && ext === 'jpeg') || (d.ext === 'tiff' && ext === 'tif') || (d.ext === 'txt' && !expectedMime.startsWith('image/') && !expectedMime.startsWith('application/pdf'));
      const rows: [string, string][] = kind === 'mime'
        ? [['MIME type (from content)', d.mime], ['Detected as', d.name], ['Extension suggests', expectedMime || '(unknown extension)'], ['Browser reports', file.type || '(nothing)']]
        : [['Format', d.name], ['Usual extension', d.ext ? `.${d.ext}` : '(none)'], ['Your file extension', ext ? `.${ext}` : '(none)'], ['MIME type', d.mime]];
      return sameExt ? { tone: 'success', note: `This is a ${d.name}.`, rows } : { tone: 'warning', note: `The name says .${ext}, but the content is a ${d.name}.`, rows };
    },
  };
}

const BASE_ENGINES: Record<string, () => Engine> = {
  'jpg-to-png': () => convert('JPG', 'image/png'),
  'png-to-jpg': () => convert('PNG', 'image/jpeg'),
  'jpg-to-webp': () => convert('JPG', 'image/webp'),
  'png-to-webp': () => convert('PNG', 'image/webp'),
  'webp-to-jpg': () => convert('WEBP', 'image/jpeg'),
  'webp-to-png': () => convert('WEBP', 'image/png'),
  'avif-to-jpg': () => convert('AVIF', 'image/jpeg'),
  'avif-to-png': () => convert('AVIF', 'image/png'),
  'bmp-to-jpg': () => convert('BMP', 'image/jpeg'),
  'bmp-to-png': () => convert('BMP', 'image/png'),
  'gif-to-png': () => convert('GIF', 'image/png'),
  'ico-to-png': () => convert('ICO', 'image/png'),
  'svg-to-png': () => convert('SVG', 'image/png'),
  'svg-to-jpg': () => convert('SVG', 'image/jpeg'),
  'heic-to-jpg': () => convertWith('HEIC', 'image/jpeg'),
  'heic-to-png': () => convertWith('HEIC', 'image/png'),
  'tiff-to-jpg': () => convertWith('TIFF', 'image/jpeg'),
  'tiff-to-png': () => convertWith('TIFF', 'image/png'),

  'image-compressor': () => ({
    mode: 'each',
    accept: ACCEPT.IMAGES.types,
    acceptLabel: ACCEPT.IMAGES.label,
    options: [
      { kind: 'segmented', id: 'format', label: 'Save as', default: 'image/jpeg', choices: [{ value: 'image/jpeg', label: 'JPG' }, { value: 'image/webp', label: 'WebP' }] },
      quality(75),
      { kind: 'segmented', id: 'size', label: 'Size', default: 'keep', choices: [{ value: 'keep', label: 'Keep size' }, { value: 'limit', label: 'Make smaller' }] },
      { kind: 'number', id: 'maxSide', label: 'Longest side', min: 16, max: 16000, default: 2000, suffix: 'px', when: (o) => o.size === 'limit' },
    ],
    action: (n) => `Compress ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const { decodeImage, processImage, outputName } = await image();
      const probe = await decodeImage(file);
      const { width, height } = probe;
      probe.close();
      progress(0.3);
      const max = o.size === 'limit' ? Number(o.maxSide) || 0 : 0;
      const scale = max > 0 ? Math.min(1, max / Math.max(width, height)) : 1;
      const type = o.format as OutputType;
      const blob = await processImage(file, { type, quality: Number(o.quality) / 100, width: width * scale, height: height * scale });
      // Never hand back something bigger than the original in the same format.
      const sameType = file.type === type;
      if (sameType && blob.size >= file.size) return { blob: file, name: file.name };
      return { blob, name: outputName(file, type) };
    },
  }),

  'image-resizer': () => edit('Resize', [
    { kind: 'segmented', id: 'mode', label: 'Resize by', default: 'percent', choices: [{ value: 'percent', label: 'Percentage' }, { value: 'width', label: 'Width' }, { value: 'height', label: 'Height' }] },
    { kind: 'range', id: 'percent', label: 'Scale', min: 10, max: 200, step: 5, default: 50, suffix: '%', when: (o) => o.mode === 'percent' },
    { kind: 'number', id: 'width', label: 'Width', min: 1, max: 16000, default: 1280, suffix: 'px', when: (o) => o.mode === 'width' },
    { kind: 'number', id: 'height', label: 'Height', min: 1, max: 16000, default: 720, suffix: 'px', when: (o) => o.mode === 'height' },
  ], (o, w, h) => {
    const s = o.mode === 'width' ? Number(o.width) / w : o.mode === 'height' ? Number(o.height) / h : Number(o.percent) / 100;
    return { width: w * s, height: h * s };
  }),

  'image-rotator': () => edit('Rotate', [
    { kind: 'segmented', id: 'angle', label: 'Rotate', default: '90', choices: [{ value: '90', label: '90° right' }, { value: '180', label: '180°' }, { value: '270', label: '90° left' }] },
  ], (o) => ({ rotate: Number(o.angle) })),

  'image-flipper': () => edit('Flip', [
    { kind: 'segmented', id: 'direction', label: 'Flip', default: 'horizontal', choices: [{ value: 'horizontal', label: 'Horizontal' }, { value: 'vertical', label: 'Vertical' }] },
  ], (o) => ({ flip: o.direction })),

  'image-grayscale-converter': () => edit('Convert', [], () => ({ grayscale: true })),

  'image-to-pdf': () => ({
    mode: 'combine',
    minFiles: 1,
    accept: ACCEPT.IMAGES.types,
    acceptLabel: ACCEPT.IMAGES.label,
    options: [
      { kind: 'segmented', id: 'size', label: 'Page size', default: 'a4', choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }, { value: 'fit', label: 'Fit image' }] },
      { kind: 'toggle', id: 'margin', label: 'Add a margin', default: true },
    ],
    action: (n) => `Create PDF from ${plural(n, 'image')}`,
    run: async (files, o, progress) => {
      const { imagesToPdf } = await import('./pdf');
      const blob = await imagesToPdf(files, o.size as 'a4' | 'letter' | 'fit', o.margin ? 28 : 0, progress);
      return { blob, name: files.length === 1 ? `${baseName(files[0].name)}.pdf` : 'images.pdf' };
    },
  }),

  'pdf-splitter': () => ({
    mode: 'expand',
    accept: ACCEPT.PDF.types,
    acceptLabel: ACCEPT.PDF.label,
    options: [
      { kind: 'segmented', id: 'mode', label: 'Split into', default: 'every', choices: [{ value: 'every', label: 'Every page' }, { value: 'ranges', label: 'Page ranges' }] },
      { kind: 'text', id: 'ranges', label: 'Ranges (one file each)', default: '1-2, 3-', placeholder: '1-3, 4-6, 7-', when: (o) => o.mode === 'ranges' },
    ],
    action: (n) => `Split ${plural(n, 'PDF')}`,
    run: async (file, o, progress) => (await import('./pdf')).splitPdf(file, o.mode as 'every' | 'ranges', String(o.ranges), progress),
  }),
  'pdf-page-extractor': () => pdfEach('Extract pages from', [pagesOpt('Pages to keep', '1', '1-3, 5')], async (file, o) => (await import('./pdf')).extractPages(file, String(o.pages)), 'extracted'),
  'pdf-page-remover': () => pdfEach('Remove pages from', [pagesOpt('Pages to remove', '', '2, 5-7')], async (file, o) => {
    if (!String(o.pages).trim()) throw new ToolError('invalid_input', 'Type the pages to remove, for example 2, 5-7.');
    return (await import('./pdf')).removePages(file, String(o.pages));
  }, 'edited'),
  'pdf-page-rotator': () => pdfEach('Rotate', [
    { kind: 'segmented', id: 'angle', label: 'Rotate', default: '90', choices: [{ value: '90', label: '90° right' }, { value: '180', label: '180°' }, { value: '270', label: '90° left' }] },
    pagesOpt('Pages (all, or 1-3, 5)', 'all', 'all'),
  ], async (file, o) => (await import('./pdf')).rotatePages(file, Number(o.angle), String(o.pages)), 'rotated'),
  'pdf-page-reorderer': () => pdfEach('Reorder', [pagesOpt('New page order', '', '3, 1, 2 (others follow)')], async (file, o) => (await import('./pdf')).reorderPages(file, String(o.pages)), 'reordered'),
  'pdf-to-jpg': () => pdfRender('image/jpeg'),
  'pdf-to-png': () => pdfRender('image/png'),
  'pdf-to-text': () => ({
    mode: 'each',
    accept: ACCEPT.PDF.types,
    acceptLabel: ACCEPT.PDF.label,
    options: [],
    action: (n) => `Extract text from ${plural(n, 'PDF')}`,
    run: async (file, _o, progress) => {
      const text = await (await import('./pdfjs')).pdfToText(file, progress);
      return { blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), name: `${baseName(file.name)}.txt` };
    },
  }),
  'zip-creator': () => ({
    mode: 'combine', minFiles: 1, accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [levelOpt],
    action: (n) => `Create ZIP from ${plural(n, 'file')}`,
    run: async (files, o, progress) => {
      const { createZip } = await files_();
      return { blob: await createZip(files, Number(o.level), progress), name: files.length === 1 ? `${baseName(files[0].name)}.zip` : 'files.zip' };
    },
  }),
  'zip-extractor': () => ({
    mode: 'expand', accept: ACCEPT.ZIP.types, acceptLabel: ACCEPT.ZIP.label,
    options: [secret('password', 'Password', 'Only for locked ZIPs')],
    action: (n) => `Extract ${plural(n, 'archive')}`,
    run: async (file, o, progress) => {
      progress(0.1);
      // Unlocked ZIPs keep the quick path. zip.js loads only when an entry is locked.
      return (await files_()).extractZip(file, async () => {
        const password = String(o.password ?? '');
        if (!password) throw new ToolError('password_protected', 'This ZIP is locked. Type its password, then try again.');
        return (await import('./ziplock')).unlockZip(file, password, progress);
      });
    },
  }),
  'zip-password-protector': () => ({
    mode: 'combine', minFiles: 1, accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [
      secret('password', 'Password', 'Type a password', 'new-password'),
      seg('method', 'Encryption', 'aes', [['aes', 'AES-256'], ['zipcrypto', 'ZipCrypto']]),
    ],
    note: 'AES-256 is strong, but some built-in unzip tools cannot open it. 7-Zip opens both kinds. ZipCrypto opens almost everywhere, but it is weak. File names stay visible, and a lost password cannot be recovered.',
    action: (n) => `Lock ${plural(n, 'file')}`,
    run: async (files, o, progress) => {
      const password = String(o.password ?? '');
      if (!password) throw new ToolError('invalid_input', 'Type a password to lock the files with.');
      const { lockFiles } = await import('./ziplock');
      const blob = await lockFiles(files, password, o.method === 'zipcrypto' ? 'zipcrypto' : 'aes', progress);
      return { blob, name: files.length === 1 ? `${baseName(files[0].name)}.zip` : 'locked-files.zip' };
    },
  }),
  'tar-extractor': () => ({
    mode: 'expand', accept: ACCEPT.TAR.types, acceptLabel: ACCEPT.TAR.label, options: [],
    action: (n) => `Extract ${plural(n, 'archive')}`,
    run: async (file, _o, progress) => { progress(0.3); return (await files_()).extractTar(file); },
  }),
  'gzip-extractor': () => ({
    mode: 'each', accept: ACCEPT.GZ.types, acceptLabel: ACCEPT.GZ.label, options: [],
    action: (n) => `Unpack ${plural(n, 'file')}`,
    run: async (file, _o, progress) => { progress(0.3); return (await files_()).extractGzip(file); },
  }),
  'file-compressor': () => ({
    mode: 'combine', minFiles: 1, accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [
      { kind: 'segmented', id: 'format', label: 'Format', default: 'zip', choices: [{ value: 'zip', label: 'ZIP' }, { value: 'gzip', label: 'GZIP (one file)' }] },
      levelOpt,
    ],
    action: (n) => `Compress ${plural(n, 'file')}`,
    run: async (files, o, progress) => (await files_()).compressFiles(files, o.format as 'zip' | 'gzip', Number(o.level), progress),
  }),
  'file-splitter': () => ({
    mode: 'expand', accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [{ kind: 'number', id: 'size', label: 'Part size', min: 1, max: 4096, default: 10, suffix: 'MB' }],
    action: (n) => `Split ${plural(n, 'file')}`,
    run: async (file, o) => (await files_()).splitFile(file, Number(o.size) * 1024 * 1024),
  }),
  'file-merger': () => ({
    mode: 'combine', minFiles: 2, accept: ACCEPT.ANY.types, acceptLabel: 'Parts like video.mp4.001, .002…',
    options: [],
    action: (n) => `Merge ${plural(n, 'part')}`,
    run: async (files, _o, progress) => {
      const { mergedName } = await files_();
      progress(1);
      return { blob: new Blob(files), name: mergedName(files[0].name) };
    },
  }),
  'file-renamer': () => ({
    mode: 'each', accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [{ kind: 'text', id: 'name', label: 'New name (the extension is kept)', default: 'renamed-file', placeholder: 'holiday-photo' }],
    action: (n) => `Rename ${plural(n, 'file')}`,
    run: async (file, o) => {
      const { renameWith } = await files_();
      return { blob: file, name: renameWith(String(o.name).replace(/\{/g, ''), 0, 1, file.name, 1) };
    },
  }),
  'batch-file-renamer': () => ({
    mode: 'combine', minFiles: 1, accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [
      { kind: 'text', id: 'pattern', label: 'Pattern: {n} number, {name} old name', default: 'photo-{n}', placeholder: 'photo-{n}', mono: true },
      { kind: 'number', id: 'start', label: 'Start numbering at', min: 0, max: 100000, default: 1 },
    ],
    action: (n) => `Rename ${plural(n, 'file')}`,
    run: async (files, o, progress) => {
      const { renameWith } = await files_();
      const { zipFiles } = await import('./zip');
      const renamed = files.map((f, i) => ({ name: renameWith(String(o.pattern), i, files.length, f.name, Number(o.start)), blob: f as Blob }));
      progress(0.5);
      return { blob: await zipFiles(renamed), name: 'renamed-files.zip' };
    },
  }),
  'file-hash-generator': () => ({
    mode: 'inspect', accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [{ kind: 'select', id: 'algo', label: 'Algorithm', default: 'all', choices: [{ value: 'all', label: 'All (MD5, SHA-1, SHA-256, SHA-512)' }, { value: 'md5', label: 'MD5' }, { value: 'sha1', label: 'SHA-1' }, { value: 'sha256', label: 'SHA-256' }, { value: 'sha512', label: 'SHA-512' }] }],
    action: (n) => `Hash ${plural(n, 'file')}`,
    run: async (file, o, progress) => {
      const { hashFile, algoLabel } = await files_();
      const algos = (o.algo === 'all' ? ['md5', 'sha1', 'sha256', 'sha512'] : [o.algo]) as ('md5' | 'sha1' | 'sha256' | 'sha512')[];
      const hashes = await hashFile(file, algos, progress);
      return { rows: algos.map((a) => [algoLabel(a), hashes[a]] as [string, string]) };
    },
  }),
  'file-checksum-verifier': () => ({
    mode: 'inspect', accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label,
    options: [{ kind: 'text', id: 'expected', label: 'Expected checksum (MD5, SHA-1, SHA-256 or SHA-512)', default: '', placeholder: 'Paste the checksum from the download page', mono: true }],
    action: (n) => `Check ${plural(n, 'file')}`,
    run: async (file, o, progress) => {
      const { hashFile, algoForChecksum, algoLabel } = await files_();
      const expected = String(o.expected).trim().toLowerCase().replace(/^.*?([0-9a-f]{32,128}).*$/s, '$1');
      const algo = algoForChecksum(expected);
      if (!algo || !/^[0-9a-f]+$/.test(expected)) throw new ToolError('invalid_input', 'Paste a checksum first: 32 (MD5), 40 (SHA-1), 64 (SHA-256) or 128 (SHA-512) hex characters.');
      const actual = (await hashFile(file, [algo], progress))[algo];
      const match = actual === expected;
      return { tone: match ? 'success' : 'danger', note: match ? 'Match: this file is exactly the one described.' : 'No match: the file is different, damaged or incomplete.', rows: [['Algorithm', algoLabel(algo)], ['Expected', expected], ['This file', actual]] };
    },
  }),
  'file-size-calculator': () => ({
    mode: 'inspect', accept: ACCEPT.ANY.types, acceptLabel: ACCEPT.ANY.label, options: [],
    action: (n) => `Measure ${plural(n, 'file')}`,
    run: async (file) => ({ rows: [['Exact size', `${file.size.toLocaleString('en')} bytes`], ['Decimal', decimalSize(file.size)], ['Binary', formatBytes(file.size).replace('KB', 'KiB').replace('MB', 'MiB').replace('GB', 'GiB')]] }),
    summary: (files) => { const t = files.reduce((s, f) => s + f.size, 0); return `${plural(files.length, 'file')}: ${decimalSize(t)} in total (${t.toLocaleString('en')} bytes).`; },
  }),
  'mime-type-detector': () => detector('mime'),
  'file-format-detector': () => detector('format'),
  'pdf-merger': () => ({
    mode: 'combine',
    minFiles: 2,
    accept: ACCEPT.PDF.types,
    acceptLabel: ACCEPT.PDF.label,
    options: [],
    action: (n) => `Merge ${plural(n, 'PDF')}`,
    run: async (files, _o, progress) => {
      const { mergePdfs } = await import('./pdf');
      return { blob: await mergePdfs(files, progress), name: 'merged.pdf' };
    },
  }),
};

export const ENGINES: Record<string, () => Engine> = { ...BASE_ENGINES, ...IMAGE_ENGINES, ...PDF_ENGINES, ...DOC_ENGINES, ...MORE_ENGINES };

export function engineFor(slug: string): Engine | undefined {
  return ENGINES[slug]?.();
}
