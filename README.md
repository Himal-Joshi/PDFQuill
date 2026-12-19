# PDFQuill

A privacy-first, client-side React and Vite toolkit for everyday PDF editing, conversion, security, OCR, and image processing.

**Live Demo:** [https://pdfquill.vercel.app](https://pdfquill.vercel.app)

[![License: Custom (Non-Commercial)](https://img.shields.io/badge/license-PDFQuill%20Non--Commercial-blue.svg)](LICENSE)
[![Release Desktop App](https://github.com/Himal-Joshi/PDFQuill/actions/workflows/release.yml/badge.svg)](https://github.com/Himal-Joshi/PDFQuill/actions/workflows/release.yml)

<!-- TODO: Add a push/PR CI workflow if you want general build status; release.yml currently triggers only on v* tags and workflow_dispatch. -->

## Privacy

- Core PDF and image tools run **100% in your browser** using WebAssembly (`qpdf-run`, `tesseract.js`), `pdf-lib`, `pdfjs-dist`, `html2pdf.js`, `jszip`, and `@imgly/background-removal`. Those files never leave your device.
- **Exception — PDF to Markdown:** sends the uploaded PDF (up to 4.5 MB, base64-encoded JSON) to the `/api/pdf_to_md` serverless function (`webapp/client/api/pdf_to_md.py`).
- **Firebase Auth** (`firebase/auth`) is used only for Google sign-in.
- **Daily usage counts** are stored locally in browser `localStorage` (`pdfquill_usage_YYYY-MM-DD`), not in Firebase or on a server.
- In the web build, `pdfjs-dist` loads its worker from `unpkg.com` (and Tesseract.js uses its default remote worker/language assets). The Tauri desktop build loads local bundled assets instead.

## Features

### Organize & Edit
- **Edit PDF** — Add text, images, freehand drawings, shapes (`rectangle`, `circle`, `line`), signatures, and check/cross/date stamps.
- **Merge PDF** — Combine multiple PDFs into a single file.
- **Split PDF** — Extract all pages, a page range, or split Color vs. B&W pages *(Color vs. B&W requires sign-in)*.
- **Organize Pages** — Visually reorder or delete pages.
- **Rotate PDF** — Rotate all pages or specific pages.
- **Compress PDF** — Reduce file size using `low` / `medium` / `high` presets or a target KB/MB size.
- **Watermark PDF** — Add text or image watermarks to pages *(requires sign-in)*.
- **Page Numbers** — Stamp page numbers at the bottom center.

### Convert
- **Images to PDF** — Combine PNG or JPG images into one PDF.
- **PDF to Image** — Export PDF pages as PNG images.
- **HTML to PDF** — Convert pasted HTML or an uploaded HTML file via `html2pdf.js`.
- **PDF to Markdown** — Convert PDFs (max 4.5 MB) to structured Markdown via `/api/pdf_to_md`.
- **Image Format Conversions** — SVG to PNG, JPG to PNG, PNG to JPG, Convert to WebP, and WebP to JPG.

### Security
- **Lock PDF** — Encrypt a PDF with a password using `qpdf-run` (WASM).
- **Unlock PDF** — Remove password protection using `qpdf-run` (WASM) *(requires sign-in)*.
- **Flatten PDF** — Convert pages to uneditable images and strip metadata and forms.

### OCR
- **OCR — Make Searchable** — Overlay invisible text on scanned PDFs using Tesseract.js (WASM), with 20 languages and optional auto-rotate *(requires sign-in)*.
- **OCR — Extract Text** — Extract text with confidence scoring, optional QR code detection (`jsQR`), and CSV table extraction *(requires sign-in)*.

### Image Tools
- **Compress Image** — Adjust quality/scale or compress JPEG/WebP to a target KB/MB size.
- **Image Resizer & DPI** — Resize by `px`, `mm`, `cm`, `in`, or `%` with DPI metadata and optional target size control.
- **Crop & Transform Image** — Aspect presets, fine rotation, flips, and rounded or circle masks.
- **Background Remover** — Remove image backgrounds client-side with `@imgly/background-removal`.
- **Merge Images** — Combine images side-by-side, stacked, in a grid, or as Photo + Signature.
- **Passport Photo Maker** — Create ID/visa/PAN photos with AI background replacement, alignment guides, and printable sheets.
- **Signature Maker** — Draw or clean scanned paper signatures with auto-trim, exact dimensions, DPI, and KB limit export.

## Sign-In & Daily Limits

| Tier | Daily Limit | Environment |
| --- | --- | --- |
| Guest (anonymous) | **2 operations / day** | Web |
| Signed in with Google | **10 operations / day** | Web |
| Desktop app (Tauri) | **Unlimited** | Native (`isNative()`) |

**Features requiring Google sign-in on web:**
- Watermark PDF
- Unlock PDF
- OCR — Make Searchable
- OCR — Extract Text
- Split PDF — Color vs. B&W mode only

*(Lock PDF does not require sign-in.)*

<!-- Note: Daily usage counts are tracked per browser in localStorage under `pdfquill_usage_YYYY-MM-DD`, not in Firebase. -->

## Screenshots

<!-- TODO: Capture and add these files under docs/screenshots/ (note: .gitignore currently ignores *.png, so add `!docs/screenshots/*.png` if committing them). -->

![PDFQuill tool grid home view](docs/screenshots/home.png)
![PDFQuill interactive PDF editor](docs/screenshots/pdf-editor.png)
![PDFQuill OCR and processing workspace](docs/screenshots/ocr-workspace.png)

## Tech Stack

- **UI & Build:** React 19, TypeScript 6, Vite 8, Tailwind CSS 4, Framer Motion, Lucide React
- **PDF & Archive Processing:** `pdf-lib`, `pdfjs-dist`, `qpdf-run` (WASM), `jszip`, `html2pdf.js`
- **OCR & Vision:** `tesseract.js` (WASM), `jsqr`, `@imgly/background-removal`
- **Auth:** Firebase Auth (`firebase`) for Google sign-in
- **Desktop:** Tauri 2 (`webapp/client/src-tauri`) for Windows, macOS, and Linux
- **PDF to Markdown API:** Python serverless function (`webapp/client/api/pdf_to_md.py`)

## Local Setup

### Prerequisites
- **Node.js 20+** (per `.github/workflows/release.yml`)
- **npm**

### Environment Variables

Configure Firebase Auth in `webapp/client/.env.local` using the variables read by `webapp/client/src/lib/firebase.ts`:

```env
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_MEASUREMENT_ID=
```

<!-- TODO: Add a webapp/client/.env.example template if desired. -->

### Install & Run (Web Client)

```bash
cd webapp/client
npm install
npm run dev
```

### Scripts

**In `webapp/client/package.json`:**
- `npm run dev` — Start the Vite dev server
- `npm run build` — Run `tsc -b && vite build`
- `npm run lint` — Run ESLint (`eslint .`)
- `npm run preview` — Preview the production build locally
- `npm run setup-assets` — Download offline assets (`node scripts/download-offline-assets.js`)
- `npm run tauri` — Run Tauri CLI commands

**In root `package.json`:**
- `npm run install:all` — Install dependencies in `webapp/server` and `webapp/client`
- `npm run dev:client` — Start the client dev server
- `npm run build` — Build the web client
- `npm run lint` — Lint the web client
- `npm run dev:server` / `npm start` / `npm run check:server` — Scripts for `webapp/server` <!-- TODO: Confirm whether webapp/server is legacy and still needed. -->

## Project Structure

```text
PDFQuill/
├── .github/   # GitHub Actions workflows (release.yml for desktop builds)
├── docs/      # Design specs and implementation plans
└── webapp/    # Application workspace (client/ React + Vite + Tauri app; server/ legacy Node server)
```

## Contributing, Security & Docs

- [Contributing Guide](CONTRIBUTING.md) <!-- TODO: CONTRIBUTING.md does not exist yet in this repo. -->
- [Security Policy](SECURITY.md) <!-- TODO: SECURITY.md does not exist yet in this repo. -->
- [Documentation](docs/)

## License

This project is licensed under the **PDFQuill License Agreement** — see [LICENSE](LICENSE) for full terms.

Summary: free for personal and non-commercial use with attribution to Himal Joshi and PDFQuill. Commercial use, modification, and redistribution require prior written permission.

<!-- TODO: Update the placeholder contact email `[your.email@example.com]` in LICENSE. -->
<!-- TODO: Reconcile webapp/client/src/App.tsx (line 3920), which states "MIT License", with LICENSE. -->
