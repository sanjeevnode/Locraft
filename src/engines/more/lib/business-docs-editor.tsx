// The editor every business document shares (invoice, quote, proforma, receipt, credit note, purchase order, packing
// slip, simple bill): a form on one side and a live preview drawn from the same sheet as the PDF on the other.
import { useDeferredValue, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Loading } from '@/components/ui/PaperStack';
import {
  KINDS, computeTotals, currencyByCode, docFileName, docSheet, emptyLine, emptyParty, formatMoney, newDoc, regionDefaults, taxIdLabel, todayIso,
  usesDecimalComma, type BizDoc, type DiscountType, type DocKind, type Line, type Party, type Rounding, type TaxMode,
} from './business-docs';
import {
  ActionBar, AreaInput, Card, CURRENCY_OPTIONS, DATE_OPTIONS, NUMBER_OPTIONS, PAGE_OPTIONS, PartyFields, Preview, SelectInput, Segmented,
  SenderCard, TextInput, Toggle, businessDocsCss, missingChars, printPaper, saveBlob, useRecordOnce,
} from './business-docs-ui';

export const MAX_LINES = 500;

/** A fresh document for this browser: currency, tax and paper from its language, today's date. */
export function startDoc(kind: DocKind): BizDoc {
  const lang = typeof navigator === 'undefined' ? 'en-US' : navigator.language || 'en-US';
  return newDoc(kind, todayIso(), regionDefaults(lang));
}

/** A document editor that keeps its own state. */
export function DocTool({ kind, slug }: { kind: DocKind; slug: string }) {
  // Made after the page has loaded, so today's date and the browser's region never differ from the server's render.
  const [doc, setDoc] = useState<BizDoc | null>(null);
  useEffect(() => setDoc(startDoc(kind)), [kind]);
  if (!doc) return <Loading label="Opening the editor" />;
  return <DocEditor slug={slug} doc={doc} setDoc={setDoc as Dispatch<SetStateAction<BizDoc>>} />;
}

const METHODS = ['Bank transfer', 'Cash', 'Card', 'UPI', 'Cheque', 'PayPal', 'Direct debit', 'Other'];
const TAX_OPTIONS: [TaxMode, string][] = [
  ['none', 'No tax'], ['single', 'One tax rate per line (VAT, sales tax)'], ['gst-intra', 'India GST: CGST and SGST (same state)'], ['gst-inter', 'India GST: IGST (another state)'],
];

export function DocEditor({ slug, doc, setDoc, onBack }: { slug: string; doc: BizDoc; setDoc: Dispatch<SetStateAction<BizDoc>>; onBack?: () => void }) {
  const k = KINDS[doc.kind];
  const record = useRecordOnce(slug);
  const paper = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const patch = (p: Partial<BizDoc>) => setDoc((d) => ({ ...d, ...p }));
  const setLine = (id: string, p: Partial<Line>) => setDoc((d) => ({ ...d, lines: d.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) }));
  const cur = currencyByCode(doc.currency);
  const comma = usesDecimalComma(doc.numberStyle);

  const deferred = useDeferredValue(doc);
  const totals = useMemo(() => computeTotals(deferred), [deferred]);
  const sheet = useMemo(() => docSheet(deferred, totals), [deferred, totals]);
  const missing = useMemo(() => missingChars(sheet), [sheet]);
  const live = computeTotals(doc);
  useEffect(() => { setStatus(''); }, [doc]);

  const download = async () => {
    setBusy(true); setError('');
    try {
      const { sheetToPdf } = await import('./business-docs-pdf');
      const s = docSheet(doc);
      const res = await sheetToPdf(s, { title: s.footer, author: doc.from.name.trim() || undefined });
      const name = docFileName(k.file, doc.number, 'pdf');
      saveBlob(new Blob([res.bytes as BlobPart], { type: 'application/pdf' }), name);
      record();
      setStatus(`Saved ${name}, ${res.pages} ${res.pages === 1 ? 'page' : 'pages'}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PDF could not be made.');
    } finally { setBusy(false); }
  };
  const print = () => { if (paper.current) { record(); printPaper(paper.current, sheet); } };

  const prices = k.prices;
  const bill = doc.kind === 'bill';
  const idLabel = taxIdLabel(doc);
  const toPrefix = doc.kind === 'po' ? 'Supplier' : doc.kind === 'receipt' ? 'Payer' : doc.kind === 'packing' || bill ? 'Customer' : 'Client';
  const showTax = k.tax && doc.taxMode !== 'none';
  const dateLabel = doc.kind === 'receipt' ? 'Date received' : 'Date';

  return (
    <div className="bd">
      <style>{businessDocsCss}</style>
      <div className="bd-form">
        {onBack ? <div className="bd-back"><Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>Back to time entries</Button></div> : null}
        <Card title="Details">
          <div className="bd-grid">
            {doc.kind === 'quote'
              ? <Segmented label="Call it" value={/estimate/i.test(doc.title) ? 'Estimate' : 'Quote'} onChange={(v) => patch({ title: v })} options={[['Quote', 'Quote'], ['Estimate', 'Estimate']]} wide />
              : <TextInput label="Title" value={doc.title} onChange={(v) => patch({ title: v })} wide max={40} placeholder={k.title} />}
            <TextInput label={doc.kind === 'po' ? 'PO number' : `${doc.title.trim().slice(0, 24) || k.title} number`} value={doc.number} onChange={(v) => patch({ number: v })} max={40} />
            <TextInput label={dateLabel} type="date" value={doc.date} onChange={(v) => patch({ date: v })} />
            {k.due ? <TextInput label={k.due[0]} type="date" value={doc.due} onChange={(v) => patch({ due: v })} /> : null}
            {doc.kind === 'credit' ? <>
              <TextInput label="Original invoice number" value={doc.ref} onChange={(v) => patch({ ref: v })} max={40} />
              <TextInput label="Original invoice date" type="date" value={doc.refDate} onChange={(v) => patch({ refDate: v })} />
            </> : null}
            {doc.kind === 'packing' ? <>
              <TextInput label="Order number" value={doc.ref} onChange={(v) => patch({ ref: v })} max={40} />
              <TextInput label="Order date" type="date" value={doc.refDate} onChange={(v) => patch({ refDate: v })} />
            </> : null}
            {doc.kind === 'receipt' ? <>
              <TextInput label="Payment method" value={doc.method} onChange={(v) => patch({ method: v })} list="bd-methods" max={40} />
              <datalist id="bd-methods">{METHODS.map((m) => <option key={m} value={m} />)}</datalist>
              <TextInput label="Payment reference" value={doc.reference} onChange={(v) => patch({ reference: v })} max={80} placeholder="Transaction or cheque number" />
            </> : null}
          </div>
        </Card>

        <SenderCard title={doc.kind === 'po' ? 'Your business (the buyer)' : 'Your business'} value={doc.from} onChange={(p: Party) => patch({ from: p })}
          taxLabel={idLabel} logo={doc.logo} onLogo={(logo) => patch({ logo })} />

        <Card title={k.toLabel}>
          <PartyFields value={doc.to} onChange={(p) => patch({ to: p })} taxLabel={idLabel} prefix={toPrefix} short={bill} />
          {k.shipTo === 'option' ? <Toggle label="Add a ship-to address" checked={doc.useShipTo} onChange={(v) => patch({ useShipTo: v })} /> : null}
        </Card>

        {k.shipTo === 'on' || (k.shipTo === 'option' && doc.useShipTo) ? (
          <Card title="Ship to">
            <PartyFields value={doc.shipTo} onChange={(p) => patch({ shipTo: p })} taxLabel={idLabel} prefix="Ship-to" short />
            {doc.kind === 'po' ? (
              <div><Button variant="ghost" size="sm" onClick={() => patch({ shipTo: { ...emptyParty(), name: doc.from.name, address: doc.from.address } })}>Same as my business</Button></div>
            ) : doc.kind === 'packing' ? (
              <div><Button variant="ghost" size="sm" onClick={() => patch({ shipTo: { ...emptyParty(), name: doc.to.name, address: doc.to.address } })}>Same as the customer</Button></div>
            ) : null}
          </Card>
        ) : null}

        <Card title={prices ? 'Items' : 'Items to pack'}>
          <div className="bd-lines">
            {doc.lines.map((l, i) => {
              const c = live.lines[i];
              const n = i + 1;
              return (
                <div key={l.id} className={['bd-line', !prices ? 'bd-line--pack' : bill ? 'bd-line--bill' : ''].join(' ')}>
                  <div className="bd-line__top">
                    <span className="bd-line__n" aria-hidden="true"><span className="bd-line__word">Line </span>{n}</span>
                    <div className="field bd-line__desc">
                      <label className="bd-line__label" htmlFor={`${l.id}-d`}>Description</label>
                      <input id={`${l.id}-d`} className="textfield" value={l.description} maxLength={300} aria-label={`Description, line ${n}`} placeholder={prices ? 'What you sold or did' : 'Item'} onChange={(e) => setLine(l.id, { description: e.target.value })} />
                    </div>
                    <Button variant="ghost" size="sm" className="bd-line__remove" aria-label={`Remove line ${n}`} disabled={doc.lines.length === 1 && !l.description && !l.rate}
                      onClick={() => setDoc((d) => ({ ...d, lines: d.lines.length === 1 ? [emptyLine()] : d.lines.filter((x) => x.id !== l.id) }))}>Remove</Button>
                  </div>
                  <div className="bd-line__nums">
                    <Num id={`${l.id}-q`} label="Qty" aria={`Quantity, line ${n}`} value={l.qty} bad={c?.bad.includes('quantity')} onChange={(v) => setLine(l.id, { qty: v })} />
                    {bill ? null : <div className="field"><label className="bd-line__label" htmlFor={`${l.id}-u`}>Unit</label><input id={`${l.id}-u`} className="textfield" value={l.unit} maxLength={12} placeholder="pcs" aria-label={`Unit, line ${n}`} onChange={(e) => setLine(l.id, { unit: e.target.value })} /></div>}
                    {prices ? <Num id={`${l.id}-r`} label="Rate" aria={`Rate, line ${n}`} value={l.rate} bad={c?.bad.includes('rate')} onChange={(v) => setLine(l.id, { rate: v })} placeholder={comma ? '0,00' : '0.00'} /> : null}
                    {prices && !bill ? <Num id={`${l.id}-x`} label={doc.discountType === 'percent' ? 'Discount %' : 'Discount'} aria={`Discount, line ${n}`} value={l.discount} bad={c?.bad.includes('discount')} onChange={(v) => setLine(l.id, { discount: v })} placeholder="0" /> : null}
                    {showTax ? <Num id={`${l.id}-t`} label={doc.taxMode === 'single' ? 'Tax %' : 'GST %'} aria={`Tax rate, line ${n}`} value={l.tax} bad={c?.bad.includes('tax')} onChange={(v) => setLine(l.id, { tax: v })} placeholder="0" /> : null}
                    {prices ? <div className="bd-line__amount"><span className="bd-line__label">Amount</span><output aria-label={`Amount, line ${n}`}>{formatMoney(c?.net ?? 0, cur, doc.numberStyle, doc.useCode)}</output></div> : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="bd-row">
            <Button variant="secondary" icon="plus" disabled={doc.lines.length >= MAX_LINES} onClick={() => setDoc((d) => ({ ...d, lines: [...d.lines, emptyLine()] }))}>Add a line</Button>
            <span className="bd-hint">{doc.lines.length >= MAX_LINES ? `Up to ${MAX_LINES} lines.` : prices ? `Subtotal ${formatMoney(live.gross - live.discount, cur, doc.numberStyle, doc.useCode)}` : `Total quantity ${live.quantity.toLocaleString('en')}`}</span>
          </div>
          {live.problems.length ? <Alert tone="warning" title="Some numbers could not be read">{live.problems.slice(0, 4).join(' ')} Use digits, such as 1250.50.</Alert> : null}
        </Card>

        {prices ? (
          <Card title={bill ? 'Money' : 'Money and tax'}>
            <div className="bd-grid">
              <SelectInput label="Currency" value={doc.currency} options={CURRENCY_OPTIONS} onChange={(v) => { const c = currencyByCode(v); patch({ currency: v, numberStyle: c.style }); }} />
              <SelectInput label="Number style" value={doc.numberStyle} options={NUMBER_OPTIONS} onChange={(v) => patch({ numberStyle: v })} />
              <Segmented label="Show the currency as" value={doc.useCode ? 'code' : 'sign'} onChange={(v) => patch({ useCode: v === 'code' })} options={[['sign', 'Sign'], ['code', 'Code']]} wide />
              {cur.symbol !== cur.code && !doc.useCode && /[^\x20-\xff€]/.test(cur.symbol) ? <p className="bd-hint bd-wide">The PDF font has no {cur.symbol} sign, so the document writes {cur.code} instead.</p> : null}
              {k.tax ? <>
                <SelectInput label="Tax" value={doc.taxMode} options={TAX_OPTIONS} onChange={(v) => patch({ taxMode: v, taxLabel: v.startsWith('gst') ? 'GST' : doc.taxLabel })} wide />
                {doc.taxMode === 'single' ? <TextInput label="Tax name" value={doc.taxLabel} onChange={(v) => patch({ taxLabel: v })} max={16} placeholder="VAT" /> : null}
                {doc.taxMode !== 'none' ? <Segmented label="Round the tax" value={doc.rounding} onChange={(v: Rounding) => patch({ rounding: v })} options={[['line', 'On each line'], ['total', 'On the total']]} /> : null}
              </> : null}
              {bill ? null : <>
                <Segmented label="Discounts are" value={doc.discountType} onChange={(v: DiscountType) => patch({ discountType: v })} options={[['percent', 'A percentage'], ['amount', 'An amount']]} />
                <TextInput label="Shipping" mode="decimal" value={doc.shipping} onChange={(v) => patch({ shipping: v })} placeholder="0" max={20} hint="Added after tax. To tax it, add it as a line." />
              </>}
              {doc.kind === 'invoice' || doc.kind === 'proforma' || bill ? (
                <TextInput label={doc.kind === 'proforma' ? 'Advance paid' : 'Amount paid'} mode="decimal" value={doc.paid} onChange={(v) => patch({ paid: v })} placeholder="0" max={20} />
              ) : null}
              <Toggle label="Round the total to a whole number" checked={doc.roundTotal} onChange={(v) => patch({ roundTotal: v })} hint="The difference shows as its own line." />
            </div>
          </Card>
        ) : null}

        <Card title={doc.kind === 'packing' ? 'Notes' : 'Notes and terms'}>
          <div className="bd-grid">
            {doc.kind === 'credit' ? <AreaInput label="Reason for the credit" value={doc.reason} onChange={(v) => patch({ reason: v })} rows={2} placeholder="Returned goods, a pricing error, a discount given later" /> : null}
            <AreaInput label="Notes" value={doc.notes} onChange={(v) => patch({ notes: v })} rows={2} />
            {doc.kind !== 'packing' && doc.kind !== 'receipt' && !bill ? <AreaInput label={doc.kind === 'po' ? 'Terms and conditions' : 'Terms'} value={doc.terms} onChange={(v) => patch({ terms: v })} rows={2} /> : null}
            {doc.kind !== 'packing' && doc.kind !== 'receipt' ? (
              <AreaInput label={doc.kind === 'po' ? 'Billing instructions' : doc.kind === 'credit' ? 'Refund details' : 'Payment details'} value={doc.payment} onChange={(v) => patch({ payment: v })} rows={3}
                placeholder={doc.kind === 'po' ? 'Where to send the invoice' : 'Bank name, account number, IFSC or SWIFT, UPI ID'} />
            ) : null}
          </div>
        </Card>

        <Card title="Page">
          <div className="bd-grid">
            <Segmented label="Paper size" value={doc.page} onChange={(v) => patch({ page: v })} options={PAGE_OPTIONS} wide />
            <SelectInput label="Date style" value={doc.dateStyle} options={DATE_OPTIONS} onChange={(v) => patch({ dateStyle: v })} />
            {prices ? null : <SelectInput label="Number style" value={doc.numberStyle} options={NUMBER_OPTIONS} onChange={(v) => patch({ numberStyle: v })} />}
            <ColourInput value={doc.accent} onChange={(v) => patch({ accent: v })} />
          </div>
        </Card>
      </div>

      <aside className="bd-side" aria-label="Preview and download">
        <ActionBar onDownload={download} onPrint={print} busy={busy} status={status} />
        {error ? <Alert tone="danger" title="Could not make the PDF">{error}</Alert> : null}
        {missing.length ? <Alert tone="info" title="Some characters will show as ?">The PDF font covers Western European letters only. These characters are replaced: {missing.join(' ')}</Alert> : null}
        <Preview sheet={sheet} paperRef={paper} />
        <p className="bd-hint">Long lists continue on more pages in the PDF, with the table header repeated.</p>
      </aside>
    </div>
  );
}

export function Num({ id, label, aria, value, onChange, bad, placeholder }: { id: string; label: string; aria: string; value: string; onChange: (v: string) => void; bad?: boolean; placeholder?: string }) {
  return (
    <div className="field">
      <label className="bd-line__label" htmlFor={id}>{label}</label>
      <input id={id} className="textfield bd-num" inputMode="decimal" value={value} maxLength={20} placeholder={placeholder} aria-label={aria} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function ColourInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="field">
      <label className="field__label" htmlFor="bd-accent">Accent colour</label>
      <div className="bd-colour">
        <input id="bd-accent" type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#3d3553'} onChange={(e) => onChange(e.target.value)} />
        <span className="bd-hint">{value}</span>
      </div>
    </div>
  );
}
