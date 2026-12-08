import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AVAILABLE, CATEGORIES, POPULAR, RUNNER, TOOLS, slugify, toolBySlug, toolsIn } from '@/tools/registry';
import { ENGINES } from '@/engines';
import { CUSTOM_TOOLS } from '@/components/custom/CustomTool';

describe('tool registry', () => {
  it('lists all 163 planned tools', () => {
    expect(TOOLS).toHaveLength(163);
  });

  it('has the planned count in every category', () => {
    const expected = { image: 53, pdf: 34, document: 22, archive: 17, text: 24, dev: 13 };
    for (const [id, count] of Object.entries(expected)) expect(toolsIn(id as never)).toHaveLength(count);
  });

  it('gives every tool a unique slug and name', () => {
    expect(new Set(TOOLS.map((t) => t.slug)).size).toBe(TOOLS.length);
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(TOOLS.length);
  });

  it('points every tool and category at an illustration that exists', () => {
    for (const t of [...TOOLS, ...CATEGORIES]) expect(existsSync(`public/illustrations/${t.tile}.svg`), t.tile).toBe(true);
  });

  it('marks only real slugs as available, and popular tools are available', () => {
    for (const slug of AVAILABLE) expect(toolBySlug.get(slug)?.status, slug).toBe('available');
    for (const slug of POPULAR) expect(toolBySlug.get(slug)?.status, slug).toBe('available');
  });

  it('gives every file tool an engine and every hands-on tool an editor', () => {
    for (const [slug, kind] of Object.entries(RUNNER)) {
      if (kind === 'file') expect(ENGINES[slug], slug).toBeTypeOf('function');
      if (kind === 'custom') expect(CUSTOM_TOOLS, slug).toContain(slug);
    }
    for (const slug of Object.keys(ENGINES)) expect(RUNNER[slug], `${slug} has an engine but is not listed`).toBe('file');
  });

  it('has every planned tool working', () => {
    expect(AVAILABLE.size).toBe(163);
    expect(TOOLS.filter((t) => t.status !== 'available').map((t) => t.slug)).toEqual([]);
  });

  it('makes clean slugs', () => {
    expect(slugify('Image to Text (OCR)')).toBe('image-to-text-ocr');
    expect(slugify('Text & data')).toBe('text-and-data');
    expect(slugify('7Z Extractor')).toBe('7z-extractor');
  });
});
