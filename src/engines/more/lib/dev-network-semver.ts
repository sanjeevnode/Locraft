// Semantic Versioning 2.0.0 for the dev-network batch: parsing with exact reasons, precedence, npm-style bumps
// and npm-style ranges (^, ~, x, *, hyphen ranges, ||, comparators). Pure functions, unit tested.
// Numbers are kept as digit strings and compared by length then digits, so they have no size limit.
import { clip } from './dev-network';

export interface SemVer { major: string; minor: string; patch: string; pre: string[]; build: string[] }

export const NUMERIC = /^(0|[1-9]\d*)$/;
const IDENT = /^[0-9A-Za-z-]+$/;

/** Compares two digit strings as numbers. */
export function cmpNum(a: string, b: string): number {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
const incNum = (s: string) => (BigInt(s) + 1n).toString();

export const formatSemVer = (v: SemVer, withBuild = true) =>
  `${v.major}.${v.minor}.${v.patch}${v.pre.length ? `-${v.pre.join('.')}` : ''}${withBuild && v.build.length ? `+${v.build.join('.')}` : ''}`;

/** SemVer sets no limit, but nothing real comes close; npm stops at 256. */
export const MAX_LENGTH = 1000;

export type Parsed = { ok: true; v: SemVer; notes: string[] } | { ok: false; error: string };

/** Parses a version strictly by SemVer 2.0.0, saying exactly what is wrong. A leading "v" or "=" is allowed, with a note. */
export function parseSemVer(input: string): Parsed {
  let t = input.trim();
  const notes: string[] = [];
  if (!t) return { ok: false, error: 'Enter a version, such as 1.4.2.' };
  if (t.length > MAX_LENGTH) return { ok: false, error: `This is ${t.length.toLocaleString('en')} characters long. Versions of up to ${MAX_LENGTH.toLocaleString('en')} characters are read here (npm accepts 256).` };
  if (/^[vV=]/.test(t)) {
    notes.push(`The leading "${t[0]}" is not part of a semantic version. It was left out, as npm does.`);
    t = t.replace(/^(?:=\s*)?[vV]?/, '').replace(/^=/, '').trim();
  }
  if (/\s/.test(t)) return { ok: false, error: 'A version cannot contain spaces.' };
  const plus = t.indexOf('+');
  const core0 = plus >= 0 ? t.slice(0, plus) : t;
  const buildText = plus >= 0 ? t.slice(plus + 1) : null;
  const dash = core0.indexOf('-');
  const core = dash >= 0 ? core0.slice(0, dash) : core0;
  const preText = dash >= 0 ? core0.slice(dash + 1) : null;
  if (core === '') return { ok: false, error: 'A version starts with three numbers, major.minor.patch, such as 1.4.2.' };
  const nums = core.split('.');
  const names = ['major', 'minor', 'patch'];
  if (nums.length !== 3) {
    return { ok: false, error: nums.length < 3
      ? `A version needs three numbers, major.minor.patch. "${clip(core)}" has ${nums.length}${nums.length === 2 ? `: try ${core}.0` : ''}.`
      : `A version has exactly three numbers, major.minor.patch. "${clip(core)}" has ${nums.length}. Extra parts go after a "-" (pre-release) or "+" (build).` };
  }
  for (const [i, n] of nums.entries()) {
    if (n === '') return { ok: false, error: `The ${names[i]} number is missing.` };
    if (!/^\d+$/.test(n)) return { ok: false, error: `The ${names[i]} number "${clip(n)}" is not a whole number. Use only the digits 0 to 9.` };
    if (n.length > 1 && n[0] === '0') return { ok: false, error: `The ${names[i]} number "${clip(n)}" has a leading zero, which SemVer does not allow. Write ${n.replace(/^0+(?=\d)/, '')}.` };
  }
  const pre: string[] = [];
  if (preText !== null) {
    if (preText === '') return { ok: false, error: 'There is nothing after the "-". Add a pre-release label, such as -beta.1, or remove the "-".' };
    for (const id of preText.split('.')) {
      if (id === '') return { ok: false, error: `The pre-release "${clip(preText)}" has an empty part. Check for two dots in a row, or a dot at the start or end.` };
      if (!IDENT.test(id)) return { ok: false, error: `The pre-release part "${clip(id)}" has a character that is not allowed. Use only letters, digits and hyphens.` };
      if (/^\d+$/.test(id) && id.length > 1 && id[0] === '0') return { ok: false, error: `The pre-release part "${clip(id)}" is a number with a leading zero, which SemVer does not allow.` };
      pre.push(id);
    }
  }
  const build: string[] = [];
  if (buildText !== null) {
    if (buildText === '') return { ok: false, error: 'There is nothing after the "+". Add build metadata, such as +build.5, or remove the "+".' };
    for (const id of buildText.split('.')) {
      if (id === '') return { ok: false, error: `The build metadata "${clip(buildText)}" has an empty part.` };
      if (!IDENT.test(id)) return { ok: false, error: `The build part "${clip(id)}" has a character that is not allowed. Use only letters, digits and hyphens.` };
      build.push(id);
    }
  }
  return { ok: true, v: { major: nums[0], minor: nums[1], patch: nums[2], pre, build }, notes };
}

export function cmpIdent(a: string, b: string): number {
  const an = /^\d+$/.test(a), bn = /^\d+$/.test(b);
  if (an && bn) return cmpNum(a, b);
  if (an) return -1; // numeric identifiers come before alphanumeric ones
  if (bn) return 1;
  return a < b ? -1 : a > b ? 1 : 0; // ASCII order
}

/** SemVer precedence (§11): -1, 0 or 1. Build metadata is ignored. */
export function compareSemVer(a: SemVer, b: SemVer): number {
  return cmpNum(a.major, b.major) || cmpNum(a.minor, b.minor) || cmpNum(a.patch, b.patch) || comparePre(a.pre, b.pre);
}
function comparePre(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1; // a release comes after its pre-releases
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1; // fewer fields come first when all before are equal
    if (b[i] === undefined) return 1;
    const c = cmpIdent(a[i], b[i]);
    if (c) return c;
  }
  return 0;
}

/** Why a comes before or after b, in words. */
export function explainOrder(a: SemVer, b: SemVer): string {
  for (const k of ['major', 'minor', 'patch'] as const) {
    const c = cmpNum(a[k], b[k]);
    if (c) return `The ${k} numbers differ: ${a[k]} ${c < 0 ? 'is lower than' : 'is higher than'} ${b[k]}. Later parts do not matter.`;
  }
  if (!a.pre.length && !b.pre.length) {
    return a.build.join('.') !== b.build.join('.') ? 'Only the build metadata differs, and SemVer ignores it when ordering versions.' : 'They are the same version.';
  }
  const core = `${a.major}.${a.minor}.${a.patch}`;
  if (!a.pre.length || !b.pre.length) return `A pre-release comes before its release: ${core}-${(a.pre.length ? a : b).pre.join('.')} is lower than ${core}.`;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === undefined || y === undefined) return `The pre-release labels match up to "${(x ?? y) === x ? a.pre.slice(0, i).join('.') : b.pre.slice(0, i).join('.')}", and the one with more parts comes later.`;
    const c = cmpIdent(x, y);
    if (!c) continue;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    const pos = `Part ${i + 1} of the pre-release`;
    if (xn && yn) return `${pos} differs: ${x} and ${y} are compared as numbers, so ${c < 0 ? x : y} comes first.`;
    if (xn !== yn) return `${pos} differs: a number (${xn ? x : y}) always comes before text (${xn ? y : x}).`;
    return `${pos} differs: "${clip(x)}" and "${clip(y)}" are compared letter by letter in ASCII order, so "${clip(c < 0 ? x : y)}" comes first.`;
  }
  return a.build.join('.') !== b.build.join('.') ? 'Only the build metadata differs, and SemVer ignores it when ordering versions.' : 'They are the same version.';
}

// ---------- bumping (as npm version and semver.inc do) ----------

export const BUMPS = ['major', 'minor', 'patch', 'premajor', 'preminor', 'prepatch', 'prerelease'] as const;
export type Bump = (typeof BUMPS)[number];

/** The next version. `preid` names the pre-release (beta → 1.3.0-beta.0). Build metadata is dropped. */
export function bump(v0: SemVer, kind: Bump, preid = ''): SemVer {
  const v: SemVer = { ...v0, pre: [...v0.pre], build: [] };
  const pre = () => {
    if (!v.pre.length) v.pre = ['0'];
    else {
      let i = v.pre.length;
      let done = false;
      while (--i >= 0) if (/^\d+$/.test(v.pre[i])) { v.pre[i] = incNum(v.pre[i]); done = true; break; }
      if (!done) v.pre.push('0');
    }
    if (preid) {
      if (v.pre[0] === preid) { if (!/^\d+$/.test(v.pre[1] ?? '')) v.pre = [preid, '0']; }
      else v.pre = [preid, '0'];
    }
  };
  switch (kind) {
    case 'major':
      if (!(v.minor === '0' && v.patch === '0' && v.pre.length)) v.major = incNum(v.major);
      v.minor = '0'; v.patch = '0'; v.pre = [];
      break;
    case 'minor':
      if (!(v.patch === '0' && v.pre.length)) v.minor = incNum(v.minor);
      v.patch = '0'; v.pre = [];
      break;
    case 'patch':
      if (!v.pre.length) v.patch = incNum(v.patch);
      v.pre = [];
      break;
    case 'premajor': v.pre = []; v.major = incNum(v.major); v.minor = '0'; v.patch = '0'; pre(); break;
    case 'preminor': v.pre = []; v.minor = incNum(v.minor); v.patch = '0'; pre(); break;
    case 'prepatch': v.pre = []; v.patch = incNum(v.patch); pre(); break;
    case 'prerelease':
      if (!v.pre.length) v.patch = incNum(v.patch);
      pre();
      break;
  }
  return v;
}

// ---------- ranges (npm style) ----------

type Op = '<' | '<=' | '>' | '>=' | '=';
export interface Comparator { op: Op; v: SemVer }
/** An empty set matches every version (*). */
export type ComparatorSet = Comparator[];

const PARTIAL = /^[vV=]?\s*(\*|[xX]|0|[1-9]\d*)(?:\.(\*|[xX]|0|[1-9]\d*)(?:\.(\*|[xX]|0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?)?)?$/;
const isX = (s: string | undefined) => s === undefined || s === '*' || s === 'x' || s === 'X';
const sv = (major: string, minor: string, patch: string, pre: string[] = []): SemVer => ({ major, minor, patch, pre, build: [] });
const ZERO = ['0'];

interface Partial { major?: string; minor?: string; patch?: string; pre: string[] }
function readPartial(t: string, whole: string): Partial {
  const m = PARTIAL.exec(t);
  if (!m) throw new RangeError(`"${clip(t)}" in "${clip(whole)}" is not a version or a pattern like 1.2.x.`);
  const [, a, b, c, pre] = m;
  const p: Partial = { pre: pre ? pre.split('.') : [] };
  if (p.pre.some((id) => !id || (/^\d+$/.test(id) && id.length > 1 && id[0] === '0'))) throw new RangeError(`The pre-release in "${clip(t)}" is not valid.`);
  if (!isX(a)) { p.major = a; if (!isX(b)) { p.minor = b; if (!isX(c)) p.patch = c; } }
  return p;
}

/** ~1.2.3, ^1.2.3, 1.2.x, >=1.2 and friends, as plain comparators. */
function expand(op: string, p: Partial): ComparatorSet {
  const { major: M, minor: m, patch: pt, pre } = p;
  if (op === '~') {
    if (M === undefined) return [];
    if (m === undefined) return [{ op: '>=', v: sv(M, '0', '0') }, { op: '<', v: sv(incNum(M), '0', '0', ZERO) }];
    return [{ op: '>=', v: sv(M, m, pt ?? '0', pt === undefined ? [] : pre) }, { op: '<', v: sv(M, incNum(m), '0', ZERO) }];
  }
  if (op === '^') {
    if (M === undefined) return [];
    if (m === undefined) return [{ op: '>=', v: sv(M, '0', '0') }, { op: '<', v: sv(incNum(M), '0', '0', ZERO) }];
    if (pt === undefined) {
      if (M === '0') return [{ op: '>=', v: sv(M, m, '0') }, { op: '<', v: sv(M, incNum(m), '0', ZERO) }];
      return [{ op: '>=', v: sv(M, m, '0') }, { op: '<', v: sv(incNum(M), '0', '0', ZERO) }];
    }
    const lo: Comparator = { op: '>=', v: sv(M, m, pt, pre) };
    if (M !== '0') return [lo, { op: '<', v: sv(incNum(M), '0', '0', ZERO) }];
    if (m !== '0') return [lo, { op: '<', v: sv(M, incNum(m), '0', ZERO) }];
    return [lo, { op: '<', v: sv(M, m, incNum(pt), ZERO) }];
  }
  // Plain comparators, possibly with x in them.
  const o = (op || '=') as Op;
  if (M === undefined) return o === '<' || o === '>' ? [{ op: '<', v: sv('0', '0', '0', ZERO) }] : [];
  if (m !== undefined && pt !== undefined) return [{ op: o, v: sv(M, m, pt, pre) }];
  const low = sv(M, m ?? '0', '0');
  const next = m === undefined ? sv(incNum(M), '0', '0') : sv(M, incNum(m), '0');
  switch (o) {
    case '=': return [{ op: '>=', v: low }, { op: '<', v: { ...next, pre: ZERO } }];
    case '>': return [{ op: '>=', v: next }];
    case '>=': return [{ op: '>=', v: low }];
    case '<': return [{ op: '<', v: { ...low, pre: ZERO } }];
    case '<=': return [{ op: '<', v: { ...next, pre: ZERO } }];
  }
  return [];
}

/** Parses an npm-style range into OR-ed sets of AND-ed comparators. Throws RangeError with a reason. */
export function parseRange(input: string): ComparatorSet[] {
  const text = input.trim();
  const sets: ComparatorSet[] = [];
  for (const alt of (text === '' ? '*' : text).split('||')) {
    const a = alt.trim();
    if (a === '') { sets.push([]); continue; }
    const hy = /^(\S+)\s+-\s+(\S+)$/.exec(a);
    if (hy) {
      const lo = readPartial(hy[1], a), hi = readPartial(hy[2], a);
      const set: ComparatorSet = [];
      if (lo.major !== undefined) set.push({ op: '>=', v: sv(lo.major, lo.minor ?? '0', lo.patch ?? '0', lo.patch !== undefined ? lo.pre : []) });
      if (hi.major !== undefined) {
        if (hi.patch !== undefined) set.push({ op: '<=', v: sv(hi.major, hi.minor!, hi.patch, hi.pre) });
        else set.push({ op: '<', v: hi.minor === undefined ? sv(incNum(hi.major), '0', '0', ZERO) : sv(hi.major, incNum(hi.minor), '0', ZERO) });
      }
      sets.push(set);
      continue;
    }
    // Operators may be followed by spaces: ">= 1.2.3".
    const tokens = a.replace(/(<=|>=|<|>|=|~>|~|\^)\s+/g, '$1').split(/\s+/);
    const set: ComparatorSet = [];
    for (const tok of tokens) {
      const m = /^(<=|>=|<|>|=|~>|~|\^)?(.*)$/.exec(tok)!;
      const op = m[1] === '~>' ? '~' : m[1] ?? '';
      if (m[2] === '') throw new RangeError(`"${clip(tok)}" has an operator but no version after it.`);
      if (/^[<>=~^]/.test(m[2])) throw new RangeError(`"${clip(tok)}" has two operators in a row.`);
      set.push(...expand(op, readPartial(m[2], a)));
    }
    sets.push(set);
  }
  return sets;
}

const test = (c: Comparator, v: SemVer) => {
  const r = compareSemVer(v, c.v);
  return c.op === '=' ? r === 0 : c.op === '<' ? r < 0 : c.op === '<=' ? r <= 0 : c.op === '>' ? r > 0 : r >= 0;
};

/**
 * npm's rule: a version passes a set when it passes every comparator. A pre-release passes only if a comparator
 * in the same set is a pre-release of the same major.minor.patch, so ^1.2.3 never picks up 1.5.0-beta.
 */
export function satisfies(v: SemVer, sets: ComparatorSet[], includePrerelease = false): boolean {
  return sets.some((set) => {
    if (!set.every((c) => test(c, v))) return false;
    if (!v.pre.length || includePrerelease) return true;
    return set.some((c) => c.v.pre.length > 0 && c.v.major === v.major && c.v.minor === v.minor && c.v.patch === v.patch);
  });
}

/** True when a pre-release was turned away only by npm's pre-release rule. */
export function blockedPrerelease(v: SemVer, sets: ComparatorSet[]): boolean {
  return v.pre.length > 0 && !satisfies(v, sets) && satisfies(v, sets, true);
}

/** The range written as plain comparators: ^1.2.3 → ">=1.2.3 <2.0.0-0". */
export function rangeText(sets: ComparatorSet[]): string {
  return sets.map((s) => (s.length ? s.map((c) => `${c.op === '=' ? '' : c.op}${formatSemVer(c.v)}`).join(' ') : '*')).join(' || ');
}
