// Compress Image to KB: the result is never over the limit, close to it, and already-small files come back untouched.
import { deflateSync, crc32 } from 'node:zlib';

/** A PNG full of random noise: it compresses badly, so the tool has to work for its size. */
function noisyPng(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let seed = 7;
  for (let i = 0; i < raw.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; raw[i] = seed >> 16; }
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Width and height from a JPG's frame header. */
function jpgSize(b) {
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

export default async function kbSuite(t) {
  const { test, assert, page, download } = t;
  const noise = { name: 'scan-of-id-card.png', mimeType: 'image/png', buffer: noisyPng(1200, 900) };
  const run = async (files, choose) => {
    await page.goto(`${t.base}/tools/compress-image-to-kb`);
    await page.locator('[data-testid="file-input"]').setInputFiles(files);
    await choose?.();
    await page.getByRole('button', { name: /Compress \d image/ }).first().click();
    await page.locator('[data-status="done"]').first().waitFor({ timeout: 60000 });
    return download(page, () => page.locator('.lc-file').getByRole('button', { name: /^Download / }).first().click());
  };
  let small;

  await test('Compress Image to KB lands just under 50 KB, making the picture smaller only as needed', async () => {
    const out = await run([noise], () => page.getByRole('radio', { name: '50', exact: true }).click());
    small = out;
    assert(out.name === 'scan-of-id-card-50kb.jpg', `saved as ${out.name}`);
    assert(out.bytes[0] === 0xff && out.bytes[1] === 0xd8, 'a JPG');
    assert(out.bytes.length <= 50_000, `${out.bytes.length} bytes`);
    assert(out.bytes.length > 30_000, `${out.bytes.length} bytes is far under the limit`);
    const size = jpgSize(out.bytes);
    assert(size && size.w < 1200 && size.w / size.h > 1.3 && size.w / size.h < 1.37, `size ${JSON.stringify(size)}`);
  });

  await test('Compress Image to KB takes any limit and saves WebP', async () => {
    const out = await run([noise], async () => {
      await page.getByRole('radio', { name: 'Other' }).click();
      await page.getByLabel('Your limit').fill('30');
      await page.getByRole('radio', { name: 'WebP' }).click();
    });
    assert(out.name === 'scan-of-id-card-30kb.webp', `saved as ${out.name}`);
    assert(out.bytes.subarray(0, 4).toString() === 'RIFF' && out.bytes.subarray(8, 12).toString() === 'WEBP', 'a WebP');
    assert(out.bytes.length <= 30_000, `${out.bytes.length} bytes`);
  });

  await test('Compress Image to KB hands back a file that is already small enough, unchanged', async () => {
    const out = await run([{ name: 'already-small.jpg', mimeType: 'image/jpeg', buffer: small.bytes }]);
    assert(out.name === 'already-small-100kb.jpg', `saved as ${out.name}`);
    assert(Buffer.compare(out.bytes, small.bytes) === 0, 'bytes changed');
  });
}
