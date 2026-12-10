// Key generation for the Key Pair, SSH Key and RSA Key generators. Web Crypto makes the keys (crypto.subtle,
// with the browser's secure random numbers); this file writes them out as PEM (PKCS#8, SPKI and PKCS#1), JWK and
// OpenSSH (public lines and the openssh-key-v1 private format), with fingerprints and ssh-keygen's randomart.
import {
  bitLength, bytes, concat, derSeq, derUint, fromB64, randomBytes, toB64, toB64Url, toPem, utf8, type Bytes,
} from './dev-security';

export type KeySpec = { alg: 'RSA'; bits: number } | { alg: 'ECDSA'; curve: 'P-256' | 'P-384' } | { alg: 'Ed25519' };

/** Thrown when this browser's Web Crypto cannot make the key (Ed25519 in older browsers). */
export class Unsupported extends Error {}

export interface KeySet {
  spec: KeySpec;
  /** "RSA 3072-bit", "ECDSA P-256", "Ed25519". */
  label: string;
  bits: number;
  pkcs8: Bytes;
  spki: Bytes;
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey;
  /** RFC 7638 SHA-256 thumbprint, also used as the JWKs' kid. */
  thumbprint: string;
  /** The OpenSSH public key blob and its type name ("ssh-ed25519", "ssh-rsa", "ecdsa-sha2-nistp256"). */
  sshType: string;
  sshBlob: Bytes;
  /** The random number OpenSSH writes twice in its private key file, fixed per key so the file only changes with the key. */
  check: number;
}

const RSA_EXPONENT = bytes(1, 0, 1); // 65537

async function makeKeys(spec: KeySpec): Promise<CryptoKeyPair> {
  if (spec.alg === 'RSA') {
    return crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: spec.bits, publicExponent: RSA_EXPONENT, hash: 'SHA-256' }, true, ['sign', 'verify']);
  }
  if (spec.alg === 'ECDSA') return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: spec.curve }, true, ['sign', 'verify']);
  try {
    return (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  } catch {
    throw new Unsupported('This browser cannot make Ed25519 keys. Recent versions of Chrome, Edge, Firefox and Safari can. RSA keys work in every browser.');
  }
}

// JWK members in a tidy order; key_ops, ext and alg from the browser are left out, so the key suits any use.
const JWK_ORDER = ['kty', 'crv', 'kid', 'n', 'e', 'x', 'y', 'd', 'p', 'q', 'dp', 'dq', 'qi'] as const;
function tidyJwk(j: JsonWebKey, kid: string): JsonWebKey {
  const src: Record<string, unknown> = { ...j, kid };
  const out: Record<string, unknown> = {};
  for (const k of JWK_ORDER) if (src[k] !== undefined) out[k] = src[k];
  return out as JsonWebKey;
}

/** The RFC 7638 thumbprint: SHA-256 of the required public members, in order, with no spaces. */
export async function jwkThumbprint(j: JsonWebKey): Promise<string> {
  const req = j.kty === 'RSA' ? { e: j.e, kty: j.kty, n: j.n } : j.kty === 'EC' ? { crv: j.crv, kty: j.kty, x: j.x, y: j.y } : { crv: j.crv, kty: j.kty, x: j.x };
  return toB64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(JSON.stringify(req)))));
}

export async function generateKeySet(spec: KeySpec): Promise<KeySet> {
  return keySetOf(spec, await makeKeys(spec));
}

/** Every written form of a key pair (made here, or imported for tests). Both keys must be extractable. */
export async function keySetOf(spec: KeySpec, pair: CryptoKeyPair): Promise<KeySet> {
  const [pkcs8, spki, priv, pub] = await Promise.all([
    crypto.subtle.exportKey('pkcs8', pair.privateKey), crypto.subtle.exportKey('spki', pair.publicKey),
    crypto.subtle.exportKey('jwk', pair.privateKey), crypto.subtle.exportKey('jwk', pair.publicKey),
  ]);
  const thumbprint = await jwkThumbprint(pub);
  const { type, blob } = sshPublicBlob(pub);
  const bits = spec.alg === 'RSA' ? bitLength(fromB64(pub.n!)) : spec.alg === 'ECDSA' ? Number(spec.curve.slice(2)) : 256;
  return {
    spec, bits, thumbprint, sshType: type, sshBlob: blob, check: new DataView(randomBytes(4).buffer).getUint32(0),
    label: spec.alg === 'RSA' ? `RSA ${bits}-bit` : spec.alg === 'ECDSA' ? `ECDSA ${spec.curve}` : 'Ed25519',
    pkcs8: new Uint8Array(pkcs8), spki: new Uint8Array(spki),
    privateJwk: tidyJwk(priv, thumbprint), publicJwk: tidyJwk(pub, thumbprint),
  };
}

// ---------- PEM and PKCS#1 ----------

export const pkcs8Pem = (k: KeySet) => toPem('PRIVATE KEY', k.pkcs8);
export const spkiPem = (k: KeySet) => toPem('PUBLIC KEY', k.spki);
const jwkInt = (j: JsonWebKey, name: keyof JsonWebKey) => fromB64(String(j[name] ?? ''), 'Base64URL');

/** An RSA private key as PKCS#1 RSAPrivateKey DER, written from its JWK values (RFC 8017, A.1.2). */
export function rsaPkcs1Private(j: JsonWebKey): Bytes {
  return derSeq(derUint(bytes(0)), ...(['n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi'] as const).map((k) => derUint(jwkInt(j, k))));
}
/** An RSA public key as PKCS#1 RSAPublicKey DER (RFC 8017, A.1.1). */
export const rsaPkcs1Public = (j: JsonWebKey): Bytes => derSeq(derUint(jwkInt(j, 'n')), derUint(jwkInt(j, 'e')));
export const pkcs1PrivatePem = (k: KeySet) => toPem('RSA PRIVATE KEY', rsaPkcs1Private(k.privateJwk));
export const pkcs1PublicPem = (k: KeySet) => toPem('RSA PUBLIC KEY', rsaPkcs1Public(k.publicJwk));

export const jwkText = (j: JsonWebKey) => `${JSON.stringify(j, null, 2)}\n`;

// ---------- OpenSSH ----------

const u32 = (n: number) => bytes(n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
/** An SSH "string": a 4-byte length, then the bytes (RFC 4251, section 5). */
export const sshString = (v: Uint8Array | string) => { const b = typeof v === 'string' ? utf8(v) : v; return concat(u32(b.length), b); };
/** An SSH "mpint": a positive number in the fewest bytes, with a zero byte first when the top bit is set. */
export function mpint(b: Uint8Array): Bytes {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  const v = b.subarray(i);
  return sshString(v.length && v[0] & 0x80 ? concat(bytes(0), v) : v);
}

const SSH_CURVE: Record<string, string> = { 'P-256': 'nistp256', 'P-384': 'nistp384', 'P-521': 'nistp521' };
const COORD: Record<string, number> = { 'P-256': 32, 'P-384': 48, 'P-521': 66 };
/** Left-pads a coordinate to its curve's size. */
const padTo = (b: Bytes, n: number) => (b.length >= n ? b : concat(new Uint8Array(n - b.length), b));

/** The OpenSSH public key blob of a public JWK (RFC 4253 for RSA, RFC 5656 for ECDSA, RFC 8709 for Ed25519). */
export function sshPublicBlob(j: JsonWebKey): { type: string; blob: Bytes } {
  if (j.kty === 'RSA') return { type: 'ssh-rsa', blob: concat(sshString('ssh-rsa'), mpint(jwkInt(j, 'e')), mpint(jwkInt(j, 'n'))) };
  if (j.kty === 'EC') {
    const name = SSH_CURVE[j.crv!];
    const q = concat(bytes(4), padTo(jwkInt(j, 'x'), COORD[j.crv!]), padTo(jwkInt(j, 'y'), COORD[j.crv!]));
    return { type: `ecdsa-sha2-${name}`, blob: concat(sshString(`ecdsa-sha2-${name}`), sshString(name), sshString(q)) };
  }
  return { type: 'ssh-ed25519', blob: concat(sshString('ssh-ed25519'), sshString(jwkInt(j, 'x'))) };
}

/** The line for authorized_keys and id_*.pub files: type, Base64 blob and an optional comment. */
export const sshPublicLine = (k: KeySet, comment = '') => `${k.sshType} ${toB64(k.sshBlob)}${comment.trim() ? ` ${comment.trim()}` : ''}`;

/** "SHA256:…" as ssh-keygen prints it: Base64 of the SHA-256 of the blob, without padding. */
export async function sshFingerprint(blob: Bytes): Promise<{ text: string; digest: Bytes }> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', blob));
  return { text: `SHA256:${toB64(digest).replace(/=+$/, '')}`, digest };
}

/** The key type as ssh-keygen names it in fingerprints and randomart. */
export const sshTypeName = (k: KeySet) => (k.spec.alg === 'Ed25519' ? 'ED25519' : k.spec.alg === 'RSA' ? 'RSA' : 'ECDSA');

/** "256 SHA256:… comment (ED25519)", the line ssh-keygen -l prints. */
export const sshKeygenLine = (k: KeySet, fingerprint: string, comment = '') => `${k.bits} ${fingerprint} ${comment.trim() || 'no comment'} (${sshTypeName(k)})`;

/**
 * The private key in OpenSSH's own format ("openssh-key-v1", as ssh-keygen writes it since OpenSSH 7.8), without
 * a passphrase: cipher and KDF "none". `check` is the random number repeated twice that ssh-keygen uses to spot a
 * wrong passphrase. Ed25519 and RSA only.
 */
export function opensshPrivate(k: KeySet, comment = '', check = k.check): string {
  const j = k.privateJwk;
  let body: Bytes;
  if (k.spec.alg === 'Ed25519') {
    const pub = jwkInt(j, 'x'), seed = jwkInt(j, 'd');
    body = concat(sshString('ssh-ed25519'), sshString(pub), sshString(concat(seed, pub)));
  } else if (k.spec.alg === 'RSA') {
    // OpenSSH's order: n, e, d, then iqmp (q⁻¹ mod p, the JWK's qi), p, q.
    body = concat(sshString('ssh-rsa'), ...(['n', 'e', 'd', 'qi', 'p', 'q'] as const).map((n) => mpint(jwkInt(j, n))));
  } else {
    throw new Error('OpenSSH private keys are written for Ed25519 and RSA only.');
  }
  let section = concat(u32(check), u32(check), body, sshString(comment.trim()));
  // Padded with 1, 2, 3… to a multiple of the cipher's block size, which is 8 for "none".
  const pad: number[] = [];
  for (let i = 1; (section.length + pad.length) % 8; i++) pad.push(i);
  section = concat(section, new Uint8Array(pad));
  const blob = concat(utf8('openssh-key-v1'), bytes(0), sshString('none'), sshString('none'), sshString(new Uint8Array(0)), u32(1), sshString(k.sshBlob), sshString(section));
  return toPem('OPENSSH PRIVATE KEY', blob, 70);
}

/**
 * ssh-keygen's randomart ("drunken bishop"): a 17 × 9 field walked from the centre, two bits of the fingerprint
 * at a time, each square marked by how often it was visited. S marks the start and E the end.
 */
export function randomart(digest: Uint8Array, title: string, hashName = 'SHA256'): string {
  const W = 17, H = 9, CHARS = ' .o+=*BOX@%&#/^SE', len = CHARS.length - 1;
  const field = Array.from({ length: W }, () => new Array<number>(H).fill(0));
  let x = W >> 1, y = H >> 1;
  for (const byte of digest) {
    let input = byte;
    for (let b = 0; b < 4; b++) {
      x = Math.min(W - 1, Math.max(0, x + (input & 1 ? 1 : -1)));
      y = Math.min(H - 1, Math.max(0, y + (input & 2 ? 1 : -1)));
      if (field[x][y] < len - 2) field[x][y]++;
      input >>= 2;
    }
  }
  field[W >> 1][H >> 1] = len - 1;
  field[x][y] = len;
  const border = (label: string) => {
    const t = label.length > W ? '' : label;
    const left = Math.floor((W - t.length) / 2);
    return `+${'-'.repeat(left)}${t}${'-'.repeat(W - left - t.length)}+`;
  };
  const rows: string[] = [border(`[${title}]`)];
  for (let r = 0; r < H; r++) {
    let line = '|';
    for (let c = 0; c < W; c++) line += CHARS[Math.min(field[c][r], len)];
    rows.push(`${line}|`);
  }
  rows.push(border(`[${hashName}]`));
  return rows.join('\n');
}

// ---------- files ----------

export interface KeyFile { name: string; text: string }
/** Several key files in one ZIP (fflate loads only when this is used). */
export async function zipKeys(files: KeyFile[]): Promise<Blob> {
  const { zipSync, strToU8 } = await import('fflate');
  const data = zipSync(Object.fromEntries(files.map((f) => [f.name, strToU8(f.text)])), { level: 6 });
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}
