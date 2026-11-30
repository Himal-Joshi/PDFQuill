import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  Columns2,
  Download,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  PenTool,
  Rows2,
  Sparkles,
} from 'lucide-react';
import { SortableFileQueue } from './SortableFileQueue.tsx';
import { CompressionStatsBanner, TargetSizeControl } from './TargetSizeControl.tsx';
import {
  computeMergeLayout,
  type ImageMergeAlign,
  type ImageMergeLayout,
} from '../../lib/imageToolsMath.ts';
import { mergeImages, type ImageOutputFormat } from '../../lib/imageProcessing.ts';
import type { TargetCompressionResult } from '../../lib/pdfProcessing.ts';

export interface ImageMergeWorkspaceProps {
  files: File[];
  onFilesChange: (files: File[]) => void;
  onRequestUploadMore: () => void;
  onBeforeProcess: () => boolean;
  onSuccessUsage: () => void;
  onNativeDownload: (url: string, name: string) => void;
  isNativeApp: boolean;
}

type ExportRecord = {
  files: File[];
  result: TargetCompressionResult;
};

type BackgroundMode = 'transparent' | 'white' | 'custom';

const MAX_PREVIEW_EDGE = 1400;
const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|tiff?)$/i;

const LAYOUT_OPTIONS: ReadonlyArray<{
  value: ImageMergeLayout;
  label: string;
  description: string;
}> = [
  { value: 'horizontal', label: 'Horizontal', description: 'Side by side' },
  { value: 'vertical', label: 'Vertical', description: 'Stacked' },
  { value: 'grid', label: 'Grid', description: 'Multi-column' },
  { value: 'photo-signature', label: 'Photo + Signature', description: 'ID & exam forms' },
];

const ALIGN_OPTIONS: ReadonlyArray<{ value: ImageMergeAlign; label: string }> = [
  { value: 'proper-align', label: 'Proper Align' },
  { value: 'free-style', label: 'Original Size' },
];

const FORMAT_OPTIONS: ReadonlyArray<{ value: ImageOutputFormat; label: string }> = [
  { value: 'png', label: 'PNG' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
];

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXTENSION_RE.test(file.name);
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

function getImageDimensions(img: HTMLImageElement): { width: number; height: number } {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 1,
    height: Number.isFinite(h) && h > 0 ? h : 1,
  };
}

function renderLayoutIcon(layout: ImageMergeLayout) {
  switch (layout) {
    case 'horizontal':
      return <Columns2 size={15} aria-hidden="true" />;
    case 'vertical':
      return <Rows2 size={15} aria-hidden="true" />;
    case 'grid':
      return <LayoutGrid size={15} aria-hidden="true" />;
    case 'photo-signature':
      return <PenTool size={15} aria-hidden="true" />;
  }
}

/**
 * Interactive workspace for merging multiple images (horizontal, vertical, grid,
 * or photo + signature) with live canvas preview, styling controls, and optional
 * exact target file-size compression.
 */
export function ImageMergeWorkspace({
  files,
  onFilesChange,
  onRequestUploadMore,
  onBeforeProcess,
  onSuccessUsage,
  onNativeDownload,
  isNativeApp,
}: ImageMergeWorkspaceProps) {
  const [layout, setLayout] = useState<ImageMergeLayout>('horizontal');
  const [columns, setColumns] = useState<number>(2);
  const [overlapPx, setOverlapPx] = useState<number>(0);
  const [align, setAlign] = useState<ImageMergeAlign>('proper-align');
  const [gap, setGap] = useState<number>(12);
  const [padding, setPadding] = useState<number>(16);
  const [borderWidth, setBorderWidth] = useState<number>(0);
  const [borderColor, setBorderColor] = useState<string>('#cbd5e1');
  const [backgroundColor, setBackgroundColor] = useState<string>('#ffffff');
  const [customColor, setCustomColor] = useState<string>('#f1f5f9');
  const [format, setFormat] = useState<ImageOutputFormat>('png');

  const [targetSizeEnabled, setTargetSizeEnabled] = useState<boolean>(false);
  const [targetKb, setTargetKb] = useState<number>(100);

  const [decodedMap, setDecodedMap] = useState<Map<File, HTMLImageElement>>(() => new Map());
  const [isDecoding, setIsDecoding] = useState<boolean>(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [isDropActive, setIsDropActive] = useState<boolean>(false);

  const [processingFiles, setProcessingFiles] = useState<File[] | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportRecord, setExportRecord] = useState<ExportRecord | null>(null);

  const decodedCacheRef = useRef<Map<File, HTMLImageElement>>(new Map());
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  const resultOwnerFilesRef = useRef<File[] | null>(null);
  const mountedRef = useRef<boolean>(true);
  const latestFilesRef = useRef<File[]>(files);
  const exportRequestIdRef = useRef<number>(0);

  const effectiveBackgroundColor =
    format === 'jpeg' && backgroundColor === 'transparent' ? '#ffffff' : backgroundColor;

  const backgroundMode: BackgroundMode =
    effectiveBackgroundColor === 'transparent'
      ? 'transparent'
      : effectiveBackgroundColor.toLowerCase() === '#ffffff'
        ? 'white'
        : 'custom';

  // Decode newly added files once and cache HTMLImageElements per File instance.
  useEffect(() => {
    let cancelled = false;
    const cache = decodedCacheRef.current;
    const activeSet = new Set(files);
    let cacheMutated = false;

    for (const cachedFile of cache.keys()) {
      if (!activeSet.has(cachedFile)) {
        cache.delete(cachedFile);
        cacheMutated = true;
      }
    }

    const missingFiles = files.filter((file) => !cache.has(file));

    if (missingFiles.length === 0) {
      queueMicrotask(() => {
        if (cancelled) return;
        setIsDecoding(false);
        setDecodeError(null);
        if (cacheMutated) {
          setDecodedMap(new Map(cache));
        }
      });
      return () => {
        cancelled = true;
      };
    }

    queueMicrotask(() => {
      if (!cancelled) {
        setIsDecoding(true);
        setDecodeError(null);
      }
    });

    void Promise.all(
      missingFiles.map(async (file) => {
        const img = await decodeImageFile(file);
        return { file, img };
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        for (const entry of entries) {
          cache.set(entry.file, entry.img);
        }
        setDecodedMap(new Map(cache));
        setIsDecoding(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Failed to load image preview.';
        setDecodeError(message);
        setDecodedMap(new Map(cache));
        setIsDecoding(false);
      });

    return () => {
      cancelled = true;
    };
  }, [files]);

  // Track latest files and revoke exported object URL when files change/clear.
  useEffect(() => {
    latestFilesRef.current = files;
    if (resultUrlRef.current && resultOwnerFilesRef.current !== files) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
      resultOwnerFilesRef.current = null;
    }
  }, [files]);

  // Track mount status and revoke any remaining exported object URL on unmount.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
        resultUrlRef.current = null;
        resultOwnerFilesRef.current = null;
      }
    };
  }, []);

  const decodedEntries = useMemo(() => {
    const entries: Array<{ img: HTMLImageElement; width: number; height: number }> = [];
    for (const file of files) {
      const img = decodedMap.get(file);
      if (img) {
        entries.push({ img, ...getImageDimensions(img) });
      }
    }
    return entries;
  }, [files, decodedMap]);

  const layoutResult = useMemo(() => {
    return computeMergeLayout(
      decodedEntries.map((entry) => ({ width: entry.width, height: entry.height })),
      {
        layout,
        align,
        gap,
        padding,
        columns,
        overlapPx,
      },
    );
  }, [decodedEntries, layout, align, gap, padding, columns, overlapPx]);

  // Render live canvas preview whenever decoded images, layout, or styling options change.
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    const { canvasWidth, canvasHeight, placements } = layoutResult;
    if (canvasWidth <= 0 || canvasHeight <= 0 || placements.length === 0) {
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, 1, 1);
      return;
    }

    const previewScale = Math.min(1, MAX_PREVIEW_EDGE / Math.max(canvasWidth, canvasHeight));
    const drawWidth = Math.max(1, Math.round(canvasWidth * previewScale));
    const drawHeight = Math.max(1, Math.round(canvasHeight * previewScale));

    canvas.width = drawWidth;
    canvas.height = drawHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawWidth, drawHeight);
    if (effectiveBackgroundColor !== 'transparent') {
      ctx.fillStyle = effectiveBackgroundColor;
      ctx.fillRect(0, 0, drawWidth, drawHeight);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const safeBorderWidth = Math.max(0, Number.isFinite(borderWidth) ? borderWidth : 0);

    for (let i = 0; i < placements.length && i < decodedEntries.length; i++) {
      const placement = placements[i];
      const img = decodedEntries[i].img;

      const dx = placement.x * previewScale;
      const dy = placement.y * previewScale;
      const dw = placement.width * previewScale;
      const dh = placement.height * previewScale;

      ctx.drawImage(img, dx, dy, dw, dh);

      if (safeBorderWidth > 0 && placement.width > 2 && placement.height > 2) {
        const effectiveBw = Math.min(
          safeBorderWidth,
          Math.floor(Math.min(placement.width, placement.height) / 2),
        );
        const scaledBw = effectiveBw * previewScale;
        if (scaledBw > 0 && dw > scaledBw && dh > scaledBw) {
          ctx.save();
          ctx.lineWidth = scaledBw;
          ctx.strokeStyle = borderColor || '#cbd5e1';
          ctx.strokeRect(
            dx + scaledBw / 2,
            dy + scaledBw / 2,
            dw - scaledBw,
            dh - scaledBw,
          );
          ctx.restore();
        }
      }
    }
  }, [decodedEntries, layoutResult, effectiveBackgroundColor, borderWidth, borderColor]);

  const isProcessing = processingFiles !== null && processingFiles === files;
  const activeResult = exportRecord && exportRecord.files === files ? exportRecord.result : null;
  const downloadFileName = activeResult ? `merged-image.${activeResult.extension}` : '';

  const handleFormatChange = (nextFormat: ImageOutputFormat) => {
    setFormat(nextFormat);
    if (nextFormat === 'jpeg' && backgroundColor === 'transparent') {
      setBackgroundColor('#ffffff');
    }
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
    const nextColor = event.target.value;
    setCustomColor(nextColor);
    setBackgroundColor(nextColor);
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
    const dropped = Array.from(event.dataTransfer.files).filter(isImageFile);
    if (dropped.length > 0) {
      onFilesChange([...files, ...dropped]);
    }
  };

  const handleRemoveFile = (index: number) => {
    onFilesChange(files.filter((_, i) => i !== index));
  };

  const handleClearFiles = () => {
    onFilesChange([]);
  };

  const handleExport = async () => {
    if (files.length === 0 || isProcessing) return;
    if (targetSizeEnabled && targetKb < 5) {
      setExportError('Target size must be at least 5 KB.');
      return;
    }

    if (!onBeforeProcess()) {
      return;
    }

    const exportFiles = files;
    const requestId = ++exportRequestIdRef.current;

    setProcessingFiles(exportFiles);
    setProgress(0);
    setExportError(null);

    try {
      const targetBytes =
        targetSizeEnabled && Number.isFinite(targetKb) && targetKb > 0
          ? Math.round(targetKb * 1024)
          : null;

      const result = await mergeImages(
        exportFiles,
        {
          layout,
          align,
          gap,
          padding,
          borderWidth,
          borderColor,
          backgroundColor: effectiveBackgroundColor,
          columns: layout === 'grid' ? columns : undefined,
          overlapPx: layout === 'photo-signature' ? overlapPx : undefined,
          format,
          targetBytes,
        },
        (nextProgress) => {
          if (
            mountedRef.current &&
            latestFilesRef.current === exportFiles &&
            exportRequestIdRef.current === requestId
          ) {
            setProgress(nextProgress);
          }
        },
      );

      if (
        !mountedRef.current ||
        latestFilesRef.current !== exportFiles ||
        exportRequestIdRef.current !== requestId
      ) {
        URL.revokeObjectURL(result.url);
        return;
      }

      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
      }
      resultUrlRef.current = result.url;
      resultOwnerFilesRef.current = exportFiles;
      setExportRecord({ files: exportFiles, result });
      onSuccessUsage();
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        latestFilesRef.current !== exportFiles ||
        exportRequestIdRef.current !== requestId
      ) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to merge images.';
      setExportError(message);
    } finally {
      if (
        mountedRef.current &&
        latestFilesRef.current === exportFiles &&
        exportRequestIdRef.current === requestId
      ) {
        setProcessingFiles(null);
      }
    }
  };

  const hasValidTargetSize = !targetSizeEnabled || targetKb >= 5;

  if (files.length === 0) {
    return (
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
          <Layers size={28} aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            Add images to merge
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Combine photos, scans, or an ID photo + signature side-by-side, stacked, or in a
            custom grid. Everything stays on your device.
          </p>
        </div>
        <button type="button" onClick={onRequestUploadMore} className="btn btn-primary gap-2">
          <ImagePlus size={18} aria-hidden="true" />
          <span>+ Add Images</span>
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_370px] lg:items-start">
      {/* Left column: Add bar, queue, and live canvas preview */}
      <div className="space-y-6">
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
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {files.length} {files.length === 1 ? 'image' : 'images'} ready to merge
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {layout === 'photo-signature'
                ? 'Image #1 is the Photo; Image #2+ is placed below as the Signature.'
                : 'Drag cards or use arrows to change merge order, or drop more images here.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onRequestUploadMore}
            className="btn btn-secondary gap-1.5 px-3.5 py-2 text-xs"
          >
            <ImagePlus size={15} aria-hidden="true" />
            <span>+ Add Images</span>
          </button>
        </div>

        <SortableFileQueue
          files={files}
          onReorder={onFilesChange}
          onRemove={handleRemoveFile}
          onClear={handleClearFiles}
          showOrder={true}
          title="Merge Order"
        />

        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Live Preview
              </h3>
              {isDecoding && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  Decoding...
                </span>
              )}
            </div>

            {layoutResult.canvasWidth > 0 && layoutResult.canvasHeight > 0 && (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {layoutResult.canvasWidth} × {layoutResult.canvasHeight} px
              </span>
            )}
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

          <div
            className="flex min-h-[260px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 p-4 dark:border-slate-800"
            style={
              effectiveBackgroundColor === 'transparent'
                ? {
                    backgroundImage:
                      'linear-gradient(45deg, rgba(148,163,184,0.18) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.18) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.18) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.18) 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  }
                : undefined
            }
          >
            <canvas
              ref={previewCanvasRef}
              aria-label="Merged image live preview"
              className="max-h-[460px] max-w-full rounded shadow-sm"
            />
          </div>
        </div>
      </div>

      {/* Right column: Merge & Export Options Sidebar */}
      <aside className="card space-y-5">
        <div className="space-y-2">
          <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            Layout
          </span>
          <div className="grid grid-cols-2 gap-2">
            {LAYOUT_OPTIONS.map((option) => {
              const active = layout === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLayout(option.value)}
                  className={`flex flex-col items-start gap-0.5 rounded-xl border p-2.5 text-left transition-all ${
                    active
                      ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                      : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    {renderLayoutIcon(option.value)}
                    <span>{option.label}</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {option.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {layout === 'grid' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="merge-grid-columns"
                className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400"
              >
                Columns
              </label>
              <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                {columns}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="grid flex-1 grid-cols-4 gap-1.5">
                {[2, 3, 4, 5].map((colCount) => (
                  <button
                    key={colCount}
                    type="button"
                    aria-pressed={columns === colCount}
                    onClick={() => setColumns(colCount)}
                    className={`rounded-lg border py-1.5 text-xs font-bold transition-all ${
                      columns === colCount
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-primary/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {colCount}
                  </button>
                ))}
              </div>
              <input
                id="merge-grid-columns"
                type="number"
                min={1}
                max={12}
                value={columns}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isFinite(next) && next >= 1) {
                    setColumns(Math.min(12, Math.round(next)));
                  }
                }}
                className="input-control w-16 px-2.5 py-1.5 text-center text-xs font-bold tabular-nums"
              />
            </div>
          </div>
        )}

        {layout === 'photo-signature' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label
                htmlFor="merge-signature-overlap"
                className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400"
              >
                Signature Overlap
              </label>
              <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                {overlapPx} px
              </span>
            </div>
            <input
              id="merge-signature-overlap"
              type="range"
              min={0}
              max={60}
              step={1}
              value={overlapPx}
              onChange={(e) => setOverlapPx(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>
        )}

        <div className="space-y-2">
          <span className="block text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            Alignment
          </span>
          <div
            role="group"
            aria-label="Image alignment"
            className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            {ALIGN_OPTIONS.map((option) => {
              const active = align === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setAlign(option.value)}
                  className={`rounded-lg px-3 py-2 text-xs font-bold transition-all ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="merge-gap"
                className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Spacing
              </label>
              <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                {gap} px
              </span>
            </div>
            <input
              id="merge-gap"
              type="range"
              min={0}
              max={100}
              step={1}
              value={gap}
              onChange={(e) => setGap(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="merge-padding"
                className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Padding
              </label>
              <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                {padding} px
              </span>
            </div>
            <input
              id="merge-padding"
              type="range"
              min={0}
              max={120}
              step={1}
              value={padding}
              onChange={(e) => setPadding(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="merge-border-width"
              className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400"
            >
              Border
            </label>
            <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
              {borderWidth} px
            </span>
          </div>
          <div className="flex items-center gap-3">
            <input
              id="merge-border-width"
              type="range"
              min={0}
              max={40}
              step={1}
              value={borderWidth}
              onChange={(e) => setBorderWidth(Number(e.target.value))}
              className="flex-1 accent-primary"
            />
            <label className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <span className="sr-only">Border color</span>
              <input
                type="color"
                aria-label="Border color"
                value={borderColor}
                onChange={(e) => setBorderColor(e.target.value)}
                className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span className="uppercase">{borderColor}</span>
            </label>
          </div>
        </div>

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
              JPG does not support transparency; white or custom background is used.
            </p>
          )}
        </div>

        <div className="space-y-2">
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
                  onClick={() => handleFormatChange(option.value)}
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

        {isProcessing && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>Merging & encoding...</span>
              <span className="tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-primary transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
              />
            </div>
          </div>
        )}

        <div className="space-y-3 pt-1">
          <button
            type="button"
            disabled={isProcessing || !hasValidTargetSize}
            onClick={() => void handleExport()}
            className="btn btn-primary w-full gap-2"
          >
            {isProcessing ? (
              <>
                <Loader2 size={17} className="animate-spin" aria-hidden="true" />
                <span>Merging Images...</span>
              </>
            ) : (
              <>
                <Sparkles size={17} aria-hidden="true" />
                <span>Merge & Export</span>
              </>
            )}
          </button>

          {activeResult && (
            <div className="space-y-3">
              {isNativeApp ? (
                <button
                  type="button"
                  onClick={() => onNativeDownload(activeResult.url, downloadFileName)}
                  className="btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                >
                  <Download size={17} aria-hidden="true" />
                  <span>Download Merged {activeResult.extension.toUpperCase()}</span>
                </button>
              ) : (
                <a
                  href={activeResult.url}
                  download={downloadFileName}
                  className="btn btn-secondary w-full gap-2 border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                >
                  <Download size={17} aria-hidden="true" />
                  <span>Download Merged {activeResult.extension.toUpperCase()}</span>
                </a>
              )}

              <CompressionStatsBanner
                originalBytes={activeResult.originalBytes}
                outputBytes={activeResult.outputBytes}
                targetReached={activeResult.targetReached}
                targetKb={targetSizeEnabled ? targetKb : null}
              />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
