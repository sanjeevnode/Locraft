// Engines for src/tools/more/dev-network.ts: IP and subnet calculators, chmod, cron, SemVer, user agents,
// browser details, MIME types and GitHub links. The logic lives in ./lib/dev-network*.ts (unit tested); this
// file turns it into results. Nothing here makes a network request.
import { area, num, seg, sel, tog, txt, type Options } from '../kit';
import type { TextEngine, TextResult } from '../text';
import {
  addrText, bigCount, compressV6, countStat, dotted, dottedBinary, dottedHex, dottedOctal, expandV6, fitsBox, group, hex4, mappedV6,
  mappedV6Hex, maskOf, maskV6, nibbles6, octalInt, rangeToCidrs, readAny, readIPv4, readV4Net, readV6Net, reverseV4, reverseV6,
  reverseZoneV4, subnet, subnetV6, v4Class, v4Kind, v4NetKind, v6Embedded, v6Kind,
} from './lib/dev-network';
import { CronError, describeCron, fieldMeaning, impossibleDays, nextRuns, parseCron, SPECS, timesPerDay, type Cron, type FieldName } from './lib/dev-network-cron';
import {
  blockedPrerelease, bump, BUMPS, compareSemVer, explainOrder, formatSemVer, parseRange, parseSemVer, rangeText, satisfies,
  type Bump, type SemVer,
} from './lib/dev-network-semver';
import { major, parseUA } from './lib/dev-network-ua';
import { lookupMime, MIME_TABLE, typeForName, type MimeHit } from './lib/dev-network-mime';
import { githubLinks, KIND_LABEL, parseGitHub, type GhParts } from './lib/dev-network-github';
import { modeOf, readMode, toChmodSymbolic, toOctal, toSymbolic, words } from './lib/dev-network-chmod';

type Row = [string, string];
type Message = NonNullable<TextResult['message']>;
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const info = (title: string, text?: string): Message => ({ tone: 'info', title, text });

/** Lists are read up to this many lines, so a 5 MB paste stays quick. */
export const LIST_CAP = 10_000;
/** Longer lines are cut to this length: no address, version, user agent or link is this long, and the cut keeps
 *  the regex rules and the page fast when a whole file arrives as one line. */
export const LINE_CAP = 4_000;

/** The non-empty lines of a paste, at most `cap`, how many were left out, and how many were cut to LINE_CAP. */
export function readLines(s: string, cap = LIST_CAP): { lines: string[]; more: number; long: number } {
  const lines: string[] = [];
  let more = 0, long = 0;
  for (const l of s.split(/\r?\n/)) {
    if (lines.length >= cap) { if (l.trim()) more++; continue; }
    let t = l.length > LINE_CAP * 2 ? l.slice(0, LINE_CAP * 2).trim() : l.trim();
    if (!t) continue;
    if (t.length > LINE_CAP) { t = t.slice(0, LINE_CAP); long++; }
    lines.push(t);
  }
  return { lines, more, long };
}

/** Several notes in one message: the most serious tone, the first title, the rest as text. */
export function combine(...msgs: (Message | undefined | false)[]): Message | undefined {
  const list = msgs.filter(Boolean) as Message[];
  if (!list.length) return undefined;
  if (list.length === 1) return list[0];
  const rank = { danger: 3, warning: 2, info: 1, success: 0 } as const;
  const tone = list.reduce((t, m) => (rank[m.tone] > rank[t] ? m.tone : t), list[0].tone);
  // Plain notes add only their text; others add their title as a sentence first.
  const text = [list[0].text, ...list.slice(1).map((m) => (GENERIC.has(m.title) ? m.text : m.text ? `${m.title.replace(/[.:]$/, '')}. ${m.text}` : `${m.title.replace(/\.$/, '')}.`))].filter(Boolean).join(' ');
  return { tone, title: list[0].title, text };
}
const GENERIC = new Set(['How this was read', 'Note']);
const note = (text: string): Message => info('Note', text);
const notesMessage = (notes: string[], title = 'How this was read'): Message | undefined => (notes.length ? info(title, notes.join(' ')) : undefined);
/** Whether an address of this kind can be reached across the internet. */
const PUBLIC_KINDS = new Set(['Public', 'Global unicast', '6to4', 'Teredo', 'NAT64']);
const isPublic = (kind: string) => (PUBLIC_KINDS.has(kind) ? 'Yes' : 'No');

/** Headline figures that do not fit their box move to the top of the rows (unless a row has that label). */
export function fit(r: TextResult): TextResult {
  if (!r.stats) return r;
  const moved = r.stats.filter(([, v]) => !fitsBox(v));
  if (!moved.length) return r;
  const stats = r.stats.filter(([, v]) => fitsBox(v));
  const rows = [...moved.filter(([k]) => !r.rows?.some(([rk]) => rk === k)), ...(r.rows ?? [])];
  return { ...r, stats: stats.length ? stats : undefined, rows };
}
const tooLong = (long: number): Message | undefined => (long ? info(long === 1 ? 'A very long line was cut' : `${group(long)} very long lines were cut`, `Only the first ${group(LINE_CAP)} characters of a line are read.`) : undefined);
const tooMany = (more: number, what: string): Message | undefined => (more ? info(`Only the first ${group(LIST_CAP)} ${what} are listed`, `${group(more)} more were left out to keep this page quick.`) : undefined);
const tsv = (head: string[], body: string[][]) => [head, ...body].map((r) => r.map((c) => c.replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- IPv4 ----------

/** An address, also with a prefix after it (10.0.0.1/24): the prefix is left out, with a note. */
function readIPv4Loose(t: string): ReturnType<typeof readIPv4> {
  const m = /^(.+?)\s*\/\s*(\d{1,3})$/.exec(t.trim());
  if (!m || m[1].includes(':')) return readIPv4(t);
  const r = readIPv4(m[1]);
  return 'error' in r ? r : { ...r, notes: [...r.notes, `The prefix /${m[2]} was left out: this tool converts one address. The Subnet Calculator shows the whole network.`] };
}

function ipv4One(t: string): TextResult {
  const r = readIPv4Loose(t);
  if ('error' in r) return bad('This is not an IPv4 address', r.error);
  const n = r.value;
  const k = v4Kind(n), c = v4Class(n);
  return fit({
    stats: [['Public address', isPublic(k.kind)], ['Kind', k.kind], ['Class', c.cls]],
    rows: [
      ['Dotted decimal', dotted(n)],
      ['Integer', String(n)],
      ['Hex', hex4(n)],
      ['Dotted hex', dottedHex(n)],
      ['Binary', dottedBinary(n)],
      ['Dotted octal', dottedOctal(n)],
      ['Octal integer', octalInt(n)],
      ['IPv4-mapped IPv6', mappedV6(n)],
      ['IPv4-mapped IPv6, hex', mappedV6Hex(n)],
      ['Reverse DNS name', reverseV4(n)],
      ['What it is', k.detail],
      ['Address class (historic)', c.detail],
    ],
    message: notesMessage(r.notes),
  });
}

function ipv4List(lines: string[], more: number): TextResult {
  const body: string[][] = [];
  let ok = 0, priv = 0, pub = 0;
  for (const l of lines) {
    const r = readIPv4Loose(l);
    if ('error' in r) { body.push([l, 'Not an IPv4 address', '', '', '', r.error]); continue; }
    ok++;
    const k = v4Kind(r.value);
    if (k.kind === 'Private') priv++;
    if (k.kind === 'Public') pub++;
    body.push([l, dotted(r.value), String(r.value), hex4(r.value), dottedBinary(r.value), k.kind]);
  }
  return {
    stats: [['Addresses', group(lines.length + more)], ['Valid', group(ok)], ['Private', group(priv)], ['Public', group(pub)]],
    output: tsv(['Input', 'Dotted decimal', 'Integer', 'Hex', 'Binary', 'Kind'], body),
    outputName: 'ip-addresses.tsv',
    message: tooMany(more, 'addresses'),
  };
}

const PREFIXES: [string, string][] = Array.from({ length: 33 }, (_, p) => [String(p), `/${p} (${dotted(maskOf(p))})`]);
/** The list of prefixes hides once the box holds a prefix or a mask after the address ("/" alone is not one yet). */
const hasPrefix = (o: Options) => /\/\s*\S|\S\s+\S/.test(String(o.ip ?? '').trim());

function subnetResult(o: Options): TextResult {
  const text = String(o.ip).trim();
  if (!text) return {};
  const net = readV4Net(text, Number(o.prefix));
  if ('error' in net) return bad('Check the address', net.error);
  const { address, prefix } = net;
  const s = subnet(address, prefix);
  const k = v4NetKind(s.network, prefix), c = v4Class(address);
  const own = v4Kind(address);
  const end = (s.network + s.total - 1) >>> 0;
  const rows: Row[] = [
    ['Network address', dotted(s.network)],
    ['Broadcast address', s.broadcast === null ? (prefix === 32 ? 'None: a /32 is a single host' : 'None: a /31 is a point-to-point link (RFC 3021)') : dotted(s.broadcast)],
    ['First usable host', dotted(s.first)],
    ['Last usable host', dotted(s.last)],
    ['Usable hosts', group(s.usable)],
    ['Total addresses', group(s.total)],
    ['Subnet mask', dotted(s.mask)],
    ['Wildcard mask', dotted(s.wildcard)],
    ['CIDR notation', `${dotted(s.network)}/${prefix}`],
    ['Binary address', dottedBinary(address)],
    ['Binary mask', dottedBinary(s.mask)],
    ['Binary network', dottedBinary(s.network)],
    ['Hex mask', hex4(s.mask)],
    ['Integer range', `${s.network} to ${end}`],
    ['Address class (historic)', c.detail],
    ['Kind of range', k.detail],
    ...(k.kind === 'Mixed' ? [['This address', own.detail] as Row] : []),
    ['Reverse DNS zone', reverseZoneV4(s.network, prefix)],
  ];
  let where: Message | undefined;
  if (prefix === 31) where = info('Both addresses are usable', 'A /31 is a point-to-point link between two devices, so it has no network or broadcast address (RFC 3021).');
  else if (prefix === 32) where = info('A single address', 'A /32 is one host, often used for a loopback or a firewall rule.');
  else if (address === s.network) where = info('This is the network address', `It names the subnet and is not given to a device. Hosts use ${dotted(s.first)} to ${dotted(s.last)}.`);
  else if (address === s.broadcast) where = { tone: 'warning', title: 'This is the broadcast address', text: 'It reaches every device in the subnet, so it cannot be given to one device.' };
  return fit({
    stats: [['Usable hosts', countStat(s.usable)], ['Prefix', `/${prefix}`], ['Class', c.cls], ['Kind', k.kind]],
    rows,
    message: combine(where, notesMessage(net.notes)),
  });
}

function splitResult(o: Options): TextResult {
  const text = String(o.net).trim();
  if (!text) return {};
  const net = readV4Net(text);
  if ('error' in net) return bad('Check the network', net.error);
  const { prefix } = net;
  const base = subnet(net.address, prefix);
  const notes: Message[] = [];
  if (net.address !== base.network) notes.push(info(`Using the network ${dotted(base.network)}/${prefix}`, `${dotted(net.address)} is an address inside it.`));
  let to: number;
  if (o.by === 'count') {
    const n = Math.floor(Number(o.count));
    if (!(n >= 1)) return bad('Enter how many subnets you need', 'Use 2 or more.');
    const bits = Math.ceil(Math.log2(n));
    to = prefix + bits;
    if (to > 32) return bad('Too many subnets', `A /${prefix} has ${group(base.total)} addresses, so it splits into at most ${group(base.total)} subnets of one address each (/32).`);
    if (2 ** bits !== n) notes.unshift(info(`Split into ${group(2 ** bits)} subnets`, `Equal subnets come in powers of two, so ${group(n)} becomes ${group(2 ** bits)}. Use the first ${group(n)} and keep the rest free.`));
  } else {
    to = Number(o.newPrefix);
    if (to < prefix) return bad('Pick a longer prefix', `The network is a /${prefix}, so its subnets are /${prefix} or longer (smaller).`);
  }
  const count = 2 ** (to - prefix);
  const size = 2 ** (32 - to);
  const listed = Math.min(count, LIST_CAP);
  const one = subnet(base.network, to);
  const body: string[][] = [];
  const list: string[] = [];
  for (let i = 0; i < listed; i++) {
    const sn = subnet(base.network + i * size, to);
    if (o.show === 'list') { list.push(`${dotted(sn.network)}/${to}`); continue; }
    body.push([String(i + 1), `${dotted(sn.network)}/${to}`, dotted(sn.first), dotted(sn.last), sn.broadcast === null ? '—' : dotted(sn.broadcast), group(sn.usable)]);
  }
  if (count > listed) notes.push(info(`Showing the first ${group(listed)} of ${group(count)} subnets`, `The rest follow the same pattern, one every ${size === 1 ? 'address' : `${group(size)} addresses`}.`));
  return fit({
    stats: [['Subnets', countStat(count)], ['New prefix', `/${to}`], ['Hosts each', countStat(one.usable)], ['Addresses each', countStat(size)]],
    rows: [
      ['Network split', `${dotted(base.network)}/${prefix}`],
      ['Each subnet', `/${to}, mask ${dotted(one.mask)}, ${size === 1 ? '1 address' : `${group(size)} addresses`}, ${group(one.usable)} usable`],
    ],
    output: o.show === 'list' ? list.join('\n') : tsv(['#', 'Subnet', 'First host', 'Last host', 'Broadcast', 'Usable hosts'], body),
    outputName: o.show === 'list' ? 'subnets.txt' : 'subnets.tsv',
    message: combine(...notes),
  });
}

// ---------- IPv6 ----------

function ipv6One(t: string): TextResult {
  const r = readV6Net(t);
  if ('error' in r) return bad('This is not a valid IPv6 address', r.error);
  const v = r.value;
  const k = v6Kind(v);
  const rows: Row[] = [['Compressed (RFC 5952)', compressV6(v)], ['Expanded', expandV6(v)]];
  if (v >> 32n === 0xffffn) rows.push(['Compressed, all hex', compressV6(v, false)]);
  if (r.zone) rows.push(['Zone (interface)', r.zone]);
  const stats: Row[] = [['Public address', isPublic(k.kind)], ['Type', k.kind]];
  const notes: Message[] = [];
  if (r.prefix !== null) {
    const p = r.prefix;
    const s = subnetV6(v, p);
    stats.push(['Prefix', `/${p}`], ['Addresses', bigCount(s.count)]);
    rows.push(
      ['Network', `${compressV6(s.network)}/${p}`],
      ['Network, expanded', expandV6(s.network)],
      ['First address', compressV6(s.network)],
      ['Last address', compressV6(s.last)],
      ['Number of addresses', `${group(s.count.toString())} (2^${128 - p})`],
    );
    if (p < 64) rows.push(['/64 subnets inside', group((1n << BigInt(64 - p)).toString())]);
    rows.push(['Prefix mask', compressV6(maskV6(p), false)]);
    rows.push(['Reverse DNS zone', p % 4 === 0
      ? `${nibbles6(s.network).slice(0, p / 4).reverse().join('.')}${p ? '.' : ''}ip6.arpa`
      : `/${p} is not on a 4-bit boundary, so it spans ${2 ** (4 - (p % 4))} zones of /${p + 4 - (p % 4)}`]);
    if (p > 64 && k.kind === 'Global unicast') notes.push(info('Prefixes longer than /64 break address autoconfiguration', 'Most networks use /64 for each subnet, so devices can pick their own addresses (SLAAC).'));
  } else {
    notes.push(info('Add a prefix to see the network', 'For example /64 after the address shows the network, its first and last address and its size.'));
  }
  rows.push(['Reverse DNS name', reverseV6(v)], ['What it is', k.detail], ...v6Embedded(v), ['As one number', group(v.toString())]);
  return fit({ stats, rows, message: combine(...notes, notesMessage(r.notes)) });
}

function ipv6List(lines: string[], more: number): TextResult {
  const body: string[][] = [];
  let ok = 0;
  for (const l of lines) {
    const r = readV6Net(l);
    if ('error' in r) { body.push([l, 'Not a valid IPv6 address', '', '', r.error]); continue; }
    ok++;
    const net = r.prefix !== null ? `${compressV6(subnetV6(r.value, r.prefix).network)}/${r.prefix}` : '';
    body.push([l, compressV6(r.value), expandV6(r.value), net, v6Kind(r.value).kind]);
  }
  return {
    stats: [['Addresses', group(lines.length + more)], ['Valid', group(ok)], ['Invalid', group(lines.length - ok)]],
    output: tsv(['Input', 'Compressed', 'Expanded', 'Network', 'Type'], body),
    outputName: 'ipv6-addresses.tsv',
    message: tooMany(more, 'addresses'),
  };
}

// ---------- ranges ----------

function rangeResult(o: Options): TextResult {
  const s = String(o.start).trim(), e = String(o.end).trim();
  if (!s || !e) return {};
  const a = readAny(s), b = readAny(e);
  if ('error' in a) return bad('Check the start address', a.error);
  if ('error' in b) return bad('Check the end address', b.error);
  if (a.bits !== b.bits) return bad('Use two addresses of the same kind', `The start is ${a.bits === 32 ? 'IPv4' : 'IPv6'} and the end is ${b.bits === 32 ? 'IPv4' : 'IPv6'}.`);
  const bits = a.bits;
  const swapped = a.value > b.value;
  const [lo, hi] = swapped ? [b.value, a.value] : [a.value, b.value];
  const blocks = rangeToCidrs(lo, hi, bits);
  const total = hi - lo + 1n;
  const cidr = (x: { base: bigint; prefix: number }) => `${addrText(x.base, bits)}/${x.prefix}`;
  const last = (x: { base: bigint; prefix: number }) => x.base + (1n << BigInt(bits - x.prefix)) - 1n;
  const count = (n: bigint) => (bits === 32 ? countStat(Number(n)) : bigCount(n));
  const output = o.show === 'table'
    ? tsv(['CIDR block', 'First address', 'Last address', 'Addresses'], blocks.map((x) => [cidr(x), addrText(x.base, bits), addrText(last(x), bits), group((1n << BigInt(bits - x.prefix)).toString())]))
    : blocks.map(cidr).join('\n');
  const msgs: (Message | undefined)[] = [];
  if (swapped) msgs.push(info('The start and end were swapped', 'The start address was the higher one.'));
  if (blocks.length === 1) msgs.push({ tone: 'success', title: 'This range is exactly one CIDR block', text: cidr(blocks[0]) });
  return fit({
    stats: [['CIDR blocks', String(blocks.length)], ['Addresses', count(total)], ['Largest block', `/${Math.min(...blocks.map((x) => x.prefix))}`]],
    rows: [['Range', `${addrText(lo, bits)} to ${addrText(hi, bits)}`], ['Addresses in the range', group(total.toString())]],
    output,
    outputName: o.show === 'table' ? 'cidr-blocks.tsv' : 'cidr-blocks.txt',
    message: combine(...msgs, notesMessage([...a.notes, ...b.notes])),
  });
}

// ---------- chmod ----------

/** Quotes a path for a shell command when it needs it. */
export const shellQuote = (p: string) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

function chmodResult(o: Options): TextResult {
  let mode: number;
  let relative = false, type = '-';
  let readNote: string | undefined;
  if (o.from === 'value') {
    const t = String(o.mode).trim();
    if (!t) return {};
    const r = readMode(t);
    if ('error' in r) return bad('Check the mode', r.error);
    mode = r.mode;
    relative = r.relative;
    type = r.type ?? '-';
    readNote = r.note;
  } else mode = modeOf(o);
  const rawPath = String(o.path).trim();
  if (rawPath.length > 4096) return bad('This path is too long', `It has ${group(rawPath.length)} characters. Most systems stop at 4,096.`);
  const path = shellQuote(rawPath || 'file');
  const octal = toOctal(mode), sym = toSymbolic(mode);
  const special = [mode & 0o4000 ? 'setuid (runs as the file\'s owner)' : '', mode & 0o2000 ? 'setgid (runs as the file\'s group; in a folder, new files take its group)' : '', mode & 0o1000 ? 'sticky (in a folder, only a file\'s owner can delete it)' : ''].filter(Boolean);
  const msgs: (Message | undefined)[] = [readNote ? info('How this was read', readNote) : undefined];
  if (relative) msgs.push(info('+ and - change the permissions a file already has', 'Here they start from no permissions (000). On a real file, chmod adds to or removes from its current mode.'));
  if (mode & 0o002) msgs.push({ tone: 'warning', title: 'Anyone can change this', text: `Others can write to it, so every user on the system can change it${mode & 0o1000 ? '' : ', and in a folder delete anything inside'}. This is rarely needed.` });
  if (mode & 0o6000) msgs.push(info('Special bits are set', 'Setuid and setgid programs run with extra rights. Set them only on programs you trust.'));
  return fit({
    stats: [['Octal', octal], ['Owner', sym.slice(0, 3)], ['Group', sym.slice(3, 6)], ['Others', sym.slice(6)]],
    rows: [
      ['Command', `chmod ${octal} ${path}`],
      ['Command, symbolic', `chmod ${toChmodSymbolic(mode)} ${path}`],
      ['Symbolic', sym],
      ['As ls -l shows it', `${type}${sym}`],
      ['Owner can', cap1(words(mode, 6))],
      ['Group can', cap1(words(mode, 3))],
      ['Others can', cap1(words(mode, 0))],
      ['Special bits', special.length ? cap1(special.join(', ')) : 'None'],
    ],
    message: combine(...msgs),
  });
}

// ---------- cron ----------

function zoneName(utc: boolean): string {
  if (utc) return 'UTC';
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your time zone'; } catch { return 'your time zone'; }
}
/** "in 3 hours", "tomorrow". */
export function fromNow(ms: number, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const s = (ms - now) / 1000;
  if (s < 90) return rtf.format(Math.round(s), 'second');
  if (s < 90 * 60) return rtf.format(Math.round(s / 60), 'minute');
  if (s < 36 * 3600) return rtf.format(Math.round(s / 3600), 'hour');
  if (s < 60 * 86400) return rtf.format(Math.round(s / 86400), 'day');
  if (s < 730 * 86400) return rtf.format(Math.round(s / (30.44 * 86400)), 'month');
  return rtf.format(Math.round(s / (365.25 * 86400)), 'year');
}
function dateParts(d: Date, utc: boolean, seconds: boolean) {
  const tz = utc ? 'UTC' : undefined;
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined, hourCycle: 'h23' }).format(d);
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(d);
  return { date, time, weekday };
}
const CRON_FIELDS: FieldName[] = ['second', 'minute', 'hour', 'dom', 'month', 'dow'];

function cronOne(line: string, utc: boolean): TextResult {
  let c: Cron;
  try { c = parseCron(line); } catch (e) {
    if (e instanceof CronError) return bad('This cron expression has a problem', e.message);
    throw e;
  }
  const now = new Date();
  const runs = nextRuns(c, now, 10, utc);
  const d = describeCron(c);
  const rows: Row[] = [];
  for (const f of CRON_FIELDS) {
    if (f === 'second' && !c.seconds) continue;
    const s = SPECS[f];
    const meaning = fieldMeaning(c, f);
    rows.push([`${s.label} (${s.min} to ${f === 'dow' ? '6, or 7' : s.max})`, meaning === c.fields[f].text ? meaning : `${c.fields[f].text} means ${meaning}`]);
  }
  if (c.macro) rows.unshift(['Shortcut', `${c.macro} means ${CRON_FIELDS.filter((f) => f !== 'second').map((f) => c.fields[f].text).join(' ')}`]);
  if (c.command) rows.push(['Command', c.command]);
  rows.push(['Time zone', zoneName(utc)]);
  const body = runs.map((r, i) => { const p = dateParts(r, utc, c.seconds); return [String(i + 1), p.date, p.time, p.weekday, fromNow(r.getTime(), now.getTime())]; });
  const never = !runs.length;
  return fit({
    stats: never ? undefined : [['Next run', fromNow(runs[0].getTime(), now.getTime())], ['Times a day', group(timesPerDay(c))]],
    rows,
    output: never ? undefined : tsv(['Run', 'Date', 'Time', 'Weekday', 'From now'], body),
    outputName: 'next-runs.tsv',
    message: never
      ? { tone: 'warning', title: 'This schedule never runs', text: impossibleDays(c) ?? 'No run time was found in the next 30 years.' }
      : combine({ tone: 'success', title: d.text, text: d.note }, ...c.notes.map((n) => note(n))),
  });
}

function cronList(lines: string[], more: number, utc: boolean): TextResult {
  const body: string[][] = [];
  let wrong = 0;
  const now = new Date();
  for (const l of lines.slice(0, 2000)) {
    try {
      const c = parseCron(l);
      const next = nextRuns(c, now, 1, utc)[0];
      const p = next ? dateParts(next, utc, c.seconds) : null;
      const schedule = c.command ? l.slice(0, l.length - c.command.length).trim() : l;
      body.push([schedule, describeCron(c).text, p ? `${p.date} ${p.time}` : 'Never', c.command ?? '']);
    } catch (e) {
      wrong++;
      body.push([l, e instanceof CronError ? `Problem: ${e.message}` : 'Problem', '', '']);
    }
  }
  const left = more + Math.max(0, lines.length - 2000);
  return {
    stats: [['Schedules', group(body.length)], ['With problems', group(wrong)]],
    output: tsv(['Schedule', 'Meaning', `Next run (${zoneName(utc)})`, 'Command'], body),
    outputName: 'crontab-explained.tsv',
    message: left ? info('Only the first 2,000 lines are explained', `${group(left)} more were left out.`) : info('Each line is explained', 'Comments (#) and variable lines (NAME=value) are skipped.'),
  };
}

// ---------- SemVer ----------

const DIFF = (a: SemVer, b: SemVer): string => {
  if (a.major !== b.major) return 'Major';
  if (a.minor !== b.minor) return 'Minor';
  if (a.patch !== b.patch) return 'Patch';
  if (a.pre.join('.') !== b.pre.join('.')) return 'Pre-release';
  if (a.build.join('.') !== b.build.join('.')) return 'Build only';
  return 'None';
};

function semverOne(t: string): TextResult {
  const p = parseSemVer(t);
  if (!p.ok) return bad('This is not a valid semantic version', p.error);
  const v = p.v;
  const rows: Row[] = [
    ['Version', formatSemVer(v)],
    ['Major', v.major],
    ['Minor', v.minor],
    ['Patch', v.patch],
    ['Pre-release', v.pre.length ? v.pre.join('.') : 'None'],
  ];
  if (v.pre.length) rows.push(['Pre-release parts', v.pre.map((id) => `${id} (${/^\d+$/.test(id) ? 'number' : 'text'})`).join(', ')]);
  rows.push(
    ['Build metadata', v.build.length ? `${v.build.join('.')} (ignored when ordering versions)` : 'None'],
    ['Core version', `${v.major}.${v.minor}.${v.patch}`],
    ['Stable public API', v.major === '0' ? 'No: version 0 is for early development, and anything may change' : 'Yes: breaking changes need a new major version'],
    ['Next patch', formatSemVer(bump(v, 'patch'))],
    ['Next minor', formatSemVer(bump(v, 'minor'))],
    ['Next major', formatSemVer(bump(v, 'major'))],
  );
  return fit({
    stats: [['Major', v.major], ['Minor', v.minor], ['Patch', v.patch], ['Pre-release', v.pre.length ? 'Yes' : 'No']],
    rows,
    message: combine(
      { tone: 'success', title: 'Valid SemVer 2.0.0' },
      notesMessage(p.notes, 'Note'),
      v.pre.length ? note('For a pre-release, the next patch, minor or major first finishes the pre-release where it can, as npm version does.') : undefined,
    ),
  });
}

function semverList(lines: string[], more: number): TextResult {
  const good: SemVer[] = [];
  const wrong: string[][] = [];
  for (const l of lines) {
    const p = parseSemVer(l);
    if (p.ok) good.push(p.v); else wrong.push([l, '', '', '', '', '', p.error]);
  }
  good.sort(compareSemVer);
  const body = [...good.map((v) => [formatSemVer(v), v.major, v.minor, v.patch, v.pre.join('.'), v.build.join('.'), '']), ...wrong];
  return fit({
    stats: [['Versions', group(lines.length + more)], ['Valid', group(good.length)], ['Invalid', group(wrong.length)], ...(good.length ? [['Highest', formatSemVer(good[good.length - 1])] as Row] : [])],
    output: tsv(['Version', 'Major', 'Minor', 'Patch', 'Pre-release', 'Build', 'Problem'], body),
    outputName: 'versions.tsv',
    message: combine(info('Sorted from lowest to highest', 'Invalid versions are listed last, with the reason.'), tooMany(more, 'versions')),
  });
}

const PREID = /^[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*$/;
const BUMP_LABEL: Record<Bump, string> = {
  major: 'Major (breaking changes)', minor: 'Minor (new features)', patch: 'Patch (bug fixes)',
  premajor: 'Pre-major', preminor: 'Pre-minor', prepatch: 'Pre-patch', prerelease: 'Next pre-release',
};

function semverCalc(o: Options): TextResult {
  if (o.mode === 'bump') {
    const t = String(o.v).trim();
    if (!t) return {};
    const p = parseSemVer(t);
    if (!p.ok) return bad('Check the version', p.error);
    const preid = String(o.preid).trim();
    if (preid && (!PREID.test(preid) || preid.split('.').some((x) => /^0\d+$/.test(x)))) return bad('Check the pre-release name', 'Use letters, digits and hyphens, such as beta or rc. Numbers cannot have leading zeros.');
    const out = Object.fromEntries(BUMPS.map((k) => [k, formatSemVer(bump(p.v, k, preid))])) as Record<Bump, string>;
    return fit({
      stats: [['Patch', out.patch], ['Minor', out.minor], ['Major', out.major]],
      rows: BUMPS.map((k) => [BUMP_LABEL[k], out[k]] as Row),
      message: combine(
        p.v.pre.length ? info('This is a pre-release', 'Major, minor and patch first finish the pre-release where they can (1.4.0-beta.2 becomes 1.4.0), as npm version does.') : undefined,
        p.v.build.length ? info('Build metadata is dropped', 'A bumped version starts without it.') : undefined,
        notesMessage(p.notes, 'Note'),
      ),
    });
  }
  if (o.mode === 'range') {
    const rt = String(o.range).trim();
    if (rt.length > LINE_CAP) return bad('This range is too long', `It has ${group(rt.length)} characters. Ranges of up to ${group(LINE_CAP)} characters are read.`);
    let sets;
    try { sets = parseRange(rt); } catch (e) { return bad('Check the range', (e as Error).message); }
    const { lines, more, long } = readLines(String(o.versions));
    const body: string[][] = [];
    const matches: SemVer[] = [];
    for (const l of lines) {
      const p = parseSemVer(l);
      if (!p.ok) { body.push([l, 'No', `Not a valid version: ${p.error}`]); continue; }
      if (satisfies(p.v, sets)) { matches.push(p.v); body.push([l, 'Yes', '']); }
      else body.push([l, 'No', blockedPrerelease(p.v, sets) ? 'A pre-release only matches when the range names a pre-release of the same version' : 'Outside the range']);
    }
    matches.sort(compareSemVer);
    const rows: Row[] = [['Range means', rangeText(sets)]];
    if (matches.length) rows.push(['Highest match', formatSemVer(matches[matches.length - 1])], ['Lowest match', formatSemVer(matches[0])]);
    return fit({
      stats: [['Matching', `${group(matches.length)} of ${group(lines.length)}`], ['Highest match', matches.length ? formatSemVer(matches[matches.length - 1]) : 'None']],
      rows,
      output: lines.length ? tsv(['Version', 'Matches', 'Why not'], body) : undefined,
      outputName: 'range-check.tsv',
      message: combine(lines.length ? undefined : info('Add versions to test', 'Put one version on each line under the range.'), tooMany(more, 'versions'), tooLong(long)),
    });
  }
  const a = String(o.a).trim(), b = String(o.b).trim();
  if (!a || !b) return {};
  const pa = parseSemVer(a), pb = parseSemVer(b);
  if (!pa.ok) return bad('Check the first version', pa.error);
  if (!pb.ok) return bad('Check the second version', pb.error);
  const c = compareSemVer(pa.v, pb.v);
  const A = formatSemVer(pa.v), B = formatSemVer(pb.v);
  const sign = c < 0 ? '<' : c > 0 ? '>' : '=';
  const [lo, hi] = c <= 0 ? [A, B] : [B, A];
  return fit({
    stats: [['First is', c < 0 ? 'Older' : c > 0 ? 'Newer' : 'Equal'], ['Change', DIFF(pa.v, pb.v)]],
    rows: [['Comparison', `${A} ${sign} ${B}`], ['Lower', lo], ['Higher', hi], ['Change', DIFF(pa.v, pb.v)]],
    message: { tone: 'success', title: c === 0 ? `${A} and ${B} have the same precedence` : `${A} comes ${c < 0 ? 'before' : 'after'} ${B}`, text: explainOrder(pa.v, pb.v) },
  });
}

// ---------- user agents ----------

async function clientHints(): Promise<Row[]> {
  const nav = navigator as Navigator & { userAgentData?: { getHighEntropyValues?: (h: string[]) => Promise<Record<string, unknown>>; platform?: string } };
  const get = nav.userAgentData?.getHighEntropyValues;
  if (!get) return [];
  try {
    const h = await get.call(nav.userAgentData, ['platformVersion', 'architecture', 'bitness', 'model', 'fullVersionList']);
    const rows: Row[] = [];
    const pv = String(h.platformVersion ?? '');
    if (pv) {
      const plat = nav.userAgentData?.platform ?? '';
      const win = plat === 'Windows' ? (Number(pv.split('.')[0]) >= 13 ? ' (Windows 11)' : Number(pv.split('.')[0]) > 0 ? ' (Windows 10)' : '') : '';
      rows.push(['System version (client hints)', `${plat} ${pv}${win}`.trim()]);
    }
    if (h.architecture) rows.push(['Processor (client hints)', `${h.architecture}${h.bitness ? `, ${h.bitness}-bit` : ''}`]);
    if (h.model) rows.push(['Model (client hints)', String(h.model)]);
    const list = h.fullVersionList as { brand: string; version: string }[] | undefined;
    if (list?.length) rows.push(['Full versions (client hints)', list.map((b) => `${b.brand} ${b.version}`).join(', ')]);
    return rows;
  } catch { return []; }
}

async function uaOne(ua: string, mine: boolean): Promise<TextResult> {
  const r = parseUA(ua);
  const rows: Row[] = [
    ['Browser', r.browser ? `${r.browser}${r.version ? ` ${r.version}` : ''}` : 'Unknown'],
    ['Engine', r.engine ? `${r.engine}${r.engineVersion ? ` ${r.engineVersion}` : ''}` : 'Unknown'],
    ['Operating system', r.os ? `${r.os}${r.osVersion ? ` ${r.osVersion}` : ''}` : 'Unknown'],
    ['Device type', r.device],
  ];
  if (r.model) rows.push(['Device model', r.model]);
  if (r.bot) rows.push(['Bot or crawler', r.bot]);
  if (mine) rows.push(...(await clientHints()));
  rows.push(['User agent', ua]);
  const caveat = 'User agents are easy to fake, and browsers now freeze parts of them, so treat this as a good guess.';
  return fit({
    stats: [['Browser', r.browser || 'Unknown'], ['Version', major(r.version) || '—'], ['System', r.os || 'Unknown'], ['Device', r.device]],
    rows,
    message: combine(
      mine ? info('Showing this browser', `Paste another user agent to read it instead. ${caveat}`) : info('A best guess from the text', caveat),
      ...r.notes.map((n) => note(n)),
    ),
  });
}

function uaList(lines: string[], more: number): TextResult {
  const body: string[][] = [];
  const count: Record<string, number> = {};
  for (const l of lines) {
    const r = parseUA(l);
    count[r.device] = (count[r.device] ?? 0) + 1;
    body.push([l, r.browser || 'Unknown', r.version, r.engine, `${r.os}${r.osVersion ? ` ${r.osVersion}` : ''}`, r.device]);
  }
  return {
    stats: [['User agents', group(lines.length + more)], ['Desktop', group(count.Desktop ?? 0)], ['Mobile', group((count.Mobile ?? 0) + (count.Tablet ?? 0))], ['Bots', group(count.Bot ?? 0)]],
    output: tsv(['User agent', 'Browser', 'Version', 'Engine', 'Operating system', 'Device'], body),
    outputName: 'user-agents.tsv',
    message: combine(info('One row per line', 'User agents are easy to fake, so treat these as good guesses.'), tooMany(more, 'user agents')),
  };
}

// ---------- MIME ----------

const TEXTY = /^(text\/|application\/(json|xml|javascript|ld\+json|geo\+json|manifest\+json|yaml|toml|sql|graphql|xhtml\+xml|rss\+xml|atom\+xml)|image\/svg\+xml)/;
const header = (type: string) => `Content-Type: ${type}${TEXTY.test(type) ? '; charset=utf-8' : ''}`;

function mimeOne(q: string): TextResult {
  const res = lookupMime(q);
  const rows: Row[] = [];
  const all: MimeHit[] = [...res.exact, ...res.partial];
  if (res.exact.length) {
    if (res.kind === 'type') {
      const t = res.exact[0].row.type;
      rows.push(['MIME type', t], ['Extensions', [...new Set(res.exact.flatMap((h) => h.row.exts))].map((e) => `.${e}`).join(', ')]);
      rows.push(['What it is', [...new Set(res.exact.map((h) => h.row.what))].join('; ')], ['HTTP header', header(t)]);
    } else {
      const ext = res.exact[0].ext;
      for (const h of res.exact) rows.push([res.exact.length > 1 ? `MIME type (${h.row.what})` : 'MIME type', h.row.type]);
      rows.push(['Extension', `.${ext}`], ['What it is', [...new Set(res.exact.map((h) => h.row.what))].join(', or ')]);
      const others = [...new Set(res.exact.flatMap((h) => h.row.exts).filter((e) => e !== ext))];
      if (others.length) rows.push(['Other extensions', others.map((e) => `.${e}`).join(', ')]);
      rows.push(['HTTP header', header(res.exact[0].row.type)]);
    }
  }
  const head = res.exact[0]?.row;
  return fit({
    stats: head ? [['Kind', cap1(head.type.split('/')[0])], ['Matches', group(all.length)]] : [['Matches', group(all.length)]],
    rows: rows.length ? rows : undefined,
    output: all.length ? tsv(['Extensions', 'MIME type', 'What it is'], all.slice(0, 500).map((h) => [h.row.exts.map((e) => `.${e}`).join(' '), h.row.type, h.row.what])) : undefined,
    outputName: 'mime-types.tsv',
    message: !res.exact.length
      ? { tone: all.length ? 'info' : 'warning', title: all.length ? 'No exact match' : 'No match in the built-in table', text: `${all.length ? 'The table below lists close matches. ' : ''}The built-in list has about ${Math.round(MIME_TABLE.length / 10) * 10} common types. Files of unknown type are usually sent as application/octet-stream.` }
      : res.exact.length > 1 && res.kind === 'ext' ? info(`.${res.exact[0].ext} is used for more than one kind of file`, 'Check what the file holds to pick the right type.') : undefined,
  });
}

function mimeList(lines: string[], more: number): TextResult {
  let found = 0;
  const body = lines.map((l) => {
    const h = typeForName(l);
    if (h) found++;
    return h ? [l, `.${h.ext}`, h.row.type, h.row.what] : [l, '', 'application/octet-stream', 'Not in the table'];
  });
  return {
    stats: [['Names', group(lines.length + more)], ['Found', group(found)], ['Unknown', group(lines.length - found)]],
    output: tsv(['Name', 'Extension', 'MIME type', 'What it is'], body),
    outputName: 'mime-types.tsv',
    message: combine(info('Checked by name only', 'A file\'s extension does not prove what is inside it. The File Format Detector reads the file itself.'), tooMany(more, 'names')),
  };
}

// ---------- GitHub ----------

function githubRows(p: GhParts): Row[] {
  const rows: Row[] = [['Type', KIND_LABEL[p.kind]]];
  if (p.owner) rows.push(['Owner', p.owner]);
  if (p.repo) rows.push(['Repository', p.repo]);
  if (p.ref) rows.push(['Branch, tag or commit', p.ref]);
  if (p.sha && p.sha !== p.ref) rows.push(['Commit', p.sha]);
  if (p.path) rows.push(['Path', p.path]);
  if (p.lines) rows.push(['Lines', p.lines.replace('-', ' to ')]);
  if (p.number) rows.push([p.kind === 'pull' ? 'Pull request' : 'Issue', `#${p.number}`]);
  if (p.tag) rows.push(['Release tag', p.tag === 'latest' ? 'The latest release' : p.tag]);
  if (p.asset) rows.push(['File', p.asset]);
  if (p.base) rows.push(['Compared from', p.base]);
  if (p.head) rows.push(['Compared to', p.head]);
  if (p.section) rows.push(['Page', cap1(p.section)]);
  if (p.gist) rows.push(['Gist ID', p.gist]);
  if (p.file) rows.push(['File', p.file]);
  return rows;
}

function githubOne(t: string): TextResult {
  const p = parseGitHub(t);
  if ('error' in p) return bad('Could not read this GitHub link', p.error);
  return fit({
    stats: [['Type', KIND_LABEL[p.kind]], ...(p.repo ? [['Repository', p.repo] as Row] : []), ...(p.owner ? [['Owner', p.owner] as Row] : [])],
    rows: [...githubRows(p), ...githubLinks(p)],
    message: combine(info('Read from the link only', 'Nothing was fetched, so this does not check that the repository, branch or file exists.'), ...p.notes.map((n) => note(n))),
  });
}

function githubList(lines: string[], more: number): TextResult {
  let ok = 0;
  const body = lines.map((l) => {
    const p = parseGitHub(l);
    if ('error' in p) return [l, 'Not readable', '', '', '', '', p.error];
    ok++;
    return [l, KIND_LABEL[p.kind], p.owner, p.repo ?? '', p.ref ?? p.sha ?? '', p.path ?? '', p.repo ? `https://github.com/${p.owner}/${p.repo}.git` : ''];
  });
  return {
    stats: [['Links', group(lines.length + more)], ['Read', group(ok)], ['Not readable', group(lines.length - ok)]],
    output: tsv(['Link', 'Type', 'Owner', 'Repository', 'Branch or tag', 'Path', 'Clone (HTTPS)'], body),
    outputName: 'github-links.tsv',
    message: tooMany(more, 'links'),
  };
}

// ---------- browser ----------

async function browserResult(o: Options): Promise<TextResult> {
  if (typeof window === 'undefined') return {};
  const { browserName, deviceRows, features } = await import('./lib/dev-network-browser');
  const b = browserName();
  const stats: Row[] = [['Browser', b.name], ['Version', b.version || '—'], ['System', b.os], ['Device', b.device]];
  const note = info('Read from this browser and shown only here', 'Nothing is sent or saved. Any website you visit can read most of these details too.');
  if (o.view === 'features') {
    const f = features();
    const ok = f.filter((x) => x.ok).length;
    return fit({
      stats: [['Supported', `${ok} of ${f.length}`], ['Browser', b.name]],
      output: tsv(['Feature', 'Supported', 'Note'], f.map((x) => [x.name, x.ok ? 'Yes' : 'No', x.note ?? ''])),
      outputName: 'browser-features.tsv',
      message: info('Checked without asking for any permission', 'A feature marked Yes is present in this browser. Some still ask for permission, or need hardware, when a site uses them.'),
    });
  }
  const rows = deviceRows();
  if (o.view === 'report') {
    const f = features();
    const text = [
      'Browser information',
      `Read on ${new Date().toISOString()}`,
      '',
      ...rows.map(([k, v]) => `${k}: ${v}`),
      '',
      'Features',
      ...f.map((x) => `${x.name}: ${x.ok ? 'Yes' : 'No'}${x.note ? ` (${x.note})` : ''}`),
    ].join('\n');
    return fit({ stats, output: text, outputName: 'browser-info.txt', message: info('A report to copy or save', 'Share it with a support team if they ask about your browser. Nothing is sent from here.') });
  }
  return fit({ stats, rows, message: note });
}

// ---------- engines ----------

/** One line gives the full breakdown; several give a table. Over-long lines are cut, with a note. */
const listOr = (one: (t: string) => TextResult | Promise<TextResult>, many: (lines: string[], more: number) => TextResult) => async (s: string): Promise<TextResult> => {
  const { lines, more, long } = readLines(s);
  if (!lines.length) return {};
  const r = await (lines.length === 1 ? one(lines[0]) : many(lines, more));
  return long ? { ...r, message: combine(r.message, tooLong(long)) } : r;
};

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'ip-address-converter': () => ({
    input: 'text',
    placeholder: 'An IPv4 address in any form, such as 192.168.1.10, 3232235786, 0xC0A8010A or 127.1.\nPaste a list, one per line, for a table.',
    sample: '192.168.1.10',
    options: [],
    run: listOr(ipv4One, ipv4List),
  }),

  'subnet-calculator': () => ({
    input: 'none', live: true,
    options: [
      txt('ip', 'IP address', '192.168.1.10', 'e.g. 10.0.0.1, or 10.0.0.1/8', undefined, true),
      sel('prefix', 'Prefix and mask', '24', PREFIXES, (o) => !hasPrefix(o)),
    ],
    run: (_s, o) => subnetResult(o),
  }),

  'subnet-splitter': () => ({
    input: 'none', live: true,
    options: [
      txt('net', 'Network', '192.168.0.0/24', 'e.g. 10.0.0.0/16', undefined, true),
      seg('by', 'Split by', 'count', [['count', 'Number of subnets'], ['prefix', 'New prefix']]),
      num('count', 'Number of subnets', 1, 16_777_216, 4, '', (o) => o.by !== 'prefix'),
      sel('newPrefix', 'New prefix', '26', PREFIXES.slice(1), (o) => o.by === 'prefix'),
      seg('show', 'Show', 'table', [['table', 'Table'], ['list', 'CIDR list']]),
    ],
    run: (_s, o) => splitResult(o),
  }),

  'ip-range-to-cidr': () => ({
    input: 'none', live: true,
    options: [
      txt('start', 'Start address', '192.168.1.10', 'e.g. 10.0.0.0 or 2001:db8::', undefined, true),
      txt('end', 'End address', '192.168.1.200', 'e.g. 10.0.3.255', undefined, true),
      seg('show', 'Show', 'list', [['list', 'CIDR list'], ['table', 'Table']]),
    ],
    run: (_s, o) => rangeResult(o),
  }),

  'ipv6-calculator': () => ({
    input: 'text',
    placeholder: 'An IPv6 address, with or without a prefix, such as 2001:db8::1/64.\nPaste a list, one per line, for a table.',
    sample: '2001:0db8:85a3:0000:0000:8a2e:0370:7334/64',
    options: [],
    run: listOr(ipv6One, ipv6List),
  }),

  'chmod-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('from', 'Set permissions by', 'boxes', [['boxes', 'Switches'], ['value', 'Typing a mode']]),
      txt('mode', 'Mode', '755', 'e.g. 644, rwxr-xr-x or u=rwx,g=rx,o=r', (o) => o.from === 'value', true),
      ...([['ur', 'Owner read', true], ['uw', 'Owner write', true], ['ux', 'Owner execute', true],
        ['gr', 'Group read', true], ['gw', 'Group write', false], ['gx', 'Group execute', true],
        ['or', 'Others read', true], ['ow', 'Others write', false], ['ox', 'Others execute', true],
        ['suid', 'Setuid', false], ['sgid', 'Setgid', false], ['sticky', 'Sticky bit', false]] as const)
        .map(([id, label, on]) => tog(id, label, on, (o) => o.from !== 'value')),
      txt('path', 'File or folder', 'script.sh', 'e.g. script.sh', undefined, true),
    ],
    run: (_s, o) => chmodResult(o),
  }),

  'cron-expression-helper': () => ({
    input: 'text',
    placeholder: 'A cron expression, such as */15 9-17 * * 1-5 or @daily.\nPaste a whole crontab to explain every line.',
    sample: '*/15 9-17 * * 1-5',
    options: [seg('tz', 'Show times in', 'local', [['local', 'My time zone'], ['utc', 'UTC']])],
    run: (s, o) => {
      const utc = o.tz === 'utc';
      // Comments and variable lines (MAILTO=…) are skipped, as cron does.
      const kept = s.split(/\r?\n/).filter((l) => { const t = l.trim(); return t && !t.startsWith('#') && !/^[A-Za-z_][A-Za-z0-9_]*\s*=/.test(t); }).join('\n');
      const { lines, more, long } = readLines(kept);
      if (!lines.length) return s.trim() ? { message: info('Only comments and variables', 'There is no schedule line to explain.') } : {};
      const r = lines.length === 1 ? cronOne(lines[0], utc) : cronList(lines, more, utc);
      return long ? { ...r, message: combine(r.message, tooLong(long)) } : r;
    },
  }),

  'semver-parser': () => ({
    input: 'text',
    placeholder: 'A version, such as 2.1.0-beta.3+build.45.\nPaste a list, one per line, to check and sort them.',
    sample: '2.1.0-beta.3+build.45',
    options: [],
    run: listOr(semverOne, semverList),
  }),

  'semver-calculator': () => ({
    input: 'none', live: true,
    options: [
      seg('mode', 'Work out', 'compare', [['compare', 'Compare'], ['bump', 'Bump'], ['range', 'Range']]),
      txt('a', 'First version', '1.4.0-beta.2', 'e.g. 1.4.0', (o) => o.mode === 'compare', true),
      txt('b', 'Second version', '1.4.0', 'e.g. 1.4.0-rc.1', (o) => o.mode === 'compare', true),
      txt('v', 'Version', '1.4.2', 'e.g. 1.4.2', (o) => o.mode === 'bump', true),
      txt('preid', 'Pre-release name (optional)', 'beta', 'e.g. beta or rc', (o) => o.mode === 'bump', true),
      txt('range', 'Range', '^1.2.0 || ~2.0.1', 'e.g. ^1.2.0, ~2.0 or >=1.0.0 <2.0.0', (o) => o.mode === 'range', true),
      area('versions', 'Versions to test, one per line', '1.1.9\n1.2.0\n1.9.4\n1.10.0-beta.1\n2.0.0\n2.0.3\n2.1.0', '', 7, true, (o) => o.mode === 'range'),
    ],
    run: (_s, o) => semverCalc(o),
  }),

  'user-agent-parser': () => ({
    input: 'text',
    placeholder: 'Paste a user agent string. Leave this empty to read your own browser.\nPaste many, one per line, for a table.',
    sample: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    accept: '.txt,.log,text/plain',
    options: [],
    run: async (s) => {
      const { lines, more, long } = readLines(s);
      if (!lines.length) return typeof navigator === 'undefined' ? {} : uaOne(navigator.userAgent, true);
      const r = lines.length === 1 ? await uaOne(lines[0], typeof navigator !== 'undefined' && lines[0] === navigator.userAgent) : uaList(lines, more);
      return long ? { ...r, message: combine(r.message, tooLong(long)) } : r;
    },
  }),

  'browser-info': () => ({
    input: 'none', live: true,
    options: [seg('view', 'Show', 'device', [['device', 'Device'], ['features', 'Features'], ['report', 'Report']])],
    run: (_s, o) => browserResult(o),
  }),

  'mime-type-lookup': () => ({
    input: 'text',
    placeholder: 'A file extension (webp, .tar.gz), a file name or a MIME type (image/png).\nPaste a list of file names, one per line, for a table.',
    sample: 'webp',
    options: [],
    run: listOr(mimeOne, mimeList),
  }),

  'github-url-parser': () => ({
    input: 'text',
    placeholder: 'A GitHub link: a repository, file, folder, commit, pull request, issue, release or gist.\nPaste a list, one per line, for a table.',
    sample: 'https://github.com/octocat/Hello-World/blob/master/docs/guide.md#L10-L20',
    options: [],
    run: listOr(githubOne, githubList),
  }),
};
