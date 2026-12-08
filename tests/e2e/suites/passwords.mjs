// Password Generator: right length and characters, a strength rating, and nothing kept in storage.
export default async function passwordsSuite(t) {
  const { test, assert, page, download } = t;
  const output = () => page.locator('.text-panels textarea[readonly]').inputValue();

  await test('Password Generator makes strong random passwords and keeps none of them', async () => {
    await page.goto(`${t.base}/tools/password-generator`);
    await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 5);
    const first = (await output()).split('\n');
    assert(first.every((p) => p.length === 20), first.join(' '));
    assert(first.every((p) => /[A-Z]/.test(p) && /[a-z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p)), 'every kind of character');
    assert(new Set(first).size === 5, 'all different');
    await page.getByText('Very strong').first().waitFor();
    await page.getByText(/12\d bits of randomness/).first().waitFor();

    // Numbers only, no look-alikes: only 2–9 remain.
    for (const name of ['Capital letters (A to Z)', 'Small letters (a to z)', 'Symbols (! @ # and more)', 'Leave out look-alikes (0 O o 1 l I)']) await page.getByRole('switch', { name }).click();
    await page.waitForFunction(() => /^[2-9\n]+$/.test(document.querySelector('.text-panels textarea[readonly]')?.value || ''));
    await page.getByText(/^Fair$|^Weak$/).first().waitFor();

    await page.getByRole('button', { name: 'Generate' }).click();
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'passwords.txt' && out.bytes.toString().split('\n').length === 5, out.name);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    for (const p of first) assert(!stored.includes(p), 'a password is in storage');
    const shown = (await output()).split('\n');
    for (const p of shown) assert(!stored.includes(p), 'a password is in storage');
  });
}
