import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';

export interface PdfProgressInfo {
  stage: string;
  current?: number;
  total?: number;
  percent: number;
}

export type PdfProgressReporter = (info: PdfProgressInfo) => void;

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Operation cancelled', 'AbortError');
  }
}

export function toOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function parsePageList(value: string, totalPages: number): number[] {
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

export function analyzeRgbaColorRatio(data: Uint8ClampedArray, threshold = 15): number {
  const totalPixels = Math.floor(data.length / 4);
  if (totalPixels === 0) return 0;

  let coloredPixels = 0;
  for (let p = 0; p < data.length; p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const maxDiff = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
    if (maxDiff > threshold) {
      coloredPixels += 1;
    }
  }

  return coloredPixels / totalPixels;
}

export async function mergePdfBuffers(
  buffers: ArrayBuffer[],
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const merged = await PDFDocument.create();

  for (let i = 0; i < buffers.length; i += 1) {
    throwIfAborted(signal);
    const source = await PDFDocument.load(buffers[i], { ignoreEncryption: true });
    await copyPages(source, merged, source.getPageIndices());
    onProgress?.({
      stage: 'Merging files',
      current: i + 1,
      total: buffers.length,
      percent: Math.round(((i + 1) / Math.max(1, buffers.length)) * 75),
    });
  }

  throwIfAborted(signal);
  onProgress?.({ stage: 'Saving merged PDF', percent: 85 });
  const mergedBytes = await merged.save({ useObjectStreams: true });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(mergedBytes);
}

export async function splitPdfBuffer(
  buffer: ArrayBuffer,
  mode: 'all' | 'range',
  pageRange: string,
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Reading PDF', percent: 10 });
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const totalPages = source.getPageCount();

  if (mode === 'range') {
    throwIfAborted(signal);
    const selectedPages = parsePageList(pageRange, totalPages);
    onProgress?.({ stage: 'Extracting pages', current: selectedPages.length, total: totalPages, percent: 50 });
    const targetDoc = await PDFDocument.create();
    await copyPages(source, targetDoc, selectedPages);
    const splitBytes = await targetDoc.save({ useObjectStreams: true });
    onProgress?.({ stage: 'Complete', percent: 100 });
    return toOwnedArrayBuffer(splitBytes);
  }

  const zip = new JSZip();
  for (let index = 0; index < totalPages; index += 1) {
    throwIfAborted(signal);
    const targetDoc = await PDFDocument.create();
    await copyPages(source, targetDoc, [index]);
    const splitBytes = await targetDoc.save({ useObjectStreams: true });
    zip.file(`page-${index + 1}.pdf`, splitBytes);
    onProgress?.({
      stage: 'Splitting pages',
      current: index + 1,
      total: totalPages,
      percent: Math.round(((index + 1) / Math.max(1, totalPages)) * 75),
    });
  }

  throwIfAborted(signal);
  onProgress?.({ stage: 'Building ZIP archive', percent: 85 });
  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(zipBytes);
}

export async function buildColorSplitBuffers(
  buffer: ArrayBuffer,
  colorPages: number[],
  bwPages: number[],
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<{ name: string; buffer: ArrayBuffer }[]> {
  throwIfAborted(signal);
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const results: { name: string; buffer: ArrayBuffer }[] = [];

  if (colorPages.length > 0) {
    throwIfAborted(signal);
    onProgress?.({ stage: 'Saving color pages', current: colorPages.length, total: colorPages.length + bwPages.length, percent: 65 });
    const colorDoc = await PDFDocument.create();
    await copyPages(source, colorDoc, colorPages);
    results.push({ name: 'Color_Pages.pdf', buffer: toOwnedArrayBuffer(await colorDoc.save({ useObjectStreams: true })) });
  }

  if (bwPages.length > 0) {
    throwIfAborted(signal);
    onProgress?.({ stage: 'Saving B&W pages', current: bwPages.length, total: colorPages.length + bwPages.length, percent: 85 });
    const bwDoc = await PDFDocument.create();
    await copyPages(source, bwDoc, bwPages);
    results.push({ name: 'BW_Pages.pdf', buffer: toOwnedArrayBuffer(await bwDoc.save({ useObjectStreams: true })) });
  }

  onProgress?.({ stage: 'Complete', percent: 100 });
  return results;
}

export async function rotatePdfBuffer(
  buffer: ArrayBuffer,
  rotation: number,
  mode: 'all' | 'specific',
  pageRange: string,
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Reading PDF', percent: 20 });
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const totalPages = source.getPageCount();
  const pagesToRotate = new Set(
    mode === 'specific'
      ? parsePageList(pageRange, totalPages)
      : Array.from({ length: totalPages }, (_, i) => i),
  );

  source.getPages().forEach((page, index) => {
    if (pagesToRotate.has(index)) {
      const current = page.getRotation().angle;
      page.setRotation(degrees((current + rotation) % 360));
    }
  });

  throwIfAborted(signal);
  onProgress?.({ stage: 'Saving rotated PDF', percent: 80 });
  const rotatedBytes = await source.save({ useObjectStreams: true });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(rotatedBytes);
}

export async function watermarkPdfBuffer(
  buffer: ArrayBuffer,
  mode: 'text' | 'image',
  text: string,
  imageBuffer: ArrayBuffer | null,
  imageType: string,
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Reading PDF', percent: 20 });
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const pages = source.getPages();

  if (mode === 'image' && imageBuffer) {
    const image = imageType === 'image/png'
      ? await source.embedPng(imageBuffer)
      : await source.embedJpg(imageBuffer);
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

  throwIfAborted(signal);
  onProgress?.({ stage: 'Saving watermarked PDF', percent: 80 });
  const outBytes = await source.save({ useObjectStreams: true });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(outBytes);
}

export async function addPageNumbersBuffer(
  buffer: ArrayBuffer,
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Reading PDF', percent: 20 });
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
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

  throwIfAborted(signal);
  onProgress?.({ stage: 'Saving numbered PDF', percent: 80 });
  const numberedBytes = await source.save({ useObjectStreams: true });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(numberedBytes);
}

export async function organizePdfBuffer(
  buffer: ArrayBuffer,
  action: 'reorder' | 'delete',
  sequence: string,
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Reading PDF', percent: 20 });
  const source = await PDFDocument.load(buffer, { ignoreEncryption: true });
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

  throwIfAborted(signal);
  onProgress?.({ stage: 'Saving organized PDF', percent: 80 });
  const organizedBytes = await targetDoc.save({ useObjectStreams: true });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(organizedBytes);
}

export interface EmbeddedPageImage {
  buffer: ArrayBuffer;
  format: 'jpeg' | 'png';
  width: number;
  height: number;
}

export async function assembleImagesToPdfBuffer(
  images: EmbeddedPageImage[],
  useObjectStreams = true,
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const outDoc = await PDFDocument.create();

  for (let i = 0; i < images.length; i += 1) {
    throwIfAborted(signal);
    const img = images[i];
    const embedded = img.format === 'png'
      ? await outDoc.embedPng(img.buffer)
      : await outDoc.embedJpg(img.buffer);
    const page = outDoc.addPage([img.width, img.height]);
    page.drawImage(embedded, { x: 0, y: 0, width: img.width, height: img.height });
    onProgress?.({
      stage: 'Assembling PDF',
      current: i + 1,
      total: images.length,
      percent: Math.round(((i + 1) / Math.max(1, images.length)) * 85),
    });
  }

  throwIfAborted(signal);
  const pdfBytes = await outDoc.save({ useObjectStreams });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(pdfBytes);
}

export async function zipEntriesToBuffer(
  entries: { name: string; buffer: ArrayBuffer }[],
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const zip = new JSZip();
  for (let i = 0; i < entries.length; i += 1) {
    throwIfAborted(signal);
    zip.file(entries[i].name, entries[i].buffer);
  }
  onProgress?.({ stage: 'Building ZIP archive', current: entries.length, total: entries.length, percent: 85 });
  const zipBytes = await zip.generateAsync({ type: 'uint8array' });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(zipBytes);
}

export interface SelectiveRasterReplacement {
  /** 0-based page index in the source PDF */
  pageIndex: number;
  jpegBuffer: ArrayBuffer;
  width: number;
  height: number;
}

/**
 * Replace only selected (image-heavy) pages with compressed JPEGs while copying
 * all other pages verbatim so text, vectors, and links stay intact.
 */
export type CompressionMethod = 'original' | 'qpdf' | 'selective-raster' | 'raster';

export interface CompressionCandidate {
  method: Exclude<CompressionMethod, 'original'>;
  bytes: ArrayBuffer;
  rasterizedPages: number;
}

export interface CompressionPickResult {
  method: CompressionMethod;
  bytes: ArrayBuffer | null;
  outputBytes: number;
  keptOriginal: boolean;
  rasterizedPages: number;
}

/**
 * Pure decision helper: pick the smallest candidate strictly smaller than originalBytes.
 * Never returns bytes equal to or larger than the input file.
 */
export function pickBestCompressionCandidate(
  originalBytes: number,
  candidates: CompressionCandidate[],
): CompressionPickResult {
  let best: CompressionCandidate | null = null;
  for (const candidate of candidates) {
    if (candidate.bytes.byteLength <= 0 || candidate.bytes.byteLength >= originalBytes) continue;
    if (!best || candidate.bytes.byteLength < best.bytes.byteLength) {
      best = candidate;
    }
  }
  if (!best) {
    return {
      method: 'original',
      bytes: null,
      outputBytes: originalBytes,
      keptOriginal: true,
      rasterizedPages: 0,
    };
  }
  return {
    method: best.method,
    bytes: best.bytes,
    outputBytes: best.bytes.byteLength,
    keptOriginal: false,
    rasterizedPages: best.rasterizedPages,
  };
}

/**
 * Pure policy helper: protect selectable text by default and only rasterize
 * image-only/scanned pages unless the user explicitly opted into rasterizing text pages.
 */
export function shouldRasterizePage(
  stats: { imageOps: number; textChars: number },
  allowRasterizeTextPages: boolean,
): boolean {
  if (allowRasterizeTextPages) return true;
  return stats.imageOps > 0 && stats.textChars < 20;
}

export async function replacePagesWithJpegsBuffer(
  sourceBuffer: ArrayBuffer,
  replacements: SelectiveRasterReplacement[],
  onProgress?: PdfProgressReporter,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  const source = await PDFDocument.load(sourceBuffer, { ignoreEncryption: true });
  const totalPages = source.getPageCount();
  const outDoc = await PDFDocument.create();
  const repMap = new Map<number, SelectiveRasterReplacement>();
  for (const r of replacements) repMap.set(r.pageIndex, r);

  for (let i = 0; i < totalPages; i += 1) {
    throwIfAborted(signal);
    const rep = repMap.get(i);
    if (rep) {
      const jpg = await outDoc.embedJpg(rep.jpegBuffer);
      const page = outDoc.addPage([rep.width, rep.height]);
      page.drawImage(jpg, { x: 0, y: 0, width: rep.width, height: rep.height });
    } else {
      const [copied] = await outDoc.copyPages(source, [i]);
      outDoc.addPage(copied);
    }
    onProgress?.({
      stage: 'Rebuilding PDF',
      current: i + 1,
      total: totalPages,
      percent: 70 + Math.round(((i + 1) / Math.max(1, totalPages)) * 25),
    });
  }

  throwIfAborted(signal);
  const bytes = await outDoc.save({ useObjectStreams: true });
  onProgress?.({ stage: 'Complete', percent: 100 });
  return toOwnedArrayBuffer(bytes);
}
