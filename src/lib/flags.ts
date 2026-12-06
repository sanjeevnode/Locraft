// Tools an admin has switched off (from /admin). The list comes from Vercel's CDN, so checking
// it costs almost nothing. A switched-off tool shows a notice instead of running, and its cards
// say "Paused". Offline, or if the list can't be fetched, every tool stays on.

let pending: Promise<string[]> | null = null;

export function switchedOff(): Promise<string[]> {
  pending ??= fetch('/api/flags', { credentials: 'omit' })
    .then((r) => (r.ok ? r.json() : { off: [] }))
    .then((d) => (Array.isArray(d?.off) ? d.off.filter((s: unknown) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s)) : []))
    .catch(() => []);
  return pending;
}

/** Marks switched-off tools on this page: cards anywhere, and the tool itself on its own page. */
export async function applyFlags() {
  const off = await switchedOff();
  document.getElementById('paused-tools')?.remove();
  if (!off.length) return;
  const style = document.createElement('style');
  style.id = 'paused-tools';
  // Tool cards link to /tools/<slug>: CSS rules reach them wherever and whenever they render.
  const href = off.map((s) => `[href="/tools/${s}"]`);
  style.textContent = `${href.map((h) => `.lc-tool:has(a${h})`).join(',')}{opacity:.6}`
    + `${href.map((h) => `a.lc-tool__link${h}::after`).join(',')}{content:" · Paused";font-weight:500;color:var(--ink-muted)}`;
  document.head.append(style);
  const slug = document.documentElement.dataset.tool;
  if (slug && off.includes(slug)) document.documentElement.dataset.toolOff = '';
}
