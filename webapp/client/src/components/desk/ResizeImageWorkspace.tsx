import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileImage, Plus, Trash2 } from 'lucide-react';
import { formatBytes } from '../../data/tools';
import {
  resizeImages,
  type ImageOutputFormat,
} from '../../lib/imageProcessing';
import type { PhysicalUnit } from '../../lib/imageToolsMath';
import { ToolSheet } from './ToolSheet';
import { PaperDropArea } from './PaperDropArea';
import { ProcessingTray } from './ProcessingTray';
import { InkStamp } from './InkStamp';
import {
  CompressionStatsBanner,
  TargetSizeControl,
} from '../image-tools/TargetSizeControl';

export interface ResizeImageWorkspaceProps {
  initialFiles: File[];
  dailyLimit: number;
  usedToday: number;
  onConsumeUsage: () => void;
  onBack: () => void;
  onDownload: (url: string, fileName: string) => void;
}

export function ResizeImageWorkspace({
  initialFiles,
  dailyLimit,
  usedToday,
  onConsumeUsage,
  onBack,
  onDownload,
}: ResizeImageWorkspaceProps) {
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [unit, setUnit] = useState<PhysicalUnit | '%'>('px');
  const [dpi, setDpi] = useState(300);
  const [lockAspect, setLockAspect] = useState(true);
  const [format, setFormat] = useState<ImageOutputFormat | 'original'>('original');
  const [targetSizeEnabled, setTargetSizeEnabled] = useState(false);
  const [targetKb, setTargetKb] = useState(200);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState('');
  const [resultExt, setResultExt] = useState('png');
  const [stats, setStats] = useState<{
    originalBytes: number;
    outputBytes: number;
    targetReached: boolean;
  } | null>(null);

  const addInputRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef('');

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const clearResult = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = '';
    }
    setResultUrl('');
    setStats(null);
  }, []);

  const handleFiles = (incoming: File[]) => {
    const valid = incoming.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name),
    );
    if (valid.length === 0) return;
    clearResult();
    setError(null);
    setFiles((prev) => [...prev, ...valid]);
  };

  const remainingRuns = Number.isFinite(dailyLimit)
    ? Math.max(0, dailyLimit - usedToday)
    : Infinity;

  const totalInputBytes = files.reduce((sum, f) => sum + f.size, 0);

  const handleResize = async () => {
    if (files.length === 0 || loading) return;
    if (usedToday >= dailyLimit) {
      setError(
        `Daily limit reached (${dailyLimit} of ${dailyLimit} used today).`,
      );
      return;
    }
    if (targetSizeEnabled && (!Number.isFinite(targetKb) || targetKb < 5)) {
      setError('Target size must be at least 5 KB.');
      return;
    }

    clearResult();
    setError(null);
    setLoading(true);
    setProgress(0);

    try {
      const parsedW = width.trim() === '' ? null : Number(width);
      const parsedH = height.trim() === '' ? null : Number(height);
      const res = await resizeImages(
        files,
        {
          width: parsedW,
          height: parsedH,
          unit,
          dpi: Number.isFinite(dpi) && dpi > 0 ? dpi : 300,
          lockAspect,
          format,
          targetBytes:
            targetSizeEnabled && Number.isFinite(targetKb) && targetKb >= 5
              ? Math.round(targetKb * 1024)
              : null,
        },
        setProgress,
      );
      urlRef.current = res.url;
      setResultUrl(res.url);
      setResultExt(res.extension);
      setStats({
        originalBytes: res.originalBytes,
        outputBytes: res.outputBytes,
        targetReached: res.targetReached,
      });
      onConsumeUsage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resize failed.');
    } finally {
      setLoading(false);
    }
  };

  const outName =
    files.length === 1
      ? `${files[0].name.replace(/\.[^/.]+$/, '')}-resized.${resultExt}`
      : `resized-images.${resultExt}`;

  return (
    <section className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <div className="mb-6">
        <button
          type="button"
          onClick={onBack}
          className="desk-btn desk-btn-ghost -ml-3 mb-3 px-3 text-sm"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          All tools
        </button>

        <div className="flex items-start gap-4">
          <div className="tool-sheet-trigger shrink-0 pt-0.5">
            <ToolSheet toolId="resize-image" size="lg" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
              Resize &amp; DPI
            </h1>
            <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-[var(--ink-muted)]">
              Resize images by pixels, percentage, or physical units (mm, cm, in) with embedded DPI metadata.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0 space-y-5">
          {files.length === 0 ? (
            <PaperDropArea
              accept=".png,.jpg,.jpeg,.webp"
              multiple
              onFiles={handleFiles}
              headline="Drop images to resize"
              hint="Supports PNG, JPG, and WebP. Processed locally in your browser."
              buttonLabel="Choose images"
            />
          ) : (
            <div className="paper-sheet p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--desk-rule)] pb-3">
                <h2 className="text-base font-semibold text-[var(--ink-text)] tabular-nums">
                  Images queued ({files.length})
                </h2>
                <div className="flex items-center gap-2">
                  <input
                    ref={addInputRef}
                    id="resize-add-images"
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    multiple
                    aria-label="Add more images"
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files) handleFiles(Array.from(e.target.files));
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addInputRef.current?.click()}
                    className="desk-btn desk-btn-secondary px-3 text-sm"
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add more
                  </button>
                </div>
              </div>
              <ul className="space-y-2">
                {files.map((file, idx) => (
                  <li
                    key={`${file.name}-${idx}`}
                    className="flex items-center gap-3 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-3 py-2.5"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper)] text-[var(--ink-primary)]">
                      <FileImage size={18} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[var(--ink-text)]">
                        {file.name}
                      </p>
                      <p className="text-xs text-[var(--ink-subtle)] tabular-nums">
                        {formatBytes(file.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => {
                        clearResult();
                        setFiles((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      className="desk-btn desk-btn-danger h-11 w-11 px-0"
                    >
                      <Trash2 size={18} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {loading && (
            <ProcessingTray label="Resizing images" progress={progress} />
          )}

          {!loading && resultUrl && stats && (
            <div className="space-y-4">
              <CompressionStatsBanner
                originalBytes={stats.originalBytes}
                outputBytes={stats.outputBytes}
                targetReached={stats.targetReached}
                targetKb={targetSizeEnabled ? targetKb : null}
              />
              <InkStamp
                stamp="Resized"
                headline="Your resized output is ready."
                beforeBytes={totalInputBytes}
                afterBytes={stats.outputBytes}
                fileName={outName}
                downloadUrl={resultUrl}
                onDownload={() => onDownload(resultUrl, outName)}
                onReset={() => {
                  clearResult();
                  setFiles([]);
                }}
              />
            </div>
          )}
        </div>

        <aside className="paper-sheet space-y-4 p-5 lg:sticky lg:top-20">
          <h2 className="text-base font-semibold text-[var(--ink-text)]">
            Dimensions &amp; DPI
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="resize-w" className="mb-1 block text-xs font-semibold text-[var(--ink-text)]">
                Width
              </label>
              <input
                id="resize-w"
                type="number"
                min="1"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                placeholder="Auto"
                className="desk-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="resize-h" className="mb-1 block text-xs font-semibold text-[var(--ink-text)]">
                Height
              </label>
              <input
                id="resize-h"
                type="number"
                min="1"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                placeholder="Auto"
                className="desk-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="resize-unit" className="mb-1 block text-xs font-semibold text-[var(--ink-text)]">
                Unit
              </label>
              <select
                id="resize-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as PhysicalUnit | '%')}
                className="desk-input"
              >
                <option value="px">Pixels (px)</option>
                <option value="%">Percent (%)</option>
                <option value="mm">Millimeters (mm)</option>
                <option value="cm">Centimeters (cm)</option>
                <option value="in">Inches (in)</option>
              </select>
            </div>
            <div>
              <label htmlFor="resize-dpi" className="mb-1 block text-xs font-semibold text-[var(--ink-text)]">
                DPI
              </label>
              <input
                id="resize-dpi"
                type="number"
                min="72"
                max="1200"
                value={dpi}
                onChange={(e) => setDpi(Number(e.target.value))}
                className="desk-input tabular-nums"
              />
            </div>
          </div>

          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-[var(--ink-text)]">
            <input
              type="checkbox"
              checked={lockAspect}
              onChange={(e) => setLockAspect(e.target.checked)}
              className="h-4 w-4 accent-[var(--ink-primary)]"
            />
            Keep aspect ratio
          </label>

          <div>
            <label htmlFor="resize-format" className="mb-1 block text-xs font-semibold text-[var(--ink-text)]">
              Output format
            </label>
            <select
              id="resize-format"
              value={format}
              onChange={(e) =>
                setFormat(e.target.value as ImageOutputFormat | 'original')
              }
              className="desk-input"
            >
              <option value="original">Keep original</option>
              <option value="jpeg">JPG</option>
              <option value="png">PNG</option>
              <option value="webp">WebP</option>
            </select>
          </div>

          <TargetSizeControl
            enabled={targetSizeEnabled}
            onToggleEnabled={setTargetSizeEnabled}
            targetKb={targetKb}
            onChangeTargetKb={setTargetKb}
            presetLabel="Dimensions only"
          />

          <button
            type="button"
            disabled={files.length === 0 || loading}
            onClick={handleResize}
            className="desk-btn desk-btn-primary w-full"
          >
            {loading ? `Resizing… ${Math.round(progress)}%` : 'Run Resize & DPI'}
          </button>

          <p className="text-xs text-[var(--ink-subtle)] tabular-nums">
            {Number.isFinite(dailyLimit)
              ? `${remainingRuns} of ${dailyLimit} runs left today · Stays on your device.`
              : 'Offline desktop mode · Unlimited local runs.'}
          </p>

          {error && (
            <div
              role="alert"
              className="rounded-[var(--radius-paper)] border-l-2 border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3 py-2 text-sm text-[var(--pencil-red-text)]"
            >
              {error}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
