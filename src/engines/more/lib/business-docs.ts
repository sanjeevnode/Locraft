// Business documents (invoices, quotes, receipts, orders, expense reports): the model, the money maths, number
// and date formatting, amounts in words, and the "sheet" that both the live preview and the PDF are drawn from.
// Pure functions only, so the unit tests can check every figure. Money is kept in whole minor units (cents, paise).

export type DocKind = 'invoice' | 'quote' | 'proforma' | 'receipt' | 'credit' | 'po' | 'packing' | 'bill';
export type TaxMode = 'none' | 'single' | 'gst-intra' | 'gst-inter';
export type Rounding = 'line' | 'total';
export type DiscountType = 'percent' | 'amount';
export type PageSize = 'a4' | 'letter' | 'a5';
export type NumberStyle = 'en' | 'in' | 'eu' | 'fr' | 'ch';
export type DateStyle = 'd-mon-y' | 'mon-d-y' | 'dd/mm/yyyy' | 'mm/dd/yyyy' | 'iso';

export interface Party { name: string; address: string; email: string; phone: string; taxId: string }
export interface Line { id: string; description: string; qty: string; unit: string; rate: string; tax: string; discount: string }
export interface Logo { dataUrl: string; kind: 'png' | 'jpg'; w: number; h: number }

export interface BizDoc {
  kind: DocKind;
  title: string;
  number: string;
  /** Issue date, and the second date: due date, valid until or delivery date. */
  date: string;
  due: string;
  /** Original invoice (credit note) or order number (packing slip), with its date. */
  ref: string;
  refDate: string;
  from: Party;
  to: Party;
  shipTo: Party;
  useShipTo: boolean;
  logo: Logo | null;
  currency: string;
  numberStyle: NumberStyle;
  dateStyle: DateStyle;
  useCode: boolean;
  taxMode: TaxMode;
  taxLabel: string;
  rounding: Rounding;
  discountType: DiscountType;
  shipping: string;
  roundTotal: boolean;
  paid: string;
  lines: Line[];
  notes: string;
  terms: string;
  payment: string;
  /** Receipts: how it was paid and the payment's reference. */
  method: string;
  reference: string;
  /** Credit notes: why the credit is given. */
  reason: string;
  accent: string;
  page: PageSize;
}

export interface Expense { id: string; date: string; category: string; description: string; amount: string; paidBy: string }
export interface ExpenseDoc {
  title: string;
  number: string;
  from: Party;
  logo: Logo | null;
  employee: string;
  employeeId: string;
  department: string;
  approver: string;
  start: string;
  end: string;
  purpose: string;
  currency: string;
  numberStyle: NumberStyle;
  dateStyle: DateStyle;
  useCode: boolean;
  advance: string;
  rows: Expense[];
  notes: string;
  accent: string;
  page: PageSize;
}

// ---------- currencies ----------

export interface Currency {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  style: NumberStyle;
  /** Lakh and crore in words (and in digit groups, through the 'in' style). */
  indian?: boolean;
  major: [string, string];
  minor: [string, string];
}

export const CURRENCIES: Currency[] = [
  { code: 'INR', name: 'Indian rupee', symbol: '₹', decimals: 2, style: 'in', indian: true, major: ['rupee', 'rupees'], minor: ['paisa', 'paise'] },
  { code: 'USD', name: 'US dollar', symbol: '$', decimals: 2, style: 'en', major: ['US dollar', 'US dollars'], minor: ['cent', 'cents'] },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, style: 'eu', major: ['euro', 'euros'], minor: ['cent', 'cents'] },
  { code: 'GBP', name: 'Pound sterling', symbol: '£', decimals: 2, style: 'en', major: ['pound', 'pounds'], minor: ['penny', 'pence'] },
  { code: 'AED', name: 'UAE dirham', symbol: 'AED', decimals: 2, style: 'en', major: ['UAE dirham', 'UAE dirhams'], minor: ['fils', 'fils'] },
  { code: 'SAR', name: 'Saudi riyal', symbol: 'SAR', decimals: 2, style: 'en', major: ['Saudi riyal', 'Saudi riyals'], minor: ['halala', 'halalas'] },
  { code: 'CAD', name: 'Canadian dollar', symbol: 'CA$', decimals: 2, style: 'en', major: ['Canadian dollar', 'Canadian dollars'], minor: ['cent', 'cents'] },
  { code: 'AUD', name: 'Australian dollar', symbol: 'A$', decimals: 2, style: 'en', major: ['Australian dollar', 'Australian dollars'], minor: ['cent', 'cents'] },
  { code: 'NZD', name: 'New Zealand dollar', symbol: 'NZ$', decimals: 2, style: 'en', major: ['New Zealand dollar', 'New Zealand dollars'], minor: ['cent', 'cents'] },
  { code: 'SGD', name: 'Singapore dollar', symbol: 'S$', decimals: 2, style: 'en', major: ['Singapore dollar', 'Singapore dollars'], minor: ['cent', 'cents'] },
  { code: 'HKD', name: 'Hong Kong dollar', symbol: 'HK$', decimals: 2, style: 'en', major: ['Hong Kong dollar', 'Hong Kong dollars'], minor: ['cent', 'cents'] },
  { code: 'JPY', name: 'Japanese yen', symbol: '¥', decimals: 0, style: 'en', major: ['yen', 'yen'], minor: ['', ''] },
  { code: 'CNY', name: 'Chinese yuan', symbol: 'CN¥', decimals: 2, style: 'en', major: ['yuan', 'yuan'], minor: ['fen', 'fen'] },
  { code: 'CHF', name: 'Swiss franc', symbol: 'CHF', decimals: 2, style: 'ch', major: ['Swiss franc', 'Swiss francs'], minor: ['centime', 'centimes'] },
  { code: 'SEK', name: 'Swedish krona', symbol: 'kr', decimals: 2, style: 'fr', major: ['krona', 'kronor'], minor: ['öre', 'öre'] },
  { code: 'ZAR', name: 'South African rand', symbol: 'R', decimals: 2, style: 'en', major: ['rand', 'rand'], minor: ['cent', 'cents'] },
  { code: 'NGN', name: 'Nigerian naira', symbol: '₦', decimals: 2, style: 'en', major: ['naira', 'naira'], minor: ['kobo', 'kobo'] },
  { code: 'KES', name: 'Kenyan shilling', symbol: 'KSh', decimals: 2, style: 'en', major: ['Kenyan shilling', 'Kenyan shillings'], minor: ['cent', 'cents'] },
  { code: 'PKR', name: 'Pakistani rupee', symbol: 'Rs', decimals: 2, style: 'in', indian: true, major: ['Pakistani rupee', 'Pakistani rupees'], minor: ['paisa', 'paise'] },
  { code: 'BDT', name: 'Bangladeshi taka', symbol: '৳', decimals: 2, style: 'in', indian: true, major: ['taka', 'taka'], minor: ['poisha', 'poisha'] },
  { code: 'NPR', name: 'Nepalese rupee', symbol: 'Rs', decimals: 2, style: 'in', indian: true, major: ['Nepalese rupee', 'Nepalese rupees'], minor: ['paisa', 'paisa'] },
  { code: 'LKR', name: 'Sri Lankan rupee', symbol: 'Rs', decimals: 2, style: 'en', major: ['Sri Lankan rupee', 'Sri Lankan rupees'], minor: ['cent', 'cents'] },
  { code: 'MYR', name: 'Malaysian ringgit', symbol: 'RM', decimals: 2, style: 'en', major: ['ringgit', 'ringgit'], minor: ['sen', 'sen'] },
  { code: 'PHP', name: 'Philippine peso', symbol: '₱', decimals: 2, style: 'en', major: ['Philippine peso', 'Philippine pesos'], minor: ['centavo', 'centavos'] },
  { code: 'BRL', name: 'Brazilian real', symbol: 'R$', decimals: 2, style: 'eu', major: ['real', 'reais'], minor: ['centavo', 'centavos'] },
  { code: 'MXN', name: 'Mexican peso', symbol: 'MX$', decimals: 2, style: 'en', major: ['Mexican peso', 'Mexican pesos'], minor: ['centavo', 'centavos'] },
];
export const currencyByCode = (code: string): Currency => CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[1];

export const NUMBER_STYLES: [NumberStyle, string][] = [
  ['en', '1,234,567.89'], ['in', '12,34,567.89'], ['eu', '1.234.567,89'], ['fr', '1 234 567,89'], ['ch', "1'234'567.89"],
];
export const DATE_STYLES: [DateStyle, string][] = [
  ['d-mon-y', '10 Dec 2026'], ['mon-d-y', 'Dec 10, 2026'], ['dd/mm/yyyy', '10/12/2026'], ['mm/dd/yyyy', '12/10/2026'], ['iso', '2026-12-10'],
];

// ---------- the PDF font's characters ----------

// The PDF uses Helvetica, which covers WinAnsi: printable ASCII, Latin-1 and these extra characters.
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
export function canDraw(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.has(ch) || ch === '\n';
}
/** Text the PDF font can draw. Accents that are not in it are dropped, other characters become "?". */
export function pdfSafe(text: string, replaced?: Set<string>): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    if (canDraw(ch)) { out += ch; continue; }
    if (ch === '\t') { out += ' '; continue; }
    if (ch === '\r') continue;
    const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (plain && [...plain].every(canDraw)) { out += plain; continue; }
    if (ch === '₹') { out += 'INR '; continue; }
    replaced?.add(ch);
    out += '?';
  }
  return out;
}

/** The currency's sign, or its code when the PDF font has no such sign (₹ becomes INR). */
export function currencySign(cur: Currency, useCode: boolean): string {
  return useCode || ![...cur.symbol].every(canDraw) ? cur.code : cur.symbol;
}

// ---------- numbers ----------

/** Rounds half away from zero, without float surprises (1.005 × 100 is 100.49999…). */
export function roundHalf(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const r = Math.round(Number(Math.abs(x).toPrecision(15)));
  return x < 0 ? -r : r;
}

/** Reads a typed amount: "1,234.50", "1.234,50" (with a decimal comma style), "12 %" or "". Null when it is not a number. */
export function parseAmount(raw: string, decimalComma = false): number | null {
  const typed = String(raw ?? '').trim();
  if (!typed) return 0;
  // A currency sign or code in front (₹, $, Rs, USD) is allowed; anything else is not a number.
  let t = typed.replace(/[\s'_%]/g, '').replace(/^[^\d.,+-]{1,4}/, '');
  if (!t) return null;
  // With a decimal comma, a dot groups thousands (1.234,50); a lone dot that is not grouping (12.5) is a decimal point.
  if (decimalComma) t = t.includes(',') || /^[+-]?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t;
  else if (/^\d+,\d{1,2}$/.test(t) && !t.includes('.')) t = t.replace(',', '.');
  else t = t.replace(/,/g, '');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Number(t);
}
export const usesDecimalComma = (s: NumberStyle) => s === 'eu' || s === 'fr';

function groupInt(digits: string, style: NumberStyle): string {
  const sep = style === 'eu' ? '.' : style === 'fr' ? ' ' : style === 'ch' ? "'" : ',';
  if (style === 'in') {
    if (digits.length <= 3) return digits;
    const last = digits.slice(-3);
    const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, sep);
    return `${rest}${sep}${last}`;
  }
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/** Minor units as a grouped number: 12345678 with 2 decimals in the 'in' style is 1,23,456.78. */
export function formatMinor(minor: number, decimals: number, style: NumberStyle): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const f = 10 ** decimals;
  const int = groupInt(String(Math.floor(abs / f)), style);
  const frac = decimals ? (usesDecimalComma(style) ? ',' : '.') + String(abs % f).padStart(decimals, '0') : '';
  return `${neg ? '-' : ''}${int}${frac}`;
}

/** A money amount with its sign: $1,234.50, INR 1,23,456.00, 1.234,50 €, CHF 1'234.50. */
export function formatMoney(minor: number, cur: Currency, style: NumberStyle, useCode = false): string {
  const sign = currencySign(cur, useCode);
  const num = formatMinor(Math.abs(minor), cur.decimals, style);
  const neg = minor < 0 ? '-' : '';
  if (usesDecimalComma(style)) return `${neg}${num} ${sign}`;
  return /[A-Za-z]$/.test(sign) ? `${neg}${sign} ${num}` : `${neg}${sign}${num}`;
}

/** A quantity or rate as typed, up to 4 decimals, grouped in the chosen style. */
export function formatQty(n: number, style: NumberStyle): string {
  const neg = n < 0;
  const [i, d = ''] = String(Number(Math.abs(n).toFixed(4))).split('.');
  return `${neg ? '-' : ''}${groupInt(i, style)}${d ? (usesDecimalComma(style) ? ',' : '.') + d : ''}`;
}
/** A percentage such as 18, 2.5 or 0.25, without trailing zeros. */
export const formatRate = (r: number) => String(Number(r.toFixed(4)));

// ---------- dates ----------

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatDate(iso: string, style: DateStyle): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return iso ?? '';
  const [, y, mo, d] = m;
  if (style === 'iso') return iso;
  if (style === 'dd/mm/yyyy') return `${d}/${mo}/${y}`;
  if (style === 'mm/dd/yyyy') return `${mo}/${d}/${y}`;
  const name = MON[Number(mo) - 1] ?? mo;
  return style === 'mon-d-y' ? `${name} ${Number(d)}, ${y}` : `${Number(d)} ${name} ${y}`;
}
export function addDays(iso: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const t = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return t.toISOString().slice(0, 10);
}
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// ---------- amounts in words ----------

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function below100(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}
function intlWords(n: number): string {
  if (n === 0) return 'zero';
  const scales = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];
  const parts: string[] = [];
  let i = 0;
  while (n > 0 && i < scales.length) {
    const chunk = n % 1000;
    if (chunk) parts.unshift(below1000(chunk) + (scales[i] ? ` ${scales[i]}` : ''));
    n = Math.floor(n / 1000);
    i++;
  }
  return parts.join(' ');
}
/** Indian system: thousand, lakh (1,00,000) and crore (1,00,00,000); above that the crores are counted the same way. */
function indianWords(n: number): string {
  if (n === 0) return 'zero';
  const crore = Math.floor(n / 10_000_000), rest = n % 10_000_000;
  const parts: string[] = [];
  if (crore) parts.push(`${indianWords(crore)} crore`);
  const lakh = Math.floor(rest / 100_000), thousand = Math.floor((rest % 100_000) / 1000), low = rest % 1000;
  if (lakh) parts.push(`${below100(lakh)} lakh`);
  if (thousand) parts.push(`${below100(thousand)} thousand`);
  if (low) parts.push(below1000(low));
  return parts.join(' ');
}
export const numberWords = (n: number, indian = false) => (indian ? indianWords(n) : intlWords(n));

/** "One lakh twenty-three thousand four hundred fifty-six rupees and seventy-eight paise only". */
export function amountInWords(minor: number, cur: Currency): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.round(minor));
  const f = 10 ** cur.decimals;
  const major = Math.floor(abs / f), frac = abs % f;
  let text = `${numberWords(major, cur.indian)} ${major === 1 ? cur.major[0] : cur.major[1]}`;
  if (frac && cur.decimals) text += ` and ${numberWords(frac, cur.indian)} ${frac === 1 ? cur.minor[0] : cur.minor[1]}`;
  if (cur.indian) text += ' only';
  text = (neg ? 'minus ' : '') + text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------- totals ----------

export interface LineCalc {
  qty: number; rate: number; taxRate: number; discountInput: number;
  /** Minor units. */
  gross: number; discount: number; net: number; tax: number;
  empty: boolean;
  bad: string[];
}
export interface TaxRow { label: string; rate: number; base: number; amount: number }
export interface Totals {
  lines: LineCalc[];
  gross: number; discount: number; net: number;
  taxes: TaxRow[]; tax: number;
  shipping: number; rounding: number; total: number;
  paid: number; balance: number;
  quantity: number;
  problems: string[];
}

/** The largest line or expense amount in minor units (50 billion with 2 decimals): 500 of them, taxed, stay exact. */
export const MAX_LINE_MINOR = 5e12;

export interface TotalsInput {
  lines: Pick<Line, 'description' | 'qty' | 'rate' | 'tax' | 'discount'>[];
  currency: string;
  numberStyle?: NumberStyle;
  taxMode: TaxMode;
  taxLabel?: string;
  rounding: Rounding;
  discountType: DiscountType;
  shipping?: string;
  roundTotal?: boolean;
  paid?: string;
}

/**
 * Line amount = quantity × rate, rounded to the currency's minor unit; the line discount comes off that; tax is
 * worked out on what is left (a discount always comes before tax). Tax is rounded on each line, or once per rate
 * on the total. Shipping is added after tax. The total can be rounded to a whole unit, shown as its own line.
 */
export function computeTotals(d: TotalsInput): Totals {
  const cur = currencyByCode(d.currency);
  const f = 10 ** cur.decimals;
  const comma = usesDecimalComma(d.numberStyle ?? 'en');
  const problems: string[] = [];
  const taxed = d.taxMode !== 'none';
  const half = d.taxMode === 'gst-intra';
  const lines: LineCalc[] = d.lines.map((l, i) => {
    const bad: string[] = [];
    const read = (v: string, what: string, fallback: number) => {
      const n = parseAmount(v, comma);
      if (n === null) { bad.push(what); return fallback; }
      return n;
    };
    const empty = !l.description.trim() && !String(l.rate).trim() && !String(l.qty).trim();
    const qty = String(l.qty).trim() === '' ? (String(l.rate).trim() ? 1 : 0) : read(l.qty, 'quantity', 0);
    const rate = read(l.rate, 'rate', 0);
    let taxRate = taxed ? read(l.tax, 'tax', 0) : 0;
    if (taxRate < 0 || taxRate > 100) { bad.push('tax'); taxRate = 0; }
    let discountInput = read(l.discount, 'discount', 0);
    if (discountInput < 0) { bad.push('discount'); discountInput = 0; }
    let gross = roundHalf(qty * rate * f);
    // Past this, sums of 500 lines would lose whole units in floating point; such a line is flagged, not guessed.
    if (Math.abs(gross) > MAX_LINE_MINOR) { bad.push('size'); gross = 0; }
    let discount = d.discountType === 'percent' ? roundHalf((gross * Math.min(discountInput, 100)) / 100) : roundHalf(discountInput * f);
    if (d.discountType === 'percent' && discountInput > 100) bad.push('discount');
    if (gross >= 0 && discount > gross) { discount = gross; bad.push('discount'); }
    const net = gross - discount;
    let tax = 0;
    if (taxRate) tax = half ? 2 * roundHalf((net * taxRate) / 200) : roundHalf((net * taxRate) / 100);
    if (bad.includes('size')) problems.push(`Line ${i + 1}: the amount is too large to work out exactly.`);
    const others = [...new Set(bad.filter((b) => b !== 'size'))];
    if (others.length) problems.push(`Line ${i + 1}: check the ${others.join(' and ')}.`);
    return { qty, rate, taxRate, discountInput, gross, discount, net, tax, empty, bad };
  });

  const byRate = new Map<number, { base: number; tax: number }>();
  for (const l of lines) {
    if (!l.taxRate) continue;
    const g = byRate.get(l.taxRate) ?? { base: 0, tax: 0 };
    g.base += l.net; g.tax += l.tax;
    byRate.set(l.taxRate, g);
  }
  const label = (d.taxLabel ?? '').trim() || 'Tax';
  const taxes: TaxRow[] = [];
  for (const [rate, g] of [...byRate].sort((a, b) => a[0] - b[0])) {
    if (half) {
      const part = d.rounding === 'line' ? g.tax / 2 : roundHalf((g.base * rate) / 200);
      taxes.push({ label: `CGST ${formatRate(rate / 2)}%`, rate: rate / 2, base: g.base, amount: part });
      taxes.push({ label: `SGST ${formatRate(rate / 2)}%`, rate: rate / 2, base: g.base, amount: part });
    } else {
      const amount = d.rounding === 'line' ? g.tax : roundHalf((g.base * rate) / 100);
      taxes.push({ label: `${d.taxMode === 'gst-inter' ? 'IGST' : label} ${formatRate(rate)}%`, rate, base: g.base, amount });
    }
  }
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const gross = sum(lines.map((l) => l.gross));
  const discount = sum(lines.map((l) => l.discount));
  const net = gross - discount;
  const tax = sum(taxes.map((t) => t.amount));
  const ship = parseAmount(d.shipping ?? '', comma);
  const shipBig = ship !== null && Math.abs(ship * f) > MAX_LINE_MINOR;
  if (ship === null || shipBig) problems.push('Check the shipping amount.');
  const shipping = shipBig ? 0 : roundHalf((ship ?? 0) * f);
  const before = net + tax + shipping;
  const rounding = d.roundTotal ? roundHalf(before / f) * f - before : 0;
  const total = before + rounding;
  const paidN = parseAmount(d.paid ?? '', comma);
  const paidBig = paidN !== null && Math.abs(paidN * f) > MAX_LINE_MINOR;
  if (paidN === null || paidBig) problems.push('Check the amount paid.');
  const paid = paidBig ? 0 : roundHalf((paidN ?? 0) * f);
  const quantity = sum(lines.filter((l) => !l.empty).map((l) => l.qty));
  return { lines, gross, discount, net, taxes, tax, shipping, rounding, total, paid, balance: total - paid, quantity, problems };
}

// ---------- expense reports ----------

export interface ExpenseTotals {
  amounts: number[];
  total: number;
  byCategory: [string, number][];
  employee: number;
  company: number;
  advance: number;
  reimburse: number;
  problems: string[];
}
export const PAID_BY_COMPANY = /company|corporate|card/i;
export function computeExpenses(d: Pick<ExpenseDoc, 'rows' | 'currency' | 'numberStyle' | 'advance'>): ExpenseTotals {
  const cur = currencyByCode(d.currency);
  const f = 10 ** cur.decimals;
  const comma = usesDecimalComma(d.numberStyle);
  const problems: string[] = [];
  const cats = new Map<string, number>();
  const names = new Map<string, string>();
  let employee = 0, company = 0;
  const amounts = d.rows.map((r, i) => {
    const n = parseAmount(r.amount, comma);
    if (n === null) { problems.push(`Row ${i + 1}: check the amount.`); return 0; }
    const m = roundHalf(n * f);
    if (Math.abs(m) > MAX_LINE_MINOR) { problems.push(`Row ${i + 1}: the amount is too large to work out exactly.`); return 0; }
    // "Travel" and "travel " are one category, named as first written.
    const typed = r.category.trim().replace(/\s+/g, ' ') || 'Other';
    const key = typed.toLowerCase();
    if (!names.has(key)) names.set(key, typed);
    cats.set(names.get(key)!, (cats.get(names.get(key)!) ?? 0) + m);
    if (PAID_BY_COMPANY.test(r.paidBy)) company += m; else employee += m;
    return m;
  });
  const adv = parseAmount(d.advance, comma);
  const advBig = adv !== null && Math.abs(adv * f) > MAX_LINE_MINOR;
  if (adv === null || advBig) problems.push('Check the advance.');
  const advance = advBig ? 0 : roundHalf((adv ?? 0) * f);
  const total = amounts.reduce((a, b) => a + b, 0);
  const byCategory = [...cats].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { amounts, total, byCategory, employee, company, advance, reimburse: employee - advance, problems };
}

/** Rows for a CSV or spreadsheet: a header, then one row per expense with the amount as a plain number. */
export function expenseTable(d: ExpenseDoc): { head: string[]; rows: (string | number)[][] } {
  const cur = currencyByCode(d.currency);
  const t = computeExpenses(d);
  const f = 10 ** cur.decimals;
  return {
    head: ['Date', 'Category', 'Description', 'Paid by', `Amount (${cur.code})`],
    rows: d.rows.map((r, i) => [r.date, r.category.trim() || 'Other', r.description, r.paidBy, t.amounts[i] / f]),
  };
}

export function csvCell(v: string | number): string {
  const s = String(v);
  // A leading = + - @ would run as a formula in a spreadsheet, so it is quoted with an apostrophe.
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === 'string' ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export function expenseCsv(d: ExpenseDoc): string {
  const { head, rows } = expenseTable(d);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// ---------- time entries ----------

export interface TimeEntry { id: string; date: string; description: string; hours: string; rate: string }
export type TimeGrouping = 'task' | 'day' | 'entry';

/** Hours as typed: 1.5, 1,5, 1:30, 1h 30m, 90m. Null when it cannot be read. */
export function parseHours(raw: string): number | null {
  const t = String(raw ?? '').trim().toLowerCase();
  if (!t) return 0;
  let m = /^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/.exec(t);
  if (m) return Number(m[1]) + Number(m[2]) / 60 + Number(m[3] ?? 0) / 3600;
  m = /^(?:(\d+(?:[.,]\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:[.,]\d+)?)\s*m(?:in(?:ute)?s?)?)?$/.exec(t);
  if (m && (m[1] || m[2])) return Number((m[1] ?? '0').replace(',', '.')) + Number((m[2] ?? '0').replace(',', '.')) / 60;
  if (/^\d+([.,]\d+)?$/.test(t)) return Number(t.replace(',', '.'));
  return null;
}

/** A small CSV reader: quoted fields, doubled quotes, commas, semicolons or tabs. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const delim = (first.match(/\t/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? '\t'
    : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

/** Reads a date written as 2026-12-10, 10/12/2026 (day first unless `monthFirst`) or 10 Dec 2026. */
export function readDate(raw: string, monthFirst = false): string | null {
  const t = raw.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  const ok = (y: number, mo: number, d: number) => {
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  };
  if (m) return ok(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(t);
  if (m) {
    const y = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
    return monthFirst ? ok(y, Number(m[1]), Number(m[2])) : ok(y, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(t);
  if (m) { const mo = MON.findIndex((x) => x.toLowerCase() === m![2].toLowerCase()); return mo < 0 ? null : ok(Number(m[3]), mo + 1, Number(m[1])); }
  m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(t);
  if (m) { const mo = MON.findIndex((x) => x.toLowerCase() === m![1].toLowerCase()); return mo < 0 ? null : ok(Number(m[3]), mo + 1, Number(m[2])); }
  return null;
}

export interface CsvTimeResult { entries: Omit<TimeEntry, 'id'>[]; skipped: number; problems: string[] }
/**
 * Time entries from pasted CSV. A header row names the columns (date, description or task, hours or duration,
 * rate); without one the order is date, description, hours, rate.
 */
export function timeEntriesFromCsv(text: string, monthFirst = false): CsvTimeResult {
  const rows = parseCsv(text);
  const problems: string[] = [];
  if (!rows.length) return { entries: [], skipped: 0, problems: ['There are no rows to read.'] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const find = (re: RegExp) => head.findIndex((h) => re.test(h));
  let col = { date: find(/^date|day/), desc: find(/desc|task|project|activity|work|item|note/), hours: find(/hour|duration|time|hrs|qty|quantity/), rate: find(/rate|price|per hour/) };
  const hasHeader = col.date >= 0 || col.desc >= 0 || col.hours >= 0;
  if (!hasHeader) col = { date: 0, desc: 1, hours: 2, rate: 3 };
  const body = hasHeader ? rows.slice(1) : rows;
  const entries: Omit<TimeEntry, 'id'>[] = [];
  let skipped = 0;
  body.forEach((r, i) => {
    const cell = (k: number) => (k >= 0 ? (r[k] ?? '').trim() : '');
    const hours = parseHours(cell(col.hours));
    const date = cell(col.date) ? readDate(cell(col.date), monthFirst) : '';
    if (hours === null || hours <= 0 || date === null) {
      skipped++;
      if (problems.length < 5) problems.push(`Row ${i + (hasHeader ? 2 : 1)}: ${hours === null || hours <= 0 ? 'the hours could not be read' : 'the date could not be read'}.`);
      return;
    }
    const rate = cell(col.rate).replace(/^[^\d.,-]+/, '');
    entries.push({ date: date ?? '', description: cell(col.desc), hours: String(Number(hours.toFixed(4))), rate });
  });
  return { entries, skipped, problems };
}

export interface TimeLine { description: string; qty: number; rate: number; entries: number }
/**
 * Groups time entries into invoice lines: by task (the same description and rate), by day (one line per date and
 * rate, naming the tasks), or one line per entry. A missing rate uses `defaultRate`.
 */
export function groupTime(entries: Omit<TimeEntry, 'id'>[], by: TimeGrouping, defaultRate: number, dateStyle: DateStyle = 'd-mon-y', decimalComma = false): { lines: TimeLine[]; hours: number; bad: number } {
  const groups = new Map<string, TimeLine & { tasks: string[]; date: string }>();
  let hours = 0, bad = 0, n = 0;
  for (const e of entries) {
    const h = parseHours(e.hours);
    const rateRaw = parseAmount(e.rate, decimalComma);
    if (h === null || h <= 0 || rateRaw === null) { bad++; continue; }
    const rate = String(e.rate).trim() ? rateRaw : defaultRate;
    const task = e.description.trim() || 'Work';
    hours += h;
    const key = by === 'task' ? `${task.toLowerCase()}|${rate}` : by === 'day' ? `${e.date}|${rate}` : String(n++);
    const g = groups.get(key) ?? { description: '', qty: 0, rate, entries: 0, tasks: [], date: e.date };
    g.qty += h; g.entries++;
    if (!g.tasks.some((t) => t.toLowerCase() === task.toLowerCase())) g.tasks.push(task);
    groups.set(key, g);
  }
  const lines: TimeLine[] = [...groups.values()].map((g) => {
    const when = g.date ? formatDate(g.date, dateStyle) : '';
    const description = by === 'task' ? g.tasks[0]
      : by === 'day' ? `${when || 'No date'}: ${g.tasks.join(', ')}`
        : when ? `${when}: ${g.tasks[0]}` : g.tasks[0];
    return { description, qty: Number(g.qty.toFixed(4)), rate: g.rate, entries: g.entries };
  });
  if (by === 'day') lines.sort((a, b) => a.description.localeCompare(b.description));
  return { lines, hours: Number(hours.toFixed(4)), bad };
}

// ---------- the documents ----------

export interface KindInfo {
  title: string;
  prefix: string;
  /** Label of the second date, and how many days after the issue date it starts. */
  due?: [string, number];
  toLabel: string;
  shipTo: 'off' | 'option' | 'on';
  prices: boolean;
  tax: boolean;
  totalLabel: string;
  file: string;
}
export const KINDS: Record<DocKind, KindInfo> = {
  invoice: { title: 'Invoice', prefix: 'INV-', due: ['Due date', 14], toLabel: 'Bill to', shipTo: 'option', prices: true, tax: true, totalLabel: 'Total', file: 'invoice' },
  quote: { title: 'Quote', prefix: 'QUO-', due: ['Valid until', 30], toLabel: 'Prepared for', shipTo: 'off', prices: true, tax: true, totalLabel: 'Total', file: 'quote' },
  proforma: { title: 'Proforma invoice', prefix: 'PI-', due: ['Valid until', 15], toLabel: 'Bill to', shipTo: 'option', prices: true, tax: true, totalLabel: 'Total', file: 'proforma-invoice' },
  receipt: { title: 'Receipt', prefix: 'REC-', toLabel: 'Received from', shipTo: 'off', prices: true, tax: true, totalLabel: 'Amount received', file: 'receipt' },
  credit: { title: 'Credit note', prefix: 'CN-', toLabel: 'Credit to', shipTo: 'off', prices: true, tax: true, totalLabel: 'Total credit', file: 'credit-note' },
  po: { title: 'Purchase order', prefix: 'PO-', due: ['Delivery date', 14], toLabel: 'Supplier', shipTo: 'on', prices: true, tax: true, totalLabel: 'Total', file: 'purchase-order' },
  packing: { title: 'Packing slip', prefix: 'PS-', toLabel: 'Customer', shipTo: 'on', prices: false, tax: false, totalLabel: 'Total quantity', file: 'packing-slip' },
  bill: { title: 'Bill', prefix: 'B-', toLabel: 'Customer', shipTo: 'off', prices: true, tax: false, totalLabel: 'Total', file: 'bill' },
};

export const emptyParty = (): Party => ({ name: '', address: '', email: '', phone: '', taxId: '' });
let seq = 0;
export const newId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;
export const emptyLine = (): Line => ({ id: newId(), description: '', qty: '1', unit: '', rate: '', tax: '', discount: '' });

export interface Region { currency: string; taxMode: TaxMode; taxLabel: string; dateStyle: DateStyle; page: PageSize }
/** Sensible starting settings from the browser's language, such as en-IN or de-DE. */
export function regionDefaults(locale = 'en-US'): Region {
  const region = (/-([A-Z]{2})\b/.exec(locale)?.[1] ?? '').toUpperCase();
  const lang = locale.slice(0, 2).toLowerCase();
  const euro = ['DE', 'FR', 'ES', 'IT', 'NL', 'BE', 'AT', 'IE', 'PT', 'FI', 'GR', 'LU', 'SK', 'SI', 'EE', 'LV', 'LT', 'MT', 'CY', 'HR'];
  if (region === 'IN') return { currency: 'INR', taxMode: 'gst-intra', taxLabel: 'GST', dateStyle: 'd-mon-y', page: 'a4' };
  if (region === 'US') return { currency: 'USD', taxMode: 'single', taxLabel: 'Sales tax', dateStyle: 'mon-d-y', page: 'letter' };
  if (region === 'CA') return { currency: 'CAD', taxMode: 'single', taxLabel: 'Tax', dateStyle: 'mon-d-y', page: 'letter' };
  if (region === 'GB') return { currency: 'GBP', taxMode: 'single', taxLabel: 'VAT', dateStyle: 'd-mon-y', page: 'a4' };
  if (region === 'AE') return { currency: 'AED', taxMode: 'single', taxLabel: 'VAT', dateStyle: 'd-mon-y', page: 'a4' };
  if (region === 'AU') return { currency: 'AUD', taxMode: 'single', taxLabel: 'GST', dateStyle: 'd-mon-y', page: 'a4' };
  if (euro.includes(region) || (!region && ['de', 'fr', 'es', 'it', 'nl', 'pt', 'fi'].includes(lang))) return { currency: 'EUR', taxMode: 'single', taxLabel: 'VAT', dateStyle: 'd-mon-y', page: 'a4' };
  const known = CURRENCIES.find((c) => c.code.slice(0, 2) === region);
  if (known) return { currency: known.code, taxMode: 'single', taxLabel: 'Tax', dateStyle: 'd-mon-y', page: 'a4' };
  return { currency: 'USD', taxMode: 'single', taxLabel: 'Tax', dateStyle: 'mon-d-y', page: region ? 'a4' : 'letter' };
}

export function newDoc(kind: DocKind, today = todayIso(), region: Region = regionDefaults()): BizDoc {
  const k = KINDS[kind];
  const cur = currencyByCode(region.currency);
  return {
    kind, title: k.title, number: `${k.prefix}0001`, date: today, due: k.due ? addDays(today, k.due[1]) : '',
    ref: '', refDate: '', from: emptyParty(), to: emptyParty(), shipTo: emptyParty(), useShipTo: k.shipTo === 'on',
    logo: null, currency: cur.code, numberStyle: cur.style, dateStyle: region.dateStyle, useCode: false,
    taxMode: k.tax ? region.taxMode : 'none', taxLabel: region.taxLabel, rounding: 'line', discountType: 'percent',
    shipping: '', roundTotal: false, paid: '', lines: [emptyLine()],
    notes: kind === 'proforma' ? 'This is a proforma invoice, not a tax invoice.' : kind === 'quote' ? 'Thank you for the opportunity. Prices are fixed until the date above.' : '',
    terms: kind === 'invoice' ? 'Payment is due by the due date.' : '', payment: '',
    method: 'Bank transfer', reference: '', reason: '', accent: '#3d3553', page: kind === 'receipt' ? 'a5' : region.page,
  };
}

export function newExpenseDoc(today = todayIso(), region: Region = regionDefaults()): ExpenseDoc {
  const cur = currencyByCode(region.currency);
  return {
    title: 'Expense report', number: 'EXP-0001', from: emptyParty(), logo: null, employee: '', employeeId: '', department: '', approver: '',
    start: `${today.slice(0, 8)}01`, end: today, purpose: '', currency: cur.code, numberStyle: cur.style,
    dateStyle: region.dateStyle, useCode: false, advance: '', rows: [{ id: newId(), date: today, category: 'Travel', description: '', amount: '', paidBy: 'Employee' }],
    notes: '', accent: '#3d3553', page: region.page,
  };
}

// ---------- the sheet: what the preview and the PDF both draw ----------

export interface SheetCol { label: string; align: 'left' | 'right'; width: number }
export interface SheetBlock { label: string; name: string; lines: string[] }
export interface SheetTotal { label: string; value: string; strong?: boolean; muted?: boolean }
export interface Sheet {
  page: PageSize;
  compact: boolean;
  accent: string;
  title: string;
  logo: Logo | null;
  from: { name: string; lines: string[] };
  meta: [string, string][];
  blocks: SheetBlock[];
  highlight?: [string, string];
  cols: SheetCol[];
  rows: string[][];
  totals: SheetTotal[];
  words: string;
  sections: { label: string; text: string }[];
  signatures: string[];
  footer: string;
}

// Helvetica's advance widths (thousandths of the font size) for printable ASCII, from its AFM file. Used to size the
// table's number columns so a long amount (INR 1,23,45,678.00) never runs into the next column. Other characters
// count as 0.6, a little wider than most.
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667,
  611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556,
  556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
/** The width of a line of Helvetica text in points (bold is about 6% wider). */
export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of pdfSafe(text)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? HELV[c - 32] : 600;
  }
  return (w * size * (bold ? 1.06 : 1)) / 1000;
}
const PAGE_W: Record<PageSize, number> = { a4: 595.28, letter: 612, a5: 419.53 };

/**
 * Sizes the table's columns for the page: smaller on a compact page, and each number column at least as wide as its
 * longest value, so the preview and the PDF never draw one value over another. The text column takes the rest.
 */
export function fitColumns(s: Sheet): Sheet {
  const size = s.compact ? 8 : 9, pad = 12, minText = s.compact ? 84 : 120;
  const cw = (PAGE_W[s.page] ?? PAGE_W.a4) - 2 * (s.compact ? 28 : 44);
  // The narrowest each fixed column can be: a number column its longest value, a text column 44 points.
  const least = s.cols.map((c, i) => {
    if (!c.width) return 0;
    if (c.align !== 'right') return c.label === '#' ? c.width : Math.min(c.width, 44);
    return Math.ceil(Math.max(textWidth(c.label, size - 0.5, true), ...s.rows.map((r) => textWidth(r[i] ?? '', size))) + pad + 1);
  });
  const widths = s.cols.map((c, i) => (c.width ? Math.max(Math.round(c.width * (s.compact ? 0.86 : 1)), least[i]) : 0));
  // Too wide for the page: number columns give up their spare room first, then text columns (dates, categories).
  let over = widths.reduce((a, b) => a + b, 0) + minText - cw;
  for (const right of [true, false]) {
    for (let i = 0; i < widths.length && over > 0; i++) {
      if ((s.cols[i].align === 'right') !== right) continue;
      const give = Math.min(over, widths[i] - least[i]);
      if (give > 0) { widths[i] -= give; over -= give; }
    }
  }
  return { ...s, cols: s.cols.map((c, i) => ({ ...c, width: widths[i] })) };
}

export function partyLines(p: Party, taxLabel = 'Tax ID'): string[] {
  return [
    ...p.address.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
    p.email.trim(), p.phone.trim(), p.taxId.trim() ? `${taxLabel}: ${p.taxId.trim()}` : '',
  ].filter(Boolean);
}
const hasParty = (p: Party) => Boolean(p.name.trim() || p.address.trim() || p.email.trim() || p.phone.trim() || p.taxId.trim());

/** The tax ID's name on the page: GSTIN for India's GST, VAT number for VAT, otherwise Tax ID. */
export function taxIdLabel(d: Pick<BizDoc, 'taxMode' | 'taxLabel' | 'currency'>): string {
  if (d.taxMode === 'gst-intra' || d.taxMode === 'gst-inter') return 'GSTIN';
  if (/^vat$/i.test(d.taxLabel.trim())) return 'VAT no.';
  if (/^gst$/i.test(d.taxLabel.trim())) return d.currency === 'INR' ? 'GSTIN' : 'GST no.';
  return 'Tax ID';
}

export function docSheet(d: BizDoc, t: Totals = computeTotals(d)): Sheet {
  const k = KINDS[d.kind];
  const cur = currencyByCode(d.currency);
  const m = (minor: number) => formatMoney(minor, cur, d.numberStyle, d.useCode);
  const date = (iso: string) => formatDate(iso, d.dateStyle);
  const idLabel = taxIdLabel(d);
  const meta: [string, string][] = [];
  const noLabel = d.kind === 'po' ? 'PO number' : d.kind === 'credit' ? 'Credit note no.' : `${d.title.trim() || k.title} no.`;
  if (d.number.trim()) meta.push([noLabel.length > 22 ? 'Number' : noLabel, d.number.trim()]);
  if (d.date) meta.push([d.kind === 'receipt' ? 'Date received' : 'Date', date(d.date)]);
  if (k.due && d.due) meta.push([k.due[0], date(d.due)]);
  if (d.kind === 'credit' && d.ref.trim()) meta.push(['Original invoice', d.ref.trim()]);
  if (d.kind === 'credit' && d.refDate) meta.push(['Invoice date', date(d.refDate)]);
  if (d.kind === 'packing' && d.ref.trim()) meta.push(['Order no.', d.ref.trim()]);
  if (d.kind === 'packing' && d.refDate) meta.push(['Order date', date(d.refDate)]);

  const blocks: SheetBlock[] = [];
  if (hasParty(d.to)) blocks.push({ label: k.toLabel, name: d.to.name.trim(), lines: partyLines(d.to, idLabel) });
  if ((k.shipTo === 'on' || (k.shipTo === 'option' && d.useShipTo)) && hasParty(d.shipTo)) blocks.push({ label: 'Ship to', name: d.shipTo.name.trim(), lines: partyLines(d.shipTo, idLabel) });
  if (d.kind === 'receipt') {
    const pay = [d.method.trim() ? `Method: ${d.method.trim()}` : '', d.reference.trim() ? `Reference: ${d.reference.trim()}` : ''].filter(Boolean);
    if (pay.length) blocks.push({ label: 'Payment', name: '', lines: pay });
  }

  const used = t.lines.map((l, i) => ({ l, line: d.lines[i] })).filter(({ l }) => !l.empty);
  const anyDiscount = used.some(({ l }) => l.discount !== 0);
  const anyTax = d.taxMode !== 'none' && used.some(({ l }) => l.taxRate);
  const anyUnit = used.some(({ line }) => line.unit.trim());
  const qty = (n: number, unit: string) => `${formatQty(n, d.numberStyle)}${unit.trim() && k.prices ? ` ${unit.trim()}` : ''}`;
  let cols: SheetCol[];
  let rows: string[][];
  if (!k.prices) {
    cols = [{ label: '#', align: 'left', width: 24 }, { label: 'Item', align: 'left', width: 0 }, { label: 'Quantity', align: 'right', width: 72 }];
    if (anyUnit) cols.push({ label: 'Unit', align: 'left', width: 64 });
    cols.push({ label: 'Packed', align: 'right', width: 52 });
    rows = used.map(({ l, line }, i) => {
      const r = [String(i + 1), line.description.trim(), formatQty(l.qty, d.numberStyle)];
      if (anyUnit) r.push(line.unit.trim());
      r.push('');
      return r;
    });
  } else if (d.kind === 'bill') {
    cols = [{ label: 'Item', align: 'left', width: 0 }, { label: 'Qty', align: 'right', width: 56 }, { label: 'Rate', align: 'right', width: 80 }, { label: 'Amount', align: 'right', width: 88 }];
    rows = used.map(({ l, line }) => [line.description.trim(), qty(l.qty, line.unit), formatMoney(roundHalf(l.rate * 10 ** cur.decimals), cur, d.numberStyle, d.useCode), m(l.net)]);
  } else {
    cols = [{ label: '#', align: 'left', width: 20 }, { label: 'Description', align: 'left', width: 0 }, { label: 'Qty', align: 'right', width: anyUnit ? 64 : 44 }, { label: 'Rate', align: 'right', width: 76 }];
    if (anyDiscount) cols.push({ label: 'Discount', align: 'right', width: 56 });
    if (anyTax) cols.push({ label: d.taxMode === 'gst-intra' || d.taxMode === 'gst-inter' ? 'GST' : (d.taxLabel.trim() || 'Tax').slice(0, 10), align: 'right', width: 40 });
    cols.push({ label: 'Amount', align: 'right', width: 84 });
    rows = used.map(({ l, line }, i) => {
      const r = [String(i + 1), line.description.trim(), qty(l.qty, line.unit), formatMoney(roundHalf(l.rate * 10 ** cur.decimals), cur, d.numberStyle, d.useCode)];
      if (anyDiscount) r.push(d.discountType === 'percent' ? (l.discountInput ? `${formatRate(Math.min(l.discountInput, 100))}%` : '') : l.discount ? m(-l.discount) : '');
      if (anyTax) r.push(l.taxRate ? `${formatRate(l.taxRate)}%` : '');
      r.push(m(l.net));
      return r;
    });
  }

  const totals: SheetTotal[] = [];
  if (!k.prices) {
    totals.push({ label: 'Total quantity', value: formatQty(t.quantity, d.numberStyle), strong: true });
  } else {
    // A short bill or a receipt with nothing between the subtotal and the total shows just the total.
    const plain = (d.kind === 'bill' || d.kind === 'receipt') && !t.discount && !t.taxes.length && !t.shipping && !t.rounding && !(d.kind === 'bill' && t.paid);
    if (!plain) {
      totals.push({ label: 'Subtotal', value: m(t.gross) });
      if (t.discount) totals.push({ label: 'Discount', value: m(-t.discount) });
      for (const x of t.taxes) totals.push({ label: x.label, value: m(x.amount) });
      if (t.shipping) totals.push({ label: 'Shipping', value: m(t.shipping) });
      if (t.rounding) totals.push({ label: 'Rounding', value: m(t.rounding) });
    }
    totals.push({ label: k.totalLabel, value: m(t.total), strong: true });
    if (t.paid && (d.kind === 'invoice' || d.kind === 'bill' || d.kind === 'proforma')) {
      totals.push({ label: d.kind === 'proforma' ? 'Advance paid' : 'Amount paid', value: m(-t.paid) });
      totals.push({ label: 'Balance due', value: m(t.balance), strong: true });
    }
  }

  const sections: { label: string; text: string }[] = [];
  if (d.kind === 'credit' && d.reason.trim()) sections.push({ label: 'Reason', text: d.reason.trim() });
  if (d.notes.trim()) sections.push({ label: 'Notes', text: d.notes.trim() });
  if (d.terms.trim()) sections.push({ label: d.kind === 'po' ? 'Terms and conditions' : 'Terms', text: d.terms.trim() });
  if (d.payment.trim() && d.kind !== 'packing' && d.kind !== 'receipt') sections.push({ label: d.kind === 'po' ? 'Billing' : 'Payment details', text: d.payment.trim() });

  const signatures = d.kind === 'quote' ? ['Accepted by (name)', 'Signature', 'Date']
    : d.kind === 'receipt' ? ['Received by']
      : d.kind === 'po' ? ['Authorised by']
        : d.kind === 'packing' ? ['Packed by', 'Received by'] : [];

  return fitColumns({
    page: d.page, compact: d.kind === 'receipt' || d.page === 'a5', accent: d.accent, title: d.title.trim() || k.title, logo: d.logo,
    from: { name: d.from.name.trim(), lines: partyLines(d.from, idLabel) }, meta, blocks,
    highlight: d.kind === 'receipt' ? ['Amount received', m(t.total)] : undefined,
    cols, rows, totals,
    words: k.prices && t.total ? amountInWords(t.total, cur) : '',
    sections, signatures,
    footer: [d.title.trim() || k.title, d.number.trim()].filter(Boolean).join(' '),
  });
}

export function expenseSheet(d: ExpenseDoc, t: ExpenseTotals = computeExpenses(d)): Sheet {
  const cur = currencyByCode(d.currency);
  const m = (minor: number) => formatMoney(minor, cur, d.numberStyle, d.useCode);
  const date = (iso: string) => formatDate(iso, d.dateStyle);
  const meta: [string, string][] = [];
  if (d.number.trim()) meta.push(['Report no.', d.number.trim()]);
  if (d.start || d.end) meta.push(['Period', [d.start ? date(d.start) : '', d.end ? date(d.end) : ''].filter(Boolean).join(' to ')]);
  const who = [d.employeeId.trim() ? `Employee ID: ${d.employeeId.trim()}` : '', d.department.trim() ? `Department: ${d.department.trim()}` : '', d.approver.trim() ? `Approver: ${d.approver.trim()}` : ''].filter(Boolean);
  const blocks: SheetBlock[] = [];
  if (d.employee.trim() || who.length) blocks.push({ label: 'Employee', name: d.employee.trim(), lines: who });
  if (d.purpose.trim()) blocks.push({ label: 'Purpose', name: '', lines: d.purpose.trim().split(/\r?\n/).filter(Boolean) });
  const cols: SheetCol[] = [
    { label: 'Date', align: 'left', width: 72 }, { label: 'Category', align: 'left', width: 84 }, { label: 'Description', align: 'left', width: 0 },
    { label: 'Paid by', align: 'left', width: 76 }, { label: 'Amount', align: 'right', width: 84 },
  ];
  const rows = d.rows.map((r, i) => [r.date ? date(r.date) : '', r.category.trim() || 'Other', r.description.trim(), r.paidBy.trim(), m(t.amounts[i])]);
  const totals: SheetTotal[] = t.byCategory.map(([c, v]) => ({ label: c, value: m(v), muted: true }));
  totals.push({ label: 'Total expenses', value: m(t.total), strong: true });
  if (t.company) totals.push({ label: 'Paid by the company', value: m(-t.company) });
  if (t.advance) totals.push({ label: 'Advance received', value: m(-t.advance) });
  totals.push({ label: t.reimburse < 0 ? 'To return to the company' : 'To reimburse', value: m(Math.abs(t.reimburse)), strong: true });
  return fitColumns({
    page: d.page, compact: d.page === 'a5', accent: d.accent, title: d.title.trim() || 'Expense report', logo: d.logo,
    from: { name: d.from.name.trim(), lines: partyLines(d.from) }, meta, blocks, cols, rows, totals,
    words: '', sections: d.notes.trim() ? [{ label: 'Notes', text: d.notes.trim() }] : [],
    signatures: ['Submitted by', 'Approved by'], footer: [d.title.trim() || 'Expense report', d.number.trim()].filter(Boolean).join(' '),
  });
}

/** A file name from the document's kind and number: invoice-INV-0001.pdf. */
export function docFileName(base: string, number: string, ext: string): string {
  const n = number.trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${base}${n ? `-${n}` : ''}.${ext}`;
}
