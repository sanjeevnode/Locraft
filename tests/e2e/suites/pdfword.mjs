// PDF to Word, checked with PDFs made here and read back from the Word file's XML.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { PDFDocument as CantooDoc } from '@cantoo/pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';

/** The paragraphs of a .docx: style, text (tabs as \t), list numbering, page breaks and bold text. */
function paragraphs(bytes) {
  const xml = strFromU8(unzipSync(new Uint8Array(bytes))['word/document.xml']);
  const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map(([p]) => {
    const runs = [...p.matchAll(/<w:r>([\s\S]*?)<\/w:r>/g)].map(([, r]) => ({
      text: [...r.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)].map((m) => (m[0] === '<w:tab/>' ? '\t' : decode(m[1]))).join(''),
      bold: /<w:b\/>|<w:b w:val="(?:true|1)"\/>/.test(r),
      pageBreak: /<w:br w:type="page"\/>/.test(r),
    }));
    return {
      style: /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1] ?? 'Normal',
      text: runs.map((r) => r.text).join(''),
      list: p.includes('<w:numPr>'),
      breakBefore: p.includes('<w:pageBreakBefore/>') || runs.findIndex((r) => r.pageBreak) === 0,
      breakInside: runs.some((r) => r.pageBreak),
      bold: runs.filter((r) => r.bold).map((r) => r.text).join(' '),
    };
  });
}

const P1 = ['The garden finished its fifth season with more members, more beds and a larger', 'harvest than any year before. Volunteers gave over 3,200 hours, and the new rain-', 'water tanks cut our water bill by almost half.'];
const P2 = [['Membership grew from 84 to 112 households. Most new members heard about us'], ['from neighbours, and a third of them had never grown vegetables before. We ran'], ['twelve', true], [' workshops on soil, compost and seeds, and all of them were full.']];
const BULLETS = ['Twelve workshops with nineteen people on average', 'Two new rainwater tanks holding 4,000 litres', 'A weekly delivery to the Eastside food bank'];
const P3 = ['Next year we want to open the garden to the primary school on Mill Lane and add', 'two accessible raised beds near the gate. None of this is possible without our', 'volunteers, and we thank everyone who gave their time.'];
const joined = (lines) => lines.join(' ').replace('rain- water', 'rainwater');

/** Two A4 pages: title, subheading, two wrapped paragraphs and a bullet list, then one paragraph. */
async function gardenPdf() {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = [doc.addPage([595, 842]), doc.addPage([595, 842])];
  pages.forEach((p, i) => {
    p.drawText('Riverside Community Garden', { x: 72, y: 800, size: 9, font: regular, color: rgb(0.4, 0.4, 0.4) });
    p.drawText(String(i + 1), { x: 294, y: 40, size: 9, font: regular });
  });
  const [one, two] = pages;
  one.drawText('Annual garden report', { x: 72, y: 760, size: 24, font: bold });
  one.drawText('Members and volunteers', { x: 72, y: 722, size: 16, font: regular });
  let y = 690;
  for (const line of P1) { one.drawText(line, { x: 72, y, size: 11, font: regular }); y -= 14; }
  y -= 10;
  P2.forEach(([text, isBold], i) => {
    // The last line is drawn in pieces, with one word in bold.
    const x = i < 3 ? 72 : 72 + bold.widthOfTextAtSize(P2[2][0], 11);
    one.drawText(text, { x, y, size: 11, font: isBold ? bold : regular });
    if (i < 2) y -= 14;
  });
  y -= 24;
  for (const item of BULLETS) {
    one.drawText('•', { x: 80, y, size: 11, font: regular });
    one.drawText(item, { x: 94, y, size: 11, font: regular });
    y -= 14;
  }
  y = 760;
  for (const line of P3) { two.drawText(line, { x: 72, y, size: 11, font: regular }); y -= 14; }
  return Buffer.from(await doc.save());
}

/** The tables of a .docx: for each row, its cells with their text, the columns they span and whether they are shaded. */
function wordTables(bytes) {
  const xml = strFromU8(unzipSync(new Uint8Array(bytes))['word/document.xml']);
  return [...xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(([tbl]) => [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(([tr]) => [...tr.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(([tc]) => ({
    text: [...tc.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''),
    span: Number(/<w:gridSpan w:val="(\d+)"/.exec(tc)?.[1] ?? 1),
    shaded: /<w:shd [^>]*w:fill="(?!auto|FFFFFF)[0-9A-Fa-f]{6}"/.test(tc),
    right: /<w:jc w:val="(?:right|end)"\/>/.test(tc),
    bordered: /<w:top w:val="single"/.test(tc),
    picture: tc.includes('<w:drawing>'),
  }))));
}

const SALES = [['Region', 'Q1', 'Q2', 'Total'], ['North', '1,200', '1,350', '2,550'], ['South', '900', '1,100', '2,000']];
const PEOPLE = [['Name', 'Role', 'City'], ['Asha Verma', 'Designer', 'Pune'], ['Rahul Nair', 'Engineer', 'Kochi'], ['Meera Shah', 'Manager', 'Surat']];

/**
 * One page: a heading, a table drawn with lines (shaded header, figures set to the right, a last
 * row whose first three cells are one, with a picture in it), a paragraph, a table set in columns
 * with no lines at all, a list, and a picture on its own.
 */
async function tablesPdf(png) {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const picture = await doc.embedPng(png);
  const p = doc.addPage([595, 842]);
  p.drawText('Sales report', { x: 72, y: 770, size: 20, font: bold });
  const xs = [72, 232, 312, 392, 482], top = 740, rowH = 20;
  p.drawRectangle({ x: xs[0], y: top - rowH, width: xs[4] - xs[0], height: rowH, color: rgb(0.85, 0.88, 0.93) });
  const line = (x0, y0, x1, y1) => p.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 0.6, color: rgb(0.2, 0.2, 0.2) });
  for (let r = 0; r <= 4; r++) line(xs[0], top - r * rowH, xs[4], top - r * rowH);
  // The lines between the first three columns stop above the last row.
  xs.forEach((x, i) => line(x, top, x, top - (i === 1 || i === 2 ? 3 : 4) * rowH));
  SALES.forEach((row, r) => row.forEach((text, c) => {
    const font = r === 0 ? bold : regular;
    const x = c === 0 ? xs[c] + 5 : xs[c + 1] - 5 - font.widthOfTextAtSize(text, 10);
    p.drawText(text, { x, y: top - r * rowH - 14, size: 10, font });
  }));
  p.drawImage(picture, { x: xs[0] + 5, y: top - 4 * rowH + 3, width: 21, height: 14 });
  p.drawText('All regions', { x: xs[0] + 32, y: top - 3 * rowH - 14, size: 10, font: regular });
  p.drawText('4,550', { x: xs[4] - 5 - bold.widthOfTextAtSize('4,550', 10), y: top - 3 * rowH - 14, size: 10, font: bold });
  p.drawText('The east office opens next year, so it is not in these figures yet.', { x: 72, y: 630, size: 11, font: regular });
  PEOPLE.forEach((row, r) => row.forEach((text, c) => p.drawText(text, { x: [72, 220, 370][c], y: 595 - r * 15, size: 10, font: r === 0 ? bold : regular })));
  ['Figures are in thousands.', 'Totals are rounded.'].forEach((text, i) => {
    p.drawText(`${i + 1}.`, { x: 72, y: 515 - i * 15, size: 11, font: regular });
    p.drawText(text, { x: 108, y: 515 - i * 15, size: 11, font: regular });
  });
  p.drawImage(picture, { x: 72, y: 360, width: 160, height: 120 });
  return Buffer.from(await doc.save());
}

export default async function pdfwordSuite(t) {
  const { test, assert, page, base, download, makePng } = t;
  const asFile = (buffer, name) => ({ name, mimeType: 'application/pdf', buffer });
  const fileDownload = () => download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
  async function convert(file, setup) {
    await page.goto(`${base}/tools/pdf-to-word`);
    await page.locator('[data-testid="file-input"]').setInputFiles([file]);
    if (setup) await setup();
    await page.getByRole('button', { name: /Convert 1 PDF/ }).first().click();
  }

  await test('PDF to Word rebuilds headings, paragraphs, lists and pages', async () => {
    await convert(asFile(await gardenPdf(), 'garden.pdf'));
    await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
    const out = await fileDownload();
    assert(out.name === 'garden.docx', `saved as ${out.name}`);
    assert(out.bytes[0] === 0x50 && out.bytes[1] === 0x4b, 'a ZIP-based .docx');
    const paras = paragraphs(out.bytes);
    const find = (text) => paras.find((p) => p.text === text);
    const list = paras.map((p) => `${p.style}${p.list ? ' (list)' : ''}${p.breakBefore ? ' (new page)' : ''}: ${p.text}`).join('\n    ');

    assert(find('Annual garden report')?.style === 'Heading1', `title is Heading 1:\n    ${list}`);
    assert(/^Heading[12]$/.test(find('Members and volunteers')?.style ?? ''), `subheading is a heading:\n    ${list}`);
    const first = find(joined(P1));
    assert(first && first.style === 'Normal', `first paragraph in one piece, hyphen mended:\n    ${list}`);
    const second = find(joined(P2.map(([s]) => s)).replace('twelve  workshops', 'twelve workshops'));
    assert(second, `second paragraph in one piece:\n    ${list}`);
    assert(second.bold === 'twelve', `bold word kept: "${second.bold}"`);
    const items = BULLETS.map(find);
    assert(items.every((p) => p?.list), `bullet items are separate list paragraphs:\n    ${list}`);
    const last = find(joined(P3));
    assert(last?.breakBefore, `page 2 starts on a new page:\n    ${list}`);
    assert(paras.indexOf(last) === paras.indexOf(items[2]) + 1, 'page 2 follows the list');
    assert(!paras.some((p) => p.text.includes('Riverside Community Garden') || /^\d$/.test(p.text)), `running header and page numbers dropped:\n    ${list}`);
    assert(paras.filter((p) => p.breakBefore || p.breakInside).length === 1, 'exactly one page break');
  });

  await test('PDF to Word can run the pages on without breaks', async () => {
    await convert(asFile(await gardenPdf(), 'garden.pdf'), () => page.getByRole('switch', { name: 'Start each PDF page on a new page' }).click());
    await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
    const paras = paragraphs((await fileDownload()).bytes);
    assert(!paras.some((p) => p.breakBefore || p.breakInside), 'no page breaks');
    assert(paras.some((p) => p.text === joined(P3)), 'page 2 text still there');
  });

  await test('PDF to Word rebuilds tables, with and without drawn lines, and keeps pictures', async () => {
    await convert(asFile(await tablesPdf(makePng(80, 60)), 'sales.pdf'));
    await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
    const out = await fileDownload();
    const tables = wordTables(out.bytes);
    const show = JSON.stringify(tables.map((rows) => rows.map((r) => r.map((c) => c.text))));
    assert(tables.length === 2, `two tables: ${show}`);
    const [sales, people] = tables;
    assert(JSON.stringify(sales.slice(0, 3).map((r) => r.map((c) => c.text))) === JSON.stringify(SALES), `the ruled table cell by cell: ${show}`);
    assert(sales[0].every((c) => c.shaded) && !sales[1].some((c) => c.shaded), 'only the header row is shaded');
    assert(sales.flat().every((c) => c.bordered), 'the drawn lines are borders');
    assert(sales[1].slice(1).every((c) => c.right) && !sales[1][0].right, 'figures stay right-aligned, labels left');
    assert(sales[3].length === 2 && sales[3][0].span === 3 && sales[3][0].text === 'All regions' && sales[3][1].text === '4,550', `the last row has a cell across three columns: ${JSON.stringify(sales[3])}`);
    assert(sales[3][0].picture, 'the picture inside the table stays in its cell');
    assert(JSON.stringify(people.map((r) => r.map((c) => c.text))) === JSON.stringify(PEOPLE), `the table without lines: ${show}`);
    assert(!people.flat().some((c) => c.bordered), 'no borders where none are drawn');
    const paras = paragraphs(out.bytes);
    assert(paras.find((p) => p.text === 'Sales report')?.style === 'Heading1', 'the heading stays a heading');
    assert(paras.some((p) => p.text === 'The east office opens next year, so it is not in these figures yet.'), 'the paragraph between the tables');
    assert(paras.filter((p) => /^\d\.\t/.test(p.text)).length === 2, `the numbered list is not a table: ${paras.map((p) => p.text).join(' | ')}`);
    const files = Object.keys(unzipSync(new Uint8Array(out.bytes)));
    assert(files.filter((f) => /^word\/media\//.test(f)).length >= 1, `pictures are stored in the file: ${files.join(', ')}`);
    const xml = strFromU8(unzipSync(new Uint8Array(out.bytes))['word/document.xml']);
    assert((xml.match(/<w:drawing>/g) ?? []).length === 2, 'both pictures are placed');
    assert(/<w:pgSz [^>]*w:w="11900"[^>]*w:h="16840"/.test(xml), 'the page is the size of the PDF page');
  });

  await test('PDF to Word can leave the pictures out', async () => {
    await convert(asFile(await tablesPdf(makePng(80, 60)), 'sales.pdf'), () => page.getByRole('switch', { name: 'Keep pictures' }).click());
    await page.locator('[data-status="done"]').waitFor({ timeout: 30000 });
    const out = await fileDownload();
    const xml = strFromU8(unzipSync(new Uint8Array(out.bytes))['word/document.xml']);
    assert(!xml.includes('<w:drawing>'), 'no pictures');
    assert(wordTables(out.bytes).length === 2, 'the tables are still there');
  });

  await test('PDF to Word explains that a scan has no text', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 300]).drawRectangle({ x: 50, y: 50, width: 300, height: 200, color: rgb(0.2, 0.4, 0.8) });
    await convert(asFile(Buffer.from(await doc.save()), 'scan.pdf'));
    await page.locator('[data-status="error"]').waitFor({ timeout: 30000 });
    const message = await page.locator('.lc-file__error').textContent();
    assert(/no text to copy/.test(message) && /PDF OCR/.test(message), message);
  });

  await test('PDF to Word asks for a password-protected PDF to be unlocked first', async () => {
    const doc = await CantooDoc.create();
    doc.addPage([400, 300]).drawText('Secret', { x: 50, y: 200, size: 20 });
    doc.encrypt({ userPassword: 's3cret!', ownerPassword: 'owner-pass' });
    await convert(asFile(Buffer.from(await doc.save()), 'locked.pdf'));
    await page.locator('[data-status="error"]').waitFor({ timeout: 30000 });
    const message = await page.locator('.lc-file__error').textContent();
    assert(message.includes('“locked.pdf” is password-protected. Remove the password first, then try again.'), message);
  });
}
