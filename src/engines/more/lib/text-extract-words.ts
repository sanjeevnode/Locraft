// Words, sentences, paragraphs and lines for the text-extract batch: repeated words and phrases, word
// frequency, sentence splitting with common abbreviations, estimated syllables and readability scores.
// Pure functions, unit tested. Everything runs in time proportional to the text.

/**
 * A word: letters, marks and digits, with ' or ’ and hyphens inside ("don't", "well-known"). A number with a
 * decimal point or thousands separator (3.50, 1,234) and letters joined by dots (a.m., e.g., U.S.) count once.
 */
export const WORD_RE = /\p{N}+(?:[.,]\p{N}+)+|\p{L}(?:\.\p{L})+|[\p{L}\p{M}\p{N}]+(?:['’‐-][\p{L}\p{M}\p{N}]+)*/gu;
const HAS_LETTER = /\p{L}/u;

/** Common English words left out of frequency tables and phrase lists when asked. */
export const STOP_WORDS = new Set((
  "a about above after again against all also am an and any are aren't as at be because been before being below between both but by " +
  "can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further get got had hadn't has " +
  "hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is " +
  "isn't it it's its itself just let's may me might more most must mustn't my myself no nor not now of off on once one only or other " +
  "ought our ours ourselves out over own same shall shan't she she'd she'll she's should shouldn't so some such than that that's the " +
  "their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up " +
  "upon us very was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why " +
  "why's will with won't would wouldn't yet you you'd you'll you're you've your yours yourself yourselves"
).split(' '));
export const isStopWord = (w: string) => STOP_WORDS.has(w.toLowerCase().replace(/’/g, "'"));

// Characters that join with their neighbours into one visible character: combining marks, zero-width joiners,
// variation selectors, skin tones, flag letters, emoji tags and Hangul vowel and final jamo.
const JOINING = /[\p{M}‍︎️ᅠ-ᇿ\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}\u{e0020}-\u{e007f}]/u;

/**
 * Characters as people see them (an emoji or an accented letter counts once). Text without joining characters
 * is counted by code points, which is the same and much quicker; only the rest goes through Intl.Segmenter.
 */
let segmenter: { segment(s: string): Iterable<unknown> } | null | undefined;
export function charCount(s: string): number {
  if (/^[\x00-\x7f]*$/.test(s)) return s.length;
  if (!JOINING.test(s)) {
    let pairs = 0;
    for (let i = 0; i < s.length; i++) { const k = s.charCodeAt(i); if (k >= 0xd800 && k <= 0xdbff) pairs++; }
    return s.length - pairs;
  }
  if (segmenter === undefined) {
    const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<unknown> } }).Segmenter;
    segmenter = Seg ? new Seg(undefined, { granularity: 'grapheme' }) : null;
  }
  if (!segmenter) return [...s].length;
  let n = 0;
  for (const _ of segmenter.segment(s)) n++;
  return n;
}

/** Shortens text for a table cell or row: one line, at most `max` characters, ending in "…" when cut. */
export function clip(s: string, max = 80): string {
  const one = s.replace(/\s+/g, ' ').trim();
  const chars = [...one];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : one;
}

// ---------- repeated words and frequency ----------

export interface Doubled { line: number; column: number; word: string; context: string }

/**
 * Words written twice in a row ("the the"), across spaces and line breaks but not across punctuation,
 * with 1-based line and column numbers. Numbers alone ("10 10") are not counted.
 */
export function doubledWords(text: string, max = Infinity): { list: Doubled[]; total: number } {
  const list: Doubled[] = [];
  let total = 0;
  let prev: { word: string; end: number } | null = null;
  let line = 1, lineStart = 0, scanned = 0;
  for (const m of text.matchAll(WORD_RE)) {
    const word = m[0];
    const start = m.index!;
    const lower = word.toLowerCase();
    if (prev && HAS_LETTER.test(word) && prev.word === lower && /^\s+$/.test(text.slice(prev.end, start))) {
      total++;
      if (list.length < max) {
        // The pair is reported where its first word starts (the second may be on the next line).
        const first = prev.end - word.length;
        for (; scanned < first; scanned++) if (text.charCodeAt(scanned) === 10) { line++; lineStart = scanned + 1; }
        // A little of the line around the pair, so it can be found.
        let from = Math.max(lineStart, first - 24);
        const lineEnd = text.indexOf('\n', start) === -1 ? text.length : text.indexOf('\n', start);
        let to = Math.min(lineEnd, start + word.length + 24);
        // Cut at spaces rather than in the middle of a word.
        if (from > lineStart) { const sp = text.indexOf(' ', from); if (sp !== -1 && sp < first) from = sp + 1; }
        if (to < lineEnd) { const sp = text.lastIndexOf(' ', to); if (sp > start + word.length) to = sp; }
        const context = `${from > lineStart ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ').trim()}${to < lineEnd ? '…' : ''}`;
        list.push({ line, column: first - lineStart + 1, word: lower, context });
      }
    }
    prev = { word: lower, end: start + word.length };
  }
  return { list, total };
}

export interface WordCount { word: string; count: number }

/**
 * How often each word appears (any case), most used first; ties in A to Z order. `words` counts every word and
 * `distinct` every different word, before common words or numbers are left out of `counts`.
 */
export function wordFrequency(text: string, o: { skipStop?: boolean; skipNumbers?: boolean } = {}): { counts: WordCount[]; words: number; distinct: number } {
  const map = new Map<string, number>();
  let words = 0, skippedDistinct = 0;
  const skippedSeen = new Set<string>();
  for (const m of text.matchAll(WORD_RE)) {
    words++;
    const w = m[0].toLowerCase().replace(/’/g, "'");
    if ((o.skipNumbers && !HAS_LETTER.test(w)) || (o.skipStop && STOP_WORDS.has(w))) {
      if (!skippedSeen.has(w)) { skippedSeen.add(w); skippedDistinct++; }
      continue;
    }
    map.set(w, (map.get(w) ?? 0) + 1);
  }
  const counts = [...map].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
  return { counts, words, distinct: map.size + skippedDistinct };
}

// ---------- repeated phrases ----------

export interface Phrase { phrase: string; words: number; count: number }

/**
 * Phrases of `min` to `max` words that appear at least `times` times. Phrases do not run across the end of a
 * sentence or a blank line. Counting grows phrases one word at a time from ones already repeated, with numeric
 * keys, so long texts stay quick. With `nested`, a phrase is hidden when a longer one holding it appears as often.
 */
export function repeatedPhrases(text: string, o: { min: number; max: number; times: number; skipStop?: boolean; nested?: boolean }): { phrases: Phrase[]; words: number } {
  const min = Math.max(1, Math.min(o.min, o.max)), max = Math.max(o.min, o.max), times = Math.max(2, o.times);
  const ids = new Map<string, number>();
  const vocab: string[] = [];
  const w: number[] = [];
  const seg: number[] = [];
  let segment = 0, last = 0;
  for (const m of text.matchAll(WORD_RE)) {
    // A full stop, question mark, semicolon, colon or blank line between two words ends a phrase.
    if (w.length && /[.!?;:…]|\n\s*\n/.test(text.slice(last, m.index!))) segment++;
    last = m.index! + m[0].length;
    const word = m[0].toLowerCase().replace(/’/g, "'");
    let id = ids.get(word);
    if (id === undefined) { id = vocab.length; ids.set(word, id); vocab.push(word); }
    w.push(id); seg.push(segment);
  }
  const n = w.length;
  const stop = vocab.map((x) => STOP_WORDS.has(x));
  // Gram ids for length 1 are the word ids.
  let gram: Int32Array = Int32Array.from(w);
  let counts: number[] = new Array(vocab.length).fill(0);
  for (const id of w) counts[id]++;
  type Level = { gram: Int32Array; counts: number[]; first: number[]; covered: Uint8Array };
  const levels: Level[] = [];
  const firstOf = (g: Int32Array, c: number[]) => { const f = new Array(c.length).fill(-1); for (let i = 0; i < g.length; i++) if (g[i] >= 0 && f[g[i]] === -1) f[g[i]] = i; return f; };
  levels[1] = { gram, counts, first: firstOf(gram, counts), covered: new Uint8Array(counts.length) };
  for (let k = 2; k <= max && k <= n; k++) {
    const next = new Int32Array(n - k + 1).fill(-1);
    const keyToId = new Map<number, number>();
    const c: number[] = [];
    for (let i = 0; i + k <= n; i++) {
      const p = gram[i];
      if (p < 0 || counts[p] < times || seg[i] !== seg[i + k - 1]) continue;
      const tailWord = w[i + k - 1];
      // Every word of a repeated phrase is itself repeated.
      if (levels[1].counts[tailWord] < times) continue;
      const key = p * 4194304 + tailWord; // 2^22 words; gram ids stay far below 2^31
      let id = keyToId.get(key);
      if (id === undefined) { id = c.length; keyToId.set(key, id); c.push(0); }
      c[id]++;
      next[i] = id;
    }
    const level: Level = { gram: next, counts: c, first: firstOf(next, c), covered: new Uint8Array(c.length) };
    // A shorter phrase seen exactly as often as a longer one around it adds nothing new.
    if (o.nested !== false) {
      const prev = levels[k - 1];
      for (let i = 0; i < next.length; i++) {
        const id = next[i];
        if (id < 0 || c[id] < times) continue;
        if (prev.counts[gram[i]] === c[id]) prev.covered[gram[i]] = 1;
        const suffix = prev.gram[i + 1];
        if (suffix >= 0 && prev.counts[suffix] === c[id]) prev.covered[suffix] = 1;
      }
    }
    levels[k] = level;
    gram = next; counts = c;
  }
  const phrases: Phrase[] = [];
  for (let k = Math.max(2, min); k <= max && k < levels.length; k++) {
    const { counts: c, first, covered } = levels[k];
    for (let id = 0; id < c.length; id++) {
      if (c[id] < times || covered[id]) continue;
      const at = first[id];
      const parts = w.slice(at, at + k);
      if (o.skipStop && parts.every((x) => stop[x])) continue;
      phrases.push({ phrase: parts.map((x) => vocab[x]).join(' '), words: k, count: c[id] });
    }
  }
  phrases.sort((a, b) => b.count - a.count || b.words - a.words || (a.phrase < b.phrase ? -1 : a.phrase > b.phrase ? 1 : 0));
  return { phrases, words: n };
}

// ---------- sentences ----------

/** Abbreviations that are followed by more of the same sentence, never its end (Mr. Smith, e.g. this, No. 5). */
export const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'mx', 'dr', 'prof', 'st', 'rev', 'fr', 'gen', 'gov', 'sen', 'rep', 'pres', 'capt', 'lt', 'col', 'sgt', 'cpl', 'maj',
  'adm', 'cmdr', 'hon', 'mt', 'messrs', 'mme', 'mlle', 'e.g', 'i.e', 'vs', 'v', 'cf', 'viz', 'approx', 'apt', 'fig', 'figs', 'no', 'nos',
  'vol', 'vols', 'p', 'pp', 'ch', 'chap', 'sec', 'para', 'ed', 'eds', 'al', 'esp', 'dept', 'univ', 'est', 'tel', 'ext', 'op', 'cit',
  'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'ca', 'c',
]);

const TERMINATOR = /[.!?…‽]+[)"'”’»\]]*(?=\s|$)/gu;

/**
 * Splits text into sentences. A sentence ends at . ! ? or … followed by a space, unless the next word starts
 * with a small letter ("he said, “Really?” and left"), or the full stop ends an abbreviation such as Mr., e.g.
 * or an initial (J. K. Rowling). U.S., etc. and Inc. end a sentence only before a capital letter. A blank line
 * always ends one, so headings and list items without full stops count on their own.
 */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    let start = 0;
    for (const m of para.matchAll(TERMINATOR)) {
      const end = m.index! + m[0].length;
      const after = /\S/u.exec(para.slice(end, end + 8));
      const next = after ? after[0] : '';
      if (next && /\p{Ll}/u.test(next)) continue;
      // "1. Buy milk." and "a) Walk": list markers, not sentences.
      if (/^\s*(?:\d{1,3}|[a-z]|[ivxlc]{1,6})[.)]$/i.test(para.slice(start, end))) continue;
      if (/^\.[)"'”’»\]]*$/.test(m[0])) {
        const word = /[\p{L}.]+$/u.exec(para.slice(Math.max(0, m.index! - 24), m.index!))?.[0] ?? '';
        const lower = word.toLowerCase().replace(/^\.+/, '');
        if (ABBREVIATIONS.has(lower)) continue;
        if (/^\p{Lu}$/u.test(word) && word !== 'I' && next && /[\p{Lu}]/u.test(next)) continue; // an initial
      }
      const s = para.slice(start, end).replace(/\s+/g, ' ').trim();
      if (/[\p{L}\p{N}]/u.test(s)) out.push(s);
      start = end;
    }
    const rest = para.slice(start).replace(/\s+/g, ' ').trim();
    if (/[\p{L}\p{N}]/u.test(rest)) out.push(rest);
  }
  return out;
}

/** Words in a sentence or paragraph (letters or digits, with ' and - inside). */
export const wordList = (s: string) => s.match(WORD_RE) ?? [];

/**
 * Estimated syllables in an English word: groups of vowels, minus a silent final e (make), -es and -ed
 * (jumped), with -le (table) and -ted/-ded (wanted) kept. Every word has at least one.
 */
export function syllables(word: string): number {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 1;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|(?<![td])ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 0);
}

export interface Readability { sentences: number; words: number; syllables: number; ease: number; grade: number }

/** Flesch reading ease and Flesch–Kincaid grade level from counts of sentences, words and syllables. */
export function readability(sentences: number, words: number, syl: number): Readability {
  const wps = words / Math.max(1, sentences), spw = syl / Math.max(1, words);
  return { sentences, words, syllables: syl, ease: 206.835 - 1.015 * wps - 84.6 * spw, grade: 0.39 * wps + 11.8 * spw - 15.59 };
}

/** What a reading ease score means, in plain words. */
export function easeMeaning(score: number): string {
  if (score >= 90) return 'Very easy to read. An average 11-year-old would follow it.';
  if (score >= 80) return 'Easy to read. Conversational English.';
  if (score >= 70) return 'Fairly easy to read.';
  if (score >= 60) return 'Plain English. Most 13 to 15-year-olds would follow it.';
  if (score >= 50) return 'Fairly hard to read.';
  if (score >= 30) return 'Hard to read. Best for readers with some college education.';
  return 'Very hard to read. Best for university graduates.';
}

/** A grade level in plain words. */
export function gradeMeaning(grade: number): string {
  const g = Math.round(grade);
  if (g < 1) return 'Below US school grade 1 (under age 6)';
  if (g <= 12) return `US school grade ${g} (age ${g + 5} to ${g + 6})`;
  return 'College level or above';
}

// ---------- paragraphs and lines ----------

/** Paragraphs separated by blank lines, or (with `eachLine`) every non-empty line. */
export function splitParagraphs(text: string, eachLine = false): string[] {
  const t = text.replace(/\r\n?/g, '\n');
  return (eachLine ? t.split('\n') : t.split(/\n[ \t]*\n/)).map((p) => p.trim()).filter(Boolean);
}

export interface LineStats {
  lines: number; nonEmpty: number; blank: number; spacesOnly: number; totalChars: number;
  longest: { line: number; length: number; text: string } | null;
  shortest: { line: number; length: number; text: string } | null;
  endings: { lf: number; crlf: number; cr: number }; finalBreak: boolean;
}

/**
 * Line counts and lengths. A line break at the very end closes the last line rather than starting an empty
 * one, as editors and `wc -l` count. Lines with only spaces are blank when `spacesBlank`. The shortest line is
 * the shortest non-blank one. Lengths are in characters as people see them (emoji count once).
 */
export function lineStats(text: string, spacesBlank = true): LineStats {
  const endings = { lf: 0, crlf: 0, cr: 0 };
  for (const m of text.matchAll(/\r\n|\r|\n/g)) { if (m[0] === '\r\n') endings.crlf++; else if (m[0] === '\n') endings.lf++; else endings.cr++; }
  const lines = text ? text.split(/\r\n|\r|\n/) : [];
  const finalBreak = lines.length > 1 && lines[lines.length - 1] === '';
  if (finalBreak) lines.pop();
  let nonEmpty = 0, blank = 0, spacesOnly = 0, totalChars = 0;
  let longest: LineStats['longest'] = null, shortest: LineStats['shortest'] = null;
  lines.forEach((l, i) => {
    const length = charCount(l);
    totalChars += length;
    const onlySpaces = l !== '' && !/\S/.test(l);
    if (onlySpaces) spacesOnly++;
    if (l === '' || (spacesBlank && onlySpaces)) { blank++; return; }
    nonEmpty++;
    if (!longest || length > longest.length) longest = { line: i + 1, length, text: l };
    if (!shortest || length < shortest.length) shortest = { line: i + 1, length, text: l };
  });
  return { lines: lines.length, nonEmpty, blank, spacesOnly, totalChars, longest, shortest, endings, finalBreak };
}
