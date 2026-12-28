/**
 * PDF page thumbnail & image renderer using pdfjs-dist.
 *
 * - Caches one parsed PDFDocumentProxy per File and calls destroy() when released.
 * - Renders pages incrementally via canvas.toBlob() object URLs (no base64 retention).
 * - Releases canvas backing stores and supports AbortSignal cancellation.
 */

import * as pdfjsLib from 'pdfjs-dist';
import { configurePdfJsWorker } from './pdfjsSetup';
import { createPdfDocCache } from './pdfDocCache';

configurePdfJsWorker(pdfjsLib);

export interface FirstPagePreview {
  dataUrl: string;
  pageCount: number;
  width: number;
  height: number;
}

const firstPageCache = new WeakMap<File, Promise<FirstPagePreview>>();

/**
 * Render only page 1 of a PDF plus its page count using the shared cached doc pool.
 * Cached per File object so reordering rows in Merge never re-parses or flickers.
 */
export function getFirstPagePreview(
  file: File,
  maxWidth = 112,
): Promise<FirstPagePreview> {
  const cached = firstPageCache.get(file);
  if (cached) return cached;

  const task = (async () => {
    const pdf = await acquirePdfDocument(file);
    try {
      const pageCount = pdf.numPages;
      const result = await renderPageToObjectUrl(pdf, 1, maxWidth, 0.72);
      return {
        dataUrl: result.url,
        pageCount,
        width: result.width,
        height: result.height,
      };
    } finally {
      await releasePdfDocument(file);
    }
  })();

  firstPageCache.set(file, task);
  task.catch(() => firstPageCache.delete(file));
  return task;
}

export interface PageThumbnail {
  /** 1-based page number */
  pageNumber: number;
  /** Object URL (blob:) of the rendered JPEG thumbnail — revoke when no longer needed */
  url: string;
  /** Original page width in PDF units */
  width: number;
  /** Original page height in PDF units */
  height: number;
}

export interface GenerateThumbnailsOptions {
  /** Subset of 1-based page numbers to render (defaults to all pages) */
  pages?: number[];
  /** Abort signal to cancel pending/active renders */
  signal?: AbortSignal;
  /** Called immediately as each thumbnail finishes rendering */
  onPage?: (thumb: PageThumbnail) => void;
}

const pdfDocCache = createPdfDocCache<pdfjsLib.PDFDocumentProxy>(async (file: File) => {
  const arrayBuffer = await file.arrayBuffer();
  return pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
});

export function acquirePdfDocument(file: File): Promise<pdfjsLib.PDFDocumentProxy> {
  return pdfDocCache.acquire(file);
}

export function releasePdfDocument(file: File): Promise<void> {
  return pdfDocCache.release(file);
}

export function releaseAllCachedPdfDocuments(): Promise<void> {
  return pdfDocCache.releaseAll();
}

export function revokeThumbnailUrl(url: string | null | undefined): void {
  if (url && url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function createAbortError(): DOMException {
  return new DOMException('Render cancelled', 'AbortError');
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function canvasToObjectUrl(canvas: HTMLCanvasElement, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode canvas to JPEG blob'));
          return;
        }
        resolve(URL.createObjectURL(blob));
      },
      'image/jpeg',
      quality,
    );
  });
}

async function renderPageToObjectUrl(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  maxWidth: number,
  quality: number,
  signal?: AbortSignal,
): Promise<{ url: string; width: number; height: number }> {
  if (signal?.aborted) throw createAbortError();

  const page = await pdf.getPage(pageNumber);
  const canvas = document.createElement('canvas');
  let renderTask: pdfjsLib.RenderTask | null = null;
  const onAbort = () => {
    try {
      renderTask?.cancel();
    } catch {
      // Ignore cancel race
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    if (signal?.aborted) throw createAbortError();

    const unscaledViewport = page.getViewport({ scale: 1 });
    const scale = maxWidth / Math.max(1, unscaledViewport.width);
    const viewport = page.getViewport({ scale });

    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Failed to get 2d context');

    renderTask = page.render({ canvasContext: context, viewport, canvas });
    await renderTask.promise;

    if (signal?.aborted) throw createAbortError();

    const url = await canvasToObjectUrl(canvas, quality);
    if (signal?.aborted) {
      revokeThumbnailUrl(url);
      throw createAbortError();
    }

    return {
      url,
      width: unscaledViewport.width,
      height: unscaledViewport.height,
    };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    releaseCanvas(canvas);
    try {
      page.cleanup();
    } catch {
      // Ignore cleanup errors on destroyed docs
    }
  }
}

/**
 * Render a single thumbnail from an already-loaded PDFDocumentProxy.
 */
export async function renderPageThumbnail(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  maxWidth = 180,
  signal?: AbortSignal,
): Promise<PageThumbnail> {
  const result = await renderPageToObjectUrl(pdf, pageNumber, maxWidth, 0.7, signal);
  return { pageNumber, ...result };
}

/**
 * Generate thumbnails incrementally using the cached document for `file`.
 * Callers must revoke returned object URLs via `revokeThumbnailUrl`.
 */
export async function generateThumbnails(
  file: File,
  maxWidth = 200,
  options: GenerateThumbnailsOptions = {},
): Promise<PageThumbnail[]> {
  const { pages, signal, onPage } = options;
  const pdf = await acquirePdfDocument(file);
  const thumbnails: PageThumbnail[] = [];

  try {
    const targetPages =
      pages ?? Array.from({ length: pdf.numPages }, (_, index) => index + 1);

    for (let i = 0; i < targetPages.length; i += 1) {
      if (signal?.aborted) {
        thumbnails.forEach((t) => revokeThumbnailUrl(t.url));
        throw createAbortError();
      }

      const thumb = await renderPageThumbnail(pdf, targetPages[i], maxWidth, signal);
      thumbnails.push(thumb);
      onPage?.(thumb);

      if (i + 1 < targetPages.length) {
        await yieldToMain();
      }
    }

    return thumbnails;
  } catch (err) {
    if (signal?.aborted) {
      thumbnails.forEach((t) => revokeThumbnailUrl(t.url));
    }
    throw err;
  } finally {
    await releasePdfDocument(file);
  }
}

/**
 * Render a high-resolution JPEG object URL for a specific page using the cached document.
 * Caller is responsible for calling `revokeThumbnailUrl(url)`.
 */
export async function getPageImage(
  file: File,
  pageNumber: number,
  maxWidth = 1600,
  signal?: AbortSignal,
): Promise<string> {
  const pdf = await acquirePdfDocument(file);
  try {
    const result = await renderPageToObjectUrl(pdf, pageNumber, maxWidth, 0.9, signal);
    return result.url;
  } finally {
    await releasePdfDocument(file);
  }
}

/**
 * Get the total page count of a PDF using the cached document without rendering.
 */
export async function getPageCount(file: File): Promise<number> {
  const pdf = await acquirePdfDocument(file);
  try {
    return pdf.numPages;
  } finally {
    await releasePdfDocument(file);
  }
}
