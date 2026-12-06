// Milestone 3 PDF tools, checked with real PDFs in a real browser and read back with pdf-lib and pdf.js.
import { PDFDocument, PDFName, StandardFonts, pushGraphicsState, popGraphicsState, setFillingRgbColor, rectangle, fill } from 'pdf-lib';
import { PDFDocument as CantooDoc } from '@cantoo/pdf-lib';

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
async function pdfText(bytes) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join(' '));
  const outline = await doc.getOutline();
  await doc.loadingTask.destroy();
  return { pages, outline };
}

export default async function pdfSuite(t) {
  const { test, assert, page, base, download, makePdf, fixture } = t;
  const pdfFile = async (n = 3, name = 'report.pdf') => ({ name, mimeType: 'application/pdf', buffer: await makePdf(n) });
  const asFile = (bytes, name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  const done = (n = 0, timeout = 30000) => page.locator('[data-status="done"]').nth(n).waitFor({ timeout });
  const fileDownload = () => download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
  async function run(slug, files, button, setup) {
    await page.goto(`${base}/tools/${slug}`);
    await page.locator('[data-testid="file-input"]').setInputFiles(files);
    if (setup) await setup();
    await page.getByRole('button', { name: button }).first().click();
  }

  await test('Page numbers, watermark, header and footer are added as text', async () => {
    await run('pdf-page-number-generator', [await pdfFile(3)], /Number 1 PDF/, () => page.locator('#opt-format').selectOption('Page {n} of {total}'));
    await done();
    let out = await fileDownload();
    let text = await pdfText(out.bytes);
    assert(out.name === 'report-numbered.pdf' && text.pages[2].includes('Page 3 of 3'), `${out.name}: ${text.pages[2]}`);
    await run('pdf-watermark-tool', [await pdfFile(2)], /Watermark 1 PDF/);
    await done();
    text = await pdfText((await fileDownload()).bytes);
    assert(text.pages.every((p) => p.includes('CONFIDENTIAL')), 'watermark on every page');
    await run('pdf-header-and-footer-editor', [await pdfFile(2)], /Add header and footer to 1 PDF/);
    await done();
    text = await pdfText((await fileDownload()).bytes);
    assert(text.pages[1].includes('report') && text.pages[1].includes('Page 2 of 2'), text.pages[1]);
  });

  await test('PDF Page Cropper trims white margins', async () => {
    await run('pdf-page-cropper', [await pdfFile(1)], /Crop 1 PDF/);
    await done();
    const pdf = await PDFDocument.load((await fileDownload()).bytes);
    const box = pdf.getPage(0).getCropBox();
    assert(box.width < 200 && box.height < 80, `crop box ${Math.round(box.width)}×${Math.round(box.height)}`);
  });

  await test('PDF Page Duplicator and Page Size Converter', async () => {
    await run('pdf-page-duplicator', [await pdfFile(3)], /Duplicate pages in 1 PDF/, () => page.locator('#opt-pages').fill('2'));
    await done();
    let pdf = await PDFDocument.load((await fileDownload()).bytes);
    assert(pdf.getPages().map((p) => Math.round(p.getWidth())).join(',') === '300,310,310,320', 'page 2 duplicated in place');
    await run('pdf-page-size-converter', [await pdfFile(2)], /Resize 1 PDF/);
    await done();
    pdf = await PDFDocument.load((await fileDownload()).bytes);
    assert(pdf.getPages().every((p) => Math.round(p.getWidth()) === 595 && Math.round(p.getHeight()) === 842), 'A4 pages');
  });

  await test('PDF Metadata Editor shows and changes the title', async () => {
    const doc = await PDFDocument.create(); doc.addPage(); doc.setTitle('Old title'); doc.setAuthor('Someone');
    await page.goto(`${base}/tools/pdf-metadata-editor`);
    await page.locator('[data-testid="file-input"]').setInputFiles([asFile(await doc.save(), 'meta.pdf')]);
    await page.waitForFunction(() => document.querySelector('#opt-title')?.value === 'Old title');
    await page.locator('#opt-title').fill('New title');
    await page.locator('#opt-author').fill('');
    await page.getByRole('button', { name: /Save 1 PDF/ }).first().click();
    await done();
    const out = await PDFDocument.load((await fileDownload()).bytes, { updateMetadata: false });
    assert(out.getTitle() === 'New title' && !out.getAuthor(), `title ${out.getTitle()} author ${out.getAuthor()}`);
  });

  await test('PDF Bookmark Editor writes nested bookmarks and reads them back', async () => {
    await run('pdf-bookmark-editor', [await pdfFile(3)], /Save bookmarks in 1 PDF/, () => page.locator('#opt-bookmarks').fill('Intro | 1\nChapter | 2\n  Detail | 3'));
    await done();
    const out = await fileDownload();
    const { outline } = await pdfText(out.bytes);
    assert(outline?.length === 2 && outline[1].title === 'Chapter' && outline[1].items[0].title === 'Detail', JSON.stringify(outline?.map((o) => o.title)));
    await page.goto(`${base}/tools/pdf-bookmark-editor`);
    await page.locator('[data-testid="file-input"]').setInputFiles([asFile(out.bytes, 'marked.pdf')]);
    await page.waitForFunction(() => document.querySelector('#opt-bookmarks')?.value.includes('  Detail | 3'));
  });

  await test('PDF Comparison Tool finds changed words', async () => {
    const make = async (word) => { const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); d.addPage([400, 300]).drawText(`The price is ${word} today`, { x: 40, y: 200, size: 18, font: f }); return asFile(await d.save(), `${word}.pdf`); };
    await run('pdf-comparison-tool', [await make('ten'), await make('twelve')], /Compare the PDFs/);
    await page.locator('.inspect__note').waitFor({ timeout: 20000 });
    const text = await page.locator('.inspect').textContent();
    assert(/1 page changed/.test(text), text);
    const report = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
    const r = report.bytes.toString('utf8');
    assert(r.includes('removed: ten') && r.includes('added: twelve'), r);
  });

  await test('PDF Compressor shrinks photos and keeps the text', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedJpg(fixture('photo-large.jpg').buffer);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([600, 500]);
    p.drawImage(img, { x: 0, y: 100, width: 600, height: 400 });
    p.drawText('Keep this text', { x: 20, y: 40, size: 20, font });
    const input = asFile(await doc.save(), 'photos.pdf');
    await run('pdf-compressor', [input], /Compress 1 PDF/);
    await done();
    const out = await fileDownload();
    assert(out.bytes.length < input.buffer.length * 0.7, `${input.buffer.length} → ${out.bytes.length}`);
    assert((await pdfText(out.bytes)).pages[0].includes('Keep this text'), 'text kept');
  });

  await test('PDF Password Protector and Remover round-trip', async () => {
    await run('pdf-password-protector', [await pdfFile(2)], /Lock 1 PDF/, () => page.locator('#opt-password').fill('s3cret!'));
    await done();
    const locked = await fileDownload();
    let threw = false;
    try { await PDFDocument.load(locked.bytes); } catch { threw = true; }
    assert(threw, 'locked file needs a password');
    assert((await CantooDoc.load(locked.bytes, { password: 's3cret!' })).getPageCount() === 2, 'opens with the password');
    await run('pdf-password-remover', [asFile(locked.bytes, 'report-locked.pdf')], /Unlock 1 PDF/, () => page.locator('#opt-password').fill('wrong'));
    await page.locator('[data-status="error"]').waitFor();
    assert(/not right/.test(await page.locator('.lc-file__error').textContent()), 'wrong password explained');
    await page.locator('#opt-password').fill('s3cret!');
    await page.getByRole('button', { name: /Unlock 1 PDF/ }).first().click();
    await done();
    const open = await fileDownload();
    const pdf = await PDFDocument.load(open.bytes);
    assert(pdf.getPageCount() === 2 && (await pdfText(open.bytes)).pages[1].includes('Page 2'), 'unlocked and readable');
  });

  await test('PDF OCR makes a scanned page searchable', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedPng(fixture('ocr.png').buffer);
    doc.addPage([450, 110]).drawImage(img, { x: 0, y: 0, width: 450, height: 110 });
    await run('pdf-ocr', [asFile(await doc.save(), 'scan.pdf')], /Make 1 PDF searchable/);
    await done(0, 120000);
    const text = (await pdfText((await fileDownload()).bytes)).pages[0];
    assert(/Locraft/i.test(text) && /device/i.test(text), `text layer: ${text}`);
  });

  await test('PDF Flattening Tool burns in fields and notes', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 400]);
    doc.getForm().createTextField('name').addToPage(p, { x: 40, y: 300, width: 200, height: 24 });
    doc.getForm().getTextField('name').setText('Ada');
    const ap = doc.context.formXObject([pushGraphicsState(), setFillingRgbColor(1, 0, 0), rectangle(0, 0, 100, 50), fill(), popGraphicsState()], { BBox: [0, 0, 100, 50] });
    const annot = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [100, 100, 200, 150], AP: { N: doc.context.register(ap) } }));
    p.node.Annots().push(annot);
    await run('pdf-flattening-tool', [asFile(await doc.save(), 'form.pdf')], /Flatten 1 PDF/);
    await done();
    const out = await PDFDocument.load((await fileDownload()).bytes);
    assert(!out.getPage(0).node.Annots() && !out.catalog.get(PDFName.of('AcroForm')), 'no fields or notes left');
  });

  await test('PDF Grayscale, Repair and Image Extractor', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedJpg(fixture('photo-large.jpg').buffer);
    doc.addPage([600, 400]).drawImage(img, { x: 0, y: 0, width: 600, height: 400 });
    const withImage = asFile(await doc.save(), 'photo.pdf');
    await run('pdf-grayscale-converter', [withImage], /Convert 1 PDF/);
    await done();
    assert((await PDFDocument.load((await fileDownload()).bytes)).getPageCount() === 1, 'grayscale PDF opens');
    // A PDF with its cross-reference table cut off.
    const broken = Buffer.from(await makePdf(2));
    await run('pdf-repair-tool', [asFile(broken.subarray(0, broken.lastIndexOf(Buffer.from('xref')) + 4), 'broken.pdf')], /Repair 1 PDF/);
    await done();
    assert((await PDFDocument.load((await fileDownload()).bytes)).getPageCount() === 2, 'repaired PDF has both pages');
    await run('pdf-image-extractor', [withImage], /Extract images from 1 PDF/);
    await page.locator('.result-list .lc-file').first().waitFor({ timeout: 20000 });
    const out = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'photo-page-1-image-1.png' && out.bytes.readUInt32BE(16) === 1800, `${out.name} width ${out.bytes.readUInt32BE(16)}`);
  });

  await test('PDF Attachment Extractor saves attached files', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    await doc.attach(Buffer.from('hello attachment'), 'notes.txt', { mimeType: 'text/plain' });
    await run('pdf-attachment-extractor', [asFile(await doc.save(), 'attached.pdf')], /Extract attachments from 1 PDF/);
    await page.locator('.result-list .lc-file').first().waitFor({ timeout: 15000 });
    const out = await download(page, () => page.locator('.result-list .lc-file').first().getByRole('button', { name: 'Download' }).click());
    assert(out.name === 'notes.txt' && out.bytes.toString() === 'hello attachment', out.name);
  });

  await test('HTML to PDF lays out headings, lists and tables', async () => {
    const html = '<html><head><title>Plan</title></head><body><h1>Launch plan</h1><p>Ship <b>every</b> tool.</p><ul><li>Images</li><li>PDFs</li></ul><table><tr><th>Week</th><th>Goal</th></tr><tr><td>1</td><td>Docs</td></tr></table></body></html>';
    await run('html-to-pdf', [{ name: 'plan.html', mimeType: 'text/html', buffer: Buffer.from(html) }], /Convert 1 file/);
    await done();
    const out = await fileDownload();
    const pdf = await PDFDocument.load(out.bytes);
    const text = (await pdfText(out.bytes)).pages.join(' ');
    assert(pdf.getTitle() === 'Plan' && /Launch plan/.test(text) && /Images/.test(text) && /Docs/.test(text), text);
  });

  await test('PDF Editor places text and a whiteout box', async () => {
    await page.goto(`${base}/tools/pdf-editor`);
    await page.locator('[data-testid="file-input"]').setInputFiles([await pdfFile(1)]);
    const overlay = page.locator('.pdfpage__overlay');
    await overlay.waitFor();
    await page.locator('.pdfpage canvas').waitFor();
    const box = await overlay.boundingBox();
    await overlay.click({ position: { x: box.width * 0.2, y: box.height * 0.5 } });
    await page.locator('#obj-text').fill('Signed off');
    await page.getByRole('button', { name: 'Whiteout' }).click();
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.2, { steps: 5 });
    await page.mouse.up();
    assert(await page.locator('.pobj--whiteout').count() === 1, 'whiteout drawn');
    await page.getByRole('button', { name: 'Save PDF' }).first().click();
    const out = await download(page, () => page.getByRole('button', { name: /Download report-edited\.pdf/ }).first().click());
    assert((await pdfText(out.bytes)).pages[0].includes('Signed off'), 'text added');
  });

  await test('PDF Signer places a drawn signature', async () => {
    await page.goto(`${base}/tools/pdf-signer`);
    await page.locator('[data-testid="file-input"]').setInputFiles([await pdfFile(1)]);
    await page.locator('.pdfpage__overlay').waitFor();
    await page.getByRole('button', { name: 'Signature' }).click();
    const pad = page.locator('canvas.sigpad');
    await pad.waitFor();
    const b = await pad.boundingBox();
    await page.mouse.move(b.x + 40, b.y + 120);
    await page.mouse.down();
    for (let i = 0; i < 12; i++) await page.mouse.move(b.x + 40 + i * 25, b.y + 120 - Math.sin(i) * 50);
    await page.mouse.up();
    await page.getByRole('button', { name: 'Use this signature' }).click();
    const overlay = page.locator('.pdfpage__overlay');
    const box = await overlay.boundingBox();
    await overlay.click({ position: { x: box.width * 0.5, y: box.height * 0.7 } });
    await page.locator('.pobj--image').waitFor();
    await page.getByRole('button', { name: 'Save signed PDF' }).first().click();
    const out = await download(page, () => page.getByRole('button', { name: /Download report-signed\.pdf/ }).first().click());
    const pdf = await PDFDocument.load(out.bytes);
    const xobjects = pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
    assert(xobjects && xobjects.keys().length >= 1, 'signature image embedded');
  });

  await test('PDF Redactor removes the matching text for good', async () => {
    const doc = await PDFDocument.create();
    const f = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([400, 300]);
    p.drawText('Contact: jane@example.com', { x: 40, y: 200, size: 16, font: f });
    doc.addPage([400, 300]).drawText('Second page stays text', { x: 40, y: 200, size: 16, font: f });
    await page.goto(`${base}/tools/pdf-redactor`);
    await page.locator('[data-testid="file-input"]').setInputFiles([asFile(await doc.save(), 'contact.pdf')]);
    await page.locator('.pdfpage__overlay').waitFor();
    await page.locator('#find').fill('@emails');
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await page.locator('.pobj--redact').first().waitFor();
    await page.getByRole('button', { name: /Redact 1 area/ }).first().click();
    const out = await download(page, () => page.getByRole('button', { name: /Download contact-redacted\.pdf/ }).first().click());
    const text = await pdfText(out.bytes);
    assert(!text.pages[0].includes('jane') && text.pages[1].includes('Second page stays text'), JSON.stringify(text.pages));
  });

  await test('PDF Form Filler fills and saves fields', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 400]);
    const form = doc.getForm();
    form.createTextField('full_name').addToPage(p, { x: 40, y: 300, width: 200, height: 24 });
    form.createCheckBox('agree').addToPage(p, { x: 40, y: 250, width: 16, height: 16 });
    const dd = form.createDropdown('country'); dd.addOptions(['India', 'Japan']); dd.addToPage(p, { x: 40, y: 200, width: 120, height: 24 });
    await page.goto(`${base}/tools/pdf-form-filler`);
    await page.locator('[data-testid="file-input"]').setInputFiles([asFile(await doc.save(), 'form.pdf')]);
    await page.locator('#ff-full_name').fill('Ada Lovelace');
    await page.locator('#ff-agree').check();
    await page.locator('#ff-country').selectOption('Japan');
    await page.getByRole('button', { name: 'Save filled PDF' }).first().click();
    const out = await download(page, () => page.getByRole('button', { name: /Download form-filled\.pdf/ }).first().click());
    const f2 = (await PDFDocument.load(out.bytes)).getForm();
    assert(f2.getTextField('full_name').getText() === 'Ada Lovelace' && f2.getCheckBox('agree').isChecked() && f2.getDropdown('country').getSelected()[0] === 'Japan', 'values saved');
  });
}
