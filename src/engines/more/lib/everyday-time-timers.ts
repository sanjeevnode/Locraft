// Shared parts of the everyday-time timers and clocks: ticking, a countdown that stays accurate, a short beep,
// keyboard shortcuts and the page title. Only the hands-on components in src/components/custom/more/ import this.
import { useCallback, useEffect, useRef, useState } from 'react';
import { recordUse } from '@/lib/history';

/** False on the server and in the first browser render, so both show the same thing; true after that. */
export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/** True when the person asked their device for less motion. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const q = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!q) return;
    const update = () => setReduce(q.matches);
    update();
    q.addEventListener('change', update);
    return () => q.removeEventListener('change', update);
  }, []);
  return reduce;
}

/**
 * performance.now(), refreshed while `active`: every animation frame, or every `every` milliseconds. A slower
 * interval keeps it going in a background tab, where animation frames stop. Times are always worked out from
 * performance.now(), so a late tick never makes a timer drift.
 */
export function usePerfNow(active: boolean, every: number | 'frame'): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => setNow(performance.now());
    if (every === 'frame') {
      const loop = () => { tick(); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }
    const iv = window.setInterval(tick, every === 'frame' ? 500 : every);
    document.addEventListener('visibilitychange', tick);
    tick();
    return () => { cancelAnimationFrame(raf); clearInterval(iv); document.removeEventListener('visibilitychange', tick); };
  }, [active, every]);
  return now;
}

/** The wall clock (Date.now()), refreshed just after every new second. Null until the page has started. */
export function useWallClock(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    let t = 0;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      clearTimeout(t);
      t = window.setTimeout(tick, 1000 - (n % 1000) + 8);
    };
    tick();
    const onShow = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onShow); };
  }, []);
  return now;
}

export type TimerStatus = 'idle' | 'running' | 'paused' | 'done';
/** `since` is when the current run started, so a screen update from before it is never used. */
interface TimerState { status: TimerStatus; total: number; left: number; endAt: number; since: number }

/**
 * A countdown of `total` milliseconds. While it runs, the time left is the distance to a fixed end point on
 * performance.now(), so it stays exact however often the screen updates. `onEnd` gets that end point, so a
 * next phase can start from it rather than from a late timer.
 */
export function useCountdown(initialTotal: number, onEnd: (endAt: number) => void) {
  const [s, setS] = useState<TimerState>({ status: 'idle', total: initialTotal, left: initialTotal, endAt: 0, since: 0 });
  const now = usePerfNow(s.status === 'running', 100);
  const endRef = useRef(onEnd);
  useEffect(() => { endRef.current = onEnd; });

  useEffect(() => {
    if (s.status !== 'running') return;
    const endAt = s.endAt;
    const t = window.setTimeout(() => {
      setS((cur) => (cur.status === 'running' && cur.endAt === endAt ? { ...cur, status: 'done', left: 0 } : cur));
      endRef.current(endAt);
    }, Math.max(0, endAt - performance.now()));
    return () => clearTimeout(t);
  }, [s.status, s.endAt]);

  return {
    status: s.status,
    total: s.total,
    /** Milliseconds left (never negative). */
    left: s.status === 'running' ? Math.max(0, s.endAt - Math.max(now, s.since)) : s.left,
    start: useCallback(() => setS((c) => {
      if (c.status === 'running' || c.total <= 0) return c;
      const t = performance.now();
      return { ...c, status: 'running', since: t, endAt: t + (c.status === 'done' ? c.total : c.left) };
    }), []),
    pause: useCallback(() => setS((c) => (c.status === 'running' ? { ...c, status: 'paused', left: Math.max(0, c.endAt - performance.now()) } : c)), []),
    /** Back to the start, with a new length if given. */
    reset: useCallback((total?: number) => setS((c) => { const t = total ?? c.total; return { status: 'idle', total: t, left: t, endAt: 0, since: 0 }; }), []),
    /** Starts a new countdown that ends at `endAt` (performance.now() time). */
    runUntil: useCallback((total: number, endAt: number) => setS({ status: 'running', total, left: total, endAt, since: performance.now() }), []),
    /** Adds time to a countdown in progress (or one that just ended). */
    add: useCallback((ms: number) => setS((c) => (c.status === 'running'
      ? { ...c, total: c.total + ms, endAt: c.endAt + ms }
      : { ...c, total: c.total + ms, left: c.left + ms, status: c.status === 'done' ? 'paused' : c.status })), []),
  };
}

// ---------- sound ----------

let audio: AudioContext | null = null;

/** Opens the sound output. Call it from a click or key press: browsers only allow sound after the person acts. */
export function primeSound() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    if (audio.state === 'suspended') void audio.resume();
  } catch { /* no sound on this device */ }
}

/** A few short beeps made on the device (no sound files). */
export function beep(times = 3, freq = 880) {
  primeSound();
  if (!audio) return;
  const t0 = audio.currentTime + 0.03;
  for (let i = 0; i < times; i++) {
    const s = t0 + i * 0.3;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, s);
    gain.gain.setValueAtTime(0.0001, s);
    gain.gain.exponentialRampToValueAtTime(0.3, s + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, s + 0.2);
    osc.connect(gain).connect(audio.destination);
    osc.start(s);
    osc.stop(s + 0.22);
  }
}

// ---------- saved settings ----------

export function readSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch { return fallback; }
}
export function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

/** The beep switch, shared by every timer and remembered on this device. */
export function useSound(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => { setOn(readSaved<boolean>('locraft-timer-sound', true) !== false); }, []);
  const set = useCallback((v: boolean) => { setOn(v); save('locraft-timer-sound', v); if (v) primeSound(); }, []);
  return [on, set];
}

// ---------- page title, keys, counting a use ----------

/** Shows `text` as the page title (null puts the page's own title back). */
export function useTitle(text: string | null) {
  useEffect(() => {
    if (text === null) return;
    const before = document.title;
    document.title = text;
    return () => { document.title = before; };
  }, [text]);
}

/**
 * Single-key shortcuts ("space", "l", "r"). Ignored while typing, with a modifier key held, or when Space or
 * Enter would press the focused button anyway. Return true from the handler when the key was used.
 */
export function useKeys(handler: (key: string) => boolean | void) {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.repeat) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]')) return;
      const key = e.key === ' ' ? 'space' : e.key.toLowerCase();
      if ((key === 'space' || key === 'enter') && t?.closest('button, a, summary, [role="button"], [role="switch"], [role="radio"]')) return;
      if (ref.current(key)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Counts one use of the tool per visit (the first time the person really uses it). */
export function useRecordOnce(slug: string) {
  const done = useRef(false);
  return useCallback(() => {
    if (done.current) return;
    done.current = true;
    recordUse(slug, 0);
  }, [slug]);
}

/** Copies text, reporting whether the browser allowed it. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
