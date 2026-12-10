// Browsers record WebM without its length (MediaRecorder writes the file as it goes and never goes back), so
// players show no duration and cannot seek well. This writes the Duration into the file's Info section.
// Only the first few kilobytes are read and changed; the rest of the recording is passed on untouched.

const ID_EBML = 0x1a45dfa3, ID_SEGMENT = 0x18538067, ID_INFO = 0x1549a966, ID_SEEKHEAD = 0x114d9b74;
const ID_SCALE = 0x2ad7b1, ID_DURATION = 0x4489, ID_CLUSTER = 0x1f43b675, ID_TRACKS = 0x1654ae6b;

function readId(b: Uint8Array, p: number): { id: number; len: number } | null {
  const first = b[p];
  if (first === undefined) return null;
  let len = 1;
  while (len <= 4 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 4 || p + len > b.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[p + i];
  return { id, len };
}

function readSize(b: Uint8Array, p: number): { size: number; len: number; unknown: boolean } | null {
  const first = b[p];
  if (first === undefined) return null;
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || p + len > b.length) return null;
  let size = first & (0xff >> len);
  let allOnes = size === 0xff >> len;
  for (let i = 1; i < len; i++) { size = size * 256 + b[p + i]; if (b[p + i] !== 0xff) allOnes = false; }
  return { size, len, unknown: allOnes };
}

/** An EBML size in exactly `len` bytes. */
function sizeBytes(size: number, len: number): Uint8Array | null {
  if (size >= 2 ** (7 * len) - 1) return null;
  const out = new Uint8Array(len);
  let v = size;
  for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

function readUint(b: Uint8Array, p: number, n: number) { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return v; }

/**
 * Returns the start of a WebM file with a Duration (in milliseconds) written into it, or null when the file is
 * not laid out the way browsers record (then it is better left alone).
 */
export function patchWebmHead(head: Uint8Array, durationMs: number): Uint8Array | null {
  if (!(durationMs > 0)) return null;
  const ebml = readId(head, 0);
  if (!ebml || ebml.id !== ID_EBML) return null;
  const ebmlSize = readSize(head, ebml.len);
  if (!ebmlSize || ebmlSize.unknown) return null;
  let p = ebml.len + ebmlSize.len + ebmlSize.size;
  const seg = readId(head, p);
  if (!seg || seg.id !== ID_SEGMENT) return null;
  const segSizeAt = p + seg.len;
  const segSize = readSize(head, segSizeAt);
  if (!segSize) return null;
  p = segSizeAt + segSize.len;
  // Walk the Segment's children up to Info. A SeekHead would point past Info, and moving bytes would break it.
  while (p < head.length) {
    const el = readId(head, p);
    if (!el) return null;
    const sz = readSize(head, p + el.len);
    if (!sz || sz.unknown) return null;
    if (el.id === ID_SEEKHEAD || el.id === ID_CLUSTER || el.id === ID_TRACKS) return null;
    if (el.id !== ID_INFO) { p += el.len + sz.len + sz.size; continue; }
    const bodyStart = p + el.len + sz.len, bodyEnd = bodyStart + sz.size;
    if (bodyEnd > head.length) return null;
    // Find the time scale (nanoseconds per tick, 1 000 000 by default) and any Duration already there.
    let scale = 1_000_000, q = bodyStart, durAt = -1, durLen = 0;
    while (q < bodyEnd) {
      const c = readId(head, q); if (!c) return null;
      const cs = readSize(head, q + c.len); if (!cs || cs.unknown) return null;
      const v = q + c.len + cs.len;
      if (c.id === ID_SCALE && cs.size >= 1 && cs.size <= 8) scale = readUint(head, v, cs.size) || scale;
      if (c.id === ID_DURATION) { durAt = v; durLen = cs.size; }
      q = v + cs.size;
    }
    const ticks = (durationMs * 1_000_000) / scale;
    const value = new Uint8Array(8);
    new DataView(value.buffer).setFloat64(0, ticks);
    if (durAt >= 0) {
      // Overwrite a zero or missing value in place.
      const out = head.slice();
      if (durLen === 8) out.set(value, durAt);
      else if (durLen === 4) new DataView(out.buffer).setFloat32(durAt, ticks);
      else return null;
      return out;
    }
    const added = new Uint8Array([0x44, 0x89, 0x88, ...value]);
    const newSize = sz.size + added.length;
    const infoSize = sizeBytes(newSize, sz.len) ?? sizeBytes(newSize, 8)!;
    const parts: Uint8Array[] = [];
    // A Segment of known size grows by what is added.
    const growth = added.length + (infoSize.length - sz.len);
    if (!segSize.unknown) {
      const s = sizeBytes(segSize.size + growth, segSize.len);
      if (!s) return null;
      parts.push(head.subarray(0, segSizeAt), s, head.subarray(segSizeAt + segSize.len, p + el.len));
    } else parts.push(head.subarray(0, p + el.len));
    parts.push(infoSize, head.subarray(bodyStart, bodyEnd), added, head.subarray(bodyEnd));
    const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
    let o = 0;
    for (const a of parts) { out.set(a, o); o += a.length; }
    return out;
  }
  return null;
}

/** The recording with its length written in, or the recording as it was when that is not possible. */
export async function withWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!/webm/i.test(blob.type)) return blob;
  try {
    const n = Math.min(blob.size, 64 * 1024);
    const head = new Uint8Array(await blob.slice(0, n).arrayBuffer());
    const patched = patchWebmHead(head, durationMs);
    return patched ? new Blob([patched as BlobPart, blob.slice(n)], { type: blob.type }) : blob;
  } catch { return blob; }
}
