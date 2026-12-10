// Opening and saving audio for the media-audio-edit batch, in the browser. WAV files are read by our own reader
// (exact samples, original rate); everything else goes through the browser's decoder (Web Audio), at the rate
// stored in the file, so nothing is converted unless asked. Saving is always WAV, written by our own encoder.
import { ToolError } from '@/engines/errors';
import { TooLong, clamp, decodeRate, readWavWork, runAsync, wavParts, type Audio, type BitDepth } from './media-audio-edit';

export const AUDIO_ACCEPT = 'audio/*,video/*,.mp3,.wav,.wave,.ogg,.oga,.opus,.flac,.m4a,.aac,.webm,.weba,.mp4,.m4v,.mov,.mkv';
export const AUDIO_LABEL = 'MP3, WAV, OGG, Opus, FLAC, M4A, AAC, WebM, or a video';
/** Larger files are refused before reading: decoding them would run the tab out of memory. */
export const MAX_FILE_BYTES = 1024 * 1024 * 1024;
/**
 * About half an hour of stereo at 48 kHz (690 MB as floats). Longer audio is refused after decoding: the tools
 * hold the original, the result and a copy for playback at once, and more than this runs a tab out of memory.
 */
export const MAX_SAMPLES = 1800 * 48000 * 2;

const TOO_LONG = 'This recording is longer than this tool can hold in memory (about half an hour of stereo, or an hour of mono). Split it into parts first.';

/** Decoded sound, plus the browser's own copy (reused for playback, so it is not copied again). */
export interface Decoded { audio: Audio; buffer?: AudioBuffer }

/** Opens an audio file (or the sound of a video) as samples. Throws a ToolError with a plain message. */
export async function decodeAudio(file: File, progress?: (f: number) => void): Promise<Decoded> {
  if (file.size > MAX_FILE_BYTES) throw new ToolError('too_large', 'This file is over 1 GB, which is more than a browser tab can decode. Try a shorter file.');
  if (file.size === 0) throw new ToolError('damaged_file', 'This file is empty.');
  const data = await file.arrayBuffer();
  const bytes = new Uint8Array(data);
  let wav: Audio | null;
  try { wav = await runAsync(readWavWork(bytes, MAX_SAMPLES), progress); }
  catch (e) { if (e instanceof TooLong) throw new ToolError('too_large', TOO_LONG); throw e; }
  if (wav) {
    if (!wav.channels[0]?.length) throw new ToolError('damaged_file', 'This WAV file has no sound in it.');
    return { audio: wav };
  }
  const rate = clamp(decodeRate(bytes) ?? 48000, 8000, 384000);
  if (typeof OfflineAudioContext === 'undefined') throw new ToolError('unsupported_format', 'This browser cannot decode audio. Try a recent Chrome, Edge, Firefox or Safari.');
  let buffer: AudioBuffer;
  try {
    const ctx = new OfflineAudioContext(1, 1, rate);
    buffer = await ctx.decodeAudioData(data);
  } catch {
    const video = /^video\//.test(file.type) || /\.(mp4|m4v|mov|mkv|webm)$/i.test(file.name);
    throw new ToolError('unsupported_format', video
      ? 'This browser cannot read the sound in this video. It may have no sound, or use a codec this browser does not play.'
      : 'This browser cannot decode this file. Try MP3, WAV, OGG, FLAC or M4A.');
  }
  if (!buffer.length) throw new ToolError('damaged_file', 'This file has no sound in it.');
  if (buffer.length * buffer.numberOfChannels > MAX_SAMPLES) throw new ToolError('too_large', TOO_LONG);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  return { audio: { sampleRate: buffer.sampleRate, channels }, buffer };
}

/** Saves audio as a WAV file, written in slices. */
export async function wavBlob(a: Audio, depth: BitDepth, progress?: (f: number) => void): Promise<Blob> {
  try {
    const parts = await runAsync(wavParts(a, depth), progress);
    return new Blob(parts as BlobPart[], { type: 'audio/wav' });
  } catch (e) {
    if (e instanceof RangeError) throw new ToolError('too_large', 'The result would be over 4 GB, the largest a WAV file can be. Choose 16-bit or a lower sample rate.');
    throw e;
  }
}

export const depthOf = (v: unknown): BitDepth => (v === '24' || v === 24 ? 24 : v === '32' || v === 32 ? 32 : 16);
export const depthLabel = (d: BitDepth) => (d === 32 ? '32-bit float' : `${d}-bit`);
