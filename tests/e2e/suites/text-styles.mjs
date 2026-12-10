// Batch text-styles: Unicode style pages, the social counter, three Markdown text tools and the hands-on
// Markdown Editor (toolbar, shortcuts, the sanitised preview, downloads and the phone tabs).
export default async function textStyles(t) {
  const { test, assert, page, base, browser, download } = t;

  const input = (p = page) => p.locator('.text-panels textarea').first();
  const output = (p = page) => p.locator('.text-panels textarea[readonly]');
  const field = (label) => page.getByLabel(label, { exact: true });
  async function expectRow(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.kv__row')].some((r) => r.querySelector('.kv__key')?.textContent === l && r.querySelector('.kv__value')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.kv__row')].map((r) => `${r.querySelector('.kv__key')?.textContent}=${r.querySelector('.kv__value')?.textContent}`).join(' | '));
      throw new Error(`row "${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  async function expectStat(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  const outputIs = (value, p = page) => p.waitForFunction((v) => document.querySelector('.text-panels textarea[readonly]')?.value === v, value, { timeout: 5000 })
    .catch(async () => { throw new Error(`output should be ${JSON.stringify(value)}; is ${JSON.stringify(await output(p).inputValue().catch(() => null))}`); });
  /** The cells of the result table, row by row. */
  const tableRows = () => page.locator('.result-table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
  /**
   * The expected styled text, worked out from the Unicode chart (first capital, first small letter, first digit),
   * plus the letters the Mathematical Alphanumeric Symbols block leaves out ("holes").
   */
  const styled = (s, A, a, zero, holes = {}) => [...s].map((c) => holes[c]
    ?? (/[A-Z]/.test(c) ? String.fromCodePoint(A + c.charCodeAt(0) - 65)
      : /[a-z]/.test(c) ? String.fromCodePoint(a + c.charCodeAt(0) - 97)
        : zero && /\d/.test(c) ? String.fromCodePoint(zero + Number(c)) : c)).join('');
  const BOLD = [0x1d400, 0x1d41a, 0x1d7ce], SANS_BOLD = [0x1d5d4, 0x1d5ee, 0x1d7ec], SANS_ITALIC = [0x1d608, 0x1d622, 0];
  const BOLD_SCRIPT = [0x1d4d0, 0x1d4ea, 0x1d7ce], DOUBLE = [0x1d538, 0x1d552, 0x1d7d8];

  await test('Fancy Text Generator shows every style, using the right Unicode letters', async () => {
    await page.goto(`${base}/tools/fancy-text-generator`);
    await input().fill('Hello 2026');
    await expectRow('Bold', styled('Hello 2026', ...BOLD));
    // Script H, e and o are not in the maths block: they are U+210B, U+212F and U+2134 in Letterlike Symbols.
    await expectRow('Script', `ℋℯ${styled('ll', 0, 0x1d4b6)}ℴ 2026`);
    await expectRow('Double-struck', styled('Hello 2026', ...DOUBLE, { H: 'ℍ' }));
    await expectRow('Circled', 'Ⓗⓔⓛⓛⓞ ②⓪②⑥');
    await expectRow('Upside down', '9ᄅ0ᄅ oꞁꞁǝH');
    assert(await page.locator('.kv__row').count() === 30, `${await page.locator('.kv__row').count()} styles`);
    await page.getByText('Use styled letters sparingly').waitFor();
    assert((await output().inputValue()).split('\n')[0] === `Bold: ${styled('Hello 2026', ...BOLD)}`, 'all styles to copy at once');
    // Each row has its own copy button.
    assert(await page.getByRole('button', { name: 'Copy Sans bold italic' }).count() === 1, 'copy button per style');
  });

  await test('Bold, Italic and Cursive pages give the main style and its variants', async () => {
    await page.goto(`${base}/tools/bold-text-generator`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await outputIs(styled('Big news today', ...BOLD));
    await expectRow('Sans bold', styled('Big news today', ...SANS_BOLD));
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'bold-text.txt' && file.bytes.toString('utf8') === styled('Big news today', ...BOLD), `${file.name}: ${file.bytes}`);

    await page.goto(`${base}/tools/italic-text-generator`);
    await input().fill('the hills');
    // Italic h is U+210E, the Planck constant sign, because the block has a hole there.
    await outputIs(styled('the hills', 0x1d434, 0x1d44e, 0, { h: 'ℎ' }));
    await expectRow('Sans italic', styled('the hills', ...SANS_ITALIC));

    await page.goto(`${base}/tools/cursive-text-generator`);
    await input().fill('Café Bob');
    // The accent stays on the styled e; script B, e and o come from Letterlike Symbols.
    await outputIs(styled('Café Bob', 0x1d49c, 0x1d4b6, 0, { B: 'ℬ', e: 'ℯ', o: 'ℴ' }));
    await expectRow('Bold script', styled('Café Bob', ...BOLD_SCRIPT));
  });

  await test('Bubble, Small Caps, Strikethrough and Upside Down pages', async () => {
    await page.goto(`${base}/tools/bubble-text-generator`);
    await input().fill('Go 10');
    await outputIs('Ⓖⓞ ①⓪');
    // Filled and squared letters exist only as capitals.
    await expectRow('Negative circled', `${String.fromCodePoint(0x1f156, 0x1f15e)} ❶⓿`);
    await expectRow('Squared', `${String.fromCodePoint(0x1f136, 0x1f13e)} 10`);

    await page.goto(`${base}/tools/small-caps-text-generator`);
    await input().fill('Max Power');
    await outputIs('ᴍᴀx ᴘᴏᴡᴇʀ');
    await expectRow('Small caps, capitals kept', 'Mᴀx Pᴏᴡᴇʀ');
    await page.getByText('Some characters have no small caps form').waitFor();
    await page.getByText(/^x stays as typed/).waitFor();

    await page.goto(`${base}/tools/strikethrough-text-generator`);
    await input().fill('was 49');
    await outputIs('w̶a̶s̶ ̶4̶9̶');
    await page.getByRole('switch', { name: 'Strike through spaces too' }).click();
    await outputIs('w̶a̶s̶ 4̶9̶');
    await expectRow('Slashed', 'w̸a̸s̸ 4̸9̸');

    await page.goto(`${base}/tools/upside-down-text-generator`);
    await input().fill('Hello, world!\nLine 2');
    await outputIs('ᄅ ǝuᴉ⅂\n¡pꞁɹoʍ \'oꞁꞁǝH');
    await expectRow('Reversed', '!dlrow ,olleH\n2 eniL');
  });

  await test('Social Character Counter checks a post against each platform', async () => {
    await page.goto(`${base}/tools/social-character-counter`);
    await input().fill(`${'x'.repeat(290)} #one @two https://example.com 😀`);
    await expectStat('Characters', '322');
    await expectStat('Hashtags', '1');
    await expectStat('Mentions', '1');
    await expectRow('Link', 'https://example.com');
    await page.locator('.result-table').waitFor();
    assert((await page.locator('.result-table th').allTextContents()).join('|') === 'Platform|Left|Used|Limit', 'header');
    const rows = await tableRows();
    const x = rows.find((r) => r[0] === 'X (Twitter)');
    // 290 + 4 spaces + #one + @two, the link as 23 and the emoji as 2.
    assert(x?.join('|') === 'X (Twitter)|-47|327|280', `X row: ${x}`);
    assert(rows.find((r) => r[0] === 'Instagram caption')?.join('|') === 'Instagram caption|1,878|322|2,200', 'Instagram row');
    assert(rows.length === 10, `${rows.length} platforms`);
    await page.getByText('Too long for X (Twitter), Bluesky and YouTube title').waitFor();
    await page.getByText(/it is an approximation/).waitFor();
    await expectRow('Hashtags', '#one');
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'social-limits.tsv' && file.bytes.toString('utf8').split('\n')[1] === 'X (Twitter)\t-47\t327\t280', file.bytes.toString());
  });

  await test('Social Character Counter stays quick on a long dotted paste and still finds bare domains', async () => {
    await page.goto(`${base}/tools/social-character-counter`);
    // A run of dotted labels once took minutes to scan for links; now the count shows within seconds.
    await input().fill('a.'.repeat(150_000));
    await expectStat('Characters', '300,000');
    await input().fill('Menu at example.com/menu, mail hello@example.org #food 1️⃣');
    await expectRow('Link', 'example.com/menu');
    const rows = await tableRows();
    // 8 characters before the link and 31 after it as 1 each (the email is not a link), the link as 23 and the
    // keycap emoji as 2.
    const x = rows.find((r) => r[0] === 'X (Twitter)');
    assert(x?.[2] === String(8 + 23 + 31 + 2), `X row: ${x}`);
  });

  await test('Markdown TOC Generator makes GitHub anchors and inserts at the marker', async () => {
    await page.goto(`${base}/tools/markdown-toc-generator`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await outputIs('- [Install](#install)\n  - [With npm](#with-npm)\n  - [From source](#from-source)\n- [Usage](#usage)\n- [Usage](#usage-1)\n- [FAQ: what’s new in `v2`?](#faq-whats-new-in-v2)');
    await expectStat('Headings', '7');
    await field('To level').selectOption('2');
    await page.getByRole('radio', { name: 'Numbers' }).click();
    await outputIs('1. [Install](#install)\n2. [Usage](#usage)\n3. [Usage](#usage-1)\n4. [FAQ: what’s new in `v2`?](#faq-whats-new-in-v2)');
    await page.getByRole('switch', { name: 'Insert into the document' }).click();
    await page.getByText('Inserted under <!-- toc -->').waitFor();
    const doc = await output().inputValue();
    assert(doc.startsWith('# Project notes\n\n<!-- toc -->\n\n1. [Install](#install)\n') && doc.includes('<!-- tocstop -->\n\n## Install'), doc);
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'document.md' && file.bytes.toString('utf8') === doc, file.name);
  });

  await test('Markdown Link Extractor lists links with lines and flags broken ones', async () => {
    await page.goto(`${base}/tools/markdown-link-extractor`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await page.locator('.result-table').waitFor();
    assert((await page.locator('.result-table th').allTextContents()).join('|') === 'Text|URL|Kind|Line', 'header');
    const rows = await tableRows();
    assert(rows[0].join('|') === 'guide|https://example.com/guide|Link|3', rows[0].join('|'));
    assert(rows.some((r) => r.join('|') === 'API docs|https://example.com/api|Reference link|3'), 'reference link');
    assert(rows.some((r) => r.join('|') === 'Logo|images/logo.png|Image|5'), 'image');
    assert(rows.some((r) => r.join('|') === 'broken||Broken reference|9'), rows.map((r) => r.join('|')).join(' / '));
    await expectStat('Problems', '2');
    await page.getByText('2 problems found').waitFor();
    await page.getByText(/Line 9: #faq matches no heading in this document\./).waitFor();
    await page.getByText(/Defined but never used: \[old\] \(line 14\)/).waitFor();
    await page.getByRole('radio', { name: 'Images' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.result-table tbody tr').length === 1);
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'links.tsv' && file.bytes.toString('utf8') === 'Text\tURL\tKind\tLine\nLogo\timages/logo.png\tImage\t5', file.bytes.toString());
  });

  await test('Markdown Formatter tidies Markdown and leaves code and tables exactly as written', async () => {
    await page.goto(`${base}/tools/markdown-formatter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await page.getByText('Looks the same as before').waitFor();
    const out = await output().inputValue();
    assert(out.startsWith('# Project Title\n\nSome _emphasis_ and **strong** text,\\\nwith a line break.\n\n- one\n- two\n  - nested\n\n1. first\n2. second\n3. third\n\n---\n\n## Usage\n'), out);
    assert(out.includes('```js\nconst keep   = "exactly as written";\n```') && out.includes('| a   |   1 |'), 'code and table kept');
    await expectStat('Changes', '12');
    await page.getByText(/^Changed 2 headings, 3 bullets, 2 list numbers, 2 emphasis markers, 1 line break, 1 line with trailing spaces and 1 divider\./).waitFor();
    await field('Bullets').selectOption('*');
    await field('Line breaks').selectOption('spaces');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('* one\n* two\n  * nested') && document.querySelector('.text-panels textarea[readonly]')?.value.includes('text,  \nwith'));
    await page.getByRole('radio', { name: 'Wrap', exact: true }).click();
    await field('Wrap at').fill('40');
    await input().fill(`${'word '.repeat(40).trim()}\n`);
    await page.waitForFunction(() => {
      const v = document.querySelector('.text-panels textarea[readonly]')?.value ?? '';
      return v.startsWith('word word') && v.split('\n').length > 3 && v.split('\n').every((l) => l.length <= 40);
    });
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'formatted.md' && file.bytes.toString('utf8') === await output().inputValue(), `${file.name}: ${JSON.stringify(file.bytes.toString('utf8').slice(0, 80))}`);
  });

  await test('Markdown Editor formats with the toolbar and shortcuts, and keeps the preview safe', async () => {
    await page.goto(`${base}/tools/markdown-editor`);
    const editor = page.getByLabel('Markdown', { exact: true });
    const preview = page.locator('.mde__preview');
    await editor.fill('Hello world');
    // Select "world" and make it bold with the toolbar, then undo it with the keyboard like any typing.
    await editor.evaluate((el) => el.setSelectionRange(6, 11));
    await page.getByRole('button', { name: 'Bold', exact: true }).click();
    assert(await editor.inputValue() === 'Hello **world**', await editor.inputValue());
    await preview.locator('strong', { hasText: 'world' }).waitFor();
    await editor.press('Control+z');
    assert(await editor.inputValue() === 'Hello world', `undo: ${await editor.inputValue()}`);
    // The toolbar is one Tab stop: arrow keys move along it, and Enter uses the button.
    await page.getByRole('button', { name: 'Bold', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    assert(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Italic', 'arrow moves to Italic');
    assert(await page.locator('.mde__tool[tabindex="0"]').count() === 1, 'one tab stop');
    await page.keyboard.press('End');
    assert(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Quote', 'End moves to Quote');
    await editor.evaluate((el) => el.setSelectionRange(0, 5));
    await editor.press('Control+i');
    assert(await editor.inputValue() === '_Hello_ world', await editor.inputValue());
    await editor.press('Control+Alt+2');
    assert(await editor.inputValue() === '## _Hello_ world', await editor.inputValue());
    await preview.locator('h2 em', { hasText: 'Hello' }).waitFor();

    // Enter continues a list, and Enter on an empty item ends it.
    await editor.press('End');
    await editor.press('Enter');
    await editor.press('Enter');
    await editor.pressSequentially('- one');
    await editor.press('Enter');
    await editor.pressSequentially('two');
    await editor.press('Enter');
    await editor.press('Enter');
    await editor.pressSequentially('done');
    assert(await editor.inputValue() === '## _Hello_ world\n\n- one\n- two\ndone', JSON.stringify(await editor.inputValue()));

    // Nothing unsafe reaches the preview: scripts, frames, styles, handlers and javascript: links are removed.
    await editor.fill([
      '# Safe', '', '<script>window.__mdx = 1</script>', '<img src="x.png" alt="pic" onerror="window.__mdx = 2">', '',
      '[bad](javascript:window.__mdx=3) [ok](https://example.com) [jump](#safe)', '',
      '<iframe src="https://example.com"></iframe><style>body{display:none}</style>',
      '<a href="JaVaScRiPt:alert(1)" onclick="window.__mdx=4">x</a> <svg><script>window.__mdx=5</script></svg>', '',
      '<details open><summary>More</summary><p onmouseover="x()">Hidden</p></details>',
    ].join('\n'));
    await preview.locator('h1#md-safe').waitFor();
    const html = await preview.innerHTML();
    assert(!/<script|<iframe|<style|<svg|onerror|onclick|onmouseover|javascript:/i.test(html), html);
    assert(await preview.locator('a[href="https://example.com"][target="_blank"][rel="noopener noreferrer"]').count() === 1, 'safe link kept');
    assert(await preview.locator('a', { hasText: 'bad' }).evaluate((a) => !a.hasAttribute('href')), 'javascript: link has no href');
    assert(await preview.locator('img').count() === 0, 'images are not loaded');
    await preview.getByRole('img', { name: 'Image: pic' }).waitFor();
    await preview.locator('details[open] summary', { hasText: 'More' }).waitFor();
    await page.getByText('Images are not loaded').waitFor();
    assert(await page.evaluate(() => window.__mdx) === undefined, 'no script ran');
    await preview.getByRole('link', { name: 'jump' }).click();
    assert(page.url().endsWith('/tools/markdown-editor'), 'anchor links stay in the preview');

    // Downloads: the Markdown as typed, and a standalone HTML page with the same safe content.
    await editor.fill('# Trip Notes\n\n**Day one** <script>x()</script>\n\n![map](https://example.com/map.png)');
    const md = await download(page, () => page.getByRole('button', { name: 'Download .md' }).click());
    assert(md.name === 'trip-notes.md' && md.bytes.toString('utf8') === '# Trip Notes\n\n**Day one** <script>x()</script>\n\n![map](https://example.com/map.png)', md.name);
    const page2 = await download(page, () => page.getByRole('button', { name: 'Download HTML' }).click());
    const doc = page2.bytes.toString('utf8');
    assert(page2.name === 'trip-notes.html' && doc.startsWith('<!DOCTYPE html>') && doc.includes('<title>Trip Notes</title>'), page2.name);
    assert(doc.includes('<h1 id="trip-notes">Trip Notes</h1>') && doc.includes('<strong>Day one</strong>') && doc.includes('<img src="https://example.com/map.png" alt="map">') && !doc.includes('<script>x()'), doc);
    await page.getByText(/kept in this tab’s memory only/).waitFor();
  });

  await test('Markdown Editor uses Write and Preview tabs on a phone and fits the screen', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Transition was aborted|ViewTransition/.test(m.text())) problems.push(m.text()); });
    try {
      await p.goto(`${base}/tools/markdown-editor`);
      await p.getByRole('tab', { name: 'Write' }).waitFor();
      await p.getByRole('button', { name: 'Try an example' }).click();
      assert(!(await p.locator('.mde__preview').isVisible()), 'preview hidden on the Write tab');
      await p.getByRole('tab', { name: 'Preview' }).click();
      await p.locator('.mde__preview h1', { hasText: 'Trip notes' }).waitFor();
      assert(!(await p.getByLabel('Markdown', { exact: true }).isVisible()), 'editor hidden on the Preview tab');
      assert(await p.locator('.mde__preview input[type="checkbox"][disabled]').count() === 3, 'task boxes');
      // A toolbar button brings the editor back.
      await p.getByRole('button', { name: 'Quote' }).click();
      await p.getByLabel('Markdown', { exact: true }).waitFor();
      for (const slug of ['markdown-editor', 'fancy-text-generator', 'social-character-counter', 'markdown-link-extractor']) {
        if (slug !== 'markdown-editor') {
          await p.goto(`${base}/tools/${slug}`);
          await p.getByRole('button', { name: 'Try an example' }).click();
          await p.locator('.kv, .result-table, .text-panels textarea[readonly]').first().waitFor();
        }
        await p.waitForTimeout(150);
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(overflow <= 0, `${slug} overflows by ${overflow}px`);
      }
      assert(!problems.length, problems.join(' | '));
    } finally { await ctx.close(); }
  });
}
