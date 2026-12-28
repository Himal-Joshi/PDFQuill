/**
 * PDF page thumbnail generator using pdfjs-dist.
 *
 * Renders each page of a PDF to a small JPEG data URL for preview purposes.
 */

import * as pdfjsLib from 'pdfjs-dist';
import { isNative } from './platform';

// Use local bundled worker in native desktop builds, matching CDN worker on web
pdfjsLib.GlobalWorkerOptions.workerSrc = isNative()
  ? '/local-assets/pdfjs/pdf.worker.min.mjs'
  : `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export interface FirstPagePreview {
  dataUrl: string;
  pageCount: number;
  width: number;
  height: number;
}

const firstPageCache = new WeakMap<File, Promise<FirstPagePreview>>();

/**
 * Render only page 1 of a PDF plus its page count. Cached per File object
 * so reordering rows in Merge never re-parses or flickers.
 */
export function getFirstPagePreview(
  file: File,
  maxWidth = 112,
): Promise<FirstPagePreview> {
  const cached = firstPageCache.get(file);
  if (cached) return cached;

  const task = (async () => {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
    try {
      const pdf = await loadingTask.promise;
      const pageCount = pdf.numPages;
      const page = await pdf.getPage(1);
      const unscaledViewport = page.getViewport({ scale: 1 });
      const scale = maxWidth / unscaledViewport.width;
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Could not initialize canvas for PDF preview.');
      }

      await page.render({ canvasContext: context, viewport, canvas }).promise;
      return {
        dataUrl: canvas.toDataURL('image/jpeg', 0.72),
        pageCount,
        width: unscaledViewport.width,
        height: unscaledViewport.height,
      };
    } finally {
      await loadingTask.destroy();
    }
  })();

  firstPageCache.set(file, task);
  task.catch(() => firstPageCache.delete(file));
  return task;
}

export interface PageThumbnail {
  /** 1-based page number */
  pageNumber: number;
  /** JPEG data URL of the rendered page */
  dataUrl: string;
  /** Original page width in PDF units */
  width: number;
  /** Original page height in PDF units */
  height: number;
}

/**
 * Generate thumbnail images for every page of a PDF file.
 *
 * @param file - The PDF File object to render
 * @param maxWidth - Maximum pixel width for each thumbnail (default 200)
 * @returns Array of PageThumbnail objects
 */
export async function generateThumbnails(
  file: File,
  maxWidth = 200,
): Promise<PageThumbnail[]> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const thumbnails: PageThumbnail[] = [];

  try {
    const pdf = await loadingTask.promise;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const unscaledViewport = page.getViewport({ scale: 1 });

      // Scale so that the width fits within maxWidth
      const scale = maxWidth / unscaledViewport.width;
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      const context = canvas.getContext('2d');
      if (!context) continue;

      await page.render({ canvasContext: context, viewport, canvas }).promise;

      thumbnails.push({
        pageNumber: i,
        dataUrl: canvas.toDataURL('image/jpeg', 0.7),
        width: unscaledViewport.width,
        height: unscaledViewport.height,
      });
    }
  } finally {
    await loadingTask.destroy();
  }

  return thumbnails;
}

/**
 * Generate a high-resolution image for a specific page of a PDF.
 */
export async function getPageImage(
  file: File,
  pageNumber: number,
  maxWidth = 1600
): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  try {
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(pageNumber);
    const unscaledViewport = page.getViewport({ scale: 1 });

    const scale = maxWidth / unscaledViewport.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Failed to get 2d context');

    await page.render({ canvasContext: context, viewport, canvas }).promise;

    return canvas.toDataURL('image/jpeg', 0.9);
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Get the total page count of a PDF without rendering.
 */
export async function getPageCount(file: File): Promise<number> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  try {
    const pdf = await loadingTask.promise;
    return pdf.numPages;
  } finally {
    await loadingTask.destroy();
  }
}
