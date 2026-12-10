// Batch: data-json. JSON tools (escape, flatten, schema and type generators, SQL, JSONPath, diff, YAML, mock data)
// and two developer tools for XML and YAML.
// Each row: name, one-line description, formats ('' for no file), tile code, runner, and optional How it works steps.
import type { MoreSection } from '../registry';

export const sections: MoreSection[] = [
  { category: 'text', group: 'JSON', rows: [
    ['JSON Escape', 'Turn text into an escaped JSON string.', 'TXT,JSON', 'cv', 'text'],
    ['JSON Unescape', 'Turn an escaped JSON string back into text.', 'JSON,TXT', 'cv', 'text'],
    ['JSON Flatten', 'Turn nested JSON into flat dot-path keys.', 'JSON', 'cat', 'text'],
    ['JSON Unflatten', 'Rebuild nested JSON from flat dot-path keys.', 'JSON', 'cat', 'text'],
    ['JSON Schema Generator', 'Infer a JSON Schema from sample JSON.', 'JSON', 'cat', 'text'],
    ['JSON to TypeScript', 'Generate TypeScript types from sample JSON.', 'JSON,TS', 'cv', 'text'],
    ['JSON to SQL', 'Turn JSON records into CREATE TABLE and INSERT statements.', 'JSON,SQL', 'cv', 'text'],
    ['JSONPath Tester', 'Query JSON with JSONPath and see each match.', 'JSON', 'cat', 'text'],
    ['JSON Diff', 'Compare two JSON files and list the changes.', 'JSON', 'cat', 'text'],
    ['JSON to YAML', 'Convert JSON to YAML, choosing the indent and line width.', 'JSON,YAML', 'cv', 'text'],
    ['Mock JSON Generator', 'Make sample JSON records from a field list.', '', 'cat', 'text', [
      ['Write the fields', 'One per line as name: type, like tags: word[1-3], age: int 18-90 or plan: oneOf free|pro.'],
      ['Pick from the types', 'Names, email, phone, city, url, uuid, int, float, bool, date, word, sentence and more. A wrong type lists them all.'],
      ['Generate and save', 'Up to 1,000 records as JSON or JSON Lines. The same seed gives the same records again.'],
    ]],
  ] },
  { category: 'dev', group: 'Developer', rows: [
    ['XML Minifier', 'Minify XML and check that it is well formed.', 'XML', 'cp', 'text'],
    ['YAML Formatter', 'Tidy YAML with even indents, keeping anchors, tags and every document.', 'YAML', 'ad', 'text'],
  ] },
];
