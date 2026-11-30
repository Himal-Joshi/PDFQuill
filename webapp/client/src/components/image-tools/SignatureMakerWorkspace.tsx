import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Eraser,
  FileImage,
  ImagePlus,
  Loader2,
  PenTool,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { CompressionStatsBanner, TargetSizeControl } from './TargetSizeControl.tsx';
import {
  clampDimension,
  computeAutoTrimBounds,
  formatBytes,
  injectJpegDpi,
  injectPngDpi,
  MAX_CANVAS_DIMENSION,
  type TrimBounds,
} from '../../lib/imageToolsMath.ts';
import {
  binarySearchBlobForTargetSize,
  cleanSignaturePixelBuffer,
} from '../../lib/imageProcessing.ts';

export interface SignatureMakerWorkspaceProps {
  onBeforeProcess: () => boolean;
  onSuccessUsage: () => void;
  onNativeDownload: (url: string, name: string) => void;
  isNativeApp: boolean;
}

type SignatureTab = 'draw' | 'upload';
type SignatureSizePreset = 'auto' | '300x80' | '200x60' | '140x60' | 'custom';
type SignatureFormat = 'png' | 'jpeg';
type SignatureDpi = 200 | 300;

interface Point2d {
  x: number;
  y: number;
}

interface SignatureStroke {
  color: string;
  width: number;
  points: Point2d[];
}

interface UploadSourceRecord {
  file: File;
  width: number;
  height: number;
  imageData: ImageData;
}

interface ProcessedSignatureSource {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  trimBounds: TrimBounds;
}

interface SignatureExportRecord {
  fileName: string;
  url: string;
  extension: string;
  width: number;
  height: number;
  dpi: SignatureDpi;
  originalBytes: number;
  outputBytes: number;
  targetReached: boolean;
  targetKb: number | null;
}

const PAD_WIDTH = 900;
const PAD_HEIGHT = 360;
const PAD_STROKE_SCALE = 2;
const MAX_UPLOAD_WORK_EDGE = 1400;
const AUTO_TRIM_PADDING_PX = 6;
const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|tiff?)$/i;

const INK_COLOR_PRESETS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#0f172a', label: 'Classic Black' },
  { hex: '#1d4ed8', label: 'Royal Blue' },
  { hex: '#1e3a8a', label: 'Deep Navy' },
  { hex: '#334155', label: 'Charcoal' },
];

const SIZE_PRESET_OPTIONS: ReadonlyArray<{
  id: SignatureSizePreset;
  label: string;
  width?: number;
  height?: number;
}> = [
  { id: 'auto', label: 'Auto (Tight Trim)' },
  { id: '300x80', label: '300 × 80 px', width: 300, height: 80 },
  { id: '200x60', label: '200 × 60 px', width: 200, height: 60 },
  { id: '140x60', label: '140 × 60 px', width: 140, height: 60 },
  { id: 'custom', label: 'Custom px' },
];

const DPI_OPTIONS: readonly SignatureDpi[] = [200, 300];
const PORTAL_LIMIT_PRESETS_KB = [10, 20] as const;

function isImageFile(candidate: File): boolean {
  return candidate.type.startsWith('image/') || IMAGE_EXTENSION_RE.test(candidate.name);
}

function parseHexRgb(hex: string | null): { r: number; g: number; b: number } | null {
  if (!hex) return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  };
}

function decodeImageFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Could not decode "${file.name}" as an image.`));
    };
    img.src = objectUrl;
  });
}

function extractWorkingImageData(img: HTMLImageElement): {
  width: number;
  height: number;
  imageData: ImageData;
} {
  const naturalW = img.naturalWidth || img.width || 1;
  const naturalH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, MAX_UPLOAD_WORK_EDGE / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize image canvas context.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return {
    width,
    height,
    imageData: ctx.getImageData(0, 0, width, height),
  };
}

function drawQuadraticStroke(ctx: CanvasRenderingContext2D, stroke: SignatureStroke): void {
  const { points, color, width } = stroke;
  if (points.length === 0) return;

  const strokeWidth = Math.max(1, width * PAD_STROKE_SCALE);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, strokeWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
  } else {
    for (let i = 1; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) / 2;
      const midY = (points[i].y + points[i + 1].y) / 2;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
  ctx.restore();
}

function renderStrokesToCanvas(
  canvas: HTMLCanvasElement,
  strokes: readonly SignatureStroke[],
  activeStroke: SignatureStroke | null,
): void {
  if (canvas.width !== PAD_WIDTH) canvas.width = PAD_WIDTH;
  if (canvas.height !== PAD_HEIGHT) canvas.height = PAD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, PAD_WIDTH, PAD_HEIGHT);
  for (const stroke of strokes) {
    drawQuadraticStroke(ctx, stroke);
  }
  if (activeStroke) {
    drawQuadraticStroke(ctx, activeStroke);
  }
}

function renderPostProcessedSignature(
  targetCanvas: HTMLCanvasElement,
  source: ProcessedSignatureSource,
  targetWidth: number,
  targetHeight: number,
  autoTrim: boolean,
  format: SignatureFormat,
  addInnerMargin: boolean,
): void {
  const outW = clampDimension(targetWidth);
  const outH = clampDimension(targetHeight);
  targetCanvas.width = outW;
  targetCanvas.height = outH;
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create signature export canvas.');
  }

  ctx.clearRect(0, 0, outW, outH);
  if (format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }

  if (source.trimBounds.isEmpty) {
    return;
  }

  const sx = autoTrim ? source.trimBounds.x : 0;
  const sy = autoTrim ? source.trimBounds.y : 0;
  const sw = autoTrim ? source.trimBounds.width : source.width;
  const sh = autoTrim ? source.trimBounds.height : source.height;
  if (sw <= 0 || sh <= 0) return;

  const pad = addInnerMargin ? Math.min(6, Math.floor(Math.min(outW, outH) * 0.05)) : 0;
  const availW = Math.max(1, outW - pad * 2);
  const availH = Math.max(1, outH - pad * 2);
  const scale = Math.min(availW / sw, availH / sh);
  const drawW = Math.max(1, sw * scale);
  const drawH = Math.max(1, sh * scale);
  const dx = (outW - drawW) / 2;
  const dy = (outH - drawH) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source.canvas, sx, sy, sw, sh, dx, dy, drawW, drawH);
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  format: SignatureFormat,
  quality?: number,
): Promise<Blob> {
  const mimeType = `image/${format}`;
  const resolvedQuality = format === 'png' ? undefined : quality;
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error(`Failed to encode signature as ${format.toUpperCase()}.`));
        }
      },
      mimeType,
      resolvedQuality,
    );
  });
}

async function encodeCanvasWithDpi(
  sourceCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  format: SignatureFormat,
  dpi: SignatureDpi,
  quality?: number,
): Promise<Blob> {
  const outW = clampDimension(width);
  const outH = clampDimension(height);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not create encoding canvas context.');
  }

  if (format === 'jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, outW, outH);

  const rawBlob = await canvasToBlob(canvas, format, quality);
  const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
  const dpiBytes =
    format === 'jpeg' ? injectJpegDpi(rawBytes, dpi) : injectPngDpi(rawBytes, dpi);
  return new Blob([dpiBytes.buffer as ArrayBuffer], { type: `image/${format}` });
}

/**
 * Client-side Signature Maker supporting smooth quadratic Bezier drawing,
 * scanned paper signature background removal, auto-trim whitespace, exact pixel presets,
 * DPI embedding (200/300 DPI), Transparent PNG or White-BG JPG output, and target byte limits.
 */
export function SignatureMakerWorkspace({
  onBeforeProcess,
  onSuccessUsage,
  onNativeDownload,
  isNativeApp,
}: SignatureMakerWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<SignatureTab>('draw');

  // Draw signature state
  const [strokes, setStrokes] = useState<SignatureStroke[]>([]);
  const [penWidth, setPenWidth] = useState<number>(4);
  const [drawInkColor, setDrawInkColor] = useState<string>('#0f172a');

  // Upload signature state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadSource, setUploadSource] = useState<UploadSourceRecord | null>(null);
  const [isDecodingUpload, setIsDecodingUpload] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDropActive, setIsDropActive] = useState<boolean>(false);
  const [whiteThreshold, setWhiteThreshold] = useState<number>(200);
  const [uploadInkOverride, setUploadInkOverride] = useState<string | null>(null);
  const [customUploadInk, setCustomUploadInk] = useState<string>('#0f172a');

  // Post-processing & export state
  const [autoTrim, setAutoTrim] = useState<boolean>(true);
  const [sizePreset, setSizePreset] = useState<SignatureSizePreset>('auto');
  const [customWidth, setCustomWidth] = useState<number>(300);
  const [customHeight, setCustomHeight] = useState<number>(80);
  const [format, setFormat] = useState<SignatureFormat>('png');
  const [dpi, setDpi] = useState<SignatureDpi>(300);
  const [targetSizeEnabled, setTargetSizeEnabled] = useState<boolean>(false);
  const [targetKb, setTargetKb] = useState<number>(20);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportRecord, setExportRecord] = useState<SignatureExportRecord | null>(null);

  const mountedRef = useRef<boolean>(true);
  const exportRequestIdRef = useRef<number>(0);
  const exportUrlRef = useRef<string | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeStrokeRef = useRef<{ pointerId: number; stroke: SignatureStroke } | null>(null);

  const revokeExportUrl = () => {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exportRequestIdRef.current += 1;
      revokeExportUrl();
    };
  }, []);

  // Decode uploaded signature scan whenever `uploadedFile` changes.
  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;
      setUploadError(null);
      if (!uploadedFile) {
        setUploadSource(null);
        setIsDecodingUpload(false);
      } else {
        setIsDecodingUpload(true);
      }
    });

    if (!uploadedFile) {
      return () => {
        cancelled = true;
      };
    }

    const targetFile = uploadedFile;
    void decodeImageFile(targetFile)
      .then((img) => {
        if (cancelled) return;
        const extracted = extractWorkingImageData(img);
        setUploadSource({
          file: targetFile,
          width: extracted.width,
          height: extracted.height,
          imageData: extracted.imageData,
        });
        setIsDecodingUpload(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to load signature image.';
        setUploadSource(null);
        setUploadError(message);
        setIsDecodingUpload(false);
      });

    return () => {
      cancelled = true;
    };
  }, [uploadedFile]);

  // Repaint interactive drawing pad whenever committed strokes change.
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas || activeTab !== 'draw') return;
    renderStrokesToCanvas(canvas, strokes, null);
  }, [activeTab, strokes]);

  // Build offscreen processed canvas & auto-trim bounds for Draw Signature.
  const processedDrawSource = useMemo<ProcessedSignatureSource | null>(() => {
    if (strokes.length === 0) return null;
    const canvas = document.createElement('canvas');
    renderStrokesToCanvas(canvas, strokes, null);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const imgData = ctx.getImageData(0, 0, PAD_WIDTH, PAD_HEIGHT);
    const trimBounds = computeAutoTrimBounds(
      imgData.data,
      PAD_WIDTH,
      PAD_HEIGHT,
      10,
      AUTO_TRIM_PADDING_PX,
    );
    return {
      canvas,
      width: PAD_WIDTH,
      height: PAD_HEIGHT,
      trimBounds,
    };
  }, [strokes]);

  // Build offscreen cleaned canvas & auto-trim bounds for Upload Signature.
  const processedUploadSource = useMemo<ProcessedSignatureSource | null>(() => {
    if (!uploadSource || uploadSource.file !== uploadedFile) return null;
    const { width, height, imageData } = uploadSource;
    const inkRgb = parseHexRgb(uploadInkOverride);
    const cleaned = cleanSignaturePixelBuffer(imageData.data, whiteThreshold, inkRgb);
    const trimBounds = computeAutoTrimBounds(
      cleaned,
      width,
      height,
      10,
      AUTO_TRIM_PADDING_PX,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const outImgData = new ImageData(new Uint8ClampedArray(cleaned), width, height);
    ctx.putImageData(outImgData, 0, 0);

    return {
      canvas,
      width,
      height,
      trimBounds,
    };
  }, [uploadSource, uploadedFile, whiteThreshold, uploadInkOverride]);

  // Paint cleaned uploaded signature onto the Upload Signature preview stage.
  useEffect(() => {
    const canvas = uploadPreviewCanvasRef.current;
    if (!canvas || activeTab !== 'upload') return;

    if (!processedUploadSource) {
      canvas.width = 1;
      canvas.height = 1;
      canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
      return;
    }

    canvas.width = processedUploadSource.width;
    canvas.height = processedUploadSource.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(processedUploadSource.canvas, 0, 0);
  }, [activeTab, processedUploadSource]);

  const activeSource = activeTab === 'draw' ? processedDrawSource : processedUploadSource;
  const hasInk = Boolean(activeSource && !activeSource.trimBounds.isEmpty);

  const selectedPreset = SIZE_PRESET_OPTIONS.find((opt) => opt.id === sizePreset);
  const resolvedDimensions = useMemo<{
    width: number;
    height: number;
    isValid: boolean;
  }>(() => {
    if (sizePreset === 'auto') {
      if (!activeSource || activeSource.trimBounds.isEmpty) {
        return { width: 0, height: 0, isValid: false };
      }
      const w = autoTrim ? activeSource.trimBounds.width : activeSource.width;
      const h = autoTrim ? activeSource.trimBounds.height : activeSource.height;
      return {
        width: clampDimension(w),
        height: clampDimension(h),
        isValid: true,
      };
    }

    if (sizePreset === 'custom') {
      const valid =
        Number.isFinite(customWidth) &&
        Number.isFinite(customHeight) &&
        customWidth >= 1 &&
        customHeight >= 1 &&
        customWidth <= MAX_CANVAS_DIMENSION &&
        customHeight <= MAX_CANVAS_DIMENSION;
      return {
        width: clampDimension(customWidth || 1),
        height: clampDimension(customHeight || 1),
        isValid: valid,
      };
    }

    return {
      width: selectedPreset?.width ?? 300,
      height: selectedPreset?.height ?? 80,
      isValid: true,
    };
  }, [sizePreset, selectedPreset, activeSource, autoTrim, customWidth, customHeight]);

  // Paint final post-processed Live Output Preview.
  useEffect(() => {
    const canvas = outputPreviewCanvasRef.current;
    if (!canvas) return;
    if (!activeSource || activeSource.trimBounds.isEmpty || !resolvedDimensions.isValid) {
      canvas.width = 1;
      canvas.height = 1;
      canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
      return;
    }

    renderPostProcessedSignature(
      canvas,
      activeSource,
      resolvedDimensions.width,
      resolvedDimensions.height,
      autoTrim,
      format,
      sizePreset !== 'auto' && autoTrim,
    );
  }, [activeSource, resolvedDimensions, autoTrim, format, sizePreset]);

  // Invalidate and revoke previous export results whenever signature or export settings change.
  useEffect(() => {
    exportRequestIdRef.current += 1;
    revokeExportUrl();
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setExportRecord(null);
      setExportError(null);
      setIsExporting(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    strokes,
    uploadedFile,
    whiteThreshold,
    uploadInkOverride,
    autoTrim,
    sizePreset,
    customWidth,
    customHeight,
    format,
    dpi,
    targetSizeEnabled,
    targetKb,
  ]);

  const getPadPoint = (event: PointerEvent<HTMLCanvasElement>): Point2d => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? PAD_WIDTH / rect.width : 1;
    const scaleY = rect.height > 0 ? PAD_HEIGHT / rect.height : 1;
    return {
      x: Math.max(0, Math.min(PAD_WIDTH, (event.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(PAD_HEIGHT, (event.clientY - rect.top) * scaleY)),
    };
  };

  const handlePadPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const point = getPadPoint(event);
    const stroke: SignatureStroke = {
      color: drawInkColor,
      width: penWidth,
      points: [point],
    };
    activeStrokeRef.current = { pointerId: event.pointerId, stroke };
    renderStrokesToCanvas(event.currentTarget, strokes, stroke);
  };

  const handlePadPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;

    const point = getPadPoint(event);
    const lastPoint = active.stroke.points[active.stroke.points.length - 1];
    const distSq = (point.x - lastPoint.x) ** 2 + (point.y - lastPoint.y) ** 2;
    if (distSq < 1.5) return;

    active.stroke.points.push(point);
    renderStrokesToCanvas(event.currentTarget, strokes, active.stroke);
  };

  const finishPadStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    activeStrokeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const committed = active.stroke;
    setStrokes((prev) => [...prev, committed]);
  };

  const handleUndoStroke = () => {
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleClearPad = () => {
    activeStrokeRef.current = null;
    setStrokes([]);
  };

  const handleSelectedUploadCandidate = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!isImageFile(candidate)) {
      setUploadError('Please choose a valid image file (PNG, JPG, WebP).');
      return;
    }
    setUploadError(null);
    setUploadedFile(candidate);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleSelectedUploadCandidate(event.target.files?.[0]);
    event.target.value = '';
  };

  const handleDropZoneDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!isDropActive) {
      setIsDropActive(true);
    }
  };

  const handleDropZoneDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDropActive(false);
    }
  };

  const handleDropZoneDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDropActive(false);
    handleSelectedUploadCandidate(event.dataTransfer.files?.[0]);
  };

  const handleClearUpload = () => {
    setUploadedFile(null);
    setUploadSource(null);
    setUploadError(null);
  };

  const handleCustomDimensionChange = (
    axis: 'width' | 'height',
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const parsed = Number(event.target.value);
    const safeVal = Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
    setSizePreset('custom');
    if (axis === 'width') {
      setCustomWidth(safeVal);
    } else {
      setCustomHeight(safeVal);
    }
  };

  const handleExport = async () => {
    if (!activeSource || activeSource.trimBounds.isEmpty) {
      setExportError(
        activeTab === 'draw'
          ? 'Please draw your signature on the canvas before exporting.'
          : 'No visible ink detected. Upload a signature or adjust the background threshold.',
      );
      return;
    }

    if (!resolvedDimensions.isValid) {
      setExportError(`Dimensions must be between 1 and ${MAX_CANVAS_DIMENSION} px.`);
      return;
    }

    if (targetSizeEnabled && targetKb < 5) {
      setExportError('Target size must be at least 5 KB.');
      return;
    }

    if (!onBeforeProcess()) {
      return;
    }

    const requestId = ++exportRequestIdRef.current;
    const snapshotWidth = resolvedDimensions.width;
    const snapshotHeight = resolvedDimensions.height;
    const snapshotFormat = format;
    const snapshotDpi = dpi;
    const snapshotTargetKb = targetSizeEnabled ? targetKb : null;
    const baseName =
      activeTab === 'upload' && uploadedFile
        ? uploadedFile.name.replace(/\.[^.]+$/, '') || 'signature'
        : 'signature';
    const extension = snapshotFormat === 'jpeg' ? 'jpg' : 'png';

    setIsExporting(true);
    setExportError(null);

    try {
      const masterCanvas = document.createElement('canvas');
      renderPostProcessedSignature(
        masterCanvas,
        activeSource,
        snapshotWidth,
        snapshotHeight,
        autoTrim,
        snapshotFormat,
        sizePreset !== 'auto' && autoTrim,
      );

      const blobDims = new WeakMap<Blob, { width: number; height: number }>();
      const encodeAt = async (scale: number, quality: number): Promise<Blob> => {
        const w = clampDimension(snapshotWidth * scale);
        const h = clampDimension(snapshotHeight * scale);
        const blob = await encodeCanvasWithDpi(
          masterCanvas,
          w,
          h,
          snapshotFormat,
          snapshotDpi,
          quality,
        );
        blobDims.set(blob, { width: w, height: h });
        return blob;
      };

      let finalBlob: Blob;
      let originalBytes: number;
      let targetReached = true;

      if (snapshotTargetKb !== null && snapshotTargetKb > 0) {
        const baselineBlob = await encodeAt(1, snapshotFormat === 'jpeg' ? 0.95 : 1);
        originalBytes = baselineBlob.size;
        const targetBytes = Math.round(snapshotTargetKb * 1024);

        if (baselineBlob.size <= targetBytes) {
          finalBlob = baselineBlob;
        } else {
          const searchResult = await binarySearchBlobForTargetSize(encodeAt, targetBytes);
          finalBlob = searchResult.blob;
          targetReached = searchResult.targetReached;
        }
      } else {
        finalBlob = await encodeAt(1, snapshotFormat === 'jpeg' ? 0.92 : 1);
        originalBytes = finalBlob.size;
      }

      if (!mountedRef.current || exportRequestIdRef.current !== requestId) {
        return;
      }

      const finalDims = blobDims.get(finalBlob) ?? {
        width: snapshotWidth,
        height: snapshotHeight,
      };
      const finalFileName = `${baseName}_${finalDims.width}x${finalDims.height}.${extension}`;
      const url = URL.createObjectURL(finalBlob);
      if (!mountedRef.current || exportRequestIdRef.current !== requestId) {
        URL.revokeObjectURL(url);
        return;
      }

      revokeExportUrl();
      exportUrlRef.current = url;

      setExportRecord({
        fileName: finalFileName,
        url,
        extension,
        width: finalDims.width,
        height: finalDims.height,
        dpi: snapshotDpi,
        originalBytes,
        outputBytes: finalBlob.size,
        targetReached,
        targetKb: snapshotTargetKb,
      });
      onSuccessUsage();
    } catch (err: unknown) {
      if (!mountedRef.current || exportRequestIdRef.current !== requestId) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to export signature.';
      setExportError(message);
    } finally {
      if (mountedRef.current && exportRequestIdRef.current === requestId) {
        setIsExporting(false);
      }
    }
  };

  const hasValidTargetSize = !targetSizeEnabled || targetKb >= 5;
  const emptySourceNotice =
    activeTab === 'draw'
      ? strokes.length === 0
        ? 'Draw your signature on the pad to preview and export.'
        : 'Signature strokes appear empty. Draw clearly on the pad.'
      : !uploadedFile
        ? 'Upload a photo or scan of your signature to clean and export.'
        : isDecodingUpload
          ? null
          : 'No visible ink detected — try lowering the paper background threshold.';

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Upload signature image"
      />

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div
          role="tablist"
          aria-label="Signature source mode"
          className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'draw'}
            onClick={() => setActiveTab('draw')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-all ${
              activeTab === 'draw'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <PenTool size={14} aria-hidden="true" />
            <span>Draw Signature</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'upload'}
            onClick={() => setActiveTab('upload')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-all ${
              activeTab === 'upload'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Upload size={14} aria-hidden="true" />
            <span>Upload Signature</span>
          </button>
        </div>

        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {hasInk && resolvedDimensions.isValid
            ? `Output: ${resolvedDimensions.width} × ${resolvedDimensions.height} px · ${dpi} DPI`
            : `${dpi} DPI · Client-side`}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start">
        {/* Left: Interactive Signature Stage + Live Export Preview */}
        <div className="space-y-6">
          {activeTab === 'draw' ? (
            <div className="card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Signature Pad
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUndoStroke}
                    disabled={strokes.length === 0}
                    className="btn btn-secondary gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <Undo2 size={14} aria-hidden="true" />
                    <span>Undo</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearPad}
                    disabled={strokes.length === 0}
                    className="btn btn-secondary gap-1.5 px-3 py-1.5 text-xs text-red-600 hover:border-red-200 hover:bg-red-50 dark:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/30"
                  >
                    <Eraser size={14} aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              {/* Drawing Canvas with non-exported visual baseline */}
              <div className="relative overflow-hidden rounded-2xl border-2 border-slate-200 bg-white dark:border-slate-700">
                <canvas
                  ref={drawCanvasRef}
                  width={PAD_WIDTH}
                  height={PAD_HEIGHT}
                  onPointerDown={handlePadPointerDown}
                  onPointerMove={handlePadPointerMove}
                  onPointerUp={finishPadStroke}
                  onPointerCancel={finishPadStroke}
                  className="block aspect-[5/2] w-full cursor-crosshair touch-none"
                  aria-label="Signature drawing pad"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-dashed border-slate-300"
                >
                  <span className="absolute -bottom-5 left-0 text-[11px] font-medium text-slate-400">
                    Sign above the line
                  </span>
                </div>
                {strokes.length === 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <span className="text-sm font-medium text-slate-400">
                      Draw smoothly with mouse, touch, or stylus
                    </span>
                  </div>
                )}
              </div>

              {/* Pen Width & Ink Color Presets */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="sig-pen-width"
                      className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      Pen Width
                    </label>
                    <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
                      {penWidth} px
                    </span>
                  </div>
                  <input
                    id="sig-pen-width"
                    type="range"
                    min={1}
                    max={10}
                    step={0.5}
                    value={penWidth}
                    onChange={(e) => setPenWidth(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Ink Color
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {INK_COLOR_PRESETS.map((swatch) => {
                      const active = drawInkColor.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          aria-label={swatch.label}
                          aria-pressed={active}
                          onClick={() => setDrawInkColor(swatch.hex)}
                          className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform ${
                            active
                              ? 'scale-110 border-primary ring-2 ring-primary/25'
                              : 'border-slate-300 hover:scale-105 dark:border-slate-700'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check size={13} className="text-white" aria-hidden="true" />}
                        </button>
                      );
                    })}

                    <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <input
                        type="color"
                        aria-label="Custom pen color"
                        value={drawInkColor}
                        onChange={(e) => setDrawInkColor(e.target.value)}
                        className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span>Custom</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="card space-y-4">
              {!uploadedFile ? (
                <div
                  onDragOver={handleDropZoneDragOver}
                  onDragLeave={handleDropZoneDragLeave}
                  onDrop={handleDropZoneDrop}
                  className={`flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed py-12 text-center transition-colors ${
                    isDropActive
                      ? 'border-primary bg-primary/5 dark:border-primary dark:bg-primary/10'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <ImagePlus size={24} aria-hidden="true" />
                  </div>
                  <div className="max-w-md space-y-1">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      Upload photo or scan of your signature
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Automatically strip light paper backgrounds, boost contrast, and re-tint ink
                      100% locally.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="btn btn-primary gap-2"
                  >
                    <Upload size={16} aria-hidden="true" />
                    <span>Select Signature Image</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    onDragOver={handleDropZoneDragOver}
                    onDragLeave={handleDropZoneDragLeave}
                    onDrop={handleDropZoneDrop}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                      isDropActive
                        ? 'border-primary bg-primary/5 dark:border-primary dark:bg-primary/10'
                        : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileImage size={18} className="shrink-0 text-primary" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {uploadedFile.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatBytes(uploadedFile.size)}
                          {uploadSource && uploadSource.file === uploadedFile
                            ? ` · ${uploadSource.width} × ${uploadSource.height} px`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="btn btn-secondary px-3 py-1.5 text-xs"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={handleClearUpload}
                        className="btn btn-secondary px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        aria-label="Remove uploaded signature"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Cleaned Scan Preview */}
                  <div
                    className="flex min-h-[200px] items-center justify-center rounded-2xl border border-slate-200 p-4 dark:border-slate-800"
                    style={{
                      backgroundImage:
                        'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
                      backgroundColor: '#f8fafc',
                    }}
                  >
                    {isDecodingUpload ? (
                      <div className="flex items-center gap-2 text-xs font-medium text-primary">
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                        <span>Decoding &amp; cleaning paper background...</span>
                      </div>
                    ) : (
                      <canvas
                        ref={uploadPreviewCanvasRef}
                        className="block max-h-[260px] max-w-full h-auto w-auto"
                      />
                    )}
                  </div>

                  {/* Background Threshold & Ink Color Override */}
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor="sig-white-threshold"
                          className="font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                        >
                          Paper Background Threshold
                        </label>
                        <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
                          {whiteThreshold}
                        </span>
                      </div>
                      <input
                        id="sig-white-threshold"
                        type="range"
                        min={80}
                        max={250}
                        step={1}
                        value={whiteThreshold}
                        onChange={(e) => setWhiteThreshold(Number(e.target.value))}
                        className="w-full accent-primary"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Lower values remove darker paper shadows; higher values preserve faint ink
                        strokes.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Ink Color Override
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          aria-pressed={uploadInkOverride === null}
                          onClick={() => setUploadInkOverride(null)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                            uploadInkOverride === null
                              ? 'border-primary bg-primary text-white shadow-sm'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                          }`}
                        >
                          Original Ink
                        </button>

                        {INK_COLOR_PRESETS.map((swatch) => {
                          const active =
                            uploadInkOverride?.toLowerCase() === swatch.hex.toLowerCase();
                          return (
                            <button
                              key={swatch.hex}
                              type="button"
                              aria-label={`Override ink with ${swatch.label}`}
                              aria-pressed={active}
                              onClick={() => setUploadInkOverride(swatch.hex)}
                              className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform ${
                                active
                                  ? 'scale-110 border-primary ring-2 ring-primary/25'
                                  : 'border-slate-300 hover:scale-105 dark:border-slate-700'
                              }`}
                              style={{ backgroundColor: swatch.hex }}
                            >
                              {active && (
                                <Check size={13} className="text-white" aria-hidden="true" />
                              )}
                            </button>
                          );
                        })}

                        <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          <input
                            type="color"
                            aria-label="Custom ink override color"
                            value={uploadInkOverride ?? customUploadInk}
                            onChange={(e) => {
                              setCustomUploadInk(e.target.value);
                              setUploadInkOverride(e.target.value);
                            }}
                            className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                          />
                          <span>Custom</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {uploadError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>
          )}

          {/* Live Output Preview */}
          <div className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Final Output Preview
              </h3>
              <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                {hasInk && resolvedDimensions.isValid
                  ? `${resolvedDimensions.width} × ${resolvedDimensions.height} px · ${
                      format === 'png' ? 'Transparent PNG' : 'White-BG JPG'
                    }`
                  : 'Waiting for signature'}
              </span>
            </div>

            <div
              className="flex min-h-[120px] items-center justify-center rounded-xl border border-slate-200 p-4 dark:border-slate-800"
              style={
                format === 'png'
                  ? {
                      backgroundImage:
                        'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                      backgroundSize: '14px 14px',
                      backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
                      backgroundColor: '#f8fafc',
                    }
                  : { backgroundColor: '#ffffff' }
              }
            >
              {hasInk && resolvedDimensions.isValid ? (
                <canvas
                  ref={outputPreviewCanvasRef}
                  className="block max-h-[160px] max-w-full border border-dashed border-slate-300/80 h-auto w-auto"
                />
              ) : (
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {emptySourceNotice ?? 'Preview will appear here.'}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right: Post-Processing & Export Sidebar */}
        <aside className="card space-y-5">
          {/* Auto-Trim Toggle */}
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div>
              <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                Auto-Trim Whitespace
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Tightly crop around signature ink bounds
              </span>
            </div>
            <input
              type="checkbox"
              checked={autoTrim}
              onChange={(e) => setAutoTrim(e.target.checked)}
              className="h-4 w-4 rounded accent-primary"
            />
          </label>

          {/* Size Presets */}
          <div className="space-y-2.5">
            <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              Output Size
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {SIZE_PRESET_OPTIONS.map((option) => {
                const active = sizePreset === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSizePreset(option.id)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition-all ${
                      option.id === 'auto' ? 'col-span-2' : ''
                    } ${
                      active
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            {sizePreset === 'custom' && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="space-y-1">
                  <label
                    htmlFor="sig-custom-width"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300"
                  >
                    Width (px)
                  </label>
                  <input
                    id="sig-custom-width"
                    type="number"
                    min={1}
                    max={MAX_CANVAS_DIMENSION}
                    value={customWidth || ''}
                    onChange={(e) => handleCustomDimensionChange('width', e)}
                    className="input-control font-semibold tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="sig-custom-height"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300"
                  >
                    Height (px)
                  </label>
                  <input
                    id="sig-custom-height"
                    type="number"
                    min={1}
                    max={MAX_CANVAS_DIMENSION}
                    value={customHeight || ''}
                    onChange={(e) => handleCustomDimensionChange('height', e)}
                    className="input-control font-semibold tabular-nums"
                  />
                </div>
              </div>
            )}

            {sizePreset === 'custom' && !resolvedDimensions.isValid && (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400"
              >
                <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
                <span>Dimensions must be between 1 and {MAX_CANVAS_DIMENSION} px.</span>
              </p>
            )}
          </div>

          {/* Format + DPI */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Format
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  aria-pressed={format === 'png'}
                  onClick={() => setFormat('png')}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    format === 'png'
                      ? 'border-primary bg-primary text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  Transparent PNG
                </button>
                <button
                  type="button"
                  aria-pressed={format === 'jpeg'}
                  onClick={() => setFormat('jpeg')}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                    format === 'jpeg'
                      ? 'border-primary bg-primary text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  White-BG JPG
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                DPI Metadata
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {DPI_OPTIONS.map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    aria-pressed={dpi === candidate}
                    onClick={() => setDpi(candidate)}
                    className={`rounded-xl border py-2 text-xs font-bold transition-all ${
                      dpi === candidate
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {candidate} DPI
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Target File Size (10 KB / 20 KB Portal Limits) */}
          <div className="space-y-2">
            <TargetSizeControl
              enabled={targetSizeEnabled}
              onToggleEnabled={setTargetSizeEnabled}
              targetKb={targetKb}
              onChangeTargetKb={setTargetKb}
              presetLabel="Standard Export"
            />
            {targetSizeEnabled && (
              <div className="flex flex-wrap items-center gap-1.5 px-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Exam / portal limits:
                </span>
                {PORTAL_LIMIT_PRESETS_KB.map((kb) => (
                  <button
                    key={kb}
                    type="button"
                    onClick={() => setTargetKb(kb)}
                    className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold transition-all ${
                      Math.round(targetKb) === kb
                        ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-primary/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {kb} KB
                  </button>
                ))}
              </div>
            )}
          </div>

          {!hasInk && emptySourceNotice && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"
            >
              <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-400" />
              <span>{emptySourceNotice}</span>
            </div>
          )}

          {exportError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{exportError}</span>
            </div>
          )}

          <div className="space-y-3 pt-1">
            <button
              type="button"
              disabled={!hasInk || !resolvedDimensions.isValid || !hasValidTargetSize || isExporting}
              onClick={() => void handleExport()}
              className="btn btn-primary w-full gap-2"
            >
              {isExporting ? (
                <>
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  <span>Preparing Signature...</span>
                </>
              ) : (
                <>
                  <Sparkles size={16} aria-hidden="true" />
                  <span>Export Signature</span>
                </>
              )}
            </button>

            {exportRecord && (
              <div className="space-y-2.5">
                {isNativeApp ? (
                  <button
                    type="button"
                    onClick={() => onNativeDownload(exportRecord.url, exportRecord.fileName)}
                    className="btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>Download {exportRecord.extension.toUpperCase()}</span>
                  </button>
                ) : (
                  <a
                    href={exportRecord.url}
                    download={exportRecord.fileName}
                    className="btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>Download {exportRecord.extension.toUpperCase()}</span>
                  </a>
                )}

                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <Check size={14} aria-hidden="true" />
                    {exportRecord.width} × {exportRecord.height} px · {exportRecord.dpi} DPI
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatBytes(exportRecord.outputBytes)}
                  </span>
                </div>

                {exportRecord.targetKb !== null && (
                  <CompressionStatsBanner
                    originalBytes={exportRecord.originalBytes}
                    outputBytes={exportRecord.outputBytes}
                    targetReached={exportRecord.targetReached}
                    targetKb={exportRecord.targetKb}
                  />
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
