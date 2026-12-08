// Image Redactor: areas drawn by mouse and by touch, each effect checked on the saved pixels.
import pngjs from 'pngjs';

const { PNG } = pngjs;
const W = 400, H = 300;
const A = [230, 60, 50], B = [40, 90, 210];
/** The test picture: a 20 px checkerboard of two known colours, so a blur has something to mix. */
const colourAt = (x, y) => ((Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? B : A);
function checks(name = 'checks.png') {
  const img = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, c = colourAt(x, y);
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255;
  }
  return { name, mimeType: 'image/png', buffer: PNG.sync.write(img) };
}

export default async function redactSuite(t) {
  const { test, assert, page, browser, base, download, downloadNamed, fixture } = t;
  const areas = (p = page) => p.locator('.redact__area:not(.redact__area--draft)');
  const downloadButton = (p = page) => p.getByRole('button', { name: 'Download', exact: true }).first();

  async function open(p = page, file = checks()) {
    await p.goto(`${base}/tools/image-redactor`);
    await p.locator('[data-testid="file-input"]').setInputFiles([file]);
    await p.locator('.redact canvas').waitFor();
    // Keep the picture clear of the sticky bars.
    await p.evaluate(() => { const r = document.querySelector('.redact').getBoundingClientRect(); scrollBy(0, r.top - 220); });
  }
  /** Screen position of a point given in the picture's pixels. */
  async function at(p, x, y) {
    const b = await p.locator('.redact').boundingBox();
    return { x: b.x + (x / W) * b.width, y: b.y + (y / H) * b.height };
  }
  async function drag(p, from, to) {
    const a = await at(p, ...from), b = await at(p, ...to);
    await p.mouse.move(a.x, a.y);
    await p.mouse.down();
    await p.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await p.mouse.move(b.x, b.y, { steps: 4 });
    await p.mouse.up();
  }
  async function draw(tool, x0, y0, x1, y1) {
    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: tool, exact: true }).click();
    await drag(page, [x0, y0], [x1, y1]);
  }
  const decode = (bytes) => PNG.sync.read(bytes);
  /** Checks every pixel: inside the box (less a 3 px margin) with `inside`, outside it (plus 3 px) unchanged. */
  function scan(img, [x0, y0, x1, y1], inside) {
    let changedOutside = 0, inCount = 0, inOk = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, px = [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]], c = colourAt(x, y);
      if (x >= x0 + 3 && x <= x1 - 3 && y >= y0 + 3 && y <= y1 - 3) { inCount++; if (inside(px, c)) inOk++; }
      else if (x < x0 - 3 || x > x1 + 3 || y < y0 - 3 || y > y1 + 3) {
        if (Math.abs(px[0] - c[0]) > 1 || Math.abs(px[1] - c[1]) > 1 || Math.abs(px[2] - c[2]) > 1 || px[3] !== 255) changedOutside++;
      }
    }
    return { changedOutside, share: inOk / inCount };
  }

  await test('Image Redactor covers a drawn area with a solid box and keeps the rest', async () => {
    await open();
    assert(await downloadButton().isDisabled(), 'Download waits for an area');
    await draw('Box', 100, 80, 220, 170);
    assert(await areas().count() === 1, 'one area');
    // Drawing hands back to Select with the new area selected and its settings showing.
    assert(await page.getByRole('button', { name: 'Select', exact: true }).getAttribute('aria-pressed') === 'true', 'back to Select');
    await page.locator('.bench__props').getByRole('radio', { name: 'Box' }).waitFor();
    const out = await downloadNamed(page, 'checks-redacted.png');
    const img = decode(out.bytes);
    assert(img.width === W && img.height === H, `size ${img.width}×${img.height}`);
    const s = scan(img, [100, 80, 220, 170], (px) => px[0] === 0 && px[1] === 0 && px[2] === 0 && px[3] === 255);
    assert(s.share === 1, `${Math.round(s.share * 100)}% of the box is black`);
    assert(s.changedOutside === 0, `${s.changedOutside} pixels changed outside the box`);
    await page.getByText('Redacted image downloaded').waitFor();
  });

  await test('Image Redactor box takes the chosen colour', async () => {
    await open();
    await draw('Box', 40, 40, 140, 120);
    await page.locator('.bench__props input[type="color"]').fill('#00ff00');
    const img = decode((await downloadNamed(page, 'checks-redacted.png')).bytes);
    const s = scan(img, [40, 40, 140, 120], (px) => px[0] === 0 && px[1] === 255 && px[2] === 0);
    assert(s.share === 1 && s.changedOutside === 0, `green ${s.share}, outside ${s.changedOutside}`);
  });

  await test('Image Redactor blur changes the pixels inside the area only', async () => {
    await open();
    await draw('Blur', 160, 60, 320, 220);
    await page.locator('#redact-strength').waitFor();
    const img = decode((await downloadNamed(page, 'checks-redacted.png')).bytes);
    const s = scan(img, [160, 60, 320, 220], (px, c) => Math.max(Math.abs(px[0] - c[0]), Math.abs(px[1] - c[1]), Math.abs(px[2] - c[2])) > 30);
    assert(s.share > 0.8, `only ${Math.round(s.share * 100)}% of the blurred area changed`);
    assert(s.changedOutside === 0, `${s.changedOutside} pixels changed outside the blur`);
  });

  await test('Image Redactor pixelate fills blocks with one colour', async () => {
    await open();
    await draw('Pixelate', 50, 50, 250, 250);
    const img = decode((await downloadNamed(page, 'checks-redacted.png')).bytes);
    // Blocks are about 14 px at this size: most neighbours inside share a colour, and colours are mixed.
    let same = 0, mixed = 0, n = 0;
    for (let y = 60; y < 240; y++) for (let x = 60; x < 240; x++) {
      const i = (y * W + x) * 4, j = i + 4, c = colourAt(x, y);
      n++;
      if (img.data[i] === img.data[j] && img.data[i + 1] === img.data[j + 1] && img.data[i + 2] === img.data[j + 2]) same++;
      if (Math.abs(img.data[i] - c[0]) > 30 || Math.abs(img.data[i + 2] - c[2]) > 30) mixed++;
    }
    assert(same / n > 0.85, `neighbours alike ${Math.round((same / n) * 100)}%`);
    assert(mixed / n > 0.3, `mixed ${Math.round((mixed / n) * 100)}%`);
    assert(scan(img, [50, 50, 250, 250], () => true).changedOutside === 0, 'outside unchanged');
  });

  await test('Image Redactor undo removes the last area, redo brings it back', async () => {
    await open();
    await draw('Box', 20, 20, 100, 100);
    await draw('Box', 260, 160, 360, 260);
    assert(await areas().count() === 2, 'two areas');
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
    assert(await areas().count() === 1, `after undo: ${await areas().count()} areas`);
    let img = decode((await downloadNamed(page, /-redacted\.png$/)).bytes);
    const second = scan(img, [260, 160, 360, 260], (px, c) => px[0] === c[0] && px[1] === c[1] && px[2] === c[2]);
    assert(second.share === 1, 'the undone area is not in the file');
    const first = scan(img, [20, 20, 100, 100], (px) => px[0] === 0 && px[1] === 0 && px[2] === 0);
    assert(first.share === 1, 'the first area is still there');
    // Keyboard: Ctrl+Z empties the picture and turns Download off, Ctrl+Shift+Z puts the area back.
    await page.keyboard.press('Control+z');
    assert(await areas().count() === 0 && await downloadButton().isDisabled(), 'all undone');
    await page.keyboard.press('Control+Shift+z');
    assert(await areas().count() === 1, 'redo');
  });

  await test('Image Redactor moves, nudges and deletes areas, and switches effects', async () => {
    await open();
    await draw('Box', 100, 100, 200, 200);
    const area = areas().first();
    const left = async () => parseFloat(await area.evaluate((el) => el.style.left));
    const before = await left();
    // Drag the middle of the area to move it.
    await drag(page, [150, 150], [190, 150]);
    const moved = await left();
    assert(moved > before + 5, `moved from ${before}% to ${moved}%`);
    // Resize from the bottom-right corner.
    const width = async () => parseFloat(await area.evaluate((el) => el.style.width));
    const w0 = await width();
    const handle = await page.locator('.redact__handle--se').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 30, handle.y + 8, { steps: 4 });
    await page.mouse.up();
    assert(await width() > w0 + 3, `resized from ${w0}% to ${await width()}%`);
    // Arrow keys nudge it (Shift for bigger steps).
    await area.focus();
    const l0 = await left();
    await page.keyboard.press('ArrowLeft');
    const l1 = await left();
    await page.keyboard.press('Shift+ArrowLeft');
    const l2 = await left();
    assert(l1 < l0 && l0 - l1 < l1 - l2, `nudge ${l0} → ${l1} → ${l2}`);
    // Each area keeps its own effect.
    await page.locator('.bench__props').getByRole('radio', { name: 'Pixelate' }).click();
    assert(await page.locator('#redact-strength').isVisible(), 'strength shows for pixelate');
    assert(await page.locator('.bench__props input[type="color"]').count() === 0, 'no colour for pixelate');
    await draw('Blur', 10, 10, 60, 60);
    await page.locator('.bench__props').getByRole('radio', { name: 'Blur', checked: true }).waitFor();
    await areas().first().click();
    await page.locator('.bench__props').getByRole('radio', { name: 'Pixelate', checked: true }).waitFor();
    // Delete removes the selected area.
    await page.keyboard.press('Delete');
    assert(await areas().count() === 1, `after Delete: ${await areas().count()}`);
    assert(await page.locator('.bench__props').count() === 0, 'nothing selected');
  });

  await test('Image Redactor keeps JPG as JPG and leaves out the camera and location details', async () => {
    await open(page, fixture('photo-gps.jpg', 'image/jpeg'));
    await draw('Blur', 40, 40, 200, 160);
    const out = await downloadNamed(page, 'photo-gps-redacted.jpg');
    assert(out.bytes[0] === 0xff && out.bytes[1] === 0xd8, 'JPEG signature');
    const s = out.bytes.toString('latin1');
    assert(!s.includes('Locraft Camera') && !s.includes('Exif\0\0'), 'details removed');
    await page.locator('.continue').waitFor();
  });

  await test('Image Redactor draws with touch on a phone and never scrolls sideways', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true });
    const phone = await ctx.newPage();
    const problems = [];
    phone.on('pageerror', (e) => problems.push(e.message));
    phone.on('console', (m) => { if (m.type() === 'error' && !/Transition was aborted|ViewTransition/.test(m.text())) problems.push(m.text()); });
    try {
      await open(phone);
      const cdp = await ctx.newCDPSession(phone);
      const touchDrag = async (from, to) => {
        const a = await at(phone, ...from), b = await at(phone, ...to);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
        for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await phone.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Pixelate', exact: true }).click();
      await touchDrag([80, 60], [240, 200]);
      assert(await areas(phone).count() === 1, `touch drew ${await areas(phone).count()} areas`);
      await phone.locator('.bench__props #redact-strength').waitFor();
      const left = async () => parseFloat(await areas(phone).first().evaluate((el) => el.style.left));
      const before = await left();
      await touchDrag([160, 130], [220, 130]);
      assert(await left() > before + 5, 'touch moves the area');
      const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(overflow <= 0, `page overflows sideways by ${overflow}px`);
      const out = await download(phone, () => downloadButton(phone).click());
      assert(out.name === 'checks-redacted.png', out.name);
      assert(!problems.length, problems.join(' | '));
    } finally { await ctx.close(); }
  });
}
