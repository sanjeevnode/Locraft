// Milestone 4: find tools for a file, warnings for files a tool can't open, next steps, and the loading bar.
export default async function flowSuite(t) {
  const { test, assert, page, base, png, pdfFile, fixture } = t;

  await test('Clear all data removes every Locraft setting but keeps the stats switch', async () => {
    await page.goto(`${base}/history`);
    await page.evaluate(() => {
      for (const k of ['locraft-timer-sound', 'locraft-world-clock', 'locraft-business-sender', 'locraft-theme']) localStorage.setItem(k, '1');
      localStorage.setItem('locraft-stats', 'off');
      localStorage.setItem('other-site-key', 'kept');
    });
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Clear all data on this device' }).click();
    await page.getByText('Everything Locraft kept in this browser is removed').waitFor();
    const left = await page.evaluate(() => Object.keys(localStorage).sort());
    assert(JSON.stringify(left) === JSON.stringify(['locraft-stats', 'other-site-key']), `left: ${left}`);
    await page.evaluate(() => { localStorage.removeItem('locraft-stats'); localStorage.removeItem('other-site-key'); });
  });

  await test('File finder names a dropped file and opens the chosen tool with it', async () => {
    await page.goto(`${base}/`);
    await page.locator('[data-testid="finder-input"]').setInputFiles([png]);
    const panel = page.locator('.finder');
    await panel.waitFor();
    assert((await panel.locator('h2').textContent()) === 'PNG image', 'detected as PNG');
    assert(await panel.getByRole('button', { name: 'JPG', exact: true }).count() === 1, 'convert-to chips');
    await panel.locator('.finder__tool', { hasText: 'PNG to JPG' }).first().click();
    await page.waitForURL(/\/tools\/png-to-jpg$/);
    await page.locator('.lc-file', { hasText: 'photo.png' }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /Convert 1 file/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  });

  await test('A tool warns at once about a file it cannot open, and offers tools that can', async () => {
    await page.goto(`${base}/tools/image-compressor`);
    await page.locator('[data-testid="file-input"]').setInputFiles([await pdfFile()]);
    const warn = page.locator('.lc-alert', { hasText: "can't be opened here" });
    await warn.waitFor();
    assert(await page.locator('.file-list .lc-file').count() === 0, 'the PDF was not added');
    await warn.getByRole('button', { name: 'PDF Merger' }).click();
    await page.waitForURL(/\/tools\/pdf-merger$/);
    await page.locator('.lc-file', { hasText: 'report.pdf' }).waitFor({ timeout: 10000 });
  });

  await test('Continue with sends a result to the next tool without downloading', async () => {
    await page.goto(`${base}/tools/image-background-remover`);
    await page.locator('[data-testid="file-input"]').setInputFiles([fixture('subject.png', 'image/png')]);
    await page.getByRole('button', { name: /Remove background from 1 image/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 20000 });
    const row = page.locator('.continue');
    await row.waitFor();
    await row.getByRole('button', { name: 'Image Background Changer' }).click();
    await page.waitForURL(/\/tools\/image-background-changer$/);
    await page.locator('.lc-file', { hasText: 'subject-no-background.png' }).waitFor({ timeout: 10000 });
  });

  await test('Tool pages suggest next steps, and the home page recommends from history', async () => {
    await page.goto(`${base}/tools/image-to-pdf`);
    const next = page.locator('section[aria-labelledby="next"]');
    assert((await next.textContent()).includes('PDF Compressor'), 'often used next');
    await page.goto(`${base}/`);
    await page.locator('#for-you').waitFor({ timeout: 10000 });
  });

  await test('While the next page loads, a bar shows and the page cannot be clicked', async () => {
    await page.goto(`${base}/about`);
    // Click a link but stop the navigation itself, to look at the page in that moment.
    const shown = await page.evaluate(() => {
      document.addEventListener('click', (e) => e.preventDefault(), { once: true });
      document.querySelector('.footer-links a[href="/privacy"]').click();
      const on = document.documentElement.classList.contains('is-navigating');
      const bar = getComputedStyle(document.querySelector('.navbar-progress')).opacity;
      // Whatever sits under the middle of the screen is now the cover, not a link.
      const top = Boolean(document.elementFromPoint(innerWidth / 2, innerHeight / 4)?.closest('.nav-blocker'));
      const busy = document.documentElement.hasAttribute('aria-busy');
      // Escape gives the page back, as when a load is stopped.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      const after = document.documentElement.classList.contains('is-navigating');
      return { on, bar, top, busy, after };
    });
    assert(shown.on && shown.bar === '1' && shown.top && shown.busy && !shown.after, JSON.stringify(shown));
    // A link to a section of the same page is not a page change: no bar.
    const same = await page.evaluate(() => {
      const a = document.createElement('a'); a.href = '#main'; document.body.append(a);
      a.click();
      return document.documentElement.classList.contains('is-navigating');
    });
    assert(!same, 'no bar for a link to the same page');
  });

  await test('The installed app is called Locraft', async () => {
    const m = await (await fetch(`${base}/manifest.webmanifest`)).json();
    assert(m.name === 'Locraft' && m.short_name === 'Locraft', m.name);
    await page.goto(`${base}/`);
    assert((await page.title()) === 'Locraft', await page.title());
  });

  await test('A long Recent row scrolls inside the hero and never pushes the page wider', async () => {
    const wide = await t.browser.newPage({ viewport: { width: 1384, height: 800 } });
    await wide.goto(`${base}/`);
    await wide.evaluate(() => {
      const now = Date.now();
      const slugs = ['pdf-to-jpg', 'pdf-merger', 'image-to-pdf', 'image-background-remover', 'pdf-page-extractor', 'pdf-compressor'];
      localStorage.setItem('locraft-history', JSON.stringify(slugs.map((slug, i) => ({ slug, at: now - i * 300000, files: 1 }))));
    });
    await wide.reload();
    await wide.locator('.recent__link').nth(5).waitFor({ state: 'attached' });
    const m = await wide.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return { hero: box('.hero').right, cats: box('.hero > :last-child').right, recent: box('.recent').right, left: box('.hero > :first-child').right, page: document.documentElement.scrollWidth };
    });
    await wide.close();
    assert(m.cats <= m.hero + 1, `category cards end at ${m.cats}, the page content at ${m.hero}`);
    assert(m.recent <= m.left + 1, `the Recent row (${m.recent}) is wider than its column (${m.left})`);
    assert(m.page <= 1384, `page is ${m.page}px wide`);
  });
}
