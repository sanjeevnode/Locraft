// The expense report editor: expenses with date, category, description, amount and who paid; totals by category;
// what to reimburse after an advance. Downloads as a PDF, a CSV or an Excel workbook.
import { useDeferredValue, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/PaperStack';
import {
  computeExpenses, currencyByCode, docFileName, expenseCsv, expenseSheet, formatMoney, newExpenseDoc, newId, regionDefaults, todayIso,
  usesDecimalComma, type Expense, type ExpenseDoc,
} from './business-docs';
import {
  ActionBar, AreaInput, Card, CURRENCY_OPTIONS, DATE_OPTIONS, NUMBER_OPTIONS, PAGE_OPTIONS, Preview, SelectInput, Segmented, SenderCard, TextInput,
  businessDocsCss, missingChars, printPaper, saveBlob, useRecordOnce,
} from './business-docs-ui';
import { ColourInput, Num } from './business-docs-editor';

const CATEGORIES = ['Travel', 'Lodging', 'Meals', 'Fuel', 'Mileage', 'Taxi and parking', 'Office supplies', 'Software', 'Phone and internet', 'Training', 'Client entertainment', 'Other'];
const PAID_BY: [string, string][] = [['Employee', 'Employee'], ['Company card', 'Company card']];
const MAX_ROWS = 1000;

export function ExpenseTool({ slug }: { slug: string }) {
  // Made after the page has loaded, so today's date and the browser's region never differ from the server's render.
  const [doc, setDoc] = useState<ExpenseDoc | null>(null);
  useEffect(() => setDoc(newExpenseDoc(todayIso(), regionDefaults(navigator.language || 'en-US'))), []);
  if (!doc) return <Loading label="Opening the editor" />;
  return <ExpenseEditor slug={slug} doc={doc} setDoc={setDoc as Dispatch<SetStateAction<ExpenseDoc>>} />;
}

function ExpenseEditor({ slug, doc, setDoc }: { slug: string; doc: ExpenseDoc; setDoc: Dispatch<SetStateAction<ExpenseDoc>> }) {
  const record = useRecordOnce(slug);
  const paper = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const patch = (p: Partial<ExpenseDoc>) => setDoc((d) => ({ ...d, ...p }));
  const setRow = (id: string, p: Partial<Expense>) => setDoc((d) => ({ ...d, rows: d.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) }));
  const cur = currencyByCode(doc.currency);
  const deferred = useDeferredValue(doc);
  const totals = useMemo(() => computeExpenses(deferred), [deferred]);
  const sheet = useMemo(() => expenseSheet(deferred, totals), [deferred, totals]);
  const missing = useMemo(() => missingChars(sheet), [sheet]);
  const live = computeExpenses(doc);
  const comma = usesDecimalComma(doc.numberStyle);
  useEffect(() => { setStatus(''); }, [doc]);

  const run = async (what: 'pdf' | 'csv' | 'xlsx') => {
    setBusy(true); setError('');
    try {
      const name = docFileName('expense-report', doc.number, what);
      if (what === 'pdf') {
        const { sheetToPdf } = await import('./business-docs-pdf');
        const s = expenseSheet(doc);
        const res = await sheetToPdf(s, { title: s.footer, author: doc.employee.trim() || undefined });
        saveBlob(new Blob([res.bytes as BlobPart], { type: 'application/pdf' }), name);
        setStatus(`Saved ${name}, ${res.pages} ${res.pages === 1 ? 'page' : 'pages'}.`);
      } else if (what === 'csv') {
        saveBlob(new Blob([`﻿${expenseCsv(doc)}`], { type: 'text/csv;charset=utf-8' }), name);
        setStatus(`Saved ${name}.`);
      } else {
        const { expenseXlsx } = await import('./business-docs-xlsx');
        saveBlob(await expenseXlsx(doc), name);
        setStatus(`Saved ${name}.`);
      }
      record();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be made.');
    } finally { setBusy(false); }
  };

  return (
    <div className="bd">
      <style>{businessDocsCss}</style>
      <div className="bd-form">
        <Card title="Details">
          <div className="bd-grid">
            <TextInput label="Title" value={doc.title} onChange={(v) => patch({ title: v })} max={40} />
            <TextInput label="Report number" value={doc.number} onChange={(v) => patch({ number: v })} max={40} />
            <TextInput label="Period from" type="date" value={doc.start} onChange={(v) => patch({ start: v })} />
            <TextInput label="Period to" type="date" value={doc.end} onChange={(v) => patch({ end: v })} />
            <AreaInput label="Purpose" value={doc.purpose} onChange={(v) => patch({ purpose: v })} rows={2} placeholder="Client visit, conference, project" />
          </div>
        </Card>
        <Card title="Employee">
          <div className="bd-grid">
            <TextInput label="Employee name" value={doc.employee} onChange={(v) => patch({ employee: v })} max={120} />
            <TextInput label="Employee ID" value={doc.employeeId} onChange={(v) => patch({ employeeId: v })} max={40} />
            <TextInput label="Department" value={doc.department} onChange={(v) => patch({ department: v })} max={80} />
            <TextInput label="Approver" value={doc.approver} onChange={(v) => patch({ approver: v })} max={120} />
          </div>
        </Card>
        <SenderCard title="Company" prefix="Company" value={doc.from} onChange={(from) => patch({ from })} taxLabel="tax ID" logo={doc.logo} onLogo={(logo) => patch({ logo })} />

        <Card title="Expenses">
          <datalist id="bd-cats">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
          <div className="bd-lines">
            {doc.rows.map((r, i) => {
              const n = i + 1;
              return (
                <div key={r.id} className="bd-line bd-line--exp">
                  <div className="bd-line__top">
                    <span className="bd-line__n" aria-hidden="true"><span className="bd-line__word">Expense </span>{n}</span>
                    <div className="field bd-line__desc">
                      <label className="bd-line__label" htmlFor={`${r.id}-d`}>Description</label>
                      <input id={`${r.id}-d`} className="textfield" value={r.description} maxLength={200} aria-label={`Description, expense ${n}`} placeholder="Taxi to the airport" onChange={(e) => setRow(r.id, { description: e.target.value })} />
                    </div>
                    <Button variant="ghost" size="sm" className="bd-line__remove" aria-label={`Remove expense ${n}`}
                      onClick={() => setDoc((d) => ({ ...d, rows: d.rows.filter((x) => x.id !== r.id) }))}>Remove</Button>
                  </div>
                  <div className="bd-line__nums">
                    <div className="field"><label className="bd-line__label" htmlFor={`${r.id}-t`}>Date</label><input id={`${r.id}-t`} type="date" className="textfield" value={r.date} aria-label={`Date, expense ${n}`} onChange={(e) => setRow(r.id, { date: e.target.value })} /></div>
                    <div className="field"><label className="bd-line__label" htmlFor={`${r.id}-c`}>Category</label><input id={`${r.id}-c`} className="textfield" list="bd-cats" maxLength={40} value={r.category} aria-label={`Category, expense ${n}`} onChange={(e) => setRow(r.id, { category: e.target.value })} /></div>
                    <Num id={`${r.id}-a`} label="Amount" aria={`Amount, expense ${n}`} value={r.amount} bad={live.problems.some((p) => p.startsWith(`Row ${n}:`))} onChange={(v) => setRow(r.id, { amount: v })} placeholder={comma ? '0,00' : '0.00'} />
                    <div className="field"><label className="bd-line__label" htmlFor={`${r.id}-p`}>Paid by</label>
                      <select id={`${r.id}-p`} className="select" value={r.paidBy} aria-label={`Paid by, expense ${n}`} onChange={(e) => setRow(r.id, { paidBy: e.target.value })}>
                        {PAID_BY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="bd-row">
            <Button variant="secondary" icon="plus" disabled={doc.rows.length >= MAX_ROWS} onClick={() => setDoc((d) => {
              const last = d.rows[d.rows.length - 1];
              return { ...d, rows: [...d.rows, { id: newId(), date: last?.date ?? todayIso(), category: '', description: '', amount: '', paidBy: last?.paidBy ?? 'Employee' }] };
            })}>Add an expense</Button>
            <span className="bd-hint">{doc.rows.length >= MAX_ROWS ? `Up to ${MAX_ROWS} expenses.` : `Total ${formatMoney(live.total, cur, doc.numberStyle, doc.useCode)}`}</span>
          </div>
          {live.problems.length ? <Alert tone="warning" title="Some amounts could not be read">{live.problems.slice(0, 4).join(' ')} Use digits, such as 42.50.</Alert> : null}
        </Card>

        <Card title="Money">
          <div className="bd-grid">
            <SelectInput label="Currency" value={doc.currency} options={CURRENCY_OPTIONS} onChange={(v) => patch({ currency: v, numberStyle: currencyByCode(v).style })} />
            <SelectInput label="Number style" value={doc.numberStyle} options={NUMBER_OPTIONS} onChange={(v) => patch({ numberStyle: v })} />
            <Segmented label="Show the currency as" value={doc.useCode ? 'code' : 'sign'} onChange={(v) => patch({ useCode: v === 'code' })} options={[['sign', 'Sign'], ['code', 'Code']]} />
            <TextInput label="Advance received" mode="decimal" value={doc.advance} onChange={(v) => patch({ advance: v })} placeholder="0" max={20} hint="Taken off what the company pays back." />
          </div>
        </Card>
        <Card title="Notes and page">
          <div className="bd-grid">
            <AreaInput label="Notes" value={doc.notes} onChange={(v) => patch({ notes: v })} rows={2} placeholder="Receipts are attached." />
            <Segmented label="Paper size" value={doc.page} onChange={(v) => patch({ page: v })} options={PAGE_OPTIONS} wide />
            <SelectInput label="Date style" value={doc.dateStyle} options={DATE_OPTIONS} onChange={(v) => patch({ dateStyle: v })} />
            <ColourInput value={doc.accent} onChange={(v) => patch({ accent: v })} />
          </div>
        </Card>
      </div>

      <aside className="bd-side" aria-label="Preview and download">
        <ActionBar onDownload={() => run('pdf')} onPrint={() => { if (paper.current) { record(); printPaper(paper.current, sheet); } }} busy={busy} status={status}
          extra={<>
            <Button variant="secondary" icon="download" onClick={() => run('csv')} disabled={busy}>CSV</Button>
            <Button variant="secondary" icon="download" onClick={() => run('xlsx')} disabled={busy}>Excel</Button>
          </>} />
        {error ? <Alert tone="danger" title="Could not make the file">{error}</Alert> : null}
        {missing.length ? <Alert tone="info" title="Some characters will show as ? in the PDF">The PDF font covers Western European letters only. These characters are replaced: {missing.join(' ')}. The CSV and Excel files keep them.</Alert> : null}
        <Preview sheet={sheet} paperRef={paper} />
      </aside>
    </div>
  );
}
