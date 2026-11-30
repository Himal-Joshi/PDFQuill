# Image Tools, Passport Photo & Target-Size Compression Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade PDFQuill with Images-to-PDF ordering + multi-format support, exact KB/MB target-size compression for PDFs and images, and five new client-side Pi7-inspired image tools (`image-merge`, `passport-photo`, `resize-image`, `crop-image`, `signature-maker`).

**Architecture:** Pure geometry, DPI binary chunk injection, layout tiling, and pixel auto-trim logic live in `webapp/client/src/lib/imageToolsMath.ts` (unit-tested with `node:test`). Canvas and `pdf-lib`/`pdfjs-dist` execution pipelines live in `imageProcessing.ts` and `pdfProcessing.ts`. Reusable queue/target-size controls and rich interactive studio workspaces live under `webapp/client/src/components/image-tools/`, wired into `App.tsx`.

**Tech Stack:** React 19, TypeScript 6 (`verbatimModuleSyntax`, `erasableSyntaxOnly`, `allowImportingTsExtensions`), Tailwind CSS v4, Framer Motion, Lucide React, `pdf-lib`, `pdfjs-dist`, `@imgly/background-removal`, `jszip`, Node.js built-in test runner (`node --experimental-strip-types --test`).

**Spec:** [`docs/superpowers/specs/2026-11-30-image-tools-and-compression-design.md`](file:///e:/Projects/PDFQuill/docs/superpowers/specs/2026-11-30-image-tools-and-compression-design.md)

## Global Constraints

- 100% client-side processing: all rendering, cropping, background removal, DPI metadata injection, and compression run locally in the browser/Tauri webview.
- TypeScript config enforces `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`, `noUnusedLocals: true`, `noUnusedParameters: true`, and `allowImportingTsExtensions: true`.
- Preserve existing `localStorage` daily usage limit enforcement (`pdfquill_usage_${today}`) and native Tauri downloads via `handleNativeDownload`.
- Always flatten transparent pixels onto a solid background (default `#ffffff`) before encoding `image/jpeg`.
- Build (`npm run build` in `webapp/client`) and lint (`npm run lint`) must pass cleanly with zero errors.

## Review Focus

1. **Unreachable target file size (`< minimum achievable bytes`):** Both `compressImagesToTargetSize` and `compressPdfToTargetSize` must return the smallest valid output with `targetReached: false` instead of throwing or returning empty/corrupt bytes.
2. **Non-PNG/JPEG inputs (e.g., `.webp`) in `imagesToPdf`:** `imagesToPdf` must rasterize non-PNG/JPEG images via Canvas instead of failing inside `pdfDoc.embedJpg`.
3. **JPEG `APP0` & PNG `pHYs` DPI metadata injection:** Must handle files both with and without existing `APP0`/`pHYs` segments and produce a valid PNG CRC-32 checksum.
4. **Degenerate inputs in `computeAutoTrimBounds` and `computePrintSheetLayout`:** All-transparent canvases must return safe fallback bounds; oversized passport photos on small paper must return an empty placements array without division-by-zero or infinite loops.
5. **Object URL lifecycle on file reordering & workspace updates:** Creating/reordering thumbnails or updating live previews must not leak `URL.createObjectURL` handles or revoke URLs still rendered by active `<img>` tags.

---

### Task 1: Pure Geometry, Unit Conversion, DPI Chunk Injection & Auto-Trim (`imageToolsMath.ts`)

**Files:**
- Create: `webapp/client/src/lib/imageToolsMath.ts`
- Test: `webapp/client/src/lib/imageToolsMath.test.ts`

**Interfaces:**
- Consumes: Nothing
- Produces (`webapp/client/src/lib/imageToolsMath.ts`):
  - Types: `PhysicalUnit`, `ImageMergeLayout`, `ImageMergeAlign`, `PassportPreset`, `PrintSheetPreset`, `MergePlacement`, `PrintSheetPlacement`, `TrimBounds`
  - Constants: `PASSPORT_PRESETS`, `PRINT_SHEET_PRESETS`, `TARGET_SIZE_PRESETS_KB`
  - Functions: `clampDimension`, `physicalToPixels`, `pixelsToPhysical`, `computeResizeDimensions`, `computeMergeLayout`, `computePrintSheetLayout`, `computeAutoTrimBounds`, `injectJpegDpi`, `injectPngDpi`, `formatBytes`

- [ ] **Step 1: Write the failing unit tests in `webapp/client/src/lib/imageToolsMath.test.ts`**

```typescript
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  physicalToPixels,
  pixelsToPhysical,
  computeResizeDimensions,
  computeMergeLayout,
  computePrintSheetLayout,
  computeAutoTrimBounds,
  injectJpegDpi,
  injectPngDpi,
  formatBytes,
} from './imageToolsMath.ts';

test('physicalToPixels and pixelsToPhysical convert accurately across units', () => {
  assert.equal(physicalToPixels(2, 'in', 300), 600);
  assert.equal(physicalToPixels(35, 'mm', 300), 413);
  assert.equal(physicalToPixels(4.5, 'cm', 300), 531);
  assert.equal(physicalToPixels(800, 'px', 300), 800);
  assert.equal(Math.round(pixelsToPhysical(600, 'in', 300)), 2);
});

test('computeResizeDimensions locks aspect ratio and clamps extreme bounds', () => {
  const locked = computeResizeDimensions(2000, 1000, 1000, null, 'px', 300, true);
  assert.deepEqual(locked, { width: 1000, height: 500 });

  const percent = computeResizeDimensions(1000, 500, 50, 50, '%', 300, true);
  assert.deepEqual(percent, { width: 500, height: 250 });

  const clamped = computeResizeDimensions(100, 100, 50000, 50000, 'px', 300, false);
  assert.deepEqual(clamped, { width: 10000, height: 10000 });
});

test('computeMergeLayout aligns horizontal images uniformly in proper-align mode', () => {
  const layout = computeMergeLayout(
    [
      { width: 400, height: 800 },
      { width: 300, height: 400 },
    ],
    { layout: 'horizontal', align: 'proper-align', gap: 20, padding: 10 },
  );

  assert.equal(layout.placements.length, 2);
  assert.deepEqual(layout.placements[0], { x: 10, y: 10, width: 400, height: 800 });
  assert.deepEqual(layout.placements[1], { x: 430, y: 10, width: 600, height: 800 });
  assert.equal(layout.canvasWidth, 1040);
  assert.equal(layout.canvasHeight, 820);
});

test('computeMergeLayout handles photo-signature overlap safely', () => {
  const layout = computeMergeLayout(
    [
      { width: 400, height: 500 },
      { width: 300, height: 100 },
    ],
    { layout: 'photo-signature', align: 'proper-align', gap: 0, padding: 10, overlapPx: 20 },
  );

  assert.equal(layout.placements.length, 2);
  assert.equal(layout.placements[1].width, 400);
  assert.ok(layout.placements[1].y < 510);
});

test('computePrintSheetLayout tiles photos and returns empty array if photo exceeds sheet', () => {
  const placements = computePrintSheetLayout(413, 531, 1800, 1200, 20, 40);
  assert.equal(placements.length, 8);

  const impossible = computePrintSheetLayout(2000, 2000, 1200, 1800, 20, 40);
  assert.deepEqual(impossible, []);
});

test('computeAutoTrimBounds detects ink bounding box and handles empty transparent buffers', () => {
  const rgba = new Uint8ClampedArray(10 * 10 * 4);
  const emptyBounds = computeAutoTrimBounds(rgba, 10, 10, 10, 2);
  assert.deepEqual(emptyBounds, { x: 0, y: 0, width: 10, height: 10, isEmpty: true });

  const p1 = (4 * 10 + 3) * 4;
  rgba[p1 + 3] = 255;
  const p2 = (7 * 10 + 6) * 4;
  rgba[p2 + 3] = 255;

  const trimmed = computeAutoTrimBounds(rgba, 10, 10, 10, 1);
  assert.deepEqual(trimmed, { x: 2, y: 3, width: 6, height: 6, isEmpty: false });
});

test('injectJpegDpi writes DPI into existing JFIF APP0 or inserts new APP0', () => {
  const withApp0 = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xd9,
  ]);
  const updated = injectJpegDpi(withApp0, 300);
  assert.equal(updated[13], 1);
  assert.equal((updated[14] << 8) | updated[15], 300);
  assert.equal((updated[16] << 8) | updated[17], 300);

  const noApp0 = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x02, 0xff, 0xd9]);
  const inserted = injectJpegDpi(noApp0, 600);
  assert.equal(inserted[2], 0xff);
  assert.equal(inserted[3], 0xe0);
  assert.equal((inserted[14] << 8) | inserted[15], 600);
  assert.equal((inserted[16] << 8) | inserted[17], 600);
});

test('injectPngDpi writes pHYs chunk with valid pixelsPerMeter and preserves signature', () => {
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0,
    0x1f, 0x15, 0xc4, 0x89,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
  ]);

  const out = injectPngDpi(png, 300);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  assert.equal(view.getUint32(33), 9);
  const tag = String.fromCharCode(out[37], out[38], out[39], out[40]);
  assert.equal(tag, 'pHYs');
  const expectedPpm = Math.round(300 / 0.0254);
  assert.equal(view.getUint32(41), expectedPpm);
  assert.equal(view.getUint32(45), expectedPpm);
  assert.equal(out[49], 1);
});

test('formatBytes formats B, KB, and MB clearly', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(51200), '50.0 KB');
  assert.equal(formatBytes(1572864), '1.50 MB');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test webapp/client/src/lib/imageToolsMath.test.ts`
Expected: FAIL with `Cannot find module './imageToolsMath.ts'`.

- [ ] **Step 3: Write `webapp/client/src/lib/imageToolsMath.ts`**

Implement `PhysicalUnit`, `ImageMergeLayout`, `ImageMergeAlign`, `PASSPORT_PRESETS`, `PRINT_SHEET_PRESETS`, `TARGET_SIZE_PRESETS_KB`, `clampDimension`, `physicalToPixels`, `pixelsToPhysical`, `computeResizeDimensions`, `computeMergeLayout`, `computePrintSheetLayout`, `computeAutoTrimBounds`, `injectJpegDpi`, `injectPngDpi`, and `formatBytes`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --experimental-strip-types --test webapp/client/src/lib/imageToolsMath.test.ts`
Expected: PASS (8/8 tests).

- [ ] **Step 5: Commit**

```bash
git add webapp/client/src/lib/imageToolsMath.ts webapp/client/src/lib/imageToolsMath.test.ts
git commit -m "feat(image-tools): add pure geometry, DPI injection, and layout math utilities"
```

---

### Task 2: `imagesToPdf` Multi-Format Support, Target-Size PDF Compression & Print-Sheet PDF (`pdfProcessing.ts`)

**Files:**
- Modify: `webapp/client/src/lib/pdfProcessing.ts:347-372, 178-231`
- Test: `webapp/client/src/lib/pdfProcessing.test.ts`

**Interfaces:**
- Consumes: `TargetCompressionResult` (exported from `pdfProcessing.ts`)
- Produces (`webapp/client/src/lib/pdfProcessing.ts`):
  - `export type TargetCompressionResult = { url: string; extension: string; originalBytes: number; outputBytes: number; targetReached: boolean };`
  - `export type ImageRasterizer = (file: File) => Promise<{ bytes: Uint8Array; format: 'png' | 'jpeg' }>;`
  - `export async function imagesToPdf(files: File[], onProgress?: (p: number) => void, rasterize?: ImageRasterizer): Promise<string>`
  - `export function buildPdfCompressionLadder(): Array<{ scale: number; quality: number }>`
  - `export async function compressPdfToTargetSize(file: File, targetBytes: number, onProgress?: (p: number) => void): Promise<TargetCompressionResult>`
  - `export async function createPrintSheetPdf(imageBytes: Uint8Array, format: 'png' | 'jpeg', sheetWidthPt: number, sheetHeightPt: number): Promise<Blob>`

- [ ] **Step 1: Write failing tests in `webapp/client/src/lib/pdfProcessing.test.ts`**

```typescript
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  imagesToPdf,
  buildPdfCompressionLadder,
  createPrintSheetPdf,
} from './pdfProcessing.ts';

// 1x1 transparent PNG
const ONE_PX_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0),
);

test('imagesToPdf preserves file order and rasterizes non-PNG/JPEG formats via fallback', async () => {
  const f1 = new File([ONE_PX_PNG], 'first.png', { type: 'image/png' });
  const f2 = new File([new Uint8Array([1, 2, 3])], 'second.webp', { type: 'image/webp' });

  let rasterizedNames: string[] = [];
  const url = await imagesToPdf([f1, f2], undefined, async (file) => {
    rasterizedNames.push(file.name);
    return { bytes: ONE_PX_PNG, format: 'png' };
  });

  assert.deepEqual(rasterizedNames, ['second.webp']);
  const res = await fetch(url);
  const pdfBytes = new Uint8Array(await res.arrayBuffer());
  const doc = await PDFDocument.load(pdfBytes);
  assert.equal(doc.getPageCount(), 2);
  URL.revokeObjectURL(url);
});

test('buildPdfCompressionLadder orders candidates from highest fidelity to smallest output', () => {
  const ladder = buildPdfCompressionLadder();
  assert.ok(ladder.length >= 8);
  assert.ok(ladder[0].scale >= ladder[ladder.length - 1].scale);
  assert.ok(ladder[0].quality >= ladder[ladder.length - 1].quality);
});

test('createPrintSheetPdf creates single-page PDF with exact point dimensions', async () => {
  const blob = await createPrintSheetPdf(ONE_PX_PNG, 'png', 288, 432); // 4x6 in at 72 pt/in
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  const { width, height } = doc.getPage(0).getSize();
  assert.equal(Math.round(width), 288);
  assert.equal(Math.round(height), 432);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test webapp/client/src/lib/pdfProcessing.test.ts`
Expected: FAIL (`buildPdfCompressionLadder` and `createPrintSheetPdf` not exported).

- [ ] **Step 3: Implement `imagesToPdf` fallback, `buildPdfCompressionLadder`, `compressPdfToTargetSize`, and `createPrintSheetPdf` in `pdfProcessing.ts`**

Key implementation details:
- `defaultRasterizeImage(file: File)`: loads via `Image` + `URL.createObjectURL(file)`, draws to `<canvas>`, exports `image/png` bytes.
- `imagesToPdf`:
  - `file.type === 'image/png'` → `pdfDoc.embedPng(imageBytes)`
  - `file.type === 'image/jpeg' || file.type === 'image/jpg'` → `pdfDoc.embedJpg(imageBytes)`
  - Anything else (e.g., `image/webp`, `image/gif`, `image/bmp`) → call `rasterize(file)` and embed resulting PNG/JPEG bytes.
- `renderPdfWithSettings(pdf, scale, quality, pageIndices?)`: renders specified pages (1-based) to JPEG via Canvas and saves `PDFDocument`.
- `compressPdfToTargetSize(file, targetBytes, onProgress)`:
  1. Loads `pdf` once via `pdfjsLib.getDocument`.
  2. Builds `ladder = buildPdfCompressionLadder()` (10 steps from `{ scale: 1.8, quality: 0.88 }` down to `{ scale: 0.55, quality: 0.25 }`).
  3. If `totalPages > 3`, samples pages `[1, Math.ceil(totalPages / 2), totalPages]` to binary-search the best candidate index matching `sampleTarget = (targetBytes / totalPages) * sample.length`; otherwise binary-searches directly on all pages.
  4. Renders the full document at the chosen tier; if `outputBytes > targetBytes` and a lower tier exists, steps down sequentially until `outputBytes <= targetBytes` or hits the lowest tier (`targetReached: outputBytes <= targetBytes`).
  5. Returns `{ url, extension: 'pdf', originalBytes: file.size, outputBytes: blob.size, targetReached }`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --experimental-strip-types --test webapp/client/src/lib/pdfProcessing.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 5: Commit**

```bash
git add webapp/client/src/lib/pdfProcessing.ts webapp/client/src/lib/pdfProcessing.test.ts
git commit -m "feat(pdf): add multi-format imagesToPdf, target-size PDF compression, and print-sheet PDF export"
```

---

### Task 3: Client-Side Image Processing Pipelines (`imageProcessing.ts`)

**Files:**
- Modify: `webapp/client/src/lib/imageProcessing.ts`
- Test: `webapp/client/src/lib/imageProcessing.test.ts`

**Interfaces:**
- Consumes: `imageToolsMath.ts` (`computeMergeLayout`, `computeResizeDimensions`, `computePrintSheetLayout`, `computeAutoTrimBounds`, `injectJpegDpi`, `injectPngDpi`, `physicalToPixels`, `ImageMergeLayout`, `ImageMergeAlign`, `PhysicalUnit`), `pdfProcessing.ts` (`TargetCompressionResult`, `createPrintSheetPdf`)
- Produces (`webapp/client/src/lib/imageProcessing.ts`):
  - `export type ImageOutputFormat = 'png' | 'jpeg' | 'webp';`
  - `export async function binarySearchBlobForTargetSize(encodeAt: (scale: number, quality: number) => Promise<Blob>, targetBytes: number): Promise<{ blob: Blob; targetReached: boolean }>` (purely testable with a mock encoder!)
  - `export async function compressImagesToTargetSize(files: File[], targetBytes: number, format?: 'jpeg' | 'webp', onProgress?: (p: number) => void): Promise<TargetCompressionResult>`
  - `export interface MergeImagesOptions { layout: ImageMergeLayout; align: ImageMergeAlign; gap: number; padding: number; borderWidth: number; borderColor: string; backgroundColor: string; columns?: number; overlapPx?: number; format: ImageOutputFormat; targetBytes?: number | null; }`
  - `export async function mergeImages(files: File[], options: MergeImagesOptions, onProgress?: (p: number) => void): Promise<TargetCompressionResult>`
  - `export interface ResizeImagesOptions { width: number | null; height: number | null; unit: PhysicalUnit | '%'; dpi: number; lockAspect: boolean; format: ImageOutputFormat | 'original'; targetBytes?: number | null; }`
  - `export async function resizeImages(files: File[], options: ResizeImagesOptions, onProgress?: (p: number) => void): Promise<TargetCompressionResult>`
  - `export interface CropTransformOptions { cropX: number; cropY: number; cropWidth: number; cropHeight: number; rotateDeg: number; flipH: boolean; flipV: boolean; shape: 'rect' | 'rounded' | 'circle'; cornerRadiusPct: number; backgroundColor: string; format: ImageOutputFormat; }`
  - `export async function cropAndTransformImage(file: File, options: CropTransformOptions): Promise<{ url: string; extension: string; width: number; height: number; bytes: number }>`
  - `export function cleanSignaturePixelBuffer(rgba: Uint8ClampedArray, whiteThreshold: number, inkRgb: { r: number; g: number; b: number } | null): Uint8ClampedArray`
  - `export interface PassportRenderOptions { outputWidth: number; outputHeight: number; panX: number; panY: number; zoom: number; rotateDeg: number; brightness: number; contrast: number; saturation: number; backgroundColor: string; }`
  - `export async function renderPassportPhotoCanvas(img: HTMLImageElement, options: PassportRenderOptions): Promise<HTMLCanvasElement>`
  - `export async function exportPassportSingle(canvas: HTMLCanvasElement, dpi: number, format: 'jpeg' | 'png', targetBytes?: number | null): Promise<TargetCompressionResult>`
  - `export async function exportPassportSheet(photoCanvas: HTMLCanvasElement, sheetWidthPx: number, sheetHeightPx: number, gapPx: number, marginPx: number, dpi: number, format: 'jpeg' | 'png' | 'pdf', showCutLines: boolean, maxCopies?: number): Promise<{ url: string; extension: string; copies: number; outputBytes: number }>`

- [ ] **Step 1: Write failing unit tests in `webapp/client/src/lib/imageProcessing.test.ts`**

```typescript
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  binarySearchBlobForTargetSize,
  cleanSignaturePixelBuffer,
} from './imageProcessing.ts';

test('binarySearchBlobForTargetSize picks highest quality/scale under targetBytes', async () => {
  const encodeAt = async (scale: number, quality: number) => {
    const simulatedBytes = Math.round(scale * scale * quality * 100000);
    return new Blob([new Uint8Array(Math.max(100, simulatedBytes))]);
  };

  const reached = await binarySearchBlobForTargetSize(encodeAt, 45000);
  assert.equal(reached.targetReached, true);
  assert.ok(reached.blob.size <= 45000);
  assert.ok(reached.blob.size >= 35000);

  const unreachable = await binarySearchBlobForTargetSize(encodeAt, 50);
  assert.equal(unreachable.targetReached, false);
  assert.equal(unreachable.blob.size, 100);
});

test('cleanSignaturePixelBuffer removes light paper pixels and tints dark ink', () => {
  // Pixel 0: bright paper (245, 245, 245, 255) -> alpha becomes 0
  // Pixel 1: dark ink (20, 20, 20, 255) -> tinted to blue (0, 50, 200) with alpha 255
  const input = new Uint8ClampedArray([
    245, 245, 245, 255,
    20, 20, 20, 255,
  ]);
  const out = cleanSignaturePixelBuffer(input, 200, { r: 0, g: 50, b: 200 });
  assert.equal(out[3], 0);
  assert.equal(out[4], 0);
  assert.equal(out[5], 50);
  assert.equal(out[6], 200);
  assert.equal(out[7], 255);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test webapp/client/src/lib/imageProcessing.test.ts`
Expected: FAIL (`binarySearchBlobForTargetSize` and `cleanSignaturePixelBuffer` not exported).

- [ ] **Step 3: Implement `imageProcessing.ts` functions**

Implement `binarySearchBlobForTargetSize`, `compressImagesToTargetSize`, `mergeImages`, `resizeImages`, `cropAndTransformImage`, `cleanSignaturePixelBuffer`, `renderPassportPhotoCanvas`, `exportPassportSingle`, and `exportPassportSheet`, ensuring:
- Every `canvas.toBlob` call with `'image/jpeg'` flattens onto a solid `#ffffff` (or chosen) background first.
- DPI metadata (`injectJpegDpi` / `injectPngDpi`) is applied to exported `Uint8Array` buffers in `resizeImages`, `exportPassportSingle`, and `exportPassportSheet` (and preserved when `targetBytes` compresses via JPEG/PNG).
- Single-image calls return `{ url, extension, originalBytes, outputBytes, targetReached }`; multi-file batch calls (`compressImagesToTargetSize`, `resizeImages`) package outputs into a `JSZip` archive with `extension: 'zip'`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --experimental-strip-types --test webapp/client/src/lib/imageProcessing.test.ts`
Expected: PASS (2/2 tests).

- [ ] **Step 5: Commit**

```bash
git add webapp/client/src/lib/imageProcessing.ts webapp/client/src/lib/imageProcessing.test.ts
git commit -m "feat(image-tools): implement target-size compression, merge, resize+DPI, crop, passport, and signature pipelines"
```

---

### Task 4: Shared UI Controls (`SortableFileQueue.tsx` & `TargetSizeControl.tsx`)

**Files:**
- Create: `webapp/client/src/components/image-tools/SortableFileQueue.tsx`
- Create: `webapp/client/src/components/image-tools/TargetSizeControl.tsx`

**Interfaces:**
- Consumes: `formatBytes`, `TARGET_SIZE_PRESETS_KB` from `../../lib/imageToolsMath.ts`
- Produces:
  - `SortableFileQueue`: props `{ files: File[]; onReorder: (nextFiles: File[]) => void; onRemove: (index: number) => void; onClear: () => void; title?: string; showOrder?: boolean; }`
  - `TargetSizeControl`: props `{ enabled: boolean; onToggleEnabled: (enabled: boolean) => void; targetKb: number; onChangeTargetKb: (kb: number) => void; presetLabel?: string; }`
  - `CompressionStatsBanner`: props `{ originalBytes: number; outputBytes: number; targetReached: boolean; targetKb?: number | null; }`

- [ ] **Step 1: Create `SortableFileQueue.tsx`**

Key behavior:
- Generates preview object URLs for image files via `useEffect` and revokes removed/unmounted URLs cleanly (tracking by `File` object identity in a `Map<File, string>` so reordering does **not** flicker or prematurely revoke still-mounted URLs).
- Renders:
  - Header with title (`Merge Order (N files)` / `Queue (N)`) + `REMOVE ALL` button.
  - Each row is `draggable` (`onDragStart`, `onDragOver`, `onDrop`) with a grip icon, optional numbered order badge (`1`, `2`, ...), `48×48` image thumbnail (or `FileText` icon for PDFs), file name, `formatBytes(file.size)`, `Move up` / `Move down` buttons, and `Remove` button.

- [ ] **Step 2: Create `TargetSizeControl.tsx`**

Key behavior:
- Segmented mode toggle: `[presetLabel (e.g. "Quality & Scale")]` vs `["Exact Target Size (KB / MB)"]`.
- When Exact Target Size is active:
  - Numeric input + `KB` / `MB` unit switch (storing normalized `targetKb` in parent state; minimum `5 KB` warning).
  - Quick preset chips (`20 KB`, `50 KB`, `100 KB`, `200 KB`, `500 KB`, `1 MB`).
- `CompressionStatsBanner`:
  - Shows `Original: X` → `Compressed: Y` + percentage badge (`-68%` or `Saved`).
  - If `targetReached === false`, displays an amber notice explaining that the requested target was smaller than the minimum lossless/readable floor and the smallest achievable file was generated.

- [ ] **Step 3: Type-check both components**

Run: `cd webapp/client && npx tsc --noEmit`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add webapp/client/src/components/image-tools/SortableFileQueue.tsx webapp/client/src/components/image-tools/TargetSizeControl.tsx
git commit -m "feat(ui): add SortableFileQueue and TargetSizeControl components"
```

---

### Task 5: Image Merge Workspace (`ImageMergeWorkspace.tsx`)

**Files:**
- Create: `webapp/client/src/components/image-tools/ImageMergeWorkspace.tsx`

**Interfaces:**
- Consumes: `SortableFileQueue`, `TargetSizeControl`, `CompressionStatsBanner`, `computeMergeLayout`, `mergeImages`, `ImageMergeLayout`, `ImageMergeAlign`, `ImageOutputFormat`, `TargetCompressionResult`
- Produces:
  - `ImageMergeWorkspace`: props `{ files: File[]; onFilesChange: (files: File[]) => void; onRequestUploadMore: () => void; onBeforeProcess: () => boolean; onSuccessUsage: () => void; onNativeDownload: (url: string, name: string) => void; isNativeApp: boolean; }`

- [ ] **Step 1: Implement `ImageMergeWorkspace.tsx`**

Key capabilities:
- Top/left area:
  - Upload dropzone / "+ Add Images" bar + `SortableFileQueue` (`showOrder={true}`, `title="Merge Order"`).
  - Live `<canvas>` preview rendered whenever `files` or layout options change (decodes images once per file list change, renders preview immediately using `computeMergeLayout`).
- Right options sidebar:
  - Layout selector (`Horizontal`, `Vertical`, `Grid`, `Photo + Signature`).
  - Columns selector (shown for `grid`) or Overlap slider (`0–60 px`, shown for `photo-signature`).
  - Alignment selector (`Proper Align` vs `Original Size`).
  - Spacing (`gap`), Padding (`padding`), Border Width & Color, Background Color (`Transparent`, `White`, custom color).
  - Output Format (`PNG`, `JPG`, `WebP`) + optional Target Size compression (`TargetSizeControl`).
  - Export button calling `onBeforeProcess()` (daily usage check), `mergeImages(...)`, `onSuccessUsage()`, and rendering Download button (`handleNativeDownload` when `isNativeApp`) + `CompressionStatsBanner`.

- [ ] **Step 2: Type-check component**

Run: `cd webapp/client && npx tsc --noEmit`
Expected: PASS with 0 errors.

- [ ] **Step 3: Commit**

```bash
git add webapp/client/src/components/image-tools/ImageMergeWorkspace.tsx
git commit -m "feat(image-tools): add ImageMergeWorkspace with live preview and photo+signature mode"
```

---

### Task 6: Passport Size Photo Studio (`PassportPhotoWorkspace.tsx`)

**Files:**
- Create: `webapp/client/src/components/image-tools/PassportPhotoWorkspace.tsx`

**Interfaces:**
- Consumes: `PASSPORT_PRESETS`, `PRINT_SHEET_PRESETS`, `physicalToPixels`, `computePrintSheetLayout`, `formatBytes` from `imageToolsMath.ts`; `removeBackground` from `imageProcessing.ts`; `renderPassportPhotoCanvas`, `exportPassportSingle`, `exportPassportSheet`, `TargetSizeControl`, `CompressionStatsBanner`
- Produces:
  - `PassportPhotoWorkspace`: props `{ file: File | null; onSelectFile: (file: File) => void; onResetFile: () => void; onBeforeProcess: () => boolean; onSuccessUsage: () => void; onNativeDownload: (url: string, name: string) => void; isNativeApp: boolean; }`

- [ ] **Step 1: Implement `PassportPhotoWorkspace.tsx`**

Key capabilities:
- **Left/Main Preview Canvas:**
  - Shows interactive passport frame (drag with mouse/touch to pan, wheel or slider to zoom, toggleable dashed oval head + eye-level alignment guide).
  - When user switches to the **Print Sheet** tab, displays a live scaled preview of the tiled paper (`4×6 in`, `5×7 in`, `Half-A4`, `A4`) with cut marks.
- **AI Background Replacement:**
  - Button `Remove & Replace Background` calls `removeBackground([file], setBgProgress)` and caches the resulting transparent `HTMLImageElement` in component state.
  - Studio color swatches (`#ffffff`, `#f8fafc`, `#dbeafe`, `#2563eb`, `#e2e8f0`, plus custom color input) swap the background instantly on the live canvas.
  - Toggle button `Restore Original Photo` to revert to the un-cutout image anytime.
- **Controls & Export:**
  - Preset selector (`PASSPORT_PRESETS`) + Custom dimension inputs (`width`, `height`, `mm`/`cm`/`in`/`px`) + DPI selector (`200`, `300`, `600`).
  - Adjustments: Zoom (`0.5–3.0×`), Fine Rotation (`-15°..+15°`) + 90° rotate button, Brightness / Contrast / Saturation sliders with Reset.
  - Export tabs:
    - **Single Photo:** `JPG` / `PNG`, optional `TargetSizeControl` (e.g., `20 KB` / `50 KB`), Download + `CompressionStatsBanner`.
    - **Print Sheet:** Paper preset (`PRINT_SHEET_PRESETS`), Copies (`Auto Max` or `2 / 4 / 6 / 8`), Margin & Gap (`mm`), `Show Cut Lines` checkbox, Output Format (`PNG`, `JPG`, `PDF`), Download.

- [ ] **Step 2: Type-check component**

Run: `cd webapp/client && npx tsc --noEmit`
Expected: PASS with 0 errors.

- [ ] **Step 3: Commit**

```bash
git add webapp/client/src/components/image-tools/PassportPhotoWorkspace.tsx
git commit -m "feat(image-tools): add PassportPhotoWorkspace with AI background replacement and print sheets"
```

---

### Task 7: Image Crop Studio & Signature Maker (`ImageCropWorkspace.tsx` & `SignatureMakerWorkspace.tsx`)

**Files:**
- Create: `webapp/client/src/components/image-tools/ImageCropWorkspace.tsx`
- Create: `webapp/client/src/components/image-tools/SignatureMakerWorkspace.tsx`

**Interfaces:**
- Consumes: `computeAutoTrimBounds`, `formatBytes` (`imageToolsMath.ts`), `cropAndTransformImage`, `cleanSignaturePixelBuffer`, `binarySearchBlobForTargetSize`, `injectJpegDpi`, `injectPngDpi` (`imageProcessing.ts`), `TargetSizeControl`, `CompressionStatsBanner`
- Produces:
  - `ImageCropWorkspace`: props `{ file: File | null; onSelectFile: (file: File) => void; onResetFile: () => void; onBeforeProcess: () => boolean; onSuccessUsage: () => void; onNativeDownload: (url: string, name: string) => void; isNativeApp: boolean; }`
  - `SignatureMakerWorkspace`: props `{ onBeforeProcess: () => boolean; onSuccessUsage: () => void; onNativeDownload: (url: string, name: string) => void; isNativeApp: boolean; }`

- [ ] **Step 1: Implement `ImageCropWorkspace.tsx`**

Key capabilities:
- Interactive crop overlay over the loaded image with pointer-draggable interior and 8 resize handles (NW, N, NE, E, SE, S, SW, W).
- Aspect ratio lock presets: `Free`, `1:1`, `4:5`, `3:4`, `16:9`, `3:2`.
- Shape mask: `Rectangle`, `Rounded` (radius slider), `Circle / Oval`.
- Transform controls: `Rotate -90°`, `Rotate +90°`, `Fine Angle (-45°..+45°)`, `Flip Horizontal`, `Flip Vertical`.
- Live output pixel size readout + format (`PNG`, `JPG`, `WebP`) + Download.

- [ ] **Step 2: Implement `SignatureMakerWorkspace.tsx`**

Key capabilities:
- Dual tabs: **Draw Signature** (smooth pointer-event quadratic Bezier canvas with Undo/Clear, pen width `1–10 px`, ink color presets) and **Upload Signature** (upload photo/scan, paper-background threshold slider calling `cleanSignaturePixelBuffer`, ink color override).
- Post-processing options:
  - `Auto-Trim Whitespace` toggle (using `computeAutoTrimBounds`).
  - Size presets: `Auto (Tight Trim)`, `300 × 80 px`, `200 × 60 px`, `140 × 60 px`, or `Custom px`.
  - Format: `Transparent PNG` or `White-BG JPG` + DPI (`200` / `300`) + optional `TargetSizeControl` (for `10 KB` / `20 KB` portal limits).

- [ ] **Step 3: Type-check both components**

Run: `cd webapp/client && npx tsc --noEmit`
Expected: PASS with 0 errors.

- [ ] **Step 4: Commit**

```bash
git add webapp/client/src/components/image-tools/ImageCropWorkspace.tsx webapp/client/src/components/image-tools/SignatureMakerWorkspace.tsx
git commit -m "feat(image-tools): add ImageCropWorkspace and SignatureMakerWorkspace"
```

---

### Task 8: Integrate Tools, Target-Size Compression & Sortable Queue into `App.tsx` + Full Verification

**Files:**
- Modify: `webapp/client/src/App.tsx`

**Interfaces:**
- Consumes: All components and functions created in Tasks 1–7.
- Modifies:
  - `Tool` type union & `tools` registry array (`image-merge`, `passport-photo`, `resize-image`, `crop-image`, `signature-maker`).
  - `toolGroups`: add `Image & Photo Studio` group containing the 5 new image tools.
  - `landingFile` filter & `accept` input handling so image drops surface the new image tools appropriately.
  - `SortableFileQueue` replacing the inline queue list for `merge` and `convert` (`Images to PDF`).
  - `TargetSizeControl` + `CompressionStatsBanner` wired into `compress` (Compress PDF), `compress-image` (Compress Image), and `resize-image` (Image Resizer & DPI Converter).
  - Dedicated workspace rendering branch for `image-merge`, `passport-photo`, `crop-image`, and `signature-maker` (sharing daily usage quota helper and `handleNativeDownload`).

- [ ] **Step 1: Add new `Tool` IDs, icons, `tools` config entries, and `Image & Photo Studio` group in `App.tsx`**

- [ ] **Step 2: Wire `SortableFileQueue` for `merge` & `convert`, and wire `TargetSizeControl` + `CompressionStatsBanner` into `compress`, `compress-image`, and `resize-image`**

- [ ] **Step 3: Mount `ImageMergeWorkspace`, `PassportPhotoWorkspace`, `ImageCropWorkspace`, and `SignatureMakerWorkspace` in the workspace view with shared daily limit & native download handlers**

- [ ] **Step 4: Run all automated tests, linter, and production build**

Run:
```bash
node --experimental-strip-types --test webapp/client/src/lib/*.test.ts
cd webapp/client && npm run lint && npm run build
```
Expected: All unit tests pass, `eslint` passes with 0 errors, and `tsc -b && vite build` succeeds cleanly.

- [ ] **Step 5: Commit**

```bash
git add webapp/client/src/App.tsx
git commit -m "feat(app): integrate image merge, passport photo, resize+DPI, crop, signature maker, and target-size compression"
```
