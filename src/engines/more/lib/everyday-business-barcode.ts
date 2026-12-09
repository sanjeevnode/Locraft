// Barcode encoders for the everyday-business batch: Code 128 (with automatic code sets), Code 39, EAN-13, EAN-8
// and UPC-A, plus the layout and SVG drawing. Pure functions with no DOM, so the encodings are unit-tested against
// published patterns; the engine draws the same layout on a canvas for PNG.

export type BarcodeKind = 'code128' | 'code39' | 'ean13' | 'ean8' | 'upca';

export const KIND_NAME: Record<BarcodeKind, string> = { code128: 'Code 128', code39: 'Code 39', ean13: 'EAN-13', ean8: 'EAN-8', upca: 'UPC-A' };

/** A line of readable text under the bars, centred at `x` (in modules from the image's left edge). */
export interface TextMark { text: string; x: number; small?: boolean }

export interface Barcode {
  kind: BarcodeKind;
  /** One entry per module, quiet zones included: true is a dark bar. */
  modules: boolean[];
  /** Modules whose bars run down past the others (the guard bars of EAN and UPC). */
  long: boolean[];
  text: TextMark[];
  /** EAN and UPC digits sit between the long guard bars; other codes have one line under all the bars. */
  between: boolean;
  /** What is encoded, check digit included. */
  value: string;
  /** The check digit or character, when the symbology shows one. */
  check?: string;
  /** Code 128: the code sets used, in order (A, B, C). */
  sets?: string[];
  /** Code 128: the symbol values, start and check included (for tests). */
  symbols?: number[];
}

export interface BarcodeError { error: string; detail?: string }
export type Encoded = Barcode | BarcodeError;
export const isError = (r: Encoded): r is BarcodeError => 'error' in r;

const repeat = (n: number, v: boolean) => Array.from({ length: n }, () => v);

function build(kind: BarcodeKind, bits: string, quiet: [number, number], longRanges: [number, number][], text: TextMark[], between: boolean, value: string, extra: Partial<Barcode> = {}): Barcode {
  const [ql, qr] = quiet;
  const modules = [...repeat(ql, false), ...[...bits].map((b) => b === '1'), ...repeat(qr, false)];
  const long = modules.map((_, i) => longRanges.some(([a, b]) => i - ql >= a && i - ql < b));
  return { kind, modules, long, text, between, value, ...extra };
}

/** Bar and space widths (bar first) → a string of 1s and 0s. */
const widthsToBits = (widths: number[]) => widths.map((w, i) => (i % 2 ? '0' : '1').repeat(w)).join('');

// ---------- GTIN check digits (EAN-13, EAN-8, UPC-A) ----------

/** The check digit for the data digits: from the right, weights 3, 1, 3, 1…; then up to the next multiple of 10. */
export function gtinCheckDigit(data: string): number {
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const d = data.charCodeAt(data.length - 1 - i) - 48;
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

/** Digits typed with spaces or dashes ("400 6381 33393-1") → just the digits. */
export const cleanDigits = (s: string) => s.replace(/[\s-]+/g, '');

/** Checks the length, then adds the check digit (data only) or checks it (data + check). */
export function withCheckDigit(input: string, dataLength: number, name: string): { digits: string; check: number; added: boolean } | BarcodeError {
  const s = cleanDigits(input);
  if (!s) return { error: `Enter the ${dataLength} digits`, detail: `${name} takes ${dataLength} digits. The check digit is worked out for you.` };
  if (!/^\d+$/.test(s)) return { error: `${name} takes digits only`, detail: 'Remove letters and other symbols. Spaces and dashes are fine.' };
  if (s.length === dataLength) { const check = gtinCheckDigit(s); return { digits: s + check, check, added: true }; }
  if (s.length === dataLength + 1) {
    const check = gtinCheckDigit(s.slice(0, dataLength));
    const given = Number(s[dataLength]);
    if (check !== given) return { error: 'The check digit is wrong', detail: `The last digit should be ${check}, not ${given}. Check the number for a typing mistake, or enter only the first ${dataLength} digits and the check digit is added for you.` };
    return { digits: s, check, added: false };
  }
  return { error: `${name} needs ${dataLength} or ${dataLength + 1} digits`, detail: `Enter ${dataLength} digits (the check digit is added) or all ${dataLength + 1} (the check digit is checked). This has ${s.length}.` };
}

// ---------- EAN-13, EAN-8, UPC-A ----------

const L_CODES = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R_CODES = L_CODES.map((p) => [...p].map((b) => (b === '0' ? '1' : '0')).join(''));
const G_CODES = R_CODES.map((p) => [...p].reverse().join(''));
/** Which of the six left-hand digits use the G (even) set, chosen by the first digit of an EAN-13. */
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** The 95 modules of an EAN-13 (or a UPC-A written with a leading 0), guards included. */
export function ean13Bits(digits: string): string {
  const d = [...digits].map(Number);
  const parity = PARITY[d[0]];
  const left = d.slice(1, 7).map((n, i) => (parity[i] === 'L' ? L_CODES[n] : G_CODES[n])).join('');
  const right = d.slice(7, 13).map((n) => R_CODES[n]).join('');
  return `101${left}01010${right}101`;
}

/** The 67 modules of an EAN-8. */
export function ean8Bits(digits: string): string {
  const d = [...digits].map(Number);
  return `101${d.slice(0, 4).map((n) => L_CODES[n]).join('')}01010${d.slice(4, 8).map((n) => R_CODES[n]).join('')}101`;
}

const digitCentres = (start: number, count: number, offset: number) => Array.from({ length: count }, (_, i) => offset + start + 7 * i + 3.5);

export function encodeEan13(input: string): Encoded {
  const r = withCheckDigit(input, 12, 'EAN-13');
  if ('error' in r) return r;
  const q = 11;
  const d = r.digits;
  const xs = [...digitCentres(3, 6, q), ...digitCentres(50, 6, q)];
  const text: TextMark[] = [{ text: d[0], x: q - 4 }, ...[...d.slice(1)].map((c, i) => ({ text: c, x: xs[i] }))];
  return build('ean13', ean13Bits(d), [q, 7], [[0, 3], [45, 50], [92, 95]], text, true, d, { check: String(r.check) });
}

export function encodeEan8(input: string): Encoded {
  const r = withCheckDigit(input, 7, 'EAN-8');
  if ('error' in r) return r;
  const q = 7;
  const d = r.digits;
  const xs = [...digitCentres(3, 4, q), ...digitCentres(36, 4, q)];
  return build('ean8', ean8Bits(d), [q, q], [[0, 3], [31, 36], [64, 67]], [...d].map((c, i) => ({ text: c, x: xs[i] })), true, d, { check: String(r.check) });
}

export function encodeUpcA(input: string): Encoded {
  const r = withCheckDigit(input, 11, 'UPC-A');
  if ('error' in r) return r;
  const q = 9;
  const d = r.digits;
  const xs = [...digitCentres(10, 5, q), ...digitCentres(50, 5, q)];
  // The first (number system) and last (check) digits sit outside the bars in smaller type; their bars run long.
  const text: TextMark[] = [{ text: d[0], x: q - 4, small: true }, ...[...d.slice(1, 11)].map((c, i) => ({ text: c, x: xs[i] })), { text: d[11], x: q + 95 + 4, small: true }];
  return build('upca', ean13Bits(`0${d}`), [q, q], [[0, 10], [45, 50], [85, 95]], text, true, d, { check: String(r.check) });
}

// ---------- Code 39 ----------

const C39_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
/** Narrow (n) and wide (w) elements, bar first, for each character in C39_CHARS order, then the * start/stop. */
const C39 = [
  'nnnwwnwnn', 'wnnwnnnnw', 'nnwwnnnnw', 'wnwwnnnnn', 'nnnwwnnnw', 'wnnwwnnnn', 'nnwwwnnnn', 'nnnwnnwnw', 'wnnwnnwnn', 'nnwwnnwnn',
  'wnnnnwnnw', 'nnwnnwnnw', 'wnwnnwnnn', 'nnnnwwnnw', 'wnnnwwnnn', 'nnwnwwnnn', 'nnnnnwwnw', 'wnnnnwwnn', 'nnwnnwwnn', 'nnnnwwwnn',
  'wnnnnnnww', 'nnwnnnnww', 'wnwnnnnwn', 'nnnnwnnww', 'wnnnwnnwn', 'nnwnwnnwn', 'nnnnnnwww', 'wnnnnnwwn', 'nnwnnnwwn', 'nnnnwnwwn',
  'wwnnnnnnw', 'nwwnnnnnw', 'wwwnnnnnn', 'nwnnwnnnw', 'wwnnwnnnn', 'nwwnwnnnn', 'nwnnnnwnw', 'wwnnnnwnn', 'nwwnnnwnn', 'nwnwnwnnn',
  'nwnwnnnwn', 'nwnnnwnwn', 'nnnwnwnwn',
];
const C39_STAR = 'nwnnwnwnn';
export const CODE39_PATTERNS: Record<string, string> = Object.fromEntries([...[...C39_CHARS].map((c, i) => [c, C39[i]]), ['*', C39_STAR]]);
const C39_WIDE = 3;
export const CODE39_MAX = 60;

/** The modulo 43 check character of Code 39. */
export const code39Check = (data: string) => C39_CHARS[[...data].reduce((s, c) => s + C39_CHARS.indexOf(c), 0) % 43];

/** Code 39 bits: narrow elements are 1 module, wide ones 3, with a narrow gap between characters. */
export function code39Bits(data: string): string {
  return [...`*${data}*`].map((c) => CODE39_PATTERNS[c].split('').map((e, i) => (i % 2 ? '0' : '1').repeat(e === 'w' ? C39_WIDE : 1)).join('')).join('0');
}

export function encodeCode39(input: string, addCheck: boolean): Encoded & { upperCased?: boolean } {
  const upper = input.toUpperCase();
  const data = upper.trim() ? upper : '';
  if (!data) return { error: 'Enter the text to encode', detail: 'Code 39 takes A to Z, 0 to 9, spaces and - . $ / + %.' };
  if (data.length > CODE39_MAX) return { error: 'This is too long for one barcode', detail: `Keep Code 39 to ${CODE39_MAX} characters or fewer, so scanners can read it.` };
  const badChars = [...new Set([...data].filter((c) => !C39_CHARS.includes(c)))];
  if (badChars.length) return { error: 'Code 39 cannot encode some of these characters', detail: `Remove ${badChars.map((c) => `"${c}"`).join(', ')}. Code 39 takes A to Z, 0 to 9, spaces and - . $ / + %. Use Code 128 for other characters.` };
  const check = addCheck ? code39Check(data) : undefined;
  const value = data + (check ?? '');
  const bits = code39Bits(value);
  const q = 10;
  return { ...build('code39', bits, [q, q], [], [{ text: value, x: q + bits.length / 2 }], false, value, { check }), upperCased: upper !== input };
}

// ---------- Code 128 ----------

/** Bar and space widths of the 107 Code 128 symbols (values 0 to 105, then the stop symbol). */
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
export const CODE128_MAX = 80;
const A = 0, B = 1, C = 2;
const SET_NAME = ['A', 'B', 'C'];
const START = [103, 104, 105];
/** The symbol that switches into each set (the same value from either other set). */
const SWITCH_TO = [101, 100, 99];
const SHIFT = 98;
const STOP = 106;

const inA = (c: number) => c >= 0 && c < 96;
const inB = (c: number) => c >= 32 && c < 128;
const isDigit = (c: number) => c >= 48 && c <= 57;
const valueIn = (set: number, c: number) => (set === A ? (c >= 32 ? c - 32 : c + 64) : c - 32);

/**
 * The shortest Code 128 symbol sequence for the text: works backwards through the text, keeping for each code set
 * the fewest symbols needed to finish from there. Set C packs two digits per symbol, set A has control characters,
 * set B has lower case; a SHIFT borrows one character from the other of A and B.
 */
export function code128Symbols(text: string): { symbols: number[]; sets: string[] } {
  const codes = [...text].map((ch) => ch.charCodeAt(0));
  const n = codes.length;
  const INF = Number.MAX_SAFE_INTEGER;
  // direct[i][s]: fewest symbols to encode from i staying in set s for the next character; best[i][s]: switching allowed first.
  const direct = Array.from({ length: n + 1 }, () => [INF, INF, INF]);
  const best = Array.from({ length: n + 1 }, () => [0, 0, 0]);
  const via = Array.from({ length: n + 1 }, () => [-1, -1, -1]);
  for (let i = n - 1; i >= 0; i--) {
    const c = codes[i];
    if (isDigit(c) && i + 1 < n && isDigit(codes[i + 1])) direct[i][C] = 1 + best[i + 2][C];
    if (inA(c)) direct[i][A] = 1 + best[i + 1][A]; else if (inB(c)) direct[i][A] = 2 + best[i + 1][A];
    if (inB(c)) direct[i][B] = 1 + best[i + 1][B]; else if (inA(c)) direct[i][B] = 2 + best[i + 1][B];
    for (const s of [A, B, C]) {
      best[i][s] = direct[i][s];
      for (const t of [B, A, C]) if (t !== s && direct[i][t] < INF && 1 + direct[i][t] < best[i][s]) { best[i][s] = 1 + direct[i][t]; via[i][s] = t; }
    }
  }
  // Start in the set that is cheapest from the first character (B first on a tie, then A, then C).
  let set = [B, A, C].reduce((a, b) => (direct[0][b] < direct[0][a] ? b : a));
  const symbols = [START[set]];
  const sets = [SET_NAME[set]];
  for (let i = 0; i < n;) {
    if (via[i][set] >= 0) { set = via[i][set]; symbols.push(SWITCH_TO[set]); sets.push(SET_NAME[set]); }
    const c = codes[i];
    if (set === C) { symbols.push((c - 48) * 10 + (codes[i + 1] - 48)); i += 2; continue; }
    if ((set === A && inA(c)) || (set === B && inB(c))) symbols.push(valueIn(set, c));
    else { symbols.push(SHIFT, valueIn(set === A ? B : A, c)); }
    i++;
  }
  const check = symbols.reduce((s, v, k) => s + v * Math.max(1, k), 0) % 103;
  return { symbols: [...symbols, check], sets };
}

export function encodeCode128(text: string): Encoded {
  if (!text) return { error: 'Enter the text to encode', detail: 'Code 128 takes letters, digits, spaces and the symbols on a keyboard.' };
  if (text.length > CODE128_MAX) return { error: 'This is too long for one barcode', detail: `Keep Code 128 to ${CODE128_MAX} characters or fewer, so scanners can read it.` };
  const badChars = [...new Set([...text].filter((ch) => ch.charCodeAt(0) > 127 || ch.length > 1))];
  if (badChars.length) return { error: 'Code 128 cannot encode some of these characters', detail: `Remove ${badChars.slice(0, 6).map((c) => `"${c}"`).join(', ')}. Code 128 takes the basic English letters, digits, spaces and keyboard symbols, but not accents, other alphabets or emoji.` };
  const { symbols, sets } = code128Symbols(text);
  const bits = [...symbols, STOP].map((v) => widthsToBits([...CODE128_PATTERNS[v]].map(Number))).join('');
  const q = 10;
  // Control characters (only from pasted text) show as spaces in the readable line.
  const shown = text.replace(/[\x00-\x1f\x7f]/g, ' ');
  return build('code128', bits, [q, q], [], [{ text: shown, x: q + bits.length / 2 }], false, text, { sets, symbols });
}

export function encodeBarcode(kind: BarcodeKind, input: string, o: { check39?: boolean } = {}): Encoded & { upperCased?: boolean } {
  switch (kind) {
    case 'code39': return encodeCode39(input, Boolean(o.check39));
    case 'ean13': return encodeEan13(input);
    case 'ean8': return encodeEan8(input);
    case 'upca': return encodeUpcA(input);
    default: return encodeCode128(input);
  }
}

/** The bars as a string of 1s and 0s, quiet zones left out (for tests and checks). */
export const barsOnly = (b: Barcode) => {
  const s = b.modules.map((m) => (m ? '1' : '0')).join('');
  return s.slice(s.indexOf('1'), s.lastIndexOf('1') + 1);
};

// ---------- layout and drawing ----------

export interface Rect { x: number; y: number; w: number; h: number }
export interface Label { x: number; y: number; size: number; text: string }
export interface Geometry { width: number; height: number; bars: Rect[]; labels: Label[] }

/** Monospace digits are about 0.6 em wide. */
const GLYPH = 0.6;
export const FONT_STACK = 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace';

/** Pixel layout: `bar` px per module, bars `height` px tall, text under the bars when `text` is on. */
export function layout(code: Barcode, o: { bar: number; height: number; text: boolean }): Geometry {
  const mw = Math.max(1, Math.round(o.bar));
  const pad = mw * 5;
  const width = code.modules.length * mw;
  const showText = o.text && code.text.length > 0;
  // About 8 modules: a digit then fills about 5 of the 7 modules it sits under, leaving space beside the guard bars.
  let size = Math.max(9, Math.round(mw * 8));
  if (showText && !code.between) {
    // One line under the bars: shrink the type if a long text would be wider than the bars.
    const bars = width - 20 * mw;
    size = Math.max(8, Math.min(size, Math.floor(bars / (code.text[0].text.length * GLYPH))));
  }
  const gap = Math.max(3, Math.round(mw * 1.5));
  const top = pad;
  const barBottom = top + o.height;
  const longBottom = showText && code.between ? barBottom + gap + Math.round(size * 0.5) : barBottom;
  const baseline = barBottom + gap + Math.round(size * 0.78);
  const height = showText ? baseline + Math.round(size * 0.22) + pad : barBottom + pad;
  const bars: Rect[] = [];
  for (let i = 0; i < code.modules.length;) {
    if (!code.modules[i]) { i++; continue; }
    let j = i;
    while (j < code.modules.length && code.modules[j] && code.long[j] === code.long[i]) j++;
    bars.push({ x: i * mw, y: top, w: (j - i) * mw, h: (code.long[i] ? longBottom : barBottom) - top });
    i = j;
  }
  const labels: Label[] = showText ? code.text.map((t) => ({ x: t.x * mw, y: baseline, size: t.small ? Math.round(size * 0.75) : size, text: t.text })) : [];
  return { width, height, bars, labels };
}

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] as string);

/** The layout as an SVG document: black bars on white, sharp edges, readable text in a monospace font. */
export function toSvg(g: Geometry, title = 'Barcode'): string {
  const bars = g.bars.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`).join('');
  const labels = g.labels.map((l) => `<text x="${l.x}" y="${l.y}" font-size="${l.size}">${xml(l.text)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${g.width}" height="${g.height}" viewBox="0 0 ${g.width} ${g.height}">`
    + `<title>${xml(title)}</title><rect width="${g.width}" height="${g.height}" fill="#ffffff"/>`
    + `<g fill="#000000" shape-rendering="crispEdges">${bars}</g>`
    + (labels ? `<g fill="#000000" font-family='${FONT_STACK}' text-anchor="middle" xml:space="preserve">${labels}</g>` : '')
    + '</svg>\n';
}
