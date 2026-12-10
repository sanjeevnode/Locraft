// Batch: media video. Hands-on video editors that play the file and record a new one in the browser
// (src/components/custom/more/), and a metadata reader (file runner).
// Each row: name, one-line description, formats, tile code, runner.
import type { MoreSection } from '../registry';

const F = 'MP4,WEBM,MOV';
// The editors make a new file by playing the video, so their steps say so.
const EDIT: [string, string][] = [
  ['Open your video', 'Choose it from your device or drop it in. It stays in this tab.'],
  ['Set it up and preview', 'Press Play to check the result before you export.'],
  ['Export and download', 'The new file is made at playback speed, then saved to your device.'],
];

export const sections: MoreSection[] = [
  { category: 'media', group: 'Edit video', rows: [
    ['Video Trimmer', 'Cut a video down to the part you want, on a timeline.', F, 'sp', 'custom', EDIT],
    ['Video Cropper', 'Crop a video to a wide, tall, square or custom frame.', F, 'cr', 'custom', EDIT],
    ['Video Resizer', 'Change a video to 1080p, 720p or any width or height.', F, 'ad', 'custom', EDIT],
    ['Video Rotator', 'Turn a video sideways or upside down, or flip it.', F, 'rt', 'custom', EDIT],
    ['Video Speed Changer', 'Slow a video down or speed it up, with or without sound.', F, 'ad', 'custom', EDIT],
    ['Mute Video', 'Remove the sound from a video and keep the picture.', F, 'ad', 'custom', EDIT],
    ['Video Compressor', 'Make a video file smaller by quality or target size.', F, 'cp', 'custom', EDIT],
    ['Video Converter', 'Convert a video to WebM or MP4 in your browser.', F, 'cv', 'custom', EDIT],
    ['Extract Audio from Video', 'Save the soundtrack of a video as a WAV file.', `${F},WAV`, 'ex', 'custom', [
      ['Open your video', 'Choose it from your device or drop it in. It stays in this tab.'],
      ['Save the sound', 'The soundtrack is decoded on your device, usually in seconds.'],
      ['Download the WAV', 'It opens in any music player or audio editor.'],
    ]],
    ['Video Metadata', 'See the length, size, codecs, frame rate and tracks of a video.', F, 'cat', 'file'],
  ] },
];
