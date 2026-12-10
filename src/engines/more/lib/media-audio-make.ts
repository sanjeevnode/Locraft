// Sound maths for the media-audio-make batch: a WAV writer and reader, tone, noise, DTMF and sweep synthesis,
// note names, an FFT, waveform peaks, levels, colour maps and metronome timing. No browser APIs, so every part
// can be unit tested; the hands-on tools in src/components/custom/more/ use it.

// ---------- WAV ----------

/** An empty 16-bit PCM WAV of `frames` frames: the 44-byte header written, the samples still zero. */
export function wavShell(frames: number, ch: number, sampleRate: number): Uint8Array<ArrayBuffer> {
  const dataBytes = frames * ch * 2;
  const out = new Uint8Array(new ArrayBuffer(44 + dataBytes));
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); tag(8, 'WAVE');
  tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, dataBytes, true);
  return out;
}

/** Writes channels (values -1..1, clipped) into a WAV shell from frame `at`, interleaved. */
export function writePcm16(out: Uint8Array, at: number, channels: Float32Array[]) {
  const ch = Math.max(1, channels.length), frames = channels[0]?.length ?? 0;
  const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let p = 44 + at * ch * 2;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const s = channels[c]?.[i] ?? 0;
      v.setInt16(p, s >= 1 ? 32767 : s <= -1 ? -32768 : Math.round(s * 32767), true);
      p += 2;
    }
  }
}

/** 16-bit PCM WAV from one Float32Array per channel (values -1..1, clipped). */
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  const out = wavShell(channels[0]?.length ?? 0, Math.max(1, channels.length), sampleRate);
  writePcm16(out, 0, channels);
  return out;
}

export interface WavData { sampleRate: number; channels: Float32Array[]; bits: number; format: number }

/** Reads a PCM (8, 16, 24, 32-bit) or float WAV back into channels. Null when it is not one. */
export function decodeWav(bytes: Uint8Array): WavData | null {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fmt: { format: number; ch: number; rate: number; bits: number; align: number } | null = null;
  let p = 12;
  while (p + 8 <= bytes.length) {
    const id = ascii(bytes, p, 4), size = v.getUint32(p + 4, true), body = p + 8;
    if (id === 'fmt ' && size >= 16) {
      let format = v.getUint16(body, true);
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true);
      fmt = { format, ch: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), align: v.getUint16(body + 12, true), bits: v.getUint16(body + 14, true) };
    } else if (id === 'data' && fmt) {
      const len = Math.min(size, bytes.length - body);
      const frames = Math.floor(len / fmt.align);
      const chans = Array.from({ length: fmt.ch }, () => new Float32Array(frames));
      const bps = fmt.bits / 8;
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < fmt.ch; c++) {
          const at = body + i * fmt.align + c * bps;
          let s = 0;
          if (fmt.format === 3 && fmt.bits === 32) s = v.getFloat32(at, true);
          else if (fmt.format === 3 && fmt.bits === 64) s = v.getFloat64(at, true);
          else if (fmt.bits === 8) s = (bytes[at] - 128) / 128;
          else if (fmt.bits === 16) s = v.getInt16(at, true) / 32768;
          else if (fmt.bits === 24) s = (((bytes[at + 2] << 24) | (bytes[at + 1] << 16) | (bytes[at] << 8)) >> 8) / 8388608;
          else if (fmt.bits === 32) s = v.getInt32(at, true) / 2147483648;
          chans[c][i] = s;
        }
      }
      return { sampleRate: fmt.rate, channels: chans, bits: fmt.bits, format: fmt.format };
    }
    p = body + size + (size & 1);
  }
  return null;
}

export const ascii = (b: Uint8Array, at: number, n: number) => {
  let s = '';
  for (let i = 0; i < n && at + i < b.length; i++) s += String.fromCharCode(b[at + i]);
  return s;
};

/** The size of a 16-bit WAV of this length, in bytes. */
export const wavBytes = (seconds: number, sampleRate: number, channels: number) => 44 + Math.round(seconds * sampleRate) * channels * 2;

// ---------- notes ----------

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** Equal temperament, A4 = 440 Hz by default. MIDI 69 is A4. */
export const midiToFreq = (midi: number, a4 = 440) => a4 * 2 ** ((midi - 69) / 12);
export const freqToMidi = (freq: number, a4 = 440) => 69 + 12 * Math.log2(freq / a4);
export const noteName = (midi: number) => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

/** The nearest note to a frequency and how far off it is, in cents (-50..50). */
export function nearestNote(freq: number, a4 = 440): { name: string; midi: number; cents: number } | null {
  if (!(freq > 0) || !Number.isFinite(freq)) return null;
  const m = freqToMidi(freq, a4);
  const midi = Math.round(m);
  return { name: noteName(midi), midi, cents: Math.round((m - midi) * 100) };
}

/** Piano notes from A0 to C8, for a note picker. */
export const PIANO_NOTES: { midi: number; name: string; freq: number }[] = Array.from({ length: 88 }, (_, i) => {
  const midi = 21 + i;
  return { midi, name: noteName(midi), freq: midiToFreq(midi) };
});

// ---------- synthesis ----------

export type Wave = 'sine' | 'square' | 'sawtooth' | 'triangle';

/** PolyBLEP: smooths the jump of a square or saw wave so it does not alias. t is the phase (0..1), dt the step. */
function blep(t: number, dt: number): number {
  if (t < dt) { const x = t / dt; return x + x - x * x - 1; }
  if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; }
  return 0;
}

/** One sample of a wave at phase t (0..1), band-limited for square and saw. */
export function waveSample(wave: Wave, t: number, dt: number): number {
  switch (wave) {
    case 'sine': return Math.sin(2 * Math.PI * t);
    case 'sawtooth': return 2 * t - 1 - blep(t, dt);
    case 'square': {
      let s = t < 0.5 ? 1 : -1;
      s += blep(t, dt);
      s -= blep((t + 0.5) % 1, dt);
      return s;
    }
    case 'triangle': return t < 0.25 ? 4 * t : t < 0.75 ? 2 - 4 * t : 4 * t - 4;
  }
}

/** A short fade at both ends (in samples), so a tone starts and stops without a click. */
export function fadeEnds(x: Float32Array, n: number) {
  const f = Math.min(n, Math.floor(x.length / 2));
  for (let i = 0; i < f; i++) { const g = i / f; x[i] *= g; x[x.length - 1 - i] *= g; }
}

/** A steady tone. `gain` is 0..1. */
export function synthTone(o: { wave: Wave; freq: number; seconds: number; sampleRate: number; gain: number; fadeMs?: number }): Float32Array {
  const n = Math.max(0, Math.round(o.seconds * o.sampleRate));
  const out = new Float32Array(n);
  const dt = o.freq / o.sampleRate;
  let t = 0;
  for (let i = 0; i < n; i++) {
    out[i] = waveSample(o.wave, t, dt) * o.gain;
    t += dt;
    if (t >= 1) t -= Math.floor(t);
  }
  fadeEnds(out, Math.round(((o.fadeMs ?? 10) / 1000) * o.sampleRate));
  return out;
}

/**
 * A sweep from f0 to f1. Linear: the frequency changes by the same number of hertz each second. Log: by the same
 * ratio each second (every octave takes the same time). The phase is the integral of the frequency, so it is smooth.
 */
export function sweepFreqAt(t: number, f0: number, f1: number, seconds: number, mode: 'linear' | 'log'): number {
  const x = Math.min(1, Math.max(0, t / seconds));
  return mode === 'log' ? f0 * (f1 / f0) ** x : f0 + (f1 - f0) * x;
}
export function synthSweep(o: { f0: number; f1: number; seconds: number; mode: 'linear' | 'log'; sampleRate: number; gain: number }): Float32Array {
  const n = Math.max(0, Math.round(o.seconds * o.sampleRate));
  const out = new Float32Array(n);
  const T = o.seconds, k = o.f1 / o.f0, lnk = Math.log(k);
  for (let i = 0; i < n; i++) {
    const t = i / o.sampleRate;
    // Closed-form phase (in cycles), so there is no drift over long sweeps.
    const cycles = o.mode === 'log' && Math.abs(lnk) > 1e-9
      ? (o.f0 * T / lnk) * (k ** (t / T) - 1)
      : o.f0 * t + ((o.f1 - o.f0) * t * t) / (2 * T);
    out[i] = Math.sin(2 * Math.PI * (cycles - Math.floor(cycles))) * o.gain;
  }
  fadeEnds(out, Math.round(0.01 * o.sampleRate));
  return out;
}

/** A small, fast random number generator (mulberry32), seeded so tests can repeat a run. */
export function rng(seed = (Math.random() * 2 ** 32) >>> 0): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type NoiseColour = 'white' | 'pink' | 'brown';

/**
 * A noise source that keeps its filter state between calls, so a long file can be made in pieces. Each colour is
 * scaled to sound about as loud at the same volume. Pink uses Paul Kellet's filter (about -3 dB per octave);
 * brown is white noise through a leaky integrator (about -6 dB per octave).
 */
export function noiseSource(colour: NoiseColour, gain: number, random = rng()): (out: Float32Array) => void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  return (out) => {
    for (let i = 0; i < out.length; i++) {
      const w = random() * 2 - 1;
      let s: number;
      if (colour === 'white') s = w * 0.5;
      else if (colour === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        s = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        s = last * 3.5;
      }
      out[i] = Math.max(-1, Math.min(1, s)) * gain;
    }
  };
}

/** `n` samples of noise. */
export function synthNoise(colour: NoiseColour, n: number, gain: number, random = rng()): Float32Array {
  const out = new Float32Array(n);
  noiseSource(colour, gain, random)(out);
  return out;
}

/** Makes a buffer loop without a click: the last `fade` samples are blended into the first ones, then cut. */
export function loopable(x: Float32Array, fade: number): Float32Array<ArrayBuffer> {
  const f = Math.min(fade, Math.floor(x.length / 3));
  const out = new Float32Array(x.length - f);
  out.set(x.subarray(0, x.length - f));
  for (let i = 0; i < f; i++) {
    const g = i / f;
    out[i] = x[i] * g + x[x.length - f + i] * (1 - g);
  }
  return out;
}

// ---------- DTMF ----------

const ROWS = [697, 770, 852, 941];
const COLS = [1209, 1336, 1477, 1633];
export const DTMF_KEYS = ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'];

/** The two frequencies of a keypad key, or null. */
export function dtmfFreqs(key: string): [number, number] | null {
  const i = DTMF_KEYS.indexOf(key.toUpperCase());
  return i < 0 ? null : [ROWS[Math.floor(i / 4)], COLS[i % 4]];
}

export type DtmfStep = { key: string; pause?: false } | { key: ','; pause: true };

/** Reads a dialling string. Digits, * # and A–D are tones; a comma is a pause; spaces, dashes, dots and brackets are skipped. */
export function parseDtmf(text: string): { steps: DtmfStep[]; bad: string[] } {
  const steps: DtmfStep[] = [];
  const bad: string[] = [];
  for (const ch of text) {
    if (/[\s\-().+/]/.test(ch)) continue;
    if (ch === ',') { steps.push({ key: ',', pause: true }); continue; }
    if (dtmfFreqs(ch)) steps.push({ key: ch.toUpperCase() });
    else if (!bad.includes(ch)) bad.push(ch);
  }
  return { steps, bad };
}

/** A dialled sequence: each tone `toneMs` long, `gapMs` of silence between, a comma pauses for `pauseMs`. */
export function synthDtmf(steps: DtmfStep[], o: { toneMs: number; gapMs: number; pauseMs?: number; sampleRate: number; gain: number }): Float32Array {
  const sr = o.sampleRate;
  const tone = Math.round((o.toneMs / 1000) * sr), gap = Math.round((o.gapMs / 1000) * sr), pause = Math.round(((o.pauseMs ?? 1000) / 1000) * sr);
  let total = 0;
  steps.forEach((s, i) => { total += s.pause ? pause : tone; if (i < steps.length - 1) total += gap; });
  const out = new Float32Array(total);
  let at = 0;
  const fade = Math.round(0.004 * sr);
  steps.forEach((s, i) => {
    if (s.pause) at += pause;
    else {
      const [lo, hi] = dtmfFreqs(s.key)!;
      for (let j = 0; j < tone; j++) {
        const t = j / sr;
        out[at + j] = (Math.sin(2 * Math.PI * lo * t) + Math.sin(2 * Math.PI * hi * t)) * 0.5 * o.gain;
      }
      fadeEnds(out.subarray(at, at + tone), fade);
      at += tone;
    }
    if (i < steps.length - 1) at += gap;
  });
  return out;
}

/** Goertzel: the power of one frequency in a block, used by the tests to check DTMF tones. */
export function goertzel(x: Float32Array, freq: number, sampleRate: number): number {
  const w = (2 * Math.PI * freq) / sampleRate, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { const s = x[i] + c * s1 - s2; s2 = s1; s1 = s; }
  return (s1 * s1 + s2 * s2 - c * s1 * s2) / (x.length * x.length);
}

// ---------- FFT ----------

/** In-place radix-2 FFT. re and im have the same power-of-two length. */
export function fft(re: Float32Array | Float64Array, im: Float32Array | Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

export const hann = (n: number) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));

/**
 * The spectrum of `n` samples of x from `start` (zero outside the signal), Hann windowed, as dB (0 dB = a full-scale
 * sine). Returns n/2 + 1 bins; bin k is k × rate / n hertz.
 */
export class Spectrum {
  readonly n: number;
  private win: Float32Array;
  private re: Float64Array;
  private im: Float64Array;
  private gain: number;
  constructor(n: number) {
    this.n = n;
    this.win = hann(n);
    this.re = new Float64Array(n);
    this.im = new Float64Array(n);
    // A full-scale sine has |X| = sum(win) / 2 at its bin.
    this.gain = 2 / this.win.reduce((a, b) => a + b, 0);
  }
  /** Power in dB per bin into `out` (length n/2 + 1). */
  db(x: Float32Array, start: number, out: Float32Array) {
    const { n, win, re, im } = this;
    for (let i = 0; i < n; i++) { const j = start + i; re[i] = j >= 0 && j < x.length ? x[j] * win[i] : 0; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= n / 2; k++) {
      const mag = Math.hypot(re[k], im[k]) * this.gain;
      out[k] = 20 * Math.log10(mag + 1e-12);
    }
  }
}

/** The strongest bin between lo and hi hertz, refined between bins with a parabola. */
export function peakFreq(db: Float32Array, n: number, sampleRate: number, lo = 50, hi = 4000): { freq: number; db: number } {
  const k0 = Math.max(1, Math.floor((lo * n) / sampleRate)), k1 = Math.min(db.length - 2, Math.ceil((hi * n) / sampleRate));
  let best = k0;
  for (let k = k0; k <= k1; k++) if (db[k] > db[best]) best = k;
  const a = db[best - 1], b = db[best], c = db[best + 1];
  const d = a - 2 * b + c;
  const shift = d < 0 ? (0.5 * (a - c)) / d : 0;
  return { freq: ((best + shift) * sampleRate) / n, db: b };
}

// ---------- waveform ----------

export const SUMMARY_BLOCK = 256;
export interface Summary { block: number; min: Float32Array; max: Float32Array; length: number }

/** An empty summary for `length` samples; fill it with fillSummary (in pieces, for long files). */
export function createSummary(length: number, block = SUMMARY_BLOCK): Summary {
  const n = Math.ceil(length / block);
  return { block, min: new Float32Array(n), max: new Float32Array(n), length };
}
/** Fills blocks b0..b1 (not including b1) of a summary: min and max across all channels. */
export function fillSummary(s: Summary, channels: Float32Array[], b0: number, b1: number) {
  for (let b = b0; b < Math.min(b1, s.min.length); b++) {
    let lo = Infinity, hi = -Infinity;
    const end = Math.min(s.length, (b + 1) * s.block);
    for (const ch of channels) for (let i = b * s.block; i < end; i++) { const v = ch[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    s.min[b] = lo === Infinity ? 0 : lo; s.max[b] = hi === -Infinity ? 0 : hi;
  }
}
/** Min and max of every block of samples across all channels, so a long file draws quickly when zoomed out. */
export function summarise(channels: Float32Array[], block = SUMMARY_BLOCK): Summary {
  const s = createSummary(channels[0]?.length ?? 0, block);
  fillSummary(s, channels, 0, s.min.length);
  return s;
}

/** Min and max for each of `columns` pixel columns between sample `start` and `end`. */
export function peaks(channels: Float32Array[], summary: Summary, start: number, end: number, columns: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(columns), max = new Float32Array(columns);
  const span = (end - start) / Math.max(1, columns);
  for (let x = 0; x < columns; x++) {
    const a = Math.max(0, Math.floor(start + x * span)), b = Math.min(summary.length, Math.max(a + 1, Math.floor(start + (x + 1) * span)));
    let lo = Infinity, hi = -Infinity;
    if (a >= summary.length) { min[x] = 0; max[x] = 0; continue; }
    if (b - a >= summary.block * 2) {
      // Whole blocks from the summary, raw samples at the two ragged ends.
      const ba = Math.ceil(a / summary.block), bb = Math.floor(b / summary.block);
      for (let k = ba; k < bb; k++) { if (summary.min[k] < lo) lo = summary.min[k]; if (summary.max[k] > hi) hi = summary.max[k]; }
      for (const ch of channels) {
        for (let i = a; i < ba * summary.block; i++) { const s = ch[i]; if (s < lo) lo = s; if (s > hi) hi = s; }
        for (let i = bb * summary.block; i < b; i++) { const s = ch[i]; if (s < lo) lo = s; if (s > hi) hi = s; }
      }
    } else {
      for (const ch of channels) for (let i = a; i < b; i++) { const s = ch[i]; if (s < lo) lo = s; if (s > hi) hi = s; }
    }
    min[x] = lo === Infinity ? 0 : lo; max[x] = hi === -Infinity ? 0 : hi;
  }
  return { min, max };
}

/** A waveform as an SVG image: one filled shape from the max line along the top and the min line back. */
export function waveformSvg(min: Float32Array, max: Float32Array, o: { width: number; height: number; wave: string; background: string | null; scale?: number }): string {
  const w = o.width, h = o.height, mid = h / 2, amp = (h / 2) * (o.scale ?? 0.95), cols = min.length;
  const step = w / Math.max(1, cols);
  const r = (n: number) => Math.round(n * 100) / 100;
  const top: string[] = [], bottom: string[] = [];
  for (let x = 0; x < cols; x++) {
    const px = r(x * step + step / 2);
    // At least half a pixel each way, so silence still draws a thin line.
    top.push(`${px},${r(mid - Math.max(0.5, max[x] * amp))}`);
    bottom.push(`${px},${r(mid - Math.min(-0.5, min[x] * amp))}`);
  }
  const d = cols ? `M${top.join('L')}L${bottom.reverse().join('L')}Z` : '';
  const bg = o.background ? `<rect width="${w}" height="${h}" fill="${o.background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}<path d="${d}" fill="${o.wave}"/></svg>`;
}

// ---------- levels ----------

export interface Levels { peak: number; rms: number; clipped: number; dc: number }
/** Running totals for levels(), so a long channel can be measured in pieces. */
export interface LevelSum { peak: number; sq: number; sum: number; clipped: number; n: number }
export const newLevelSum = (): LevelSum => ({ peak: 0, sq: 0, sum: 0, clipped: 0, n: 0 });
/**
 * Samples at or past this are counted as clipped: the largest 16-bit value, 32767 / 32768. Some browsers decode
 * 16-bit sound by dividing by 32768, so a full-scale positive sample reads 0.999969 rather than 1.
 */
export const CLIP = 32767 / 32768;
export function addLevels(acc: LevelSum, x: Float32Array, from = 0, to = x.length) {
  let { peak, sq, sum, clipped } = acc;
  for (let i = from; i < to; i++) {
    const s = x[i], a = s < 0 ? -s : s;
    if (a > peak) peak = a;
    if (a >= CLIP) clipped++;
    sq += s * s; sum += s;
  }
  acc.peak = peak; acc.sq = sq; acc.sum = sum; acc.clipped = clipped; acc.n += Math.max(0, to - from);
}
export const finishLevels = (acc: LevelSum): Levels => ({ peak: acc.peak, rms: Math.sqrt(acc.sq / Math.max(1, acc.n)), clipped: acc.clipped, dc: acc.sum / Math.max(1, acc.n) });

/** Peak and RMS (linear, 0..1), samples at or past full scale, and the DC offset, of one channel. */
export function levels(x: Float32Array, from = 0, to = x.length): Levels {
  const acc = newLevelSum();
  addLevels(acc, x, from, to);
  return finishLevels(acc);
}

export const toDb = (linear: number) => (linear > 0 ? 20 * Math.log10(linear) : -Infinity);
export const dbText = (linear: number) => (linear > 0 ? `${toDb(linear).toFixed(1)} dBFS` : 'Silent');

// ---------- colour maps ----------

export type ColourMap = 'ember' | 'ocean' | 'grey' | 'fire';
const MAPS: Record<ColourMap, [number, number, number][]> = {
  // Black through purple and red to pale yellow.
  ember: [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]],
  // Deep blue through teal to yellow-green.
  ocean: [[68, 1, 84], [70, 50, 127], [54, 92, 141], [39, 127, 142], [31, 161, 135], [74, 194, 109], [159, 218, 58], [253, 231, 37]],
  grey: [[0, 0, 0], [255, 255, 255]],
  fire: [[0, 0, 0], [128, 0, 0], [230, 50, 0], [255, 160, 0], [255, 255, 160]],
};
export const COLOUR_MAPS: [ColourMap, string][] = [['ember', 'Ember'], ['ocean', 'Ocean'], ['fire', 'Fire'], ['grey', 'Grey']];

/** A 256-entry RGB table for a colour map. */
export function colourTable(map: ColourMap): Uint8Array {
  const stops = MAPS[map];
  const t = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(x)), f = x - k;
    for (let c = 0; c < 3; c++) t[i * 3 + c] = Math.round(stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f);
  }
  return t;
}

/** The pixel row (0 = top) for a frequency on a linear or log axis from `lo` to `hi` hertz. */
export function freqToY(freq: number, height: number, lo: number, hi: number, log: boolean): number {
  const x = log ? Math.log(Math.max(freq, lo) / lo) / Math.log(hi / lo) : (freq - lo) / (hi - lo);
  return (1 - x) * height;
}
export function yToFreq(y: number, height: number, lo: number, hi: number, log: boolean): number {
  const x = 1 - y / height;
  return log ? lo * (hi / lo) ** x : lo + (hi - lo) * x;
}

// ---------- metronome ----------

/** Beats per minute from tap times (ms), using up to the last eight taps. Null until there are two. */
export function tapTempo(taps: number[]): number | null {
  const recent = taps.slice(-8);
  if (recent.length < 2) return null;
  const gaps = recent.slice(1).map((t, i) => t - recent[i]);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  return avg > 0 ? 60000 / avg : null;
}

/** Seconds between clicks: one beat split into `sub` parts. For x/8 metres the beat is an eighth note. */
export const clickGap = (bpm: number, sub: number) => 60 / bpm / Math.max(1, sub);

export type ClickKind = 'accent' | 'group' | 'beat' | 'sub';
/**
 * What a click is: the first beat of the bar, the start of a group of beats (6/8 is two groups of three, so beat 3
 * starts a group), another beat, or a subdivision between beats. `beat` counts from 0 since the start.
 */
export function clickKind(beat: number, part: number, beatsPerBar: number, groups: number[] = []): ClickKind {
  if (part !== 0) return 'sub';
  const b = beat % beatsPerBar;
  if (b === 0) return 'accent';
  return groups.includes(b) ? 'group' : 'beat';
}

/** Time signatures: beats per bar, and where groups start (compound and odd metres). */
export const METRES: Record<string, { beats: number; groups: number[] }> = {
  '1/4': { beats: 1, groups: [] }, '2/4': { beats: 2, groups: [] }, '3/4': { beats: 3, groups: [] }, '4/4': { beats: 4, groups: [2] },
  '5/4': { beats: 5, groups: [3] }, '6/4': { beats: 6, groups: [3] }, '6/8': { beats: 6, groups: [3] }, '7/8': { beats: 7, groups: [2, 4] },
  '9/8': { beats: 9, groups: [3, 6] }, '12/8': { beats: 12, groups: [3, 6, 9] },
};

/** Common tempo names for a BPM. */
export function tempoName(bpm: number): string {
  const names: [number, string][] = [[40, 'Grave'], [60, 'Largo'], [66, 'Larghetto'], [76, 'Adagio'], [108, 'Andante'], [120, 'Moderato'], [156, 'Allegro'], [176, 'Vivace'], [200, 'Presto']];
  for (const [max, name] of names) if (bpm < max) return name;
  return 'Prestissimo';
}

// ---------- small formatting ----------

/** 3:07, 1:02:03, or 4.2 s for short clips. */
export function clockText(seconds: number, tenths = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export const hz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 1 : 2).replace(/\.?0+$/, '')} kHz` : `${f >= 100 ? Math.round(f) : Math.round(f * 10) / 10} Hz`);

/** Volume slider (0–100) to gain: squared, so the slider feels even to the ear. */
export const gainOf = (volume: number) => (Math.max(0, Math.min(100, volume)) / 100) ** 2;

// ---------- spectrogram layout ----------

/**
 * For each pixel row (0 = top) of a spectrogram `rows` tall, the span of FFT bins it covers, as two numbers:
 * first and last bin (fractional). Rows narrower than a bin are read between bins.
 */
export function rowBins(rows: number, n: number, rate: number, lo: number, hi: number, log: boolean): Float32Array {
  const out = new Float32Array(rows * 2), perHz = n / rate;
  for (let r = 0; r < rows; r++) {
    const fTop = yToFreq(r, rows, lo, hi, log), fBottom = yToFreq(r + 1, rows, lo, hi, log);
    out[r * 2] = Math.max(0, fBottom * perHz);
    out[r * 2 + 1] = Math.min(n / 2, fTop * perHz);
  }
  return out;
}

/** The value of one row from a spectrum in dB: the loudest bin it covers, or between two bins for narrow rows. */
export function rowValue(db: Float32Array, k0: number, k1: number): number {
  if (k1 - k0 < 1) {
    const k = (k0 + k1) / 2, i = Math.min(db.length - 2, Math.floor(k)), f = k - i;
    return db[i] * (1 - f) + db[i + 1] * f;
  }
  let best = -Infinity;
  for (let i = Math.floor(k0); i <= Math.min(db.length - 1, Math.ceil(k1)); i++) if (db[i] > best) best = db[i];
  return best;
}

/** Round frequencies to label on a spectrogram's axis. */
export function freqTicks(lo: number, hi: number, log: boolean): number[] {
  if (log) return [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter((f) => f >= lo && f <= hi);
  const step = [100, 200, 500, 1000, 2000, 5000].find((s) => (hi - lo) / s <= 8) ?? 10000;
  const out: number[] = [];
  for (let f = Math.ceil(lo / step) * step; f <= hi; f += step) out.push(f);
  return out;
}

/** Round times to label along a time axis, at most about `max` of them. */
export function timeTicks(duration: number, max = 8): number[] {
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => duration / s <= max) ?? 7200;
  const out: number[] = [];
  for (let t = 0; t <= duration + 1e-9; t += step) out.push(Math.round(t * 1000) / 1000);
  return out;
}
