export const MAX_CANVAS_DIMENSION = 10000;

export type PhysicalUnit = 'px' | 'cm' | 'mm' | 'in';

export type ImageMergeLayout = 'horizontal' | 'vertical' | 'grid' | 'photo-signature';

export type ImageMergeAlign = 'proper-align' | 'free-style';

export type PassportPreset = {
  id: string;
  label: string;
  region: string;
  width: number;
  height: number;
  unit: PhysicalUnit;
};

export type PrintSheetPreset = {
  id: string;
  label: string;
  width: number;
  height: number;
  unit: PhysicalUnit;
};

export type MergePlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PrintSheetPlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TrimBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
  isEmpty: boolean;
};

export type MergeLayoutOptions = {
  layout: ImageMergeLayout;
  align: ImageMergeAlign;
  gap: number;
  padding: number;
  columns?: number;
  overlapPx?: number;
};

export type MergeLayoutResult = {
  placements: MergePlacement[];
  canvasWidth: number;
  canvasHeight: number;
};

export const PASSPORT_PRESETS: readonly PassportPreset[] = [
  {
    id: 'intl-35x45',
    label: '35 × 45 mm (India / EU / UK / AU)',
    region: 'India / EU / UK / AU / JP / NP',
    width: 35,
    height: 45,
    unit: 'mm',
  },
  {
    id: 'us-2x2',
    label: '2 × 2 in (USA / India OCI)',
    region: 'USA / India OCI',
    width: 2,
    height: 2,
    unit: 'in',
  },
  {
    id: 'ca-50x70',
    label: '50 × 70 mm (Canada)',
    region: 'Canada',
    width: 50,
    height: 70,
    unit: 'mm',
  },
  {
    id: 'cn-33x48',
    label: '33 × 48 mm (China)',
    region: 'China',
    width: 33,
    height: 48,
    unit: 'mm',
  },
  {
    id: 'in-pan',
    label: '25 × 35 mm (PAN Card India)',
    region: 'India PAN',
    width: 25,
    height: 35,
    unit: 'mm',
  },
];

export const PRINT_SHEET_PRESETS: readonly PrintSheetPreset[] = [
  {
    id: '4x6',
    label: '4 × 6 in (Postcard)',
    width: 6,
    height: 4,
    unit: 'in',
  },
  {
    id: '5x7',
    label: '5 × 7 in',
    width: 7,
    height: 5,
    unit: 'in',
  },
  {
    id: 'half-a4',
    label: 'Half-A4 (148 × 210 mm)',
    width: 148,
    height: 210,
    unit: 'mm',
  },
  {
    id: 'a4',
    label: 'A4 (210 × 297 mm)',
    width: 210,
    height: 297,
    unit: 'mm',
  },
];

export const TARGET_SIZE_PRESETS_KB: readonly number[] = [20, 50, 100, 200, 500, 1024];

const MM_PER_INCH = 25.4;
const CM_PER_INCH = 2.54;
const DEFAULT_DPI = 300;
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function safePositiveDpi(dpi: number): number {
  return Number.isFinite(dpi) && dpi > 0 ? dpi : DEFAULT_DPI;
}

/** Clamp a pixel dimension to `[1, max]` (default `MAX_CANVAS_DIMENSION = 10000`). */
export function clampDimension(value: number, max = MAX_CANVAS_DIMENSION): number {
  const safeMax = Number.isFinite(max) && max >= 1 ? Math.round(max) : MAX_CANVAS_DIMENSION;
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(safeMax, Math.round(value)));
}

/** Convert a measurement in `px`, `cm`, `mm`, or `in` to rounded pixels at the given DPI. */
export function physicalToPixels(value: number, unit: PhysicalUnit, dpi: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const safeDpi = safePositiveDpi(dpi);
  switch (unit) {
    case 'px':
      return Math.round(value);
    case 'in':
      return Math.round(value * safeDpi);
    case 'cm':
      return Math.round((value / CM_PER_INCH) * safeDpi);
    case 'mm':
      return Math.round((value / MM_PER_INCH) * safeDpi);
  }
}

/** Convert pixels to the requested physical unit at the given DPI. */
export function pixelsToPhysical(px: number, unit: PhysicalUnit, dpi: number): number {
  if (!Number.isFinite(px) || px <= 0) return 0;
  const safeDpi = safePositiveDpi(dpi);
  switch (unit) {
    case 'px':
      return px;
    case 'in':
      return px / safeDpi;
    case 'cm':
      return (px / safeDpi) * CM_PER_INCH;
    case 'mm':
      return (px / safeDpi) * MM_PER_INCH;
  }
}

/**
 * Compute target output pixel dimensions from physical units or percentage,
 * optionally preserving the source aspect ratio and clamping to `MAX_CANVAS_DIMENSION`.
 */
export function computeResizeDimensions(
  origWidth: number,
  origHeight: number,
  targetWidth: number | null,
  targetHeight: number | null,
  unit: PhysicalUnit | '%',
  dpi: number,
  lockAspect: boolean,
): { width: number; height: number } {
  const safeOrigW = Math.max(1, Number.isFinite(origWidth) ? origWidth : 1);
  const safeOrigH = Math.max(1, Number.isFinite(origHeight) ? origHeight : 1);
  const aspect = safeOrigW / safeOrigH;

  let rawW: number | null = null;
  let rawH: number | null = null;

  if (unit === '%') {
    if (targetWidth !== null && Number.isFinite(targetWidth) && targetWidth > 0) {
      rawW = Math.round(safeOrigW * (targetWidth / 100));
    }
    if (targetHeight !== null && Number.isFinite(targetHeight) && targetHeight > 0) {
      rawH = Math.round(safeOrigH * (targetHeight / 100));
    }
  } else {
    if (targetWidth !== null && Number.isFinite(targetWidth) && targetWidth > 0) {
      rawW = physicalToPixels(targetWidth, unit, dpi);
    }
    if (targetHeight !== null && Number.isFinite(targetHeight) && targetHeight > 0) {
      rawH = physicalToPixels(targetHeight, unit, dpi);
    }
  }

  let outW: number;
  let outH: number;

  if (lockAspect) {
    if (rawW !== null && rawW > 0) {
      outW = rawW;
      outH = Math.max(1, Math.round(outW / aspect));
    } else if (rawH !== null && rawH > 0) {
      outH = rawH;
      outW = Math.max(1, Math.round(outH * aspect));
    } else {
      outW = Math.round(safeOrigW);
      outH = Math.round(safeOrigH);
    }

    if (outW > MAX_CANVAS_DIMENSION || outH > MAX_CANVAS_DIMENSION) {
      const scale = Math.min(MAX_CANVAS_DIMENSION / outW, MAX_CANVAS_DIMENSION / outH);
      outW = Math.round(outW * scale);
      outH = Math.round(outH * scale);
    }
  } else {
    outW = rawW !== null && rawW > 0 ? rawW : Math.round(safeOrigW);
    outH = rawH !== null && rawH > 0 ? rawH : Math.round(safeOrigH);
  }

  return {
    width: clampDimension(outW),
    height: clampDimension(outH),
  };
}

/**
 * Compute placement rectangles and total canvas size for merging multiple images.
 * Scales down proportionally if the combined canvas exceeds `MAX_CANVAS_DIMENSION`.
 */
export function computeMergeLayout(
  images: ReadonlyArray<{ width: number; height: number }>,
  options: MergeLayoutOptions,
): MergeLayoutResult {
  if (images.length === 0) {
    return { placements: [], canvasWidth: 0, canvasHeight: 0 };
  }

  const gap = Math.max(0, Number.isFinite(options.gap) ? Math.round(options.gap) : 0);
  const padding = Math.max(0, Number.isFinite(options.padding) ? Math.round(options.padding) : 0);
  const safeImages = images.map((img) => ({
    width: Math.max(1, Number.isFinite(img.width) ? Math.round(img.width) : 1),
    height: Math.max(1, Number.isFinite(img.height) ? Math.round(img.height) : 1),
  }));

  let placements: MergePlacement[] = [];
  let canvasWidth: number;
  let canvasHeight: number;

  if (options.layout === 'horizontal') {
    const maxHeight = Math.max(...safeImages.map((img) => img.height));
    let cursorX = padding;

    for (const img of safeImages) {
      const w =
        options.align === 'proper-align'
          ? Math.max(1, Math.round(img.width * (maxHeight / img.height)))
          : img.width;
      const h = options.align === 'proper-align' ? maxHeight : img.height;
      const y =
        options.align === 'proper-align'
          ? padding
          : padding + Math.round((maxHeight - h) / 2);

      placements.push({ x: cursorX, y, width: w, height: h });
      cursorX += w + gap;
    }

    canvasWidth = cursorX - gap + padding;
    canvasHeight = maxHeight + padding * 2;
  } else if (options.layout === 'vertical') {
    const maxWidth = Math.max(...safeImages.map((img) => img.width));
    let cursorY = padding;

    for (const img of safeImages) {
      const w = options.align === 'proper-align' ? maxWidth : img.width;
      const h =
        options.align === 'proper-align'
          ? Math.max(1, Math.round(img.height * (maxWidth / img.width)))
          : img.height;
      const x =
        options.align === 'proper-align'
          ? padding
          : padding + Math.round((maxWidth - w) / 2);

      placements.push({ x, y: cursorY, width: w, height: h });
      cursorY += h + gap;
    }

    canvasWidth = maxWidth + padding * 2;
    canvasHeight = cursorY - gap + padding;
  } else if (options.layout === 'grid') {
    const requestedCols = Math.max(1, Math.round(options.columns ?? 2));
    const cols = Math.min(requestedCols, safeImages.length);
    const rows = Math.ceil(safeImages.length / cols);

    if (options.align === 'proper-align') {
      const cellW = Math.max(...safeImages.map((img) => img.width));
      const cellH = Math.max(...safeImages.map((img) => img.height));

      for (let i = 0; i < safeImages.length; i++) {
        const img = safeImages[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const scale = Math.min(cellW / img.width, cellH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const x = padding + col * (cellW + gap) + Math.round((cellW - w) / 2);
        const y = padding + row * (cellH + gap) + Math.round((cellH - h) / 2);
        placements.push({ x, y, width: w, height: h });
      }

      canvasWidth = padding * 2 + cols * cellW + (cols - 1) * gap;
      canvasHeight = padding * 2 + rows * cellH + (rows - 1) * gap;
    } else {
      const colWidths = new Array<number>(cols).fill(0);
      const rowHeights = new Array<number>(rows).fill(0);

      for (let i = 0; i < safeImages.length; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        colWidths[col] = Math.max(colWidths[col], safeImages[i].width);
        rowHeights[row] = Math.max(rowHeights[row], safeImages[i].height);
      }

      const colStarts: number[] = [];
      let cx = padding;
      for (let c = 0; c < cols; c++) {
        colStarts.push(cx);
        cx += colWidths[c] + gap;
      }

      const rowStarts: number[] = [];
      let cy = padding;
      for (let r = 0; r < rows; r++) {
        rowStarts.push(cy);
        cy += rowHeights[r] + gap;
      }

      for (let i = 0; i < safeImages.length; i++) {
        const img = safeImages[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = colStarts[col] + Math.round((colWidths[col] - img.width) / 2);
        const y = rowStarts[row] + Math.round((rowHeights[row] - img.height) / 2);
        placements.push({ x, y, width: img.width, height: img.height });
      }

      canvasWidth = cx - gap + padding;
      canvasHeight = cy - gap + padding;
    }
  } else {
    // 'photo-signature'
    const photo = safeImages[0];
    const overlapPx = Math.max(0, Number.isFinite(options.overlapPx) ? Math.round(options.overlapPx!) : 0);
    const sizes: Array<{ width: number; height: number; y: number }> = [
      { width: photo.width, height: photo.height, y: padding },
    ];
    let maxW = photo.width;
    let cursorY = padding + photo.height;

    for (let i = 1; i < safeImages.length; i++) {
      const item = safeImages[i];
      const w = options.align === 'proper-align' ? photo.width : item.width;
      const h =
        options.align === 'proper-align'
          ? Math.max(1, Math.round(item.height * (photo.width / item.width)))
          : item.height;
      const y =
        i === 1
          ? Math.max(padding, cursorY + gap - overlapPx)
          : cursorY + gap;

      sizes.push({ width: w, height: h, y });
      maxW = Math.max(maxW, w);
      cursorY = Math.max(cursorY, y + h);
    }

    placements = sizes.map((entry) => ({
      x:
        options.align === 'proper-align'
          ? padding
          : padding + Math.round((maxW - entry.width) / 2),
      y: entry.y,
      width: entry.width,
      height: entry.height,
    }));

    canvasWidth = padding * 2 + maxW;
    canvasHeight = cursorY + padding;
  }

  if (canvasWidth > MAX_CANVAS_DIMENSION || canvasHeight > MAX_CANVAS_DIMENSION) {
    const scale = Math.min(MAX_CANVAS_DIMENSION / canvasWidth, MAX_CANVAS_DIMENSION / canvasHeight);
    placements = placements.map((p) => ({
      x: Math.round(p.x * scale),
      y: Math.round(p.y * scale),
      width: clampDimension(p.width * scale),
      height: clampDimension(p.height * scale),
    }));
    canvasWidth = clampDimension(canvasWidth * scale);
    canvasHeight = clampDimension(canvasHeight * scale);
  }

  return { placements, canvasWidth, canvasHeight };
}

/**
 * Tile passport photos onto a print sheet with margin and gap, returning centered coordinates.
 * Returns `[]` if a single photo cannot fit inside the printable area.
 */
export function computePrintSheetLayout(
  photoWidthPx: number,
  photoHeightPx: number,
  sheetWidthPx: number,
  sheetHeightPx: number,
  gapPx: number,
  marginPx: number,
  maxCopies?: number,
): PrintSheetPlacement[] {
  if (
    !Number.isFinite(photoWidthPx) ||
    !Number.isFinite(photoHeightPx) ||
    !Number.isFinite(sheetWidthPx) ||
    !Number.isFinite(sheetHeightPx) ||
    photoWidthPx <= 0 ||
    photoHeightPx <= 0 ||
    sheetWidthPx <= 0 ||
    sheetHeightPx <= 0
  ) {
    return [];
  }

  const gap = Math.max(0, Number.isFinite(gapPx) ? gapPx : 0);
  const margin = Math.max(0, Number.isFinite(marginPx) ? marginPx : 0);
  const availW = sheetWidthPx - margin * 2;
  const availH = sheetHeightPx - margin * 2;

  if (availW < photoWidthPx || availH < photoHeightPx) {
    return [];
  }

  const cols = Math.floor((availW + gap) / (photoWidthPx + gap));
  const rows = Math.floor((availH + gap) / (photoHeightPx + gap));
  if (cols <= 0 || rows <= 0) {
    return [];
  }

  const totalCapacity = cols * rows;
  const limit =
    maxCopies !== undefined && Number.isFinite(maxCopies)
      ? Math.min(totalCapacity, Math.max(0, Math.floor(maxCopies)))
      : totalCapacity;

  if (limit <= 0) {
    return [];
  }

  const gridWidth = cols * photoWidthPx + (cols - 1) * gap;
  const gridHeight = rows * photoHeightPx + (rows - 1) * gap;
  const startX = Math.round((sheetWidthPx - gridWidth) / 2);
  const startY = Math.round((sheetHeightPx - gridHeight) / 2);

  const placements: PrintSheetPlacement[] = [];
  for (let r = 0; r < rows && placements.length < limit; r++) {
    for (let c = 0; c < cols && placements.length < limit; c++) {
      placements.push({
        x: Math.round(startX + c * (photoWidthPx + gap)),
        y: Math.round(startY + r * (photoHeightPx + gap)),
        width: Math.round(photoWidthPx),
        height: Math.round(photoHeightPx),
      });
    }
  }

  return placements;
}

/**
 * Scan an RGBA pixel buffer for non-transparent content above `alphaThreshold`
 * and return its bounding box padded by `padding` pixels (clamped to image bounds).
 */
export function computeAutoTrimBounds(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  alphaThreshold = 10,
  padding = 0,
): TrimBounds {
  const safeW = Math.max(0, Math.floor(width));
  const safeH = Math.max(0, Math.floor(height));

  if (safeW === 0 || safeH === 0 || rgba.length < safeW * safeH * 4) {
    return { x: 0, y: 0, width: safeW, height: safeH, isEmpty: true };
  }

  let minX = safeW;
  let minY = safeH;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < safeH; y++) {
    const rowOffset = y * safeW * 4;
    for (let x = 0; x < safeW; x++) {
      const alpha = rgba[rowOffset + x * 4 + 3];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width: safeW, height: safeH, isEmpty: true };
  }

  const safePad = Math.max(0, Math.round(padding));
  const x = Math.max(0, minX - safePad);
  const y = Math.max(0, minY - safePad);
  const right = Math.min(safeW, maxX + 1 + safePad);
  const bottom = Math.min(safeH, maxY + 1 + safePad);

  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
    isEmpty: false,
  };
}

/**
 * Write DPI metadata into a JPEG buffer by updating an existing JFIF `APP0` segment
 * or inserting a new JFIF `APP0` segment immediately after the SOI (`0xFF 0xD8`) marker.
 */
export function injectJpegDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return new Uint8Array(bytes);
  }

  const clampedDpi = Math.max(1, Math.min(65535, Math.round(safePositiveDpi(dpi))));
  const dpiHi = (clampedDpi >> 8) & 0xff;
  const dpiLo = clampedDpi & 0xff;

  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      break;
    }

    // Skip fill 0xFF bytes
    while (offset + 1 < bytes.length && bytes[offset + 1] === 0xff) {
      offset++;
    }
    if (offset + 1 >= bytes.length) {
      break;
    }

    const marker = bytes[offset + 1];
    // Stop at SOS (0xDA) or EOI (0xD9)
    if (marker === 0xda || marker === 0xd9) {
      break;
    }
    // Standalone markers without length
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    if (offset + 3 >= bytes.length) {
      break;
    }

    const segLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLength < 2 || offset + 2 + segLength > bytes.length) {
      break;
    }

    const isJfifApp0 =
      marker === 0xe0 &&
      segLength >= 16 &&
      bytes[offset + 4] === 0x4a && // J
      bytes[offset + 5] === 0x46 && // F
      bytes[offset + 6] === 0x49 && // I
      bytes[offset + 7] === 0x46 && // F
      bytes[offset + 8] === 0x00;   // \0

    if (isJfifApp0) {
      const out = new Uint8Array(bytes);
      out[offset + 11] = 1; // density units = dots per inch
      out[offset + 12] = dpiHi;
      out[offset + 13] = dpiLo;
      out[offset + 14] = dpiHi;
      out[offset + 15] = dpiLo;
      return out;
    }

    offset += 2 + segLength;
  }

  // Insert a fresh 18-byte JFIF APP0 segment immediately after SOI
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x01,
    0x01,
    dpiHi, dpiLo,
    dpiHi, dpiLo,
    0x00, 0x00,
  ]);

  const out = new Uint8Array(bytes.length + app0.length);
  out.set(bytes.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(bytes.subarray(2), 2 + app0.length);
  return out;
}

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}

const CRC32_TABLE = buildCrc32Table();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 33) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function createPhysChunk(dpi: number): Uint8Array {
  const safeDpi = safePositiveDpi(dpi);
  const ppm = Math.max(1, Math.round(safeDpi / 0.0254));
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);

  view.setUint32(0, 9, false);
  chunk[4] = 0x70; // p
  chunk[5] = 0x48; // H
  chunk[6] = 0x59; // Y
  chunk[7] = 0x73; // s
  view.setUint32(8, ppm, false);
  view.setUint32(12, ppm, false);
  chunk[16] = 1; // unit specifier: meter

  const checksum = crc32(chunk.subarray(4, 17));
  view.setUint32(17, checksum, false);
  return chunk;
}

/**
 * Write a PNG `pHYs` chunk (with valid CRC-32 checksum and pixels-per-meter values)
 * immediately after `IHDR`, replacing any existing `pHYs` chunks.
 */
export function injectPngDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  if (!isPng(bytes)) {
    return new Uint8Array(bytes);
  }

  const physChunk = createPhysChunk(dpi);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const segments: Uint8Array[] = [bytes.subarray(0, 8)];

  let offset = 8;
  let insertedPhys = false;

  while (offset + 12 <= bytes.length) {
    const chunkLen = view.getUint32(offset, false);
    const totalChunkBytes = 12 + chunkLen;
    if (offset + totalChunkBytes > bytes.length) {
      // Malformed trailing bytes: preserve remainder safely
      if (!insertedPhys) {
        segments.push(physChunk);
        insertedPhys = true;
      }
      segments.push(bytes.subarray(offset));
      break;
    }

    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );

    if (type !== 'pHYs') {
      segments.push(bytes.subarray(offset, offset + totalChunkBytes));
    }

    if (type === 'IHDR' && !insertedPhys) {
      segments.push(physChunk);
      insertedPhys = true;
    }

    offset += totalChunkBytes;
  }

  if (!insertedPhys) {
    segments.push(physChunk);
  }

  const totalLength = segments.reduce((sum, seg) => sum + seg.length, 0);
  const out = new Uint8Array(totalLength);
  let cursor = 0;
  for (const seg of segments) {
    out.set(seg, cursor);
    cursor += seg.length;
  }
  return out;
}

/** Format byte counts as human-readable `B`, `KB`, or `MB` strings. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
