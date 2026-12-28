import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'error' | 'success';
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface PaperToastProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

function getAccentClass(tone: ToastItem['tone']): string {
  switch (tone) {
    case 'error':
      return 'border-l-[var(--pencil-red)]';
    case 'success':
      return 'border-l-[var(--highlighter)]';
    default:
      return 'border-l-[var(--ink-primary)]';
  }
}

function PaperToastSlip({ toast, onDismiss }: { toast: ToastItem; onDismiss: () => void }) {
  const prefersReducedMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);

  const durationMs = toast.durationMs ?? 5000;
  const remainingRef = useRef(durationMs);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (durationMs <= 0) return;
    if (paused) {
      clearTimer();
      if (startedAtRef.current > 0) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
        startedAtRef.current = 0;
      }
      return;
    }

    if (remainingRef.current <= 0) {
      timerRef.current = window.setTimeout(() => onDismissRef.current(), 0);
      return clearTimer;
    }

    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      onDismissRef.current();
    }, remainingRef.current);

    return clearTimer;
  }, [durationMs, paused, clearTimer]);

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setPaused(false);
    }
  };

  const handleAction = () => {
    clearTimer();
    toast.onAction?.();
    onDismiss();
  };

  const isError = toast.tone === 'error';

  return (
    <motion.div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 18 }}
      animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
      transition={
        prefersReducedMotion
          ? { duration: 0.12 }
          : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
      }
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={handleBlur}
      className={[
        'pointer-events-auto relative w-full max-w-md overflow-hidden rounded-[2px] border border-[var(--paper-edge)] border-l-[3px] bg-[var(--paper)] text-[var(--ink-text)] shadow-[var(--shadow-paper-lifted)]',
        getAccentClass(toast.tone),
      ].join(' ')}
    >
      <div className="flex min-h-[52px] items-center gap-2 py-1 pl-3.5 pr-1">
        <p className="min-w-0 flex-1 py-1.5 text-sm leading-snug text-[var(--ink-text)]">
          {toast.message}
        </p>

        <div className="flex shrink-0 items-center gap-0.5">
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={handleAction}
              className="desk-btn desk-btn-ghost h-11 min-w-[44px] px-3 text-sm font-semibold text-[var(--ink-primary)]"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              clearTimer();
              onDismiss();
            }}
            className="desk-btn desk-btn-ghost h-11 w-11 px-0"
            aria-label="Dismiss notification"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {durationMs > 0 && toast.actionLabel && (
        <div className="h-[2px] w-full bg-[var(--desk-sunk)]" aria-hidden="true">
          <div
            className="paper-toast-timer h-full w-full bg-[var(--ink-primary)]"
            style={{
              animationDuration: `${durationMs}ms`,
              animationPlayState: paused ? 'paused' : 'running',
            }}
          />
        </div>
      )}
    </motion.div>
  );
}

export function PaperToast({ toast, onDismiss }: PaperToastProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
      <AnimatePresence mode="wait">
        {toast ? <PaperToastSlip key={toast.id} toast={toast} onDismiss={onDismiss} /> : null}
      </AnimatePresence>
    </div>
  );
}
