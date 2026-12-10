// Batch design-css: the hands-on CSS generators (live preview, CSS, PNG and SVG downloads) and the CSS Formatter.
export default async function designCss(t) {
  const { test, assert, page, base, download, browser, makePng, pngSize } = t;

  const field = (label, p = page) => p.getByLabel(label, { exact: true });
  /** Opens a tool and waits until its island has hydrated: the page is server-rendered, so earlier input is lost. */
  async function open(slug, p = page) {
    await p.goto(`${base}/tools/${slug}`);
    await p.waitForFunction(() => {
      const i = document.querySelector('astro-island[component-url*="CustomTool"], astro-island[component-url*="TextRunner"]');
      return i && !i.hasAttribute('ssr') && (!i.querySelector('.dcss') || i.querySelector('.dcss[data-ready]'));
    }, null, { timeout: 15000 });
  }
  const code = (title = 'CSS', p = page) => p.getByLabel(`${title} code`, { exact: true }).innerText();
  /** Waits until the CSS block contains the text, and says what it held when it does not. */
  async function expectCode(part, title = 'CSS', p = page) {
    try {
      await p.waitForFunction(([t, s]) => document.querySelector(`[aria-label="${t} code"]`)?.textContent?.includes(s), [title, part], { timeout: 5000 });
    } catch {
      throw new Error(`${title} should contain "${part}"; it was:\n${await code(title, p)}`);
    }
  }
  /** Waits for a computed style on the element with this test id. */
  async function expectStyle(testId, prop, check, what) {
    try {
      await page.waitForFunction(([id, pr, src]) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        return el && new RegExp(src).test(getComputedStyle(el)[pr]);
      }, [testId, prop, check.source], { timeout: 5000 });
    } catch {
      const now = await page.evaluate(([id, pr]) => getComputedStyle(document.querySelector(`[data-testid="${id}"]`))[pr], [testId, prop]);
      throw new Error(`${what}: ${prop} is "${now}"`);
    }
  }
  /** Reads pixels of a downloaded PNG in the page (a data: image is allowed by the site's policy). */
  const pixels = (bytes, points) => page.evaluate(async ([b64, pts]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    return pts.map(([px, py]) => [...x.getImageData(px, py, 1, 1).data]);
  }, [bytes.toString('base64'), points]);
  const near = (a, b, tol = 6) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= tol);

  await test('Gradient Generator edits stops and saves a PNG drawn like the CSS', async () => {
    await open('gradient-generator');
    await expectCode('linear-gradient(160deg, #2b1055 0%, #7597de 55%, #a8ffd9 100%)');
    // Click the bar at a quarter: a fourth stop appears there, in the colour the gradient had.
    const bar = page.getByRole('group', { name: /^Colour stops: click the bar/ });
    await bar.scrollIntoViewIfNeeded();
    const box = await bar.boundingBox();
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
    await bar.getByRole('button').nth(3).waitFor({ timeout: 5000 });
    await expectCode(' 25%,');
    // The new stop is selected: type its position, then move it with the keyboard.
    await field('Position').fill('30');
    await expectCode(' 30%,');
    await page.getByRole('button', { name: /^Stop 2: .* at 30%$/ }).press('Shift+ArrowRight');
    await expectCode(' 40%,');
    await page.getByRole('button', { name: /^Stop 2: .* at 40%$/ }).press('Delete');
    await page.waitForFunction(() => document.querySelectorAll('.dcss__bar .dcss__handle').length === 3, null, { timeout: 5000 });

    await page.getByRole('radio', { name: 'Radial' }).click();
    await page.getByRole('radio', { name: 'Ellipse' }).click();
    await field('Centre X').fill('20');
    await expectCode('radial-gradient(ellipse at 20% 50%, #2b1055 0%');

    // Lagoon: linear, 90°, from #00c6a7 to #1e4bd2. The PNG must run left to right in those colours.
    await page.getByRole('button', { name: 'Lagoon', exact: true }).click();
    await expectCode('background: linear-gradient(90deg, #00c6a7 0%, #1e4bd2 100%);');
    await field('Image width').fill('300');
    await field('Image height').fill('200');
    const png = await download(page, () => page.getByRole('button', { name: 'Download PNG' }).click());
    assert(png.name === 'gradient-300x200.png', png.name);
    const { width, height } = pngSize(png.bytes);
    assert(width === 300 && height === 200, `size ${width}×${height}`);
    const [left, mid, right] = await pixels(png.bytes, [[0, 100], [150, 100], [299, 100]]);
    assert(near(left, [0, 198, 167]) && near(right, [30, 75, 210]), `ends ${left} ${right}`);
    assert(near(mid, [15, 137, 189], 8), `middle ${mid}`);

    // A see-through end stop: CSS mixes in premultiplied alpha, so halfway is the first colour at half opacity,
    // not a half-way colour. The PNG must match.
    await page.getByRole('button', { name: /^Stop 2:/ }).focus();
    await field('Opacity').fill('0');
    await expectCode('linear-gradient(90deg, #00c6a7 0%, rgb(30 75 210 / 0) 100%)');
    const fade = await download(page, () => page.getByRole('button', { name: 'Download PNG' }).click());
    const [fl, fm] = await pixels(fade.bytes, [[0, 100], [150, 100]]);
    assert(near(fl, [0, 198, 167]) && fl[3] === 255, `fade start ${fl}`);
    assert(near(fm, [0, 198, 167], 8) && Math.abs(fm[3] - 128) <= 4, `fade middle ${fm}`);

    // Too many pixels: said plainly, nothing saved.
    await field('Image width').fill('8000');
    await field('Image height').fill('8000');
    await page.getByText('That is over 40 megapixels').first().waitFor();
  });

  await test('Mesh Gradient Generator moves points by dragging and saves the background', async () => {
    await open('mesh-gradient-generator');
    await expectCode('radial-gradient(circle at 12% 18%, #ff8fb1 0%, rgb(255 143 177 / 0) 60%)');
    await page.getByTestId('mesh-preview').scrollIntoViewIfNeeded();
    const stage = await page.getByTestId('mesh-preview').boundingBox();
    const point = page.getByRole('button', { name: /^Point 1:/ });
    const p = await point.boundingBox();
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width * 0.4, stage.y + stage.height * 0.6, { steps: 6 });
    await page.mouse.up();
    const css = await code();
    const m = /circle at ([\d.]+)% ([\d.]+)%, #ff8fb1/.exec(css);
    assert(m && Math.abs(Number(m[1]) - 40) < 2 && Math.abs(Number(m[2]) - 60) < 2, `dragged to ${m?.[1]}, ${m?.[2]}`);
    // Arrow keys move the focused point.
    await page.getByRole('button', { name: /^Point 2:/ }).press('Shift+ArrowDown');
    await expectCode('circle at 85% 22%, #7c9cff');
    await field('Points').fill('6');
    await expectCode('background-color: #f6e7ff;');
    assert((await code()).match(/radial-gradient/g).length === 6, 'six layers');
    await page.getByRole('button', { name: 'Randomise' }).click();
    await field('Image width').fill('320');
    await field('Image height').fill('180');
    const png = await download(page, () => page.getByRole('button', { name: 'Download PNG' }).click());
    const size = pngSize(png.bytes);
    assert(png.name === 'mesh-gradient-320x180.png' && size.width === 320 && size.height === 180, `${png.name} ${size.width}×${size.height}`);
  });

  await test('Box Shadow and Text Shadow generators stack layers and show them live', async () => {
    await open('box-shadow-generator');
    await page.getByRole('button', { name: 'Sharp', exact: true }).click();
    await expectCode('box-shadow: 6px 6px 0 0 #1f2433;');
    await expectStyle('shadow-card', 'boxShadow', /rgb\(31, 36, 51\) 6px 6px 0px 0px/, 'sharp shadow on the card');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await field('X offset').fill('-12');
    await field('Blur').fill('30');
    await field('Shadow colour').fill('#ff0000');
    await field('Shadow opacity').fill('50');
    await page.getByRole('switch', { name: 'Inset (inside the box)' }).click();
    await expectCode('6px 6px 0 0 #1f2433,\n    inset -12px 8px 30px 0 rgb(255 0 0 / 0.5);');
    await expectStyle('shadow-card', 'boxShadow', /inset/, 'inset layer');
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expectCode('box-shadow: 6px 6px 0 0 #1f2433;');

    await open('text-shadow-generator');
    await field('Preview text').fill('Hello there');
    assert((await page.getByTestId('shadow-text').innerText()) === 'Hello there', 'preview text');
    await page.getByRole('button', { name: 'Long shadow', exact: true }).click();
    await expectCode('1px 1px 0 #a83a1c');
    await expectCode('24px 24px 0 #a83a1c;');
    // 24 layers: picked from a list.
    await field('Layers').selectOption('23');
    assert(await field('X offset').inputValue() === '24', 'layer 24 is selected');
    await page.getByRole('button', { name: 'Outline', exact: true }).click();
    await expectCode('-2px -2px 0 #28282e');
    await expectStyle('shadow-text', 'textShadow', /rgb\(40, 40, 46\) -2px -2px 0px/, 'outline shadow');
  });

  await test('Border Radius and Blob generators write the 8-value radius and save an SVG', async () => {
    await open('border-radius-generator');
    await expectCode('border-radius: 48px 12px;');
    await field('Top left').fill('40');
    await field('Bottom right').fill('0');
    await expectCode('border-radius: 40px 12px 0;');
    await expectStyle('radius-box', 'borderTopLeftRadius', /^40px$/, 'top left corner');
    await page.getByRole('switch', { name: 'Elliptical corners' }).click();
    await field('Top left, down').fill('80');
    await expectCode('border-radius: 40px 12px 0 / 80px 12px 0;');
    await expectStyle('radius-box', 'borderTopLeftRadius', /^40px 80px$/, 'elliptical corner');
    await page.getByRole('switch', { name: 'Link all corners' }).click();
    await field('All corners, across').fill('20');
    await page.getByRole('radio', { name: 'Percent' }).click();
    await expectCode('border-radius: 7% / 40%;');

    await open('css-blob-generator');
    const before = await code();
    assert(/border-radius: (\d+% ){4}\/ \d+% \d+% \d+% \d+%;/.test(before), before);
    await page.getByRole('button', { name: 'Randomise' }).click();
    await page.waitForFunction((b) => document.querySelector('[aria-label="CSS code"]').textContent !== b, before);
    await field('Wobble').fill('0');
    await expectCode('border-radius: 50% 50% 50% 50% / 50% 50% 50% 50%;');
    await page.getByRole('radio', { name: 'Solid' }).click();
    await field('Colour').fill('#336699');
    await expectCode('background: #336699;');
    const svg = await download(page, () => page.getByRole('button', { name: 'Download SVG' }).click());
    const text = svg.bytes.toString('utf8');
    assert(svg.name === 'blob.svg' && text.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') && /<path d="M[\d.,]+C[^"]+Z" fill="#336699"\/>/.test(text), text.slice(0, 200));
    assert(text === await code('SVG'), 'the saved SVG is the SVG shown');
  });

  await test('CSS Button and Neo-Brutalism generators show hover, pressed and focus states', async () => {
    await open('css-button-generator');
    await field('Background').fill('#0a7d4f');
    await expectCode('background: #0a7d4f;');
    await field('Button text').fill('Sign up');
    assert((await page.getByTestId('demo-button').innerText()) === 'Sign up', 'button text');
    for (const s of ['.button:hover {', '.button:active {', '.button:focus-visible {', 'prefers-reduced-motion']) await expectCode(s);
    // Hover is darkened automatically: pin it and read the colour the preview button really has.
    await page.getByRole('radio', { name: 'Hover' }).click();
    const hover = /\.button:hover \{\n {2}background: (#[0-9a-f]{6});/.exec(await code())[1];
    const rgb = `rgb(${[1, 3, 5].map((i) => parseInt(hover.slice(i, i + 2), 16)).join(', ')})`;
    await expectStyle('demo-button', 'backgroundColor', new RegExp(`^${rgb.replace(/[()]/g, '\\$&')}$`), 'pinned hover');
    await page.getByRole('radio', { name: 'Focus' }).click();
    await expectStyle('demo-button', 'outlineStyle', /^solid$/, 'pinned focus ring');
    await field('Text colour').fill('#9fd9bf');
    await page.getByText(/under the 4.5:1 that WCAG asks for/).waitFor();

    await open('neo-brutalism-generator');
    await page.getByRole('button', { name: 'Tomato', exact: true }).click();
    await expectCode('box-shadow: 8px 8px 0 #111111;');
    await expectCode('.brutal-button:active {\n  transform: translate(8px, 8px);');
    await page.getByRole('switch', { name: 'Show pressed' }).click();
    await expectStyle('brutal-button', 'transform', /^matrix\(1, 0, 0, 1, 8, 8\)$/, 'pinned pressed state');
    await field('Border width').fill('6');
    await expectStyle('brutal-card', 'borderTopWidth', /^6px$/, 'thick border');
  });

  await test('Glassmorphism and Neumorphism generators write their CSS and preview it', async () => {
    await open('glassmorphism-generator');
    await field('Blur').fill('20');
    await field('Transparency').fill('70');
    await expectCode('background: rgb(255 255 255 / 0.3);');
    await expectCode('backdrop-filter: blur(20px) saturate(160%);');
    await expectCode('-webkit-backdrop-filter: blur(20px) saturate(160%);');
    await expectStyle('glass-card', 'backdropFilter', /blur\(20px\)/, 'backdrop blur');
    // A photo opens into memory as the background, and is not part of the CSS.
    await page.getByTestId('glass-file').setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: makePng(64, 48) });
    await page.getByRole('button', { name: 'Your photo', exact: true }).waitFor();
    assert(await page.locator('.dcss-glass-stage').evaluate((el) => el.style.background.includes('blob:')), 'photo behind the glass');
    assert(!(await code()).includes('blob:'), 'no photo in the CSS');
    await page.getByTestId('glass-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await page.getByText('Choose a JPG, PNG, WebP, GIF, AVIF, BMP or SVG image.').waitFor();

    await open('neumorphism-generator');
    await expectCode('box-shadow: 16px 16px 32px #bec3c9,\n    -16px -16px 32px #ffffff;');
    await page.getByRole('radio', { name: 'Pressed' }).click();
    await expectCode('box-shadow: inset 16px 16px 32px');
    await expectStyle('neu-shape', 'boxShadow', /inset/, 'pressed shape');
    await field('Distance').fill('10');
    await expectCode('inset 10px 10px 20px');
    await field('Light from').selectOption('bottom-right');
    await expectCode('inset -10px -10px 20px');
    await page.getByRole('radio', { name: 'Convex' }).click();
    await expectCode('background: linear-gradient(325deg,');
  });

  await test('CSS Pattern and Noise generators fill the preview and save a noise tile', async () => {
    await open('css-pattern-generator');
    await field('Pattern').selectOption('checks');
    await field('Size').fill('40');
    await field('Pattern opacity').fill('100');
    await expectCode('background-image: repeating-conic-gradient(#6b5b8c 0 25%, transparent 0 50%);');
    await expectCode('background-size: 40px 40px;');
    await expectStyle('pattern-preview', 'backgroundImage', /repeating-conic-gradient/, 'checks');
    const fills = await page.getByTestId('pattern-preview').evaluate((el) => { const r = el.getBoundingClientRect(), s = el.parentElement.getBoundingClientRect(); return r.width >= s.width - 2 && r.height >= s.height - 2; });
    assert(fills, 'the pattern fills the panel');
    await field('Pattern').selectOption('triangles');
    await expectCode('background-size: 40px 20px;');

    await open('css-noise-generator');
    await expectCode("background-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'");
    await expectCode("baseFrequency='0.8' numOctaves='4'");
    await field('Frequency').fill('1.2');
    await expectCode("baseFrequency='1.2'");
    await field('Tile size').fill('128');
    const png = await download(page, () => page.getByRole('button', { name: 'Download PNG' }).click());
    const { width, height } = pngSize(png.bytes);
    assert(png.name === 'noise-128px.png' && width === 128 && height === 128, `${png.name} ${width}×${height}`);
    const px = await pixels(png.bytes, [[3, 3], [40, 17], [64, 64], [90, 100], [120, 7], [7, 120]]);
    assert(px.every((p) => p[3] === 255), 'the PNG has the background colour');
    assert(new Set(px.map((p) => p.join())).size > 2, `grain varies: ${px.join(' | ')}`);
    await page.getByRole('switch', { name: 'Transparent PNG (no background)' }).click();
    const clear = await download(page, () => page.getByRole('button', { name: 'Download PNG' }).click());
    const cp = await pixels(clear.bytes, [[3, 3], [40, 17], [64, 64], [90, 100]]);
    assert(cp.some((p) => p[3] < 255), `transparent grain: ${cp.join(' | ')}`);
  });

  await test('Copy CSS puts the exact code on the clipboard', async () => {
    const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const p = await ctx.newPage();
    try {
      await open('box-shadow-generator', p);
      await p.getByRole('button', { name: 'Floating', exact: true }).click();
      await p.getByRole('button', { name: 'Copy CSS' }).click();
      await p.getByRole('button', { name: 'Copy CSS' }).getByText('Copied').waitFor();
      const clip = await p.evaluate(() => navigator.clipboard.readText());
      assert(clip === await code('CSS', p) && clip.includes('0 24px 48px -12px rgb(31 36 51 / 0.35)'), clip);
    } finally { await ctx.close(); }
  });

  await test('CSS Formatter tidies CSS and refuses broken CSS with the line', async () => {
    await open('css-formatter');
    const input = page.locator('.text-panels textarea').first();
    const output = page.locator('.text-panels textarea[readonly]');
    await input.fill('a,b>c{color:red;margin:0 auto}@media (max-width:600px){a{display:none}}');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('display: none'), null, { timeout: 8000 });
    assert(await output.inputValue() === 'a,\nb > c {\n  color: red;\n  margin: 0 auto\n}\n\n@media (max-width:600px) {\n  a {\n    display: none\n  }\n}\n', JSON.stringify(await output.inputValue()));
    await page.getByRole('radio', { name: 'Tabs' }).click();
    await page.getByRole('switch', { name: 'Blank line between rules' }).click();
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('}\n@media'), null, { timeout: 8000 });
    assert((await output.inputValue()).includes('\tcolor: red;'), 'tabs');
    const out = await download(page, () => page.getByRole('button', { name: 'Download' }).first().click());
    assert(out.name === 'formatted.css' && out.bytes.toString().startsWith('a,\nb > c {'), out.name);
    // A large stylesheet is formatted in pieces and comes out whole.
    const big = Array.from({ length: 3000 }, (_, i) => `.r${i}{margin:${i}px;color:red}`).join('');
    await input.fill(big);
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.endsWith('.r2999 {\n\tmargin: 2999px;\n\tcolor: red\n}\n'), null, { timeout: 30000 });
    const bigOut = await output.inputValue();
    assert(bigOut.split('{').length - 1 === 3000 && bigOut.startsWith('.r0 {\n\tmargin: 0px;'), bigOut.slice(0, 80));
    await input.fill('.card {\n  color: red;\n\n.title { font-weight: 700; }');
    await page.getByText('This CSS cannot be formatted: line 1').waitFor();
    await page.getByText('A { opened here is never closed.').waitFor();
    await input.fill('Just a sentence, not a stylesheet');
    await page.getByText('This does not look like CSS').waitFor();
  });
}
