// Batch: developer encodings and Unicode tools, plus the find-and-extract regex tools for text.
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'dev', group: 'Encoding', rows: [
    ['Base32 Converter', 'Encode text as Base32 or Base32hex, or decode it back to text.', 'TXT,BASE32', 'cv', 'text'],
    ['Hex Encoder', 'Turn text into the hex values of its UTF-8 bytes.', 'TXT,HEX', 'cv', 'text'],
    ['Hex Decoder', 'Turn hex bytes back into readable UTF-8 text.', 'HEX,TXT', 'cv', 'text'],
    ['Text to Binary', 'Convert text to 8-bit binary bytes, or binary back to text.', 'TXT,BINARY', 'cv', 'text'],
    ['Text to Octal', 'Convert text to octal byte values, or octal back to text.', 'TXT,OCTAL', 'cv', 'text'],
    ['Text to ASCII Codes', 'Convert characters to their decimal codes, or codes back to characters.', 'TXT,ASCII', 'cv', 'text'],
    ['Text to Unicode Code Points', 'Convert text to U+ code points, or code points back to text.', 'TXT,UNICODE', 'cv', 'text'],
    ['Unicode Escape Converter', 'Turn characters into JavaScript, CSS or HTML escapes, and read them back.', 'TXT,UNICODE', 'cv', 'text'],
    ['Unicode Character Inspector', 'See the code points, names, categories and bytes of every character.', 'TXT,UNICODE', 'sc', 'text'],
    ['Whitespace Visualizer', 'Reveal tabs, non-breaking spaces and hidden characters in any text.', 'TXT', 'sc', 'text'],
    ['ASCII Table', 'All 128 ASCII characters with their decimal, hex, octal and binary codes.', '', 'cat', 'text', [
      ['Pick what to show', 'All 128 characters, only the printable ones, or only the control codes.'],
      ['Read across a row', 'Each character has its code in decimal, hex, octal and binary, and its name.'],
      ['Copy or download', 'The table copies or downloads as TSV, ready for a spreadsheet.'],
    ]],
    ['Morse Code Translator', 'Translate text to International Morse code and back, as dots and dashes.', 'TXT,MORSE', 'cv', 'text'],
    ['ROT13 Cipher', 'Rotate letters by 13 places or any Caesar shift, for puzzles and spoilers.', 'TXT', 'cat', 'text'],
    ['Number Base Converter', 'Convert whole numbers of any size between binary, octal, decimal, hex and more.', '', 'cv', 'text'],
    ['Slug Generator', 'Turn titles into clean, lower-case URL slugs, one per line.', 'TXT,URL', 'cat', 'text'],
  ] },
  { category: 'text', group: 'Find and extract', rows: [
    ['Regex Escape', 'Escape special characters so text matches literally in a regular expression.', 'TXT,REGEX', 'cat', 'text'],
    ['Regex Splitter', 'Split text into lines wherever a regular expression matches.', 'TXT', 'sp', 'text'],
    ['Regex Match Extractor', 'Pull every match of a regular expression, and its groups, out of text.', 'TXT,TSV', 'ex', 'text'],
    ['Find and Replace', 'Find and replace text, with whole-word, case and regex options.', 'TXT', 'ad', 'text'],
  ] },
];
