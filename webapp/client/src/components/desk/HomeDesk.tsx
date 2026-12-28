import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  FileCode2,
  FileImage,
  FileText,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DESK_TOOLS,
  POPULAR_TOOL_IDS,
  TOOL_GROUPS,
  detectFileKind,
  formatBytes,
  getToolById,
  getToolsForFiles,
  searchTools,
  type DeskTool,
  type ToolId,
} from '../../data/tools';
import { getFirstPagePreview } from '../../lib/pdfThumbnails';
import { MarginNoteTooltip } from './MarginNoteTooltip';
import { PaperDropArea } from './PaperDropArea';
import { ToolSheet } from './ToolSheet';

export interface HomeDeskProps {
  user: { email: string; token: string } | null;
  droppedFiles: File[];
  onDroppedFilesChange: (files: File[]) => void;
  onSelectTool: (toolId: ToolId, files?: File[]) => void;
  onNavigate: (path: string) => void;
  landingError?: string | null;
  onDismissError?: () => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

const ACCEPTED_TYPES = '.pdf,.png,.jpg,.jpeg,.webp,.svg,.html,.htm';

interface DroppedFileRowProps {
  file: File;
  onRemove: () => void;
}

function DroppedFileRow({ file, onRemove }: DroppedFileRowProps) {
  const kind = detectFileKind(file);
  const [pdfPreview, setPdfPreview] = useState<{
    file: File;
    dataUrl: string;
    pageCount: number;
  } | null>(null);
  const [imagePreview, setImagePreview] = useState<{
    file: File;
    url: string;
  } | null>(null);

  useEffect(() => {
    if (kind !== 'pdf') return;
    let cancelled = false;
    getFirstPagePreview(file, 72)
      .then((res) => {
        if (!cancelled) {
          setPdfPreview({
            file,
            dataUrl: res.dataUrl,
            pageCount: res.pageCount,
          });
        }
      })
      .catch(() => {
        // Fallback icon renders cleanly if preview fails (e.g., encrypted PDF)
      });
    return () => {
      cancelled = true;
    };
  }, [file, kind]);

  useEffect(() => {
    if (kind !== 'image' && kind !== 'svg') return;
    const url = URL.createObjectURL(file);
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setImagePreview({ file, url });
      }
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [file, kind]);

  const currentPdf = pdfPreview?.file === file ? pdfPreview : null;
  const currentImage = imagePreview?.file === file ? imagePreview : null;

  return (
    <li className="flex items-center gap-3 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] p-2.5">
      <div className="flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper)]">
        {currentPdf ? (
          <img
            src={currentPdf.dataUrl}
            alt=""
            className="h-full w-full object-cover object-top"
          />
        ) : currentImage ? (
          <img
            src={currentImage.url}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : kind === 'html' ? (
          <FileCode2
            className="h-5 w-5 text-[var(--ink-subtle)]"
            aria-hidden="true"
          />
        ) : kind === 'image' || kind === 'svg' ? (
          <FileImage
            className="h-5 w-5 text-[var(--ink-subtle)]"
            aria-hidden="true"
          />
        ) : (
          <FileText
            className="h-5 w-5 text-[var(--ink-subtle)]"
            aria-hidden="true"
          />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-[var(--ink-text)]">
          {file.name}
        </p>
        <p className="mt-0.5 text-xs text-[var(--ink-subtle)] tabular-nums">
          {formatBytes(file.size)}
          {currentPdf && (
            <>
              {' · '}
              {currentPdf.pageCount}{' '}
              {currentPdf.pageCount === 1 ? 'page' : 'pages'}
            </>
          )}
          {kind === 'unknown' && (
            <span className="ml-1.5 font-medium text-[var(--pencil-red-text)]">
              Unsupported
            </span>
          )}
        </p>
      </div>

      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-subtle)] transition-colors hover:bg-[var(--pencil-red-soft)] hover:text-[var(--pencil-red-text)] motion-reduce:transition-none"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
}

export function HomeDesk({
  user,
  droppedFiles,
  onDroppedFilesChange,
  onSelectTool,
  onNavigate,
  landingError = null,
  onDismissError,
  searchInputRef,
}: HomeDeskProps) {
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [hoveredToolKey, setHoveredToolKey] = useState<string | null>(null);
  const [previewToolKey, setPreviewToolKey] = useState<string | null>(null);

  const internalSearchRef = useRef<HTMLInputElement | null>(null);
  const effectiveSearchRef = searchInputRef ?? internalSearchRef;
  const addMoreInputRef = useRef<HTMLInputElement | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const popularTools = useMemo(
    () =>
      POPULAR_TOOL_IDS.map((id) => getToolById(id)).filter(
        (t): t is DeskTool => Boolean(t),
      ),
    [],
  );

  const matchingTools = useMemo(
    () => getToolsForFiles(droppedFiles),
    [droppedFiles],
  );

  const searchMatches = useMemo(() => searchTools(query), [query]);
  const isSearching = query.trim().length > 0;

  const allDroppedArePdfs = useMemo(
    () =>
      droppedFiles.length > 0 &&
      droppedFiles.every((file) => detectFileKind(file) === 'pdf'),
    [droppedFiles],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      effectiveSearchRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveSearchRef]);

  const handleAddFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    onDroppedFilesChange([...droppedFiles, ...incoming]);
  };

  const handleRemoveFile = (index: number) => {
    onDroppedFilesChange(droppedFiles.filter((_, idx) => idx !== index));
  };

  const handleToolClick = (
    tool: DeskTool,
    tileKey: string,
    filesForTool?: File[],
  ) => {
    const pointerType = lastPointerTypeRef.current;
    // Reset so keyboard activations after a touch tap never stall
    lastPointerTypeRef.current = 'mouse';

    if (pointerType === 'touch' && previewToolKey !== tileKey) {
      setPreviewToolKey(tileKey);
      return;
    }

    setPreviewToolKey(null);
    onSelectTool(tool.id, filesForTool);
  };

  const mentionsSignIn = Boolean(
    landingError && /sign in|log in|account/i.test(landingError),
  );

  const isToolActive = (tileKey: string) =>
    hoveredToolKey === tileKey || previewToolKey === tileKey;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pt-6 pb-14 sm:px-6 sm:pt-8 sm:pb-16 lg:px-8">
      {/* Hero + Drop tray */}
      <section aria-label="Drop files">
        <div className="max-w-[680px]">
          <h1 className="font-display text-[1.875rem] leading-[1.12] font-bold tracking-tight text-[var(--ink-text)] sm:text-[2.375rem]">
            Drop a PDF. It stays on your device.
          </h1>
          <p className="mt-2.5 text-base leading-relaxed text-[var(--ink-muted)]">
            Merge, split, compress, or convert locally in your browser.
          </p>
        </div>

        <PaperDropArea
          className="mt-5"
          accept={ACCEPTED_TYPES}
          multiple
          compact={droppedFiles.length > 0}
          onFiles={handleAddFiles}
          headline={
            droppedFiles.length > 0
              ? 'Drop more files onto the desk'
              : 'Drop files on the desk'
          }
          hint="PDF, PNG, JPG, WebP, SVG, or HTML. Processed locally in your browser."
          buttonLabel={droppedFiles.length > 0 ? 'Add files' : 'Choose files'}
        />

        {landingError && (
          <div
            role="alert"
            className="mt-4 flex flex-col gap-3 rounded-[var(--radius-paper)] border-l-[3px] border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] p-3.5 text-sm text-[var(--pencil-red-text)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span className="leading-relaxed">{landingError}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {mentionsSignIn && !user && (
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="desk-btn desk-btn-secondary"
                >
                  Log in
                </button>
              )}
              {onDismissError && (
                <button
                  type="button"
                  onClick={onDismissError}
                  aria-label="Dismiss message"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-btn)] text-[var(--pencil-red-text)] transition-colors hover:bg-[var(--paper)]/40 motion-reduce:transition-none"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Dropped files summary & suggested actions */}
        {droppedFiles.length > 0 && (
          <div className="paper-sheet mt-5 p-4 sm:p-5">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]">
              {/* Left: dropped file list */}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-[var(--ink-text)] tabular-nums">
                    {droppedFiles.length}{' '}
                    {droppedFiles.length === 1 ? 'file' : 'files'} on desk
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={addMoreInputRef}
                      id="home-add-more-files"
                      type="file"
                      multiple
                      accept={ACCEPTED_TYPES}
                      aria-label="Add more files"
                      onChange={(e) => {
                        if (e.currentTarget.files) {
                          handleAddFiles(Array.from(e.currentTarget.files));
                        }
                        e.currentTarget.value = '';
                      }}
                      className="sr-only"
                      tabIndex={-1}
                    />
                    <button
                      type="button"
                      onClick={() => addMoreInputRef.current?.click()}
                      className="desk-btn desk-btn-ghost px-2.5 text-sm"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Add more</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDroppedFilesChange([])}
                      className="desk-btn desk-btn-danger px-2.5 text-sm"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span>Clear files</span>
                    </button>
                  </div>
                </div>

                <ul className="mt-3 flex max-h-[300px] flex-col gap-2 overflow-y-auto pr-0.5">
                  {droppedFiles.map((file, idx) => (
                    <DroppedFileRow
                      key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
                      file={file}
                      onRemove={() => handleRemoveFile(idx)}
                    />
                  ))}
                </ul>
              </div>

              {/* Right: actions for dropped files */}
              <div className="min-w-0 lg:border-l lg:border-[var(--desk-rule)] lg:pl-6">
                <h2 className="font-display text-base font-semibold text-[var(--ink-text)]">
                  {droppedFiles.length === 1
                    ? 'Actions for this file'
                    : 'Actions for these files'}
                </h2>

                {matchingTools.length === 0 ? (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2.5 rounded-[var(--radius-paper)] border-l-[3px] border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] p-3.5 text-sm leading-relaxed text-[var(--pencil-red-text)]"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      No single tool matches these files. Supported formats are
                      PDF, PNG, JPG, WebP, SVG, and HTML. Remove unsupported
                      files or mix only PDFs and images to see actions.
                    </span>
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {matchingTools.map((tool) => {
                      const tileKey = `drop:${tool.id}`;
                      const isMultiPdfMerge =
                        tool.id === 'merge' &&
                        droppedFiles.length > 1 &&
                        allDroppedArePdfs;
                      const isPreviewing = previewToolKey === tileKey;

                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onPointerDown={(e) => {
                            lastPointerTypeRef.current = e.pointerType;
                          }}
                          onClick={() =>
                            handleToolClick(tool, tileKey, droppedFiles)
                          }
                          onMouseEnter={() => setHoveredToolKey(tileKey)}
                          onMouseLeave={() =>
                            setHoveredToolKey((curr) =>
                              curr === tileKey ? null : curr,
                            )
                          }
                          onFocus={() => setHoveredToolKey(tileKey)}
                          onBlur={() =>
                            setHoveredToolKey((curr) =>
                              curr === tileKey ? null : curr,
                            )
                          }
                          className={[
                            'flex min-h-[56px] w-full items-center gap-3 rounded-[var(--radius-paper)] border p-2.5 text-left transition-colors motion-reduce:transition-none',
                            isMultiPdfMerge
                              ? 'border-[var(--ink-primary)] bg-[var(--highlighter-soft)] hover:bg-[var(--highlighter-soft)]'
                              : isPreviewing
                                ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)]'
                                : 'border-[var(--paper-edge)] bg-[var(--paper)] hover:border-[var(--ink-subtle)] hover:bg-[var(--paper-tint)]',
                          ].join(' ')}
                        >
                          <div className="shrink-0">
                            <ToolSheet
                              toolId={tool.id}
                              active={isToolActive(tileKey)}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display text-sm font-semibold text-[var(--ink-text)]">
                                {tool.label}
                              </span>
                              {isMultiPdfMerge && (
                                <span className="rounded-[var(--radius-paper)] bg-[var(--highlighter)] px-1.5 py-0.5 text-[11px] font-semibold leading-none text-[var(--highlighter-ink)]">
                                  Suggested
                                </span>
                              )}
                              {tool.requiresUser && !user && (
                                <MarginNoteTooltip
                                  note="Sign in required"
                                  side="top"
                                >
                                  <span
                                    className="inline-flex items-center text-[var(--ink-subtle)]"
                                    aria-hidden="true"
                                  >
                                    <Lock className="h-3.5 w-3.5" />
                                  </span>
                                </MarginNoteTooltip>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                              {isPreviewing
                                ? 'Tap again to open'
                                : tool.description}
                            </p>
                          </div>
                          <ArrowRight
                            className="h-4 w-4 shrink-0 text-[var(--ink-subtle)]"
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Searchable tool index */}
      <section
        id="tools-index"
        aria-labelledby="tools-index-heading"
        className="mt-12 sm:mt-14"
      >
        <div className="flex flex-col gap-4 border-b border-[var(--desk-rule)] pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              id="tools-index-heading"
              className="font-display text-2xl font-bold tracking-tight text-[var(--ink-text)]"
            >
              All tools
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)] tabular-nums">
              {DESK_TOOLS.length} tools organized by task.
            </p>
          </div>

          <div className="relative w-full sm:max-w-[340px]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--ink-subtle)]"
            />
            <input
              ref={effectiveSearchRef}
              id="desk-tool-search"
              name="tool-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (query) {
                    setQuery('');
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
              placeholder="Search tools, formats, or tasks..."
              aria-label="Search tools"
              className="desk-input pr-12 pl-10"
            />
            {query ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  effectiveSearchRef.current?.focus();
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-0 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-muted)] hover:text-[var(--ink-text)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              !searchFocused && (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 right-3 hidden h-5 min-w-[20px] -translate-y-1/2 items-center justify-center rounded-[4px] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-1 font-sans text-[11px] font-semibold text-[var(--ink-subtle)] sm:inline-flex"
                >
                  /
                </kbd>
              )
            )}
          </div>
        </div>

        {isSearching ? (
          <div className="mt-6">
            {searchMatches.length === 0 ? (
              <div className="paper-sheet flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center">
                <p className="text-sm text-[var(--ink-muted)]">
                  No tools match &ldquo;{query.trim()}&rdquo;. Try a format like
                  &ldquo;jpg&rdquo; or an action like &ldquo;compress&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    effectiveSearchRef.current?.focus();
                  }}
                  className="desk-btn desk-btn-secondary shrink-0"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <>
                <p className="text-sm text-[var(--ink-subtle)] tabular-nums">
                  {searchMatches.length}{' '}
                  {searchMatches.length === 1 ? 'tool matches' : 'tools match'}{' '}
                  &lsquo;{query.trim()}&rsquo;
                </p>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {searchMatches.map((tool) => {
                    const tileKey = `search:${tool.id}`;
                    const isPreviewing = previewToolKey === tileKey;
                    const needsAuth = Boolean(tool.requiresUser && !user);
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onPointerDown={(e) => {
                          lastPointerTypeRef.current = e.pointerType;
                        }}
                        onClick={() => handleToolClick(tool, tileKey)}
                        onMouseEnter={() => setHoveredToolKey(tileKey)}
                        onMouseLeave={() =>
                          setHoveredToolKey((curr) =>
                            curr === tileKey ? null : curr,
                          )
                        }
                        onFocus={() => setHoveredToolKey(tileKey)}
                        onBlur={() =>
                          setHoveredToolKey((curr) =>
                            curr === tileKey ? null : curr,
                          )
                        }
                        className={[
                          'paper-sheet paper-sheet-lift flex min-h-[76px] w-full items-start gap-3 p-3.5 text-left',
                          isPreviewing ? 'border-[var(--ink-primary)]' : '',
                        ].join(' ')}
                      >
                        <div className="shrink-0 pt-0.5">
                          <ToolSheet
                            toolId={tool.id}
                            active={isToolActive(tileKey)}
                            size="sm"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-display text-[0.9375rem] font-semibold text-[var(--ink-text)]">
                              {tool.label}
                              {needsAuth && (
                                <span className="sr-only">
                                  {' '}
                                  (sign in required)
                                </span>
                              )}
                            </span>
                            {tool.usesServerEndpoint && (
                              <span className="rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--ink-subtle)]">
                                Uses server
                              </span>
                            )}
                            {needsAuth && (
                              <MarginNoteTooltip
                                note="Sign in required"
                                side="top"
                              >
                                <span
                                  className="inline-flex items-center text-[var(--ink-subtle)]"
                                  aria-hidden="true"
                                >
                                  <Lock className="h-3.5 w-3.5" />
                                </span>
                              </MarginNoteTooltip>
                            )}
                          </div>
                          <p className="mt-1 text-sm leading-snug text-[var(--ink-muted)]">
                            {isPreviewing
                              ? 'Tap again to open'
                              : tool.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="mt-7 flex flex-col gap-10">
            {/* Popular strip */}
            <div>
              <h3 className="font-display text-sm font-semibold text-[var(--ink-subtle)]">
                Popular
              </h3>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {popularTools.map((tool) => {
                  const tileKey = `popular:${tool.id}`;
                  const isPreviewing = previewToolKey === tileKey;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onPointerDown={(e) => {
                        lastPointerTypeRef.current = e.pointerType;
                      }}
                      onClick={() => handleToolClick(tool, tileKey)}
                      onMouseEnter={() => setHoveredToolKey(tileKey)}
                      onMouseLeave={() =>
                        setHoveredToolKey((curr) =>
                          curr === tileKey ? null : curr,
                        )
                      }
                      onFocus={() => setHoveredToolKey(tileKey)}
                      onBlur={() =>
                        setHoveredToolKey((curr) =>
                          curr === tileKey ? null : curr,
                        )
                      }
                      className={[
                        'paper-sheet paper-sheet-lift flex h-full flex-col items-stretch p-3.5 text-left',
                        isPreviewing
                          ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)]'
                          : '',
                      ].join(' ')}
                    >
                      <div className="flex h-[96px] items-center justify-center rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)]">
                        <ToolSheet
                          toolId={tool.id}
                          active={isToolActive(tileKey)}
                          size="lg"
                        />
                      </div>
                      <span className="mt-3 font-display text-base font-semibold leading-snug text-[var(--ink-text)]">
                        {tool.label}
                      </span>
                      <span className="mt-1 text-sm leading-snug text-[var(--ink-muted)]">
                        {isPreviewing ? 'Tap again to open' : tool.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Grouped compact index lists */}
            {TOOL_GROUPS.map((group) => {
              const tools = group.ids
                .map((id) => getToolById(id))
                .filter((t): t is DeskTool => Boolean(t));
              return (
                <div key={group.id}>
                  <div className="flex items-baseline justify-between border-b border-[var(--desk-rule)] pb-2">
                    <h3 className="font-display text-lg font-semibold text-[var(--ink-text)]">
                      {group.title}
                    </h3>
                    <span className="text-xs font-medium text-[var(--ink-subtle)] tabular-nums">
                      {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {tools.map((tool) => {
                      const tileKey = `${group.id}:${tool.id}`;
                      const isPreviewing = previewToolKey === tileKey;
                      const needsAuth = Boolean(tool.requiresUser && !user);
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onPointerDown={(e) => {
                            lastPointerTypeRef.current = e.pointerType;
                          }}
                          onClick={() => handleToolClick(tool, tileKey)}
                          onMouseEnter={() => setHoveredToolKey(tileKey)}
                          onMouseLeave={() =>
                            setHoveredToolKey((curr) =>
                              curr === tileKey ? null : curr,
                            )
                          }
                          onFocus={() => setHoveredToolKey(tileKey)}
                          onBlur={() =>
                            setHoveredToolKey((curr) =>
                              curr === tileKey ? null : curr,
                            )
                          }
                          className={[
                            'paper-sheet paper-sheet-lift flex min-h-[72px] w-full items-start gap-3 p-3 text-left',
                            isPreviewing
                              ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)]'
                              : '',
                          ].join(' ')}
                        >
                          <div className="shrink-0 pt-0.5">
                            <ToolSheet
                              toolId={tool.id}
                              active={isToolActive(tileKey)}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-display text-[0.9375rem] font-semibold leading-snug text-[var(--ink-text)]">
                                {tool.label}
                                {needsAuth && (
                                  <span className="sr-only">
                                    {' '}
                                    (sign in required)
                                  </span>
                                )}
                              </span>
                              {tool.usesServerEndpoint && (
                                <span className="rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--ink-subtle)]">
                                  Uses server
                                </span>
                              )}
                              {needsAuth && (
                                <MarginNoteTooltip
                                  note="Sign in required"
                                  side="top"
                                >
                                  <span
                                    className="inline-flex items-center text-[var(--ink-subtle)]"
                                    aria-hidden="true"
                                  >
                                    <Lock className="h-3.5 w-3.5" />
                                  </span>
                                </MarginNoteTooltip>
                              )}
                            </div>
                            <p className="mt-0.5 text-sm leading-snug text-[var(--ink-muted)]">
                              {isPreviewing
                                ? 'Tap again to open'
                                : tool.description}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
