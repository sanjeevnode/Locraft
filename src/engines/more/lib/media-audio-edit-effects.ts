// The settings and the work of each media-audio-edit "effect" tool (fade, volume, normalise, speed, tempo,
// pitch, silence). No React here, so each one can be unit-tested; the shared tool in media-audio-edit-ui.tsx
// shows them.
import { dec, rng, seg, tog, type OptionSpec, type Options } from '@/engines/kit';
import {
  applyGain, changeSpeed, changeTempo, clockTime, dbToGain, durationOf, fade, gainToDb, limit, measure, normalizeGain,
  removeSilence, shiftPitch, type Audio, type Curve, type Levels, type Work,
} from './media-audio-edit';

export interface EffectOutcome {
  audio: Audio;
  stats?: [string, string][];
  message?: { tone: 'info' | 'warning' | 'danger'; title: string; text?: string };
  /** Stretches of the original to shade (removed silence), in seconds. */
  marks?: [number, number][];
}
export interface EffectSpec {
  options: OptionSpec[];
  dropTitle?: string;
  dropHint: string;
  /** File name suffix: song-faded.wav */
  suffix: string;
  process: (a: Audio, o: Options) => Work<EffectOutcome>;
  /** Wait this long after a change before working (longer for slow effects). */
  delay?: number;
  note?: string;
}

const levels = new WeakMap<Audio, Levels>();
/** Levels of an opened file, measured once. */
export const levelsOf = (a: Audio) => { let l = levels.get(a); if (!l) { l = measure(a); levels.set(a, l); } return l; };

const num = (v: number, d = 1) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const dbText = (db: number, d = 1) => (Number.isFinite(db) ? `${db > 0 ? '+' : db < 0 ? '−' : ''}${num(Math.abs(db), d)} dB` : 'Silent');
const signed = (v: number, d = 1) => `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${num(Math.abs(v), d)}`;
export const dbfs = (db: number) => (Number.isFinite(db) ? `${signed(db)} dBFS` : 'Silent');
const lufs = (v: number) => (Number.isFinite(v) ? signed(v) : 'Silent');
const secs = (s: number) => `${num(s, s < 10 ? 2 : 1)} s`;
const lengthRow = (a: Audio): [string, string] => ['New length', clockTime(durationOf(a))];

// eslint-disable-next-line require-yield
function* quick(f: () => EffectOutcome): Work<EffectOutcome> { return f(); }

export const FADE: EffectSpec = {
  dropHint: 'Fades the sound in at the start and out at the end.',
  suffix: 'faded',
  options: [
    dec('fadeIn', 'Fade-in (seconds)', 0, 600, 2, 0.1),
    dec('fadeOut', 'Fade-out (seconds)', 0, 600, 3, 0.1),
    seg('curve', 'Curve', 'linear', [['linear', 'Linear'], ['exponential', 'Exponential'], ['equal', 'Equal power']]),
  ],
  note: 'Equal power sounds smooth for music; exponential suits long fade-outs.',
  process: (a, o) => quick(() => {
    const r = fade(a, Number(o.fadeIn), Number(o.fadeOut), String(o.curve) as Curve);
    const short = r.inSec + 1e-6 < Number(o.fadeIn) || r.outSec + 1e-6 < Number(o.fadeOut);
    return {
      audio: r.audio,
      stats: [['Fade-in', secs(r.inSec)], ['Fade-out', secs(r.outSec)], ['Length', clockTime(durationOf(a))]],
      message: short ? { tone: 'info', title: 'The fades were shortened', text: 'Together they were longer than the audio, so each was cut in proportion.' } : undefined,
    };
  }),
};

export const VOLUME: EffectSpec = {
  dropHint: 'Makes the sound louder or quieter, and warns before anything clips.',
  suffix: 'volume',
  options: [
    seg('unit', 'Change by', 'db', [['db', 'Decibels'], ['pct', 'Percent']]),
    dec('db', 'Gain', -60, 40, 6, 0.5, 'dB', (o) => o.unit !== 'pct'),
    dec('pct', 'Volume', 0, 1000, 150, 1, '%', (o) => o.unit === 'pct'),
    tog('limit', 'Limit peaks to stop clipping', false),
  ],
  note: '+6 dB is about twice the level; −6 dB about half.',
  process: function* (a, o) {
    const gain = o.unit === 'pct' ? Number(o.pct) / 100 : dbToGain(Number(o.db));
    const before = levelsOf(a);
    yield 0.1; // each whole-file pass gets its own slice, so long files do not stall the page
    const { audio, clipped } = applyGain(a, gain);
    yield 0.4;
    let held = 0;
    if (o.limit && clipped) held = yield* limit(audio, dbToGain(-0.3));
    yield 0.9;
    const after = measure(audio);
    const total = audio.channels.length * (audio.channels[0]?.length ?? 0);
    const share = total ? (clipped / total) * 100 : 0;
    let message: EffectOutcome['message'];
    if (gain === 0) message = { tone: 'info', title: 'This makes the audio silent', text: 'A volume of 0% leaves no sound.' };
    else if (clipped && !o.limit) message = { tone: 'warning', title: 'Some of the sound will clip', text: `${share < 0.01 ? 'Under 0.01' : num(share, 2)}% of samples go past full scale and would be cut off flat (shown in red). Lower the gain or turn on the limiter.` };
    else if (held) message = { tone: 'info', title: 'The limiter held back the loudest peaks', text: 'They were turned down just enough to stay under full scale.' };
    return {
      audio,
      stats: [['Gain', `${dbText(gainToDb(gain))} (${num(gain * 100, 0)}%)`], ['Peak before', dbfs(before.peakDb)], ['Peak after', dbfs(after.peakDb)]],
      message,
    };
  },
};

export const NORMALIZE: EffectSpec = {
  dropHint: 'Brings the sound to a set peak level or an approximate loudness.',
  suffix: 'normalized',
  options: [
    seg('mode', 'Target', 'peak', [['peak', 'Peak level'], ['loudness', 'Loudness']]),
    dec('peak', 'Peak level', -30, 0, -1, 0.1, 'dBFS', (o) => o.mode !== 'loudness'),
    dec('loud', 'Loudness target', -40, -5, -16, 0.5, 'LUFS (approx.)', (o) => o.mode === 'loudness'),
    tog('limit', 'Limit peaks to −1 dBFS', true, (o) => o.mode === 'loudness'),
  ],
  note: 'Loudness here is an estimate: the RMS level of the louder parts, without the frequency weighting of a real LUFS meter. −16 suits podcasts, −14 music streaming.',
  process: function* (a, o) {
    const before = levelsOf(a);
    if (!Number.isFinite(before.peakDb) || before.peak < 1e-6) {
      return { audio: a, message: { tone: 'danger', title: 'This file is silent', text: 'There is no sound to bring up.' } };
    }
    const mode = o.mode === 'loudness' ? 'loudness' : 'peak';
    const gain = normalizeGain(before, mode, Number(mode === 'peak' ? o.peak : o.loud));
    yield 0.1;
    const { audio, clipped } = applyGain(a, gain);
    yield 0.4;
    let held = 0;
    if (mode === 'loudness' && o.limit) held = yield* limit(audio, dbToGain(-1));
    yield 0.9;
    const after = measure(audio);
    let message: EffectOutcome['message'];
    if (mode === 'loudness' && !o.limit && clipped) message = { tone: 'warning', title: 'Some of the sound will clip', text: 'Reaching this loudness pushes peaks past full scale (shown in red). Turn on the limiter or choose a lower target.' };
    else if (held) message = { tone: 'info', title: 'The limiter held back the loudest peaks', text: 'So the loudness may end up a little under the target.' };
    return {
      audio,
      stats: [
        ['Gain applied', dbText(gainToDb(gain))],
        ['Peak', `${dbfs(before.peakDb)} → ${dbfs(after.peakDb)}`],
        ['Loudness (approx.)', `${lufs(before.loudDb)} → ${lufs(after.loudDb)} LUFS`],
      ],
      message,
    };
  },
};

export const SPEED: EffectSpec = {
  dropHint: 'Plays the sound faster or slower, like a tape: the pitch moves with it.',
  suffix: 'speed',
  delay: 250,
  options: [rng('speed', 'Speed', 0.25, 4, 1.5, '×', 0.05)],
  note: 'Faster also sounds higher, slower sounds lower. To keep the pitch, use the Audio Tempo Changer.',
  process: function* (a, o) {
    const speed = Number(o.speed);
    const audio = yield* changeSpeed(a, speed);
    const semis = 12 * Math.log2(speed);
    return { audio, stats: [['Speed', `${num(speed, 2)}×`], lengthRow(audio), ['Pitch', semis ? `${semis > 0 ? '+' : '−'}${num(Math.abs(semis))} semitones` : 'Unchanged']] };
  },
};

export const TEMPO: EffectSpec = {
  dropHint: 'Makes the sound faster or slower without changing its pitch.',
  suffix: 'tempo',
  delay: 400,
  options: [rng('tempo', 'Tempo', 50, 200, 125, '%', 1)],
  note: 'Works best from 70% to 150%. Further out, drums and sharp sounds can smear a little.',
  process: function* (a, o) {
    const tempo = Number(o.tempo) / 100;
    const audio = yield* changeTempo(a, tempo);
    return { audio, stats: [['Tempo', `${num(tempo * 100, 0)}%`], lengthRow(audio), ['Pitch', 'Unchanged']] };
  },
};

export const PITCH: EffectSpec = {
  dropHint: 'Moves the pitch up or down and keeps the length the same.',
  suffix: 'pitch',
  delay: 400,
  options: [rng('semi', 'Semitones', -12, 12, 2, '', 1), rng('cents', 'Fine tune', -100, 100, 0, ' cents', 1)],
  note: '12 semitones is one octave. Large shifts make voices sound unnatural.',
  process: function* (a, o) {
    const shift = Number(o.semi) + Number(o.cents) / 100;
    const audio = yield* shiftPitch(a, shift);
    const sign = shift > 0 ? '+' : shift < 0 ? '−' : '';
    return { audio, stats: [['Shift', shift ? `${sign}${num(Math.abs(shift), Number.isInteger(shift) ? 0 : 2)} semitones` : 'None'], ['Frequency', `×${num(2 ** (shift / 12), 3)}`], ['Length', 'Unchanged']] };
  },
};

export const SILENCE: EffectSpec = {
  dropHint: 'Finds quiet gaps and cuts them out, keeping a little space around the sound.',
  suffix: 'no-silence',
  options: [
    dec('threshold', 'Silence is quieter than', -90, -10, -45, 1, 'dBFS'),
    dec('min', 'Shortest gap to cut', 0.05, 30, 0.5, 0.05, 's'),
    dec('pad', 'Space to keep around sound', 0, 5, 0.1, 0.05, 's'),
  ],
  note: 'Raise the level (−35) for noisy recordings; lower it (−55) for quiet ones.',
  process: (a, o) => quick(() => {
    const r = removeSilence(a, Number(o.threshold), Number(o.min), Number(o.pad));
    const dur = durationOf(a);
    if (!r.removed.length) {
      return { audio: r.audio, stats: [['Removed', '0 s'], lengthRow(r.audio)], message: { tone: 'info', title: 'No silence found', text: `Nothing is quieter than ${o.threshold} dBFS for ${o.min} s or longer. Try a higher level or a shorter gap.` } };
    }
    return {
      audio: r.audio,
      marks: r.removed,
      stats: [['Removed', `${clockTime(r.removedSec)} (${num(dur ? (r.removedSec / dur) * 100 : 0, 0)}%)`], ['Gaps cut', String(r.removed.length)], lengthRow(r.audio)],
    };
  }),
};
