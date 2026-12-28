import { useId, useRef, useState, type ReactNode } from 'react';
import { Eye, EyeOff, Upload, X } from 'lucide-react';
import type { ToolId } from '../../data/tools';
import { OCR_LANGUAGES } from '../../lib/ocrProcessing';

export type OptionsPanelToolId = Exclude<
  ToolId,
  | 'merge'
  | 'edit-pdf'
  | 'image-merge'
  | 'passport-photo'
  | 'crop-image'
  | 'signature-maker'
  | 'resize-image'
>;

export interface ToolOptionsPanelProps {
  toolId: OptionsPanelToolId;
  files: File[];
  user: { email: string; token: string } | null;
  onNavigate: (path: string) => void;
  splitMode: 'all' | 'range' | 'color';
  setSplitMode: (m: 'all' | 'range' | 'color') => void;
  pageRange: string;
  setPageRange: (v: string) => void;
  compressLevel: 'low' | 'medium' | 'high';
  setCompressLevel: (l: 'low' | 'medium' | 'high') => void;
  rotation: number;
  setRotation: (r: number) => void;
  rotationMode: 'all' | 'specific';
  setRotationMode: (m: 'all' | 'specific') => void;
  rotationPages: string;
  setRotationPages: (v: string) => void;
  watermarkMode: 'text' | 'image';
  setWatermarkMode: (m: 'text' | 'image') => void;
  watermarkText: string;
  setWatermarkText: (v: string) => void;
  watermarkImage: File | null;
  setWatermarkImage: (f: File | null) => void;
  organizeAction: 'reorder' | 'delete';
  setOrganizeAction: (a: 'reorder' | 'delete') => void;
  imageQuality: number;
  setImageQuality: (q: number) => void;
  imageScale: number;
  setImageScale: (s: number) => void;
  ocrLanguage: string;
  setOcrLanguage: (l: string) => void;
  ocrAutoRotate: boolean;
  setOcrAutoRotate: (v: boolean) => void;
  ocrDetectQr: boolean;
  setOcrDetectQr: (v: boolean) => void;
  ocrExtractTables: boolean;
  setOcrExtractTables: (v: boolean) => void;
  htmlContent: string;
  setHtmlContent: (v: string) => void;
  pdfPassword: string;
  setPdfPassword: (v: string) => void;
}

interface DeskNoteProps {
  tone?: 'neutral' | 'caution' | 'notice';
  children: ReactNode;
}

function DeskNote({ tone = 'neutral', children }: DeskNoteProps) {
  const toneClasses =
    tone === 'caution'
      ? 'border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] text-[var(--ink-text)]'
      : tone === 'notice'
        ? 'border-[var(--desk-rule)] bg-[var(--highlighter-soft)] text-[var(--ink-text)]'
        : 'border-[var(--desk-rule)] bg-[var(--paper-tint)] text-[var(--ink-muted)]';

  return (
    <div
      className={`rounded-[var(--radius-paper)] border-l-2 px-3.5 py-2.5 text-sm leading-relaxed ${toneClasses}`}
    >
      {children}
    </div>
  );
}

interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

interface SegmentedGroupProps<T extends string | number> {
  legend: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  columns?: 2 | 3;
}

function SegmentedGroup<T extends string | number>({
  legend,
  options,
  value,
  onChange,
  columns = 3,
}: SegmentedGroupProps<T>) {
  const hasHints = options.some((option) => Boolean(option.hint));
  const gridCols = hasHints
    ? 'grid-cols-1'
    : columns === 2
      ? 'grid-cols-2'
      : 'grid-cols-3';

  return (
    <fieldset className="space-y-2 border-0 p-0">
      <legend className="text-sm font-semibold text-[var(--ink-text)]">{legend}</legend>
      <div className={`grid gap-2 ${gridCols}`} role="radiogroup" aria-label={legend}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={String(option.value)}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              className={`min-h-[44px] rounded-[var(--radius-btn)] border px-3 py-2 text-left transition-colors ${
                active
                  ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] text-[var(--ink-text)]'
                  : 'border-[var(--paper-edge)] bg-[var(--paper)] text-[var(--ink-text)] hover:border-[var(--ink-subtle)] hover:bg-[var(--paper-tint)]'
              }`}
            >
              <span
                className={`block text-sm font-semibold ${
                  active ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-text)]'
                }`}
              >
                {option.label}
              </span>
              {option.hint && (
                <span className="mt-0.5 block text-xs leading-snug text-[var(--ink-muted)]">
                  {option.hint}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

interface RangeSliderRowProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  onChange: (value: number) => void;
  hint?: string;
}

function RangeSliderRow({
  id,
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
  hint,
}: RangeSliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-[var(--ink-text)]">
          {label}
        </label>
        <output
          htmlFor={id}
          className="tabular-nums text-sm font-semibold text-[var(--ink-primary)]"
        >
          {displayValue}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="block min-h-[44px] w-full cursor-pointer accent-[var(--ink-primary)]"
      />
      {hint && <p className="text-xs leading-relaxed text-[var(--ink-muted)]">{hint}</p>}
    </div>
  );
}

interface CheckboxRowProps {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function CheckboxRow({ id, label, hint, checked, onChange }: CheckboxRowProps) {
  return (
    <label
      htmlFor={id}
      className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[var(--radius-btn)] border px-3 py-2 transition-colors ${
        checked
          ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)]'
          : 'border-[var(--paper-edge)] bg-[var(--paper)] hover:border-[var(--ink-subtle)] hover:bg-[var(--paper-tint)]'
      }`}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 shrink-0 cursor-pointer accent-[var(--ink-primary)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[var(--ink-text)]">{label}</span>
        {hint && <span className="block text-xs text-[var(--ink-muted)]">{hint}</span>}
      </span>
    </label>
  );
}

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  helper: string;
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  helper,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-semibold text-[var(--ink-text)]">
        {label}
      </label>
      <div className="flex items-stretch gap-2">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className="desk-input min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="desk-btn desk-btn-secondary min-h-[44px] min-w-[44px] shrink-0 px-3"
        >
          {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
      <p className="text-xs leading-relaxed text-[var(--ink-muted)]">{helper}</p>
    </div>
  );
}

export function ToolOptionsPanel({
  toolId,
  files,
  user,
  onNavigate,
  splitMode,
  setSplitMode,
  pageRange,
  setPageRange,
  compressLevel,
  setCompressLevel,
  rotation,
  setRotation,
  rotationMode,
  setRotationMode,
  rotationPages,
  setRotationPages,
  watermarkMode,
  setWatermarkMode,
  watermarkText,
  setWatermarkText,
  watermarkImage,
  setWatermarkImage,
  organizeAction,
  setOrganizeAction,
  imageQuality,
  setImageQuality,
  imageScale,
  setImageScale,
  ocrLanguage,
  setOcrLanguage,
  ocrAutoRotate,
  setOcrAutoRotate,
  ocrDetectQr,
  setOcrDetectQr,
  ocrExtractTables,
  setOcrExtractTables,
  htmlContent,
  setHtmlContent,
  pdfPassword,
  setPdfPassword,
}: ToolOptionsPanelProps) {
  const uid = useId();
  const watermarkInputRef = useRef<HTMLInputElement>(null);

  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const scaleFactor = (value: number) => `${Number(value.toFixed(1))}×`;

  switch (toolId) {
    case 'compress':
      return (
        <div className="space-y-3">
          <SegmentedGroup
            legend="Compression level"
            value={compressLevel}
            onChange={setCompressLevel}
            options={[
              { value: 'low', label: 'Low', hint: 'Lighter shrinkage, sharpest pages.' },
              { value: 'medium', label: 'Medium', hint: 'Balanced size for email and sharing.' },
              { value: 'high', label: 'Strong', hint: 'Smallest file, softer fine detail.' },
            ]}
          />
          <DeskNote>
            Compression rasterizes each page to shrink file size. Pages stay crisp and easy to
            read, but selectable text becomes image content.
          </DeskNote>
        </div>
      );

    case 'split':
      return (
        <div className="space-y-3">
          <SegmentedGroup
            legend="Split mode"
            value={splitMode}
            onChange={setSplitMode}
            options={[
              { value: 'all', label: 'Every page', hint: 'ZIP archive with one PDF per page.' },
              { value: 'range', label: 'Page range', hint: 'Extract exact pages or spans.' },
              {
                value: 'color',
                label: 'Color & B&W',
                hint: 'Saves Color_Pages.pdf and BW_Pages.pdf.',
              },
            ]}
          />

          {splitMode === 'range' && (
            <div className="space-y-1.5">
              <label
                htmlFor={`${uid}-split-range`}
                className="block text-sm font-semibold text-[var(--ink-text)]"
              >
                Pages to extract
              </label>
              <input
                id={`${uid}-split-range`}
                type="text"
                value={pageRange}
                onChange={(e) => setPageRange(e.target.value)}
                placeholder="1,3,5-7"
                className="desk-input tabular-nums"
              />
              <p className="text-xs text-[var(--ink-muted)]">
                Separate pages with commas and ranges with hyphens, for example{' '}
                <span className="tabular-nums font-medium text-[var(--ink-text)]">1,3,5-7</span>.
              </p>
            </div>
          )}

          {splitMode === 'color' && !user && (
            <DeskNote tone="caution">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <p>Sign in to split a PDF into separate color and black-and-white files.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  className="desk-btn desk-btn-secondary shrink-0"
                >
                  Log in
                </button>
              </div>
            </DeskNote>
          )}
        </div>
      );

    case 'rotate':
      return (
        <div className="space-y-4">
          <SegmentedGroup
            legend="Which pages to rotate"
            columns={2}
            value={rotationMode}
            onChange={setRotationMode}
            options={[
              { value: 'all', label: 'All pages' },
              { value: 'specific', label: 'Specific pages' },
            ]}
          />

          {rotationMode === 'specific' && (
            <div className="space-y-1.5">
              <label
                htmlFor={`${uid}-rotate-pages`}
                className="block text-sm font-semibold text-[var(--ink-text)]"
              >
                Pages to rotate
              </label>
              <input
                id={`${uid}-rotate-pages`}
                type="text"
                value={rotationPages}
                onChange={(e) => setRotationPages(e.target.value)}
                placeholder="1,3,5-7"
                className="desk-input tabular-nums"
              />
              <p className="text-xs text-[var(--ink-muted)]">
                Use commas and hyphens, for example{' '}
                <span className="tabular-nums font-medium text-[var(--ink-text)]">1,3,5-7</span>.
              </p>
            </div>
          )}

          <SegmentedGroup
            legend="Clockwise angle"
            value={rotation}
            onChange={setRotation}
            options={[
              { value: 90, label: '90°', hint: 'Quarter turn right' },
              { value: 180, label: '180°', hint: 'Turn upside down' },
              { value: 270, label: '270°', hint: 'Quarter turn left' },
            ]}
          />
        </div>
      );

    case 'watermark':
      return (
        <div className="space-y-3">
          <SegmentedGroup
            legend="Watermark type"
            columns={2}
            value={watermarkMode}
            onChange={setWatermarkMode}
            options={[
              { value: 'text', label: 'Text', hint: 'Stamp a short phrase across pages.' },
              { value: 'image', label: 'Image', hint: 'Overlay a PNG or JPG logo.' },
            ]}
          />

          {watermarkMode === 'text' ? (
            <div className="space-y-1.5">
              <label
                htmlFor={`${uid}-wm-text`}
                className="block text-sm font-semibold text-[var(--ink-text)]"
              >
                Watermark text
              </label>
              <input
                id={`${uid}-wm-text`}
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="Confidential"
                className="desk-input"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <label
                htmlFor={`${uid}-wm-image`}
                className="block text-sm font-semibold text-[var(--ink-text)]"
              >
                Watermark image
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={watermarkInputRef}
                  id={`${uid}-wm-image`}
                  type="file"
                  accept=".png,.jpg,.jpeg"
                  onChange={(e) => {
                    const selected = e.target.files?.[0] ?? null;
                    setWatermarkImage(selected);
                  }}
                  className="peer sr-only"
                />
                <label
                  htmlFor={`${uid}-wm-image`}
                  className="desk-btn desk-btn-secondary cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ink-primary)]"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>{watermarkImage ? 'Replace image' : 'Choose PNG or JPG'}</span>
                </label>

                {watermarkImage && (
                  <>
                    <span
                      className="min-w-0 max-w-[240px] truncate text-sm text-[var(--ink-text)]"
                      title={watermarkImage.name}
                    >
                      {watermarkImage.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setWatermarkImage(null);
                        if (watermarkInputRef.current) {
                          watermarkInputRef.current.value = '';
                        }
                      }}
                      className="desk-btn desk-btn-ghost min-h-[44px] px-3"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  </>
                )}
              </div>
              <p className="text-xs text-[var(--ink-muted)]">
                Supports PNG, JPG, and JPEG files. Transparent PNGs stamp cleanly over text.
              </p>
            </div>
          )}
        </div>
      );

    case 'page-numbers':
      return (
        <DeskNote>
          Adds sequential numbers from <span className="tabular-nums font-semibold">1</span> to{' '}
          <span className="font-semibold">N</span> centered along the bottom margin in Helvetica
          regular, preserving all existing page content.
        </DeskNote>
      );

    case 'organize':
      return (
        <div className="space-y-3">
          <SegmentedGroup
            legend="Action"
            columns={2}
            value={organizeAction}
            onChange={setOrganizeAction}
            options={[
              { value: 'reorder', label: 'Reorder pages', hint: 'Set the output sequence.' },
              { value: 'delete', label: 'Delete pages', hint: 'Remove unwanted pages.' },
            ]}
          />

          <div className="space-y-1.5">
            <label
              htmlFor={`${uid}-organize-range`}
              className="block text-sm font-semibold text-[var(--ink-text)]"
            >
              {organizeAction === 'reorder' ? 'New page order' : 'Pages to remove'}
            </label>
            <input
              id={`${uid}-organize-range`}
              type="text"
              value={pageRange}
              onChange={(e) => setPageRange(e.target.value)}
              placeholder={organizeAction === 'reorder' ? '3,1,2,4' : '2,4-6'}
              className="desk-input tabular-nums"
            />
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              {organizeAction === 'reorder'
                ? 'List page numbers in the order you want them saved. Dragging pages or using the arrow buttons in the page strip also updates this field.'
                : 'List the page numbers or ranges to drop from the document, for example 2,4-6.'}
            </p>
          </div>
        </div>
      );

    case 'flatten-pdf':
      return (
        <DeskNote>
          Renders each page as a 2× PNG image to lock form fields and annotations in place and
          strip embedded metadata. Text becomes uneditable image content.
        </DeskNote>
      );

    case 'protect-pdf':
      return (
        <PasswordField
          id={`${uid}-protect-password`}
          label="Set PDF password"
          value={pdfPassword}
          onChange={setPdfPassword}
          placeholder="Enter a strong password"
          autoComplete="new-password"
          helper="Encrypted with AES-256. Save this password—PDFQuill cannot recover locked files."
        />
      );

    case 'unlock-pdf':
      return (
        <PasswordField
          id={`${uid}-unlock-password`}
          label="Current PDF password"
          value={pdfPassword}
          onChange={setPdfPassword}
          placeholder="Enter the password to open this PDF"
          autoComplete="current-password"
          helper="Enter the PDF's current password to decrypt it and download an unlocked copy."
        />
      );

    case 'convert':
      return (
        <DeskNote>
          Images are placed one per page in the exact order shown in your queue. Supports PNG, JPG,
          and WebP files.
        </DeskNote>
      );

    case 'pdf-to-image':
      return (
        <DeskNote>
          Each PDF page renders to a high-resolution PNG. Single-page files download directly as a
          PNG; multi-page PDFs download as a ZIP archive.
        </DeskNote>
      );

    case 'compress-image':
      return (
        <div className="space-y-4">
          <RangeSliderRow
            id={`${uid}-img-quality`}
            label="Quality"
            value={imageQuality}
            min={0.1}
            max={1}
            step={0.05}
            displayValue={percent(imageQuality)}
            onChange={setImageQuality}
            hint="Lower quality produces smaller files with more visible compression."
          />
          <RangeSliderRow
            id={`${uid}-img-scale`}
            label="Scale"
            value={imageScale}
            min={0.1}
            max={1}
            step={0.05}
            displayValue={percent(imageScale)}
            onChange={setImageScale}
            hint="Reduces output pixel width and height proportionally."
          />
        </div>
      );

    case 'svg-to-png':
      return (
        <RangeSliderRow
          id={`${uid}-svg-scale`}
          label="Resolution scale"
          value={imageScale}
          min={0.5}
          max={5}
          step={0.5}
          displayValue={scaleFactor(imageScale)}
          onChange={setImageScale}
          hint="Multiplies the SVG's natural width and height for sharper raster PNG exports."
        />
      );

    case 'jpg-to-png':
      return (
        <DeskNote>
          Exports lossless PNG files to preserve crisp edges and prevent additional JPG
          compression artifacts.
        </DeskNote>
      );

    case 'png-to-jpg':
      return (
        <div className="space-y-3">
          <RangeSliderRow
            id={`${uid}-png-jpg-quality`}
            label="JPG quality"
            value={imageQuality}
            min={0.5}
            max={1}
            step={0.05}
            displayValue={percent(imageQuality)}
            onChange={setImageQuality}
          />
          <DeskNote>
            JPG does not support transparency, so transparent areas are filled with solid white.
          </DeskNote>
        </div>
      );

    case 'image-to-webp':
      return (
        <div className="space-y-3">
          <RangeSliderRow
            id={`${uid}-webp-quality`}
            label="WebP quality"
            value={imageQuality}
            min={0.5}
            max={1}
            step={0.05}
            displayValue={percent(imageQuality)}
            onChange={setImageQuality}
          />
          <DeskNote>
            Produces compact WebP files suited for fast web pages while keeping image detail intact.
          </DeskNote>
        </div>
      );

    case 'webp-to-jpg':
      return (
        <div className="space-y-3">
          <RangeSliderRow
            id={`${uid}-webp-jpg-quality`}
            label="JPG quality"
            value={imageQuality}
            min={0.5}
            max={1}
            step={0.05}
            displayValue={percent(imageQuality)}
            onChange={setImageQuality}
          />
          <DeskNote>
            JPG does not support transparency, so transparent areas are filled with solid white.
          </DeskNote>
        </div>
      );

    case 'html-to-pdf':
      return (
        <div className="space-y-2">
          <label
            htmlFor={`${uid}-html-input`}
            className="block text-sm font-semibold text-[var(--ink-text)]"
          >
            Paste HTML markup
          </label>
          <textarea
            id={`${uid}-html-input`}
            value={htmlContent}
            onChange={(e) => setHtmlContent(e.target.value)}
            placeholder="<h1>Invoice</h1><p>Paste full HTML or body markup here...</p>"
            rows={7}
            spellCheck={false}
            className="desk-input min-h-[168px] resize-y font-mono text-sm leading-relaxed"
          />
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            {files.length > 0 ? (
              <>
                Queued file{' '}
                <span className="font-medium text-[var(--ink-text)]">{files[0].name}</span> takes
                priority over pasted markup. Remove it if you want to convert the HTML above.
              </>
            ) : (
              'If you upload an .html file, that file takes priority over pasted markup.'
            )}
          </p>
        </div>
      );

    case 'pdf-to-markdown':
      return (
        <DeskNote tone="notice">
          Maximum file size is <span className="tabular-nums font-semibold">4.5 MB</span>. Unlike
          most PDFQuill tools, this conversion uploads your PDF to{' '}
          <code className="rounded bg-[var(--paper)] px-1 py-0.5 font-mono text-xs text-[var(--ink-text)]">
            /api/pdf_to_md
          </code>{' '}
          to generate structured Markdown.
        </DeskNote>
      );

    case 'remove-bg':
      return (
        <DeskNote tone="notice">
          The first run downloads the ~<span className="tabular-nums font-semibold">40 MB</span>{' '}
          local AI model into your browser cache. After that, background removal runs offline on
          your device and exports transparent PNGs.
        </DeskNote>
      );

    case 'ocr':
    case 'ocr-extract':
      return (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor={`${uid}-ocr-lang`}
              className="block text-sm font-semibold text-[var(--ink-text)]"
            >
              Document language
            </label>
            <select
              id={`${uid}-ocr-lang`}
              value={ocrLanguage}
              onChange={(e) => setOcrLanguage(e.target.value)}
              className="desk-input"
            >
              {OCR_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="space-y-2 border-0 p-0">
            <legend className="text-sm font-semibold text-[var(--ink-text)]">
              Recognition options
            </legend>
            <div className="space-y-2">
              <CheckboxRow
                id={`${uid}-ocr-autorotate`}
                label="Auto-rotate"
                hint="Detects and corrects sideways or upside-down scans."
                checked={ocrAutoRotate}
                onChange={setOcrAutoRotate}
              />
              <CheckboxRow
                id={`${uid}-ocr-qr`}
                label="Detect QR codes"
                hint="Decodes embedded QR payloads alongside recognized text."
                checked={ocrDetectQr}
                onChange={setOcrDetectQr}
              />
              {toolId === 'ocr-extract' && (
                <CheckboxRow
                  id={`${uid}-ocr-tables`}
                  label="Extract tables (CSV)"
                  hint="Exports detected table layouts as downloadable CSV files."
                  checked={ocrExtractTables}
                  onChange={setOcrExtractTables}
                />
              )}
            </div>
          </fieldset>
        </div>
      );
  }
}
