// Batch everyday-units: the unit table, number formatting, and the maths of every calculator,
// checked against hand-worked values and edge cases.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/everyday-units';
import { KINDS, KIND_ORDER, absoluteZero, aspect, convert, convertAll, factorLine, gcd, sci, short, sig } from '@/engines/more/lib/everyday-units';
import { bmi, bmiCategory, calorieTargets, clockTime, healthyRange, mifflin, parseDuration, riegel, splitCount, splits } from '@/engines/more/lib/everyday-units-health';

const run = (slug: string, opts: Options = {}): TextResult => {
  const e = TEXT_ENGINES[slug]();
  return e.run('', { ...defaultOptions(e), ...opts }) as TextResult;
};
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const NBSP = ' ';

describe('unit table', () => {
  it('uses exact defining factors', () => {
    expect(KINDS.length.units.find((u) => u.id === 'in')!.factor).toBe(0.0254);
    expect(KINDS.weight.units.find((u) => u.id === 'lb')!.factor).toBe(0.45359237);
    expect(KINDS.volume.units.find((u) => u.id === 'gal')!.factor).toBe(3.785411784);
    expect(KINDS.volume.units.find((u) => u.id === 'impgal')!.factor).toBe(4.54609);
  });

  it('has unique unit ids and working defaults in every kind', () => {
    for (const k of KIND_ORDER) {
      const ids = KINDS[k].units.map((u) => u.id);
      expect(new Set(ids).size, k).toBe(ids.length);
      expect(ids, k).toContain(KINDS[k].from);
      expect(ids, k).toContain(KINDS[k].to);
    }
  });

  it('converts lengths and areas', () => {
    expect(convert('length', 1, 'in', 'cm')).toBeCloseTo(2.54, 12);
    expect(convert('length', 1, 'mi', 'km')).toBeCloseTo(1.609344, 12);
    expect(sig(convert('length', 1, 'ft', 'in'))).toBe('12');
    expect(sig(convert('length', 1, 'm', 'ft'))).toBe('3.280839895');
    expect(sig(convert('length', 1, 'nmi', 'm'))).toBe('1,852');
    expect(convert('area', 1, 'ac', 'm2')).toBe(4046.8564224);
    expect(sig(convert('area', 1, 'ha', 'ac'))).toBe('2.471053815');
    expect(sig(convert('area', 1, 'mi2', 'ac'))).toBe('640');
    expect(sig(convert('area', 1, 'yd2', 'ft2'))).toBe('9');
  });

  it('keeps US and imperial volumes apart', () => {
    expect(convert('volume', 1, 'gal', 'l')).toBe(3.785411784);
    expect(convert('volume', 1, 'impgal', 'l')).toBe(4.54609);
    expect(sig(convert('volume', 1, 'impgal', 'gal'))).toBe('1.200949926');
    expect(sig(convert('volume', 1, 'gal', 'floz'))).toBe('128');
    expect(sig(convert('volume', 1, 'impgal', 'impfloz'))).toBe('160');
    expect(sig(convert('volume', 1, 'cup', 'tbsp'))).toBe('16');
    expect(sig(convert('volume', 1, 'tbsp', 'tsp'))).toBe('3');
    expect(sig(convert('volume', 1, 'ft3', 'l'))).toBe('28.31684659');
  });

  it('converts weights', () => {
    expect(convert('weight', 1, 'lb', 'g')).toBeCloseTo(453.59237, 10);
    expect(sig(convert('weight', 1, 'kg', 'lb'))).toBe('2.204622622');
    expect(sig(convert('weight', 1, 'st', 'lb'))).toBe('14');
    expect(sig(convert('weight', 1, 'lb', 'oz'))).toBe('16');
    expect(sig(convert('weight', 1, 'ton', 'lb'))).toBe('2,000');
    expect(sig(convert('weight', 1, 'lton', 'lb'))).toBe('2,240');
    expect(sig(convert('weight', 1, 'ozt', 'g'))).toBe('31.1034768');
  });

  it('converts temperatures with offsets, exactly at the fixed points', () => {
    expect(convert('temperature', 100, 'c', 'f')).toBe(212);
    expect(convert('temperature', -40, 'c', 'f')).toBe(-40);
    expect(convert('temperature', 32, 'f', 'c')).toBe(0);
    expect(convert('temperature', 0, 'c', 'k')).toBe(273.15);
    expect(convert('temperature', 0, 'c', 'r')).toBe(491.67);
    expect(convert('temperature', 300, 'k', 'c')).toBe(26.85);
    expect(convert('temperature', 0, 'r', 'k')).toBe(0);
    expect(convert('temperature', -459.67, 'f', 'k')).toBe(0);
    expect(Object.is(convert('temperature', -459.67, 'f', 'k'), -0)).toBe(false);
    expect(absoluteZero('c')).toBe(-273.15);
    expect(absoluteZero('f')).toBe(-459.67);
    expect(absoluteZero('k')).toBe(0);
    expect(absoluteZero('r')).toBe(0);
    expect(factorLine('temperature', 'c', 'f')).toBe('°F = °C × 9/5 + 32');
  });

  it('converts speeds, times, data sizes, pressures and energies', () => {
    expect(sig(convert('speed', 100, 'kmh', 'mph'))).toBe('62.13711922');
    expect(sig(convert('speed', 1, 'kn', 'kmh'))).toBe('1.852');
    expect(sig(convert('speed', 1, 'ms', 'kmh'))).toBe('3.6');
    expect(sig(convert('speed', 1, 'mach', 'kmh'))).toBe('1,225.0584');
    expect(sig(convert('time', 1, 'wk', 'h'))).toBe('168');
    expect(sig(convert('time', 1, 'yr', 'd'))).toBe('365.2425');
    expect(sig(convert('time', 12, 'mo', 'yr'))).toBe('1');
    expect(convert('data', 1, 'TiB', 'B')).toBe(1_099_511_627_776);
    expect(convert('data', 1, 'B', 'bit')).toBe(8);
    expect(sig(convert('data', 1, 'GB', 'GiB'))).toBe('0.9313225746');
    expect(sig(convert('data', 1, 'TB', 'GiB'))).toBe('931.3225746');
    expect(sig(convert('data', 1, 'MiB', 'kB'))).toBe('1,048.576');
    expect(sig(convert('pressure', 1, 'bar', 'psi'))).toBe('14.50377377');
    expect(sig(convert('pressure', 1, 'atm', 'torr'))).toBe('760');
    expect(sig(convert('pressure', 1, 'atm', 'bar'))).toBe('1.01325');
    expect(sig(convert('pressure', 1, 'inhg', 'mmhg'))).toBe('25.4');
    expect(sig(convert('energy', 1, 'kcal', 'kj'))).toBe('4.184');
    expect(sig(convert('energy', 1, 'kwh', 'mj'))).toBe('3.6');
    expect(sig(convert('energy', 1, 'btu', 'j'))).toBe('1,055.055853');
  });

  it('gives back the same value for the same unit, and zero for zero', () => {
    for (const k of KIND_ORDER) for (const x of convertAll(k, 0, KINDS[k].from)) if (k !== 'temperature') expect(x.value, `${k} ${x.unit.id}`).toBe(0);
    expect(convert('length', 7.25, 'ft', 'ft')).toBe(7.25);
    expect(Number.isNaN(convert('length', 1, 'm', 'parsec'))).toBe(true);
  });

  it('round-trips every unit through every other within floating-point error', () => {
    for (const k of KIND_ORDER) {
      for (const a of KINDS[k].units) for (const b of KINDS[k].units) {
        const back = convert(k, convert(k, 123.456, a.id, b.id), b.id, a.id);
        expect(back, `${k}: ${a.id} → ${b.id} → ${a.id}`).toBeCloseTo(123.456, 6);
      }
    }
  });
});

describe('number formatting', () => {
  it('shows significant digits without floating-point crumbs', () => {
    expect(sig(0)).toBe('0');
    expect(sig(12.000000000000002)).toBe('12');
    expect(sig(0.1 + 0.2)).toBe('0.3');
    expect(sig(1_609_344)).toBe('1,609,344');
    expect(sig(-40)).toBe('-40');
    expect(sig(Infinity)).toBe('—');
    expect(sig(NaN)).toBe('—');
  });

  it('uses powers of ten for very large and very small values', () => {
    expect(sig(6.213711922373339e-7)).toBe(`6.213711922 ×${NBSP}10⁻⁷`);
    expect(sig(8e27)).toBe(`8 ×${NBSP}10²⁷`);
    expect(sci(1.602176634e-19, 4)).toBe(`1.602 ×${NBSP}10⁻¹⁹`);
  });

  it('keeps headline numbers short enough for a result card', () => {
    expect(short(3.280839895013123)).toBe('3.28084');
    expect(short(0.6213711922373339)).toBe('0.621371');
    expect(short(0.0012345678)).toBe('0.001235');
    expect(short(1_609_344)).toBe('1,609,344');
    expect(short(16_093_440)).toBe('16.0934 million');
    expect(short(1_099_511_627_776)).toBe('1.09951 trillion');
    expect(short(1.5e-5)).toBe(`1.5 ×${NBSP}10⁻⁵`);
    expect(short(0)).toBe('0');
    expect(short(-273.15)).toBe('-273.15');
  });

  it('never makes a headline wider than a phone card (about 8 digits)', () => {
    // 100 km/h in Mach: 0.0816288 did not fit; five significant digits do.
    expect(short(0.08162876153)).toBe('0.081629');
    expect(short(0.0009)).toBe(`9 ×${NBSP}10⁻⁴`);
    expect(short(0.00012)).toBe(`1.2 ×${NBSP}10⁻⁴`);
    expect(short(0.0999999)).toBe('0.1');
    // Rounding up to the next scale reads "1 billion", not "1,000 million".
    expect(short(999_999_999)).toBe('1 billion');
    expect(short(999_999_999_999_999)).toBe(`1 ×${NBSP}10¹⁵`);
    // Negative millions (temperatures) would be too wide written out.
    expect(short(-1_234_567)).toBe('-1.23457 million');
    expect(short(-123_456.7)).toBe('-123,457');
    const digits = (t: string) => t.split(' ')[0].replace(/[^0-9]/g, '').length;
    for (let e = -3; e < 15; e += 0.37) {
      for (const sign of [1, -1]) {
        const t = short(sign * 1.23456789 * 10 ** e);
        expect(digits(t), t).toBeLessThanOrEqual(7);
      }
    }
  });
});

describe('converter engines', () => {
  it('shows the target as the headline and every unit as a row', () => {
    const r = run('length-converter', { value: 1, from: 'mi', to: 'km' });
    expect(r.stats).toEqual([['Kilometres (km)', '1.60934']]);
    expect(r.rows).toHaveLength(KINDS.length.units.length + 1);
    expect(row(r, 'Feet (ft)')).toBe('5,280');
    expect(row(r, 'Conversion')).toBe('1 mi = 1.609344 km');
  });

  it('refuses temperatures below absolute zero', () => {
    expect(run('temperature-converter', { value: -300, from: 'c', to: 'f' }).message?.tone).toBe('danger');
    expect(run('temperature-converter', { value: -10, from: 'k', to: 'c' }).message?.tone).toBe('danger');
    const r = run('temperature-converter', { value: -273.15, from: 'c', to: 'k' });
    expect(r.message).toBeUndefined();
    expect(stat(r, 'Kelvin (K)')).toBe('0');
  });

  it('explains decimal and binary data sizes, and approximate Mach', () => {
    const d = run('data-size-converter');
    expect(d.message?.title).toMatch(/decimal and binary/i);
    expect(stat(d, 'Gibibytes (GiB)')).toBe('0.931323');
    expect(row(d, 'Gigabytes (GB, decimal)')).toBe('1');
    expect(row(d, 'Gibibytes (GiB, binary)')).toBe('0.9313225746');
    expect(run('speed-converter').message).toBeUndefined();
    const m = run('speed-converter', { value: 1, from: 'mach', to: 'kmh' });
    expect(m.message?.title).toBe('Mach is approximate');
    expect(row(m, 'Mach (sea level, approx.)')).toBe('1');
  });

  it('Unit Converter follows the chosen unit type', () => {
    expect(run('unit-converter').stats).toEqual([['Feet (ft)', '3.28084']]);
    expect(run('unit-converter', { kind: 'weight', value: 10, from_weight: 'kg', to_weight: 'lb' }).stats).toEqual([['Pounds (lb)', '22.0462']]);
    expect(run('unit-converter', { kind: 'temperature', temp: 100 }).stats).toEqual([['Fahrenheit (°F)', '212']]);
    expect(run('unit-converter', { kind: 'energy', value: 1, from_energy: 'kwh', to_energy: 'j' }).stats).toEqual([['Joules (J)', '3,600,000']]);
    expect(run('unit-converter', { kind: 'time', value: 1, from_time: 'yr', to_time: 'd' }).message?.title).toMatch(/averages/);
    expect(run('unit-converter', { kind: 'nonsense' }).stats).toEqual([['Feet (ft)', '3.28084']]);
  });

  it('handles very large inputs without NaN or Infinity', () => {
    const r = run('data-size-converter', { value: 1e15, from: 'TB', to: 'bit' });
    expect(stat(r, 'Bits (bit)')).toBe(`8 ×${NBSP}10²⁷`);
    for (const [, v] of r.rows!) expect(v).not.toMatch(/NaN|Infinity|—/);
  });
});

describe('resolution', () => {
  it('works out megapixels, ratio and pixel density for a 24-inch Full HD screen', () => {
    const r = run('resolution-calculator', { w: 1920, h: 1080, diag: 24 });
    expect(r.stats).toEqual([['Megapixels', '2.07'], ['Aspect ratio', '16:9'], ['Pixel density', '92 PPI']]);
    expect(row(r, 'Total pixels')).toBe('2,073,600');
    expect(row(r, 'Common name')).toBe('16:9, widescreen: HD, Full HD and 4K');
    expect(row(r, 'Pixels per inch')).toBe('91.79 PPI');
    expect(row(r, 'Width')).toBe('20.92 in (53.13 cm)');
    expect(row(r, 'Height')).toBe('11.77 in (29.89 cm)');
  });

  it('names the nearest common ratio, also for portrait and odd sizes', () => {
    expect(gcd(3440, 1440)).toBe(80);
    const uw = aspect(3440, 1440);
    expect(uw.ratio).toBe('43:18');
    expect(uw.nearest.label).toBe('21:9');
    expect(uw.nearest.exact).toBe(false);
    expect(aspect(1080, 1920)).toMatchObject({ ratio: '9:16', orientation: 'Portrait', nearest: { label: '9:16', exact: true } });
    expect(aspect(4000, 3000).ratio).toBe('4:3');
    expect(aspect(500, 500).orientation).toBe('Square');
    const odd = run('resolution-calculator', { w: 1366, h: 768, diag: 0 });
    expect(stat(odd, 'Aspect ratio')).toBe('1.78:1');
    expect(row(odd, 'Aspect ratio')).toBe('683:384');
    expect(stat(odd, 'Pixel density')).toBeUndefined();
    expect(odd.message?.tone).toBe('info');
    expect(row(run('resolution-calculator', { w: 3440, h: 1440 }), 'Nearest common ratio')).toBe('21:9, ultrawide monitors and wide cinema (not exact, 0.8% off)');
  });

  it('does not give a misleading common name to a ratio far from any', () => {
    const banner = run('resolution-calculator', { w: 1000, h: 100, diag: 0 });
    expect(stat(banner, 'Aspect ratio')).toBe('10:1');
    expect(row(banner, 'Nearest common ratio')).toBe('None is close. The nearest is 32:9, 181.3% off.');
    expect(stat(run('resolution-calculator', { w: 100_000, h: 7, diag: 0 }), 'Aspect ratio')).toBe('14,286:1');
  });

  it('refuses zero and fractional pixels', () => {
    expect(run('resolution-calculator', { w: 0 }).message?.tone).toBe('danger');
    expect(run('resolution-calculator', { h: 10.5 }).message?.tone).toBe('danger');
    expect(stat(run('resolution-calculator', { w: 1, h: 1, diag: 0 }), 'Megapixels')).toBe('0.000001');
  });
});

describe('BMI', () => {
  it('matches hand-worked values', () => {
    expect(bmi(70, 1.75)).toBeCloseTo(22.857, 3);
    const [lo, hi] = healthyRange(1.75);
    expect(lo).toBeCloseTo(56.65625, 6);
    expect(hi).toBeCloseTo(76.25625, 6);
  });

  it('uses WHO adult categories on the rounded BMI', () => {
    expect(bmiCategory(15.9).detail).toMatch(/Severe/);
    expect(bmiCategory(16.5).detail).toMatch(/Moderate/);
    expect(bmiCategory(18.44).name).toBe('Underweight');
    expect(bmiCategory(18.45).name).toBe('Normal weight');
    expect(bmiCategory(24.94).name).toBe('Normal weight');
    expect(bmiCategory(24.95).name).toBe('Overweight');
    expect(bmiCategory(30).name).toBe('Obesity class I');
    expect(bmiCategory(35).name).toBe('Obesity class II');
    expect(bmiCategory(40).name).toBe('Obesity class III');
  });

  it('works in metric and US units, with the adult note', () => {
    const m = run('bmi-calculator', { units: 'metric', cm: 175, kg: 70 });
    expect(m.stats).toEqual([['BMI', '22.9'], ['Category', 'Normal weight'], ['Healthy weight', '56.7 to 76.3 kg']]);
    expect(m.message?.text).toMatch(/does not tell muscle from fat/);
    const us = run('bmi-calculator', { units: 'us', ft: 5, in: 9, lb: 154 });
    expect(stat(us, 'BMI')).toBe('22.7');
    expect(stat(us, 'Healthy weight')).toBe('125 to 169 lb');
    expect(row(us, 'Height')).toBe('5 ft 9 in (175.3 cm)');
  });

  it('says how far it is to the healthy range', () => {
    expect(row(run('bmi-calculator', { cm: 175, kg: 50 }), 'To reach the healthy range')).toBe('Gain 6.7 kg');
    expect(row(run('bmi-calculator', { cm: 175, kg: 90 }), 'To reach the healthy range')).toBe('Lose 13.7 kg');
    expect(row(run('bmi-calculator', { cm: 175, kg: 70 }), 'To reach the healthy range')).toMatch(/^None/);
  });

  it('refuses missing or impossible measurements', () => {
    expect(run('bmi-calculator', { cm: 0 }).message).toMatchObject({ tone: 'danger', title: 'Enter your height' });
    expect(run('bmi-calculator', { kg: 0 }).message).toMatchObject({ tone: 'danger', title: 'Enter your weight' });
    expect(run('bmi-calculator', { cm: 30 }).message?.tone).toBe('danger');
    expect(run('bmi-calculator', { kg: 690 }).message?.tone).toBe('danger');
    expect(run('bmi-calculator', { units: 'us', ft: 0, in: 0 }).message?.title).toBe('Enter your height');
  });
});

describe('calories', () => {
  it('uses the Mifflin–St Jeor formula', () => {
    expect(mifflin('male', 80, 180, 30)).toBe(1780);
    expect(mifflin('female', 60, 165, 25)).toBe(1345.25);
    expect(calorieTargets(2000)).toEqual({ maintenance: 2000, mildLoss: 1750, loss: 1500, mildGain: 2250, gain: 2500 });
  });

  it('shows maintenance and targets for a moderately active man', () => {
    const r = run('calorie-calculator', { sex: 'male', age: 30, cm: 180, kg: 80, activity: 'moderate' });
    expect(r.stats).toEqual([['Maintenance', '2,759 kcal'], ['Mild weight loss', '2,509 kcal'], ['Weight loss', '2,259 kcal'], ['BMR', '1,780 kcal']]);
    expect(row(r, 'Weight gain (about 0.5 kg a week)')).toBe('3,259 kcal');
    expect(row(r, 'Maintenance in kilojoules')).toBe('11,544 kJ');
    expect(r.message).toMatchObject({ tone: 'info', title: 'Estimates, not medical advice' });
    const lines = r.output!.split('\n');
    expect(lines[0]).toBe('Activity\tFactor\tMaintenance\tMild loss\tLoss\tMild gain\tGain');
    expect(lines[3]).toBe('Moderate\t1.55\t2759\t2509\t2259\t3009\t3259');
    expect(r.outputName).toBe('calorie-targets.tsv');
  });

  it('warns when a loss target is very low, and uses pounds in US units', () => {
    const r = run('calorie-calculator', { sex: 'female', age: 25, cm: 165, kg: 60, activity: 'sedentary' });
    expect(stat(r, 'BMR')).toBe('1,345 kcal');
    expect(stat(r, 'Maintenance')).toBe('1,614 kcal');
    expect(r.message?.tone).toBe('warning');
    const us = run('calorie-calculator', { units: 'us', ft: 5, in: 11, lb: 176 });
    expect(us.rows!.some(([k]) => k === 'Weight loss (about 1 lb a week)')).toBe(true);
  });

  it('refuses heights and weights that give no sensible resting burn', () => {
    // 10 kg, 50 cm, 100 years, female: 100 + 312.5 - 500 - 161 = -248.5 kcal, which must not be shown.
    const r = run('calorie-calculator', { sex: 'female', age: 100, cm: 50, kg: 10 });
    expect(r.message).toMatchObject({ tone: 'danger', title: 'Check your height, weight and age' });
    expect(r.stats).toBeUndefined();
    // A small older woman still gets a result: 35 kg, 145 cm, 85 years → 350 + 906.25 - 425 - 161 = 670.25.
    expect(stat(run('calorie-calculator', { sex: 'female', age: 85, cm: 145, kg: 35, activity: 'sedentary' }), 'BMR')).toBe('670 kcal');
  });

  it('lists every activity level in the table, lined up', () => {
    const lines = run('calorie-calculator').output!.split('\n');
    expect(lines.map((l) => l.split('\t')[0])).toEqual(['Activity', 'Sedentary', 'Lightly active', 'Moderate', 'Very active', 'Extra active']);
    // Every first cell is 8 to 15 characters, so the next column starts at the same tab stop.
    for (const l of lines) expect(l.split('\t')[0].length).toBeGreaterThanOrEqual(8);
  });

  it('refuses ages the formula is not made for', () => {
    expect(run('calorie-calculator', { age: 0 }).message?.title).toBe('Enter your age');
    expect(run('calorie-calculator', { age: 12 }).message?.tone).toBe('danger');
    expect(run('calorie-calculator', { age: 101 }).message?.tone).toBe('danger');
  });
});

describe('running pace', () => {
  it('reads and writes times', () => {
    expect(parseDuration('50:00')).toBe(3000);
    expect(parseDuration('1:05:30')).toBe(3930);
    expect(parseDuration('5')).toBe(300);
    expect(parseDuration('4.5')).toBe(270);
    expect(parseDuration(' 0:30 ')).toBe(30);
    for (const bad of ['', 'abc', '5:75', '1:2:3:4', ':30', '-5:00']) expect(parseDuration(bad), bad).toBeNull();
    expect(clockTime(0)).toBe('0:00');
    expect(clockTime(59.6)).toBe('1:00');
    expect(clockTime(3599.5)).toBe('1:00:00');
    expect(clockTime(3930)).toBe('1:05:30');
  });

  it('predicts race times with the Riegel formula', () => {
    expect(riegel(3000, 10, 10)).toBe(3000);
    expect(clockTime(riegel(3000, 10, 5))).toBe('23:59');
    expect(clockTime(riegel(3000, 10, 21.0975))).toBe('1:50:19');
    expect(clockTime(riegel(3000, 10, 42.195))).toBe('3:50:01');
  });

  it('makes even splits with a last part split', () => {
    expect(splits(3, 300)).toEqual([{ at: 1, split: 300, elapsed: 300 }, { at: 2, split: 300, elapsed: 600 }, { at: 3, split: 300, elapsed: 900 }]);
    const half = splits(21.0975, 300);
    expect(half).toHaveLength(22);
    expect(half[21].split).toBeCloseTo(29.25, 6);
    expect(half[21].elapsed).toBeCloseTo(6329.25, 6);
  });

  it('stops making splits past 1,000, so a huge distance cannot freeze the page', () => {
    expect(splitCount(10)).toBe(10);
    expect(splitCount(21.0975)).toBe(22);
    expect(splits(1000, 300)).toHaveLength(1000);
    expect(splits(1000.5, 300)).toEqual([]);
    expect(splits(1e12, 300)).toEqual([]);
    expect(splits(0, 300)).toEqual([]);
    const started = Date.now();
    const r = run('running-pace-calculator', { find: 'distance', time: '99999999', pace: '0:01' });
    expect(Date.now() - started).toBeLessThan(500);
    expect(stat(r, 'Distance')).toBe('6 billion km');
    expect(stat(r, 'Time')).toBe('1,666,666 h 39 min');
    expect(row(r, 'Time')).toBe('1666666:39:00');
    expect(r.output).toBeUndefined();
    expect(r.message?.text).toMatch(/Splits are listed for distances up to 1,000 km/);
  });

  it('finds the pace from a distance and a time', () => {
    const r = run('running-pace-calculator', { find: 'pace', race: '10k', time: '50:00' });
    expect(r.stats).toEqual([['Pace', '5:00 /km'], ['Time', '50:00'], ['Distance', '10 km'], ['Speed', '12 km/h']]);
    expect(row(r, 'Pace per mile')).toBe('8:03');
    expect(row(r, 'Marathon, Riegel estimate')).toBe('3:50:01');
    expect(r.output!.split('\n')).toHaveLength(11);
    expect(r.output!.split('\n')[0]).toBe('Split\tKm\tTime\tElapsed');
    expect(r.output!.split('\n')[10]).toBe('10\t10\t5:00\t50:00');
    expect(r.message?.text).toMatch(/Splits assume an even pace/);
  });

  it('finds the time or the distance, in km or miles', () => {
    expect(stat(run('running-pace-calculator', { find: 'time', race: 'half', pace: '5:00' }), 'Time')).toBe('1:45:29');
    expect(stat(run('running-pace-calculator', { find: 'distance', time: '1:00:00', pace: '5:00' }), 'Distance')).toBe('12 km');
    const mi = run('running-pace-calculator', { find: 'pace', unit: 'mi', race: 'custom', distmi: 3.1, time: '25:00' });
    expect(stat(mi, 'Pace')).toBe('8:04 /mi');
    expect(stat(mi, 'Speed')).toBe('7.4 mph');
    expect(stat(run('running-pace-calculator', { find: 'time', unit: 'mi', race: 'marathon', pacemi: '9:00 /mi' }), 'Time')).toBe('3:55:58');
  });

  it('refuses times, paces and distances that make no sense', () => {
    expect(run('running-pace-calculator', { time: 'soon' }).message).toMatchObject({ tone: 'danger', title: 'Check the time' });
    expect(run('running-pace-calculator', { time: '0:00' }).message?.tone).toBe('danger');
    expect(run('running-pace-calculator', { find: 'time', pace: '0' }).message?.tone).toBe('danger');
    expect(run('running-pace-calculator', { race: 'custom', dist: 0 }).message?.title).toBe('Enter a distance');
  });
});
