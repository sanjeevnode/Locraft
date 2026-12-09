// Batch: everyday basics (the first batch, also the example every later batch follows).
// Each row: name, one-line description, formats ('' for no file), tile code, runner.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'everyday', group: 'Math', rows: [
    ['Percentage Calculator', 'Work out a percentage of a number, or what percent one number is of another.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Random', rows: [
    ['Random Number Generator', 'Pick random whole numbers in a range, with or without repeats.', '', 'cat', 'text'],
  ] },
  { category: 'everyday', group: 'Date and time', rows: [
    ['Age Calculator', 'Your exact age in years, months and days, and the days to your next birthday.', '', 'cat', 'text'],
  ] },
];
