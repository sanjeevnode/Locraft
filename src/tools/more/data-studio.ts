// Batch: data studio. Hands-on tools for CSV files (profile, chart, clean, sort and filter) and a mock data
// generator. Every tool is a component in src/components/custom/more/<slug>.tsx; there are no text or file engines.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, own "How it works" steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'text', group: 'CSV', rows: [
    ['CSV Analyzer', 'See the type, range, averages and common values of every column in a CSV.', 'CSV', 'cat', 'custom', [
      ['Open a CSV', 'Drop it in, choose it or paste it. Files up to 50 MB open in this tab.'],
      ['Read the profile', 'Each column shows its type, counts, range, averages and a small histogram.'],
      ['Download the profile', 'Save it as a CSV with one row per column.'],
    ]],
    ['CSV Charts', 'Turn CSV columns into bar, line, area, pie or scatter charts.', 'CSV', 'cat', 'custom', [
      ['Open a CSV', 'Drop it in, choose it or paste it. It stays in this tab.'],
      ['Pick the chart', 'Choose the chart type, the column across the bottom and the columns to plot.'],
      ['Download it', 'Save the chart as an SVG or a PNG picture.'],
    ]],
    ['CSV Cleaner', 'Trim, dedupe, rename, split and fill CSV columns in steps you can undo.', 'CSV', 'ad', 'custom', [
      ['Open a CSV', 'Drop it in, choose it or paste it. It stays in this tab.'],
      ['Add cleaning steps', 'They run in order, and the preview shows the result. Undo any step.'],
      ['Download the clean file', 'Every row is cleaned, not only the ones in the preview.'],
    ]],
    ['CSV Sort and Filter', 'Sort, search and filter a large CSV, then save the rows you see.', 'CSV', 'cat', 'custom', [
      ['Open a CSV', 'Drop it in, choose it or paste it. Large files stay quick.'],
      ['Sort and filter', 'Select a column name to sort by it, search, or add filters.'],
      ['Download the rows you see', 'Save the filtered rows, in their sorted order, as a CSV.'],
    ]],
  ] },
  { category: 'text', group: 'JSON', rows: [
    ['Mock Data Generator', 'Make realistic test data as JSON, CSV, SQL inserts or a TypeScript array.', '', 'cat', 'custom', [
      ['Choose a preset', 'Start from users, orders, products, addresses or blog posts, then edit the fields.'],
      ['Set the count and seed', 'The same seed always gives the same data.'],
      ['Copy or download', 'Pick JSON, CSV, SQL or TypeScript, then copy it or save the file.'],
    ]],
  ] },
];
