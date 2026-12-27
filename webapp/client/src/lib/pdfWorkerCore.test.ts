import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import {
  mergePdfBuffers,
  splitPdfBuffer,
  analyzeRgbaColorRatio,
  rotatePdfBuffer,
  organizePdfBuffer,
} from './pdfWorkerCore.ts';

async function makePdfBytes(pages: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    doc.addPage([200, 300]);
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

test('mergePdfBuffers combines buffers and reports stage progress', async () => {
  const a = await makePdfBytes(2);
  const b = await makePdfBytes(3);
  const stages: string[] = [];
  const merged = await mergePdfBuffers([a, b], (info) => stages.push(`${info.stage}:${info.percent}`));
  const doc = await PDFDocument.load(merged);
  assert.equal(doc.getPageCount(), 5);
  assert.ok(stages.some((s) => s.endsWith(':100')));
});

test('splitPdfBuffer range extracts selected pages and honours AbortSignal', async () => {
  const buf = await makePdfBytes(4);
  const out = await splitPdfBuffer(buf, 'range', '2-3');
  assert.ok(out instanceof ArrayBuffer);
  const doc = await PDFDocument.load(out);
  assert.equal(doc.getPageCount(), 2);

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => splitPdfBuffer(buf, 'range', '1-2', undefined, ac.signal),
    { name: 'AbortError' },
  );
});

test('splitPdfBuffer all produces a valid ZIP with one PDF per page', async () => {
  const buf = await makePdfBytes(3);
  const zipBuf = await splitPdfBuffer(buf, 'all', '');
  assert.ok(zipBuf instanceof ArrayBuffer);
  const zip = await JSZip.loadAsync(zipBuf);
  assert.deepEqual(Object.keys(zip.files).sort(), ['page-1.pdf', 'page-2.pdf', 'page-3.pdf']);
});

test('analyzeRgbaColorRatio distinguishes grayscale vs color pixel buffers', () => {
  const gray = new Uint8ClampedArray([120, 120, 120, 255, 200, 202, 199, 255]);
  assert.equal(analyzeRgbaColorRatio(gray), 0);

  const color = new Uint8ClampedArray([255, 0, 0, 255, 200, 200, 200, 255]);
  assert.equal(analyzeRgbaColorRatio(color), 0.5);
});

test('rotatePdfBuffer and organizePdfBuffer preserve expected page counts and rotations', async () => {
  const buf = await makePdfBytes(3);
  const rotated = await rotatePdfBuffer(buf, 90, 'specific', '2');
  const rDoc = await PDFDocument.load(rotated);
  assert.equal(rDoc.getPage(0).getRotation().angle, 0);
  assert.equal(rDoc.getPage(1).getRotation().angle, 90);

  const organized = await organizePdfBuffer(buf, 'delete', '2');
  const oDoc = await PDFDocument.load(organized);
  assert.equal(oDoc.getPageCount(), 2);
});
