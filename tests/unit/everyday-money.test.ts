// Everyday money batch: the maths against hand-checked values, edge cases, and every engine's output.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/everyday-money';
import {
  amortize, amountWords, cagr, compound, defaultCurrency, defaultStyle, depositForGoal, exactDoubling, exactRateToDouble,
  formatter, groupDigits, headline, intWords, letterCase, monthsText, monthsToGoal, ordinalSuffix, ordinalWords, parseAmount, parseNumber,
  payment, sip, sum, tileFits, yearsText,
} from '@/engines/more/lib/everyday-money';

async function run(slug: string, o: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run('', { ...defaultOptions(engine), style: 'intl', ...o });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];

describe('loan maths', () => {
  it('matches a hand-checked EMI: 100,000 at 10% over 12 months is 8,791.59', () => {
    expect(payment(100000, 0.1 / 12, 12)).toBeCloseTo(8791.59, 2);
  });
  it('splits the loan evenly at a 0% rate', () => {
    expect(payment(120000, 0, 12)).toBe(10000);
    const plan = amortize(120000, 0, 12);
    expect(sum(plan.map((p) => p.interest))).toBe(0);
    expect(plan.at(-1)!.balance).toBe(0);
  });
  it('ends every schedule at exactly zero, with the principal fully repaid', () => {
    for (const [p, r, n] of [[100000, 0.1 / 12, 12], [280000, 0.065 / 12, 360], [20000, 0.07 / 52, 260], [1, 0.5, 3]]) {
      const plan = amortize(p, r, n);
      expect(plan).toHaveLength(n);
      expect(plan.at(-1)!.balance).toBe(0);
      expect(sum(plan.map((x) => x.principal))).toBeCloseTo(p, 6);
    }
  });
  it('stays finite for very large loans and rates', () => {
    expect(Number.isFinite(payment(1e12, 1 / 12, 600))).toBe(true);
    expect(Number.isFinite(payment(1e12, 1, 600))).toBe(true);
    expect(payment(1e12, 1, 5000)).toBe(1e12); // (1 + r)^n overflows: the payment is the interest alone
  });
});

describe('EMI Calculator', () => {
  it('shows the EMI, interest and total for 100,000 at 10% over 12 months', async () => {
    const r = await run('emi-calculator', { amount: 100000, rate: 10, unit: 'months', months: 12 });
    expect(stat(r, 'Monthly EMI')).toBe('8,791.59');
    expect(stat(r, 'Total interest')).toBe('5,499.06');
    expect(stat(r, 'Total payment')).toBe('105,499.06');
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('Month\tPrincipal\tInterest\tBalance');
    expect(lines).toHaveLength(13);
    expect(lines[1]).toBe('1\t7958.26\t833.33\t92041.74');
    expect(lines[12].endsWith('\t0.00')).toBe(true);
    expect(r.outputName).toBe('emi-schedule.tsv');
  });
  it('uses Indian grouping when asked', async () => {
    const r = await run('emi-calculator', { amount: 1000000, rate: 10, unit: 'years', years: 1, style: 'indian' });
    expect(stat(r, 'Monthly EMI')).toBe('87,915.89');
    // Ten lakh and more: whole rupees in the tile, the exact amount in the rows.
    expect(stat(r, 'Total payment')).toBe('10,54,991');
    expect(row(r, 'Total payment')).toBe('10,54,990.65');
    expect(row(r, 'Monthly EMI')).toBeUndefined();
  });
  it('handles a 0% rate and refuses an empty loan', async () => {
    const r = await run('emi-calculator', { amount: 120000, rate: 0, unit: 'months', months: 12 });
    expect(stat(r, 'Monthly EMI')).toBe('10,000.00');
    expect(stat(r, 'Total interest')).toBe('0.00');
    expect((await run('emi-calculator', { amount: 0 })).message?.tone).toBe('danger');
  });
});

describe('Loan and Mortgage calculators', () => {
  it('works out fortnightly loan payments', async () => {
    const f = await run('loan-calculator', { amount: 20000, rate: 7, unit: 'years', years: 5, freq: 'fortnightly' });
    expect(stat(f, 'Fortnightly payment')).toBe('182.54');
    expect(row(f, 'Number of payments')).toBe('130');
    expect(row(f, 'Per month, on average')).toBe('395.51'); // 182.5415 × 26 ÷ 12
  });
  it('works out monthly and weekly loan payments', async () => {
    const m = await run('loan-calculator', { amount: 20000, rate: 7, unit: 'years', years: 5, freq: 'monthly' });
    expect(stat(m, 'Monthly payment')).toBe('396.02');
    expect(stat(m, 'Total interest')).toBe('3,761.44');
    const w = await run('loan-calculator', { amount: 20000, rate: 7, unit: 'years', years: 5, freq: 'weekly' });
    expect(stat(w, 'Weekly payment')).toBe('91.22');
    expect(row(w, 'Number of payments')).toBe('260');
    expect(w.output!.split('\n')).toHaveLength(261);
  });
  it('adds tax and insurance to principal and interest', async () => {
    const r = await run('mortgage-calculator', { price: 350000, downAs: 'pct', downPct: 20, rate: 6.5, years: 30, tax: 3000, insurance: 1200 });
    expect(stat(r, 'Monthly payment')).toBe('2,119.79');
    expect(stat(r, 'Principal and interest')).toBe('1,769.79');
    expect(stat(r, 'Loan amount')).toBe('280,000.00');
    expect(stat(r, 'Total interest')).toBe('357,124.57');
    expect(row(r, 'Down payment')).toBe('70,000.00 (20%)');
    expect(row(r, 'Property tax per month')).toBe('250.00');
    expect(row(r, 'Total cost over the term')).toBe('833,124.57'); // 70,000 down + 637,124.57 repaid + 4,200 × 30
    const lines = r.output!.split('\n');
    expect(lines).toHaveLength(31);
    expect(lines[1]).toBe('1\t3129.63\t18107.85\t276870.37');
    expect(lines[30].endsWith('\t0.00')).toBe(true);
    // Costs left at 0 are not listed.
    const bare = await run('mortgage-calculator', { tax: 0, insurance: 0 });
    expect(row(bare, 'Property tax per month')).toBeUndefined();
    expect(row(bare, 'Home insurance per month')).toBeUndefined();
  });
  it('takes the down payment as an amount, and refuses one above the price', async () => {
    const r = await run('mortgage-calculator', { price: 350000, downAs: 'amount', down: 50000, rate: 0, years: 25, tax: 0, insurance: 0 });
    expect(stat(r, 'Monthly payment')).toBe('1,000.00');
    expect(stat(r, 'Principal and interest')).toBeUndefined();
    expect((await run('mortgage-calculator', { price: 100, downAs: 'amount', down: 200 })).message?.tone).toBe('danger');
    expect((await run('mortgage-calculator', { price: 100, downAs: 'pct', downPct: 100 })).message?.title).toBe('No loan needed');
  });
});

describe('growth', () => {
  it('compounds 10,000 at 5% for 10 years for each compounding choice', () => {
    expect(compound(10000, 5, 10, 1, 0).balance).toBeCloseTo(16288.95, 2);
    expect(compound(10000, 5, 10, 4, 0).balance).toBeCloseTo(16436.19, 2);
    expect(compound(10000, 5, 10, 12, 0).balance).toBeCloseTo(16470.09, 2);
    expect(compound(10000, 5, 10, 365, 0).balance).toBeCloseTo(16486.65, 2);
  });
  it('adds monthly deposits at the end, or the start, of each month', () => {
    expect(compound(10000, 5, 10, 12, 100).balance).toBeCloseTo(31998.32, 2);
    expect(compound(10000, 5, 10, 12, 100, true).balance).toBeCloseTo(32063.02, 2);
    const flat = compound(10000, 0, 10, 12, 100);
    expect(flat.balance).toBe(22000);
    expect(flat.totalInterest).toBe(0);
  });
  it('shows the compound interest result with a year-by-year table', async () => {
    const r = await run('compound-interest-calculator', { principal: 10000, rate: 5, years: 10, compound: 'monthly', monthly: 100 });
    expect(stat(r, 'Final balance')).toBe('31,998.32');
    expect(stat(r, 'Total contributions')).toBe('22,000.00');
    expect(stat(r, 'Total interest')).toBe('9,998.32');
    expect(r.output!.split('\n')).toHaveLength(11);
    expect(r.output!.split('\n')[0]).toBe('Year\tContributions\tInterest\tBalance');
    expect(r.output!.split('\n')[10]).toBe('10\t22000.00\t9998.32\t31998.32');
  });
  it('matches the usual SIP figure: 5,000 a month at 12% for 10 years', async () => {
    expect(sip(5000, 12, 10).value).toBeCloseTo(1161695.38, 2);
    const r = await run('sip-calculator', { monthly: 5000, rate: 12, years: 10, step: 0, style: 'indian' });
    expect(stat(r, 'Invested')).toBe('6,00,000.00');
    expect(stat(r, 'Future value')).toBe('11,61,695');
    expect(row(r, 'Future value')).toBe('11,61,695.38');
    expect(r.output!.split('\n')[0]).toBe('Year\tInvested\tReturns\tValue');
    expect(stat(r, 'Estimated returns')).toBe('5,61,695.38');
  });
  it('steps a SIP up each year', () => {
    const s = sip(1000, 12, 2, 10);
    expect(s.value).toBeCloseTo(28524.13, 2);
    expect(s.invested).toBeCloseTo(25200, 6);
    expect(s.lastMonthly).toBeCloseTo(1100, 6);
  });
  it('grows money with simple interest in years, months and days', async () => {
    expect(stat(await run('simple-interest-calculator', { principal: 10000, rate: 5, unit: 'years', time: 3 }), 'Interest')).toBe('1,500.00');
    expect(stat(await run('simple-interest-calculator', { principal: 10000, rate: 5, unit: 'months', time: 18 }), 'Total amount')).toBe('10,750.00');
    expect(stat(await run('simple-interest-calculator', { principal: 10000, rate: 5, unit: 'days', time: 365 }), 'Interest')).toBe('500.00');
    expect((await run('simple-interest-calculator', { unit: 'years', time: 500 })).message?.tone).toBe('danger');
  });
});

describe('savings goals', () => {
  it('counts the months to a goal', () => {
    expect(monthsToGoal(10000, 1000, 300, 0)).toEqual({ months: 30, balance: 10000 });
    expect(monthsToGoal(10000, 1000, 300, 4)?.months).toBe(29); // 28.34 months, so the 29th deposit reaches it
    expect(monthsToGoal(10000, 0, 0, 5)).toBeNull();
    expect(monthsToGoal(100, 100, 0, 0)?.months).toBe(0);
  });
  it('finds the deposit needed', () => {
    expect(depositForGoal(10000, 1000, 0, 36)).toBe(250);
    expect(depositForGoal(10000, 1000, 4, 36)).toBeCloseTo(232.38, 2);
  });
  it('explains the result or why there is none', async () => {
    const t = await run('savings-goal-calculator', { mode: 'time', goal: 10000, current: 1000, deposit: 300, rate: 0 });
    expect(stat(t, 'Time to reach the goal')).toBe('2 years 6 months');
    expect(stat(t, 'Interest earned')).toBe('0.00');
    expect(t.message?.title).toBe('Deposits at the end of each month');
    const d = await run('savings-goal-calculator', { mode: 'deposit', goal: 10000, current: 1000, years: 3, rate: 4 });
    expect(stat(d, 'Monthly deposit needed')).toBe('232.38');
    expect(stat(d, 'Total deposited')).toBe('8,365.77');
    expect(stat(d, 'Interest earned')).toBe('634.23');
    expect((await run('savings-goal-calculator', { mode: 'time', deposit: 0, rate: 0 })).message?.tone).toBe('danger');
    expect((await run('savings-goal-calculator', { mode: 'time', goal: 100, current: 200 })).message?.tone).toBe('success');
    expect((await run('savings-goal-calculator', { mode: 'deposit', goal: 1000, current: 999, years: 50, rate: 5 })).message?.title).toBe('No deposits needed');
  });
  it('writes month counts in words', () => {
    expect(monthsText(1)).toBe('1 month');
    expect(monthsText(12)).toBe('1 year');
    expect(monthsText(30)).toBe('2 years 6 months');
  });
});

describe('rates', () => {
  it('works out inflation both ways', async () => {
    const r = await run('inflation-calculator', { amount: 1000, rate: 3, years: 10 });
    expect(stat(r, 'Future cost')).toBe('1,343.92');
    expect(stat(r, 'Buying power')).toBe('744.09');
    expect(stat(r, 'Prices rise by')).toBe('34.39%');
    const flat = await run('inflation-calculator', { amount: 1000, rate: 0, years: 10 });
    expect(stat(flat, 'Future cost')).toBe('1,000.00');
  });
  it('works out CAGR, including a total loss', async () => {
    expect(cagr(10000, 20000, 5)).toBeCloseTo(0.148698, 6);
    const r = await run('cagr-calculator', { start: 10000, end: 20000, years: 5 });
    expect(stat(r, 'CAGR')).toBe('14.87%');
    expect(stat(r, 'Total growth')).toBe('100%');
    expect(stat(await run('cagr-calculator', { start: 100, end: 0, years: 2 }), 'CAGR')).toBe('-100%');
    expect((await run('cagr-calculator', { start: 0, end: 10, years: 2 })).message?.tone).toBe('danger');
    expect((await run('cagr-calculator', { start: 10, end: 10, years: 0 })).message?.tone).toBe('danger');
  });
  it('keeps small start values and sends huge percentages to the rows', async () => {
    // 0.0008 to 100,000 in 15 years: the CAGR fits a tile, the 12.5 billion % growth does not.
    const r = await run('cagr-calculator', { start: 0.0008, end: 100000, years: 15 });
    expect(stat(r, 'CAGR')).toBe('246.57%');
    expect(stat(r, 'Total growth')).toBeUndefined();
    expect(row(r, 'Total growth')).toBe('12,499,999,900%');
    expect(row(r, 'Start value')).toBe('0.0008');
    expect(r.message?.text).toContain('0.0008 growing by 246.57%');
    const fast = await run('cagr-calculator', { start: 0.01, end: 1e15, years: 0.5 });
    expect(fast.message?.title).toBe('That is too fast to show as a yearly rate');
    const indian = await run('cagr-calculator', { start: 100, end: 10000000, years: 20, style: 'indian' });
    expect(stat(indian, 'Total growth')).toBe('99,99,900%');
  });
  it('says "1 year", not "1 years"', async () => {
    expect(row(await run('inflation-calculator', { rate: 100 }), 'Prices double in')).toBe('1 year');
    expect(row(await run('rule-of-72-calculator', { mode: 'rate', rate: 70 }), 'Rule of 70')).toBe('1 year');
    expect(row(await run('cagr-calculator', { start: 1, end: 4, years: 2 }), 'Doubling time at this rate')).toBe('1 year');
  });
  it('compares the rule of 72 with the exact answer', async () => {
    expect(exactDoubling(8)).toBeCloseTo(9.0065, 4);
    expect(exactRateToDouble(9)).toBeCloseTo(8.006, 3);
    const r = await run('rule-of-72-calculator', { mode: 'rate', rate: 8 });
    expect(stat(r, 'Years to double (rule of 72)')).toBe('9');
    expect(stat(r, 'Exact years')).toBe('9.01');
    const y = await run('rule-of-72-calculator', { mode: 'years', years: 9 });
    expect(stat(y, 'Rate needed (rule of 72)')).toBe('8%');
    expect(stat(y, 'Exact rate')).toBe('8.01%');
    expect((await run('rule-of-72-calculator', { mode: 'rate', rate: 0 })).message?.tone).toBe('danger');
    expect((await run('rule-of-72-calculator', { mode: 'years', years: 0.01 })).message?.title).toBe('Enter 1 year or more');
  });
});

describe('shopping and bills', () => {
  it('stacks two discounts', async () => {
    const one = await run('discount-calculator', { price: 80, off: 25, off2: 0 });
    expect([stat(one, 'Sale price'), stat(one, 'You save'), stat(one, 'Effective discount')]).toEqual(['60.00', '20.00', '25%']);
    const two = await run('discount-calculator', { price: 100, off: 20, off2: 10 });
    expect(stat(two, 'Sale price')).toBe('72.00');
    expect(stat(two, 'Effective discount')).toBe('28%');
    expect(two.message?.title).toBe('20% and then 10% off is 28% off');
  });
  it('works out a tip, rounding each share up', async () => {
    const r = await run('tip-calculator', { bill: 50, tip: 15, people: 1, round: false });
    expect([stat(r, 'Tip'), stat(r, 'Total')]).toEqual(['7.50', '57.50']);
    const s = await run('tip-calculator', { bill: 50, tip: 15, people: 3, round: true });
    expect([stat(s, 'Each person pays'), stat(s, 'Total'), stat(s, 'Tip')]).toEqual(['20.00', '60.00', '10.00']);
    expect(row(s, 'Rounding adds')).toBe('2.50');
  });
  it('splits a bill in whole cents', async () => {
    const r = await run('split-bill-calculator', { bill: 100, tax: 0, tip: 0, people: 3 });
    expect(stat(r, 'Each person pays')).toBe('33.33');
    expect(row(r, 'So the total adds up')).toBe('1 person pays 33.34');
    const t = await run('split-bill-calculator', { bill: 100, tax: 10, tip: 10, people: 4, tipAfterTax: true });
    expect([stat(t, 'Tax'), stat(t, 'Tip'), stat(t, 'Total'), stat(t, 'Each person pays')]).toEqual(['10.00', '11.00', '121.00', '30.25']);
  });
  it('finds the best value pack across g and kg', async () => {
    const r = await run('unit-price-calculator', { packs: '2', priceA: 3.5, sizeA: 500, unitA: 'g', priceB: 6, sizeB: 1, unitB: 'kg' });
    expect(stat(r, 'Best value')).toBe('Pack B');
    expect(stat(r, 'Price per kg')).toBe('6.00');
    expect(stat(r, 'Cheaper than pack A')).toBe('14.29%');
    expect(row(r, 'Pack A (500 g)')).toBe('7.00 per kg');
    expect(row(r, 'Pack B (1 kg)')).toBe('6.00 per kg, best value');
    const multi = await run('unit-price-calculator', { packs: '2', priceA: 2.99, sizeA: 330, unitA: 'ml', countA: 6, priceB: 1.5, sizeB: 1, unitB: 'l', countB: 1 });
    expect(stat(multi, 'Best value')).toBe('Pack B');
    expect(row(multi, 'Pack A (6 × 330 ml)')).toBe('1.51 per litre');
    const pieces = await run('unit-price-calculator', { packs: '3', priceA: 1, sizeA: 4, unitA: 'pieces', priceB: 2, sizeB: 10, unitB: 'pieces', priceC: 3, sizeC: 10, unitC: 'pieces' });
    expect(stat(pieces, 'Best value')).toBe('Pack B');
    expect(stat(pieces, 'Price per piece')).toBe('0.20');
    expect(row(pieces, 'Pack C (10 pieces)')).toBe('0.30 per piece');
    const two = await run('unit-price-calculator', { packs: '3', priceA: 1, sizeA: 4, unitA: 'pieces', priceB: 2, sizeB: 8, unitB: 'pieces', priceC: 3, sizeC: 10, unitC: 'pieces' });
    expect(stat(two, 'Best value')).toBe('Packs A and B');
    expect(row(two, 'Pack B (8 pieces)')).toBe('0.25 per piece, best value');
    const tie = await run('unit-price-calculator', { packs: '2', priceA: 2, sizeA: 1, unitA: 'l', priceB: 1, sizeB: 500, unitB: 'ml' });
    expect(stat(tie, 'Best value')).toBe('All the same');
    expect((await run('unit-price-calculator', { packs: '2', unitA: 'g', unitB: 'ml' })).message?.title).toBe('These packs cannot be compared');
    expect((await run('unit-price-calculator', { packs: '2', priceA: 0 })).message?.tone).toBe('danger');
  });
  it('adds and removes VAT, and splits GST', async () => {
    const add = await run('vat-calculator', { mode: 'add', net: 100, rate: 20, name: 'VAT' });
    expect([stat(add, 'Net, before tax'), stat(add, 'VAT at 20%'), stat(add, 'Gross, with tax')]).toEqual(['100.00', '20.00', '120.00']);
    const remove = await run('vat-calculator', { mode: 'remove', gross: 120, rate: 20, name: 'VAT' });
    expect([stat(remove, 'Net, before tax'), stat(remove, 'VAT at 20%')]).toEqual(['100.00', '20.00']);
    expect(row(remove, 'VAT as a share of the gross')).toBe('16.67%');
    const gst = await run('vat-calculator', { mode: 'add', net: 1000, rate: 18, name: 'GST' });
    expect(row(gst, 'CGST (half, within one state)')).toBe('90.00');
    expect(row(gst, 'IGST (between states)')).toBe('180.00');
  });
});

describe('pay and running costs', () => {
  it('converts pay between periods', async () => {
    const r = await run('salary-calculator', { pay: 25, period: 'hour', hours: 40, days: 5, weeks: 52 });
    expect([stat(r, 'Yearly'), stat(r, 'Monthly'), stat(r, 'Weekly'), stat(r, 'Hourly')]).toEqual(['52,000.00', '4,333.33', '1,000.00', '25.00']);
    expect(row(r, 'Daily')).toBe('200.00');
    const y = await run('salary-calculator', { pay: 60000, period: 'year', hours: 37.5, days: 5, weeks: 52 });
    expect(stat(y, 'Hourly')).toBe('30.77');
    expect((await run('salary-calculator', { hours: 100, days: 4 })).message?.tone).toBe('danger');
  });
  it('works out electricity use and cost', async () => {
    const r = await run('electricity-cost-calculator', { watts: 100, hours: 5, price: 0.15, count: 1 });
    expect([stat(r, 'Per day'), stat(r, 'Per month'), stat(r, 'Per year'), stat(r, 'Energy per year')]).toEqual(['0.075', '2.28', '27.38', '182.5 kWh']); // costs under 1 keep up to 4 decimals
    expect(row(r, 'Energy per day')).toBe('0.5 kWh');
    const off = await run('electricity-cost-calculator', { watts: 100, hours: 0, price: 0.15, count: 1 });
    expect(stat(off, 'Per year')).toBe('0.00');
  });
  it('works out fuel for km and L/100 km, and for miles and mpg', async () => {
    const r = await run('fuel-cost-calculator', { distance: 300, distUnit: 'km', economy: 6.5, ecoUnit: 'l100', price: 1.7, priceUnit: 'l', ret: false, people: 1 });
    expect([stat(r, 'Fuel cost'), stat(r, 'Fuel used')]).toEqual(['33.15', '19.5 L']);
    const us = await run('fuel-cost-calculator', { distance: 100, distUnit: 'mi', economy: 30, ecoUnit: 'mpgus', price: 3.5, priceUnit: 'usgal', ret: false, people: 2 });
    expect(stat(us, 'Fuel cost')).toBe('11.67');
    expect(stat(us, 'Each person pays')).toBe('5.83');
    expect(row(us, 'Fuel used in US gallons')).toBe('3.33');
    expect(row(us, 'Economy in mpg (US)')).toBe('30');
    const back = await run('fuel-cost-calculator', { distance: 300, distUnit: 'km', economy: 20, ecoUnit: 'kml', price: 100, priceUnit: 'l', ret: true, people: 1 });
    expect(stat(back, 'Fuel cost')).toBe('3,000.00');
    expect((await run('fuel-cost-calculator', { economy: 0 })).message?.tone).toBe('danger');
  });
});

describe('numbers in words', () => {
  it('writes whole numbers in both systems', () => {
    expect(intWords(0n)).toBe('zero');
    expect(intWords(21n)).toBe('twenty-one');
    expect(intWords(1234567n)).toBe('one million two hundred thirty-four thousand five hundred sixty-seven');
    expect(intWords(1234567n, 'indian')).toBe('twelve lakh thirty-four thousand five hundred sixty-seven');
    expect(intWords(10n ** 15n)).toBe('one quadrillion');
    expect(intWords(10n ** 15n, 'indian')).toBe('ten crore crore');
    expect(intWords(10n ** 12n, 'indian')).toBe('one lakh crore');
    expect(intWords(105n, 'intl', true)).toBe('one hundred and five');
    expect(intWords(1005n, 'intl', true)).toBe('one thousand and five');
    expect(intWords(100005n, 'indian', true)).toBe('one lakh and five');
    expect(intWords(-40n)).toBe('minus forty');
  });
  it('makes ordinals', () => {
    expect(['one', 'twelve', 'twenty-one', 'forty', 'one hundred', 'zero', 'ninety-nine'].map(ordinalWords))
      .toEqual(['first', 'twelfth', 'twenty-first', 'fortieth', 'one hundredth', 'zeroth', 'ninety-ninth']);
    expect([1n, 2n, 3n, 4n, 11n, 12n, 13n, 21n, 112n, 123n].map(ordinalSuffix)).toEqual(['st', 'nd', 'rd', 'th', 'th', 'th', 'th', 'st', 'th', 'rd']);
  });
  it('reads typed numbers exactly', () => {
    expect(parseNumber('1,234.50')).toEqual({ negative: false, int: 1234n, frac: '5', digits: '1234' });
    expect(parseNumber('-0')).toMatchObject({ negative: false, int: 0n });
    expect(parseNumber('1e6')).toHaveProperty('error');
    expect(parseNumber('12a')).toHaveProperty('error');
    expect(parseAmount('$1,250.755')).toEqual({ whole: 1250n, cents: 76 });
    expect(parseAmount('Rs. 99.999')).toEqual({ whole: 100n, cents: 0 });
    expect(parseAmount('-5')).toHaveProperty('error');
    expect(parseAmount('$-5')).toHaveProperty('error');
    expect(parseAmount('500 USD')).toEqual({ whole: 500n, cents: 0 });
    expect(parseAmount('1,999.99 €')).toEqual({ whole: 1999n, cents: 99 });
    expect(parseAmount('.5')).toEqual({ whole: 0n, cents: 50 });
  });
  it('groups digits and changes letter case', () => {
    expect(groupDigits('1234567', 'intl')).toBe('1,234,567');
    expect(groupDigits('1234567', 'indian')).toBe('12,34,567');
    expect(groupDigits('123', 'indian')).toBe('123');
    expect(letterCase('twenty-one dollars', 'title')).toBe('Twenty-One Dollars');
    expect(letterCase('twenty-one dollars', 'sentence')).toBe('Twenty-one dollars');
  });
  it('writes money amounts for cheques', () => {
    const o = { currency: 'usd' as const, system: 'intl' as const, and: false, fraction: false, first: false, only: false };
    expect(amountWords(1250n, 75, o)).toBe('one thousand two hundred fifty dollars and seventy-five cents');
    expect(amountWords(1250n, 75, { ...o, fraction: true })).toBe('one thousand two hundred fifty and 75/100 dollars');
    expect(amountWords(1n, 0, { ...o, fraction: true })).toBe('one and 00/100 dollars');
    expect(amountWords(1n, 0, o)).toBe('one dollar');
    expect(amountWords(1n, 1, { ...o, currency: 'gbp' })).toBe('one pound and one penny');
    expect(amountWords(0n, 50, o)).toBe('fifty cents');
    expect(amountWords(0n, 0, o)).toBe('zero dollars');
    expect(amountWords(125000n, 50, { ...o, currency: 'inr', system: 'indian', first: true, only: true })).toBe('rupees one lakh twenty-five thousand and fifty paise only');
  });
  it('shows the words in the Amount in Words tool', async () => {
    const r = await run('amount-in-words', { amount: '1250.75', currency: 'usd', letters: 'sentence' });
    expect(r.output).toBe('One thousand two hundred fifty dollars and seventy-five cents');
    expect(row(r, 'In figures')).toBe('$1,250.75');
    const inr = await run('amount-in-words', { amount: '1250000', currency: 'inr', style: 'indian', letters: 'title', only: true });
    expect(inr.output).toBe('Twelve Lakh Fifty Thousand Rupees Only');
    expect(row(inr, 'In figures')).toBe('₹12,50,000.00');
    expect((await run('amount-in-words', { amount: '1000000000000000' })).message?.title).toBe('That amount is too large');
    expect((await run('amount-in-words', { amount: 'abc' })).message?.tone).toBe('danger');
    expect(await run('amount-in-words', { amount: '  ' })).toEqual({});
  });
  it('shows the words in the Number to Words tool', async () => {
    expect((await run('number-to-words', { number: '21', ordinal: true })).output).toBe('twenty-first');
    expect((await run('number-to-words', { number: '-3.140' })).output).toBe('minus three point one four');
    expect((await run('number-to-words', { number: '1000000000000000', style: 'indian' })).output).toBe('ten crore crore');
    const ord = await run('number-to-words', { number: '1234', ordinal: true, letters: 'upper' });
    expect(ord.output).toBe('ONE THOUSAND TWO HUNDRED THIRTY-FOURTH');
    expect(row(ord, 'Short form')).toBe('1,234th');
    const dec = await run('number-to-words', { number: '2.5', ordinal: true });
    expect(dec.message?.tone).toBe('warning');
    expect(dec.output).toBe('two point five');
    expect((await run('number-to-words', { number: '1000000000000000.1' })).message?.title).toBe('That number is too large');
  });
});

describe('formatting', () => {
  it('never shows minus zero, and groups in either style', () => {
    const intl = formatter('intl'), indian = formatter('indian');
    expect(intl.cash(-0.001)).toBe('0.00');
    expect(intl.num(-0.0001, 2)).toBe('0');
    expect(intl.pct(-0.00001)).toBe('0%');
    expect(indian.cash(12345678.9)).toBe('1,23,45,678.90');
    expect(indian.pct(999.999)).toBe('99,999.9%');
    expect(intl.pct(999.999)).toBe('99,999.9%');
    expect(indian.pct(1234.5)).toBe('1,23,450%');
    expect(intl.cash(12345678.9)).toBe('12,345,678.90');
    expect(intl.cash(Infinity)).toBe('—');
  });
  it('shortens only large headline amounts', () => {
    expect(headline(999999.99, 'intl')).toEqual({ text: '999,999.99', exact: true });
    expect(headline(1161695.38, 'intl')).toEqual({ text: '1,161,695', exact: false });
    expect(headline(2.5e9, 'intl').text).toBe('2.5 billion');
    expect(headline(7.3e12, 'intl').text).toBe('7.3 trillion');
    expect(headline(1161695.38, 'indian').text).toBe('11,61,695');
    expect(headline(10796544.12, 'indian').text).toBe('1.08 crore');
    expect(headline(2.5e12, 'indian').text).toBe('2.5 lakh crore');
    expect(headline(-1234567, 'intl').text).toBe('-1,234,567');
    // Rounding to cents can reach a million: that is shortened too.
    expect(headline(999999.996, 'intl')).toEqual({ text: '1,000,000', exact: false });
  });
  it('knows which values fit a result tile on a 390px phone', () => {
    // Measured in the browser: 999,999,999 just fits; 99,999,900% and -999,999,999 do not.
    expect(['999,999,999', '999,999.99', '9,99,999.99', '1,234,567%', '99.99 crore', '2 years 11 months', 'Packs A and B'].every(tileFits)).toBe(true);
    expect(['99,999,900%', '-999,999,999', '1,234,567.89', '12,345,678.9 L'].some(tileFits)).toBe(false);
  });
  it('writes years with the right word', () => {
    expect([yearsText(1), yearsText(0.999), yearsText(2.5), yearsText(1.04, 1)]).toEqual(['1 year', '1 year', '2.5 years', '1 year']);
  });
  it('picks the number style and currency from the browser language', () => {
    expect(defaultStyle('en-IN')).toBe('indian');
    expect(defaultStyle('hi')).toBe('indian');
    expect(defaultStyle('en-US')).toBe('intl');
    expect(defaultStyle('')).toBe('intl');
    expect(defaultCurrency('en-GB')).toBe('gbp');
    expect(defaultCurrency('de-DE')).toBe('eur');
    expect(defaultCurrency('en-IN')).toBe('inr');
    expect(defaultCurrency('en-US')).toBe('usd');
  });
});

describe('every money tool', () => {
  const broken = (r: TextResult) => /NaN|Infinity|undefined|-0\.00|—|e\+/.test(JSON.stringify(r));
  const tooLong = (r: TextResult) => (r.stats ?? []).filter(([, v]) => !tileFits(v));
  it('refuses results of a quadrillion or more, with a clear message', async () => {
    const big = await run('compound-interest-calculator', { principal: 1e12, rate: 100, years: 100, monthly: 1e10 });
    expect(big.message).toMatchObject({ tone: 'danger', title: 'The result is too large to show' });
    expect(big.stats).toBeUndefined();
    expect((await run('sip-calculator', { monthly: 1e10, rate: 100, years: 60, step: 100 })).message?.tone).toBe('danger');
    expect((await run('inflation-calculator', { amount: 1e12, rate: 100, years: 100 })).message?.tone).toBe('danger');
    expect((await run('salary-calculator', { pay: 1e12, period: 'hour', hours: 168, days: 7, weeks: 52 })).message?.tone).toBe('danger');
    // Just under the limit still works.
    expect(stat(await run('simple-interest-calculator', { principal: 1e12, rate: 100, time: 100, unit: 'years' }), 'Total amount')).toBe('101 trillion');
  });
  it('gives a clean result with its default settings', async () => {
    for (const slug of Object.keys(TEXT_ENGINES)) {
      const r = await run(slug);
      expect(broken(r), `${slug}: ${JSON.stringify(r)}`).toBe(false);
      expect(r.message?.tone, slug).not.toBe('danger');
      expect(Boolean(r.stats || r.output), slug).toBe(true);
    }
  });
  it('fits every tile on a phone, even with every box at its smallest or largest', async () => {
    for (const [slug, make] of Object.entries(TEXT_ENGINES)) {
      const specs = make().options.filter((s) => s.kind === 'number');
      for (const pick of [(s: { min: number }) => s.min, (s: { max: number }) => s.max, (s: { min: number; max: number }) => (s.min > 0 ? s.min : Math.min(s.max, 0.01))]) {
        for (const style of ['intl', 'indian']) {
          const o: Options = { style };
          for (const spec of specs) if (spec.kind === 'number') o[spec.id] = pick(spec);
          const r = await run(slug, o);
          expect(broken(r), `${slug} ${JSON.stringify(o)}: ${JSON.stringify(r).slice(0, 300)}`).toBe(false);
          expect(tooLong(r), `${slug} ${JSON.stringify(o)}`).toEqual([]);
        }
      }
    }
  });
  it('never shows NaN or Infinity at the edges of every number box', async () => {
    for (const [slug, make] of Object.entries(TEXT_ENGINES)) {
      const engine = make();
      for (const spec of engine.options) {
        if (spec.kind !== 'number') continue;
        for (const value of [spec.min, spec.max, 0]) {
          if (value < spec.min || value > spec.max) continue;
          const r = await run(slug, { [spec.id]: value });
          expect(broken(r), `${slug} ${spec.id}=${value}: ${JSON.stringify(r).slice(0, 300)}`).toBe(false);
          expect(tooLong(r), `${slug} ${spec.id}=${value}`).toEqual([]);
        }
      }
    }
  });
});
