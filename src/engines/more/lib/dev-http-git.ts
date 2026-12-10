// Batch dev-http-git: the request model shared by the request tools, string quoting for each language,
// a JSON reader that keeps numbers exactly as written, and the code generators (curl, fetch, Axios,
// HTTPie, Python requests, Go net/http, PHP cURL, Node.js http). Pure functions, unit tested.

// ---------- notes ----------

/** Something the person should know about a result. Titles are short; texts are full sentences. */
export interface Note { tone: 'info' | 'warning' | 'danger'; title: string; text?: string }
export type Message = { tone: 'success' | 'danger' | 'info' | 'warning'; title: string; text?: string };

const RANK = { info: 0, warning: 1, danger: 2 } as const;
/** At most this many notes are spelt out in one message; the rest are counted. */
const NOTE_CAP = 8;
/** Several notes become one message: the most serious tone, each note as a sentence. */
export function mergeNotes(all: Note[]): Message | undefined {
  const seen = new Set<string>();
  const notes = all.filter((n) => { const k = `${n.title}\n${n.text ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!notes.length) return undefined;
  const tone = notes.reduce<Note['tone']>((t, n) => (RANK[n.tone] > RANK[t] ? n.tone : t), 'info');
  if (notes.length === 1) return { tone, title: notes[0].title, text: notes[0].text };
  const shown = notes.slice(0, NOTE_CAP).map((n) => `${n.title}.${n.text ? ` ${n.text}` : ''}`);
  if (notes.length > NOTE_CAP) shown.push(`And ${(notes.length - NOTE_CAP).toLocaleString('en-US')} more like these.`);
  return { tone, title: `${notes.length.toLocaleString('en-US')} things to check`, text: shown.join(' ') };
}

/**
 * Appends lists and single lines in order. push(...list) passes every item as an argument, which
 * overflows the stack past about 100,000 items (a pasted command with a huge form, say).
 */
export function append(to: string[], ...parts: (string | readonly string[])[]): string[] {
  for (const p of parts) {
    if (typeof p === 'string') to.push(p);
    else for (const x of p) to.push(x);
  }
  return to;
}

// ---------- quoting ----------

/**
 * A word for a POSIX shell (bash, zsh, sh): bare when nothing in it is special, else in single quotes.
 * A word starting with "=" is quoted too: zsh reads "=name" as the path of the command called name.
 */
export function shq(s: string): string {
  if (s !== '' && /^[A-Za-z0-9_@%+:,./-][A-Za-z0-9_@%+=:,./-]*$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

const CTRL = /[\0-\x08\x0b-\x1f\x7f]/;
/**
 * A word that must stay on one line: line breaks and control characters use $'…' quoting
 * (bash, zsh, ksh and POSIX.1-2024 shells), everything else uses plain quoting.
 */
export function shqLine(s: string): string {
  if (!/[\n\r]/.test(s) && !CTRL.test(s)) return shq(s);
  const esc = s.replace(/[\\'\n\r\t\0-\x08\x0b-\x1f\x7f]/g, (c) => ({ '\\': '\\\\', "'": "\\'", '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c] ?? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`));
  return `$'${esc}'`;
}

const hex4 = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
/** A JavaScript string in single quotes. */
export function jsq(s: string): string {
  return `'${s.replace(/[\\'\n\r\t\u2028\u2029\0-\x1f\x7f]/g, (c) => ({ '\\': '\\\\', "'": "\\'", '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c] ?? hex4(c)))}'`;
}

/** A Python string in single quotes. */
export function pyq(s: string): string {
  return `'${s.replace(/[\\'\n\r\t\0-\x1f\x7f]/g, (c) => ({ '\\': '\\\\', "'": "\\'", '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c] ?? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`))}'`;
}

/** A Go interpreted string ("…"). */
export function goq(s: string): string {
  return `"${s.replace(/[\\"\n\r\t\0-\x1f\x7f]/g, (c) => ({ '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c] ?? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`))}"`;
}
/** A Go raw string (`…`) when it can hold the text, which keeps JSON readable; otherwise "…". */
export function goRaw(s: string): string {
  return /[`\r]/.test(s) || /[\0-\x08\x0b-\x1f\x7f]/.test(s) ? goq(s) : `\`${s}\``;
}

/** A PHP single-quoted string. Only \ and ' are special inside it. */
export function phpq(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

// ---------- percent-encoding ----------

/** RFC 3986 encoding: everything but letters, digits and - . _ ~ is encoded; spaces become %20. */
export function encodeRfc3986(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
/** Form encoding (application/x-www-form-urlencoded), with spaces as + or %20. */
export const encodeForm = (s: string, plus = true) => (plus ? encodeRfc3986(s).replace(/%20/g, '+') : encodeRfc3986(s));
/** Decodes a query or form value; null when a % sequence is broken. */
export function decodeForm(s: string, plus = true): string | null {
  try { return decodeURIComponent(plus ? s.replace(/\+/g, ' ') : s); } catch { return null; }
}

/** UTF-8 text to Base64 (btoa alone fails on characters outside Latin-1). */
export function base64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ---------- JSON that keeps numbers as written ----------

/** Parsed JSON. Numbers keep their text, so 12345678901234567890 is not rounded on the way through. */
export type JNode =
  | { t: 'obj'; e: [string, JNode][] }
  | { t: 'arr'; e: JNode[] }
  | { t: 'str'; v: string }
  | { t: 'num'; raw: string }
  | { t: 'lit'; v: 'true' | 'false' | 'null' };

export type JsonRead = { ok: true; node: JNode } | { ok: false; reason: string; line: number; col: number };

/** Reads JSON, or says where and why it is invalid (line and column count from 1). */
export function readJson(text: string): JsonRead {
  let i = 0;
  class Fail { constructor(public at: number, public reason: string) {} }
  const fail = (reason: string, at = i): never => { throw new Fail(at, reason); };
  const ws = () => { while (i < text.length && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++; };
  const str = (): string => {
    const start = i++;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') { i++; return JSON.parse(text.slice(start, i)) as string; }
      if (c === '\\') {
        const n = text[i + 1];
        if (n === 'u') { if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) fail('Invalid \\u escape: it needs 4 hex digits'); i += 6; continue; }
        if (!n || !'"\\/bfnrt'.includes(n)) fail(`Invalid escape \\${n ?? ''}`);
        i += 2; continue;
      }
      if (c < ' ') fail('Line break or control character inside a string');
      i++;
    }
    return fail('This string is never closed', start);
  };
  const value = (depth: number): JNode => {
    if (depth > 400) fail('The JSON is nested too deeply');
    ws();
    const c = text[i];
    if (c === '{') {
      i++; ws();
      const e: [string, JNode][] = [];
      if (text[i] === '}') { i++; return { t: 'obj', e }; }
      for (;;) {
        ws();
        if (text[i] === '}') fail('Trailing comma before "}"');
        if (text[i] !== '"') fail(text[i] === "'" ? 'Keys must be in "double quotes", not single quotes' : 'Keys must be in "double quotes"');
        const k = str(); ws();
        if (text[i] !== ':') fail('Expected ":" after the key');
        i++;
        e.push([k, value(depth + 1)]); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return { t: 'obj', e }; }
        fail(text[i] === undefined ? 'The JSON ends before "}"' : 'Expected "," or "}"');
      }
    }
    if (c === '[') {
      i++; ws();
      const e: JNode[] = [];
      if (text[i] === ']') { i++; return { t: 'arr', e }; }
      for (;;) {
        ws();
        if (text[i] === ']') fail('Trailing comma before "]"');
        e.push(value(depth + 1)); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return { t: 'arr', e }; }
        fail(text[i] === undefined ? 'The JSON ends before "]"' : 'Expected "," or "]"');
      }
    }
    if (c === '"') return { t: 'str', v: str() };
    if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
      if (!m) fail('Invalid number');
      i += m![0].length;
      if (/[0-9.]/.test(text[i] ?? '')) fail('Invalid number');
      return { t: 'num', raw: m![0] };
    }
    for (const lit of ['true', 'false', 'null'] as const) if (text.startsWith(lit, i)) { i += lit.length; return { t: 'lit', v: lit }; }
    if (c === undefined) fail('The JSON ends too early');
    if (c === '}' || c === ']') fail('A value is missing here');
    if (c === "'") fail('Strings must use "double quotes"');
    return fail(`Unexpected character ${JSON.stringify(c)}`);
  };
  try {
    const node = value(0); ws();
    if (i < text.length) fail('Unexpected text after the JSON value');
    return { ok: true, node };
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
    const before = text.slice(0, e.at);
    const line = before.split('\n').length;
    return { ok: false, reason: e.reason, line, col: e.at - before.lastIndexOf('\n') };
  }
}

/** Compact JSON text from a node, numbers as written. */
export function jsonText(n: JNode): string {
  switch (n.t) {
    case 'obj': return `{${n.e.map(([k, v]) => `${JSON.stringify(k)}:${jsonText(v)}`).join(',')}}`;
    case 'arr': return `[${n.e.map(jsonText).join(',')}]`;
    case 'str': return JSON.stringify(n.v);
    case 'num': return n.raw;
    default: return n.v;
  }
}

const JS_KEY = /^[A-Za-z_$][\w$]*$/;
/** A JavaScript literal for a JSON node, indented, with trailing commas on multi-line objects. */
export function jsLiteral(n: JNode, pad = '', step = '  '): string {
  const inner = pad + step;
  if (n.t === 'obj') return n.e.length ? `{\n${n.e.map(([k, v]) => `${inner}${JS_KEY.test(k) ? k : jsq(k)}: ${jsLiteral(v, inner, step)},`).join('\n')}\n${pad}}` : '{}';
  if (n.t === 'arr') return n.e.length ? `[\n${n.e.map((v) => `${inner}${jsLiteral(v, inner, step)},`).join('\n')}\n${pad}]` : '[]';
  if (n.t === 'str') return jsq(n.v);
  return n.t === 'num' ? n.raw : n.v;
}

/** A Python literal (dict, list, True, False, None) for a JSON node. */
export function pyLiteral(n: JNode, pad = '', step = '    '): string {
  const inner = pad + step;
  if (n.t === 'obj') return n.e.length ? `{\n${n.e.map(([k, v]) => `${inner}${pyq(k)}: ${pyLiteral(v, inner, step)},`).join('\n')}\n${pad}}` : '{}';
  if (n.t === 'arr') return n.e.length ? `[\n${n.e.map((v) => `${inner}${pyLiteral(v, inner, step)},`).join('\n')}\n${pad}]` : '[]';
  if (n.t === 'str') return pyq(n.v);
  if (n.t === 'num') return n.raw;
  return { true: 'True', false: 'False', null: 'None' }[n.v];
}

/** A number's exact decimal value as digits and a power of ten, so 1.50e+3 and 1500 give the same key. */
function decimalKey(raw: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m) return raw;
  let digits = (m[2] + (m[3] ?? '')).replace(/^0+/, '');
  if (!digits) return '0';
  let exp = Number(m[4] ?? 0) - (m[3]?.length ?? 0);
  const zeros = /0*$/.exec(digits)![0].length;
  digits = digits.slice(0, digits.length - zeros);
  exp += zeros;
  return `${m[1]}${digits}e${exp}`;
}

/**
 * Why a JSON value cannot become a JavaScript or Python literal without changing what is sent, or null
 * when it can. A literal rounds numbers past about 16 digits (long IDs) and turns 1e400 into Infinity
 * (Python keeps whole numbers exact), keeps only the last of a repeated key, and in JavaScript reads a
 * "__proto__" key as the object's prototype.
 */
export function literalProblem(n: JNode, lang: 'js' | 'py'): string | null {
  const stack: JNode[] = [n];
  while (stack.length) {
    const x = stack.pop()!;
    if (x.t === 'num') {
      if (lang === 'py' && /^-?\d+$/.test(x.raw)) continue;
      const v = Number(x.raw);
      if (!Number.isFinite(v) || decimalKey(String(v)) !== decimalKey(x.raw)) {
        const shown = x.raw.length > 24 ? `${x.raw.slice(0, 24)}…` : x.raw;
        return `the number ${shown}, which ${lang === 'js' ? 'JavaScript' : 'Python'} would round`;
      }
    } else if (x.t === 'obj') {
      const keys = new Set<string>();
      for (const [k, v] of x.e) {
        const shown = k.length > 40 ? `${k.slice(0, 40)}…` : k;
        if (keys.has(k)) return `the key "${shown}" twice, and an object literal keeps only the last`;
        if (lang === 'js' && k === '__proto__') return 'a "__proto__" key, which a JavaScript object literal reads as its prototype';
        keys.add(k);
        stack.push(v);
      }
    } else if (x.t === 'arr') for (const v of x.e) stack.push(v);
  }
  return null;
}

/** The JSON body as a literal for the language, or why it is sent as text instead. */
function jsonFor(body: Body, lang: 'js' | 'py'): { node?: JNode; note?: Note } {
  const j = jsonOf(body);
  if (!j?.ok) return {};
  const why = literalProblem(j.node, lang);
  if (!why) return { node: j.node };
  return { note: { tone: 'info', title: 'The JSON is sent as text', text: `It has ${why}. Sending the text keeps the body exactly as written.` } };
}

// ---------- the request ----------

export interface Part { name: string; value: string; file: boolean; type?: string; filename?: string }
export type Body =
  | { kind: 'none' }
  /** JSON text as written (it may be invalid: then it is sent as plain text). */
  | { kind: 'json'; text: string }
  /** application/x-www-form-urlencoded, as decoded name and value pairs. */
  | { kind: 'form'; pairs: [string, string][] }
  | { kind: 'text'; text: string }
  | { kind: 'multipart'; parts: Part[] };
export type Auth = { kind: 'basic'; user: string; pass: string } | { kind: 'bearer'; token: string };

export interface Req {
  method: string;
  url: string;
  /** Headers in order, without the ones auth adds. */
  headers: [string, string][];
  body: Body;
  auth?: Auth;
  follow?: boolean;
  insecure?: boolean;
  compressed?: boolean;
  /** Seconds; 0 or undefined for none. */
  timeout?: number;
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
/** Methods that should not carry a body (fetch refuses one). */
export const noBody = (method: string) => method === 'GET' || method === 'HEAD';

export const findHeader = (headers: [string, string][], name: string) => headers.find(([k]) => k.toLowerCase() === name.toLowerCase());
const hasHeader = (headers: [string, string][], name: string) => !!findHeader(headers, name);

/** JSON is parsed once per request; invalid JSON is sent as text and noted. */
function jsonOf(body: Body): JsonRead | null {
  return body.kind === 'json' ? readJson(body.text.trim()) : null;
}

/** The Content-Type the body needs when the code must set it by hand (multipart sets its own). */
function impliedType(body: Body): string | undefined {
  if (body.kind === 'json') return 'application/json';
  if (body.kind === 'form') return 'application/x-www-form-urlencoded';
  if (body.kind === 'text') return 'text/plain';
  return undefined;
}

/** Headers to write: the request's own, plus the Content-Type the body needs when it is missing. */
function headersWithType(r: Req, add: (Body['kind'])[]): [string, string][] {
  const out = r.headers.filter(([k]) => k.toLowerCase() !== 'content-length');
  const type = impliedType(r.body);
  if (type && add.includes(r.body.kind) && !hasHeader(out, 'content-type')) out.push(['Content-Type', type]);
  // A multipart body sets its own boundary: a hand-written multipart Content-Type would break it.
  if (r.body.kind === 'multipart') return out.filter(([k, v]) => !(k.toLowerCase() === 'content-type' && /multipart/i.test(v)));
  return out;
}

const authHeader = (a: Auth) => (a.kind === 'bearer' ? `Bearer ${a.token}` : `Basic ${base64Utf8(`${a.user}:${a.pass}`)}`);

export interface Generated { code: string; notes: Note[] }

// ---------- curl ----------

export interface CurlOpts { multiline: boolean; include?: boolean; fail?: boolean; silent?: boolean; verbose?: boolean }

/** A curl command for a POSIX shell. */
export function toCurl(r: Req, o: CurlOpts): Generated {
  const notes: Note[] = [];
  const q = o.multiline ? shq : shqLine;
  const head = ['curl'];
  const hasBody = r.body.kind !== 'none';
  // curl works out GET and POST itself; -X HEAD would make it wait for a body that never comes, so -I is used.
  if (r.method === 'HEAD') head.push('-I');
  else if (!(r.method === 'GET' && !hasBody) && !(r.method === 'POST' && hasBody)) head.push('-X', shq(r.method));
  // curl reads [ ] and { } in a URL as a pattern for several URLs (filter[name]=x fails as a "bad range");
  // -g turns that off.
  if (/[[\]{}]/.test(r.url)) head.push('-g');
  head.push(q(r.url));
  const lines: string[] = [];
  // "Name;" is how curl sends a header with no value ("Name:" alone would remove it).
  for (const [k, v] of headersWithType(r, ['json', 'text'])) lines.push(`-H ${q(v === '' ? `${k};` : `${k}: ${v}`)}`);
  if (r.auth?.kind === 'basic') lines.push(`-u ${q(r.auth.pass ? `${r.auth.user}:${r.auth.pass}` : r.auth.user)}`);
  if (r.auth?.kind === 'bearer') lines.push(`-H ${q(`Authorization: Bearer ${r.auth.token}`)}`);
  const b = r.body;
  if (b.kind === 'json') {
    const j = jsonOf(b)!;
    // On one line the JSON is made compact; across lines it keeps its layout inside the quotes.
    lines.push(`--data-raw ${q(j.ok && !o.multiline ? jsonText(j.node) : b.text.trim())}`);
  } else if (b.kind === 'form') {
    // curl encodes the value of --data-urlencode name=value; the name must already be encoded. With no
    // name, "=value" would send the value alone, so that field is written out already encoded.
    for (const [k, v] of b.pairs) lines.push(k ? `--data-urlencode ${q(`${encodeForm(k)}=${v}`)}` : `--data-raw ${q(`=${encodeForm(v)}`)}`);
  } else if (b.kind === 'text') lines.push(`--data-raw ${q(b.text)}`);
  else if (b.kind === 'multipart') {
    // A file name with ; , " or spaces goes in double quotes, as curl's -F syntax asks.
    const fname = (n: string) => (/[;,"\\\s]/.test(n) ? `"${n.replace(/["\\]/g, '\\$&')}"` : n);
    for (const p of b.parts) {
      lines.push(p.file
        ? `-F ${q(`${p.name}=@${p.value}${p.type ? `;type=${p.type}` : ''}${p.filename ? `;filename=${fname(p.filename)}` : ''}`)}`
        : `--form-string ${q(`${p.name}=${p.value}`)}`);
    }
  }
  if (r.follow) lines.push('-L');
  if (r.insecure) lines.push('-k');
  if (r.compressed) lines.push('--compressed');
  if (o.include) lines.push('-i');
  if (o.fail) lines.push('--fail-with-body');
  if (o.silent) lines.push('-sS');
  if (o.verbose) lines.push('-v');
  if (r.timeout) lines.push(`--max-time ${r.timeout}`);
  if (r.auth?.kind === 'basic' && !r.auth.pass) notes.push({ tone: 'info', title: 'No password given', text: 'curl will ask for it when the command runs.' });
  const code = o.multiline && lines.length ? [head.join(' '), ...lines.map((l) => `  ${l}`)].join(' \\\n') : [...head, ...lines].join(' ');
  return { code, notes };
}

// ---------- JavaScript: fetch ----------

export interface FetchOpts { style: 'await' | 'function'; read: 'json' | 'text' | 'blob' | 'none'; credentials?: boolean }

/** `'Basic ' + btoa('user:pass')` when btoa can encode it, else the Base64 worked out here. */
function jsBasic(a: Extract<Auth, { kind: 'basic' }>): string {
  const pair = `${a.user}:${a.pass}`;
  return /^[\x20-\x7e]*$/.test(pair) ? `'Basic ' + btoa(${jsq(pair)})` : `${jsq(`Basic ${base64Utf8(pair)}`)} // encoded here: btoa() cannot encode these characters`;
}

function jsHeaders(headers: [string, string][], auth: Auth | undefined, pad: string): string[] {
  const lines = headers.map(([k, v]) => `${pad}${jsq(k)}: ${jsq(v)},`);
  if (auth?.kind === 'bearer') lines.push(`${pad}'Authorization': ${jsq(`Bearer ${auth.token}`)},`);
  if (auth?.kind === 'basic') {
    const v = jsBasic(auth);
    lines.push(v.includes(' // ') ? `${pad}'Authorization': ${v.replace(' // ', ', // ')}` : `${pad}'Authorization': ${v},`);
  }
  return lines;
}

/** Lines that build a FormData before the request, and whether a file is read from disk. */
function jsFormData(parts: Part[]): { lines: string[]; usesFile: boolean } {
  const lines = ['const form = new FormData();'];
  let usesFile = false;
  for (const p of parts) {
    if (!p.file) { lines.push(`form.append(${jsq(p.name)}, ${jsq(p.value)});`); continue; }
    usesFile = true;
    const name = p.filename ?? p.value.split(/[\\/]/).pop() ?? p.value;
    lines.push(`form.append(${jsq(p.name)}, await openAsBlob(${jsq(p.value)}${p.type ? `, { type: ${jsq(p.type)} }` : ''}), ${jsq(name)});`);
  }
  return { lines, usesFile };
}

const FORBIDDEN_IN_BROWSERS = new Set(['accept-charset', 'accept-encoding', 'connection', 'content-length', 'cookie', 'date', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via', 'user-agent']);

const indent = (s: string, pad: string) => s.split('\n').map((l) => (l ? pad + l : l)).join('\n');

/** The pairs of a form as a JS URLSearchParams argument: an object, or a list when a name repeats. */
function jsPairs(pairs: [string, string][], pad: string): string {
  if (!pairs.length) return '';
  const dup = new Set(pairs.map(([k]) => k)).size < pairs.length;
  const inner = pad + '  ';
  if (dup) return `[\n${pairs.map(([k, v]) => `${inner}[${jsq(k)}, ${jsq(v)}],`).join('\n')}\n${pad}]`;
  return `{\n${pairs.map(([k, v]) => `${inner}${JS_KEY.test(k) ? k : jsq(k)}: ${jsq(v)},`).join('\n')}\n${pad}}`;
}

/** JavaScript fetch() code with async/await, a status check and the response read as asked. */
export function toFetch(r: Req, o: FetchOpts): Generated {
  const notes: Note[] = [];
  const top: string[] = [];
  const pre: string[] = [];
  const opts: string[] = [];
  if (r.method !== 'GET') opts.push(`method: ${jsq(r.method)},`);
  const headers = headersWithType(r, ['json']);
  const h = jsHeaders(headers, r.auth, '  ');
  if (h.length) append(opts, 'headers: {', h, '},');
  const b = r.body;
  if (b.kind === 'json') {
    const j = jsonFor(b, 'js');
    if (j.note) notes.push(j.note);
    opts.push(j.node ? `body: JSON.stringify(${jsLiteral(j.node)}),` : `body: ${jsq(b.text.trim())},`);
  } else if (b.kind === 'form') opts.push(`body: new URLSearchParams(${jsPairs(b.pairs, '')}),`);
  else if (b.kind === 'text') opts.push(`body: ${jsq(b.text)},`);
  else if (b.kind === 'multipart') {
    const f = jsFormData(b.parts);
    if (f.usesFile) top.push("import { openAsBlob } from 'node:fs';", '', '// In a browser, append a File from an <input type="file"> instead of openAsBlob().');
    append(pre, f.lines, '');
    opts.push('body: form,');
  }
  if (r.timeout) opts.push(`signal: AbortSignal.timeout(${Math.round(r.timeout * 1000)}),`);
  if (o.credentials) opts.push("credentials: 'include',");
  if (r.insecure) notes.push({ tone: 'warning', title: 'Certificate checks stay on', text: 'fetch has no setting to skip them. Fix the certificate, or use Node.js with a trusted CA.' });
  const blocked = [...new Set(headers.filter(([k]) => FORBIDDEN_IN_BROWSERS.has(k.toLowerCase()) || /^(sec-|proxy-)/i.test(k)).map(([k]) => k))];
  if (blocked.length) notes.push({ tone: 'info', title: `Browsers ignore ${blocked.join(', ')}`, text: 'Browsers set these headers themselves. They are sent when the code runs in Node.js.' });

  const call = opts.length ? `fetch(${jsq(r.url)}, {\n${indent(opts.join('\n'), '  ')}\n})` : `fetch(${jsq(r.url)})`;
  const read = r.method === 'HEAD' ? 'none' : o.read;
  const check = ['if (!response.ok) {', '  throw new Error(`Request failed: ${response.status} ${response.statusText}`);', '}'];
  const reader = read === 'json' ? 'response.status === 204 ? null : await response.json()' : read === 'text' ? 'await response.text()' : read === 'blob' ? 'await response.blob()' : '';
  const catchBody = r.timeout
    ? ["if (error.name === 'TimeoutError') {", `  console.error('The request took longer than ${r.timeout} seconds.');`, '} else {', '  console.error(error);', '}']
    : ['console.error(error);'];
  let code: string;
  if (o.style === 'function') {
    const body = [
      ...pre,
      `const response = await ${call};`,
      '',
      ...check,
      ...(reader ? ['', `return ${reader.replace(/^await /, '').replace(/: await /, ': ')};`] : ['', 'return response;']),
    ];
    code = [
      'async function sendRequest() {', indent(body.join('\n'), '  '), '}', '',
      'sendRequest()',
      `  .then((${reader ? 'data' : 'response'}) => console.log(${reader ? 'data' : 'response.status'}))`,
      '  .catch((error) => {', indent(catchBody.join('\n'), '    '), '  });',
    ].join('\n');
  } else {
    const body = [
      ...pre,
      `const response = await ${call};`,
      '',
      ...check,
      '',
      ...(reader ? [`const data = ${reader};`, 'console.log(data);'] : ['console.log(response.status, response.statusText);']),
    ];
    code = ['// Top-level await works in modules: an .mjs file or <script type="module">.', 'try {', indent(body.join('\n'), '  '), '} catch (error) {', indent(catchBody.join('\n'), '  '), '}'].join('\n');
  }
  return { code: [...top, ...(top.length ? [''] : []), code].join('\n'), notes };
}

// ---------- JavaScript: Axios ----------

export interface AxiosOpts { module: 'esm' | 'cjs'; call: 'config' | 'method' }

/** Axios code with async/await and error handling that tells HTTP errors from network errors. */
export function toAxios(r: Req, o: AxiosOpts): Generated {
  const notes: Note[] = [];
  const imports = [o.module === 'esm' ? "import axios from 'axios';" : "const axios = require('axios');"];
  const pre: string[] = [];
  let data: string | undefined;
  const b = r.body;
  const j = b.kind === 'json' ? jsonFor(b, 'js') : {};
  if (j.note) notes.push(j.note);
  // Axios sets JSON and form types itself; plain text and JSON sent as text need theirs written out.
  const headers = headersWithType(r, b.kind === 'json' && !j.node ? ['json', 'text'] : ['text']);
  // Axios checks text sent as JSON: text that does not parse is sent as a quoted JSON string. Turning
  // its transform off sends the text as written, as curl does.
  const rawJson = (b.kind === 'json' && !jsonOf(b)!.ok)
    || (b.kind === 'text' && /json/i.test(findHeader(headers, 'content-type')?.[1] ?? '') && !readJson(b.text.trim()).ok);
  if (b.kind === 'json') data = j.node ? jsLiteral(j.node) : jsq(b.text.trim());
  else if (b.kind === 'form') data = `new URLSearchParams(${jsPairs(b.pairs, '')})`;
  else if (b.kind === 'text') data = jsq(b.text);
  else if (b.kind === 'multipart') {
    const f = jsFormData(b.parts);
    if (f.usesFile) imports.push(o.module === 'esm' ? "import { openAsBlob } from 'node:fs';" : "const { openAsBlob } = require('node:fs');");
    append(pre, f.lines, '');
    data = 'form';
  }
  if (r.insecure) imports.push(o.module === 'esm' ? "import https from 'node:https';" : "const https = require('node:https');");
  const config: string[] = [];
  const h = headers.map(([k, v]) => `  ${jsq(k)}: ${jsq(v)},`);
  if (r.auth?.kind === 'bearer') h.push(`  'Authorization': ${jsq(`Bearer ${r.auth.token}`)},`);
  // In browsers Axios encodes the user name with btoa(), which fails beyond Latin-1: such names are encoded here.
  const basicHere = r.auth?.kind === 'basic' && /[^\x00-\x7f]/.test(r.auth.user + r.auth.pass);
  if (r.auth?.kind === 'basic' && basicHere) h.push(`  'Authorization': ${jsq(`Basic ${base64Utf8(`${r.auth.user}:${r.auth.pass}`)}`)}, // UTF-8, encoded here`);
  if (h.length) append(config, 'headers: {', h, '},');
  if (rawJson) config.push('transformRequest: [(text) => text], // send the text exactly as written');
  if (r.auth?.kind === 'basic' && !basicHere) config.push(`auth: { username: ${jsq(r.auth.user)}, password: ${jsq(r.auth.pass)} },`);
  if (r.timeout) config.push(`timeout: ${Math.round(r.timeout * 1000)},`);
  if (r.insecure) config.push('// Skips certificate checks (Node.js only). Use it for local testing, never in production.', 'httpsAgent: new https.Agent({ rejectUnauthorized: false }),');

  const m = r.method.toLowerCase();
  const block = (lines: string[]) => indent(lines.join('\n'), '  ');
  let call: string;
  const shortcut = ['get', 'delete', 'head', 'options', 'post', 'put', 'patch'].includes(m);
  if (o.call === 'method' && shortcut) {
    const withData = ['post', 'put', 'patch'].includes(m);
    const args = [jsq(r.url)];
    if (withData) args.push(data ?? 'undefined');
    else if (data) config.unshift(`data: ${data},`);
    if (config.length) args.push(`{\n${block(config)}\n}`);
    call = `axios.${m}(${args.join(', ')})`;
  } else {
    const all = [`method: ${jsq(m)},`, `url: ${jsq(r.url)},`, ...(data ? [`data: ${data},`] : []), ...config];
    call = `axios({\n${block(all)}\n})`;
  }
  const tryBody = [...pre, `const response = await ${call};`, r.method === 'HEAD' ? 'console.log(response.status, response.headers);' : 'console.log(response.data);'];
  const catchBody = [
    'if (axios.isAxiosError(error) && error.response) {',
    '  // The server answered with a status outside 2xx.',
    '  console.error(`Request failed: ${error.response.status}`, error.response.data);',
    '} else {',
    '  // No answer: a network problem, a timeout or a bad URL.',
    '  console.error(error.message);',
    '}',
  ];
  const tryCatch = ['try {', block(tryBody), '} catch (error) {', block(catchBody), '}'];
  const code = o.module === 'esm'
    ? [...imports, '', ...tryCatch].join('\n')
    : [...imports, '', 'async function sendRequest() {', block(tryCatch), '}', '', 'sendRequest();'].join('\n');
  return { code, notes };
}

// ---------- HTTPie ----------

// HTTPie request items are name, separator, value: "name=text", "name:=json", "Header:value", "file@path".
// The separator characters (: = @ ;) in a name are escaped with a backslash. In JSON names, [ and ] are
// escaped too, since HTTPie 3 reads them as nested paths.
const httpieKey = (k: string, json = false) => k.replace(json ? /([:=@;[\]])/g : /([:=@;])/g, '\\$1');
/** A value starting with = or @ would join the separator before it (== and =@ mean other things), so it is escaped. */
const httpieValue = (v: string) => (/^[=@]/.test(v) ? `\\${v}` : v);
/** HTTPie reads a backslash before : = @ or ; as an escape, even in a value, so such text cannot go in an item. */
const httpieUnsafe = (s: string) => /\\[:=@;]/.test(s);

export function toHttpie(r: Req, o: { multiline: boolean }): Generated {
  const notes: Note[] = [];
  const q = o.multiline ? shq : shqLine;
  const flags: string[] = [];
  const items: string[] = [];
  const b = r.body;
  if (b.kind === 'form') flags.push('--form');
  if (b.kind === 'multipart') flags.push('--multipart');
  if (r.follow) flags.push('--follow');
  if (r.insecure) flags.push('--verify=no');
  if (r.timeout) flags.push(`--timeout=${r.timeout}`);
  if (r.auth?.kind === 'basic') flags.push(`-a ${q(r.auth.pass ? `${r.auth.user}:${r.auth.pass}` : r.auth.user)}`);
  if (r.auth?.kind === 'bearer') flags.push('-A bearer', `-a ${q(r.auth.token)}`);
  const j = jsonOf(b);
  // A JSON object becomes items (name=text, name:=other JSON) when every name and text can be written as
  // one. HTTPie reads the items with Python, so a repeated key or a number Python would round needs --raw.
  const asItems = !!j && j.ok && j.node.t === 'obj' && j.node.e.length > 0
    && j.node.e.every(([k, v]) => k !== '' && !k.includes('\\') && !(v.t === 'str' && httpieUnsafe(v.v)))
    && !literalProblem(j.node, 'py');
  const headers = headersWithType(r, (j && !asItems) || b.kind === 'text' ? ['json', 'text'] : []);
  let unsafe = false;
  for (const [k, v] of headers) {
    unsafe ||= httpieUnsafe(v);
    items.push(q(v === '' ? `${k};` : `${k}:${httpieValue(v)}`));
  }
  if (b.kind === 'json') {
    if (asItems && j!.ok && j!.node.t === 'obj') {
      for (const [k, v] of j!.node.e) items.push(q(v.t === 'str' ? `${httpieKey(k, true)}=${httpieValue(v.v)}` : `${httpieKey(k, true)}:=${jsonText(v)}`));
    } else flags.push(`--raw ${q(j!.ok && !o.multiline ? jsonText(j!.node) : b.text.trim())}`);
  } else if (b.kind === 'form') {
    for (const [k, v] of b.pairs) { unsafe ||= httpieUnsafe(k + v); items.push(q(`${httpieKey(k)}=${httpieValue(v)}`)); }
  } else if (b.kind === 'text') flags.push(`--raw ${q(b.text)}`);
  else if (b.kind === 'multipart') {
    for (const p of b.parts) {
      unsafe ||= httpieUnsafe(p.name + p.value);
      items.push(q(p.file ? `${httpieKey(p.name)}@${p.value}${p.type ? `;type=${p.type}` : ''}` : `${httpieKey(p.name)}=${httpieValue(p.value)}`));
    }
  }
  if (unsafe) notes.push({ tone: 'warning', title: 'Check the backslashes', text: 'HTTPie reads a backslash before : = @ or ; as an escape, so it drops that backslash. Send such text with curl instead.' });
  if (r.auth?.kind === 'basic' && !r.auth.pass) notes.push({ tone: 'info', title: 'No password given', text: 'HTTPie will ask for it when the command runs.' });
  if (flags.some((f) => f.startsWith('--raw'))) notes.push({ tone: 'info', title: 'Uses --raw', text: 'It needs HTTPie 3.0 or later.' });
  // Every option goes before the method and URL: older Python versions cannot read options after the items.
  const raw = flags.find((f) => f.startsWith('--raw'));
  const head = ['http', ...flags.filter((f) => f !== raw)].join(' ');
  const target = `${shq(r.method)} ${q(r.url)}`;
  let code: string;
  if (!o.multiline) code = [head, raw, target, ...items].filter(Boolean).join(' ');
  else if (raw) code = [head, `  ${raw}`, `  ${target}`, ...items.map((l) => `  ${l}`)].join(' \\\n');
  else code = [`${head} ${target}`, ...items.map((l) => `  ${l}`)].join(' \\\n');
  return { code, notes };
}

// ---------- Python requests ----------

export function toPython(r: Req): Generated {
  const notes: Note[] = [];
  const lines = ['import requests', '', `url = ${pyq(r.url)}`];
  const args = ['url'];
  const b = r.body;
  const j = b.kind === 'json' ? jsonFor(b, 'py') : {};
  if (j.note) notes.push(j.note);
  const headers = headersWithType(r, b.kind === 'json' && !j.node ? ['json', 'text'] : ['text']);
  if (r.auth?.kind === 'bearer') headers.push(['Authorization', `Bearer ${r.auth.token}`]);
  if (headers.length) {
    append(lines, 'headers = {', headers.map(([k, v]) => `    ${pyq(k)}: ${pyq(v)},`), '}');
    args.push('headers=headers');
  }
  if (b.kind === 'json' && j.node) { lines.push(`payload = ${pyLiteral(j.node)}`); args.push('json=payload'); }
  else if (b.kind === 'json' || b.kind === 'text') { lines.push(`data = ${pyq(b.kind === 'json' ? b.text.trim() : b.text)}`); args.push("data=data.encode('utf-8')"); }
  else if (b.kind === 'form') {
    const dup = new Set(b.pairs.map(([k]) => k)).size < b.pairs.length;
    lines.push(dup ? `data = [\n${b.pairs.map(([k, v]) => `    (${pyq(k)}, ${pyq(v)}),`).join('\n')}\n]` : `data = {\n${b.pairs.map(([k, v]) => `    ${pyq(k)}: ${pyq(v)},`).join('\n')}\n}`);
    args.push('data=data');
  } else if (b.kind === 'multipart') {
    // Text fields go in files= as (None, value) so the whole body is multipart, as curl sends it.
    const entries = b.parts.map((p) => {
      if (!p.file) return `    (${pyq(p.name)}, (None, ${pyq(p.value)})),`;
      const name = p.filename ?? p.value.split(/[\\/]/).pop() ?? p.value;
      return `    (${pyq(p.name)}, (${pyq(name)}, open(${pyq(p.value)}, 'rb')${p.type ? `, ${pyq(p.type)}` : ''})),`;
    });
    lines.push(`files = [\n${entries.join('\n')}\n]`);
    args.push('files=files');
  }
  if (r.auth?.kind === 'basic') {
    // requests encodes text credentials as Latin-1, which fails on most other letters; curl sends UTF-8.
    const enc = /[^\x00-\x7f]/.test(r.auth.user + r.auth.pass) ? ".encode('utf-8')" : '';
    args.push(`auth=(${pyq(r.auth.user)}${enc}, ${pyq(r.auth.pass)}${enc})`);
  }
  if (r.timeout) args.push(`timeout=${r.timeout}`);
  if (r.insecure) args.push('verify=False');
  const m = r.method.toLowerCase();
  const fn = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(m) ? `requests.${m}(` : `requests.request(${pyq(r.method)}, `;
  const call = `response = ${fn}\n${args.map((a) => `    ${a},`).join('\n')}\n)`;
  const accept = findHeader(r.headers, 'accept')?.[1] ?? '';
  lines.push('', call, 'response.raise_for_status()', r.method === 'HEAD' ? 'print(response.status_code, response.headers)' : /json/i.test(accept) ? 'print(response.json())' : 'print(response.text)');
  if (r.insecure) notes.push({ tone: 'warning', title: 'Certificate checks are off', text: 'Use verify=False only for local testing.' });
  return { code: lines.join('\n'), notes };
}

// ---------- Go net/http ----------

const GO_METHOD: Record<string, string> = { GET: 'http.MethodGet', POST: 'http.MethodPost', PUT: 'http.MethodPut', PATCH: 'http.MethodPatch', DELETE: 'http.MethodDelete', HEAD: 'http.MethodHead', OPTIONS: 'http.MethodOptions' };

export function toGo(r: Req): Generated {
  const notes: Note[] = [];
  const imports = new Set(['fmt', 'io', 'log', 'net/http']);
  const body: string[] = [];
  let reader = 'nil';
  const b = r.body;
  let headers = headersWithType(r, ['json', 'form', 'text']);
  if (findHeader(headers, 'accept-encoding')) {
    headers = headers.filter(([k]) => k.toLowerCase() !== 'accept-encoding');
    notes.push({ tone: 'info', title: 'Accept-Encoding was left out', text: 'Go asks for gzip and unpacks it by itself, but not when this header is set by hand.' });
  }
  if (b.kind === 'json' || b.kind === 'text') { imports.add('strings'); reader = `strings.NewReader(${goRaw(b.kind === 'json' ? b.text.trim() : b.text)})`; }
  else if (b.kind === 'form') {
    imports.add('net/url'); imports.add('strings');
    append(body, 'form := url.Values{}', b.pairs.map(([k, v]) => `form.Add(${goq(k)}, ${goq(v)})`), '');
    reader = 'strings.NewReader(form.Encode())';
  } else if (b.kind === 'multipart') {
    imports.add('bytes'); imports.add('mime/multipart');
    body.push('var buf bytes.Buffer', 'writer := multipart.NewWriter(&buf)');
    let files = 0;
    for (const p of b.parts) {
      if (!p.file) { body.push(`if err := writer.WriteField(${goq(p.name)}, ${goq(p.value)}); err != nil {`, '\tlog.Fatal(err)', '}'); continue; }
      imports.add('os');
      if (!p.type) imports.add('path/filepath');
      // Each file gets its own names (file, file2…), so every := declares something new.
      const n = ++files === 1 ? '' : String(files);
      body.push(`file${n}, err := os.Open(${goq(p.value)})`, 'if err != nil {', '\tlog.Fatal(err)', '}', `defer file${n}.Close()`);
      if (p.type) {
        // CreateFormFile always says application/octet-stream, so a part with its own type is built by hand
        // (the names are escaped as CreateFormFile would).
        imports.add('net/textproto');
        const esc = (x: string) => x.replace(/[\\"]/g, '\\$&');
        const base = p.filename ?? p.value.split(/[\\/]/).pop() ?? p.value;
        body.push(
          `header${n} := make(textproto.MIMEHeader)`,
          `header${n}.Set("Content-Disposition", ${goq(`form-data; name="${esc(p.name)}"; filename="${esc(base)}"`)})`,
          `header${n}.Set("Content-Type", ${goq(p.type)})`,
          `part${n}, err := writer.CreatePart(header${n})`,
        );
      } else body.push(`part${n}, err := writer.CreateFormFile(${goq(p.name)}, filepath.Base(${goq(p.filename ?? p.value)}))`);
      body.push('if err != nil {', '\tlog.Fatal(err)', '}', `if _, err := io.Copy(part${n}, file${n}); err != nil {`, '\tlog.Fatal(err)', '}');
    }
    body.push('if err := writer.Close(); err != nil {', '\tlog.Fatal(err)', '}', '');
    reader = '&buf';
  }
  const method = GO_METHOD[r.method] ?? goq(r.method);
  body.push(`req, err := http.NewRequest(${method}, ${goq(r.url)}, ${reader})`, 'if err != nil {', '\tlog.Fatal(err)', '}');
  // A header that appears more than once is added each time; Set would keep only the last.
  const seen = new Map<string, number>();
  for (const [k] of headers) seen.set(k.toLowerCase(), (seen.get(k.toLowerCase()) ?? 0) + 1);
  for (const [k, v] of headers) body.push(`req.Header.${seen.get(k.toLowerCase())! > 1 ? 'Add' : 'Set'}(${goq(k)}, ${goq(v)})`);
  if (b.kind === 'multipart') body.push('req.Header.Set("Content-Type", writer.FormDataContentType())');
  if (r.auth?.kind === 'basic') body.push(`req.SetBasicAuth(${goq(r.auth.user)}, ${goq(r.auth.pass)})`);
  if (r.auth?.kind === 'bearer') body.push(`req.Header.Set("Authorization", ${goq(`Bearer ${r.auth.token}`)})`);
  body.push('');
  const client: string[] = [];
  if (r.timeout) { imports.add('time'); client.push(`Timeout: ${Number.isInteger(r.timeout) ? `${r.timeout} * time.Second` : `${Math.round(r.timeout * 1000)} * time.Millisecond`},`); }
  if (r.insecure) {
    imports.add('crypto/tls');
    client.push('// Skips certificate checks: use it for local testing only.', 'Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}},');
  }
  if (client.length) append(body, 'client := &http.Client{', client.map((l) => `\t${l}`), '}');
  else body.push('client := &http.Client{}');
  body.push(
    'resp, err := client.Do(req)', 'if err != nil {', '\tlog.Fatal(err)', '}', 'defer resp.Body.Close()', '',
    'respBody, err := io.ReadAll(resp.Body)', 'if err != nil {', '\tlog.Fatal(err)', '}',
    'if resp.StatusCode >= 400 {', '\tlog.Fatalf("request failed: %s\\n%s", resp.Status, respBody)', '}',
    'fmt.Printf("%s\\n", respBody)',
  );
  const sorted = [...imports].sort((a, b2) => a.localeCompare(b2));
  const code = ['package main', '', 'import (', ...sorted.map((i) => `\t${goq(i)}`), ')', '', 'func main() {', ...body.map((l) => (l ? `\t${l}` : '')), '}'].join('\n');
  return { code, notes };
}

// ---------- PHP cURL ----------

export function toPhp(r: Req): Generated {
  const notes: Note[] = [];
  const o: string[] = [`CURLOPT_URL => ${phpq(r.url)},`, 'CURLOPT_RETURNTRANSFER => true,'];
  const b = r.body;
  if (r.method === 'HEAD') o.push('CURLOPT_NOBODY => true,');
  else if (r.method === 'POST' && b.kind !== 'none') o.push('CURLOPT_POST => true,');
  else if (r.method !== 'GET') o.push(`CURLOPT_CUSTOMREQUEST => ${phpq(r.method)},`);
  const headers = headersWithType(r, ['json', 'text']);
  // libcurl sends "Name;" as an empty header; "Name:" alone would remove it.
  const h = headers.map(([k, v]) => (v === '' ? `${k};` : `${k}: ${v}`));
  if (r.auth?.kind === 'bearer') h.push(`Authorization: Bearer ${r.auth.token}`);
  if (h.length) append(o, 'CURLOPT_HTTPHEADER => [', h.map((x) => `    ${phpq(x)},`), '],');
  if (b.kind === 'json') o.push(`CURLOPT_POSTFIELDS => ${phpq(b.text.trim())},`);
  else if (b.kind === 'text') o.push(`CURLOPT_POSTFIELDS => ${phpq(b.text)},`);
  else if (b.kind === 'form') {
    // A PHP array cannot repeat a key, so a form with repeated names is sent as encoded text.
    const dup = new Set(b.pairs.map(([k]) => k)).size < b.pairs.length;
    if (dup) o.push(`CURLOPT_POSTFIELDS => ${phpq(b.pairs.map(([k, v]) => `${encodeForm(k)}=${encodeForm(v)}`).join('&'))},`);
    else append(o, 'CURLOPT_POSTFIELDS => http_build_query([', b.pairs.map(([k, v]) => `    ${phpq(k)} => ${phpq(v)},`), ']),');
  } else if (b.kind === 'multipart') {
    append(o, 'CURLOPT_POSTFIELDS => [', b.parts.map((p) => `    ${phpq(p.name)} => ${p.file ? `new CURLFile(${phpq(p.value)}${p.type || p.filename ? `, ${p.type ? phpq(p.type) : "''"}` : ''}${p.filename ? `, ${phpq(p.filename)}` : ''})` : phpq(p.value)},`), '],');
  }
  if (r.auth?.kind === 'basic') o.push(`CURLOPT_USERPWD => ${phpq(`${r.auth.user}:${r.auth.pass}`)},`);
  if (r.follow) o.push('CURLOPT_FOLLOWLOCATION => true,');
  if (r.compressed) o.push("CURLOPT_ENCODING => '', // accept any compression cURL supports");
  if (r.timeout) o.push(`CURLOPT_TIMEOUT => ${Math.ceil(r.timeout)},`);
  if (r.insecure) o.push('// Skips certificate checks: use it for local testing only.', 'CURLOPT_SSL_VERIFYPEER => false,', 'CURLOPT_SSL_VERIFYHOST => 0,');
  const code = [
    '<?php', '',
    '$ch = curl_init();', 'curl_setopt_array($ch, [', ...o.map((l) => `    ${l}`), ']);', '',
    '$response = curl_exec($ch);',
    'if ($response === false) {', "    throw new RuntimeException('Request failed: ' . curl_error($ch));", '}', '',
    '$status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);',
    'if ($status >= 400) {', '    throw new RuntimeException("Request failed with status $status: $response");', '}', '',
    'echo $response;', '',
  ].join('\n');
  return { code, notes };
}

// ---------- Node.js http ----------

export function toNodeHttp(r: Req): Generated {
  const notes: Note[] = [];
  let url: URL | null = null;
  try { url = new URL(r.url); } catch { /* left to the runtime */ }
  const mod = url?.protocol === 'http:' ? 'http' : 'https';
  const b = r.body;
  if (b.kind === 'multipart') {
    return { code: '', notes: [{ tone: 'warning', title: 'Multipart forms are not written for Node.js http', text: 'Choose JavaScript fetch, which sends forms with files and works in Node.js 18 and later.' }] };
  }
  let headers = headersWithType(r, ['json', 'form', 'text']);
  if (findHeader(headers, 'accept-encoding')) {
    headers = headers.filter(([k]) => k.toLowerCase() !== 'accept-encoding');
    notes.push({ tone: 'info', title: 'Accept-Encoding was left out', text: 'Node.js http does not unpack compressed responses by itself.' });
  }
  const pre: string[] = [];
  if (b.kind === 'json') {
    const j = jsonFor(b, 'js');
    if (j.note) notes.push(j.note);
    pre.push(j.node ? `const body = JSON.stringify(${jsLiteral(j.node)});` : `const body = ${jsq(b.text.trim())};`);
  }
  else if (b.kind === 'form') pre.push(`const body = new URLSearchParams(${jsPairs(b.pairs, '')}).toString();`);
  else if (b.kind === 'text') pre.push(`const body = ${jsq(b.text)};`);
  const hasBody = pre.length > 0;
  const h = headers.map(([k, v]) => `    ${jsq(k)}: ${jsq(v)},`);
  if (r.auth?.kind === 'bearer') h.push(`    'Authorization': ${jsq(`Bearer ${r.auth.token}`)},`);
  if (hasBody) h.push("    'Content-Length': Buffer.byteLength(body),");
  const opts = [`  method: ${jsq(r.method)},`];
  if (h.length) append(opts, '  headers: {', h, '  },');
  if (r.auth?.kind === 'basic') opts.push(`  auth: ${jsq(`${r.auth.user}:${r.auth.pass}`)},`);
  if (r.timeout) opts.push(`  timeout: ${Math.round(r.timeout * 1000)},`);
  if (r.insecure && mod === 'https') opts.push('  rejectUnauthorized: false, // skips certificate checks: local testing only');
  if (r.follow) notes.push({ tone: 'info', title: 'Redirects are not followed', text: 'Node.js http returns the 3xx answer itself. Read its Location header to follow it.' });
  if (r.compressed) notes.push({ tone: 'info', title: '--compressed was left out', text: 'Node.js http does not unpack compressed responses by itself.' });
  const code = [
    `import ${mod} from 'node:${mod}';`, '',
    ...pre, ...(pre.length ? [''] : []),
    `const req = ${mod}.request(${jsq(r.url)}, {`, ...opts, '}, (res) => {',
    "  let data = '';", "  res.setEncoding('utf8');", '  res.on(\'data\', (chunk) => { data += chunk; });',
    "  res.on('end', () => {",
    '    if (res.statusCode >= 400) {', '      console.error(`Request failed: ${res.statusCode}`, data);', '    } else {', '      console.log(data);', '    }',
    '  });', '});', '',
    "req.on('error', (error) => console.error(error.message));",
    ...(r.timeout ? ["req.on('timeout', () => req.destroy(new Error('The request timed out')));"] : []),
    ...(hasBody ? ['req.write(body);'] : []),
    'req.end();',
  ].join('\n');
  return { code, notes };
}
