// Batch data-json: text-in, text-out JSON tools (escape, flatten, schema, TypeScript, SQL, JSONPath, YAML),
// the two-input JSON Diff with its table, the Mock JSON Generator, and the XML and YAML developer tools.
// Every check reads real results: output text, table cells, figures, messages or the downloaded file.
export default async function dataJson(t) {
  const { test, assert, page, base, download } = t;
  const input = () => page.locator('.text-panels textarea').first();
  const output = () => page.locator('.text-panels textarea[readonly]');
  const field = (label) => page.getByLabel(label, { exact: true });
  const toggle = (name) => page.getByRole('switch', { name, exact: true });
  const radio = (name) => page.getByRole('radio', { name, exact: true });

  /** Waits until the result box holds text that passes the check (run here, not in the page), and says what it held when it does not. */
  async function outputMatches(check, what) {
    const end = Date.now() + 5000;
    let now = null;
    while (Date.now() < end) {
      now = await page.evaluate(() => document.querySelector('.text-panels textarea[readonly]')?.value ?? null);
      try { if (now !== null && check(now)) return; } catch { /* not there yet */ }
      await page.waitForTimeout(100);
    }
    throw new Error(`${what}; the result was: ${now === null ? 'no result box' : now.slice(0, 400)}`);
  }
  const outputIs = (value) => outputMatches((v) => v === value, `result should be ${JSON.stringify(value).slice(0, 200)}`);
  async function statIs(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  async function alertSays(title, text) {
    const box = page.locator('.lc-alert', { has: page.locator('.lc-alert__title', { hasText: title }) });
    await box.first().waitFor({ timeout: 5000 });
    if (text) {
      const got = await box.first().locator('.lc-alert__text').textContent();
      assert(text instanceof RegExp ? text.test(got) : got === text, `"${title}" says: ${got}`);
    }
  }
  /** The table under Result: header and rows of cell text. */
  async function table() {
    await page.locator('.result-table td').first().waitFor({ timeout: 5000 });
    return page.evaluate(() => {
      const t = document.querySelector('.result-table table');
      return { head: [...t.querySelectorAll('th')].map((c) => c.textContent), rows: [...t.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent)) };
    });
  }

  await test('JSON Escape and JSON Unescape round-trip text and point at bad escapes', async () => {
    await page.goto(`${base}/tools/json-escape`);
    await input().fill('Say "hi"\n\tC:\\temp é');
    await outputIs('"Say \\"hi\\"\\n\\tC:\\\\temp é"');
    await toggle('Escape non-ASCII as \\uXXXX').click();
    await toggle('Add the surrounding quotes').click();
    await outputIs('Say \\"hi\\"\\n\\tC:\\\\temp \\u00e9');
    await statIs('Characters in', '19');
    const escaped = await output().inputValue();

    await page.goto(`${base}/tools/json-unescape`);
    await input().fill(escaped);
    await outputIs('Say "hi"\n\tC:\\temp é');
    await input().fill('"first line\\nsecond \\q line"');
    await alertSays('This is not a valid JSON string', /^Line 1, column 21: \\q is not a JSON escape/);
    await input().fill('"{\\"tools\\":[\\"json\\"]}"');
    await toggle('Format the result when it is JSON').click();
    await outputIs('{\n  "tools": [\n    "json"\n  ]\n}');
  });

  await test('JSON Flatten and JSON Unflatten follow the separator and index options', async () => {
    await page.goto(`${base}/tools/json-flatten`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await outputMatches((v) => v.includes('"user.address.city": "London"') && v.includes('"user.roles.1": "editor"'), 'dot paths');
    await statIs('Keys', '7');
    await statIs('Deepest level', '3');
    await field('Separator').selectOption('/');
    await radio('In brackets: a[0]').click();
    await outputMatches((v) => v.includes('"user/address/city"') && v.includes('"user/roles[0]": "admin"'), 'slash paths with brackets');
    const file = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    const flat = JSON.parse(file.bytes.toString());
    assert(file.name === 'flattened.json' && flat['user/roles[1]'] === 'editor' && Array.isArray(flat.tags), `${file.name}: ${file.bytes}`);
    await input().fill('{"a": 1');
    await alertSays('This is not valid JSON', 'Line 1, column 8: Expected "," or "}"');

    await page.goto(`${base}/tools/json-unflatten`);
    await field('Separator').selectOption('/');
    await input().fill(JSON.stringify(flat));
    await outputMatches((v) => { const o = JSON.parse(v); return o.user.roles[1] === 'editor' && o.user.address.city === 'London' && Array.isArray(o.tags); }, 'nested again');
    await field('Separator').selectOption('.');
    await input().fill('{"items.0.id": 1, "items.2.id": 3}');
    await alertSays('1 gap filled with null');
    await outputMatches((v) => JSON.parse(v).items[1] === null, 'a gap is null');
  });

  await test('JSON Schema Generator and JSON to TypeScript read the sample', async () => {
    await page.goto(`${base}/tools/json-schema-generator`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await field('Title').fill('Person list');
    await outputMatches((v) => {
      const s = JSON.parse(v);
      return s.$schema === 'https://json-schema.org/draft/2020-12/schema' && s.title === 'Person list' && s.items.properties.joined.format === 'date-time'
        && s.items.properties.website.type.join() === 'string,null' && !s.items.required.includes('nickname');
    }, 'schema with formats, nullable and optional keys');
    await statIs('Required', '11');
    await toggle('Allow keys the sample does not have').click();
    await outputMatches((v) => JSON.parse(v).items.additionalProperties === false, 'closed objects');

    await page.goto(`${base}/tools/json-to-typescript`);
    await input().fill('{"id": 1, "owner": {"name": "Ada"}, "items": [{"sku": "a", "qty": 2}, {"sku": "b", "note": null}], "area m²": 4}');
    await field('Root name').fill('Order');
    await radio('Type aliases').click();
    await outputMatches((v) => v.startsWith('export type Order = {\n  id: number;\n  owner: Owner;\n  items: Item[];\n  "area m²": number;\n};') && v.includes('  qty?: number;') && v.includes('  note?: null;'), 'type aliases with optional keys and a quoted name');
    await statIs('Types', '3');
  });

  await test('JSON to SQL writes each dialect and downloads the script', async () => {
    await page.goto(`${base}/tools/json-to-sql`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await outputMatches((v) => v.includes('"id" INTEGER NOT NULL PRIMARY KEY') && v.includes("'Flann O''Brien'"), 'PostgreSQL');
    await field('Database').selectOption('mysql');
    await field('Table name').fill('people');
    await field('Rows per INSERT').fill('2');
    await outputMatches((v) => v.includes('CREATE TABLE `people`') && v.includes('`tags` JSON NOT NULL') && (v.match(/INSERT INTO `people`/g) || []).length === 2, 'MySQL in two batches');
    await statIs('Statements', '3');
    const file = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(file.name === 'people.sql' && file.bytes.toString().includes("(3, 'Grace Hopper'"), file.name);
    await field('Database').selectOption('sqlserver');
    await outputMatches((v) => v.includes("N'Grace Hopper'") && v.includes('[active] BIT NOT NULL'), 'SQL Server');
    // JSON Lines, as many exports are: one record per line. A day that does not exist keeps the column as text.
    await field('Database').selectOption('postgresql');
    await field('Rows per INSERT').fill('100');
    await input().fill('{"id": 1, "due": "2024-02-29"}\n{"id": 2, "due": "2023-02-29"}\n{"id": 3, "due": null}');
    await alertSays('Read as JSON Lines: 3 values');
    await outputMatches((v) => v.includes('"due" TEXT\n);') && v.includes("(2, '2023-02-29'),\n  (3, NULL);"), 'JSON Lines rows with a text column');
    await statIs('Rows', '3');
  });

  await test('JSONPath Tester shows matches with their paths in a table', async () => {
    await page.goto(`${base}/tools/jsonpath-tester`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    let tb = await table();
    assert(tb.head.join() === 'Path,Value' && tb.rows.length === 2 && tb.rows[1][0] === '$.store.book[2].title' && tb.rows[1][1] === '"Moby Dick"', JSON.stringify(tb));
    await field('JSONPath, for example $..price or $.items[0]').fill("$..book[?(@.author =~ /tolkien/i || @.price > 12)].price");
    await page.waitForFunction(() => [...document.querySelectorAll('.result-table td')].some((c) => c.textContent === '22.99'), null, { timeout: 5000 });
    await statIs('Matches', '2');
    tb = await table();
    assert(tb.rows.map((r) => r[1]).join() === '12.99,22.99', JSON.stringify(tb.rows));
    await radio('Values as JSON').click();
    await outputIs('[\n  12.99,\n  22.99\n]');
    await field('JSONPath, for example $..price or $.items[0]').fill('$.store.book[?(@.price < )]');
    await alertSays('This JSONPath has a mistake', /^Column 26: Expected a value here/);
  });

  await test('JSON Diff lists added, removed and changed paths as a table', async () => {
    await page.goto(`${base}/tools/json-diff`);
    const boxes = page.locator('.text-panels textarea:not([readonly])');
    await boxes.nth(0).fill('{"name": "Locraft", "tags": ["a", "b"], "owner": {"id": 7, "email": "a@example.com"}}');
    await boxes.nth(1).fill('{"owner": {"id": 8, "email": "a@example.com", "team": "x"}, "tags": ["b", "a"], "name": "Locraft"}');
    await statIs('Changed', '1');
    await statIs('Added', '2');
    await statIs('Removed', '1');
    let tb = await table();
    assert(tb.head.join() === 'Change,Path,Before,After', tb.head.join());
    assert(JSON.stringify(tb.rows.slice(-2)) === JSON.stringify([['Changed', '$.owner.id', '7', '8'], ['Added', '$.owner.team', '', '"x"']]), JSON.stringify(tb.rows));
    await toggle('Ignore array order').click();
    await statIs('Added', '1');
    tb = await table();
    assert(tb.rows.length === 2 && tb.rows[0][1] === '$.owner.id', JSON.stringify(tb.rows));
    await boxes.nth(1).fill('{"name": "Locraft", "tags": ["a", "b"], "owner": {"email": "a@example.com", "id": 7}}');
    await alertSays('No differences', 'Both hold the same data. Only the order of keys or array items is different.');
    await boxes.nth(1).fill('{"name": }');
    await alertSays('The changed JSON is not valid', 'Line 1, column 10: A value is missing here');
  });

  await test('JSON to YAML and YAML Formatter write tidy YAML', async () => {
    await page.goto(`${base}/tools/json-to-yaml`);
    await input().fill('{"name": "api", "on": "yes", "ports": [80, 443], "env": {"B": 2, "A": 1}}');
    await outputIs("name: api\n'on': 'yes'\nports:\n  - 80\n  - 443\nenv:\n  B: 2\n  A: 1\n");
    await toggle('Sort keys A to Z').click();
    await radio('4 spaces').click();
    await radio('Double "').click();
    await outputIs('env:\n    A: 1\n    B: 2\nname: api\n"on": "yes"\nports:\n    - 80\n    - 443\n');

    await page.goto(`${base}/tools/yaml-formatter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await outputMatches((v) => v.includes('env:\n  LOG_LEVEL: info\n  REGION: eu-west-1\n') && v.includes('worker:\n  <<: *defaults\n  timeout: 60\n---\nservice: worker\n'), 'formatted with anchors and two documents');
    await statIs('Documents', '2');
    await alertSays('Comments are not kept');
    await input().fill('title:   "Two\\nlines"\nname: \'plain\'\nflag: "on"');
    await outputIs('title: "Two\\nlines"\nname: plain\nflag: \'on\'\n');
    await input().fill('a: b\n  c: d');
    await alertSays('This is not valid YAML', 'Line 2, column 4: Bad indentation of a mapping entry');
  });

  await test('Mock JSON Generator makes records, repeats them with a seed and explains bad fields', async () => {
    await page.goto(`${base}/tools/mock-json-generator`);
    await outputMatches((v) => { const a = JSON.parse(v); return a.length === 10 && a[9].id === 10 && /@example\.(com|org|net)$/.test(a[0].email); }, '10 records');
    const steps = await page.locator('section[aria-label="How it works"]').textContent();
    assert(steps.includes('1. Write the fields') && steps.includes('tags: word[1-3]'), `How it works: ${steps}`);
    await field('How many records').fill('25');
    await field('Seed (optional)').fill('locraft');
    await outputMatches((v) => JSON.parse(v).length === 25, '25 records');
    const first = await output().inputValue();
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.waitForTimeout(300);
    assert((await output().inputValue()) === first, 'the same seed gives the same records');
    await field('Seed (optional)').fill('');
    await outputMatches((v) => v !== first && JSON.parse(v).length === 25, 'new records without the seed');
    await field('Fields: one per line, written as name: type').fill('name: fullName\nscore: int 1-5\nmood: happy');
    await alertSays('Check the field list', /^Line 3: "happy" is not a type here/);
    await field('Fields: one per line, written as name: type').fill('n: int 1-3\nwhen: date 2024-01-01..2024-01-31');
    await radio('JSON Lines').click();
    await outputMatches((v) => v.trim().split('\n').length === 25 && v.trim().split('\n').every((l) => { const o = JSON.parse(l); return o.n >= 1 && o.n <= 3 && o.when.startsWith('2024-01-'); }), 'JSON Lines within the ranges');
    const file = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(file.name === 'mock-data.jsonl' && file.bytes.toString().trim().split('\n').length === 25, file.name);
  });

  await test('XML Minifier strips comments and whitespace and shows the parser error', async () => {
    await page.goto(`${base}/tools/xml-minifier`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await outputMatches((v) => v.startsWith('<?xml version="1.0" encoding="UTF-8"?><catalog><book id="b1" lang="en"><title>') && v.includes('<note><![CDATA[Covers <tags> & entities]]></note>') && !v.includes('<!--'), 'minified XML');
    await statIs('Comments removed', '1');
    await toggle('Remove comments').click();
    await outputMatches((v) => v.includes('<!-- Book list, updated weekly --><catalog>'), 'comment kept');
    await input().fill('<?xml-stylesheet  href="a.xsl"  type="text/xsl"?>\n<p>\n  <b>Bold</b> <i>italic</i>\n  <br/>\n</p>');
    await outputIs('<?xml-stylesheet  href="a.xsl"  type="text/xsl"?><p><b>Bold</b> <i>italic</i><br/></p>');
    await input().fill('<a>\n  <b>text</c>\n</a>');
    await alertSays('This is not well-formed XML', /^Line 2, column \d+: /);
  });
}
