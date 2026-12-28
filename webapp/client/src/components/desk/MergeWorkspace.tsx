import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Lock,
  Plus,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { formatBytes } from '../../data/tools';
import { mergePdfs } from '../../lib/pdfProcessing';
import { getFirstPagePreview, getPageImage, type FirstPagePreview } from '../../lib/pdfThumbnails';
import { ToolSheet } from './ToolSheet';
import { PaperDropArea } from './PaperDropArea';
import { DeskDialog } from './DeskDialog';
import { ProcessingTray } from './ProcessingTray';
import { InkStamp } from './InkStamp';
import { MarginNoteTooltip } from './MarginNoteTooltip';
import type { ToastItem } from './PaperToast';

interface MergeItem {
  id: string;
  file: File;
  preview?: FirstPagePreview;
  previewError?: string;
}

export interface MergeWorkspaceProps {
  initialFiles: File[];
  user: { email: string; token: string } | null;
  dailyLimit: number;
  usedToday: number;
  onConsumeUsage: () => void;
  onBack: () => void;
  onOpenTool: (toolId: 'compress' | 'unlock-pdf', files?: File[]) => void;
  onToast: (toast: ToastItem) => void;
  onDownload: (url: string, fileName: string) => void;
}

let itemCounter = 0;
function makeItemId() {
  itemCounter += 1;
  return `merge-item-${itemCounter}-${Date.now()}`;
}

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

function sanitizeOutputName(raw: string): string {
  const trimmed = raw.trim().replace(/[\\/:*?"<>|]+/g, '-');
  if (!trimmed) return 'merged.pdf';
  return trimmed.toLowerCase().endsWith('.pdf') ? trimmed : `${trimmed}.pdf`;
}

export function MergeWorkspace({
  initialFiles,
  user,
  dailyLimit,
  usedToday,
  onConsumeUsage,
  onBack,
  onOpenTool,
  onToast,
  onDownload,
}: MergeWorkspaceProps) {
  const [items, setItems] = useState<MergeItem[]>(() =>
    initialFiles.filter(isPdfFile).map((file) => ({ id: makeItemId(), file })),
  );
  const [outputName, setOutputName] = useState('merged.pdf');
  const [error, setError] = useState<string | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [resultUrl, setResultUrl] = useState('');
  const [resultBytes, setResultBytes] = useState<number | null>(null);
  const [resultInputBytes, setResultInputBytes] = useState<number | null>(null);
  const [resultPageCount, setResultPageCount] = useState<number | undefined>(undefined);
  const [resultBlobFile, setResultBlobFile] = useState<File | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    item: MergeItem;
    rect: DOMRect | null;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const resultUrlRef = useRef<string>('');
  const loadedPreviewIds = useRef<Set<string>>(new Set());
  const [dialogPreviewUrl, setDialogPreviewUrl] = useState<string | null>(null);

  // Upgrade page-1 preview to crisp resolution when dialog opens
  useEffect(() => {
    if (!previewState) return;
    let active = true;
    const targetFile = previewState.item.file;
    getPageImage(targetFile, 1, 1000)
      .then((url) => {
        if (active) setDialogPreviewUrl(url);
      })
      .catch(() => {
        // Keep the lower-res thumbnail already shown
      });
    return () => {
      active = false;
    };
  }, [previewState]);

  // Clean up generated object URL on unmount
  useEffect(() => {
    return () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      abortRef.current?.abort();
    };
  }, []);

  // Load page-1 previews & page counts asynchronously for newly added PDFs
  useEffect(() => {
    let cancelled = false;
    items.forEach((item) => {
      if (item.preview || item.previewError || loadedPreviewIds.current.has(item.id)) {
        return;
      }
      loadedPreviewIds.current.add(item.id);
      getFirstPagePreview(item.file, 140)
        .then((preview) => {
          if (cancelled) return;
          setItems((prev) =>
            prev.map((row) => (row.id === item.id ? { ...row, preview } : row)),
          );
        })
        .catch(() => {
          if (cancelled) return;
          setItems((prev) =>
            prev.map((row) =>
              row.id === item.id
                ? { ...row, previewError: 'Encrypted or unreadable PDF' }
                : row,
            ),
          );
        });
    });
    return () => {
      cancelled = true;
    };
  }, [items]);

  const clearResult = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = '';
    }
    setResultUrl('');
    setResultBytes(null);
    setResultInputBytes(null);
    setResultPageCount(undefined);
    setResultBlobFile(null);
  }, []);

  const addFiles = useCallback(
    (incoming: File[]) => {
      const pdfs = incoming.filter(isPdfFile);
      const rejected = incoming.filter((f) => !isPdfFile(f));

      if (rejected.length > 0) {
        const names = rejected.slice(0, 2).map((f) => f.name).join(', ');
        setDropError(
          `Skipped ${rejected.length === 1 ? names : `${rejected.length} files (${names})`} because Merge only accepts PDF files. Use Images to PDF for photos.`,
        );
      } else {
        setDropError(null);
      }

      if (pdfs.length === 0) return;
      clearResult();
      setError(null);
      setItems((prev) => [
        ...prev,
        ...pdfs.map((file) => ({ id: makeItemId(), file })),
      ]);
    },
    [clearResult],
  );

  const moveItem = useCallback((fromIndex: number, toIndex: number) => {
    setItems((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const removeItem = useCallback(
    (index: number) => {
      const removed = items[index];
      if (!removed) return;
      clearResult();
      setItems((prev) => prev.filter((item) => item.id !== removed.id));

      onToast({
        id: `undo-remove-${removed.id}-${Date.now()}`,
        message: `Removed ${removed.file.name}`,
        tone: 'info',
        durationMs: 5000,
        actionLabel: 'Undo',
        onAction: () => {
          setItems((prev) => {
            if (prev.some((row) => row.id === removed.id)) return prev;
            const next = [...prev];
            next.splice(Math.min(index, next.length), 0, removed);
            return next;
          });
        },
      });
    },
    [items, clearResult, onToast],
  );

  const clearAll = useCallback(() => {
    if (items.length === 0) return;
    const snapshot = [...items];
    clearResult();
    setItems([]);
    onToast({
      id: `undo-clear-${Date.now()}`,
      message: `Cleared ${snapshot.length} ${snapshot.length === 1 ? 'PDF' : 'PDFs'}`,
      tone: 'info',
      durationMs: 5000,
      actionLabel: 'Undo',
      onAction: () => setItems(snapshot),
    });
  }, [items, clearResult, onToast]);

  // HTML5 row drag-and-drop reorder
  const handleRowDragStart = (e: DragEvent<HTMLLIElement>, id: string) => {
    setDraggingId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleRowDragOver = (e: DragEvent<HTMLLIElement>, id: string) => {
    if (!draggingId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) setDragOverId(id);
  };

  const handleRowDrop = (e: DragEvent<HTMLLIElement>, targetId: string) => {
    e.preventDefault();
    const sourceId = draggingId || e.dataTransfer.getData('text/plain');
    setDraggingId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === targetId) return;
    const fromIndex = items.findIndex((i) => i.id === sourceId);
    const toIndex = items.findIndex((i) => i.id === targetId);
    moveItem(fromIndex, toIndex);
  };

  const handleRowDragEnd = () => {
    setDraggingId(null);
    setDragOverId(null);
  };

  const totalInputBytes = items.reduce((sum, item) => sum + item.file.size, 0);
  const allPreviewsKnown = items.length > 0 && items.every((i) => i.preview);
  const totalPages = items.reduce((sum, item) => sum + (item.preview?.pageCount ?? 0), 0);
  const remainingRuns = Number.isFinite(dailyLimit)
    ? Math.max(0, dailyLimit - usedToday)
    : Infinity;
  const finalFileName = sanitizeOutputName(outputName);

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  const handleMerge = async () => {
    if (items.length === 0 || loading) return;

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

    clearResult();
    setError(null);
    setLoading(true);
    setProgress(0);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const filesToMerge = items.map((i) => i.file);
      const url = await mergePdfs(filesToMerge, setProgress, controller.signal);

      if (controller.signal.aborted) {
        URL.revokeObjectURL(url);
        return;
      }

      const blob = await fetch(url).then((r) => r.blob());
      const mergedFile = new File([blob], finalFileName, { type: 'application/pdf' });

      resultUrlRef.current = url;
      setResultUrl(url);
      setResultBytes(blob.size);
      setResultInputBytes(totalInputBytes);
      setResultPageCount(allPreviewsKnown ? totalPages : undefined);
      setResultBlobFile(mergedFile);
      onConsumeUsage();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onToast({
          id: `cancel-${Date.now()}`,
          message: 'Merge canceled. Your files are still here.',
          tone: 'info',
          durationMs: 3500,
        });
      } else {
        const detail = err instanceof Error ? err.message : 'Unexpected error while reading PDF.';
        setError(
          `Could not merge these PDFs (${detail}). Check whether any file is password-protected — unlock it first with Unlock PDF, then try again.`,
        );
      }
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  };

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
            <ToolSheet toolId="merge" size="lg" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
              Merge PDF
            </h1>
            <p className="mt-1.5 max-w-xl text-[0.9375rem] leading-relaxed text-[var(--ink-muted)]">
              Put two or more PDFs in the exact order you want and bind them into one file on your device.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        {/* Main queue column */}
        <div className="min-w-0 space-y-5">
          {items.length === 0 ? (
            <PaperDropArea
              accept=".pdf"
              multiple
              onFiles={addFiles}
              headline="Drop PDFs here to start merging"
              hint="Pick two or more PDFs. Drag to reorder them on the next screen."
              buttonLabel="Choose PDFs"
              error={dropError}
            />
          ) : (
            <div className="paper-sheet p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--desk-rule)] pb-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[var(--ink-text)] tabular-nums">
                    Merge order ({items.length} {items.length === 1 ? 'PDF' : 'PDFs'}
                    {totalPages > 0 ? ` · ${totalPages} ${totalPages === 1 ? 'page' : 'pages'}` : ''})
                  </h2>
                  <p className="text-xs text-[var(--ink-subtle)]">
                    Top sheet becomes page 1. Drag rows or use the arrow buttons to reorder.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={addInputRef}
                    id="merge-add-pdf-input"
                    type="file"
                    accept=".pdf"
                    multiple
                    aria-label="Add PDF files to merge"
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
                    Add PDF
                  </button>
                  <button
                    type="button"
                    onClick={clearAll}
                    className="desk-btn desk-btn-danger px-3 text-sm"
                  >
                    Clear all
                  </button>
                </div>
              </div>

              <ul className="space-y-2.5" aria-label="PDFs to merge in order">
                <AnimatePresence initial={false}>
                  {items.map((item, index) => {
                    const isDragged = draggingId === item.id;
                    const isDropTarget = dragOverId === item.id && draggingId !== item.id;
                    return (
                      <motion.li
                        key={item.id}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: isDragged ? 0.55 : 1, y: 0, scale: 1 }}
                        exit={{
                          opacity: 0,
                          scale: 0.9,
                          rotate: -2.2,
                          transition: { duration: 0.2, ease: [0.4, 0, 1, 1] },
                        }}
                        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                        draggable={items.length > 1}
                        onDragStart={(e) =>
                          handleRowDragStart(e as unknown as DragEvent<HTMLLIElement>, item.id)
                        }
                        onDragOver={(e) =>
                          handleRowDragOver(e as unknown as DragEvent<HTMLLIElement>, item.id)
                        }
                        onDrop={(e) =>
                          handleRowDrop(e as unknown as DragEvent<HTMLLIElement>, item.id)
                        }
                        onDragEnd={handleRowDragEnd}
                        className={[
                          'flex flex-wrap items-center gap-3 rounded-[2px] border p-2.5 transition-colors sm:flex-nowrap sm:p-3',
                          isDropTarget
                            ? 'border-[var(--ink-primary)] bg-[var(--highlighter-soft)]'
                            : 'border-[var(--paper-edge)] bg-[var(--paper-tint)]',
                        ].join(' ')}
                      >
                        <div className="flex shrink-0 items-center gap-2">
                          {items.length > 1 && (
                            <span
                              className="hidden cursor-grab text-[var(--ink-subtle)] active:cursor-grabbing sm:inline-flex"
                              aria-hidden="true"
                            >
                              <GripVertical size={18} />
                            </span>
                          )}
                          <span
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[2px] bg-[var(--ink-primary-soft)] text-sm font-bold text-[var(--ink-primary)] tabular-nums"
                            aria-label={`Position ${index + 1}`}
                          >
                            {index + 1}
                          </span>
                        </div>

                        {/* Page-1 preview button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            if (!item.preview) return;
                            setPreviewState({
                              item,
                              rect: e.currentTarget.getBoundingClientRect(),
                            });
                          }}
                          disabled={!item.preview}
                          aria-label={
                            item.preview
                              ? `Preview first page of ${item.file.name}`
                              : `Loading preview for ${item.file.name}`
                          }
                          className="relative flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper)] shadow-[var(--shadow-paper)] transition-shadow hover:shadow-[var(--shadow-paper-lifted)] disabled:cursor-default"
                        >
                          {item.preview ? (
                            <img
                              src={item.preview.dataUrl}
                              alt=""
                              className="h-full w-full object-cover object-top"
                            />
                          ) : item.previewError ? (
                            <Lock
                              size={16}
                              className="text-[var(--pencil-red-text)]"
                              aria-hidden="true"
                            />
                          ) : (
                            <span className="h-6 w-5 rounded-[1px] bg-[var(--desk-sunk)]" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1 basis-[140px]">
                          <p className="truncate text-sm font-semibold text-[var(--ink-text)]">
                            {item.file.name}
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--ink-subtle)] tabular-nums">
                            {formatBytes(item.file.size)}
                            {item.preview
                              ? ` · ${item.preview.pageCount} ${
                                  item.preview.pageCount === 1 ? 'page' : 'pages'
                                }`
                              : item.previewError
                                ? ` · ${item.previewError}`
                                : ' · Reading pages...'}
                          </p>
                          {item.previewError && (
                            <button
                              type="button"
                              onClick={() => onOpenTool('unlock-pdf', [item.file])}
                              className="mt-1 text-xs font-semibold text-[var(--ink-primary)] underline underline-offset-2"
                            >
                              Try Unlock PDF
                            </button>
                          )}
                        </div>

                        <div className="ml-auto flex shrink-0 items-center gap-0.5">
                          {items.length > 1 && (
                            <>
                              <MarginNoteTooltip note="Move earlier" side="top">
                                <button
                                  type="button"
                                  onClick={() => moveItem(index, index - 1)}
                                  disabled={index === 0}
                                  className="desk-btn desk-btn-ghost h-11 w-11 px-0"
                                  aria-label={`Move ${item.file.name} up`}
                                >
                                  <ChevronUp size={18} aria-hidden="true" />
                                </button>
                              </MarginNoteTooltip>
                              <MarginNoteTooltip note="Move later" side="top">
                                <button
                                  type="button"
                                  onClick={() => moveItem(index, index + 1)}
                                  disabled={index === items.length - 1}
                                  className="desk-btn desk-btn-ghost h-11 w-11 px-0"
                                  aria-label={`Move ${item.file.name} down`}
                                >
                                  <ChevronDown size={18} aria-hidden="true" />
                                </button>
                              </MarginNoteTooltip>
                            </>
                          )}
                          <MarginNoteTooltip note="Remove (Undo 5s)" side="top">
                            <button
                              type="button"
                              onClick={() => removeItem(index)}
                              className="desk-btn desk-btn-danger h-11 w-11 px-0"
                              aria-label={`Remove ${item.file.name}`}
                            >
                              <Trash2 size={18} aria-hidden="true" />
                            </button>
                          </MarginNoteTooltip>
                        </div>
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>

              <div className="mt-4">
                <PaperDropArea
                  accept=".pdf"
                  multiple
                  compact
                  onFiles={addFiles}
                  headline="Drop more PDFs to add them to the end"
                  hint="New files append below the last row."
                  buttonLabel="Add more"
                  error={dropError}
                />
              </div>
            </div>
          )}

          {loading && (
            <ProcessingTray
              label="Binding pages into one PDF"
              progress={progress}
              processedCount={Math.min(
                items.length,
                Math.floor((progress / 85) * items.length),
              )}
              totalCount={items.length}
              onCancel={handleCancel}
            />
          )}

          {resultUrl && !loading && (
            <InkStamp
              stamp="Merged"
              headline="Your merged PDF is ready."
              beforeBytes={resultInputBytes ?? undefined}
              afterBytes={resultBytes ?? undefined}
              pageCount={resultPageCount}
              fileName={finalFileName}
              downloadUrl={resultUrl}
              onDownload={() => onDownload(resultUrl, finalFileName)}
              secondaryAction={
                resultBlobFile
                  ? {
                      label: 'Compress this PDF',
                      onClick: () => onOpenTool('compress', [resultBlobFile]),
                    }
                  : undefined
              }
              onReset={() => {
                clearResult();
                setItems([]);
                setError(null);
              }}
            />
          )}
        </div>

        {/* Summary & action sheet */}
        <aside className="paper-sheet p-5 lg:sticky lg:top-20" aria-label="Merge summary">
          <h2 className="text-base font-semibold text-[var(--ink-text)]">Output summary</h2>

          <dl className="mt-3 space-y-2 border-y border-[var(--desk-rule)] py-3 text-sm tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-subtle)]">Files queued</dt>
              <dd className="font-semibold text-[var(--ink-text)]">{items.length}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-subtle)]">Total pages</dt>
              <dd className="font-semibold text-[var(--ink-text)]">
                {items.length === 0 ? '—' : totalPages > 0 ? totalPages : 'Reading…'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--ink-subtle)]">Combined input</dt>
              <dd className="font-semibold text-[var(--ink-text)]">
                {items.length === 0 ? '—' : formatBytes(totalInputBytes)}
              </dd>
            </div>
          </dl>

          <div className="mt-4">
            <label
              htmlFor="merge-output-name"
              className="mb-1.5 block text-sm font-medium text-[var(--ink-text)]"
            >
              Output file name
            </label>
            <input
              id="merge-output-name"
              type="text"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              placeholder="merged.pdf"
              className="desk-input"
              spellCheck={false}
            />
          </div>

          {items.length === 1 && (
            <p className="mt-3 rounded-[2px] border-l-2 border-[var(--highlighter)] bg-[var(--highlighter-soft)] px-3 py-2 text-xs text-[var(--ink-text)]">
              Add one more PDF to combine documents. You can still save a single PDF if you want.
            </p>
          )}

          <button
            type="button"
            onClick={handleMerge}
            disabled={items.length === 0 || loading}
            className="desk-btn desk-btn-primary mt-4 w-full"
          >
            {loading
              ? `Merging… ${Math.round(progress)}%`
              : items.length === 0
                ? 'Add PDFs to merge'
                : `Merge ${items.length} ${items.length === 1 ? 'PDF' : 'PDFs'}`}
          </button>

          <p className="mt-3 text-xs text-[var(--ink-subtle)] tabular-nums">
            {Number.isFinite(dailyLimit)
              ? `${remainingRuns} of ${dailyLimit} ${user ? 'account' : 'free'} runs left today · Stays on your device.`
              : 'Offline desktop mode · Unlimited local runs.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-[2px] border-l-2 border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3 py-2.5 text-sm leading-snug text-[var(--pencil-red-text)]"
            >
              {error}
            </div>
          )}
        </aside>
      </div>

      {/* Preview dialog unfolds from clicked page thumbnail */}
      <DeskDialog
        open={previewState !== null}
        onClose={() => {
          setPreviewState(null);
          setDialogPreviewUrl(null);
        }}
        title={previewState ? `Page 1 — ${previewState.item.file.name}` : 'Page preview'}
        anchorRect={previewState?.rect ?? null}
        maxWidth={540}
      >
        {previewState?.item.preview && (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-[2px] border border-[var(--paper-edge)] bg-[var(--desk-sunk)]">
              <img
                src={dialogPreviewUrl || previewState.item.preview.dataUrl}
                alt={`First page preview of ${previewState.item.file.name}`}
                className="mx-auto max-h-[60dvh] w-auto object-contain"
              />
            </div>
            <p className="text-xs text-[var(--ink-subtle)] tabular-nums">
              {previewState.item.preview.pageCount}{' '}
              {previewState.item.preview.pageCount === 1 ? 'page' : 'pages'} ·{' '}
              {formatBytes(previewState.item.file.size)}
            </p>
          </div>
        )}
      </DeskDialog>
    </section>
  );
}
