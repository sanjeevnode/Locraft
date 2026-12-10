// Batch everyday-math: live calculators, list tools, generators and the hands-on Scientific Calculator.
export default async function everydayMath(t) {
  const { test, assert, page, base, download, browser } = t;

  /** Waits until a headline figure shows the value, and says what was shown when it does not. */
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
  const field = (label) => page.getByLabel(label, { exact: true });
  const input = () => page.locator('.text-panels textarea').first();
  const output = () => page.locator('.text-panels textarea[readonly]');

  await test('Average Calculator reads a typed list live', async () => {
    await page.goto(`${base}/tools/average-calculator`);
    await input().fill('12, 15, 15, 18, 21, 24, 30');
    await expectStat('Mean', '19.2857');
    await expectStat('Median', '18');
    await expectStat('Mode', '15');
    await expectStat('Count', '7');
    await expectRow('Sum', '135');
    await input().fill('4, 8, cat');
    await page.getByText('Skipped 1 entry that is not a number').waitFor();
    await expectStat('Mean', '6');
  });

  await test('Weighted Average and GCD and LCM read their lists', async () => {
    await page.goto(`${base}/tools/weighted-average-calculator`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await expectStat('Weighted average', '83.2');
    await expectStat('Total weight', '100');
    await page.goto(`${base}/tools/gcd-and-lcm-calculator`);
    await input().fill('48, 180, 600');
    await expectStat('GCD', '12');
    await expectStat('LCM', '3,600');
    await expectRow('LCM as primes', '2⁴ × 3² × 5²');
    await input().fill('4, 6.5');
    await page.getByText('Use whole numbers only').waitFor();
  });

  await test('Statistics, Standard Deviation and Percentile calculators agree with worked examples', async () => {
    await page.goto(`${base}/tools/statistics-calculator`);
    await input().fill('4, 8, 15, 16, 23, 42, 8, 11, 19, 27');
    await expectStat('Mean', '17.3');
    await expectStat('Median', '15.5');
    await expectRow('First quartile (Q1)', '8.75');
    await page.getByLabel('Quartile method').selectOption('halves');
    await expectRow('First quartile (Q1)', '8');
    const tsv = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(tsv.name === 'statistics.tsv' && tsv.bytes.toString().includes('Mean\t17.3'), tsv.name);

    await page.goto(`${base}/tools/standard-deviation-calculator`);
    await input().fill('2, 4, 4, 4, 5, 5, 7, 9');
    await expectStat('Standard deviation', '2.13809');
    await page.getByRole('radio', { name: 'A population' }).click();
    await expectStat('Standard deviation', '2');
    await expectStat('Variance', '4');
    assert((await output().inputValue()).includes('Step 5. Standard deviation = √4 = 2'), 'steps shown');

    await page.goto(`${base}/tools/percentile-calculator`);
    await input().fill('55, 61, 67, 70, 72, 75, 78, 81, 84, 90, 93, 97');
    await expectStat('90th percentile', '92.7');
    await field('Percentile (0 to 100)').fill('50');
    await expectStat('50th percentile', '76.5');
    await field('Percentile rank of').fill('80');
    await expectStat('Rank of 80', '58.33%');
  });

  await test('Fraction Calculator works with mixed numbers and explains mistakes', async () => {
    await page.goto(`${base}/tools/fraction-calculator`);
    await expectStat('Result', '5/6');
    await field('First fraction').fill('1 1/2');
    await field('Second fraction').fill('2/3');
    await page.getByRole('radio', { name: '×' }).click();
    await expectStat('Result', '1');
    await page.getByRole('radio', { name: '−' }).click();
    await expectStat('Mixed number', '5/6');
    await expectRow('Working', '3/2 − 2/3 = 9/6 − 4/6 = 5/6');
    await field('Second fraction').fill('1/0');
    await page.getByText('A denominator cannot be 0.').waitFor();
  });

  await test('Exponent, Logarithm and Modulo calculators handle the edge cases', async () => {
    await page.goto(`${base}/tools/exponent-and-root-calculator`);
    await field('Number (x)').fill('-8');
    await field('Power or root (n)').fill('3');
    await expectStat('Power (xⁿ)', '-512');
    await expectStat('nth root', '-2');
    await expectStat('Square root', '2.82843i');
    await field('Number (x)').fill('0');
    await field('Power or root (n)').fill('-1');
    await expectStat('Power (xⁿ)', 'Not defined');

    await page.goto(`${base}/tools/logarithm-calculator`);
    await field('Number (x)').fill('8');
    await field('Base (b)').fill('2');
    await expectStat('Log base 2', '3');
    await page.getByRole('radio', { name: 'Inverse (bʸ)' }).click();
    await field('Power (y)').fill('10');
    await expectStat('bʸ', '1,024');

    await page.goto(`${base}/tools/modulo-calculator`);
    await field('Dividend (a)').fill('-17');
    await expectStat('a mod n', '3');
    await expectStat('Remainder', '-2');
    await expectStat('Quotient (toward 0)', '-3');
    await expectRow('Check for mod', '-17 = 5 × (-4) + 3');
    await expectRow('Check for remainder', '-17 = 5 × (-3) + (-2)');
    await field('Divisor (n)').fill('0');
    await page.getByText('The divisor cannot be 0').waitFor();
  });

  await test('Factorial Calculator is exact and downloads every digit', async () => {
    await page.goto(`${base}/tools/factorial-calculator`);
    await field('Number (n)').fill('25');
    await expectStat('Digits', '26');
    await expectStat('Trailing zeros', '6');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'factorial-25.txt' && out.bytes.toString() === '15511210043330985984000000', `${out.name}: ${out.bytes}`);
    await field('Number (n)').fill('5000');
    await expectStat('Digits', '16,326');
    await expectStat('Trailing zeros', '1,249');
  });

  await test('Prime Number Checker tests big numbers and factors composites', async () => {
    await page.goto(`${base}/tools/prime-number-checker`);
    await expectStat('Is it prime?', 'Yes');
    await expectStat('Next prime', '101');
    await field('Whole number').fill('91');
    await expectStat('Is it prime?', 'No');
    await expectRow('Prime factorization', '7 × 13');
    await field('Whole number').fill('18446744073709551557');
    await expectStat('Is it prime?', 'Yes');
    await expectRow('Next prime', '18,446,744,073,709,551,629');
  });

  await test('Proportion, Ratio and Quadratic solvers', async () => {
    await page.goto(`${base}/tools/proportion-calculator`);
    await expectStat('D', '8');
    await page.getByRole('radio', { name: 'A', exact: true }).click();
    assert(await field('A').count() === 0, 'the unknown has no box');
    await field('D').fill('10');
    await expectStat('A', '2.4');
    // B or D can never be 0, so 0/B = 6/10 has no answer.
    await page.getByRole('radio', { name: 'B', exact: true }).click();
    await field('A').fill('0');
    await page.getByText('No value of B works').waitFor();
    assert(await page.locator('.stat').count() === 0, 'no answer is shown for an impossible proportion');

    await page.goto(`${base}/tools/ratio-calculator`);
    await expectStat('Simplest form', '2:3');
    await page.getByRole('radio', { name: 'Split a total' }).click();
    await field('Total to split').fill('250');
    await expectStat('Part 1', '100');
    await expectStat('Part 2', '150');

    await page.goto(`${base}/tools/quadratic-equation-solver`);
    await expectStat('Root 1', '1');
    await expectStat('Root 2', '2');
    await expectRow('Factored form', '(x − 1)(x − 2) = 0');
    await field('b').fill('2');
    await field('c').fill('5');
    await expectStat('Root 1', '-1 + 2i');
    await expectRow('Exact roots', '−1 ± 2i');
    await page.getByText('No real roots', { exact: true }).waitFor();
  });

  await test('Percentage Change Calculator and Roman Numeral Converter', async () => {
    await page.goto(`${base}/tools/percentage-change-calculator`);
    await expectStat('Change', '+25%');
    await expectStat('Percentage difference', '22.22%');
    await field('Old value').fill('0');
    await page.getByText('A change from 0 has no percentage').waitFor();

    await page.goto(`${base}/tools/roman-numeral-converter`);
    await expectStat('Roman numeral', 'MMXXVI');
    await field('Number or Roman numeral').fill('mcmxciv');
    await expectStat('Number', '1,994');
    await field('Number or Roman numeral').fill('IIII');
    await page.getByText('IIII is not written the standard way').waitFor();
    await field('Number or Roman numeral').fill('4000');
    await page.getByText('Use a number from 1 to 3,999').waitFor();
  });

  await test('Random Color, Name and Picker generators make what they promise', async () => {
    await page.goto(`${base}/tools/random-color-generator`);
    await field('How many').fill('5');
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 5);
    const colours = (await output().inputValue()).split('\n');
    assert(colours.every((l) => /^#[0-9A-F]{6}\trgb\(\d+, \d+, \d+\)\thsl\(\d+, \d+%, \d+%\)$/.test(l)), colours.join(' | '));
    assert(await page.locator('.swatch').count() === 1, 'swatch shows the first colour');
    const file = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(file.name === 'random-colors.txt' && file.bytes.toString().split('\n').length === 5, file.name);

    await page.goto(`${base}/tools/random-name-generator`);
    await page.getByRole('radio', { name: 'Usernames' }).click();
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 10);
    const users = (await output().inputValue()).split('\n');
    assert(users.every((u) => /^[a-z][a-z0-9._]+$/.test(u)), users.join(' | '));

    await page.goto(`${base}/tools/random-picker`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await field('How many winners').fill('3');
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 3);
    const winners = (await output().inputValue()).split('\n').map((l) => l.replace(/^\d+\. /, ''));
    assert(new Set(winners).size === 3, `no repeats: ${winners.join(',')}`);
    await field('Draw number').fill('2');
    await page.getByText('Draw 2. To draw again, change the draw number.').waitFor();
    await page.getByRole('radio', { name: 'Shuffle the list' }).click();
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 8);
    assert(await field('How many winners').count() === 0, 'no winner count when shuffling');
  });

  await test('Scientific Calculator works from the keypad and the keyboard', async () => {
    await page.goto(`${base}/tools/scientific-calculator`);
    const key = (name) => page.getByRole('button', { name, exact: true });
    const result = page.locator('.sci__result');
    /** The answer shown after "=", exactly (the hidden "equals " is read out by screen readers). */
    const expectResult = (v) => page.waitForFunction((x) => document.querySelector('.sci__result')?.textContent === `equals ${x}`, v, { timeout: 5000 });
    const display = page.getByLabel('Calculation', { exact: true });
    for (const k of ['2', 'multiply', 'open bracket', '3', 'plus', '4', 'close bracket']) await key(k).click();
    assert(await display.inputValue() === '2×(3+4)', await display.inputValue());
    await page.locator('.sci__preview').getByText('= 14').waitFor();
    await key('equals').click();
    await result.getByText('14').waitFor();
    // An operator after "=" carries on from the answer.
    await key('multiply').click();
    await key('3').click();
    assert(await display.inputValue() === 'Ans×3', await display.inputValue());
    await key('equals').click();
    await result.getByText('42').waitFor();

    // Typing in the box: functions, Enter and the angle unit.
    await display.click();
    await display.fill('sin(30)');
    await display.press('Enter');
    await result.getByText('0.5').waitFor();
    await page.getByRole('radio', { name: 'Radians' }).click();
    await display.fill('cos(π)');
    await display.press('Enter');
    await result.getByText('-1').waitFor();
    await page.getByRole('radio', { name: 'Degrees' }).click();

    // Typing with nothing focused goes to the calculator, and "/" divides instead of opening the search.
    await page.evaluate(() => document.activeElement?.blur());
    await key('clear all').click();
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.type('84/2');
    await page.keyboard.press('Enter');
    await result.getByText('42').waitFor();
    assert(!(await page.evaluate(() => document.activeElement?.id === 'header-q')), 'the search did not take "/"');

    // Memory: M+ keeps 42, MR brings it back.
    await key('memory add').click();
    await page.locator('.sci__memory').getByText('42').waitFor();
    await key('clear all').click();
    await key('memory recall').click();
    await key('plus').click();
    await key('1').click();
    await key('equals').click();
    await result.getByText('43').waitFor();

    // Mistakes are explained, not guessed at.
    await display.fill('1/0');
    await display.press('Enter');
    await page.locator('.sci__error').getByText('Cannot divide by 0').waitFor();
    await display.fill('5 nCr 2 + 4!');
    await display.press('Enter');
    await result.getByText('34').waitFor();
    // Percentages add as percentages, and a share of a number when added to one.
    await display.fill('50% + 50%');
    await display.press('Enter');
    await expectResult('1');
    // The e key is Euler's number: 2, e, +, 1 is 2e + 1, not 20.
    await key('clear all').click();
    for (const k of ['2', 'e, Euler’s number', 'plus', '1', 'equals']) await key(k).click();
    await expectResult('6.43656365692');

    // A key keeps keyboard focus after it is pressed with Enter.
    await key('clear all').click();
    await key('7').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert(await display.inputValue() === '77', await display.inputValue());
    assert(await page.evaluate(() => document.activeElement?.textContent === '7'), 'focus stays on the 7 key');

    // History: newest first, and a past calculation comes back when chosen.
    const entries = page.locator('.sci__entry');
    assert(await entries.count() >= 6, `history has ${await entries.count()} entries`);
    assert((await entries.first().textContent()).includes('2e+1'), await entries.first().textContent());
    assert((await entries.nth(2).textContent()).includes('5 nCr 2 + 4!'), await entries.nth(2).textContent());
    await entries.nth(4).click();
    assert(await display.inputValue() === '84/2', await display.inputValue());
  });

  await test('everyday-math pages fit a phone screen', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    for (const slug of ['scientific-calculator', 'fraction-calculator', 'quadratic-equation-solver', 'statistics-calculator', 'random-picker', 'prime-number-checker']) {
      await phone.goto(`${base}/tools/${slug}`);
      await phone.locator('.sci, .text-runner').first().waitFor();
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 0, `${slug} overflows by ${overflow}px`);
    }
    // Long answers stay inside their boxes.
    await phone.goto(`${base}/tools/fraction-calculator`);
    await phone.getByLabel('First fraction', { exact: true }).fill('12345 6789/10007');
    await phone.getByLabel('Second fraction', { exact: true }).fill('-987654/321');
    await phone.getByRole('radio', { name: '×' }).click();
    await phone.locator('.kv__row').first().waitFor();
    const spill = await phone.evaluate(() => [...document.querySelectorAll('.stat dd')].some((d) => d.scrollWidth > d.clientWidth + 1));
    assert(!spill, 'a headline figure is wider than its box');
    await phone.close();
  });
}
