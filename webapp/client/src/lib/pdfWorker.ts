import {
  mergePdfBuffers,
  splitPdfBuffer,
  buildColorSplitBuffers,
  rotatePdfBuffer,
  watermarkPdfBuffer,
  addPageNumbersBuffer,
  organizePdfBuffer,
  assembleImagesToPdfBuffer,
  zipEntriesToBuffer,
  replacePagesWithJpegsBuffer,
  analyzeRgbaColorRatio,
  type PdfProgressInfo,
  type EmbeddedPageImage,
  type SelectiveRasterReplacement,
} from './pdfWorkerCore.ts';

export type PdfWorkerRequest =
  | { type: 'merge'; buffers: ArrayBuffer[] }
  | { type: 'split'; buffer: ArrayBuffer; mode: 'all' | 'range'; pageRange: string }
  | { type: 'split-color-build'; buffer: ArrayBuffer; colorPages: number[]; bwPages: number[] }
  | { type: 'rotate'; buffer: ArrayBuffer; rotation: number; mode: 'all' | 'specific'; pageRange: string }
  | { type: 'watermark'; buffer: ArrayBuffer; mode: 'text' | 'image'; text: string; imageBuffer: ArrayBuffer | null; imageType: string }
  | { type: 'page-numbers'; buffer: ArrayBuffer }
  | { type: 'organize'; buffer: ArrayBuffer; action: 'reorder' | 'delete'; sequence: string }
  | { type: 'assemble-images'; images: EmbeddedPageImage[]; useObjectStreams: boolean }
  | { type: 'zip-entries'; entries: { name: string; buffer: ArrayBuffer }[] }
  | { type: 'replace-pages'; sourceBuffer: ArrayBuffer; replacements: SelectiveRasterReplacement[] }
  | { type: 'analyze-color'; rgbaBuffer: ArrayBuffer; threshold?: number };

export type PdfWorkerResponse =
  | { type: 'progress'; info: PdfProgressInfo }
  | { type: 'result-buffer'; buffer: ArrayBuffer }
  | { type: 'result-named-buffers'; files: { name: string; buffer: ArrayBuffer }[] }
  | { type: 'result-number'; value: number }
  | { type: 'error'; message: string };

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<PdfWorkerRequest>) => void) | null;
  postMessage: (msg: PdfWorkerResponse, transfer?: Transferable[]) => void;
};

function report(info: PdfProgressInfo): void {
  ctx.postMessage({ type: 'progress', info });
}

ctx.onmessage = async (event: MessageEvent<PdfWorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'merge': {
        const buffer = await mergePdfBuffers(req.buffers, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'split': {
        const buffer = await splitPdfBuffer(req.buffer, req.mode, req.pageRange, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'split-color-build': {
        const files = await buildColorSplitBuffers(req.buffer, req.colorPages, req.bwPages, report);
        ctx.postMessage({ type: 'result-named-buffers', files }, files.map((f) => f.buffer));
        return;
      }
      case 'rotate': {
        const buffer = await rotatePdfBuffer(req.buffer, req.rotation, req.mode, req.pageRange, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'watermark': {
        const buffer = await watermarkPdfBuffer(req.buffer, req.mode, req.text, req.imageBuffer, req.imageType, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'page-numbers': {
        const buffer = await addPageNumbersBuffer(req.buffer, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'organize': {
        const buffer = await organizePdfBuffer(req.buffer, req.action, req.sequence, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'assemble-images': {
        const buffer = await assembleImagesToPdfBuffer(req.images, req.useObjectStreams, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'zip-entries': {
        const buffer = await zipEntriesToBuffer(req.entries, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'replace-pages': {
        const buffer = await replacePagesWithJpegsBuffer(req.sourceBuffer, req.replacements, report);
        ctx.postMessage({ type: 'result-buffer', buffer }, [buffer]);
        return;
      }
      case 'analyze-color': {
        const value = analyzeRgbaColorRatio(new Uint8ClampedArray(req.rgbaBuffer), req.threshold);
        ctx.postMessage({ type: 'result-number', value });
        return;
      }
    }
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
