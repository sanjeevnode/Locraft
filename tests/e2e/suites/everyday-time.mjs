// Batch everyday-time: date and time calculators (live), a text-in duration adder, and five hands-on timers.
// The Pomodoro check runs on a faked clock in its own browser context, so 25 minutes pass in a moment.
export default async function everydayTime(t) {
  const { test, assert, page, base, browser, download } = t;
  const stat = (label, p = page) => p.locator('.stat', { has: p.locator('dt', { hasText: label }) }).locator('dd');
  const statIs = async (label, value, p = page) => {
    await stat(label, p).first().waitFor();
    await p.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 })
      .catch(async () => { throw new Error(`${label}: ${await stat(label, p).first().textContent()} (wanted ${value})`); });
  };
  const digits = (p = page) => p.locator('.et-digits').first().textContent();
  const blur = (p = page) => p.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  /** A fresh page with its own error collection, for clock and phone checks. */
  async function ownPage(options = {}) {
    const ctx = await browser.newContext({ acceptDownloads: true, ...options });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Transition was aborted|ViewTransition/.test(m.text())) problems.push(m.text()); });
    return { ctx, p, problems };
  }

  await test('Date Difference Calculator counts days, working days and the end date', async () => {
    await page.goto(`${base}/tools/date-difference-calculator`);
    await page.getByLabel('Start date', { exact: true }).fill('2026-01-01');
    await page.getByLabel('End date', { exact: true }).fill('2027-01-01');
    await statIs('Days', '365');
    await statIs('Working days', '261');
    await page.getByText('52 weeks and 1 day').waitFor();
    assert(await page.getByRole('button', { name: 'Generate' }).count() === 0, 'calculators have no Generate button');
    await page.getByRole('switch', { name: 'Count the end date' }).click();
    await statIs('Days', '366');
    await page.getByLabel('End date', { exact: true }).fill('2025-12-01');
    await page.getByText('The end date is before the start date').waitFor();
  });

  await test('Add or Subtract Days keeps month ends and can skip weekends', async () => {
    await page.goto(`${base}/tools/add-or-subtract-days`);
    await page.getByLabel('Start date', { exact: true }).fill('2026-01-31');
    await page.getByLabel('Amount', { exact: true }).fill('1');
    await page.getByRole('radio', { name: 'Months' }).click();
    await statIs('New date', '28 Feb 2026');
    await page.getByText('Moved to the last day of the month').waitFor();
    await page.getByRole('radio', { name: 'Days', exact: true }).click();
    await page.getByLabel('Start date', { exact: true }).fill('2026-12-11');
    await page.getByRole('switch', { name: 'Working days only' }).click();
    await statIs('New date', '14 Dec 2026');
    await statIs('Day of the week', 'Monday');
    await page.getByRole('radio', { name: 'Subtract' }).click();
    await page.getByLabel('Amount', { exact: true }).fill('5');
    await statIs('New date', '4 Dec 2026');
  });

  await test('Working Days Calculator skips weekends and listed holidays', async () => {
    await page.goto(`${base}/tools/working-days-calculator`);
    await page.getByLabel('Start date', { exact: true }).fill('2026-12-01');
    await page.getByLabel('End date', { exact: true }).fill('2026-12-31');
    await statIs('Working days', '23');
    await page.getByLabel('Holidays (YYYY-MM-DD, one per line)').fill('2026-12-25\n2026-12-26\nnot a date');
    await statIs('Working days', '22');
    await statIs('Holidays skipped', '1');
    await page.getByText('1 holiday line could not be read').waitFor();
    await page.getByLabel('Weekend', { exact: true }).selectOption('custom');
    await page.getByRole('switch', { name: 'Saturday off' }).click();
    await statIs('Working days', '25'); // Saturdays now count; 26 December is a listed holiday
  });

  await test('Week Number Calculator finds ISO weeks both ways', async () => {
    await page.goto(`${base}/tools/week-number-calculator`);
    await page.getByLabel('Date', { exact: true }).fill('2027-01-01');
    await statIs('Week', '53');
    await statIs('Week-year', '2026');
    await page.getByText('This date is in week 53 of 2026').waitFor();
    await page.getByRole('radio', { name: 'The dates of a week' }).click();
    await page.getByLabel('Year', { exact: true }).fill('2026');
    await page.getByLabel('Week', { exact: true }).fill('1');
    await statIs('Starts', '29 Dec 2025');
    await statIs('Ends', '4 Jan 2026');
  });

  await test('Duration Calculator adds a typed list and downloads the breakdown', async () => {
    await page.goto(`${base}/tools/duration-calculator`);
    await page.locator('.text-panels textarea').first().fill('1h 30m\n2:20:00\n45m\n- 15m\nlunch');
    await statIs('Total', '4:20:00');
    await statIs('Minutes', '260');
    await page.getByText('PT4H20M').waitFor();
    await page.getByText('1 line could not be read and was left out').waitFor();
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'durations.tsv' && out.bytes.toString().startsWith('Item\tDuration\tRunning total'), out.name);
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByRole('button', { name: 'Try an example' }).click();
    await statIs('Total', '8:40:00');
  });

  await test('Time Calculator works across midnight both ways', async () => {
    await page.goto(`${base}/tools/time-calculator`);
    await page.getByLabel('Start time', { exact: true }).fill('22:30');
    await page.getByLabel('Hours', { exact: true }).fill('3');
    await page.getByLabel('Minutes', { exact: true }).fill('45');
    await statIs('End time', '02:15');
    await statIs('Day', 'Next day');
    await page.getByRole('radio', { name: 'Time between two times' }).click();
    await page.getByLabel('From', { exact: true }).fill('22:30');
    await page.getByLabel('To', { exact: true }).fill('06:15');
    await statIs('Time between', '7:45');
    await statIs('Hours', '7.75');
    await page.getByText('Counted overnight').waitFor();
  });

  await test('Time Zone Converter follows daylight saving in each zone', async () => {
    await page.goto(`${base}/tools/time-zone-converter`);
    await page.getByLabel('Date', { exact: true }).fill('2026-03-20');
    await page.getByLabel('Time', { exact: true }).fill('12:00');
    await page.getByLabel('From time zone').selectOption('Europe/London');
    await page.getByLabel('Time zone 1', { exact: true }).selectOption('America/New_York');
    await page.getByLabel('Time zone 2', { exact: true }).selectOption('Australia/Sydney');
    // New York has moved its clocks forward, London and Sydney have not.
    await statIs('New York, Fri 20 Mar', '08:00');
    await statIs('Sydney, Fri 20 Mar', '23:00');
    await page.getByLabel('Date', { exact: true }).fill('2026-04-20');
    await statIs('New York, Mon 20 Apr', '07:00');
    await statIs('Sydney, Mon 20 Apr', '21:00');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'time-zones.tsv' && out.bytes.toString().includes('New York\tAmerica/New_York\t2026-04-20\t07:00\tUTC-4\t5 hours behind'), out.bytes.toString().slice(0, 300));
  });

  await test('Online Timer counts down, pauses, resets, and shows the time in the title', async () => {
    await page.goto(`${base}/tools/online-timer`);
    await page.evaluate(() => { localStorage.removeItem('locraft-online-timer'); localStorage.removeItem('locraft-timer-sound'); });
    await page.reload();
    // Count the tones the page makes, so the beep and its mute switch can be checked without speakers.
    await page.evaluate(() => {
      window.__tones = 0;
      const make = AudioContext.prototype.createOscillator;
      AudioContext.prototype.createOscillator = function () { window.__tones++; return make.call(this); };
    });
    const tones = () => page.evaluate(() => window.__tones);
    await page.getByRole('button', { name: '1 min', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.et-digits')?.textContent === '01:00');
    assert(await page.getByRole('button', { name: '1 min', exact: true }).getAttribute('aria-pressed') === 'true', 'preset marked');
    await page.getByLabel('Minutes', { exact: true }).fill('0');
    await page.getByLabel('Seconds', { exact: true }).fill('5');
    await page.waitForFunction(() => document.querySelector('.et-digits')?.textContent === '00:05');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.waitForFunction(() => /^00:0[34] Online Timer/.test(document.title), null, { timeout: 4000 });
    assert(await page.getByLabel('Seconds', { exact: true }).isDisabled(), 'time locked while running');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const paused = await digits();
    await page.waitForTimeout(1300);
    assert((await digits()) === paused, `kept ${paused} while paused, now ${await digits()}`);
    assert(!/Online Timer/.test(await page.title()) || !/^\d/.test(await page.title()), 'title back to normal while paused');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    assert((await digits()) === '00:05', await digits());
    // Space starts it from the keyboard; it ends with "Time is up".
    await page.getByLabel('Seconds', { exact: true }).fill('2');
    await blur();
    await page.keyboard.press('Space');
    await page.getByText('Time is up', { exact: true }).waitFor({ timeout: 5000 });
    assert((await digits()) === '00:00', await digits());
    assert((await page.title()).startsWith('Time is up'), await page.title());
    assert((await tones()) === 3, `beeped ${await tones()} times at the end`);
    await page.keyboard.press('r');
    assert((await digits()) === '00:02', await digits());
    // Muted, the timer ends without a sound.
    await page.getByRole('switch', { name: 'Beep at the end' }).click();
    assert(await page.evaluate(() => localStorage.getItem('locraft-timer-sound')) === 'false', 'sound choice saved');
    await blur();
    await page.keyboard.press('Space');
    await page.getByText('Time is up', { exact: true }).waitFor({ timeout: 5000 });
    assert((await tones()) === 3, `muted, but ${await tones()} tones`);
    await page.getByRole('switch', { name: 'Beep at the end' }).click();
  });

  await test('Stopwatch keeps laps, pauses exactly, copies laps and works from the keyboard', async () => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await page.goto(`${base}/tools/stopwatch`);
    assert((await digits()) === '00:00.00', await digits());
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: 'Lap', exact: true }).click();
    await page.waitForTimeout(250);
    await blur();
    await page.keyboard.press('l');
    await page.keyboard.press('Space');
    const stopped = await digits();
    await page.waitForTimeout(400);
    assert((await digits()) === stopped && /^00:0[0-3]\.\d\d$/.test(stopped) && stopped > '00:00.50', `paused at ${stopped}, now ${await digits()}`);
    assert(await page.locator('.et-laps tbody tr').count() === 2, 'two laps');
    await page.getByRole('button', { name: 'Copy laps' }).click();
    await page.getByRole('button', { name: 'Copied' }).waitFor();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const lines = text.split('\n');
    assert(lines.length === 3 && lines[0] === 'Lap\tLap time\tSplit' && /^1\t00:00\.\d\d\t00:00\.\d\d$/.test(lines[1]), text);
    await blur();
    await page.keyboard.press('Space');
    await page.waitForFunction((s) => document.querySelector('.et-digits')?.textContent !== s, stopped);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    assert((await digits()) === '00:00.00' && await page.locator('.et-laps').count() === 0, 'reset clears time and laps');
  });

  await test('Pomodoro Timer runs focus, then a short break, on a fast clock', async () => {
    const { ctx, p, problems } = await ownPage();
    try {
      await p.clock.install();
      await p.goto(`${base}/tools/pomodoro-timer`);
      await p.evaluate(() => localStorage.removeItem('locraft-pomodoro'));
      await p.reload();
      assert((await digits(p)) === '25:00', await digits(p));
      await p.getByRole('button', { name: 'Start', exact: true }).click();
      await p.clock.fastForward(10_000);
      await p.waitForFunction(() => document.title === '24:50 Focus', null, { timeout: 3000 });
      await p.getByRole('button', { name: 'Pause', exact: true }).click();
      await p.clock.fastForward(60_000);
      assert((await digits(p)) === '24:50', `paused at ${await digits(p)}`);
      await p.getByRole('button', { name: 'Resume', exact: true }).click();
      await p.clock.fastForward('24:51');
      await p.getByText('1 of 4 focus sessions done').waitFor({ timeout: 3000 });
      assert(await p.getByRole('radio', { name: 'Short break' }).getAttribute('aria-checked') === 'true', 'short break chosen');
      assert((await digits(p)) === '05:00', await digits(p));
      assert(await p.getByRole('button', { name: 'Start', exact: true }).count() === 1, 'waits for Start without auto-start');
      // With auto-start on, the break runs straight on into the next focus session.
      await p.getByRole('switch', { name: 'Start the next phase on its own' }).click();
      await p.getByRole('button', { name: 'Start', exact: true }).click();
      await p.clock.fastForward('05:01');
      await p.getByText('Focus session 2 of 4').waitFor({ timeout: 3000 });
      await p.getByRole('button', { name: 'Pause', exact: true }).waitFor();
      await p.getByRole('button', { name: 'Pause', exact: true }).click();
      await p.getByRole('button', { name: 'Reset', exact: true }).click();
      assert((await digits(p)) === '25:00', await digits(p));
      assert(!problems.length, problems.join(' | '));
    } finally { await ctx.close(); }
  });

  await test('World Clock adds a city from search, keeps it, and removes it', async () => {
    await page.goto(`${base}/tools/world-clock`);
    await page.evaluate(() => localStorage.removeItem('locraft-world-clock'));
    await page.reload();
    await page.waitForFunction(() => /^\d\d:\d\d:\d\d$/.test(document.querySelector('.et-here .et-digits')?.textContent ?? ''));
    await page.locator('.et-city__name', { hasText: 'Tokyo' }).waitFor();
    const search = page.getByRole('combobox', { name: 'Add a city or time zone' });
    await search.fill('mumb');
    await page.getByRole('option', { name: /Mumbai/ }).waitFor();
    await search.press('Enter');
    const card = page.locator('.et-city', { hasText: 'Mumbai' });
    await card.waitFor();
    assert((await card.locator('.et-city__zone').textContent()) === 'Asia/Kolkata', 'Mumbai uses India time');
    assert(/5 hours 30 minutes ahead/.test(await card.textContent()), await card.textContent());
    await page.reload();
    await card.waitFor();
    await page.getByRole('radio', { name: '12-hour' }).click();
    assert(/\d{1,2}:\d\d (AM|PM)/.test(await card.locator('.et-city__time').textContent()), await card.locator('.et-city__time').textContent());
    await page.getByRole('button', { name: 'Remove Mumbai' }).click();
    await card.waitFor({ state: 'detached' });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('locraft-world-clock')));
    assert(saved.h12 === true && saved.cities.length === 3, JSON.stringify(saved));
  });

  await test('Countdown to a Date reads and writes its link, and counts on after the date', async () => {
    await page.goto(`${base}/tools/countdown-to-a-date#date=2030-01-01T00:00&tz=UTC&label=Launch`);
    await page.getByRole('heading', { name: 'Launch' }).waitFor();
    await page.getByText('Time left until', { exact: true }).waitFor();
    await page.waitForFunction(() => Number(document.querySelector('.et-unit dd')?.textContent?.replace(/,/g, '')) > 1000);
    await page.getByLabel('Name', { exact: true }).fill('Party');
    await page.waitForFunction(() => location.hash.includes('label=Party') && location.hash.includes('tz=UTC'));
    await page.getByLabel('Date', { exact: true }).fill('2020-01-01');
    await page.getByText('Time since', { exact: true }).waitFor();
    await page.getByText('This moment has passed').waitFor();
    await page.getByRole('button', { name: 'Copy link' }).click();
    await page.getByRole('button', { name: 'Link copied' }).waitFor();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    assert(link.endsWith('/tools/countdown-to-a-date#date=2020-01-01T00%3A00&tz=UTC&label=Party'), link);
    await page.goto(`${base}/tools/countdown-to-a-date`);
    await page.getByRole('heading', { name: 'New Year' }).waitFor();
  });

  await test('Countdown to a Date reaches zero at the moment itself, then counts the time since', async () => {
    const { ctx, p, problems } = await ownPage();
    try {
      await p.clock.install({ time: new Date('2026-12-31T23:59:00Z') });
      await p.goto(`${base}/tools/countdown-to-a-date#date=2027-01-01T00:00&tz=UTC&label=New%20Year`);
      await p.getByRole('heading', { name: 'New Year' }).waitFor();
      const units = () => p.evaluate(() => [...document.querySelectorAll('.et-unit dd')].map((d) => d.textContent).join(' '));
      const unitsAre = (want) => p.waitForFunction((w) => [...document.querySelectorAll('.et-unit dd')].map((d) => d.textContent).join(' ') === w, want, { polling: 50, timeout: 3000 })
        .catch(async () => { throw new Error(`showed ${await units()}, wanted ${want}`); });
      // 9.5 seconds to go shows as 10: a second is shown until it has fully gone.
      await p.clock.pauseAt(new Date('2026-12-31T23:59:50.500Z'));
      await unitsAre('0 00 00 10');
      await p.clock.runFor(9000);
      await unitsAre('0 00 00 01');
      assert(await p.getByText('Time left until', { exact: true }).isVisible(), 'still counting down');
      await p.clock.runFor(1000);
      await p.getByText('Time since', { exact: true }).waitFor({ timeout: 3000 });
      await unitsAre('0 00 00 00');
      await p.waitForFunction(() => document.querySelector('.lc-sr[role="status"]')?.textContent === 'New Year has arrived.', null, { polling: 50, timeout: 3000 });
      await p.clock.runFor(61_000);
      await unitsAre('0 00 01 01');
      assert(!problems.length, problems.join(' | '));
    } finally { await ctx.close(); }
  });

  await test('timers and calculators fit a phone with no sideways scrolling', async () => {
    const { ctx, p, problems } = await ownPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    try {
      for (const slug of ['world-clock', 'countdown-to-a-date', 'online-timer', 'stopwatch', 'pomodoro-timer', 'time-zone-converter', 'working-days-calculator']) {
        await p.goto(`${base}/tools/${slug}`);
        await p.locator('.et, .text-runner').first().waitFor();
        await p.waitForTimeout(150);
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(overflow <= 0, `${slug} overflows by ${overflow}px`);
        // Timers have their own "How it works" steps, with nothing about opening or downloading a file.
        if (await p.locator('.et').count()) assert(!/file/i.test(await p.locator('.howto--end').innerText()), `${slug}: no file steps`);
      }
      // A count of millions of days still fits inside its box.
      await p.goto(`${base}/tools/countdown-to-a-date#date=9999-12-31T23:59&tz=UTC&label=Far`);
      await p.waitForFunction(() => (document.querySelector('.et-unit dd')?.textContent ?? '').length >= 9);
      const spill = await p.evaluate(() => [...document.querySelectorAll('.et-unit dd')].map((dd) => {
        const box = dd.parentElement.getBoundingClientRect(), r = dd.getBoundingClientRect();
        return Math.max(box.left - r.left, r.right - box.right, dd.scrollWidth - dd.clientWidth);
      }));
      assert(spill.every((x) => x <= 0), `countdown numbers spill out by ${spill.join(', ')}px`);
      assert(!problems.length, problems.join(' | '));
    } finally { await ctx.close(); }
  });
}
