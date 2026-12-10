// Mock CSV Generator: a field list ("email: email", "seats: int 1..50") turned into rows of made-up data.
// A seed makes the same rows every time. The word lists are short and written for this tool; every email
// uses a domain reserved for examples (example.com, example.org, example.net).

/** sfc32: a small, fast generator with a 128-bit state. Good for test data, not for secrets. */
export function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b | 0) + d | 0;
    d = d + 1 | 0;
    a = b ^ (b >>> 9);
    b = c + (c << 3) | 0;
    c = (c << 21) | (c >>> 11);
    c = c + t | 0;
    return (t >>> 0) / 4294967296;
  };
}

/** Four 32-bit numbers from a text seed (cyrb128), so "demo" always gives the same rows. */
export function seedFrom(text: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export const FIRST = [
  'Ana', 'Ben', 'Chloe', 'Dmitri', 'Elena', 'Farah', 'George', 'Hana', 'Ivan', 'Jasmine', 'Kofi', 'Lena', 'Mateo', 'Nadia', 'Omar',
  'Priya', 'Quentin', 'Rosa', 'Samuel', 'Tara', 'Umar', 'Vera', 'William', 'Ximena', 'Yusuf', 'Zoë', 'Aiko', 'Bruno', 'Camila', 'Daniel',
  'Esther', 'Felix', 'Grace', 'Hugo', 'Ingrid', 'José', 'Kai', 'Leila', 'Marco', 'Nora', 'Oscar', 'Paula', 'Rahul', 'Sofia', 'Tomás',
  'Uma', 'Victor', 'Wen', 'Yara', 'Zain',
];
export const LAST = [
  'Adeyemi', 'Bauer', 'Castillo', 'Dubois', 'Eriksen', 'Fischer', 'García', 'Hughes', 'Ito', 'Jensen', 'Kowalski', 'Lindqvist', 'Moreau',
  'Nakamura', 'Okafor', 'Petrov', 'Quinn', 'Rossi', 'Schmidt', 'Tanaka', 'Usman', 'Varga', 'Walsh', 'Xu', 'Yilmaz', 'Zhang', 'Andersen',
  'Brennan', 'Costa', 'Dlamini', 'Evans', 'Fernández', 'Gupta', 'Haddad', 'Iyer', 'Jovanović', 'Kim', 'López', 'Mensah', 'Novak',
  "O'Neill", 'Patel', 'Reyes', 'Silva', 'Torres', 'Van Dijk', 'Weber', 'Young', 'Ziegler', 'Murphy',
];
/** City and its country, kept together so a row never puts Lyon in Peru. */
export const PLACES: [city: string, country: string][] = [
  ['Lisbon', 'Portugal'], ['Porto', 'Portugal'], ['Madrid', 'Spain'], ['Valencia', 'Spain'], ['Lyon', 'France'], ['Paris', 'France'],
  ['Hamburg', 'Germany'], ['Munich', 'Germany'], ['Milan', 'Italy'], ['Naples', 'Italy'], ['Utrecht', 'Netherlands'], ['Ghent', 'Belgium'],
  ['Kraków', 'Poland'], ['Brno', 'Czechia'], ['Aarhus', 'Denmark'], ['Gothenburg', 'Sweden'], ['Bergen', 'Norway'], ['Tampere', 'Finland'],
  ['Cork', 'Ireland'], ['Leeds', 'United Kingdom'], ['Glasgow', 'United Kingdom'], ['Toronto', 'Canada'], ['Halifax', 'Canada'],
  ['Denver', 'United States'], ['Austin', 'United States'], ['Portland', 'United States'], ['Monterrey', 'Mexico'], ['Bogotá', 'Colombia'],
  ['Lima', 'Peru'], ['Córdoba', 'Argentina'], ['Curitiba', 'Brazil'], ['Valparaíso', 'Chile'], ['Nairobi', 'Kenya'], ['Accra', 'Ghana'],
  ['Lagos', 'Nigeria'], ['Durban', 'South Africa'], ['Marrakesh', 'Morocco'], ['Izmir', 'Türkiye'], ['Pune', 'India'], ['Kochi', 'India'],
  ['Osaka', 'Japan'], ['Busan', 'South Korea'], ['Taipei', 'Taiwan'], ['Penang', 'Malaysia'], ['Cebu', 'Philippines'], ['Da Nang', 'Vietnam'],
  ['Perth', 'Australia'], ['Hobart', 'Australia'], ['Wellington', 'New Zealand'], ['Reykjavík', 'Iceland'],
];
const COMPANY_A = ['Amber', 'Birch', 'Cedar', 'Copper', 'Delta', 'Ember', 'Fern', 'Granite', 'Harbor', 'Iris', 'Juniper', 'Kestrel', 'Linden',
  'Maple', 'Northgate', 'Oakridge', 'Pinecrest', 'Quarry', 'Riverbend', 'Slate', 'Summit', 'Tidewater', 'Willow', 'Yellowfin', 'Zephyr'];
const COMPANY_B = ['Labs', 'Works', 'Partners', 'Studio', 'Supply', 'Systems', 'Analytics', 'Foods', 'Logistics', 'Health', 'Media', 'Energy',
  'Group', 'Outfitters', 'Robotics', 'Design', 'Freight', 'Bakery', 'Software', 'Consulting'];
const DOMAINS = ['example.com', 'example.org', 'example.net'];

export const TYPES = ['row', 'name', 'first', 'last', 'email', 'int', 'price', 'date', 'oneOf', 'uuid', 'city', 'country', 'company', 'bool'] as const;
export type FieldType = typeof TYPES[number];
export interface Field { name: string; type: FieldType; a: number; b: number; options: string[] }

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const parseDay = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return NaN;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isoDay(t) === s.trim() ? t : NaN;
};
/** "1..100", "1-100", "-5..5", "5 to 10". */
const RANGE = /^(-?\d+(?:\.\d+)?)\s*(?:\.\.|to|-)\s*(-?\d+(?:\.\d+)?)$/i;

/** 10,000 rows of 100 fields is already about 10 MB of CSV. */
export const MAX_FIELDS = 100;

export type Schema = { fields: Field[]; error?: undefined } | { fields?: undefined; error: string; line: number };

/**
 * Reads the field list, one field per line: "column: type arguments", or just a type ("email").
 * int, price and date take a range ("1..100", "2024-01-01..2024-12-31"); oneOf takes choices ("a, b, c" or "a | b").
 */
export function parseSchema(text: string): Schema {
  const fields: Field[] = [];
  const lines = text.split(/\r\n|\n|\r/);
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li].trim();
    if (!raw || raw.startsWith('#')) continue;
    const line = li + 1;
    // "seats: int 1..50", "seats int 1..50", or a type alone ("email"), which also names the column.
    const colon = raw.indexOf(':');
    const first = raw.split(/\s+/)[0];
    const isType = (w: string) => TYPES.some((t) => t.toLowerCase() === w.toLowerCase());
    const name = (colon !== -1 ? raw.slice(0, colon) : first).trim();
    const spec = (colon !== -1 ? raw.slice(colon + 1) : isType(first) ? raw : raw.slice(first.length)).trim();
    const word = spec.split(/\s+/)[0] ?? '';
    const rest = spec.slice(word.length).trim();
    const type = TYPES.find((t) => t.toLowerCase() === word.toLowerCase());
    if (!name) return { error: `Line ${line} has no column name before the colon.`, line };
    if (!type) return { error: `Line ${line}: “${word || spec}” is not a field type. Use one of: ${TYPES.join(', ')}.`, line };
    const f: Field = { name, type, a: 0, b: 0, options: [] };
    if (type === 'int' || type === 'price') {
      const m = RANGE.exec(rest);
      if (rest && !m) return { error: `Line ${line}: write the range as two numbers, such as ${type} 1..100.`, line };
      [f.a, f.b] = m ? [Number(m[1]), Number(m[2])] : type === 'int' ? [1, 1000] : [1, 500];
      if (f.a > f.b) [f.a, f.b] = [f.b, f.a];
      // Past these, numbers lose digits (or print as 1e+21).
      const top = type === 'int' ? Number.MAX_SAFE_INTEGER : 1e13;
      if (Math.abs(f.a) > top || Math.abs(f.b) > top) return { error: `Line ${line}: keep the range between -${top.toLocaleString('en-US')} and ${top.toLocaleString('en-US')}.`, line };
      if (type === 'int' && Math.ceil(f.a) > Math.floor(f.b)) return { error: `Line ${line}: there is no whole number from ${f.a} to ${f.b}. Use a wider range, or price for decimals.`, line };
    } else if (type === 'date') {
      const parts = rest ? rest.split(/\s*(?:\.\.|\bto\b)\s*/i) : [];
      if (rest && parts.length !== 2) return { error: `Line ${line}: write the dates as a range, such as date 2024-01-01..2024-12-31.`, line };
      const [x, y] = parts.length === 2 ? [parseDay(parts[0]), parseDay(parts[1])] : [Date.UTC(2020, 0, 1), Date.UTC(2025, 11, 31)];
      if (Number.isNaN(x) || Number.isNaN(y)) return { error: `Line ${line}: dates must be real dates written as YYYY-MM-DD.`, line };
      [f.a, f.b] = x <= y ? [x, y] : [y, x];
    } else if (type === 'oneOf') {
      f.options = rest.split(rest.includes('|') ? '|' : ',').map((s) => s.trim()).filter(Boolean);
      if (!f.options.length) return { error: `Line ${line}: list the choices after oneOf, such as oneOf red, green, blue.`, line };
    } else if (type === 'row') {
      f.a = /^-?\d+$/.test(rest) ? Number(rest) : 1;
    }
    fields.push(f);
    if (fields.length > MAX_FIELDS) return { error: `Use at most ${MAX_FIELDS} fields.`, line };
  }
  if (!fields.length) return { error: 'Add at least one field, such as “email: email”.', line: 1 };
  return { fields };
}

const FOLD: Record<string, string> = { ø: 'o', æ: 'ae', ß: 'ss', đ: 'd', ł: 'l', ı: 'i' };
/** "José" → "jose", "O'Neill" → "oneill", "Van Dijk" → "vandijk". */
export const asciiName = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u00f8\u00e6\u00df\u0111\u0142\u0131]/g, (c) => FOLD[c] ?? c).replace(/[^a-z]/g, '');

/** Rows of made-up values for the fields. `random` gives numbers in [0, 1). */
export function mockRows(fields: Field[], count: number, random: () => number): string[][] {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const between = (a: number, b: number) => a + Math.floor(random() * (b - a + 1));
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('');
  const rows: string[][] = [];
  for (let r = 0; r < count; r++) {
    // A person and a place per row, made only when a field needs them, so the name and the email agree.
    let person: { first: string; last: string } | null = null;
    let place: [string, string] | null = null;
    const who = () => (person ??= { first: pick(FIRST), last: pick(LAST) });
    const where = () => (place ??= pick(PLACES));
    rows.push(fields.map((f) => {
      switch (f.type) {
        case 'row': return String(f.a + r);
        case 'name': return `${who().first} ${who().last}`;
        case 'first': return who().first;
        case 'last': return who().last;
        case 'email': {
          const p = who();
          const first = asciiName(p.first), last = asciiName(p.last);
          const user = [`${first}.${last}`, `${first}${last}`, `${first[0]}${last}`, `${first}_${last}`, `${first}${between(1, 99)}`][Math.floor(random() * 5)];
          return `${user}@${pick(DOMAINS)}`;
        }
        case 'int': return String(between(Math.ceil(f.a), Math.floor(f.b)));
        case 'price': {
          const lo = Math.round(f.a * 100), hi = Math.round(f.b * 100);
          return (between(lo, hi) / 100).toFixed(2);
        }
        case 'date': return isoDay(f.a + between(0, Math.round((f.b - f.a) / DAY)) * DAY);
        case 'oneOf': return pick(f.options);
        case 'uuid': {
          const h = hex(32).split('');
          h[12] = '4';
          h[16] = '89ab'[Math.floor(random() * 4)];
          const s = h.join('');
          return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
        }
        case 'city': return where()[0];
        case 'country': return where()[1];
        case 'company': return `${pick(COMPANY_A)} ${pick(COMPANY_B)}`;
        case 'bool': return random() < 0.5 ? 'true' : 'false';
        default: return '';
      }
    }));
  }
  return rows;
}
