// Milestone 3 image tools, checked with real files in a real browser.
import QRCode from 'qrcode';

export default async function imageSuite(t) {
  const { test, assert, page, base, uploadAndRun, download, png, png2, fixture, pngSize } = t;
  const done = (n = 0, timeout = 20000) => page.locator('[data-status="done"]').nth(n).waitFor({ timeout });
  const fileDownload = () => download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
  /** Reads pixels of the first preview image on the page: [r, g, b, a] at fractional x, y. */
  const previewPixel = (fx, fy) => page.evaluate(async ([x, y]) => {
    const img = document.querySelector('.preview--image img');
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return Array.from(ctx.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data);
  }, [fx, fy]);

  await test('pixel editors keep the size and format', async () => {
    for (const [slug, verb] of [['image-sharpener', 'Sharpen'], ['image-blur-tool', 'Blur'], ['image-brightness-adjuster', 'Adjust'], ['image-contrast-adjuster', 'Adjust'], ['image-color-adjuster', 'Adjust'], ['image-enhancer', 'Enhance'], ['image-watermark-tool', 'Watermark']]) {
      await uploadAndRun(page, slug, [png], new RegExp(`${verb} 1 image`));
      await done();
      const out = await fileDownload();
      const { width, height } = pngSize(out.bytes);
      assert(out.name === 'photo.png' && width === 400 && height === 300, `${slug}: ${out.name} ${width}×${height}`);
    }
  });

  await test('Image Border Tool adds the border on every side', async () => {
    await uploadAndRun(page, 'image-border-tool', [png], /Add border to 1 image/);
    await done();
    const { width, height } = pngSize((await fileDownload()).bytes);
    assert(width === 424 && height === 324, `size ${width}×${height}`);
  });

  await test('Image Upscaler doubles the size', async () => {
    await uploadAndRun(page, 'image-upscaler', [png], /Upscale 1 image/);
    await done();
    const out = await fileDownload();
    const { width, height } = pngSize(out.bytes);
    assert(out.name === 'photo-2x.png' && width === 800 && height === 600, `${out.name} ${width}×${height}`);
  });

  await test('Background Remover makes the plain background transparent', async () => {
    await uploadAndRun(page, 'image-background-remover', [fixture('subject.png', 'image/png')], /Remove background from 1 image/);
    await done();
    const corner = await previewPixel(0.02, 0.02);
    const centre = await previewPixel(0.5, 0.5);
    assert(corner[3] === 0, `corner alpha ${corner[3]}`);
    assert(centre[3] === 255 && centre[0] > 150 && centre[1] < 80, `centre ${centre}`);
    const out = await fileDownload();
    assert(out.name === 'subject-no-background.png', out.name);
  });

  await test('Background Changer puts the subject on a new colour', async () => {
    await page.goto(`${base}/tools/image-background-changer`);
    await page.locator('[data-testid="file-input"]').setInputFiles([fixture('subject.png', 'image/png')]);
    await page.locator('.colorfield input[type="text"]').fill('#00ff00');
    await page.locator('.colorfield input[type="text"]').blur();
    await page.getByRole('button', { name: /Change background of 1 image/ }).first().click();
    await done();
    const corner = await previewPixel(0.02, 0.02);
    const centre = await previewPixel(0.5, 0.5);
    assert(corner[1] > 240 && corner[0] < 20, `corner ${corner}`);
    assert(centre[0] > 150 && centre[1] < 80, `centre ${centre}`);
  });

  await test('Image to Base64 gives a data URL to copy', async () => {
    await uploadAndRun(page, 'image-to-base64', [png], /Encode 1 image/);
    await page.locator('.kv__value').first().waitFor();
    const v = await page.locator('.kv__value').first().textContent();
    assert(v.startsWith('data:image/png;base64,iVBOR'), v.slice(0, 40));
  });

  await test('Base64 to Image decodes a data URL', async () => {
    await page.goto(`${base}/tools/base64-to-image`);
    await page.getByRole('button', { name: 'Try an example' }).click();
    const out = await download(page, () => page.getByRole('button', { name: /Download image\.png/ }).click());
    assert(out.bytes[0] === 0x89 && out.bytes[1] === 0x50, 'PNG signature');
  });

  await test('Image Metadata Viewer shows camera and location', async () => {
    await uploadAndRun(page, 'image-metadata-viewer', [fixture('photo-gps.jpg', 'image/jpeg')], /Read 1 image/);
    await page.locator('.inspect__note').waitFor({ timeout: 15000 });
    const text = await page.locator('.inspect').textContent();
    assert(text.includes('Locraft Camera Co LC-1'), 'camera');
    assert(text.includes('12.966667, 77.583333'), 'GPS');
    assert(/exact place/.test(text), 'location warning');
  });

  await test('Image Metadata Remover strips details but keeps the photo upright', async () => {
    await uploadAndRun(page, 'image-metadata-remover', [fixture('photo-gps.jpg', 'image/jpeg')], /Clean 1 image/);
    await done();
    const out = await fileDownload();
    const s = out.bytes.toString('latin1');
    assert(out.name === 'photo-gps.jpg', out.name);
    assert(!s.includes('Locraft Camera') && !s.includes('Locraft tests'), 'camera details removed');
    assert(s.includes('Exif\0\0MM\0*') && out.bytes.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])), 'orientation kept');
    const original = fixture('photo-gps.jpg').buffer;
    const sos = (b) => b.subarray(b.indexOf(Buffer.from([0xff, 0xda])));
    assert(sos(out.bytes).equals(sos(original)), 'image data copied byte for byte');
  });

  await test('Image Dimensions Viewer reports size and ratio', async () => {
    await uploadAndRun(page, 'image-dimensions-viewer', [png], /Measure 1 image/);
    await page.locator('.kv__value').first().waitFor();
    const text = await page.locator('.kv').textContent();
    assert(text.includes('400 × 300 px') && text.includes('4:3'), text.slice(0, 120));
  });

  await test('Image to Text (OCR) reads printed words', async () => {
    await uploadAndRun(page, 'image-to-text-ocr', [fixture('ocr.png', 'image/png')], /Read text in 1 image/);
    await done(0, 120000);
    const out = await fileDownload();
    const text = out.bytes.toString('utf8');
    assert(/Locraft/i.test(text) && /device/i.test(text), `read: ${text}`);
  });

  await test('Image Comparison maps the differences', async () => {
    await uploadAndRun(page, 'image-comparison', [png, png2], /Compare the images/);
    await page.locator('.inspect__note').waitFor({ timeout: 15000 });
    const text = await page.locator('.inspect').textContent();
    assert(text.includes('Pixels that differ') && text.includes('scaled to match'), text);
    const out = await download(page, () => page.getByRole('button', { name: /Download difference-/ }).first().click());
    assert(out.bytes[0] === 0x89, 'PNG');
  });

  await test('Image Collage Maker and Image Joiner lay out images', async () => {
    await uploadAndRun(page, 'image-collage-maker', [png, png2, png], /Make a collage from 3 images/);
    let out = await download(page, () => page.getByRole('button', { name: 'Download collage.png' }).first().click());
    assert(pngSize(out.bytes).width === 2400, `collage width ${pngSize(out.bytes).width}`);
    await uploadAndRun(page, 'image-joiner', [png, png2], /Join 2 images/);
    out = await download(page, () => page.getByRole('button', { name: 'Download joined.png' }).first().click());
    const s = pngSize(out.bytes);
    assert(s.width === 333 && s.height === 100, `joined ${s.width}×${s.height}`);
  });

  await test('Image Splitter cuts a grid of tiles', async () => {
    await page.goto(`${base}/tools/image-splitter`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    await page.locator('#opt-rows').fill('2');
    await page.locator('#opt-cols').fill('2');
    await page.getByRole('button', { name: /Split 1 image/ }).first().click();
    await page.locator('.result-list .lc-file').nth(3).waitFor({ timeout: 15000 });
    const names = await page.locator('.result-list .lc-file__name').allTextContents();
    assert(names.length === 4 && names[3] === 'photo-r2-c2.png', names.join(', '));
  });

  await test('Favicon Generator makes an .ico and every PNG size', async () => {
    await uploadAndRun(page, 'favicon-generator', [png], /Make favicons from 1 image/);
    await page.locator('.result-list .lc-file').nth(7).waitFor({ timeout: 15000 });
    const out = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'favicon.ico' && out.bytes.subarray(0, 6).equals(Buffer.from([0, 0, 1, 0, 3, 0])), `${out.name} header`);
  });

  await test('QR Code Generator and Reader round-trip a link', async () => {
    const qr = await QRCode.toBuffer('https://locraft.sanjeevnode.in/tools', { width: 300 });
    await uploadAndRun(page, 'qr-code-reader', [{ name: 'qr.png', mimeType: 'image/png', buffer: qr }], /Scan 1 image/);
    await page.locator('.inspect__note').waitFor({ timeout: 15000 });
    assert((await page.locator('.kv').textContent()).includes('https://locraft.sanjeevnode.in/tools'), 'decoded content');
    await page.goto(`${base}/tools/qr-code-generator`);
    await page.locator('.text-panels textarea').first().fill('hello locraft');
    const out = await download(page, () => page.getByRole('button', { name: /Download qr-code\.png/ }).click());
    assert(out.bytes[0] === 0x89 && pngSize(out.bytes).width === 512, 'PNG 512');
  });

  await test('Image Cropper crops to the box', async () => {
    await page.goto(`${base}/tools/image-cropper`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    await page.locator('.crop__box').waitFor();
    await page.locator('.crop__box').focus();
    await page.keyboard.press('ArrowLeft');
    await page.getByRole('button', { name: 'Crop image' }).first().click();
    const out = await download(page, () => page.getByRole('button', { name: /Download photo-cropped\.png/ }).first().click());
    const s = pngSize(out.bytes);
    assert(s.width === 320 && s.height === 240, `cropped ${s.width}×${s.height}`);
  });

  await test('Profile Picture and Passport Photo makers produce the right sizes', async () => {
    await page.goto(`${base}/tools/profile-picture-maker`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    await page.getByRole('button', { name: 'Make profile picture' }).first().click();
    let out = await download(page, () => page.getByRole('button', { name: /Download photo-profile\.png/ }).first().click());
    assert(pngSize(out.bytes).width === 512 && pngSize(out.bytes).height === 512, 'profile 512');
    await page.goto(`${base}/tools/passport-photo-maker`);
    await page.locator('[data-testid="file-input"]').setInputFiles([png]);
    await page.getByRole('button', { name: 'Make passport photo' }).first().click();
    await page.getByRole('button', { name: 'Download 2 files' }).first().waitFor();
    const names = await page.locator('.result-list .lc-btn').allTextContents();
    assert(names.some((n) => n.includes('passport-photo-51x51mm.jpg')) && names.some((n) => n.includes('passport-sheet-6x4in')), names.join(' | '));
    out = await download(page, () => page.getByRole('button', { name: /passport-photo-51x51mm\.jpg/ }).click());
    const sof = out.bytes.indexOf(Buffer.from([0xff, 0xc0]));
    assert(out.bytes.readUInt16BE(sof + 5) === 602 && out.bytes.readUInt16BE(sof + 7) === 602, 'passport photo is 2 × 2 in at 300 DPI');
  });

  await test('Image Color Picker picks the clicked colour', async () => {
    await page.goto(`${base}/tools/image-color-picker`);
    await page.locator('[data-testid="file-input"]').setInputFiles([fixture('subject.png', 'image/png')]);
    await page.locator('.picker canvas').waitFor();
    await page.locator('.picker canvas').click();
    await page.locator('.pick').first().waitFor();
    const hex = await page.locator('.pick code').first().textContent();
    assert(hex === '#c81e28', `picked ${hex}`);
    assert(await page.locator('.palette__chip').count() >= 2, 'palette');
  });
}
