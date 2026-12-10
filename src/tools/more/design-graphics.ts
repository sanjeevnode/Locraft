// Batch: design graphics. Background, pattern, noise and placeholder image makers, four SVG tools and a font previewer.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, optional "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'design', group: 'Graphics', rows: [
    ['Background Generator', 'Make wallpapers at any size, from soft gradients to low-poly triangles.', '', 'cat', 'custom', [
      ['Pick a style and size', 'Choose gradient, mesh, noise, waves, blobs or low-poly, and a screen size.'],
      ['Make it yours', 'Set the colours, or press Randomise for a new look from a new seed.'],
      ['Download it', 'Save it as a PNG or JPG made at full size on this device.'],
    ]],
    ['Pattern Generator', 'Design seamless pattern tiles and use them as SVG, PNG or CSS.', '', 'cat', 'custom', [
      ['Choose a pattern', 'Dots, stripes, grid, checks, waves, triangles, hexagons, plus signs or circles.'],
      ['Adjust it', 'Set the colours, size, stroke and turn, and watch the tiles repeat.'],
      ['Use it', 'Download one tile as SVG or PNG, or copy the CSS for a background.'],
    ]],
    ['Noise Texture Generator', 'Make a grain texture over a base colour, tileable if you need it.', '', 'cat', 'custom', [
      ['Set the grain', 'Choose a base colour, then the amount, size and colour of the grain.'],
      ['Check the edges', 'The preview repeats the texture, so a tileable one shows no seams.'],
      ['Download it', 'Save the texture as a PNG at the size you chose.'],
    ]],
    ['Placeholder Image Generator', 'Make placeholder images of any size with a label, as PNG, JPG, WebP or SVG.', '', 'cat', 'text', [
      ['Pick a size', 'Choose a common size, or set your own width and height.'],
      ['Set the look', 'Change the colours, the label and the format.'],
      ['Use it', 'Download the image, or copy it as a data URI.'],
    ]],
  ] },
  { category: 'design', group: 'SVG', rows: [
    ['SVG Viewer', 'Open or paste an SVG and look at it safely, with zoom and backgrounds.', 'SVG', 'cat', 'custom', [
      ['Open or paste', 'Drop an SVG file here, or paste its code.'],
      ['Look closely', 'Zoom in, fit it to the window and switch the background behind it.'],
      ['Nothing runs', 'It is shown as a picture, so scripts inside the file cannot run.'],
    ]],
    ['SVG Inspector', 'See what an SVG contains: sizes, elements, colours, fonts and anything risky.', 'SVG', 'cat', 'text'],
    ['SVG Optimizer', 'Make SVG files smaller without changing how they look.', 'SVG', 'cp', 'custom', [
      ['Open or paste', 'Drop an SVG file here, or paste its code.'],
      ['Compare', 'See the size before and after, with both versions side by side.'],
      ['Download it', 'Save the smaller SVG, or copy its code.'],
    ]],
    ['SVG to Data URI', 'Turn an SVG into a data URI and a CSS background you can paste anywhere.', 'SVG', 'cat', 'text'],
  ] },
  { category: 'design', group: 'Fonts', rows: [
    ['Font Preview', 'Open font files and preview your own text at any size, weight and width.', 'TTF,OTF,WOFF,WOFF2', 'cat', 'custom', [
      ['Open your fonts', 'Drop one or more TTF, OTF, WOFF or WOFF2 files here.'],
      ['Type and compare', 'Preview your own text at the sizes, line height and weights you choose.'],
      ['Read the details', 'See the family, style, version, glyph count and every character.'],
    ]],
  ] },
];
