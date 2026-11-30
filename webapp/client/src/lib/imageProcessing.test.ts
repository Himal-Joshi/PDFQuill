import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import {
  binarySearchBlobForTargetSize,
  cleanSignaturePixelBuffer,
  compressImagesToTargetSize,
  convertImageFormat,
  cropAndTransformImage,
  exportPassportSheet,
  exportPassportSingle,
  mergeImages,
  renderPassportPhotoCanvas,
  resizeImages,
} from './imageProcessing.ts';

// Minimal valid 1x1 PNG & minimal JPEG SOI/EOI buffers for mocked canvas.toBlob tests
const ONE_PX_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0),
);
const MIN_JPEG = Uint8Array.from(
  atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='),
  (c) => c.charCodeAt(0),
);

function buildMockJpeg(payloadSize: number): Uint8Array {
  const comLen = Math.max(2, Math.min(65530, payloadSize));
  const padded = new Uint8Array(MIN_JPEG.length + 2 + comLen);
  padded.set(MIN_JPEG.subarray(0, 20), 0);
  padded[20] = 0xff;
  padded[21] = 0xfe;
  padded[22] = (comLen >> 8) & 0xff;
  padded[23] = comLen & 0xff;
  padded.set(MIN_JPEG.subarray(20), 22 + comLen);
  return padded;
}

interface CanvasOperationLog {
  width: number;
  height: number;
  fillRects: Array<{ fillStyle: string; x: number; y: number; w: number; h: number }>;
  strokeRects: Array<{ strokeStyle: string; lineWidth: number; x: number; y: number; w: number; h: number }>;
  clips: number;
  drawCalls: number;
}

async function withMockBrowserCanvas<T>(
  run: (logs: CanvasOperationLog[]) => Promise<T>,
  options: { imageWidth?: number; imageHeight?: number } = {},
): Promise<T> {
  const originalDocument = globalThis.document;
  const originalImage = globalThis.Image;
  const logs: CanvasOperationLog[] = [];
  const mockImgW = options.imageWidth ?? 400;
  const mockImgH = options.imageHeight ?? 300;

  class MockImage {
    naturalWidth = mockImgW;
    naturalHeight = mockImgH;
    width = mockImgW;
    height = mockImgH;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private _src = '';

    get src() {
      return this._src;
    }

    set src(value: string) {
      this._src = value;
      queueMicrotask(() => {
        this.onload?.();
      });
    }
  }

  const createMockCanvas = () => {
    const opLog: CanvasOperationLog = {
      width: 0,
      height: 0,
      fillRects: [],
      strokeRects: [],
      clips: 0,
      drawCalls: 0,
    };
    logs.push(opLog);

    const ctx = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      filter: 'none',
      save() {},
      restore() {},
      clearRect() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      ellipse() {},
      setLineDash() {},
      translate() {},
      rotate() {},
      scale() {},
      clip() {
        opLog.clips++;
      },
      fillRect(x: number, y: number, w: number, h: number) {
        opLog.fillRects.push({ fillStyle: String(this.fillStyle), x, y, w, h });
      },
      strokeRect(x: number, y: number, w: number, h: number) {
        opLog.strokeRects.push({
          strokeStyle: String(this.strokeStyle),
          lineWidth: this.lineWidth,
          x,
          y,
          w,
          h,
        });
      },
      drawImage() {
        opLog.drawCalls++;
      },
    };

    const canvas = {
      _w: 0,
      _h: 0,
      get width() {
        return this._w;
      },
      set width(value: number) {
        this._w = value;
        opLog.width = value;
      },
      get height() {
        return this._h;
      },
      set height(value: number) {
        this._h = value;
        opLog.height = value;
      },
      getContext(type: string) {
        return type === '2d' ? ctx : null;
      },
      toBlob(callback: (blob: Blob | null) => void, mimeType = 'image/png', quality?: number) {
        if (mimeType === 'image/jpeg') {
          const payloadSize = Math.max(
            4,
            Math.round((this._w * this._h) / 500 * (quality ?? 0.92)),
          );
          callback(new Blob([buildMockJpeg(payloadSize) as unknown as BlobPart], { type: 'image/jpeg' }));
          return;
        }
        if (mimeType === 'image/webp') {
          const payloadSize = Math.max(
            12,
            Math.round((this._w * this._h) / 600 * (quality ?? 0.85)),
          );
          callback(new Blob([new Uint8Array(payloadSize)], { type: 'image/webp' }));
          return;
        }
        callback(new Blob([ONE_PX_PNG], { type: 'image/png' }));
      },
    };

    return canvas;
  };

  (globalThis as unknown as { document: unknown }).document = {
    createElement(tag: string) {
      if (tag === 'canvas') return createMockCanvas();
      throw new Error(`Unexpected tag: ${tag}`);
    },
  };
  (globalThis as unknown as { Image: unknown }).Image = MockImage;

  try {
    return await run(logs);
  } finally {
    (globalThis as unknown as { document: unknown }).document = originalDocument;
    (globalThis as unknown as { Image: unknown }).Image = originalImage;
  }
}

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

test('binarySearchBlobForTargetSize handles full-quality fit, scale fallback, and non-positive targets', async () => {
  const encodeAt = async (scale: number, quality: number) => {
    const simulatedBytes = Math.round(scale * scale * quality * 10000);
    return new Blob([new Uint8Array(Math.max(200, simulatedBytes))]);
  };

  const easy = await binarySearchBlobForTargetSize(encodeAt, 20000);
  assert.equal(easy.targetReached, true);
  assert.ok(easy.blob.size <= 20000);
  assert.ok(easy.blob.size >= 9000);

  const scaleFallback = await binarySearchBlobForTargetSize(encodeAt, 500);
  assert.equal(scaleFallback.targetReached, true);
  assert.ok(scaleFallback.blob.size <= 500);

  const nonPositive = await binarySearchBlobForTargetSize(encodeAt, 0);
  assert.equal(nonPositive.targetReached, false);
  assert.equal(nonPositive.blob.size, 200);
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

test('cleanSignaturePixelBuffer preserves original ink color when inkRgb is null and respects alpha 0', () => {
  const input = new Uint8ClampedArray([
    10, 20, 30, 0,
    30, 60, 90, 255,
    230, 230, 230, 255,
  ]);
  const out = cleanSignaturePixelBuffer(input, 200, null);
  assert.equal(out[3], 0);
  assert.equal(out[4], 30);
  assert.equal(out[5], 60);
  assert.equal(out[6], 90);
  assert.ok(out[7] > 0);
  assert.equal(out[11], 0);
});

test('resizeImages injects PNG pHYs and JPEG APP0 DPI metadata, flattens JPEG, and bundles batches to ZIP', async () => {
  await withMockBrowserCanvas(async (logs) => {
    const pngFile = new File([ONE_PX_PNG], 'sample.png', { type: 'image/png' });
    const pngRes = await resizeImages([pngFile], {
      width: 2,
      height: null,
      unit: 'in',
      dpi: 300,
      lockAspect: true,
      format: 'original',
    });

    assert.equal(pngRes.extension, 'png');
    assert.equal(logs[0].width, 600);
    assert.equal(logs[0].height, 450);
    assert.equal(logs[0].fillRects.length, 0);

    const pngBytes = new Uint8Array(await (await fetch(pngRes.url)).arrayBuffer());
    URL.revokeObjectURL(pngRes.url);
    assert.equal(String.fromCharCode(pngBytes[37], pngBytes[38], pngBytes[39], pngBytes[40]), 'pHYs');
    const pngView = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    assert.equal(pngView.getUint32(41), Math.round(300 / 0.0254));

    const webpRes = await resizeImages([pngFile], {
      width: 200,
      height: 150,
      unit: 'px',
      dpi: 72,
      lockAspect: false,
      format: 'webp',
    });
    assert.equal(webpRes.extension, 'webp');
    assert.equal(logs[1].fillRects.length, 0);
    URL.revokeObjectURL(webpRes.url);

    const jpgRes = await resizeImages([pngFile], {
      width: 300,
      height: 200,
      unit: 'px',
      dpi: 600,
      lockAspect: false,
      format: 'jpeg',
    });
    assert.equal(jpgRes.extension, 'jpg');
    assert.equal(logs[2].fillRects[0]?.fillStyle, '#ffffff');
    const jpgBytes = new Uint8Array(await (await fetch(jpgRes.url)).arrayBuffer());
    URL.revokeObjectURL(jpgRes.url);
    assert.equal((jpgBytes[14] << 8) | jpgBytes[15], 600);

    const batchRes = await resizeImages(
      [pngFile, new File([ONE_PX_PNG], 'sample.png', { type: 'image/png' })],
      {
        width: 100,
        height: 100,
        unit: 'px',
        dpi: 150,
        lockAspect: false,
        format: 'jpeg',
      },
    );
    assert.equal(batchRes.extension, 'zip');
    const zip = await JSZip.loadAsync(await (await fetch(batchRes.url)).arrayBuffer());
    URL.revokeObjectURL(batchRes.url);
    assert.deepEqual(Object.keys(zip.files).sort(), ['sample_resized.jpg', 'sample_resized_2.jpg']);
  });
});

test('compressImagesToTargetSize flattens JPEG background, preserves WebP transparency, and packages batches into ZIP', async () => {
  await withMockBrowserCanvas(
    async (logs) => {
      const f1 = new File([new Uint8Array(5000)], 'a.png', { type: 'image/png' });
      const f2 = new File([new Uint8Array(5000)], 'b.webp', { type: 'image/webp' });
      const res = await compressImagesToTargetSize([f1, f2], 1200, 'jpeg');
      assert.equal(res.extension, 'zip');
      assert.equal(res.originalBytes, 10000);
      assert.equal(res.targetReached, true);
      assert.ok(logs.every((l) => l.fillRects.some((r) => r.fillStyle === '#ffffff')));
      const zip = await JSZip.loadAsync(await (await fetch(res.url)).arrayBuffer());
      URL.revokeObjectURL(res.url);
      assert.deepEqual(Object.keys(zip.files).sort(), ['a_compressed.jpg', 'b_compressed.jpg']);

      const webpStart = logs.length;
      const webpRes = await compressImagesToTargetSize([f1], 1200, 'webp');
      assert.equal(webpRes.extension, 'webp');
      assert.ok(logs.slice(webpStart).every((l) => l.fillRects.length === 0));
      URL.revokeObjectURL(webpRes.url);
    },
    { imageWidth: 1000, imageHeight: 800 },
  );
});

test('convertImageFormat preserves alpha transparency for PNG and WebP while flattening JPEG', async () => {
  await withMockBrowserCanvas(async (logs) => {
    const src = new File([ONE_PX_PNG], 'icon.png', { type: 'image/png' });

    const pngOut = await convertImageFormat([src], 'png');
    assert.equal(pngOut.extension, 'png');
    assert.equal(logs[0].fillRects.length, 0);
    URL.revokeObjectURL(pngOut.url);

    const webpOut = await convertImageFormat([src], 'webp');
    assert.equal(webpOut.extension, 'webp');
    assert.equal(logs[1].fillRects.length, 0);
    URL.revokeObjectURL(webpOut.url);

    const jpgOut = await convertImageFormat([src], 'jpeg');
    assert.equal(jpgOut.extension, 'jpg');
    assert.equal(logs[2].fillRects[0]?.fillStyle, '#ffffff');
    URL.revokeObjectURL(jpgOut.url);
  });
});

test('mergeImages flattens transparent background onto #ffffff for JPEG and draws borders', async () => {
  await withMockBrowserCanvas(async (logs) => {
    const f1 = new File([ONE_PX_PNG], 'p1.png', { type: 'image/png' });
    const f2 = new File([ONE_PX_PNG], 'p2.png', { type: 'image/png' });

    const res = await mergeImages([f1, f2], {
      layout: 'horizontal',
      align: 'proper-align',
      gap: 20,
      padding: 10,
      borderWidth: 4,
      borderColor: '#1e293b',
      backgroundColor: 'transparent',
      format: 'jpeg',
    });

    assert.equal(res.extension, 'jpg');
    assert.equal(logs[0].fillRects[0]?.fillStyle, '#ffffff');
    assert.equal(logs[0].strokeRects.length, 2);
    assert.equal(logs[0].drawCalls, 2);
    URL.revokeObjectURL(res.url);
  });
});

test('cropAndTransformImage applies circle clip and flattens JPEG background', async () => {
  await withMockBrowserCanvas(async (logs) => {
    const f = new File([ONE_PX_PNG], 'avatar.png', { type: 'image/png' });
    const res = await cropAndTransformImage(f, {
      cropX: 10,
      cropY: 10,
      cropWidth: 200,
      cropHeight: 200,
      rotateDeg: 90,
      flipH: true,
      flipV: false,
      shape: 'circle',
      cornerRadiusPct: 0,
      backgroundColor: 'transparent',
      format: 'jpeg',
    });

    assert.equal(res.extension, 'jpg');
    assert.equal(res.width, 200);
    assert.equal(res.height, 200);
    assert.equal(logs[0].clips, 1);
    assert.equal(logs[0].fillRects[0]?.fillStyle, '#ffffff');
    URL.revokeObjectURL(res.url);
  });
});

test('renderPassportPhotoCanvas, exportPassportSingle, and exportPassportSheet generate DPI metadata and PDF sheets', async () => {
  await withMockBrowserCanvas(async () => {
    const img = new Image();
    img.src = 'mock://portrait';
    await new Promise((r) => setTimeout(r, 0));

    const photoCanvas = await renderPassportPhotoCanvas(img, {
      outputWidth: 413,
      outputHeight: 531,
      panX: 0,
      panY: 0,
      zoom: 1.1,
      rotateDeg: 0,
      brightness: 10,
      contrast: 5,
      saturation: 0,
      backgroundColor: '#dbeafe',
    });

    const single = await exportPassportSingle(photoCanvas, 300, 'png');
    assert.equal(single.extension, 'png');
    const singleBytes = new Uint8Array(await (await fetch(single.url)).arrayBuffer());
    URL.revokeObjectURL(single.url);
    assert.equal(String.fromCharCode(singleBytes[37], singleBytes[38], singleBytes[39], singleBytes[40]), 'pHYs');

    const pdfSheet = await exportPassportSheet(
      photoCanvas,
      1800,
      1200,
      20,
      40,
      300,
      'pdf',
      true,
    );
    assert.equal(pdfSheet.extension, 'pdf');
    assert.equal(pdfSheet.copies, 8);
    const pdfBytes = new Uint8Array(await (await fetch(pdfSheet.url)).arrayBuffer());
    URL.revokeObjectURL(pdfSheet.url);
    const doc = await PDFDocument.load(pdfBytes);
    assert.equal(doc.getPageCount(), 1);
    const { width, height } = doc.getPage(0).getSize();
    assert.equal(Math.round(width), 432);
    assert.equal(Math.round(height), 288);
  });
});
