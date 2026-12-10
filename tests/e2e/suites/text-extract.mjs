// Batch text-extract: extractors, finders, typography, the redactor and the counters, in a real browser:
// typed and opened input, settings, the result text, table cells and downloaded files.
export default async function textExtract(t) {
  const { test, assert, page, base, download } = t;

  /** Waits until a headline figure shows the value, and says what was shown when it does not. */
  async function expectStat(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  async function expectRow(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.kv__row')].some((r) => r.querySelector('.kv__key')?.textContent === l && r.querySelector('.kv__value')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.kv__row')].map((r) => `${r.querySelector('.kv__key')?.textContent}=${r.querySelector('.kv__value')?.textContent}`).join(' | '));
      throw new Error(`row "${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  /** Waits until the result text box holds exactly this text. */
  async function expectOutput(text) {
    try {
      await page.waitForFunction((v) => document.querySelector('.text-panels textarea[readonly]')?.value === v, text, { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => document.querySelector('.text-panels textarea[readonly]')?.value);
      throw new Error(`result should be ${JSON.stringify(text)}; shown: ${JSON.stringify(now)}`);
    }
  }
  /** The cells of the result table, row by row (header first). */
  const tableCells = () => page.evaluate(() => [...document.querySelectorAll('.result-table tr')].map((tr) => [...tr.children].map((c) => c.textContent)));
  async function expectTableRow(index, cells) {
    try {
      await page.waitForFunction(([i, c]) => {
        const tr = document.querySelectorAll('.result-table tr')[i];
        return tr && JSON.stringify([...tr.children].map((x) => x.textContent)) === JSON.stringify(c);
      }, [index, cells], { timeout: 5000 });
    } catch {
      throw new Error(`table row ${index} should be ${JSON.stringify(cells)}; table: ${JSON.stringify((await tableCells()).slice(0, 6))}`);
    }
  }
  const alert = (title) => page.locator('.lc-alert__title', { hasText: title }).first().waitFor({ timeout: 5000 });
  const field = (label) => page.getByLabel(label, { exact: true });
  const input = () => field('Input');
  const radio = (name) => page.getByRole('radio', { name, exact: true });
  const toggle = (name) => page.getByRole('switch', { name, exact: true });

  await test('Extract Emails lists, de-duplicates and downloads addresses', async () => {
    await page.goto(`${base}/tools/extract-emails`);
    await input().fill('Write to Ana <ana@example.com>, BILLING@example.com or billing@example.com.\nPress: press@news.example.co.uk. Not: @locraft, name@localhost');
    await expectOutput('ana@example.com\nBILLING@example.com\npress@news.example.co.uk');
    await expectStat('Emails', '3');
    await expectStat('Duplicates removed', '1');
    await alert('Checked by format only');
    await toggle('Ignore upper and lower case').click();
    await expectStat('Emails', '4');
    await radio('Commas').click();
    await field('Order').selectOption('domain');
    await expectOutput('ana@example.com, BILLING@example.com, billing@example.com, press@news.example.co.uk');
    const file = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(file.name === 'emails.txt', file.name);
    assert(file.bytes.toString() === 'ana@example.com, BILLING@example.com, billing@example.com, press@news.example.co.uk', file.bytes.toString());
  });

  await test('Extract URLs trims punctuation, finds bare domains on request and keeps only domains', async () => {
    await page.goto(`${base}/tools/extract-urls`);
    await input().fill('See https://example.com/wiki/Foo_(bar)). Mirror: (https://www.mirror.org/x?a=1&amp;b=2), www.test.co.uk/page.\nAlso docs.example.dev/start and readme.md');
    await expectOutput('https://example.com/wiki/Foo_(bar)\nhttps://www.mirror.org/x?a=1&b=2\nwww.test.co.uk/page');
    await expectStat('Links', '3');
    await toggle('Include bare domains such as example.com').click();
    await expectOutput('https://example.com/wiki/Foo_(bar)\nhttps://www.mirror.org/x?a=1&b=2\nwww.test.co.uk/page\ndocs.example.dev/start');
    await alert('Bare domains are a best guess');
    await radio('Domains only').click();
    await expectOutput('example.com\nmirror.org\ntest.co.uk\ndocs.example.dev');
    await toggle('Drop www. from domains').click();
    await expectOutput('example.com\nwww.mirror.org\nwww.test.co.uk\ndocs.example.dev');
    // Links glued with a comma are two links; "it.It" is a missing space, not a domain.
    await radio('Full links').click();
    await input().fill('Lists: https://a.example.com/x,https://b.example.com/y (see https://c.example.com/z)and I like it.It works.');
    await expectOutput('https://a.example.com/x\nhttps://b.example.com/y\nhttps://c.example.com/z');
    await expectStat('Links', '3');
  });

  await test('Extract Numbers adds up a list in either decimal style and skips dates', async () => {
    await page.goto(`${base}/tools/extract-numbers`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Count', '6');
    await expectStat('Sum', '4,005.08');
    await expectStat('Smallest', '-120');
    await expectStat('Largest', '1,480.75');
    await expectRow('Median', '626.75');
    await alert('Some things were left out');
    await input().fill('Bezahlt: 1.250,50 € und 3.000 €, Rabatt -12,5 % am 14.03.2026');
    await radio('Comma (1.234,5)').click();
    await expectOutput('1250,50\n3000\n-12,5');
    await expectStat('Sum', '4.238');
    await field('Percentages').selectOption('skip');
    await radio('On one line').click();
    await expectOutput('1250,50; 3000');
    await expectRow('Exact sum', '4250,5');
  });

  await test('Extract Phone Numbers writes E.164 once a country is chosen', async () => {
    await page.goto(`${base}/tools/extract-phone-numbers`);
    await input().fill('Office +1 (415) 555-0123\nLondon 020 7946 0958, or +44 (0)20 7946 0958\nOrder 2026-01-15, IP 192.168.10.20');
    await expectOutput('+1 (415) 555-0123\n020 7946 0958\n+44 (0)20 7946 0958');
    await alert('Matched by pattern only');
    await field('Write as').selectOption('e164');
    await alert('1 number has no country code');
    await expectOutput('+14155550123\n02079460958\n+442079460958');
    await field('Default country').selectOption('GB');
    await expectOutput('+14155550123\n+442079460958');
    await expectStat('Duplicates removed', '1');
    // A US number without its area code cannot be completed, and two numbers either side of a full stop stay apart.
    await input().fill('Call 555-0123. 415 555 0199 also works.');
    await field('Default country').selectOption('US');
    await expectOutput('5550123\n+14155550199');
    await alert('1 number could not be written in E.164');
  });

  await test('Duplicate Word Finder and Repeated Phrase Finder show lines and tables', async () => {
    await page.goto(`${base}/tools/duplicate-word-finder`);
    await input().fill('The report is is ready.\nWe checked the the totals and the report.');
    await alert('2 repeated words');
    await expectRow('Line 1, column 12', 'The report is is ready.');
    await expectRow('Line 2, column 12', 'We checked the the totals and the report.');
    await expectTableRow(0, ['Rank', 'Word', 'Count', 'Share']);
    await expectTableRow(1, ['1', 'report', '2', '15.4%']);
    await toggle('Leave common words out of the table').click();
    await expectTableRow(1, ['1', 'the', '4', '30.8%']);

    await page.goto(`${base}/tools/repeated-phrase-finder`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectTableRow(0, ['Phrase', 'Words', 'Times']);
    await expectTableRow(1, ['at the end of the', '5', '3']);
    await expectStat('Most repeated', '3 times');
    await field('Seen at least').fill('3');
    await expectStat('Repeated phrases', '2');
    const file = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(file.name === 'repeated-phrases.tsv' && file.bytes.toString().startsWith('Phrase\tWords\tTimes\nat the end of the\t5\t3'), file.bytes.toString());
  });

  await test('Line Numbers adds numbers to an opened file and takes them off again', async () => {
    await page.goto(`${base}/tools/line-numbers`);
    await page.locator('.text-panels input[type=file]').setInputFiles({ name: 'steps.txt', mimeType: 'text/plain', buffer: Buffer.from('Mix\nBake\n\nServe\n') });
    await expectOutput('1. Mix\n2. Bake\n3.\n4. Serve\n');
    await toggle('Skip blank lines').click();
    await radio('With zeros').click();
    await field('Start at').fill('9');
    await expectOutput('09. Mix\n10. Bake\n\n11. Serve\n');
    await input().fill('  1  def f():\n  2      return 1\n 10  # done');
    await radio('Remove numbers').click();
    await expectOutput('def f():\n    return 1\n# done');
    await expectStat('Numbers removed', '3');
  });

  await test('Smart Quote Converter and Fancy Text to Plain Text clean up typography', async () => {
    await page.goto(`${base}/tools/smart-quote-converter`);
    await input().fill('“Smart” quotes – they’re neat… ‘really’ — yes');
    await expectOutput(`"Smart" quotes - they're neat... 'really' -- yes`);
    await expectStat('Quotes', '3');
    await expectStat('Apostrophes', '2');
    await radio('To curly (typographic)').click();
    await input().fill(`"Hello," she said -- it's the '90s... Use \`"code"\``);
    await expectOutput('“Hello,” she said — it’s the ’90s… Use `"code"`');
    await field('Quote marks').selectOption('de');
    await expectOutput('„Hello,“ she said — it’s the ’90s… Use `"code"`');

    await page.goto(`${base}/tools/fancy-text-to-plain-text`);
    await input().fill('𝐁𝐢𝐠 𝓢𝓪𝓵𝓮 🅽🅾🆆 ⓞⓝ ꜱᴍᴀʟʟ s̶o̶l̶d̶ café ™');
    await expectOutput('Big Sale NOW on small sold café ™');
    await expectRow('Styles found', 'Bold, Bold script, Negative squared, Circled, Small caps');
    await expectStat('Marks removed', '4');
  });

  await test('Text Redactor hides details, words and patterns, and keeps them out of the history', async () => {
    await page.goto(`${base}/tools/text-redactor`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectOutput("Hi, I'm Jane Doe ([REDACTED], [REDACTED]).\nPlease refund card [REDACTED] to IBAN [REDACTED].\nI logged in from [REDACTED] using [REDACTED].");
    await expectStat('Hidden', '6');
    await expectRow('By kind', '1 email address, 1 phone number, 1 card number, 1 IBAN, 1 IP address, 1 link');
    await alert('Check before sharing');
    await field('Replace with').selectOption('label');
    await field('Words to hide').fill('Jane Doe');
    await expectOutput("Hi, I'm [HIDDEN] ([EMAIL], [PHONE]).\nPlease refund card [CARD] to IBAN [IBAN].\nI logged in from [IP] using [URL].");
    await field('Replace with').selectOption('blocks');
    await expectOutput("Hi, I'm ████████ (████████████████████, ███████████████).\nPlease refund card ███████████████████ to IBAN ███████████████████████████.\nI logged in from ████████████ using ██████████████████████████████████████.");
    await field('Pattern to hide (regular expression)').fill('(oops');
    await alert('The pattern is not a valid regular expression');
    const history = await page.evaluate(() => localStorage.getItem('locraft-history') || '');
    assert(history.includes('text-redactor'), 'use recorded');
    assert(!history.includes('Jane') && !history.includes('oops'), `words kept in history: ${history}`);
  });

  await test('Line, Sentence and Paragraph counters report counts, rows and a table', async () => {
    await page.goto(`${base}/tools/line-counter`);
    await input().fill('name,city\nAna,Lisbon\n\n   \nChen Wei,Shanghai\n');
    await expectStat('Lines', '5');
    await expectStat('Non-empty', '3');
    await expectStat('Blank', '2');
    await expectRow('Longest line', 'Line 5, 17 characters');
    await expectRow('Line breaks', 'Unix (LF)');
    await toggle('Count lines with only spaces as blank').click();
    await expectStat('Blank', '1');

    await page.goto(`${base}/tools/sentence-counter`);
    await input().fill('Mr. Okafor opened the shop at 9 a.m. on Monday. It sold bread. Was it busy? Yes!');
    await expectStat('Sentences', '4');
    await expectStat('Words', '17');
    await expectStat('Words per sentence', '4.3');
    await expectRow('Longest sentence', '10 words: Mr. Okafor opened the shop at 9 a.m. on Monday.');
    await expectOutput('Mr. Okafor opened the shop at 9 a.m. on Monday.\nIt sold bread.\nWas it busy?\nYes!');
    await alert('Scores are estimates');

    await page.goto(`${base}/tools/paragraph-counter`);
    await input().fill('First paragraph. Two sentences.\n\nSecond one has five words.\n\nThird');
    await expectStat('Paragraphs', '3');
    await expectTableRow(0, ['#', 'Words', 'Sentences', 'Characters', 'Starts with']);
    await expectTableRow(1, ['1', '4', '2', '31', 'First paragraph. Two sentences.']);
    await expectRow('Shortest paragraph', 'Paragraph 3, 1 word');
    await radio('Every line break').click();
    await expectStat('Paragraphs', '3');
  });
}
