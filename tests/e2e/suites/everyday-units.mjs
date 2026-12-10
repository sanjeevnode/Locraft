// Batch everyday-units: unit converters, the resolution calculator and the health calculators.
// All are live calculators: inputs are set by label and the headline figures checked as they update.
export default async function everydayUnits(t) {
  const { test, assert, page, browser, base, download } = t;

  const statsText = () => page.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | ') || '(no stats)');
  /** Waits until the stat with this exact label shows this exact value. */
  async function statIs(label, value) {
    try {
      await page.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
    } catch {
      throw new Error(`${label}: expected ${value}, saw ${await statsText()}`);
    }
  }
  /** The value of the result row with this exact label. */
  const row = (label) => page.locator('.kv__row').filter({ has: page.locator('.kv__key', { hasText: new RegExp(`^${label.replace(/[()+.?*]/g, '\\$&')}$`) }) }).locator('.kv__value').textContent();
  const note = () => page.locator('.panel--result .lc-alert').first();
  const field = (label) => page.getByLabel(label, { exact: true });
  const pick = (label, value) => field(label).selectOption(value);

  await test('Unit Converter converts live in every unit type, with a row per unit', async () => {
    await page.goto(`${base}/tools/unit-converter`);
    await statIs('Feet (ft)', '3.28084');
    assert(await page.getByRole('button', { name: 'Generate' }).count() === 0, 'no Generate button');
    await pick('Unit type', 'weight');
    await field('Value').fill('10');
    await pick('From', 'kg');
    await pick('To', 'lb');
    await statIs('Pounds (lb)', '22.0462');
    assert((await row('Stones (st)')) === '1.574730444', `stones ${await row('Stones (st)')}`);
    assert(await page.locator('.kv__row').count() === 12, `${await page.locator('.kv__row').count()} rows (11 units and the conversion)`);
    assert(await page.getByRole('button', { name: 'Copy Pounds (lb)' }).isVisible(), 'each row can be copied');
    await pick('Unit type', 'temperature');
    await field('Temperature').fill('100');
    await statIs('Fahrenheit (°F)', '212');
    assert((await row('Formula')) === '°F = °C × 9/5 + 32', await row('Formula'));
  });

  await test('Length, Area, Volume and Weight Converters use exact factors', async () => {
    await page.goto(`${base}/tools/length-converter`);
    await pick('From', 'mi');
    await pick('To', 'km');
    await statIs('Kilometres (km)', '1.60934');
    assert((await row('Feet (ft)')) === '5,280', 'a mile is 5,280 feet');
    assert((await row('Conversion')) === '1 mi = 1.609344 km', await row('Conversion'));

    await page.goto(`${base}/tools/area-converter`);
    await pick('From', 'ac');
    await pick('To', 'm2');
    await statIs('Square metres (m²)', '4,046.86');
    assert((await row('Square feet (ft²)')) === '43,560', await row('Square feet (ft²)'));

    await page.goto(`${base}/tools/volume-converter`);
    await pick('From', 'impgal');
    await pick('To', 'gal');
    await statIs('US gallons (US gal)', '1.20095');
    assert((await row('Litres (L)')) === '4.54609', 'imperial gallon in litres');

    await page.goto(`${base}/tools/weight-converter`);
    await field('Value').fill('2.5');
    await pick('From', 'st');
    await pick('To', 'kg');
    await statIs('Kilograms (kg)', '15.8757');
    assert((await row('Pounds (lb)')) === '35', await row('Pounds (lb)'));
  });

  await test('Temperature, Speed and Data Size Converters explain the tricky cases', async () => {
    await page.goto(`${base}/tools/temperature-converter`);
    await field('Temperature').fill('-40');
    await statIs('Fahrenheit (°F)', '-40');
    await field('Temperature').fill('-300');
    await page.getByRole('alert').filter({ hasText: 'That is below absolute zero' }).waitFor();
    assert(await page.locator('.stat').count() === 0, 'no result below absolute zero');

    await page.goto(`${base}/tools/speed-converter`);
    await statIs('Miles per hour (mph)', '62.1371');
    assert(await page.locator('.panel--result .lc-alert').count() === 0, 'no note without Mach');
    await pick('To', 'mach');
    await statIs('Mach', '0.081629');
    assert(/Mach is approximate/.test(await note().textContent()), 'Mach note');

    await page.goto(`${base}/tools/data-size-converter`);
    await statIs('Gibibytes (GiB)', '0.931323');
    assert(/Decimal and binary sizes differ/.test(await note().textContent()), 'decimal and binary note');
    await field('Value').fill('1');
    await pick('From', 'TB');
    await statIs('Gibibytes (GiB)', '931.323');
    assert((await row('Tebibytes (TiB, binary)')) === '0.9094947018', await row('Tebibytes (TiB, binary)'));
  });

  await test('Resolution Calculator gives megapixels, aspect ratio and pixel density', async () => {
    await page.goto(`${base}/tools/resolution-calculator`);
    await field('Width').fill('1920');
    await field('Height').fill('1080');
    await field('Screen diagonal').fill('24');
    await statIs('Megapixels', '2.07');
    await statIs('Aspect ratio', '16:9');
    await statIs('Pixel density', '92 PPI');
    assert((await row('Width')) === '20.92 in (53.13 cm)', await row('Width'));
    await field('Width').fill('3440');
    await field('Height').fill('1440');
    await statIs('Aspect ratio', '43:18');
    assert(/^21:9, ultrawide/.test(await row('Nearest common ratio')), await row('Nearest common ratio'));
    await field('Width').fill('1000');
    await field('Height').fill('100');
    await statIs('Aspect ratio', '10:1');
    assert((await row('Nearest common ratio')) === 'None is close. The nearest is 32:9, 181.3% off.', await row('Nearest common ratio'));
    await field('Width').fill('0');
    await page.getByRole('alert').filter({ hasText: 'Enter a width and a height' }).waitFor();
  });

  await test('BMI Calculator works in metric and US units and says what BMI cannot tell', async () => {
    await page.goto(`${base}/tools/bmi-calculator`);
    await field('Height').fill('175');
    await field('Weight').fill('70');
    await statIs('BMI', '22.9');
    await statIs('Category', 'Normal weight');
    await statIs('Healthy weight', '56.7 to 76.3 kg');
    assert(/does not tell muscle from fat/.test(await note().textContent()), 'adult note');
    await page.getByRole('radio', { name: 'US', exact: true }).click();
    await field('Height').fill('5');
    await field('Inches').fill('9');
    await field('Weight').fill('154');
    await statIs('BMI', '22.7');
    await statIs('Healthy weight', '125 to 169 lb');
    await field('Weight').fill('210');
    await statIs('Category', 'Obesity class I');
  });

  await test('Calorie Calculator shows maintenance and targets, with a table to download', async () => {
    await page.goto(`${base}/tools/calorie-calculator`);
    await page.getByRole('radio', { name: 'Male', exact: true }).click();
    await field('Age').fill('30');
    await field('Height').fill('180');
    await field('Weight').fill('80');
    await pick('Activity', 'moderate');
    await statIs('Maintenance', '2,759 kcal');
    await statIs('Mild weight loss', '2,509 kcal');
    await statIs('Weight loss', '2,259 kcal');
    await statIs('BMR', '1,780 kcal');
    assert(/not medical advice/.test(await note().textContent()), 'estimate note');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    assert(out.name === 'calorie-targets.tsv', out.name);
    const lines = out.bytes.toString('utf8').split('\n');
    assert(lines[0] === 'Activity\tFactor\tMaintenance\tMild loss\tLoss\tMild gain\tGain' && lines[3] === 'Moderate\t1.55\t2759\t2509\t2259\t3009\t3259', lines.join(' / '));
    // Tab-separated results show as a table on the page.
    assert((await page.locator('.result-table tbody tr').nth(1).locator('td').allTextContents()).slice(0, 2).join('|') === 'Lightly active|1.375', 'light activity row');
    await field('Age').fill('10');
    await page.getByRole('alert').filter({ hasText: 'Check the age' }).waitFor();
    // A resting burn below zero must never show as a target.
    await page.getByRole('radio', { name: 'Female', exact: true }).click();
    await field('Age').fill('100');
    await field('Height').fill('50');
    await field('Weight').fill('10');
    await page.getByRole('alert').filter({ hasText: 'Check your height, weight and age' }).waitFor();
    assert(await page.locator('.stat').count() === 0, 'no targets for impossible measurements');
  });

  await test('Running Pace Calculator finds pace, time or distance, with splits and predictions', async () => {
    await page.goto(`${base}/tools/running-pace-calculator`);
    await pick('Race', '10k');
    await field('Time').fill('50:00');
    await statIs('Pace', '5:00 /km');
    await statIs('Speed', '12 km/h');
    assert((await row('Pace per mile')) === '8:03', await row('Pace per mile'));
    assert((await row('Marathon, Riegel estimate')) === '3:50:01', await row('Marathon, Riegel estimate'));
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).click());
    const lines = out.bytes.toString('utf8').split('\n');
    assert(out.name === 'splits.tsv' && lines.length === 11 && lines[10] === '10\t10\t5:00\t50:00', `${out.name}: ${lines.join(' / ')}`);

    await page.getByRole('radio', { name: 'Time', exact: true }).click();
    await pick('Race', 'half');
    await field('Pace per km').fill('5:00');
    await statIs('Time', '1:45:29');
    await field('Pace per km').fill('soon');
    await page.getByRole('alert').filter({ hasText: 'Check the pace' }).waitFor();

    await page.getByRole('radio', { name: 'Distance', exact: true }).click();
    await page.getByRole('radio', { name: 'Miles', exact: true }).click();
    await field('Time').fill('1:00:00');
    await field('Pace per mile').fill('8:00');
    await statIs('Distance', '7.5 mi');
    assert((await page.locator('.result-table th').allTextContents()).join('|') === 'Split|Mile|Time|Elapsed', 'splits header');

    // A typo in the time must not freeze the page building millions of splits.
    await page.getByRole('radio', { name: 'Kilometres', exact: true }).click();
    await field('Time').fill('99999999');
    await field('Pace per km').fill('0:01');
    await statIs('Distance', '6 billion km');
    await statIs('Time', '1,666,666 h 39 min');
    assert(await page.locator('.result-table, .text-panels textarea[readonly]').count() === 0, 'no splits table past 1,000 km');
    assert(/Splits are listed for distances up to 1,000 km/.test(await note().textContent()), await note().textContent());
  });

  await test('Unit and health calculators fit a 390px phone without sideways scrolling', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    try {
      const pick2 = (label, v) => phone.getByLabel(label, { exact: true }).selectOption(v);
      // Defaults, and the values whose headline is widest: small fractions (Mach, mm in miles) and big numbers.
      const cases = [
        ['unit-converter'], ['length-converter'], ['area-converter'], ['volume-converter'], ['weight-converter'], ['temperature-converter'],
        ['speed-converter'], ['data-size-converter'], ['resolution-calculator'], ['bmi-calculator'], ['calorie-calculator'], ['running-pace-calculator'],
        ['speed-converter', async () => { await pick2('To', 'mach'); }, 'Mach', '0.081629'],
        ['length-converter', async () => { await pick2('From', 'mm'); await pick2('To', 'mi'); }, 'Miles (mi)', '6.214 ×\u00a010⁻⁷'],
        ['length-converter', async () => { await pick2('From', 'mi'); await pick2('To', 'mm'); }, 'Millimetres (mm)', '1,609,344'],
        ['temperature-converter', async () => { await phone.getByLabel('Temperature', { exact: true }).fill('1234567'); }, 'Fahrenheit (°F)', '2,222,253'],
        ['unit-converter', async () => { await pick2('Unit type', 'energy'); await phone.getByLabel('Value', { exact: true }).fill('1000000000000000'); await pick2('To', 'ev'); }, 'Electronvolts (eV)', '2.611 ×\u00a010³⁷'],
      ];
      for (const [slug, prep, label, value] of cases) {
        await phone.goto(`${base}/tools/${slug}`);
        await phone.locator('.stat').first().waitFor();
        if (prep) {
          await prep();
          await phone.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 5000 });
        }
        const m = await phone.evaluate(() => ({
          page: document.documentElement.scrollWidth - window.innerWidth,
          cards: [...document.querySelectorAll('.stat dd')].filter((d) => d.scrollWidth > d.clientWidth + 1).map((d) => d.textContent),
        }));
        assert(m.page <= 0, `${slug} overflows by ${m.page}px`);
        assert(m.cards.length === 0, `${slug}: ${m.cards.join(', ')} spills out of its card`);
      }
    } finally {
      await phone.close();
    }
  });
}
