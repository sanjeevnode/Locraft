// Batch: image effects. Filters and looks for photos, one tool each, plus a hands-on picker that shows them all.
import type { MoreSection } from '../registry';

const IMG = 'JPG,PNG,WEBP,AVIF,BMP,GIF';

export const sections: MoreSection[] = [
  { category: 'image', group: 'Effects', rows: [
    ['Image Effects', 'Preview every effect on your photo, pick one, tune it and save.', 'JPG,PNG,WEBP', 'ad', 'custom'],
    ['Invert Colors', 'Turn a picture into its negative, fully or partly.', IMG, 'ad', 'file'],
    ['Sepia Filter', 'Give photos the warm brown tone of old prints.', IMG, 'ad', 'file'],
    ['Black and White Threshold', 'Make every pixel pure black or white, with an automatic cutoff.', IMG, 'ad', 'file'],
    ['Posterize Image', 'Cut each colour channel down to a few flat levels.', IMG, 'ad', 'file'],
    ['Solarize Effect', 'Invert the bright tones of a photo for a darkroom look.', IMG, 'ad', 'file'],
    ['Duotone Effect', 'Recolour a photo with two colours, from presets or your own.', IMG, 'ad', 'file'],
    ['Edge Detection', 'Trace the outlines in a picture with the Sobel operator.', IMG, 'ad', 'file'],
    ['Emboss Effect', 'Make a picture look pressed into metal or paper.', IMG, 'ad', 'file'],
    ['Film Grain Effect', 'Add fine or coarse film-like grain to photos.', IMG, 'ad', 'file'],
    ['Vignette Effect', 'Darken or tint the edges of a photo to draw the eye in.', IMG, 'ad', 'file'],
    ['Halftone Effect', 'Turn a photo into printed dots, in black or four colours.', IMG, 'ad', 'file'],
    ['Pencil Sketch Effect', 'Turn a photo into a soft pencil drawing.', IMG, 'ad', 'file'],
    ['Pixelate Image', 'Turn a whole picture into large square blocks.', IMG, 'ad', 'file'],
    ['Color Blindness Simulator', 'See a picture roughly as people with colour blindness see it.', IMG, 'cat', 'file'],
    ['Image to ASCII Art', 'Draw a picture with text characters, as plain text or coloured HTML.', 'JPG,PNG,WEBP,TXT', 'cv', 'custom'],
  ] },
];
