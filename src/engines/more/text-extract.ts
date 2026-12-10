// Engines for src/tools/more/text-extract.ts: extractors, finders, typography fixes, a redactor and counters.
// The work lives in ./lib/text-extract*.ts (unit tested); this file turns it into results. Every list is
// capped at LIMIT items, with a note saying how many more were found, so a 5 MB paste stays quick.
import { num, plural, secret, seg, sel, tog } from '../kit';
import type { TextEngine, TextResult } from '../text';
import {
  COUNTRIES, LIMIT, applyMask, findCards, findEmails, findIbans, findIps, findLinks, findNumbers, findPhones, linkKey, matchSpans,
  plainNumber, resolveOverlaps, toE164, wordsPattern, type DecimalMark, type Mask, type RedactKind, type RedactSpan,
} from './lib/text-extract';
import {
  charCount, clip, doubledWords, easeMeaning, gradeMeaning, lineStats, readability, repeatedPhrases, splitParagraphs, splitSentences,
  syllables, wordFrequency, wordList,
} from './lib/text-extract-words';
import { addLineNumbers, fancyToPlain, removeLineNumbers, toCurly, toStraight, type QuoteStyle } from './lib/text-extract-typography';

type Message = NonNullable<TextResult['message']>;
type Pair = [string, string];
const ACCEPT = '.txt,.csv,.md,.html,text/*';
const n = (x: number) => x.toLocaleString('en');
const info = (title: string, text?: string): Message => ({ tone: 'info', title, text });
const warn = (title: string, text?: string): Message => ({ tone: 'warning', title, text });
const danger = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
/** "Showing the first 10,000 of 12,345." for a capped list, or nothing. */
const capNote = (total: number, what: string) => (total > LIMIT ? `Showing the first ${n(LIMIT)} of ${n(total)} ${what}. Narrow the text to see the rest.` : '');
const sentence = (...parts: string[]) => parts.filter(Boolean).join(' ');
const ORDER = sel('order', 'Order', 'found', [['found', 'As found'], ['az', 'A to Z']]);
/** The Text Redactor refuses words or a pattern that match more often than this. */
const MAX_CUSTOM = 500_000;
const byText = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** Keeps the first of each value by its key; returns the kept values and how many were dropped. */
function unique<T>(items: T[], key: (t: T) => string): { kept: T[]; dropped: number } {
  const seen = new Set<string>();
  const kept = items.filter((t) => { const k = key(t); if (seen.has(k)) return false; seen.add(k); return true; });
  return { kept, dropped: items.length - kept.length };
}

// ---------- numbers ----------

/** Adds floating-point numbers with Neumaier's compensation, so 0.1 + 0.2 + … stays exact to 15 figures. */
function fsum(xs: ArrayLike<number>): number {
  let s = 0, c = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], t = s + x;
    c += Math.abs(s) >= Math.abs(x) ? s - t + x : x - t + s;
    s = t;
  }
  return s + c;
}
/** A short headline figure that fits its box: 1,234.57, 1.235M or 1.23e18. */
function short(v: number, mark: DecimalMark): string {
  const a = Math.abs(v);
  const locale = mark === ',' ? 'de' : 'en';
  if (a !== 0 && (a >= 1e15 || a < 1e-4)) { const s = v.toExponential(2).replace('e+', 'e'); return mark === ',' ? s.replace('.', ',') : s; }
  if (a >= 1e6) return new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 4 }).format(v);
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 }).format(v);
}

// ---------- the engines ----------

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'extract-emails': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text, a web page or a CSV file. The email addresses in it are listed as you type.',
    sample: 'Contact Ana Silva <ana.silva@example.com> or the team at hello@example.org.\nBilling: billing@example.com, BILLING@example.com\nPress: press@news.example.co.uk. Not an address: @locraft or name@localhost',
    options: [
      seg('list', 'List as', 'line', [['line', 'One per line'], ['comma', 'Commas'], ['semicolon', 'Semicolons']]),
      sel('order', 'Order', 'found', [['found', 'As found'], ['az', 'A to Z'], ['domain', 'By domain']]),
      tog('unique', 'Remove duplicates', true),
      tog('anyCase', 'Ignore upper and lower case', true, (o) => !!o.unique),
      tog('lower', 'Write in lower case', false),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const found = findEmails(s).map((e) => (o.lower ? e.value.toLowerCase() : e.value));
      if (!found.length) return { message: info('No email addresses found', 'Addresses look like name@example.com, with a dot in the part after the @.') };
      const { kept, dropped } = o.unique ? unique(found, (v) => (o.anyCase ? v.toLowerCase() : v)) : { kept: found, dropped: 0 };
      const domainOf = (v: string) => v.slice(v.lastIndexOf('@') + 1).toLowerCase();
      if (o.order === 'az') kept.sort(byText.compare);
      if (o.order === 'domain') kept.sort((a, b) => byText.compare(domainOf(a), domainOf(b)) || byText.compare(a, b));
      const sep = o.list === 'comma' ? ', ' : o.list === 'semicolon' ? '; ' : '\n';
      const stats: Pair[] = [['Emails', n(kept.length)], ['Domains', n(new Set(kept.map(domainOf)).size)]];
      if (o.unique) stats.push(['Duplicates removed', n(dropped)]);
      return {
        stats,
        output: kept.slice(0, LIMIT).join(sep), outputName: 'emails.txt',
        message: info('Checked by format only', sentence('It cannot tell whether an address exists or receives mail.', capNote(kept.length, 'addresses'))),
      };
    },
  }),

  'extract-urls': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text, Markdown or HTML. Links that start with http://, https:// or www. are listed as you type.',
    sample: 'Read the guide at https://example.com/docs/start?ref=home, or the mirror (https://mirror.example.org/docs).\nNews: www.example.net/news. Old link: http://example.com/docs/start?ref=home.\nShop: [sale](https://shop.example.io/sale) and example.dev/blog',
    options: [
      seg('keep', 'Keep', 'links', [['links', 'Full links'], ['domains', 'Domains only']]),
      ORDER,
      tog('bare', 'Include bare domains such as example.com', false),
      tog('unique', 'Remove duplicates', true),
      tog('www', 'Drop www. from domains', true, (o) => o.keep === 'domains'),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const links = findLinks(s, !!o.bare);
      if (!links.length) {
        return { message: info('No links found', o.bare ? 'Links start with http://, https:// or www., or look like example.com.' : 'Links start with http://, https:// or www. Turn on bare domains to also find names such as example.com.') };
      }
      const domain = (h: string) => (o.www ? h.replace(/^www\d{0,3}\./, '') : h);
      let items = o.keep === 'domains' ? links.map((l) => ({ value: domain(l.host), key: domain(l.host) })) : links.map((l) => ({ value: l.value, key: linkKey(l) }));
      let dropped = 0;
      if (o.unique) ({ kept: items, dropped } = unique(items, (i) => i.key));
      const list = items.map((i) => i.value);
      if (o.order === 'az') list.sort(byText.compare);
      const hosts = new Set(links.map((l) => l.host.replace(/^www\d{0,3}\./, ''))).size;
      const stats: Pair[] = [[o.keep === 'domains' ? 'Domains' : 'Links', n(list.length)]];
      if (o.keep !== 'domains') stats.push(['Domains', n(hosts)]);
      if (o.unique) stats.push(['Duplicates removed', n(dropped)]);
      const cap = capNote(list.length, o.keep === 'domains' ? 'domains' : 'links');
      return {
        stats, output: list.slice(0, LIMIT).join('\n'), outputName: o.keep === 'domains' ? 'domains.txt' : 'links.txt',
        message: cap ? warn('Long list', cap) : o.bare ? info('Bare domains are a best guess', 'Names such as example.com are found by their ending. Unusual endings are missed, and some file names can look like domains.') : undefined,
      };
    },
  }),

  'extract-numbers': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text, a table or CSV. Every number in it is listed and added up as you type.',
    sample: 'Q1 sales were 1,250.50, Q2 rose to 1,480.75 and Q3 fell 3% to 1,436.33.\nRefunds: -120, -45.5. Shipped on 2026-03-14 at 09:30, version 2.4.1.',
    options: [
      seg('mark', 'Decimal mark', '.', [['.', 'Point (1,234.5)'], [',', 'Comma (1.234,5)']]),
      tog('groups', 'Read thousands separators', true),
      sel('pct', 'Percentages', 'keep', [['keep', 'Keep as numbers (12% is 12)'], ['fraction', 'As fractions (12% is 0.12)'], ['skip', 'Leave out']]),
      sel('order', 'Order', 'found', [['found', 'As found'], ['asc', 'Smallest first'], ['desc', 'Largest first']]),
      seg('style', 'Write numbers', 'plain', [['plain', 'Plain (1234.5)'], ['written', 'As written']]),
      seg('list', 'List as', 'line', [['line', 'One per line'], ['inline', 'On one line']]),
      tog('unique', 'Remove duplicates', false),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const mark = (o.mark === ',' ? ',' : '.') as DecimalMark;
      const { numbers, skipped } = findNumbers(s, mark, !!o.groups);
      let items = numbers.filter((x) => !(x.percent && o.pct === 'skip')).map((x) => {
        const value = x.percent && o.pct === 'fraction' ? x.value / 100 : x.value;
        const plain = x.percent && o.pct === 'fraction' ? plainNumber(value, mark) : x.plain;
        return { value, text: o.style === 'written' ? x.text.trim() : plain };
      });
      if (o.unique) items = unique(items, (i) => String(i.value)).kept;
      if (!items.length) return { message: info('No numbers found', skipped ? `Skipped ${plural(skipped, 'date, time, version or IP address', 'dates, times, versions or IP addresses')}.` : undefined) };
      if (o.order === 'asc') items.sort((a, b) => a.value - b.value);
      if (o.order === 'desc') items.sort((a, b) => b.value - a.value);
      const values = Float64Array.from(items, (i) => i.value);
      const sorted = Float64Array.from(values).sort();
      const total = fsum(values);
      const mid = sorted.length >> 1;
      const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
      const min = sorted[0], max = sorted[sorted.length - 1], mean = total / values.length;
      const sep = o.list === 'inline' ? (mark === ',' ? '; ' : ', ') : '\n';
      const notes = sentence(skipped ? `Skipped ${plural(skipped, 'date, time, version or IP address', 'dates, times, versions or IP addresses')}.` : '', capNote(items.length, 'numbers'));
      return {
        stats: [['Count', n(items.length)], ['Sum', short(total, mark)], ['Smallest', short(min, mark)], ['Largest', short(max, mark)], ['Average', short(mean, mark)]],
        rows: [['Exact sum', plainNumber(total, mark)], ['Exact average', plainNumber(mean, mark)], ['Median', plainNumber(median, mark)], ['Range', plainNumber(max - min, mark)]],
        output: items.slice(0, LIMIT).map((i) => i.text).join(sep), outputName: 'numbers.txt',
        message: notes ? info('Some things were left out', notes) : undefined,
      };
    },
  }),

  'extract-phone-numbers': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text, a signature or a contact list. Phone numbers with 7 to 15 digits are listed as you type.',
    sample: 'Office: +1 (415) 555-0123\nLondon desk: 020 7946 0958, or +44 (0)20 7946 0958 from abroad\nMumbai: +91 22 5555 0199\nNot phone numbers: order date 2026-01-15, price 3.14159, server 192.168.10.20',
    options: [
      sel('country', 'Default country', 'none', [['none', 'None'], ...COUNTRIES.map((c): [string, string] => [c.id, `${c.name} (+${c.dial})`])]),
      sel('format', 'Write as', 'found', [['found', 'As found'], ['digits', 'Digits only'], ['e164', 'E.164 (+14155550123)']]),
      tog('unique', 'Remove duplicates', true),
      tog('strict', 'Skip plain runs of digits, such as IDs', false),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const country = o.country === 'none' ? undefined : String(o.country);
      let phones = findPhones(s);
      if (o.strict) phones = phones.filter((p) => p.international || /[\s\-.()/]/.test(p.value));
      if (!phones.length) return { message: info('No phone numbers found', 'A phone number has 7 to 15 digits, and may use +, brackets, spaces, dashes or dots.') };
      const items = phones.map((p) => {
        const e164 = toE164(p, country);
        const shown = o.format === 'e164' ? (e164 ?? p.digits) : o.format === 'digits' ? (e164 ? e164.slice(1) : p.digits) : p.value;
        return { shown, key: e164 ?? p.digits, e164 };
      });
      const { kept, dropped } = o.unique ? unique(items, (i) => i.key) : { kept: items, dropped: 0 };
      const noCountry = kept.filter((i) => !i.e164).length;
      const stats: Pair[] = [['Numbers', n(kept.length)], ['With country code', n(kept.length - noCountry)]];
      if (o.unique) stats.push(['Duplicates removed', n(dropped)]);
      const place = COUNTRIES.find((c) => c.id === country)?.name;
      const message = o.format === 'e164' && noCountry
        ? place
          ? warn(`${plural(noCountry, 'number')} could not be written in E.164`, sentence(`${noCountry === 1 ? 'It is' : 'They are'} too short or too long for a full number in ${place}, so ${noCountry === 1 ? 'it is' : 'they are'} shown as digits. A number without its area code cannot be completed.`, capNote(kept.length, 'numbers')))
          : warn(`${plural(noCountry, 'number has', 'numbers have')} no country code`, sentence('Choose a default country to write them in E.164. Until then they are shown as digits.', capNote(kept.length, 'numbers')))
        : info('Matched by pattern only', sentence('It cannot tell whether a number exists or who it belongs to.', capNote(kept.length, 'numbers')));
      return { stats, output: kept.slice(0, LIMIT).map((i) => i.shown).join('\n'), outputName: 'phone-numbers.txt', message };
    },
  }),

  'duplicate-word-finder': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste your writing. Doubled words such as "the the" are listed with their line, and the most used words are counted.',
    sample: 'The report is is almost ready. We checked the figures twice,\nand the the totals now match the bank statement.\nThe team will send the report on Friday.',
    options: [
      tog('stop', 'Leave common words out of the table', true),
      tog('numbers', 'Leave numbers out of the table', true),
      num('top', 'Words in the table', 5, 1000, 50),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const doubled = doubledWords(s, 100);
      const freq = wordFrequency(s, { skipStop: !!o.stop, skipNumbers: !!o.numbers });
      if (!freq.words) return { message: info('No words found') };
      const top = freq.counts.slice(0, Number(o.top));
      const table = ['Rank\tWord\tCount\tShare', ...top.map((w, i) => `${i + 1}\t${clip(w.word, 48)}\t${w.count}\t${((w.count / freq.words) * 100).toFixed(1)}%`)].join('\n');
      const message = doubled.total
        ? warn(`${plural(doubled.total, 'repeated word')}`, sentence('Some repeats are correct English, such as "had had" or "that that".', doubled.total > doubled.list.length ? `The first ${doubled.list.length} are listed.` : ''))
        : { tone: 'success' as const, title: 'No repeated words', text: 'No word is written twice in a row.' };
      return {
        message,
        stats: [['Words', n(freq.words)], ['Different words', n(freq.distinct)], ['Repeats', n(doubled.total)]],
        rows: doubled.list.map((d): Pair => [`Line ${n(d.line)}, column ${n(d.column)}`, d.context]),
        output: top.length ? table : undefined, outputName: 'word-frequency.tsv',
      };
    },
  }),

  'repeated-phrase-finder': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste your writing. Phrases that appear more than once are listed, most repeated first.',
    sample: 'At the end of the day, the plan works. At the end of the day, people want results.\nWe will review the plan at the end of the month, and the plan will change if people want it to.',
    options: [
      num('min', 'Shortest phrase', 2, 6, 2, 'words'),
      num('max', 'Longest phrase', 2, 6, 5, 'words'),
      num('times', 'Seen at least', 2, 1000, 2, 'times'),
      tog('stop', 'Skip phrases made only of common words', true),
      tog('nested', 'Hide phrases inside longer ones', true),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const min = Number(o.min), max = Number(o.max);
      const { phrases, words } = repeatedPhrases(s, { min, max, times: Number(o.times), skipStop: !!o.stop, nested: !!o.nested });
      const swapped = min > max ? `Shortest is longer than longest, so phrases of ${max} to ${min} words are shown.` : '';
      if (!phrases.length) return { message: info('No repeated phrases', sentence(`No phrase of ${Math.min(min, max)} to ${Math.max(min, max)} words appears ${Number(o.times)} times or more.`, swapped)) };
      return {
        stats: [['Repeated phrases', n(phrases.length)], ['Most repeated', plural(phrases[0].count, 'time')], ['Words', n(words)]],
        output: ['Phrase\tWords\tTimes', ...phrases.slice(0, LIMIT).map((p) => `${p.phrase}\t${p.words}\t${p.count}`)].join('\n'), outputName: 'repeated-phrases.tsv',
        message: swapped || phrases.length > LIMIT ? info('Note', sentence(swapped, capNote(phrases.length, 'phrases'))) : undefined,
      };
    },
  }),

  'line-numbers': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text or code to number its lines, or numbered lines to clean up.',
    sample: 'Preheat the oven to 200°C.\nRub the butter into the flour.\n\nStir in the milk a little at a time.\nBake for 25 minutes.',
    options: [
      seg('mode', 'Action', 'add', [['add', 'Add numbers'], ['remove', 'Remove numbers']]),
      num('start', 'Start at', 0, 1e9, 1, '', (o) => o.mode === 'add'),
      num('step', 'Count up by', 1, 1000, 1, '', (o) => o.mode === 'add'),
      sel('sep', 'After the number', 'dot', [['dot', 'Full stop (1. )'], ['paren', 'Bracket (1) )'], ['colon', 'Colon (1: )'], ['bar', 'Bar (1 | )'], ['tab', 'Tab'], ['space', 'Space']], (o) => o.mode === 'add'),
      seg('pad', 'Line up numbers', 'none', [['none', 'No'], ['spaces', 'With spaces'], ['zeros', 'With zeros']], (o) => o.mode === 'add'),
      tog('skipBlank', 'Skip blank lines', false, (o) => o.mode === 'add'),
    ],
    run: (s, o) => {
      if (!s) return {};
      if (o.mode === 'remove') {
        const r = removeLineNumbers(s);
        if (!r.removed) return { message: info('No line numbers found', 'Lines should start with a number, such as "1. ", "12) ", "3: " or "7" and a space or tab.') };
        return { stats: [['Lines', n(r.lines)], ['Numbers removed', n(r.removed)]], output: r.text, outputName: 'without-line-numbers.txt' };
      }
      const separator = { dot: '. ', paren: ') ', colon: ': ', bar: ' | ', tab: '\t', space: ' ' }[String(o.sep)] ?? '. ';
      const r = addLineNumbers(s, { start: Number(o.start), step: Number(o.step), pad: o.pad as 'none' | 'zeros' | 'spaces', separator, skipBlank: !!o.skipBlank });
      return { stats: [['Lines numbered', n(r.numbered)]], output: r.text, outputName: 'numbered.txt' };
    },
  }),

  'smart-quote-converter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text with curly quotes to straighten, or plain quotes to curl.',
    sample: '“Smart” quotes look neat in print – but they’re a pain in code… Let’s fix ‘em. Done — for now.',
    options: [
      seg('dir', 'Convert', 'straight', [['straight', 'To straight (ASCII)'], ['curly', 'To curly (typographic)']]),
      sel('style', 'Quote marks', 'en', [['en', 'English “ ” ‘ ’'], ['de', 'German „ “ ‚ ‘'], ['fr', 'French « » ‹ ›']], (o) => o.dir === 'curly'),
      tog('quotes', 'Quotes and apostrophes', true, (o) => o.dir !== 'curly'),
      tog('dashes', 'Dashes', true),
      sel('em', 'An em dash (—) becomes', '--', [['--', 'Two hyphens (--)'], ['-', 'One hyphen (-)'], [' - ', 'A spaced hyphen ( - )']], (o) => o.dir !== 'curly' && !!o.dashes),
      tog('ellipses', 'Ellipses', true),
      tog('spaces', 'Special and invisible spaces', true, (o) => o.dir !== 'curly'),
      tog('primes', 'Primes after numbers (5′ 10″)', false, (o) => o.dir === 'curly'),
      tog('code', 'Leave Markdown code alone', true, (o) => o.dir === 'curly'),
    ],
    run: (s, o) => {
      if (!s) return {};
      const curly = o.dir === 'curly';
      const r = curly
        ? toCurly(s, { style: o.style as QuoteStyle, dashes: !!o.dashes, ellipses: !!o.ellipses, primes: !!o.primes, skipCode: !!o.code })
        : toStraight(s, { quotes: !!o.quotes, dashes: !!o.dashes, ellipses: !!o.ellipses, spaces: !!o.spaces, em: String(o.em) });
      const c = r.counts;
      const stats = ([['Quotes', c.quotes], ['Apostrophes', c.apostrophes], ['Dashes', c.dashes], ['Ellipses', c.ellipses], ['Spaces', c.spaces]] as [string, number][])
        .filter(([, v]) => v > 0).map(([k, v]): Pair => [k, n(v)]);
      return {
        output: r.text, outputName: curly ? 'curly-quotes.txt' : 'straight-quotes.txt',
        stats: stats.length ? stats : undefined,
        message: stats.length ? undefined : info('Nothing to change', curly ? 'There are no straight quotes, double hyphens or three dots to convert.' : 'There are no curly quotes, long dashes, ellipses or special spaces.'),
      };
    },
  }),

  'fancy-text-to-plain-text': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste styled text such as 𝐛𝐨𝐥𝐝, 𝓈𝒸𝓇𝒾𝓅𝓉, ⓑⓤⓑⓑⓛⓔ or ꜱᴍᴀʟʟ ᴄᴀᴘꜱ. Plain letters appear as you type.',
    sample: '𝐁𝐢𝐠 𝐬𝐮𝐦𝐦𝐞𝐫 𝐬𝐚𝐥𝐞 🅽🅾🆆 𝐨𝐧\n𝓕𝓻𝓮𝓮 𝓼𝓱𝓲𝓹𝓹𝓲𝓷𝓰 on orders over ⓕⓘⓕⓣⓨ\nꜱᴍᴀʟʟ ᴄᴀᴘꜱ, 𝕕𝕠𝕦𝕓𝕝𝕖 𝕤𝕥𝕣𝕦𝕔𝕜 and 𝚖𝚘𝚗𝚘𝚜𝚙𝚊𝚌𝚎\nWas s̶o̶l̶d̶ o̶u̶t̶, now u̲n̲d̲e̲r̲l̲i̲n̲e̲d̲',
    options: [
      tog('allMarks', 'Also remove accents (cleans glitch text)', false),
      tog('everything', 'Also simplify ligatures and symbols (ﬁ, ½, ™)', false),
    ],
    run: (s, o) => {
      if (!s) return {};
      const r = fancyToPlain(s, { allMarks: !!o.allMarks, everything: !!o.everything });
      if (!r.converted && !r.marks) return { output: r.text, outputName: 'plain-text.txt', message: info('Nothing to change', 'No styled letters or decoration marks were found.') };
      return {
        output: r.text, outputName: 'plain-text.txt',
        stats: [['Letters changed', n(r.converted)], ['Marks removed', n(r.marks)]],
        rows: r.styles.length ? [['Styles found', r.styles.join(', ')]] : undefined,
      };
    },
  }),

  'text-redactor': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text to share. Emails, phone numbers, card numbers, IBANs, IP addresses and links are hidden as you type.',
    sample: "Hi, I'm Jane Doe (jane.doe@example.com, +1 415-555-0123).\nPlease refund card 4111 1111 1111 1111 to IBAN GB82 WEST 1234 5698 7654 32.\nI logged in from 203.0.113.42 using https://example.com/reset?token=8f2b1c.",
    options: [
      sel('mask', 'Replace with', 'redacted', [['redacted', '[REDACTED]'], ['blocks', '█ blocks of the same length'], ['label', 'A label such as [EMAIL]']]),
      tog('email', 'Email addresses', true),
      tog('phone', 'Phone numbers', true),
      tog('card', 'Card numbers', true),
      tog('iban', 'IBANs', true),
      tog('ip', 'IP addresses', true),
      tog('url', 'Links', true),
      secret('secretWords', 'Words to hide', 'Comma-separated, such as Jane Doe, Acme'),
      secret('secretPattern', 'Pattern to hide (regular expression)', 'Such as INV-\\d+'),
      tog('matchCase', 'Match case for words and pattern', false),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const spans: RedactSpan[] = [];
      const add = (kind: RedactKind, found: { start: number; end: number }[]) => { for (const f of found) spans.push({ start: f.start, end: f.end, kind }); };
      // Order matters when two finds start at the same place: the longer one wins, then the earlier kind.
      if (o.email) add('email', findEmails(s));
      if (o.url) add('url', findLinks(s));
      if (o.iban) add('iban', findIbans(s));
      if (o.card) add('card', findCards(s));
      if (o.ip) add('ip', findIps(s));
      if (o.phone) add('phone', findPhones(s));
      const words = String(o.secretWords ?? '').split(/[,\n]/);
      const wordsRe = wordsPattern(words, !!o.matchCase);
      // A word or pattern that matches nearly every character would make the text many times longer and
      // freeze the page. Hiding only some matches would leak the rest, so stop and say so instead.
      const tooMany = danger('The words or pattern match too much', `They match more than ${n(MAX_CUSTOM)} times. Use longer words or a narrower pattern.`);
      let custom = 0;
      if (wordsRe) { const found = matchSpans(s, wordsRe, MAX_CUSTOM + 1); custom += found.length; if (custom > MAX_CUSTOM) return tooMany; add('custom', found); }
      const pattern = String(o.secretPattern ?? '');
      if (pattern) {
        const flags = o.matchCase ? 'g' : 'gi';
        let re: RegExp;
        // Try Unicode mode first (\p{L} works), then plain mode, where escapes such as \- are allowed too.
        try { re = new RegExp(pattern, `${flags}u`); } catch (e) {
          try { re = new RegExp(pattern, flags); } catch { return danger('The pattern is not a valid regular expression', String((e as Error).message).replace(/^Invalid regular expression: /, '')); }
        }
        const found = matchSpans(s, re, MAX_CUSTOM + 1 - custom);
        custom += found.length;
        if (custom > MAX_CUSTOM) return tooMany;
        add('custom', found);
      }
      const kept = resolveOverlaps(spans);
      const out = applyMask(s, kept, o.mask as Mask);
      const by = new Map<RedactKind, number>();
      for (const x of kept) by.set(x.kind, (by.get(x.kind) ?? 0) + 1);
      const NAMES: [RedactKind, string, string][] = [
        ['email', 'email address', 'email addresses'], ['phone', 'phone number', 'phone numbers'], ['card', 'card number', 'card numbers'],
        ['iban', 'IBAN', 'IBANs'], ['ip', 'IP address', 'IP addresses'], ['url', 'link', 'links'], ['custom', 'word or pattern match', 'word or pattern matches'],
      ];
      const kinds = NAMES.filter(([k]) => by.get(k)).map(([k, one, many]) => plural(by.get(k)!, one, many));
      return {
        output: out, outputName: 'redacted.txt',
        stats: [['Hidden', n(kept.length)]],
        rows: kinds.length ? [['By kind', kinds.join(', ')]] : undefined,
        message: warn('Check before sharing', 'Names cannot be found reliably: add them under Words to hide. Unusual formats can be missed. Words and patterns you type here are not saved.'),
      };
    },
  }),

  'line-counter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste text, code or a CSV file to count its lines.',
    sample: 'name,city,joined\nAna Silva,Lisbon,2024\n\nBen Okafor,Lagos,2025\n   \nChen Wei,Shanghai,2023\n',
    options: [tog('spaces', 'Count lines with only spaces as blank', true)],
    run: (s, o) => {
      if (!s) return {};
      const r = lineStats(s, !!o.spaces);
      const breaks = r.endings.lf + r.endings.crlf + r.endings.cr;
      const kinds = ([['Windows (CRLF)', r.endings.crlf], ['Unix (LF)', r.endings.lf], ['Classic Mac (CR)', r.endings.cr]] as [string, number][]).filter(([, v]) => v);
      const endings = !breaks ? 'None (a single line)' : kinds.length === 1 ? kinds[0][0] : `Mixed: ${kinds.map(([k, v]) => `${n(v)} ${k}`).join(', ')}`;
      const rows: Pair[] = [];
      if (r.longest) rows.push(['Longest line', `Line ${n(r.longest.line)}, ${plural(r.longest.length, 'character')}`], ['Longest line text', clip(r.longest.text, 300)]);
      if (r.shortest) rows.push(['Shortest line', `Line ${n(r.shortest.line)}, ${plural(r.shortest.length, 'character')}`], ['Shortest line text', clip(r.shortest.text, 300)]);
      rows.push(['Line breaks', endings], ['Ends with a line break', r.finalBreak ? 'Yes' : 'No']);
      if (r.spacesOnly) rows.push(['Lines with only spaces', n(r.spacesOnly)]);
      const avg = r.lines ? r.totalChars / r.lines : 0;
      return {
        stats: [['Lines', n(r.lines)], ['Non-empty', n(r.nonEmpty)], ['Blank', n(r.blank)], ['Average length', avg >= 100 ? n(Math.round(avg)) : avg.toFixed(1)]],
        rows,
      };
    },
  }),

  'sentence-counter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste your writing. Sentences, words and a reading ease score appear as you type.',
    sample: 'Mr. Okafor opened the shop at 9 a.m. on Monday. It sold fresh bread, cheese and coffee. By noon, the queue reached the corner of Main St. and Oak Ave. Was it worth the wait? Most people said yes.',
    options: [],
    run: (s) => {
      if (!s.trim()) return {};
      const sentences = splitSentences(s);
      if (!sentences.length) return { message: info('No sentences found') };
      let words = 0, syl = 0;
      let longest = { words: -1, text: '' }, shortest = { words: Infinity, text: '' };
      for (const t of sentences) {
        const w = wordList(t);
        words += w.length;
        for (const x of w) syl += syllables(x);
        if (w.length > longest.words) longest = { words: w.length, text: t };
        if (w.length < shortest.words) shortest = { words: w.length, text: t };
      }
      if (!words) return { message: info('No words found') };
      const r = readability(sentences.length, words, syl);
      return {
        message: info('Scores are estimates', 'Syllables are worked out from spelling, and both scores are made for English text.'),
        stats: [['Sentences', n(sentences.length)], ['Words', n(words)], ['Words per sentence', (words / sentences.length).toFixed(1)], ['Reading ease', r.ease.toFixed(1)]],
        rows: [
          ['Reading ease', `${r.ease.toFixed(1)}: ${easeMeaning(r.ease)}`],
          ['Grade level', `${r.grade.toFixed(1)}: ${gradeMeaning(r.grade)}`],
          ['Longest sentence', `${plural(longest.words, 'word')}: ${clip(longest.text, 300)}`],
          ['Shortest sentence', `${plural(shortest.words, 'word')}: ${clip(shortest.text, 300)}`],
          ['Syllables per word', (syl / words).toFixed(2)],
        ],
        output: sentences.slice(0, LIMIT).join('\n'), outputName: 'sentences.txt',
      };
    },
  }),

  'paragraph-counter': () => ({
    input: 'text', accept: ACCEPT,
    placeholder: 'Paste your writing. Leave a blank line between paragraphs.',
    sample: 'Locraft runs every tool in your browser. Nothing you paste is uploaded.\n\nThis counter splits text at blank lines. Each paragraph gets a row in the table below, with its words, sentences and characters.\n\nShort one.',
    options: [seg('split', 'A paragraph ends at', 'blank', [['blank', 'A blank line'], ['line', 'Every line break']])],
    run: (s, o) => {
      if (!s.trim()) return {};
      const paras = splitParagraphs(s, o.split === 'line');
      const rows = paras.map((p, i) => ({ i: i + 1, words: wordList(p).length, sentences: splitSentences(p).length, chars: charCount(p), text: p }));
      const words = rows.reduce((t, r) => t + r.words, 0);
      const sentences = rows.reduce((t, r) => t + r.sentences, 0);
      let longest = rows[0], shortest = rows[0];
      for (const r of rows) { if (r.words > longest.words) longest = r; if (r.words < shortest.words) shortest = r; }
      const table = ['#\tWords\tSentences\tCharacters\tStarts with', ...rows.slice(0, LIMIT).map((r) => `${r.i}\t${r.words}\t${r.sentences}\t${r.chars}\t${clip(r.text, 48)}`)].join('\n');
      const cap = capNote(rows.length, 'paragraphs');
      return {
        stats: [['Paragraphs', n(paras.length)], ['Words', n(words)], ['Sentences', n(sentences)], ['Average words', (words / paras.length).toFixed(1)]],
        rows: [
          ['Longest paragraph', `Paragraph ${n(longest.i)}, ${plural(longest.words, 'word')}`],
          ['Shortest paragraph', `Paragraph ${n(shortest.i)}, ${plural(shortest.words, 'word')}`],
        ],
        output: table, outputName: 'paragraphs.tsv',
        message: cap ? info('Long text', cap) : undefined,
      };
    },
  }),
};
