// Batch: image mockups. Hands-on tools that put a screenshot in a frame drawn with canvas shapes (no bundled
// artwork, no logos), plus Code to Image, an image viewer and a webcam photo booth. Each tool is
// src/components/custom/more/<slug>.tsx; the drawing lives in src/engines/more/lib/image-mockups-*.ts.
import type { MoreSection } from '../registry';

const SHOT = 'PNG,JPG,WEBP';
const frameSteps = (what: string): [string, string][] => [
  ['Open a screenshot', 'Drop it in, choose it, or paste it with Ctrl+V. It stays on your device.'],
  [`Style the ${what}`, 'Change the settings beside the preview. It updates as you go.'],
  ['Download a PNG', 'Choose 1× or 2× and save. Nothing is uploaded.'],
];

export const sections: MoreSection[] = [
  { category: 'image', group: 'Mockups and frames', rows: [
    ['Browser Mockup', 'Put a screenshot in a browser window with your own address and tabs.', SHOT, 'cat', 'custom', frameSteps('window')],
    ['Phone Mockup', 'Show a screenshot on a generic phone, upright or turned sideways.', SHOT, 'cat', 'custom', frameSteps('phone')],
    ['Tablet Mockup', 'Show a screenshot on a generic tablet with a bezel colour you choose.', SHOT, 'cat', 'custom', frameSteps('tablet')],
    ['Laptop Mockup', 'Show a screenshot on the screen of a generic laptop.', SHOT, 'cat', 'custom', frameSteps('laptop')],
    ['macOS Window Frame', 'Frame a screenshot in a macOS-style window with a title bar.', SHOT, 'cat', 'custom', frameSteps('window')],
    ['Windows Window Frame', 'Frame a screenshot in a Windows 11-style window with a title bar.', SHOT, 'cat', 'custom', frameSteps('window')],
    ['Screenshot Beautifier', 'Add a background, padding, rounded corners and a shadow to a screenshot.', SHOT, 'cat', 'custom', frameSteps('frame')],
    ['Code to Image', 'Turn code into a highlighted picture for slides, posts and docs.', '', 'cat', 'custom', [
      ['Paste your code', 'Choose its language. The colours come from a highlighter that runs in this tab.'],
      ['Pick a look', 'Choose a theme, a window frame, line numbers and a background.'],
      ['Download it', 'Save a PNG at 1× or 2×, or an SVG. Nothing is sent anywhere.'],
    ]],
    ['Image Viewer', 'Open pictures to zoom, pan, rotate and see their camera details.', 'JPG,PNG,WEBP,GIF,AVIF,BMP,SVG', 'cat', 'custom', [
      ['Open pictures', 'Drop one or many. HEIC and TIFF photos open too.'],
      ['Look closely', 'Zoom with the wheel or buttons, drag to move, and use the arrow keys to go through them.'],
      ['See the details', 'Size, type, camera and date are read from the file on your device.'],
    ]],
    ['Webcam Photo', 'Take photos with your camera, with a countdown, and save them as PNG or JPG.', '', 'cat', 'custom', [
      ['Start the camera', 'Allow the browser to use it. Choose a camera if you have more than one.'],
      ['Take photos', 'Use the countdown to get ready. Each photo is added to a strip you can pick from.'],
      ['Download the ones you like', 'Save as PNG or JPG. Nothing is uploaded, and the camera stops when you leave.'],
    ]],
  ] },
];
