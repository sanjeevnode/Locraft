// Unicode text styles: one mapping helper shared by the Fancy Text Generator and the single-style pages.
// Letters come from the Mathematical Alphanumeric Symbols block (U+1D400–U+1D7FF), with its holes filled
// from Letterlike Symbols (script B is U+212C, not U+1D49D), plus enclosed, fullwidth, small capital,
// superscript, turned and combining-mark styles. Pure functions: unit tested in tests/unit/text-styles.test.ts.

export type StyleId =
  | 'bold' | 'italic' | 'boldItalic' | 'script' | 'boldScript' | 'fraktur' | 'boldFraktur' | 'doubleStruck' | 'monospace'
  | 'sans' | 'sansBold' | 'sansItalic' | 'sansBoldItalic'
  | 'circled' | 'negativeCircled' | 'squared' | 'negativeSquared' | 'parenthesized' | 'fullwidth'
  | 'smallCaps' | 'smallCapsKeep' | 'superscript' | 'subscript'
  | 'upsideDown' | 'flipped' | 'mirrored' | 'reversed'
  | 'strike' | 'strikeShort' | 'slash' | 'wavy' | 'underline' | 'doubleUnderline' | 'overline' | 'spaced';

/** Every style, in the order the Fancy Text Generator lists them. */
export const STYLES: [id: StyleId, name: string][] = [
  ['bold', 'Bold'],
  ['italic', 'Italic'],
  ['boldItalic', 'Bold italic'],
  ['script', 'Script'],
  ['boldScript', 'Bold script'],
  ['fraktur', 'Fraktur'],
  ['boldFraktur', 'Bold fraktur'],
  ['doubleStruck', 'Double-struck'],
  ['monospace', 'Monospace'],
  ['sans', 'Sans'],
  ['sansBold', 'Sans bold'],
  ['sansItalic', 'Sans italic'],
  ['sansBoldItalic', 'Sans bold italic'],
  ['circled', 'Circled'],
  ['negativeCircled', 'Negative circled'],
  ['squared', 'Squared'],
  ['negativeSquared', 'Negative squared'],
  ['parenthesized', 'In brackets'],
  ['fullwidth', 'Fullwidth'],
  ['smallCaps', 'Small caps'],
  ['superscript', 'Superscript'],
  ['subscript', 'Subscript'],
  ['upsideDown', 'Upside down'],
  ['mirrored', 'Mirrored'],
  ['strike', 'Strikethrough'],
  ['slash', 'Slashed'],
  ['underline', 'Underline'],
  ['doubleUnderline', 'Double underline'],
  ['overline', 'Overline'],
  ['spaced', 'Spaced out'],
];
export const STYLE_NAME = Object.fromEntries([
  ...STYLES,
  ['smallCapsKeep', 'Small caps, capitals kept'], ['flipped', 'Flipped, same order'], ['reversed', 'Reversed'],
  ['strikeShort', 'Short strikethrough'], ['wavy', 'Wavy strikethrough'],
]) as Record<StyleId, string>;

// ---------- the Mathematical Alphanumeric Symbols block ----------

interface MathStyle {
  upper: number;
  lower: number;
  digit?: number;
  /** Start of the 58 Greek letters: Α–Ω (ϴ in the gap after Ρ), ∇, α–ω, ∂, ϵ, ϑ, ϰ, ϕ, ϱ, ϖ. */
  greek?: number;
  /** Letters the block leaves out because they were already encoded in Letterlike Symbols. */
  holes?: Record<string, number>;
}

const BOLD_DIGITS = 0x1d7ce, DOUBLE_DIGITS = 0x1d7d8, SANS_DIGITS = 0x1d7e2, SANS_BOLD_DIGITS = 0x1d7ec, MONO_DIGITS = 0x1d7f6;

const MATH: Partial<Record<StyleId, MathStyle>> = {
  bold: { upper: 0x1d400, lower: 0x1d41a, digit: BOLD_DIGITS, greek: 0x1d6a8 },
  italic: { upper: 0x1d434, lower: 0x1d44e, greek: 0x1d6e2, holes: { h: 0x210e } },
  // There are no bold italic, bold script or bold fraktur digits: the bold ones match best.
  boldItalic: { upper: 0x1d468, lower: 0x1d482, digit: BOLD_DIGITS, greek: 0x1d71c },
  script: {
    upper: 0x1d49c, lower: 0x1d4b6,
    holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 },
  },
  boldScript: { upper: 0x1d4d0, lower: 0x1d4ea, digit: BOLD_DIGITS },
  fraktur: { upper: 0x1d504, lower: 0x1d51e, holes: { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 } },
  boldFraktur: { upper: 0x1d56c, lower: 0x1d586, digit: BOLD_DIGITS },
  doubleStruck: {
    upper: 0x1d538, lower: 0x1d552, digit: DOUBLE_DIGITS,
    holes: { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 },
  },
  monospace: { upper: 0x1d670, lower: 0x1d68a, digit: MONO_DIGITS },
  sans: { upper: 0x1d5a0, lower: 0x1d5ba, digit: SANS_DIGITS },
  sansBold: { upper: 0x1d5d4, lower: 0x1d5ee, digit: SANS_BOLD_DIGITS, greek: 0x1d756 },
  sansItalic: { upper: 0x1d608, lower: 0x1d622, digit: SANS_DIGITS },
  sansBoldItalic: { upper: 0x1d63c, lower: 0x1d656, digit: SANS_BOLD_DIGITS, greek: 0x1d790 },
};

/** Where a Greek letter (or one of the extra symbols) sits among the 58 of a styled Greek alphabet. */
const GREEK_EXTRA: Record<number, number> = { 0x3f4: 17, 0x2207: 25, 0x3c2: 43, 0x2202: 51, 0x3f5: 52, 0x3d1: 53, 0x3f0: 54, 0x3d5: 55, 0x3f1: 56, 0x3d6: 57 };
function greekIndex(cp: number): number | undefined {
  if (cp >= 0x391 && cp <= 0x3a9 && cp !== 0x3a2) return cp - 0x391;
  if (cp >= 0x3b1 && cp <= 0x3c9) return 26 + (cp - 0x3b1);
  return GREEK_EXTRA[cp];
}

function mathChar(cp: number, m: MathStyle): number | undefined {
  const c = String.fromCodePoint(cp);
  if (m.holes?.[c]) return m.holes[c];
  if (cp >= 0x41 && cp <= 0x5a) return m.upper + (cp - 0x41);
  if (cp >= 0x61 && cp <= 0x7a) return m.lower + (cp - 0x61);
  if (cp >= 0x30 && cp <= 0x39 && m.digit) return m.digit + (cp - 0x30);
  if (m.greek) {
    const g = greekIndex(cp);
    if (g !== undefined) return m.greek + g;
  }
  return undefined;
}

// ---------- other one-for-one styles ----------

const range = (from: string, to: string, start: number): Record<string, string> => {
  const out: Record<string, string> = {};
  for (let c = from.charCodeAt(0), i = 0; c <= to.charCodeAt(0); c++, i++) out[String.fromCharCode(c)] = String.fromCodePoint(start + i);
  return out;
};
const pairs = (from: string, to: string): Record<string, string> => {
  const a = [...from], b = [...to];
  if (a.length !== b.length) throw new Error('Style table lengths differ');
  return Object.fromEntries(a.map((c, i) => [c, b[i]]));
};
const lowerToUpper = (map: Record<string, string>) => {
  for (let c = 0x61; c <= 0x7a; c++) map[String.fromCharCode(c)] = map[String.fromCharCode(c - 32)];
  return map;
};

const TABLES: Partial<Record<StyleId, Record<string, string>>> = {
  circled: { ...range('A', 'Z', 0x24b6), ...range('a', 'z', 0x24d0), 0: '⓪', ...range('1', '9', 0x2460) },
  // The filled and squared letters exist only as capitals.
  negativeCircled: { ...lowerToUpper(range('A', 'Z', 0x1f150)), 0: '⓿', ...range('1', '9', 0x2776) },
  squared: lowerToUpper(range('A', 'Z', 0x1f130)),
  negativeSquared: lowerToUpper(range('A', 'Z', 0x1f170)),
  parenthesized: { ...range('A', 'Z', 0x1f110), ...range('a', 'z', 0x249c), ...range('1', '9', 0x2474) },
  fullwidth: { ...range('!', '~', 0xff01), ' ': '　' },
  smallCaps: pairs('abcdefghijklmnopqrstuvwyzABCDEFGHIJKLMNOPQRSTUVWYZ', 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ'),
  smallCapsKeep: pairs('abcdefghijklmnopqrstuvwyz', 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ'),
  // q and most capitals have no superscript letter; the capitals without one use the small letter.
  superscript: {
    ...pairs('abcdefghijklmnoprstuvwxyz', 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ'),
    ...pairs('ABCDEFGHIJKLMNOPRSTUVWXYZ', 'ᴬᴮᶜᴰᴱᶠᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿˢᵀᵁⱽᵂˣʸᶻ'),
    ...pairs('0123456789+-=()', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾'),
  },
  subscript: {
    ...pairs('aehijklmnoprstuvx', 'ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'),
    ...pairs('AEHIJKLMNOPRSTUVX', 'ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'),
    ...pairs('0123456789+-=()', '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'),
  },
};

/** Turned letters for upside-down text. Each pair works both ways, so flipping twice gives the text back. */
const TURN_PAIRS = [
  'aɐ', 'bq', 'cɔ', 'dp', 'eǝ', 'fɟ', 'gƃ', 'hɥ', 'iᴉ', 'jɾ', 'kʞ', 'lꞁ', 'mɯ', 'nu', 'rɹ', 'tʇ', 'vʌ', 'wʍ', 'yʎ',
  'A∀', 'Bꓭ', 'CƆ', 'Dꓷ', 'EƎ', 'FℲ', 'G⅁', 'Jſ', 'Kꓘ', 'L⅂', 'MW', 'PԀ', 'QΌ', 'Rꓤ', 'Tꓕ', 'U∩', 'VΛ', 'Y⅄',
  '1Ɩ', '2ᄅ', '3Ɛ', '4ㄣ', '5ϛ', '69', '7ㄥ',
  '.˙', ",'", '"„', '?¿', '!¡', '()', '[]', '{}', '<>', '_‾', '&⅋', ';؛',
];
const TURN: Record<string, string> = {};
for (const p of TURN_PAIRS) {
  const [a, b] = [...p];
  if (!(a in TURN)) TURN[a] = b;
  if (!(b in TURN)) TURN[b] = a;
}

/** Mirror-image letters for backwards text. */
const MIRROR_PAIRS = [
  'aɒ', 'bd', 'cɔ', 'eɘ', 'pq', 'rɿ', 'sƨ', 'tƚ', 'zƹ', 'CƆ', 'EƎ', 'Fꟻ', 'Kꓘ', 'L⅃', 'NИ', 'Pꟼ', 'RЯ', 'SƧ', 'ZƸ',
  '()', '[]', '{}', '<>', '/\\', '?⸮',
];
const MIRROR: Record<string, string> = {};
for (const p of MIRROR_PAIRS) {
  const [a, b] = [...p];
  if (!(a in MIRROR)) MIRROR[a] = b;
  if (!(b in MIRROR)) MIRROR[b] = a;
}

/** Combining marks drawn through or under the letter before them. */
const MARKS: Partial<Record<StyleId, string>> = {
  strike: '̶', strikeShort: '̵', slash: '̸', wavy: '̴', underline: '̲', doubleUnderline: '̳', overline: '̅',
};

// ---------- splitting text into what a reader sees as characters ----------

type Segmenter = { segment(s: string): Iterable<{ segment: string }> };
let segmenter: Segmenter | null | undefined;
function getSegmenter(): Segmenter | null {
  if (segmenter === undefined) {
    const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Segmenter }).Segmenter;
    segmenter = Seg ? new Seg(undefined, { granularity: 'grapheme' }) : null;
  }
  return segmenter;
}
/** A fallback for old browsers: a character and the accents on it. */
const CLUSTER = /\r\n|\P{M}\p{M}*|\p{M}+/gsu;

/** The text split into graphemes (a letter with its accents, a whole emoji), at most `limit` of them. */
export function graphemes(s: string, limit = Infinity): string[] {
  const out: string[] = [];
  const seg = getSegmenter();
  if (seg) {
    for (const { segment } of seg.segment(s)) { if (out.length >= limit) break; out.push(segment); }
    return out;
  }
  for (const m of s.matchAll(CLUSTER)) { if (out.length >= limit) break; out.push(m[0]); }
  return out;
}

/** The number of graphemes, without building a list. */
export function countGraphemes(s: string): number {
  const seg = getSegmenter();
  let n = 0;
  if (seg) { for (const _ of seg.segment(s)) n++; return n; }
  for (const _ of s.matchAll(CLUSTER)) n++;
  return n;
}

/** The first `limit` graphemes of a text, and whether anything was cut. */
export function cut(s: string, limit: number): { text: string; cut: boolean } {
  if (s.length <= limit) return { text: s, cut: false };
  const g = graphemes(s, limit + 1);
  return g.length > limit ? { text: g.slice(0, limit).join(''), cut: true } : { text: s, cut: false };
}

// ---------- styling ----------

/** Maps one code point, or returns undefined when the style has no form for it. */
function mapCodePoint(c: string, id: StyleId): string | undefined {
  const m = MATH[id];
  if (m) {
    const r = mathChar(c.codePointAt(0)!, m);
    return r === undefined ? undefined : String.fromCodePoint(r);
  }
  return TABLES[id]?.[c];
}

/**
 * Maps a grapheme one character at a time. A Latin letter with accents ("é") is split into the letter and
 * its accents first, so the letter is styled and the accents stay on it.
 */
function mapCluster(g: string, map: (c: string) => string | undefined): string {
  // An emoji such as 1️⃣ (a digit, U+FE0F and a keycap) stays whole: a styled digit would break it apart.
  if (EMOJI_PART.test(g)) return g;
  const direct = [...g].map((c) => map(c) ?? c).join('');
  if (direct !== g) return direct;
  const d = g.normalize('NFD');
  if (d === g || !/^[A-Za-z]\p{M}+$/u.test(d)) return g;
  const base = map(d[0]);
  return base ? base + d.slice(1) : g;
}

/** Marks that only appear in emoji: the emoji presentation selector, the keycap and skin tones. */
const EMOJI_PART = /[\uFE0F\u20E3\u{1F3FB}-\u{1F3FF}]/u;

const isBreak = (g: string) => g === '\n' || g === '\r\n' || g === '\r';

const lines = (text: string) => text.split(/\r\n|\n|\r/);

/** Turns the text 180°: the lines in reverse order, each line backwards, with each letter turned. */
function turn(text: string): string {
  return lines(text).map((line) => graphemes(line).map((g) => mapCluster(g, (c) => TURN[c])).reverse().join('')).reverse().join('\n');
}

export interface StyleOptions {
  /** Combining-mark styles: also draw the line through spaces, so it runs unbroken. */
  marksOnSpaces?: boolean;
}

/** Writes the text in one style. Characters the style has no form for stay as they are. */
export function styleText(text: string, id: StyleId, opts: StyleOptions = {}): string {
  switch (id) {
    case 'upsideDown': return turn(text);
    // Turned letters in the same order: it reads correctly when the screen is flipped top to bottom.
    case 'flipped': return lines(text).map((line) => graphemes(line).map((g) => mapCluster(g, (c) => TURN[c])).join('')).join('\n');
    case 'mirrored': return lines(text).map((line) => graphemes(line).map((g) => mapCluster(g, (c) => MIRROR[c])).reverse().join('')).join('\n');
    case 'reversed': return lines(text).map((line) => graphemes(line).reverse().join('')).join('\n');
    case 'spaced': return lines(text).map((line) => graphemes(line).join(' ')).join('\n');
    default: break;
  }
  const mark = MARKS[id];
  if (mark) {
    const spaces = opts.marksOnSpaces ?? true;
    return graphemes(text).map((g) => (isBreak(g) || g === '\t' || (!spaces && /^\s+$/u.test(g)) ? g : g + mark)).join('');
  }
  let out = '';
  for (const g of graphemes(text)) out += g.length === 1 && g.charCodeAt(0) < 0x80 ? (mapCodePoint(g, id) ?? g) : mapCluster(g, (c) => mapCodePoint(c, id));
  return out;
}

/** Letters that look the same turned (or mirrored), so leaving them as they are is not a gap. */
const SYMMETRIC: Partial<Record<StyleId, Set<string>>> = {
  upsideDown: new Set([...'HINOSXZosxz08']),
  flipped: new Set([...'HINOSXZosxz08']),
  mirrored: new Set([...'AHIMOTUVWXYilmnouvwx018']),
};

/** Letters and digits the style has no form for, each listed once (for "these stay as typed" notes). */
export function unstyled(text: string, id: StyleId): string[] {
  if (MARKS[id] || id === 'reversed' || id === 'spaced') return [];
  const seen = new Set<string>();
  const same = SYMMETRIC[id];
  for (const g of graphemes(text, 20_000)) {
    if (!/^[\p{L}\p{N}]/u.test(g) || seen.has(g) || same?.has(g)) continue;
    if (styleText(g, id) === g) seen.add(g);
  }
  return [...seen];
}
