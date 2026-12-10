// Batch everyday-time: the date, duration and time zone maths, checked against values worked out by hand.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/everyday-time';
import {
  addMonths, addWorkingDays, clock12, clock24, countWorkingDays, dayNumber, dayOfYear, dhms, diffYmd, durationWords, fromDayNumber, hms,
  isoDuration, isoWeek, isoWeekMonday, isoWeeksInYear, makeCountdownHash, nextPhase, offsetDiff, offsetLabel, offsetMinutes, parseClock,
  parseDuration, parseDurationList, parseHolidays, parseYmd, readCountdownHash, searchPlaces, allZones, timerText, weekday, weekendMask,
  ymdString, zoneCity, zoneOptions, zonedParts, zonedToUtc, utcMs,
} from '@/engines/more/lib/everyday-time';

const d = (s: string) => dayNumber(parseYmd(s)!);
const ymd = (n: number) => ymdString(fromDayNumber(n));
const SAT_SUN = weekendMask([5, 6]);

async function run(slug: string, o: Options = {}, input = ''): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...o });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];

describe('calendar dates', () => {
  it('reads only real dates', () => {
    expect(parseYmd('2024-02-29')).toEqual({ y: 2024, m: 2, d: 29 });
    expect(parseYmd('2026-02-29')).toBeNull();
    expect(parseYmd('2026-13-01')).toBeNull();
    expect(parseYmd('0000-01-01')).toBeNull();
    expect(parseYmd('26-1-1')).toBeNull();
    expect(parseYmd(42)).toBeNull();
  });

  it('numbers days and weekdays the same way the browser does, even for years before 100', () => {
    for (let n = -800_000; n < 3_000_000; n += 997) {
      expect(weekday(n)).toBe((new Date(n * 86_400_000).getUTCDay() + 6) % 7);
      expect(dayNumber(fromDayNumber(n))).toBe(n);
    }
    expect(ymd(d('0050-03-01'))).toBe('0050-03-01');
    expect(weekday(d('2026-12-09'))).toBe(2); // a Wednesday
  });

  it('adds months and keeps the day where it exists', () => {
    expect(addMonths(parseYmd('2026-01-31')!, 1)).toEqual({ date: { y: 2026, m: 2, d: 28 }, clamped: true });
    expect(addMonths(parseYmd('2024-01-31')!, 1)).toEqual({ date: { y: 2024, m: 2, d: 29 }, clamped: true });
    expect(addMonths(parseYmd('2026-03-31')!, -1)).toEqual({ date: { y: 2026, m: 2, d: 28 }, clamped: true });
    expect(addMonths(parseYmd('2024-02-29')!, 12)).toEqual({ date: { y: 2025, m: 2, d: 28 }, clamped: true });
    expect(addMonths(parseYmd('2026-05-15')!, 12)).toEqual({ date: { y: 2027, m: 5, d: 15 }, clamped: false });
    expect(addMonths(parseYmd('2026-05-15')!, -13)).toEqual({ date: { y: 2025, m: 4, d: 15 }, clamped: false });
  });

  it('splits a span into years, months and days with nothing negative', () => {
    expect(diffYmd(parseYmd('1995-06-15')!, parseYmd('2026-12-09')!)).toEqual({ years: 31, months: 5, days: 24, totalMonths: 377 });
    expect(diffYmd(parseYmd('2026-01-31')!, parseYmd('2026-03-01')!)).toEqual({ years: 0, months: 1, days: 1, totalMonths: 1 });
    expect(diffYmd(parseYmd('2024-02-29')!, parseYmd('2025-02-28')!)).toEqual({ years: 1, months: 0, days: 0, totalMonths: 12 });
    expect(diffYmd(parseYmd('2026-12-09')!, parseYmd('2026-12-09')!)).toEqual({ years: 0, months: 0, days: 0, totalMonths: 0 });
    // Every span from one start date: the parts add back up to the end date.
    const a = parseYmd('2023-01-31')!;
    for (let n = d('2023-01-31'); n < d('2025-03-05'); n++) {
      const r = diffYmd(a, fromDayNumber(n));
      expect(r.days).toBeGreaterThanOrEqual(0);
      expect(dayNumber(addMonths(a, r.totalMonths)!.date) + r.days).toBe(n);
    }
  });

  it('counts working days, weekends and holidays', () => {
    // December 2026: 31 days, 8 of them Saturdays or Sundays.
    expect(countWorkingDays(d('2026-12-01'), d('2027-01-01'), SAT_SUN)).toEqual({ total: 31, working: 23, weekend: 8, holidays: 0 });
    // Christmas Day is a Friday; Boxing Day is a Saturday, so it is not taken off twice.
    expect(countWorkingDays(d('2026-12-01'), d('2027-01-01'), SAT_SUN, [d('2026-12-25'), d('2026-12-26'), d('2026-12-25')])).toEqual({ total: 31, working: 22, weekend: 8, holidays: 1 });
    // 2026 starts on a Thursday: 52 weeks and one Thursday.
    expect(countWorkingDays(d('2026-01-01'), d('2027-01-01'), SAT_SUN).working).toBe(261);
    expect(countWorkingDays(d('2026-12-09'), d('2026-12-09'), SAT_SUN).total).toBe(0);
    // A Friday and Saturday weekend.
    expect(countWorkingDays(d('2026-12-01'), d('2027-01-01'), weekendMask([4, 5])).working).toBe(23);
  });

  it('adds working days the same as stepping one day at a time', () => {
    expect(ymd(addWorkingDays(d('2026-12-12'), 1, SAT_SUN)!)).toBe('2026-12-14'); // Saturday + 1 = Monday
    expect(ymd(addWorkingDays(d('2026-12-11'), 1, SAT_SUN)!)).toBe('2026-12-14'); // Friday + 1 = Monday
    expect(ymd(addWorkingDays(d('2026-12-13'), -1, SAT_SUN)!)).toBe('2026-12-11'); // Sunday - 1 = Friday
    expect(ymd(addWorkingDays(d('2026-12-09'), 10, SAT_SUN)!)).toBe('2026-12-23');
    expect(addWorkingDays(d('2026-12-12'), 0, SAT_SUN)).toBe(d('2026-12-12'));
    expect(addWorkingDays(0, 5, weekendMask([0, 1, 2, 3, 4, 5, 6]))).toBeNull();
    const step = (start: number, count: number, mask: boolean[]) => {
      let n = start; const dir = Math.sign(count);
      while (mask[weekday(n)]) n -= dir;
      for (let left = Math.abs(count); left > 0;) { n += dir; if (!mask[weekday(n)]) left--; }
      return n;
    };
    for (const mask of [SAT_SUN, weekendMask([4, 5]), weekendMask([6]), weekendMask([])]) {
      for (let start = d('2026-12-01'); start < d('2026-12-15'); start++) {
        for (let count = -40; count <= 40; count++) if (count) expect(addWorkingDays(start, count, mask)).toBe(step(start, count, mask));
      }
    }
  });

  it('finds ISO 8601 weeks', () => {
    expect(isoWeek(d('2026-12-09'))).toEqual({ year: 2026, week: 50, day: 3 });
    expect(isoWeek(d('2027-01-01'))).toEqual({ year: 2026, week: 53, day: 5 });
    expect(isoWeek(d('2021-01-03'))).toEqual({ year: 2020, week: 53, day: 7 });
    expect(isoWeek(d('2024-12-30'))).toEqual({ year: 2025, week: 1, day: 1 });
    expect([isoWeeksInYear(2025), isoWeeksInYear(2026), isoWeeksInYear(2020)]).toEqual([52, 53, 53]);
    expect(ymd(isoWeekMonday(2026, 1))).toBe('2025-12-29');
    expect(ymd(isoWeekMonday(2025, 1))).toBe('2024-12-30');
    expect(ymd(isoWeekMonday(2026, 50))).toBe('2026-12-07');
    expect(dayOfYear(d('2026-12-09'))).toBe(343);
    expect(dayOfYear(d('2024-12-31'))).toBe(366);
  });

  it('reads a holiday list and reports lines it cannot read', () => {
    expect(parseHolidays('2026-12-25 Christmas\nfoo\n\n2026-12-26, 2027-01-01\n2026-02-30\n2026-12-251')).toEqual({
      days: [d('2026-12-25'), d('2026-12-26'), d('2027-01-01')], bad: ['foo', '2026-02-30', '2026-12-251'],
    });
  });
});

describe('durations and clock times', () => {
  it('reads durations written in many ways', () => {
    const cases: [string, number | null][] = [
      ['1h 30m', 5400], ['1h30m', 5400], ['1 hour and 30 minutes', 5400], ['1h, 30m', 5400], ['1.5h', 5400], ['1,5h', 5400],
      ['2:20:00', 8400], ['2:20', 8400], ['0:00:01.5', 1.5], ['PT1H30M', 5400], ['P1DT2H', 93_600], ['pt45s', 45], ['45m', 2700],
      ['90', 5400], ['1d 2h', 93_600], ['2w', 1_209_600], ['500ms', 0.5],
      ['abc', null], ['1:75', null], ['', null], ['PT', null], ['1h 30', null], ['1 fortnight', null], ['meeting 1h', null],
    ];
    for (const [text, seconds] of cases) expect(parseDuration(text), text).toBe(seconds);
    // A number with hundreds of digits is not a length of time (it would be Infinity).
    expect(parseDuration(`${'9'.repeat(400)}h`)).toBeNull();
    expect(parseDuration('90', 's')).toBe(90);
    expect(parseDuration('2', 'h')).toBe(7200);
  });

  it('adds and takes away a list, keeps labels and reports lines it cannot read', () => {
    const r = parseDurationList('Monday: 1h 30m\n2:20:00 # a note\n45m\n- 15m\nnot a time\nThursday: 3h 5m - 30m\n\n+10m');
    expect(r.items.map((i) => [i.label, i.seconds])).toEqual([['Monday', 5400], ['', 8400], ['', 2700], ['', -900], ['Thursday', 9300], ['', 600]]);
    expect(r.bad).toEqual([{ line: 5, text: 'not a time' }]);
  });

  it('writes durations as h:mm:ss, words and ISO 8601', () => {
    expect(hms(15_600)).toBe('4:20:00');
    expect(hms(-2700)).toBe('-0:45:00');
    expect(hms(93_784.5)).toBe('26:03:04.5');
    expect(hms(0)).toBe('0:00:00');
    expect(isoDuration(15_600)).toBe('PT4H20M');
    expect(isoDuration(0)).toBe('PT0S');
    expect(isoDuration(-2700)).toBe('-PT45M');
    expect(isoDuration(3661)).toBe('PT1H1M1S');
    expect(isoDuration(0.5)).toBe('PT0.5S');
    expect(durationWords(3900)).toBe('1 hour 5 minutes');
    expect(durationWords(0)).toBe('0 seconds');
    expect(durationWords(90_061, true)).toBe('1 day 1 hour 1 minute 1 second');
    expect(durationWords(-60)).toBe('minus 1 minute');
    // Less than half a millisecond below zero is still zero, never "-0:00:00".
    expect(hms(-0.0001)).toBe('0:00:00');
    expect(isoDuration(-0.0001)).toBe('PT0S');
    expect(durationWords(-0.0001)).toBe('0 seconds');
  });

  it('reads and writes clock times', () => {
    expect(parseClock('09:30')).toBe(34_200);
    expect(parseClock('23:59:59')).toBe(86_399);
    expect(parseClock('24:00')).toBeNull();
    expect(clock24(37_800)).toBe('10:30');
    expect(clock24(-60)).toBe('23:59');
    expect(clock24(5, true)).toBe('00:00:05');
    expect(clock12(0)).toBe('12:00 AM');
    expect(clock12(43_200)).toBe('12:00 PM');
    expect(clock12(13 * 3600 + 5 * 60)).toBe('1:05 PM');
  });

  it('shows timer digits', () => {
    expect(timerText(300_000)).toBe('05:00');
    expect(timerText(299_001)).toBe('05:00'); // a countdown shows a second until it is fully gone
    expect(timerText(299_001, { round: 'down' })).toBe('04:59');
    expect(timerText(3_723_000)).toBe('1:02:03');
    expect(timerText(-5)).toBe('00:00');
    expect(timerText(12_345, { hundredths: true })).toBe('00:12.34');
    expect(timerText(3_612_340, { hundredths: true })).toBe('1:00:12.34');
    expect(dhms(90_061_000)).toEqual({ d: 1, h: 1, m: 1, s: 1 });
    expect(dhms(-90_061_999)).toEqual({ d: 1, h: 1, m: 1, s: 1 });
  });

  it('moves through Pomodoro phases with a long break every few rounds', () => {
    expect(nextPhase('focus', 0, 4)).toEqual({ phase: 'short', focusDone: 1 });
    expect(nextPhase('focus', 3, 4)).toEqual({ phase: 'long', focusDone: 4 });
    expect(nextPhase('short', 1, 4)).toEqual({ phase: 'focus', focusDone: 1 });
    expect(nextPhase('long', 4, 4)).toEqual({ phase: 'focus', focusDone: 4 });
    expect(nextPhase('focus', 0, 1)).toEqual({ phase: 'long', focusDone: 1 });
  });

  it('keeps a countdown in the address after the # and nowhere else', () => {
    const v = { date: '2027-01-01', time: '00:00', zone: 'Europe/Paris', label: 'New Year & more' };
    const hash = makeCountdownHash(v);
    expect(hash.startsWith('#date=2027-01-01T00%3A00')).toBe(true);
    expect(readCountdownHash(hash)).toEqual(v);
    expect(readCountdownHash('#date=2027-01-01&label=Launch')).toEqual({ date: '2027-01-01', time: '00:00', zone: '', label: 'Launch' });
    expect(readCountdownHash('#date=2027-02-30')).toBeNull();
    expect(readCountdownHash('#date=2027-01-01T09:30&tz=Not/AZone')!.zone).toBe('');
    expect(readCountdownHash('#date=2027-01-01T09:30&tz=Asia/Calcutta')!.zone).toBe('Asia/Kolkata');
    expect(readCountdownHash('')).toBeNull();
  });
});

describe('time zones', () => {
  it('works out offsets, daylight saving included', () => {
    expect(offsetMinutes('Asia/Kolkata', Date.UTC(2026, 0, 15))).toBe(330);
    expect(offsetMinutes('America/New_York', Date.UTC(2026, 0, 15))).toBe(-300);
    expect(offsetMinutes('America/New_York', Date.UTC(2026, 6, 15))).toBe(-240);
    expect(offsetMinutes('Australia/Sydney', Date.UTC(2026, 0, 15))).toBe(660);
    expect(offsetMinutes('Australia/Sydney', Date.UTC(2026, 6, 15))).toBe(600);
    expect(offsetMinutes('UTC', Date.UTC(2026, 6, 15))).toBe(0);
    expect(zonedParts('Asia/Tokyo', Date.UTC(2026, 11, 31, 15, 0, 5))).toEqual({ y: 2027, m: 1, d: 1, hh: 0, mm: 0, ss: 5 });
  });

  it('keeps early dates in the same calendar (browsers switch to the Julian calendar before 1582)', () => {
    // 1 January of year 1 is 1 January of year 1, not a day or a year out.
    expect(zonedParts('UTC', utcMs(1, 1, 1, 12))).toEqual({ y: 1, m: 1, d: 1, hh: 12, mm: 0, ss: 0 });
    expect(zonedParts('UTC', utcMs(1000, 3, 1))).toEqual({ y: 1000, m: 3, d: 1, hh: 0, mm: 0, ss: 0 });
    // London kept local mean time, 1 minute 15 seconds behind Greenwich, until 1847.
    const old = zonedToUtc('Europe/London', parseYmd('1000-01-01')!, 0);
    expect(old).toEqual({ ms: utcMs(1000, 1, 1, 0, 1, 15), gap: false, twice: false });
    expect(zonedToUtc('UTC', parseYmd('0001-01-01')!, 0)).toEqual({ ms: utcMs(1, 1, 1), gap: false, twice: false });
    // Monrovia was 44 minutes 30 seconds behind UTC until 1972: 12:00 there was 12:44:30 UTC, to the second.
    expect(zonedToUtc('Africa/Monrovia', parseYmd('1960-06-01')!, 12 * 3600).ms).toBe(utcMs(1960, 6, 1, 12, 44, 30));
    // The change-over at 1800 itself is seamless.
    expect(offsetMinutes('Asia/Kolkata', utcMs(1799, 12, 31, 23, 59, 59))).toBe(offsetMinutes('Asia/Kolkata', utcMs(1800, 1, 1)));
  });

  it('finds the moment a wall-clock time happens, across clock changes', () => {
    const at = (zone: string, date: string, time: string) => zonedToUtc(zone, parseYmd(date)!, parseClock(time)!);
    expect(at('Europe/London', '2026-03-20', '12:00')).toEqual({ ms: Date.UTC(2026, 2, 20, 12), gap: false, twice: false });
    expect(at('Europe/London', '2026-07-20', '12:00')).toEqual({ ms: Date.UTC(2026, 6, 20, 11), gap: false, twice: false });
    // New York skips 02:00 to 03:00 on 8 March 2026: 02:30 does not exist and becomes 03:30.
    expect(at('America/New_York', '2026-03-08', '02:30')).toEqual({ ms: Date.UTC(2026, 2, 8, 7, 30), gap: true, twice: false });
    // On 1 November 2026, 01:30 happens twice: the first one (still on daylight time) is used.
    expect(at('America/New_York', '2026-11-01', '01:30')).toEqual({ ms: Date.UTC(2026, 10, 1, 5, 30), gap: false, twice: true });
    // Sydney moves its clocks forward on 4 October 2026.
    expect(at('Australia/Sydney', '2026-10-04', '02:30').gap).toBe(true);
    expect(at('Asia/Kolkata', '2026-12-09', '00:00').ms).toBe(Date.UTC(2026, 11, 8, 18, 30));
  });

  it('writes offsets and differences in plain words', () => {
    expect(offsetLabel(330)).toBe('UTC+5:30');
    expect(offsetLabel(-240)).toBe('UTC-4');
    expect(offsetLabel(765)).toBe('UTC+12:45');
    expect(offsetLabel(0)).toBe('UTC+0');
    expect(offsetDiff(330)).toBe('5 hours 30 minutes ahead');
    expect(offsetDiff(-300)).toBe('5 hours behind');
    expect(offsetDiff(-60)).toBe('1 hour behind');
    expect(offsetDiff(0)).toBe('same time');
  });

  it('lists zones by their modern names, with no repeats', () => {
    const zones = allZones();
    expect(zones[0]).toBe('UTC');
    expect(zones).toContain('Asia/Kolkata');
    expect(zones).not.toContain('Asia/Calcutta');
    expect(new Set(zones).size).toBe(zones.length);
    const options = zoneOptions();
    expect(new Set(options.map(([v]) => v)).size).toBe(options.length);
    expect(options[0]).toEqual(['UTC', 'UTC (Coordinated Universal Time)']);
    expect(options.find(([v]) => v === 'Asia/Kolkata')?.[1]).toBe('Kolkata (Asia/Kolkata)');
    expect(zoneCity('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
    expect(zoneCity('America/Indiana/Knox')).toBe('Knox, Indiana');
  });

  it('finds places by city, other names and zone', () => {
    const zones = allZones();
    expect(searchPlaces('tok', zones)[0]).toEqual({ name: 'Tokyo', zone: 'Asia/Tokyo' });
    expect(searchPlaces('mumbai', zones)[0]).toEqual({ name: 'Mumbai', zone: 'Asia/Kolkata' });
    expect(searchPlaces('Sao Paulo', zones)[0]).toEqual({ name: 'São Paulo', zone: 'America/Sao_Paulo' });
    expect(searchPlaces('europe/par', zones)[0].zone).toBe('Europe/Paris');
    expect(searchPlaces('', zones)).toEqual([]);
    expect(searchPlaces('zzzz', zones)).toEqual([]);
    expect(searchPlaces('a', zones).length).toBe(8);
  });
});

describe('everyday-time calculators', () => {
  it('Date Difference Calculator', async () => {
    const r = await run('date-difference-calculator', { from: '2026-01-01', to: '2027-01-01', end: false });
    expect(r.stats).toEqual([['Days', '365'], ['Working days', '261'], ['Whole weeks', '52'], ['Whole months', '12']]);
    expect(row(r, 'Weeks and days')).toBe('52 weeks and 1 day');
    expect(row(r, 'Years, months and days')).toBe('1 year, 0 months and 0 days');
    expect(row(r, 'Months and days')).toBe('12 months and 0 days');
    expect(row(r, 'Weekend days')).toBe('104');
    const counted = await run('date-difference-calculator', { from: '2026-12-09', to: '2026-12-09', end: true });
    expect(stat(counted, 'Days')).toBe('1');
    expect(row(counted, 'Days')).toBe('1 day');
    expect(row(counted, 'Years, months and days')).toBe('0 years, 0 months and 1 day');
    const zero = await run('date-difference-calculator', { from: '2026-12-09', to: '2026-12-09', end: false });
    expect(stat(zero, 'Days')).toBe('0');
    expect(row(zero, 'Days')).toBe('0 days');
    expect(row(zero, 'Weeks and days')).toBe('0 weeks and 0 days');
    const back = await run('date-difference-calculator', { from: '2026-03-01', to: '2026-01-31' });
    expect(row(back, 'Months and days')).toBe('1 month and 1 day');
    expect(row(back, 'Weeks and days')).toBe('4 weeks and 1 day');
    expect(back.message?.tone).toBe('info');
    expect((await run('date-difference-calculator', { from: '', to: '2026-01-01' })).message?.tone).toBe('danger');
  });

  it('Add or Subtract Days', async () => {
    const r = await run('add-or-subtract-days', { start: '2026-01-31', op: 'add', amount: 1, unit: 'months' });
    expect(r.stats).toEqual([['New date', '28 Feb 2026'], ['Day of the week', 'Saturday'], ['Days from start', '+28']]);
    expect(r.message?.title).toBe('Moved to the last day of the month');
    const leap = await run('add-or-subtract-days', { start: '2024-01-31', op: 'add', amount: 1, unit: 'months' });
    expect(stat(leap, 'New date')).toBe('29 Feb 2024');
    const back = await run('add-or-subtract-days', { start: '2026-12-09', op: 'sub', amount: 100, unit: 'days' });
    expect([stat(back, 'New date'), stat(back, 'Days from start')]).toEqual(['31 Aug 2026', '-100']);
    const work = await run('add-or-subtract-days', { start: '2026-12-11', op: 'add', amount: 1, unit: 'days', work: true });
    expect(row(work, 'New date')).toBe('Monday 14 December 2026');
    const weeks = await run('add-or-subtract-days', { start: '2026-12-09', amount: 2, unit: 'weeks' });
    expect(row(weeks, 'ISO date')).toBe('2026-12-23');
    const years = await run('add-or-subtract-days', { start: '2024-02-29', amount: 1, unit: 'years' });
    expect(row(years, 'ISO date')).toBe('2025-02-28');
    const none = await run('add-or-subtract-days', { start: '2026-12-09', amount: 0 });
    expect(stat(none, 'Days from start')).toBe('0');
    const far = await run('add-or-subtract-days', { start: '2026-12-09', amount: 1_000_000, unit: 'days' });
    expect(row(far, 'ISO date')).toBe('4764-11-05');
    expect((await run('add-or-subtract-days', { start: '2026-12-09', amount: 9000, unit: 'years' })).message?.title).toBe('That date is out of range');
    expect((await run('add-or-subtract-days', { start: '2026-12-09', amount: 1.5 })).message?.tone).toBe('danger');
  });

  it('Working Days Calculator', async () => {
    const r = await run('working-days-calculator', { from: '2026-12-01', to: '2026-12-31', end: true, weekend: 'sat-sun', holidays: '2026-12-25\n2026-12-26' });
    expect(r.stats).toEqual([['Working days', '22'], ['Weekend days', '8'], ['Holidays skipped', '1'], ['Calendar days', '31']]);
    expect(row(r, 'Holidays on a day off (not counted twice)')).toBe('1');
    expect(row(r, 'Working hours at 8 a day')).toBe('176');
    const excl = await run('working-days-calculator', { from: '2026-12-01', to: '2026-12-31', end: false, holidays: '' });
    expect(stat(excl, 'Working days')).toBe('22'); // 31 December, a Thursday, is left out
    const custom = await run('working-days-calculator', { from: '2026-12-07', to: '2026-12-13', weekend: 'custom', off0: false, off1: false, off2: false, off3: false, off4: false, off5: false, off6: true });
    expect(stat(custom, 'Working days')).toBe('6');
    const allOff = await run('working-days-calculator', { weekend: 'custom', off0: true, off1: true, off2: true, off3: true, off4: true, off5: true, off6: true });
    expect(allOff.message?.tone).toBe('danger');
    const unread = await run('working-days-calculator', { from: '2026-12-01', to: '2026-12-31', holidays: '25/12/2026' });
    expect(unread.message?.tone).toBe('warning');
    expect(stat(unread, 'Working days')).toBe('23');
  });

  it('Week Number Calculator', async () => {
    const r = await run('week-number-calculator', { mode: 'week', date: '2027-01-01' });
    expect(r.stats).toEqual([['Week', '53'], ['Week-year', '2026'], ['Day of the year', '1']]);
    expect(row(r, 'ISO week date')).toBe('2026-W53-5');
    expect(row(r, 'Week starts')).toBe('Monday 28 December 2026');
    expect(r.message?.tone).toBe('info');
    const dates = await run('week-number-calculator', { mode: 'dates', year: 2026, week: 1 });
    expect(dates.stats).toEqual([['Starts', '29 Dec 2025'], ['Ends', '4 Jan 2026']]);
    expect(row(dates, 'Thursday')).toBe('Thursday 1 January 2026');
    expect((await run('week-number-calculator', { mode: 'dates', year: 2025, week: 53 })).message?.title).toBe('2025 has 52 weeks');
    // ISO week codes always have a four-digit year.
    expect(row(await run('week-number-calculator', { mode: 'dates', year: 1, week: 1 }), 'ISO week')).toBe('0001-W01');
    expect(row(await run('week-number-calculator', { mode: 'week', date: '0099-06-15' }), 'ISO week date')).toBe('0099-W25-1'); // checked with Python's date(99, 6, 15).isocalendar()
  });

  it('Duration Calculator', async () => {
    const r = await run('duration-calculator', { bare: 'm' }, '1h 30m\n2:20:00\n45m\n- 15m');
    expect(r.stats).toEqual([['Total', '4:20:00'], ['Hours', '4.3333'], ['Minutes', '260']]);
    expect(row(r, 'Seconds')).toBe('15,600');
    expect(row(r, 'Days, hours and minutes')).toBeUndefined();
    expect(row(r, 'ISO 8601')).toBe('PT4H20M');
    expect(row(r, 'Lines added up')).toBe('4 (1 taken away)');
    expect(r.output?.split('\n')).toEqual(['Item\tDuration\tRunning total', 'Line 1\t1:30:00\t1:30:00', 'Line 2\t2:20:00\t3:50:00', 'Line 3\t0:45:00\t4:35:00', 'Line 4\t-0:15:00\t4:20:00']);
    const minus = await run('duration-calculator', {}, '30m\n-1h');
    expect(stat(minus, 'Total')).toBe('-0:30:00');
    expect(row(minus, 'ISO 8601')).toBe('-PT30M');
    const big = await run('duration-calculator', {}, '1000000h');
    expect(stat(big, 'Total')).toBe('1000000:00:00');
    expect(row(big, 'Days, hours and minutes')).toBe('41,666 days 16 hours');
    const partly = await run('duration-calculator', {}, '1h\nlunch');
    expect(partly.message?.tone).toBe('warning');
    expect(stat(partly, 'Total')).toBe('1:00:00');
    expect((await run('duration-calculator', {}, 'lunch')).message?.tone).toBe('danger');
    // Lengths beyond 100 million hours are refused with a clear message instead of Infinity or rounding noise.
    const tooLong = await run('duration-calculator', {}, '1h\n99999999999999999999h');
    expect(tooLong.message).toEqual({ tone: 'danger', title: 'That is too long to add up', text: 'Each line and the total must be under 100,000,000 hours. Line 2 is longer.' });
    expect(tooLong.stats).toBeUndefined();
    expect(stat(await run('duration-calculator', {}, '60000000h\n-30000000h'), 'Total')).toBe('30000000:00:00');
    expect(await run('duration-calculator', {}, '  ')).toEqual({});
  });

  it('Time Calculator', async () => {
    const late = await run('time-calculator', { mode: 'add', start: '22:30', op: 'add', h: 3, m: 45, s: 0 });
    expect(late.stats).toEqual([['End time', '02:15'], ['Day', 'Next day']]);
    expect(row(late, 'End time (12-hour)')).toBe('2:15 AM');
    const early = await run('time-calculator', { mode: 'add', start: '01:00', op: 'sub', h: 2, m: 0, s: 0 });
    expect(early.stats).toEqual([['End time', '23:00'], ['Day', 'Day before']]);
    const days = await run('time-calculator', { mode: 'add', start: '09:00', op: 'add', h: 48, m: 0, s: 30 });
    expect(days.stats).toEqual([['End time', '09:00:30'], ['Day', '2 days later']]);
    const between = await run('time-calculator', { mode: 'between', from: '22:30', to: '06:15' });
    expect(between.stats).toEqual([['Time between', '7:45'], ['Hours', '7.75'], ['Minutes', '465']]);
    expect(between.message?.title).toBe('Counted overnight');
    const same = await run('time-calculator', { mode: 'between', from: '09:00', to: '09:00' });
    expect(stat(same, 'Time between')).toBe('0:00');
    expect((await run('time-calculator', { mode: 'add', start: '', h: 1 })).message?.tone).toBe('danger');
  });

  it('Time Zone Converter, daylight saving included', async () => {
    // 20 March 2026: London is still on GMT, New York already on daylight time, Sydney still on summer time.
    const r = await run('time-zone-converter', { date: '2026-03-20', time: '12:00', from: 'Europe/London', z1: 'America/New_York', z2: 'Asia/Kolkata', z3: 'Asia/Tokyo', z4: 'Australia/Sydney', z5: '', z6: 'Asia/Kolkata' });
    expect(r.stats).toEqual([['New York, Fri 20 Mar', '08:00'], ['Kolkata, Fri 20 Mar', '17:30'], ['Tokyo, Fri 20 Mar', '21:00'], ['Sydney, Fri 20 Mar', '23:00']]);
    expect(row(r, 'New York')).toBe('08:00, Friday 20 March 2026 (UTC-4, 4 hours behind)');
    expect(row(r, 'London (from)')).toBe('12:00, Friday 20 March 2026 (UTC+0)');
    expect(r.rows?.length).toBe(5); // the repeated Kolkata is shown once
    expect(r.output?.split('\n')[2]).toBe('New York\tAmerica/New_York\t2026-03-20\t08:00\tUTC-4\t4 hours behind');
    const july = await run('time-zone-converter', { date: '2026-07-20', time: '23:30', from: 'Europe/London', z1: 'Asia/Tokyo', z2: '', z3: '', z4: '', z5: '', z6: '' });
    expect(july.stats).toEqual([['Tokyo, Tue 21 Jul', '07:30']]);
    const gap = await run('time-zone-converter', { date: '2026-03-08', time: '02:30', from: 'America/New_York', z1: 'UTC' });
    expect(gap.message?.tone).toBe('warning');
    expect(stat(gap, 'UTC, Sun 8 Mar')).toBe('07:30');
    const none = await run('time-zone-converter', { date: '2026-03-08', time: '09:00', from: 'UTC', z1: '', z2: '', z3: '', z4: '', z5: '', z6: '' });
    expect(none.stats).toBeUndefined();
    expect(none.message?.title).toBe('Choose a time zone to convert to');
    // The zone converted from is the first row, so picking it as a target does not list it twice.
    const same = await run('time-zone-converter', { date: '2026-12-09', time: '10:00', from: 'America/New_York', z1: 'America/New_York', z2: 'Europe/London', z3: '', z4: '', z5: '', z6: '' });
    expect(same.rows?.map(([k]) => k)).toEqual(['New York (from)', 'London']);
    expect(same.stats).toEqual([['London, Wed 9 Dec', '15:00']]);
    expect((await run('time-zone-converter', { date: '2026-12-09', time: '10:00', from: 'UTC', z1: 'UTC', z2: '', z3: '', z4: '', z5: '', z6: '' })).message?.title).toBe('Choose a time zone to convert to');
    // Before 1900 places kept local mean time: London was 1 minute 15 seconds behind Greenwich until 1847.
    const early = await run('time-zone-converter', { date: '1840-06-01', time: '12:00', from: 'UTC', z1: 'Europe/London', z2: '', z3: '', z4: '', z5: '', z6: '' });
    expect(early.message?.title).toBe('Times before 1900 are rough');
    expect(early.stats).toEqual([['London, Mon 1 Jun', '11:58']]);
  });

  it('gives every engine options with ids and choices that are unique', () => {
    for (const [slug, make] of Object.entries(TEXT_ENGINES)) {
      for (const spec of make().options) {
        if (spec.kind === 'select' || spec.kind === 'segmented') {
          const values = spec.choices.map((c) => c.value);
          expect(new Set(values).size, `${slug}/${spec.id}`).toBe(values.length);
          expect(values, `${slug}/${spec.id} default`).toContain(spec.default);
        }
      }
    }
  });
});
