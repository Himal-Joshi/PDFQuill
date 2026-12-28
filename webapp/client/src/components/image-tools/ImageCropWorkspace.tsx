import {
  useEffect,
  useId,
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
  Circle,
  Crop,
  Download,
  FileImage,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  Loader2,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react';
import { formatBytes, MAX_CANVAS_DIMENSION } from '../../lib/imageToolsMath.ts';
import {
  cropAndTransformImage,
  type ImageOutputFormat,
} from '../../lib/imageProcessing.ts';

export interface ImageCropWorkspaceProps {
  file: File | null;
  onSelectFile: (file: File) => void;
  onResetFile: () => void;
  onBeforeProcess: () => boolean;
  onSuccessUsage: () => void;
  onNativeDownload: (url: string, name: string) => void;
  isNativeApp: boolean;
}

type AspectPresetId = 'free' | '1:1' | '4:5' | '3:4' | '16:9' | '3:2';
type CropShape = 'rect' | 'rounded' | 'circle';
type BackgroundMode = 'transparent' | 'white' | 'custom';
type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type DragMode = 'move' | HandleId;

interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DecodedFileRecord {
  file: File;
  img: HTMLImageElement;
}

interface ExportRecord {
  file: File;
  fileName: string;
  signature: string;
  url: string;
  extension: string;
  width: number;
  height: number;
  bytes: number;
}

interface DragSession {
  pointerId: number;
  mode: DragMode;
  startClientX: number;
  startClientY: number;
  startCrop: CropRect;
  stageWidth: number;
  stageHeight: number;
  transW: number;
  transH: number;
  aspectRatio: number | null;
}

const MAX_PREVIEW_EDGE = 1200;
const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|tiff?)$/i;

const ASPECT_PRESETS: ReadonlyArray<{
  id: AspectPresetId;
  label: string;
  ratio: number | null;
}> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
];

const SHAPE_OPTIONS: ReadonlyArray<{
  id: CropShape;
  label: string;
}> = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'circle', label: 'Circle / Oval' },
];

const FORMAT_OPTIONS: ReadonlyArray<{
  value: ImageOutputFormat;
  label: string;
}> = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];

const HANDLE_SPECS: ReadonlyArray<{
  id: HandleId;
  label: string;
  styleClass: string;
  cursorClass: string;
}> = [
  {
    id: 'nw',
    label: 'Resize top-left corner',
    styleClass: 'left-0 top-0 -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-nwse-resize',
  },
  {
    id: 'n',
    label: 'Resize top edge',
    styleClass: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-ns-resize',
  },
  {
    id: 'ne',
    label: 'Resize top-right corner',
    styleClass: 'left-full top-0 -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-nesw-resize',
  },
  {
    id: 'e',
    label: 'Resize right edge',
    styleClass: 'left-full top-1/2 -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-ew-resize',
  },
  {
    id: 'se',
    label: 'Resize bottom-right corner',
    styleClass: 'left-full top-full -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-nwse-resize',
  },
  {
    id: 's',
    label: 'Resize bottom edge',
    styleClass: 'left-1/2 top-full -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-ns-resize',
  },
  {
    id: 'sw',
    label: 'Resize bottom-left corner',
    styleClass: 'left-0 top-full -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-nesw-resize',
  },
  {
    id: 'w',
    label: 'Resize left edge',
    styleClass: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2',
    cursorClass: 'cursor-ew-resize',
  },
];

function isImageFile(candidate: File): boolean {
  return candidate.type.startsWith('image/') || IMAGE_EXTENSION_RE.test(candidate.name);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function clampCropDimension(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(MAX_CANVAS_DIMENSION, Math.round(value)));
}

function getImageDimensions(img: HTMLImageElement): { width: number; height: number } {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 1,
    height: Number.isFinite(h) && h > 0 ? h : 1,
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

/**
 * Matches `cropAndTransformImage`'s transformed bounding box dimensions for `rotateDeg`.
 */
function computeTransformedBounds(
  srcW: number,
  srcH: number,
  rotateDeg: number,
): { transW: number; transH: number; rad: number } {
  const rad = (rotateDeg * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));
  const transW = Math.max(1, Math.round(srcW * absCos + srcH * absSin));
  const transH = Math.max(1, Math.round(srcW * absSin + srcH * absCos));
  return { transW, transH, rad };
}

function fitMaxAspectCrop(boundsW: number, boundsH: number, ratio: number | null): CropRect {
  if (ratio === null || ratio <= 0) {
    return { x: 0, y: 0, width: boundsW, height: boundsH };
  }
  let width: number;
  let height: number;
  if (boundsW / boundsH >= ratio) {
    height = boundsH;
    width = height * ratio;
  } else {
    width = boundsW;
    height = width / ratio;
  }
  return {
    x: (boundsW - width) / 2,
    y: (boundsH - height) / 2,
    width,
    height,
  };
}

function fitAspectCropAroundCenter(
  boundsW: number,
  boundsH: number,
  ratio: number,
  centerX: number,
  centerY: number,
  targetArea: number,
): CropRect {
  let width = Math.sqrt(Math.max(1, targetArea) * ratio);
  let height = width / ratio;
  if (width > boundsW || height > boundsH) {
    const scale = Math.min(boundsW / width, boundsH / height);
    width *= scale;
    height *= scale;
  }
  const minW = Math.min(boundsW, Math.max(1, Math.min(20, boundsW, boundsH * ratio)));
  if (width < minW) {
    width = minW;
    height = width / ratio;
  }
  const x = clampNumber(centerX - width / 2, 0, Math.max(0, boundsW - width));
  const y = clampNumber(centerY - height / 2, 0, Math.max(0, boundsH - height));
  return { x, y, width, height };
}

function clampCropToBounds(
  crop: CropRect,
  boundsW: number,
  boundsH: number,
  ratio: number | null,
): CropRect {
  const minEdge = Math.max(1, Math.min(20, boundsW, boundsH));
  if (ratio === null) {
    const width = clampNumber(crop.width, minEdge, boundsW);
    const height = clampNumber(crop.height, minEdge, boundsH);
    const x = clampNumber(crop.x, 0, Math.max(0, boundsW - width));
    const y = clampNumber(crop.y, 0, Math.max(0, boundsH - height));
    return { x, y, width, height };
  }

  let width = crop.width;
  let height = width / ratio;
  if (width > boundsW || height > boundsH) {
    const scale = Math.min(boundsW / width, boundsH / height);
    width *= scale;
    height *= scale;
  }
  const minW = Math.min(boundsW, boundsH * ratio, Math.max(minEdge, minEdge * ratio));
  if (width < minW) {
    width = minW;
    height = width / ratio;
  }
  const x = clampNumber(crop.x, 0, Math.max(0, boundsW - width));
  const y = clampNumber(crop.y, 0, Math.max(0, boundsH - height));
  return { x, y, width, height };
}

function applyCropDrag(
  startCrop: CropRect,
  mode: DragMode,
  dx: number,
  dy: number,
  boundsW: number,
  boundsH: number,
  ratio: number | null,
): CropRect {
  if (mode === 'move') {
    return {
      x: clampNumber(startCrop.x + dx, 0, Math.max(0, boundsW - startCrop.width)),
      y: clampNumber(startCrop.y + dy, 0, Math.max(0, boundsH - startCrop.height)),
      width: startCrop.width,
      height: startCrop.height,
    };
  }

  const minSize = Math.max(1, Math.min(20, boundsW, boundsH));

  if (ratio === null) {
    let left = startCrop.x;
    let top = startCrop.y;
    let right = startCrop.x + startCrop.width;
    let bottom = startCrop.y + startCrop.height;

    if (mode.includes('w')) {
      left = clampNumber(startCrop.x + dx, 0, right - minSize);
    }
    if (mode.includes('e')) {
      right = clampNumber(startCrop.x + startCrop.width + dx, left + minSize, boundsW);
    }
    if (mode.includes('n')) {
      top = clampNumber(startCrop.y + dy, 0, bottom - minSize);
    }
    if (mode.includes('s')) {
      bottom = clampNumber(startCrop.y + startCrop.height + dy, top + minSize, boundsH);
    }

    return {
      x: left,
      y: top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
    };
  }

  // Aspect-locked corner or edge resize with opposite anchor kept stationary.
  if (mode === 'e' || mode === 'w') {
    const anchorX = mode === 'e' ? startCrop.x : startCrop.x + startCrop.width;
    const midY = startCrop.y + startCrop.height / 2;
    const maxAvailW = mode === 'e' ? boundsW - anchorX : anchorX;
    const maxW = Math.min(maxAvailW, boundsH * ratio);
    const minW = Math.min(maxW, Math.max(minSize, minSize * ratio));
    const rawW = mode === 'e' ? startCrop.width + dx : startCrop.width - dx;
    const width = clampNumber(rawW, minW, maxW);
    const height = width / ratio;
    const x = mode === 'w' ? anchorX - width : anchorX;
    const y = clampNumber(midY - height / 2, 0, Math.max(0, boundsH - height));
    return { x, y, width, height };
  }

  if (mode === 'n' || mode === 's') {
    const anchorY = mode === 's' ? startCrop.y : startCrop.y + startCrop.height;
    const midX = startCrop.x + startCrop.width / 2;
    const maxAvailH = mode === 's' ? boundsH - anchorY : anchorY;
    const maxH = Math.min(maxAvailH, boundsW / ratio);
    const minH = Math.min(maxH, Math.max(minSize, minSize / ratio));
    const rawH = mode === 's' ? startCrop.height + dy : startCrop.height - dy;
    const height = clampNumber(rawH, minH, maxH);
    const width = height * ratio;
    const y = mode === 'n' ? anchorY - height : anchorY;
    const x = clampNumber(midX - width / 2, 0, Math.max(0, boundsW - width));
    return { x, y, width, height };
  }

  // Corner handles: nw, ne, se, sw
  const fromWest = mode.includes('w');
  const fromNorth = mode.includes('n');
  const anchorX = fromWest ? startCrop.x + startCrop.width : startCrop.x;
  const anchorY = fromNorth ? startCrop.y + startCrop.height : startCrop.y;
  const maxAvailW = fromWest ? anchorX : boundsW - anchorX;
  const maxAvailH = fromNorth ? anchorY : boundsH - anchorY;
  const maxW = Math.min(maxAvailW, maxAvailH * ratio);
  const minW = Math.min(maxW, Math.max(minSize, minSize * ratio));

  const candW = fromWest ? startCrop.width - dx : startCrop.width + dx;
  const candH = fromNorth ? startCrop.height - dy : startCrop.height + dy;
  const deltaW = Math.abs(candW - startCrop.width);
  const deltaHAsW = Math.abs(candH - startCrop.height) * ratio;
  const desiredW = deltaW >= deltaHAsW ? candW : candH * ratio;

  const width = clampNumber(desiredW, minW, maxW);
  const height = width / ratio;
  const x = fromWest ? anchorX - width : anchorX;
  const y = fromNorth ? anchorY - height : anchorY;
  return { x, y, width, height };
}

function getBaseName(file: File): string {
  return file.name.replace(/\.[^.]+$/, '') || 'image';
}

function renderShapeIcon(shape: CropShape) {
  switch (shape) {
    case 'rect':
      return <RectangleHorizontal size={14} aria-hidden="true" />;
    case 'rounded':
      return <Square size={14} aria-hidden="true" />;
    case 'circle':
      return <Circle size={14} aria-hidden="true" />;
  }
}

/**
 * Interactive Image Crop Studio with 8-handle bounding box, aspect ratio presets,
 * rectangle/rounded/circle shape masks, 90°/fine rotation, horizontal/vertical flips,
 * live pixel readout, and client-side PNG/JPG/WebP export.
 */
export function ImageCropWorkspace({
  file,
  onSelectFile,
  onResetFile,
  onBeforeProcess,
  onSuccessUsage,
  onNativeDownload,
  isNativeApp,
}: ImageCropWorkspaceProps) {
  const [decodedRecord, setDecodedRecord] = useState<DecodedFileRecord | null>(null);
  const [isDecoding, setIsDecoding] = useState<boolean>(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [isDropActive, setIsDropActive] = useState<boolean>(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const [baseRotate90, setBaseRotate90] = useState<number>(0);
  const [fineRotateDeg, setFineRotateDeg] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);

  const [aspectId, setAspectId] = useState<AspectPresetId>('free');
  const [shape, setShape] = useState<CropShape>('rect');
  const [cornerRadiusPct, setCornerRadiusPct] = useState<number>(12);

  const [backgroundColor, setBackgroundColor] = useState<string>('transparent');
  const [customColor, setCustomColor] = useState<string>('#f1f5f9');
  const [format, setFormat] = useState<ImageOutputFormat>('png');

  const [cropRect, setCropRect] = useState<CropRect>({ x: 0, y: 0, width: 1, height: 1 });

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportRecord, setExportRecord] = useState<ExportRecord | null>(null);

  const maskId = useId();
  const mountedRef = useRef<boolean>(true);
  const latestFileRef = useRef<File | null>(file);
  const exportRequestIdRef = useRef<number>(0);
  const exportUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);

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

  // Decode selected File and reset per-file crop & transform controls.
  useEffect(() => {
    let cancelled = false;

    latestFileRef.current = file;
    exportRequestIdRef.current += 1;
    revokeExportUrl();

    queueMicrotask(() => {
      if (cancelled) return;
      setExportRecord(null);
      setExportError(null);
      setIsExporting(false);
      setDropError(null);
      setBaseRotate90(0);
      setFineRotateDeg(0);
      setFlipH(false);
      setFlipV(false);
      setAspectId('free');
      setShape('rect');
      setCornerRadiusPct(12);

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
        const { width, height } = getImageDimensions(img);
        setDecodedRecord({ file: targetFile, img });
        setCropRect({ x: 0, y: 0, width, height });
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

  const activeImg =
    file && decodedRecord && decodedRecord.file === file ? decodedRecord.img : null;
  const srcDimensions = useMemo(
    () => (activeImg ? getImageDimensions(activeImg) : null),
    [activeImg],
  );

  const totalRotation = baseRotate90 + fineRotateDeg;
  const activeAspectRatio = useMemo(
    () => ASPECT_PRESETS.find((preset) => preset.id === aspectId)?.ratio ?? null,
    [aspectId],
  );

  const transformedBounds = useMemo(() => {
    if (!srcDimensions) {
      return { transW: 1, transH: 1, rad: 0 };
    }
    return computeTransformedBounds(srcDimensions.width, srcDimensions.height, totalRotation);
  }, [srcDimensions, totalRotation]);

  const effectiveBackgroundColor =
    format === 'jpeg' && backgroundColor === 'transparent' ? '#ffffff' : backgroundColor;

  const backgroundMode: BackgroundMode =
    effectiveBackgroundColor === 'transparent'
      ? 'transparent'
      : effectiveBackgroundColor.toLowerCase() === '#ffffff'
        ? 'white'
        : 'custom';

  const outputWidth = clampCropDimension(cropRect.width);
  const outputHeight = clampCropDimension(cropRect.height);

  const exportSignature = [
    file ? `${file.name}:${file.size}:${file.lastModified}` : 'none',
    cropRect.x.toFixed(3),
    cropRect.y.toFixed(3),
    cropRect.width.toFixed(3),
    cropRect.height.toFixed(3),
    totalRotation,
    flipH ? 'fh' : 'nh',
    flipV ? 'fv' : 'nv',
    shape,
    shape === 'rounded' ? cornerRadiusPct : 0,
    effectiveBackgroundColor,
    format,
  ].join('|');

  // Invalidate and revoke previous export result whenever crop, transforms, or output settings change.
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
  }, [exportSignature]);

  // Render live transformed preview canvas matching `cropAndTransformImage` pixel-for-pixel.
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    if (!activeImg || !srcDimensions) {
      canvas.width = 1;
      canvas.height = 1;
      canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
      return;
    }

    const { transW, transH, rad } = transformedBounds;
    const scale = Math.min(1, MAX_PREVIEW_EDGE / Math.max(transW, transH));
    const drawW = Math.max(1, Math.round(transW * scale));
    const drawH = Math.max(1, Math.round(transH * scale));

    canvas.width = drawW;
    canvas.height = drawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);

    if (effectiveBackgroundColor !== 'transparent') {
      ctx.fillStyle = effectiveBackgroundColor;
      ctx.fillRect(0, 0, drawW, drawH);
    }

    ctx.save();
    ctx.scale(drawW / transW, drawH / transH);
    ctx.translate(transW / 2, transH / 2);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    if (rad !== 0) {
      ctx.rotate(rad);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      activeImg,
      -srcDimensions.width / 2,
      -srcDimensions.height / 2,
      srcDimensions.width,
      srcDimensions.height,
    );
    ctx.restore();
  }, [
    activeImg,
    srcDimensions,
    transformedBounds,
    flipH,
    flipV,
    effectiveBackgroundColor,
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

  const handleAspectChange = (nextId: AspectPresetId) => {
    setAspectId(nextId);
    const nextRatio = ASPECT_PRESETS.find((p) => p.id === nextId)?.ratio ?? null;
    if (!srcDimensions || nextRatio === null) return;

    const { transW, transH } = transformedBounds;
    const isNearlyFull =
      cropRect.width >= transW - 2 && cropRect.height >= transH - 2;
    if (isNearlyFull) {
      setCropRect(fitMaxAspectCrop(transW, transH, nextRatio));
      return;
    }

    const centerX = cropRect.x + cropRect.width / 2;
    const centerY = cropRect.y + cropRect.height / 2;
    setCropRect(
      fitAspectCropAroundCenter(
        transW,
        transH,
        nextRatio,
        centerX,
        centerY,
        cropRect.width * cropRect.height,
      ),
    );
  };

  const handleRotate90 = (deltaDeg: 90 | -90) => {
    if (!srcDimensions) return;
    const nextBase = baseRotate90 + deltaDeg;
    const prevBounds = transformedBounds;
    const nextBounds = computeTransformedBounds(
      srcDimensions.width,
      srcDimensions.height,
      nextBase + fineRotateDeg,
    );
    setBaseRotate90(nextBase);

    const isNearlyFull =
      cropRect.width >= prevBounds.transW - 2 && cropRect.height >= prevBounds.transH - 2;
    if (isNearlyFull || activeAspectRatio !== null) {
      setCropRect(fitMaxAspectCrop(nextBounds.transW, nextBounds.transH, activeAspectRatio));
      return;
    }

    const rotated: CropRect =
      deltaDeg === 90
        ? {
            x: prevBounds.transH - (cropRect.y + cropRect.height),
            y: cropRect.x,
            width: cropRect.height,
            height: cropRect.width,
          }
        : {
            x: cropRect.y,
            y: prevBounds.transW - (cropRect.x + cropRect.width),
            width: cropRect.height,
            height: cropRect.width,
          };
    setCropRect(clampCropToBounds(rotated, nextBounds.transW, nextBounds.transH, null));
  };

  const handleFineRotateChange = (nextFine: number) => {
    if (!srcDimensions) {
      setFineRotateDeg(nextFine);
      return;
    }
    const prevBounds = transformedBounds;
    const nextBounds = computeTransformedBounds(
      srcDimensions.width,
      srcDimensions.height,
      baseRotate90 + nextFine,
    );
    setFineRotateDeg(nextFine);

    const isNearlyFull =
      cropRect.width >= prevBounds.transW - 2 && cropRect.height >= prevBounds.transH - 2;
    if (isNearlyFull) {
      setCropRect(fitMaxAspectCrop(nextBounds.transW, nextBounds.transH, activeAspectRatio));
      return;
    }

    const normCenterX = (cropRect.x + cropRect.width / 2) / prevBounds.transW;
    const normCenterY = (cropRect.y + cropRect.height / 2) / prevBounds.transH;
    const nextW = Math.min(cropRect.width, nextBounds.transW);
    const nextH = Math.min(cropRect.height, nextBounds.transH);
    const candidate: CropRect = {
      x: normCenterX * nextBounds.transW - nextW / 2,
      y: normCenterY * nextBounds.transH - nextH / 2,
      width: nextW,
      height: nextH,
    };
    setCropRect(
      clampCropToBounds(candidate, nextBounds.transW, nextBounds.transH, activeAspectRatio),
    );
  };

  const handleToggleFlipH = () => {
    setFlipH((prev) => !prev);
    const { transW } = transformedBounds;
    setCropRect((prev) => ({
      ...prev,
      x: clampNumber(transW - (prev.x + prev.width), 0, Math.max(0, transW - prev.width)),
    }));
  };

  const handleToggleFlipV = () => {
    setFlipV((prev) => !prev);
    const { transH } = transformedBounds;
    setCropRect((prev) => ({
      ...prev,
      y: clampNumber(transH - (prev.y + prev.height), 0, Math.max(0, transH - prev.height)),
    }));
  };

  const handleResetCrop = () => {
    const { transW, transH } = transformedBounds;
    setCropRect(fitMaxAspectCrop(transW, transH, activeAspectRatio));
  };

  const handleResetAllTransforms = () => {
    if (!srcDimensions) return;
    setBaseRotate90(0);
    setFineRotateDeg(0);
    setFlipH(false);
    setFlipV(false);
    setCropRect(
      fitMaxAspectCrop(srcDimensions.width, srcDimensions.height, activeAspectRatio),
    );
  };

  const handleBackgroundModeChange = (mode: BackgroundMode) => {
    if (mode === 'transparent') {
      if (format === 'jpeg') return;
      setBackgroundColor('transparent');
    } else if (mode === 'white') {
      setBackgroundColor('#ffffff');
    } else {
      setBackgroundColor(customColor);
    }
  };

  const handleCustomColorChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setCustomColor(next);
    setBackgroundColor(next);
  };

  const startDrag = (mode: DragMode, event: PointerEvent<HTMLElement>) => {
    const overlay = overlayRef.current;
    if (!overlay || !activeImg) return;
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);

    dragSessionRef.current = {
      pointerId: event.pointerId,
      mode,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startCrop: cropRect,
      stageWidth: rect.width,
      stageHeight: rect.height,
      transW: transformedBounds.transW,
      transH: transformedBounds.transH,
      aspectRatio: activeAspectRatio,
    };
  };

  const handleDragMove = (event: PointerEvent<HTMLElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;

    const dx = ((event.clientX - session.startClientX) / session.stageWidth) * session.transW;
    const dy = ((event.clientY - session.startClientY) / session.stageHeight) * session.transH;
    const nextCrop = applyCropDrag(
      session.startCrop,
      session.mode,
      dx,
      dy,
      session.transW,
      session.transH,
      session.aspectRatio,
    );
    setCropRect(nextCrop);
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    dragSessionRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleExport = async () => {
    const targetFile = file;
    if (!targetFile || !activeImg || isExporting) return;

    if (!onBeforeProcess()) {
      return;
    }

    const snapshotSignature = exportSignature;
    const requestId = ++exportRequestIdRef.current;
    setIsExporting(true);
    setExportError(null);

    try {
      const result = await cropAndTransformImage(targetFile, {
        cropX: cropRect.x,
        cropY: cropRect.y,
        cropWidth: cropRect.width,
        cropHeight: cropRect.height,
        rotateDeg: totalRotation,
        flipH,
        flipV,
        shape,
        cornerRadiusPct,
        backgroundColor: effectiveBackgroundColor,
        format,
      });

      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        exportRequestIdRef.current !== requestId
      ) {
        URL.revokeObjectURL(result.url);
        return;
      }

      revokeExportUrl();
      exportUrlRef.current = result.url;

      setExportRecord({
        file: targetFile,
        fileName: `${getBaseName(targetFile)}_cropped.${result.extension}`,
        signature: snapshotSignature,
        url: result.url,
        extension: result.extension,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
      });
      onSuccessUsage();
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        latestFileRef.current !== targetFile ||
        exportRequestIdRef.current !== requestId
      ) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to export cropped image.';
      setExportError(message);
    } finally {
      if (
        mountedRef.current &&
        latestFileRef.current === targetFile &&
        exportRequestIdRef.current === requestId
      ) {
        setIsExporting(false);
      }
    }
  };

  const activeExport =
    file &&
    exportRecord &&
    exportRecord.file === file &&
    exportRecord.signature === exportSignature
      ? exportRecord
      : null;

  const { transW, transH } = transformedBounds;
  const cropPctLeft = (cropRect.x / transW) * 100;
  const cropPctTop = (cropRect.y / transH) * 100;
  const cropPctWidth = (cropRect.width / transW) * 100;
  const cropPctHeight = (cropRect.height / transH) * 100;
  const svgRadius =
    shape === 'rounded'
      ? Math.min(
          Math.min(cropRect.width, cropRect.height) / 2,
          (Math.min(cropRect.width, cropRect.height) * cornerRadiusPct) / 100,
        )
      : 0;

  if (!file) {
    return (
      <div className="space-y-3">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileInputChange}
          className="hidden"
          aria-label="Select image to crop"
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
            <Crop size={28} aria-hidden="true" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Upload an image to crop &amp; transform
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Drag edges or corners with free or locked aspect ratios, straighten horizons,
              flip, or apply rounded and circular masks 100% locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn btn-primary gap-2"
          >
            <ImagePlus size={18} aria-hidden="true" />
            <span>Select Image</span>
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
        aria-label="Replace source image"
      />

      {/* Active Image Bar */}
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
            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{file.name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatBytes(file.size)}
              {srcDimensions ? ` · ${srcDimensions.width} × ${srcDimensions.height} px source` : ''}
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
            <span>Change Image</span>
          </button>
          <button
            type="button"
            onClick={onResetFile}
            className="btn btn-secondary gap-1.5 px-3 py-2 text-xs text-red-600 hover:border-red-200 hover:bg-red-50 dark:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/30"
            aria-label="Clear image"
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
        {/* Left: Interactive Crop Canvas */}
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Crop Canvas</h3>
              {isDecoding && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  Decoding...
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                Output: {outputWidth} × {outputHeight} px
              </span>
              <button
                type="button"
                onClick={handleResetCrop}
                disabled={!activeImg}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                Reset Crop
              </button>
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

          <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-slate-200 bg-slate-100/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            {activeImg ? (
              <div
                ref={overlayRef}
                className="relative inline-block max-w-full select-none overflow-visible shadow-sm"
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
                  backgroundColor: '#f8fafc',
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  style={{ aspectRatio: `${transW} / ${transH}` }}
                  className="block max-h-[520px] max-w-full h-auto w-auto"
                />

                {/* Dimmed outside scrim + shape mask cutout */}
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox={`0 0 ${transW} ${transH}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <mask id={maskId}>
                      <rect x={0} y={0} width={transW} height={transH} fill="white" />
                      {shape === 'circle' ? (
                        <ellipse
                          cx={cropRect.x + cropRect.width / 2}
                          cy={cropRect.y + cropRect.height / 2}
                          rx={cropRect.width / 2}
                          ry={cropRect.height / 2}
                          fill="black"
                        />
                      ) : shape === 'rounded' ? (
                        <rect
                          x={cropRect.x}
                          y={cropRect.y}
                          width={cropRect.width}
                          height={cropRect.height}
                          rx={svgRadius}
                          ry={svgRadius}
                          fill="black"
                        />
                      ) : (
                        <rect
                          x={cropRect.x}
                          y={cropRect.y}
                          width={cropRect.width}
                          height={cropRect.height}
                          fill="black"
                        />
                      )}
                    </mask>
                  </defs>
                  <rect
                    x={0}
                    y={0}
                    width={transW}
                    height={transH}
                    fill="rgba(15, 23, 42, 0.56)"
                    mask={`url(#${maskId})`}
                  />
                  {shape === 'circle' && (
                    <ellipse
                      cx={cropRect.x + cropRect.width / 2}
                      cy={cropRect.y + cropRect.height / 2}
                      rx={cropRect.width / 2}
                      ry={cropRect.height / 2}
                      fill="none"
                      stroke="rgba(255,255,255,0.9)"
                      strokeWidth={Math.max(1, Math.min(transW, transH) * 0.0025)}
                    />
                  )}
                  {shape === 'rounded' && (
                    <rect
                      x={cropRect.x}
                      y={cropRect.y}
                      width={cropRect.width}
                      height={cropRect.height}
                      rx={svgRadius}
                      ry={svgRadius}
                      fill="none"
                      stroke="rgba(255,255,255,0.9)"
                      strokeWidth={Math.max(1, Math.min(transW, transH) * 0.0025)}
                    />
                  )}
                </svg>

                {/* Draggable Crop Box & 8 Handles */}
                <div
                  role="region"
                  aria-label="Draggable crop selection"
                  onPointerDown={(e) => startDrag('move', e)}
                  onPointerMove={handleDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{
                    left: `${cropPctLeft}%`,
                    top: `${cropPctTop}%`,
                    width: `${cropPctWidth}%`,
                    height: `${cropPctHeight}%`,
                  }}
                  className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(15,23,42,0.45)] touch-none"
                >
                  {/* Rule-of-thirds grid */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
                  >
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-white/35" />
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-r border-white/35" />
                    <div className="border-b border-white/35" />
                    <div className="border-r border-white/35" />
                    <div className="border-r border-white/35" />
                    <div />
                  </div>

                  {HANDLE_SPECS.map((handle) => (
                    <button
                      key={handle.id}
                      type="button"
                      aria-label={handle.label}
                      onPointerDown={(e) => startDrag(handle.id, e)}
                      onPointerMove={handleDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      className={`absolute h-3.5 w-3.5 rounded-full border-2 border-primary bg-white shadow-sm transition-transform hover:scale-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary touch-none ${handle.styleClass} ${handle.cursorClass}`}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 size={20} className="animate-spin text-primary" aria-hidden="true" />
                <span>Preparing crop canvas...</span>
              </div>
            )}
          </div>

          <p className="text-center text-xs text-slate-500 dark:text-slate-400">
            Drag inside the frame to move, or drag any of the 8 handles to resize.
          </p>
        </div>

        {/* Right: Transform & Export Sidebar */}
        <aside className="card space-y-5">
          {/* Aspect Ratio */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              Aspect Ratio
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {ASPECT_PRESETS.map((preset) => {
                const active = aspectId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleAspectChange(preset.id)}
                    className={`rounded-xl border py-2 text-xs font-bold transition-all ${
                      active
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Shape Mask */}
          <div className="space-y-2.5">
            <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              Shape Mask
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {SHAPE_OPTIONS.map((option) => {
                const active = shape === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setShape(option.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-bold transition-all ${
                      active
                        ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {renderShapeIcon(option.id)}
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>

            {shape === 'rounded' && (
              <div className="space-y-1 pt-0.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="crop-corner-radius"
                    className="font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Corner Radius
                  </label>
                  <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                    {cornerRadiusPct}%
                  </span>
                </div>
                <input
                  id="crop-corner-radius"
                  type="range"
                  min={0}
                  max={50}
                  step={1}
                  value={cornerRadiusPct}
                  onChange={(e) => setCornerRadiusPct(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            )}
          </div>

          {/* Rotate & Flip */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Rotate &amp; Flip
              </span>
              {(baseRotate90 !== 0 || fineRotateDeg !== 0 || flipH || flipV) && (
                <button
                  type="button"
                  onClick={handleResetAllTransforms}
                  className="text-xs font-bold text-primary hover:underline"
                >
                  Reset All
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleRotate90(-90)}
                disabled={!activeImg}
                className="btn btn-secondary gap-1.5 py-2 text-xs"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Rotate -90°</span>
              </button>
              <button
                type="button"
                onClick={() => handleRotate90(90)}
                disabled={!activeImg}
                className="btn btn-secondary gap-1.5 py-2 text-xs"
              >
                <RotateCw size={14} aria-hidden="true" />
                <span>Rotate +90°</span>
              </button>
              <button
                type="button"
                aria-pressed={flipH}
                onClick={handleToggleFlipH}
                disabled={!activeImg}
                className={`btn gap-1.5 py-2 text-xs ${
                  flipH ? 'btn-primary' : 'btn-secondary'
                }`}
              >
                <FlipHorizontal2 size={14} aria-hidden="true" />
                <span>Flip Horizontal</span>
              </button>
              <button
                type="button"
                aria-pressed={flipV}
                onClick={handleToggleFlipV}
                disabled={!activeImg}
                className={`btn gap-1.5 py-2 text-xs ${
                  flipV ? 'btn-primary' : 'btn-secondary'
                }`}
              >
                <FlipVertical2 size={14} aria-hidden="true" />
                <span>Flip Vertical</span>
              </button>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="crop-fine-angle"
                  className="font-semibold text-slate-700 dark:text-slate-200"
                >
                  Fine Angle
                </label>
                <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                  {fineRotateDeg > 0 ? `+${fineRotateDeg}` : fineRotateDeg}°
                </span>
              </div>
              <input
                id="crop-fine-angle"
                type="range"
                min={-45}
                max={45}
                step={0.5}
                value={fineRotateDeg}
                onChange={(e) => handleFineRotateChange(Number(e.target.value))}
                disabled={!activeImg}
                className="w-full accent-primary"
              />
            </div>
          </div>

          {/* Background Fill */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              Background
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={format === 'jpeg'}
                aria-pressed={backgroundMode === 'transparent'}
                onClick={() => handleBackgroundModeChange('transparent')}
                className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                  backgroundMode === 'transparent'
                    ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                Transparent
              </button>

              <button
                type="button"
                aria-pressed={backgroundMode === 'white'}
                onClick={() => handleBackgroundModeChange('white')}
                className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition-all ${
                  backgroundMode === 'white'
                    ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                White
              </button>

              <label
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-all ${
                  backgroundMode === 'custom'
                    ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <input
                  type="color"
                  aria-label="Custom background color"
                  value={backgroundMode === 'custom' ? effectiveBackgroundColor : customColor}
                  onChange={handleCustomColorChange}
                  className="h-5 w-5 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span>Custom</span>
              </label>
            </div>

            {format === 'jpeg' && (
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                JPG flattens transparent edges onto a solid white or custom background.
              </p>
            )}
          </div>

          {/* Live Readout + Format */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                Crop Dimensions
              </span>
              <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                {outputWidth} × {outputHeight} px
              </span>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Output Format
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {FORMAT_OPTIONS.map((option) => {
                  const active = format === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFormat(option.value)}
                      className={`rounded-xl border py-2 text-xs font-bold transition-all ${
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

          <div className="space-y-3 pt-1">
            <button
              type="button"
              disabled={!activeImg || isExporting}
              onClick={() => void handleExport()}
              className="btn btn-primary w-full gap-2"
            >
              {isExporting ? (
                <>
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  <span>Cropping Image...</span>
                </>
              ) : (
                <>
                  <Crop size={16} aria-hidden="true" />
                  <span>Crop &amp; Export</span>
                </>
              )}
            </button>

            {activeExport && (
              <div className="space-y-2.5">
                {isNativeApp ? (
                  <button
                    type="button"
                    onClick={() => onNativeDownload(activeExport.url, activeExport.fileName)}
                    className="btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>Download {activeExport.extension.toUpperCase()}</span>
                  </button>
                ) : (
                  <a
                    href={activeExport.url}
                    download={activeExport.fileName}
                    className="btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>Download {activeExport.extension.toUpperCase()}</span>
                  </a>
                )}

                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <Check size={14} aria-hidden="true" />
                    {activeExport.width} × {activeExport.height} px
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatBytes(activeExport.bytes)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
