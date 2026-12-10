// Batch image-mockups: frames and devices drawn on a canvas, Code to Image, Image Viewer and Webcam Photo.
// Downloads are decoded in the page to check their size and real pixels. The webcam runs in its own Chromium with a fake camera.
export default async function imageMockups(t) {
  const { test, assert, page, base, download, makePng, pngSize, fixture } = t;
  const shot = { name: 'screen.png', mimeType: 'image/png', buffer: makePng(400, 300) };
  const small = { name: 'backdrop.png', mimeType: 'image/png', buffer: makePng(200, 100) };
  const save = (p = page) => download(p, () => p.getByRole('button', { name: 'Download', exact: true }).first().click());
  /** RGBA at each point of a downloaded PNG or JPG, decoded by the browser. */
  const pixels = (bytes, pts, p = page) => p.evaluate(async ([b64, pts]) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin]));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const x = c.getContext('2d');
    x.drawImage(bmp, 0, 0);
    return pts.map(([px, py]) => Array.from(x.getImageData(px, py, 1, 1).data));
  }, [bytes.toString('base64'), pts]);
  const near = (a, b, tol = 6) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
  const open = async (slug, file = shot) => {
    await page.goto(`${base}/tools/${slug}`);
    await page.locator('[data-testid="file-input"]').setInputFiles(file);
    await page.locator('[data-testid="mockup-preview"]').waitFor();
  };
  const sizeIs = async (w, h) => {
    const out = await save();
    const s = pngSize(out.bytes);
    assert(s.width === w && s.height === h, `saved ${s.width} × ${s.height}, wanted ${w} × ${h}`);
    return out;
  };

  await test('Browser Mockup frames a screenshot at 1× and 2× with the address in the bar', async () => {
    await open('browser-mockup');
    await page.getByText('400 × 300 px').waitFor();
    await page.getByLabel('Address', { exact: true }).fill('locraft.test/pricing');
    await page.getByText('Saves as PNG, 928 × 816 px').waitFor();
    // 400 px wide: chrome at half size, so 20 + 24 px of bars and 32 px of padding each side.
    const two = await sizeIs(928, 816);
    assert(/^screen-browser@2x\.png$/.test(two.name), two.name);
    await page.getByRole('radio', { name: '1×' }).click();
    const one = await sizeIs(464, 408);
    const [corner, middle] = await pixels(one.bytes, [[2, 2], [32 + 200, 32 + 44 + 150]]);
    assert(near(corner, [107, 91, 140, 255], 12), `gradient corner ${corner}`);
    assert(near(middle, [128, 128, 160, 255]), `screenshot centre ${middle}`);
    await page.getByText('Image saved').waitFor();
    // No background: the corners are clear.
    await page.getByRole('radio', { name: 'None', exact: true }).last().click();
    const clear = await save();
    const [c2] = await pixels(clear.bytes, [[1, 1]]);
    assert(c2[3] === 0, `transparent corner ${c2}`);
  });

  await test('macOS and Windows window frames draw their title bars in light and dark', async () => {
    await open('macos-window-frame');
    await page.getByLabel('Title', { exact: true }).fill('Notes');
    await page.getByRole('radio', { name: '1×' }).click();
    const mac = await sizeIs(464, 384);
    // The first round button sits 14 + 3 units in, on the middle of the 20-unit bar.
    const [dot] = await pixels(mac.bytes, [[32 + 10, 32 + 10]]);
    assert(near(dot, [255, 95, 87, 255], 30), `red button ${dot}`);
    await open('windows-window-frame');
    await page.getByRole('radio', { name: 'Dark', exact: true }).click();
    await page.getByRole('radio', { name: 'None', exact: true }).last().click();
    await page.getByRole('radio', { name: '1×' }).click();
    const win = await sizeIs(464, 384);
    const [corner, bar] = await pixels(win.bytes, [[1, 1], [32 + 150, 32 + 3]]);
    assert(corner[3] === 0, `clear corner ${corner}`);
    assert(near(bar, [32, 32, 32, 255], 4), `dark title bar ${bar}`);
  });

  await test('Phone, Tablet and Laptop mockups save the device at its set size, turned for landscape', async () => {
    await open('phone-mockup');
    await page.getByRole('radio', { name: '1×' }).click();
    const tall = await sizeIs(848, 1548);
    const [screen] = await pixels(tall.bytes, [[424, 774]]);
    assert(near(screen, [128, 128, 160, 255], 8), `screen centre ${screen}`);
    await page.getByRole('radio', { name: 'Landscape' }).click();
    await page.getByRole('radio', { name: 'Notch' }).click();
    await page.getByText('Saves as PNG, 1,548 × 848 px').waitFor();
    await sizeIs(1548, 848);
    await open('tablet-mockup');
    await page.getByRole('radio', { name: '1×' }).click();
    await sizeIs(1454, 1094);
    await page.getByRole('radio', { name: 'Portrait' }).click();
    await page.getByRole('switch', { name: 'Buttons' }).click();
    await sizeIs(892 + 192, 1252 + 192);
    await open('laptop-mockup');
    await page.getByRole('radio', { name: '1×' }).click();
    await page.getByRole('radio', { name: 'Midnight' }).click();
    const lap = await sizeIs(1938, 1192);
    const [mid] = await pixels(lap.bytes, [[969, 96 + 34 + 450]]);
    assert(near(mid, [128, 128, 160, 255], 8), `laptop screen ${mid}`);
  });

  await test('Screenshot Beautifier saves social sizes exactly and can use a picture as the background', async () => {
    await open('screenshot-beautifier');
    await page.getByLabel('Canvas size', { exact: true }).selectOption('post');
    await page.getByLabel('Caption', { exact: true }).fill('Release notes');
    await page.getByRole('radiogroup', { name: 'Caption colour' }).waitFor();
    await page.getByRole('radio', { name: 'Image', exact: true }).click();
    await page.locator('[data-testid="bg-input"]').setInputFiles(small);
    await page.getByRole('button', { name: 'Choose another image' }).waitFor();
    await page.getByRole('radio', { name: '1×' }).click();
    const out = await sizeIs(1080, 1080);
    const [corner] = await pixels(out.bytes, [[0, 0]]);
    // The backdrop is cropped to cover: its top-left becomes source pixel (50, 0), a dark blue, not the gradient.
    assert(near(corner, [64, 0, 160, 255], 10), `picture background ${corner}`);
    await page.getByLabel('Canvas size', { exact: true }).selectOption('16:9');
    await page.getByRole('radio', { name: '2×' }).click();
    const wide = pngSize((await save()).bytes);
    assert(Math.abs(wide.width / wide.height - 16 / 9) < 0.01, `16:9 is ${wide.width} × ${wide.height}`);
  });

  await test('Code to Image highlights code and saves matching PNG and SVG files', async () => {
    await page.goto(`${base}/tools/code-to-image`);
    // The page is server-rendered: wait until React has taken over (the preview gets its real size), or typing is lost.
    await page.waitForFunction(() => (document.querySelector('[data-testid="mockup-preview"]')?.clientWidth ?? 0) > 1);
    await page.getByLabel('Code', { exact: true }).fill('print("a < b")');
    await page.getByLabel('Language', { exact: true }).selectOption('python');
    await page.getByLabel('Colour theme', { exact: true }).selectOption('day');
    await page.getByRole('radio', { name: '1×' }).click();
    await page.getByText('1 line, Python').waitFor();
    assert(await page.getByLabel('Code', { exact: true }).inputValue() === 'print("a < b")', 'code box holds the typed code');
    await page.getByText('Saves as PNG, 535 × 212 px').waitFor();
    const png = await sizeIs(535, 212);
    assert(png.name === 'code-python.png', png.name);
    await page.getByRole('radio', { name: 'SVG' }).click();
    const svg = await save();
    const text = svg.bytes.toString('utf8');
    assert(svg.name === 'code-python.svg', svg.name);
    assert(/width="535" height="212"/.test(text), 'SVG has the PNG size');
    assert(text.includes('&quot;a &lt; b&quot;'), 'code is escaped');
    assert(text.includes('fill="#2b5fb8">print</tspan>'), 'print is coloured as a function');
    const svgOk = (src) => page.evaluate((s) => { const d = new DOMParser().parseFromString(s, 'image/svg+xml'); return d.querySelector('parsererror') ? 'parse error' : d.documentElement.getAttribute('width'); }, src);
    assert(await svgOk(text) === '535', 'SVG parses as XML');
    // A long paste with control characters: only the first 400 lines are drawn, the page stays responsive and the SVG still parses.
    await page.getByLabel('Code', { exact: true }).fill(Array.from({ length: 3000 }, (_, i) => `x${i} = "a\u0001b"`).join('\n'));
    await page.getByText('Only the first 400 of 3000 lines are shown', { exact: false }).waitFor();
    const big = await save();
    const bigText = big.bytes.toString('utf8');
    assert(/^\d+$/.test(await svgOk(bigText)), 'long SVG parses as XML');
    assert((bigText.match(/<text /g) ?? []).length === 401, 'title plus 400 code rows');
    // An empty box: no picture and no download.
    await page.getByLabel('Code', { exact: true }).fill('   ');
    await page.getByText('Paste some code to see the picture.').waitFor();
    assert(await page.getByRole('button', { name: 'Download', exact: true }).isDisabled(), 'Download is off without code');
  });

  await test('Image Viewer zooms, rotates, steps through pictures and reads camera details', async () => {
    await page.goto(`${base}/tools/image-viewer`);
    await page.locator('[data-testid="file-input"]').setInputFiles([shot, small, fixture('sample.tiff', 'image/tiff'), fixture('photo-gps.jpg', 'image/jpeg')]);
    const dims = page.locator('[data-testid="viewer-dims"]');
    await page.waitForFunction(() => document.querySelector('[data-testid="viewer-dims"]')?.textContent === '400 × 300 px');
    await page.getByRole('button', { name: 'Actual size' }).click();
    await page.locator('.imv-tools__zoom', { hasText: '100%' }).waitFor();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.locator('.imv-tools__zoom', { hasText: '125%' }).waitFor();
    await page.getByRole('button', { name: 'Rotate' }).click();
    assert(/rotate\(90deg\)/.test(await page.locator('.imv-stage img').getAttribute('style')), 'rotated a quarter turn');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-testid="viewer-dims"]')?.textContent === '200 × 100 px');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-testid="viewer-dims"]')?.textContent === '320 × 240 px', null, { timeout: 15000 });
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('[data-testid="viewer-dims"]')?.textContent === '480 × 640 px'); // shown upright: the photo's orientation tag turns it
    await page.getByText('Locraft Camera Co LC-1').waitFor();
    await page.getByText('4 / 4').waitFor();
    assert(await page.locator('.imv-thumb').count() === 4, 'four thumbnails');
    await page.keyboard.press('ArrowRight');
    await page.getByText('1 / 4').waitFor();
    assert((await dims.textContent()) === '400 × 300 px', 'wraps to the first');
    await page.getByRole('button', { name: 'Close all' }).click();
    await page.getByText('Drop pictures to view').waitFor();
  });

  await test('Webcam Photo takes photos with a countdown, saves PNG and JPG, and stops the camera when hidden', async () => {
    const { chromium } = await import('playwright');
    const cam = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    try {
      const ctx = await cam.newContext({ acceptDownloads: true, permissions: ['camera'] });
      const p = await ctx.newPage();
      const problems = [];
      p.on('pageerror', (e) => problems.push(e.message));
      p.on('console', (m) => { if (m.type() === 'error' && !/Transition was aborted|ViewTransition/.test(m.text())) problems.push(m.text()); });
      await p.goto(`${base}/tools/webcam-photo`);
      await p.getByText('Nothing is uploaded', { exact: true }).waitFor();
      assert(await p.getByRole('button', { name: 'Take photo' }).isDisabled(), 'no photo before the camera starts');
      await p.getByRole('button', { name: 'Start camera' }).click();
      await p.waitForFunction(() => { const v = document.querySelector('video'); return v && v.videoWidth > 0 && !v.hidden; });
      const cam1 = await p.evaluate(() => { const v = document.querySelector('video'); window.__track = v.srcObject.getVideoTracks()[0]; return { w: v.videoWidth, h: v.videoHeight }; });
      await p.getByRole('button', { name: 'Take photo' }).click();
      await p.getByRole('button', { name: 'Photo 1' }).waitFor();
      const png = await download(p, () => p.getByRole('button', { name: 'Download', exact: true }).click());
      const s = pngSize(png.bytes);
      assert(png.bytes.subarray(1, 4).toString() === 'PNG' && s.width === cam1.w && s.height === cam1.h, `photo ${s.width} × ${s.height}, camera ${cam1.w} × ${cam1.h}`);
      assert(/^photo-\d{8}-\d{6}\.png$/.test(png.name), png.name);
      await p.getByRole('radio', { name: '3 seconds' }).click();
      await p.getByRole('button', { name: 'Take photo' }).click();
      await p.locator('.wcp-count', { hasText: '3' }).waitFor();
      await p.getByRole('button', { name: 'Cancel countdown' }).waitFor();
      await p.getByRole('button', { name: 'Photo 2' }).waitFor({ timeout: 6000 });
      await p.getByRole('radio', { name: 'JPG' }).click();
      const jpg = await download(p, () => p.getByRole('button', { name: 'Download', exact: true }).click());
      assert(jpg.bytes[0] === 0xff && jpg.bytes[1] === 0xd8 && /\.jpg$/.test(jpg.name), `JPG ${jpg.name}`);
      await p.getByRole('button', { name: 'Remove' }).click();
      assert(await p.locator('.wcp-photo').count() === 1, 'one photo left');
      // Hiding the page turns the camera off.
      await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      await p.getByText('The camera was turned off while the page was hidden.').waitFor();
      assert(await p.evaluate(() => window.__track.readyState) === 'ended', 'camera track stopped');
      await ctx.close();
      assert(problems.length === 0, problems.join(' | '));
    } finally { await cam.close(); }
  });
}
