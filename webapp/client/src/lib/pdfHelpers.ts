export interface PdfProgressInfo {
  stage: string;
  current?: number;
  total?: number;
  percent: number;
}

export type PdfProgressReporter = (info: PdfProgressInfo) => void;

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
