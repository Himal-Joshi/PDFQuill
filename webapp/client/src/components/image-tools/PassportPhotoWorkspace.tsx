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
  Camera,
  Check,
  Download,
  Eye,
  EyeOff,
  FileImage,
  Grid2x2,
  ImagePlus,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { CompressionStatsBanner, TargetSizeControl } from './TargetSizeControl.tsx';
import {
  computePrintSheetLayout,
  formatBytes,
  MAX_CANVAS_DIMENSION,
  PASSPORT_PRESETS,
  physicalToPixels,
  PRINT_SHEET_PRESETS,
  type PhysicalUnit,
} from '../../lib/imageToolsMath.ts';
import {
  exportPassportSheet,
  exportPassportSingle,
  removeBackground,
  renderPassportPhotoCanvas,
  type ImageRemovalResult,
} from '../../lib/imageProcessing.ts';
import type { TargetCompressionResult } from '../../lib/pdfProcessing.ts';

export interface PassportPhotoWorkspaceProps {
  file: File | null;
  onSelectFile: (file: File) => void;
  onResetFile: () => void;
  onBeforeProcess: () => boolean;
  onSuccessUsage: () => void;
  onNativeDownload: (url: string, name: string) => void;
  isNativeApp: boolean;
}

type StudioTab = 'single' | 'sheet';
type SingleExportFormat = 'jpeg' | 'png';
type SheetExportFormat = 'png' | 'jpeg' | 'pdf';
type SheetCopiesOption = 'auto' | 2 | 4 | 6 | 8;

type DecodedFileRecord = {
  file: File;
  img: HTMLImageElement;
};

type SingleExportRecord = {
  file: File;
  fileName: string;
  targetKb: number | null;
  signature: string;
  result: TargetCompressionResult;
};

type SheetExportResult = {
  url: string;
  extension: string;
  copies: number;
  outputBytes: number;
};

type SheetExportRecord = {
  file: File;
  fileName: string;
  signature: string;
  result: SheetExportResult;
};

type ExportingSession = {
  file: File;
  mode: StudioTab;
};

type DragSession = {
  pointerId: number;
  startX: number;
  startY: number;
  startPanXNorm: number;
  startPanYNorm: number;
  stageWidth: number;
  stageHeight: number;
};

const MAX_SINGLE_PREVIEW_EDGE = 900;
const MAX_SHEET_PREVIEW_EDGE = 1100;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const DPI_OPTIONS = [200, 300, 600] as const;
const PHYSICAL_UNITS: readonly PhysicalUnit[] = ['mm', 'cm', 'in', 'px'];
const COPIES_OPTIONS: ReadonlyArray<{ value: SheetCopiesOption; label: string }> = [
  { value: 'auto', label: 'Auto Max' },
  { value: 2, label: '2' },
  { value: 4, label: '4' },
  { value: 6, label: '6' },
  { value: 8, label: '8' },
];
const STUDIO_SWATCHES: ReadonlyArray<{ hex: string; label: string; isDark?: boolean }> = [
  { hex: '#ffffff', label: 'Pure White' },
  { hex: '#f8fafc', label: 'Soft Off-White' },
  { hex: '#dbeafe', label: 'Passport Light Blue' },
  { hex: '#2563eb', label: 'Studio Royal Blue', isDark: true },
  { hex: '#e2e8f0', label: 'Neutral Light Gray' },
];

const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|tiff?)$/i;

function isImageFile(candidate: File): boolean {
  return candidate.type.startsWith('image/') || IMAGE_EXTENSION_RE.test(candidate.name);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function getImageDimensions(img: HTMLImageElement): { width: number; height: number } {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 1,
    height: Number.isFinite(h) && h > 0 ? h : 1,
  };
}

function loadImageFromObjectUrl(
  objectUrl: string,
  errorMessage: string,
  onSettled?: () => void,
): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      onSettled?.();
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      onSettled?.();
      reject(new Error(errorMessage));
    };
    img.src = objectUrl;
  });
}

function decodeImageFile(file: File): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);
  return loadImageFromObjectUrl(objectUrl, `Could not decode "${file.name}" as an image.`);
}

function collectRemovalResultUrls(result: ImageRemovalResult): Set<string> {
  const urls = new Set<string>();
  if (result.url) {
    urls.add(result.url);
  }
  for (const preview of result.previews) {
    if (preview.originalUrl) urls.add(preview.originalUrl);
    if (preview.processedUrl) urls.add(preview.processedUrl);
  }
  return urls;
}

function revokeRemovalResultUrls(result: ImageRemovalResult): void {
  for (const url of collectRemovalResultUrls(result)) {
    URL.revokeObjectURL(url);
  }
}

function drawPassportFrameToContext(
  ctx: CanvasRenderingContext2D,
  targetWidth: number,
  targetHeight: number,
  img: HTMLImageElement,
  options: {
    panX: number;
    panY: number;
    zoom: number;
    rotateDeg: number;
    brightness: number;
    contrast: number;
    saturation: number;
    backgroundColor: string;
  },
): void {
  const bgFill =
    options.backgroundColor && options.backgroundColor !== 'transparent'
      ? options.backgroundColor
      : '#ffffff';

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.fillStyle = bgFill;
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  const { width: srcW, height: srcH } = getImageDimensions(img);
  const baseScale = Math.max(targetWidth / srcW, targetHeight / srcH);
  const zoom = Number.isFinite(options.zoom) && options.zoom > 0 ? options.zoom : 1;
  const drawW = srcW * baseScale * zoom;
  const drawH = srcH * baseScale * zoom;
  const rad = ((Number.isFinite(options.rotateDeg) ? options.rotateDeg : 0) * Math.PI) / 180;

  ctx.save();
  if (options.brightness !== 0 || options.contrast !== 0 || options.saturation !== 0) {
    const b = Math.max(0, 100 + options.brightness);
    const c = Math.max(0, 100 + options.contrast);
    const s = Math.max(0, 100 + options.saturation);
    ctx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
  }

  ctx.translate(targetWidth / 2 + options.panX, targetHeight / 2 + options.panY);
  if (rad !== 0) {
    ctx.rotate(rad);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function getDownloadBaseName(file: File): string {
  return file.name.replace(/\.[^.]+$/, '') || 'passport-photo';
}

interface ExportDownloadButtonProps {
  url: string;
  fileName: string;
  label: string;
  isNativeApp: boolean;
  onNativeDownload: (url: string, name: string) => void;
}

function ExportDownloadButton({
  url,
  fileName,
  label,
  isNativeApp,
  onNativeDownload,
}: ExportDownloadButtonProps) {
  const className =
    'btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50';

  if (isNativeApp) {
    return (
      <button
        type="button"
        onClick={() => onNativeDownload(url, fileName)}
        className={className}
      >
        <Download size={16} aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <a href={url} download={fileName} className={className}>
      <Download size={16} aria-hidden="true" />
      <span>{label}</span>
    </a>
  );
}

/**
 * Client-side Passport & ID Photo Studio supporting preset/custom print sizes,
 * interactive pan/zoom/rotation framing with biometric guides, on-device AI
 * background replacement, single-photo target-size export, and tiled print sheets.
 */
export function PassportPhotoWorkspace({
  file,
  onSelectFile,
  onResetFile,
  onBeforeProcess,
  onSuccessUsage,
  onNativeDownload,
  isNativeApp,
}: PassportPhotoWorkspaceProps) {
  const initialPreset = PASSPORT_PRESETS[0];

  const [activeTab, setActiveTab] = useState<StudioTab>('single');
  const [presetId, setPresetId] = useState<string>(initialPreset.id);
  const [dimWidth, setDimWidth] = useState<number>(initialPreset.width);
  const [dimHeight, setDimHeight] = useState<number>(initialPreset.height);
  const [dimUnit, setDimUnit] = useState<PhysicalUnit>(initialPreset.unit);
  const [dpi, setDpi] = useState<number>(300);

  const [zoom, setZoom] = useState<number>(1);
  const [panXNorm, setPanXNorm] = useState<number>(0);
  const [panYNorm, setPanYNorm] = useState<number>(0);
  const [baseRotate90, setBaseRotate90] = useState<number>(0);
  const [fineRotateDeg, setFineRotateDeg] = useState<number>(0);
  const [brightness, setBrightness] = useState<number>(0);
  const [contrast, setContrast] = useState<number>(0);
  const [saturation, setSaturation] = useState<number>(0);
  const [showGuide, setShowGuide] = useState<boolean>(true);

  const [backgroundColor, setBackgroundColor] = useState<string>('#ffffff');
  const [customColor, setCustomColor] = useState<string>('#bfdbfe');
  const [useCutout, setUseCutout] = useState<boolean>(false);

  const [singleFormat, setSingleFormat] = useState<SingleExportFormat>('jpeg');
  const [targetSizeEnabled, setTargetSizeEnabled] = useState<boolean>(false);
  const [targetKb, setTargetKb] = useState<number>(50);

  const [sheetPresetId, setSheetPresetId] = useState<string>(PRINT_SHEET_PRESETS[0].id);
  const [sheetCopies, setSheetCopies] = useState<SheetCopiesOption>('auto');
  const [sheetMarginMm, setSheetMarginMm] = useState<number>(2);
  const [sheetGapMm, setSheetGapMm] = useState<number>(2);
  const [showCutLines, setShowCutLines] = useState<boolean>(true);
  const [sheetFormat, setSheetFormat] = useState<SheetExportFormat>('pdf');

  const [decodedRecord, setDecodedRecord] = useState<DecodedFileRecord | null>(null);
  const [cutoutRecord, setCutoutRecord] = useState<DecodedFileRecord | null>(null);
  const [isDecoding, setIsDecoding] = useState<boolean>(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [isDropActive, setIsDropActive] = useState<boolean>(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const [bgProcessingFile, setBgProcessingFile] = useState<File | null>(null);
  const [bgProgress, setBgProgress] = useState<number>(0);
  const [bgError, setBgError] = useState<string | null>(null);

  const [exportingSession, setExportingSession] = useState<ExportingSession | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [singleExportRecord, setSingleExportRecord] = useState<SingleExportRecord | null>(null);
  const [sheetExportRecord, setSheetExportRecord] = useState<SheetExportRecord | null>(null);

  const mountedRef = useRef<boolean>(true);
  const latestFileRef = useRef<File | null>(file);
  const bgRequestIdRef = useRef<number>(0);
  const singleExportRequestIdRef = useRef<number>(0);
  const sheetExportRequestIdRef = useRef<number>(0);
  const singleUrlRef = useRef<string | null>(null);
  const sheetUrlRef = useRef<string | null>(null);
  const pendingCutoutUrlsRef = useRef<Set<string>>(new Set());

  const singlePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const singleStageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);

  const revokeExportUrls = () => {
    if (singleUrlRef.current) {
      URL.revokeObjectURL(singleUrlRef.current);
      singleUrlRef.current = null;
    }
    if (sheetUrlRef.current) {
      URL.revokeObjectURL(sheetUrlRef.current);
      sheetUrlRef.current = null;
    }
  };

  const revokePendingCutoutUrls = () => {
    for (const url of pendingCutoutUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    pendingCutoutUrlsRef.current.clear();
  };

  // Track unmount lifecycle and clean up any active object URLs.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      bgRequestIdRef.current += 1;
      singleExportRequestIdRef.current += 1;
      sheetExportRequestIdRef.current += 1;
      revokeExportUrls();
      revokePendingCutoutUrls();
    };
  }, []);

  // Reset per-file studio state, invalidate in-flight async work, and decode the new File.
  useEffect(() => {
    let cancelled = false;

    latestFileRef.current = file;
    bgRequestIdRef.current += 1;
    singleExportRequestIdRef.current += 1;
    sheetExportRequestIdRef.current += 1;
    revokeExportUrls();
    revokePendingCutoutUrls();

    queueMicrotask(() => {
      if (cancelled) return;
      setSingleExportRecord(null);
      setSheetExportRecord(null);
      setCutoutRecord(null);
      setUseCutout(false);
      setBgProcessingFile(null);
      setBgProgress(0);
      setBgError(null);
      setExportingSession(null);
      setExportError(null);
      setDropError(null);
      setZoom(1);
      setPanXNorm(0);
      setPanYNorm(0);
      setBaseRotate90(0);
      setFineRotateDeg(0);
      setBrightness(0);
      setContrast(0);
      setSaturation(0);

      if (!file) {
        setDecodedRecord(null);
        setIsDecoding(false);
        setDecodeError(null);
      } else {
        setIsDecoding(true);
        setDecodeError(null);
      }
    });

    if (!file) {
      return () => {
        cancelled = true;
      };
    }

    const targetFile = file;
    void decodeImageFile(targetFile)
      .then((img) => {
        if (cancelled) return;
        setDecodedRecord({ file: targetFile, img });
        setIsDecoding(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to load image preview.';
        setDecodedRecord(null);
        setDecodeError(message);
        setIsDecoding(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file]);

  const activeDecodedImg =
    file && decodedRecord && decodedRecord.file === file ? decodedRecord.img : null;
  const activeCutoutImg =
    file && cutoutRecord && cutoutRecord.file === file ? cutoutRecord.img : null;
  const activeSourceImg = useCutout && activeCutoutImg ? activeCutoutImg : activeDecodedImg;

  const rawOutputWidth = physicalToPixels(dimWidth, dimUnit, dpi);
  const rawOutputHeight = physicalToPixels(dimHeight, dimUnit, dpi);
  const hasValidDimensions =
    rawOutputWidth >= 1 &&
    rawOutputHeight >= 1 &&
    rawOutputWidth <= MAX_CANVAS_DIMENSION &&
    rawOutputHeight <= MAX_CANVAS_DIMENSION;

  const outputWidth = Math.max(1, Math.min(MAX_CANVAS_DIMENSION, rawOutputWidth || 1));
  const outputHeight = Math.max(1, Math.min(MAX_CANVAS_DIMENSION, rawOutputHeight || 1));
  const panX = Math.round(panXNorm * outputWidth);
  const panY = Math.round(panYNorm * outputHeight);
  const totalRotation = baseRotate90 + fineRotateDeg;

  const photoSettingsSignature = `${useCutout && Boolean(activeCutoutImg) ? 'cutout' : 'orig'}|${backgroundColor}|${dimWidth}|${dimHeight}|${dimUnit}|${dpi}|${zoom}|${panXNorm}|${panYNorm}|${baseRotate90}|${fineRotateDeg}|${brightness}|${contrast}|${saturation}`;
  const singleExportSignature = `${photoSettingsSignature}|${singleFormat}|${targetSizeEnabled ? targetKb : 'none'}`;
  const sheetExportSignature = `${photoSettingsSignature}|${sheetPresetId}|${sheetCopies}|${sheetMarginMm}|${sheetGapMm}|${showCutLines}|${sheetFormat}`;

  // Revoke and clear single-photo export results whenever framing, backdrop, dimensions, or single-export settings change.
  useEffect(() => {
    singleExportRequestIdRef.current += 1;
    if (singleUrlRef.current) {
      URL.revokeObjectURL(singleUrlRef.current);
      singleUrlRef.current = null;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSingleExportRecord(null);
      setExportingSession((prev) => (prev?.mode === 'single' ? null : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [singleExportSignature]);

  // Revoke and clear print-sheet export results whenever framing, backdrop, dimensions, or sheet settings change.
  useEffect(() => {
    sheetExportRequestIdRef.current += 1;
    if (sheetUrlRef.current) {
      URL.revokeObjectURL(sheetUrlRef.current);
      sheetUrlRef.current = null;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSheetExportRecord(null);
      setExportingSession((prev) => (prev?.mode === 'sheet' ? null : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [sheetExportSignature]);

  const isRemovingBg = Boolean(file && bgProcessingFile === file);
  const isExporting = Boolean(file && exportingSession && exportingSession.file === file);
  const activeSingleRecord =
    file &&
    singleExportRecord &&
    singleExportRecord.file === file &&
    singleExportRecord.signature === singleExportSignature
      ? singleExportRecord
      : null;
  const activeSheetRecord =
    file &&
    sheetExportRecord &&
    sheetExportRecord.file === file &&
    sheetExportRecord.signature === sheetExportSignature
      ? sheetExportRecord
      : null;

  const activeSheetPreset = useMemo(
    () => PRINT_SHEET_PRESETS.find((p) => p.id === sheetPresetId) ?? PRINT_SHEET_PRESETS[0],
    [sheetPresetId],
  );

  const sheetGeometry = useMemo(() => {
    const sheetWidthPx = Math.max(
      1,
      Math.min(
        MAX_CANVAS_DIMENSION,
        physicalToPixels(activeSheetPreset.width, activeSheetPreset.unit, dpi) || 1,
      ),
    );
    const sheetHeightPx = Math.max(
      1,
      Math.min(
        MAX_CANVAS_DIMENSION,
        physicalToPixels(activeSheetPreset.height, activeSheetPreset.unit, dpi) || 1,
      ),
    );
    const gapPx = Math.max(0, physicalToPixels(sheetGapMm, 'mm', dpi));
    const marginPx = Math.max(0, physicalToPixels(sheetMarginMm, 'mm', dpi));

    const maxCapacity = computePrintSheetLayout(
      outputWidth,
      outputHeight,
      sheetWidthPx,
      sheetHeightPx,
      gapPx,
      marginPx,
    ).length;

    const placements = computePrintSheetLayout(
      outputWidth,
      outputHeight,
      sheetWidthPx,
      sheetHeightPx,
      gapPx,
      marginPx,
      sheetCopies === 'auto' ? undefined : sheetCopies,
    );

    return {
      sheetWidthPx,
      sheetHeightPx,
      gapPx,
      marginPx,
      maxCapacity,
      placements,
    };
  }, [activeSheetPreset, dpi, outputWidth, outputHeight, sheetGapMm, sheetMarginMm, sheetCopies]);

  // Attach non-passive wheel listener to zoom smoothly without scrolling the page.
  useEffect(() => {
    const stageEl = singleStageRef.current;
    if (!stageEl || activeTab !== 'single' || !activeSourceImg) {
      return;
    }

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const step = event.deltaY < 0 ? 0.06 : -0.06;
      setZoom((prev) => Number(clampNumber(prev + step, MIN_ZOOM, MAX_ZOOM).toFixed(2)));
    };

    stageEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      stageEl.removeEventListener('wheel', handleWheel);
    };
  }, [activeTab, activeSourceImg]);

  // Render live single passport frame preview.
  useEffect(() => {
    if (activeTab !== 'single') return;
    const canvas = singlePreviewCanvasRef.current;
    if (!canvas) return;

    if (!activeSourceImg) {
      canvas.width = 1;
      canvas.height = 1;
      canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
      return;
    }

    const previewScale = Math.min(1, MAX_SINGLE_PREVIEW_EDGE / Math.max(outputWidth, outputHeight));
    const drawW = Math.max(1, Math.round(outputWidth * previewScale));
    const drawH = Math.max(1, Math.round(outputHeight * previewScale));

    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawPassportFrameToContext(ctx, drawW, drawH, activeSourceImg, {
      panX: panXNorm * drawW,
      panY: panYNorm * drawH,
      zoom,
      rotateDeg: totalRotation,
      brightness,
      contrast,
      saturation,
      backgroundColor,
    });
  }, [
    activeTab,
    activeSourceImg,
    outputWidth,
    outputHeight,
    panXNorm,
    panYNorm,
    zoom,
    totalRotation,
    brightness,
    contrast,
    saturation,
    backgroundColor,
  ]);

  // Render live print-sheet preview when the Print Sheet tab is active.
  useEffect(() => {
    if (activeTab !== 'sheet') return;
    const canvas = sheetPreviewCanvasRef.current;
    if (!canvas) return;

    const { sheetWidthPx, sheetHeightPx, placements } = sheetGeometry;
    const previewScale = Math.min(
      1,
      MAX_SHEET_PREVIEW_EDGE / Math.max(sheetWidthPx, sheetHeightPx),
    );
    const drawSheetW = Math.max(1, Math.round(sheetWidthPx * previewScale));
    const drawSheetH = Math.max(1, Math.round(sheetHeightPx * previewScale));

    canvas.width = drawSheetW;
    canvas.height = drawSheetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, drawSheetW, drawSheetH);

    if (!activeSourceImg || placements.length === 0) {
      return;
    }

    const tileW = Math.max(1, Math.round(outputWidth * previewScale));
    const tileH = Math.max(1, Math.round(outputHeight * previewScale));
    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = tileW;
    tileCanvas.height = tileH;
    const tileCtx = tileCanvas.getContext('2d');
    if (!tileCtx) return;

    drawPassportFrameToContext(tileCtx, tileW, tileH, activeSourceImg, {
      panX: panXNorm * tileW,
      panY: panYNorm * tileH,
      zoom,
      rotateDeg: totalRotation,
      brightness,
      contrast,
      saturation,
      backgroundColor,
    });

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (const placement of placements) {
      const dx = placement.x * previewScale;
      const dy = placement.y * previewScale;
      const dw = placement.width * previewScale;
      const dh = placement.height * previewScale;

      ctx.drawImage(tileCanvas, dx, dy, dw, dh);

      if (showCutLines) {
        ctx.save();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(dx - 0.5, dy - 0.5, dw + 1, dh + 1);
        ctx.restore();
      }
    }
  }, [
    activeTab,
    activeSourceImg,
    sheetGeometry,
    outputWidth,
    outputHeight,
    panXNorm,
    panYNorm,
    zoom,
    totalRotation,
    brightness,
    contrast,
    saturation,
    backgroundColor,
    showCutLines,
  ]);

  const handleSelectedCandidate = (candidate: File | undefined) => {
    if (!candidate) return;
    if (!isImageFile(candidate)) {
      setDropError('Please choose a valid image file (PNG, JPG, WebP).');
      return;
    }
    setDropError(null);
    onSelectFile(candidate);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleSelectedCandidate(event.target.files?.[0]);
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
    handleSelectedCandidate(event.dataTransfer.files?.[0]);
  };

  const handlePresetChange = (nextPresetId: string) => {
    setPresetId(nextPresetId);
    const match = PASSPORT_PRESETS.find((p) => p.id === nextPresetId);
    if (match) {
      setDimWidth(match.width);
      setDimHeight(match.height);
      setDimUnit(match.unit);
    }
  };

  const handleCustomDimensionChange = (
    dimension: 'width' | 'height',
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const parsed = Number(event.target.value);
    const safeValue = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    setPresetId('custom');
    if (dimension === 'width') {
      setDimWidth(safeValue);
    } else {
      setDimHeight(safeValue);
    }
  };

  const handleUnitChange = (nextUnit: PhysicalUnit) => {
    setPresetId('custom');
    setDimUnit(nextUnit);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!activeSourceImg || activeTab !== 'single') return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragSessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPanXNorm: panXNorm,
      startPanYNorm: panYNorm,
      stageWidth: rect.width,
      stageHeight: rect.height,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;

    const deltaXNorm = (event.clientX - session.startX) / session.stageWidth;
    const deltaYNorm = (event.clientY - session.startY) / session.stageHeight;
    setPanXNorm(clampNumber(session.startPanXNorm + deltaXNorm, -1.5, 1.5));
    setPanYNorm(clampNumber(session.startPanYNorm + deltaYNorm, -1.5, 1.5));
  };

  const handlePointerUpOrCancel = (event: PointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragSessionRef.current = null;
  };

  const handleTabChange = (nextTab: StudioTab) => {
    setActiveTab(nextTab);
    setExportError(null);
  };

  const handleResetAdjustments = () => {
    setZoom(1);
    setPanXNorm(0);
    setPanYNorm(0);
    setBaseRotate90(0);
    setFineRotateDeg(0);
    setBrightness(0);
    setContrast(0);
    setSaturation(0);
  };

  const handleRemoveBackground = async () => {
    const targetFile = file;
    if (!targetFile || isRemovingBg) return;

    const requestId = ++bgRequestIdRef.current;
    setBgProcessingFile(targetFile);
    setBgProgress(0);
    setBgError(null);

    try {
      const result = await removeBackground([targetFile], (nextProgress) => {
        if (
          mountedRef.current &&
          latestFileRef.current === targetFile &&
          bgRequestIdRef.current === requestId
        ) {
          setBgProgress(nextProgress);
        }
      });

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        bgRequestIdRef.current !== requestId
      ) {
        revokeRemovalResultUrls(result);
        return;
      }

      const processedUrl = result.previews[0]?.processedUrl || result.url;
      const allUrls = collectRemovalResultUrls(result);
      for (const url of allUrls) {
        if (url !== processedUrl) {
          URL.revokeObjectURL(url);
        }
      }

      if (!processedUrl) {
        throw new Error('Background removal did not produce a cutout image.');
      }

      pendingCutoutUrlsRef.current.add(processedUrl);
      const cutoutImg = await loadImageFromObjectUrl(
        processedUrl,
        'Failed to decode background-removed cutout image.',
        () => {
          pendingCutoutUrlsRef.current.delete(processedUrl);
        },
      );

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        bgRequestIdRef.current !== requestId
      ) {
        return;
      }

      setCutoutRecord({ file: targetFile, img: cutoutImg });
      setUseCutout(true);
      setBgProgress(100);
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        bgRequestIdRef.current !== requestId
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Failed to remove background on this device.';
      setBgError(message);
    } finally {
      if (
        mountedRef.current &&
        latestFileRef.current === targetFile &&
        bgRequestIdRef.current === requestId
      ) {
        setBgProcessingFile(null);
      }
    }
  };

  const handleExportSingle = async () => {
    const targetFile = file;
    const sourceImg = activeSourceImg;
    if (!targetFile || !sourceImg || isExporting || !hasValidDimensions) return;

    if (targetSizeEnabled && targetKb < 5) {
      setExportError('Target size must be at least 5 KB.');
      return;
    }

    if (!onBeforeProcess()) {
      return;
    }

    const exportSignature = singleExportSignature;
    const targetKbSnapshot = targetSizeEnabled ? targetKb : null;
    const requestId = ++singleExportRequestIdRef.current;
    setExportingSession({ file: targetFile, mode: 'single' });
    setExportError(null);

    try {
      const photoCanvas = await renderPassportPhotoCanvas(sourceImg, {
        outputWidth,
        outputHeight,
        panX,
        panY,
        zoom,
        rotateDeg: totalRotation,
        brightness,
        contrast,
        saturation,
        backgroundColor,
      });

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        singleExportRequestIdRef.current !== requestId
      ) {
        return;
      }

      const targetBytes =
        targetKbSnapshot !== null && Number.isFinite(targetKbSnapshot) && targetKbSnapshot > 0
          ? Math.round(targetKbSnapshot * 1024)
          : null;

      const result = await exportPassportSingle(photoCanvas, dpi, singleFormat, targetBytes);

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        singleExportRequestIdRef.current !== requestId
      ) {
        URL.revokeObjectURL(result.url);
        return;
      }

      if (singleUrlRef.current) {
        URL.revokeObjectURL(singleUrlRef.current);
      }
      singleUrlRef.current = result.url;
      setSingleExportRecord({
        file: targetFile,
        fileName: `${getDownloadBaseName(targetFile)}_passport.${result.extension}`,
        targetKb: targetKbSnapshot,
        signature: exportSignature,
        result,
      });
      onSuccessUsage();
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        singleExportRequestIdRef.current !== requestId
      ) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to export passport photo.';
      setExportError(message);
    } finally {
      if (
        mountedRef.current &&
        latestFileRef.current === targetFile &&
        singleExportRequestIdRef.current === requestId
      ) {
        setExportingSession((prev) => (prev?.mode === 'single' ? null : prev));
      }
    }
  };

  const handleExportSheet = async () => {
    const targetFile = file;
    const sourceImg = activeSourceImg;
    if (
      !targetFile ||
      !sourceImg ||
      isExporting ||
      !hasValidDimensions ||
      sheetGeometry.placements.length === 0
    ) {
      return;
    }

    if (!onBeforeProcess()) {
      return;
    }

    const exportSignature = sheetExportSignature;
    const sheetPresetIdSnapshot = activeSheetPreset.id;
    const requestId = ++sheetExportRequestIdRef.current;
    setExportingSession({ file: targetFile, mode: 'sheet' });
    setExportError(null);

    try {
      const photoCanvas = await renderPassportPhotoCanvas(sourceImg, {
        outputWidth,
        outputHeight,
        panX,
        panY,
        zoom,
        rotateDeg: totalRotation,
        brightness,
        contrast,
        saturation,
        backgroundColor,
      });

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        sheetExportRequestIdRef.current !== requestId
      ) {
        return;
      }

      const result = await exportPassportSheet(
        photoCanvas,
        sheetGeometry.sheetWidthPx,
        sheetGeometry.sheetHeightPx,
        sheetGeometry.gapPx,
        sheetGeometry.marginPx,
        dpi,
        sheetFormat,
        showCutLines,
        sheetCopies === 'auto' ? undefined : sheetCopies,
      );

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        sheetExportRequestIdRef.current !== requestId
      ) {
        URL.revokeObjectURL(result.url);
        return;
      }

      if (sheetUrlRef.current) {
        URL.revokeObjectURL(sheetUrlRef.current);
      }
      sheetUrlRef.current = result.url;
      setSheetExportRecord({
        file: targetFile,
        fileName: `${getDownloadBaseName(targetFile)}_sheet_${sheetPresetIdSnapshot}.${result.extension}`,
        signature: exportSignature,
        result,
      });
      onSuccessUsage();
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        sheetExportRequestIdRef.current !== requestId
      ) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to generate print sheet.';
      setExportError(message);
    } finally {
      if (
        mountedRef.current &&
        latestFileRef.current === targetFile &&
        sheetExportRequestIdRef.current === requestId
      ) {
        setExportingSession((prev) => (prev?.mode === 'sheet' ? null : prev));
      }
    }
  };

  const hasValidTargetSize = !targetSizeEnabled || targetKb >= 5;
  const sourceDimensions = activeDecodedImg ? getImageDimensions(activeDecodedImg) : null;
  const isCustomSwatchSelected = !STUDIO_SWATCHES.some(
    (s) => s.hex.toLowerCase() === backgroundColor.toLowerCase(),
  );

  const guideSvgGeometry = useMemo(() => {
    const cx = outputWidth / 2;
    const cy = outputHeight * 0.45;
    const rx = Math.min(outputWidth * 0.27, outputHeight * 0.24);
    const ry = outputHeight * 0.3;
    const eyeY = outputHeight * 0.42;
    const crownY = cy - ry;
    const chinY = cy + ry;
    return { cx, cy, rx, ry, eyeY, crownY, chinY };
  }, [outputWidth, outputHeight]);

  if (!file) {
    return (
      <div className="space-y-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileInputChange}
          className="hidden"
          aria-label="Select portrait photo"
        />

        <div
          onDragOver={handleDropZoneDragOver}
          onDragLeave={handleDropZoneDragLeave}
          onDrop={handleDropZoneDrop}
          className={`card flex flex-col items-center justify-center gap-4 border-2 border-dashed py-14 text-center transition-colors ${
            isDropActive
              ? 'border-primary bg-primary/5 dark:border-primary dark:bg-primary/10'
              : 'border-slate-300 dark:border-slate-700'
          }`}
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Camera size={28} aria-hidden="true" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Upload a portrait photo
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Create official passport, visa, PAN, and ID photos with on-device AI background
              replacement, biometric framing guides, and printable multi-copy sheets.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn btn-primary gap-2"
          >
            <ImagePlus size={18} aria-hidden="true" />
            <span>Select Portrait Photo</span>
          </button>
        </div>

        {dropError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
            <span>{dropError}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Replace portrait photo"
      />

      {/* Active Photo Bar */}
      <div
        onDragOver={handleDropZoneDragOver}
        onDragLeave={handleDropZoneDragLeave}
        onDrop={handleDropZoneDrop}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors ${
          isDropActive
            ? 'border-primary bg-primary/5 dark:border-primary dark:bg-primary/10'
            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <FileImage size={19} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {file.name}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatBytes(file.size)}
              {sourceDimensions ? ` · ${sourceDimensions.width} × ${sourceDimensions.height} px` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn btn-secondary gap-1.5 px-3.5 py-2 text-xs"
          >
            <ImagePlus size={14} aria-hidden="true" />
            <span>Change Photo</span>
          </button>
          <button
            type="button"
            onClick={onResetFile}
            className="btn btn-secondary gap-1.5 px-3 py-2 text-xs text-red-600 hover:border-red-200 hover:bg-red-50 dark:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/30"
            aria-label="Clear photo"
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {dropError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
          <span>{dropError}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start">
        {/* Left column: Interactive Preview & AI Background Studio */}
        <div className="space-y-6">
          <div className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Preview mode"
                className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'single'}
                  onClick={() => handleTabChange('single')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    activeTab === 'single'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>Single Photo</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sheet'}
                  onClick={() => handleTabChange('sheet')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    activeTab === 'sheet'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Grid2x2 size={14} aria-hidden="true" />
                  <span>Print Sheet</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isDecoding && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    Decoding...
                  </span>
                )}

                {activeTab === 'single' ? (
                  <>
                    <button
                      type="button"
                      aria-pressed={showGuide}
                      onClick={() => setShowGuide((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-all ${
                        showGuide
                          ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {showGuide ? (
                        <Eye size={13} aria-hidden="true" />
                      ) : (
                        <EyeOff size={13} aria-hidden="true" />
                      )}
                      <span>Alignment Guide</span>
                    </button>

                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {outputWidth} × {outputHeight} px · {dpi} DPI
                    </span>
                  </>
                ) : (
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {sheetGeometry.placements.length}{' '}
                    {sheetGeometry.placements.length === 1 ? 'copy' : 'copies'} ·{' '}
                    {sheetGeometry.sheetWidthPx} × {sheetGeometry.sheetHeightPx} px
                  </span>
                )}
              </div>
            </div>

            {decodeError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
                <span>{decodeError}</span>
              </div>
            )}

            {activeTab === 'single' ? (
              <div className="space-y-3">
                <div
                  ref={singleStageRef}
                  className="flex min-h-[340px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100/80 p-5 dark:border-slate-800 dark:bg-slate-950"
                >
                  <div
                    role="application"
                    aria-label="Interactive passport photo framing canvas. Drag to pan, scroll to zoom."
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUpOrCancel}
                    onPointerCancel={handlePointerUpOrCancel}
                    style={{
                      aspectRatio: `${outputWidth} / ${outputHeight}`,
                    }}
                    className="relative flex max-h-[430px] w-full max-w-[360px] touch-none select-none items-center justify-center overflow-hidden rounded-lg border-2 border-slate-300 bg-white shadow-md cursor-grab active:cursor-grabbing dark:border-slate-700"
                  >
                    <canvas
                      ref={singlePreviewCanvasRef}
                      aria-label="Passport photo live preview"
                      className="h-full w-full block object-contain"
                    />

                    {showGuide && activeSourceImg && (
                      <svg
                        viewBox={`0 0 ${outputWidth} ${outputHeight}`}
                        preserveAspectRatio="none"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full"
                      >
                        <ellipse
                          cx={guideSvgGeometry.cx}
                          cy={guideSvgGeometry.cy}
                          rx={guideSvgGeometry.rx}
                          ry={guideSvgGeometry.ry}
                          fill="none"
                          stroke="#2563eb"
                          strokeOpacity={0.78}
                          strokeWidth={Math.max(1.5, outputWidth * 0.004)}
                          strokeDasharray={`${outputWidth * 0.02} ${outputWidth * 0.015}`}
                        />
                        <line
                          x1={outputWidth * 0.1}
                          y1={guideSvgGeometry.eyeY}
                          x2={outputWidth * 0.9}
                          y2={guideSvgGeometry.eyeY}
                          stroke="#0284c7"
                          strokeOpacity={0.8}
                          strokeWidth={Math.max(1.2, outputWidth * 0.0032)}
                          strokeDasharray={`${outputWidth * 0.018} ${outputWidth * 0.012}`}
                        />
                        <line
                          x1={outputWidth * 0.25}
                          y1={guideSvgGeometry.crownY}
                          x2={outputWidth * 0.75}
                          y2={guideSvgGeometry.crownY}
                          stroke="#64748b"
                          strokeOpacity={0.65}
                          strokeWidth={Math.max(1, outputWidth * 0.0025)}
                          strokeDasharray={`${outputWidth * 0.012} ${outputWidth * 0.012}`}
                        />
                        <line
                          x1={outputWidth * 0.25}
                          y1={guideSvgGeometry.chinY}
                          x2={outputWidth * 0.75}
                          y2={guideSvgGeometry.chinY}
                          stroke="#64748b"
                          strokeOpacity={0.65}
                          strokeWidth={Math.max(1, outputWidth * 0.0025)}
                          strokeDasharray={`${outputWidth * 0.012} ${outputWidth * 0.012}`}
                        />
                      </svg>
                    )}

                    {showGuide && activeSourceImg && (
                      <span className="pointer-events-none absolute left-2 top-[39%] rounded bg-sky-600/85 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm">
                        Eye Line
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>Drag inside frame to pan · Scroll wheel to zoom</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setZoom((prev) => Number(clampNumber(prev - 0.1, MIN_ZOOM, MAX_ZOOM).toFixed(2)))
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold text-slate-700 hover:border-primary/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      aria-label="Zoom out"
                    >
                      −
                    </button>
                    <span className="min-w-[46px] text-center font-bold tabular-nums text-slate-700 dark:text-slate-200">
                      {zoom.toFixed(2)}×
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setZoom((prev) => Number(clampNumber(prev + 0.1, MIN_ZOOM, MAX_ZOOM).toFixed(2)))
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold text-slate-700 hover:border-primary/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      aria-label="Zoom in"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPanXNorm(0);
                        setPanYNorm(0);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-primary/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Maximize2 size={12} aria-hidden="true" />
                      <span>Center</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex min-h-[340px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100/80 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <canvas
                    ref={sheetPreviewCanvasRef}
                    aria-label="Print sheet live preview"
                    className="max-h-[430px] max-w-full rounded border border-slate-300 bg-white shadow-md dark:border-slate-700"
                  />
                </div>

                {sheetGeometry.placements.length === 0 ? (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
                  >
                    <AlertCircle size={15} aria-hidden="true" className="shrink-0" />
                    <span>
                      The passport photo dimensions and margins exceed the selected{' '}
                      {activeSheetPreset.label} paper size. Choose a larger sheet or reduce margins.
                    </span>
                  </div>
                ) : (
                  <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                    {activeSheetPreset.label} · Margin {sheetMarginMm} mm · Gap {sheetGapMm} mm ·{' '}
                    {showCutLines ? 'Cut lines enabled' : 'No cut lines'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* AI Background Replacement & Studio Swatches */}
          <div className="card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wand2 size={16} className="text-primary" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  AI Background Replacement
                </h3>
              </div>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                100% On-Device
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {!activeCutoutImg ? (
                <button
                  type="button"
                  disabled={isRemovingBg || !activeDecodedImg}
                  onClick={() => void handleRemoveBackground()}
                  className="btn btn-primary gap-2"
                >
                  {isRemovingBg ? (
                    <>
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      <span>Removing Background...</span>
                    </>
                  ) : (
                    <>
                      <Scissors size={16} aria-hidden="true" />
                      <span>Remove & Replace Background</span>
                    </>
                  )}
                </button>
              ) : (
                <>
                  {useCutout ? (
                    <button
                      type="button"
                      onClick={() => setUseCutout(false)}
                      className="btn btn-secondary gap-2"
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      <span>Restore Original Photo</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setUseCutout(true)}
                      className="btn btn-primary gap-2"
                    >
                      <Sparkles size={15} aria-hidden="true" />
                      <span>Use Cutout Background</span>
                    </button>
                  )}

                  <span
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                      useCutout
                        ? 'bg-primary/10 text-primary'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {useCutout ? 'AI Cutout Active' : 'Original Photo Active'}
                  </span>
                </>
              )}
            </div>

            {isRemovingBg && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <span>Running local segmentation model...</span>
                  <span className="tabular-nums">{bgProgress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-200"
                    style={{ width: `${clampNumber(bgProgress, 0, 100)}%` }}
                  />
                </div>
              </div>
            )}

            {bgError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{bgError}</span>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Studio Backdrop Color
                </span>
                <span className="font-mono text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                  {backgroundColor}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {STUDIO_SWATCHES.map((swatch) => {
                  const selected = backgroundColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.label}
                      aria-label={`${swatch.label} (${swatch.hex})`}
                      aria-pressed={selected}
                      onClick={() => setBackgroundColor(swatch.hex)}
                      style={{ backgroundColor: swatch.hex }}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all ${
                        selected
                          ? 'border-primary ring-2 ring-primary ring-offset-2 dark:ring-offset-slate-900'
                          : 'border-slate-300 hover:scale-105 dark:border-slate-700'
                      }`}
                    >
                      {selected && (
                        <Check
                          size={16}
                          aria-hidden="true"
                          className={swatch.isDark ? 'text-white' : 'text-slate-900'}
                        />
                      )}
                    </button>
                  );
                })}

                <label
                  title="Custom studio background color"
                  className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-all ${
                    isCustomSwatchSelected
                      ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20 dark:bg-primary/15'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  <input
                    type="color"
                    aria-label="Custom background color"
                    value={isCustomSwatchSelected ? backgroundColor : customColor}
                    onChange={(event) => {
                      const nextHex = event.target.value;
                      setCustomColor(nextHex);
                      setBackgroundColor(nextHex);
                    }}
                    className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <span>Custom</span>
                  {isCustomSwatchSelected && <Check size={13} aria-hidden="true" />}
                </label>
              </div>

              {!useCutout && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tip: Click <strong>Remove &amp; Replace Background</strong> above to isolate the
                  subject over your chosen backdrop color.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Right column: Dimensions, Adjustments, and Export */}
        <aside className="card space-y-5">
          {/* Dimensions & DPI */}
          <div className="space-y-3">
            <label
              htmlFor="passport-preset-select"
              className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400"
            >
              Passport Size Preset
            </label>
            <select
              id="passport-preset-select"
              value={presetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="input-control font-semibold"
            >
              {PASSPORT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
              <option value="custom">Custom Dimensions</option>
            </select>

            <div className="grid grid-cols-[1fr_1fr_80px] gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="passport-width-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Width
                </label>
                <input
                  id="passport-width-input"
                  type="number"
                  min={dimUnit === 'px' ? 1 : 0.1}
                  step={dimUnit === 'px' ? 1 : 0.1}
                  value={dimWidth || ''}
                  onChange={(e) => handleCustomDimensionChange('width', e)}
                  className="input-control px-3 py-2 text-xs font-bold tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="passport-height-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Height
                </label>
                <input
                  id="passport-height-input"
                  type="number"
                  min={dimUnit === 'px' ? 1 : 0.1}
                  step={dimUnit === 'px' ? 1 : 0.1}
                  value={dimHeight || ''}
                  onChange={(e) => handleCustomDimensionChange('height', e)}
                  className="input-control px-3 py-2 text-xs font-bold tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="passport-unit-select"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  Unit
                </label>
                <select
                  id="passport-unit-select"
                  value={dimUnit}
                  onChange={(e) => handleUnitChange(e.target.value as PhysicalUnit)}
                  className="input-control px-2 py-2 text-xs font-bold"
                >
                  {PHYSICAL_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Print Resolution (DPI)
                </span>
                <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                  {rawOutputWidth} × {rawOutputHeight} px
                </span>
              </div>
              <div
                role="group"
                aria-label="Print DPI"
                className="grid grid-cols-3 gap-1.5"
              >
                {DPI_OPTIONS.map((candidateDpi) => (
                  <button
                    key={candidateDpi}
                    type="button"
                    aria-pressed={dpi === candidateDpi}
                    onClick={() => setDpi(candidateDpi)}
                    className={`rounded-xl border py-1.5 text-xs font-bold transition-all ${
                      dpi === candidateDpi
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {candidateDpi} DPI
                  </button>
                ))}
              </div>
            </div>

            {!hasValidDimensions && (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400"
              >
                <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  Output dimensions must be between 1 and {MAX_CANVAS_DIMENSION} px.
                </span>
              </p>
            )}
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Framing & Tone Adjustments */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Adjustments
              </span>
              <button
                type="button"
                onClick={handleResetAdjustments}
                className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="passport-zoom-slider"
                  className="font-semibold text-slate-700 dark:text-slate-200"
                >
                  Zoom
                </label>
                <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                  {zoom.toFixed(2)}×
                </span>
              </div>
              <input
                id="passport-zoom-slider"
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="passport-rotate-slider"
                  className="font-semibold text-slate-700 dark:text-slate-200"
                >
                  Rotation
                </label>
                <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                  {totalRotation.toFixed(1)}°
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="passport-rotate-slider"
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={fineRotateDeg}
                  onChange={(e) => setFineRotateDeg(Number(e.target.value))}
                  className="flex-1 accent-primary"
                />
                <button
                  type="button"
                  onClick={() => setBaseRotate90((prev) => (prev + 90) % 360)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:border-primary/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  title="Rotate 90° clockwise"
                >
                  <RotateCw size={13} aria-hidden="true" />
                  <span>90°</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {(
                [
                  {
                    id: 'passport-brightness-slider',
                    label: 'Brightness',
                    min: -50,
                    max: 50,
                    value: brightness,
                    onChange: setBrightness,
                  },
                  {
                    id: 'passport-contrast-slider',
                    label: 'Contrast',
                    min: -50,
                    max: 50,
                    value: contrast,
                    onChange: setContrast,
                  },
                  {
                    id: 'passport-saturation-slider',
                    label: 'Saturation',
                    min: -100,
                    max: 100,
                    value: saturation,
                    onChange: setSaturation,
                  },
                ] as const
              ).map((slider) => (
                <div key={slider.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor={slider.id}
                      className="font-semibold text-slate-700 dark:text-slate-200"
                    >
                      {slider.label}
                    </label>
                    <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                      {slider.value > 0 ? `+${slider.value}` : slider.value}
                    </span>
                  </div>
                  <input
                    id={slider.id}
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={1}
                    value={slider.value}
                    onChange={(e) => slider.onChange(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
              ))}
            </div>
          </div>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Export Mode Switcher */}
          <div className="space-y-4">
            <div
              role="tablist"
              aria-label="Export options"
              className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'single'}
                onClick={() => handleTabChange('single')}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition-all ${
                  activeTab === 'single'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Single Photo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'sheet'}
                onClick={() => handleTabChange('sheet')}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition-all ${
                  activeTab === 'sheet'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Print Sheet
              </button>
            </div>

            {activeTab === 'single' ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                    Output Format
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { value: 'jpeg', label: 'JPG' },
                        { value: 'png', label: 'PNG' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={singleFormat === opt.value}
                        onClick={() => setSingleFormat(opt.value)}
                        className={`rounded-xl border py-2 text-xs font-bold transition-all ${
                          singleFormat === opt.value
                            ? 'border-primary bg-primary text-white shadow-sm'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <TargetSizeControl
                  enabled={targetSizeEnabled}
                  onToggleEnabled={setTargetSizeEnabled}
                  targetKb={targetKb}
                  onChangeTargetKb={setTargetKb}
                  presetLabel="Standard Quality"
                />

                {exportError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    <span>{exportError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    isExporting ||
                    !activeSourceImg ||
                    !hasValidDimensions ||
                    !hasValidTargetSize
                  }
                  onClick={() => void handleExportSingle()}
                  className="btn btn-primary w-full gap-2"
                >
                  {isExporting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      <span>Preparing Passport Photo...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} aria-hidden="true" />
                      <span>Export Single Photo</span>
                    </>
                  )}
                </button>

                {activeSingleRecord && (
                  <div className="space-y-3">
                    <ExportDownloadButton
                      url={activeSingleRecord.result.url}
                      fileName={activeSingleRecord.fileName}
                      label={`Download ${activeSingleRecord.result.extension.toUpperCase()}`}
                      isNativeApp={isNativeApp}
                      onNativeDownload={onNativeDownload}
                    />

                    <CompressionStatsBanner
                      originalBytes={activeSingleRecord.result.originalBytes}
                      outputBytes={activeSingleRecord.result.outputBytes}
                      targetReached={activeSingleRecord.result.targetReached}
                      targetKb={activeSingleRecord.targetKb}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="sheet-preset-select"
                    className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400"
                  >
                    Paper Preset
                  </label>
                  <select
                    id="sheet-preset-select"
                    value={sheetPresetId}
                    onChange={(e) => setSheetPresetId(e.target.value)}
                    className="input-control font-semibold"
                  >
                    {PRINT_SHEET_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                      Copies
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Sheet max: {sheetGeometry.maxCapacity}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {COPIES_OPTIONS.map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        aria-pressed={sheetCopies === opt.value}
                        onClick={() => setSheetCopies(opt.value)}
                        className={`rounded-xl border py-1.5 text-xs font-bold transition-all ${
                          sheetCopies === opt.value
                            ? 'border-primary bg-primary text-white shadow-sm'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="sheet-margin-input"
                        className="font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Margin (mm)
                      </label>
                      <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                        {sheetMarginMm}
                      </span>
                    </div>
                    <input
                      id="sheet-margin-input"
                      type="range"
                      min={0}
                      max={25}
                      step={0.5}
                      value={sheetMarginMm}
                      onChange={(e) => setSheetMarginMm(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="sheet-gap-input"
                        className="font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Gap (mm)
                      </label>
                      <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                        {sheetGapMm}
                      </span>
                    </div>
                    <input
                      id="sheet-gap-input"
                      type="range"
                      min={0}
                      max={20}
                      step={0.5}
                      value={sheetGapMm}
                      onChange={(e) => setSheetGapMm(Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-bold text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={showCutLines}
                    onChange={(e) => setShowCutLines(e.target.checked)}
                    className="h-4 w-4 rounded accent-primary"
                  />
                  <span>Show Cut Lines</span>
                </label>

                <div className="space-y-2">
                  <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                    Sheet Format
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { value: 'png', label: 'PNG' },
                        { value: 'jpeg', label: 'JPG' },
                        { value: 'pdf', label: 'PDF' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={sheetFormat === opt.value}
                        onClick={() => setSheetFormat(opt.value)}
                        className={`rounded-xl border py-2 text-xs font-bold transition-all ${
                          sheetFormat === opt.value
                            ? 'border-primary bg-primary text-white shadow-sm'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {exportError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    <span>{exportError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    isExporting ||
                    !activeSourceImg ||
                    !hasValidDimensions ||
                    sheetGeometry.placements.length === 0
                  }
                  onClick={() => void handleExportSheet()}
                  className="btn btn-primary w-full gap-2"
                >
                  {isExporting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                      <span>Generating Print Sheet...</span>
                    </>
                  ) : (
                    <>
                      <Grid2x2 size={16} aria-hidden="true" />
                      <span>Export Print Sheet</span>
                    </>
                  )}
                </button>

                {activeSheetRecord && (
                  <div className="space-y-2.5">
                    <ExportDownloadButton
                      url={activeSheetRecord.result.url}
                      fileName={activeSheetRecord.fileName}
                      label={`Download ${activeSheetRecord.result.extension.toUpperCase()} Sheet`}
                      isNativeApp={isNativeApp}
                      onNativeDownload={onNativeDownload}
                    />

                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200">
                      <span>
                        {activeSheetRecord.result.copies}{' '}
                        {activeSheetRecord.result.copies === 1 ? 'photo' : 'photos'} tiled
                      </span>
                      <span className="font-bold tabular-nums">
                        {formatBytes(activeSheetRecord.result.outputBytes)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
