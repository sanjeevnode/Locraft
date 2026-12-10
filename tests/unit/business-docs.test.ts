// Business documents batch: money maths, number and date formats, amounts in words, CSV and time entries, the
// sheet every document is drawn from, and the PDF and Excel files themselves.
import { describe, expect, it } from 'vitest';
import {
  MAX_LINE_MINOR, amountInWords, canDraw, computeExpenses, fitColumns, textWidth, computeTotals, currencyByCode, docFileName, docSheet, expenseCsv, expenseSheet, formatDate, formatMinor,
  formatMoney, formatQty, groupTime, newDoc, newExpenseDoc, numberWords, parseAmount, parseCsv, parseHours, pdfSafe, readDate, regionDefaults, roundHalf,
  timeEntriesFromCsv, type BizDoc, type Line, type TotalsInput,
} from '@/engines/more/lib/business-docs';
import { sheetToPdf, wrapText } from '@/engines/more/lib/business-docs-pdf';
import { expenseXlsx } from '@/engines/more/lib/business-docs-xlsx';

const L = (rate: string, qty = '1', tax = '', discount = '', description = 'Item'): Line => ({ id: Math.random().toString(36), description, qty, unit: '', rate, tax, discount });
const T = (lines: Line[], o: Partial<TotalsInput> = {}) => computeTotals({ lines, currency: 'USD', taxMode: 'single', rounding: 'line', discountType: 'percent', ...o });
const INR = currencyByCode('INR'), USD = currencyByCode('USD'), EUR = currencyByCode('EUR'), GBP = currencyByCode('GBP'), JPY = currencyByCode('JPY'), CHF = currencyByCode('CHF');

async function pdfText(bytes: Uint8Array): Promise<{ pages: number; text: string }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const parts: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) parts.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join(' '));
  return { pages: doc.numPages, text: parts.join('\n') };
}

/** Every text item on each page, with its box, to check that nothing is drawn over anything else. */
async function pdfItems(bytes: Uint8Array) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
  const pages: { w: number; items: { s: string; x: number; y: number; w: number }[] }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n);
    const items = (await pg.getTextContent()).items.flatMap((i) => ('str' in i && i.str.trim() ? [{ s: i.str, x: i.transform[4], y: Math.round(i.transform[5]), w: i.width }] : []));
    pages.push({ w: pg.view[2], items });
  }
  return pages;
}
function overlaps(pages: Awaited<ReturnType<typeof pdfItems>>, margin: number): string[] {
  const bad: string[] = [];
  for (const { w, items } of pages) {
    const rows = new Map<number, typeof items>();
    for (const it of items) rows.set(it.y, [...(rows.get(it.y) ?? []), it]);
    for (const row of rows.values()) {
      row.sort((a, b) => a.x - b.x);
      for (let i = 1; i < row.length; i++) if (row[i].x < row[i - 1].x + row[i - 1].w + 1) bad.push(`"${row[i - 1].s}" runs into "${row[i].s}"`);
      for (const it of row) // pdf-lib measures with kerning but draws without it, so right-aligned text can end a point or two past the edge.
      for (const it of row) if (it.x < margin - 1 || it.x + it.w > w - margin + 2.5) bad.push(`"${it.s}" is outside the margins`);
    }
  }
  return bad;
}

describe('numbers and money', () => {
  it('rounds half away from zero without float surprises', () => {
    expect(roundHalf(1.005 * 100)).toBe(101);
    expect(roundHalf(2.5)).toBe(3);
    expect(roundHalf(-2.5)).toBe(-3);
    expect(roundHalf(0.1 * 3 * 100)).toBe(30);
    expect(roundHalf(Number.NaN)).toBe(0);
  });
  it('reads typed amounts', () => {
    expect(parseAmount('1,234.50')).toBe(1234.5);
    expect(parseAmount('1.234,50', true)).toBe(1234.5);
    expect(parseAmount('12,5')).toBe(12.5);
    expect(parseAmount('₹1,000')).toBe(1000);
    expect(parseAmount('$ 99.99')).toBe(99.99);
    expect(parseAmount('18 %')).toBe(18);
    expect(parseAmount('')).toBe(0);
    expect(parseAmount('-5')).toBe(-5);
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('1.2.3')).toBeNull();
  });
  it('groups digits in every style, with lakh grouping for India', () => {
    expect(formatMinor(12345678, 2, 'in')).toBe('1,23,456.78');
    expect(formatMinor(1234567890, 2, 'in')).toBe('1,23,45,678.90');
    expect(formatMinor(99900, 2, 'in')).toBe('999.00');
    expect(formatMinor(100000000, 2, 'in')).toBe('10,00,000.00');
    expect(formatMinor(123456789, 2, 'en')).toBe('1,234,567.89');
    expect(formatMinor(123456789, 2, 'eu')).toBe('1.234.567,89');
    expect(formatMinor(123456789, 2, 'fr')).toBe('1 234 567,89');
    expect(formatMinor(123456789, 2, 'ch')).toBe("1'234'567.89");
    expect(formatMinor(5, 2, 'en')).toBe('0.05');
    expect(formatMinor(-150, 2, 'en')).toBe('-1.50');
    expect(formatMinor(1234567, 0, 'en')).toBe('1,234,567');
  });
  it('writes money with a sign the PDF font can draw, or the code', () => {
    expect(formatMoney(12345678, INR, 'in')).toBe('INR 1,23,456.78');
    expect(formatMoney(123450, USD, 'en')).toBe('$1,234.50');
    expect(formatMoney(-500, USD, 'en')).toBe('-$5.00');
    expect(formatMoney(123450, EUR, 'eu')).toBe('1.234,50 €');
    expect(formatMoney(123450, GBP, 'en')).toBe('£1,234.50');
    expect(formatMoney(123450, CHF, 'ch')).toBe("CHF 1'234.50");
    expect(formatMoney(1234, JPY, 'en')).toBe('¥1,234');
    expect(formatMoney(123450, USD, 'en', true)).toBe('USD 1,234.50');
    expect(formatMoney(100, currencyByCode('NGN'), 'en')).toBe('NGN 1.00');
  });
  it('formats quantities and dates', () => {
    expect(formatQty(1.5, 'en')).toBe('1.5');
    expect(formatQty(2, 'eu')).toBe('2');
    expect(formatQty(1234.25, 'eu')).toBe('1.234,25');
    expect(formatQty(1 / 3, 'en')).toBe('0.3333');
    expect(formatDate('2026-12-10', 'd-mon-y')).toBe('10 Dec 2026');
    expect(formatDate('2026-12-10', 'mon-d-y')).toBe('Dec 10, 2026');
    expect(formatDate('2026-12-10', 'dd/mm/yyyy')).toBe('10/12/2026');
    expect(formatDate('2026-12-10', 'mm/dd/yyyy')).toBe('12/10/2026');
    expect(formatDate('2026-12-10', 'iso')).toBe('2026-12-10');
    expect(formatDate('', 'iso')).toBe('');
  });
  it('knows which characters the PDF font has', () => {
    expect(canDraw('€')).toBe(true);
    expect(canDraw('é')).toBe(true);
    expect(canDraw('₹')).toBe(false);
    const missing = new Set<string>();
    expect(pdfSafe('Café ₹500 Ārya नमस्ते', missing)).toBe('Café INR 500 Arya ??????');
    expect(missing.has('न')).toBe(true);
    expect(missing.has('₹')).toBe(false);
  });
  it('writes the code because none of the site fonts has these currency signs', async () => {
    // Why the PDF writes INR, NGN, PHP and BDT: fontkit reads every font in public/fonts, but none has the sign.
    const { readdirSync, readFileSync } = await import('node:fs');
    const fontkit = ((await import('@pdf-lib/fontkit')) as unknown as { default: { create(b: Uint8Array): { hasGlyphForCodePoint(c: number): boolean } } }).default;
    const files = readdirSync('public/fonts').filter((f) => /\.(woff2?|ttf|otf)$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const font = fontkit.create(readFileSync(`public/fonts/${f}`));
      expect(font.hasGlyphForCodePoint('€'.codePointAt(0)!)).toBe(true);
      for (const sign of ['₹', '₦', '₱', '৳']) expect(font.hasGlyphForCodePoint(sign.codePointAt(0)!), `${f} ${sign}`).toBe(false);
    }
    expect(formatMoney(12345, currencyByCode('NGN'), 'en')).toBe('NGN 123.45');
  });
});

describe('amounts in words', () => {
  it('uses lakh and crore for rupees', () => {
    expect(amountInWords(12345678, INR)).toBe('One lakh twenty-three thousand four hundred fifty-six rupees and seventy-eight paise only');
    expect(amountInWords(100, INR)).toBe('One rupee only');
    expect(amountInWords(0, INR)).toBe('Zero rupees only');
    expect(amountInWords(105000000, INR)).toBe('Ten lakh fifty thousand rupees only');
    expect(amountInWords(1000000000, INR)).toBe('One crore rupees only');
    expect(amountInWords(10000000000, INR)).toBe('Ten crore rupees only');
    expect(amountInWords(1234567890000, INR)).toBe('One thousand two hundred thirty-four crore fifty-six lakh seventy-eight thousand nine hundred rupees only');
    expect(amountInWords(101, INR)).toBe('One rupee and one paisa only');
  });
  it('uses million and billion elsewhere', () => {
    expect(amountInWords(123456789, USD)).toBe('One million two hundred thirty-four thousand five hundred sixty-seven US dollars and eighty-nine cents');
    expect(amountInWords(1, GBP)).toBe('Zero pounds and one penny');
    expect(amountInWords(200000, EUR)).toBe('Two thousand euros');
    expect(amountInWords(1000000, JPY)).toBe('One million yen');
    expect(amountInWords(-1500, USD)).toBe('Minus fifteen US dollars');
    expect(numberWords(1_000_000_000)).toBe('one billion');
    expect(numberWords(115)).toBe('one hundred fifteen');
  });
});

describe('totals', () => {
  it('rounds each line amount to the minor unit and adds tax per rate', () => {
    const t = T([L('10', '2', '10'), L('5.555', '1')]);
    expect(t.lines.map((l) => l.net)).toEqual([2000, 556]);
    expect(t.gross).toBe(2556);
    expect(t.taxes).toEqual([{ label: 'Tax 10%', rate: 10, base: 2000, amount: 200 }]);
    expect(t.total).toBe(2756);
  });
  it('rounds tax on each line or once on the total', () => {
    const lines = [L('1.05', '1', '5'), L('1.05', '1', '5'), L('1.05', '1', '5')];
    expect(T(lines, { rounding: 'line' }).tax).toBe(15); // 5.25c rounds to 5c, three times
    expect(T(lines, { rounding: 'total' }).tax).toBe(16); // 15.75c rounds once
    expect(T(lines, { rounding: 'total' }).total).toBe(331);
  });
  it('takes the discount off before tax', () => {
    const pct = T([L('100', '1', '10', '10')]);
    expect([pct.gross, pct.discount, pct.net, pct.tax, pct.total]).toEqual([10000, 1000, 9000, 900, 9900]);
    const amt = T([L('100', '1', '10', '15')], { discountType: 'amount' });
    expect([amt.net, amt.tax, amt.total]).toEqual([8500, 850, 9350]);
    const over = T([L('10', '1', '', '50')], { discountType: 'amount' });
    expect(over.net).toBe(0);
    expect(over.problems[0]).toMatch(/Line 1: check the discount/);
  });
  it('splits India GST into CGST and SGST, or IGST', () => {
    const intra = T([L('1000', '1', '18')], { taxMode: 'gst-intra', currency: 'INR' });
    expect(intra.taxes.map((x) => [x.label, x.amount])).toEqual([['CGST 9%', 9000], ['SGST 9%', 9000]]);
    expect(intra.total).toBe(118000);
    expect(amountInWords(intra.total, INR)).toBe('One thousand one hundred eighty rupees only');
    // 10.10 at 5%: each half is 25.25 paise, so 25 + 25; IGST is 50.5 paise, so 51.
    expect(T([L('10.10', '1', '5')], { taxMode: 'gst-intra', currency: 'INR' }).tax).toBe(50);
    expect(T([L('10.10', '1', '5')], { taxMode: 'gst-inter', currency: 'INR' }).taxes).toEqual([{ label: 'IGST 5%', rate: 5, base: 1010, amount: 51 }]);
    const mixed = T([L('100', '1', '5'), L('200', '1', '12'), L('50', '1', '5')], { taxMode: 'gst-intra', currency: 'INR', rounding: 'total' });
    expect(mixed.taxes.map((x) => x.label)).toEqual(['CGST 2.5%', 'SGST 2.5%', 'CGST 6%', 'SGST 6%']);
    expect(mixed.tax).toBe(375 * 2 + 1200 * 2);
  });
  it('adds shipping after tax, rounds the total when asked, and takes off what was paid', () => {
    const t = T([L('1000.40', '1', '10')], { shipping: '25', roundTotal: true, paid: '500' });
    expect(t.tax).toBe(10004);
    expect(t.shipping).toBe(2500);
    expect(t.rounding).toBe(-44); // 1125.44 becomes 1125.00
    expect(t.total).toBe(112500);
    expect(t.balance).toBe(62500);
    expect(T([L('0.5')], { roundTotal: true, taxMode: 'none' }).rounding).toBe(50);
  });
  it('ignores tax when there is none, and flags numbers it cannot read', () => {
    const t = T([L('abc', '2', '20'), L('10', 'x')], { taxMode: 'none' });
    expect(t.tax).toBe(0);
    expect(t.problems).toEqual(['Line 1: check the rate.', 'Line 2: check the quantity.']);
    expect(T([L('10', '1', '150')]).problems[0]).toMatch(/tax/);
  });
  it('counts a blank quantity as one when there is a rate, and leaves out empty lines', () => {
    const t = T([L('10', ''), { ...L('', ''), description: '' }]);
    expect(t.total).toBe(1000);
    expect(t.lines[1].empty).toBe(true);
    expect(t.quantity).toBe(1);
  });
  it('uses whole yen and decimal commas', () => {
    expect(T([L('100.4', '3')], { currency: 'JPY', taxMode: 'none' }).total).toBe(301);
    expect(T([L('1.234,50', '2')], { numberStyle: 'eu', taxMode: 'none' }).total).toBe(246900);
  });
  it('handles 500 lines quickly and exactly', () => {
    const lines = Array.from({ length: 500 }, (_, i) => L(`${i + 1}.99`, '3', '7.5'));
    const t0 = performance.now();
    const t = T(lines, { rounding: 'total' });
    expect(performance.now() - t0).toBeLessThan(200);
    const net = lines.reduce((a, _, i) => a + Math.round((i + 1.99) * 300), 0);
    expect(t.net).toBe(net);
    expect(t.tax).toBe(roundHalf((net * 7.5) / 100));
  });
});

describe('time entries', () => {
  it('reads hours in several ways', () => {
    expect(parseHours('1.5')).toBe(1.5);
    expect(parseHours('2,25')).toBe(2.25);
    expect(parseHours('1:30')).toBe(1.5);
    expect(parseHours('0:45')).toBe(0.75);
    expect(parseHours('1h 30m')).toBe(1.5);
    expect(parseHours('90m')).toBe(1.5);
    expect(parseHours('2 hours')).toBe(2);
    expect(parseHours('abc')).toBeNull();
    expect(parseHours('')).toBe(0);
  });
  it('reads CSV with quotes, semicolons and tabs', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\n1,2,3\n')).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']]);
    expect(parseCsv('a;b\r\n1;2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('')).toEqual([]);
  });
  it('reads dates in common forms', () => {
    expect(readDate('2026-12-01')).toBe('2026-12-01');
    expect(readDate('03/04/2026')).toBe('2026-04-03');
    expect(readDate('03/04/2026', true)).toBe('2026-03-04');
    expect(readDate('1 Dec 2026')).toBe('2026-12-01');
    expect(readDate('Dec 1, 2026')).toBe('2026-12-01');
    expect(readDate('31/02/2026')).toBeNull();
  });
  it('turns pasted CSV into entries and skips rows it cannot read', () => {
    const r = timeEntriesFromCsv('Date,Task,Hours,Rate\n2026-12-01,Design,3.5,80\n2026-12-02,"Design",2,\nbad,Call,1,\n2026-12-03,Call,none,');
    expect(r.entries).toEqual([
      { date: '2026-12-01', description: 'Design', hours: '3.5', rate: '80' },
      { date: '2026-12-02', description: 'Design', hours: '2', rate: '' },
    ]);
    expect(r.skipped).toBe(2);
    expect(r.problems).toEqual(['Row 4: the date could not be read.', 'Row 5: the hours could not be read.']);
    const plain = timeEntriesFromCsv('01/12/2026,Build,1:15');
    expect(plain.entries).toEqual([{ date: '2026-12-01', description: 'Build', hours: '1.25', rate: '' }]);
    expect(timeEntriesFromCsv('').entries).toEqual([]);
  });
  it('groups entries by task, by day or one per entry', () => {
    const es = [
      { date: '2026-12-01', description: 'Design', hours: '3.5', rate: '' },
      { date: '2026-12-02', description: 'design', hours: '2', rate: '' },
      { date: '2026-12-02', description: 'Call', hours: '0:45', rate: '120' },
      { date: '2026-12-03', description: 'Broken', hours: 'x', rate: '' },
    ];
    const task = groupTime(es, 'task', 80);
    expect(task.lines).toEqual([{ description: 'Design', qty: 5.5, rate: 80, entries: 2 }, { description: 'Call', qty: 0.75, rate: 120, entries: 1 }]);
    expect(task.hours).toBe(6.25);
    expect(task.bad).toBe(1);
    const day = groupTime(es, 'day', 80);
    expect(day.lines.map((l) => [l.description, l.qty, l.rate])).toEqual([['1 Dec 2026: Design', 3.5, 80], ['2 Dec 2026: Call', 0.75, 120], ['2 Dec 2026: design', 2, 80]]);
    expect(groupTime(es, 'entry', 80).lines).toHaveLength(3);
  });
});

describe('expense reports', () => {
  const doc = () => ({
    ...newExpenseDoc('2026-12-10', regionDefaults('en-US')),
    rows: [
      { id: 'a', date: '2026-12-01', category: 'Travel', description: 'Train', amount: '120.50', paidBy: 'Employee' },
      { id: 'b', date: '2026-12-02', category: 'Meals', description: '=SUM(A1)', amount: '30', paidBy: 'Employee' },
      { id: 'c', date: '2026-12-03', category: 'Travel', description: 'Hotel, 2 nights', amount: '400', paidBy: 'Company card' },
    ],
    advance: '100',
  });
  it('totals by category, and what to reimburse after the advance', () => {
    const t = computeExpenses(doc());
    expect(t.byCategory).toEqual([['Travel', 52050], ['Meals', 3000]]);
    expect([t.total, t.employee, t.company, t.advance, t.reimburse]).toEqual([55050, 15050, 40000, 10000, 5050]);
    const s = expenseSheet(doc());
    expect(s.totals.map((x) => [x.label, x.value])).toEqual([
      ['Travel', '$520.50'], ['Meals', '$30.00'], ['Total expenses', '$550.50'], ['Paid by the company', '-$400.00'], ['Advance received', '-$100.00'], ['To reimburse', '$50.50'],
    ]);
  });
  it('writes CSV that spreadsheets cannot run as a formula', () => {
    const csv = expenseCsv(doc());
    expect(csv.split('\r\n')[0]).toBe('Date,Category,Description,Paid by,Amount (USD)');
    expect(csv).toContain("2026-12-02,Meals,'=SUM(A1),Employee,30");
    expect(csv).toContain('"Hotel, 2 nights"');
  });
  it('writes an Excel workbook with numbers and a total formula', async () => {
    const blob = await expenseXlsx(doc());
    const m = await import('exceljs');
    const ExcelJS = ((m as unknown as { default?: typeof m }).default ?? m) as typeof import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    const ws = wb.getWorksheet('Expenses')!;
    expect(ws.getCell('E2').value).toBe(120.5);
    expect(ws.getCell('C3').value).toBe('=SUM(A1)');
    expect((ws.getCell('E5').value as { formula: string }).formula).toBe('SUM(E2:E4)');
    expect(wb.getWorksheet('Summary')!.getColumn(1).values).toContain('To reimburse');
  });
});

describe('the sheet and the PDF', () => {
  const invoice = (): BizDoc => {
    const d = newDoc('invoice', '2026-12-10', regionDefaults('en-IN'));
    d.from = { name: 'Asha Design Studio', address: '12 MG Road\nBengaluru 560001', email: 'hello@example.com', phone: '', taxId: '29ABCDE1234F1Z5' };
    d.to = { name: 'Northwind Traders', address: 'Pune', email: '', phone: '', taxId: '' };
    d.lines = [L('45000', '1', '18', '', 'Brand identity'), L('1500', '10', '18', '', 'Printed cards')];
    return d;
  };
  it('lists only the columns the items use, and India GST totals', () => {
    const s = docSheet(invoice());
    expect(s.cols.map((c) => c.label)).toEqual(['#', 'Description', 'Qty', 'Rate', 'GST', 'Amount']);
    expect(s.rows[1]).toEqual(['2', 'Printed cards', '10', 'INR 1,500.00', '18%', 'INR 15,000.00']);
    expect(s.totals.map((t) => `${t.label} ${t.value}`)).toEqual(['Subtotal INR 60,000.00', 'CGST 9% INR 5,400.00', 'SGST 9% INR 5,400.00', 'Total INR 70,800.00']);
    expect(s.words).toBe('Seventy thousand eight hundred rupees only');
    expect(s.meta).toEqual([['Invoice no.', 'INV-0001'], ['Date', '10 Dec 2026'], ['Due date', '24 Dec 2026']]);
    expect(s.from.lines).toContain('GSTIN: 29ABCDE1234F1Z5');
  });
  it('shapes each kind of document', () => {
    const d = invoice();
    const packing = docSheet({ ...d, kind: 'packing', taxMode: 'none', lines: [{ ...L('99', '3'), unit: 'box' }, L('5', '2')] });
    expect(packing.cols.map((c) => c.label)).toEqual(['#', 'Item', 'Quantity', 'Unit', 'Packed']);
    expect(packing.totals).toEqual([{ label: 'Total quantity', value: '5', strong: true }]);
    expect(JSON.stringify(packing)).not.toContain('INR');
    const receipt = docSheet({ ...d, kind: 'receipt', title: 'Receipt', method: 'UPI', reference: 'TX-42', taxMode: 'none' });
    expect(receipt.highlight).toEqual(['Amount received', 'INR 60,000.00']);
    expect(receipt.blocks.find((b) => b.label === 'Payment')?.lines).toEqual(['Method: UPI', 'Reference: TX-42']);
    expect(receipt.compact).toBe(true);
    expect(receipt.totals.map((x) => x.label)).toEqual(['Amount received']);
    const credit = docSheet({ ...d, kind: 'credit', title: 'Credit note', ref: 'INV-0042', refDate: '2026-11-30', reason: 'Returned cards' });
    expect(credit.meta).toContainEqual(['Original invoice', 'INV-0042']);
    expect(credit.totals.at(-1)?.label).toBe('Total credit');
    expect(credit.sections[0]).toEqual({ label: 'Reason', text: 'Returned cards' });
    expect(docSheet({ ...d, kind: 'quote', title: 'Estimate' }).signatures).toEqual(['Accepted by (name)', 'Signature', 'Date']);
    const po = docSheet({ ...d, kind: 'po', title: 'Purchase order', shipTo: { ...d.from } });
    expect(po.blocks.map((b) => b.label)).toEqual(['Supplier', 'Ship to']);
    expect(po.meta[0]).toEqual(['PO number', 'INV-0001']);
    const bill = docSheet({ ...d, kind: 'bill', title: 'Bill', taxMode: 'none' });
    expect(bill.cols.map((c) => c.label)).toEqual(['Item', 'Qty', 'Rate', 'Amount']);
    expect(bill.totals).toEqual([{ label: 'Total', value: 'INR 60,000.00', strong: true }]);
  });
  it('shows the amount paid and the balance on an invoice', () => {
    const s = docSheet({ ...invoice(), paid: '20000' });
    expect(s.totals.slice(-2).map((t) => `${t.label} ${t.value}`)).toEqual(['Amount paid -INR 20,000.00', 'Balance due INR 50,800.00']);
  });
  it('makes a one-page PDF with selectable totals', async () => {
    const d = invoice();
    const res = await sheetToPdf(docSheet(d), { title: 'Invoice INV-0001' });
    expect(res.pages).toBe(1);
    expect(res.replaced).toEqual([]);
    const { pages, text } = await pdfText(res.bytes);
    expect(pages).toBe(1);
    for (const s of ['Invoice', 'INV-0001', 'Northwind Traders', 'CGST 9%', 'INR 70,800.00', 'Seventy thousand eight hundred rupees only', 'Page 1 of 1']) expect(text).toContain(s);
  });
  it('breaks long lists over pages and repeats the table header', async () => {
    const d = { ...invoice(), lines: Array.from({ length: 120 }, (_, i) => L('10', '1', '', '', `Item ${i + 1} with a description long enough to wrap onto a second line in the table`)) };
    const res = await sheetToPdf(docSheet(d), { title: 'Invoice' });
    expect(res.pages).toBeGreaterThan(2);
    const { pages, text } = await pdfText(res.bytes);
    expect(pages).toBe(res.pages);
    const heads = text.match(/Description/g)?.length ?? 0;
    expect(heads).toBeGreaterThan(1);
    expect(heads).toBeGreaterThanOrEqual(pages - 1);
    expect(text).toContain('Item 120');
    expect(text).toContain('INR 1,200.00');
    expect(text).toContain(`Page ${pages} of ${pages}`);
  });
  it('replaces characters the font lacks, and makes A5 receipts and letters', async () => {
    const d = { ...invoice(), kind: 'receipt' as const, title: 'Receipt', page: 'a5' as const, to: { ...invoice().to, name: 'राम Traders' } };
    const res = await sheetToPdf(docSheet(d), { title: 'Receipt' });
    expect(res.replaced).toContain('र');
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.load(res.bytes);
    expect(Math.round(pdf.getPage(0).getWidth())).toBe(420);
    const letter = await sheetToPdf(docSheet({ ...invoice(), page: 'letter' }), { title: 'x' });
    expect((await PDFDocument.load(letter.bytes)).getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  });
  it('wraps words, cutting ones longer than the column', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    expect(wrapText('one two three', font, 10, 1000)).toEqual(['one two three']);
    const cut = wrapText('x'.repeat(100), font, 10, 50);
    expect(cut.length).toBeGreaterThan(5);
    expect(cut.every((l) => font.widthOfTextAtSize(l, 10) <= 50)).toBe(true);
    expect(wrapText('a\nb', font, 10, 100)).toEqual(['a', 'b']);
  });
  it('makes an expense report PDF', async () => {
    const e = { ...newExpenseDoc('2026-12-10', regionDefaults('en-GB')), employee: 'Sam Lee', rows: [{ id: 'a', date: '2026-12-01', category: 'Travel', description: 'Train', amount: '42.10', paidBy: 'Employee' }] };
    const { text, pages } = await pdfText((await sheetToPdf(expenseSheet(e), { title: 'Expense report' })).bytes);
    expect(pages).toBe(1);
    expect(text).toContain('£42.10');
    expect(text).toContain('To reimburse');
  });
});

describe('review fixes', () => {
  const crore = (kind: BizDoc['kind'], page: BizDoc['page'] = 'a4'): BizDoc => ({
    ...newDoc(kind, '2026-12-10', regionDefaults('en-IN')), page,
    from: { name: 'Asha Design Studio', address: '12 MG Road', email: '', phone: '', taxId: '' },
    lines: [
      { ...L('4,50,000', '3', '18', '5', 'Steel frames'), unit: 'pcs' },
      { ...L('1,23,45,678', '1', '28', '', 'Turbine'), unit: 'set' },
    ],
  });
  it('measures Helvetica like pdf-lib does', async () => {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    for (const t of ['INR 1,23,45,678.00', '$4,800.00', 'Quantity', '12.5%', '1.234,50 €']) expect(textWidth(t, 9)).toBeCloseTo(font.widthOfTextAtSize(t, 9), 0); // pdf-lib adds kerning; the drawn text has none
  });
  it('widens number columns for long amounts, so no value runs into the next', async () => {
    const d = crore('invoice');
    const s = docSheet(d);
    const amount = s.cols.find((c) => c.label === 'Amount')!;
    expect(amount.width).toBeGreaterThan(84);
    const res = await sheetToPdf(s, { title: 'Invoice' });
    const pages = await pdfItems(res.bytes);
    expect(pages.flatMap((p) => p.items.map((i) => i.s)).join(' ')).toContain('INR 1,23,45,678.00');
    expect(overlaps(pages, 44)).toEqual([]);
  });
  it('keeps every column of an A5 receipt with tax and discount inside the page', async () => {
    const d = crore('receipt', 'a5');
    const s = docSheet(d);
    expect(s.compact).toBe(true);
    const res = await sheetToPdf(s, { title: 'Receipt' });
    expect(overlaps(await pdfItems(res.bytes), 28)).toEqual([]);
    const e = { ...newExpenseDoc('2026-12-10', regionDefaults('en-IN')), page: 'a5' as const, rows: [{ id: 'a', date: '2026-12-01', category: 'Client entertainment', description: 'Dinner', amount: '12345678.90', paidBy: 'Company card' }] };
    const res2 = await sheetToPdf(expenseSheet(e), { title: 'Expense report' });
    expect(overlaps(await pdfItems(res2.bytes), 28)).toEqual([]);
  });
  it('flags line amounts too large to add up exactly, instead of printing wrong words', () => {
    const t = T([L('99999999999999', '1000')]);
    expect(t.total).toBe(0);
    expect(t.problems.join(' ')).toContain('too large');
    const ok = T(Array.from({ length: 500 }, () => L(String(MAX_LINE_MINOR / 100), '1', '100')));
    expect(Number.isSafeInteger(ok.total)).toBe(true);
    expect(ok.total).toBe(500 * MAX_LINE_MINOR * 2);
    expect(computeExpenses({ rows: [{ id: 'a', date: '', category: 'X', description: '', amount: '1e30', paidBy: 'Employee' }, { id: 'b', date: '', category: 'X', description: '', amount: '999999999999999', paidBy: 'Employee' }], currency: 'USD', numberStyle: 'en', advance: '' }).problems).toHaveLength(2);
  });
  it('adds expenses to one category whatever the case or spacing', () => {
    const t = computeExpenses({ rows: [
      { id: 'a', date: '', category: 'Travel', description: '', amount: '10', paidBy: 'Employee' },
      { id: 'b', date: '', category: ' travel ', description: '', amount: '5', paidBy: 'Employee' },
      { id: 'c', date: '', category: 'Client  dinner', description: '', amount: '1', paidBy: 'Employee' },
      { id: 'd', date: '', category: 'client dinner', description: '', amount: '2', paidBy: 'Employee' },
    ], currency: 'USD', numberStyle: 'en', advance: '' });
    expect(t.byCategory).toEqual([['Travel', 1500], ['Client dinner', 300]]);
  });
  it('continues a long list of category totals on the next page', async () => {
    const rows = Array.from({ length: 90 }, (_, i) => ({ id: String(i), date: '2026-12-01', category: `Category ${i + 1}`, description: 'Item', amount: '10', paidBy: 'Employee' }));
    const e = { ...newExpenseDoc('2026-12-10', regionDefaults('en-US')), rows };
    const res = await sheetToPdf(expenseSheet(e), { title: 'Expense report' });
    const pages = await pdfItems(res.bytes);
    for (const p of pages) for (const it of p.items) expect(it.y).toBeGreaterThan(26);
    const text = pages.flatMap((p) => p.items.map((i) => i.s)).join(' ');
    expect(text).toContain('Category 90');
    expect(text).toContain('Total expenses');
    expect(text).toContain('$900.00');
    expect(overlaps(pages, 44)).toEqual([]);
  });
  it('reads rates with a decimal comma when grouping time', () => {
    const g = groupTime([{ date: '2026-12-01', description: 'Design', hours: '2', rate: '1.234,50' }], 'task', 0, 'iso', true);
    expect(g.lines[0].rate).toBe(1234.5);
    expect(fitColumns(docSheet(newDoc('bill', '2026-12-10'))).cols.every((c) => c.width >= 0)).toBe(true);
  });
});

describe('defaults', () => {
  it('starts from the browser region', () => {
    expect(regionDefaults('en-IN')).toMatchObject({ currency: 'INR', taxMode: 'gst-intra', page: 'a4' });
    expect(regionDefaults('en-US')).toMatchObject({ currency: 'USD', page: 'letter', dateStyle: 'mon-d-y' });
    expect(regionDefaults('de-DE')).toMatchObject({ currency: 'EUR', taxLabel: 'VAT' });
    expect(regionDefaults('ar-AE').currency).toBe('AED');
    expect(regionDefaults('xx').currency).toBe('USD');
    const q = newDoc('quote', '2026-01-31', regionDefaults('en-GB'));
    expect([q.number, q.due, q.currency, q.taxLabel]).toEqual(['QUO-0001', '2026-03-02', 'GBP', 'VAT']);
    expect(newDoc('receipt', '2026-01-01').page).toBe('a5');
    expect(newDoc('packing', '2026-01-01').taxMode).toBe('none');
  });
  it('makes tidy file names', () => {
    expect(docFileName('invoice', 'INV/2026 #7', 'pdf')).toBe('invoice-INV-2026-7.pdf');
    expect(docFileName('receipt', '', 'pdf')).toBe('receipt.pdf');
  });
});
