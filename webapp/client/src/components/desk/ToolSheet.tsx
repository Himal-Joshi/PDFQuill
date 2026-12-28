import type { ToolId } from '../../data/tools';

export interface ToolSheetProps {
  toolId: ToolId;
  active?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SHEET_SIZES: Record<'sm' | 'md' | 'lg', { width: number; height: number }> = {
  sm: { width: 36, height: 42 },
  md: { width: 44, height: 52 },
  lg: { width: 56, height: 66 },
};

const SHEET_BASE = {
  fill: 'var(--paper)',
  stroke: 'var(--paper-edge)',
  strokeWidth: 1.5,
};

function assertNever(value: never): never {
  throw new Error(`Unhandled toolId: ${String(value)}`);
}

/** Small corner fold + target extension badge shared by the 9 format-conversion sheets. */
function ConversionFold({ badge }: { badge: string }) {
  const fontSize = badge.length >= 4 ? 6.4 : badge.length === 3 ? 7.2 : 8;
  return (
    <>
      {/* Corner fold pocket & turned-over flap */}
      <path
        d="M31 6 H41 V16 Z"
        fill="var(--desk-sunk)"
        className="tool-sheet-anim sheet-fold-crease"
      />
      <path
        d="M31 6 L31 16 L41 16 Z"
        fill="var(--paper-fold)"
        stroke="var(--paper-edge)"
        strokeWidth="1.25"
        strokeLinejoin="round"
        className="tool-sheet-anim sheet-fold-flap"
      />
      {/* Target extension badge along lower edge */}
      <g className="tool-sheet-anim sheet-badge">
        <rect x="9" y="34" width="30" height="12" rx="1.5" fill="var(--ink-primary)" />
        <text
          x="24"
          y="42.5"
          textAnchor="middle"
          fill="var(--ink-primary-fg)"
          fontSize={fontSize}
          fontWeight="700"
          letterSpacing="0.04em"
          fontFamily="var(--font-sans)"
        >
          {badge}
        </text>
      </g>
    </>
  );
}

function renderPhotoHills(x: number, y: number, w: number, h: number) {
  const bottom = y + h;
  const sunX = x + w * 0.72;
  const sunY = y + h * 0.34;
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="1"
        fill="var(--paper-tint)"
        stroke="var(--paper-edge)"
        strokeWidth="1.2"
      />
      <circle cx={sunX} cy={sunY} r="2.2" fill="var(--highlighter)" />
      <path
        d={`M${x + 1} ${bottom - 1} L${x + w * 0.34} ${y + h * 0.45} L${x + w * 0.6} ${bottom - 1} Z`}
        fill="var(--ink-muted)"
      />
      <path
        d={`M${x + w * 0.44} ${bottom - 1} L${x + w * 0.7} ${y + h * 0.56} L${x + w - 1} ${bottom - 1} Z`}
        fill="var(--ink-subtle)"
      />
    </g>
  );
}

function renderDocLines(startY: number, count: number, widths: number[]) {
  return widths.slice(0, count).map((width, idx) => (
    <rect
      key={idx}
      x="12"
      y={startY + idx * 5.5}
      width={width}
      height="2.2"
      rx="0.8"
      fill={idx === 0 ? 'var(--ink-muted)' : 'var(--paper-edge)'}
    />
  ));
}

function renderSheetContent(toolId: ToolId) {
  switch (toolId) {
    case 'merge':
      return (
        <>
          <g className="tool-sheet-anim sheet-merge-back">
            <rect x="9" y="8" width="29" height="39" rx="2" fill="var(--paper-tint)" stroke="var(--paper-edge)" strokeWidth="1.4" />
            <rect x="14" y="15" width="16" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="14" y="21" width="19" height="2" rx="0.8" fill="var(--paper-edge)" />
          </g>
          <g className="tool-sheet-anim sheet-merge-front">
            <rect x="9" y="8" width="29" height="39" rx="2" {...SHEET_BASE} />
            <rect x="14" y="15" width="15" height="2.4" rx="0.8" fill="var(--ink-muted)" />
            <rect x="14" y="21" width="19" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="14" y="27" width="17" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="14" y="33" width="11" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect
              x="14"
              y="39"
              width="19"
              height="2.6"
              rx="1"
              fill="var(--ink-primary)"
              className="tool-sheet-anim sheet-merge-tick"
            />
          </g>
        </>
      );

    case 'split':
      return (
        <>
          <g className="tool-sheet-anim sheet-split-top">
            <path d="M9 8 a2 2 0 0 1 2 -2 h26 a2 2 0 0 1 2 2 v18 h-30 z" {...SHEET_BASE} />
            <rect x="14" y="12" width="15" height="2.4" rx="0.8" fill="var(--ink-muted)" />
            <rect x="14" y="18" width="20" height="2" rx="0.8" fill="var(--paper-edge)" />
          </g>
          <line
            x1="5"
            y1="28"
            x2="43"
            y2="28"
            stroke="var(--ink-subtle)"
            strokeWidth="1.5"
            strokeDasharray="3 2.5"
            className="tool-sheet-anim sheet-split-seam"
          />
          <g className="tool-sheet-anim sheet-split-bottom">
            <path d="M9 30 h30 v18 a2 2 0 0 1 -2 2 h-26 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
            <rect x="14" y="36" width="19" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="14" y="42" width="13" height="2" rx="0.8" fill="var(--paper-edge)" />
          </g>
        </>
      );

    case 'compress':
      return (
        <>
          <g className="tool-sheet-anim sheet-compress-arrow-top">
            <path
              d="M24 5 V12 M20.5 9 L24 12.5 L27.5 9"
              fill="none"
              stroke="var(--ink-primary)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
          <g className="tool-sheet-anim sheet-compress-stack">
            <rect x="9" y="18" width="30" height="14" rx="2" fill="var(--paper-tint)" stroke="var(--paper-edge)" strokeWidth="1.4" />
            <rect x="9" y="27" width="30" height="14" rx="2" fill="var(--paper-fold)" stroke="var(--paper-edge)" strokeWidth="1.4" />
            <rect x="9" y="36" width="30" height="14" rx="2" {...SHEET_BASE} />
            <rect x="14" y="41.5" width="18" height="2.4" rx="0.8" fill="var(--ink-muted)" />
          </g>
        </>
      );

    case 'rotate':
      return (
        <>
          <g className="tool-sheet-anim sheet-rotate-body">
            <rect x="10" y="10" width="28" height="36" rx="2" {...SHEET_BASE} />
            <rect x="15" y="16" width="13" height="2.6" rx="0.8" fill="var(--ink-primary)" />
            <rect x="15" y="22" width="18" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="15" y="28" width="16" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="15" y="34" width="11" height="2" rx="0.8" fill="var(--paper-edge)" />
            <circle cx="32" cy="17" r="2" fill="var(--highlighter)" />
          </g>
          <path
            d="M36 9 A14 14 0 0 1 42 18"
            fill="none"
            stroke="var(--ink-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M39.5 16.5 L42.2 19 L43.5 15.5"
            fill="none"
            stroke="var(--ink-primary)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );

    case 'organize':
      return (
        <>
          <g className="tool-sheet-anim sheet-org-a">
            <rect x="6" y="10" width="21" height="31" rx="2" fill="var(--paper)" stroke="var(--ink-primary)" strokeWidth="1.5" />
            <rect x="10" y="15" width="12" height="2.2" rx="0.7" fill="var(--ink-primary)" />
            <rect x="10" y="21" width="13" height="1.8" rx="0.7" fill="var(--paper-edge)" />
            <rect x="10" y="26" width="10" height="1.8" rx="0.7" fill="var(--paper-edge)" />
            <text x="16.5" y="37" textAnchor="middle" fill="var(--ink-primary)" fontSize="8" fontWeight="700" fontFamily="var(--font-sans)">
              1
            </text>
          </g>
          <g className="tool-sheet-anim sheet-org-b">
            <rect x="21" y="15" width="21" height="31" rx="2" fill="var(--paper-tint)" stroke="var(--paper-edge)" strokeWidth="1.5" />
            <rect x="25" y="20" width="12" height="2.2" rx="0.7" fill="var(--ink-muted)" />
            <rect x="25" y="26" width="13" height="1.8" rx="0.7" fill="var(--paper-edge)" />
            <rect x="25" y="31" width="9" height="1.8" rx="0.7" fill="var(--paper-edge)" />
            <text x="31.5" y="42" textAnchor="middle" fill="var(--ink-subtle)" fontSize="8" fontWeight="700" fontFamily="var(--font-sans)">
              2
            </text>
          </g>
        </>
      );

    case 'page-numbers':
      return (
        <>
          <rect x="7" y="6" width="34" height="44" rx="2" {...SHEET_BASE} />
          {renderDocLines(13, 4, [20, 24, 21, 16])}
          <line x1="12" y1="36" x2="36" y2="36" stroke="var(--desk-rule)" strokeWidth="1" />
          <g className="tool-sheet-anim sheet-pn-badge">
            <rect x="18" y="39" width="12" height="8.5" rx="1.5" fill="var(--ink-primary)" />
            <text
              x="24"
              y="45.6"
              textAnchor="middle"
              fill="var(--ink-primary-fg)"
              fontSize="6.8"
              fontWeight="700"
              fontFamily="var(--font-sans)"
            >
              1
            </text>
          </g>
        </>
      );

    case 'watermark':
      return (
        <>
          <rect x="7" y="6" width="34" height="44" rx="2" {...SHEET_BASE} />
          {renderDocLines(13, 5, [19, 24, 22, 24, 15])}
          <g className="tool-sheet-anim sheet-wm-bar">
            <rect
              x="4"
              y="22.5"
              width="40"
              height="10.5"
              rx="1.5"
              fill="var(--pencil-red-soft)"
              stroke="var(--pencil-red)"
              strokeWidth="1.2"
            />
            <text
              x="24"
              y="30"
              textAnchor="middle"
              fill="var(--pencil-red-text)"
              fontSize="6.8"
              fontWeight="800"
              letterSpacing="0.08em"
              fontFamily="var(--font-sans)"
            >
              DRAFT
            </text>
          </g>
        </>
      );

    case 'flatten-pdf':
      return (
        <>
          <rect
            x="9"
            y="8"
            width="30"
            height="40"
            rx="2"
            fill="var(--paper-fold)"
            stroke="var(--paper-edge)"
            strokeWidth="1.4"
            className="tool-sheet-anim sheet-flat-back"
          />
          <rect
            x="9"
            y="8"
            width="30"
            height="40"
            rx="2"
            fill="var(--paper-tint)"
            stroke="var(--paper-edge)"
            strokeWidth="1.4"
            className="tool-sheet-anim sheet-flat-mid"
          />
          <g className="tool-sheet-anim sheet-flat-top">
            <rect x="9" y="8" width="30" height="40" rx="2" {...SHEET_BASE} />
            <rect x="14" y="15" width="14" height="2.4" rx="0.8" fill="var(--ink-muted)" />
            <rect x="14" y="21" width="20" height="5" rx="1" fill="var(--ink-primary-soft)" stroke="var(--ink-primary)" strokeWidth="1" />
            <rect x="14" y="30" width="18" height="2" rx="0.8" fill="var(--paper-edge)" />
            <rect x="14" y="36" width="13" height="2" rx="0.8" fill="var(--paper-edge)" />
          </g>
        </>
      );

    case 'protect-pdf':
      return (
        <>
          <rect x="7" y="10" width="34" height="40" rx="2" {...SHEET_BASE} />
          {renderDocLines(16, 2, [16, 21])}
          <g>
            <path
              d="M19 32 V27 a5 5 0 0 1 10 0 V32"
              fill="none"
              stroke="var(--ink-primary)"
              strokeWidth="2.4"
              strokeLinecap="round"
              className="tool-sheet-anim sheet-lock-shackle"
            />
            <rect x="15.5" y="31.5" width="17" height="13" rx="2" fill="var(--ink-primary)" />
            <circle cx="24" cy="37.2" r="1.9" fill="var(--ink-primary-fg)" />
            <rect x="23.2" y="38.2" width="1.6" height="3.2" rx="0.6" fill="var(--ink-primary-fg)" />
          </g>
        </>
      );

    case 'unlock-pdf':
      return (
        <>
          <rect x="7" y="10" width="34" height="40" rx="2" {...SHEET_BASE} />
          {renderDocLines(16, 2, [16, 21])}
          <g>
            <path
              d="M19 32 V27 a5 5 0 0 1 10 0 V32"
              fill="none"
              stroke="var(--ink-muted)"
              strokeWidth="2.4"
              strokeLinecap="round"
              className="tool-sheet-anim sheet-unlock-shackle"
            />
            <rect
              x="15.5"
              y="31.5"
              width="17"
              height="13"
              rx="2"
              fill="var(--paper-tint)"
              stroke="var(--ink-muted)"
              strokeWidth="1.6"
            />
            <circle cx="24" cy="37.2" r="1.9" fill="var(--ink-muted)" />
            <rect x="23.2" y="38.2" width="1.6" height="3.2" rx="0.6" fill="var(--ink-muted)" />
          </g>
        </>
      );

    case 'ocr':
      return (
        <>
          <rect x="7" y="6" width="34" height="44" rx="2" {...SHEET_BASE} />
          {/* Faint underlying scan lines */}
          <line x1="12" y1="16" x2="33" y2="16" stroke="var(--paper-edge)" strokeWidth="2.6" strokeLinecap="round" />
          <line x1="12" y1="24" x2="36" y2="24" stroke="var(--paper-edge)" strokeWidth="2.6" strokeLinecap="round" />
          <line x1="12" y1="32" x2="29" y2="32" stroke="var(--paper-edge)" strokeWidth="2.6" strokeLinecap="round" />
          {/* Ink pen-stroke draw-on paths */}
          <path
            d="M12 16 H33"
            pathLength="1"
            stroke="var(--ink-primary)"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
            className="tool-sheet-anim sheet-ocr-stroke"
          />
          <path
            d="M12 24 H36"
            pathLength="1"
            stroke="var(--ink-primary)"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
            className="tool-sheet-anim sheet-ocr-stroke sheet-ocr-stroke-2"
          />
          <path
            d="M12 32 H29"
            pathLength="1"
            stroke="var(--ink-primary)"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
            className="tool-sheet-anim sheet-ocr-stroke sheet-ocr-stroke-3"
          />
          <text
            x="24"
            y="44.5"
            textAnchor="middle"
            fill="var(--ink-subtle)"
            fontSize="6.6"
            fontWeight="700"
            letterSpacing="0.06em"
            fontFamily="var(--font-sans)"
          >
            OCR
          </text>
        </>
      );

    case 'ocr-extract':
      return (
        <>
          <rect x="6" y="6" width="32" height="44" rx="2" {...SHEET_BASE} />
          <g className="tool-sheet-anim sheet-extract-block">
            <path
              d="M11 16 H31"
              pathLength="1"
              stroke="var(--highlighter)"
              strokeWidth="6"
              strokeLinecap="round"
              fill="none"
              className="tool-sheet-anim sheet-extract-stroke"
            />
            <path
              d="M11 26 H34"
              pathLength="1"
              stroke="var(--highlighter)"
              strokeWidth="6"
              strokeLinecap="round"
              fill="none"
              className="tool-sheet-anim sheet-extract-stroke sheet-extract-stroke-2"
            />
            <path
              d="M11 36 H27"
              pathLength="1"
              stroke="var(--highlighter)"
              strokeWidth="6"
              strokeLinecap="round"
              fill="none"
              className="tool-sheet-anim sheet-extract-stroke sheet-extract-stroke-3"
            />
            <line x1="11" y1="16" x2="31" y2="16" stroke="var(--highlighter-ink)" strokeWidth="2" strokeLinecap="round" />
            <line x1="11" y1="26" x2="34" y2="26" stroke="var(--highlighter-ink)" strokeWidth="2" strokeLinecap="round" />
            <line x1="11" y1="36" x2="27" y2="36" stroke="var(--highlighter-ink)" strokeWidth="2" strokeLinecap="round" />
          </g>
        </>
      );

    case 'remove-bg':
      return (
        <>
          <rect x="7" y="6" width="34" height="44" rx="2" {...SHEET_BASE} />
          {/* Checkerboard squares revealed behind cutout */}
          <g transform="translate(11 12)">
            {[0, 1, 2, 3, 4].map((row) =>
              [0, 1, 2, 3].map((col) =>
                (row + col) % 2 === 0 ? (
                  <rect
                    key={`${row}-${col}`}
                    x={col * 6.5}
                    y={row * 6.4}
                    width="6.5"
                    height="6.4"
                    fill="var(--paper-fold)"
                  />
                ) : null,
              ),
            )}
          </g>
          {/* Fading background veil */}
          <rect
            x="11"
            y="12"
            width="26"
            height="32"
            fill="var(--desk-sunk)"
            className="tool-sheet-anim sheet-rmbg-veil"
          />
          {/* Portrait silhouette */}
          <circle cx="24" cy="23.5" r="5" fill="var(--ink-primary)" />
          <path d="M15 41 C15 33.5 33 33.5 33 41 Z" fill="var(--ink-primary)" />
          {/* Cutout passport corners snapping in */}
          <g className="tool-sheet-anim sheet-rmbg-frame" fill="none" stroke="var(--pencil-red)" strokeWidth="1.8" strokeLinecap="round">
            <path d="M11 17 V12 H16" />
            <path d="M32 12 H37 V17" />
            <path d="M11 39 V44 H16" />
            <path d="M32 44 H37 V39" />
          </g>
        </>
      );

    case 'compress-image':
      return (
        <>
          <rect x="7" y="6" width="34" height="44" rx="2" {...SHEET_BASE} />
          <g className="tool-sheet-anim sheet-ci-inner">
            {renderPhotoHills(12, 14, 24, 24)}
          </g>
          <g fill="none" stroke="var(--ink-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 18 V12 H16" className="tool-sheet-anim sheet-ci-tl" />
            <path d="M32 12 H38 V18" className="tool-sheet-anim sheet-ci-tr" />
            <path d="M10 34 V40 H16" className="tool-sheet-anim sheet-ci-bl" />
            <path d="M32 40 H38 V34" className="tool-sheet-anim sheet-ci-br" />
          </g>
          <rect x="15" y="44" width="18" height="2" rx="1" fill="var(--paper-edge)" />
        </>
      );

    case 'convert':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          {renderPhotoHills(12, 14, 24, 16)}
          <ConversionFold badge="PDF" />
        </>
      );

    case 'pdf-to-image':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          {renderDocLines(14, 3, [15, 22, 18])}
          <ConversionFold badge="PNG" />
        </>
      );

    case 'html-to-pdf':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          <text
            x="23.5"
            y="26"
            textAnchor="middle"
            fill="var(--ink-text)"
            fontSize="12"
            fontWeight="700"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            {'</>'}
          </text>
          <ConversionFold badge="PDF" />
        </>
      );

    case 'svg-to-png':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          {/* Bezier curve cue with anchor handles */}
          <path
            d="M13 28 C16 15, 29 31, 33 17"
            fill="none"
            stroke="var(--ink-text)"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <line x1="13" y1="28" x2="18" y2="18" stroke="var(--ink-subtle)" strokeWidth="1" />
          <circle cx="13" cy="28" r="2" fill="var(--paper)" stroke="var(--ink-primary)" strokeWidth="1.4" />
          <circle cx="33" cy="17" r="2" fill="var(--paper)" stroke="var(--ink-primary)" strokeWidth="1.4" />
          <rect x="16.5" y="16.5" width="3" height="3" fill="var(--pencil-red)" />
          <ConversionFold badge="PNG" />
        </>
      );

    case 'pdf-to-markdown':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          <text
            x="13"
            y="21"
            fill="var(--ink-primary)"
            fontSize="9"
            fontWeight="800"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            #
          </text>
          <rect x="20" y="16.5" width="13" height="2.4" rx="0.8" fill="var(--ink-muted)" />
          <rect x="12" y="23.5" width="23" height="2" rx="0.8" fill="var(--paper-edge)" />
          <rect x="12" y="28.5" width="17" height="2" rx="0.8" fill="var(--paper-edge)" />
          <ConversionFold badge="MD" />
        </>
      );

    case 'jpg-to-png':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          <rect x="11" y="18" width="23" height="11" rx="1.5" fill="var(--paper-tint)" stroke="var(--paper-edge)" strokeWidth="1.2" />
          <text
            x="22.5"
            y="26"
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="7.4"
            fontWeight="700"
            fontFamily="var(--font-sans)"
          >
            JPG
          </text>
          <ConversionFold badge="PNG" />
        </>
      );

    case 'png-to-jpg':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          <rect x="11" y="18" width="23" height="11" rx="1.5" fill="var(--paper-tint)" stroke="var(--paper-edge)" strokeWidth="1.2" />
          <text
            x="22.5"
            y="26"
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="7.4"
            fontWeight="700"
            fontFamily="var(--font-sans)"
          >
            PNG
          </text>
          <ConversionFold badge="JPG" />
        </>
      );

    case 'image-to-webp':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          {renderPhotoHills(12, 16, 22, 14)}
          <ConversionFold badge="WEBP" />
        </>
      );

    case 'webp-to-jpg':
      return (
        <>
          <path d="M7 8 a2 2 0 0 1 2 -2 h22 l10 10 v32 a2 2 0 0 1 -2 2 h-30 a2 2 0 0 1 -2 -2 z" {...SHEET_BASE} />
          <rect x="10.5" y="18" width="26" height="11" rx="1.5" fill="var(--paper-tint)" stroke="var(--paper-edge)" strokeWidth="1.2" />
          <text
            x="23.5"
            y="25.8"
            textAnchor="middle"
            fill="var(--ink-muted)"
            fontSize="6.4"
            fontWeight="700"
            fontFamily="var(--font-sans)"
          >
            WEBP
          </text>
          <ConversionFold badge="JPG" />
        </>
      );

    case 'edit-pdf':
    case 'signature-maker':
      return (
        <>
          <rect x="7" y="6" width="34" height="44" rx="2" {...SHEET_BASE} />
          <rect x="13" y="14" width="18" height="2.4" rx="1" fill="var(--desk-rule)" />
          <rect x="13" y="20" width="22" height="2.4" rx="1" fill="var(--desk-rule)" />
          <path
            d="M12 36 C15 29, 18 40, 22 33 C25 28, 28 38, 35 32"
            fill="none"
            stroke="var(--ink-primary)"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="tool-sheet-anim sheet-ocr-stroke"
          />
          <line x1="12" y1="42" x2="36" y2="42" stroke="var(--paper-edge)" strokeWidth="1.2" strokeDasharray="2 2" />
        </>
      );

    case 'image-merge':
      return (
        <>
          <g className="tool-sheet-anim sheet-merge-back">
            <rect x="7" y="12" width="18" height="28" rx="2" {...SHEET_BASE} />
            {renderPhotoHills(9.5, 16, 13, 10)}
          </g>
          <g className="tool-sheet-anim sheet-merge-front">
            <rect x="23" y="16" width="18" height="28" rx="2" {...SHEET_BASE} />
            {renderPhotoHills(25.5, 20, 13, 10)}
          </g>
        </>
      );

    case 'passport-photo':
      return (
        <>
          <rect x="9" y="8" width="30" height="40" rx="2" {...SHEET_BASE} />
          <rect x="13" y="12" width="22" height="28" rx="1.5" fill="var(--ink-primary-soft)" stroke="var(--ink-primary)" strokeWidth="1.2" />
          <circle cx="24" cy="22" r="5" fill="var(--ink-primary)" opacity="0.82" />
          <path d="M16 36 C16 30, 32 30, 32 36 Z" fill="var(--ink-primary)" opacity="0.82" />
          <rect x="15" y="42.5" width="18" height="2" rx="1" fill="var(--desk-rule)" />
        </>
      );

    case 'resize-image':
      return (
        <>
          <rect x="8" y="8" width="32" height="40" rx="2" fill="var(--paper-tint)" stroke="var(--desk-rule)" strokeWidth="1.2" strokeDasharray="3 2" />
          <rect x="11" y="13" width="20" height="24" rx="1.5" {...SHEET_BASE} />
          {renderPhotoHills(13, 17, 16, 11)}
          <path d="M29 35 L36 42 M32 42 H36 V38" fill="none" stroke="var(--ink-primary)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    case 'crop-image':
      return (
        <>
          <rect x="9" y="9" width="30" height="38" rx="1.5" {...SHEET_BASE} />
          {renderPhotoHills(13, 16, 22, 16)}
          <path d="M14 19 V14 H19 M34 19 V14 H29 M14 37 V42 H19 M34 37 V42 H29" fill="none" stroke="var(--ink-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );

    default:
      return assertNever(toolId);
  }
}

export function ToolSheet({ toolId, active = false, size = 'md', className }: ToolSheetProps) {
  const dims = SHEET_SIZES[size];
  const classes = ['tool-sheet', `tool-sheet--${toolId}`, className].filter(Boolean).join(' ');

  return (
    <svg
      width={dims.width}
      height={dims.height}
      viewBox="0 0 48 56"
      aria-hidden="true"
      focusable="false"
      data-tool={toolId}
      data-active={active ? 'true' : undefined}
      className={classes}
    >
      {renderSheetContent(toolId)}
    </svg>
  );
}
