// Timesheet to Invoice: time entries (typed, or pasted as CSV) grouped into invoice lines by task, by day or one per
// entry, then the usual invoice editor with those lines filled in.
import { useEffect, useMemo, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/PaperStack';
import {
  currencyByCode, formatMoney, formatQty, groupTime, newId, parseAmount, roundHalf, timeEntriesFromCsv, todayIso, usesDecimalComma, type BizDoc, type TimeEntry, type TimeGrouping,
} from './business-docs';
import { Card, CURRENCY_OPTIONS, SelectInput, Segmented, TextInput, businessDocsCss } from './business-docs-ui';
import { DocEditor, startDoc } from './business-docs-editor';

const MAX_ENTRIES = 5000;
/** A number as someone would type it in the invoice's number style (a decimal comma for 1.234,56). */
const typed = (n: number, d: BizDoc) => (usesDecimalComma(d.numberStyle) ? String(n).replace('.', ',') : String(n));
const SAMPLE = 'date,description,hours,rate\n2026-12-01,Design,3.5,\n2026-12-02,Design,2,\n2026-12-02,Client call,0:45,';

export function TimesheetTool({ slug }: { slug: string }) {
  // Made after the page has loaded, so today's date and the browser's region never differ from the server's render.
  const [start, setStart] = useState<{ inv: BizDoc; entries: TimeEntry[] } | null>(null);
  useEffect(() => setStart({ inv: { ...startDoc('invoice'), lines: [] }, entries: [{ id: newId(), date: todayIso(), description: '', hours: '', rate: '' }] }), []);
  if (!start) return <Loading label="Opening the editor" />;
  return <Timesheet slug={slug} first={start} />;
}

function Timesheet({ slug, first }: { slug: string; first: { inv: BizDoc; entries: TimeEntry[] } }) {
  const [stage, setStage] = useState<'time' | 'invoice'>('time');
  const [inv, setInv] = useState<BizDoc>(first.inv);
  const [entries, setEntries] = useState<TimeEntry[]>(first.entries);
  const [rate, setRate] = useState('');
  const [by, setBy] = useState<TimeGrouping>('task');
  const [csv, setCsv] = useState('');
  const [monthFirst, setMonthFirst] = useState(false);
  const [note, setNote] = useState<{ tone: 'info' | 'warning' | 'danger'; title: string; text: string } | null>(null);
  const cur = currencyByCode(inv.currency);
  const f = 10 ** cur.decimals;
  const comma = usesDecimalComma(inv.numberStyle);
  const defaultRate = parseAmount(rate, comma) ?? 0;
  const grouped = useMemo(() => groupTime(entries, by, defaultRate, inv.dateStyle, comma), [entries, by, defaultRate, inv.dateStyle, comma]);
  const amount = (q: number, r: number) => roundHalf(q * r * f);
  const total = grouped.lines.reduce((a, l) => a + amount(l.qty, l.rate), 0);
  const setEntry = (id: string, p: Partial<TimeEntry>) => setEntries((es) => es.map((e) => (e.id === id ? { ...e, ...p } : e)));

  const addCsv = () => {
    const res = timeEntriesFromCsv(csv, monthFirst);
    if (!res.entries.length) {
      setNote({ tone: 'danger', title: 'No time entries found', text: res.problems.join(' ') || 'Each row needs a date, a description and the hours.' });
      return;
    }
    const room = MAX_ENTRIES - entries.filter((e) => e.description || e.hours).length;
    const take = res.entries.slice(0, Math.max(0, room));
    setEntries((es) => [...es.filter((e) => e.description.trim() || e.hours.trim()), ...take.map((e) => ({ ...e, id: newId() }))]);
    const skipped = res.skipped + (res.entries.length - take.length);
    setNote({
      tone: skipped ? 'warning' : 'info',
      title: `Added ${take.length} ${take.length === 1 ? 'entry' : 'entries'}`,
      text: skipped ? `${skipped} ${skipped === 1 ? 'row was' : 'rows were'} skipped. ${res.problems.join(' ')}${res.entries.length > take.length ? ` Up to ${MAX_ENTRIES} entries.` : ''}` : 'Check them below, then make the invoice.',
    });
    setCsv('');
  };

  const makeInvoice = () => {
    setInv((d) => ({
      ...d,
      lines: grouped.lines.map((l) => ({ id: newId(), description: l.description, qty: typed(l.qty, d), unit: 'h', rate: typed(l.rate, d), tax: d.lines[0]?.tax ?? '', discount: '' })),
    }));
    setStage('invoice');
    window.scrollTo({ top: 0 });
  };

  if (stage === 'invoice') return <DocEditor slug={slug} doc={inv} setDoc={setInv} onBack={() => setStage('time')} />;

  return (
    <div className="bd bd--time">
      <style>{businessDocsCss}</style>
      <div className="bd-form">
        <Card title="Time entries">
          <div className="bd-lines">
            {entries.map((e, i) => {
              const n = i + 1;
              return (
                <div key={e.id} className="bd-line bd-line--time">
                  <div className="bd-line__top">
                    <span className="bd-line__n" aria-hidden="true"><span className="bd-line__word">Entry </span>{n}</span>
                    <div className="field bd-line__desc">
                      <label className="bd-line__label" htmlFor={`${e.id}-d`}>Task or description</label>
                      <input id={`${e.id}-d`} className="textfield" value={e.description} maxLength={200} aria-label={`Task, entry ${n}`} placeholder="Design" onChange={(ev) => setEntry(e.id, { description: ev.target.value })} />
                    </div>
                    <Button variant="ghost" size="sm" className="bd-line__remove" aria-label={`Remove entry ${n}`} onClick={() => setEntries((es) => es.filter((x) => x.id !== e.id))}>Remove</Button>
                  </div>
                  <div className="bd-line__nums">
                    <div className="field"><label className="bd-line__label" htmlFor={`${e.id}-t`}>Date</label><input id={`${e.id}-t`} type="date" className="textfield" value={e.date} aria-label={`Date, entry ${n}`} onChange={(ev) => setEntry(e.id, { date: ev.target.value })} /></div>
                    <div className="field"><label className="bd-line__label" htmlFor={`${e.id}-h`}>Hours</label><input id={`${e.id}-h`} className="textfield bd-num" inputMode="decimal" placeholder="1.5 or 1:30" maxLength={12} value={e.hours} aria-label={`Hours, entry ${n}`} onChange={(ev) => setEntry(e.id, { hours: ev.target.value })} /></div>
                    <div className="field"><label className="bd-line__label" htmlFor={`${e.id}-r`}>Rate</label><input id={`${e.id}-r`} className="textfield bd-num" inputMode="decimal" placeholder={rate || 'Default'} maxLength={16} value={e.rate} aria-label={`Rate, entry ${n}`} onChange={(ev) => setEntry(e.id, { rate: ev.target.value })} /></div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="bd-row">
            <Button variant="secondary" icon="plus" disabled={entries.length >= MAX_ENTRIES} onClick={() => setEntries((es) => [...es, { id: newId(), date: es[es.length - 1]?.date ?? todayIso(), description: '', hours: '', rate: '' }])}>Add an entry</Button>
            <span className="bd-hint">{formatQty(grouped.hours, 'en')} hours in all</span>
          </div>
          {grouped.bad ? <Alert tone="warning" title="Some entries are left out">{grouped.bad} {grouped.bad === 1 ? 'entry has' : 'entries have'} hours or a rate that could not be read. Write hours as 1.5, 1:30 or 1h 30m.</Alert> : null}
        </Card>

        <Card title="Paste a CSV">
          <p className="bd-hint">Columns for the date, the task or description, the hours and, if you like, the rate. A header row helps, but is not needed.</p>
          <div className="bd-grid">
            <div className="field bd-wide">
              <label className="field__label" htmlFor="bd-csv">CSV of time entries</label>
              <textarea id="bd-csv" className="textfield textfield--area textfield--mono" rows={5} value={csv} placeholder={SAMPLE} spellCheck={false} onChange={(e) => setCsv(e.target.value)} />
            </div>
            <Segmented label="Dates like 03/04/2026 mean" value={monthFirst ? 'mdy' : 'dmy'} onChange={(v) => setMonthFirst(v === 'mdy')} options={[['dmy', '3 April'], ['mdy', 'March 4']]} />
            <div className="bd-row bd-row--end"><Button variant="secondary" onClick={addCsv} disabled={!csv.trim()}>Add these entries</Button></div>
          </div>
          {note ? <Alert tone={note.tone} title={note.title}>{note.text}</Alert> : null}
        </Card>
      </div>

      <aside className="bd-side" aria-label="Invoice lines">
        <Card title="Invoice lines">
          <div className="bd-grid">
            <TextInput label="Rate per hour" mode="decimal" value={rate} onChange={setRate} placeholder="0" max={16} hint="Used for entries without their own rate." />
            <SelectInput label="Currency" value={inv.currency} options={CURRENCY_OPTIONS} onChange={(v) => setInv((d) => ({ ...d, currency: v, numberStyle: currencyByCode(v).style }))} />
            <Segmented label="Group the time" value={by} onChange={setBy} options={[['task', 'By task'], ['day', 'By day'], ['entry', 'Each entry']]} wide />
          </div>
          {grouped.lines.length ? (
            <div className="bd-tablewrap">
              <table className="bd-table">
                <thead><tr><th scope="col">Line</th><th scope="col" className="r">Hours</th><th scope="col" className="r">Rate</th><th scope="col" className="r">Amount</th></tr></thead>
                <tbody>
                  {grouped.lines.slice(0, 200).map((l, i) => (
                    <tr key={i}><td>{l.description}</td><td className="r">{formatQty(l.qty, inv.numberStyle)}</td><td className="r">{formatMoney(roundHalf(l.rate * f), cur, inv.numberStyle)}</td><td className="r">{formatMoney(amount(l.qty, l.rate), cur, inv.numberStyle)}</td></tr>
                  ))}
                </tbody>
                <tfoot><tr><th scope="row">Total</th><td className="r">{formatQty(grouped.hours, inv.numberStyle)}</td><td /><td className="r"><strong>{formatMoney(total, cur, inv.numberStyle)}</strong></td></tr></tfoot>
              </table>
              {grouped.lines.length > 200 ? <p className="bd-hint">Showing the first 200 of {grouped.lines.length} lines. All of them go on the invoice.</p> : null}
            </div>
          ) : <p className="bd-empty">Add time entries to see the invoice lines.</p>}
          {grouped.lines.length && !defaultRate && grouped.lines.some((l) => !l.rate) ? <Alert tone="info" title="Some lines have no rate">Set a rate per hour, or a rate on each entry.</Alert> : null}
          <div className="bd-row">
            <Button variant="primary" iconRight="arrow-right" disabled={!grouped.lines.length || grouped.lines.length > 500} onClick={makeInvoice}>Make the invoice</Button>
            {grouped.lines.length > 500 ? <span className="bd-hint">An invoice takes up to 500 lines. Group by task or by day.</span> : null}
          </div>
        </Card>
      </aside>
    </div>
  );
}
