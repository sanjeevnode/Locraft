// Batch everyday-math: the maths against hand-checked values, the calculator's parser, and every engine end to end.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES, ascii, fitsBox } from '@/engines/more/everyday-math';
import {
  bgcd, bigSci, blcm, divisors, factorial, factorize, formatFactors, fracAdd, fracDecimal, fracDiv, fracMul, fracSub, fracText, fromRoman,
  fromScaled, group, hexOf, hslToRgb, isPrime, isqrt, mixedText, modes, nextPrime, ordinal, parseFraction, parseIntegers, parseNumbers,
  percentileRank, polyText, prevPrime, quantile, quartiles, repeatingDecimal, rgbToHsl, show, solveQuadratic, sum, summarize, sup, toRoman,
  toScaled, trailingZeros, type Frac,
} from '@/engines/more/lib/everyday-math';
import { CalcError, evaluate, formatResult, nCr, nPr, plainNumber, tokenize } from '@/engines/more/lib/everyday-math-expr';
import { FIRST_NAMES, LAST_NAMES } from '@/engines/more/lib/everyday-math-names';

const M = '−';
function run(slug: string, input = '', opts: Options = {}): TextResult {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts }) as TextResult;
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const F = (s: string) => parseFraction(s) as Frac;

describe('showing numbers', () => {
  it('groups digits, trims floating-point dust and never shows -0, NaN or Infinity', () => {
    expect(show(1234.5)).toBe('1,234.5');
    expect(show(0.1 + 0.2)).toBe('0.3');
    expect(show(2 / 3)).toBe('0.6666666667');
    expect(show(-0)).toBe('0');
    expect(show(-1e-13)).toBe(`-1 × 10${sup(-13)}`);
    expect(show(1.5e21)).toBe('1.5 × 10²¹');
    expect(show(NaN)).toBe('—');
    expect(show(Infinity)).toBe('—');
    expect(show(123456789012345)).toBe('123,456,789,012,345');
  });
  it('writes superscripts, groups, ordinals and big mantissas', () => {
    expect(sup(-12)).toBe('⁻¹²');
    expect(group('-1234567')).toBe('-1,234,567');
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 2.5].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '2.5th']);
    expect(bigSci('123456789', 4)).toEqual({ mant: '1.235', exp: 8 });
    expect(bigSci('99999999', 4)).toEqual({ mant: '1', exp: 8 });
  });
  it('knows what fits a headline box', () => {
    expect(fitsBox('1,234')).toBe(true);
    expect(fitsBox('3,628,800')).toBe(true);
    expect(fitsBox('-0.3333333333')).toBe(false);
    expect(fitsBox('1.5 × 10²¹')).toBe(true);
    expect(fitsBox('MMMDCCCLXXXVIII')).toBe(false);
  });
});

describe('reading numbers', () => {
  it('splits lists on commas, spaces and new lines and reports what is not a number', () => {
    expect(parseNumbers('1, 2;3\n4\t-5.5 .5 1e3 −2 abc 1,5')).toEqual({ nums: [1, 2, 3, 4, -5.5, 0.5, 1000, -2, 1, 5], bad: ['abc'] });
    expect(parseNumbers('Infinity NaN 0x10').bad).toEqual(['Infinity', 'NaN', '0x10']);
    expect(parseIntegers('48 -180 +7 1.5 99999999999999999999999')).toEqual({ nums: [48n, -180n, 7n, 99999999999999999999999n], bad: ['1.5'] });
  });
  it('turns decimals into exact scaled integers and back', () => {
    expect(toScaled(12.5)).toEqual({ v: 125n, s: 1 });
    expect(toScaled(-0.001)).toEqual({ v: -1n, s: 3 });
    expect(toScaled(1e21)).toEqual({ v: 10n ** 21n, s: 0 });
    expect(toScaled(1.5e-7)).toEqual({ v: 15n, s: 8 });
    expect(fromScaled(125n, 1)).toBe('12.5');
    expect(fromScaled(-5n, 3)).toBe('-0.005');
    expect(fromScaled(100n, 2)).toBe('1');
  });
});

describe('statistics', () => {
  it('sums without floating-point drift', () => {
    expect(sum(Array(10).fill(0.1))).toBe(1);
    expect(sum([1e16, 1, -1e16])).toBe(1);
  });
  it('matches the textbook example 2, 4, 4, 4, 5, 5, 7, 9', () => {
    const x = summarize([2, 4, 4, 4, 5, 5, 7, 9]);
    expect(x.mean).toBe(5);
    expect(x.median).toBe(4.5);
    expect(x.popSd).toBe(2);
    expect(x.popVar).toBe(4);
    expect(x.sampleVar).toBeCloseTo(32 / 7, 12);
    expect(x.sampleSd).toBeCloseTo(2.1380899353, 9);
  });
  it('finds modes, or none when every value appears once', () => {
    expect(modes([1, 2, 2, 3, 3])).toEqual({ values: [2, 3], count: 2 });
    expect(modes([1, 2, 3]).values).toEqual([]);
  });
  it('works out quantiles three ways (checked against Excel)', () => {
    const s = [4, 8, 8, 11, 15, 16, 19, 23, 27, 42];
    expect(quartiles(s, 'inc')).toEqual([8.75, 22]);
    expect(quartiles(s, 'exc')).toEqual([8, 24]);
    expect(quartiles(s, 'halves')).toEqual([8, 23]);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0)).toBe(1);
    expect(quantile([1, 2, 3, 4], 1)).toBe(4);
    expect(quantile([1, 2], 0.25, 'exc')).toBeNaN();
    expect(percentileRank([1, 2, 3, 4], 3)).toEqual({ rank: 62.5, below: 2, equal: 1 });
  });
});

describe('whole numbers', () => {
  it('finds GCD and LCM, with 0 handled', () => {
    expect(bgcd(48n, 180n)).toBe(12n);
    expect(bgcd(-48n, 180n)).toBe(12n);
    expect(bgcd(0n, 0n)).toBe(0n);
    expect(blcm(4n, 6n)).toBe(12n);
    expect(blcm(0n, 6n)).toBe(0n);
  });
  it('takes exact integer square roots, even of huge numbers', () => {
    expect(isqrt(0n)).toBe(0n);
    expect(isqrt(15n)).toBe(3n);
    expect(isqrt(16n)).toBe(4n);
    const big = 10n ** 200n + 12345n;
    expect(isqrt(big * big)).toBe(big);
    expect(isqrt(big * big - 1n)).toBe(big - 1n);
  });
  it('tests primes exactly, including the traps for weaker tests', () => {
    for (const p of [2n, 3n, 5n, 97n, 7919n, 2147483647n, 2305843009213693951n, 18446744073709551557n]) expect(isPrime(p), String(p)).toBe(true);
    // 561 is a Carmichael number; 3215031751 and 3825123056546413051 fool Miller–Rabin with the first few bases.
    for (const c of [0n, 1n, 4n, 91n, 561n, 3215031751n, 3825123056546413051n, 18446744073709551615n]) expect(isPrime(c), String(c)).toBe(false);
    expect(nextPrime(97n)).toBe(101n);
    expect(nextPrime(1n)).toBe(2n);
    expect(nextPrime(2n)).toBe(3n);
    expect(prevPrime(97n)).toBe(89n);
    expect(prevPrime(3n)).toBe(2n);
    expect(prevPrime(2n)).toBeNull();
    expect(nextPrime(18446744073709551557n)).toBe(18446744073709551629n);
  });
  it('factorizes, including 2⁶⁴ − 1 and a product of two large primes', () => {
    expect(formatFactors(factorize(360n))).toBe('2³ × 3² × 5');
    expect(formatFactors(factorize(18446744073709551615n))).toBe('3 × 5 × 17 × 257 × 641 × 65537 × 6700417');
    const f = factorize(1000000007n * 998244353n);
    expect(f.primes).toEqual([[998244353n, 1], [1000000007n, 1]]);
    expect(f.rest).toBe(1n);
    expect(formatFactors(factorize(1018081n))).toBe('1009²');
    expect(divisors(factorize(12n))).toEqual([1n, 2n, 3n, 4n, 6n, 12n]);
  });
  it('computes factorials exactly, with digit counts and trailing zeros', () => {
    expect(factorial(0)).toBe(1n);
    expect(factorial(5)).toBe(120n);
    expect(factorial(20)).toBe(2432902008176640000n);
    expect(factorial(100).toString().length).toBe(158);
    expect(trailingZeros(100)).toBe(24);
    const big = factorial(5000).toString();
    expect(big.length).toBe(16326);
    expect(trailingZeros(5000)).toBe(1249);
    expect(big.endsWith('0'.repeat(1249)) && !big.endsWith('0'.repeat(1250))).toBe(true);
  });
});

describe('fractions', () => {
  it('reads fractions, mixed numbers, whole numbers and decimals exactly', () => {
    expect(F('3/4')).toEqual({ n: 3n, d: 4n });
    expect(F('6/8')).toEqual({ n: 3n, d: 4n });
    expect(F('1 1/2')).toEqual({ n: 3n, d: 2n });
    expect(F('-1 1/2')).toEqual({ n: -3n, d: 2n });
    expect(F('3/-4')).toEqual({ n: -3n, d: 4n });
    expect(F(' 2 / 3 ')).toEqual({ n: 2n, d: 3n });
    expect(F('0.75')).toEqual({ n: 3n, d: 4n });
    expect(F('-.5')).toEqual({ n: -1n, d: 2n });
    expect(F('5')).toEqual({ n: 5n, d: 1n });
    expect(parseFraction('1/0')).toBe('A denominator cannot be 0.');
    expect(typeof parseFraction('abc')).toBe('string');
    expect(typeof parseFraction('1'.repeat(31))).toBe('string');
  });
  it('adds, subtracts, multiplies and divides in lowest terms', () => {
    expect(fracText(fracAdd(F('1/2'), F('1/3')))).toBe('5/6');
    expect(fracText(fracSub(F('1/2'), F('3/4')))).toBe('-1/4');
    expect(fracText(fracMul(F('2/3'), F('3/4')))).toBe('1/2');
    expect(fracText(fracDiv(F('1/2'), F('-1/4')))).toBe('-2');
    expect(mixedText(F('7/3'))).toBe('2 1/3');
    expect(mixedText(F('-7/3'))).toBe('-2 1/3');
    expect(mixedText(F('2/3'))).toBe('2/3');
  });
  it('writes decimals exactly, with repeating digits found', () => {
    expect(fracDecimal(F('2/3'), 6)).toBe('0.666667');
    expect(fracDecimal(F('-1/8'), 2)).toBe('-0.13');
    expect(fracDecimal(F('-1/1000'), 2)).toBe('0');
    expect(repeatingDecimal(F('1/3')).text).toBe('0.(3)');
    expect(repeatingDecimal(F('1/6')).text).toBe('0.1(6)');
    expect(repeatingDecimal(F('22/7')).text).toBe('3.(142857)');
    expect(repeatingDecimal(F('-1/4'))).toEqual({ text: '-0.25', repeats: false, cut: false });
    expect(repeatingDecimal(F('1/97')).cut).toBe(true); // a 96-digit cycle
  });
});

describe('Roman numerals', () => {
  it('converts both ways and spots non-standard forms', () => {
    expect(toRoman(1994)).toBe('MCMXCIV');
    expect(toRoman(3999)).toBe('MMMCMXCIX');
    expect(fromRoman('mmxxvi')).toEqual({ value: 2026, standard: 'MMXXVI', valid: true });
    expect(fromRoman('IIII')).toEqual({ value: 4, standard: 'IV', valid: false });
    expect(fromRoman('IM')?.valid).toBe(false);
    expect(fromRoman('ABC')).toBeNull();
    for (let n = 1; n <= 3999; n++) expect(fromRoman(toRoman(n))?.value).toBe(n);
  });
});

describe('quadratics', () => {
  it('solves rational roots and factors them', () => {
    const q = solveQuadratic(1, -3, 2);
    expect(q).toMatchObject({ disc: 1, kind: 'two', roots: [1, 2], vertex: [1.5, -0.25], exact: '1 and 2', factored: `(x ${M} 1)(x ${M} 2)` });
    expect(solveQuadratic(2, -6, 4).factored).toBe(`2(x ${M} 1)(x ${M} 2)`);
    expect(solveQuadratic(2, 1, -1)).toMatchObject({ roots: [-1, 0.5], exact: `${M}1 and 1/2`, factored: `(x + 1)(2x ${M} 1)` });
    expect(solveQuadratic(-1, 0, 4).factored).toBe(`${M}(x + 2)(x ${M} 2)`);
    expect(solveQuadratic(1, -5, 0).factored).toBe(`x(x ${M} 5)`);
    expect(solveQuadratic(0.5, -1.5, 1)).toMatchObject({ roots: [1, 2], factored: `0.5(x ${M} 1)(x ${M} 2)` });
  });
  it('solves a repeated root', () => {
    expect(solveQuadratic(1, 2, 1)).toMatchObject({ disc: 0, kind: 'one', roots: [-1], factored: '(x + 1)²' });
    expect(solveQuadratic(0.1, 0.2, 0.1).kind).toBe('one'); // exact, despite 0.2² − 4 × 0.1 × 0.1 ≠ 0 in floating point
  });
  it('gives irrational and complex roots in exact form', () => {
    const q = solveQuadratic(1, -2, -1);
    expect(q.exact).toBe('1 ± √2');
    expect(q.roots[0]).toBeCloseTo(1 - Math.SQRT2, 12);
    expect(solveQuadratic(1, 0, 1)).toMatchObject({ kind: 'complex', complex: { re: 0, im: 1 }, exact: '±i' });
    expect(solveQuadratic(3, 2, 5)).toMatchObject({ disc: -56, exact: `(${M}1 ± i√14)/3` });
    expect(solveQuadratic(1, -3, 1).exact).toBe('(3 ± √5)/2');
  });
  it('keeps both roots accurate when b² is far bigger than 4ac', () => {
    const q = solveQuadratic(1, -1e8, 1);
    expect(q.roots[0]).toBeCloseTo(1e-8, 20);
    expect(q.roots[1]).toBeCloseTo(1e8, 0);
  });
  it('writes the equation tidily', () => {
    expect(polyText(1, -3, 2)).toBe(`x² ${M} 3x + 2`);
    expect(polyText(-1, 0, 0)).toBe(`${M}x²`);
    expect(polyText(2.5, 1, -0.5)).toBe(`2.5x² + x ${M} 0.5`);
  });
});

describe('colours', () => {
  it('converts between HSL, RGB and HEX', () => {
    expect(hslToRgb(0, 100, 50)).toEqual([255, 0, 0]);
    expect(hslToRgb(120, 100, 25)).toEqual([0, 128, 0]);
    expect(rgbToHsl([102, 51, 153])).toEqual([270, 50, 40]);
    expect(hexOf([102, 51, 153])).toBe('#663399');
  });
});

describe('the scientific calculator parser', () => {
  const ev = (s: string, angle: 'deg' | 'rad' = 'deg', ans = 0) => evaluate(s, { angle, ans });
  it('follows the usual order of operations', () => {
    expect(ev('2+3×4')).toBe(14);
    expect(ev('2*3-4/2')).toBe(4);
    expect(ev('(2+3)×4')).toBe(20);
    expect(ev('2^3^2')).toBe(512);
    expect(ev(`${M}2^2`)).toBe(-4);
    expect(ev('2^-1')).toBe(0.5);
    expect(ev('10−4−3')).toBe(3);
    expect(ev('12÷4÷3')).toBe(1);
  });
  it('multiplies by juxtaposition, more tightly than ÷', () => {
    expect(ev('2(3+4)')).toBe(14);
    expect(ev('(1+2)(3+4)')).toBe(21);
    expect(ev('2π')).toBeCloseTo(2 * Math.PI, 12);
    expect(ev('1÷2π')).toBeCloseTo(1 / (2 * Math.PI), 12);
    expect(ev('3√16')).toBe(12);
  });
  it('handles percent like a desk calculator', () => {
    expect(ev('50%')).toBe(0.5);
    expect(ev('200+10%')).toBe(220);
    expect(ev('200−10%')).toBe(180);
    expect(ev('200×10%')).toBe(20);
    // Percentages added to percentages stay percentages; added to a number, they are a share of it.
    expect(ev('50%+50%')).toBe(1);
    expect(ev('10%+20%+30%')).toBeCloseTo(0.6, 12);
    expect(ev('75%−25%')).toBe(0.5);
    expect(ev('200+10%+10%')).toBeCloseTo(242, 10);
  });
  it('has powers, roots, factorials, nCr and nPr', () => {
    expect(ev('4²')).toBe(16);
    expect(ev('2³')).toBe(8);
    expect(ev('4⁻¹')).toBe(0.25);
    expect(ev('√(16)+9')).toBe(13);
    expect(ev('sqrt(2)^2')).toBeCloseTo(2, 12);
    expect(ev('5!')).toBe(120);
    expect(ev('0!')).toBe(1);
    expect(ev('5 nCr 2')).toBe(10);
    expect(ev('nCr(52, 5)')).toBe(2598960);
    expect(ev('5 nPr 2')).toBe(20);
    expect(nCr(1000, 500)).toBeCloseTo(2.7028824094543656e299, -285);
    expect(nPr(10, 0)).toBe(1);
    // Huge counts stop as soon as they are too large, instead of looping a billion times.
    const t0 = Date.now();
    expect(() => ev('1000000000 nPr 1000000000')).toThrow('too large');
    expect(() => ev('1000000000 nCr 500000000')).toThrow('too large');
    expect(Date.now() - t0).toBeLessThan(500);
    expect(ev('(−8)^(1/3)')).toBeCloseTo(-2, 12);
    expect(ev('(−8)^(2/3)')).toBeCloseTo(4, 12);
    expect(ev('2e')).toBeCloseTo(2 * Math.E, 12);
    // e is always Euler's number, as on the keypad: 2, e, +, 1 is 2e + 1, not 2 × 10¹.
    expect(ev('2e+1')).toBeCloseTo(2 * Math.E + 1, 12);
    expect(ev('2e-1')).toBeCloseTo(2 * Math.E - 1, 12);
    expect(ev('2e3')).toBeCloseTo(6 * Math.E, 12);
    expect(ev('3×10^5')).toBe(300000);
  });
  it('does trigonometry in degrees and radians, with exact special values', () => {
    expect(ev('sin(30)')).toBe(0.5);
    expect(ev('cos(60)')).toBe(0.5);
    expect(ev('sin(180)')).toBe(0);
    expect(ev('cos(90)')).toBe(0);
    expect(ev('tan(45)')).toBe(1);
    expect(ev('sin(π/2)', 'rad')).toBe(1);
    expect(ev('sin(π)', 'rad')).toBe(0);
    expect(formatResult(ev('sin⁻¹(0.5)'))).toBe('30');
    expect(ev('asin(1)', 'rad')).toBeCloseTo(Math.PI / 2, 12);
    expect(formatResult(ev('tan⁻¹(1)'))).toBe('45');
    expect(ev('sin 30 + 1')).toBe(1.5);
    // Tiny angles are not snapped to 0.
    expect(ev('sin(0.0000000000001)', 'rad')).toBe(1e-13);
    expect(ev('tan(0.00000001)', 'rad')).toBeCloseTo(1e-8, 20);
    expect(ev('cos(270)')).toBe(0);
  });
  it('has logarithms, constants and the previous answer', () => {
    expect(ev('log(1000)')).toBe(3);
    expect(ev('ln(e)')).toBe(1);
    expect(ev('ln e²')).toBeCloseTo(2, 12);
    expect(ev('e^(0)')).toBe(1);
    expect(ev('Ans×2', 'deg', 21)).toBe(42);
    expect(ev('2pie')).toBeCloseTo(2 * Math.PI * Math.E, 12);
  });
  it('explains mistakes instead of guessing', () => {
    const msg = (s: string) => { try { ev(s); return ''; } catch (e) { expect(e).toBeInstanceOf(CalcError); return (e as Error).message; } };
    expect(msg('1/0')).toBe('Cannot divide by 0');
    expect(msg('0⁻¹')).toBe('Cannot divide by 0');
    expect(msg('(2+3')).toBe('A closing bracket is missing');
    expect(msg('2+3)')).toBe('There is a closing bracket without an opening one');
    expect(msg('sin(')).toBe('The expression is not finished');
    expect(msg('2+')).toBe('The expression is not finished');
    expect(msg('12 34')).toBe('Something is missing between two parts');
    expect(msg('√(−4)')).toMatch(/not a real number/);
    expect(msg('ln(0)')).toBe('ln needs a number above 0');
    expect(msg('asin(2)')).toMatch(/from −1 to 1/);
    expect(msg('tan(90)')).toBe('tan is not defined at 90°');
    expect(msg('171!')).toMatch(/too large/);
    expect(msg('2.5!')).toMatch(/whole number/);
    expect(msg('3 nCr 5')).toMatch(/no bigger/);
    expect(msg('10^400')).toBe('The answer is too large to show');
    expect(msg('')).toBe('Type a calculation first');
  });
  it('reads only arithmetic: code is refused, never run', () => {
    for (const s of ['alert(1)', 'constructor', 'window', 'process.exit()', '__proto__', 'x=1', '"2"+2', '`1`']) expect(() => ev(s), s).toThrow(CalcError);
    expect(tokenize('2×3').map((t) => t.v)).toEqual([2, '*', 3]);
  });
  it('formats answers for the display and for memory recall', () => {
    expect(formatResult(0.1 + 0.2)).toBe('0.3');
    expect(formatResult(1 / 3)).toBe('0.333333333333');
    expect(formatResult(123456789)).toBe('123,456,789');
    expect(formatResult(2 ** 70)).toBe('1.18059162072 × 10²¹');
    expect(formatResult(-0)).toBe('0');
    expect(plainNumber(-5)).toBe('(-5)');
    expect(plainNumber(1.5e21)).toBe('(1.5×10^21)');
    expect(ev(plainNumber(1.5e21))).toBe(1.5e21);
    expect(ev(`2×${plainNumber(-5)}`)).toBe(-10);
  });
});

describe('everyday-math engines', () => {
  it('Average Calculator gives mean, median, mode and count', () => {
    const r = run('average-calculator', '12, 15, 15, 18, 21, 24, 30');
    expect(r.stats).toEqual([['Mean', '19.2857'], ['Median', '18'], ['Mode', '15'], ['Count', '7']]);
    expect(row(r, 'Mean (average)')).toBe('19.28571429');
    expect(row(r, 'Sum')).toBe('135');
    expect(row(r, 'Smallest')).toBe('12');
    expect(row(r, 'Largest')).toBe('30');
    expect(row(r, 'Mode (most common)')).toBe('15 (2 times)');
    expect(run('average-calculator', '1 2 3').stats?.[2]).toEqual(['Mode', 'None']);
    expect(run('average-calculator', '1, 2, x').message?.tone).toBe('warning');
    expect(run('average-calculator', 'abc').message?.tone).toBe('danger');
    expect(run('average-calculator', '   ')).toEqual({});
    expect(row(run('average-calculator', '-5, 5'), 'Geometric mean')).toBeUndefined();
    expect(stat(run('average-calculator', '1e100, 3e100'), 'Mean')).toBe('2 × 10¹⁰⁰');
  });

  it('Weighted Average Calculator weights each value', () => {
    const r = run('weighted-average-calculator', 'Homework, 88, 20%\nProject, 92, 30%\nExam, 76, 50%');
    expect(stat(r, 'Weighted average')).toBe('83.2');
    expect(stat(r, 'Total weight')).toBe('100');
    expect(r.output?.split('\n')[0]).toBe('Item\tValue\tWeight\tShare of weight\tValue × weight');
    expect(stat(run('weighted-average-calculator', '85 2\n70 1'), 'Weighted average')).toBe('80');
    expect(run('weighted-average-calculator', '80, 0\n90, 0').message?.title).toBe('The weights add up to 0');
    expect(run('weighted-average-calculator', '80, -1').message?.tone).toBe('danger');
    expect(run('weighted-average-calculator', 'Score, Weight\n80, 1').message?.tone).toBe('warning');
    expect(stat(run('weighted-average-calculator', '85%, 2\n70%, 1'), 'Weighted average')).toBe('80');
  });

  it('Fraction Calculator works exactly, with the working shown', () => {
    const r = run('fraction-calculator', '', { a: '1/2', op: 'add', b: '1/3' });
    expect(r.stats).toEqual([['Result', '5/6'], ['Mixed number', '5/6'], ['Decimal', '0.833333']]);
    expect(row(r, 'Working')).toBe('1/2 + 1/3 = 3/6 + 2/6 = 5/6');
    expect(row(r, 'Exact decimal (digits in brackets repeat)')).toBe('0.8(3)');
    expect(stat(run('fraction-calculator', '', { a: '1 1/2', op: 'mul', b: '2/3' }), 'Result')).toBe('1');
    const d = run('fraction-calculator', '', { a: '3/4', op: 'div', b: '-1/8' });
    expect(stat(d, 'Result')).toBe('-6');
    expect(row(d, 'Working')).toBe('3/4 ÷ (-1/8) = 3/4 × (-8) = -24/4 = -6');
    expect(stat(run('fraction-calculator', '', { a: '7/4', op: 'sub', b: '0.5' }), 'Mixed number')).toBe('1 1/4');
    expect(run('fraction-calculator', '', { a: '1/2', op: 'div', b: '0' }).message?.title).toBe('Cannot divide by 0');
    expect(run('fraction-calculator', '', { a: '1/0' }).message?.tone).toBe('danger');
  });

  it('GCD and LCM Calculator handles several numbers, primes and zero', () => {
    const r = run('gcd-and-lcm-calculator', '48, 180, 600');
    expect(r.stats).toEqual([['GCD', '12'], ['LCM', '3,600'], ['Numbers', '3']]);
    expect(row(r, 'GCD as primes')).toBe('2² × 3');
    expect(row(r, 'LCM as primes')).toBe('2⁴ × 3² × 5²');
    expect(row(r, 'Prime factors of 600')).toBe('2³ × 3 × 5²');
    const two = run('gcd-and-lcm-calculator', '48 18');
    expect(two.output).toContain('48 = 2 × 18 + 12');
    expect(two.output).toContain('LCM = 48 × 18 ÷ GCD = 864 ÷ 6 = 144');
    expect(run('gcd-and-lcm-calculator', '8, 9').message?.title).toBe('These numbers are coprime');
    expect(stat(run('gcd-and-lcm-calculator', '0, 9'), 'LCM')).toBe('0');
    expect(run('gcd-and-lcm-calculator', '4, 6.5').message?.title).toBe('Use whole numbers only');
    expect(run('gcd-and-lcm-calculator', '4').message?.tone).toBe('danger');
    expect(run('gcd-and-lcm-calculator', '0 0').message?.title).toBe('Every number is 0');
    const repeated = run('gcd-and-lcm-calculator', '12, 12, 18');
    expect(repeated.rows?.filter(([k]) => k === 'Prime factors of 12')).toHaveLength(1);
    expect(stat(run('gcd-and-lcm-calculator', '-12 18'), 'LCM')).toBe('36');
    const big = run('gcd-and-lcm-calculator', '123456789012345678901234567890, 987654321098765432109876543210');
    expect(row(big, 'GCD')).toBe('9,000,000,000,900,000,000,090');
    expect(stat(big, 'GCD')).toMatch(/× 10/);
  });

  it('Exponent and Root Calculator covers powers, roots and the edge cases', () => {
    const r = run('exponent-and-root-calculator', '', { x: 2, n: 10 });
    expect(r.stats).toEqual([['Power (xⁿ)', '1,024'], ['nth root', '1.07177'], ['Square root', '1.41421'], ['Cube root', '1.259921']]);
    expect(row(r, '10th root of 2')).toBe('1.071773463');
    const neg = run('exponent-and-root-calculator', '', { x: -8, n: 3 });
    expect([stat(neg, 'Power (xⁿ)'), stat(neg, 'nth root'), stat(neg, 'Square root'), stat(neg, 'Cube root')]).toEqual(['-512', '-2', '2.82843i', '-2']);
    expect(stat(run('exponent-and-root-calculator', '', { x: 16, n: 4 }), 'nth root')).toBe('2');
    // A negative base is bracketed, so the label is not read as -(8²).
    expect(row(run('exponent-and-root-calculator', '', { x: -8, n: 2 }), '(-8)^2')).toBe('64');
    expect(row(run('exponent-and-root-calculator', '', { x: 2, n: -3 }), '2^(-3)')).toBe('0.125');
    expect(stat(run('exponent-and-root-calculator', '', { x: -16, n: 4 }), 'nth root')).toBe('Not a real number');
    const zero = run('exponent-and-root-calculator', '', { x: 0, n: -1 });
    expect(stat(zero, 'Power (xⁿ)')).toBe('Not defined');
    expect(zero.message?.tone).toBe('warning');
    expect(run('exponent-and-root-calculator', '', { x: 0, n: 0 }).message?.title).toBe('0⁰ is taken as 1');
    const huge = run('exponent-and-root-calculator', '', { x: 2, n: 10000 });
    expect(stat(huge, 'Power (xⁿ)')).toBe('≈\u00a01.995 × 10³⁰¹⁰');
    expect(row(huge, '2^10,000')).toBe('≈\u00a01.995063 × 10³⁰¹⁰');
    expect(huge.output?.length).toBe(3011);
    expect(row(run('exponent-and-root-calculator', '', { x: 2, n: 64 }), 'Exact value')).toBe('18446744073709551616');
    expect(stat(run('exponent-and-root-calculator', '', { x: 10, n: -400 }), 'Power (xⁿ)')).toBe('≈\u00a01 × 10⁻⁴⁰⁰');
  });

  it('Logarithm Calculator works in any base and backwards', () => {
    const r = run('logarithm-calculator', '', { x: 100, b: 10 });
    expect(r.stats).toEqual([['Log base 10', '2'], ['ln (base e)', '4.60517'], ['log₁₀', '2'], ['log₂', '6.64386']]);
    expect(stat(run('logarithm-calculator', '', { x: 8, b: 2 }), 'Log base 2')).toBe('3');
    expect(stat(run('logarithm-calculator', '', { x: 81, b: 3 }), 'Log base 3')).toBe('4');
    expect(stat(run('logarithm-calculator', '', { mode: 'pow', b: 2, y: 10 }), 'bʸ')).toBe('1,024');
    expect(run('logarithm-calculator', '', { x: 0 }).message?.title).toBe('The number must be above 0');
    expect(run('logarithm-calculator', '', { x: 5, b: 1 }).message?.tone).toBe('danger');
    expect(run('logarithm-calculator', '', { x: 5, b: -2 }).message?.tone).toBe('danger');
  });

  it('Modulo Calculator separates mod from remainder for negative numbers', () => {
    expect(run('modulo-calculator', '', { a: 17, n: 5 }).stats).toEqual([['a mod n', '2'], ['Remainder', '2'], ['Quotient (toward 0)', '3']]);
    const neg = run('modulo-calculator', '', { a: -17, n: 5 });
    expect(neg.stats).toEqual([['a mod n', '3'], ['Remainder', '-2'], ['Quotient (toward 0)', '-3']]);
    expect(row(neg, 'Quotient rounded down')).toBe('-4');
    expect(row(neg, 'Check for mod')).toBe('-17 = 5 × (-4) + 3');
    expect(row(neg, 'Check for remainder')).toBe('-17 = 5 × (-3) + (-2)');
    expect(neg.message?.tone).toBe('info');
    const negN = run('modulo-calculator', '', { a: 17, n: -5 });
    expect([stat(negN, 'a mod n'), stat(negN, 'Remainder'), row(negN, 'Euclidean mod, never negative')]).toEqual(['-3', '2', '2']);
    const both = run('modulo-calculator', '', { a: -17, n: -5 });
    expect([stat(both, 'a mod n'), row(both, 'Euclidean mod, never negative'), row(both, 'Euclidean quotient')]).toEqual(['-2', '3', '4']);
    expect(stat(run('modulo-calculator', '', { a: 5.5, n: 2 }), 'a mod n')).toBe('1.5');
    const dec = run('modulo-calculator', '', { a: -7.5, n: 2 });
    expect([stat(dec, 'a mod n'), stat(dec, 'Remainder'), row(dec, 'Quotient rounded down')]).toEqual(['0.5', '-1.5', '-4']);
    expect(row(run('modulo-calculator', '', { a: 1e15, n: 7 }), 'Quotient rounded toward 0')).toBe('142,857,142,857,142');
    expect(stat(run('modulo-calculator', '', { a: 0.3, n: 0.1 }), 'a mod n')).toBe('0');
    expect(run('modulo-calculator', '', { a: 5, n: 0 }).message?.title).toBe('The divisor cannot be 0');
  });

  it('Factorial Calculator is exact up to 5,000', () => {
    expect(run('factorial-calculator', '', { n: 10 }).stats).toEqual([['10!', '3,628,800'], ['Digits', '7'], ['Trailing zeros', '2']]);
    expect(stat(run('factorial-calculator', '', { n: 0 }), '0!')).toBe('1');
    const r = run('factorial-calculator', '', { n: 25 });
    expect(r.output).toBe('15511210043330985984000000');
    expect(stat(r, '25!')).toBe('1.551121 × 10²⁵');
    expect(stat(r, 'Trailing zeros')).toBe('6');
    const big = run('factorial-calculator', '', { n: 5000 });
    expect([stat(big, 'Digits'), stat(big, 'Trailing zeros'), big.output?.length]).toEqual(['16,326', '1,249', 16326]);
    expect(big.outputName).toBe('factorial-5000.txt');
    expect(run('factorial-calculator', '', { n: 2.5 }).message?.tone).toBe('danger');
    expect(run('factorial-calculator', '', { n: 5001 }).message?.tone).toBe('danger');
  });

  it('Prime Number Checker tests, factors and finds neighbours', () => {
    const p = run('prime-number-checker', '', { n: '97' });
    expect(p.stats).toEqual([['Is it prime?', 'Yes'], ['Next prime', '101'], ['Previous prime', '89']]);
    expect(p.message?.tone).toBe('success');
    const c = run('prime-number-checker', '', { n: '91' });
    expect(stat(c, 'Is it prime?')).toBe('No');
    expect(row(c, 'Prime factorization')).toBe('7 × 13');
    expect(row(c, 'Divisors')).toBe('1, 7, 13, 91');
    const big = run('prime-number-checker', '', { n: '18,446,744,073,709,551,557' });
    expect(stat(big, 'Is it prime?')).toBe('Yes');
    expect(row(big, 'Next prime')).toBe('18,446,744,073,709,551,629');
    expect(row(big, 'Test used')).toMatch(/proven exact/);
    expect(stat(run('prime-number-checker', '', { n: '2' }), 'Previous prime')).toBe('None');
    expect(stat(run('prime-number-checker', '', { n: '1' }), 'Is it prime?')).toBe('No');
    expect(run('prime-number-checker', '', { n: '-7' }).message?.tone).toBe('danger');
    expect(run('prime-number-checker', '', { n: '1'.repeat(41) }).message?.title).toBe('Use up to 40 digits');
    expect(stat(run('prime-number-checker', '', { n: '1000000007' }), 'Is it prime?')).toBe('Yes');
  });

  it('Proportion Calculator solves for any one of the four values', () => {
    expect(run('proportion-calculator', '', { find: 'd', a: 3, b: 4, c: 6 }).stats).toEqual([['D', '8'], ['Each side equals', '0.75']]);
    expect(stat(run('proportion-calculator', '', { find: 'a', b: 4, c: 6, d: 8 }), 'A')).toBe('3');
    expect(stat(run('proportion-calculator', '', { find: 'b', a: 3, c: 6, d: 8 }), 'B')).toBe('4');
    expect(stat(run('proportion-calculator', '', { find: 'c', a: 3, b: 4, d: 8 }), 'C')).toBe('6');
    expect(run('proportion-calculator', '', { find: 'd', a: 3, b: 0, c: 6 }).message?.title).toBe('B cannot be 0');
    expect(run('proportion-calculator', '', { find: 'd', a: 0, b: 4, c: 6 }).message?.tone).toBe('danger');
    expect(run('proportion-calculator', '', { find: 'd', a: 0, b: 4, c: 0 }).message?.tone).toBe('info');
    // An unknown at the bottom of a fraction can never be 0: 0/B = 6/8 and 3/4 = 0/D have no answer.
    expect(run('proportion-calculator', '', { find: 'b', a: 0, c: 6, d: 8 }).message).toMatchObject({ tone: 'danger', title: 'No value of B works' });
    expect(run('proportion-calculator', '', { find: 'd', a: 3, b: 4, c: 0 }).message).toMatchObject({ tone: 'danger', title: 'No value of D works' });
    // An unknown on top can be 0.
    expect(stat(run('proportion-calculator', '', { find: 'a', b: 4, c: 0, d: 8 }), 'A')).toBe('0');
    expect(stat(run('proportion-calculator', '', { find: 'd', a: -3, b: 4, c: 6 }), 'D')).toBe('-8');
  });

  it('Ratio Calculator simplifies and splits totals', () => {
    expect(run('ratio-calculator', '', { ratio: '12:18' }).stats).toEqual([['Simplest form', '2:3'], ['As 1 : n', '1:1.5'], ['Total shares', '5']]);
    expect(stat(run('ratio-calculator', '', { ratio: '1.5 : 2.5' }), 'Simplest form')).toBe('3:5');
    expect(stat(run('ratio-calculator', '', { ratio: '10 to 15 to 25' }), 'Simplest form')).toBe('2:3:5');
    const share = run('ratio-calculator', '', { mode: 'share', ratio: '2:3', total: 100 });
    expect(share.stats).toEqual([['Part 1', '40'], ['Part 2', '60']]);
    const third = run('ratio-calculator', '', { mode: 'share', ratio: '1:1:1', total: 100 });
    expect(stat(third, 'Part 1')).toBe('33.3333');
    expect(row(run('ratio-calculator', '', { ratio: '12:18' }), 'Divided by')).toBe('6, the largest number that divides every part');
    expect(row(run('ratio-calculator', '', { ratio: '1.5:2.5' }), 'Divided by')).toBe('0.5, the largest number that divides every part');
    expect(row(run('ratio-calculator', '', { ratio: '2:3:5' }), 'Divided by')).toMatch(/^Nothing/);
    expect(run('ratio-calculator', '', { ratio: '0:0' }).message?.tone).toBe('danger');
    expect(run('ratio-calculator', '', { ratio: '-1:2' }).message?.tone).toBe('danger');
    expect(run('ratio-calculator', '', { ratio: 'a:b' }).message?.tone).toBe('danger');
    expect(run('ratio-calculator', '', { ratio: '5' }).message?.tone).toBe('danger');
  });

  it('Quadratic Equation Solver gives roots, vertex and factored form', () => {
    const r = run('quadratic-equation-solver', '', { a: 1, b: -3, c: 2 });
    expect(r.stats).toEqual([['Discriminant', '1'], ['Root 1', '1'], ['Root 2', '2'], ['Vertex', '(1.5, -0.25)']]);
    expect(row(r, 'Factored form')).toBe(`(x ${M} 1)(x ${M} 2) = 0`);
    const cx = run('quadratic-equation-solver', '', { a: 3, b: 2, c: 5 });
    expect(stat(cx, 'Root 1')).toBe('-0.3333 + 1.247i');
    expect(row(cx, 'Root 2')).toBe(`-0.3333333333 ${M} 1.247219129i`);
    expect(cx.message?.title).toBe('No real roots');
    const lin = run('quadratic-equation-solver', '', { a: 0, b: 2, c: -4 });
    expect(stat(lin, 'Root')).toBe('2');
    expect(lin.message?.title).toBe('With a = 0 this is not a quadratic');
    expect(run('quadratic-equation-solver', '', { a: 0, b: 0, c: 3 }).message?.title).toBe('No solution');
  });

  it('Percentage Change Calculator gives change and percentage difference', () => {
    const r = run('percentage-change-calculator', '', { from: 80, to: 100 });
    expect(r.stats).toEqual([['Change', '+25%'], ['Difference', '+20'], ['Percentage difference', '22.22%']]);
    expect(row(r, 'Change')).toBe('An increase of 25%');
    expect(row(r, 'Going back from new to old')).toBe('-20%');
    expect(stat(run('percentage-change-calculator', '', { from: 100, to: 80 }), 'Change')).toBe('-20%');
    const zero = run('percentage-change-calculator', '', { from: 0, to: 50 });
    expect(stat(zero, 'Change')).toBeUndefined();
    expect(stat(zero, 'Percentage difference')).toBe('200%');
    expect(zero.message?.tone).toBe('warning');
    const none = run('percentage-change-calculator', '', { from: 0, to: 0 });
    expect(stat(none, 'Percentage difference')).toBe('0%');
    expect(none.message?.title).toBe('No change');
    const negative = run('percentage-change-calculator', '', { from: -50, to: -25 });
    expect(stat(negative, 'Change')).toBe('+50%');
    expect(row(negative, 'Worked out')).toBe(`(-25 ${M} (-50)) ÷ 50 × 100 = +50%`);
    expect(stat(run('percentage-change-calculator', '', { from: 50, to: -50 }), 'Change')).toBe('-200%');
  });

  it('Roman Numeral Converter works both ways and checks the form', () => {
    expect(run('roman-numeral-converter', '', { value: '2026' }).stats).toEqual([['Roman numeral', 'MMXXVI']]);
    expect(row(run('roman-numeral-converter', '', { value: '1994' }), 'How it is built')).toBe('M (1,000) + CM (900) + XC (90) + IV (4)');
    expect(run('roman-numeral-converter', '', { value: 'mcmxciv' }).stats).toEqual([['Number', '1,994']]);
    const odd = run('roman-numeral-converter', '', { value: 'IIII' });
    expect(odd.stats).toEqual([['Reads as', '4']]);
    expect(odd.message?.tone).toBe('warning');
    // Too wide for a headline: it moves to the rows.
    expect(row(run('roman-numeral-converter', '', { value: '3888' }), 'Roman numeral')).toBe('MMMDCCCLXXXVIII');
    expect(run('roman-numeral-converter', '', { value: '0' }).message?.text).toBe('The Romans had no numeral for zero.');
    expect(run('roman-numeral-converter', '', { value: '4000' }).message?.tone).toBe('danger');
    expect(run('roman-numeral-converter', '', { value: 'ABC' }).message?.tone).toBe('danger');
    for (const v of ['3.5', '-5', '−12']) expect(run('roman-numeral-converter', '', { value: v }).message?.title, v).toBe('Use a whole number from 1 to 3,999');
  });

  it('Statistics Calculator matches hand-worked values', () => {
    const r = run('statistics-calculator', '4, 8, 15, 16, 23, 42, 8, 11, 19, 27');
    expect(r.stats).toEqual([['Mean', '17.3'], ['Median', '15.5'], ['SD (sample)', '11.2354'], ['Count', '10']]);
    expect([row(r, 'First quartile (Q1)'), row(r, 'Third quartile (Q3)'), row(r, 'Interquartile range (IQR)')]).toEqual(['8.75', '22', '13.25']);
    expect(row(r, 'Mode')).toBe('8 (2 times)');
    expect(row(r, 'Range')).toBe('38');
    expect(row(r, 'Outliers (beyond 1.5 × IQR from the quartiles)')).toBe('42');
    expect(r.output?.split('\n')).toContain('Mean\t17.3');
    expect(row(run('statistics-calculator', '4, 8, 15, 16, 23, 42, 8, 11, 19, 27', { quartiles: 'halves' }), 'First quartile (Q1)')).toBe('8');
    const one = run('statistics-calculator', '5');
    expect(row(one, 'Sample variance')).toBe('Needs 2 or more values');
    expect(row(run('statistics-calculator', '1 2', { quartiles: 'exc' }), 'First quartile (Q1)')).toMatch(/Needs 3/);
  });

  it('Standard Deviation Calculator shows both kinds and the steps', () => {
    const r = run('standard-deviation-calculator', '2, 4, 4, 4, 5, 5, 7, 9');
    expect(r.stats).toEqual([['Standard deviation', '2.13809'], ['Variance', '4.57143'], ['Mean', '5'], ['Count', '8']]);
    expect(row(r, 'Population standard deviation (÷ n)')).toBe('2');
    expect(row(r, 'Sample standard deviation (÷ n − 1)')).toBe('2.138089935');
    expect(r.output).toContain('Step 3. Add up the squares: 32');
    expect(r.output).toContain('Step 4. Variance = 32 ÷ (8 − 1) = 4.57142857143');
    expect(stat(run('standard-deviation-calculator', '2, 4, 4, 4, 5, 5, 7, 9', { kind: 'population' }), 'Standard deviation')).toBe('2');
    expect(run('standard-deviation-calculator', '7').message?.tone).toBe('danger');
    expect(stat(run('standard-deviation-calculator', '7', { kind: 'population' }), 'Standard deviation')).toBe('0');
  });

  it('Percentile Calculator interpolates and ranks', () => {
    const data = '55, 61, 67, 70, 72, 75, 78, 81, 84, 90, 93, 97';
    const r = run('percentile-calculator', data, { p: 90, value: '80' });
    expect(r.stats).toEqual([['90th percentile', '92.7'], ['Rank of 80', '58.33%'], ['Count', '12']]);
    expect(row(r, 'Values below 80')).toBe('7');
    expect(stat(run('percentile-calculator', data, { p: 50 }), '50th percentile')).toBe('76.5');
    expect(stat(run('percentile-calculator', data, { p: 0 }), '0th percentile')).toBe('55');
    expect(stat(run('percentile-calculator', data, { p: 100 }), '100th percentile')).toBe('97');
    expect(stat(run('percentile-calculator', '1, 2, 3, 4', { value: '3' }), 'Rank of 3')).toBe('62.5%');
    expect(run('percentile-calculator', data, { value: 'abc' }).message?.tone).toBe('warning');
    expect(r.output?.split('\n')[0]).toBe('Percentile\tValue');
  });

  it('Random Color Generator makes unique colours in HEX, RGB and HSL', () => {
    const r = run('random-color-generator', '', { count: 25 });
    const lines = r.output!.split('\n');
    expect(lines).toHaveLength(25);
    for (const l of lines) expect(l).toMatch(/^#[0-9A-F]{6}\trgb\(\d{1,3}, \d{1,3}, \d{1,3}\)\thsl\(\d{1,3}, \d{1,3}%, \d{1,3}%\)$/);
    expect(new Set(lines.map((l) => l.split('\t')[0])).size).toBe(25);
    expect(r.swatch).toBe(lines[0].split('\t')[0]);
    const greys = run('random-color-generator', '', { count: 10, style: 'greys' }).output!.split('\n');
    for (const l of greys) expect(Number(/hsl\(\d+, (\d+)%/.exec(l)![1])).toBeLessThanOrEqual(7);
    expect(run('random-color-generator', '', { count: 0 }).message?.tone).toBe('danger');
  });

  it('Random Name Generator makes unique names and plain usernames', () => {
    expect(FIRST_NAMES.length).toBeGreaterThanOrEqual(140);
    expect(LAST_NAMES.length).toBeGreaterThanOrEqual(140);
    expect(new Set(FIRST_NAMES).size).toBe(FIRST_NAMES.length);
    expect(new Set(LAST_NAMES).size).toBe(LAST_NAMES.length);
    const lines = run('random-name-generator', '', { count: 100, show: 'both' }).output!.split('\n');
    expect(lines).toHaveLength(100);
    expect(new Set(lines.map((l) => l.split('\t')[0])).size).toBe(100);
    for (const l of lines) expect(l.split('\t')[1]).toMatch(/^[a-z][a-z0-9._]+$/);
    expect(ascii('Wiśniewski')).toBe('wisniewski');
    expect(ascii('Yılmaz')).toBe('yilmaz');
    expect(ascii('de Vries')).toBe('devries');
    expect(run('random-name-generator', '', { count: 3, show: 'users' }).output!.split('\n').every((u) => !u.includes(' '))).toBe(true);
  });

  it('Random Picker picks without repeats and shuffles fairly', () => {
    const list = ['Asha', 'Ben', 'Carmen', 'Dmitri', 'Emeka', 'Fatima', 'Giulia', 'Hiro'];
    const r = run('random-picker', list.join('\n'), { count: 3 });
    const winners = r.output!.split('\n').map((l) => l.replace(/^\d+\. /, ''));
    expect(winners).toHaveLength(3);
    expect(new Set(winners).size).toBe(3);
    expect(winners.every((w) => list.includes(w))).toBe(true);
    const shuffled = run('random-picker', list.join('\n'), { mode: 'shuffle' }).output!.split('\n');
    expect([...shuffled].sort()).toEqual([...list].sort());
    expect(run('random-picker', 'a\nb', { count: 3 }).message?.title).toBe('Not enough entries');
    expect(run('random-picker', 'a\na\nb', { count: 2, unique: true }).output!.split('\n').map((l) => l.slice(3)).sort()).toEqual(['a', 'b']);
    // Every entry wins about equally often (a loose check that the shuffle is not biased).
    const wins = new Map<string, number>();
    for (let i = 0; i < 4000; i++) { const w = run('random-picker', 'a\nb\nc\nd').output!; wins.set(w, (wins.get(w) ?? 0) + 1); }
    for (const v of ['a', 'b', 'c', 'd']) expect(wins.get(v)! / 4000).toBeGreaterThan(0.2);
  });

  it('keeps every headline short enough to fit its box', () => {
    const cases: [string, string, Options][] = [
      ['fraction-calculator', '', { a: '12345 6789/10007', op: 'mul', b: '-987654/321' }],
      ['statistics-calculator', '4, 8, 15, 16, 23, 42, 1234567.891', {}],
      ['prime-number-checker', '', { n: '18446744073709551557' }],
      ['quadratic-equation-solver', '', { a: 3, b: 2, c: 5 }],
      ['exponent-and-root-calculator', '', { x: 123456.789, n: 7.5 }],
      ['percentage-change-calculator', '', { from: 3, to: 123456789 }],
      ['random-picker', 'A very long entry name that cannot fit\nB', { count: 1 }],
    ];
    for (const [slug, input, o] of cases) {
      for (const [, v] of run(slug, input, o).stats ?? []) expect(fitsBox(v), `${slug}: ${v}`).toBe(true);
    }
  });
});
