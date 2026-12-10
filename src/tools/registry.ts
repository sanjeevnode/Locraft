// The single list of every Locraft tool. The home page, search, category pages and tool pages are all generated from it.
import type { Category } from '@/components/ui/ToolCard';

export type { Category };
export type ToolStatus = 'available' | 'soon';
export type TileName =
  | 'action-convert' | 'action-merge' | 'action-split' | 'action-compress' | 'action-crop' | 'action-rotate'
  | 'action-adjust' | 'action-remove-background' | 'action-protect' | 'action-sign' | 'action-scan' | 'action-extract'
  | `category-${'image' | 'pdf' | 'document' | 'archive' | 'media' | 'text' | 'developer' | 'design' | 'everyday'}`;

export interface Tool {
  slug: string;
  name: string;
  category: Category;
  group: string;
  description: string;
  formats: string[];
  tile: TileName;
  status: ToolStatus;
}

export interface CategoryInfo {
  id: Category;
  slug: string;
  name: string;
  title: string;
  description: string;
  tile: TileName;
}

const ALL_CATEGORIES: CategoryInfo[] = [
  { id: 'image', slug: 'image', name: 'Image', title: 'Image tools', description: 'Convert, compress, resize and edit images in your browser.', tile: 'category-image' },
  { id: 'pdf', slug: 'pdf', name: 'PDF', title: 'PDF tools', description: 'Merge, split, convert and protect PDFs without uploading them.', tile: 'category-pdf' },
  { id: 'document', slug: 'documents', name: 'Documents', title: 'Document tools', description: 'Convert documents and spreadsheets between formats.', tile: 'category-document' },
  { id: 'archive', slug: 'archive', name: 'Archive', title: 'Archive and file tools', description: 'Create and open archives, split files and check hashes.', tile: 'category-archive' },
  { id: 'media', slug: 'audio-video', name: 'Audio & video', title: 'Audio and video tools', description: 'Trim, convert and record audio and video in your browser.', tile: 'category-media' },
  { id: 'text', slug: 'text', name: 'Text & data', title: 'Text and data tools', description: 'Format, clean, convert and count text and data.', tile: 'category-text' },
  { id: 'dev', slug: 'developer', name: 'Developer', title: 'Developer tools', description: 'Everyday utilities for developers.', tile: 'category-developer' },
  { id: 'design', slug: 'design', name: 'Design', title: 'Design tools', description: 'Colours, gradients, CSS and mockups, made on your device.', tile: 'category-design' },
  { id: 'everyday', slug: 'everyday', name: 'Everyday', title: 'Everyday calculators and utilities', description: 'Calculators, converters, timers and generators for daily tasks.', tile: 'category-everyday' },
];

// Short codes keep the data below readable. 'cat' means "use the category tile".
const TILE = {
  cv: 'action-convert', mg: 'action-merge', sp: 'action-split', cp: 'action-compress', cr: 'action-crop', rt: 'action-rotate',
  ad: 'action-adjust', rb: 'action-remove-background', pr: 'action-protect', sg: 'action-sign', sc: 'action-scan', ex: 'action-extract',
} as const;
type TileCode = keyof typeof TILE | 'cat';
const CATEGORY_TILE: Record<Category, TileName> = {
  image: 'category-image', pdf: 'category-pdf', document: 'category-document', archive: 'category-archive', media: 'category-media',
  text: 'category-text', dev: 'category-developer', design: 'category-design', everyday: 'category-everyday',
};

/** Which interface runs each working tool. Tools not listed show a "coming soon" page. */
export type Runner = 'file' | 'text' | 'inspect' | 'custom';
const FILE_TOOLS = [
  'jpg-to-png', 'png-to-jpg', 'jpg-to-webp', 'png-to-webp', 'webp-to-jpg', 'webp-to-png', 'avif-to-jpg', 'avif-to-png',
  'bmp-to-jpg', 'bmp-to-png', 'svg-to-png', 'svg-to-jpg', 'gif-to-png', 'ico-to-png',
  'heic-to-jpg', 'heic-to-png', 'tiff-to-jpg', 'tiff-to-png',
  'image-resizer', 'image-compressor', 'compress-image-to-kb', 'image-rotator', 'image-flipper', 'image-grayscale-converter',
  'image-to-pdf', 'pdf-merger',
  'pdf-splitter', 'pdf-page-extractor', 'pdf-page-remover', 'pdf-page-rotator', 'pdf-page-reorderer',
  'pdf-to-jpg', 'pdf-to-png', 'pdf-to-text', 'pdf-to-word',
  'zip-creator', 'zip-extractor', 'zip-password-protector', 'tar-extractor', 'gzip-extractor', 'file-compressor', 'file-splitter', 'file-merger',
  'file-renamer', 'batch-file-renamer', 'file-hash-generator', 'file-checksum-verifier', 'file-size-calculator',
  'mime-type-detector', 'file-format-detector',
  // Milestone 3: image editing and utilities
  'image-sharpener', 'image-blur-tool', 'image-brightness-adjuster', 'image-contrast-adjuster', 'image-color-adjuster',
  'image-enhancer', 'image-watermark-tool', 'image-border-tool', 'image-upscaler', 'image-background-remover', 'image-background-changer',
  'image-to-base64', 'image-metadata-viewer', 'image-metadata-remover', 'image-dimensions-viewer', 'image-to-text-ocr',
  'image-comparison', 'image-collage-maker', 'image-joiner', 'image-splitter', 'favicon-generator', 'qr-code-reader',
  // PDF
  'html-to-pdf', 'pdf-page-number-generator', 'pdf-watermark-tool', 'pdf-header-and-footer-editor', 'pdf-page-cropper',
  'pdf-page-duplicator', 'pdf-page-size-converter', 'pdf-metadata-editor', 'pdf-bookmark-editor', 'pdf-comparison-tool',
  'pdf-compressor', 'pdf-password-protector', 'pdf-password-remover', 'pdf-ocr', 'pdf-repair-tool', 'pdf-flattening-tool',
  'pdf-grayscale-converter', 'pdf-image-extractor', 'pdf-attachment-extractor',
  // Documents and spreadsheets
  'txt-to-pdf', 'markdown-to-pdf', 'txt-to-docx', 'markdown-to-docx', 'html-to-docx', 'docx-to-txt', 'docx-to-html', 'docx-to-markdown',
  'excel-to-csv', 'csv-to-excel', 'excel-to-json', 'json-to-excel', 'excel-sheet-merger', 'excel-sheet-extractor', 'csv-merger', 'csv-splitter',
  'document-word-counter', 'document-page-counter', 'document-metadata-viewer', 'document-metadata-remover',
  // Archives read with libarchive
  'rar-extractor', '7z-extractor',
];
const TEXT_TOOLS = [
  'text-case-converter', 'text-formatter', 'text-cleaner', 'duplicate-line-remover', 'text-sorter', 'word-counter', 'character-counter',
  'json-formatter', 'json-validator', 'json-minifier', 'xml-formatter', 'xml-validator', 'xml-to-json', 'yaml-to-json',
  'base64-encoder', 'base64-decoder', 'url-encoder', 'url-decoder', 'html-entity-encoder', 'html-entity-decoder',
  'markdown-to-html', 'html-to-markdown', 'regex-tester', 'lorem-ipsum-generator',
  'uuid-generator', 'password-generator', 'jwt-decoder', 'url-parser', 'hash-generator', 'timestamp-converter', 'color-converter',
  'qr-code-generator', 'base64-to-image', 'csv-to-json', 'json-to-csv', 'text-comparison-tool', 'json-viewer',
  'html-formatter', 'css-minifier', 'javascript-minifier', 'sql-formatter',
];
const CUSTOM_TOOLS = ['image-cropper', 'passport-photo-maker', 'profile-picture-maker', 'image-color-picker', 'pdf-editor', 'pdf-signer', 'pdf-redactor', 'pdf-form-filler', 'image-redactor'];
type Row = [name: string, description: string, formats: string, tile: TileCode];
type Section = { category: Category; group: string; rows: Row[] };

/**
 * Tools added in batches live in their own files, src/tools/more/<batch>.ts, found automatically, so batches
 * built side by side never edit the same lines. Each row also names its runner. The batch's engines live in
 * src/engines/more/<batch>.ts (same file name) and load only on that batch's tool pages.
 * formats may be '' for tools that take no file (calculators).
 */
export type MoreRow = [name: string, description: string, formats: string, tile: TileCode, runner: Exclude<Runner, 'inspect'>, howTo?: HowTo];
/** Three "How it works" steps, [title, sentence], for a tool whose steps differ from its kind's usual ones (timers, players). */
export type HowTo = [title: string, text: string][];
export type MoreSection = { category: Category; group: string; rows: MoreRow[] };
const MORE = import.meta.glob<{ sections: MoreSection[] }>('./more/*.ts', { eager: true });
const MORE_SECTIONS: (MoreSection & { batch: string })[] = Object.entries(MORE)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([path, mod]) => mod.sections.map((s) => ({ ...s, batch: path.replace(/^.*\/|\.ts$/g, '') })));

/** Which batch file holds each batch tool (its engines are in src/engines/more/<batch>.ts). */
export const BATCH_OF: Record<string, string> = Object.fromEntries(MORE_SECTIONS.flatMap((s) => s.rows.map((r) => [slugify(r[0]), s.batch])));

/** Tools with their own "How it works" steps. */
export const HOW_TO: Record<string, HowTo> = Object.fromEntries(MORE_SECTIONS.flatMap((s) => s.rows.filter((r) => r[5]).map((r) => [slugify(r[0]), r[5]!])));

export const RUNNER: Record<string, Runner> = Object.fromEntries([
  ...FILE_TOOLS.map((s) => [s, 'file']), ...TEXT_TOOLS.map((s) => [s, 'text']), ...CUSTOM_TOOLS.map((s) => [s, 'custom']),
  ...MORE_SECTIONS.flatMap((s) => s.rows.map((r) => [slugify(r[0]), r[4]])),
]);
export const AVAILABLE = new Set(Object.keys(RUNNER));

const SECTIONS: Section[] = [
  { category: 'image', group: 'Conversion', rows: [
    ['JPG to PNG', 'Convert JPG photos to lossless PNG images.', 'JPG,PNG', 'cv'],
    ['PNG to JPG', 'Turn PNG images into smaller JPG files.', 'PNG,JPG', 'cv'],
    ['JPG to WebP', 'Convert JPG photos to lighter, modern WebP.', 'JPG,WEBP', 'cv'],
    ['PNG to WebP', 'Convert PNG images to WebP and keep transparency.', 'PNG,WEBP', 'cv'],
    ['WebP to JPG', 'Open WebP images anywhere by converting them to JPG.', 'WEBP,JPG', 'cv'],
    ['WebP to PNG', 'Convert WebP images to PNG and keep transparency.', 'WEBP,PNG', 'cv'],
    ['HEIC to JPG', 'Open iPhone photos anywhere by converting them to JPG.', 'HEIC,JPG', 'cv'],
    ['HEIC to PNG', 'Convert iPhone HEIC photos to PNG.', 'HEIC,PNG', 'cv'],
    ['AVIF to JPG', 'Convert AVIF images to widely supported JPG.', 'AVIF,JPG', 'cv'],
    ['AVIF to PNG', 'Convert AVIF images to PNG.', 'AVIF,PNG', 'cv'],
    ['BMP to JPG', 'Shrink bulky BMP images into JPG.', 'BMP,JPG', 'cv'],
    ['BMP to PNG', 'Convert BMP images to lossless PNG.', 'BMP,PNG', 'cv'],
    ['TIFF to JPG', 'Convert TIFF scans and photos to JPG.', 'TIFF,JPG', 'cv'],
    ['TIFF to PNG', 'Convert TIFF images to PNG.', 'TIFF,PNG', 'cv'],
    ['SVG to PNG', 'Render SVG graphics as PNG images.', 'SVG,PNG', 'cv'],
    ['SVG to JPG', 'Render SVG graphics as JPG images.', 'SVG,JPG', 'cv'],
    ['GIF to PNG', 'Save the first frame of a GIF as a PNG.', 'GIF,PNG', 'cv'],
    ['ICO to PNG', 'Turn ICO favicons into PNG images.', 'ICO,PNG', 'cv'],
  ] },
  { category: 'image', group: 'Editing', rows: [
    ['Image Cropper', 'Crop images to any size or aspect ratio.', 'JPG,PNG,WEBP', 'cr'],
    ['Image Redactor', 'Blur, pixelate or black out parts of a picture.', 'JPG,PNG,WEBP', 'pr'],
    ['Image Resizer', 'Resize images to exact pixel sizes.', 'JPG,PNG,WEBP', 'cr'],
    ['Image Compressor', 'Make photos smaller without visible loss.', 'JPG,PNG,WEBP', 'cp'],
    ['Compress Image to KB', 'Shrink a photo to the size a form asks for, such as 100 KB.', 'JPG,PNG,WEBP', 'cp'],
    ['Image Rotator', 'Rotate images by 90, 180 or 270 degrees.', 'JPG,PNG,WEBP', 'rt'],
    ['Image Flipper', 'Mirror images horizontally or vertically.', 'JPG,PNG,WEBP', 'rt'],
    ['Image Sharpener', 'Bring out detail in soft photos.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Blur Tool', 'Blur images or soften details.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Brightness Adjuster', 'Make images brighter or darker.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Contrast Adjuster', 'Add or reduce contrast.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Grayscale Converter', 'Turn colour images black and white.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Watermark Tool', 'Add a text watermark to images.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Border Tool', 'Add a coloured border around images.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Color Adjuster', 'Tune saturation, warmth and hue.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Enhancer', 'Fix levels, colour and sharpness in one step.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Upscaler', 'Enlarge images while keeping them sharp.', 'JPG,PNG,WEBP', 'ad'],
    ['Image Background Remover', 'Remove the background from photos.', 'JPG,PNG,WEBP', 'rb'],
    ['Image Background Changer', 'Replace a photo background with a colour.', 'JPG,PNG,WEBP', 'rb'],
  ] },
  { category: 'image', group: 'Utilities', rows: [
    ['Image to Base64', 'Encode an image as a Base64 data URL.', 'JPG,PNG,BASE64', 'cv'],
    ['Base64 to Image', 'Decode a Base64 string back into an image.', 'BASE64,PNG', 'cv'],
    ['Image to Text (OCR)', 'Copy the text out of any image.', 'JPG,PNG,TXT', 'sc'],
    ['Image Metadata Viewer', 'See camera, date and location details.', 'JPG,HEIC', 'cat'],
    ['Image Metadata Remover', 'Strip location and camera data before sharing.', 'JPG,PNG', 'pr'],
    ['Image Dimensions Viewer', 'Check an image size in pixels.', 'JPG,PNG,WEBP', 'cr'],
    ['Image Color Picker', 'Pick colours from any image.', 'JPG,PNG', 'cat'],
    ['Image Comparison', 'Compare two images side by side.', 'JPG,PNG', 'cat'],
    ['Image Collage Maker', 'Arrange photos into a collage.', 'JPG,PNG', 'mg'],
    ['Image Splitter', 'Cut an image into a grid of tiles.', 'JPG,PNG', 'sp'],
    ['Image Joiner', 'Stitch images together side by side.', 'JPG,PNG', 'mg'],
    ['Passport Photo Maker', 'Make passport and ID photos at the right size.', 'JPG,PNG', 'rb'],
    ['Profile Picture Maker', 'Crop a neat round profile picture.', 'JPG,PNG', 'cr'],
    ['Favicon Generator', 'Create favicons in every size from one image.', 'PNG,ICO', 'cr'],
    ['QR Code Reader', 'Read QR codes from images.', 'JPG,PNG', 'sc'],
    ['QR Code Generator', 'Create QR codes for links and text.', 'PNG,SVG', 'cat'],
  ] },
  { category: 'pdf', group: 'Conversion', rows: [
    ['Image to PDF', 'Combine images into one PDF.', 'JPG,PNG,PDF', 'cv'],
    ['PDF to JPG', 'Save each PDF page as a JPG image.', 'PDF,JPG', 'cv'],
    ['PDF to Word', 'Turn the text of a PDF into an editable Word document.', 'PDF,DOCX', 'cv'],
    ['PDF to PNG', 'Save each PDF page as a PNG image.', 'PDF,PNG', 'cv'],
    ['PDF to Text', 'Extract the text from a PDF.', 'PDF,TXT', 'cv'],
    ['HTML to PDF', 'Turn an HTML file into a PDF.', 'HTML,PDF', 'cv'],
  ] },
  { category: 'pdf', group: 'Editing', rows: [
    ['PDF Editor', 'Add text, images, shapes and whiteout to a PDF.', 'PDF', 'sg'],
    ['PDF Merger', 'Combine PDFs and put the pages in any order.', 'PDF', 'mg'],
    ['PDF Splitter', 'Split a PDF into separate files.', 'PDF', 'sp'],
    ['PDF Page Extractor', 'Pull selected pages into a new PDF.', 'PDF', 'sp'],
    ['PDF Page Remover', 'Delete pages from a PDF.', 'PDF', 'sp'],
    ['PDF Page Reorderer', 'Put PDF pages in a new order.', 'PDF', 'sp'],
    ['PDF Page Rotator', 'Rotate some or all pages of a PDF.', 'PDF', 'rt'],
    ['PDF Page Cropper', 'Trim the margins of PDF pages.', 'PDF', 'cr'],
    ['PDF Page Duplicator', 'Duplicate pages inside a PDF.', 'PDF', 'sp'],
    ['PDF Page Number Generator', 'Add page numbers to a PDF.', 'PDF', 'ad'],
    ['PDF Watermark Tool', 'Stamp text on every page of a PDF.', 'PDF', 'ad'],
    ['PDF Header and Footer Editor', 'Add headers and footers to PDF pages.', 'PDF', 'ad'],
    ['PDF Metadata Editor', 'Edit a PDF title, author and keywords.', 'PDF', 'sg'],
    ['PDF Bookmark Editor', 'Add and edit PDF bookmarks.', 'PDF', 'sg'],
    ['PDF Comparison Tool', 'See what changed between two PDFs.', 'PDF', 'cat'],
  ] },
  { category: 'pdf', group: 'Security and optimization', rows: [
    ['PDF Compressor', 'Make PDFs smaller for sharing.', 'PDF', 'cp'],
    ['PDF Password Protector', 'Lock a PDF with a password.', 'PDF', 'pr'],
    ['PDF Password Remover', 'Unlock a PDF you know the password for.', 'PDF', 'pr'],
    ['PDF Signer', 'Sign PDFs with a drawn or typed signature.', 'PDF', 'sg'],
    ['PDF Form Filler', 'Fill in PDF forms and save them.', 'PDF', 'sg'],
    ['PDF OCR', 'Make scanned PDFs searchable.', 'PDF', 'sc'],
    ['PDF Redactor', 'Permanently black out sensitive text.', 'PDF', 'pr'],
    ['PDF Repair Tool', 'Fix PDFs that will not open.', 'PDF', 'cat'],
    ['PDF Flattening Tool', 'Flatten forms and notes into the page.', 'PDF', 'pr'],
    ['PDF Grayscale Converter', 'Turn a colour PDF black and white.', 'PDF', 'ad'],
    ['PDF Image Extractor', 'Save every image inside a PDF.', 'PDF,JPG,PNG', 'ex'],
    ['PDF Attachment Extractor', 'Save files attached to a PDF.', 'PDF', 'ex'],
    ['PDF Page Size Converter', 'Change pages to A4, Letter and more.', 'PDF', 'cr'],
  ] },
  { category: 'document', group: 'Conversion', rows: [
    ['TXT to PDF', 'Turn plain text files into PDFs.', 'TXT,PDF', 'cv'],
    ['TXT to DOCX', 'Turn plain text into a Word document.', 'TXT,DOCX', 'cv'],
    ['DOCX to TXT', 'Pull the plain text out of a Word document.', 'DOCX,TXT', 'cv'],
    ['DOCX to HTML', 'Convert Word documents to clean HTML.', 'DOCX,HTML', 'cv'],
    ['DOCX to Markdown', 'Keep headings, lists and tables as Markdown.', 'DOCX,MD', 'cv'],
    ['Markdown to DOCX', 'Turn Markdown into a Word document.', 'MD,DOCX', 'cv'],
    ['Markdown to PDF', 'Turn Markdown into a tidy PDF.', 'MD,PDF', 'cv'],
    ['HTML to DOCX', 'Turn an HTML page into a Word document.', 'HTML,DOCX', 'cv'],
  ] },
  { category: 'document', group: 'Spreadsheets', rows: [
    ['Excel to CSV', 'Export any sheet as clean CSV.', 'XLSX,CSV', 'cv'],
    ['CSV to Excel', 'Turn CSV files into Excel workbooks.', 'CSV,XLSX', 'cv'],
    ['Excel to JSON', 'Convert sheets into JSON data.', 'XLSX,JSON', 'cv'],
    ['JSON to Excel', 'Turn JSON data into a spreadsheet.', 'JSON,XLSX', 'cv'],
    ['CSV to JSON', 'Convert CSV rows into JSON.', 'CSV,JSON', 'cv'],
    ['JSON to CSV', 'Flatten JSON data into CSV.', 'JSON,CSV', 'cv'],
    ['Excel Sheet Merger', 'Combine sheets from several workbooks.', 'XLSX', 'mg'],
    ['Excel Sheet Extractor', 'Save chosen sheets as a new workbook.', 'XLSX', 'sp'],
    ['CSV Merger', 'Join several CSV files into one.', 'CSV', 'mg'],
    ['CSV Splitter', 'Split a large CSV into smaller files.', 'CSV', 'sp'],
  ] },
  { category: 'document', group: 'Utilities', rows: [
    ['Document Word Counter', 'Count words and characters in documents.', 'DOCX,PDF,TXT', 'cat'],
    ['Document Page Counter', 'Count the pages in PDF files.', 'PDF', 'cat'],
    ['Document Metadata Viewer', 'See who made a document and when.', 'DOCX,PDF', 'cat'],
    ['Document Metadata Remover', 'Remove author and edit history before sharing.', 'DOCX,PDF', 'pr'],
  ] },
  { category: 'archive', group: 'Archive and file', rows: [
    ['ZIP Creator', 'Bundle files into a ZIP archive.', 'ZIP', 'mg'],
    ['ZIP Extractor', 'Open ZIP files and save what is inside.', 'ZIP', 'ex'],
    ['ZIP Password Protector', 'Lock files in a ZIP with a password.', 'ZIP', 'pr'],
    ['RAR Extractor', 'Open RAR archives.', 'RAR', 'ex'],
    ['7Z Extractor', 'Open 7Z archives.', '7Z', 'ex'],
    ['TAR Extractor', 'Open TAR archives.', 'TAR', 'ex'],
    ['GZIP Extractor', 'Unpack GZIP files.', 'GZ', 'ex'],
    ['File Compressor', 'Compress files into a smaller archive.', 'ZIP,GZ', 'cp'],
    ['File Splitter', 'Split a large file into parts.', 'ANY', 'sp'],
    ['File Merger', 'Join split parts back into one file.', 'ANY', 'mg'],
    ['File Renamer', 'Rename a file and download the copy.', 'ANY', 'cat'],
    ['Batch File Renamer', 'Rename many files at once into a ZIP.', 'ANY', 'cat'],
    ['File Format Detector', 'Find out what a file really is.', 'ANY', 'sc'],
    ['File Size Calculator', 'Check and add up file sizes.', 'ANY', 'cat'],
    ['File Hash Generator', 'Create SHA and MD5 hashes of files.', 'ANY', 'cat'],
    ['File Checksum Verifier', 'Check a download matches its checksum.', 'ANY', 'cat'],
    ['MIME Type Detector', 'Find the MIME type of any file.', 'ANY', 'sc'],
  ] },
  { category: 'text', group: 'Text and data', rows: [
    ['Text Case Converter', 'Change text to UPPER, lower, Title or camelCase.', 'TXT', 'ad'],
    ['Text Formatter', 'Tidy spacing, line breaks and indentation.', 'TXT', 'ad'],
    ['Text Cleaner', 'Remove extra spaces, symbols and blank lines.', 'TXT', 'ad'],
    ['Duplicate Line Remover', 'Delete repeated lines from text.', 'TXT', 'ad'],
    ['Text Sorter', 'Sort lines alphabetically or by length.', 'TXT', 'ad'],
    ['Word Counter', 'Count words, sentences and reading time.', 'TXT', 'cat'],
    ['Character Counter', 'Count characters with and without spaces.', 'TXT', 'cat'],
    ['Text Comparison Tool', 'See the differences between two texts.', 'TXT', 'cat'],
    ['JSON Formatter', 'Pretty-print JSON with clean indentation.', 'JSON', 'ad'],
    ['JSON Validator', 'Check JSON and find the exact error.', 'JSON', 'cat'],
    ['XML Formatter', 'Pretty-print XML with clean indentation.', 'XML', 'ad'],
    ['XML Validator', 'Check that XML is well formed.', 'XML', 'cat'],
    ['XML to JSON', 'Convert XML documents to JSON.', 'XML,JSON', 'cv'],
    ['YAML to JSON', 'Convert YAML to JSON.', 'YAML,JSON', 'cv'],
    ['Base64 Encoder', 'Encode text as Base64.', 'TXT,BASE64', 'cv'],
    ['Base64 Decoder', 'Decode Base64 back to text.', 'BASE64,TXT', 'cv'],
    ['URL Encoder', 'Encode text for safe use in URLs.', 'TXT,URL', 'cv'],
    ['URL Decoder', 'Decode percent-encoded URLs.', 'URL,TXT', 'cv'],
    ['HTML Entity Encoder', 'Escape text for HTML.', 'TXT,HTML', 'cv'],
    ['HTML Entity Decoder', 'Turn HTML entities back into text.', 'HTML,TXT', 'cv'],
    ['Markdown to HTML', 'Convert Markdown to HTML.', 'MD,HTML', 'cv'],
    ['HTML to Markdown', 'Convert HTML to clean Markdown.', 'HTML,MD', 'cv'],
    ['Regex Tester', 'Test regular expressions with live matches.', 'REGEX', 'cat'],
    ['Lorem Ipsum Generator', 'Generate placeholder text.', 'TXT', 'cat'],
  ] },
  { category: 'dev', group: 'Developer', rows: [
    ['UUID Generator', 'Generate random UUIDs.', 'UUID', 'cat'],
    ['Password Generator', 'Make strong random passwords on your device.', 'TXT', 'pr'],
    ['JSON Viewer', 'Explore JSON as a collapsible tree.', 'JSON', 'cat'],
    ['JSON Minifier', 'Strip whitespace from JSON.', 'JSON', 'cp'],
    ['JWT Decoder', 'Read the header and payload of a JWT.', 'JWT', 'cat'],
    ['URL Parser', 'Split a URL into its parts.', 'URL', 'cat'],
    ['HTML Formatter', 'Pretty-print HTML.', 'HTML', 'ad'],
    ['CSS Minifier', 'Minify CSS for production.', 'CSS', 'cp'],
    ['JavaScript Minifier', 'Minify JavaScript for production.', 'JS', 'cp'],
    ['SQL Formatter', 'Format SQL queries for readability.', 'SQL', 'ad'],
    ['Color Converter', 'Convert between HEX, RGB, HSL and OKLCH.', 'HEX,RGB,HSL', 'cv'],
    ['Timestamp Converter', 'Convert Unix timestamps and dates.', 'UNIX,ISO', 'cv'],
    ['Hash Generator', 'Create SHA-256 and other hashes of text.', 'SHA', 'cat'],
  ] },
];

/** Tools named "X to Y" that change a format ("JPG to PNG"). Compress Image to KB keeps the format, so it is not one. */
const NOT_CONVERSIONS = new Set(['compress-image-to-kb']);
export const isConversion = (t: Tool) => / to /i.test(t.name) && t.formats.length > 1 && !NOT_CONVERSIONS.has(t.slug);

export function slugify(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[()]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const TOOLS: Tool[] = [...SECTIONS, ...MORE_SECTIONS].flatMap(({ category, group, rows }) =>
  (rows as Row[]).map(([name, description, formats, tile]) => {
    const slug = slugify(name);
    return {
      // Short captions read better without a closing full stop.
      slug, name, category, group, description: description.replace(/\.$/, ''),
      formats: formats ? formats.split(',') : [],
      tile: tile === 'cat' ? CATEGORY_TILE[category] : TILE[tile],
      status: AVAILABLE.has(slug) ? 'available' : 'soon',
    } satisfies Tool;
  }),
);

/** The categories that have tools (a new category shows up once its first batch lands). */
export const CATEGORIES: CategoryInfo[] = ALL_CATEGORIES.filter((c) => TOOLS.some((t) => t.category === c.id));

export const toolBySlug = new Map(TOOLS.map((t) => [t.slug, t]));
export const categoryById = new Map(CATEGORIES.map((c) => [c.id, c]));
export const toolsIn = (category: Category) => TOOLS.filter((t) => t.category === category);

/** The order groups are listed in on a category page; groups not named here follow in the order they appear. */
const GROUP_ORDER: Partial<Record<Category, string[]>> = {
  everyday: ['Money', 'Business', 'Math', 'Random', 'Units', 'Health', 'Date and time', 'Timers', 'Codes'],
  text: ['Text and data', 'Find and extract', 'Extract and count', 'JSON', 'CSV', 'Markdown', 'Text styles'],
  dev: ['Developer', 'Encoding', 'Web requests', 'Network', 'Inspect', 'Git', 'Keys and secrets', 'References', 'Playgrounds'],
  design: ['CSS generators', 'Colour', 'Graphics', 'SVG', 'Sizes and type', 'Fonts'],
  image: ['Conversion', 'Editing', 'Effects', 'Social media', 'Mockups and frames', 'Utilities'],
  pdf: ['View', 'Conversion', 'Editing', 'Pages', 'Inspect', 'Security and optimization'],
  media: ['Edit audio', 'Audio tools', 'Edit video', 'GIF and frames', 'Record'],
};
export function groupsIn(category: Category): string[] {
  const seen = [...new Set(toolsIn(category).map((t) => t.group))];
  const order = GROUP_ORDER[category] ?? [];
  const rank = (g: string) => (order.includes(g) ? order.indexOf(g) : order.length + seen.indexOf(g));
  return seen.sort((a, b) => rank(a) - rank(b));
}
export const tileUrl = (tile: TileName) => `/illustrations/${tile}.svg`;
export const toolUrl = (tool: Pick<Tool, 'slug'>) => `/tools/${tool.slug}`;
export const categoryUrl = (c: Pick<CategoryInfo, 'slug'>) => `/category/${c.slug}`;

/** Popular tools shown first on the home page. */
export const POPULAR = ['heic-to-jpg', 'pdf-merger', 'image-compressor', 'jpg-to-png', 'image-to-pdf', 'json-formatter', 'image-resizer', 'word-counter'];
