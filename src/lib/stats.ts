// Anonymous usage counts: which pages open, which tools run and whether they worked, and
// searches that found nothing. Never files, file names, settings or anything that identifies you.
// Counts wait in this browser and go out together in one small request, usually once a visit.
// Off when you switch it off on the Privacy page, or when the browser sends Do Not Track or
// Global Privacy Control.

type Event = ['v', string, { n?: 1; s?: 1; r?: string }?] | ['ok' | 'er', string, number] | ['q', string];

const QUEUE = 'locraft-stats-queue';
const OPT_OUT = 'locraft-stats';
const SEEN = 'locraft-seen'; // the date of your last visit, kept here so a visitor counts once a day
const VISIT = 'locraft-visit'; // sessionStorage: set while this tab is on Locraft
const MAX_WAIT = 10 * 60_000;

export function statsAllowed(): boolean {
  if (!import.meta.env.PROD) return false;
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.doNotTrack === '1' || nav.globalPrivacyControl) return false;
    return localStorage.getItem(OPT_OUT) !== 'off';
  } catch { return false; }
}

/** Whether the switch on the Privacy page is on (the browser's own signals aside). */
export const statsSwitchOn = () => { try { return localStorage.getItem(OPT_OUT) !== 'off'; } catch { return false; } };
export function setStatsSwitch(on: boolean) {
  try {
    if (on) localStorage.removeItem(OPT_OUT);
    else { localStorage.setItem(OPT_OUT, 'off'); localStorage.removeItem(QUEUE); }
  } catch { /* storage blocked */ }
}

type Queue = { since: number; e: Event[] };
function readQueue(): Queue {
  try {
    const q = JSON.parse(localStorage.getItem(QUEUE) || 'null');
    return q && Array.isArray(q.e) ? q : { since: Date.now(), e: [] };
  } catch { return { since: Date.now(), e: [] }; }
}

export function flush() {
  const q = readQueue();
  if (!q.e.length) return;
  try { localStorage.removeItem(QUEUE); } catch { /* blocked */ }
  const body = JSON.stringify({ e: q.e });
  if (!navigator.sendBeacon?.('/api/collect', body)) fetch('/api/collect', { method: 'POST', body, keepalive: true }).catch(() => {});
}

export function track(event: Event) {
  if (!statsAllowed()) return;
  const q = readQueue();
  if (!q.e.length) q.since = Date.now();
  q.e.push(event);
  try { localStorage.setItem(QUEUE, JSON.stringify(q)); } catch { /* storage full or blocked */ }
  if (q.e.length >= 25) flush();
}

/** One run of a tool: how many files worked, how many failed. */
export function countRun(slug: string, ok: number, failed = 0) {
  if (ok > 0) track(['ok', slug, ok]);
  if (failed > 0) track(['er', slug, failed]);
}

const searched = new Set<string>();
/** A search that found no tool: tells which tools people want next. */
export function countEmptySearch(term: string) {
  const t = term.trim().toLowerCase();
  if (t.length < 2 || searched.has(t)) return;
  searched.add(t);
  track(['q', t]);
}

/** Counts this page view and sends what is waiting when it is time. Runs once per page. */
export function startStats(path: string) {
  if (!statsAllowed()) return;
  const begin = () => {
    const today = new Date().toISOString().slice(0, 10);
    const flags: { n?: 1; s?: 1; r?: string } = {};
    try {
      if (localStorage.getItem(SEEN) !== today) { flags.n = 1; localStorage.setItem(SEEN, today); }
      if (!sessionStorage.getItem(VISIT)) {
        flags.s = 1;
        sessionStorage.setItem(VISIT, '1');
        const ref = document.referrer ? new URL(document.referrer) : null;
        if (ref && ref.host !== location.host) flags.r = ref.hostname;
      }
    } catch { /* storage blocked: counts the view alone */ }
    track(['v', path, Object.keys(flags).length ? flags : undefined].filter(Boolean) as Event);
    // Send now if counts have waited long; otherwise they ride along with the next page.
    if (Date.now() - readQueue().since > MAX_WAIT) flush();
  };
  // A page the browser prepares in advance (prerender) counts only if it is opened.
  const doc = document as Document & { prerendering?: boolean };
  if (doc.prerendering) document.addEventListener('prerenderingchange', begin, { once: true });
  else begin();

  // Leaving Locraft (closing the tab, another site, switching apps): send what is waiting.
  // Following a link to another Locraft page: keep it for that page, so one request covers a visit.
  let internal = 0;
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
    if (a && a.origin === location.origin && a.target !== '_blank' && !a.hasAttribute('download')) internal = Date.now();
  }, true);
  document.addEventListener('submit', () => { internal = Date.now(); }, true);
  const leaving = () => { if (Date.now() - internal > 3000) flush(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leaving(); });
  addEventListener('pagehide', leaving);
}

export function clearStatsQueue() {
  try { localStorage.removeItem(QUEUE); localStorage.removeItem(SEEN); } catch { /* blocked */ }
}
