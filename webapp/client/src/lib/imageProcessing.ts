import JSZip from 'jszip';
import {
  clampDimension,
  computeMergeLayout,
  computePrintSheetLayout,
  computeResizeDimensions,
  injectJpegDpi,
  injectPngDpi,
  type ImageMergeAlign,
  type ImageMergeLayout,
  type PhysicalUnit,
} from './imageToolsMath.ts';
import { createPrintSheetPdf, type TargetCompressionResult } from './pdfProcessing.ts';
import { isNative } from './platform.ts';

export type ImageRemovalPreview = {
  name: string;
  originalUrl: string;
  processedUrl: string;
};

export type ImageRemovalResult = {
  url: string;
  extension: string;
  previews: ImageRemovalPreview[];
};

export type ImageOutputFormat = 'png' | 'jpeg' | 'webp';

export interface MergeImagesOptions {
  layout: ImageMergeLayout;
  align: ImageMergeAlign;
  gap: number;
  padding: number;
  borderWidth: number;
  borderColor: string;
  backgroundColor: string;
  columns?: number;
  overlapPx?: number;
  format: ImageOutputFormat;
  targetBytes?: number | null;
}

export interface ResizeImagesOptions {
  width: number | null;
  height: number | null;
  unit: PhysicalUnit | '%';
  dpi: number;
  lockAspect: boolean;
  format: ImageOutputFormat | 'original';
  targetBytes?: number | null;
}

export interface CropTransformOptions {
  cropX: number;
  cropY: number;
  cropWidth: number;
  cropHeight: number;
  rotateDeg: number;
  flipH: boolean;
  flipV: boolean;
  shape: 'rect' | 'rounded' | 'circle';
  cornerRadiusPct: number;
  backgroundColor: string;
  format: ImageOutputFormat;
}

export interface PassportRenderOptions {
  outputWidth: number;
  outputHeight: number;
  panX: number;
  panY: number;
  zoom: number;
  rotateDeg: number;
  brightness: number;
  contrast: number;
  saturation: number;
  backgroundColor: string;
}

function getFileExtension(format: ImageOutputFormat): string {
  return format === 'jpeg' ? 'jpg' : format;
}

function resolveBackgroundFill(
  format: ImageOutputFormat,
  backgroundColor?: string,
): string | null {
  const trimmed = backgroundColor?.trim();
  if (format === 'jpeg') {
    return trimmed && trimmed !== 'transparent' ? trimmed : '#ffffff';
  }
  return trimmed && trimmed !== 'transparent' ? trimmed : null;
}

function createCanvas2d(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = clampDimension(width);
  canvas.height = clampDimension(height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create canvas context.');
  }
  return { canvas, ctx };
}

async function loadImageFromFile(
  file: File,
  errorMessage?: string,
): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(
          new Error(
            errorMessage ??
              `Failed to read image "${file.name}". Please ensure it is a valid image file.`,
          ),
        );
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: ImageOutputFormat,
  quality?: number,
  errorMessage?: string,
): Promise<Blob> {
  const mimeType = `image/${format}`;
  const resolvedQuality = format === 'png' ? undefined : quality;
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(
            new Error(
              errorMessage ??
                `Failed to encode image as ${getFileExtension(format).toUpperCase()}.`,
            ),
          );
        }
      },
      mimeType,
      resolvedQuality,
    );
  });
}

async function applyDpiToBlob(
  blob: Blob,
  format: ImageOutputFormat,
  dpi?: number,
): Promise<Blob> {
  if (!dpi || !Number.isFinite(dpi) || dpi <= 0) {
    return blob;
  }
  if (format !== 'jpeg' && format !== 'png') {
    return blob;
  }

  const rawBytes = new Uint8Array(await blob.arrayBuffer());
  const updatedBytes =
    format === 'jpeg' ? injectJpegDpi(rawBytes, dpi) : injectPngDpi(rawBytes, dpi);
  return new Blob([updatedBytes.buffer as ArrayBuffer], { type: `image/${format}` });
}

function renderSourceToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  format: ImageOutputFormat,
  backgroundColor = '#ffffff',
): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas2d(width, height);
  const bgFill = resolveBackgroundFill(format, backgroundColor);
  if (bgFill) {
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function inferImageFormat(file: File): ImageOutputFormat {
  const mime = file.type.toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpeg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/png') return 'png';

  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'jpeg';
  if (lowerName.endsWith('.webp')) return 'webp';
  return 'png';
}

function uniqueZipEntryName(
  usedNames: Set<string>,
  originalName: string,
  suffix: string,
  extension: string,
): string {
  const baseName = originalName.replace(/\.[^.]+$/, '') || 'image';
  let candidate = `${baseName}${suffix}.${extension}`;
  let index = 2;
  while (usedNames.has(candidate)) {
    candidate = `${baseName}${suffix}_${index}.${extension}`;
    index++;
  }
  usedNames.add(candidate);
  return candidate;
}

function getImageDimensions(img: HTMLImageElement): { width: number; height: number } {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 1,
    height: Number.isFinite(h) && h > 0 ? h : 1,
  };
}

async function packageBatchTargetResult(
  files: File[],
  zipSuffix: string,
  onProgress: ((p: number) => void) | undefined,
  processOne: (
    file: File,
  ) => Promise<{ blob: Blob; targetReached: boolean; extension: string }>,
): Promise<TargetCompressionResult> {
  if (files.length === 1) {
    const { blob, targetReached, extension } = await processOne(files[0]);
    if (onProgress) onProgress(100);
    return {
      url: URL.createObjectURL(blob),
      extension,
      originalBytes: files[0].size,
      outputBytes: blob.size,
      targetReached,
    };
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();
  let totalOriginalBytes = 0;
  let allReached = true;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    totalOriginalBytes += file.size;
    const { blob, targetReached, extension } = await processOne(file);
    if (!targetReached) {
      allReached = false;
    }
    const entryBytes = new Uint8Array(await blob.arrayBuffer());
    zip.file(uniqueZipEntryName(usedNames, file.name, zipSuffix, extension), entryBytes);
    if (onProgress) onProgress(Math.round(((i + 1) / files.length) * 85));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return {
    url: URL.createObjectURL(zipBlob),
    extension: 'zip',
    originalBytes: totalOriginalBytes,
    outputBytes: zipBlob.size,
    targetReached: allReached,
  };
}

function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(width - r, 0);
  ctx.quadraticCurveTo(width, 0, width, r);
  ctx.lineTo(width, height - r);
  ctx.quadraticCurveTo(width, height, width - r, height);
  ctx.lineTo(r, height);
  ctx.quadraticCurveTo(0, height, 0, height - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
}

/**
 * Remove the background from one or more images using an on-device ML model.
 * All processing happens locally in the browser — images never leave the device.
 *
 * @param files  - Array of image File objects to process
 * @param onProgress - Optional progress callback (0–100)
 * @returns ImageRemovalResult containing final URL (PNG or ZIP) and individual previews
 */
export async function removeBackground(
  files: File[],
  onProgress?: (p: number) => void,
): Promise<ImageRemovalResult> {
  const { removeBackground: imglyRemoveBg } = await import('@imgly/background-removal');
  const previews: ImageRemovalPreview[] = [];

  const processOne = async (
    file: File,
    progressOffset: number,
    progressShare: number,
  ): Promise<Blob> => {
    const config: Record<string, unknown> = {
      progress: (_key: string, current: number, total: number) => {
        if (onProgress && total > 0) {
          const localProgress = (current / total) * progressShare;
          onProgress(Math.min(Math.round(progressOffset + localProgress), 99));
        }
      },
      output: {
        format: 'image/png',
        quality: 1,
      },
    };

    if (isNative()) {
      config.publicPath = '/local-assets/imgly/';
    }

    const blob = await imglyRemoveBg(file, config);
    return blob as Blob;
  };

  if (files.length === 1) {
    const originalUrl = URL.createObjectURL(files[0]);
    const blob = await processOne(files[0], 0, 100);
    const processedUrl = URL.createObjectURL(blob);

    previews.push({
      name: files[0].name,
      originalUrl,
      processedUrl,
    });

    if (onProgress) onProgress(100);
    return { url: processedUrl, extension: 'png', previews };
  }

  // Multiple images → process each and bundle into a ZIP
  const zip = new JSZip();
  const sharePerFile = 80 / files.length;

  for (let i = 0; i < files.length; i++) {
    const originalUrl = URL.createObjectURL(files[i]);
    const blob = await processOne(files[i], i * sharePerFile, sharePerFile);
    const processedUrl = URL.createObjectURL(blob);

    previews.push({
      name: files[i].name,
      originalUrl,
      processedUrl,
    });

    const baseName = files[i].name.replace(/\.[^.]+$/, '');
    zip.file(`${baseName}_nobg.png`, blob);
  }

  if (onProgress) onProgress(90);
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return { url: URL.createObjectURL(zipBlob), extension: 'zip', previews };
}

/**
 * Helper to parse SVG dimensions (width, height, or viewBox).
 */
async function getSvgDimensions(file: File): Promise<{ width: number; height: number }> {
  try {
    const text = await file.text();
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    if (!svg) {
      return { width: 800, height: 800 };
    }

    const width = parseFloat(svg.getAttribute('width') || '');
    const height = parseFloat(svg.getAttribute('height') || '');

    if (isNaN(width) || isNaN(height)) {
      const viewBox = svg.getAttribute('viewBox');
      if (viewBox) {
        const parts = viewBox.trim().split(/\s+/).map(parseFloat);
        if (parts.length === 4) {
          return { width: parts[2], height: parts[3] };
        }
      }
    }

    return {
      width: width || 800,
      height: height || 800,
    };
  } catch {
    return { width: 800, height: 800 };
  }
}

/**
 * Convert SVG files to PNG images using HTML5 Canvas.
 */
export async function svgToPng(
  files: File[],
  scale: number = 1.0,
  onProgress?: (p: number) => void,
): Promise<{ url: string; extension: string }> {
  const convertOne = async (file: File): Promise<Blob> => {
    const dimensions = await getSvgDimensions(file);
    const width = Math.round(dimensions.width * scale);
    const height = Math.round(dimensions.height * scale);
    const img = await loadImageFromFile(
      file,
      'Failed to render SVG. Please ensure the file is valid.',
    );

    const { canvas, ctx } = createCanvas2d(width, height);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return canvasToBlob(canvas, 'png', undefined, 'Failed to export PNG.');
  };

  if (files.length === 1) {
    const blob = await convertOne(files[0]);
    if (onProgress) onProgress(100);
    return { url: URL.createObjectURL(blob), extension: 'png' };
  }

  const zip = new JSZip();
  const sharePerFile = 80 / files.length;
  for (let i = 0; i < files.length; i++) {
    const blob = await convertOne(files[i]);
    const baseName = files[i].name.replace(/\.[^.]+$/, '');
    zip.file(`${baseName}.png`, blob);
    if (onProgress) onProgress(Math.round(((i + 1) / files.length) * sharePerFile));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return { url: URL.createObjectURL(zipBlob), extension: 'zip' };
}

/**
 * Convert images between formats (PNG, JPEG, WebP) using HTML5 Canvas.
 * Handles transparency gracefully (compositing over white background for JPEG).
 */
export async function convertImageFormat(
  files: File[],
  targetFormat: ImageOutputFormat,
  options: {
    quality?: number;
    backgroundColor?: string;
  } = {},
  onProgress?: (p: number) => void,
): Promise<{ url: string; extension: string }> {
  const extension = getFileExtension(targetFormat);
  const quality =
    options.quality ?? (targetFormat === 'png' ? undefined : targetFormat === 'jpeg' ? 0.92 : 0.85);

  const convertOne = async (file: File): Promise<Blob> => {
    const img = await loadImageFromFile(file);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const canvas = renderSourceToCanvas(
      img,
      width,
      height,
      targetFormat,
      options.backgroundColor || '#ffffff',
    );
    return canvasToBlob(
      canvas,
      targetFormat,
      quality,
      `Failed to convert image to ${extension.toUpperCase()}.`,
    );
  };

  if (files.length === 1) {
    const blob = await convertOne(files[0]);
    if (onProgress) onProgress(100);
    return { url: URL.createObjectURL(blob), extension };
  }

  const zip = new JSZip();
  const sharePerFile = 80 / files.length;
  for (let i = 0; i < files.length; i++) {
    const blob = await convertOne(files[i]);
    const baseName = files[i].name.replace(/\.[^.]+$/, '');
    zip.file(`${baseName}.${extension}`, blob);
    if (onProgress) onProgress(Math.round(((i + 1) / files.length) * sharePerFile));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  if (onProgress) onProgress(100);
  return { url: URL.createObjectURL(zipBlob), extension: 'zip' };
}

/**
 * Binary-search `(scale, quality)` pairs to find the highest-fidelity encoded `Blob`
 * whose byte size is at or below `targetBytes`. Falls back to the smallest achievable
 * output with `targetReached: false` when `targetBytes` cannot be reached.
 */
export async function binarySearchBlobForTargetSize(
  encodeAt: (scale: number, quality: number) => Promise<Blob>,
  targetBytes: number,
): Promise<{ blob: Blob; targetReached: boolean }> {
  const minScale = 0.08;
  const minQuality = 0.1;
  const maxQuality = 0.95;

  if (!Number.isFinite(targetBytes) || targetBytes <= 0) {
    const floorBlob = await encodeAt(minScale, minQuality);
    return { blob: floorBlob, targetReached: false };
  }

  const fullMax = await encodeAt(1.0, maxQuality);
  let smallestOverall = fullMax;

  if (fullMax.size <= targetBytes) {
    return { blob: fullMax, targetReached: true };
  }

  // Stage 1: Binary search quality at full resolution (scale = 1.0)
  const fullMinQ = await encodeAt(1.0, minQuality);
  if (fullMinQ.size < smallestOverall.size) {
    smallestOverall = fullMinQ;
  }

  if (fullMinQ.size <= targetBytes) {
    let bestBlob = fullMinQ;
    let low = minQuality;
    let high = maxQuality;

    for (let i = 0; i < 8; i++) {
      const mid = (low + high) / 2;
      const candidate = await encodeAt(1.0, mid);
      if (candidate.size < smallestOverall.size) {
        smallestOverall = candidate;
      }
      if (candidate.size <= targetBytes) {
        bestBlob = candidate;
        low = mid;
      } else {
        high = mid;
      }
    }

    return { blob: bestBlob, targetReached: true };
  }

  // Stage 2: Downscale fallback when even quality=0.10 at scale=1.0 exceeds targetBytes
  const floorBlob = await encodeAt(minScale, minQuality);
  if (floorBlob.size < smallestOverall.size) {
    smallestOverall = floorBlob;
  }

  if (floorBlob.size > targetBytes) {
    return { blob: smallestOverall, targetReached: false };
  }

  const midProbeQ = 0.25;
  const minAtMidProbe = await encodeAt(minScale, midProbeQ);
  if (minAtMidProbe.size < smallestOverall.size) {
    smallestOverall = minAtMidProbe;
  }

  const probeQuality = minAtMidProbe.size <= targetBytes ? midProbeQ : minQuality;
  let bestScale = minScale;
  let bestBlob = probeQuality === midProbeQ ? minAtMidProbe : floorBlob;

  let scaleLow = minScale;
  let scaleHigh = 0.95;
  for (let i = 0; i < 7; i++) {
    const midScale = (scaleLow + scaleHigh) / 2;
    const candidate = await encodeAt(midScale, probeQuality);
    if (candidate.size < smallestOverall.size) {
      smallestOverall = candidate;
    }
    if (candidate.size <= targetBytes) {
      bestScale = midScale;
      bestBlob = candidate;
      scaleLow = midScale;
    } else {
      scaleHigh = midScale;
    }
  }

  // Final quality refinement at the chosen scale to maximize visual sharpness
  let qLow = probeQuality;
  let qHigh = maxQuality;
  for (let i = 0; i < 6; i++) {
    const midQ = (qLow + qHigh) / 2;
    const candidate = await encodeAt(bestScale, midQ);
    if (candidate.size < smallestOverall.size) {
      smallestOverall = candidate;
    }
    if (candidate.size <= targetBytes) {
      bestBlob = candidate;
      qLow = midQ;
    } else {
      qHigh = midQ;
    }
  }

  return { blob: bestBlob, targetReached: true };
}

/**
 * Compress one or more images to a target file size (per image) in JPEG or WebP format.
 * Multiple files are bundled into a ZIP archive.
 */
export async function compressImagesToTargetSize(
  files: File[],
  targetBytes: number,
  format: 'jpeg' | 'webp' = 'jpeg',
  onProgress?: (p: number) => void,
): Promise<TargetCompressionResult> {
  if (files.length === 0) {
    throw new Error('Please select at least one image.');
  }

  const extension = getFileExtension(format);
  return packageBatchTargetResult(files, '_compressed', onProgress, async (file) => {
    const img = await loadImageFromFile(file);
    const { width: origW, height: origH } = getImageDimensions(img);

    const encodeAt = async (scale: number, quality: number): Promise<Blob> => {
      const canvas = renderSourceToCanvas(
        img,
        clampDimension(origW * scale),
        clampDimension(origH * scale),
        format,
        '#ffffff',
      );
      return canvasToBlob(canvas, format, quality);
    };

    const result = await binarySearchBlobForTargetSize(encodeAt, targetBytes);
    return { ...result, extension };
  });
}

/**
 * Merge multiple images according to the specified layout, alignment, spacing, borders,
 * background, and optional target-size constraint.
 */
export async function mergeImages(
  files: File[],
  options: MergeImagesOptions,
  onProgress?: (p: number) => void,
): Promise<TargetCompressionResult> {
  if (files.length === 0) {
    throw new Error('Please select at least one image to merge.');
  }

  const images: HTMLImageElement[] = [];
  for (let i = 0; i < files.length; i++) {
    images.push(await loadImageFromFile(files[i]));
    if (onProgress) {
      onProgress(Math.round(((i + 1) / files.length) * 40));
    }
  }

  const layoutResult = computeMergeLayout(
    images.map((img) => getImageDimensions(img)),
    {
      layout: options.layout,
      align: options.align,
      gap: options.gap,
      padding: options.padding,
      columns: options.columns,
      overlapPx: options.overlapPx,
    },
  );

  const { canvas: masterCanvas, ctx } = createCanvas2d(
    layoutResult.canvasWidth,
    layoutResult.canvasHeight,
  );
  const bgFill = resolveBackgroundFill(options.format, options.backgroundColor);
  if (bgFill) {
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, masterCanvas.width, masterCanvas.height);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const borderWidth = Math.max(0, Number.isFinite(options.borderWidth) ? options.borderWidth : 0);
  const borderColor = options.borderColor || '#cbd5e1';

  for (let i = 0; i < images.length; i++) {
    const placement = layoutResult.placements[i];
    ctx.drawImage(images[i], placement.x, placement.y, placement.width, placement.height);

    if (borderWidth > 0 && placement.width > 2 && placement.height > 2) {
      const effectiveBw = Math.min(
        borderWidth,
        Math.floor(Math.min(placement.width, placement.height) / 2),
      );
      if (effectiveBw > 0) {
        ctx.save();
        ctx.lineWidth = effectiveBw;
        ctx.strokeStyle = borderColor;
        ctx.strokeRect(
          placement.x + effectiveBw / 2,
          placement.y + effectiveBw / 2,
          placement.width - effectiveBw,
          placement.height - effectiveBw,
        );
        ctx.restore();
      }
    }
  }

  if (onProgress) onProgress(70);

  const extension = getFileExtension(options.format);
  const originalBytes = files.reduce((sum, f) => sum + f.size, 0);

  const encodeAt = async (scale: number, quality: number): Promise<Blob> => {
    const scaled =
      scale === 1
        ? masterCanvas
        : renderSourceToCanvas(
            masterCanvas,
            clampDimension(masterCanvas.width * scale),
            clampDimension(masterCanvas.height * scale),
            options.format,
            options.backgroundColor,
          );
    return canvasToBlob(scaled, options.format, quality);
  };

  let finalBlob: Blob;
  let targetReached = true;

  if (options.targetBytes && options.targetBytes > 0) {
    const searchResult = await binarySearchBlobForTargetSize(encodeAt, options.targetBytes);
    finalBlob = searchResult.blob;
    targetReached = searchResult.targetReached;
  } else {
    const defaultQuality = options.format === 'jpeg' ? 0.92 : 0.88;
    finalBlob = await encodeAt(1, defaultQuality);
  }

  if (onProgress) onProgress(100);
  return {
    url: URL.createObjectURL(finalBlob),
    extension,
    originalBytes,
    outputBytes: finalBlob.size,
    targetReached,
  };
}

/**
 * Resize one or more images to pixel, physical unit, or percentage dimensions,
 * embed JFIF/PNG DPI metadata, and optionally compress to a target byte size.
 */
export async function resizeImages(
  files: File[],
  options: ResizeImagesOptions,
  onProgress?: (p: number) => void,
): Promise<TargetCompressionResult> {
  if (files.length === 0) {
    throw new Error('Please select at least one image to resize.');
  }

  return packageBatchTargetResult(files, '_resized', onProgress, async (file) => {
    const img = await loadImageFromFile(file);
    const { width: origW, height: origH } = getImageDimensions(img);
    const outFormat =
      options.format === 'original' ? inferImageFormat(file) : options.format;

    const dims = computeResizeDimensions(
      origW,
      origH,
      options.width,
      options.height,
      options.unit,
      options.dpi,
      options.lockAspect,
    );

    const encodeAt = async (scale: number, quality: number): Promise<Blob> => {
      const canvas = renderSourceToCanvas(
        img,
        clampDimension(dims.width * scale),
        clampDimension(dims.height * scale),
        outFormat,
        '#ffffff',
      );
      const rawBlob = await canvasToBlob(canvas, outFormat, quality);
      return applyDpiToBlob(rawBlob, outFormat, options.dpi);
    };

    const extension = getFileExtension(outFormat);
    if (options.targetBytes && options.targetBytes > 0) {
      const result = await binarySearchBlobForTargetSize(encodeAt, options.targetBytes);
      return { ...result, extension };
    }

    const defaultQuality = outFormat === 'jpeg' ? 0.92 : 0.88;
    const blob = await encodeAt(1, defaultQuality);
    return { blob, targetReached: true, extension };
  });
}

/**
 * Crop, rotate, flip, and optionally mask an image into a rectangle, rounded rectangle,
 * or circle/oval, flattening onto `backgroundColor` (or `#ffffff`) for JPEG outputs.
 */
export async function cropAndTransformImage(
  file: File,
  options: CropTransformOptions,
): Promise<{ url: string; extension: string; width: number; height: number; bytes: number }> {
  const img = await loadImageFromFile(file);
  const { width: srcW, height: srcH } = getImageDimensions(img);

  const safeCropW = Math.max(1, Number.isFinite(options.cropWidth) ? options.cropWidth : srcW);
  const safeCropH = Math.max(1, Number.isFinite(options.cropHeight) ? options.cropHeight : srcH);
  const outW = clampDimension(safeCropW);
  const outH = clampDimension(safeCropH);

  const rotateDeg = Number.isFinite(options.rotateDeg) ? options.rotateDeg : 0;
  const rad = (rotateDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const transW = Math.max(1, Math.round(srcW * absCos + srcH * absSin));
  const transH = Math.max(1, Math.round(srcW * absSin + srcH * absCos));

  const { canvas, ctx } = createCanvas2d(outW, outH);
  const bgFill = resolveBackgroundFill(options.format, options.backgroundColor);

  // JPEG cannot store transparency, so fill the entire frame before applying any shape mask.
  if (options.format === 'jpeg' && bgFill) {
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.save();
  if (options.shape === 'circle') {
    ctx.beginPath();
    ctx.ellipse(outW / 2, outH / 2, outW / 2, outH / 2, 0, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
  } else if (options.shape === 'rounded') {
    const pct = Math.max(0, Number.isFinite(options.cornerRadiusPct) ? options.cornerRadiusPct : 0);
    const radius = Math.min(Math.min(outW, outH) / 2, (Math.min(outW, outH) * pct) / 100);
    if (radius > 0) {
      traceRoundedRectPath(ctx, outW, outH, radius);
      ctx.clip();
    }
  }

  // For transparent formats with a chosen backgroundColor, paint inside the clipped shape.
  if (options.format !== 'jpeg' && bgFill) {
    ctx.fillStyle = bgFill;
    ctx.fillRect(0, 0, outW, outH);
  }

  const cropX = Number.isFinite(options.cropX) ? options.cropX : 0;
  const cropY = Number.isFinite(options.cropY) ? options.cropY : 0;
  ctx.scale(outW / safeCropW, outH / safeCropH);
  ctx.translate(transW / 2 - cropX, transH / 2 - cropY);
  ctx.scale(options.flipH ? -1 : 1, options.flipV ? -1 : 1);
  if (rad !== 0) {
    ctx.rotate(rad);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();

  const quality = options.format === 'jpeg' ? 0.92 : options.format === 'webp' ? 0.9 : undefined;
  const blob = await canvasToBlob(canvas, options.format, quality);
  return {
    url: URL.createObjectURL(blob),
    extension: getFileExtension(options.format),
    width: outW,
    height: outH,
    bytes: blob.size,
  };
}

/**
 * Remove light paper background pixels above `whiteThreshold` from an RGBA buffer
 * and optionally re-tint remaining ink strokes to `inkRgb`. Returns a new `Uint8ClampedArray`.
 */
export function cleanSignaturePixelBuffer(
  rgba: Uint8ClampedArray,
  whiteThreshold: number,
  inkRgb: { r: number; g: number; b: number } | null,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  const threshold = Math.max(
    1,
    Math.min(255, Number.isFinite(whiteThreshold) ? whiteThreshold : 200),
  );
  const softStart = threshold * 0.75;
  const featherSpan = Math.max(1, threshold - softStart);

  const tintR = inkRgb ? Math.max(0, Math.min(255, Math.round(inkRgb.r))) : 0;
  const tintG = inkRgb ? Math.max(0, Math.min(255, Math.round(inkRgb.g))) : 0;
  const tintB = inkRgb ? Math.max(0, Math.min(255, Math.round(inkRgb.b))) : 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 0) {
      continue;
    }

    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    if (lum >= threshold) {
      continue;
    }

    const nextAlpha =
      lum <= softStart
        ? a
        : Math.max(0, Math.min(255, Math.round(a * ((threshold - lum) / featherSpan))));

    if (nextAlpha === 0) {
      continue;
    }

    out[i] = inkRgb ? tintR : r;
    out[i + 1] = inkRgb ? tintG : g;
    out[i + 2] = inkRgb ? tintB : b;
    out[i + 3] = nextAlpha;
  }

  return out;
}

/**
 * Render an image into an exact passport-sized canvas with studio background color,
 * pan/zoom/rotation framing, and brightness/contrast/saturation adjustments.
 */
export async function renderPassportPhotoCanvas(
  img: HTMLImageElement,
  options: PassportRenderOptions,
): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = createCanvas2d(options.outputWidth, options.outputHeight);
  const bgFill =
    options.backgroundColor && options.backgroundColor !== 'transparent'
      ? options.backgroundColor
      : '#ffffff';

  ctx.fillStyle = bgFill;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const { width: srcW, height: srcH } = getImageDimensions(img);
  const baseScale = Math.max(canvas.width / srcW, canvas.height / srcH);
  const zoom = Number.isFinite(options.zoom) && options.zoom > 0 ? options.zoom : 1;
  const drawW = srcW * baseScale * zoom;
  const drawH = srcH * baseScale * zoom;
  const panX = Number.isFinite(options.panX) ? options.panX : 0;
  const panY = Number.isFinite(options.panY) ? options.panY : 0;
  const rad = ((Number.isFinite(options.rotateDeg) ? options.rotateDeg : 0) * Math.PI) / 180;

  const brightnessOffset = Number.isFinite(options.brightness) ? options.brightness : 0;
  const contrastOffset = Number.isFinite(options.contrast) ? options.contrast : 0;
  const saturationOffset = Number.isFinite(options.saturation) ? options.saturation : 0;

  ctx.save();
  if (brightnessOffset !== 0 || contrastOffset !== 0 || saturationOffset !== 0) {
    const b = Math.max(0, 100 + brightnessOffset);
    const c = Math.max(0, 100 + contrastOffset);
    const s = Math.max(0, 100 + saturationOffset);
    ctx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
  }

  ctx.translate(canvas.width / 2 + panX, canvas.height / 2 + panY);
  if (rad !== 0) {
    ctx.rotate(rad);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Export a single passport photo canvas as JPEG or PNG with embedded DPI metadata
 * and optional target byte-size compression.
 */
export async function exportPassportSingle(
  canvas: HTMLCanvasElement,
  dpi: number,
  format: 'jpeg' | 'png',
  targetBytes?: number | null,
): Promise<TargetCompressionResult> {
  const extension = getFileExtension(format);
  const encodeAt = async (scale: number, quality: number): Promise<Blob> => {
    const outCanvas = renderSourceToCanvas(
      canvas,
      clampDimension(canvas.width * scale),
      clampDimension(canvas.height * scale),
      format,
      '#ffffff',
    );
    const rawBlob = await canvasToBlob(outCanvas, format, quality);
    return applyDpiToBlob(rawBlob, format, dpi);
  };

  const baselineBlob = await encodeAt(1, 0.95);
  const originalBytes = baselineBlob.size;

  if (!targetBytes || targetBytes <= 0 || baselineBlob.size <= targetBytes) {
    return {
      url: URL.createObjectURL(baselineBlob),
      extension,
      originalBytes,
      outputBytes: baselineBlob.size,
      targetReached: true,
    };
  }

  const { blob, targetReached } = await binarySearchBlobForTargetSize(encodeAt, targetBytes);
  return {
    url: URL.createObjectURL(blob),
    extension,
    originalBytes,
    outputBytes: blob.size,
    targetReached,
  };
}

/**
 * Tile a passport photo canvas across a print sheet (4x6, 5x7, Half-A4, A4, etc.)
 * with optional cut lines and export as JPEG, PNG, or exact-dimension PDF.
 */
export async function exportPassportSheet(
  photoCanvas: HTMLCanvasElement,
  sheetWidthPx: number,
  sheetHeightPx: number,
  gapPx: number,
  marginPx: number,
  dpi: number,
  format: 'jpeg' | 'png' | 'pdf',
  showCutLines: boolean,
  maxCopies?: number,
): Promise<{ url: string; extension: string; copies: number; outputBytes: number }> {
  const sheetW = clampDimension(sheetWidthPx);
  const sheetH = clampDimension(sheetHeightPx);
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 300;

  const placements = computePrintSheetLayout(
    photoCanvas.width,
    photoCanvas.height,
    sheetW,
    sheetH,
    gapPx,
    marginPx,
    maxCopies,
  );

  if (placements.length === 0) {
    throw new Error('Passport photo does not fit within the selected print sheet and margin.');
  }

  const { canvas: sheetCanvas, ctx } = createCanvas2d(sheetW, sheetH);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, sheetW, sheetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  for (const placement of placements) {
    ctx.drawImage(photoCanvas, placement.x, placement.y, placement.width, placement.height);

    if (showCutLines) {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = Math.max(1, Math.round(safeDpi / 150));
      const dash = Math.max(4, Math.round(safeDpi / 35));
      ctx.setLineDash([dash, dash]);
      ctx.strokeRect(
        placement.x - 0.5,
        placement.y - 0.5,
        placement.width + 1,
        placement.height + 1,
      );
      ctx.restore();
    }
  }

  if (format === 'pdf') {
    const jpgBlob = await canvasToBlob(sheetCanvas, 'jpeg', 0.95);
    const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
    const sheetWidthPt = (sheetW / safeDpi) * 72;
    const sheetHeightPt = (sheetH / safeDpi) * 72;
    const pdfBlob = await createPrintSheetPdf(jpgBytes, 'jpeg', sheetWidthPt, sheetHeightPt);
    return {
      url: URL.createObjectURL(pdfBlob),
      extension: 'pdf',
      copies: placements.length,
      outputBytes: pdfBlob.size,
    };
  }

  const rawBlob = await canvasToBlob(
    sheetCanvas,
    format,
    format === 'jpeg' ? 0.95 : undefined,
  );
  const finalBlob = await applyDpiToBlob(rawBlob, format, safeDpi);
  return {
    url: URL.createObjectURL(finalBlob),
    extension: getFileExtension(format),
    copies: placements.length,
    outputBytes: finalBlob.size,
  };
}
