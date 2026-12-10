// Batch: CSV data tools (text in, text out), a mock CSV generator, and two SQL helpers for developers.
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'text', group: 'CSV', rows: [
    ['CSV Delimiter Converter', 'Switch CSV between commas, semicolons, tabs and pipes, with correct quoting.', 'CSV,TSV', 'cv', 'text'],
    ['CSV Formatter', 'Tidy quotes, spaces, line endings and empty rows, or line up columns to read.', 'CSV', 'ad', 'text'],
    ['CSV Validator', 'Find ragged rows, broken quotes and header problems, with row numbers.', 'CSV,TSV', 'cat', 'text'],
    ['CSV to SQL', 'Turn CSV into a CREATE TABLE and INSERT statements with detected column types.', 'CSV,SQL', 'cv', 'text'],
    ['CSV to TSV', 'Convert comma-separated data into tab-separated text.', 'CSV,TSV', 'cv', 'text'],
    ['TSV to CSV', 'Convert tab-separated text into correctly quoted CSV.', 'TSV,CSV', 'cv', 'text'],
    ['CSV Column Merger', 'Join two or more columns into one, with the separator you choose.', 'CSV', 'mg', 'text'],
    ['CSV Column Splitter', 'Split one column into several at a space, comma or other separator.', 'CSV', 'sp', 'text'],
    ['CSV Missing Values', 'Count empty and NA cells in each column and list the rows with gaps.', 'CSV,TSV', 'cat', 'text'],
    ['CSV Duplicate Row Finder', 'Find repeated rows, by whole row or key columns, or remove them.', 'CSV,TSV', 'cat', 'text'],
    ['Mock CSV Generator', 'Make up to 10,000 rows of realistic test data from a list of fields.', 'CSV', 'cat', 'text'],
  ] },
  { category: 'dev', group: 'Developer', rows: [
    ['SQL IN Clause Generator', 'Turn a list of values into a quoted SQL IN (…) list, split into chunks if needed.', 'SQL', 'cat', 'text'],
    ['SQL Minifier', 'Put SQL on one line without comments, leaving strings untouched.', 'SQL', 'cp', 'text'],
  ] },
];
