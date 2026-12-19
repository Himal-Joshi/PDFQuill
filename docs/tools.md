# Tools Reference

All PDF tools live in `webapp/client/src/App.tsx` (registered in the `tools` array) and delegate to modules under `webapp/client/src/lib/`.

## PDF Tools

| Tool (`id`) | What it does | Inputs & Options | Limits / Auth | Library / Handler |
| --- | --- | --- | --- | --- |
| **Merge PDF** (`merge`) | Combines multiple PDFs in order into one PDF | Multiple PDFs | Daily limit; `ignoreEncryption: true` | `pdf-lib` (`mergePdfs`) |
| **Split PDF** (`split`) | Splits every page to ZIP, extracts a range to PDF, or splits Color vs. B&W pages | 1 PDF; mode: `all`, `range` (e.g. `1,3,5-7`), or `color` | `color` mode requires Google sign-in; daily limit | `pdf-lib`, `jszip`, `pdfjs-dist` (`splitPdf`) |
| **Compress PDF** (`compress`) | Re-renders pages as JPEG inside a new PDF | 1 PDF; preset (`low`: 2.0x/0.9, `medium`: 1.5x/0.7, `high`: 1.0x/0.5) or target KB (min 5 KB) | Rasterizes text/vectors to images; daily limit | `pdfjs-dist` + `pdf-lib` (`compressPdf`, `compressPdfToTargetSize`) |
| **Rotate PDF** (`rotate`) | Adds rotation angle modulo 360° | 1 PDF; angle (`rotation`), mode `all` or `specific` page range | Daily limit | `pdf-lib` (`rotatePdf`) |
| **Watermark PDF** (`watermark`) | Stamps centered diagonal text (`DRAFT` default) or scaled image across pages | 1 PDF; `text` or `image` (PNG/JPG) | **Requires Google sign-in**; daily limit | `pdf-lib` (`watermarkPdf`) |
| **Page Numbers** (`page-numbers`) | Draws `N / total` centered near the bottom edge (`y: 24`) | 1 PDF; fixed Helvetica 11pt style | Daily limit | `pdf-lib` (`addPageNumbers`) |
| **Organize Pages** (`organize`) | Reorders or deletes pages via drag-and-drop or page list | 1 PDF; `reorder` or `delete`, page sequence | Cannot delete all pages; daily limit | `pdf-lib` (`organizePdf`) |
| **Images to PDF** (`convert`) | Embeds images onto pages sized to each image's dimensions | Multiple PNG/JPG (or rasterized) images | Daily limit | `pdf-lib` (`imagesToPdf`) |
| **PDF to Image** (`pdf-to-image`) | Renders each page at `scale: 2.0` as PNG | 1 PDF; 1 page returns `.png`, multi-page returns `.zip` | Daily limit | `pdfjs-dist` + `jszip` (`pdfToImages`) |
| **HTML to PDF** (`html-to-pdf`) | Renders pasted HTML or an uploaded HTML file to a PDF blob | Raw HTML string or 1 HTML file | Daily limit; sets `element.innerHTML` directly | `html2pdf.js` (`App.tsx`) |
| **PDF to Markdown** (`pdf-to-markdown`) | Extracts text and tables as Markdown via serverless API | 1 `.pdf` file | **Server upload**; max **4.5 MB**; text-based PDFs only (422 on scanned) | `pdfToMdProcessing.ts` → `api/pdf_to_md.py` (`pdfplumber`) |
| **OCR — Make Searchable** (`ocr`) | Renders pages at `scale: 2.0` and overlays invisible (`opacity: 0`) text | 1 PDF; 20 languages, optional `autoRotate` | **Requires Google sign-in**; uses `Helvetica` for text layer | `pdfjs-dist`, `tesseract.js`, `pdf-lib` (`ocrMakeSearchable`) |
| **OCR — Extract Text** (`ocr-extract`) | Extracts text + confidence score inline | 1 PDF; 20 languages, `autoRotate`, `detectQr`, `extractTables` (CSV) | **Requires Google sign-in**; daily limit | `pdfjs-dist`, `tesseract.js`, `jsqr` (`ocrExtractText`) |
| **Flatten PDF** (`flatten-pdf`) | Renders every page at `scale: 2.0` to lossless PNG and re-embeds into a new PDF | 1 PDF | Output can be larger than input; daily limit | `pdfjs-dist` + `pdf-lib` (`flattenPdf`) |
| **Lock PDF** (`protect-pdf`) | Encrypts PDF with 256-bit password (same user and owner password) | 1 PDF + required password | Daily limit *(no sign-in required)* | `qpdf-run` WASM (`protectPdf`) |
| **Unlock PDF** (`unlock-pdf`) | Decrypts password-protected PDF | 1 PDF + required password | **Requires Google sign-in**; daily limit | `qpdf-run` WASM (`unlockPdf`) |
| **Edit PDF** (`edit-pdf`) | Interactive canvas editor for annotations and signatures | 1 PDF; text, image, freehand draw, shape, signature, check/cross/date stamps | Daily limit | `components/editor/*`, `lib/pdfEditorProcessing.ts` |

## Image Tools

The app also registers 12 image tools in `App.tsx`, powered by `lib/imageProcessing.ts` and `components/image-tools/*`:

- **Compress Image** (`compress-image`) — quality/scale JPEG or target KB (JPEG/WebP).
- **Image Resizer & DPI** (`resize-image`) — resize by `px`, `mm`, `cm`, `in`, or `%`, DPI presets, optional target KB.
- **Crop & Transform Image** (`crop-image`) — aspect presets, rotation, flips, rounded/circle masks.
- **Background Remover** (`remove-bg`) — AI background removal via `@imgly/background-removal`.
- **Merge Images** (`image-merge`) — side-by-side, stacked, grid, or Photo + Signature.
- **Passport Photo Maker** (`passport-photo`) — ID/visa/PAN presets, AI background, print sheet PDF export.
- **Signature Maker** (`signature-maker`) — draw or clean scanned signatures with auto-trim, DPI, and KB limit.
- **Format Conversions** — `svg-to-png`, `jpg-to-png`, `png-to-jpg`, `image-to-webp`, `webp-to-jpg`.

## Shared Limits

- **Web guest:** 2 operations/day (`localStorage`).
- **Web signed-in (Google):** 10 operations/day (`localStorage`).
- **Desktop (Tauri):** unlimited (`isNative()` returns `true`).
