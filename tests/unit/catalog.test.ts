// The stats endpoint (api/) is plain JavaScript run by Vercel, outside the Astro build, so it keeps
// its own copy of the tool and category names it accepts. This test keeps that copy in step with
// the registry. After adding a tool: UPDATE_CATALOG=1 npx vitest run catalog
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATEGORIES, TOOLS } from '@/tools/registry';

const FILE = new URL('../../api/_lib/catalog.js', import.meta.url);
const body = [
  '// Generated from src/tools/registry.ts by tests/unit/catalog.test.ts. Do not edit by hand:',
  '// run `UPDATE_CATALOG=1 npx vitest run catalog` after adding a tool or category.',
  `export const TOOLS = new Set(${JSON.stringify(TOOLS.map((t) => t.slug))});`,
  `export const CATEGORIES = new Set(${JSON.stringify(CATEGORIES.map((c) => c.slug))});`,
  '',
].join('\n');

describe('api catalog', () => {
  it('matches the tool registry', () => {
    if (process.env.UPDATE_CATALOG) writeFileSync(FILE, body);
    expect(readFileSync(FILE, 'utf8'), 'api/_lib/catalog.js is out of date: run UPDATE_CATALOG=1 npx vitest run catalog').toBe(body);
  });
});
