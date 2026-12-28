import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface MarginNoteTooltipProps {
  note: string;
  children: ReactNode;
  side?: 'right' | 'top' | 'bottom';
}

type ResolvedSide = 'right' | 'top' | 'bottom';

export function MarginNoteTooltip({ note, children, side = 'top' }: MarginNoteTooltipProps) {
  const tooltipId = useId();
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [resolvedSide, setResolvedSide] = useState<ResolvedSide>(side);
  const [shiftX, setShiftX] = useState(0);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const updatePlacement = useCallback(() => {
    const el = wrapperRef.current;
    if (!el || typeof window === 'undefined') {
      setResolvedSide(side);
      setShiftX(0);
      return;
    }

    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const estimatedWidth = Math.min(200, Math.max(84, note.length * 7.2 + 24));
    const estimatedHeight = 36;

    let nextSide: ResolvedSide = side;

    if (side === 'right' && vw - rect.right < estimatedWidth + 20) {
      nextSide = rect.top > estimatedHeight + 24 ? 'top' : 'bottom';
    } else if (side === 'top' && rect.top < estimatedHeight + 18) {
      nextSide = vh - rect.bottom > estimatedHeight + 18 ? 'bottom' : 'top';
    } else if (side === 'bottom' && vh - rect.bottom < estimatedHeight + 18) {
      nextSide = rect.top > estimatedHeight + 18 ? 'top' : 'bottom';
    }

    let nextShiftX = 0;
    if (nextSide === 'top' || nextSide === 'bottom') {
      const center = rect.left + rect.width / 2;
      const half = estimatedWidth / 2;
      const pad = 12;
      if (center - half < pad) {
        nextShiftX = pad - (center - half);
      } else if (center + half > vw - pad) {
        nextShiftX = vw - pad - (center + half);
      }
    }

    setResolvedSide(nextSide);
    setShiftX(Math.round(nextShiftX));
  }, [note, side]);

  const showNote = useCallback(() => {
    clearCloseTimer();
    updatePlacement();
    setOpen(true);
  }, [clearCloseTimer, updatePlacement]);

  const scheduleHide = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 90);
  }, [clearCloseTimer]);

  // Dismiss on Escape (WCAG 1.4.13) or outside touch tap while open
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearCloseTimer();
        setOpen(false);
      }
    };

    const handleOutsidePointer = (event: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        clearCloseTimer();
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleOutsidePointer);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handleOutsidePointer);
    };
  }, [open, clearCloseTimer]);

  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  const handlePointerEnter = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === 'touch') return;
    showNote();
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === 'touch') return;
    scheduleHide();
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === 'touch') {
      if (open) {
        clearCloseTimer();
        setOpen(false);
      } else {
        showNote();
      }
    }
  };

  const handleFocus = () => {
    showNote();
  };

  const handleBlur = (event: FocusEvent<HTMLSpanElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      clearCloseTimer();
      setOpen(false);
    }
  };

  // Wire aria-describedby cleanly onto the wrapped control when it's a single React element
  let describedChild = children;
  if (isValidElement<Record<string, unknown>>(children)) {
    const existing = children.props['aria-describedby'];
    const merged =
      typeof existing === 'string' && existing.trim().length > 0
        ? existing.split(/\s+/).includes(tooltipId)
          ? existing
          : `${existing} ${tooltipId}`
        : tooltipId;
    describedChild = cloneElement(children as ReactElement<Record<string, unknown>>, {
      'aria-describedby': merged,
    });
  }

  const positionClass =
    resolvedSide === 'right'
      ? 'left-full top-1/2 -translate-y-1/2 pl-3 flex-row'
      : resolvedSide === 'bottom'
        ? 'top-full left-1/2 -translate-x-1/2 pt-2.5 flex-col'
        : 'bottom-full left-1/2 -translate-x-1/2 pb-2.5 flex-col-reverse';

  const hiddenTransform =
    resolvedSide === 'right'
      ? 'translateX(-4px)'
      : resolvedSide === 'bottom'
        ? `translateX(${shiftX}px) translateY(-4px)`
        : `translateX(${shiftX}px) translateY(4px)`;

  const openTransform =
    resolvedSide === 'right' ? 'translateX(0)' : `translateX(${shiftX}px) translateY(0)`;

  return (
    <span
      ref={wrapperRef}
      className="relative inline-flex items-center"
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {describedChild}

      <span
        id={tooltipId}
        role="tooltip"
        data-open={open ? 'true' : 'false'}
        className={[
          'margin-note-popover absolute z-40 flex items-center whitespace-nowrap',
          positionClass,
        ].join(' ')}
        style={{
          transform: open ? openTransform : hiddenTransform,
        }}
      >
        {/* Short hand-drawn SVG leader line */}
        {resolvedSide === 'right' ? (
          <svg
            width="14"
            height="10"
            viewBox="0 0 14 10"
            aria-hidden="true"
            className="shrink-0 -ml-3"
          >
            <path
              d="M1 6 C5 4, 9 4, 13 5"
              fill="none"
              stroke="var(--ink-muted)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        ) : resolvedSide === 'bottom' ? (
          <svg
            width="14"
            height="10"
            viewBox="0 0 14 10"
            aria-hidden="true"
            className="shrink-0 -mt-2.5"
          >
            <path
              d="M7 1 C6 4, 8 7, 7 9.5"
              fill="none"
              stroke="var(--ink-muted)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg
            width="14"
            height="10"
            viewBox="0 0 14 10"
            aria-hidden="true"
            className="shrink-0 -mb-2.5"
          >
            <path
              d="M7 9 C6 6, 8 3, 7 0.5"
              fill="none"
              stroke="var(--ink-muted)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        )}

        <span className="max-w-[200px] whitespace-normal rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper)] px-2.5 py-1 text-xs font-medium leading-tight text-[var(--ink-text)] shadow-[var(--shadow-paper)]">
          {note}
        </span>
      </span>
    </span>
  );
}
