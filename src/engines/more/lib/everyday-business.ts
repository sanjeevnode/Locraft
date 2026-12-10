// Pure maths for the everyday-business calculators. No DOM and no formatting, so every formula is unit-tested.
// Rates come in as fractions (0.25 for 25%). Results that do not exist (a margin on a price of 0) are NaN or
// Infinity here; the engines check the inputs first and explain the problem instead of showing them.

/** A value a hair from a whole number (floating-point dust from one division, a few ulps at most) is that whole number. */
const snap = (x: number) => { const r = Math.round(x); return Math.abs(x - r) <= Math.max(1e-9, 4 * Number.EPSILON * Math.abs(x)) ? r : x; };
/** Rounds a count up to whole units, ignoring floating-point dust (2.0000000000000004 stays 2). */
export const wholeUp = (x: number) => (Number.isFinite(x) ? Math.ceil(snap(x)) || 0 : x);
/** Rounds a count down to whole units, ignoring floating-point dust (2.9999999999999996 becomes 3). */
export const wholeDown = (x: number) => (Number.isFinite(x) ? Math.floor(snap(x)) || 0 : x);

// ---------- break-even ----------

export interface BreakEven {
  /** Contribution margin per unit: price minus variable cost. */
  margin: number;
  /** Contribution margin as a share of the price. */
  ratio: number;
  /** Units to break even, as a fraction (fixed costs / margin). */
  exact: number;
  /** Whole units to sell before there is no loss. */
  units: number;
  /** Sales revenue at break-even (fixed costs / margin ratio). */
  revenue: number;
  /** Whole units, and revenue, to reach the target profit. */
  targetUnits: number;
  targetRevenue: number;
}

export function breakEven(fixed: number, price: number, variable: number, targetProfit = 0): BreakEven {
  const margin = price - variable;
  const ratio = price > 0 ? margin / price : NaN;
  const exact = margin > 0 ? fixed / margin : Infinity;
  const target = margin > 0 ? (fixed + targetProfit) / margin : Infinity;
  return { margin, ratio, exact, units: wholeUp(exact), revenue: exact * price, targetUnits: wholeUp(target), targetRevenue: target * price };
}

// ---------- margin and markup ----------

export interface Pricing { cost: number; price: number; profit: number; margin: number; markup: number }

const pricing = (cost: number, price: number): Pricing => {
  const profit = price - cost;
  return { cost, price, profit, margin: price !== 0 ? profit / price : NaN, markup: cost !== 0 ? profit / cost : NaN };
};

/** Cost and selling price → profit, margin (profit / price) and markup (profit / cost). */
export const fromCostAndPrice = (cost: number, price: number) => pricing(cost, price);
/** The price that gives a target margin: cost / (1 − margin). A margin of 1 (100%) has no price. */
export const priceForMargin = (cost: number, margin: number) => pricing(cost, margin < 1 ? cost / (1 - margin) : Infinity);
/** The price after a markup on cost: cost × (1 + markup). */
export const priceForMarkup = (cost: number, markup: number) => pricing(cost, cost * (1 + markup));

// ---------- commission ----------

export interface Tier { rate: number; upTo: number }
export interface TierPart { from: number; to: number; rate: number; base: number; amount: number }

/**
 * Commission on `sales` over tiers (each `upTo` higher than the last; the last tier has upTo Infinity).
 * 'band': each rate applies only to the part of sales inside its band, like tax bands.
 * 'all': the rate of the highest tier reached applies to all sales.
 */
export function tieredCommission(sales: number, tiers: Tier[], apply: 'band' | 'all'): { total: number; parts: TierPart[] } {
  // The tier the sales fall in: the first whose upper limit is not below them (limits are inclusive).
  const top = Math.max(0, tiers.findIndex((t) => sales <= t.upTo));
  const parts = tiers.map((t, i) => {
    const from = i ? tiers[i - 1].upTo : 0;
    const base = apply === 'band' ? Math.max(0, Math.min(sales, t.upTo) - from) : i === top ? sales : 0;
    return { from, to: t.upTo, rate: t.rate, base, amount: base * t.rate };
  });
  return { total: parts.reduce((s, p) => s + p.amount, 0), parts };
}

// ---------- freelance rate ----------

export interface FreelanceIn { income: number; costs: number; tax: number; hoursPerWeek: number; weeksOff: number; hoursPerDay?: number }
export interface FreelanceOut { revenue: number; taxAmount: number; weeks: number; hours: number; hourly: number; daily: number; monthly: number; monthlyTakeHome: number }

/**
 * What to charge so that, after yearly costs and a flat tax on profit, `income` is left.
 * Revenue = income / (1 − tax) + costs, spread over the billable hours of a 52-week year.
 */
export function freelanceRate(i: FreelanceIn): FreelanceOut {
  const revenue = i.income / (1 - i.tax) + i.costs;
  const weeks = 52 - i.weeksOff;
  const hours = i.hoursPerWeek * weeks;
  const hourly = revenue / hours;
  return { revenue, taxAmount: revenue - i.costs - i.income, weeks, hours, hourly, daily: hourly * (i.hoursPerDay ?? 8), monthly: revenue / 12, monthlyTakeHome: i.income / 12 };
}

// ---------- revenue projection ----------

export interface MonthRow { month: number; units: number; revenue: number; total: number }

/** Revenue now (units × price) and month by month, growing by `growth` (0.05 = 5%) each month. Month 1 is now. */
export function revenueProjection(units: number, price: number, months: number, growth: number): MonthRow[] {
  const rows: MonthRow[] = [];
  let total = 0;
  for (let m = 1; m <= months; m++) {
    const f = Math.pow(1 + growth, m - 1);
    const revenue = units * price * f;
    total += revenue;
    rows.push({ month: m, units: units * f, revenue, total });
  }
  return rows;
}

// ---------- returns ----------

export interface Roi { gain: number; roi: number; multiple: number; annual: number }

/** Return on investment, and the steady yearly rate that turns `invested` into `returned` over `years` (NaN when years is 0). */
export function roi(invested: number, returned: number, years = 0): Roi {
  const multiple = returned / invested;
  return { gain: returned - invested, roi: (returned - invested) / invested, multiple, annual: years > 0 ? Math.pow(multiple, 1 / years) - 1 : NaN };
}

export interface Roas { roas: number; breakEven: number; grossProfit: number; profit: number }

/** Return on ad spend (revenue / spend). Break-even ROAS is 1 / margin: below it, the ads cost more than they earn. */
export function roas(spend: number, revenue: number, margin: number): Roas {
  const grossProfit = revenue * margin;
  return { roas: revenue / spend, breakEven: margin > 0 ? 1 / margin : Infinity, grossProfit, profit: grossProfit - spend };
}

// ---------- ad metrics ----------

/** Cost per click, total cost or clicks: any one from the other two. */
export const cpc = { rate: (cost: number, clicks: number) => cost / clicks, cost: (rate: number, clicks: number) => rate * clicks, count: (cost: number, rate: number) => cost / rate };
/** Cost per 1,000 impressions, total cost or impressions: any one from the other two. */
export const cpm = { rate: (cost: number, views: number) => (cost / views) * 1000, cost: (rate: number, views: number) => (rate * views) / 1000, count: (cost: number, rate: number) => (cost / rate) * 1000 };
/** A share of a whole: clicks / impressions, conversions / visitors. */
export const share = (part: number, whole: number) => part / whole;
/** Visitors needed for a number of conversions at a conversion rate (a fraction), in whole visitors. */
export const visitorsNeeded = (target: number, rate: number) => wholeUp(target / rate);

// ---------- links and codes ----------

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
export type UtmKey = (typeof UTM_KEYS)[number];

export type UtmResult =
  | { ok: true; url: string; addedScheme: boolean; replaced: boolean; params: [UtmKey, string][] }
  | { ok: false; title: string; text: string };

/** The name of one `key=value` part of a query string, decoded the way analytics tools read it. */
function queryKey(part: string): string {
  const key = part.split('=')[0].replace(/\+/g, ' ');
  try { return decodeURIComponent(key); } catch { return key; }
}

/**
 * Adds UTM tags to a web address. A missing https:// is added, UTM tags already in the address are replaced,
 * other query parameters and the #fragment are kept exactly as they were written (a bare `?flag` stays `?flag`,
 * `%20` stays `%20`). The tags are encoded by URLSearchParams.
 */
export function buildUtm(address: string, values: Partial<Record<UtmKey, string>>): UtmResult {
  let raw = address.trim();
  if (!raw) return { ok: false, title: 'Enter the web address', text: 'Paste the page the link should open, such as https://example.com/sale.' };
  const addedScheme = !/^[a-z][a-z0-9+.-]*:/i.test(raw) || /^[^/:]+:\d+(\/|$)/.test(raw);
  if (addedScheme) raw = `https://${raw.replace(/^\/+/, '')}`;
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, title: 'This is not a valid web address', text: 'Check for spaces or missing parts. A web address looks like https://example.com/page.' }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, title: 'Use a web address', text: 'UTM tags only work on http:// and https:// links.' };
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return { ok: false, title: 'The address has no domain', text: 'A web address needs a domain such as example.com.' };
  // Rewriting the query through url.searchParams would re-encode every other parameter too, so the parts that
  // are not UTM tags are kept as written and the new tags are added after them.
  const parts = url.search.slice(1).split('&').filter(Boolean);
  const kept = parts.filter((p) => !(UTM_KEYS as readonly string[]).includes(queryKey(p)));
  const params: [UtmKey, string][] = [];
  for (const k of UTM_KEYS) {
    const v = (values[k] ?? '').trim();
    if (v) params.push([k, v]);
  }
  const tags = new URLSearchParams(params).toString();
  url.search = [...kept, tags].filter(Boolean).join('&');
  return { ok: true, url: url.href, addedScheme, replaced: kept.length < parts.length, params };
}

export type WifiAuth = 'WPA' | 'WEP' | 'nopass';

/** Escapes the characters the Wi-Fi QR format treats as special: \ ; , : and ". */
export const wifiEscape = (s: string) => s.replace(/[\\;,:"]/g, (c) => `\\${c}`);

/** The text phones read from a Wi-Fi QR code: WIFI:T:WPA;S:name;P:password;H:true;; (P only with a password, H only when hidden). */
export function wifiString(o: { ssid: string; password: string; auth: WifiAuth; hidden: boolean }): string {
  const parts = [`T:${o.auth}`, `S:${wifiEscape(o.ssid)}`];
  if (o.auth !== 'nopass') parts.push(`P:${wifiEscape(o.password)}`);
  if (o.hidden) parts.push('H:true');
  return `WIFI:${parts.join(';')};;`;
}

/** UTF-8 length in bytes: a network name may be at most 32 bytes. */
export const byteLength = (s: string) => new TextEncoder().encode(s).length;
