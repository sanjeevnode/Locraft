// Batch: pdf-more. Page layout (N-up, booklets), inspectors, a viewer, presentation mode, converters,
// and two folder tools. Each row: name, one-line description, formats ('' for no file), tile code, runner, own steps.
import type { HowTo, MoreSection } from '../registry';

const REPORT: HowTo = [
  ['Open a PDF', 'Choose it from your device or drop it in. It is read in this tab.'],
  ['Read the report', 'Every page is checked. Problems are listed first.'],
  ['Copy or download', 'Copy the table, or save it as a TSV file for a spreadsheet.'],
];

export const sections: MoreSection[] = [
  { category: 'pdf', group: 'Pages', rows: [
    ['N-up PDF', 'Print 2, 4, 6, 8, 9 or 16 PDF pages on each sheet of paper.', 'PDF', 'mg', 'file'],
    ['PDF Booklet Maker', 'Reorder pages so a double-sided print folds into a booklet.', 'PDF', 'sp', 'file'],
  ] },
  { category: 'pdf', group: 'Inspect', rows: [
    ['PDF Page Size Checker', 'See the paper size, orientation and boxes of every PDF page.', 'PDF', 'cr', 'custom', REPORT],
    ['PDF Font Inspector', 'List the fonts in a PDF and find the ones that are not embedded.', 'PDF', 'cat', 'custom', REPORT],
    ['PDF Size Analyzer', 'Find out what makes a PDF large: images, fonts or page content.', 'PDF', 'cp', 'custom', REPORT],
    ['PDF Color Space Inspector', 'Check whether a PDF uses RGB, CMYK, grey or spot colours.', 'PDF', 'ad', 'custom', REPORT],
  ] },
  { category: 'pdf', group: 'View', rows: [
    ['PDF Viewer', 'Read a PDF with thumbnails, zoom, search and selectable text.', 'PDF', 'cat', 'custom', [
      ['Open a PDF', 'Choose it from your device or drop it in. It is read in this tab.'],
      ['Read and search', 'Zoom, rotate, jump to a page or find words.'],
      ['Use the keyboard', 'Arrow keys and Page Up or Page Down move between pages.'],
    ]],
    ['PDF Presentation Mode', 'Present a PDF full screen, with a timer and a preview of the next slide.', 'PDF', 'cat', 'custom', [
      ['Open your slides', 'Choose a PDF from your device. It stays in this tab.'],
      ['Go full screen', 'Arrow keys, Space or a click move to the next slide.'],
      ['Keep track', 'The timer runs while you talk. Press B for a black screen.'],
    ]],
  ] },
  { category: 'pdf', group: 'Conversion', rows: [
    ['PDF to HTML', 'Turn the text and links of a PDF into a clean web page.', 'PDF,HTML', 'cv', 'custom', [
      ['Open a PDF', 'Choose it from your device or drop it in. It is read in this tab.'],
      ['Check the preview', 'Headings, paragraphs, lists and links are rebuilt from the text.'],
      ['Download', 'Save the page as one HTML file. Nothing was uploaded.'],
    ]],
    ['Word to PDF', 'Turn a Word document into a PDF with your choice of page size and font.', 'DOCX,PDF', 'cv', 'file'],
    ['Excel to PDF', 'Print spreadsheet tables to a PDF, with headers repeated on every page.', 'XLSX,PDF', 'cv', 'file'],
  ] },
  { category: 'archive', group: 'Files', rows: [
    ['Duplicate File Finder', 'Find identical files in a folder and see how much space they take.', '', 'cat', 'custom', [
      ['Choose a folder', 'Or pick many files. Nothing is uploaded or changed.'],
      ['Wait for the check', 'Files of the same size are compared by their contents.'],
      ['Review the groups', 'See every copy and its path, then export the list as CSV.'],
    ]],
    ['Folder Overview', 'See what fills a folder: file types, largest files and a tree.', '', 'cat', 'custom', [
      ['Choose a folder', 'Only names and sizes are read, never the contents.'],
      ['Read the overview', 'File types, the largest files and the deepest paths.'],
      ['Export', 'Save the full list as CSV or copy the tree.'],
    ]],
  ] },
];
