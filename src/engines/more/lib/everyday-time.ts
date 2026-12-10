// Pure date, duration and time zone maths for the everyday-time batch. No DOM, so it runs in unit tests too.
// Calendar dates are handled as day numbers (whole days since 1 January 1970), so clock changes never shift them.

// ---------- calendar dates ----------

export interface Ymd { y: number; m: number; d: number }

export const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y: number, m: number) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

/** A YYYY-MM-DD string as a real date (years 1 to 9999), or null. 2026-02-30 is not a date. */
export function parseYmd(s: unknown): Ymd | null {
  if (typeof s !== 'string') return null;
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!r) return null;
  const y = Number(r[1]), m = Number(r[2]), d = Number(r[3]);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

/** Milliseconds since 1970 for a UTC wall time. Unlike Date.UTC, years 1 to 99 stay years 1 to 99. */
export function utcMs(y: number, m: number, d: number, hh = 0, mm = 0, ss = 0): number {
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  t.setUTCHours(hh, mm, ss, 0);
  return t.getTime();
}

/** Whole days since 1 January 1970 (negative before it). */
export const dayNumber = ({ y, m, d }: Ymd) => Math.round(utcMs(y, m, d) / 86_400_000);

export function fromDayNumber(n: number): Ymd {
  const t = new Date(n * 86_400_000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

/** 0 = Monday … 6 = Sunday (1 January 1970 was a Thursday). */
export const weekday = (n: number) => (((n % 7) + 7) % 7 + 3) % 7;

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const ymdString = ({ y, m, d }: Ymd) => `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** "Monday 9 March 2026" */
export function dayLong(n: number): string {
  const { y, m, d } = fromDayNumber(n);
  return `${WEEKDAYS[weekday(n)]} ${d} ${MONTHS[m - 1]} ${y}`;
}
/** "9 Mar 2026" */
export function dayShort(n: number): string {
  const { y, m, d } = fromDayNumber(n);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}
/** "Mon 9 Mar" */
export function dayTiny(n: number): string {
  const { m, d } = fromDayNumber(n);
  return `${WEEKDAYS[weekday(n)].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

export const inRange = (n: number) => n >= dayNumber({ y: 1, m: 1, d: 1 }) && n <= dayNumber({ y: 9999, m: 12, d: 31 });

/** Adds whole months, keeping the day of the month where it exists: 31 January + 1 month = 28 (or 29) February. */
export function addMonths(a: Ymd, months: number): { date: Ymd; clamped: boolean } | null {
  const total = a.y * 12 + (a.m - 1) + months;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  if (y < 1 || y > 99_999) return null;
  const d = Math.min(a.d, daysInMonth(y, m));
  return { date: { y, m, d }, clamped: d !== a.d };
}

/**
 * Years, months and days from a to b (a not after b). Whole months are counted the way "Add months" adds them,
 * so the days left over are never negative: 31 January to 1 March 2026 is 1 month and 1 day.
 */
export function diffYmd(a: Ymd, b: Ymd): { years: number; months: number; days: number; totalMonths: number } {
  const end = dayNumber(b);
  let months = (b.y - a.y) * 12 + (b.m - a.m);
  let anchor = addMonths(a, months)!.date;
  if (dayNumber(anchor) > end) { months--; anchor = addMonths(a, months)!.date; }
  return { years: Math.floor(months / 12), months: months % 12, days: end - dayNumber(anchor), totalMonths: months };
}

/** Which days are days off: index 0 = Monday … 6 = Sunday. */
export type Weekend = boolean[];
export const WEEKEND_PRESETS: Record<string, number[]> = {
  'sat-sun': [5, 6], 'fri-sat': [4, 5], 'thu-fri': [3, 4], sun: [6], fri: [4], sat: [5], none: [],
};
export const weekendMask = (days: number[]): Weekend => Array.from({ length: 7 }, (_, i) => days.includes(i));

/** Days in [start, end): working days, weekend days and holidays that fell on working days. */
export function countWorkingDays(start: number, end: number, weekend: Weekend, holidays: Iterable<number> = []) {
  const total = Math.max(0, end - start);
  const offPerWeek = weekend.filter(Boolean).length;
  const weeks = Math.floor(total / 7);
  let working = weeks * (7 - offPerWeek);
  for (let n = start + weeks * 7; n < end; n++) if (!weekend[weekday(n)]) working++;
  let onHolidays = 0;
  for (const h of new Set(holidays)) if (h >= start && h < end && !weekend[weekday(h)]) onHolidays++;
  return { total, working: working - onHolidays, weekend: total - working, holidays: onHolidays };
}

/**
 * The date `count` working days after (or before, when negative) a start date. Starting on a day off counts
 * from the working day just before it (or just after it, going back): Saturday + 1 working day = Monday.
 */
export function addWorkingDays(start: number, count: number, weekend: Weekend): number | null {
  const perWeek = 7 - weekend.filter(Boolean).length;
  if (perWeek === 0) return null;
  if (count === 0) return start;
  const dir = count > 0 ? 1 : -1;
  let n = start;
  while (weekend[weekday(n)]) n -= dir;
  const left = Math.abs(count);
  const weeks = Math.floor((left - 1) / perWeek);
  n += dir * weeks * 7;
  let rem = left - weeks * perWeek;
  while (rem > 0) { n += dir; if (!weekend[weekday(n)]) rem--; }
  return n;
}

/** ISO 8601 week: weeks start on Monday, and week 1 is the week with the year's first Thursday. */
export function isoWeek(n: number): { year: number; week: number; day: number } {
  const wd = weekday(n);
  const thursday = n - wd + 3;
  const year = fromDayNumber(thursday).y;
  return { year, week: Math.floor((thursday - dayNumber({ y: year, m: 1, d: 1 })) / 7) + 1, day: wd + 1 };
}
export const isoWeeksInYear = (y: number) => isoWeek(dayNumber({ y, m: 12, d: 28 })).week;
/** The Monday of ISO week `w` of week-year `y`. */
export function isoWeekMonday(y: number, w: number): number {
  const jan4 = dayNumber({ y, m: 1, d: 4 });
  return jan4 - weekday(jan4) + (w - 1) * 7;
}
export const dayOfYear = (n: number) => n - dayNumber({ y: fromDayNumber(n).y, m: 1, d: 1 }) + 1;

/** Holiday dates, one per line (anything after the date is a note). Bad lines are reported, not guessed. */
export function parseHolidays(text: string): { days: number[]; bad: string[] } {
  const days: number[] = [], bad: string[] = [];
  for (const raw of text.split(/\r?\n|,|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const date = parseYmd(line.slice(0, 10));
    if (!date || (line.length > 10 && !/^\s/.test(line.slice(10)))) { bad.push(line); continue; }
    days.push(dayNumber(date));
  }
  return { days, bad };
}

// ---------- words and plurals ----------

export const unit = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${Math.abs(n) === 1 ? one : many}`;

/** "1 hour 5 minutes", "45 seconds", "0 seconds". Seconds may have decimals. */
export function durationWords(totalSeconds: number, withDays = false): string {
  // Less than half a millisecond is no time at all, so it is never "minus 0 seconds".
  const neg = totalSeconds < 0 && Math.round(-totalSeconds * 1000) > 0;
  let s = Math.abs(totalSeconds);
  const parts: string[] = [];
  if (withDays && s >= 86_400) { const d = Math.floor(s / 86_400); parts.push(unit(d, 'day')); s -= d * 86_400; }
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s = Math.round((s - m * 60) * 1000) / 1000;
  if (h) parts.push(unit(h, 'hour'));
  if (m) parts.push(unit(m, 'minute'));
  if (s || !parts.length) parts.push(unit(s, 'second'));
  return `${neg ? 'minus ' : ''}${parts.join(' ')}`;
}

// ---------- clock times and durations ----------

/** "09:30" or "09:30:15" as seconds after midnight, or null. */
export function parseClock(s: unknown): number | null {
  if (typeof s !== 'string') return null;
  const r = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s.trim());
  if (!r) return null;
  const h = Number(r[1]), m = Number(r[2]), sec = Number(r[3] ?? 0);
  if (h > 23 || m > 59 || sec > 59) return null;
  return h * 3600 + m * 60 + sec;
}

/** Seconds after midnight as "09:05" (or "09:05:30" when there are seconds or `seconds` is true). */
export function clock24(secOfDay: number, seconds = false): string {
  const t = ((Math.round(secOfDay) % 86_400) + 86_400) % 86_400;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const base = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return seconds || s ? `${base}:${String(s).padStart(2, '0')}` : base;
}
/** "9:05 AM", "12:00 PM" (noon), "12:00 AM" (midnight). */
export function clock12(secOfDay: number, seconds = false): string {
  const t = ((Math.round(secOfDay) % 86_400) + 86_400) % 86_400;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const sec = seconds || s ? `:${String(s).padStart(2, '0')}` : '';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${sec} ${h < 12 ? 'AM' : 'PM'}`;
}

/** A signed length of time as h:mm:ss ("26:03:00", "-0:45:00"), with milliseconds only when there are some. */
export function hms(totalSeconds: number): string {
  const ms = Math.round(Math.abs(totalSeconds) * 1000);
  const neg = totalSeconds < 0 && ms > 0;
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000), frac = ms % 1000;
  return `${neg ? '-' : ''}${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${frac ? `.${String(frac).padStart(3, '0').replace(/0+$/, '')}` : ''}`;
}

/** ISO 8601 duration: PT26H3M, PT0S, -PT45M. Hours are not folded into days, because a day is not always 24 hours. */
export function isoDuration(totalSeconds: number): string {
  const ms = Math.round(Math.abs(totalSeconds) * 1000);
  const neg = totalSeconds < 0 && ms > 0;
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = (ms % 60_000) / 1000;
  const body = `${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s || (!h && !m) ? `${s}S` : ''}`;
  return `${neg ? '-' : ''}PT${body}`;
}

const UNIT_SECONDS: [RegExp, number][] = [
  [/^(w|wk|wks|weeks?)$/, 604_800],
  [/^(d|dy|days?)$/, 86_400],
  [/^(h|hr|hrs|hours?)$/, 3600],
  [/^(m|min|mins|minutes?)$/, 60],
  [/^(s|sec|secs|seconds?)$/, 1],
  [/^(ms|msecs?|milliseconds?)$/, 0.001],
];

/** The longest length of time the duration tools work with: 100 million hours (about 11,400 years). */
export const MAX_DURATION_SECONDS = 100_000_000 * 3600;

/**
 * One length of time, without a sign: "1h 30m", "1 hour 30 minutes", "1.5h", "2:20:00", "2:20" (h:mm),
 * "PT1H30M", or a plain number in `bare` units. Returns seconds, or null when it cannot be read.
 * A number too long to be a real number (hundreds of digits) cannot be read either.
 */
export function parseDuration(input: string, bare: 'h' | 'm' | 's' = 'm'): number | null {
  const v = readDuration(input, bare);
  return v !== null && Number.isFinite(v) ? v : null;
}

function readDuration(input: string, bare: 'h' | 'm' | 's'): number | null {
  const s = input.trim().toLowerCase().replace(/(\d),(?=\d)/g, '$1.');
  if (!s) return null;
  let r = /^(\d+):(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?$/.exec(s);
  if (r) {
    const m = Number(r[2]), sec = Number(r[3] ?? 0);
    if (m > 59 || sec >= 60) return null;
    return Number(r[1]) * 3600 + m * 60 + sec;
  }
  r = /^p(?:(\d+(?:\.\d+)?)w)?(?:(\d+(?:\.\d+)?)d)?(?:t(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?)?$/.exec(s);
  if (r && s !== 'p' && s !== 'pt' && !s.endsWith('t')) {
    const [w, d, h, m, sec] = r.slice(1).map((x) => Number(x ?? 0));
    return w * 604_800 + d * 86_400 + h * 3600 + m * 60 + sec;
  }
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) * (bare === 'h' ? 3600 : bare === 'm' ? 60 : 1);
  const token = /(\d+(?:\.\d+)?|\.\d+)\s*([a-z]+)[\s,]*(?:and\s+)?/g;
  let total = 0, used = 0, found = 0, t: RegExpExecArray | null;
  while ((t = token.exec(s))) {
    if (t.index !== used) return null;
    const per = UNIT_SECONDS.find(([re]) => re.test(t![2]))?.[1];
    if (per === undefined) return null;
    total += Number(t[1]) * per;
    used = token.lastIndex;
    found++;
  }
  return found && used === s.length ? total : null;
}

export interface DurationLine { line: number; text: string; label: string; seconds: number }

/**
 * A list of durations, one or more per line, each with an optional + or - sign. "Label: 1h 30m" keeps the label.
 * Anything after # is a note. Lines that cannot be read are returned in `bad`.
 */
export function parseDurationList(text: string, bare: 'h' | 'm' | 's' = 'm'): { items: DurationLine[]; bad: { line: number; text: string }[] } {
  const items: DurationLine[] = [], bad: { line: number; text: string }[] = [];
  text.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    let line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    let label = '';
    const named = /^([^:]*[a-zA-Z][^:]*?)\s*:\s*(.+)$/.exec(line);
    if (named && parseDuration(named[1].replace(/^[+\-−]\s*/, '')) === null) { label = named[1].trim(); line = named[2]; }
    const terms = line.split(/(?=[+\-−]\s*(?:\d|\.\d|p))/i).map((x) => x.trim()).filter(Boolean);
    const parsed: number[] = [];
    for (const term of terms) {
      const sign = /^[-−]/.test(term) ? -1 : 1;
      const v = parseDuration(term.replace(/^[+\-−]\s*/, ''), bare);
      if (v === null) { bad.push({ line: i + 1, text: raw.trim() }); return; }
      parsed.push(sign * v);
    }
    if (!parsed.length) { bad.push({ line: i + 1, text: raw.trim() }); return; }
    items.push({ line: i + 1, text: raw.trim(), label, seconds: parsed.reduce((a, b) => a + b, 0) });
  });
  return { items, bad };
}

// ---------- time zones ----------

/** Old names some browsers still list (Chrome says Asia/Calcutta), with the names people know today. */
export const MODERN_ZONE: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Coral_Harbour': 'America/Atikokan', 'America/Cordoba': 'America/Argentina/Cordoba', 'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis', 'America/Jujuy': 'America/Argentina/Jujuy', 'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza', 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Europe/Kiev': 'Europe/Kyiv', 'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Truk': 'Pacific/Chuuk', 'Etc/UTC': 'UTC', 'Etc/GMT': 'UTC', 'Etc/Universal': 'UTC', 'GMT': 'UTC',
};

const validZones = new Map<string, boolean>();
export function isZone(zone: string): boolean {
  if (!zone) return false;
  let ok = validZones.get(zone);
  if (ok === undefined) {
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); ok = true; } catch { ok = false; }
    validZones.set(zone, ok);
  }
  return ok;
}
/** The name to show and store for a zone: the modern name when this browser knows it. */
export const modernZone = (zone: string) => { const m = MODERN_ZONE[zone]; return m && isZone(m) ? m : zone; };

/** This device's time zone, or UTC when the browser does not say. */
export function localZone(): string {
  let z = 'UTC';
  try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { /* very old browser */ }
  z = modernZone(z);
  return isZone(z) ? z : 'UTC';
}

/** Every time zone this browser knows, by modern name, UTC first. */
export function allZones(): string[] {
  let list: string[] = [];
  try { list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []; } catch { /* older browser */ }
  return [...new Set(['UTC', ...list.map(modernZone)])];
}

/** "America/Argentina/Buenos_Aires" → "Buenos Aires". "America/Indiana/Knox" → "Knox, Indiana". */
export function zoneCity(zone: string): string {
  if (zone === 'UTC') return 'UTC';
  const parts = zone.split('/');
  const city = parts[parts.length - 1].replace(/_/g, ' ');
  const middle = parts.length > 2 && parts[1] !== 'Argentina' ? `, ${parts[1].replace(/_/g, ' ')}` : '';
  return `${city}${middle}`;
}

type WallParts = { y: number; m: number; d: number; hh: number; mm: number; ss: number };
const partsCache = new Map<string, Intl.DateTimeFormat>();
function intlParts(zone: string, ms: number): WallParts {
  let f = partsCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    partsCache.set(zone, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(ms)) if (part.type !== 'literal') p[part.type] = Number(part.value);
  return { y: p.year, m: p.month, d: p.day, hh: p.hour === 24 ? 0 : p.hour, mm: p.minute, ss: p.second };
}

/**
 * Before this instant (1 January 1800) every zone in the time zone data keeps its local mean time, so its
 * offset is fixed. Browsers also show dates before 15 October 1582 in the old Julian calendar and drop the
 * era for years before 1, which would put early dates days or a year out. Early instants are therefore
 * worked out from the zone's 1800 offset, in the same calendar as the rest of this file.
 */
const EARLY = Date.UTC(1800, 0, 1);
const earlyOffset = new Map<string, number>();

/** The wall-clock date and time in a zone at an instant. */
export function zonedParts(zone: string, ms: number): WallParts {
  if (ms >= EARLY) return intlParts(zone, ms);
  let off = earlyOffset.get(zone);
  if (off === undefined) {
    const p = intlParts(zone, EARLY);
    off = utcMs(p.y, p.m, p.d, p.hh, p.mm, p.ss) - EARLY;
    earlyOffset.set(zone, off);
  }
  const t = new Date(Math.floor(ms / 1000) * 1000 + off);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes(), ss: t.getUTCSeconds() };
}

/**
 * Milliseconds the zone is ahead of UTC at an instant (negative when behind), in whole seconds: some old local
 * times were not whole minutes (London was 1 minute 15 seconds behind Greenwich until 1847, Monrovia 44 minutes
 * 30 seconds until 1972). Daylight saving comes from the browser.
 */
export function offsetMs(zone: string, ms: number): number {
  const p = zonedParts(zone, ms);
  return utcMs(p.y, p.m, p.d, p.hh, p.mm, p.ss) - Math.floor(ms / 1000) * 1000;
}
/** The offset in whole minutes, for showing it ("UTC+5:30"). */
export const offsetMinutes = (zone: string, ms: number) => Math.round(offsetMs(zone, ms) / 60_000);

/**
 * The instant a wall-clock time happens in a zone. When the clocks go forward the time does not exist (gap):
 * it is moved on by the change, as most calendars do. When they go back it happens twice: the first is used.
 */
export function zonedToUtc(zone: string, date: Ymd, secOfDay: number): { ms: number; gap: boolean; twice: boolean } {
  const wall = utcMs(date.y, date.m, date.d) + secOfDay * 1000;
  const before = offsetMs(zone, wall - 86_400_000);
  const after = offsetMs(zone, wall + 86_400_000);
  const fits = [...new Set([before, after])].map((o) => wall - o).filter((t) => offsetMs(zone, t) === wall - t).sort((a, b) => a - b);
  if (!fits.length) return { ms: wall - before, gap: true, twice: false };
  return { ms: fits[0], gap: false, twice: fits.length > 1 };
}

/** "UTC+5:30", "UTC-4", "UTC+0" */
export function offsetLabel(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const a = Math.abs(minutes), h = Math.floor(a / 60), m = a % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/** "5 hours 30 minutes ahead", "3 hours behind", "same time" */
export function offsetDiff(minutes: number): string {
  if (minutes === 0) return 'same time';
  const a = Math.abs(minutes), h = Math.floor(a / 60), m = a % 60;
  const words = [h ? unit(h, 'hour') : '', m ? unit(m, 'minute') : ''].filter(Boolean).join(' ');
  return `${words} ${minutes > 0 ? 'ahead' : 'behind'}`;
}

/** Time zones most people look for first, west to east, with the city name people search for. */
export const COMMON_ZONES: [zone: string, name: string][] = [
  ['UTC', 'UTC'], ['Pacific/Honolulu', 'Honolulu'], ['America/Anchorage', 'Anchorage'], ['America/Los_Angeles', 'Los Angeles'],
  ['America/Denver', 'Denver'], ['America/Phoenix', 'Phoenix'], ['America/Chicago', 'Chicago'], ['America/Mexico_City', 'Mexico City'],
  ['America/New_York', 'New York'], ['America/Toronto', 'Toronto'], ['America/Bogota', 'Bogotá'], ['America/Sao_Paulo', 'São Paulo'],
  ['America/Argentina/Buenos_Aires', 'Buenos Aires'], ['Europe/London', 'London'], ['Europe/Dublin', 'Dublin'], ['Europe/Lisbon', 'Lisbon'],
  ['Africa/Lagos', 'Lagos'], ['Europe/Paris', 'Paris'], ['Europe/Berlin', 'Berlin'], ['Europe/Madrid', 'Madrid'], ['Europe/Rome', 'Rome'],
  ['Africa/Johannesburg', 'Johannesburg'], ['Africa/Cairo', 'Cairo'], ['Europe/Athens', 'Athens'], ['Africa/Nairobi', 'Nairobi'],
  ['Europe/Istanbul', 'Istanbul'], ['Europe/Moscow', 'Moscow'], ['Asia/Riyadh', 'Riyadh'], ['Asia/Dubai', 'Dubai'], ['Asia/Karachi', 'Karachi'],
  ['Asia/Kolkata', 'Kolkata'], ['Asia/Kathmandu', 'Kathmandu'], ['Asia/Dhaka', 'Dhaka'], ['Asia/Bangkok', 'Bangkok'], ['Asia/Jakarta', 'Jakarta'],
  ['Asia/Singapore', 'Singapore'], ['Asia/Hong_Kong', 'Hong Kong'], ['Asia/Shanghai', 'Shanghai'], ['Asia/Manila', 'Manila'],
  ['Asia/Seoul', 'Seoul'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Perth', 'Perth'], ['Australia/Sydney', 'Sydney'], ['Pacific/Auckland', 'Auckland'],
];

let zoneOptionsCache: [string, string][] | null = null;
/**
 * Choices for a time zone menu: common zones first (west to east), then every other zone by city name, so typing
 * a city's first letter finds it. This device's zone is always included.
 */
export function zoneOptions(): [value: string, label: string][] {
  if (zoneOptionsCache) return zoneOptionsCache;
  const all = allZones();
  const local = localZone();
  if (!all.includes(local)) all.push(local);
  const common = COMMON_ZONES.filter(([z]) => isZone(z));
  const commonIds = new Set(common.map(([z]) => z));
  const label = (z: string, name = zoneCity(z)) => (z === 'UTC' ? 'UTC (Coordinated Universal Time)' : `${name} (${z})`);
  const rest = all.filter((z) => !commonIds.has(z)).map((z) => [z, label(z)] as [string, string]).sort((a, b) => a[1].localeCompare(b[1]));
  zoneOptionsCache = [...common.map(([z, n]) => [z, label(z, n)] as [string, string]), ...rest];
  return zoneOptionsCache;
}
/** The name to show for a zone: "New York", "Kolkata", "Knox, Indiana". */
export const placeName = (zone: string) => COMMON_ZONES.find(([z]) => z === zone)?.[1] ?? zoneCity(zone);

/** Other names people search for, with the zone each uses. */
export const PLACE_ALIASES: [name: string, zone: string][] = [
  ['Delhi', 'Asia/Kolkata'], ['New Delhi', 'Asia/Kolkata'], ['Mumbai', 'Asia/Kolkata'], ['Bengaluru', 'Asia/Kolkata'], ['Bangalore', 'Asia/Kolkata'],
  ['Chennai', 'Asia/Kolkata'], ['Hyderabad', 'Asia/Kolkata'], ['Pune', 'Asia/Kolkata'], ['India', 'Asia/Kolkata'],
  ['San Francisco', 'America/Los_Angeles'], ['Seattle', 'America/Los_Angeles'], ['Las Vegas', 'America/Los_Angeles'], ['San Diego', 'America/Los_Angeles'],
  ['Pacific Time', 'America/Los_Angeles'], ['Salt Lake City', 'America/Denver'], ['Mountain Time', 'America/Denver'],
  ['Dallas', 'America/Chicago'], ['Houston', 'America/Chicago'], ['Austin', 'America/Chicago'], ['Central Time', 'America/Chicago'],
  ['Washington', 'America/New_York'], ['Boston', 'America/New_York'], ['Miami', 'America/New_York'], ['Atlanta', 'America/New_York'],
  ['Philadelphia', 'America/New_York'], ['Eastern Time', 'America/New_York'], ['Montreal', 'America/Toronto'], ['Ottawa', 'America/Toronto'],
  ['Calgary', 'America/Edmonton'], ['Rio de Janeiro', 'America/Sao_Paulo'], ['Brasília', 'America/Sao_Paulo'], ['Brazil', 'America/Sao_Paulo'],
  ['Edinburgh', 'Europe/London'], ['Manchester', 'Europe/London'], ['United Kingdom', 'Europe/London'], ['UK', 'Europe/London'],
  ['Barcelona', 'Europe/Madrid'], ['Milan', 'Europe/Rome'], ['Munich', 'Europe/Berlin'], ['Frankfurt', 'Europe/Berlin'], ['Hamburg', 'Europe/Berlin'],
  ['Germany', 'Europe/Berlin'], ['France', 'Europe/Paris'], ['Spain', 'Europe/Madrid'], ['Italy', 'Europe/Rome'], ['Geneva', 'Europe/Zurich'],
  ['Netherlands', 'Europe/Amsterdam'], ['St Petersburg', 'Europe/Moscow'], ['Cape Town', 'Africa/Johannesburg'], ['South Africa', 'Africa/Johannesburg'],
  ['Nigeria', 'Africa/Lagos'], ['Kenya', 'Africa/Nairobi'], ['Egypt', 'Africa/Cairo'], ['Abu Dhabi', 'Asia/Dubai'], ['UAE', 'Asia/Dubai'],
  ['Doha', 'Asia/Qatar'], ['Tel Aviv', 'Asia/Jerusalem'], ['Lahore', 'Asia/Karachi'], ['Islamabad', 'Asia/Karachi'], ['Pakistan', 'Asia/Karachi'],
  ['Bangladesh', 'Asia/Dhaka'], ['Nepal', 'Asia/Kathmandu'], ['Sri Lanka', 'Asia/Colombo'], ['Hanoi', 'Asia/Ho_Chi_Minh'], ['Vietnam', 'Asia/Ho_Chi_Minh'],
  ['Thailand', 'Asia/Bangkok'], ['Malaysia', 'Asia/Kuala_Lumpur'], ['Indonesia', 'Asia/Jakarta'], ['Philippines', 'Asia/Manila'],
  ['Beijing', 'Asia/Shanghai'], ['Shenzhen', 'Asia/Shanghai'], ['Guangzhou', 'Asia/Shanghai'], ['China', 'Asia/Shanghai'], ['Taiwan', 'Asia/Taipei'],
  ['South Korea', 'Asia/Seoul'], ['Osaka', 'Asia/Tokyo'], ['Kyoto', 'Asia/Tokyo'], ['Japan', 'Asia/Tokyo'], ['Melbourne', 'Australia/Melbourne'],
  ['Canberra', 'Australia/Sydney'], ['Wellington', 'Pacific/Auckland'], ['New Zealand', 'Pacific/Auckland'], ['Hawaii', 'Pacific/Honolulu'],
  ['Alaska', 'America/Anchorage'], ['GMT', 'UTC'], ['Coordinated Universal Time', 'UTC'],
];

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Places that match a search: common names and every zone, best matches first. */
export function searchPlaces(query: string, zones: string[], limit = 8): { name: string; zone: string }[] {
  const q = fold(query.trim()).replace(/[_/]+/g, ' ');
  if (!q) return [];
  const known = new Set(zones);
  const names = new Map<string, string>(COMMON_ZONES.map(([z, n]) => [z, n]));
  const pool: { name: string; zone: string }[] = [
    ...zones.map((zone) => ({ name: names.get(zone) ?? zoneCity(zone), zone })),
    ...PLACE_ALIASES.filter(([, z]) => known.has(z)).map(([name, zone]) => ({ name, zone })),
  ];
  const scored: { item: { name: string; zone: string }; score: number }[] = [];
  for (const item of pool) {
    const name = fold(item.name), id = fold(item.zone).replace(/[_/]+/g, ' ');
    let score = -1;
    if (name === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (name.split(/[\s,-]+/).some((w) => w.startsWith(q))) score = 2;
    else if (id.split(' ').some((w) => w.startsWith(q))) score = 3;
    else if (name.includes(q) || id.includes(q)) score = 4;
    if (score >= 0) scored.push({ item, score });
  }
  scored.sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name));
  const seen = new Set<string>();
  const out: { name: string; zone: string }[] = [];
  for (const { item } of scored) {
    const key = `${item.name}|${item.zone}`;
    if (seen.has(key)) continue;
    seen.add(key); out.push(item);
    if (out.length === limit) break;
  }
  return out;
}

// ---------- timers ----------

/** Milliseconds as "05:00", "1:02:03", or with hundredths "00:12.34". */
export function timerText(ms: number, { hundredths = false, round = 'up' }: { hundredths?: boolean; round?: 'up' | 'down' } = {}): string {
  const v = Math.max(0, ms);
  if (hundredths) {
    const cs = Math.floor(v / 10);
    const h = Math.floor(cs / 360_000), m = Math.floor((cs % 360_000) / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
    const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
    return h ? `${h}:${mmss}` : mmss;
  }
  const total = round === 'up' ? Math.ceil(v / 1000) : Math.floor(v / 1000);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Days, hours, minutes and seconds in a span of milliseconds (whole seconds, rounded down). */
export function dhms(ms: number): { d: number; h: number; m: number; s: number } {
  const t = Math.floor(Math.abs(ms) / 1000);
  return { d: Math.floor(t / 86_400), h: Math.floor((t % 86_400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

export type Phase = 'focus' | 'short' | 'long';
/** After a phase ends: a focus session leads to a break (a long one every `rounds` sessions), a break leads to focus. */
export function nextPhase(phase: Phase, focusDone: number, rounds: number): { phase: Phase; focusDone: number } {
  if (phase !== 'focus') return { phase: 'focus', focusDone };
  const done = focusDone + 1;
  return { phase: done % Math.max(1, rounds) === 0 ? 'long' : 'short', focusDone: done };
}

/** The countdown target in the page address, after the #: date=2027-01-01T00:00&tz=Europe/Paris&label=New%20Year */
export function readCountdownHash(hash: string): { date: string; time: string; zone: string; label: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const at = p.get('date') ?? '';
  const r = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(at);
  if (!r || !parseYmd(r[1])) return null;
  const time = r[2] && parseClock(r[2]) !== null ? r[2] : '00:00';
  const zone = p.get('tz') ?? '';
  return { date: r[1], time, zone: zone && isZone(zone) ? modernZone(zone) : '', label: (p.get('label') ?? '').slice(0, 80) };
}
export function makeCountdownHash(v: { date: string; time: string; zone: string; label: string }): string {
  const p = new URLSearchParams();
  p.set('date', `${v.date}T${v.time}`);
  if (v.zone) p.set('tz', v.zone);
  if (v.label.trim()) p.set('label', v.label.trim());
  return `#${p.toString().replace(/\+/g, '%20')}`;
}
