// Batch: developer playgrounds. Hands-on HTML and JavaScript playgrounds that run code in a sandbox, a hex
// viewer, an HTML minifier, and Base64 to and from files.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'dev', group: 'Playgrounds', rows: [
    ['HTML Playground', 'Write HTML, CSS and JavaScript and watch the page update as you type.', '', 'cat', 'custom', [
      ['Write your code', 'Type in the HTML, CSS and JavaScript boxes, or start from the example.'],
      ['Watch the preview', 'It updates as you type, with console messages and errors below it.'],
      ['Download the page', 'Save all three parts as one HTML file. Nothing is saved or sent anywhere.'],
    ]],
    ['JavaScript Playground', 'Run JavaScript in a sandbox and read its console output.', '', 'cat', 'custom', [
      ['Write or pick an example', 'Type JavaScript, or start from one of the examples.'],
      ['Run it', 'Press Run or Ctrl+Enter. The code runs in a sandbox inside this tab.'],
      ['Read the console', 'Logged values, errors with line numbers and the run time appear beside the code.'],
    ]],
  ] },
  { category: 'dev', group: 'Developer', rows: [
    ['HTML Minifier', 'Shrink HTML by removing comments, extra spaces and unneeded quotes.', 'HTML', 'cp', 'text'],
    ['File to Base64', 'Turn any file into Base64 text and a data URL.', '', 'cv', 'file', [
      ['Add your files', 'Drop them in or choose them. Each one is read in this tab.'],
      ['Encode', 'Each file gets its Base64 text and a data URL with its type.'],
      ['Copy what you need', 'Use the copy buttons. Nothing was uploaded.'],
    ]],
    ['Base64 to File', 'Turn Base64 text or a data URL back into a file you can save.', 'BASE64', 'cv', 'text'],
    ['Hex Viewer', 'Look inside any file byte by byte, as hex, text and numbers.', '', 'cat', 'custom', [
      ['Open a file', 'Any file works. It is read in small pieces, so big files open at once.'],
      ['Move around', 'Scroll, use the arrow keys, go to an offset or search for bytes or text.'],
      ['Inspect a byte', 'Select one to read it as numbers, a float or a character. Nothing is uploaded.'],
    ]],
  ] },
];
