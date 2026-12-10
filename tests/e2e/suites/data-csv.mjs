// Batch data-csv: CSV tools (text in, text out, tables of results, opened files, downloads), the Mock CSV
// Generator (a generator with a Generate button) and the two SQL helpers.
export default async function dataCsv(t) {
  const { test, assert, page, base, downloadNamed } = t;

  async function expectStat(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 8000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  async function expectRow(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.kv__row')].some((r) => r.querySelector('.kv__key')?.textContent === l && r.querySelector('.kv__value')?.textContent === v), [label, value], { timeout: 8000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.kv__row')].map((r) => `${r.querySelector('.kv__key')?.textContent}=${r.querySelector('.kv__value')?.textContent}`).join(' | '));
      throw new Error(`row "${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  /** Waits until the result text box holds exactly this text. */
  async function expectOutput(text) {
    try {
      await page.waitForFunction((v) => document.querySelector('.text-panels textarea[readonly]')?.value === v, text, { timeout: 8000 });
    } catch {
      const now = await page.evaluate(() => document.querySelector('.text-panels textarea[readonly]')?.value);
      throw new Error(`output should be ${JSON.stringify(text)}; shown: ${JSON.stringify(now)}`);
    }
  }
  /** The result table as rows of cell texts, header first. */
  async function tableCells() {
    await page.locator('.result-table tbody tr').first().waitFor({ timeout: 8000 });
    return page.locator('.result-table tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
  }
  const input = () => page.getByLabel('Input', { exact: true });
  const field = (label) => page.getByLabel(label, { exact: true });
  const toggle = (name) => page.getByRole('switch', { name, exact: true });

  await test('CSV Delimiter Converter and TSV to CSV quote cells for their new delimiter', async () => {
    await page.goto(`${base}/tools/csv-delimiter-converter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectOutput('name;city;amount\nRuiz, Ana;Lisbon;1,250.00\nBen Okafor;Accra;980.50\nChloe Martin;Lyon;2,100.00');
    await expectRow('From', 'Comma (detected)');
    await expectStat('Rows', '4');
    await input().fill('a;b\n"x;y";1,5');
    await field('To').selectOption(',');
    await expectOutput('a,b\nx;y,"1,5"');
    await page.getByText('1 cell contains commas').waitFor();
    const out = await downloadNamed(page, 'data.csv');
    assert(out.bytes.toString() === 'a,b\nx;y,"1,5"', out.bytes.toString());

    await page.goto(`${base}/tools/tsv-to-csv`);
    await input().fill('name\tnote\nAna\tsaid "hi", then left\nBen\tok');
    await expectOutput('name,note\nAna,"said ""hi"", then left"\nBen,ok');
    await page.getByRole('radio', { name: 'Semicolons' }).click();
    await page.getByRole('radio', { name: 'Every cell' }).click();
    await expectOutput('"name";"note"\n"Ana";"said ""hi"", then left"\n"Ben";"ok"');
    // Quotes that do not follow Excel's rules stay plain characters instead of swallowing the rest of the file.
    await page.getByRole('radio', { name: 'Commas' }).click();
    await page.getByRole('radio', { name: 'Only where needed' }).click();
    await input().fill('size\tname\n5" screen\tTV\n"Big" one\tBox');
    await expectOutput('size,name\n"5"" screen",TV\n"""Big"" one",Box');
    await page.getByText('Quotes kept as plain characters').waitFor();
  });

  await test('CSV Formatter fixes the line endings of an opened file and lines up columns', async () => {
    await page.goto(`${base}/tools/csv-formatter`);
    const csv = 'name , city\r\n Ana ,"Lisbon"\n\r\n,\r\nBartholomew,"Rio, BR"\r\n';
    await page.locator('.text-panels input[type=file]').setInputFiles({ name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await expectOutput('name,city\nAna,Lisbon\nBartholomew,"Rio, BR"\n');
    await expectStat('Cells trimmed', '3');
    await expectStat('Rows removed', '2');
    await expectRow('Line endings', 'Mixed → CRLF');
    await field('Line endings').selectOption('crlf');
    const file = await downloadNamed(page, 'formatted.csv');
    assert(file.bytes.toString() === 'name,city\r\nAna,Lisbon\r\nBartholomew,"Rio, BR"\r\n', JSON.stringify(file.bytes.toString()));
    await toggle('Align columns for reading').click();
    await expectOutput('name,        city\nAna,         Lisbon\nBartholomew, "Rio, BR"');
    await page.getByText('A view for reading').waitFor();
  });

  await test('CSV Validator shows the problems in a table with row numbers', async () => {
    await page.goto(`${base}/tools/csv-validator`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Errors', '3');
    await expectStat('Warnings', '1');
    await page.getByText('3 errors and 1 warning').waitFor();
    await expectRow('Rows with problems', '3-6');
    const cells = await tableCells();
    assert(cells[0].join('|') === 'Row|Col|Problem|Severity|How to fix', cells[0].join('|'));
    assert(cells[2].join('|') === '4||1 cell, expected 4; uses semicolons|Error|Separate this row with commas', cells[2].join('|'));
    assert(cells[4].slice(0, 4).join('|') === '6|15|Quote never closed|Error', cells[4].join('|'));
    await input().fill('id,name\n1,Ana\n2,Ben');
    await page.getByText('No problems found').waitFor();
    assert(await page.locator('.result-table').count() === 0, 'no table when the file is clean');
  });

  await test('CSV to SQL writes typed statements for the chosen database, and CSV to TSV shows a table', async () => {
    await page.goto(`${base}/tools/csv-to-sql`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.startsWith('CREATE TABLE "my_table" (\n  "id" INTEGER,'));
    await expectRow('Column types', 'id INTEGER, full_name TEXT, email TEXT, signed_up DATE, active BOOLEAN, balance NUMERIC(5, 2)');
    await field('Database').selectOption('sqlserver');
    await field('Table name').fill('dbo.customers');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes("(2, N'Ben O''Neill', N'ben@example.org', '2024-05-02', 0, 0),"));
    await expectRow('Column types', 'id INT, full_name NVARCHAR(255), email NVARCHAR(255), signed_up DATE, active BIT, balance DECIMAL(5, 2)');
    const sql = await downloadNamed(page, 'dbo_customers.sql');
    assert(sql.bytes.toString().startsWith('CREATE TABLE [dbo].[customers] (\n  [id] INT,'), sql.bytes.toString().slice(0, 80));

    await page.goto(`${base}/tools/csv-to-tsv`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    const cells = await tableCells();
    assert(cells[2].join('|') === 'Notebook|Line one line two|4.50', cells[2].join('|'));
    await expectStat('Cells changed', '1');
    const tsv = await downloadNamed(page, 'data.tsv');
    assert(tsv.bytes.toString().split('\n')[1] === 'Desk lamp\tWarm light, 3 levels\t34.90', tsv.bytes.toString());
  });

  await test('CSV Column Merger and Splitter join and split columns by name or number', async () => {
    await page.goto(`${base}/tools/csv-column-merger`);
    await input().fill('first,last,city\nAna,Ruiz,Lisbon\nBen,,Accra');
    await field('Columns to join').fill('last, first');
    await field('Join with').selectOption('comma');
    await field('New column name').fill('name');
    await page.getByRole('radio', { name: 'Remove' }).click();
    await page.getByRole('radio', { name: 'Where the first was' }).click();
    await expectOutput('name,city\n"Ruiz, Ana",Lisbon\nBen,Accra');
    await field('Columns to join').fill('phone');
    await page.getByText('No column is named “phone”. The columns are “first”, “last”, “city”.').waitFor();

    await page.goto(`${base}/tools/csv-column-splitter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('New columns', '3');
    await field('Max parts (0 = no limit)').fill('2');
    await page.getByRole('radio', { name: 'The end' }).click();
    await field('New column names').fill('first_name, last_name');
    await page.getByRole('radio', { name: 'Remove' }).click();
    await expectOutput('first_name,last_name,email\nAna,Ruiz,ana@example.com\nMary Ann,Smith,mary@example.org\nBen,Okafor,ben@example.net');
  });

  await test('CSV Missing Values and Duplicate Row Finder report per column and per row', async () => {
    await page.goto(`${base}/tools/csv-missing-values`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Missing cells', '7');
    await expectStat('Share missing', '28%');
    await expectRow('Rows with gaps', '2-4, 6');
    const cells = await tableCells();
    assert(cells[4].join('|') === '4|phone|3|60%|blank 1, N/A 1, - 1', cells[4].join('|'));
    await field('Also count as missing').fill('');
    await expectStat('Missing cells', '3');

    await page.goto(`${base}/tools/csv-duplicate-row-finder`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Duplicates', '1');
    const rows = await tableCells();
    assert(rows[1].slice(0, 3).join('|') === '5|3|Ben Okafor', rows[1].join('|'));
    await toggle('Ignore upper and lower case').click();
    await expectStat('Duplicates', '2');
    await page.getByRole('radio', { name: 'Unique rows' }).click();
    await expectOutput('name,email,city\nAna Ruiz,ana@example.com,Lisbon\nBen Okafor,ben@example.org,Accra\nChloe Martin,chloe@example.net,Lyon');
    await page.getByRole('radio', { name: 'Key columns' }).click();
    await field('Key columns').fill('city');
    await expectStat('Duplicates', '2');
    await expectOutput('name,email,city\nAna Ruiz,ana@example.com,Lisbon\nBen Okafor,ben@example.org,Accra\nChloe Martin,chloe@example.net,Lyon');
    // Rows with an empty key are not copies of each other.
    await input().fill('name,city\nAna,\nBen,\nCara,Lyon\nDan,lyon');
    await expectStat('Duplicates', '1');
    await page.getByText('2 rows have empty key columns').waitFor();
    await expectOutput('name,city\nAna,\nBen,\nCara,Lyon');
  });

  await test('Mock CSV Generator makes the same rows again from a seed', async () => {
    await page.goto(`${base}/tools/mock-csv-generator`);
    await field('Rows').fill('50');
    await field('Seed').fill('demo');
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length === 51);
    const first = await page.locator('.text-panels textarea[readonly]').inputValue();
    const lines = first.split('\n');
    assert(lines[0] === 'id,name,email,company,city,country,plan,seats,price,signed_up,account_id', lines[0]);
    assert(lines[1].startsWith('1,') && lines[50].startsWith('50,'), 'row ids');
    assert(lines.slice(1).every((l) => /@example\.(com|org|net),/.test(l)), 'reserved email domains');
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.waitForTimeout(300);
    assert(await page.locator('.text-panels textarea[readonly]').inputValue() === first, 'same seed, same rows');
    await expectRow('Seed', 'demo');
    const file = await downloadNamed(page, 'mock-data.csv');
    assert(file.bytes.toString() === first, 'download matches');
    await field('Fields (one per line)').fill('id: row\nphone: phone');
    await page.getByText('Line 2: “phone” is not a field type.', { exact: false }).waitFor();
  });

  await test('SQL IN Clause Generator and SQL Minifier', async () => {
    await page.goto(`${base}/tools/sql-in-clause-generator`);
    await input().fill("Lisbon\nO'Hare\nAccra\nLisbon");
    await field('Column name (optional)').fill('city');
    await field('Order').selectOption('asc');
    await expectOutput("city IN ('Accra', 'Lisbon', 'O''Hare')");
    await expectStat('Duplicates removed', '1');
    await input().fill('5, 3, 9, 1');
    await field('Values per list (0 = no limit)').fill('2');
    await expectOutput('(city IN (1, 3)\n OR city IN (5, 9))');
    await expectStat('Lists', '2');

    await page.goto(`${base}/tools/sql-minifier`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectOutput("SELECT o.id,c.name AS customer,o.total FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.created_at>=CURRENT_DATE-30 AND c.note<>'Do not -- remove' ORDER BY o.total DESC;");
    await expectStat('Comments removed', '2');
    const min = await downloadNamed(page, 'minified.sql');
    assert(min.bytes.toString().endsWith('DESC;'), 'downloaded');
    await input().fill("SELECT 1;\nSELECT 'oops");
    await page.getByText('A string that starts on line 2, column 8 is never closed.').waitFor();
  });
}
