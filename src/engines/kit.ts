// Shared types and small helpers for tool engines. No heavy imports here: every library loads
// only inside an engine's run(), so a tool page downloads just what that tool needs.
import { baseName } from '@/lib/format';

export type OptionValue = string | number | boolean;
export type Options = Record<string, OptionValue>;
type When = { when?: (o: Options) => boolean };

export type OptionSpec = When & (
  | { kind: 'segmented'; id: string; label: string; choices: { value: string; label: string }[]; default: string }
  | { kind: 'range'; id: string; label: string; min: number; max: number; step: number; default: number; suffix?: string }
  | { kind: 'number'; id: string; label: string; min: number; max: number; default: number; suffix?: string; step?: number }
  | { kind: 'toggle'; id: string; label: string; default: boolean }
  | { kind: 'select'; id: string; label: string; choices: { value: string; label: string }[]; default: string }
  | { kind: 'text'; id: string; label: string; default: string; placeholder?: string; mono?: boolean; secret?: boolean; autoComplete?: 'new-password' | 'off' }
  | { kind: 'textarea'; id: string; label: string; default: string; placeholder?: string; mono?: boolean; rows?: number }
  | { kind: 'color'; id: string; label: string; default: string }
  /** A date (YYYY-MM-DD) or a time (HH:MM), as the browser's own picker gives it. */
  | { kind: 'date'; id: string; label: string; default: string }
  | { kind: 'time'; id: string; label: string; default: string }
);

export interface Output { blob: Blob; name: string }
export type Progress = (fraction: number) => void;

/** A row of facts: label, value shown, and (optionally) a longer value the copy button copies. */
export type InfoRow = [label: string, value: string, copy?: string];
export interface InspectResult { rows: InfoRow[]; tone?: 'success' | 'warning' | 'danger'; note?: string }

interface Base {
  /** Input file types for the file picker. */
  accept: string;
  /** Shown under the dropzone. */
  acceptLabel: string;
  options: OptionSpec[];
  /** Label of the main button, e.g. "Convert 3 files". */
  action: (count: number) => string;
  /** A short honest note shown with the settings (limits, what changes). */
  note?: string;
  /** Reads the first file to fill in settings, e.g. a PDF's current title. */
  prefill?: (file: File) => Promise<Options>;
}
export interface EachEngine extends Base { mode: 'each'; run: (file: File, o: Options, progress: Progress) => Promise<Output> }
/** Several files → one result, or a set of results with a report (comparisons). */
export interface CombineResult { outputs: Output[]; info?: InspectResult }
export interface CombineEngine extends Base { mode: 'combine'; minFiles: number; maxFiles?: number; run: (files: File[], o: Options, progress: Progress) => Promise<Output | CombineResult> }
/** One input file → several results (split PDFs, one image per page, extracted archives). */
export interface ExpandEngine extends Base { mode: 'expand'; run: (file: File, o: Options, progress: Progress) => Promise<Output[]> }
/** Reads facts about each file (hashes, sizes, types) instead of producing new files. */
export interface InspectEngine extends Base { mode: 'inspect'; run: (file: File, o: Options, progress: Progress) => Promise<InspectResult>; summary?: (files: File[]) => string }
export type Engine = EachEngine | CombineEngine | ExpandEngine | InspectEngine;

export function defaultOptions(engine: { options: OptionSpec[] }): Options {
  return Object.fromEntries(engine.options.map((o) => [o.id, o.default]));
}

/** The settings that may be kept (history, "Use again"): every secret, such as a password, is left out. */
export function withoutSecrets(specs: OptionSpec[], o: Options): Options {
  const hidden = new Set(specs.filter((s) => s.kind === 'text' && s.secret).map((s) => s.id));
  return Object.fromEntries(Object.entries(o).filter(([id]) => !hidden.has(id)));
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const ACCEPT = {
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
  PHOTOS: { types: 'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,image/tiff,.jpg,.jpeg,.png,.webp,.avif,.heic,.heif,.tif,.tiff', label: 'JPG · PNG · WebP · AVIF · HEIC · TIFF' },
  PDF: { types: 'application/pdf,.pdf', label: 'PDF' },
  ANY: { types: '', label: 'Any file' },
  ZIP: { types: 'application/zip,.zip', label: 'ZIP' },
  TAR: { types: 'application/x-tar,application/gzip,.tar,.tgz,.tar.gz', label: 'TAR · TAR.GZ · TGZ' },
  GZ: { types: 'application/gzip,.gz,.tgz', label: 'GZ · TGZ' },
  RAR: { types: 'application/vnd.rar,application/x-rar-compressed,.rar', label: 'RAR' },
  SEVENZ: { types: 'application/x-7z-compressed,.7z', label: '7Z' },
  TXT: { types: 'text/plain,.txt,.text,.log', label: 'TXT' },
  MD: { types: 'text/markdown,.md,.markdown,.txt', label: 'MD · Markdown' },
  HTML: { types: 'text/html,.html,.htm', label: 'HTML · HTM' },
  DOCX: { types: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx', label: 'DOCX' },
  XLSX: { types: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.xlsx', label: 'XLSX' },
  CSV: { types: 'text/csv,.csv,.tsv,.txt', label: 'CSV · TSV' },
  JSON: { types: 'application/json,.json', label: 'JSON' },
  OFFICE: { types: '.docx,.xlsx,.pptx,application/pdf,.pdf', label: 'PDF · DOCX · XLSX · PPTX' },
  DOCS: { types: '.docx,.pdf,.txt,.md,.markdown,.html,.htm,.rtf,.csv', label: 'DOCX · PDF · TXT · MD · HTML' },
} as const;

// Option builders keep engine definitions short.
type C = [value: string, label: string][];
const choices = (c: C) => c.map(([value, label]) => ({ value, label }));
export const seg = (id: string, label: string, def: string, c: C, when?: When['when']): OptionSpec => ({ kind: 'segmented', id, label, default: def, choices: choices(c), when });
export const sel = (id: string, label: string, def: string, c: C, when?: When['when']): OptionSpec => ({ kind: 'select', id, label, default: def, choices: choices(c), when });
export const tog = (id: string, label: string, def: boolean, when?: When['when']): OptionSpec => ({ kind: 'toggle', id, label, default: def, when });
export const rng = (id: string, label: string, min: number, max: number, def: number, suffix = '', step = 1, when?: When['when']): OptionSpec => ({ kind: 'range', id, label, min, max, step, default: def, suffix, when });
export const num = (id: string, label: string, min: number, max: number, def: number, suffix = '', when?: When['when']): OptionSpec => ({ kind: 'number', id, label, min, max, default: def, suffix, when });
/** A number with a step (decimals allowed when step < 1), for calculators. */
export const dec = (id: string, label: string, min: number, max: number, def: number, step = 0.01, suffix = '', when?: When['when']): OptionSpec => ({ kind: 'number', id, label, min, max, default: def, step, suffix, when });
/** Today's date as YYYY-MM-DD in local time, for date defaults. */
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const day = (id: string, label: string, def = today(), when?: When['when']): OptionSpec => ({ kind: 'date', id, label, default: def, when });
export const clock = (id: string, label: string, def = '09:00', when?: When['when']): OptionSpec => ({ kind: 'time', id, label, default: def, when });
export const txt = (id: string, label: string, def: string, placeholder = '', when?: When['when'], mono = false): OptionSpec => ({ kind: 'text', id, label, default: def, placeholder, when, mono });
/** A password box: hidden while typing, never saved. `new-password` when it sets a password, `off` when it opens something. */
export const secret = (id: string, label: string, placeholder = '', autoComplete: 'new-password' | 'off' = 'off', when?: When['when']): OptionSpec => ({ kind: 'text', id, label, default: '', placeholder, secret: true, autoComplete, when });
export const area = (id: string, label: string, def: string, placeholder = '', rows = 5, mono = false, when?: When['when']): OptionSpec => ({ kind: 'textarea', id, label, default: def, placeholder, rows, mono, when });
export const col = (id: string, label: string, def: string, when?: When['when']): OptionSpec => ({ kind: 'color', id, label, default: def, when });

export const MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain;charset=utf-8',
  csv: 'text/csv;charset=utf-8',
  json: 'application/json',
  md: 'text/markdown;charset=utf-8',
  html: 'text/html;charset=utf-8',
} as const;

/** `report.docx` → `report.pdf` (or `report-suffix.pdf`). */
export const renamed = (file: File | string, ext: string, suffix = '') => `${baseName(typeof file === 'string' ? file : file.name)}${suffix ? `-${suffix}` : ''}.${ext}`;
export const asBlob = (data: BlobPart, type: string) => new Blob([data], { type });
