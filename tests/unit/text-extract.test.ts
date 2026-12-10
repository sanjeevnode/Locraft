// Batch text-extract: the finders, word and sentence tools and typography against hand-checked values,
// standard test vectors (Luhn, IBAN, IPv6), round trips, edge cases, and every engine end to end.
import { describe, expect, it } from 'vitest';
import { defaultOptions, withoutSecrets, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/text-extract';
import {
  LIMIT, applyMask, findCards, findEmails, findIbans, findIps, findLinks, findNumbers, findPhones, hostOf, ibanValid, ipv6Valid, isDomain,
  linkKey, luhn, matchSpans, resolveOverlaps, toE164, trimUrlEnd, wordsPattern, type RedactSpan,
} from '@/engines/more/lib/text-extract';
import {
  charCount, clip, doubledWords, easeMeaning, gradeMeaning, lineStats, readability, repeatedPhrases, splitParagraphs, splitSentences,
  syllables, wordFrequency,
} from '@/engines/more/lib/text-extract-words';
import { addLineNumbers, fancyToPlain, removeLineNumbers, styleOf, toCurly, toStraight } from '@/engines/more/lib/text-extract-typography';

async function run(slug: string, input = '', opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const values = <T extends { value: string }>(xs: T[]) => xs.map((x) => x.value);
/** A styled alphabet from a run of 26 code points. */
const alphabet = (start: number) => Array.from({ length: 26 }, (_, i) => String.fromCodePoint(start + i)).join('');
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', abc = ABC.toLowerCase();

describe('email addresses', () => {
  it('finds addresses by format and leaves out the punctuation around them', () => {
    const text = 'Mail Jane.Doe@Example.com, bob+news@mail.co.uk. <ops@x.io> "q@test.org" and mailto:hi@site.dev?subject=Hi';
    expect(values(findEmails(text))).toEqual(['Jane.Doe@Example.com', 'bob+news@mail.co.uk', 'ops@x.io', 'q@test.org', 'hi@site.dev']);
  });
  it('rejects what only looks a little like an address', () => {
    expect(values(findEmails('@handle a@b x@y.c name@localhost user@123.45 trailing.@x.com no@-bad.com'))).toEqual([]);
    expect(values(findEmails('see...amy@x.io'))).toEqual(['amy@x.io']);
    expect(values(findEmails('.lead@x.io'))).toEqual(['lead@x.io']);
  });
  it('handles international addresses and Punycode domains', () => {
    expect(values(findEmails('ü@bücher.de and info@xn--bcher-kva.example and 用户@例子.广告'))).toEqual(['ü@bücher.de', 'info@xn--bcher-kva.example', '用户@例子.广告']);
  });
  it('allows at most 64 characters before the @', () => {
    expect(findEmails(`${'a'.repeat(64)}@x.com`)).toHaveLength(1);
    expect(findEmails(`${'a'.repeat(65)}@x.com`)).toHaveLength(0);
  });
  it('checks domains', () => {
    expect(isDomain('example.co.uk')).toBe(true);
    expect(isDomain('example')).toBe(false);
    expect(isDomain('-a.com')).toBe(false);
    expect(isDomain('a.c0m')).toBe(false);
    expect(isDomain(`${'a'.repeat(64)}.com`)).toBe(false);
  });
  it('de-duplicates in any case, sorts, and lists with commas', async () => {
    const text = 'b@x.com, A@y.com, a@y.com, c@a.org';
    let r = await run('extract-emails', text);
    expect(r.output).toBe('b@x.com\nA@y.com\nc@a.org');
    expect(stat(r, 'Duplicates removed')).toBe('1');
    expect(r.message?.title).toBe('Checked by format only');
    r = await run('extract-emails', text, { anyCase: false, list: 'comma', order: 'az' });
    expect(r.output).toBe('A@y.com, a@y.com, b@x.com, c@a.org');
    r = await run('extract-emails', text, { order: 'domain', list: 'semicolon', lower: true });
    expect(r.output).toBe('c@a.org; b@x.com; a@y.com');
    expect(stat(r, 'Domains')).toBe('3');
  });
  it('says when there is nothing, and ignores an empty box', async () => {
    expect(await run('extract-emails', '')).toEqual({});
    expect((await run('extract-emails', 'no addresses 🙂 here')).message?.title).toBe('No email addresses found');
  });
});

describe('links', () => {
  it('trims trailing punctuation and unmatched brackets, keeps balanced ones', () => {
    expect(trimUrlEnd('https://x.com/a.')).toBe('https://x.com/a');
    expect(trimUrlEnd('https://en.wikipedia.org/wiki/Foo_(bar))')).toBe('https://en.wikipedia.org/wiki/Foo_(bar)');
    expect(trimUrlEnd('https://x.com/a)')).toBe('https://x.com/a');
    expect(trimUrlEnd('https://x.com/?q=a&quot;>')).toBe('https://x.com/?q=a');
    expect(trimUrlEnd("https://x.com/it's'")).toBe("https://x.com/it's");
  });
  it('finds http, https and www links in prose, Markdown and HTML', () => {
    const text = 'Go to https://example.com/a_(b)). Or (https://x.org/p?q=1&amp;r=2), www.test.co.uk/page. [md](https://md.dev/x) <a href="http://h.io/y">y</a> “https://q.net/”';
    expect(values(findLinks(text))).toEqual(['https://example.com/a_(b)', 'https://x.org/p?q=1&r=2', 'www.test.co.uk/page', 'https://md.dev/x', 'http://h.io/y', 'https://q.net/']);
  });
  it('finds bare domains only when asked, and not file names or email domains', () => {
    const text = 'Visit example.org/docs or shop.example.io. Files: readme.md, app.py, photo.zip. Mail: jane@mail.com. 3.14 e.g. x.y';
    expect(values(findLinks(text))).toEqual([]);
    expect(values(findLinks(text, true))).toEqual(['example.org/docs', 'shop.example.io']);
  });
  it('reads hosts without user, port or path, and keeps IPv6 hosts', () => {
    expect(hostOf('https://user:pw@Example.COM:8080/x?y#z')).toBe('example.com');
    expect(hostOf('http://[::1]:3000/')).toBe('[::1]');
    expect(findLinks('http://localhost:3000/app and http://[2001:db8::1]/x').map((l) => l.host)).toEqual(['localhost', '[2001:db8::1]']);
  });
  it('treats scheme and host case as the same link', () => {
    expect(linkKey({ value: 'HTTPS://Example.com/', host: 'example.com' })).toBe(linkKey({ value: 'https://example.com', host: 'example.com' }));
    expect(linkKey({ value: 'https://example.com/A', host: '' })).not.toBe(linkKey({ value: 'https://example.com/a', host: '' }));
  });
  it('lists links or domains, without duplicates', async () => {
    const text = 'https://www.Example.com/a https://example.com/a HTTPS://WWW.EXAMPLE.COM/a www.other.net/b';
    let r = await run('extract-urls', text);
    expect(r.output).toBe('https://www.Example.com/a\nhttps://example.com/a\nwww.other.net/b');
    expect(stat(r, 'Duplicates removed')).toBe('1');
    r = await run('extract-urls', text, { keep: 'domains' });
    expect(r.output).toBe('example.com\nother.net');
    r = await run('extract-urls', text, { keep: 'domains', www: false, order: 'az' });
    expect(r.output).toBe('example.com\nwww.example.com\nwww.other.net');
    expect((await run('extract-urls', 'nothing here')).message?.title).toBe('No links found');
  });
});

describe('numbers', () => {
  const nums = (text: string, mark: '.' | ',' = '.', groups = true) => findNumbers(text, mark, groups).numbers.map((n) => n.value);
  it('reads integers, decimals, negatives, thousands, exponents and percentages', () => {
    expect(nums('1,234.56 and -7, +3, −2.5, .5, 6.02e23, 1E-3, 45%, 1,00,000, 1\'234\'567, (−8)')).toEqual([1234.56, -7, 3, -2.5, 0.5, 6.02e23, 0.001, 45, 100000, 1234567, -8]);
    expect(findNumbers('45 % and 12%', '.').numbers.map((n) => n.percent)).toEqual([true, true]);
  });
  it('reads the comma as the decimal mark when asked', () => {
    expect(nums('1.234,56 € und -7,5 % und 0,25', ',')).toEqual([1234.56, -7.5, 0.25]);
    expect(findNumbers('1.234,50', ',').numbers[0].plain).toBe('1234,50');
  });
  it('does not take hyphens, codes and versions for numbers', () => {
    expect(nums('COVID-19, A4, mp3, x86, 1990-2000, v1.2.3, 10.0.0.1, 0x1F, 3rd, 5kg')).toEqual([19, 1990, 2000, 3, 5]);
  });
  it('skips dates and times, and counts what it skipped', () => {
    const r = findNumbers('Due 2026-03-14 at 09:30, or 14/03/2026, 1.5.2024 and 9:15 pm; ratio 16:9; 2.4.1', '.');
    expect(r.numbers.map((n) => n.value)).toEqual([16, 9]);
    expect(r.skipped).toBe(6);
  });
  it('splits comma lists and reads CSV rows without thousands separators', () => {
    expect(nums('1,2,3')).toEqual([1, 2, 3]);
    expect(nums('100,200,300')).toEqual([100200300]);
    expect(nums('100,200,300', '.', false)).toEqual([100, 200, 300]);
    expect(nums('1,234,56')).toEqual([1, 234, 56]);
  });
  it('keeps every written digit in the plain form', () => {
    expect(findNumbers('12,345,678,901,234,567,890.10', '.').numbers[0].plain).toBe('12345678901234567890.10');
    expect(findNumbers('-0', '.').numbers[0].value).toBe(0);
  });
  it('adds up exactly and handles percentages three ways', async () => {
    let r = await run('extract-numbers', '0.1 0.2 0.3 50%');
    expect(stat(r, 'Count')).toBe('4');
    expect(row(r, 'Exact sum')).toBe('50.6');
    expect(row(r, 'Exact average')).toBe('12.65');
    expect(row(r, 'Median')).toBe('0.25');
    r = await run('extract-numbers', '0.1 0.2 0.3 50%', { pct: 'fraction' });
    expect(row(r, 'Exact sum')).toBe('1.1');
    expect(r.output).toBe('0.1\n0.2\n0.3\n0.5');
    r = await run('extract-numbers', '0.1 0.2 0.3 50%', { pct: 'skip', order: 'desc', list: 'inline' });
    expect(r.output).toBe('0.3, 0.2, 0.1');
    expect(stat(r, 'Sum')).toBe('0.6');
  });
  it('writes numbers as written or plain, in the chosen decimal style', async () => {
    let r = await run('extract-numbers', 'Paid 1,250.50 and 3,000', { style: 'written', unique: true });
    expect(r.output).toBe('1,250.50\n3,000');
    expect(stat(r, 'Sum')).toBe('4,250.5');
    r = await run('extract-numbers', 'Bezahlt 1.250,50 und 3.000', { mark: ',', list: 'inline' });
    expect(r.output).toBe('1250,50; 3000');
    expect(stat(r, 'Sum')).toBe('4.250,5');
    expect(row(r, 'Exact sum')).toBe('4250,5');
  });
  it('shortens big headline figures and notes skipped dates', async () => {
    const r = await run('extract-numbers', '1234567890 and 98765432100000000000 on 2026-01-01');
    expect(stat(r, 'Smallest')).toBe('1.235B');
    expect(stat(r, 'Largest')).toBe('9.88e19');
    expect(r.message?.text).toBe('Skipped 1 date, time, version or IP address.');
  });
});

describe('phone numbers', () => {
  const phones = (t: string) => findPhones(t).map((p) => p.value);
  it('finds common formats', () => {
    const text = 'Call +1 (415) 555-0123, 020 7946 0958, +44 (0)20 7946 0958, 0049 30 123456, (02) 9876 5432, 415.555.0199 or +91-22-5555-0199.';
    expect(phones(text)).toEqual(['+1 (415) 555-0123', '020 7946 0958', '+44 (0)20 7946 0958', '0049 30 123456', '(02) 9876 5432', '415.555.0199', '+91-22-5555-0199']);
  });
  it('leaves out dates, IP addresses, decimals, thousands, year ranges, short and long runs', () => {
    expect(phones('2024-01-15, 15/01/2024, 192.168.10.20, 3.14159265, 1.234.567, 1990-2020, 555-12, 1234567890123456, 1234567kg')).toEqual([]);
  });
  it('splits two numbers written side by side', () => {
    expect(phones('555-1234 555-9876')).toEqual(['555-1234', '555-9876']);
  });
  it('writes E.164 with the country code, dropping national prefixes', () => {
    const e = (t: string, c?: string) => toE164(findPhones(t)[0], c);
    expect(e('+1 (415) 555-0123')).toBe('+14155550123');
    expect(e('+44 (0)20 7946 0958')).toBe('+442079460958');
    expect(e('0049 30 123456')).toBe('+4930123456');
    expect(e('020 7946 0958')).toBeNull();
    expect(e('020 7946 0958', 'GB')).toBe('+442079460958');
    expect(e('1-800-555-0199', 'US')).toBe('+18005550199');
    expect(e('(415) 555-0123', 'US')).toBe('+14155550123');
    expect(e('06 1234 5678', 'IT')).toBe('+390612345678');
    expect(e('8 495 123-45-67', 'RU')).toBe('+74951234567');
  });
  it('de-duplicates by number, warns about missing country codes, and can skip bare digits', async () => {
    const text = '020 7946 0958 and +44 20 7946 0958 and order 12345678';
    let r = await run('extract-phone-numbers', text, { format: 'e164' });
    expect(r.output).toBe('02079460958\n+442079460958\n12345678');
    expect(r.message?.title).toBe('2 numbers have no country code');
    r = await run('extract-phone-numbers', text, { format: 'e164', country: 'GB', strict: true });
    expect(r.output).toBe('+442079460958');
    expect(stat(r, 'Duplicates removed')).toBe('1');
    expect(r.message?.title).toBe('Matched by pattern only');
    r = await run('extract-phone-numbers', text, { format: 'digits' });
    expect(r.output).toBe('02079460958\n442079460958\n12345678');
  });
});

describe('cards, IBANs and IP addresses', () => {
  it('runs the Luhn check on standard test numbers', () => {
    for (const ok of ['79927398713', '4111111111111111', '4012888888881881', '5555555555554444', '378282246310005', '6011111111111117']) expect(luhn(ok), ok).toBe(true);
    for (const no of ['79927398710', '4111111111111112', '', '12a4']) expect(luhn(no), no).toBe(false);
  });
  it('finds card numbers with or without separators', () => {
    expect(values(findCards('4111 1111 1111 1111, 4111-1111-1111-1111, 378282246310005, 4111111111111112, 12345'))).toEqual(['4111 1111 1111 1111', '4111-1111-1111-1111', '378282246310005']);
  });
  it('checks IBANs against the registry examples', () => {
    for (const ok of ['GB82 WEST 1234 5698 7654 32', 'DE89 3704 0044 0532 0130 00', 'FR14 2004 1010 0505 0001 3M02 606', 'NL91ABNA0417164300', 'BE68 5390 0754 7034', 'CH93 0076 2011 6238 5295 7', 'NO93 8601 1117 947']) expect(ibanValid(ok), ok).toBe(true);
    for (const no of ['GB82 WEST 1234 5698 7654 33', 'GB82 WEST 1234 5698 7654', 'XX82 WEST 1234 5698 7654 32', '']) expect(ibanValid(no), no).toBe(false);
  });
  it('finds IBANs in running text, stopping at the right length', () => {
    expect(values(findIbans('Pay DE89 3704 0044 0532 0130 00 AND DONE, or GB82WEST12345698765432. Not GB82WEST12345698765433.'))).toEqual(['DE89 3704 0044 0532 0130 00', 'GB82WEST12345698765432']);
  });
  it('validates IPv6 forms', () => {
    for (const ok of ['2001:0db8:85a3:0000:0000:8a2e:0370:7334', '2001:db8:85a3::8a2e:370:7334', '::1', 'fe80::', '1:2:3:4:5:6:7:8', '::ffff:192.0.2.128']) expect(ipv6Valid(ok), ok).toBe(true);
    for (const no of ['::', '1:2:3:4:5:6:7:8:9', '1::2::3', '12345::1', '10:30:45', '00:1a:2b:3c:4d:5e', '::ffff:256.0.2.128']) expect(ipv6Valid(no), no).toBe(false);
  });
  it('finds IPv4 and IPv6 addresses but not times, MAC addresses or code', () => {
    expect(values(findIps('Hosts 10.0.0.1, 256.1.1.1, 1.2.3.4.5, ::1, 2001:db8::8a2e:370:7334 at 10:30:45 on 00:1a:2b:3c:4d:5e; std::string; fe80::1.'))).toEqual(['10.0.0.1', '::1', '2001:db8::8a2e:370:7334', 'fe80::1']);
  });
});

describe('redaction', () => {
  it('masks spans three ways', () => {
    const text = 'Mail a@b.co now\nok';
    const spans: RedactSpan[] = [{ start: 5, end: 11, kind: 'email' }];
    expect(applyMask(text, spans, 'redacted')).toBe('Mail [REDACTED] now\nok');
    expect(applyMask(text, spans, 'label')).toBe('Mail [EMAIL] now\nok');
    expect(applyMask(text, spans, 'blocks')).toBe('Mail ██████ now\nok');
    expect(applyMask('👍🏽 x', [{ start: 0, end: 4, kind: 'custom' }], 'blocks')).toBe('██ x');
  });
  it('keeps the first and longest of overlapping finds', () => {
    expect(resolveOverlaps([{ start: 5, end: 8 }, { start: 0, end: 4 }, { start: 0, end: 6 }, { start: 6, end: 9 }])).toEqual([{ start: 0, end: 6 }, { start: 6, end: 9 }]);
  });
  it('hides whole words, longest first, in any case', () => {
    const re = wordsPattern(['Ann', 'Ann Lee', ' ', 'C++'], false)!;
    expect(values(matchSpans('ann lee met Annie and ANN; C++ coders', re))).toEqual(['ann lee', 'ANN', 'C++']);
    expect(wordsPattern(['', ' '], false)).toBeNull();
    expect(values(matchSpans('ann Ann', wordsPattern(['Ann'], true)!))).toEqual(['Ann']);
  });
  it('skips empty matches of a pattern', () => {
    expect(values(matchSpans('abc', /x*/g))).toEqual([]);
  });
  it('hides every kind, with labels, words and a pattern', async () => {
    const text = 'Jane Doe <jane@example.com>, +1 415-555-0123, card 4111 1111 1111 1111, IBAN GB82 WEST 1234 5698 7654 32, from 203.0.113.42 via https://x.io/r?t=1. Ref INV-2041.';
    const r = await run('text-redactor', text, { mask: 'label', secretWords: 'Jane Doe', secretPattern: 'INV-\\d+' });
    expect(r.output).toBe('[HIDDEN] <[EMAIL]>, [PHONE], card [CARD], IBAN [IBAN], from [IP] via [URL]. Ref [HIDDEN].');
    expect(stat(r, 'Hidden')).toBe('8');
    expect(row(r, 'By kind')).toBe('1 email address, 1 phone number, 1 card number, 1 IBAN, 1 IP address, 1 link, 2 word or pattern matches');
    const off = await run('text-redactor', text, { email: false, phone: false, card: false, iban: false, ip: false, url: false });
    expect(off.output).toBe(text);
    expect(stat(off, 'Hidden')).toBe('0');
  });
  it('explains a broken pattern and never keeps the words or pattern', async () => {
    const r = await run('text-redactor', 'abc', { secretPattern: '(unclosed' });
    expect(r.message?.tone).toBe('danger');
    expect(r.message?.title).toBe('The pattern is not a valid regular expression');
    const engine = TEXT_ENGINES['text-redactor']();
    const kept = withoutSecrets(engine.options, { ...defaultOptions(engine), secretWords: 'Jane', secretPattern: 'x' });
    expect(kept).not.toHaveProperty('secretWords');
    expect(kept).not.toHaveProperty('secretPattern');
  });
});

describe('repeated words and frequency', () => {
  it('finds doubled words with line and column, across line breaks but not punctuation', () => {
    const r = doubledWords('This is the the test.\nIt was\nwas fine. Fine fine? 10 10 été été');
    expect(r.list.map((d) => [d.word, d.line, d.column])).toEqual([['the', 1, 9], ['was', 2, 4], ['fine', 3, 11], ['été', 3, 28]]);
    expect(r.list[0].context).toBe('This is the the test.');
    expect(doubledWords('a a a a', 2)).toMatchObject({ total: 3, list: [{ column: 1 }, { column: 3 }] });
  });
  it('counts words, skipping common words and numbers when asked', () => {
    const r = wordFrequency("The cat and the hat. The cat's 3 cats, 3 times. Don’t don't", { skipStop: true, skipNumbers: true });
    expect(r.counts).toEqual([{ word: 'cat', count: 1 }, { word: "cat's", count: 1 }, { word: 'cats', count: 1 }, { word: 'hat', count: 1 }, { word: 'times', count: 1 }]);
    expect(r.words).toBe(13);
    expect(r.distinct).toBe(9);
    expect(wordFrequency('b a b c a b').counts.map((c) => `${c.word}${c.count}`)).toEqual(['b3', 'a2', 'c1']);
  });
  it('counts a.m., e.g., U.S., 3.50 and 1,234 as one word each', () => {
    expect(wordFrequency('At 9 a.m. the U.S. office paid $3.50, e.g. 1,234 coins. well-known don’t').words).toBe(13);
  });
  it('lists doubled words and a frequency table', async () => {
    const r = await run('duplicate-word-finder', 'The report is is ready.\nand the the totals match. Report report.');
    expect(r.message?.title).toBe('3 repeated words');
    expect(r.rows?.[0]).toEqual(['Line 1, column 12', 'The report is is ready.']);
    expect(r.output?.split('\n').slice(0, 3)).toEqual(['Rank\tWord\tCount\tShare', '1\treport\t3\t25.0%', '2\tmatch\t1\t8.3%']);
    const clean = await run('duplicate-word-finder', 'No doubles here.', { stop: false, top: 5 });
    expect(clean.message?.title).toBe('No repeated words');
    expect(clean.output?.split('\n')).toHaveLength(4);
  });
});

describe('repeated phrases', () => {
  const text = 'In the middle of the night. In the middle of the day. In the middle of nowhere!';
  it('counts phrases inside sentences and hides shorter ones that add nothing', () => {
    const r = repeatedPhrases(text, { min: 2, max: 6, times: 2, skipStop: true, nested: true });
    expect(r.phrases).toEqual([{ phrase: 'in the middle of', words: 4, count: 3 }, { phrase: 'in the middle of the', words: 5, count: 2 }]);
    expect(r.words).toBe(17);
  });
  it('lists every phrase without nesting, and keeps stop-word phrases when asked', () => {
    const r = repeatedPhrases(text, { min: 2, max: 3, times: 3, skipStop: false, nested: false });
    expect(r.phrases.map((p) => p.phrase)).toEqual(['in the middle', 'the middle of', 'in the', 'middle of', 'the middle']);
  });
  it('never joins words across a sentence end or a blank line', () => {
    expect(repeatedPhrases('red apple. green pear\n\nred apple. green pear', { min: 2, max: 4, times: 2 }).phrases.map((p) => p.phrase)).toEqual(['green pear', 'red apple']);
  });
  it('counts overlapping repeats and handles too few words', () => {
    expect(repeatedPhrases('la la la la', { min: 2, max: 2, times: 2 }).phrases).toEqual([{ phrase: 'la la', words: 2, count: 3 }]);
    expect(repeatedPhrases('one', { min: 2, max: 6, times: 2 }).phrases).toEqual([]);
  });
  it('shows a table and swaps a reversed range', async () => {
    const r = await run('repeated-phrase-finder', text, { min: 4, max: 3 });
    expect(r.output?.split('\n')[1]).toBe('in the middle of\t4\t3');
    expect(r.message?.text).toContain('phrases of 3 to 4 words');
    expect(stat(r, 'Most repeated')).toBe('3 times');
    expect((await run('repeated-phrase-finder', 'all different words here')).message?.title).toBe('No repeated phrases');
  });
});

describe('sentences and readability', () => {
  it('splits on full stops, questions and exclamations, not abbreviations or initials', () => {
    expect(splitSentences('Mr. Smith met Dr. Jones in Washington, D.C. He paid $3.50 at 5 p.m. on Jan. 5. J. K. Rowling agreed, e.g. twice. Really? Yes!')).toEqual([
      'Mr. Smith met Dr. Jones in Washington, D.C.', 'He paid $3.50 at 5 p.m. on Jan. 5.', 'J. K. Rowling agreed, e.g. twice.', 'Really?', 'Yes!',
    ]);
  });
  it('keeps quoted questions, ellipses and list markers inside their sentence', () => {
    expect(splitSentences('"Really?" she asked. Wait... what now? 1. Buy milk. 2. Walk the dog.\n\nHeading\n\nLast line')).toEqual([
      '"Really?" she asked.', 'Wait... what now?', '1. Buy milk.', '2. Walk the dog.', 'Heading', 'Last line',
    ]);
    expect(splitSentences('“Go!” He ran. So did I. Then stop.')).toEqual(['“Go!”', 'He ran.', 'So did I.', 'Then stop.']);
    expect(splitSentences('  ... !! ')).toEqual([]);
  });
  it('estimates syllables', () => {
    expect(['the', 'cat', 'table', 'wanted', 'jumped', 'played', 'make', 'readability', 'syllable', "don't", '2026'].map(syllables)).toEqual([1, 1, 2, 2, 1, 1, 1, 5, 3, 1, 1]);
  });
  it('applies the Flesch formulas', () => {
    const r = readability(1, 6, 6);
    expect(r.ease).toBeCloseTo(116.145, 6);
    expect(r.grade).toBeCloseTo(-1.45, 6);
    expect(easeMeaning(65)).toMatch(/^Plain English/);
    expect(easeMeaning(-20)).toMatch(/^Very hard/);
    expect(gradeMeaning(8.4)).toBe('US school grade 8 (age 13 to 14)');
    expect(gradeMeaning(-1)).toBe('Below US school grade 1 (under age 6)');
    expect(gradeMeaning(15)).toBe('College level or above');
  });
  it('reports counts, scores and the longest sentence', async () => {
    const r = await run('sentence-counter', 'The cat sat on the mat. It was a very big and happy cat indeed.');
    expect(stat(r, 'Sentences')).toBe('2');
    expect(stat(r, 'Words')).toBe('15');
    expect(stat(r, 'Words per sentence')).toBe('7.5');
    expect(row(r, 'Longest sentence')).toBe('9 words: It was a very big and happy cat indeed.');
    expect(row(r, 'Reading ease')).toMatch(/^\d+\.\d: /);
    expect(r.output).toBe('The cat sat on the mat.\nIt was a very big and happy cat indeed.');
    expect(r.message?.text).toContain('Syllables are worked out from spelling');
  });
});

describe('paragraphs and lines', () => {
  it('splits paragraphs at blank lines or every line', () => {
    expect(splitParagraphs('a\nb\n\n \n\nc\r\n\r\nd')).toEqual(['a\nb', 'c', 'd']);
    expect(splitParagraphs('a\nb\n\nc', true)).toEqual(['a', 'b', 'c']);
  });
  it('builds a per-paragraph table', async () => {
    const r = await run('paragraph-counter', 'One two. Three four five.\n\nSix.\n\n\tSeven\teight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen.');
    expect(stat(r, 'Paragraphs')).toBe('3');
    expect(stat(r, 'Words')).toBe('17');
    expect(row(r, 'Longest paragraph')).toBe('Paragraph 3, 11 words');
    expect(row(r, 'Shortest paragraph')).toBe('Paragraph 2, 1 word');
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('#\tWords\tSentences\tCharacters\tStarts with');
    expect(lines[1]).toBe('1\t5\t2\t25\tOne two. Three four five.');
    expect(lines[3].split('\t')).toHaveLength(5);
  });
  it('counts characters as people see them', () => {
    expect(charCount('abc')).toBe(3);
    expect(charCount('“quote”…')).toBe(8);
    expect(charCount('𝐁𝐨𝐥𝐝')).toBe(4);
    expect(charCount('👍🏽')).toBe(1);
    expect(charCount('é')).toBe(1);
    expect(charCount('👩‍💻🇬🇧')).toBe(2);
    expect(clip('a  b\n c', 80)).toBe('a b c');
    expect(clip('abcdefghij', 5)).toBe('abcd…');
  });
  it('counts lines, blanks, lengths and line endings', () => {
    const r = lineStats('alpha\r\n\r\n  \r\nbeta gamma\r\nz\r\n');
    expect(r).toMatchObject({ lines: 5, nonEmpty: 3, blank: 2, spacesOnly: 1, finalBreak: true, endings: { lf: 0, crlf: 5, cr: 0 } });
    expect(r.longest).toEqual({ line: 4, length: 10, text: 'beta gamma' });
    expect(r.shortest).toEqual({ line: 5, length: 1, text: 'z' });
    expect(lineStats('a\n  \nb', false)).toMatchObject({ lines: 3, blank: 0, nonEmpty: 3 });
    expect(lineStats('')).toMatchObject({ lines: 0, longest: null });
  });
  it('reports lines in the Line Counter', async () => {
    const r = await run('line-counter', 'one\ntwo two\n\nthree 👍🏽 !\r\n');
    expect(r.stats).toEqual([['Lines', '4'], ['Non-empty', '3'], ['Blank', '1'], ['Average length', '4.8']]);
    expect(row(r, 'Longest line')).toBe('Line 4, 9 characters');
    expect(row(r, 'Longest line text')).toBe('three 👍🏽 !');
    expect(row(r, 'Shortest line')).toBe('Line 1, 3 characters');
    expect(row(r, 'Line breaks')).toBe('Mixed: 1 Windows (CRLF), 3 Unix (LF)');
    expect(row(r, 'Ends with a line break')).toBe('Yes');
    expect((await run('line-counter', 'single')).rows?.find(([k]) => k === 'Line breaks')?.[1]).toBe('None (a single line)');
  });
});

describe('line numbers', () => {
  const o = { start: 1, step: 1, pad: 'none' as const, separator: '. ', skipBlank: false };
  it('adds numbers with padding, steps and skipped blank lines', () => {
    expect(addLineNumbers('a\nb\n\nc\n', o)).toEqual({ text: '1. a\n2. b\n3.\n4. c\n', numbered: 4 });
    expect(addLineNumbers('a\nb\n\nc', { ...o, start: 9, pad: 'zeros', skipBlank: true }).text).toBe('09. a\n10. b\n\n11. c');
    expect(addLineNumbers('a\nb', { ...o, start: 8, step: 2, pad: 'spaces', separator: '\t' }).text).toBe(' 8\ta\n10\tb');
    expect(addLineNumbers('x\r\ny', o).text).toBe('1. x\n2. y');
  });
  it('removes numbers in the most common form and keeps code indentation', () => {
    expect(removeLineNumbers('1. alpha\n2. beta\n10. gamma\n2024 was fine')).toEqual({ text: 'alpha\nbeta\ngamma\n2024 was fine', removed: 3, lines: 4 });
    expect(removeLineNumbers('  1  def f():\n  2      return 1\n 10  # done').text).toBe('def f():\n    return 1\n# done');
    expect(removeLineNumbers('1) a\n2) b').text).toBe('a\nb');
    expect(removeLineNumbers('01 | a\n02 | b').text).toBe('a\nb');
    expect(removeLineNumbers('1:a\n2:b').text).toBe('a\nb');
    expect(removeLineNumbers('1.5 kg flour\n10:30 start').removed).toBe(0);
    expect(removeLineNumbers('no numbers\nhere').removed).toBe(0);
  });
  it('round-trips: removing what was added gives the text back', () => {
    const text = 'first line\n  indented\nlast';
    for (const separator of ['. ', ') ', ': ', ' | ', '\t', ' ']) {
      for (const pad of ['none', 'spaces', 'zeros'] as const) {
        expect(removeLineNumbers(addLineNumbers(text, { ...o, separator, pad, start: 98 }).text).text, `${JSON.stringify(separator)} ${pad}`).toBe(text);
      }
    }
  });
  it('works through the engine in both directions', async () => {
    expect((await run('line-numbers', 'a\nb', { sep: 'paren' })).output).toBe('1) a\n2) b');
    const r = await run('line-numbers', '1) a\n2) b', { mode: 'remove' });
    expect(r.output).toBe('a\nb');
    expect(stat(r, 'Numbers removed')).toBe('2');
    expect((await run('line-numbers', 'plain', { mode: 'remove' })).message?.title).toBe('No line numbers found');
  });
});

describe('smart quotes', () => {
  it('turns typographic marks into ASCII and counts them', () => {
    const r = toStraight('“Hi” ‘there’ — it’s… « oui » „ja“ a–b x y​z 5′10″ soft­hyphen 👩‍💻');
    expect(r.text).toBe(`"Hi" 'there' -- it's... "oui" "ja" a-b x yz 5'10" softhyphen 👩‍💻`);
    expect(r.counts).toEqual({ quotes: 9, apostrophes: 2, dashes: 2, ellipses: 1, spaces: 3 });
    expect(toStraight('a — b', { em: ' - ' }).text).toBe('a  -  b');
    expect(toStraight('“a” — b…', { quotes: false, ellipses: false }).text).toBe('“a” -- b…');
  });
  it('curls quotes by context, with apostrophes and elisions', () => {
    const r = toCurly(`"Hello," she said. 'It's the '90s' and rock 'n' roll. The students' books. 'Tis "ok".`);
    expect(r.text).toBe('“Hello,” she said. ‘It’s the ’90s’ and rock ’n’ roll. The students’ books. ’Tis “ok”.');
    expect(r.counts).toMatchObject({ quotes: 6, apostrophes: 6 });
    expect(toCurly(`"'Nested' quotes"`).text).toBe('“‘Nested’ quotes”');
    expect(toCurly(`He said "no" -- then 'left'...`).text).toBe('He said “no” — then ‘left’…');
  });
  it('uses German and French marks, and primes after numbers when asked', () => {
    expect(toCurly(`"Hallo" und 'so'`, { style: 'de' }).text).toBe('„Hallo“ und ‚so‘');
    expect(toCurly(`"Bonjour" et " salut "`, { style: 'fr' }).text).toBe('« Bonjour » et « salut »');
    expect(toCurly(`5'10" tall`, { primes: true }).text).toBe('5′10″ tall');
    expect(toCurly(`5'10" tall`).text).toBe('5’10” tall');
  });
  it('leaves code, flags and Markdown rules alone', () => {
    expect(toCurly('Use `x = "a"` and\n```\nprint("b")\n```\nthen "c"', { skipCode: true }).text).toBe('Use `x = "a"` and\n```\nprint("b")\n```\nthen “c”');
    expect(toCurly('run --help or -v\n---\nwell--known').text).toBe('run --help or -v\n---\nwell—known');
  });
  it('round-trips ASCII quotes through curly and back', () => {
    const text = `"Quoted," he said. 'Single' and it's fine. "Again."`;
    expect(toStraight(toCurly(text).text).text).toBe(text);
  });
  it('converts through the engine, and says when there is nothing to do', async () => {
    const r = await run('smart-quote-converter', '“Hi” — ok…');
    expect(r.output).toBe('"Hi" -- ok...');
    expect(r.stats).toEqual([['Quotes', '2'], ['Dashes', '1'], ['Ellipses', '1']]);
    expect((await run('smart-quote-converter', `"Hi" -- ok...`, { dir: 'curly' })).output).toBe('“Hi” — ok…');
    expect((await run('smart-quote-converter', 'plain text')).message?.title).toBe('Nothing to change');
  });
});

describe('fancy text', () => {
  it('turns whole styled alphabets back into plain letters', () => {
    const styles: [string, number, number][] = [
      ['bold', 0x1d400, 0x1d41a], ['bold script', 0x1d4d0, 0x1d4ea], ['bold fraktur', 0x1d56c, 0x1d586], ['sans-serif', 0x1d5a0, 0x1d5ba],
      ['sans-serif bold italic', 0x1d63c, 0x1d656], ['monospace', 0x1d670, 0x1d68a], ['circled', 0x24b6, 0x24d0], ['fullwidth', 0xff21, 0xff41],
    ];
    for (const [name, upper, lower] of styles) expect(fancyToPlain(alphabet(upper) + alphabet(lower)).text, name).toBe(ABC + abc);
    for (const [name, start] of [['squared', 0x1f130], ['negative circled', 0x1f150], ['negative squared', 0x1f170], ['regional indicator', 0x1f1e6]] as const) {
      expect(fancyToPlain(alphabet(start)).text, name).toBe(ABC);
    }
  });
  it('handles styles with letters borrowed from other blocks', () => {
    expect(fancyToPlain('𝐼𝑡𝑎𝑙𝑖𝑐 ℎ𝑒𝑟𝑒 𝒮𝒸𝓇𝒾𝓅𝓉 ℬℰℱℋℐℒℳℛ ℯℊℴ 𝔉𝔯𝔞𝔨𝔱𝔲𝔯 ℭℌℑℜℨ 𝔻𝕠𝕦𝕓𝕝𝕖 ℂℍℕℙℚℝℤ').text).toBe('Italic here Script BEFHILMR ego Fraktur CHIRZ Double CHNPQRZ');
  });
  it('maps small capitals, superscripts, subscripts, digits and dingbats', () => {
    expect(fancyToPlain('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ').text).toBe(abc);
    expect(fancyToPlain('ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ ¹²³ H₂O ᶦ').text).toBe('abcdefghijklmnoprstuvwxyz 123 H2O i');
    expect(fancyToPlain('𝟎𝟏𝟐 𝟘𝟙𝟚 ①②⑳ ❶➀➊⓵⓫⓿ ⒜⑴').text).toBe('012 012 1220 1111110 (a)(1)');
  });
  it('removes decorations but keeps accents, ligatures and symbols unless asked', () => {
    let r = fancyToPlain('s̶t̶r̶i̶k̶e̶ u̲n̲d̲e̲r̲ s̸l̸a̸s̸h̸ 1️⃣ 🅰️ café ﬁ ½ ™ ℃ №');
    expect(r.text).toBe('strike under slash 1 A café ﬁ ½ ™ ℃ №');
    expect(r.marks).toBe(18);
    r = fancyToPlain('Z̴̡̛a̷̧͝l̶g̸o café', { allMarks: true });
    expect(r.text).toBe('Zalgo cafe');
    expect(fancyToPlain('ﬁ ½ ™', { everything: true }).text).toBe('fi 1⁄2 TM');
  });
  it('names the styles it found and leaves plain text alone', () => {
    expect(fancyToPlain('𝐁𝐨𝐥𝐝 𝓢𝓬𝓻𝓲𝓹𝓽 ⓒⓘⓡⓒⓛⓔ ꜱᴍᴀʟʟ').styles).toEqual(['Bold', 'Bold script', 'Circled', 'Small caps']);
    expect(styleOf('𝙰')).toBe('Monospace');
    expect(fancyToPlain('Plain text, ünïcödé, 中文, emoji 👍🏽')).toEqual({ text: 'Plain text, ünïcödé, 中文, emoji 👍🏽', converted: 0, marks: 0, styles: [] });
  });
  it('shows counts and styles through the engine', async () => {
    const r = await run('fancy-text-to-plain-text', '𝐇𝐞𝐥𝐥𝐨 w̶o̶r̶l̶d̶');
    expect(r.output).toBe('Hello world');
    expect(r.stats).toEqual([['Letters changed', '5'], ['Marks removed', '5']]);
    expect(row(r, 'Styles found')).toBe('Bold');
    expect((await run('fancy-text-to-plain-text', 'plain')).message?.title).toBe('Nothing to change');
  });
});

describe('every engine', () => {
  const slugs = Object.keys(TEXT_ENGINES);
  it('has the 13 tools of the batch', () => {
    expect(slugs).toHaveLength(13);
  });
  it('shows nothing for an empty box and works on its own example', async () => {
    for (const slug of slugs) {
      const engine = TEXT_ENGINES[slug]();
      expect(engine.input, slug).toBe('text');
      expect(engine.live, slug).toBeUndefined();
      expect(engine.accept, slug).toBe('.txt,.csv,.md,.html,text/*');
      expect(await run(slug, ''), slug).toEqual({});
      const r = await run(slug, engine.sample!);
      expect(r.message?.tone, slug).not.toBe('danger');
      expect(r.output !== undefined || r.stats !== undefined, slug).toBe(true);
    }
  });
  it('copes with emoji, other scripts and odd characters', async () => {
    const text = '👩‍👩‍👧 Ünïcödé ✓ 中文。日本語！ مرحبا \u0000 � \uD800 lone surrogate. 2 2 2.';
    for (const slug of slugs) {
      const r = await run(slug, text);
      expect(r.message?.tone, slug).not.toBe('danger');
    }
  });
  it('stays quick on a 5 MB paste and caps long lists', async () => {
    const line = 'Ana ana@example.com, +1 (415) 555-0123, 1,234.56 and the the 12% at https://example.com/x?i=1. “Quote” – 𝐁𝐨𝐥𝐝.\n';
    const big = line.repeat(Math.ceil(5_000_000 / line.length));
    for (const slug of slugs) {
      const t = performance.now();
      const r = await run(slug, big, slug === 'text-redactor' ? { secretWords: 'Ana', secretPattern: '\\d{3}' } : {});
      const ms = performance.now() - t;
      expect(ms, `${slug} took ${Math.round(ms)} ms`).toBeLessThan(4000);
      expect(r.message?.tone, slug).not.toBe('danger');
    }
    const many = Array.from({ length: LIMIT + 5 }, (_, i) => `user${i}@example.com`).join(' ');
    const r = await run('extract-emails', many);
    expect(r.output!.split('\n')).toHaveLength(LIMIT);
    expect(r.message?.text).toContain(`Showing the first 10,000 of ${(LIMIT + 5).toLocaleString('en')} addresses`);
    expect(stat(r, 'Emails')).toBe('10,005');
  }, 120_000);
});

describe('review fixes', () => {
  it('stops a link at a closing bracket with no opening one, and stays linear on long punctuation runs', () => {
    expect(trimUrlEnd('https://example.com/path)and')).toBe('https://example.com/path');
    expect(trimUrlEnd('https://x.com/wiki/A_(b)).')).toBe('https://x.com/wiki/A_(b)');
    expect(trimUrlEnd('https://q.com/?x=[1]]')).toBe('https://q.com/?x=[1]');
    const t = performance.now();
    const links = findLinks(`https://x.com/${')'.repeat(200_000)} https://y.com/${'.'.repeat(200_000)}`);
    expect(performance.now() - t).toBeLessThan(500);
    expect(values(links)).toEqual(['https://x.com/', 'https://y.com/']);
  });
  it('splits links glued together with a comma or semicolon, with the right positions', () => {
    const text = 'See https://example.com/a,https://example.com/b and www.ex.com;www.ex2.com or https://q.io/z?a=1,2';
    const links = findLinks(text);
    expect(values(links)).toEqual(['https://example.com/a', 'https://example.com/b', 'www.ex.com', 'www.ex2.com', 'https://q.io/z?a=1,2']);
    for (const l of links) expect(text.slice(l.start, l.end)).toBe(l.value);
  });
  it('does not take a missing space after a full stop for a bare domain', () => {
    expect(values(findLinks('I like it.It is great. Hello.Me too. See google.com, GitHub.io and EXAMPLE.COM.', true)))
      .toEqual(['google.com', 'GitHub.io', 'EXAMPLE.COM']);
  });
  it('reads a currency sign after the minus, and skips times with fractions of a second', () => {
    const r = findNumbers('Refund -$5, fee $1,000, US$7, at 12:30:45.123 then 9', '.');
    expect(r.numbers.map((x) => x.value)).toEqual([-5, 1000, 7, 9]);
    expect(r.skipped).toBe(1);
  });
  it('does not join phone numbers across a sentence end', () => {
    expect(values(findPhones('Mobile 07700 900123. 1-800-555-0199 is free. Or 555.123.4567, (415).555.0123'))).toEqual([
      '07700 900123', '1-800-555-0199', '555.123.4567', '(415).555.0123',
    ]);
  });
  it('refuses E.164 for numbers too short or too long for the chosen country', async () => {
    const e = (s: string, c?: string) => toE164(findPhones(s)[0], c);
    expect(e('555-0123', 'US')).toBeNull();
    expect(e('415 555 0123 456', 'US')).toBeNull();
    expect(e('1 415 555 0123', 'US')).toBe('+14155550123');
    expect(e('7946 0958', 'GB')).toBeNull();
    expect(e('020 7946 0958', 'GB')).toBe('+442079460958');
    expect(e('030 1234567', 'DE')).toBe('+49301234567');
    const r = await run('extract-phone-numbers', '555-0123 and 415 555 0199', { format: 'e164', country: 'US' });
    expect(r.output).toBe('5550123\n+14155550199');
    expect(r.message).toMatchObject({ tone: 'warning', title: '1 number could not be written in E.164' });
    expect(r.message?.text).toContain('too short or too long for a full number in United States and Canada');
  });
  it('removes accents but keeps the vowel signs of other scripts', () => {
    const r = fancyToPlain('नमस्ते café Ž̴̛a ไทย', { allMarks: true });
    expect(r.text).toBe('नमस्ते cafe Za ไทย');
  });
  it('accepts patterns with escapes that Unicode mode rejects, and refuses patterns that match almost everything', async () => {
    const ok = await run('text-redactor', 'Ref INV-1 and INV-22', { secretPattern: 'INV\\-\\d+' });
    expect(ok.output).toBe('Ref [REDACTED] and [REDACTED]');
    const t = performance.now();
    const big = await run('text-redactor', 'abcdefghij '.repeat(100_000), { secretPattern: '.', mask: 'label' });
    expect(performance.now() - t).toBeLessThan(2000);
    expect(big.output).toBeUndefined();
    expect(big.message).toMatchObject({ tone: 'danger', title: 'The words or pattern match too much' });
  });
});
