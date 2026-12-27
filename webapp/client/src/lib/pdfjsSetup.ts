import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type * as PdfjsTypes from 'pdfjs-dist';

let configured = false;

/**
 * Configure pdfjs-dist to load the locally bundled Vite worker asset instead of a CDN.
 */
export function configurePdfJsWorker(pdfjsLib: typeof PdfjsTypes): void {
  if (configured && pdfjsLib.GlobalWorkerOptions.workerSrc === pdfWorkerUrl) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  configured = true;
}
