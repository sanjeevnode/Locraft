// Build-time only (Astro pages): reads every batch engine at once, to describe a tool on its page.
// Client code must use src/engines/more.ts, which loads one batch at a time.
import type { MoreEngines } from './more';
import type { TextEngine } from './text';
import { BATCH_OF } from '@/tools/registry';
import { textEngineFor } from './text';

const ALL = import.meta.glob<MoreEngines>('./more/*.ts', { eager: true });

/** The text engine of a tool (built-in or batch), for build-time decisions such as the "How it works" wording. */
export function textEngineAtBuild(slug: string): TextEngine | undefined {
  return textEngineFor(slug) ?? ALL[`./more/${BATCH_OF[slug]}.ts`]?.TEXT_ENGINES?.[slug]?.();
}
