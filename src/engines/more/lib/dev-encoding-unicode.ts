// Character names, general categories and hidden characters for the dev-encoding batch.
// The name list is small on purpose: ASCII, Latin-1, common punctuation, spaces, invisible characters and a few
// symbols, plus names worked out by rule (accented Latin letters, CJK ideographs, Hangul syllables, tags).

import { hex4 } from './dev-encoding';

// ---------- names ----------

/** Control characters: abbreviation and name (Unicode name aliases, as ASCII tables use them). */
export const CONTROLS: [abbr: string, name: string][] = [
  ['NUL', 'NULL'], ['SOH', 'START OF HEADING'], ['STX', 'START OF TEXT'], ['ETX', 'END OF TEXT'], ['EOT', 'END OF TRANSMISSION'],
  ['ENQ', 'ENQUIRY'], ['ACK', 'ACKNOWLEDGE'], ['BEL', 'BELL'], ['BS', 'BACKSPACE'], ['HT', 'HORIZONTAL TABULATION'], ['LF', 'LINE FEED'],
  ['VT', 'VERTICAL TABULATION'], ['FF', 'FORM FEED'], ['CR', 'CARRIAGE RETURN'], ['SO', 'SHIFT OUT'], ['SI', 'SHIFT IN'],
  ['DLE', 'DATA LINK ESCAPE'], ['DC1', 'DEVICE CONTROL ONE'], ['DC2', 'DEVICE CONTROL TWO'], ['DC3', 'DEVICE CONTROL THREE'],
  ['DC4', 'DEVICE CONTROL FOUR'], ['NAK', 'NEGATIVE ACKNOWLEDGE'], ['SYN', 'SYNCHRONOUS IDLE'], ['ETB', 'END OF TRANSMISSION BLOCK'],
  ['CAN', 'CANCEL'], ['EM', 'END OF MEDIUM'], ['SUB', 'SUBSTITUTE'], ['ESC', 'ESCAPE'], ['FS', 'FILE SEPARATOR'], ['GS', 'GROUP SEPARATOR'],
  ['RS', 'RECORD SEPARATOR'], ['US', 'UNIT SEPARATOR'],
];
const DIGIT_NAMES = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
const PRINTABLE = ['SPACE', 'EXCLAMATION MARK', 'QUOTATION MARK', 'NUMBER SIGN', 'DOLLAR SIGN', 'PERCENT SIGN', 'AMPERSAND', 'APOSTROPHE',
  'LEFT PARENTHESIS', 'RIGHT PARENTHESIS', 'ASTERISK', 'PLUS SIGN', 'COMMA', 'HYPHEN-MINUS', 'FULL STOP', 'SOLIDUS'];
const PRINTABLE2 = ['COLON', 'SEMICOLON', 'LESS-THAN SIGN', 'EQUALS SIGN', 'GREATER-THAN SIGN', 'QUESTION MARK', 'COMMERCIAL AT'];
const PRINTABLE3 = ['LEFT SQUARE BRACKET', 'REVERSE SOLIDUS', 'RIGHT SQUARE BRACKET', 'CIRCUMFLEX ACCENT', 'LOW LINE', 'GRAVE ACCENT'];
const PRINTABLE4 = ['LEFT CURLY BRACKET', 'VERTICAL LINE', 'RIGHT CURLY BRACKET', 'TILDE'];

/** The Unicode name of an ASCII character (controls by their alias). */
export function asciiName(cp: number): string {
  if (cp < 0x20) return CONTROLS[cp][1];
  if (cp < 0x30) return PRINTABLE[cp - 0x20];
  if (cp < 0x3a) return `DIGIT ${DIGIT_NAMES[cp - 0x30]}`;
  if (cp < 0x41) return PRINTABLE2[cp - 0x3a];
  if (cp < 0x5b) return `LATIN CAPITAL LETTER ${String.fromCharCode(cp)}`;
  if (cp < 0x61) return PRINTABLE3[cp - 0x5b];
  if (cp < 0x7b) return `LATIN SMALL LETTER ${String.fromCharCode(cp - 32)}`;
  if (cp < 0x7f) return PRINTABLE4[cp - 0x7b];
  return 'DELETE';
}

// Latin-1 symbols (U+00A0 to U+00BF), then the letters' marks (U+00C0 to U+00DF; small letters are 0x20 higher).
const LATIN1_SYMBOLS = ['NO-BREAK SPACE', 'INVERTED EXCLAMATION MARK', 'CENT SIGN', 'POUND SIGN', 'CURRENCY SIGN', 'YEN SIGN', 'BROKEN BAR',
  'SECTION SIGN', 'DIAERESIS', 'COPYRIGHT SIGN', 'FEMININE ORDINAL INDICATOR', 'LEFT-POINTING DOUBLE ANGLE QUOTATION MARK', 'NOT SIGN',
  'SOFT HYPHEN', 'REGISTERED SIGN', 'MACRON', 'DEGREE SIGN', 'PLUS-MINUS SIGN', 'SUPERSCRIPT TWO', 'SUPERSCRIPT THREE', 'ACUTE ACCENT',
  'MICRO SIGN', 'PILCROW SIGN', 'MIDDLE DOT', 'CEDILLA', 'SUPERSCRIPT ONE', 'MASCULINE ORDINAL INDICATOR',
  'RIGHT-POINTING DOUBLE ANGLE QUOTATION MARK', 'VULGAR FRACTION ONE QUARTER', 'VULGAR FRACTION ONE HALF', 'VULGAR FRACTION THREE QUARTERS',
  'INVERTED QUESTION MARK'];
const LATIN1_LETTERS = ['A WITH GRAVE', 'A WITH ACUTE', 'A WITH CIRCUMFLEX', 'A WITH TILDE', 'A WITH DIAERESIS', 'A WITH RING ABOVE', 'AE',
  'C WITH CEDILLA', 'E WITH GRAVE', 'E WITH ACUTE', 'E WITH CIRCUMFLEX', 'E WITH DIAERESIS', 'I WITH GRAVE', 'I WITH ACUTE',
  'I WITH CIRCUMFLEX', 'I WITH DIAERESIS', 'ETH', 'N WITH TILDE', 'O WITH GRAVE', 'O WITH ACUTE', 'O WITH CIRCUMFLEX', 'O WITH TILDE',
  'O WITH DIAERESIS', '', 'O WITH STROKE', 'U WITH GRAVE', 'U WITH ACUTE', 'U WITH CIRCUMFLEX', 'U WITH DIAERESIS', 'Y WITH ACUTE', 'THORN'];

// Combining marks: their own name, and the words used for a letter that carries one ("E WITH ACUTE").
const MARKS: Record<number, [own: string, withName: string]> = {
  0x300: ['GRAVE ACCENT', 'GRAVE'], 0x301: ['ACUTE ACCENT', 'ACUTE'], 0x302: ['CIRCUMFLEX ACCENT', 'CIRCUMFLEX'], 0x303: ['TILDE', 'TILDE'],
  0x304: ['MACRON', 'MACRON'], 0x306: ['BREVE', 'BREVE'], 0x307: ['DOT ABOVE', 'DOT ABOVE'], 0x308: ['DIAERESIS', 'DIAERESIS'],
  0x309: ['HOOK ABOVE', 'HOOK ABOVE'], 0x30a: ['RING ABOVE', 'RING ABOVE'], 0x30b: ['DOUBLE ACUTE ACCENT', 'DOUBLE ACUTE'],
  0x30c: ['CARON', 'CARON'], 0x30f: ['DOUBLE GRAVE ACCENT', 'DOUBLE GRAVE'], 0x311: ['INVERTED BREVE', 'INVERTED BREVE'],
  0x31b: ['HORN', 'HORN'], 0x323: ['DOT BELOW', 'DOT BELOW'], 0x324: ['DIAERESIS BELOW', 'DIAERESIS BELOW'], 0x325: ['RING BELOW', 'RING BELOW'],
  0x326: ['COMMA BELOW', 'COMMA BELOW'], 0x327: ['CEDILLA', 'CEDILLA'], 0x328: ['OGONEK', 'OGONEK'],
  0x32d: ['CIRCUMFLEX ACCENT BELOW', 'CIRCUMFLEX BELOW'], 0x32e: ['BREVE BELOW', 'BREVE BELOW'], 0x330: ['TILDE BELOW', 'TILDE BELOW'],
  0x331: ['MACRON BELOW', 'LINE BELOW'],
};

const GREEK = ['ALPHA', 'BETA', 'GAMMA', 'DELTA', 'EPSILON', 'ZETA', 'ETA', 'THETA', 'IOTA', 'KAPPA', 'LAMDA', 'MU', 'NU', 'XI', 'OMICRON', 'PI',
  'RHO', 'FINAL SIGMA', 'SIGMA', 'TAU', 'UPSILON', 'PHI', 'CHI', 'PSI', 'OMEGA'];
const CYRILLIC = ['A', 'BE', 'VE', 'GHE', 'DE', 'IE', 'ZHE', 'ZE', 'I', 'SHORT I', 'KA', 'EL', 'EM', 'EN', 'O', 'PE', 'ER', 'ES', 'TE', 'U', 'EF',
  'HA', 'TSE', 'CHE', 'SHA', 'SHCHA', 'HARD SIGN', 'YERU', 'SOFT SIGN', 'E', 'YU', 'YA'];
const JAMO_L = ['G', 'GG', 'N', 'D', 'DD', 'R', 'M', 'B', 'BB', 'S', 'SS', '', 'J', 'JJ', 'C', 'K', 'T', 'P', 'H'];
const JAMO_V = ['A', 'AE', 'YA', 'YAE', 'EO', 'E', 'YEO', 'YE', 'O', 'WA', 'WAE', 'OE', 'YO', 'U', 'WEO', 'WE', 'WI', 'YU', 'EU', 'YI', 'I'];
const JAMO_T = ['', 'G', 'GG', 'GS', 'N', 'NJ', 'NH', 'D', 'L', 'LG', 'LM', 'LB', 'LS', 'LT', 'LP', 'LH', 'M', 'B', 'BS', 'S', 'SS', 'NG', 'J', 'C',
  'K', 'T', 'P', 'H'];

// Everything else the list knows, as "code name" pairs.
const LIST = `0085 NEXT LINE (NEL)|0131 LATIN SMALL LETTER DOTLESS I|0110 LATIN CAPITAL LETTER D WITH STROKE|0111 LATIN SMALL LETTER D WITH STROKE
|0126 LATIN CAPITAL LETTER H WITH STROKE|0127 LATIN SMALL LETTER H WITH STROKE|0141 LATIN CAPITAL LETTER L WITH STROKE
|0142 LATIN SMALL LETTER L WITH STROKE|014A LATIN CAPITAL LETTER ENG|014B LATIN SMALL LETTER ENG|0152 LATIN CAPITAL LIGATURE OE
|0153 LATIN SMALL LIGATURE OE|017F LATIN SMALL LETTER LONG S|0192 LATIN SMALL LETTER F WITH HOOK|1E9E LATIN CAPITAL LETTER SHARP S
|02BC MODIFIER LETTER APOSTROPHE|02C6 MODIFIER LETTER CIRCUMFLEX ACCENT|02DC SMALL TILDE|034F COMBINING GRAPHEME JOINER
|0401 CYRILLIC CAPITAL LETTER IO|0451 CYRILLIC SMALL LETTER IO|0404 CYRILLIC CAPITAL LETTER UKRAINIAN IE|0454 CYRILLIC SMALL LETTER UKRAINIAN IE
|0406 CYRILLIC CAPITAL LETTER BYELORUSSIAN-UKRAINIAN I|0456 CYRILLIC SMALL LETTER BYELORUSSIAN-UKRAINIAN I|0407 CYRILLIC CAPITAL LETTER YI
|0457 CYRILLIC SMALL LETTER YI|061C ARABIC LETTER MARK|115F HANGUL CHOSEONG FILLER|1160 HANGUL JUNGSEONG FILLER|1680 OGHAM SPACE MARK
|180E MONGOLIAN VOWEL SEPARATOR|2000 EN QUAD|2001 EM QUAD|2002 EN SPACE|2003 EM SPACE|2004 THREE-PER-EM SPACE|2005 FOUR-PER-EM SPACE
|2006 SIX-PER-EM SPACE|2007 FIGURE SPACE|2008 PUNCTUATION SPACE|2009 THIN SPACE|200A HAIR SPACE|200B ZERO WIDTH SPACE
|200C ZERO WIDTH NON-JOINER|200D ZERO WIDTH JOINER|200E LEFT-TO-RIGHT MARK|200F RIGHT-TO-LEFT MARK|2010 HYPHEN|2011 NON-BREAKING HYPHEN
|2012 FIGURE DASH|2013 EN DASH|2014 EM DASH|2015 HORIZONTAL BAR|2016 DOUBLE VERTICAL LINE|2017 DOUBLE LOW LINE
|2018 LEFT SINGLE QUOTATION MARK|2019 RIGHT SINGLE QUOTATION MARK|201A SINGLE LOW-9 QUOTATION MARK|201B SINGLE HIGH-REVERSED-9 QUOTATION MARK
|201C LEFT DOUBLE QUOTATION MARK|201D RIGHT DOUBLE QUOTATION MARK|201E DOUBLE LOW-9 QUOTATION MARK|201F DOUBLE HIGH-REVERSED-9 QUOTATION MARK
|2020 DAGGER|2021 DOUBLE DAGGER|2022 BULLET|2023 TRIANGULAR BULLET|2024 ONE DOT LEADER|2025 TWO DOT LEADER|2026 HORIZONTAL ELLIPSIS
|2027 HYPHENATION POINT|2028 LINE SEPARATOR|2029 PARAGRAPH SEPARATOR|202A LEFT-TO-RIGHT EMBEDDING|202B RIGHT-TO-LEFT EMBEDDING
|202C POP DIRECTIONAL FORMATTING|202D LEFT-TO-RIGHT OVERRIDE|202E RIGHT-TO-LEFT OVERRIDE|202F NARROW NO-BREAK SPACE|2030 PER MILLE SIGN
|2031 PER TEN THOUSAND SIGN|2032 PRIME|2033 DOUBLE PRIME|2039 SINGLE LEFT-POINTING ANGLE QUOTATION MARK
|203A SINGLE RIGHT-POINTING ANGLE QUOTATION MARK|203C DOUBLE EXCLAMATION MARK|2044 FRACTION SLASH|205F MEDIUM MATHEMATICAL SPACE
|2060 WORD JOINER|2061 FUNCTION APPLICATION|2062 INVISIBLE TIMES|2063 INVISIBLE SEPARATOR|2064 INVISIBLE PLUS|2066 LEFT-TO-RIGHT ISOLATE
|2067 RIGHT-TO-LEFT ISOLATE|2068 FIRST STRONG ISOLATE|2069 POP DIRECTIONAL ISOLATE|20A9 WON SIGN|20AA NEW SHEQEL SIGN|20AC EURO SIGN
|20B1 PESO SIGN|20B9 INDIAN RUPEE SIGN|20BA TURKISH LIRA SIGN|20BD RUBLE SIGN|20BF BITCOIN SIGN|20E3 COMBINING ENCLOSING KEYCAP
|2103 DEGREE CELSIUS|2109 DEGREE FAHRENHEIT|2116 NUMERO SIGN|2122 TRADE MARK SIGN|2126 OHM SIGN|212A KELVIN SIGN|212B ANGSTROM SIGN
|2190 LEFTWARDS ARROW|2191 UPWARDS ARROW|2192 RIGHTWARDS ARROW|2193 DOWNWARDS ARROW|2194 LEFT RIGHT ARROW|21D2 RIGHTWARDS DOUBLE ARROW
|2200 FOR ALL|2202 PARTIAL DIFFERENTIAL|2203 THERE EXISTS|2205 EMPTY SET|2207 NABLA|2208 ELEMENT OF|2211 N-ARY SUMMATION|2212 MINUS SIGN
|2215 DIVISION SLASH|2217 ASTERISK OPERATOR|221A SQUARE ROOT|221E INFINITY|2227 LOGICAL AND|2228 LOGICAL OR|2229 INTERSECTION|222A UNION
|222B INTEGRAL|2248 ALMOST EQUAL TO|2260 NOT EQUAL TO|2261 IDENTICAL TO|2264 LESS-THAN OR EQUAL TO|2265 GREATER-THAN OR EQUAL TO
|22C5 DOT OPERATOR|2318 PLACE OF INTEREST SIGN|2325 OPTION KEY|25A0 BLACK SQUARE|25A1 WHITE SQUARE|25B2 BLACK UP-POINTING TRIANGLE
|25BC BLACK DOWN-POINTING TRIANGLE|25CB WHITE CIRCLE|25CC DOTTED CIRCLE|25CF BLACK CIRCLE|2600 BLACK SUN WITH RAYS|2601 CLOUD|2602 UMBRELLA
|2603 SNOWMAN|2605 BLACK STAR|2606 WHITE STAR|2610 BALLOT BOX|2611 BALLOT BOX WITH CHECK|2612 BALLOT BOX WITH X|2615 HOT BEVERAGE
|2639 WHITE FROWNING FACE|263A WHITE SMILING FACE|2640 FEMALE SIGN|2642 MALE SIGN|2660 BLACK SPADE SUIT|2663 BLACK CLUB SUIT
|2665 BLACK HEART SUIT|2666 BLACK DIAMOND SUIT|266A EIGHTH NOTE|26A0 WARNING SIGN|26A1 HIGH VOLTAGE SIGN|2705 WHITE HEAVY CHECK MARK
|2713 CHECK MARK|2714 HEAVY CHECK MARK|2716 HEAVY MULTIPLICATION X|2717 BALLOT X|2728 SPARKLES|274C CROSS MARK|2764 HEAVY BLACK HEART
|27A1 BLACK RIGHTWARDS ARROW|2800 BRAILLE PATTERN BLANK|2B50 WHITE MEDIUM STAR|3000 IDEOGRAPHIC SPACE|3001 IDEOGRAPHIC COMMA
|3002 IDEOGRAPHIC FULL STOP|300C LEFT CORNER BRACKET|300D RIGHT CORNER BRACKET|30FB KATAKANA MIDDLE DOT|3164 HANGUL FILLER
|FEFF ZERO WIDTH NO-BREAK SPACE|FFA0 HALFWIDTH HANGUL FILLER|FFF9 INTERLINEAR ANNOTATION ANCHOR|FFFA INTERLINEAR ANNOTATION SEPARATOR
|FFFB INTERLINEAR ANNOTATION TERMINATOR|FFFC OBJECT REPLACEMENT CHARACTER|FFFD REPLACEMENT CHARACTER|1F308 RAINBOW|1F30D EARTH GLOBE EUROPE-AFRICA
|1F30E EARTH GLOBE AMERICAS|1F30F EARTH GLOBE ASIA-AUSTRALIA|1F31F GLOWING STAR|1F389 PARTY POPPER|1F3F3 WAVING WHITE FLAG
|1F3F4 WAVING BLACK FLAG|1F3FB EMOJI MODIFIER FITZPATRICK TYPE-1-2|1F3FC EMOJI MODIFIER FITZPATRICK TYPE-3|1F3FD EMOJI MODIFIER FITZPATRICK TYPE-4
|1F3FE EMOJI MODIFIER FITZPATRICK TYPE-5|1F3FF EMOJI MODIFIER FITZPATRICK TYPE-6|1F440 EYES|1F44B WAVING HAND SIGN|1F44D THUMBS UP SIGN
|1F44E THUMBS DOWN SIGN|1F44F CLAPPING HANDS SIGN|1F466 BOY|1F467 GIRL|1F468 MAN|1F469 WOMAN|1F499 BLUE HEART|1F49A GREEN HEART
|1F49B YELLOW HEART|1F49C PURPLE HEART|1F4A1 ELECTRIC LIGHT BULB|1F4AF HUNDRED POINTS SYMBOL|1F4BB PERSONAL COMPUTER|1F4E6 PACKAGE
|1F4F1 MOBILE PHONE|1F511 KEY|1F512 LOCK|1F513 OPEN LOCK|1F525 FIRE|1F5A4 BLACK HEART|1F600 GRINNING FACE|1F602 FACE WITH TEARS OF JOY
|1F60A SMILING FACE WITH SMILING EYES|1F60D SMILING FACE WITH HEART-SHAPED EYES|1F60E SMILING FACE WITH SUNGLASSES|1F622 CRYING FACE
|1F62D LOUDLY CRYING FACE|1F642 SLIGHTLY SMILING FACE|1F64F PERSON WITH FOLDED HANDS|1F680 ROCKET|1F914 THINKING FACE
|1F923 ROLLING ON THE FLOOR LAUGHING|1F9E1 ORANGE HEART|E0001 LANGUAGE TAG|E007F CANCEL TAG`;
let named: Map<number, string> | null = null;
function list(): Map<number, string> {
  if (named) return named;
  named = new Map();
  for (const item of LIST.split('|')) {
    const t = item.trim();
    const sp = t.indexOf(' ');
    named.set(parseInt(t.slice(0, sp), 16), t.slice(sp + 1));
  }
  return named;
}

/** A character's Unicode name when the built-in list knows it or it follows a rule, else ''. */
export function charName(cp: number): string {
  if (cp < 0x80) return asciiName(cp);
  if (cp < 0xa0) return cp === 0x85 ? 'NEXT LINE (NEL)' : `<control-${hex4(cp)}>`;
  if (cp < 0xc0) return LATIN1_SYMBOLS[cp - 0xa0];
  if (cp === 0xd7) return 'MULTIPLICATION SIGN';
  if (cp === 0xf7) return 'DIVISION SIGN';
  if (cp === 0xdf) return 'LATIN SMALL LETTER SHARP S';
  if (cp === 0xff) return 'LATIN SMALL LETTER Y WITH DIAERESIS';
  if (cp < 0x100) return `LATIN ${cp < 0xe0 ? 'CAPITAL' : 'SMALL'} LETTER ${LATIN1_LETTERS[(cp - 0xc0) % 0x20]}`;
  const known = list().get(cp);
  if (known) return known;
  if (MARKS[cp]) return `COMBINING ${MARKS[cp][0]}`;
  // An accented Latin letter with one mark: the name follows from its parts.
  if ((cp >= 0x100 && cp < 0x250) || (cp >= 0x1e00 && cp < 0x1f00)) {
    const d = String.fromCodePoint(cp).normalize('NFD');
    const base = d.codePointAt(0)!;
    const marks = [...d.slice(1)].map((c) => c.codePointAt(0)!);
    if (marks.length === 1 && MARKS[marks[0]] && /[A-Za-z]/.test(String.fromCodePoint(base))) {
      return `LATIN ${base < 0x60 ? 'CAPITAL' : 'SMALL'} LETTER ${String.fromCodePoint(base).toUpperCase()} WITH ${MARKS[marks[0]][1]}`;
    }
  }
  if (cp >= 0x391 && cp <= 0x3a9 && cp !== 0x3a2) return `GREEK CAPITAL LETTER ${GREEK[cp - 0x391]}`;
  if (cp >= 0x3b1 && cp <= 0x3c9) return `GREEK SMALL LETTER ${GREEK[cp - 0x3b1]}`;
  if (cp >= 0x410 && cp <= 0x42f) return `CYRILLIC CAPITAL LETTER ${CYRILLIC[cp - 0x410]}`;
  if (cp >= 0x430 && cp <= 0x44f) return `CYRILLIC SMALL LETTER ${CYRILLIC[cp - 0x430]}`;
  if (cp >= 0xac00 && cp <= 0xd7a3) {
    const s = cp - 0xac00;
    return `HANGUL SYLLABLE ${JAMO_L[Math.floor(s / 588)]}${JAMO_V[Math.floor((s % 588) / 28)]}${JAMO_T[s % 28]}`;
  }
  if (cp >= 0xff01 && cp <= 0xff5e) return `FULLWIDTH ${asciiName(cp - 0xfee0)}`;
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return `REGIONAL INDICATOR SYMBOL LETTER ${String.fromCharCode(65 + cp - 0x1f1e6)}`;
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `VARIATION SELECTOR-${cp - 0xfe00 + 1}`;
  if (cp >= 0xe0100 && cp <= 0xe01ef) return `VARIATION SELECTOR-${cp - 0xe0100 + 17}`;
  if (cp >= 0xe0020 && cp <= 0xe007e) return `TAG ${asciiName(cp - 0xe0000)}`;
  const ch = String.fromCodePoint(cp);
  if (/\p{Unified_Ideograph}/u.test(ch)) {
    const compat = (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x2f800 && cp <= 0x2fa1f);
    return `CJK ${compat ? 'COMPATIBILITY' : 'UNIFIED'} IDEOGRAPH-${hex4(cp)}`;
  }
  if (cp >= 0xd800 && cp <= 0xdfff) return `<surrogate-${hex4(cp)}>`;
  if (/\p{Co}/u.test(ch)) return `<private-use-${hex4(cp)}>`;
  if ((cp & 0xfffe) === 0xfffe || (cp >= 0xfdd0 && cp <= 0xfdef)) return `<noncharacter-${hex4(cp)}>`;
  return '';
}

/** "Latin capital letter A", "Digit zero": a Unicode name in sentence case, for friendlier tables. */
export function sentenceName(name: string): string {
  const s = name.toLowerCase().replace(/capital (letter|ligature) ([a-z]+)$/, (_m, w, l) => `capital ${w} ${l.toUpperCase()}`);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------- general categories ----------

const CATS: [code: string, name: string][] = [
  ['Lu', 'Uppercase letter'], ['Ll', 'Lowercase letter'], ['Lt', 'Titlecase letter'], ['Lm', 'Modifier letter'], ['Lo', 'Other letter'],
  ['Mn', 'Nonspacing mark'], ['Mc', 'Spacing mark'], ['Me', 'Enclosing mark'], ['Nd', 'Decimal digit'], ['Nl', 'Letter number'],
  ['No', 'Other number'], ['Pc', 'Connector punctuation'], ['Pd', 'Dash punctuation'], ['Ps', 'Open punctuation'], ['Pe', 'Close punctuation'],
  ['Pi', 'Initial quote'], ['Pf', 'Final quote'], ['Po', 'Other punctuation'], ['Sm', 'Math symbol'], ['Sc', 'Currency symbol'],
  ['Sk', 'Modifier symbol'], ['So', 'Other symbol'], ['Zs', 'Space separator'], ['Zl', 'Line separator'], ['Zp', 'Paragraph separator'],
  ['Cc', 'Control'], ['Cf', 'Format'], ['Cs', 'Surrogate'], ['Co', 'Private use'],
];
let catRes: [RegExp, string, string][] | null = null;
/** The general category of one code point, e.g. ['Ll', 'Lowercase letter'], read with \p{…} regexes. */
export function category(ch: string): [code: string, name: string] {
  catRes ??= CATS.map(([c, n]) => [new RegExp(`^\\p{${c}}$`, 'u'), c, n]);
  for (const [re, c, n] of catRes) if (re.test(ch)) return [c, n];
  return ['Cn', 'Unassigned'];
}

// ---------- inspecting characters ----------

type Segmenter = { segment(s: string): Iterable<{ segment: string }> };
const segmenter = (): Segmenter | null => {
  const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Segmenter }).Segmenter;
  return S ? new S(undefined, { granularity: 'grapheme' }) : null;
};
/** Up to `max` user-perceived characters (graphemes), and whether the text had more. */
export function graphemes(text: string, max = Infinity): { list: string[]; more: boolean } {
  const seg = segmenter();
  const list: string[] = [];
  const it = seg ? seg.segment(text) : Array.from(text).map((segment) => ({ segment }));
  for (const { segment } of it) {
    if (list.length >= max) return { list, more: true };
    list.push(segment);
  }
  return { list, more: false };
}

/** A character as a table cell can show it: control pictures for controls, a mark on a dotted circle, invisibles named. */
export function visible(g: string): string {
  const cp = g.codePointAt(0)!;
  if (g === '\r\n') return '␍␊';
  if (cp < 0x20) return String.fromCodePoint(0x2400 + cp);
  if (cp === 0x7f) return '␡';
  if (g === ' ') return '␣';
  if (/^[\p{Mn}\p{Me}]/u.test(g)) return `◌${g}`;
  if (/^[\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\p{Cs}]$/u.test(g) || HIDDEN_LOOKING.has(cp)) return '(invisible)';
  return g;
}
const HIDDEN_LOOKING = new Set([0x115f, 0x1160, 0x3164, 0xffa0, 0x2800]);

const utf8Hex = (ch: string) => [...new TextEncoder().encode(ch)].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const utf16Hex = (ch: string) => Array.from({ length: ch.length }, (_, i) => hex4(ch.charCodeAt(i))).join(' ');

export interface InspectRow { index: number; char: string; cp: number; name: string; cat: string; utf8: string; utf16: string }
/** One row per code point, grouped by grapheme: the first row of each shows the whole character and its number. */
export function inspect(text: string, maxChars = 2000, maxRows = 10_000): { rows: InspectRow[]; chars: number; more: boolean } {
  const { list, more } = graphemes(text, maxChars);
  const rows: InspectRow[] = [];
  let cut = more;
  list.forEach((g, gi) => {
    let first = true;
    for (const ch of g) {
      if (rows.length >= maxRows) { cut = true; return; }
      const cp = ch.codePointAt(0)!;
      const [code, name] = category(ch);
      rows.push({ index: first ? gi + 1 : 0, char: first ? visible(g) : '', cp, name: charName(cp) || '—', cat: `${name} (${code})`, utf8: utf8Hex(ch), utf16: utf16Hex(ch) });
      first = false;
    }
  });
  return { rows, chars: list.length, more: cut };
}

// ---------- hidden characters ----------

export interface HiddenKind { id: string; label: string }
export const KINDS: HiddenKind[] = [
  { id: 'nbsp', label: 'No-break spaces' },
  { id: 'space', label: 'Other spaces' },
  { id: 'zero', label: 'Zero-width characters' },
  { id: 'bom', label: 'Byte order marks' },
  { id: 'bidi', label: 'Text direction marks' },
  { id: 'shy', label: 'Soft hyphens' },
  { id: 'cr', label: 'Carriage returns' },
  { id: 'sep', label: 'Line and paragraph separators' },
  { id: 'ctrl', label: 'Control characters' },
  { id: 'tag', label: 'Tag characters (hidden text)' },
  { id: 'blank', label: 'Blank-looking letters' },
  { id: 'format', label: 'Other invisible characters' },
];

/** Abbreviation and kind of each hidden character the visualizer marks. */
const HIDDEN: Record<number, [abbr: string, kind: string]> = {
  0xa0: ['NBSP', 'nbsp'], 0x202f: ['NNBSP', 'nbsp'], 0x2007: ['FIGSP', 'nbsp'],
  0x1680: ['OGHAM SP', 'space'], 0x2000: ['NQSP', 'space'], 0x2001: ['MQSP', 'space'], 0x2002: ['ENSP', 'space'], 0x2003: ['EMSP', 'space'],
  0x2004: ['3/MSP', 'space'], 0x2005: ['4/MSP', 'space'], 0x2006: ['6/MSP', 'space'], 0x2008: ['PUNCSP', 'space'], 0x2009: ['THSP', 'space'],
  0x200a: ['HSP', 'space'], 0x205f: ['MMSP', 'space'], 0x3000: ['IDSP', 'space'],
  0x200b: ['ZWSP', 'zero'], 0x200c: ['ZWNJ', 'zero'], 0x200d: ['ZWJ', 'zero'], 0x2060: ['WJ', 'zero'], 0x180e: ['MVS', 'zero'], 0x34f: ['CGJ', 'zero'],
  0xfeff: ['BOM', 'bom'],
  0x200e: ['LRM', 'bidi'], 0x200f: ['RLM', 'bidi'], 0x61c: ['ALM', 'bidi'], 0x202a: ['LRE', 'bidi'], 0x202b: ['RLE', 'bidi'], 0x202c: ['PDF', 'bidi'],
  0x202d: ['LRO', 'bidi'], 0x202e: ['RLO', 'bidi'], 0x2066: ['LRI', 'bidi'], 0x2067: ['RLI', 'bidi'], 0x2068: ['FSI', 'bidi'], 0x2069: ['PDI', 'bidi'],
  0xad: ['SHY', 'shy'], 0x2028: ['LSEP', 'sep'], 0x2029: ['PSEP', 'sep'], 0x85: ['NEL', 'sep'],
  0x115f: ['HCF', 'blank'], 0x1160: ['HJF', 'blank'], 0x3164: ['HF', 'blank'], 0xffa0: ['HWHF', 'blank'], 0x2800: ['BRAILLE BLANK', 'blank'],
  0x2061: ['FA', 'format'], 0x2062: ['IT', 'format'], 0x2063: ['IS', 'format'], 0x2064: ['IP', 'format'],
};
/** What the visualizer would call a character, or null for ordinary text. Tab, CR and LF are handled by the caller. */
export function hiddenOf(ch: string): [abbr: string, kind: string] | null {
  const cp = ch.codePointAt(0)!;
  const h = HIDDEN[cp];
  if (h) return h;
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return [cp < 0x20 ? CONTROLS[cp][0] : cp === 0x7f ? 'DEL' : `U+${hex4(cp)}`, 'ctrl'];
  if (cp >= 0xe0000 && cp <= 0xe007f) return [cp >= 0xe0020 && cp <= 0xe007e ? `TAG ${String.fromCharCode(cp - 0xe0000)}` : `U+${hex4(cp)}`, 'tag'];
  if (/\p{Cf}/u.test(ch)) return [`U+${hex4(cp)}`, 'format'];
  return null;
}

// One pass finds them all. Emoji that rightly use joiners (woman, joiner, laptop), and flag tag sequences (🏴 + tags), are skipped.
const EMOJI_SEQ = String.raw`\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)+|\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}`;
const INVISIBLE = String.raw`\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\xA0\xAD\u034F\u061C\u115F\u1160\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u2064\u2066-\u206F\u2800\u3000\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{1D173}-\u{1D17A}\u{110BD}\u{110CD}\u{13430}-\u{1343F}\u{1BCA0}-\u{1BCA3}`;
const VISUALIZE_RE = new RegExp(`(${EMOJI_SEQ})|\\r\\n|[\\t\\r\\n ${INVISIBLE}]`, 'gu');
// Joiners between two letters are part of the spelling in Persian and Indic scripts, so cleaning keeps them.
const CLEAN_RE = new RegExp(`(${EMOJI_SEQ})|((?<=\\p{L}\\p{M}*)[\\u200C\\u200D](?=\\p{L}))|\\r\\n|[\\r${INVISIBLE}]`, 'gu');
// Spaces at the end of a line. The lookbehind makes a match start only where a run of spaces starts: without it,
// a long run that does not end a line is tried again from every space in it, which takes minutes on a big paste.
const TRAILING_RE = /(?<![ \t\u{a0}])[ \t\u{a0}]+(?=\r?\n|\r|$)/gu;
const TRIM_RE = /(?<![ \t])[ \t]+(?=\r?\n|\r|$)/g;

export interface HiddenScan {
  counts: Record<string, number>;
  abbrs: Record<string, Set<string>>;
  hidden: number;
  tabs: number;
  spaces: number;
  lf: number; crlf: number; cr: number;
  trailing: number;
}

export interface VisualizeOptions { spaces?: boolean; ends?: boolean }
/** Hidden characters shown as markers ("[NBSP]", "→" for a tab, "·" for a space), with counts by kind. */
export function visualize(text: string, o: VisualizeOptions = {}): { text: string; scan: HiddenScan } {
  const scan: HiddenScan = { counts: {}, abbrs: {}, hidden: 0, tabs: 0, spaces: 0, lf: 0, crlf: 0, cr: 0, trailing: 0 };
  scan.trailing = (text.match(TRAILING_RE) || []).length;
  const out = text.replace(VISUALIZE_RE, (m, emoji) => {
    if (emoji) return m;
    if (m === ' ') { scan.spaces++; return o.spaces ? '·' : ' '; }
    if (m === '\t') { scan.tabs++; return '→\t'; }
    if (m === '\n') { scan.lf++; return o.ends ? '↵\n' : '\n'; }
    if (m === '\r\n') { scan.crlf++; return o.ends ? '␍↵\n' : '\r\n'; }
    if (m === '\r') { scan.cr++; scan.counts.cr = (scan.counts.cr ?? 0) + 1; scan.hidden++; return o.ends ? '␍\n' : '[CR]\n'; } // a lone CR ends a line in old Mac files
    const h = hiddenOf(m);
    if (!h) return m;
    const [abbr, kind] = h;
    scan.counts[kind] = (scan.counts[kind] ?? 0) + 1;
    (scan.abbrs[kind] ??= new Set()).add(abbr);
    scan.hidden++;
    // Line separators also break the line, so the marked text keeps its shape.
    return `[${abbr}]${kind === 'sep' ? '\n' : ''}`;
  });
  return { text: out, scan };
}

export interface CleanOptions { lf?: boolean; trim?: boolean }
/**
 * Hidden characters removed or made ordinary: odd spaces become spaces, zero-width and direction marks go,
 * and line ends become LF. Joiners inside emoji, and between letters, stay.
 */
export function clean(text: string, o: CleanOptions = {}): { text: string; changed: number } {
  let changed = 0;
  let out = text.replace(CLEAN_RE, (m, emoji, joiner) => {
    if (emoji || joiner) return m;
    if (m === '\r\n') { if (!o.lf) return m; changed++; return '\n'; }
    if (m === '\r') { if (!o.lf) return m; changed++; return '\n'; }
    const h = hiddenOf(m);
    if (!h) return m;
    changed++;
    const kind = h[1];
    if (kind === 'nbsp' || kind === 'space') return ' ';
    if (kind === 'sep' || m === '\v' || m === '\f') return '\n';
    return '';
  });
  if (o.trim) out = out.replace(TRIM_RE, (m) => { changed += m.length; return ''; });
  return { text: out, changed };
}
