// Batch dev-encoding: encoders and decoders, Unicode tools, the ASCII table, Morse, ROT13, number bases, slugs
// and the find-and-extract regex tools (which run in a worker that stops runaway patterns).
export default async function devEncoding(t) {
  const { test, assert, page, base, download } = t;

  const input = () => page.locator('.text-panels textarea').first();
  const output = () => page.locator('.text-panels textarea[readonly]');
  const field = (label) => page.getByLabel(label, { exact: true });
  const radio = (name) => page.getByRole('radio', { name, exact: true });
  const toggle = (name) => page.getByRole('switch', { name, exact: true });

  /** Waits until the result box holds exactly `value`, and says what it held when it does not. */
  async function expectOutput(value) {
    try {
      await page.waitForFunction((v) => document.querySelector('.text-panels textarea[readonly]')?.value === v, value, { timeout: 8000 });
    } catch {
      const now = await page.evaluate(() => document.querySelector('.text-panels textarea[readonly]')?.value);
      throw new Error(`result should be ${JSON.stringify(value)}; shown: ${JSON.stringify(now)}`);
    }
  }
  async function expectStat(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 8000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  async function expectRow(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.kv__row')].some((r) => r.querySelector('.kv__key')?.textContent === l && r.querySelector('.kv__value')?.textContent === v), [label, value], { timeout: 8000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.kv__row')].map((r) => `${r.querySelector('.kv__key')?.textContent}=${r.querySelector('.kv__value')?.textContent}`).join(' | '));
      throw new Error(`row "${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  /** The result table as arrays of cell texts, header first. */
  const tableRows = () => page.evaluate(() => [...document.querySelectorAll('.result-table tr')].map((tr) => [...tr.children].map((c) => c.textContent)));
  async function expectCells(rowIndex, cells) {
    try {
      await page.waitForFunction(([i, want]) => {
        const tr = document.querySelectorAll('.result-table tr')[i];
        return tr && JSON.stringify([...tr.children].map((c) => c.textContent)) === JSON.stringify(want);
      }, [rowIndex, cells], { timeout: 8000 });
    } catch {
      const now = (await tableRows())[rowIndex];
      throw new Error(`table row ${rowIndex} should be ${JSON.stringify(cells)}; shown: ${JSON.stringify(now)}`);
    }
  }

  await test('Base32 Converter encodes, switches alphabet, and detects Base32 to decode', async () => {
    await page.goto(`${base}/tools/base32-converter`);
    await input().fill('foobar');
    await expectOutput('MZXW6YTBOI======');
    await expectStat('Text bytes', '6');
    await radio('Base32hex').click();
    await expectOutput('CPNMUOJ1E8======');
    await toggle('Padding (=)').click();
    await toggle('Lower case').click();
    await expectOutput('cpnmuoj1e8');
    await radio('Base32').click();
    await toggle('Lower case').click();
    await input().fill('MZXW6YTBOI======');
    await expectOutput('foobar');
    await page.getByText('Read as Base32').waitFor();
    // "password" uses only Base32 letters, but without a digit or padding it is a word to encode (padding is off here).
    await input().fill('password');
    await expectOutput('OBQXG43XN5ZGI');
    await radio('Decode').click();
    await input().fill('MZXW6!');
    await page.getByText('Line 1, column 6: "!" is not a Base32 character.', { exact: false }).waitFor();
  });

  await test('Hex Encoder and Hex Decoder round-trip, and the decoder lists bytes that are not UTF-8', async () => {
    await page.goto(`${base}/tools/hex-encoder`);
    await input().fill('Hi ✓');
    await expectOutput('486920e29c93');
    await radio('Space').click();
    await radio('Upper case').click();
    await toggle('0x prefix').click();
    await expectOutput('0x48 0x69 0x20 0xE2 0x9C 0x93');
    await expectStat('Bytes', '6');

    await page.goto(`${base}/tools/hex-decoder`);
    await input().fill('0x48 0x69 0x20 0xE2 0x9C 0x93');
    await expectOutput('Hi ✓');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'decoded.txt' && out.bytes.toString('utf8') === 'Hi ✓', `${out.name}: ${out.bytes}`);
    await input().fill('48 ff 69');
    await expectOutput('H\u{fffd}i');
    await page.getByText('These bytes are not valid UTF-8 text').waitFor();
    await expectRow('Not valid UTF-8 at', 'byte 2 (FF)');
    await expectRow('Bytes (hex)', '48 FF 69');
    await input().fill('48 69 2');
    await expectOutput('Hi\u{2}');
    await page.getByText('1 group has one digit').waitFor();
    await input().fill('48 6g');
    await page.getByText('Line 1, column 5: "g" is not a hex digit. Hex uses 0 to 9 and A to F.').waitFor();
  });

  await test('Text to Binary, Text to Octal and Text to ASCII Codes go both ways', async () => {
    await page.goto(`${base}/tools/text-to-binary`);
    await input().fill('Hi');
    await expectOutput('01001000 01101001');
    await input().fill('01001000 01101001 00100001');
    await expectOutput('Hi!');
    await page.getByText('Read as binary').waitFor();

    await page.goto(`${base}/tools/text-to-octal`);
    await radio('Backslashes').click();
    await input().fill('Hi');
    await expectOutput('\\110\\151');
    await input().fill('110 151 041');
    await expectOutput('Hi!');

    await page.goto(`${base}/tools/text-to-ascii-codes`);
    await input().fill('café');
    await expectOutput('99 97 102 233');
    await page.getByText('1 character is not ASCII').waitFor();
    await radio('UTF-8 bytes').click();
    await expectOutput('99 97 102 195 169');
    await radio('Comma').click();
    await expectOutput('99, 97, 102, 195, 169');
    await input().fill('76, 111, 99, 114, 97, 102, 116');
    await expectOutput('Locraft');
  });

  await test('Code points, Unicode escapes and the Character Inspector agree on the same text', async () => {
    await page.goto(`${base}/tools/text-to-unicode-code-points`);
    await input().fill('Hé😀');
    await expectOutput('U+0048 U+00E9 U+1F600');
    await input().fill('U+48 \\u{E9} &#x1F600; 33');
    await expectOutput('Hé😀!');

    await page.goto(`${base}/tools/unicode-escape-converter`);
    await input().fill('Café 😀');
    await expectOutput('Caf\\u00E9 \\uD83D\\uDE00');
    await field('Style').selectOption('es6');
    await expectOutput('Caf\\u{E9} \\u{1F600}');
    await field('Style').selectOption('html');
    await expectOutput('Caf&#xE9; &#x1F600;');
    await input().fill('caf\\u00e9 \\uD83D\\uDE00');
    await expectOutput('café 😀');
    await page.getByText('Read as JavaScript escapes').waitFor();
    // A Windows path is plain text to escape: \da is not read as a CSS escape unless CSS is chosen.
    await field('Style').selectOption('js');
    await input().fill('C:\\Users\\dave');
    await expectOutput('C:\\\\Users\\\\dave');
    await field('Style').selectOption('css');
    await input().fill('Caf\\E9  bar');
    await expectOutput('Café bar');
    await page.getByText('Read as CSS escapes').waitFor();

    await page.goto(`${base}/tools/unicode-character-inspector`);
    await input().fill('e\u{301}👍🏽\u{200b}');
    await expectStat('Characters', '3');
    await expectStat('Code points', '5');
    await expectCells(0, ['#', 'Character', 'Code point', 'Name', 'Category', 'UTF-8', 'UTF-16']);
    await expectCells(2, ['', '', 'U+0301', 'COMBINING ACUTE ACCENT', 'Nonspacing mark (Mn)', 'CC 81', '0301']);
    await expectCells(4, ['', '', 'U+1F3FD', 'EMOJI MODIFIER FITZPATRICK TYPE-4', 'Modifier symbol (Sk)', 'F0 9F 8F BD', 'D83C DFFD']);
    await expectCells(5, ['3', '(invisible)', 'U+200B', 'ZERO WIDTH SPACE', 'Format (Cf)', 'E2 80 8B', '200B']);
    const tsv = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(tsv.name === 'characters.tsv' && tsv.bytes.toString('utf8').split('\n').length === 6, `${tsv.name}: ${tsv.bytes.toString('utf8').slice(0, 80)}`);
  });

  await test('Whitespace Visualizer marks hidden characters, counts them and cleans them', async () => {
    await page.goto(`${base}/tools/whitespace-visualizer`);
    await input().fill('a\u{a0}b\tc\u{200b} d \nnext');
    await expectOutput('a[NBSP]b→\tc[ZWSP] d \nnext');
    await expectStat('Hidden', '2');
    await expectStat('Tabs', '1');
    await expectStat('Trailing spaces', '1 line');
    await expectRow('No-break spaces', '1, shown as [NBSP]');
    await expectRow('Zero-width characters', '1, shown as [ZWSP]');
    await toggle('Mark ordinary spaces').click();
    await toggle('Mark line ends').click();
    await expectOutput('a[NBSP]b→\tc[ZWSP]·d·↵\nnext');
    await radio('Cleaned text').click();
    await expectOutput('a b\tc d\nnext');
    await page.getByText('Cleaned 3 characters').waitFor();

    await radio('Markers').click();
    await toggle('Mark ordinary spaces').click();
    await toggle('Mark line ends').click();
    const started = Date.now();
    await input().fill(`${' '.repeat(300_000)}x\ny\u{a0} `);
    await expectStat('Trailing spaces', '1 line');
    await expectStat('Hidden', '1');
    assert(Date.now() - started < 6000, `took ${Date.now() - started} ms`);
    await radio('Cleaned text').click();
    await page.getByText('Cleaned 3 characters').waitFor(); // the no-break space, and two spaces at the end
  });

  await test('ASCII Table filters its rows and Number Base Converter shows every base', async () => {
    await page.goto(`${base}/tools/ascii-table`);
    await expectStat('Characters', '128');
    await expectCells(66, ['65', '41', 'A', '101', '01000001', 'Latin capital letter A']);
    await radio('Control').click();
    await expectStat('Characters', '33');
    await expectCells(1, ['0', '00', 'NUL', '000', '00000000', 'Null (\\0)']);
    await expectCells(33, ['127', '7F', 'DEL', '177', '01111111', 'Delete']);
    const tsv = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(tsv.name === 'ascii-table.tsv' && tsv.bytes.toString().split('\n').length === 34, tsv.name);

    await page.goto(`${base}/tools/number-base-converter`);
    await expectRow('Hexadecimal (base 16)', 'FF');
    await field('Number').fill('0b1111_1111');
    await expectRow('Decimal (base 10)', '255');
    await page.getByText('Read as binary because of the 0b prefix').waitFor();
    await field('Number').fill('340282366920938463463374607431768211455');
    await expectRow('Hexadecimal (base 16)', 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF');
    await expectStat('Bits', '128');
    await field('Number').fill('-1');
    await expectRow("Two's complement, 8-bit hex", 'FF');
    await field('Number').fill('zz');
    await field('Its base').fill('36');
    await expectRow('Decimal (base 10)', '1295');
    await field('Also show in base').fill('7');
    await expectRow('Base 7', '3530');
    await field('Its base').fill('8');
    await page.getByText('Line 1, column 1: "z" is not a digit in base 8. Base 8 uses 0 to 7.').waitFor();
    await field('Number').fill('101');
    await field('Its base').fill('2.5');
    await page.getByText('Use a whole number from 2 to 36 for each base').waitFor();
    await field('Its base').fill('2');
    await expectRow('Decimal (base 10)', '5');
  });

  await test('Morse Code Translator goes both ways and ROT13 Cipher shifts and undoes', async () => {
    await page.goto(`${base}/tools/morse-code-translator`);
    await input().fill('SOS help');
    await expectOutput('... --- ... / .... . .-.. .--.');
    await expectStat('Letters', '7');
    await field('Between words').selectOption('line');
    await expectOutput('... --- ...\n.... . .-.. .--.');
    await input().fill('.-.. --- -.-. .-. .- ..-. - / --- -.-');
    await expectOutput('LOCRAFT OK');
    await page.getByText('Read as Morse code').waitFor();

    await page.goto(`${base}/tools/rot13-cipher`);
    await input().fill('Hello, World 2026');
    await expectOutput('Uryyb, Jbeyq 2026');
    await page.getByText('ROT13 is not encryption').waitFor();
    await toggle('Also rotate digits (ROT5)').click();
    await expectOutput('Uryyb, Jbeyq 7571');
    await toggle('Also rotate digits (ROT5)').click();
    // Shift 13 → 3 with the keyboard, as someone using the slider would.
    await page.getByLabel('Shift').focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
    await expectOutput('Khoor, Zruog 2026');
    await page.getByText('A Caesar shift of 3 is not encryption').waitFor();
    await input().fill('Khoor');
    await radio('Decode').click();
    await expectOutput('Hello');
  });

  await test('Slug Generator makes one clean slug per line', async () => {
    await page.goto(`${base}/tools/slug-generator`);
    await input().fill('Crème brûlée & Straße\nHello, World!\nhello world');
    await expectOutput('creme-brulee-and-strasse\nhello-world\nhello-world');
    await page.getByText('1 slug repeats an earlier one').waitFor();
    await radio('Underscore (_)').click();
    await field('Maximum length, 0 for none').fill('12');
    await expectOutput('creme_brulee\nhello_world\nhello_world');
    await toggle('One slug per line').click();
    await expectOutput('creme_brulee');
  });

  await test('Regex Escape and Regex Splitter', async () => {
    await page.goto(`${base}/tools/regex-escape`);
    await input().fill('Price (USD): $9.99?');
    await expectOutput('Price \\(USD\\): \\$9\\.99\\?');
    await field('Flags for the literal').fill('gi');
    await expectRow('JavaScript literal', '/Price \\(USD\\): \\$9\\.99\\?/gi');
    await radio('Each line, joined with |').click();
    await input().fill('cat\ncategory\na.b');
    await expectOutput('category|cat|a\\.b');

    await page.goto(`${base}/tools/regex-splitter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectOutput('apples\npears\nbananas\nplums\ncherries');
    await expectStat('Parts', '5');
    await field('Split on (regex)').fill('(?<=[.!?])\\s+');
    await input().fill('One. Two! Three?');
    await expectOutput('One.\nTwo!\nThree?');
    await field('Split on (regex)').fill('\\d+');
    await input().fill('a1b22c');
    await field('Delimiters').selectOption('own');
    await expectOutput('a\n1\nb\n22\nc');
    await field('Split on (regex)').fill('(');
    await page.getByText('This pattern is not valid').waitFor();
  });

  await test('Regex Match Extractor lists groups as a table, and a runaway pattern is stopped', async () => {
    await page.goto(`${base}/tools/regex-match-extractor`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Matches', '3');
    await expectCells(0, ['#', 'Line', 'Column', 'Match', 'Group 1', 'Group 2']);
    await expectCells(1, ['1', '1', '6', 'ana@example.com', 'ana', 'example.com']);
    await expectCells(3, ['3', '3', '10', 'ana@example.com', 'ana', 'example.com']);
    await toggle('Remove duplicates').click();
    await expectCells(1, ['ana@example.com', 'ana', 'example.com', '2']);
    await expectStat('Different', '2');
    const tsv = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(tsv.name === 'matches.tsv' && tsv.bytes.toString().startsWith('Match\tGroup 1\tGroup 2\tTimes\nana@example.com\tana\texample.com\t2'), tsv.bytes.toString().slice(0, 80));
    await field('Pattern').fill('\\d{4}-\\d{2}-\\d{2}');
    await toggle('Remove duplicates').click();
    await expectOutput('2026-03-14\n2026-05-02\n2026-06-01');

    await field('Pattern').fill('([A-Z]):(\\\\\\S+)');
    await input().fill('Saved to C:\\Users\\ana\\notes.txt');
    await expectCells(1, ['1', '1', '10', 'C:\\Users\\ana\\notes.txt', 'C', '\\Users\\ana\\notes.txt']);

    // (a+)+$ backtracks for ever on this text; the page stops it and stays usable.
    await field('Pattern').fill('(a+)+$');
    await input().fill(`${'a'.repeat(40)}!`);
    await page.getByText('This pattern took too long').waitFor({ timeout: 12000 });
    await field('Pattern').fill('a+');
    await expectOutput('a'.repeat(40));
  });

  await test('Find and Replace counts replacements, in plain text and with regex groups', async () => {
    await page.goto(`${base}/tools/find-and-replace`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectOutput('The color of the sky is grey today.\ncolor photos look better than grey ones.');
    await expectStat('Replacements', '2');
    await toggle('Match case').click();
    await expectOutput('The color of the sky is grey today.\nColour photos look better than grey ones.');
    await expectStat('Replacements', '1');
    await toggle('Match case').click();
    await radio('Regex').click();
    await field('Find').fill('(?<thing>colour|grey)');
    await field('Replace with').fill('[$<thing>]');
    await expectOutput('The [colour] of the sky is [grey] today.\n[Colour] photos look better than [grey] ones.');
    await expectStat('Replacements', '4');
    await field('Find').fill('^(\\w+) (\\w+)');
    await field('Replace with').fill('$2 $1');
    await expectOutput('colour The of the sky is grey today.\nphotos Colour look better than grey ones.');
    await radio('Plain text').click();
    await field('Find').fill('grey');
    await field('Replace with').fill('$1');
    await toggle('Whole words only').click();
    await expectOutput('The colour of the sky is $1 today.\nColour photos look better than $1 ones.');
  });
}
