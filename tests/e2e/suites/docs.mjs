// Milestone 3 document and spreadsheet tools, with real .docx and .xlsx files made by the same
// libraries people use, and outputs read back to check them.
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell } from 'docx';
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';

export default async function docsSuite(t) {
  const { test, assert, page, base, download } = t;
  const done = (n = 0, timeout = 30000) => page.locator('[data-status="done"]').nth(n).waitFor({ timeout });
  const fileDownload = () => download(page, () => page.locator('.lc-file').getByRole('button', { name: 'Download' }).first().click());
  const resultDownload = (i = 0) => download(page, () => page.locator('.result-list .lc-file').nth(i).getByRole('button', { name: 'Download' }).click());
  async function run(slug, files, button, setup) {
    await page.goto(`${base}/tools/${slug}`);
    await page.locator('[data-testid="file-input"]').setInputFiles(files);
    if (setup) await setup();
    await page.getByRole('button', { name: button }).first().click();
  }
  const f = (name, buffer, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.from(buffer) });

  const word = new Document({
    creator: 'Jane Writer', title: 'Report', lastModifiedBy: 'Jane Writer',
    sections: [{ children: [
      new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Annual report')] }),
      new Paragraph({ children: [new TextRun('Sales grew '), new TextRun({ text: 'strongly', bold: true }), new TextRun(' this year.')] }),
      new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('Region')] }), new TableCell({ children: [new Paragraph('Sales')] })] }), new TableRow({ children: [new TableCell({ children: [new Paragraph('North')] }), new TableCell({ children: [new Paragraph('120')] })] })] }),
    ] }],
  });
  const docx = f('report.docx', await Packer.toBuffer(word), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

  async function workbook(sheets) {
    const wb = new ExcelJS.Workbook();
    for (const [name, rows] of sheets) { const ws = wb.addWorksheet(name); rows.forEach((r) => ws.addRow(r)); }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const xlsx = f('data.xlsx', await workbook([['Sales', [['Region', 'Total'], ['North', 120], ['South', 80]]], ['Costs', [['Item', 'Cost'], ['Rent', 50]]]]));

  await test('DOCX to TXT, HTML and Markdown keep the words and structure', async () => {
    await run('docx-to-txt', [docx], /Convert 1 document/);
    await done();
    const txt = (await fileDownload()).bytes.toString('utf8');
    assert(txt.includes('Annual report') && txt.includes('Sales grew strongly this year.'), txt);
    await run('docx-to-html', [docx], /Convert 1 document/);
    await done();
    const html = (await fileDownload()).bytes.toString('utf8');
    assert(html.includes('<h1>Annual report</h1>') && html.includes('<strong>strongly</strong>') && html.includes('<table>'), html.slice(0, 300));
    await run('docx-to-markdown', [docx], /Convert 1 document/);
    await done();
    const md = (await fileDownload()).bytes.toString('utf8');
    assert(md.includes('# Annual report') && md.includes('**strongly**') && md.includes('| Region | Sales |'), md);
  });

  await test('Markdown, HTML and TXT to DOCX make real Word documents', async () => {
    const markdown = '# Plan\n\nShip **every** tool.\n\n- Images\n- PDFs\n\n| Week | Goal |\n|---|---|\n| 1 | Docs |\n';
    await run('markdown-to-docx', [f('plan.md', markdown, 'text/markdown')], /Convert 1 file/);
    await done();
    let out = await fileDownload();
    let html = (await mammoth.convertToHtml({ buffer: out.bytes })).value;
    assert(out.name === 'plan.docx' && html.includes('<h1>Plan</h1>') && html.includes('<strong>every</strong>') && html.includes('<li>Images</li>') && html.includes('<table>'), html);
    await run('html-to-docx', [f('page.html', '<h2>Hello</h2><p>From <a href="https://example.com">a link</a>.</p>', 'text/html')], /Convert 1 file/);
    await done();
    html = (await mammoth.convertToHtml({ buffer: (await fileDownload()).bytes })).value;
    assert(html.includes('<h2>Hello</h2>') && html.includes('href="https://example.com"'), html);
    await run('txt-to-docx', [f('note.txt', 'Line one\nLine two', 'text/plain')], /Convert 1 file/);
    await done();
    const raw = (await mammoth.extractRawText({ buffer: (await fileDownload()).bytes })).value;
    assert(raw.includes('Line one') && raw.includes('Line two'), raw);
  });

  await test('TXT and Markdown to PDF', async () => {
    await run('txt-to-pdf', [f('note.txt', 'Hello from a text file\n\n    indented line', 'text/plain')], /Convert 1 file/);
    await done();
    let pdf = await PDFDocument.load((await fileDownload()).bytes);
    assert(pdf.getPageCount() === 1, 'one page');
    const long = Array.from({ length: 120 }, (_, i) => `- Item number ${i + 1} with some words`).join('\n');
    await run('markdown-to-pdf', [f('long.md', `# Long list\n\n${long}`, 'text/markdown')], /Convert 1 file/);
    await done();
    pdf = await PDFDocument.load((await fileDownload()).bytes);
    assert(pdf.getPageCount() >= 3 && pdf.getTitle() === 'Long list', `pages ${pdf.getPageCount()} title ${pdf.getTitle()}`);
  });

  await test('Excel to CSV and JSON read every sheet', async () => {
    await run('excel-to-csv', [xlsx], /Convert 1 workbook/);
    await page.locator('.result-list .lc-file').nth(1).waitFor({ timeout: 20000 });
    const csv = (await resultDownload(0)).bytes.toString('utf8').replace(/^﻿/, '');
    assert(csv.replace(/\r/g, '') === 'Region,Total\nNorth,120\nSouth,80', JSON.stringify(csv));
    await run('excel-to-json', [xlsx], /Convert 1 workbook/);
    await done();
    const json = JSON.parse((await fileDownload()).bytes.toString('utf8'));
    assert(json.Sales[1].Region === 'South' && json.Sales[1].Total === 80 && json.Costs[0].Cost === 50, JSON.stringify(json));
  });

  await test('CSV and JSON to Excel make workbooks', async () => {
    await run('csv-to-excel', [f('people.csv', 'name;age\nAda;36\nAlan;41', 'text/csv')], /Convert 1 file/);
    await done();
    let wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await fileDownload()).bytes);
    let ws = wb.worksheets[0];
    assert(ws.getCell('A2').value === 'Ada' && ws.getCell('B3').value === 41 && ws.getRow(1).font?.bold, 'values and bold header');
    await run('json-to-excel', [f('data.json', JSON.stringify({ people: [{ name: 'Ada', address: { city: 'London' } }], pets: [{ kind: 'cat' }] }), 'application/json')], /Convert 1 file/);
    await done();
    wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await fileDownload()).bytes);
    ws = wb.getWorksheet('people');
    assert(wb.worksheets.length === 2 && ws.getCell('B1').value === 'address.city' && ws.getCell('B2').value === 'London', 'two sheets, flattened columns');
  });

  await test('Excel Sheet Merger and Extractor', async () => {
    const other = f('more.xlsx', await workbook([['Sales', [['Region', 'Total'], ['East', 60]]]]));
    await run('excel-sheet-merger', [xlsx, other], /Merge 2 workbooks/);
    let out = await download(page, () => page.getByRole('button', { name: 'Download merged.xlsx' }).first().click());
    let wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.bytes);
    assert(wb.worksheets.map((w) => w.name).join(',') === 'Sales,Costs,more', wb.worksheets.map((w) => w.name).join(','));
    await page.goto(`${base}/tools/excel-sheet-extractor`);
    await page.locator('[data-testid="file-input"]').setInputFiles([xlsx]);
    await page.waitForFunction(() => document.querySelector('#opt-sheets')?.value === 'Sales, Costs');
    await page.locator('#opt-sheets').fill('Costs');
    await page.getByRole('button', { name: /Extract sheets from 1 workbook/ }).first().click();
    await page.locator('.result-list .lc-file').first().waitFor({ timeout: 20000 });
    out = await resultDownload(0);
    wb = new ExcelJS.Workbook();
    await wb.xlsx.load(out.bytes);
    assert(wb.worksheets.length === 1 && wb.worksheets[0].name === 'Costs' && wb.worksheets[0].getCell('A2').value === 'Rent', 'only Costs kept');
  });

  await test('CSV Merger lines up columns and CSV Splitter repeats the header', async () => {
    await run('csv-merger', [f('a.csv', 'name,age\nAda,36', 'text/csv'), f('b.csv', 'age,name\n41,Alan', 'text/csv')], /Merge 2 files/);
    const merged = (await download(page, () => page.getByRole('button', { name: 'Download merged.csv' }).first().click())).bytes.toString('utf8');
    assert(merged.replace(/\r/g, '') === 'name,age\nAda,36\nAlan,41', JSON.stringify(merged));
    const rows = ['id,value', ...Array.from({ length: 25 }, (_, i) => `${i + 1},v${i + 1}`)].join('\n');
    await run('csv-splitter', [f('big.csv', rows, 'text/csv')], /Split 1 file/, () => page.locator('#opt-rows').fill('10'));
    await page.locator('.result-list .lc-file').nth(2).waitFor({ timeout: 20000 });
    const last = (await resultDownload(2)).bytes.toString('utf8').replace(/\r/g, '');
    assert(last === 'id,value\n21,v21\n22,v22\n23,v23\n24,v24\n25,v25', JSON.stringify(last));
  });

  await test('CSV to JSON and JSON to CSV convert live', async () => {
    await page.goto(`${base}/tools/csv-to-json`);
    await page.locator('.text-panels textarea').first().fill('a,b\n1,true\n2,x');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.includes('"b": true'));
    await page.goto(`${base}/tools/json-to-csv`);
    await page.locator('.text-panels textarea').first().fill('[{"a":1,"n":{"x":2}},{"a":3,"n":{"x":4}}]');
    await page.waitForFunction(() => document.querySelector('.text-panels textarea[readonly]')?.value.replace(/\r/g, '') === 'a,n.x\n1,2\n3,4');
  });

  await test('Document Word Counter and Page Counter', async () => {
    await run('document-word-counter', [docx, f('note.txt', 'One two three. Four five!', 'text/plain')], /Count words in 2 documents/);
    await page.locator('.inspect').nth(1).waitFor({ timeout: 20000 });
    const first = await page.locator('.inspect').first().textContent();
    assert(/Words\s*11/.test(first.replace(/ /g, ' ')), first);
    assert((await page.locator('.lc-alert').filter({ hasText: 'words in total' }).textContent()).includes('16 words'), 'total');
    const pdf = await PDFDocument.create(); pdf.addPage(); pdf.addPage();
    await run('document-page-counter', [f('two.pdf', await pdf.save(), 'application/pdf')], /Count pages in 1 document/);
    await page.locator('.kv__value').first().waitFor();
    assert((await page.locator('.kv__value').first().textContent()) === '2', 'two pages');
  });

  await test('Document Metadata Viewer and Remover', async () => {
    await run('document-metadata-viewer', [docx], /Read 1 document/);
    await page.locator('.inspect__note').waitFor({ timeout: 15000 });
    const text = await page.locator('.inspect').textContent();
    assert(text.includes('Jane Writer') && /names people/.test(text), text);
    await run('document-metadata-remover', [docx], /Clean 1 document/);
    await done();
    const out = await fileDownload();
    const zip = unzipSync(new Uint8Array(out.bytes));
    const core = strFromU8(zip['docProps/core.xml']);
    assert(!core.includes('Jane') && out.name === 'report.docx', core);
    const raw = (await mammoth.extractRawText({ buffer: out.bytes })).value;
    assert(raw.includes('Annual report'), 'document still opens with its text');
    void zipSync; void strToU8;
  });
}
