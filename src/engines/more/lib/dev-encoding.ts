// Pure helpers for the dev-encoding batch: bytes and UTF-8, Base32, hex, binary, octal and decimal codes,
// code points, escapes, Morse, ROT13, number bases, slugs and hidden characters. No DOM, so they are unit tested.

const encoder = new TextEncoder();
export const utf8 = (s: string) => encoder.encode(s);
export const fmtN = (n: number) => n.toLocaleString('en-US');

/** "line 2, column 5" for an offset in a text (columns count UTF-16 units, as editors do). */
export function lineCol(text: string, offset: number): { line: number; col: number } {
  let line = 1, start = 0;
  for (let i = text.indexOf('\n'); i !== -1 && i < offset; i = text.indexOf('\n', i + 1)) { line++; start = i + 1; }
  return { line, col: offset - start + 1 };
}
export const where = (text: string, offset: number) => { const p = lineCol(text, offset); return `Line ${p.line}, column ${p.col}`; };
/** A character for a message: "x", or its code point when it would be invisible. */
export function shown(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(ch) ? `"${ch}"` : `U+${hex4(cp)}`;
}
export const hex4 = (cp: number) => cp.toString(16).toUpperCase().padStart(4, '0');

// ---------- UTF-8 ----------

/** Where bytes stop being valid UTF-8 (WHATWG rules): the first `max` offsets, and how many bad sequences there are. */
export function invalidUtf8(b: Uint8Array, max = 50): { at: number[]; count: number } {
  const at: number[] = [];
  let count = 0, i = 0;
  const bad = (n: number) => { count++; if (at.length < max) at.push(i); i += n; };
  while (i < b.length) {
    const x = b[i];
    if (x < 0x80) { i++; continue; }
    let need = 0, lo = 0x80, hi = 0xbf;
    if (x >= 0xc2 && x <= 0xdf) need = 1;
    else if (x >= 0xe0 && x <= 0xef) { need = 2; if (x === 0xe0) lo = 0xa0; if (x === 0xed) hi = 0x9f; }
    else if (x >= 0xf0 && x <= 0xf4) { need = 3; if (x === 0xf0) lo = 0x90; if (x === 0xf4) hi = 0x8f; }
    else { bad(1); continue; }
    let j = 1;
    for (; j <= need; j++) {
      const y = b[i + j];
      if (y === undefined || y < (j === 1 ? lo : 0x80) || y > (j === 1 ? hi : 0xbf)) break;
    }
    if (j > need) i += need + 1;
    else bad(j); // the valid start of a sequence counts as one bad character, as decoders show it
  }
  return { at, count };
}

export interface Decoded { text: string; bad: number[]; badCount: number }
/** Bytes as UTF-8 text. A byte order mark is kept, and invalid bytes become U+FFFD and are reported. */
export function decodeUtf8(bytes: Uint8Array): Decoded {
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), bad: [], badCount: 0 }; } catch {
    const { at, count } = invalidUtf8(bytes);
    return { text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), bad: at, badCount: count };
  }
}

/** True when text has no control characters other than tab and line breaks (decoded data that reads as text). */
export const readable = (s: string) => !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u{FFFD}]/u.test(s);
/** Lone surrogates in a JavaScript string, which UTF-8 cannot carry (they become U+FFFD). */
export const loneSurrogates = (s: string) => (s.match(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g) || []).length;
/** Code points in a string, counted without building an array. */
export function codePoints(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { const d = s.charCodeAt(i + 1); if (d >= 0xdc00 && d <= 0xdfff) i++; }
    n++;
  }
  return n;
}

// ---------- joining byte values ----------

const table = (radix: number, width: number, upper = false) =>
  Array.from({ length: 256 }, (_, i) => { const s = i.toString(radix).padStart(width, '0'); return upper ? s.toUpperCase() : s; });
const T = { hex: table(16, 2), HEX: table(16, 2, true), bin: table(2, 8), oct: table(8, 3), dec: table(10, 1) };

/** Each byte through a lookup table, joined with `sep`. Built in chunks so 5 MB stays quick. */
export function joinBytes(bytes: Uint8Array, names: readonly string[], sep: string, prefix = ''): string {
  const chunks: string[] = [];
  const CH = 4096;
  for (let i = 0; i < bytes.length; i += CH) {
    const end = Math.min(bytes.length, i + CH);
    const part: string[] = new Array(end - i);
    for (let k = i; k < end; k++) part[k - i] = prefix + names[bytes[k]];
    chunks.push(part.join(sep));
  }
  return chunks.join(sep);
}

export type Sep = 'none' | 'space' | 'colon' | 'comma' | 'line';
export const SEPS: Record<Sep, string> = { none: '', space: ' ', colon: ':', comma: ', ', line: '\n' };

export function toHex(bytes: Uint8Array, o: { sep?: Sep; upper?: boolean; prefix?: boolean } = {}): string {
  const names = o.upper ? T.HEX : T.hex;
  const sep = SEPS[o.sep ?? 'none'];
  if (!o.prefix) return joinBytes(bytes, names, sep);
  if (!sep) return bytes.length ? `0x${joinBytes(bytes, names, '')}` : '';
  return joinBytes(bytes, names, sep, '0x');
}
export const toBinary = (bytes: Uint8Array, sep: Sep = 'space') => joinBytes(bytes, T.bin, SEPS[sep]);
export const toOctal = (bytes: Uint8Array, sep: Sep = 'space') => joinBytes(bytes, T.oct, SEPS[sep]);
export const toDecimalBytes = (bytes: Uint8Array, sep: Sep = 'space') => joinBytes(bytes, T.dec, SEPS[sep === 'none' ? 'space' : sep]);

// ---------- reading byte values back ----------

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string; at: number };
const fail = (error: string, at: number): { ok: false; error: string; at: number } => ({ ok: false, error, at });

/** Hex bytes back: spaces, colons, commas, dashes, line breaks and 0x or \x prefixes are ignored. */
export const parseHex = (text: string): Parsed<Uint8Array> => {
  const p = parseHexGroups(text);
  return p.ok ? { ok: true, value: p.value.bytes } : p;
};
/** As parseHex, and `short` counts one-digit groups read as a byte with a leading 0 ("4 65" is 04 65). */
export function parseHexGroups(text: string): Parsed<{ bytes: Uint8Array; short: number }> {
  // Prefixes become spaces of the same length, so positions in errors stay right.
  const t = text.replace(/0x|\\x/gi, '  ');
  const tokens = [...t.matchAll(/[^\s:,;\-]+/g)];
  for (const m of tokens) {
    const bad = /[^0-9a-f]/i.exec(m[0]);
    if (bad) return fail(`${shown(bad[0])} is not a hex digit. Hex uses 0 to 9 and A to F.`, m.index + bad.index);
  }
  let digits: string;
  let short = 0;
  // "4 65 6c" style: every group is one byte, so single digits are padded.
  if (tokens.length > 1 && tokens.every((m) => m[0].length <= 2)) {
    digits = tokens.map((m) => { if (m[0].length === 1) short++; return m[0].padStart(2, '0'); }).join('');
  } else digits = tokens.map((m) => m[0]).join('');
  if (digits.length % 2) return fail(`There are ${fmtN(digits.length)} hex digits, an odd number. Each byte needs two.`, -1);
  const out = new Uint8Array(digits.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(digits.substr(i * 2, 2), 16);
  return { ok: true, value: { bytes: out, short } };
}

interface GroupSpec { digits: RegExp; radix: number; width: number; max: number; name: string; prefixes: RegExp; range: string }
export const BINARY: GroupSpec = { digits: /[^01]/, radix: 2, width: 8, max: 255, name: 'binary', prefixes: /0b/gi, range: 'only 0 and 1' };
export const OCTAL: GroupSpec = { digits: /[^0-7]/, radix: 8, width: 3, max: 255, name: 'octal', prefixes: /0o|\\/gi, range: '0 to 7' };

/**
 * Groups of binary or octal digits back to bytes. A group of the full width (8 bits, 3 octal digits) is one byte;
 * a longer group that divides evenly is several. Shorter groups are padded only when `loose`.
 */
export function parseGroups(text: string, spec: GroupSpec, loose = true): Parsed<Uint8Array> {
  const t = text.replace(spec.prefixes, (m) => ' '.repeat(m.length));
  const out: number[] = [];
  for (const m of t.matchAll(/[^\s,;]+/g)) {
    const g = m[0];
    const bad = spec.digits.exec(g);
    if (bad) return fail(`${shown(bad[0])} is not a ${spec.name} digit. Use ${spec.range}.`, m.index + bad.index);
    const parts = g.length > spec.width && g.length % spec.width === 0 ? g.match(new RegExp(`.{${spec.width}}`, 'g'))! : [g];
    if (parts.length === 1 && g.length !== spec.width && !(loose && g.length < spec.width)) {
      return fail(`"${g.length > 24 ? `${g.slice(0, 24)}…` : g}" has ${fmtN(g.length)} digits. Use groups of ${spec.width}.`, m.index);
    }
    for (const [k, p] of parts.entries()) {
      const v = parseInt(p, spec.radix);
      if (v > spec.max) return fail(`${p} is more than ${spec.max.toString(spec.radix)}, the largest byte in ${spec.name}.`, m.index + k * spec.width);
      out.push(v);
    }
  }
  return { ok: true, value: Uint8Array.from(out) };
}

/** True when every group is exactly the full width (or a multiple of it): text that is surely binary or octal. */
export function looksLikeGroups(text: string, spec: GroupSpec, minBytes = 1): boolean {
  const t = text.replace(spec.prefixes, (m) => ' '.repeat(m.length));
  const groups = t.match(/[^\s,;]+/g) || [];
  if (!groups.length) return false;
  let bytes = 0;
  for (const g of groups) {
    if (spec.digits.test(g) || g.length % spec.width) return false;
    for (let i = 0; i < g.length; i += spec.width) { if (parseInt(g.slice(i, i + spec.width), spec.radix) > spec.max) return false; bytes++; }
  }
  return bytes >= minBytes;
}

/** Decimal numbers separated by spaces, commas or semicolons. Each must be at most `max`. */
export function parseDecimals(text: string, max: number): Parsed<number[]> {
  const out: number[] = [];
  for (const m of text.matchAll(/[^\s,;]+/g)) {
    const bad = /[^0-9]/.exec(m[0]);
    if (bad) return fail(`${shown(bad[0])} is not part of a whole number. Separate codes with spaces or commas.`, m.index + bad.index);
    const v = Number(m[0]);
    if (v > max) return fail(`${m[0]} is too large: the largest code is ${fmtN(max)}.`, m.index);
    out.push(v);
  }
  return { ok: true, value: out };
}
export const looksLikeDecimals = (text: string) => /^[\s,;]*\d+(?:[\s,;]+\d+)+[\s,;]*$/.test(text);
/**
 * Whether plain numbers are likely character codes rather than ordinary numbers: all of them up to 255, or at least
 * half of them printable ASCII. "72 105" and "99 97 102 233" are codes; years such as "2026 2027" are not.
 */
export const likelyCodes = (codes: number[]) =>
  codes.every((c) => c <= 255) || codes.filter((c) => c >= 32 && c <= 126).length * 2 >= codes.length;

// ---------- Base32 (RFC 4648) ----------

export const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const BASE32HEX = '0123456789ABCDEFGHIJKLMNOPQRSTUV';

export function base32Encode(bytes: Uint8Array, alphabet = BASE32, pad = true): string {
  // Five bytes make eight characters. Character codes go into one buffer, read as text at the end.
  const A = Uint8Array.from(alphabet, (c) => c.charCodeAt(0));
  const out = new Uint8Array(Math.ceil(bytes.length / 5) * 8);
  let o = 0, i = 0;
  const block = (b0: number, b1: number, b2: number, b3: number, b4: number) => {
    out[o++] = A[b0 >> 3];
    out[o++] = A[((b0 & 7) << 2) | (b1 >> 6)];
    out[o++] = A[(b1 >> 1) & 31];
    out[o++] = A[((b1 & 1) << 4) | (b2 >> 4)];
    out[o++] = A[((b2 & 15) << 1) | (b3 >> 7)];
    out[o++] = A[(b3 >> 2) & 31];
    out[o++] = A[((b3 & 3) << 3) | (b4 >> 5)];
    out[o++] = A[b4 & 31];
  };
  for (; i + 5 <= bytes.length; i += 5) block(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3], bytes[i + 4]);
  const rest = bytes.length - i;
  if (rest) {
    block(bytes[i], bytes[i + 1] ?? 0, bytes[i + 2] ?? 0, bytes[i + 3] ?? 0, 0);
    // 1, 2, 3 or 4 leftover bytes need 2, 4, 5 or 7 characters; the rest of the block is padding.
    const used = [0, 2, 4, 5, 7][rest];
    o -= 8 - used;
    if (pad) while (o % 8) out[o++] = 61;
  }
  return new TextDecoder('latin1').decode(out.subarray(0, o));
}

/** Base32 back to bytes, ignoring white space and letter case. `canonical` is false when the unused bits are not zero. */
export function base32Decode(text: string, alphabet = BASE32): Parsed<{ bytes: Uint8Array; canonical: boolean; padded: boolean }> {
  const lookup = new Map<string, number>();
  for (let i = 0; i < 32; i++) { lookup.set(alphabet[i], i); lookup.set(alphabet[i].toLowerCase(), i); }
  const out = new Uint8Array(Math.ceil((text.length * 5) / 8));
  let n = 0, buffer = 0, bits = 0, chars = 0, pads = 0, firstPad = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') continue;
    if (c === '=') { if (firstPad < 0) firstPad = i; pads++; continue; }
    const v = lookup.get(c);
    if (v === undefined) {
      const other = alphabet === BASE32 ? 'Base32 uses A to Z and 2 to 7.' : 'Base32hex uses 0 to 9 and A to V.';
      return fail(`${shown(c)} is not a Base32 character. ${other}`, i);
    }
    if (firstPad >= 0) return fail('Padding (=) can only come at the end.', firstPad);
    buffer = ((buffer << 5) | v) & 0xffff;
    bits += 5; chars++;
    if (bits >= 8) { out[n++] = (buffer >>> (bits - 8)) & 0xff; bits -= 8; }
  }
  const rest = chars % 8;
  if (rest === 1 || rest === 3 || rest === 6) return fail(`${fmtN(chars)} characters is not a possible Base32 length. Part of it may be missing.`, -1);
  if (pads && (chars + pads) % 8) return fail('The padding is the wrong length for this text.', firstPad);
  const canonical = (buffer & ((1 << bits) - 1)) === 0;
  return { ok: true, value: { bytes: out.slice(0, n), canonical, padded: pads > 0 } };
}

// ---------- code points ----------

export const uPlus = (cp: number) => `U+${hex4(cp)}`;

const CP_TOKEN = /[Uu]\+([0-9A-Fa-f]{1,6})|\\u\{([0-9A-Fa-f]{1,6})\}|\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8})|&#[xX]([0-9A-Fa-f]{1,6});?|&#(\d{1,7});?|0[xX]([0-9A-Fa-f]{1,6})|(\d{1,7})/y;
/**
 * Code points written as U+0041, \u{41}, A (surrogate pairs joined), \U00000041, &#x41;, &#65;, 0x41 or plain 65.
 * `prefixed` says whether any token had a prefix (bare decimals alone are less certain).
 */
export function parseCodePoints(text: string): Parsed<{ cps: number[]; prefixed: boolean; lone: number }> {
  const raw: { v: number; at: number; unit: boolean }[] = [];
  let prefixed = false, i = 0;
  while (i < text.length) {
    if (/[\s,;]/.test(text[i])) { i++; continue; }
    CP_TOKEN.lastIndex = i;
    const m = CP_TOKEN.exec(text);
    if (!m) return fail(`${shown(String.fromCodePoint(text.codePointAt(i)!))} is not a code point. Write U+0041, \\u{41}, &#x41; or 65.`, i);
    const hexv = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[7];
    const v = hexv !== undefined ? parseInt(hexv, 16) : Number(m[6] ?? m[8]);
    if (m[8] === undefined) prefixed = true;
    if (v > 0x10ffff) return fail(`${m[0]} is past U+10FFFF, the last code point.`, i);
    raw.push({ v, at: i, unit: m[3] !== undefined || m[8] !== undefined || m[6] !== undefined });
    i += m[0].length;
  }
  // Surrogate pairs (from \uD83D\uDE00 or UTF-16 numbers) become one code point; a lone half becomes U+FFFD.
  const cps: number[] = [];
  let lone = 0;
  for (let k = 0; k < raw.length; k++) {
    const { v } = raw[k];
    if (v >= 0xd800 && v <= 0xdbff && raw[k + 1] && raw[k + 1].v >= 0xdc00 && raw[k + 1].v <= 0xdfff) {
      cps.push(0x10000 + ((v - 0xd800) << 10) + (raw[k + 1].v - 0xdc00)); k++;
    } else if (v >= 0xd800 && v <= 0xdfff) { cps.push(0xfffd); lone++; } else cps.push(v);
  }
  return { ok: true, value: { cps, prefixed, lone } };
}
/** Joins code points into a string without spreading a huge array into one call. */
export function fromCodePoints(cps: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < cps.length; i += 4096) out.push(String.fromCodePoint(...cps.slice(i, i + 4096)));
  return out.join('');
}

// ---------- escapes ----------

export type EscapeStyle = 'js' | 'es6' | 'python' | 'css' | 'html';
const hexU = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, '0');

/** Escapes every non-ASCII character (and invisible controls), or every character with `all`. */
export function escapeText(text: string, style: EscapeStyle, all = false): { text: string; count: number } {
  let count = 0;
  const out: string[] = [];
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0)!;
    const plain = !all && ((cp >= 0x20 && cp < 0x7f) || cp === 0x0a || cp === 0x09 || cp === 0x0d);
    if (plain) {
      // The escape character itself is escaped, so the result reads back to the same text.
      if (ch === '\\' && style !== 'html') { out.push('\\\\'); count++; } else if (ch === '&' && style === 'html') { out.push('&amp;'); count++; } else out.push(ch);
      continue;
    }
    count++;
    switch (style) {
      case 'js':
        if (cp > 0xffff) { const h = Math.floor((cp - 0x10000) / 0x400) + 0xd800, l = ((cp - 0x10000) % 0x400) + 0xdc00; out.push(`\\u${hexU(h, 4)}\\u${hexU(l, 4)}`); } else out.push(`\\u${hexU(cp, 4)}`);
        break;
      case 'es6': out.push(`\\u{${hexU(cp, 1)}}`); break;
      case 'python': out.push(cp > 0xffff ? `\\U${hexU(cp, 8)}` : `\\u${hexU(cp, 4)}`); break;
      case 'css': {
        // A space ends the escape when the next character could be read as part of it.
        const next = chars[i + 1];
        out.push(`\\${hexU(cp, 1)}${next !== undefined && /[0-9a-fA-F\s]/.test(next) ? ' ' : ''}`);
        break;
      }
      default: out.push(`&#x${hexU(cp, 1)};`);
    }
  }
  return { text: out.join(''), count };
}

const SIMPLE: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', "'": "'", '"': '"', '\\': '\\', '/': '/' };
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u{a0}' };
const RE_JS = /\\u\{([0-9a-fA-F]{1,6})\}|\\u([0-9a-fA-F]{4})|\\U([0-9a-fA-F]{8})|\\x([0-9a-fA-F]{2})|\\([nrtbfv0'"\\/])/g;
const RE_CSS = /\\([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|\\([^\n0-9a-fA-F])/g;
const RE_HTML = /&#[xX]([0-9a-fA-F]{1,6});|&#(\d{1,7});|&(amp|lt|gt|quot|apos|nbsp);/g;

/**
 * Which kind of escapes a text holds, if any: JavaScript-like first, then HTML. CSS escapes (a backslash and hex
 * digits) also appear in ordinary text such as C:\data, so they count only when `css` says CSS was chosen.
 */
export function detectEscapes(text: string, css = false): EscapeStyle | null {
  if (/\\u\{[0-9a-fA-F]{1,6}\}|\\u[0-9a-fA-F]{4}|\\U[0-9a-fA-F]{8}|\\x[0-9a-fA-F]{2}/.test(text)) return 'js';
  if (/&#[xX][0-9a-fA-F]{1,6};|&#\d{1,7};/.test(text)) return 'html';
  if (css && /\\[0-9a-fA-F]{1,6}/.test(text)) return 'css';
  return null;
}

/** Escapes back to text. JavaScript, ES6 and Python read the same way; CSS and HTML have their own forms. */
export function unescapeText(text: string, style: EscapeStyle): { text: string; count: number; lone: number; bad: string[] } {
  let count = 0;
  const bad: string[] = [];
  const cp = (v: number, m: string) => {
    if (v > 0x10ffff) { bad.push(m); return m; }
    count++;
    return String.fromCodePoint(v);
  };
  let out: string;
  if (style === 'css') out = text.replace(RE_CSS, (m, h, other) => (h ? (parseInt(h, 16) === 0 ? (count++, '\u{fffd}') : cp(parseInt(h, 16), m)) : (count++, other)));
  else if (style === 'html') out = text.replace(RE_HTML, (m, h, d, name) => (name ? (count++, NAMED[name]) : cp(h ? parseInt(h, 16) : Number(d), m)));
  else out = text.replace(RE_JS, (m, braces, u4, u8, x2, simple) => (simple !== undefined ? (count++, SIMPLE[simple]) : cp(parseInt(braces ?? u4 ?? u8 ?? x2, 16), m)));
  // \uD83D\uDE00 arrives as two halves that JavaScript joins by itself; only unpaired halves are left to report.
  return { text: out, count, lone: loneSurrogates(out), bad };
}

// ---------- Morse code ----------

export const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...',
  ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', _: '..--.-', '"': '.-..-.', $: '...-..-', '@': '.--.-.',
};
const FROM_MORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
// Typographic quotes and dashes are sent as their plain forms.
const MORSE_FOLD: Record<string, string> = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '×': 'X' };

export type MorseWordSep = 'slash' | 'bar' | 'spaces' | 'line';
const WORD_SEP: Record<MorseWordSep, string> = { slash: ' / ', bar: ' | ', spaces: '   ', line: '\n' };

export function toMorse(text: string, wordSep: MorseWordSep = 'slash'): { text: string; skipped: string[]; letters: number; words: number } {
  const skipped = new Set<string>();
  let letters = 0, words = 0;
  const sep = WORD_SEP[wordSep];
  const lines: string[] = [];
  // Accents are dropped first (é is sent as E), in one pass over the whole text.
  for (const line of text.normalize('NFD').replace(/\p{M}/gu, '').replace(/\r\n?/g, '\n').split('\n')) {
    const out: string[] = [];
    for (const word of line.split(/\s+/)) {
      if (!word) continue;
      const codes: string[] = [];
      for (const ch of word) {
        const c = MORSE[(MORSE_FOLD[ch] ?? ch).toUpperCase()];
        if (c) { codes.push(c); letters++; } else skipped.add(ch);
      }
      if (codes.length) { out.push(codes.join(' ')); words++; }
    }
    // Words on separate lines stay on separate lines.
    if (out.length) lines.push(out.join(sep));
  }
  return { text: lines.join('\n'), skipped: [...skipped], letters, words };
}

/** Dots, dashes and separators only (typographic dots and dashes count too). */
export const looksLikeMorse = (text: string) => /^[\s.\-·•∙‧_−–—/|]+$/.test(text) && /[.\-·•∙‧_−–—]/.test(text);

export function fromMorse(text: string): { text: string; unknown: string[]; letters: number; words: number } {
  const unknown = new Set<string>();
  let letters = 0, words = 0;
  const norm = text.replace(/[·•∙‧]/g, '.').replace(/[_−–—]/g, '-').replace(/\r\n?/g, '\n');
  const out = norm.split('\n').map((line) => line.split(/\s*[/|]\s*|\s{3,}|\t/).map((word) => word.trim()).filter(Boolean).map((word) => {
    words++;
    return word.split(/\s+/).map((code) => {
      const ch = FROM_MORSE[code];
      if (ch) { letters++; return ch; }
      unknown.add(code);
      return `[${code}]`;
    }).join('');
  }).join(' ')).join('\n');
  return { text: out, unknown: [...unknown], letters, words };
}

/** Length in dot units (dot 1, dash 3, gaps 1, 3 and 7), the standard PARIS timing. */
export function morseUnits(morse: string): number {
  let units = 0;
  for (const line of morse.split('\n')) {
    const words = line.split(/\s*[/|]\s*|\s{3,}/).filter((w) => w.trim());
    words.forEach((w, wi) => {
      const letters = w.trim().split(/\s+/);
      letters.forEach((l, li) => {
        for (let k = 0; k < l.length; k++) units += (l[k] === '-' ? 3 : 1) + (k < l.length - 1 ? 1 : 0);
        if (li < letters.length - 1) units += 3;
      });
      if (wi < words.length - 1) units += 7;
    });
  }
  return units;
}

// ---------- ROT13 and Caesar shifts ----------

/** Shifts A to Z (and a to z) by `shift` places; digits by 5 when `digits` (ROT5, which with ROT13 makes ROT18). */
export function rotate(text: string, shift: number, digits = false): { text: string; letters: number; digits: number } {
  const k = ((shift % 26) + 26) % 26;
  let L = 0, D = 0;
  const out = text.replace(digits ? /[A-Za-z0-9]/g : /[A-Za-z]/g, (c) => {
    const n = c.charCodeAt(0);
    if (n <= 57) { D++; return String.fromCharCode(48 + ((n - 48 + 5) % 10)); }
    L++;
    const base = n >= 97 ? 97 : 65;
    return String.fromCharCode(base + ((n - base + k) % 26));
  });
  return { text: out, letters: L, digits: D };
}

// ---------- number bases ----------

export const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
export const baseName = (b: number) => ({ 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hexadecimal' } as Record<number, string>)[b];
export function digitRange(base: number): string {
  if (base <= 10) return `0 to ${base - 1}`;
  return `0 to 9 and A to ${DIGITS[base - 1].toUpperCase()}`;
}

export interface ReadNumber { value: bigint; base: number; prefix?: string }
/**
 * A whole number of any size in base 2 to 36. Spaces, underscores, commas and apostrophes between digits are ignored.
 * A 0x, 0o or 0b prefix wins over `base` when its letter is not a digit of that base.
 */
export function readBigInt(input: string, base: number, maxDigits = 10_000): Parsed<ReadNumber> {
  let s = input.trim();
  let neg = false;
  const sign = /^[-−+]/.exec(s);
  if (sign) { neg = sign[0] !== '+'; s = s.slice(1).trimStart(); }
  let prefix: string | undefined;
  const p = /^0([xob])/i.exec(s);
  const prefixBase = p ? ({ x: 16, o: 8, b: 2 } as Record<string, number>)[p[1].toLowerCase()] : 0;
  if (p && DIGITS.indexOf(p[1].toLowerCase()) >= base) { prefix = p[0].toLowerCase(); base = prefixBase; s = s.slice(2); }
  const offset = input.length - s.length;
  const digits = s.replace(/[\s_,']/g, '').toLowerCase();
  if (!digits) return fail('There are no digits.', -1);
  for (let i = 0; i < s.length; i++) {
    const c = s[i].toLowerCase();
    if (/[\s_,']/.test(c)) continue;
    if (c === '.') return fail('Use a whole number: this converter does not take fractions.', offset + i);
    const d = DIGITS.indexOf(c);
    if (d < 0 || d >= base) return fail(`${shown(s[i])} is not a digit in base ${base}. Base ${base} uses ${digitRange(base)}.`, offset + i);
  }
  if (digits.length > maxDigits) return fail(`Use up to ${fmtN(maxDigits)} digits.`, -1);
  const v = parseDigits(digits, base);
  return { ok: true, value: { value: neg ? -v : v, base, prefix } };
}

function parseDigits(digits: string, base: number): bigint {
  if (base === 10) return BigInt(digits);
  if (base === 16) return BigInt(`0x${digits}`);
  if (base === 8) return BigInt(`0o${digits}`);
  if (base === 2) return BigInt(`0b${digits}`);
  // Other bases a chunk at a time: each chunk is small enough to be exact as a plain number.
  const k = Math.floor(52 / Math.log2(base));
  let n = 0n;
  for (let i = 0; i < digits.length; i += k) {
    const part = digits.slice(i, i + k);
    n = n * BigInt(base) ** BigInt(part.length) + BigInt(parseInt(part, base));
  }
  return n;
}

/** A number in a base, with an optional group size and separator ("1111 0000", "1,000,000"). */
export function formatBigInt(n: bigint, base: number, o: { upper?: boolean; group?: boolean } = {}): string {
  const neg = n < 0n;
  let s = (neg ? -n : n).toString(base);
  if (o.upper) s = s.toUpperCase();
  if (o.group) {
    const size = base === 2 || base === 16 ? 4 : 3;
    const sep = base === 10 ? ',' : ' ';
    const head = s.length % size;
    const groups = head ? [s.slice(0, head)] : [];
    for (let i = head; i < s.length; i += size) groups.push(s.slice(i, i + size));
    s = groups.join(sep);
  }
  return (neg ? '-' : '') + s;
}

export const bitLength = (n: bigint) => (n < 0n ? -n : n).toString(2).length;

/** Two's complement of a negative number in the smallest of 8, 16, 32, 64… bits that holds it. */
export function twosComplement(n: bigint): { bits: number; value: bigint } {
  let bits = 8;
  while (-(1n << BigInt(bits - 1)) > n) bits *= 2;
  return { bits, value: (1n << BigInt(bits)) + n };
}

// ---------- slugs ----------

const TRANSLIT: Record<string, string> = {
  ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ħ: 'h', ŀ: 'l', ŋ: 'ng', ſ: 's', ƒ: 'f', ĸ: 'k',
  // Russian, Ukrainian and Belarusian
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'yo', є: 'ye', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'yi', й: 'y', к: 'k',
  л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ў: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  // Greek
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p',
  ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o',
};

const EDGES = { '-': /^-+|-+$/g, _: /^_+|_+$/g };
export interface SlugOptions { sep?: '-' | '_'; lower?: boolean; max?: number; and?: boolean }
/** One line of text as a URL slug. `dropped` lists letters and digits it could not spell in Latin letters. */
export function slug(text: string, o: SlugOptions = {}): { slug: string; dropped: string[] } {
  const sep = o.sep ?? '-';
  // Letters with no decomposition first (ß, ł, Cyrillic, Greek), keeping capitals when case is kept.
  let t = text.replace(/[^\x00-\x7F]/g, (ch) => {
    const low = ch.toLowerCase();
    const r = TRANSLIT[low];
    if (r === undefined) return ch;
    return ch !== low && r ? r[0].toUpperCase() + r.slice(1) : r;
  });
  t = t.normalize('NFKD').replace(/\p{M}/gu, '');
  // Second pass: letters that only appear after decomposition (Greek with accents, ligatures).
  t = t.replace(/[^\x00-\x7F]/g, (ch) => TRANSLIT[ch.toLowerCase()] ?? ch);
  // The spaces around "and" join the separators next to it, so "A & B" and "A&B" both give a-and-b.
  if (o.and ?? true) t = t.replace(/&/g, ' and ');
  t = t.replace(/['’`´]/g, '');
  const dropped = [...new Set(t.match(/[^\x00-\x7F]/gu)?.filter((c) => /[\p{L}\p{N}]/u.test(c)) ?? [])];
  let s = t.replace(/[^A-Za-z0-9]+/g, sep).replace(EDGES[sep], '');
  if (o.lower ?? true) s = s.toLowerCase();
  const max = o.max ?? 0;
  if (max > 0 && s.length > max) {
    let cut = s.slice(0, max);
    // End at a whole word when one fits, rather than in the middle of one.
    if (s[max] !== sep && cut.includes(sep)) cut = cut.slice(0, cut.lastIndexOf(sep));
    s = cut.replace(EDGES[sep], '');
  }
  return { slug: s, dropped };
}
