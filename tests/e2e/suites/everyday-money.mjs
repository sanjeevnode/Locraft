// Batch everyday-money: live money calculators, schedules to download, and numbers written in words.
export default async function everydayMoney(t) {
  const { test, assert, page, browser, base, download } = t;
  const open = (slug) => page.goto(`${base}/tools/${slug}`).then(() => page.locator('.text-options').waitFor());
  const field = (label) => page.getByLabel(label, { exact: true });
  const fill = async (values) => { for (const [label, value] of Object.entries(values)) await field(label).fill(String(value)); };
  const toggle = (name) => page.getByRole('switch', { name, exact: true }).click();
  const choose = (name) => page.getByRole('radio', { name, exact: true }).click();
  const read = (sel, key, val) => page.evaluate(([s, k, v]) => [...document.querySelectorAll(s)].map((el) => `${el.querySelector(k)?.textContent}=${el.querySelector(v)?.textContent}`).join(' | '), [sel, key, val]);
  /** Waits until a headline tile (or a breakdown row) shows exactly this value. */
  async function shows(label, value, kind = 'stat') {
    const [sel, key, val] = kind === 'stat' ? ['.stat', 'dt', 'dd'] : ['.kv__row', '.kv__key', '.kv__value'];
    try {
      await page.waitForFunction(([s, k, v, l, want]) => [...document.querySelectorAll(s)].some((el) => el.querySelector(k)?.textContent === l && el.querySelector(v)?.textContent === want),
        [sel, key, val, label, value], { timeout: 5000 });
    } catch {
      throw new Error(`${label}: expected ${value}, page shows ${await read(sel, key, val)}`);
    }
  }
  const row = (label, value) => shows(label, value, 'row');
  const output = () => page.locator('.text-panels textarea[readonly]');
  async function outputIs(text) {
    try { await page.waitForFunction((want) => document.querySelector('.text-panels textarea[readonly]')?.value === want, text, { timeout: 5000 }); }
    catch { throw new Error(`output: expected "${text}", got "${await output().inputValue().catch(() => '(none)')}"`); }
  }
  const alertTitled = (title) => page.locator('.lc-alert').filter({ hasText: title }).first();

  await test('EMI Calculator answers live and downloads the month-by-month schedule', async () => {
    await open('emi-calculator');
    assert(await page.getByRole('button', { name: 'Generate' }).count() === 0, 'no Generate button');
    await fill({ 'Loan amount': 100000, 'Interest rate': 10 });
    await choose('Months');
    await fill({ Months: 12 });
    await shows('Monthly EMI', '8,791.59');
    await shows('Total interest', '5,499.06');
    await shows('Total payment', '105,499.06');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'emi-schedule.tsv', out.name);
    const lines = out.bytes.toString('utf8').split('\n');
    assert(lines.length === 13 && lines[0] === 'Month\tPrincipal\tInterest\tBalance', lines[0]);
    assert(lines[12].endsWith('\t0.00'), `last balance ${lines[12]}`);
    // A 0% loan is split evenly.
    await fill({ 'Interest rate': 0 });
    await shows('Monthly EMI', '8,333.33');
    await shows('Total interest', '0.00');
  });

  await test('Compound Interest Calculator adds deposits and switches to Indian grouping', async () => {
    await open('compound-interest-calculator');
    await fill({ 'Starting amount': 10000, 'Interest rate': 5, Years: 10, 'Monthly deposit': 100 });
    await shows('Final balance', '31,998.32');
    await shows('Total contributions', '22,000.00');
    await toggle('Deposit at the start of each month');
    await shows('Final balance', '32,063.02');
    await toggle('Deposit at the start of each month');
    await field('Number style').selectOption('indian');
    await fill({ 'Starting amount': 1000000 });
    // Large amounts are shortened in the tile; the exact amount is in the rows.
    await shows('Final balance', '16,62,538');
    await row('Final balance', '16,62,537.73');
    assert(await page.locator('.result-table tbody tr').count() === 10, 'ten years in the table');
    // A result of a quadrillion or more is refused in plain words, not shown as a 40-digit number.
    await fill({ 'Starting amount': 1000000000000, 'Interest rate': 100, Years: 100 });
    await alertTitled('The result is too large to show').waitFor();
    assert(await page.locator('.stat').count() === 0, 'no tiles for a refused result');
  });

  await test('Mortgage and Loan calculators add costs, catch a bad down payment and pay weekly', async () => {
    await open('mortgage-calculator');
    await fill({ 'Property tax per year': 3000, 'Home insurance per year': 1200 });
    await shows('Monthly payment', '2,119.79');
    await shows('Principal and interest', '1,769.79');
    await shows('Loan amount', '280,000.00');
    await alertTitled('Not included').waitFor();
    await choose('Amount');
    await fill({ 'Down payment': 400000 });
    await alertTitled('The down payment is more than the home price').waitFor();
    await open('loan-calculator');
    await fill({ 'Loan amount': 20000, 'Interest rate': 7 });
    await choose('Weekly');
    await shows('Weekly payment', '91.22');
    await row('Number of payments', '260');
  });

  await test('SIP, Savings Goal and Inflation calculators give their headline figures', async () => {
    await open('sip-calculator');
    await shows('Invested', '600,000.00');
    await shows('Future value', '1,161,695');
    await row('Future value', '1,161,695.38');
    await open('savings-goal-calculator');
    await shows('Time to reach the goal', '2 years 5 months');
    await choose('Deposit needed');
    await fill({ Years: 3, 'Interest rate': 0 });
    await shows('Monthly deposit needed', '250.00');
    await open('inflation-calculator');
    await shows('Future cost', '1,343.92');
    await shows('Buying power', '744.09');
  });

  await test('CAGR, Rule of 72 and Simple Interest calculators work both ways', async () => {
    await open('cagr-calculator');
    await shows('CAGR', '14.87%');
    await fill({ 'Start value': 0 });
    await alertTitled('The start value must be more than 0').waitFor();
    await open('rule-of-72-calculator');
    await shows('Years to double (rule of 72)', '9');
    await shows('Exact years', '9.01');
    await row('Rule of 70', '8.75 years');
    await choose('Years');
    await fill({ 'Years to double': 6 });
    await shows('Rate needed (rule of 72)', '12%');
    await shows('Exact rate', '12.25%');
    await fill({ 'Years to double': 0.5 });
    await alertTitled('Enter 1 year or more').waitFor();
    await open('simple-interest-calculator');
    await choose('Months');
    await fill({ Time: 18 });
    await shows('Interest', '750.00');
    await shows('Total amount', '10,750.00');
  });

  await test('Discount, Tip and Split Bill calculators stack, round and share fairly', async () => {
    await open('discount-calculator');
    await fill({ Price: 100, Discount: 20, 'Second discount': 10 });
    await shows('Sale price', '72.00');
    await shows('Effective discount', '28%');
    await alertTitled('20% and then 10% off is 28% off').waitFor();
    await open('tip-calculator');
    await fill({ Bill: 50, Tip: 15, People: 3 });
    await shows('Each person pays', '19.17');
    await toggle('Round up each share');
    await shows('Each person pays', '20.00');
    await shows('Total', '60.00');
    await open('split-bill-calculator');
    await fill({ Bill: 100, Tax: 0, Tip: 0, People: 3 });
    await shows('Each person pays', '33.33');
    await row('So the total adds up', '1 person pays 33.34');
  });

  await test('Unit Price and VAT calculators compare packs and remove tax', async () => {
    await open('unit-price-calculator');
    await shows('Best value', 'Pack B');
    await shows('Price per kg', '6.00');
    await choose('3');
    await field('Pack C unit').selectOption('ml');
    await alertTitled('These packs cannot be compared').waitFor();
    await field('Pack C unit').selectOption('kg');
    await fill({ 'Pack C price': 10, 'Pack C size': 2 });
    await shows('Best value', 'Pack C');
    await open('vat-calculator');
    await choose('Remove tax');
    await fill({ 'Amount with tax': 120, 'Tax rate': 20 });
    await shows('Net, before tax', '100.00');
    await shows('VAT at 20%', '20.00');
    await field('Tax name').selectOption('GST');
    await row('CGST (half, within one state)', '10.00');
  });

  await test('Salary, Electricity and Fuel calculators convert units', async () => {
    await open('salary-calculator');
    await shows('Yearly', '52,000.00');
    await field('Paid per').selectOption('year');
    await fill({ Pay: 60000, 'Hours per week': 37.5 });
    await shows('Hourly', '30.77');
    await open('electricity-cost-calculator');
    await shows('Per year', '27.38');
    await shows('Energy per year', '182.5 kWh');
    await open('fuel-cost-calculator');
    await choose('Miles');
    await field('Economy in').selectOption('mpgus');
    await field('Price per').selectOption('usgal');
    await fill({ Distance: 100, 'Fuel economy': 30, 'Fuel price': 3.5, 'People sharing': 2 });
    await shows('Fuel cost', '11.67');
    await shows('Each person pays', '5.83');
  });

  await test('Amount in Words writes a cheque line and downloads it', async () => {
    await open('amount-in-words');
    await outputIs('One thousand two hundred fifty dollars and seventy-five cents');
    await fill({ Amount: '125000.50' });
    await field('Currency').selectOption('inr');
    await field('Numbering system').selectOption('indian');
    await toggle('Currency name first');
    await toggle('End with “only”');
    await outputIs('Rupees one lakh twenty-five thousand and fifty paise only');
    await row('In figures', '₹1,25,000.50');
    assert(await page.getByRole('button', { name: 'Copy', exact: true }).isVisible(), 'copy button');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'amount-in-words.txt' && out.bytes.toString('utf8') === 'Rupees one lakh twenty-five thousand and fifty paise only', out.name);
    await fill({ Amount: 'twelve' });
    await alertTitled('That is not an amount').waitFor();
  });

  await test('Number to Words writes ordinals and the Indian system', async () => {
    await open('number-to-words');
    await outputIs('one thousand two hundred thirty-four point five six');
    await fill({ Number: '21' });
    await toggle('Ordinal (first, second, third)');
    await outputIs('twenty-first');
    await row('Short form', '21st');
    await toggle('Ordinal (first, second, third)');
    await field('Numbering system').selectOption('indian');
    await fill({ Number: '1234567' });
    await outputIs('twelve lakh thirty-four thousand five hundred sixty-seven');
    await fill({ Number: '2000000000000000' });
    await alertTitled('That number is too large').waitFor();
  });

  await test('money calculators fit a 390px phone without sideways scrolling', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const measure = () => phone.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      tiles: [...document.querySelectorAll('.stat')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent),
    }));
    const check = async (what) => {
      const m = await measure();
      assert(m.overflow <= 0, `${what} overflows by ${m.overflow}px`);
      assert(m.tiles.length === 0, `${what}: tile too narrow for ${m.tiles.join(', ')}`);
    };
    for (const slug of ['emi-calculator', 'mortgage-calculator', 'unit-price-calculator', 'sip-calculator', 'amount-in-words', 'salary-calculator', 'fuel-cost-calculator']) {
      await phone.goto(`${base}/tools/${slug}`);
      await phone.locator('.stat, .text-panels textarea[readonly]').first().waitFor();
      await check(slug);
    }
    // Very large values: long amounts are shortened in the tiles, and what still cannot fit moves to the rows.
    await phone.goto(`${base}/tools/electricity-cost-calculator`);
    await phone.locator('.stat').first().waitFor();
    for (const [label, value] of [['Power', 10000000], ['Hours per day', 24], ['Number of devices', 10000]]) await phone.getByLabel(label, { exact: true }).fill(String(value));
    await phone.waitForFunction(() => [...document.querySelectorAll('.stat dd')].some((d) => d.textContent === '131.4 billion'));
    await phone.locator('.kv__row', { hasText: 'Energy per year' }).waitFor();
    await check('electricity at 10 MW');
    await phone.goto(`${base}/tools/cagr-calculator`);
    await phone.locator('.stat').first().waitFor();
    for (const [label, value] of [['Start value', 0.0008], ['End value', 100000], ['Years', 15]]) await phone.getByLabel(label, { exact: true }).fill(String(value));
    await phone.waitForFunction(() => [...document.querySelectorAll('.kv__value')].some((d) => d.textContent === '12,499,999,900%'));
    await check('CAGR with a 125-million-fold rise');
    await phone.close();
  });
}
