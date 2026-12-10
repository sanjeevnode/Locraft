// Batch: media audio make. Hands-on audio tools (src/components/custom/more/): look inside sound files, draw them,
// make tones and noise, keep time and record. Everything uses Web Audio on the device; nothing is uploaded.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'media', group: 'Audio tools', rows: [
    ['Audio Inspector', 'See the format, length, tags and loudness of an audio file.', 'MP3,WAV,OGG,M4A,FLAC', 'cat', 'custom', [
      ['Open an audio file', 'Choose it or drop it in. It is read in this tab and never uploaded.'],
      ['Read the details', 'The format, sample rate, bitrate and tags come from the file’s own header.'],
      ['Check the levels', 'Peak, RMS and clipped samples are measured from the decoded sound.'],
    ]],
    ['Waveform Viewer', 'Draw the waveform of a sound file, zoom in, play it and save it as an image.', 'MP3,WAV,OGG,M4A,FLAC', 'cat', 'custom', [
      ['Open an audio file', 'It is decoded in this tab. Nothing is uploaded.'],
      ['Zoom and play', 'Zoom in on any part, click to move the cursor and press Space to play.'],
      ['Save the picture', 'Pick colours and a size, then download a PNG or an SVG.'],
    ]],
    ['Audio Spectrogram', 'See which frequencies a recording holds over time, with a pitch line.', 'MP3,WAV,OGG,M4A,FLAC', 'cat', 'custom', [
      ['Open an audio file', 'The spectrogram is worked out in this tab, a piece at a time.'],
      ['Adjust the view', 'Pick the FFT size, a linear or log scale, colours and the dB range.'],
      ['Point and save', 'Point at any spot to read its frequency, then download a PNG.'],
    ]],
    ['Tone Generator', 'Play a steady test tone at any frequency and save it as a WAV file.', '', 'cat', 'custom', [
      ['Choose a tone', 'Pick the wave shape and type a frequency, or jump to a note.'],
      ['Play it', 'Start at a low volume. Changes are heard while it plays.'],
      ['Save it', 'Set a length and download a WAV file made on this device.'],
    ]],
    ['Noise Generator', 'Play white, pink or brown noise, with a sleep timer and WAV download.', '', 'cat', 'custom', [
      ['Pick a colour', 'White is bright, pink is softer and brown is a deep rumble.'],
      ['Set a timer', 'The noise can fade out by itself after the time you choose.'],
      ['Save a copy', 'Download a WAV of the length you need. Nothing is uploaded.'],
    ]],
    ['DTMF Tone Generator', 'Play the dual tones of a phone keypad and save a dialled number as WAV.', '', 'cat', 'custom', [
      ['Press the keys', 'Click the keypad or type digits to hear each tone.'],
      ['Play a sequence', 'Type a number, set the tone and gap lengths, and play it.'],
      ['Save it', 'Download the dialled sequence as a WAV file.'],
    ]],
    ['Frequency Sweep Generator', 'Sweep a tone from one frequency to another to test speakers and ears.', '', 'cat', 'custom', [
      ['Set the range', 'Choose the start and end frequency, the length and a linear or log sweep.'],
      ['Start quietly', 'Keep the volume low at first, then raise it slowly.'],
      ['Save it', 'Download the sweep as a WAV file made on this device.'],
    ]],
    ['Metronome', 'Keep time with an accurate click, tap tempo, accents and subdivisions.', '', 'cat', 'custom', [
      ['Set the tempo', 'Type the BPM, use the slider or tap the beat with T.'],
      ['Pick the metre', 'Choose the time signature, accents and subdivisions.'],
      ['Press Start', 'Or press Space. The clicks are timed by the audio clock.'],
    ]],
    ['Voice Recorder', 'Record your voice with the microphone and save it as WebM or WAV.', '', 'cat', 'custom', [
      ['Choose a microphone', 'Your browser asks first. The recording stays in this tab.'],
      ['Record', 'Pause and resume as often as you like, and watch the level.'],
      ['Play and save', 'Listen back, then download it as WebM or WAV.'],
    ]],
    ['Microphone Test', 'Check that your microphone works, see its level and hear a short sample.', '', 'cat', 'custom', [
      ['Start the test', 'Your browser asks to use the microphone. Nothing is uploaded.'],
      ['Watch the level', 'Speak and watch the meter and the waveform move.'],
      ['Hear yourself', 'Record five seconds and play it back.'],
    ]],
  ] },
];
