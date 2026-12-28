import type * as PdfjsTypes from 'pdfjs-dist';
import type { PdfProgressInfo } from './pdfHelpers.ts';
import {
  runMergePdfs,
  runSplitPdf,
  runBuildColorSplit,
  runRotatePdf,
  runWatermarkPdf,
  runAddPageNumbers,
  runOrganizePdf,
  runAssembleImagesToPdf,
  runZipEntries,
  runReplacePagesWithJpegs,
  runAnalyzeColorRatio,
} from './pdfWorkerClient.ts';
import {
  throwIfAborted,
  toOwnedArrayBuffer,
  pickBestCompressionCandidate,
  shouldRasterizePage,
  type CompressionCandidate,
  type CompressionMethod,
} from './pdfHelpers.ts';

export type { PdfProgressInfo } from './pdfHelpers.ts';
export type PdfProgressHandler = (percent: number, info?: PdfProgressInfo) => void;

type RenderCanvas = OffscreenCanvas | HTMLCanvasElement;
type RenderCtx2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

let pdfjsPromise: Promise<typeof PdfjsTypes> | null = null;

async function getPdfJs(): Promise<typeof PdfjsTypes> {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist'),
      import('./pdfjsSetup'),
    ]).then(([pdfjsLib, { configurePdfJsWorker }]) => {
      configurePdfJsWorker(pdfjsLib);
      return pdfjsLib;
    });
  }
  return pdfjsPromise;
}

function createRenderCanvas(width: number, height: number): RenderCanvas {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function releaseRenderCanvas(canvas: RenderCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

function get2dContext(canvas: RenderCanvas, options?: CanvasRenderingContext2DSettings): RenderCtx2D | null {
  return canvas.getContext('2d', options) as RenderCtx2D | null;
}

function renderCanvasToBlob(canvas: RenderCanvas, type: string, quality?: number): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
    return canvas.convertToBlob({ type, quality });
  }
  return new Promise<Blob>((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))),
      type,
      quality,
    );
  });
}

function yieldToMain(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function forwardProgress(onProgress?: PdfProgressHandler) {
  if (!onProgress) return undefined;
  return (info: PdfProgressInfo) => onProgress(info.percent, info);
}

async function fileToArrayBuffer(file: File): Promise<ArrayBuffer> {
  return await file.arrayBuffer();
}

async function fileToUint8Array(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export async function mergePdfs(
  files: File[],
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal);
  onProgress?.(5, { stage: 'Reading files', current: 0, total: files.length, percent: 5 });
  const buffers = await Promise.all(files.map((f) => fileToArrayBuffer(f)));
  const mergedBuffer = await runMergePdfs(buffers, forwardProgress(onProgress), signal);
  const blob = new Blob([mergedBuffer], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export type SplitResult = string | { url: string; name: string }[];

export async function splitPdf(
  file: File,
  mode: 'all' | 'range' | 'color',
  pageRange: string,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<SplitResult> {
  throwIfAborted(signal);
  const buffer = await fileToArrayBuffer(file);

  if (mode === 'color') {
    const colorPages: number[] = [];
    const bwPages: number[] = [];
    const pdfjsLib = await getPdfJs();
    // Pass a copy so pdf.js worker transfer doesn't detach the buffer needed by pdf-lib worker
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
    const pdf = await loadingTask.promise;

    try {
      const totalPages = pdf.numPages;
      for (let i = 1; i <= totalPages; i += 1) {
        throwIfAborted(signal);
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 0.5 });
        const canvas = createRenderCanvas(viewport.width, viewport.height);
        try {
          const ctx = get2dContext(canvas, { willReadFrequently: true });
          if (!ctx) continue;
          await page.render({
            canvasContext: ctx as CanvasRenderingContext2D,
            viewport,
            canvas: canvas as HTMLCanvasElement,
          }).promise;
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const colorRatio = await runAnalyzeColorRatio(imageData.data, 15, signal);
          if (colorRatio > 0.001) {
            colorPages.push(i - 1);
          } else {
            bwPages.push(i - 1);
          }
        } finally {
          releaseRenderCanvas(canvas);
          try {
            page.cleanup();
          } catch {
            // Ignore cleanup errors
          }
        }
        onProgress?.(Math.round((i / totalPages) * 55), {
          stage: 'Analyzing page colors',
          current: i,
          total: totalPages,
          percent: Math.round((i / totalPages) * 55),
        });
        await yieldToMain();
      }
    } finally {
      await Promise.resolve(loadingTask.destroy()).catch(() => {});
    }

    const built = await runBuildColorSplit(buffer, colorPages, bwPages, forwardProgress(onProgress), signal);
    return built.map((item) => ({
      name: item.name,
      url: URL.createObjectURL(new Blob([item.buffer], { type: 'application/pdf' })),
    }));
  }

  const outBuffer = await runSplitPdf(buffer, mode, pageRange, forwardProgress(onProgress), signal);
  const mime = mode === 'range' ? 'application/pdf' : 'application/zip';
  return URL.createObjectURL(new Blob([outBuffer], { type: mime }));
}

type PdfDocumentProxy = Awaited<ReturnType<typeof PdfjsTypes.getDocument>['promise']>;

export type TargetCompressionResult = {
  url: string;
  extension: string;
  originalBytes: number;
  outputBytes: number;
  targetReached: boolean;
  keptOriginal?: boolean;
  method?: CompressionMethod;
  rasterizedPages?: number;
  textPreserved?: boolean;
};

export interface CompressPdfOptions {
  /** Allow rasterizing pages that contain selectable text (destroys text/links). Default false. */
  allowRasterizeTextPages?: boolean;
}

export function buildPdfCompressionLadder(): Array<{ scale: number; quality: number }> {
  return [
    { scale: 1.8, quality: 0.88 },
    { scale: 1.6, quality: 0.82 },
    { scale: 1.45, quality: 0.75 },
    { scale: 1.3, quality: 0.68 },
    { scale: 1.15, quality: 0.6 },
    { scale: 1.0, quality: 0.52 },
    { scale: 0.9, quality: 0.45 },
    { scale: 0.8, quality: 0.38 },
    { scale: 0.68, quality: 0.31 },
    { scale: 0.55, quality: 0.25 },
  ];
}

async function renderPdfWithSettings(
  pdf: PdfDocumentProxy,
  scale: number,
  quality: number,
  pageIndices?: number[],
  onPageProgress?: (completed: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const totalPages = pdf.numPages;
  const targetPages = pageIndices ?? Array.from({ length: totalPages }, (_, index) => index + 1);
  const rendered: { buffer: ArrayBuffer; format: 'jpeg'; width: number; height: number }[] = [];

  for (let idx = 0; idx < targetPages.length; idx += 1) {
    throwIfAborted(signal);
    const pageNumber = targetPages[idx];
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const canvas = createRenderCanvas(viewport.width, viewport.height);
    try {
      const ctx = get2dContext(canvas);
      if (!ctx) throw new Error('Could not create canvas context');
      await page.render({
        canvasContext: ctx as CanvasRenderingContext2D,
        viewport,
        canvas: canvas as HTMLCanvasElement,
      }).promise;
      const blob = await renderCanvasToBlob(canvas, 'image/jpeg', quality);
      rendered.push({
        buffer: await blob.arrayBuffer(),
        format: 'jpeg',
        width: viewport.width,
        height: viewport.height,
      });
    } finally {
      releaseRenderCanvas(canvas);
      try {
        page.cleanup();
      } catch {
        // Ignore cleanup errors
      }
    }
    onPageProgress?.(idx + 1, targetPages.length);
    await yieldToMain();
  }

  return runAssembleImagesToPdf(rendered, true, undefined, signal);
}

async function tryQpdfLosslessOptimize(
  inputBytes: Uint8Array,
  signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  throwIfAborted(signal);
  if (typeof Worker === 'undefined') return null;

  let runner: Awaited<ReturnType<typeof import('qpdf-run').createBrowserQpdfRunner>> | null = null;
  const onAbort = () => {
    void runner?.destroy().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const { createBrowserQpdfRunner } = await import('qpdf-run');
    runner = await createBrowserQpdfRunner({ timeoutMs: 120000 });
    throwIfAborted(signal);
    const result = await runner.runOne({
      input: inputBytes,
      inputName: 'input.pdf',
      outputName: 'output.pdf',
      args: [
        '--object-streams=generate',
        '--compress-streams=y',
        '--recompress-flate',
        '--compression-level=9',
        '--linearize',
        'input.pdf',
        'output.pdf',
      ],
    });
    throwIfAborted(signal);
    return toOwnedArrayBuffer(result);
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new DOMException('Operation cancelled', 'AbortError');
    }
    console.warn('Lossless qpdf optimization skipped:', err);
    return null;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (runner) {
      await runner.destroy().catch(() => {});
    }
  }
}

async function detectRasterizePages(
  pdf: PdfDocumentProxy,
  pdfjsLib: typeof PdfjsTypes,
  allowRasterizeTextPages: boolean,
  signal?: AbortSignal,
): Promise<number[]> {
  if (allowRasterizeTextPages) {
    return Array.from({ length: pdf.numPages }, (_, i) => i + 1);
  }

  const imageOpsSet = new Set<number>([
    pdfjsLib.OPS.paintImageXObject,
    pdfjsLib.OPS.paintInlineImageXObject,
    pdfjsLib.OPS.paintImageXObjectRepeat,
  ].filter((v): v is number => typeof v === 'number'));

  const pagesToRasterize: number[] = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    throwIfAborted(signal);
    const page = await pdf.getPage(i);
    try {
      const [textContent, opList] = await Promise.all([
        page.getTextContent(),
        page.getOperatorList(),
      ]);
      let textChars = 0;
      for (const item of textContent.items) {
        if ('str' in item && item.str) {
          textChars += item.str.trim().length;
          if (textChars >= 20) break;
        }
      }
      let imageOps = 0;
      if (textChars < 20) {
        for (let k = 0; k < opList.fnArray.length; k += 1) {
          if (imageOpsSet.has(opList.fnArray[k])) {
            imageOps += 1;
            break;
          }
        }
      }
      if (shouldRasterizePage({ imageOps, textChars }, false)) {
        pagesToRasterize.push(i);
      }
    } finally {
      try { page.cleanup(); } catch { /* ignore */ }
    }
    if (i % 10 === 0) await yieldToMain();
  }
  return pagesToRasterize;
}

async function renderSelectiveRasterPdf(
  pdf: PdfDocumentProxy,
  sourceBuffer: ArrayBuffer,
  pages1Based: number[],
  scale: number,
  quality: number,
  onPageProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (pages1Based.length === pdf.numPages) {
    return renderPdfWithSettings(pdf, scale, quality, undefined, onPageProgress, signal);
  }
  const replacements: { pageIndex: number; jpegBuffer: ArrayBuffer; width: number; height: number }[] = [];
  for (let idx = 0; idx < pages1Based.length; idx += 1) {
    throwIfAborted(signal);
    const pageNum = pages1Based[idx];
    const page = await pdf.getPage(pageNum);
    const unscaled = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale });
    const canvas = createRenderCanvas(viewport.width, viewport.height);
    try {
      const ctx = get2dContext(canvas);
      if (!ctx) throw new Error('Could not create canvas context');
      await page.render({
        canvasContext: ctx as CanvasRenderingContext2D,
        viewport,
        canvas: canvas as HTMLCanvasElement,
      }).promise;
      const blob = await renderCanvasToBlob(canvas, 'image/jpeg', quality);
      replacements.push({
        pageIndex: pageNum - 1,
        jpegBuffer: await blob.arrayBuffer(),
        width: unscaled.width,
        height: unscaled.height,
      });
    } finally {
      releaseRenderCanvas(canvas);
      try { page.cleanup(); } catch { /* ignore */ }
    }
    onPageProgress?.(idx + 1, pages1Based.length);
    await yieldToMain();
  }
  return runReplacePagesWithJpegs(sourceBuffer, replacements, undefined, signal);
}

export async function compressPdfWithInfo(
  file: File,
  level: 'low' | 'medium' | 'high' = 'medium',
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
  options: CompressPdfOptions = {},
): Promise<TargetCompressionResult> {
  const allowRasterizeTextPages = Boolean(options.allowRasterizeTextPages);
  let scale = 1.25;
  let quality = 0.68;

  if (level === 'low') {
    scale = 1.6;
    quality = 0.85;
  } else if (level === 'medium') {
    scale = 1.25;
    quality = 0.68;
  } else if (level === 'high') {
    scale = 0.9;
    quality = 0.48;
  }

  throwIfAborted(signal);
  const originalBuffer = await file.arrayBuffer();
  const candidates: CompressionCandidate[] = [];

  // Pass 1: structure-preserving lossless optimization via qpdf (preserves selectable text & links)
  onProgress?.(10, { stage: 'Optimizing structure (lossless)', percent: 10 });
  const qpdfBuffer = await tryQpdfLosslessOptimize(new Uint8Array(originalBuffer.slice(0)), signal);
  if (qpdfBuffer) {
    candidates.push({ method: 'qpdf', bytes: qpdfBuffer, rasterizedPages: 0 });
  }

  // Pass 2: inspect page composition; rasterize only image-only scans (or all pages if opted in)
  onProgress?.(25, { stage: 'Inspecting pages', percent: 25 });
  const pdfjsLib = await getPdfJs();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(originalBuffer.slice(0)) });
  const pdf = await loadingTask.promise;

  try {
    const pagesToRasterize = await detectRasterizePages(pdf, pdfjsLib, allowRasterizeTextPages, signal);
    if (pagesToRasterize.length > 0) {
      const isFull = pagesToRasterize.length === pdf.numPages;
      const baseBuffer = qpdfBuffer ?? originalBuffer.slice(0);
      const rasterBuffer = await renderSelectiveRasterPdf(
        pdf,
        baseBuffer,
        pagesToRasterize,
        scale,
        quality,
        (done, total) => {
          if (total > 0) {
            const pct = 30 + Math.round((done / total) * 60);
            onProgress?.(pct, {
              stage: isFull ? 'Compressing pages' : 'Compressing image-only pages',
              current: done,
              total,
              percent: pct,
            });
          }
        },
        signal,
      );
      candidates.push({
        method: isFull ? 'raster' : 'selective-raster',
        bytes: rasterBuffer,
        rasterizedPages: pagesToRasterize.length,
      });
    }
  } finally {
    await Promise.resolve(loadingTask.destroy()).catch(() => {});
  }

  const picked = pickBestCompressionCandidate(originalBuffer.byteLength, candidates);
  const outBlob = picked.keptOriginal
    ? new Blob([originalBuffer], { type: 'application/pdf' })
    : new Blob([picked.bytes!], { type: 'application/pdf' });
  onProgress?.(100, { stage: 'Complete', percent: 100 });

  return {
    url: URL.createObjectURL(outBlob),
    extension: 'pdf',
    originalBytes: originalBuffer.byteLength,
    outputBytes: outBlob.size,
    targetReached: true,
    keptOriginal: picked.keptOriginal,
    method: picked.method,
    rasterizedPages: picked.rasterizedPages,
    textPreserved: picked.method === 'original' || picked.method === 'qpdf' || !allowRasterizeTextPages,
  };
}

export async function compressPdf(
  file: File,
  level: 'low' | 'medium' | 'high' = 'medium',
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
  options: CompressPdfOptions = {},
): Promise<string> {
  const result = await compressPdfWithInfo(file, level, onProgress, signal, options);
  return result.url;
}

export async function compressPdfToTargetSize(
  file: File,
  targetBytes: number,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
  options: CompressPdfOptions = {},
): Promise<TargetCompressionResult> {
  const allowRasterizeTextPages = Boolean(options.allowRasterizeTextPages);
  throwIfAborted(signal);
  const originalBuffer = await file.arrayBuffer();
  const candidates: CompressionCandidate[] = [];

  // Pass 1: lossless qpdf optimization first
  onProgress?.(8, { stage: 'Optimizing structure (lossless)', percent: 8 });
  const qpdfBuffer = await tryQpdfLosslessOptimize(new Uint8Array(originalBuffer.slice(0)), signal);
  if (qpdfBuffer) {
    candidates.push({ method: 'qpdf', bytes: qpdfBuffer, rasterizedPages: 0 });
    if (Number.isFinite(targetBytes) && targetBytes > 0 && qpdfBuffer.byteLength <= targetBytes && qpdfBuffer.byteLength < originalBuffer.byteLength) {
      const blob = new Blob([qpdfBuffer], { type: 'application/pdf' });
      onProgress?.(100, { stage: 'Complete', percent: 100 });
      return {
        url: URL.createObjectURL(blob),
        extension: 'pdf',
        originalBytes: originalBuffer.byteLength,
        outputBytes: blob.size,
        targetReached: true,
        keptOriginal: false,
        method: 'qpdf',
        rasterizedPages: 0,
        textPreserved: true,
      };
    }
  }

  const pdfjsLib = await getPdfJs();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(originalBuffer.slice(0)) });
  const pdf = await loadingTask.promise;

  try {
    const totalPages = pdf.numPages;
    onProgress?.(18, { stage: 'Inspecting pages', percent: 18 });
    const pagesToRasterize = await detectRasterizePages(pdf, pdfjsLib, allowRasterizeTextPages, signal);

    if (pagesToRasterize.length > 0) {
      const ladder = buildPdfCompressionLadder();
      const isFull = pagesToRasterize.length === totalPages;
      const baseBuffer = qpdfBuffer ?? originalBuffer.slice(0);
      let chosenBuffer: ArrayBuffer;

      if (!Number.isFinite(targetBytes) || targetBytes <= 0) {
        const lowest = ladder[ladder.length - 1];
        chosenBuffer = await renderSelectiveRasterPdf(
          pdf,
          baseBuffer,
          pagesToRasterize,
          lowest.scale,
          lowest.quality,
          (done, total) => {
            if (total > 0) {
              const pct = 22 + Math.round((done / total) * 70);
              onProgress?.(pct, { stage: 'Compressing pages', current: done, total, percent: pct });
            }
          },
          signal,
        );
      } else {
        let bestIndex = ladder.length - 1;
        const maxSteps = Math.ceil(Math.log2(ladder.length)) + 1;
        const samplePages = pagesToRasterize.length > 3
          ? Array.from(new Set([pagesToRasterize[0], pagesToRasterize[Math.floor(pagesToRasterize.length / 2)], pagesToRasterize[pagesToRasterize.length - 1]]))
          : pagesToRasterize;
        const sampleTarget = (targetBytes / Math.max(1, pagesToRasterize.length)) * samplePages.length;

        let low = 0;
        let high = ladder.length - 1;
        let searchStep = 0;
        while (low <= high) {
          throwIfAborted(signal);
          const mid = Math.floor((low + high) / 2);
          const candidate = ladder[mid];
          const sampleBytes = await renderPdfWithSettings(pdf, candidate.scale, candidate.quality, samplePages, undefined, signal);
          searchStep += 1;
          const pct = 22 + Math.min(25, Math.round((searchStep / maxSteps) * 25));
          onProgress?.(pct, { stage: 'Estimating quality', current: searchStep, total: maxSteps, percent: pct });
          if (sampleBytes.byteLength <= sampleTarget) {
            bestIndex = mid;
            high = mid - 1;
          } else {
            low = mid + 1;
          }
        }

        const candidate = ladder[bestIndex];
        chosenBuffer = await renderSelectiveRasterPdf(
          pdf,
          baseBuffer,
          pagesToRasterize,
          candidate.scale,
          candidate.quality,
          (done, total) => {
            if (total > 0) {
              const pct = 48 + Math.round((done / total) * 40);
              onProgress?.(pct, { stage: 'Compressing pages', current: done, total, percent: pct });
            }
          },
          signal,
        );

        let stepIndex = bestIndex;
        while (chosenBuffer.byteLength > targetBytes && stepIndex < ladder.length - 1) {
          throwIfAborted(signal);
          stepIndex += 1;
          const nextCandidate = ladder[stepIndex];
          const nextBuffer = await renderSelectiveRasterPdf(pdf, baseBuffer, pagesToRasterize, nextCandidate.scale, nextCandidate.quality, undefined, signal);
          if (nextBuffer.byteLength < chosenBuffer.byteLength) {
            chosenBuffer = nextBuffer;
          } else {
            break;
          }
          const fraction = (stepIndex - bestIndex) / Math.max(1, ladder.length - 1 - bestIndex);
          const pct = 88 + Math.round(fraction * 8);
          onProgress?.(pct, { stage: 'Refining size', percent: pct });
        }
      }

      candidates.push({
        method: isFull ? 'raster' : 'selective-raster',
        bytes: chosenBuffer,
        rasterizedPages: pagesToRasterize.length,
      });
    }
  } finally {
    await Promise.resolve(loadingTask.destroy()).catch(() => {});
  }

  const picked = pickBestCompressionCandidate(originalBuffer.byteLength, candidates);
  const blob = picked.keptOriginal
    ? new Blob([originalBuffer], { type: 'application/pdf' })
    : new Blob([picked.bytes!], { type: 'application/pdf' });
  onProgress?.(100, { stage: 'Complete', percent: 100 });

  return {
    url: URL.createObjectURL(blob),
    extension: 'pdf',
    originalBytes: originalBuffer.byteLength,
    outputBytes: blob.size,
    targetReached: Number.isFinite(targetBytes) && targetBytes > 0 ? blob.size <= targetBytes : false,
    keptOriginal: picked.keptOriginal,
    method: picked.method,
    rasterizedPages: picked.rasterizedPages,
    textPreserved: picked.method === 'original' || picked.method === 'qpdf' || !allowRasterizeTextPages,
  };
}

export async function rotatePdf(
  file: File,
  rotation: number,
  mode: 'all' | 'specific',
  pageRange: string,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<string> {
  const buffer = await fileToArrayBuffer(file);
  const out = await runRotatePdf(buffer, rotation, mode, pageRange, forwardProgress(onProgress), signal);
  return URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
}

export async function watermarkPdf(
  file: File,
  mode: 'text' | 'image',
  text: string,
  imageFile: File | null,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<string> {
  const buffer = await fileToArrayBuffer(file);
  const imgBuffer = mode === 'image' && imageFile ? await fileToArrayBuffer(imageFile) : null;
  const out = await runWatermarkPdf(buffer, mode, text, imgBuffer, imageFile?.type ?? '', forwardProgress(onProgress), signal);
  return URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
}

export async function addPageNumbers(
  file: File,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<string> {
  const buffer = await fileToArrayBuffer(file);
  const out = await runAddPageNumbers(buffer, forwardProgress(onProgress), signal);
  return URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
}

export async function organizePdf(
  file: File,
  action: 'reorder' | 'delete',
  sequence: string,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<string> {
  const buffer = await fileToArrayBuffer(file);
  const out = await runOrganizePdf(buffer, action, sequence, forwardProgress(onProgress), signal);
  return URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
}

export type ImageRasterizer = (file: File) => Promise<{ bytes: Uint8Array; format: 'png' | 'jpeg' }>;

async function defaultRasterizeImage(file: File): Promise<{ bytes: Uint8Array; format: 'png' | 'jpeg' }> {
  const objectUrl = URL.createObjectURL(file);
  const canvas = createRenderCanvas(1, 1);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Failed to decode image: ${file.name}`));
      image.src = objectUrl;
    });

    canvas.width = Math.max(1, img.naturalWidth || img.width || 1);
    canvas.height = Math.max(1, img.naturalHeight || img.height || 1);
    const ctx = get2dContext(canvas);
    if (!ctx) throw new Error('Could not create canvas context.');
    ctx.drawImage(img, 0, 0);

    const hasAlpha = file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif';
    const targetMime = hasAlpha ? 'image/png' : 'image/jpeg';
    const blob = await renderCanvasToBlob(canvas, targetMime, hasAlpha ? undefined : 0.92);
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      format: hasAlpha ? 'png' : 'jpeg',
    };
  } finally {
    releaseRenderCanvas(canvas);
    URL.revokeObjectURL(objectUrl);
  }
}

function isPngMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isJpegMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export async function imagesToPdf(
  files: File[],
  onProgress?: PdfProgressHandler,
  rasterize: ImageRasterizer = defaultRasterizeImage,
  signal?: AbortSignal,
): Promise<string> {
  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < files.length; i += 1) {
    throwIfAborted(signal);
    const file = files[i];
    const mime = file.type.toLowerCase();
    let image;
    if (mime === 'image/png') {
      image = await pdfDoc.embedPng(await file.arrayBuffer());
    } else if (mime === 'image/jpeg' || mime === 'image/jpg') {
      image = await pdfDoc.embedJpg(await file.arrayBuffer());
    } else if (!mime) {
      const imageBytes = new Uint8Array(await file.arrayBuffer());
      if (isPngMagic(imageBytes)) image = await pdfDoc.embedPng(imageBytes);
      else if (isJpegMagic(imageBytes)) image = await pdfDoc.embedJpg(imageBytes);
      else {
        const r = await rasterize(file);
        image = r.format === 'png' ? await pdfDoc.embedPng(r.bytes) : await pdfDoc.embedJpg(r.bytes);
      }
    } else {
      const r = await rasterize(file);
      image = r.format === 'png' ? await pdfDoc.embedPng(r.bytes) : await pdfDoc.embedJpg(r.bytes);
    }

    const page = pdfDoc.addPage([image.width, image.height]);
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    const pct = Math.round(((i + 1) / Math.max(1, files.length)) * 80);
    onProgress?.(pct, { stage: 'Adding images', current: i + 1, total: files.length, percent: pct });
  }

  const convertedBytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress?.(100, { stage: 'Complete', percent: 100 });
  return URL.createObjectURL(new Blob([toOwnedArrayBuffer(convertedBytes)], { type: 'application/pdf' }));
}

export async function createPrintSheetPdf(
  imageBytes: Uint8Array,
  format: 'png' | 'jpeg',
  sheetWidthPt: number,
  sheetHeightPt: number,
): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const image = format === 'png'
    ? await pdfDoc.embedPng(imageBytes)
    : await pdfDoc.embedJpg(imageBytes);
  const page = pdfDoc.addPage([sheetWidthPt, sheetHeightPt]);
  page.drawImage(image, { x: 0, y: 0, width: sheetWidthPt, height: sheetHeightPt });
  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([toOwnedArrayBuffer(pdfBytes)], { type: 'application/pdf' });
}

export type ConversionResult = { url: string; extension: string };

export async function pdfToImages(
  file: File,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<ConversionResult> {
  throwIfAborted(signal);
  const bytes = await file.arrayBuffer();
  const pdfjsLib = await getPdfJs();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  const pdf = await loadingTask.promise;

  try {
    const totalPages = pdf.numPages;

    if (totalPages === 1) {
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = createRenderCanvas(viewport.width, viewport.height);
      try {
        const ctx = get2dContext(canvas);
        if (!ctx) throw new Error('Could not create canvas context.');
        await page.render({
          canvasContext: ctx as CanvasRenderingContext2D,
          viewport,
          canvas: canvas as HTMLCanvasElement,
        }).promise;
        onProgress?.(80, { stage: 'Encoding PNG', current: 1, total: 1, percent: 80 });
        const blob = await renderCanvasToBlob(canvas, 'image/png');
        onProgress?.(100, { stage: 'Complete', percent: 100 });
        return { url: URL.createObjectURL(blob), extension: 'png' };
      } finally {
        releaseRenderCanvas(canvas);
        try { page.cleanup(); } catch { /* ignore */ }
      }
    }

    const entries: { name: string; buffer: ArrayBuffer }[] = [];
    for (let i = 1; i <= totalPages; i += 1) {
      throwIfAborted(signal);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = createRenderCanvas(viewport.width, viewport.height);
      try {
        const ctx = get2dContext(canvas);
        if (!ctx) continue;
        await page.render({
          canvasContext: ctx as CanvasRenderingContext2D,
          viewport,
          canvas: canvas as HTMLCanvasElement,
        }).promise;
        const blob = await renderCanvasToBlob(canvas, 'image/png');
        entries.push({ name: `page-${i}.png`, buffer: await blob.arrayBuffer() });
      } finally {
        releaseRenderCanvas(canvas);
        try { page.cleanup(); } catch { /* ignore */ }
      }
      const pct = Math.round((i / totalPages) * 80);
      onProgress?.(pct, { stage: 'Rendering PNGs', current: i, total: totalPages, percent: pct });
      await yieldToMain();
    }

    const zipBuffer = await runZipEntries(entries, forwardProgress(onProgress), signal);
    return { url: URL.createObjectURL(new Blob([zipBuffer], { type: 'application/zip' })), extension: 'zip' };
  } finally {
    await Promise.resolve(loadingTask.destroy()).catch(() => {});
  }
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Failed to load image: ${file.name}`));
    };
    img.src = objectUrl;
  });
}

export async function compressImages(
  files: File[],
  quality: number,
  scale: number,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<ConversionResult> {
  const compressOne = async (file: File): Promise<Blob> => {
    throwIfAborted(signal);
    const img = await loadImage(file);
    const canvas = createRenderCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
    try {
      const ctx = get2dContext(canvas);
      if (!ctx) throw new Error('Could not create canvas context.');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return await renderCanvasToBlob(canvas, 'image/jpeg', quality);
    } finally {
      URL.revokeObjectURL(img.src);
      releaseRenderCanvas(canvas);
    }
  };

  if (files.length === 1) {
    const blob = await compressOne(files[0]);
    onProgress?.(100, { stage: 'Complete', percent: 100 });
    return { url: URL.createObjectURL(blob), extension: 'jpg' };
  }

  const entries: { name: string; buffer: ArrayBuffer }[] = [];
  for (let i = 0; i < files.length; i += 1) {
    const blob = await compressOne(files[i]);
    const baseName = files[i].name.replace(/\.[^.]+$/, '');
    entries.push({ name: `${baseName}_compressed.jpg`, buffer: await blob.arrayBuffer() });
    const pct = Math.round(((i + 1) / files.length) * 80);
    onProgress?.(pct, { stage: 'Compressing images', current: i + 1, total: files.length, percent: pct });
  }

  const zipBuffer = await runZipEntries(entries, forwardProgress(onProgress), signal);
  return { url: URL.createObjectURL(new Blob([zipBuffer], { type: 'application/zip' })), extension: 'zip' };
}

export async function flattenPdf(
  file: File,
  onProgress?: PdfProgressHandler,
  signal?: AbortSignal,
): Promise<string> {
  throwIfAborted(signal);
  const bytes = await file.arrayBuffer();
  const pdfjsLib = await getPdfJs();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  const pdf = await loadingTask.promise;

  try {
    const totalPages = pdf.numPages;
    const rendered: { buffer: ArrayBuffer; format: 'png'; width: number; height: number }[] = [];

    for (let i = 1; i <= totalPages; i += 1) {
      throwIfAborted(signal);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = createRenderCanvas(viewport.width, viewport.height);
      try {
        const ctx = get2dContext(canvas);
        if (!ctx) throw new Error('Could not create canvas context');
        await page.render({
          canvasContext: ctx as CanvasRenderingContext2D,
          viewport,
          canvas: canvas as HTMLCanvasElement,
        }).promise;
        const blob = await renderCanvasToBlob(canvas, 'image/png');
        rendered.push({
          buffer: await blob.arrayBuffer(),
          format: 'png',
          width: viewport.width,
          height: viewport.height,
        });
      } finally {
        releaseRenderCanvas(canvas);
        try { page.cleanup(); } catch { /* ignore */ }
      }
      const pct = Math.round((i / totalPages) * 85);
      onProgress?.(pct, { stage: 'Flattening pages', current: i, total: totalPages, percent: pct });
      await yieldToMain();
    }

    const outBuffer = await runAssembleImagesToPdf(rendered, true, forwardProgress(onProgress), signal);
    return URL.createObjectURL(new Blob([outBuffer], { type: 'application/pdf' }));
  } finally {
    await Promise.resolve(loadingTask.destroy()).catch(() => {});
  }
}

export async function protectPdf(file: File, password: string): Promise<string> {
  const { createBrowserQpdfRunner } = await import('qpdf-run');
  const runner = await createBrowserQpdfRunner();
  try {
    const inputBytes = await fileToUint8Array(file);
    const result = await runner.runOne({
      input: inputBytes,
      args: ['--encrypt', password, password, '256', '--'],
    });
    const blob = new Blob([result.buffer as ArrayBuffer], { type: 'application/pdf' });
    return URL.createObjectURL(blob);
  } finally {
    await runner.destroy();
  }
}

export async function unlockPdf(file: File, password: string): Promise<string> {
  const { createBrowserQpdfRunner } = await import('qpdf-run');
  const runner = await createBrowserQpdfRunner();
  try {
    const inputBytes = await fileToUint8Array(file);
    const result = await runner.runOne({
      input: inputBytes,
      args: ['--password=' + password, '--decrypt'],
    });
    const blob = new Blob([result.buffer as ArrayBuffer], { type: 'application/pdf' });
    return URL.createObjectURL(blob);
  } finally {
    await runner.destroy();
  }
}
