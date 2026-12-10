// Engines for src/tools/more/everyday-math.ts: maths calculators, statistics and random generators.
// The maths itself lives in ./lib/everyday-math.ts (unit tested); this file turns it into results.
import { dec, num, plural, seg, sel, tog, txt } from '../kit';
import type { TextEngine, TextResult } from '../text';
import { fmt, pct } from '../calc';
import { randomBelow } from '../passwords';
import {
  bgcd, blcm, babs, bigSci, divisorCount, divisors, factorial, factorize, formatFactors, frac, fracAdd, fracDecimal, fracDiv, fracMul,
  fracSub, fracText, fromRoman, fromScaled, group, hexOf, hslToRgb, isPrime, mixedText, modes, nextPrime, ordinal, parseFraction,
  parseIntegers, parseNumbers, percentileRank, polyText, prevPrime, PROVEN_LIMIT, quantile, quartiles, readNumber, repeatingDecimal,
  romanParts, rgbToHsl, sci, show, solveQuadratic, sum, summarize, sup, toRoman, toScaled, trailingZeros,
  type Factored, type Frac, type QuartileMethod, type RGB,
} from './lib/everyday-math';
import { FIRST_NAMES, LAST_NAMES } from './lib/everyday-math-names';

type Message = NonNullable<TextResult['message']>;
type Row = [string, string];
type Fmt = (n: number) => string;
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const MINUS = '−';

// ---------- headline figures that fit their boxes ----------

// The headline figures (.stat dd) are 24px Bricolage Grotesque in boxes about 110px wide inside, and a
// long number cannot wrap there. These widths were measured in the browser, so a value can be checked
// before it is shown.
const GLYPH: Record<string, number> = {
  ',': 4, '.': 5.2, ':': 5, '/': 6.6, '(': 6.5, ')': 6.5, '-': 8, '+': 11.8, '×': 12.2, '−': 11.1, '±': 12, '%': 22.6, '#': 14.5, '≈': 15.3,
  i: 6, l: 6, j: 6.3, I: 6.3, J: 8.2, t: 9.2, f: 9.3, r: 9.7, m: 21.7, w: 20.3, M: 21.5, W: 23.4,
};
const glyph = (c: string) => GLYPH[c] ?? (/\d/.test(c) ? 14.4 : /[⁰-₟²³¹]/.test(c) ? 11 : /[A-Z]/.test(c) ? 16 : 14.5);
const BOX = 110;
/** True when every word of the value fits the width of a headline box. */
export const fitsBox = (s: string) => s.split(' ').every((w) => [...w].reduce((t, c) => t + glyph(c), 0) <= BOX);

/**
 * A headline built from numbers, with as many significant figures as fit its box: 10, then 8, 6 or 4,
 * then scientific form. The rows below keep every figure.
 */
function stat(label: string, build: (f: Fmt) => string): Row {
  for (const sig of [10, 8, 6, 4]) {
    const s = build((n) => show(n, sig));
    if (fitsBox(s)) return [label, s];
  }
  const s = build((n) => (Math.abs(n) >= 1e4 ? sci(n, 3) : show(n, 3)));
  return [label, fitsBox(s) ? s : build((n) => show(n))];
}
const statN = (label: string, n: number) => stat(label, (f) => f(n));

/** A long whole number (as digits) for a headline: exact when it fits, else rounded to "1.2346 × 10⁴⁰". */
function statBig(label: string, digits: string): Row {
  const neg = digits.startsWith('-') ? '-' : '';
  const d = neg ? digits.slice(1) : digits;
  if (fitsBox(group(digits))) return [label, group(digits)];
  for (const sig of [8, 6, 4, 2]) {
    const { mant, exp } = bigSci(d, sig);
    const s = `${neg}${mant} × 10${sup(exp)}`;
    if (fitsBox(s)) return [label, s];
  }
  return [label, group(digits)];
}

/**
 * Any headline that still does not fit (a long fraction, a Roman numeral, a name) moves to the top of the
 * rows, where it wraps and has a copy button. A row with the same label is not repeated.
 */
function fit(r: TextResult): TextResult {
  if (!r.stats) return r;
  const moved = r.stats.filter(([, v]) => !fitsBox(v));
  if (!moved.length) return r;
  const stats = r.stats.filter(([, v]) => fitsBox(v));
  const rows = [...moved.filter(([k]) => !r.rows?.some(([rk]) => rk === k)), ...(r.rows ?? [])];
  return { ...r, stats: stats.length ? stats : undefined, rows };
}

// ---------- reading lists ----------

/** "a, b, c and 4 more". */
const preview = (items: string[], n = 5) => (items.length > n ? `${items.slice(0, n).join(', ')} and ${items.length - n} more` : items.join(', '));

type ListRead = { ok: true; nums: number[]; note?: Message } | { ok: false; result: TextResult };
/** Reads a list of numbers, explaining anything it had to skip. */
function readList(s: string, min = 1): ListRead {
  if (!s.trim()) return { ok: false, result: {} };
  const { nums, bad: wrong } = parseNumbers(s);
  if (!nums.length) return { ok: false, result: bad('No numbers found', 'Separate numbers with commas, spaces or new lines, for example 4, 8, 15.') };
  if (nums.length < min) return { ok: false, result: bad(`Enter at least ${min} numbers`, `There ${nums.length === 1 ? 'is only 1 number' : `are only ${nums.length} numbers`} so far.`) };
  if (nums.some((x) => Math.abs(x) > 1e150)) return { ok: false, result: bad('A number is too large', 'Use numbers between -10¹⁵⁰ and 10¹⁵⁰.') };
  const note: Message | undefined = wrong.length
    ? { tone: 'warning', title: `Skipped ${plural(wrong.length, 'entry', 'entries')} that ${wrong.length === 1 ? 'is not a number' : 'are not numbers'}`, text: preview(wrong) }
    : undefined;
  return { ok: true, nums, note };
}

/** A number for a spreadsheet: no grouping, floating-point dust removed. */
const plain = (n: number) => String(Number(n.toPrecision(12)));

/** The mode as a headline and as a row. */
function modeParts(xs: number[]): { stat: Row; row: string } {
  const m = modes(xs);
  if (!m.values.length) return { stat: ['Mode', 'None'], row: 'None: every value appears once' };
  const headline: Row = m.values.length <= 3 ? stat('Mode', (f) => m.values.map(f).join(', ')) : ['Mode', `${m.values.length} tied`];
  return { stat: headline, row: `${preview(m.values.map((v) => show(v)), 10)} (${plural(m.count, 'time')}${m.values.length > 1 ? ' each' : ''})` };
}

/**
 * xⁿ for display. Results beyond the range of a JavaScript number are worked out from their logarithm,
 * so 10^400 still has an answer. `error` explains when there is no real answer.
 */
function powText(x: number, n: number, f: Fmt = (v) => show(v)): { text: string; error?: string } {
  if (x === 0 && n < 0) return { text: 'Not defined', error: '0 to a negative power is undefined: it would mean dividing by 0.' };
  if (x < 0 && !Number.isInteger(n)) return { text: 'Not a real number', error: 'A negative number to a fractional power has no real answer.' };
  const v = Math.pow(x, n);
  if (Number.isFinite(v) && (v !== 0 || x === 0)) return { text: f(v) };
  const L = n * Math.log10(Math.abs(x));
  const e = Math.floor(L);
  const negative = x < 0 && Math.abs(n % 2) === 1;
  // The logarithm carries about 7 trustworthy figures. A no-break space keeps "≈" with its number.
  return { text: `≈\u00a0${negative ? '-' : ''}${f(Number((10 ** (L - e)).toPrecision(7)))} × 10${sup(e)}` };
}

/** A plain decimal string with its whole part grouped: "-12345.5" → "-12,345.5". */
const groupDec = (s: string) => { const [i, d] = s.split('.'); return group(i) + (d ? `.${d}` : ''); };
/** "+25" for rises, "-20" for falls. */
const signed = (v: number, f: Fmt = (n) => show(n, 8)) => `${v > 0 ? '+' : ''}${f(v)}`;
/** A number inside a sum, bracketed when negative: "5 × (-4)", not "5 × -4". */
const term = (text: string) => (text.startsWith('-') ? `(${text})` : text);

// ---------- fractions ----------

const wrapNeg = (f: Frac) => (f.n < 0n ? `(${fracText(f)})` : fracText(f));
/** The working, e.g. "1/2 + 1/3 = 3/6 + 2/6 = 5/6". */
function fractionSteps(a: Frac, b: Frac, op: string, r: Frac): string {
  const A = fracText(a), B = wrapNeg(b);
  if (op === 'add' || op === 'sub') {
    const l = blcm(a.d, b.d);
    const an = a.n * (l / a.d), bn = b.n * (l / b.d);
    const sym = op === 'add' ? '+' : MINUS;
    const top = op === 'add' ? an + bn : an - bn;
    const steps = [`${A} ${sym} ${B}`];
    if (a.d !== l || b.d !== l) steps.push(`${an}/${l} ${sym} ${bn < 0n ? `(${bn}/${l})` : `${bn}/${l}`}`);
    steps.push(`${top}/${l}`);
    if (fracText(r) !== `${top}/${l}`) steps.push(fracText(r));
    return steps.join(' = ');
  }
  const [n, d] = op === 'mul' ? [a.n * b.n, a.d * b.d] : [a.n * b.d, a.d * b.n];
  const [sn, sd] = d < 0n ? [-n, -d] : [n, d];
  const steps = [op === 'mul' ? `${A} × ${B}` : `${A} ÷ ${B}`];
  if (op === 'div') steps.push(`${A} × ${wrapNeg(frac(b.d, b.n))}`);
  steps.push(`${sn}/${sd}`);
  if (fracText(r) !== `${sn}/${sd}`) steps.push(fracText(r));
  return steps.join(' = ');
}

function factorsOf(n: bigint, budget: number): { text: string; f?: Factored } {
  const a = babs(n);
  if (a === 0n) return { text: '0 has no prime factors' };
  if (a === 1n) return { text: `${n} has no prime factors` };
  const f = factorize(a, budget);
  return { text: `${n < 0n ? '-1 × ' : ''}${formatFactors(f)}`, f };
}

// ---------- random helpers ----------

/** Fisher–Yates shuffle with an unbiased, secure random source. */
function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const between = (lo: number, hi: number) => lo + randomBelow(hi - lo + 1);
const FOLD: Record<string, string> = { ł: 'l', ı: 'i', ø: 'o', æ: 'ae', ß: 'ss', đ: 'd' };
/** "Wiśniewski" → "wisniewski", "de Vries" → "devries". */
export const ascii = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[łıøæßđ]/g, (c) => FOLD[c]).replace(/[^a-z]/g, '');

function username(first: string, last: string): string {
  const f = ascii(first), l = ascii(last);
  switch (randomBelow(6)) {
    case 0: return `${f}.${l}`;
    case 1: return `${f}${l}${between(10, 99)}`;
    case 2: return `${f[0]}${l}`;
    case 3: return `${f}_${l}`;
    case 4: return `${f}${between(100, 999)}`;
    default: return `${l}.${f}`;
  }
}

const COLOUR_STYLES: Record<string, [s: [number, number], l: [number, number]]> = {
  vivid: [[75, 100], [45, 58]],
  pastel: [[55, 90], [78, 90]],
  muted: [[10, 35], [38, 68]],
  dark: [[30, 70], [12, 28]],
  greys: [[0, 6], [8, 94]],
};

function randomColour(style: string): RGB {
  if (style === 'any') return [randomBelow(256), randomBelow(256), randomBelow(256)];
  const [[s0, s1], [l0, l1]] = COLOUR_STYLES[style] ?? COLOUR_STYLES.vivid;
  return hslToRgb(randomBelow(360), between(s0, s1), between(l0, l1));
}

// ---------- engines ----------

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'average-calculator': () => ({
    input: 'text',
    placeholder: 'Type or paste numbers, separated by commas, spaces or new lines',
    sample: '12, 15, 15, 18, 21, 24, 30',
    options: [],
    run: (s) => {
      const list = readList(s);
      if (!list.ok) return list.result;
      const x = summarize(list.nums);
      const mode = modeParts(list.nums);
      const rows: Row[] = [
        ['Mean (average)', show(x.mean)],
        ['Median (middle value)', show(x.median)],
        ['Mode (most common)', mode.row],
        ['Sum', show(x.sum)],
        ['Count', fmt(x.n, 0)],
        ['Smallest', show(x.min)],
        ['Largest', show(x.max)],
        ['Range', show(x.max - x.min)],
      ];
      if (x.min > 0) {
        rows.push(['Geometric mean', show(Math.exp(sum(list.nums.map(Math.log)) / x.n))]);
        rows.push(['Harmonic mean', show(x.n / sum(list.nums.map((v) => 1 / v)))]);
      }
      return fit({ stats: [statN('Mean', x.mean), statN('Median', x.median), mode.stat, ['Count', fmt(x.n, 0)]], rows, message: list.note });
    },
  }),

  'weighted-average-calculator': () => ({
    input: 'text',
    placeholder: 'One value and its weight per line, for example:\n85, 30\n72, 20',
    sample: 'Homework, 88, 20%\nProject, 92, 30%\nExam, 76, 50%',
    options: [],
    run: (s) => {
      if (!s.trim()) return {};
      const items: { label: string; v: number; w: number }[] = [];
      const skipped: string[] = [];
      for (const raw of s.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const parts = line.split(/\s*[,;\t]\s*|\s+(?=[-+−.\d])/).map((p) => p.trim()).filter(Boolean);
        // The last two parts are the value and the weight; anything before them is a name.
        const v = parts.length >= 2 ? readNumber(parts[parts.length - 2].replace(/%$/, '')) : null;
        const wText = parts[parts.length - 1]?.replace(/%$/, '');
        const w = parts.length >= 2 && wText ? readNumber(wText) : null;
        if (v === null || w === null) { skipped.push(line); continue; }
        if (w < 0) return bad('A weight is negative', `"${line}" has a weight below 0. Weights must be 0 or more.`);
        items.push({ label: parts.slice(0, -2).join(' '), v, w });
      }
      if (!items.length) return bad('No value and weight pairs found', 'Put one value and its weight on each line, separated by a comma, for example 85, 30.');
      const W = sum(items.map((i) => i.w));
      if (W === 0) return bad('The weights add up to 0', 'Give at least one item a weight above 0.');
      const VW = sum(items.map((i) => i.v * i.w));
      const mean = VW / W;
      const table = ['Item\tValue\tWeight\tShare of weight\tValue × weight', ...items.map((i, k) => `${i.label || `Item ${k + 1}`}\t${plain(i.v)}\t${plain(i.w)}\t${pct(i.w / W)}\t${plain(i.v * i.w)}`)];
      return fit({
        stats: [statN('Weighted average', mean), statN('Total weight', W), ['Items', fmt(items.length, 0)]],
        rows: [
          ['Weighted average', show(mean)],
          ['How it is worked out', `Sum of value × weight ÷ total weight = ${show(VW)} ÷ ${show(W)} = ${show(mean)}`],
          ['Total weight', show(W)],
          ['Plain average, ignoring weights', show(sum(items.map((i) => i.v)) / items.length)],
        ],
        output: table.join('\n'),
        outputName: 'weighted-average.tsv',
        message: skipped.length ? { tone: 'warning', title: `Skipped ${plural(skipped.length, 'line')} without a value and a weight`, text: preview(skipped.map((l) => `"${l}"`), 3) } : undefined,
      });
    },
  }),

  'fraction-calculator': () => ({
    input: 'none', live: true,
    options: [
      txt('a', 'First fraction', '1/2', 'e.g. 3/4 or 1 1/2'),
      seg('op', 'Operation', 'add', [['add', '+'], ['sub', MINUS], ['mul', '×'], ['div', '÷']]),
      txt('b', 'Second fraction', '1/3', 'e.g. 2/5 or 0.75'),
    ],
    run: (_s, o) => {
      const a = parseFraction(String(o.a)), b = parseFraction(String(o.b));
      if (typeof a === 'string') return String(o.a).trim() ? bad('Check the first fraction', a) : {};
      if (typeof b === 'string') return String(o.b).trim() ? bad('Check the second fraction', b) : {};
      if (o.op === 'div' && b.n === 0n) return bad('Cannot divide by 0', 'The second fraction is 0, and nothing can be divided by 0.');
      const op = String(o.op);
      const r = op === 'add' ? fracAdd(a, b) : op === 'sub' ? fracSub(a, b) : op === 'mul' ? fracMul(a, b) : fracDiv(a, b);
      const exact = repeatingDecimal(r);
      const rows: Row[] = [
        ['Result', fracText(r)],
        ['Mixed number', mixedText(r)],
        ['Working', fractionSteps(a, b, op, r)],
        [exact.cut ? 'Decimal (first 60 places)' : exact.repeats ? 'Exact decimal (digits in brackets repeat)' : 'Exact decimal', exact.text],
        ['Percent', `${groupDec(fracDecimal(fracMul(r, frac(100n, 1n)), 6))}%`],
      ];
      if (r.n !== 0n) rows.push(['Reciprocal (1 ÷ result)', fracText(frac(r.d, r.n))]);
      return fit({ stats: [['Result', fracText(r)], ['Mixed number', mixedText(r)], statN('Decimal', Number(r.n) / Number(r.d))], rows });
    },
  }),

  'gcd-and-lcm-calculator': () => ({
    input: 'text',
    placeholder: 'Two or more whole numbers, separated by commas, spaces or new lines',
    sample: '48, 180, 600',
    options: [],
    run: (s) => {
      if (!s.trim()) return {};
      const { nums, bad: wrong } = parseIntegers(s);
      if (wrong.length) return bad('Use whole numbers only', `These are not whole numbers: ${preview(wrong)}.`);
      if (nums.length < 2) return bad('Enter at least 2 numbers', 'The GCD and LCM compare two or more whole numbers.');
      if (nums.length > 50) return bad('Too many numbers', 'Use up to 50 numbers at a time.');
      if (nums.some((n) => babs(n).toString().length > 40)) return bad('A number is too long', 'Use numbers of up to 40 digits.');
      const g = nums.reduce((acc, n) => bgcd(acc, n));
      const l = nums.reduce((acc, n) => blcm(acc, n));
      // About 0.8 s of factoring in all, shared between the numbers, so hard numbers cannot freeze the page.
      const budget = Math.max(16, Math.floor(800 / nums.length));
      const each = nums.map((n) => ({ n, ...factorsOf(n, budget) }));
      const rows: Row[] = [['GCD', group(g.toString())], ['LCM', group(l.toString())]];
      // The GCD and LCM as primes, from the numbers' own factors (the smallest and largest power of each prime).
      if (each.every((e) => e.f && e.f.rest === 1n)) {
        const fs = each.map((e) => new Map(e.f!.primes));
        const primes = [...new Set(fs.flatMap((m) => [...m.keys()]))].sort((x, y) => (x < y ? -1 : 1));
        const powers = (pick: (es: number[]) => number) => primes.map((p) => [p, pick(fs.map((m) => m.get(p) ?? 0))] as const).filter(([, e]) => e > 0).map(([p, e]) => `${p}${e > 1 ? sup(e) : ''}`).join(' × ');
        if (g > 1n) rows.push(['GCD as primes', powers((es) => Math.min(...es))]);
        if (l > 1n) rows.push(['LCM as primes', powers((es) => Math.max(...es))]);
      }
      // Each different number once (a repeated number would repeat its row).
      const listed = each.filter((e, i) => each.findIndex((x) => x.n === e.n) === i);
      for (const e of listed.slice(0, 20)) rows.push([`Prime factors of ${group(e.n.toString())}`, e.text]);
      if (listed.length > 20) rows.push(['Prime factors of the others', `Not listed: ${listed.length - 20} more numbers. The GCD and LCM above include them.`]);
      // The working: Euclid's algorithm for two numbers, one step per number for more.
      const steps: string[] = [];
      if (nums.length === 2) {
        let [x, y] = [babs(nums[0]), babs(nums[1])];
        if (x < y) [x, y] = [y, x];
        steps.push(`Euclid's algorithm for the GCD of ${x} and ${y}:`);
        while (y > 0n) { steps.push(`${x} = ${x / y} × ${y} + ${x % y}`); [x, y] = [y, x % y]; }
        steps.push(`The last number to divide with no remainder is the GCD: ${x}.`);
        if (l > 0n) steps.push('', `LCM = ${babs(nums[0])} × ${babs(nums[1])} ÷ GCD = ${babs(nums[0] * nums[1])} ÷ ${g} = ${l}`);
      } else {
        let acc = nums[0];
        steps.push('The GCD of several numbers, one number at a time:');
        for (const n of nums.slice(1)) { const next = bgcd(acc, n); steps.push(`GCD(${acc}, ${n}) = ${next}`); acc = next; }
        acc = nums[0];
        steps.push('', 'The LCM, one number at a time:');
        for (const n of nums.slice(1)) { const next = blcm(acc, n); steps.push(`LCM(${acc}, ${n}) = ${next}`); acc = next; }
      }
      const message: Message | undefined = nums.every((n) => n === 0n)
        ? { tone: 'info', title: 'Every number is 0', text: 'Every whole number divides 0, so there is no greatest one. By convention the GCD and the LCM of zeros are both 0.' }
        : nums.some((n) => n === 0n)
        ? { tone: 'info', title: 'One of the numbers is 0', text: 'Every whole number divides 0, so 0 does not change the GCD. The LCM is 0.' }
        : g === 1n ? { tone: 'info', title: 'These numbers are coprime', text: 'No whole number above 1 divides all of them, so their GCD is 1.' } : undefined;
      return fit({
        stats: [statBig('GCD', g.toString()), statBig('LCM', l.toString()), ['Numbers', fmt(nums.length, 0)]],
        rows, message,
        output: steps.join('\n'),
        outputName: 'gcd-lcm-steps.txt',
      });
    },
  }),

  'exponent-and-root-calculator': () => ({
    input: 'none', live: true,
    options: [dec('x', 'Number (x)', -1e15, 1e15, 2, 0.01), dec('n', 'Power or root (n)', -1e6, 1e6, 10, 0.01)],
    run: (_s, o) => {
      const x = Number(o.x), n = Number(o.n);
      const p = powText(x, n);
      // nth root: x^(1/n). An odd root of a negative number is real (∛−8 = −2); an even one is not.
      let root: number | string, rootNote: string | undefined;
      if (n === 0) { root = 'Not defined'; rootNote = 'There is no 0th root.'; }
      else if (x === 0 && n < 0) { root = 'Not defined'; rootNote = 'A negative root of 0 would mean dividing by 0.'; }
      else if (x < 0 && !(Number.isInteger(n) && Math.abs(n) % 2 === 1)) {
        root = 'Not a real number';
        rootNote = Number.isInteger(n) ? 'An even root of a negative number has no real answer.' : 'A negative number has no real root of a fractional order.';
      } else {
        root = Math.sign(x) * Math.abs(x) ** (1 / n);
        // Tidy exact roots: the 4th root of 16 is 2, not 2.0000000000000004.
        const near = Number(root.toPrecision(12));
        if (Math.abs(near ** n - x) <= Math.abs(root ** n - x)) root = near;
      }
      const rootText = (f: Fmt) => (typeof root === 'number' ? f(root) : root);
      const sqrtText = (f: Fmt) => (x >= 0 ? f(Math.sqrt(x)) : `${f(Math.sqrt(-x))}i`);
      const rows: Row[] = [[`${term(show(x))}^${term(show(n))}`, p.text]];
      // Whole-number powers are also worked out exactly: in the rows when short, as a file when long.
      const exact = Number.isSafeInteger(x) && Number.isInteger(n) && n >= 0 && n * Math.log10(Math.max(2, Math.abs(x))) < 10000
        ? (BigInt(x) ** BigInt(n)).toString() : undefined;
      const exactDigits = exact ? exact.replace('-', '').length : 0;
      if (exact && exactDigits > 15 && exactDigits <= 120) rows.push(['Exact value', exact]);
      rows.push(
        [`${ordinal(n)} root of ${show(x)}`, rootText((v) => show(v))],
        ['Square root', x >= 0 ? sqrtText((v) => show(v)) : `${sqrtText((v) => show(v))}, an imaginary number`],
        ['Cube root', show(Math.cbrt(x))],
        ['x²', powText(x, 2).text],
        ['x³', powText(x, 3).text],
        ['1/x', x === 0 ? 'Not defined' : show(1 / x)],
      );
      const message: Message | undefined = p.error ? { tone: 'warning', title: 'xⁿ has no answer here', text: p.error }
        : x === 0 && n === 0 ? { tone: 'info', title: '0⁰ is taken as 1', text: 'This is the usual convention in algebra and in calculators. There is no 0th root.' }
        : rootNote ? { tone: 'info', title: 'The nth root has no real answer here', text: rootNote } : undefined;
      return fit({
        stats: [stat('Power (xⁿ)', (f) => powText(x, n, f).text), stat('nth root', rootText), stat('Square root', sqrtText), statN('Cube root', Math.cbrt(x))],
        rows, message,
        ...(exact && exactDigits > 120 ? { output: exact, outputName: 'exact-power.txt' } : {}),
      });
    },
  }),

  'logarithm-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'log', [['log', 'Logarithm'], ['pow', 'Inverse (bʸ)']]),
      dec('x', 'Number (x)', -1e300, 1e300, 100, 0.01, '', (o) => o.mode !== 'pow'),
      dec('b', 'Base (b)', -1e6, 1e6, 10, 0.01),
      dec('y', 'Power (y)', -1e6, 1e6, 2, 0.01, '', (o) => o.mode === 'pow'),
    ],
    run: (_s, o) => {
      const b = Number(o.b);
      if (o.mode === 'pow') {
        const y = Number(o.y);
        if (b <= 0) return bad('Use a base above 0', 'bʸ undoes a logarithm, and logarithms only use bases above 0.');
        const p = powText(b, y);
        return fit({
          stats: [stat('bʸ', (f) => powText(b, y, f).text), stat('eʸ', (f) => powText(Math.E, y, f).text), stat('10ʸ', (f) => powText(10, y, f).text)],
          rows: [
            [`${show(b)}^${term(show(y))}`, p.text],
            ['Check', b === 1 ? '1 to any power is 1' : `log base ${show(b)} of ${p.text.replace('≈\u00a0', '')} = ${show(y)}`],
            [`e^${term(show(y))}`, powText(Math.E, y).text],
            [`10^${term(show(y))}`, powText(10, y).text],
          ],
        });
      }
      const x = Number(o.x);
      if (x <= 0) return bad('The number must be above 0', 'Logarithms are only defined for positive numbers.');
      if (b <= 0 || b === 1) return bad('Use a base above 0, other than 1', b === 1 ? 'Every power of 1 is 1, so base 1 cannot reach other numbers.' : 'Logarithms use positive bases.');
      const ln = Math.log(x);
      // Exact for the usual bases: log10(1000) is 3, not 2.9999999999999996.
      const L = b === 10 ? Math.log10(x) : b === 2 ? Math.log2(x) : ln / Math.log(b);
      return fit({
        stats: [statN(`Log base ${show(b)}`, L), statN('ln (base e)', ln), statN('log₁₀', Math.log10(x)), statN('log₂', Math.log2(x))],
        rows: [
          [`Log base ${show(b)} of ${show(x)}`, show(L)],
          ['Check', `${show(b)}^${term(show(L))} = ${powText(b, L).text}`],
          ['Change of base', `ln ${show(x)} ÷ ln ${show(b)} = ${show(ln, 8)} ÷ ${show(Math.log(b), 8)}`],
          ['Natural log, ln (base e ≈ 2.718282)', show(ln)],
          ['Base 10, log₁₀', show(Math.log10(x))],
          ['Base 2, log₂', show(Math.log2(x))],
        ],
      });
    },
  }),

  'modulo-calculator': () => ({
    input: 'none', live: true,
    options: [dec('a', 'Dividend (a)', -1e15, 1e15, 17, 1), dec('n', 'Divisor (n)', -1e15, 1e15, 5, 1)],
    run: (_s, o) => {
      const a = Number(o.a), n = Number(o.n);
      if (n === 0) return bad('The divisor cannot be 0', 'Nothing can be divided into 0 equal parts, so there is no remainder.');
      // Exact with decimals too: both numbers become whole numbers over the same power of ten.
      const sa = toScaled(a), sn = toScaled(n);
      const S = Math.max(sa.s, sn.s);
      const A = sa.v * 10n ** BigInt(S - sa.s), N = sn.v * 10n ** BigInt(S - sn.s);
      const qT = A / N, rT = A - N * qT; // toward zero, like % in JavaScript and C
      const [qF, rF] = rT !== 0n && (rT < 0n) !== (N < 0n) ? [qT - 1n, rT + N] : [qT, rT]; // takes the divisor's sign
      const [qE, rE] = rT < 0n ? (N > 0n ? [qT - 1n, rT + N] : [qT + 1n, rT - N]) : [qT, rT]; // never negative
      const d = (v: bigint) => groupDec(fromScaled(v, S));
      const w = (v: bigint) => group(v.toString());
      const value = (v: bigint) => Number(fromScaled(v, S));
      return fit({
        stats: [statN('a mod n', value(rF)), statN('Remainder', value(rT)), statN('Quotient (toward 0)', Number(qT))],
        rows: [
          ['Mod, with the sign of the divisor (Excel MOD, Python %)', d(rF)],
          ['Remainder, with the sign of the dividend (JavaScript, C and Java %)', d(rT)],
          ['Euclidean mod, never negative', d(rE)],
          ['Quotient rounded toward 0', w(qT)],
          ['Quotient rounded down', w(qF)],
          ...(qE !== qF ? [['Euclidean quotient', w(qE)] as Row] : []),
          ['Check for mod', `${groupDec(fromScaled(A, S))} = ${term(groupDec(fromScaled(N, S)))} × ${term(w(qF))} + ${term(d(rF))}`],
          ['Check for remainder', `${groupDec(fromScaled(A, S))} = ${term(groupDec(fromScaled(N, S)))} × ${term(w(qT))} + ${term(d(rT))}`],
        ],
        message: rT !== rF || rF !== rE
          ? { tone: 'info', title: 'With negative numbers, mod and remainder differ', text: 'Mod takes the sign of the divisor. The remainder takes the sign of the dividend. Both are correct: programs differ in which one they use.' }
          : undefined,
      });
    },
  }),

  'factorial-calculator': () => ({
    input: 'none', live: true,
    options: [num('n', 'Number (n)', 0, 5000, 10)],
    run: (_s, o) => {
      const n = Number(o.n);
      if (!Number.isInteger(n) || n < 0) return bad('Use a whole number from 0 to 5,000', 'Factorials are defined for whole numbers: 0, 1, 2 and so on.');
      if (n > 5000) return bad('Use a whole number from 0 to 5,000', 'Larger factorials have tens of thousands of digits and are slow to work out here.');
      const digits = factorial(n).toString();
      const { mant, exp } = bigSci(digits, 10);
      const rows: Row[] = [[`${n}!`, digits.length <= 60 ? group(digits) : `${mant} × 10${sup(exp)}`]];
      if (n === 0) rows.push(['Why 0! is 1', 'There is exactly one way to arrange nothing, so 0! = 1 by definition.']);
      else rows.push(['Means', n <= 6 ? Array.from({ length: n }, (_, i) => n - i).join(' × ') : `${n} × ${n - 1} × ${n - 2} × … × 2 × 1`]);
      rows.push(['Digits', fmt(digits.length, 0)], ['Trailing zeros', fmt(trailingZeros(n), 0)]);
      return fit({
        stats: [statBig(`${n}!`, digits), ['Digits', fmt(digits.length, 0)], ['Trailing zeros', fmt(trailingZeros(n), 0)]],
        rows,
        output: digits,
        outputName: `factorial-${n}.txt`,
      });
    },
  }),

  'prime-number-checker': () => ({
    input: 'none', live: true,
    options: [txt('n', 'Whole number', '97', 'e.g. 97 or 1000003', undefined, true)],
    run: (_s, o) => {
      const t = String(o.n).trim().replace(/[\s,_']/g, '');
      if (!t) return {};
      if (!/^\+?\d+$/.test(t)) return bad('Enter a whole number', /^[-−]/.test(t) ? 'Prime numbers are whole numbers above 1, so negative numbers are never prime.' : 'Use digits only, for example 97.');
      if (t.replace(/^\+?0*/, '').length > 40) return bad('Use up to 40 digits', 'Longer numbers take too long to test on this device.');
      const n = BigInt(t.replace('+', ''));
      const N = group(n.toString());
      const next = nextPrime(n), prev = prevPrime(n);
      const nextRow: Row = ['Next prime', group(next.toString())];
      const prevRow: Row = ['Previous prime', prev === null ? 'None' : group(prev.toString())];
      if (n < 2n) {
        return fit({
          stats: [['Is it prime?', 'No'], nextRow, prevRow],
          rows: [['Number', N], nextRow],
          message: { tone: 'info', title: `${n} is not a prime number`, text: 'A prime has exactly two divisors, 1 and itself. 0 and 1 do not, so they are not prime.' },
        });
      }
      const prime = isPrime(n);
      const rows: Row[] = [['Number', N]];
      let message: Message;
      if (prime) {
        rows.push(['Prime factorization', `${n} (a prime is its own only prime factor)`], ['Divisors', `1 and ${N}`]);
        message = { tone: 'success', title: `${N} is a prime number`, text: 'It can only be divided evenly by 1 and itself.' };
      } else {
        const f = factorize(n, 700);
        rows.push(['Prime factorization', formatFactors(f)]);
        if (f.rest === 1n) {
          const count = divisorCount(f);
          rows.push(['Number of divisors', fmt(count, 0)]);
          if (count <= 64) rows.push(['Divisors', divisors(f).map((v) => group(v.toString())).join(', ')]);
          const p = f.primes[0][0];
          message = { tone: 'info', title: `${N} is not prime`, text: `It can be divided by ${group(p.toString())}: ${N} = ${group(p.toString())} × ${group((n / p).toString())}.` };
        } else {
          message = { tone: 'warning', title: `${N} is not prime`, text: 'Part of it has very large prime factors that would take too long to find here. The prime test itself is still exact.' };
        }
      }
      rows.push(nextRow);
      if (prev !== null) rows.push(prevRow);
      rows.push(['Test used', n < PROVEN_LIMIT
        ? 'Miller–Rabin with fixed bases, proven exact for every number below 3.3 × 10²⁴'
        : 'Miller–Rabin with 25 bases. At this size it is not a proof, but a wrong answer is extremely unlikely.']);
      return fit({ stats: [['Is it prime?', prime ? 'Yes' : 'No'], nextRow, prevRow], rows, message });
    },
  }),

  'proportion-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('find', 'Find the missing value in A/B = C/D', 'd', [['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', 'D']]),
      dec('a', 'A', -1e15, 1e15, 3, 0.01, '', (o) => o.find !== 'a'),
      dec('b', 'B', -1e15, 1e15, 4, 0.01, '', (o) => o.find !== 'b'),
      dec('c', 'C', -1e15, 1e15, 6, 0.01, '', (o) => o.find !== 'c'),
      dec('d', 'D', -1e15, 1e15, 8, 0.01, '', (o) => o.find !== 'd'),
    ],
    run: (_s, o) => {
      const v = { a: Number(o.a), b: Number(o.b), c: Number(o.c), d: Number(o.d) };
      const find = String(o.find) as keyof typeof v;
      // Cross-multiplying gives A × D = B × C, solved here for the unknown: for D, D = B × C ÷ A.
      const plan = { a: ['b', 'c', 'd'], b: ['a', 'd', 'c'], c: ['a', 'd', 'b'], d: ['b', 'c', 'a'] } as const;
      const [p, q, r] = plan[find];
      const L = find.toUpperCase(), P = p.toUpperCase(), Q = q.toUpperCase(), R = r.toUpperCase();
      // B and D are at the bottom of the fractions: they cannot be 0.
      for (const den of ['b', 'd'] as const) {
        if (den !== find && v[den] === 0) return bad(`${den.toUpperCase()} cannot be 0`, `${den.toUpperCase()} is at the bottom of a fraction, and nothing can be divided by 0.`);
      }
      if (v[r] === 0) {
        // Only possible when B or D is the unknown: then one side is 0 whatever the unknown is.
        if (v[p] * v[q] === 0) return { message: { tone: 'info', title: `Any ${L} works, except 0`, text: `With ${R} = 0 and ${v[p] === 0 ? P : Q} = 0, both sides are 0.` } };
        return bad(`No value of ${L} works`, `With ${R} = 0, one side is 0 and the other is not, whatever ${L} is.`);
      }
      v[find] = (v[p] * v[q]) / v[r];
      if (!Number.isFinite(v[find])) return bad('The answer is too large to show');
      // B or D would have to be 0, which cannot be at the bottom of a fraction: one side is 0, the other is not.
      if ((find === 'b' || find === 'd') && v[find] === 0) {
        const zero = v[p] === 0 ? P : Q;
        return bad(`No value of ${L} works`, `With ${zero} = 0, one side is 0 and the other is not, whatever ${L} is.`);
      }
      const s = (k: keyof typeof v) => show(v[k]);
      return fit({
        stats: [statN(L, v[find]), statN('Each side equals', v.a / v.b)],
        rows: [
          [L, s(find)],
          ['Proportion', `${s('a')}/${s('b')} = ${s('c')}/${s('d')}`],
          ['Worked out', `${L} = ${P} × ${Q} ÷ ${R} = ${term(s(p))} × ${term(s(q))} ÷ ${term(s(r))} = ${s(find)}`],
          ['Cross products', `${term(s('a'))} × ${term(s('d'))} = ${term(s('b'))} × ${term(s('c'))} = ${show(v.a * v.d)}`],
        ],
      });
    },
  }),

  'ratio-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'simplify', [['simplify', 'Simplify'], ['share', 'Split a total']]),
      txt('ratio', 'Ratio', '12:18', 'e.g. 4:6 or 2:3:5'),
      dec('total', 'Total to split', 0, 1e15, 100, 0.01, '', (o) => o.mode === 'share'),
    ],
    run: (_s, o) => {
      const text = String(o.ratio).trim();
      if (!text) return {};
      const parts = text.split(/\s*(?::|∶|\bto\b|\/)\s*/i);
      if (parts.length < 2) return bad('Use a colon between the parts', 'Write a ratio like 4:6 or 2:3:5.');
      if (parts.length > 10) return bad('Too many parts', 'Use up to 10 parts.');
      const values = parts.map((p) => readNumber(p));
      if (values.some((x) => x === null)) return bad('Each part must be a number', 'Write a ratio like 4:6 or 1.5:2.5.');
      const nums = values as number[];
      if (nums.some((x) => x < 0)) return bad('Ratio parts cannot be negative', 'Use 0 or more for every part.');
      if (nums.every((x) => x === 0)) return bad('At least one part must be above 0');
      if (nums.some((x) => x > 1e15)) return bad('A part is too large', 'Use parts up to 10¹⁵.');
      // Decimals become whole numbers over a shared power of ten, then everything is divided by the GCD.
      const scaled = nums.map(toScaled);
      const S = Math.max(...scaled.map((x) => x.s));
      const ints = scaled.map((x) => x.v * 10n ** BigInt(S - x.s));
      const g = ints.reduce((acc, x) => bgcd(acc, x));
      const simple = ints.map((x) => x / g);
      const simpleText = simple.join(':');
      const totalParts = simple.reduce((acc, x) => acc + x, 0n);
      const first = nums[0];
      const unitText = (f: Fmt) => nums.map((x) => f(x / first)).join(':');
      if (o.mode === 'share') {
        const total = Number(o.total);
        const shares = simple.map((x) => (total * Number(x)) / Number(totalParts));
        return fit({
          stats: shares.length <= 4 ? shares.map((x, i) => statN(`Part ${i + 1}`, x)) : [statN('Total', total), ['Parts', fmt(shares.length, 0)]],
          rows: [
            ...shares.map((x, i) => [`Part ${i + 1}`, `${show(x)} (${simple[i]} of ${totalParts} shares)`] as Row),
            ['Ratio in simplest form', simpleText],
            ['One share is worth', show(total / Number(totalParts))],
            ['Check', `${shares.map((x) => show(x)).join(' + ')} = ${show(sum(shares))}`],
          ],
        });
      }
      const rows: Row[] = [
        ['Simplest form', simpleText],
        g === 10n ** BigInt(S)
          ? ['Divided by', 'Nothing: no whole number above 1 divides every part, so it is already in simplest form']
          : ['Divided by', `${groupDec(fromScaled(g, S))}, the largest number that divides every part`],
      ];
      if (first > 0) rows.push(['As 1 : n', unitText((v) => show(v, 6))]);
      if (simple.length === 2 && simple[1] !== 0n) rows.push(['As a fraction', fracText(frac(simple[0], simple[1]))], ['As a decimal', show(nums[0] / nums[1])]);
      simple.forEach((x, i) => rows.push([`Part ${i + 1} share`, `${x} of ${totalParts} (${pct(Number(x) / Number(totalParts))})`]));
      rows.push(['Total shares', totalParts.toString()]);
      return fit({ stats: [['Simplest form', simpleText], ...(first > 0 ? [stat('As 1 : n', unitText)] : []), ['Total shares', totalParts.toString()]], rows });
    },
  }),

  'quadratic-equation-solver': () => ({
    input: 'none', live: true,
    options: [dec('a', 'a', -1e9, 1e9, 1, 0.01), dec('b', 'b', -1e9, 1e9, -3, 0.01), dec('c', 'c', -1e9, 1e9, 2, 0.01)],
    run: (_s, o) => {
      const a = Number(o.a), b = Number(o.b), c = Number(o.c);
      const equation = `${polyText(a, b, c)} = 0`;
      if (a === 0) {
        if (b === 0) {
          return {
            rows: [['Equation', equation]],
            message: c === 0 ? { tone: 'info', title: 'Every number is a solution', text: 'With a, b and c all 0, the equation reads 0 = 0.' } : { tone: 'danger', title: 'No solution', text: `With a and b both 0, the equation reads ${show(c)} = 0, which is never true.` },
          };
        }
        const x = -c / b || 0;
        return fit({
          stats: [statN('Root', x)],
          rows: [['Equation', equation], ['Root', `x = ${MINUS}c ÷ b = ${show(x)}`]],
          message: { tone: 'info', title: 'With a = 0 this is not a quadratic', text: 'It is the straight line bx + c = 0, which has one root.' },
        });
      }
      const q = solveQuadratic(a, b, c);
      const [h, k] = q.vertex;
      const kinds = { two: 'two real roots', one: 'one repeated root', complex: 'no real roots, but two complex roots' };
      const cx = q.complex;
      const rootStats: Row[] = cx
        ? [stat('Root 1', (f) => `${f(cx.re)} + ${f(cx.im)}i`), stat('Root 2', (f) => `${f(cx.re)} ${MINUS} ${f(cx.im)}i`)]
        : q.kind === 'one' ? [statN('Root', q.roots[0])] : [statN('Root 1', q.roots[0]), statN('Root 2', q.roots[1])];
      const rootRows: Row[] = cx
        ? [['Root 1', `${show(cx.re)} + ${show(cx.im)}i`], ['Root 2', `${show(cx.re)} ${MINUS} ${show(cx.im)}i`]]
        : q.roots.map((r, i) => [q.kind === 'one' ? 'Root' : `Root ${i + 1}`, show(r)] as Row);
      const rows: Row[] = [
        ['Equation', equation],
        ['Discriminant', `b² ${MINUS} 4ac = ${show(q.disc)}, so ${kinds[q.kind]}`],
        ...rootRows,
        ['Exact roots', q.exact],
      ];
      if (q.factored) rows.push(['Factored form', `${q.factored} = 0`]);
      rows.push(
        ['Vertex', `(${show(h)}, ${show(k)})`],
        ['Axis of symmetry', `x = ${show(h)}`],
        ['Opens', a > 0 ? 'Upward (a > 0): the vertex is the lowest point' : 'Downward (a < 0): the vertex is the highest point'],
        ['Crosses the y-axis at', `(0, ${show(c)})`],
        ['Sum of roots', `${MINUS}b ÷ a = ${show(-b / a || 0)}`],
        ['Product of roots', `c ÷ a = ${show(c / a)}`],
      );
      return fit({
        stats: [statN('Discriminant', q.disc), ...rootStats, stat('Vertex', (f) => `(${f(h)}, ${f(k)})`)],
        rows,
        message: cx ? { tone: 'info', title: 'No real roots', text: 'The curve does not cross the x-axis. The roots are complex numbers, written with i, the square root of -1.' } : undefined,
      });
    },
  }),

  'percentage-change-calculator': () => ({
    input: 'none', live: true,
    options: [dec('from', 'Old value', -1e15, 1e15, 80, 0.01), dec('to', 'New value', -1e15, 1e15, 100, 0.01)],
    run: (_s, o) => {
      const x = Number(o.from), y = Number(o.to);
      const diff = y - x;
      const avg = (Math.abs(x) + Math.abs(y)) / 2;
      const pdiff = avg === 0 ? 0 : (Math.abs(diff) / avg) * 100;
      const pdStat = stat('Percentage difference', (f) => `${f(pdiff)}%`);
      const pdRow: Row = ['Percentage difference', avg === 0 ? '0%, both values are 0' : `${show(pdiff)}%: the gap ${show(Math.abs(diff))} ÷ the average size ${show(avg)}`];
      if (x === 0 && y === 0) {
        return { stats: [['Difference', '0'], ['Percentage difference', '0%']], rows: [['Difference', '0'], pdRow], message: { tone: 'info', title: 'No change', text: 'Both values are 0.' } };
      }
      if (x === 0) {
        return fit({
          stats: [stat('Difference', (f) => signed(diff, f)), pdStat],
          rows: [['Difference', signed(diff, (v) => show(v))], pdRow],
          message: { tone: 'warning', title: 'A change from 0 has no percentage', text: 'Any rise from nothing would be an endless percentage. The difference and the percentage difference still work.' },
        });
      }
      const change = (diff / Math.abs(x)) * 100;
      const words = diff === 0 ? 'No change' : `${diff > 0 ? 'An increase' : 'A decrease'} of ${show(Math.abs(change))}%`;
      const rows: Row[] = [
        ['Change', words],
        ['Worked out', `(${show(y)} ${MINUS} ${term(show(x))}) ÷ ${show(Math.abs(x))} × 100 = ${signed(change, (v) => show(v))}%`],
        ['Difference', signed(diff, (v) => show(v))],
        ['Multiplier', `× ${show(y / x)}`],
        pdRow,
      ];
      if (y !== 0) rows.push(['Going back from new to old', `${signed(((x - y) / Math.abs(y)) * 100, (v) => show(v))}%`]);
      return fit({
        stats: [stat('Change', (f) => `${signed(change, f)}%`), stat('Difference', (f) => signed(diff, f)), pdStat],
        rows,
        message: x < 0 ? { tone: 'info', title: 'The old value is negative', text: 'The change is measured against its size, so a rise from -50 to -25 counts as an increase of 50%.' } : undefined,
      });
    },
  }),

  'roman-numeral-converter': () => ({
    input: 'none', live: true,
    options: [txt('value', 'Number or Roman numeral', '2026', 'e.g. 1987 or MCMLXXXVII', undefined, true)],
    run: (_s, o) => {
      const raw = String(o.value).trim();
      if (!raw) return {};
      const digits = raw.replace(/[\s,]/g, '');
      const built = (n: number) => romanParts(n).map(([r, v]) => `${r} (${fmt(v, 0)})`).join(' + ');
      if (/^\d+$/.test(digits)) {
        const n = Number(digits);
        if (n < 1 || n > 3999) return bad('Use a number from 1 to 3,999', n === 0 ? 'The Romans had no numeral for zero.' : 'Standard Roman numerals stop at 3,999, which is MMMCMXCIX.');
        const r = toRoman(n);
        return fit({ stats: [['Roman numeral', r]], rows: [['Roman numeral', r], ['Lower case', r.toLowerCase()], ['Number', fmt(n, 0)], ['How it is built', built(n)]] });
      }
      if (/^[-−+]?(?:\d+\.?\d*|\.\d+)$/.test(digits)) return bad('Use a whole number from 1 to 3,999', 'Roman numerals have no negative numbers, fractions or zero.');
      const read = fromRoman(raw);
      if (!read) return bad('Enter a number or a Roman numeral', 'Roman numerals use only the letters I, V, X, L, C, D and M.');
      const S = raw.toUpperCase();
      if (read.value < 1 || read.value > 3999 || !read.standard) return bad(`${S} is not a valid Roman numeral`, 'Standard Roman numerals run from I (1) to MMMCMXCIX (3,999).');
      const rows: Row[] = [['Number', fmt(read.value, 0)], ['Standard form', read.standard], ['How it is built', built(read.value)]];
      if (!read.valid) {
        return fit({ stats: [['Reads as', fmt(read.value, 0)]], rows, message: { tone: 'warning', title: `${S} is not written the standard way`, text: `Read letter by letter it gives ${fmt(read.value, 0)}, which is normally written ${read.standard}.` } });
      }
      return fit({ stats: [['Number', fmt(read.value, 0)]], rows });
    },
  }),

  'statistics-calculator': () => ({
    input: 'text',
    placeholder: 'Type or paste your data: numbers separated by commas, spaces or new lines',
    sample: '4, 8, 15, 16, 23, 42, 8, 11, 19, 27',
    options: [sel('quartiles', 'Quartile method', 'inc', [['inc', 'Inclusive (Excel QUARTILE.INC)'], ['exc', 'Exclusive (Excel QUARTILE.EXC)'], ['halves', 'Median of each half']])],
    run: (s, o) => {
      const list = readList(s);
      if (!list.ok) return list.result;
      const x = summarize(list.nums);
      const [q1, q3] = quartiles(x.sorted, String(o.quartiles) as QuartileMethod);
      const quartOk = Number.isFinite(q1) && Number.isFinite(q3);
      const iqr = q3 - q1;
      const mode = modeParts(list.nums);
      const needTwo = 'Needs 2 or more values', needThree = 'Needs 3 or more values for this method';
      // Label, value shown, and the raw number for the downloadable table.
      const table: [string, string, number | null][] = [
        ['Count', fmt(x.n, 0), x.n],
        ['Sum', show(x.sum), x.sum],
        ['Mean', show(x.mean), x.mean],
        ['Median', show(x.median), x.median],
        ['Mode', mode.row, null],
        ['Smallest', show(x.min), x.min],
        ['Largest', show(x.max), x.max],
        ['Range', show(x.max - x.min), x.max - x.min],
        ['First quartile (Q1)', quartOk ? show(q1) : needThree, quartOk ? q1 : null],
        ['Third quartile (Q3)', quartOk ? show(q3) : needThree, quartOk ? q3 : null],
        ['Interquartile range (IQR)', quartOk ? show(iqr) : needThree, quartOk ? iqr : null],
        ['Sample variance', x.n > 1 ? show(x.sampleVar) : needTwo, x.n > 1 ? x.sampleVar : null],
        ['Sample standard deviation', x.n > 1 ? show(x.sampleSd) : needTwo, x.n > 1 ? x.sampleSd : null],
        ['Population variance', show(x.popVar), x.popVar],
        ['Population standard deviation', show(x.popSd), x.popSd],
      ];
      const rows: Row[] = table.map(([k, v]) => [k, v]);
      if (quartOk && x.n >= 4) {
        const lo = q1 - 1.5 * iqr, hi = q3 + 1.5 * iqr;
        const out = x.sorted.filter((v) => v < lo || v > hi);
        rows.push(['Outliers (beyond 1.5 × IQR from the quartiles)', out.length ? preview(out.map((v) => show(v)), 10) : 'None']);
      }
      return fit({
        stats: [statN('Mean', x.mean), statN('Median', x.median), ...(x.n > 1 ? [statN('SD (sample)', x.sampleSd)] : []), ['Count', fmt(x.n, 0)]],
        rows,
        output: ['Measure\tValue', ...table.map(([k, v, raw]) => `${k}\t${raw === null ? v : plain(raw)}`)].join('\n'),
        outputName: 'statistics.tsv',
        message: list.note ?? (!quartOk ? { tone: 'info', title: 'Quartiles need more data', text: 'The exclusive method needs at least 3 values. Choose another method or add more numbers.' } : undefined),
      });
    },
  }),

  'standard-deviation-calculator': () => ({
    input: 'text',
    placeholder: 'Type or paste numbers, separated by commas, spaces or new lines',
    sample: '2, 4, 4, 4, 5, 5, 7, 9',
    options: [seg('kind', 'Your numbers are', 'sample', [['sample', 'A sample'], ['population', 'A population']])],
    run: (s, o) => {
      const list = readList(s);
      if (!list.ok) return list.result;
      const x = summarize(list.nums);
      const sample = o.kind === 'sample';
      if (sample && x.n < 2) return bad('A sample needs at least 2 numbers', 'With one number, choose "A population", or add more numbers.');
      const v = sample ? x.sampleVar : x.popVar, sd = Math.sqrt(v);
      const steps = [
        `Step 1. Mean = sum ÷ count = ${plain(x.sum)} ÷ ${x.n} = ${plain(x.mean)}`,
        '',
        'Step 2. Take the mean away from each value and square the result:',
        'Value\tValue − mean\t(Value − mean)²',
        ...list.nums.slice(0, 1000).map((n) => `${plain(n)}\t${plain(n - x.mean)}\t${plain((n - x.mean) ** 2)}`),
        ...(x.n > 1000 ? [`(${fmt(x.n - 1000, 0)} more values are counted but not listed here)`] : []),
        '',
        `Step 3. Add up the squares: ${plain(x.ss)}`,
        `Step 4. Variance = ${plain(x.ss)} ÷ ${sample ? `(${x.n} − 1)` : x.n} = ${plain(v)}. ${sample ? 'A sample divides by n − 1.' : 'A whole population divides by n.'}`,
        `Step 5. Standard deviation = √${plain(v)} = ${plain(sd)}`,
      ];
      return fit({
        stats: [statN('Standard deviation', sd), statN('Variance', v), statN('Mean', x.mean), ['Count', fmt(x.n, 0)]],
        rows: [
          ['Sample standard deviation (÷ n − 1)', x.n > 1 ? show(x.sampleSd) : 'Needs 2 or more values'],
          ['Population standard deviation (÷ n)', show(x.popSd)],
          ['Sample variance', x.n > 1 ? show(x.sampleVar) : 'Needs 2 or more values'],
          ['Population variance', show(x.popVar)],
          ['Mean', show(x.mean)],
          ['Sum of squares', show(x.ss)],
          ['Which to use', sample ? 'Sample: your numbers are some of a larger group, such as a survey.' : 'Population: your numbers are every member of the group, not a part of it.'],
        ],
        output: steps.join('\n'),
        outputName: 'standard-deviation-steps.txt',
        message: list.note,
      });
    },
  }),

  'percentile-calculator': () => ({
    input: 'text',
    placeholder: 'Type or paste your data: numbers separated by commas, spaces or new lines',
    sample: '55, 61, 67, 70, 72, 75, 78, 81, 84, 90, 93, 97',
    options: [dec('p', 'Percentile (0 to 100)', 0, 100, 90, 1), txt('value', 'Percentile rank of', '', 'Optional, e.g. 80')],
    run: (s, o) => {
      const list = readList(s);
      if (!list.ok) return list.result;
      const sorted = [...list.nums].sort((a, b) => a - b);
      const n = sorted.length;
      const p = Number(o.p);
      const at = quantile(sorted, p / 100);
      const h = (n - 1) * (p / 100);
      const lo = Math.floor(h + 1e-12), hi = Math.min(n - 1, lo + 1);
      const label = `${ordinal(p)} percentile`;
      const stats: Row[] = [statN(label, at)];
      const rows: Row[] = [
        [label, show(at)],
        ['Position in sorted order', `${fmt(h + 1, 4)} of ${fmt(n, 0)}`],
        ['Worked out from', lo === hi || h - lo < 1e-12 ? `the value at position ${lo + 1}, ${show(sorted[lo])}` : `${show(sorted[lo])} and ${show(sorted[hi])}, ${fmt((h - lo) * 100, 2)}% of the way between them`],
        ['Method', 'Linear interpolation between the closest ranks, like Excel PERCENTILE.INC'],
      ];
      let message = list.note;
      const vText = String(o.value).trim();
      if (vText) {
        const v = readNumber(vText);
        if (v === null) message ??= { tone: 'warning', title: 'The value for the rank is not a number', text: 'Type a number such as 80, or leave the box empty.' };
        else {
          const r = percentileRank(sorted, v);
          stats.push(stat(`Rank of ${show(v)}`, (f) => `${f(r.rank)}%`));
          rows.push(
            [`Percentile rank of ${show(v)}`, `${show(r.rank)}%`],
            ['Meaning', `About ${show(r.rank, 4)}% of the values are below ${show(v)}, counting values equal to it as half.`],
            [`Values below ${show(v)}`, fmt(r.below, 0)],
            [`Values equal to ${show(v)}`, fmt(r.equal, 0)],
          );
        }
      }
      stats.push(['Count', fmt(n, 0)]);
      const common = [1, 5, 10, 25, 50, 75, 90, 95, 99];
      return fit({
        stats, rows, message,
        output: ['Percentile\tValue', ...common.map((c) => `${ordinal(c)}\t${plain(quantile(sorted, c / 100))}`)].join('\n'),
        outputName: 'percentiles.tsv',
      });
    },
  }),

  'random-color-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      num('count', 'How many', 1, 50, 6),
      sel('style', 'Kind of colour', 'any', [['any', 'Any colour'], ['vivid', 'Vivid'], ['pastel', 'Pastel'], ['muted', 'Muted'], ['dark', 'Dark'], ['greys', 'Greys']]),
    ],
    run: (_s, o) => {
      const count = Math.round(Number(o.count));
      if (!(count >= 1 && count <= 50)) return bad('Choose from 1 to 50 colours');
      const seen = new Set<string>();
      const colours: RGB[] = [];
      for (let tries = 0; colours.length < count && tries < count * 50; tries++) {
        const c = randomColour(String(o.style));
        const hex = hexOf(c);
        if (!seen.has(hex)) { seen.add(hex); colours.push(c); }
      }
      const codes = (c: RGB) => { const [h, s, l] = rgbToHsl(c); return [hexOf(c), `rgb(${c.join(', ')})`, `hsl(${h}, ${s}%, ${l}%)`]; };
      const [hex, rgb, hsl] = codes(colours[0]);
      return {
        swatch: hex,
        stats: [[colours.length === 1 ? 'Colour' : 'First colour', hex]],
        rows: [['HEX', hex], ['RGB', rgb], ['HSL', hsl]],
        output: colours.map((c) => codes(c).join('\t')).join('\n'),
        outputName: 'random-colors.txt',
      };
    },
  }),

  'random-name-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      num('count', 'How many', 1, 100, 10),
      seg('show', 'Show', 'both', [['names', 'Names'], ['users', 'Usernames'], ['both', 'Both']]),
    ],
    run: (_s, o) => {
      const count = Math.round(Number(o.count));
      if (!(count >= 1 && count <= 100)) return bad('Choose from 1 to 100 names');
      const seen = new Set<string>();
      const lines: string[] = [];
      while (lines.length < count) {
        const first = FIRST_NAMES[randomBelow(FIRST_NAMES.length)], last = LAST_NAMES[randomBelow(LAST_NAMES.length)];
        const full = `${first} ${last}`;
        if (seen.has(full)) continue;
        seen.add(full);
        const user = username(first, last);
        lines.push(o.show === 'names' ? full : o.show === 'users' ? user : `${full}\t${user}`);
      }
      return {
        output: lines.join('\n'),
        outputName: 'random-names.txt',
        rows: [['Made from', `${FIRST_NAMES.length} first names and ${LAST_NAMES.length} surnames, paired at random. Any match with a real person is chance.`]],
      };
    },
  }),

  'random-picker': () => ({
    input: 'text',
    placeholder: 'One name or item per line',
    sample: 'Asha\nBen\nCarmen\nDmitri\nEmeka\nFatima\nGiulia\nHiro',
    options: [
      seg('mode', 'Do', 'pick', [['pick', 'Pick winners'], ['shuffle', 'Shuffle the list']]),
      num('count', 'How many winners', 1, 1000, 1, '', (o) => o.mode === 'pick'),
      tog('unique', 'Count repeated lines once', false),
      num('draw', 'Draw number', 1, 1_000_000, 1),
    ],
    run: (s, o) => {
      let items = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!items.length) return {};
      const total = items.length;
      if (o.unique) items = [...new Set(items)];
      const repeats: Row[] = total !== items.length ? [['Repeated lines left out', fmt(total - items.length, 0)]] : [];
      const shuffled = shuffle(items);
      const again = `Draw ${fmt(Number(o.draw), 0)}. To draw again, change the draw number.`;
      if (o.mode === 'shuffle') {
        return {
          output: shuffled.join('\n'),
          outputName: 'shuffled.txt',
          rows: [['Entries', fmt(items.length, 0)], ...repeats],
          message: { tone: 'info', title: 'The list is shuffled', text: again },
        };
      }
      const k = Math.round(Number(o.count));
      if (k > items.length) return bad('Not enough entries', `There ${items.length === 1 ? 'is only 1 entry' : `are only ${items.length} entries`}, so up to ${items.length} can be picked.`);
      const winners = shuffled.slice(0, k);
      return fit({
        stats: k === 1 ? [['Winner', winners[0]]] : [['Winners', fmt(k, 0)], ['Entries', fmt(items.length, 0)]],
        output: winners.map((w, i) => (k === 1 ? w : `${i + 1}. ${w}`)).join('\n'),
        outputName: 'winners.txt',
        rows: [
          ['Entries', fmt(items.length, 0)],
          ['Chance for each entry', `${fmt(k, 0)} in ${fmt(items.length, 0)} (${pct(k / items.length)})`],
          ...repeats,
        ],
        message: { tone: 'info', title: k === 1 ? 'A winner is picked' : `${fmt(k, 0)} winners are picked, no one twice`, text: again },
      });
    },
  }),
};
