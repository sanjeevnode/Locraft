// PDF to Word, checked with a PDF made here and read back from the Word file's XML.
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

export default async function pdfwordSuite(t) {
  const { test, assert, page, base, download } = t;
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
