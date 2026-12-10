// Batch media-audio-edit: the WAV writer and reader, sample-rate sniffing, and the processing maths on generated
// sine waves (length, peak, RMS, frequency, reversed samples), plus the file engines run on real WAV files.
import { describe, expect, it } from 'vitest';
import {
  applyGain, changeChannels, changeSpeed, changeTempo, clockTime, curveGain, dbToGain, durationOf, encodeWav, fade,
  frameCount, join, limit, measure, normalizeGain, peaks, readWav, readWavInfo, removeSilence, resample, reverse,
  runSync, shiftPitch, slice, sniffSampleRate, decodeRate, timeStretch, toChannelCount, wavHeader, type Audio,
} from '@/engines/more/lib/media-audio-edit';
import { FADE, NORMALIZE, PITCH, SILENCE, SPEED, TEMPO, VOLUME } from '@/engines/more/lib/media-audio-edit-effects';
import { FILE_ENGINES } from '@/engines/more/media-audio-edit';
import { defaultOptions } from '@/engines/kit';

const sine = (freq: number, sec: number, rate = 48000, amp = 1, channels = 1): Audio => {
  const n = Math.round(sec * rate);
  const ch = new Float32Array(n);
  for (let i = 0; i < n; i++) ch[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return { sampleRate: rate, channels: Array.from({ length: channels }, () => ch.slice()) };
};
const silence = (sec: number, rate = 48000): Audio => ({ sampleRate: rate, channels: [new Float32Array(Math.round(sec * rate))] });
const concat = (...parts: Audio[]): Audio => {
  const n = parts.reduce((s, p) => s + frameCount(p), 0);
  const out = new Float32Array(n);
  let at = 0;
  for (const p of parts) { out.set(p.channels[0], at); at += frameCount(p); }
  return { sampleRate: parts[0].sampleRate, channels: [out] };
};
/** Frequency from rising zero crossings over the middle of the signal (edges skipped). */
const freqOf = (x: Float32Array, rate: number) => {
  const a = Math.floor(x.length * 0.2), b = Math.floor(x.length * 0.8);
  let first = -1, last = -1, count = 0;
  for (let i = a + 1; i < b; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) { if (first < 0) first = i; else count++; last = i; }
  }
  return count ? (count * rate) / (last - first) : 0;
};
const rms = (x: Float32Array, from = 0, to = x.length) => { let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i]; return Math.sqrt(s / (to - from)); };
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
const u16 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint16(at, true);
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

describe('WAV writer', () => {
  it('writes a standard 16-bit PCM header', () => {
    const a = sine(440, 0.5, 44100, 0.5, 2);
    const wav = encodeWav(a, 16);
    expect(text(wav, 0, 4)).toBe('RIFF');
    expect(text(wav, 8, 4)).toBe('WAVE');
    expect(text(wav, 12, 4)).toBe('fmt ');
    expect(u32(wav, 16)).toBe(16);
    expect(u16(wav, 20)).toBe(1); // PCM
    expect(u16(wav, 22)).toBe(2);
    expect(u32(wav, 24)).toBe(44100);
    expect(u32(wav, 28)).toBe(44100 * 2 * 2); // byte rate
    expect(u16(wav, 32)).toBe(4); // block align
    expect(u16(wav, 34)).toBe(16);
    expect(text(wav, 36, 4)).toBe('data');
    expect(u32(wav, 40)).toBe(22050 * 4);
    expect(wav.length).toBe(44 + 22050 * 4);
    expect(u32(wav, 4)).toBe(wav.length - 8);
  });

  it('writes 24-bit PCM with a pad byte after odd data, and 32-bit float with a fact chunk', () => {
    const a = sine(100, 0.001, 3001, 0.3); // 3 frames of mono 24-bit = 9 bytes, odd
    const w24 = encodeWav(a, 24);
    expect(u16(w24, 34)).toBe(24);
    expect(u32(w24, 40)).toBe(9);
    expect(w24.length).toBe(44 + 10);
    expect(u32(w24, 4)).toBe(w24.length - 8);
    const f = encodeWav(sine(440, 0.01, 48000, 0.9, 2), 32);
    expect(u32(f, 16)).toBe(18);
    expect(u16(f, 20)).toBe(3); // IEEE float
    expect(text(f, 38, 4)).toBe('fact');
    expect(u32(f, 46)).toBe(480);
    expect(text(f, 50, 4)).toBe('data');
    expect(u32(f, 54)).toBe(480 * 2 * 4);
    expect(wavHeader(10, 1, 8000, 16).length).toBe(44);
  });

  it('round-trips through its own reader at every depth', () => {
    const a = sine(1000, 0.05, 48000, 0.8, 2);
    a.channels[1] = a.channels[1].map((v) => -v * 0.5);
    for (const [depth, tol] of [[16, 1 / 32768], [24, 1 / 8388608], [32, 0]] as const) {
      const back = readWav(encodeWav(a, depth))!;
      expect(back.sampleRate).toBe(48000);
      expect(back.channels.length).toBe(2);
      expect(frameCount(back)).toBe(frameCount(a));
      for (let c = 0; c < 2; c++) for (let i = 0; i < frameCount(a); i += 7) expect(Math.abs(back.channels[c][i] - a.channels[c][i])).toBeLessThanOrEqual(tol);
      // A second pass gives the very same file.
      expect(encodeWav(back, depth)).toEqual(encodeWav(a, depth));
    }
  });

  it('clips at full scale instead of wrapping around', () => {
    const a: Audio = { sampleRate: 8000, channels: [Float32Array.from([1.5, -1.5, 1, -1, 0])] };
    const back = readWav(encodeWav(a, 16))!.channels[0];
    expect(Array.from(back)).toEqual([32767 / 32768, -1, 32767 / 32768, -1, 0]);
  });

  it('reads 8-bit and extensible WAVs, and refuses what it cannot read', () => {
    // 8-bit unsigned mono, 4 samples.
    const h = wavHeader(4, 1, 8000, 16);
    const b = new Uint8Array(44 + 4);
    b.set(h);
    const v = new DataView(b.buffer);
    v.setUint16(34, 8, true); v.setUint16(32, 1, true); v.setUint32(28, 8000, true); v.setUint32(40, 4, true); v.setUint32(4, 40, true);
    b.set([128, 255, 0, 192], 44);
    expect(Array.from(readWav(b)!.channels[0])).toEqual([0, 127 / 128, -1, 0.5]);
    // Extensible header with the PCM sub-format.
    const ext = new Uint8Array(68 + 4);
    const e = new DataView(ext.buffer);
    ext.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0); e.setUint32(4, 64, true); ext.set([...'WAVEfmt '].map((c) => c.charCodeAt(0)), 8);
    e.setUint32(16, 40, true); e.setUint16(20, 0xfffe, true); e.setUint16(22, 1, true); e.setUint32(24, 16000, true); e.setUint32(28, 32000, true);
    e.setUint16(32, 2, true); e.setUint16(34, 16, true); e.setUint16(36, 22, true); e.setUint16(44, 1, true);
    ext.set([...'data'].map((c) => c.charCodeAt(0)), 60); e.setUint32(64, 4, true); e.setInt16(68, 16384, true); e.setInt16(70, -16384, true);
    expect(readWavInfo(ext)).toMatchObject({ format: 0xfffe, sampleFormat: 1, sampleRate: 16000 });
    expect(Array.from(readWav(ext)!.channels[0])).toEqual([0.5, -0.5]);
    expect(readWav(new Uint8Array(0))).toBeNull();
    expect(readWav(new TextEncoder().encode('RIFF....WAVEjunk'))).toBeNull();
    const adpcm = encodeWav(sine(1, 0.01, 8000), 16);
    new DataView(adpcm.buffer).setUint16(20, 2, true);
    expect(readWav(adpcm)).toBeNull();
  });

  it('reads a WAV whose data size is wrong (a cut-off recording) to the end of the file', () => {
    const w = encodeWav(sine(440, 0.01, 8000), 16);
    new DataView(w.buffer).setUint32(40, 0xffffffff, true);
    expect(frameCount(readWav(w)!)).toBe(80);
  });
});

describe('sample-rate sniffing', () => {
  it('reads the rate from WAV, FLAC, Ogg, MP3, ADTS and MP4 headers', () => {
    expect(sniffSampleRate(encodeWav(sine(1, 0.001, 22050), 16))).toBe(22050);
    const flac = new Uint8Array(42);
    flac.set([0x66, 0x4c, 0x61, 0x43]);
    // 44100 = 0x0AC44 → 20 bits at byte 18.
    flac[18] = 0x0a; flac[19] = 0xc4; flac[20] = 0x40;
    expect(sniffSampleRate(flac)).toBe(44100);
    const ogg = new Uint8Array(64);
    ogg.set([...'OggS'].map((c) => c.charCodeAt(0)));
    ogg.set([...'OpusHead'].map((c) => c.charCodeAt(0)), 28);
    expect(sniffSampleRate(ogg)).toBe(48000);
    const vorbis = new Uint8Array(64);
    vorbis.set([...'OggS'].map((c) => c.charCodeAt(0)));
    vorbis.set([1, ...[...'vorbis'].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 2], 28);
    new DataView(vorbis.buffer).setUint32(40, 32000, true);
    expect(sniffSampleRate(vorbis)).toBe(32000);
    // ID3v2 tag of 20 bytes, then an MPEG-1 Layer III frame at 48 kHz.
    const mp3 = new Uint8Array(64);
    mp3.set([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 20]);
    mp3.set([0xff, 0xfb, 0x94, 0x00], 30);
    expect(sniffSampleRate(mp3)).toBe(48000);
    const mp2 = new Uint8Array(16);
    mp2.set([0xff, 0xf3, 0x90, 0x00]); // MPEG-2 Layer III at 22.05 kHz
    expect(sniffSampleRate(mp2)).toBe(22050);
    const adts = new Uint8Array(16);
    adts.set([0xff, 0xf1, 0x50, 0x80]); // AAC LC, index 4 = 44.1 kHz
    expect(sniffSampleRate(adts)).toBe(44100);
    const mp4 = new Uint8Array(96);
    mp4.set([...'ftypM4A '].map((c) => c.charCodeAt(0)), 4);
    mp4.set([...'mp4a'].map((c) => c.charCodeAt(0)), 40);
    mp4[68] = 0x5d; mp4[69] = 0xc0; // 24000
    expect(sniffSampleRate(mp4)).toBe(24000);
    // HE-AAC keeps its core rate in the header; it is decoded at twice that so the top octave survives.
    expect(decodeRate(mp4)).toBe(48000);
    expect(decodeRate(adts)).toBe(44100);
    expect(decodeRate(mp2)).toBe(22050);
    expect(decodeRate(new TextEncoder().encode('just some text here'))).toBeNull();
    expect(sniffSampleRate(new TextEncoder().encode('just some text here'))).toBeNull();
  });
});

describe('resampling, speed, tempo and pitch', () => {
  it('converts the sample rate and keeps the frequency and level', () => {
    const a = sine(1000, 0.5, 48000, 0.5);
    const b = runSync(resample(a, 44100));
    expect(b.sampleRate).toBe(44100);
    expect(frameCount(b)).toBe(22050);
    expect(freqOf(b.channels[0], 44100)).toBeCloseTo(1000, 0);
    expect(rms(b.channels[0], 1000, 21000)).toBeCloseTo(0.5 / Math.SQRT2, 2);
    const up = runSync(resample(sine(440, 0.2, 22050, 0.7), 48000));
    expect(frameCount(up)).toBe(9600);
    expect(freqOf(up.channels[0], 48000)).toBeCloseTo(440, 0);
  });

  it('changes speed like a tape: shorter and higher', () => {
    const a = sine(500, 1, 48000, 0.5);
    const fast = runSync(changeSpeed(a, 2));
    expect(frameCount(fast)).toBe(24000);
    expect(freqOf(fast.channels[0], 48000)).toBeCloseTo(1000, 0);
    const slow = runSync(changeSpeed(a, 0.25));
    expect(frameCount(slow)).toBe(192000);
    expect(freqOf(slow.channels[0], 48000)).toBeCloseTo(125, 0);
    // Speeding up filters out what would alias: a 20 kHz tone played 4× faster is removed, not folded down.
    const high = runSync(changeSpeed(sine(20000, 0.5, 48000, 0.5), 4));
    expect(rms(high.channels[0], 200, frameCount(high) - 200)).toBeLessThan(0.01);
  });

  it('stretches time with WSOLA and keeps the pitch and level', () => {
    const a = sine(440, 1, 44100, 0.5, 2);
    for (const factor of [0.5, 0.8, 1.25, 2]) {
      const b = runSync(timeStretch(a, factor));
      expect(frameCount(b)).toBe(Math.round(44100 * factor));
      expect(b.channels.length).toBe(2);
      expect(freqOf(b.channels[0], 44100)).toBeCloseTo(440, -1);
      expect(Math.abs(freqOf(b.channels[0], 44100) - 440)).toBeLessThan(5);
      const n = frameCount(b);
      expect(rms(b.channels[0], Math.floor(n * 0.2), Math.floor(n * 0.8))).toBeCloseTo(0.5 / Math.SQRT2, 1);
    }
    const tempo = runSync(changeTempo(a, 1.5));
    expect(frameCount(tempo)).toBe(Math.round(44100 / 1.5));
    expect(Math.abs(freqOf(tempo.channels[0], 44100) - 440)).toBeLessThan(5);
  });

  it('shifts pitch and keeps the length', () => {
    const a = sine(440, 1, 44100, 0.5);
    const up = runSync(shiftPitch(a, 12));
    expect(frameCount(up)).toBe(44100);
    expect(Math.abs(freqOf(up.channels[0], 44100) - 880)).toBeLessThan(8);
    const down = runSync(shiftPitch(a, -5));
    expect(frameCount(down)).toBe(44100);
    expect(Math.abs(freqOf(down.channels[0], 44100) - 440 * 2 ** (-5 / 12))).toBeLessThan(5);
    expect(runSync(shiftPitch(a, 0)).channels[0]).toEqual(a.channels[0]);
  });

  it('copes with very short and empty audio', () => {
    const tiny: Audio = { sampleRate: 8000, channels: [Float32Array.from([0.1, 0.2, 0.3])] };
    expect(frameCount(runSync(timeStretch(tiny, 2)))).toBe(6);
    expect(frameCount(runSync(changeSpeed(tiny, 4)))).toBe(1);
    const empty: Audio = { sampleRate: 8000, channels: [new Float32Array(0)] };
    expect(frameCount(reverse(empty))).toBe(0);
    expect(measure(empty).peakDb).toBe(-Infinity);
    expect(frameCount(removeSilence(empty, -40, 0.5, 0.1).audio)).toBe(0);
  });
});

describe('edits', () => {
  it('reverses samples', () => {
    const a: Audio = { sampleRate: 8000, channels: [Float32Array.from([1, 2, 3, 4]), Float32Array.from([5, 6, 7, 8])] };
    const r = reverse(a);
    expect(Array.from(r.channels[0])).toEqual([4, 3, 2, 1]);
    expect(Array.from(r.channels[1])).toEqual([8, 7, 6, 5]);
    expect(Array.from(a.channels[0])).toEqual([1, 2, 3, 4]); // the original is untouched
  });

  it('slices by seconds', () => {
    const a = sine(100, 2, 8000);
    const s = slice(a, 0.5, 1.25);
    expect(frameCount(s)).toBe(6000);
    expect(s.channels[0][0]).toBe(a.channels[0][4000]);
    expect(frameCount(slice(a, 1.5, 9))).toBe(4000);
  });

  it('fades with three curves and shortens fades longer than the audio', () => {
    expect(curveGain(0, 'linear')).toBe(0);
    expect(curveGain(0.5, 'linear')).toBe(0.5);
    expect(curveGain(1, 'exponential')).toBeCloseTo(1);
    expect(curveGain(0.5, 'exponential')).toBeCloseTo((Math.sqrt(1000) - 1) / 999);
    expect(curveGain(0.5, 'equal')).toBeCloseTo(Math.SQRT1_2);
    const a: Audio = { sampleRate: 100, channels: [new Float32Array(1000).fill(0.5)] };
    const f = fade(a, 1, 2, 'linear');
    const c = f.audio.channels[0];
    expect(c[0]).toBe(0);
    expect(c[50]).toBeCloseTo(0.25);
    expect(c[500]).toBe(0.5);
    expect(c[999]).toBe(0);
    expect(c[899]).toBeCloseTo(0.25);
    const long = fade(a, 8, 8, 'equal');
    expect(long.inSec + long.outSec).toBeLessThanOrEqual(10);
    expect(long.inSec).toBeCloseTo(5);
  });

  it('measures peak, RMS and approximate loudness of a sine', () => {
    const l = measure(sine(1000, 2, 48000, 1));
    expect(l.peakDb).toBeCloseTo(0, 2);
    expect(l.rmsDb).toBeCloseTo(-3.01, 1);
    expect(l.loudDb).toBeCloseTo(-3.01, 1);
    const half = measure(sine(1000, 2, 48000, 0.5));
    expect(half.peakDb).toBeCloseTo(-6.02, 1);
    // Silence between the tones is gated out of the loudness, not out of the RMS.
    const gapped = measure(concat(sine(1000, 1, 48000, 0.5), silence(3), sine(1000, 1, 48000, 0.5)));
    expect(gapped.loudDb).toBeCloseTo(half.rmsDb, 0);
    expect(gapped.rmsDb).toBeLessThan(half.rmsDb - 3);
    expect(measure(silence(1)).peakDb).toBe(-Infinity);
  });

  it('changes gain, counts clipping and normalises', () => {
    const a = sine(1000, 0.5, 48000, 0.5);
    const g = applyGain(a, dbToGain(12));
    expect(g.clipped).toBeGreaterThan(0);
    expect(measure(g.audio).peakDb).toBeCloseTo(-6.02 + 12, 1);
    expect(applyGain(a, 1.5).clipped).toBe(0);
    const peak = normalizeGain(measure(a), 'peak', -1);
    expect(measure(applyGain(a, peak).audio).peakDb).toBeCloseTo(-1, 2);
    const loud = normalizeGain(measure(a), 'loudness', -20);
    expect(measure(applyGain(a, loud).audio).loudDb).toBeCloseTo(-20, 1);
    expect(normalizeGain(measure(silence(1)), 'peak', -1)).toBe(1);
  });

  it('limits peaks to the ceiling without touching quiet parts', () => {
    const loud = concat(sine(200, 0.5, 48000, 0.3), sine(200, 0.5, 48000, 2), sine(200, 0.5, 48000, 0.3));
    const before = loud.channels[0].slice();
    const held = runSync(limit(loud, dbToGain(-1)));
    expect(held).toBeGreaterThan(0);
    const out = loud.channels[0];
    let max = 0;
    for (const v of out) max = Math.max(max, Math.abs(v));
    expect(max).toBeLessThanOrEqual(dbToGain(-1) + 1e-6);
    // Well before the loud part, nothing changed.
    for (let i = 0; i < 20000; i += 97) expect(out[i]).toBe(before[i]);
    // Nothing over the ceiling: nothing done.
    const quiet = sine(200, 0.2, 48000, 0.3);
    expect(runSync(limit(quiet, 0.9))).toBe(0);
  });

  it('removes silence, keeps padding and reports what went', () => {
    const a = concat(sine(300, 1, 48000, 0.5), silence(2), sine(300, 1, 48000, 0.5));
    const r = removeSilence(a, -40, 0.5, 0.1);
    expect(r.removed.length).toBe(1);
    expect(r.removedSec).toBeCloseTo(1.8, 1);
    expect(durationOf(r.audio)).toBeCloseTo(2.2, 1);
    expect(r.removed[0][0]).toBeCloseTo(1.1, 1);
    expect(r.removed[0][1]).toBeCloseTo(2.9, 1);
    // A gap shorter than the minimum stays.
    expect(removeSilence(a, -40, 3, 0.1).removed.length).toBe(0);
    // Leading and trailing silence go too, apart from the padding.
    const ends = removeSilence(concat(silence(1), sine(300, 1, 48000, 0.5), silence(1)), -40, 0.5, 0.2);
    expect(durationOf(ends.audio)).toBeCloseTo(1.4, 1);
  });

  it('changes channels and refuses left or right on mono', () => {
    const st: Audio = { sampleRate: 8000, channels: [Float32Array.from([1, 0.5]), Float32Array.from([-1, 0.5])] };
    expect(Array.from(changeChannels(st, 'mix').channels[0])).toEqual([0, 0.5]);
    expect(Array.from(changeChannels(st, 'left').channels[0])).toEqual([1, 0.5]);
    expect(Array.from(changeChannels(st, 'right').channels[0])).toEqual([-1, 0.5]);
    const sw = changeChannels(st, 'swap');
    expect(Array.from(sw.channels[0])).toEqual([-1, 0.5]);
    expect(Array.from(sw.channels[1])).toEqual([1, 0.5]);
    const mono: Audio = { sampleRate: 8000, channels: [Float32Array.from([0.25])] };
    expect(changeChannels(mono, 'stereo').channels.length).toBe(2);
    expect(() => changeChannels(mono, 'left')).toThrow(/already mono/);
    expect(toChannelCount(mono, 2).channels.map((c) => c[0])).toEqual([0.25, 0.25]);
    const six: Audio = { sampleRate: 8000, channels: Array.from({ length: 6 }, () => Float32Array.from([0.6])) };
    const folded = toChannelCount(six, 2);
    expect(folded.channels.length).toBe(2);
    expect(folded.channels[0][0]).toBeCloseTo(0.6);
  });

  it('joins clips with silence or an equal-power crossfade', () => {
    const a = sine(300, 1, 8000, 0.5), b = sine(300, 2, 8000, 0.5);
    expect(durationOf(join([a, b], 0, 0))).toBe(3);
    expect(durationOf(join([a, b], 0.5, 0))).toBe(3.5);
    const x = join([a, b], 0, 0.25);
    expect(durationOf(x)).toBe(2.75);
    // A crossfade longer than half a clip is shortened.
    expect(durationOf(join([a, b], 0, 5))).toBe(2.5);
    const ones = (sec: number): Audio => ({ sampleRate: 100, channels: [new Float32Array(sec * 100).fill(1)] });
    const cf = join([ones(2), ones(2)], 0, 1).channels[0];
    // Equal power: sin² + cos² = 1 in energy; in amplitude the middle of the fade is about √2.
    expect(cf[150]).toBeCloseTo(Math.SQRT2, 1);
    expect(cf[50]).toBe(1);
  });

  it('finds peaks per bucket and formats times', () => {
    const p = peaks({ sampleRate: 4, channels: [Float32Array.from([0.1, -0.5, 0.9, 0.2])] }, 2);
    expect(Array.from(p.max)).toEqual([0.10000000149011612, 0.8999999761581421]);
    expect(Array.from(p.min)).toEqual([-0.5, 0]);
    expect(clockTime(0)).toBe('0:00.0');
    expect(clockTime(65.34)).toBe('1:05.3');
    expect(clockTime(59.97)).toBe('1:00.0');
    expect(clockTime(3725)).toBe('1:02:05.0');
  });
});

describe('effect tools', () => {
  const run = (spec: typeof VOLUME, a: Audio, o: Record<string, unknown> = {}) => runSync(spec.process(a, { ...defaultOptions(spec), ...o } as never));

  it('volume warns about clipping, and the limiter prevents it', () => {
    const a = sine(500, 0.5, 48000, 0.5);
    const loud = run(VOLUME, a, { db: 12 });
    expect(loud.message?.tone).toBe('warning');
    const limited = run(VOLUME, a, { db: 12, limit: true });
    expect(measure(limited.audio).peak).toBeLessThanOrEqual(dbToGain(-0.3) + 1e-6);
    const pct = run(VOLUME, a, { unit: 'pct', pct: 50 });
    expect(measure(pct.audio).peakDb).toBeCloseTo(-12.04, 1);
    expect(run(VOLUME, a, { unit: 'pct', pct: 0 }).message?.title).toMatch(/silent/);
  });

  it('normaliser reaches peak and loudness targets and says when a file is silent', () => {
    const a = sine(500, 1, 48000, 0.1);
    expect(measure(run(NORMALIZE, a, { peak: -3 }).audio).peakDb).toBeCloseTo(-3, 2);
    expect(measure(run(NORMALIZE, a, { mode: 'loudness', loud: -20 }).audio).loudDb).toBeCloseTo(-20, 1);
    const capped = run(NORMALIZE, a, { mode: 'loudness', loud: -5, limit: true });
    expect(measure(capped.audio).peak).toBeLessThanOrEqual(dbToGain(-1) + 1e-6);
    expect(run(NORMALIZE, silence(1)).message?.tone).toBe('danger');
  });

  it('fade, speed, tempo, pitch and silence tools give the expected lengths', () => {
    const a = sine(440, 2, 22050, 0.5);
    expect(run(FADE, a).audio.channels[0][0]).toBe(0);
    expect(frameCount(run(SPEED, a, { speed: 2 }).audio)).toBe(22050);
    expect(frameCount(run(TEMPO, a, { tempo: 200 }).audio)).toBe(22050);
    expect(frameCount(run(PITCH, a, { semi: -3 }).audio)).toBe(44100);
    const s = run(SILENCE, concat(sine(300, 1, 22050, 0.5), silence(1, 22050), sine(300, 1, 22050, 0.5)));
    expect(s.marks?.length).toBe(1);
    expect(run(SILENCE, a).message?.title).toBe('No silence found');
  });
});

describe('file engines', () => {
  const wavFile = (a: Audio, name = 'tone.wav') => new File([encodeWav(a, 16) as BlobPart], name, { type: 'audio/wav' });
  const read = async (blob: Blob) => readWav(new Uint8Array(await blob.arrayBuffer()))!;
  const opts = (slug: string, o: Record<string, unknown> = {}) => ({ ...defaultOptions(FILE_ENGINES[slug]()), ...o } as never);

  it('reverses a WAV file', async () => {
    const e = FILE_ENGINES['reverse-audio']();
    if (e.mode !== 'each') throw new Error('mode');
    const a: Audio = { sampleRate: 8000, channels: [Float32Array.from([0.5, 0.25, 0, -0.25])] };
    const out = await e.run(wavFile(a), opts('reverse-audio'), () => {});
    expect(out.name).toBe('tone-reversed.wav');
    expect(Array.from((await read(out.blob)).channels[0])).toEqual([-0.25, 0, 0.25, 0.5]);
  });

  it('converts rate, channels and depth', async () => {
    const e = FILE_ENGINES['audio-to-wav-converter']();
    if (e.mode !== 'each') throw new Error('mode');
    const out = await e.run(wavFile(sine(440, 1, 48000, 0.5, 2)), opts('audio-to-wav-converter', { rate: '16000', channels: '1', depth: '24' }), () => {});
    const info = readWavInfo(new Uint8Array(await out.blob.arrayBuffer()))!;
    expect(info).toMatchObject({ sampleRate: 16000, channels: 1, bitsPerSample: 24 });
    expect(info.dataBytes / 3).toBe(16000);
    expect(out.name).toBe('tone.wav');
  });

  it('mixes to mono, and explains why mono cannot be split', async () => {
    const e = FILE_ENGINES['stereo-to-mono-converter']();
    if (e.mode !== 'each') throw new Error('mode');
    const out = await e.run(wavFile(sine(440, 0.1, 8000, 0.5, 2)), opts('stereo-to-mono-converter'), () => {});
    expect((await read(out.blob)).channels.length).toBe(1);
    await expect(e.run(wavFile(sine(440, 0.1, 8000)), opts('stereo-to-mono-converter', { mode: 'left' }), () => {})).rejects.toThrow(/already mono/);
  });

  it('joins files at the highest rate with a gap', async () => {
    const e = FILE_ENGINES['audio-joiner']();
    if (e.mode !== 'combine') throw new Error('mode');
    const r = await e.run([wavFile(sine(440, 1, 22050), 'a.wav'), wavFile(sine(440, 0.5, 44100, 0.5, 2), 'b.wav')], opts('audio-joiner', { between: 'gap', gap: 0.5 }), () => {});
    if (!('outputs' in r)) throw new Error('outputs');
    const out = await read(r.outputs[0].blob);
    expect(out.sampleRate).toBe(44100);
    expect(out.channels.length).toBe(2);
    expect(durationOf(out)).toBeCloseTo(2, 3);
    expect(r.outputs[0].name).toBe('a-joined.wav');
  });

  it('says plainly when a file is not audio it can read', async () => {
    const e = FILE_ENGINES['reverse-audio']();
    if (e.mode !== 'each') throw new Error('mode');
    await expect(e.run(new File([new Uint8Array(0)], 'empty.wav'), opts('reverse-audio'), () => {})).rejects.toThrow(/empty/);
  });
});
