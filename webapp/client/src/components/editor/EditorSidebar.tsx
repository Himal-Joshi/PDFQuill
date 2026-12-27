import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { renderPageThumbnail, revokeThumbnailUrl } from '../../lib/pdfThumbnails.ts';

const MAX_SIDEBAR_THUMBS = 60;

interface EditorSidebarProps {
  pdfDoc: PDFDocumentProxy | null;
  numPages: number;
  currentPage: number; // 0-based
  onSelectPage: (pageIndex: number) => void;
  elementCounts: Map<number, number>;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export const EditorSidebar = memo(function EditorSidebar({
  pdfDoc,
  numPages,
  currentPage,
  onSelectPage,
  elementCounts,
  isCollapsed,
  onToggleCollapse,
}: EditorSidebarProps) {
  const [urls, setUrls] = useState<Map<number, string>>(() => new Map());
  const listRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const elMapRef = useRef<Map<number, HTMLButtonElement>>(new Map());
  const visibleRef = useRef<Set<number>>(new Set());
  const urlMapRef = useRef<Map<number, string>>(new Map());
  const lruRef = useRef<number[]>([]);
  const renderingRef = useRef(false);
  const activeAbortRef = useRef<AbortController | null>(null);
  const activeDocRef = useRef<PDFDocumentProxy | null>(null);
  const genRef = useRef(0);
  const pumpRef = useRef<() => void>(() => {});

  useEffect(() => {
    pumpRef.current = () => {
      if (renderingRef.current) return;
      const doc = activeDocRef.current;
      if (!doc) return;

      const nextPage = Array.from(visibleRef.current)
        .sort((a, b) => a - b)
        .find((p) => p >= 1 && p <= doc.numPages && !urlMapRef.current.has(p));

      if (nextPage === undefined) return;

      renderingRef.current = true;
      const gen = genRef.current;
      const controller = new AbortController();
      activeAbortRef.current = controller;

      renderPageThumbnail(doc, nextPage, 140, controller.signal)
        .then((thumb) => {
          if (gen !== genRef.current || controller.signal.aborted) {
            revokeThumbnailUrl(thumb.url);
            return;
          }
          const map = urlMapRef.current;
          const prev = map.get(thumb.pageNumber);
          if (prev) revokeThumbnailUrl(prev);
          map.set(thumb.pageNumber, thumb.url);
          const lru = lruRef.current;
          const oldIdx = lru.indexOf(thumb.pageNumber);
          if (oldIdx !== -1) lru.splice(oldIdx, 1);
          lru.push(thumb.pageNumber);

          let i = 0;
          while (map.size > MAX_SIDEBAR_THUMBS && i < lru.length) {
            const candidate = lru[i];
            if (!visibleRef.current.has(candidate)) {
              revokeThumbnailUrl(map.get(candidate));
              map.delete(candidate);
              lru.splice(i, 1);
            } else {
              i += 1;
            }
          }
          setUrls(new Map(map));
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
            console.error(`Sidebar thumbnail failed for page ${nextPage}:`, err);
          }
        })
        .finally(() => {
          if (activeAbortRef.current === controller) activeAbortRef.current = null;
          renderingRef.current = false;
          if (gen === genRef.current && activeDocRef.current) {
            window.setTimeout(() => {
              if (gen === genRef.current) pumpRef.current();
            }, 0);
          }
        });
    };
  }, []);

  useEffect(() => {
    const urlMap = urlMapRef.current;
    const visibleSet = visibleRef.current;
    const elMap = elMapRef.current;

    genRef.current += 1;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    renderingRef.current = false;
    activeDocRef.current = pdfDoc;
    visibleSet.clear();
    lruRef.current = [];
    urlMap.forEach((u) => revokeThumbnailUrl(u));
    urlMap.clear();
    const resetId = window.setTimeout(() => setUrls(new Map()), 0);

    if (!pdfDoc || !listRef.current) {
      observerRef.current?.disconnect();
      observerRef.current = null;
      return () => window.clearTimeout(resetId);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let added = false;
        for (const entry of entries) {
          const attr = entry.target.getAttribute('data-sidebar-page');
          if (!attr) continue;
          const pageNum = Number(attr);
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
        if (added) pumpRef.current();
      },
      { root: listRef.current, rootMargin: '200px 0px' },
    );

    observerRef.current = observer;
    elMap.forEach((el) => observer.observe(el));

    return () => {
      window.clearTimeout(resetId);
      genRef.current += 1;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      observer.disconnect();
      observerRef.current = null;
      urlMap.forEach((u) => revokeThumbnailUrl(u));
      urlMap.clear();
      lruRef.current = [];
      activeDocRef.current = null;
    };
  }, [pdfDoc]);

  const registerBtn = useCallback((pageNum: number, el: HTMLButtonElement | null) => {
    const prev = elMapRef.current.get(pageNum);
    if (prev && observerRef.current) observerRef.current.unobserve(prev);
    if (el) {
      elMapRef.current.set(pageNum, el);
      observerRef.current?.observe(el);
    } else {
      elMapRef.current.delete(pageNum);
      visibleRef.current.delete(pageNum);
    }
  }, []);

  return (
    <aside
      aria-label="Page thumbnails"
      className={`relative flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-[width] duration-200 motion-reduce:transition-none z-20 ${
        isCollapsed ? 'w-12' : 'w-56'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-3 border-b border-slate-200 dark:border-slate-800">
        {!isCollapsed && (
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300 tracking-wider uppercase flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-primary dark:text-blue-400" />
            Pages ({numPages})
          </span>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand page sidebar' : 'Collapse page sidebar'}
          aria-expanded={!isCollapsed}
          className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors mx-auto"
          title={isCollapsed ? 'Expand Page Sidebar' : 'Collapse Sidebar'}
        >
          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Virtualized Pages List */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-2.5 space-y-3 custom-scrollbar">
        {Array.from({ length: numPages }).map((_, idx) => {
          const pageNum = idx + 1;
          const isCurrent = idx === currentPage;
          const thumbUrl = urls.get(pageNum);
          const pageElemCount = elementCounts.get(idx) ?? 0;

          return (
            <button
              key={idx}
              ref={(el) => registerBtn(pageNum, el)}
              data-sidebar-page={pageNum}
              type="button"
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSelectPage(idx)}
              className={`w-full group flex flex-col items-center rounded-xl p-1.5 transition-[background-color,box-shadow] duration-150 text-left ${
                isCurrent
                  ? 'bg-primary/10 dark:bg-primary/20 ring-2 ring-primary shadow-sm'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              {/* Thumbnail Container */}
              <div className="relative w-full aspect-[1/1.35] bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-xs">
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt={`Page ${pageNum}`}
                    className="w-full h-full object-contain opacity-100 transition-opacity duration-200 starting:opacity-0"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-slate-100 dark:bg-slate-800/80 animate-pulse motion-reduce:animate-none flex items-center justify-center text-slate-400"
                  >
                    <FileText className="w-5 h-5 opacity-35" />
                  </div>
                )}

                {/* Annotation Count Badge */}
                {pageElemCount > 0 && (
                  <div className="absolute top-1 right-1 px-1.5 py-0.5 rounded-full bg-primary text-white text-[9px] font-bold shadow-xs">
                    {pageElemCount}
                  </div>
                )}
              </div>

              {/* Page Number Label */}
              <span
                className={`text-[11px] font-semibold mt-1.5 tabular-nums ${
                  isCurrent
                    ? 'text-primary dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200'
                }`}
              >
                {isCollapsed ? `${pageNum}` : `Page ${pageNum}`}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
});
