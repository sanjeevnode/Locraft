// Engines for src/tools/more/dev-security.ts: keys and secrets. HMACs, JWTs, text encryption and random
// generators, all with Web Crypto and the browser's secure random numbers. The helpers (and their tests) live in
// ./lib/dev-security.ts. The 2FA code generator and the three key generators are hands-on tools in
// src/components/custom/more/. Secrets use the secret() box, so they never reach history, storage or links.
import { area, num, secret, seg, sel, tog, txt } from '../kit';
import { jsonErrorPosition, type TextEngine, type TextResult } from '../text';
import { CHARSETS, strengthLabel } from '../passwords';
import {
  alphabetOf, bigWords, bitsOf, countPins, decodeJwt, decryptSealed, deriveKey, durationWords, encryptText, ENC, fromB64, fromHex,
  hmacKey, InputError, log10IdsForCollision, makePassphrase, makePin, openSealed, passphraseBits, pooledRandom, randomBytes,
  randomString, readPrivateKey, signJwt, toB64, toB64Url, toHex, utf8, verifyJwt, WrongPassphrase, type Bytes, type PrivateKeyInput,
  type VerifyStatus,
} from './lib/dev-security';
import { WORDS } from './lib/dev-security-words';
import { formatBytes } from '@/lib/format';

type Message = NonNullable<TextResult['message']>;
type Row = [string, string];
const bad = (title: string, text?: string): TextResult => ({ message: { tone: 'danger', title, text } });
const info = (title: string, text?: string): Message => ({ tone: 'info', title, text });
/** A clear message for a mistake in the input; anything unexpected is passed on to the runner. */
function fail(e: unknown): TextResult {
  if (e instanceof InputError) return bad(e.title, e.detail);
  throw e;
}
const n = (v: number) => v.toLocaleString('en-US');
/** Bits with one decimal, rounded down so strength is never overstated: 64.97 → "64.9". */
const down1 = (v: number) => (Math.floor(v * 10) / 10).toFixed(1);
const sizeText = (b: number) => `${n(b)} ${b === 1 ? 'byte' : 'bytes'}`;
/** A size short enough for a headline: bytes up to 1 KB, then KB, MB or GB. */
const sizeShort = (b: number) => (b < 1024 ? sizeText(b) : formatBytes(b));
const TEXT_ACCEPT = '.txt,.md,.log,.csv,.json,text/plain';

/** A secret typed as text, hex or Base64, as bytes. */
function secretBytes(value: string, format: string): Bytes {
  if (format === 'hex') return fromHex(value, 'hex key');
  if (format === 'base64') return fromB64(value, 'Base64 key');
  return utf8(value);
}

/** A short time for a headline: "45 s", "59 min", "3 h", "12 days", "2 years". */
function shortSpan(sec: number): string {
  const s = Math.abs(sec);
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 172800) return `${Math.round(s / 3600)} h`;
  if (s < 63072000) return `${Math.round(s / 86400)} days`;
  return `${n(Math.round(s / 31557600))} years`;
}
/** A JWT time (seconds since 1970) as a date and how far off it is. Times a Date cannot hold are shown as they are. */
function when(sec: number, now: number): string {
  if (!Number.isFinite(sec) || Math.abs(sec) > 8.64e12) return `${sec} (beyond any date)`;
  const iso = new Date(Math.floor(sec) * 1000).toISOString().replace('.000Z', 'Z');
  return `${iso} (${sec >= now ? `in ${shortSpan(sec - now)}` : `${shortSpan(now - sec)} ago`})`;
}

// Hex as a UUID: 8-4-4-4-12 for every 16 bytes; a shorter last block stays in one piece.
function uuidStyle(b: Uint8Array): string {
  const hex = toHex(b);
  const blocks: string[] = [];
  for (let i = 0; i < hex.length; i += 32) {
    const h = hex.slice(i, i + 32);
    blocks.push(h.length === 32 ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : h);
  }
  return blocks.join('-');
}

const ENCODINGS: Record<string, (b: Uint8Array) => string> = { hex: toHex, base64: toB64, base64url: toB64Url, uuid: uuidStyle };

/** Longest custom alphabet, in UTF-16 units: enough for any real alphabet, and quick to split into characters. */
const MAX_ALPHABET = 10_000;
/** A whole number from an option, kept within its range (the boxes do this too; old saved settings may not). */
const whole = (v: unknown, min: number, max: number, def: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : def; };

// Character sets for random strings.
const LETTERS = CHARSETS.upper + CHARSETS.lower;
const SETS: Record<string, string> = {
  alnum: LETTERS + CHARSETS.digits,
  letters: LETTERS,
  lower: CHARSETS.lower + CHARSETS.digits,
  digits: CHARSETS.digits,
  symbols: LETTERS + CHARSETS.digits + CHARSETS.symbols,
  hex: '0123456789abcdef',
  base58: '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz',
  urlsafe: `${LETTERS}${CHARSETS.digits}-_`,
};
const NANO: Record<string, string> = {
  urlsafe: `${LETTERS}${CHARSETS.digits}_-`,
  alnum: LETTERS + CHARSETS.digits,
  lower: CHARSETS.lower + CHARSETS.digits,
  nolook: '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz',
  hex: '0123456789abcdef',
};

/** The characters for a generator: a preset, or the person's own list (each character once). */
function chars(preset: Record<string, string>, choice: string, custom: string): { chars: string[]; note?: Message } | TextResult {
  if (choice !== 'custom') return { chars: [...(preset[choice] ?? Object.values(preset)[0])] };
  if (custom.length > MAX_ALPHABET) return bad('Your list of characters is too long', `Use up to ${n(MAX_ALPHABET)} characters. Even 100 different characters give over 6.6 bits each.`);
  const a = alphabetOf(custom);
  if (a.chars.length < 2) return bad('Add at least 2 different characters', 'A string made from one character has no randomness.');
  const notes: string[] = [];
  if (a.repeats) notes.push(`${a.repeats === 1 ? 'A repeated character was' : `${n(a.repeats)} repeated characters were`} counted once: each character is used with the same chance, however often you typed it.`);
  if (a.spaces) notes.push('A space is one of your characters, so it can appear in the results.');
  return { chars: a.chars, note: notes.length ? { tone: 'info', title: 'About your characters', text: notes.join(' ') } : undefined };
}
const isChars = (r: ReturnType<typeof chars>): r is { chars: string[]; note?: Message } => 'chars' in r && Array.isArray(r.chars);

// Times shown for a decoded JWT.
function claimRows(payload: unknown, now: number): Row[] {
  const rows: Row[] = [];
  if (!payload || typeof payload !== 'object') return rows;
  const p = payload as Record<string, unknown>;
  for (const [k, label] of [['sub', 'Subject (sub)'], ['iss', 'Issuer (iss)'], ['aud', 'Audience (aud)']] as const) {
    if (p[k] !== undefined) rows.push([label, typeof p[k] === 'string' ? (p[k] as string) : JSON.stringify(p[k])]);
  }
  for (const [k, label] of [['iat', 'Issued (iat)'], ['nbf', 'Not before (nbf)'], ['exp', 'Expires (exp)']] as const) {
    if (typeof p[k] === 'number') rows.push([label, when(p[k] as number, now)]);
    else if (p[k] !== undefined) rows.push([label, `${JSON.stringify(p[k]).slice(0, 200)} (not a number)`]);
  }
  return rows;
}

const VERDICT: Record<VerifyStatus, { tone: Message['tone']; title: string; stat: string }> = {
  valid: { tone: 'success', title: 'Valid signature', stat: 'Valid' },
  invalid: { tone: 'danger', title: 'Invalid signature', stat: 'Invalid' },
  expired: { tone: 'danger', title: 'Expired', stat: 'Valid' },
  'not-yet-valid': { tone: 'danger', title: 'Not valid yet', stat: 'Valid' },
  'bad-time': { tone: 'danger', title: 'Invalid time claim', stat: 'Valid' },
  'wrong-algorithm': { tone: 'danger', title: 'Wrong algorithm', stat: 'Not checked' },
  unsigned: { tone: 'danger', title: 'Unsigned token refused', stat: 'None' },
  unsupported: { tone: 'danger', title: 'Algorithm not supported', stat: 'Not checked' },
};

// The examples on the JWT and decryption pages, and the secrets they need (shown only with the example).
const SAMPLE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSBMb3ZlbGFjZSIsInJvbGUiOiJhZG1pbiIsImlhdCI6MTc2NzIyNTYwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.OBbadFUh7UmlZMYJflBPbs8bjL_yfT9amprtm8n9jOo';
const SAMPLE_JWT_SECRET = 'locraft-example-secret';
const SAMPLE_SEALED = 'ASFGd7GZU9r5KgAZKs6idbr98YuGmuHImrLJUdYst0VwHpqjYBGLOzpo+6HHDrw/WFbw/+IYlznF/h4H2YEUpBrteUDRUQRCjMzW7HjaufK9J3Nk1QUhRDRly7OqGqPe';
const SAMPLE_PASSPHRASE = 'locraft example';

// The format, in full, so the text can be decrypted with any AES-GCM library (see ENC in ./lib/dev-security.ts).
const FORMAT_ROWS: Row[] = [
  ['Format', 'Standard Base64 of: 1 version byte (1), a 16-byte salt, a 12-byte IV, then the ciphertext with its 16-byte GCM tag at the end'],
  ['Key', 'PBKDF2 with HMAC-SHA-256 over the passphrase as UTF-8, the salt, 600,000 iterations, 32 bytes'],
  ['Cipher', 'AES-256-GCM with the IV and no associated data. The plain text is UTF-8.'],
];

const isHs = (o: Record<string, unknown>) => String(o.alg).startsWith('HS');

export const TEXT_ENGINES: Record<string, () => TextEngine> = {
  'hmac-generator': () => ({
    input: 'text', placeholder: 'Type or paste the message to sign…', sample: 'The quick brown fox jumps over the lazy dog', accept: TEXT_ACCEPT,
    options: [
      secret('secret', 'Secret key', 'The shared secret'),
      seg('keyFormat', 'Key is', 'text', [['text', 'Text'], ['hex', 'Hex'], ['base64', 'Base64']]),
      sel('alg', 'Algorithm', 'SHA-256', [['SHA-1', 'HMAC-SHA-1'], ['SHA-256', 'HMAC-SHA-256'], ['SHA-384', 'HMAC-SHA-384'], ['SHA-512', 'HMAC-SHA-512']]),
      seg('out', 'Output', 'hex', [['hex', 'Hex'], ['base64', 'Base64']]),
    ],
    run: async (s, o) => {
      const secretText = String(o.secret);
      if (!secretText) return s ? { message: info('Enter the secret key', 'The HMAC appears as soon as there is a key. Choose whether the key is plain text, hex or Base64.') } : {};
      try {
        const key = secretBytes(secretText, String(o.keyFormat));
        const alg = String(o.alg);
        const message = utf8(s);
        const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(key, alg), message));
        const note = !s ? info('The message is empty', 'This is the HMAC of no text at all.')
          : alg === 'SHA-1' ? info('HMAC-SHA-1 is for older systems', 'It is still safe for checking messages, but use HMAC-SHA-256 for anything new.') : undefined;
        return {
          output: o.out === 'base64' ? toB64(mac) : toHex(mac), outputName: `hmac-${alg.toLowerCase()}.txt`,
          stats: [['HMAC', `${mac.length * 8} bits`], ['Key', sizeShort(key.length)], ['Message', sizeShort(message.length)]],
          message: note,
        };
      } catch (e) { return fail(e); }
    },
  }),

  'jwt-generator': () => ({
    input: 'text', placeholder: 'Paste the payload: a JSON object of claims, such as {"sub": "123"}', accept: '.json,application/json,text/plain',
    sample: '{\n  "sub": "1234567890",\n  "name": "Ada Lovelace",\n  "role": "admin"\n}',
    options: [
      sel('alg', 'Algorithm', 'HS256', [['HS256', 'HS256 (HMAC with SHA-256)'], ['HS384', 'HS384 (HMAC with SHA-384)'], ['HS512', 'HS512 (HMAC with SHA-512)'], ['RS256', 'RS256 (RSA)'], ['PS256', 'PS256 (RSA-PSS)'], ['ES256', 'ES256 (ECDSA P-256)']]),
      secret('secret', 'Secret', 'The shared secret', 'off', isHs),
      seg('secretFormat', 'Secret is', 'text', [['text', 'Text'], ['base64', 'Base64']], isHs),
      secret('secretKey', 'Private key (PKCS#8 PEM)', '-----BEGIN PRIVATE KEY-----…', 'off', (o) => !isHs(o)),
      txt('kid', 'Key ID (kid)', '', 'Optional', undefined, true),
      tog('iat', 'Add issued at (iat)', true),
      tog('nbf', 'Add not before (nbf)', false),
      tog('exp', 'Add expiry (exp)', true),
      num('minutes', 'Expires in', 1, 525_600, 60, 'min', (o) => Boolean(o.exp)),
    ],
    run: async (s, o) => {
      if (!s.trim()) return {};
      let payload: unknown;
      // Parsed as typed (JSON allows spaces around it), so the line and column of a mistake match the box.
      try { payload = JSON.parse(s); } catch (e) { return bad('The payload is not valid JSON', jsonErrorPosition(s, e)); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return bad('The payload must be a JSON object', 'Put the claims inside { }, for example {"sub": "123", "name": "Ada"}.');
      const alg = String(o.alg);
      const now = Math.floor(Date.now() / 1000);
      const claims: Record<string, unknown> = { ...(payload as Record<string, unknown>) };
      const replaced: string[] = [];
      const put = (k: string, v: number) => { if (k in claims) replaced.push(k); claims[k] = v; };
      if (o.iat) put('iat', now);
      if (o.nbf) put('nbf', now);
      if (o.exp) put('exp', now + whole(o.minutes, 1, 525_600, 60) * 60);
      const kid = String(o.kid).trim();
      const header: Record<string, unknown> = { alg, typ: 'JWT', ...(kid ? { kid } : {}) };
      let key: Bytes | PrivateKeyInput;
      try {
        if (isHs(o)) {
          if (!o.secret) return { message: info('Enter the secret to sign the token', 'Use a long random secret: anyone who knows it can make tokens your system will trust.') };
          key = secretBytes(String(o.secret), String(o.secretFormat));
        } else {
          if (!o.secretKey) return { message: info('Paste the private key to sign the token', `Use a PKCS#8 PEM key, whose first line reads BEGIN PRIVATE KEY. ${alg === 'ES256' ? 'ES256 needs an EC P-256 key.' : `${alg} needs an RSA key.`} The Key Pair Generator can make one. The box hides the key, and line breaks are not needed.`) };
          key = readPrivateKey(String(o.secretKey));
        }
        const token = await signJwt(header, claims, key);
        const rows: Row[] = [['Header', JSON.stringify(header)]];
        const body = JSON.stringify(claims);
        if (body.length <= 2000) rows.push(['Payload', body]);
        if (o.exp) rows.push(['Expires', when(claims.exp as number, now)]);
        const minBytes = Number(alg.slice(2)) / 8;
        let message: Message = info('Signed on this device', 'A JWT is signed, not encrypted: anyone who has the token can read its payload. Keep secrets out of it.');
        if (key instanceof Uint8Array && key.length < minBytes) {
          message = { tone: 'warning', title: 'This secret is short', text: `${alg} should have a secret of at least ${minBytes} bytes (${minBytes * 8} bits); this one has ${key.length}. Use a long random secret, such as one from the Secret Key Generator.` };
        } else if (replaced.length) {
          message = info(`The payload's ${replaced.join(', ')} ${replaced.length === 1 ? 'was' : 'were'} replaced`, 'The switches above set these times. Turn a switch off to keep your own value.');
        }
        return { output: token, outputName: 'token.txt', rows, message };
      } catch (e) { return fail(e); }
    },
  }),

  'jwt-signature-verifier': () => ({
    input: 'text', placeholder: 'Paste a JWT (eyJ…)', sample: SAMPLE_JWT, accept: '.jwt,.txt,text/plain',
    options: [
      seg('keyKind', 'Check with', 'secret', [['secret', 'Secret'], ['public', 'Public key']]),
      secret('secret', 'Secret', 'The shared secret', 'off', (o) => o.keyKind === 'secret'),
      seg('secretFormat', 'Secret is', 'text', [['text', 'Text'], ['base64', 'Base64']], (o) => o.keyKind === 'secret'),
      area('publicKey', 'Public key (PEM, certificate or JWK)', '', '-----BEGIN PUBLIC KEY-----\n…\n-----END PUBLIC KEY-----', 6, true, (o) => o.keyKind === 'public'),
      num('leeway', 'Clock leeway', 0, 3600, 0, 's'),
    ],
    run: async (s, o) => {
      const t = s.trim();
      if (!t) return {};
      const now = Math.floor(Date.now() / 1000);
      let decoded;
      try { decoded = decodeJwt(t); } catch (e) { return fail(e); }
      const output = `// Header\n${JSON.stringify(decoded.header, null, 2)}\n\n// Payload\n${JSON.stringify(decoded.payload, null, 2)}`;
      const rawAlg = decoded.header.alg;
      const alg = typeof rawAlg === 'string' ? rawAlg : rawAlg === undefined ? '' : JSON.stringify(rawAlg);
      const rows: Row[] = [['Algorithm (alg)', alg || 'missing']];
      if (typeof decoded.header.kid === 'string') rows.push(['Key ID (kid)', decoded.header.kid]);
      rows.push(...claimRows(decoded.payload, now));
      const base = { output, outputName: 'jwt-decoded.txt', rows };
      const useSecret = o.keyKind === 'secret';
      // An unsigned token is refused at once; any other needs its key first.
      const unsigned = !alg || alg.toLowerCase() === 'none';
      if (!unsigned && (useSecret ? !o.secret : !String(o.publicKey).trim())) {
        const hint = t === SAMPLE_JWT && useSecret ? ` The example was signed with the secret ${SAMPLE_JWT_SECRET}.` : '';
        return { ...base, stats: [['Signature', 'Not checked'], ['Algorithm', alg]], message: info(useSecret ? 'Enter the secret to check the signature' : 'Paste the public key to check the signature', `The header and payload are shown below, but nothing is proved until the signature is checked.${hint}`) };
      }
      try {
        const key = useSecret ? { kind: 'secret' as const, secret: secretBytes(String(o.secret), String(o.secretFormat)) } : { kind: 'public' as const, text: String(o.publicKey) };
        const leeway = whole(o.leeway, 0, 3600, 0);
        const r = await verifyJwt(t, key, now, leeway);
        const v = VERDICT[r.status];
        const exp = (decoded.payload as Record<string, unknown> | null)?.exp;
        const stats: Row[] = [['Signature', v.stat], ['Algorithm', alg || 'missing']];
        // Expired from the second exp names (RFC 7519); the leeway allows for clocks that differ a little.
        if (typeof exp === 'number' && Number.isFinite(exp)) stats.push(['Expires', exp > now ? `in ${shortSpan(exp - now)}` : exp + leeway > now ? 'Within leeway' : 'Expired']);
        return { ...base, stats, message: { tone: v.tone, title: v.title, text: r.detail } };
      } catch (e) {
        if (e instanceof InputError) return { ...base, message: { tone: 'danger', title: e.title, text: e.detail } };
        throw e;
      }
    },
  }),

  'encrypt-text': () => {
    // PBKDF2 with 600,000 rounds is slow on purpose, so the key is made once per passphrase (with its own random
    // salt) and kept in this tab's memory while you type. Every result still gets a fresh random IV.
    let cache: { pass: string; salt: Bytes; key: Promise<CryptoKey> } | null = null;
    return {
      input: 'text', placeholder: 'Type or paste the text to encrypt…', sample: 'Meet at the north gate at 7. Bring the blue folder.', accept: TEXT_ACCEPT,
      options: [secret('passphrase', 'Passphrase', 'Four or more random words', 'new-password')],
      run: async (s, o) => {
        if (!s) return {};
        const pass = String(o.passphrase);
        if (!pass) return { message: info('Enter a passphrase', 'The text is encrypted as soon as there is one. Nobody can decrypt it without the passphrase, including you, so keep it safe.'), rows: FORMAT_ROWS };
        if (!cache || cache.pass !== pass) { const salt = randomBytes(ENC.saltBytes); cache = { pass, salt, key: deriveKey(pass, salt) }; }
        const out = await encryptText(s, pass, { salt: cache.salt, key: await cache.key });
        const message: Message = pass.length < 12
          ? { tone: 'warning', title: 'This passphrase is short', text: 'Anyone with the encrypted text can try passphrases as fast as their computer allows. Use 12 or more characters, such as four random words.' }
          : info('Encrypted on this device', 'Open it with Decrypt Text and the same passphrase, or with any AES-GCM tool using the format below. If the passphrase is lost, the text cannot be recovered.');
        return { output: out, outputName: 'encrypted.txt', rows: FORMAT_ROWS, message };
      },
    };
  },

  'decrypt-text': () => {
    let cache: { pass: string; salt: string; key: Promise<CryptoKey> } | null = null;
    return {
      input: 'text', placeholder: 'Paste the encrypted text (Base64) made by Encrypt Text…', sample: SAMPLE_SEALED, accept: '.txt,text/plain',
      options: [secret('passphrase', 'Passphrase', 'The passphrase it was encrypted with')],
      run: async (s, o) => {
        const t = s.trim();
        if (!t) return {};
        try {
          const sealed = openSealed(t);
          const pass = String(o.passphrase);
          if (!pass) return { message: info('Enter the passphrase', `The text decrypts as soon as the passphrase is right.${t === SAMPLE_SEALED ? ` The example's passphrase is "${SAMPLE_PASSPHRASE}".` : ''}`) };
          const salt = toB64(sealed.salt);
          if (!cache || cache.pass !== pass || cache.salt !== salt) cache = { pass, salt, key: deriveKey(pass, sealed.salt) };
          const text = await decryptSealed(sealed, await cache.key);
          return { output: text, outputName: 'decrypted.txt', message: { tone: 'success', title: 'Decrypted', text: 'The passphrase is right and the text has not been changed since it was encrypted.' } };
        } catch (e) {
          if (e instanceof WrongPassphrase) return bad('Wrong passphrase, or the text was changed', 'AES-GCM cannot tell these apart: either this is not the passphrase it was encrypted with, or part of the encrypted text is different. Check both.');
          return fail(e);
        }
      },
    };
  },

  'secret-key-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      seg('size', 'Length in bytes', '32', [['16', '16'], ['32', '32'], ['48', '48'], ['64', '64'], ['custom', 'Custom']]),
      num('bytes', 'Custom length', 1, 1024, 24, 'bytes', (o) => o.size === 'custom'),
      num('count', 'How many', 1, 100, 1),
      sel('list', 'List as', 'hex', [['hex', 'Hex'], ['base64', 'Base64'], ['base64url', 'Base64URL'], ['uuid', 'UUID-style (8-4-4-4-12)']], (o) => Number(o.count) > 1),
    ],
    run: (_s, o) => {
      const size = o.size === 'custom' ? whole(o.bytes, 1, 1024, 24) : whole(o.size, 1, 1024, 32);
      const count = whole(o.count, 1, 100, 1);
      const keys = Array.from({ length: count }, () => randomBytes(size));
      const strength: Row = ['Strength', `${n(size * 8)} bits`];
      const note = info('Made with your browser\'s secure random numbers', 'UUID-style is the hex in 8-4-4-4-12 groups. It is not a version 4 UUID: use the UUID Generator for those.');
      if (count === 1) {
        const k = keys[0];
        return { stats: [['Length', sizeText(size)], strength], rows: [['Hex', toHex(k)], ['Base64', toB64(k)], ['Base64URL', toB64Url(k)], ['UUID-style', uuidStyle(k)]], message: note };
      }
      const enc = ENCODINGS[String(o.list)] ?? toHex;
      return { output: keys.map(enc).join('\n'), outputName: 'secret-keys.txt', stats: [['Keys', n(count)], ['Length', sizeText(size)], strength], message: note };
    },
  }),

  'random-string-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      num('length', 'Length', 1, 1024, 24),
      num('count', 'How many', 1, 1000, 10),
      sel('set', 'Characters', 'alnum', [
        ['alnum', 'Letters and digits'], ['letters', 'Letters'], ['lower', 'Small letters and digits'], ['digits', 'Digits'],
        ['symbols', 'Letters, digits and symbols'], ['hex', 'Hex (0 to 9, a to f)'], ['base58', 'Base58 (no 0, O, I or l)'],
        ['urlsafe', 'URL-safe (letters, digits, - and _)'], ['custom', 'My own characters'],
      ]),
      txt('alphabet', 'Your characters', 'ABCDEF0123456789', 'Type the characters to use', (o) => o.set === 'custom', true),
    ],
    run: (_s, o) => {
      const c = chars(SETS, String(o.set), String(o.alphabet));
      if (!isChars(c)) return c;
      const length = whole(o.length, 1, 1024, 24);
      const count = whole(o.count, 1, 1000, 10);
      const pick = pooledRandom();
      const list = Array.from({ length: count }, () => randomString(length, c.chars, pick));
      const bits = bitsOf(length, c.chars.length);
      const { label, tone } = strengthLabel(bits);
      return {
        output: list.join('\n'), outputName: 'random-strings.txt',
        stats: [['Entropy', `${n(Math.floor(bits))} bits`], ['Alphabet', `${n(c.chars.length)} chars`]],
        message: c.note ?? { tone, title: label, text: `Each string has ${n(Math.floor(bits))} bits of randomness: ${n(length)} characters, each one of ${n(c.chars.length)} (${Math.log2(c.chars.length).toFixed(2)} bits each).` },
      };
    },
  }),

  'nano-id-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      num('size', 'Size', 2, 255, 21),
      num('count', 'How many', 1, 1000, 10),
      sel('alphabet', 'Alphabet', 'urlsafe', [
        ['urlsafe', 'URL-safe: letters, digits, _ and - (64)'], ['alnum', 'Letters and digits (62)'], ['lower', 'Small letters and digits (36)'],
        ['nolook', `No look-alikes (${NANO.nolook.length})`], ['hex', 'Hex (16)'], ['custom', 'My own alphabet'],
      ]),
      txt('custom', 'Your alphabet', '0123456789abcdef', 'Type the characters to use', (o) => o.alphabet === 'custom', true),
      num('rate', 'IDs made per hour', 1, 1e12, 1000),
    ],
    run: (_s, o) => {
      const c = chars(NANO, String(o.alphabet), String(o.custom));
      if (!isChars(c)) return c;
      const size = whole(o.size, 2, 255, 21);
      const count = whole(o.count, 1, 1000, 10);
      const rate = Math.max(1, Math.min(1e12, Number(o.rate) || 1000));
      const pick = pooledRandom();
      const ids = Array.from({ length: count }, () => randomString(size, c.chars, pick));
      const log10Ids = log10IdsForCollision(c.chars.length, size);
      const hours = log10Ids - Math.log10(rate);
      const clash = `About a 1% chance of at least one repeat after ${bigWords(log10Ids)} IDs. At ${n(rate)} ${rate === 1 ? 'ID' : 'IDs'} an hour, that takes ${durationWords(hours)}.`;
      return {
        output: ids.join('\n'), outputName: 'nano-ids.txt',
        stats: [['Bits each', n(Math.floor(bitsOf(size, c.chars.length)))], ['Alphabet', `${n(c.chars.length)} chars`]],
        message: c.note ?? { tone: hours < Math.log10(24 * 365) ? 'warning' : 'info', title: hours < Math.log10(24 * 365) ? 'Repeats are likely within a year' : 'Chance of a repeat', text: hours < Math.log10(24 * 365) ? `${clash} Use longer IDs or a bigger alphabet.` : clash },
      };
    },
  }),

  'pin-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      num('length', 'Digits', 4, 12, 4),
      num('count', 'How many', 1, 100, 5),
      tog('noRepeat', 'No digit twice in a row (like 1123)', true),
      tog('noSequence', 'No runs (like 123 or 987)', true),
      tog('noCommon', 'No common PINs, years or dates', true),
    ],
    run: (_s, o) => {
      const length = whole(o.length, 4, 12, 4);
      const count = whole(o.count, 1, 100, 5);
      const rules = { noRepeat: Boolean(o.noRepeat), noSequence: Boolean(o.noSequence), noCommon: Boolean(o.noCommon) };
      const pick = pooledRandom();
      const pins = Array.from({ length: count }, () => makePin(length, rules, pick));
      const total = 10 ** length, allowed = countPins(length, rules);
      const bits = Math.log2(allowed), full = length * Math.log2(10);
      const big = (v: number) => (v >= 1e6 ? bigWords(Math.log10(v)) : n(v));
      const ruled = total - allowed;
      const message: Message = ruled
        ? info(`The options cost ${(full - bits).toFixed(2)} bits of strength`, `They rule out ${big(ruled)} of the ${big(total)} possible ${length}-digit PINs (${((ruled / total) * 100).toFixed(1)}%). Worth it: people who guess PINs try common ones, dates and patterns first. A PIN is only safe where a few wrong tries lock it.`)
        : info(`All ${big(total)} PINs are possible`, 'Every PIN is equally likely, so a common one such as 1234 can come up. The options rule those out for very little strength.');
      return {
        output: pins.join('\n'), outputName: 'pins.txt',
        stats: [['Possible PINs', big(allowed)], ['Strength', `${bits.toFixed(1)} bits`]],
        message,
      };
    },
  }),

  'passphrase-generator': () => ({
    input: 'none', action: 'Generate',
    options: [
      num('words', 'Words', 3, 12, 6),
      sel('sep', 'Separator', '-', [['-', 'Hyphen (-)'], ['space', 'Space'], ['.', 'Dot (.)'], ['_', 'Underscore (_)'], ['none', 'None']]),
      tog('cap', 'Capitalise each word', false),
      tog('digit', 'Add a digit', false),
      num('count', 'How many', 1, 50, 5),
    ],
    run: (_s, o) => {
      const words = whole(o.words, 3, 12, 6);
      const count = whole(o.count, 1, 50, 5);
      const sep = o.sep === 'space' ? ' ' : o.sep === 'none' ? '' : String(o.sep);
      const pick = pooledRandom();
      const list = Array.from({ length: count }, () => makePassphrase(WORDS, words, { sep, cap: Boolean(o.cap), digit: Boolean(o.digit) }, pick));
      const bits = passphraseBits(WORDS.length, words, Boolean(o.digit));
      const { label, tone } = strengthLabel(bits);
      const per = Math.log2(WORDS.length);
      const digitPart = o.digit ? `, plus ${down1(Math.log2(10 * words))} bits for the digit and which word it is added to` : '';
      return {
        output: list.join('\n'), outputName: 'passphrases.txt',
        stats: [['Strength', `${down1(bits)} bits`], ['Words on list', n(WORDS.length)]],
        message: { tone, title: label, text: `${words} words from a list of ${n(WORDS.length)} give ${down1(words * per)} bits (${down1(per)} bits a word)${digitPart}. Capital letters add nothing, because everyone knows where they go.` },
      };
    },
  }),
};
