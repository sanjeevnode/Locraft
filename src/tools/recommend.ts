// Which tools to suggest next: hand-picked pairs where we know the usual next step, then tools
// that open what this tool produces. Pure data, so it runs at build time and in the browser.
import { POPULAR, TOOLS, isConversion, toolBySlug, type Tool } from './registry';

/** Next steps people commonly take, written by hand. */
const PAIRS: Record<string, string[]> = {
  'heic-to-jpg': ['image-compressor', 'image-resizer', 'image-to-pdf'],
  'heic-to-png': ['image-compressor', 'image-background-remover', 'image-to-pdf'],
  'image-to-pdf': ['pdf-compressor', 'pdf-merger', 'pdf-page-number-generator'],
  'pdf-merger': ['pdf-compressor', 'pdf-page-number-generator', 'pdf-password-protector'],
  'pdf-splitter': ['pdf-merger', 'pdf-compressor', 'pdf-to-jpg'],
  'pdf-compressor': ['pdf-password-protector', 'pdf-merger', 'pdf-signer'],
  'pdf-to-jpg': ['image-compressor', 'image-to-pdf', 'image-collage-maker'],
  'pdf-to-png': ['image-compressor', 'image-to-text-ocr', 'image-to-pdf'],
  'pdf-to-text': ['word-counter', 'text-cleaner', 'txt-to-docx'],
  'pdf-signer': ['pdf-password-protector', 'pdf-flattening-tool', 'pdf-compressor'],
  'pdf-form-filler': ['pdf-flattening-tool', 'pdf-signer', 'pdf-password-protector'],
  'pdf-editor': ['pdf-flattening-tool', 'pdf-compressor', 'pdf-signer'],
  'pdf-ocr': ['pdf-to-text', 'pdf-to-word', 'pdf-compressor'],
  'pdf-to-word': ['document-word-counter', 'docx-to-markdown', 'docx-to-html'],
  'image-background-remover': ['image-background-changer', 'image-cropper', 'image-compressor'],
  'image-cropper': ['image-resizer', 'image-compressor', 'image-to-pdf'],
  'image-resizer': ['image-compressor', 'image-to-pdf', 'image-watermark-tool'],
  'image-compressor': ['image-to-pdf', 'image-metadata-remover', 'image-to-base64'],
  'image-upscaler': ['image-sharpener', 'image-compressor', 'image-enhancer'],
  'image-to-text-ocr': ['text-cleaner', 'word-counter', 'txt-to-docx'],
  'passport-photo-maker': ['compress-image-to-kb', 'image-to-pdf', 'image-resizer'],
  'compress-image-to-kb': ['image-to-pdf', 'image-metadata-remover', 'passport-photo-maker'],
  'image-redactor': ['image-compressor', 'image-to-pdf', 'image-cropper'],
  'profile-picture-maker': ['image-compressor', 'image-border-tool', 'favicon-generator'],
  'docx-to-markdown': ['markdown-to-pdf', 'markdown-to-html', 'word-counter'],
  'markdown-to-html': ['html-formatter', 'html-to-pdf', 'html-to-docx'],
  'excel-to-csv': ['csv-to-json', 'csv-splitter', 'csv-merger'],
  'csv-to-json': ['json-formatter', 'json-viewer', 'json-to-excel'],
  'json-formatter': ['json-viewer', 'json-to-csv', 'json-minifier'],
  'zip-extractor': ['file-hash-generator', 'zip-creator', 'file-format-detector'],
  'zip-creator': ['zip-password-protector', 'file-hash-generator', 'zip-extractor'],
  'zip-password-protector': ['password-generator', 'file-hash-generator', 'zip-extractor'],
  'password-generator': ['zip-password-protector', 'pdf-password-protector', 'hash-generator'],
};

/** What a tool opens and what it gives back, from its format list. */
export function io(t: Tool): { input: string[]; output: string[] } {
  if (isConversion(t)) return { input: t.formats.slice(0, -1), output: t.formats.slice(-1) };
  return { input: t.formats, output: t.formats };
}

/** Up to n tools to suggest after `tool`. */
export function nextSteps(tool: Tool, n = 4): Tool[] {
  const picked: Tool[] = [];
  const add = (t: Tool | undefined) => { if (t && t.slug !== tool.slug && !picked.includes(t) && picked.length < n) picked.push(t); };
  for (const s of PAIRS[tool.slug] ?? []) add(toolBySlug.get(s));
  const { input, output } = io(tool);
  const scored = TOOLS.filter((c) => c.slug !== tool.slug && !picked.includes(c)).map((c) => {
    const cio = io(c);
    if (!cio.input.some((f) => output.includes(f))) return { c, score: -1 };
    // Converting straight back is never a useful next step.
    const backwards = isConversion(c) && isConversion(tool) && cio.output.every((f) => input.includes(f));
    let score = backwards ? -1 : 3;
    if (c.group !== tool.group) score += 2;
    if (POPULAR.includes(c.slug)) score += 1;
    if (c.category === tool.category) score += 1;
    return { c, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  for (const { c } of scored) add(c);
  return picked;
}

/** Suggestions from someone's recent tools: the next steps of what they used, minus what they already use. */
export function forYou(recent: string[], n = 4): Tool[] {
  const used = new Set(recent);
  const out: Tool[] = [];
  for (const slug of recent) {
    const t = toolBySlug.get(slug);
    if (!t) continue;
    for (const s of nextSteps(t, 6)) if (!used.has(s.slug) && !out.includes(s) && out.length < n) out.push(s);
  }
  return out;
}
