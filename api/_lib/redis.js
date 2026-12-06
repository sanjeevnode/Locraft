// @ts-check
// A tiny Upstash Redis client over its REST API: one HTTP request per batch of commands, no SDK.

/** Database address and token: Upstash's own names, or the KV_* names the Vercel Marketplace adds. */
export function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

/**
 * Runs commands in one round trip and returns their results in order.
 * @param {(string | number)[][]} commands
 * @returns {Promise<any[]>}
 */
export async function redis(commands) {
  const cfg = redisConfig();
  if (!cfg) throw new Error('Redis is not configured');
  if (!commands.length) return [];
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands.map((c) => c.map(String))),
  });
  if (!res.ok) throw new Error(`Redis answered ${res.status}`);
  /** @type {{ result?: any, error?: string }[]} */
  const out = await res.json();
  return out.map((r) => {
    if (r.error) throw new Error(`Redis: ${r.error}`);
    return r.result;
  });
}

/** HGETALL answers with a flat [field, value, field, value…] list. */
export function pairs(/** @type {string[] | null} */ flat) {
  /** @type {Record<string, number>} */
  const out = {};
  if (!Array.isArray(flat)) return out;
  for (let i = 0; i + 1 < flat.length; i += 2) out[flat[i]] = Number(flat[i + 1]) || 0;
  return out;
}
