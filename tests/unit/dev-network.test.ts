// Batch dev-network: IP maths against RFC examples, cron, SemVer (checked against npm's own rules), chmod, user
// agents, MIME types, GitHub links, the keyboard layout, and every engine end to end.
import { describe, expect, it } from 'vitest';
import { defaultOptions, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { LINE_CAP, TEXT_ENGINES, combine, fromNow, readLines, shellQuote } from '@/engines/more/dev-network';
import {
  bigCount, compressV6, countStat, dotted, dottedBinary, dottedHex, dottedOctal, expandV6, fitsBox, hex4, mappedV6, mappedV6Hex, maskOf,
  octalInt, parseIPv6, prefixOfMask, rangeToCidrs, readAny, readIPv4, readV4Net, readV6Net, reverseV4, reverseV6, reverseZoneV4, strictIPv4,
  subnet, subnetV6, v4Class, v4Kind, v4NetKind, v6Embedded, v6Kind, clip,
} from '@/engines/more/lib/dev-network';
import { CronError, describeCron, impossibleDays, nextRuns, parseCron, timesPerDay } from '@/engines/more/lib/dev-network-cron';
import {
  bump, BUMPS, compareSemVer, explainOrder, formatSemVer, parseRange, parseSemVer, rangeText, satisfies, blockedPrerelease,
} from '@/engines/more/lib/dev-network-semver';
import { readMode, toChmodSymbolic, toOctal, toSymbolic, modeOf, bitsOf } from '@/engines/more/lib/dev-network-chmod';
import { parseUA } from '@/engines/more/lib/dev-network-ua';
import { extOf, lookupMime, MIME_TABLE, typeForName } from '@/engines/more/lib/dev-network-mime';
import { githubLinks, parseGitHub, type GhParts } from '@/engines/more/lib/dev-network-github';
import { ALL_CODES, LAYOUT, keyName, locationName } from '@/engines/more/lib/dev-network-keys';

async function run(slug: string, input = '', opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const v4 = (s: string) => { const r = readIPv4(s); if ('error' in r) throw new Error(r.error); return r.value; };
const v6 = (s: string) => { const r = parseIPv6(s); if ('error' in r) throw new Error(r.error); return r.value; };
const err = (r: object) => ('error' in r ? (r as { error: string }).error : '');
const SV = (s: string) => { const p = parseSemVer(s); if (!p.ok) throw new Error(p.error); return p.v; };

describe('IPv4 addresses in every form', () => {
  it('reads dotted, integer, hex, octal, binary and short forms to the same number', () => {
    const n = 3232235786; // 192.168.1.10
    for (const s of ['192.168.1.10', '3232235786', '0xC0A8010A', '0xc0a8010a', 'C0A8010A', '0300.0250.01.012', '0xC0.0xA8.0x01.0x0A', '030052000412',
      '11000000.10101000.00000001.00001010', '11000000101010000000000100001010', '0b11000000101010000000000100001010', '192.168.266', '192.11010314',
      '::ffff:192.168.1.10', '::ffff:c0a8:10a', '[::ffff:192.168.1.10]', '10.1.168.192.in-addr.arpa', ' 192.168.1.10 ']) {
      expect([s, v4(s)]).toEqual([s, n]);
    }
    expect(v4('127.1')).toBe(0x7f000001);
    expect(v4('0')).toBe(0);
    expect(v4('4294967295')).toBe(0xffffffff);
    expect(v4('10.10.10.10')).toBe(0x0a0a0a0a); // all 0s and 1s, but not 8 digits each: decimal
  });
  it('says how ambiguous forms were read', () => {
    expect((readIPv4('127.1') as { notes: string[] }).notes.join()).toContain('127.1 means 127.0.0.1');
    expect((readIPv4('192.168.010.1') as { notes: string[] }).notes.join()).toContain('Some programs read them as decimal and get 192.168.10.1');
    expect(v4('192.168.010.1')).toBe(v4('192.168.8.1'));
  });
  it('explains what is wrong', () => {
    expect(err(readIPv4('256.1.1.1'))).toBe('Part 1 (256) is above 255. Each of the four parts is one byte, from 0 to 255.');
    expect(err(readIPv4('1.2.3.4.5'))).toBe('An IPv4 address has at most 4 parts. This one has 5.');
    expect(err(readIPv4('1..2.3'))).toContain('Part 2 is empty');
    expect(err(readIPv4('1.2.3.x'))).toBe('Part 4, "x", is not a number.');
    expect(err(readIPv4('08.1.1.1'))).toContain('8 and 9 are not octal digits');
    expect(err(readIPv4('4294967296'))).toContain('The last part (4,294,967,296) is too large');
    expect(err(readIPv4('2001:db8::1'))).toContain('IPv6 Calculator');
    expect(err(readIPv4(''))).toBe('Enter an address.');
    expect(err(readIPv4('😀'))).toContain('is not a number');
  });
  it('writes every form', () => {
    const n = v4('192.168.1.10');
    expect([dotted(n), hex4(n), dottedHex(n), dottedOctal(n), octalInt(n), dottedBinary(n), mappedV6(n), mappedV6Hex(n), reverseV4(n)]).toEqual([
      '192.168.1.10', '0xC0A8010A', '0xC0.0xA8.0x01.0x0A', '0300.0250.01.012', '030052000412', '11000000.10101000.00000001.00001010',
      '::ffff:192.168.1.10', '::ffff:c0a8:10a', '10.1.168.192.in-addr.arpa',
    ]);
    // Every form reads back to the same address.
    for (const s of ['0.0.0.0', '255.255.255.255', '8.8.4.4', '100.64.0.1']) {
      const x = v4(s);
      for (const f of [dotted, hex4, dottedHex, dottedOctal, octalInt, dottedBinary, mappedV6]) expect(v4(f(x))).toBe(x);
    }
  });
  it('names the kind of address (IANA special-purpose registry) and its old class', () => {
    const kinds: [string, string][] = [['10.1.2.3', 'Private'], ['172.31.255.255', 'Private'], ['172.32.0.1', 'Public'], ['192.168.0.1', 'Private'],
      ['127.0.0.53', 'Loopback'], ['169.254.10.1', 'Link-local'], ['224.0.0.251', 'Multicast'], ['239.255.255.250', 'Multicast'], ['240.0.0.1', 'Reserved'],
      ['255.255.255.255', 'Broadcast'], ['0.0.0.0', 'Unspecified'], ['0.1.2.3', 'Reserved'], ['100.64.0.1', 'Shared'], ['192.0.2.1', 'Documentation'],
      ['198.51.100.7', 'Documentation'], ['203.0.113.9', 'Documentation'], ['198.18.0.1', 'Benchmarking'], ['8.8.8.8', 'Public'], ['1.1.1.1', 'Public']];
    for (const [a, k] of kinds) expect([a, v4Kind(v4(a)).kind]).toEqual([a, k]);
    expect(['1.0.0.0', '128.0.0.0', '192.0.0.0', '224.0.0.0', '240.0.0.0', '127.255.255.255'].map((a) => v4Class(v4(a)).cls)).toEqual(['A', 'B', 'C', 'D', 'E', 'A']);
  });
});

describe('IPv4 subnets', () => {
  it('reads prefixes, masks and wildcard masks', () => {
    expect(readV4Net('192.168.1.10/24')).toMatchObject({ address: v4('192.168.1.10'), prefix: 24 });
    expect(readV4Net('192.168.1.10 255.255.255.0')).toMatchObject({ prefix: 24 });
    expect(readV4Net('10.0.0.1/255.0.0.0')).toMatchObject({ prefix: 8 });
    expect(readV4Net('10.0.0.1 netmask 255.255.240.0')).toMatchObject({ prefix: 20 });
    expect(readV4Net('10.0.0.0 / 8')).toMatchObject({ prefix: 8 });
    const wild = readV4Net('10.0.0.0 0.0.0.255');
    expect(wild).toMatchObject({ prefix: 24 });
    expect((wild as { notes: string[] }).notes[0]).toContain('wildcard mask');
    expect(readV4Net('10.0.0.1', 16)).toMatchObject({ prefix: 16 });
    expect(err(readV4Net('10.0.0.1'))).toContain('Add a prefix');
    expect(err(readV4Net('10.0.0.1/33'))).toBe('The prefix /33 is too long: an IPv4 prefix is 0 to 32.');
    expect(err(readV4Net('10.0.0.1 255.0.255.0'))).toContain('255.0.255.0 is not a valid mask');
    expect(err(readV4Net('10.0.0.1/abc'))).toContain('is not a prefix or a mask');
  });
  it('turns every prefix into its mask and back', () => {
    for (let p = 0; p <= 32; p++) expect(prefixOfMask(maskOf(p))).toBe(p);
    expect(dotted(maskOf(20))).toBe('255.255.240.0');
    expect(prefixOfMask(v4('255.255.0.255'))).toBeNull();
  });
  it('works out networks, hosts and broadcasts, with /31 and /32 per RFC 3021', () => {
    const s = subnet(v4('172.16.5.4'), 20);
    expect([dotted(s.network), dotted(s.broadcast!), dotted(s.first), dotted(s.last), s.usable, s.total, dotted(s.mask), dotted(s.wildcard)])
      .toEqual(['172.16.0.0', '172.16.15.255', '172.16.0.1', '172.16.15.254', 4094, 4096, '255.255.240.0', '0.0.15.255']);
    expect(subnet(v4('10.1.2.3'), 8)).toMatchObject({ usable: 16777214, total: 16777216 });
    const p31 = subnet(v4('10.0.0.1'), 31);
    expect([p31.broadcast, dotted(p31.first), dotted(p31.last), p31.usable]).toEqual([null, '10.0.0.0', '10.0.0.1', 2]);
    const p32 = subnet(v4('10.0.0.7'), 32);
    expect([p32.broadcast, dotted(p32.first), dotted(p32.last), p32.usable]).toEqual([null, '10.0.0.7', '10.0.0.7', 1]);
    const all = subnet(v4('1.2.3.4'), 0);
    expect([dotted(all.network), dotted(all.broadcast!), all.usable, all.total]).toEqual(['0.0.0.0', '255.255.255.255', 4294967294, 4294967296]);
    expect(subnet(v4('192.168.1.200'), 30)).toMatchObject({ usable: 2, network: v4('192.168.1.200'), broadcast: v4('192.168.1.203') });
  });
  it('names the reverse DNS zone', () => {
    expect(reverseZoneV4(v4('192.168.1.0'), 24)).toBe('1.168.192.in-addr.arpa');
    expect(reverseZoneV4(v4('10.0.0.0'), 8)).toBe('10.in-addr.arpa');
    expect(reverseZoneV4(v4('172.16.0.0'), 20)).toBe('16 zones: 0.16.172.in-addr.arpa to 15.16.172.in-addr.arpa');
    expect(reverseZoneV4(v4('192.0.2.64'), 26)).toBe('64/26.2.0.192.in-addr.arpa'); // RFC 2317 style
  });
});

describe('IPv6 addresses', () => {
  it('compresses as RFC 5952 says', () => {
    const cases: [string, string][] = [
      ['2001:0db8:0000:0000:0000:ff00:0042:8329', '2001:db8::ff00:42:8329'],
      ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'], // the first of two equal runs (§4.2.3)
      ['2001:0:0:1:0:0:0:1', '2001:0:0:1::1'], // the longest run (§4.2.3)
      ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'], // one zero group is not shortened (§4.2.2)
      ['2001:DB8::1', '2001:db8::1'], // lower case (§4.3)
      ['0:0:0:0:0:0:0:0', '::'], ['0:0:0:0:0:0:0:1', '::1'], ['1:0:0:0:0:0:0:0', '1::'], ['fe80::0001', 'fe80::1'],
      ['::ffff:192.0.2.1', '::ffff:192.0.2.1'], ['::ffff:c000:0201', '::ffff:192.0.2.1'], // mixed notation for mapped (§5)
      ['1:2:3:4:5:6:7::', '1:2:3:4:5:6:7:0'],
    ];
    for (const [a, b] of cases) expect([a, compressV6(v6(a))]).toEqual([a, b]);
    expect(compressV6(v6('::ffff:192.0.2.1'), false)).toBe('::ffff:c000:201');
    expect(expandV6(v6('2001:db8::1'))).toBe('2001:0db8:0000:0000:0000:0000:0000:0001');
  });
  it('reads zones, brackets and IPv4 tails, and explains bad input', () => {
    expect(parseIPv6('fe80::1%eth0')).toMatchObject({ zone: 'eth0' });
    expect(parseIPv6('[2001:db8::1]:443')).toMatchObject({ value: v6('2001:db8::1') });
    expect(v6('::192.0.2.1')).toBe(0xc0000201n);
    expect(err(parseIPv6('2001:db8:::1'))).toContain('Three colons');
    expect(err(parseIPv6('1::2::3'))).toContain('"::" can appear only once');
    expect(err(parseIPv6('1:2:3:4:5:6:7'))).toContain('has 8 groups. This one has 7');
    expect(err(parseIPv6('1:2:3:4:5:6:7:8:9'))).toContain('This one has 9');
    expect(err(parseIPv6('12345::1'))).toContain('more than 4 hex digits');
    expect(err(parseIPv6('2001:db8::g'))).toContain('"g" cannot appear');
    expect(err(parseIPv6(':1::'))).toContain('single colon');
    expect(err(parseIPv6('1.2.3.4::'))).toContain('IPv4 part can only come at the end');
    expect(err(parseIPv6('::ffff:1.2.3.256'))).toContain('not a valid IPv4 ending');
    expect(err(parseIPv6('1:2:3:4:5:6:7:8::'))).toContain('at most 7 other groups');
    expect(err(parseIPv6('fe80::1%'))).toContain('zone');
    expect(err(parseIPv6('🙂'))).toContain('colons');
  });
  it('writes the ip6.arpa name (RFC 3596 example)', () => {
    expect(reverseV6(v6('4321:0:1:2:3:4:567:89ab'))).toBe('b.a.9.8.7.6.5.0.4.0.0.0.3.0.0.0.2.0.0.0.1.0.0.0.0.0.0.0.1.2.3.4.ip6.arpa');
  });
  it('works out prefixes with BigInt', () => {
    const s = subnetV6(v6('2001:db8:85a3::8a2e:370:7334'), 64);
    expect([compressV6(s.network), compressV6(s.last), s.count]).toEqual(['2001:db8:85a3::', '2001:db8:85a3:0:ffff:ffff:ffff:ffff', 1n << 64n]);
    expect(subnetV6(v6('::'), 0).count).toBe(1n << 128n);
    expect(compressV6(subnetV6(v6('2001:db8::'), 30).last)).toBe('2001:dbb:ffff:ffff:ffff:ffff:ffff:ffff');
    expect(readV6Net('2001:db8::1/129')).toEqual({ error: 'The prefix /129 is too long: an IPv6 prefix is 0 to 128.' });
    expect(readV6Net('2001:db8::1 48')).toMatchObject({ prefix: 48 });
  });
  it('names the type and finds addresses inside', () => {
    const kinds: [string, string][] = [['::', 'Unspecified'], ['::1', 'Loopback'], ['::ffff:1.2.3.4', 'IPv4-mapped'], ['64:ff9b::1.2.3.4', 'NAT64'],
      ['2001:db8::1', 'Documentation'], ['3fff::1', 'Documentation'], ['2001::1', 'Teredo'], ['2002:c000:204::1', '6to4'], ['fd12:3456::1', 'Unique local'],
      ['fe80::1', 'Link-local'], ['ff02::1', 'Multicast'], ['2606:4700::1111', 'Global unicast'], ['4000::1', 'Reserved'], ['100::1', 'Discard']];
    for (const [a, k] of kinds) expect([a, v6Kind(v6(a)).kind]).toEqual([a, k]);
    expect(v6Kind(v6('ff02::1')).detail).toContain('link-local');
    // RFC 4380 §4 example: server 65.54.227.120, client 192.0.2.45 port 40000.
    expect(v6Embedded(v6('2001:0000:4136:e378:8000:63bf:3fff:fdd2'))).toEqual([
      ['Teredo server', '65.54.227.120'], ['Teredo client (public IPv4)', '192.0.2.45'], ['Teredo client port', '40000']]);
    expect(v6Embedded(v6('2002:c000:0204::1'))).toEqual([['IPv4 address inside (6to4)', '192.0.2.4']]);
    expect(v6Embedded(v6('fe80::1ac0:4dff:fe12:3456'))).toEqual([['MAC address (from the EUI-64 interface ID)', '18:c0:4d:12:34:56']]);
  });
});

describe('ranges to CIDR blocks', () => {
  const blocks = (a: string, b: string) => {
    const x = readAny(a), y = readAny(b);
    if ('error' in x || 'error' in y) throw new Error('bad');
    return rangeToCidrs(x.value, y.value, x.bits).map((c) => `${x.bits === 32 ? dotted(Number(c.base)) : compressV6(c.base)}/${c.prefix}`);
  };
  it('finds the fewest blocks', () => {
    expect(blocks('10.0.0.5', '10.0.0.20')).toEqual(['10.0.0.5/32', '10.0.0.6/31', '10.0.0.8/29', '10.0.0.16/30', '10.0.0.20/32']);
    expect(blocks('192.168.1.0', '192.168.1.255')).toEqual(['192.168.1.0/24']);
    expect(blocks('0.0.0.0', '255.255.255.255')).toEqual(['0.0.0.0/0']);
    expect(blocks('1.2.3.4', '1.2.3.4')).toEqual(['1.2.3.4/32']);
    expect(blocks('0.0.0.1', '255.255.255.254')).toHaveLength(62); // the worst case for IPv4
    expect(blocks('2001:db8::', '2001:db8::ffff')).toEqual(['2001:db8::/112']);
    expect(blocks('::', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')).toEqual(['::/0']);
    expect(blocks('::1', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:fffe')).toHaveLength(254);
  });
  it('covers exactly the range, with aligned blocks that cannot be merged', () => {
    let seed = 7;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed; };
    for (let i = 0; i < 300; i++) {
      const a = BigInt(rand() % 5000), b = a + BigInt(rand() % 3000);
      const out = rangeToCidrs(a, b, 32);
      let next = a;
      for (const c of out) {
        const size = 1n << BigInt(32 - c.prefix);
        expect(c.base).toBe(next);
        expect(c.base % size).toBe(0n);
        next += size;
      }
      expect(next - 1n).toBe(b);
      // Two neighbours of the same size that form an aligned pair would have been one block.
      for (let k = 1; k < out.length; k++) {
        const [p, q] = [out[k - 1], out[k]];
        if (p.prefix === q.prefix) expect(p.base % (1n << BigInt(33 - p.prefix))).not.toBe(0n);
      }
    }
  });
});

describe('small number helpers', () => {
  it('writes counts that fit their boxes', () => {
    expect(countStat(254)).toBe('254');
    expect(countStat(16777214)).toBe('16.8 million');
    expect(countStat(4294967294)).toBe('4.29 billion');
    expect(bigCount(65536n)).toBe('65,536');
    expect(bigCount(1n << 64n)).toBe('2⁶⁴');
    expect(bigCount((1n << 70n) + 5n)).toBe('≈ 1.18 × 10²¹');
    expect(fitsBox('Private')).toBe(true);
    expect(fitsBox('Documentation')).toBe(false);
    expect(fitsBox('16.8 million')).toBe(true);
  });
  it('reads lines with a cap, combines messages and quotes paths', () => {
    expect(readLines('a\n\n b \r\nc', 2)).toEqual({ lines: ['a', 'b'], more: 1, long: 0 });
    expect(readLines(`x\n${'y'.repeat(LINE_CAP + 5)}`)).toEqual({ lines: ['x', 'y'.repeat(LINE_CAP)], more: 0, long: 1 });
    expect(combine()).toBeUndefined();
    expect(combine({ tone: 'info', title: 'A', text: 'x.' }, { tone: 'warning', title: 'B', text: 'y.' }, { tone: 'info', title: 'Note', text: 'z.' }))
      .toEqual({ tone: 'warning', title: 'A', text: 'x. B. y. z.' });
    expect(shellQuote('script.sh')).toBe('script.sh');
    expect(shellQuote("it's here.txt")).toBe(`'it'\\''s here.txt'`);
    expect(fromNow(Date.UTC(2026, 0, 1, 3), Date.UTC(2026, 0, 1))).toBe('in 3 hours');
    expect(fromNow(Date.UTC(2026, 0, 2), Date.UTC(2026, 0, 1))).toBe('in 24 hours');
    expect(fromNow(Date.UTC(2026, 0, 3), Date.UTC(2026, 0, 1))).toBe('in 2 days');
  });
});

describe('chmod', () => {
  it('reads octal, ls -l and symbolic modes', () => {
    const m = (s: string) => { const r = readMode(s); if ('error' in r) throw new Error(r.error); return r.mode; };
    expect([m('755'), m('0644'), m('4755'), m('1777'), m('rwxr-xr-x'), m('-rw-r--r--'), m('drwxrwxrwt'), m('rwsr-sr-x'), m('rwSr--r--')])
      .toEqual([0o755, 0o644, 0o4755, 0o1777, 0o755, 0o644, 0o1777, 0o6755, 0o4644]);
    expect([m('u=rwx,g=rx,o='), m('a=r'), m('u=rw,go=r'), m('a+x'), m('u+s,g+s'), m('o+t'), m('u=rwx,g=u,o=')]).toEqual([0o750, 0o444, 0o644, 0o111, 0o6000, 0o1000, 0o770]);
    expect(readMode('a+x')).toMatchObject({ relative: true });
    expect(readMode('a-x', 0o755)).toMatchObject({ mode: 0o644 });
    expect(readMode('go-w', 0o777)).toMatchObject({ mode: 0o755 });
  });
  it('explains mistakes', () => {
    expect(err(readMode('789'))).toBe('"789" is not octal: each digit must be from 0 to 7.');
    expect(err(readMode('77777'))).toContain('too many digits');
    expect(err(readMode('rwxrwxrw'))).toContain('chmod clause');
    expect(err(readMode('rwxzwxrwx'))).toContain('chmod clause');
    expect(err(readMode('u*x'))).toContain('not a chmod clause');
    expect(err(readMode(''))).toContain('Enter a mode');
  });
  it('writes every form, and every one of the 4,096 modes reads back', () => {
    expect([toSymbolic(0o755), toSymbolic(0o4755), toSymbolic(0o2644), toSymbolic(0o1777), toSymbolic(0o1776), toSymbolic(0)]).toEqual(['rwxr-xr-x', 'rwsr-xr-x', 'rw-r-Sr--', 'rwxrwxrwt', 'rwxrwxrwT', '---------']);
    expect([toOctal(0o755), toOctal(0o4755), toOctal(0o44), toOctal(0)]).toEqual(['755', '4755', '044', '000']);
    expect(toChmodSymbolic(0o4750)).toBe('u=rwxs,g=rx,o=');
    for (let mode = 0; mode < 0o10000; mode++) {
      expect(readMode(toOctal(mode))).toMatchObject({ mode });
      expect(readMode(toSymbolic(mode))).toMatchObject({ mode });
      expect(readMode(toChmodSymbolic(mode))).toMatchObject({ mode });
      expect(modeOf(bitsOf(mode))).toBe(mode);
    }
  });
});

describe('cron', () => {
  const from = new Date(Date.UTC(2026, 11, 9, 22, 25, 17)); // a Wednesday
  const runs = (e: string, n = 5) => nextRuns(parseCron(e), from, n, true).map((d) => d.toISOString().slice(0, 19).replace('T', ' '));
  const fail = (e: string) => { try { parseCron(e); } catch (x) { expect(x).toBeInstanceOf(CronError); return (x as Error).message; } return ''; };
  it('finds the next run times in UTC', () => {
    expect(runs('*/15 9-17 * * 1-5', 3)).toEqual(['2026-12-10 09:00:00', '2026-12-10 09:15:00', '2026-12-10 09:30:00']);
    expect(runs('0 0 * * *', 2)).toEqual(['2026-12-10 00:00:00', '2026-12-11 00:00:00']);
    expect(runs('* * * * *', 2)).toEqual(['2026-12-09 22:26:00', '2026-12-09 22:27:00']);
    expect(runs('*/20 * * * * *', 3)).toEqual(['2026-12-09 22:25:20', '2026-12-09 22:25:40', '2026-12-09 22:26:00']);
    expect(runs('@yearly', 2)).toEqual(['2027-01-01 00:00:00', '2028-01-01 00:00:00']);
    expect(runs('0 12 29 2 *', 2)).toEqual(['2028-02-29 12:00:00', '2032-02-29 12:00:00']);
    expect(runs('30 4 1,15 * *', 3)).toEqual(['2026-12-15 04:30:00', '2027-01-01 04:30:00', '2027-01-15 04:30:00']);
    expect(runs('0 9 * * 7', 1)).toEqual(['2026-12-13 09:00:00']); // 7 is Sunday too
    expect(runs('0 9 * * FRI-SUN', 3)).toEqual(['2026-12-11 09:00:00', '2026-12-12 09:00:00', '2026-12-13 09:00:00']);
  });
  it('follows Vixie cron for the two day fields', () => {
    // Both set: either one matches (the 1st, or any Monday).
    expect(runs('0 0 1 * 1', 5)).toEqual(['2026-12-14 00:00:00', '2026-12-21 00:00:00', '2026-12-28 00:00:00', '2027-01-01 00:00:00', '2027-01-04 00:00:00']);
    // One starts with *: both must match (odd days that are Mondays).
    expect(runs('0 0 */2 * 1', 3)).toEqual(['2026-12-21 00:00:00', '2027-01-11 00:00:00', '2027-01-25 00:00:00']);
  });
  it('describes schedules in plain English', () => {
    const d = (e: string) => describeCron(parseCron(e)).text;
    expect(d('*/15 9-17 * * 1-5')).toBe('Every 15 minutes, from 09:00 to 17:59, Monday to Friday.');
    expect(d('0 9 * * *')).toBe('At 09:00, every day.');
    expect(d('0 9,17 * * *')).toBe('At 09:00 and 17:00, every day.');
    expect(d('5 * * * *')).toBe('At 5 minutes past every hour.');
    expect(d('0 */2 * * *')).toBe('On the hour, every 2 hours.');
    expect(d('* * * * *')).toBe('Every minute.');
    expect(d('*/5 * * * * *')).toBe('Every 5 seconds.');
    expect(d('0 0 1 1 *')).toBe('At 00:00, on day 1 of the month, in January.');
    expect(d('15 10 * JAN,JUL SAT,SUN')).toBe('At 10:15, on Saturday and Sunday, in January and July.');
    expect(d('@weekly')).toBe('At 00:00, on Sunday.');
    expect(describeCron(parseCron('0 0 1 * 1'))).toEqual({ text: 'At 00:00, on day 1 of the month and on Monday.', note: expect.stringContaining('either one') });
    expect(timesPerDay(parseCron('*/15 9-17 * * 1-5'))).toBe(36);
  });
  it('reads crontab lines and shortcuts', () => {
    expect(parseCron('5 4 * * sun /usr/bin/backup --full')).toMatchObject({ command: '/usr/bin/backup --full', seconds: false });
    expect(parseCron('@daily /bin/x')).toMatchObject({ macro: '@daily', command: '/bin/x' });
    expect(parseCron('0 30 4 * * *')).toMatchObject({ seconds: true });
    expect(parseCron('0 0 ? * MON').fields.dom.star).toBe(true);
    expect(parseCron('*/75 * * * *').notes[0]).toContain('only 0 is used');
  });
  it('says exactly what is wrong', () => {
    expect(fail('60 * * * *')).toBe('In the minute field, 60 is out of range: use 0 to 59.');
    expect(fail('0 24 * * *')).toBe('In the hour field, 24 is out of range: use 0 to 23.');
    expect(fail('0 0 0 * *')).toBe('In the day of month field, 0 is out of range: use 1 to 31.');
    expect(fail('0 0 * 13 *')).toBe('In the month field, 13 is out of range: use 1 to 12 (1 is January).');
    expect(fail('0 0 * * 8')).toBe('In the day of week field, 8 is out of range: use 0 to 7 (0 and 7 are both Sunday).');
    expect(fail('* * * *')).toContain('This one has 4');
    expect(fail('*/0 * * * *')).toContain('a step of 0 is not allowed');
    expect(fail('0 22-2 * * *')).toContain('Split it in two: 22-23,0-2');
    expect(fail('1,,2 * * * *')).toContain('empty value');
    expect(fail('0 0 L * *')).toContain('standard cron does not support them');
    expect(fail('0 0 * * 5#2')).toContain('Quartz');
    expect(fail('0 0 * * MONDAY')).toContain('is not a number or a day name');
    expect(fail('? * * * *')).toContain('"?" is not allowed');
    expect(fail('@reboot')).toContain('no schedule');
    expect(fail('@every 5m')).toContain('not standard cron');
    expect(fail('CRON_TZ=UTC 0 9 * * *')).toContain('sets a variable');
    expect(fail('')).toContain('Enter a cron expression');
    expect(fail('🙂 * * * *')).toContain('is not a number');
  });
  it('knows a schedule that never runs', () => {
    const c = parseCron('0 0 31 4 *');
    expect(nextRuns(c, from, 1, true)).toEqual([]);
    expect(impossibleDays(c)).toBe('There is no day 31 in April.');
    expect(impossibleDays(parseCron('0 0 30,31 2 *'))).toBe('There is no day 30 or 31 in February.');
  });
});

describe('SemVer', () => {
  it('orders versions as SemVer 2.0.0 §11 shows', () => {
    const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '2.0.0', '2.1.0', '2.1.1'];
    for (let i = 1; i < chain.length; i++) expect([chain[i - 1], compareSemVer(SV(chain[i - 1]), SV(chain[i]))]).toEqual([chain[i - 1], -1]);
    expect(compareSemVer(SV('1.0.0+a'), SV('1.0.0+b'))).toBe(0);
    expect(compareSemVer(SV('99999999999999999999.0.0'), SV('99999999999999999998.0.0'))).toBe(1); // no size limit
    expect(explainOrder(SV('1.0.0-alpha.1'), SV('1.0.0-alpha.beta'))).toContain('a number (1) always comes before text (beta)');
    expect(explainOrder(SV('1.0.0-beta.2'), SV('1.0.0-beta.11'))).toContain('compared as numbers');
    expect(explainOrder(SV('1.0.0-alpha'), SV('1.0.0-alpha.1'))).toContain('more parts comes later');
  });
  it('validates against SemVer 2.0.0 with exact reasons', () => {
    expect(parseSemVer('1.0.0-alpha+001')).toMatchObject({ ok: true, v: { pre: ['alpha'], build: ['001'] } });
    expect(parseSemVer('1.0.0+20130313144700')).toMatchObject({ ok: true });
    expect(parseSemVer('1.0.0-x.7.z.92')).toMatchObject({ ok: true, v: { pre: ['x', '7', 'z', '92'] } });
    expect(parseSemVer('v1.2.3')).toMatchObject({ ok: true, notes: [expect.stringContaining('leading "v"')] });
    const bad: [string, string][] = [
      ['1.2', 'try 1.2.0'], ['1.2.3.4', 'has 4'], ['01.2.3', 'leading zero'], ['1.02.3', 'minor number "02"'], ['1.2.3-01', 'leading zero'],
      ['1.2.3-', 'nothing after the "-"'], ['1.2.3+', 'nothing after the "+"'], ['1.2.3-a..b', 'empty part'], ['1.2.3-a_b', 'not allowed'],
      ['1.2.x', 'not a whole number'], ['1.2.3 beta', 'spaces'], ['', 'Enter a version'], ['😀.1.2', 'not a whole number'], ['1..3', 'minor number is missing'],
    ];
    for (const [s, why] of bad) {
      const p = parseSemVer(s);
      expect([s, p.ok]).toEqual([s, false]);
      if (!p.ok) expect([s, p.error]).toEqual([s, expect.stringContaining(why)]);
    }
  });
  it('bumps like npm version (semver.inc test cases)', () => {
    const cases: [string, string, string, string?][] = [
      ['1.2.3', 'major', '2.0.0'], ['1.2.3', 'minor', '1.3.0'], ['1.2.3', 'patch', '1.2.4'], ['1.2.3-tag', 'major', '2.0.0'], ['1.2.0-0', 'patch', '1.2.0'],
      ['1.2.3-4', 'major', '2.0.0'], ['1.2.3-4', 'minor', '1.3.0'], ['1.2.3-4', 'patch', '1.2.3'], ['1.2.4', 'prerelease', '1.2.5-0'],
      ['1.2.3-0', 'prerelease', '1.2.3-1'], ['1.2.3-alpha.0', 'prerelease', '1.2.3-alpha.1'], ['1.2.3-alpha.0.beta', 'prerelease', '1.2.3-alpha.1.beta'],
      ['1.2.3-alpha.10.0.beta', 'prerelease', '1.2.3-alpha.10.1.beta'], ['1.2.3-alpha.9.beta', 'prerelease', '1.2.3-alpha.10.beta'],
      ['1.2.0', 'prepatch', '1.2.1-0'], ['1.2.0-1', 'prepatch', '1.2.1-0'], ['1.2.0', 'preminor', '1.3.0-0'], ['1.2.3-1', 'preminor', '1.3.0-0'],
      ['1.2.0', 'premajor', '2.0.0-0'], ['1.2.3-1', 'premajor', '2.0.0-0'], ['1.2.0-1', 'minor', '1.2.0'], ['1.0.0-1', 'major', '1.0.0'],
      ['1.2.4', 'prerelease', '1.2.5-dev.0', 'dev'], ['1.2.3-0', 'prerelease', '1.2.3-dev.0', 'dev'], ['1.2.3-alpha.0', 'prerelease', '1.2.3-alpha.1', 'alpha'],
      ['1.2.3-alpha.0.beta', 'prerelease', '1.2.3-dev.0', 'dev'], ['1.2.3-alpha.10.beta.0', 'prerelease', '1.2.3-alpha.10.beta.1', 'alpha'],
      ['1.2.0', 'premajor', '2.0.0-dev.0', 'dev'], ['1.2.3-dev.bar', 'prerelease', '1.2.3-dev.0', 'dev'], ['1.2.3+build.5', 'patch', '1.2.4'],
    ];
    for (const [v, k, out, id] of cases) expect([v, k, id, formatSemVer(bump(SV(v), k as never, id))]).toEqual([v, k, id, out]);
    expect(BUMPS).toHaveLength(7);
  });
  it('expands npm ranges into comparators', () => {
    const r = (s: string) => rangeText(parseRange(s));
    const cases: [string, string][] = [
      ['^1.2.3', '>=1.2.3 <2.0.0-0'], ['^0.2.3', '>=0.2.3 <0.3.0-0'], ['^0.0.3', '>=0.0.3 <0.0.4-0'], ['^1.2.x', '>=1.2.0 <2.0.0-0'], ['^0.0.x', '>=0.0.0 <0.1.0-0'],
      ['^0.x', '>=0.0.0 <1.0.0-0'], ['~1.2.3', '>=1.2.3 <1.3.0-0'], ['~1.2', '>=1.2.0 <1.3.0-0'], ['~1', '>=1.0.0 <2.0.0-0'], ['~1.2.3-beta.2', '>=1.2.3-beta.2 <1.3.0-0'],
      ['1.2.3 - 2.3.4', '>=1.2.3 <=2.3.4'], ['1.2 - 2.3.4', '>=1.2.0 <=2.3.4'], ['1.2.3 - 2.3', '>=1.2.3 <2.4.0-0'], ['1.2.3 - 2', '>=1.2.3 <3.0.0-0'],
      ['*', '*'], ['', '*'], ['1.x', '>=1.0.0 <2.0.0-0'], ['>1.2', '>=1.3.0'], ['<=1.2', '<1.3.0-0'], ['<1', '<1.0.0-0'], ['>= 1.2.3 < 2', '>=1.2.3 <2.0.0-0'],
      ['=1.2.3', '1.2.3'], ['^1.2.0 || ~2.0.1', '>=1.2.0 <2.0.0-0 || >=2.0.1 <2.1.0-0'],
    ];
    for (const [a, b] of cases) expect([a, r(a)]).toEqual([a, b]);
    expect(() => parseRange('>=')).toThrow('no version');
    expect(() => parseRange('>=a.b')).toThrow('not a version');
    expect(() => parseRange('>>1.2.3')).toThrow('two operators');
  });
  it('tests versions against ranges, with npm\'s pre-release rule', () => {
    const ok = (v: string, range: string) => satisfies(SV(v), parseRange(range));
    expect([ok('1.2.3', '^1.2.3'), ok('1.9.9', '^1.2.3'), ok('2.0.0', '^1.2.3'), ok('0.2.9', '^0.2.3'), ok('0.3.0', '^0.2.3')]).toEqual([true, true, false, true, false]);
    expect([ok('1.2.3-alpha.7', '>1.2.3-alpha.3'), ok('3.4.5-alpha.9', '>1.2.3-alpha.3'), ok('3.4.5', '>1.2.3-alpha.3')]).toEqual([true, false, true]);
    expect([ok('1.5.0-beta', '^1.2.3'), ok('2.0.0-rc.1', '^2.0.0-rc.0')]).toEqual([false, true]);
    expect(blockedPrerelease(SV('1.5.0-beta'), parseRange('^1.2.3'))).toBe(true);
    expect([ok('2.4.0', '1.x || >=2.5.0 || 5.0.0 - 7.2.3'), ok('2.5.0', '1.x || >=2.5.0 || 5.0.0 - 7.2.3'), ok('1.9.0', '1.x || >=2.5.0 || 5.0.0 - 7.2.3')]).toEqual([false, true, true]);
  });
});

describe('user agents', () => {
  const cases: [string, Partial<ReturnType<typeof parseUA>>][] = [
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', { browser: 'Chrome', version: '131.0.0.0', engine: 'Blink', os: 'Windows', osVersion: '10 or 11', device: 'Desktop' }],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86', { browser: 'Microsoft Edge', version: '131.0.2903.86', engine: 'Blink' }],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0', { browser: 'Firefox', engine: 'Gecko', engineVersion: '133.0', os: 'macOS', osVersion: '10.15', device: 'Desktop' }],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', { browser: 'Safari', version: '18.1', engine: 'WebKit', os: 'macOS', osVersion: '10.15.7' }],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', { browser: 'Safari', os: 'iOS', osVersion: '17.5', device: 'Mobile', model: 'iPhone' }],
    ['Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1', { browser: 'Chrome', engine: 'WebKit', os: 'iPadOS', osVersion: '16.6', device: 'Tablet' }],
    ['Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36', { browser: 'Android WebView', os: 'Android', osVersion: '13', device: 'Mobile', model: 'SM-G991B' }],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', { browser: 'Chrome', model: 'Pixel 8', device: 'Mobile' }],
    ['Mozilla/5.0 (Linux; Android 12; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', { device: 'Tablet', model: 'SM-X200' }],
    ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36', { browser: 'Samsung Internet', version: '25.0' }],
    ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36', { browser: 'Headless Chrome', engine: 'Blink', os: 'Linux' }],
    ['Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', { os: 'Linux (Ubuntu)', engine: 'Gecko' }],
    ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', { os: 'ChromeOS', osVersion: '14541.0.0' }],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0', { browser: 'Opera', version: '115.0.0.0' }],
    ['Mozilla/5.0 (Windows NT 6.1; Trident/7.0; rv:11.0) like Gecko', { browser: 'Internet Explorer', version: '11.0', engine: 'Trident', osVersion: '7' }],
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', { bot: 'Googlebot', device: 'Bot' }],
    ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)', { device: 'Bot' }],
    ['curl/8.5.0', { browser: 'curl', version: '8.5.0', device: 'Unknown' }],
    ['Mozilla/5.0 (PlayStation 5 3.11) AppleWebKit/605.1.15 (KHTML, like Gecko)', { device: 'Console', os: 'PlayStation' }],
    ['Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233) AppleWebKit/537.36 (KHTML, like Gecko) Silk/112.3.1 like Chrome/112.0.5615.213 Safari/537.36', { device: 'TV' }],
  ];
  it('reads browser, engine, system and device', () => {
    for (const [ua, want] of cases) expect([ua, parseUA(ua)]).toEqual([ua, expect.objectContaining(want)]);
  });
  it('says when parts are frozen or ambiguous', () => {
    expect(parseUA(cases[0][0]).notes.join(' ')).toContain('cannot tell Windows 10 and 11 apart');
    expect(parseUA('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36').notes.join(' ')).toContain('Android 10; K');
    expect(parseUA(cases[3][0]).notes.join(' ')).toContain('could also be an iPad');
    expect(parseUA('')).toMatchObject({ browser: '', device: 'Unknown' });
    expect(parseUA('💥'.repeat(100000)).device).toBe('Unknown');
  });
});

describe('MIME types', () => {
  it('has a table of about 200 types with clean data', () => {
    expect(MIME_TABLE.length).toBeGreaterThanOrEqual(200);
    for (const r of MIME_TABLE) {
      expect(r.type).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/i);
      for (const e of r.exts) expect(e).toMatch(/^[a-z0-9]+$/);
    }
  });
  it('looks up both ways, with partial matches', () => {
    expect(lookupMime('png').exact.map((h) => h.row.type)).toEqual(['image/png']);
    expect(lookupMime('.JPEG').exact.map((h) => h.row.type)).toEqual(['image/jpeg']);
    expect(lookupMime('image/svg+xml').exact[0].row.exts).toEqual(['svg', 'svgz']);
    expect(lookupMime('application/json; charset=utf-8').exact[0].row.exts).toContain('json');
    expect(lookupMime('ts').exact.map((h) => h.row.type)).toEqual(['text/x-typescript', 'video/mp2t']);
    expect(lookupMime('ts').partial.map((h) => h.ext)).toContain('tsv');
    expect(lookupMime('ts').partial.map((h) => h.row.type)).not.toContain('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(lookupMime('font').partial.map((h) => h.row.type)).toEqual(expect.arrayContaining(['font/woff2', 'font/ttf']));
    expect(lookupMime('image/').partial.length).toBeGreaterThan(20);
    expect(lookupMime('zzz')).toMatchObject({ exact: [], partial: [] });
  });
  it('reads extensions from file names', () => {
    expect(['report.tar.gz', 'C:\\x\\Data.JSON', '*.png', '.bashrc', 'photo', 'types.d.ts'].map(extOf)).toEqual(['tar.gz', 'json', 'png', 'bashrc', 'photo', 'd.ts']);
    expect(typeForName('archive.tar.gz')?.row.type).toBe('application/gzip');
    expect(typeForName('noext')).toBeNull();
  });
});

describe('GitHub links', () => {
  const p = (s: string) => parseGitHub(s) as GhParts;
  it('reads every kind of link', () => {
    expect(p('https://github.com/octocat/Hello-World')).toMatchObject({ kind: 'repo', owner: 'octocat', repo: 'Hello-World' });
    expect(p('github.com/octocat/Hello-World.git')).toMatchObject({ kind: 'repo', repo: 'Hello-World' });
    expect(p('git@github.com:octocat/Hello-World.git')).toMatchObject({ kind: 'repo', owner: 'octocat', repo: 'Hello-World' });
    expect(p('ssh://git@github.com/octocat/Hello-World.git')).toMatchObject({ kind: 'repo' });
    expect(p('git+https://github.com/octocat/Hello-World.git')).toMatchObject({ kind: 'repo' });
    expect(p('octocat/Hello-World')).toMatchObject({ kind: 'repo', owner: 'octocat' });
    expect(p('github:octocat/Hello-World#v1.0')).toMatchObject({ kind: 'repo', ref: 'v1.0' });
    expect(p('https://github.com/octocat/Hello-World/blob/main/src/app.ts#L10-L20')).toMatchObject({ kind: 'file', ref: 'main', path: 'src/app.ts', lines: '10-20' });
    expect(p('https://github.com/octocat/Hello-World/blob/main/README.md#L5')).toMatchObject({ lines: '5' });
    expect(p('https://github.com/octocat/Hello-World/tree/dev/docs')).toMatchObject({ kind: 'folder', ref: 'dev', path: 'docs' });
    expect(p('https://github.com/octocat/Hello-World/tree/dev')).toMatchObject({ kind: 'folder', ref: 'dev', path: undefined });
    expect(p('https://raw.githubusercontent.com/octocat/Hello-World/main/a/b.txt')).toMatchObject({ kind: 'raw', ref: 'main', path: 'a/b.txt' });
    expect(p('https://raw.githubusercontent.com/octocat/Hello-World/refs/heads/main/b.txt')).toMatchObject({ ref: 'main', path: 'b.txt' });
    expect(p('https://github.com/octocat/Hello-World/raw/refs/heads/main/b.txt')).toMatchObject({ kind: 'raw', ref: 'main', path: 'b.txt' });
    expect(p('https://github.com/octocat/Hello-World/commit/7fd1a60b01f91b314f59955a4e4d4e80d8edf11d')).toMatchObject({ kind: 'commit', sha: '7fd1a60b01f91b314f59955a4e4d4e80d8edf11d' });
    expect(p('https://github.com/octocat/Hello-World/pull/42/files')).toMatchObject({ kind: 'pull', number: '42' });
    expect(p('https://github.com/octocat/Hello-World/issues/7')).toMatchObject({ kind: 'issue', number: '7' });
    expect(p('https://github.com/octocat/Hello-World/releases/tag/v1.0.0')).toMatchObject({ kind: 'release', tag: 'v1.0.0' });
    expect(p('https://github.com/octocat/Hello-World/releases/download/v1.0/app.zip')).toMatchObject({ kind: 'asset', tag: 'v1.0', asset: 'app.zip' });
    expect(p('https://github.com/octocat/Hello-World/releases/latest')).toMatchObject({ kind: 'release', tag: 'latest' });
    expect(p('https://github.com/octocat/Hello-World/archive/refs/heads/main.zip')).toMatchObject({ kind: 'archive', ref: 'main' });
    expect(p('https://github.com/octocat/Hello-World/compare/v1.0...v2.0')).toMatchObject({ kind: 'compare', base: 'v1.0', head: 'v2.0' });
    expect(p('https://github.com/octocat/Hello-World/actions')).toMatchObject({ kind: 'section', section: 'actions' });
    expect(p('https://gist.github.com/octocat/6cad326836d38bd3a7ae')).toMatchObject({ kind: 'gist', owner: 'octocat', gist: '6cad326836d38bd3a7ae' });
    expect(p('https://gist.githubusercontent.com/octocat/6cad326836d38bd3a7ae/raw/abc123/hello.py')).toMatchObject({ kind: 'gist', file: 'hello.py', sha: 'abc123' });
    expect(p('https://github.com/octocat')).toMatchObject({ kind: 'user', owner: 'octocat' });
    expect(p('https://api.github.com/repos/octocat/Hello-World/pulls/3')).toMatchObject({ kind: 'pull', number: '3' });
    expect(p('https://octocat.github.io/Spoon-Knife/')).toMatchObject({ kind: 'repo', owner: 'octocat', repo: 'Spoon-Knife' });
    expect(p('https://github.com/octocat/Hello-World/blob/feature/x/src/a.ts').notes[0]).toContain('guess');
  });
  it('builds raw, clone, archive and API links', () => {
    const links = Object.fromEntries(githubLinks(p('https://github.com/octocat/Hello-World/blob/main/src/app.ts#L10-L20')));
    expect(links['Raw file']).toBe('https://raw.githubusercontent.com/octocat/Hello-World/main/src/app.ts');
    expect(links['File on GitHub']).toBe('https://github.com/octocat/Hello-World/blob/main/src/app.ts#L10-L20');
    expect(links['Clone (HTTPS)']).toBe('https://github.com/octocat/Hello-World.git');
    expect(links['Clone (SSH)']).toBe('git@github.com:octocat/Hello-World.git');
    expect(links['Download ZIP']).toBe('https://github.com/octocat/Hello-World/archive/main.zip');
    expect(links['API (contents)']).toBe('https://api.github.com/repos/octocat/Hello-World/contents/src/app.ts?ref=main');
    const repo = Object.fromEntries(githubLinks(p('octocat/Hello-World')));
    expect(repo['Download ZIP (default branch)']).toBe('https://github.com/octocat/Hello-World/archive/HEAD.zip');
    expect(repo.API).toBe('https://api.github.com/repos/octocat/Hello-World');
    const pr = Object.fromEntries(githubLinks(p('https://github.com/octocat/Hello-World/pull/42')));
    expect(pr.Patch).toBe('https://github.com/octocat/Hello-World/pull/42.patch');
    expect(pr['Check out with Git']).toBe('git fetch origin pull/42/head:pr-42');
    const spaced = Object.fromEntries(githubLinks(p('https://github.com/o/r/blob/main/my%20file.md')));
    expect(spaced['Raw file']).toBe('https://raw.githubusercontent.com/o/r/main/my%20file.md');
  });
  it('explains links it cannot read', () => {
    expect(err(parseGitHub('https://gitlab.com/a/b'))).toContain('not a GitHub address');
    expect(err(parseGitHub('https://github.com/'))).toContain('home page');
    expect(err(parseGitHub('https://github.com/settings/profile'))).toContain('GitHub page');
    expect(err(parseGitHub('https://github.com/a_b/x'))).toContain('cannot be a GitHub user');
    expect(p('https://github.com/-old-/x').notes[0]).toContain('naming rules');
    expect(err(parseGitHub('https://github.com/a/b%20c'))).toContain('cannot be a repository name');
    expect(err(parseGitHub('https://github.com/a/b/commit/zzz'))).toContain('hash');
    expect(err(parseGitHub('not a url 🙂'))).toContain('not a URL');
    expect(err(parseGitHub(''))).toContain('Enter a GitHub URL');
  });
});

describe('keyboard layout', () => {
  it('has the 104 keys of a US keyboard, each once, with no overlaps', () => {
    expect(ALL_CODES.size).toBe(104);
    expect(LAYOUT.flatMap((b) => b.keys).length).toBe(104);
    for (const b of LAYOUT) {
      const cells = new Set<string>();
      for (const k of b.keys) {
        expect(k.x + k.w).toBeLessThanOrEqual(b.cols);
        for (let x = k.x; x < k.x + k.w; x++) for (let y = k.y; y < k.y + k.h; y++) {
          expect(cells.has(`${x},${y}`), `${k.code} overlaps`).toBe(false);
          cells.add(`${x},${y}`);
        }
      }
    }
    // Every main row is exactly 15 keys wide.
    const main = LAYOUT[0];
    for (let y = 0; y < 6; y++) expect(Math.max(...main.keys.filter((k) => k.y === y).map((k) => k.x + k.w))).toBe(60);
    expect([keyName(' '), keyName('Dead'), keyName('a'), locationName(3), locationName(1)]).toEqual(['Space', 'Dead (accent key)', 'a', 'Number pad', 'Left']);
  });
});

describe('dev-network engines end to end', () => {
  it('give nothing for an empty box and never throw on odd input', async () => {
    for (const slug of ['ip-address-converter', 'ipv6-calculator', 'cron-expression-helper', 'semver-parser', 'mime-type-lookup', 'github-url-parser']) {
      expect(await run(slug, '   \n  ')).toEqual({});
      const odd = await run(slug, '🙂 ünïcödé \u0000 <script>');
      expect([slug, ['danger', 'warning'].includes(odd.message?.tone ?? '')]).toEqual([slug, true]);
    }
    for (const [slug, o] of [['subnet-calculator', { ip: '' }], ['subnet-splitter', { net: '' }], ['ip-range-to-cidr', { start: '' }], ['semver-calculator', { a: '' }]] as const) {
      expect(await run(slug, '', o)).toEqual({});
    }
  });
  it('IP Address Converter: one address or a table', async () => {
    const r = await run('ip-address-converter', '192.168.1.10');
    expect([stat(r, 'Public address'), stat(r, 'Kind'), stat(r, 'Class'), row(r, 'Integer'), row(r, 'Hex'), row(r, 'Reverse DNS name')])
      .toEqual(['No', 'Private', 'C', '3232235786', '0xC0A8010A', '10.1.168.192.in-addr.arpa']);
    expect(stat(await run('ip-address-converter', '8.8.8.8'), 'Public address')).toBe('Yes');
    expect((await run('ip-address-converter', '999.1.1.1')).message).toMatchObject({ tone: 'danger', title: 'This is not an IPv4 address' });
    const t = await run('ip-address-converter', '1.2.3.4\nnope\n10.0.0.1');
    expect(t.outputName).toBe('ip-addresses.tsv');
    expect(t.output!.split('\n')[2]).toContain('Not an IPv4 address');
    expect(stat(t, 'Valid')).toBe('2');
  });
  it('lists at most 10,000 lines of a 5 MB paste, quickly', async () => {
    const big = Array.from({ length: 400_000 }, (_, i) => `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`).join('\n');
    expect(big.length).toBeGreaterThan(4_500_000);
    const t0 = performance.now();
    const r = await run('ip-address-converter', big);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(r.output!.split('\n')).toHaveLength(10_001);
    expect(stat(r, 'Addresses')).toBe('400,000');
    expect(r.message?.title).toBe('Only the first 10,000 addresses are listed');
    const ua = await run('user-agent-parser', `${'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0\n'.repeat(120_000)}`);
    expect(ua.output!.split('\n')).toHaveLength(10_001);
  });
  it('Subnet Calculator, Subnet Splitter and IP Range to CIDR', async () => {
    const s = await run('subnet-calculator', '', { ip: '192.168.1.10', prefix: '26' });
    expect([row(s, 'Network address'), row(s, 'Broadcast address'), stat(s, 'Usable hosts'), stat(s, 'Prefix')]).toEqual(['192.168.1.0', '192.168.1.63', '62', '/26']);
    expect(row(await run('subnet-calculator', '', { ip: '10.0.0.1/31' }), 'Broadcast address')).toContain('RFC 3021');
    expect((await run('subnet-calculator', '', { ip: '192.168.1.255/24' })).message?.title).toBe('This is the broadcast address');
    const sp = await run('subnet-splitter', '', { count: 6 });
    expect(sp.message?.title).toBe('Split into 8 subnets');
    expect(sp.output!.split('\n')[8]).toBe('8\t192.168.0.224/27\t192.168.0.225\t192.168.0.254\t192.168.0.255\t30');
    const big = await run('subnet-splitter', '', { net: '10.0.0.0/8', by: 'prefix', newPrefix: '30' });
    expect([stat(big, 'Subnets'), big.output!.split('\n').length]).toEqual(['4,194,304', 10_001]);
    expect((await run('subnet-splitter', '', { net: '10.0.0.0/24', by: 'prefix', newPrefix: '16' })).message?.title).toBe('Pick a longer prefix');
    const list = await run('subnet-splitter', '', { show: 'list' });
    expect(list.output).toBe('192.168.0.0/26\n192.168.0.64/26\n192.168.0.128/26\n192.168.0.192/26');
    const rg = await run('ip-range-to-cidr', '');
    expect(rg.output!.split('\n')).toEqual(['192.168.1.10/31', '192.168.1.12/30', '192.168.1.16/28', '192.168.1.32/27', '192.168.1.64/26', '192.168.1.128/26', '192.168.1.192/29', '192.168.1.200/32']);
    expect((await run('ip-range-to-cidr', '', { start: '10.0.0.1', end: '::1' })).message?.title).toBe('Use two addresses of the same kind');
    expect((await run('ip-range-to-cidr', '', { start: '10.0.0.255', end: '10.0.0.0' })).output).toBe('10.0.0.0/24');
  });
  it('IPv6 Calculator', async () => {
    const r = await run('ipv6-calculator', '2001:0db8:85a3:0000:0000:8a2e:0370:7334/64');
    expect([row(r, 'Compressed (RFC 5952)'), row(r, 'Network'), stat(r, 'Addresses'), row(r, 'Number of addresses')])
      .toEqual(['2001:db8:85a3::8a2e:370:7334', '2001:db8:85a3::/64', '2⁶⁴', '18,446,744,073,709,551,616 (2^64)']);
    expect(row(r, 'Reverse DNS zone')).toBe('0.0.0.0.3.a.5.8.8.b.d.0.1.0.0.2.ip6.arpa');
    expect((await run('ipv6-calculator', '2001:db8::/30')).rows!.find(([k]) => k === 'Reverse DNS zone')![1]).toContain('spans 4 zones of /32');
    expect((await run('ipv6-calculator', 'fe80::1\n::1')).outputName).toBe('ipv6-addresses.tsv');
  });
  it('chmod Calculator, by switches and by typing', async () => {
    const r = await run('chmod-calculator', '');
    expect([stat(r, 'Octal'), stat(r, 'Owner'), stat(r, 'Group'), stat(r, 'Others'), row(r, 'Command')]).toEqual(['755', 'rwx', 'r-x', 'r-x', 'chmod 755 script.sh']);
    const t = await run('chmod-calculator', '', { from: 'value', mode: 'rwsr-xr-x', path: 'my app' });
    expect([stat(t, 'Octal'), row(t, 'Command'), row(t, 'Special bits')]).toEqual(['4755', "chmod 4755 'my app'", "Setuid (runs as the file's owner)"]);
    expect((await run('chmod-calculator', '', { ow: true })).message?.tone).toBe('warning');
    expect((await run('chmod-calculator', '', { from: 'value', mode: '9' })).message?.tone).toBe('danger');
  });
  it('Cron Expression Helper: one schedule or a crontab', async () => {
    const r = await run('cron-expression-helper', '*/15 9-17 * * 1-5', { tz: 'utc' });
    expect(r.message).toMatchObject({ tone: 'success', title: 'Every 15 minutes, from 09:00 to 17:59, Monday to Friday.' });
    expect(r.output!.split('\n')).toHaveLength(11);
    expect(r.output!.split('\n')[1]).toMatch(/^1\t\d{4}-\d\d-\d\d\t(09|1\d):(00|15|30|45)\t(Monday|Tuesday|Wednesday|Thursday|Friday)\tin /);
    expect(stat(r, 'Times a day')).toBe('36');
    expect(row(r, 'Minute (0 to 59)')).toBe('*/15 means 0, 15, 30 and 45');
    expect((await run('cron-expression-helper', '61 * * * *')).message).toMatchObject({ tone: 'danger', text: 'In the minute field, 61 is out of range: use 0 to 59.' });
    expect((await run('cron-expression-helper', '0 0 30 2 *')).message).toMatchObject({ tone: 'warning', title: 'This schedule never runs' });
    const tab = await run('cron-expression-helper', '# backups\nMAILTO=me@example.com\n0 2 * * * /backup.sh\n*/5 * * * * /poll.sh', { tz: 'utc' });
    expect(tab.output!.split('\n')[1]).toMatch(/^0 2 \* \* \*\tAt 02:00, every day\.\t\d{4}-\d\d-\d\d 02:00\t\/backup\.sh$/);
    expect((await run('cron-expression-helper', '# only a comment')).message?.title).toBe('Only comments and variables');
  });
  it('SemVer Parser and SemVer Calculator', async () => {
    const p = await run('semver-parser', '2.1.0-beta.3+build.45');
    expect([stat(p, 'Major'), stat(p, 'Minor'), stat(p, 'Patch'), row(p, 'Pre-release'), row(p, 'Next minor')]).toEqual(['2', '1', '0', 'beta.3', '2.1.0']);
    const list = await run('semver-parser', '1.0.0\n1.0.0-rc.1\nbad\n0.9.0');
    expect(list.output!.split('\n').map((l) => l.split('\t')[0])).toEqual(['Version', '0.9.0', '1.0.0-rc.1', '1.0.0', 'bad']);
    const c = await run('semver-calculator', '');
    expect(c.message?.title).toBe('1.4.0-beta.2 comes before 1.4.0');
    expect(stat(c, 'First is')).toBe('Older');
    const b = await run('semver-calculator', '', { mode: 'bump', v: '1.4.2', preid: 'rc' });
    expect([stat(b, 'Patch'), stat(b, 'Minor'), stat(b, 'Major'), row(b, 'Next pre-release')]).toEqual(['1.4.3', '1.5.0', '2.0.0', '1.4.3-rc.0']);
    expect((await run('semver-calculator', '', { mode: 'bump', preid: 'bad id' })).message?.title).toBe('Check the pre-release name');
    const rg = await run('semver-calculator', '', { mode: 'range' });
    expect([stat(rg, 'Matching'), stat(rg, 'Highest match'), row(rg, 'Range means')]).toEqual(['3 of 7', '2.0.3', '>=1.2.0 <2.0.0-0 || >=2.0.1 <2.1.0-0']);
    expect(rg.output).toContain('1.10.0-beta.1\tNo\tA pre-release only matches');
    expect((await run('semver-calculator', '', { mode: 'range', range: '>>1' })).message?.title).toBe('Check the range');
  });
  it('User Agent Parser, MIME Type Lookup and GitHub URL Parser', async () => {
    const ua = await run('user-agent-parser', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1');
    expect([stat(ua, 'Browser'), stat(ua, 'Version'), stat(ua, 'System'), stat(ua, 'Device')]).toEqual(['Safari', '17', 'iOS', 'Mobile']);
    expect(ua.message?.text).toContain('easy to fake');
    const m = await run('mime-type-lookup', 'webp');
    expect([row(m, 'MIME type'), row(m, 'HTTP header')]).toEqual(['image/webp', 'Content-Type: image/webp']);
    expect(row(await run('mime-type-lookup', 'json'), 'HTTP header')).toBe('Content-Type: application/json; charset=utf-8');
    const names = await run('mime-type-lookup', 'a.pdf\nb.unknownext');
    expect(names.output).toContain('a.pdf\t.pdf\tapplication/pdf');
    expect(names.output).toContain('b.unknownext\t\tapplication/octet-stream');
    const g = await run('github-url-parser', 'https://github.com/octocat/Hello-World/blob/master/docs/guide.md#L10-L20');
    expect([row(g, 'Path'), row(g, 'Lines'), row(g, 'Raw file')]).toEqual(['docs/guide.md', '10 to 20', 'https://raw.githubusercontent.com/octocat/Hello-World/master/docs/guide.md']);
    expect(g.message?.text).toContain('does not check');
  });
  it('build their engines without touching the browser (as the static build does)', () => {
    for (const make of Object.values(TEXT_ENGINES)) expect(() => make()).not.toThrow();
    expect(TEXT_ENGINES['browser-info']().live).toBe(true);
  });
});


describe('review fixes', () => {
  it('reads bare hex only as all 8 digits, so words are not addresses', () => {
    for (const w of ['face', 'bad', 'abc', '1e3', 'a']) expect([w, err(readIPv4(w))]).toEqual([w, expect.stringContaining('Hex needs 0x in front')]);
    expect(v4('C0A8010A')).toBe(3232235786);
    expect(v4('deadbeef')).toBe(0xdeadbeef);
    expect(v4('0xface')).toBe(0xface);
  });
  it('converts an address written with a prefix, and says the prefix was left out', async () => {
    const r = await run('ip-address-converter', '192.168.1.10/24');
    expect(row(r, 'Dotted decimal')).toBe('192.168.1.10');
    expect(r.message?.text).toContain('The prefix /24 was left out');
    expect((await run('ip-address-converter', '10.0.0.1/8\n8.8.8.8')).output).toContain('10.0.0.1/8\t10.0.0.1\t167772161');
    expect(row(await run('ip-address-converter', '10.1.2.3'), 'What it is')).toBe('Private network (RFC 1918). Not reachable from the internet.');
  });
  it('names the kind of a whole network, and says when it holds several kinds', () => {
    const k = (net: string, p: number) => v4NetKind(v4(net), p);
    expect([k('10.0.0.0', 8).kind, k('172.16.0.0', 12).kind, k('100.64.0.0', 10).kind, k('224.0.0.0', 4).kind, k('8.0.0.0', 8).kind, k('192.168.1.0', 24).kind])
      .toEqual(['Private', 'Private', 'Shared', 'Multicast', 'Public', 'Private']);
    expect(k('10.0.0.0', 7)).toEqual({ kind: 'Mixed', detail: 'This network spans more than one kind of range: it holds private and public addresses.' });
    expect(k('192.168.0.0', 15).detail).toContain('private and public');
    expect(k('0.0.0.0', 0).detail).toMatch(/^This network spans more than one kind of range: it holds .*private.*loopback.*multicast.* and public addresses\.$/);
    expect(k('224.0.0.0', 3).detail).toBe('This network spans more than one kind of range: it holds multicast, reserved and broadcast addresses.');
  });
  it('Subnet Calculator: a mixed network, and a "/" still being typed', async () => {
    const r = await run('subnet-calculator', '', { ip: '10.0.0.1/7' });
    expect(stat(r, 'Kind')).toBe('Mixed');
    expect(row(r, 'This address')).toBe('Private network (RFC 1918). Not reachable from the internet.');
    const t = await run('subnet-calculator', '', { ip: '192.168.1.10/', prefix: '26' });
    expect(row(t, 'Broadcast address')).toBe('192.168.1.63');
    expect(readV4Net('10.0.0.1 /', 16)).toMatchObject({ prefix: 16 });
    const engine = TEXT_ENGINES['subnet-calculator']();
    const list = engine.options.find((o) => o.id === 'prefix')!;
    expect([list.when!({ ip: '10.0.0.1' }), list.when!({ ip: '10.0.0.1/' }), list.when!({ ip: '10.0.0.1/2' }), list.when!({ ip: '10.0.0.1 255.0.0.0' })]).toEqual([true, true, false, false]);
  });
  it('Subnet Splitter counts one address in the singular', async () => {
    const r = await run('subnet-splitter', '', { net: '10.0.0.0/16', by: 'prefix', newPrefix: '32' });
    expect(row(r, 'Each subnet')).toBe('/32, mask 255.255.255.255, 1 address, 1 usable');
    expect(r.message?.text).toContain('one every address');
    expect(row(await run('subnet-splitter', ''), 'Each subnet')).toBe('/26, mask 255.255.255.192, 64 addresses, 62 usable');
  });
  it('IP Range to CIDR reads IPv4-mapped addresses as IPv4 however they are written', async () => {
    expect(readAny('::ffff:a00:ff')).toMatchObject({ value: 0x0a0000ffn, bits: 32 });
    const r = await run('ip-range-to-cidr', '', { start: '::ffff:10.0.0.0', end: '::ffff:a00:ff' });
    expect(r.output).toBe('10.0.0.0/24');
  });
  it('local-use NAT64 is not a public address', async () => {
    expect(v6Kind(v6('64:ff9b:1::1')).kind).toBe('Local NAT64');
    expect(stat(await run('ipv6-calculator', '64:ff9b:1::1'), 'Public address')).toBe('No');
    expect(stat(await run('ipv6-calculator', '64:ff9b::192.0.2.33'), 'Public address')).toBe('Yes');
  });
  it('chmod reads short octal modes, several actions in one clause, and keeps the file type', async () => {
    expect(readMode('7')).toMatchObject({ mode: 0o7, note: expect.stringContaining('chmod reads 7 as 007') });
    expect(readMode('44')).toMatchObject({ mode: 0o44 });
    expect(readMode('u+x-w', 0o644)).toMatchObject({ mode: 0o544 });
    expect(readMode('a=r+x')).toMatchObject({ mode: 0o555 });
    expect(readMode('g=u-w', 0o750)).toMatchObject({ mode: 0o750 });
    expect(readMode('ug+rw,o-rwx', 0o777)).toMatchObject({ mode: 0o770 });
    expect(readMode('drwxr-xr-x')).toMatchObject({ mode: 0o755, type: 'd' });
    const r = await run('chmod-calculator', '', { from: 'value', mode: 'drwxrwxrwt' });
    expect(row(r, 'As ls -l shows it')).toBe('drwxrwxrwt');
    const s = await run('chmod-calculator', '', { from: 'value', mode: '7' });
    expect([stat(s, 'Octal'), s.message?.title]).toEqual(['007', 'How this was read']);
    expect((await run('chmod-calculator', '', { path: 'a'.repeat(5000) })).message?.title).toBe('This path is too long');
  });
  it('cron reads more like people speak', () => {
    const say = (e: string) => describeCron(parseCron(e)).text;
    expect(say('0 9-17 * * 1-5')).toBe('On the hour, every hour from 09:00 to 17:00, Monday to Friday.');
    expect(say('23 0-20/2 * * *')).toBe('At 23 minutes past the hour, every 2 hours from 00:23 to 20:23.');
    expect(say('5 0 * 8 *')).toBe('At 00:05, every day in August.');
    expect(say('0 0 1 1-3 *')).toBe('At 00:00, on day 1 of the month, from January to March.');
    expect(say('0 12 * * 5-0')).toBe('At 12:00, Friday to Sunday.');
  });
  it('cron lists a wrapped day range in week order', async () => {
    const r = await run('cron-expression-helper', '0 12 * * 5-0', { tz: 'utc' });
    expect(row(r, 'Day of week (0 to 6, or 7)')).toBe('5-0 means Friday, Saturday and Sunday');
    expect(row(await run('cron-expression-helper', '0 12 * * 0,5', { tz: 'utc' }), 'Day of week (0 to 6, or 7)')).toBe('0,5 means Sunday and Friday');
  });
  it('reads Amazon Silk, the old Android browser and Windows Phone models', () => {
    const silk = parseUA('Mozilla/5.0 (Linux; Android 9; AFTMM Build/PS7233) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4.1 like Chrome/120.0.6099.230 Safari/537.36');
    expect([silk.browser, silk.version, silk.device]).toEqual(['Amazon Silk', '120.4.1', 'TV']);
    const old = parseUA('Mozilla/5.0 (Linux; U; Android 4.0.3; ko-kr; LG-L160L Build/IML74K) AppleWebkit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30');
    expect([old.browser, old.version, old.engine, old.engineVersion, old.model]).toEqual(['Android Browser', '4.0', 'WebKit', '534.30', 'LG-L160L']);
    const wp = parseUA('Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1; Microsoft; Lumia 950) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/52.0.2743.116 Mobile Safari/537.36 Edge/15.15063');
    expect([wp.os, wp.model, wp.device]).toEqual(['Windows Phone', 'Microsoft Lumia 950', 'Mobile']);
  });
  it('MIME Type Lookup: .tar.gz on its own, paths with a folder, and "text"', () => {
    expect(lookupMime('.tar.gz').exact.map((h) => [h.ext, h.row.what])).toEqual([['tar.gz', 'Gzipped tar archive']]);
    expect(lookupMime('tar.gz').exact[0].ext).toBe('tar.gz');
    expect(lookupMime('src/app.ts').exact.map((h) => h.row.type)).toEqual(['text/x-typescript', 'video/mp2t']);
    expect(lookupMime('docs/readme.md').exact[0].row.type).toBe('text/markdown');
    expect(lookupMime('image/logo.png').exact[0].row.type).toBe('image/png');
    expect(lookupMime('text')).toMatchObject({ kind: 'ext', exact: [{ row: { type: 'text/plain' } }] });
    expect(lookupMime('image/png')).toMatchObject({ kind: 'type', exact: [{ row: { type: 'image/png' } }] });
    expect(lookupMime('image/*')).toMatchObject({ kind: 'type', exact: [] });
    expect(lookupMime('image/*').partial.length).toBeGreaterThan(20);
    expect(lookupMime('font').kind).toBe('type');
  });
  it('MIME Type Lookup says how big its list is', async () => {
    expect((await run('mime-type-lookup', 'zzz')).message?.text).toContain(`about ${Math.round(MIME_TABLE.length / 10) * 10} common types`);
  });
  it('GitHub URL Parser names the host as typed and refuses text that is not a URL', () => {
    expect(err(parseGitHub('😀'))).toBe('This is not a URL. Paste a full GitHub link, such as https://github.com/owner/repo.');
    expect(err(parseGitHub('https://😀.com/a/b'))).toContain('😀.com is not a GitHub address');
  });
  it('keeps messages short when a huge value is pasted', () => {
    expect(clip('abc')).toBe('abc');
    expect(clip('😀'.repeat(50))).toBe(`${'😀'.repeat(40)}…`);
    expect(err(readIPv4('x'.repeat(100_000))).length).toBeLessThan(120);
    expect(err(parseIPv6(`${'1'.repeat(100_000)}::`)).length).toBeLessThan(120);
    expect(err(readMode('9'.repeat(100_000))).length).toBeLessThan(120);
    let cronMessage = '';
    try { parseCron(`${'1,'.repeat(100_000)} * * * *`); } catch (e) { cronMessage = (e as Error).message; }
    expect(cronMessage.length).toBeLessThan(200);
    const big = parseSemVer(`1.2.3-${'a'.repeat(5000)}`);
    expect(big.ok ? '' : big.error).toContain('Versions of up to 1,000 characters');
    expect(err(parseGitHub(`https://github.com/${'a'.repeat(5000)}/r`)).length).toBeLessThan(200);
  });
  it('stays quick and small when a 5 MB file arrives as one line', async () => {
    const MB5 = 5 * 1024 * 1024;
    const inputs: [string, string][] = [
      ['user-agent-parser', 'iPhone '.repeat(MB5 / 7)],
      ['user-agent-parser', 'Android '.repeat(MB5 / 8)],
      ['ip-address-converter', 'x'.repeat(MB5)],
      ['ipv6-calculator', 'f'.repeat(MB5)],
      ['cron-expression-helper', '1,'.repeat(MB5 / 2)],
      ['semver-parser', `1.2.3-${'a.'.repeat(MB5 / 2)}b`],
      ['github-url-parser', `https://github.com/o/r/blob/main/${'a/'.repeat(MB5 / 2)}`],
      ['mime-type-lookup', 'a'.repeat(MB5)],
    ];
    for (const [slug, input] of inputs) {
      const t = performance.now();
      const r = await run(slug, input);
      const ms = performance.now() - t;
      expect([slug, ms < 3000, JSON.stringify(r).length < 100_000]).toEqual([slug, true, true]);
      expect(r.message?.text ?? '').toContain('characters of a line are read');
    }
  }, 60_000);
  it('reads 5 MB of long, repetitive user agent lines quickly', async () => {
    for (const unit of ['Version/1 Android ', 'iPhone ', 'Android ', 'Opera/ ', 'Trident/ ', 'Gecko/1 ']) {
      const line = unit.repeat(Math.floor(3990 / unit.length));
      const input = `${line}\n`.repeat(Math.floor((5 * 1024 * 1024) / (line.length + 1)));
      const t = performance.now();
      const r = await run('user-agent-parser', input);
      expect([unit, performance.now() - t < 3000, r.outputName]).toEqual([unit, true, 'user-agents.tsv']);
    }
  }, 60_000);
});
