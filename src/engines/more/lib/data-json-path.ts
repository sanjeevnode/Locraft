// A JSONPath evaluator written by hand (no eval): $, @, .name, ['name'], .., *, [n], [start:end:step], unions
// and filters such as [?(@.price < 10 && @.tags)] with == != < <= > >= && || ! and regex matching (=~ /x/i).
// Close to RFC 9535; also reads the older forms people paste (?(…) with brackets, .length, relative paths).
import { fingerprinter, isObject, pathOf } from './data-json';

export class PathError extends Error {
  constructor(message: string, public pos: number) { super(message); }
}

type Selector =
  | { t: 'name'; name: string }
  | { t: 'wild' }
  | { t: 'index'; i: number }
  | { t: 'slice'; start: number | null; end: number | null; step: number | null }
  | { t: 'filter'; e: Expr };
type Segment = { desc: boolean; sels: Selector[] };
export type Query = { root: '$' | '@'; segs: Segment[] };
type Op = '==' | '!=' | '<' | '<=' | '>' | '>=' | '=~';
type Operand = { t: 'lit'; v: unknown } | { t: 'path'; q: Query } | { t: 'regex'; re: RegExp };
type Expr =
  | { t: 'or' | 'and'; a: Expr; b: Expr }
  | { t: 'not'; a: Expr }
  | { t: 'cmp'; op: Op; a: Operand; b: Operand }
  | { t: 'test'; a: Operand };

// ---------- parsing ----------

const NAME_CHAR = /[\p{L}\p{N}_$-]/u;
const ESC: Record<string, string> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', '/': '/', '\\': '\\', "'": "'", '"': '"' };

class Parser {
  i = 0;
  begin = 0;
  constructor(readonly s: string) {}
  fail(msg: string, at = this.i): never { throw new PathError(msg, at); }
  ws() { while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++; }
  peek(t: string) { return this.s.startsWith(t, this.i); }
  eat(t: string) { if (this.peek(t)) { this.i += t.length; return true; } return false; }
  expect(t: string) { this.ws(); if (!this.eat(t)) this.fail(this.i >= this.s.length ? `The expression ends early: "${t}" is missing` : `Expected "${t}" here`); }

  query(inFilter: boolean): Query {
    let root: '$' | '@' = '$';
    if (this.eat('$')) root = '$'; else if (inFilter && this.eat('@')) root = '@'; else if (inFilter) this.fail('Expected @ or $');
    const segs: Segment[] = [];
    for (;;) {
      if (this.eat('..')) {
        if (this.peek('[')) segs.push({ desc: true, sels: this.bracket() });
        else if (this.eat('*')) segs.push({ desc: true, sels: [{ t: 'wild' }] });
        else segs.push({ desc: true, sels: [{ t: 'name', name: this.name() }] });
      } else if (this.eat('.')) {
        if (this.eat('*')) segs.push({ desc: false, sels: [{ t: 'wild' }] });
        else segs.push({ desc: false, sels: [{ t: 'name', name: this.name() }] });
      } else if (this.peek('[')) segs.push({ desc: false, sels: this.bracket() });
      else if (!inFilter && segs.length === 0 && this.i === this.begin && NAME_CHAR.test(this.s[this.i] ?? '')) {
        // "store.book" without the $: read it from the top.
        segs.push({ desc: false, sels: [{ t: 'name', name: this.name() }] });
      } else break;
    }
    return { root, segs };
  }

  name(): string {
    const start = this.i;
    while (this.i < this.s.length && NAME_CHAR.test(this.s[this.i])) this.i++;
    if (this.i === start) this.fail(this.i >= this.s.length ? 'A name is missing at the end' : `Expected a name after the dot, or use ['…'] for "${this.s[this.i]}"`);
    return this.s.slice(start, this.i);
  }

  string(): string {
    const q = this.s[this.i];
    const start = this.i++;
    let out = '';
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === q) { this.i++; return out; }
      if (c === '\\') {
        const e = this.s[this.i + 1];
        if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(this.s.slice(this.i + 2, this.i + 6))) { out += String.fromCharCode(parseInt(this.s.slice(this.i + 2, this.i + 6), 16)); this.i += 6; continue; }
        if (e !== undefined && e in ESC) { out += ESC[e]; this.i += 2; continue; }
        this.fail(`"\\${e ?? ''}" is not a valid escape in a string`);
      }
      out += c; this.i++;
    }
    return this.fail('This string is never closed', start);
  }

  int(): number | null {
    const m = /^-?\d+/.exec(this.s.slice(this.i, this.i + 24));
    if (!m) return null;
    this.i += m[0].length;
    return Number(m[0]);
  }

  bracket(): Selector[] {
    this.i++; // [
    const sels: Selector[] = [];
    for (;;) {
      this.ws();
      sels.push(this.selector());
      this.ws();
      if (this.eat(',')) continue;
      if (this.eat(']')) return sels;
      this.fail(this.i >= this.s.length ? 'The expression ends early: "]" is missing' : 'Expected "," or "]" here');
    }
  }

  selector(): Selector {
    const c = this.s[this.i];
    if (c === '*') { this.i++; return { t: 'wild' }; }
    if (c === "'" || c === '"') return { t: 'name', name: this.string() };
    if (c === '?') { this.i++; return { t: 'filter', e: this.or() }; }
    if (c === '(') this.fail('Script expressions like (@.length-1) are not supported. Use [-1] for the last item.');
    if (c === ':' || c === '-' || (c >= '0' && c <= '9')) {
      const start = this.int();
      this.ws();
      if (!this.peek(':')) {
        if (start === null) this.fail('Expected a number');
        return { t: 'index', i: start! };
      }
      this.i++; this.ws();
      const end = this.int();
      this.ws();
      let step: number | null = null;
      if (this.eat(':')) { this.ws(); step = this.int(); }
      return { t: 'slice', start, end, step };
    }
    return this.fail(this.i >= this.s.length ? 'The expression ends early: "]" is missing' : 'Expected a name in quotes, a number, *, a slice like 1:3, or a filter like ?(@.price < 10)');
  }

  or(): Expr {
    let a = this.and();
    for (;;) { this.ws(); if (!this.eat('||')) return a; a = { t: 'or', a, b: this.and() }; }
  }
  and(): Expr {
    let a = this.not();
    for (;;) { this.ws(); if (!this.eat('&&')) return a; a = { t: 'and', a, b: this.not() }; }
  }
  not(): Expr {
    this.ws();
    if (this.peek('!') && !this.peek('!=')) { this.i++; return { t: 'not', a: this.not() }; }
    return this.primary();
  }
  primary(): Expr {
    this.ws();
    if (this.eat('(')) { const e = this.or(); this.expect(')'); return e; }
    const at = this.i;
    const a = this.operand();
    this.ws();
    const op = (['==', '!=', '<=', '>=', '=~', '<', '>'] as Op[]).find((o) => this.peek(o));
    if (!op) {
      if (this.peek('=')) this.fail('Use == to compare');
      if (a.t === 'regex') this.fail('A pattern needs =~ before it', at);
      return { t: 'test', a };
    }
    this.i += op.length;
    let b = this.operand();
    if (op === '=~' && b.t === 'lit') {
      if (typeof b.v !== 'string') this.fail('=~ needs a pattern like /abc/i');
      try { b = { t: 'regex', re: new RegExp(b.v as string) }; } catch (e) { this.fail(`Invalid pattern: ${(e as Error).message}`); }
    }
    return { t: 'cmp', op, a, b };
  }
  operand(): Operand {
    this.ws();
    const c = this.s[this.i];
    if (c === '@' || c === '$') return { t: 'path', q: this.query(true) };
    if (c === "'" || c === '"') return { t: 'lit', v: this.string() };
    if (c === '/') {
      const start = this.i++;
      let body = '';
      let cls = false;
      for (;;) {
        const d = this.s[this.i];
        if (d === undefined) this.fail('This pattern is never closed', start);
        if (d === '\\') { body += d + (this.s[this.i + 1] ?? ''); this.i += 2; continue; }
        if (d === '[') cls = true; else if (d === ']') cls = false;
        else if (d === '/' && !cls) break;
        body += d; this.i++;
      }
      this.i++;
      const flags = /^[a-z]*/.exec(this.s.slice(this.i))![0];
      this.i += flags.length;
      try { return { t: 'regex', re: new RegExp(body, flags.replace(/[gy]/g, '')) }; } catch (e) { return this.fail(`Invalid pattern: ${(e as Error).message}`, start); }
    }
    const num = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.s.slice(this.i, this.i + 64));
    if (num) { this.i += num[0].length; return { t: 'lit', v: Number(num[0]) }; }
    for (const [w, v] of [['true', true], ['false', false], ['null', null]] as const) if (this.peek(w) && !NAME_CHAR.test(this.s[this.i + w.length] ?? '')) { this.i += w.length; return { t: 'lit', v }; }
    return this.fail(this.i >= this.s.length ? 'The filter ends early: a value is missing' : 'Expected a value here: @.name, a number, a string in quotes, true, false or null');
  }
}

/** Parses a JSONPath expression, or throws a PathError with the position of the mistake. */
export function parsePath(expr: string): Query {
  const p = new Parser(expr);
  p.ws();
  p.begin = p.i;
  const q = p.query(false);
  p.ws();
  if (p.i < p.s.length) p.fail(p.s[p.i] === ']' ? 'There is a "]" without a "["' : `Unexpected "${p.s[p.i]}" here`);
  return q;
}

// ---------- evaluating ----------

/** A matched value and how it was reached (parent links keep memory low). */
interface Hit { v: unknown; up: Hit | null; key: string | number }
const NOTHING = Symbol('nothing');

export class TooMany extends Error {}
/** How many values a query may visit before it is stopped: enough for $..* over about 5 MB of JSON. */
export const BUDGET = 4_000_000;

export interface PathResult { matches: { path: string; value: unknown }[]; total: number }

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

function stepsOf(h: Hit): (string | number)[] {
  const out: (string | number)[] = [];
  for (let n: Hit | null = h; n && n.up; n = n.up) out.push(n.key);
  return out.reverse();
}

function sliceIndexes(len: number, s: { start: number | null; end: number | null; step: number | null }): number[] {
  const step = s.step ?? 1;
  if (step === 0) return [];
  const norm = (i: number) => (i >= 0 ? i : len + i);
  const out: number[] = [];
  if (step > 0) {
    const lo = Math.min(Math.max(norm(s.start ?? 0), 0), len), hi = Math.min(Math.max(norm(s.end ?? len), 0), len);
    for (let i = lo; i < hi; i += step) out.push(i);
  } else {
    const hi = Math.min(Math.max(norm(s.start ?? len - 1), -1), len - 1), lo = Math.min(Math.max(norm(s.end ?? -len - 1), -1), len - 1);
    for (let i = hi; lo < i; i += step) out.push(i);
  }
  return out;
}

/** Runs a parsed query. Stops with TooMany if more than `budget` values are visited on the way. */
export function evaluate(q: Query, root: unknown, budget = BUDGET): Hit[] {
  let visited = 0;
  const spend = (n: number) => { visited += n; if (visited > budget) throw new TooMany(`over ${budget.toLocaleString('en-US')}`); };

  const children = (h: Hit): Hit[] => {
    const v = h.v;
    if (Array.isArray(v)) return v.map((x, i) => ({ v: x, up: h, key: i }));
    if (isObject(v)) return Object.keys(v).map((k) => ({ v: v[k], up: h, key: k }));
    return [];
  };

  const select = (h: Hit, sel: Selector, out: Hit[], top: unknown) => {
    const v = h.v;
    switch (sel.t) {
      case 'name':
        if (isObject(v)) { if (own(v, sel.name)) out.push({ v: v[sel.name], up: h, key: sel.name }); } else if (Array.isArray(v)) {
          if (/^(0|[1-9]\d*)$/.test(sel.name) && Number(sel.name) < v.length) out.push({ v: v[Number(sel.name)], up: h, key: Number(sel.name) });
          else if (sel.name === 'length') out.push({ v: v.length, up: h, key: 'length' });
        } else if (typeof v === 'string' && sel.name === 'length') out.push({ v: v.length, up: h, key: 'length' });
        return;
      case 'wild': { const c = children(h); spend(c.length); for (const x of c) out.push(x); return; }
      case 'index':
        if (Array.isArray(v)) { const i = sel.i < 0 ? v.length + sel.i : sel.i; if (i >= 0 && i < v.length) out.push({ v: v[i], up: h, key: i }); }
        return;
      case 'slice':
        if (Array.isArray(v)) for (const i of sliceIndexes(v.length, sel)) out.push({ v: v[i], up: h, key: i });
        return;
      case 'filter': {
        const c = children(h);
        spend(c.length);
        for (const x of c) if (test(sel.e, x.v, top)) out.push(x);
      }
    }
  };

  const run = (query: Query, start: Hit, top: unknown): Hit[] => {
    let nodes: Hit[] = [start];
    for (const seg of query.segs) {
      const next: Hit[] = [];
      for (const n of nodes) {
        if (!seg.desc) { for (const s of seg.sels) select(n, s, next, top); continue; }
        // .. : this value and everything under it, in document order.
        const stack: Hit[] = [n];
        while (stack.length) {
          const d = stack.pop()!;
          spend(1);
          for (const s of seg.sels) select(d, s, next, top);
          const c = children(d);
          for (let i = c.length - 1; i >= 0; i--) stack.push(c[i]);
        }
      }
      spend(next.length);
      nodes = next;
    }
    return nodes;
  };

  const valueOf = (o: Operand, cur: unknown, top: unknown): unknown => {
    if (o.t === 'lit') return o.v;
    if (o.t === 'regex') return o.re;
    const start: Hit = { v: o.q.root === '@' ? cur : top, up: null, key: '' };
    const hits = run(o.q, start, top);
    return hits.length === 1 ? hits[0].v : NOTHING;
  };
  // Objects and arrays compare by content; fingerprints are kept, so one big value compared many times costs once.
  const fp = fingerprinter();
  const equal = (a: unknown, b: unknown): boolean => {
    if (a === NOTHING || b === NOTHING) return a === b;
    if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') return fp(a) === fp(b);
    return a === b;
  };
  const less = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string') ? a < b : false;

  function test(e: Expr, cur: unknown, top: unknown): boolean {
    switch (e.t) {
      case 'or': return test(e.a, cur, top) || test(e.b, cur, top);
      case 'and': return test(e.a, cur, top) && test(e.b, cur, top);
      case 'not': return !test(e.a, cur, top);
      case 'test': {
        if (e.a.t === 'lit') return e.a.v === true;
        if (e.a.t === 'path') return run(e.a.q, { v: e.a.q.root === '@' ? cur : top, up: null, key: '' }, top).length > 0;
        return false;
      }
      case 'cmp': {
        const a = valueOf(e.a, cur, top), b = valueOf(e.b, cur, top);
        switch (e.op) {
          case '==': return equal(a, b);
          case '!=': return !equal(a, b);
          case '<': return less(a, b);
          case '>': return less(b, a);
          case '<=': return less(a, b) || equal(a, b);
          case '>=': return less(b, a) || equal(a, b);
          case '=~': {
            if (typeof a !== 'string') return false;
            if (b instanceof RegExp) return b.test(a);
            if (typeof b === 'string') { try { return new RegExp(b).test(a); } catch { return false; } }
            return false;
          }
        }
      }
    }
    return false;
  }

  return run(q, { v: root, up: null, key: '' }, root);
}

/**
 * Parses and runs an expression; the first `limit` matches come back with their paths. Paths stop once they add up
 * to `pathChars` characters, which only very deep JSON reaches ($..* on 100,000 nested arrays).
 */
export function queryJson(expr: string, root: unknown, limit = 10_000, pathChars = 10_000_000): PathResult {
  const hits = evaluate(parsePath(expr), root);
  const matches: PathResult['matches'] = [];
  let size = 0;
  for (const h of hits) {
    if (matches.length >= limit || size > pathChars) break;
    const path = pathOf(stepsOf(h));
    size += path.length;
    matches.push({ path, value: h.v });
  }
  return { matches, total: hits.length };
}
