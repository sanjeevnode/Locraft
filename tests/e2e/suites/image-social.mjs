// Batch image-social: the size table (live text tool), captions (file tool) and six hands-on canvas tools.
// Each check reads the real result: image sizes and pixels of the downloads, ZIP contents, the meta tags.
import { unzipSync } from 'fflate';

export default async function imageSocial(t) {
  const { test, assert, page, base, browser, download, png, makePng, pngSize, uploadAndRun } = t;
  const field = (label, p = page) => p.getByLabel(label, { exact: true });
  const open = async (slug, file = png, p = page) => {
    await p.goto(`${base}/tools/${slug}`);
    await p.locator('[data-testid="file-input"]').setInputFiles(file);
    await p.locator('.isx[data-ready] canvas').first().waitFor({ timeout: 15000 });
  };
  /** Opens a tool that needs no file, once it takes input. */
  const ready = async (slug, p = page) => {
    await p.goto(`${base}/tools/${slug}`);
    await p.locator('.isx[data-ready] canvas').first().waitFor({ timeout: 15000 });
  };
  const mainDownload = (p = page) => download(p, () => p.getByRole('button', { name: 'Download', exact: true }).click());
  /** Size and colours of an image, read by the browser: points are fractions of the width and height. */
  const look = (bytes, points = []) => page.evaluate(async ([b64, pts]) => {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([u]));
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const at = ([fx, fy]) => Array.from(ctx.getImageData(Math.min(bmp.width - 1, Math.floor(fx * bmp.width)), Math.min(bmp.height - 1, Math.floor(fy * bmp.height)), 1, 1).data);
    // Share of near-white pixels in the top fifth: meme text.
    const top = ctx.getImageData(0, 0, bmp.width, Math.max(1, Math.floor(bmp.height / 5))).data;
    let white = 0;
    for (let i = 0; i < top.length; i += 4) if (top[i] > 235 && top[i + 1] > 235 && top[i + 2] > 235) white++;
    return { w: bmp.width, h: bmp.height, px: pts.map(at), white: white / (top.length / 4) };
  }, [Buffer.from(bytes).toString('base64'), points]);
  const near = (rgba, rgb, tol = 24) => rgb.every((v, i) => Math.abs(rgba[i] - v) <= tol);
  const unzip = (bytes) => Object.entries(unzipSync(new Uint8Array(bytes))).sort(([a], [b]) => a.localeCompare(b));

  await test('Social Media Image Sizes filters the shared table and says when it was checked', async () => {
    await page.goto(`${base}/tools/social-media-image-sizes`);
    const table = page.locator('.result-table');
    await table.getByText('Channel banner').waitFor();
    await page.getByText('This table was last checked in December 2026.').waitFor();
    await field('Platform').selectOption('YouTube');
    await page.waitForFunction(() => document.querySelectorAll('.result-table tbody tr').length === 2);
    assert((await table.innerText()).includes('2560') && (await table.innerText()).includes('16:9'), 'YouTube banner row');
    await field('Platform').selectOption('all');
    await field('Search').fill('story');
    await page.waitForFunction(() => document.querySelectorAll('.result-table tbody tr').length === 1);
    assert((await table.innerText()).includes('1920'), 'story is 1080 × 1920');
    await field('Search').fill('fax machine');
    await page.getByText('No sizes match').waitFor();
  });

  await test('Add Caption to Image adds a bar below, or a band over the picture, in the same format', async () => {
    await uploadAndRun(page, 'add-caption-to-image', [png], /Add caption to 1 image/);
    await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
    let out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'photo-caption.png', `name ${out.name}`);
    let size = pngSize(out.bytes);
    assert(size.width === 400 && size.height > 300 && size.height < 400, `bar below adds height: ${size.width}×${size.height}`);
    let img = await look(out.bytes, [[0.01, 0.995], [0.01, 0.1]]);
    assert(near(img.px[0], [17, 17, 17], 6), `bar colour ${img.px[0]}`);
    assert(img.px[1][2] > 140, `picture kept on top ${img.px[1]}`);
    // A band over the bottom keeps the size and darkens the picture under it.
    await field('Position').selectOption('bottom');
    await page.getByRole('button', { name: /Add caption to 1 image/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
    out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
    size = pngSize(out.bytes);
    assert(size.width === 400 && size.height === 300, `overlay keeps the size: ${size.width}×${size.height}`);
    img = await look(out.bytes, [[0.01, 0.98]]);
    assert(img.px[0][1] < 130, `band darkens the picture ${img.px[0]}`);
    // A caption taller than the picture is refused over it, not cut off.
    await field('Caption').fill(Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`).join('\n'));
    await page.getByRole('button', { name: /Add caption to 1 image/ }).first().click();
    await page.getByText(/caption is taller than this picture/).waitFor({ timeout: 10000 });
    // No caption: a clear message instead of a file.
    await field('Caption').fill('');
    await page.getByRole('button', { name: /Add caption to 1 image/ }).first().click();
    await page.getByText('Type a caption first.').waitFor({ timeout: 10000 });
  });

  await test('Social Image Maker downloads the exact preset size, as PNG or JPG', async () => {
    await ready('social-image-maker');
    await field('Size').selectOption('x-header');
    await page.getByRole('radio', { name: 'Colour', exact: true }).click();
    await field('Colour').fill('#00ff00');
    await field('Headline').fill('Opening day');
    await page.getByText('X header, 1500 × 500 px, 3:1').waitFor();
    let out = await mainDownload();
    assert(out.name === 'opening-day-1500x500.png', `name ${out.name}`);
    const { width, height } = pngSize(out.bytes);
    assert(width === 1500 && height === 500, `size ${width}×${height}`);
    const img = await look(out.bytes, [[0.01, 0.02]]);
    assert(near(img.px[0], [0, 255, 0], 2), `background ${img.px[0]}`);
    await page.getByRole('radio', { name: 'JPG' }).click();
    await field('Size').selectOption('ig-story');
    out = await mainDownload();
    assert(out.name.endsWith('-1080x1920.jpg') && out.bytes[0] === 0xff && out.bytes[1] === 0xd8, `JPG ${out.name}`);
    const jpg = await look(out.bytes);
    assert(jpg.w === 1080 && jpg.h === 1920, `story ${jpg.w}×${jpg.h}`);
  });

  await test('OG Image Maker makes a 1200 × 630 PNG and escaped meta tags', async () => {
    await ready('og-image-maker');
    await field('Title').fill('Fish & "chips" guide');
    await field('Image address').fill('https://example.org/og/fish.png');
    await page.getByRole('radio', { name: 'Dark' }).click();
    const tags = page.getByLabel('Meta tags to copy', { exact: true });
    await page.waitForFunction(() => document.querySelector('.isx-code')?.textContent?.includes('Fish &amp; &quot;chips&quot; guide'));
    const text = await tags.innerText();
    assert(text.includes('<meta property="og:image" content="https://example.org/og/fish.png">'), 'og:image');
    assert(text.includes('<meta name="twitter:card" content="summary_large_image">'), 'twitter card');
    assert(text.includes('<meta property="og:image:width" content="1200">'), 'width');
    await page.getByRole('button', { name: 'Copy', exact: true }).click();
    await page.locator('.isx-status').filter({ hasText: /copied|blocked/ }).waitFor();
    const out = await mainDownload();
    assert(out.name === 'fish-chips-guide-og.png', `name ${out.name}`);
    const { width, height } = pngSize(out.bytes);
    assert(width === 1200 && height === 630, `size ${width}×${height}`);
    const img = await look(out.bytes, [[0.005, 0.5]]);
    assert(img.px[0][0] < 60, `dark theme background ${img.px[0]}`);
  });

  await test('Social Media Image Resizer makes one image per size, one by one or as a ZIP', async () => {
    await open('social-media-image-resizer');
    await page.getByRole('button', { name: 'None', exact: true }).click();
    await page.getByText('No sizes chosen').waitFor();
    await page.getByRole('checkbox', { name: /^Story/ }).check();
    await page.getByRole('checkbox', { name: /^Header/ }).check();
    await page.locator('.isx-result').nth(1).waitFor();
    const zip = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).click());
    assert(zip.name === 'photo-social-sizes.zip', `zip ${zip.name}`);
    const files = unzip(zip.bytes);
    assert(files.length === 2, `entries ${files.map(([n]) => n)}`);
    assert(files[0][0] === 'photo-ig-story-1080x1920.png' && files[1][0] === 'photo-x-header-1500x500.png', `names ${files.map(([n]) => n)}`);
    const a = pngSize(Buffer.from(files[0][1])), b = pngSize(Buffer.from(files[1][1]));
    assert(a.width === 1080 && a.height === 1920 && b.width === 1500 && b.height === 500, `sizes ${JSON.stringify([a, b])}`);
    // Fit on a colour: the bands above and below the picture are that colour.
    await page.getByRole('radio', { name: 'Fit whole image' }).click();
    await page.getByRole('radio', { name: 'Colour', exact: true }).click();
    await field('Background colour').fill('#ff0000');
    const one = await download(page, () => page.getByRole('button', { name: 'Download Instagram story' }).click());
    const img = await look(one.bytes, [[0.5, 0.02], [0.5, 0.5]]);
    assert(img.w === 1080 && img.h === 1920, `story ${img.w}×${img.h}`);
    assert(near(img.px[0], [255, 0, 0], 2), `band ${img.px[0]}`);
    assert(!near(img.px[1], [255, 0, 0], 40), `picture in the middle ${img.px[1]}`);
    // The focal point moves with the keyboard.
    await page.getByRole('radio', { name: 'Crop to fill' }).click();
    const focal = page.getByRole('button', { name: /^Focal point/ });
    await focal.focus();
    await page.keyboard.press('Shift+ArrowLeft');
    assert(/40% across/.test(await focal.getAttribute('aria-label')), await focal.getAttribute('aria-label'));
  });

  await test('Meme Generator draws outlined text that can be moved, and keeps the picture size', async () => {
    await open('meme-generator');
    await field('Top text').fill('when it works');
    await field('Bottom text').fill('');
    await page.getByRole('button', { name: 'Add text box' }).click();
    await field('Text 3').waitFor();
    const box = page.getByRole('button', { name: /^Top text\./ });
    const before = await box.evaluate((el) => el.style.top);
    await box.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
    // The box follows the text once the picture is redrawn, on the next frame.
    await page.waitForFunction((b) => parseFloat(document.querySelector('.isx-box')?.style.top ?? '0') > parseFloat(b), before, { timeout: 5000 })
      .catch(async () => { throw new Error(`not moved from ${before}: ${await box.evaluate((el) => el.style.top)}`); });
    // Text moved to the far left stays whole on the picture: its box starts at the left edge, not past it.
    await field('Text 3').fill('a wide line of text');
    const extra = page.getByRole('button', { name: /^Text 3\./ });
    await extra.focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.waitForTimeout(200);
    const left = await extra.evaluate((el) => parseFloat(el.style.left));
    assert(left >= -1 && left < 15, `text kept inside the picture, left ${left}%`);
    await page.getByRole('button', { name: 'Remove text 3' }).click();
    assert(await field('Text 3').count() === 0, 'text box removed');
    const out = await mainDownload();
    assert(out.name === 'photo-meme.png', `name ${out.name}`);
    const img = await look(out.bytes);
    assert(img.w === 400 && img.h === 300, `size ${img.w}×${img.h}`);
    assert(img.white > 0.01, `white text drawn: ${img.white}`);
  });

  await test('Instagram Grid Maker cuts tiles named in posting order, the bottom-right tile first', async () => {
    await open('instagram-grid-maker');
    await page.getByRole('radio', { name: '3 × 2' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.isx-profile canvas').length === 6);
    const zip = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).click());
    const files = unzip(zip.bytes);
    assert(files.length === 6 && files[0][0] === 'photo-grid-post-01.png' && files[5][0] === 'photo-grid-post-06.png', `names ${files.map(([n]) => n)}`);
    const first = await look(files[0][1], [[0.5, 0.5]]), last = await look(files[5][1], [[0.5, 0.5]]);
    assert(first.w === 1080 && first.h === 1080, `tile ${first.w}×${first.h}`);
    // The test picture gets redder to the right and greener lower down.
    assert(first.px[0][0] > last.px[0][0] + 80 && first.px[0][1] > last.px[0][1] + 60, `post 1 is bottom right: ${first.px[0]} vs ${last.px[0]}`);
    await page.getByRole('radio', { name: 'Portrait 4:5' }).click();
    const one = await download(page, () => page.getByRole('button', { name: 'Download post 1' }).click());
    assert(one.name === 'photo-grid-post-01.png', one.name);
    const s = pngSize(one.bytes);
    assert(s.width === 1080 && s.height === 1350, `portrait tile ${s.width}×${s.height}`);
  });

  await test('Instagram Carousel Splitter suggests the slide count and cuts seamless slides', async () => {
    const wide = { name: 'wide.png', mimeType: 'image/png', buffer: makePng(1200, 300) };
    await open('instagram-carousel-splitter', wide);
    await page.getByText('4 slides suit this picture’s shape.').waitFor();
    assert(await field('Slides').inputValue() === '4', 'four slides suggested');
    await page.waitForFunction(() => document.querySelectorAll('.isx-strip canvas').length === 4);
    const zip = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).click());
    assert(zip.name === 'wide-carousel.zip', zip.name);
    const files = unzip(zip.bytes);
    assert(files.map(([n]) => n).join() === 'wide-slide-01.png,wide-slide-02.png,wide-slide-03.png,wide-slide-04.png', `names ${files.map(([n]) => n)}`);
    const s1 = await look(files[0][1], [[0.99, 0.5]]), s2 = await look(files[1][1], [[0.005, 0.5]]), s4 = await look(files[3][1], [[0.5, 0.5]]);
    assert(s1.w === 1080 && s1.h === 1080, `slide ${s1.w}×${s1.h}`);
    // Seamless: the right edge of slide 1 matches the left edge of slide 2.
    assert(near(s1.px[0], s2.px[0].slice(0, 3), 6), `edges ${s1.px[0]} / ${s2.px[0]}`);
    assert(s4.px[0][0] > s1.px[0][0] + 100, `slides run left to right ${s1.px[0]} / ${s4.px[0]}`);
    // The suggestion follows the slide shape: 4:5 slides are narrower, so more of them suit.
    await page.getByRole('radio', { name: 'Portrait 4:5' }).click();
    await page.getByText('5 slides suit this picture’s shape.').waitFor();
  });

  await test('image-social hands-on tools fit a 390px phone without sideways scrolling', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    try {
      for (const slug of ['social-image-maker', 'og-image-maker']) {
        await ready(slug, p);
        const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert(over <= 0, `${slug} overflows by ${over}px`);
      }
      for (const slug of ['social-media-image-resizer', 'meme-generator', 'instagram-grid-maker', 'instagram-carousel-splitter']) {
        await open(slug, png, p);
        await p.waitForTimeout(300);
        const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert(over <= 0, `${slug} overflows by ${over}px`);
      }
      assert(problems.length === 0, problems.join(' | '));
    } finally { await ctx.close(); }
  });
}
