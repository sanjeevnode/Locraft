// Engines for src/tools/more/everyday-money.ts. Every tool is a live calculator (input 'none', live: true):
// stats for the headline figures, rows for the breakdown, and a tab-separated table where a schedule helps.
// The maths lives in ./lib/everyday-money.ts and is unit tested.
import { dec, num, seg, sel, tog, txt, type Options } from '../kit';
import type { TextEngine, TextResult } from '../text';
import {
  CURRENCIES, LIMIT, amortize, amountWords, asStyle, cagr, compound, decimalWords, defaultCurrency, depositForGoal, exactDoubling,
  exactRateToDouble, formatter, groupDigits, headline, intWords, letterCase, monthsText, monthsToGoal, ordinalSuffix, ordinalWords,
  parseAmount, parseNumber, payment, plain, sip, styleOption, sum, systemOption, tileFits, tsv, yearsText, type Currency,
} from './lib/everyday-money';

type Row = [label: string, value: string];
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const note = (title: string, text?: string): TextResult['message'] => ({ tone: 'info', title, text });

/** The named options as numbers, or null when one is missing or not a number. */
function nums<K extends string>(o: Options, keys: K[]): Record<K, number> | null {
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const v = Number(o[k]);
    if (o[k] === '' || o[k] === undefined || !Number.isFinite(v)) return null;
    out[k] = v;
  }
  return out;
}

/**
 * Headline figures in the chosen number style. Large amounts are shortened so the tiles fit a phone
 * ("1.08 crore", "1,161,695"); the exact amounts then lead the rows, where they can be copied. A value that
 * would still not fit a tile (a huge percentage, a long quantity) goes to the rows instead of the tiles.
 */
function board(o: Options) {
  const style = asStyle(o.style), x = formatter(style);
  const tiles: Row[] = [], exact: Row[] = [];
  let over = false;
  const tile = (label: string, shown: string, full = shown) => {
    if (tileFits(shown)) tiles.push([label, shown]);
    else exact.push([label, full]);
  };
  return {
    x,
    /** The headline tiles, or undefined when there are none. */
    get stats(): Row[] | undefined { return tiles.length ? tiles : undefined; },
    /** `fine`: amounts under 1 keep up to 4 decimals (0.075 a day, not 0.08). */
    money(label: string, n: number, fine = false) {
      if (!(Number.isFinite(n) && Math.abs(n) < LIMIT)) over = true;
      if (fine && Math.abs(n) < 1) { tiles.push([label, x.fine(n)]); return; }
      const h = headline(n, style);
      tile(label, h.text, x.cash(n));
      if (!h.exact && tileFits(h.text)) exact.push([label, x.cash(n)]);
    },
    text(label: string, value: string) { tile(label, value); },
    /** The exact amounts first, then the breakdown (a label already listed is not repeated). */
    rows(rest: Row[]): Row[] {
      const seen = new Set(exact.map(([k]) => k));
      return [...exact, ...rest.filter(([k]) => !seen.has(k))];
    },
    /** A clear refusal when a result reaches a quadrillion, instead of a number nobody can read. */
    tooBig(hint = 'Try smaller numbers.'): TextResult | null {
      return over ? bad('The result is too large to show', `Amounts here stay below one quadrillion (10 to the power of 15). ${hint}`) : null;
    },
  };
}

const CHECK = bad('Check the numbers', 'One of the boxes is empty or not a number.');
const SAVINGS_NOTE = note('Deposits at the end of each month', 'Interest is added monthly at the yearly rate ÷ 12. Real savings rates change over time.');
/** Kept on one line next to the box. */
const RATE = '% a year';
const LN2 = Math.log(2);

const tenure = (o: Options) => (o.unit === 'months' ? Math.round(Number(o.months)) : Math.round(Number(o.years)) * 12);
const termChoice = (label: string) => seg('unit', label, 'years', [['years', 'Years'], ['months', 'Months']]);
const termYears = (def: number) => num('years', 'Years', 1, 50, def, '', (o) => o.unit !== 'months');
const termMonths = (def: number) => num('months', 'Months', 1, 600, def, '', (o) => o.unit === 'months');

/** "June 2029": the month that is `months` from now. */
function monthFromNow(months: number): string {
  const d = new Date();
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(d.getFullYear(), d.getMonth() + months, 1));
}

/** A loan schedule as a table: one row per payment, the balance falling to zero. */
const scheduleTable = (first: string, plan: ReturnType<typeof amortize>) =>
  tsv([first, 'Principal', 'Interest', 'Balance'], plan.map((p) => [p.period, plain(p.principal), plain(p.interest), plain(p.balance)]));

// ---------- unit price ----------
const PACKS = ['A', 'B', 'C', 'D'] as const;
const PACK_DEFAULTS: [number, number, string][] = [[3.5, 500, 'g'], [6, 1, 'kg'], [1.2, 200, 'g'], [9, 2, 'kg']];
const UNITS: Record<string, { kind: 'weight' | 'volume' | 'count'; base: number; one: string; many: string }> = {
  g: { kind: 'weight', base: 1, one: 'g', many: 'g' },
  kg: { kind: 'weight', base: 1000, one: 'kg', many: 'kg' },
  ml: { kind: 'volume', base: 1, one: 'ml', many: 'ml' },
  l: { kind: 'volume', base: 1000, one: 'litre', many: 'litres' },
  pieces: { kind: 'count', base: 1, one: 'piece', many: 'pieces' },
};

// ---------- fuel ----------
const KM_PER_MILE = 1.609344;
const L_PER_US_GAL = 3.785411784;
const L_PER_UK_GAL = 4.54609;
/** Litres per 100 km from any of the usual ways of giving fuel economy. */
function litresPer100(value: number, unit: string): number {
  if (unit === 'kml') return 100 / value;
  if (unit === 'mpgus') return (100 * L_PER_US_GAL) / (KM_PER_MILE * value);
  if (unit === 'mpguk') return (100 * L_PER_UK_GAL) / (KM_PER_MILE * value);
  return value;
}

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'compound-interest-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('principal', 'Starting amount', 0, 1e12, 10000),
      dec('rate', 'Interest rate', 0, 100, 7, 0.1, RATE),
      num('years', 'Years', 1, 100, 10),
      sel('compound', 'Compounding', 'monthly', [['yearly', 'Yearly'], ['quarterly', 'Quarterly'], ['monthly', 'Monthly'], ['daily', 'Daily']]),
      dec('monthly', 'Monthly deposit', 0, 1e10, 0),
      tog('atStart', 'Deposit at the start of each month', false, (o) => Number(o.monthly) > 0),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['principal', 'rate', 'years', 'monthly']);
      if (!v) return CHECK;
      const years = Math.round(v.years);
      if (v.principal < 0 || v.monthly < 0 || v.rate < 0 || years < 1) return bad('Check the numbers', 'Amounts and the rate cannot be negative, and the time is at least 1 year.');
      if (v.principal === 0 && v.monthly === 0) return bad('Enter a starting amount or a monthly deposit');
      const perYear = ({ yearly: 1, quarterly: 4, monthly: 12, daily: 365 } as Record<string, number>)[String(o.compound)] ?? 12;
      const g = compound(v.principal, v.rate, years, perYear, v.monthly, Boolean(o.atStart) && v.monthly > 0);
      const b = board(o), x = b.x;
      b.money('Final balance', g.balance);
      b.money('Total contributions', g.totalDeposits);
      b.money('Total interest', g.totalInterest);
      const big = b.tooBig('Try a smaller amount, a lower rate or fewer years.');
      if (big) return big;
      const rows: Row[] = [['Starting amount', x.cash(v.principal)]];
      if (v.monthly > 0) rows.push(['Monthly deposits added', x.cash(v.monthly * 12 * years)]);
      rows.push(['Effective yearly rate', x.pct(g.effective, 3)]);
      if (g.balance > 0) rows.push(['Interest share of the balance', x.pct(g.totalInterest / g.balance)]);
      return {
        stats: b.stats,
        rows: b.rows(rows),
        output: tsv(['Year', 'Contributions', 'Interest', 'Balance'], g.table.map((r) => [r.year, plain(r.totalDeposits), plain(r.totalInterest), plain(r.balance)])),
        outputName: 'compound-interest-by-year.tsv',
      };
    },
  }),

  'simple-interest-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('principal', 'Amount', 0, 1e12, 10000),
      dec('rate', 'Interest rate', 0, 100, 5, 0.1, RATE),
      seg('unit', 'Time in', 'years', [['years', 'Years'], ['months', 'Months'], ['days', 'Days']]),
      dec('time', 'Time', 0, 36500, 3, 0.5),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['principal', 'rate', 'time']);
      if (!v) return CHECK;
      if (v.principal < 0 || v.rate < 0 || v.time < 0) return bad('Check the numbers', 'Amounts, rates and times cannot be negative.');
      const t = o.unit === 'months' ? v.time / 12 : o.unit === 'days' ? v.time / 365 : v.time;
      if (t > 100) return bad('That is too long', 'Simple interest here covers up to 100 years.');
      const r = v.rate / 100;
      const interest = v.principal * r * t;
      const b = board(o), x = b.x;
      b.money('Interest', interest);
      b.money('Total amount', v.principal + interest);
      const big = b.tooBig();
      if (big) return big;
      return {
        stats: b.stats,
        rows: b.rows([
          ['Amount', x.cash(v.principal)],
          [o.unit === 'days' ? 'Time in years (365-day year)' : 'Time in years', x.num(t, 4)],
          ['Interest per year', x.cash(v.principal * r)],
          ['Interest per month', x.cash((v.principal * r) / 12)],
          ['With yearly compounding instead', x.cash(v.principal * (Math.pow(1 + r, t) - 1))],
        ]),
      };
    },
  }),

  'emi-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('amount', 'Loan amount', 0, 1e12, 500000, 1),
      dec('rate', 'Interest rate', 0, 100, 9, 0.1, RATE),
      termChoice('Tenure in'), termYears(5), termMonths(60),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['amount', 'rate']);
      const n = tenure(o);
      if (!v || !Number.isFinite(n)) return CHECK;
      if (v.amount <= 0) return bad('Enter the loan amount');
      if (v.rate < 0 || n < 1) return bad('Check the numbers', 'The rate cannot be negative, and the tenure is at least 1 month.');
      const r = v.rate / 1200;
      const emi = payment(v.amount, r, n);
      const plan = amortize(v.amount, r, n, emi);
      const interest = sum(plan.map((p) => p.interest)), total = v.amount + interest;
      const b = board(o), x = b.x;
      b.money('Monthly EMI', emi);
      b.money('Total interest', interest);
      b.money('Total payment', total);
      const big = b.tooBig();
      if (big) return big;
      return {
        stats: b.stats,
        rows: b.rows([
          ['Loan amount', x.cash(v.amount)],
          ['Number of EMIs', x.num(n, 0)],
          ['Interest in the first EMI', x.cash(plan[0].interest)],
          ['Interest share of the total', x.pct(interest / total)],
        ]),
        output: scheduleTable('Month', plan),
        outputName: 'emi-schedule.tsv',
      };
    },
  }),

  'loan-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('amount', 'Loan amount', 0, 1e12, 20000, 1),
      dec('rate', 'Interest rate', 0, 100, 7, 0.1, RATE),
      termChoice('Term in'), termYears(5), termMonths(60),
      seg('freq', 'Payments', 'monthly', [['monthly', 'Monthly'], ['fortnightly', 'Fortnightly'], ['weekly', 'Weekly']]),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['amount', 'rate']);
      const months = tenure(o);
      if (!v || !Number.isFinite(months)) return CHECK;
      if (v.amount <= 0) return bad('Enter the loan amount');
      if (v.rate < 0 || months < 1) return bad('Check the numbers', 'The rate cannot be negative, and the term is at least 1 month.');
      const freq = String(o.freq);
      const perYear = freq === 'weekly' ? 52 : freq === 'fortnightly' ? 26 : 12;
      const n = Math.max(1, Math.round((months / 12) * perYear));
      const r = v.rate / 100 / perYear;
      const pay = payment(v.amount, r, n);
      const plan = amortize(v.amount, r, n, pay);
      const interest = sum(plan.map((p) => p.interest)), total = v.amount + interest;
      const b = board(o), x = b.x;
      b.money(freq === 'weekly' ? 'Weekly payment' : freq === 'fortnightly' ? 'Fortnightly payment' : 'Monthly payment', pay);
      b.money('Total interest', interest);
      b.money('Total paid', total);
      const big = b.tooBig();
      if (big) return big;
      const rows: Row[] = [['Loan amount', x.cash(v.amount)], ['Number of payments', x.num(n, 0)], ['Paid off in', monthsText(months)]];
      if (perYear !== 12) rows.push(['Per month, on average', x.cash((pay * perYear) / 12)]);
      rows.push(['Interest share of the total', x.pct(interest / total)]);
      return { stats: b.stats, rows: b.rows(rows), output: scheduleTable('Payment no.', plan), outputName: 'loan-schedule.tsv' };
    },
  }),

  'mortgage-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('price', 'Home price', 0, 1e12, 350000, 1),
      seg('downAs', 'Down payment as', 'pct', [['pct', 'Percent'], ['amount', 'Amount']]),
      dec('downPct', 'Down payment', 0, 100, 20, 0.5, '%', (o) => o.downAs !== 'amount'),
      dec('down', 'Down payment', 0, 1e12, 70000, 1, '', (o) => o.downAs === 'amount'),
      dec('rate', 'Interest rate', 0, 100, 6.5, 0.1, RATE),
      num('years', 'Loan term', 1, 50, 30, 'years'),
      dec('tax', 'Property tax per year', 0, 1e10, 0, 1),
      dec('insurance', 'Home insurance per year', 0, 1e10, 0, 1),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['price', 'downPct', 'down', 'rate', 'years', 'tax', 'insurance']);
      if (!v) return CHECK;
      if (v.price <= 0) return bad('Enter the home price');
      if ([v.downPct, v.down, v.rate, v.tax, v.insurance].some((n) => n < 0) || v.years < 1) return bad('Check the numbers', 'Amounts and the rate cannot be negative.');
      const down = o.downAs === 'amount' ? v.down : (v.price * v.downPct) / 100;
      if (down > v.price) return bad('The down payment is more than the home price');
      const b = board(o), x = b.x;
      const years = Math.round(v.years), n = years * 12, r = v.rate / 1200;
      const extras = (v.tax + v.insurance) / 12;
      const loan = v.price - down;
      if (loan <= 0) {
        if (extras > 0) b.money('Tax and insurance per month', extras);
        return { message: { tone: 'success', title: 'No loan needed', text: 'The down payment covers the whole price.' }, stats: b.stats, rows: b.rows([]).length ? b.rows([]) : undefined };
      }
      const pi = payment(loan, r, n);
      const plan = amortize(loan, r, n, pi);
      const interest = sum(plan.map((p) => p.interest));
      b.money('Monthly payment', pi + extras);
      if (extras > 0) b.money('Principal and interest', pi);
      b.money('Loan amount', loan);
      b.money('Total interest', interest);
      const big = b.tooBig();
      if (big) return big;
      const table: (string | number)[][] = [];
      for (let y = 0; y * 12 < plan.length; y++) {
        const part = plan.slice(y * 12, y * 12 + 12);
        table.push([y + 1, plain(sum(part.map((p) => p.principal))), plain(sum(part.map((p) => p.interest))), plain(part[part.length - 1].balance)]);
      }
      return {
        message: note('Not included', 'Mortgage insurance (PMI), HOA fees and closing costs.'),
        stats: b.stats,
        rows: b.rows([
          ['Down payment', `${x.cash(down)} (${x.pct(down / v.price)})`],
          ['Principal and interest per month', x.cash(pi)],
          ...(v.tax > 0 ? [['Property tax per month', x.cash(v.tax / 12)] as Row] : []),
          ...(v.insurance > 0 ? [['Home insurance per month', x.cash(v.insurance / 12)] as Row] : []),
          ['Total of loan payments', x.cash(loan + interest)],
          ['Total cost over the term', x.cash(down + loan + interest + (v.tax + v.insurance) * years)],
          ['Paid off in', yearsText(years)],
        ]),
        output: tsv(['Year', 'Principal', 'Interest', 'Balance'], table),
        outputName: 'mortgage-by-year.tsv',
      };
    },
  }),

  'sip-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('monthly', 'Monthly investment', 0, 1e10, 5000, 1),
      dec('rate', 'Expected return', 0, 100, 12, 0.1, RATE),
      num('years', 'Years', 1, 60, 10),
      dec('step', 'Yearly step-up', 0, 100, 0, 1, '%'),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['monthly', 'rate', 'years', 'step']);
      if (!v) return CHECK;
      if (v.monthly <= 0) return bad('Enter the monthly investment');
      if (v.rate < 0 || v.step < 0 || v.years < 1) return bad('Check the numbers', 'The return and step-up cannot be negative.');
      const years = Math.round(v.years);
      const s = sip(v.monthly, v.rate, years, v.step);
      const gain = s.value - s.invested;
      const b = board(o), x = b.x;
      b.money('Invested', s.invested);
      b.money('Estimated returns', gain);
      b.money('Future value', s.value);
      const big = b.tooBig('Try a smaller amount, a lower return, a smaller step-up or fewer years.');
      if (big) return big;
      const rows: Row[] = [['Months of investing', x.num(years * 12, 0)]];
      if (v.step > 0) rows.push(['Monthly investment in the last year', x.cash(s.lastMonthly)]);
      rows.push(['Returns as a share of the value', x.pct(gain / s.value)], ['Value as a multiple of the invested', `${x.num(s.value / s.invested, 2)} times`]);
      const stepped = v.step > 0;
      return {
        message: note('Returns are not guaranteed', 'This assumes the same return every month and investing at the start of each month. Real returns rise and fall.'),
        stats: b.stats,
        rows: b.rows(rows),
        output: tsv(['Year', ...(stepped ? ['Monthly'] : []), 'Invested', 'Returns', 'Value'],
          s.table.map((r) => [r.year, ...(stepped ? [plain(r.monthly)] : []), plain(r.totalInvested), plain(r.value - r.totalInvested), plain(r.value)])),
        outputName: 'sip-by-year.tsv',
      };
    },
  }),

  'savings-goal-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'time', [['time', 'Time to reach it'], ['deposit', 'Deposit needed']]),
      dec('goal', 'Goal', 0, 1e12, 10000),
      dec('current', 'Current savings', 0, 1e12, 1000),
      dec('deposit', 'Monthly deposit', 0, 1e10, 300, 0.01, '', (o) => o.mode !== 'deposit'),
      dec('years', 'Years', 0.5, 100, 3, 0.5, '', (o) => o.mode === 'deposit'),
      dec('rate', 'Interest rate', 0, 100, 4, 0.1, RATE),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['goal', 'current', 'deposit', 'years', 'rate']);
      if (!v) return CHECK;
      if (v.goal <= 0) return bad('Enter your goal');
      if (v.current < 0 || v.deposit < 0 || v.rate < 0) return bad('Check the numbers', 'Amounts and the rate cannot be negative.');
      const b = board(o), x = b.x;
      if (v.current >= v.goal) return { message: { tone: 'success', title: 'You have already reached your goal', text: `Your savings of ${x.cash(v.current)} meet the goal of ${x.cash(v.goal)}.` } };
      if (o.mode === 'deposit') {
        if (v.years <= 0) return bad('Enter the number of years');
        const months = Math.max(1, Math.round(v.years * 12));
        const d = depositForGoal(v.goal, v.current, v.rate, months);
        if (d <= 0) {
          const grown = v.current * Math.pow(1 + v.rate / 1200, months);
          b.money('Monthly deposit needed', 0);
          return { message: { tone: 'success', title: 'No deposits needed', text: `At this rate your current savings grow to ${x.cash(grown)} in ${monthsText(months)}.` }, stats: b.stats };
        }
        b.money('Monthly deposit needed', d);
        b.money('Total deposited', d * months);
        b.money('Interest earned', v.goal - v.current - d * months);
        const big = b.tooBig();
        if (big) return big;
        return { message: SAVINGS_NOTE, stats: b.stats, rows: b.rows([['Months of saving', x.num(months, 0)], ['Goal reached in', monthFromNow(months)]]) };
      }
      const hit = monthsToGoal(v.goal, v.current, v.deposit, v.rate);
      if (!hit) {
        if (v.deposit === 0 && (v.rate === 0 || v.current === 0)) return bad('These savings will not grow', 'Add a monthly deposit or an interest rate.');
        return bad('This would take more than 100 years', 'Try a larger monthly deposit.');
      }
      const deposited = v.deposit * hit.months;
      b.text('Time to reach the goal', monthsText(hit.months));
      b.money('Total deposited', deposited);
      b.money('Interest earned', hit.balance - v.current - deposited);
      const big = b.tooBig();
      if (big) return big;
      return { message: SAVINGS_NOTE, stats: b.stats, rows: b.rows([['Months of saving', x.num(hit.months, 0)], ['Balance at the end', x.cash(hit.balance)], ['Goal reached in', monthFromNow(hit.months)]]) };
    },
  }),

  'inflation-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('amount', 'Amount', 0, 1e12, 1000),
      dec('rate', 'Inflation rate', -50, 100, 3, 0.1, RATE),
      num('years', 'Years', 1, 100, 10),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['amount', 'rate', 'years']);
      if (!v) return CHECK;
      if (v.amount <= 0) return bad('Enter an amount');
      if (v.rate <= -100 || v.years < 1) return bad('Check the numbers');
      const years = Math.round(v.years), r = v.rate / 100;
      const grow = Math.pow(1 + r, years);
      const b = board(o), x = b.x;
      const a = x.cash(v.amount);
      b.money('Future cost', v.amount * grow);
      b.money('Buying power', v.amount / grow);
      b.text(r >= 0 ? 'Prices rise by' : 'Prices fall by', x.pct(Math.abs(grow - 1)));
      const big = b.tooBig('Try a smaller amount, a lower rate or fewer years.');
      if (big) return big;
      const rows: Row[] = [[r >= 0 ? 'Money loses' : 'Money gains', x.pct(Math.abs(1 - 1 / grow))]];
      if (r > 0) rows.push(['Prices double in', yearsText(LN2 / Math.log(1 + r), 1)]);
      const table = Array.from({ length: years }, (_, i) => { const g = Math.pow(1 + r, i + 1); return [i + 1, plain(v.amount * g), plain(v.amount / g)]; });
      return {
        message: note(`What ${a} means in ${years} ${years === 1 ? 'year' : 'years'}`,
          `Something that costs ${a} today would cost about ${x.cash(v.amount * grow)}, and ${a} in cash would buy ${r > 0 ? 'only ' : ''}what ${x.cash(v.amount / grow)} buys today. This uses one average rate.`),
        stats: b.stats,
        rows: b.rows(rows),
        output: tsv(['Year', 'Cost', 'Buying power'], table),
        outputName: 'inflation-by-year.tsv',
      };
    },
  }),

  'cagr-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('start', 'Start value', 0, 1e15, 10000),
      dec('end', 'End value', 0, 1e15, 20000),
      dec('years', 'Years', 0, 1000, 5, 0.5),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['start', 'end', 'years']);
      if (!v) return CHECK;
      if (v.start <= 0) return bad('The start value must be more than 0', 'Growth cannot be measured from zero or below.');
      if (v.end < 0) return bad('The end value cannot be negative');
      if (v.years <= 0) return bad('Enter the number of years');
      const c = cagr(v.start, v.end, v.years);
      if (!Number.isFinite(c) || c > 1e4) return bad('That is too fast to show as a yearly rate', 'Growth of more than 1,000,000% a year usually means the period is very short. A yearly rate makes sense over a year or more.');
      const b = board(o), x = b.x;
      // Values below 1 keep more decimals, so a start of 0.0008 is not shown as 0.
      const val = (n: number) => x.num(n, Math.abs(n) < 1 ? 6 : 2);
      b.text('CAGR', x.pct(c));
      b.text('Total growth', x.pct(v.end / v.start - 1));
      b.text('Multiple', `${x.num(v.end / v.start, 2)}×`);
      const rows: Row[] = [['Change in value', val(v.end - v.start)], ['Start value', val(v.start)], ['End value', val(v.end)]];
      const doubling = c > 0 ? LN2 / Math.log(1 + c) : 0;
      if (doubling >= 0.05) rows.push(['Doubling time at this rate', yearsText(doubling, 1)]);
      return {
        message: note('A smoothed rate', `${val(v.start)} growing by ${x.pct(c)} every year for ${yearsText(v.years)} reaches ${val(v.end)}. The real value may have risen and fallen along the way.`),
        stats: b.stats,
        rows: b.rows(rows),
      };
    },
  }),

  'rule-of-72-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Start from', 'rate', [['rate', 'Interest rate'], ['years', 'Years']]),
      dec('rate', 'Interest rate', 0, 100, 8, 0.1, RATE, (o) => o.mode !== 'years'),
      dec('years', 'Years to double', 0, 1000, 9, 0.5, '', (o) => o.mode === 'years'),
    ],
    run: (_s, o) => {
      const v = nums(o, ['rate', 'years']);
      if (!v) return CHECK;
      const b = board({ style: 'intl' }), x = b.x;
      const msg = note('A quick estimate', 'The rule of 72 is closest for rates from about 6% to 10%. The exact figure assumes interest is added once a year.');
      if (o.mode === 'years') {
        if (v.years <= 0) return bad('Enter the number of years', 'Money cannot double in no time.');
        if (v.years < 1) return bad('Enter 1 year or more', 'The rule of 72 is meant for ordinary rates, which take a year or more to double money.');
        const approx = 72 / v.years, exact = exactRateToDouble(v.years);
        b.text('Rate needed (rule of 72)', `${x.num(approx, 2)}%`);
        b.text('Exact rate', `${x.num(exact, 2)}%`);
        return {
          message: msg,
          stats: b.stats,
          rows: b.rows([['Rule of 70', `${x.num(70 / v.years, 2)}%`], ['Difference from exact', `${x.num(Math.abs(approx - exact), 2)} percentage points`]]),
        };
      }
      if (v.rate <= 0) return bad('Enter a rate above 0%', 'At 0% money never doubles.');
      const approx = 72 / v.rate, exact = exactDoubling(v.rate);
      b.text('Years to double (rule of 72)', x.num(approx, 2));
      b.text('Exact years', x.num(exact, 2));
      return {
        message: msg,
        stats: b.stats,
        rows: b.rows([['Rule of 70', yearsText(70 / v.rate)], ['Rule of 69.3', yearsText(69.3 / v.rate)], ['Difference from exact', yearsText(Math.abs(approx - exact))]]),
      };
    },
  }),

  'discount-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('price', 'Price', 0, 1e12, 80),
      dec('off', 'Discount', 0, 100, 25, 0.5, '%'),
      dec('off2', 'Second discount', 0, 100, 0, 0.5, '%'),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['price', 'off', 'off2']);
      if (!v) return CHECK;
      if (v.price <= 0) return bad('Enter the price');
      if ([v.off, v.off2].some((d) => d < 0 || d > 100)) return bad('Discounts go from 0% to 100%');
      const d1 = v.off / 100, d2 = v.off2 / 100;
      const after1 = v.price * (1 - d1), sale = after1 * (1 - d2);
      const eff = 1 - (1 - d1) * (1 - d2);
      const b = board(o), x = b.x;
      b.money('Sale price', sale);
      b.money('You save', v.price - sale);
      b.text('Effective discount', x.pct(eff));
      const big = b.tooBig();
      if (big) return big;
      const rows: Row[] = [['Original price', x.cash(v.price)], ['First discount takes off', x.cash(v.price * d1)]];
      if (d2 > 0) rows.push(['Price after the first discount', x.cash(after1)], ['Second discount takes off', x.cash(after1 * d2)]);
      return {
        message: d2 > 0 && d1 > 0 ? note(`${x.pct(d1)} and then ${x.pct(d2)} off is ${x.pct(eff)} off`, `Not ${x.pct(d1 + d2)}: the second discount applies to the already lower price.`) : undefined,
        stats: b.stats,
        rows: b.rows(rows),
      };
    },
  }),

  'tip-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('bill', 'Bill', 0, 1e10, 50),
      dec('tip', 'Tip', 0, 100, 15, 0.5, '%'),
      num('people', 'People', 1, 100, 1),
      tog('round', 'Round up each share', false),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['bill', 'tip', 'people']);
      if (!v) return CHECK;
      if (v.bill <= 0) return bad('Enter the bill amount');
      const people = Math.round(v.people);
      if (v.tip < 0 || people < 1) return bad('Check the numbers', 'The tip cannot be negative, and at least 1 person pays.');
      const exactTotal = v.bill * (1 + v.tip / 100);
      // Rounding up works in whole units (no cents), share by share.
      const share = o.round ? Math.ceil(exactTotal / people - 1e-9) : exactTotal / people;
      const total = o.round ? share * people : exactTotal;
      const tip = total - v.bill;
      const b = board(o), x = b.x;
      b.money('Tip', tip);
      b.money('Total', total);
      if (people > 1) b.money('Each person pays', share);
      const big = b.tooBig();
      if (big) return big;
      const rows: Row[] = [['Bill', x.cash(v.bill)]];
      if (people > 1) rows.push(['Bill per person', x.cash(v.bill / people)], ['Tip per person', x.cash(tip / people)]);
      if (o.round) rows.push(['Rounding adds', x.cash(total - exactTotal)], ['Tip with rounding', x.pct(tip / v.bill)]);
      return { stats: b.stats, rows: b.rows(rows) };
    },
  }),

  'split-bill-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('bill', 'Bill', 0, 1e10, 120),
      dec('tax', 'Tax', 0, 100, 5, 0.5, '%'),
      dec('tip', 'Tip', 0, 100, 10, 0.5, '%'),
      num('people', 'People', 1, 1000, 4),
      tog('tipAfterTax', 'Tip on the bill with tax', false),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['bill', 'tax', 'tip', 'people']);
      if (!v) return CHECK;
      if (v.bill <= 0) return bad('Enter the bill amount');
      const people = Math.round(v.people);
      if (v.tax < 0 || v.tip < 0 || people < 1) return bad('Check the numbers', 'Tax and tip cannot be negative, and at least 1 person pays.');
      const tax = (v.bill * v.tax) / 100;
      const tip = ((o.tipAfterTax ? v.bill + tax : v.bill) * v.tip) / 100;
      const total = v.bill + tax + tip;
      // Shares in whole cents. When the total does not divide evenly, a few people pay one cent more.
      const cents = Math.round(total * 100);
      const base = Math.floor(cents / people), extra = cents - base * people;
      const b = board(o), x = b.x;
      b.money('Each person pays', base / 100);
      b.money('Total', total);
      b.money('Tax', tax);
      b.money('Tip', tip);
      const big = b.tooBig();
      if (big) return big;
      const rows: Row[] = [['Bill per person', x.cash(v.bill / people)], ['Tax per person', x.cash(tax / people)], ['Tip per person', x.cash(tip / people)]];
      if (extra > 0) rows.push(['So the total adds up', `${extra} ${extra === 1 ? 'person pays' : 'people pay'} ${x.cash((base + 1) / 100)}`]);
      return { stats: b.stats, rows: b.rows(rows) };
    },
  }),

  'unit-price-calculator': () => ({
    input: 'none', live: true,
    // One line per pack on wide screens: price, size, unit and how many items of that size are in the pack.
    options: [
      ...PACKS.flatMap((p, i) => {
        const [price, size, unit] = PACK_DEFAULTS[i];
        const shown = i < 2 ? undefined : (o: Options) => i < Number(o.packs);
        return [
          dec(`price${p}`, `Pack ${p} price`, 0, 1e9, price, 0.01, '', shown),
          dec(`size${p}`, `Pack ${p} size`, 0, 1e9, size, 0.1, '', shown),
          sel(`unit${p}`, `Pack ${p} unit`, unit, [['g', 'g'], ['kg', 'kg'], ['ml', 'ml'], ['l', 'litres'], ['pieces', 'pieces']], shown),
          num(`count${p}`, `Pack ${p} items`, 1, 10000, 1, '', shown),
        ];
      }),
      seg('packs', 'Packs to compare', '2', [['2', '2'], ['3', '3'], ['4', '4']]),
      styleOption(),
    ],
    run: (_s, o) => {
      const count = Math.min(4, Math.max(2, Number(o.packs) || 2));
      const packs = PACKS.slice(0, count).map((p) => {
        const key = String(o[`unit${p}`]);
        return { p, price: Number(o[`price${p}`]), size: Number(o[`size${p}`]), items: Math.round(Number(o[`count${p}`] ?? 1)), key, unit: UNITS[key] ?? UNITS.g };
      });
      for (const k of packs) {
        if (![k.price, k.size, k.items].every(Number.isFinite) || k.price <= 0 || k.size <= 0) return bad(`Enter a price and size for pack ${k.p}`);
        if (k.items < 1) return bad(`Pack ${k.p} needs at least 1 item`);
      }
      if (new Set(packs.map((k) => k.unit.kind)).size > 1) {
        return bad('These packs cannot be compared', 'Some are sold by weight, volume or count and others are not. Choose units of the same kind, such as g and kg.');
      }
      const kind = packs[0].unit.kind;
      const per = kind === 'count' ? { label: 'piece', qty: 1 }
        : kind === 'weight' ? (packs.some((k) => k.key === 'kg') ? { label: 'kg', qty: 1000 } : { label: '100 g', qty: 100 })
          : (packs.some((k) => k.key === 'l') ? { label: 'litre', qty: 1000 } : { label: '100 ml', qty: 100 });
      const priced = packs.map((k) => ({ ...k, each: (k.price / (k.items * k.size * k.unit.base)) * per.qty }));
      const best = Math.min(...priced.map((k) => k.each)), worst = Math.max(...priced.map((k) => k.each));
      const same = (a: number, c: number) => Math.abs(a - c) <= 1e-9 * Math.max(a, c);
      const winners = priced.filter((k) => same(k.each, best));
      const dearest = priced.find((k) => same(k.each, worst))!;
      const b = board(o), x = b.x;
      const show = (n: number) => (n < 1 ? x.fine(n) : x.cash(n));
      b.text('Best value', winners.length === priced.length ? 'All the same' : winners.length === 1 ? `Pack ${winners[0].p}` : `Packs ${winners.map((k) => k.p).join(' and ')}`);
      b.text(`Price per ${per.label}`, show(best));
      if (!same(best, worst)) b.text(`Cheaper than pack ${dearest.p}`, x.pct(1 - best / worst));
      return {
        stats: b.stats,
        rows: b.rows(priced.map((k) => {
          const amount = `${x.num(k.size, 3)} ${k.size === 1 ? k.unit.one : k.unit.many}`;
          return [`Pack ${k.p} (${k.items > 1 ? `${x.num(k.items, 0)} × ${amount}` : amount})`,
            `${show(k.each)} per ${per.label}${same(k.each, best) && winners.length < priced.length ? ', best value' : ''}`] as Row;
        })),
      };
    },
  }),

  'vat-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'add', [['add', 'Add tax'], ['remove', 'Remove tax']]),
      dec('net', 'Amount before tax', 0, 1e12, 100, 0.01, '', (o) => o.mode !== 'remove'),
      dec('gross', 'Amount with tax', 0, 1e12, 120, 0.01, '', (o) => o.mode === 'remove'),
      dec('rate', 'Tax rate', 0, 100, 20, 0.5, '%'),
      sel('name', 'Tax name', 'VAT', [['VAT', 'VAT'], ['GST', 'GST'], ['Sales tax', 'Sales tax']]),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['net', 'gross', 'rate']);
      if (!v) return CHECK;
      if (v.rate < 0) return bad('The tax rate cannot be negative');
      const r = v.rate / 100;
      const net = o.mode === 'remove' ? v.gross / (1 + r) : v.net;
      const gross = o.mode === 'remove' ? v.gross : v.net * (1 + r);
      if (net < 0 || gross < 0) return bad('The amount cannot be negative');
      const tax = gross - net;
      const name = ['VAT', 'GST', 'Sales tax'].includes(String(o.name)) ? String(o.name) : 'VAT';
      const b = board(o), x = b.x;
      b.money('Net, before tax', net);
      b.money(`${name} at ${x.num(v.rate, 2)}%`, tax);
      b.money('Gross, with tax', gross);
      const big = b.tooBig();
      if (big) return big;
      const rows: Row[] = [];
      if (gross > 0) rows.push([`${name} as a share of the gross`, x.pct(tax / gross)]);
      if (name === 'GST') rows.push(['CGST (half, within one state)', x.cash(tax / 2)], ['SGST (half, within one state)', x.cash(tax / 2)], ['IGST (between states)', x.cash(tax)]);
      const all = b.rows(rows);
      return { stats: b.stats, rows: all.length ? all : undefined };
    },
  }),

  'salary-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('pay', 'Pay', 0, 1e12, 25),
      sel('period', 'Paid per', 'hour', [['hour', 'Hour'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']]),
      dec('hours', 'Hours per week', 1, 168, 40, 0.5),
      dec('days', 'Days per week', 1, 7, 5, 0.5),
      dec('weeks', 'Weeks per year', 1, 52, 52, 1),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['pay', 'hours', 'days', 'weeks']);
      if (!v) return CHECK;
      if (v.pay < 0) return bad('Pay cannot be negative');
      if (v.hours <= 0 || v.days <= 0 || v.weeks <= 0) return bad('Check the numbers', 'Hours, days and weeks must be more than 0.');
      if (v.days > 7 || v.weeks > 52.18) return bad('Check the numbers', 'A week has 7 days and a year about 52 weeks.');
      if (v.hours > v.days * 24) return bad('More hours than the days allow', `${v.days} days hold at most ${v.days * 24} hours.`);
      const period = String(o.period);
      const yearly = period === 'hour' ? v.pay * v.hours * v.weeks
        : period === 'day' ? v.pay * v.days * v.weeks
          : period === 'week' ? v.pay * v.weeks
            : period === 'month' ? v.pay * 12 : v.pay;
      const weekly = yearly / v.weeks, hourly = yearly / (v.hours * v.weeks);
      const b = board(o), x = b.x;
      b.money('Yearly', yearly);
      b.money('Monthly', yearly / 12);
      b.money('Weekly', weekly);
      b.money('Hourly', hourly);
      const big = b.tooBig();
      if (big) return big;
      return {
        message: note('Before tax', 'Tax, other deductions, overtime and bonuses are not counted.'),
        stats: b.stats,
        // Every period, so each can be copied (the shortened headline amounts appear here in full).
        rows: [
          ['Hourly', x.cash(hourly)],
          ['Daily', x.cash(yearly / (v.days * v.weeks))],
          ['Weekly', x.cash(weekly)],
          ['Every two weeks', x.cash(weekly * 2)],
          ['Twice a month', x.cash(yearly / 24)],
          ['Monthly', x.cash(yearly / 12)],
          ['Quarterly', x.cash(yearly / 4)],
          ['Yearly', x.cash(yearly)],
          ['Hours worked a year', x.num(v.hours * v.weeks, 1)],
          ['Hours per working day', x.num(v.hours / v.days, 2)],
        ],
      };
    },
  }),

  'electricity-cost-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('watts', 'Power', 0, 1e7, 100, 1, 'W'),
      dec('hours', 'Hours per day', 0, 24, 5, 0.5),
      dec('price', 'Price per kWh', 0, 1000, 0.15, 0.01),
      num('count', 'Number of devices', 1, 10000, 1),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['watts', 'hours', 'price', 'count']);
      if (!v) return CHECK;
      if (v.watts < 0 || v.price < 0 || v.hours < 0 || v.count < 1) return bad('Check the numbers', 'Power, hours and price cannot be negative.');
      if (v.hours > 24) return bad('A day has 24 hours');
      const devices = Math.round(v.count);
      const kwhDay = (v.watts * v.hours * devices) / 1000;
      const kwhMonth = (kwhDay * 365) / 12, kwhYear = kwhDay * 365;
      const b = board(o), x = b.x;
      b.money('Per day', kwhDay * v.price, true);
      b.money('Per month', kwhMonth * v.price, true);
      b.money('Per year', kwhYear * v.price);
      b.text('Energy per year', `${x.num(kwhYear, 1)} kWh`);
      const big = b.tooBig();
      if (big) return big;
      return {
        message: note('Based on the power rating', 'Most devices use less than their rating most of the time. A month here is 365 ÷ 12 days.'),
        stats: b.stats,
        rows: b.rows([
          ['Energy per day', `${x.num(kwhDay, 3)} kWh`],
          ['Energy per month', `${x.num(kwhMonth, 2)} kWh`],
          ['Energy per year', `${x.num(kwhYear, 1)} kWh`],
          ['Cost per hour of use', x.num((v.watts * devices * v.price) / 1000, 4)],
        ]),
      };
    },
  }),

  'fuel-cost-calculator': () => ({
    input: 'none', live: true,
    options: [
      // Step 0.1 so phones offer a decimal point (12.5 km).
      dec('distance', 'Distance', 0, 1e7, 300, 0.1),
      seg('distUnit', 'Distance in', 'km', [['km', 'km'], ['mi', 'Miles']]),
      dec('economy', 'Fuel economy', 0, 1000, 6.5, 0.1),
      sel('ecoUnit', 'Economy in', 'l100', [['l100', 'L/100 km'], ['kml', 'km/L'], ['mpgus', 'mpg (US)'], ['mpguk', 'mpg (UK)']]),
      dec('price', 'Fuel price', 0, 1e5, 1.7, 0.01),
      sel('priceUnit', 'Price per', 'l', [['l', 'Litre'], ['usgal', 'US gallon'], ['ukgal', 'UK gallon']]),
      tog('ret', 'Return trip', false),
      num('people', 'People sharing', 1, 100, 1),
      styleOption(),
    ],
    run: (_s, o) => {
      const v = nums(o, ['distance', 'economy', 'price', 'people']);
      if (!v) return CHECK;
      if (v.economy <= 0) return bad('Enter the fuel economy');
      if (v.distance < 0 || v.price < 0 || v.people < 1) return bad('Check the numbers', 'Distance and price cannot be negative.');
      const miles = o.distUnit === 'mi';
      const trip = v.distance * (o.ret ? 2 : 1);
      const km = trip * (miles ? KM_PER_MILE : 1);
      const l100 = litresPer100(v.economy, String(o.ecoUnit));
      const litres = (km * l100) / 100;
      const perLitre = o.priceUnit === 'usgal' ? v.price / L_PER_US_GAL : o.priceUnit === 'ukgal' ? v.price / L_PER_UK_GAL : v.price;
      const cost = litres * perLitre;
      const people = Math.round(v.people);
      const b = board(o), x = b.x;
      b.money('Fuel cost', cost);
      b.text('Fuel used', `${x.num(litres, 2)} L`);
      if (people > 1) b.money('Each person pays', cost / people);
      if (trip > 0) b.text(`Cost per ${miles ? 'mile' : 'km'}`, x.num(cost / trip, 3));
      const big = b.tooBig();
      if (big) return big;
      return {
        stats: b.stats,
        rows: b.rows([
          ['Distance driven', `${x.num(trip, 1)} ${miles ? 'miles' : 'km'}`],
          ['Fuel used in US gallons', x.num(litres / L_PER_US_GAL, 2)],
          ['Fuel used in UK gallons', x.num(litres / L_PER_UK_GAL, 2)],
          ['Economy in L/100 km', x.num(l100, 2)],
          ['Economy in mpg (US)', x.num((100 * L_PER_US_GAL) / (KM_PER_MILE * l100), 1)],
          ['Economy in mpg (UK)', x.num((100 * L_PER_UK_GAL) / (KM_PER_MILE * l100), 1)],
          ['Price per litre', x.num(perLitre, 3)],
        ]),
      };
    },
  }),

  'amount-in-words': () => ({
    input: 'none', live: true,
    options: [
      txt('amount', 'Amount', '1250.75', 'For example 1250.75'),
      sel('currency', 'Currency', defaultCurrency(), Object.entries(CURRENCIES).map(([k, c]) => [k, c.name] as [string, string])),
      systemOption(),
      seg('cents', 'Decimal part as', 'words', [['words', 'Words'], ['fraction', 'xx/100']]),
      sel('letters', 'Letters', 'sentence', [['sentence', 'Sentence case'], ['title', 'Title Case'], ['upper', 'UPPER CASE'], ['lower', 'lower case']]),
      tog('first', 'Currency name first', false),
      tog('and', 'Add “and” (one hundred and five)', false),
      tog('only', 'End with “only”', false),
    ],
    run: (_s, o) => {
      const p = parseAmount(String(o.amount ?? ''));
      if ('error' in p) return p.error === 'empty' ? {} : bad('That is not an amount', p.error);
      const style = asStyle(o.style);
      if (p.whole >= 10n ** 15n) return bad('That amount is too large', `Amounts below ${groupDigits('1000000000000000', style)} can be written in words.`);
      const currency: Currency = String(o.currency) in CURRENCIES ? (String(o.currency) as Currency) : 'usd';
      const words = amountWords(p.whole, p.cents, { currency, system: style, and: Boolean(o.and), fraction: o.cents === 'fraction', first: Boolean(o.first), only: Boolean(o.only) });
      return {
        output: letterCase(words, String(o.letters)),
        outputName: 'amount-in-words.txt',
        rows: [['In figures', `${CURRENCIES[currency].symbol}${groupDigits(String(p.whole), style)}.${String(p.cents).padStart(2, '0')}`]],
      };
    },
  }),

  'number-to-words': () => ({
    input: 'none', live: true,
    options: [
      txt('number', 'Number', '1234.56', 'For example 1234.56'),
      systemOption(),
      tog('ordinal', 'Ordinal (first, second, third)', false),
      sel('letters', 'Letters', 'lower', [['lower', 'lower case'], ['sentence', 'Sentence case'], ['title', 'Title Case'], ['upper', 'UPPER CASE']]),
      tog('and', 'Add “and” (one hundred and five)', false),
    ],
    run: (_s, o) => {
      const p = parseNumber(String(o.number ?? ''));
      if ('error' in p) return p.error === 'empty' ? {} : bad('That is not a number', p.error);
      const style = asStyle(o.style);
      const limit = 10n ** 15n;
      if (p.int > limit || (p.int === limit && p.frac)) return bad('That number is too large', `Numbers up to ${groupDigits(String(limit), style)} (10 to the power of 15) can be written.`);
      if (p.frac.length > 30) return bad('Too many decimal places', 'Up to 30 digits after the point can be written.');
      let words = intWords(p.int, style, Boolean(o.and));
      let message: TextResult['message'];
      const wantOrdinal = Boolean(o.ordinal);
      if (wantOrdinal && (p.frac || p.negative)) message = { tone: 'warning', title: 'Only whole numbers from 0 up have an ordinal form', text: 'The number is written in words instead.' };
      else if (wantOrdinal) words = ordinalWords(words);
      if (p.frac) words += ` ${decimalWords(p.frac)}`;
      if (p.negative) words = `minus ${words}`;
      const figures = `${p.negative ? '-' : ''}${groupDigits(String(p.int), style)}${p.frac ? `.${p.frac}` : ''}`;
      const rows: Row[] = [['In figures', figures]];
      if (wantOrdinal && !message) rows.push(['Short form', `${groupDigits(String(p.int), style)}${ordinalSuffix(p.int)}`]);
      return { message, output: letterCase(words, String(o.letters)), outputName: 'number-in-words.txt', rows };
    },
  }),
};
