// Batch: media GIF and capture. GIF making and frame tools, and screen and camera recorders. Every tool is hands-on
// (src/components/custom/more/<slug>.tsx). The GIF encoder and decoder are in src/engines/more/lib/media-gif-capture-gif.ts.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'media', group: 'GIF and frames', rows: [
    ['Video to GIF', 'Turn a short part of a video into an animated GIF.', 'MP4,WEBM,MOV', 'cv', 'custom'],
    ['GIF Maker', 'Put images together into an animated GIF with your own timing.', 'JPG,PNG,WEBP', 'cat', 'custom'],
    ['Video Frame Extractor', 'Save still frames from a video as PNG or JPG images.', 'MP4,WEBM,MOV', 'cat', 'custom'],
    ['Video Thumbnail Sheet', 'Make one image showing a grid of frames from a video.', 'MP4,WEBM,MOV', 'cat', 'custom'],
    ['GIF Frame Extractor', 'Split an animated GIF into its frames and save them as PNG.', 'GIF', 'cat', 'custom'],
  ] },
  { category: 'media', group: 'Record', rows: [
    ['Screen Recorder', 'Record your screen, a window or a tab, with sound if you like.', '', 'cat', 'custom', [
      ['Choose what to share', 'Pick the screen, a window or a tab, and turn the microphone on if you need it.'],
      ['Record', 'Pause and resume as you go. Stop sharing or press Stop to finish.'],
      ['Download the video', 'Watch it here, then save it. Nothing is uploaded.'],
    ]],
    ['Webcam Recorder', 'Record a video from your camera and microphone in the browser.', '', 'cat', 'custom', [
      ['Allow the camera', 'Choose the camera, microphone and resolution you want.'],
      ['Record', 'Pause and resume as you go, and press Stop when you are done.'],
      ['Download the video', 'Watch it here, then save it. Nothing is uploaded.'],
    ]],
    ['Camera Test', 'Check that your camera works and see its real resolution and frame rate.', '', 'cat', 'custom', [
      ['Allow the camera', 'Your browser asks first. Nothing is recorded or sent anywhere.'],
      ['Check the picture', 'See the resolution, frame rate and which way the camera faces.'],
      ['Take a snapshot', 'Save a still image if you like. The camera stops when you leave.'],
    ]],
  ] },
];
