import { memo, useEffect, useMemo, useRef } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { EditorElement, EditorToolMode, FontChoice, ShapeType } from './types.ts';
import { EditorPage } from './EditorPage.tsx';

const EMPTY_ELEMENTS: EditorElement[] = [];

interface EditorCanvasProps {
  pdfDoc: PDFDocumentProxy;
  numPages: number;
  currentPage: number; // 0-based
  zoom: number;        // e.g. 1.0 = 100%
  elements: EditorElement[];
  activeTool: EditorToolMode;
  selectedElementId: string | null;

  // Active Tool Settings
  shapeType: ShapeType;
  shapeFill: string;
  shapeStroke: string;

  drawMode: 'pen' | 'highlighter';
  drawColor: string;
  drawWidth: number;

  textFont: FontChoice;
  textSize: number;
  textColor: string;
  textBgColor: string;
  textBold: boolean;
  textItalic: boolean;

  onSelectElement: (id: string | null) => void;
  onAddElement: (element: EditorElement) => void;
  onUpdateElement: (id: string, updated: Partial<EditorElement>, commitToHistory?: boolean) => void;
  onDeleteElement: (id: string) => void;
  onDuplicateElement: (id: string) => void;
  onCanvasSizeChange: (pageIndex: number, width: number, height: number) => void;
  onPageVisible?: (pageIndex: number) => void;
}

export const EditorCanvas = memo(function EditorCanvas({
  pdfDoc,
  numPages,
  zoom,
  elements,
  activeTool,
  selectedElementId,

  shapeType,
  shapeFill,
  shapeStroke,

  drawMode,
  drawColor,
  drawWidth,

  textFont,
  textSize,
  textColor,
  textBgColor,
  textBold,
  textItalic,

  onSelectElement,
  onAddElement,
  onUpdateElement,
  onDeleteElement,
  onDuplicateElement,
  onCanvasSizeChange,
  onPageVisible,
}: EditorCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const elementsByPage = useMemo(() => {
    const map = new Map<number, EditorElement[]>();
    for (const el of elements) {
      const list = map.get(el.pageIndex);
      if (list) list.push(el);
      else map.set(el.pageIndex, [el]);
    }
    return map;
  }, [elements]);

  // Intersection observer to track which page is actively centered in viewport during scroll
  useEffect(() => {
    if (!onPageVisible) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const pageId = entry.target.getAttribute('id');
            if (pageId && pageId.startsWith('editor-page-')) {
              const pageIdx = parseInt(pageId.replace('editor-page-', ''), 10);
              if (!isNaN(pageIdx)) {
                onPageVisible(pageIdx);
              }
            }
          }
        }
      },
      { threshold: 0.4 }
    );

    const pages = document.querySelectorAll('[id^="editor-page-"]');
    pages.forEach((p) => observer.observe(p));

    return () => observer.disconnect();
  }, [numPages, onPageVisible]);

  return (
    <div ref={containerRef} className="flex flex-col items-center py-8 px-6 min-h-full w-full">
      {Array.from({ length: numPages || 1 }).map((_, idx) => (
        <div key={idx} className="flex flex-col items-center w-full">
          {/* Page Indicator Tag */}
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2 select-none tracking-wider uppercase">
            Page {idx + 1}
          </div>

          <EditorPage
            pdfDoc={pdfDoc}
            pageIndex={idx}
            zoom={zoom}
            pageElements={elementsByPage.get(idx) ?? EMPTY_ELEMENTS}
            activeTool={activeTool}
            selectedElementId={selectedElementId}
            shapeType={shapeType}
            shapeFill={shapeFill}
            shapeStroke={shapeStroke}
            drawMode={drawMode}
            drawColor={drawColor}
            drawWidth={drawWidth}
            textFont={textFont}
            textSize={textSize}
            textColor={textColor}
            textBgColor={textBgColor}
            textBold={textBold}
            textItalic={textItalic}
            onSelectElement={onSelectElement}
            onAddElement={onAddElement}
            onUpdateElement={onUpdateElement}
            onDeleteElement={onDeleteElement}
            onDuplicateElement={onDuplicateElement}
            onCanvasSizeChange={onCanvasSizeChange}
          />
        </div>
      ))}
    </div>
  );
});
