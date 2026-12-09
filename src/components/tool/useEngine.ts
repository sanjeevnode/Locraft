import { useEffect, useState } from 'react';
import { isBatchTool } from '@/engines/more';

/**
 * The engine for a tool: found at once for the built-in tools, or loaded from the tool's batch module.
 * Returns undefined while it loads and null when there is none.
 */
export function useEngine<T>(slug: string, find: (slug: string) => T | undefined, load: (slug: string) => Promise<T | undefined>): T | null | undefined {
  const [engine, setEngine] = useState<T | null | undefined>(() => find(slug) ?? (isBatchTool(slug) ? undefined : null));
  useEffect(() => {
    if (engine !== undefined) return;
    let live = true;
    load(slug).then((e) => { if (live) setEngine(e ?? null); }).catch(() => { if (live) setEngine(null); });
    return () => { live = false; };
  }, [slug, engine, load]);
  return engine;
}
