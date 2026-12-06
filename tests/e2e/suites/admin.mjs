// Anonymous counts, the admin sign-in and the tool switches, end to end. The /api function runs
// against stand-ins for Upstash (upstash.data) and Brevo (brevo.codeFor reads the mailed code).
// This suite has its own browser with an ordinary user-agent: the server ignores "HeadlessChrome"
// as a bot, and a per-page user-agent does not reach the requests a page sends while it unloads.
import { chromium } from 'playwright';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const ADMIN = 'admin@example.test';

export default async function admin({ test, assert, base, upstash, brevo, errors, ART }) {
  const browser = await chromium.launch({ args: [`--user-agent=${UA}`] });
  const today = () => `s:${new Date().toISOString().slice(0, 10)}`;
  const counters = () => upstash.data.get(today())?.v ?? new Map();
  const until = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  const watch = (page) => {
    page.on('pageerror', (e) => { if (!/Transition was aborted|ViewTransition/.test(e.message)) errors.push(`${page.url()}: ${e.message}`); });
    page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|404)/.test(m.text())) errors.push(`${page.url()}: ${m.text()}`); });
    return page;
  };
  // Switching to another app or tab hides the page: what waited is sent then. (The same happens when
  // a tab closes, but a robot navigating away in an instant can drop that last request.)
  const hide = (page) => page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const visitor = async () => {
    const context = await browser.newContext({ userAgent: UA, viewport: { width: 1280, height: 900 } });
    return { context, page: watch(await context.newPage()) };
  };

  await test('A visit is counted anonymously, in one request, without what was typed', async () => {
    const { context, page } = await visitor();
    const before = upstash.writes.length;
    await page.goto(base);
    await page.fill('#hero-q', 'zzqx maker');
    await page.waitForTimeout(1800); // the empty search counts once typing stops
    await page.fill('#hero-q', '');
    await page.evaluate(() => document.querySelector('#tools a[href="/tools/word-counter"]').click());
    await page.waitForURL('**/tools/word-counter');
    await page.locator('textarea').first().fill('My private diary entry, words only');
    await page.waitForTimeout(400);
    await page.evaluate(() => document.querySelector('.footer-links a[href="/about"]').click());
    await page.waitForURL('**/about');
    await page.waitForTimeout(300);
    assert(upstash.writes.length === before, `nothing is sent while moving between Locraft pages (${upstash.writes.length - before} sent)`);
    const waiting = await page.evaluate(() => localStorage.getItem('locraft-stats-queue') ?? '');
    assert(waiting.includes('word-counter') && !waiting.includes('diary'), `what waits to be sent: ${waiting}`);
    await hide(page); // leaving Locraft sends what waited
    assert(await until(() => upstash.writes.length > before), 'counts sent on leaving');
    assert(upstash.writes.length === before + 1, `one request for the visit, got ${upstash.writes.length - before}`);
    const c = counters();
    assert(c.get('v') === 3 && c.get('u') === 1 && c.get('s') === 1 && c.get('d:desktop') === 1, JSON.stringify([...c]));
    assert(c.get('ok:word-counter') === 1 && c.get('p:/tools/word-counter') === 1, JSON.stringify([...c]));
    assert(c.get('q:zzqx maker') === 1, 'the empty search was counted');
    assert(!JSON.stringify([...upstash.data.keys()]).includes('diary'), 'typed text is stored nowhere');
    await context.close();
  });

  await test('Switching stats off on the Privacy page stops all counting', async () => {
    const { context, page } = await visitor();
    await page.goto(`${base}/privacy`);
    const sw = page.getByRole('switch', { name: 'Send anonymous usage counts' });
    assert(await sw.getAttribute('aria-checked') === 'true', 'on by default');
    await sw.click();
    assert(await sw.getAttribute('aria-checked') === 'false', 'switched off');
    const before = upstash.writes.length;
    await page.goto(`${base}/tools/word-counter`);
    await page.locator('textarea').first().fill('one two');
    await page.waitForTimeout(400);
    await hide(page);
    await page.waitForTimeout(800);
    assert(upstash.writes.length === before, `nothing sent with stats off (${upstash.writes.length - before})`);
    await context.close();
  });

  let adminContext, adminPage;
  await test('Admin signs in with an emailed code; other emails get the same answer and no email', async () => {
    adminContext = await browser.newContext({ userAgent: UA, viewport: { width: 1280, height: 900 } });
    const page = adminPage = watch(await adminContext.newPage());
    await page.goto(`${base}/admin`);
    await page.getByLabel('Email').fill('stranger@example.test');
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.getByLabel('Code').waitFor();
    assert(brevo.codeFor('stranger@example.test') === null, 'no email to a non-admin');
    await page.getByRole('button', { name: 'Use another email' }).click();
    await page.getByLabel('Email').fill(ADMIN);
    await page.getByRole('button', { name: 'Email me a code' }).click();
    await page.getByLabel('Code').waitFor();
    const code = brevo.codeFor(ADMIN);
    assert(/^\d{6}$/.test(code ?? ''), 'code emailed to the admin');
    await page.getByLabel('Code').fill(code === '000000' ? '111111' : '000000');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByText(/That code isn’t right\. 4 tries left/).waitFor();
    await page.getByLabel('Code').fill(code);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByText(`Signed in as ${ADMIN}`).waitFor();
    // The cookie is out of reach of page scripts.
    assert(!(await page.evaluate(() => document.cookie)).includes('lc_admin'), 'session cookie is HttpOnly');
  });

  await test('The dashboard shows the counted visit', async () => {
    const page = adminPage;
    await page.getByRole('button', { name: '7 days' }).click();
    await page.locator('.stat').first().waitFor();
    const tiles = await page.locator('.stat__value').allTextContents();
    assert(Number(tiles[1]) >= 3, `page views tile: ${tiles}`);
    await page.getByRole('link', { name: 'Word Counter' }).first().waitFor();
    await page.locator('.bars__name', { hasText: 'zzqx maker' }).waitFor();
    await page.locator('.signins', { hasText: ADMIN }).waitFor();
    await page.locator('.linechart svg').waitFor();
    await page.screenshot({ path: `${ART}admin-insights.png`, fullPage: true });
  });

  await test('Tool switches: a switched-off tool shows a notice to visitors, then comes back', async () => {
    const page = adminPage;
    await page.getByRole('tab', { name: 'Tool switches' }).click();
    await page.getByLabel('Find a tool').fill('Word Counter');
    const sw = page.getByRole('switch', { name: 'Word Counter on', exact: true });
    await sw.click();
    await page.waitForFunction(() => document.querySelector('[role="switch"][aria-label="Word Counter on"]')?.getAttribute('aria-checked') === 'false');
    assert(upstash.data.get('cfg:off')?.v.has('word-counter'), 'saved');
    await page.screenshot({ path: `${ART}admin-switches.png` });

    const { context, page: v } = await visitor();
    await v.goto(`${base}/tools/word-counter`);
    await v.getByText('Word Counter is switched off for now').waitFor();
    assert(!(await v.locator('.tool-live textarea').first().isVisible()), 'the tool itself is hidden');
    await v.goto(base);
    await v.waitForFunction(() => getComputedStyle(document.querySelector('#tools a.lc-tool__link[href="/tools/word-counter"]'), '::after').content.includes('Paused'));
    await context.close();

    await page.getByRole('button', { name: 'Turn all back on' }).click();
    await page.waitForFunction(() => document.querySelector('[role="switch"][aria-label="Word Counter on"]')?.getAttribute('aria-checked') === 'true');
    assert(!upstash.data.get('cfg:off')?.v.size, 'all back on');
  });

  await test('Signing out locks the dashboard again', async () => {
    const page = adminPage;
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: 'Email me a code' }).waitFor();
    const status = await page.evaluate(async () => (await fetch('/api/admin/stats?days=7')).status);
    assert(status === 401, `stats after sign-out: ${status}`);
    await adminContext.close();
  });

  await browser.close();
}
