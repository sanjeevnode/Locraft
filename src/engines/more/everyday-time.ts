// Engines for src/tools/more/everyday-time.ts: date and time calculators (live, input 'none') and a duration adder.
// The timers in the same batch are hands-on tools in src/components/custom/more/. The maths is in ./lib/everyday-time.ts.
import { area, clock, day, num, seg, sel, tog, today, type Options, type OptionSpec } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { fmt } from '../calc';
import {
  MAX_DURATION_SECONDS, WEEKDAYS, WEEKEND_PRESETS, addMonths, addWorkingDays, clock12, clock24, countWorkingDays, dayLong, dayNumber, dayOfYear, dayShort, dayTiny,
  diffYmd, durationWords, fromDayNumber, hms, inRange, isZone, isoDuration, isoWeek, isoWeekMonday, isoWeeksInYear, localZone, offsetDiff,
  offsetLabel, offsetMinutes, parseClock, parseDurationList, parseHolidays, parseYmd, placeName, unit, weekday, weekendMask, ymdString,
  zoneOptions, zonedParts, zonedToUtc,
} from './lib/everyday-time';

const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "52 weeks and 1 day", "1 year, 0 months and 3 days": every part is shown, so the rows keep their shape. */
const joinUnits = (parts: [number, string][]) => {
  const words = parts.map(([n, w]) => unit(n, w));
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
};

/** The last day of this month, as YYYY-MM-DD. */
function endOfMonth(): string {
  const t = parseYmd(today())!;
  return ymdString({ ...t, d: new Date(Date.UTC(t.y, t.m, 0)).getUTCDate() });
}
const nowClock = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** An ISO 8601 week as written in dates: 2026-W05, 0001-W01. */
const weekCode = (year: number, week: number) => `${String(year).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;

/** "Same day", "Next day", "3 days later", "Day before" */
function dayShift(n: number): string {
  if (n === 0) return 'Same day';
  if (n === 1) return 'Next day';
  if (n === -1) return 'Day before';
  return n > 1 ? `${fmt(n, 0)} days later` : `${fmt(-n, 0)} days earlier`;
}

function weekendFrom(o: Options): { mask: boolean[]; name: string } {
  if (o.weekend === 'custom') {
    const mask = WEEKDAYS.map((_, i) => Boolean(o[`off${i}`]));
    const names = WEEKDAYS.filter((_, i) => mask[i]);
    return { mask, name: names.length ? names.join(', ') : 'No days off' };
  }
  const days = WEEKEND_PRESETS[String(o.weekend)] ?? WEEKEND_PRESETS['sat-sun'];
  return { mask: weekendMask(days), name: days.length ? days.map((i) => WEEKDAYS[i]).join(' and ') : 'No days off' };
}

// ---------- time zones ----------

const TARGETS = 6;

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'date-difference-calculator': () => ({
    input: 'none', live: true,
    options: [day('from', 'Start date', today()), day('to', 'End date', `${today().slice(0, 4)}-12-31`), tog('end', 'Count the end date', false)],
    run: (_s, o) => {
      const a = parseYmd(o.from), b = parseYmd(o.to);
      if (!a || !b) return bad('Choose two dates', 'Both dates need a day, a month and a year.');
      let start = dayNumber(a), end = dayNumber(b);
      const swapped = start > end;
      if (swapped) [start, end] = [end, start];
      // With the end date counted, the range runs to the start of the next day.
      const stop = o.end ? end + 1 : end;
      const total = stop - start;
      const span = diffYmd(fromDayNumber(start), fromDayNumber(stop));
      const work = countWorkingDays(start, stop, weekendMask(WEEKEND_PRESETS['sat-sun']));
      const weeks = Math.floor(total / 7);
      return {
        stats: [['Days', fmt(total, 0)], ['Working days', fmt(work.working, 0)], ['Whole weeks', fmt(weeks, 0)], ['Whole months', fmt(span.totalMonths, 0)]],
        rows: [
          ['From', dayLong(start)],
          ['To', dayLong(end)],
          ['Days', unit(total, 'day')],
          ['Weeks and days', joinUnits([[weeks, 'week'], [total % 7, 'day']])],
          ['Months and days', joinUnits([[span.totalMonths, 'month'], [span.days, 'day']])],
          ['Years, months and days', joinUnits([[span.years, 'year'], [span.months, 'month'], [span.days, 'day']])],
          ['Weekend days', fmt(work.weekend, 0)],
          ['Hours (24 a day)', fmt(total * 24, 0)],
          ['Counted', o.end ? 'The start date and the end date' : 'The start date, not the end date'],
          ['Working days count', 'Monday to Friday, with no holidays taken off'],
        ],
        message: swapped ? { tone: 'info', title: 'The end date is before the start date', text: 'The days are counted from the earlier date to the later one.' } : undefined,
      };
    },
  }),

  'add-or-subtract-days': () => ({
    input: 'none', live: true,
    options: [
      day('start', 'Start date', today()),
      seg('op', 'Add or subtract', 'add', [['add', 'Add'], ['sub', 'Subtract']]),
      num('amount', 'Amount', 0, 1_000_000, 30),
      seg('unit', 'Unit', 'days', [['days', 'Days'], ['weeks', 'Weeks'], ['months', 'Months'], ['years', 'Years']]),
      tog('work', 'Working days only', false, (o) => o.unit === 'days'),
    ],
    run: (_s, o) => {
      const a = parseYmd(o.start);
      if (!a) return bad('Choose a start date');
      const n = Number(o.amount);
      if (!Number.isInteger(n) || n < 0) return bad('Enter a whole number', 'Use 0 or more, with no decimals. Choose Subtract to go back in time.');
      const sign = o.op === 'sub' ? -1 : 1;
      const start = dayNumber(a);
      const work = o.unit === 'days' && Boolean(o.work);
      let result: number | null;
      let clamped = false;
      if (o.unit === 'months' || o.unit === 'years') {
        const r = addMonths(a, sign * n * (o.unit === 'years' ? 12 : 1));
        result = r ? dayNumber(r.date) : null;
        clamped = Boolean(r?.clamped);
      } else if (work) result = addWorkingDays(start, sign * n, weekendMask(WEEKEND_PRESETS['sat-sun']));
      else result = start + sign * n * (o.unit === 'weeks' ? 7 : 1);
      if (result === null || !inRange(result)) return bad('That date is out of range', 'The result must fall between the years 1 and 9999.');
      const diff = result - start;
      const end = fromDayNumber(result);
      const w = isoWeek(result);
      const rows: [string, string][] = [
        ['New date', dayLong(result)],
        ['ISO date', ymdString(end)],
        ['Start date', dayLong(start)],
        ['Calendar days apart', unit(Math.abs(diff), 'day')],
        ['ISO week', `Week ${w.week} of ${w.year}`],
      ];
      if (work) rows.push(['Skipped', 'Saturdays and Sundays. Public holidays are not skipped.']);
      return {
        stats: [['New date', dayShort(result)], ['Day of the week', WEEKDAYS[weekday(result)]], ['Days from start', `${diff > 0 ? '+' : ''}${fmt(diff, 0)}`]],
        rows,
        message: clamped ? { tone: 'info', title: 'Moved to the last day of the month', text: `${MONTHS[end.m - 1]} ${end.y} has no day ${a.d}, so its last day is used.` } : undefined,
      };
    },
  }),

  'working-days-calculator': () => {
    const custom = (o: Options) => o.weekend === 'custom';
    return {
      input: 'none', live: true,
      options: [
        day('from', 'Start date', today()),
        day('to', 'End date', endOfMonth()),
        tog('end', 'Count the end date', true),
        sel('weekend', 'Weekend', 'sat-sun', [
          ['sat-sun', 'Saturday and Sunday'], ['fri-sat', 'Friday and Saturday'], ['thu-fri', 'Thursday and Friday'], ['sun', 'Sunday only'],
          ['fri', 'Friday only'], ['sat', 'Saturday only'], ['none', 'No weekend'], ['custom', 'Choose the days'],
        ]),
        ...WEEKDAYS.map((name, i) => tog(`off${i}`, `${name} off`, i >= 5, custom)),
        area('holidays', 'Holidays (YYYY-MM-DD, one per line)', '', '2026-12-25\n2027-01-01', 4, true),
      ] satisfies OptionSpec[],
      run: (_s, o) => {
        const a = parseYmd(o.from), b = parseYmd(o.to);
        if (!a || !b) return bad('Choose two dates', 'Both dates need a day, a month and a year.');
        const { mask, name } = weekendFrom(o);
        if (mask.every(Boolean)) return bad('Every day is a day off', 'Turn at least one day back on to count working days.');
        let start = dayNumber(a), end = dayNumber(b);
        const swapped = start > end;
        if (swapped) [start, end] = [end, start];
        const stop = o.end ? end + 1 : end;
        const { days: holidays, bad: unread } = parseHolidays(String(o.holidays ?? ''));
        const r = countWorkingDays(start, stop, mask, holidays);
        const onDaysOff = new Set(holidays.filter((h) => h >= start && h < stop && mask[weekday(h)])).size;
        const rows: [string, string][] = [
          ['From', dayLong(start)],
          ['To', dayLong(end)],
          ['Working days', fmt(r.working, 0)],
          ['Days off', name],
          ['Working hours at 8 a day', fmt(r.working * 8, 0)],
          ['Counted', o.end ? 'The start date and the end date' : 'The start date, not the end date'],
        ];
        if (onDaysOff) rows.push(['Holidays on a day off (not counted twice)', fmt(onDaysOff, 0)]);
        let message: TextResult['message'];
        if (unread.length) message = { tone: 'warning', title: `${unit(unread.length, 'holiday line')} could not be read`, text: `Use YYYY-MM-DD, one date per line. Not read: ${unread.slice(0, 3).join(', ')}${unread.length > 3 ? ' and more' : ''}.` };
        else if (swapped) message = { tone: 'info', title: 'The end date is before the start date', text: 'The days are counted from the earlier date to the later one.' };
        return {
          stats: [['Working days', fmt(r.working, 0)], ['Weekend days', fmt(r.weekend, 0)], ['Holidays skipped', fmt(r.holidays, 0)], ['Calendar days', fmt(r.total, 0)]],
          rows,
          message,
        };
      },
    };
  },

  'week-number-calculator': () => {
    const now = isoWeek(dayNumber(parseYmd(today())!));
    const byDate = (o: Options) => o.mode !== 'dates';
    return {
      input: 'none', live: true,
      options: [
        seg('mode', 'Find', 'week', [['week', 'The week of a date'], ['dates', 'The dates of a week']]),
        day('date', 'Date', today(), byDate),
        num('year', 'Year', 1, 9999, now.year, '', (o) => !byDate(o)),
        num('week', 'Week', 1, 53, now.week, '', (o) => !byDate(o)),
      ],
      run: (_s, o) => {
        if (o.mode === 'dates') {
          const y = Number(o.year), w = Number(o.week);
          if (!Number.isInteger(y) || !Number.isInteger(w)) return bad('Enter a whole year and week number');
          const weeks = isoWeeksInYear(y);
          if (w < 1 || w > weeks) return bad(`${y} has ${weeks} weeks`, `Choose a week from 1 to ${weeks}.`);
          const mon = isoWeekMonday(y, w);
          if (!inRange(mon) || !inRange(mon + 6)) return bad('That week is out of range', 'Choose a year from 1 to 9999.');
          return {
            stats: [['Starts', dayShort(mon)], ['Ends', dayShort(mon + 6)]],
            rows: [['ISO week', weekCode(y, w)], ...WEEKDAYS.map((d, i) => [d, dayLong(mon + i)] as [string, string]), ['Weeks in this week-year', String(weeks)]],
          };
        }
        const date = parseYmd(o.date);
        if (!date) return bad('Choose a date');
        const n = dayNumber(date);
        const w = isoWeek(n);
        const mon = n - (w.day - 1);
        const doy = dayOfYear(n);
        const yearDays = dayNumber({ y: date.y + 1, m: 1, d: 1 }) - dayNumber({ y: date.y, m: 1, d: 1 });
        const code = weekCode(w.year, w.week);
        return {
          stats: [['Week', String(w.week)], ['Week-year', String(w.year)], ['Day of the year', String(doy)]],
          rows: [
            ['ISO week', code],
            ['ISO week date', `${code}-${w.day}`],
            ['Week starts', dayLong(mon)],
            ['Week ends', dayLong(mon + 6)],
            [`Weeks in ${w.year}`, String(isoWeeksInYear(w.year))],
            ['Day of the year', `${doy} of ${yearDays}`],
            ['Days left in the year', fmt(yearDays - doy, 0)],
            ['Week system', 'ISO 8601: weeks start on Monday'],
          ],
          message: w.year !== date.y
            ? { tone: 'info', title: `This date is in week ${w.week} of ${w.year}`, text: 'ISO week 1 is the week with the year\'s first Thursday, so a few days around New Year belong to the next or previous week-year.' }
            : undefined,
        };
      },
    };
  },

  'duration-calculator': () => ({
    input: 'text',
    placeholder: 'One duration per line, for example:\n1h 30m\n2:20:00\n45m\n- 15m\nMonday: 2 hours 10 minutes',
    sample: 'Monday: 1h 30m\nTuesday: 2:20:00\nWednesday: 45m\nThursday: 3h 5m - 30m\nFriday: 1.5h',
    options: [seg('bare', 'Plain numbers are', 'm', [['h', 'Hours'], ['m', 'Minutes'], ['s', 'Seconds']])],
    run: (s, o) => {
      if (!s.trim()) return {};
      const { items, bad: unread } = parseDurationList(s, o.bare === 'h' || o.bare === 's' ? o.bare : 'm');
      if (!items.length) return bad('Could not read any durations', 'Write one per line, such as 1h 30m, 2:20:00 (hours, minutes, seconds), 45m or PT1H30M.');
      const total = Math.round(items.reduce((a, i) => a + i.seconds, 0) * 1000) / 1000;
      const huge = items.find((i) => Math.abs(i.seconds) > MAX_DURATION_SECONDS);
      if (huge || Math.abs(total) > MAX_DURATION_SECONDS) {
        return bad('That is too long to add up', `Each line and the total must be under ${fmt(MAX_DURATION_SECONDS / 3600, 0)} hours.${huge ? ` Line ${huge.line} is longer.` : ''}`);
      }
      let running = 0;
      const table = items.map((i) => {
        running += i.seconds;
        return [i.label || `Line ${i.line}`, hms(i.seconds), hms(Math.round(running * 1000) / 1000)].join('\t');
      });
      const minus = items.filter((i) => i.seconds < 0).length;
      return {
        stats: [['Total', hms(total)], ['Hours', fmt(total / 3600, 4)], ['Minutes', fmt(total / 60, 2)]],
        rows: [
          ['h:mm:ss', hms(total)],
          ['In words', durationWords(total)],
          ...(Math.abs(total) >= 86_400 ? [['Days, hours and minutes', durationWords(total, true)] as [string, string]] : []),
          ['Decimal hours', fmt(total / 3600, 4)],
          ['Minutes', fmt(total / 60, 2)],
          ['Seconds', fmt(total, 3)],
          ['ISO 8601', isoDuration(total)],
          ['Lines added up', minus ? `${items.length} (${minus} taken away)` : String(items.length)],
        ],
        output: ['Item\tDuration\tRunning total', ...table].join('\n'),
        outputName: 'durations.tsv',
        message: unread.length
          ? { tone: 'warning', title: `${unit(unread.length, 'line')} could not be read and ${unread.length === 1 ? 'was' : 'were'} left out`, text: unread.slice(0, 3).map((b) => `Line ${b.line}: ${b.text}`).join('. ') + (unread.length > 3 ? '. And more.' : '.') }
          : undefined,
      };
    },
  }),

  'time-calculator': () => {
    const add = (o: Options) => o.mode !== 'between';
    const between = (o: Options) => o.mode === 'between';
    return {
      input: 'none', live: true,
      options: [
        seg('mode', 'Work out', 'add', [['add', 'Change a time'], ['between', 'Time between two times']]),
        clock('start', 'Start time', '09:00', add),
        seg('op', 'Add or subtract', 'add', [['add', 'Add'], ['sub', 'Subtract']], add),
        num('h', 'Hours', 0, 100_000, 1, '', add),
        num('m', 'Minutes', 0, 1_000_000, 30, '', add),
        num('s', 'Seconds', 0, 10_000_000, 0, '', add),
        clock('from', 'From', '22:30', between),
        clock('to', 'To', '06:15', between),
      ],
      run: (_s, o) => {
        if (o.mode === 'between') {
          const a = parseClock(o.from), b = parseClock(o.to);
          if (a === null || b === null) return bad('Choose two times');
          let diff = b - a;
          const overnight = diff < 0;
          if (overnight) diff += 86_400;
          const hm = `${Math.floor(diff / 3600)}:${String(Math.floor((diff % 3600) / 60)).padStart(2, '0')}${diff % 60 ? `:${String(diff % 60).padStart(2, '0')}` : ''}`;
          return {
            stats: [['Time between', hm], ['Hours', fmt(diff / 3600, 2)], ['Minutes', fmt(diff / 60, 0)]],
            rows: [
              ['In words', durationWords(diff)],
              ['h:mm:ss', hms(diff)],
              ['Decimal hours', fmt(diff / 3600, 4)],
              ['From', `${clock24(a)} (${clock12(a)})`],
              ['To', `${clock24(b)} (${clock12(b)})${overnight ? ', the next day' : ''}`],
            ],
            message: overnight
              ? { tone: 'info', title: 'Counted overnight', text: 'The end time is earlier than the start time, so it is taken as the next day. Clock changes for daylight saving are not counted.' }
              : diff === 0 ? { tone: 'info', title: 'The two times are the same', text: 'That is no time at all, or exactly 24 hours if you mean the next day.' } : undefined,
          };
        }
        const start = parseClock(o.start);
        if (start === null) return bad('Choose a start time');
        const [h, m, s] = [o.h, o.m, o.s].map(Number);
        if (![h, m, s].every((x) => Number.isInteger(x) && x >= 0)) return bad('Use whole numbers', 'Hours, minutes and seconds must be 0 or more, with no decimals.');
        const delta = (o.op === 'sub' ? -1 : 1) * (h * 3600 + m * 60 + s);
        const abs = start + delta;
        const shift = Math.floor(abs / 86_400);
        const end = abs - shift * 86_400;
        const withSec = s > 0 || start % 60 > 0;
        return {
          stats: [['End time', clock24(end, withSec)], ['Day', dayShift(shift)]],
          rows: [
            ['End time (24-hour)', clock24(end, withSec)],
            ['End time (12-hour)', clock12(end, withSec)],
            ['Day', dayShift(shift)],
            [o.op === 'sub' ? 'Time taken away' : 'Time added', durationWords(Math.abs(delta), true)],
            ['Start time', `${clock24(start)} (${clock12(start)})`],
          ],
        };
      },
    };
  },

  'time-zone-converter': () => {
    const choices = zoneOptions();
    const local = localZone();
    const picks = ['UTC', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'America/Los_Angeles', 'Europe/Berlin'].filter((z) => z !== local && isZone(z));
    const none: [string, string] = ['', 'None'];
    return {
      input: 'none', live: true,
      options: [
        day('date', 'Date', today()),
        clock('time', 'Time', nowClock()),
        sel('from', 'From time zone', local, choices),
        ...Array.from({ length: TARGETS }, (_, i) => sel(`z${i + 1}`, `Time zone ${i + 1}`, picks[i] ?? '', [none, ...choices])),
      ],
      run: (_s, o) => {
        const date = parseYmd(o.date), time = parseClock(o.time);
        if (!date || time === null) return bad('Choose a date and a time');
        const from = String(o.from);
        if (!isZone(from)) return bad('Choose a time zone to convert from');
        const at = zonedToUtc(from, date, time);
        const fromOffset = offsetMinutes(from, at.ms);
        const srcDay = dayNumber(date);
        // The source is always the first row, so it is not listed again as a target.
        const targets = [...new Set(Array.from({ length: TARGETS }, (_, i) => String(o[`z${i + 1}`] ?? '')).filter((z) => z && z !== from && isZone(z)))];
        const view = (zone: string) => {
          const p = zonedParts(zone, at.ms);
          const off = offsetMinutes(zone, at.ms);
          const n = dayNumber({ y: p.y, m: p.m, d: p.d });
          return { zone, name: placeName(zone), time: clock24(p.hh * 3600 + p.mm * 60), n, off, diff: off - fromOffset, shift: n - srcDay };
        };
        const src = view(from);
        const list = targets.map(view);
        const line = (v: ReturnType<typeof view>, isSource = false) =>
          `${v.time}, ${dayLong(v.n)} (${offsetLabel(v.off)}${isSource ? '' : `, ${offsetDiff(v.diff)}`})`;
        const rows: [string, string][] = [[`${src.name} (from)`, line(src, true)], ...list.map((v) => [v.name, line(v)] as [string, string])];
        const table = ['Place\tTime zone\tDate\tTime\tUTC offset\tDifference', ...[src, ...list].map((v, i) =>
          [v.name, v.zone, ymdString(fromDayNumber(v.n)), v.time, offsetLabel(v.off), i === 0 ? 'from' : offsetDiff(v.diff)].join('\t'))];
        const fromName = `${src.name} (${from})`;
        let message: TextResult['message'];
        if (at.gap) message = { tone: 'warning', title: `${clock24(time)} does not exist in ${src.name} on that day`, text: `The clocks go forward then, so it is shown as ${src.time}, the same moment after the change.` };
        else if (at.twice) message = { tone: 'info', title: `${clock24(time)} happens twice in ${src.name} on that day`, text: 'The clocks go back then. The first time is used, before the change.' };
        else if (date.y < 1900) message = { tone: 'warning', title: 'Times before 1900 are rough', text: 'Most places set their clocks by the sun then. These times use each city\'s local mean time from the time zone data, which may not match the clocks people used.' };
        else if (!list.length) message = { tone: 'info', title: 'Choose a time zone to convert to', text: `Pick up to ${TARGETS} time zones above, other than ${fromName}, to see this time in each of them.` };
        return {
          stats: list.length ? list.slice(0, 4).map((v) => [`${v.name}, ${dayTiny(v.n)}`, v.time] as [string, string]) : undefined,
          rows,
          output: list.length ? table.join('\n') : undefined,
          outputName: 'time-zones.tsv',
          message,
        };
      },
    };
  },
};
