// Finders for the text-extract batch: email addresses, links, numbers and phone numbers, plus the
// card, IBAN and IP address detectors the Text Redactor uses. Pure functions, unit tested.
//
// Every scanner here runs in time proportional to the text, so a 5 MB paste stays responsive: emails are
// found from each "@" outward with bounded walks, and every regular expression either has no backtracking
// after a greedy run or uses bounded repeats with a lookbehind that allows one start per run.

/** At most this many items are listed; the counts still cover everything found. */
export const LIMIT = 10_000;

export interface Span { start: number; end: number; value: string }

const ASCII_WORD = (k: number) => (k >= 48 && k <= 57) || (k >= 65 && k <= 90) || (k >= 97 && k <= 122);
const LETTER_DIGIT = /[\p{L}\p{N}]/u;
const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
/** A letter or digit in any script (one UTF-16 unit; letters outside the BMP are rare in addresses). */
const isAlnum = (c: string | undefined) => {
  if (!c) return false;
  const k = c.charCodeAt(0);
  return k < 128 ? ASCII_WORD(k) : LETTER_DIGIT.test(c);
};

// ---------- email addresses ----------

const isLocalChar = (c: string | undefined) => isAlnum(c) || c === '.' || c === '_' || c === '%' || c === '+' || c === '-';
const isDomainChar = (c: string | undefined) => isAlnum(c) || c === '.' || c === '-';
const LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$/u;
const TLD = /^(?:\p{L}{2,63}|xn--[a-z0-9-]{1,59})$/iu;

/** True for a domain such as example.co.uk: two or more labels, and a top-level domain made of letters. */
export function isDomain(d: string): boolean {
  if (d.length > 253) return false;
  const labels = d.split('.');
  return labels.length >= 2 && labels.every((l) => LABEL.test(l)) && TLD.test(labels[labels.length - 1]);
}

/**
 * Email addresses by their format: a local part of letters, digits and . _ % + -, an @, and a domain with a
 * real-looking top-level domain. Dots that end a sentence are left out. It cannot tell if an address exists.
 */
export function findEmails(text: string): Span[] {
  const out: Span[] = [];
  let floor = 0;
  let at = text.indexOf('@');
  while (at !== -1) {
    let s = at;
    while (s > floor && at - s < 64 && isLocalChar(text[s - 1])) s--;
    let next = at + 1;
    // A local part longer than 64 characters is not an address.
    if (!(s > floor && isLocalChar(text[s - 1]))) {
      let local = text.slice(s, at);
      // "see...jane@x.com": an address cannot hold two dots in a row, so it starts after them.
      const dots = local.lastIndexOf('..');
      if (dots !== -1) { s += dots + 2; local = local.slice(dots + 2); }
      while (local.startsWith('.')) { s++; local = local.slice(1); }
      let e = at + 1;
      while (e < text.length && e - at <= 255 && isDomainChar(text[e])) e++;
      let domain = text.slice(at + 1, e);
      domain = domain.replace(/[.-]+$/, '');
      if (local && !local.endsWith('.') && isDomain(domain)) {
        const end = at + 1 + domain.length;
        out.push({ start: s, end, value: `${local}@${domain}` });
        floor = end;
        next = end;
      }
    }
    at = text.indexOf('@', next);
  }
  return out;
}

// ---------- links ----------

// Characters that never belong to a link in running text: spaces, angle brackets, quotes, and CJK punctuation.
const LINK_RE = /\bhttps?:\/\/[^\s<>"`{}|\\^“”‘’«»「」『』（）【】、。，；：！？]+|(?<![\p{L}\p{N}_.@/\\-])www\d{0,3}\.[^\s<>"`{}|\\^“”‘’«»「」『』（）【】、。，；：！？]+/giu;

/** Top-level domains a bare "example.com" may end with. File extensions such as .md, .py, .sh, .zip are left out on purpose. */
export const BARE_TLDS = [
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'int', 'info', 'biz', 'io', 'co', 'ai', 'app', 'dev', 'me', 'tv', 'us', 'uk', 'ca', 'au',
  'de', 'fr', 'es', 'it', 'nl', 'be', 'ch', 'at', 'se', 'no', 'dk', 'fi', 'ie', 'pl', 'pt', 'cz', 'gr', 'hu', 'ro', 'ru', 'ua', 'tr',
  'il', 'jp', 'cn', 'kr', 'in', 'id', 'my', 'ph', 'vn', 'th', 'br', 'mx', 'ar', 'cl', 'za', 'ng', 'ke', 'nz', 'sg', 'hk', 'tw', 'eu',
  'xyz', 'online', 'site', 'store', 'shop', 'blog', 'tech', 'cloud', 'news', 'page', 'gg', 'ly', 'fm', 'to', 'ws', 'la', 'nu', 'design',
  'studio', 'agency', 'media', 'email', 'digital', 'network', 'live', 'life', 'world', 'today', 'space', 'website', 'fun', 'top', 'org.uk', 'co.uk',
];
const TLD_ALT = [...BARE_TLDS].sort((a, b) => b.length - a.length).map((t) => t.replace('.', '\\.')).join('|');
const PATH_CHAR = '[^\\s<>"`{}|\\\\^“”‘’«»]';
const BARE_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}_.@/\\:-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,6}(?:${TLD_ALT})(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])(?::\d{2,5})?(?:[/?#]` + PATH_CHAR + '*)?',
  'giu',
);

const GLUED = /(?<=[,;])(?=https?:\/\/|www\d{0,3}\.)/i;
const count = (s: string, c: string) => { let n = 0; for (let i = s.indexOf(c); i !== -1; i = s.indexOf(c, i + 1)) n++; return n; };

/**
 * Removes what follows a link in a sentence but is not part of it: a full stop, comma or quote, a closing
 * bracket with no opening one before it (so "(see https://x.com/a_(b))" keeps its own brackets, and
 * "https://x.com/a)and" stops at the bracket), and HTML-escaped quotes or brackets. One pass, so it stays
 * quick on long runs of punctuation.
 */
export function trimUrlEnd(url: string): string {
  let u = url;
  const ent = u.search(/&(?:quot|gt|lt|apos|#0*39|#0*34|#x0*27|#x0*22);/i);
  if (ent > 0) u = u.slice(0, ent);
  let round = 0, square = 0;
  for (let i = 0; i < u.length; i++) {
    const c = u[i];
    if (c === '(') round++;
    else if (c === '[') square++;
    else if (c === ')') { if (!round) { u = u.slice(0, i); break; } round--; }
    else if (c === ']') { if (!square) { u = u.slice(0, i); break; } square--; }
  }
  let end = u.length;
  while (end > 0 && ".,;:!?'\"*_~…".includes(u[end - 1])) end--;
  return u.slice(0, end);
}

/** The host of a link, lower case, without user name or port ("" when it has none worth keeping). */
export function hostOf(link: string): string {
  const rest = link.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const stop = rest.search(/[/?#]/);
  const authority = stop === -1 ? rest : rest.slice(0, stop);
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  if (host.startsWith('[')) { const close = host.indexOf(']'); return close > 1 ? host.slice(0, close + 1).toLowerCase() : ''; }
  return host.replace(/:\d*$/, '').toLowerCase();
}

const validHost = (h: string, minLabels: number) => {
  if (!h || h.length > 253) return false;
  if (h.startsWith('[')) return /^\[[0-9a-f:.]+\]$/i.test(h);
  const labels = h.split('.');
  return labels.length >= minLabels && labels.every((l) => LABEL.test(l));
};

export interface Link extends Span { kind: 'scheme' | 'www' | 'bare'; host: string }

/** Links in text: http(s):// and www. links, and with `bare` also names like example.com/page. */
export function findLinks(text: string, bare = false): Link[] {
  const out: Link[] = [];
  for (const m of text.matchAll(LINK_RE)) {
    // "https://a.com/x,https://b.com/y": two links glued by a comma or semicolon.
    let at = m.index!;
    for (const piece of m[0].split(GLUED)) {
      const start = at;
      at += piece.length;
      if (!piece) continue;
      const raw = trimUrlEnd(piece.replace(/[,;]+$/, ''));
      const value = raw.replace(/&amp;/gi, '&');
      const www = !/^https?:/i.test(value);
      const host = hostOf(value);
      if (www ? !(validHost(host, 3) && TLD.test(host.split('.').pop()!)) : !validHost(host, 1)) continue;
      out.push({ start, end: start + raw.length, value, kind: www ? 'www' : 'scheme', host });
    }
  }
  if (!bare) return out;
  const spans = [...out];
  let j = 0;
  for (const m of text.matchAll(BARE_RE)) {
    const start = m.index!;
    const raw = trimUrlEnd(m[0]);
    const end = start + raw.length;
    // "I like it.It works": a sentence with a missing space, not the domain it.It. A real domain's ending is
    // written all in small or all in capital letters.
    const name = raw.split(/[/?#:]/)[0];
    const tld = name.slice(name.lastIndexOf('.') + 1);
    if (tld !== tld.toLowerCase() && (tld !== tld.toUpperCase() || name !== name.toUpperCase())) continue;
    while (j < spans.length && spans[j].end <= start) j++;
    if (j < spans.length && spans[j].start < end) continue; // inside a link found already
    out.push({ start, end, value: raw.replace(/&amp;/gi, '&'), kind: 'bare', host: hostOf(raw) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** "HTTPS://Example.com/" and "https://example.com" are the same link; paths keep their case. */
export function linkKey(l: Pick<Link, 'value' | 'host'>): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)(.*)$/is.exec(l.value)!;
  const path = m[3] === '/' ? '' : m[3];
  return `${(m[1] ?? '').toLowerCase()}${m[2].toLowerCase()}${path}`;
}

// ---------- numbers ----------

export type DecimalMark = '.' | ',';
export interface FoundNumber { start: number; end: number; text: string; value: number; plain: string; percent: boolean }

// One number: an optional sign, a whole part (grouped in thousands, Indian lakhs, or plain digits), an optional
// fraction, exponent and percent sign. A sign counts only at the start of a word, so "2024-01" is not -1.
const NUM_POINT = /(?<![\p{L}\p{N}_]|[\p{L}\p{N}_]\.)([-−+]?)(?:[$€£¥₹](?=[\d.,]))?((?:\d{1,3}(?:([,'   ])\d{3})(?:\3\d{3})*(?!\d|\3\d)|\d{1,2}(?:,\d{2})+,\d{3}(?!\d|,\d)|\d+)(?:\.\d+)?|\.\d+)((?:[eE][-+]?\d{1,3}(?![\p{L}\p{N}_]))?)([   ]?%)?/gu;
const NUM_COMMA = /(?<![\p{L}\p{N}_]|[\p{L}\p{N}_]\.)([-−+]?)(?:[$€£¥₹](?=[\d.,]))?((?:\d{1,3}(?:([.'   ])\d{3})(?:\3\d{3})*(?!\d|\3\d)|\d+)(?:,\d+)?|,\d+)((?:[eE][-+]?\d{1,3}(?![\p{L}\p{N}_]))?)([   ]?%)?/gu;
// The same without thousands separators, for data such as CSV rows ("100,200,300" is three numbers).
const NUM_POINT_PLAIN = /(?<![\p{L}\p{N}_]|[\p{L}\p{N}_]\.)([-−+]?)(?:[$€£¥₹](?=[\d.,]))?((?:\d+)(?:\.\d+)?|\.\d+)()((?:[eE][-+]?\d{1,3}(?![\p{L}\p{N}_]))?)([   ]?%)?/gu;
const NUM_COMMA_PLAIN = /(?<![\p{L}\p{N}_]|[\p{L}\p{N}_]\.)([-−+]?)(?:[$€£¥₹](?=[\d.,]))?((?:\d+)(?:,\d+)?|,\d+)()((?:[eE][-+]?\d{1,3}(?![\p{L}\p{N}_]))?)([   ]?%)?/gu;

/** 2024-01-15, 15/01/2024, 1.5.2024, 09:30, 9:30:15 pm. */
const DATE_TIME = /(?<![\p{L}\p{N}_.\/:-])(?:\d{4}-\d{1,2}-\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?|\d{1,2}[\/.-]\d{1,2}[\/.-](?:\d{4}|\d{2})|\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s?[ap]\.?m\b\.?)?)(?![\p{N}:]|[.\/-]\d)/giu;

/** A number for a spreadsheet: no grouping, floating-point dust removed, with the chosen decimal mark. */
export function plainNumber(n: number, mark: DecimalMark = '.'): string {
  if (!Number.isFinite(n)) return String(n);
  const s = String(Number(n.toPrecision(15)));
  return mark === ',' ? s.replace('.', ',') : s;
}

/**
 * Numbers in text. `mark` is the decimal mark; with `groups`, the other mark (and ' or a thin space) groups
 * thousands, so 1,234,567 is one number. Runs such as 1.2.3 or 192.168.0.1 are versions, dates or addresses,
 * not numbers, and are skipped. `plain` keeps every written digit, without grouping.
 */
export function findNumbers(input: string, mark: DecimalMark, groups = true): { numbers: FoundNumber[]; skipped: number } {
  const re = new RegExp(mark === '.' ? (groups ? NUM_POINT : NUM_POINT_PLAIN) : groups ? NUM_COMMA : NUM_COMMA_PLAIN);
  const numbers: FoundNumber[] = [];
  let skipped = 0;
  // Dates and times are not numbers to add up: blank them out (same length, so positions stay right).
  const text = input.replace(DATE_TIME, (d) => { skipped++; return ' '.repeat(d.length); });
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const [all, sign, body, , exp, pct] = m;
    const tail = m.index + all.length - (pct ? pct.length : 0);
    // 1.2.3, 10.0.0.1, 01.02.2024: more than one decimal mark, or dots that do not group thousands.
    if (!exp && !pct && (text[tail] === mark || text[tail] === '.') && isDigit(text[tail + 1])) {
      let end = tail;
      while (end < text.length && (isDigit(text[end]) || text[end] === mark || text[end] === '.')) end++;
      re.lastIndex = end;
      skipped++;
      continue;
    }
    // 0x1F is hexadecimal, not zero.
    if (body === '0' && (text[tail] === 'x' || text[tail] === 'X') && /[0-9a-f]/i.test(text[tail + 1] ?? '')) { re.lastIndex = tail + 1; continue; }
    const [whole, frac = ''] = body.split(mark);
    const intDigits = whole.replace(/\D/g, '') || '0';
    const negative = !!sign && sign !== '+' && /[1-9]/.test(body);
    const value = Number(`${negative ? '-' : ''}${intDigits}${frac ? `.${frac}` : ''}${exp}`);
    if (!Number.isFinite(value)) continue;
    const plain = `${negative ? '-' : ''}${intDigits}${frac ? `${mark}${frac}` : ''}${exp}`;
    numbers.push({ start: m.index, end: m.index + all.length, text: all, value: value || 0, plain, percent: !!pct });
  }
  return { numbers, skipped };
}

// ---------- phone numbers ----------

/**
 * Dialling codes for "Default country". trunk: the national prefix dropped before the country code (0 in most
 * places). digits: how long a full national number is (without the trunk prefix), where that is fixed enough to check.
 */
export const COUNTRIES: { id: string; name: string; dial: string; trunk: string; digits?: [number, number] }[] = [
  { id: 'US', name: 'United States and Canada', dial: '1', trunk: '1' , digits: [10, 10] },
  { id: 'GB', name: 'United Kingdom', dial: '44', trunk: '0' , digits: [9, 10] },
  { id: 'IE', name: 'Ireland', dial: '353', trunk: '0' , digits: [7, 9] },
  { id: 'IN', name: 'India', dial: '91', trunk: '0' , digits: [10, 10] },
  { id: 'AU', name: 'Australia', dial: '61', trunk: '0' , digits: [9, 9] },
  { id: 'NZ', name: 'New Zealand', dial: '64', trunk: '0' , digits: [8, 10] },
  { id: 'DE', name: 'Germany', dial: '49', trunk: '0' },
  { id: 'FR', name: 'France', dial: '33', trunk: '0' , digits: [9, 9] },
  { id: 'ES', name: 'Spain', dial: '34', trunk: '' , digits: [9, 9] },
  { id: 'IT', name: 'Italy', dial: '39', trunk: '' },
  { id: 'NL', name: 'Netherlands', dial: '31', trunk: '0' , digits: [9, 9] },
  { id: 'BE', name: 'Belgium', dial: '32', trunk: '0' , digits: [8, 9] },
  { id: 'CH', name: 'Switzerland', dial: '41', trunk: '0' , digits: [9, 9] },
  { id: 'AT', name: 'Austria', dial: '43', trunk: '0' },
  { id: 'SE', name: 'Sweden', dial: '46', trunk: '0' },
  { id: 'NO', name: 'Norway', dial: '47', trunk: '' , digits: [8, 8] },
  { id: 'DK', name: 'Denmark', dial: '45', trunk: '' , digits: [8, 8] },
  { id: 'PL', name: 'Poland', dial: '48', trunk: '' , digits: [9, 9] },
  { id: 'PT', name: 'Portugal', dial: '351', trunk: '' , digits: [9, 9] },
  { id: 'BR', name: 'Brazil', dial: '55', trunk: '0' , digits: [10, 11] },
  { id: 'MX', name: 'Mexico', dial: '52', trunk: '' , digits: [10, 10] },
  { id: 'JP', name: 'Japan', dial: '81', trunk: '0' , digits: [9, 10] },
  { id: 'CN', name: 'China', dial: '86', trunk: '0' },
  { id: 'KR', name: 'South Korea', dial: '82', trunk: '0' },
  { id: 'SG', name: 'Singapore', dial: '65', trunk: '' , digits: [8, 8] },
  { id: 'PH', name: 'Philippines', dial: '63', trunk: '0' },
  { id: 'PK', name: 'Pakistan', dial: '92', trunk: '0' },
  { id: 'NG', name: 'Nigeria', dial: '234', trunk: '0' },
  { id: 'ZA', name: 'South Africa', dial: '27', trunk: '0' , digits: [9, 9] },
  { id: 'AE', name: 'United Arab Emirates', dial: '971', trunk: '0' , digits: [8, 9] },
  { id: 'RU', name: 'Russia', dial: '7', trunk: '8' , digits: [10, 10] },
];

export interface Phone extends Span { digits: string; international: boolean }

// A run that looks like a phone number: an optional + or (, then digits joined by single spaces, dashes, dots,
// slashes or brackets. A dot or slash joins digits only with no space around it, so "900123. 1-800" is two runs. Each repeat ends with a digit, so nothing has to be given back at the end.
const PHONE_RE = /(?<![\p{L}\p{N}_+\-./])(?:\+[  ]?|\(\+?)?\d(?:(?:[  ]?[-–]?[  ]?|[./])\(?\d|\)(?:[  ]?[-–]?[  ]?|\.)\d)*\)?/gu;
const NOT_PHONE = [
  /^\d{4}([-./])\d{1,2}\1\d{1,2}$/, // 2024-01-15
  /^\d{1,2}([-./])\d{1,2}\1\d{2,4}$/, // 15/01/2024
  /^\d{1,3}(\.\d{1,3}){3}$/, // 192.168.10.20
  /^\d+\.\d+$/, // 3.14159265
  /^\d{1,3}(\.\d{3}){2,}$/, // 1.234.567
  /^(19|20)\d\d ?[-–] ?(19|20)\d\d$/, // 1990-2020
];
const digitsOf = (s: string) => s.replace(/\D/g, '');

function phoneParts(raw: string, start: number, out: Phone[]) {
  // "555-1234 555-9876": two numbers side by side, each long enough on its own.
  const pieces = raw.split(/[  ]+/);
  const digits = digitsOf(raw);
  if (pieces.length > 1 && (digits.length > 15 || /[-.]/.test(raw)) && pieces.every((p) => digitsOf(p).length >= 7)) {
    let at = start;
    for (const p of pieces) { const i = raw.indexOf(p, at - start) + start; phoneParts(p, i, out); at = i + p.length; }
    return;
  }
  let s = raw;
  let offset = 0;
  // Brackets that do not pair up belong to the sentence: "(call 555-0100)".
  if (s.startsWith('(') && !s.includes(')')) { s = s.slice(1); offset = 1; }
  if (s.endsWith(')') && count(s, '(') < count(s, ')')) s = s.slice(0, -1);
  const international = s.startsWith('+') || s.startsWith('(+') || /^00[1-9]/.test(s);
  // "+44 (0)20…": the (0) is the national prefix, dropped when the country code is written.
  const d = digitsOf(international ? s.replace(/^(\(?\+?[  ]?\d{1,3}\)?[  ]?)\(0\)/, '$1') : s);
  const n = s.startsWith('00') ? d.length - 2 : d.length;
  if (n < 7 || n > 15) return;
  if (NOT_PHONE.some((re) => re.test(s))) return;
  out.push({ start: start + offset, end: start + offset + s.length, value: s, digits: d, international });
}

/** Phone-like sequences of 7 to 15 digits. It matches patterns: it cannot tell whether a number exists. */
export function findPhones(text: string): Phone[] {
  const out: Phone[] = [];
  for (const m of text.matchAll(PHONE_RE)) {
    const end = m.index! + m[0].length;
    // Glued to a word or another number: "1234567kg", "12345678.9".
    if (isAlnum(text[end]) || ((text[end] === '.' || text[end] === ',') && isDigit(text[end + 1]))) continue;
    phoneParts(m[0], m.index!, out);
  }
  return out;
}

/**
 * The number in E.164 form (+14155550123), or null when its country is not known. Numbers written with + or 00
 * keep their own country code; others take `country`, dropping its national prefix (0, or 1 in North America).
 * Null too when the number is too short or too long for that country, such as a US number without its area code.
 */
export function toE164(p: Pick<Phone, 'digits' | 'international' | 'value'>, country?: string): string | null {
  if (p.international) {
    const d = p.value.startsWith('00') ? p.digits.slice(2) : p.digits;
    return d.length >= 7 && d.length <= 15 ? `+${d}` : null;
  }
  const c = COUNTRIES.find((x) => x.id === country);
  if (!c) return null;
  let d = p.digits;
  if (c.id === 'US') { if (d.length === 11 && d.startsWith('1')) d = d.slice(1); }
  else if (c.trunk && d.startsWith(c.trunk) && d.length > 7) d = d.slice(c.trunk.length);
  // "555-0123" has no area code: +1 555 0123 would be a number that cannot exist.
  if (c.digits && (d.length < c.digits[0] || d.length > c.digits[1])) return null;
  const full = c.dial + d;
  return full.length <= 15 ? `+${full}` : null;
}

// ---------- cards, IBANs and IP addresses (for the redactor) ----------

/** The Luhn check digit test used by payment cards. */
export function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (double) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    double = !double;
  }
  return digits.length > 0 && sum % 10 === 0;
}

const CARD_RE = /(?<![\p{L}\p{N}_])\d(?:[ -]?\d){12,18}(?![\p{L}\p{N}_])/gu;
/** 13 to 19 digits, in groups or not, that pass the Luhn check. */
export function findCards(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(CARD_RE)) if (luhn(digitsOf(m[0]))) out.push({ start: m.index!, end: m.index! + m[0].length, value: m[0] });
  return out;
}

/** IBAN length by country (ISO 13616 registry). */
export const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22,
  DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28,
  IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24,
  ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31,
  SE: 24, SI: 19, SK: 24, SM: 27, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

/** The ISO 7064 mod-97 check every IBAN carries. */
export function ibanValid(iban: string): boolean {
  const s = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s) || IBAN_LENGTH[s.slice(0, 2)] !== s.length) return false;
  let r = 0;
  for (const ch of s.slice(4) + s.slice(0, 4)) {
    const v = parseInt(ch, 36);
    r = v > 9 ? (r * 100 + v) % 97 : (r * 10 + v) % 97;
  }
  return r === 1;
}

const IBAN_START = /(?<![\p{L}\p{N}_])[A-Z]{2}\d{2}(?=[ ]?[A-Z0-9])/gu;
/** IBANs, with or without spaces, of the right length for their country and with a valid check. */
export function findIbans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(IBAN_START)) {
    const len = IBAN_LENGTH[m[0].slice(0, 2)];
    if (!len) continue;
    let i = m.index! + 4, n = 4, compact = m[0];
    while (n < len && i < text.length) {
      const c = text[i];
      if (c === ' ' && /[A-Z0-9]/.test(text[i + 1] ?? '') && text[i - 1] !== ' ') { i++; continue; }
      if (!/[A-Z0-9]/.test(c)) break;
      compact += c; n++; i++;
    }
    if (n === len && !isAlnum(text[i]) && ibanValid(compact)) out.push({ start: m.index!, end: i, value: text.slice(m.index!, i) });
  }
  return out;
}

const IPV4_RE = /(?<![\p{L}\p{N}_.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\p{L}\p{N}_]|\.\d)/gu;
const IPV6_RE = /(?<![\p{L}\p{N}_:.])(?:[0-9a-f]{0,4}:){2,7}(?:[0-9a-f]{1,4}|(?:\d{1,3}\.){3}\d{1,3})?(?![\p{L}\p{N}_:])/giu;

/** A full or shortened (::) IPv6 address, optionally ending in an IPv4 address. */
export function ipv6Valid(s: string): boolean {
  let t = s;
  let extra = 0;
  const v4 = /(?:^|:)((?:\d{1,3}\.){3}\d{1,3})$/.exec(t);
  if (v4) {
    if (v4[1].split('.').some((o) => Number(o) > 255)) return false;
    t = t.slice(0, t.length - v4[1].length) + (t.endsWith(`::${v4[1]}`) ? '' : '0');
    extra = 1;
  }
  const halves = t.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap((h) => (h ? h.split(':') : []));
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g))) return false;
  const total = groups.length + extra;
  return halves.length === 2 ? total >= 1 && total <= 7 : total === 8;
}

/** IPv4 and IPv6 addresses. */
export function findIps(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(IPV4_RE)) out.push({ start: m.index!, end: m.index! + m[0].length, value: m[0] });
  for (const m of text.matchAll(IPV6_RE)) if (ipv6Valid(m[0])) out.push({ start: m.index!, end: m.index! + m[0].length, value: m[0] });
  return out.sort((a, b) => a.start - b.start);
}

// ---------- redaction ----------

export type RedactKind = 'email' | 'phone' | 'card' | 'iban' | 'ip' | 'url' | 'custom';
export const REDACT_LABEL: Record<RedactKind, string> = { email: 'EMAIL', phone: 'PHONE', card: 'CARD', iban: 'IBAN', ip: 'IP', url: 'URL', custom: 'HIDDEN' };
export type Mask = 'redacted' | 'blocks' | 'label';
export interface RedactSpan { start: number; end: number; kind: RedactKind }

/** Words to hide as one pattern: whole words, longest first, any case unless `matchCase`. */
export function wordsPattern(words: string[], matchCase: boolean): RegExp | null {
  const list = [...new Set(words.map((w) => w.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!list.length) return null;
  const alt = list.map((w) => w.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alt})(?![\\p{L}\\p{N}_])`, matchCase ? 'gu' : 'giu');
}

/** Every match of a pattern, skipping empty matches. At most `max` matches. */
export function matchSpans(text: string, re: RegExp, max = Infinity): Span[] {
  const out: Span[] = [];
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  let m: RegExpExecArray | null;
  while (out.length < max && (m = g.exec(text))) {
    if (m[0] === '') { g.lastIndex++; continue; }
    out.push({ start: m.index, end: m.index + m[0].length, value: m[0] });
  }
  return out;
}

/** Keeps the first of any overlapping spans (the longest when two start together). */
export function resolveOverlaps<T extends { start: number; end: number }>(spans: T[]): T[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: T[] = [];
  let last = -1;
  for (const s of sorted) if (s.start >= last) { out.push(s); last = s.end; }
  return out;
}

/** The text with each span replaced by its mask. Blocks keep the length (one █ per character) and line breaks. */
export function applyMask(text: string, spans: RedactSpan[], mask: Mask): string {
  const parts: string[] = [];
  let at = 0;
  for (const s of spans) {
    parts.push(text.slice(at, s.start));
    const hidden = text.slice(s.start, s.end);
    parts.push(mask === 'blocks' ? hidden.replace(/[^\r\n]/gu, '█') : mask === 'label' ? `[${REDACT_LABEL[s.kind]}]` : '[REDACTED]');
    at = s.end;
  }
  parts.push(text.slice(at));
  return parts.join('');
}
