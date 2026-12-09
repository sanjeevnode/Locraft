// Small helpers shared by calculators: number formatting and parsing. No heavy imports.

/** 1234.5 → "1,234.5" (up to `max` decimals, trailing zeros dropped). */
export function fmt(n: number, max = 2): string {
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('en', { maximumFractionDigits: max }).format(n);
}

/** Money with exactly two decimals: 1234.5 → "1,234.50". The currency symbol is left to the reader. */
export const money = (n: number) => (Number.isFinite(n) ? new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) : '—');

/** A percentage: 0.1234 → "12.34%". */
export const pct = (fraction: number, max = 2) => `${fmt(fraction * 100, max)}%`;

/** Days between two YYYY-MM-DD dates (b − a), counted in whole calendar days. */
export function daysBetween(a: string, b: string): number {
  const d = (s: string) => { const [y, m, dd] = s.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
  return Math.round((d(b) - d(a)) / 86_400_000);
}

/** A YYYY-MM-DD string as a readable date: "9 December 2026". */
export function longDate(s: string): string {
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
}

export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
