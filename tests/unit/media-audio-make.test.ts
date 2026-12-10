// Batch media-audio-make: the WAV writer read back, synthesis checked by frequency, the FFT against known spectra,
// waveform peaks against brute force, levels, metronome timing, and the header reader on files built byte by byte.
import { describe, expect, it } from 'vitest';
import {
  CLIP, METRES, Spectrum, clickGap, clickKind, clockText, colourTable, createSummary, dbText, decodeWav, dtmfFreqs, encodeWav, fft, fillSummary,
  freqTicks, freqToMidi, freqToY, gainOf, goertzel, hz, levels, loopable, midiToFreq, nearestNote, noiseSource, noteName, parseDtmf, peakFreq,
  peaks, rng, rowBins, rowValue, summarise, sweepFreqAt, synthDtmf, synthNoise, synthSweep, synthTone, tapTempo, tempoName, timeTicks, toDb,
  wavBytes, wavShell, waveformSvg, writePcm16, yToFreq,
} from '@/engines/more/lib/media-audio-make';
import { inspectAudio, mpegFrame, readId3v1, readId3v2 } from '@/engines/more/lib/media-audio-make-tags';

const SR = 44100;
const sine = (f: number, n: number, a = 1, sr = SR) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / sr));
/** Zero crossings (upwards) per second in a stretch: a plain frequency estimate. */
function crossings(x: Float32Array, from: number, to: number, sr = SR): number {
  let n = 0;
  for (let i = from + 1; i < to; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return n / ((to - from) / sr);
}
const bytes = (...parts: (number[] | Uint8Array | string)[]) => {
  const arrs = parts.map((p) => (typeof p === 'string' ? Uint8Array.from(Buffer.from(p, 'latin1')) : p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrs.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u32le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const u16be = (n: number) => [(n >> 8) & 255, n & 255];
const u16le = (n: number) => [n & 255, (n >> 8) & 255];
const syncsafe = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const tagOf = (info: ReturnType<typeof inspectAudio>, label: string) => info.tags.find((t) => t.label === label)?.value;

describe('WAV', () => {
  it('writes a valid 16-bit header and reads the samples back', () => {
    const l = Float32Array.from([0, 0.5, -0.5, 1, -1, 2]), r = Float32Array.from([0.25, -0.25, 0, 0, 0, -2]);
    const wav = encodeWav([l, r], 48000);
    expect(wav.length).toBe(44 + 6 * 2 * 2);
    expect(Buffer.from(wav.subarray(0, 4)).toString('latin1')).toBe('RIFF');
    const v = new DataView(wav.buffer);
    expect(v.getUint32(4, true)).toBe(wav.length - 8);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint32(28, true)).toBe(48000 * 4);
    expect(v.getUint16(34, true)).toBe(16);
    const back = decodeWav(wav)!;
    expect(back.sampleRate).toBe(48000);
    expect(back.channels).toHaveLength(2);
    expect(back.channels[0][1]).toBeCloseTo(0.5, 3);
    expect(back.channels[1][1]).toBeCloseTo(-0.25, 3);
    // Out-of-range values are clipped, not wrapped.
    expect(back.channels[0][5]).toBeCloseTo(1, 3);
    expect(back.channels[1][5]).toBe(-1);
  });
  it('builds a long file in pieces exactly as in one go, and sizes it', () => {
    const x = sine(440, 10000, 0.8);
    const whole = encodeWav([x], SR);
    const pieces = wavShell(10000, 1, SR);
    writePcm16(pieces, 0, [x.subarray(0, 4000)]);
    writePcm16(pieces, 4000, [x.subarray(4000)]);
    expect(Buffer.compare(Buffer.from(whole), Buffer.from(pieces))).toBe(0);
    expect(wavBytes(60, 44100, 2)).toBe(44 + 60 * 44100 * 4);
    expect(encodeWav([], SR).length).toBe(44);
    expect(decodeWav(new Uint8Array(10))).toBeNull();
  });
});

describe('notes', () => {
  it('uses A4 = 440 Hz equal temperament', () => {
    expect(midiToFreq(69)).toBe(440);
    expect(midiToFreq(60)).toBeCloseTo(261.626, 3);
    expect(midiToFreq(21)).toBeCloseTo(27.5, 6);
    expect(freqToMidi(880)).toBeCloseTo(81, 9);
    expect([noteName(60), noteName(61), noteName(21), noteName(108)]).toEqual(['C4', 'C♯4', 'A0', 'C8']);
    expect(nearestNote(440)).toEqual({ name: 'A4', midi: 69, cents: 0 });
    expect(nearestNote(445)!.cents).toBe(20);
    expect(nearestNote(0)).toBeNull();
    expect(nearestNote(NaN)).toBeNull();
  });
});

describe('synthesis', () => {
  it('makes tones at the asked frequency, length and level, with soft ends', () => {
    for (const wave of ['sine', 'square', 'sawtooth', 'triangle'] as const) {
      const x = synthTone({ wave, freq: 1000, seconds: 1, sampleRate: SR, gain: 0.5 });
      expect(x.length).toBe(SR);
      expect(crossings(x, 4410, 39690)).toBeGreaterThan(995);
      expect(crossings(x, 4410, 39690)).toBeLessThan(1005);
      expect(Math.abs(x[0])).toBeLessThan(0.01);
      expect(levels(x).peak).toBeLessThanOrEqual(0.5 * 1.15);
    }
    const s = synthTone({ wave: 'sine', freq: 440, seconds: 0.5, sampleRate: SR, gain: 1 });
    expect(levels(s, 2000, 20000).rms).toBeCloseTo(Math.SQRT1_2, 2);
    expect(synthTone({ wave: 'sine', freq: 440, seconds: 0, sampleRate: SR, gain: 1 }).length).toBe(0);
  });
  it('keeps square and saw waves band-limited (little energy far above Nyquist folding)', () => {
    // A 5 kHz square wave has odd harmonics at 15 and 25 kHz; 25 kHz folds back to 19.1 kHz when aliased.
    const sq = synthTone({ wave: 'square', freq: 5000, seconds: 0.2, sampleRate: SR, gain: 1 });
    const alias = goertzel(sq.subarray(2000, 6000), 19100, SR), fundamental = goertzel(sq.subarray(2000, 6000), 5000, SR);
    expect(alias / fundamental).toBeLessThan(0.05);
  });
  it('sweeps from the start to the end frequency, linear or log', () => {
    expect(sweepFreqAt(0, 100, 1000, 10, 'log')).toBe(100);
    expect(sweepFreqAt(5, 100, 1000, 10, 'log')).toBeCloseTo(316.23, 1);
    expect(sweepFreqAt(5, 100, 1000, 10, 'linear')).toBe(550);
    expect(sweepFreqAt(20, 100, 1000, 10, 'linear')).toBe(1000);
    for (const mode of ['log', 'linear'] as const) {
      const x = synthSweep({ f0: 200, f1: 2000, seconds: 4, mode, sampleRate: SR, gain: 0.8 });
      expect(x.length).toBe(4 * SR);
      const mid = sweepFreqAt(2, 200, 2000, 4, mode);
      expect(crossings(x, 2 * SR - 2205, 2 * SR + 2205) / mid).toBeGreaterThan(0.97);
      expect(crossings(x, 2 * SR - 2205, 2 * SR + 2205) / mid).toBeLessThan(1.03);
      expect(crossings(x, 4 * SR - 4410, 4 * SR) / 2000).toBeGreaterThan(0.93);
    }
  });
  it('makes noise of three colours with the right tilt', () => {
    const n = 1 << 17;
    const tilt = (colour: 'white' | 'pink' | 'brown') => {
      const x = synthNoise(colour, n, 1, rng(7));
      const spec = new Spectrum(4096), out = new Float32Array(2049), sum = new Float64Array(2049);
      for (let s = 0; s + 4096 <= n; s += 4096) { spec.db(x, s, out); for (let k = 0; k < out.length; k++) sum[k] += 10 ** (out[k] / 10); }
      const band = (lo: number, hi: number) => { let p = 0; for (let k = Math.round((lo * 4096) / SR); k < Math.round((hi * 4096) / SR); k++) p += sum[k]; return 10 * Math.log10(p); };
      // Power per octave: 200–400 Hz against 6.4–12.8 kHz (five octaves apart).
      return band(200, 400) - band(6400, 12800);
    };
    // Power per octave rises 3 dB an octave for white noise, stays flat for pink and falls 3 dB an octave for brown.
    expect(tilt('white')).toBeLessThan(-12);
    expect(Math.abs(tilt('pink'))).toBeLessThan(4); // about equal per octave
    expect(tilt('brown')).toBeGreaterThan(10);
    for (const c of ['white', 'pink', 'brown'] as const) {
      const l = levels(synthNoise(c, n, 1, rng(3)));
      expect(l.peak).toBeLessThanOrEqual(1);
      expect(l.rms).toBeGreaterThan(0.05);
      expect(Math.abs(l.dc)).toBeLessThan(0.05);
    }
  });
  it('continues noise across pieces and loops without a jump', () => {
    const a = new Float32Array(1000), b = new Float32Array(1000);
    const one = noiseSource('brown', 1, rng(5));
    one(a); one(b);
    const whole = synthNoise('brown', 2000, 1, rng(5));
    expect(Array.from(whole.subarray(1000))).toEqual(Array.from(b));
    const x = synthNoise('brown', 48000, 1, rng(9));
    const loop = loopable(x, 4800);
    expect(loop.length).toBe(43200);
    // The end of the loop runs straight into its start: the last sample and the first are neighbours in x.
    expect(Math.abs(loop[loop.length - 1] - loop[0])).toBeLessThan(0.05);
  });
  it('turns the volume slider into gain on a curve', () => {
    expect([gainOf(0), gainOf(50), gainOf(100), gainOf(150)]).toEqual([0, 0.25, 1, 1]);
  });
});

describe('DTMF', () => {
  it('knows the keypad frequencies', () => {
    expect(dtmfFreqs('1')).toEqual([697, 1209]);
    expect(dtmfFreqs('5')).toEqual([770, 1336]);
    expect(dtmfFreqs('#')).toEqual([941, 1477]);
    expect(dtmfFreqs('d')).toEqual([941, 1633]);
    expect(dtmfFreqs('x')).toBeNull();
  });
  it('reads a dialling string and reports what it skipped', () => {
    const { steps, bad } = parseDtmf('+1 (555) 01-23,#x?x');
    expect(steps.map((s) => s.key).join('')).toBe('155501 23,#'.replace(' ', ''));
    expect(bad).toEqual(['x', '?']);
    expect(parseDtmf('')).toEqual({ steps: [], bad: [] });
  });
  it('makes each tone from its two frequencies, with gaps and pauses', () => {
    const { steps } = parseDtmf('5,9');
    const x = synthDtmf(steps, { toneMs: 100, gapMs: 50, pauseMs: 200, sampleRate: 8000, gain: 1 });
    expect(x.length).toBe(800 + 400 + 1600 + 400 + 800);
    const first = x.subarray(100, 700);
    expect(goertzel(first, 770, 8000)).toBeGreaterThan(50 * goertzel(first, 697, 8000));
    expect(goertzel(first, 1336, 8000)).toBeGreaterThan(50 * goertzel(first, 1477, 8000));
    const last = x.subarray(x.length - 700, x.length - 100);
    expect(goertzel(last, 852, 8000)).toBeGreaterThan(50 * goertzel(last, 770, 8000));
    expect(goertzel(last, 1477, 8000)).toBeGreaterThan(50 * goertzel(last, 1336, 8000));
    expect(levels(x, 800, 1200).peak).toBe(0); // the gap is silent
    expect(levels(x).peak).toBeLessThanOrEqual(1);
  });
});

describe('FFT and spectrum', () => {
  it('matches a direct DFT', () => {
    const n = 16, re = new Float64Array(n), im = new Float64Array(n);
    const x = Array.from({ length: n }, (_, i) => Math.sin(i) + 0.3 * Math.cos(3 * i));
    x.forEach((v, i) => { re[i] = v; });
    fft(re, im);
    for (let k = 0; k < n; k++) {
      let r = 0, j = 0;
      for (let t = 0; t < n; t++) { r += x[t] * Math.cos((-2 * Math.PI * k * t) / n); j += x[t] * Math.sin((-2 * Math.PI * k * t) / n); }
      expect(re[k]).toBeCloseTo(r, 9);
      expect(im[k]).toBeCloseTo(j, 9);
    }
  });
  it('reads a full-scale sine as about 0 dB at its frequency, and finds its pitch', () => {
    const n = 4096, spec = new Spectrum(n), out = new Float32Array(n / 2 + 1);
    const k = 100, f = (k * SR) / n;
    spec.db(sine(f, n), 0, out);
    expect(out[k]).toBeCloseTo(0, 1);
    expect(out[k + 20]).toBeLessThan(-60);
    spec.db(sine(1000, n, 0.1), 0, out);
    const p = peakFreq(out, n, SR, 50, 4000);
    expect(Math.abs(p.freq - 1000)).toBeLessThan(1.5);
    expect(p.db).toBeGreaterThan(-22);
    expect(p.db).toBeLessThan(-19);
    // Silence and samples outside the signal read as very quiet, not NaN.
    spec.db(new Float32Array(10), -5000, out);
    expect(out.every((v) => Number.isFinite(v) && v < -200)).toBe(true);
  });
  it('maps spectrogram rows to bins on linear and log axes', () => {
    expect(freqToY(1000, 100, 0, 1000, false)).toBe(0);
    expect(freqToY(0, 100, 0, 1000, false)).toBe(100);
    expect(freqToY(200, 100, 20, 2000, true)).toBeCloseTo(50, 6);
    expect(yToFreq(freqToY(345, 400, 20, 20000, true), 400, 20, 20000, true)).toBeCloseTo(345, 6);
    const map = rowBins(4, 1024, 1024, 0, 512, false);
    // Row 0 is the top quarter: 384–512 Hz, which is bins 384–512 here (1 Hz per bin).
    expect(Array.from(map.subarray(0, 2))).toEqual([384, 512]);
    expect(Array.from(map.subarray(6, 8))).toEqual([0, 128]);
    const db = Float32Array.from([-80, -10, -60, -40]);
    expect(rowValue(db, 0, 3)).toBe(-10);
    expect(rowValue(db, 1.25, 1.75)).toBeCloseTo(-35, 6);
    expect(freqTicks(20, 20000, true)).toEqual([20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]);
    expect(freqTicks(0, 8000, false)).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000]);
    expect(timeTicks(10)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(timeTicks(600)).toEqual([0, 120, 240, 360, 480, 600]);
  });
  it('makes colour tables that run from dark to light', () => {
    for (const m of ['ember', 'ocean', 'grey', 'fire'] as const) {
      const t = colourTable(m);
      expect(t.length).toBe(768);
      const lum = (i: number) => t[i * 3] * 0.3 + t[i * 3 + 1] * 0.59 + t[i * 3 + 2] * 0.11;
      expect(lum(255)).toBeGreaterThan(lum(0) + 150);
    }
    expect(Array.from(colourTable('grey').subarray(0, 3))).toEqual([0, 0, 0]);
  });
});

describe('waveform and levels', () => {
  it('summarises and finds peaks exactly as a brute-force scan', () => {
    const a = sine(3, 100000, 0.9), b = sine(7, 100000, 0.5);
    b[54321] = -0.99;
    const s = summarise([a, b]);
    const pieces = createSummary(100000);
    fillSummary(pieces, [a, b], 0, 200);
    fillSummary(pieces, [a, b], 200, pieces.min.length);
    expect(Array.from(pieces.min)).toEqual(Array.from(s.min));
    for (const [start, end, cols] of [[0, 100000, 300], [1234, 5678, 50], [50000, 50100, 400]] as const) {
      const p = peaks([a, b], s, start, end, cols);
      for (let x = 0; x < cols; x += 7) {
        const span = (end - start) / cols;
        const from = Math.floor(start + x * span), to = Math.max(from + 1, Math.floor(start + (x + 1) * span));
        let lo = Infinity, hi = -Infinity;
        for (const ch of [a, b]) for (let i = from; i < to; i++) { lo = Math.min(lo, ch[i]); hi = Math.max(hi, ch[i]); }
        expect(p.min[x]).toBe(lo);
        expect(p.max[x]).toBe(hi);
      }
    }
    const whole = peaks([a, b], s, 0, 100000, 100);
    expect(Math.min(...whole.min)).toBeCloseTo(-0.99, 5);
    // Past the end there is nothing to draw.
    expect(Array.from(peaks([a], summarise([a]), 200000, 300000, 3).max)).toEqual([0, 0, 0]);
  });
  it('writes the waveform as an SVG', () => {
    const svg = waveformSvg(Float32Array.from([-0.5, -1]), Float32Array.from([0.5, 1]), { width: 200, height: 100, wave: '#112233', background: '#ffffff' });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="200" height="100"/);
    expect(svg).toContain('fill="#112233"');
    expect(svg).toContain('<rect width="200" height="100" fill="#ffffff"/>');
    expect(svg).toContain('M50,26.25L150,2.5L150,97.5L50,73.75Z');
    expect(waveformSvg(new Float32Array(0), new Float32Array(0), { width: 10, height: 10, wave: '#000', background: null })).not.toContain('<rect');
  });
  it('measures peak, RMS, clipping and DC offset', () => {
    const l = levels(sine(1000, 44100, 0.5));
    expect(l.peak).toBeCloseTo(0.5, 3);
    expect(toDb(l.rms)).toBeCloseTo(-9.03, 1);
    expect(l.clipped).toBe(0);
    const clipped = Float32Array.from([1, -1, 0.99996, CLIP, 1.2, 0.5]);
    expect(levels(clipped).clipped).toBe(4);
    // A full-scale 16-bit sample read back by dividing by 32768 (as some browsers decode) still counts as clipped.
    const wav = decodeWav(encodeWav([Float32Array.from([1, 1, -1, 0.5, 0.9999])], 8000))!;
    expect(wav.channels[0][0]).toBeCloseTo(32767 / 32768, 9);
    expect(levels(wav.channels[0]).clipped).toBe(3);
    expect(levels(Float32Array.from([32766 / 32768])).clipped).toBe(0);
    expect(levels(Float32Array.from([0.1, 0.1, 0.1])).dc).toBeCloseTo(0.1, 6);
    expect(levels(new Float32Array(0))).toEqual({ peak: 0, rms: 0, clipped: 0, dc: 0 });
    expect(dbText(0)).toBe('Silent');
    expect(dbText(0.5)).toBe('-6.0 dBFS');
  });
  it('handles a ten-minute stereo file in reasonable time', () => {
    const n = 10 * 60 * 8000, x = new Float32Array(n).fill(0.25);
    const t = performance.now();
    const s = summarise([x, x]);
    peaks([x, x], s, 0, n, 1600);
    levels(x);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('metronome', () => {
  it('finds the tempo from taps and spaces the clicks', () => {
    expect(tapTempo([0])).toBeNull();
    expect(tapTempo([0, 500, 1000, 1500])).toBe(120);
    expect(tapTempo([0, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000])).toBe(120); // only the last eight count
    expect(clickGap(120, 1)).toBe(0.5);
    expect(clickGap(120, 4)).toBe(0.125);
    expect(clickGap(90, 3)).toBeCloseTo(0.2222, 4);
  });
  it('accents the bar and its groups', () => {
    const m = METRES['6/8'];
    expect(Array.from({ length: 6 }, (_, b) => clickKind(b, 0, m.beats, m.groups))).toEqual(['accent', 'beat', 'beat', 'group', 'beat', 'beat']);
    expect(clickKind(6, 0, 6, m.groups)).toBe('accent');
    expect(clickKind(1, 2, 4)).toBe('sub');
    expect(METRES['7/8'].groups).toEqual([2, 4]);
    expect([tempoName(30), tempoName(100), tempoName(130), tempoName(300)]).toEqual(['Grave', 'Andante', 'Allegro', 'Prestissimo']);
  });
});

describe('formatting', () => {
  it('writes times and frequencies', () => {
    expect([clockText(0), clockText(65), clockText(3723), clockText(4.25, true), clockText(-1), clockText(NaN)]).toEqual(['0:00', '1:05', '1:02:03', '0:04.3', '0:00', '0:00']);
    expect([hz(440), hz(27.5), hz(1000), hz(1500), hz(20000), hz(12345)]).toEqual(['440 Hz', '27.5 Hz', '1 kHz', '1.5 kHz', '20 kHz', '12.3 kHz']);
  });
});

// ---------- the header reader ----------

/** An ID3v2.3 tag with the given frames. */
function id3v23(frames: [string, Uint8Array][]): Uint8Array {
  const body = bytes(...frames.flatMap(([id, data]) => [id, u32be(data.length), [0, 0], data]));
  return bytes('ID3', [3, 0, 0], syncsafe(body.length), body);
}
const text = (s: string, enc = 0) => (enc === 1 ? bytes([1, 0xff, 0xfe], Uint8Array.from(Buffer.from(s, 'utf16le'))) : enc === 3 ? bytes([3], Uint8Array.from(Buffer.from(s, 'utf8'))) : bytes([0], s));
/** n MPEG-1 Layer III frames, 128 kbps, 44.1 kHz, joint stereo, 417 bytes each. */
const mp3Frames = (n: number, first?: Uint8Array) => bytes(...Array.from({ length: n }, (_, i) => {
  const f = new Uint8Array(417);
  f.set([0xff, 0xfb, 0x90, 0x44]);
  if (i === 0 && first) f.set(first, 4);
  return f;
}));

describe('reading MP3 files', () => {
  it('reads the frame header, ID3v2 and ID3v1 tags', () => {
    const tag = id3v23([
      ['TIT2', text('Test tone')], ['TPE1', text('Ünïcode Artist', 1)], ['TALB', text('Album', 3)], ['TRCK', text('3/12')],
      ['TCON', text('(17)')], ['COMM', bytes([0], 'eng', [0], 'A comment')], ['COMM', bytes([0], 'eng', 'iTunNORM', [0], ' 0000')],
      ['APIC', bytes([0], 'image/jpeg', [0, 3], 'cover', [0], new Uint8Array(2048))], ['TXXX', bytes([0], 'MOOD', [0], 'calm')],
    ]);
    const v1 = new Uint8Array(128);
    v1.set(Buffer.from('TAG', 'latin1'));
    v1.set(Buffer.from('Old title', 'latin1'), 3);
    v1[125] = 0; v1[126] = 7; v1[127] = 13;
    const info = inspectAudio(bytes(tag, mp3Frames(100), v1));
    expect(info.container).toBe('MP3');
    expect(info.codec).toBe('MPEG-1 Layer III');
    expect(info.sampleRate).toBe(44100);
    expect(info.channels).toBe(2);
    expect(info.bitrate).toBe(128000);
    expect(info.duration).toBeCloseTo((100 * 417 * 8) / 128000, 6);
    expect(info.details).toContainEqual(['Channel mode', 'Joint stereo']);
    expect(info.details).toContainEqual(['Tag', 'ID3v2.3']);
    expect(tagOf(info, 'Title')).toBe('Test tone');
    expect(tagOf(info, 'Artist')).toBe('Ünïcode Artist');
    expect(tagOf(info, 'Album')).toBe('Album');
    expect(tagOf(info, 'Track')).toBe('3/12');
    expect(tagOf(info, 'Genre')).toBe('Rock');
    expect(tagOf(info, 'Comment')).toBe('A comment');
    expect(tagOf(info, 'Cover art')).toBe('JPEG, 2 KB, front cover');
    expect(tagOf(info, 'MOOD')).toBe('calm');
    expect(info.tags.some((t) => t.value.includes('0000'))).toBe(false);
    // ID3v1 at the end is read too, and the familiar tags come first.
    expect(info.tags.filter((t) => t.from === 'ID3v1').map((t) => [t.label, t.value])).toEqual([['Title', 'Old title'], ['Track', '7'], ['Genre', 'Pop']]);
    expect(info.tags[0].label).toBe('Title');
  });
  it('uses a Xing header for the length of a VBR file', () => {
    const xing = new Uint8Array(60);
    xing.set(Buffer.from('Xing', 'latin1'), 32);
    xing.set(u32be(3), 36); xing.set(u32be(200), 40); xing.set(u32be(83400), 44);
    xing.set(Buffer.from('LAME3.100', 'latin1'), 48);
    const info = inspectAudio(mp3Frames(200, xing));
    expect(info.bitrateMode).toBe('Variable (VBR)');
    expect(info.duration).toBeCloseTo((200 * 1152) / 44100, 6);
    expect(info.bitrate).toBe(Math.round((83400 * 8) / ((200 * 1152) / 44100)));
    expect(info.details).toContainEqual(['Encoder', 'LAME3.100']);
  });
  it('reads ID3v2.4 (UTF-8, syncsafe sizes) and ID3v2.2 (three-letter frames)', () => {
    const f = text('Grüße', 3);
    const v24 = bytes('ID3', [4, 0, 0], syncsafe(10 + f.length), 'TIT2', syncsafe(f.length), [0, 0], f);
    const tags: { label: string; value: string; from: string }[] = [];
    expect(readId3v2(v24, 0, tags)).toBe(10 + 10 + f.length);
    expect(tags).toEqual([{ label: 'Title', value: 'Grüße', from: 'ID3v2' }]);
    const t2 = text('Twenty two');
    const v22 = bytes('ID3', [2, 0, 0], syncsafe(6 + t2.length), 'TT2', [0, 0, t2.length], t2);
    const tags2: typeof tags = [];
    readId3v2(v22, 0, tags2);
    expect(tags2[0].value).toBe('Twenty two');
    expect(readId3v1(new Uint8Array(127), [])).toBe(false);
  });
  it('rejects false frame syncs and knows MPEG-2 frames', () => {
    expect(mpegFrame(Uint8Array.from([0xff, 0xff, 0xff, 0xff]), 0)).toBeNull();
    const f = mpegFrame(Uint8Array.from([0xff, 0xf3, 0x80, 0xc4]), 0)!;
    expect([f.version, f.layer, f.bitrate, f.sampleRate, f.samples, f.mode]).toEqual(['2', 3, 64000, 22050, 576, 3]);
  });
});

describe('reading other formats', () => {
  it('reads a WAV with LIST INFO tags', () => {
    const wav = encodeWav([new Float32Array(48000), new Float32Array(48000)], 48000);
    const info1 = bytes('INFO', 'INAM', u32le(6), 'Hello', [0], 'IART', u32le(4), 'Band');
    const file = bytes(wav, 'LIST', u32le(info1.length), info1);
    const info = inspectAudio(file);
    expect([info.container, info.codec, info.sampleRate, info.channels, info.bitDepth, info.bitrate]).toEqual(['WAV', 'PCM 16-bit', 48000, 2, 16, 1536000]);
    expect(info.duration).toBe(1);
    expect(tagOf(info, 'Title')).toBe('Hello');
    expect(tagOf(info, 'Artist')).toBe('Band');
  });
  it('reads FLAC stream info, Vorbis comments and pictures', () => {
    const si = new Uint8Array(34);
    const packed = (44100n << 44n) | (1n << 41n) | (15n << 36n) | 441000n;
    for (let i = 0; i < 8; i++) si[10 + i] = Number((packed >> BigInt(56 - 8 * i)) & 255n);
    const vc = bytes(u32le(9), 'reference', u32le(2), u32le(11), 'TITLE=Flac!', u32le(14), 'ARTIST=Someone');
    const pic = bytes(u32be(3), u32be(9), 'image/png', u32be(0), u32be(1), u32be(1), u32be(24), u32be(0), u32be(5000), new Uint8Array(5000));
    const file = bytes('fLaC', [0], [0, 0, 34], si, [4, 0, 0, vc.length], vc, [0x86, (pic.length >> 16) & 255, (pic.length >> 8) & 255, pic.length & 255], pic, new Uint8Array(1000));
    const info = inspectAudio(file);
    expect([info.container, info.sampleRate, info.channels, info.bitDepth, info.duration]).toEqual(['FLAC', 44100, 2, 16, 10]);
    expect(tagOf(info, 'Title')).toBe('Flac!');
    expect(tagOf(info, 'Artist')).toBe('Someone');
    expect(tagOf(info, 'Cover art')).toBe('PNG, 5 KB');
    expect(info.details).toContainEqual(['Vendor', 'reference']);
  });
  /** An Ogg page holding whole packets. */
  const oggPage = (packets: Uint8Array[], granule: number, seq: number, flags = 0) => {
    const lacing = packets.flatMap((p) => [...Array(Math.floor(p.length / 255)).fill(255), p.length % 255]);
    const g = [...u32le(granule % 2 ** 32), ...u32le(Math.floor(granule / 2 ** 32))];
    return bytes('OggS', [0, flags], g, u32le(1234), u32le(seq), u32le(0), [lacing.length], lacing, ...packets);
  };
  it('reads Ogg Vorbis and Opus headers, tags and length', () => {
    const id = bytes('\x01vorbis', u32le(0), [2], u32le(44100), u32le(0), u32le(160000), u32le(0), [0xb8, 1]);
    const comments = bytes('\x03vorbis', u32le(6), 'Xiph.1', u32le(1), u32le(300), `COMMENT=${'x'.repeat(292)}`, [1]);
    const ogg = bytes(oggPage([id], 0, 0, 2), oggPage([comments], 0, 1), new Uint8Array(20000), oggPage([new Uint8Array(10)], 44100 * 3, 2, 4));
    const v = inspectAudio(ogg);
    expect([v.container, v.codec, v.channels, v.sampleRate]).toEqual(['Ogg', 'Vorbis', 2, 44100]);
    expect(v.duration).toBe(3);
    expect(tagOf(v, 'Comment')).toBe('x'.repeat(292));
    expect(v.details).toContainEqual(['Nominal bitrate', '160 kbps']);
    const head = bytes('OpusHead', [1, 1], u16le(312), u32le(16000), [0, 0, 0]);
    const tags = bytes('OpusTags', u32le(4), 'test', u32le(1), u32le(10), 'TITLE=Opus');
    const opus = inspectAudio(bytes(oggPage([head], 0, 0, 2), oggPage([tags], 0, 1), oggPage([new Uint8Array(5)], 48000 * 2 + 312, 2, 4)));
    expect([opus.codec, opus.channels, opus.sampleRate, opus.duration]).toEqual(['Opus', 1, 48000, 2]);
    expect(tagOf(opus, 'Title')).toBe('Opus');
    expect(opus.details).toContainEqual(['Original sample rate', '16,000 Hz']);
  });
  const box = (type: string, ...body: (number[] | Uint8Array | string)[]) => { const b = bytes(...body); return bytes(u32be(b.length + 8), Buffer.from(type, 'latin1').toString('latin1'), b); };
  it('reads an M4A: AAC details, length and iTunes tags', () => {
    const esds = box('esds', [0, 0, 0, 0], [3, 25], [0, 1, 0], [4, 17, 0x40, 0x15, 0, 0, 0], u32be(256000), u32be(192000), [5, 2, 0x12, 0x10], [6, 1, 2]);
    const mp4a = box('mp4a', [0, 0, 0, 0, 0, 0, 0, 1], new Uint8Array(8), u16be(2), u16be(16), [0, 0, 0, 0], u32be(44100 * 65536), esds);
    const stsd = box('stsd', [0, 0, 0, 0], u32be(1), mp4a);
    const mdhd = box('mdhd', [0, 0, 0, 0], u32be(0), u32be(0), u32be(44100), u32be(44100 * 5), [0, 0, 0, 0]);
    const hdlr = box('hdlr', [0, 0, 0, 0], u32be(0), 'soun', new Uint8Array(13));
    const trak = box('trak', box('mdia', mdhd, hdlr, box('minf', box('stbl', stsd))));
    const mvhd = box('mvhd', [0, 0, 0, 0], u32be(0), u32be(0), u32be(1000), u32be(5000), new Uint8Array(80));
    const data = (type: number, ...payload: (number[] | Uint8Array | string)[]) => box('data', u32be(type), u32be(0), ...payload);
    const ilst = box('ilst', box('\xa9nam', data(1, 'Song name')), box('\xa9ART', data(1, 'Artist name')), box('trkn', data(0, [0, 0, 0, 4, 0, 10, 0, 0])),
      box('\xa9too', data(1, 'Lavf60')), box('covr', data(14, new Uint8Array(3000))), box('gnre', data(0, [0, 10])));
    const meta = box('meta', [0, 0, 0, 0], box('hdlr', [0, 0, 0, 0], u32be(0), 'mdir', new Uint8Array(13)), ilst);
    const moov = box('moov', mvhd, trak, box('udta', meta));
    const file = bytes(box('ftyp', 'M4A ', u32be(0), 'M4A isom'), box('mdat', new Uint8Array(1000)), moov);
    const info = inspectAudio(file);
    expect([info.container, info.codec, info.channels, info.sampleRate, info.duration, info.bitrate]).toEqual(['M4A (MPEG-4 audio)', 'AAC LC', 2, 44100, 5, 192000]);
    expect(tagOf(info, 'Title')).toBe('Song name');
    expect(tagOf(info, 'Artist')).toBe('Artist name');
    expect(tagOf(info, 'Track')).toBe('4 of 10');
    expect(tagOf(info, 'Cover art')).toBe('PNG, 3 KB');
    expect(tagOf(info, 'Genre')).toBe('Metal');
    expect(info.details).toContainEqual(['Encoder', 'Lavf60']);
  });
  it('reads AIFF, ADTS AAC and WebM, and never throws on junk', () => {
    const comm = bytes(u16be(1), u32be(44100 * 2), u16be(24), [0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]);
    const aiff = bytes('FORM', u32be(0), 'AIFF', 'COMM', u32be(comm.length), comm, 'NAME', u32be(4), 'Aiff', 'SSND', u32be(8), new Uint8Array(8));
    const a = inspectAudio(aiff);
    expect([a.container, a.codec, a.channels, a.sampleRate, a.bitDepth, a.duration]).toEqual(['AIFF', 'PCM (big-endian) 24-bit', 1, 44100, 24, 2]);
    expect(tagOf(a, 'Title')).toBe('Aiff');
    const len = 200, frame = new Uint8Array(len);
    frame.set([0xff, 0xf1, 0x50, 0x80 | (len >> 11), (len >> 3) & 255, ((len & 7) << 5) | 0x1f, 0xfc]);
    const aac = inspectAudio(bytes(...Array(43).fill(frame)));
    expect([aac.container, aac.codec, aac.sampleRate, aac.channels]).toEqual(['AAC (ADTS)', 'AAC LC', 44100, 2]);
    expect(aac.duration).toBeCloseTo((43 * 1024) / 44100, 6);
    const webm = inspectAudio(bytes([0x1a, 0x45, 0xdf, 0xa3], 'webm....A_OPUS', new Uint8Array(100)));
    expect([webm.container, webm.codec]).toEqual(['WebM', 'Opus']);
    for (const junk of [new Uint8Array(0), new Uint8Array(5), Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) % 256), bytes('RIFF', u32le(4), 'AVI ')]) {
      const info = inspectAudio(junk);
      expect(info.container).toBeTypeOf('string');
      expect(Array.isArray(info.tags)).toBe(true);
    }
    expect(inspectAudio(new Uint8Array(0)).notes.length).toBeGreaterThan(0);
    // A tag that claims to be far larger than the file does not break the reader.
    expect(() => inspectAudio(bytes('ID3', [3, 0, 0], syncsafe(1e7), 'TIT2', u32be(1e6), [0, 0], 'x'))).not.toThrow();
  });
});
