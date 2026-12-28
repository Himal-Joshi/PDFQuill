import type {
  PdfProgressInfo,
  EmbeddedPageImage,
  SelectiveRasterReplacement,
} from './pdfWorkerCore.ts';
import type { PdfWorkerRequest, PdfWorkerResponse } from './pdfWorker.ts';

function canUseWorker(): boolean {
  return typeof Worker !== 'undefined' && typeof window !== 'undefined';
}

async function loadCoreFallback() {
  return import('./pdfWorkerCore.ts');
}

function getTransferables(req: PdfWorkerRequest): Transferable[] {
  switch (req.type) {
    case 'merge':
      return req.buffers;
    case 'split':
    case 'split-color-build':
    case 'rotate':
    case 'page-numbers':
    case 'organize':
      return [req.buffer];
    case 'watermark':
      return req.imageBuffer ? [req.buffer, req.imageBuffer] : [req.buffer];
    case 'assemble-images':
      return req.images.map((i) => i.buffer);
    case 'zip-entries':
      return req.entries.map((e) => e.buffer);
    case 'replace-pages':
      return [req.sourceBuffer, ...req.replacements.map((r) => r.jpegBuffer)];
    case 'analyze-color':
      return [req.rgbaBuffer];
  }
}

/**
 * Execute a PDF worker job in a dedicated disposable Web Worker using
 * transferable ArrayBuffers. Terminating on abort frees worker heap instantly.
 */
function runWorkerTask<T extends PdfWorkerResponse>(
  req: PdfWorkerRequest,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Operation cancelled', 'AbortError'));
  }

  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('./pdfWorker.ts', import.meta.url), { type: 'module' });
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', handleAbort);
      worker.terminate();
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Operation cancelled', 'AbortError'));
    };

    signal?.addEventListener('abort', handleAbort, { once: true });

    worker.onmessage = (ev: MessageEvent<PdfWorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.info);
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      if (msg.type === 'error') {
        reject(new Error(msg.message));
      } else {
        resolve(msg as T);
      }
    };

    worker.onerror = (ev) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(ev.message || 'PDF worker crashed'));
    };

    worker.postMessage(req, getTransferables(req));
  });
}

export async function runMergePdfs(
  buffers: ArrayBuffer[],
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).mergePdfBuffers(buffers, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'merge', buffers },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runSplitPdf(
  buffer: ArrayBuffer,
  mode: 'all' | 'range',
  pageRange: string,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).splitPdfBuffer(buffer, mode, pageRange, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'split', buffer, mode, pageRange },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runBuildColorSplit(
  buffer: ArrayBuffer,
  colorPages: number[],
  bwPages: number[],
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<{ name: string; buffer: ArrayBuffer }[]> {
  if (!canUseWorker()) return (await loadCoreFallback()).buildColorSplitBuffers(buffer, colorPages, bwPages, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-named-buffers' }>>(
    { type: 'split-color-build', buffer, colorPages, bwPages },
    onProgress,
    signal,
  );
  return res.files;
}

export async function runRotatePdf(
  buffer: ArrayBuffer,
  rotation: number,
  mode: 'all' | 'specific',
  pageRange: string,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).rotatePdfBuffer(buffer, rotation, mode, pageRange, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'rotate', buffer, rotation, mode, pageRange },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runWatermarkPdf(
  buffer: ArrayBuffer,
  mode: 'text' | 'image',
  text: string,
  imageBuffer: ArrayBuffer | null,
  imageType: string,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).watermarkPdfBuffer(buffer, mode, text, imageBuffer, imageType, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'watermark', buffer, mode, text, imageBuffer, imageType },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runAddPageNumbers(
  buffer: ArrayBuffer,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).addPageNumbersBuffer(buffer, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'page-numbers', buffer },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runOrganizePdf(
  buffer: ArrayBuffer,
  action: 'reorder' | 'delete',
  sequence: string,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).organizePdfBuffer(buffer, action, sequence, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'organize', buffer, action, sequence },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runAssembleImagesToPdf(
  images: EmbeddedPageImage[],
  useObjectStreams = true,
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).assembleImagesToPdfBuffer(images, useObjectStreams, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'assemble-images', images, useObjectStreams },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runZipEntries(
  entries: { name: string; buffer: ArrayBuffer }[],
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).zipEntriesToBuffer(entries, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'zip-entries', entries },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runReplacePagesWithJpegs(
  sourceBuffer: ArrayBuffer,
  replacements: SelectiveRasterReplacement[],
  onProgress?: (info: PdfProgressInfo) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!canUseWorker()) return (await loadCoreFallback()).replacePagesWithJpegsBuffer(sourceBuffer, replacements, onProgress, signal);
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-buffer' }>>(
    { type: 'replace-pages', sourceBuffer, replacements },
    onProgress,
    signal,
  );
  return res.buffer;
}

export async function runAnalyzeColorRatio(
  rgba: Uint8ClampedArray,
  threshold = 15,
  signal?: AbortSignal,
): Promise<number> {
  if (!canUseWorker()) return (await loadCoreFallback()).analyzeRgbaColorRatio(rgba, threshold);
  const copy = rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer;
  const res = await runWorkerTask<Extract<PdfWorkerResponse, { type: 'result-number' }>>(
    { type: 'analyze-color', rgbaBuffer: copy, threshold },
    undefined,
    signal,
  );
  return res.value;
}
