// One unit table for every converter in the everyday-units batch, with exact factors where a definition exists
// (1 in = 0.0254 m, 1 lb = 0.45359237 kg, 1 US gal = 3.785411784 L, 1 imperial gal = 4.54609 L).
// A value in base units = (value + offset) × factor. Only temperatures have an offset.
import { fmt } from '../../calc';

export type UnitKind = 'length' | 'area' | 'volume' | 'weight' | 'temperature' | 'speed' | 'time' | 'data' | 'pressure' | 'energy';

export interface Unit {
  id: string;
  /** Plural, as it reads in a result: "Feet". */
  name: string;
  symbol: string;
  /** How many base units one of this unit is. */
  factor: number;
  /** Added before the factor (temperatures only). */
  offset?: number;
  /** A short qualifier shown in the picker and the result rows: "decimal", "approx.". */
  tag?: string;
}

export interface KindInfo {
  id: UnitKind;
  name: string;
  units: Unit[];
  /** Defaults for the From and To pickers and the value. */
  from: string;
  to: string;
  value: number;
}

const u = (id: string, name: string, symbol: string, factor: number, tag?: string, offset?: number): Unit => ({ id, name, symbol, factor, tag, offset });

/** Pressure of a pound-force on a square inch: 0.45359237 kg × 9.80665 m/s² over 0.00064516 m². */
const PSI = (0.45359237 * 9.80665) / 0.00064516;
/** Conventional millimetre of mercury: 13.5951 g/cm³ × 1 mm × 9.80665 m/s². */
const MMHG = 133.322387415;
/** Speed of sound at sea level in the standard atmosphere (15 °C). Real Mach depends on air temperature. */
export const MACH_SEA_LEVEL = 340.294;

export const KINDS: Record<UnitKind, KindInfo> = {
  length: { id: 'length', name: 'Length', from: 'm', to: 'ft', value: 1, units: [
    u('um', 'Micrometres', 'µm', 1e-6),
    u('mm', 'Millimetres', 'mm', 0.001),
    u('cm', 'Centimetres', 'cm', 0.01),
    u('m', 'Metres', 'm', 1),
    u('km', 'Kilometres', 'km', 1000),
    u('in', 'Inches', 'in', 0.0254),
    u('ft', 'Feet', 'ft', 0.3048),
    u('yd', 'Yards', 'yd', 0.9144),
    u('mi', 'Miles', 'mi', 1609.344),
    u('nmi', 'Nautical miles', 'nmi', 1852),
  ] },
  area: { id: 'area', name: 'Area', from: 'm2', to: 'ft2', value: 1, units: [
    u('mm2', 'Square millimetres', 'mm²', 1e-6),
    u('cm2', 'Square centimetres', 'cm²', 1e-4),
    u('m2', 'Square metres', 'm²', 1),
    u('ha', 'Hectares', 'ha', 10_000),
    u('km2', 'Square kilometres', 'km²', 1e6),
    u('in2', 'Square inches', 'in²', 0.00064516),
    u('ft2', 'Square feet', 'ft²', 0.09290304),
    u('yd2', 'Square yards', 'yd²', 0.83612736),
    u('ac', 'Acres', 'ac', 4046.8564224),
    u('mi2', 'Square miles', 'mi²', 2_589_988.110336),
  ] },
  // Base: litres.
  volume: { id: 'volume', name: 'Volume', from: 'l', to: 'gal', value: 1, units: [
    u('ml', 'Millilitres', 'mL', 0.001),
    u('l', 'Litres', 'L', 1),
    u('m3', 'Cubic metres', 'm³', 1000),
    u('tsp', 'US teaspoons', 'US tsp', 0.00492892159375),
    u('tbsp', 'US tablespoons', 'US tbsp', 0.01478676478125),
    u('floz', 'US fluid ounces', 'US fl oz', 0.0295735295625),
    u('cup', 'US cups', 'US cup', 0.2365882365),
    u('pt', 'US pints', 'US pt', 0.473176473),
    u('qt', 'US quarts', 'US qt', 0.946352946),
    u('gal', 'US gallons', 'US gal', 3.785411784),
    u('impfloz', 'Imperial fluid ounces', 'imp fl oz', 0.0284130625),
    u('imppt', 'Imperial pints', 'imp pt', 0.56826125),
    u('impqt', 'Imperial quarts', 'imp qt', 1.1365225),
    u('impgal', 'Imperial gallons', 'imp gal', 4.54609),
    u('in3', 'Cubic inches', 'in³', 0.016387064),
    u('ft3', 'Cubic feet', 'ft³', 28.316846592),
  ] },
  weight: { id: 'weight', name: 'Weight', from: 'kg', to: 'lb', value: 1, units: [
    u('mg', 'Milligrams', 'mg', 1e-6),
    u('g', 'Grams', 'g', 0.001),
    u('kg', 'Kilograms', 'kg', 1),
    u('t', 'Tonnes', 't', 1000),
    u('ct', 'Carats', 'ct', 0.0002),
    u('oz', 'Ounces', 'oz', 0.028349523125),
    u('lb', 'Pounds', 'lb', 0.45359237),
    u('st', 'Stones', 'st', 6.35029318),
    u('ozt', 'Troy ounces', 'oz t', 0.0311034768),
    u('ton', 'US tons', 'US ton', 907.18474, 'short'),
    u('lton', 'Imperial tons', 'imp ton', 1016.0469088, 'long'),
  ] },
  // Base: degrees Celsius. Each scale has its own zero, so these are offsets, not plain factors.
  temperature: { id: 'temperature', name: 'Temperature', from: 'c', to: 'f', value: 20, units: [
    u('c', 'Celsius', '°C', 1),
    u('f', 'Fahrenheit', '°F', 5 / 9, undefined, -32),
    u('k', 'Kelvin', 'K', 1, undefined, -273.15),
    u('r', 'Rankine', '°R', 5 / 9, undefined, -491.67),
  ] },
  speed: { id: 'speed', name: 'Speed', from: 'kmh', to: 'mph', value: 100, units: [
    u('ms', 'Metres per second', 'm/s', 1),
    u('kmh', 'Kilometres per hour', 'km/h', 1000 / 3600),
    u('mph', 'Miles per hour', 'mph', 0.44704),
    u('kn', 'Knots', 'kn', 1852 / 3600),
    u('fts', 'Feet per second', 'ft/s', 0.3048),
    u('mach', 'Mach', 'Mach', MACH_SEA_LEVEL, 'sea level, approx.'),
  ] },
  time: { id: 'time', name: 'Time', from: 'h', to: 'min', value: 1, units: [
    u('ns', 'Nanoseconds', 'ns', 1e-9),
    u('us', 'Microseconds', 'µs', 1e-6),
    u('ms', 'Milliseconds', 'ms', 0.001),
    u('s', 'Seconds', 's', 1),
    u('min', 'Minutes', 'min', 60),
    u('h', 'Hours', 'h', 3600),
    u('d', 'Days', 'd', 86_400),
    u('wk', 'Weeks', 'wk', 604_800),
    u('mo', 'Months', 'mo', 2_629_746, 'average'),
    u('yr', 'Years', 'yr', 31_556_952, 'average'),
  ] },
  // Base: bytes.
  data: { id: 'data', name: 'Data size', from: 'GB', to: 'GiB', value: 1, units: [
    u('bit', 'Bits', 'bit', 0.125),
    u('B', 'Bytes', 'B', 1),
    u('kB', 'Kilobytes', 'kB', 1e3, 'decimal'),
    u('MB', 'Megabytes', 'MB', 1e6, 'decimal'),
    u('GB', 'Gigabytes', 'GB', 1e9, 'decimal'),
    u('TB', 'Terabytes', 'TB', 1e12, 'decimal'),
    u('KiB', 'Kibibytes', 'KiB', 1024, 'binary'),
    u('MiB', 'Mebibytes', 'MiB', 1024 ** 2, 'binary'),
    u('GiB', 'Gibibytes', 'GiB', 1024 ** 3, 'binary'),
    u('TiB', 'Tebibytes', 'TiB', 1024 ** 4, 'binary'),
  ] },
  pressure: { id: 'pressure', name: 'Pressure', from: 'bar', to: 'psi', value: 1, units: [
    u('pa', 'Pascals', 'Pa', 1),
    u('hpa', 'Hectopascals', 'hPa', 100),
    u('kpa', 'Kilopascals', 'kPa', 1000),
    u('mpa', 'Megapascals', 'MPa', 1e6),
    u('bar', 'Bars', 'bar', 100_000),
    u('mbar', 'Millibars', 'mbar', 100, 'same as hPa'),
    u('atm', 'Standard atmospheres', 'atm', 101_325),
    u('psi', 'Pounds per square inch', 'psi', PSI),
    u('mmhg', 'Millimetres of mercury', 'mmHg', MMHG),
    u('inhg', 'Inches of mercury', 'inHg', MMHG * 25.4),
    u('torr', 'Torr', 'Torr', 101_325 / 760),
  ] },
  energy: { id: 'energy', name: 'Energy', from: 'kcal', to: 'kj', value: 1, units: [
    u('j', 'Joules', 'J', 1),
    u('kj', 'Kilojoules', 'kJ', 1000),
    u('mj', 'Megajoules', 'MJ', 1e6),
    u('cal', 'Calories', 'cal', 4.184, 'small'),
    u('kcal', 'Kilocalories', 'kcal', 4184, 'food Calories'),
    u('wh', 'Watt-hours', 'Wh', 3600),
    u('kwh', 'Kilowatt-hours', 'kWh', 3.6e6),
    u('btu', 'British thermal units', 'BTU', 1055.05585262),
    u('ftlb', 'Foot-pounds', 'ft-lb', 0.45359237 * 9.80665 * 0.3048),
    u('ev', 'Electronvolts', 'eV', 1.602176634e-19),
  ] },
};

export const KIND_ORDER: UnitKind[] = ['length', 'area', 'volume', 'weight', 'temperature', 'speed', 'time', 'data', 'pressure', 'energy'];

export function unitOf(kind: UnitKind, id: string): Unit | undefined {
  return KINDS[kind].units.find((x) => x.id === id);
}

/** "Feet (ft)", "Gigabytes (GB, decimal)" when the unit has a qualifier, or "Torr" when the name is the symbol. */
export const unitLabel = (x: Unit) => (x.name === x.symbol
  ? `${x.name}${x.tag ? ` (${x.tag})` : ''}`
  : `${x.name} (${x.symbol}${x.tag ? `, ${x.tag}` : ''})`);

/** Picker choices for one kind. */
export const unitChoices = (kind: UnitKind): [string, string][] => KINDS[kind].units.map((x) => [x.id, unitLabel(x)]);

/**
 * Converts a value between two units of the same kind. Temperatures are rounded to 1e-9 so that, for example,
 * 32 °F gives exactly 0 °C rather than a floating-point crumb.
 */
export function convert(kind: UnitKind, value: number, from: string, to: string): number {
  const a = unitOf(kind, from), b = unitOf(kind, to);
  if (!a || !b) return NaN;
  if (a.id === b.id) return value;
  const base = (value + (a.offset ?? 0)) * a.factor;
  const out = base / b.factor - (b.offset ?? 0);
  return kind === 'temperature' ? Math.round(out * 1e9) / 1e9 + 0 : out;
}

/** The value in every unit of its kind, in table order. */
export function convertAll(kind: UnitKind, value: number, from: string): { unit: Unit; value: number }[] {
  return KINDS[kind].units.map((unit) => ({ unit, value: convert(kind, value, from, unit.id) }));
}

/** The lowest possible temperature, in each scale (absolute zero). */
export const absoluteZero = (unit: string) => convert('temperature', 0, 'k', unit);

// ---------- number formatting ----------

const SUP: Record<string, string> = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/** 6.2137e-7 → "6.2137 × 10⁻⁷" (the break, if any, falls before the ×). */
export function sci(n: number, digits: number): string {
  const [m, e] = n.toExponential(Math.max(0, digits - 1)).split('e');
  const mant = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
  return `${mant} × 10${String(Number(e)).replace(/[-0-9]/g, (c) => SUP[c])}`;
}

/**
 * A number with up to `digits` significant digits, grouped with commas ("3.280839895", "1,609,344").
 * Very large or very small values use powers of ten. Floating-point crumbs (12.000000000000002) disappear.
 */
export function sig(n: number, digits = 10): string {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e15 || a < 1e-6) return sci(n, digits);
  const mag = Math.floor(Math.log10(a));
  return fmt(n, Math.min(20, Math.max(0, digits - 1 - mag)));
}

const SCALES: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];

/**
 * A short headline number that fits a result card (about 8 digits wide on a phone): up to 6 significant digits,
 * fewer for small fractions so the leading zeros fit, and "12.3457 million" or powers of ten for big values.
 */
export function short(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  // Decide on the rounded value, so 999,999,999 reads "1 billion" rather than "1,000 million".
  const a = Math.abs(Number(n.toPrecision(6)));
  if (a >= 1e15 || a < 1e-3) return sci(n, 4);
  if (a >= 1e7 || (n < 0 && a >= 1e6)) {
    const [scale, word] = SCALES.find(([s]) => a >= s)!;
    return `${sig(n / scale, 6)} ${word}`;
  }
  return sig(n, a < 0.01 ? 4 : a < 0.1 ? 5 : 6);
}

/** "1 m = 3.280839895 ft", or the formula for temperatures. */
export function factorLine(kind: UnitKind, from: string, to: string): string {
  const a = unitOf(kind, from)!, b = unitOf(kind, to)!;
  if (kind === 'temperature' && a.id !== b.id) return TEMP_FORMULA[`${a.id}-${b.id}`] ?? '';
  return `1 ${a.symbol} = ${sig(convert(kind, 1, from, to))} ${b.symbol}`;
}

const TEMP_FORMULA: Record<string, string> = {
  'c-f': '°F = °C × 9/5 + 32', 'f-c': '°C = (°F − 32) × 5/9',
  'c-k': 'K = °C + 273.15', 'k-c': '°C = K − 273.15',
  'c-r': '°R = (°C + 273.15) × 9/5', 'r-c': '°C = °R × 5/9 − 273.15',
  'f-k': 'K = (°F + 459.67) × 5/9', 'k-f': '°F = K × 9/5 − 459.67',
  'f-r': '°R = °F + 459.67', 'r-f': '°F = °R − 459.67',
  'k-r': '°R = K × 9/5', 'r-k': 'K = °R × 5/9',
};

// ---------- screens and pictures ----------

export const gcd = (a: number, b: number): number => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };

/** Common aspect ratios, landscape way round, with what they are usually used for. */
export const COMMON_RATIOS: { label: string; value: number; use: string }[] = [
  { label: '1:1', value: 1, use: 'square' },
  { label: '5:4', value: 5 / 4, use: 'older office monitors' },
  { label: '4:3', value: 4 / 3, use: 'older TVs and monitors, iPad' },
  { label: '3:2', value: 3 / 2, use: 'photos and some laptops' },
  { label: '16:10', value: 16 / 10, use: 'widescreen computer screens' },
  { label: '5:3', value: 5 / 3, use: 'some small screens' },
  { label: '16:9', value: 16 / 9, use: 'widescreen: HD, Full HD and 4K' },
  { label: '17:9', value: 256 / 135, use: 'DCI cinema 2K and 4K' },
  { label: '2:1', value: 2, use: 'some phones and streaming shows' },
  { label: '19.5:9', value: 19.5 / 9, use: 'modern phones' },
  { label: '20:9', value: 20 / 9, use: 'modern phones' },
  { label: '21:9', value: 64 / 27, use: 'ultrawide monitors and wide cinema' },
  { label: '32:9', value: 32 / 9, use: 'super ultrawide monitors' },
];

export interface Aspect {
  /** Simplified ratio, e.g. "16:9" or "683:384". */
  ratio: string;
  /** Width ÷ height. */
  decimal: number;
  orientation: 'Landscape' | 'Portrait' | 'Square';
  nearest: { label: string; use: string; exact: boolean; off: number };
}

/** Simplified aspect ratio and the nearest common one (turned round for portrait pictures). */
export function aspect(w: number, h: number): Aspect {
  const g = gcd(w, h);
  const portrait = h > w;
  const r = portrait ? h / w : w / h;
  let best = COMMON_RATIOS[0];
  for (const c of COMMON_RATIOS) if (Math.abs(Math.log(r / c.value)) < Math.abs(Math.log(r / best.value))) best = c;
  const off = r / best.value - 1;
  const label = portrait ? best.label.split(':').reverse().join(':') : best.label;
  return {
    ratio: `${w / g}:${h / g}`,
    decimal: w / h,
    orientation: w === h ? 'Square' : portrait ? 'Portrait' : 'Landscape',
    nearest: { label, use: best.use, exact: Math.abs(off) < 0.0005, off },
  };
}
