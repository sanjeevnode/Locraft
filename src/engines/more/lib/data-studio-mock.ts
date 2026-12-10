// Batch data-studio: the Mock Data Generator. Field types, presets, a seeded random source (the same seed gives
// the same data, and each row and field has its own stream, so adding rows or fields leaves the others as they
// were), and writers for JSON, CSV, SQL INSERT and TypeScript. Pure functions, unit tested.
import { csvCell } from './data-studio';
import {
  AREA_CODES, CATEGORIES, COLORS, COMPANY_ENDS, COMPANY_FIRST, COMPANY_SECOND, CURRENCIES, EMAIL_DOMAINS, FIRST_NAMES, JOB_TITLES, LAST_NAMES,
  ORDER_STATUSES, PLACES, PRODUCT_ADJECTIVES, PRODUCT_MATERIALS, PRODUCT_NOUNS, STREET_NAMES, STREET_TYPES, TAGS, WORDS,
} from './data-studio-words';

// ---------- a seeded random source ----------

/** A 32-bit hash of text (FNV-1a), for seeds and field names. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Mixes two 32-bit numbers into a well-spread third (the murmur3 finaliser). */
function mix(a: number, b: number): number {
  let h = (a ^ Math.imul(b, 0x9e3779b1)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Mulberry32: a small, fast generator of numbers from 0 (included) to 1 (not included). Not for secrets. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rand, list: readonly T[]): T => list[Math.floor(r() * list.length)];
function weighted(r: Rand, list: [string, number][]): string {
  const total = list.reduce((t, [, w]) => t + w, 0);
  let x = r() * total;
  for (const [v, w] of list) { if ((x -= w) < 0) return v; }
  return list[list.length - 1][0];
}

// ---------- field types ----------

export type FieldType =
  | 'id' | 'uuid' | 'firstName' | 'lastName' | 'fullName' | 'email' | 'username' | 'phone' | 'jobTitle' | 'company'
  | 'street' | 'city' | 'region' | 'postcode' | 'country' | 'latitude' | 'longitude'
  | 'productName' | 'category' | 'price' | 'currency' | 'sku' | 'orderId' | 'status' | 'rating' | 'color'
  | 'integer' | 'decimal' | 'boolean' | 'date' | 'datetime'
  | 'word' | 'title' | 'slug' | 'sentence' | 'paragraph' | 'tags'
  | 'url' | 'ipv4' | 'oneOf';

export interface FieldInfo {
  label: string;
  group: 'People' | 'Places' | 'Shopping' | 'Numbers and dates' | 'Text' | 'Web' | 'Your own';
  /** What the setting box asks for, and its starting value. */
  param?: { label: string; placeholder: string; value: string };
  value: 'number' | 'string' | 'boolean';
  sql: string;
}

export const FIELD_TYPES: Record<FieldType, FieldInfo> = {
  firstName: { label: 'First name', group: 'People', value: 'string', sql: 'VARCHAR(50)' },
  lastName: { label: 'Last name', group: 'People', value: 'string', sql: 'VARCHAR(50)' },
  fullName: { label: 'Full name', group: 'People', value: 'string', sql: 'VARCHAR(100)' },
  email: { label: 'Email address', group: 'People', value: 'string', sql: 'VARCHAR(255)' },
  username: { label: 'Username', group: 'People', value: 'string', sql: 'VARCHAR(50)' },
  phone: { label: 'Phone number', group: 'People', value: 'string', sql: 'VARCHAR(20)' },
  jobTitle: { label: 'Job title', group: 'People', value: 'string', sql: 'VARCHAR(100)' },
  company: { label: 'Company', group: 'People', value: 'string', sql: 'VARCHAR(100)' },
  street: { label: 'Street address', group: 'Places', value: 'string', sql: 'VARCHAR(255)' },
  city: { label: 'City', group: 'Places', value: 'string', sql: 'VARCHAR(100)' },
  region: { label: 'State or region', group: 'Places', value: 'string', sql: 'VARCHAR(100)' },
  postcode: { label: 'Postcode', group: 'Places', value: 'string', sql: 'VARCHAR(20)' },
  country: { label: 'Country', group: 'Places', value: 'string', sql: 'VARCHAR(100)' },
  latitude: { label: 'Latitude', group: 'Places', value: 'number', sql: 'DECIMAL(9, 6)' },
  longitude: { label: 'Longitude', group: 'Places', value: 'number', sql: 'DECIMAL(9, 6)' },
  productName: { label: 'Product name', group: 'Shopping', value: 'string', sql: 'VARCHAR(255)' },
  category: { label: 'Category', group: 'Shopping', value: 'string', sql: 'VARCHAR(50)' },
  price: { label: 'Price', group: 'Shopping', value: 'number', sql: 'DECIMAL(10, 2)', param: { label: 'Range', placeholder: '5 to 500', value: '5 to 500' } },
  currency: { label: 'Currency code', group: 'Shopping', value: 'string', sql: 'CHAR(3)' },
  sku: { label: 'Product code (SKU)', group: 'Shopping', value: 'string', sql: 'VARCHAR(20)' },
  orderId: { label: 'Order number', group: 'Shopping', value: 'string', sql: 'VARCHAR(20)', param: { label: 'First number', placeholder: '10001', value: '10001' } },
  status: { label: 'Order status', group: 'Shopping', value: 'string', sql: 'VARCHAR(20)' },
  rating: { label: 'Rating', group: 'Shopping', value: 'number', sql: 'DECIMAL(2, 1)', param: { label: 'Range', placeholder: '1 to 5', value: '1 to 5' } },
  color: { label: 'Colour', group: 'Shopping', value: 'string', sql: 'VARCHAR(30)' },
  id: { label: 'Row number (ID)', group: 'Numbers and dates', value: 'number', sql: 'INTEGER', param: { label: 'Start at', placeholder: '1', value: '1' } },
  integer: { label: 'Whole number', group: 'Numbers and dates', value: 'number', sql: 'INTEGER', param: { label: 'Range', placeholder: '1 to 100', value: '1 to 100' } },
  decimal: { label: 'Decimal number', group: 'Numbers and dates', value: 'number', sql: 'DECIMAL(12, 2)', param: { label: 'Range', placeholder: '0 to 100', value: '0 to 100' } },
  boolean: { label: 'True or false', group: 'Numbers and dates', value: 'boolean', sql: 'BOOLEAN', param: { label: 'Share that is true', placeholder: '50%', value: '50%' } },
  date: { label: 'Date', group: 'Numbers and dates', value: 'string', sql: 'DATE', param: { label: 'Range', placeholder: '2023-01-01 to 2025-12-31', value: '2023-01-01 to 2025-12-31' } },
  datetime: { label: 'Date and time', group: 'Numbers and dates', value: 'string', sql: 'TIMESTAMP', param: { label: 'Range', placeholder: '2023-01-01 to 2025-12-31', value: '2023-01-01 to 2025-12-31' } },
  word: { label: 'Word', group: 'Text', value: 'string', sql: 'VARCHAR(30)' },
  title: { label: 'Title', group: 'Text', value: 'string', sql: 'VARCHAR(255)' },
  slug: { label: 'Slug (from the title)', group: 'Text', value: 'string', sql: 'VARCHAR(255)' },
  sentence: { label: 'Sentence', group: 'Text', value: 'string', sql: 'VARCHAR(500)' },
  paragraph: { label: 'Paragraph', group: 'Text', value: 'string', sql: 'TEXT' },
  tags: { label: 'Tags', group: 'Text', value: 'string', sql: 'VARCHAR(255)', param: { label: 'How many', placeholder: '1 to 3', value: '1 to 3' } },
  uuid: { label: 'UUID', group: 'Web', value: 'string', sql: 'CHAR(36)' },
  url: { label: 'Web address', group: 'Web', value: 'string', sql: 'VARCHAR(255)' },
  ipv4: { label: 'IP address', group: 'Web', value: 'string', sql: 'VARCHAR(15)' },
  oneOf: { label: 'One of a list', group: 'Your own', value: 'string', sql: 'VARCHAR(100)', param: { label: 'Values, separated by commas', placeholder: 'small, medium, large', value: 'small, medium, large' } },
};

export const FIELD_GROUPS = ['People', 'Places', 'Shopping', 'Numbers and dates', 'Text', 'Web', 'Your own'] as const;

export interface MockField { name: string; type: FieldType; param: string }

const f = (name: string, type: FieldType, param = FIELD_TYPES[type].param?.value ?? ''): MockField => ({ name, type, param });

export type PresetId = 'users' | 'orders' | 'products' | 'addresses' | 'posts';
export const PRESETS: Record<PresetId, { label: string; table: string; fields: MockField[] }> = {
  users: { label: 'Users', table: 'users', fields: [
    f('id', 'id'), f('first_name', 'firstName'), f('last_name', 'lastName'), f('email', 'email'), f('username', 'username'), f('phone', 'phone'),
    f('city', 'city'), f('country', 'country'), f('signed_up', 'datetime'), f('is_active', 'boolean', '80%'),
  ] },
  orders: { label: 'Orders', table: 'orders', fields: [
    f('order_number', 'orderId'), f('customer', 'fullName'), f('email', 'email'), f('product', 'productName'), f('quantity', 'integer', '1 to 5'),
    f('unit_price', 'price'), f('currency', 'oneOf', 'USD'), f('status', 'status'), f('ordered_at', 'datetime'), f('ship_to_city', 'city'),
  ] },
  products: { label: 'Products', table: 'products', fields: [
    f('id', 'id'), f('sku', 'sku'), f('name', 'productName'), f('category', 'category'), f('price', 'price'), f('stock', 'integer', '0 to 500'),
    f('rating', 'rating'), f('colour', 'color'), f('available', 'boolean', '85%'),
  ] },
  addresses: { label: 'Addresses', table: 'addresses', fields: [
    f('id', 'id'), f('name', 'fullName'), f('street', 'street'), f('city', 'city'), f('region', 'region'), f('postcode', 'postcode'),
    f('country', 'country'), f('latitude', 'latitude'), f('longitude', 'longitude'),
  ] },
  posts: { label: 'Blog posts', table: 'blog_posts', fields: [
    f('id', 'id'), f('title', 'title'), f('slug', 'slug'), f('author', 'fullName'), f('published_on', 'date'), f('tags', 'tags'),
    f('summary', 'sentence'), f('body', 'paragraph'), f('views', 'integer', '0 to 50000'), f('is_published', 'boolean', '75%'),
  ] },
};

// ---------- reading the settings ----------

const RANGE = /^\s*(-?[\d.]+|\d{4}-\d{2}-\d{2})\s*(?:to|\.\.|–|—)\s*(-?[\d.]+|\d{4}-\d{2}-\d{2})\s*$/i;

/** "5 to 500" → [5, 500] (either order); null when it is not two numbers. */
export function numberRange(s: string): [number, number] | null {
  const m = RANGE.exec(s);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a <= b ? [a, b] : [b, a];
}

/** "2023-01-01 to 2025-12-31" → the two days as milliseconds (UTC midnight). */
export function dateRange(s: string): [number, number] | null {
  const m = RANGE.exec(s);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(m[1]) || !/^\d{4}-\d{2}-\d{2}$/.test(m[2])) return null;
  const a = Date.parse(`${m[1]}T00:00:00Z`), b = Date.parse(`${m[2]}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return a <= b ? [a, b] : [b, a];
}

/** A setting read once for all rows. */
type Prepared =
  | { kind: 'range'; lo: number; hi: number }
  | { kind: 'list'; items: string[] }
  | { kind: 'share'; p: number }
  | { kind: 'start'; n: number }
  | { kind: 'none' };

/** Reads a field's setting, or says what is wrong with it. */
export function readParam(field: MockField): Prepared | string {
  const info = FIELD_TYPES[field.type];
  if (!info.param) return { kind: 'none' };
  const p = field.param.trim();
  switch (field.type) {
    case 'date': case 'datetime': {
      const r = dateRange(p);
      return r ? { kind: 'range', lo: r[0], hi: r[1] } : 'Write the range as two dates, for example 2023-01-01 to 2025-12-31.';
    }
    case 'boolean': {
      const n = Number(p.replace('%', ''));
      return p && Number.isFinite(n) && n >= 0 && n <= 100 ? { kind: 'share', p: n / 100 } : 'Write a share from 0% to 100%, for example 50%.';
    }
    case 'id': case 'orderId': {
      const n = Number(p);
      return p && Number.isInteger(n) && Math.abs(n) <= 1e12 ? { kind: 'start', n } : 'Write a whole number, for example 1.';
    }
    case 'oneOf': {
      const items = p.split(',').map((s) => s.trim()).filter(Boolean);
      return items.length ? { kind: 'list', items } : 'Write at least one value. Separate values with commas.';
    }
    default: {
      const r = numberRange(p);
      if (!r) return `Write the range as two numbers, for example ${info.param.placeholder}.`;
      if (field.type === 'tags' && (r[0] < 0 || r[1] > 10)) return 'Use from 0 to 10 tags.';
      if ((field.type === 'integer' || field.type === 'tags') && Math.ceil(r[0]) > Math.floor(r[1])) return `There is no whole number from ${r[0]} to ${r[1]}.`;
      if (Math.abs(r[0]) > 1e12 || Math.abs(r[1]) > 1e12) return 'Use numbers between -1,000,000,000,000 and 1,000,000,000,000.';
      return { kind: 'range', lo: r[0], hi: r[1] };
    }
  }
}

/** Problems with the field list, each naming its field, or none. */
export function checkFields(fields: MockField[]): string[] {
  const out: string[] = [];
  if (!fields.length) out.push('Add at least one field.');
  const seen = new Set<string>();
  fields.forEach((fd, i) => {
    const name = fd.name.trim();
    const label = name || `Field ${i + 1}`;
    if (!name) out.push(`Field ${i + 1} needs a name.`);
    else if (seen.has(name.toLowerCase())) out.push(`Two fields are called ${name}. Give each field its own name.`);
    seen.add(name.toLowerCase());
    const p = readParam(fd);
    if (typeof p === 'string') out.push(`${label}: ${p}`);
  });
  return out;
}

// ---------- making values ----------

export type MockValue = string | number | boolean;

/** Letters without accents, for email addresses and usernames: "Zoë" → "zoe". */
export const ascii = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

const pad2 = (n: number) => String(n).padStart(2, '0');
const isoDay = (ms: number) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
const isoTime = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** A postcode from a pattern: 9 is a digit, A a letter, the rest stays. Short patterns are filled to five digits. */
function postcodeFrom(r: Rand, pattern: string): string {
  const full = /^\d+$/.test(pattern) && pattern.length < 5 ? pattern + '9'.repeat(5 - pattern.length) : pattern;
  let fixed = /^\d+$/.test(pattern) ? pattern.length : 0;
  let out = '';
  for (const ch of full) {
    if (fixed > 0) { out += ch; fixed--; continue; }
    out += ch === '9' ? String(int(r, 0, 9)) : ch === 'A' ? String.fromCharCode(65 + int(r, 0, 25)) : ch;
  }
  return out;
}

function words(r: Rand, n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(pick(r, WORDS));
  return out;
}
function sentence(r: Rand): string {
  return `${capital(words(r, int(r, 7, 14)).join(' '))}.`;
}
function titleText(r: Rand): string {
  const small = new Set(['a', 'about', 'after', 'along', 'from', 'into', 'over', 'through', 'under', 'with', 'when', 'where', 'while']);
  return words(r, int(r, 3, 7)).map((w, i) => (i > 0 && small.has(w) ? w : capital(w))).join(' ');
}
export const slugify = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** What a row shares between its fields: one person, one place, one title. Each is made the first time it is needed. */
interface RowContext {
  person(): { first: string; last: string };
  place(): (typeof PLACES)[number];
  title(): string;
}

function rowContext(seed: number, row: number): RowContext {
  let person: { first: string; last: string } | undefined, place: (typeof PLACES)[number] | undefined, title: string | undefined;
  return {
    person: () => { if (!person) { const r = mulberry32(mix(mix(seed, row), 1)); person = { first: pick(r, FIRST_NAMES), last: pick(r, LAST_NAMES) }; } return person; },
    place: () => { if (!place) { const r = mulberry32(mix(mix(seed, row), 2)); place = pick(r, PLACES); } return place; },
    title: () => { if (title === undefined) title = titleText(mulberry32(mix(mix(seed, row), 3))); return title; },
  };
}

/** One value. `r` is this cell's own random source. */
function makeValue(type: FieldType, p: Prepared, r: Rand, row: number, ctx: RowContext): MockValue {
  const range = p.kind === 'range' ? p : { lo: 0, hi: 100 };
  switch (type) {
    case 'id': return (p.kind === 'start' ? p.n : 1) + row;
    case 'orderId': return `ORD-${(p.kind === 'start' ? p.n : 10001) + row}`;
    case 'uuid': {
      const h = Array.from({ length: 32 }, () => int(r, 0, 15).toString(16));
      h[12] = '4';
      h[16] = (8 + int(r, 0, 3)).toString(16);
      const s = h.join('');
      return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
    }
    case 'firstName': return ctx.person().first;
    case 'lastName': return ctx.person().last;
    case 'fullName': { const pp = ctx.person(); return `${pp.first} ${pp.last}`; }
    case 'email': {
      const pp = ctx.person();
      const style = int(r, 0, 3);
      const local = style === 0 ? `${ascii(pp.first)}.${ascii(pp.last)}` : style === 1 ? `${ascii(pp.first)}${ascii(pp.last)}` : style === 2 ? `${ascii(pp.first).charAt(0)}${ascii(pp.last)}` : `${ascii(pp.first)}.${ascii(pp.last)}${int(r, 1, 99)}`;
      return `${local}@${pick(r, EMAIL_DOMAINS)}`;
    }
    case 'username': {
      const pp = ctx.person();
      return int(r, 0, 1) ? `${ascii(pp.first)}_${ascii(pp.last).slice(0, 3)}${int(r, 1, 999)}` : `${ascii(pp.first)}${ascii(pp.last).charAt(0)}${int(r, 10, 99)}`;
    }
    case 'phone': return `+1 ${pick(r, AREA_CODES)}-555-01${pad2(int(r, 0, 99))}`;
    case 'jobTitle': return pick(r, JOB_TITLES);
    case 'company': { const end = pick(r, COMPANY_ENDS); return `${pick(r, COMPANY_FIRST)} ${pick(r, COMPANY_SECOND)}${end ? ` ${end}` : ''}`; }
    case 'street': return `${int(r, 1, 250)} ${pick(r, STREET_NAMES)} ${pick(r, STREET_TYPES)}`;
    case 'city': return ctx.place()[0];
    case 'region': return ctx.place()[1];
    case 'country': return ctx.place()[2];
    case 'postcode': return postcodeFrom(r, ctx.place()[3]);
    // Within about 10 km of the city's centre.
    case 'latitude': return round(ctx.place()[4] + (r() - 0.5) * 0.18, 6);
    case 'longitude': return round(ctx.place()[5] + (r() - 0.5) * 0.18, 6);
    case 'productName': return `${pick(r, PRODUCT_ADJECTIVES)} ${pick(r, PRODUCT_MATERIALS)} ${pick(r, PRODUCT_NOUNS)}`;
    case 'category': return pick(r, CATEGORIES);
    case 'price': {
      // Prices end in .99, .49 or .00 most of the time, as in a real shop.
      const whole = int(r, Math.floor(range.lo), Math.max(Math.floor(range.lo), Math.ceil(range.hi) - 1));
      const cents = pick(r, [0.99, 0.99, 0.49, 0, 0.5, 0.95]);
      return Math.min(range.hi, Math.max(range.lo, round(whole + cents, 2)));
    }
    case 'currency': return pick(r, CURRENCIES);
    case 'sku': return `${pick(r, CATEGORIES).slice(0, 3).toUpperCase()}-${String(int(r, 0, 99999)).padStart(5, '0')}`;
    case 'status': return weighted(r, ORDER_STATUSES);
    case 'rating': return round(range.lo + r() * (range.hi - range.lo), 1);
    case 'color': return pick(r, COLORS);
    case 'integer': return int(r, Math.ceil(range.lo), Math.floor(range.hi));
    case 'decimal': return round(range.lo + r() * (range.hi - range.lo), 2);
    case 'boolean': return r() < (p.kind === 'share' ? p.p : 0.5);
    case 'date': return isoDay(range.lo + Math.floor(r() * ((range.hi - range.lo) / 86_400_000 + 1)) * 86_400_000);
    case 'datetime': return isoTime(range.lo + Math.floor(r() * (range.hi - range.lo + 86_400_000) / 1000) * 1000);
    case 'word': return pick(r, WORDS);
    case 'title': return ctx.title();
    case 'slug': return slugify(ctx.title());
    case 'sentence': return sentence(r);
    case 'paragraph': return Array.from({ length: int(r, 3, 5) }, () => sentence(r)).join(' ');
    case 'tags': {
      const n = int(r, Math.ceil(range.lo), Math.floor(range.hi));
      const out = new Set<string>();
      while (out.size < Math.min(n, TAGS.length)) out.add(pick(r, TAGS));
      return [...out].join(';');
    }
    case 'url': return `https://${pick(r, ['example.com', 'example.org', 'example.net'])}/${slugify(words(r, int(r, 1, 3)).join(' '))}`;
    case 'ipv4': return `${pick(r, ['192.0.2', '198.51.100', '203.0.113'])}.${int(r, 1, 254)}`;
    case 'oneOf': return p.kind === 'list' ? pick(r, p.items) : '';
  }
}

/** Fields whose values must not repeat: a repeat gets a number added (anna.lee@…, anna.lee2@…). */
const UNIQUE: Partial<Record<FieldType, (v: string, n: number) => string>> = {
  email: (v, n) => v.replace('@', `${n}@`),
  username: (v, n) => `${v}${n}`,
  sku: (v, n) => `${v}-${n}`,
  slug: (v, n) => `${v}-${n}`,
};

export const MAX_ROWS = 10_000;

/**
 * The rows for a field list. The same seed, fields and row number always give the same values, so the first
 * rows stay the same when more are asked for. Fields with a setting that cannot be read are left empty.
 */
export function generateRows(fields: MockField[], count: number, seed: string): MockValue[][] {
  const s = hash32(seed);
  const n = Math.max(0, Math.min(MAX_ROWS, Math.floor(count)));
  const params = fields.map(readParam);
  const salts = fields.map((fd, i) => mix(hash32(`${fd.type}:${fd.name}`), i));
  const seen = fields.map((fd) => (UNIQUE[fd.type] ? new Map<string, number>() : null));
  const rows: MockValue[][] = new Array(n);
  for (let row = 0; row < n; row++) {
    const ctx = rowContext(s, row);
    const out: MockValue[] = new Array(fields.length);
    for (let c = 0; c < fields.length; c++) {
      const p = params[c];
      if (typeof p === 'string') { out[c] = ''; continue; }
      let v = makeValue(fields[c].type, p, mulberry32(mix(mix(s, row), salts[c])), row, ctx);
      const used = seen[c];
      if (used && typeof v === 'string') {
        const times = used.get(v) ?? 0;
        used.set(v, times + 1);
        if (times) { let k = times + 1; while (used.has(UNIQUE[fields[c].type]!(v, k))) k++; v = UNIQUE[fields[c].type]!(v, k); used.set(v, 1); }
      }
      out[c] = v;
    }
    rows[row] = out;
  }
  return rows;
}

// ---------- writing it out ----------

export type MockFormat = 'json' | 'csv' | 'sql' | 'ts';
export const FORMAT_EXT: Record<MockFormat, string> = { json: 'json', csv: 'csv', sql: 'sql', ts: 'ts' };

const names = (fields: MockField[]) => fields.map((fd) => fd.name.trim());

export function toJson(fields: MockField[], rows: MockValue[][]): string {
  const keys = names(fields);
  const objects = rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i]])));
  return `${JSON.stringify(objects, null, 2)}\n`;
}

export function toCsvText(fields: MockField[], rows: MockValue[][]): string {
  const line = (r: MockValue[] | string[]) => r.map((v) => csvCell(String(v))).join(',');
  return `${[line(names(fields)), ...rows.map(line)].join('\r\n')}\r\n`;
}

/** A name for SQL: as it is when it is plain letters, digits and underscores, otherwise in double quotes. */
export const sqlName = (s: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`);
const sqlValue = (v: MockValue) => (typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : `'${v.replace(/'/g, "''")}'`);

/** INSERT statements of up to 500 rows each, with an optional CREATE TABLE first. */
export function toSql(fields: MockField[], rows: MockValue[][], table: string, create = true): string {
  const t = sqlName(table.trim() || 'mock_data');
  const cols = names(fields).map(sqlName);
  const out: string[] = [];
  if (create) {
    const defs = fields.map((fd, i) => `  ${cols[i]} ${FIELD_TYPES[fd.type].sql}${fd.type === 'id' && i === 0 ? ' PRIMARY KEY' : ''}`);
    out.push(`CREATE TABLE ${t} (\n${defs.join(',\n')}\n);\n`);
  }
  for (let i = 0; i < rows.length; i += 500) {
    const values = rows.slice(i, i + 500).map((r) => `  (${r.map(sqlValue).join(', ')})`);
    out.push(`INSERT INTO ${t} (${cols.join(', ')}) VALUES\n${values.join(',\n')};\n`);
  }
  return out.join('\n');
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const tsKey = (k: string) => (IDENT.test(k) ? k : JSON.stringify(k));

/** "blog_posts" → "BlogPost", "addresses" → "Address", "categories" → "Category". */
export function typeName(table: string): string {
  const words = (table.trim() || 'mock data').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ');
  let last = words[words.length - 1];
  if (/ies$/i.test(last)) last = last.replace(/ies$/i, 'y');
  else if (/(ss|x|z|ch|sh|atus|irus|ampus)es$/i.test(last)) last = last.replace(/es$/i, '');
  else if (/[^s]s$/i.test(last)) last = last.slice(0, -1);
  words[words.length - 1] = last;
  const name = words.map(capital).join('');
  return /^\d/.test(name) ? `T${name}` : name || 'Row';
}
/** Words a JavaScript variable cannot be called. */
const RESERVED = new Set(('await break case catch class const continue debugger default delete do else enum export extends false finally for '
  + 'function if implements import in instanceof interface let new null package private protected public return static super switch this throw '
  + 'true try typeof var void while with yield').split(' '));

/** "blog_posts" → "blogPosts"; "default" → "defaultRows", since a variable cannot have a reserved name. */
export function variableName(table: string): string {
  const words = (table.trim() || 'mock data').replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const name = words.map((w, i) => (i ? capital(w.toLowerCase()) : w.toLowerCase())).join('');
  if (RESERVED.has(name)) return `${name}Rows`;
  return /^\d/.test(name) || !name ? `rows${capital(name)}` : name;
}

/** A TypeScript interface and a typed array, one object per line. */
export function toTs(fields: MockField[], rows: MockValue[][], table: string): string {
  const keys = names(fields);
  const type = typeName(table);
  const fieldsTs = fields.map((fd, i) => `  ${tsKey(keys[i])}: ${FIELD_TYPES[fd.type].value};`);
  const lines = rows.map((r) => `  { ${keys.map((k, i) => `${tsKey(k)}: ${JSON.stringify(r[i])}`).join(', ')} },`);
  return `export interface ${type} {\n${fieldsTs.join('\n')}\n}\n\nexport const ${variableName(table)}: ${type}[] = [\n${lines.join('\n')}\n];\n`;
}

/** The rows in a chosen format. */
export function formatRows(format: MockFormat, fields: MockField[], rows: MockValue[][], table: string, create = true): string {
  if (format === 'json') return toJson(fields, rows);
  if (format === 'csv') return toCsvText(fields, rows);
  if (format === 'sql') return toSql(fields, rows, table, create);
  return toTs(fields, rows, table);
}
