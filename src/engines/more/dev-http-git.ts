// Engines for src/tools/more/dev-http-git.ts: request builders and converters, URL tools, git helpers and
// references. The logic lives in ./lib/dev-http-git*.ts (unit tested); this file turns it into results.
import { area, num, plural, secret, seg, sel, tog, txt, type Options, type OptionSpec } from '../kit';
import type { TextEngine, TextResult } from '../text';
import {
  METHODS, mergeNotes, noBody, readJson, toAxios, toCurl, toFetch, toGo, toHttpie, toNodeHttp, toPhp, toPython,
  type Body, type Generated, type Note, type Req,
} from './lib/dev-http-git';
import { formPairs, parseCurl } from './lib/dev-http-git-curl';
import { buildQuery, cleanLinks, readQuery, tidyParams, TRACKING_GROUPS, type Param } from './lib/dev-http-git-url';
import { GIT_COMMANDS, GIT_TOPICS, HEADERS, isRisky, isUnofficial, matches, STATUS_CODES } from './lib/dev-http-git-refs';
import { branchName, slugWords, buildCommit, buildGitignore, COMMIT_TYPES, EDITORS, HEADER_LIMIT, STACKS, SYSTEMS, TEMPLATES } from './lib/dev-http-git-git';

type Message = NonNullable<TextResult['message']>;
const info = (title: string, text?: string): TextResult => ({ message: { tone: 'info', title, text } });
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const fmtN = (n: number) => n.toLocaleString('en-US');
/** A search as shown in a message: long pastes are cut. */
const clip = (q: string) => (q.length > 40 ? `${q.slice(0, 40)}…` : q);
/** At most this many rows are listed in a table; the rest are counted in a note. */
const ROW_CAP = 10_000;
/** A value too long for a copyable row stays in the main output only. */
const ROW_TEXT_CAP = 4_000;

/** A table cell: tabs and line breaks would split the table, so they are shown as \t and \n. */
const cell = (s: string) => s.replace(/\t/g, '\\t').replace(/\r?\n|\r/g, '\\n');
const tsv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => cell(String(c))).join('\t')).join('\n');

// ---------- the request form (cURL, fetch, Axios and HTTPie generators) ----------

const SAMPLE_BODY = '{\n  "name": "Ada Lovelace",\n  "role": "admin"\n}';
const withBody = (o: Options) => !noBody(String(o.method));

function requestForm(extra: OptionSpec[]): OptionSpec[] {
  return [
    sel('method', 'Method', 'POST', METHODS.map((m) => [m, m])),
    txt('url', 'URL', 'https://api.example.com/v1/users', 'https://…', undefined, true),
    area('headers', 'Headers, one per line', 'Accept: application/json', 'Accept: application/json\nX-Request-ID: 42', 3, true),
    seg('bodyType', 'Body type', 'json', [['json', 'JSON'], ['form', 'Form'], ['text', 'Text'], ['none', 'None']], withBody),
    area('body', 'Body', SAMPLE_BODY, 'JSON, name=value lines for a form, or any text', 5, true, (o) => withBody(o) && o.bodyType !== 'none'),
    seg('auth', 'Auth', 'none', [['none', 'None'], ['basic', 'Basic'], ['bearer', 'Bearer token']]),
    txt('user', 'Username', '', 'ada', (o) => o.auth === 'basic'),
    secret('password', 'Password', '', 'off', (o) => o.auth === 'basic'),
    secret('token', 'Token', 'Paste the token', 'off', (o) => o.auth === 'bearer'),
    ...extra,
  ];
}

/** Header lines ("Name: value"), also as pasted from a curl command (-H 'Name: value'). */
export function readHeaderLines(text: string): { headers: [string, string][]; skipped: number[] } {
  const headers: [string, string][] = [];
  const skipped: number[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    let line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const m = /^(?:-H|--header)\s+(['"])(.*)\1$/.exec(line);
    if (m) line = m[2];
    const colon = line.indexOf(':');
    const name = colon > 0 ? line.slice(0, colon).trim() : '';
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) { skipped.push(i + 1); return; }
    headers.push([name, line.slice(colon + 1).trim()]);
  });
  return { headers, skipped };
}

/** Form fields from name=value lines, or from one pasted a=1&b=2 line. */
export function readFormLines(text: string): [string, string][] {
  const t = text.trim();
  if (!t) return [];
  if (!t.includes('\n') && t.includes('&') && !/\s/.test(t)) { const p = formPairs(t); if (p) return p; }
  return t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const eq = l.indexOf('=');
    return eq < 0 ? [l, ''] : [l.slice(0, eq).trim(), l.slice(eq + 1).trim()];
  });
}

/** The request described by the form, with notes on anything odd. */
export function formRequest(o: Options, flags: Partial<Pick<Req, 'follow' | 'insecure' | 'compressed' | 'timeout'>> = {}): { req?: Req; notes: Note[]; result?: TextResult } {
  const notes: Note[] = [];
  const url = String(o.url ?? '').trim();
  if (!url) return { notes, result: info('Enter a URL', 'For example https://api.example.com/v1/users.') };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) notes.push({ tone: 'warning', title: 'Add https:// to the URL', text: 'Without a scheme, curl guesses http:// and code libraries refuse the URL.' });
  else if (/\s/.test(url)) notes.push({ tone: 'warning', title: 'The URL has a space in it', text: 'Write spaces as %20, or use the Query String Builder to encode the query.' });
  else { try { new URL(url); } catch { notes.push({ tone: 'warning', title: 'Check the URL', text: 'It is not a complete URL.' }); } }
  const method = String(o.method);
  const { headers, skipped } = readHeaderLines(String(o.headers ?? ''));
  if (skipped.length) notes.push({ tone: 'warning', title: `Skipped header ${skipped.length === 1 ? 'line' : 'lines'} ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ` and ${fmtN(skipped.length - 5)} more` : ''}`, text: 'Write each header as Name: value.' });
  let body: Body = { kind: 'none' };
  const text = String(o.body ?? '');
  if (!noBody(method) && o.bodyType !== 'none' && text.trim()) {
    if (o.bodyType === 'json') {
      body = { kind: 'json', text };
      const j = readJson(text.trim());
      if (!j.ok) notes.push({ tone: 'warning', title: 'The JSON body has an error', text: `Line ${j.line}, column ${j.col}: ${j.reason}. It is sent exactly as written.` });
    } else if (o.bodyType === 'form') body = { kind: 'form', pairs: readFormLines(text) };
    else body = { kind: 'text', text };
  }
  let auth: Req['auth'];
  if (o.auth === 'basic') {
    auth = { kind: 'basic', user: String(o.user ?? ''), pass: String(o.password ?? '') };
    if (!auth.user) notes.push({ tone: 'info', title: 'Enter a username', text: 'Basic auth sends a username and a password.' });
    else if (auth.user.includes(':')) notes.push({ tone: 'warning', title: 'The username has a colon in it', text: 'Basic auth splits the username from the password at the first colon, so the server would read a different username.' });
  } else if (o.auth === 'bearer') {
    const token = String(o.token ?? '').trim();
    auth = { kind: 'bearer', token: token || 'YOUR_TOKEN' };
    if (!token) notes.push({ tone: 'info', title: 'Add your token', text: 'The code shows YOUR_TOKEN until you do. The token is never saved.' });
  }
  if (auth && headers.some(([k]) => k.toLowerCase() === 'authorization')) notes.push({ tone: 'warning', title: 'Two Authorization headers', text: 'Remove the one in Headers, or set Auth to None.' });
  return { req: { method, url, headers, body, auth, ...flags }, notes };
}

/** Code (or a command) as a result, with its notes and a few facts about the request. */
function codeResult(g: Generated, notes: Note[], outputName: string, extra: Note[] = []): TextResult {
  const all = [...notes, ...g.notes, ...extra];
  if (!g.code) return { message: mergeNotes(all) };
  return { output: g.code, outputName, message: mergeNotes(all) };
}

const secretNote = (r: Req): Note[] => ((r.auth?.kind === 'basic' && r.auth.pass) || (r.auth?.kind === 'bearer' && r.auth.token !== 'YOUR_TOKEN')
  ? [{ tone: 'info', title: `It contains your ${r.auth.kind === 'basic' ? 'password' : 'token'}`, text: 'Take care where you paste or share it.' }] : []);

const timeoutOpt = num('timeout', 'Timeout (0 for none)', 0, 3600, 0, 'seconds');

// ---------- query strings and links ----------

function queryResult(s: string, o: Options): TextResult {
  if (!s.trim()) return {};
  const read = readQuery(s);
  const plus = o.spaces === 'plus';
  const params = tidyParams(read.params, { sort: !!o.sort, dropEmpty: !!o.dropEmpty });
  const notes: Note[] = [];
  if (read.broken.length) notes.push({ tone: 'warning', title: `${plural(read.broken.length, 'part has', 'parts have')} a broken % code`, text: `Kept as typed: ${read.broken.slice(0, 3).join(', ')}${read.broken.length > 3 ? '…' : ''}.` });
  const dropped = read.params.length - (o.dropEmpty ? read.params.filter(([k, v]) => k !== '' && v !== '').length : read.params.length);
  const source = { url: 'URL', query: 'Query', lines: 'Lines' }[read.source];
  if (o.mode === 'parse') {
    if (!params.length) return info('No parameters found', read.source === 'url' ? 'This URL has no query string.' : undefined);
    const shown = params.slice(0, ROW_CAP);
    const table = tsv([['#', 'Key', 'Value'], ...shown.map(([k, v], i) => [i + 1, k, v ?? '(no value)'])]);
    const keys = new Set(params.map(([k]) => k)).size;
    if (params.length > ROW_CAP) notes.push({ tone: 'info', title: `Listed the first ${fmtN(ROW_CAP)} of ${fmtN(params.length)}`, text: `${fmtN(params.length - ROW_CAP)} more were left out of the table.` });
    return { output: table, outputName: 'parameters.tsv', stats: [['Read as', source], ['Parameters', fmtN(params.length)], ['Different keys', fmtN(keys)]], message: mergeNotes(notes) };
  }
  const query = buildQuery(params, plus);
  const base = read.source === 'url' ? read.base : String(o.base ?? '').trim();
  const full = base ? `${base.replace(/\?$/, '')}${query ? `?${query}` : ''}${read.hash}` : '';
  // The result box holds the full URL when there is a base, else the query string; the query string also
  // gets its own row (with a copy button) beside a full URL.
  const rows: [string, string][] = full && query && query.length <= ROW_TEXT_CAP ? [['Query string', query]] : [];
  const q = query ? `?${query}` : '';
  if (dropped) notes.push({ tone: 'info', title: `Dropped ${plural(dropped, 'empty value')}` });
  const dupes = params.length - new Set(params.map(([k]) => k)).size;
  if (dupes) notes.push({ tone: 'info', title: `${plural(dupes, 'key appears', 'keys appear')} more than once`, text: 'That is allowed: most servers read repeated keys as a list.' });
  return {
    output: full || query, outputName: full ? 'url.txt' : 'query-string.txt',
    stats: [['Read as', source], ['Parameters', fmtN(params.length)], ['Length', fmtN((full || q).length)]],
    rows, message: mergeNotes(notes),
  };
}

const TRACKING_LIST = `utm_* and mtm_* tags, ${TRACKING_GROUPS.flatMap(([, n]) => n).join(', ')}`;

// ---------- references ----------

// The table keeps to four columns so it fits a laptop screen; codes no standard defines say whose they are.
const STATUS_HEAD = ['Code', 'Name', 'Meaning', 'When you see it'];
const statusRow = (s: (typeof STATUS_CODES)[number]) => [s[0], isUnofficial(s) ? `${s[1]} (${s[4]})` : s[1], s[2], s[3]];
const HEADER_HEAD = ['Header', 'Sent by', 'What it is for', 'Example'];

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'curl-generator': () => ({
    input: 'none', live: true,
    options: requestForm([
      tog('follow', 'Follow redirects (-L)', true),
      tog('insecure', 'Skip certificate checks (-k)', false),
      tog('compressed', 'Ask for a compressed response', false),
      tog('include', 'Show response headers (-i)', false),
      tog('fail', 'Fail on HTTP errors', false),
      tog('silent', 'Hide the progress meter', false),
      timeoutOpt,
      seg('layout', 'Layout', 'multi', [['multi', 'One option per line'], ['single', 'All on one line']]),
    ]),
    run: (_s, o) => {
      const f = formRequest(o, { follow: !!o.follow, insecure: !!o.insecure, compressed: !!o.compressed, timeout: Number(o.timeout) || undefined });
      if (!f.req) return f.result!;
      const g = toCurl(f.req, { multiline: o.layout !== 'single', include: !!o.include, fail: !!o.fail, silent: !!o.silent });
      const extra: Note[] = [];
      if (o.insecure) extra.push({ tone: 'warning', title: 'Certificate checks are off', text: 'Anyone on the network could read or change this request. Use -k only for local testing.' });
      return codeResult(g, f.notes, 'request.sh', [...secretNote(f.req), ...extra]);
    },
  }),
  'curl-converter': () => ({
    // No text/plain type here: other tools' code downloads are text/plain too, and are not curl commands.
    input: 'text', accept: '.sh,.txt,.bash,.zsh,application/x-sh,text/x-sh',
    placeholder: "Paste a curl command, for example:\ncurl -X POST https://api.example.com/v1/users \\\n  -H 'Content-Type: application/json' \\\n  -d '{\"name\": \"Ada\"}'",
    sample: "curl 'https://api.example.com/v1/users?team=core' \\\n  -H 'Accept: application/json' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer YOUR_TOKEN' \\\n  --data-raw '{\"name\":\"Ada Lovelace\",\"role\":\"admin\",\"active\":true}' \\\n  --compressed -L",
    options: [sel('target', 'Convert to', 'fetch', [['fetch', 'JavaScript fetch'], ['axios', 'Axios'], ['python', 'Python requests'], ['go', 'Go net/http'], ['php', 'PHP cURL'], ['node', 'Node.js http']])],
    run: (s, o) => {
      if (!s.trim()) return {};
      const p = parseCurl(s);
      if (p.error) return bad('Could not read this command', p.error);
      if (!p.req) return {};
      const r = p.req;
      const t = String(o.target);
      const g = t === 'axios' ? toAxios(r, { module: 'esm', call: 'method' })
        : t === 'python' ? toPython(r)
          : t === 'go' ? toGo(r)
            : t === 'php' ? toPhp(r)
              : t === 'node' ? toNodeHttp(r)
                : toFetch(r, { style: 'await', read: /json/i.test(r.headers.find(([k]) => k.toLowerCase() === 'accept')?.[1] ?? '') ? 'json' : 'text' });
      const name = { fetch: 'request.js', axios: 'request.js', python: 'request.py', go: 'main.go', php: 'request.php', node: 'request.mjs' }[t] ?? 'request.txt';
      const bodyKind = { none: 'None', json: 'JSON', form: 'Form', text: 'Text', multipart: 'Multipart' }[r.body.kind];
      const res = codeResult(g, p.notes, name);
      return { ...res, stats: [['Method', r.method.length > 7 ? r.method.slice(0, 7) + '…' : r.method], ['Headers', fmtN(r.headers.length + (r.auth ? 1 : 0))], ['Body', bodyKind]] };
    },
  }),
  'fetch-code-generator': () => ({
    input: 'none', live: true,
    options: requestForm([
      seg('style', 'Code style', 'await', [['await', 'Top-level await'], ['function', 'Async function']]),
      sel('read', 'Read the response as', 'json', [['json', 'JSON'], ['text', 'Text'], ['blob', 'Blob (a file)'], ['none', 'Do not read it']]),
      timeoutOpt,
      tog('credentials', 'Send cookies to other sites', false),
    ]),
    run: (_s, o) => {
      const f = formRequest(o, { timeout: Number(o.timeout) || undefined });
      if (!f.req) return f.result!;
      const g = toFetch(f.req, { style: o.style === 'function' ? 'function' : 'await', read: String(o.read) as 'json', credentials: !!o.credentials });
      return codeResult(g, f.notes, 'request.js', secretNote(f.req));
    },
  }),
  'axios-code-generator': () => ({
    input: 'none', live: true,
    options: requestForm([
      seg('module', 'Load Axios with', 'esm', [['esm', 'import'], ['cjs', 'require']]),
      seg('call', 'Call style', 'method', [['method', 'axios.post()'], ['config', 'axios({ … })']]),
      timeoutOpt,
    ]),
    run: (_s, o) => {
      const f = formRequest(o, { timeout: Number(o.timeout) || undefined });
      if (!f.req) return f.result!;
      const g = toAxios(f.req, { module: o.module === 'cjs' ? 'cjs' : 'esm', call: o.call === 'config' ? 'config' : 'method' });
      return codeResult(g, f.notes, 'request.js', secretNote(f.req));
    },
  }),
  'httpie-command-generator': () => ({
    input: 'none', live: true,
    options: requestForm([
      tog('follow', 'Follow redirects', true),
      tog('insecure', 'Skip certificate checks', false),
      timeoutOpt,
      seg('layout', 'Layout', 'multi', [['multi', 'One item per line'], ['single', 'All on one line']]),
    ]),
    run: (_s, o) => {
      const f = formRequest(o, { follow: !!o.follow, insecure: !!o.insecure, timeout: Number(o.timeout) || undefined });
      if (!f.req) return f.result!;
      const g = toHttpie(f.req, { multiline: o.layout !== 'single' });
      const extra: Note[] = o.insecure ? [{ tone: 'warning', title: 'Certificate checks are off', text: 'Anyone on the network could read or change this request. Use it only for local testing.' }] : [];
      return codeResult(g, f.notes, 'request.sh', [...secretNote(f.req), ...extra]);
    },
  }),
  'query-string-builder': () => ({
    input: 'text', accept: '.txt,text/plain',
    placeholder: 'One key=value per line, or paste a URL or query string to tidy it',
    sample: 'q=running shoes\nsize=10\ncolor=blue & white\nsort=price\npage=',
    options: [
      seg('mode', 'Show', 'build', [['build', 'Encoded query'], ['parse', 'Table of parameters']]),
      txt('base', 'Base URL (when the input is not a URL)', 'https://shop.example.com/search', 'https://example.com/search', (o) => o.mode !== 'parse', true),
      seg('spaces', 'Spaces as', 'plus', [['plus', '+'], ['pct', '%20']], (o) => o.mode !== 'parse'),
      tog('sort', 'Sort keys A to Z', false),
      tog('dropEmpty', 'Drop empty values', false),
    ],
    run: queryResult,
  }),
  'url-cleaner': () => ({
    input: 'text', accept: '.txt,.csv,.md,.html,text/plain',
    placeholder: 'Paste one or more links, or text with links in it',
    sample: 'https://shop.example.com/item/42?color=red&utm_source=newsletter&utm_medium=email&fbclid=IwAR0xyz\nRead this: https://news.example.org/story?id=7&gclid=Cj0KCQjw&mc_eid=8a1b2c.',
    options: [
      tog('keepUtm', 'Keep UTM tags', false),
      tog('all', 'Remove all parameters', false),
      tog('hash', 'Remove the #fragment', false),
      txt('extra', 'Also remove', '', 'session, src', (o) => !o.all),
    ],
    run: (s, o) => {
      if (!s.trim()) return {};
      const extra = String(o.extra ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean);
      const r = cleanLinks(s, { keepUtm: !!o.keepUtm, all: !!o.all, hash: !!o.hash, extra });
      if (!r.links) return info('No links found', 'Links start with http://, https:// or www.');
      const total = [...r.removed.values()].reduce((a, b) => a + b, 0);
      const rows: [string, string][] = total ? [['Removed', [...r.removed].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => (n > 1 ? `${k} (${fmtN(n)})` : k)).join(', ')]] : [];
      let message: Message | undefined;
      if (!total && !o.hash) message = { tone: 'info', title: 'No tracking parameters found', text: `It looks for ${TRACKING_LIST}.` };
      else if (r.removed.has('ref') || r.removed.has('si')) message = { tone: 'info', title: 'Check the links still work', text: 'A few sites use ref or si for real settings (GitHub uses ref for branches). Add them back if a link breaks.' };
      return { output: r.text, outputName: 'clean-links.txt', stats: [['Links', fmtN(r.links)], ['Changed', fmtN(r.changed)], ['Parameters removed', fmtN(total)]], rows, message };
    },
  }),
  'http-status-codes': () => ({
    input: 'none', live: true,
    options: [
      txt('search', 'Search', '', 'Such as 404 or timeout'),
      seg('class', 'Show', 'all', [['all', 'All'], ['1', '1xx'], ['2', '2xx'], ['3', '3xx'], ['4', '4xx'], ['5', '5xx']]),
      tog('unofficial', 'Include unofficial codes', true),
    ],
    run: (_s, o) => {
      const q = String(o.search ?? '').trim();
      const digits = /^\d{1,3}$/.test(q) ? q : /^[1-5]xx$/i.test(q) ? q[0] : null;
      const list = STATUS_CODES.filter((s) => (o.class === 'all' || String(s[0])[0] === o.class)
        && (o.unofficial || !isUnofficial(s))
        && (digits ? String(s[0]).startsWith(digits) : matches(s, q)));
      if (!list.length) return info(`No status codes match "${clip(q)}"`, 'Try a number such as 404, or a word such as redirect, limit or timeout.');
      const exact = list.length === 1 ? list[0] : null;
      return {
        output: tsv([STATUS_HEAD, ...list.map(statusRow)]), outputName: 'http-status-codes.tsv',
        rows: exact ? [['Code', `${exact[0]} ${exact[1]}`], ['Meaning', exact[2]], ['When you see it', exact[3]], ['Defined in', exact[4]]] : undefined,
        message: q || o.class !== 'all' ? { tone: 'info', title: `${plural(list.length, 'code')} shown` } : undefined,
      };
    },
  }),
  'http-headers-reference': () => ({
    input: 'none', live: true,
    options: [
      txt('search', 'Search', '', 'Such as cache or cookie'),
      seg('by', 'Sent by', 'all', [['all', 'All'], ['Request', 'Request'], ['Response', 'Response']]),
    ],
    run: (_s, o) => {
      const q = String(o.search ?? '').trim();
      const list = HEADERS.filter((h) => (o.by === 'all' || h[1] === o.by || h[1] === 'Both') && matches(h, q));
      if (!list.length) return info(`No headers match "${clip(q)}"`, 'Try a name such as Content-Type, or a word such as cache, cookie or CORS.');
      const exact = list.find(([n]) => n.toLowerCase() === q.toLowerCase());
      return {
        output: tsv([HEADER_HEAD, ...list]), outputName: 'http-headers.tsv',
        rows: exact ? [['Header', exact[0]], ['Sent by', exact[1] === 'Both' ? 'Requests and responses' : exact[1]], ['What it is for', exact[2]], ['Example', exact[3]]] : undefined,
        message: q || o.by !== 'all' ? { tone: 'info', title: `${plural(list.length, 'header')} shown` } : undefined,
      };
    },
  }),
  'git-command-reference': () => ({
    input: 'none', live: true,
    options: [
      txt('search', 'Search', '', 'Such as undo or stash'),
      sel('topic', 'Topic', 'all', [['all', 'All topics'], ...GIT_TOPICS]),
    ],
    run: (_s, o) => {
      const q = String(o.search ?? '').trim();
      const label = Object.fromEntries(GIT_TOPICS);
      const list = GIT_COMMANDS.filter(([topic, ...rest]) => (o.topic === 'all' || topic === o.topic) && matches([label[topic], ...rest], q));
      if (!list.length) return info(`No commands match "${clip(q)}"`, 'Try a word such as undo, branch, stash or tag.');
      const all = o.topic === 'all';
      const rows = list.map(([topic, cmd, does, care]) => (all ? [label[topic], cmd, does, care] : [cmd, does, care]));
      const risky = list.filter(([, , , care]) => isRisky(care)).length;
      return {
        output: tsv([[...(all ? ['Topic'] : []), 'Command', 'What it does', 'Take care'], ...rows]), outputName: 'git-commands.tsv',
        message: risky ? { tone: 'info', title: `${plural(risky, 'command')} here can lose work or rewrite history`, text: 'Read the Take care column first. git reflog can usually find lost commits for about 90 days.' } : undefined,
      };
    },
  }),
  'gitignore-generator': () => ({
    input: 'none', live: true,
    options: [
      ...STACKS.map(([id, label]) => tog(id, label, id === 'node')),
      ...SYSTEMS.map(([id, label]) => tog(id, label, true)),
      ...EDITORS.map(([id, label]) => tog(id, label, id === 'vscode')),
      area('custom', 'Your own lines', '', 'secrets/\n*.local.json', 3, true),
      tog('comments', 'Explain the patterns', true),
    ],
    run: (_s, o) => {
      const ids = TEMPLATES.filter(([id]) => o[id]).map(([id]) => id);
      const custom = String(o.custom ?? '');
      if (!ids.length && !custom.trim()) return info('Choose at least one', 'Turn on a language, a system or an editor, or add your own lines.');
      const g = buildGitignore(ids, custom, !!o.comments);
      return {
        output: g.text, outputName: '.gitignore',
        stats: [['Sections', fmtN(g.sections)], ['Patterns', fmtN(g.patterns)], ['Repeats removed', fmtN(g.duplicates)]],
      };
    },
  }),
  'conventional-commit-builder': () => ({
    input: 'none', live: true,
    options: [
      sel('type', 'Type', 'feat', COMMIT_TYPES.map(([t, m]) => [t, `${t}: ${m}`])),
      txt('scope', 'Scope (optional)', 'search', 'api, auth, ui'),
      txt('description', 'Description', 'add filters to the results page', 'add filters to the results page'),
      area('body', 'Body (optional)', '', 'Why the change was needed and what it does.', 4),
      tog('breaking', 'Breaking change', false),
      tog('bang', 'Mark it with ! in the header', true, (o) => !!o.breaking),
      txt('breakingNote', 'What breaks', '', 'the old /search endpoint is removed', (o) => !!o.breaking),
      txt('issues', 'Issues (optional)', '', '#123, PROJ-45'),
      sel('keyword', 'Link issues with', 'Closes', [['Closes', 'Closes'], ['Fixes', 'Fixes'], ['Resolves', 'Resolves'], ['Refs', 'Refs (link only)']], (o) => String(o.issues ?? '').trim() !== ''),
      area('footers', 'Other footers (optional)', '', 'Reviewed-by: Sam\nCo-authored-by: Ada <ada@example.com>', 2, true),
      tog('wrap', `Wrap the body at ${HEADER_LIMIT} characters`, true),
    ],
    run: (_s, o) => {
      const description = String(o.description ?? '').trim();
      if (!description) return info('Write a short description', 'Say what the commit does, as a command: "add search", "fix the date format".');
      const c = buildCommit({
        type: String(o.type), scope: String(o.scope ?? ''), description, body: String(o.body ?? ''),
        breaking: !!o.breaking, bang: !!o.bang, breakingNote: String(o.breakingNote ?? ''),
        issues: String(o.issues ?? ''), keyword: String(o.keyword ?? 'Closes'), footers: String(o.footers ?? ''), wrap: !!o.wrap,
      });
      const len = [...c.header].length;
      const message: Message = mergeNotes(c.notes) ?? { tone: 'success', title: 'Ready to commit', text: 'It follows the Conventional Commits format.' };
      return {
        output: c.message, outputName: 'commit-message.txt',
        stats: [['Header length', `${len} / ${HEADER_LIMIT}`]],
        rows: [['Header', c.header], ['Command', c.command]],
        message,
      };
    },
  }),
  'git-branch-name-generator': () => ({
    input: 'none', live: true,
    options: [
      sel('type', 'Type', 'feature', [['feature', 'feature/'], ['fix', 'fix/'], ['chore', 'chore/'], ['hotfix', 'hotfix/'], ['release', 'release/'], ['none', 'No prefix']]),
      txt('ticket', 'Ticket ID (optional)', 'PROJ-123', 'PROJ-123'),
      txt('description', 'What the work is about', 'Add sign-in with magic links', 'Add sign-in with magic links'),
      num('max', 'Longest name', 20, 100, 50, 'characters'),
      tog('lower', 'Lower-case the ticket ID', false),
      tog('dropSmall', 'Leave out small words (a, the, of)', false),
    ],
    run: (_s, o) => {
      const max = Number(o.max) || 50;
      const b = branchName({ type: String(o.type), ticket: String(o.ticket ?? ''), description: String(o.description ?? ''), max, lower: !!o.lower, dropSmall: !!o.dropSmall, sep: '-' });
      if (b.empty) return info('Add a ticket ID or a description', 'The branch name is made from them.');
      const description = String(o.description ?? '').trim();
      const noLetters = description !== '' && slugWords(description, false).length === 0;
      const message: Message = b.problems.length ? { tone: 'danger', title: 'Git would refuse this name', text: b.problems.join(' ') }
        : noLetters ? { tone: 'warning', title: 'Only letters a to z and digits are used', text: 'The description has none, so the name uses the ticket ID alone.' }
          : b.cut ? { tone: 'info', title: `Shortened to fit ${max} characters`, text: b.midWord ? 'Even the first word did not fit, so it was cut. Raise the longest name to keep it whole.' : 'It was cut between words. Raise the longest name to keep more.' }
            : { tone: 'success', title: 'A valid branch name', text: 'It follows git\'s rules for branch names.' };
      const q = /^[\w./-]+$/.test(b.name) ? b.name : `'${b.name.replace(/'/g, `'\\''`)}'`;
      return {
        stats: [['Length', `${b.name.length} / ${max}`]],
        rows: [['Branch name', b.name], ['Create it', `git switch -c ${q}`], ['Push it', `git push -u origin ${q}`], ['Older git (before 2.23)', `git checkout -b ${q}`]],
        message,
      };
    },
  }),
};
