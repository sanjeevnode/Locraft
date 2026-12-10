// The Scientific Calculator's expression reader: a small recursive-descent parser written by hand.
// It never uses eval or Function, so typed text can only ever be read as arithmetic.
//
// Order, from loosest to tightest:
//   + −                     (a + b% adds b percent of a, as most calculators do)
//   × ÷
//   implied ×               (2π, 3(4 + 1), 2sin(30); tighter than ÷, so 1 ÷ 2π = 1 ÷ (2π))
//   nCr nPr                 (5 nCr 2)
//   unary − + √             (−2² = −4)
//   ^                       (right to left: 2^3^2 = 2^9)
//   ! % ² ³ ⁻¹ after a value
import { fmt } from '../../calc';

export type Angle = 'deg' | 'rad';
export interface Env { angle: Angle; ans?: number }

/** A problem with the expression, in words a person can act on. */
export class CalcError extends Error {}

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

const FUNCS = ['asin', 'acos', 'atan', 'sin', 'cos', 'tan', 'ln', 'log', 'sqrt', 'cbrt', 'abs', 'exp', 'ncr', 'npr'] as const;
const CONSTS = ['pi', 'e', 'ans'] as const;
const ALIASES: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', lg: 'log', 'π': 'pi' };
// Longest names first, so "asin" is not read as "a" + "sin".
const NAMES = [...Object.keys(ALIASES), ...FUNCS, ...CONSTS].sort((a, b) => b.length - a.length);
const OPS: Record<string, string> = {
  '+': '+', '-': '-', '−': '-', '–': '-', '*': '*', '×': '*', '·': '*', '/': '/', '÷': '/', ':': '/',
  '^': '^', '(': '(', ')': ')', '[': '(', ']': ')', ',': ',', ';': ',', '!': '!', '%': '%', '²': '²', '³': '³', '√': '√',
};

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    // e is always Euler's number, as on the keypad: 2e+1 is 2 × e + 1, never 20. Powers of ten are written 3×10^5.
    const num = /^(?:\d+\.?\d*|\.\d+)/.exec(src.slice(i));
    if (num) { out.push({ t: 'num', v: Number(num[0]) }); i += num[0].length; continue; }
    if (src.startsWith('⁻¹', i)) { out.push({ t: 'op', v: '⁻¹' }); i += 2; continue; }
    if (ch === 'π') { out.push({ t: 'id', v: 'pi' }); i++; continue; }
    const word = /^[a-z]+/i.exec(src.slice(i));
    if (word) {
      // A run of letters may hold several names ("2pie" is 2 × π × e); read the longest name each time.
      let w = word[0].toLowerCase();
      // "x" between numbers means times; elsewhere it is not a name we know.
      if (w === 'x') { out.push({ t: 'op', v: '*' }); i++; continue; }
      while (w) {
        const name = NAMES.find((n) => w.startsWith(n));
        if (!name) throw new CalcError(`"${word[0]}" is not something this calculator knows`);
        let id = ALIASES[name] ?? name;
        w = w.slice(name.length);
        i += name.length;
        // sin⁻¹ is the inverse sine.
        if (!w && ['sin', 'cos', 'tan'].includes(id) && src.startsWith('⁻¹', i)) { id = `a${id}`; i += 2; }
        out.push({ t: 'id', v: id });
      }
      continue;
    }
    if (OPS[ch]) { out.push({ t: 'op', v: OPS[ch] }); i++; continue; }
    throw new CalcError(`"${ch}" cannot be used here`);
  }
  return out;
}

const isFunc = (v: string) => (FUNCS as readonly string[]).includes(v);

// ---------- maths used by the calculator ----------

const RAD = Math.PI / 180;
/**
 * Snap values a hair away from 0, ±½ or ±1, so sin 30° is 0.5 and sin 180° is 0. A tiny angle is left
 * alone: sin of 10⁻¹³ radians really is 10⁻¹³, not 0.
 */
const snap = (v: number, rad = 1) => { if (Math.abs(rad) < 1e-6) return v; const r = Math.round(v * 2) / 2; return Math.abs(v - r) < 1e-12 ? r || 0 : v; };

export function factorialOf(n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new CalcError('Factorial needs a whole number, 0 or more');
  if (n > 170) throw new CalcError('The answer is too large to show (n! above 170!)');
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function wholePair(n: number, r: number, what: string) {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0) throw new CalcError(`${what} needs whole numbers, 0 or more`);
  if (r > n) throw new CalcError(`${what} needs the second number to be no bigger than the first`);
}

/** n choose r, computed as a running product so it stays accurate for large n. */
export function nCr(n: number, r: number): number {
  wholePair(n, r, 'nCr');
  r = Math.min(r, n - r);
  let v = 1;
  // The running value only grows, so once it is too large the loop can stop (1e9 nCr 5e8 would take seconds).
  for (let i = 1; i <= r && Number.isFinite(v); i++) v = (v * (n - r + i)) / i;
  return Math.round(v) || v;
}

export function nPr(n: number, r: number): number {
  wholePair(n, r, 'nPr');
  let v = 1;
  for (let i = 0; i < r && Number.isFinite(v); i++) v *= n - i;
  return v;
}

function call(name: string, args: number[], env: Env): number {
  const want = name === 'ncr' || name === 'npr' ? 2 : 1;
  if (args.length !== want) throw new CalcError(`${name === 'ncr' ? 'nCr' : name === 'npr' ? 'nPr' : name} needs ${want === 2 ? 'two numbers, like nCr(5, 2)' : 'one number'}`);
  const [x] = args;
  const toRad = (v: number) => (env.angle === 'deg' ? v * RAD : v);
  const fromRad = (v: number) => (env.angle === 'deg' ? v / RAD : v);
  switch (name) {
    case 'sin': return snap(Math.sin(toRad(x)), toRad(x));
    case 'cos': return snap(Math.cos(toRad(x)), toRad(x));
    case 'tan': {
      const c = snap(Math.cos(toRad(x)), toRad(x));
      if (c === 0) throw new CalcError(`tan is not defined at ${fmt(x, 10)}${env.angle === 'deg' ? '°' : ''}`);
      return snap(snap(Math.sin(toRad(x)), toRad(x)) / c, toRad(x));
    }
    case 'asin': case 'acos': {
      if (x < -1 || x > 1) throw new CalcError(`${name === 'asin' ? 'sin⁻¹' : 'cos⁻¹'} needs a number from −1 to 1`);
      return fromRad(name === 'asin' ? Math.asin(x) : Math.acos(x));
    }
    case 'atan': return fromRad(Math.atan(x));
    case 'ln': case 'log': {
      if (x <= 0) throw new CalcError(`${name} needs a number above 0`);
      return name === 'ln' ? Math.log(x) : Math.log10(x);
    }
    case 'sqrt': if (x < 0) throw new CalcError('The square root of a negative number is not a real number'); return Math.sqrt(x);
    case 'cbrt': return Math.cbrt(x);
    case 'abs': return Math.abs(x);
    case 'exp': return Math.exp(x);
    case 'ncr': return nCr(args[0], args[1]);
    case 'npr': return nPr(args[0], args[1]);
    default: throw new CalcError(`"${name}" is not something this calculator knows`);
  }
}

function power(a: number, b: number): number {
  if (a === 0 && b < 0) throw new CalcError('Cannot divide by 0');
  // A negative number to a power p/q with q odd has a real answer: (−8)^(1/3) = −2, (−8)^(2/3) = 4.
  if (a < 0 && !Number.isInteger(b)) {
    for (let q = 3; q < 100; q += 2) {
      const p = Math.round(b * q);
      if (Math.abs(b * q - p) < 1e-9) return (p % 2 ? -1 : 1) * Math.pow(-a, b);
    }
    throw new CalcError('The answer is not a real number');
  }
  return Math.pow(a, b);
}

// ---------- the parser ----------

/** A value, remembering when it was written as a percentage (so a + b% can mean a + a × b/100). */
type Val = { v: number; pct?: number };

class Parser {
  private i = 0;
  constructor(private toks: Tok[], private env: Env) {}

  private peek(): Tok | undefined { return this.toks[this.i]; }
  private isOp(v: string, t = this.peek()) { return t?.t === 'op' && t.v === v; }
  private next(): Tok { const t = this.toks[this.i++]; if (!t) throw new CalcError('The expression is not finished'); return t; }
  private expect(v: string) {
    const t = this.peek();
    if (!t) throw new CalcError(v === ')' ? 'A closing bracket is missing' : 'The expression is not finished');
    if (!this.isOp(v)) throw new CalcError(`Expected "${v}" here`);
    this.i++;
  }

  parse(): number {
    if (!this.toks.length) throw new CalcError('Type a calculation first');
    const v = this.additive().v;
    const t = this.peek();
    if (t) throw new CalcError(this.isOp(')') ? 'There is a closing bracket without an opening one' : this.isOp(',') ? 'A comma only goes between the two numbers of nCr or nPr' : 'Something is missing between two parts');
    return v;
  }

  private additive(): Val {
    let left = this.multiplicative();
    while (this.isOp('+') || this.isOp('-')) {
      const op = this.next().v;
      const right = this.multiplicative();
      const sign = op === '+' ? 1 : -1;
      // 50% + 25% is 75%: percentages add up as percentages.
      if (left.pct !== undefined && right.pct !== undefined) { left = { v: left.v + sign * right.v, pct: left.pct + sign * right.pct }; continue; }
      // 200 + 10% adds 10% of 200.
      const amount = right.pct !== undefined ? (left.v * right.pct) / 100 : right.v;
      left = { v: left.v + sign * amount };
    }
    return left;
  }

  private multiplicative(): Val {
    let left = this.implied();
    while (this.isOp('*') || this.isOp('/')) {
      const op = this.next().v;
      const right = this.implied().v;
      if (op === '/' && right === 0) throw new CalcError('Cannot divide by 0');
      left = { v: op === '*' ? left.v * right : left.v / right };
    }
    return left;
  }

  /** Something that can start a value right after another value: 2π, 2(3), (1)(2), 3√4, 2sin 30. */
  private startsValue(t = this.peek()): boolean {
    if (!t) return false;
    if (t.t === 'num') return true;
    if (t.t === 'id') return t.v !== 'ncr' && t.v !== 'npr' ? true : this.isOp('(', this.toks[this.i + 1]);
    return t.v === '(' || t.v === '√';
  }

  private implied(): Val {
    let left = this.combination();
    // Two plain numbers side by side ("12 34") are a typing slip, not a product.
    while (this.startsValue() && !(this.peek()?.t === 'num' && this.toks[this.i - 1]?.t === 'num')) {
      const right = this.combination();
      left = { v: left.v * right.v };
    }
    return left;
  }

  private combination(): Val {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (t?.t !== 'id' || (t.v !== 'ncr' && t.v !== 'npr') || this.isOp('(', this.toks[this.i + 1])) break;
      this.i++;
      const right = this.unary().v;
      left = { v: t.v === 'ncr' ? nCr(left.v, right) : nPr(left.v, right) };
    }
    return left;
  }

  private unary(): Val {
    if (this.isOp('-')) { this.i++; const v = this.unary(); return { v: -v.v, pct: v.pct === undefined ? undefined : -v.pct }; }
    if (this.isOp('+')) { this.i++; return this.unary(); }
    if (this.isOp('√')) {
      this.i++;
      const v = this.unary().v;
      if (v < 0) throw new CalcError('The square root of a negative number is not a real number');
      return { v: Math.sqrt(v) };
    }
    return this.power();
  }

  private power(): Val {
    const base = this.postfix();
    if (!this.isOp('^')) return base;
    this.i++;
    const exp = this.unary().v; // right to left, and 2^−1 works
    return { v: power(base.v, exp) };
  }

  private postfix(): Val {
    let val = this.primary();
    for (;;) {
      if (this.isOp('!')) { this.i++; val = { v: factorialOf(val.v) }; }
      else if (this.isOp('%')) { this.i++; val = { v: val.v / 100, pct: val.v }; }
      else if (this.isOp('²')) { this.i++; val = { v: val.v * val.v }; }
      else if (this.isOp('³')) { this.i++; val = { v: val.v * val.v * val.v }; }
      else if (this.isOp('⁻¹')) { this.i++; if (val.v === 0) throw new CalcError('Cannot divide by 0'); val = { v: 1 / val.v }; }
      else return val;
    }
  }

  private primary(): Val {
    const t = this.peek();
    if (!t) throw new CalcError('The expression is not finished');
    if (t.t === 'num') { this.i++; return { v: t.v }; }
    if (t.t === 'op' && t.v === '(') {
      this.i++;
      if (this.isOp(')')) throw new CalcError('The brackets are empty');
      const v = this.additive();
      this.expect(')');
      return { v: v.v };
    }
    if (t.t === 'id') {
      this.i++;
      if (t.v === 'pi') return { v: Math.PI };
      if (t.v === 'e') return { v: Math.E };
      if (t.v === 'ans') return { v: this.env.ans ?? 0 };
      if (isFunc(t.v)) {
        if (this.isOp('(')) {
          this.i++;
          const args = [this.additive().v];
          while (this.isOp(',')) { this.i++; args.push(this.additive().v); }
          this.expect(')');
          return { v: call(t.v, args, this.env) };
        }
        if (t.v === 'ncr' || t.v === 'npr') throw new CalcError('Put nCr between two numbers, like 5 nCr 2');
        // sin 30, ln 2: the function takes the value right after it.
        return { v: call(t.v, [this.unary().v], this.env) };
      }
    }
    if (t.t === 'op' && t.v === ')') throw new CalcError('There is a closing bracket without an opening one');
    throw new CalcError(t.t === 'op' && /[*/^!%²³]/.test(t.v) ? 'A number is missing before an operator' : 'The expression is not finished');
  }
}

/** Works out an expression. Throws CalcError with a plain message when it cannot. */
export function evaluate(src: string, env: Env = { angle: 'deg' }): number {
  const v = new Parser(tokenize(src), env).parse();
  if (Number.isNaN(v)) throw new CalcError('The answer is not a real number');
  if (!Number.isFinite(v)) throw new CalcError('The answer is too large to show');
  return v;
}

// ---------- showing results ----------

const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const supText = (n: number) => String(n).replace(/-/g, '⁻').replace(/\d/g, (d) => SUPS[Number(d)]);

/** A result for the display: 12 significant figures, grouped, or "1.23 × 10²¹" when very large or small. */
export function formatResult(v: number): string {
  if (v === 0 || Object.is(v, -0)) return '0';
  const a = Math.abs(v);
  if (a >= 1e15 || a < 1e-6) {
    const [m, e] = v.toExponential(11).split('e');
    return `${m.includes('.') ? m.replace(/\.?0+$/, '') : m} × 10${supText(Number(e))}`;
  }
  // 12 significant figures hide floating-point dust (0.1 + 0.2 = 0.3) but keep every whole-number digit.
  const intDigits = Math.floor(Math.log10(a)) + 1;
  const r = Number(v.toPrecision(Math.min(15, Math.max(12, intDigits))));
  const s = fmt(r, 12);
  return s === '-0' ? '0' : s;
}

/** A value to put back into an expression (memory recall): plain digits, bracketed when negative or tiny or huge. */
export function plainNumber(v: number): string {
  const r = Number(v.toPrecision(12));
  const s = String(r);
  const m = /^(-?[\d.]+)e([+-]\d+)$/.exec(s);
  if (m) return `(${m[1]}×10^${Number(m[2])})`;
  return r < 0 ? `(${s})` : s;
}
