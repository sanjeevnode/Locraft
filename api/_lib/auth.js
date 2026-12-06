// @ts-check
// Admin sign-in: a 6-digit code sent by email, then a signed session cookie.
// Only addresses in ADMIN_EMAILS can sign in; removing one ends that admin's access at their next request.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { redisConfig } from './redis.js';

export const SESSION_DAYS = 7;
export const CODE_MINUTES = 10;
export const MAX_TRIES = 5;
const COOKIE = 'lc_admin';

export function adminEmails() {
  return (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}
export const isAdmin = (/** @type {string} */ email) => adminEmails().includes(email);

/** Names of the settings sign-in still needs (names only, never values). */
export function missingSettings() {
  const missing = [];
  if (!adminEmails().length) missing.push('ADMIN_EMAILS');
  if (!process.env.BREVO_API_KEY) missing.push('BREVO_API_KEY');
  if (!process.env.MAIL_FROM) missing.push('MAIL_FROM');
  if ((process.env.SESSION_SECRET || '').length < 32) missing.push('SESSION_SECRET (32+ characters)');
  if (!redisConfig()) missing.push('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN');
  return missing;
}

const sign = (/** @type {string} */ data) => createHmac('sha256', process.env.SESSION_SECRET || '').update(data).digest('base64url');

/** A short, non-reversible key for an email or network, for rate limits and stored codes. */
export const keyFor = (/** @type {string} */ kind, /** @type {string} */ value) => sign(`${kind}:${value}`).slice(0, 24);

export function safeEqual(/** @type {string} */ a, /** @type {string} */ b) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
export const codeHash = (/** @type {string} */ email, /** @type {string} */ code) => sign(`code:${email}:${code}`);

export function normalEmail(/** @type {unknown} */ v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

export function makeSession(/** @type {string} */ email, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ e: email, x: now + SESSION_DAYS * 864e5 })).toString('base64url');
  return `${payload}.${sign(`session:${payload}`)}`;
}

/** The signed-in admin's email, or null. Also checks the email is still in ADMIN_EMAILS. */
export function readSession(/** @type {string | null} */ cookieHeader, now = Date.now()) {
  if (!process.env.SESSION_SECRET || !cookieHeader) return null;
  const token = cookieHeader.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!token) return null;
  const [payload, mac] = token.split('.');
  if (!payload || !mac || !safeEqual(mac, sign(`session:${payload}`))) return null;
  try {
    const { e, x } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof e === 'string' && typeof x === 'number' && x > now && isAdmin(e) ? e : null;
  } catch { return null; }
}

// The cookie only goes to /api/admin: the admin page itself is a static page that holds no data.
export const sessionCookie = (/** @type {string} */ token) => `${COOKIE}=${token}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
export const clearedCookie = () => `${COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
