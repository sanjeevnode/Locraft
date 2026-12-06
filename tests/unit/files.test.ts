import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { algoForChecksum, detectType, mergedName, parseTar, renameWith } from '@/engines/files';

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));

function tarEntry(name: string, content: string): Uint8Array {
  const body = strToU8(content);
  const header = new Uint8Array(512);
  header.set(strToU8(name), 0);
  header.set(strToU8(body.length.toString(8).padStart(11, '0') + '\0'), 124);
  header[156] = 48;
  header.set(strToU8('ustar\0'), 257);
  const padded = new Uint8Array(Math.ceil(body.length / 512) * 512);
  padded.set(body);
  const out = new Uint8Array(512 + padded.length);
  out.set(header); out.set(padded, 512);
  return out;
}

describe('file type detection', () => {
  it('recognises common formats from their first bytes', () => {
    expect(detectType(bytes('89504e470d0a1a0a0000'))?.ext).toBe('png');
    expect(detectType(bytes('ffd8ffe000104a464946'))?.ext).toBe('jpg');
    expect(detectType(bytes('255044462d312e37'))?.ext).toBe('pdf');
    expect(detectType(strToU8('RIFF\0\0\0\0WEBPVP8 '))?.ext).toBe('webp');
    expect(detectType(strToU8('\0\0\0\x18ftypheic'))?.ext).toBe('heic');
    expect(detectType(strToU8('\0\0\0\x18ftypisom'))?.ext).toBe('mp4');
    expect(detectType(strToU8('<!DOCTYPE html><html>'))?.ext).toBe('html');
    expect(detectType(strToU8('{"a": 1}'))?.ext).toBe('json');
    expect(detectType(strToU8('hello'))?.ext).toBe('txt');
  });
  it('tells ZIP-based documents apart', () => {
    const zip = zipSync({ '[Content_Types].xml': strToU8('x'), 'word/document.xml': strToU8('x') });
    expect(detectType(zip, ['[Content_Types].xml', 'word/document.xml'])?.ext).toBe('docx');
    expect(detectType(zip, ['a.txt'])?.ext).toBe('zip');
  });
});

describe('archives and names', () => {
  it('reads TAR archives', () => {
    const tar = new Uint8Array([...tarEntry('hello.txt', 'Hello'), ...tarEntry('dir/b.txt', 'B'), ...new Uint8Array(1024)]);
    const files = parseTar(tar);
    expect(files.map((f) => f.name)).toEqual(['hello.txt', 'dir/b.txt']);
    expect(new TextDecoder().decode(files[0].data)).toBe('Hello');
  });
  it('names merged and renamed files', () => {
    expect(mergedName('video.mp4.001')).toBe('video.mp4');
    expect(mergedName('backup.zip.part1')).toBe('backup.zip');
    expect(renameWith('photo-{n}', 0, 12, 'IMG_1.JPG', 1)).toBe('photo-01.JPG');
    expect(renameWith('{name}-small', 0, 1, 'cat.png', 1)).toBe('cat-small.png');
    expect(renameWith('a/b:c', 0, 1, 'x.txt', 1)).toBe('a-b-c.txt');
  });
  it('guesses checksum algorithms by length', () => {
    expect(algoForChecksum('900150983cd24fb0d6963f7d28e17f72')).toBe('md5');
    expect(algoForChecksum('a'.repeat(64))).toBe('sha256');
    expect(algoForChecksum('abc')).toBeNull();
  });
});
