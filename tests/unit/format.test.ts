import { describe, expect, it } from 'vitest';
import { formatBytes, formatChange, formatLabel, splitFileName } from '@/lib/format';

describe('file name splitting for middle truncation', () => {
  it('keeps the last 4 characters and the extension in the tail', () => {
    expect(splitFileName('goa-sunset-2026.png')).toEqual({ head: 'goa-sunset-', tail: '2026.png' });
    expect(splitFileName('IMG_20261206_1234.jpeg')).toEqual({ head: 'IMG_20261206_', tail: '1234.jpeg' });
  });
  it('handles short names, no extension and dotfiles', () => {
    expect(splitFileName('a.jpg')).toEqual({ head: 'a', tail: '.jpg' });
    expect(splitFileName('README')).toEqual({ head: 'RE', tail: 'ADME' });
    expect(splitFileName('.env')).toEqual({ head: '.', tail: 'env' });
  });
  it('treats long "extensions" as part of the name', () => {
    expect(splitFileName('report.final-version')).toEqual({ head: 'report.final-ver', tail: 'sion' });
  });
});

describe('formatting helpers', () => {
  it('formats sizes and changes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatChange(100, 26)).toBe('−74%');
    expect(formatChange(100, 112)).toBe('+12%');
  });
  it('labels formats from extensions', () => {
    expect(formatLabel('photo.jpeg')).toBe('JPG');
    expect(formatLabel('scan.webp')).toBe('WEBP');
  });
});
