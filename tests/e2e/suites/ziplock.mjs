// ZIP Password Protector, and locked ZIPs in ZIP Extractor. Every locked ZIP is opened again in
// Node with zip.js, and the extractor gets ZIPs locked here, so both directions are checked.
import { zipSync } from 'fflate';

export default async function ziplockSuite(t) {
  const { test, assert, page, base, download, downloadNamed, uploadAndRun } = t;
  const zipjs = await import('@zip.js/zip.js');
  zipjs.configure({ useWebWorkers: false });

  const PASSWORD = 'Plum-tree 42!';
  const WRONG = 'plum-tree 42';
  const text = (name, body) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });
  const notes = text('notes.txt', 'Meet at the north gate at nine.');
  const plan = text('plan.txt', 'Step one: pack.\nStep two: leave early.\n'.repeat(40));
  const asZip = (name, bytes) => ({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });

  /** Reads every entry of a ZIP with zip.js: names, whether each is locked, and the text inside. */
  async function openZip(bytes, password) {
    const reader = new zipjs.ZipReader(new zipjs.Uint8ArrayReader(new Uint8Array(bytes)));
    try {
      const entries = await reader.getEntries();
      const out = [];
      for (const e of entries) out.push({ name: e.filename, encrypted: e.encrypted, zipCrypto: e.zipCrypto, aesStrength: e.extraFieldAES?.strength, text: await e.getData(new zipjs.TextWriter(), { password }) });
      return out;
    } finally { await reader.close(); }
  }
  async function lockInNode(files, { password = PASSWORD, zipCrypto = false } = {}) {
    const writer = new zipjs.ZipWriter(new zipjs.Uint8ArrayWriter(), { password, zipCrypto });
    for (const [name, body] of files) await writer.add(name, new zipjs.TextReader(body));
    return writer.close();
  }

  async function lockOnPage(method) {
    // Without a password the run stops and says what is missing.
    await uploadAndRun(page, 'zip-password-protector', [notes, plan], /Lock 2 files/);
    await page.getByText('Type a password to lock the files with.').waitFor({ timeout: 10000 });
    await page.locator('#opt-password').fill(PASSWORD);
    if (method === 'ZipCrypto') await page.getByRole('radio', { name: 'ZipCrypto' }).click();
    await page.getByRole('button', { name: 'Lock 2 files' }).first().click();
    await page.getByText('locked-files.zip is ready').waitFor({ timeout: 15000 });
    return downloadNamed(page, 'locked-files.zip');
  }

  for (const method of ['AES-256', 'ZipCrypto']) {
    await test(`ZIP Password Protector locks two files with ${method}`, async () => {
      const zip = await lockOnPage(method);
      const opened = await openZip(zip.bytes, PASSWORD);
      assert(opened.map((e) => e.name).join(',') === 'notes.txt,plan.txt', opened.map((e) => e.name).join(','));
      assert(opened.every((e) => e.encrypted), 'every entry is encrypted');
      assert(opened.every((e) => e.zipCrypto === (method === 'ZipCrypto')), `wrong kind of lock: ${opened.map((e) => e.zipCrypto)}`);
      if (method === 'AES-256') assert(opened.every((e) => e.aesStrength === 3), `AES key size: ${opened.map((e) => e.aesStrength)}`);
      assert(opened[0].text === notes.buffer.toString() && opened[1].text === plan.buffer.toString(), 'contents differ');
      // A wrong password fails at the quick check, or (rarely, by chance) when the data is checked.
      let refused = '';
      try { await openZip(zip.bytes, WRONG); } catch (e) { refused = e.message || 'failed'; }
      assert(refused, 'a wrong password should fail, but the ZIP opened');
      let locked = '';
      try { await openZip(zip.bytes, undefined); } catch (e) { locked = e.message; }
      assert(locked === zipjs.ERR_ENCRYPTED, `no password should fail (${locked || 'it opened'})`);
    });
  }

  await test('ZIP Password Protector names one file after it and hides the password', async () => {
    await page.goto(`${base}/tools/zip-password-protector`);
    const box = page.locator('#opt-password');
    assert(await box.getAttribute('type') === 'password', 'hidden while typing');
    assert(await box.getAttribute('autocomplete') === 'new-password', `autocomplete ${await box.getAttribute('autocomplete')}`);
    await box.fill(PASSWORD);
    await page.getByRole('button', { name: 'Show password' }).click();
    assert(await box.getAttribute('type') === 'text', 'shown after the button');
    await page.getByRole('button', { name: 'Hide password' }).click();
    assert(await box.getAttribute('type') === 'password', 'hidden again');
    await page.locator('[data-testid="file-input"]').setInputFiles([notes]);
    await page.getByRole('button', { name: 'Lock 1 file' }).first().click();
    await page.getByText('notes.zip is ready').waitFor({ timeout: 15000 });
    const zip = await downloadNamed(page, 'notes.zip');
    const [entry] = await openZip(zip.bytes, PASSWORD);
    assert(entry.name === 'notes.txt' && entry.encrypted && entry.text === notes.buffer.toString(), JSON.stringify(entry));
  });

  const resultNames = () => page.locator('.result-list .lc-file__name').allTextContents();
  const resultText = async (name) => (await download(page, () => page.locator('.result-list .lc-file').filter({ hasText: name }).getByRole('button', { name: 'Download' }).click())).bytes.toString();

  for (const [kind, zipCrypto] of [['AES', false], ['ZipCrypto', true]]) {
    await test(`ZIP Extractor opens a locked ZIP (${kind}) only with the right password`, async () => {
      const locked = asZip('locked.zip', await lockInNode([['docs/inside.txt', 'inside a folder'], ['top.txt', 'at the top']], { zipCrypto }));
      await uploadAndRun(page, 'zip-extractor', [locked], /Extract 1 archive/);
      await page.locator('[data-status="error"]').waitFor({ timeout: 15000 });
      const noPassword = await page.locator('.lc-file__error').textContent();
      assert(noPassword.includes('This ZIP is locked. Type its password, then try again.'), noPassword);
      assert(await page.locator('#opt-password').getAttribute('autocomplete') === 'off', 'the extractor does not offer saved passwords');

      await page.locator('#opt-password').fill(WRONG);
      await page.getByRole('button', { name: /Extract 1 archive/ }).first().click();
      await page.locator('.lc-file__error', { hasText: 'The password is wrong' }).waitFor({ timeout: 15000 });

      await page.locator('#opt-password').fill(PASSWORD);
      await page.getByRole('button', { name: /Extract 1 archive/ }).first().click();
      await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 15000 });
      const names = await resultNames();
      assert(names.sort().join(',') === 'docs/inside.txt,top.txt', names.join(','));
      assert(await resultText('inside.txt') === 'inside a folder', 'folder file contents');
      assert(await resultText('top.txt') === 'at the top', 'top file contents');
    });
  }

  await test('ZIP Extractor still opens an ordinary ZIP, with or without a password typed', async () => {
    const plain = asZip('plain.zip', zipSync({ 'a.txt': new TextEncoder().encode('plain a'), 'sub/b.txt': new TextEncoder().encode('plain b') }));
    await uploadAndRun(page, 'zip-extractor', [plain], /Extract 1 archive/);
    await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 15000 });
    assert((await resultNames()).sort().join(',') === 'a.txt,sub/b.txt', (await resultNames()).join(','));
    assert(await resultText('b.txt') === 'plain b', 'contents');
    await page.goto(`${base}/tools/zip-extractor`);
    await page.locator('#opt-password').fill(PASSWORD);
    await page.locator('[data-testid="file-input"]').setInputFiles([plain]);
    await page.getByRole('button', { name: /Extract 1 archive/ }).first().click();
    await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 15000 });
    assert(await resultText('a.txt') === 'plain a', 'contents with a password typed');
  });

  await test('no password is kept in this browser', async () => {
    const stored = await page.evaluate(() => {
      const all = (s) => Array.from({ length: s.length }, (_, i) => s.key(i)).map((k) => `${k}=${s.getItem(k)}`).join('\n');
      return { local: all(localStorage), session: all(sessionStorage) };
    });
    for (const secret of [PASSWORD, WRONG]) {
      assert(!stored.local.includes(secret), `localStorage holds a password: ${stored.local.slice(0, 300)}`);
      assert(!stored.session.includes(secret), 'sessionStorage holds a password');
    }
    // The run was recorded, so the check above is not empty: the settings are there, the password is not.
    const history = JSON.parse(await page.evaluate(() => localStorage.getItem('locraft-history') || '[]'));
    const lock = history.find((e) => e.slug === 'zip-password-protector');
    assert(lock && lock.options && lock.options.method && !('password' in lock.options), JSON.stringify(lock));
    const extract = history.find((e) => e.slug === 'zip-extractor');
    assert(extract && !('password' in (extract.options ?? {})), JSON.stringify(extract));
  });
}
