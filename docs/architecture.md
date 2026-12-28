# Architecture

PDFQuill is a single-page React + Vite application (`webapp/client`) with an optional Tauri 2 desktop wrapper (`webapp/client/src-tauri`) and one Python serverless function (`webapp/client/api/pdf_to_md.py`).

## High-Level Flow

```mermaid
flowchart LR
  User["User (Browser / Tauri)"] --> App["App.tsx (State + Routing)"]
  App -->|"PDF Tools"| PDF["lib/pdfProcessing.ts<br/>(pdf-lib, pdfjs-dist, qpdf-run WASM, jszip)"]
  App -->|"OCR"| OCR["lib/ocrProcessing.ts<br/>(tesseract.js WASM, pdfjs-dist, jsQR)"]
  App -->|"Editor"| Editor["components/editor/*<br/>(lib/pdfEditorProcessing.ts)"]
  App -->|"Image Tools"| Img["components/image-tools/*<br/>(lib/imageProcessing.ts, @imgly/background-removal)"]
  App -->|"HTML to PDF"| HTML["html2pdf.js"]
  App -->|"PDF to Markdown"| API["POST /api/pdf_to_md<br/>(api/pdf_to_md.py / pdfplumber)"]
  App -->|"Google Sign-In"| FB["lib/firebase.ts (Firebase Auth)"]
  App -->|"Daily Usage Count"| LS["localStorage<br/>(pdfquill_usage_YYYY-MM-DD)"]
```

## Entry Point & Routing

- `webapp/client/src/main.tsx` mounts `App`.
- `webapp/client/src/App.tsx` manages both view state (`main`, `pricing`, `solutions`, `privacy`, `terms`, `login`, `docs`, `get-started`, `download`) and the active tool (`activeTool`).
- Client-side routing uses `window.history.pushState` + `popstate` listeners (`navigate()` and `getInitialState()` in `App.tsx`). Tool URLs follow `/tool/<tool-id>`.
- `webapp/client/vercel.json` rewrites non-asset, non-`/api/` paths to `/index.html`.

## Component & Module Layout

| Path (under `webapp/client/src/`) | Responsibility |
| --- | --- |
| `App.tsx` | Tool registry (`tools`), workspace layout, auth/usage checks, HTML-to-PDF, marketing/docs views |
| `components/editor/` | Interactive PDF editor (`PdfEditor`, overlays for text, images, shapes, drawings, stamps, signatures) |
| `components/image-tools/` | Studio workspaces (`ImageMergeWorkspace`, `PassportPhotoWorkspace`, `ImageCropWorkspace`, `SignatureMakerWorkspace`) and shared UI |
| `lib/pdfProcessing.ts` | Merge, split, compress, rotate, watermark, page numbers, organize, images-to-PDF, PDF-to-image, flatten, lock/unlock |
| `lib/ocrProcessing.ts` | Searchable PDF generation, text/table/QR extraction (20 Tesseract languages) |
| `lib/imageProcessing.ts` | Background removal, SVG-to-PNG, format conversion, target-size compression, resize, crop, signature cleanup, passport photos |
| `lib/pdfEditorProcessing.ts` | Exports editor overlays onto PDF pages |
| `lib/pdfThumbnails.ts` | Page thumbnail and high-res preview rendering via `pdfjs-dist` |
| `lib/pdfToMdProcessing.ts` | Client wrapper posting base64 PDFs to `/api/pdf_to_md` |
| `lib/firebase.ts` | Initializes Firebase app, Auth, and `GoogleAuthProvider` from `VITE_FIREBASE_*` env vars |
| `lib/platform.ts` | Runtime checks (`isNative()` via `window.__TAURI_INTERNALS__`, `isMobile()`, `isAndroid()`, `isIOS()`) |
| `lib/auth.ts` | Legacy localStorage demo auth helper (not imported by `App.tsx`) |

## WASM & Worker Loading

- **`qpdf-run`:** `protectPdf` and `unlockPdf` call `createBrowserQpdfRunner()` and `runner.destroy()` in a `finally` block.
- **`pdfjs-dist`:**
  - `pdfProcessing.ts` and `pdfThumbnails.ts` load `pdf.worker.min.mjs` from `https://unpkg.com/pdfjs-dist@${version}/build/`.
  - `ocrProcessing.ts` checks `isNative()`: Tauri uses `/local-assets/pdfjs/pdf.worker.min.mjs`; web uses `unpkg.com`.
- **`tesseract.js`:**
  - Web uses default remote worker/core/lang assets.
  - Tauri (`isNative()`) loads `/local-assets/tesseract/*` downloaded by `scripts/download-offline-assets.js`.

## Auth & Daily Usage Limits

- **Web (`!isNative()`):**
  - `firebase.ts` handles Google sign-in (`signInWithPopup`, `signOut`, `onAuthStateChanged`).
  - `getDailyUsageInfo()` in `App.tsx` tracks operations per day in `localStorage` under `pdfquill_usage_YYYY-MM-DD`: **2/day** for guests, **10/day** for signed-in users.
  - Tool gating (`requiresUser: true`) runs purely in client state for Watermark, Unlock, OCR — Make Searchable, OCR — Extract Text, and Split PDF (Color vs. B&W mode).
- **Desktop (`isNative()`):**
  - Initializes `user` to a placeholder (`offline-user@pdfquill.local`), skips Firebase listeners, and sets `userLimit` to `Infinity`.

## Legacy Server

`webapp/server/` contains an older Express + Firebase Admin backend (`index.js`). The React client no longer calls it; only `api/pdf_to_md.py` is called from the browser.
