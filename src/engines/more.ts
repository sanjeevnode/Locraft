// Engines for tools added in batches (src/engines/more/<batch>.ts). Each batch loads only on its own tool pages,
// so the shared engine bundle does not grow with every new tool.
import type { Engine } from './kit';
import type { TextEngine } from './text';
import { BATCH_OF } from '@/tools/registry';

export interface MoreEngines {
  /** File tools (the ToolRunner): drop files, set options, get files back. */
  FILE_ENGINES?: Record<string, () => Engine>;
  /** Text tools and calculators (the TextRunner). */
  TEXT_ENGINES?: Record<string, () => TextEngine>;
}

const MODULES = import.meta.glob<MoreEngines>('./more/*.ts');

/** True when the tool's engine lives in a batch module and must be loaded first. */
export const isBatchTool = (slug: string) => slug in BATCH_OF;

async function batchModule(slug: string): Promise<MoreEngines | undefined> {
  const load = MODULES[`./more/${BATCH_OF[slug]}.ts`];
  return load ? load() : undefined;
}

export async function loadFileEngine(slug: string): Promise<Engine | undefined> {
  return (await batchModule(slug))?.FILE_ENGINES?.[slug]?.();
}

export async function loadTextEngine(slug: string): Promise<TextEngine | undefined> {
  return (await batchModule(slug))?.TEXT_ENGINES?.[slug]?.();
}
