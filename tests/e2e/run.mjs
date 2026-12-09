// End-to-end checks in a real browser: build output served locally, real files in, real files out.
// Run with `npm run build && npm run test:e2e`. First time on a new machine: `npx playwright install chromium`.
import { startServer } from '../../scripts/serve.mjs';
import { startBrevo, startUpstash, useMocks } from '../mocks/services.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { deflateSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';

const PORT = Number(process.env.PORT) || 4329;
let BASE = `http://localhost:${PORT}`;
const ART = new URL('./artifacts/', import.meta.url).pathname;
mkdirSync(ART, { recursive: true });

// ---------- fixtures ----------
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
/** A real RGBA PNG with a gradient, so encoders have something to work on. */
function makePng(w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const i = y * (w * 4 + 1) + 1 + x * 4;
      raw[i] = (x * 255) / w; raw[i + 1] = (y * 255) / h; raw[i + 2] = 160; raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });
/** Each page gets its own width (300, 310, 320…) so page order can be checked. */
async function makePdf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300 + i * 10, 400]).drawText(`Page ${i + 1}`, { x: 40, y: 340, size: 24 });
  return Buffer.from(await doc.save());
}
const widths = (pdf) => pdf.getPages().map((p) => Math.round(p.getWidth()));

// ---------- tiny test runner ----------
const results = [];
// SUITE=image (etc.) runs just that suite, for quick checks while building.
let inSuite = false;
async function test(name, fn) {
  if (process.env.SUITE && !inSuite && !/script errors/.test(name)) return;
  try { await fn(); results.push([true, name]); console.log(`  ✓ ${name}`); }
  catch (e) { results.push([false, name]); console.log(`  ✗ ${name}\n    ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

async function uploadAndRun(page, slug, files, buttonName) {
  await page.goto(`${BASE}/tools/${slug}`);
  await page.locator('[data-testid="file-input"]').setInputFiles(files);
  await page.getByRole('button', { name: buttonName }).first().click();
}
async function download(page, trigger) {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const path = `${ART}${dl.suggestedFilename()}`;
  await dl.saveAs(path);
  return { name: dl.suggestedFilename(), bytes: readFileSync(path) };
}
/** Clicks the main "Download" button (it shows no file name) and checks the name the file is saved with. */
async function downloadNamed(page, expected) {
  const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
  assert(typeof expected === 'string' ? out.name === expected : expected.test(out.name), `saved as ${out.name}`);
  return out;
}

// ---------- run ----------
// The built site, served the way Vercel serves it, with the /api function talking to stand-ins
// for Upstash and Brevo (so stats and admin sign-in run end to end without real accounts).
const upstash = await startUpstash();
const brevo = await startBrevo();
useMocks(upstash, brevo);
const server = await startServer({ port: PORT });
BASE = server.url;

const browser = await chromium.launch();
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => { if (!/Transition was aborted|ViewTransition/.test(e.message)) errors.push(e.message); });
// The 404 page is served with a 404 status on purpose; the browser logs that, and it is not a script error.
// Chrome reports a skipped page cross-fade as a console error when the robot navigates faster than it
// can play ("Transition was aborted…"). It is the browser's notice, not a script error.
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  if (page.url().includes('no-such-tool') && /status of 404/.test(m.text())) return;
  if (/Transition was aborted|ViewTransition/.test(m.text())) return;
  errors.push(m.text());
});
const png = { name: 'photo.png', mimeType: 'image/png', buffer: makePng(400, 300) };
const png2 = { name: 'second.png', mimeType: 'image/png', buffer: makePng(200, 100) };

console.log('Locraft end-to-end checks');

await test('home lists all tools and search finds PDF Merger', async () => {
  await page.goto(BASE);
  assert((await page.title()).includes('Locraft'), 'title');
  await page.locator('#hero-q').fill('merge pdf');
  await page.getByRole('link', { name: 'PDF Merger' }).first().waitFor({ timeout: 5000 });
  // The results replace the popular tools while searching.
  await page.waitForFunction(() => document.body.classList.contains('is-searching'));
  assert(!(await page.locator('section.home-popular').isVisible()), 'popular tools hidden while searching');
});

await test('theme is light by default, with Dark and System in the menu', async () => {
  await page.goto(BASE);
  await page.evaluate(() => localStorage.removeItem('locraft-theme'));
  await page.reload();
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'light', 'light by default');
  await page.locator('.theme-toggle').click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark chosen');
  await page.reload();
  assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark remembered');
  await page.locator('.theme-toggle').click();
  await page.getByRole('menuitemradio', { name: 'System' }).click();
  assert(await page.evaluate(() => document.documentElement.dataset.themePref) === 'system', 'system chosen');
  await page.evaluate(() => localStorage.removeItem('locraft-theme'));
});

await test('PNG to JPG converts a real image', async () => {
  await uploadAndRun(page, 'png-to-jpg', [png], /Convert 1 file/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  assert(out.name === 'photo.jpg', `name ${out.name}`);
  assert(out.bytes[0] === 0xff && out.bytes[1] === 0xd8, 'JPEG signature');
});

await test('batch conversion downloads one ZIP', async () => {
  await uploadAndRun(page, 'png-to-webp', [png, png2], /Convert 2 files/);
  await page.locator('[data-status="done"]').nth(1).waitFor({ timeout: 15000 });
  const out = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).first().click());
  assert(out.bytes[0] === 0x50 && out.bytes[1] === 0x4b, 'ZIP signature');
});

await test('Image Resizer halves the size', async () => {
  await uploadAndRun(page, 'image-resizer', [png], /Resize 1 image/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  const { width, height } = pngSize(out.bytes);
  assert(width === 200 && height === 150, `size ${width}×${height}`);
});

await test('Image Rotator turns the image 90°', async () => {
  await uploadAndRun(page, 'image-rotator', [png], /Rotate 1 image/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  const { width, height } = pngSize(out.bytes);
  assert(width === 300 && height === 400, `size ${width}×${height}`);
});

await test('Image Compressor makes a smaller JPG', async () => {
  await uploadAndRun(page, 'image-compressor', [png], /Compress 1 image/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  assert(out.bytes[0] === 0xff && out.bytes.length < png.buffer.length, `size ${out.bytes.length} vs ${png.buffer.length}`);
});

await test('PDF Merger joins pages in order', async () => {
  const a = { name: 'a.pdf', mimeType: 'application/pdf', buffer: await makePdf(1) };
  const b = { name: 'b.pdf', mimeType: 'application/pdf', buffer: await makePdf(2) };
  await uploadAndRun(page, 'pdf-merger', [a, b], /Merge 2 PDFs/);
  await page.getByText('merged.pdf is ready').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
  const merged = await PDFDocument.load(out.bytes);
  assert(merged.getPageCount() === 3, `pages ${merged.getPageCount()}`);
});

await test('Image to PDF makes one page per image', async () => {
  await uploadAndRun(page, 'image-to-pdf', [png, png2], /Create PDF from 2 images/);
  await page.getByText('images.pdf is ready').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
  const pdf = await PDFDocument.load(out.bytes);
  assert(pdf.getPageCount() === 2, `pages ${pdf.getPageCount()}`);
});

const FIX = new URL('./fixtures/', import.meta.url).pathname;
await test('HEIC to JPG converts an iPhone-style photo', async () => {
  await uploadAndRun(page, 'heic-to-jpg', [`${FIX}sample.heic`], /Convert 1 file/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  assert(out.name === 'sample.jpg' && out.bytes[0] === 0xff && out.bytes[1] === 0xd8, `${out.name}`);
});

await test('TIFF to PNG converts and keeps the size', async () => {
  await uploadAndRun(page, 'tiff-to-png', [`${FIX}sample.tiff`], /Convert 1 file/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  const { width, height } = pngSize(out.bytes);
  assert(width === 320 && height === 240, `size ${width}×${height}`);
});

await test('Hash Generator works with the security policy on', async () => {
  await page.goto(`${BASE}/tools/hash-generator`);
  await page.locator('.text-panels textarea').first().fill('abc');
  await page.getByText('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad').waitFor({ timeout: 10000 });
});

const pdf3 = async () => ({ name: 'report.pdf', mimeType: 'application/pdf', buffer: await makePdf(3) });

await test('PDF Splitter makes one PDF per page', async () => {
  await uploadAndRun(page, 'pdf-splitter', [await pdf3()], /Split 1 PDF/);
  await page.locator('.result-list .lc-file').nth(2).waitFor({ timeout: 15000 });
  const out = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).first().click());
  const { unzipSync } = await import('fflate');
  const names = Object.keys(unzipSync(new Uint8Array(out.bytes))).sort();
  assert(names.join(',') === 'report-page-1.pdf,report-page-2.pdf,report-page-3.pdf', names.join(','));
});

async function pdfTool(slug, button, fill) {
  await page.goto(`${BASE}/tools/${slug}`);
  if (fill) await page.locator('.runner__panel input[type="text"]').fill(fill);
  await page.locator('[data-testid="file-input"]').setInputFiles([await pdf3()]);
  await page.getByRole('button', { name: button }).first().click();
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
  return PDFDocument.load(out.bytes);
}

await test('PDF Page Extractor keeps the chosen pages in order', async () => {
  const pdf = await pdfTool('pdf-page-extractor', /Extract pages from 1 PDF/, '3, 1');
  assert(widths(pdf).join(',') === '320,300', widths(pdf).join(','));
});

await test('PDF Page Remover drops pages', async () => {
  const pdf = await pdfTool('pdf-page-remover', /Remove pages from 1 PDF/, '2');
  assert(widths(pdf).join(',') === '300,320', widths(pdf).join(','));
});

await test('PDF Page Rotator rotates every page', async () => {
  const pdf = await pdfTool('pdf-page-rotator', /Rotate 1 PDF/);
  assert(pdf.getPages().every((p) => p.getRotation().angle === 90), 'rotation');
});

await test('PDF Page Reorderer puts listed pages first', async () => {
  const pdf = await pdfTool('pdf-page-reorderer', /Reorder 1 PDF/, '3');
  assert(widths(pdf).join(',') === '320,300,310', widths(pdf).join(','));
});

await test('PDF Page Remover explains a page that does not exist', async () => {
  await page.goto(`${BASE}/tools/pdf-page-remover`);
  await page.locator('.runner__panel input[type="text"]').fill('9');
  await page.locator('[data-testid="file-input"]').setInputFiles([await pdf3()]);
  await page.getByRole('button', { name: /Remove pages from 1 PDF/ }).first().click();
  await page.getByText('This PDF has 3 pages, so page 9 does not exist.').waitFor({ timeout: 15000 });
});

await test('PDF to PNG renders every page at 144 dpi', async () => {
  await uploadAndRun(page, 'pdf-to-png', [await pdf3()], /Convert 1 PDF/);
  await page.locator('.result-list .lc-file').nth(2).waitFor({ timeout: 30000 });
  const out = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
  const { width, height } = pngSize(out.bytes);
  assert(out.name === 'report-page-1.png' && width === 600 && height === 800, `${out.name} ${width}×${height}`);
});

await test('PDF to Text extracts the words', async () => {
  await uploadAndRun(page, 'pdf-to-text', [await pdf3()], /Extract text from 1 PDF/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  const text = out.bytes.toString();
  assert(text.includes('Page 1') && text.includes('Page 3'), text.slice(0, 80));
});

await test('ZIP Creator and ZIP Extractor round-trip files', async () => {
  await uploadAndRun(page, 'zip-creator', [png, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello zip') }], /Create ZIP from 2 files/);
  await page.getByText('files.zip is ready').waitFor({ timeout: 15000 });
  const zip = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
  await uploadAndRun(page, 'zip-extractor', [{ name: 'files.zip', mimeType: 'application/zip', buffer: zip.bytes }], /Extract 1 archive/);
  await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 15000 });
  const names = await page.locator('.result-list .lc-file__name').allTextContents();
  assert(names.sort().join(',') === 'notes.txt,photo.png', names.join(','));
});

await test('TAR Extractor opens a .tar.gz', async () => {
  await uploadAndRun(page, 'tar-extractor', [`${FIX}sample.tar.gz`], /Extract 1 archive/);
  await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
  assert(out.bytes.toString() === 'Hello from Locraft', out.bytes.toString());
});

await test('GZIP Extractor restores the original file', async () => {
  await uploadAndRun(page, 'gzip-extractor', [{ name: 'note.txt.gz', mimeType: 'application/gzip', buffer: gzipSync(Buffer.from('gzip works')) }], /Unpack 1 file/);
  await page.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).click());
  assert(out.name === 'note.txt' && out.bytes.toString() === 'gzip works', out.name);
});

await test('File Splitter and File Merger rebuild the exact file', async () => {
  const big = Buffer.alloc(2.5 * 1024 * 1024);
  for (let i = 0; i < big.length; i++) big[i] = (i * 31) % 251;
  await page.goto(`${BASE}/tools/file-splitter`);
  await page.getByLabel('Part size').fill('1');
  await page.locator('[data-testid="file-input"]').setInputFiles([{ name: 'data.bin', mimeType: 'application/octet-stream', buffer: big }]);
  await page.getByRole('button', { name: /Split 1 file/ }).first().click();
  await page.locator('.result-list .lc-file').nth(2).waitFor({ timeout: 15000 });
  const zip = await download(page, () => page.getByRole('button', { name: 'Download all (ZIP)' }).first().click());
  const { unzipSync } = await import('fflate');
  const parts = Object.entries(unzipSync(new Uint8Array(zip.bytes))).sort(([a], [b]) => a.localeCompare(b));
  assert(parts.map(([n]) => n).join(',') === 'data.bin.001,data.bin.002,data.bin.003', parts.map(([n]) => n).join(','));
  await uploadAndRun(page, 'file-merger', parts.map(([n, d]) => ({ name: n, mimeType: 'application/octet-stream', buffer: Buffer.from(d) })), /Merge 3 parts/);
  await page.getByText('data.bin is ready').waitFor({ timeout: 15000 });
  const merged = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
  const h = (b) => createHash('sha256').update(b).digest('hex');
  assert(h(merged.bytes) === h(big), 'merged file differs');
});

await test('File Hash Generator and Checksum Verifier agree', async () => {
  const abc = { name: 'abc.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') };
  await uploadAndRun(page, 'file-hash-generator', [abc], /Hash 1 file/);
  await page.getByText('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad').waitFor({ timeout: 15000 });
  await page.goto(`${BASE}/tools/file-checksum-verifier`);
  await page.locator('.runner__panel input[type="text"]').fill('900150983CD24FB0D6963F7D28E17F72');
  await page.locator('[data-testid="file-input"]').setInputFiles([abc]);
  await page.getByRole('button', { name: /Check 1 file/ }).first().click();
  await page.getByText('Match: this file is exactly the one described.').waitFor({ timeout: 15000 });
});

await test('MIME Type Detector spots a misnamed file', async () => {
  await uploadAndRun(page, 'mime-type-detector', [{ ...png, name: 'holiday.jpg', mimeType: 'image/jpeg' }], /Check 1 file/);
  await page.getByText('The name says .jpg, but the content is a PNG image.').waitFor({ timeout: 15000 });
});

await test('a damaged file shows a clear error', async () => {
  const bad = { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') };
  await uploadAndRun(page, 'png-to-jpg', [bad], /Convert 1 file/);
  await page.locator('[data-status="error"]').waitFor({ timeout: 15000 });
  assert(await page.getByText('could not be opened as an image').isVisible(), 'error message');
});

async function textTool(slug, input) {
  await page.goto(`${BASE}/tools/${slug}`);
  if (input !== undefined) await page.locator('.text-panels textarea').first().fill(input);
}
const outputText = () => page.locator('.text-panels textarea[readonly]').inputValue();

await test('JSON Formatter formats live and points at errors', async () => {
  await textTool('json-formatter', '{"b":1,"a":[1,2]}');
  await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('"b": 1'));
  await page.locator('.text-panels textarea').first().fill('{\n  "a": 1,\n  "b": }');
  await page.getByText('Line 3, column 8: A value is missing here').waitFor({ timeout: 5000 });
});

await test('XML to JSON groups repeated elements', async () => {
  await textTool('xml-to-json', '<a x="1"><b>t</b><b>u</b></a>');
  await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('"@x"'));
  const out = JSON.parse(await outputText());
  assert(JSON.stringify(out) === JSON.stringify({ a: { '@x': '1', b: ['t', 'u'] } }), JSON.stringify(out));
});

await test('HTML Entity Decoder decodes safely', async () => {
  await textTool('html-entity-decoder', '&lt;b&gt; &amp; &#8212; &copy;');
  await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value === '<b> & — ©');
});

await test('Color Converter understands colour names', async () => {
  await textTool('color-converter', 'rebeccapurple');
  await page.getByText('#663399').waitFor({ timeout: 5000 });
});

await test('Word Counter shows live counts', async () => {
  await textTool('word-counter', 'One two three. Four!');
  await page.locator('.stat', { hasText: 'Words' }).getByText('4').waitFor({ timeout: 5000 });
});

await test('UUID Generator makes valid UUIDs and downloads them', async () => {
  await textTool('uuid-generator');
  await page.waitForFunction(() => (document.querySelector('.text-panels textarea[readonly]')?.value.split('\n').length || 0) === 5);
  const lines = (await outputText()).split('\n');
  assert(lines.every((l) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(l)), lines.join(','));
  const out = await download(page, () => page.getByRole('button', { name: 'Download' }).click());
  assert(out.name === 'uuids.txt' && out.bytes.toString().split('\n').length === 5, out.name);
});

await test('every tool page has a working tool', async () => {
  const slugs = readdirSync(new URL('../../dist/tools/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
  // The admin catalogue is generated from the registry, so it lists every tool exactly once.
  const { TOOLS: catalog } = await import(new URL('../../api/_lib/catalog.js', import.meta.url).href);
  assert(slugs.length === catalog.size && slugs.length >= 163, `${slugs.length} tool pages, ${catalog.size} in the catalogue`);
  const soon = [];
  for (const slug of slugs) {
    const html = await (await fetch(`${BASE}/tools/${slug}`)).text();
    if (html.includes('soon-panel') || !html.includes('astro-island')) soon.push(slug);
  }
  assert(!soon.length, `not ready: ${soon.join(', ')}`);
});

await test('pages send no requests to other sites', async () => {
  const foreign = [];
  const p2 = await context.newPage();
  p2.on('request', (r) => { if (!r.url().startsWith(BASE) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) foreign.push(r.url()); });
  for (const path of ['/', '/tools/png-to-jpg', '/tools/pdf-merger', '/tools/pdf-to-jpg', '/tools/heic-to-jpg', '/tools/json-formatter', '/tools/markdown-to-html', '/category/image', '/about']) await p2.goto(BASE + path, { waitUntil: 'networkidle' });
  await p2.close();
  assert(foreign.length === 0, `foreign requests: ${foreign.join(', ')}`);
});

await test('long file names shorten in the middle and keep the extension', async () => {
  const phone = await browser.newPage({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 1 });
  await phone.goto(`${BASE}/tools/png-to-jpg`);
  const long = { name: 'family-holiday-photos-from-goa-beach-sunset-2026.png', mimeType: 'image/png', buffer: makePng(40, 30) };
  await phone.locator('[data-testid="file-input"]').setInputFiles([long]);
  const row = phone.locator('.lc-file__name').first();
  await row.waitFor();
  const info = await row.evaluate((el) => {
    const head = el.querySelector('.lc-file__name-head');
    const tail = el.querySelector('.lc-file__name-tail');
    return { tail: tail.textContent, cut: head.scrollWidth > head.clientWidth, lines: Math.round(el.getBoundingClientRect().height / 20), tailVisible: tail.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1 };
  });
  await phone.close();
  assert(info.tail === '2026.png', `tail ${info.tail}`);
  assert(info.cut && info.tailVisible, 'head should be cut, tail visible');
  assert(info.lines === 1, `name wraps onto ${info.lines} lines`);
});

await test('phone file rows stay two lines next to the file picture', async () => {
  const phone = await browser.newPage({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 1 });
  await phone.goto(`${BASE}/tools/png-to-jpg`);
  await phone.locator('[data-testid="file-input"]').setInputFiles([{ ...png, name: 'IMG_20261206_143512_1234.png' }]);
  await phone.getByRole('button', { name: /Convert 1 file/ }).first().click();
  await phone.locator('[data-status="done"]').waitFor({ timeout: 15000 });
  const m = await phone.locator('.lc-file').first().evaluate((row) => {
    const pic = row.querySelector('.lc-file__thumb, .lc-file__fmt').getBoundingClientRect();
    const meta = row.querySelector('.lc-file__meta').getBoundingClientRect();
    const text = row.querySelector('.lc-file__main').getBoundingClientRect();
    return { thumb: Boolean(row.querySelector('.lc-file__thumb')), pw: pic.width, ph: pic.height, meta: meta.height, text: text.height, label: row.querySelector('.lc-file__meta').textContent };
  });
  await phone.close();
  assert(m.thumb, 'a photo shows as a thumbnail');
  assert(m.pw === 48 && m.ph === 38, `picture ${m.pw}×${m.ph}`);
  assert(m.meta <= 22, `details wrap (${m.meta}px tall)`);
  assert(Math.abs(m.text - m.ph) <= 8, `text ${m.text}px vs picture ${m.ph}px`);
  assert(/Done/.test(m.label), 'status word still available to screen readers');
});

await test('phone layout has no sideways scrolling', async () => {
  const phone = await browser.newPage({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 1 });
  for (const path of ['/', '/tools/png-to-jpg', '/tools/json-formatter', '/tools/color-converter', '/category/pdf', '/about', '/tools/pdf-editor', '/tools/image-cropper', '/tools/text-comparison-tool', '/tools/pdf-form-filler', '/no-such-tool']) {
    await phone.goto(BASE + path);
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(overflow <= 0, `${path} overflows by ${overflow}px`);
  }
  await phone.close();
});

// Milestone 3 suites live in their own files.
const fixture = (name, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: readFileSync(`${FIX}${name}`) });
const pdfFile = async () => ({ name: 'report.pdf', mimeType: 'application/pdf', buffer: await makePdf(3) });
const suiteContext = { test, assert, page, browser, base: BASE, upstash, brevo, errors, downloadNamed, uploadAndRun, download, png, png2, fixture, pngSize, makePdf, makePng, widths, ART, pdfFile };
const only = process.env.SUITE;
inSuite = true;
// Every file in suites/ runs: the first ones in this order, then the rest (one per batch of new tools) by name.
const FIRST = ['image', 'pdf', 'docs', 'more', 'flow', 'admin'];
const suiteNames = [...FIRST, ...readdirSync(new URL('./suites/', import.meta.url)).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).filter((n) => !FIRST.includes(n)).sort()];
for (const name of suiteNames) {
  if (only && !only.split(',').includes(name)) continue;
  const path = new URL(`./suites/${name}.mjs`, import.meta.url);
  if (existsSync(path)) await (await import(path.href)).default(suiteContext);
}
inSuite = false;

await test('no script errors on any visited page', async () => {
  assert(errors.length === 0, errors.join(' | '));
});

await browser.close();
await server.close();
await upstash.close();
await brevo.close();
const failed = results.filter(([ok]) => !ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
