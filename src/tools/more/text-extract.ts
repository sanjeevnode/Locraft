// Batch: text extract. Pull emails, links, numbers and phone numbers out of text, find repeated words and
// phrases, tidy typography, redact personal details, and count lines, sentences and paragraphs.
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'text', group: 'Extract and count', rows: [
    ['Extract Emails', 'Pull every email address out of text, without duplicates.', 'TXT,CSV,HTML', 'ex', 'text'],
    ['Extract URLs', 'List every link in text, or just the domains they point to.', 'TXT,HTML,MD', 'ex', 'text'],
    ['Extract Numbers', 'Find every number in text and add them up.', 'TXT,CSV', 'ex', 'text'],
    ['Extract Phone Numbers', 'Find phone numbers in text and write them in one format.', 'TXT,CSV,HTML', 'ex', 'text'],
    ['Duplicate Word Finder', 'Catch doubled words like "the the" and see your most used words.', 'TXT,MD', 'sc', 'text'],
    ['Repeated Phrase Finder', 'Find phrases of two to six words that you use again and again.', 'TXT,MD', 'sc', 'text'],
    ['Line Numbers', 'Add numbers to the start of each line, or take them off.', 'TXT', 'ad', 'text'],
    ['Smart Quote Converter', 'Swap curly quotes and dashes for plain ASCII, or the other way round.', 'TXT,MD', 'cv', 'text'],
    ['Fancy Text to Plain Text', 'Turn bold, script and bubble Unicode letters back into normal text.', 'TXT', 'cv', 'text'],
    ['Text Redactor', 'Hide emails, phone numbers, card numbers and other details before you share text.', 'TXT,CSV,MD', 'pr', 'text'],
    ['Line Counter', 'Count lines, blank lines and line lengths in any text.', 'TXT,CSV', 'cat', 'text'],
    ['Sentence Counter', 'Count sentences and words, and get a reading ease score.', 'TXT,MD', 'cat', 'text'],
    ['Paragraph Counter', 'Count paragraphs and see the words and sentences in each one.', 'TXT,MD', 'cat', 'text'],
  ] },
];
