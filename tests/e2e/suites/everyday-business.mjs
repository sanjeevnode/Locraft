// Batch everyday-business: live calculators, a TSV table download, the UTM builder, barcodes (PNG pixels and SVG)
// and the Wi-Fi QR code, read back with the QR Code Reader and kept out of the history.
export default async function everydayBusiness(t) {
  const { test, assert, page, base, download, uploadAndRun, pngSize } = t;
  const stat = (label) => page.locator('.stat', { has: page.locator('dt', { hasText: label }) }).locator('dd');
  /** Waits until the stat with this exact label shows this exact value. */
  async function statIs(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const got = await page.evaluate((l) => [...document.querySelectorAll('.stat')].find((s) => s.querySelector('dt')?.textContent === l)?.querySelector('dd')?.textContent ?? 'none', label);
      throw new Error(`${label}: expected ${value}, got ${got}`);
    }
  }
  const alert = (title) => page.locator('.lc-alert__title', { hasText: title }).waitFor({ timeout: 5000 });
  const field = (label) => page.getByLabel(label, { exact: true });
  const fill = async (values) => { for (const [label, v] of Object.entries(values)) await field(label).fill(String(v)); };
  /** The value of the result row with this exact label. */
  const rowValue = (label) => page.evaluate((l) => [...document.querySelectorAll('.kv__row')].find((r) => r.querySelector('.kv__key')?.textContent === l)?.querySelector('.kv__value')?.textContent ?? 'none', label);

  await test('Break-even Calculator answers live and explains a price that does not cover the cost', async () => {
    await page.goto(`${base}/tools/break-even-calculator`);
    await statIs('Break-even units', '500');
    await statIs('Contribution margin', '20.00');
    assert(await page.getByRole('button', { name: 'Generate' }).count() === 0, 'no Generate button');
    await fill({ 'Fixed costs': 1000, 'Price per unit': 7, 'Variable cost per unit': 4 });
    await statIs('Break-even units', '334');
    await statIs('Break-even revenue', '2,333.33');
    await fill({ 'Variable cost per unit': 7 });
    await alert('The price does not cover the cost per unit');
    assert(await page.locator('.stat').count() === 0, 'no figures for an impossible break-even');
  });

  await test('Profit Margin and Markup calculators work in both directions', async () => {
    await page.goto(`${base}/tools/profit-margin-calculator`);
    await statIs('Margin', '40%');
    await statIs('Markup', '66.67%');
    await page.getByRole('radio', { name: 'Price from margin' }).click();
    await fill({ Cost: 75, 'Target margin': 25 });
    await statIs('Price', '100.00');
    await page.goto(`${base}/tools/markup-calculator`);
    await statIs('Price', '60.00');
    await page.getByRole('radio', { name: 'Markup from price' }).click();
    await fill({ Cost: 80, Price: 100 });
    await statIs('Markup', '25%');
    await statIs('Margin', '20%');
  });

  await test('Commission Calculator works out flat and tiered commission with base pay', async () => {
    await page.goto(`${base}/tools/commission-calculator`);
    await statIs('Commission', '2,500.00');
    await page.getByRole('radio', { name: 'Tiered' }).click();
    await statIs('Commission', '3,500.00');
    await statIs('Effective rate', '7%');
    await page.getByRole('radio', { name: 'All sales' }).click();
    await statIs('Commission', '5,000.00');
    await fill({ 'Base pay': 1000 });
    await statIs('Total earnings', '6,000.00');
    await fill({ 'Tier 2 up to': 10000 });
    await alert('Tier 2 must end above tier 1');
  });

  await test('Freelance Rate and Revenue calculators; the projection downloads as a table', async () => {
    await page.goto(`${base}/tools/freelance-rate-calculator`);
    await statIs('Hourly rate', '74.78');
    await statIs('Day rate (8 h)', '598.26');
    const hourly = await rowValue('Hourly rate');
    assert(hourly === '86,000.00 ÷ 1,150 hours = 74.78', hourly);
    await fill({ 'Billable hours per week': 0 });
    await alert('Enter your billable hours');
    await page.goto(`${base}/tools/revenue-calculator`);
    await statIs('Total over 12 months', '159,171.27');
    await fill({ 'Months to project': 3, 'Monthly growth': -10 });
    await statIs('Total over 3 months', '27,100.00');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'revenue-projection.tsv', out.name);
    const lines = out.bytes.toString('utf8').split('\n');
    assert(lines[0] === 'Month\tUnits\tRevenue\tTotal so far' && lines[3] === '3\t405\t8100.00\t27100.00', lines.join(' | '));
  });

  await test('ROI, ROAS, CPC, CPM, CTR and conversion rate calculators', async () => {
    await page.goto(`${base}/tools/roi-calculator`);
    await statIs('Annualized ROI', '11.8%');
    await fill({ 'Years held (optional)': 0 });
    await page.waitForFunction(() => ![...document.querySelectorAll('.stat dt')].some((d) => d.textContent === 'Annualized ROI'));
    await statIs('ROI', '25%');
    assert(await stat('Annualized ROI').count() === 0, 'no annualized ROI without years');
    await page.goto(`${base}/tools/roas-calculator`);
    await statIs('ROAS', '4:1');
    await statIs('Break-even ROAS', '2.5:1');
    await fill({ 'Revenue from ads': 2000 });
    await alert('The ads cost more than they earn');
    await page.goto(`${base}/tools/cpc-calculator`);
    await statIs('Cost per click', '0.40');
    await page.getByRole('radio', { name: 'Clicks' }).click();
    await fill({ 'Total cost': 100, 'Cost per click': 0.3 });
    await statIs('Clicks', '333');
    await page.goto(`${base}/tools/cpm-calculator`);
    await statIs('CPM', '5.00');
    await page.getByRole('radio', { name: 'Impressions' }).click();
    await fill({ 'Total cost': 100, 'CPM (cost per 1,000)': 4 });
    await statIs('Impressions', '25,000');
    await page.goto(`${base}/tools/ctr-calculator`);
    await fill({ Clicks: 45, Impressions: 1500 });
    await statIs('CTR', '3%');
    await statIs('Impressions per click', '33.3');
    await page.goto(`${base}/tools/conversion-rate-calculator`);
    await fill({ 'Target conversions (optional)': 100 });
    await statIs('Conversion rate', '2.5%');
    await statIs('Visitors needed', '4,000');
  });

  await test('UTM Link Builder encodes the tags and explains a bad address', async () => {
    await page.goto(`${base}/tools/utm-link-builder`);
    await fill({ 'Website URL': 'example.com/shop?ref=home&preview#top', 'Campaign source': 'spring news', 'Campaign name': 'a&b' });
    const out = page.locator('.text-panels textarea[readonly]');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('a%26b'));
    const url = await out.inputValue();
    // The parameters already there are kept as written (a bare "preview" stays bare).
    assert(url === 'https://example.com/shop?ref=home&preview&utm_source=spring+news&utm_medium=email&utm_campaign=a%26b#top', url);
    await alert('https:// was added to the start of the address');
    await fill({ 'Website URL': 'ftp://example.com/file' });
    await alert('Use a web address');
  });

  await test('Barcode Generator draws EAN-13 bars that match the standard pattern', async () => {
    await page.goto(`${base}/tools/barcode-generator`);
    await page.getByLabel('Barcode type').selectOption('ean13');
    await page.locator('.preview__name', { hasText: 'ean-13-4006381333931.png' }).waitFor();
    await statIs('Check digit', '1');
    // Read the middle row of the PNG back, one sample per 2 px module, after the 11-module quiet zone.
    const bits = await page.evaluate(async () => {
      const img = document.querySelector('.preview--image img');
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 40, c.width, 1).data;
      let s = '';
      for (let i = 0; i < 95; i++) s += d[(22 + i * 2 + 1) * 4] < 128 ? '1' : '0';
      return s;
    });
    assert(bits === '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101', bits);
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'ean-13-4006381333931.png' && out.bytes[0] === 0x89, out.name);
    assert(pngSize(out.bytes).width === (11 + 95 + 7) * 2, `width ${pngSize(out.bytes).width}`);
  });

  await test('Barcode Generator saves Code 128 as SVG and refuses what Code 39 cannot hold', async () => {
    await page.goto(`${base}/tools/barcode-generator`);
    await fill({ Text: 'PJJ123C' });
    await page.getByRole('radio', { name: 'SVG' }).click();
    await page.locator('.preview__name', { hasText: 'code-128-PJJ123C.svg' }).waitFor();
    await statIs('Characters', '7');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    const svg = out.bytes.toString('utf8');
    assert(out.name === 'code-128-PJJ123C.svg' && svg.startsWith('<svg') && svg.includes('>PJJ123C</text>'), out.name);
    await page.getByLabel('Barcode type').selectOption('code39');
    await fill({ Text: 'lower_case' });
    await alert('Code 39 cannot encode some of these characters');
    await fill({ Text: 'code-39' });
    await alert('Changed to capitals');
    await page.locator('.preview__name', { hasText: 'code-39-CODE-39.svg' }).waitFor();
  });

  await test('EAN-13 and UPC-A pages add or check the check digit', async () => {
    await page.goto(`${base}/tools/ean-13-barcode-generator`);
    await statIs('Check digit', '1');
    await fill({ Digits: '400 6381 33393 2' });
    await alert('The check digit is wrong');
    await fill({ Digits: '4006381333931' });
    await page.getByText('1 (checked, correct)').waitFor();
    await page.goto(`${base}/tools/upc-a-barcode-generator`);
    await statIs('Check digit', '2');
    await fill({ Digits: '0360002914' });
    await alert('UPC-A needs 11 or 12 digits');
    await fill({ Digits: '036000291452' });
    await page.locator('.preview__name', { hasText: 'upc-a-036000291452.png' }).waitFor();
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(pngSize(out.bytes).width === (9 + 95 + 9) * 3, `width ${pngSize(out.bytes).width}`);
  });

  await test('Wi-Fi QR Code Generator makes a code phones can read, and keeps the password out of history', async () => {
    await page.goto(`${base}/tools/wi-fi-qr-code-generator`);
    await alert('Enter the network name');
    await fill({ 'Network name': 'Cafe;Corner', Password: 'pa:ss"word1' });
    await page.locator('.preview__name', { hasText: 'wifi-qr-code.png' }).waitFor();
    const encoded = page.locator('.kv__row', { has: page.locator('.kv__key', { hasText: 'Encoded text' }) }).locator('.kv__value');
    assert((await encoded.textContent()) === 'WIFI:T:WPA;S:Cafe\\;Corner;P:••••••••;;', await encoded.textContent());
    await page.getByRole('switch', { name: 'Show the password in the text' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('.kv__value')].some((v) => v.textContent === 'WIFI:T:WPA;S:Cafe\\;Corner;P:pa\\:ss\\"word1;;'));
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'wifi-qr-code.png' && pngSize(out.bytes).width === 512, out.name);
    const history = await page.evaluate(() => localStorage.getItem('locraft-history') || '');
    assert(history.includes('wi-fi-qr-code-generator') && !history.includes('word1'), 'used, but no password in history');
    await uploadAndRun(page, 'qr-code-reader', [{ name: 'wifi.png', mimeType: 'image/png', buffer: out.bytes }], /Scan 1 image/);
    await page.locator('.inspect__note').waitFor({ timeout: 15000 });
    const read = await page.locator('.kv').first().textContent();
    assert(read.includes('WIFI:T:WPA;S:Cafe\\;Corner;P:pa\\:ss\\"word1;;'), read);
  });
}
