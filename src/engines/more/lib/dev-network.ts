// IPv4 and IPv6 maths for the dev-network batch: reading every common way of writing an address, CIDR blocks,
// ranges, and what kind of address it is. Pure functions (no DOM), unit tested in tests/unit/dev-network.test.ts.
// IPv4 addresses are unsigned 32-bit numbers; IPv6 addresses (and anything that may pass 2^53) are BigInts.

// ---------- shared helpers ----------

/** "1234567" → "1,234,567" (also for BigInt digits). */
export const group = (s: string | number | bigint) => String(s).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
/** Input quoted back in a message, cut short so a huge paste never fills the page. */
export const clip = (s: string, max = 40) => ([...s].length > max ? `${[...s].slice(0, max).join('')}…` : s);

export const sup = (n: number) => String(n).split('').map((c) => SUP[c] ?? c).join('');

/** "a", "a and b", "a, b and c". */
export function listText(items: string[], and = 'and'): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
}

/** A count that may be huge: grouped digits while short, 2ⁿ for powers of two, else "≈ 1.2 × 10²⁰". */
export function bigCount(n: bigint): string {
  const s = n.toString();
  if (s.length <= 15) return group(s);
  if ((n & (n - 1n)) === 0n) return `2${sup(n.toString(2).length - 1)}`;
  return `≈ ${s[0]}.${s.slice(1, 3)} × 10${sup(s.length - 1)}`;
}

// The headline figures (.stat dd) are 24px display type in boxes about 110px wide inside, and a word
// cannot wrap there. Approximate glyph widths, so a value can be checked before it is shown.
const GLYPH: Record<string, number> = {
  ',': 4, '.': 5.2, ':': 5, '/': 6.6, '(': 6.5, ')': 6.5, '-': 8, '+': 11.8, '×': 12.2, '−': 11.1, '<': 12, '>': 12, '=': 12, '≈': 15.3, '%': 22.6,
  i: 6, l: 6, j: 6.3, I: 6.3, J: 8.2, t: 9.2, f: 9.3, r: 9.7, m: 21.7, w: 20.3, M: 21.5, W: 23.4,
};
const glyph = (c: string) => GLYPH[c] ?? (/\d/.test(c) ? 14.4 : /[⁰-⁹¹²³⁻]/.test(c) ? 11 : /[A-Z]/.test(c) ? 16 : 14.5);
/** True when every word of the value fits the width of a headline box. */
export const fitsBox = (s: string, box = 110) => s.split(' ').every((w) => [...w].reduce((t, c) => t + glyph(c), 0) <= box);

/** "16,777,214" when it fits a headline box, else "16.8 million". */
export function countStat(n: number): string {
  const full = group(n);
  if (fitsBox(full)) return full;
  for (const [size, word] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']] as const) {
    if (n >= size) return `${Number((n / size).toPrecision(3))} ${word}`;
  }
  return full;
}

// ---------- IPv4 ----------

export const V4_MAX = 0xffffffff;

export const dotted = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
export const bytes4 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
export const hex4 = (n: number) => `0x${(n >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
export const dottedHex = (n: number) => bytes4(n).map((b) => `0x${b.toString(16).toUpperCase().padStart(2, '0')}`).join('.');
export const dottedOctal = (n: number) => bytes4(n).map((b) => (b ? `0${b.toString(8)}` : '0')).join('.');
export const dottedBinary = (n: number) => bytes4(n).map((b) => b.toString(2).padStart(8, '0')).join('.');
export const octalInt = (n: number) => `0${(n >>> 0).toString(8)}`;
export const reverseV4 = (n: number) => `${bytes4(n).reverse().join('.')}.in-addr.arpa`;
export const mappedV6 = (n: number) => `::ffff:${dotted(n)}`;
export const mappedV6Hex = (n: number) => `::ffff:${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;

export interface V4Read { value: number; notes: string[] }
export type V4Result = V4Read | { error: string };

/** One part of an address the way inet_aton reads it: 0x… is hex, a leading 0 is octal, else decimal. */
function readPart(p: string, i: number): { n: number; octal: boolean; decimal?: number } | { error: string } {
  const where = `Part ${i + 1}`;
  if (p === '') return { error: `${where} is empty. Check for two dots in a row, or a dot at the start or end.` };
  if (/^0x[0-9a-f]+$/i.test(p)) return { n: parseInt(p.slice(2), 16), octal: false };
  if (/^0x/i.test(p)) return { error: `${where}, "${clip(p)}", is not a hex number: after 0x use only 0 to 9 and A to F.` };
  if (/^0[0-7]+$/.test(p)) return { n: parseInt(p, 8), octal: true, decimal: parseInt(p, 10) };
  if (/^0\d+$/.test(p)) return { error: `${where}, "${clip(p)}", starts with 0, so it is read as octal (base 8), and 8 and 9 are not octal digits.` };
  if (/^\d+$/.test(p)) return { n: Number(p), octal: false };
  return { error: `${where}, "${clip(p)}", is not a number.` };
}

/**
 * Reads an IPv4 address written in any common way: dotted decimal, one integer, hex (0xC0A80101), dotted hex
 * or octal parts, binary (32 digits, 0b…, or four groups of 8), short forms (127.1), an IPv4-mapped IPv6
 * address (::ffff:1.2.3.4) or a reverse DNS name (4.3.2.1.in-addr.arpa).
 */
export function readIPv4(text: string): V4Result {
  let t = text.trim();
  if (!t) return { error: 'Enter an address.' };
  const notes: string[] = [];
  const arpa = /^(.*)\.in-addr\.arpa\.?$/i.exec(t);
  if (arpa) {
    const parts = arpa[1].split('.');
    if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return { error: 'A reverse DNS name has four numbers from 0 to 255 before .in-addr.arpa.' };
    t = parts.reverse().join('.');
    notes.push('Read from a reverse DNS name: the four numbers are in reverse order.');
  }
  if (t.includes(':')) {
    const v6 = parseIPv6(t);
    if ('error' in v6 || v6.value >> 32n !== 0xffffn) return { error: 'This looks like an IPv6 address. Only IPv4-mapped ones (::ffff:1.2.3.4) can be read here: use the IPv6 Calculator for the rest.' };
    return { value: Number(v6.value & 0xffffffffn), notes: ['Read from an IPv4-mapped IPv6 address (::ffff:…).'] };
  }
  if (/^0b[01]+$/i.test(t)) {
    if (t.length - 2 > 32) return { error: 'A binary IPv4 address has at most 32 digits.' };
    return { value: parseInt(t.slice(2), 2) >>> 0, notes: [...notes, 'Read as one binary number.'] };
  }
  if (/^[01]{32}$/.test(t)) return { value: parseInt(t, 2) >>> 0, notes: [...notes, 'Read as 32 binary digits.'] };
  const parts = t.split('.');
  if (parts.length === 4 && parts.every((p) => /^[01]{8}$/.test(p))) {
    return { value: parseInt(parts.join(''), 2) >>> 0, notes: [...notes, 'Read as four groups of 8 binary digits.'] };
  }
  // A bare hex number with letters, such as C0A8010A: only all 8 digits, so a word like "face" is not an address.
  if (parts.length === 1 && /^[0-9a-f]{8}$/i.test(t) && /[a-f]/i.test(t)) {
    return { value: parseInt(t, 16) >>> 0, notes: [...notes, 'Read as 8 hex digits, because it has the letters A to F. Write 0x in front to be sure.'] };
  }
  if (parts.length === 1 && /^[0-9a-f]+$/i.test(t) && /[a-f]/i.test(t)) {
    return { error: `"${clip(t)}" is not a number. Hex needs 0x in front (0x${clip(t)}), or all 8 hex digits.` };
  }
  if (parts.length > 4) return { error: `An IPv4 address has at most 4 parts. This one has ${parts.length}.` };
  const read = [];
  for (const [i, p] of parts.entries()) {
    const r = readPart(p, i);
    if ('error' in r) return r;
    read.push(r);
  }
  // The last part fills the bytes that are left: 127.1 is 127.0.0.1, 10.1.2 is 10.1.0.2.
  const lastMax = [V4_MAX, 0xffffff, 0xffff, 255][parts.length - 1];
  for (const [i, r] of read.entries()) {
    const max = i === read.length - 1 ? lastMax : 255;
    if (r.n > max) {
      return { error: read.length === 4 || i < read.length - 1
        ? `Part ${i + 1} (${group(r.n)}) is above 255. Each of the four parts is one byte, from 0 to 255.`
        : `The last part (${group(r.n)}) is too large: in a ${read.length}-part address it can be at most ${group(max)}.` };
    }
  }
  const value = read.length === 1 ? read[0].n : read.slice(0, -1).reduce((acc, r, i) => acc + r.n * 2 ** (24 - 8 * i), 0) + read[read.length - 1].n;
  if (parts.length === 1 && read[0].n !== 0) notes.push(`Read as one ${/^0x/i.test(parts[0]) ? 'hex' : read[0].octal ? 'octal' : 'whole'} number.`);
  if (parts.length > 1 && parts.length < 4) notes.push(`A short form: the last part fills the remaining bytes, so ${t} means ${dotted(value >>> 0)}.`);
  if (parts.some((p) => /^0x/i.test(p)) && parts.length > 1) notes.push('Parts starting with 0x are read as hex.');
  if (parts.length > 1 && read.some((r) => r.octal && r.decimal !== r.n)) {
    const asDecimal = parts.length === 4 && read.every((r) => (r.octal ? r.decimal! : r.n) <= 255) ? read.map((r) => (r.octal ? r.decimal : r.n)).join('.') : '';
    notes.push(`Parts with a leading 0 are read as octal (base 8), as inet_aton and most system tools do: 010 is 8.${asDecimal ? ` Some programs read them as decimal and get ${asDecimal}.` : ''}`);
  }
  return { value: value >>> 0, notes };
}

/** Strict dotted decimal only (four parts, 0–255, no leading zeros), for places where a short form would surprise. */
export function strictIPv4(t: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(t.trim());
  if (!m) return null;
  const b = m.slice(1).map(Number);
  if (b.some((x, i) => x > 255 || (m[i + 1].length > 1 && m[i + 1][0] === '0'))) return null;
  return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
}

export interface Kind { kind: string; detail: string }
const V4_KINDS: [cidr: string, kind: string, detail: string][] = [
  ['0.0.0.0/32', 'Unspecified', 'Means "no address" or "any address" (RFC 1122). Servers listen on it to accept every interface.'],
  ['0.0.0.0/8', 'Reserved', '"This network" (RFC 791). Only used as a source address while a device starts up.'],
  ['10.0.0.0/8', 'Private', 'Private network (RFC 1918). Not reachable from the internet.'],
  ['100.64.0.0/10', 'Shared', 'Shared address space for carrier-grade NAT (RFC 6598). Used inside internet providers.'],
  ['127.0.0.0/8', 'Loopback', 'Loopback (RFC 1122): this device talking to itself.'],
  ['169.254.0.0/16', 'Link-local', 'Link-local (RFC 3927): picked by a device when no DHCP server answers. Only valid on one network segment.'],
  ['172.16.0.0/12', 'Private', 'Private network (RFC 1918). Not reachable from the internet.'],
  ['192.0.0.0/24', 'Reserved', 'IETF protocol assignments (RFC 6890).'],
  ['192.0.2.0/24', 'Documentation', 'TEST-NET-1, for examples in documentation (RFC 5737). Never used on real networks.'],
  ['192.88.99.0/24', 'Reserved', 'Formerly the 6to4 relay anycast block (RFC 7526, deprecated).'],
  ['192.168.0.0/16', 'Private', 'Private network (RFC 1918). Not reachable from the internet.'],
  ['198.18.0.0/15', 'Benchmarking', 'For network benchmark tests (RFC 2544).'],
  ['198.51.100.0/24', 'Documentation', 'TEST-NET-2, for examples in documentation (RFC 5737).'],
  ['203.0.113.0/24', 'Documentation', 'TEST-NET-3, for examples in documentation (RFC 5737).'],
  ['224.0.0.0/24', 'Multicast', 'Multicast, local network control block (RFC 5771): routers never forward it.'],
  ['239.0.0.0/8', 'Multicast', 'Multicast, administratively scoped (RFC 2365): for use inside one organisation.'],
  ['224.0.0.0/4', 'Multicast', 'Multicast (RFC 5771): one sender, many receivers.'],
  ['255.255.255.255/32', 'Broadcast', 'Limited broadcast (RFC 919): every device on this network segment.'],
  ['240.0.0.0/4', 'Reserved', 'Reserved for future use (RFC 1112). Most systems refuse these addresses.'],
];
const V4_KIND_TABLE = V4_KINDS.map(([c, kind, detail]) => { const [a, p] = c.split('/'); return { net: strictIPv4(a)!, prefix: Number(p), kind, detail }; });

/** What kind of address this is: private, loopback, multicast… or public. */
export function v4Kind(n: number): Kind {
  for (const k of V4_KIND_TABLE) if (inV4(n, k.net, k.prefix)) return { kind: k.kind, detail: k.detail };
  return { kind: 'Public', detail: 'A public address: it can be reached across the internet.' };
}

/**
 * What kind of range a whole network is. A network inside one special block takes its kind; a network that holds
 * several kinds (10.0.0.0/7 is private and public, 0.0.0.0/0 is everything) is "Mixed", with what it holds.
 */
export function v4NetKind(network: number, prefix: number): Kind {
  for (const k of V4_KIND_TABLE) if (k.prefix <= prefix && inV4(network, k.net, k.prefix)) return { kind: k.kind, detail: k.detail };
  // Special blocks inside the network. CIDR blocks nest or stay apart, so a block inside a kept one adds nothing.
  const inside = V4_KIND_TABLE.filter((k) => k.prefix > prefix && inV4(k.net, network, prefix)).sort((a, b) => a.net - b.net || a.prefix - b.prefix);
  if (!inside.length) return { kind: 'Public', detail: 'Public addresses: they can be reached across the internet.' };
  const kept: typeof inside = [];
  for (const k of inside) if (!kept.some((o) => o.prefix <= k.prefix && inV4(k.net, o.net, o.prefix))) kept.push(k);
  const special = kept.reduce((t, k) => t + 2 ** (32 - k.prefix), 0);
  const kinds = [...new Set(inside.map((k) => k.kind.toLowerCase()))];
  if (special < 2 ** (32 - prefix)) kinds.push('public');
  return { kind: 'Mixed', detail: `This network spans more than one kind of range: it holds ${listText(kinds)} addresses.` };
}

/** The old classful name (A to E), from the first byte. */
export function v4Class(n: number): { cls: string; detail: string } {
  const a = n >>> 24;
  if (a < 128) return { cls: 'A', detail: 'Class A (first byte 0 to 127, default mask /8)' };
  if (a < 192) return { cls: 'B', detail: 'Class B (first byte 128 to 191, default mask /16)' };
  if (a < 224) return { cls: 'C', detail: 'Class C (first byte 192 to 223, default mask /24)' };
  if (a < 240) return { cls: 'D', detail: 'Class D (first byte 224 to 239, multicast)' };
  return { cls: 'E', detail: 'Class E (first byte 240 to 255, reserved)' };
}

export const maskOf = (prefix: number) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
export const inV4 = (n: number, net: number, prefix: number) => ((n & maskOf(prefix)) >>> 0) === ((net & maskOf(prefix)) >>> 0);

/** A dotted mask's prefix length, or null when its 1 bits are not all at the front. */
export function prefixOfMask(mask: number): number | null {
  const inv = ~mask >>> 0;
  if ((inv & (inv + 1)) !== 0) return null;
  return 32 - (inv === 0 ? 0 : Math.log2(inv + 1));
}

export interface V4Net { address: number; prefix: number; notes: string[] }
/**
 * An address with a prefix: "192.168.1.10/24", "192.168.1.10 255.255.255.0", "10.0.0.1/255.0.0.0", or a
 * wildcard mask ("0.0.0.255"), which is turned round. `fallback` is used when no prefix is written.
 */
export function readV4Net(text: string, fallback?: number): V4Net | { error: string } {
  // A "/" with nothing after it yet (still typing) counts as no prefix.
  const t = text.trim().replace(/\s*\/$/, '');
  if (!t) return { error: 'Enter an address.' };
  const m = /^(\S+?)\s*(?:\/\s*|\s+(?:mask\s+|netmask\s+)?)(\S+)$/i.exec(t);
  const addrText = m ? m[1] : t;
  const a = readIPv4(addrText);
  if ('error' in a) return a;
  const notes = [...a.notes];
  if (!m) {
    if (fallback === undefined) return { error: 'Add a prefix, such as /24, or a mask, such as 255.255.255.0.' };
    return { address: a.value, prefix: fallback, notes };
  }
  const p = m[2];
  if (/^\d{1,2}$/.test(p)) {
    const n = Number(p);
    if (n > 32) return { error: `The prefix /${n} is too long: an IPv4 prefix is 0 to 32.` };
    return { address: a.value, prefix: n, notes };
  }
  const mask = strictIPv4(p) ?? (/^0x[0-9a-f]{1,8}$/i.test(p) ? parseInt(p, 16) >>> 0 : null);
  if (mask === null) return { error: `"${clip(p)}" is not a prefix or a mask. Use a prefix such as /24, or a mask such as 255.255.255.0.` };
  const prefix = prefixOfMask(mask);
  if (prefix !== null) return { address: a.value, prefix, notes };
  const wild = prefixOfMask(~mask >>> 0);
  if (wild !== null) return { address: a.value, prefix: wild, notes: [...notes, `${dotted(mask)} was read as a wildcard mask (the inverse of a netmask, as in Cisco access lists), which is /${wild}.`] };
  return { error: `${dotted(mask)} is not a valid mask: its 1 bits must all come first, with no gaps (like 255.255.240.0).` };
}

export interface Subnet {
  prefix: number; mask: number; wildcard: number; network: number; broadcast: number | null;
  first: number; last: number; total: number; usable: number;
}
/** The subnet an address is in. /31 has two usable addresses and no broadcast (RFC 3021); /32 is one host. */
export function subnet(address: number, prefix: number): Subnet {
  const mask = maskOf(prefix);
  const wildcard = ~mask >>> 0;
  const network = (address & mask) >>> 0;
  const end = (network | wildcard) >>> 0;
  const total = 2 ** (32 - prefix);
  if (prefix >= 31) return { prefix, mask, wildcard, network, broadcast: null, first: network, last: end, total, usable: total };
  return { prefix, mask, wildcard, network, broadcast: end, first: network + 1, last: end - 1, total, usable: total - 2 };
}

/** The reverse DNS zone of a network: on byte boundaries a plain zone, else the RFC 2317 style name. */
export function reverseZoneV4(network: number, prefix: number): string {
  const b = bytes4(network);
  if (prefix === 0) return 'in-addr.arpa';
  if (prefix % 8 === 0) return `${b.slice(0, prefix / 8).reverse().join('.')}.in-addr.arpa`;
  // Past /24 a zone is delegated in the RFC 2317 style; shorter prefixes span several whole-byte zones.
  if (prefix > 24) return `${b[3]}/${prefix}.${b.slice(0, 3).reverse().join('.')}.in-addr.arpa`;
  const whole = Math.ceil(prefix / 8);
  const count = 2 ** (whole * 8 - prefix);
  const zone = (n: number) => `${bytes4(n).slice(0, whole).reverse().join('.')}.in-addr.arpa`;
  return `${count} zones: ${zone(network)} to ${zone(network + (count - 1) * 2 ** (32 - whole * 8))}`;
}

// ---------- IPv6 ----------

export const V6_BITS = 128n;
export const V6_MAX = (1n << 128n) - 1n;

export interface V6Read { value: bigint; zone?: string; notes: string[] }
/** Reads an IPv6 address: compressed or full, with an IPv4 tail (::ffff:1.2.3.4), a zone (%eth0) or [brackets]. */
export function parseIPv6(text: string): V6Read | { error: string } {
  let t = text.trim();
  const notes: string[] = [];
  const br = /^\[([^\]]*)\](?::(\d+))?$/.exec(t);
  if (br) { t = br[1]; if (br[2]) notes.push(`The port :${br[2]} after the brackets was left out.`); }
  if (!t) return { error: 'Enter an IPv6 address.' };
  let zone: string | undefined;
  const pct = t.indexOf('%');
  if (pct >= 0) {
    zone = t.slice(pct + 1);
    t = t.slice(0, pct);
    if (!zone || !/^[\w.-]+$/.test(zone)) return { error: 'The zone after % must be an interface name or number, such as %eth0 or %3.' };
  }
  if (!t.includes(':')) return { error: 'An IPv6 address has colons between its groups, such as 2001:db8::1.' };
  if (/[^0-9a-f:.]/i.test(t)) {
    const bad = /[^0-9a-f:.]/i.exec(t)![0];
    return { error: `"${bad}" cannot appear in an IPv6 address: use hex digits (0 to 9, a to f) and colons.` };
  }
  const doubles = t.split('::').length - 1;
  if (doubles > 1) return { error: '"::" can appear only once in an address, or the address would be ambiguous.' };
  if (/:::/.test(t)) return { error: 'Three colons in a row are not allowed. Use "::" for a run of zero groups.' };
  if (/^:[^:]/.test(t)) return { error: 'The address starts with a single colon. Use "::" or start with a group.' };
  if (/[^:]:$/.test(t)) return { error: 'The address ends with a single colon. Use "::" or end with a group.' };
  const [head, tail] = doubles ? t.split('::') : [t, undefined];
  const groupsOf = (s: string) => (s ? s.split(':') : []);
  const h = groupsOf(head), tl = tail === undefined ? [] : groupsOf(tail);
  // An IPv4 address may end the address: ::ffff:192.0.2.1.
  let v4: number | null = null;
  const ending = doubles ? tl : h;
  const lastGroup = ending[ending.length - 1];
  if (lastGroup?.includes('.')) {
    v4 = strictIPv4(lastGroup);
    if (v4 === null) return { error: `"${clip(lastGroup)}" is not a valid IPv4 ending. It needs four numbers from 0 to 255, with no leading zeros.` };
    ending.pop();
  }
  for (const g of [...h, ...tl]) {
    if (g.includes('.')) return { error: 'An IPv4 part can only come at the end of an IPv6 address.' };
    if (g === '') return { error: 'There is an empty group. Check for a single colon where "::" was meant.' };
    if (g.length > 4) return { error: `The group "${clip(g)}" has more than 4 hex digits.` };
  }
  const count = h.length + tl.length + (v4 !== null ? 2 : 0);
  if (doubles && count > 7) return { error: `With "::" the address can have at most 7 other groups. This one has ${count}.` };
  if (!doubles && count !== 8) return { error: `A full IPv6 address has 8 groups. This one has ${count}${count < 8 ? '. Use "::" to stand for a run of zero groups' : ''}.` };
  const fill = 8 - count;
  const words = [...h, ...Array(doubles ? fill : 0).fill('0'), ...tl].map((g) => parseInt(g, 16));
  if (v4 !== null) words.push(v4 >>> 16, v4 & 0xffff);
  const value = words.reduce((acc, w) => (acc << 16n) | BigInt(w), 0n);
  return { value, zone, notes };
}

const words6 = (v: bigint) => Array.from({ length: 8 }, (_, i) => Number((v >> BigInt(112 - 16 * i)) & 0xffffn));

/** All 8 groups, 4 digits each: 2001:0db8:0000:…. */
export const expandV6 = (v: bigint) => words6(v).map((w) => w.toString(16).padStart(4, '0')).join(':');

/**
 * The RFC 5952 form: lower case, no leading zeros, the longest run of two or more zero groups (the first one
 * on a tie) as "::". IPv4-mapped addresses keep their IPv4 tail (::ffff:192.0.2.1), as §5 recommends.
 */
export function compressV6(v: bigint, mixed = true): string {
  const w = words6(v);
  if (mixed && v >> 32n === 0xffffn) return `::ffff:${dotted(Number(v & 0xffffffffn))}`;
  let best = -1, bestLen = 0;
  for (let i = 0; i < 8;) {
    if (w[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && w[j] === 0) j++;
    if (j - i > bestLen) { best = i; bestLen = j - i; }
    i = j;
  }
  const hex = w.map((x) => x.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`;
}

export const nibbles6 = (v: bigint) => v.toString(16).padStart(32, '0').split('');
/** The ip6.arpa name: 32 nibbles in reverse order. */
export const reverseV6 = (v: bigint) => `${nibbles6(v).reverse().join('.')}.ip6.arpa`;
export const maskV6 = (prefix: number) => (prefix === 0 ? 0n : V6_MAX ^ ((1n << BigInt(128 - prefix)) - 1n));

export interface V6Net { network: bigint; last: bigint; count: bigint; prefix: number }
export function subnetV6(v: bigint, prefix: number): V6Net {
  const mask = maskV6(prefix);
  const network = v & mask;
  return { network, last: network | (V6_MAX ^ mask), count: 1n << BigInt(128 - prefix), prefix };
}

const V6_KINDS: [string, string, string][] = [
  ['::/128', 'Unspecified', 'The unspecified address: "no address" (RFC 4291).'],
  ['::1/128', 'Loopback', 'Loopback (RFC 4291): this device talking to itself.'],
  ['::ffff:0:0/96', 'IPv4-mapped', 'An IPv4 address written as IPv6 (RFC 4291), used by dual-stack sockets.'],
  ['64:ff9b::/96', 'NAT64', 'The well-known NAT64 prefix (RFC 6052): IPv6 hosts reach IPv4 hosts through it.'],
  ['64:ff9b:1::/48', 'Local NAT64', 'Local-use NAT64 prefix (RFC 8215): for translation inside one network, not reachable from the internet.'],
  ['100::/64', 'Discard', 'Discard-only block (RFC 6666): traffic to it is dropped.'],
  ['2001::/32', 'Teredo', 'Teredo tunnelling (RFC 4380): IPv6 over IPv4 through NAT.'],
  ['2001:db8::/32', 'Documentation', 'For examples in documentation (RFC 3849). Never used on real networks.'],
  ['2001:20::/28', 'Reserved', 'ORCHIDv2 (RFC 7343): identifiers, not routable addresses.'],
  ['2001::/23', 'Reserved', 'IETF protocol assignments (RFC 2928).'],
  ['2002::/16', '6to4', '6to4 (RFC 3056): an IPv4 address is inside bits 16 to 47. Deprecated for relays.'],
  ['3fff::/20', 'Documentation', 'For examples in documentation (RFC 9637).'],
  ['5f00::/16', 'Reserved', 'Segment Routing over IPv6 SIDs (RFC 9602).'],
  ['fc00::/7', 'Unique local', 'Unique local address (RFC 4193): private, like 10.0.0.0/8 in IPv4. Not routed on the internet.'],
  ['fe80::/10', 'Link-local', 'Link-local unicast (RFC 4291): valid only on one network segment. Every IPv6 interface has one.'],
  ['fec0::/10', 'Reserved', 'Site-local (deprecated by RFC 3879).'],
  ['ff00::/8', 'Multicast', 'Multicast (RFC 4291): one sender, many receivers.'],
  ['::/96', 'Reserved', 'IPv4-compatible addresses (deprecated by RFC 4291).'],
  ['2000::/3', 'Global unicast', 'Global unicast: a public address, reachable across the internet.'],
];
const V6_KIND_TABLE = V6_KINDS.map(([c, kind, detail]) => {
  const [a, p] = c.split('/');
  return { net: (parseIPv6(a) as V6Read).value, prefix: Number(p), kind, detail };
});
const MC_SCOPE: Record<number, string> = { 1: 'interface-local', 2: 'link-local', 3: 'realm-local', 4: 'admin-local', 5: 'site-local', 8: 'organization-local', 14: 'global' };

export function v6Kind(v: bigint): Kind {
  for (const k of V6_KIND_TABLE) {
    if ((v & maskV6(k.prefix)) !== k.net) continue;
    if (k.kind === 'Multicast') {
      const scope = MC_SCOPE[Number((v >> 112n) & 0xfn)];
      return { kind: k.kind, detail: `${k.detail}${scope ? ` Scope: ${scope}.` : ''}` };
    }
    return { kind: k.kind, detail: k.detail };
  }
  return { kind: 'Reserved', detail: 'Reserved by the IETF: not assigned for use.' };
}

/** IPv4 addresses carried inside an IPv6 address (mapped, NAT64, 6to4, Teredo), and a MAC address from an EUI-64 interface ID. */
export function v6Embedded(v: bigint): [label: string, value: string][] {
  const out: [string, string][] = [];
  const low32 = Number(v & 0xffffffffn);
  if (v >> 32n === 0xffffn) out.push(['IPv4 address inside', dotted(low32)]);
  else if (v >> 32n === 0x64ff9b0000000000000000n) out.push(['IPv4 address inside (NAT64)', dotted(low32)]);
  else if (v >> 112n === 0x2002n) out.push(['IPv4 address inside (6to4)', dotted(Number((v >> 80n) & 0xffffffffn))]);
  else if (v >> 96n === 0x20010000n) {
    out.push(['Teredo server', dotted(Number((v >> 64n) & 0xffffffffn))]);
    out.push(['Teredo client (public IPv4)', dotted(~low32 >>> 0)]);
    out.push(['Teredo client port', String(~Number((v >> 32n) & 0xffffn) & 0xffff)]);
  }
  const iid = v & 0xffffffffffffffffn;
  if (((iid >> 24n) & 0xffffn) === 0xfffen) {
    const b = Array.from({ length: 8 }, (_, i) => Number((iid >> BigInt(56 - 8 * i)) & 0xffn));
    const mac = [b[0] ^ 2, b[1], b[2], b[5], b[6], b[7]].map((x) => x.toString(16).padStart(2, '0')).join(':');
    out.push(['MAC address (from the EUI-64 interface ID)', mac]);
  }
  return out;
}

/** "2001:db8::1/64", "2001:db8::1 64" or just the address. */
export function readV6Net(text: string): (V6Read & { prefix: number | null }) | { error: string } {
  const t = text.trim();
  const m = /^(.*?)\s*(?:\/\s*|\s+)(\d{1,3})$/.exec(t);
  const a = parseIPv6(m ? m[1] : t);
  if ('error' in a) return a;
  if (!m) return { ...a, prefix: null };
  const p = Number(m[2]);
  if (p > 128) return { error: `The prefix /${p} is too long: an IPv6 prefix is 0 to 128.` };
  return { ...a, prefix: p };
}

// ---------- ranges and splitting ----------

/** The fewest CIDR blocks that cover start to end exactly (inclusive), for 32 or 128 bits. */
export function rangeToCidrs(start: bigint, end: bigint, bits: number): { base: bigint; prefix: number }[] {
  const out: { base: bigint; prefix: number }[] = [];
  const B = BigInt(bits);
  let cur = start;
  while (cur <= end) {
    // The largest block that starts at cur (its alignment) and does not pass end.
    let size = cur === 0n ? B : 0n;
    if (cur !== 0n) { let c = cur; while ((c & 1n) === 0n && size < B) { c >>= 1n; size++; } }
    while (size > 0n && cur + (1n << size) - 1n > end) size--;
    out.push({ base: cur, prefix: bits - Number(size) });
    cur += 1n << size;
  }
  return out;
}

/** Text for an address of either family. */
export const addrText = (v: bigint, bits: number) => (bits === 32 ? dotted(Number(v)) : compressV6(v));

/** Reads an address of either family for the range tool. */
export function readAny(text: string): { value: bigint; bits: 32 | 128; notes: string[] } | { error: string } {
  const t = text.trim();
  if (!t) return { error: 'Enter an address.' };
  if (t.includes(':')) {
    const r = parseIPv6(t);
    if ('error' in r) return r;
    // IPv4-mapped (::ffff:10.0.0.1 or ::ffff:a00:1) is an IPv4 address, however it is written.
    if (r.value >> 32n === 0xffffn) return { value: r.value & 0xffffffffn, bits: 32, notes: [...r.notes, `${t} is an IPv4-mapped address, so it was read as ${dotted(Number(r.value & 0xffffffffn))}.`] };
    return { value: r.value, bits: 128, notes: r.notes };
  }
  const r = readIPv4(t);
  return 'error' in r ? r : { value: BigInt(r.value), bits: 32, notes: r.notes };
}
