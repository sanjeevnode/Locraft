// Batch dev-encoding: encoders against RFC 4648 and other standard vectors, round trips with Unicode and emoji,
// Unicode names and categories, hidden characters, Morse, ROT13, number bases, slugs and the regex jobs.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES, SHOW_LIMIT, asciiRow, sized } from '@/engines/more/dev-encoding';
import {
  BASE32, BASE32HEX, BINARY, OCTAL, base32Decode, base32Encode, codePoints, decodeUtf8, detectEscapes, escapeText, formatBigInt, fromMorse,
  invalidUtf8, likelyCodes, lineCol, looksLikeGroups, looksLikeMorse, morseUnits, parseCodePoints, parseDecimals, parseGroups, parseHex,
  parseHexGroups, readBigInt, rotate, slug, toBinary, toHex, toMorse, toOctal, twosComplement, unescapeText, utf8,
} from '@/engines/more/lib/dev-encoding';
import { asciiName, category, charName, clean, graphemes, inspect, sentenceName, visible, visualize } from '@/engines/more/lib/dev-encoding-unicode';
import {
  COUNT_LIMIT, LIST_LIMIT, asConstructor, asLiteral, cell, compile, escapeLines, escapeRegex, groupCount, groupNames, parseTemplate, runJob,
} from '@/engines/more/lib/dev-encoding-regex';

async function run(slug: string, input = '', opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const bytes = (...b: number[]) => Uint8Array.from(b);
const ok = <T>(p: { ok: true; value: T } | { ok: false; error: string; at: number }): T => { if (!p.ok) throw new Error(p.error); return p.value; };
const BIG = 'Grüße, 世界! 😀 '.repeat(350_000); // about 6.3 MB of UTF-8

describe('UTF-8', () => {
  it('finds invalid sequences where the WHATWG decoder puts U+FFFD', () => {
    expect(invalidUtf8(bytes(0x48, 0xff, 0x65))).toEqual({ at: [1], count: 1 });
    // E2 82 starts a 3-byte sequence that is cut short: one bad sequence, then A is fine.
    expect(invalidUtf8(bytes(0xe2, 0x82, 0x41))).toEqual({ at: [0], count: 1 });
    expect(invalidUtf8(bytes(0xc0, 0xaf))).toEqual({ at: [0, 1], count: 2 }); // overlong form
    expect(invalidUtf8(bytes(0xed, 0xa0, 0x80))).toEqual({ at: [0, 1, 2], count: 3 }); // an encoded surrogate
    expect(invalidUtf8(bytes(0xf0, 0x9f, 0x98, 0x80)).count).toBe(0);
    expect(invalidUtf8(bytes(0xf4, 0x90, 0x80, 0x80)).count).toBe(4); // past U+10FFFF
  });
  it('decodes, keeps a byte order mark, and agrees with TextDecoder on bad input', () => {
    expect(decodeUtf8(bytes(0xef, 0xbb, 0xbf, 0x41)).text).toBe('\u{feff}A');
    const d = decodeUtf8(bytes(0x48, 0xff, 0xe2, 0x82, 0x41));
    expect(d.text).toBe('H\u{fffd}\u{fffd}A');
    expect(d.badCount).toBe(2);
  });
  it('counts code points and places offsets on lines', () => {
    expect(codePoints('a😀b')).toBe(3);
    expect(codePoints('\u{d800}x')).toBe(2);
    expect(lineCol('ab\ncd\nef', 7)).toEqual({ line: 3, col: 2 });
  });
});

describe('Base32 (RFC 4648 section 10)', () => {
  const vectors: [string, string, string][] = [
    ['', '', ''], ['f', 'MY======', 'CO======'], ['fo', 'MZXQ====', 'CPNG===='], ['foo', 'MZXW6===', 'CPNMU==='],
    ['foob', 'MZXW6YQ=', 'CPNMUOG='], ['fooba', 'MZXW6YTB', 'CPNMUOJ1'], ['foobar', 'MZXW6YTBOI======', 'CPNMUOJ1E8======'],
  ];
  it('encodes the test vectors in both alphabets', () => {
    for (const [plain, b32, b32hex] of vectors) {
      expect(base32Encode(utf8(plain), BASE32)).toBe(b32);
      expect(base32Encode(utf8(plain), BASE32HEX)).toBe(b32hex);
      expect(base32Encode(utf8(plain), BASE32, false)).toBe(b32.replace(/=/g, ''));
    }
  });
  it('decodes them back, with or without padding, in either case', () => {
    for (const [plain, b32, b32hex] of vectors) {
      expect(new TextDecoder().decode(ok(base32Decode(b32)).bytes)).toBe(plain);
      expect(new TextDecoder().decode(ok(base32Decode(b32hex, BASE32HEX)).bytes)).toBe(plain);
      expect(new TextDecoder().decode(ok(base32Decode(b32.replace(/=/g, '').toLowerCase())).bytes)).toBe(plain);
    }
  });
  it('round-trips Unicode, emoji and every byte value', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(ok(base32Decode(base32Encode(all))).bytes).toEqual(all);
    const text = 'Grüße 世界 👍🏽 é';
    expect(new TextDecoder().decode(ok(base32Decode(base32Encode(utf8(text), BASE32HEX), BASE32HEX)).bytes)).toBe(text);
  });
  it('explains bad input with its position', () => {
    const bad1 = base32Decode('MZXW1YQ=');
    expect(bad1.ok || bad1.error).toMatch(/"1" is not a Base32 character/);
    expect(!bad1.ok && bad1.at).toBe(4);
    const bad2 = base32Decode('MZX');
    expect(!bad2.ok && bad2.error).toMatch(/not a possible Base32 length/);
    const bad3 = base32Decode('MY==MY==');
    expect(!bad3.ok && bad3.error).toMatch(/Padding/);
    expect(ok(base32Decode('MZ')).canonical).toBe(false); // "MZ" leaves a set bit over: not what an encoder writes
  });
  it('encodes, decodes and detects in the tool', async () => {
    const enc = await run('base32-converter', 'foobar');
    expect(enc.output).toBe('MZXW6YTBOI======');
    expect((await run('base32-converter', 'foobar', { variant: 'hex', pad: false, lower: true })).output).toBe('cpnmuoj1e8');
    const dec = await run('base32-converter', 'MZXW6YTBOI======');
    expect(dec.output).toBe('foobar');
    expect(dec.message?.title).toBe('Read as Base32');
    // Words that happen to use Base32 letters are encoded, not decoded.
    expect((await run('base32-converter', 'HELLO')).output).toBe('JBCUYTCP');
    expect((await run('base32-converter', 'test')).output).toBe('ORSXG5A=');
    // "password" is valid Base32 (it would read as "x%+:#"), but with no digit or padding it is surely a word.
    expect((await run('base32-converter', 'password')).output).toBe('OBQXG43XN5ZGI===');
    expect((await run('base32-converter', 'PASSWORD')).output).toBe('KBAVGU2XJ5JEI===');
    expect((await run('base32-converter', 'MZXW6YTBOI')).output).toBe('foobar'); // unpadded, with a digit
    expect((await run('base32-converter', 'password', { mode: 'decode' })).output).toBe('x%+:#');
    expect((await run('base32-converter', 'MZXW6!', { mode: 'decode' })).message?.text).toBe('Line 1, column 6: "!" is not a Base32 character. Base32 uses A to Z and 2 to 7.');
    expect(await run('base32-converter', '')).toEqual({});
  });
});

describe('hex', () => {
  it('encodes the RFC 4648 base16 vector and its options', () => {
    expect(toHex(utf8('foobar'), { upper: true })).toBe('666F6F626172');
    expect(toHex(utf8('Hi'), { sep: 'space', prefix: true })).toBe('0x48 0x69');
    expect(toHex(utf8('Hi'), { prefix: true })).toBe('0x4869');
    expect(toHex(utf8('é'), { sep: 'colon' })).toBe('c3:a9');
    expect(toHex(new Uint8Array(0), { prefix: true })).toBe('');
  });
  it('reads hex in every common layout', () => {
    expect(ok(parseHex('48656c6c6f'))).toEqual(utf8('Hello'));
    expect(ok(parseHex('48 65 6C 6c 6F'))).toEqual(utf8('Hello'));
    expect(ok(parseHex('0x48, 0x65,\n0x6c'))).toEqual(utf8('Hel'));
    expect(ok(parseHex('\\x48\\x69'))).toEqual(utf8('Hi'));
    expect(ok(parseHex('48:65-6c'))).toEqual(utf8('Hel'));
    expect(ok(parseHex('4 65 a'))).toEqual(bytes(4, 0x65, 10));
  });
  it('points at mistakes', () => {
    const p = parseHex('48 65\n6g');
    expect(!p.ok && [p.error, p.at]).toEqual(['"g" is not a hex digit. Hex uses 0 to 9 and A to F.', 7]);
    const odd = parseHex('486');
    expect(!odd.ok && odd.error).toMatch(/odd number/);
    expect(ok(parseHexGroups('48 65 6c 6c 6')).short).toBe(1);
    expect(ok(parseHexGroups('48656c')).short).toBe(0);
  });
  it('round-trips through the two tools, and lists bytes that are not UTF-8', async () => {
    const text = 'Grüße, 世界 😀';
    const hex = (await run('hex-encoder', text, { sep: 'space', case: 'upper' })).output!;
    expect(hex.startsWith('47 72 C3 BC')).toBe(true);
    expect((await run('hex-decoder', hex)).output).toBe(text);
    const bad = await run('hex-decoder', '48 ff 69');
    expect(bad.output).toBe('H\u{fffd}i');
    expect(bad.message?.title).toBe('These bytes are not valid UTF-8 text');
    expect(row(bad, 'Not valid UTF-8 at')).toBe('byte 2 (FF)');
    expect(row(bad, 'Bytes (hex)')).toBe('48 FF 69');
    expect((await run('hex-decoder', 'zz')).message?.text).toBe('Line 1, column 1: "z" is not a hex digit. Hex uses 0 to 9 and A to F.');
    // A cut-off paste: the last group is read as 06, and the tool says so instead of hiding it.
    const cut = await run('hex-decoder', '48 65 6c 6c 6');
    expect(cut.output).toBe('Hell\u{6}');
    expect(cut.message?.title).toBe('1 group has one digit');
  });
});

describe('binary, octal and decimal codes', () => {
  it('writes bytes in each base', () => {
    expect(toBinary(utf8('Hi'))).toBe('01001000 01101001');
    expect(toBinary(utf8('é'), 'none')).toBe('1100001110101001');
    expect(toOctal(utf8('Hi'))).toBe('110 151');
  });
  it('reads them back, with or without separators', () => {
    expect(ok(parseGroups('01001000 01101001', BINARY))).toEqual(utf8('Hi'));
    expect(ok(parseGroups('0100100001101001', BINARY))).toEqual(utf8('Hi'));
    expect(ok(parseGroups('0b1001000, 0b1101001', BINARY))).toEqual(utf8('Hi'));
    expect(ok(parseGroups('\\110\\151', OCTAL))).toEqual(utf8('Hi'));
    expect(ok(parseGroups('110151', OCTAL))).toEqual(utf8('Hi'));
    const tooBig = parseGroups('777', OCTAL);
    expect(!tooBig.ok && tooBig.error).toBe('777 is more than 377, the largest byte in octal.');
    const ragged = parseGroups('0100100001', BINARY, false);
    expect(!ragged.ok && ragged.error).toMatch(/has 10 digits. Use groups of 8/);
    const two = parseGroups('0102', BINARY);
    expect(!two.ok && [two.error, two.at]).toEqual(['"2" is not a binary digit. Use only 0 and 1.', 3]);
  });
  it('detects binary and octal only when every group is full', () => {
    expect(looksLikeGroups('01001000 01101001', BINARY)).toBe(true);
    expect(looksLikeGroups('101', BINARY)).toBe(false);
    expect(looksLikeGroups('110 151', OCTAL, 2)).toBe(true);
    expect(looksLikeGroups('123', OCTAL, 2)).toBe(false);
    expect(looksLikeGroups('123 456', OCTAL, 2)).toBe(false);
  });
  it('round-trips in the tools, with auto-detection both ways', async () => {
    const text = 'Hi 😀';
    const bin = (await run('text-to-binary', text)).output!;
    expect(bin).toBe('01001000 01101001 00100000 11110000 10011111 10011000 10000000');
    const back = await run('text-to-binary', bin);
    expect(back.output).toBe(text);
    expect(back.message?.title).toBe('Read as binary');
    expect((await run('text-to-binary', '101')).output).toBe('00110001 00110000 00110001');
    expect((await run('text-to-binary', '101', { mode: 'decode' })).output).toBe('\u{5}');
    expect((await run('text-to-octal', 'Hi', { sep: 'escape' })).output).toBe('\\110\\151');
    expect((await run('text-to-octal', '\\110\\151')).output).toBe('Hi');
    expect((await run('text-to-octal', '123')).output).toBe('061 062 063');
  });
  it('reads decimal codes as code points or bytes', async () => {
    expect(ok(parseDecimals('72, 105;33', 255))).toEqual([72, 105, 33]);
    expect(parseDecimals('72 300', 255).ok).toBe(false);
    expect((await run('text-to-ascii-codes', 'Hi!')).output).toBe('72 105 33');
    const cafe = await run('text-to-ascii-codes', 'café', { sep: 'comma' });
    expect(cafe.output).toBe('99, 97, 102, 233');
    expect(cafe.message?.title).toBe('1 character is not ASCII');
    expect((await run('text-to-ascii-codes', 'café', { unit: 'bytes' })).output).toBe('99 97 102 195 169');
    expect((await run('text-to-ascii-codes', '72 105')).output).toBe('Hi');
    expect((await run('text-to-ascii-codes', '99 97 102 195 169', { unit: 'bytes' })).output).toBe('café');
    expect((await run('text-to-ascii-codes', '55357 56832', { mode: 'decode' })).output).toBe('😀'); // UTF-16 halves join
    expect((await run('text-to-ascii-codes', '2026')).output).toBe('50 48 50 54'); // one number is text, not a code
    expect((await run('text-to-ascii-codes', '1 2 3')).output).toBe('49 32 50 32 51'); // control codes are not auto-read
    expect((await run('text-to-ascii-codes', '2026 2027')).output).toBe('50 48 50 54 32 50 48 50 55'); // years, not U+07EA U+07EB
    expect((await run('text-to-ascii-codes', '2026 2027', { mode: 'decode' })).output).toBe('\u{7ea}\u{7eb}');
    expect((await run('text-to-ascii-codes', '72 105 8364')).output).toBe('Hi€');
    expect((await run('text-to-ascii-codes', '233 233')).output).toBe('éé');
    expect(likelyCodes([72, 105])).toBe(true);
    expect(likelyCodes([2026, 2027])).toBe(false);
    expect(likelyCodes([1055, 1088, 72, 105, 33])).toBe(true);
  });
});

describe('code points and escapes', () => {
  it('reads every common way of writing a code point', () => {
    const p = ok(parseCodePoints('U+48 \\u{E9} \\u00e9 &#x1F600; &#65; 0x42 67 \\uD83D\\uDE00 \\U0001F44D'));
    expect(String.fromCodePoint(...p.cps)).toBe('Héé😀ABC😀👍');
    expect(p.prefixed).toBe(true);
    expect(ok(parseCodePoints('72 105')).prefixed).toBe(false);
    expect(ok(parseCodePoints('\\uD83D 65')).lone).toBe(1);
    const far = parseCodePoints('U+110000');
    expect(!far.ok && far.error).toMatch(/past U\+10FFFF/);
    const junk = parseCodePoints('U+41 hello');
    expect(!junk.ok && [junk.at, junk.error]).toEqual([5, '"h" is not a code point. Write U+0041, \\u{41}, &#x41; or 65.']);
  });
  it('converts text to code points and back in the tool', async () => {
    const r = await run('text-to-unicode-code-points', 'Hé😀');
    expect(r.output).toBe('U+0048 U+00E9 U+1F600');
    expect(stat(r, 'Code points')).toBe('3');
    expect(stat(r, 'UTF-16 units')).toBe('4');
    const back = await run('text-to-unicode-code-points', r.output!);
    expect(back.output).toBe('Hé😀');
    expect(back.message?.title).toBe('Read as code points');
    expect((await run('text-to-unicode-code-points', '2026')).output).toBe('U+0032 U+0030 U+0032 U+0036');
    expect((await run('text-to-unicode-code-points', '1999 2026')).output).toBe('U+0031 U+0039 U+0039 U+0039 U+0020 U+0032 U+0030 U+0032 U+0036');
    expect((await run('text-to-unicode-code-points', 'U+7EA U+7EB')).output).toBe('\u{7ea}\u{7eb}'); // prefixed: surely code points
  });
  it('escapes in each style and reads every style back', () => {
    const text = 'Café 😀 \\ & <';
    expect(escapeText(text, 'js').text).toBe('Caf\\u00E9 \\uD83D\\uDE00 \\\\ & <');
    expect(escapeText(text, 'es6').text).toBe('Caf\\u{E9} \\u{1F600} \\\\ & <');
    expect(escapeText(text, 'python').text).toBe('Caf\\u00E9 \\U0001F600 \\\\ & <');
    expect(escapeText('é1 éx', 'css').text).toBe('\\E9 1 \\E9x');
    expect(escapeText(text, 'html').text).toBe('Caf&#xE9; &#x1F600; \\ &amp; <');
    expect(escapeText('A\n', 'js', true).text).toBe('\\u0041\\u000A');
    for (const style of ['js', 'es6', 'python', 'css', 'html'] as const) {
      const read = style === 'es6' || style === 'python' ? 'js' : style;
      // CSS cannot carry U+0000 (\\0 reads as U+FFFD), so that sample is for the other styles.
      for (const sample of [text, 'Grüße 世界 👍🏽', '\\u0041 is not an escape here', style === 'css' ? 'a\u{1}b\u{7f}' : 'a\u{0}b\u{7f}', '']) {
        expect(unescapeText(escapeText(sample, style).text, read).text, `${style}: ${sample}`).toBe(sample);
        expect(unescapeText(escapeText(sample, style, true).text, read).text, `${style} all: ${sample}`).toBe(sample);
      }
    }
    expect(unescapeText('\\n\\t\\x41\\\'', 'js').text).toBe('\n\tA\'');
    expect(unescapeText('&lt;b&gt; &amp;amp; &#233;', 'html').text).toBe('<b> &amp; é');
    expect(unescapeText('\\uD83D alone', 'js').lone).toBe(1);
    expect(unescapeText('a\\0 b', 'css').text).toBe('a\u{fffd}b');
    expect(unescapeText('\\u{110000}', 'js').bad).toEqual(['\\u{110000}']);
  });
  it('detects which escapes a text holds', async () => {
    expect(detectEscapes('caf\\u00e9')).toBe('js');
    expect(detectEscapes('caf&#xE9;')).toBe('html');
    expect(detectEscapes('caf\\E9 ')).toBe(null);
    expect(detectEscapes('caf\\E9 ', true)).toBe('css');
    expect(detectEscapes('C:\\Users\\me')).toBe(null);
    expect(detectEscapes('C:\\data\\dave')).toBe(null);
    const r = await run('unicode-escape-converter', 'caf\\u00e9 \\u{1F600}');
    expect(r.output).toBe('café 😀');
    expect(r.message?.title).toBe('Read as JavaScript escapes');
    expect((await run('unicode-escape-converter', 'café', { style: 'html' })).output).toBe('caf&#xE9;');
    expect((await run('unicode-escape-converter', 'plain')).message?.title).toBe('Nothing to escape');
    // A path is ordinary text: before, \da read as the CSS escape for Ú and gave "C:UsersÚve".
    const path = await run('unicode-escape-converter', 'C:\\Users\\dave');
    expect(path.output).toBe('C:\\\\Users\\\\dave');
    expect(path.message).toBeUndefined();
    const css = await run('unicode-escape-converter', 'Caf\\E9 !', { style: 'css' });
    expect([css.output, css.message?.title]).toEqual(['Café!', 'Read as CSS escapes']);
  });
});

describe('Unicode names and categories', () => {
  it('names ASCII, Latin-1 and common characters', () => {
    expect(asciiName(0)).toBe('NULL');
    expect(asciiName(9)).toBe('HORIZONTAL TABULATION');
    expect(charName(0x41)).toBe('LATIN CAPITAL LETTER A');
    expect(charName(0x7a)).toBe('LATIN SMALL LETTER Z');
    expect(charName(0x37)).toBe('DIGIT SEVEN');
    expect(charName(0x5c)).toBe('REVERSE SOLIDUS');
    expect(charName(0x7f)).toBe('DELETE');
    expect(charName(0xa0)).toBe('NO-BREAK SPACE');
    expect(charName(0xc5)).toBe('LATIN CAPITAL LETTER A WITH RING ABOVE');
    expect(charName(0xe9)).toBe('LATIN SMALL LETTER E WITH ACUTE');
    expect(charName(0xd8)).toBe('LATIN CAPITAL LETTER O WITH STROKE');
    expect(charName(0xfe)).toBe('LATIN SMALL LETTER THORN');
    expect(charName(0xd7)).toBe('MULTIPLICATION SIGN');
    expect(charName(0x200b)).toBe('ZERO WIDTH SPACE');
    expect(charName(0xfeff)).toBe('ZERO WIDTH NO-BREAK SPACE');
    expect(charName(0x2014)).toBe('EM DASH');
    expect(charName(0x301)).toBe('COMBINING ACUTE ACCENT');
    expect(charName(0x1f3fd)).toBe('EMOJI MODIFIER FITZPATRICK TYPE-4');
  });
  it('works names out by rule', () => {
    expect(charName(0x15a)).toBe('LATIN CAPITAL LETTER S WITH ACUTE');
    expect(charName(0x219)).toBe('LATIN SMALL LETTER S WITH COMMA BELOW');
    expect(charName(0x1e07)).toBe('LATIN SMALL LETTER B WITH LINE BELOW');
    expect(charName(0x1ec7)).toBe(''); // two marks: the rule would get the order wrong, so no name
    expect(charName(0x4e2d)).toBe('CJK UNIFIED IDEOGRAPH-4E2D');
    expect(charName(0xd55c)).toBe('HANGUL SYLLABLE HAN');
    expect(charName(0xac00)).toBe('HANGUL SYLLABLE GA');
    expect(charName(0xd7a3)).toBe('HANGUL SYLLABLE HIH');
    expect(charName(0x3a3)).toBe('GREEK CAPITAL LETTER SIGMA');
    expect(charName(0x3c2)).toBe('GREEK SMALL LETTER FINAL SIGMA');
    expect(charName(0x416)).toBe('CYRILLIC CAPITAL LETTER ZHE');
    expect(charName(0xff21)).toBe('FULLWIDTH LATIN CAPITAL LETTER A');
    expect(charName(0x1f1ec)).toBe('REGIONAL INDICATOR SYMBOL LETTER G');
    expect(charName(0xfe0f)).toBe('VARIATION SELECTOR-16');
    expect(charName(0xe0067)).toBe('TAG LATIN SMALL LETTER G');
    expect(charName(0xe000)).toBe('<private-use-E000>');
    expect(charName(0x1f99c)).toBe('');
  });
  it('gives sentence-case names for tables', () => {
    expect(sentenceName('LATIN CAPITAL LETTER A')).toBe('Latin capital letter A');
    expect(sentenceName('LATIN SMALL LETTER A')).toBe('Latin small letter a');
    expect(sentenceName('START OF HEADING')).toBe('Start of heading');
  });
  it('reads general categories with \\p{…}', () => {
    expect(category('A')).toEqual(['Lu', 'Uppercase letter']);
    expect(category('é')).toEqual(['Ll', 'Lowercase letter']);
    expect(category('\u{301}')).toEqual(['Mn', 'Nonspacing mark']);
    expect(category('7')).toEqual(['Nd', 'Decimal digit']);
    expect(category('€')).toEqual(['Sc', 'Currency symbol']);
    expect(category('\u{200b}')).toEqual(['Cf', 'Format']);
    expect(category('\u{a0}')).toEqual(['Zs', 'Space separator']);
    expect(category('\t')).toEqual(['Cc', 'Control']);
    expect(category('😀')).toEqual(['So', 'Other symbol']);
    expect(category('\u{378}')).toEqual(['Cn', 'Unassigned']);
  });
  it('inspects graphemes code point by code point', () => {
    const r = inspect('e\u{301}👍🏽\t ');
    expect(r.chars).toBe(4);
    expect(r.rows.map((x) => [x.index, x.char, x.cp.toString(16), x.utf8, x.utf16])).toEqual([
      [1, 'e\u{301}', '65', '65', '0065'], [0, '', '301', 'CC 81', '0301'],
      [2, '👍🏽', '1f44d', 'F0 9F 91 8D', 'D83D DC4D'], [0, '', '1f3fd', 'F0 9F 8F BD', 'D83C DFFD'],
      [3, '␉', '9', '09', '0009'], [4, '␣', '20', '20', '0020'],
    ]);
    expect(visible('\u{200b}')).toBe('(invisible)');
    expect(visible('\u{301}')).toBe('◌\u{301}');
    expect(visible('\r\n')).toBe('␍␊');
    expect(inspect('x'.repeat(2500)).more).toBe(true);
    expect(inspect('x'.repeat(2500)).rows.length).toBe(2000);
    expect(graphemes('🇬🇧🇫🇷').list).toEqual(['🇬🇧', '🇫🇷']);
  });
  it('makes a table the page can show', async () => {
    const r = await run('unicode-character-inspector', 'Aé\t');
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('#\tCharacter\tCode point\tName\tCategory\tUTF-8\tUTF-16');
    expect(lines[2]).toBe('2\té\tU+00E9\tLATIN SMALL LETTER E WITH ACUTE\tLowercase letter (Ll)\tC3 A9\t00E9');
    expect(lines[3]).toBe('3\t␉\tU+0009\tHORIZONTAL TABULATION\tControl (Cc)\t09\t0009');
    expect(lines.every((l) => l.split('\t').length === 7)).toBe(true);
    expect(stat(r, 'Characters')).toBe('3');
    expect(stat(r, 'UTF-8 bytes')).toBe('4');
  });
});

describe('hidden characters', () => {
  it('marks and counts them by kind', () => {
    const { text, scan } = visualize('a\u{a0}b\tc\u{200b}d\u{feff}\r\ne\u{2009}f\u{202e}g\u{e0041}');
    expect(text).toBe('a[NBSP]b→\tc[ZWSP]d[BOM]\r\ne[THSP]f[RLO]g[TAG A]');
    expect(scan.counts).toEqual({ nbsp: 1, zero: 1, bom: 1, space: 1, bidi: 1, tag: 1 });
    expect(scan.hidden).toBe(6);
    expect(scan.tabs).toBe(1);
    expect(scan.crlf).toBe(1);
    expect(visualize('a b\nc', { spaces: true, ends: true }).text).toBe('a·b↵\nc');
    expect(visualize('x \ny\t\nz').scan.trailing).toBe(2);
    expect(visualize('a\rb').text).toBe('a[CR]\nb');
    expect(visualize('a\rb', { ends: true }).text).toBe('a␍\nb');
  });
  it('leaves emoji joiners and flag tags alone', () => {
    const family = '👨\u{200d}👩\u{200d}👧';
    const england = '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}';
    expect(visualize(family + england).scan.hidden).toBe(0);
    expect(clean(`${family} ok\u{200d}`).text).toBe(`${family} ok`);
  });
  it('cleans text, keeping joiners between letters', () => {
    expect(clean('a\u{a0}b\u{200b}c\u{ad}d\u{2028}e  \r\nf', { lf: true, trim: true }).text).toBe('a bcd\ne\nf');
    expect(clean('a\r\nb', { lf: false }).text).toBe('a\r\nb');
    expect(clean('می\u{200c}خواهم').text).toBe('می\u{200c}خواهم');
  });
  it('reports in the tool', async () => {
    const r = await run('whitespace-visualizer', 'a\u{a0}b\u{a0}c\t\u{200b}');
    expect(r.output).toBe('a[NBSP]b[NBSP]c→\t[ZWSP]');
    expect(stat(r, 'Hidden')).toBe('3');
    expect(row(r, 'No-break spaces')).toBe('2, shown as [NBSP]');
    const c = await run('whitespace-visualizer', 'a\u{a0}b  \r\n', { view: 'clean' });
    expect(c.output).toBe('a b\n');
    expect((await run('whitespace-visualizer', 'plain text')).message?.title).toBe('No hidden characters');
  });
});

describe('ASCII table', () => {
  it('lists all 128, or a part', async () => {
    expect(asciiRow(65)).toEqual(['65', '41', 'A', '101', '01000001', 'Latin capital letter A']);
    expect(asciiRow(0)).toEqual(['0', '00', 'NUL', '000', '00000000', 'Null (\\0)']);
    expect(asciiRow(92)[5]).toBe('Reverse solidus (backslash)');
    expect(asciiRow(127)[2]).toBe('DEL');
    expect((await run('ascii-table')).output!.split('\n')).toHaveLength(129);
    expect((await run('ascii-table', '', { show: 'control' })).output!.split('\n')).toHaveLength(34);
    expect(stat(await run('ascii-table', '', { show: 'printable' }), 'Characters')).toBe('95');
  });
});

describe('Morse code', () => {
  it('matches the ITU table', () => {
    expect(toMorse('SOS').text).toBe('... --- ...');
    expect(toMorse('PARIS').text).toBe('.--. .- .-. .. ...');
    expect(toMorse('Hello, world').text).toBe('.... . .-.. .-.. --- --..-- / .-- --- .-. .-.. -..');
    expect(toMorse('a b', 'line').text).toBe('.-\n-...');
    expect(toMorse('Ça va?').text).toBe('-.-. .- / ...- .- ..--..');
    expect(toMorse('a#b').skipped).toEqual(['#']);
  });
  it('reads Morse back, with any common separators', () => {
    expect(fromMorse('... --- ... / ... --- ...').text).toBe('SOS SOS');
    expect(fromMorse('.... ..   - .... . .-. .').text).toBe('HI THERE');
    expect(fromMorse('•••|−−−').text).toBe('S O');
    expect(fromMorse('...... ...').unknown).toEqual(['......']);
    expect(looksLikeMorse('... --- ...')).toBe(true);
    expect(looksLikeMorse('-')).toBe(true);
    expect(looksLikeMorse('a - b')).toBe(false);
  });
  it('times a message by the PARIS standard', () => {
    // PARIS is 50 units with the gap before the next word, 43 without it.
    expect(morseUnits(toMorse('PARIS').text)).toBe(43);
    expect(morseUnits(toMorse('PARIS PARIS').text)).toBe(43 + 7 + 43);
  });
  it('round-trips in the tool', async () => {
    const m = await run('morse-code-translator', 'SOS, help');
    expect(m.output).toBe('... --- ... --..-- / .... . .-.. .--.');
    expect(row(m, 'Length')).toBe(`${morseUnits(m.output!)} dot units`);
    const t = await run('morse-code-translator', m.output!);
    expect(t.output).toBe('SOS, HELP');
    expect(t.message?.title).toBe('Read as Morse code');
  });
});

describe('ROT13 and Caesar shifts', () => {
  it('matches known ROT13 and ROT18 output, and undoes itself', () => {
    expect(rotate('Why did the chicken cross the road?', 13).text).toBe('Jul qvq gur puvpxra pebff gur ebnq?');
    expect(rotate('Hello', 3).text).toBe('Khoor');
    expect(rotate('xyz XYZ', 3).text).toBe('abc ABC');
    expect(rotate('Agent 007', 13, true).text).toBe('Ntrag 552');
    const s = 'Grüße 2026 ÀB 😀';
    expect(rotate(rotate(s, 13, true).text, 13, true).text).toBe(s);
  });
  it('decodes other shifts and always explains it is not encryption', async () => {
    expect((await run('rot13-cipher', 'Hello')).output).toBe('Uryyb');
    expect((await run('rot13-cipher', 'Hello')).message?.title).toBe('ROT13 is not encryption');
    expect((await run('rot13-cipher', 'Khoor', { shift: 3, dir: 'decode' })).output).toBe('Hello');
    expect((await run('rot13-cipher', 'Hello', { shift: 3 })).message?.title).toBe('A Caesar shift of 3 is not encryption');
    expect((await run('rot13-cipher', 'a1', { digits: true })).message?.title).toBe('ROT18 is not encryption');
  });
});

describe('number bases', () => {
  const read = (s: string, base = 10) => ok(readBigInt(s, base));
  it('reads prefixes, separators, signs and any size', () => {
    expect(read('255').value).toBe(255n);
    expect(read('0xFF')).toEqual({ value: 255n, base: 16, prefix: '0x' });
    expect(read('0b1111_1111').value).toBe(255n);
    expect(read('0o377').value).toBe(255n);
    expect(read('-42').value).toBe(-42n);
    expect(read('−42').value).toBe(-42n);
    expect(read('1,000,000').value).toBe(1_000_000n);
    expect(read('zz', 36).value).toBe(1295n);
    expect(read('0b1', 16).value).toBe(0xb1n); // b is a hex digit, so it is not a prefix in base 16
    expect(read('340282366920938463463374607431768211456').value).toBe(2n ** 128n);
    expect(read('1'.repeat(200), 7).value.toString(7)).toBe('1'.repeat(200));
  });
  it('explains mistakes', () => {
    const r = readBigInt('129', 8);
    expect(!r.ok && [r.error, r.at]).toEqual(['"9" is not a digit in base 8. Base 8 uses 0 to 7.', 2]);
    const f = readBigInt('1.5', 10);
    expect(!f.ok && f.error).toMatch(/whole number/);
    const g = readBigInt('g', 16);
    expect(!g.ok && g.error).toBe('"g" is not a digit in base 16. Base 16 uses 0 to 9 and A to F.');
  });
  it('writes groups and two\'s complement', () => {
    expect(formatBigInt(255n, 2, { group: true })).toBe('1111 1111');
    expect(formatBigInt(1234567n, 10, { group: true })).toBe('1,234,567');
    expect(formatBigInt(-255n, 16, { upper: true })).toBe('-FF');
    expect(twosComplement(-1n)).toEqual({ bits: 8, value: 255n });
    expect(twosComplement(-128n)).toEqual({ bits: 8, value: 128n });
    expect(twosComplement(-129n)).toEqual({ bits: 16, value: 65407n });
  });
  it('shows every base in the tool', async () => {
    const r = await run('number-base-converter', '', { value: '0xFF' });
    expect(row(r, 'Binary (base 2)')).toBe('11111111');
    expect(row(r, 'Decimal (base 10)')).toBe('255');
    expect(row(r, 'Base 36')).toBe('73');
    expect(row(r, 'Base 32')).toBe('7V');
    expect(r.message?.title).toBe('Read as hexadecimal because of the 0x prefix');
    expect(stat(r, 'Bits')).toBe('8');
    const neg = await run('number-base-converter', '', { value: '-1' });
    expect(row(neg, "Two's complement, 8-bit binary")).toBe('11111111');
    expect(row(neg, "Two's complement, 8-bit hex")).toBe('FF');
    expect((await run('number-base-converter', '', { value: '12', from: 2 })).message?.text).toBe('Line 1, column 2: "2" is not a digit in base 2. Base 2 uses 0 to 1.');
    expect(await run('number-base-converter', '', { value: ' ' })).toEqual({});
    // The number boxes pass on 2.5 (it is in range), and BigInt cannot use it.
    for (const opts of [{ from: 2.5 }, { to: 1.5 }, { to: Number.NaN }] as Options[]) {
      const r = await run('number-base-converter', '', { value: '101', ...opts });
      expect([r.message?.tone, r.message?.title]).toEqual(['danger', 'Use a whole number from 2 to 36 for each base']);
    }
  });
});

describe('slugs', () => {
  it('strips accents and transliterates', () => {
    expect(slug('Crème Brûlée & Straße').slug).toBe('creme-brulee-and-strasse');
    expect(slug('Łódź, Ærø and Þór').slug).toBe('lodz-aero-and-thor');
    expect(slug('Привет, мир').slug).toBe('privet-mir');
    expect(slug('Ελληνικά').slug).toBe('ellinika');
    expect(slug("Don't stop").slug).toBe('dont-stop');
    expect(slug('ﬁve ＡＢＣ').slug).toBe('five-abc');
    expect(slug('  --Hello__World--  ', { sep: '_' }).slug).toBe('hello_world');
    expect(slug('Hello World', { lower: false }).slug).toBe('Hello-World');
    expect(slug('中文 title').dropped).toEqual(['中', '文']);
  });
  it('cuts at a word when there is a maximum length', () => {
    expect(slug('the quick brown fox', { max: 12 }).slug).toBe('the-quick');
    expect(slug('the quick brown fox', { max: 9 }).slug).toBe('the-quick');
    expect(slug('supercalifragilistic', { max: 5 }).slug).toBe('super');
  });
  it('makes one slug per line in the tool', async () => {
    const r = await run('slug-generator', 'Hello World\n\nCrème brûlée\nHello world\n');
    expect(r.output).toBe('hello-world\n\ncreme-brulee\nhello-world');
    expect(stat(r, 'Slugs')).toBe('3');
    expect(r.message?.title).toBe('1 slug repeats an earlier one');
    expect((await run('slug-generator', 'a\nb', { lines: false })).output).toBe('a-b');
    expect((await run('slug-generator', '中文')).message?.title).toBe('1 line gave an empty slug');
  });
});

describe('regex tools', () => {
  it('escapes metacharacters so the text matches itself', () => {
    const nasty = 'a.b*c+d?e^f$g{h}i(j)k|l[m]n\\o/p';
    const esc = escapeRegex(nasty);
    expect(esc).toBe('a\\.b\\*c\\+d\\?e\\^f\\$g\\{h\\}i\\(j\\)k\\|l\\[m\\]n\\\\o/p');
    expect(new RegExp(`^${esc}$`).test(nasty)).toBe(true);
    expect(new RegExp(`^${esc}$`, 'u').test(nasty)).toBe(true);
    expect(asLiteral(esc, 'g')).toBe('/a\\.b\\*c\\+d\\?e\\^f\\$g\\{h\\}i\\(j\\)k\\|l\\[m\\]n\\\\o\\/p/g');
    expect(asLiteral('a\nb')).toBe('/a\\nb/');
    expect(asLiteral('')).toBe('/(?:)/');
    expect(asConstructor('a\\.b', 'i')).toBe('new RegExp("a\\\\.b", "i")');
    expect(escapeLines('cat\ncategory\n\ncat\na.b').pattern).toBe('category|cat|a\\.b');
  });
  it('compiles patterns and explains errors', () => {
    expect(compile('a+', 'gxg').ok && (compile('a+', 'gxg') as { re: RegExp }).re.flags).toBe('g');
    const e = compile('(a', '');
    expect(!e.ok && e.text).toBe('Unterminated group.');
    const f = compile('a', 'uv');
    expect(!f.ok && f.text).toBe('The flags uv cannot be used together.');
    expect(groupCount(/(a)(?:b)(?<c>c)\(/)).toBe(2);
    expect(groupNames(/(a)[(](?<year>\d+)(?=x)/.source)).toEqual([null, 'year']);
    expect(cell('a\tb\nc\\d')).toBe('a\\tb\\nc\\d');
  });
  it('splits like String.split, keeping delimiters when asked', () => {
    const split = (input: string, pattern: string, extra: Partial<Extract<Parameters<typeof runJob>[0], { op: 'split' }>> = {}) =>
      runJob({ op: 'split', input, pattern, flags: '', keep: 'drop', dropEmpty: false, trim: false, ...extra }).output;
    expect(split('a,b,,c', ',')).toBe('a\nb\n\nc');
    expect(split('a,b,,c', ',', { dropEmpty: true })).toBe('a\nb\nc');
    expect(split('One. Two! Three?', '(?<=[.!?])\\s+')).toBe('One.\nTwo!\nThree?');
    expect(split('a1b22c', '\\d+', { keep: 'end' })).toBe('a1\nb22\nc');
    expect(split('a1b22c', '\\d+', { keep: 'own' })).toBe('a\n1\nb\n22\nc');
    expect(split('abc', '(?:)')).toBe('a\nb\nc');
    expect(split('😀😀', '(?:)', { flags: 'u' })).toBe('😀\n😀');
    expect(runJob({ op: 'split', input: 'abc', pattern: '', flags: '', keep: 'drop', dropEmpty: true, trim: false }).message?.title).toBe('Type a pattern to split on');
    expect(split(' a ; b ', ';', { trim: true })).toBe('a\nb');
    expect(split('A-b-C', 'B', { flags: 'i' })).toBe('A-\n-C');
    expect(runJob({ op: 'split', input: 'abc', pattern: '(', flags: '', keep: 'drop', dropEmpty: true, trim: false }).message?.tone).toBe('danger');
    expect(runJob({ op: 'split', input: 'abc', pattern: 'x', flags: '', keep: 'drop', dropEmpty: true, trim: false }).message?.title).toBe('The pattern does not match');
  });
  it('extracts matches with lines, columns and groups', () => {
    const input = 'ana@x.com, bob@y.org\nana@x.com';
    const extract = (pattern: string, extra: Partial<Extract<Parameters<typeof runJob>[0], { op: 'extract' }>> = {}) =>
      runJob({ op: 'extract', input, pattern, flags: '', as: 'auto', unique: false, ...extra });
    expect(extract('\\w+@\\w+\\.\\w+').output).toBe('ana@x.com\nbob@y.org\nana@x.com');
    const t = extract('(?<user>\\w+)@(\\w+)\\.\\w+');
    expect(t.outputName).toBe('matches.tsv');
    expect(t.output!.split('\n')).toEqual(['#\tLine\tColumn\tMatch\tuser\tGroup 2', '1\t1\t1\tana@x.com\tana\tx', '2\t1\t12\tbob@y.org\tbob\ty', '3\t2\t1\tana@x.com\tana\tx']);
    expect(stat(t, 'Groups')).toBe('2');
    const u = extract('(\\w+)@', { unique: true });
    expect(u.output!.split('\n')).toEqual(['Match\tGroup 1\tTimes', 'ana@\tana\t2', 'bob@\tbob\t1']);
    expect(stat(u, 'Different')).toBe('2');
    expect(extract('\\w+@', { as: 'lines', unique: true }).output).toBe('ana@\nbob@');
    expect(extract('zzz').message?.title).toBe('No matches');
    // Backslashes stay single in the table, as in the list and the text (C:\Users, not C:\\Users).
    const paths = runJob({ op: 'extract', input: 'see C:\\Users\\ana and D:\\tmp', pattern: '([A-Z]):(\\\\\\S+)', flags: '', as: 'auto', unique: false });
    expect(paths.output!.split('\n').slice(1)).toEqual(['1\t1\t5\tC:\\Users\\ana\tC\t\\Users\\ana', '2\t1\t22\tD:\\tmp\tD\t\\tmp']);
    expect(extract('q*').message?.title).toBe('The pattern only matches empty text here');
  });
  it('caps long lists and counts', () => {
    const many = runJob({ op: 'extract', input: 'a '.repeat(25_000), pattern: 'a', flags: '', as: 'auto', unique: false });
    expect(many.output!.split('\n')).toHaveLength(LIST_LIMIT);
    expect(stat(many, 'Matches')).toBe('25,000');
    expect(many.message?.title).toBe('Listed the first 10,000 of 25,000 matches');
    const huge = runJob({ op: 'extract', input: 'a'.repeat(COUNT_LIMIT + 10), pattern: 'a', flags: '', as: 'lines', unique: false });
    expect(stat(huge, 'Matches')).toBe('1,000,000+');
  });
  it('expands $1, $<name>, $&, $$ and \\n in replacements', () => {
    expect(parseTemplate('$2-$1 $$ $0 $9 \\n', 2, false, true)).toEqual([{ group: 2 }, '-', { group: 1 }, ' $ $0 $9 \n']);
    expect(parseTemplate('$10', 1, false, true)).toEqual([{ group: 1 }, '0']);
    expect(parseTemplate('$10', 10, false, true)).toEqual([{ group: 10 }]);
    const rep = (input: string, find: string, replace: string, extra: Partial<Extract<Parameters<typeof runJob>[0], { op: 'replace' }>> = {}) =>
      runJob({ op: 'replace', input, find, replace, mode: 'regex', matchCase: false, whole: false, ...extra });
    expect(rep('2026-12-09', '(\\d+)-(\\d+)-(\\d+)', '$3/$2/$1').output).toBe('09/12/2026');
    expect(rep('John Smith', '(?<first>\\w+) (?<last>\\w+)', '$<last>, $<first>').output).toBe('Smith, John');
    expect(rep('a b', '\\w', '[$&]').output).toBe('[a] [b]');
    expect(rep('price 5', '\\d', '$$$&').output).toBe('price $5');
    expect(rep('a,b', ',', '\\n').output).toBe('a\nb');
    expect(rep('x\ny', '^', '> ').output).toBe('> x\n> y');
    expect(rep('abc', 'b', '[$`|$\']').output).toBe('a[a|c]c');
    expect(rep('ab', '(', 'x').message?.title).toBe('This pattern is not valid');
    // \- is fine without the u flag, so the pattern still works.
    expect(rep('a-b', '\\-', '+').output).toBe('a+b');
  });
  it('replaces plain text literally, with case and whole-word options', () => {
    const rep = (input: string, find: string, replace: string, extra: Partial<Extract<Parameters<typeof runJob>[0], { op: 'replace' }>> = {}) =>
      runJob({ op: 'replace', input, find, replace, mode: 'text', matchCase: false, whole: false, ...extra });
    const r = rep('Cat cat catalog CAT', 'cat', 'dog');
    expect(r.output).toBe('dog dog dogalog dog');
    expect(stat(r, 'Replacements')).toBe('4');
    expect(rep('Cat cat catalog', 'cat', 'dog', { matchCase: true }).output).toBe('Cat dog dogalog');
    expect(rep('Cat cat catalog', 'cat', 'dog', { whole: true }).output).toBe('dog dog catalog');
    expect(rep('café cafés', 'café', 'tea', { whole: true }).output).toBe('tea cafés');
    expect(rep('a.b.c', '.', '$1').output).toBe('a$1b$1c');
    expect(rep('abc', 'x', 'y').message?.title).toBe('Nothing found');
    expect(runJob({ op: 'replace', input: 'x'.repeat(10_000), find: 'x', replace: "$'", mode: 'regex', matchCase: true, whole: false }).message?.title).toBe('The result would be too large');
  });
  it('runs through the tools (no worker in tests)', async () => {
    expect((await run('regex-splitter', 'apples, pears;bananas')).output).toBe('apples\npears\nbananas');
    expect((await run('regex-match-extractor', 'x a@b.io y')).output).toBe('#\tLine\tColumn\tMatch\tGroup 1\tGroup 2\n1\t1\t3\ta@b.io\ta\tb.io');
    expect((await run('find-and-replace', 'The colour, Colour.')).output).toBe('The color, color.');
    const esc = await run('regex-escape', '1+1=2?', { flags: 'gi' });
    expect(esc.output).toBe('1\\+1=2\\?');
    expect(row(esc, 'JavaScript literal')).toBe('/1\\+1=2\\?/gi');
    expect(row(esc, 'new RegExp')).toBe('new RegExp("1\\\\+1=2\\\\?", "gi")');
  });
});

describe('big and odd input', () => {
  it('handles empty input everywhere without errors', async () => {
    for (const slug of Object.keys(TEXT_ENGINES)) {
      const r = await run(slug, '');
      expect(r.message?.tone, slug).not.toBe('danger');
    }
  });
  it('stays quick with about 6 MB of Unicode text', async () => {
    const limits: Record<string, number> = { 'unicode-character-inspector': 4000 };
    for (const slug of Object.keys(TEXT_ENGINES)) {
      const t0 = performance.now();
      const r = await run(slug, BIG);
      const ms = performance.now() - t0;
      expect(ms, `${slug} took ${Math.round(ms)} ms`).toBeLessThan(limits[slug] ?? 3000);
      expect(r.message?.title ?? '', slug).not.toBe('Something went wrong');
      if (r.output) expect(r.output.length, slug).toBeLessThanOrEqual(SHOW_LIMIT);
    }
  }, 120_000);
  it('stays quick on long runs of spaces and line breaks', async () => {
    const runs = [' '.repeat(1_000_000) + 'x', '\t'.repeat(500_000) + 'x', 'a' + '\n'.repeat(1_000_000) + 'b', 'a & b' + ' '.repeat(1_000_000) + '&'];
    for (const tool of ['whitespace-visualizer', 'slug-generator']) {
      for (const [i, text] of runs.entries()) {
        for (const opts of (tool === 'whitespace-visualizer' ? [{}, { view: 'clean' }] : [{}, { lines: false }]) as Options[]) {
          const t0 = performance.now();
          await run(tool, text, opts);
          const ms = performance.now() - t0;
          expect(ms, `${tool} run ${i} ${JSON.stringify(opts)} took ${Math.round(ms)} ms`).toBeLessThan(1500);
        }
      }
    }
    expect(stat(await run('whitespace-visualizer', ' '.repeat(1_000_000) + 'x\ny  '), 'Trailing spaces')).toBe('1 line');
    expect((await run('slug-generator', 'Hello' + '\n'.repeat(1_000_000))).output).toBe('hello');
    expect(slug('AT&T & Co').slug).toBe('at-and-t-and-co');
  }, 60_000);
  it('turns very long results into a download', async () => {
    const r = await run('text-to-binary', 'x'.repeat(700_000));
    expect(r.output).toBeUndefined();
    expect(r.file?.name).toBe('binary.txt');
    expect(r.file?.blob.size).toBe(700_000 * 9 - 1);
    expect(r.message?.title).toBe('Ready to download');
    expect(sized({ output: 'short' }).output).toBe('short');
  });
  it('round-trips the big text through every two-way tool', async () => {
    const sample = BIG.slice(0, 200_000);
    const pairs: [string, string, Options?][] = [
      ['base32-converter', 'base32-converter'], ['hex-encoder', 'hex-decoder'], ['text-to-binary', 'text-to-binary'],
      ['text-to-octal', 'text-to-octal'], ['text-to-unicode-code-points', 'text-to-unicode-code-points'],
      ['unicode-escape-converter', 'unicode-escape-converter'],
    ];
    for (const [a, b] of pairs) {
      const enc = await run(a, sample);
      const dec = await run(b, enc.output!, { mode: 'decode' });
      expect(dec.output === sample, `${a} → ${b}`).toBe(true);
    }
    const codes = await run('text-to-ascii-codes', sample);
    expect((await run('text-to-ascii-codes', codes.output!, { mode: 'decode' })).output === sample).toBe(true);
  }, 60_000);
});
