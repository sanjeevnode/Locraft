// Calls to Locraft's own /api/admin endpoints. The session cookie is HttpOnly: this code never sees it.

export interface Named { name: string; value: number }
export interface Stats {
  days: number;
  totals: { visitors: number; views: number; visits: number; runs: number; ok: number; failed: number };
  daily: { date: string; views: number; visitors: number; runs: number }[];
  tools: { slug: string; opens: number; runs: number; failed: number }[];
  pages: Named[];
  devices: Named[];
  countries: Named[];
  referrers: Named[];
  searches: Named[];
  signIns: { email: string; at: number; country: string | null }[];
  off: string[];
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: Record<string, unknown> = {}) { super(code); }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${path}`, body === undefined
    ? { headers: { Accept: 'application/json' } }
    : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'server_error', data);
  return data as T;
}
