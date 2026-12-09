// Helpers for the dev-security batch (src/engines/more/dev-security.ts and the hands-on 2FA and key tools):
// byte encodings, a small DER reader and writer, PEM, TOTP, JWT signing and checking, text encryption and the
// random generators. Everything uses the browser's Web Crypto and secure random numbers. Nothing is sent anywhere.

/** Bytes backed by a plain ArrayBuffer, as Web Crypto wants them. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** A mistake in what someone typed or pasted, with a plain explanation for the result panel. */
export class InputError extends Error {
  constructor(public title: string, public detail?: string) {
    super(detail ? `${title}. ${detail}` : title);
  }
}

// ---------- bytes and text ----------

export const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
/** UTF-8 to text; throws on bytes that are not valid UTF-8. */
export const fromUtf8 = (b: Uint8Array): string => new TextDecoder('utf-8', { fatal: true }).decode(b);

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export const bytes = (...values: number[]): Bytes => new Uint8Array(values);
export const randomBytes = (n: number): Bytes => {
  const out = new Uint8Array(n);
  // getRandomValues fills at most 65,536 bytes at a time.
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, Math.min(n, i + 65536)));
  return out;
};

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
export function toHex(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += HEX[b[i]];
  return s;
}

/** Hex to bytes. Spaces, colons and a leading 0x are allowed; anything else is explained. */
export function fromHex(s: string, what = 'hex'): Bytes {
  const clean = s.trim().replace(/^0x/i, '').replace(/[\s:]/g, '');
  const bad = clean.search(/[^0-9a-f]/i);
  if (bad >= 0) throw new InputError(`This is not valid ${what}`, `It has "${[...clean.slice(bad)][0]}" at character ${bad + 1}. Hex uses only 0 to 9 and a to f.`);
  if (clean.length % 2) throw new InputError(`This is not valid ${what}`, `It has ${clean.length} hex digits. Every byte needs two, so the count must be even.`);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function toB64(b: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const toB64Url = (b: Uint8Array) => toB64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Base64 or Base64URL to bytes, with or without padding. Spaces and line breaks are ignored. */
export function fromB64(s: string, what = 'Base64'): Bytes {
  const bad = s.search(/[^A-Za-z0-9+/\-_=\s]/);
  if (bad >= 0) throw new InputError(`This is not valid ${what}`, `It has "${[...s.slice(bad)][0]}" at character ${bad + 1}. ${what} uses only letters, digits, + and / (or - and _), and = at the end.`);
  let t = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = t.indexOf('=');
  if (pad >= 0 && /[^=]/.test(t.slice(pad))) throw new InputError(`This is not valid ${what}`, 'An "=" can only come at the very end.');
  t = t.replace(/=+$/, '');
  if (t.length % 4 === 1) throw new InputError(`This is not valid ${what}`, 'Its length does not work out: a character is missing or extra.');
  while (t.length % 4) t += '=';
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- Base32 (RFC 4648) ----------

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function toBase32(b: Uint8Array, pad = true): string {
  let out = '', bits = 0, value = 0;
  for (const x of b) {
    value = ((value << 8) | x) & 0xffff;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  if (pad) while (out.length % 8) out += '=';
  return out;
}

/** Base32 to bytes. Lower case, spaces, hyphens and padding are fine; leftover bits at the end are ignored. */
export function fromBase32(s: string): Bytes {
  const clean = s.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  if (/[^A-Z2-7]/.test(clean)) {
    // Point at the character in the text as typed (spaces and hyphens count), whole characters, emoji included.
    const typed = Array.from(s.replace(/=+\s*$/, ''));
    const at = typed.findIndex((ch) => !/^[A-Za-z2-7\s-]$/.test(ch));
    const c = typed[at] ?? '=';
    const hint = /[0189]/.test(c) ? ' Base32 has no 0, 1, 8 or 9: check for the letters O, I or B typed as digits.'
      : c === '=' ? ' An "=" can only come at the very end.' : ' Base32 uses only the letters A to Z and the digits 2 to 7.';
    throw new InputError('This is not a valid Base32 key', `It has "${c}" at character ${at + 1}.${hint}`);
  }
  const out = new Uint8Array(Math.floor((clean.length * 5) / 8));
  let bits = 0, value = 0, at = 0;
  for (const c of clean) {
    value = ((value << 5) | B32.indexOf(c)) & 0xffff;
    bits += 5;
    if (bits >= 8) { out[at++] = (value >>> (bits - 8)) & 0xff; bits -= 8; }
  }
  return out;
}

// ---------- DER (the binary form of keys) ----------

export function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  while (n > 0) { out.unshift(n & 0xff); n = Math.floor(n / 256); }
  return [0x80 | out.length, ...out];
}
export const der = (tag: number, ...parts: Uint8Array[]): Bytes => {
  const body = concat(...parts);
  return concat(bytes(tag, ...derLength(body.length)), body);
};
export const derSeq = (...parts: Uint8Array[]) => der(0x30, ...parts);
/** An unsigned big-endian number as a DER INTEGER: leading zeros dropped, a zero byte added when the top bit is set. */
export function derUint(b: Uint8Array): Bytes {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  const v = b.length ? b.subarray(i) : bytes(0);
  return der(0x02, v[0] & 0x80 ? concat(bytes(0), v) : v);
}
export function derOid(oid: string): Bytes {
  const p = oid.split('.').map(Number);
  const out = [p[0] * 40 + p[1]];
  for (const n of p.slice(2)) {
    const enc = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) enc.unshift((v & 0x7f) | 0x80);
    out.push(...enc);
  }
  return der(0x06, new Uint8Array(out));
}
export const DER_NULL = bytes(0x05, 0x00);
export const derOctets = (b: Uint8Array) => der(0x04, b);
export const derBits = (b: Uint8Array) => der(0x03, bytes(0), b);

export interface Tlv { tag: number; value: Bytes; raw: Bytes; end: number }
const damaged = () => new InputError('The key is damaged or incomplete', 'Its binary structure ends too early. Copy the whole key, from BEGIN to END.');

/** One DER element at `at`. */
export function readTlv(buf: Bytes, at = 0): Tlv {
  if (at + 2 > buf.length) throw damaged();
  const tag = buf[at];
  let len = buf[at + 1], p = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || p + n > buf.length) throw damaged();
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p++];
  }
  if (p + len > buf.length) throw damaged();
  return { tag, value: buf.subarray(p, p + len), raw: buf.subarray(at, p + len), end: p + len };
}
/** The elements inside a SEQUENCE (or any constructed value). */
export function readAll(buf: Bytes): Tlv[] {
  const out: Tlv[] = [];
  for (let at = 0; at < buf.length;) { const t = readTlv(buf, at); out.push(t); at = t.end; }
  return out;
}
export function oidString(b: Uint8Array): string {
  if (!b.length) return '';
  const out = [Math.floor(b[0] / 40), b[0] % 40];
  let v = 0;
  for (let i = 1; i < b.length; i++) {
    v = v * 128 + (b[i] & 0x7f);
    if (!(b[i] & 0x80)) { out.push(v); v = 0; }
  }
  return out.join('.');
}
/** The bit length of an unsigned big-endian number (an RSA modulus). */
export function bitLength(b: Uint8Array): number {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  if (i === b.length) return 0;
  return (b.length - i - 1) * 8 + (32 - Math.clz32(b[i]));
}
/** Strips the sign byte DER adds to positive numbers. */
export const unsigned = (b: Bytes): Bytes => { let i = 0; while (i < b.length - 1 && b[i] === 0) i++; return b.subarray(i); };

export const OID = {
  rsa: '1.2.840.113549.1.1.1',
  rsaPss: '1.2.840.113549.1.1.10',
  ec: '1.2.840.10045.2.1',
  ed25519: '1.3.101.112',
  p256: '1.2.840.10045.3.1.7',
  p384: '1.3.132.0.34',
  p521: '1.3.132.0.35',
} as const;
export type Curve = 'P-256' | 'P-384' | 'P-521';
const CURVE_OF: Record<string, Curve> = { [OID.p256]: 'P-256', [OID.p384]: 'P-384', [OID.p521]: 'P-521' };
export const CURVE_OID: Record<Curve, string> = { 'P-256': OID.p256, 'P-384': OID.p384, 'P-521': OID.p521 };

export type KeyKind = { type: 'RSA'; bits: number } | { type: 'EC'; curve: Curve } | { type: 'Ed25519' } | { type: 'other'; oid: string };
export const kindName = (k: KeyKind) => (k.type === 'RSA' ? `RSA ${k.bits}-bit` : k.type === 'EC' ? `EC ${k.curve}` : k.type === 'Ed25519' ? 'Ed25519' : `an unsupported type (${k.oid})`);

function algorithm(seq: Tlv): { oid: string; param?: string } {
  const [o, p] = readAll(seq.value);
  if (!o || o.tag !== 0x06) throw damaged();
  return { oid: oidString(o.value), param: p?.tag === 0x06 ? oidString(p.value) : undefined };
}
function kindOf(alg: { oid: string; param?: string }, rsaBits: () => number): KeyKind {
  if (alg.oid === OID.rsa || alg.oid === OID.rsaPss) return { type: 'RSA', bits: rsaBits() };
  if (alg.oid === OID.ec) {
    const curve = alg.param ? CURVE_OF[alg.param] : undefined;
    return curve ? { type: 'EC', curve } : { type: 'other', oid: alg.param ?? alg.oid };
  }
  if (alg.oid === OID.ed25519) return { type: 'Ed25519' };
  return { type: 'other', oid: alg.oid };
}

/** What a SubjectPublicKeyInfo (a "PUBLIC KEY" PEM) holds. */
export function spkiInfo(spki: Bytes): KeyKind {
  const [alg, bits] = readAll(readTlv(spki).value);
  if (!alg || !bits || bits.tag !== 0x03) throw damaged();
  return kindOf(algorithm(alg), () => bitLength(readAll(readAll(bits.value.subarray(1))[0].value)[0].value));
}
/** What a PKCS#8 private key (a "PRIVATE KEY" PEM) holds. */
export function pkcs8Info(pkcs8: Bytes): KeyKind {
  const [, alg, key] = readAll(readTlv(pkcs8).value);
  if (!alg || !key || key.tag !== 0x04) throw damaged();
  return kindOf(algorithm(alg), () => bitLength(readAll(readTlv(key.value).value)[1].value));
}

// ---------- PEM ----------

export function toPem(label: string, body: Uint8Array, width = 64): string {
  const b = toB64(body);
  const lines: string[] = [];
  for (let i = 0; i < b.length; i += width) lines.push(b.slice(i, i + width));
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

export interface Pem { label: string; der: Bytes; encrypted: boolean }
/**
 * The first PEM block in some text. It also reads a key whose line breaks were lost (a password box drops them),
 * as "-----BEGIN PRIVATE KEY-----MIIE…-----END PRIVATE KEY-----".
 */
export function readPem(text: string): Pem | null {
  const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(text);
  if (!m) {
    const open = /-----BEGIN ([A-Z0-9 ]+)-----/.exec(text);
    if (open) throw new InputError('The key is cut off', `It starts with BEGIN ${open[1]} but has no matching END line. Copy the whole key.`);
    return null;
  }
  const encrypted = /Proc-Type:\s*4,ENCRYPTED/i.test(m[2]) || m[1] === 'ENCRYPTED PRIVATE KEY';
  if (encrypted) return { label: m[1], der: new Uint8Array(0), encrypted };
  const body = m[2].replace(/^[A-Za-z-]+:.*$/gm, '');
  return { label: m[1], der: fromB64(body, 'PEM'), encrypted };
}

// ---------- keys for signing and checking ----------

/** PKCS#1 "RSA PRIVATE KEY" → PKCS#8, by wrapping it. */
export const pkcs1ToPkcs8 = (pkcs1: Uint8Array) => derSeq(derUint(bytes(0)), derSeq(derOid(OID.rsa), DER_NULL), derOctets(pkcs1));
/** PKCS#1 "RSA PUBLIC KEY" → SubjectPublicKeyInfo. */
export const pkcs1PublicToSpki = (pkcs1: Uint8Array) => derSeq(derSeq(derOid(OID.rsa), DER_NULL), derBits(pkcs1));
/** SEC 1 "EC PRIVATE KEY" → PKCS#8 (the curve comes from the key's own parameters). */
export function sec1ToPkcs8(sec1: Bytes): Bytes {
  const parts = readAll(readTlv(sec1).value);
  const params = parts.find((p) => p.tag === 0xa0);
  const curve = params ? oidString(readTlv(params.value).value) : '';
  if (!CURVE_OF[curve]) throw new InputError('This EC key uses a curve that is not supported', 'Use a P-256, P-384 or P-521 key.');
  return derSeq(derUint(bytes(0)), derSeq(derOid(OID.ec), derOid(curve)), derOctets(sec1));
}
/** The SubjectPublicKeyInfo inside an X.509 certificate. */
export function certificateSpki(cert: Bytes): Bytes {
  const [tbs] = readAll(readTlv(cert).value);
  if (!tbs) throw damaged();
  const fields = readAll(tbs.value);
  const start = fields[0]?.tag === 0xa0 ? 1 : 0; // the optional [0] version
  const spki = fields[start + 5];
  if (!spki || spki.tag !== 0x30) throw damaged();
  return spki.raw.slice();
}

export type PrivateKeyInput = { format: 'pkcs8'; der: Bytes; kind: KeyKind } | { format: 'jwk'; jwk: JsonWebKey; kind: KeyKind };
const NOT_PRIVATE = 'Signing needs the private key, which starts with "-----BEGIN PRIVATE KEY-----".';

/** Reads a pasted private key: PKCS#8 PEM, or the older PKCS#1 (RSA) and SEC 1 (EC) PEMs, or a private JWK. */
export function readPrivateKey(text: string): PrivateKeyInput {
  const t = text.trim();
  if (t.startsWith('{')) {
    const jwk = parseJwk(t);
    if (!('d' in jwk)) throw new InputError('This JWK has no private part', `${NOT_PRIVATE} A private JWK has a "d" value.`);
    return { format: 'jwk', jwk, kind: jwkKind(jwk) };
  }
  const pem = readPem(t);
  if (!pem) throw new InputError('This is not a PEM key', 'Paste the whole key, including the -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY----- lines.');
  if (pem.encrypted) throw new InputError('This key is protected by a passphrase', 'Remove the passphrase first, for example: openssl pkcs8 -topk8 -nocrypt -in key.pem -out plain.pem');
  let body: Bytes;
  switch (pem.label) {
    case 'PRIVATE KEY': body = pem.der; break;
    case 'RSA PRIVATE KEY': body = pkcs1ToPkcs8(pem.der); break;
    case 'EC PRIVATE KEY': body = sec1ToPkcs8(pem.der); break;
    case 'OPENSSH PRIVATE KEY': throw new InputError('OpenSSH keys cannot be used here', 'Convert it to PKCS#8 first. ssh-keygen -p -m PKCS8 -f yourkey rewrites the file in that form.');
    case 'PUBLIC KEY': case 'RSA PUBLIC KEY': case 'CERTIFICATE': throw new InputError('This is a public key', NOT_PRIVATE);
    default: throw new InputError(`A "${pem.label}" cannot be used here`, NOT_PRIVATE);
  }
  return { format: 'pkcs8', der: body, kind: pkcs8Info(body) };
}

export type PublicKeyInput = { format: 'spki'; der: Bytes; kind: KeyKind } | { format: 'jwk'; jwk: JsonWebKey; kind: KeyKind };

/** Reads a pasted public key: SPKI PEM, PKCS#1 RSA PEM, an X.509 certificate, a JWK, or a JWK set (picked by kid). */
export function readPublicKey(text: string, kid?: string): PublicKeyInput {
  const t = text.trim();
  if (t.startsWith('{')) {
    let jwk = parseJwk(t) as JsonWebKey & { keys?: (JsonWebKey & { kid?: string })[] };
    if (Array.isArray(jwk.keys)) {
      const list = jwk.keys;
      const found = kid ? list.find((k) => k.kid === kid) : list.length === 1 ? list[0] : undefined;
      if (!found) throw new InputError(kid ? `No key in this set has the kid "${kid}"` : 'This key set has several keys', kid ? `The set holds ${list.map((k) => k.kid ?? 'a key with no kid').join(', ')}.` : 'The token has no kid to choose one. Paste just the key you need.');
      jwk = found;
    }
    if ('d' in jwk || jwk.kty === 'oct') throw new InputError('This JWK holds a private or secret key', jwk.kty === 'oct' ? 'A shared secret goes in the Secret box: choose "Secret" above.' : 'Only the public key is needed. Remove "d" and the other private values, and keep the private key out of web pages.');
    return { format: 'jwk', jwk, kind: jwkKind(jwk) };
  }
  const pem = readPem(t);
  if (!pem) throw new InputError('This is not a public key', 'Paste a PEM key (-----BEGIN PUBLIC KEY-----), a certificate or a JWK.');
  let body: Bytes;
  switch (pem.label) {
    case 'PUBLIC KEY': body = pem.der; break;
    case 'RSA PUBLIC KEY': body = pkcs1PublicToSpki(pem.der); break;
    case 'CERTIFICATE': body = certificateSpki(pem.der); break;
    case 'PRIVATE KEY': case 'RSA PRIVATE KEY': case 'EC PRIVATE KEY': case 'ENCRYPTED PRIVATE KEY': case 'OPENSSH PRIVATE KEY':
      throw new InputError('This is a private key', 'Checking a signature needs only the public key. Keep private keys out of web pages: openssl pkey -in key.pem -pubout prints the public one.');
    default: throw new InputError(`A "${pem.label}" cannot be used here`, 'Paste a public key (-----BEGIN PUBLIC KEY-----), a certificate or a JWK.');
  }
  return { format: 'spki', der: body, kind: spkiInfo(body) };
}

function parseJwk(t: string): JsonWebKey {
  let v: unknown;
  try { v = JSON.parse(t); } catch { throw new InputError('This JWK is not valid JSON', 'Check the quotes, commas and braces.'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new InputError('This is not a JWK', 'A JWK is a JSON object with a "kty" value.');
  const o = v as JsonWebKey & { keys?: unknown };
  if (!o.kty && !Array.isArray(o.keys)) throw new InputError('This is not a JWK', 'A JWK is a JSON object with a "kty" value, such as "RSA" or "EC".');
  return o;
}
function jwkKind(j: JsonWebKey): KeyKind {
  if (j.kty === 'RSA') {
    if (typeof j.n !== 'string') throw new InputError('This RSA JWK has no "n" value');
    return { type: 'RSA', bits: bitLength(fromB64(j.n, 'Base64URL')) };
  }
  if (j.kty === 'EC') {
    if (j.crv === 'P-256' || j.crv === 'P-384' || j.crv === 'P-521') return { type: 'EC', curve: j.crv };
    return { type: 'other', oid: `EC ${j.crv}` };
  }
  if (j.kty === 'OKP' && j.crv === 'Ed25519') return { type: 'Ed25519' };
  return { type: 'other', oid: `${j.kty}${j.crv ? ` ${j.crv}` : ''}` };
}

// ---------- JWS algorithms (RFC 7518) ----------

export const JWS_ALGS = ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'] as const;
export type JwsAlg = (typeof JWS_ALGS)[number];
export const isJwsAlg = (a: unknown): a is JwsAlg => typeof a === 'string' && (JWS_ALGS as readonly string[]).includes(a);
const HASH_OF = { 256: 'SHA-256', 384: 'SHA-384', 512: 'SHA-512' } as const;
const ES_CURVE: Record<string, Curve> = { ES256: 'P-256', ES384: 'P-384', ES512: 'P-521' };
const ES_SIZE: Record<Curve, number> = { 'P-256': 64, 'P-384': 96, 'P-521': 132 };

function hashOf(alg: JwsAlg): 'SHA-256' | 'SHA-384' | 'SHA-512' {
  return HASH_OF[Number(alg.slice(2)) as 256 | 384 | 512] ?? 'SHA-256';
}
/** The Web Crypto algorithm for importing a key for `alg`. */
function importAlgorithm(alg: JwsAlg): AlgorithmIdentifier | RsaHashedImportParams | EcKeyImportParams | HmacImportParams {
  const f = alg.slice(0, 2);
  if (f === 'HS') return { name: 'HMAC', hash: hashOf(alg) };
  if (f === 'RS') return { name: 'RSASSA-PKCS1-v1_5', hash: hashOf(alg) };
  if (f === 'PS') return { name: 'RSA-PSS', hash: hashOf(alg) };
  if (f === 'ES') return { name: 'ECDSA', namedCurve: ES_CURVE[alg] };
  return { name: 'Ed25519' };
}
/** The Web Crypto parameters for signing or checking with `alg`. */
function signAlgorithm(alg: JwsAlg): AlgorithmIdentifier | RsaPssParams | EcdsaParams {
  const f = alg.slice(0, 2);
  if (f === 'PS') return { name: 'RSA-PSS', saltLength: Number(alg.slice(2)) / 8 };
  if (f === 'ES') return { name: 'ECDSA', hash: hashOf(alg) };
  if (f === 'HS') return { name: 'HMAC' };
  if (f === 'RS') return { name: 'RSASSA-PKCS1-v1_5' };
  return { name: 'Ed25519' };
}
/** Which key type an algorithm needs, in words. */
export function algNeeds(alg: JwsAlg): string {
  if (alg.startsWith('HS')) return 'a shared secret';
  if (alg.startsWith('RS') || alg.startsWith('PS')) return 'an RSA key';
  if (alg.startsWith('ES')) return `an EC ${ES_CURVE[alg]} key`;
  return 'an Ed25519 key';
}
/** True when a key of this kind can be used with `alg`. */
export function keyFits(alg: JwsAlg, kind: KeyKind): boolean {
  if (alg.startsWith('RS') || alg.startsWith('PS')) return kind.type === 'RSA';
  if (alg.startsWith('ES')) return kind.type === 'EC' && kind.curve === ES_CURVE[alg];
  if (alg === 'EdDSA') return kind.type === 'Ed25519';
  return false;
}

export async function hmacKey(secret: Bytes, hash: string, usage: KeyUsage[] = ['sign']): Promise<CryptoKey> {
  if (!secret.length) throw new InputError('Enter a secret key', 'HMAC needs a key of at least one byte.');
  return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash }, false, usage);
}

async function importPrivate(alg: JwsAlg, key: PrivateKeyInput): Promise<CryptoKey> {
  if (!keyFits(alg, key.kind)) throw new InputError(`This key does not fit ${alg}`, `${alg} needs ${algNeeds(alg)}, but this is ${kindName(key.kind)}.`);
  try {
    return key.format === 'jwk'
      ? await crypto.subtle.importKey('jwk', { ...key.jwk, alg: undefined, key_ops: undefined, use: undefined }, importAlgorithm(alg), false, ['sign'])
      : await crypto.subtle.importKey('pkcs8', key.der, importAlgorithm(alg), false, ['sign']);
  } catch {
    throw new InputError('This key could not be read', `It looks like ${kindName(key.kind)}, but its values are damaged or not supported by this browser.`);
  }
}
async function importPublic(alg: JwsAlg, key: PublicKeyInput): Promise<CryptoKey> {
  try {
    return key.format === 'jwk'
      ? await crypto.subtle.importKey('jwk', { ...key.jwk, alg: undefined, key_ops: undefined, use: undefined }, importAlgorithm(alg), false, ['verify'])
      : await crypto.subtle.importKey('spki', key.der, importAlgorithm(alg), false, ['verify']);
  } catch {
    throw new InputError('This key could not be read', `It looks like ${kindName(key.kind)}, but its values are damaged or not supported by this browser.`);
  }
}

const b64url = (v: unknown) => toB64Url(utf8(JSON.stringify(v)));

/** A signed JWT (JWS compact form). `key` is the HMAC secret for HS algorithms, a private key otherwise. */
export async function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, key: Bytes | PrivateKeyInput): Promise<string> {
  const alg = header.alg as JwsAlg;
  const input = `${b64url(header)}.${b64url(payload)}`;
  const k = key instanceof Uint8Array ? await hmacKey(key, hashOf(alg)) : await importPrivate(alg, key);
  const sig = new Uint8Array(await crypto.subtle.sign(signAlgorithm(alg), k, utf8(input)));
  return `${input}.${toB64Url(sig)}`;
}

export interface DecodedJwt { header: Record<string, unknown>; payload: unknown; signingInput: string; signature: Bytes }

/** Splits and decodes a JWT without checking it. */
export function decodeJwt(token: string): DecodedJwt {
  const t = token.trim().replace(/^Bearer\s+/i, '');
  const parts = t.split('.');
  if (parts.length === 5) throw new InputError('This is an encrypted token (JWE)', 'It has five parts. Only signed tokens (three parts) can be checked here.');
  if (parts.length !== 3) throw new InputError('This does not look like a JWT', `A signed JWT has three parts separated by dots. This has ${parts.length}.`);
  const bad = t.search(/[^A-Za-z0-9_\-.=]/);
  if (bad >= 0) throw new InputError('This token has a character a JWT cannot have', `"${[...t.slice(bad)][0]}" at character ${bad + 1}. Copy the token again, without quotes or line breaks.`);
  const part = (s: string, name: string) => {
    let text: string;
    try { text = fromUtf8(fromB64(s, 'Base64URL')); } catch { throw new InputError(`The ${name} cannot be decoded`, `The ${name} is not valid Base64URL text.`); }
    try { return JSON.parse(text) as unknown; } catch { throw new InputError(`The ${name} is not JSON`, `It decodes to: ${text.slice(0, 80)}`); }
  };
  const header = part(parts[0], 'header');
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new InputError('The header is not a JSON object');
  const payload = part(parts[1], 'payload');
  let signature: Bytes;
  try { signature = fromB64(parts[2], 'Base64URL'); } catch { throw new InputError('The signature cannot be decoded', 'It is not valid Base64URL.'); }
  return { header: header as Record<string, unknown>, payload, signingInput: `${parts[0]}.${parts[1]}`, signature };
}

export type VerifyStatus = 'valid' | 'invalid' | 'expired' | 'not-yet-valid' | 'bad-time' | 'wrong-algorithm' | 'unsigned' | 'unsupported';
export interface VerifyResult { status: VerifyStatus; alg: string; decoded: DecodedJwt; detail: string; signatureOk: boolean }

export type VerifyKey = { kind: 'secret'; secret: Bytes } | { kind: 'public'; text: string };

/**
 * Checks a JWT's signature, then its exp and nbf times (seconds, with `leeway` seconds of clock difference allowed).
 * As RFC 7519 says, a token is expired from the second its exp names, and exp and nbf must be numbers.
 */
export async function verifyJwt(token: string, key: VerifyKey, nowSec: number, leeway = 0): Promise<VerifyResult> {
  const decoded = decodeJwt(token);
  const rawAlg = decoded.header.alg;
  const alg = typeof rawAlg === 'string' ? rawAlg : '';
  const result = (status: VerifyStatus, detail: string, signatureOk = false): VerifyResult => ({ status, alg, decoded, detail, signatureOk });
  if (rawAlg === undefined) return result('unsigned', 'The header has no alg, so nothing says how the token was signed. Locraft refuses tokens without a signature algorithm.');
  if (typeof rawAlg !== 'string') return result('unsupported', `The header's alg is ${JSON.stringify(rawAlg)}, not the name of an algorithm.`);
  if (!alg || alg.toLowerCase() === 'none') return result('unsigned', 'The header says alg "none": the token has no signature, so it proves nothing. Locraft refuses unsigned tokens.');
  if (!isJwsAlg(alg)) return result('unsupported', `The algorithm "${alg}" is not one this tool can check.`);
  let cryptoKey: CryptoKey;
  if (key.kind === 'secret') {
    if (!alg.startsWith('HS')) return result('wrong-algorithm', `The token uses ${alg}, which needs ${algNeeds(alg)}, not a shared secret. Choose "Public key" and paste it.`);
    cryptoKey = await hmacKey(key.secret, hashOf(alg), ['verify']);
  } else {
    if (alg.startsWith('HS')) return result('wrong-algorithm', `The token says ${alg}, which uses a shared secret, but you gave a public key. Accepting it would let anyone who has the public key forge tokens, so it is refused.`);
    const pub = readPublicKey(key.text, typeof decoded.header.kid === 'string' ? decoded.header.kid : undefined);
    if (!keyFits(alg, pub.kind)) return result('wrong-algorithm', `The token says ${alg}, which needs ${algNeeds(alg)}, but this is ${kindName(pub.kind)}.`);
    // A JWK that names its algorithm may be used with that algorithm only (RFC 7517, section 4.4).
    if (pub.format === 'jwk' && typeof pub.jwk.alg === 'string' && pub.jwk.alg !== alg) return result('wrong-algorithm', `The token says ${alg}, but this JWK is marked "alg": "${pub.jwk.alg}", so it may only check ${pub.jwk.alg} tokens.`);
    cryptoKey = await importPublic(alg, pub);
  }
  const sig = decoded.signature;
  if (alg.startsWith('ES') && sig.length !== ES_SIZE[ES_CURVE[alg]]) return result('invalid', `An ${alg} signature is ${ES_SIZE[ES_CURVE[alg]]} bytes long; this one is ${sig.length}.`);
  const ok = await crypto.subtle.verify(signAlgorithm(alg), cryptoKey, sig, utf8(decoded.signingInput));
  if (!ok) return result('invalid', 'The signature does not match. The token was changed, or it was signed with a different key.');
  const p = decoded.payload as Record<string, unknown> | null;
  const exp = p && typeof p === 'object' ? p.exp : undefined;
  const nbf = p && typeof p === 'object' ? p.nbf : undefined;
  for (const [name, v] of [['exp', exp], ['nbf', nbf]] as const) {
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) return result('bad-time', `The signature is valid, but "${name}" is ${JSON.stringify(v)}, not a number of seconds since 1970. JWT libraries refuse a token like this.`, true);
  }
  if (typeof exp === 'number' && nowSec >= exp + leeway) return result('expired', `The signature is valid, but the token expired ${ago(nowSec - exp)} ago.`, true);
  if (typeof nbf === 'number' && nowSec < nbf - leeway) return result('not-yet-valid', `The signature is valid, but the token cannot be used for another ${ago(nbf - nowSec)}.`, true);
  return result('valid', typeof exp === 'number' ? `The signature matches and the token is within its time limits. It expires in ${ago(exp - nowSec)}.` : 'The signature matches. The token has no expiry time (exp).', true);
}

/** "3 minutes", "2 hours", "5 days" for a number of seconds. */
export function ago(sec: number): string {
  const s = Math.abs(Math.round(sec));
  const unit = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
  if (s < 60) return unit(s, 'second');
  if (s < 3600) return unit(Math.round(s / 60), 'minute');
  if (s < 172800) return unit(Math.round(s / 3600), 'hour');
  if (s < 63072000) return unit(Math.round(s / 86400), 'day');
  return unit(Math.round(s / 31557600), 'year');
}

// ---------- TOTP (RFC 6238) and HOTP (RFC 4226) ----------

export type OtpHash = 'SHA-1' | 'SHA-256' | 'SHA-512';

/** The HOTP code for `counter`, with a key already imported for HMAC. */
export async function hotp(key: CryptoKey, counter: number, digits: number): Promise<string> {
  const msg = new Uint8Array(8);
  const view = new DataView(msg.buffer);
  view.setUint32(0, Math.floor(counter / 0x1_0000_0000));
  view.setUint32(4, counter >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[o] & 0x7f) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

/** The TOTP code at `timeSec` (seconds since 1970). */
export async function totp(secret: Bytes, timeSec: number, o: { digits?: number; period?: number; hash?: OtpHash } = {}): Promise<string> {
  const key = await hmacKey(secret, o.hash ?? 'SHA-1');
  return hotp(key, Math.floor(timeSec / (o.period ?? 30)), o.digits ?? 6);
}

export interface OtpSettings { secret: Bytes; base32: string; digits?: number; period?: number; hash?: OtpHash; issuer?: string; account?: string }

/** Reads a TOTP secret in Base32, or a whole otpauth:// link (whose settings come with it). */
export function readOtpInput(text: string): OtpSettings {
  const t = text.trim();
  if (/^otpauth:/i.test(t)) {
    const m = /^otpauth:\/\/([a-z]+)\/([^?#]*)(?:\?([^#]*))?/i.exec(t);
    if (!m) throw new InputError('This otpauth:// link is not complete', 'It should look like otpauth://totp/Name?secret=…');
    if (m[1].toLowerCase() === 'hotp') throw new InputError('This is a counter-based (HOTP) link', 'This tool makes time-based (TOTP) codes only.');
    if (m[1].toLowerCase() !== 'totp') throw new InputError(`"${m[1]}" is not a kind of one-time code this tool knows`, 'Use an otpauth://totp/ link.');
    const q = new URLSearchParams(m[3] ?? '');
    const secretText = q.get('secret');
    if (!secretText) throw new InputError('This link has no secret', 'The secret= part is missing.');
    let label = '';
    try { label = decodeURIComponent(m[2]); } catch { label = m[2]; }
    const [first, ...rest] = label.split(':');
    const issuer = q.get('issuer') ?? (rest.length ? first : undefined);
    const account = (rest.length ? rest.join(':') : first).trim();
    const alg = (q.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '');
    const hash: OtpHash | undefined = alg === 'SHA1' ? 'SHA-1' : alg === 'SHA256' ? 'SHA-256' : alg === 'SHA512' ? 'SHA-512' : undefined;
    if (!hash) throw new InputError(`The algorithm "${q.get('algorithm')}" is not supported`, 'Use SHA1, SHA256 or SHA512.');
    const digits = q.has('digits') ? Number(q.get('digits')) : 6;
    if (digits !== 6 && digits !== 8) throw new InputError(`Codes of ${q.get('digits')} digits are not supported`, 'Use 6 or 8 digits.');
    const period = q.has('period') ? Number(q.get('period')) : 30;
    if (!Number.isInteger(period) || period < 1 || period > 3600) throw new InputError(`A period of "${q.get('period')}" seconds is not supported`);
    const secret = fromBase32(secretText);
    if (!secret.length) throw new InputError('The secret is empty');
    return { secret, base32: toBase32(secret, false), digits, period, hash, issuer: issuer?.trim() || undefined, account: account || undefined };
  }
  const secret = fromBase32(t);
  if (!secret.length) throw new InputError('The secret is too short', 'A Base32 secret needs at least 2 characters.');
  return { secret, base32: toBase32(secret, false) };
}

/** The otpauth:// link for an authenticator app, as Google Authenticator and others read it. */
export function otpauthUri(o: { base32: string; issuer?: string; account?: string; hash: OtpHash; digits: number; period: number }): string {
  const issuer = o.issuer?.trim() ?? '';
  const account = o.account?.trim() || 'Account';
  const label = issuer ? `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}` : encodeURIComponent(account);
  const q = [`secret=${o.base32}`];
  if (issuer) q.push(`issuer=${encodeURIComponent(issuer)}`);
  q.push(`algorithm=${o.hash.replace('-', '')}`, `digits=${o.digits}`, `period=${o.period}`);
  return `otpauth://totp/${label}?${q.join('&')}`;
}

/** "123 456" or "1234 5678". */
export const groupCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : `${code.slice(0, 3)} ${code.slice(3)}`);

// ---------- text encryption: AES-256-GCM with a PBKDF2 key ----------

/**
 * Format, version 1, as one standard Base64 string (with padding) of these bytes:
 *   byte 0         version (1)
 *   bytes 1–16     salt for PBKDF2
 *   bytes 17–28    AES-GCM IV (nonce)
 *   bytes 29–end   AES-256-GCM ciphertext, with its 16-byte tag at the end
 * Key: PBKDF2-HMAC-SHA-256 of the passphrase (UTF-8), the salt and 600,000 iterations, 32 bytes long.
 * The plaintext is UTF-8 text. No additional authenticated data.
 */
export const ENC = { version: 1, saltBytes: 16, ivBytes: 12, tagBytes: 16, iterations: 600_000 } as const;
export const ENC_HEADER = 1 + ENC.saltBytes + ENC.ivBytes;

export async function deriveKey(passphrase: string, salt: Bytes, iterations: number = ENC.iterations): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', utf8(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Encrypts text. A derived key can be passed in (with the salt it was made from) to save the slow PBKDF2 step. */
export async function encryptText(text: string, passphrase: string, o: { salt?: Bytes; iv?: Bytes; key?: CryptoKey } = {}): Promise<string> {
  const salt = o.salt ?? randomBytes(ENC.saltBytes);
  const iv = o.iv ?? randomBytes(ENC.ivBytes);
  const key = o.key ?? await deriveKey(passphrase, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(text)));
  return toB64(concat(bytes(ENC.version), salt, iv, ct));
}

export interface Sealed { version: number; salt: Bytes; iv: Bytes; ciphertext: Bytes }
/** Splits an encrypted string into its parts, explaining what is wrong with damaged input. */
export function openSealed(b64: string): Sealed {
  const raw = fromB64(b64.trim(), 'Base64');
  if (!raw.length) throw new InputError('There is nothing to decrypt');
  if (raw[0] !== ENC.version) throw new InputError('This was not made by Encrypt Text', `It starts with version ${raw[0]}, and this tool reads version ${ENC.version}. It may be from another tool, or damaged.`);
  if (raw.length < ENC_HEADER + ENC.tagBytes) throw new InputError('The encrypted text is too short', 'Part of it is missing. Copy all of it and try again.');
  return { version: raw[0], salt: raw.subarray(1, 1 + ENC.saltBytes), iv: raw.subarray(1 + ENC.saltBytes, ENC_HEADER), ciphertext: raw.subarray(ENC_HEADER) };
}

export class WrongPassphrase extends Error {}
export async function decryptSealed(s: Sealed, key: CryptoKey): Promise<string> {
  let plain: Uint8Array;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv }, key, s.ciphertext)); } catch { throw new WrongPassphrase(); }
  try { return fromUtf8(plain); } catch { throw new InputError('This decrypted to binary data, not text'); }
}
export async function decryptText(b64: string, passphrase: string): Promise<string> {
  const s = openSealed(b64);
  return decryptSealed(s, await deriveKey(passphrase, s.salt));
}

// ---------- random strings, IDs, PINs ----------

/**
 * randomBelow from src/engines/passwords.ts (a uniform whole number from 0 to n - 1, values that would favour
 * some numbers thrown away), drawing from a pool of secure random numbers so long strings stay fast.
 */
export function pooledRandom(): (n: number) => number {
  const pool = new Uint32Array(1024);
  let i = pool.length;
  return (n: number) => {
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    for (;;) {
      if (i === pool.length) { crypto.getRandomValues(pool); i = 0; }
      const v = pool[i++];
      if (v < limit) return v % n;
    }
  };
}

const graphemes = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
/**
 * The distinct characters of an alphabet, in the order given. A character is what a reader sees as one: a flag,
 * a family emoji or an accented letter stays whole (code points where the browser cannot tell).
 */
export function alphabetOf(s: string): { chars: string[]; repeats: number; spaces: boolean } {
  const all = graphemes ? Array.from(graphemes.segment(s), (g) => g.segment) : Array.from(s);
  const chars = [...new Set(all)];
  return { chars, repeats: all.length - chars.length, spaces: chars.some((c) => /\s/.test(c)) };
}

export function randomString(length: number, chars: string[], pick: (n: number) => number): string {
  let s = '';
  for (let i = 0; i < length; i++) s += chars[pick(chars.length)];
  return s;
}

export const bitsOf = (length: number, alphabet: number) => length * Math.log2(alphabet);

const SUP: Record<string, string> = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (n: number) => String(n).split('').map((c) => SUP[c] ?? c).join('');

/** A large count in words from its base-10 logarithm: "950", "12,000", "3.4 million", "1.2 × 10²⁵". */
export function bigWords(log10: number): string {
  if (log10 < 6) return Math.round(10 ** log10).toLocaleString('en-US');
  const names: [number, string][] = [[15, 'quadrillion'], [12, 'trillion'], [9, 'billion'], [6, 'million']];
  for (const [e, name] of names) {
    if (log10 >= e && log10 < e + 3) {
      const v = 10 ** (log10 - e);
      return `${Number(v.toPrecision(v < 10 ? 2 : 3)).toLocaleString('en-US')} ${name}`;
    }
  }
  let exp = Math.floor(log10);
  let mant = Number((10 ** (log10 - exp)).toPrecision(2));
  if (mant >= 10) { mant /= 10; exp += 1; }
  return `${mant} × 10${sup(exp)}`;
}

/** A length of time in words, from the base-10 logarithm of a number of hours. */
export function durationWords(log10Hours: number): string {
  const hours = 10 ** log10Hours;
  const n = (v: number, w: string) => `about ${v.toLocaleString('en-US')} ${w}${v === 1 ? '' : 's'}`;
  if (hours < 1 / 60) return 'less than a minute';
  if (hours < 1) return n(Math.round(hours * 60), 'minute');
  if (hours < 48) return n(Math.round(hours), 'hour');
  if (hours < 24 * 60) return n(Math.round(hours / 24), 'day');
  if (hours < 24 * 730) return n(Math.round(hours / (24 * 30.44)), 'month');
  const log10Years = log10Hours - Math.log10(24 * 365.25);
  if (log10Years < 6) return n(Number((10 ** log10Years).toPrecision(2)), 'year');
  return `about ${bigWords(log10Years)} years`;
}

/**
 * How many IDs can be made before the chance of at least one repeat reaches `p`, as a base-10 logarithm:
 * n ≈ √(2 · N · ln(1 / (1 − p))), where N = alphabet^size is the number of possible IDs (the birthday bound).
 */
export function log10IdsForCollision(alphabet: number, size: number, p = 0.01): number {
  const log10N = size * Math.log10(alphabet);
  return Math.max(Math.log10(2), 0.5 * (Math.log10(2 * Math.log(1 / (1 - p))) + log10N));
}

// PINs that people pick far more often than chance: well-known ones, and (by pattern) years and dates.
export const COMMON_PINS = [
  '1234', '1111', '0000', '1212', '7777', '1004', '2000', '4444', '2222', '6969',
  '9999', '3333', '5555', '6666', '1122', '1313', '8888', '4321', '2001', '1010',
  '2580', '0852', '1478', '1230', '0123', '9876', '1357', '2468', '1379', '1590',
  '5683', '0007', '1984', '2020', '5678', '3698', '7410', '1470', '1011', '0101',
  '123456', '654321', '111111', '000000', '121212', '112233', '123123', '666666', '696969', '159753',
  '147258', '789456', '123321', '555555', '777777', '987654', '999999', '131313', '12345678', '87654321',
  '11111111', '00000000', '12121212', '1234567890',
];
const COMMON = new Set(COMMON_PINS);
const pad2 = (n: number) => String(n).padStart(2, '0');
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

let datesCache: Map<number, Set<string>> | null = null;
const NO_DATES = new Set<string>();
/** Birthday-style PINs: years 1900–2029; DDMM and MMDD; DDMMYY, MMDDYY and YYMMDD; DDMMYYYY, MMDDYYYY and YYYYMMDD. */
function datePins(length: number): Set<string> {
  if (!datesCache) {
    const m = new Map<number, Set<string>>([[4, new Set()], [6, new Set()], [8, new Set()]]);
    for (let y = 1900; y <= 2029; y++) m.get(4)!.add(String(y));
    for (let mo = 1; mo <= 12; mo++) {
      for (let d = 1; d <= DAYS[mo - 1]; d++) {
        const dd = pad2(d), mm = pad2(mo);
        m.get(4)!.add(dd + mm).add(mm + dd);
        for (let y = 0; y < 100; y++) { const yy = pad2(y); m.get(6)!.add(dd + mm + yy).add(mm + dd + yy).add(yy + mm + dd); }
        for (let y = 1900; y <= 2029; y++) { const yyyy = String(y); m.get(8)!.add(dd + mm + yyyy).add(mm + dd + yyyy).add(yyyy + mm + dd); }
      }
    }
    datesCache = m;
  }
  return datesCache.get(length) ?? NO_DATES;
}

export const isCommonPin = (pin: string) => COMMON.has(pin) || datePins(pin.length).has(pin);
/** True when a digit follows itself (1123). */
export const hasRepeat = (pin: string) => /(\d)\1/.test(pin);
/** True when three digits run up or down by one (345, 987). */
export function hasSequence(pin: string): boolean {
  for (let i = 2; i < pin.length; i++) {
    const a = pin.charCodeAt(i - 2), b = pin.charCodeAt(i - 1), c = pin.charCodeAt(i);
    if ((b - a === 1 && c - b === 1) || (b - a === -1 && c - b === -1)) return true;
  }
  return false;
}

export interface PinRules { noRepeat: boolean; noSequence: boolean; noCommon: boolean }
export const pinAllowed = (pin: string, r: PinRules) => !(r.noRepeat && hasRepeat(pin)) && !(r.noSequence && hasSequence(pin)) && !(r.noCommon && isCommonPin(pin));

/** How many PINs of this length the rules allow: an exact count (repeats and runs by counting, common PINs by listing). */
export function countPins(length: number, r: PinRules): number {
  // ways[d][s]: PINs so far ending in digit d, where s is the last step: 0 = none or other, 1 = +1, 2 = -1.
  let ways = Array.from({ length: 10 }, () => [1, 0, 0]);
  for (let pos = 1; pos < length; pos++) {
    const next = Array.from({ length: 10 }, () => [0, 0, 0]);
    for (let d = 0; d < 10; d++) {
      for (let s = 0; s < 3; s++) {
        const w = ways[d][s];
        if (!w) continue;
        for (let e = 0; e < 10; e++) {
          if (r.noRepeat && e === d) continue;
          const step = e - d === 1 ? 1 : e - d === -1 ? 2 : 0;
          if (r.noSequence && step && step === s) continue;
          next[e][step] += w;
        }
      }
    }
    ways = next;
  }
  let total = ways.reduce((t, row) => t + row[0] + row[1] + row[2], 0);
  if (r.noCommon) {
    const rest = { ...r, noCommon: false };
    const listed = new Set([...COMMON_PINS.filter((p) => p.length === length), ...datePins(length)]);
    for (const p of listed) if (pinAllowed(p, rest)) total--;
  }
  return total;
}

export function makePin(length: number, r: PinRules, pick: (n: number) => number): string {
  for (let tries = 0; tries < 100_000; tries++) {
    let pin = '';
    for (let i = 0; i < length; i++) pin += String(pick(10));
    if (pinAllowed(pin, r)) return pin;
  }
  return '';
}

/** A passphrase of `count` words. `digit` adds one random digit to the end of a random word. */
export function makePassphrase(words: readonly string[], count: number, o: { sep: string; cap: boolean; digit: boolean }, pick: (n: number) => number): string {
  const list = Array.from({ length: count }, () => words[pick(words.length)]).map((w) => (o.cap ? w.charAt(0).toUpperCase() + w.slice(1) : w));
  if (o.digit) { const i = pick(count); list[i] += String(pick(10)); }
  return list.join(o.sep);
}
/** Bits of randomness in a passphrase: log2(list size) per word, plus the digit and where it went. */
export const passphraseBits = (listSize: number, count: number, digit: boolean) => count * Math.log2(listSize) + (digit ? Math.log2(10 * count) : 0);
