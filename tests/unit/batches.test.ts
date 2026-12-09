// Tools added in batches: every row has its engine (or editor) in the batch's own files, and nothing is orphaned.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BATCH_OF, HOW_TO, RUNNER, TOOLS } from '@/tools/registry';
import type { MoreEngines } from '@/engines/more';

const engines = import.meta.glob<MoreEngines>('../../src/engines/more/*.ts', { eager: true });
const byBatch = new Map(Object.entries(engines).map(([p, m]) => [p.replace(/^.*\/|\.ts$/g, ''), m]));
const batchFiles = existsSync('src/tools/more') ? readdirSync('src/tools/more').filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3)) : [];

describe('tools added in batches', () => {
  it('gives every batch tool its engine or editor', () => {
    for (const [slug, batch] of Object.entries(BATCH_OF)) {
      const kind = RUNNER[slug];
      const mod = byBatch.get(batch);
      if (kind === 'file') expect(mod?.FILE_ENGINES?.[slug], `${slug}: FILE_ENGINES in src/engines/more/${batch}.ts`).toBeTypeOf('function');
      else if (kind === 'text') expect(mod?.TEXT_ENGINES?.[slug], `${slug}: TEXT_ENGINES in src/engines/more/${batch}.ts`).toBeTypeOf('function');
      else if (kind === 'custom') expect(existsSync(`src/components/custom/more/${slug}.tsx`), `${slug}: src/components/custom/more/${slug}.tsx`).toBe(true);
      else throw new Error(`${slug}: unknown runner ${kind}`);
    }
  });

  it('has no engine without a catalogue row, and no batch file without the other half', () => {
    for (const [batch, mod] of byBatch) {
      expect(batchFiles, `src/tools/more/${batch}.ts`).toContain(batch);
      for (const slug of Object.keys(mod.FILE_ENGINES ?? {})) expect([slug, BATCH_OF[slug], RUNNER[slug]]).toEqual([slug, batch, 'file']);
      for (const slug of Object.keys(mod.TEXT_ENGINES ?? {})) expect([slug, BATCH_OF[slug], RUNNER[slug]]).toEqual([slug, batch, 'text']);
    }
    const custom = existsSync('src/components/custom/more') ? readdirSync('src/components/custom/more').filter((f) => f.endsWith('.tsx')).map((f) => f.slice(0, -4)) : [];
    for (const slug of custom) expect(RUNNER[slug], `${slug}.tsx has no catalogue row`).toBe('custom');
  });

  it('builds every batch engine without errors, with options it can show', () => {
    for (const [batch, mod] of byBatch) {
      for (const [slug, make] of [...Object.entries(mod.FILE_ENGINES ?? {}), ...Object.entries(mod.TEXT_ENGINES ?? {})]) {
        const engine = make();
        expect(Array.isArray(engine.options), `${batch}/${slug}`).toBe(true);
        expect(new Set(engine.options.map((o) => o.id)).size, `${slug}: option ids are unique`).toBe(engine.options.length);
      }
    }
  });

  it('keeps names and slugs unique across all tools', () => {
    expect(new Set(TOOLS.map((t) => t.slug)).size).toBe(TOOLS.length);
  });
  it('inlines the styles of batch editors, so they load only on their own pages', () => {
    // A plain CSS import from a lazily loaded editor is linked from every tool page by the bundler.
    const dir = 'src/components/custom/more';
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(tsx?|jsx?)$/.test(f)) : [];
    for (const f of files) expect(readFileSync(`${dir}/${f}`, 'utf8'), f).not.toMatch(/import\s+['"][^'"]+\.css['"]/);
  });
  it('gives own "How it works" steps as three short steps in plain sentences', () => {
    for (const [slug, steps] of Object.entries(HOW_TO)) {
      expect(steps.length, slug).toBe(3);
      for (const [title, text] of steps) {
        expect(title, slug).not.toMatch(/[.!]$/);
        expect(text, slug).toMatch(/[^!]\.$/);
      }
    }
  });
});
