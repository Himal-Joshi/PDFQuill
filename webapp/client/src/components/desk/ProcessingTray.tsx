export interface ProcessingTrayProps {
  label: string;
  progress: number;
  processedCount?: number;
  totalCount?: number;
  onCancel?: () => void;
  cancelLabel?: string;
}

export function ProcessingTray({
  label,
  progress,
  processedCount,
  totalCount,
  onCancel,
  cancelLabel = 'Cancel',
}: ProcessingTrayProps) {
  const safeProgress = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;
  const rounded = Math.round(safeProgress);

  const hasCounts =
    typeof processedCount === 'number' &&
    typeof totalCount === 'number' &&
    totalCount > 0;

  const visualSlotCount = hasCounts ? Math.min(6, Math.max(1, totalCount)) : 3;
  const clampedProcessed = hasCounts
    ? Math.min(totalCount, Math.max(0, processedCount))
    : undefined;

  // Determine how many visual tokens belong strictly in Out vs moving vs In from real progress
  const outCount = Math.floor((safeProgress / 100) * visualSlotCount);
  const inCount = Math.max(0, visualSlotCount - outCount - (safeProgress > 0 && safeProgress < 100 ? 1 : 0));
  const hasActiveSheet = safeProgress > 0 && safeProgress < 100;

  return (
    <div
      className="paper-sheet p-4 sm:p-5"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[var(--ink-text)]">{label}</p>
          <p className="mt-0.5 text-xs text-[var(--ink-subtle)] tabular-nums">
            <span className="font-semibold text-[var(--ink-text)]">{rounded}%</span>
            {hasCounts && clampedProcessed !== undefined
              ? ` · ${clampedProcessed} of ${totalCount}`
              : ''}
          </p>
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="desk-btn desk-btn-secondary shrink-0 px-3.5 text-sm"
          >
            {cancelLabel}
          </button>
        )}
      </div>

      {/* Physical In -> Out desk tray driven strictly by real progress */}
      <div
        className="mt-4 flex items-center gap-3"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
      >
        {/* In tray */}
        <div className="flex w-16 shrink-0 flex-col items-center gap-1">
          <div className="flex h-11 w-full flex-col-reverse items-center justify-start gap-[2px] rounded-[2px] border border-t-0 border-[var(--paper-edge)] bg-[var(--desk-sunk)] px-2 pb-1.5">
            {Array.from({ length: inCount }).map((_, idx) => (
              <span
                key={`in-${idx}`}
                className="processing-sheet-token block h-[4px] w-full rounded-[1px] border border-[var(--paper-edge)] bg-[var(--paper)]"
              />
            ))}
          </div>
          <span className="text-[11px] font-medium text-[var(--ink-subtle)]">In</span>
        </div>

        {/* Desk track with moving sheet position strictly mapped to safeProgress */}
        <div className="relative flex-1 pb-4 pt-1">
          <div className="relative h-8 w-full overflow-hidden border-b border-dashed border-[var(--desk-rule)]">
            {hasActiveSheet && (
              <div
                className="processing-sheet-token absolute bottom-1.5 left-0 top-0 w-full"
                style={{ transform: `translateX(${safeProgress}%)` }}
              >
                <div
                  className="processing-sheet-token flex h-full w-6 flex-col justify-center gap-1 rounded-[2px] border border-[var(--ink-primary)] bg-[var(--paper)] px-1 shadow-[var(--shadow-paper)]"
                  style={{ transform: `translateX(-${safeProgress}%)` }}
                >
                  <span className="block h-[2px] w-full bg-[var(--ink-primary)]" />
                  <span className="block h-[1.5px] w-3/4 bg-[var(--paper-edge)]" />
                </div>
              </div>
            )}
          </div>

          {/* Crisp real-progress hairline */}
          <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-[1px] bg-[var(--desk-sunk)]">
            <div
              className="processing-sheet-token h-full w-full origin-left bg-[var(--ink-primary)]"
              style={{ transform: `scaleX(${safeProgress / 100})` }}
            />
          </div>
        </div>

        {/* Out tray */}
        <div className="flex w-16 shrink-0 flex-col items-center gap-1">
          <div className="flex h-11 w-full flex-col-reverse items-center justify-start gap-[2px] rounded-[2px] border border-t-0 border-[var(--paper-edge)] bg-[var(--desk-sunk)] px-2 pb-1.5">
            {Array.from({ length: outCount }).map((_, idx) => (
              <span
                key={`out-${idx}`}
                className="processing-sheet-token block h-[4px] w-full rounded-[1px] border border-[var(--ink-primary)] bg-[var(--paper)]"
              />
            ))}
          </div>
          <span className="text-[11px] font-medium text-[var(--ink-subtle)]">Out</span>
        </div>
      </div>
    </div>
  );
}
