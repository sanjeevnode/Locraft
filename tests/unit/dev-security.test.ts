// Batch dev-security: encodings, TOTP, HMAC, JWT, text encryption, key formats and the random generators, checked
// against published test vectors (RFC 4648, 4226, 6238, 4231, 7515, 7638, 8032), against keys and tokens made by an
// independent implementation (Python's cryptography package, pasted below), and against openssl for RSA keys.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { defaultOptions, withoutSecrets, type Options } from '@/engines/kit';
import type { TextResult } from '@/engines/text';
import { TEXT_ENGINES } from '@/engines/more/dev-security';
import {
  alphabetOf, bigWords, bitLength, readAll, bitsOf, countPins, decodeJwt, decryptText, der, derLength, derOid, derUint, durationWords,
  encryptText, ENC, fromB64, fromBase32, fromHex, fromUtf8, groupCode, hasRepeat, hasSequence, hmacKey, hotp, InputError,
  isCommonPin, log10IdsForCollision, makePassphrase, makePin, oidString, openSealed, otpauthUri, passphraseBits, pinAllowed,
  pkcs8Info, pooledRandom, randomString, readOtpInput, readPem, readPrivateKey, readPublicKey, readTlv, signJwt, spkiInfo, toB64,
  toB64Url, toBase32, toHex, totp, utf8, verifyJwt, WrongPassphrase, COMMON_PINS, type Bytes, type PinRules,
} from '@/engines/more/lib/dev-security';
import {
  generateKeySet, jwkThumbprint, keySetOf, opensshPrivate, pkcs1PrivatePem, pkcs1PublicPem, pkcs8Pem, randomart, rsaPkcs1Private,
  spkiPem, sshFingerprint, sshKeygenLine, sshPublicLine, type KeySet, type KeySpec,
} from '@/engines/more/lib/dev-security-keys';
import { WORDS } from '@/engines/more/lib/dev-security-words';

async function run(slug: string, input = '', opts: Options = {}): Promise<TextResult> {
  const engine = TEXT_ENGINES[slug]();
  return engine.run(input, { ...defaultOptions(engine), ...opts });
}
const stat = (r: TextResult, label: string) => r.stats?.find(([k]) => k === label)?.[1];
const row = (r: TextResult, label: string) => r.rows?.find(([k]) => k === label)?.[1];
const ascii = (s: string) => new TextEncoder().encode(s) as Bytes;
const repeat = (byte: number, n: number) => new Uint8Array(n).fill(byte) as Bytes;
/** What a function throws, as an InputError. */
function inputError(f: () => unknown): InputError {
  try { f(); } catch (e) { if (e instanceof InputError) return e; throw e; }
  throw new Error('expected an InputError');
}
async function inputErrorAsync(p: Promise<unknown>): Promise<InputError> {
  try { await p; } catch (e) { if (e instanceof InputError) return e; throw e; }
  throw new Error('expected an InputError');
}

// ---------- fixtures from an independent implementation (Python cryptography 50) ----------
// Made once with Python's cryptography package: keys, and tokens it signed over the same header and payload.
const PY = {
  rsaPrivate: '-----BEGIN PRIVATE KEY-----\nMIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQDJWy+xZ1By6S9W\nEyFFuS+q72btlmoZ7KTGWPUiVjIy8MuDl4t4dDClZ9CZLjzoI15PiJd3L9mYKGsW\n7b/Wev6MJd9sP1kvQV0KAJC0/RddiHKbFcrY7GjdRcWfo6n65s8t5UIFTFcYPcao\n8TxSUaeU6LiBhptY6s3TEQ/4eFa2umtHKq94bnUTO/4PtAtFMoHWdHVbt8rlUfzj\nETeFjDjPxmuqWGJ6Rir7BoB5o4XVEyITOm8+m059ltp1oZ0WMTosNvO1NSiJwSCe\nxiUxbfe4SrjtQSOf/av+jmlCcIvb+uMfniUcDkJJTOnCjdrobWm9+jHv90Jlakq3\nhYVf1jfDAgMBAAECggEAT5IX4lDUE10ABlFP/Dgm1LN/ptMigbUpFnLwCE4sz0Gm\nAw4foQ21bZ/9aJNDoW7cpaxyQrjnkcAjNa/leBIpxmNvC91q1ohLhpjblpJPqfgy\nZgPyIdAmzo50ftYT5aFRbS8kbGiTIHLFL10Je/Rlt6xRwWnauQQtK0QaXhPcHKAR\npiCs69GxH6auKbs7c6g9yqMaGGxrKzxQWrRxXfxXRkjZe1i4uxZvCvnlkR2fLdCT\nUqEpe+27UsPkZPdFlHef15p7NhYCWtF//Zk6x8vk8tosOS5FmvjW+uSmn7GAq1kJ\nwV0J/e7NT9KxGPSF2RqT2QmgxSI9ryxB778w7N7BGQKBgQD1nzavXpKJKhkdufad\n8sqCLD61R0tIM3AFOGXrx38iSvurVXBzQmsWJdU7LcVsrbokzeytV8xlV0RL0QXR\nJsL1UWZPHyZaSkhxT7+go8XG+wLzdbODqHzJkZT+BunwIQinbo06pfF/bWuHk1ts\nzOHkRiTgi3cNHowQbric0386GQKBgQDR3StcAmgJzwNG0NxCvA1uJJWJPnGa7kOI\nrjwNYVhSty7lW6PzjLHlMvg4cO21UsiZ/wiDgNXJvGuQY5mU/RMZUzU95JXB98TZ\nP6mSn7/RQ+EzmrBHJ6mXHxTLZJDmUm7Lc44r+5A3rPFSzqRCgnsCZnTFR1nA2al6\nBq4cW8T0OwKBgElVeu9LLjcTwaH1duNbrQjGiwZ2vcxVxzlXyF5oFtY3SwKxpLxU\n9UIMk6hylwJGsE/yx5pNn3IWZwa35qO2jfjOj9xJsZq9mPlz1QPyQceSBCSKXMmP\nUYqhE7nweIJAaqQKxtHe38aq9bLp1R8b4MnWA4ajPS1GlI0HcckpAFBpAoGANfXr\nVy4bOCJtUkET0Wju/xoTBQX0SgTngnZiZIJaJnKJcVndzxqnByrS3hhTVqMhh08n\nDkELN2LmOWsSq1djGMjnULG8u/IMQFv5KwU+Wf1dI1qr5q/REFVikGWcSEx7xn5A\n2RhG3bnvFv6hB6TrIhPcBHmzHz4YMJMVI5+JBc8CgYANzWi7qOFvHwBtV8gfnzqQ\nH1LsZzVoJznMCtYge59wTu+C0PBv1zLBZiHI2vwyP6tqT7uRr7oEd7Ccu+kDRFPo\nCsKETVFjRGyGQfLzciGBwdLPi1rWb2Zto0s+UdnInozimm+MpPR1mk0QDMDE4tZl\nYcCk/LaMOni87/43/RmF3w==\n-----END PRIVATE KEY-----\n',
  rsaPublic: '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAyVsvsWdQcukvVhMhRbkv\nqu9m7ZZqGeykxlj1IlYyMvDLg5eLeHQwpWfQmS486CNeT4iXdy/ZmChrFu2/1nr+\njCXfbD9ZL0FdCgCQtP0XXYhymxXK2Oxo3UXFn6Op+ubPLeVCBUxXGD3GqPE8UlGn\nlOi4gYabWOrN0xEP+HhWtrprRyqveG51Ezv+D7QLRTKB1nR1W7fK5VH84xE3hYw4\nz8ZrqlhiekYq+waAeaOF1RMiEzpvPptOfZbadaGdFjE6LDbztTUoicEgnsYlMW33\nuEq47UEjn/2r/o5pQnCL2/rjH54lHA5CSUzpwo3a6G1pvfox7/dCZWpKt4WFX9Y3\nwwIDAQAB\n-----END PUBLIC KEY-----\n',
  rsaJwk: { kty: 'RSA', n: 'yVsvsWdQcukvVhMhRbkvqu9m7ZZqGeykxlj1IlYyMvDLg5eLeHQwpWfQmS486CNeT4iXdy_ZmChrFu2_1nr-jCXfbD9ZL0FdCgCQtP0XXYhymxXK2Oxo3UXFn6Op-ubPLeVCBUxXGD3GqPE8UlGnlOi4gYabWOrN0xEP-HhWtrprRyqveG51Ezv-D7QLRTKB1nR1W7fK5VH84xE3hYw4z8ZrqlhiekYq-waAeaOF1RMiEzpvPptOfZbadaGdFjE6LDbztTUoicEgnsYlMW33uEq47UEjn_2r_o5pQnCL2_rjH54lHA5CSUzpwo3a6G1pvfox7_dCZWpKt4WFX9Y3ww', e: 'AQAB' },
  ecPrivate: '-----BEGIN PRIVATE KEY-----\nMIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgvB3/0YXsWoyOds+Y\nYjzOH8qW2IqlOAFeMafE3Dkm9fehRANCAAT6TiKyR0R170KEUBwtWbNQ+VaVxJNB\nrIwujKkvjSWbkS4WQOBQa1vgTG7m1tFIFrVoDIle//6OhAU4kA8hndIW\n-----END PRIVATE KEY-----\n',
  ecPublic: '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE+k4iskdEde9ChFAcLVmzUPlWlcST\nQayMLoypL40lm5EuFkDgUGtb4Exu5tbRSBa1aAyJXv/+joQFOJAPIZ3SFg==\n-----END PUBLIC KEY-----\n',
  ecJwk: { kty: 'EC', crv: 'P-256', x: '-k4iskdEde9ChFAcLVmzUPlWlcSTQayMLoypL40lm5E', y: 'LhZA4FBrW-BMbubW0UgWtWgMiV7__o6EBTiQDyGd0hY' },
  edPublic: '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAAg4g+9npkaob1kvLgD0YR1IquMexhVX5y2ynvk6TtOs=\n-----END PUBLIC KEY-----\n',
  RS256: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJuYW1lIjoiQWRhIiwiaWF0IjoxNzAwMDAwMDAwfQ.gspAXUqhCcWH3Qq9yjyv_muyteSz54BsfVHOq_Hxo8ZoE0Dk-63wnFh9hgP6oNqoRVeA-BnS7Mcat07AXyP0A14La-B5BSnrSD_4df7j_A80SClfXRBJiq96SYKMjPG3SbiM5QutGxL1rYKz2VHiu1RF1n6XlcbjlHQ9YG5N63kLJLlMU6p-ACpj70d7czS5pLZr46UKxVIgXChBkP0B8_X0Q9nVYB-xjbzO5L4UGqvaviXvcp1sXs-r7jsKMbkosaJ5sxNP0psD-hmQwFkG7Ksoj81qgM74Gv1oFTQcbE7Cp-R6gHDhxE9QCjU9VTVVoCYqk8pWS_0zXwUXi7gtAw',
  PS256: 'eyJhbGciOiJQUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJuYW1lIjoiQWRhIiwiaWF0IjoxNzAwMDAwMDAwfQ.AsfnX7Wes8Ed-H9W1vrFOuzWIpe9ayjonxtsHHWsdutz_QEVNmF2wh-AQRt35yzcC4iZUedBj1tlntqvKoVLQH9NGPT9F9dLq7OVrCTLMz4JeVhUHkuDDwLrNlS19IJjD4rzo29P0Q_Vk3PuS9JN-Gn1qkqvmS7RJSvmkXpv-N8Uf9rbA5FGXZcEzmhJnpRJrPRF9a4SJqEbQhKvs6LT-GynVYvnrlHWWZ1MT1BzW9j2bGtYWMVJnBt_ZYP_7yWF0Ql3npiQXYAuHUntvGQt4tfGrIkmq0MYOJ-MdxOY-L1ubVJESWRptA4UNHrVezWonw6s4vSUo4JwKgH68cJdog',
  ES256: 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJuYW1lIjoiQWRhIiwiaWF0IjoxNzAwMDAwMDAwfQ.2lpPonktNcaC990bec8MOq1MLvkZ41oA1NgXApqwvV6fk5J30iX-SdB1F1ABueHqjxbtP0r8c5r-q7tcMmgyAw',
  EdDSA: 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMiLCJuYW1lIjoiQWRhIiwiaWF0IjoxNzAwMDAwMDAwfQ.wUx7wKG3BehBdvpPtwAaVe8XmVPpijtEOs4fIrEZ1RaZqFmqD3W0cjJSI_D_S1Ovz3j1m2ew9UWoBgU0ECp8AA',
  // OpenSSH files Python wrote for the RFC 8032 test key and for the RSA key above, with their check numbers.
  sshEd25519: {
    public: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINdamAGCsQq31Uv+08lkBzoO4XLz2qYjJa8CGmj3B1Ea',
    fingerprint: 'SHA256:bbXpuKG6zhzdmnxq256TlqzFBzRl2f6OOg722cYNbU8',
    check: 3218827300,
    private: '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtz\nc2gtZWQyNTUxOQAAACDXWpgBgrEKt9VL/tPJZAc6DuFy89qmIyWvAhpo9wdRGgAA\nAIi/22gkv9toJAAAAAtzc2gtZWQyNTUxOQAAACDXWpgBgrEKt9VL/tPJZAc6DuFy\n89qmIyWvAhpo9wdRGgAAAECdYbGd7/1aYLqESvSS7CzEREnFaXsyaRlwO6wDHK5/\nYNdamAGCsQq31Uv+08lkBzoO4XLz2qYjJa8CGmj3B1EaAAAAAAECAwQF\n-----END OPENSSH PRIVATE KEY-----\n',
  },
  sshRsa: {
    public: 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDJWy+xZ1By6S9WEyFFuS+q72btlmoZ7KTGWPUiVjIy8MuDl4t4dDClZ9CZLjzoI15PiJd3L9mYKGsW7b/Wev6MJd9sP1kvQV0KAJC0/RddiHKbFcrY7GjdRcWfo6n65s8t5UIFTFcYPcao8TxSUaeU6LiBhptY6s3TEQ/4eFa2umtHKq94bnUTO/4PtAtFMoHWdHVbt8rlUfzjETeFjDjPxmuqWGJ6Rir7BoB5o4XVEyITOm8+m059ltp1oZ0WMTosNvO1NSiJwSCexiUxbfe4SrjtQSOf/av+jmlCcIvb+uMfniUcDkJJTOnCjdrobWm9+jHv90Jlakq3hYVf1jfD',
    fingerprint: 'SHA256:NRDXuz6iut0S85bREowx38GgInvsqV5oJ/cIAvg9tZc',
    check: 3249879524,
    private: '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAABFwAAAAdz\nc2gtcnNhAAAAAwEAAQAAAQEAyVsvsWdQcukvVhMhRbkvqu9m7ZZqGeykxlj1IlYy\nMvDLg5eLeHQwpWfQmS486CNeT4iXdy/ZmChrFu2/1nr+jCXfbD9ZL0FdCgCQtP0X\nXYhymxXK2Oxo3UXFn6Op+ubPLeVCBUxXGD3GqPE8UlGnlOi4gYabWOrN0xEP+HhW\ntrprRyqveG51Ezv+D7QLRTKB1nR1W7fK5VH84xE3hYw4z8ZrqlhiekYq+waAeaOF\n1RMiEzpvPptOfZbadaGdFjE6LDbztTUoicEgnsYlMW33uEq47UEjn/2r/o5pQnCL\n2/rjH54lHA5CSUzpwo3a6G1pvfox7/dCZWpKt4WFX9Y3wwAAA7jBtTnkwbU55AAA\nAAdzc2gtcnNhAAABAQDJWy+xZ1By6S9WEyFFuS+q72btlmoZ7KTGWPUiVjIy8MuD\nl4t4dDClZ9CZLjzoI15PiJd3L9mYKGsW7b/Wev6MJd9sP1kvQV0KAJC0/RddiHKb\nFcrY7GjdRcWfo6n65s8t5UIFTFcYPcao8TxSUaeU6LiBhptY6s3TEQ/4eFa2umtH\nKq94bnUTO/4PtAtFMoHWdHVbt8rlUfzjETeFjDjPxmuqWGJ6Rir7BoB5o4XVEyIT\nOm8+m059ltp1oZ0WMTosNvO1NSiJwSCexiUxbfe4SrjtQSOf/av+jmlCcIvb+uMf\nniUcDkJJTOnCjdrobWm9+jHv90Jlakq3hYVf1jfDAAAAAwEAAQAAAQBPkhfiUNQT\nXQAGUU/8OCbUs3+m0yKBtSkWcvAITizPQaYDDh+hDbVtn/1ok0OhbtylrHJCuOeR\nwCM1r+V4EinGY28L3WrWiEuGmNuWkk+p+DJmA/Ih0CbOjnR+1hPloVFtLyRsaJMg\ncsUvXQl79GW3rFHBadq5BC0rRBpeE9wcoBGmIKzr0bEfpq4puztzqD3KoxoYbGsr\nPFBatHFd/FdGSNl7WLi7Fm8K+eWRHZ8t0JNSoSl77btSw+Rk90WUd5/Xmns2FgJa\n0X/9mTrHy+Ty2iw5LkWa+Nb65KafsYCrWQnBXQn97s1P0rEY9IXZGpPZCaDFIj2v\nLEHvvzDs3sEZAAAAgA3NaLuo4W8fAG1XyB+fOpAfUuxnNWgnOcwK1iB7n3BO74LQ\n8G/XMsFmIcja/DI/q2pPu5GvugR3sJy76QNEU+gKwoRNUWNEbIZB8vNyIYHB0s+L\nWtZvZm2jSz5R2ciejOKab4yk9HWaTRAMwMTi1mVhwKT8tow6eLzv/jf9GYXfAAAA\ngQD1nzavXpKJKhkdufad8sqCLD61R0tIM3AFOGXrx38iSvurVXBzQmsWJdU7LcVs\nrbokzeytV8xlV0RL0QXRJsL1UWZPHyZaSkhxT7+go8XG+wLzdbODqHzJkZT+Bunw\nIQinbo06pfF/bWuHk1tszOHkRiTgi3cNHowQbric0386GQAAAIEA0d0rXAJoCc8D\nRtDcQrwNbiSViT5xmu5DiK48DWFYUrcu5Vuj84yx5TL4OHDttVLImf8Ig4DVybxr\nkGOZlP0TGVM1PeSVwffE2T+pkp+/0UPhM5qwRyeplx8Uy2SQ5lJuy3OOK/uQN6zx\nUs6kQoJ7AmZ0xUdZwNmpegauHFvE9DsAAAAAAQID\n-----END OPENSSH PRIVATE KEY-----\n',
  },
  // AES-256-GCM made by Python: passphrase "correct horse battery staple", salt 00 01 … 0f, IV 64 65 … 6f.
  sealed: 'AQABAgMEBQYHCAkKCwwNDg9kZWZnaGlqa2xtbm/ChePu0yfYKe66b4QVZ5L4Jgompf2joNrv8dWyaawZ/cg3HZa4ioSs',
  sealedText: 'Hello, Locraft. ✓ 🔐',
};
const PY_PAYLOAD = { sub: '123', name: 'Ada', iat: 1700000000 };

/** The bytes inside a PEM block. */
const pemBytes = (pem: string) => fromB64(pem.replace(/-----[^-]+-----/g, ''));

// ---------- encodings ----------

describe('byte encodings', () => {
  it('writes and reads Base64 and Base64URL (RFC 4648 section 10)', () => {
    const vectors: [string, string][] = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];
    for (const [plain, b64] of vectors) {
      expect(toB64(ascii(plain))).toBe(b64);
      expect(fromUtf8(fromB64(b64))).toBe(plain);
      expect(fromUtf8(fromB64(b64.replace(/=+$/, '')))).toBe(plain);
    }
    expect(toB64Url(new Uint8Array([0xfb, 0xff, 0xbf]))).toBe('-_-_');
    expect(toHex(fromB64('-_-_'))).toBe('fbffbf');
    expect(toHex(fromB64(' +/+/\n'))).toBe('fbffbf');
  });
  it('explains Base64 it cannot read', () => {
    expect(inputError(() => fromB64('ab*d')).detail).toContain('"*" at character 3');
    expect(inputError(() => fromB64('ab=d')).detail).toContain('An "=" can only come at the very end');
    expect(inputError(() => fromB64('abcde')).detail).toContain('a character is missing or extra');
  });
  it('writes and reads Base32 (RFC 4648 section 10)', () => {
    const vectors: [string, string][] = [['', ''], ['f', 'MY======'], ['fo', 'MZXQ===='], ['foo', 'MZXW6==='], ['foob', 'MZXW6YQ='], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI======']];
    for (const [plain, b32] of vectors) {
      expect(toBase32(ascii(plain))).toBe(b32);
      expect(fromUtf8(fromBase32(b32))).toBe(plain);
    }
    expect(toBase32(ascii('foobar'), false)).toBe('MZXW6YTBOI');
    expect(fromUtf8(fromBase32('mzxw 6ytb-oi'))).toBe('foobar');
  });
  it('points at the wrong character in a Base32 key', () => {
    const e = inputError(() => fromBase32('JBSWY3DP0HPK'));
    expect(e.detail).toContain('"0" at character 9');
    expect(e.detail).toContain('no 0, 1, 8 or 9');
    expect(inputError(() => fromBase32('ab!')).detail).toContain('only the letters A to Z and the digits 2 to 7');
    // The position counts the text as typed (spaces included) and whole characters (an emoji is one).
    expect(inputError(() => fromBase32('JBSW Y3DP 0HPK')).detail).toContain('"0" at character 11');
    expect(inputError(() => fromBase32('JBSW🔐Y3DP')).detail).toContain('"🔐" at character 5');
    expect(inputError(() => fromBase32('JBSW=Y3DP')).detail).toContain('"=" at character 5. An "=" can only come at the very end.');
  });
  it('reads hex with spaces, colons and 0x, and explains mistakes', () => {
    expect(toHex(fromHex('0x0A:ff 10'))).toBe('0aff10');
    expect(inputError(() => fromHex('abc')).detail).toContain('3 hex digits');
    expect(inputError(() => fromHex('zz')).detail).toContain('"z" at character 1');
  });
  it('keeps unicode and emoji intact through UTF-8 and Base64', () => {
    const s = 'Grüße 👋🏽 日本';
    expect(fromUtf8(fromB64(toB64(utf8(s))))).toBe(s);
    expect(() => fromUtf8(new Uint8Array([0xff]))).toThrow();
  });
  it('handles 5 MB of bytes quickly', () => {
    const big = new Uint8Array(5 * 1024 * 1024).map((_, i) => i * 7);
    const t = performance.now();
    const back = fromB64(toB64(big));
    expect(back.length).toBe(big.length);
    expect(back[12345]).toBe(big[12345]);
    expect(toHex(big).length).toBe(big.length * 2);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('DER', () => {
  it('encodes lengths, integers and object identifiers as X.690 says', () => {
    expect(derLength(5)).toEqual([5]);
    expect(derLength(200)).toEqual([0x81, 200]);
    expect(derLength(1190)).toEqual([0x82, 0x04, 0xa6]);
    expect(toHex(derUint(new Uint8Array([0x00, 0x00, 0x7f])))).toBe('02017f');
    expect(toHex(derUint(new Uint8Array([0x80])))).toBe('02020080');
    expect(toHex(derUint(new Uint8Array([0, 0])))).toBe('020100');
    expect(toHex(derOid('1.2.840.113549.1.1.1'))).toBe('06092a864886f70d010101');
    expect(toHex(derOid('1.3.101.112'))).toBe('06032b6570');
    expect(toHex(derOid('1.2.840.10045.3.1.7'))).toBe('06082a8648ce3d030107');
    expect(oidString(derOid('1.3.132.0.34').subarray(2))).toBe('1.3.132.0.34');
  });
  it('reads elements back and refuses truncated ones', () => {
    const seq = der(0x30, derUint(new Uint8Array([1])), derUint(new Uint8Array([0xff])));
    const t = readTlv(seq);
    expect(t.tag).toBe(0x30);
    expect(toHex(t.value)).toBe('020101020200ff');
    expect(inputError(() => readTlv(seq.subarray(0, 5))).title).toBe('The key is damaged or incomplete');
    expect(bitLength(new Uint8Array([0, 0x01, 0xff]))).toBe(9);
  });
});

// ---------- one-time codes ----------

describe('TOTP and HOTP', () => {
  it('matches the HOTP values of RFC 4226 appendix D', async () => {
    const key = await hmacKey(ascii('12345678901234567890'), 'SHA-1');
    const codes = await Promise.all(Array.from({ length: 10 }, (_, i) => hotp(key, i, 6)));
    expect(codes).toEqual(['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']);
  });
  it('matches every TOTP value of RFC 6238 appendix B', async () => {
    const seeds = { 'SHA-1': ascii('12345678901234567890'), 'SHA-256': ascii('12345678901234567890123456789012'), 'SHA-512': ascii('1234567890123456789012345678901234567890123456789012345678901234') } as const;
    const table: [number, string, string, string][] = [
      [59, '94287082', '46119246', '90693936'],
      [1111111109, '07081804', '68084774', '25091201'],
      [1111111111, '14050471', '67062674', '99943326'],
      [1234567890, '89005924', '91819424', '93441116'],
      [2000000000, '69279037', '90698825', '38618901'],
      [20000000000, '65353130', '77737706', '47863826'],
    ];
    for (const [time, sha1, sha256, sha512] of table) {
      expect(await totp(seeds['SHA-1'], time, { digits: 8, hash: 'SHA-1' })).toBe(sha1);
      expect(await totp(seeds['SHA-256'], time, { digits: 8, hash: 'SHA-256' })).toBe(sha256);
      expect(await totp(seeds['SHA-512'], time, { digits: 8, hash: 'SHA-512' })).toBe(sha512);
    }
    // Six digits are the last six of the eight, and a 60-second period halves the counter.
    expect(await totp(seeds['SHA-1'], 59, { digits: 6 })).toBe('287082');
    expect(await totp(seeds['SHA-1'], 59, { digits: 6, period: 60 })).toBe('755224');
  });
  it('reads a Base32 secret or an otpauth:// link with its settings', () => {
    const plain = readOtpInput(' jbsw y3dp ehpk 3pxp ');
    expect(plain.base32).toBe('JBSWY3DPEHPK3PXP');
    expect(toHex(plain.secret)).toBe('48656c6c6f21deadbeef'); // "Hello!" then DE AD BE EF
    const link = readOtpInput('otpauth://totp/ACME%20Co:john.doe@email.com?secret=HXDMVJECJJWSRB3HWIZR4IFUGFTMXBOZ&issuer=ACME%20Co&algorithm=SHA256&digits=8&period=60');
    expect(link).toMatchObject({ base32: 'HXDMVJECJJWSRB3HWIZR4IFUGFTMXBOZ', issuer: 'ACME Co', account: 'john.doe@email.com', hash: 'SHA-256', digits: 8, period: 60 });
    expect(readOtpInput('otpauth://totp/Example:alice@google.com?secret=JBSWY3DPEHPK3PXP&issuer=Example')).toMatchObject({ issuer: 'Example', account: 'alice@google.com', hash: 'SHA-1', digits: 6, period: 30 });
    expect(readOtpInput('otpauth://totp/alice?secret=JBSWY3DPEHPK3PXP')).toMatchObject({ account: 'alice', issuer: undefined });
  });
  it('explains links it cannot use', () => {
    expect(inputError(() => readOtpInput('otpauth://hotp/x?secret=JBSWY3DP&counter=1')).title).toBe('This is a counter-based (HOTP) link');
    expect(inputError(() => readOtpInput('otpauth://totp/x?issuer=a')).title).toBe('This link has no secret');
    expect(inputError(() => readOtpInput('otpauth://totp/x?secret=JBSWY3DP&algorithm=MD5')).title).toContain('"MD5" is not supported');
    expect(inputError(() => readOtpInput('otpauth://totp/x?secret=JBSWY3DP&digits=7')).title).toBe('Codes of 7 digits are not supported');
    expect(inputError(() => readOtpInput('A')).title).toBe('The secret is too short');
    expect(inputError(() => readOtpInput('JBSWY3DP1')).title).toBe('This is not a valid Base32 key');
  });
  it('writes an otpauth:// link that reads back the same', () => {
    const uri = otpauthUri({ base32: 'JBSWY3DPEHPK3PXP', issuer: 'Acme & Co', account: 'ana@example.com', hash: 'SHA-256', digits: 8, period: 60 });
    expect(uri).toBe('otpauth://totp/Acme%20%26%20Co:ana%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Acme%20%26%20Co&algorithm=SHA256&digits=8&period=60');
    expect(readOtpInput(uri)).toMatchObject({ base32: 'JBSWY3DPEHPK3PXP', issuer: 'Acme & Co', account: 'ana@example.com', hash: 'SHA-256', digits: 8, period: 60 });
    expect(otpauthUri({ base32: 'AB', hash: 'SHA-1', digits: 6, period: 30 })).toBe('otpauth://totp/Account?secret=AB&algorithm=SHA1&digits=6&period=30');
    expect(groupCode('123456')).toBe('123 456');
    expect(groupCode('12345678')).toBe('1234 5678');
  });
});

// ---------- HMAC ----------

describe('HMAC Generator', () => {
  // RFC 4231 test cases 1, 2, 3, 4, 6 and 7 (case 5 is a truncated output). Web Crypto has no SHA-224.
  const cases: { key: Bytes; data: Bytes; sha256: string; sha384: string; sha512: string }[] = [
    { key: repeat(0x0b, 20), data: ascii('Hi There'), sha256: 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7', sha384: 'afd03944d84895626b0825f4ab46907f15f9dadbe4101ec682aa034c7cebc59cfaea9ea9076ede7f4af152e8b2fa9cb6', sha512: '87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cdedaa833b7d6b8a702038b274eaea3f4e4be9d914eeb61f1702e696c203a126854' },
    { key: ascii('Jefe'), data: ascii('what do ya want for nothing?'), sha256: '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', sha384: 'af45d2e376484031617f78d2b58a6b1b9c7ef464f5a01b47e42ec3736322445e8e2240ca5e69e2c78b3239ecfab21649', sha512: '164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea2505549758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737' },
    { key: repeat(0xaa, 20), data: repeat(0xdd, 50), sha256: '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe', sha384: '88062608d3e6ad8a0aa2ace014c8a86f0aa635d947ac9febe83ef4e55966144b2a5ab39dc13814b94e3ab6e101a34f27', sha512: 'fa73b0089d56a284efb0f0756c890be9b1b5dbdd8ee81a3655f83e33b2279d39bf3e848279a722c806b485a47e67c807b946a337bee8942674278859e13292fb' },
    { key: Uint8Array.from({ length: 25 }, (_, i) => i + 1) as Bytes, data: repeat(0xcd, 50), sha256: '82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b', sha384: '3e8a69b7783c25851933ab6290af6ca77a9981480850009cc5577c6e1f573b4e6801dd23c4a7d679ccf8a386c674cffb', sha512: 'b0ba465637458c6990e5a8c5f61d4af7e576d97ff94b872de76f8050361ee3dba91ca5c11aa25eb4d679275cc5788063a5f19741120c4f2de2adebeb10a298dd' },
    { key: repeat(0xaa, 131), data: ascii('Test Using Larger Than Block-Size Key - Hash Key First'), sha256: '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54', sha384: '4ece084485813e9088d2c63a041bc5b44f9ef1012a2b588f3cd11f05033ac4c60c2ef6ab4030fe8296248df163f44952', sha512: '80b24263c7c1a3ebb71493c1dd7be8b49b46d1f41b4aeec1121b013783f8f3526b56d037e05f2598bd0fd2215d6a1e5295e64f73f63f0aec8b915a985d786598' },
    { key: repeat(0xaa, 131), data: ascii('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.'), sha256: '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2', sha384: '6617178e941f020d351e2f254e8fd32c602420feb0b8fb9adccebb82461e99c5a678cc31e799176d3860e6110c46523e', sha512: 'e37b6a775dc87dbaa4dfa9f96e5e3ffddebd71f8867289865df5a32d20cdc944b6022cac3c4982b10d5eeb55c3e4de15134676fb6de0446065c97440fa8c6a58' },
  ];
  it('matches RFC 4231 for SHA-256, SHA-384 and SHA-512, with the key as hex', async () => {
    for (const c of cases) {
      // The messages that are not text are only checked through the library; the engine takes text.
      const text = new TextDecoder('utf-8', { fatal: false }).decode(c.data);
      const isText = toHex(utf8(text)) === toHex(c.data);
      for (const [alg, want] of [['SHA-256', c.sha256], ['SHA-384', c.sha384], ['SHA-512', c.sha512]] as const) {
        const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(c.key, alg), c.data));
        expect(toHex(mac)).toBe(want);
        if (isText) {
          const r = await run('hmac-generator', text, { secret: toHex(c.key), keyFormat: 'hex', alg });
          expect(r.output).toBe(want);
          expect(stat(r, 'HMAC')).toBe(`${want.length * 4} bits`);
        }
      }
    }
  });
  it('takes the key as text or Base64 and gives hex or Base64', async () => {
    const r = await run('hmac-generator', 'what do ya want for nothing?', { secret: 'Jefe' });
    expect(r.output).toBe(cases[1].sha256);
    expect(stat(r, 'Key')).toBe('4 bytes');
    expect(stat(r, 'Message')).toBe('28 bytes');
    expect(r.outputName).toBe('hmac-sha-256.txt');
    const b64 = await run('hmac-generator', 'what do ya want for nothing?', { secret: 'SmVmZQ==', keyFormat: 'base64', out: 'base64' });
    expect(b64.output).toBe(toB64(fromHex(cases[1].sha256)));
    // HMAC-SHA-1 of the classic example (also given on Wikipedia).
    const sha1 = await run('hmac-generator', 'The quick brown fox jumps over the lazy dog', { secret: 'key', alg: 'SHA-1' });
    expect(sha1.output).toBe('de7c9b85b8b78aa6bc8a7a36f70a90701c9db4d9');
    expect(sha1.message?.title).toBe('HMAC-SHA-1 is for older systems');
  });
  it('asks for a key, explains bad keys and signs empty, emoji and huge messages', async () => {
    expect(await run('hmac-generator', '')).toEqual({});
    expect((await run('hmac-generator', 'hello')).message?.title).toBe('Enter the secret key');
    expect((await run('hmac-generator', 'hello', { secret: 'xyz', keyFormat: 'hex' })).message).toMatchObject({ tone: 'danger', title: 'This is not valid hex key' });
    const empty = await run('hmac-generator', '', { secret: 'key' });
    expect(empty.output).toBe('5d5d139563c95b5967b9bd9a8c9b233a9dedb45072794cd232dc1b74832607d0');
    expect(empty.message?.title).toBe('The message is empty');
    const emoji = await run('hmac-generator', '🔐 ünïcödé', { secret: 'κλειδί' });
    const expected = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(utf8('κλειδί'), 'SHA-256'), utf8('🔐 ünïcödé')));
    expect(emoji.output).toBe(toHex(expected));
    const big = await run('hmac-generator', 'a'.repeat(5 * 1024 * 1024), { secret: 'key' });
    expect(big.output).toMatch(/^[0-9a-f]{64}$/);
    expect(stat(big, 'Message')).toBe('5.0 MB');
  });
  it('keeps the secret out of saved settings', () => {
    const engine = TEXT_ENGINES['hmac-generator']();
    expect(withoutSecrets(engine.options, { ...defaultOptions(engine), secret: 'hunter2' })).not.toHaveProperty('secret');
  });
});

// ---------- JWT ----------

describe('JWT signing and checking', () => {
  // RFC 7515 appendix A.1: HS256 with a JWK "oct" key, header with a line break. It expired in 2011.
  const RFC_TOKEN = 'eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  const RFC_KEY = 'AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow';
  // The well-known example token from jwt.io.
  const JWTIO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  const NOW = 1_800_000_000;

  it('decodes a token and explains ones that are not JWTs', () => {
    const d = decodeJwt(`Bearer ${JWTIO}`);
    expect(d.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(d.payload).toEqual({ sub: '1234567890', name: 'John Doe', iat: 1516239022 });
    expect(inputError(() => decodeJwt('abc.def')).detail).toContain('This has 2');
    expect(inputError(() => decodeJwt('a.b.c.d.e')).title).toBe('This is an encrypted token (JWE)');
    expect(inputError(() => decodeJwt('eyJ"x.y.z')).title).toBe('This token has a character a JWT cannot have');
    expect(inputError(() => decodeJwt(`${toB64Url(utf8('not json'))}.e30.`)).title).toBe('The header is not JSON');
    expect(inputError(() => decodeJwt('W10.e30.')).title).toBe('The header is not a JSON object');
  });
  it('checks the RFC 7515 HS256 example: right signature, but expired', async () => {
    const r = await verifyJwt(RFC_TOKEN, { kind: 'secret', secret: fromB64(RFC_KEY) }, NOW);
    expect(r.status).toBe('expired');
    expect(r.signatureOk).toBe(true);
    // Just before its exp time it is valid.
    expect((await verifyJwt(RFC_TOKEN, { kind: 'secret', secret: fromB64(RFC_KEY) }, 1300819379)).status).toBe('valid');
    // At its exp second it has expired (RFC 7519, 4.1.4: the time must be before exp).
    expect((await verifyJwt(RFC_TOKEN, { kind: 'secret', secret: fromB64(RFC_KEY) }, 1300819380)).status).toBe('expired');
    // With leeway, a few seconds late still passes.
    expect((await verifyJwt(RFC_TOKEN, { kind: 'secret', secret: fromB64(RFC_KEY) }, 1300819390, 30)).status).toBe('valid');
  });
  it('refuses exp and nbf that are not numbers, and copes with times beyond any date', async () => {
    const key = utf8('k'.repeat(32));
    const sign = (payload: object, header: object = { alg: 'HS256' }) => signJwt(header as Record<string, unknown>, payload as Record<string, unknown>, key);
    const asText = await verifyJwt(await sign({ exp: '4102444800' }), { kind: 'secret', secret: key }, NOW);
    expect(asText.status).toBe('bad-time');
    expect(asText.detail).toContain('"exp" is "4102444800", not a number of seconds');
    expect((await verifyJwt(await sign({ nbf: null }), { kind: 'secret', secret: key }, NOW)).status).toBe('bad-time');
    expect((await verifyJwt(await sign({ nbf: NOW, exp: NOW + 60 }), { kind: 'secret', secret: key }, NOW)).status).toBe('valid');
    expect((await verifyJwt(await sign({ nbf: NOW + 60 }), { kind: 'secret', secret: key }, NOW)).status).toBe('not-yet-valid');
    // Far beyond what a date can hold: no crash, shown as it is.
    const far = await sign({ exp: 1e20, iat: -1e20 });
    expect((await verifyJwt(far, { kind: 'secret', secret: key }, NOW)).status).toBe('valid');
    const shown = await run('jwt-signature-verifier', far, { secret: 'k'.repeat(32) });
    expect(shown.message?.title).toBe('Valid signature');
    expect(row(shown, 'Expires (exp)')).toBe('100000000000000000000 (beyond any date)');
    const textTime = await run('jwt-signature-verifier', await sign({ exp: 'soon' }), { secret: 'k'.repeat(32) });
    expect(textTime.message).toMatchObject({ tone: 'danger', title: 'Invalid time claim' });
    expect(row(textTime, 'Expires (exp)')).toBe('"soon" (not a number)');
    // A token without alg is refused at once, before any key is asked for.
    const noAlg = await sign({ sub: 'x' }, { typ: 'JWT', alg: 'HS256' });
    const stripped = `${toB64Url(utf8('{"typ":"JWT"}'))}.${noAlg.split('.')[1]}.${noAlg.split('.')[2]}`;
    const refused = await run('jwt-signature-verifier', stripped);
    expect(refused.message?.title).toBe('Unsigned token refused');
    expect(refused.message?.text).toContain('The header has no alg');
    expect(row(refused, 'Algorithm (alg)')).toBe('missing');
    expect((await verifyJwt(`${toB64Url(utf8('{"alg":7}'))}.e30.AA`, { kind: 'secret', secret: key }, NOW)).status).toBe('unsupported');
  });
  it('shows an expiry inside the leeway as such, not as expired', async () => {
    const key = 'k'.repeat(32);
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt({ alg: 'HS256' }, { exp: now - 5 }, utf8(key));
    const late = await run('jwt-signature-verifier', token, { secret: key, leeway: 60 });
    expect(late.message?.title).toBe('Valid signature');
    expect(stat(late, 'Expires')).toBe('Within leeway');
    const strict = await run('jwt-signature-verifier', token, { secret: key });
    expect(strict.message?.title).toBe('Expired');
    expect(stat(strict, 'Expires')).toBe('Expired');
  });
  it('checks the jwt.io example and catches a wrong secret or a changed payload', async () => {
    expect((await verifyJwt(JWTIO, { kind: 'secret', secret: utf8('your-256-bit-secret') }, NOW)).status).toBe('valid');
    expect((await verifyJwt(JWTIO, { kind: 'secret', secret: utf8('wrong') }, NOW)).status).toBe('invalid');
    const [h, , s] = JWTIO.split('.');
    const forged = `${h}.${toB64Url(utf8('{"sub":"1234567890","name":"John Doe","admin":true}'))}.${s}`;
    expect((await verifyJwt(forged, { kind: 'secret', secret: utf8('your-256-bit-secret') }, NOW)).status).toBe('invalid');
  });
  it('refuses alg none and algorithm confusion', async () => {
    const none = `${toB64Url(utf8('{"alg":"none"}'))}.${toB64Url(utf8('{"sub":"x"}'))}.`;
    expect((await verifyJwt(none, { kind: 'secret', secret: utf8('x') }, NOW)).status).toBe('unsigned');
    expect((await verifyJwt(none, { kind: 'public', text: PY.rsaPublic }, NOW)).status).toBe('unsigned');
    // An HS256 token checked with an RSA public key: accepting it would let anyone forge tokens.
    expect((await verifyJwt(JWTIO, { kind: 'public', text: PY.rsaPublic }, NOW)).status).toBe('wrong-algorithm');
    expect((await verifyJwt(PY.RS256, { kind: 'secret', secret: utf8('x') }, NOW)).status).toBe('wrong-algorithm');
    expect((await verifyJwt(PY.ES256, { kind: 'public', text: PY.rsaPublic }, NOW)).status).toBe('wrong-algorithm');
    const odd = `${toB64Url(utf8('{"alg":"XY999"}'))}.e30.AA`;
    expect((await verifyJwt(odd, { kind: 'secret', secret: utf8('x') }, NOW)).status).toBe('unsupported');
  });
  it('verifies RS256, PS256, ES256 and EdDSA tokens signed by Python, with PEM and JWK keys', async () => {
    for (const [token, key] of [
      [PY.RS256, PY.rsaPublic], [PY.RS256, JSON.stringify(PY.rsaJwk)], [PY.PS256, PY.rsaPublic], [PY.PS256, JSON.stringify(PY.rsaJwk)],
      [PY.ES256, PY.ecPublic], [PY.ES256, JSON.stringify(PY.ecJwk)], [PY.EdDSA, PY.edPublic],
      // A public key pasted into one line (as some boxes do) and a JWK set.
      [PY.ES256, PY.ecPublic.replace(/\n/g, '')], [PY.RS256, JSON.stringify({ keys: [PY.rsaJwk] })],
    ]) {
      const r = await verifyJwt(token, { kind: 'public', text: key }, NOW);
      expect(r.status, `${token.slice(0, 20)} with ${key.slice(0, 30)}`).toBe('valid');
    }
    // A JWK that names an algorithm only checks tokens of that algorithm.
    expect((await verifyJwt(PY.RS256, { kind: 'public', text: JSON.stringify({ ...PY.rsaJwk, alg: 'RS256' }) }, NOW)).status).toBe('valid');
    const marked = await verifyJwt(PY.PS256, { kind: 'public', text: JSON.stringify({ ...PY.rsaJwk, alg: 'RS256' }) }, NOW);
    expect(marked.status).toBe('wrong-algorithm');
    expect(marked.detail).toContain('"alg": "RS256"');
    const [h, p, s] = PY.ES256.split('.');
    const flipped = `${h}.${p}.${s.slice(0, 10)}${s[10] === 'A' ? 'B' : 'A'}${s.slice(11)}`;
    expect((await verifyJwt(flipped, { kind: 'public', text: PY.ecPublic }, NOW)).status).toBe('invalid');
  });
  it('signs RS256 exactly as Python does (PKCS#1 v1.5 is deterministic) and its own PS256 and ES256 verify', async () => {
    const key = readPrivateKey(PY.rsaPrivate);
    expect(key.kind).toEqual({ type: 'RSA', bits: 2048 });
    expect(await signJwt({ alg: 'RS256', typ: 'JWT' }, PY_PAYLOAD, key)).toBe(PY.RS256);
    // The same key with its line breaks lost, as a password box does.
    expect(await signJwt({ alg: 'RS256', typ: 'JWT' }, PY_PAYLOAD, readPrivateKey(PY.rsaPrivate.replace(/\n/g, '')))).toBe(PY.RS256);
    const ps = await signJwt({ alg: 'PS256', typ: 'JWT' }, PY_PAYLOAD, key);
    expect((await verifyJwt(ps, { kind: 'public', text: PY.rsaPublic }, NOW)).status).toBe('valid');
    const es = await signJwt({ alg: 'ES256', typ: 'JWT' }, PY_PAYLOAD, readPrivateKey(PY.ecPrivate));
    expect(fromB64(es.split('.')[2]).length).toBe(64);
    expect((await verifyJwt(es, { kind: 'public', text: PY.ecPublic }, NOW)).status).toBe('valid');
    const hs = await signJwt({ alg: 'HS256', typ: 'JWT' }, { sub: '1234567890', name: 'John Doe', iat: 1516239022 }, utf8('your-256-bit-secret'));
    expect(hs).toBe(JWTIO);
  });
  it('explains keys of the wrong kind', async () => {
    expect((await inputErrorAsync(signJwt({ alg: 'ES256' }, {}, readPrivateKey(PY.rsaPrivate)))).title).toBe('This key does not fit ES256');
    expect(inputError(() => readPrivateKey(PY.rsaPublic)).title).toBe('This is a public key');
    expect(inputError(() => readPrivateKey('-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIIB\n-----END ENCRYPTED PRIVATE KEY-----')).title).toBe('This key is protected by a passphrase');
    expect(inputError(() => readPrivateKey('-----BEGIN PRIVATE KEY-----\nMIIB')).title).toBe('The key is cut off');
    expect(inputError(() => readPublicKey(PY.ecPrivate)).title).toBe('This is a private key');
    expect(inputError(() => readPublicKey(JSON.stringify({ ...PY.ecJwk, d: 'abc' }))).title).toBe('This JWK holds a private or secret key');
    expect(inputError(() => readPublicKey('hello')).title).toBe('This is not a public key');
    expect(readPem('nothing here')).toBeNull();
  });
  it('reads older PEM forms: PKCS#1 RSA and SEC 1 EC private keys', async () => {
    // PKCS#8 is version, algorithm, then the PKCS#1 key in an OCTET STRING.
    const [, , octet] = readAll(readTlv(pemBytes(PY.rsaPrivate)).value);
    const pkcs1 = `-----BEGIN RSA PRIVATE KEY-----\n${toB64(octet.value)}\n-----END RSA PRIVATE KEY-----`;
    expect(await signJwt({ alg: 'RS256', typ: 'JWT' }, PY_PAYLOAD, readPrivateKey(pkcs1))).toBe(PY.RS256);
    // SEC 1 "EC PRIVATE KEY" for the same EC key, with its curve named inside, as openssl writes it.
    const [, , ecOctet] = readAll(readTlv(pemBytes(PY.ecPrivate)).value);
    const sec1 = readAll(readTlv(ecOctet.value).value);
    const withCurve = der(0x30, ...sec1.filter((t) => t.tag !== 0xa0).slice(0, 2).map((t) => t.raw), der(0xa0, derOid('1.2.840.10045.3.1.7')), ...sec1.filter((t) => t.tag === 0xa1).map((t) => t.raw));
    const es = await signJwt({ alg: 'ES256' }, { a: 1 }, readPrivateKey(`-----BEGIN EC PRIVATE KEY-----\n${toB64(withCurve)}\n-----END EC PRIVATE KEY-----`));
    expect((await verifyJwt(es, { kind: 'public', text: PY.ecPublic }, NOW)).status).toBe('valid');
  });

  it('JWT Generator: validates the JSON with its position and signs with the chosen claims', async () => {
    const broken = await run('jwt-generator', '{\n  "sub": "1",\n  "name": \n}', { secret: 'x'.repeat(32) });
    expect(broken.message).toMatchObject({ tone: 'danger', title: 'The payload is not valid JSON' });
    expect(broken.message?.text).toMatch(/^Line 4, column 1/);
    expect((await run('jwt-generator', '[1, 2]', { secret: 'x' })).message?.title).toBe('The payload must be a JSON object');
    expect((await run('jwt-generator', '{"a":1}')).message?.title).toBe('Enter the secret to sign the token');
    const secretText = 'a-long-random-secret-of-32-bytes';
    const before = Math.floor(Date.now() / 1000);
    const r = await run('jwt-generator', '{"sub":"42","name":"Zoë 🌍"}', { secret: secretText, nbf: true, minutes: 30, kid: 'k1' });
    const token = r.output!;
    const d = decodeJwt(token);
    expect(d.header).toEqual({ alg: 'HS256', typ: 'JWT', kid: 'k1' });
    const p = d.payload as Record<string, number | string>;
    expect(p.name).toBe('Zoë 🌍');
    expect(Number(p.iat)).toBeGreaterThanOrEqual(before);
    expect(p.nbf).toBe(p.iat);
    expect(Number(p.exp) - Number(p.iat)).toBe(1800);
    expect((await verifyJwt(token, { kind: 'secret', secret: utf8(secretText) }, Number(p.iat))).status).toBe('valid');
    expect(row(r, 'Header')).toBe('{"alg":"HS256","typ":"JWT","kid":"k1"}');
    // A short secret is signed but flagged; claims already in the payload are replaced and said so.
    expect((await run('jwt-generator', '{"a":1}', { secret: 'short', alg: 'HS512' })).message?.title).toBe('This secret is short');
    expect((await run('jwt-generator', '{"iat":1}', { secret: secretText })).message?.title).toBe("The payload's iat was replaced");
    const plain = await run('jwt-generator', '{"a":1}', { secret: secretText, iat: false, exp: false });
    expect(decodeJwt(plain.output!).payload).toEqual({ a: 1 });
  });
  it('JWT Generator: signs RS256, PS256 and ES256 with a pasted private key', async () => {
    expect((await run('jwt-generator', '{"a":1}', { alg: 'RS256' })).message?.title).toBe('Paste the private key to sign the token');
    for (const [alg, key, pub] of [['RS256', PY.rsaPrivate, PY.rsaPublic], ['PS256', PY.rsaPrivate, PY.rsaPublic], ['ES256', PY.ecPrivate, PY.ecPublic]]) {
      const r = await run('jwt-generator', JSON.stringify(PY_PAYLOAD), { alg, secretKey: key.replace(/\n/g, ''), iat: false, exp: false });
      expect((await verifyJwt(r.output!, { kind: 'public', text: pub }, NOW)).status, alg).toBe('valid');
      if (alg === 'RS256') expect(r.output).toBe(PY.RS256);
    }
    expect((await run('jwt-generator', '{"a":1}', { alg: 'ES256', secretKey: PY.rsaPrivate })).message?.title).toBe('This key does not fit ES256');
    const engine = TEXT_ENGINES['jwt-generator']();
    const kept = withoutSecrets(engine.options, { ...defaultOptions(engine), secret: 's', secretKey: 'k' });
    expect(kept).not.toHaveProperty('secret');
    expect(kept).not.toHaveProperty('secretKey');
  });
  it('JWT Signature Verifier: shows the claims, then the verdict', async () => {
    const sample = TEXT_ENGINES['jwt-signature-verifier']().sample!;
    const unchecked = await run('jwt-signature-verifier', sample);
    expect(stat(unchecked, 'Signature')).toBe('Not checked');
    expect(unchecked.message?.text).toContain('locraft-example-secret');
    expect(unchecked.output).toContain('"name": "Ada Lovelace"');
    expect(row(unchecked, 'Subject (sub)')).toBe('1234567890');
    const ok = await run('jwt-signature-verifier', sample, { secret: 'locraft-example-secret' });
    expect(ok.message).toMatchObject({ tone: 'success', title: 'Valid signature' });
    expect(stat(ok, 'Signature')).toBe('Valid');
    expect(stat(ok, 'Expires')).toMatch(/^in \d+ years$/);
    const wrong = await run('jwt-signature-verifier', sample, { secret: 'nope' });
    expect(wrong.message).toMatchObject({ tone: 'danger', title: 'Invalid signature' });
    const expired = await run('jwt-signature-verifier', RFC_TOKEN, { secret: RFC_KEY, secretFormat: 'base64' });
    expect(expired.message?.title).toBe('Expired');
    expect(stat(expired, 'Expires')).toBe('Expired');
    const confused = await run('jwt-signature-verifier', JWTIO, { keyKind: 'public', publicKey: PY.rsaPublic });
    expect(confused.message?.title).toBe('Wrong algorithm');
    const pem = await run('jwt-signature-verifier', PY.ES256, { keyKind: 'public', publicKey: PY.ecPublic });
    expect(pem.message?.title).toBe('Valid signature');
    const priv = await run('jwt-signature-verifier', PY.ES256, { keyKind: 'public', publicKey: PY.ecPrivate });
    expect(priv.message).toMatchObject({ tone: 'danger', title: 'This is a private key' });
    expect((await run('jwt-signature-verifier', 'hello')).message?.title).toBe('This does not look like a JWT');
    const none = await run('jwt-signature-verifier', `${toB64Url(utf8('{"alg":"none"}'))}.${toB64Url(utf8('{}'))}.`);
    expect(none.message?.title).toBe('Unsigned token refused');
  });
});

// ---------- text encryption ----------

describe('Encrypt Text and Decrypt Text', () => {
  it('produces exactly what an independent AES-GCM implementation produces (known salt and IV)', async () => {
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i) as Bytes;
    const iv = Uint8Array.from({ length: 12 }, (_, i) => 100 + i) as Bytes;
    expect(await encryptText(PY.sealedText, 'correct horse battery staple', { salt, iv })).toBe(PY.sealed);
    expect(await decryptText(PY.sealed, 'correct horse battery staple')).toBe(PY.sealedText);
  }, 30_000);
  it('lays the bytes out as documented', () => {
    const s = openSealed(PY.sealed);
    expect(s.version).toBe(1);
    expect(toHex(s.salt)).toBe('000102030405060708090a0b0c0d0e0f');
    expect(toHex(s.iv)).toBe('6465666768696a6b6c6d6e6f');
    expect(s.ciphertext.length).toBe(utf8(PY.sealedText).length + ENC.tagBytes);
    expect(ENC.iterations).toBe(600_000);
  });
  it('tells a wrong passphrase or changed text from damaged input', async () => {
    await expect(decryptText(PY.sealed, 'correct horse battery stapler')).rejects.toBeInstanceOf(WrongPassphrase);
    const raw = fromB64(PY.sealed);
    raw[raw.length - 20] ^= 1;
    await expect(decryptText(toB64(raw), 'correct horse battery staple')).rejects.toBeInstanceOf(WrongPassphrase);
    expect(inputError(() => openSealed(PY.sealed.slice(0, 40))).title).toBe('The encrypted text is too short');
    expect(inputError(() => openSealed(`B${PY.sealed.slice(1)}`)).title).toBe('This was not made by Encrypt Text');
    expect(inputError(() => openSealed('not base64!')).detail).toContain('"!" at character 11');
  }, 30_000);
  it('round-trips unicode through both engines, with fresh salt and IV each time', async () => {
    const text = 'Line one\nLínea dos 🔒\n第三行';
    const enc = TEXT_ENGINES['encrypt-text']();
    const opts = { ...defaultOptions(enc), passphrase: 'a long enough passphrase' };
    const a = (await enc.run(text, opts)).output!;
    const b = (await enc.run(text, opts)).output!;
    expect(a).not.toBe(b);
    expect(toHex(openSealed(a).iv)).not.toBe(toHex(openSealed(b).iv));
    const back = await run('decrypt-text', `  ${a}\n`, { passphrase: 'a long enough passphrase' });
    expect(back.output).toBe(text);
    expect(back.message?.title).toBe('Decrypted');
    const wrong = await run('decrypt-text', a, { passphrase: 'another passphrase' });
    expect(wrong.message).toMatchObject({ tone: 'danger', title: 'Wrong passphrase, or the text was changed' });
  }, 60_000);
  it('guides the person and documents the format on the page', async () => {
    expect(await run('encrypt-text', '')).toEqual({});
    const ask = await run('encrypt-text', 'hi');
    expect(ask.message?.title).toBe('Enter a passphrase');
    expect(row(ask, 'Format')).toContain('16-byte salt, a 12-byte IV');
    expect(row(ask, 'Key')).toContain('600,000 iterations');
    const short = await run('encrypt-text', 'hi', { passphrase: 'abc' });
    expect(short.message?.title).toBe('This passphrase is short');
    expect(openSealed(short.output!).version).toBe(1);
    const sample = TEXT_ENGINES['decrypt-text']().sample!;
    expect((await run('decrypt-text', sample)).message?.text).toContain('"locraft example"');
    expect((await run('decrypt-text', sample, { passphrase: 'locraft example' })).output).toBe('Meet at the north gate at 7. Bring the blue folder.');
    expect((await run('decrypt-text', 'abc$', { passphrase: 'x' })).message?.tone).toBe('danger');
    for (const slug of ['encrypt-text', 'decrypt-text']) {
      const engine = TEXT_ENGINES[slug]();
      expect(withoutSecrets(engine.options, { ...defaultOptions(engine), passphrase: 'p' })).not.toHaveProperty('passphrase');
    }
  }, 60_000);
});

// ---------- keys ----------

/** Reads an openssh-key-v1 file into its fields. */
function readOpenssh(pem: string) {
  const raw = pemBytes(pem);
  const magic = new TextDecoder().decode(raw.subarray(0, 15));
  let p = 15;
  const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
  const str = () => { const n = u32(raw, p); const v = raw.subarray(p + 4, p + 4 + n); p += 4 + n; return v; };
  const cipher = fromUtf8(str()), kdf = fromUtf8(str()), kdfOptions = str();
  const count = u32(raw, p); p += 4;
  const publicBlob = str();
  const section = str();
  let q = 8;
  const sstr = () => { const n = u32(section, q); const v = section.subarray(q + 4, q + 4 + n); q += 4 + n; return v; };
  const check1 = u32(section, 0), check2 = u32(section, 4);
  const type = fromUtf8(sstr());
  const fields: Uint8Array[] = [];
  const fieldCount = type === 'ssh-ed25519' ? 2 : 6;
  for (let i = 0; i < fieldCount; i++) fields.push(sstr());
  const comment = fromUtf8(sstr());
  const padding = [...section.subarray(q)];
  return { magic, cipher, kdf, kdfOptions, count, publicBlob, section, check1, check2, type, fields, comment, padding, trailing: raw.length - p };
}
const mpintHex = (b: Uint8Array) => toHex(b).replace(/^(00)+/, '');

describe('key formats', () => {
  const dir = mkdtempSync(join(tmpdir(), 'locraft-keys-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const hasOpenssl = existsSync('/usr/bin/openssl');
  const openssl = (...args: string[]) => execFileSync('openssl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

  /** The RFC 8032 section 7.1 test 1 key, imported so its forms can be compared with known answers. */
  async function rfc8032Key(): Promise<KeySet> {
    const d = toB64Url(fromHex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60'));
    const x = toB64Url(fromHex('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a'));
    const privateKey = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', d, x }, { name: 'Ed25519' }, true, ['sign']);
    const publicKey = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x }, { name: 'Ed25519' }, true, ['verify']);
    return keySetOf({ alg: 'Ed25519' }, { privateKey, publicKey });
  }
  async function pythonRsaKey(): Promise<KeySet> {
    const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const privateKey = await crypto.subtle.importKey('pkcs8', pemBytes(PY.rsaPrivate), alg, true, ['sign']);
    const publicKey = await crypto.subtle.importKey('spki', pemBytes(PY.rsaPublic), alg, true, ['verify']);
    return keySetOf({ alg: 'RSA', bits: 2048 }, { privateKey, publicKey });
  }

  it('writes the RFC 8032 Ed25519 key exactly as Python writes it for OpenSSH', async () => {
    const k = await rfc8032Key();
    expect(sshPublicLine(k)).toBe(PY.sshEd25519.public);
    expect(sshPublicLine(k, '  me@laptop ')).toBe(`${PY.sshEd25519.public} me@laptop`);
    const fp = await sshFingerprint(k.sshBlob);
    expect(fp.text).toBe(PY.sshEd25519.fingerprint);
    expect(toHex(pemBytes(opensshPrivate(k, '', PY.sshEd25519.check)))).toBe(toHex(pemBytes(PY.sshEd25519.private)));
    expect(sshKeygenLine(k, fp.text)).toBe(`256 ${PY.sshEd25519.fingerprint} no comment (ED25519)`);
    expect(sshKeygenLine(k, fp.text, 'me@laptop')).toBe(`256 ${PY.sshEd25519.fingerprint} me@laptop (ED25519)`);
    expect(spkiPem(k)).toBe('-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=\n-----END PUBLIC KEY-----\n');
  });
  it('writes an RSA key for OpenSSH exactly as Python does', async () => {
    const k = await pythonRsaKey();
    expect(sshPublicLine(k)).toBe(PY.sshRsa.public);
    expect((await sshFingerprint(k.sshBlob)).text).toBe(PY.sshRsa.fingerprint);
    expect(toHex(pemBytes(opensshPrivate(k, '', PY.sshRsa.check)))).toBe(toHex(pemBytes(PY.sshRsa.private)));
  });
  it('lays out openssh-key-v1 files: header, check numbers, fields, comment and padding', async () => {
    for (const spec of [{ alg: 'Ed25519' }, { alg: 'RSA', bits: 2048 }] as KeySpec[]) {
      const k = await generateKeySet(spec);
      const pem = opensshPrivate(k, 'ünï@host');
      expect(pem.startsWith('-----BEGIN OPENSSH PRIVATE KEY-----\n')).toBe(true);
      expect(pem.split('\n').slice(1, -3).every((l) => l.length === 70)).toBe(true);
      const f = readOpenssh(pem);
      expect([f.magic, f.cipher, f.kdf, f.kdfOptions.length, f.count, f.trailing]).toEqual(['openssh-key-v1\0', 'none', 'none', 0, 1, 0]);
      expect(toHex(f.publicBlob)).toBe(toHex(k.sshBlob));
      expect(f.check1).toBe(f.check2);
      expect(f.check1).toBe(k.check);
      expect(f.comment).toBe('ünï@host');
      expect(f.section.length % 8).toBe(0);
      expect(f.padding).toEqual(Array.from({ length: f.padding.length }, (_, i) => i + 1));
      // The same key and comment always give the same file.
      expect(opensshPrivate(k, 'ünï@host')).toBe(pem);
      if (spec.alg === 'Ed25519') {
        expect(f.type).toBe('ssh-ed25519');
        expect(toHex(f.fields[0])).toBe(toHex(fromB64(k.publicJwk.x!)));
        expect(toHex(f.fields[1])).toBe(toHex(fromB64(k.privateJwk.d!)) + toHex(fromB64(k.publicJwk.x!)));
      } else {
        expect(f.type).toBe('ssh-rsa');
        const [n, e, d, iqmp, p, q] = f.fields.map(mpintHex);
        const j = k.privateJwk;
        expect([n, e, d, iqmp, p, q]).toEqual(['n', 'e', 'd', 'qi', 'p', 'q'].map((x) => toHex(fromB64(String(j[x as keyof JsonWebKey]))).replace(/^(00)+/, '')));
        expect(e).toBe('010001');
      }
    }
  }, 60_000);
  it.runIf(hasOpenssl)('writes RSA keys byte for byte as openssl does: PKCS#1 private and public, and the OpenSSH numbers', async () => {
    const k = await generateKeySet({ alg: 'RSA', bits: 2048 });
    expect(pkcs8Info(k.pkcs8)).toEqual({ type: 'RSA', bits: 2048 });
    expect(spkiInfo(k.spki)).toEqual({ type: 'RSA', bits: 2048 });
    writeFileSync(join(dir, 'pkcs8.pem'), pkcs8Pem(k));
    writeFileSync(join(dir, 'spki.pem'), spkiPem(k));
    writeFileSync(join(dir, 'pkcs1.pem'), pkcs1PrivatePem(k));
    expect(openssl('rsa', '-in', join(dir, 'pkcs8.pem'), '-traditional')).toBe(pkcs1PrivatePem(k));
    expect(openssl('rsa', '-pubin', '-in', join(dir, 'spki.pem'), '-RSAPublicKey_out')).toBe(pkcs1PublicPem(k));
    expect(openssl('rsa', '-in', join(dir, 'pkcs1.pem'), '-check', '-noout')).toContain('RSA key ok');
    // openssl prints each number in hex; they match the fields of the OpenSSH private key.
    const text = openssl('rsa', '-in', join(dir, 'pkcs1.pem'), '-text', '-noout');
    const num = (name: string) => {
      const m = new RegExp(`^${name}:\\n((?:\\s+[0-9a-f:]+\\n)+)`, 'm').exec(text);
      return m![1].replace(/[\s:]/g, '').replace(/^(00)+/, '');
    };
    const [n, , d, iqmp, p, q] = readOpenssh(opensshPrivate(k)).fields.map(mpintHex);
    expect([n, d, iqmp, p, q]).toEqual([num('modulus'), num('privateExponent'), num('coefficient'), num('prime1'), num('prime2')]);
    expect(text).toContain('publicExponent: 65537 (0x10001)');
    expect(toHex(rsaPkcs1Private(k.privateJwk))).toBe(toHex(pemBytes(pkcs1PrivatePem(k))));
  }, 60_000);
  it('makes ECDSA and Ed25519 pairs in every form, with matching thumbprints', async () => {
    for (const [spec, type, label, bits] of [
      [{ alg: 'ECDSA', curve: 'P-256' }, 'ecdsa-sha2-nistp256', 'ECDSA P-256', 256],
      [{ alg: 'ECDSA', curve: 'P-384' }, 'ecdsa-sha2-nistp384', 'ECDSA P-384', 384],
      [{ alg: 'Ed25519' }, 'ssh-ed25519', 'Ed25519', 256],
    ] as [KeySpec, string, string, number][]) {
      const k = await generateKeySet(spec);
      expect([k.sshType, k.label, k.bits]).toEqual([type, label, bits]);
      expect(pkcs8Pem(k)).toMatch(/^-----BEGIN PRIVATE KEY-----\n([A-Za-z0-9+/=]{1,64}\n)+-----END PRIVATE KEY-----\n$/);
      expect(spkiPem(k)).toMatch(/^-----BEGIN PUBLIC KEY-----\n/);
      expect(spkiInfo(k.spki)).toEqual(spec.alg === 'ECDSA' ? { type: 'EC', curve: spec.curve } : { type: 'Ed25519' });
      expect(pkcs8Info(k.pkcs8)).toEqual(spkiInfo(k.spki));
      expect(k.privateJwk.d).toBeTruthy();
      expect(k.publicJwk).not.toHaveProperty('d');
      expect((k.publicJwk as JsonWebKey & { kid?: string }).kid).toBe(k.thumbprint);
      expect(Object.keys(k.publicJwk)).not.toContain('key_ops');
      expect(k.thumbprint).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // The fingerprint agrees with Node's own SHA-256.
      const fp = await sshFingerprint(k.sshBlob);
      expect(fp.text).toBe(`SHA256:${createHash('sha256').update(k.sshBlob).digest('base64').replace(/=+$/, '')}`);
      // The PEM keys can be read back and used.
      const signed = await signJwt({ alg: spec.alg === 'Ed25519' ? 'EdDSA' : spec.alg === 'ECDSA' && spec.curve === 'P-256' ? 'ES256' : 'ES384' }, { a: 1 }, readPrivateKey(pkcs8Pem(k)));
      expect((await verifyJwt(signed, { kind: 'public', text: spkiPem(k) }, 0)).status).toBe('valid');
      expect((await verifyJwt(signed, { kind: 'public', text: JSON.stringify(k.publicJwk) }, 0)).status).toBe('valid');
    }
  }, 30_000);
  it('gives the RFC 7638 thumbprint of its example key', async () => {
    const n = '0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw';
    expect(await jwkThumbprint({ kty: 'RSA', n, e: 'AQAB', alg: 'RS256' })).toBe('NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs');
  });
  it('draws randomart in the shape ssh-keygen uses', async () => {
    const k = await rfc8032Key();
    const art = randomart((await sshFingerprint(k.sshBlob)).digest, 'ED25519 256');
    const lines = art.split('\n');
    expect(lines.length).toBe(11);
    expect(lines.every((l) => l.length === 19)).toBe(true);
    expect(lines[0]).toBe('+--[ED25519 256]--+');
    expect(lines[10]).toBe('+----[SHA256]-----+');
    const field = lines.slice(1, 10).join('');
    expect(field.match(/E/g)?.length).toBe(1);
    expect((field.match(/S/g)?.length ?? 0) <= 1).toBe(true);
    expect(lines[5][9]).toMatch(/[SE]/);
  });
});

// ---------- random generators ----------

describe('random numbers, strings and IDs', () => {
  it('throws away values that would favour some numbers, as randomBelow does', () => {
    const fake = (a: Uint32Array) => {
      a.fill(7);
      a[0] = 0xffffffff; // 2^32 - 1 is above the largest multiple of 3 below 2^32, so it must be skipped
      return a;
    };
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementationOnce(fake as never);
    const pick = pooledRandom();
    expect(pick(3)).toBe(1); // 7 % 3, after skipping the first value
    spy.mockRestore();
  });
  it('is close to uniform and stays in range', () => {
    const pick = pooledRandom();
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 60_000; i++) counts[pick(6)]++;
    for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(600);
    for (let i = 0; i < 1000; i++) expect(pick(1)).toBe(0);
  });
  it('counts alphabet characters as a reader sees them and builds strings only from them', () => {
    expect(alphabetOf('aabc🙂🙂')).toEqual({ chars: ['a', 'b', 'c', '🙂'], repeats: 2, spaces: false });
    // Flags, family emoji and letters with combining accents stay whole rather than breaking into pieces.
    expect(alphabetOf('🇺🇸🇬🇧👨‍👩‍👧e\u0301e')).toEqual({ chars: ['🇺🇸', '🇬🇧', '👨‍👩‍👧', 'e\u0301', 'e'], repeats: 0, spaces: false });
    expect(alphabetOf('a b').spaces).toBe(true);
    const s = randomString(500, ['x', 'y', '🙂'], pooledRandom());
    expect(Array.from(s).length).toBe(500);
    expect(Array.from(s).every((c) => ['x', 'y', '🙂'].includes(c))).toBe(true);
    expect(bitsOf(21, 64)).toBe(126);
  });
  it('works out repeat chances like the Nano ID calculator', () => {
    // 21 URL-safe characters: about 1.3 × 10¹⁸ IDs for a 1% chance; at 1,000 an hour, about 149 billion years.
    const ids = log10IdsForCollision(64, 21);
    expect(10 ** ids / 1e18).toBeCloseTo(1.31, 1);
    expect(durationWords(ids - 3)).toBe('about 149 billion years');
    expect(bigWords(ids)).toBe('1.3 × 10¹⁸');
    expect(bigWords(Math.log10(4.2e16))).toBe('42 quadrillion');
    expect(bigWords(Math.log10(950))).toBe('950');
    expect(bigWords(Math.log10(3.4e6))).toBe('3.4 million');
    expect(bigWords(25.08)).toBe('1.2 × 10²⁵');
    expect(durationWords(Math.log10(0.5))).toBe('about 30 minutes');
    expect(durationWords(Math.log10(30))).toBe('about 30 hours');
    expect(durationWords(Math.log10(24 * 10))).toBe('about 10 days');
  });
  it('Random String Generator: length, count, presets, custom characters and entropy', async () => {
    const r = await run('random-string-generator', '', { length: 32, count: 20, set: 'hex' });
    const lines = r.output!.split('\n');
    expect(lines.length).toBe(20);
    expect(lines.every((l) => /^[0-9a-f]{32}$/.test(l))).toBe(true);
    expect(stat(r, 'Entropy')).toBe('128 bits');
    const b58 = await run('random-string-generator', '', { length: 50, count: 50, set: 'base58' });
    expect(b58.output).not.toMatch(/[0OIl]/);
    const custom = await run('random-string-generator', '', { length: 10, count: 3, set: 'custom', alphabet: 'AB' });
    expect(custom.output).toMatch(/^[AB]{10}\n[AB]{10}\n[AB]{10}$/);
    expect(stat(custom, 'Entropy')).toBe('10 bits');
    expect((await run('random-string-generator', '', { set: 'custom', alphabet: 'aaaa' })).message?.title).toBe('Add at least 2 different characters');
    const repeated = await run('random-string-generator', '', { set: 'custom', alphabet: 'abca' });
    expect(repeated.message).toMatchObject({ tone: 'info', title: 'About your characters' });
    expect(repeated.message?.text).toContain('A repeated character was counted once');
    const spaced = await run('random-string-generator', '', { set: 'custom', alphabet: 'ab ' });
    expect(spaced.message?.text).toBe('A space is one of your characters, so it can appear in the results.');
    const flags = await run('random-string-generator', '', { length: 30, count: 5, set: 'custom', alphabet: '🇺🇸🇬🇧🇫🇷🇩🇪' });
    expect(stat(flags, 'Alphabet')).toBe('4 chars');
    expect(stat(flags, 'Entropy')).toBe('60 bits');
    expect(flags.output!.split('\n').every((l) => /^(🇺🇸|🇬🇧|🇫🇷|🇩🇪){30}$/u.test(l))).toBe(true);
    expect((await run('random-string-generator', '', { set: 'custom', alphabet: 'x'.repeat(10_001) })).message?.title).toBe('Your list of characters is too long');
    // Settings out of range (an old saved setting, say) are pulled back into range instead of freezing the page.
    const clamped = await run('random-string-generator', '', { length: 1e9, count: 1e9 });
    expect(clamped.output!.split('\n').length).toBe(1000);
    expect(clamped.output!.split('\n')[0].length).toBe(1024);
    const big = await run('random-string-generator', '', { length: 1024, count: 1000 });
    expect(big.output!.length).toBe(1024 * 1000 + 999);
  });
  it('Nano ID Generator: 21 URL-safe characters by default, with the repeat chance in words', async () => {
    const r = await run('nano-id-generator');
    const ids = r.output!.split('\n');
    expect(ids.length).toBe(10);
    expect(ids.every((id) => /^[A-Za-z0-9_-]{21}$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(10);
    expect(stat(r, 'Bits each')).toBe('126');
    expect(r.message?.text).toMatch(/^About a 1% chance of at least one repeat after 1\.3 × 10¹⁸ IDs\. At 1,000 IDs an hour, that takes about 149 billion years\.$/);
    const tiny = await run('nano-id-generator', '', { size: 4, alphabet: 'hex', rate: 1000 });
    expect(tiny.message).toMatchObject({ tone: 'warning', title: 'Repeats are likely within a year' });
    expect(tiny.output!.split('\n').every((id) => /^[0-9a-f]{4}$/.test(id))).toBe(true);
  });
  it('Secret Key Generator: one key in four forms, or many in one', async () => {
    const one = await run('secret-key-generator');
    expect(row(one, 'Hex')).toMatch(/^[0-9a-f]{64}$/);
    const bytes = fromHex(row(one, 'Hex')!);
    expect(row(one, 'Base64')).toBe(toB64(bytes));
    expect(row(one, 'Base64URL')).toBe(toB64Url(bytes));
    expect(row(one, 'UUID-style')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(row(one, 'UUID-style')!.replace(/-/g, '')).toBe(row(one, 'Hex'));
    expect(stat(one, 'Strength')).toBe('256 bits');
    const custom = await run('secret-key-generator', '', { size: 'custom', bytes: 7 });
    expect(row(custom, 'Hex')).toMatch(/^[0-9a-f]{14}$/);
    expect(row(custom, 'UUID-style')).toBe(row(custom, 'Hex'));
    const many = await run('secret-key-generator', '', { size: '16', count: 5, list: 'base64url' });
    const keys = many.output!.split('\n');
    expect(keys.length).toBe(5);
    expect(keys.every((k) => /^[A-Za-z0-9_-]{22}$/.test(k))).toBe(true);
    expect(new Set(keys).size).toBe(5);
  });
});

describe('PINs', () => {
  it('spots repeats, runs, common PINs and dates', () => {
    expect([hasRepeat('1123'), hasRepeat('1213')]).toEqual([true, false]);
    expect([hasSequence('4567'), hasSequence('9870'), hasSequence('1357'), hasSequence('8902')]).toEqual([true, true, false, false]);
    expect(['1234', '0000', '1111', '2580', '1987', '2512', '1225', '311299', '19840229', '7392'].map(isCommonPin)).toEqual([true, true, true, true, true, true, true, true, true, false]);
    expect(COMMON_PINS.length).toBeGreaterThanOrEqual(50);
    expect(new Set(COMMON_PINS).size).toBe(COMMON_PINS.length);
  });
  it('counts allowed PINs exactly (checked against every PIN of 4 and 5 digits)', () => {
    const combos: PinRules[] = [];
    for (let m = 0; m < 8; m++) combos.push({ noRepeat: !!(m & 1), noSequence: !!(m & 2), noCommon: !!(m & 4) });
    for (const length of [4, 5]) {
      for (const r of combos) {
        let brute = 0;
        for (let i = 0; i < 10 ** length; i++) if (pinAllowed(String(i).padStart(length, '0'), r)) brute++;
        expect(countPins(length, r), `${length} ${JSON.stringify(r)}`).toBe(brute);
      }
    }
    expect(countPins(12, { noRepeat: false, noSequence: false, noCommon: false })).toBe(1e12);
  });
  it('makes PINs that follow the rules, and says what the rules cost', async () => {
    const rules = { noRepeat: true, noSequence: true, noCommon: true };
    const pick = pooledRandom();
    for (let i = 0; i < 2000; i++) {
      const pin = makePin(4, rules, pick);
      expect(pinAllowed(pin, rules), pin).toBe(true);
    }
    const r = await run('pin-generator', '', { length: 6, count: 20 });
    expect(r.output!.split('\n').every((p) => /^\d{6}$/.test(p) && pinAllowed(p, rules))).toBe(true);
    expect(r.message?.title).toMatch(/^The options cost \d+\.\d\d bits of strength$/);
    const all = await run('pin-generator', '', { noRepeat: false, noSequence: false, noCommon: false });
    expect(stat(all, 'Possible PINs')).toBe('10,000');
    expect(stat(all, 'Strength')).toBe('13.3 bits');
    expect(all.message?.title).toBe('All 10,000 PINs are possible');
  });
});

describe('passphrases', () => {
  it('has a long list of short, plain, unique words', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(1296);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    expect(WORDS.every((w) => /^[a-z]{3,7}$/.test(w))).toBe(true);
    expect([...WORDS]).toEqual([...WORDS].sort());
    // A few words that should never be in a list like this.
    for (const w of ['kill', 'dead', 'gun', 'knob', 'drug', 'sex', 'hell', 'damn', 'fat', 'ugly', 'stupid', 'idiot', 'beaver', 'cracker']) expect(WORDS, w).not.toContain(w);
    // Plurals of listed words, US or UK spellings, and words with a common sound-alike are left out.
    for (const w of ['boots', 'cards', 'socks', 'gray', 'grey', 'color', 'colour', 'vapor', 'draft', 'flower', 'flour', 'past', 'wheel']) expect(WORDS, w).not.toContain(w);
  });
  it('builds passphrases with the chosen separator, capitals and digit', () => {
    let i = 0;
    const seq = [0, 1, 2, 3, 1, 7];
    const pick = (n: number) => seq[i++ % seq.length] % n;
    expect(makePassphrase(['alpha', 'bravo', 'cello', 'delta'], 4, { sep: '-', cap: false, digit: false }, pick)).toBe('alpha-bravo-cello-delta');
    i = 0;
    expect(makePassphrase(['alpha', 'bravo', 'cello', 'delta'], 4, { sep: ' ', cap: true, digit: true }, pick)).toBe('Alpha Bravo7 Cello Delta');
    expect(passphraseBits(WORDS.length, 6, false)).toBeCloseTo(6 * Math.log2(WORDS.length), 10);
    expect(passphraseBits(WORDS.length, 6, true)).toBeCloseTo(6 * Math.log2(WORDS.length) + Math.log2(60), 10);
  });
  it('Passphrase Generator: words from the list, strength in bits', async () => {
    const r = await run('passphrase-generator', '', { words: 5, sep: '.', count: 10 });
    const list = r.output!.split('\n');
    expect(list.length).toBe(10);
    for (const p of list) {
      const parts = p.split('.');
      expect(parts.length).toBe(5);
      expect(parts.every((w) => WORDS.includes(w))).toBe(true);
    }
    expect(stat(r, 'Strength')).toBe(`${(Math.floor(50 * Math.log2(WORDS.length)) / 10).toFixed(1)} bits`);
    expect(stat(r, 'Words on list')).toBe(WORDS.length.toLocaleString('en-US'));
    // The note and the headline give the same figure.
    expect(r.message?.text).toContain(`give ${stat(r, 'Strength')}`);
    const caps = await run('passphrase-generator', '', { words: 3, sep: 'none', cap: true, digit: true, count: 1 });
    expect(caps.output).toMatch(/^([A-Z][a-z]+\d?){3}$/);
    expect(caps.output!.replace(/\D/g, '').length).toBe(1);
  });
});

describe('every engine copes with empty and odd input', () => {
  it('returns nothing or a clear message, never an exception', async () => {
    for (const slug of Object.keys(TEXT_ENGINES)) {
      if (['encrypt-text', 'decrypt-text'].includes(slug)) continue; // slow key derivation, covered above
      for (const input of ['', '   ', '{', '🙂'.repeat(50), '\u0000\u0001']) {
        const r = await run(slug, input);
        expect(typeof r, `${slug} with ${JSON.stringify(input).slice(0, 20)}`).toBe('object');
      }
    }
  });
});
