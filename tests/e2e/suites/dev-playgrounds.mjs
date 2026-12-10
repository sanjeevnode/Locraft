// Batch dev-playgrounds: the HTML and JavaScript playgrounds (sandboxed preview, console, loop guard, Stop),
// the Hex Viewer, HTML Minifier, File to Base64 and Base64 to File.
export default async function devPlaygrounds(t) {
  const { test, assert, page, base, download, browser, errors } = t;

  /** The console lines as text (each starts with its level for screen readers, such as "Log: "). */
  const lines = (p = page) => p.evaluate(() => [...document.querySelectorAll('.dp-entry')].map((e) => e.textContent));
  async function expectLine(match, p = page, timeout = 8000) {
    try {
      await p.waitForFunction((m) => [...document.querySelectorAll('.dp-entry')].some((e) => e.textContent.includes(m)), match, { timeout });
    } catch {
      throw new Error(`console should show "${match}"; shows: ${JSON.stringify(await lines(p))}`);
    }
  }
  const status = (p = page) => p.locator('[role="status"].dp-status').first();
  const code = (label, p = page) => p.getByLabel(label, { exact: true });
  /** Blocked requests are logged by the browser itself as errors; the tests that cause them on purpose remove them. */
  const forgetBlocked = (from) => { for (let i = errors.length - 1; i >= from; i--) if (/Content Security Policy|example\.com/.test(errors[i])) errors.splice(i, 1); };

  await test('HTML Playground previews the page live, in a sandbox, with its console', async () => {
    await page.goto(`${base}/tools/html-playground`);
    const frame = page.frameLocator('.dp-preview iframe');
    await frame.locator('h1').getByText('Hello, playground').waitFor({ timeout: 8000 });
    assert(await page.locator('.dp-preview iframe').getAttribute('sandbox') === 'allow-scripts', 'sandboxed without same-origin');
    await frame.locator('#count').click();
    await frame.locator('#count').click();
    await expectLine('Clicks so far:2');
    assert((await frame.locator('#count').textContent()) === 'Clicked 2 times', 'the page script ran');

    // Typing updates the preview after a short pause; errors point at the pane and line.
    await code('HTML').fill('<p id="out">Ready</p>');
    await code('CSS').fill('#out { color: rgb(200, 0, 0); }');
    await code('JavaScript').fill('document.getElementById("out").textContent = "Changed";\nconsole.log({ a: 1, list: [1, 2] });\nnull.x;');
    await frame.locator('#out').getByText('Changed').waitFor({ timeout: 8000 });
    assert(await frame.locator('#out').evaluate((el) => getComputedStyle(el).color) === 'rgb(200, 0, 0)', 'CSS applied');
    await expectLine('{a: 1, list: [1, 2]}');
    await expectLine('JavaScript line 3');
    assert((await page.locator('.dp-badge--bad').textContent()) === '1 error', 'error count');

    // The sandbox cannot reach this page, its storage or other sites.
    const before = errors.length;
    await code('JavaScript').fill('try { parent.document.title } catch (e) { console.log("parent blocked:", e.name) }\ntry { localStorage.length } catch (e) { console.log("storage blocked:", e.name) }\nfetch("https://example.com/x").catch(() => console.log("network blocked"))');
    await expectLine('parent blocked:SecurityError');
    await expectLine('storage blocked:SecurityError');
    await expectLine('network blocked');
    await expectLine('Blocked https://example.com/x');
    await page.waitForTimeout(300);
    forgetBlocked(before);
  });

  await test('HTML Playground stops endless loops, runs on demand and downloads one file', async () => {
    await page.goto(`${base}/tools/html-playground`);
    await page.frameLocator('.dp-preview iframe').locator('h1').waitFor({ timeout: 8000 });
    await code('JavaScript').fill('let i = 0;\nwhile (true) { i++ }\n');
    await page.waitForFunction(() => document.querySelector('.dp-status')?.textContent?.startsWith('Stopped: the code ran too long'), null, { timeout: 15000 });
    await expectLine('Stopped: the code ran for over 3 seconds');
    await expectLine('JavaScript line 2');

    // Auto-run off: changes wait for Run (or Ctrl+Enter).
    await page.getByRole('switch', { name: 'Auto-run' }).click();
    await code('JavaScript').fill('console.log("manual run")');
    await status().getByText('Changes not run yet. Press Run.').waitFor();
    await page.waitForTimeout(900);
    assert(!(await lines()).some((l) => l.includes('manual run')), 'did not run on its own');
    await code('JavaScript').press('Control+Enter');
    await expectLine('manual run');
    await status().getByText('Up to date').waitFor();

    await page.getByRole('radio', { name: 'Stacked' }).click();
    assert(await page.locator('.dp--stacked').count() === 1, 'stacked layout');
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    const html = file.bytes.toString();
    assert(file.name === 'playground.html', file.name);
    assert(html.startsWith('<!DOCTYPE html>') && html.includes('<h1>Hello, playground</h1>') && html.includes('console.log("manual run")') && !html.includes('__lc'), html.slice(0, 300));

    // Start over brings the example back, with Undo.
    await page.getByRole('button', { name: 'Start over' }).click();
    assert((await code('JavaScript').inputValue()).includes('Clicks so far'), 'example back');
    await page.getByRole('button', { name: 'Undo' }).click();
    assert((await code('JavaScript').inputValue()) === 'console.log("manual run")', 'undone');
  });

  await test('JavaScript Playground logs values, errors with lines and the run time', async () => {
    await page.goto(`${base}/tools/javascript-playground`);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expectLine('Hello from the sandbox');
    await expectLine('{name: "JavaScript Playground", private: true, tags: ["sandbox", "console"]}');
    await expectLine('Array(3) [1, 4, 9]');
    await expectLine('Warning: A warning looks like this');
    assert(await page.locator('.dp-table td').first().textContent() === 'Ada', 'console.table as a table');
    await status().getByText(/^Finished in/).waitFor();
    // Objects open up to show their properties.
    const tree = page.locator('.dp-tree').filter({ hasText: 'JavaScript Playground' }).first();
    await tree.locator('summary').click();
    await tree.locator('.dp-tree__row').filter({ hasText: 'private:' }).getByText('true').waitFor();

    await page.getByLabel('Example', { exact: true }).selectOption('errors');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expectLine('12.5');
    await expectLine('Error: Not a price: twelve');
    await expectLine('JavaScript line 4');
    assert(!(await lines()).some((l) => l.includes('Hello from the sandbox')), 'each run starts with a clean console');

    // Picking an example can be undone.
    await page.getByLabel('Example', { exact: true }).selectOption('classes');
    assert((await code('JavaScript').inputValue()).startsWith('class Task'), 'example loaded');
    await page.getByRole('button', { name: 'Undo' }).click();
    assert((await code('JavaScript').inputValue()).includes('parsePrice'), 'undo brings the code back');

    // Typing and Ctrl+Enter, with a syntax error.
    await code('JavaScript').fill('const ok = 1;\nconst = 2;');
    await code('JavaScript').press('Control+Enter');
    await expectLine('SyntaxError');
    await expectLine('JavaScript line 2');

    // The sandbox: no storage, no eval, no access to this page.
    const from = errors.length;
    await code('JavaScript').fill([
      'try { localStorage.setItem("a", "b"); console.log("storage open") } catch (e) { console.log("storage " + e.name) }',
      'try { eval("1 + 1"); console.log("eval open") } catch (e) { console.log("eval " + e.name) }',
      'try { console.log("parent open", parent.document.title) } catch (e) { console.log("parent " + e.name) }',
    ].join('\n'));
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expectLine('storage SecurityError');
    await expectLine('eval EvalError');
    await expectLine('parent SecurityError');
    await expectLine('Blocked eval. Running code from text');
    assert(!(await lines()).some((l) => / open/.test(l)), 'nothing escaped the sandbox');
    forgetBlocked(from);
  });

  await test('JavaScript Playground: Stop ends timers, and the guard ends endless loops', async () => {
    await page.goto(`${base}/tools/javascript-playground`);
    await page.getByLabel('Example', { exact: true }).selectOption('ticks');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expectLine('Tick 2');
    await status().getByText('1 timer is still waiting').waitFor();
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await status().getByText('Stopped.', { exact: true }).waitFor();
    const count = (await lines()).length;
    await page.waitForTimeout(1000);
    assert((await lines()).length === count && await page.locator('.dp-console iframe').count() === 0, 'nothing runs after Stop');

    await page.getByLabel('Example', { exact: true }).selectOption('loop');
    const t0 = Date.now();
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.dp-status')?.textContent?.startsWith('Stopped: the code ran too long'), null, { timeout: 15000 });
    assert(Date.now() - t0 < 12000, `guard took ${Date.now() - t0} ms`);
    await expectLine('JavaScript line 4');

    // Promises and timers finish on their own.
    await page.getByLabel('Example', { exact: true }).selectOption('async');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expectLine('All done:Array(3) [10, 20, 30]');
    await status().getByText(/^Finished in/).waitFor();
  });

  await test('HTML Minifier collapses spaces, strips comments and minifies inline code', async () => {
    await page.goto(`${base}/tools/html-minifier`);
    const input = page.locator('.text-panels textarea').first();
    const output = page.locator('.text-panels textarea[readonly]');
    await input.fill('<div>\n  <!-- a note -->\n  <p class="  lead   big ">Hello   <b>world</b></p>\n  <pre>  keep   this </pre>\n  <input type="text" value="">\n  <style> p { color: #ff0000; } </style>\n</div>');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.startsWith('<div>'), null, { timeout: 8000 });
    assert(await output.inputValue() === '<div><p class="lead big">Hello <b>world</b></p><pre>  keep   this </pre><input type="text" value=""> <style>p{color:red}</style></div>', await output.inputValue());
    await page.getByRole('switch', { name: 'Remove optional quotes' }).click();
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('<input type=text value>'), null, { timeout: 8000 });
    await page.getByRole('switch', { name: 'Remove comments' }).click();
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('<!-- a note -->'), null, { timeout: 8000 });
    assert((await page.locator('.stat dt').allTextContents()).join(',') === 'Before,After,Saved', 'size before and after');
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'minified.html' && file.bytes.toString() === await output.inputValue(), file.name);
    // Minified CSS in a style attribute that now holds double quotes is written with single quotes.
    await input.fill(`<p style="font-family: 'Open Sans', serif">a</p>`);
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value === `<p style='font-family:"Open Sans",serif'>a</p>`, null, { timeout: 8000 });
    await input.fill('<p>ok</p><script>let = ;</script>');
    await page.getByText('One part was left as it was').waitFor({ timeout: 8000 });
  });

  await test('File to Base64 gives Base64 and a data URL with copy buttons', async () => {
    await page.goto(`${base}/tools/file-to-base64`);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'hello.txt', mimeType: 'text/plain', buffer: Buffer.from('Hello, Locraft! ✓') });
    await page.getByRole('button', { name: 'Encode 1 file' }).click();
    const value = (k) => page.locator('.kv__row').filter({ has: page.locator('.kv__key', { hasText: new RegExp(`^${k}$`) }) }).locator('.kv__value');
    await value('Base64').waitFor({ timeout: 8000 });
    assert(await value('Base64').textContent() === 'SGVsbG8sIExvY3JhZnQhIOKckw==', await value('Base64').textContent());
    assert(await value('MIME type').textContent() === 'text/plain', 'type');
    await page.evaluate(() => { window.__copied = []; navigator.clipboard.writeText = async (s) => { window.__copied.push(s); }; });
    await page.getByRole('button', { name: 'Copy Data URL' }).click();
    assert((await page.evaluate(() => window.__copied))[0] === 'data:text/plain;base64,SGVsbG8sIExvY3JhZnQhIOKckw==', 'copies the data URL');

    // A long file shows a short preview but copies all of it; URL-safe works too.
    const data = Buffer.alloc(3000, 0xff);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'blob.bin', mimeType: '', buffer: data });
    await page.getByRole('radio', { name: 'URL-safe (- _)' }).click();
    await page.getByRole('button', { name: 'Encode 2 files' }).click();
    await page.locator('.inspect').nth(1).waitFor({ timeout: 8000 });
    await page.locator('.inspect').nth(1).getByRole('button', { name: 'Copy Base64', exact: true }).click();
    const copied = (await page.evaluate(() => window.__copied))[1];
    assert(copied === data.toString('base64url'), `full URL-safe text, ${copied.length} characters`);
    assert((await page.locator('.inspect').nth(1).locator('.kv__value').nth(3).textContent()).endsWith('…'), 'preview is cut');
  });

  await test('Base64 to File detects the type and downloads the bytes', async () => {
    await page.goto(`${base}/tools/base64-to-file`);
    const input = page.locator('.text-panels textarea').first();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/pT3sFwAAAABJRU5ErkJggg==', 'base64');
    await input.fill(`data:image/png;base64,${png.toString('base64').replace(/(.{20})/g, '$1\n')}`);
    await page.locator('.stat').filter({ hasText: 'PNG' }).waitFor({ timeout: 8000 });
    const file = await download(page, () => page.locator('.result-file').getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'decoded.png' && file.bytes.equals(png), file.name);
    await page.getByLabel('File name', { exact: true }).fill('pixel');
    await page.getByText('pixel.png').waitFor();

    await input.fill('JVBERi0xLjQK');
    await page.locator('.kv__row').filter({ hasText: 'MIME type' }).getByText('application/pdf').waitFor({ timeout: 8000 });
    await input.fill('SGVsbG8#');
    await page.getByText('Character 8 is “#”', { exact: false }).waitFor({ timeout: 8000 });
  });

  await test('Hex Viewer shows offsets, hex and text, finds bytes and reads numbers', async () => {
    await page.goto(`${base}/tools/hex-viewer`);
    const buf = Buffer.alloc(4096);
    for (let i = 0; i < 256; i++) buf[i] = i;
    buf.write('Hello Locraft', 1000);
    buf.writeUInt32LE(0xdeadbeef, 2000);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'sample.bin', mimeType: 'application/octet-stream', buffer: buf });
    const row = (n) => page.locator('.hx-row').nth(n);
    await row(0).waitFor({ timeout: 8000 });
    assert(await row(4).textContent() === '00000040404142434445464748494A4B4C4D4E4F@ABCDEFGHIJKLMNO', await row(4).textContent());
    assert((await page.locator('.bench__meta').textContent()).startsWith('4.0 KB (4,096 bytes)'), 'size shown');

    // Go to an offset, then move with the keyboard.
    await page.getByLabel('Go to offset', { exact: true }).fill('0x7d0');
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await page.locator('.hx-inspect__at').getByText('0x000007D0 (2,000)').waitFor();
    const value = (label) => page.locator('.hx-table tbody tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${label}$`) }) }).locator('td');
    assert(await value('UInt32').textContent() === '3735928559', await value('UInt32').textContent());
    await page.getByRole('radio', { name: 'Big endian' }).click();
    assert(await value('UInt32').textContent() === '4022250974', await value('UInt32').textContent());
    // The arrow keys move through the bytes while the grid has focus.
    await page.getByRole('region', { name: 'File bytes' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('.hx-inspect__at').getByText('0x000007D1 (2,001)').waitFor();
    await page.keyboard.press('ArrowDown');
    await page.locator('.hx-inspect__at').getByText('0x000007E1 (2,017)').waitFor();
    await page.keyboard.press('Control+End');
    await page.locator('.bench__foot').getByText('Offset 0x00000FFF (4,095) of 4,096 bytes').waitFor();

    // Text search ignores case unless asked; hex search takes ?? for any byte.
    await page.getByLabel('Find', { exact: true }).fill('locraft');
    await page.getByRole('button', { name: 'Find next' }).click();
    await page.getByText('Found at 0x000003EE (1,006), after going round from the other end.').waitFor({ timeout: 8000 });
    assert(await value('UTF-8').textContent() === '“L” U+004C', await value('UTF-8').textContent());
    assert(await page.locator('.hx-b.is-match').count() === 7, 'match highlighted');
    await page.getByRole('switch', { name: 'Match case' }).click();
    await page.getByRole('button', { name: 'Find next' }).click();
    await page.getByText('Not found in this file.').waitFor();
    await page.getByRole('radio', { name: 'Hex' }).click();
    await page.getByLabel('Find', { exact: true }).fill('EF ?? AD DE');
    await page.getByRole('button', { name: 'Find next' }).click();
    await page.getByText(/^Found at 0x000007D0/).waitFor({ timeout: 8000 });
    await page.getByLabel('Find', { exact: true }).fill('4G');
    await page.getByRole('button', { name: 'Find next' }).click();
    await page.getByText('“4G” is not a hex byte').waitFor();

    // Eight bytes a row, and clicking a byte selects it.
    await page.getByRole('radio', { name: '8', exact: true }).click();
    await page.locator('.hx-row').first().waitFor();
    await page.locator('.hx-b[data-o]').first().click();
    assert(/^0x[0-9A-F]{8} \(/.test(await page.locator('.hx-inspect__at').textContent()), 'clicked byte selected');
  });

  await test('Hex Viewer scrolls through a large file and searches all of it', async () => {
    await page.goto(`${base}/tools/hex-viewer`);
    const big = Buffer.alloc(48 * 1024 * 1024);
    big.write('NEEDLE', 40 * 1024 * 1024 + 3);
    big.write('END!', big.length - 4);
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: big });
    await page.locator('.hx-row').first().waitFor({ timeout: 15000 });
    await page.locator('.hx-scroll').focus();
    await page.keyboard.press('Control+End');
    await page.locator('.hx-row').filter({ hasText: 'END!' }).waitFor({ timeout: 8000 });
    await page.keyboard.press('Control+Home');
    await page.locator('.hx-row').first().getByText('00000000', { exact: true }).waitFor();
    await page.getByLabel('Find', { exact: true }).fill('NEEDLE');
    await page.getByRole('button', { name: 'Find next' }).click();
    await page.getByText('Found at 0x02800003 (41,943,043).').waitFor({ timeout: 20000 });
    await page.locator('.hx-row').filter({ hasText: 'NEEDLE' }).waitFor();
  });

  await test('the playgrounds and the Hex Viewer fit a phone screen', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    for (const path of ['/tools/html-playground', '/tools/javascript-playground', '/tools/hex-viewer']) {
      await phone.goto(`${base}${path}`);
      if (path.endsWith('hex-viewer')) {
        await phone.locator('[data-testid="file-input"]').setInputFiles({ name: 'a.bin', mimeType: 'application/octet-stream', buffer: Buffer.from('Hello, phone. '.repeat(40)) });
        await phone.locator('.hx-row').first().waitFor({ timeout: 8000 });
        assert((await phone.locator('.hx-row').first().locator('.hx-b').count()) === 8, '8 bytes a row on phones');
      } else {
        await phone.locator('.dp-code').first().waitFor({ timeout: 8000 });
      }
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 0, `${path} overflows by ${overflow}px`);
    }
    await phone.close();
  });
}
