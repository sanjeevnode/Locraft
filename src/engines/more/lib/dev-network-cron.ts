// Cron expressions for the dev-network batch: a parser for standard (Vixie) cron with an optional seconds field,
// a plain-English description, and the next run times. Pure functions, unit tested.
import { clip } from './dev-network';

export type FieldName = 'second' | 'minute' | 'hour' | 'dom' | 'month' | 'dow';
interface Spec { label: string; unit: string; min: number; max: number; names?: string[] }
export const SPECS: Record<FieldName, Spec> = {
  second: { label: 'Second', unit: 'second', min: 0, max: 59 },
  minute: { label: 'Minute', unit: 'minute', min: 0, max: 59 },
  hour: { label: 'Hour', unit: 'hour', min: 0, max: 23 },
  dom: { label: 'Day of month', unit: 'day', min: 1, max: 31 },
  month: { label: 'Month', unit: 'month', min: 1, max: 12, names: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] },
  dow: { label: 'Day of week', unit: 'day', min: 0, max: 7, names: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] },
};
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** One comma-separated item: start to end, every `step`. `star` when written as * or ?. */
export interface Item { start: number; end: number; step: number; star: boolean; single: boolean }
export interface Field { name: FieldName; text: string; items: Item[]; values: number[]; set: Set<number>; star: boolean; every: boolean }
export interface Cron {
  fields: Record<FieldName, Field>;
  seconds: boolean;
  /** The @name it was written as, if any. */
  macro?: string;
  /** The rest of a crontab line after the schedule. */
  command?: string;
  notes: string[];
}

export class CronError extends Error {
  constructor(message: string, public field?: FieldName) { super(message); }
}

const MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *',
};
const FIVE: FieldName[] = ['minute', 'hour', 'dom', 'month', 'dow'];
const SIX: FieldName[] = ['second', ...FIVE];

const where = (f: FieldName) => `In the ${SPECS[f].label.toLowerCase()} field`;
const range = (s: Spec) => `${s.min} to ${s.max}`;

function value(f: FieldName, tok: string): number {
  const s = SPECS[f];
  if (/^\d+$/.test(tok)) {
    const n = Number(tok);
    if (n < s.min || n > s.max) {
      throw new CronError(`${where(f)}, ${n} is out of range: use ${range(s)}${f === 'dow' ? ' (0 and 7 are both Sunday)' : f === 'month' ? ' (1 is January)' : ''}.`, f);
    }
    return n;
  }
  if (s.names) {
    const i = s.names.indexOf(tok.toUpperCase());
    if (i >= 0) return f === 'month' ? i + 1 : i;
  }
  if ((f === 'dom' || f === 'dow') && /^(\d*L|LW|\d+W|\d+#\d+|L-\d+)$/i.test(tok)) {
    throw new CronError(`${where(f)}, "${clip(tok)}" uses L, W or #. These come from Quartz and similar schedulers, and standard cron does not support them.`, f);
  }
  if (s.names) {
    const list = f === 'month' ? 'JAN to DEC' : 'SUN, MON, TUE, WED, THU, FRI or SAT';
    throw new CronError(`${where(f)}, "${clip(tok)}" is not a number or a ${f === 'month' ? 'month' : 'day'} name. Use ${range(s)}, or ${list}.`, f);
  }
  throw new CronError(`${where(f)}, "${clip(tok)}" is not a number. Use ${range(s)}.`, f);
}

function parseField(f: FieldName, text: string, notes: string[]): Field {
  const s = SPECS[f];
  const items: Item[] = [];
  if (text === '') throw new CronError(`${where(f)}, there is no value.`, f);
  for (const part of text.split(',')) {
    if (part === '') throw new CronError(`${where(f)}, there is an empty value in the list "${clip(text)}". Remove the extra comma.`, f);
    const bits = part.split('/');
    if (bits.length > 2) throw new CronError(`${where(f)}, "${clip(part)}" has more than one "/".`, f);
    const [base, stepText] = bits;
    let step = 1;
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText)) throw new CronError(`${where(f)}, the step "${clip(stepText)}" after "/" must be a whole number.`, f);
      step = Number(stepText);
      if (step === 0) throw new CronError(`${where(f)}, a step of 0 is not allowed. Use 1 or more.`, f);
    }
    let start: number, end: number, star = false, single = false;
    if (base === '*' || base === '?') {
      if (base === '?' && f !== 'dom' && f !== 'dow') throw new CronError(`${where(f)}, "?" is not allowed. It may only stand for "any" in the day fields.`, f);
      star = true;
      start = s.min;
      end = f === 'dow' ? 6 : s.max;
    } else if (base.includes('-')) {
      const [a, b, extra] = base.split('-');
      if (extra !== undefined || a === '' || b === '') throw new CronError(`${where(f)}, "${clip(base)}" is not a valid range. Write it as start-end, such as 1-5.`, f);
      start = value(f, a);
      end = value(f, b);
      if (f === 'dow' && end === 0 && start > 0) end = 7; // FRI-SUN
      if (start > end) {
        const hint = f === 'dow' || f === 'month' ? '' : ` Split it in two: ${a}-${s.max},${s.min}-${b}.`;
        throw new CronError(`${where(f)}, the range ${base} runs backwards: the first value must be the smaller one.${hint}`, f);
      }
    } else {
      start = value(f, base);
      if (stepText !== undefined) end = f === 'dow' ? 6 : s.max; // 5/15 means 5, 20, 35, 50
      else { end = start; single = true; }
    }
    const span = end - start + 1;
    if (step > 1 && step >= span && !single) notes.push(`${where(f)}, the step ${step} is not smaller than the range it steps through, so only ${start} is used.`);
    items.push({ start, end, step, star, single });
  }
  const set = new Set<number>();
  for (const it of items) for (let v = it.start; v <= it.end; v += it.step) set.add(f === 'dow' && v === 7 ? 0 : v);
  const values = [...set].sort((a, b) => a - b);
  const full = f === 'dow' ? 7 : s.max - s.min + 1;
  return { name: f, text, items, values, set, star: text.startsWith('*') || text.startsWith('?'), every: values.length === full };
}

/** Parses a cron expression, or a whole crontab line (schedule then command). Throws CronError. */
export function parseCron(input: string): Cron {
  const text = input.trim();
  if (!text) throw new CronError('Enter a cron expression, such as */15 9-17 * * 1-5.');
  const notes: string[] = [];
  let tokens = text.split(/\s+/);
  let macro: string | undefined;
  let command: string | undefined;
  if (tokens[0].startsWith('@')) {
    const m = tokens[0].toLowerCase();
    if (m === '@reboot') throw new CronError('@reboot runs once when the cron service starts, so it has no schedule to show.');
    if (m === '@every') throw new CronError('@every is not standard cron (it comes from some Go libraries). Write the schedule as five fields instead.');
    if (!MACROS[m]) throw new CronError(`"${clip(tokens[0])}" is not a cron shortcut. Use @yearly, @monthly, @weekly, @daily or @hourly.`);
    macro = m;
    if (tokens.length > 1) command = tokens.slice(1).join(' ');
    tokens = MACROS[m].split(' ');
  } else if (/^[A-Z_]+=/.test(tokens[0])) {
    throw new CronError(`"${clip(tokens[0])}" sets a variable, it is not part of the schedule. Remove it, and choose the time zone below.`);
  }
  let names: FieldName[];
  if (macro) names = FIVE;
  else if (tokens.length === 5) names = FIVE;
  else if (tokens.length === 6) {
    // Six fields: seconds first, unless the sixth looks like a command (a crontab line).
    try {
      const c = build(tokens, SIX, notes);
      return { ...c, seconds: true };
    } catch (e) {
      if (!looksLikeCommand(tokens[5])) throw e;
      names = FIVE;
      command = tokens[5];
      tokens = tokens.slice(0, 5);
    }
  } else if (tokens.length > 6) {
    if (looksLikeCommand(tokens[5])) { names = FIVE; command = tokens.slice(5).join(' '); tokens = tokens.slice(0, 5); }
    else if (looksLikeCommand(tokens[6])) { names = SIX; command = tokens.slice(6).join(' '); tokens = tokens.slice(0, 6); }
    else throw new CronError(`A cron expression has 5 fields (minute, hour, day of month, month and day of week), or 6 with seconds first. This one has ${tokens.length}. A year field is not supported.`);
  } else {
    throw new CronError(`A cron expression has 5 fields (minute, hour, day of month, month and day of week). This one has ${tokens.length}.`);
  }
  const c = build(tokens, names, notes);
  return { ...c, seconds: names.length === 6, macro, command };
}

const looksLikeCommand = (t: string) => /[/~$.'"=]|^[a-z_][\w-]*$/i.test(t) && !/^[\d*?,/-]+$/.test(t) && !/^(\d+|[A-Z]{3})([-,/]|$)/i.test(t);

function build(tokens: string[], names: FieldName[], notes: string[]): Omit<Cron, 'seconds'> {
  const fields = {} as Record<FieldName, Field>;
  names.forEach((n, i) => { fields[n] = parseField(n, tokens[i], notes); });
  if (!fields.second) fields.second = parseField('second', '0', []);
  return { fields, notes };
}

// ---------- describing ----------

export const pad2 = (n: number) => String(n).padStart(2, '0');
export function listText(items: string[], and = 'and'): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}
const ordinal = (n: number) => {
  const r = n % 100;
  return `${n}${r >= 11 && r <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};
const nameOf = (f: FieldName, v: number) => (f === 'month' ? MONTHS[v - 1] : f === 'dow' ? DAYS[v % 7] : String(v));
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** One item in words, e.g. "every 15 minutes from 0 through 30". `noun` names a lone value: "minute 5". */
function itemText(f: FieldName, it: Item): string {
  const s = SPECS[f];
  const name = (v: number) => nameOf(f, v);
  const isNamed = f === 'month' || f === 'dow';
  const unit = f === 'dom' ? 'day' : s.unit;
  if (it.single) return name(it.start);
  if (it.star && it.step === 1) return `every ${unit}`;
  if (it.star) return `every ${ordinal(it.step)} ${unit}${isNamed ? '' : ` from ${name(it.start)}`}`;
  const lo = name(it.start), hi = name(it.end);
  if (it.step === 1) return `${lo} to ${hi}`;
  return `every ${ordinal(it.step)} ${unit} from ${lo} to ${hi}`;
}

const fixed = (fd: Field) => fd.items.every((i) => i.single);
const time = (h: number, m: number, s?: number) => `${pad2(h)}:${pad2(m)}${s !== undefined ? `:${pad2(s)}` : ''}`;

function secondsText(c: Cron): string {
  const f = c.fields.second;
  if (!c.seconds || (f.values.length === 1 && f.values[0] === 0)) return '';
  if (f.every) return 'every second';
  if (f.items.length === 1 && f.items[0].star) return `every ${plural(f.items[0].step, 'second')}`;
  if (fixed(f)) return `at second ${listText(f.values.map(String))}`;
  return `at ${listText(f.items.map((i) => itemText('second', i)))} seconds`;
}

function minuteText(f: Field): string {
  if (f.every) return 'every minute';
  if (f.items.length === 1) {
    const it = f.items[0];
    if (it.star) return `every ${plural(it.step, 'minute')}`;
    if (it.single) return `at minute ${it.start}`;
    if (it.step === 1) return `every minute from minute ${it.start} to ${it.end}`;
    return `every ${plural(it.step, 'minute')} from minute ${it.start} to ${it.end}`;
  }
  if (fixed(f)) return `at minutes ${listText(f.values.map(String))}`;
  return `at minutes ${listText(f.items.map((i) => (i.single ? String(i.start) : i.step === 1 ? `${i.start} to ${i.end}` : `every ${ordinal(i.step)} from ${i.start} to ${i.end}`)))}`;
}

function hourText(f: Field): string {
  if (f.every) return '';
  const parts = f.items.map((it) => {
    if (it.star) return `every ${plural(it.step, 'hour')}`;
    if (it.single) return `during the ${pad2(it.start)}:00 hour`;
    if (it.step === 1) return `from ${pad2(it.start)}:00 to ${pad2(it.end)}:59`;
    return `every ${plural(it.step, 'hour')} from ${pad2(it.start)}:00 to ${pad2(it.end)}:59`;
  });
  if (fixed(f) && f.values.length > 1) return `during the ${listText(f.values.map((h) => `${pad2(h)}:00`))} hours`;
  return listText(parts);
}

function timeText(c: Cron): string {
  const { minute, hour, second } = c.fields;
  const secs = secondsText(c);
  // A few exact times: "at 09:00 and 17:30".
  const sFixed = !c.seconds || fixed(second);
  if (fixed(minute) && fixed(hour) && sFixed) {
    const times: string[] = [];
    for (const h of hour.values) for (const m of minute.values) for (const s of c.seconds ? second.values : [0]) times.push(time(h, m, c.seconds && !(second.values.length === 1 && second.values[0] === 0) ? s : undefined));
    if (times.length <= 6) return `at ${listText(times)}`;
  }
  // With a seconds field: "every 5 seconds", "every 10 seconds, during minute 0 of every hour".
  if (secs && minute.every) return hour.every ? secs : `${secs}, ${hourText(hour)}`;
  if (secs && fixed(minute) && minute.values.length === 1) return `${secs}, during minute ${minute.values[0]}${hour.every ? ' of every hour' : `, ${hourText(hour)}`}`;
  // Every hour at a fixed minute: "at 5 minutes past every hour".
  let base: string;
  if (hour.every && fixed(minute) && minute.values.length === 1) base = minute.values[0] === 0 ? 'every hour, on the hour' : `at ${plural(minute.values[0], 'minute')} past every hour`;
  else if (fixed(minute) && minute.values.length === 1 && hour.items.length === 1 && hour.items[0].star) base = `${minute.values[0] === 0 ? 'on the hour' : `at ${plural(minute.values[0], 'minute')} past the hour`}, every ${plural(hour.items[0].step, 'hour')}`;
  else if (fixed(minute) && minute.values.length === 1 && hour.items.length === 1 && !hour.items[0].single) {
    // One minute in a range of hours: "on the hour, every hour from 09:00 to 17:00".
    const m = minute.values[0], { start, end, step } = hour.items[0];
    const last = start + Math.floor((end - start) / step) * step;
    base = `${m === 0 ? 'on the hour' : `at ${plural(m, 'minute')} past the hour`}, ${step === 1 ? 'every hour' : `every ${plural(step, 'hour')}`} from ${time(start, m)} to ${time(last, m)}`;
  } else {
    const m = minuteText(minute), h = hourText(hour);
    base = h ? `${m}, ${h}` : m;
  }
  return secs ? `${secs}, ${base}` : base;
}

function dayText(c: Cron): { text: string; note?: string } {
  const { dom, dow } = c.fields;
  const domText = () => {
    if (fixed(dom)) return `on day${dom.values.length > 1 ? 's' : ''} ${listText(dom.values.map(String))} of the month`;
    if (dom.items.length === 1 && dom.items[0].star) return `on every ${ordinal(dom.items[0].step)} day of the month`;
    return `on days ${listText(dom.items.map((i) => (i.single ? String(i.start) : i.step === 1 ? `${i.start} to ${i.end}` : `every ${ordinal(i.step)} from ${i.start} to ${i.end}`)))} of the month`;
  };
  const dowText = () => {
    if (dow.values.join() === '1,2,3,4,5') return 'Monday to Friday';
    if (dow.values.join() === '0,6') return 'on Saturday and Sunday';
    if (fixed(dow)) return `on ${listText(dow.values.map((d) => DAYS[d]))}`;
    if (dow.items.length === 1 && !dow.items[0].star && dow.items[0].step === 1) return `${DAYS[dow.items[0].start % 7]} to ${DAYS[dow.items[0].end % 7]}`;
    return `on ${listText(dow.values.map((d) => DAYS[d]))}`;
  };
  const domAll = dom.every && dom.star, dowAll = dow.every && dow.star;
  if (domAll && dowAll) return { text: '' };
  if (dowAll || (!dow.star && dow.every && dom.star && !dom.every)) return { text: domText() };
  if (domAll) return { text: dowText() };
  // Both fields restricted. Cron runs on days that match either, unless one of them starts with "*".
  if (dom.star || dow.star) return { text: `${domText()}, but only ${dowText().replace(/^on /, 'on ')}`, note: 'One day field starts with "*", so cron runs only on days that match both day fields.' };
  return { text: `${domText()} and ${dowText().startsWith('on ') ? dowText() : `on ${dowText()}`}`, note: 'Both day fields are set, so cron runs on days that match either one, not only on days that match both.' };
}

function monthText(f: Field): string {
  if (f.every) return '';
  if (fixed(f)) return `in ${listText(f.values.map((m) => MONTHS[m - 1]))}`;
  if (f.items.length === 1 && f.items[0].step === 1) return `from ${MONTHS[f.items[0].start - 1]} to ${MONTHS[f.items[0].end - 1]}`;
  if (f.values.length <= 4) return `in ${listText(f.values.map((m) => MONTHS[m - 1]))}`;
  return `in ${listText(f.items.map((i) => itemText('month', i)))}`;
}

/** The schedule in plain English, e.g. "Every 15 minutes, from 09:00 to 17:59, Monday to Friday." */
export function describeCron(c: Cron): { text: string; note?: string } {
  const t = timeText(c);
  const d = dayText(c);
  const m = monthText(c.fields.month);
  let parts = [t, d.text, m].filter(Boolean);
  // Set times with no day rule run every day: "at 00:05, every day in August".
  if (!d.text && fixed(c.fields.minute) && fixed(c.fields.hour)) parts = [t, m ? `every day ${m}` : 'every day'];
  const s = parts.join(', ');
  return { text: `${s.charAt(0).toUpperCase()}${s.slice(1)}.`, note: d.note };
}

const ANY: Record<FieldName, string> = { second: 'any second', minute: 'any minute', hour: 'any hour', dom: 'any day of the month', month: 'any month', dow: 'any day of the week' };

/** Each field in words, for the breakdown. */
export function fieldMeaning(c: Cron, f: FieldName): string {
  const fd = c.fields[f];
  if (fd.every && fd.star && fd.items.length === 1 && fd.items[0].step === 1) return ANY[f];
  const named = f === 'month' || f === 'dow';
  // A day range that wraps past Saturday (5-0, 6-7) reads Friday, Saturday and Sunday, in that order.
  const order = f === 'dow' && fd.items.some((i) => i.end === 7) ? [...fd.values.filter((v) => v > 0), ...fd.values.filter((v) => v === 0)] : fd.values;
  const vals = order.map((v) => (named ? nameOf(f, v) : String(v)));
  if (vals.length <= 12) return listText(vals);
  return `${listText(fd.items.map((i) => itemText(f, i)))} (${vals.length} values)`;
}

/** How many times a day the schedule runs, on a day it runs at all. */
export const timesPerDay = (c: Cron) => c.fields.hour.values.length * c.fields.minute.values.length * (c.seconds ? c.fields.second.values.length : 1);

// ---------- next runs ----------

interface Wall { y: number; mo: number; d: number; h: number; mi: number; s: number }
const daysIn = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
/** Normalises overflowing fields (minute 60 → next hour) with the plain calendar, no time zones. */
function norm(w: Wall): Wall {
  const d = new Date(Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s));
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
}
function fieldsOf(date: Date, utc: boolean): Wall {
  return utc
    ? { y: date.getUTCFullYear(), mo: date.getUTCMonth() + 1, d: date.getUTCDate(), h: date.getUTCHours(), mi: date.getUTCMinutes(), s: date.getUTCSeconds() }
    : { y: date.getFullYear(), mo: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), mi: date.getMinutes(), s: date.getSeconds() };
}
const nextIn = (values: number[], after: number) => values.find((v) => v > after);

export function dayMatches(c: Cron, y: number, mo: number, d: number): boolean {
  const { dom, dow } = c.fields;
  const a = dom.set.has(d), b = dow.set.has(new Date(Date.UTC(y, mo - 1, d)).getUTCDay());
  return dom.star || dow.star ? a && b : a || b;
}

/**
 * The next `count` run times after `from`, in local time or UTC. A local time that does not exist (skipped by a
 * daylight saving change) is left out. Searches up to `years` ahead, so a schedule that never runs ends.
 */
export function nextRuns(c: Cron, from: Date, count: number, utc: boolean, years = 30): Date[] {
  const out: Date[] = [];
  const { second, minute, hour, month } = c.fields;
  let w = fieldsOf(from, utc);
  w = norm(c.seconds ? { ...w, s: w.s + 1 } : { ...w, s: 0, mi: w.mi + 1 });
  const stop = w.y + years;
  let guard = 0;
  while (out.length < count && w.y <= stop && guard++ < 2_000_000) {
    if (!month.set.has(w.mo)) {
      const m = nextIn(month.values, w.mo);
      w = m ? { y: w.y, mo: m, d: 1, h: 0, mi: 0, s: 0 } : { y: w.y + 1, mo: month.values[0], d: 1, h: 0, mi: 0, s: 0 };
      continue;
    }
    if (w.d > daysIn(w.y, w.mo) || !dayMatches(c, w.y, w.mo, w.d)) { w = norm({ ...w, d: w.d + 1, h: 0, mi: 0, s: 0 }); continue; }
    if (!hour.set.has(w.h)) {
      const h = nextIn(hour.values, w.h);
      w = h !== undefined ? { ...w, h, mi: 0, s: 0 } : norm({ ...w, d: w.d + 1, h: 0, mi: 0, s: 0 });
      continue;
    }
    if (!minute.set.has(w.mi)) {
      const m = nextIn(minute.values, w.mi);
      w = m !== undefined ? { ...w, mi: m, s: 0 } : norm({ ...w, h: w.h + 1, mi: 0, s: 0 });
      continue;
    }
    if (c.seconds && !second.set.has(w.s)) {
      const s = nextIn(second.values, w.s);
      w = s !== undefined ? { ...w, s } : norm({ ...w, mi: w.mi + 1, s: 0 });
      continue;
    }
    const at = utc ? new Date(Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s)) : new Date(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
    const back = fieldsOf(at, utc);
    if (back.h === w.h && back.mi === w.mi && back.d === w.d) out.push(at);
    w = norm(c.seconds ? { ...w, s: w.s + 1 } : { ...w, mi: w.mi + 1, s: 0 });
  }
  return out;
}

/** Why a schedule never runs, when the day of the month never exists in the chosen months. */
export function impossibleDays(c: Cron): string | null {
  const { dom, dow, month } = c.fields;
  if (dow.star && dow.every) {
    const longest = Math.max(...month.values.map((m) => (m === 2 ? 29 : daysIn(2001, m))));
    if (dom.values.every((d) => d > longest)) {
      return `There is no day ${listText(dom.values.map(String), 'or')} in ${listText(month.values.map((m) => MONTHS[m - 1]), 'or')}.`;
    }
  }
  return null;
}
