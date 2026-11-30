import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ChevronDown, ChevronUp, FileImage, FileText, GripVertical, Trash2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { formatBytes } from '../../lib/imageToolsMath.ts';

export interface SortableFileQueueProps {
  files: File[];
  onReorder: (nextFiles: File[]) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
  title?: string;
  showOrder?: boolean;
}

const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|svg|avif|ico|tiff?)$/i;

const fileIdentityMap = new WeakMap<File, string>();
let nextFileIdentityId = 0;

function getStableFileId(file: File): string {
  const existing = fileIdentityMap.get(file);
  if (existing) return existing;
  nextFileIdentityId += 1;
  const id = `queue-file-${nextFileIdentityId}`;
  fileIdentityMap.set(file, id);
  return id;
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXTENSION_RE.test(file.name);
}

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

/**
 * Reusable drag-and-drop and button-sortable file queue with cached object-URL
 * image thumbnails that persist across reorders without flickering.
 */
export function SortableFileQueue({
  files,
  onReorder,
  onRemove,
  onClear,
  title,
  showOrder = true,
}: SortableFileQueueProps) {
  const urlMapRef = useRef<Map<File, string>>(new Map());
  const [previewUrls, setPreviewUrls] = useState<Map<File, string>>(() => new Map());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const map = urlMapRef.current;
    const activeImages = new Set<File>();
    let changed = false;

    for (const file of files) {
      if (isImageFile(file)) {
        activeImages.add(file);
        if (!map.has(file)) {
          map.set(file, URL.createObjectURL(file));
          changed = true;
        }
      }
    }

    for (const [file, url] of map.entries()) {
      if (!activeImages.has(file)) {
        URL.revokeObjectURL(url);
        map.delete(file);
        changed = true;
      }
    }

    if (changed) {
      const snapshot = new Map(map);
      queueMicrotask(() => {
        if (active) {
          setPreviewUrls(snapshot);
        }
      });
    }

    return () => {
      active = false;
    };
  }, [files]);

  useEffect(() => {
    const map = urlMapRef.current;
    return () => {
      for (const url of map.values()) {
        URL.revokeObjectURL(url);
      }
      map.clear();
    };
  }, []);

  if (files.length === 0) {
    return null;
  }

  const headerTitle =
    title ?? (showOrder ? `Merge Order (${files.length} files)` : `Queue (${files.length})`);

  const moveItem = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= files.length ||
      toIndex >= files.length
    ) {
      return;
    }
    const next = [...files];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    onReorder(next);
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, index: number) => {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetIndex: number) => {
    event.preventDefault();
    const rawTransfer = event.dataTransfer.getData('text/plain');
    const fallbackIndex = rawTransfer === '' ? Number.NaN : Number(rawTransfer);
    const sourceIndex = dragIndex ?? fallbackIndex;

    setDragIndex(null);
    setDragOverIndex(null);

    if (Number.isInteger(sourceIndex)) {
      moveItem(sourceIndex, targetIndex);
    }
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const occurrenceCounts = new Map<string, number>();

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="card p-6"
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
          {headerTitle}
        </h3>
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-bold text-red-500 transition-colors hover:text-red-600 dark:text-red-400 dark:hover:text-red-300"
        >
          REMOVE ALL
        </button>
      </div>

      <div className="grid gap-3">
        {files.map((file, index) => {
          const baseId = getStableFileId(file);
          const seen = occurrenceCounts.get(baseId) ?? 0;
          occurrenceCounts.set(baseId, seen + 1);
          const rowKey = seen === 0 ? baseId : `${baseId}-${seen}`;

          const previewUrl = previewUrls.get(file);
          const isPdf = isPdfFile(file);
          const isDragging = dragIndex === index;
          const isDropTarget = dragOverIndex === index && dragIndex !== index;

          return (
            <div
              key={rowKey}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragLeave={(e) => {
                if (
                  dragOverIndex === index &&
                  !e.currentTarget.contains(e.relatedTarget as Node | null)
                ) {
                  setDragOverIndex(null);
                }
              }}
              onDrop={(e) => handleDrop(e, index)}
              onDragEnd={handleDragEnd}
              className={`group/item flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-all ${
                isDropTarget
                  ? 'border-primary bg-primary/5 dark:border-primary dark:bg-primary/10'
                  : 'border-slate-100 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/50'
              } ${isDragging ? 'opacity-50' : 'opacity-100'}`}
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <GripVertical
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 cursor-grab text-slate-400 active:cursor-grabbing dark:text-slate-500"
                />

                {showOrder && (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-black text-primary">
                    {index + 1}
                  </div>
                )}

                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-primary shadow-sm dark:border-slate-700 dark:bg-slate-800">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={file.name}
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  ) : isPdf ? (
                    <FileText size={20} aria-hidden="true" />
                  ) : (
                    <FileImage size={20} aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-sm font-bold text-slate-900 dark:text-white"
                    title={file.name}
                  >
                    {file.name}
                  </p>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {formatBytes(file.size)}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <div className="flex flex-col">
                  <button
                    type="button"
                    onClick={() => moveItem(index, index - 1)}
                    disabled={index === 0}
                    aria-label="Move up"
                    title="Move up"
                    className={`rounded p-1 transition-all ${
                      index === 0
                        ? 'cursor-not-allowed text-slate-200 dark:text-slate-700'
                        : 'text-slate-400 hover:bg-primary/10 hover:text-primary dark:text-slate-400'
                    }`}
                  >
                    <ChevronUp size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(index, index + 1)}
                    disabled={index === files.length - 1}
                    aria-label="Move down"
                    title="Move down"
                    className={`rounded p-1 transition-all ${
                      index === files.length - 1
                        ? 'cursor-not-allowed text-slate-200 dark:text-slate-700'
                        : 'text-slate-400 hover:bg-primary/10 hover:text-primary dark:text-slate-400'
                    }`}
                  >
                    <ChevronDown size={16} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onRemove(index)}
                  aria-label={`Remove ${file.name}`}
                  title={`Remove ${file.name}`}
                  className="rounded-lg p-2 text-slate-400 transition-all hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20 dark:hover:text-red-400"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}
