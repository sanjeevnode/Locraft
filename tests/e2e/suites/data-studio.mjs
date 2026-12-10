// Batch data-studio: the hands-on CSV tools (Analyzer, Charts, Cleaner, Sort and Filter) and the Mock Data Generator.
// Real files go in through the file picker or the paste box; the downloaded files are read back and checked.
export default async function dataStudio(t) {
  const { test, assert, page, base, download, browser } = t;
  const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
  /** Opens a tool page and waits until its script is running (the HTML from the server is not interactive yet). */
  const go = async (slug, p = page) => {
    await p.goto(`${base}/tools/${slug}`);
    await p.locator('.ds[data-ready]').waitFor();
  };
  const open = async (slug, file, p = page) => {
    await go(slug, p);
    await p.locator('[data-testid="file-input"]').setInputFiles([file]);
    await p.locator('.bench__top').waitFor({ timeout: 15000 });
  };
  /** Splits CSV text into rows (no quoted commas in these checks). */
  const rowsOf = (bytes) => bytes.toString('utf8').replace(/\r\n$/, '').split('\r\n').map((l) => l.split(','));

  await test('CSV Analyzer profiles each column and downloads the profile', async () => {
    await open('csv-analyzer', csv('people.csv', 'name,age,joined,score\nAda,36,2024-01-15,9.5\nAlan,41,2024-02-01,8\nGrace,,2024-03-10,7.5\nLinus,28,2024-03-11,\nAda,36,2024-01-15,9.5\n'));
    await page.locator('.ds-col').nth(3).waitFor();
    await page.getByRole('button', { name: 'Download profile' }).and(page.locator(':enabled')).waitFor();
    const facts = await page.locator('.ds-col').evaluateAll((cards) => cards.map((c) => ({
      name: c.querySelector('.ds-col__name')?.lastChild?.textContent,
      type: c.querySelector('.ds-type')?.textContent,
      facts: Object.fromEntries([...c.querySelectorAll('.ds-facts div')].map((d) => [d.querySelector('dt').textContent, d.querySelector('dd').textContent])),
    })));
    assert(facts.map((f) => `${f.name}:${f.type}`).join('|') === 'name:Text|age:Whole number|joined:Date|score:Number', JSON.stringify(facts.map((f) => f.type)));
    // age: 36, 41, 28, 36 → mean 35.25, median 36; one blank.
    assert(facts[1].facts.Mean === '35.25' && facts[1].facts.Median === '36' && facts[1].facts.Empty === '1 (20%)', JSON.stringify(facts[1].facts));
    assert(facts[2].facts.Earliest === '2024-01-15' && facts[2].facts.Latest === '2024-03-11', JSON.stringify(facts[2].facts));
    const summary = await page.locator('.ds-summary .stat').allTextContents();
    assert(summary.includes('Rows5') && summary.includes('Repeated rows1'), summary.join('|'));
    assert(await page.locator('.ds-hist svg rect').count() > 0, 'a histogram is drawn');
    const out = await download(page, () => page.getByRole('button', { name: 'Download profile' }).click());
    assert(out.name === 'people-profile.csv', out.name);
    const lines = out.bytes.toString('utf8').split('\r\n');
    assert(lines[0].startsWith('Column,Type,Filled,Empty,Missing markers'), lines[0]);
    assert(lines[2].startsWith('age,Whole number,4,1,0,0,3,28,41,35.25,36,'), lines[2]);
  });

  await test('CSV Analyzer explains files it cannot read, and reads pasted text', async () => {
    await go('csv-analyzer');
    await page.locator('[data-testid="file-input"]').setInputFiles([{ name: 'book.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 1, 2, 3]) }]);
    await page.getByText('Could not open this file').waitFor();
    await page.getByText(/In Excel, use Save As and choose CSV/).waitFor();
    await page.getByLabel('Or paste CSV text', { exact: true }).fill('city;temp\nOslo;-3\nRome;14\nCairo;25');
    await page.getByRole('button', { name: 'Open pasted text' }).click();
    await page.getByText('Separator: Semicolon').waitFor();
    await page.locator('.ds-col').nth(1).waitFor();
    assert((await page.locator('.ds-col').nth(1).locator('.ds-type').textContent()) === 'Whole number', 'temp is numbers');
    // Turning the header off makes the names a row of data.
    await page.getByRole('switch', { name: 'First row is the header' }).click();
    await page.locator('.ds-summary .stat', { hasText: 'Rows' }).getByText('4').waitFor();
  });

  const sales = 'Region,Revenue,Units\nNorth,100,1\nSouth,50,2\nNorth,25,3\nEast,75,4\n';
  await test('CSV Charts draws a bar chart with values for the keyboard, and saves SVG and PNG', async () => {
    await open('csv-charts', csv('sales.csv', sales));
    const chart = page.getByRole('img', { name: 'Bar chart: Sum of Revenue by Region' });
    await chart.waitFor();
    assert(await chart.locator('path[style*="--chart-1"]').count() === 3, 'three bars in the first chart colour');
    await chart.focus();
    await page.keyboard.press('ArrowRight');
    const tip = await page.locator('.ds-tip').textContent();
    assert(tip.includes('North') && tip.includes('125'), tip);
    await page.keyboard.press('ArrowRight');
    assert((await page.locator('.ds-tip').textContent()).includes('South'), 'arrow moves to the next bar');
    await page.getByText('Show the numbers as a table').click();
    const cells = await page.locator('.ds-details tbody td').allTextContents();
    assert(cells.join('|') === 'North|125|South|50|East|75', cells.join('|'));

    await page.getByRole('radio', { name: 'SVG' }).click();
    const svg = await download(page, () => page.getByRole('button', { name: 'Download SVG' }).click());
    const text = svg.bytes.toString('utf8');
    assert(svg.name === 'sales-chart.svg' && text.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"'), svg.name);
    assert(text.includes('>Sum of Revenue by Region</text>') && !text.includes('var(') && /fill="rgb\(/.test(text), 'real colours and the title');
    await page.getByRole('radio', { name: 'PNG' }).click();
    const png = await download(page, () => page.getByRole('button', { name: 'Download PNG' }).click());
    assert(png.name === 'sales-chart.png' && png.bytes.readUInt32BE(0) === 0x89504e47, png.name);
    assert(png.bytes.readUInt32BE(16) === 1920 && png.bytes.readUInt32BE(20) === 1080, 'drawn at twice 960 by 540');
  });

  await test('CSV Charts switches to pie, line and scatter, and explains what cannot be drawn', async () => {
    await open('csv-charts', csv('sales.csv', sales));
    await page.getByRole('radio', { name: 'Pie' }).click();
    const pie = page.getByRole('img', { name: 'Pie chart: Sum of Revenue by Region' });
    await pie.waitFor();
    const labels = await pie.locator('text').allTextContents();
    assert(labels.some((l) => /North\s+50%/.test(l)) && labels.some((l) => /South\s+20%/.test(l)), labels.join('|'));
    await page.getByRole('radio', { name: 'Scatter' }).click();
    await page.getByText(/A scatter chart needs numbers or dates across the bottom/).waitFor();
    await page.getByLabel('Across the bottom (X)', { exact: true }).selectOption({ label: 'Units (whole number)' });
    const dots = page.getByRole('img', { name: 'Scatter chart: Revenue by Units' });
    await dots.waitFor();
    assert(await dots.locator('circle').count() === 4, 'one dot per row');
    await page.getByRole('radio', { name: 'Line' }).click();
    await page.getByRole('checkbox', { name: 'Revenue' }).uncheck();
    await page.getByText('Choose a column of numbers to plot.').waitFor();
    await page.getByRole('radio', { name: 'Count rows' }).click();
    await page.getByRole('img', { name: 'Line chart: Rows by Units' }).waitFor();
  });

  const messy = 'Full name,Email,City\n  ada lovelace ,ADA@EXAMPLE.COM,london\nGrace Hopper,grace@example.com, New York \n,,\nGrace Hopper,grace@example.com, New York \nalan turing,alan@example.com,\n';
  await test('CSV Cleaner runs steps in order, undoes one, and downloads every row', async () => {
    await go('csv-cleaner');
    await page.getByLabel('Or paste CSV text', { exact: true }).fill(messy);
    await page.getByRole('button', { name: 'Open pasted text' }).click();
    await page.getByRole('heading', { name: 'Steps' }).waitFor();
    const add = () => page.getByRole('button', { name: 'Add step' }).click();
    await add(); // Trim spaces in every column (the first choice).
    await page.getByLabel('Next step', { exact: true }).selectOption('dropEmpty'); await add();
    await page.getByLabel('Next step', { exact: true }).selectOption('dedupe'); await add();
    await page.getByLabel('Next step', { exact: true }).selectOption('case');
    await page.getByLabel('Column', { exact: true }).selectOption('Full name');
    await add();
    await page.getByLabel('Next step', { exact: true }).selectOption('fill');
    await page.getByLabel('Column', { exact: true }).selectOption('City');
    await page.getByLabel('Value', { exact: true }).fill('Unknown');
    await add();
    await page.getByLabel('Next step', { exact: true }).selectOption('split');
    await page.getByLabel('Column', { exact: true }).selectOption('Full name');
    await add();
    const effects = await page.locator('.ds-step__effect').allTextContents();
    assert(effects.join('|') === 'Trimmed 3 cells|Removed 1 row|Removed 1 row, keeping the first of each|Changed 2 cells|Filled 1 cell|Split 3 cells into 2 columns', effects.join('|'));
    await page.getByText('3 rows (was 5), 4 columns (was 3)').waitFor();
    const head = await page.locator('.ds-table thead th').allTextContents();
    assert(head.join('|') === '#|Full name 1|Full name 2|Email|City', head.join('|'));
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'pasted-cleaned.csv', out.name);
    const rows = rowsOf(out.bytes);
    assert(JSON.stringify(rows) === JSON.stringify([
      ['Full name 1', 'Full name 2', 'Email', 'City'], ['Ada', 'Lovelace', 'ADA@EXAMPLE.COM', 'london'], ['Grace', 'Hopper', 'grace@example.com', 'New York'], ['Alan', 'Turing', 'alan@example.com', 'Unknown'],
    ]), JSON.stringify(rows));
    // Undo the split: the name is one column again, and the later steps still apply.
    await page.getByRole('button', { name: /^Undo step 6: Split Full name/ }).click();
    await page.getByText('3 rows (was 5), 3 columns').waitFor();
    assert((await page.locator('.ds-table tbody tr').first().textContent()).includes('Ada Lovelace'), 'joined again');
    // A step that cannot run says why instead of failing.
    await page.getByLabel('Next step', { exact: true }).selectOption('replace');
    await page.getByRole('switch', { name: 'Use a pattern (regular expression)' }).click();
    await page.getByLabel('Find', { exact: true }).fill('(');
    await add();
    await page.locator('.ds-step--problem').getByText(/This pattern is not valid/).waitFor();
  });

  await test('CSV Sort and Filter keeps 100,000 rows fast, sorts numbers as numbers and saves the visible rows', async () => {
    const lines = ['id,city,score'];
    const scores = [];
    for (let i = 1; i <= 100_000; i++) { const s = (i * 7919) % 100_003; scores.push([i, i % 10, s]); lines.push(`${i},City ${i % 10},${s}`); }
    const started = Date.now();
    await open('csv-sort-and-filter', csv('big.csv', `${lines.join('\n')}\n`));
    await page.getByText('Showing 100,000 of 100,000 rows').waitFor({ timeout: 20000 });
    assert(Date.now() - started < 20000, 'opens within 20 s');
    assert(await page.locator('.ds-grid tbody tr').count() < 120, 'only the rows in view are drawn');
    const score = page.getByRole('button', { name: 'score', exact: true });
    await score.click();
    await score.click();
    await page.locator('th[aria-sort="descending"]', { hasText: 'score' }).waitFor();
    const sorted = [...scores].sort((a, b) => b[2] - a[2]);
    const firstRow = async () => (await page.locator('.ds-grid tbody tr:not(.ds-spacer)').first().locator('td').allTextContents()).join('|');
    await page.waitForFunction((want) => document.querySelector('.ds-grid tbody tr:not(.ds-spacer) td:last-child')?.textContent === want, String(sorted[0][2]));
    assert(await firstRow() === `${sorted[0][0]}|${sorted[0][0]}|City ${sorted[0][1]}|${sorted[0][2]}`, await firstRow());
    // Scrolling to the end shows the smallest score.
    await page.locator('.ds-grid').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction((want) => [...document.querySelectorAll('.ds-grid tbody td:last-child')].some((td) => td.textContent === want), String(sorted.at(-1)[2]));

    await page.getByLabel('Search every cell', { exact: true }).fill('City 3');
    await page.getByText('Showing 10,000 of 100,000 rows').waitFor();
    await page.getByRole('button', { name: 'Add filter' }).click();
    await page.getByLabel('Filter 1 column', { exact: true }).selectOption({ label: 'score' });
    await page.getByLabel('Filter 1 test', { exact: true }).selectOption('gt');
    await page.getByLabel('Filter 1 value', { exact: true }).fill('90000');
    const want = scores.filter(([, c, s]) => c === 3 && s > 90000).sort((a, b) => b[2] - a[2]);
    await page.getByText(`Showing ${want.length.toLocaleString('en-US')} of 100,000 rows`).waitFor();
    await page.getByLabel('Filter 1 value', { exact: true }).fill('ninety');
    await page.getByText('score: “ninety” is not a number.').waitFor();
    await page.getByLabel('Filter 1 value', { exact: true }).fill('90000');
    await page.getByText(`Showing ${want.length.toLocaleString('en-US')} of 100,000 rows`).waitFor();
    const out = await download(page, () => page.getByRole('button', { name: 'Download rows' }).click());
    assert(out.name === 'big-filtered.csv', out.name);
    const rows = rowsOf(out.bytes);
    assert(rows.length === want.length + 1 && rows[1][2] === String(want[0][2]) && rows.at(-1)[2] === String(want.at(-1)[2]), `${rows.length} rows`);
  });

  await test('Mock Data Generator makes the same data for a seed, in every format', async () => {
    await go('mock-data-generator');
    const output = page.getByLabel('Generated data', { exact: true });
    await page.waitForFunction(() => document.querySelector('#ds-mock-output')?.value.includes('"first_name":'));
    assert((await output.inputValue()).trimStart().startsWith('[\n  {\n    "id": 1,'), 'JSON array of users');
    await page.getByRole('radio', { name: 'Products' }).click();
    await page.getByRole('radio', { name: 'CSV' }).click();
    await page.getByLabel('How many rows', { exact: true }).fill('250');
    await page.getByLabel('Seed', { exact: true }).fill('e2e');
    await page.waitForFunction(() => document.querySelector('#ds-mock-output')?.value.startsWith('id,sku,name,category,price,stock,rating,colour,available'));
    const a = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    const b = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(a.name === 'products.csv', a.name);
    const lines = a.bytes.toString('utf8').trimEnd().split('\r\n');
    assert(lines.length === 251 && lines[1].startsWith('1,') && lines[250].startsWith('250,'), `${lines.length} lines`);
    assert(a.bytes.equals(b.bytes), 'the same seed gives the same file');
    await page.getByRole('button', { name: 'New seed' }).click();
    await page.waitForFunction((first) => !document.querySelector('#ds-mock-output')?.value.includes(first), lines[1]);

    await page.getByRole('radio', { name: 'SQL' }).click();
    await page.waitForFunction(() => document.querySelector('#ds-mock-output')?.value.startsWith('CREATE TABLE products (\n  id INTEGER PRIMARY KEY,'));
    await page.getByRole('radio', { name: 'TypeScript' }).click();
    await page.waitForFunction(() => /^export interface Product \{\n  id: number;/.test(document.querySelector('#ds-mock-output')?.value ?? ''));
    // A setting it cannot read is named, and nothing can be saved until it is fixed.
    await page.locator('.ds-field', { has: page.locator('input[value="price"]') }).getByLabel('Range', { exact: true }).fill('cheap');
    await page.getByText('price: Write the range as two numbers, for example 5 to 500.').waitFor();
    assert(await page.getByRole('button', { name: 'Download', exact: true }).isDisabled(), 'download waits for a valid setting');
    await page.getByRole('button', { name: 'Remove price' }).click();
    await page.waitForFunction(() => { const v = document.querySelector('#ds-mock-output')?.value ?? ''; return v.includes('export interface Product') && !v.includes('price:'); });
    assert(await page.getByRole('button', { name: 'Download', exact: true }).isEnabled(), 'ready again');
  });

  await test('Data studio tools fit a phone screen with a file open', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    for (const slug of ['csv-analyzer', 'csv-charts', 'csv-cleaner', 'csv-sort-and-filter']) {
      await go(slug, phone);
      await phone.getByRole('button', { name: 'Try an example' }).click();
      await phone.locator('.bench__top').waitFor();
      await phone.waitForTimeout(400);
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 0, `${slug} overflows by ${overflow}px`);
    }
    const chartWidth = await phone.evaluate(() => document.querySelector('.ds-chart svg')?.getBoundingClientRect().width ?? 0);
    assert(chartWidth === 0 || chartWidth <= 390, `chart ${chartWidth}px wide`);
    await go('mock-data-generator', phone);
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(overflow <= 0, `mock data generator overflows by ${overflow}px`);
    await phone.close();
  });
}
