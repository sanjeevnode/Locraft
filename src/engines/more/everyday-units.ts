// Engines for src/tools/more/everyday-units.ts: unit converters on one shared unit table, a resolution
// calculator and three health calculators. All are live calculators (input 'none', live: true).
import { dec, num, seg, sel, txt, type OptionSpec, type Options } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { fmt, pct } from '../calc';
import {
  KINDS, KIND_ORDER, MACH_SEA_LEVEL, absoluteZero, aspect, convertAll, factorLine, short, sig, unitChoices, unitLabel, unitOf, type Unit, type UnitKind,
} from './lib/everyday-units';
import {
  ACTIVITY, KG_PER_LB, KM_PER_MI, M_PER_IN, RACES, bmi, bmiCategory, calorieTargets, clockTime, healthyRange, mifflin, parseDuration, riegel, splitCount, splits,
} from './lib/everyday-units-health';

type Message = NonNullable<TextResult['message']>;
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const info = (title: string, text: string): Message => ({ tone: 'info', title, text });

// ---------- converters ----------

/** "Feet (ft)" for a headline (no qualifier, so it fits the card). */
const statLabel = (x: Unit) => (x.name === x.symbol ? x.name : `${x.name} (${x.symbol})`);

/** A short note where a unit is easy to misread. */
function noteFor(kind: UnitKind, from: Unit, to: Unit): Message | undefined {
  const ids = [from.id, to.id];
  if (kind === 'data') return info('Decimal and binary sizes differ', 'kB, MB, GB and TB count in thousands. KiB, MiB, GiB and TiB count in steps of 1,024. Drive makers use decimal sizes, while Windows shows binary sizes labelled KB, MB and GB, so a 1 TB drive appears as about 931 GB.');
  if (kind === 'speed' && ids.includes('mach')) return info('Mach is approximate', `This uses ${fmt(MACH_SEA_LEVEL, 3)} m/s, the speed of sound at sea level at 15 °C. Sound is slower in colder air, so at airliner heights Mach 1 is closer to 295 m/s.`);
  if (kind === 'time' && (ids.includes('mo') || ids.includes('yr'))) return info('Months and years are averages', 'A month here is 30.436875 days and a year 365.2425 days, the averages of the calendar. For the time between two real dates, count the days instead.');
  return undefined;
}

/** The value in every unit of its kind (rows), with the chosen target as the headline. */
export function conversion(kind: UnitKind, value: number, from: string, to: string): TextResult {
  const a = unitOf(kind, from), b = unitOf(kind, to);
  if (!a || !b) return bad('Choose a unit to convert from and to');
  if (!Number.isFinite(value)) return bad('Enter a number');
  if (kind === 'temperature') {
    const zero = absoluteZero(from);
    if (value < zero - 1e-9) return bad('That is below absolute zero', `Nothing can be colder than ${sig(zero)} ${a.symbol} (0 K), so this temperature cannot exist.`);
  }
  const all = convertAll(kind, value, from);
  const target = all.find((x) => x.unit.id === to)!;
  return {
    message: noteFor(kind, a, b),
    stats: [[statLabel(b), short(target.value)]],
    rows: [...all.map(({ unit, value: v }): [string, string] => [unitLabel(unit), sig(v)]), [kind === 'temperature' ? 'Formula' : 'Conversion', factorLine(kind, from, to)]],
  };
}

const valueOption = (kind: UnitKind, id = 'value', when?: (o: Options) => boolean): OptionSpec => (kind === 'temperature'
  // Step 1 with a negative minimum gives phones a keyboard with a minus sign; decimals can still be typed.
  ? dec(id, 'Temperature', -1e9, 1e9, KINDS.temperature.value, 1, '', when)
  : dec(id, 'Value', 0, 1e15, KINDS[kind].value, 0.01, '', when));

function converter(kind: UnitKind): TextEngine {
  const k = KINDS[kind];
  return {
    input: 'none', live: true,
    options: [valueOption(kind), sel('from', 'From', k.from, unitChoices(kind)), sel('to', 'To', k.to, unitChoices(kind))],
    run: (_s, o) => conversion(kind, Number(o.value), String(o.from), String(o.to)),
  };
}

function unitConverter(): TextEngine {
  const is = (k: UnitKind) => (o: Options) => o.kind === k;
  return {
    input: 'none', live: true,
    options: [
      sel('kind', 'Unit type', 'length', KIND_ORDER.map((k) => [k, KINDS[k].name])),
      valueOption('length', 'value', (o) => o.kind !== 'temperature'),
      valueOption('temperature', 'temp', is('temperature')),
      ...KIND_ORDER.flatMap((k) => [
        sel(`from_${k}`, 'From', KINDS[k].from, unitChoices(k), is(k)),
        sel(`to_${k}`, 'To', KINDS[k].to, unitChoices(k), is(k)),
      ]),
    ],
    run: (_s, o) => {
      const kind = (KIND_ORDER as string[]).includes(String(o.kind)) ? (o.kind as UnitKind) : 'length';
      return conversion(kind, Number(kind === 'temperature' ? o.temp : o.value), String(o[`from_${kind}`]), String(o[`to_${kind}`]));
    },
  };
}

// ---------- resolution ----------

const inCm = (inches: number, dp = 2) => `${fmt(inches, dp)} in (${fmt(inches * 2.54, dp)} cm)`;

export function resolution(w: number, h: number, diag: number): TextResult {
  if (!(w >= 1 && h >= 1)) return bad('Enter a width and a height', 'Both must be at least 1 pixel.');
  if (!Number.isInteger(w) || !Number.isInteger(h)) return bad('Use whole pixels', 'A screen or image is a whole number of pixels wide and high.');
  if (!(diag >= 0)) return bad('Check the diagonal');
  const px = w * h, mp = px / 1e6;
  const a = aspect(w, h);
  const mpText = mp >= 10 ? fmt(mp, 1) : sig(mp, 3);
  const [x, y] = a.ratio.split(':').map(Number);
  // Short ratios read best as they are; long ones (683:384) as a decimal.
  const long = Math.max(w, h) / Math.min(w, h);
  const ratioStat = Math.max(x, y) <= 64 ? a.ratio : `${h > w ? '1:' : ''}${fmt(long, long >= 100 ? 0 : 2)}${h > w ? '' : ':1'}`;
  const offBy = pct(Math.abs(a.nearest.off), 1);
  // Past 5% a "nearest" name would mislead: a 10:1 banner is not a 32:9 monitor.
  const common = Math.abs(a.nearest.off) > 0.05
    ? `None is close. The nearest is ${a.nearest.label}, ${offBy} off.`
    : `${a.nearest.label}, ${a.nearest.use}${a.nearest.exact ? '' : ` (not exact, ${offBy} off)`}`;
  const rows: [string, string][] = [
    ['Resolution', `${fmt(w, 0)} × ${fmt(h, 0)} pixels`],
    ['Total pixels', fmt(px, 0)],
    ['Megapixels', `${mpText} MP`],
    ['Aspect ratio', a.ratio],
    ['As a decimal', `${fmt(w / h, 4)}:1`],
    [a.nearest.exact ? 'Common name' : 'Nearest common ratio', common],
    ['Orientation', a.orientation],
  ];
  const stats: [string, string][] = [['Megapixels', mpText], ['Aspect ratio', ratioStat]];
  if (diag > 0) {
    const ppi = Math.hypot(w, h) / diag;
    const wIn = w / ppi, hIn = h / ppi;
    stats.push(['Pixel density', `${fmt(ppi, 0)} PPI`]);
    rows.push(
      ['Pixels per inch', `${fmt(ppi, 2)} PPI`],
      ['Pixel pitch', `${fmt(25.4 / ppi, 4)} mm`],
      ['Width', inCm(wIn)],
      ['Height', inCm(hIn)],
      ['Screen area', `${fmt(wIn * hIn, 1)} in² (${fmt(wIn * hIn * 6.4516, 1)} cm²)`],
    );
  }
  return {
    message: diag > 0 ? undefined : info('Add the screen diagonal for more', 'With the diagonal in inches, this also works out the pixel density and the physical width and height.'),
    stats, rows,
  };
}

// ---------- body measurements (BMI and calories) ----------

const metricUnits = (o: Options) => o.units !== 'us';
const usUnits = (o: Options) => o.units === 'us';
const bodyOptions = (): OptionSpec[] => [
  dec('cm', 'Height', 0, 300, 175, 0.1, 'cm', metricUnits),
  num('ft', 'Height', 0, 9, 5, 'ft', usUnits),
  dec('in', 'Inches', 0, 119, 9, 0.1, 'in', usUnits),
  dec('kg', 'Weight', 0, 700, 70, 0.1, 'kg', metricUnits),
  dec('lb', 'Weight', 0, 1500, 154, 0.1, 'lb', usUnits),
];
const unitsOption = () => seg('units', 'Units', 'metric', [['metric', 'Metric'], ['us', 'US']]);

/** Height in metres and weight in kilograms from either set of boxes, or a message saying what is wrong. */
function body(o: Options): { m: number; kg: number; us: boolean } | TextResult {
  const us = usUnits(o);
  const m = us ? (Number(o.ft) * 12 + Number(o.in)) * M_PER_IN : Number(o.cm) / 100;
  const kg = us ? Number(o.lb) * KG_PER_LB : Number(o.kg);
  if (!(m > 0)) return bad('Enter your height');
  if (!(kg > 0)) return bad('Enter your weight');
  if (m < 0.5 || m > 2.75) return bad('Check the height', us ? 'Enter a height between 1 ft 8 in and 9 ft.' : 'Enter a height between 50 and 275 cm.');
  if (kg < 10 || kg > 650) return bad('Check the weight', us ? 'Enter a weight between 22 and 1,433 lb.' : 'Enter a weight between 10 and 650 kg.');
  return { m, kg, us };
}

const feetInches = (m: number) => {
  const total = Math.round((m / M_PER_IN) * 10) / 10;
  return `${Math.floor(total / 12)} ft ${fmt(total % 12, 1)} in`;
};

export function bmiResult(o: Options): TextResult {
  const b = body(o);
  if (!('m' in b)) return b;
  const { m, kg, us } = b;
  const value = bmi(kg, m);
  const cat = bmiCategory(value);
  const [lo, hi] = healthyRange(m);
  const w = (k: number) => (us ? `${fmt(k / KG_PER_LB, 1)} lb` : `${fmt(k, 1)} kg`);
  const range = us ? `${fmt(lo / KG_PER_LB, 0)} to ${fmt(hi / KG_PER_LB, 0)} lb` : `${fmt(lo, 1)} to ${fmt(hi, 1)} kg`;
  const r = Math.round(value * 10) / 10;
  const toRange = r < 18.5 ? `Gain ${w(lo - kg)}` : r > 24.9 ? `Lose ${w(kg - hi)}` : 'None, you are in the healthy range';
  return {
    message: info('For adults only', 'BMI does not tell muscle from fat, so it can mislead for athletes, older people and during pregnancy. Children and teens need age-based charts. It is a rough guide, not a diagnosis.'),
    stats: [['BMI', fmt(value, 1)], ['Category', cat.name], ['Healthy weight', range]],
    rows: [
      ['BMI', fmt(value, 2)],
      ['WHO category', cat.detail],
      ['Healthy weight for your height', range],
      ['To reach the healthy range', toRange],
      ['BMI Prime (BMI ÷ 25)', fmt(value / 25, 2)],
      ['Height', us ? `${feetInches(m)} (${fmt(m * 100, 1)} cm)` : `${fmt(m * 100, 1)} cm (${feetInches(m)})`],
      ['Weight', us ? `${fmt(kg / KG_PER_LB, 1)} lb (${fmt(kg, 1)} kg)` : `${fmt(kg, 1)} kg (${fmt(kg / KG_PER_LB, 1)} lb)`],
    ],
  };
}

export function calorieResult(o: Options): TextResult {
  const age = Number(o.age);
  if (!(age > 0)) return bad('Enter your age');
  if (age < 15 || age > 100) return bad('Check the age', 'The formula is made for people aged 15 to 100.');
  const b = body(o);
  if (!('m' in b)) return b;
  const { m, kg, us } = b;
  const sex = o.sex === 'female' ? 'female' : 'male';
  const level = ACTIVITY.find((a) => a.id === o.activity) ?? ACTIVITY[2];
  const bmr = mifflin(sex, kg, m * 100, age);
  // Tiny heights and weights with a high age can give a resting burn near or below zero: no target makes sense then.
  if (!(bmr >= 500)) return bad('Check your height, weight and age', 'Together they give a resting burn under 500 kcal a day, which is not realistic for an adult, so no targets can be worked out.');
  const t = calorieTargets(bmr * level.factor);
  const kcal = (n: number) => `${fmt(Math.round(n), 0)} kcal`;
  const [mild, full] = us ? ['0.5 lb', '1 lb'] : ['0.25 kg', '0.5 kg'];
  const floor = sex === 'male' ? 1500 : 1200;
  const tsv = [
    ['Activity', 'Factor', 'Maintenance', 'Mild loss', 'Loss', 'Mild gain', 'Gain'].join('\t'),
    ...ACTIVITY.map((a) => {
      const x = calorieTargets(bmr * a.factor);
      return [a.short, String(a.factor), x.maintenance, x.mildLoss, x.loss, x.mildGain, x.gain].map((v) => (typeof v === 'number' ? String(Math.round(v)) : v)).join('\t');
    }),
  ].join('\n');
  return {
    message: t.loss < floor
      ? { tone: 'warning', title: 'The loss target is very low', text: `Eating under ${fmt(floor, 0)} kcal a day is not advised without a doctor's guidance. These figures are estimates, not medical advice.` }
      : info('Estimates, not medical advice', 'The Mifflin–St Jeor formula is close for most people but can be off by 10% or more. Watch how your weight changes over a few weeks and adjust.'),
    stats: [['Maintenance', kcal(t.maintenance)], ['Mild weight loss', kcal(t.mildLoss)], ['Weight loss', kcal(t.loss)], ['BMR', kcal(bmr)]],
    rows: [
      ['Maintenance (keep your weight)', kcal(t.maintenance)],
      [`Mild weight loss (about ${mild} a week)`, kcal(t.mildLoss)],
      [`Weight loss (about ${full} a week)`, kcal(t.loss)],
      [`Mild weight gain (about ${mild} a week)`, kcal(t.mildGain)],
      [`Weight gain (about ${full} a week)`, kcal(t.gain)],
      ['Basal metabolic rate (at rest)', kcal(bmr)],
      ['Activity factor', `${level.factor} (${level.short.toLowerCase()})`],
      ['Maintenance in kilojoules', `${fmt(Math.round(t.maintenance * 4.184), 0)} kJ`],
    ],
    output: tsv,
    outputName: 'calorie-targets.tsv',
  };
}

// ---------- running pace ----------

const MAX_SPLITS = 1000;

/** A time for a result card: "1:45:29", or "416 h 40 min" from 100 hours on, so a long one still fits. */
function cardTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 359_999.5) return clockTime(seconds);
  const mins = Math.round(seconds / 60);
  return `${fmt(Math.floor(mins / 60), 0)} h ${mins % 60} min`;
}

/** A number for a result card: "12.5", or "6 billion" once it is too long to fit. */
const cardNumber = (n: number, dp: number) => (Math.abs(n) >= 1e5 ? short(n) : fmt(n, dp));

/** "5:30", "5:30 /km", "5:30 min per mile" → seconds. */
const readPace = (s: unknown) => parseDuration(String(s).replace(/\s*(min(utes)?)?\s*(\/|per)\s*(km|mi|mile)\s*$/i, ''));

export function paceResult(o: Options): TextResult {
  const find = String(o.find);
  const mi = o.unit === 'mi';
  const perUnit = mi ? KM_PER_MI : 1; // km in one unit
  const u = mi ? 'mi' : 'km';
  let km = 0, time = 0, paceKm = 0; // paceKm: seconds per km

  if (find !== 'distance') {
    const race = RACES.find((r) => r.id === o.race);
    km = race ? race.km : Number(mi ? o.distmi : o.dist) * perUnit;
    if (!(km > 0)) return bad('Enter a distance', 'The distance must be more than zero.');
  }
  if (find !== 'time') {
    const t = parseDuration(String(o.time));
    if (t === null) return bad('Check the time', 'Type it as h:mm:ss or mm:ss, for example 1:45:00 or 25:30.');
    if (t <= 0) return bad('The time must be more than zero');
    time = t;
  }
  if (find !== 'pace') {
    const p = readPace(mi ? o.pacemi : o.pace);
    if (p === null) return bad('Check the pace', `Type it as minutes and seconds per ${mi ? 'mile' : 'km'}, for example 5:30.`);
    if (p <= 0) return bad('The pace must be more than zero');
    paceKm = p / perUnit;
  }
  if (find === 'pace') paceKm = time / km;
  else if (find === 'time') time = paceKm * km;
  else km = time / paceKm;

  const kmh = 3600 / paceKm;
  const dist = km / perUnit;
  const all: Record<string, [string, string]> = {
    pace: ['Pace', `${cardTime(paceKm * perUnit)} /${u}`],
    time: ['Time', cardTime(time)],
    distance: ['Distance', `${cardNumber(dist, 2)} ${u}`],
    speed: ['Speed', mi ? `${cardNumber(kmh / KM_PER_MI, 1)} mph` : `${cardNumber(kmh, 1)} km/h`],
  };
  const order = [find, ...['pace', 'time', 'distance', 'speed'].filter((k) => k !== find)];
  // Splits stop at 1,000 rows (and are never built past that), so a typo cannot freeze the page.
  const parts = splits(dist, paceKm * perUnit, MAX_SPLITS);
  // Short headers keep the columns lined up in the result box, where a tab is 8 characters wide.
  const output = parts.length
    ? [['Split', mi ? 'Mile' : 'Km', 'Time', 'Elapsed'].join('\t'), ...parts.map((s, i) => [String(i + 1), fmt(s.at, 3).replace(/,/g, ''), clockTime(s.split), clockTime(s.elapsed)].join('\t'))].join('\n')
    : undefined;
  const splitNote = splitCount(dist) > MAX_SPLITS ? `Splits are listed for distances up to ${fmt(MAX_SPLITS, 0)} ${mi ? 'miles' : 'km'}.` : 'Splits assume an even pace.';
  return {
    message: info('Race times are estimates', `Predictions use Riegel's formula and assume you have trained for each distance. They are least reliable for races much longer than the one you entered. ${splitNote}`),
    stats: order.map((k) => all[k]),
    rows: [
      ['Pace per km', clockTime(paceKm)],
      ['Pace per mile', clockTime(paceKm * KM_PER_MI)],
      ['Speed in km/h', fmt(kmh, 2)],
      ['Speed in mph', fmt(kmh / KM_PER_MI, 2)],
      ['Distance in km', fmt(km, 3)],
      ['Distance in miles', fmt(km / KM_PER_MI, 3)],
      ['Time', clockTime(time)],
      ...RACES.map((r): [string, string] => [`${r.name}, Riegel estimate`, clockTime(riegel(time, km, r.km))]),
    ],
    output,
    outputName: output ? 'splits.tsv' : undefined,
  };
}

// ---------- engines ----------

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'unit-converter': unitConverter,
  'length-converter': () => converter('length'),
  'area-converter': () => converter('area'),
  'volume-converter': () => converter('volume'),
  'weight-converter': () => converter('weight'),
  'temperature-converter': () => converter('temperature'),
  'speed-converter': () => converter('speed'),
  'data-size-converter': () => converter('data'),
  'resolution-calculator': () => ({
    input: 'none', live: true,
    options: [
      num('w', 'Width', 0, 1_000_000, 1920, 'px'),
      num('h', 'Height', 0, 1_000_000, 1080, 'px'),
      dec('diag', 'Screen diagonal', 0, 10_000, 24, 0.1, 'in'),
    ],
    run: (_s, o) => resolution(Number(o.w), Number(o.h), Number(o.diag)),
  }),
  'bmi-calculator': () => ({
    input: 'none', live: true,
    options: [unitsOption(), ...bodyOptions()],
    run: (_s, o) => bmiResult(o),
  }),
  'calorie-calculator': () => ({
    input: 'none', live: true,
    options: [
      unitsOption(),
      seg('sex', 'Sex', 'male', [['male', 'Male'], ['female', 'Female']]),
      num('age', 'Age', 0, 120, 30, 'years'),
      ...bodyOptions(),
      sel('activity', 'Activity', 'moderate', ACTIVITY.map((a) => [a.id, a.label])),
    ],
    run: (_s, o) => calorieResult(o),
  }),
  'running-pace-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('find', 'Work out', 'pace', [['pace', 'Pace'], ['time', 'Time'], ['distance', 'Distance']]),
      seg('unit', 'Units', 'km', [['km', 'Kilometres'], ['mi', 'Miles']]),
      sel('race', 'Race', '10k', [...RACES.map((r): [string, string] => [r.id, r.name]), ['custom', 'Other distance']], (o) => o.find !== 'distance'),
      dec('dist', 'Distance', 0, 10_000, 10, 0.01, 'km', (o) => o.find !== 'distance' && o.race === 'custom' && o.unit !== 'mi'),
      dec('distmi', 'Distance', 0, 10_000, 6.2, 0.01, 'mi', (o) => o.find !== 'distance' && o.race === 'custom' && o.unit === 'mi'),
      txt('time', 'Time', '50:00', 'h:mm:ss', (o) => o.find !== 'time'),
      txt('pace', 'Pace per km', '5:00', 'm:ss', (o) => o.find !== 'pace' && o.unit !== 'mi'),
      txt('pacemi', 'Pace per mile', '8:00', 'm:ss', (o) => o.find !== 'pace' && o.unit === 'mi'),
    ],
    run: (_s, o) => paceResult(o),
  }),
};
