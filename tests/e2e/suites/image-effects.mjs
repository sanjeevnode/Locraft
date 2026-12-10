// Batch image-effects: one file tool per effect, the colour blindness simulator (one result per type),
// and two hands-on tools (Image Effects, Image to ASCII Art). Results are decoded and their pixels checked.
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** An RGBA PNG drawn by f(x, y) → [r, g, b, a]. */
function pngOf(w, h, f) {
  const row = w * 4 + 1;
  const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(f(x, y), y * row + 1 + x * 4);
  // The "Up" filter (each row minus the one above) keeps big, smooth test pictures small.
  for (let y = h - 1; y > 0; y--) {
    raw[y * row] = 2;
    for (let i = 1; i < row; i++) raw[y * row + i] = (raw[y * row + i] - raw[(y - 1) * row + i]) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

export default async function imageEffects(t) {
  const { test, assert, page, base, browser, uploadAndRun, download, png, png2, pngSize } = t;
  const done = (n = 0, timeout = 30000) => page.locator('[data-status="done"]').nth(n).waitFor({ timeout });
  const fileDownload = () => download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
  /** Decodes image bytes in the page and returns the pixels at the given points. */
  const pixelsAt = (bytes, points, p = page) => p.evaluate(async ([b64, pts]) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]); // no fetch: the page's CSP blocks data: requests
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    return { width: bmp.width, height: bmp.height, px: pts.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data)) };
  }, [bytes.toString('base64'), points]);
  /** Every distinct grey level in a downloaded picture (sampled on a grid). */
  const levels = (bytes) => page.evaluate(async (b64) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]);
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 7) { seen.add(d[i]); seen.add(d[i + 1]); seen.add(d[i + 2]); }
    return [...seen].sort((a, b) => a - b);
  }, bytes.toString('base64'));
  const halves = { name: 'halves.png', mimeType: 'image/png', buffer: pngOf(120, 80, (x) => (x < 60 ? [0, 0, 0, 255] : [255, 255, 255, 255])) };
  // A picture whose left half is see-through, to check transparency is kept.
  const clear = { name: 'clear.png', mimeType: 'image/png', buffer: pngOf(100, 60, (x) => (x < 50 ? [200, 40, 40, 0] : [40, 120, 200, 255])) };

  await test('Invert Colors makes the negative at full size', async () => {
    await uploadAndRun(page, 'invert-colors', [png], /Invert 1 image/);
    await done();
    const out = await fileDownload();
    assert(out.name === 'photo-inverted.png', out.name);
    const { width, height, px } = await pixelsAt(out.bytes, [[0, 0], [399, 299]]);
    assert(width === 400 && height === 300, `${width}×${height}`);
    // The source pixel at (0, 0) is (0, 0, 160).
    assert(px[0][0] === 255 && px[0][1] === 255 && px[0][2] === 95 && px[0][3] === 255, `(0,0) ${px[0]}`);
  });

  await test('Sepia, Posterize, Solarize and the threshold give the expected tones', async () => {
    await uploadAndRun(page, 'sepia-filter', [png, png2], /Apply sepia to 2 images/);
    await done(1);
    const zip = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).first().click());
    assert(zip.bytes[0] === 0x50 && zip.bytes[1] === 0x4b, 'two images come back as one ZIP');

    await page.goto(`${base}/tools/posterize-image`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    await page.getByLabel('Levels per channel', { exact: true }).fill('3');
    await page.getByRole('button', { name: /Posterize 1 image/ }).first().click();
    await done();
    const poster = await levels((await fileDownload()).bytes);
    assert(poster.every((v) => [0, 128, 255].includes(v)), `levels ${poster}`);

    await uploadAndRun(page, 'black-and-white-threshold', [png], /Convert 1 image/);
    await done();
    const bw = await fileDownload();
    assert(bw.name === 'photo-threshold.png', bw.name);
    const tones = await levels(bw.bytes);
    assert(tones.join() === '0,255', `threshold tones ${tones}`);

    await uploadAndRun(page, 'solarize-effect', [halves], /Solarize 1 image/);
    await done();
    const { px } = await pixelsAt((await fileDownload()).bytes, [[10, 10], [110, 10]]);
    assert(px[0][0] === 0 && px[1][0] === 0, `black stays black, white turns black: ${px}`);
  });

  await test('Duotone saves as JPG on request, and Vignette keeps transparency', async () => {
    await page.goto(`${base}/tools/duotone-effect`);
    await page.locator('[data-testid="file-input"]').setInputFiles([halves]);
    await page.getByLabel('Colours', { exact: true }).selectOption('custom');
    await page.getByLabel('Shadow colour', { exact: true }).fill('#ff0000');
    await page.getByLabel('Shadow colour', { exact: true }).blur();
    await page.getByRole('radio', { name: 'JPG' }).click();
    await page.getByRole('button', { name: /Apply duotone to 1 image/ }).first().click();
    await done();
    const jpg = await fileDownload();
    assert(jpg.name === 'halves-duotone.jpg' && jpg.bytes[0] === 0xff && jpg.bytes[1] === 0xd8, jpg.name);
    const { px } = await pixelsAt(jpg.bytes, [[10, 40], [110, 40]]);
    assert(px[0][0] > 230 && px[0][1] < 30 && px[0][2] < 30, `shadow is red: ${px[0]}`);
    assert(px[1][0] > 230 && px[1][1] > 190, `highlight is light pink: ${px[1]}`);

    await uploadAndRun(page, 'vignette-effect', [clear], /Add vignette to 1 image/);
    await done();
    const v = await fileDownload();
    const res = await pixelsAt(v.bytes, [[5, 5], [75, 30], [99, 0]]);
    assert(res.px[0][3] === 0, `see-through part kept: ${res.px[0]}`);
    assert(res.px[1][3] === 255 && res.px[2][2] < 120, `corner darkened: ${res.px[2]}`);
  });

  await test('Edges, Emboss, Grain, Halftone, Pencil and Pixelate keep the size', async () => {
    for (const [slug, verb, suffix] of [
      ['edge-detection', 'Find edges in', 'edges'], ['emboss-effect', 'Emboss', 'embossed'], ['film-grain-effect', 'Add grain to', 'grain'],
      ['halftone-effect', 'Apply halftone to', 'halftone'], ['pencil-sketch-effect', 'Sketch', 'sketch'], ['pixelate-image', 'Pixelate', 'pixelated'],
    ]) {
      await uploadAndRun(page, slug, [png], new RegExp(`${verb} 1 image`));
      await done();
      const out = await fileDownload();
      const { width, height } = pngSize(out.bytes);
      assert(out.name === `photo-${suffix}.png` && width === 400 && height === 300, `${slug}: ${out.name} ${width}×${height}`);
      if (slug === 'pixelate-image') {
        const { px } = await pixelsAt(out.bytes, [[0, 0], [15, 15], [16, 0]]);
        assert(px[0].join() === px[1].join() && px[0].join() !== px[2].join(), `16 px blocks: ${px}`);
      }
      if (slug === 'edge-detection') {
        const edgesOf = await levels(out.bytes);
        assert(Math.max(...edgesOf) < 60, `a smooth gradient has only faint edges: ${edgesOf.at(-1)}`);
      }
    }
  });

  await test('Color Blindness Simulator makes one picture per chosen type', async () => {
    await uploadAndRun(page, 'color-blindness-simulator', [png], /Simulate on 1 image/);
    await page.locator('.result-list .lc-file').nth(2).waitFor({ timeout: 30000 });
    const names = await page.locator('.result-list .lc-file__name').evaluateAll((els) => els.map((e) => e.getAttribute('title')));
    assert(names.join() === 'photo-protanopia.png,photo-deuteranopia.png,photo-tritanopia.png', names.join());
    const one = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
    const { px } = await pixelsAt(one.bytes, [[399, 0]]);
    // Source (254, 0, 160): protanopia keeps blue and shifts the red.
    assert(px[0][2] > 140 && px[0][0] < 140, `protanopia ${px[0]}`);
    await page.goto(`${base}/tools/color-blindness-simulator`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    for (const n of ['Protanopia (no red cones)', 'Deuteranopia (no green cones)', 'Tritanopia (no blue cones)']) await page.getByRole('switch', { name: n }).click();
    await page.getByRole('button', { name: /Simulate on 1 image/ }).first().click();
    await page.getByText('Choose at least one type of colour blindness to simulate.').waitFor();
  });

  await test('a 24-megapixel photo is processed at full size without freezing the page', async () => {
    const big = { name: 'big.png', mimeType: 'image/png', buffer: pngOf(6000, 4000, (x, y) => [x & 255, y & 255, 90, 255]) };
    await page.goto(`${base}/tools/sepia-filter`);
    await page.locator('[data-testid="file-input"]').setInputFiles([big]);
    // Watch the page's frames while it works: no gap may be longer than a second and a half.
    await page.evaluate(() => {
      window.__gap = 0;
      let last = performance.now();
      const loop = () => { const now = performance.now(); window.__gap = Math.max(window.__gap, now - last); last = now; window.__raf = requestAnimationFrame(loop); };
      window.__raf = requestAnimationFrame(loop);
    });
    await page.getByRole('button', { name: /Apply sepia to 1 image/ }).first().click();
    await done(0, 120000);
    const gap = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__gap; });
    const out = await fileDownload();
    const { width, height } = pngSize(out.bytes);
    assert(width === 6000 && height === 4000, `${width}×${height}`);
    assert(gap < 1500, `longest pause ${Math.round(gap)} ms`);
  });

  await test('Image to ASCII Art shows the text, copies it and saves TXT and HTML', async () => {
    const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    try {
      await p.goto(`${base}/tools/image-to-ascii-art`);
      await p.locator('[data-testid="file-input"]').setInputFiles([halves]);
      const art = p.getByLabel('ASCII art', { exact: true });
      await art.waitFor();
      await p.getByLabel('Width in characters', { exact: true }).fill('40');
      await p.getByText('40 × 13 characters').waitFor();
      const text = await art.textContent();
      const lines = text.split('\n');
      assert(lines.length === 13 && lines.every((l) => l === '@'.repeat(20)), JSON.stringify(lines.slice(0, 2)));
      await p.getByRole('button', { name: 'Copy text' }).click();
      await p.getByRole('button', { name: 'Copied' }).waitFor();
      assert((await p.evaluate(() => navigator.clipboard.readText())).startsWith('@@@@'), 'clipboard');
      const txt = await download(p, () => p.getByRole('button', { name: 'Download TXT' }).click());
      assert(txt.name === 'halves-ascii.txt' && txt.bytes.toString('utf8').split('\n')[0] === '@'.repeat(20), txt.name);
      await p.getByRole('switch', { name: 'Light text on dark' }).click();
      await p.getByRole('switch', { name: 'Show colours' }).click();
      await p.getByLabel('ASCII art in colour', { exact: true }).waitFor();
      const html = await download(p, () => p.getByRole('button', { name: 'Download HTML' }).click());
      const page2 = html.bytes.toString('utf8');
      assert(html.name === 'halves-ascii.html' && page2.includes('background: #000000') && page2.includes('color:#ffffff'), html.name);
      await p.getByRole('radio', { name: 'Your own' }).click();
      // Typed characters stay text in the coloured preview: markup is never built from them.
      await p.getByLabel('Your characters, darkest first', { exact: true }).fill('<b>');
      const coloured = p.getByLabel('ASCII art in colour', { exact: true });
      await p.waitForFunction(() => document.querySelector('[aria-label="ASCII art in colour"]')?.textContent.includes('<'));
      assert(await coloured.locator('b').count() === 0, 'no element made from typed characters');
      const spans = await coloured.locator('span').evaluateAll((els) => els.map((e) => [e.textContent, e.style.color]));
      assert(spans.length > 0 && spans.some(([t]) => t.includes('b') || t.includes('<')), JSON.stringify(spans.slice(0, 3)));
      await p.getByLabel('Your characters, darkest first', { exact: true }).fill('x');
      await p.getByText('Type at least two characters').waitFor();
      assert(problems.length === 0, problems.join(' | '));
    } finally { await ctx.close(); }
  });

  await test('Image Effects previews every effect and saves the chosen one at full size', async () => {
    await page.goto(`${base}/tools/image-effects`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    const strip = page.getByRole('radiogroup', { name: 'Effects' });
    await strip.waitFor();
    assert(await strip.getByRole('radio').count() === 14, 'fourteen effects');
    // Every small preview gets drawn.
    await page.waitForFunction(() => document.querySelectorAll('.fx__thumb-canvas').length === 14, null, { timeout: 20000 });
    // Keyboard: arrows move between effects.
    await strip.getByRole('radio', { name: 'Sepia' }).focus();
    await page.keyboard.press('ArrowRight');
    assert(await strip.getByRole('radio', { name: 'Black and white' }).getAttribute('aria-checked') === 'true', 'arrow key picks the next effect');
    await strip.getByRole('radio', { name: 'Pixelate' }).click();
    await page.getByRole('heading', { name: 'Pixelate' }).waitFor();
    await page.getByLabel('Block size', { exact: true }).fill('40');
    await page.getByRole('button', { name: 'Compare with the original' }).click();
    await page.getByRole('img', { name: 'The original photo' }).waitFor();
    await page.getByRole('button', { name: 'Showing the original' }).click();
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
    assert(out.name === 'photo-pixelated.png', out.name);
    const { width, height, px } = await pixelsAt(out.bytes, [[0, 0], [39, 39], [40, 0]]);
    assert(width === 400 && height === 300, `${width}×${height}`);
    assert(px[0].join() === px[1].join() && px[0].join() !== px[2].join(), `40 px blocks at full size: ${px}`);
    await page.getByText('photo-pixelated.png downloaded').waitFor();
  });
}
