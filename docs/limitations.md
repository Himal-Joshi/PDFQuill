# Limitations

All items below are derived directly from the code and dependencies in this repository. Unverified items are marked `TODO`.

## Browser Memory & File Sizes

- **Full-file buffering in RAM:** PDF and image helpers read inputs fully into memory (`file.arrayBuffer()`, `Uint8Array`, `Blob`, and `JSZip` archives) with no streaming. Very large PDFs or many high-resolution pages can exhaust browser tab memory.
- **High-resolution canvas rendering:** `pdfToImages`, `flattenPdf`, and OCR render pages at `scale: 2.0` onto `<canvas>` elements (`pdfProcessing.ts`, `ocrProcessing.ts`). `flattenPdf` embeds lossless PNGs, so flattened PDFs can be substantially larger than the input.
- **PDF to Markdown upload cap:** `pdfToMdProcessing.ts` and `api/pdf_to_md.py` enforce a **4.5 MB** file size limit (Vercel payload limit; base64-encoded JSON body capped at 8 MB server-side). Vercel function `maxDuration` is **30s** (`vercel.json`).

## OCR Limitations

- **Slow multi-page OCR:** `ocrCanvas()` and `ocrDetect()` in `ocrProcessing.ts` create and terminate a new Tesseract worker **for every page** (and run an extra `osd` worker per page when `autoRotate` is enabled).
- **Non-Latin text dropped from searchable PDF layer:** `ocrMakeSearchable()` embeds `StandardFonts.Helvetica` (`pdf-lib`, WinAnsi encoding) and silently catches errors when drawing unsupported glyphs (`ocrProcessing.ts:310-320`). Non-Latin scripts (e.g. Nepali, Hindi, CJK, Arabic, Russian, Thai) can be recognized by Tesseract, but characters not supported by Helvetica are omitted from the invisible PDF text layer.
- **Heuristic table extraction:** `wordsToCsv()` groups words using a fixed `Y_TOLERANCE = 10` pixels, which can merge or split rows on skewed scans or varying font sizes.
- **Single QR per page:** `ocrExtractText()` calls `jsQR()` once per page, which returns only the first detected QR code.

## PDF Feature Limitations

- **Compression rasterizes content:** `compressPdf()` and `compressPdfToTargetSize()` re-render every page to JPEG via `pdfjs-dist` (`renderPdfWithSettings`). Selectable text, vector graphics, links, and interactive forms are converted into flat images.
- **Encrypted PDFs:** `mergePdfs`, `splitPdf`, `rotatePdf`, `watermarkPdf`, `addPageNumbers`, and `organizePdf` load files with `{ ignoreEncryption: true }` and do not prompt for a password. Use **Unlock PDF** first for encrypted documents.
- **Watermark image formats:** `watermarkPdf()` embeds `image/png` with `embedPng()` and falls back to `embedJpg()` for all other MIME types. Formats like WebP or SVG are not converted first.
- **PDF to Markdown scanned files:** `api/pdf_to_md.py` uses `pdfplumber` (no OCR) and returns HTTP `422` for image-only/scanned PDFs.
- **Fixed page-number styling:** `addPageNumbers()` always writes `N / total` in 11pt Helvetica at bottom center (`y: 24`).
- **Color vs. B&W split heuristic:** `splitPdf(..., 'color')` renders at `scale: 0.5` and classifies a page as color if `> 0.1%` of pixels have RGB channel difference `> 15`.

## Offline & CDN Dependencies

- **Web build requires CDN access:** `pdfProcessing.ts`, `ocrProcessing.ts`, and `pdfThumbnails.ts` load the `pdfjs-dist` worker from `https://unpkg.com/...`, and `tesseract.js` uses remote worker/language assets on web.
- **Thumbnails in Tauri:** `pdfThumbnails.ts:10` hardcodes the `unpkg.com` CDN worker without checking `isNative()`, unlike `ocrProcessing.ts:9-13`.

## Client-Side Auth & Rate Limiting

- Daily limits (`2` guest / `10` signed-in) are stored in browser `localStorage` (`pdfquill_usage_YYYY-MM-DD`) and can be bypassed by clearing site data or using another browser profile.
- `TODO:` Document maximum reliable PDF page count and file size benchmarks across Chrome, Firefox, and Safari.
- `TODO:` Confirm behavior with PDF/A, digital signatures, XFA forms, and CMYK PDFs in `pdf-lib` and `pdfjs-dist`.
