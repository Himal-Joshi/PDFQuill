import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  imagesToPdf,
  buildPdfCompressionLadder,
  createPrintSheetPdf,
} from './pdfProcessing.ts';
import {
  pickBestCompressionCandidate,
  shouldRasterizePage,
} from './pdfWorkerCore.ts';

// 1x1 transparent PNG
const ONE_PX_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0),
);

test('imagesToPdf preserves file order, handles empty mime magic bytes, and reports progress to 100', async () => {
  const f1 = new File([ONE_PX_PNG], 'first.png', { type: 'image/png' });
  const f2 = new File([new Uint8Array([1, 2, 3])], 'second.webp', { type: 'image/webp' });
  const f3 = new File([ONE_PX_PNG], 'third-no-mime.bin', { type: '' });

  const rasterizedNames: string[] = [];
  const progressEvents: number[] = [];
  const url = await imagesToPdf(
    [f1, f2, f3],
    (p) => progressEvents.push(p),
    async (file) => {
      rasterizedNames.push(file.name);
      return { bytes: ONE_PX_PNG, format: 'png' };
    },
  );

  assert.deepEqual(rasterizedNames, ['second.webp']);
  assert.equal(progressEvents[progressEvents.length - 1], 100);
  const res = await fetch(url);
  const pdfBytes = new Uint8Array(await res.arrayBuffer());
  const doc = await PDFDocument.load(pdfBytes);
  assert.equal(doc.getPageCount(), 3);
  URL.revokeObjectURL(url);
});

test('buildPdfCompressionLadder orders candidates from highest fidelity to smallest output', () => {
  const ladder = buildPdfCompressionLadder();
  assert.ok(ladder.length >= 8);
  assert.ok(ladder[0].scale >= ladder[ladder.length - 1].scale);
  assert.ok(ladder[0].quality >= ladder[ladder.length - 1].quality);
  for (let i = 1; i < ladder.length; i++) {
    assert.ok(ladder[i - 1].scale >= ladder[i].scale);
    assert.ok(ladder[i - 1].quality >= ladder[i].quality);
  }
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

test('pickBestCompressionCandidate never returns a file larger than or equal to input', () => {
  const originalSize = 1000;
  const larger = new ArrayBuffer(1500);
  const equal = new ArrayBuffer(1000);
  const res1 = pickBestCompressionCandidate(originalSize, [
    { method: 'qpdf', bytes: larger, rasterizedPages: 0 },
    { method: 'raster', bytes: equal, rasterizedPages: 3 },
  ]);
  assert.equal(res1.method, 'original');
  assert.equal(res1.keptOriginal, true);
  assert.equal(res1.bytes, null);

  const smallerQpdf = new ArrayBuffer(850);
  const smallerRaster = new ArrayBuffer(600);
  const res2 = pickBestCompressionCandidate(originalSize, [
    { method: 'qpdf', bytes: smallerQpdf, rasterizedPages: 0 },
    { method: 'selective-raster', bytes: smallerRaster, rasterizedPages: 2 },
  ]);
  assert.equal(res2.method, 'selective-raster');
  assert.equal(res2.keptOriginal, false);
  assert.equal(res2.bytes, smallerRaster);
  assert.equal(res2.rasterizedPages, 2);
});

test('shouldRasterizePage protects selectable text unless user opts in', () => {
  assert.equal(shouldRasterizePage({ imageOps: 0, textChars: 500 }, false), false);
  assert.equal(shouldRasterizePage({ imageOps: 1, textChars: 120 }, false), false);
  assert.equal(shouldRasterizePage({ imageOps: 1, textChars: 0 }, false), true);
  assert.equal(shouldRasterizePage({ imageOps: 0, textChars: 500 }, true), true);
  assert.equal(shouldRasterizePage({ imageOps: 0, textChars: 0 }, false), false);
});
