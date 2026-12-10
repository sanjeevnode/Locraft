// Helpers for the everyday-money batch: the number style option, formatting, and the pure maths behind
// each calculator (unit tested in tests/unit/everyday-money.test.ts). No browser APIs at import time.
import { fmt, money, pct } from '../../calc';
import { sel, type OptionSpec } from '../../kit';

// ---------- number style (1,234,567 or 12,34,567) ----------

export type NumStyle = 'intl' | 'indian';

const INDIAN_LANGS = /^(hi|bn|ta|te|mr|gu|kn|ml|pa|or|as|ur|ne|sa|kok|mai|sd)(-|$)/i;

/** The browser's language, e.g. "en-IN". Empty at build time and in tests without a navigator. */
function language(): string {
  try { return typeof navigator !== 'undefined' ? navigator.language || '' : ''; } catch { return ''; }
}

/** The region of the browser's language ("IN" for en-IN and for Indian languages), upper case. */
export function region(lang = language()): string {
  if (INDIAN_LANGS.test(lang)) return 'IN';
  const part = lang.split('-').find((p, i) => i > 0 && /^[a-z]{2}$/i.test(p));
  return (part ?? '').toUpperCase();
}

/** Indian grouping by default only where the browser says the person is in India. */
export const defaultStyle = (lang = language()): NumStyle => (region(lang) === 'IN' ? 'indian' : 'intl');

/** The same option, with the same id and choices, on every money calculator in the batch. */
export const styleOption = (): OptionSpec =>
  sel('style', 'Number style', defaultStyle(), [['intl', '1,234,567 (international)'], ['indian', '12,34,567 (Indian)']]);

/** Words tools name the systems instead of showing digits. Same id, so the default follows the same rule. */
export const systemOption = (): OptionSpec =>
  sel('style', 'Numbering system', defaultStyle(), [['intl', 'International (million, billion)'], ['indian', 'Indian (lakh, crore)']]);

export const asStyle = (v: unknown): NumStyle => (v === 'indian' ? 'indian' : 'intl');

/** Values that would round to zero are shown as 0, never "-0" or "-0.00". */
export const tidy = (n: number, places = 2) => (Math.abs(n) < 0.5 * 10 ** -places ? 0 : n);

const IN_CASH = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const IN_NUM = new Map<number, Intl.NumberFormat>();
const inNum = (max: number) => {
  if (!IN_NUM.has(max)) IN_NUM.set(max, new Intl.NumberFormat('en-IN', { maximumFractionDigits: max }));
  return IN_NUM.get(max)!;
};

export interface Formatter {
  /** Money with two decimals: 1,234.50 or 1,23,450.00. */
  cash: (n: number) => string;
  /** A number with up to `max` decimals. */
  num: (n: number, max?: number) => string;
  /** A fraction as a percentage: 0.125 → 12.5%. */
  pct: (fraction: number, max?: number) => string;
  /** Small prices with 2 to 4 decimals: 0.0833 → 0.0833, 0.2 → 0.20. */
  fine: (n: number) => string;
}

/** Formatting in the chosen number style. The international style uses fmt, money and pct from calc.ts. */
export function formatter(style: NumStyle): Formatter {
  const indian = style === 'indian';
  return {
    cash: (n) => {
      const v = tidy(n, 2);
      if (!Number.isFinite(v)) return '—';
      return indian ? IN_CASH.format(v) : money(v);
    },
    num: (n, max = 2) => {
      const v = tidy(n, max);
      if (!Number.isFinite(v)) return '—';
      return indian ? inNum(max).format(v) : fmt(v, max);
    },
    pct: (f, max = 2) => {
      const v = tidy(f, max + 2);
      if (!Number.isFinite(v)) return '—';
      return indian ? `${inNum(max).format(v * 100)}%` : pct(v, max);
    },
    fine: (n) => {
      const v = tidy(n, 4);
      return Number.isFinite(v) ? new Intl.NumberFormat(indian ? 'en-IN' : 'en', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(v) : '—';
    },
  };
}

/**
 * A headline amount short enough for a result tile on a phone (about 11 characters). Below a million it is
 * exact; above, whole units, then "1.08 crore" or "1.16 billion". `exact` is false when it was shortened,
 * so the calculator can list the exact amount as well.
 */
export function headline(n: number, style: NumStyle): { text: string; exact: boolean } {
  // Compared after rounding to cents, so 999,999.996 is not shown as "1,000,000.00".
  const x = formatter(style), a = Math.abs(Math.round(n * 100) / 100);
  if (!Number.isFinite(n) || a < 1e6) return { text: x.cash(n), exact: true };
  const short = (div: number, word: string) => ({ text: `${x.num(n / div, 2)} ${word}`, exact: false });
  if (style === 'indian') {
    if (a < 1e7) return { text: x.num(Math.round(n), 0), exact: false };
    return a < 1e12 ? short(1e7, 'crore') : short(1e12, 'lakh crore');
  }
  if (a < 1e9) return { text: x.num(Math.round(n), 0), exact: false };
  return a < 1e12 ? short(1e9, 'billion') : a < 1e15 ? short(1e12, 'trillion') : short(1e15, 'quadrillion');
}

/** Money results from here up are refused: beyond it the tiles and tables stop making sense (and cents are lost). */
export const LIMIT = 1e15;

// Widths in pixels of the result tile font (24px display) on a phone, measured in the browser: a tile on a
// 390px screen has room for about 137px of unbroken text. Letters not listed count as wide ones.
const GLYPH: Record<string, number> = { ',': 3.9, '.': 5.2, '-': 5.6, '%': 22.6, '×': 12.2, i: 6, l: 6, r: 9.7, t: 9.2, m: 21.7, W: 23.5 };
const glyph = (c: string) => GLYPH[c] ?? (/\d/.test(c) ? 14.34 : 14.6);
/** True when a tile value fits a result tile on a 390px phone: its longest unbroken word is short enough. */
export function tileFits(text: string): boolean {
  return text.split(/\s+/).every((word) => [...word].reduce((w, c) => w + glyph(c), 0) <= 137);
}

/** A plain number for tables people paste into spreadsheets: no grouping, two decimals. */
export const plain = (n: number) => (Number.isFinite(n) ? tidy(n, 2).toFixed(2) : '');

/** Tab-separated text with a header row. */
export const tsv = (header: string[], rows: (string | number)[][]) => [header, ...rows].map((r) => r.join('\t')).join('\n');

/** 30 → "2 years 6 months", 8 → "8 months", 12 → "1 year". */
export function monthsText(months: number): string {
  const y = Math.floor(months / 12), m = months % 12;
  const part = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  if (!y) return part(m, 'month');
  return m ? `${part(y, 'year')} ${part(m, 'month')}` : part(y, 'year');
}

/** 2.5 → "2.5 years", 1 → "1 year". The word follows the number as shown, so 0.999 is "1 year". */
export function yearsText(years: number, max = 2): string {
  const shown = fmt(tidy(years, max), max);
  return `${shown} ${shown === '1' ? 'year' : 'years'}`;
}

// ---------- loans ----------

/** The payment per period that repays `principal` in `n` periods at `r` interest per period (r as a fraction). */
export function payment(principal: number, r: number, n: number): number {
  if (!(n > 0)) return NaN;
  if (Math.abs(r) < 1e-12) return principal / n;
  const f = Math.pow(1 + r, n);
  if (!Number.isFinite(f)) return principal * r;
  return (principal * r * f) / (f - 1);
}

export interface AmortRow { period: number; payment: number; interest: number; principal: number; balance: number }

/** A repayment schedule. The last payment clears whatever is left, so the balance ends at exactly zero. */
export function amortize(principal: number, r: number, n: number, pay = payment(principal, r, n)): AmortRow[] {
  const rows: AmortRow[] = [];
  let balance = principal;
  for (let k = 1; k <= n; k++) {
    const interest = balance * r;
    let paid = pay, toPrincipal = pay - interest;
    if (k === n || toPrincipal > balance) { toPrincipal = balance; paid = balance + interest; }
    balance -= toPrincipal;
    rows.push({ period: k, payment: paid, interest, principal: toPrincipal, balance: Math.abs(balance) < 1e-6 ? 0 : balance });
    if (balance <= 0) break;
  }
  return rows;
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ---------- savings and growth ----------

export interface GrowthYear { year: number; deposits: number; interest: number; totalDeposits: number; totalInterest: number; balance: number }

/**
 * Compound growth with an optional deposit every month (at the end of the month, or at the start when
 * `atStart`). Interest is compounded `perYear` times a year; between compounding dates, months grow at the
 * equivalent monthly rate, so the starting amount grows exactly as (1 + r/perYear)^(perYear × years).
 */
export function compound(principal: number, ratePct: number, years: number, perYear: number, monthly: number, atStart = false) {
  const r = ratePct / 100;
  const monthlyRate = Math.pow(1 + r / perYear, perYear / 12) - 1;
  let balance = principal, totalDeposits = principal, totalInterest = 0;
  const table: GrowthYear[] = [];
  for (let y = 1; y <= years; y++) {
    let deposits = 0, interest = 0;
    for (let m = 0; m < 12; m++) {
      if (atStart) balance += monthly;
      const i = balance * monthlyRate;
      balance += i + (atStart ? 0 : monthly);
      interest += i; deposits += monthly;
    }
    totalDeposits += deposits; totalInterest += interest;
    table.push({ year: y, deposits, interest, totalDeposits, totalInterest, balance });
  }
  return { table, balance, totalDeposits, totalInterest, effective: Math.pow(1 + r / perYear, perYear) - 1 };
}

export interface SipYear { year: number; monthly: number; invested: number; totalInvested: number; value: number }

/**
 * A SIP: the same amount invested at the start of every month, growing at rate/12 a month (the way most
 * SIP calculators count it). With a step-up, the monthly amount rises by `stepPct` at the start of each year.
 */
export function sip(monthly: number, ratePct: number, years: number, stepPct = 0) {
  const i = ratePct / 1200;
  let value = 0, totalInvested = 0, amount = monthly;
  const table: SipYear[] = [];
  for (let y = 1; y <= years; y++) {
    let invested = 0;
    for (let m = 0; m < 12; m++) { value = (value + amount) * (1 + i); invested += amount; }
    totalInvested += invested;
    table.push({ year: y, monthly: amount, invested, totalInvested, value });
    amount *= 1 + stepPct / 100;
  }
  return { table, invested: totalInvested, value, lastMonthly: table.length ? table[table.length - 1].monthly : monthly };
}

/**
 * Months until savings reach a goal, with a deposit at the end of each month and interest at rate/12 a month.
 * Null when the goal is not reached within `cap` months.
 */
export function monthsToGoal(goal: number, current: number, deposit: number, ratePct: number, cap = 1200): { months: number; balance: number } | null {
  const i = ratePct / 1200;
  const close = goal - 1e-7 * Math.max(1, Math.abs(goal));
  if (current >= close) return { months: 0, balance: current };
  let balance = current;
  for (let m = 1; m <= cap; m++) {
    balance = balance * (1 + i) + deposit;
    if (balance >= close) return { months: m, balance };
  }
  return null;
}

/** The monthly deposit (at the end of each month) that grows `current` to `goal` in `months`. Can be ≤ 0. */
export function depositForGoal(goal: number, current: number, ratePct: number, months: number): number {
  const i = ratePct / 1200;
  if (Math.abs(i) < 1e-12) return (goal - current) / months;
  const f = Math.pow(1 + i, months);
  return ((goal - current * f) * i) / (f - 1);
}

/** Compound annual growth rate as a fraction. */
export const cagr = (start: number, end: number, years: number) => Math.pow(end / start, 1 / years) - 1;

/** Years for money to double at `ratePct` a year, compounded yearly. */
export const exactDoubling = (ratePct: number) => Math.log(2) / Math.log(1 + ratePct / 100);
/** The yearly rate (as a %) that doubles money in `years`, compounded yearly. */
export const exactRateToDouble = (years: number) => (Math.pow(2, 1 / years) - 1) * 100;

// ---------- numbers in words ----------

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];

export function below100(n: number): string {
  if (n < 20) return ONES[n];
  const t = TENS[Math.floor(n / 10)], o = n % 10;
  return o ? `${t}-${ONES[o]}` : t;
}

function below1000(n: number, and: boolean): string {
  const h = Math.floor(n / 100), r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} hundred`);
  if (r) parts.push(`${h && and ? 'and ' : ''}${below100(r)}`);
  return parts.join(' ');
}

/** British style: "one thousand and five", when the last part is under 100 and follows a larger one. */
function withAnd(parts: string[], last: number, and: boolean): string {
  if (and && parts.length > 1 && last > 0 && last < 100) parts[parts.length - 1] = `and ${parts[parts.length - 1]}`;
  return parts.join(' ');
}

function international(n: bigint, and: boolean): string {
  const groups: number[] = [];
  for (let v = n; v > 0n; v /= 1000n) groups.push(Number(v % 1000n));
  if (groups.length > SCALES.length) throw new RangeError('too large');
  const parts: string[] = [];
  for (let k = groups.length - 1; k >= 0; k--) {
    if (groups[k]) parts.push(below1000(groups[k], and) + (SCALES[k] ? ` ${SCALES[k]}` : ''));
  }
  return withAnd(parts, groups[0], and);
}

/** Indian system: thousand, lakh (1,00,000), crore (1,00,00,000); larger amounts count crores ("one lakh crore"). */
function indian(n: bigint, and: boolean): string {
  const crore = n / 10_000_000n, rest = Number(n % 10_000_000n);
  const parts: string[] = [];
  if (crore > 0n) parts.push(`${indian(crore, and)} crore`);
  const lakh = Math.floor(rest / 100_000), thousand = Math.floor((rest % 100_000) / 1000), low = rest % 1000;
  if (lakh) parts.push(`${below100(lakh)} lakh`);
  if (thousand) parts.push(`${below100(thousand)} thousand`);
  if (low) parts.push(below1000(low, and));
  return withAnd(parts, low, and);
}

/** A whole number in English words. */
export function intWords(n: bigint, system: NumStyle = 'intl', and = false): string {
  if (n === 0n) return 'zero';
  if (n < 0n) return `minus ${intWords(-n, system, and)}`;
  return system === 'indian' ? indian(n, and) : international(n, and);
}

/** Digits after the point are read one by one: "point zero five". */
export const decimalWords = (digits: string) => `point ${[...digits].map((d) => ONES[Number(d)]).join(' ')}`;

const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

/** "twenty-one" → "twenty-first", "one hundred" → "one hundredth". */
export function ordinalWords(words: string): string {
  const last = /([a-z]+)$/.exec(words)?.[1];
  if (!last) return words;
  const ord = ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return words.slice(0, words.length - last.length) + ord;
}

/** 1 → "st", 2 → "nd", 11 → "th", 23 → "rd". */
export function ordinalSuffix(n: bigint): string {
  const a = n < 0n ? -n : n;
  const h = a % 100n, t = a % 10n;
  if (h >= 11n && h <= 13n) return 'th';
  return t === 1n ? 'st' : t === 2n ? 'nd' : t === 3n ? 'rd' : 'th';
}

/** Digits grouped in the chosen style, for whole numbers of any size: 1234567 → 1,234,567 or 12,34,567. */
export function groupDigits(digits: string, style: NumStyle): string {
  if (style === 'intl' || digits.length <= 3) return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const head = digits.slice(0, -3), tail = digits.slice(-3);
  return `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${tail}`;
}

export type Letters = 'lower' | 'sentence' | 'title' | 'upper';
export function letterCase(s: string, mode: string): string {
  if (mode === 'upper') return s.toUpperCase();
  if (mode === 'title') return s.replace(/(^|[\s-])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
  if (mode === 'sentence') return s.charAt(0).toUpperCase() + s.slice(1);
  return s;
}

export type ParsedNumber = { negative: boolean; int: bigint; frac: string; digits: string };

/** Reads a typed number exactly (no floating point): "1,234.50" → int 1234, frac "5". */
export function parseNumber(raw: string): ParsedNumber | { error: string } {
  const s = raw.trim().replace(/[\s,_']/g, '');
  if (!s) return { error: 'empty' };
  if (/e/i.test(s)) return { error: 'Type the number in full, such as 1000000.' };
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return { error: 'Use digits, with an optional decimal point, such as 1234.56.' };
  const digits = (m[2] || '0').replace(/^0+(?=\d)/, '');
  const frac = (m[3] ?? '').replace(/0+$/, '');
  const int = BigInt(digits);
  return { negative: m[1] === '-' && (int > 0n || frac !== ''), int, frac, digits };
}

export const CURRENCIES = {
  usd: { name: 'Dollars and cents', one: 'dollar', many: 'dollars', sub: 'cent', subs: 'cents', symbol: '$' },
  gbp: { name: 'Pounds and pence', one: 'pound', many: 'pounds', sub: 'penny', subs: 'pence', symbol: '£' },
  eur: { name: 'Euros and cents', one: 'euro', many: 'euros', sub: 'cent', subs: 'cents', symbol: '€' },
  inr: { name: 'Rupees and paise', one: 'rupee', many: 'rupees', sub: 'paisa', subs: 'paise', symbol: '₹' },
} as const;
export type Currency = keyof typeof CURRENCIES;

const EURO_REGIONS = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);
export function defaultCurrency(lang = language()): Currency {
  const r = region(lang);
  if (r === 'IN') return 'inr';
  if (r === 'GB') return 'gbp';
  return EURO_REGIONS.has(r) ? 'eur' : 'usd';
}

/** A money amount read exactly and rounded to cents (half up): "1,250.755" → 1250 and 76 cents. */
export function parseAmount(raw: string): { whole: bigint; cents: number } | { error: string } {
  // A currency name or symbol may come before or after the number: "Rs. 500", "$5", "500 USD", "500 €".
  const t = raw.trim().replace(/^(rs\.?|inr|usd|gbp|eur)\s*/i, '').replace(/\s*(rs\.?|inr|usd|gbp|eur)$/i, '').trim();
  if (/^-/.test(t.replace(/^[$£€₹]/, '').trim())) return { error: 'Amounts in words cannot be negative.' };
  const s = t.replace(/[\s,_'$£€₹]/g, '');
  if (!s) return { error: 'empty' };
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return { error: 'Use digits, with an optional decimal point, such as 1250.75.' };
  let whole = BigInt(m[1] || '0');
  const f = m[2] ?? '';
  let cents = Number(`${f}00`.slice(0, 2));
  if (f.length > 2 && Number(f[2]) >= 5) {
    cents++;
    if (cents === 100) { cents = 0; whole++; }
  }
  return { whole, cents };
}

export interface AmountWordsOptions { currency: Currency; system: NumStyle; and: boolean; fraction: boolean; first: boolean; only: boolean }

/** A money amount in words, for cheques and invoices (lower case; see letterCase). */
export function amountWords(whole: bigint, cents: number, o: AmountWordsOptions): string {
  const c = CURRENCIES[o.currency];
  const words = intWords(whole, o.system, o.and);
  let text: string;
  if (o.fraction) {
    // "one and 00/100 dollars": the fraction form always uses the plural, as cheques print it.
    const unit = c.many;
    const frac = `${String(cents).padStart(2, '0')}/100`;
    text = o.first ? `${unit} ${words} and ${frac}` : `${words} and ${frac} ${unit}`;
  } else {
    const unit = whole === 1n ? c.one : c.many;
    const main = o.first ? `${unit} ${words}` : `${words} ${unit}`;
    const sub = cents ? `${below100(cents)} ${cents === 1 ? c.sub : c.subs}` : '';
    text = whole === 0n && cents ? sub : sub ? `${main} and ${sub}` : main;
  }
  return o.only ? `${text} only` : text;
}
