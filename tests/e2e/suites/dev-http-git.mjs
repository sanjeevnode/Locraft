// Batch dev-http-git: request builders (live forms), the curl converter and URL tools (text in, text out),
// the git helpers, and the reference tables.
export default async function devHttpGit(t) {
  const { test, assert, page, base, download } = t;

  const field = (label) => page.getByLabel(label, { exact: true });
  const input = () => page.locator('.text-panels textarea').first();
  const output = () => page.locator('.text-panels textarea[readonly]');
  /** Checks a value read from the page until it passes (the page's CSP forbids building functions inside it). */
  async function poll(read, check) {
    const end = Date.now() + 5000;
    let last;
    for (;;) {
      last = await read();
      if (check(last)) return { ok: true, last };
      if (Date.now() > end) return { ok: false, last };
      await page.waitForTimeout(100);
    }
  }
  const resultText = () => page.evaluate(() => document.querySelector('.text-panels textarea[readonly]')?.value ?? '(no result box)');
  /** Waits until the result box holds text that passes the check, and says what it held when it does not. */
  async function expectOutput(check, what) {
    const r = await poll(resultText, check);
    if (!r.ok) throw new Error(`${what}; the result is:\n${r.last.slice(0, 600)}`);
  }
  async function expectRow(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.kv__row')].some((r) => r.querySelector('.kv__key')?.textContent === l && r.querySelector('.kv__value')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.kv__row')].map((r) => `${r.querySelector('.kv__key')?.textContent}=${r.querySelector('.kv__value')?.textContent}`).join(' | '));
      throw new Error(`row "${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  async function expectStat(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  /** The result table as rows of cell text, header first. */
  const table = () => page.evaluate(() => [...document.querySelectorAll('.result-table tr')].map((r) => [...r.children].map((c) => c.textContent)));
  async function expectTable(check, what) {
    const r = await poll(table, (rows) => rows.length > 0 && check(rows));
    if (!r.ok) throw new Error(`${what}; the table is: ${JSON.stringify(r.last.slice(0, 4))}`);
  }

  await test('cURL Generator builds a quoted command live and keeps the password out of history', async () => {
    await page.goto(`${base}/tools/curl-generator`);
    // The defaults already give a command, with no Generate button.
    await expectOutput((v) => v.startsWith('curl https://api.example.com/v1/users \\\n') && v.includes("-H 'Content-Type: application/json'") && v.trim().endsWith('-L'), 'default command');
    assert(await page.getByRole('button', { name: 'Generate' }).count() === 0, 'no Generate button');
    await field('Method').selectOption('PUT');
    await field('URL').fill("https://api.example.com/v1/notes?tag=it's");
    await field('Headers, one per line').fill('X-Request-ID: 42');
    await page.getByRole('radio', { name: 'Form' }).click();
    await field('Body').fill('title=Shopping list\nnote=milk & eggs');
    await page.getByRole('radio', { name: 'Basic' }).click();
    await field('Username').fill('ada');
    await field('Password').fill('s3cret pass');
    await page.getByRole('radio', { name: 'All on one line' }).click();
    await expectOutput((v) => v === "curl -X PUT 'https://api.example.com/v1/notes?tag=it'\\''s' -H 'X-Request-ID: 42' -u 'ada:s3cret pass' --data-urlencode 'title=Shopping list' --data-urlencode 'note=milk & eggs' -L", 'single-line PUT with form data and basic auth');
    await page.getByText('It contains your password').waitFor();
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'request.sh' && out.bytes.toString().startsWith('curl -X PUT'), out.name);
    const saved = await page.evaluate(() => JSON.stringify(localStorage));
    assert(!saved.includes('s3cret'), 'the password is not stored');
    // curl would read [status] as a URL pattern, so -g is added.
    await field('URL').fill('https://api.example.com/v1/notes?filter[status]=open');
    await expectOutput((v) => v.startsWith("curl -X PUT -g 'https://api.example.com/v1/notes?filter[status]=open' "), '-g for a URL with brackets');
    await field('URL').fill("https://api.example.com/v1/notes?tag=it's");
    // Skipping certificate checks is flagged.
    await page.getByRole('switch', { name: 'Skip certificate checks (-k)' }).click();
    await page.getByText('Certificate checks are off', { exact: false }).first().waitFor();
    await expectOutput((v) => v.includes(' -k'), '-k added');
    // The converter reads the generated command back as the same request.
    const command = await output().inputValue();
    await page.goto(`${base}/tools/curl-converter`);
    await input().fill(command);
    await expectOutput((v) => v.includes("await fetch('https://api.example.com/v1/notes?tag=it\\'s', {") && v.includes("method: 'PUT',") && v.includes("title: 'Shopping list',") && v.includes("note: 'milk & eggs',"), 'the same request as fetch code');
    await page.getByText('Certificate checks stay on', { exact: false }).first().waitFor();
  });

  await test('cURL Converter turns a pasted command into fetch, Python and Go, and explains what it leaves out', async () => {
    await page.goto(`${base}/tools/curl-converter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectOutput((v) => v.includes("await fetch('https://api.example.com/v1/users?team=core', {") && v.includes("'Authorization': 'Bearer YOUR_TOKEN',") && v.includes("name: 'Ada Lovelace',"), 'fetch code');
    await expectStat('Method', 'POST');
    await expectStat('Body', 'JSON');
    await field('Convert to').selectOption('python');
    await expectOutput((v) => v.startsWith('import requests') && v.includes("    'active': True,") && v.includes('json=payload,'), 'Python code');
    const py = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(py.name === 'request.py', py.name);
    await field('Convert to').selectOption('go');
    await expectOutput((v) => v.startsWith('package main') && v.includes('http.NewRequest(http.MethodPost,'), 'Go code');
    await input().fill("curl -sS --proxy http://proxy:8080 -X DELETE https://api.example.com/v1/items/7 \\\n  -H 'Authorization: Bearer abc' -o out.json");
    await expectOutput((v) => v.includes('http.MethodDelete') && v.includes('"https://api.example.com/v1/items/7"'), 'DELETE in Go');
    await page.getByText('Not converted: --proxy').waitFor();
    // Firefox writes é as \xe9 and bash reads \xc3\xa9 as UTF-8: both come out as letters.
    await field('Convert to').selectOption('python');
    await input().fill("curl 'https://x.test/p' -H 'Content-Type: text/plain' --data-raw $'caf\\xe9 na\\xc3\\xafve'");
    await expectOutput((v) => v.includes("data = 'café naïve'"), 'byte escapes read as letters');
    // JavaScript would round a 20-digit ID, so the JSON is sent as the text that was typed.
    await field('Convert to').selectOption('fetch');
    await input().fill(`curl https://x.test/orders -H 'Content-Type: application/json' -d '{"id":12345678901234567890}'`);
    await expectOutput((v) => v.includes(`body: '{"id":12345678901234567890}',`), 'JSON kept as text');
    await page.getByText('The JSON is sent as text').waitFor();
    await input().fill('wget https://example.com');
    await page.getByText('Could not read this command').waitFor();
  });

  await test('Fetch, Axios and HTTPie generators follow the form', async () => {
    await page.goto(`${base}/tools/fetch-code-generator`);
    await expectOutput((v) => v.includes("const response = await fetch('https://api.example.com/v1/users', {") && v.includes('if (!response.ok) {'), 'fetch code');
    await page.getByRole('radio', { name: 'Bearer token' }).click();
    await field('Token').fill('tok_123');
    await page.getByRole('radio', { name: 'Async function' }).click();
    await expectOutput((v) => v.startsWith('async function sendRequest() {') && v.includes("'Authorization': 'Bearer tok_123',"), 'async function with a token');
    assert(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('tok_123'), 'the token is not stored');

    await page.goto(`${base}/tools/axios-code-generator`);
    await expectOutput((v) => v.startsWith("import axios from 'axios';") && v.includes("await axios.post('https://api.example.com/v1/users', {"), 'Axios code');
    await page.getByRole('radio', { name: 'require' }).click();
    await page.getByRole('radio', { name: 'axios({ … })' }).click();
    await expectOutput((v) => v.startsWith("const axios = require('axios');") && v.includes("method: 'post',") && v.includes('sendRequest();'), 'CommonJS config call');

    await page.goto(`${base}/tools/httpie-command-generator`);
    await expectOutput((v) => v === "http --follow POST https://api.example.com/v1/users \\\n  Accept:application/json \\\n  'name=Ada Lovelace' \\\n  role=admin", 'HTTPie command');
    await page.getByRole('radio', { name: 'Form' }).click();
    await field('Body').fill('q=red shoes');
    await expectOutput((v) => v.startsWith('http --form --follow POST') && v.includes("'q=red shoes'"), 'form items');
  });

  await test('Query String Builder encodes lines into a URL and reads a URL back as a table', async () => {
    await page.goto(`${base}/tools/query-string-builder`);
    await input().fill('q=running shoes\ncolor=blue & white\nsize=10\nempty=');
    await expectOutput((v) => v === 'https://shop.example.com/search?q=running+shoes&color=blue+%26+white&size=10&empty=', 'full URL');
    await expectRow('Query string', 'q=running+shoes&color=blue+%26+white&size=10&empty=');
    await page.getByRole('radio', { name: '%20' }).click();
    await page.getByRole('switch', { name: 'Sort keys A to Z' }).click();
    await page.getByRole('switch', { name: 'Drop empty values' }).click();
    await expectRow('Query string', 'color=blue%20%26%20white&q=running%20shoes&size=10');
    // Without a base URL the result is the query string alone.
    await field('Base URL (when the input is not a URL)').fill('');
    await expectOutput((v) => v === 'color=blue%20%26%20white&q=running%20shoes&size=10', 'query string only');
    await input().fill('https://example.com/search?q=caf%C3%A9+au+lait&page=2&tag=a&tag=b#results');
    await page.getByRole('radio', { name: 'Table of parameters' }).click();
    await expectTable((rows) => JSON.stringify(rows) === JSON.stringify([['#', 'Key', 'Value'], ['1', 'page', '2'], ['2', 'q', 'café au lait'], ['3', 'tag', 'a'], ['4', 'tag', 'b']]), 'parameter table, still sorted A to Z');
    await expectStat('Read as', 'URL');
    await expectStat('Different keys', '3');
  });

  await test('URL Cleaner strips tracking tags from links in text and counts them', async () => {
    await page.goto(`${base}/tools/url-cleaner`);
    await input().fill('Sale: https://shop.example.com/item/42?color=red&utm_source=newsletter&utm_medium=email&fbclid=IwAR0\nhttps://news.example.org/story?id=7&gclid=Cj0K&si=abc.');
    await expectOutput((v) => v === 'Sale: https://shop.example.com/item/42?color=red\nhttps://news.example.org/story?id=7.', 'cleaned text');
    await expectStat('Links', '2');
    await expectStat('Parameters removed', '5');
    await expectRow('Removed', 'utm_source, utm_medium, fbclid, gclid, si');
    await page.getByRole('switch', { name: 'Keep UTM tags' }).click();
    await expectOutput((v) => v.includes('?color=red&utm_source=newsletter&utm_medium=email\n'), 'UTM tags kept');
    await page.getByRole('switch', { name: 'Remove all parameters' }).click();
    await expectOutput((v) => v === 'Sale: https://shop.example.com/item/42\nhttps://news.example.org/story.', 'every parameter removed');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'clean-links.txt' && out.bytes.toString() === 'Sale: https://shop.example.com/item/42\nhttps://news.example.org/story.', out.name);
  });

  await test('HTTP Status Codes and Headers Reference search their tables', async () => {
    await page.goto(`${base}/tools/http-status-codes`);
    await expectTable((rows) => rows[0].join('|') === 'Code|Name|Meaning|When you see it' && rows.length > 60 && rows.some((r) => r[1] === 'Client Closed Request (nginx)'), 'the full table');
    await field('Search').fill('404');
    await expectTable((rows) => rows.length === 2 && rows[1][0] === '404' && rows[1][1] === 'Not Found', 'one row for 404');
    await expectRow('Meaning', 'Nothing is at this URL.');
    await field('Search').fill('');
    await page.getByRole('radio', { name: '3xx' }).click();
    await expectTable((rows) => rows.slice(1).every((r) => r[0].startsWith('3')) && rows.some((r) => r[0] === '308'), 'only 3xx codes');
    const tsv = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(tsv.name === 'http-status-codes.tsv' && tsv.bytes.toString().includes('301\tMoved Permanently\t'), tsv.name);

    await page.goto(`${base}/tools/http-headers-reference`);
    await page.getByRole('radio', { name: 'Response' }).click();
    await field('Search').fill('cache');
    await expectTable((rows) => rows[0].join('|') === 'Header|Sent by|What it is for|Example' && rows.some((r) => r[0] === 'Cache-Control' && r[1] === 'Both') && rows.slice(1).every((r) => r[1] !== 'Request'), 'response headers about caching');
    await field('Search').fill('etag');
    await expectRow('Example', 'ETag: "v42"');
  });

  await test('Git Command Reference filters by topic and flags commands that rewrite history', async () => {
    await page.goto(`${base}/tools/git-command-reference`);
    await field('Topic').selectOption('undo');
    await expectTable((rows) => rows[0].join('|') === 'Command|What it does|Take care' && rows.some((r) => r[0] === 'git reset --hard HEAD~1' && r[2].startsWith('Loses work')), 'undo recipes with warnings');
    await page.getByText('10 commands here can lose work or rewrite history').waitFor();
    await field('Topic').selectOption('all');
    await field('Search').fill('reflog');
    await expectTable((rows) => rows.length >= 2 && rows.slice(1).every((r) => r.join(' ').toLowerCase().includes('reflog')), 'reflog commands');
    await field('Search').fill('zebra');
    await page.getByText('No commands match "zebra"').waitFor();
  });

  await test('Gitignore Generator merges the chosen templates into a .gitignore', async () => {
    await page.goto(`${base}/tools/gitignore-generator`);
    await expectOutput((v) => v.startsWith('# .gitignore for Node, macOS, Windows, Linux, VS Code') && v.includes('node_modules/'), 'default file');
    await page.getByRole('switch', { name: 'Python', exact: true }).click();
    await page.getByRole('switch', { name: 'Django', exact: true }).click();
    await field('Your own lines').fill('secrets/\n__pycache__/');
    await expectOutput((v) => v.includes('### Python ###') && v.includes('### Django ###') && v.includes('### Your own ###\nsecrets/\n'), 'Python and Django sections');
    const text = await output().inputValue();
    assert(text.split('\n').filter((l) => l === '__pycache__/').length === 1, 'no repeated patterns');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    // Chrome drops the leading dot of a download and adds .txt to plain text; the page says to rename it.
    assert(['.gitignore', 'gitignore', 'gitignore.txt'].includes(out.name) && out.bytes.toString() === text, `saved as ${out.name}`);
  });

  await test('Conventional Commit Builder checks the header and quotes the git command', async () => {
    await page.goto(`${base}/tools/conventional-commit-builder`);
    await expectRow('Header', 'feat(search): add filters to the results page');
    await page.getByText('Ready to commit').waitFor();
    await field('Type').selectOption('fix');
    await field('Scope (optional)').fill('api');
    await field('Description').fill("Fixed the user's date format.");
    await page.getByText('Drop the full stop', { exact: false }).first().waitFor();
    await field('Description').fill("handle the user's time zone");
    await field('Body (optional)').fill('Dates were shown in UTC.');
    await page.getByRole('switch', { name: 'Breaking change' }).click();
    await field('What breaks').fill('dates are now local');
    await field('Issues (optional)').fill('#42');
    await expectRow('Header', "fix(api)!: handle the user's time zone");
    await expectRow('Command', "git commit -m 'fix(api)!: handle the user'\\''s time zone' -m 'Dates were shown in UTC.' -m $'BREAKING CHANGE: dates are now local\\nCloses #42'");
    await expectOutput((v) => v === "fix(api)!: handle the user's time zone\n\nDates were shown in UTC.\n\nBREAKING CHANGE: dates are now local\nCloses #42\n", 'commit message');
    await field('Description').fill('x'.repeat(70));
    await page.getByText('The header is 81 characters').waitFor();
  });

  await test('Git Branch Name Generator makes a valid name that fits the length', async () => {
    await page.goto(`${base}/tools/git-branch-name-generator`);
    await expectRow('Branch name', 'feature/PROJ-123-add-sign-in-with-magic-links');
    await field('Type').selectOption('fix');
    await field('Ticket ID (optional)').fill('APP-9');
    await field('What the work is about').fill('Crash when the café menu is empty!');
    await expectRow('Branch name', 'fix/APP-9-crash-when-the-cafe-menu-is-empty');
    await expectRow('Create it', 'git switch -c fix/APP-9-crash-when-the-cafe-menu-is-empty');
    await field('Longest name').fill('25');
    await field('Longest name').blur();
    await expectRow('Branch name', 'fix/APP-9-crash-when-the');
    await page.getByText('Shortened to fit 25 characters').waitFor();
  });
}
