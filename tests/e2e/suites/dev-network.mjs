// Batch dev-network: IP and subnet tools, chmod, cron, SemVer, user agents, browser details, MIME types, GitHub
// links (text runner, as typed input and as live forms) and the hands-on Keyboard Tester.
export default async function devNetwork(t) {
  const { test, assert, page, base, download, browser } = t;

  async function expectStat(label, value, p = page) {
    try {
      await p.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      const now = await p.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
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
  /** The table's cells, row by row (header row first). */
  const table = () => page.evaluate(() => [...document.querySelectorAll('.result-table tr')].map((tr) => [...tr.children].map((c) => c.textContent)));
  async function expectCell(rowIndex, colIndex, value) {
    await page.waitForFunction(([r, c, v]) => document.querySelectorAll('.result-table tr')[r]?.children[c]?.textContent === v, [rowIndex, colIndex, value], { timeout: 5000 })
      .catch(async () => { throw new Error(`cell ${rowIndex},${colIndex} should be "${value}"; table: ${JSON.stringify((await table()).slice(0, 4))}`); });
  }
  const field = (label) => page.getByLabel(label, { exact: true });
  const input = () => page.locator('.text-panels textarea').first();

  await test('IP Address Converter shows every form, and a table for a list', async () => {
    await page.goto(`${base}/tools/ip-address-converter`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectRow('Integer', '3232235786');
    await expectRow('Hex', '0xC0A8010A');
    await expectRow('Binary', '11000000.10101000.00000001.00001010');
    await expectRow('Reverse DNS name', '10.1.168.192.in-addr.arpa');
    await expectStat('Kind', 'Private');
    await input().fill('127.1');
    await expectRow('Dotted decimal', '127.0.0.1');
    await page.getByText('127.1 means 127.0.0.1').waitFor();
    await input().fill('256.1.1.1');
    await page.getByText('Part 1 (256) is above 255').waitFor();
    await input().fill('10.20.30.40/16');
    await expectRow('Integer', '169090600');
    await page.getByText('The prefix /16 was left out').waitFor();
    await input().fill('face');
    await page.getByText('Hex needs 0x in front').waitFor();
    await input().fill('8.8.8.8\n0x0A000001\nnot an ip');
    await expectCell(2, 1, '10.0.0.1');
    await expectCell(3, 1, 'Not an IPv4 address');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'ip-addresses.tsv' && out.bytes.toString().includes('8.8.8.8\t8.8.8.8\t134744072\t0x08080808'), `${out.name}: ${out.bytes.toString().slice(0, 200)}`);
  });

  await test('Subnet Calculator reads a prefix from the box or the list, with /31 per RFC 3021', async () => {
    await page.goto(`${base}/tools/subnet-calculator`);
    await expectRow('Network address', '192.168.1.0');
    await field('Prefix and mask').selectOption('26');
    await expectRow('Broadcast address', '192.168.1.63');
    await expectStat('Usable hosts', '62');
    await field('IP address').fill('172.16.5.4/20');
    await expectRow('Subnet mask', '255.255.240.0');
    await expectRow('Wildcard mask', '0.0.15.255');
    await expectStat('Usable hosts', '4,094');
    assert(!(await field('Prefix and mask').isVisible()), 'the list hides when the box has a prefix');
    await field('IP address').fill('10.0.0.1/31');
    await expectRow('Broadcast address', 'None: a /31 is a point-to-point link (RFC 3021)');
    await expectStat('Usable hosts', '2');
    await field('IP address').fill('10.0.0.1 255.0.255.0');
    await page.getByText('255.0.255.0 is not a valid mask').waitFor();
    await field('IP address').fill('10.0.0.1/7');
    await expectStat('Kind', 'Mixed');
    await expectRow('Kind of range', 'This network spans more than one kind of range: it holds private and public addresses.');
    // A "/" with nothing after it yet keeps the prefix list.
    await field('IP address').fill('192.168.1.10/');
    await field('Prefix and mask').selectOption('28');
    await expectRow('Broadcast address', '192.168.1.15');
  });

  await test('Subnet Splitter and IP Range to CIDR list blocks in a table and as text', async () => {
    await page.goto(`${base}/tools/subnet-splitter`);
    await expectCell(4, 1, '192.168.0.192/26');
    await field('Number of subnets').fill('6');
    await page.getByText('Split into 8 subnets').waitFor();
    await expectCell(8, 1, '192.168.0.224/27');
    await expectCell(8, 4, '192.168.0.255');
    await page.getByRole('radio', { name: 'New prefix' }).click();
    await field('New prefix').selectOption('30');
    await field('Network').fill('10.0.0.0/8');
    await expectStat('Subnets', '4,194,304');
    await page.getByText('Showing the first 10,000 of 4,194,304 subnets').waitFor();
    // The page shows the first 500 rows; the download has all 10,000 listed.
    await page.getByText('Showing the first 500 of 10,000 rows').waitFor();
    const all = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    const lines = all.bytes.toString().split('\n');
    assert(all.name === 'subnets.tsv' && lines.length === 10_001 && lines[10_000].startsWith('10000\t10.0.156.60/30'), `${lines.length}: ${lines[10_000]}`);

    await page.goto(`${base}/tools/ip-range-to-cidr`);
    await field('Start address').fill('10.0.0.5');
    await field('End address').fill('10.0.0.20');
    await expectStat('CIDR blocks', '5');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'cidr-blocks.txt' && out.bytes.toString() === '10.0.0.5/32\n10.0.0.6/31\n10.0.0.8/29\n10.0.0.16/30\n10.0.0.20/32', out.bytes.toString());
    await field('Start address').fill('2001:db8::');
    await field('End address').fill('2001:db8::ffff');
    await page.getByText('This range is exactly one CIDR block').waitFor();
    await page.getByRole('radio', { name: 'Table' }).click();
    await expectCell(1, 0, '2001:db8::/112');
    await expectCell(1, 3, '65,536');
  });

  await test('IPv6 Calculator compresses, expands and sizes a prefix', async () => {
    await page.goto(`${base}/tools/ipv6-calculator`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectRow('Compressed (RFC 5952)', '2001:db8:85a3::8a2e:370:7334');
    await expectRow('Network', '2001:db8:85a3::/64');
    await expectRow('Last address', '2001:db8:85a3:0:ffff:ffff:ffff:ffff');
    await expectStat('Addresses', '2⁶⁴');
    await input().fill('fe80::1ac0:4dff:fe12:3456%eth0');
    await expectRow('Zone (interface)', 'eth0');
    await expectRow('MAC address (from the EUI-64 interface ID)', '18:c0:4d:12:34:56');
    await input().fill('2001:db8:::1');
    await page.getByText('Three colons in a row are not allowed').waitFor();
  });

  await test('chmod Calculator: switches and typed modes give the same result', async () => {
    await page.goto(`${base}/tools/chmod-calculator`);
    await expectStat('Octal', '755');
    await page.getByRole('switch', { name: 'Group write' }).click();
    await expectStat('Octal', '775');
    await expectRow('Command', 'chmod 775 script.sh');
    await page.getByRole('switch', { name: 'Others write' }).click();
    await page.getByText('Anyone can change this').waitFor();
    await page.getByRole('radio', { name: 'Typing a mode' }).click();
    assert(!(await page.getByRole('switch', { name: 'Owner read' }).isVisible()), 'switches hide while typing a mode');
    await field('Mode').fill('rwsr-xr-x');
    await expectStat('Octal', '4755');
    await expectStat('Owner', 'rws');
    await field('File or folder').fill('my app');
    await expectRow('Command', "chmod 4755 'my app'");
    await field('Mode').fill('u=rwx,g=rx,o=');
    await expectRow('Symbolic', 'rwxr-x---');
    await field('Mode').fill('789');
    await page.getByText('"789" is not octal').waitFor();
    await field('Mode').fill('7');
    await expectStat('Octal', '007');
    await page.getByText('chmod reads 7 as 007').waitFor();
    await field('Mode').fill('drwxrwxrwt');
    await expectRow('As ls -l shows it', 'drwxrwxrwt');
    await field('Mode').fill('u+x-w');
    await expectRow('Symbolic', '--x------');
  });

  await test('Cron Expression Helper explains a schedule and lists the next 10 runs', async () => {
    await page.goto(`${base}/tools/cron-expression-helper`);
    await page.getByRole('radio', { name: 'UTC' }).click();
    await input().fill('30 2 * * 1');
    await page.getByText('At 02:30, on Monday.').waitFor();
    await expectStat('Times a day', '1');
    const rows = await table();
    assert(rows.length === 11 && rows.slice(1).every((r) => r[2] === '02:30' && r[3] === 'Monday'), JSON.stringify(rows.slice(0, 3)));
    await input().fill('0 0 1 * 1');
    await page.getByText('cron runs on days that match either one').waitFor();
    await input().fill('*/5 * * * * *');
    await page.getByText('Every 5 seconds.').waitFor();
    await input().fill('0 24 * * *');
    await page.getByText('In the hour field, 24 is out of range: use 0 to 23.').waitFor();
    await input().fill('0 0 31 2 *');
    await page.getByText('There is no day 31 in February.').waitFor();
    await input().fill('0 9-17 * * mon-fri');
    await page.getByText('On the hour, every hour from 09:00 to 17:00, Monday to Friday.').waitFor();
    await expectStat('Times a day', '9');
    await expectRow('Day of week (0 to 6, or 7)', 'mon-fri means Monday, Tuesday, Wednesday, Thursday and Friday');
  });

  await test('SemVer Parser and SemVer Calculator follow SemVer 2.0.0 and npm ranges', async () => {
    await page.goto(`${base}/tools/semver-parser`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Major', '2');
    await expectRow('Pre-release', 'beta.3');
    await expectRow('Build metadata', 'build.45 (ignored when ordering versions)');
    await input().fill('1.02.3');
    await page.getByText('The minor number "02" has a leading zero').waitFor();
    await input().fill('1.0.0\n1.0.0-beta.11\n1.0.0-beta.2\n1.0.0-alpha');
    await expectCell(1, 0, '1.0.0-alpha');
    await expectCell(2, 0, '1.0.0-beta.2');
    await expectCell(3, 0, '1.0.0-beta.11');

    await page.goto(`${base}/tools/semver-calculator`);
    await page.getByText('1.4.0-beta.2 comes before 1.4.0').waitFor();
    await field('First version').fill('1.0.0-alpha.beta');
    await field('Second version').fill('1.0.0-alpha.1');
    await page.getByText('a number (1) always comes before text (beta)').waitFor();
    await page.getByRole('radio', { name: 'Bump' }).click();
    await expectStat('Minor', '1.5.0');
    await expectRow('Next pre-release', '1.4.3-beta.0');
    await page.getByRole('radio', { name: 'Range' }).click();
    await expectStat('Matching', '3 of 7');
    await expectRow('Range means', '>=1.2.0 <2.0.0-0 || >=2.0.1 <2.1.0-0');
    await expectCell(4, 1, 'No'); // 1.10.0-beta.1: pre-releases need a pre-release in the range
    await field('Range').fill('~1.9');
    await expectStat('Matching', '1 of 7');
  });

  await test('User Agent Parser reads this browser by default, and any pasted agent', async () => {
    await page.goto(`${base}/tools/user-agent-parser`);
    await page.getByText('Showing this browser').waitFor();
    const ua = await page.evaluate(() => navigator.userAgent);
    await expectRow('User agent', ua);
    await expectStat('System', 'Linux');
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Browser', 'Safari');
    await expectStat('System', 'iOS');
    await expectStat('Device', 'Mobile');
    await page.getByText('User agents are easy to fake').waitFor();
    await input().fill('curl/8.5.0\nMozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)');
    await expectCell(2, 5, 'Bot');
    await expectStat('Bots', '1');
  });

  await test('Browser Info shows this browser, its features and a report', async () => {
    await page.goto(`${base}/tools/browser-info`);
    await page.getByText('Read from this browser and shown only here').waitFor();
    const ua = await page.evaluate(() => navigator.userAgent);
    await expectRow('User agent', ua);
    await expectRow('Window (viewport) size', await page.evaluate(() => `${innerWidth} × ${innerHeight}`));
    await expectRow('Cookies enabled', 'Yes');
    await page.getByRole('radio', { name: 'Features' }).click();
    const rows = await (async () => { await page.locator('.result-table').waitFor(); return table(); })();
    assert(rows.some((r) => r[0] === 'WebAssembly' && r[1] === 'Yes'), 'WebAssembly');
    assert(rows.some((r) => r[0] === 'Web Workers' && r[1] === 'Yes'), 'workers');
    await page.getByRole('radio', { name: 'Report' }).click();
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'browser-info.txt' && out.bytes.toString().startsWith('Browser information') && out.bytes.toString().includes(`User agent: ${ua}`), out.bytes.toString().slice(0, 200));
  });

  await test('MIME Type Lookup searches both ways and GitHub URL Parser builds links', async () => {
    await page.goto(`${base}/tools/mime-type-lookup`);
    await input().fill('.webp');
    await expectRow('MIME type', 'image/webp');
    await input().fill('.tar.gz');
    await expectRow('What it is', 'Gzipped tar archive');
    await input().fill('docs/readme.md');
    await expectRow('MIME type', 'text/markdown');
    await input().fill('application/json');
    await expectRow('Extensions', '.json, .map, .har');
    await expectRow('HTTP header', 'Content-Type: application/json; charset=utf-8');
    await input().fill('font');
    await page.getByText('No exact match').waitFor();
    assert((await table()).some((r) => r[1] === 'font/woff2'), 'woff2 listed');
    await input().fill('report.tar.gz\nphoto.JPG\nnotes');
    await expectCell(1, 2, 'application/gzip');
    await expectCell(2, 2, 'image/jpeg');
    await expectCell(3, 3, 'Not in the table');

    await page.goto(`${base}/tools/github-url-parser`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectRow('Branch, tag or commit', 'master');
    await expectRow('Path', 'docs/guide.md');
    await expectRow('Raw file', 'https://raw.githubusercontent.com/octocat/Hello-World/master/docs/guide.md');
    await expectRow('Clone (SSH)', 'git@github.com:octocat/Hello-World.git');
    await page.getByText('Nothing was fetched').waitFor();
    await input().fill('https://github.com/octocat/Hello-World/pull/42');
    await expectRow('Pull request', '#42');
    await expectRow('Patch', 'https://github.com/octocat/Hello-World/pull/42.patch');
    await input().fill('https://gitlab.com/a/b');
    await page.getByText('gitlab.com is not a GitHub address').waitFor();
  });

  await test('Keyboard Tester shows each key, lights it up and only catches Tab inside its area', async () => {
    await page.goto(`${base}/tools/keyboard-tester`);
    const area = page.getByRole('application', { name: 'Key test area' });
    await area.click();
    await page.keyboard.press('KeyQ');
    await page.locator('.kbt__big').getByText('q', { exact: true }).waitFor();
    const fact = (name) => page.evaluate((n) => [...document.querySelectorAll('.kbt__facts > div')].find((d) => d.querySelector('dt').textContent === n)?.querySelector('dd').textContent, name);
    assert(await fact('event.code') === 'KeyQ' && await fact('keyCode') === '81' && await fact('event.key') === '"q"', 'facts for q');
    await page.keyboard.down('Shift');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('Shift');
    await page.locator('.kbt__combo').getByText('with Shift').waitFor();
    assert(await fact('Location') === '0 Standard', 'location');
    await page.keyboard.press('ShiftRight');
    assert(await fact('Location') === '2 Right', `right shift location: ${await fact('Location')}`);
    await page.keyboard.press('Numpad5');
    assert(await fact('Location') === '3 Number pad', 'numpad');
    // Tab is caught inside the area: focus stays, and the key is logged.
    await page.keyboard.press('Tab');
    assert(await area.evaluate((el) => document.activeElement === el), 'Tab stays in the test area');
    assert(await fact('event.code') === 'Tab', 'Tab was logged');
    // "/" goes to the tester, not the site search.
    await page.keyboard.press('Slash');
    assert(await fact('event.code') === 'Slash' && await area.evaluate((el) => document.activeElement === el), 'slash stays in the area');
    // The keyboard lights the keys that worked.
    for (const code of ['KeyQ', 'KeyA', 'ShiftLeft', 'ShiftRight', 'Numpad5', 'Tab', 'Slash']) {
      assert(await page.locator(`.kbt__key[data-code="${code}"]`).evaluate((el) => el.classList.contains('kbt__key--done')), `${code} lit`);
    }
    assert(!(await page.locator('.kbt__key[data-code="KeyZ"]').evaluate((el) => el.classList.contains('kbt__key--done'))), 'Z not lit');
    await page.locator('.kbt__count').getByText('7').waitFor();
    // Esc then Tab leaves the area.
    await page.keyboard.press('Escape');
    await page.getByText('Press Tab now to leave the test area').waitFor();
    await page.keyboard.press('Tab');
    assert(!(await area.evaluate((el) => document.activeElement === el)), 'Esc then Tab leaves');
    // Typing with nothing focused starts the test again; Tab outside the area moves focus as usual.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('KeyZ');
    assert(await area.evaluate((el) => document.activeElement === el), 'typing on the page focuses the area');
    assert(await fact('event.code') === 'KeyZ', 'Z logged');
    assert(await page.locator('.kbt__entry').count() >= 8, 'recent keys listed');
    await page.getByRole('button', { name: 'Reset' }).click();
    await page.locator('.kbt__count').getByText('0').waitFor();
    assert(await page.locator('.kbt__entry').count() === 0, 'reset clears the list');
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Tab');
    assert(!(await area.evaluate((el) => document.activeElement === el)), 'Tab from the page moves focus as usual');
    assert(await page.locator('.kbt__entry').count() === 0, 'Tab outside the area is not logged');
    // Esc keeps its page-wide job: with nothing focused it does not start the test.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Escape');
    assert(!(await area.evaluate((el) => document.activeElement === el)) && await page.locator('.kbt__entry').count() === 0, 'Esc on the page is left alone');
  });

  await test('dev-network pages fit a phone screen', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    const slugs = ['ip-address-converter', 'subnet-calculator', 'subnet-splitter', 'ip-range-to-cidr', 'ipv6-calculator', 'chmod-calculator', 'cron-expression-helper',
      'semver-parser', 'semver-calculator', 'user-agent-parser', 'browser-info', 'keyboard-tester', 'mime-type-lookup', 'github-url-parser'];
    for (const slug of slugs) {
      await phone.goto(`${base}/tools/${slug}`);
      await phone.locator('.kbt, .text-runner').first().waitFor();
      const sample = phone.getByRole('button', { name: 'Try an example' });
      if (await sample.count()) await sample.click();
      await phone.waitForTimeout(300);
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 0, `${slug} overflows by ${overflow}px`);
      const spill = await phone.evaluate(() => [...document.querySelectorAll('.stat dd')].filter((d) => d.scrollWidth > d.clientWidth + 1).map((d) => d.textContent));
      assert(!spill.length, `${slug}: a headline figure is wider than its box: ${spill.join(', ')}`);
      const clipped = await phone.evaluate(() => [...document.querySelectorAll('.kbt__label')].filter((l) => l.offsetParent && l.scrollWidth > l.clientWidth + 1).map((l) => l.textContent));
      assert(!clipped.length, `${slug}: key labels cut off: ${clipped.join(', ')}`);
      const squeezed = await phone.evaluate(() => [...document.querySelectorAll('.seg button')].filter((b) => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
      assert(!squeezed.length, `${slug}: a choice label does not fit on one line: ${squeezed.join(', ')}`);
    }
    await phone.close();
  });
}
