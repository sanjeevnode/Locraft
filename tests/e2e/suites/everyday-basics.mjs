// Batch everyday-basics: live calculators and a generator, loaded from their batch module.
export default async function everydayBasics(t) {
  const { test, assert, page, base, download } = t;
  const stat = (label) => page.locator('.stat', { has: page.locator('dt', { hasText: label }) }).locator('dd');

  await test('Percentage Calculator answers live, with no Generate button', async () => {
    await page.goto(`${base}/tools/percentage-calculator`);
    await stat('15% of 200').waitFor();
    assert((await stat('15% of 200').textContent()) === '30', await stat('15% of 200').textContent());
    assert(await page.getByRole('button', { name: 'Generate' }).count() === 0, 'no Generate button');
    await page.getByRole('radio', { name: '% change from X to Y' }).click();
    await page.getByLabel('X', { exact: true }).fill('80');
    await page.getByLabel('Y', { exact: true }).fill('100');
    await page.waitForFunction(() => [...document.querySelectorAll('.stat dd')].some((d) => d.textContent === '25%'));
    // Decimals can be typed one key at a time.
    await page.getByLabel('Y', { exact: true }).fill('');
    await page.getByLabel('Y', { exact: true }).pressSequentially('100.5');
    assert((await page.getByLabel('Y', { exact: true }).inputValue()) === '100.5', 'typing a decimal point works');
  });

  await test('Age Calculator counts years, months and days between two dates', async () => {
    await page.goto(`${base}/tools/age-calculator`);
    await page.getByLabel('Date of birth').fill('2000-02-29');
    await page.getByLabel('Age on').fill('2026-12-09');
    await page.waitForFunction(() => [...document.querySelectorAll('.stat')].map((s) => s.textContent).join('|') === 'Years26|Months9|Days10');
    await page.getByText('In 82 days').waitFor();
  });

  await test('Random Number Generator makes unique numbers in range and downloads them', async () => {
    await page.goto(`${base}/tools/random-number-generator`);
    await page.getByLabel('From', { exact: true }).fill('1');
    await page.getByLabel('To', { exact: true }).fill('10');
    await page.getByLabel('How many', { exact: true }).fill('10');
    await page.getByRole('button', { name: 'Generate' }).click();
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 10);
    const nums = (await page.locator('.text-panels textarea[readonly]').inputValue()).split('\n').map(Number);
    assert(new Set(nums).size === 10 && nums.every((n) => n >= 1 && n <= 10), nums.join(','));
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'random-numbers.txt', out.name);
  });
}
