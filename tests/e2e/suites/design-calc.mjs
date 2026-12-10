// Batch design-calc: the hands-on colour, type and spacing tools, and the live CSS and print calculators.
export default async function designCalc(t) {
  const { test, assert, page, base, download, browser } = t;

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
  const field = (label) => page.getByLabel(label, { exact: true });
  const radio = (name) => page.getByRole('radio', { name, exact: true });
  const ratio = () => page.getByTestId('ratio');
  async function expectRatio(text) {
    try { await page.waitForFunction((v) => document.querySelector('[data-testid="ratio"]')?.textContent === v, text, { timeout: 5000 }); }
    catch { throw new Error(`ratio should be ${text}; shown: ${await ratio().textContent()}`); }
  }
  const badge = (check) => page.locator('.cc__check').filter({ has: page.locator('.cc__check-name', { hasText: new RegExp(`^${check}$`) }) }).locator('.cc__badge');
  // The hands-on tools render in the browser: wait for them before typing.
  // The page can mount the tool twice while its code arrives, so wait until it has settled.
  const open = async (slug) => {
    await page.goto(`${base}/tools/${slug}`);
    await page.waitForLoadState('networkidle');
    await page.locator('.dc__main').waitFor();
    await page.waitForTimeout(200);
  };
  const saveDownload = () => download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());

  await test('Contrast Checker measures WCAG ratios and fixes a failing text colour', async () => {
    await open('contrast-checker');
    await expectRatio('4.54:1');
    assert(await badge('AA normal text').textContent() === 'Pass', 'AA passes at 4.54');
    assert(await badge('AAA normal text').textContent() === 'Fail', 'AAA fails at 4.54');
    await field('Text colour').fill('#777');
    await expectRatio('4.47:1');
    assert(await badge('AA normal text').textContent() === 'Fail', 'AA fails at 4.47');
    assert(await badge('AA large text').textContent() === 'Pass', 'AA large passes');
    // The nearest passing colour: darker grey, and using it makes AA pass.
    await page.getByRole('button', { name: /^Use #[0-9a-f]{6} as the text colour$/ }).first().click();
    const used = await field('Text colour').inputValue();
    assert(/^#7[0-6]7[0-6]7[0-6]$/.test(used), `suggested ${used}`);
    await page.waitForFunction(() => parseFloat(document.querySelector('[data-testid="ratio"]')?.textContent ?? '0') >= 4.5);
    assert(await badge('AA normal text').textContent() === 'Pass', 'AA passes after the fix');
    // The sample is drawn in the chosen colours.
    const sample = await page.locator('.cc__sample').evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    assert(sample[1] === 'rgb(255, 255, 255)', `sample background ${sample[1]}`);
    // Any CSS colour syntax, and swapping.
    await field('Text colour').fill('hsl(0, 0%, 100%)');
    await field('Background colour').fill('rgb(0 0 0)');
    await expectRatio('21:1');
    await field('Text colour').fill('rgba(255, 255, 255, 0.5)');
    await expectRatio('5.28:1');
    await field('Background colour').fill('not a colour');
    await page.getByText('Use a hex, rgb(), hsl() or oklch() code').waitFor();
    await expectRatio('5.28:1');
    await field('Background colour').fill('#1e3a8a');
    await field('Text colour').fill('#60a5fa');
    const before = await ratio().textContent();
    await page.getByRole('button', { name: 'Swap colours' }).click();
    assert(await field('Text colour').inputValue() === '#1e3a8a', 'swapped');
    await expectRatio(before);
  });

  await test('Palette Generator builds an OKLCH scale and harmonies and exports them', async () => {
    await open('palette-generator');
    await field('Base colour').fill('#0e7490');
    await field('Colour name').fill('Ocean');
    await page.waitForFunction(() => [...document.querySelectorAll('.pg__scale .pg__swatch-hex')].some((e) => e.textContent === '#0e7490'), null, { timeout: 5000 }).catch(() => {});
    assert(await page.locator('.pg__scale .pg__swatch').count() === 11, '11 steps');
    const hexes = await page.locator('.pg__scale .pg__swatch-hex').allTextContents();
    assert(hexes.includes('#0e7490'), `base kept: ${hexes.join(' ')}`);
    assert(await page.locator('.pg__harmony').count() === 5, '5 harmonies');
    assert(await page.locator('.pg__harmony', { hasText: 'Tetradic' }).locator('.pg__swatch').count() === 4, 'tetradic has 4');
    const css = await saveDownload();
    const cssText = css.bytes.toString();
    assert(css.name === 'ocean-palette.css' && /--color-ocean-50: #[0-9a-f]{6};/.test(cssText) && cssText.includes('#0e7490;'), `${css.name}\n${cssText.slice(0, 200)}`);
    await radio('Tailwind').click();
    const tw = await saveDownload();
    assert(tw.name === 'ocean-tailwind.config.js' && tw.bytes.toString().includes("DEFAULT: '#0e7490',"), tw.bytes.toString().slice(0, 300));
    await radio('OKLCH').click();
    await radio('JSON').click();
    const json = JSON.parse((await saveDownload()).bytes.toString());
    assert(Object.keys(json.scale).length === 11 && /^oklch\(/.test(json.scale['50']) && json.harmonies.triadic.length === 3, JSON.stringify(json).slice(0, 200));
  });

  await test('Type Scale Generator previews each step and writes CSS in rem and px', async () => {
    await open('type-scale-generator');
    await field('Base size').fill('18');
    await field('Ratio').selectOption('1.333');
    await field('Steps above').fill('4');
    await field('Sample text').fill('Fluid headings');
    await page.waitForFunction(() => document.querySelectorAll('.ts__step').length === 7);
    const sizes = await page.locator('.ts__sample').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontSize));
    assert(sizes[0] === '56.83px' && sizes[4] === '18px' && sizes[6] === '10.13px', sizes.join(' '));
    assert(await page.locator('.ts__sample').first().textContent() === 'Fluid headings', 'sample text');
    const rem = (await saveDownload()).bytes.toString();
    assert(rem.includes('--font-size-base: 1.125rem; /* 18px */') && rem.includes('--font-size-lg: 1.4994rem; /* 23.99px */'), rem);
    await radio('px').click();
    await radio('Numbers').click();
    const px = await saveDownload();
    assert(px.name === 'type-scale.css' && px.bytes.toString().includes('--font-size-step-1: 23.99px;') && px.bytes.toString().includes('--font-size-step--2: 10.13px;'), px.bytes.toString());
    await field('Ratio').selectOption('custom');
    await field('Custom ratio').fill('2');
    await page.waitForFunction(() => getComputedStyle(document.querySelectorAll('.ts__sample')[3]).fontSize === '36px');
  });

  await test('Spacing Scale Generator draws bars to size and exports CSS and Tailwind', async () => {
    await open('spacing-scale-generator');
    await field('Scale').selectOption('8pt');
    await page.waitForFunction(() => document.querySelectorAll('.sp__row').length === 14);
    const widths = await page.locator('.sp__bar').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    assert(widths[3] === 16 && widths[5] === 32, widths.join(' '));
    const css = (await saveDownload()).bytes.toString();
    assert(css.includes('--space-4: 16px;') && css.includes('--space-40: 160px;'), css);
    await field('Scale').selectOption('custom');
    await field('Base unit').fill('8');
    await field('Multipliers').fill('0, 0.5, 1, 2, nope');
    await page.getByText('Skipped 1 multiplier').waitFor();
    await radio('Tailwind').click();
    await radio('rem').click();
    const tw = await saveDownload();
    assert(tw.name === 'spacing.tailwind.config.js' && tw.bytes.toString().includes("'0.5': '0.25rem',") && tw.bytes.toString().includes("'2': '1rem',"), tw.bytes.toString());
  });

  await test('CSS Clamp, PX to REM and Viewport Unit converters work live', async () => {
    await page.goto(`${base}/tools/css-clamp-generator`);
    await expectRow('clamp()', 'clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)');
    await field('Largest size').fill('40');
    await field('To screen width').fill('1440');
    await expectRow('CSS', 'font-size: clamp(1rem, 0.5714rem + 2.1429vw, 2.5rem);');
    await page.locator('.result-table td', { hasText: '1024px' }).first().waitFor();
    const at1024 = await page.locator('.result-table tr', { hasText: '1024px' }).locator('td').nth(1).textContent();
    assert(at1024 === '31.09', `size at 1024: ${at1024}`);
    await field('From screen width').fill('1500');
    await page.getByText('The screen widths are the wrong way round').waitFor();

    await page.goto(`${base}/tools/px-to-rem-converter`);
    await field('Pixels').fill('20');
    await expectStat('Rem', '1.25rem');
    await radio('rem to px').click();
    await field('Rem').fill('2.25');
    await field('Root font size').fill('10');
    await expectStat('Pixels', '22.5px');

    await page.goto(`${base}/tools/viewport-unit-converter`);
    await expectStat('50vh', '422px');
    await field('Screen').selectOption('custom');
    await field('Viewport height').fill('800');
    await field('Browser bars height').fill('100');
    await field('Unit').selectOption('dvh');
    await expectStat('50dvh, bars shown', '350px');
    await expectStat('50dvh, bars hidden', '400px');
    await radio('px to units').click();
    await field('Pixels').fill('39');
    await expectStat('In vw', '10vw');
  });

  await test('8pt Grid, Golden Ratio and Aspect Ratio calculators', async () => {
    await page.goto(`${base}/tools/8pt-grid-calculator`);
    await expectRow('Snapped list', '16, 24, 40, 48, 104');
    await radio('4 pt').click();
    await radio('Down').click();
    await expectRow('Snapped list', '12, 20, 36, 48, 100');
    const tsv = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(tsv.name === 'grid-4pt.tsv' && tsv.bytes.toString().includes('37\t36\t-1\t9'), tsv.bytes.toString());
    await field('Values').fill('13');
    await expectStat('Snapped', '12px');

    await page.goto(`${base}/tools/golden-ratio-calculator`);
    await field('Length').fill('1200');
    await expectStat('Larger part', '741.64');
    await expectStat('Smaller part', '458.36');
    await radio('Larger part').click();
    await field('Length').fill('100');
    await expectStat('Whole', '161.8');

    await page.goto(`${base}/tools/aspect-ratio-calculator`);
    await field('Width').fill('3000');
    await field('Height').fill('2000');
    await expectStat('Ratio', '3:2');
    await field('New width').fill('1200');
    await expectStat('New size', '1200 × 800');
    await expectRow('CSS aspect-ratio', 'aspect-ratio: 3 / 2;');
    await expectRow('Padding-top for older browsers', 'padding-top: 66.6667%;');
  });

  await test('DPI and Print Size Calculator solves each way', async () => {
    await page.goto(`${base}/tools/dpi-and-print-size-calculator`);
    await expectStat('Print width', '20 in');
    await expectRow('Largest print at 300 DPI', '20 × 13.33 in');
    await radio('Centimetres').click();
    await expectStat('Print width', '50.8 cm');
    await radio('Pixels needed').click();
    await field('Print width').fill('21');
    await field('Print height').fill('29.7');
    await expectStat('Width', '2,480px');
    await expectStat('Height', '3,508px');
    await radio('DPI').click();
    await field('Width in pixels').fill('2480');
    await field('Height in pixels').fill('3508');
    await expectStat('DPI', '300');
    const a4 = await page.locator('.result-table tr', { hasText: 'A4' }).locator('td').nth(4).textContent();
    assert(a4 === '300', `A4 DPI ${a4}`);
  });

  await test('The hands-on design tools fit a phone screen', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    try {
      for (const slug of ['contrast-checker', 'palette-generator', 'type-scale-generator', 'spacing-scale-generator']) {
        await p.goto(`${base}/tools/${slug}`);
        await p.locator('.dc__main').waitFor();
        const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert(over <= 0, `${slug} scrolls sideways by ${over}px`);
      }
    } finally { await ctx.close(); }
  });
}
