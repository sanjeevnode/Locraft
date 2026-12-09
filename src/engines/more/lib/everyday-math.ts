// Pure maths for the everyday-math batch: number lists, statistics, exact integer and fraction maths,
// primes, Roman numerals and quadratics. No DOM here, so it is unit tested directly.
import { fmt } from '../../calc';

// ---------- showing numbers ----------

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
/** 12 → "¹²", -7 → "⁻⁷". */
export const sup = (n: number | bigint | string) => String(n).replace(/[0-9-]/g, (c) => SUP[c]);

/**
 * A number for people: grouped digits, about `sig` significant figures, and "× 10ⁿ" when it is very
 * large or very small. Never shows NaN, Infinity or "-0".
 */
export function show(n: number, sig = 10): string {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e15 || a < 1e-6) return sci(n, sig);
  const intDigits = Math.floor(Math.log10(a)) + 1;
  const s = fmt(n, Math.max(0, Math.min(12, sig - intDigits)));
  return s === '-0' ? '0' : s;
}

/** Scientific form: 1.5e21 → "1.5 × 10²¹". */
export function sci(n: number, sig = 10): string {
  const [m, e] = n.toExponential(Math.max(0, Math.min(sig, 16) - 1)).split('e');
  const mant = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
  return Number(e) === 0 ? mant : `${mant} × 10${sup(Number(e))}`;
}

/** "12345678" → "12,345,678" (a sign is kept). */
export function group(digits: string): string {
  const neg = digits.startsWith('-');
  const d = neg ? digits.slice(1) : digits;
  return (neg ? '-' : '') + d.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** A big whole number: grouped when it is short, "1.2345678 × 10⁴⁰" when it is long. */
export function showBig(v: bigint, maxDigits = 15): string {
  const s = v.toString();
  const neg = s.startsWith('-');
  const d = neg ? s.slice(1) : s;
  if (d.length <= maxDigits) return group(s);
  const { mant, exp } = bigSci(d, 8);
  return `${neg ? '-' : ''}${mant} × 10${sup(exp)}`;
}

/** A long digit string as a rounded mantissa and power of ten: "123456…" (40 digits) → 1.2345679 and 39. */
export function bigSci(digits: string, sig = 8): { mant: string; exp: number } {
  let exp = digits.length - 1;
  let head = digits.slice(0, sig);
  if (digits.length > sig && Number(digits[sig]) >= 5) {
    head = (BigInt(head) + 1n).toString();
    if (head.length > sig) { head = head.slice(0, sig); exp++; } // 9.99… rounds up to 10
  }
  const mant = head.length > 1 ? `${head[0]}.${head.slice(1)}`.replace(/\.?0+$/, '') : head;
  return { mant, exp };
}

/** 1 → "1st", 2 → "2nd", 12 → "12th", 22.5 → "22.5th". */
export function ordinal(n: number): string {
  const s = fmt(n, 4);
  if (!Number.isInteger(n)) return `${s}th`;
  const t = Math.abs(n) % 100, u = Math.abs(n) % 10;
  if (t >= 11 && t <= 13) return `${s}th`;
  return `${s}${u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'}`;
}

// ---------- reading numbers ----------

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
/** Reads one number written the usual way ("-2.5", ".5", "1e6"). Unicode minus is accepted. */
export function readNumber(s: string): number | null {
  const t = s.trim().replace(/−/g, '-');
  if (!NUMBER.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Numbers separated by commas, semicolons, spaces or new lines. Anything else is listed in `bad`. */
export function parseNumbers(s: string): { nums: number[]; bad: string[] } {
  const nums: number[] = [], bad: string[] = [];
  for (const raw of s.split(/[\s,;]+/)) {
    if (!raw) continue;
    const n = readNumber(raw);
    if (n === null) bad.push(raw); else nums.push(n);
  }
  return { nums, bad };
}

/** Whole numbers for BigInt maths (any length). Decimals and words go into `bad`. */
export function parseIntegers(s: string): { nums: bigint[]; bad: string[] } {
  const nums: bigint[] = [], bad: string[] = [];
  for (const raw of s.split(/[\s,;]+/)) {
    if (!raw) continue;
    const t = raw.replace(/−/g, '-');
    if (/^[+-]?\d+$/.test(t)) nums.push(BigInt(t.replace('+', ''))); else bad.push(raw);
  }
  return { nums, bad };
}

/** A decimal number as an exact scaled integer: 12.5 → { v: 125n, s: 1 } (value = v / 10^s). */
export function toScaled(x: number): { v: bigint; s: number } {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(x));
  if (!m) throw new Error(`Not a number: ${x}`);
  let digits = m[2] + (m[3] ?? '');
  let s = (m[3] ?? '').length - Number(m[4] ?? 0);
  if (s < 0) { digits += '0'.repeat(-s); s = 0; }
  return { v: BigInt(m[1] + digits), s };
}

/** A scaled integer back as a plain decimal string: (125n, 1) → "12.5". */
export function fromScaled(v: bigint, s: number): string {
  if (s <= 0) return v.toString();
  const neg = v < 0n;
  const d = (neg ? -v : v).toString().padStart(s + 1, '0');
  const int = d.slice(0, -s), frac = d.slice(-s).replace(/0+$/, '');
  return `${neg ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}

// ---------- statistics ----------

/** A sum that keeps the small parts (Neumaier), so 0.1 + 0.2 + … adds up as people expect. */
export function sum(xs: number[]): number {
  let s = 0, c = 0;
  for (const x of xs) {
    const t = s + x;
    c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s;
    s = t;
  }
  return s + c;
}

export function median(sorted: number[]): number {
  const n = sorted.length, m = n >> 1;
  return n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

/** The values that appear most often (none when every value appears once). */
export function modes(xs: number[]): { values: number[]; count: number } {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  const count = Math.max(0, ...counts.values());
  if (count < 2) return { values: [], count: 1 };
  return { values: [...counts].filter(([, c]) => c === count).map(([v]) => v).sort((a, b) => a - b), count };
}

export type QuartileMethod = 'inc' | 'exc' | 'halves';
/**
 * The value at fraction p (0–1) of sorted data.
 * inc: linear interpolation between closest ranks (Excel PERCENTILE.INC, QUARTILE.INC).
 * exc: Excel PERCENTILE.EXC, which needs p between 1/(n+1) and n/(n+1); NaN outside that.
 */
export function quantile(sorted: number[], p: number, method: 'inc' | 'exc' = 'inc'): number {
  const n = sorted.length;
  if (!n) return NaN;
  const h = method === 'inc' ? (n - 1) * p : (n + 1) * p - 1;
  if (h < 0 || h > n - 1 + 1e-12) return NaN;
  const lo = Math.floor(h + 1e-12), frac = h - lo;
  if (lo >= n - 1) return sorted[n - 1];
  return sorted[lo] + (frac > 1e-12 ? frac * (sorted[lo + 1] - sorted[lo]) : 0);
}

/** First and third quartiles by the chosen method. */
export function quartiles(sorted: number[], method: QuartileMethod): [number, number] {
  if (method === 'halves') {
    const n = sorted.length, half = n >> 1;
    if (n < 2) return [sorted[0], sorted[0]];
    return [median(sorted.slice(0, half)), median(sorted.slice(n - half))];
  }
  return [quantile(sorted, 0.25, method), quantile(sorted, 0.75, method)];
}

export interface Summary {
  n: number; sum: number; mean: number; median: number; min: number; max: number;
  /** Sum of squared differences from the mean. */
  ss: number;
  popVar: number; popSd: number;
  /** NaN when there is only one value. */
  sampleVar: number; sampleSd: number;
  sorted: number[];
}

export function summarize(xs: number[]): Summary {
  const n = xs.length;
  const sorted = [...xs].sort((a, b) => a - b);
  const total = sum(xs);
  const mean = total / n;
  const ss = sum(xs.map((x) => (x - mean) ** 2));
  const popVar = ss / n, sampleVar = n > 1 ? ss / (n - 1) : NaN;
  return { n, sum: total, mean, median: median(sorted), min: sorted[0], max: sorted[n - 1], ss, popVar, popSd: Math.sqrt(popVar), sampleVar, sampleSd: Math.sqrt(sampleVar), sorted };
}

/** Percentile rank: the share of values below v, counting values equal to v as half. */
export function percentileRank(sorted: number[], v: number): { rank: number; below: number; equal: number } {
  let below = 0, equal = 0;
  for (const x of sorted) { if (x < v) below++; else if (x === v) equal++; }
  return { rank: ((below + equal / 2) / sorted.length) * 100, below, equal };
}

// ---------- whole numbers (BigInt) ----------

export const babs = (a: bigint) => (a < 0n ? -a : a);

export function bgcd(a: bigint, b: bigint): bigint {
  a = babs(a); b = babs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}

export function blcm(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  return babs((a / bgcd(a, b)) * b);
}

export function modpow(base: bigint, exp: bigint, m: bigint): bigint {
  let r = 1n;
  base %= m;
  while (exp > 0n) {
    if (exp & 1n) r = (r * base) % m;
    base = (base * base) % m;
    exp >>= 1n;
  }
  return r;
}

/** Integer square root: the largest r with r² ≤ n. */
export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new Error('Negative');
  if (n < 2n) return n;
  // Newton's method from a power of two above the root comes down to it and stops there.
  let x = 1n << BigInt((n.toString(2).length >> 1) + 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

const MR_BASES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];
const MR_EXTRA = [43n, 47n, 53n, 59n, 61n, 67n, 71n, 73n, 79n, 83n, 89n, 97n];
/** Below this, Miller–Rabin with the prime bases up to 41 is proven to give the right answer (it covers all of 2⁶⁴). */
export const PROVEN_LIMIT = 3317044064679887385961981n;

/** Miller–Rabin. Deterministic below PROVEN_LIMIT; above it, 25 bases make a wrong answer vanishingly unlikely. */
export function isPrime(n: bigint): boolean {
  if (n < 2n) return false;
  for (const p of MR_BASES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n, r = 0;
  while (!(d & 1n)) { d >>= 1n; r++; }
  const bases = n < PROVEN_LIMIT ? MR_BASES : [...MR_BASES, ...MR_EXTRA];
  outer: for (const a of bases) {
    let x = modpow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    for (let i = 1; i < r; i++) {
      x = (x * x) % n;
      if (x === n - 1n) continue outer;
    }
    return false;
  }
  return true;
}

export function nextPrime(n: bigint): bigint {
  if (n < 2n) return 2n;
  let c = n + 1n;
  if (c > 2n && !(c & 1n)) c++;
  while (!isPrime(c)) c += c === 2n ? 1n : 2n;
  return c;
}

/** The largest prime below n, or null when there is none (n ≤ 2). */
export function prevPrime(n: bigint): bigint | null {
  if (n <= 2n) return null;
  if (n === 3n) return 2n;
  let c = n - 1n;
  if (!(c & 1n)) c--;
  while (c > 2n && !isPrime(c)) c -= 2n;
  return c;
}

/** Pollard–Brent rho: a non-trivial factor of the odd composite n, or null when time runs out. */
function rho(n: bigint, deadline: number): bigint | null {
  for (let c = 1n; c < 64n; c++) {
    const f = (v: bigint) => (v * v + c) % n;
    let y = 2n, x = 2n, ys = 2n, g = 1n, q = 1n, r = 1;
    const m = 64;
    do {
      x = y;
      for (let i = 0; i < r; i++) y = f(y);
      let k = 0;
      while (k < r && g === 1n) {
        ys = y;
        const steps = Math.min(m, r - k);
        for (let i = 0; i < steps; i++) { y = f(y); q = (q * babs(x - y)) % n; }
        g = bgcd(q, n);
        k += m;
        if (Date.now() > deadline) return null;
      }
      r *= 2;
    } while (g === 1n);
    if (g === n) {
      do { ys = f(ys); g = bgcd(babs(x - ys), n); } while (g === 1n);
    }
    if (g !== n) return g;
  }
  return null;
}

export interface Factored {
  /** Prime → exponent, smallest prime first. */
  primes: [bigint, number][];
  /** A part that could not be split in the time allowed (1n when fully factored). */
  rest: bigint;
}

/** Prime factors of |n| (n ≥ 2), with a time budget so very hard numbers do not freeze the page. */
export function factorize(n: bigint, budgetMs = 600): Factored {
  const found = new Map<bigint, number>();
  const add = (p: bigint) => found.set(p, (found.get(p) ?? 0) + 1);
  let m = babs(n), rest = 1n;
  for (let p = 2n; p < 1000n && p * p <= m; p += p === 2n ? 1n : 2n) {
    while (m % p === 0n) { add(p); m /= p; }
  }
  const deadline = Date.now() + budgetMs;
  const stack = m > 1n ? [m] : [];
  while (stack.length) {
    const k = stack.pop()!;
    if (k === 1n) continue;
    if (isPrime(k)) { add(k); continue; }
    const s = isqrt(k);
    if (s * s === k) { stack.push(s, s); continue; }
    const d = rho(k, deadline);
    if (d === null) { rest *= k; continue; }
    stack.push(d, k / d);
  }
  return { primes: [...found].sort((a, b) => (a[0] < b[0] ? -1 : 1)), rest };
}

/** "2³ × 3² × 5". */
export function formatFactors(f: Factored): string {
  const parts = f.primes.map(([p, e]) => `${p}${e > 1 ? sup(e) : ''}`);
  if (f.rest > 1n) parts.push(`${f.rest} (not split further)`);
  return parts.join(' × ');
}

/** Number of divisors from a full factorization. */
export const divisorCount = (f: Factored) => f.primes.reduce((c, [, e]) => c * (e + 1), 1);

/** Every divisor, smallest first (only call when divisorCount is small). */
export function divisors(f: Factored): bigint[] {
  let out = [1n];
  for (const [p, e] of f.primes) {
    const next: bigint[] = [];
    for (const d of out) { let pk = 1n; for (let i = 0; i <= e; i++) { next.push(d * pk); pk *= p; } }
    out = next;
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// ---------- factorials ----------

function productRange(a: number, b: number): bigint {
  if (b - a < 24) {
    let p = 1n;
    for (let i = a; i <= b; i++) p *= BigInt(i);
    return p;
  }
  const m = (a + b) >> 1;
  return productRange(a, m) * productRange(m + 1, b);
}

/** n! exactly. Splitting the product in halves keeps the big multiplications balanced and fast. */
export const factorial = (n: number): bigint => (n < 2 ? 1n : productRange(2, n));

/** Zeros at the end of n! (Legendre: how many times 5 divides it). */
export function trailingZeros(n: number): number {
  let z = 0;
  for (let p = 5; p <= n; p *= 5) z += Math.floor(n / p);
  return z;
}

// ---------- fractions ----------

/** A fraction in lowest terms with a positive denominator. */
export interface Frac { n: bigint; d: bigint }

export function frac(n: bigint, d: bigint): Frac {
  if (d === 0n) throw new Error('Zero denominator');
  if (d < 0n) { n = -n; d = -d; }
  const g = bgcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

const FRACTION_HELP = 'Write a fraction like 3/4, a mixed number like 1 1/2, a whole number or a decimal like 0.75.';
/** Reads "3/4", "-1 1/2", "5", "0.75" or "-.5" exactly. Returns an error message when it cannot. */
export function parseFraction(input: string, maxDigits = 30): Frac | string {
  const s = input.trim().replace(/−/g, '-').replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
  if (!s) return 'Enter a number.';
  if ((s.match(/\d/g) ?? []).length > maxDigits) return `Use up to ${maxDigits} digits in each number.`;
  let m = /^([+-]?)(\d+) (\d+)\/(\d+)$/.exec(s);
  if (m) {
    const [, sign, w, n, d] = m;
    if (BigInt(d) === 0n) return 'A denominator cannot be 0.';
    const v = BigInt(w) * BigInt(d) + BigInt(n);
    return frac(sign === '-' ? -v : v, BigInt(d));
  }
  m = /^([+-]?\d+)\/([+-]?\d+)$/.exec(s);
  if (m) {
    if (BigInt(m[2]) === 0n) return 'A denominator cannot be 0.';
    return frac(BigInt(m[1].replace('+', '')), BigInt(m[2].replace('+', '')));
  }
  m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (m && (m[2] || m[3])) {
    const [, sign, int, dec = ''] = m;
    const v = BigInt((int || '0') + dec);
    return frac(sign === '-' ? -v : v, 10n ** BigInt(dec.length));
  }
  return FRACTION_HELP;
}

export const fracAdd = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const fracSub = (a: Frac, b: Frac) => frac(a.n * b.d - b.n * a.d, a.d * b.d);
export const fracMul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
export const fracDiv = (a: Frac, b: Frac) => frac(a.n * b.d, a.d * b.n);

/** "3/2", or "3" when the denominator is 1. */
export const fracText = (f: Frac) => (f.d === 1n ? f.n.toString() : `${f.n}/${f.d}`);

/** "1 1/2" for 3/2, "-1 1/2" for -3/2; proper fractions and whole numbers stay as they are. */
export function mixedText(f: Frac): string {
  const whole = f.n / f.d, rem = babs(f.n % f.d);
  if (rem === 0n) return whole.toString();
  if (whole === 0n) return fracText(f);
  return `${whole} ${rem}/${f.d}`;
}

/** The value rounded half away from zero to `places` decimals, exactly. */
export function fracDecimal(f: Frac, places = 10): string {
  const neg = f.n < 0n;
  const scale = 10n ** BigInt(places);
  const q = (babs(f.n) * scale * 2n + f.d) / (2n * f.d);
  return (neg && q !== 0n ? '-' : '') + fromScaled(q, places).replace(/^-/, '');
}

/**
 * The exact decimal, with the repeating digits in brackets: 1/3 → "0.(3)", 1/6 → "0.1(6)".
 * Stops after `maxDigits` decimals with "…" when the pattern is longer than that.
 */
export function repeatingDecimal(f: Frac, maxDigits = 60): { text: string; repeats: boolean; cut: boolean } {
  const neg = f.n < 0n;
  const a = babs(f.n);
  const int = (a / f.d).toString();
  let r = a % f.d;
  const digits: string[] = [];
  const seen = new Map<bigint, number>();
  let start = -1;
  while (r !== 0n && digits.length < maxDigits) {
    if (seen.has(r)) { start = seen.get(r)!; break; }
    seen.set(r, digits.length);
    r *= 10n;
    digits.push((r / f.d).toString());
    r %= f.d;
  }
  if (r !== 0n && start < 0 && seen.has(r)) start = seen.get(r)!;
  const sign = neg ? '-' : '';
  if (r === 0n) return { text: `${sign}${int}${digits.length ? `.${digits.join('')}` : ''}`, repeats: false, cut: false };
  if (start >= 0) return { text: `${sign}${int}.${digits.slice(0, start).join('')}(${digits.slice(start).join('')})`, repeats: true, cut: false };
  return { text: `${sign}${int}.${digits.join('')}…`, repeats: true, cut: true };
}

// ---------- Roman numerals ----------

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const LETTER: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

/** 1–3999 in standard Roman numerals. */
export function toRoman(n: number): string {
  let out = '';
  for (const [v, s] of ROMAN) while (n >= v) { out += s; n -= v; }
  return out;
}

/** The parts of a number by place value: 2026 → [["MM", 2000], ["XX", 20], ["VI", 6]]. */
export function romanParts(n: number): [string, number][] {
  const out: [string, number][] = [];
  for (const place of [1000, 100, 10, 1]) {
    const v = Math.floor(n / place) % 10 * place;
    if (v) out.push([toRoman(v), v]);
  }
  return out;
}

/**
 * Reads a Roman numeral. `value` follows the usual reading rule (a smaller letter before a larger one is
 * taken away); `standard` is how that value is normally written, so `valid` is true only for the standard form.
 */
export function fromRoman(input: string): { value: number; standard: string; valid: boolean } | null {
  const s = input.trim().toUpperCase();
  if (!/^[IVXLCDM]+$/.test(s)) return null;
  let value = 0;
  for (let i = 0; i < s.length; i++) {
    const v = LETTER[s[i]], next = LETTER[s[i + 1]] ?? 0;
    value += v < next ? -v : v;
  }
  if (value < 1 || value > 3999) return { value, standard: '', valid: false };
  const standard = toRoman(value);
  return { value, standard, valid: standard === s };
}

// ---------- quadratics ----------

/** Splits n (≥ 0) into m²·r with r as small as trial division up to 10⁵ can make it. */
export function squareParts(n: bigint): { m: bigint; r: bigint } {
  let m = 1n, r = n;
  for (let p = 2n; p * p <= r && p <= 100_000n; p++) {
    const sq = p * p;
    while (r % sq === 0n) { r /= sq; m *= p; }
  }
  return { m, r };
}

export interface Quadratic {
  /** The discriminant b² − 4ac. */
  disc: number;
  kind: 'two' | 'one' | 'complex';
  /** Real roots, smallest first (one entry for a double root). */
  roots: number[];
  /** Complex roots re ± im·i (im > 0). */
  complex?: { re: number; im: number };
  vertex: [number, number];
  /** Exact roots, e.g. "(3 ± √5)/2", or "1/2 and 3" when they are rational. */
  exact: string;
  /** a(x − r1)(x − r2) with whole numbers, when the roots are rational. */
  factored?: string;
}

const MINUS = '−';
/** "3/2" or "-3" for p/q in lowest terms (q > 0). */
const ratText = (p: bigint, q: bigint) => { const f = frac(p, q); return fracText(f).replace('-', MINUS); };

/** (qx − p) with the signs and ones tidied: (x − 2), (2x + 1), x. */
function linearFactor(p: bigint, q: bigint): string {
  const x = q === 1n ? 'x' : `${q}x`;
  if (p === 0n) return x;
  return `(${x} ${p > 0n ? MINUS : '+'} ${babs(p)})`;
}

/**
 * Solves ax² + bx + c = 0 (a ≠ 0). The coefficients are turned into exact whole numbers first
 * (0.5 → 5 with a scale of 10), so the discriminant's sign and the exact forms are always right.
 */
export function solveQuadratic(a: number, b: number, c: number): Quadratic {
  const sa = toScaled(a), sb = toScaled(b), sc = toScaled(c);
  const S = Math.max(sa.s, sb.s, sc.s);
  const up = (x: { v: bigint; s: number }) => x.v * 10n ** BigInt(S - x.s);
  const A = up(sa), B = up(sb), C = up(sc);
  const D = B * B - 4n * A * C;
  const scale = 10 ** (2 * S);
  const disc = Number(D) / scale;
  const h = -b / (2 * a);
  const k = -Number(D) / (4 * Number(A) * 10 ** S);
  const vertex: [number, number] = [h === 0 ? 0 : h, k === 0 ? 0 : k];
  const twoA = 2n * A;

  if (D === 0n) {
    const f = frac(-B, twoA);
    const root = Number(f.n) / Number(f.d);
    return { disc: 0, kind: 'one', roots: [root === 0 ? 0 : root], vertex, exact: ratText(-B, twoA), factored: factoredForm(A, S, [f, f]) };
  }
  const s = D > 0n ? isqrt(D) : isqrt(-D);
  const perfect = s * s === babs(D);
  if (D > 0n) {
    // The stable formula avoids losing digits when b² is much bigger than 4ac.
    const sqrtD = perfect ? Number(s) : Math.sqrt(Number(D));
    const An = Number(A), Bn = Number(B), Cn = Number(C);
    const q = -0.5 * (Bn + (Bn >= 0 ? sqrtD : -sqrtD));
    const roots = [q / An, Cn / q].map((r) => (r === 0 ? 0 : r)).sort((x, y) => x - y);
    if (perfect) {
      const f1 = frac(-B - s, twoA), f2 = frac(-B + s, twoA);
      const [lo, hi] = Number(f1.n) / Number(f1.d) <= Number(f2.n) / Number(f2.d) ? [f1, f2] : [f2, f1];
      return { disc, kind: 'two', roots: [Number(lo.n) / Number(lo.d), Number(hi.n) / Number(hi.d)], vertex, exact: `${ratText(lo.n, lo.d)} and ${ratText(hi.n, hi.d)}`, factored: factoredForm(A, S, [lo, hi]) };
    }
    return { disc, kind: 'two', roots, vertex, exact: surdText(-B, D, twoA) };
  }
  const re = Number(-B) / Number(twoA);
  const im = Math.abs(Math.sqrt(-Number(D)) / Number(twoA));
  return { disc, kind: 'complex', roots: [], complex: { re: re === 0 ? 0 : re, im }, vertex, exact: surdText(-B, D, twoA) };
}

/** (p ± m√r)/q in lowest terms, with i for a negative discriminant. */
function surdText(p: bigint, D: bigint, q: bigint): string {
  const { m, r } = squareParts(babs(D));
  let g = bgcd(bgcd(p, m), q) || 1n;
  if (q < 0n) g = -g;
  const P = p / g, M = babs(m / g), Q = q / g;
  const i = D < 0n ? 'i' : '';
  const coef = M === 1n ? '' : M.toString();
  const root = r === 1n ? (i ? `${coef}i` : M.toString()) : `${coef}${i}√${r}`;
  const top = P === 0n ? `±${root}` : `${P.toString().replace('-', MINUS)} ± ${root}`;
  if (Q === 1n) return top;
  return P === 0n ? `${top}/${Q}` : `(${top})/${Q}`;
}

/** k(q₁x − p₁)(q₂x − p₂) for rational roots p/q; k is a whole number when a, b and c are. */
function factoredForm(A: bigint, S: number, [r1, r2]: [Frac, Frac]): string {
  const K = A / (r1.d * r2.d); // whole by Gauss's lemma
  const k = fromScaled(K, S);
  const lead = k === '1' ? '' : k === '-1' ? MINUS : k.replace('-', MINUS);
  let f1 = linearFactor(r1.n, r1.d), f2 = linearFactor(r2.n, r2.d);
  if (f2 === 'x') [f1, f2] = [f2, f1]; // x(x − 2), not (x − 2)x
  const body = f1 === f2 ? `${f1}²` : `${f1}${f2}`;
  return `${lead}${body}`;
}

/** "x² − 3x + 2" from the coefficients (terms with 0 are left out). */
export function polyText(a: number, b: number, c: number): string {
  const terms: string[] = [];
  const term = (coef: number, pow: string) => {
    if (coef === 0) return;
    const sign = coef < 0 ? MINUS : '+';
    const mag = Math.abs(coef);
    const num = pow && mag === 1 ? '' : show(mag);
    terms.push(terms.length ? `${sign} ${num}${pow}` : `${coef < 0 ? MINUS : ''}${num}${pow}`);
  };
  term(a, 'x²'); term(b, 'x'); term(c, '');
  return terms.length ? terms.join(' ') : '0';
}

// ---------- colours ----------

export type RGB = [number, number, number];
/** h 0–360, s and l 0–100 → r, g, b 0–255. */
export function hslToRgb(h: number, s: number, l: number): RGB {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [Math.round(h) % 360, Math.round(s * 100), Math.round(l * 100)];
}

export const hexOf = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
