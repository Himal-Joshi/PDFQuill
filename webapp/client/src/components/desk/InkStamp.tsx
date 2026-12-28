import { Download } from 'lucide-react';
import { formatBytes } from '../../data/tools';

export interface InkStampProps {
  stamp: string;
  headline: string;
  beforeBytes?: number;
  afterBytes?: number;
  pageCount?: number;
  fileName: string;
  downloadUrl: string;
  onDownload?: () => void;
  secondaryAction?: { label: string; onClick: () => void };
  onReset?: () => void;
}

function getDeltaSummary(beforeBytes: number, afterBytes: number): {
  text: string;
  saved: boolean;
} {
  const diff = afterBytes - beforeBytes;
  if (diff === 0) return { text: 'Same size', saved: false };
  const pct = Math.round((Math.abs(diff) / beforeBytes) * 100);
  if (diff < 0) return { text: `−${pct}%`, saved: true };
  return { text: `+${pct}%`, saved: false };
}

export function InkStamp({
  stamp,
  headline,
  beforeBytes,
  afterBytes,
  pageCount,
  fileName,
  downloadUrl,
  onDownload,
  secondaryAction,
  onReset,
}: InkStampProps) {
  const showComparison =
    typeof beforeBytes === 'number' &&
    typeof afterBytes === 'number' &&
    beforeBytes > 0;

  const delta = showComparison ? getDeltaSummary(beforeBytes, afterBytes) : null;

  return (
    <div className="paper-sheet p-5 sm:p-6">
      <div className="flex flex-col items-start gap-4">
        {/* Crisp fountain-pen rectangular ink stamp */}
        <div className="ink-stamp-mark inline-flex items-center rounded-[2px] border-2 border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] p-[2px]">
          <span className="inline-block border border-[var(--ink-primary)] px-3 py-1 font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[var(--ink-primary)]">
            {stamp}
          </span>
        </div>

        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-snug text-[var(--ink-text)] sm:text-2xl">
            {headline}
          </h2>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-[var(--ink-muted)] tabular-nums">
            {showComparison && (
              <span className="inline-flex flex-wrap items-center gap-2">
                <span>{formatBytes(beforeBytes)}</span>
                <span aria-hidden="true">→</span>
                <strong className="font-semibold text-[var(--ink-text)]">
                  {formatBytes(afterBytes)}
                </strong>
                {delta && (
                  <span
                    className={[
                      'rounded-[2px] px-1.5 py-0.5 text-xs font-semibold',
                      delta.saved
                        ? 'bg-[var(--highlighter-soft)] text-[var(--ink-text)]'
                        : 'bg-[var(--desk-sunk)] text-[var(--ink-muted)]',
                    ].join(' ')}
                  >
                    {delta.text}
                  </span>
                )}
              </span>
            )}

            {!showComparison && typeof afterBytes === 'number' && (
              <strong className="font-semibold text-[var(--ink-text)]">
                {formatBytes(afterBytes)}
              </strong>
            )}

            {typeof pageCount === 'number' && (
              <span>
                {showComparison || typeof afterBytes === 'number' ? '· ' : ''}
                {pageCount} {pageCount === 1 ? 'page' : 'pages'}
              </span>
            )}
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 pt-1">
          {onDownload ? (
            <button
              type="button"
              onClick={onDownload}
              className="desk-btn desk-btn-primary max-w-full"
            >
              <Download size={17} className="shrink-0" aria-hidden="true" />
              <span className="truncate">Download {fileName}</span>
            </button>
          ) : (
            <a
              href={downloadUrl}
              download={fileName}
              className="desk-btn desk-btn-primary max-w-full"
            >
              <Download size={17} className="shrink-0" aria-hidden="true" />
              <span className="truncate">Download {fileName}</span>
            </a>
          )}

          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="desk-btn desk-btn-secondary"
            >
              {secondaryAction.label}
            </button>
          )}

          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="desk-btn desk-btn-ghost px-3 text-sm underline underline-offset-4"
            >
              Start over
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
