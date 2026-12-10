// Batch pdf-more: N-up and booklet layouts, Word and Excel to PDF (file tools), the four PDF inspectors, the viewer,
// presentation mode and PDF to HTML (hands-on), and the two folder tools. Test files are made here in code.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';

export default async function pdfMore(t) {
  const { test, assert, page, base, download, makePdf, makePng, ART } = t;
  const stat = (label) => page.locator('.stat', { has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd').first();
  const pdfOf = (name, buffer) => ({ name, mimeType: 'application/pdf', buffer });

  /** A4 portrait, then Letter landscape; Helvetica (not embedded), an RGB picture and a link. */
  async function mixedPdf() {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const img = await doc.embedPng(makePng(64, 48));
    const p1 = doc.addPage([595.28, 841.89]);
    p1.drawText('Annual report', { x: 60, y: 760, size: 28, font: bold });
    p1.drawText('This year the team shipped many tools that run on the device.', { x: 60, y: 720, size: 12, font });
    p1.drawText('Every file stays in the browser tab.', { x: 60, y: 704, size: 12, font });
    p1.drawText('• First item', { x: 60, y: 670, size: 12, font });
    p1.drawText('• Second item', { x: 60, y: 654, size: 12, font });
    p1.drawText('Visit the site', { x: 60, y: 620, size: 12, font });
    p1.drawImage(img, { x: 60, y: 400, width: 128, height: 96 });
    const link = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [58, 616, 150, 634], Border: [0, 0, 0], A: { S: 'URI', URI: PDFString.of('https://example.com/') } });
    p1.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(link)]));
    const p2 = doc.addPage([792, 612]);
    p2.drawText('Second page in landscape', { x: 60, y: 520, size: 12, font });
    return Buffer.from(await doc.save());
  }
  const mixed = await mixedPdf();

  async function openInBench(slug, file) {
    await page.goto(`${base}/tools/${slug}`);
    await page.locator('[data-testid="file-input"]').setInputFiles([file]);
  }

  await test('N-up PDF puts four pages on each A4 sheet', async () => {
    await page.goto(`${base}/tools/n-up-pdf`);
    await page.locator('[data-testid="file-input"]').setInputFiles([pdfOf('slides.pdf', await makePdf(5))]);
    await page.getByRole('button', { name: /Make N-up PDF/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 20000 });
    const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
    assert(out.name === 'slides-4-up.pdf', out.name);
    const pdf = await PDFDocument.load(out.bytes);
    assert(pdf.getPageCount() === 2, `sheets ${pdf.getPageCount()}`);
    const { width, height } = pdf.getPage(0).getSize();
    assert(Math.round(Math.min(width, height)) === 595 && Math.round(Math.max(width, height)) === 842, `A4 ${width}×${height}`);
  });

  await test('PDF Booklet Maker pads to four and shows the print settings', async () => {
    await page.goto(`${base}/tools/pdf-booklet-maker`);
    await page.locator('[data-testid="file-input"]').setInputFiles([pdfOf('zine.pdf', await makePdf(5))]);
    await page.getByRole('button', { name: 'Make booklet' }).first().click();
    await page.getByText('zine-booklet.pdf is ready').waitFor({ timeout: 20000 });
    await page.getByText('Both sides, flip on short edge').waitFor();
    await page.getByText('5 + 3 blank = 8').waitFor();
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
    const pdf = await PDFDocument.load(out.bytes);
    // 8 pages = 2 sheets, front and back.
    assert(pdf.getPageCount() === 4, `sides ${pdf.getPageCount()}`);
    const { width, height } = pdf.getPage(0).getSize();
    assert(width > height, `landscape ${width}×${height}`);
  });

  await test('PDF Page Size Checker names the paper and flags mixed sizes', async () => {
    await openInBench('pdf-page-size-checker', pdfOf('mixed.pdf', mixed));
    await page.getByText('Mixed page sizes: 2 kinds').waitFor({ timeout: 20000 });
    const table = page.locator('.pm-table table');
    const text = await table.innerText();
    assert(/A4/.test(text) && /Letter/.test(text) && /Landscape/.test(text), text.slice(0, 200));
    assert(/210 × 297/.test(text), 'millimetres');
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
    assert(out.name === 'mixed-page-sizes.tsv', out.name);
    const lines = out.bytes.toString().trim().split('\n');
    assert(lines[0].startsWith('Page\tPoints\tMillimetres') && lines.length === 3, lines[0]);
  });

  await test('PDF Font Inspector warns about fonts that are not embedded', async () => {
    await openInBench('pdf-font-inspector', pdfOf('mixed.pdf', mixed));
    await page.getByText('2 fonts are not embedded').waitFor({ timeout: 20000 });
    const text = await page.locator('.pm-table table').innerText();
    assert(/Helvetica-Bold/.test(text) && /Type1/.test(text) && /WinAnsiEncoding/.test(text), text.slice(0, 200));
    assert((await stat('Not embedded').textContent()) === '2', 'count');
  });

  await test('PDF Size Analyzer and Color Space Inspector read the picture', async () => {
    await openInBench('pdf-size-analyzer', pdfOf('mixed.pdf', mixed));
    await page.getByText(/use \d+% of the space/).first().waitFor({ timeout: 20000 });
    await page.getByRole('tab', { name: '20 largest objects' }).click();
    const text = await page.locator('.pm-table table').innerText();
    assert(/64 × 48 px/.test(text), text.slice(0, 300));
    await openInBench('pdf-color-space-inspector', pdfOf('mixed.pdf', mixed));
    await page.getByText('This PDF uses RGB').waitFor({ timeout: 20000 });
    const colours = await page.locator('.pm-table table').innerText();
    assert(/DeviceRGB/.test(colours) && /8-bit/.test(colours) && /64 × 48/.test(colours), colours.slice(0, 300));
    assert((await stat('Colour model').textContent()) === 'RGB', 'model');
  });

  await test('PDF Viewer searches, jumps to a page and has selectable text', async () => {
    await openInBench('pdf-viewer', pdfOf('report.pdf', await makePdf(3)));
    await page.locator('.pv-page[data-page="1"] canvas').waitFor({ timeout: 20000 });
    await page.locator('.pv-page[data-page="1"] .pv-text span', { hasText: 'Page 1' }).first().waitFor({ timeout: 10000 });
    await page.getByLabel('Find in the PDF', { exact: true }).fill('page 2');
    await page.getByText('1 of 1').waitFor({ timeout: 10000 });
    await page.locator('mark.pv-hit--on').waitFor({ timeout: 10000 });
    const goto = page.getByLabel('Page number', { exact: true });
    await goto.fill('3');
    await goto.press('Enter');
    await page.getByText('Page 3 of 3.').waitFor({ timeout: 5000 });
    await page.getByLabel('Zoom', { exact: true }).selectOption('1');
    const w = await page.locator('.pv-page[data-page="1"]').evaluate((el) => el.getBoundingClientRect().width);
    assert(Math.abs(w - 300) < 2, `100% width ${w}`);
  });

  await test('PDF Presentation Mode moves with keys and blacks out the screen', async () => {
    await openInBench('pdf-presentation-mode', pdfOf('deck.pdf', await makePdf(3)));
    await page.locator('[data-testid="ps-stage"] canvas').waitFor({ timeout: 20000 });
    await page.locator('[data-testid="ps-stage"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('ps-count').filter({ hasText: 'Slide 2 of 3' }).waitFor();
    await page.keyboard.press('Space');
    await page.getByTestId('ps-count').filter({ hasText: 'Slide 3 of 3' }).waitFor();
    await page.getByText('This is the last slide.').waitFor();
    await page.keyboard.press('b');
    await page.getByText('Black screen. Press B to show the slide.').waitFor();
    await page.keyboard.press('ArrowLeft');
    await page.getByTestId('ps-count').filter({ hasText: 'Slide 2 of 3' }).waitFor();
    assert(!(await page.getByText('Black screen. Press B').isVisible()), 'a new slide clears the black screen');
    await page.waitForTimeout(1200);
    assert(/^0:0[1-9]$/.test(await page.getByTestId('ps-clock').textContent()), 'the timer runs');
    // Keys on a link elsewhere on the page keep their own meaning: no slide change.
    await page.locator('header a[href]').first().focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(300);
    assert((await page.getByTestId('ps-count').textContent()) === 'Slide 2 of 3', 'a key on a header link does not move the slides');
  });

  await test('PDF to HTML rebuilds headings, lists and links', async () => {
    await openInBench('pdf-to-html', pdfOf('report.pdf', mixed));
    await page.locator('iframe.ph-frame').waitFor({ timeout: 20000 });
    const out = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
    assert(out.name === 'report.html', out.name);
    const html = out.bytes.toString();
    assert(/<h1>Annual report<\/h1>/.test(html), html.slice(0, 600));
    assert(/<ul>\s*<li>First item<\/li>\s*<li>Second item<\/li>\s*<\/ul>/.test(html), 'list');
    assert(/<p>This year the team shipped many tools that run on the device\. Every file stays in the browser tab\.<\/p>/.test(html), 'paragraph joined');
    assert(/<a href="https:\/\/example\.com\/">Visit the site<\/a>/.test(html), 'link');
    assert(!/<img/.test(html), 'no images unless asked');
    await page.getByLabel('Include images').check();
    await page.locator('iframe.ph-frame').waitFor({ timeout: 20000 });
    await page.getByText(/^Images$/).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === 'Images' && s.querySelector('dd')?.textContent === '1'), null, { timeout: 20000 });
    const out2 = await download(page, () => page.getByRole('button', { name: 'Download', exact: true }).first().click());
    assert(/<img src="data:image\/jpeg;base64,/.test(out2.bytes.toString()), 'image as data URI');
  });

  await test('Word to PDF and Excel to PDF write real PDFs', async () => {
    const { Document, Packer, Paragraph, HeadingLevel, TextRun } = await import('docx');
    const docx = new Document({ sections: [{ children: [
      new Paragraph({ text: 'Project plan', heading: HeadingLevel.HEADING_1 }),
      ...Array.from({ length: 80 }, (_, i) => new Paragraph({ children: [new TextRun(`Step ${i + 1}: write the part of the plan that covers this step in plain words.`)] })),
    ] }] });
    await page.goto(`${base}/tools/word-to-pdf`);
    await page.locator('[data-testid="file-input"]').setInputFiles([{ name: 'plan.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await Packer.toBuffer(docx) }]);
    await page.getByRole('button', { name: /Convert to PDF/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
    const out = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
    assert(out.name === 'plan.pdf', out.name);
    const pdf = await PDFDocument.load(out.bytes);
    assert(pdf.getPageCount() >= 2, `pages ${pdf.getPageCount()}`);

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Costs');
    ws.addRow(['Item', 'Amount', 'Note']);
    for (let i = 1; i <= 150; i++) ws.addRow([`Item ${i}`, i * 1.5, i % 10 === 0 ? 'Checked' : '']);
    wb.addWorksheet('Other').addRow(['Only', 'one row']);
    await page.goto(`${base}/tools/excel-to-pdf`);
    await page.locator('[data-testid="file-input"]').setInputFiles([{ name: 'costs.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) }]);
    await page.getByLabel('Sheets', { exact: true }).fill('Costs');
    await page.getByRole('button', { name: /Convert to PDF/ }).first().click();
    await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
    const xl = await download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
    assert(xl.name === 'costs.pdf', xl.name);
    const xpdf = await PDFDocument.load(xl.bytes);
    // 151 rows in landscape at 9 pt need more than one page; only the chosen sheet is printed.
    assert(xpdf.getPageCount() >= 2 && xpdf.getPageCount() <= 6, `pages ${xpdf.getPageCount()}`);
    const { width, height } = xpdf.getPage(0).getSize();
    assert(width > height, 'landscape');
  });

  await test('Duplicate File Finder groups identical files and exports CSV', async () => {
    await page.goto(`${base}/tools/duplicate-file-finder`);
    const f = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    const files = [f('a.txt', 'hello world'), f('copy-of-a.txt', 'hello world'), f('b.txt', 'hello there'), f('c.txt', 'unique text here')];
    const grouped = (ms) => page.waitForFunction(() => [...document.querySelectorAll('.stat')].some((s) => s.querySelector('dt')?.textContent === 'Duplicate groups'), null, { timeout: ms }).then(() => true, () => false);
    // Files chosen before the tool has loaded are not seen, so choose them again if nothing shows.
    for (let k = 0; k < 4 && !(await page.getByTestId('files-input').setInputFiles(files).then(() => grouped(5000))); k++);
    assert(await grouped(15000), 'the duplicate groups show');
    assert((await stat('Duplicate groups').textContent()) === '1', 'one group');
    assert((await stat('Space to free').textContent()) === '11 B', await stat('Space to free').textContent());
    const group = await page.locator('.pf-group').first().innerText();
    assert(/a\.txt/.test(group) && /copy-of-a\.txt/.test(group) && !/b\.txt/.test(group), group);
    const out = await download(page, () => page.getByRole('button', { name: 'Download CSV' }).click());
    const lines = out.bytes.toString().trim().split(/\r\n/);
    assert(lines.length === 3 && lines[0].startsWith('Group,Copies'), lines.join(' | '));
  });

  await test('Folder Overview reads a folder: types, largest files and a tree', async () => {
    const dir = `${ART}pm-folder/`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(`${dir}project/docs/old`, { recursive: true });
    writeFileSync(`${dir}project/readme.md`, '# Hello\n');
    writeFileSync(`${dir}project/docs/guide.md`, 'x'.repeat(2000));
    writeFileSync(`${dir}project/docs/old/photo.png`, makePng(32, 32));
    await page.goto(`${base}/tools/folder-overview`);
    await page.locator('[data-testid="folder-input"][webkitdirectory]').waitFor({ state: 'attached' });
    await page.getByTestId('folder-input').setInputFiles(`${dir}project`);
    await page.getByTestId('fo-tree').waitFor({ timeout: 20000 });
    assert((await stat('Files').textContent()) === '3', 'three files');
    assert((await stat('Folders').textContent()) === '3', await stat('Folders').textContent());
    const tree = await page.getByTestId('fo-tree').textContent();
    assert(/docs\/\s+\(2 files/.test(tree) && /old\//.test(tree) && /photo\.png/.test(tree), tree);
    const types = await page.locator('.pm-table table').first().innerText();
    assert(/\.md\t2/.test(types.replace(/ +/g, '\t')) || /\.md\s+2/.test(types), types);
    const out = await download(page, () => page.getByRole('button', { name: 'Download CSV' }).click());
    const csv = out.bytes.toString();
    assert(/project\/docs\/guide\.md,md,2000,/.test(csv), csv);
    rmSync(dir, { recursive: true, force: true });
  });
}
