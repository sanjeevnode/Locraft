// The expense report as an Excel workbook (exceljs, loaded only when someone downloads it): the expenses with
// real dates and numbers, a total formula, and the totals by category on a second sheet.
import { computeExpenses, currencyByCode, expenseTable, type ExpenseDoc } from './business-docs';

export async function expenseXlsx(d: ExpenseDoc): Promise<Blob> {
  const m = await import('exceljs');
  const ExcelJS = ((m as unknown as { default?: typeof m }).default ?? m) as typeof import('exceljs');
  const cur = currencyByCode(d.currency);
  const t = computeExpenses(d);
  const f = 10 ** cur.decimals;
  const numFmt = cur.decimals ? '#,##0.00' : '#,##0';
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Locraft';
  wb.created = new Date();

  const ws = wb.addWorksheet('Expenses', { views: [{ state: 'frozen', ySplit: 1 }] });
  const { head, rows } = expenseTable(d);
  ws.columns = [{ width: 12 }, { width: 18 }, { width: 44 }, { width: 16 }, { width: 16 }];
  const h = ws.addRow(head);
  h.font = { bold: true };
  for (const r of rows) {
    const iso = String(r[0]);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : iso;
    const row = ws.addRow([date, r[1], r[2], r[3], r[4]]);
    if (date instanceof Date) row.getCell(1).numFmt = 'yyyy-mm-dd';
    row.getCell(5).numFmt = numFmt;
  }
  const last = rows.length + 1;
  const total = ws.addRow(['', '', '', 'Total', rows.length ? { formula: `SUM(E2:E${last})`, result: t.total / f } : 0]);
  total.font = { bold: true };
  total.getCell(5).numFmt = numFmt;

  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ width: 28 }, { width: 18 }];
  const add = (label: string, value: number | string, strong = false) => {
    const r = sum.addRow([label, value]);
    if (typeof value === 'number') r.getCell(2).numFmt = numFmt;
    if (strong) r.font = { bold: true };
  };
  add(d.title.trim() || 'Expense report', d.number.trim(), true);
  if (d.employee.trim()) add('Employee', d.employee.trim());
  if (d.start || d.end) add('Period', [d.start, d.end].filter(Boolean).join(' to '));
  add('Currency', cur.code);
  sum.addRow([]);
  sum.addRow(['Category', `Amount (${cur.code})`]).font = { bold: true };
  for (const [c, v] of t.byCategory) add(c, v / f);
  add('Total expenses', t.total / f, true);
  add('Paid by the company', t.company / f);
  add('Advance received', t.advance / f);
  add(t.reimburse < 0 ? 'To return to the company' : 'To reimburse', Math.abs(t.reimburse) / f, true);

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
