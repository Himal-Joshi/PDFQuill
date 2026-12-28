import { useState, type ChangeEvent } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Gauge, SlidersHorizontal } from 'lucide-react';
import { formatBytes, TARGET_SIZE_PRESETS_KB } from '../../lib/imageToolsMath.ts';

export interface TargetSizeControlProps {
  enabled: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  targetKb: number;
  onChangeTargetKb: (kb: number) => void;
  presetLabel?: string;
}

export interface CompressionStatsBannerProps {
  originalBytes: number;
  outputBytes: number;
  targetReached: boolean;
  targetKb?: number | null;
  keptOriginal?: boolean;
  textPreserved?: boolean;
  rasterizedPages?: number;
}

type SizeUnit = 'KB' | 'MB';

const MIN_TARGET_KB = 5;

function formatUnitValue(kb: number, unit: SizeUnit): string {
  if (!Number.isFinite(kb) || kb <= 0) return '';
  if (unit === 'MB') {
    return String(Number((kb / 1024).toFixed(6)));
  }
  return String(Number(kb.toFixed(2)));
}

function formatPresetLabel(kb: number): string {
  return kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`;
}

/**
 * Segmented control switching between preset quality/scale compression and an
 * exact KB/MB target file-size input with quick preset chips.
 */
export function TargetSizeControl({
  enabled,
  onToggleEnabled,
  targetKb,
  onChangeTargetKb,
  presetLabel = 'Quality & Scale',
}: TargetSizeControlProps) {
  const [unit, setUnit] = useState<SizeUnit>('KB');
  const [draftValue, setDraftValue] = useState<string | null>(null);

  const displayedValue = draftValue !== null ? draftValue : formatUnitValue(targetKb, unit);
  const isBelowMinimum = targetKb < MIN_TARGET_KB;

  const handleUnitChange = (nextUnit: SizeUnit) => {
    if (nextUnit === unit) return;
    setUnit(nextUnit);
    setDraftValue(null);
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    setDraftValue(raw);

    if (raw.trim() === '') {
      onChangeTargetKb(0);
      return;
    }

    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      const normalizedKb = unit === 'MB' ? parsed * 1024 : parsed;
      onChangeTargetKb(Number(normalizedKb.toFixed(2)));
    }
  };

  const handlePresetClick = (presetKb: number) => {
    setDraftValue(null);
    onChangeTargetKb(presetKb);
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
      <div
        role="group"
        aria-label="Compression mode"
        className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800/80"
      >
        <button
          type="button"
          aria-pressed={!enabled}
          onClick={() => onToggleEnabled(false)}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-all ${
            !enabled
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>{presetLabel}</span>
        </button>

        <button
          type="button"
          aria-pressed={enabled}
          onClick={() => onToggleEnabled(true)}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-all ${
            enabled
              ? 'bg-white text-primary shadow-sm dark:bg-slate-950 dark:text-primary'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          <Gauge size={14} aria-hidden="true" />
          <span>Exact Target Size (KB / MB)</span>
        </button>
      </div>

      {enabled && (
        <div className="space-y-3 pt-1">
          <div className="flex items-stretch gap-2">
            <label className="sr-only" htmlFor="target-size-input">
              Target file size
            </label>
            <input
              id="target-size-input"
              type="number"
              inputMode="decimal"
              min={unit === 'MB' ? 0.001 : 1}
              step={unit === 'MB' ? '0.1' : '1'}
              value={displayedValue}
              onChange={handleInputChange}
              onBlur={() => setDraftValue(null)}
              placeholder={unit === 'MB' ? '1' : '100'}
              className="input-control flex-1 font-semibold tabular-nums"
            />

            <div
              role="group"
              aria-label="Target size unit"
              className="flex shrink-0 items-center rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900"
            >
              {(['KB', 'MB'] as const).map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  aria-pressed={unit === candidate}
                  onClick={() => handleUnitChange(candidate)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    unit === candidate
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {candidate}
                </button>
              ))}
            </div>
          </div>

          {isBelowMinimum && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
            >
              <AlertCircle size={14} aria-hidden="true" className="shrink-0" />
              <span>Minimum target size is 5 KB</span>
            </p>
          )}

          <div className="flex flex-wrap gap-1.5">
            {TARGET_SIZE_PRESETS_KB.map((presetKb) => {
              const isActive = Math.round(targetKb) === presetKb;
              return (
                <button
                  key={presetKb}
                  type="button"
                  onClick={() => handlePresetClick(presetKb)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-all ${
                    isActive
                      ? 'border-primary bg-primary text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-primary/40 hover:text-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-primary/50'
                  }`}
                >
                  {formatPresetLabel(presetKb)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Summary banner displaying original vs. compressed size, percentage savings,
 * and an amber fallback notice if the target size could not be strictly reached.
 */
export function CompressionStatsBanner({
  originalBytes,
  outputBytes,
  targetReached,
  targetKb,
  keptOriginal,
  textPreserved,
  rasterizedPages,
}: CompressionStatsBannerProps) {
  const hasValidOriginal = Number.isFinite(originalBytes) && originalBytes > 0;
  const deltaPct = hasValidOriginal
    ? Math.round(((outputBytes - originalBytes) / originalBytes) * 100)
    : 0;
  const isStrictlySmaller = outputBytes < originalBytes;
  const badgeLabel = isStrictlySmaller
    ? `${deltaPct}% Saved`
    : keptOriginal || deltaPct === 0
      ? 'Kept original'
      : `+${deltaPct}%`;

  const formattedTarget =
    targetKb !== null && targetKb !== undefined && Number.isFinite(targetKb) && targetKb > 0
      ? targetKb >= 1024
        ? ` (${Number((targetKb / 1024).toFixed(2))} MB)`
        : ` (${Number(targetKb.toFixed(1))} KB)`
      : '';

  return (
    <div className="space-y-2.5" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          <span>
            Original: <strong className="font-bold">{formatBytes(originalBytes)}</strong>
          </span>
          <ArrowRight size={14} aria-hidden="true" className="text-slate-400" />
          <span>
            Output: <strong className="font-bold">{formatBytes(outputBytes)}</strong>
          </span>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
            isStrictlySmaller
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
          }`}
        >
          {isStrictlySmaller && <CheckCircle2 size={12} aria-hidden="true" />}
          {badgeLabel}
        </span>
      </div>

      {keptOriginal && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          Already optimized — kept the original file so it does not grow larger.
        </div>
      )}

      {!keptOriginal && textPreserved !== undefined && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
          {textPreserved
            ? rasterizedPages && rasterizedPages > 0
              ? `Selectable text preserved. Compressed ${rasterizedPages} image-only ${rasterizedPages === 1 ? 'page' : 'pages'}.`
              : 'Lossless optimization applied — selectable text and links preserved.'
            : `Rasterized ${rasterizedPages ?? 0} pages as JPEG (selectable text was flattened).`}
        </div>
      )}

      {!targetReached && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            Requested target{formattedTarget} could not be met without making the file unreadable
            or flattening selectable text. Returned the smallest safe file.
          </span>
        </div>
      )}
    </div>
  );
}
