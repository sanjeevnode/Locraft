import { describe, expect, it } from 'vitest';
import { fitSize, minScaleFor } from '@/engines/tosize';

// A stand-in encoder: the file grows with the pixel count and with the quality, like a real JPG.
const fake = (base: number) => {
  const calls: [number, number][] = [];
  const encode = async (scale: number, q: number) => {
    calls.push([scale, q]);
    return new Blob([new Uint8Array(Math.round(base * scale * scale * (0.1 + 2 * q * q)))]);
  };
  return { encode, calls };
};

describe('fit an image to a size limit', () => {
  it('keeps the top quality when the picture already fits', async () => {
    const { encode, calls } = fake(10_000);
    const r = await fitSize(encode, 100_000, 0.01);
    expect(r?.quality).toBe(0.92);
    expect(r?.scale).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it('lowers the quality before it makes the picture smaller', async () => {
    const { encode } = fake(100_000);
    const r = await fitSize(encode, 100_000, 0.01);
    expect(r).not.toBeNull();
    expect(r!.scale).toBe(1);
    expect(r!.blob.size).toBeLessThanOrEqual(100_000);
    expect(r!.quality).toBeGreaterThan(0.4);
    expect(r!.quality).toBeLessThan(0.92);
  });

  it('makes the picture smaller when low quality is not enough, and still fits', async () => {
    const { encode } = fake(5_000_000);
    const r = await fitSize(encode, 50_000, 0.01);
    expect(r).not.toBeNull();
    expect(r!.scale).toBeLessThan(1);
    expect(r!.blob.size).toBeLessThanOrEqual(50_000);
    // Close to the limit, not far under it.
    expect(r!.blob.size).toBeGreaterThan(50_000 * 0.6);
  });

  it('gives up when even the smallest picture is too big', async () => {
    const { encode } = fake(5_000_000);
    expect(await fitSize(encode, 10, 0.5)).toBeNull();
  });

  it('stops at 32 px on the longest side', () => {
    expect(minScaleFor(3200, 1000)).toBeCloseTo(0.01);
    expect(minScaleFor(20, 10)).toBe(1);
  });
});
