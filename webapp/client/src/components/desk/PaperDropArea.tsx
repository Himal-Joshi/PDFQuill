import { useId, useRef, useState } from 'react';
import { AlertCircle, FileUp, Upload } from 'lucide-react';

export interface PaperDropAreaProps {
  accept?: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  headline?: string;
  hint?: string;
  buttonLabel?: string;
  compact?: boolean;
  error?: string | null;
  className?: string;
  id?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function PaperDropArea({
  accept = '.pdf,.png,.jpg,.jpeg,.webp,.svg,.html,.htm',
  multiple = true,
  onFiles,
  headline = 'Drop files on the desk',
  hint = 'PDF, PNG, JPG, WebP, SVG, or HTML. Processed locally in your browser.',
  buttonLabel = 'Choose files',
  compact = false,
  error = null,
  className = '',
  id,
}: PaperDropAreaProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const autoId = useId();
  const resolvedInputId = id ?? autoId;
  const dragDepthRef = useRef(0);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const pointerPosRef = useRef({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragCount, setDragCount] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  const emitFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    onFiles(multiple ? files : files.slice(0, 1));
  };

  const openPicker = () => {
    inputRef.current?.click();
  };

  const handleTrayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) return;
    openPicker();
  };

  const updateFloatingPosition = (clientX: number, clientY: number) => {
    pointerPosRef.current = { x: clientX, y: clientY };
    if (floatingRef.current) {
      floatingRef.current.style.transform = `translate3d(${clientX + 16}px, ${clientY + 14}px, 0) rotate(-3deg)`;
    }
  };

  const setFloatingNode = (node: HTMLDivElement | null) => {
    floatingRef.current = node;
    if (node) {
      const { x, y } = pointerPosRef.current;
      node.style.transform = `translate3d(${x + 16}px, ${y + 14}px, 0) rotate(-3deg)`;
    }
  };

  const hasFiles = (e: React.DragEvent<HTMLDivElement>) =>
    Array.from(e.dataTransfer.types || []).includes('Files');

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    pointerPosRef.current = { x: e.clientX, y: e.clientY };
    if (dragDepthRef.current === 1) {
      setReduceMotion(prefersReducedMotion());
      setDragCount(e.dataTransfer.items ? e.dataTransfer.items.length : 0);
      setIsDragging(true);
    }
    updateFloatingPosition(e.clientX, e.clientY);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!reduceMotion) {
      updateFloatingPosition(e.clientX, e.clientY);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
      setDragCount(0);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    setDragCount(0);
    emitFiles(e.dataTransfer.files);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    emitFiles(e.currentTarget.files);
    e.currentTarget.value = '';
  };

  const tickColor = isDragging
    ? 'border-[var(--ink-primary)]'
    : 'border-[var(--ink-subtle)]';

  const floatingLabel =
    dragCount > 1 ? `${dragCount} files` : 'Drop on desk';

  return (
    <div className={className}>
      <div
        role="region"
        aria-label={headline}
        onClick={handleTrayClick}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={[
          'paper-sheet relative cursor-pointer select-none transition-colors motion-reduce:transition-none',
          compact ? 'px-4 py-4 sm:px-5 sm:py-4' : 'px-5 py-8 sm:px-8 sm:py-11',
          isDragging
            ? 'border-[var(--highlighter)] bg-[var(--highlighter-soft)] shadow-[inset_0_0_0_2px_var(--highlighter),var(--shadow-paper-lifted)]'
            : 'border-[var(--paper-edge)] bg-[var(--paper)] hover:border-[var(--ink-subtle)] hover:bg-[var(--paper-tint)]',
        ].join(' ')}
      >
        {/* 12px L-shaped registration corner ticks */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-2 left-2 h-3 w-3 border-t-2 border-l-2 transition-colors motion-reduce:transition-none ${tickColor}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-2 right-2 h-3 w-3 border-t-2 border-r-2 transition-colors motion-reduce:transition-none ${tickColor}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-2 left-2 h-3 w-3 border-b-2 border-l-2 transition-colors motion-reduce:transition-none ${tickColor}`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-2 right-2 h-3 w-3 border-b-2 border-r-2 transition-colors motion-reduce:transition-none ${tickColor}`}
        />

        <input
          ref={inputRef}
          id={resolvedInputId}
          type="file"
          accept={accept}
          multiple={multiple}
          aria-label={buttonLabel}
          onChange={handleInputChange}
          className="sr-only"
          tabIndex={-1}
        />

        <div
          className={[
            'flex gap-4',
            compact
              ? 'flex-col items-start sm:flex-row sm:items-center sm:justify-between'
              : 'flex-col items-start sm:flex-row sm:items-center sm:justify-between',
          ].join(' ')}
        >
          <div className="flex items-start gap-3.5 sm:items-center">
            <span
              aria-hidden="true"
              className={[
                'inline-flex shrink-0 items-center justify-center rounded-[var(--radius-paper)] border transition-colors motion-reduce:transition-none',
                compact ? 'h-10 w-10' : 'h-12 w-12',
                isDragging
                  ? 'border-[var(--ink-primary)] bg-[var(--highlighter)] text-[var(--highlighter-ink)]'
                  : 'border-[var(--paper-edge)] bg-[var(--paper-tint)] text-[var(--ink-primary)]',
              ].join(' ')}
            >
              {isDragging ? (
                <FileUp className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
              ) : (
                <Upload className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
              )}
            </span>

            <div className="min-w-0">
              <p
                className={[
                  'font-display font-semibold tracking-tight text-[var(--ink-text)]',
                  compact ? 'text-base leading-snug' : 'text-lg sm:text-xl leading-snug',
                ].join(' ')}
              >
                {isDragging ? 'Release to place on desk' : headline}
              </p>
              <p className="mt-1 text-sm text-[var(--ink-muted)] leading-relaxed">
                {hint}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openPicker();
            }}
            className="desk-btn desk-btn-primary shrink-0"
          >
            {buttonLabel}
          </button>
        </div>
      </div>

      {isDragging && !reduceMotion && (
        <div
          ref={setFloatingNode}
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 z-50 flex items-center gap-2 rounded-[var(--radius-paper)] border border-[var(--ink-primary)] bg-[var(--paper)] px-3 py-2 text-xs font-semibold text-[var(--ink-text)] shadow-[var(--shadow-paper-lifted)] will-change-transform"
        >
          <span className="h-5 w-4 shrink-0 rounded-[1px] border border-[var(--paper-edge)] bg-[var(--highlighter-soft)]" />
          <span className="whitespace-nowrap">{floatingLabel}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-[var(--radius-paper)] border-l-[3px] border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--pencil-red-text)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
