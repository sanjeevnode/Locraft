// Engines for src/tools/more/everyday-basics.ts. Calculators are TEXT_ENGINES with input 'none' and live: true.
import { dec, day, num, seg, tog, today } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { daysBetween, fmt, isDate, longDate } from '../calc';
import { randomBelow } from '../passwords';

const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'percentage-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'of', [['of', 'X% of Y'], ['is', 'X is what % of Y'], ['change', '% change from X to Y']]),
      dec('x', 'X', -1e12, 1e12, 15, 0.01),
      dec('y', 'Y', -1e12, 1e12, 200, 0.01),
    ],
    run: (_s, o) => {
      const x = Number(o.x), y = Number(o.y);
      if (o.mode === 'of') return { stats: [[`${fmt(x)}% of ${fmt(y)}`, fmt((x / 100) * y, 4)]] };
      if (y === 0) return bad('Y cannot be 0', 'A number cannot be a percentage of zero.');
      if (o.mode === 'is') return { stats: [[`${fmt(x)} of ${fmt(y)}`, `${fmt((x / y) * 100, 4)}%`]] };
      if (x === 0) return bad('X cannot be 0', 'A change from zero has no percentage.');
      const change = ((y - x) / Math.abs(x)) * 100;
      return { stats: [[change >= 0 ? 'Increase' : 'Decrease', `${fmt(Math.abs(change), 4)}%`], ['Difference', fmt(y - x, 4)]] };
    },
  }),
  'random-number-generator': () => ({
    input: 'none', action: 'Generate',
    options: [num('min', 'From', -1e9, 1e9, 1), num('max', 'To', -1e9, 1e9, 100), num('count', 'How many', 1, 1000, 1), tog('unique', 'No repeats', true)],
    run: (_s, o) => {
      const lo = Math.ceil(Math.min(Number(o.min), Number(o.max))), hi = Math.floor(Math.max(Number(o.min), Number(o.max)));
      const span = hi - lo + 1, count = Number(o.count);
      if (o.unique && count > span) return bad('Not enough numbers', `There are only ${fmt(span)} whole numbers from ${fmt(lo)} to ${fmt(hi)}.`);
      const out: number[] = [];
      const seen = new Set<number>();
      while (out.length < count) {
        const n = lo + randomBelow(span);
        if (o.unique && seen.has(n)) continue;
        seen.add(n); out.push(n);
      }
      return { output: out.join('\n'), outputName: 'random-numbers.txt', stats: count === 1 ? [['Your number', fmt(out[0], 0)]] : undefined };
    },
  }),
  'age-calculator': () => ({
    input: 'none', live: true,
    options: [day('born', 'Date of birth', '1995-06-15'), day('on', 'Age on', today())],
    run: (_s, o) => {
      if (!isDate(o.born) || !isDate(o.on)) return {};
      const [by, bm, bd] = String(o.born).split('-').map(Number);
      const [ty, tm, td] = String(o.on).split('-').map(Number);
      if (daysBetween(String(o.born), String(o.on)) < 0) return bad('The birth date is after the other date');
      // Whole months are counted to the last monthly anniversary on or before the date (31 January plus one month
      // is 28 or 29 February), then the days after it. Counting days first can go negative (31 Jan to 1 Mar).
      const target = Date.UTC(ty, tm - 1, td);
      const after = (m: number) => {
        const y = by + Math.floor((bm - 1 + m) / 12), mo = (bm - 1 + m) % 12;
        return Date.UTC(y, mo, Math.min(bd, new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()));
      };
      let whole = (ty - by) * 12 + (tm - bm);
      if (after(whole) > target) whole--;
      const days = Math.round((target - after(whole)) / 86_400_000);
      const years = Math.floor(whole / 12), months = whole % 12;
      const total = daysBetween(String(o.born), String(o.on));
      // Next birthday (29 February counts as 1 March in other years).
      let next = new Date(Date.UTC(ty, bm - 1, bd));
      if (next.getUTCMonth() !== bm - 1) next = new Date(Date.UTC(ty, 2, 1));
      if (next.getTime() < Date.UTC(ty, tm - 1, td)) { next = new Date(Date.UTC(ty + 1, bm - 1, bd)); if (next.getUTCMonth() !== bm - 1) next = new Date(Date.UTC(ty + 1, 2, 1)); }
      const toNext = Math.round((next.getTime() - Date.UTC(ty, tm - 1, td)) / 86_400_000);
      return {
        stats: [['Years', fmt(years, 0)], ['Months', fmt(months, 0)], ['Days', fmt(days, 0)]],
        rows: [
          ['Born', longDate(String(o.born))],
          ['In months', fmt(years * 12 + months, 0)],
          ['In weeks', fmt(Math.floor(total / 7), 0)],
          ['In days', fmt(total, 0)],
          ['Next birthday', toNext === 0 ? 'Today' : `In ${fmt(toNext, 0)} ${toNext === 1 ? 'day' : 'days'}`],
        ],
      };
    },
  }),
};
