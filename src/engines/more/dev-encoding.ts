// Engines for src/tools/more/dev-encoding.ts: encoders and decoders, Unicode tools, Morse, ROT13, number bases,
// slugs and the find-and-extract regex tools. The pure work lives in ./lib/dev-encoding*.ts (unit tested).
import { num, rng, seg, sel, tog, txt } from '../kit';
import type { TextEngine, TextResult } from '../text';
import {
  BASE32, BASE32HEX, BINARY, OCTAL, base32Decode, base32Encode, baseName, bitLength, codePoints, decodeUtf8, detectEscapes, escapeText,
  fmtN, formatBigInt, fromCodePoints, fromMorse, joinBytes, likelyCodes, looksLikeDecimals, looksLikeGroups, looksLikeMorse, loneSurrogates, morseUnits,
  parseCodePoints, parseDecimals, parseGroups, parseHexGroups, readBigInt, readable, rotate, slug, toBinary, toDecimalBytes, toHex, toMorse,
  toOctal, twosComplement, uPlus, unescapeText, utf8, where, type EscapeStyle, type MorseWordSep, type Sep,
} from './lib/dev-encoding';
import { asciiName, CONTROLS, graphemes, inspect, KINDS, sentenceName, visualize, clean } from './lib/dev-encoding-unicode';
import { asConstructor, asLiteral, escapeLines, escapeRegex, runJob, type RegexJob, type SplitKeep } from './lib/dev-encoding-regex';

type Message = NonNullable<TextResult['message']>;
type Row = [string, string];
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const info = (title: string, text?: string): Message => ({ tone: 'info', title, text });
const plural = (n: number, one: string, many = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : many}`;
const TEXT_ACCEPT = '.txt,.text,.md,.csv,.tsv,.log,.json,.xml,.yaml,.yml,.html,.htm,.js,.ts,.css,.sql,.ini,.conf,text/*';
const hex2 = (b: number) => b.toString(16).toUpperCase().padStart(2, '0');

/** "Line 2, column 5: …" when the place is known. */
const at = (input: string, offset: number, error: string) => (offset >= 0 ? `${where(input, offset)}: ${error}` : error);

// The result box shows a 5 MB paste comfortably; anything much longer (binary of a big file) becomes a download.
export const SHOW_LIMIT = 6_000_000;
export function sized(r: TextResult): TextResult {
  if (!r.output || r.output.length <= SHOW_LIMIT) return r;
  const note = `The result has ${fmtN(r.output.length)} characters, too many to show here. Download it below.`;
  return {
    ...r, output: undefined,
    file: { blob: new Blob([r.output], { type: 'text/plain;charset=utf-8' }), name: r.outputName ?? 'result.txt' },
    message: r.message ? { ...r.message, text: `${r.message.text ?? ''} ${note}`.trim() } : info('Ready to download', note),
  };
}

/** A note when text cannot become UTF-8 exactly (lone surrogate halves turn into U+FFFD). */
function surrogateNote(s: string): Message | undefined {
  const n = loneSurrogates(s);
  return n ? { tone: 'warning', title: `The text has ${plural(n, 'broken character')}`, text: 'A lone surrogate half cannot be stored as UTF-8, so it was encoded as U+FFFD, the replacement character.' } : undefined;
}

/** Decoded bytes as text, with a warning and the bytes listed when they are not valid UTF-8. */
export function bytesResult(bytes: Uint8Array, outputName: string, message?: Message): TextResult {
  const d = decodeUtf8(bytes);
  const stats: Row[] = [['Bytes', fmtN(bytes.length)], ['Characters', fmtN(codePoints(d.text))]];
  if (!d.badCount) return { output: d.text, outputName, stats, message };
  const list = d.bad.slice(0, 20).map((i) => `byte ${fmtN(i + 1)} (${hex2(bytes[i])})`).join(', ') + (d.badCount > 20 ? ` and ${fmtN(d.badCount - 20)} more` : '');
  const shownBytes = toHex(bytes.subarray(0, 4096), { sep: 'space', upper: true }) + (bytes.length > 4096 ? ` … and ${plural(bytes.length - 4096, 'more byte')}` : '');
  return {
    output: d.text, outputName, stats,
    rows: [['Not valid UTF-8 at', list], ['Bytes (hex)', shownBytes]],
    message: {
      tone: 'warning', title: 'These bytes are not valid UTF-8 text',
      text: `${plural(d.badCount, 'sequence')} could not be read and ${d.badCount === 1 ? 'shows' : 'show'} as \u{FFFD}. The bytes are listed below. They may be binary data, or text in another encoding such as Windows-1252.`,
    },
  };
}

/** Joins a value per code point, in chunks so a 5 MB text stays quick. */
function perCodePoint(s: string, f: (cp: number) => string, sep: string): { text: string; count: number; nonAscii: number } {
  const chunks: string[] = [];
  let part: string[] = [];
  let count = 0, nonAscii = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp > 127) nonAscii++;
    part.push(f(cp));
    count++;
    if (part.length === 4096) { chunks.push(part.join(sep)); part = []; }
  }
  if (part.length) chunks.push(part.join(sep));
  return { text: chunks.join(sep), count, nonAscii };
}

const direction = (thing: string) => seg('mode', 'Direction', 'auto', [['auto', 'Auto'], ['encode', `To ${thing}`], ['decode', 'To text']]);
const autoNote = (what: string, encodeLabel: string) => info(`Read as ${what}`, `It was turned back into text. Choose "${encodeLabel}" to encode it instead.`);

// ---------- the regex tools run in a worker, so a runaway pattern can be stopped ----------

const LIMIT_MS = 4000;
const TOO_SLOW: TextResult = bad('This pattern took too long', `It was stopped after ${LIMIT_MS / 1000} seconds. Patterns with nested repeats, such as (a+)+, can run for ever on some texts. Try a simpler pattern or a shorter text.`);
let worker: Worker | null = null;
let workerFailed = false;
let pending: { id: number; job: RegexJob; resolve: (r: TextResult) => void; timer: ReturnType<typeof setTimeout> } | null = null;
let jobIds = 0;
function settle(r: TextResult) {
  if (!pending) return;
  clearTimeout(pending.timer);
  const p = pending;
  pending = null;
  p.resolve(r);
}
function stopWorker() { worker?.terminate(); worker = null; }
/** Runs a regex job off the main thread; a newer job replaces an unfinished one, and a slow one is stopped. */
function inWorker(job: RegexJob): Promise<TextResult> {
  if (typeof Worker === 'undefined' || workerFailed) return Promise.resolve(runJob(job));
  if (pending) { stopWorker(); settle({}); }
  if (!worker) {
    try {
      worker = new Worker(new URL('./lib/dev-encoding-regex-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      workerFailed = true;
      return Promise.resolve(runJob(job));
    }
    worker.onmessage = (e: MessageEvent<{ id: number; result: TextResult }>) => { if (pending && e.data.id === pending.id) settle(e.data.result); };
    // If the worker cannot start at all, the job runs here instead.
    worker.onerror = (e) => { e.preventDefault(); workerFailed = true; stopWorker(); if (pending) settle(runJob(pending.job)); };
  }
  return new Promise((resolve) => {
    const id = ++jobIds;
    const timer = setTimeout(() => { stopWorker(); settle(TOO_SLOW); }, LIMIT_MS);
    pending = { id, job, resolve, timer };
    worker!.postMessage({ id, job });
  });
}

// ---------- ASCII table names ----------

const ASCII_ALIAS: Record<number, string> = {
  0x22: 'double quote', 0x23: 'hash', 0x27: 'single quote', 0x2d: 'hyphen or minus', 0x2e: 'period', 0x2f: 'slash', 0x40: 'at sign',
  0x5c: 'backslash', 0x5e: 'caret', 0x5f: 'underscore', 0x60: 'backtick', 0x7c: 'pipe',
};
const C_ESCAPE: Record<number, string> = { 0: '\\0', 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };
export function asciiRow(c: number): string[] {
  const char = c < 32 ? CONTROLS[c][0] : c === 127 ? 'DEL' : c === 32 ? 'SP' : String.fromCharCode(c);
  const extra = ASCII_ALIAS[c] ?? C_ESCAPE[c];
  const name = sentenceName(asciiName(c)) + (extra ? ` (${extra})` : '');
  return [String(c), hex2(c), char, c.toString(8).padStart(3, '0'), c.toString(2).padStart(8, '0'), name];
}

// ---------- engines ----------

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'base32-converter': () => ({
    input: 'text',
    placeholder: 'Type text to encode, or paste Base32 to decode',
    sample: 'Hello from Locraft',
    accept: '.txt,.b32,text/plain',
    options: [
      seg('mode', 'Direction', 'auto', [['auto', 'Auto'], ['encode', 'Encode'], ['decode', 'Decode']]),
      seg('variant', 'Alphabet', 'base32', [['base32', 'Base32'], ['hex', 'Base32hex']]),
      tog('pad', 'Padding (=)', true),
      tog('lower', 'Lower case', false),
    ],
    run: (s, o) => {
      if (!s) return {};
      const hexAlphabet = o.variant === 'hex';
      const alphabet = hexAlphabet ? BASE32HEX : BASE32;
      const label = hexAlphabet ? 'Base32hex' : 'Base32';
      let mode = String(o.mode);
      let note: Message | undefined;
      if (mode === 'auto') {
        const d = base32Decode(s.trim(), alphabet);
        const core = s.replace(/[\s=]/g, '');
        // Base32 is all one case and canonical. Without padding it must be long enough and hold a digit, so that
        // a word such as "password" (valid Base32 letters) is encoded rather than read as "x%+:#".
        const sure = d.ok && d.value.canonical && d.value.bytes.length > 0 && (d.value.padded || (core.length >= 8 && /\d/.test(core)))
          && (core === core.toUpperCase() || core === core.toLowerCase());
        const text = sure ? decodeUtf8(d.value.bytes) : null;
        if (text && !text.badCount && readable(text.text)) { mode = 'decode'; note = autoNote(label, 'Encode'); } else mode = 'encode';
      }
      if (mode === 'decode') {
        const d = base32Decode(s.trim(), alphabet);
        if (!d.ok) return bad(`This is not valid ${label}`, at(s.trim(), d.at, d.error));
        const r = bytesResult(d.value.bytes, 'decoded.txt', note);
        if (!d.value.canonical && !r.message) r.message = info('The last character has extra bits set', 'Some encoders write it this way. The text was still decoded.');
        return sized(r);
      }
      const bytes = utf8(s);
      let out = base32Encode(bytes, alphabet, !!o.pad);
      if (o.lower) out = out.toLowerCase();
      return sized({ output: out, outputName: 'base32.txt', stats: [['Text bytes', fmtN(bytes.length)], [`${label} length`, fmtN(out.length)]], message: surrogateNote(s) });
    },
  }),

  'hex-encoder': () => ({
    input: 'text',
    placeholder: 'Type or paste text to turn into hex',
    sample: 'Hello, world',
    accept: TEXT_ACCEPT,
    options: [
      seg('sep', 'Separator', 'none', [['none', 'None'], ['space', 'Space'], ['colon', 'Colon']]),
      seg('case', 'Letters', 'lower', [['lower', 'Lower case'], ['upper', 'Upper case']]),
      tog('prefix', '0x prefix', false),
    ],
    run: (s, o) => {
      if (!s) return {};
      const bytes = utf8(s);
      const out = toHex(bytes, { sep: o.sep as Sep, upper: o.case === 'upper', prefix: !!o.prefix });
      return sized({ output: out, outputName: 'hex.txt', stats: [['Characters', fmtN(codePoints(s))], ['Bytes', fmtN(bytes.length)]], message: surrogateNote(s) });
    },
  }),

  'hex-decoder': () => ({
    input: 'text',
    placeholder: 'Paste hex, such as 48 65 6c 6c 6f or 0x48656c6c6f',
    sample: '4c 6f 63 72 61 66 74 20 e2 9c 93',
    accept: '.txt,.hex,text/plain',
    options: [],
    run: (s) => {
      if (!s.trim()) return {};
      const p = parseHexGroups(s);
      if (!p.ok) return bad('This is not valid hex', at(s, p.at, p.error));
      // A cut-off paste ("6c 6c 6") would otherwise give a different byte without a word.
      const short: Message | undefined = p.value.short
        ? info(`${plural(p.value.short, 'group has', 'groups have')} one digit`, 'Each was read as a byte with a leading 0, so 6 became 06. Check that nothing was cut off.')
        : undefined;
      return sized(bytesResult(p.value.bytes, 'decoded.txt', short));
    },
  }),

  'text-to-binary': () => ({
    input: 'text',
    placeholder: 'Type text to turn into binary, or paste binary such as 01001000 01101001',
    sample: 'Hi there',
    accept: TEXT_ACCEPT,
    options: [direction('binary'), seg('sep', 'Separator', 'space', [['space', 'Space'], ['none', 'None'], ['line', 'New line']])],
    run: (s, o) => {
      if (!s.trim()) return {};
      const decode = o.mode === 'decode' || (o.mode === 'auto' && looksLikeGroups(s, BINARY));
      if (decode) {
        const p = parseGroups(s, BINARY);
        if (!p.ok) return bad('This is not valid binary', at(s, p.at, p.error));
        return sized(bytesResult(p.value, 'decoded.txt', o.mode === 'auto' ? autoNote('binary', 'To binary') : undefined));
      }
      const bytes = utf8(s);
      return sized({ output: toBinary(bytes, o.sep as Sep), outputName: 'binary.txt', stats: [['Characters', fmtN(codePoints(s))], ['Bytes', fmtN(bytes.length)]], message: surrogateNote(s) });
    },
  }),

  'text-to-octal': () => ({
    input: 'text',
    placeholder: 'Type text to turn into octal, or paste octal such as 110 151',
    sample: 'Hi there',
    accept: TEXT_ACCEPT,
    options: [direction('octal'), seg('sep', 'Separator', 'space', [['space', 'Space'], ['none', 'None'], ['line', 'New line'], ['escape', 'Backslashes']])],
    run: (s, o) => {
      if (!s.trim()) return {};
      let decode = o.mode === 'decode';
      if (o.mode === 'auto' && looksLikeGroups(s, OCTAL, 2)) {
        // Three-digit numbers could be ordinary text, so they count as octal only when they decode to readable text.
        const p = parseGroups(s, OCTAL);
        decode = p.ok && readable(decodeUtf8(p.value).text) && !decodeUtf8(p.value).badCount;
      }
      if (decode) {
        const p = parseGroups(s, OCTAL);
        if (!p.ok) return bad('This is not valid octal', at(s, p.at, p.error));
        return sized(bytesResult(p.value, 'decoded.txt', o.mode === 'auto' ? autoNote('octal', 'To octal') : undefined));
      }
      const bytes = utf8(s);
      const out = o.sep === 'escape' ? joinBytes(bytes, Array.from({ length: 256 }, (_, i) => i.toString(8).padStart(3, '0')), '', '\\') : toOctal(bytes, o.sep as Sep);
      return sized({ output: out, outputName: 'octal.txt', stats: [['Characters', fmtN(codePoints(s))], ['Bytes', fmtN(bytes.length)]], message: surrogateNote(s) });
    },
  }),

  'text-to-ascii-codes': () => ({
    input: 'text',
    placeholder: 'Type text to see its codes, or paste codes such as 72 105',
    sample: 'Hello',
    accept: TEXT_ACCEPT,
    options: [
      direction('codes'),
      seg('unit', 'Codes for', 'points', [['points', 'Code points'], ['bytes', 'UTF-8 bytes']]),
      seg('sep', 'Separator', 'space', [['space', 'Space'], ['comma', 'Comma'], ['line', 'New line']]),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const bytesMode = o.unit === 'bytes';
      const max = bytesMode ? 255 : 0x10ffff;
      const readCodes = (codes: number[]): string | Uint8Array => {
        if (bytesMode) return Uint8Array.from(codes);
        // UTF-16 halves written as numbers (55357 56832) join into one character.
        const cps: number[] = [];
        for (let i = 0; i < codes.length; i++) {
          const v = codes[i], w = codes[i + 1];
          if (v >= 0xd800 && v <= 0xdbff && w >= 0xdc00 && w <= 0xdfff) { cps.push(0x10000 + ((v - 0xd800) << 10) + (w - 0xdc00)); i++; } else cps.push(v >= 0xd800 && v <= 0xdfff ? 0xfffd : v);
        }
        return fromCodePoints(cps);
      };
      let decode = o.mode === 'decode';
      if (o.mode === 'auto' && looksLikeDecimals(s)) {
        const p = parseDecimals(s, max);
        if (p.ok && likelyCodes(p.value)) {
          const r = readCodes(p.value);
          const text = typeof r === 'string' ? r : decodeUtf8(r).badCount ? '\u{0}' : decodeUtf8(r).text;
          decode = readable(text);
        }
      }
      if (decode) {
        const p = parseDecimals(s, max);
        if (!p.ok) return bad('These are not valid codes', at(s, p.at, p.error));
        const high = p.value.filter((v) => v > 127).length;
        const note: Message | undefined = high
          ? { tone: 'warning', title: `${plural(high, 'code is', 'codes are')} above 127, so not ASCII`, text: bytesMode ? 'They were read as UTF-8 bytes.' : 'They were read as Unicode code points.' }
          : o.mode === 'auto' ? autoNote('character codes', 'To codes') : undefined;
        const r = readCodes(p.value);
        if (typeof r !== 'string') return sized(bytesResult(r, 'decoded.txt', note));
        return sized({ output: r, outputName: 'decoded.txt', stats: [['Codes', fmtN(p.value.length)], ['Characters', fmtN(codePoints(r))]], message: note });
      }
      const sep = o.sep === 'comma' ? ', ' : o.sep === 'line' ? '\n' : ' ';
      if (bytesMode) {
        const bytes = utf8(s);
        const nonAscii = perCodePoint(s, () => '', '').nonAscii;
        return sized({
          output: toDecimalBytes(bytes, o.sep as Sep), outputName: 'codes.txt',
          stats: [['Characters', fmtN(codePoints(s))], ['Codes', fmtN(bytes.length)], ...(nonAscii ? [['Not ASCII', fmtN(nonAscii)] as Row] : [])],
          message: nonAscii ? { tone: 'warning', title: `${plural(nonAscii, 'character is', 'characters are')} not ASCII`, text: 'Each takes 2 to 4 UTF-8 bytes, so it shows as several numbers above 127.' } : surrogateNote(s),
        });
      }
      const r = perCodePoint(s, String, sep);
      return sized({
        output: r.text, outputName: 'codes.txt',
        stats: [['Characters', fmtN(r.count)], ...(r.nonAscii ? [['Not ASCII', fmtN(r.nonAscii)] as Row] : [])],
        message: r.nonAscii ? { tone: 'warning', title: `${plural(r.nonAscii, 'character is', 'characters are')} not ASCII`, text: 'Their numbers are Unicode code points above 127. ASCII codes only go from 0 to 127.' } : undefined,
      });
    },
  }),

  'text-to-unicode-code-points': () => ({
    input: 'text',
    placeholder: 'Type text to see its code points, or paste U+0048 U+0069',
    sample: 'Café ☕',
    accept: TEXT_ACCEPT,
    options: [direction('code points'), seg('sep', 'Separator', 'space', [['space', 'Space'], ['comma', 'Comma'], ['line', 'New line']])],
    run: (s, o) => {
      if (!s.trim()) return {};
      let decode = o.mode === 'decode';
      if (o.mode === 'auto') {
        const p = parseCodePoints(s);
        decode = p.ok && (p.value.prefixed || (p.value.cps.length >= 2 && likelyCodes(p.value.cps) && readable(fromCodePoints(p.value.cps))));
      }
      if (decode) {
        const p = parseCodePoints(s);
        if (!p.ok) return bad('These are not valid code points', at(s, p.at, p.error));
        const text = fromCodePoints(p.value.cps);
        const message: Message | undefined = p.value.lone
          ? { tone: 'warning', title: `${plural(p.value.lone, 'lone surrogate')} replaced`, text: 'U+D800 to U+DFFF are halves of UTF-16 pairs, not characters. Each unpaired half became U+FFFD.' }
          : o.mode === 'auto' ? autoNote('code points', 'To code points') : undefined;
        return sized({ output: text, outputName: 'decoded.txt', stats: [['Code points', fmtN(p.value.cps.length)], ['UTF-16 units', fmtN(text.length)]], message });
      }
      const r = perCodePoint(s, uPlus, o.sep === 'comma' ? ', ' : o.sep === 'line' ? '\n' : ' ');
      const lone = loneSurrogates(s);
      return sized({
        output: r.text, outputName: 'code-points.txt',
        stats: [['Code points', fmtN(r.count)], ['UTF-16 units', fmtN(s.length)]],
        message: lone ? { tone: 'warning', title: `The text has ${plural(lone, 'lone surrogate')}`, text: 'They are listed as U+D800 to U+DFFF, but they are broken halves of characters.' } : undefined,
      });
    },
  }),

  'unicode-escape-converter': () => ({
    input: 'text',
    placeholder: 'Type text to escape, or paste escapes such as caf\\u00e9 or caf&#xE9;',
    sample: 'Café, naïve, 😀',
    accept: TEXT_ACCEPT,
    options: [
      seg('mode', 'Direction', 'auto', [['auto', 'Auto'], ['encode', 'Escape'], ['decode', 'Unescape']]),
      sel('style', 'Style', 'js', [
        ['js', '\\uXXXX (JavaScript, JSON, Java)'], ['es6', '\\u{…} (modern JavaScript)'], ['python', '\\uXXXX and \\UXXXXXXXX (Python, C)'],
        ['css', '\\XXXX (CSS)'], ['html', '&#x…; (HTML, XML)'],
      ]),
      seg('which', 'Characters', 'other', [['other', 'Non-ASCII only'], ['all', 'Every character']], (o) => o.mode !== 'decode'),
    ],
    run: (s, o) => {
      if (!s) return {};
      const style = String(o.style) as EscapeStyle;
      const detected = o.mode === 'auto' ? detectEscapes(s, style === 'css') : null;
      const decodeStyle: EscapeStyle | null = o.mode === 'decode' ? (style === 'es6' || style === 'python' ? 'js' : style) : detected;
      if (decodeStyle) {
        const r = unescapeText(s, decodeStyle);
        const names: Record<string, string> = { js: 'JavaScript escapes', css: 'CSS escapes', html: 'HTML character references' };
        const message: Message | undefined = r.bad.length
          ? { tone: 'warning', title: `${plural(r.bad.length, 'escape is', 'escapes are')} past U+10FFFF`, text: `Left as they are: ${r.bad.slice(0, 5).join(', ')}.` }
          : r.lone ? { tone: 'warning', title: `${plural(r.lone, 'lone surrogate')} in the result`, text: 'A \\uD800 to \\uDFFF escape needs its other half next to it to make a character.' }
          : detected ? info(`Read as ${names[decodeStyle]}`, 'They were turned back into text. Choose "Escape" to escape the text instead.') : r.count ? undefined : info('No escapes found', 'The text is unchanged.');
        return sized({ output: r.text, outputName: 'unescaped.txt', stats: [['Escapes read', fmtN(r.count)]], message });
      }
      const r = escapeText(s, style, o.which === 'all');
      return sized({
        output: r.text, outputName: 'escaped.txt', stats: [['Escaped', fmtN(r.count)]],
        message: r.count ? surrogateNote(s) : info('Nothing to escape', 'The text is plain ASCII. Choose "Every character" to escape all of it.'),
      });
    },
  }),

  'unicode-character-inspector': () => ({
    input: 'text',
    placeholder: 'Paste text to see every character in it',
    sample: 'Café 👍🏽 \u{200b}ok',
    accept: TEXT_ACCEPT,
    options: [],
    run: (s) => {
      if (!s) return {};
      const r = inspect(s, 2000, 10_000);
      const head = '#\tCharacter\tCode point\tName\tCategory\tUTF-8\tUTF-16';
      const body = r.rows.map((x) => [x.index ? String(x.index) : '', x.char, uPlus(x.cp), x.name, x.cat, x.utf8, x.utf16].join('\t'));
      // Counting user-perceived characters in a very long text is slow, so it is skipped past a million units.
      const chars = s.length <= 1_000_000 ? graphemes(s).list.length : null;
      return {
        stats: [
          ...(chars !== null ? [['Characters', fmtN(chars)] as Row] : []),
          ['Code points', fmtN(codePoints(s))], ['UTF-8 bytes', fmtN(utf8(s).length)], ['UTF-16 units', fmtN(s.length)],
        ],
        output: [head, ...body].join('\n'), outputName: 'characters.tsv',
        message: r.more ? info(`Showing the first ${fmtN(r.chars)} characters`, 'The counts above cover the whole text. Inspect a shorter part to see the rest.') : undefined,
      };
    },
  }),

  'whitespace-visualizer': () => ({
    input: 'text',
    placeholder: 'Paste text to reveal tabs, non-breaking spaces and hidden characters',
    sample: 'Price:\u{a0}20\u{a0}€\tin stock\u{200b}\r\nShip\u{2009}today  \r\n',
    accept: TEXT_ACCEPT,
    options: [
      seg('view', 'Show', 'markers', [['markers', 'Markers'], ['clean', 'Cleaned text']]),
      tog('spaces', 'Mark ordinary spaces', false, (o) => o.view !== 'clean'),
      tog('ends', 'Mark line ends', false, (o) => o.view !== 'clean'),
      tog('lf', 'Change line ends to LF', true, (o) => o.view === 'clean'),
      tog('trim', 'Trim spaces at line ends', true, (o) => o.view === 'clean'),
    ],
    run: (s, o) => {
      if (!s) return {};
      const { text, scan } = visualize(s, { spaces: !!o.spaces, ends: !!o.ends });
      const ends = [scan.lf && 'LF', scan.crlf && 'CRLF', scan.cr && 'CR'].filter(Boolean) as string[];
      const stats: Row[] = [
        ['Hidden', fmtN(scan.hidden)], ['Tabs', fmtN(scan.tabs)],
        ['Line ends', ends.length > 1 ? 'Mixed' : ends[0] ?? 'None'],
        ['Trailing spaces', plural(scan.trailing, 'line')],
      ];
      const shownAs = (id: string) => (id === 'cr' ? (o.ends ? '␍' : '[CR]') : [...(scan.abbrs[id] ?? [])].slice(0, 6).map((a) => `[${a}]`).join(' '));
      const rows: Row[] = KINDS.filter((k) => scan.counts[k.id]).map((k) => [k.label, `${fmtN(scan.counts[k.id])}, shown as ${shownAs(k.id)}`]);
      if (ends.length > 1) rows.push(['Line ends', `${[scan.lf && `${fmtN(scan.lf)} LF`, scan.crlf && `${fmtN(scan.crlf)} CRLF`, scan.cr && `${fmtN(scan.cr)} CR`].filter(Boolean).join(', ')}`]);
      if (o.view === 'clean') {
        const c = clean(s, { lf: !!o.lf, trim: !!o.trim });
        return sized({
          stats, rows: rows.length ? rows : undefined, output: c.text, outputName: 'cleaned.txt',
          message: c.changed ? { tone: 'success', title: `Cleaned ${plural(c.changed, 'character')}`, text: 'Odd spaces became plain spaces and invisible characters were removed. Joiners inside emoji stay.' } : info('Nothing to clean', 'There are no hidden characters to remove.'),
        });
      }
      return sized({
        stats, rows: rows.length ? rows : undefined, output: text, outputName: 'visible.txt',
        message: scan.hidden
          ? info(`Found ${plural(scan.hidden, 'hidden character')}`, 'Each is marked in brackets below, such as [NBSP]. Tabs show as →. Choose "Cleaned text" to remove them.')
          : { tone: 'success', title: 'No hidden characters', text: 'Only ordinary spaces, tabs and line breaks. Tabs show as →.' },
      });
    },
  }),

  'ascii-table': () => ({
    input: 'none', live: true,
    options: [seg('show', 'Show', 'all', [['all', 'All 128'], ['printable', 'Printable'], ['control', 'Control']])],
    run: (_s, o) => {
      const rows = ['Decimal\tHex\tCharacter\tOctal\tBinary\tName'];
      for (let c = 0; c < 128; c++) {
        const control = c < 32 || c === 127;
        if ((o.show === 'printable' && control) || (o.show === 'control' && !control)) continue;
        rows.push(asciiRow(c).join('\t'));
      }
      return {
        stats: [['Characters', fmtN(rows.length - 1)]],
        output: rows.join('\n'), outputName: 'ascii-table.tsv',
        message: info('ASCII covers codes 0 to 127', 'Codes 128 to 255 depend on the code page, such as Windows-1252, so they are not listed. For any other character, use the Unicode Character Inspector.'),
      };
    },
  }),

  'morse-code-translator': () => ({
    input: 'text',
    placeholder: 'Type text to turn into Morse, or paste Morse such as ... --- ...',
    sample: 'SOS, help is on the way',
    accept: TEXT_ACCEPT,
    options: [
      direction('Morse'),
      sel('word', 'Between words', 'slash', [['slash', 'Slash ( / )'], ['bar', 'Bar ( | )'], ['spaces', 'Three spaces'], ['line', 'New line']]),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      if (o.mode === 'decode' || (o.mode === 'auto' && looksLikeMorse(s))) {
        const r = fromMorse(s);
        const message: Message | undefined = r.unknown.length
          ? { tone: 'warning', title: `${plural(r.unknown.length, 'code is', 'codes are')} not in the Morse table`, text: `Shown in brackets: ${r.unknown.slice(0, 8).join('  ')}. Letters are separated by one space, words by a slash.` }
          : o.mode === 'auto' ? autoNote('Morse code', 'To Morse') : undefined;
        return sized({ output: r.text, outputName: 'from-morse.txt', stats: [['Letters', fmtN(r.letters)], ['Words', fmtN(r.words)]], message });
      }
      const r = toMorse(s, o.word as MorseWordSep);
      const units = morseUnits(r.text);
      const secs = (units * 60) / 1000; // one dot lasts 60 ms at 20 words per minute
      return sized({
        output: r.text, outputName: 'morse.txt',
        stats: [['Letters', fmtN(r.letters)], ['Words', fmtN(r.words)]],
        rows: r.letters ? [['Length', `${fmtN(units)} dot units`], ['Time to send at 20 words per minute', secs < 60 ? `${secs.toFixed(1)} seconds` : `${(secs / 60).toFixed(1)} minutes`]] : undefined,
        message: r.skipped.length ? { tone: 'warning', title: `Left out ${plural(r.skipped.length, 'character')} with no Morse code`, text: r.skipped.slice(0, 12).join(' ') } : undefined,
      });
    },
  }),

  'rot13-cipher': () => ({
    input: 'text',
    placeholder: 'Type or paste text to rotate',
    sample: 'Why did the chicken cross the road? To get to the other side.',
    accept: TEXT_ACCEPT,
    options: [
      rng('shift', 'Shift', 1, 25, 13),
      tog('digits', 'Also rotate digits (ROT5)', false),
      seg('dir', 'Direction', 'encode', [['encode', 'Encode'], ['decode', 'Decode']], (o) => Number(o.shift) !== 13),
    ],
    run: (s, o) => {
      if (!s) return {};
      const shift = Number(o.shift);
      const back = shift !== 13 && o.dir === 'decode';
      const r = rotate(s, back ? 26 - shift : shift, !!o.digits);
      const name = shift === 13 ? (o.digits ? 'ROT18' : 'ROT13') : `A Caesar shift of ${shift}`;
      return sized({
        output: r.text, outputName: shift === 13 ? `${o.digits ? 'rot18' : 'rot13'}.txt` : `caesar-${shift}.txt`,
        stats: [['Letters shifted', fmtN(r.letters)], ...(o.digits ? [['Digits shifted', fmtN(r.digits)] as Row] : [])],
        message: {
          tone: 'info', title: `${name} is not encryption`,
          text: shift === 13
            ? 'Running it again gives the text back, and anyone can do that. Use it to hide spoilers or puzzle answers, never passwords or private data.'
            : `There are only 25 possible shifts, so anyone can try them all in seconds. ${back ? `This shifts back by ${shift}.` : `Choose "Decode", or a shift of ${26 - shift}, to undo it.`}`,
        },
      });
    },
  }),

  'number-base-converter': () => ({
    input: 'none', live: true,
    options: [
      txt('value', 'Number', '255', 'e.g. 255, -42, 0xFF or 0b1111_1111', undefined, true),
      num('from', 'Its base', 2, 36, 10),
      num('to', 'Also show in base', 2, 36, 32),
      tog('upper', 'Upper-case letters', true),
      tog('group', 'Group digits', false),
    ],
    run: (_s, o) => {
      const raw = String(o.value);
      if (!raw.trim()) return {};
      const from = Number(o.from), to = Number(o.to);
      // The number boxes pass on any value in range, such as 2.5, and BigInt needs whole bases.
      const badBase = [from, to].find((b) => !Number.isInteger(b) || b < 2 || b > 36);
      if (badBase !== undefined) return bad('Use a whole number from 2 to 36 for each base', `${Number.isFinite(badBase) ? badBase : 'This'} is not a base this converter can use.`);
      const p = readBigInt(raw, from);
      if (!p.ok) return bad('Check the number', at(raw, p.at, p.error));
      const n = p.value.value;
      const f = (b: number) => formatBigInt(n, b, { upper: !!o.upper, group: !!o.group });
      const rows: Row[] = [
        ['Binary (base 2)', f(2)], ['Octal (base 8)', f(8)], ['Decimal (base 10)', f(10)], ['Hexadecimal (base 16)', f(16)], ['Base 36', f(36)],
      ];
      if (![2, 8, 10, 16, 36].includes(to)) rows.push([`Base ${to}`, f(to)]);
      if (n < 0n) {
        const t = twosComplement(n);
        rows.push([`Two's complement, ${t.bits}-bit binary`, formatBigInt(t.value, 2, { group: !!o.group }).padStart(t.bits, '0')]);
        rows.push([`Two's complement, ${t.bits}-bit hex`, formatBigInt(t.value, 16, { upper: !!o.upper, group: !!o.group }).padStart(t.bits / 4, '0')]);
      }
      const bits = bitLength(n);
      const digits = (n < 0n ? -n : n).toString().length;
      const prefixNote = p.value.prefix && p.value.base !== from ? info(`Read as ${baseName(p.value.base)} because of the ${p.value.prefix} prefix`, 'Remove the prefix to read the digits in the base you chose.') : undefined;
      return {
        stats: [[n < 0n ? 'Bits without sign' : 'Bits', fmtN(bits)], ['Bytes', fmtN(Math.ceil(bits / 8))], ['Decimal digits', fmtN(digits)]],
        rows, message: prefixNote,
      };
    },
  }),

  'slug-generator': () => ({
    input: 'text',
    placeholder: 'Type a title, or paste many, one per line',
    sample: 'Crème brûlée & other French desserts\nStraße nach Łódź: a 10-day trip\nWhy we moved to Astro (and what changed)',
    accept: TEXT_ACCEPT,
    options: [
      seg('sep', 'Separator', '-', [['-', 'Hyphen (-)'], ['_', 'Underscore (_)']]),
      num('max', 'Maximum length, 0 for none', 0, 500, 0, 'characters'),
      tog('lower', 'Lower case', true),
      tog('lines', 'One slug per line', true),
      tog('and', 'Write & as "and"', true),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      // Line breaks at the very end are dropped with a loop: /\n+$/ retries every break in a long run and freezes the page.
      let text = o.lines ? s.replace(/\r\n?/g, '\n') : s;
      let end = text.length;
      while (end > 0 && text.charCodeAt(end - 1) === 10) end--;
      text = text.slice(0, end);
      const lines = o.lines ? text.split('\n') : [text.replace(/\s+/g, ' ')];
      const dropped = new Set<string>();
      let emptied = 0;
      const out = lines.map((line) => {
        if (!line.trim()) return '';
        const r = slug(line, { sep: o.sep === '_' ? '_' : '-', lower: !!o.lower, max: Number(o.max), and: !!o.and });
        r.dropped.forEach((c) => dropped.add(c));
        if (!r.slug) emptied++;
        return r.slug;
      });
      const made = out.filter(Boolean);
      const repeats = made.length - new Set(made).size;
      const longest = made.reduce((m, x) => Math.max(m, x.length), 0);
      const message: Message | undefined = emptied
        ? { tone: 'warning', title: `${plural(emptied, 'line')} gave an empty slug`, text: 'They have no letters or digits that can be written in Latin letters.' }
        : dropped.size ? { tone: 'warning', title: 'Some characters were left out', text: `They have no Latin spelling here: ${[...dropped].slice(0, 12).join(' ')}` }
        : repeats ? info(`${plural(repeats, 'slug repeats', 'slugs repeat')} an earlier one`, 'Web addresses must be unique, so add a number or a word to tell them apart.') : undefined;
      return sized({
        output: out.join('\n'), outputName: 'slugs.txt',
        stats: made.length > 1 ? [['Slugs', fmtN(made.length)], ['Longest', plural(longest, 'char')]] : [['Length', plural(longest, 'char')]],
        message,
      });
    },
  }),

  'regex-escape': () => ({
    input: 'text',
    placeholder: 'Type or paste text to match literally',
    sample: 'Price (USD): $9.99 + tax?',
    accept: TEXT_ACCEPT,
    options: [
      seg('mode', 'Escape', 'whole', [['whole', 'The whole text'], ['lines', 'Each line, joined with |']]),
      txt('flags', 'Flags for the literal', '', 'e.g. g or gi', undefined, true),
    ],
    run: (s, o) => {
      if (!s) return {};
      const flags = [...new Set(String(o.flags).replace(/[^dgimsuyv]/g, ''))].join('');
      const lines = o.mode === 'lines' ? escapeLines(s) : null;
      const pattern = lines ? lines.pattern : escapeRegex(s);
      const escaped = (s.match(/[.*+?^${}()|[\]\\]/g) || []).length;
      const long = pattern.length > 20_000;
      return sized({
        output: pattern, outputName: 'pattern.txt',
        stats: lines ? [['Lines', fmtN(lines.count)]] : [['Characters escaped', fmtN(escaped)]],
        rows: long ? undefined : [['JavaScript literal', asLiteral(pattern, flags)], ['new RegExp', asConstructor(pattern, flags)]],
        message: long ? info('The pattern is long', 'Copy it from the result. The JavaScript forms are left out to keep this page quick.')
          : info('Works in most regex flavours', 'The escaped text matches literally in JavaScript, Python, Java, PHP and .NET. Inside [ ] brackets, also escape - and ^.'),
      });
    },
  }),

  'regex-splitter': () => ({
    input: 'text',
    placeholder: 'Paste text to split',
    sample: 'apples, pears;bananas ,  plums;;cherries',
    accept: TEXT_ACCEPT,
    options: [
      txt('pattern', 'Split on (regex)', '\\s*[,;]\\s*', 'e.g. , or \\s+', undefined, true),
      txt('flags', 'Flags', '', 'e.g. i, m, s or u', undefined, true),
      sel('keep', 'Delimiters', 'drop', [['drop', 'Leave them out'], ['end', 'Keep at the end of each part'], ['own', 'Keep on their own lines']]),
      tog('dropEmpty', 'Drop empty parts', true),
      tog('trim', 'Trim spaces from each part', false),
    ],
    run: (s, o) => inWorker({ op: 'split', input: s, pattern: String(o.pattern), flags: String(o.flags), keep: o.keep as SplitKeep, dropEmpty: !!o.dropEmpty, trim: !!o.trim }).then(sized),
  }),

  'regex-match-extractor': () => ({
    input: 'text',
    placeholder: 'Paste text to search',
    sample: 'Ana <ana@example.com> joined on 2026-03-14.\nBen <ben.ito@example.org> joined on 2026-05-02.\nWrite to ana@example.com again on 2026-06-01.',
    accept: TEXT_ACCEPT,
    options: [
      txt('pattern', 'Pattern', '([\\w.+-]+)@([\\w.-]+)', 'e.g. \\d+ or (\\w+)@(\\w+)', undefined, true),
      txt('flags', 'Flags', 'i', 'e.g. i, m, s or u', undefined, true),
      seg('as', 'Show', 'auto', [['auto', 'Auto'], ['lines', 'Matches'], ['table', 'Table']]),
      tog('unique', 'Remove duplicates', false),
    ],
    run: (s, o) => inWorker({ op: 'extract', input: s, pattern: String(o.pattern), flags: String(o.flags), as: o.as as 'auto' | 'lines' | 'table', unique: !!o.unique }).then(sized),
  }),

  'find-and-replace': () => ({
    input: 'text',
    placeholder: 'Paste the text to change',
    sample: 'The colour of the sky is grey today.\nColour photos look better than grey ones.',
    accept: TEXT_ACCEPT,
    options: [
      txt('find', 'Find', 'colour', 'Text or a regex', undefined, true),
      txt('replace', 'Replace with', 'color', '$1 or $<name> for groups', undefined, true),
      seg('mode', 'Find as', 'text', [['text', 'Plain text'], ['regex', 'Regex']]),
      tog('case', 'Match case', false),
      tog('whole', 'Whole words only', false),
    ],
    run: (s, o) => inWorker({ op: 'replace', input: s, find: String(o.find), replace: String(o.replace), mode: o.mode === 'regex' ? 'regex' : 'text', matchCase: !!o.case, whole: !!o.whole }).then(sized),
  }),
};
