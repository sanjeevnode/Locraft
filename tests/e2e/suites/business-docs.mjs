// Batch business-docs: ten hands-on editors on one shared engine. Each test fills a document in, downloads it and
// reads the PDF back with pdf.js: the page count, the page size and the totals in its text.
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
async function readPdf(bytes) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join(' '));
  const view = (await doc.getPage(1)).view;
  return { pages: doc.numPages, text: pages.join('\n'), width: Math.round(view[2]), height: Math.round(view[3]) };
}

export default async function businessDocs(t) {
  const { test, assert, page, base, browser, download, makePng } = t;
  const lab = (l, p = page) => p.getByLabel(l, { exact: true });
  const open = async (slug, p = page, ready = '.bd-paper') => {
    await p.goto(`${base}/tools/${slug}`);
    await p.locator(ready).first().waitFor();
  };
  const preview = (p = page) => p.locator('.bd-paper').innerText();
  const previewHas = async (text, p = page) => {
    await p.waitForFunction((s) => document.querySelector('.bd-paper')?.textContent?.includes(s), text, { timeout: 5000 })
      .catch(async () => { throw new Error(`preview lacks "${text}": ${(await preview(p)).slice(0, 600)}`); });
  };
  const savePdf = async (p = page, name = /\.pdf$/) => {
    const out = await download(p, () => p.getByRole('button', { name: 'Download PDF' }).click());
    assert(typeof name === 'string' ? out.name === name : name.test(out.name), `saved as ${out.name}`);
    return { ...out, pdf: await readPdf(out.bytes) };
  };
  const expectText = (pdf, list) => { for (const s of list) assert(pdf.text.includes(s), `PDF lacks "${s}": ${pdf.text.slice(0, 900)}`); };
  const line = async (n, desc, qty, rate, tax, p = page) => {
    if (n > 1) await p.getByRole('button', { name: 'Add a line' }).click();
    await lab(`Description, line ${n}`, p).fill(desc);
    await lab(`Quantity, line ${n}`, p).fill(qty);
    if (rate !== undefined) await lab(`Rate, line ${n}`, p).fill(rate);
    if (tax !== undefined) await lab(`Tax rate, line ${n}`, p).fill(tax);
  };
  const sender = async (p = page) => {
    await lab('Your name', p).fill('Asha Design Studio');
    await lab('Your address', p).fill('12 MG Road\nBengaluru 560001');
  };

  await test('Invoice Generator works out GST, lakh grouping and words, and saves a one-page PDF', async () => {
    await open('invoice-generator');
    await sender();
    await lab('Client name').fill('Northwind Traders');
    await lab('Invoice number').fill('INV-2026-014');
    await lab('Currency').selectOption('INR');
    await lab('Tax').selectOption('gst-intra');
    await line(1, 'Brand identity design', '1', '45000', '18');
    await line(2, 'Business cards, printed', '500', '12.5', '12');
    await lab('Shipping').fill('250');
    await previewHas('INR 60,350.00'); // 51,250 + 4,050 × 2 + 375 × 2 + 250 shipping
    const text = await preview();
    for (const s of ['CGST 9%', 'SGST 9%', 'CGST 6%', 'INR 51,250.00', 'Sixty thousand three hundred fifty rupees only']) assert(text.includes(s), `preview lacks ${s}`);
    assert(await page.getByText('The PDF font has no ₹ sign, so the document writes INR instead.').count() === 1, 'says why the code is used');
    const { pdf } = await savePdf(page, 'invoice-INV-2026-014.pdf');
    assert(pdf.pages === 1, `${pdf.pages} pages`);
    expectText(pdf, ['Invoice', 'INV-2026-014', 'Northwind Traders', 'Brand identity design', 'CGST 9%', 'SGST 6%', 'INR 60,350.00', 'Sixty thousand three hundred fifty rupees only', 'Page 1 of 1']);
    await page.getByText(/Saved invoice-INV-2026-014\.pdf, 1 page\./).waitFor();
    // Crore amounts: the number columns grow to fit them, in the preview and in the PDF.
    await lab('Rate, line 1').fill('12345678');
    await previewHas('INR 1,23,45,678.00');
    const cut = await page.evaluate(() => [...document.querySelectorAll('.bd-p-table td.r, .bd-p-table th.r')].filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent));
    assert(!cut.length, `cells too narrow for ${cut.join(', ')}`);
    const big = await savePdf(page, 'invoice-INV-2026-014.pdf');
    expectText(big.pdf, ['INR 1,23,45,678.00', 'INR 1,45,75,150.04']);
  });

  await test('Invoice Generator remembers only the sender, and forgets on request', async () => {
    await open('invoice-generator');
    await sender();
    await lab('Client name').fill('Private Client Ltd');
    await page.getByRole('switch', { name: 'Remember my business details on this device' }).click();
    await page.waitForFunction(() => localStorage.getItem('locraft-business-sender')?.includes('Asha Design Studio'));
    const stored = await page.evaluate(() => localStorage.getItem('locraft-business-sender'));
    assert(!stored.includes('Private Client'), 'the client is not stored');
    assert(Object.keys(JSON.parse(stored)).sort().join() === 'address,email,name,phone,taxId', `stored ${stored}`);
    await open('quote-and-estimate-generator');
    // The saved sender is read after the editor mounts, so wait for it rather than racing it.
    await page.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Asha Design Studio'), null, { timeout: 5000 }).catch(() => {});
    assert(await lab('Your name').inputValue() === 'Asha Design Studio', 'sender restored on another document');
    assert(await lab('Client name').inputValue() === '', 'client not restored');
    await page.getByRole('button', { name: 'Forget my details' }).click();
    assert(await page.evaluate(() => localStorage.getItem('locraft-business-sender')) === null, 'forgotten');
    assert(await page.getByRole('switch', { name: 'Remember my business details on this device' }).getAttribute('aria-checked') === 'false', 'switch off');
  });

  await test('Invoice Generator puts the logo in the PDF, prints the paper alone, and breaks long lists over pages', async () => {
    await open('invoice-generator');
    await sender();
    await page.locator('[data-testid="logo-input"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: makePng(240, 80) });
    await page.locator('.bd-p-logo').waitFor();
    await lab('Tax').selectOption('none');
    await lab('Currency').selectOption('USD');
    for (let n = 1; n <= 32; n++) await line(n, `Consulting session ${n} with notes about the work done`, '2', '75');
    await previewHas('$4,800.00');
    // Print: a hidden frame holds just the paper.
    await page.evaluate(() => {
      window.__printed = [];
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n instanceof HTMLIFrameElement) window.__printed.push(n.srcdoc); }))).observe(document.body, { childList: true });
    });
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await page.waitForFunction(() => window.__printed.length > 0);
    const printed = await page.evaluate(() => window.__printed[0]);
    assert(printed.includes('$4,800.00') && printed.includes('@page{size:612pt 792pt') && !printed.includes('Add a line'), 'print frame holds only the paper');
    const { bytes, pdf } = await savePdf();
    assert(pdf.pages >= 2, `${pdf.pages} pages`);
    assert(pdf.width === 612 && pdf.height === 792, `US Letter, got ${pdf.width}x${pdf.height}`);
    assert((pdf.text.match(/Description/g) ?? []).length >= 2, 'table header repeated');
    expectText(pdf, ['Consulting session 32', '$4,800.00', `Page ${pdf.pages} of ${pdf.pages}`]);
    assert(bytes.includes(Buffer.from('/Subtype /Image')), 'logo embedded');
  });

  await test('Quote and Estimate Generator adds a valid-until date and an acceptance line', async () => {
    await open('quote-and-estimate-generator');
    await page.getByRole('radio', { name: 'Estimate' }).click();
    await lab('Estimate number').fill('EST-7');
    await lab('Valid until').fill('2027-01-31');
    await lab('Date style').selectOption('iso');
    await lab('Currency').selectOption('GBP');
    await lab('Tax').selectOption('single');
    await lab('Tax name').fill('VAT');
    await line(1, 'Kitchen fitting', '1', '3200', '20');
    await previewHas('£3,840.00');
    const { pdf } = await savePdf(page, 'quote-EST-7.pdf');
    assert(pdf.pages === 1, `${pdf.pages} pages`);
    expectText(pdf, ['Estimate', 'EST-7', 'Valid until', '2027-01-31', 'VAT 20%', '£640.00', '£3,840.00', 'Accepted by (name)', 'Signature']);
  });

  await test('Proforma Invoice and Credit Note Generators save their own documents', async () => {
    await open('proforma-invoice-generator');
    await lab('Currency').selectOption('EUR');
    await lab('Tax').selectOption('none');
    await line(1, 'Steel brackets', '40', '2,50');
    await lab('Advance paid').fill('20');
    await previewHas('80,00 €');
    let { pdf } = await savePdf(page, 'proforma-invoice-PI-0001.pdf');
    expectText(pdf, ['Proforma invoice', '100,00 €', 'Advance paid', '-20,00 €', 'Balance due', '80,00 €', 'This is a proforma invoice, not a tax invoice.']);

    await open('credit-note-generator');
    await lab('Credit note number').fill('CN-12');
    await lab('Original invoice number').fill('INV-0042');
    await lab('Reason for the credit').fill('Two chairs returned');
    await lab('Currency').selectOption('USD');
    await lab('Tax').selectOption('none');
    await line(1, 'Chair, returned', '2', '149.99');
    await previewHas('$299.98');
    ({ pdf } = await savePdf(page, 'credit-note-CN-12.pdf'));
    assert(pdf.pages === 1, `${pdf.pages} pages`);
    expectText(pdf, ['Credit note', 'Original invoice', 'INV-0042', 'Two chairs returned', 'Total credit', '$299.98']);
  });

  await test('Receipt Generator makes a small A5 receipt with the method and reference', async () => {
    await open('receipt-generator');
    await lab('Payer name').fill('Jordan Fields');
    await lab('Payment method').fill('UPI');
    await lab('Payment reference').fill('TX-88231');
    await lab('Currency').selectOption('USD');
    await lab('Tax').selectOption('none');
    await line(1, 'Yoga classes, December', '1', '120');
    await previewHas('Reference: TX-88231');
    const { pdf } = await savePdf(page, 'receipt-REC-0001.pdf');
    assert(pdf.pages === 1 && pdf.width === 420 && pdf.height === 595, `A5, got ${pdf.width}x${pdf.height}, ${pdf.pages} pages`);
    expectText(pdf, ['Receipt', 'Amount received', '$120.00', 'Method: UPI', 'Reference: TX-88231', 'Received by', 'One hundred twenty US dollars']);
  });

  await test('Purchase Order and Packing Slip Generators: ship-to, delivery date, and no prices on the slip', async () => {
    await open('purchase-order-generator');
    await sender();
    await lab('Supplier name').fill('Acme Paper Co');
    await lab('Delivery date').fill('2027-02-15');
    await lab('Date style').selectOption('iso');
    await page.getByRole('button', { name: 'Same as my business' }).click();
    await lab('Currency').selectOption('USD');
    await lab('Tax').selectOption('none');
    await line(1, 'A4 paper, 80 gsm', '20', '4.25');
    await page.getByRole('radio', { name: 'A4' }).click();
    let { pdf } = await savePdf(page, 'purchase-order-PO-0001.pdf');
    assert(pdf.width === 595, `A4, got ${pdf.width}`);
    expectText(pdf, ['Purchase order', 'PO number', 'Delivery date', '2027-02-15', 'Supplier', 'Acme Paper Co', 'Ship to', 'Authorised by', '$85.00']);

    await open('packing-slip-generator');
    await lab('Customer name').fill('Northwind Traders');
    await lab('Order number').fill('ORD-551');
    await lab('Ship-to name').fill('Northwind Warehouse');
    await line(1, 'Notebook', '12');
    await lab('Unit, line 1').fill('box');
    await line(2, 'Pen set', '3');
    await previewHas('Total quantity');
    assert(await lab('Rate, line 1').count() === 0, 'no rate on a packing slip');
    ({ pdf } = await savePdf(page, 'packing-slip-PS-0001.pdf'));
    expectText(pdf, ['Packing slip', 'ORD-551', 'Northwind Warehouse', 'Notebook', 'box', 'Total quantity', '15', 'Packed by']);
    assert(!/\$|INR|€|£/.test(pdf.text), 'no money on a packing slip');
  });

  await test('Simple Bill Generator keeps to a few fields and a total', async () => {
    await open('simple-bill-generator');
    assert(await lab('Tax').count() === 0 && await lab('Shipping').count() === 0, 'no tax or shipping fields');
    await lab('Currency').selectOption('INR');
    await line(1, 'Tea', '3', '20');
    await line(2, 'Samosa', '4', '15');
    await previewHas('INR 120.00');
    const { pdf } = await savePdf(page, 'bill-B-0001.pdf');
    expectText(pdf, ['Bill', 'Tea', 'Samosa', 'Total', 'INR 120.00', 'One hundred twenty rupees only']);
    assert(!pdf.text.includes('Subtotal'), 'a short bill has no subtotal');
  });

  await test('Expense Report Generator totals by category and saves PDF, CSV and Excel', async () => {
    await open('expense-report-generator');
    await lab('Employee name').fill('Sam Lee');
    await lab('Report number').fill('EXP-9');
    await lab('Currency').selectOption('USD');
    await lab('Description, expense 1').fill('Flight to Denver');
    await lab('Category, expense 1').fill('Travel');
    await lab('Amount, expense 1').fill('412.80');
    await page.getByRole('button', { name: 'Add an expense' }).click();
    await lab('Category, expense 2').fill('Meals');
    await lab('Description, expense 2').fill('Client dinner, "Blue Door"');
    await lab('Amount, expense 2').fill('86.40');
    await page.getByRole('button', { name: 'Add an expense' }).click();
    await lab('Category, expense 3').fill('Travel');
    await lab('Description, expense 3').fill('Hotel');
    await lab('Amount, expense 3').fill('300');
    await lab('Paid by, expense 3').selectOption('Company card');
    await lab('Advance received').fill('100');
    await previewHas('$399.20');
    const { pdf } = await savePdf(page, 'expense-report-EXP-9.pdf');
    expectText(pdf, ['Expense report', 'Sam Lee', 'Travel', '$712.80', 'Meals', '$86.40', 'Total expenses', '$799.20', 'Paid by the company', '-$300.00', 'To reimburse', '$399.20']);
    const csv = await download(page, () => page.getByRole('button', { name: 'CSV', exact: true }).click());
    assert(csv.name === 'expense-report-EXP-9.csv', csv.name);
    const lines = csv.bytes.toString('utf8').replace(/^﻿/, '').trim().split('\r\n');
    assert(lines[0] === 'Date,Category,Description,Paid by,Amount (USD)' && lines.length === 4, lines.join(' | '));
    assert(lines[2].includes('"Client dinner, ""Blue Door"""') && lines[2].endsWith(',86.4'), lines[2]);
    const xlsx = await download(page, () => page.getByRole('button', { name: 'Excel', exact: true }).click());
    assert(xlsx.name === 'expense-report-EXP-9.xlsx', xlsx.name);
    const m = await import('exceljs');
    const ExcelJS = m.default ?? m;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.bytes);
    const ws = wb.getWorksheet('Expenses');
    assert(ws.getCell('E2').value === 412.8 && ws.getCell('E4').value === 300, `amounts ${ws.getCell('E2').value}`);
    assert(ws.getCell('E5').value?.formula === 'SUM(E2:E4)', 'total formula');
  });

  await test('Timesheet to Invoice groups pasted hours by task or day, then makes the invoice', async () => {
    await open('timesheet-to-invoice', page, '#bd-csv');
    await lab('CSV of time entries').fill('date,task,hours,rate\n2026-12-01,Design,3.5,\n2026-12-02,Design,2,\n2026-12-02,Client call,0:45,120\nnot a date,Oops,1,\n2026-12-03,Development,6,');
    await page.getByRole('button', { name: 'Add these entries' }).click();
    await page.getByText('Added 4 entries').waitFor();
    await page.getByText('1 row was skipped').waitFor();
    await lab('Rate per hour').fill('85');
    await lab('Currency').selectOption('USD');
    const rows = () => page.locator('.bd-table tbody tr').count();
    assert(await rows() === 3, `by task: ${await rows()} lines`);
    await page.locator('.bd-table tfoot').getByText('$1,067.50').waitFor(); // 5.5 × 85 + 0.75 × 120 + 6 × 85
    await page.getByRole('radio', { name: 'By day' }).click();
    assert(await rows() === 4, `by day: ${await rows()} lines`);
    await page.getByRole('radio', { name: 'By task' }).click();
    await page.getByRole('button', { name: 'Make the invoice' }).click();
    await page.locator('.bd-paper').waitFor();
    assert(await lab('Description, line 1').inputValue() === 'Design' && await lab('Quantity, line 1').inputValue() === '5.5', 'lines filled in');
    await lab('Tax').selectOption('none');
    await previewHas('$1,067.50');
    const { pdf } = await savePdf(page, 'invoice-INV-0001.pdf');
    expectText(pdf, ['Invoice', 'Design', '5.5 h', 'Client call', '0.75 h', '$120.00', 'Development', '$1,067.50']);
    await page.getByRole('button', { name: 'Back to time entries' }).click();
    assert(await lab('Task, entry 1').inputValue() === 'Design', 'entries kept');
  });

  await test('Business document editors fit a phone and flag numbers they cannot read', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true });
    const p = await ctx.newPage();
    const problems = [];
    p.on('pageerror', (e) => problems.push(e.message));
    try {
      for (const slug of ['invoice-generator', 'expense-report-generator', 'timesheet-to-invoice']) {
        await p.goto(`${base}/tools/${slug}`);
        await p.locator('.bd').waitFor();
        const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert(wide <= 0, `${slug} scrolls sideways by ${wide}px`);
      }
      await p.goto(`${base}/tools/invoice-generator`);
      await p.locator('.bd-paper').waitFor();
      await lab('Description, line 1', p).fill('Thing');
      await lab('Rate, line 1', p).fill('ten');
      await p.getByText('Some numbers could not be read').waitFor();
      assert(await lab('Rate, line 1', p).getAttribute('aria-invalid') === 'true', 'rate marked');
      await lab('Rate, line 1', p).fill('10');
      const { pdf } = await savePdf(p);
      assert(pdf.pages === 1, 'phone download works');
      assert(!problems.length, problems.join('; '));
    } finally { await ctx.close(); }
  });

}
