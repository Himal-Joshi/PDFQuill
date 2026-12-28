import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileImage,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import html2pdf from 'html2pdf.js';
import { PDFDocument } from 'pdf-lib';
import { formatBytes, getToolById, type ToolId } from '../../data/tools';
import {
  addPageNumbers,
  compressImages,
  compressPdf,
  flattenPdf,
  imagesToPdf,
  organizePdf,
  pdfToImages,
  protectPdf,
  rotatePdf,
  splitPdf,
  unlockPdf,
  watermarkPdf,
  type ConversionResult,
} from '../../lib/pdfProcessing';
import {
  convertImageFormat,
  removeBackground,
  svgToPng,
  type ImageRemovalPreview,
} from '../../lib/imageProcessing';
import {
  ocrExtractText,
  ocrMakeSearchable,
  type OcrProgress,
  type OcrTextResult,
} from '../../lib/ocrProcessing';
import { pdfToMarkdown, type MarkdownResult } from '../../lib/pdfToMdProcessing';
import {
  generateThumbnails,
  getPageImage,
  type PageThumbnail,
} from '../../lib/pdfThumbnails';
import { ToolSheet } from './ToolSheet';
import { PaperDropArea } from './PaperDropArea';
import { DeskDialog } from './DeskDialog';
import { ProcessingTray } from './ProcessingTray';
import { InkStamp } from './InkStamp';
import { MarginNoteTooltip } from './MarginNoteTooltip';
import { ToolOptionsPanel, type OptionsPanelToolId } from './ToolOptionsPanel';
import {
  BackgroundRemovalResults,
  MarkdownResultCard,
  OcrExtractResultCard,
  SplitColorResults,
} from './ToolResults';
import type { ToastItem } from './PaperToast';

export interface ToolWorkspaceProps {
  toolId: OptionsPanelToolId;
  initialFiles: File[];
  user: { email: string; token: string } | null;
  dailyLimit: number;
  usedToday: number;
  onConsumeUsage: () => void;
  onBack: () => void;
  onNavigate: (path: string) => void;
  onToast: (toast: ToastItem) => void;
  onDownload: (url: string, fileName: string) => void;
}

const NON_PDF_PREVIEW_TOOLS = new Set<ToolId>([
  'convert',
  'compress-image',
  'remove-bg',
  'svg-to-png',
  'jpg-to-png',
  'png-to-jpg',
  'image-to-webp',
  'webp-to-jpg',
  'html-to-pdf',
]);

const STAMP_LABELS: Partial<Record<Exclude<ToolId, 'merge'>, string>> = {
  split: 'Split',
  compress: 'Compressed',
  rotate: 'Rotated',
  watermark: 'Stamped',
  'page-numbers': 'Numbered',
  organize: 'Organized',
  'flatten-pdf': 'Flattened',
  'protect-pdf': 'Locked',
  'unlock-pdf': 'Unlocked',
  convert: 'Converted',
  'pdf-to-image': 'Exported',
  'compress-image': 'Compressed',
  'remove-bg': 'Cut out',
  ocr: 'Searchable',
  'html-to-pdf': 'Converted',
  'svg-to-png': 'Exported',
  'jpg-to-png': 'Converted',
  'png-to-jpg': 'Converted',
  'image-to-webp': 'Converted',
  'webp-to-jpg': 'Converted',
};

function matchesAccept(file: File, accept: string): boolean {
  const allowed = accept
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length === 0) return true;
  const lowerName = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return allowed.some((rule) => {
    if (rule.startsWith('.')) return lowerName.endsWith(rule);
    return mime === rule;
  });
}

function buildOutputFileName(toolId: ToolId, files: File[], ext: string): string {
  const first = files[0]?.name.replace(/\.[^/.]+$/, '') || 'document';
  const cleanExt = ext.replace(/^\./, '') || 'pdf';
  if (toolId === 'convert') return 'images.pdf';
  if (toolId === 'html-to-pdf') return `${files[0] ? first : 'document'}.pdf`;
  return `${first}-${toolId}.${cleanExt}`;
}

export function ToolWorkspace({
  toolId,
  initialFiles,
  user,
  dailyLimit,
  usedToday,
  onConsumeUsage,
  onBack,
  onNavigate,
  onToast,
  onDownload,
}: ToolWorkspaceProps) {
  const tool = getToolById(toolId)!;
  const supportsThumbnails = !NON_PDF_PREVIEW_TOOLS.has(toolId);

  const [files, setFiles] = useState<File[]>(() =>
    initialFiles.filter((f) => matchesAccept(f, tool.accept)),
  );
  const [dropError, setDropError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);

  // Tool options
  const [splitMode, setSplitMode] = useState<'all' | 'range' | 'color'>('all');
  const [compressLevel, setCompressLevel] = useState<'low' | 'medium' | 'high'>('medium');
  const [pageRange, setPageRange] = useState('');
  const [rotation, setRotation] = useState(90);
  const [rotationMode, setRotationMode] = useState<'all' | 'specific'>('all');
  const [rotationPages, setRotationPages] = useState('');
  const [watermarkMode, setWatermarkMode] = useState<'text' | 'image'>('text');
  const [watermarkText, setWatermarkText] = useState('DRAFT');
  const [watermarkImage, setWatermarkImage] = useState<File | null>(null);
  const [organizeAction, setOrganizeAction] = useState<'reorder' | 'delete'>('reorder');
  const [imageQuality, setImageQuality] = useState(0.75);
  const [imageScale, setImageScale] = useState(1.0);
  const [ocrLanguage, setOcrLanguage] = useState('eng');
  const [ocrAutoRotate, setOcrAutoRotate] = useState(true);
  const [ocrDetectQr, setOcrDetectQr] = useState(true);
  const [ocrExtractTables, setOcrExtractTables] = useState(true);
  const [htmlContent, setHtmlContent] = useState('');
  const [pdfPassword, setPdfPassword] = useState('');

  // Progress & results
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [downloadUrl, setDownloadUrl] = useState('');
  const [downloadUrls, setDownloadUrls] = useState<{ url: string; name: string }[]>([]);
  const [downloadExtension, setDownloadExtension] = useState('pdf');
  const [resultBytes, setResultBytes] = useState<number | null>(null);
  const [resultInputBytes, setResultInputBytes] = useState<number | null>(null);
  const [ocrTextResult, setOcrTextResult] = useState<OcrTextResult | null>(null);
  const [markdownResult, setMarkdownResult] = useState<MarkdownResult | null>(null);
  const [processedPreviews, setProcessedPreviews] = useState<ImageRemovalPreview[]>([]);

  // Thumbnails & page preview dialog
  const [thumbnails, setThumbnails] = useState<PageThumbnail[]>([]);
  const [loadingThumbnails, setLoadingThumbnails] = useState(false);
  const [previewState, setPreviewState] = useState<{
    index: number;
    rect: DOMRect | null;
  } | null>(null);
  const [highResPreview, setHighResPreview] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [draggingThumbIndex, setDraggingThumbIndex] = useState<number | null>(null);
  const [dragOverThumbIndex, setDragOverThumbIndex] = useState<number | null>(null);

  const addInputRef = useRef<HTMLInputElement>(null);
  const resultUrlRef = useRef<string>('');
  const multiUrlsRef = useRef<{ url: string; name: string }[]>([]);
  const previewsRef = useRef<ImageRemovalPreview[]>([]);

  const revokeOutputs = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = '';
    }
    multiUrlsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    multiUrlsRef.current = [];
    previewsRef.current.forEach((p) => {
      URL.revokeObjectURL(p.originalUrl);
      URL.revokeObjectURL(p.processedUrl);
    });
    previewsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      revokeOutputs();
    };
  }, [revokeOutputs]);

  const clearResults = useCallback(() => {
    revokeOutputs();
    setDownloadUrl('');
    setDownloadUrls([]);
    setResultBytes(null);
    setResultInputBytes(null);
    setOcrTextResult(null);
    setMarkdownResult(null);
    setProcessedPreviews([]);
    setOcrProgress(null);
    setProgress(0);
  }, [revokeOutputs]);

  // Generate page thumbnails for single-file PDF tools
  useEffect(() => {
    if (!supportsThumbnails || files.length === 0) {
      return;
    }
    const targetFile = files[0];
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setLoadingThumbnails(true);
    });
    generateThumbnails(targetFile, 160)
      .then((thumbs) => {
        if (!cancelled) setThumbnails(thumbs);
      })
      .catch(() => {
        if (!cancelled) setThumbnails([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingThumbnails(false);
      });
    return () => {
      cancelled = true;
    };
  }, [files, supportsThumbnails]);

  // Fetch high-res image when page preview dialog opens or steps pages
  useEffect(() => {
    if (previewState === null || !files[0] || !thumbnails[previewState.index]) {
      return;
    }
    let active = true;
    const pageNumber = thumbnails[previewState.index].pageNumber;
    const file = files[0];
    Promise.resolve().then(() => {
      if (active) setLoadingPreview(true);
    });
    getPageImage(file, pageNumber, 1400)
      .then((url) => {
        if (active) setHighResPreview(url);
      })
      .catch(() => {
        // Fallback to thumbnail already rendered
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [previewState, files, thumbnails]);

  const addFiles = useCallback(
    (incoming: File[]) => {
      const accepted = incoming.filter((f) => matchesAccept(f, tool.accept));
      const rejected = incoming.filter((f) => !matchesAccept(f, tool.accept));

      if (rejected.length > 0) {
        setDropError(
          `Skipped ${rejected[0].name}${
            rejected.length > 1 ? ` and ${rejected.length - 1} more` : ''
          }. ${tool.label} accepts ${tool.accept}.`,
        );
      } else {
        setDropError(null);
      }

      if (accepted.length === 0) return;
      clearResults();
      setError(null);
      setThumbnails([]);
      if (tool.multiple) {
        setFiles((prev) => [...prev, ...accepted]);
      } else {
        setFiles([accepted[0]]);
      }
    },
    [tool.accept, tool.label, tool.multiple, clearResults],
  );

  const removeFile = useCallback(
    (index: number) => {
      const removed = files[index];
      if (!removed) return;
      clearResults();
      setThumbnails([]);
      setFiles((prev) => prev.filter((_, i) => i !== index));
      onToast({
        id: `undo-file-${index}-${Date.now()}`,
        message: `Removed ${removed.name}`,
        tone: 'info',
        durationMs: 5000,
        actionLabel: 'Undo',
        onAction: () => {
          setFiles((prev) => {
            if (tool.multiple) {
              const next = [...prev];
              next.splice(Math.min(index, next.length), 0, removed);
              return next;
            }
            return [removed];
          });
        },
      });
    },
    [files, clearResults, onToast, tool.multiple],
  );

  const moveThumbnail = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= thumbnails.length ||
        toIndex >= thumbnails.length
      ) {
        return;
      }
      const next = [...thumbnails];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setThumbnails(next);
      if (toolId === 'organize' && organizeAction === 'reorder') {
        setPageRange(next.map((t) => t.pageNumber).join(','));
      }
    },
    [thumbnails, toolId, organizeAction],
  );

  const handleThumbDragStart = (e: DragEvent<HTMLLIElement>, index: number) => {
    setDraggingThumbIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleThumbDrop = (e: DragEvent<HTMLLIElement>, targetIndex: number) => {
    e.preventDefault();
    const fromIndex = draggingThumbIndex ?? Number(e.dataTransfer.getData('text/plain'));
    setDraggingThumbIndex(null);
    setDragOverThumbIndex(null);
    if (Number.isFinite(fromIndex)) {
      moveThumbnail(fromIndex, targetIndex);
    }
  };

  const handleDownloadText = useCallback(
    (content: string, mime: string, name: string) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      Promise.resolve(onDownload(url, name)).finally(() => {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    },
    [onDownload],
  );

  const handleDownloadSinglePagePdf = async () => {
    if (previewState === null || !files[0] || !thumbnails[previewState.index]) return;
    const pageNum = thumbnails[previewState.index].pageNumber;
    try {
      const bytes = await files[0].arrayBuffer();
      const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const out = await PDFDocument.create();
      const [copied] = await out.copyPages(source, [pageNum - 1]);
      out.addPage(copied);
      const pdfBytes = await out.save();
      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      await onDownload(url, `page-${pageNum}-${files[0].name}`);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export this page.');
    }
  };

  const handleDownloadSinglePagePng = async () => {
    if (previewState === null || !files[0] || !thumbnails[previewState.index]) return;
    const pageNum = thumbnails[previewState.index].pageNumber;
    try {
      const dataUrl = highResPreview || (await getPageImage(files[0], pageNum, 2000));
      onDownload(dataUrl, `page-${pageNum}-${files[0].name.replace(/\.[^/.]+$/, '')}.png`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export this page image.');
    }
  };

  const totalInputBytes = files.reduce((sum, f) => sum + f.size, 0);
  const remainingRuns = Number.isFinite(dailyLimit)
    ? Math.max(0, dailyLimit - usedToday)
    : Infinity;

  const hasRequiredInput =
    files.length > 0 || (toolId === 'html-to-pdf' && htmlContent.trim().length > 0);
  const needsPageRange =
    toolId === 'organize'
      ? pageRange.trim().length === 0
      : toolId === 'split' && splitMode === 'range'
        ? pageRange.trim().length === 0
        : toolId === 'rotate' && rotationMode === 'specific'
          ? rotationPages.trim().length === 0
          : false;
  const needsPassword =
    (toolId === 'protect-pdf' || toolId === 'unlock-pdf') && pdfPassword.length === 0;
  const needsWatermarkImg =
    toolId === 'watermark' && watermarkMode === 'image' && !watermarkImage;
  const blockedBySplitColorAuth = toolId === 'split' && splitMode === 'color' && !user;

  const canProcess =
    !loading &&
    hasRequiredInput &&
    !needsPageRange &&
    !needsPassword &&
    !needsWatermarkImg &&
    !blockedBySplitColorAuth;

  const processFile = async () => {
    if (!canProcess) return;

    if (usedToday >= dailyLimit) {
      setError(
        `Daily limit reached (${dailyLimit} of ${dailyLimit} used today). ${
          user
            ? 'Your limit resets tomorrow.'
            : 'Sign in with Google to raise it to 10 runs per day, or come back tomorrow.'
        }`,
      );
      return;
    }

    clearResults();
    setError(null);
    setLoading(true);
    setProgress(0);

    try {
      let resultUrl: string | { url: string; name: string }[] = '';
      let ext = 'pdf';

      if (toolId === 'split') {
        resultUrl = await splitPdf(files[0], splitMode, pageRange, setProgress);
        if (typeof resultUrl === 'string') {
          ext = splitMode === 'range' ? 'pdf' : 'zip';
        }
      } else if (toolId === 'compress') {
        resultUrl = await compressPdf(files[0], compressLevel, setProgress);
      } else if (toolId === 'rotate') {
        resultUrl = await rotatePdf(files[0], rotation, rotationMode, rotationPages, setProgress);
      } else if (toolId === 'watermark') {
        resultUrl = await watermarkPdf(
          files[0],
          watermarkMode,
          watermarkText,
          watermarkImage,
          setProgress,
        );
      } else if (toolId === 'page-numbers') {
        resultUrl = await addPageNumbers(files[0], setProgress);
      } else if (toolId === 'organize') {
        resultUrl = await organizePdf(files[0], organizeAction, pageRange, setProgress);
      } else if (toolId === 'convert') {
        resultUrl = await imagesToPdf(files, setProgress);
      } else if (toolId === 'pdf-to-image') {
        const res: ConversionResult = await pdfToImages(files[0], setProgress);
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'compress-image') {
        const res: ConversionResult = await compressImages(
          files,
          imageQuality,
          imageScale,
          setProgress,
        );
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'svg-to-png') {
        const res = await svgToPng(files, imageScale, setProgress);
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'jpg-to-png') {
        const res = await convertImageFormat(files, 'png', undefined, setProgress);
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'png-to-jpg') {
        const res = await convertImageFormat(
          files,
          'jpeg',
          { quality: imageQuality },
          setProgress,
        );
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'image-to-webp') {
        const res = await convertImageFormat(
          files,
          'webp',
          { quality: imageQuality },
          setProgress,
        );
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'webp-to-jpg') {
        const res = await convertImageFormat(
          files,
          'jpeg',
          { quality: imageQuality },
          setProgress,
        );
        resultUrl = res.url;
        ext = res.extension;
      } else if (toolId === 'remove-bg') {
        const res = await removeBackground(files, setProgress);
        resultUrl = res.url;
        ext = res.extension;
        previewsRef.current = res.previews;
        setProcessedPreviews(res.previews);
      } else if (toolId === 'ocr') {
        resultUrl = await ocrMakeSearchable(
          files[0],
          {
            language: ocrLanguage,
            autoRotate: ocrAutoRotate,
            detectQr: ocrDetectQr,
            extractTables: ocrExtractTables,
          },
          (p) => {
            setOcrProgress(p);
            setProgress(p.percent);
          },
        );
      } else if (toolId === 'ocr-extract') {
        const res = await ocrExtractText(
          files[0],
          {
            language: ocrLanguage,
            autoRotate: ocrAutoRotate,
            detectQr: ocrDetectQr,
            extractTables: ocrExtractTables,
          },
          (p) => {
            setOcrProgress(p);
            setProgress(p.percent);
          },
        );
        setOcrTextResult(res);
      } else if (toolId === 'flatten-pdf') {
        resultUrl = await flattenPdf(files[0], setProgress);
      } else if (toolId === 'protect-pdf') {
        resultUrl = await protectPdf(files[0], pdfPassword);
        setProgress(100);
      } else if (toolId === 'unlock-pdf') {
        resultUrl = await unlockPdf(files[0], pdfPassword);
        setProgress(100);
      } else if (toolId === 'html-to-pdf') {
        const content = files.length > 0 ? await files[0].text() : htmlContent;
        if (!content.trim()) throw new Error('Enter HTML markup or upload an HTML file first.');
        const el = document.createElement('div');
        el.innerHTML = content;
        const blob: Blob = await html2pdf().from(el).output('blob');
        resultUrl = URL.createObjectURL(blob);
        setProgress(100);
      } else if (toolId === 'pdf-to-markdown') {
        const res = await pdfToMarkdown(files[0]);
        setMarkdownResult(res);
        setProgress(100);
      }

      setDownloadExtension(ext);
      setResultInputBytes(totalInputBytes > 0 ? totalInputBytes : null);

      if (Array.isArray(resultUrl)) {
        multiUrlsRef.current = resultUrl;
        setDownloadUrls(resultUrl);
      } else if (resultUrl) {
        resultUrlRef.current = resultUrl;
        setDownloadUrl(resultUrl);
        try {
          const blob = await fetch(resultUrl).then((r) => r.blob());
          setResultBytes(blob.size);
        } catch {
          setResultBytes(null);
        }
      }

      onConsumeUsage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong while processing.');
    } finally {
      setLoading(false);
    }
  };

  const outputFileName = buildOutputFileName(toolId, files, downloadExtension);
  const progressLabel = ocrProgress
    ? `${ocrProgress.phase === 'rendering' ? 'Rendering' : ocrProgress.phase === 'recognizing' ? 'Reading text on' : 'Building'} page ${ocrProgress.currentPage} of ${ocrProgress.totalPages}`
    : `Processing ${tool.shortLabel.toLowerCase()}`;

  const showsIndeterminateNote =
    toolId === 'protect-pdf' ||
    toolId === 'unlock-pdf' ||
    toolId === 'html-to-pdf' ||
    toolId === 'pdf-to-markdown';

  const activePreviewThumb = previewState !== null ? thumbnails[previewState.index] : undefined;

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
            <ToolSheet toolId={toolId} size="lg" />
          </div>
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
              {tool.label}
              {tool.usesServerEndpoint && (
                <span className="rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-2 py-0.5 font-sans text-xs font-medium text-[var(--ink-subtle)]">
                  Uses server
                </span>
              )}
            </h1>
            <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-[var(--ink-muted)]">
              {tool.description}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0 space-y-5">
          {files.length === 0 ? (
            <PaperDropArea
              accept={tool.accept}
              multiple={Boolean(tool.multiple)}
              onFiles={addFiles}
              headline={
                tool.multiple
                  ? `Drop files for ${tool.label}`
                  : toolId === 'html-to-pdf'
                    ? 'Drop an HTML file, or paste markup on the right'
                    : `Drop a file for ${tool.label}`
              }
              hint={`Accepts ${tool.accept}.${
                tool.usesServerEndpoint
                  ? ' Up to 4.5 MB, sent to /api/pdf_to_md.'
                  : ' Processed locally in your browser.'
              }`}
              buttonLabel={tool.multiple ? 'Choose files' : 'Choose file'}
              error={dropError}
            />
          ) : (
            <div className="paper-sheet p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--desk-rule)] pb-3">
                <h2 className="text-base font-semibold text-[var(--ink-text)] tabular-nums">
                  {tool.multiple
                    ? `Files queued (${files.length})`
                    : 'Selected file'}
                </h2>
                <div className="flex items-center gap-2">
                  <input
                    ref={addInputRef}
                    id={`tool-add-file-${toolId}`}
                    type="file"
                    accept={tool.accept}
                    multiple={Boolean(tool.multiple)}
                    aria-label={tool.multiple ? 'Add more files' : 'Replace file'}
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        addFiles(Array.from(e.target.files));
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => addInputRef.current?.click()}
                    className="desk-btn desk-btn-secondary px-3 text-sm"
                  >
                    <Plus size={16} aria-hidden="true" />
                    {tool.multiple ? 'Add files' : 'Replace'}
                  </button>
                  {files.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        clearResults();
                        setThumbnails([]);
                        setFiles([]);
                      }}
                      className="desk-btn desk-btn-danger px-3 text-sm"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              </div>

              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {files.map((file, index) => (
                    <motion.li
                      key={`${file.name}-${file.size}-${index}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{
                        opacity: 0,
                        scale: 0.92,
                        rotate: -2,
                        transition: { duration: 0.18 },
                      }}
                      className="flex items-center gap-3 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-3 py-2.5"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper)] text-[var(--ink-primary)]">
                        {file.type.startsWith('image/') ? (
                          <FileImage size={18} aria-hidden="true" />
                        ) : (
                          <FileText size={18} aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[var(--ink-text)]">
                          {file.name}
                        </p>
                        <p className="text-xs text-[var(--ink-subtle)] tabular-nums">
                          {formatBytes(file.size)}
                          {supportsThumbnails && index === 0 && thumbnails.length > 0
                            ? ` · ${thumbnails.length} ${thumbnails.length === 1 ? 'page' : 'pages'}`
                            : ''}
                        </p>
                      </div>
                      <MarginNoteTooltip note="Remove (Undo 5s)" side="top">
                        <button
                          type="button"
                          onClick={() => removeFile(index)}
                          aria-label={`Remove ${file.name}`}
                          className="desk-btn desk-btn-danger h-11 w-11 px-0"
                        >
                          <Trash2 size={18} aria-hidden="true" />
                        </button>
                      </MarginNoteTooltip>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>

              {dropError && (
                <p
                  role="alert"
                  className="mt-3 rounded-[var(--radius-paper)] border-l-2 border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3 py-2 text-xs text-[var(--pencil-red-text)]"
                >
                  {dropError}
                </p>
              )}
            </div>
          )}

          {/* Page thumbnails strip for single-PDF tools */}
          {supportsThumbnails && files.length > 0 && (
            <div className="paper-sheet p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--ink-text)]">
                  Page preview
                </h2>
                {toolId === 'organize' && organizeAction === 'reorder' && thumbnails.length > 1 && (
                  <p className="text-xs font-medium text-[var(--ink-primary)]">
                    Drag pages or use arrow buttons to reorder
                  </p>
                )}
              </div>

              {loadingThumbnails ? (
                <p className="py-6 text-sm text-[var(--ink-subtle)]">Reading page thumbnails…</p>
              ) : thumbnails.length === 0 ? (
                <p className="py-4 text-sm text-[var(--ink-subtle)]">
                  Preview unavailable for this file (it may be encrypted).
                </p>
              ) : (
                <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
                  {thumbnails.map((thumb, idx) => {
                    const isReorderable = toolId === 'organize' && organizeAction === 'reorder';
                    const isDropTarget =
                      dragOverThumbIndex === idx && draggingThumbIndex !== idx;
                    return (
                      <li
                        key={`${thumb.pageNumber}-${idx}`}
                        draggable={isReorderable}
                        onDragStart={(e) =>
                          isReorderable && handleThumbDragStart(e, idx)
                        }
                        onDragOver={(e) => {
                          if (!isReorderable) return;
                          e.preventDefault();
                          setDragOverThumbIndex(idx);
                        }}
                        onDrop={(e) => isReorderable && handleThumbDrop(e, idx)}
                        onDragEnd={() => {
                          setDraggingThumbIndex(null);
                          setDragOverThumbIndex(null);
                        }}
                        className={[
                          'flex flex-col gap-1.5 rounded-[var(--radius-paper)] border p-1.5 transition-colors',
                          isDropTarget
                            ? 'border-[var(--ink-primary)] bg-[var(--highlighter-soft)]'
                            : 'border-[var(--paper-edge)] bg-[var(--paper-tint)]',
                        ].join(' ')}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            setHighResPreview(null);
                            setPreviewState({
                              index: idx,
                              rect: e.currentTarget.getBoundingClientRect(),
                            });
                          }}
                          aria-label={`Preview page ${thumb.pageNumber}`}
                          className="relative aspect-[3/4] w-full overflow-hidden rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper)] shadow-[var(--shadow-paper)] transition-shadow hover:shadow-[var(--shadow-paper-lifted)]"
                        >
                          <img
                            src={thumb.dataUrl}
                            alt=""
                            className="h-full w-full object-contain"
                          />
                        </button>
                        <div className="flex items-center justify-between gap-1 px-0.5">
                          <span className="text-xs font-semibold text-[var(--ink-subtle)] tabular-nums">
                            p.{thumb.pageNumber}
                          </span>
                          {isReorderable && thumbnails.length > 1 && (
                            <div className="flex items-center">
                              <button
                                type="button"
                                onClick={() => moveThumbnail(idx, idx - 1)}
                                disabled={idx === 0}
                                aria-label={`Move page ${thumb.pageNumber} earlier`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] text-[var(--ink-subtle)] hover:bg-[var(--desk-sunk)] hover:text-[var(--ink-text)] disabled:opacity-30"
                              >
                                <ChevronLeft size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveThumbnail(idx, idx + 1)}
                                disabled={idx === thumbnails.length - 1}
                                aria-label={`Move page ${thumb.pageNumber} later`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-[4px] text-[var(--ink-subtle)] hover:bg-[var(--desk-sunk)] hover:text-[var(--ink-text)] disabled:opacity-30"
                              >
                                <ChevronRight size={14} aria-hidden="true" />
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* Processing state */}
          {loading && (
            showsIndeterminateNote ? (
              <div
                role="status"
                aria-live="polite"
                className="paper-sheet border-l-[3px] border-[var(--ink-primary)] p-5"
              >
                <p className="text-sm font-semibold text-[var(--ink-text)]">
                  Working on {tool.label}…
                </p>
                <p className="mt-1 text-xs text-[var(--ink-subtle)]">
                  {tool.usesServerEndpoint
                    ? 'Waiting for /api/pdf_to_md response.'
                    : 'This operation finishes in one local pass without intermediate steps.'}
                </p>
              </div>
            ) : (
              <ProcessingTray
                label={progressLabel}
                progress={progress}
                processedCount={ocrProgress?.currentPage}
                totalCount={ocrProgress?.totalPages}
              />
            )
          )}

          {/* Tool-specific results */}
          {!loading && downloadUrls.length > 0 && (
            <SplitColorResults
              items={downloadUrls}
              onDownload={onDownload}
              onReset={() => {
                clearResults();
                setFiles([]);
                setThumbnails([]);
              }}
            />
          )}

          {!loading && toolId === 'remove-bg' && downloadUrl && processedPreviews.length > 0 && (
            <BackgroundRemovalResults
              previews={processedPreviews}
              downloadUrl={downloadUrl}
              fileName={outputFileName}
              beforeBytes={resultInputBytes ?? undefined}
              afterBytes={resultBytes ?? undefined}
              onDownload={onDownload}
              onReset={() => {
                clearResults();
                setFiles([]);
              }}
            />
          )}

          {!loading && toolId !== 'remove-bg' && downloadUrl && downloadUrls.length === 0 && (
            <InkStamp
              stamp={STAMP_LABELS[toolId] ?? 'Done'}
              headline={`${tool.label} finished.`}
              beforeBytes={resultInputBytes ?? undefined}
              afterBytes={resultBytes ?? undefined}
              fileName={outputFileName}
              downloadUrl={downloadUrl}
              onDownload={() => onDownload(downloadUrl, outputFileName)}
              onReset={() => {
                clearResults();
                setFiles([]);
                setThumbnails([]);
              }}
            />
          )}

          {!loading && ocrTextResult && (
            <OcrExtractResultCard
              result={ocrTextResult}
              baseName={files[0]?.name.replace(/\.[^/.]+$/, '') || 'ocr-output'}
              onDownloadText={handleDownloadText}
              onToast={onToast}
              onReset={() => {
                clearResults();
                setFiles([]);
                setThumbnails([]);
              }}
            />
          )}

          {!loading && markdownResult && (
            <MarkdownResultCard
              result={markdownResult}
              baseName={files[0]?.name.replace(/\.[^/.]+$/, '') || 'document'}
              onDownloadText={handleDownloadText}
              onToast={onToast}
              onReset={() => {
                clearResults();
                setFiles([]);
                setThumbnails([]);
              }}
            />
          )}
        </div>

        {/* Sticky options & summary sheet */}
        <aside
          className="paper-sheet p-5 lg:sticky lg:top-20"
          aria-label={`${tool.label} options`}
        >
          <h2 className="text-base font-semibold text-[var(--ink-text)]">
            Options &amp; summary
          </h2>

          <div className="mt-4">
            <ToolOptionsPanel
              toolId={toolId}
              files={files}
              user={user}
              onNavigate={onNavigate}
              splitMode={splitMode}
              setSplitMode={setSplitMode}
              pageRange={pageRange}
              setPageRange={setPageRange}
              compressLevel={compressLevel}
              setCompressLevel={setCompressLevel}
              rotation={rotation}
              setRotation={setRotation}
              rotationMode={rotationMode}
              setRotationMode={setRotationMode}
              rotationPages={rotationPages}
              setRotationPages={setRotationPages}
              watermarkMode={watermarkMode}
              setWatermarkMode={setWatermarkMode}
              watermarkText={watermarkText}
              setWatermarkText={setWatermarkText}
              watermarkImage={watermarkImage}
              setWatermarkImage={setWatermarkImage}
              organizeAction={organizeAction}
              setOrganizeAction={setOrganizeAction}
              imageQuality={imageQuality}
              setImageQuality={setImageQuality}
              imageScale={imageScale}
              setImageScale={setImageScale}
              ocrLanguage={ocrLanguage}
              setOcrLanguage={setOcrLanguage}
              ocrAutoRotate={ocrAutoRotate}
              setOcrAutoRotate={setOcrAutoRotate}
              ocrDetectQr={ocrDetectQr}
              setOcrDetectQr={setOcrDetectQr}
              ocrExtractTables={ocrExtractTables}
              setOcrExtractTables={setOcrExtractTables}
              htmlContent={htmlContent}
              setHtmlContent={setHtmlContent}
              pdfPassword={pdfPassword}
              setPdfPassword={setPdfPassword}
            />
          </div>

          <button
            type="button"
            onClick={processFile}
            disabled={!canProcess}
            className="desk-btn desk-btn-primary mt-5 w-full"
          >
            {loading
              ? showsIndeterminateNote
                ? 'Working…'
                : `Working… ${Math.round(progress)}%`
              : `Run ${tool.label}`}
          </button>

          <p className="mt-3 text-xs text-[var(--ink-subtle)] tabular-nums">
            {Number.isFinite(dailyLimit)
              ? `${remainingRuns} of ${dailyLimit} ${user ? 'account' : 'free'} runs left today · ${
                  tool.usesServerEndpoint ? 'Uses /api/pdf_to_md' : 'Stays on your device.'
                }`
              : 'Offline desktop mode · Unlimited local runs.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-[var(--radius-paper)] border-l-2 border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3 py-2.5 text-sm leading-snug text-[var(--pencil-red-text)]"
            >
              {error}
            </div>
          )}
        </aside>
      </div>

      {/* Unfolding page preview dialog */}
      <DeskDialog
        open={previewState !== null && Boolean(activePreviewThumb)}
        onClose={() => {
          setPreviewState(null);
          setHighResPreview(null);
        }}
        title={
          activePreviewThumb
            ? `Page ${activePreviewThumb.pageNumber} of ${thumbnails.length}`
            : 'Page preview'
        }
        anchorRect={previewState?.rect ?? null}
        maxWidth={680}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!previewState || previewState.index <= 0}
                onClick={() =>
                  previewState &&
                  setPreviewState({ index: previewState.index - 1, rect: null })
                }
                aria-label="Previous page"
                className="desk-btn desk-btn-secondary h-11 w-11 px-0"
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={
                  !previewState || previewState.index >= thumbnails.length - 1
                }
                onClick={() =>
                  previewState &&
                  setPreviewState({ index: previewState.index + 1, rect: null })
                }
                aria-label="Next page"
                className="desk-btn desk-btn-secondary h-11 w-11 px-0"
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSinglePagePng}
                className="desk-btn desk-btn-secondary px-3 text-sm"
              >
                <Download size={16} aria-hidden="true" />
                Save PNG
              </button>
              <button
                type="button"
                onClick={handleDownloadSinglePagePdf}
                className="desk-btn desk-btn-primary px-3 text-sm"
              >
                <Download size={16} aria-hidden="true" />
                Save PDF page
              </button>
            </div>
          </div>
        }
      >
        {activePreviewThumb && (
          <div className="overflow-hidden rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--desk-sunk)]">
            <img
              src={highResPreview || activePreviewThumb.dataUrl}
              alt={`Preview of page ${activePreviewThumb.pageNumber}`}
              className="mx-auto max-h-[60dvh] w-auto object-contain"
            />
            {loadingPreview && (
              <p className="px-3 py-1.5 text-center text-xs text-[var(--ink-subtle)]">
                Loading sharper preview…
              </p>
            )}
          </div>
        )}
      </DeskDialog>
    </section>
  );
}
