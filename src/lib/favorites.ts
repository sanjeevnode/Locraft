import { useCallback, useEffect, useState } from 'react';

const KEY = 'locraft-favorites';
const EVENT = 'locraft:favorites';

function read(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

/** Favourite tools, kept only in this browser (localStorage) and shared between islands on the page. */
export function useFavorites() {
  const [favorites, setFavorites] = useState<string[]>([]);
  useEffect(() => {
    setFavorites(read());
    const sync = () => setFavorites(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const toggle = useCallback((slug: string, on: boolean) => {
    const next = on ? [...new Set([...read(), slug])] : read().filter((s) => s !== slug);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { favorites, isFavorite: (slug: string) => favorites.includes(slug), toggle };
}
