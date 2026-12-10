// Audio maths for the media-audio-edit batch: a WAV writer and reader, sample-rate sniffing, a windowed-sinc
// resampler, a WSOLA time-stretch, fades, gain with a look-ahead limiter, level measurement, silence removal and
// channel changes. No DOM here, so every part can be unit-tested in Node.
//
// Heavy steps are written as generators that yield their progress (0 to 1) now and then. `runSync` drives one to
// the end in one go (tests); `runAsync` in the UI lets the page breathe between slices of work.

/** Decoded audio: one Float32Array per channel, all the same length, samples from -1 to 1. */
export interface Audio {
  sampleRate: number;
  channels: Float32Array[];
}
export type Work<T> = Generator<number, T, void>;
export type BitDepth = 16 | 24 | 32;

export const frameCount = (a: Audio) => a.channels[0]?.length ?? 0;
export const durationOf = (a: Audio) => (a.sampleRate > 0 ? frameCount(a) / a.sampleRate : 0);
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (g: number) => (g > 0 ? 20 * Math.log10(g) : -Infinity);

export class AudioCancelled extends Error {
  constructor() { super('Cancelled'); this.name = 'AudioCancelled'; }
}

/** Drives a generator to the end at once. */
export function runSync<T>(work: Work<T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

/**
 * Drives a generator, giving the page a moment every ~24 ms so it stays responsive. `progress` gets the fraction
 * done; `cancelled` is checked at each pause and stops the work with AudioCancelled.
 */
export async function runAsync<T>(work: Work<T>, progress?: (f: number) => void, cancelled?: () => boolean): Promise<T> {
  let last = performance.now();
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
    const now = performance.now();
    if (now - last > 24) {
      progress?.(clamp(r.value, 0, 1));
      await new Promise((res) => setTimeout(res, 0));
      if (cancelled?.()) throw new AudioCancelled();
      last = performance.now();
    }
  }
}

/** A generator that is already finished, for quick steps that share the same interface. */
// eslint-disable-next-line require-yield
export function* done<T>(value: T): Work<T> { return value; }

// ---------- WAV ----------

export interface WavInfo {
  format: number; // 1 PCM, 3 float, 0xfffe extensible
  channels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bitsPerSample: number;
  dataOffset: number;
  dataBytes: number;
  /** PCM (1) or float (3), after looking inside an extensible header. */
  sampleFormat: number;
}

const ascii = (v: DataView, at: number, n: number) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(at + i)); return s; };
const putAscii = (v: DataView, at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };

/** The size of a WAV file holding `frames` frames. WAV cannot be larger than 4 GB. */
export function wavSize(frames: number, channels: number, depth: BitDepth) {
  const header = depth === 32 ? 58 : 44;
  return header + frames * channels * (depth / 8);
}
export const WAV_LIMIT = 0xffffffff;

/** The header of a WAV file: plain PCM for 16 and 24 bit, IEEE float (with a fact chunk) for 32 bit. */
export function wavHeader(frames: number, channels: number, sampleRate: number, depth: BitDepth): Uint8Array {
  const float = depth === 32;
  const bytes = depth / 8;
  const dataBytes = frames * channels * bytes;
  const headerSize = float ? 58 : 44;
  const buf = new ArrayBuffer(headerSize);
  const v = new DataView(buf);
  putAscii(v, 0, 'RIFF');
  v.setUint32(4, headerSize - 8 + dataBytes + (dataBytes % 2), true);
  putAscii(v, 8, 'WAVE');
  putAscii(v, 12, 'fmt ');
  v.setUint32(16, float ? 18 : 16, true);
  v.setUint16(20, float ? 3 : 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * channels * bytes, true);
  v.setUint16(32, channels * bytes, true);
  v.setUint16(34, depth, true);
  let at = 36;
  if (float) {
    v.setUint16(36, 0, true); // cbSize
    putAscii(v, 38, 'fact');
    v.setUint32(42, 4, true);
    v.setUint32(46, frames, true);
    at = 50;
  }
  putAscii(v, at, 'data');
  v.setUint32(at + 4, dataBytes, true);
  return new Uint8Array(buf);
}

/** Writes frames [from, to) of `a` as interleaved samples into `out` (which starts at frame `from`). */
function writeFrames(a: Audio, depth: BitDepth, from: number, to: number, out: DataView) {
  const ch = a.channels, nc = ch.length;
  let o = 0;
  if (depth === 16) {
    for (let i = from; i < to; i++) {
      for (let c = 0; c < nc; c++) {
        const s = Math.round(ch[c][i] * 32768);
        out.setInt16(o, s > 32767 ? 32767 : s < -32768 ? -32768 : s, true);
        o += 2;
      }
    }
  } else if (depth === 24) {
    for (let i = from; i < to; i++) {
      for (let c = 0; c < nc; c++) {
        let s = Math.round(ch[c][i] * 8388608);
        s = s > 8388607 ? 8388607 : s < -8388608 ? -8388608 : s;
        out.setUint8(o, s & 0xff); out.setUint8(o + 1, (s >> 8) & 0xff); out.setUint8(o + 2, (s >> 16) & 0xff);
        o += 3;
      }
    }
  } else {
    for (let i = from; i < to; i++) {
      for (let c = 0; c < nc; c++) { const s = ch[c][i]; out.setFloat32(o, Number.isFinite(s) ? s : 0, true); o += 4; }
    }
  }
}

/** A WAV file in parts of about a megabyte each, so a long recording never needs one huge buffer. */
export function* wavParts(a: Audio, depth: BitDepth = 16): Work<Uint8Array[]> {
  const n = frameCount(a), nc = a.channels.length;
  if (!nc) throw new Error('No audio channels');
  if (wavSize(n, nc, depth) > WAV_LIMIT) throw new RangeError('A WAV file cannot be larger than 4 GB.');
  const parts: Uint8Array[] = [wavHeader(n, nc, a.sampleRate, depth)];
  const step = Math.max(1, Math.floor((1 << 20) / (nc * (depth / 8))));
  for (let i = 0; i < n; i += step) {
    const end = Math.min(n, i + step);
    const buf = new ArrayBuffer((end - i) * nc * (depth / 8));
    writeFrames(a, depth, i, end, new DataView(buf));
    parts.push(new Uint8Array(buf));
    yield end / n;
  }
  const dataBytes = n * nc * (depth / 8);
  if (dataBytes % 2) parts.push(new Uint8Array(1)); // chunks are padded to an even length
  return parts;
}

/** The whole WAV file in one array (tests and small files). */
export function encodeWav(a: Audio, depth: BitDepth = 16): Uint8Array {
  const parts = runSync(wavParts(a, depth));
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Reads the header of a WAV file. Returns null if it is not a WAV file this reader understands. */
export function readWavInfo(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 12) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(v, 0, 4) !== 'RIFF' || ascii(v, 8, 4) !== 'WAVE') return null;
  let at = 12;
  let fmt: Omit<WavInfo, 'dataOffset' | 'dataBytes'> | null = null;
  while (at + 8 <= bytes.length) {
    const id = ascii(v, at, 4);
    const size = v.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      const format = v.getUint16(body, true);
      let sampleFormat = format;
      if (format === 0xfffe && size >= 40 && body + 26 <= bytes.length) sampleFormat = v.getUint16(body + 24, true);
      fmt = { format, channels: v.getUint16(body + 2, true), sampleRate: v.getUint32(body + 4, true), byteRate: v.getUint32(body + 8, true), blockAlign: v.getUint16(body + 12, true), bitsPerSample: v.getUint16(body + 14, true), sampleFormat };
    } else if (id === 'data') {
      if (!fmt) return null;
      // A recording cut short, or a streaming header with a size of 0 or 0xffffffff: read to the end of the file.
      const avail = bytes.length - body;
      const dataBytes = size === 0 || size > avail ? avail : size;
      return { ...fmt, dataOffset: body, dataBytes };
    }
    at = body + size + (size % 2);
  }
  return null;
}

export class TooLong extends RangeError {}

/**
 * Decodes a PCM (8, 16, 24 or 32-bit) or float (32 or 64-bit) WAV file in slices. Null for other WAV codecs.
 * Throws TooLong when it holds more than `maxSamples` samples.
 */
export function* readWavWork(bytes: Uint8Array, maxSamples = Infinity): Work<Audio | null> {
  const info = readWavInfo(bytes);
  if (!info || !info.channels || !info.sampleRate) return null;
  const { channels: nc, bitsPerSample: bits, sampleFormat: fmt } = info;
  const width = bits / 8;
  const float = fmt === 3;
  if (!(fmt === 1 && [1, 2, 3, 4].includes(width)) && !(float && (width === 4 || width === 8))) return null;
  const block = info.blockAlign || nc * width;
  if (block < nc * width) return null;
  const n = Math.floor(info.dataBytes / block);
  if (n * nc > maxSamples) throw new TooLong('Too long');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const channels = Array.from({ length: nc }, () => new Float32Array(n));
  // 16-bit, the usual case, reads through a typed array when the data is aligned.
  const fast16 = !float && width === 2 && block === nc * 2 && (bytes.byteOffset + info.dataOffset) % 2 === 0;
  const i16 = fast16 ? new Int16Array(bytes.buffer, bytes.byteOffset + info.dataOffset, n * nc) : null;
  const STEP = 1 << 18;
  for (let s = 0; s < n; s += STEP) {
    const e = Math.min(n, s + STEP);
    if (i16) {
      for (let c = 0; c < nc; c++) { const ch = channels[c]; for (let i = s, k = s * nc + c; i < e; i++, k += nc) ch[i] = i16[k] / 32768; }
    } else {
      for (let i = s; i < e; i++) {
        const row = info.dataOffset + i * block;
        for (let c = 0; c < nc; c++) {
          const p = row + c * width;
          let x: number;
          if (float) x = width === 4 ? v.getFloat32(p, true) : v.getFloat64(p, true);
          else if (width === 1) x = (v.getUint8(p) - 128) / 128;
          else if (width === 2) x = v.getInt16(p, true) / 32768;
          else if (width === 3) x = (v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608;
          else x = v.getInt32(p, true) / 2147483648;
          channels[c][i] = Number.isFinite(x) ? x : 0;
        }
      }
    }
    yield e / n;
  }
  return { sampleRate: info.sampleRate, channels };
}

export const readWav = (bytes: Uint8Array): Audio | null => runSync(readWavWork(bytes));

// ---------- sample-rate sniffing ----------

const MP3_RATES = [[11025, 12000, 8000], [0, 0, 0], [22050, 24000, 16000], [44100, 48000, 32000]];
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

function indexOf(bytes: Uint8Array, pattern: string, from = 0, to = bytes.length): number {
  const p = Array.from(pattern, (c) => c.charCodeAt(0));
  const end = Math.min(to, bytes.length) - p.length;
  outer: for (let i = from; i <= end; i++) {
    if (bytes[i] !== p[0]) continue;
    for (let k = 1; k < p.length; k++) if (bytes[i + k] !== p[k]) continue outer;
    return i;
  }
  return -1;
}

/**
 * The sample rate stored in an audio file's header, so decoding keeps it rather than converting to the
 * device's rate. Knows WAV, FLAC, Ogg (Vorbis, Opus), MP3, ADTS AAC, MP4/M4A/MOV and WebM. Null if unsure.
 */
export function sniffSampleRate(bytes: Uint8Array): number | null {
  return sniffAudio(bytes)?.rate ?? null;
}

/**
 * The rate to decode a file at. Usually the stored rate, but AAC at 24 kHz or less is decoded at twice that:
 * HE-AAC files store the rate of their core there, and the browser's decoder rebuilds the top octave at double
 * the rate, which decoding at the stored rate would throw away.
 */
export function decodeRate(bytes: Uint8Array): number | null {
  const s = sniffAudio(bytes);
  if (!s) return null;
  return s.aac && s.rate <= 24000 ? s.rate * 2 : s.rate;
}

function sniffAudio(bytes: Uint8Array): { rate: number; aac?: boolean } | null {
  const r = sniffRaw(bytes);
  return r && r.rate ? r : null;
}

function sniffRaw(bytes: Uint8Array): { rate: number; aac?: boolean } | null {
  const b = bytes;
  const R = (rate: number | null | undefined, aac = false) => (rate ? { rate, aac } : null);
  const at = (s: string, i = 0) => indexOf(b, s, i, i + s.length) === i;
  if (b.length < 12) return null;
  if (at('RIFF') && at('WAVE', 8)) return R(readWavInfo(b)?.sampleRate);
  if (at('fLaC')) return b.length > 21 ? R((b[18] << 12) | (b[19] << 4) | (b[20] >> 4)) : null;
  if (at('OggS')) {
    if (indexOf(b, 'OpusHead', 0, 4096) >= 0) return R(48000);
    const vb = indexOf(b, '\x01vorbis', 0, 4096);
    if (vb >= 0 && vb + 16 <= b.length) return R((b[vb + 12] | (b[vb + 13] << 8) | (b[vb + 14] << 16) | (b[vb + 15] << 24)) >>> 0);
    const fl = indexOf(b, '\x7fFLAC', 0, 4096);
    if (fl >= 0) { const s = fl + 9 + 4 + 4 + 10; return s + 3 <= b.length ? R((b[s] << 12) | (b[s + 1] << 4) | (b[s + 2] >> 4)) : null; }
    return null;
  }
  if (at('ftyp', 4)) {
    if (indexOf(b, 'Opus') >= 0 && indexOf(b, 'dOps') >= 0) return R(48000);
    const m = indexOf(b, 'mp4a');
    if (m >= 4 && m + 30 <= b.length) { const r = (b[m + 28] << 8) | b[m + 29]; if (r >= 4000) return R(r, true); }
    return null;
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    if (indexOf(b, 'A_OPUS', 0, 1 << 16) >= 0) return R(48000);
    // SamplingFrequency (0xB5) as an 8- or 4-byte float.
    const head = Math.min(b.length, 1 << 16);
    for (let i = 0; i + 10 < head; i++) {
      if (b[i] !== 0xb5) continue;
      const v = new DataView(b.buffer, b.byteOffset + i + 2);
      const r = b[i + 1] === 0x88 ? v.getFloat64(0) : b[i + 1] === 0x84 ? v.getFloat32(0) : 0;
      if (r >= 4000 && r <= 384000 && Number.isInteger(r)) return R(r, indexOf(b, 'A_AAC', 0, 1 << 16) >= 0);
    }
    return null;
  }
  // MP3 (after any ID3 tag) or ADTS AAC: the first frame header.
  let i = 0;
  if (at('ID3')) i = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f)) + (b[5] & 0x10 ? 10 : 0);
  const end = Math.min(b.length - 4, i + (1 << 16));
  for (; i < end; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    if (layer === 0 && (b[i + 1] & 0xf6) === 0xf0) {
      const idx = (b[i + 2] >> 2) & 0xf;
      if (idx < AAC_RATES.length) return R(AAC_RATES[idx], true);
      continue;
    }
    const rateIdx = (b[i + 2] >> 2) & 3, brIdx = b[i + 2] >> 4;
    if (ver === 1 || layer === 0 || rateIdx === 3 || brIdx === 15 || brIdx === 0) continue;
    return R(MP3_RATES[ver][rateIdx]);
  }
  return null;
}

// ---------- resampling ----------

/** Kernel half-width in zero crossings at full bandwidth, and phases per sample. */
const HALF = 12;
const PHASES = 256;
const bessel0 = (x: number) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-12 * s) break; } return s; };

/** Kaiser-windowed sinc filters, one per fractional phase, for a given cutoff (1 = the input's Nyquist). */
function kernels(cutoff: number): { taps: number; table: Float32Array } {
  const half = Math.ceil(HALF / cutoff);
  const taps = half * 2;
  const table = new Float32Array((PHASES + 1) * taps);
  const beta = 8.6, norm = bessel0(beta);
  for (let p = 0; p <= PHASES; p++) {
    const frac = p / PHASES;
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const u = k - half + 1 - frac; // distance from the wanted position, in input samples
      const x = u * cutoff;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const r = u / half;
      const w = Math.abs(r) >= 1 ? 0 : bessel0(beta * Math.sqrt(1 - r * r)) / norm;
      const h = cutoff * sinc * w;
      table[p * taps + k] = h;
      sum += h;
    }
    // Unity gain at DC for every phase.
    if (sum) for (let k = 0; k < taps; k++) table[p * taps + k] /= sum;
  }
  return { taps, table };
}

/**
 * Resamples one channel: `step` input samples per output sample (2 = half as many samples out), `outLen` samples
 * out. Band-limited, so speeding up does not alias.
 */
export function* resampleChannel(x: Float32Array, step: number, outLen: number): Work<Float32Array> {
  const out = new Float32Array(Math.max(0, outLen));
  if (step === 1) { out.set(x.subarray(0, Math.min(x.length, out.length))); return out; }
  const cutoff = Math.min(1, 1 / step) * 0.97;
  const { taps, table } = kernels(cutoff);
  const half = taps / 2;
  const n = x.length;
  for (let i = 0; i < out.length; i++) {
    const t = i * step;
    const base = Math.floor(t);
    const phase = Math.round((t - base) * PHASES);
    const k0 = phase * taps;
    const start = base - half + 1;
    let s = 0;
    if (start >= 0 && start + taps <= n) {
      for (let k = 0; k < taps; k++) s += x[start + k] * table[k0 + k];
    } else {
      for (let k = 0; k < taps; k++) { const j = start + k; if (j >= 0 && j < n) s += x[j] * table[k0 + k]; }
    }
    out[i] = s;
    if ((i & 32767) === 32767) yield i / out.length;
  }
  return out;
}

/** Converts to another sample rate, keeping the length in seconds. */
export function* resample(a: Audio, rate: number): Work<Audio> {
  if (rate === a.sampleRate) return { sampleRate: rate, channels: a.channels.map((c) => c.slice()) };
  const n = frameCount(a);
  const outLen = Math.round((n * rate) / a.sampleRate);
  const channels: Float32Array[] = [];
  for (let c = 0; c < a.channels.length; c++) {
    const r = resampleChannel(a.channels[c], a.sampleRate / rate, outLen);
    for (;;) { const s = r.next(); if (s.done) { channels.push(s.value); break; } yield (c + s.value) / a.channels.length; }
  }
  return { sampleRate: rate, channels };
}

/** Tape-style speed change: `speed` 2 plays twice as fast, an octave higher. */
export function* changeSpeed(a: Audio, speed: number): Work<Audio> {
  const n = frameCount(a);
  const outLen = Math.max(1, Math.round(n / speed));
  const channels: Float32Array[] = [];
  for (let c = 0; c < a.channels.length; c++) {
    const r = resampleChannel(a.channels[c], speed, outLen);
    for (;;) { const s = r.next(); if (s.done) { channels.push(s.value); break; } yield (c + s.value) / a.channels.length; }
  }
  return { sampleRate: a.sampleRate, channels };
}

// ---------- WSOLA time-stretch ----------

/**
 * Changes the length by `factor` (2 = twice as long) without changing the pitch: waveform-similarity overlap-add.
 * Frames of about 40 ms are taken from the input at the nominal place give or take 10 ms, choosing the spot that
 * best continues the previous frame, and overlap-added with a Hann window at a fixed hop.
 */
export function* timeStretch(a: Audio, factor: number): Work<Audio> {
  const n = frameCount(a), nc = a.channels.length, sr = a.sampleRate;
  const outLen = Math.max(1, Math.round(n * factor));
  if (Math.abs(factor - 1) < 1e-9 || n < 16) return { sampleRate: sr, channels: a.channels.map((c) => { const o = new Float32Array(outLen); o.set(c.subarray(0, outLen)); return o; }) };
  const D = 4; // the similarity search runs on a 4× decimated mix
  const N = Math.max(64, Math.round((sr * 0.04) / (2 * D)) * 2 * D); // frame length, a multiple of 2·D
  const Hs = N / 2;
  const Ha = Hs / factor;
  const tol = Math.max(D, Math.round((sr * 0.01) / D) * D);
  const pad = Hs; // the input is read as if it had Hs samples of silence in front
  const virtLen = n + pad + N + 2 * tol + 2 * N;
  // Decimated mono guide over the virtual (padded) input.
  const gLen = Math.ceil(virtLen / D) + 2;
  const guide = new Float32Array(gLen);
  for (let j = 0; j < gLen; j++) {
    let s = 0;
    for (let d = 0; d < D; d++) {
      const q = j * D + d - pad;
      if (q < 0 || q >= n) continue;
      for (let c = 0; c < nc; c++) s += a.channels[c][q];
    }
    guide[j] = s / (D * nc);
  }
  const mono = (q: number) => { const r = q - pad; if (r < 0 || r >= n) return 0; let s = 0; for (let c = 0; c < nc; c++) s += a.channels[c][r]; return s / nc; };
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const total = outLen + Hs; // output in virtual coordinates; the first Hs samples are dropped
  const out = Array.from({ length: nc }, () => new Float32Array(total + N));
  const L = Hs / D; // overlap length in guide samples
  const maxStart = n + pad; // a frame may start anywhere up to the end of the real input
  let prev = 0;
  const frames = Math.ceil(total / Hs) + 1;
  for (let k = 0; k < frames; k++) {
    const o = k * Hs;
    let p = Math.round(k * Ha);
    if (k > 0) {
      const nat = prev + Hs;
      const lo = Math.max(0, p - tol), hi = Math.min(maxStart, p + tol);
      const nj = Math.floor(nat / D);
      // Energy of the natural continuation: silence needs no search.
      let ref = 0;
      for (let i = 0; i < L; i++) ref += guide[nj + i] * guide[nj + i];
      if (ref > 1e-10 && hi > lo) {
        let best = p, bestScore = -Infinity;
        const j0 = Math.ceil(lo / D), j1 = Math.floor(hi / D);
        let energy = 0;
        for (let i = 0; i < L; i++) energy += guide[j0 + i] * guide[j0 + i];
        for (let j = j0; j <= j1; j++) {
          let dot = 0;
          for (let i = 0; i < L; i++) dot += guide[nj + i] * guide[j + i];
          const score = dot / Math.sqrt(energy + 1e-9);
          if (score > bestScore) { bestScore = score; best = j * D; }
          energy += guide[j + L] * guide[j + L] - guide[j] * guide[j];
          if (energy < 0) energy = 0;
        }
        // Refine to the sample around the best decimated spot.
        let fine = best, fineScore = -Infinity;
        for (let q = Math.max(lo, best - D + 1); q <= Math.min(hi, best + D - 1); q++) {
          let dot = 0, e = 0;
          for (let i = 0; i < Hs; i += 2) { const m = mono(q + i); dot += mono(nat + i) * m; e += m * m; }
          const score = dot / Math.sqrt(e + 1e-9);
          if (score > fineScore) { fineScore = score; fine = q; }
        }
        p = fine;
      }
    }
    for (let c = 0; c < nc; c++) {
      const src = a.channels[c], dst = out[c];
      for (let i = 0; i < N; i++) {
        const r = p + i - pad;
        if (r >= 0 && r < n) dst[o + i] += src[r] * win[i];
      }
    }
    prev = p;
    if ((k & 15) === 15) yield k / frames;
  }
  return { sampleRate: sr, channels: out.map((c) => c.slice(Hs, Hs + outLen)) };
}

/** Changes the tempo (1.5 = 50% faster) and keeps the pitch. */
export function* changeTempo(a: Audio, tempo: number): Work<Audio> {
  return yield* timeStretch(a, 1 / tempo);
}

/** Shifts the pitch by `semitones` and keeps the length: stretch by the pitch ratio, then resample back. */
export function* shiftPitch(a: Audio, semitones: number): Work<Audio> {
  const n = frameCount(a);
  if (!semitones) return { sampleRate: a.sampleRate, channels: a.channels.map((c) => c.slice()) };
  const ratio = 2 ** (semitones / 12);
  const stretch = timeStretch(a, ratio);
  let long: Audio;
  for (;;) { const s = stretch.next(); if (s.done) { long = s.value; break; } yield s.value * 0.7; }
  const channels: Float32Array[] = [];
  for (let c = 0; c < long.channels.length; c++) {
    const r = resampleChannel(long.channels[c], ratio, n);
    for (;;) { const s = r.next(); if (s.done) { channels.push(s.value); break; } yield 0.7 + (0.3 * (c + s.value)) / long.channels.length; }
  }
  return { sampleRate: a.sampleRate, channels };
}

// ---------- simple edits ----------

export function slice(a: Audio, startSec: number, endSec: number): Audio {
  const n = frameCount(a);
  const s = clamp(Math.round(startSec * a.sampleRate), 0, n);
  const e = clamp(Math.round(endSec * a.sampleRate), s, n);
  return { sampleRate: a.sampleRate, channels: a.channels.map((c) => c.slice(s, e)) };
}

export function reverse(a: Audio): Audio {
  return { sampleRate: a.sampleRate, channels: a.channels.map((c) => c.slice().reverse()) };
}

export type Curve = 'linear' | 'exponential' | 'equal';
/** Gain from 0 to 1 over t from 0 to 1. Exponential rises 60 dB evenly; equal power keeps loudness steady. */
export function curveGain(t: number, curve: Curve): number {
  const x = clamp(t, 0, 1);
  if (curve === 'exponential') return (1000 ** x - 1) / 999;
  if (curve === 'equal') return Math.sin((x * Math.PI) / 2);
  return x;
}

/** Fades in over `inSec` and out over `outSec` (in place on a copy). Fades longer than the audio are shortened. */
export function fade(a: Audio, inSec: number, outSec: number, curve: Curve): { audio: Audio; inSec: number; outSec: number } {
  const n = frameCount(a), sr = a.sampleRate;
  let fi = Math.max(0, Math.round(inSec * sr)), fo = Math.max(0, Math.round(outSec * sr));
  if (fi + fo > n && fi + fo > 0) { const k = n / (fi + fo); fi = Math.floor(fi * k); fo = Math.floor(fo * k); }
  const channels = a.channels.map((src) => {
    const c = src.slice();
    for (let i = 0; i < fi; i++) c[i] *= curveGain(i / fi, curve);
    for (let i = 0; i < fo; i++) c[n - 1 - i] *= curveGain(i / fo, curve);
    return c;
  });
  return { audio: { sampleRate: sr, channels }, inSec: fi / sr, outSec: fo / sr };
}

export interface Levels { peak: number; peakDb: number; rms: number; rmsDb: number; loudDb: number }

/**
 * Peak and RMS over all channels, and an approximate loudness: the RMS of 400 ms blocks, leaving out blocks
 * quieter than -70 dBFS and then blocks more than 10 dB under the average (like the gates of EBU R 128, but
 * with no frequency weighting, so it is only an estimate of LUFS).
 */
export function measure(a: Audio): Levels {
  const n = frameCount(a), nc = a.channels.length;
  let peak = 0, sum = 0;
  const block = Math.max(1, Math.round(a.sampleRate * 0.4));
  const blocks: number[] = [];
  for (let s = 0; s < n; s += block) {
    const e = Math.min(n, s + block);
    let bs = 0;
    for (let c = 0; c < nc; c++) {
      const ch = a.channels[c];
      for (let i = s; i < e; i++) { const v = ch[i]; bs += v * v; const m = v < 0 ? -v : v; if (m > peak) peak = m; }
    }
    sum += bs;
    blocks.push(bs / ((e - s) * nc));
  }
  const rms = n && nc ? Math.sqrt(sum / (n * nc)) : 0;
  const abs = blocks.filter((m) => m > 1e-7); // -70 dBFS
  let loud = -Infinity;
  if (abs.length) {
    const mean = abs.reduce((s, m) => s + m, 0) / abs.length;
    const rel = abs.filter((m) => m > mean * 0.1); // -10 dB
    const m2 = (rel.length ? rel : abs).reduce((s, m) => s + m, 0) / (rel.length || abs.length);
    loud = 10 * Math.log10(m2);
  }
  return { peak, peakDb: gainToDb(peak), rms, rmsDb: gainToDb(rms), loudDb: loud };
}

/** Multiplies every sample by `gain`; counts the samples that end up beyond full scale. */
export function applyGain(a: Audio, gain: number): { audio: Audio; clipped: number } {
  let clipped = 0;
  const channels = a.channels.map((src) => {
    const c = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) { const v = src[i] * gain; c[i] = v; if (v > 1 || v < -1) clipped++; }
    return c;
  });
  return { audio: { sampleRate: a.sampleRate, channels }, clipped };
}

/**
 * A look-ahead peak limiter: keeps every sample within `ceiling` (linear) by turning the gain down smoothly
 * just before loud peaks (5 ms ahead) and back up over `releaseSec`. Channels share one gain, so the stereo
 * image stays put. Works in place and returns how many samples needed limiting.
 */
export function* limit(a: Audio, ceiling: number, releaseSec = 0.08): Work<number> {
  const n = frameCount(a), nc = a.channels.length;
  if (!n) return 0;
  const look = Math.max(1, Math.round(a.sampleRate * 0.005));
  // Gain each sample needs on its own.
  const need = new Float32Array(n);
  let touched = 0;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let c = 0; c < nc; c++) { const v = a.channels[c][i]; const x = v < 0 ? -v : v; if (x > m) m = x; }
    need[i] = m > ceiling ? ceiling / m : 1;
    if (m > ceiling) touched++;
  }
  if (!touched) return 0;
  yield 0.2;
  // Minimum over the next `look` samples (a monotonic queue), then a moving average over `look` samples:
  // the average at a peak is never above what the peak needs.
  const minAhead = new Float32Array(n);
  const q = new Int32Array(n + look);
  let qh = 0, qt = 0;
  for (let i = n - 1; i >= 0; i--) {
    while (qt > qh && need[q[qt - 1]] >= need[i]) qt--;
    q[qt++] = i;
    while (q[qh] > i + look - 1) qh++;
    minAhead[i] = need[q[qh]];
  }
  yield 0.5;
  const rel = 1 - Math.exp(-1 / Math.max(1, releaseSec * a.sampleRate));
  let acc = 0, g = 1;
  for (let i = 0; i < n; i++) {
    acc += minAhead[i];
    if (i >= look) acc -= minAhead[i - look];
    const target = i >= look ? acc / look : (acc + (look - i - 1)) / look; // before the start: gain 1
    g = target < g ? target : g + (target - g) * rel;
    if (g > target) g = target;
    for (let c = 0; c < nc; c++) {
      let v = a.channels[c][i] * g;
      if (v > ceiling) v = ceiling; else if (v < -ceiling) v = -ceiling; // float rounding only
      a.channels[c][i] = v;
    }
    if ((i & 262143) === 262143) yield 0.5 + (0.5 * i) / n;
  }
  return touched;
}

/** The gain that brings the audio to a peak of `targetDb` dBFS, or to an approximate loudness of `targetDb`. */
export function normalizeGain(levels: Levels, mode: 'peak' | 'loudness', targetDb: number): number {
  const level = mode === 'peak' ? levels.peakDb : levels.loudDb;
  if (!Number.isFinite(level)) return 1;
  return dbToGain(targetDb - level);
}

// ---------- silence ----------

export interface SilenceResult { audio: Audio; removed: [number, number][]; removedSec: number }

/**
 * Removes stretches quieter than `thresholdDb` that last at least `minSec`, keeping `padSec` of quiet next to
 * the sound on each side. Joins are smoothed with 5 ms fades so they do not click. `removed` lists the cut
 * stretches in seconds of the original.
 */
export function removeSilence(a: Audio, thresholdDb: number, minSec: number, padSec: number): SilenceResult {
  const n = frameCount(a), sr = a.sampleRate, nc = a.channels.length;
  const win = Math.max(1, Math.round(sr * 0.01));
  const thr = dbToGain(thresholdDb);
  const wins = Math.ceil(n / win);
  const loud = new Uint8Array(wins);
  for (let w = 0; w < wins; w++) {
    const s = w * win, e = Math.min(n, s + win);
    let m = 0;
    for (let c = 0; c < nc && m <= thr; c++) {
      const ch = a.channels[c];
      for (let i = s; i < e; i++) { const v = ch[i] < 0 ? -ch[i] : ch[i]; if (v > m) { m = v; if (m > thr) break; } }
    }
    loud[w] = m > thr ? 1 : 0;
  }
  const minW = Math.max(1, Math.round((minSec * sr) / win));
  const pad = Math.round(padSec * sr);
  const cuts: [number, number][] = [];
  for (let w = 0; w < wins;) {
    if (loud[w]) { w++; continue; }
    let e = w;
    while (e < wins && !loud[e]) e++;
    if (e - w >= minW) {
      const start = w === 0 ? 0 : w * win + pad;
      const end = e >= wins ? n : e * win - pad;
      if (end - start > 0) cuts.push([start, Math.min(n, end)]);
    }
    w = e;
  }
  if (!cuts.length) return { audio: { sampleRate: sr, channels: a.channels.map((c) => c.slice()) }, removed: [], removedSec: 0 };
  // Keep the parts between the cuts.
  const keep: [number, number][] = [];
  let at = 0;
  for (const [s, e] of cuts) { if (s > at) keep.push([at, s]); at = e; }
  if (at < n) keep.push([at, n]);
  const total = keep.reduce((s, [x, y]) => s + y - x, 0);
  const fadeLen = Math.round(sr * 0.005);
  const channels = a.channels.map((src) => {
    const out = new Float32Array(total);
    let o = 0;
    keep.forEach(([s, e], k) => {
      out.set(src.subarray(s, e), o);
      const len = e - s, f = Math.min(fadeLen, Math.floor(len / 2));
      if (k > 0 || s > 0) for (let i = 0; i < f; i++) out[o + i] *= i / f;
      if (k < keep.length - 1 || e < n) for (let i = 0; i < f; i++) out[o + len - 1 - i] *= i / f;
      o += len;
    });
    return out;
  });
  const removedSamples = n - total;
  return { audio: { sampleRate: sr, channels }, removed: cuts.map(([s, e]) => [s / sr, e / sr]), removedSec: removedSamples / sr };
}

// ---------- channels ----------

export type ChannelMode = 'mix' | 'left' | 'right' | 'swap' | 'stereo';

export function mixToMono(a: Audio): Audio {
  const n = frameCount(a), nc = a.channels.length;
  if (nc === 1) return { sampleRate: a.sampleRate, channels: [a.channels[0].slice()] };
  const out = new Float32Array(n);
  for (const ch of a.channels) for (let i = 0; i < n; i++) out[i] += ch[i];
  for (let i = 0; i < n; i++) out[i] /= nc;
  return { sampleRate: a.sampleRate, channels: [out] };
}

/** Channel changes. Throws a RangeError with a plain message when the mode does not fit the audio. */
export function changeChannels(a: Audio, mode: ChannelMode): Audio {
  const nc = a.channels.length;
  const sr = a.sampleRate;
  if (mode === 'mix') return mixToMono(a);
  if (mode === 'stereo') {
    const mono = nc === 1 ? a.channels[0] : mixToMono(a).channels[0];
    return { sampleRate: sr, channels: [mono.slice(), mono.slice()] };
  }
  if (nc < 2) throw new RangeError('This file is already mono, so it has no left and right channels.');
  if (mode === 'left') return { sampleRate: sr, channels: [a.channels[0].slice()] };
  if (mode === 'right') return { sampleRate: sr, channels: [a.channels[1].slice()] };
  return { sampleRate: sr, channels: [a.channels[1].slice(), a.channels[0].slice(), ...a.channels.slice(2).map((c) => c.slice())] };
}

/** Gives the audio exactly `count` channels: mono is copied to each, extra channels are mixed in, missing ones copied. */
export function toChannelCount(a: Audio, count: number): Audio {
  const nc = a.channels.length;
  if (nc === count) return a;
  if (count === 1) return mixToMono(a);
  if (nc === 1) return { sampleRate: a.sampleRate, channels: Array.from({ length: count }, () => a.channels[0].slice()) };
  if (nc > count && count === 2) {
    // Fold extra channels into both sides equally.
    const n = frameCount(a);
    const l = a.channels[0].slice(), r = a.channels[1].slice();
    const extra = a.channels.slice(2);
    const k = 1 / (1 + extra.length / 2);
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (const ch of extra) e += ch[i];
      l[i] = (l[i] + e / 2) * k; r[i] = (r[i] + e / 2) * k;
    }
    return { sampleRate: a.sampleRate, channels: [l, r] };
  }
  return { sampleRate: a.sampleRate, channels: Array.from({ length: count }, (_, c) => a.channels[Math.min(c, nc - 1)].slice()) };
}

// ---------- joining ----------

/**
 * Joins clips that already share a sample rate and channel count, with `gapSec` of silence between them, or
 * overlapping by `crossSec` with an equal-power crossfade (shortened when a clip is too short).
 */
export function join(clips: Audio[], gapSec: number, crossSec: number): Audio {
  if (!clips.length) return { sampleRate: 44100, channels: [new Float32Array(0)] };
  const sr = clips[0].sampleRate, nc = clips[0].channels.length;
  const gap = Math.max(0, Math.round(gapSec * sr));
  // Each overlap is at most half of either neighbour.
  const overlaps = clips.slice(1).map((c, i) => Math.max(0, Math.min(Math.round(crossSec * sr), Math.floor(frameCount(clips[i]) / 2), Math.floor(frameCount(c) / 2))));
  let total = 0;
  clips.forEach((c, i) => { total += frameCount(c); if (i > 0) total += crossSec > 0 ? -overlaps[i - 1] : gap; });
  const channels = Array.from({ length: nc }, () => new Float32Array(Math.max(0, total)));
  let at = 0;
  clips.forEach((clip, i) => {
    const len = frameCount(clip);
    const ovIn = i > 0 && crossSec > 0 ? overlaps[i - 1] : 0;
    const ovOut = i < clips.length - 1 && crossSec > 0 ? overlaps[i] : 0;
    if (i > 0) at += crossSec > 0 ? -ovIn : gap;
    for (let c = 0; c < nc; c++) {
      const src = clip.channels[c], dst = channels[c];
      for (let j = 0; j < len; j++) {
        let g = 1;
        if (j < ovIn) g = Math.sin(((j + 0.5) / ovIn) * (Math.PI / 2));
        if (j >= len - ovOut) g *= Math.cos(((j - (len - ovOut) + 0.5) / ovOut) * (Math.PI / 2));
        dst[at + j] += src[j] * g;
      }
    }
    at += len;
  });
  return { sampleRate: sr, channels };
}

// ---------- waveform ----------

/** Min and max per bucket over all channels, for drawing a waveform. */
export function peaks(a: Audio, buckets: number): { min: Float32Array; max: Float32Array } {
  const n = frameCount(a);
  const b = Math.max(1, Math.min(buckets, n || 1));
  const min = new Float32Array(b), max = new Float32Array(b);
  for (let k = 0; k < b; k++) {
    const s = Math.floor((k * n) / b), e = Math.max(s + 1, Math.floor(((k + 1) * n) / b));
    let lo = 0, hi = 0;
    for (const ch of a.channels) {
      for (let i = s; i < e && i < n; i++) { const v = ch[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    min[k] = lo; max[k] = hi;
  }
  return { min, max };
}

/** "1:05.3" style time for labels. */
export function clockTime(sec: number, tenths = true): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const h = Math.floor(m / 60);
  const secText = tenths ? rest.toFixed(1).padStart(4, '0') : String(Math.floor(rest)).padStart(2, '0');
  // 59.96 rounds to "60.0": carry it into the minutes.
  if (tenths && secText === '60.0') return clockTime(Math.ceil(s), tenths);
  return h ? `${h}:${String(m % 60).padStart(2, '0')}:${secText}` : `${m}:${secText}`;
}

export const channelName = (n: number) => (n === 1 ? 'Mono' : n === 2 ? 'Stereo' : `${n} channels`);
