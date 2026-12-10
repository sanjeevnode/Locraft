// Engines for src/tools/more/everyday-business.ts. Calculators are live TEXT_ENGINES (input 'none', live: true);
// the barcode and Wi-Fi QR tools return an image file. The maths and encoders live in ./lib and are unit-tested.
import { dec, num, rng, secret, seg, sel, tog, txt, type OptionSpec, type Options } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { fmt, money, pct } from '../calc';
import {
  breakEven, buildUtm, byteLength, cpc, cpm, freelanceRate, fromCostAndPrice, priceForMargin, priceForMarkup, revenueProjection,
  roas, roi, share, tieredCommission, visitorsNeeded, wholeDown, wifiString, type Tier, type UtmKey, type WifiAuth,
} from './lib/everyday-business';
import { FONT_STACK, KIND_NAME, cleanDigits, encodeBarcode, isError, layout, toSvg, type Barcode, type BarcodeKind, type Geometry } from './lib/everyday-business-barcode';

type Row = [label: string, value: string];
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const info = (title: string, text?: string): TextResult['message'] => ({ tone: 'info', title, text });
const n = (o: Options, id: string) => Number(o[id]) || 0;
/** A percentage option (25 → 0.25). */
const rate = (o: Options, id: string) => n(o, id) / 100;
/**
 * Money that may be under one cent: two decimals as usual, but an amount under 1 that two decimals would round
 * away keeps at least 3 significant digits (a cost per click of 0.0125, a cost per impression of 0.0000123).
 */
const cash = (x: number) => (!Number.isFinite(x) || x === 0 || Math.abs(x) >= 1 || Number(x.toFixed(2)) === x
  ? money(x)
  : fmt(x, Math.min(20, Math.max(4, 2 - Math.floor(Math.log10(Math.abs(x)))))));
/** A rate as a percentage, with enough decimals to show two digits when it is tiny (0.0012%). */
const ratePct = (x: number) => pct(x, x === 0 ? 2 : Math.min(10, Math.max(2, 1 - Math.floor(Math.log10(Math.abs(x * 100))))));
/** Results this large are not meaningful on screen. */
const tooBig = (...xs: number[]) => xs.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e15);
const plural = (x: number, one: string, many = `${one}s`) => `${fmt(x, 0)} ${x === 1 ? one : many}`;
const profitLabel = (p: number) => (p < 0 ? 'Loss' : 'Profit');

// ---------- barcodes ----------

const imageOptions = (defBar: number, defHeight: number): OptionSpec[] => [
  seg('format', 'Format', 'png', [['png', 'PNG'], ['svg', 'SVG']]),
  rng('bar', 'Bar width', 1, 6, defBar, ' px'),
  rng('height', 'Bar height', 20, 300, defHeight, ' px', 10),
  tog('text', 'Show text under the bars', true),
];

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('This browser could not save the image.'))), 'image/png'));
}

/** Draws the layout as a PNG: white background, black bars, the readable text in a monospace font. */
async function pngOf(g: Geometry): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = g.width;
  canvas.height = g.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not draw the barcode.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, g.width, g.height);
  ctx.fillStyle = '#000000';
  for (const r of g.bars) ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const l of g.labels) { ctx.font = `${l.size}px ${FONT_STACK}`; ctx.fillText(l.text, l.x, l.y); }
  return canvasBlob(canvas);
}

const fileSafe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const RETAIL: BarcodeKind[] = ['ean13', 'ean8', 'upca'];

/** Encodes, draws and describes one barcode. */
async function barcode(kind: BarcodeKind, input: string, o: Options, opts: { check39?: boolean } = {}): Promise<TextResult> {
  const code = encodeBarcode(kind, input, opts);
  if (isError(code)) return bad(code.error, code.detail);
  const g = layout(code, { bar: n(o, 'bar'), height: n(o, 'height'), text: Boolean(o.text) });
  const svg = o.format === 'svg';
  const name = `${fileSafe(KIND_NAME[kind]).toLowerCase()}-${fileSafe(code.value) || 'barcode'}.${svg ? 'svg' : 'png'}`;
  const blob = svg ? new Blob([toSvg(g, `${KIND_NAME[kind]} ${code.value}`)], { type: 'image/svg+xml' }) : await pngOf(g);
  return { file: { blob, name }, ...describe(code, g, input, kind) };
}

function describe(code: Barcode, g: Geometry, input: string, kind: BarcodeKind): TextResult {
  const retail = RETAIL.includes(kind);
  const mm = (g.width / 300) * 25.4;
  const stats: Row[] = [];
  const rows: Row[] = [[retail ? 'Full number' : 'Encoded text', code.value]];
  if (retail && code.check) {
    const added = cleanDigits(input).length < code.value.length;
    stats.push(['Check digit', code.check]);
    rows.push(['Check digit', `${code.check} (${added ? 'added' : 'checked, correct'})`]);
  } else if (kind === 'code39' && code.check) {
    stats.push(['Check character', code.check]);
    rows.push(['Check character', `${code.check} (modulo 43)`]);
  } else {
    stats.push(['Characters', fmt([...code.value].length, 0)]);
  }
  if (kind === 'code128' && code.sets) rows.push(['Code sets used', code.sets.join(', then ')]);
  if (kind === 'upca') rows.push(['As EAN-13', `0${code.value}`]);
  if (kind === 'ean13' && /^97[89]/.test(code.value)) rows.push(['Kind of number', 'A book number (ISBN)']);
  if (kind === 'ean13' && /^977/.test(code.value)) rows.push(['Kind of number', 'A magazine number (ISSN)']);
  stats.push(['Width', `${fmt(g.width, 0)} px`], ['Height', `${fmt(g.height, 0)} px`]);
  rows.push(['Printed at 300 dpi', `${fmt(mm, 1)} mm wide`]);
  const upper = 'upperCased' in code && code.upperCased;
  const message = upper
    ? info('Changed to capitals', 'Code 39 has no lower-case letters, so the text is encoded in capitals.')
    : retail
      ? info('Shops need a number registered to you', 'This tool draws a barcode for any number, but it cannot issue numbers: those come from GS1. Printed at 300 dpi, a bar width of 4 px gives the standard size.')
      : undefined;
  return { stats, rows, message };
}

// ---------- Wi-Fi ----------

const AUTH_NAME: Record<WifiAuth, string> = { WPA: 'WPA, WPA2 or WPA3', WEP: 'WEP', nopass: 'None (open network)' };

function wifiProblem(auth: WifiAuth, password: string): string | undefined {
  if (auth === 'WPA' && !(password.length >= 8 && password.length <= 63) && !/^[0-9a-f]{64}$/i.test(password)) {
    return `WPA passwords are 8 to 63 characters long. This one has ${password.length}, so phones may not be able to join. Check it against your router.`;
  }
  if (auth === 'WEP' && ![5, 13].includes(password.length) && !/^([0-9a-f]{10}|[0-9a-f]{26})$/i.test(password)) {
    return 'WEP keys are 5 or 13 characters, or 10 or 26 hex digits. Check the key against your router.';
  }
  return undefined;
}

// ---------- engines ----------

const ENGINES: Record<string, () => TextEngine> = {
  'break-even-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('fixed', 'Fixed costs', 0, 1e12, 10000),
      dec('price', 'Price per unit', 0, 1e9, 50),
      dec('variable', 'Variable cost per unit', 0, 1e9, 30),
      dec('profit', 'Target profit (optional)', 0, 1e12, 0),
    ],
    run: (_s, o) => {
      const fixed = n(o, 'fixed'), price = n(o, 'price'), variable = n(o, 'variable'), target = n(o, 'profit');
      if (price <= 0) return bad('Enter a price above 0', 'Break-even needs the price you sell each unit for.');
      const r = breakEven(fixed, price, variable, target);
      if (r.margin <= 0) {
        return bad('The price does not cover the cost per unit', `Each unit costs ${cash(variable)} and sells for ${cash(price)}, so selling more never covers the fixed costs. Raise the price or lower the cost per unit.`);
      }
      if (tooBig(r.revenue, r.targetRevenue, r.units, r.targetUnits)) return bad('The numbers are too large', 'Check the fixed costs and the margin per unit.');
      const whole = (exact: number, units: number) => (Math.abs(exact - units) < 1e-9 ? fmt(units, 0) : `${fmt(exact, 2)}, so ${fmt(units, 0)}`);
      const rows: Row[] = [
        ['Contribution margin per unit', `${cash(price)} − ${cash(variable)} = ${cash(r.margin)}`],
        ['Contribution margin ratio', `${cash(r.margin)} ÷ ${cash(price)} = ${pct(r.ratio)}`],
        ['Break-even units', `${money(fixed)} ÷ ${cash(r.margin)} = ${whole(r.exact, r.units)}`],
        ['Break-even revenue', `${money(fixed)} ÷ ${pct(r.ratio)} = ${money(r.revenue)}`],
      ];
      if (target > 0) {
        const exact = (fixed + target) / r.margin;
        rows.push(['Units for the target profit', `(${money(fixed)} + ${money(target)}) ÷ ${cash(r.margin)} = ${whole(exact, r.targetUnits)}`], ['Revenue for the target profit', money(r.targetRevenue)]);
      }
      return {
        stats: [['Break-even units', fmt(r.units, 0)], ['Break-even revenue', money(r.revenue)], ['Contribution margin', cash(r.margin)], ['Margin ratio', pct(r.ratio)]],
        rows,
        message: fixed === 0
          ? info('With no fixed costs, every sale makes a profit', `Each unit adds ${cash(r.margin)}.`)
          : info(`Sell ${plural(r.units, 'unit')} to cover your costs`, `Each unit adds ${cash(r.margin)} towards the fixed costs, then to profit. This assumes the price and the cost per unit stay the same at every volume.`),
      };
    },
  }),

  'profit-margin-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'margin', [['margin', 'Margin from price'], ['price', 'Price from margin']]),
      dec('cost', 'Cost', 0, 1e12, 60),
      dec('price', 'Price', 0, 1e12, 100, 0.01, '', (o) => o.mode !== 'price'),
      dec('target', 'Target margin', 0, 100, 40, 0.01, '%', (o) => o.mode === 'price'),
    ],
    run: (_s, o) => {
      const cost = n(o, 'cost');
      if (o.mode === 'price') {
        const m = rate(o, 'target');
        if (m >= 1) return bad('Choose a margin below 100%', 'Margin is profit divided by the price, so it is always under 100% while there is any cost.');
        if (cost <= 0) return bad('Enter a cost above 0', 'With no cost, any price gives a 100% margin.');
        const r = priceForMargin(cost, m);
        if (tooBig(r.price)) return bad('The numbers are too large', 'Try a lower margin or cost.');
        return {
          stats: [['Price', cash(r.price)], ['Profit', cash(r.profit)], ['Markup', pct(r.markup)]],
          rows: [['Cost', cash(cost)], ['Price', cash(r.price)], ['Profit', cash(r.profit)], ['Margin', pct(m)], ['Markup', pct(r.markup)], ['Worked out as', `${cash(cost)} ÷ (1 − ${pct(m)}) = ${cash(r.price)}`]],
          message: info(`Sell at ${cash(r.price)} for a ${pct(m)} margin`, `That is a ${pct(r.markup)} markup on the cost. Margin is profit as a share of the price; markup is profit as a share of the cost.`),
        };
      }
      const price = n(o, 'price');
      if (price <= 0) return bad('Enter a price above 0', 'Margin is profit divided by the price, so it needs a price.');
      const r = fromCostAndPrice(cost, price);
      const stats: Row[] = [[profitLabel(r.profit), cash(Math.abs(r.profit))], ['Margin', pct(r.margin)]];
      if (cost > 0) stats.push(['Markup', pct(r.markup)]);
      return {
        stats,
        rows: [['Cost', cash(cost)], ['Price', cash(price)], [profitLabel(r.profit), cash(Math.abs(r.profit))], ['Margin', pct(r.margin)], ['Markup', cost > 0 ? pct(r.markup) : 'Not defined when the cost is 0']],
        message: r.profit < 0
          ? { tone: 'warning', title: 'The price is below the cost', text: `Each sale loses ${cash(-r.profit)}.` }
          : info(`You keep ${pct(r.margin)} of the price as profit`, 'Margin is profit as a share of the price. Markup is profit as a share of the cost, so it is the larger number.'),
      };
    },
  }),

  'markup-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'price', [['price', 'Price from markup'], ['markup', 'Markup from price']]),
      dec('cost', 'Cost', 0, 1e12, 40),
      dec('markup', 'Markup', 0, 1e6, 50, 0.01, '%', (o) => o.mode !== 'markup'),
      dec('price', 'Price', 0, 1e12, 60, 0.01, '', (o) => o.mode === 'markup'),
    ],
    run: (_s, o) => {
      const cost = n(o, 'cost');
      if (cost <= 0) return bad('Enter a cost above 0', 'Markup is added on top of the cost, so it needs a cost.');
      if (o.mode === 'markup') {
        const price = n(o, 'price');
        if (price <= 0) return bad('Enter a price above 0');
        const r = fromCostAndPrice(cost, price);
        return {
          stats: [['Markup', pct(r.markup)], [profitLabel(r.profit), cash(Math.abs(r.profit))], ['Margin', pct(r.margin)]],
          rows: [['Cost', cash(cost)], ['Price', cash(price)], [profitLabel(r.profit), cash(Math.abs(r.profit))], ['Markup', pct(r.markup)], ['Margin', pct(r.margin)], ['Worked out as', `(${cash(price)} − ${cash(cost)}) ÷ ${cash(cost)} = ${pct(r.markup)}`]],
          message: r.profit < 0
            ? { tone: 'warning', title: 'The price is below the cost', text: `Each sale loses ${cash(-r.profit)}.` }
            : info(`A ${pct(r.markup)} markup is a ${pct(r.margin)} margin`, 'Markup is profit as a share of the cost. Margin is profit as a share of the price.'),
        };
      }
      const m = rate(o, 'markup');
      const r = priceForMarkup(cost, m);
      if (tooBig(r.price)) return bad('The numbers are too large', 'Try a lower markup or cost.');
      return {
        stats: [['Price', cash(r.price)], ['Profit', cash(r.profit)], ['Margin', pct(r.margin)]],
        rows: [['Cost', cash(cost)], ['Markup', pct(m)], ['Price', cash(r.price)], ['Profit', cash(r.profit)], ['Margin', pct(r.margin)], ['Worked out as', `${cash(cost)} × (1 + ${pct(m)}) = ${cash(r.price)}`]],
        message: info(`A ${pct(m)} markup is a ${pct(r.margin)} margin`, 'Markup is profit as a share of the cost. Margin is profit as a share of the price.'),
      };
    },
  }),

  'commission-calculator': () => {
    const tiered = (o: Options) => o.plan === 'tiered';
    const three = (o: Options) => o.plan === 'tiered' && o.tiers === '3';
    return {
      input: 'none', live: true,
      options: [
        dec('sales', 'Sales amount', 0, 1e12, 50000),
        dec('base', 'Base pay', 0, 1e12, 0),
        seg('plan', 'Commission', 'flat', [['flat', 'Flat rate'], ['tiered', 'Tiered']]),
        dec('rate', 'Commission rate', 0, 100, 5, 0.01, '%', (o) => !tiered(o)),
        seg('tiers', 'Tiers', '3', [['2', '2 tiers'], ['3', '3 tiers']], tiered),
        dec('u1', 'Tier 1 up to', 0, 1e12, 20000, 0.01, '', tiered),
        dec('r1', 'Tier 1 rate', 0, 100, 5, 0.01, '%', tiered),
        dec('u2', 'Tier 2 up to', 0, 1e12, 40000, 0.01, '', three),
        dec('r2', 'Tier 2 rate', 0, 100, 7.5, 0.01, '%', tiered),
        dec('r3', 'Tier 3 rate', 0, 100, 10, 0.01, '%', three),
        seg('apply', 'Tier rates apply to', 'band', [['band', 'Each band'], ['all', 'All sales']], tiered),
      ],
      run: (_s, o) => {
        const sales = n(o, 'sales'), base = n(o, 'base');
        const note = info('Before tax', 'Commission and earnings are shown before tax and other deductions.');
        const effective = (c: number) => (sales > 0 ? pct(c / sales) : '0%');
        if (!tiered(o)) {
          const r = rate(o, 'rate');
          const c = sales * r;
          return {
            stats: [['Commission', money(c)], ['Total earnings', money(base + c)]],
            rows: [['Commission', `${money(sales)} × ${pct(r)} = ${money(c)}`], ['Base pay', money(base)], ['Total earnings', money(base + c)]],
            message: note,
          };
        }
        const u1 = n(o, 'u1'), u2 = n(o, 'u2');
        if (u1 <= 0) return bad('Tier 1 must end above 0', 'Enter the sales amount where tier 1 stops.');
        if (three(o) && u2 <= u1) return bad('Tier 2 must end above tier 1', `Tier 1 ends at ${money(u1)}, so tier 2 must end higher.`);
        const tiers: Tier[] = three(o)
          ? [{ rate: rate(o, 'r1'), upTo: u1 }, { rate: rate(o, 'r2'), upTo: u2 }, { rate: rate(o, 'r3'), upTo: Infinity }]
          : [{ rate: rate(o, 'r1'), upTo: u1 }, { rate: rate(o, 'r2'), upTo: Infinity }];
        const apply = o.apply === 'all' ? 'all' : 'band';
        const r = tieredCommission(sales, tiers, apply);
        const span = (p: { from: number; to: number }) => (!Number.isFinite(p.to) ? `above ${fmt(p.from)}` : p.from === 0 ? `up to ${fmt(p.to)}` : `${fmt(p.from)} to ${fmt(p.to)}`);
        const rows: Row[] = apply === 'band'
          ? r.parts.map((p, i) => [`Tier ${i + 1}: ${span(p)} at ${pct(p.rate)}`, `${money(p.base)} × ${pct(p.rate)} = ${money(p.amount)}`])
          : r.parts.filter((p) => p.base > 0 || (sales === 0 && p.from === 0)).map((p) => [`Tier reached: ${span(p)}`, `${money(sales)} × ${pct(p.rate)} = ${money(p.amount)}`]);
        rows.push(['Base pay', money(base)], ['Total earnings', money(base + r.total)]);
        return {
          stats: [['Commission', money(r.total)], ['Total earnings', money(base + r.total)], ['Effective rate', effective(r.total)]],
          rows,
          message: apply === 'all'
            ? info('The rate of the tier reached applies to all sales', 'Commission and earnings are shown before tax and other deductions.')
            : info('Each rate applies to the sales inside its band', 'Commission and earnings are shown before tax and other deductions.'),
        };
      },
    };
  },

  'freelance-rate-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('income', 'Target yearly income', 0, 1e12, 60000),
      dec('costs', 'Yearly business costs', 0, 1e12, 6000),
      dec('tax', 'Tax rate', 0, 99, 25, 0.1, '%'),
      dec('hours', 'Billable hours per week', 0, 100, 25, 0.5),
      num('off', 'Weeks off per year', 0, 51, 6),
    ],
    run: (_s, o) => {
      const hours = n(o, 'hours'), off = n(o, 'off');
      if (hours <= 0) return bad('Enter your billable hours', 'Billable hours are the hours you can charge clients for, not every hour you work.');
      if (off >= 52) return bad('Leave at least one working week');
      const r = freelanceRate({ income: n(o, 'income'), costs: n(o, 'costs'), tax: rate(o, 'tax'), hoursPerWeek: hours, weeksOff: off });
      if (tooBig(r.revenue)) return bad('The numbers are too large', 'Check the income and costs.');
      return {
        stats: [['Hourly rate', money(r.hourly)], ['Day rate (8 h)', money(r.daily)], ['Monthly billing', money(r.monthly)]],
        rows: [
          ['Hourly rate', `${money(r.revenue)} ÷ ${fmt(r.hours)} hours = ${money(r.hourly)}`],
          ['Day rate', `${money(r.hourly)} × 8 hours = ${money(r.daily)}`],
          ['Monthly billing', `${money(r.revenue)} ÷ 12 = ${money(r.monthly)}`],
          ['Yearly billing needed', `${money(n(o, 'income'))} ÷ (1 − ${pct(rate(o, 'tax'))}) + ${money(n(o, 'costs'))} = ${money(r.revenue)}`],
          ['Business costs', money(n(o, 'costs'))],
          ['Tax set aside', money(r.taxAmount)],
          ['Take-home pay', money(n(o, 'income'))],
          ['Monthly take-home', money(r.monthlyTakeHome)],
          ['Working weeks', fmt(r.weeks, 1)],
          ['Billable hours a year', fmt(r.hours, 1)],
        ],
        message: info(`Charge at least ${money(r.hourly)} an hour`, 'Tax here is one flat rate on profit; real tax has bands and allowances. Count holidays, public holidays and sick days as weeks off.'),
      };
    },
  }),

  'revenue-calculator': () => ({
    input: 'none', live: true,
    options: [
      num('units', 'Units sold per month', 0, 1e12, 500),
      dec('price', 'Price per unit', 0, 1e9, 20),
      num('months', 'Months to project', 1, 120, 12),
      // Step 1 keeps a minus key on phone keyboards (decimal pads have none); decimals can still be typed.
      dec('growth', 'Monthly growth', -100, 1000, 5, 1, '%'),
    ],
    run: (_s, o) => {
      const units = n(o, 'units'), price = n(o, 'price'), months = Math.round(n(o, 'months')), growth = rate(o, 'growth');
      if (months < 1) return bad('Project at least 1 month');
      const rows = revenueProjection(units, price, months, growth);
      const now = units * price, last = rows[rows.length - 1];
      if (tooBig(now, last.revenue, last.total)) return bad('The numbers grow too large to show', 'Try fewer months or a lower growth rate.');
      const table = ['Month\tUnits\tRevenue\tTotal so far', ...rows.map((r) => `${r.month}\t${Number(r.units.toFixed(2))}\t${r.revenue.toFixed(2)}\t${r.total.toFixed(2)}`)].join('\n');
      const change = now > 0 ? last.revenue / now - 1 : 0;
      return {
        stats: [['Revenue now', money(now)], [`Month ${months} revenue`, money(last.revenue)], [`Total over ${plural(months, 'month')}`, money(last.total)]],
        rows: [
          ['Revenue a month now', `${fmt(units)} × ${money(price)} = ${money(now)}`],
          ['A year at this rate', money(now * 12)],
          [`Month ${months} compared with now`, `${change >= 0 ? '+' : ''}${pct(change)}`],
          ['Average a month', money(last.total / months)],
        ],
        output: table,
        outputName: 'revenue-projection.tsv',
        message: info('A projection, not a forecast', 'It assumes the same growth every month and a steady price. Real sales rarely grow this evenly.'),
      };
    },
  }),

  'roi-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('invested', 'Amount invested', 0, 1e12, 10000),
      dec('returned', 'Amount returned', 0, 1e12, 12500),
      dec('years', 'Years held (optional)', 0, 100, 2, 0.1),
    ],
    run: (_s, o) => {
      const invested = n(o, 'invested'), returned = n(o, 'returned'), years = n(o, 'years');
      if (invested <= 0) return bad('Enter the amount invested', 'ROI compares the gain with what was put in, so it needs an amount above 0.');
      const r = roi(invested, returned, years);
      const annual = years > 0 ? (tooBig(r.annual) || Math.abs(r.annual) > 1e6 ? 'Too large' : pct(r.annual)) : null;
      const stats: Row[] = [['ROI', pct(r.roi)], [r.gain < 0 ? 'Loss' : 'Gain', money(Math.abs(r.gain))]];
      if (annual) stats.push(['Annualized ROI', annual]);
      return {
        stats,
        rows: [
          ['Amount invested', money(invested)],
          ['Amount returned', money(returned)],
          [r.gain < 0 ? 'Net loss' : 'Net gain', money(Math.abs(r.gain))],
          ['Return multiple', `${fmt(r.multiple, 4)}×`],
          ['Annualized ROI', annual ?? 'Enter the years held to see this'],
        ],
        message: info(
          annual && annual !== 'Too large' ? `${pct(r.roi)} in total, ${annual} a year` : `${pct(r.roi)} in total`,
          annual ? 'Annualized ROI is the steady yearly rate that grows the amount invested into the amount returned. ROI leaves out risk, fees, tax and inflation.' : 'Add the years held to compare investments of different lengths. ROI leaves out risk, fees, tax and inflation.',
        ),
      };
    },
  }),

  'roas-calculator': () => ({
    input: 'none', live: true,
    options: [
      dec('spend', 'Ad spend', 0, 1e12, 1000),
      dec('revenue', 'Revenue from ads', 0, 1e12, 4000),
      dec('margin', 'Profit margin', 0, 100, 40, 0.1, '%'),
    ],
    run: (_s, o) => {
      const spend = n(o, 'spend'), revenue = n(o, 'revenue'), margin = rate(o, 'margin');
      if (spend <= 0) return bad('Enter the ad spend', 'ROAS divides revenue by what the ads cost, so the spend must be above 0.');
      const r = roas(spend, revenue, margin);
      const ratio = (x: number) => `${fmt(x, 2)}:1`;
      const breakEven = margin > 0 ? ratio(r.breakEven) : 'None';
      const message: TextResult['message'] = margin <= 0
        ? { tone: 'warning', title: 'With a 0% margin, no ROAS breaks even', text: 'There is no profit on each sale to pay for the ads.' }
        : Math.abs(r.profit) < 0.005
          ? info('The ads break even', `At a ${pct(margin)} margin, the profit on these sales just covers the ad spend.`)
          : r.profit > 0
            ? { tone: 'success', title: 'The ads pay for themselves', text: `At a ${pct(margin)} margin you need ${ratio(r.breakEven)} to break even, and this is ${ratio(r.roas)}. ROAS counts revenue, not profit.` }
            : { tone: 'warning', title: 'The ads cost more than they earn', text: `At a ${pct(margin)} margin you need ${ratio(r.breakEven)} to break even, and this is ${ratio(r.roas)}. ROAS counts revenue, not profit.` };
      return {
        stats: [['ROAS', ratio(r.roas)], ['ROAS in percent', pct(r.roas)], ['Break-even ROAS', breakEven]],
        rows: [
          ['Worked out as', `${money(revenue)} ÷ ${money(spend)} = ${ratio(r.roas)}`],
          ['Revenue for each 1.00 spent', money(r.roas)],
          [`Profit on sales at ${pct(margin)}`, money(r.grossProfit)],
          [r.profit < 0 ? 'Loss after ad spend' : 'Profit after ad spend', money(Math.abs(r.profit))],
          ['Break-even ROAS', margin > 0 ? `${breakEven} (1 ÷ ${pct(margin)})` : 'None: a 0% margin never covers the ads'],
        ],
        message,
      };
    },
  }),

  'cpc-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('solve', 'Work out', 'rate', [['rate', 'CPC'], ['cost', 'Total cost'], ['count', 'Clicks']]),
      dec('cost', 'Total cost', 0, 1e12, 500, 0.01, '', (o) => o.solve !== 'cost'),
      num('clicks', 'Clicks', 0, 1e12, 1250, '', (o) => o.solve !== 'count'),
      dec('cpc', 'Cost per click', 0, 1e9, 0.4, 0.01, '', (o) => o.solve !== 'rate'),
    ],
    run: (_s, o) => {
      const note = info('What CPC tells you', 'It is what each click cost on average, not whether the click led to a sale.');
      if (o.solve === 'cost') {
        const per = n(o, 'cpc'), clicks = n(o, 'clicks');
        const cost = cpc.cost(per, clicks);
        return { stats: [['Total cost', money(cost)], ['Cost per click', cash(per)], ['Clicks', fmt(clicks, 0)]], rows: [['Worked out as', `${cash(per)} × ${fmt(clicks)} = ${money(cost)}`]], message: note };
      }
      if (o.solve === 'count') {
        const cost = n(o, 'cost'), per = n(o, 'cpc');
        if (per <= 0) return bad('Enter a cost per click above 0');
        const clicks = wholeDown(cpc.count(cost, per));
        return { stats: [['Clicks', fmt(clicks, 0)], ['Total cost', money(cost)], ['Cost per click', cash(per)]], rows: [['Worked out as', `${money(cost)} ÷ ${cash(per)} = ${fmt(cpc.count(cost, per), 2)}, so ${plural(clicks, 'whole click')}`]], message: note };
      }
      const cost = n(o, 'cost'), clicks = n(o, 'clicks');
      if (clicks <= 0) return bad('Enter the number of clicks', 'Cost per click divides the cost by the clicks, so there must be at least one click.');
      const per = cpc.rate(cost, clicks);
      return { stats: [['Cost per click', cash(per)], ['Total cost', money(cost)], ['Clicks', fmt(clicks, 0)]], rows: [['Worked out as', `${money(cost)} ÷ ${fmt(clicks)} = ${cash(per)}`]], message: note };
    },
  }),

  'cpm-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('solve', 'Work out', 'rate', [['rate', 'CPM'], ['cost', 'Total cost'], ['count', 'Impressions']]),
      dec('cost', 'Total cost', 0, 1e12, 250, 0.01, '', (o) => o.solve !== 'cost'),
      num('views', 'Impressions', 0, 1e12, 50000, '', (o) => o.solve !== 'count'),
      dec('cpm', 'CPM (cost per 1,000)', 0, 1e9, 5, 0.01, '', (o) => o.solve !== 'rate'),
    ],
    run: (_s, o) => {
      const note = info('CPM is the cost of 1,000 impressions', 'An impression is one showing of the ad. It does not mean someone looked at it or clicked.');
      if (o.solve === 'cost') {
        const rate1k = n(o, 'cpm'), views = n(o, 'views');
        const cost = cpm.cost(rate1k, views);
        return { stats: [['Total cost', money(cost)], ['CPM', cash(rate1k)], ['Impressions', fmt(views, 0)]], rows: [['Worked out as', `${cash(rate1k)} × ${fmt(views)} ÷ 1,000 = ${money(cost)}`]], message: note };
      }
      if (o.solve === 'count') {
        const cost = n(o, 'cost'), rate1k = n(o, 'cpm');
        if (rate1k <= 0) return bad('Enter a CPM above 0');
        const views = wholeDown(cpm.count(cost, rate1k));
        if (tooBig(views)) return bad('The numbers are too large');
        return { stats: [['Impressions', fmt(views, 0)], ['Total cost', money(cost)], ['CPM', cash(rate1k)]], rows: [['Worked out as', `${money(cost)} ÷ ${cash(rate1k)} × 1,000 = ${fmt(views, 0)}`]], message: note };
      }
      const cost = n(o, 'cost'), views = n(o, 'views');
      if (views <= 0) return bad('Enter the number of impressions', 'CPM divides the cost by the impressions, so there must be at least one.');
      const rate1k = cpm.rate(cost, views);
      return {
        stats: [['CPM', cash(rate1k)], ['Cost per impression', cash(cost / views)], ['Impressions', fmt(views, 0)]],
        rows: [['Worked out as', `${money(cost)} ÷ ${fmt(views)} × 1,000 = ${cash(rate1k)}`]],
        message: note,
      };
    },
  }),

  'ctr-calculator': () => ({
    input: 'none', live: true,
    options: [num('clicks', 'Clicks', 0, 1e12, 150), num('views', 'Impressions', 0, 1e12, 10000)],
    run: (_s, o) => {
      const clicks = n(o, 'clicks'), views = n(o, 'views');
      if (views <= 0) return bad('Enter the number of impressions', 'CTR divides clicks by impressions, so there must be at least one impression.');
      const ctr = share(clicks, views);
      return {
        stats: clicks > 0 && clicks <= views ? [['CTR', ratePct(ctr)], ['Impressions per click', fmt(views / clicks, 1)]] : [['CTR', ratePct(ctr)]],
        rows: [['Worked out as', `${fmt(clicks)} ÷ ${fmt(views)} × 100 = ${ratePct(ctr)}`], ['Impressions without a click', fmt(Math.max(0, views - clicks), 0)]],
        message: clicks > views
          ? { tone: 'warning', title: 'More clicks than impressions', text: 'Check the numbers. Usually each click comes from an impression, though some platforms count several clicks on one view.' }
          : info('CTR shows how often people who saw it clicked', 'It does not show what they did after the click.'),
      };
    },
  }),

  'conversion-rate-calculator': () => ({
    input: 'none', live: true,
    options: [
      num('conversions', 'Conversions', 0, 1e12, 30),
      num('visitors', 'Visitors', 0, 1e12, 1200),
      num('target', 'Target conversions (optional)', 0, 1e12, 0),
    ],
    run: (_s, o) => {
      const conv = n(o, 'conversions'), visitors = n(o, 'visitors'), target = n(o, 'target');
      if (visitors <= 0) return bad('Enter the number of visitors', 'The rate divides conversions by visitors, so there must be at least one visitor.');
      const r = share(conv, visitors);
      const stats: Row[] = [['Conversion rate', ratePct(r)]];
      if (conv > 0) stats.push(['Visitors per conversion', fmt(visitors / conv, 1)]);
      const rows: Row[] = [['Worked out as', `${fmt(conv)} ÷ ${fmt(visitors)} × 100 = ${ratePct(r)}`]];
      if (target > 0 && r > 0) {
        const need = visitorsNeeded(target, r);
        if (tooBig(need)) return bad('The numbers are too large', 'At this conversion rate the target needs more visitors than can be shown. Check the conversions and visitors.');
        stats.push(['Visitors needed', fmt(need, 0)]);
        rows.push([`Visitors for ${plural(target, 'conversion')}`, `${fmt(target)} ÷ ${ratePct(r)} = ${fmt(need, 0)}`], ['More visitors than now', fmt(Math.max(0, need - visitors), 0)]);
      } else rows.push(['Visitors needed', target > 0 ? 'Needs at least one conversion so far' : 'Enter a target to see this']);
      return {
        stats,
        rows,
        message: conv > visitors
          ? { tone: 'warning', title: 'More conversions than visitors', text: 'Check the numbers. If one visitor can convert more than once, the rate can pass 100%.' }
          : target > 0 && r === 0
            ? { tone: 'warning', title: 'No conversions yet', text: 'The visitors needed for a target cannot be worked out until there is at least one conversion.' }
            : info('Based on past visitors', 'The visitors needed assume the rate stays the same, which it rarely does exactly.'),
      };
    },
  }),

  'utm-link-builder': () => ({
    input: 'none', live: true,
    options: [
      txt('url', 'Website URL', 'https://example.com/spring-sale', 'https://example.com/page'),
      txt('source', 'Campaign source', 'newsletter', 'google, newsletter, facebook'),
      txt('medium', 'Campaign medium', 'email', 'cpc, email, social'),
      txt('campaign', 'Campaign name', 'spring_sale', 'spring_sale'),
      txt('term', 'Campaign term (optional)', '', 'Paid search keywords'),
      txt('content', 'Campaign content (optional)', '', 'Tells two links or ads apart'),
      tog('lower', 'Use lower case values', false),
    ],
    run: (_s, o) => {
      const v = (id: string) => { const s = String(o[id] ?? '').trim(); return o.lower ? s.toLowerCase() : s; };
      const values: Record<UtmKey, string> = { utm_source: v('source'), utm_medium: v('medium'), utm_campaign: v('campaign'), utm_term: v('term'), utm_content: v('content') };
      const r = buildUtm(String(o.url ?? ''), values);
      if (!r.ok) return bad(r.title, r.text);
      if (!values.utm_source) return bad('Add a campaign source', 'utm_source is required. It names where the visit comes from, such as google or newsletter.');
      const notes: string[] = [];
      if (r.addedScheme) notes.push('https:// was added to the start of the address.');
      if (r.replaced) notes.push('The UTM tags already in the address were replaced.');
      if (!o.lower && Object.values(values).some((x) => /[A-Z]/.test(x))) notes.push('Analytics tools treat capitals as different: Email and email count as two mediums. Turn on lower case values to avoid this.');
      if (Object.values(values).some((x) => /\s/.test(x))) notes.push('Spaces are written as +, which analytics tools read as spaces.');
      const missing = (['utm_medium', 'utm_campaign'] as UtmKey[]).filter((k) => !values[k]);
      const message: TextResult['message'] = missing.length
        ? { tone: 'warning', title: `Add a ${missing.map((k) => (k === 'utm_medium' ? 'medium' : 'campaign name')).join(' and a ')}`, text: `Analytics tools group visits by source, medium and campaign. ${notes.join(' ')}`.trim() }
        : notes.length ? info(notes[0].replace(/\.$/, ''), notes.slice(1).join(' ') || undefined) : undefined;
      return {
        output: r.url,
        outputName: 'utm-link.txt',
        rows: [...r.params.map(([k, x]): Row => [k, x]), ['Length', `${fmt(r.url.length, 0)} characters`]],
        message,
      };
    },
  }),

  'barcode-generator': () => ({
    input: 'none', live: true,
    options: [
      sel('type', 'Barcode type', 'code128', [['code128', 'Code 128: any text'], ['code39', 'Code 39: capitals and digits'], ['ean13', 'EAN-13: products'], ['ean8', 'EAN-8: small products'], ['upca', 'UPC-A: products in North America']]),
      txt('text128', 'Text', 'Locraft 2026', 'Letters, digits and symbols', (o) => o.type === 'code128', true),
      txt('text39', 'Text', 'LOCRAFT-2026', 'A to Z, 0 to 9 and - . $ / + %', (o) => o.type === 'code39', true),
      txt('ean13', 'Digits', '400638133393', '12 digits, or 13 with the check digit', (o) => o.type === 'ean13', true),
      txt('ean8', 'Digits', '9638507', '7 digits, or 8 with the check digit', (o) => o.type === 'ean8', true),
      txt('upca', 'Digits', '03600029145', '11 digits, or 12 with the check digit', (o) => o.type === 'upca', true),
      tog('check39', 'Add a check character', false, (o) => o.type === 'code39'),
      ...imageOptions(2, 80),
    ],
    run: (_s, o) => {
      const kind = (['code128', 'code39', 'ean13', 'ean8', 'upca'].includes(String(o.type)) ? o.type : 'code128') as BarcodeKind;
      const field = kind === 'code128' ? 'text128' : kind === 'code39' ? 'text39' : kind;
      return barcode(kind, String(o[field] ?? ''), o, { check39: Boolean(o.check39) });
    },
  }),

  'ean-13-barcode-generator': () => ({
    input: 'none', live: true,
    options: [txt('digits', 'Digits', '400638133393', '12 digits, or 13 with the check digit', undefined, true), ...imageOptions(3, 100)],
    run: (_s, o) => barcode('ean13', String(o.digits ?? ''), o),
  }),

  'upc-a-barcode-generator': () => ({
    input: 'none', live: true,
    options: [txt('digits', 'Digits', '03600029145', '11 digits, or 12 with the check digit', undefined, true), ...imageOptions(3, 100)],
    run: (_s, o) => barcode('upca', String(o.digits ?? ''), o),
  }),

  'wi-fi-qr-code-generator': () => ({
    input: 'none', live: true,
    options: [
      txt('ssid', 'Network name', '', 'Your Wi-Fi name'),
      secret('password', 'Password', 'The Wi-Fi password', 'off', (o) => o.auth !== 'nopass'),
      seg('auth', 'Security', 'WPA', [['WPA', 'WPA/WPA2/WPA3'], ['WEP', 'WEP'], ['nopass', 'None']]),
      tog('hidden', 'Hidden network', false),
      tog('reveal', 'Show the password in the text', false, (o) => o.auth !== 'nopass'),
      seg('format', 'Format', 'png', [['png', 'PNG'], ['svg', 'SVG']]),
      rng('size', 'Size', 128, 2048, 512, ' px', 64),
    ],
    run: async (_s, o) => {
      const ssid = String(o.ssid ?? '');
      const auth = (['WPA', 'WEP', 'nopass'].includes(String(o.auth)) ? o.auth : 'WPA') as WifiAuth;
      const password = auth === 'nopass' ? '' : String(o.password ?? '');
      if (!ssid) return { message: info('Enter the network name', 'It is the name your phone shows in its Wi-Fi list. Capitals and spaces must match exactly.') };
      if (auth !== 'nopass' && !password) return { message: info('Enter the password', 'Or choose None under Security for an open network.') };
      const text = wifiString({ ssid, password, auth, hidden: Boolean(o.hidden) });
      const shown = auth === 'nopass' || o.reveal ? text : wifiString({ ssid, password: '••••••••', auth, hidden: Boolean(o.hidden) });
      const { makeQr } = await import('../imagetools');
      const format = o.format === 'svg' ? 'svg' : 'png';
      const blob = await makeQr(text, { format, size: Math.round(n(o, 'size')) || 512, level: 'M', margin: 4, dark: '#000000', light: '#ffffff' });
      const problem = byteLength(ssid) > 32 ? 'Network names are at most 32 bytes long, so check the name against your router.' : wifiProblem(auth, password);
      return {
        file: { blob, name: `wifi-qr-code.${format}` },
        rows: [['Encoded text', shown], ['Network', ssid], ['Security', AUTH_NAME[auth]], ['Hidden network', o.hidden ? 'Yes' : 'No']],
        message: problem
          ? { tone: 'warning', title: 'Check the details', text: problem }
          : info('Scan it with a phone camera to join', auth === 'nopass'
            ? 'Most phones can join from the camera app; older ones may need a scanner app. Anyone who scans the code can join.'
            : 'Most phones can join from the camera app; older ones may need a scanner app. Anyone who scans the code can read the password. It is not saved in your history.'),
      };
    },
  }),
};

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', compactDisplay: 'long', maximumSignificantDigits: 3 });

/**
 * Headline figures sit in narrow tiles that hold about 11 characters on a phone, so longer numbers are shortened
 * there (12,345,678.90 → 12.3 million, keeping any "%" or " px" after the number). The rows keep exact values.
 */
export function fitStat(value: string): string {
  if (value.length <= 11) return value;
  const m = /^(-?\d[\d,]*(?:\.\d+)?)(.*)$/.exec(value);
  const x = m ? Number(m[1].replace(/,/g, '')) : NaN;
  return Number.isFinite(x) ? `${COMPACT.format(x)}${m![2]}` : value;
}

export const TEXT_ENGINES: Record<string, () => TextEngine> = Object.fromEntries(Object.entries(ENGINES).map(([slug, make]) => [slug, (): TextEngine => {
  const engine = make();
  return {
    ...engine,
    run: async (input, o, second) => {
      const r = await engine.run(input, o, second);
      return r.stats ? { ...r, stats: r.stats.map(([k, v]): Row => [k, fitStat(v)]) } : r;
    },
  };
}]));
