// Batch everyday-business: the maths of every calculator against hand-checked values, the barcode encoders
// against published patterns, and the engines' answers (including the messages for impossible inputs).
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES, fitStat } from '@/engines/more/everyday-business';
import {
  breakEven, buildUtm, cpc, cpm, freelanceRate, fromCostAndPrice, priceForMargin, priceForMarkup, revenueProjection, roas, roi,
  share, tieredCommission, visitorsNeeded, wholeDown, wholeUp, wifiEscape, wifiString,
} from '@/engines/more/lib/everyday-business';
import {
  CODE128_PATTERNS, CODE39_PATTERNS, barsOnly, cleanDigits, code128Symbols, code39Bits, code39Check, ean13Bits, ean8Bits,
  encodeBarcode, encodeCode128, encodeCode39, encodeEan13, encodeUpcA, gtinCheckDigit, isError, layout, toSvg, withCheckDigit, type Barcode,
} from '@/engines/more/lib/everyday-business-barcode';

const close = (a: number, b: number, digits = 2) => expect(a).toBeCloseTo(b, digits);

/** Runs a batch engine with its defaults plus `o`. */
async function run(slug: string, o: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run('', { ...defaultOptions(engine), ...o });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
/** Nothing on screen may read NaN or Infinity. */
function clean(r: TextResult) {
  const text = JSON.stringify([r.stats, r.rows, r.message, r.output]);
  expect(text).not.toMatch(/NaN|Infinity|undefined/);
}

describe('break-even', () => {
  it('finds units, revenue and the contribution margin', () => {
    const r = breakEven(10000, 50, 30);
    expect(r.margin).toBe(20);
    expect(r.ratio).toBe(0.4);
    expect(r.units).toBe(500);
    expect(r.revenue).toBe(25000);
  });
  it('rounds part units up, ignoring floating-point dust', () => {
    const r = breakEven(1000, 7, 4);
    close(r.exact, 333.33);
    expect(r.units).toBe(334);
    close(r.revenue, 2333.33);
    expect(breakEven(0.3, 0.2, 0.1).units).toBe(3);
    expect(wholeUp(2.0000000000000004)).toBe(2);
    expect(wholeUp(0)).toBe(0);
    expect(Object.is(wholeUp(0), -0)).toBe(false);
    // Real fractions are never swallowed, even for very large counts.
    expect(wholeUp(2.001)).toBe(3);
    expect(wholeUp(99_999_999_999_899.9)).toBe(99_999_999_999_900);
    expect(wholeUp(1e14 + 0.5)).toBe(1e14 + 1);
    expect(wholeDown(1e14 + 0.5)).toBe(1e14);
  });
  it('adds the units for a target profit', () => {
    const r = breakEven(10000, 50, 30, 5000);
    expect(r.targetUnits).toBe(750);
    expect(r.targetRevenue).toBe(37500);
  });
  it('has no break-even when the price does not cover the variable cost', async () => {
    expect(breakEven(100, 30, 30).exact).toBe(Infinity);
    const r = await run('break-even-calculator', { price: 30, variable: 30 });
    expect(r.message?.tone).toBe('danger');
    expect(r.stats).toBeUndefined();
  });
  it('shows the answer, a zero price and zero fixed costs without nonsense', async () => {
    const r = await run('break-even-calculator');
    expect(stat(r, 'Break-even units')).toBe('500');
    expect(stat(r, 'Break-even revenue')).toBe('25,000.00');
    expect(stat(r, 'Contribution margin')).toBe('20.00');
    expect(stat(r, 'Margin ratio')).toBe('40%');
    clean(r);
    expect((await run('break-even-calculator', { price: 0 })).message?.tone).toBe('danger');
    const free = await run('break-even-calculator', { fixed: 0 });
    expect(stat(free, 'Break-even units')).toBe('0');
    clean(free);
    clean(await run('break-even-calculator', { fixed: 1e12, price: 1e9, variable: 0.01 }));
  });
  it('keeps amounts under a cent readable and refuses unit counts too large to show', async () => {
    const cheap = await run('break-even-calculator', { fixed: 100, price: 0.005, variable: 0.002 });
    expect(stat(cheap, 'Contribution margin')).toBe('0.003');
    expect(row(cheap, 'Contribution margin per unit')).toBe('0.005 − 0.002 = 0.003');
    expect(stat(cheap, 'Break-even units')).toBe('33,334');
    clean(cheap);
    const tiny = await run('break-even-calculator', { fixed: 1e12, price: 0.0002, variable: 0.0001 });
    expect(tiny.message?.tone).toBe('danger');
    expect(tiny.stats).toBeUndefined();
  });
  it('shortens very large headline figures to fit a phone, and keeps them exact in the rows', async () => {
    expect(fitStat('25,000.00')).toBe('25,000.00');
    expect(fitStat('12,345,678.90')).toBe('12.3 million');
    expect(fitStat('99,999,999,899,900')).toBe('100 trillion');
    expect(fitStat('1,234,567,890%')).toBe('1.23 billion%');
    expect(fitStat('Not defined here')).toBe('Not defined here');
    const r = await run('break-even-calculator', { fixed: 999999999999, price: 1.5, variable: 1.49 });
    expect(stat(r, 'Break-even units')).toBe('100 trillion');
    expect(row(r, 'Break-even units')).toBe('999,999,999,999.00 ÷ 0.01 = 99,999,999,999,899.9, so 99,999,999,999,900');
  });
});

describe('profit margin and markup', () => {
  it('works out profit, margin and markup from cost and price', () => {
    const r = fromCostAndPrice(60, 100);
    expect(r.profit).toBe(40);
    expect(r.margin).toBe(0.4);
    close(r.markup, 0.6667, 4);
  });
  it('works out the price for a target margin, and refuses 100%', async () => {
    close(priceForMargin(60, 0.4).price, 100, 9);
    close(priceForMargin(75, 0.25).price, 100, 9);
    expect(priceForMargin(60, 1).price).toBe(Infinity);
    const r = await run('profit-margin-calculator', { mode: 'price', cost: 60, target: 40 });
    expect(stat(r, 'Price')).toBe('100.00');
    expect(stat(r, 'Markup')).toBe('66.67%');
    expect((await run('profit-margin-calculator', { mode: 'price', target: 100 })).message?.tone).toBe('danger');
  });
  it('shows a loss, and leaves out markup when the cost is 0', async () => {
    const loss = await run('profit-margin-calculator', { cost: 120, price: 100 });
    expect(stat(loss, 'Loss')).toBe('20.00');
    expect(stat(loss, 'Margin')).toBe('-20%');
    expect(loss.message?.tone).toBe('warning');
    const free = await run('profit-margin-calculator', { cost: 0, price: 100 });
    expect(stat(free, 'Markup')).toBeUndefined();
    expect(stat(free, 'Margin')).toBe('100%');
    clean(free);
    expect((await run('profit-margin-calculator', { price: 0 })).message?.tone).toBe('danger');
  });
  it('shows prices under a cent instead of rounding them to 0.00', async () => {
    const r = await run('profit-margin-calculator', { cost: 0.004, price: 0.005 });
    expect(stat(r, 'Profit')).toBe('0.001');
    expect(stat(r, 'Margin')).toBe('20%');
    expect(stat(r, 'Markup')).toBe('25%');
    expect(row(r, 'Price')).toBe('0.005');
  });
  it('turns a markup into a price, and a price into a markup', async () => {
    const r = priceForMarkup(40, 0.5);
    expect(r.price).toBe(60);
    expect(r.profit).toBe(20);
    close(r.margin, 0.3333, 4);
    expect(fromCostAndPrice(40, 60).markup).toBe(0.5);
    const page = await run('markup-calculator');
    expect(stat(page, 'Price')).toBe('60.00');
    expect(stat(page, 'Margin')).toBe('33.33%');
    const back = await run('markup-calculator', { mode: 'markup', cost: 80, price: 100 });
    expect(stat(back, 'Markup')).toBe('25%');
    expect(stat(back, 'Margin')).toBe('20%');
    expect((await run('markup-calculator', { cost: 0 })).message?.tone).toBe('danger');
    clean(await run('markup-calculator', { cost: 1e12, markup: 1e6 }));
  });
});

describe('commission', () => {
  const tiers = [{ rate: 0.05, upTo: 20000 }, { rate: 0.075, upTo: 40000 }, { rate: 0.1, upTo: Infinity }];
  it('applies each rate to its own band', () => {
    const r = tieredCommission(50000, tiers, 'band');
    expect(r.parts.map((p) => p.amount)).toEqual([1000, 1500, 1000]);
    expect(r.total).toBe(3500);
    expect(tieredCommission(15000, tiers, 'band').total).toBe(750);
    expect(tieredCommission(0, tiers, 'band').total).toBe(0);
  });
  it('applies the rate of the tier reached to all sales, with inclusive limits', () => {
    expect(tieredCommission(50000, tiers, 'all').total).toBe(5000);
    expect(tieredCommission(20000, tiers, 'all').total).toBe(1000);
    expect(tieredCommission(20000.01, tiers, 'all').total).toBeCloseTo(1500.00075, 5);
  });
  it('adds base pay and checks the tiers', async () => {
    const flat = await run('commission-calculator', { base: 2000 });
    expect(stat(flat, 'Commission')).toBe('2,500.00');
    expect(stat(flat, 'Total earnings')).toBe('4,500.00');
    const tiered = await run('commission-calculator', { plan: 'tiered' });
    expect(stat(tiered, 'Commission')).toBe('3,500.00');
    expect(stat(tiered, 'Effective rate')).toBe('7%');
    const two = await run('commission-calculator', { plan: 'tiered', tiers: '2', apply: 'all' });
    expect(stat(two, 'Commission')).toBe('3,750.00');
    expect((await run('commission-calculator', { plan: 'tiered', u2: 10000 })).message?.tone).toBe('danger');
    const none = await run('commission-calculator', { plan: 'tiered', sales: 0 });
    expect(stat(none, 'Effective rate')).toBe('0%');
    clean(none);
  });
});

describe('freelance rate', () => {
  it('covers take-home income, costs and a flat tax over the billable hours', () => {
    const r = freelanceRate({ income: 60000, costs: 6000, tax: 0.25, hoursPerWeek: 25, weeksOff: 6 });
    expect(r.revenue).toBe(86000);
    expect(r.taxAmount).toBe(20000);
    expect(r.weeks).toBe(46);
    expect(r.hours).toBe(1150);
    close(r.hourly, 74.78);
    close(r.daily, 598.26);
    close(r.monthly, 7166.67);
  });
  it('works with no tax and no time off', () => {
    const r = freelanceRate({ income: 52000, costs: 0, tax: 0, hoursPerWeek: 40, weeksOff: 0 });
    expect(r.hourly).toBe(25);
    expect(r.daily).toBe(200);
  });
  it('asks for billable hours instead of dividing by zero', async () => {
    const r = await run('freelance-rate-calculator');
    expect(stat(r, 'Hourly rate')).toBe('74.78');
    expect(stat(r, 'Day rate (8 h)')).toBe('598.26');
    expect(stat(r, 'Monthly billing')).toBe('7,166.67');
    expect((await run('freelance-rate-calculator', { hours: 0 })).message?.tone).toBe('danger');
    clean(await run('freelance-rate-calculator', { income: 0, costs: 0 }));
    const r2 = await run('freelance-rate-calculator');
    expect(row(r2, 'Hourly rate')).toBe('86,000.00 ÷ 1,150 hours = 74.78');
    expect(row(r2, 'Day rate')).toBe('74.78 × 8 hours = 598.26');
    expect(row(r2, 'Yearly billing needed')).toBe('60,000.00 ÷ (1 − 25%) + 6,000.00 = 86,000.00');
  });
});

describe('revenue projection', () => {
  it('grows revenue month by month from units × price', () => {
    const rows = revenueProjection(500, 20, 12, 0.05);
    expect(rows[0].revenue).toBe(10000);
    close(rows[1].revenue, 10500, 6);
    close(rows[11].revenue, 17103.39);
    close(rows[11].total, 159171.27);
  });
  it('handles no growth and a fall to zero', () => {
    expect(revenueProjection(500, 20, 12, 0).at(-1)?.total).toBe(120000);
    const gone = revenueProjection(500, 20, 3, -1);
    expect(gone.map((r) => r.revenue)).toEqual([10000, 0, 0]);
  });
  it('returns a tab-separated table and refuses numbers too large to show', async () => {
    const r = await run('revenue-calculator');
    expect(stat(r, 'Revenue now')).toBe('10,000.00');
    expect(stat(r, 'Total over 12 months')).toBe('159,171.27');
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('Month\tUnits\tRevenue\tTotal so far');
    expect(lines[2]).toBe('2\t525\t10500.00\t20500.00');
    expect(lines).toHaveLength(13);
    expect(r.outputName).toBe('revenue-projection.tsv');
    const huge = await run('revenue-calculator', { units: 1e12, price: 1e9, months: 120, growth: 1000 });
    expect(huge.message?.tone).toBe('danger');
    clean(await run('revenue-calculator', { units: 0 }));
  });
});

describe('ROI and ROAS', () => {
  it('works out ROI and the annualized rate', () => {
    const r = roi(10000, 12500, 2);
    expect(r.roi).toBe(0.25);
    expect(r.gain).toBe(2500);
    close(r.annual, 0.118034, 6);
    expect(roi(10000, 8000).roi).toBeCloseTo(-0.2, 10);
    expect(roi(10000, 0, 3).annual).toBe(-1);
    expect(roi(10000, 12500, 0).annual).toBeNaN();
  });
  it('shows ROI without years, and refuses nothing invested', async () => {
    const r = await run('roi-calculator');
    expect(stat(r, 'ROI')).toBe('25%');
    expect(stat(r, 'Annualized ROI')).toBe('11.8%');
    const noYears = await run('roi-calculator', { years: 0 });
    expect(stat(noYears, 'Annualized ROI')).toBeUndefined();
    clean(noYears);
    expect((await run('roi-calculator', { invested: 0 })).message?.tone).toBe('danger');
    clean(await run('roi-calculator', { invested: 0.01, returned: 1e12, years: 0.1 }));
  });
  it('works out ROAS and the break-even ROAS from the margin', async () => {
    const r = roas(1000, 4000, 0.4);
    expect(r.roas).toBe(4);
    expect(r.breakEven).toBe(2.5);
    expect(r.profit).toBe(600);
    const page = await run('roas-calculator');
    expect(stat(page, 'ROAS')).toBe('4:1');
    expect(stat(page, 'ROAS in percent')).toBe('400%');
    expect(stat(page, 'Break-even ROAS')).toBe('2.5:1');
    expect(page.message?.tone).toBe('success');
    expect((await run('roas-calculator', { revenue: 2000 })).message?.tone).toBe('warning');
    const zero = await run('roas-calculator', { margin: 0 });
    expect(stat(zero, 'Break-even ROAS')).toBe('None');
    clean(zero);
    expect((await run('roas-calculator', { spend: 0 })).message?.tone).toBe('danger');
  });
});

describe('ad metrics', () => {
  it('solves CPC for any one of the three', async () => {
    expect(cpc.rate(500, 1250)).toBe(0.4);
    expect(cpc.cost(0.4, 1250)).toBe(500);
    expect(wholeDown(cpc.count(500, 0.4))).toBe(1250);
    expect(wholeDown(cpc.count(0.3, 0.1))).toBe(3);
    expect(stat(await run('cpc-calculator'), 'Cost per click')).toBe('0.40');
    expect(stat(await run('cpc-calculator', { cost: 10, clicks: 800 }), 'Cost per click')).toBe('0.0125');
    expect(stat(await run('cpc-calculator', { solve: 'count', cost: 100, cpc: 0.3 }), 'Clicks')).toBe('333');
    expect((await run('cpc-calculator', { clicks: 0 })).message?.tone).toBe('danger');
    expect((await run('cpc-calculator', { solve: 'count', cpc: 0 })).message?.tone).toBe('danger');
  });
  it('solves CPM for any one of the three', async () => {
    expect(cpm.rate(250, 50000)).toBe(5);
    expect(cpm.cost(5, 50000)).toBe(250);
    expect(cpm.count(250, 5)).toBe(50000);
    const r = await run('cpm-calculator');
    expect(stat(r, 'CPM')).toBe('5.00');
    expect(stat(r, 'Cost per impression')).toBe('0.005');
    expect(stat(await run('cpm-calculator', { solve: 'cost' }), 'Total cost')).toBe('250.00');
    expect(stat(await run('cpm-calculator', { solve: 'count' }), 'Impressions')).toBe('50,000');
    expect((await run('cpm-calculator', { views: 0 })).message?.tone).toBe('danger');
    // A cost per impression far under a cent keeps its significant digits instead of showing 0.
    const cheap = await run('cpm-calculator', { cost: 1, views: 1e9 });
    expect(stat(cheap, 'CPM')).toBe('0.000001');
    expect(stat(cheap, 'Cost per impression')).toBe('0.000000001');
    clean(cheap);
  });
  it('works out CTR and conversion rate, and the visitors needed for a goal', async () => {
    expect(share(150, 10000)).toBe(0.015);
    expect(visitorsNeeded(100, 0.025)).toBe(4000);
    expect(visitorsNeeded(10, 1 / 3)).toBe(30);
    expect(stat(await run('ctr-calculator'), 'CTR')).toBe('1.5%');
    expect(stat(await run('ctr-calculator', { clicks: 1, views: 1e7 }), 'CTR')).toBe('0.00001%');
    expect((await run('ctr-calculator', { clicks: 20, views: 10 })).message?.tone).toBe('warning');
    expect((await run('ctr-calculator', { views: 0 })).message?.tone).toBe('danger');
    expect(stat(await run('ctr-calculator'), 'Impressions per click')).toBe('66.7');
    // More clicks than impressions: no "per click" figure that reads as nonsense.
    expect(stat(await run('ctr-calculator', { clicks: 20, views: 10 }), 'Impressions per click')).toBeUndefined();
    const huge = await run('conversion-rate-calculator', { conversions: 1, visitors: 1e12, target: 1e12 });
    expect(huge.message?.tone).toBe('danger');
    clean(huge);
    const conv = await run('conversion-rate-calculator', { target: 100 });
    expect(stat(conv, 'Conversion rate')).toBe('2.5%');
    expect(stat(conv, 'Visitors needed')).toBe('4,000');
    const none = await run('conversion-rate-calculator', { conversions: 0, target: 10 });
    expect(none.message?.tone).toBe('warning');
    clean(none);
  });
});

describe('UTM links', () => {
  it('adds https, encodes values and keeps other parameters and the fragment', () => {
    const r = buildUtm('example.com/sale?ref=x#top', { utm_source: 'news letter', utm_medium: 'email', utm_campaign: 'a&b=c' });
    expect(r.ok && r.url).toBe('https://example.com/sale?ref=x&utm_source=news+letter&utm_medium=email&utm_campaign=a%26b%3Dc#top');
    expect(r.ok && r.addedScheme).toBe(true);
  });
  it('replaces UTM tags already in the address and leaves empty ones out', () => {
    const r = buildUtm('https://x.com/?utm_source=old&a=1&utm_term=old', { utm_source: 'new', utm_term: ' ' });
    expect(r.ok && r.url).toBe('https://x.com/?a=1&utm_source=new');
    expect(r.ok && r.replaced).toBe(true);
    // Other parameters are kept exactly as written, not re-encoded.
    const kept = buildUtm('https://x.com/p?flag&q=a%20b&x=1,2&UTM_SOURCE=keep#h', { utm_source: 's', utm_campaign: 'c d' });
    expect(kept.ok && kept.url).toBe('https://x.com/p?flag&q=a%20b&x=1,2&UTM_SOURCE=keep&utm_source=s&utm_campaign=c+d#h');
    expect(kept.ok && kept.replaced).toBe(false);
    const encoded = buildUtm('https://x.com/?utm_%73ource=old&utm_medium=&b=2', { utm_source: 'new' });
    expect(encoded.ok && encoded.url).toBe('https://x.com/?b=2&utm_source=new');
    expect(buildUtm('https://x.com/?', { utm_source: 'a' })).toMatchObject({ url: 'https://x.com/?utm_source=a' });
    expect(buildUtm('localhost:3000/x', { utm_source: 'a' }).ok && buildUtm('localhost:3000/x', { utm_source: 'a' })).toMatchObject({ url: 'https://localhost:3000/x?utm_source=a' });
  });
  it('refuses addresses that are not web pages', () => {
    for (const bad of ['', 'http://', 'ftp://x.com/file', 'mailto:me@x.com', 'https://intranet/page', 'https://exa mple.com']) expect(buildUtm(bad, { utm_source: 'a' }).ok, bad).toBe(false);
  });
  it('requires a source and warns about a missing medium or campaign', async () => {
    const r = await run('utm-link-builder');
    expect(r.output).toBe('https://example.com/spring-sale?utm_source=newsletter&utm_medium=email&utm_campaign=spring_sale');
    expect((await run('utm-link-builder', { source: '' })).message?.tone).toBe('danger');
    const partial = await run('utm-link-builder', { medium: '', campaign: '' });
    expect(partial.message?.tone).toBe('warning');
    expect(partial.message?.title).toBe('Add a medium and a campaign name');
    expect((await run('utm-link-builder', { source: 'Google', lower: true })).output).toContain('utm_source=google');
    expect((await run('utm-link-builder', { url: 'example.com' })).message?.title).toBe('https:// was added to the start of the address');
  });
});

describe('Wi-Fi QR text', () => {
  it('escapes the special characters', () => {
    expect(wifiEscape(String.raw`a\b;c,d:e"f`)).toBe(String.raw`a\\b\;c\,d\:e\"f`);
    expect(wifiString({ ssid: 'Cafe;Bar', password: String.raw`p:w"\x`, auth: 'WPA', hidden: false })).toBe(String.raw`WIFI:T:WPA;S:Cafe\;Bar;P:p\:w\"\\x;;`);
  });
  it('leaves the password out of open networks and marks hidden ones', () => {
    expect(wifiString({ ssid: 'Guest', password: 'ignored', auth: 'nopass', hidden: false })).toBe('WIFI:T:nopass;S:Guest;;');
    expect(wifiString({ ssid: 'Lab', password: '12345', auth: 'WEP', hidden: true })).toBe('WIFI:T:WEP;S:Lab;P:12345;H:true;;');
  });
  it('asks for the name and the password before making a code', async () => {
    expect((await run('wi-fi-qr-code-generator')).message?.title).toBe('Enter the network name');
    expect((await run('wi-fi-qr-code-generator', { ssid: 'Home' })).message?.title).toBe('Enter the password');
  });
});

describe('GTIN check digits', () => {
  it('matches published numbers', () => {
    expect(gtinCheckDigit('400638133393')).toBe(1);
    expect(gtinCheckDigit('590123412345')).toBe(7);
    expect(gtinCheckDigit('9638507')).toBe(4);
    expect(gtinCheckDigit('03600029145')).toBe(2);
    expect(gtinCheckDigit('978030640615')).toBe(7);
  });
  it('adds a missing check digit, checks a given one and explains mistakes', () => {
    expect(withCheckDigit('400638133393', 12, 'EAN-13')).toEqual({ digits: '4006381333931', check: 1, added: true });
    expect(withCheckDigit('400-6381-33393 1', 12, 'EAN-13')).toEqual({ digits: '4006381333931', check: 1, added: false });
    const wrong = withCheckDigit('4006381333932', 12, 'EAN-13');
    expect('error' in wrong && wrong.error).toBe('The check digit is wrong');
    expect('error' in wrong && wrong.detail).toContain('should be 1, not 2');
    expect('error' in withCheckDigit('12345', 12, 'EAN-13')).toBe(true);
    expect('error' in withCheckDigit('40063813339A', 12, 'EAN-13')).toBe(true);
    expect(cleanDigits(' 12 34-5 ')).toBe('12345');
  });
});

describe('EAN and UPC encoders', () => {
  // Patterns cross-checked with the published L, G and R tables (and an independent encoder).
  const EAN13_4006381333931 = '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101';
  it('encodes EAN-13 4006381333931', () => {
    expect(ean13Bits('4006381333931')).toBe(EAN13_4006381333931);
    expect(ean13Bits('5901234123457')).toBe('10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101');
    const code = encodeEan13('400638133393') as Barcode;
    expect(barsOnly(code)).toBe(EAN13_4006381333931);
    expect(code.modules).toHaveLength(11 + 95 + 7);
    expect(code.text.map((t) => t.text).join('')).toBe('4006381333931');
  });
  it('encodes EAN-8 96385074', () => {
    expect(ean8Bits('96385074')).toBe('1010001011010111101111010110111010101001110111001010001001011100101');
    expect(isError(encodeBarcode('ean8', '9638507'))).toBe(false);
  });
  it('encodes UPC-A 036000291452 as EAN-13 with a leading 0', () => {
    const code = encodeUpcA('03600029145') as Barcode;
    expect(code.value).toBe('036000291452');
    expect(barsOnly(code)).toBe('10100011010111101010111100011010001101000110101010110110011101001100110101110010011101101100101');
    // The first and last digits sit outside the bars in smaller type.
    expect(code.text[0]).toMatchObject({ text: '0', small: true });
    expect(code.text.at(-1)).toMatchObject({ text: '2', small: true });
  });
  it('makes guard bars long', () => {
    const code = encodeEan13('4006381333931') as Barcode;
    const longDark = code.modules.map((m, i) => (m && code.long[i] ? 1 : 0)).reduce((a: number, b) => a + b, 0);
    expect(longDark).toBe(2 + 2 + 2);
  });
});

describe('Code 39', () => {
  it('has 43 characters plus the start/stop, each with three wide elements', () => {
    expect(Object.keys(CODE39_PATTERNS)).toHaveLength(44);
    expect(new Set(Object.values(CODE39_PATTERNS)).size).toBe(44);
    for (const p of Object.values(CODE39_PATTERNS)) expect(p.replace(/n/g, '')).toHaveLength(3);
  });
  it('encodes with 3:1 wide elements and narrow gaps, and computes the check character', () => {
    expect(code39Bits('A')).toBe('100010111011101' + '0' + '111010100010111' + '0' + '100010111011101');
    expect(code39Check('CODE39')).toBe('W');
    const code = encodeCode39('code39', true);
    expect(isError(code)).toBe(false);
    expect((code as Barcode).value).toBe('CODE39W');
    expect(code.upperCased).toBe(true);
    expect(isError(encodeCode39('a_b', false))).toBe(true);
  });
});

describe('Code 128', () => {
  it('has 107 patterns of 11 modules with an even number of bar modules', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    for (const p of CODE128_PATTERNS.slice(0, 106)) {
      const w = [...p].map(Number);
      expect(w.reduce((a, b) => a + b)).toBe(11);
      expect((w[0] + w[2] + w[4]) % 2).toBe(0);
    }
    expect(CODE128_PATTERNS[106]).toBe('2331112');
  });
  it('picks code sets automatically and adds the modulo 103 check', () => {
    expect(code128Symbols('PJJ123C').symbols).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55]);
    expect(code128Symbols('123456').symbols).toEqual([105, 12, 34, 56, 44]);
    expect(code128Symbols('AB12345678')).toEqual({ symbols: [104, 33, 34, 99, 12, 34, 56, 78, 57], sets: ['B', 'C'] });
    expect(code128Symbols('Locraft 2026').symbols).toEqual([104, 44, 79, 67, 82, 65, 70, 84, 0, 99, 20, 26, 43]);
    // Lower case and a control character: B with one SHIFT to A.
    expect(code128Symbols('a\tb').symbols).toEqual([104, 65, 98, 73, 66, 24]);
    // An odd run of digits: one digit in B, then the rest in C (4 data symbols either way).
    expect(code128Symbols('12345').symbols).toEqual([104, 17, 99, 23, 45, 53]);
  });
  it('draws the published bar pattern', () => {
    const code = encodeCode128('PJJ123C') as Barcode;
    expect(barsOnly(code)).toBe('1101001000011101110110101101110001011011100010011100110110011100101100101110010001000110111010001101100011101011');
    expect(barsOnly(encodeCode128('123456') as Barcode)).toBe('11010011100101100111001000101100011100010110100011011101100011101011');
  });
  it('refuses text it cannot encode', () => {
    expect(isError(encodeCode128(''))).toBe(true);
    expect(isError(encodeCode128('Café'))).toBe(true);
    expect(isError(encodeCode128('x'.repeat(81)))).toBe(true);
  });
});

describe('barcode layout and SVG', () => {
  it('scales modules to pixels and runs guard bars below the others', () => {
    const code = encodeEan13('4006381333931') as Barcode;
    const g = layout(code, { bar: 2, height: 80, text: true });
    expect(g.width).toBe((11 + 95 + 7) * 2);
    const heights = new Set(g.bars.map((b) => b.h));
    expect(heights.size).toBe(2);
    expect(g.labels).toHaveLength(13);
    const plain = layout(code, { bar: 3, height: 50, text: false });
    expect(new Set(plain.bars.map((b) => b.h))).toEqual(new Set([50]));
    expect(plain.labels).toHaveLength(0);
  });
  it('writes a valid SVG with escaped text', () => {
    const code = encodeCode128('A<B&"C"') as Barcode;
    const svg = toSvg(layout(code, { bar: 1, height: 40, text: true }), 'Code 128');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('A&lt;B&amp;&quot;C&quot;');
    expect(svg).not.toMatch(/NaN|undefined/);
  });
  it('explains wrong input on the barcode pages', async () => {
    const r = await run('ean-13-barcode-generator', { digits: '4006381333932' });
    expect(r.message?.tone).toBe('danger');
    expect(r.message?.title).toBe('The check digit is wrong');
    expect((await run('upc-a-barcode-generator', { digits: '123' })).message?.tone).toBe('danger');
    expect((await run('barcode-generator', { type: 'code39', text39: 'lower_case' })).message?.tone).toBe('danger');
  });
});
