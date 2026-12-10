// Typography for the text-extract batch: curly quotes to straight ones and back, styled Unicode letters
// to plain ones, and line numbers added or removed. Pure functions, unit tested.

// ---------- smart quotes ----------

export interface Counts { quotes: number; apostrophes: number; dashes: number; ellipses: number; spaces: number }
const zero = (): Counts => ({ quotes: 0, apostrophes: 0, dashes: 0, ellipses: 0, spaces: 0 });

const SINGLE = /[‘’‚‛′‹›ʼ]/g;
const DOUBLE = /[“”„‟″«»〝〞]/g;
const SPACES = /[  -   ]/g;
const INVISIBLE = /[​⁠﻿­]/g;

export interface StraightOptions { quotes?: boolean; dashes?: boolean; ellipses?: boolean; spaces?: boolean; em?: string }

/**
 * Typographic marks to plain ASCII: curly and angled quotes to ' and ", dashes to hyphens (an em dash to `em`,
 * "--" by default), … to "...", and no-break or thin spaces to plain spaces. Zero-width spaces, word joiners,
 * byte-order marks and soft hyphens are removed with the spaces. Zero-width joiners stay: emoji need them.
 */
export function toStraight(text: string, o: StraightOptions = {}): { text: string; counts: Counts } {
  const c = zero();
  let t = text;
  if (o.quotes !== false) {
    // « Bonjour » keeps no-break spaces inside its marks; they go with the marks.
    t = t.replace(/([«‹])[  ]/g, '$1').replace(/[  ]([»›])/g, '$1');
    t = t.replace(SINGLE, (q) => { if (q === '’' || q === 'ʼ') c.apostrophes++; else c.quotes++; return "'"; });
    t = t.replace(DOUBLE, () => { c.quotes++; return '"'; });
  }
  if (o.dashes !== false) {
    t = t.replace(/[—―]/g, () => { c.dashes++; return o.em ?? '--'; });
    t = t.replace(/[‐‑‒–−⁃]/g, () => { c.dashes++; return '-'; });
  }
  if (o.ellipses !== false) t = t.replace(/…/g, () => { c.ellipses++; return '...'; });
  if (o.spaces !== false) {
    t = t.replace(SPACES, () => { c.spaces++; return ' '; });
    t = t.replace(INVISIBLE, () => { c.spaces++; return ''; });
  }
  return { text: t, counts: c };
}

export type QuoteStyle = 'en' | 'de' | 'fr';
const MARKS: Record<QuoteStyle, [open2: string, close2: string, open1: string, close1: string]> = {
  en: ['“', '”', '‘', '’'],
  de: ['„', '“', '‚', '‘'],
  fr: ['« ', ' »', '‹ ', ' ›'],
};
/** Words that start with an apostrophe for a missing letter: 'tis, 'em, 'cause, rock 'n' roll. */
const ELISIONS = /^(?:tis|twas|twere|em|cause|cos|til|till|n|round|bout|nuff|sup|ere)(?![\p{L}])/iu;
/** After these a quote opens: the start, a space, an opening bracket, a dash or slash, or an opening quote. */
const OPENER = /[\s([{<—–\-/“‘„‚«‹]/u;
/** Before these a quote may close: the end, a space or closing punctuation. */
const CLOSER = /^$|[\s.,;:!?)\]}…—–-]/u;
const LETTER = /\p{L}/u;
const LETTER_DIGIT = /[\p{L}\p{N}]/u;

export interface CurlyOptions { style?: QuoteStyle; dashes?: boolean; ellipses?: boolean; primes?: boolean; skipCode?: boolean }

function curlySegment(s: string, o: CurlyOptions, c: Counts, before: string): string {
  const [o2, c2, o1, c1] = MARKS[o.style ?? 'en'];
  let out = '';
  let prev = before; // the character before, in the original text
  let lastOpened = false; // whether the quote just before opened (so '"' after it opens too)
  let openDouble = false, openSingle = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch !== '"' && ch !== "'") { out += ch; prev = ch; continue; }
    const next = s[i + 1] ?? '';
    const afterSpace: boolean = prev === '' || OPENER.test(prev) || ((prev === '"' || prev === "'") && lastOpened);
    let opened = false;
    if (o.primes && /\d/.test(prev)) { out += ch === '"' ? '″' : '′'; c.quotes++; }
    else if (ch === '"') {
      // A quote after a space still closes an open one when nothing follows it: « Bonjour ».
      opened = afterSpace && !(openDouble && CLOSER.test(next));
      out += opened ? o2 : c2;
      openDouble = opened;
      c.quotes++;
    } else if (LETTER_DIGIT.test(prev) && LETTER.test(next)) { out += '’'; c.apostrophes++; } // don't, rock'n'roll
    else if (!afterSpace || (openSingle > 0 && CLOSER.test(next))) {
      // Closes an open single quote, or ends a word: the students' books, goin'.
      if (openSingle > 0) { out += c1; openSingle--; c.quotes++; } else { out += '’'; c.apostrophes++; }
    } else if (/\d/.test(next) || ELISIONS.test(s.slice(i + 1, i + 8))) { out += '’'; c.apostrophes++; } // the '90s, 'tis
    else { out += o1; openSingle++; opened = true; c.quotes++; }
    lastOpened = opened;
    prev = ch;
  }
  // French marks carry their own no-break spaces: drop a plain space next to them.
  if (o.style === 'fr') out = out.replace(/([«‹] ) +/g, '$1').replace(/ +( [»›])/g, '$1');
  if (o.dashes !== false) {
    // word--word and word -- word, but not command-line flags (--help) or a line of dashes (---).
    out = out.replace(/(?<=[^\s-])-{2,3}(?!-)|(?<=[ \t])-{2,3}(?=[ \t])/g, () => { c.dashes++; return '—'; });
    out = out.replace(/(?<=[^\s-]) - (?=[^\s-])/g, () => { c.dashes++; return ' – '; });
  }
  if (o.ellipses !== false) out = out.replace(/(?<!\.)\.\.\.(?!\.)/g, () => { c.ellipses++; return '…'; });
  return out;
}

/**
 * Straight quotes to typographic ones, opening or closing by what comes before: after a space or an opening
 * bracket a quote opens, otherwise it closes. An apostrophe inside a word, or before a number or a word such as
 * 'tis, is ’. With `dashes`, -- becomes — and a spaced hyphen becomes a spaced en dash; with `ellipses`, ...
 * becomes …. With `skipCode`, Markdown code (`inline` and fenced blocks) is left as it is.
 */
export function toCurly(text: string, o: CurlyOptions = {}): { text: string; counts: Counts } {
  const c = zero();
  if (!o.skipCode) return { text: curlySegment(text, o, c, ''), counts: c };
  const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;
  let out = '';
  let at = 0;
  for (const m of text.matchAll(CODE)) {
    out += curlySegment(text.slice(at, m.index!), o, c, text[at - 1] ?? '') + m[0];
    at = m.index! + m[0].length;
  }
  out += curlySegment(text.slice(at), o, c, text[at - 1] ?? '');
  return { text: out, counts: c };
}

// ---------- fancy text ----------

// Letters that NFKC leaves alone: small capitals, negative circled and squared letters, regional indicators,
// and dingbat digits.
const LOOKUP: Record<string, string> = {};
const SMALL_CAPS = 'ᴀa ʙb ᴄc ᴅd ᴇe ꜰf ɢg ʜh ɪi ᴊj ᴋk ʟl ᴍm ɴn ᴏo ᴘp ꞯq ʀr ꜱs ᴛt ᴜu ᴠv ᴡw ʏy ᴢz';
for (const pair of SMALL_CAPS.split(' ')) { const [k, v] = [...pair]; LOOKUP[k] = v; }
for (let i = 0; i < 26; i++) {
  const L = String.fromCharCode(65 + i);
  LOOKUP[String.fromCodePoint(0x1f150 + i)] = L; // 🅐 negative circled
  LOOKUP[String.fromCodePoint(0x1f170 + i)] = L; // 🅰 negative squared
  LOOKUP[String.fromCodePoint(0x1f1e6 + i)] = L; // 🇦 regional indicator
}
for (let i = 0; i < 10; i++) {
  const d = String(i + 1);
  LOOKUP[String.fromCodePoint(0x2776 + i)] = d; // ❶ dingbat negative circled
  LOOKUP[String.fromCodePoint(0x2780 + i)] = d; // ➀ circled sans-serif
  LOOKUP[String.fromCodePoint(0x278a + i)] = d; // ➊ negative circled sans-serif
  LOOKUP[String.fromCodePoint(0x24f5 + i)] = d; // ⓵ double circled
  LOOKUP[String.fromCodePoint(0x24eb + i)] = String(i + 11); // ⓫ negative circled 11 to 20
}
LOOKUP['⓿'] = '0';

// Every character that may be a styled letter, digit or space.
const STYLED = /[ª²³¹ºɢɪɴʀʏʙʜʟʰ-ʸˠ-ˤᴀ-ᶿ - ⁰-₟℀-⅏①-⓿❶-➓ꜰꜱꞯ０-９Ａ-Ｚａ-ｚ\u{1d400}-\u{1d7ff}\u{1f100}-\u{1f1ff}]/gu;
/** Decorations that fancy-text generators add on top of letters: strike-through, underline, slash, overline, keycap, enclosing circle. */
const DECORATION = /[̴̵̶̷̸⃒̲̳͇͓̅̿͟⃝-⃠⃣]/gu;
const PLAIN_RESULT = /^[\p{L}\p{N}\p{P}\p{S} ]+$/u;
const LETTERLIKE_KEEP = /^[\p{L}]$/u;

const STYLE_NAMES = ['Bold', 'Italic', 'Bold italic', 'Script', 'Bold script', 'Fraktur', 'Double-struck', 'Bold fraktur', 'Sans-serif', 'Sans-serif bold', 'Sans-serif italic', 'Sans-serif bold italic', 'Monospace'];
/** The name of the style a character belongs to, for "Styles found". */
export function styleOf(ch: string): string {
  const cp = ch.codePointAt(0)!;
  if (cp >= 0x1d400 && cp < 0x1d6a4) return STYLE_NAMES[Math.floor((cp - 0x1d400) / 52)];
  if (cp >= 0x1d6a8 && cp < 0x1d7cc) return 'Greek math letters';
  if (cp >= 0x1d7ce && cp <= 0x1d7ff) return ['Bold', 'Double-struck', 'Sans-serif', 'Sans-serif bold', 'Monospace'][Math.floor((cp - 0x1d7ce) / 10)];
  if (cp >= 0x2100 && cp <= 0x214f) return 'Letterlike symbols';
  if ((cp >= 0x24b6 && cp <= 0x24ea) || (cp >= 0x2460 && cp <= 0x2473) || (cp >= 0x2780 && cp <= 0x2789) || (cp >= 0x24f5 && cp <= 0x24fe)) return 'Circled';
  if ((cp >= 0x24eb && cp <= 0x24ff) || (cp >= 0x2776 && cp <= 0x277f) || (cp >= 0x278a && cp <= 0x2793) || (cp >= 0x1f150 && cp <= 0x1f169)) return 'Negative circled';
  if (cp >= 0x1f130 && cp <= 0x1f149) return 'Squared';
  if (cp >= 0x1f170 && cp <= 0x1f189) return 'Negative squared';
  if (cp >= 0x1f1e6 && cp <= 0x1f1ff) return 'Regional indicator letters';
  if ((cp >= 0x2474 && cp <= 0x249b) || (cp >= 0x249c && cp <= 0x24b5) || (cp >= 0x1f110 && cp <= 0x1f12f)) return 'Parenthesized';
  if (cp >= 0xff10 && cp <= 0xff5a) return 'Fullwidth';
  if (cp >= 0x2000 && cp <= 0x200a) return 'Special spaces';
  if ((cp >= 0x2080 && cp <= 0x209f) || (cp >= 0x1d62 && cp <= 0x1d6a)) return 'Subscript';
  if (LOOKUP[ch] && cp < 0xa7b0) return 'Small caps';
  return 'Superscript';
}

/** One styled character to plain text, or null to keep it as it is. */
function plainOf(ch: string): string | null {
  const direct = LOOKUP[ch];
  if (direct) return direct;
  const cp = ch.codePointAt(0)!;
  const n = ch.normalize('NFKC');
  if (n === ch || !PLAIN_RESULT.test(n)) return null;
  // ™, ℃, № and the like are symbols in their own right, not styled letters.
  if (cp >= 0x2100 && cp <= 0x214f && !LETTERLIKE_KEEP.test(n)) return null;
  return [...n].map((x) => LOOKUP[x] ?? x).join('');
}

export interface FancyResult { text: string; converted: number; marks: number; styles: string[] }

/** Combining accents and decorations (U+0300 to U+036F, U+1AB0 to U+1AFF, U+1DC0 to U+1DFF, U+20D0 to U+20FF, U+FE20 to U+FE2F). */
const ACCENT_MARKS = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g;

/**
 * Styled Unicode letters back to plain ones: mathematical bold, italic, script, fraktur, double-struck,
 * sans-serif and monospace, circled and squared letters, fullwidth letters, small capitals, superscripts and
 * subscripts. NFKC does most of it, character by character, so ordinary accents, ligatures and symbols such as
 * ™ stay as they are; a small table covers what NFKC leaves alone. Strike-through, underline and similar marks
 * are removed. With `allMarks`, every accent goes too (cleans "glitch" text). With `everything`, the whole text
 * is NFKC-normalised (ﬁ to fi, ½ to 1⁄2, ™ to TM).
 */
export function fancyToPlain(text: string, o: { allMarks?: boolean; everything?: boolean } = {}): FancyResult {
  let converted = 0, marks = 0;
  const styles: string[] = [];
  const seen = new Set<string>();
  let t = text.replace(/️?⃣/g, () => { marks++; return ''; });
  t = t.replace(STYLED, (ch) => {
    const p = plainOf(ch);
    if (p === null) return ch;
    converted++;
    const s = styleOf(ch);
    if (!seen.has(s)) { seen.add(s); styles.push(s); }
    return p;
  });
  // Emoji-style variation selectors after a converted letter (🅰️), and zero-width spaces some generators add.
  t = t.replace(/(?<=[A-Za-z0-9])️/g, () => { marks++; return ''; }).replace(/​/g, () => { marks++; return ''; });
  t = t.replace(DECORATION, () => { marks++; return ''; });
  // Accents and stacked "glitch" marks only: the vowel signs of Hindi, Thai, Arabic and other scripts are
  // marks too, and removing them would break the words.
  if (o.allMarks) t = t.normalize('NFD').replace(ACCENT_MARKS, () => { marks++; return ''; }).normalize('NFC');
  if (o.everything) {
    const before = t;
    t = t.normalize('NFKC');
    if (t !== before) for (const ch of before) if (ch > '\x7f' && ch.normalize('NFKC') !== ch) converted++;
  }
  return { text: t, converted, marks, styles };
}

// ---------- line numbers ----------

export interface NumberOptions { start: number; step: number; pad: 'none' | 'zeros' | 'spaces'; separator: string; skipBlank: boolean }

/**
 * Numbers every line. Blank lines can be skipped (left unnumbered, and they do not use up a number).
 * A line break at the very end of the text is kept, without a number for the empty line after it.
 */
export function addLineNumbers(text: string, o: NumberOptions): { text: string; numbered: number } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const final = lines.length > 1 && lines[lines.length - 1] === '';
  if (final) lines.pop();
  const count = o.skipBlank ? lines.filter((l) => l.trim() !== '').length : lines.length;
  const lastNumber = o.start + Math.max(0, count - 1) * o.step;
  const width = Math.max(String(o.start).length, String(lastNumber).length);
  let n = o.start, numbered = 0;
  const out = lines.map((l) => {
    if (o.skipBlank && l.trim() === '') return l;
    const label = o.pad === 'zeros' ? String(n).padStart(width, '0') : o.pad === 'spaces' ? String(n).padStart(width, ' ') : String(n);
    n += o.step; numbered++;
    return l === '' ? `${label}${o.separator.trimEnd()}` : `${label}${o.separator}${l}`;
  });
  return { text: out.join('\n') + (final ? '\n' : ''), numbered };
}

/**
 * Removes line numbers such as "1. ", "12) ", "003: ", "4 | " or "  7\t" from the start of lines. The most
 * common form among the lines decides what counts as a number, so a line that only starts with a year in prose
 * is left alone when the others use "1." The spaces after the number are trimmed as much as on the tightest line,
 * so the indentation of code listings survives.
 */
export function removeLineNumbers(text: string): { text: string; removed: number; lines: number } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const RE = /^[ \t]*\d{1,9}(?:([ \t]*)([.:)\]|>-]))?([ \t]*)/;
  // Each numbered line: its form ("." for "1. ", "space" for "1 foo"), where the number part ends, and the
  // spaces after it.
  type Hit = { form: string; len: number; ws: number };
  const hits: (Hit | null)[] = lines.map((l) => {
    if (!l.trim()) return null;
    const m = RE.exec(l);
    if (!m) return null;
    const [all, , punct, ws] = m;
    const rest = l.slice(all.length);
    if (!punct && !ws && rest) return null; // "12abc"
    if (punct && '.:-'.includes(punct) && !ws && /^\d/.test(rest)) return null; // "1.5 kg", "10:30", "2024-25"
    return { form: punct ?? (ws.includes('\t') ? 'tab' : 'space'), len: all.length - ws.length, ws: rest ? ws.length : 0 };
  });
  const nonBlank = lines.filter((l) => l.trim()).length;
  const tally = new Map<string, number>();
  for (const h of hits) if (h) tally.set(h.form, (tally.get(h.form) ?? 0) + 1);
  const form = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!form) return { text: lines.join('\n'), removed: 0, lines: nonBlank };
  const chosen = hits.map((h) => (h && h.form === form ? h : null));
  // Trim the spaces after the number only as far as on the tightest line, to keep code indentation.
  let minWs = Infinity;
  for (const h of chosen) if (h && h.ws > 0) minWs = Math.min(minWs, h.ws);
  if (!Number.isFinite(minWs)) minWs = 0;
  let removed = 0;
  const out = lines.map((l, i) => {
    const h = chosen[i];
    if (!h) return l;
    removed++;
    const rest = l.slice(h.len);
    return rest.slice(Math.min(minWs, /^[ \t]*/.exec(rest)![0].length));
  });
  return { text: out.join('\n'), removed, lines: nonBlank };
}
