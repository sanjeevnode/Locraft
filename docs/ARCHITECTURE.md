# Architecture

## Principles

1. **Files never leave the device.** All processing happens in the browser. The Content Security Policy forbids network requests to anything but Locraft itself.
2. **One registry drives everything.** `src/tools/registry.ts` lists all 158 tools. Pages, search, categories and the sitemap are generated from it.
3. **Static first.** Astro pre-builds every page. JavaScript loads only for the interactive parts (islands), and every library (pdf-lib, pdf.js, Tesseract, ExcelJS, mammoth, libarchive…) loads only on the tools that need it.
5. **Self-hosted runtime files.** Workers, WebAssembly and models are copied into `public/vendor` at build time, so the strict Content Security Policy never needs another domain.
4. **One design system.** Tokens come from `design/tokens.json` (the Locraft Design System). Components live in `src/components/ui` and follow its rules: one 12px radius, the 60-30-10 palette, illustrated tiles.

## How a tool runs

```
/tools/png-to-jpg (static page)
  └─ <ToolRunner slug="png-to-jpg">        React island
       ├─ engineFor(slug)                  src/engines/index.ts: accept types, settings, run()
       ├─ Dropzone → File objects          read from the device, never uploaded
       ├─ run(file, options, progress)     image.ts: decode → canvas → encode
       └─ downloadBlob / zipFiles          saved from memory to the device
```

**Three runners, chosen in the registry:**
- **`file` → ToolRunner** with engine modes:
  - **`each`:** one output per input (conversions, compress, resize). Results download one by one or as a ZIP, and images or text can be previewed.
  - **`combine`:** one output from all inputs (PDF Merger, Image to PDF, collage), or a report with several outputs (image and PDF comparison). `maxFiles` limits comparisons to two.
  - **`expand`:** several outputs from one input (split, extract, favicons).
  - **`inspect`:** facts about each file (hashes, metadata, word counts), each with a copy button.
  - `prefill(file)` fills settings from the first file (a PDF's title, current bookmarks, a workbook's sheet names). Changing a setting after a run marks results as stale.
- **`text` → TextRunner:** live input → result, or two inputs (`pair`) for comparison. Results can be text, stats, rows, a diff, a JSON tree or a file with a preview (QR codes, decoded images).
- **`custom` → CustomTool:** hands-on editors loaded per tool: CropStudio (cropper, passport and profile photos), ColorPicker, PdfStudio (editor, signer, redactor) and FormFiller.

**Coordinates in the PDF editors:** objects are stored as fractions of the page as displayed (origin top-left). `pdfedit.ts` maps them onto the PDF, taking page rotation and crop boxes into account, so edits land in the same place on rotated pages.

**Shared document model:** Markdown (via marked), HTML (via turndown → Markdown) and plain text all become the same blocks (`docmodel.ts`). `pdfwrite.ts` lays them out as PDF and `docs.ts` writes them as DOCX, so every format supports headings, lists, links, code and tables.

**PDF to Word:** a PDF holds no tables, only text at positions and drawn lines. `pdfword.ts` reads both with pdf.js (the text, and the lines, shading and pictures from the page's drawing commands) and `pdftable.ts`, which is plain geometry with no PDF or Word code in it, finds the tables two ways: grids from lines that cross (thin filled bars count as lines, a missing line means a merged cell), and tables without lines from text that keeps to the same columns, with the same gaps running down the page between them. Lists, and two or three columns of sentences, are told apart from tables and read in order. The `docx` library then writes real Word tables. Charts and other drawings made of lines are not converted.

**Error handling:** errors carry a code (`unsupported_format`, `too_large`, `password_protected`, `damaged_file`) and a plain message shown on the file's row. The codes are what anonymous usage counts will report later.

## Next steps in the architecture

- **Web Workers** for heavy work (large PDFs, OCR), so the page stays responsive.
- **Service worker** for installing and offline use.
- **Admin dashboard:** Astro on-demand routes (Vercel adapter) for `/api/collect` and `/admin`, with Upstash Redis and Brevo. Planned in `project-docs/Locraft/05-admin-dashboard.md`.
