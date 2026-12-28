# PDFQuill Image Tools, Passport Photo & Target-Size Compression Design Specification

**Date:** 2026-11-30  
**Features:** Images-to-PDF Ordering Fix, Exact Target-Size Compression (PDF & Image), Image Merge, Passport Size Photo Maker, Image Resizer & DPI Converter, Image Crop/Rotate/Flip, Signature Maker & Resizer  
**Status:** Draft for Review  
**Target Platform:** Web Client (`webapp/client`) & Desktop (`Tauri v2`)

---

## 1. Overview & Objectives

This specification defines upgrades to existing PDFQuill tools and a suite of Pi7-inspired (`image.pi7.org`) client-side image utilities tailored for document preparation, online portals, exams, and visa/passport applications.

### Key Objectives
1. **100% Client-Side & Private:** All image rendering, cropping, merging, DPI chunk injection, AI background removal, and target-size compression execute locally in the browser/Tauri webview.
2. **Fix Existing Gaps:**
   - Enable visual thumbnail previews and full drag-and-drop + button reordering in **Images to PDF** (`convert`) and fix non-PNG/JPEG image embedding (e.g., WebP).
   - Add **Exact Target File Size (KB / MB)** compression alongside existing preset/slider controls in both **Compress PDF** (`compress`) and **Compress Image** (`compress-image`).
3. **New Image & Photo Studio Tools:**
   - **Image Merge** (`image-merge`) — horizontal, vertical, grid, and Photo + Signature layouts with alignment, spacing, borders, and optional target-KB export.
   - **Passport Size Photo Maker** (`passport-photo`) — country/custom dimension presets, interactive pan/zoom/rotate + face alignment guides, AI background replacement (`@imgly/background-removal`), and single-photo or printable-sheet (A4 / 4×6 / Half-A4 / 5×7) export.
   - **Image Resizer & DPI Converter** (`resize-image`) — resize by `px`, `cm`, `mm`, or `inches`, embed JFIF/PNG `pHYs` DPI metadata, and optionally cap file size in KB/MB.
   - **Image Crop, Rotate & Flip** (`crop-image`) — interactive aspect-ratio, circle/rounded crop, rotation, and flip.
   - **Signature Maker & Resizer** (`signature-maker`) — draw or upload signatures, clean paper backgrounds, auto-trim margins, and export to exact pixel or KB limits.

---

## 2. Architecture & File Structure

To avoid bloating `webapp/client/src/App.tsx`, pure processing logic lives under `webapp/client/src/lib/` and interactive studio workspaces live under `webapp/client/src/components/image-tools/`:

```text
webapp/client/src/
├── components/
│   └── image-tools/
│       ├── SortableFileQueue.tsx       # Shared drag-and-drop + up/down queue with image thumbnails
│       ├── TargetSizeControl.tsx       # Reusable KB/MB input + quick preset chips (50KB..2MB)
│       ├── ImageMergeWorkspace.tsx     # Live-preview image merger (horizontal/vertical/grid/photo+sig)
│       ├── PassportPhotoWorkspace.tsx  # Interactive passport photo editor + print sheet generator
│       ├── ImageCropWorkspace.tsx      # Interactive crop, aspect ratio, shape, rotate & flip studio
│       └── SignatureMakerWorkspace.tsx # Draw/upload signature, background cleaner, auto-trim & export
└── lib/
    ├── imageToolsMath.ts               # Pure unit-testable math: unit conversions, DPI chunk writers,
    │                                   # merge layout geometry, print-sheet tiling, target-size search
    ├── imageToolsMath.test.ts          # Node unit tests (`node:test`)
    ├── imageProcessing.ts              # Canvas pipelines: target-size compression, merge, passport,
    │                                   # resize+DPI, crop/rotate/flip, signature cleanup & export
    └── pdfProcessing.ts                # Updated `imagesToPdf` (WebP support) + `compressPdfToTargetSize`
```

### Integration Strategy in `App.tsx`
- **Unified Queue & Options Tools** (`merge`, `convert`, `compress`, `compress-image`, `resize-image`): Render inside the standard `App.tsx` workspace layout, using `SortableFileQueue` (for multi-file ordered tools) and `TargetSizeControl`.
- **Interactive Live-Canvas Tools** (`image-merge`, `passport-photo`, `crop-image`, `signature-maker`): Render their dedicated workspace component inside the `activeTool` workspace area (preserving the top navbar, "Back to all tools" button, daily usage tracking, and `handleNativeDownload` support for Tauri).

---

## 3. Existing Tool Upgrades

### 3.1 Images to PDF (`convert`) Ordering & Format Fix
- **UI (`SortableFileQueue.tsx`):**
  - Used for `merge`, `convert`, and `image-merge`.
  - Displays numbered order badges (`1`, `2`, `3`, ...), `48×48` object-URL image thumbnails (when `file.type.startsWith('image/')`), file name, size, HTML5 drag-and-drop reordering, and accessible up/down buttons (`Move up` / `Move down` / `Remove`).
  - Object URLs created for queue thumbnails are revoked via `useEffect` cleanup whenever files are removed or the tool exits.
- **Processing (`pdfProcessing.ts` → `imagesToPdf`):**
  - Previously, `imagesToPdf` branched only on `file.type === 'image/png'`, passing everything else to `pdfDoc.embedJpg`, which fails on `.webp` or other browser-decodable image formats.
  - Updated logic:
    - If `image/png` → `embedPng(bytes)` directly.
    - If `image/jpeg` → `embedJpg(bytes)` directly.
    - Otherwise (e.g., `image/webp`, `image/bmp`, `image/gif`) → decode via `<img>` + `<canvas>`, re-encode to PNG (preserving transparency) or JPEG, and embed into `pdf-lib`.

### 3.2 Exact Target File Size Compression (`compress` & `compress-image`)

#### Shared UI (`TargetSizeControl.tsx`)
- Mode switcher: **Presets / Quality** (existing UI) vs. **Target Size (KB / MB)** (new).
- Numeric target input + unit toggle (`KB` / `MB`), validated to `>= 5 KB`.
- Quick preset buttons: `20 KB`, `50 KB`, `100 KB`, `200 KB`, `500 KB`, `1 MB`.
- Displays a **Size Result Banner** on completion: `Original: X KB → Compressed: Y KB (Z% smaller)`, plus an informational notice if the requested target is smaller than the minimum achievable size (delivering the closest possible file instead of failing).

#### Image Target-Size Algorithm (`compressImageToTargetSize`)
- Inputs: `files: File[]`, `targetBytes: number`, `outputFormat: 'jpeg' | 'webp'`.
- For each file:
  1. Decode image into offscreen canvas (flattening transparent areas onto `#ffffff` when exporting JPEG).
  2. **Stage 1 (Quality Binary Search at `scale = 1.0`):** Binary-search `quality` over `[0.10, 0.95]` (7 iterations) to find the highest quality whose encoded `Blob.size <= targetBytes`.
  3. **Stage 2 (Resolution + Quality Fallback):** If `quality = 0.10` at `scale = 1.0` still exceeds `targetBytes`, binary-search `scale` over `[0.15, 0.92]` (6 iterations) while testing `quality = 0.75` and `0.25`, then run a final 5-step quality binary search at the chosen scale to maximize visual sharpness under `targetBytes`.
  4. **Stage 3 (Minimum Bound):** If even `scale = 0.15, quality = 0.10` exceeds `targetBytes`, return that smallest achieved blob and flag `targetReached: false` in metadata.
- Single file returns `{ url, extension, originalBytes, outputBytes, targetReached }`; multiple files bundle into a ZIP and report aggregate `originalBytes` vs. `outputBytes`.

#### PDF Target-Size Algorithm (`compressPdfToTargetSize`)
- Inputs: `file: File`, `targetBytes: number`.
- Loads the PDF once via `pdfjs-dist` (`totalPages`).
- Evaluates candidate `(scale, quality)` compression profiles using a binary search across an ordered quality ladder (from `scale: 1.8, quality: 0.88` down to `scale: 0.55, quality: 0.25`, 12 steps -> at most 4–5 renders).
- Optimization for speed on multi-page PDFs:
  - First estimates byte budget per page (`targetBytes / totalPages`), running the binary search on a fast representative sample (up to first 3 pages) to narrow down the starting tier, then renders all pages and refines +/- 1 tier if the full PDF exceeds `targetBytes`.
- Reports `originalBytes`, `outputBytes`, and `targetReached`.

---

## 4. New Tools Specifications

### 4.1 Image Merge (`image-merge`)
- **Workspace:** `ImageMergeWorkspace.tsx` (uses `SortableFileQueue` + live `<canvas>` preview + right-hand control panel).
- **Layout Modes:**
  - `horizontal` — side-by-side left-to-right.
  - `vertical` — stacked top-to-bottom.
  - `grid` — configurable columns (`2`, `3`, `4`).
  - `photo-signature` — dedicated layout placing Image 1 (Photo) above Image 2 (Signature) with an optional subtle label/divider or slight stamp-overlap option (`overlapPx`).
- **Alignment Modes:**
  - `proper-align`: In horizontal mode, scales all images to match the target/smallest/largest height; in vertical mode, scales all images to match a uniform width; in grid mode, fits cells uniformly (`contain` or `cover`).
  - `free-style`: Keeps original pixel dimensions, centering each image along the cross-axis.
- **Styling & Output:**
  - Gap/spacing (`0–80 px`), outer padding (`0–80 px`), border width (`0–20 px`) & color, canvas background (`transparent` for PNG, or `#ffffff` / custom hex).
  - Output format: `PNG`, `JPG`, `WebP`.
  - Optional **Compress to Target Size (KB / MB)** toggle powered by `compressImageToTargetSize`.

### 4.2 Passport Size Photo Maker (`passport-photo`)
- **Workspace:** `PassportPhotoWorkspace.tsx` — single-image studio with live framing canvas, AI background panel, and print sheet preview.
- **Dimension Presets (computed at `300 DPI` by default, or user-selected DPI):**
  - India / EU / UK / Australia / Nepal / Japan: `35 × 45 mm` (`413 × 531 px` at 300 DPI)
  - USA / India OCI: `2 × 2 in` (`600 × 600 px` at 300 DPI)
  - Canada: `50 × 70 mm` (`591 × 827 px`)
  - China: `33 × 48 mm` (`390 × 567 px`)
  - PAN Card (India): `25 × 35 mm` (`295 × 413 px`)
  - Custom: User enters width, height, and unit (`mm`, `cm`, `in`, `px`).
- **Interactive Framing & Adjustments:**
  - Drag to pan, zoom slider (`0.5×` to `3.0×`), fine rotation (`-15°` to `+15°`) + quick `90°` rotate.
  - Toggleable **Head & Eye Alignment Guide** overlay (oval head zone + eye-level band matching standard passport proportions).
  - Sliders for Brightness (`-40` to `+40`), Contrast (`-40` to `+40`), and Saturation (`-40` to `+40`).
- **AI Background Replacement:**
  - Button: **Remove & Replace Background** — runs existing `removeBackground` (`@imgly/background-removal`) locally, caches the transparent foreground cutout in component state so switching background colors is instant without re-running the ML model.
  - Color Swatches: White (`#ffffff`), Off-White (`#f8fafc`), Light Blue (`#dbeafe`), Studio Blue (`#2563eb`), Neutral Gray (`#e2e8f0`), plus custom color picker.
- **Export Modes:**
  1. **Single Photo:** Exact preset pixel dimensions with embedded `300 DPI` metadata (`JPG` or `PNG`) and optional **Target Size (KB)** cap (e.g., `20 KB` / `50 KB` for portal uploads).
  2. **Print Sheet:** Paper presets (`4×6 in` / `102×152 mm`, `5×7 in`, `Half-A4`, `A4` `210×297 mm`) at `300 DPI`. Automatically calculates maximum grid copies (or lets user pick `2`, `4`, `6`, `8`, `Custom`), configurable margin & gap (`mm`), optional thin gray cut lines, and exports as **PNG**, **JPG**, or **Print-Ready PDF** (via `pdf-lib` with exact physical page points `72 pt/in`).

### 4.3 Image Resizer & DPI Converter (`resize-image`)
- **Queue & Batch Support:** Single or multiple images (`JPG`, `PNG`, `WebP`).
- **Resize Modes:**
  - By **Pixels (`px`)**, **Centimeters (`cm`)**, **Millimeters (`mm`)**, **Inches (`in`)**, or **Percentage (`%`)**.
  - Aspect ratio lock toggle (computes height automatically from first/each image when enabled).
  - Quick portal presets (e.g., `1920×1080`, `1080×1080`, `300×80 Signature`, `200×230 Photo`).
- **DPI Converter (`imageToolsMath.ts`):**
  - User selects DPI (`72`, `96`, `150`, `200`, `300`, `600`).
  - Converts physical units (`cm`, `mm`, `in`) to pixel dimensions using `px = inches * dpi`.
  - **Binary DPI Metadata Injection:**
    - **JPEG:** Rewrites/inserts the `APP0` (`JFIF\0`) density units (`1` = DPI) and `Xdensity` / `Ydensity` big-endian uint16 fields.
    - **PNG:** Inserts or replaces the `pHYs` chunk (`pixelsPerMeter = Math.round(dpi / 0.0254)`, unit specifier `1` = meter) with valid CRC-32 checksum.
- **Output:** Format (`Keep Original` / `JPG` / `PNG` / `WebP`) + optional **Target Size (KB / MB)** compression.

### 4.4 Image Crop, Rotate & Flip (`crop-image`)
- **Workspace:** `ImageCropWorkspace.tsx`.
- **Features:**
  - Interactive pointer-draggable crop box with 8 resize handles (corners + edges).
  - Aspect ratio presets: `Free`, `1:1 (Square)`, `4:5`, `3:4`, `16:9`, `3:2`.
  - Shape mask: `Rectangle`, `Rounded Corners` (adjustable radius), or `Circle / Oval` (outputs transparent PNG or solid-background JPG).
  - Transform controls: `Rotate Left 90°`, `Rotate Right 90°`, `Fine Angle (-45°..+45°)`, `Flip Horizontal`, `Flip Vertical`.
  - Live output dimensions readout (`W × H px`) and format selector (`PNG`, `JPG`, `WebP`).

### 4.5 Signature Maker & Resizer (`signature-maker`)
- **Workspace:** `SignatureMakerWorkspace.tsx`.
- **Dual Input Modes:**
  - **Draw Signature:** Smooth quadratic-curve canvas pad with pen thickness (`1–10 px`) and ink color (`Black`, `Blue`, `Dark Navy`, custom).
  - **Upload Photo/Scan:** Upload a photographed signature on paper; apply **Paper Background Removal** (luminance/white-threshold slider that converts light paper pixels to alpha=0 while preserving dark ink strokes) + **Ink Color Override** + brightness/contrast boost.
- **Post-Processing & Export:**
  - Toggle **Auto-Trim Whitespace** (crops tight around non-transparent ink bounds with optional padding).
  - Size presets: `Original / Tight Trim`, `300 × 80 px`, `200 × 60 px`, `140 × 60 px`, or Custom `W × H px`.
  - Output format: `Transparent PNG` or `White-Background JPG` with optional **Target Size (KB)** (e.g., `10 KB`, `20 KB`, `50 KB`) and **DPI** setting (`200` / `300` DPI).

---

## 5. Tool Registry, Grouping & Navigation (`App.tsx`)

### New `Tool` IDs
Add `'image-merge' | 'passport-photo' | 'resize-image' | 'crop-image' | 'signature-maker'` to the `Tool` union and `tools` array in `App.tsx`, each with `acceptsImages: true`.

### Updated `toolGroups` Categories
1. **Edit & Organize (PDF):** `edit-pdf`, `merge`, `split`, `rotate`, `watermark`, `page-numbers`, `organize`, `flatten-pdf`, `protect-pdf`, `unlock-pdf`
2. **Convert & Compress:** `compress`, `convert`, `pdf-to-image`, `compress-image`, `html-to-pdf`, `svg-to-png`, `pdf-to-markdown`, `jpg-to-png`, `png-to-jpg`, `image-to-webp`, `webp-to-jpg`
3. **Image & Photo Studio:** `image-merge`, `passport-photo`, `resize-image`, `crop-image`, `signature-maker`
4. **AI & Extraction:** `remove-bg`, `ocr`, `ocr-extract`

### Rate Limiting & Desktop Support
- Interactive studio tools invoke the same `pdfquill_usage_${today}` check and increment logic on export/download generation, and route downloads through `handleNativeDownload` when `isNative()` is true.

---

## 6. Error Handling & Memory Safety

- **Object URL Lifecycle:** All preview URLs (`SortableFileQueue`, `ImageMergeWorkspace`, `PassportPhotoWorkspace`, `SignatureMakerWorkspace`) are tracked and revoked via `URL.revokeObjectURL` on item removal, reset, or unmount.
- **Unreachable Target Size:** When a user requests an impossible target (e.g., `5 KB` for a `4000×3000` photo or multi-page PDF), the compressor returns the smallest valid output instead of throwing, and displays a clear warning showing the achieved size.
- **Canvas Size Limits:** Clamp extreme custom pixel inputs (e.g. max `10000 × 10000 px`) with a validation message to prevent browser canvas memory crashes.
- **Transparency Handling:** Any conversion/compression targeting `image/jpeg` automatically composites onto a solid background (`#ffffff` by default) so transparent areas never turn black.

---

## 7. Verification & Testing Plan

1. **Automated Unit Tests (`node --experimental-strip-types --test`):**
   - `imageToolsMath.test.ts`:
     - Unit conversions (`mm`, `cm`, `in` ↔ `px` at 72/150/300/600 DPI).
     - JPEG `APP0` JFIF DPI byte injection & PNG `pHYs` chunk + CRC-32 verification (round-trip byte inspection).
     - Image merge layout geometry (`horizontal`, `vertical`, `grid`, `proper-align` vs `free-style`).
     - Passport print sheet tiling math (`A4`, `4×6`, `Half-A4`, `5×7` capacity & centered grid coordinates).
     - Auto-trim bounding box calculation on raw RGBA pixel buffers.
   - `pdfProcessing.test.ts` (or extending existing tests):
     - `imagesToPdf` order preservation and multi-page output verification.
2. **Build & Lint Verification:**
   - `npm run build` (`tsc -b && vite build`) passes with zero TypeScript errors.
   - `npm run lint` passes cleanly.
3. **Interactive UI & Export Verification:**
   - **Images to PDF:** Upload 3+ images, drag/reorder them, export PDF, verify page order matches.
   - **Target Size Compression:** Compress a >1 MB image to `100 KB` and a multi-page PDF to `200 KB`; verify output file sizes and preview rendering.
   - **Image Merge:** Merge photo + signature and 3-image horizontal/grid collage; verify alignment and download.
   - **Passport Photo:** Crop with `35×45 mm`, replace background with light blue using AI, export single `50 KB` JPG and `4×6` printable PDF sheet.
   - **Resize + DPI, Crop, Signature Maker:** Verify output dimensions, JPEG/PNG DPI headers, transparent signature cleanup, and dark mode styling across desktop and mobile widths.
