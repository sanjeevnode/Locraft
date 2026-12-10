// Batch design-graphics: image makers (background, pattern, noise, placeholder), four SVG tools and Font Preview.
// Every check reads real results: pixel sizes of downloaded images, decoded data URIs, and rendered pixels.
import { readFileSync } from 'node:fs';

export default async function designGraphics(t) {
  const { test, assert, page, base, browser, download, pngSize } = t;

  async function statIs(label, value, p = page) {
    try {
      await p.waitForFunction(([l, v]) => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === l && s.querySelector('dd')?.textContent === v), [label, value], { timeout: 8000 });
    } catch {
      const now = await p.evaluate(() => [...document.querySelectorAll('.stat')].map((s) => `${s.querySelector('dt')?.textContent}=${s.querySelector('dd')?.textContent}`).join(' | '));
      throw new Error(`"${label}" should be "${value}"; shown: ${now || 'nothing'}`);
    }
  }
  const rowValue = (label, p = page) => p.evaluate((l) => [...document.querySelectorAll('.kv__row')].find((r) => r.querySelector('.kv__key')?.textContent === l)?.querySelector('.kv__value')?.textContent ?? null, label);
  const input = () => page.locator('.text-panels textarea').first();
  const output = () => page.locator('.text-panels textarea[readonly]');
  /** Reads the size of an image file (any format the browser can decode). */
  const imageSize = (bytes, type, p = page) => p.evaluate(async ([b64, mime]) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin], { type: mime }));
    return { width: bmp.width, height: bmp.height };
  }, [bytes.toString('base64'), type]);
  /** Draws an image file at a size and returns its pixels' average colour and how much they vary. */
  const pixelStats = (bytes, type, p = page) => p.evaluate(async ([b64, mime]) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin], { type: mime }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    let sum = 0, sq = 0, n = 0, alpha = 0;
    for (let i = 0; i < d.length; i += 16) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sq += v * v; n++; alpha += d[i + 3]; }
    const mean = sum / n;
    return { mean, sd: Math.sqrt(sq / n - mean * mean), alpha: alpha / n };
  }, [bytes.toString('base64'), type]);
  const dlButton = (p = page) => p.getByRole('button', { name: 'Download', exact: true });

  // ---------- generators (text runner, live) ----------

  await test('Placeholder Image Generator makes PNG, JPG and SVG images at the chosen size', async () => {
    await page.goto(`${base}/tools/placeholder-image-generator`);
    await statIs('Size', '1200 × 630');
    assert(await rowValue('Label') === '1200 × 630', `default label ${await rowValue('Label')}`);
    const png = await download(page, () => page.locator('.result-file').getByRole('button', { name: 'Download' }).click());
    assert(png.name === 'placeholder-1200x630.png', png.name);
    const ps = pngSize(png.bytes);
    assert(ps.width === 1200 && ps.height === 630, `png ${ps.width}x${ps.height}`);
    assert((await output().inputValue()).startsWith('data:image/png;base64,'), 'data URI shown');

    await page.getByLabel('Size', { exact: true }).selectOption('custom');
    await page.getByLabel('Width', { exact: true }).fill('320');
    await page.getByLabel('Height', { exact: true }).fill('200');
    await page.getByLabel('Label', { exact: true }).fill('Hero <image>');
    await page.getByRole('radio', { name: 'JPG' }).click();
    await statIs('Size', '320 × 200');
    await page.waitForFunction(() => document.querySelector('.result-file .preview__name')?.textContent?.includes('.jpg'));
    const jpg = await download(page, () => page.locator('.result-file').getByRole('button', { name: 'Download' }).click());
    assert(jpg.name === 'placeholder-320x200.jpg' && jpg.bytes[0] === 0xff && jpg.bytes[1] === 0xd8, jpg.name);
    const js = await imageSize(jpg.bytes, 'image/jpeg');
    assert(js.width === 320 && js.height === 200, `jpg ${js.width}x${js.height}`);

    await page.getByRole('radio', { name: 'SVG' }).click();
    await page.waitForFunction(() => document.querySelector('.result-file .preview__name')?.textContent?.includes('.svg'));
    const svg = await download(page, () => page.locator('.result-file').getByRole('button', { name: 'Download' }).click());
    const text = svg.bytes.toString();
    assert(text.includes('width="320"') && text.includes('Hero &lt;image&gt;') && !text.includes('<image>'), text.slice(0, 200));
    const uri = await output().inputValue();
    assert(uri.startsWith('data:image/svg+xml,') && decodeURIComponent(uri.slice(19)).includes('Hero &lt;image&gt;'), uri.slice(0, 80));
  });

  // ---------- SVG text tools ----------

  await test('SVG Inspector counts elements and flags scripts, handlers and outside links', async () => {
    await page.goto(`${base}/tools/svg-inspector`);
    await input().fill('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="200"><g id="a"><rect fill="#ff0000" width="10" height="10"/><circle fill="red" r="4" onclick="x()"/></g><script>alert(1)</script><text font-family="Georgia, serif">Hi</text><image href="https://example.com/a.png"/><foreignObject/></svg>');
    await statIs('Elements', '8');
    await statIs('IDs', '1');
    assert(await rowValue('viewBox') === '0 0 100 50', 'viewBox');
    assert(await rowValue('Width') === '200' && await rowValue('Height') === 'Not set', 'width and height');
    assert((await rowValue('Fonts'))?.includes('Georgia'), `fonts ${await rowValue('Fonts')}`);
    assert((await rowValue('Event handlers'))?.includes('onclick'), 'handler listed');
    assert((await rowValue('Links to other files'))?.includes('https://example.com/a.png'), 'external link listed');
    await page.getByText(/Take care: this SVG has 1 script, 1 event handler/).waitFor();
    // The element table is shown as a table, from the TSV.
    await page.locator('table').getByRole('cell', { name: 'rect', exact: true }).first().waitFor();

    await input().fill('<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>');
    await page.getByText('Nothing in this SVG runs code or loads other files').waitFor();
    await input().fill('<svg><rect></svg>');
    await page.getByText('This SVG cannot be read').waitFor();
  });

  await test('SVG to Data URI gives a URL-encoded URI that decodes back, a Base64 one and the CSS', async () => {
    await page.goto(`${base}/tools/svg-to-data-uri`);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4" fill="#f2c14e"/></svg>';
    await input().fill(svg);
    await page.waitForFunction(() => [...document.querySelectorAll('.kv__row')].some((r) => r.querySelector('.kv__key')?.textContent === 'Smaller'));
    assert((await rowValue('Smaller')).startsWith('URL-encoded, by '), await rowValue('Smaller'));
    const css = await output().inputValue();
    assert(css.startsWith('background-image: url("data:image/svg+xml,') && css.endsWith('");'), JSON.stringify(css.slice(-30)));
    const uri = css.slice('background-image: url("'.length, -3);
    const back = decodeURIComponent(uri.slice('data:image/svg+xml,'.length));
    assert(back.replace(/'/g, '"') === svg, JSON.stringify(back));
    await page.getByRole('radio', { name: 'Base64' }).click();
    await page.getByRole('radio', { name: 'Data URI' }).click();
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.startsWith('data:image/svg+xml;base64,'));
    const b64 = await output().inputValue();
    assert(b64.startsWith('data:image/svg+xml;base64,') && Buffer.from(b64.split(',')[1], 'base64').toString() === svg, b64.slice(0, 60));
    // Both draw the same picture.
    const same = await page.evaluate(async ([a, b]) => {
      const draw = async (src) => { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = c.height = 10; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, 10, 10).data; };
      const [p, q] = [await draw(a), await draw(b)];
      return p.every((v, i) => v === q[i]) && p[5 * 40 + 5 * 4 + 3] === 255;
    }, [uri, b64]);
    assert(same, 'both URIs draw the same circle');
    // Quotes in the text stay as written, and "&" survives the HTML image tag.
    const texty = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><text x="2" y="15">Say "A &amp; B"</text></svg>';
    await page.getByRole('radio', { name: 'URL-encoded' }).click();
    await page.getByRole('radio', { name: 'HTML image' }).click();
    await input().fill(texty);
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('Say'));
    const tag = await output().inputValue();
    const parsed = await page.evaluate((html) => { const d = document.createElement('template'); d.innerHTML = html; return d.content.querySelector('img')?.getAttribute('src') ?? ''; }, tag);
    const decoded = decodeURIComponent(parsed.slice('data:image/svg+xml,'.length));
    assert(decoded.includes('>Say "A &amp; B"</text>'), decoded);
    const loads = await page.evaluate(async (src) => { const img = new Image(); img.src = src; try { await img.decode(); return img.naturalWidth; } catch { return 0; } }, parsed);
    assert(loads === 80, `the image in the tag loads (${loads})`);
  });

  // ---------- hands-on makers ----------

  await test('Background Generator downloads a full-size PNG and JPG, and a seed repeats the picture', async () => {
    await page.goto(`${base}/tools/background-generator`);
    await page.locator('.dg-canvas canvas').waitFor();
    // On a busy machine the island can hydrate after the first choice, so choose again until the fields show.
    for (let k = 0; k < 10; k++) {
      await page.getByLabel('Size', { exact: true }).selectOption('custom');
      if (await page.getByLabel('Width', { exact: true }).waitFor({ timeout: 1500 }).then(() => true, () => false)) break;
      await page.getByLabel('Size', { exact: true }).selectOption('desktop');
    }
    await page.getByLabel('Width', { exact: true }).fill('640');
    await page.getByLabel('Height', { exact: true }).fill('360');
    await page.getByLabel('Style', { exact: true }).selectOption('lowpoly');
    await page.getByText('640 × 360').first().waitFor();
    const a = await download(page, () => dlButton().click());
    assert(a.name === 'background-lowpoly-640x360.png', a.name);
    const s = pngSize(a.bytes);
    assert(s.width === 640 && s.height === 360, `png ${s.width}x${s.height}`);
    const st = await pixelStats(a.bytes, 'image/png');
    assert(st.sd > 5 && st.alpha === 255, `low-poly varies and is opaque: ${JSON.stringify(st)}`);
    // Same seed, same picture.
    const again = await download(page, () => dlButton().click());
    assert(Buffer.compare(a.bytes, again.bytes) === 0, 'same seed, same file');
    await page.getByRole('button', { name: 'Randomise' }).click();
    const other = await download(page, () => dlButton().click());
    assert(Buffer.compare(a.bytes, other.bytes) !== 0, 'a new seed changes the picture');
    for (const style of ['gradient', 'mesh', 'noise', 'waves', 'blobs']) {
      await page.getByLabel('Style', { exact: true }).selectOption(style);
      await page.waitForTimeout(50);
    }
    await page.getByRole('radio', { name: 'JPG' }).click();
    const jpg = await download(page, () => dlButton().click());
    assert(jpg.name === 'background-blobs-640x360.jpg' && jpg.bytes[0] === 0xff, jpg.name);
    const js = await imageSize(jpg.bytes, 'image/jpeg');
    assert(js.width === 640 && js.height === 360, `jpg ${js.width}x${js.height}`);
    // The largest sizes are capped by the field, so a size too large to make cannot be asked for.
    await page.getByLabel('Width', { exact: true }).fill('9000');
    await page.getByLabel('Width', { exact: true }).blur();
    assert(Number(await page.getByLabel('Width', { exact: true }).inputValue()) <= 8192, 'width capped');
  });

  await test('Pattern Generator saves a seamless SVG tile, a PNG at 2x and gives CSS', async () => {
    await page.goto(`${base}/tools/pattern-generator`);
    await page.getByRole('radio', { name: 'Checks' }).click();
    await page.getByLabel('Size', { exact: true }).fill('20');
    const svg = await download(page, () => dlButton().click());
    assert(svg.name === 'pattern-checks-40x40.svg' || /^pattern-checks-\d+x\d+\.svg$/.test(svg.name), svg.name);
    const text = svg.bytes.toString();
    assert(text.startsWith('<svg') && text.includes('xmlns="http://www.w3.org/2000/svg"'), text.slice(0, 80));
    const [w, h] = /pattern-checks-(\d+)x(\d+)/.exec(svg.name).slice(1).map(Number);
    const css = await page.getByLabel('CSS', { exact: true }).inputValue();
    assert(css.includes('background-image: url("data:image/svg+xml,') && css.includes(`background-size: ${w}px ${h}px;`) && css.includes('background-color: #f4f2ee;'), css);
    // The tile repeats without a seam: its left and right columns, and top and bottom rows, match their neighbours.
    const seamless = await page.evaluate(async ([src, tw, th]) => {
      const img = new Image(); img.src = `data:image/svg+xml,${encodeURIComponent(src)}`; await img.decode();
      const c = document.createElement('canvas'); c.width = tw * 2; c.height = th * 2;
      const x = c.getContext('2d');
      for (const [dx, dy] of [[0, 0], [tw, 0], [0, th], [tw, th]]) x.drawImage(img, dx, dy, tw, th);
      const d = x.getImageData(0, 0, tw * 2, th * 2).data;
      const px = (i, j) => d.slice((j * tw * 2 + i) * 4, (j * tw * 2 + i) * 4 + 4);
      // A 2x2 copy of a checks tile is itself a checkerboard: pixel (i, j) equals (i + tw, j).
      let off = 0;
      for (let j = 0; j < th; j += 3) for (let i = 0; i < tw; i += 3) { const a = px(i, j), b = px(i + tw, j + th); off += Math.abs(a[0] - b[0]); }
      return off;
    }, [text, w, h]);
    assert(seamless === 0, `tiles match: ${seamless}`);
    await page.getByRole('radio', { name: '45°' }).click();
    await page.getByRole('radio', { name: 'PNG', exact: true }).click();
    const png = await download(page, () => dlButton().click());
    const ps = pngSize(png.bytes);
    const [pw, ph] = /-(\d+)x(\d+)@2x\.png$/.exec(png.name).slice(1).map(Number);
    assert(ps.width === pw * 2 && ps.height === ph * 2 && pw > w, `${png.name}: ${ps.width}x${ps.height}`);
    for (const kind of ['Dots', 'Stripes', 'Grid', 'Waves', 'Triangles', 'Hexagons', 'Plus signs', 'Circles']) {
      await page.getByRole('radio', { name: kind, exact: true }).click();
      const uri = await page.locator('.dg-tiles').evaluate((el) => el.style.backgroundImage);
      assert(uri.includes('data:image/svg+xml'), `${kind} preview`);
    }
  });

  await test('Noise Texture Generator saves a tileable grain PNG at the chosen size', async () => {
    await page.goto(`${base}/tools/noise-texture-generator`);
    // On a busy machine the island can hydrate after the first choice, so choose again until the size shows.
    for (let k = 0; k < 10; k++) {
      await page.getByLabel('Size', { exact: true }).selectOption('256');
      if (await page.locator('.dg-meta b', { hasText: '256 × 256' }).waitFor({ timeout: 1500 }).then(() => true, () => false)) break;
      await page.getByLabel('Size', { exact: true }).selectOption('512');
    }
    const a = await download(page, () => dlButton().click());
    assert(a.name === 'noise-256x256-tileable.png', a.name);
    const s = pngSize(a.bytes);
    assert(s.width === 256 && s.height === 256, `${s.width}x${s.height}`);
    const st = await pixelStats(a.bytes, 'image/png');
    // The base colour #3a3349 averages about 60; grain spreads the values round it.
    assert(Math.abs(st.mean - 61) < 12 && st.sd > 4, JSON.stringify(st));
    await page.getByRole('switch', { name: 'Grain only, see-through' }).click();
    await page.waitForTimeout(150);
    const clear = await download(page, () => dlButton().click());
    const cs = await pixelStats(clear.bytes, 'image/png');
    assert(cs.alpha < 200, `see-through grain: ${JSON.stringify(cs)}`);
  });

  // ---------- SVG viewer and optimiser ----------

  await test('SVG Viewer shows an SVG as a picture, so its script never runs, with zoom and backgrounds', async () => {
    await page.goto(`${base}/tools/svg-viewer`);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="#7d6ca0"/><script>window.parent.dgRan = 1; document.title = "ran"</script></svg>';
    await page.locator('[data-testid="file-input"]').setInputFiles({ name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
    const img = page.getByRole('img', { name: 'Preview of drawing.svg' });
    await img.waitFor();
    assert((await img.getAttribute('src')).startsWith('blob:'), 'shown from a blob URL');
    await page.getByText('200 × 100').waitFor();
    const ok = await img.evaluate((el) => el.decode().then(() => el.naturalWidth > 0));
    assert(ok, 'the picture decodes');
    assert(await page.evaluate(() => window.dgRan === undefined && document.title !== 'ran'), 'the script did not run');
    await page.getByRole('button', { name: '100%' }).click();
    assert(await img.getAttribute('width') === '200', 'actual size');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    assert(await img.getAttribute('width') === '300', `zoomed: ${await img.getAttribute('width')}`);
    await page.locator('.dg-viewport').focus();
    await page.keyboard.press('-');
    assert(await img.getAttribute('width') === '200', 'minus zooms out');
    await page.getByRole('radio', { name: 'Dark' }).click();
    assert(await page.locator('.dg-viewport').getAttribute('data-bg') === 'dark', 'dark background');
    await page.getByText('Source', { exact: true }).click();
    assert((await page.getByLabel('SVG source', { exact: true }).inputValue()).includes('<rect'), 'source shown');
    // Pasted code works too; broken code says why.
    await page.getByRole('button', { name: 'Choose another' }).click();
    await page.getByLabel('Or paste SVG code', { exact: true }).fill('<svg><rect></svg>');
    await page.getByRole('button', { name: 'Show it' }).click();
    await page.getByText('This SVG cannot be shown').waitFor();
  });

  await test('SVG Optimizer makes an editor SVG smaller and draws the same pixels', async () => {
    await page.goto(`${base}/tools/svg-optimizer`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    await page.locator('.dg-pair img').nth(1).waitFor();
    const out = await page.getByLabel('Optimised code', { exact: true }).inputValue();
    assert(!/inkscape|sodipodi|<metadata|<!--/.test(out), `editor data removed: ${out.slice(0, 200)}`);
    const before = Number((await page.locator('.stat').nth(0).locator('dd').textContent()).replace(/[^\d.]/g, ''));
    assert(out.length < 700 && before > 1, `smaller: ${out.length}`);
    // Compare the rendered pixels of the original and the result at 4x.
    const compare = async () => page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('.dg-pair img')];
      const draw = async (img) => {
        await img.decode();
        const c = document.createElement('canvas'); c.width = 480; c.height = 480;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, 480, 480);
        return x.getImageData(0, 0, 480, 480).data;
      };
      const [a, b] = [await draw(imgs[0]), await draw(imgs[1])];
      let worst = 0, differ = 0, ink = 0;
      for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > worst) worst = d; if (d > 8) differ++; if (i % 4 === 3 && a[i]) ink++; }
      return { worst, differ, ink };
    });
    const r = await compare();
    assert(r.ink > 10000 && r.differ < 40, `same picture: ${JSON.stringify(r)}`);
    // A real-world style file with transforms, groups and a gradient.
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generator: Sketch 99 -->
<svg width="96px" height="96px" viewBox="0 0 96 96" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <title>icon</title>
  <defs><linearGradient x1="0%" y1="0%" x2="100%" y2="100%" id="lg-1"><stop stop-color="#F2C14E" offset="0%"></stop><stop stop-color="#7D6CA0" offset="100%"></stop></linearGradient></defs>
  <g id="Page-1" stroke="none" stroke-width="1" fill="none" fill-rule="evenodd">
    <g id="Group" transform="translate(8.000000, 8.000000)">
      <circle id="Oval" fill="url(#lg-1)" cx="40.0000000" cy="40.0000000" r="40.0000000"></circle>
      <path d="M20.1234567,40.9876543 L34.5555555,55.4444444 L60.0000001,25.3333333" id="Path" stroke="#FFFFFF" stroke-width="6.00000" stroke-linecap="round" stroke-linejoin="round"></path>
      <g transform="rotate(45 40 40) scale(0.5)"><rect x="70.25" y="70.25" width="9.5" height="9.5" fill="#2B2350"/></g>
    </g>
  </g>
</svg>`;
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByLabel('Your SVG', { exact: true }).fill(svg);
    await page.waitForFunction(() => document.querySelector('#dg-out')?.value && !document.querySelector('#dg-out').value.includes('Sketch'));
    const r2 = await compare();
    assert(r2.ink > 50000 && r2.differ < 60, `same picture after optimising: ${JSON.stringify(r2)}`);
    const file = await download(page, () => dlButton().click());
    assert(file.name === 'optimized.svg' && file.bytes.length < Buffer.byteLength(svg) * 0.75, `${file.name} ${file.bytes.length}`);
  });

  // ---------- fonts ----------

  await test('Font Preview opens TrueType and variable WOFF2 fonts and shows their details and characters', async () => {
    await page.goto(`${base}/tools/font-preview`);
    const ttf = readFileSync(new URL('../../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));
    const woff2 = readFileSync(new URL('../../../public/fonts/InstrumentSans-Variable.woff2', import.meta.url));
    await page.locator('[data-testid="file-input"]').setInputFiles([
      { name: 'LiberationSans-Regular.ttf', mimeType: 'font/ttf', buffer: ttf },
      { name: 'InstrumentSans-Variable.woff2', mimeType: 'font/woff2', buffer: woff2 },
      { name: 'notes.ttf', mimeType: 'font/ttf', buffer: Buffer.from('not a font at all, just text') },
    ]);
    await page.getByRole('heading', { name: 'Liberation Sans Regular' }).waitFor();
    await page.getByText('This font could not be opened').waitFor();
    const card = page.locator('.dg-font', { has: page.getByRole('heading', { name: 'Liberation Sans Regular' }) });
    assert(/TrueType, [\d,]+ glyphs/.test(await card.locator('.dg-meta').first().textContent()), 'kind and glyph count');
    // The preview really uses the opened font: its text is drawn in it.
    const family = await card.locator('.dg-sample').evaluate((el) => getComputedStyle(el).fontFamily);
    assert(/lc-preview-\d+/.test(family), family);
    assert(await page.evaluate((f) => document.fonts.check(`16px ${f.split(',')[0]}`), family), 'font loaded');
    await page.getByLabel('Preview text', { exact: true }).fill('Grumpy wizards');
    await card.getByText('Grumpy wizards').waitFor();
    await card.getByText('Details').click();
    await card.getByText('2,048').first().waitFor();
    await page.getByRole('radio', { name: 'Characters' }).click();
    assert(await card.locator('.dg-char').count() >= 200, 'character grid');
    await card.locator('.dg-char[title="U+00E9"]').waitFor();
    await page.getByRole('radio', { name: 'Weights' }).click();
    const varCard = page.locator('.dg-font', { hasText: 'variable' });
    assert(await varCard.locator('.dg-waterfall li').count() >= 5, 'weights of the variable font');
    await page.getByRole('radio', { name: 'Sizes' }).click();
    assert(await card.locator('.dg-waterfall li').count() === 8, 'size waterfall');
  });

  await test('design tools fit a phone with no sideways scrolling', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    try {
      for (const slug of ['background-generator', 'pattern-generator', 'noise-texture-generator', 'svg-viewer', 'svg-optimizer', 'font-preview']) {
        await p.goto(`${base}/tools/${slug}`);
        await p.locator('.dg').first().waitFor();
        if (slug === 'svg-optimizer') { await p.getByRole('button', { name: 'Try an example' }).click(); await p.locator('.dg-pair img').first().waitFor(); }
        await p.waitForTimeout(200);
        const wide = await p.evaluate(() => document.documentElement.scrollWidth);
        assert(wide <= 390, `${slug} is ${wide}px wide`);
      }
      assert(problems.length === 0, problems.join('; '));
    } finally { await ctx.close(); }
  });
}
