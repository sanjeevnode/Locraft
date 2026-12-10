// Batch: design-css. Hands-on CSS generators (settings, a live preview and the CSS to copy) and a CSS formatter.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

type Steps = [string, string][];
const steps = (what: string, extra: string, presets = true): Steps => [
  ['Set it up', `Change ${what} with the sliders${presets ? ', or start from a preset' : ''}.`],
  ['Watch the preview', extra],
  ['Copy the CSS', 'Copy the code under the preview into your stylesheet.'],
];

export const sections: MoreSection[] = [
  { category: 'design', group: 'CSS generators', rows: [
    ['Gradient Generator', 'Build linear, radial and conic CSS gradients with as many colour stops as you like.', '', 'cat', 'custom', [
      ['Add colour stops', 'Click the bar to add a stop, and drag stops to move them.'],
      ['Pick a type', 'Choose linear, radial or conic, and set the angle or centre.'],
      ['Copy or save', 'Copy the CSS, or save the gradient as a PNG at any size.'],
    ]],
    ['Mesh Gradient Generator', 'Blend soft coloured points into a mesh-style background made of CSS gradients.', '', 'cat', 'custom', [
      ['Place the colours', 'Drag the points on the preview, or randomise them.'],
      ['Tune the blend', 'Pick each colour and how far the colours spread.'],
      ['Copy or save', 'Copy the CSS, or save the background as a PNG.'],
    ]],
    ['Box Shadow Generator', 'Stack box shadows with offset, blur, spread, colour and inset, previewed on a card.', '', 'cat', 'custom', steps('each shadow layer', 'The card shows every layer as you change it.')],
    ['Text Shadow Generator', 'Layer text shadows for glows, long shadows, outlines and neon text.', '', 'cat', 'custom', steps('each shadow layer', 'Type your own words and see the shadow on them.')],
    ['Border Radius Generator', 'Round each corner on its own, including elliptical corners, in px or percent.', '', 'cat', 'custom', steps('each corner', 'Link the corners to change them all at once.', false)],
    ['CSS Blob Generator', 'Make random organic blob shapes as CSS border-radius or as an SVG file.', '', 'cat', 'custom', [
      ['Make a shape', 'Press Randomise until you like the blob.'],
      ['Colour it', 'Choose a solid colour or a two-colour gradient.'],
      ['Copy or save', 'Copy the CSS, or save the smooth SVG version.'],
    ]],
    ['CSS Button Generator', 'Design a button with hover, pressed and keyboard focus styles, and copy its CSS.', '', 'cat', 'custom', [
      ['Style the button', 'Set its size, colours, border, shadow and text.'],
      ['Try every state', 'Hover, press and tab to the preview button, or pin one state.'],
      ['Copy the CSS', 'Copy the rules for the button and all its states.'],
    ]],
    ['Glassmorphism Generator', 'Make a frosted glass panel with backdrop blur over a gradient or your own photo.', '', 'cat', 'custom', [
      ['Choose a background', 'Pick a gradient, or open a photo. It stays on your device.'],
      ['Frost the glass', 'Set the blur, transparency, saturation, border and corners.'],
      ['Copy the CSS', 'The code includes the -webkit- prefix for Safari.'],
    ]],
    ['Neumorphism Generator', 'Make soft, extruded flat, concave, convex or pressed shapes from one base colour.', '', 'cat', 'custom', steps('the shape and light', 'The shape and its page share the base colour.', false)],
    ['Neo-Brutalism Generator', 'Style bold buttons and cards with thick borders and hard offset shadows.', '', 'cat', 'custom', steps('the borders, shadow and colours', 'Press the button in the preview to see the pressed state.')],
    ['CSS Pattern Generator', 'Make stripes, dots, grids, checks and other repeating patterns in pure CSS.', '', 'cat', 'custom', [
      ['Pick a pattern', 'Choose from stripes, dots, grids, checks and more.'],
      ['Set the look', 'Choose two colours, the size and the opacity.'],
      ['Copy the CSS', 'The pattern is made of gradients, with no image files.'],
    ]],
    ['CSS Noise Generator', 'Add film grain to backgrounds with an SVG noise filter as a CSS data URI.', '', 'cat', 'custom', [
      ['Tune the grain', 'Set how fine and how strong the grain is.'],
      ['Tint it', 'Keep it grey, or give it a colour, over your background.'],
      ['Copy or save', 'Copy the CSS, or save one tile as a PNG.'],
    ]],
  ] },
  { category: 'dev', group: 'Developer', rows: [
    ['CSS Formatter', 'Tidy messy or minified CSS with clean indentation and one rule per block.', 'CSS', 'ad', 'text'],
  ] },
];
