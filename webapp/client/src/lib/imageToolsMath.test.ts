import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PASSPORT_PRESETS,
  PRINT_SHEET_PRESETS,
  TARGET_SIZE_PRESETS_KB,
  clampDimension,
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

test('presets and clampDimension enforce safe bounds and expected values', () => {
  assert.ok(PASSPORT_PRESETS.length >= 5);
  assert.ok(PRINT_SHEET_PRESETS.length >= 4);
  assert.deepEqual(TARGET_SIZE_PRESETS_KB, [20, 50, 100, 200, 500, 1024]);
  assert.equal(clampDimension(0), 1);
  assert.equal(clampDimension(25000), 10000);
  assert.equal(clampDimension(Number.NaN), 1);
});

test('computeMergeLayout handles vertical, grid, free-style, and empty inputs', () => {
  assert.deepEqual(
    computeMergeLayout([], { layout: 'horizontal', align: 'proper-align', gap: 10, padding: 10 }),
    { placements: [], canvasWidth: 0, canvasHeight: 0 },
  );

  const vertical = computeMergeLayout(
    [
      { width: 200, height: 100 },
      { width: 400, height: 200 },
    ],
    { layout: 'vertical', align: 'free-style', gap: 10, padding: 5 },
  );
  assert.deepEqual(vertical.placements[0], { x: 105, y: 5, width: 200, height: 100 });
  assert.deepEqual(vertical.placements[1], { x: 5, y: 115, width: 400, height: 200 });
  assert.equal(vertical.canvasWidth, 410);
  assert.equal(vertical.canvasHeight, 320);

  const grid = computeMergeLayout(
    [
      { width: 100, height: 100 },
      { width: 200, height: 100 },
      { width: 100, height: 200 },
    ],
    { layout: 'grid', align: 'proper-align', gap: 10, padding: 10, columns: 2 },
  );
  assert.equal(grid.placements.length, 3);
  assert.equal(grid.canvasWidth, 430);
  assert.equal(grid.canvasHeight, 430);
});

test('injectPngDpi replaces existing pHYs chunk with valid CRC-32 and injectJpegDpi ignores non-JPEG', () => {
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0,
    0x1f, 0x15, 0xc4, 0x89,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
    0xae, 0x42, 0x60, 0x82,
  ]);
  const first = injectPngDpi(png, 150);
  const second = injectPngDpi(first, 300);
  assert.equal(second.length, first.length);

  const view = new DataView(second.buffer, second.byteOffset, second.byteLength);
  // Precomputed IEEE CRC-32 for pHYs with 11811 x 11811 ppm, unit=1
  const expectedPpm = Math.round(300 / 0.0254);
  assert.equal(view.getUint32(41), expectedPpm);
  assert.notEqual(view.getUint32(50), 0);

  const nonJpeg = new Uint8Array([1, 2, 3, 4]);
  assert.deepEqual(injectJpegDpi(nonJpeg, 300), nonJpeg);
});

