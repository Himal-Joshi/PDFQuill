import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import type * as PdfjsTypes from 'pdfjs-dist';
import { createBrowserQpdfRunner } from 'qpdf-run';

let pdfjsPromise: Promise<typeof PdfjsTypes> | null = null;

async function getPdfJs(): Promise<typeof PdfjsTypes> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjsLib) => {
      // Ensure worker is configured for pdfjs-dist
      pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
      return pdfjsLib;
    });
  }
  return pdfjsPromise;
}

async function fileToUint8Array(file: File): Promise<Uint8Array> {
  const arrayBuffer = await file.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

function parsePageList(value: string, totalPages: number): number[] {
  if (!value || !value.trim()) {
    return Array.from({ length: totalPages }, (_, index) => index);
  }

  const pages: number[] = [];
  const parts = value.split(',').map((part) => part.trim()).filter(Boolean);

  for (const part of parts) {
    const match = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!match) {
      throw new Error('Use pages like 1,3,5-7.');
    }

    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > totalPages) {
      throw new Error(`Page range must be between 1 and ${totalPages}.`);
    }

    for (let page = start; page <= end; page += 1) {
      pages.push(page - 1);
    }
  }

  return pages;
}

async function copyPages(sourceDoc: PDFDocument, targetDoc: PDFDocument, indices: number[]) {
  const copiedPages = await targetDoc.copyPages(sourceDoc, indices);
  copiedPages.forEach((page) => targetDoc.addPage(page));
}

export async function mergePdfs(
  files: File[],
  onProgress?: (p: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  const throwIfAborted = () => {
    if (signal?.aborted) {
      throw new DOMException('Merge canceled.', 'AbortError');
    }
  };
  throwIfAborted();
  if (onProgress) onProgress(0);
  const merged = await PDFDocument.create();
  let processed = 0;
  for (const file of files) {
    throwIfAborted();
    const bytes = await file.arrayBuffer();
    throwIfAborted();
    const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
    await copyPages(source, merged, source.getPageIndices());
    processed++;
    if (onProgress) onProgress(Math.round((processed / files.length) * 85));
  }
  throwIfAborted();
  if (onProgress) onProgress(92);
  const mergedBytes = await merged.save({ useObjectStreams: true });
  throwIfAborted();
  if (onProgress) onProgress(100);
  const blob = new Blob([mergedBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export type SplitResult = string | { url: string; name: string }[];

export async function splitPdf(
  file: File,
  mode: 'all' | 'range' | 'color',
  pageRange: string,
  onProgress?: (p: number) => void
): Promise<SplitResult> {
  const bytes = await file.arrayBuffer();
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = source.getPageCount();

  if (mode === 'color') {
    // 1. Render and analyze pages
    const colorPages: number[] = [];
    const bwPages: number[] = [];
    
    // We load a separate instance in pdfjs-dist to render pages
    const pdfjsLib = await getPdfJs();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
    
    for (let i = 1; i <= totalPages; i++) {
      const page = await pdf.getPage(i);
      // Low resolution scale to save memory/time
      const viewport = page.getViewport({ scale: 0.5 });
      
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;
      
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      
      let coloredPixels = 0;
      const threshold = 15; // color difference tolerance (to account for JPEG artifacts)
      
      // Analyze every pixel (R, G, B, A)
      for (let p = 0; p < data.length; p += 4) {
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        
        // If max diff between color channels is > threshold, it's a colored pixel
        const maxDiff = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
        if (maxDiff > threshold) {
          coloredPixels++;
        }
      }
      
      const totalPixels = canvas.width * canvas.height;
      const colorRatio = coloredPixels / totalPixels;
      
      // If more than 0.1% of pixels are colored, we consider the page "Color"
      if (colorRatio > 0.001) {
        colorPages.push(i - 1); // 0-indexed
      } else {
        bwPages.push(i - 1); // 0-indexed
      }
      
      if (onProgress) onProgress(Math.round((i / totalPages) * 50));
    }

    const results: { url: string; name: string }[] = [];
    
    // 2. Create the Color PDF
    if (colorPages.length > 0) {
      const colorDoc = await PDFDocument.create();
      await copyPages(source, colorDoc, colorPages);
      const colorBytes = await colorDoc.save({ useObjectStreams: true });
      const blob = new Blob([colorBytes as unknown as BlobPart], { type: 'application/pdf' });
      results.push({ url: URL.createObjectURL(blob), name: 'Color_Pages.pdf' });
    }
    
    if (onProgress) onProgress(75);
    
    // 3. Create the B&W PDF
    if (bwPages.length > 0) {
      const bwDoc = await PDFDocument.create();
      await copyPages(source, bwDoc, bwPages);
      const bwBytes = await bwDoc.save({ useObjectStreams: true });
      const blob = new Blob([bwBytes as unknown as BlobPart], { type: 'application/pdf' });
      results.push({ url: URL.createObjectURL(blob), name: 'BW_Pages.pdf' });
    }
    
    if (onProgress) onProgress(100);
    return results;
  }

  if (mode === 'range') {
    const selectedPages = parsePageList(pageRange, totalPages);
    const targetDoc = await PDFDocument.create();
    await copyPages(source, targetDoc, selectedPages);
    const splitBytes = await targetDoc.save({ useObjectStreams: true });
    if (onProgress) onProgress(100);
    const blob = new Blob([splitBytes as unknown as BlobPart], { type: 'application/pdf' });
    return URL.createObjectURL(blob);
  }

  const zip = new JSZip();
  for (let index = 0; index < totalPages; index += 1) {
    const targetDoc = await PDFDocument.create();
    await copyPages(source, targetDoc, [index]);
    const splitBytes = await targetDoc.save({ useObjectStreams: true });
    zip.file(`page-${index + 1}.pdf`, splitBytes);
    if (onProgress) onProgress(Math.round((index / totalPages) * 80));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return URL.createObjectURL(zipBlob);
}

type PdfDocumentProxy = Awaited<ReturnType<typeof PdfjsTypes.getDocument>['promise']>;

export type TargetCompressionResult = {
  url: string;
  extension: string;
  originalBytes: number;
  outputBytes: number;
  targetReached: boolean;
};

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
  onPageProgress?: (completed: number, total: number) => void
): Promise<Uint8Array> {
  const totalPages = pdf.numPages;
  const targetPages = pageIndices ?? Array.from({ length: totalPages }, (_, index) => index + 1);
  const outDoc = await PDFDocument.create();

  for (let idx = 0; idx < targetPages.length; idx++) {
    const pageNumber = targetPages[idx];
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create canvas context');

    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas error'))), 'image/jpeg', quality);
    });

    const jpgBytes = await blob.arrayBuffer();
    const jpgImage = await outDoc.embedJpg(jpgBytes);
    const outPage = outDoc.addPage([viewport.width, viewport.height]);
    outPage.drawImage(jpgImage, {
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
    });

    if (onPageProgress) {
      onPageProgress(idx + 1, targetPages.length);
    }
  }

  return await outDoc.save({ useObjectStreams: true });
}

export async function compressPdf(file: File, level: 'low' | 'medium' | 'high' = 'medium', onProgress?: (p: number) => void): Promise<string> {
  let scale = 1.5;
  let quality = 0.8;

  if (level === 'low') {
    scale = 2.0;
    quality = 0.9;
  } else if (level === 'medium') {
    scale = 1.5;
    quality = 0.7;
  } else if (level === 'high') {
    scale = 1.0;
    quality = 0.5;
  }

  const bytes = await file.arrayBuffer();
  const pdfjsLib = await getPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  const pdfBytes = await renderPdfWithSettings(pdf, scale, quality, undefined, (done, total) => {
    if (onProgress && total > 0) {
      onProgress(Math.round((done / total) * 90));
    }
  });

  if (onProgress) onProgress(100);
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export async function compressPdfToTargetSize(
  file: File,
  targetBytes: number,
  onProgress?: (p: number) => void
): Promise<TargetCompressionResult> {
  const bytes = await file.arrayBuffer();
  const pdfjsLib = await getPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  const totalPages = pdf.numPages;
  const ladder = buildPdfCompressionLadder();

  if (onProgress) onProgress(5);

  if (!Number.isFinite(targetBytes) || targetBytes <= 0) {
    const lowest = ladder[ladder.length - 1];
    const pdfBytes = await renderPdfWithSettings(pdf, lowest.scale, lowest.quality, undefined, (done, total) => {
      if (onProgress && total > 0) {
        onProgress(5 + Math.round((done / total) * 90));
      }
    });
    const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
    if (onProgress) onProgress(100);
    return {
      url: URL.createObjectURL(blob),
      extension: 'pdf',
      originalBytes: file.size,
      outputBytes: blob.size,
      targetReached: false,
    };
  }

  let bestIndex = ladder.length - 1;
  let fullRenderCache: Map<number, Uint8Array> | null = null;
  const maxSteps = Math.ceil(Math.log2(ladder.length)) + 1;

  if (totalPages > 3) {
    const midPage = Math.ceil(totalPages / 2);
    const samplePages = Array.from(new Set([1, midPage, totalPages]));
    const sampleTarget = (targetBytes / totalPages) * samplePages.length;

    let low = 0;
    let high = ladder.length - 1;
    let searchStep = 0;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = ladder[mid];
      const sampleBytes = await renderPdfWithSettings(pdf, candidate.scale, candidate.quality, samplePages);
      searchStep++;
      if (onProgress) onProgress(5 + Math.min(35, Math.round((searchStep / maxSteps) * 35)));

      if (sampleBytes.byteLength <= sampleTarget) {
        bestIndex = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
  } else {
    fullRenderCache = new Map();
    let low = 0;
    let high = ladder.length - 1;
    let searchStep = 0;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = ladder[mid];
      const rendered = await renderPdfWithSettings(pdf, candidate.scale, candidate.quality);
      fullRenderCache.set(mid, rendered);
      searchStep++;
      if (onProgress) onProgress(5 + Math.min(75, Math.round((searchStep / maxSteps) * 75)));

      if (rendered.byteLength <= targetBytes) {
        bestIndex = mid;
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
  }

  let chosenBytes: Uint8Array | undefined = fullRenderCache?.get(bestIndex);
  if (!chosenBytes) {
    const candidate = ladder[bestIndex];
    chosenBytes = await renderPdfWithSettings(pdf, candidate.scale, candidate.quality, undefined, (done, total) => {
      if (onProgress && total > 0) {
        onProgress(40 + Math.round((done / total) * 45));
      }
    });
  }

  let smallestBytes = chosenBytes;
  let stepIndex = bestIndex;
  while (chosenBytes.byteLength > targetBytes && stepIndex < ladder.length - 1) {
    stepIndex++;
    const nextCandidate = ladder[stepIndex];
    const cached = fullRenderCache?.get(stepIndex);
    const nextBytes = cached ?? await renderPdfWithSettings(pdf, nextCandidate.scale, nextCandidate.quality);
    if (nextBytes.byteLength < smallestBytes.byteLength) {
      smallestBytes = nextBytes;
    }
    chosenBytes = nextBytes;
    if (onProgress) {
      const fraction = (stepIndex - bestIndex) / Math.max(1, ladder.length - 1 - bestIndex);
      onProgress(85 + Math.round(fraction * 10));
    }
  }

  const finalBytes = chosenBytes.byteLength <= targetBytes ? chosenBytes : smallestBytes;
  const blob = new Blob([finalBytes as unknown as BlobPart], { type: 'application/pdf' });
  if (onProgress) onProgress(100);

  return {
    url: URL.createObjectURL(blob),
    extension: 'pdf',
    originalBytes: file.size,
    outputBytes: blob.size,
    targetReached: blob.size <= targetBytes,
  };
}

export async function rotatePdf(file: File, rotation: number, mode: 'all' | 'specific', pageRange: string, onProgress?: (p: number) => void): Promise<string> {
  const bytes = await file.arrayBuffer();
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = source.getPageCount();
  const pagesToRotate = new Set(mode === 'specific' ? parsePageList(pageRange, totalPages) : Array.from({ length: totalPages }, (_, i) => i));

  source.getPages().forEach((page, index) => {
    if (pagesToRotate.has(index)) {
      const current = page.getRotation().angle;
      page.setRotation(degrees((current + rotation) % 360));
    }
  });

  const rotatedBytes = await source.save({ useObjectStreams: true });
  if (onProgress) onProgress(100);
  const blob = new Blob([rotatedBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export async function watermarkPdf(file: File, mode: 'text' | 'image', text: string, imageFile: File | null, onProgress?: (p: number) => void): Promise<string> {
  const bytes = await file.arrayBuffer();
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = source.getPages();

  if (mode === 'image' && imageFile) {
    const imageBytes = await imageFile.arrayBuffer();
    const image = imageFile.type === 'image/png'
      ? await source.embedPng(imageBytes)
      : await source.embedJpg(imageBytes);

    pages.forEach((page) => {
      const { width, height } = page.getSize();
      const scaled = image.scale(Math.min(width / image.width, height / image.height) * 0.42);
      page.drawImage(image, {
        x: (width - scaled.width) / 2,
        y: (height - scaled.height) / 2,
        width: scaled.width,
        height: scaled.height,
        opacity: 0.25,
      });
    });
  } else {
    const font = await source.embedFont(StandardFonts.HelveticaBold);
    pages.forEach((page) => {
      const { width, height } = page.getSize();
      const size = Math.max(28, Math.min(width, height) / 8);
      const textWidth = font.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: (width - textWidth) / 2,
        y: height / 2,
        size,
        font,
        color: rgb(0.85, 0.13, 0.18),
        opacity: 0.18,
        rotate: degrees(-35),
      });
    });
  }

  const watermarkedBytes = await source.save({ useObjectStreams: true });
  if (onProgress) onProgress(100);
  const blob = new Blob([watermarkedBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export async function addPageNumbers(file: File, onProgress?: (p: number) => void): Promise<string> {
  const bytes = await file.arrayBuffer();
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = source.getPages();
  const font = await source.embedFont(StandardFonts.Helvetica);

  pages.forEach((page, index) => {
    const { width } = page.getSize();
    const label = `${index + 1} / ${pages.length}`;
    const size = 11;
    const textWidth = font.widthOfTextAtSize(label, size);
    page.drawText(label, {
      x: (width - textWidth) / 2,
      y: 24,
      size,
      font,
      color: rgb(0.2, 0.25, 0.33),
    });
  });

  const numberedBytes = await source.save({ useObjectStreams: true });
  if (onProgress) onProgress(100);
  const blob = new Blob([numberedBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export async function organizePdf(file: File, action: 'reorder' | 'delete', sequence: string, onProgress?: (p: number) => void): Promise<string> {
  const bytes = await file.arrayBuffer();
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = source.getPageCount();
  const selectedPages = parsePageList(sequence, totalPages);
  const selectedSet = new Set(selectedPages);
  const targetDoc = await PDFDocument.create();

  if (action === 'delete') {
    const remainingPages = source.getPageIndices().filter((index) => !selectedSet.has(index));
    if (remainingPages.length === 0) {
      throw new Error('Deleting every page would create an empty PDF.');
    }
    await copyPages(source, targetDoc, remainingPages);
  } else {
    await copyPages(source, targetDoc, selectedPages);
  }

  const organizedBytes = await targetDoc.save({ useObjectStreams: true });
  if (onProgress) onProgress(100);
  const blob = new Blob([organizedBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export type ImageRasterizer = (file: File) => Promise<{ bytes: Uint8Array; format: 'png' | 'jpeg' }>;

async function defaultRasterizeImage(file: File): Promise<{ bytes: Uint8Array; format: 'png' | 'jpeg' }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Failed to decode image: ${file.name}`));
      image.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new Error(`Invalid image dimensions for: ${file.name}`);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not create canvas context.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Failed to rasterize image: ${file.name}`))), 'image/png');
    });

    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      format: 'png',
    };
  } finally {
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

async function embedImageFile(pdfDoc: PDFDocument, file: File, rasterize: ImageRasterizer) {
  const mime = file.type.toLowerCase();

  if (mime === 'image/png') {
    const imageBytes = await file.arrayBuffer();
    return pdfDoc.embedPng(imageBytes);
  }

  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    const imageBytes = await file.arrayBuffer();
    return pdfDoc.embedJpg(imageBytes);
  }

  if (!mime) {
    const imageBytes = new Uint8Array(await file.arrayBuffer());
    if (isPngMagic(imageBytes)) {
      return pdfDoc.embedPng(imageBytes);
    }
    if (isJpegMagic(imageBytes)) {
      return pdfDoc.embedJpg(imageBytes);
    }
  }

  const rasterized = await rasterize(file);
  return rasterized.format === 'png'
    ? pdfDoc.embedPng(rasterized.bytes)
    : pdfDoc.embedJpg(rasterized.bytes);
}

export async function imagesToPdf(
  files: File[],
  onProgress?: (p: number) => void,
  rasterize: ImageRasterizer = defaultRasterizeImage
): Promise<string> {
  const pdfDoc = await PDFDocument.create();
  let processed = 0;

  for (const file of files) {
    const image = await embedImageFile(pdfDoc, file, rasterize);
    const page = pdfDoc.addPage([image.width, image.height]);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: image.width,
      height: image.height,
    });
    processed++;
    if (onProgress && files.length > 0) {
      onProgress(Math.round((processed / files.length) * 80));
    }
  }

  const convertedBytes = await pdfDoc.save({ useObjectStreams: true });
  if (onProgress) onProgress(100);
  const blob = new Blob([convertedBytes as unknown as BlobPart], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export async function createPrintSheetPdf(
  imageBytes: Uint8Array,
  format: 'png' | 'jpeg',
  sheetWidthPt: number,
  sheetHeightPt: number
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  const image = format === 'png'
    ? await pdfDoc.embedPng(imageBytes)
    : await pdfDoc.embedJpg(imageBytes);
  const page = pdfDoc.addPage([sheetWidthPt, sheetHeightPt]);
  page.drawImage(image, {
    x: 0,
    y: 0,
    width: sheetWidthPt,
    height: sheetHeightPt,
  });
  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
}

export type ConversionResult = { url: string; extension: string };

export async function pdfToImages(file: File, onProgress?: (p: number) => void): Promise<ConversionResult> {
  const bytes = await file.arrayBuffer();
  const pdfjsLib = await getPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  const totalPages = pdf.numPages;

  if (totalPages === 1) {
    // Single page → return a single PNG
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create canvas context.');
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    if (onProgress) onProgress(80);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to create image.'))), 'image/png');
    });
    if (onProgress) onProgress(100);
    return { url: URL.createObjectURL(blob), extension: 'png' };
  }

  // Multi-page → return a ZIP of PNGs
  const zip = new JSZip();
  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to create image.'))), 'image/png');
    });
    zip.file(`page-${i}.png`, blob);
    if (onProgress) onProgress(Math.round((i / totalPages) * 80));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return { url: URL.createObjectURL(zipBlob), extension: 'zip' };
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${file.name}`));
    img.src = URL.createObjectURL(file);
  });
}

export async function compressImages(
  files: File[],
  quality: number,
  scale: number,
  onProgress?: (p: number) => void
): Promise<ConversionResult> {
  const compressOne = async (file: File): Promise<Blob> => {
    const img = await loadImage(file);
    const width = Math.round(img.naturalWidth * scale);
    const height = Math.round(img.naturalHeight * scale);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create canvas context.');
    ctx.drawImage(img, 0, 0, width, height);
    URL.revokeObjectURL(img.src);

    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to compress image.'))),
        'image/jpeg',
        quality
      );
    });
  };

  if (files.length === 1) {
    const blob = await compressOne(files[0]);
    if (onProgress) onProgress(100);
    return { url: URL.createObjectURL(blob), extension: 'jpg' };
  }

  const zip = new JSZip();
  for (let i = 0; i < files.length; i++) {
    const blob = await compressOne(files[i]);
    const baseName = files[i].name.replace(/\.[^.]+$/, '');
    zip.file(`${baseName}_compressed.jpg`, blob);
    if (onProgress) onProgress(Math.round(((i + 1) / files.length) * 80));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return { url: URL.createObjectURL(zipBlob), extension: 'zip' };
}


export async function flattenPdf(file: File, onProgress?: (p: number) => void): Promise<string> {
  const bytes = await file.arrayBuffer();
  const pdfjsLib = await getPdfJs();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
  const totalPages = pdf.numPages;
  const outDoc = await PDFDocument.create();
  
  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2.0 }); // 2x scale
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create canvas context');
    
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Canvas error')), 'image/png');
    });
    
    const pngBytes = await blob.arrayBuffer();
    const pngImage = await outDoc.embedPng(pngBytes);
    const outPage = outDoc.addPage([viewport.width, viewport.height]);
    outPage.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: viewport.width,
      height: viewport.height,
    });
    
    if (onProgress) onProgress(Math.round((i / totalPages) * 90));
  }
  
  const pdfBytes = await outDoc.save();
  if (onProgress) onProgress(100);
  const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export async function protectPdf(file: File, password: string): Promise<string> {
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
