// Milestone 3: RAR and 7Z extraction, text comparison, JSON viewer and code formatters.
// The RAR and 7Z files are written byte by byte here (stored, uncompressed), so the tests need no archiver.

function crc32(buf) {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A RAR 4 archive with files stored without compression. */
export function makeRar(files) {
  const block = (type, flags, body) => {
    const head = Buffer.alloc(7 + body.length);
    head.writeUInt8(type, 2); head.writeUInt16LE(flags, 3); head.writeUInt16LE(head.length, 5);
    body.copy(head, 7);
    head.writeUInt16LE(crc32(head.subarray(2)) & 0xffff, 0);
    return head;
  };
  const parts = [Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]), block(0x73, 0, Buffer.alloc(6))];
  for (const [name, text] of files) {
    const data = Buffer.from(text);
    const nameBytes = Buffer.from(name);
    const body = Buffer.alloc(25 + nameBytes.length);
    body.writeUInt32LE(data.length, 0); body.writeUInt32LE(data.length, 4);
    body.writeUInt8(3, 8); // created on Unix
    body.writeUInt32LE(crc32(data), 9);
    body.writeUInt32LE(0x5b8a6000, 13); // a DOS timestamp in 2025
    body.writeUInt8(20, 17); body.writeUInt8(0x30, 18); // version 2.0, stored
    body.writeUInt16LE(nameBytes.length, 19);
    body.writeUInt32LE(0o100644 << 0, 21);
    nameBytes.copy(body, 25);
    parts.push(block(0x74, 0x8000, body), data);
  }
  parts.push(block(0x7b, 0x4000, Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/** A 7z archive whose files are stored with the "Copy" method. */
export function make7z(files) {
  const datas = files.map(([, text]) => Buffer.from(text));
  const packed = Buffer.concat(datas);
  const num = (n) => { if (n < 0x80) return [n]; if (n < 0x4000) return [0x80 | (n >> 8), n & 0xff]; throw new Error('too big for this tiny writer'); };
  const names = Buffer.concat(files.map(([name]) => Buffer.from(`${name}\0`, 'utf16le')));
  const header = Buffer.from([
    0x01, // Header
    0x04, // MainStreamsInfo
    0x06, ...num(0), ...num(1), 0x09, ...num(packed.length), 0x00, // PackInfo: one stream at 0
    0x07, 0x0b, ...num(1), 0x00, ...num(1), 0x01, 0x00, // UnpackInfo: one folder, one coder, Copy (id 00)
    0x0c, ...num(packed.length), 0x00,
    0x08, 0x0d, ...num(files.length), 0x09, ...datas.slice(0, -1).flatMap((d) => num(d.length)), 0x0a, 0x01, ...datas.flatMap((d) => { const b = Buffer.alloc(4); b.writeUInt32LE(crc32(d)); return [...b]; }), 0x00, // SubStreamsInfo
    0x00,
    0x05, ...num(files.length), // FilesInfo
    0x11, ...num(names.length + 1), 0x00, ...names,
    0x00,
    0x00,
  ]);
  const start = Buffer.alloc(32);
  Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0x00, 0x04]).copy(start);
  start.writeBigUInt64LE(BigInt(packed.length), 12);
  start.writeBigUInt64LE(BigInt(header.length), 20);
  start.writeUInt32LE(crc32(header), 28);
  start.writeUInt32LE(crc32(start.subarray(12, 32)), 8);
  return Buffer.concat([start, packed, header]);
}

export default async function moreSuite(t) {
  const { test, assert, page, base, download } = t;
  const outputText = () => page.locator('.text-panels textarea[readonly]').inputValue();
  async function textTool(slug, input) {
    await page.goto(`${base}/tools/${slug}`);
    await page.locator('.text-panels textarea').first().fill(input);
  }

  for (const [slug, label, make, ext] of [['rar-extractor', 'RAR', makeRar, 'rar'], ['7z-extractor', '7Z', make7z, '7z']]) {
    await test(`${label} Extractor opens an archive with folders`, async () => {
      const archive = make([['docs/hello.txt', `hello from ${ext}`], ['two.txt', 'second file']]);
      await page.goto(`${base}/tools/${slug}`);
      await page.locator('[data-testid="file-input"]').setInputFiles([{ name: `sample.${ext}`, mimeType: 'application/octet-stream', buffer: archive }]);
      await page.getByRole('button', { name: /Extract 1 archive/ }).first().click();
      await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 30000 });
      const names = await page.locator('.result-list .lc-file__name').allTextContents();
      assert(names.includes('docs/hello.txt') && names.includes('two.txt'), names.join(', '));
      const out = await download(page, () => page.locator('.result-list .lc-file').filter({ hasText: 'hello.txt' }).getByRole('button', { name: 'Download' }).click());
      assert(out.bytes.toString() === `hello from ${ext}`, out.bytes.toString());
    });
  }

  await test('Text Comparison Tool marks added and removed words', async () => {
    await page.goto(`${base}/tools/text-comparison-tool`);
    const boxes = page.locator('.text-panels textarea:not([readonly])');
    await boxes.nth(0).fill('The quick brown fox');
    await boxes.nth(1).fill('The quick red fox jumps');
    await page.locator('.diff ins').first().waitFor();
    const ins = await page.locator('.diff ins').allTextContents();
    const del = await page.locator('.diff del').allTextContents();
    assert(ins.join('').includes('red') && ins.join('').includes('jumps') && del.join('').includes('brown'), `+${ins} -${del}`);
  });

  await test('JSON Viewer shows a tree and explains errors', async () => {
    await textTool('json-viewer', '{"user":{"name":"Ada","langs":["en","fr"]},"active":true}');
    await page.locator('.tree').waitFor();
    assert((await page.locator('.tree').textContent()).includes('"Ada"'), 'tree shows values');
    await page.locator('.text-panels textarea').first().fill('{"a": 1,, }');
    await page.locator('.lc-alert').filter({ hasText: 'Invalid JSON' }).waitFor();
  });

  await test('HTML Formatter, CSS Minifier, JavaScript Minifier and SQL Formatter', async () => {
    await textTool('html-formatter', '<div><p>Hi <b>there</b></p><ul><li>One</li></ul></div>');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('\n  <p>'));
    await textTool('css-minifier', '.a {\n  color: #ffffff;\n  margin: 0px;\n}\n.b { color: #ffffff; }');
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value || '').length > 0);
    const css = await outputText();
    assert(!css.includes(' ') && css.includes('color:#fff') && css.includes('margin:0') && css.length < 40, css);
    await textTool('javascript-minifier', 'function add(first, second) {\n  return first + second;\n}\nconsole.log(add(1, 2));');
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value || '').length > 0);
    const js = await outputText();
    assert(js.length < 60 && js.includes('console.log'), js);
    await textTool('sql-formatter', 'select a, b from t where x = 1 order by a');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.startsWith('SELECT'));
    const sql = await outputText();
    assert(sql.includes('\nFROM\n') && sql.includes('ORDER BY'), sql);
  });

  await test('404 page shows the empty drawer, and a folder answers the pointer', async () => {
    await page.goto(`${base}/no-such-tool`);
    const stage = page.locator('[data-figure-stage][data-hairline="drawer"] svg');
    await stage.locator('path').first().waitFor();
    assert((await page.locator('[data-figure-read]').textContent()) === '', 'quiet at rest');
    const box = await page.locator('[data-figure-stage]').boundingBox();
    await page.mouse.move(box.x + (box.width * 211) / 400, box.y + (box.height * 148) / 320);
    await page.waitForFunction(() => document.querySelector('[data-figure-read]')?.textContent === 'folder 3 · 0');
    assert(await page.locator('[data-figure-stage] .hi').count() >= 1, 'the lifted folder is the bright mark');
  });

  await test('History records a use, shows it on the home page and repeats its settings', async () => {
    const { png } = t;
    await page.goto(`${base}/tools/png-to-jpg`);
    await page.evaluate(() => localStorage.removeItem('locraft-history'));
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    await page.locator('#opt-quality').fill('60');
    await page.getByRole('button', { name: /Convert 1 file/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
    await page.goto(`${base}/`);
    await page.locator('.recent__link', { hasText: 'PNG to JPG' }).waitFor();
    await page.goto(`${base}/history`);
    const row = page.locator('.history__row').first();
    await row.waitFor();
    const text = await row.textContent();
    assert(text.includes('PNG to JPG') && text.includes('1 file') && text.includes('quality 60'), text);
    assert(!JSON.stringify(await page.evaluate(() => localStorage.getItem('locraft-history'))).includes('photo.png'), 'no file names stored');
    await row.getByRole('link', { name: 'Use again' }).click();
    await page.waitForFunction(() => document.querySelector('#opt-quality')?.value === '60');
    await page.goto(`${base}/history`);
    await page.getByRole('button', { name: 'Clear history' }).click();
    await page.locator('.history .empty').waitFor();
  });

  await test('Locraft installs as an app and opens saved tools offline', async () => {
    const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
    assert(manifest.display === 'standalone' && manifest.icons.length === 3, 'manifest');
    for (const icon of manifest.icons) assert((await fetch(base + icon.src)).ok, icon.src);
    await page.goto(`${base}/tools/json-formatter`);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload(); // now the service worker controls the page and keeps a copy
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('locraft-pages-')));
    // A page that is certainly not saved yet (earlier tests or prefetching may have saved others).
    await page.evaluate(async () => { for (const k of await caches.keys()) await (await caches.open(k)).delete('/privacy'); });
    const ctx = page.context();
    await ctx.setOffline(true);
    try {
      await page.reload();
      await page.getByRole('heading', { name: 'JSON Formatter' }).waitFor({ timeout: 10000 });
      await page.locator('.text-panels textarea').first().fill('{"works":"offline"}');
      await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('"works": "offline"'));
      await page.goto(`${base}/privacy`);
      await page.getByRole('heading', { name: "You're offline" }).waitFor({ timeout: 10000 });
      await page.locator('[data-offline-list] a', { hasText: 'Json formatter' }).waitFor();
    } finally {
      await ctx.setOffline(false);
    }
  });
}
