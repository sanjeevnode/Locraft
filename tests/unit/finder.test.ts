import { describe, expect, it } from 'vitest';
import { fits, convertsTo, type Match } from '@/lib/match';
import { io, nextSteps, forYou } from '@/tools/recommend';
import { toolBySlug } from '@/tools/registry';

describe('file fit', () => {
  it('matches by extension, by MIME type and by family', () => {
    expect(fits('image/jpeg,.jpg,.jpeg', { name: 'a.JPG', type: '' })).toBe('exact');
    expect(fits('image/png,.png', { name: 'scan', type: 'image/png' })).toBe('exact');
    expect(fits('.txt,text/*', { name: 'notes.md', type: 'text/markdown' })).toBe('family');
    expect(fits('', { name: 'x.bin', type: '' })).toBe('any');
    expect(fits('application/pdf,.pdf', { name: 'photo.heic', type: 'image/heic' })).toBe('no');
    expect(fits('application/x-tar,.tar,.tar.gz', { name: 'site.tar.gz', type: '' })).toBe('exact');
  });
  it('lists the formats a file converts to, once each', () => {
    const m = (slug: string): Match => ({ tool: toolBySlug.get(slug)!, fit: 'exact' });
    expect(convertsTo([m('png-to-jpg'), m('png-to-webp'), m('image-compressor'), m('image-to-pdf')]).map((c) => c.format)).toEqual(['JPG', 'WEBP', 'PDF']);
  });
});

describe('recommendations', () => {
  it('reads what a tool opens and gives back', () => {
    expect(io(toolBySlug.get('heic-to-jpg')!)).toEqual({ input: ['HEIC'], output: ['JPG'] });
    expect(io(toolBySlug.get('pdf-merger')!)).toEqual({ input: ['PDF'], output: ['PDF'] });
  });
  it('suggests real next steps, never converting straight back', () => {
    const next = nextSteps(toolBySlug.get('heic-to-jpg')!, 4).map((t) => t.slug);
    expect(next.slice(0, 3)).toEqual(['image-compressor', 'image-resizer', 'image-to-pdf']);
    expect(nextSteps(toolBySlug.get('jpg-to-png')!, 8).map((t) => t.slug)).not.toContain('png-to-jpg');
    expect(nextSteps(toolBySlug.get('json-minifier')!, 4).length).toBeGreaterThan(0);
  });
  it('recommends from history without repeating tools already used', () => {
    const picks = forYou(['heic-to-jpg', 'image-compressor'], 4).map((t) => t.slug);
    expect(picks).not.toContain('image-compressor');
    expect(picks).toContain('image-resizer');
  });
});
