// Pure helpers for the dev-playgrounds batch: Base64 in and out of files, and the Hex Viewer's byte maths
// (reading numbers at an offset, parsing offsets and byte patterns, searching a file in slices).

// ---------- Base64 ----------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Character code → 6-bit value, or -1. Accepts both alphabets (+/ and -_). */
const SEXTET = (() => {
  const t = new Int8Array(128).fill(-1);
  for (let i = 0; i < 64; i++) t[ALPHABET.charCodeAt(i)] = i;
  t['-'.charCodeAt(0)] = 62;
  t['_'.charCodeAt(0)] = 63;
  return t;
})();
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12 || c === 11;

/** Base64 in pieces of 3 × 8190 bytes, so String.fromCharCode never gets too many arguments. */
export function encodeBase64Chunked(bytes: Uint8Array): string {
  const parts: string[] = [];
  const step = 3 * 8190;
  for (let i = 0; i < bytes.length; i += step) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + step) as unknown as number[])));
  return parts.join('');
}

/** Base64 of bytes, using the browser's own encoder when it has one. URL-safe Base64 has no = padding. */
export function encodeBase64(bytes: Uint8Array, urlSafe = false): string {
  const native = (bytes as unknown as { toBase64?: (o?: object) => string }).toBase64;
  const s = typeof native === 'function' ? native.call(bytes) : encodeBase64Chunked(bytes);
  return urlSafe ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
}

/** Breaks text into lines of `width` characters (76 is the MIME standard). */
export function wrapLines(s: string, width = 76): string {
  if (s.length <= width) return s;
  const out: string[] = [];
  for (let i = 0; i < s.length; i += width) out.push(s.slice(i, i + width));
  return out.join('\n');
}

export type Base64Read =
  | { ok: true; bytes: Uint8Array; mime?: string; name?: string; dataUrl: boolean; base64: boolean; urlSafe: boolean; pem?: string }
  | { ok: false; title: string; text: string };

const fail = (title: string, text: string): Base64Read => ({ ok: false, title, text });
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Bytes of a data URL written without ;base64 (percent-encoded text). */
export function percentBytes(s: string): Uint8Array {
  const raw = new TextEncoder().encode(s);
  const out = new Uint8Array(raw.length);
  let o = 0;
  const hex = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === 37 && i + 2 < raw.length && hex(raw[i + 1]) >= 0 && hex(raw[i + 2]) >= 0) { out[o++] = hex(raw[i + 1]) * 16 + hex(raw[i + 2]); i += 2; }
    else out[o++] = raw[i];
  }
  return out.subarray(0, o);
}

/**
 * Reads pasted Base64, a data: URL or a PEM block. White space and line breaks are ignored, both alphabets
 * work, and padding is optional. A mistake is reported with its character position.
 */
export function readBase64(input: string): Base64Read {
  const lead = input.length - input.trimStart().length;
  const s = input.trim();
  if (!s) return fail('Nothing to decode', 'Paste Base64 text or a data: URL.');
  let body = s, at = lead, mime: string | undefined, name: string | undefined, pem: string | undefined, dataUrl = false;
  const d = /^data:([^,]*),/i.exec(s);
  if (d) {
    dataUrl = true;
    const params = d[1].split(';').map((p) => p.trim()).filter((p, i) => p || i === 0);
    const isB64 = params.slice(1).some((p) => p.toLowerCase() === 'base64') || params[0].toLowerCase() === 'base64';
    if (params[0].includes('/')) mime = params[0].toLowerCase();
    for (const p of params.slice(1)) { const kv = /^(?:name|filename)=(.+)$/i.exec(p); if (kv) name = safeDecode(kv[1].replace(/^"|"$/g, '')); }
    body = s.slice(d[0].length);
    at += d[0].length;
    if (!isB64) return { ok: true, bytes: percentBytes(body), mime: mime ?? 'text/plain', name, dataUrl, base64: false, urlSafe: false };
    // Base64 inside a URL is sometimes percent-encoded (%2B for +).
    if (/%[0-9a-f]{2}/i.test(body)) { body = safeDecode(body); at = -1; }
  } else if (s.startsWith('data:')) {
    return fail('This data URL has no comma', 'A data URL looks like data:image/png;base64,iVBORw0…');
  } else {
    const p = /^-----BEGIN ([A-Z0-9 ]+)-----\r?\n([\s\S]*?)\r?\n?-----END \1-----$/.exec(s);
    if (p) {
      pem = p[1];
      body = p[2].split(/\r?\n/).filter((l) => !/^[\w-]+:/.test(l)).join('\n'); // headers such as Proc-Type
      at = -1;
    }
  }

  // One pass: check every character and decode as we go.
  const out = new Uint8Array(Math.floor((body.length * 3) / 4) + 3);
  let o = 0, acc = 0, bits = 0, sextets = 0, pad = 0, urlSafe = false, std = false;
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    if (isSpace(c)) continue;
    if (c === 61) { pad++; continue; } // =
    const v = c < 128 ? SEXTET[c] : -1;
    if (v < 0 || pad) {
      const where = at >= 0 ? `Character ${(at + i + 1).toLocaleString('en-US')}` : 'A character';
      if (pad) return fail('This is not valid Base64', `${where} comes after the = padding, which can only be at the very end.`);
      const ch = String.fromCodePoint(body.codePointAt(i)!);
      return fail('This is not valid Base64', `${where} is “${ch}”, which Base64 does not use. Base64 uses A to Z, a to z, 0 to 9, + and / (or - and _), with = at the end.`);
    }
    if (c === 45 || c === 95) urlSafe = true; else if (c === 43 || c === 47) std = true;
    acc = (acc << 6) | v;
    bits += 6;
    sextets++;
    if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 0xff; acc &= (1 << bits) - 1; }
  }
  if (!sextets) return fail('Nothing to decode', dataUrl ? 'This data URL has no data after the comma.' : 'Paste Base64 text or a data: URL.');
  if (pad > 2) return fail('This is not valid Base64', 'It ends with more than two = signs.');
  if (sextets % 4 === 1) return fail('This Base64 is cut short', 'Its length is one character off: a character is missing or extra, so the last byte cannot be read.');
  if (urlSafe && std) return fail('This mixes two kinds of Base64', 'It has both + or / and - or _. Use one alphabet only.');
  return { ok: true, bytes: out.slice(0, o), mime, name, dataUrl, base64: true, urlSafe, pem };
}

/** File extensions for MIME types, for naming a decoded file. */
const EXT_FOR: Record<string, string> = {
  'text/plain': 'txt', 'text/html': 'html', 'text/css': 'css', 'text/csv': 'csv', 'text/markdown': 'md', 'text/xml': 'xml', 'text/calendar': 'ics',
  'text/javascript': 'js', 'application/javascript': 'js', 'application/json': 'json', 'application/xml': 'xml', 'application/pdf': 'pdf',
  'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif',
  'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/bmp': 'bmp', 'image/tiff': 'tiff', 'image/heic': 'heic',
  'application/zip': 'zip', 'application/gzip': 'gz', 'application/x-tar': 'tar', 'application/x-7z-compressed': '7z', 'application/vnd.rar': 'rar',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'video/webm': 'webm',
  'video/quicktime': 'mov', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf', 'application/wasm': 'wasm',
  'application/octet-stream': 'bin', 'application/x-x509-ca-cert': 'der', 'application/pkix-cert': 'cer', 'application/rtf': 'rtf',
};
export const extForMime = (mime: string) => EXT_FOR[mime.toLowerCase()] ?? '';
const PEM_EXT: Record<string, string> = { CERTIFICATE: 'der', 'PUBLIC KEY': 'der', 'PRIVATE KEY': 'der', 'RSA PRIVATE KEY': 'der', 'EC PRIVATE KEY': 'der', 'CERTIFICATE REQUEST': 'csr', 'X509 CRL': 'crl' };

export interface DetectedType { name: string; mime: string; ext: string }
export interface Chosen { mime: string; ext: string; label: string; from: 'contents' | 'data URL' | 'PEM label' | 'guess'; conflict?: string }

const sameMime = (a: string, b: string) => a.replace('image/jpg', 'image/jpeg') === b.replace('image/jpg', 'image/jpeg');

/**
 * Picks the type of decoded bytes: what the bytes show (magic numbers) wins, then what the data URL says,
 * then text or plain binary. `detected` comes from the file detector; `isText` says whether the bytes are UTF-8.
 */
export function chooseType(detected: DetectedType | null, declared: string | undefined, isText: boolean, pem?: string): Chosen {
  const generic = !detected || detected.mime === 'text/plain' || detected.mime === 'application/x-empty';
  if (detected && !generic) {
    const conflict = declared && !sameMime(declared, detected.mime) && !(declared.startsWith('text/') && detected.mime.startsWith('text/'))
      ? `The data URL says ${declared}, but the bytes are a ${detected.name}.` : undefined;
    return { mime: detected.mime, ext: detected.ext, label: detected.name, from: 'contents', conflict };
  }
  if (declared) {
    const ext = extForMime(declared) || (isText ? 'txt' : 'bin');
    return { mime: declared, ext, label: declared, from: 'data URL' };
  }
  if (pem) return { mime: 'application/octet-stream', ext: PEM_EXT[pem] ?? 'bin', label: `${pem.toLowerCase()} (DER)`, from: 'PEM label' };
  return isText ? { mime: 'text/plain', ext: 'txt', label: 'Plain text', from: 'guess' } : { mime: 'application/octet-stream', ext: 'bin', label: 'Binary data (unknown type)', from: 'guess' };
}

/** A safe file name: no folders or characters that file systems refuse, with the extension added when missing. */
export function fileNameFor(wanted: string, ext: string, fallback = 'decoded'): string {
  let n = wanted.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[.\s-]+|[\s.]+$/g, '').slice(0, 120);
  if (!n) n = fallback;
  return /\.[a-z0-9]{1,8}$/i.test(n) || !ext ? n : `${n}.${ext}`;
}

/** True when the bytes are valid UTF-8 text without NUL bytes. Checks at most the first 64 KB. */
export function looksLikeText(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 65536);
  if (head.includes(0)) return false;
  try { new TextDecoder('utf-8', { fatal: true }).decode(head.length < bytes.length ? head.subarray(0, Math.max(0, head.length - 4)) : head); return true; } catch { return false; }
}

/** "89 50 4E 47 0D 0A 1A 0A" */
export const hexBytes = (b: Uint8Array, max = 16) => Array.from(b.subarray(0, max), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

// ---------- Hex Viewer ----------

/** Offsets: 0x1A0, 1A0h and 1a0 (with letters) are hex; 416 and 1,024 are decimal. */
export function parseOffset(input: string): number | null {
  const s = input.trim().replace(/[\s_]/g, '');
  let m: RegExpExecArray | null;
  if ((m = /^0x([0-9a-f]+)$/i.exec(s)) || (m = /^([0-9a-f]+)h$/i.exec(s)) || (m = /^\$([0-9a-f]+)$/i.exec(s))) return parseInt(m[1], 16);
  if (/^\d{1,3}(,\d{3})+$/.test(s) || /^\d+$/.test(s)) return Number(s.replace(/,/g, ''));
  if (/^[0-9a-f]+$/i.test(s) && /[a-f]/i.test(s)) return parseInt(s, 16);
  return null;
}

export interface Pattern { bytes: Uint8Array; mask?: Uint8Array; fold?: boolean }

/** Hex bytes to search for: "4F 3A 00", "4f3a00", "0x4F, 0x3A" and ?? for any byte. */
export function parseHexPattern(input: string): Pattern | { error: string } {
  const s = input.replace(/0x/gi, '').replace(/[\s,:;-]+/g, '');
  if (!s) return { error: 'Type some bytes in hex, such as 4F 3A 00.' };
  if (s.length % 2) return { error: 'Each byte needs two hex digits, such as 0A rather than A.' };
  if (s.length > 2048) return { error: 'Search for at most 1,024 bytes at a time.' };
  const bytes = new Uint8Array(s.length / 2), mask = new Uint8Array(s.length / 2);
  let wild = false;
  for (let i = 0; i < s.length; i += 2) {
    const pair = s.slice(i, i + 2);
    if (pair === '??') { wild = true; continue; }
    if (!/^[0-9a-f]{2}$/i.test(pair)) return { error: `“${pair}” is not a hex byte. Use 00 to FF, or ?? for any byte.` };
    bytes[i / 2] = parseInt(pair, 16);
    mask[i / 2] = 1;
  }
  if (!mask.some(Boolean)) return { error: 'Give at least one byte that is not ??.' };
  return wild ? { bytes, mask } : { bytes };
}

/** Text to search for, as UTF-8 bytes. Ignoring case works for the letters A to Z. */
export function textPattern(text: string, ignoreCase: boolean): Pattern | { error: string } {
  if (!text) return { error: 'Type some text to find.' };
  const raw = new TextEncoder().encode(text);
  if (raw.length > 1024) return { error: 'Search for at most 1,024 bytes at a time.' };
  return { bytes: ignoreCase ? raw.map((b) => (b >= 65 && b <= 90 ? b + 32 : b)) : raw, fold: ignoreCase };
}

function matchesAt(hay: Uint8Array, at: number, p: Pattern): boolean {
  const { bytes, mask, fold } = p;
  for (let j = 0; j < bytes.length; j++) {
    if (mask && !mask[j]) continue;
    let b = hay[at + j];
    if (fold && b >= 65 && b <= 90) b += 32;
    if (b !== bytes[j]) return false;
  }
  return true;
}

/** First match starting in [from, to) of `hay`, or -1. */
export function findIn(hay: Uint8Array, p: Pattern, from = 0, to = hay.length): number {
  const last = Math.min(to, hay.length - p.bytes.length + 1);
  const fixed = !p.fold && (!p.mask || p.mask[0]);
  for (let i = Math.max(0, from); i < last; i++) {
    if (fixed) { i = hay.indexOf(p.bytes[0], i); if (i < 0 || i >= last) return -1; }
    if (matchesAt(hay, i, p)) return i;
  }
  return -1;
}

/** Last match starting in [to, from] of `hay` (searching backwards from `from`), or -1. */
export function findLastIn(hay: Uint8Array, p: Pattern, from = hay.length - 1, to = 0): number {
  const fixed = !p.fold && (!p.mask || p.mask[0]);
  for (let i = Math.min(from, hay.length - p.bytes.length); i >= Math.max(0, to); i--) {
    if (fixed) { i = hay.lastIndexOf(p.bytes[0], i); if (i < Math.max(0, to)) return -1; }
    if (matchesAt(hay, i, p)) return i;
  }
  return -1;
}

export interface SearchOptions { signal?: { aborted: boolean }; onProgress?: (fraction: number) => void; chunk?: number }

/**
 * Searches a file (or any Blob) a slice at a time, so a large file never sits in memory. Forward searches start
 * at `start` and wrap round to the beginning; backward searches start just before `start` and wrap to the end.
 * Returns the offset of the match, -1 when there is none, or null when cancelled.
 */
export async function searchBlob(blob: Blob, p: Pattern, start: number, backward: boolean, o: SearchOptions = {}): Promise<number | null> {
  const size = blob.size, len = p.bytes.length, chunk = Math.max(len * 2, o.chunk ?? 4 * 1024 * 1024);
  if (len > size) return -1;
  const lastStart = size - len;
  // Ranges of possible match starts, in the order they are searched.
  const s = Math.max(0, Math.min(start, lastStart + 1));
  const ranges: [number, number][] = backward ? [[0, s - 1], [s, lastStart]] : [[s, lastStart], [0, s - 1]];
  const total = lastStart + 1;
  let done = 0;
  for (const [lo, hi] of ranges) {
    if (hi < lo) continue;
    if (!backward) {
      for (let a = lo; a <= hi; a += chunk) {
        if (o.signal?.aborted) return null;
        const b = Math.min(hi, a + chunk - 1);
        const data = new Uint8Array(await blob.slice(a, b + len).arrayBuffer());
        const i = findIn(data, p, 0, b - a + 1);
        if (i >= 0) return a + i;
        done += b - a + 1;
        o.onProgress?.(done / total);
      }
    } else {
      for (let b = hi; b >= lo; b -= chunk) {
        if (o.signal?.aborted) return null;
        const a = Math.max(lo, b - chunk + 1);
        const data = new Uint8Array(await blob.slice(a, b + len).arrayBuffer());
        const i = findLastIn(data, p, b - a, 0);
        if (i >= 0) return a + i;
        done += b - a + 1;
        o.onProgress?.(done / total);
      }
    }
  }
  return -1;
}

export interface InspectRow { label: string; one?: string; le?: string; be?: string }

const NA = '—';
const floatText = (v: number, sig: number) => (Number.isFinite(v) ? String(Number(v.toPrecision(sig))) : String(v));
const CONTROL: Record<number, string> = { 0: 'null', 7: 'bell', 8: 'backspace', 9: 'tab', 10: 'line feed', 11: 'vertical tab', 12: 'form feed', 13: 'carriage return', 27: 'escape', 127: 'delete' };
const cpText = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;

/** The UTF-8 character that starts at the first byte, described for people. */
export function utf8At(b: Uint8Array): string {
  if (!b.length) return NA;
  const x = b[0];
  if (x < 0x80) return x < 0x20 || x === 0x7f ? `${cpText(x)} (${CONTROL[x] ?? 'control character'})` : `“${String.fromCharCode(x)}” ${cpText(x)}`;
  if (x < 0xc2) return x < 0xc0 ? 'Middle of a character' : 'Not valid UTF-8';
  const len = x < 0xe0 ? 2 : x < 0xf0 ? 3 : x < 0xf5 ? 4 : 0;
  if (!len) return 'Not valid UTF-8';
  if (b.length < len) return 'Cut off at the end of the file';
  try {
    const ch = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, len));
    return `“${ch}” ${cpText(ch.codePointAt(0)!)} (${len} bytes)`;
  } catch { return 'Not valid UTF-8'; }
}

/** Numbers read from up to 8 bytes at an offset, in little-endian and big-endian order. */
export function inspectBytes(b: Uint8Array): InspectRow[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const has = (n: number) => b.length >= n;
  const pair = (n: number, read: (le: boolean) => string) => (has(n) ? { le: read(true), be: read(false) } : { le: NA, be: NA });
  return [
    { label: 'Binary', one: has(1) ? b[0].toString(2).padStart(8, '0') : NA },
    { label: 'Int8', one: has(1) ? String(v.getInt8(0)) : NA },
    { label: 'UInt8', one: has(1) ? String(v.getUint8(0)) : NA },
    { label: 'Int16', ...pair(2, (le) => String(v.getInt16(0, le))) },
    { label: 'UInt16', ...pair(2, (le) => String(v.getUint16(0, le))) },
    { label: 'Int32', ...pair(4, (le) => String(v.getInt32(0, le))) },
    { label: 'UInt32', ...pair(4, (le) => String(v.getUint32(0, le))) },
    { label: 'Int64', ...pair(8, (le) => String(v.getBigInt64(0, le))) },
    { label: 'UInt64', ...pair(8, (le) => String(v.getBigUint64(0, le))) },
    { label: 'Float32', ...pair(4, (le) => floatText(v.getFloat32(0, le), 9)) },
    { label: 'Float64', ...pair(8, (le) => floatText(v.getFloat64(0, le), 17)) },
    { label: 'UTF-8', one: utf8At(b.subarray(0, 4)) },
  ];
}

/** "0x0001A0" style offsets: at least 8 digits, more for files past 4 GB. */
export const offsetHex = (n: number, digits = 8) => n.toString(16).toUpperCase().padStart(digits, '0');
/** A printable ASCII character for the text column, or a dot. */
export const asciiOf = (b: number) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.');
