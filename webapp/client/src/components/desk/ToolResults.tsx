import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, FileText, QrCode, Table2 } from 'lucide-react';
import type { ImageRemovalPreview } from '../../lib/imageProcessing';
import type { OcrTextResult } from '../../lib/ocrProcessing';
import type { MarkdownResult } from '../../lib/pdfToMdProcessing';
import { InkStamp } from './InkStamp';
import type { ToastItem } from './PaperToast';

function StampMark({ label }: { label: string }) {
  return (
    <div className="ink-stamp-mark inline-flex items-center rounded-[2px] border-2 border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] p-[2px]">
      <span className="inline-block border border-[var(--ink-primary)] px-3 py-1 font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[var(--ink-primary)]">
        {label}
      </span>
    </div>
  );
}

function getCleanBaseName(baseName: string): string {
  const trimmed = baseName.trim().replace(/\.pdf$/i, '').trim();
  return trimmed || 'document';
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function countLines(text: string): number {
  if (!text) return 0;
  return text.split(/\r\n|\r|\n/).length;
}

function useTemporaryCopied(onToast: (t: ToastItem) => void) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copyText = useCallback(
    async (key: string, value: string, successMessage: string) => {
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard unavailable');
        }
        await navigator.clipboard.writeText(value);
        setCopiedKey(key);
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
          timerRef.current = null;
        }, 2000);
        onToast({
          id: `copy-${key}-${Date.now()}`,
          message: successMessage,
          tone: 'success',
        });
      } catch {
        onToast({
          id: `copy-error-${key}-${Date.now()}`,
          message: 'Could not copy to clipboard. Select the text and copy manually.',
          tone: 'error',
        });
      }
    },
    [onToast],
  );

  return { copiedKey, copyText };
}

export interface SplitColorResultsProps {
  items: { url: string; name: string }[];
  onDownload: (url: string, name: string) => void;
  onReset: () => void;
}

export function SplitColorResults({
  items,
  onDownload,
  onReset,
}: SplitColorResultsProps) {
  const fileLabel = items.length === 1 ? '1 PDF ready.' : `${items.length} PDFs ready.`;

  return (
    <div className="paper-sheet p-5 sm:p-6">
      <div className="flex flex-col items-start gap-4">
        <StampMark label="Split" />

        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-snug text-[var(--ink-text)] sm:text-2xl">
            {fileLabel}
          </h2>
          <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
            Color and black-and-white pages have been separated into individual PDF files.
          </p>
        </div>

        <ul className="w-full divide-y divide-[var(--desk-rule)] rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper-tint)]">
          {items.map((item, index) => (
            <li
              key={`${item.name}-${index}`}
              className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <FileText
                  size={18}
                  className="shrink-0 text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
                <span
                  className="min-w-0 truncate text-sm font-medium text-[var(--ink-text)]"
                  title={item.name}
                >
                  {item.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onDownload(item.url, item.name)}
                aria-label={`Download ${item.name}`}
                className="desk-btn desk-btn-primary shrink-0 sm:min-w-[132px]"
              >
                <Download size={17} className="shrink-0" aria-hidden="true" />
                <span>Download</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="pt-1">
          <button
            type="button"
            onClick={onReset}
            className="desk-btn desk-btn-ghost px-3 text-sm underline underline-offset-4"
          >
            Split another PDF
          </button>
        </div>
      </div>
    </div>
  );
}

export interface BackgroundRemovalResultsProps {
  previews: ImageRemovalPreview[];
  downloadUrl: string;
  fileName: string;
  beforeBytes?: number;
  afterBytes?: number;
  onDownload: (url: string, name: string) => void;
  onReset: () => void;
}

export function BackgroundRemovalResults({
  previews,
  downloadUrl,
  fileName,
  beforeBytes,
  afterBytes,
  onDownload,
  onReset,
}: BackgroundRemovalResultsProps) {
  return (
    <div className="space-y-4">
      <InkStamp
        stamp="Done"
        headline="Background removed."
        beforeBytes={beforeBytes}
        afterBytes={afterBytes}
        fileName={fileName}
        downloadUrl={downloadUrl}
        onDownload={() => onDownload(downloadUrl, fileName)}
        onReset={onReset}
      />

      {previews.length > 0 && (
        <div className="space-y-4">
          {previews.map((preview, index) => (
            <section
              key={`${preview.name}-${index}`}
              className="paper-sheet p-4 sm:p-5"
              aria-label={`Before and after comparison for ${preview.name}`}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3
                  className="min-w-0 truncate text-sm font-semibold text-[var(--ink-text)]"
                  title={preview.name}
                >
                  {preview.name}
                </h3>
                <span className="text-xs font-medium text-[var(--ink-subtle)]">
                  Original vs. transparent cutout
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <figure className="space-y-1.5">
                  <figcaption className="text-xs font-medium text-[var(--ink-muted)]">
                    Original
                  </figcaption>
                  <div className="flex h-56 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--paper-edge)] bg-[var(--desk-sunk)] p-2 sm:h-64">
                    <img
                      src={preview.originalUrl}
                      alt={`Original ${preview.name}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </figure>

                <figure className="space-y-1.5">
                  <figcaption className="text-xs font-medium text-[var(--ink-muted)]">
                    Cutout
                  </figcaption>
                  <div
                    className="flex h-56 items-center justify-center overflow-hidden rounded-[2px] border border-[var(--paper-edge)] p-2 [--checker-a:#e4e8e7] [--checker-b:#ffffff] dark:[--checker-a:#242a32] dark:[--checker-b:#1b2026] sm:h-64"
                    style={{
                      backgroundImage:
                        'repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%)',
                      backgroundSize: '16px 16px',
                    }}
                  >
                    <img
                      src={preview.processedUrl}
                      alt={`Cutout ${preview.name}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                </figure>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export interface OcrExtractResultCardProps {
  result: OcrTextResult;
  baseName: string;
  onDownloadText: (content: string, mime: string, name: string) => void;
  onToast: (t: ToastItem) => void;
  onReset: () => void;
}

export function OcrExtractResultCard({
  result,
  baseName,
  onDownloadText,
  onToast,
  onReset,
}: OcrExtractResultCardProps) {
  const { copiedKey, copyText } = useTemporaryCopied(onToast);
  const cleanBase = getCleanBaseName(baseName);
  const hasText = result.text.trim().length > 0;
  const hasCsv = result.csv.trim().length > 0;
  const avgConfidence = Math.round(result.confidence);
  const isMainCopied = copiedKey === 'ocr-main';
  const pageCount = result.pages.length;

  return (
    <div className="paper-sheet space-y-5 p-5 sm:p-6">
      <div className="flex flex-col items-start gap-4">
        <StampMark label="Extracted" />

        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-snug text-[var(--ink-text)] sm:text-2xl">
            Text extracted.
          </h2>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-[var(--ink-muted)] tabular-nums">
            <span
              className={[
                'rounded-[2px] border border-[var(--paper-edge)] px-2 py-0.5 text-xs font-semibold text-[var(--ink-text)]',
                avgConfidence >= 80
                  ? 'bg-[var(--highlighter-soft)]'
                  : 'bg-[var(--desk-sunk)]',
              ].join(' ')}
            >
              {avgConfidence}% average confidence
            </span>
            {pageCount > 0 && (
              <span>
                {pageCount} {pageCount === 1 ? 'page' : 'pages'}
              </span>
            )}
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={!hasText}
            onClick={() =>
              void copyText('ocr-main', result.text, 'Copied extracted text.')
            }
            className="desk-btn desk-btn-primary"
          >
            {isMainCopied ? (
              <Check size={17} className="shrink-0" aria-hidden="true" />
            ) : (
              <Copy size={17} className="shrink-0" aria-hidden="true" />
            )}
            <span>{isMainCopied ? 'Copied' : 'Copy text'}</span>
          </button>

          <button
            type="button"
            disabled={!hasText}
            onClick={() =>
              onDownloadText(
                result.text,
                'text/plain;charset=utf-8',
                `${cleanBase}-ocr.txt`,
              )
            }
            className="desk-btn desk-btn-secondary"
          >
            <Download size={17} className="shrink-0" aria-hidden="true" />
            <span>Download .txt</span>
          </button>

          {hasCsv && (
            <button
              type="button"
              onClick={() =>
                onDownloadText(
                  result.csv,
                  'text/csv;charset=utf-8',
                  `${cleanBase}-tables.csv`,
                )
              }
              className="desk-btn desk-btn-secondary"
            >
              <Table2 size={17} className="shrink-0" aria-hidden="true" />
              <span>Download .csv</span>
            </button>
          )}

          <button
            type="button"
            onClick={onReset}
            className="desk-btn desk-btn-ghost px-3 text-sm underline underline-offset-4"
          >
            Extract another PDF
          </button>
        </div>
      </div>

      {result.qrs.length > 0 && (
        <section
          className="space-y-2.5 border-t border-[var(--desk-rule)] pt-4"
          aria-label="Detected QR codes"
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-text)]">
            <QrCode size={16} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <span>Detected QR codes ({result.qrs.length})</span>
          </h3>

          <ul className="divide-y divide-[var(--desk-rule)] rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper-tint)]">
            {result.qrs.map((qrValue, index) => {
              const key = `ocr-qr-${index}`;
              const isQrCopied = copiedKey === key;
              return (
                <li
                  key={`${key}-${qrValue}`}
                  className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <code className="min-w-0 flex-1 break-all font-mono text-xs leading-relaxed text-[var(--ink-text)] sm:text-sm">
                    {qrValue}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(key, qrValue, 'Copied QR code value.')
                    }
                    className="desk-btn desk-btn-secondary shrink-0 px-3 text-sm"
                  >
                    {isQrCopied ? (
                      <Check size={16} className="shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy size={16} className="shrink-0" aria-hidden="true" />
                    )}
                    <span>{isQrCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="space-y-2 border-t border-[var(--desk-rule)] pt-4">
        <h3 className="text-sm font-semibold text-[var(--ink-text)]">
          Extracted text
        </h3>
        {hasText ? (
          <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper-tint)] p-4 font-mono text-xs leading-relaxed text-[var(--ink-text)] sm:text-sm">
            {result.text}
          </pre>
        ) : (
          <div className="rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper-tint)] p-4 text-sm text-[var(--ink-muted)]">
            No readable text was found in this PDF.
          </div>
        )}
      </section>

      {pageCount > 0 && (
        <section
          className="space-y-2.5 border-t border-[var(--desk-rule)] pt-4"
          aria-label="Per-page confidence"
        >
          <h3 className="text-sm font-semibold text-[var(--ink-text)]">
            Per-page confidence
          </h3>
          <ul className="flex flex-wrap gap-2">
            {result.pages.map((page) => {
              const pageConfidence = Math.round(page.confidence);
              return (
                <li
                  key={page.pageNumber}
                  className={[
                    'rounded-[2px] border border-[var(--paper-edge)] px-2.5 py-1 text-xs font-medium text-[var(--ink-text)] tabular-nums',
                    pageConfidence >= 85
                      ? 'bg-[var(--highlighter-soft)]'
                      : 'bg-[var(--paper-tint)]',
                  ].join(' ')}
                >
                  Page {page.pageNumber} · {pageConfidence}%
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

export interface MarkdownResultCardProps {
  result: MarkdownResult;
  baseName: string;
  onDownloadText: (content: string, mime: string, name: string) => void;
  onToast: (t: ToastItem) => void;
  onReset: () => void;
}

export function MarkdownResultCard({
  result,
  baseName,
  onDownloadText,
  onToast,
  onReset,
}: MarkdownResultCardProps) {
  const { copiedKey, copyText } = useTemporaryCopied(onToast);
  const cleanBase = getCleanBaseName(baseName);
  const hasText = result.text.trim().length > 0;
  const isCopied = copiedKey === 'md-main';
  const words = countWords(result.text);
  const lines = countLines(result.text);

  return (
    <div className="paper-sheet space-y-5 p-5 sm:p-6">
      <div className="flex flex-col items-start gap-4">
        <StampMark label="Converted" />

        <div className="min-w-0">
          <h2 className="text-xl font-semibold leading-snug text-[var(--ink-text)] sm:text-2xl">
            Markdown ready.
          </h2>
          {hasText && (
            <p className="mt-1.5 text-sm text-[var(--ink-muted)] tabular-nums">
              {words.toLocaleString()} {words === 1 ? 'word' : 'words'} ·{' '}
              {lines.toLocaleString()} {lines === 1 ? 'line' : 'lines'}
            </p>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={!hasText}
            onClick={() =>
              void copyText('md-main', result.text, 'Copied Markdown to clipboard.')
            }
            className="desk-btn desk-btn-primary"
          >
            {isCopied ? (
              <Check size={17} className="shrink-0" aria-hidden="true" />
            ) : (
              <Copy size={17} className="shrink-0" aria-hidden="true" />
            )}
            <span>{isCopied ? 'Copied' : 'Copy Markdown'}</span>
          </button>

          <button
            type="button"
            disabled={!hasText}
            onClick={() =>
              onDownloadText(
                result.text,
                'text/markdown;charset=utf-8',
                `${cleanBase}.md`,
              )
            }
            className="desk-btn desk-btn-secondary"
          >
            <Download size={17} className="shrink-0" aria-hidden="true" />
            <span>Download .md</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            className="desk-btn desk-btn-ghost px-3 text-sm underline underline-offset-4"
          >
            Convert another PDF
          </button>
        </div>
      </div>

      <section className="space-y-2 border-t border-[var(--desk-rule)] pt-4">
        <h3 className="text-sm font-semibold text-[var(--ink-text)]">
          Markdown output
        </h3>
        {hasText ? (
          <pre className="max-h-[460px] overflow-auto whitespace-pre-wrap break-words rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper-tint)] p-4 font-mono text-xs leading-relaxed text-[var(--ink-text)] sm:text-sm">
            {result.text}
          </pre>
        ) : (
          <div className="rounded-[2px] border border-[var(--paper-edge)] bg-[var(--paper-tint)] p-4 text-sm text-[var(--ink-muted)]">
            No Markdown content was extracted from this PDF.
          </div>
        )}
      </section>
    </div>
  );
}
