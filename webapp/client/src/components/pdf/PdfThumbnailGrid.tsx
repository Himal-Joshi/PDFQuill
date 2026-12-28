import { useEffect, useRef, useState, useCallback, memo } from 'react';
import { Maximize2, ArrowLeft, ArrowRight } from 'lucide-react';
import type * as pdfjsLib from 'pdfjs-dist';
import { renderPageThumbnail, revokeThumbnailUrl } from '../../lib/pdfThumbnails';

const MAX_CACHED_THUMBS = 80;

interface PdfThumbnailGridProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  pageOrder: number[];
  isLoadingDoc: boolean;
  docError?: string | null;
  onRetry?: () => void;
  maxWidth?: number;
  reorderable?: boolean;
  onReorder?: (nextOrder: number[]) => void;
  onSelectPage: (index: number, pageNumber: number) => void;
}

interface ThumbnailSlotProps {
  pageNumber: number;
  index: number;
  total: number;
  url: string | undefined;
  reorderable: boolean;
  isDragging: boolean;
  isDragTarget: boolean;
  onRegisterEl: (pageNumber: number, el: HTMLDivElement | null) => void;
  onSelect: (index: number, pageNumber: number) => void;
  onMove: (from: number, to: number) => void;
  onDragStart: (index: number) => void;
  onDragEnter: (index: number) => void;
  onDragEnd: () => void;
}

const ThumbnailSlot = memo(function ThumbnailSlot({
  pageNumber,
  index,
  total,
  url,
  reorderable,
  isDragging,
  isDragTarget,
  onRegisterEl,
  onSelect,
  onMove,
  onDragStart,
  onDragEnter,
  onDragEnd,
}: ThumbnailSlotProps) {
  const refCallback = useCallback(
    (node: HTMLDivElement | null) => {
      onRegisterEl(pageNumber, node);
    },
    [onRegisterEl, pageNumber],
  );

  return (
    <div
      ref={refCallback}
      data-page={pageNumber}
      draggable={reorderable}
      onDragStart={reorderable ? () => onDragStart(index) : undefined}
      onDragEnter={reorderable ? () => onDragEnter(index) : undefined}
      onDragEnd={reorderable ? onDragEnd : undefined}
      onDragOver={reorderable ? (e) => e.preventDefault() : undefined}
      className={`group/thumb flex flex-col items-center gap-2 transition-[transform,opacity] duration-200 ${
        reorderable ? 'cursor-grab active:cursor-grabbing' : ''
      } ${isDragging ? 'opacity-50 scale-95' : ''} ${
        isDragTarget ? 'scale-[1.03]' : ''
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(index, pageNumber)}
        aria-label={`Preview page ${pageNumber}`}
        className={`relative w-full aspect-[1/1.35] rounded-xl border-2 overflow-hidden bg-white dark:bg-slate-900 shadow-sm hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-950 transition-[border-color,box-shadow] duration-200 cursor-pointer group/overlay ${
          isDragTarget
            ? 'border-primary ring-2 ring-primary/30'
            : 'border-slate-100 dark:border-slate-800'
        }`}
      >
        {!url && (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-slate-100 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none"
          />
        )}
        {url && (
          <img
            src={url}
            alt={`Page ${pageNumber}`}
            className="w-full h-full object-contain block opacity-100 transition-opacity duration-200 starting:opacity-0"
          />
        )}
        <div className="absolute inset-0 bg-black/0 group-hover/overlay:bg-black/20 transition-colors duration-200 flex items-center justify-center">
          <Maximize2
            className="text-white opacity-0 group-hover/overlay:opacity-100 transition-opacity duration-200 drop-shadow-md"
            size={28}
          />
        </div>
      </button>

      <div className="flex items-center gap-1.5">
        {reorderable && (
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(index, index - 1)}
            aria-label={`Move page ${pageNumber} earlier`}
            className="p-1 rounded text-slate-400 hover:text-primary hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition-colors"
          >
            <ArrowLeft size={12} />
          </button>
        )}
        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 group-hover/thumb:text-primary transition-colors tabular-nums">
          {pageNumber}
        </span>
        {reorderable && (
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(index, index + 1)}
            aria-label={`Move page ${pageNumber} later`}
            className="p-1 rounded text-slate-400 hover:text-primary hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 transition-colors"
          >
            <ArrowRight size={12} />
          </button>
        )}
      </div>
    </div>
  );
});

/**
 * Visible-only, progressive PDF thumbnail grid backed by a single IntersectionObserver,
 * LRU object URL cache, canvas release, and AbortController cancellation.
 */
export function PdfThumbnailGrid({
  pdfDoc,
  pageOrder,
  isLoadingDoc,
  docError,
  onRetry,
  maxWidth = 180,
  reorderable = false,
  onReorder,
  onSelectPage,
}: PdfThumbnailGridProps) {
  const [urls, setUrls] = useState<Map<number, string>>(() => new Map());
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const elMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const visibleRef = useRef<Set<number>>(new Set());
  const urlMapRef = useRef<Map<number, string>>(new Map());
  const lruOrderRef = useRef<number[]>([]);
  const renderingRef = useRef(false);
  const activeAbortRef = useRef<AbortController | null>(null);
  const activeDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const generationRef = useRef(0);

  const evictIfNeeded = useCallback(() => {
    const map = urlMapRef.current;
    const order = lruOrderRef.current;
    let changed = false;

    let i = 0;
    while (map.size > MAX_CACHED_THUMBS && i < order.length) {
      const candidate = order[i];
      if (!visibleRef.current.has(candidate)) {
        const old = map.get(candidate);
        revokeThumbnailUrl(old);
        map.delete(candidate);
        order.splice(i, 1);
        changed = true;
      } else {
        i += 1;
      }
    }
    return changed;
  }, []);

  const pumpQueueRef = useRef<() => void>(() => {});

  useEffect(() => {
    pumpQueueRef.current = () => {
      if (renderingRef.current) return;
      const doc = activeDocRef.current;
      if (!doc) return;

      // Prioritize visible unrendered pages in ascending order
      const nextPage = Array.from(visibleRef.current)
        .sort((a, b) => a - b)
        .find((p) => p >= 1 && p <= doc.numPages && !urlMapRef.current.has(p));

      if (nextPage === undefined) return;

      renderingRef.current = true;
      const gen = generationRef.current;
      const controller = new AbortController();
      activeAbortRef.current = controller;

      renderPageThumbnail(doc, nextPage, maxWidth, controller.signal)
        .then((thumb) => {
          if (gen !== generationRef.current || controller.signal.aborted) {
            revokeThumbnailUrl(thumb.url);
            return;
          }
          const prev = urlMapRef.current.get(thumb.pageNumber);
          if (prev) revokeThumbnailUrl(prev);
          urlMapRef.current.set(thumb.pageNumber, thumb.url);
          const lru = lruOrderRef.current;
          const existingIdx = lru.indexOf(thumb.pageNumber);
          if (existingIdx !== -1) lru.splice(existingIdx, 1);
          lru.push(thumb.pageNumber);
          evictIfNeeded();
          setUrls(new Map(urlMapRef.current));
        })
        .catch((err: unknown) => {
          const isAbort =
            controller.signal.aborted ||
            (err instanceof DOMException && err.name === 'AbortError') ||
            (typeof err === 'object' &&
              err !== null &&
              'name' in err &&
              (err as { name: string }).name === 'RenderingCancelledException');
          if (!isAbort) {
            console.error(`Thumbnail render failed for page ${nextPage}:`, err);
          }
        })
        .finally(() => {
          if (activeAbortRef.current === controller) {
            activeAbortRef.current = null;
          }
          renderingRef.current = false;
          if (gen === generationRef.current && activeDocRef.current) {
            // Yield to main thread between pages so clicks & scrolls stay snappy
            window.setTimeout(() => {
              if (gen === generationRef.current) pumpQueueRef.current();
            }, 0);
          }
        });
    };
  }, [evictIfNeeded, maxWidth]);

  // Reset cache and observer whenever pdfDoc changes or unmounts
  useEffect(() => {
    const urlMap = urlMapRef.current;
    const visibleSet = visibleRef.current;
    const elMap = elMapRef.current;

    generationRef.current += 1;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    renderingRef.current = false;
    activeDocRef.current = pdfDoc;
    visibleSet.clear();
    lruOrderRef.current = [];
    urlMap.forEach((u) => revokeThumbnailUrl(u));
    urlMap.clear();

    const resetId = window.setTimeout(() => setUrls(new Map()), 0);

    if (!pdfDoc) {
      observerRef.current?.disconnect();
      observerRef.current = null;
      return () => {
        window.clearTimeout(resetId);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let added = false;
        for (const entry of entries) {
          const pageAttr = entry.target.getAttribute('data-page');
          if (!pageAttr) continue;
          const pageNum = Number(pageAttr);
          if (!Number.isFinite(pageNum)) continue;
          if (entry.isIntersecting) {
            if (!visibleSet.has(pageNum)) {
              visibleSet.add(pageNum);
              added = true;
            }
          } else {
            visibleSet.delete(pageNum);
          }
        }
        if (added) pumpQueueRef.current();
      },
      { rootMargin: '240px 0px' },
    );

    observerRef.current = observer;
    elMap.forEach((el) => observer.observe(el));

    return () => {
      window.clearTimeout(resetId);
      generationRef.current += 1;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      observer.disconnect();
      observerRef.current = null;
      urlMap.forEach((u) => revokeThumbnailUrl(u));
      urlMap.clear();
      lruOrderRef.current = [];
      activeDocRef.current = null;
    };
  }, [pdfDoc]);

  const registerEl = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    const prev = elMapRef.current.get(pageNumber);
    if (prev && observerRef.current) {
      observerRef.current.unobserve(prev);
    }
    if (el) {
      elMapRef.current.set(pageNumber, el);
      observerRef.current?.observe(el);
    } else {
      elMapRef.current.delete(pageNumber);
      visibleRef.current.delete(pageNumber);
    }
  }, []);

  const handleMove = useCallback(
    (from: number, to: number) => {
      if (!onReorder || from === to || to < 0 || to >= pageOrder.length) return;
      const next = [...pageOrder];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      onReorder(next);
    },
    [onReorder, pageOrder],
  );

  const handleDragStart = useCallback((idx: number) => {
    setDraggingIdx(idx);
    setDragOverIdx(idx);
  }, []);

  const handleDragEnter = useCallback((idx: number) => {
    setDragOverIdx(idx);
  }, []);

  const handleDragEnd = useCallback(() => {
    if (draggingIdx !== null && dragOverIdx !== null && draggingIdx !== dragOverIdx) {
      handleMove(draggingIdx, dragOverIdx);
    }
    setDraggingIdx(null);
    setDragOverIdx(null);
  }, [dragOverIdx, draggingIdx, handleMove]);

  if (docError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 p-6 text-center"
      >
        <p className="text-sm font-medium text-red-700 dark:text-red-300">{docError}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="btn btn-secondary text-xs px-4 py-1.5"
          >
            Retry preview
          </button>
        )}
      </div>
    );
  }

  if (isLoadingDoc && pageOrder.length === 0) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <div className="w-full aspect-[1/1.35] rounded-xl bg-slate-100 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none" />
            <div className="h-3 w-8 rounded bg-slate-100 dark:bg-slate-800/80" />
          </div>
        ))}
      </div>
    );
  }

  if (pageOrder.length === 0) {
    return <p className="text-sm text-slate-400 dark:text-slate-500 text-center py-8">No pages to preview.</p>;
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
      {pageOrder.map((pageNumber, index) => (
        <ThumbnailSlot
          key={pageNumber}
          pageNumber={pageNumber}
          index={index}
          total={pageOrder.length}
          url={urls.get(pageNumber)}
          reorderable={reorderable}
          isDragging={draggingIdx === index}
          isDragTarget={draggingIdx !== null && dragOverIdx === index && draggingIdx !== index}
          onRegisterEl={registerEl}
          onSelect={onSelectPage}
          onMove={handleMove}
          onDragStart={handleDragStart}
          onDragEnter={handleDragEnter}
          onDragEnd={handleDragEnd}
        />
      ))}
    </div>
  );
}
