// Archive and file tools: ZIP, TAR, GZIP, splitting, hashing and file-type detection. All on this device.
import { gunzipSync, gzipSync, unzipSync, zipSync, type Zippable } from 'fflate';
import { ToolError } from './errors';
import { baseName, extensionOf, formatBytes } from '@/lib/format';
import { uniqueNames } from '@/lib/download';

type Output = { blob: Blob; name: string };
/** Refuse archives that would expand past this, to protect the device from "zip bombs". */
const MAX_EXPANDED = 1.5 * 1024 ** 3;
const ALREADY_COMPRESSED = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'mp4', 'mov', 'mkv', 'webm', 'mp3', 'm4a', 'aac', 'ogg', 'zip', 'gz', '7z', 'rar', 'xz', 'bz2', 'pdf', 'docx', 'xlsx', 'pptx', 'woff2']);

const bytesOf = async (f: Blob) => new Uint8Array(await f.arrayBuffer());
const blob = (data: Uint8Array, type = 'application/octet-stream') => new Blob([data as BlobPart], { type });

// ---------- ZIP ----------
export async function createZip(files: File[], level: number, onProgress: (f: number) => void): Promise<Blob> {
  const names = uniqueNames(files.map((f) => f.name));
  const entries: Zippable = {};
  for (let i = 0; i < files.length; i++) {
    const lvl = ALREADY_COMPRESSED.has(extensionOf(files[i].name)) ? 0 : level;
    entries[names[i]] = [await bytesOf(files[i]), { level: lvl as 0 | 6 }];
    onProgress((i + 1) / (files.length + 1));
  }
  return blob(zipSync(entries), 'application/zip');
}

/** Whether any entry of the ZIP is locked with a password (bit 0 of its flags in the central directory). */
export function isLockedZip(d: Uint8Array): boolean {
  if (d.length < 22) return false;
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  // The end record sits in the last 22 bytes, or before a comment of up to 64 KB.
  let end = -1;
  for (let i = d.length - 22; i >= Math.max(0, d.length - 22 - 0xffff); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) return false;
  let count = v.getUint16(end + 10, true);
  let size = v.getUint32(end + 12, true);
  let at = v.getUint32(end + 16, true);
  // Zip64: the real values are in the Zip64 end record, found through the locator just before.
  if ((at === 0xffffffff || count === 0xffff) && end >= 20 && v.getUint32(end - 20, true) === 0x07064b50) {
    const z = Number(v.getBigUint64(end - 12, true));
    if (z + 56 <= d.length && v.getUint32(z, true) === 0x06064b50) {
      count = Number(v.getBigUint64(z + 32, true)); size = Number(v.getBigUint64(z + 40, true)); at = Number(v.getBigUint64(z + 48, true));
    }
  }
  // Data added in front (self-extracting archives) moves the directory: it always ends where the end record starts.
  if (at + 4 > d.length || v.getUint32(at, true) !== 0x02014b50) at = end - size;
  for (let i = 0, p = at; i < count && p >= 0 && p + 46 <= d.length; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    if (v.getUint16(p + 8, true) & 1) return true;
    p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return false;
}

/** Unpacks a ZIP. A locked one (any entry with a password) goes to `onLocked` instead, when given. */
export async function extractZip(file: File, onLocked?: () => Promise<Output[]>): Promise<Output[]> {
  const data = await bytesOf(file);
  if (onLocked && isLockedZip(data)) return onLocked();
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_EXPANDED) throw new ToolError('too_large', `This archive would expand to more than ${formatBytes(MAX_EXPANDED)}, which is too much for this device.`);
        return !f.name.endsWith('/');
      },
    });
  } catch (e) {
    if (e instanceof ToolError) throw e;
    throw new ToolError('damaged_file', `“${file.name}” could not be opened as a ZIP archive. It may be damaged or encrypted.`);
  }
  const out = Object.entries(files).map(([name, d]) => ({ blob: blob(d), name }));
  if (!out.length) throw new ToolError('invalid_input', 'This archive is empty.');
  return out;
}

// ---------- GZIP and TAR ----------
const isGzip = (d: Uint8Array) => d[0] === 0x1f && d[1] === 0x8b;

function gunzip(d: Uint8Array, name: string): Uint8Array {
  try { return gunzipSync(d); } catch { throw new ToolError('damaged_file', `“${name}” could not be unpacked as GZIP. It may be damaged.`); }
}

export async function extractGzip(file: File): Promise<Output> {
  const d = await bytesOf(file);
  if (!isGzip(d)) throw new ToolError('unsupported_format', `“${file.name}” is not a GZIP file.`);
  const out = gunzip(d, file.name);
  const lower = file.name.toLowerCase();
  const name = lower.endsWith('.tgz') ? `${file.name.slice(0, -4)}.tar` : lower.endsWith('.gz') ? file.name.slice(0, -3) : `${file.name}.out`;
  return { blob: blob(out), name };
}

/** Reads a TAR archive (ustar, GNU long names). .tar.gz and .tgz are unpacked first. */
export function parseTar(data: Uint8Array): { name: string; data: Uint8Array }[] {
  const out: { name: string; data: Uint8Array }[] = [];
  const dec = new TextDecoder();
  const str = (o: number, n: number) => dec.decode(data.subarray(o, o + n)).replace(/\0.*$/s, '');
  let offset = 0;
  let longName: string | null = null;
  while (offset + 512 <= data.length) {
    if (data.subarray(offset, offset + 512).every((b) => b === 0)) break;
    const size = parseInt(str(offset + 124, 12).trim() || '0', 8);
    const type = String.fromCharCode(data[offset + 156] || 48);
    const prefix = str(offset + 257, 6) === 'ustar' ? str(offset + 345, 155) : '';
    let name = longName ?? (prefix ? `${prefix}/${str(offset, 100)}` : str(offset, 100));
    longName = null;
    const body = data.subarray(offset + 512, offset + 512 + size);
    if (type === 'L') longName = dec.decode(body).replace(/\0.*$/s, '');
    else if ((type === '0' || type === '\0' || type === '7') && !name.endsWith('/')) { name = name.replace(/^\.\//, ''); out.push({ name, data: body.slice() }); }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

export async function extractTar(file: File): Promise<Output[]> {
  let d: Uint8Array = await bytesOf(file);
  if (isGzip(d)) d = gunzip(d, file.name);
  if (d.length < 512 || (String.fromCharCode(...d.subarray(257, 262)) !== 'ustar' && !/^[\x20-\x7e]/.test(String.fromCharCode(d[0])))) {
    throw new ToolError('unsupported_format', `“${file.name}” is not a TAR archive.`);
  }
  const entries = parseTar(d);
  if (!entries.length) throw new ToolError('invalid_input', 'This archive is empty.');
  return entries.map((e) => ({ blob: blob(e.data), name: e.name }));
}

export async function compressFiles(files: File[], format: 'zip' | 'gzip', level: number, onProgress: (f: number) => void): Promise<Output> {
  if (format === 'gzip' && files.length === 1) {
    const out = gzipSync(await bytesOf(files[0]), { level: level as 6, filename: files[0].name });
    onProgress(1);
    return { blob: blob(out, 'application/gzip'), name: `${files[0].name}.gz` };
  }
  return { blob: await createZip(files, level, onProgress), name: files.length === 1 ? `${baseName(files[0].name)}.zip` : 'compressed.zip' };
}

// ---------- split, merge, rename ----------
export function splitFile(file: File, partBytes: number): Output[] {
  if (partBytes <= 0) throw new ToolError('invalid_input', 'Choose a part size larger than 0.');
  const count = Math.ceil(file.size / partBytes) || 1;
  if (count > 999) throw new ToolError('invalid_input', `That would make ${count} parts. Choose a larger part size (999 parts at most).`);
  return Array.from({ length: count }, (_, i) => ({ blob: file.slice(i * partBytes, (i + 1) * partBytes), name: `${file.name}.${String(i + 1).padStart(3, '0')}` }));
}

export function mergedName(first: string): string {
  return first.replace(/\.(\d{3}|part\d+)$/i, '') || 'merged';
}

export function renameWith(pattern: string, index: number, total: number, original: string, start: number): string {
  const ext = /\.([a-z0-9]+)$/i.exec(original)?.[1] ?? ''; // keep the original case (.JPG stays .JPG)
  const n = String(start + index).padStart(String(start + total - 1).length, '0');
  const base = pattern.replace(/\{n\}/g, n).replace(/\{name\}/g, baseName(original)).replace(/\{ext\}/g, ext).replace(/[\\/:*?"<>|]+/g, '-').trim() || `file-${n}`;
  return /\{ext\}/.test(pattern) || !ext ? base : `${base}.${ext}`;
}

// ---------- hashing ----------
const ALGOS = { md5: 'MD5', sha1: 'SHA-1', sha256: 'SHA-256', sha512: 'SHA-512' } as const;
export type Algo = keyof typeof ALGOS;
const CHUNK = 8 * 1024 * 1024;

export async function hashFile(file: File, algos: Algo[], onProgress: (f: number) => void): Promise<Record<Algo, string>> {
  const h = await import('hash-wasm');
  const makers = { md5: h.createMD5, sha1: h.createSHA1, sha256: h.createSHA256, sha512: h.createSHA512 };
  const hashers = await Promise.all(algos.map((a) => makers[a]()));
  hashers.forEach((x) => x.init());
  for (let off = 0; off < file.size || off === 0; off += CHUNK) {
    const part = new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer());
    hashers.forEach((x) => x.update(part));
    onProgress(Math.min(1, (off + CHUNK) / Math.max(file.size, 1)));
    if (file.size === 0) break;
  }
  return Object.fromEntries(algos.map((a, i) => [a, hashers[i].digest('hex')])) as Record<Algo, string>;
}

export const algoLabel = (a: Algo) => ALGOS[a];
export function algoForChecksum(hex: string): Algo | null {
  const len = hex.trim().length;
  return len === 32 ? 'md5' : len === 40 ? 'sha1' : len === 64 ? 'sha256' : len === 128 ? 'sha512' : null;
}

// ---------- file type detection ----------
export interface Detected { name: string; mime: string; ext: string }

const SIGNATURES: { at?: number; hex: string; type: Detected }[] = [
  { hex: '89504e470d0a1a0a', type: { name: 'PNG image', mime: 'image/png', ext: 'png' } },
  { hex: 'ffd8ff', type: { name: 'JPEG image', mime: 'image/jpeg', ext: 'jpg' } },
  { hex: '474946383', type: { name: 'GIF image', mime: 'image/gif', ext: 'gif' } },
  { hex: '424d', type: { name: 'BMP image', mime: 'image/bmp', ext: 'bmp' } },
  { hex: '00000100', type: { name: 'ICO icon', mime: 'image/x-icon', ext: 'ico' } },
  { hex: '49492a00', type: { name: 'TIFF image', mime: 'image/tiff', ext: 'tiff' } },
  { hex: '4d4d002a', type: { name: 'TIFF image', mime: 'image/tiff', ext: 'tiff' } },
  { hex: '38425053', type: { name: 'Photoshop document', mime: 'image/vnd.adobe.photoshop', ext: 'psd' } },
  { hex: '25504446', type: { name: 'PDF document', mime: 'application/pdf', ext: 'pdf' } },
  { hex: '1f8b', type: { name: 'GZIP archive', mime: 'application/gzip', ext: 'gz' } },
  { hex: '425a68', type: { name: 'BZIP2 archive', mime: 'application/x-bzip2', ext: 'bz2' } },
  { hex: 'fd377a585a00', type: { name: 'XZ archive', mime: 'application/x-xz', ext: 'xz' } },
  { hex: '377abcaf271c', type: { name: '7-Zip archive', mime: 'application/x-7z-compressed', ext: '7z' } },
  { hex: '526172211a07', type: { name: 'RAR archive', mime: 'application/vnd.rar', ext: 'rar' } },
  { at: 257, hex: '7573746172', type: { name: 'TAR archive', mime: 'application/x-tar', ext: 'tar' } },
  { hex: '494433', type: { name: 'MP3 audio', mime: 'audio/mpeg', ext: 'mp3' } },
  { hex: 'fffb', type: { name: 'MP3 audio', mime: 'audio/mpeg', ext: 'mp3' } },
  { hex: '4f676753', type: { name: 'Ogg media', mime: 'audio/ogg', ext: 'ogg' } },
  { hex: '664c6143', type: { name: 'FLAC audio', mime: 'audio/flac', ext: 'flac' } },
  { hex: '1a45dfa3', type: { name: 'Matroska / WebM video', mime: 'video/webm', ext: 'webm' } },
  { hex: '4d5a', type: { name: 'Windows program', mime: 'application/vnd.microsoft.portable-executable', ext: 'exe' } },
  { hex: '7f454c46', type: { name: 'Linux program (ELF)', mime: 'application/x-elf', ext: 'elf' } },
  { hex: '0061736d', type: { name: 'WebAssembly module', mime: 'application/wasm', ext: 'wasm' } },
  { hex: '53514c69746520666f726d6174203300', type: { name: 'SQLite database', mime: 'application/vnd.sqlite3', ext: 'sqlite' } },
  { hex: '774f4632', type: { name: 'WOFF2 font', mime: 'font/woff2', ext: 'woff2' } },
  { hex: '774f4646', type: { name: 'WOFF font', mime: 'font/woff', ext: 'woff' } },
  { hex: '00010000', type: { name: 'TrueType font', mime: 'font/ttf', ext: 'ttf' } },
  { hex: '4f54544f', type: { name: 'OpenType font', mime: 'font/otf', ext: 'otf' } },
  { hex: '7b5c727466', type: { name: 'Rich Text document', mime: 'application/rtf', ext: 'rtf' } },
];

const matches = (d: Uint8Array, hex: string, at = 0) => {
  for (let i = 0; i < hex.length / 2; i++) if (d[at + i] !== parseInt(hex.substr(i * 2, 2), 16)) return false;
  return true;
};
const ascii = (d: Uint8Array, from: number, to: number) => String.fromCharCode(...d.subarray(from, to));

/** Identifies a file from its first bytes (and, for ZIP-based formats, its entry names). */
export function detectType(head: Uint8Array, zipNames?: string[]): Detected | null {
  if (ascii(head, 0, 4) === 'RIFF') {
    const kind = ascii(head, 8, 12);
    if (kind === 'WEBP') return { name: 'WebP image', mime: 'image/webp', ext: 'webp' };
    if (kind === 'WAVE') return { name: 'WAV audio', mime: 'audio/wav', ext: 'wav' };
    if (kind === 'AVI ') return { name: 'AVI video', mime: 'video/x-msvideo', ext: 'avi' };
  }
  if (ascii(head, 4, 8) === 'ftyp') {
    const brand = ascii(head, 8, 12).trim();
    if (['heic', 'heix', 'hevc', 'mif1', 'msf1', 'heim', 'heis'].includes(brand)) return { name: 'HEIC image', mime: 'image/heic', ext: 'heic' };
    if (brand === 'avif' || brand === 'avis') return { name: 'AVIF image', mime: 'image/avif', ext: 'avif' };
    if (brand === 'qt') return { name: 'QuickTime video', mime: 'video/quicktime', ext: 'mov' };
    if (brand.startsWith('M4A')) return { name: 'M4A audio', mime: 'audio/mp4', ext: 'm4a' };
    return { name: 'MP4 video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (matches(head, '504b0304') || matches(head, '504b0506')) {
    const names = zipNames ?? [];
    if (names.some((n) => n.startsWith('word/'))) return { name: 'Word document (DOCX)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx' };
    if (names.some((n) => n.startsWith('xl/'))) return { name: 'Excel workbook (XLSX)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' };
    if (names.some((n) => n.startsWith('ppt/'))) return { name: 'PowerPoint presentation (PPTX)', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx' };
    if (names.includes('META-INF/container.xml')) return { name: 'EPUB e-book', mime: 'application/epub+zip', ext: 'epub' };
    if (names.includes('AndroidManifest.xml')) return { name: 'Android app (APK)', mime: 'application/vnd.android.package-archive', ext: 'apk' };
    return { name: 'ZIP archive', mime: 'application/zip', ext: 'zip' };
  }
  for (const s of SIGNATURES) if (matches(head, s.hex, s.at)) return s.type;
  // Text formats
  if (!head.length) return { name: 'Empty file', mime: 'application/x-empty', ext: '' };
  if (head.includes(0)) return null;
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(head.length >= 4096 ? head.subarray(0, 4000) : head).trimStart().toLowerCase(); } catch { return null; }
  if (text.startsWith('<?xml') && text.includes('<svg') || text.startsWith('<svg')) return { name: 'SVG image', mime: 'image/svg+xml', ext: 'svg' };
  if (text.startsWith('<!doctype html') || text.startsWith('<html')) return { name: 'HTML page', mime: 'text/html', ext: 'html' };
  if (text.startsWith('<?xml')) return { name: 'XML document', mime: 'application/xml', ext: 'xml' };
  if (text.startsWith('%!ps')) return { name: 'PostScript document', mime: 'application/postscript', ext: 'ps' };
  if (/^[{[]/.test(text)) return { name: 'JSON data', mime: 'application/json', ext: 'json' };
  return { name: 'Plain text', mime: 'text/plain', ext: 'txt' };
}

export async function detectFile(file: File): Promise<Detected | null> {
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  let zipNames: string[] | undefined;
  if (matches(head, '504b0304')) {
    zipNames = [];
    try { unzipSync(await bytesOf(file), { filter: (f) => { zipNames!.push(f.name); return false; } }); } catch { /* not a readable zip */ }
  }
  return detectType(head, zipNames);
}

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', bmp: 'image/bmp', ico: 'image/x-icon', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml',
  pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', tgz: 'application/gzip', tar: 'application/x-tar', '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', xml: 'application/xml', html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf', exe: 'application/vnd.microsoft.portable-executable', wasm: 'application/wasm', epub: 'application/epub+zip', apk: 'application/vnd.android.package-archive',
};
export const mimeForExtension = (name: string) => EXT_MIME[extensionOf(name)] ?? '';
