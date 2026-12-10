// Batch: media audio edit. Audio editing in the browser: decoded with Web Audio, processed by our own code,
// saved as WAV by our own encoder. Waveform tools are hands-on (src/components/custom/more/); one-step tools use
// the file runner. Each row: name, one-line description, formats, tile code, runner.
import type { MoreSection } from '../registry';

const F = 'MP3,WAV,OGG,M4A,FLAC';

export const sections: MoreSection[] = [
  { category: 'media', group: 'Edit audio', rows: [
    ['Audio Trimmer', 'Cut a clip out of an audio file by dragging its start and end.', F, 'cat', 'custom'],
    ['Audio Joiner', 'Join several audio files into one WAV, with gaps or crossfades.', F, 'mg', 'file'],
    ['Audio to WAV Converter', 'Turn audio, or the sound of a video, into WAV files.', F, 'cv', 'file'],
    ['Audio Fade In and Out', 'Add a smooth fade-in and fade-out to the start and end of audio.', F, 'ad', 'custom'],
    ['Audio Volume Changer', 'Make audio louder or quieter in decibels or percent, with a clipping check.', F, 'ad', 'custom'],
    ['Audio Normalizer', 'Bring audio to a set peak level or an approximate loudness.', F, 'ad', 'custom'],
    ['Audio Speed Changer', 'Speed audio up or slow it down, tape-style, from 0.25× to 4×.', F, 'cat', 'custom'],
    ['Audio Tempo Changer', 'Change how fast audio plays while keeping its pitch the same.', F, 'cat', 'custom'],
    ['Audio Pitch Shifter', 'Raise or lower the pitch of audio in semitones, keeping its length.', F, 'cat', 'custom'],
    ['Reverse Audio', 'Turn audio around so it plays backwards, from the end to the start.', F, 'cat', 'file'],
    ['Remove Silence', 'Cut quiet gaps out of recordings, keeping a little space around the sound.', F, 'cat', 'custom'],
    ['Stereo to Mono Converter', 'Mix stereo to mono, keep one side, swap sides or make stereo.', F, 'cv', 'file'],
  ] },
];
