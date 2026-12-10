// Batch: design calculators. Colour contrast and palettes, type and spacing scales, CSS sizes, ratios and print sizes.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'design', group: 'Colour', rows: [
    ['Contrast Checker', 'Check text and background colours against WCAG 2.2 contrast levels.', '', 'cat', 'custom', [
      ['Pick two colours', 'Type a hex, rgb() or hsl() code, or use the colour pickers.'],
      ['Read the result', 'See the contrast ratio, each WCAG level and a live text sample.'],
      ['Fix a fail', 'Use the nearest text colour that passes AA with one click.'],
    ]],
    ['Palette Generator', 'Build colour harmonies and a 50 to 950 shade scale from one colour.', '', 'cat', 'custom', [
      ['Choose a base colour', 'Type a colour code or use the picker.'],
      ['See the palette', 'Harmonies and a shade scale built in OKLCH appear at once.'],
      ['Export it', 'Copy or download CSS variables, a Tailwind config or JSON.'],
    ]],
  ] },
  { category: 'design', group: 'Sizes and type', rows: [
    ['Type Scale Generator', 'Make a modular type scale from a base size and a ratio.', '', 'cat', 'custom', [
      ['Set a base and ratio', 'Choose a named ratio or type your own.'],
      ['Preview each step', 'Every size is drawn with your own sample text.'],
      ['Copy the CSS', 'Take the sizes as CSS variables in rem or px.'],
    ]],
    ['CSS Clamp Generator', 'Make a fluid clamp() size that grows between two screen widths.', '', 'cat', 'text'],
    ['PX to REM Converter', 'Convert pixels to rem and em and back, with your root size.', '', 'cat', 'text'],
    ['Viewport Unit Converter', 'Convert vw, vh, svh, lvh and dvh to pixels and back.', '', 'cat', 'text'],
    ['Spacing Scale Generator', 'Build a spacing scale as CSS variables or a Tailwind config.', '', 'cat', 'custom', [
      ['Pick a scale', 'Choose linear, 4-point, 8-point, t-shirt sizes or your own steps.'],
      ['Check the bars', 'Each step is drawn to size so the rhythm is easy to see.'],
      ['Export it', 'Copy or download CSS variables or a Tailwind spacing config.'],
    ]],
    ['8pt Grid Calculator', 'Snap one value or a list of values to a 4 or 8 point grid.', '', 'cat', 'text'],
    ['Golden Ratio Calculator', 'Split a length by the golden ratio for layouts and type sizes.', '', 'cat', 'text'],
    ['Aspect Ratio Calculator', 'Simplify a ratio, scale to a new size and get the CSS.', '', 'cat', 'text'],
    ['DPI and Print Size Calculator', 'Work out print size, DPI or pixels needed for a sharp print.', '', 'cat', 'text'],
  ] },
];
