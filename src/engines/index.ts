// Which engine runs each working tool, what it accepts, and the settings it shows.
import type { OutputType } from './image';
import { baseName } from '@/lib/format';
import { ToolError } from './errors';

export type OptionValue = string | number | boolean;
export type Options = Record<string, OptionValue>;

export type OptionSpec =
  | { kind: 'segmented'; id: string; label: string; choices: { value: string; label: string }[]; default: string; when?: (o: Options) => boolean }
  | { kind: 'range'; id: string; label: string; min: number; max: number; step: number; default: number; suffix?: string; when?: (o: Options) => boolean }
  | { kind: 'number'; id: string; label: string; min: number; max: number; default: number; suffix?: string; when?: (o: Options) => boolean }
  | { kind: 'toggle'; id: string; label: string; default: boolean; when?: (o: Options) => boolean }
  | { kind: 'select'; id: string; label: string; choices: { value: string; label: string }[]; default: string; when?: (o: Options) => boolean }
  | { kind: 'text'; id: string; label: string; default: string; placeholder?: string; mono?: boolean; when?: (o: Options) => boolean };

export interface Output { blob: Blob; name: string }
type Progress = (fraction: number) => void;

interface Base {
  /** Input file types for the file picker. */
  accept: string;
  /** Shown under the dropzone. */
  acceptLabel: string;
  options: OptionSpec[];
  /** Label of the main button, e.g. "Convert 3 files". */
  action: (count: number) => string;
}
export interface EachEngine extends Base { mode: 'each'; run: (file: File, o: Options, progress: Progress) => Promise<Output> }
export interface CombineEngine extends Base { mode: 'combine'; minFiles: number; run: (files: File[], o: Options, progress: Progress) => Promise<Output> }
/** One input file → several results (split PDFs, one image per page, extracted archives). */
export interface ExpandEngine extends Base { mode: 'expand'; run: (file: File, o: Options, progress: Progress) => Promise<Output[]> }
export type Engine = EachEngine | CombineEngine | ExpandEngine;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const image = () => import('./image');

const ACCEPT = {
  JPG: { types: 'image/jpeg,.jpg,.jpeg,.jfif', label: 'JPG · JPEG · JFIF' },
  PNG: { types: 'image/png,.png', label: 'PNG' },
  WEBP: { types: 'image/webp,.webp', label: 'WebP' },
  AVIF: { types: 'image/avif,.avif', label: 'AVIF' },
  BMP: { types: 'image/bmp,.bmp', label: 'BMP' },
  GIF: { types: 'image/gif,.gif', label: 'GIF' },
  ICO: { types: 'image/x-icon,image/vnd.microsoft.icon,.ico', label: 'ICO' },
  SVG: { types: 'image/svg+xml,.svg', label: 'SVG' },
  HEIC: { types: 'image/heic,image/heif,.heic,.heif', label: 'HEIC · HEIF' },
  TIFF: { types: 'image/tiff,.tif,.tiff', label: 'TIFF · TIF' },
  IMAGES: { types: 'image/jpeg,image/png,image/webp,image/avif,image/bmp,image/gif,.jpg,.jpeg,.png,.webp,.avif,.bmp,.gif', label: 'JPG · PNG · WebP · AVIF · BMP · GIF' },
  PDF: { types: 'application/pdf,.pdf', label: 'PDF' },
} as const;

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

export const ENGINES: Record<string, () => Engine> = {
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
      { kind: 'number', id: 'maxSide', label: 'Longest side (0 = keep size)', min: 0, max: 16000, default: 0, suffix: 'px' },
    ],
    action: (n) => `Compress ${plural(n, 'image')}`,
    run: async (file, o, progress) => {
      const { decodeImage, processImage, outputName } = await image();
      const probe = await decodeImage(file);
      const { width, height } = probe;
      probe.close();
      progress(0.3);
      const max = Number(o.maxSide) || 0;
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

export function engineFor(slug: string): Engine | undefined {
  return ENGINES[slug]?.();
}

export function defaultOptions(engine: { options: OptionSpec[] }): Options {
  return Object.fromEntries(engine.options.map((o) => [o.id, o.default]));
}
