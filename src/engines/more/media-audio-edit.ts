// Engines for the one-step tools of src/tools/more/media-audio-edit.ts (file runner). The waveform tools are
// hands-on components in src/components/custom/more/. Everything is decoded, processed and saved in this tab.
import { plural, renamed, sel, seg, dec, type Engine, type Options, type Progress } from '../kit';
import { ToolError } from '../errors';
import { baseName } from '@/lib/format';
import { AUDIO_ACCEPT, AUDIO_LABEL, decodeAudio, depthOf, wavBlob } from './lib/media-audio-edit-decode';
import { changeChannels, channelName, clockTime, durationOf, join, resample, reverse, runAsync, toChannelCount, type Audio, type ChannelMode } from './lib/media-audio-edit';

export const DEPTH_CHOICES: [string, string][] = [['16', 'WAV, 16-bit'], ['24', 'WAV, 24-bit'], ['32', 'WAV, 32-bit float']];
const depth = () => sel('depth', 'Save as', '16', DEPTH_CHOICES);
const RATES: [string, string][] = [['8000', '8 kHz'], ['16000', '16 kHz'], ['22050', '22.05 kHz'], ['32000', '32 kHz'], ['44100', '44.1 kHz'], ['48000', '48 kHz'], ['96000', '96 kHz']];
const NOTE = 'Saves as WAV. MP3 output is not available.';
const hz = (r: number) => `${r.toLocaleString('en-US')} Hz`;

/** Decode (first 40%), work (to 80%), save (the rest). */
async function oneFile(file: File, o: Options, progress: Progress, work: (a: Audio) => Audio | Promise<Audio>, suffix: string) {
  const { audio } = await decodeAudio(file, (f) => progress(f * 0.4));
  progress(0.4);
  let out: Audio;
  try { out = await work(audio); }
  catch (e) { if (e instanceof RangeError) throw new ToolError('invalid_input', e.message); throw e; }
  progress(0.8);
  const blob = await wavBlob(out, depthOf(o.depth), (f) => progress(0.8 + f * 0.2));
  return { blob, name: suffix ? `${baseName(file.name)}-${suffix}.wav` : renamed(file, 'wav') };
}

export const FILE_ENGINES: Record<string, () => Engine> = {
  'audio-to-wav-converter': () => ({
    mode: 'each',
    accept: AUDIO_ACCEPT,
    acceptLabel: AUDIO_LABEL,
    options: [
      sel('rate', 'Sample rate', 'keep', [['keep', 'Keep the original'], ...RATES]),
      seg('channels', 'Channels', 'keep', [['keep', 'Keep'], ['1', 'Mono'], ['2', 'Stereo']]),
      depth(),
    ],
    action: (n) => `Convert ${plural(n, 'file')}`,
    note: `${NOTE} For a video, only the sound is kept.`,
    run: (file, o, progress) => oneFile(file, o, progress, async (a) => {
      let out = o.channels === 'keep' ? a : toChannelCount(a, Number(o.channels));
      if (o.rate !== 'keep' && Number(o.rate) !== out.sampleRate) out = await runAsync(resample(out, Number(o.rate)), (f) => progress(0.4 + f * 0.4));
      return out;
    }, ''),
  }),

  'reverse-audio': () => ({
    mode: 'each',
    accept: AUDIO_ACCEPT,
    acceptLabel: AUDIO_LABEL,
    options: [depth()],
    action: (n) => (n === 1 ? 'Reverse' : `Reverse ${n} files`),
    note: NOTE,
    run: (file, o, progress) => oneFile(file, o, progress, reverse, 'reversed'),
  }),

  'stereo-to-mono-converter': () => ({
    mode: 'each',
    accept: AUDIO_ACCEPT,
    acceptLabel: AUDIO_LABEL,
    options: [
      sel('mode', 'Change', 'mix', [['mix', 'Mix to mono'], ['left', 'Keep the left side (mono)'], ['right', 'Keep the right side (mono)'], ['swap', 'Swap left and right'], ['stereo', 'Make stereo from mono']]),
      depth(),
    ],
    action: (n) => `Convert ${plural(n, 'file')}`,
    note: `${NOTE} Mixing averages the sides, so nothing clips.`,
    run: (file, o, progress) => {
      const mode = String(o.mode) as ChannelMode;
      const suffix = { mix: 'mono', left: 'left', right: 'right', swap: 'swapped', stereo: 'stereo' }[mode] ?? 'mono';
      return oneFile(file, o, progress, (a) => changeChannels(a, mode), suffix);
    },
  }),

  'audio-joiner': () => ({
    mode: 'combine',
    minFiles: 2,
    maxFiles: 50,
    accept: AUDIO_ACCEPT,
    acceptLabel: AUDIO_LABEL,
    options: [
      seg('between', 'Between files', 'none', [['none', 'Nothing'], ['gap', 'Silence'], ['cross', 'Crossfade']]),
      dec('gap', 'Silence (seconds)', 0, 60, 1, 0.1, '', (o) => o.between === 'gap'),
      dec('cross', 'Crossfade (seconds)', 0.05, 20, 2, 0.05, '', (o) => o.between === 'cross'),
      sel('rate', 'Sample rate', 'auto', [['auto', 'Highest of the files'], ...RATES]),
      depth(),
    ],
    action: (n) => `Join ${n} files`,
    note: `${NOTE} Files are joined in the order shown; use the arrows to change it.`,
    run: async (files, o, progress) => {
      const clips: Audio[] = [];
      // Decoding takes the first half, matching rates and channels the next 40%.
      for (let i = 0; i < files.length; i++) {
        try {
          clips.push((await decodeAudio(files[i], (f) => progress(((i + f) / files.length) * 0.5))).audio);
        } catch (e) {
          if (e instanceof ToolError) throw new ToolError(e.code, `${files[i].name}: ${e.message}`);
          throw e;
        }
      }
      const rate = o.rate === 'auto' ? Math.max(...clips.map((c) => c.sampleRate)) : Number(o.rate);
      const count = Math.min(2, Math.max(...clips.map((c) => c.channels.length)));
      const ready: Audio[] = [];
      for (let i = 0; i < clips.length; i++) {
        const c = toChannelCount(clips[i], count);
        ready.push(c.sampleRate === rate ? c : await runAsync(resample(c, rate), (f) => progress(0.5 + ((i + f) / clips.length) * 0.4)));
        clips[i] = undefined as unknown as Audio; // let the decoded copy go
      }
      const out = join(ready, o.between === 'gap' ? Number(o.gap) : 0, o.between === 'cross' ? Number(o.cross) : 0);
      progress(0.9);
      const blob = await wavBlob(out, depthOf(o.depth), (f) => progress(0.9 + f * 0.1));
      return {
        outputs: [{ blob, name: `${baseName(files[0].name)}-joined.wav` }],
        info: { rows: [['Files joined', String(files.length)], ['Length', clockTime(durationOf(out))], ['Sample rate', hz(rate)], ['Channels', channelName(count)]] },
      };
    },
  }),
};
