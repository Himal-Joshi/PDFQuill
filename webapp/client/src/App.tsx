import { lazy, Suspense, useMemo, useState, useEffect, useCallback, useRef, type ChangeEvent, type ReactNode } from 'react';
// axios removed
import {
  AlertCircle,
  Camera,
  CheckCircle,
  Copy,
  Crop,
  Download,
  FileCode2,
  FileImage,
  FileSearch,
  FileText,
  Hash,
  Image,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  Merge,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  PenTool,
  RotateCw,
  Scaling,
  ScanText,
  Scissors,
  Type,
  Unlink2,
  Upload,
  ArrowLeft,
  Moon,
  Sun,
  Globe,
  FileMinus,
  Lock,
  Unlock,
  PlayCircle,
  X,
  PenLine,
  Monitor,
  HardDrive,
  ShieldCheck,
  Zap,
  ExternalLink,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { ConversionResult, TargetCompressionResult, PdfProgressInfo } from './lib/pdfProcessing';
import type {
  ImageRemovalPreview,
  ImageRemovalResult,
  ImageOutputFormat,
} from './lib/imageProcessing';
import {
  computeResizeDimensions,
  formatBytes,
  pixelsToPhysical,
  type PhysicalUnit,
} from './lib/imageToolsMath';
import { OCR_LANGUAGES } from './lib/ocrLanguages';
import type { OcrProgress, OcrTextResult } from './lib/ocrProcessing';
import { pdfToMarkdown, type MarkdownResult } from './lib/pdfToMdProcessing';
import { auth, googleProvider } from './lib/firebase';
import { signInWithPopup, signOut, onAuthStateChanged } from 'firebase/auth';
import { isNative } from './lib/platform';
import { SortableFileQueue } from './components/image-tools/SortableFileQueue';
import { TargetSizeControl, CompressionStatsBanner } from './components/image-tools/TargetSizeControl';
import type { PDFDocumentProxy } from 'pdfjs-dist';

const PdfEditor = lazy(() =>
  import('./components/editor/PdfEditor').then((m) => ({ default: m.PdfEditor })),
);
const ImageMergeWorkspace = lazy(() =>
  import('./components/image-tools/ImageMergeWorkspace').then((m) => ({ default: m.ImageMergeWorkspace })),
);
const PassportPhotoWorkspace = lazy(() =>
  import('./components/image-tools/PassportPhotoWorkspace').then((m) => ({ default: m.PassportPhotoWorkspace })),
);
const ImageCropWorkspace = lazy(() =>
  import('./components/image-tools/ImageCropWorkspace').then((m) => ({ default: m.ImageCropWorkspace })),
);
const SignatureMakerWorkspace = lazy(() =>
  import('./components/image-tools/SignatureMakerWorkspace').then((m) => ({ default: m.SignatureMakerWorkspace })),
);
const PdfThumbnailGrid = lazy(() =>
  import('./components/pdf/PdfThumbnailGrid').then((m) => ({ default: m.PdfThumbnailGrid })),
);

function revokeBlobUrl(url: string | null | undefined): void {
  if (url && url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
}

function WorkspaceFallback({ label = 'Loading workspace…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3" aria-busy="true" role="status">
      <Loader2 className="animate-spin motion-reduce:animate-none text-primary" size={28} />
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</p>
    </div>
  );
}

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// const API_BASE = import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? '/PDFQuill' : '/PDFQuill');

type Tool =
  | 'edit-pdf'
  | 'merge'
  | 'split'
  | 'compress'
  | 'rotate'
  | 'watermark'
  | 'page-numbers'
  | 'organize'
  | 'convert'
  | 'pdf-to-image'
  | 'compress-image'
  | 'remove-bg'
  | 'ocr'
  | 'ocr-extract'
  | 'html-to-pdf'
  | 'flatten-pdf'
  | 'protect-pdf'
  | 'unlock-pdf'
  | 'svg-to-png'
  | 'pdf-to-markdown'
  | 'jpg-to-png'
  | 'png-to-jpg'
  | 'image-to-webp'
  | 'webp-to-jpg'
  | 'image-merge'
  | 'passport-photo'
  | 'resize-image'
  | 'crop-image'
  | 'signature-maker';

type ToolConfig = {
  id: Tool;
  label: string;
  description: string;
  endpoint: string;
  icon: string; // Used material symbol name
  lucideIcon: LucideIcon;
  acceptsImages?: boolean;
  multiple?: boolean;
  requiresUser?: boolean;
};

const tools: ToolConfig[] = [
  {
    id: 'edit-pdf',
    label: 'Edit PDF',
    description: 'Add text annotations, fill form fields, and draw or upload signatures directly on your document.',
    endpoint: '',
    icon: 'edit_document',
    lucideIcon: PenLine,
  },
  {
    id: 'compress',
    label: 'Compress PDF',
    description: 'Shrinks PDFs locally: lossless optimization first, with optional rasterization for scans.',
    endpoint: '/api/compress',
    icon: 'compress',
    lucideIcon: Minimize2,
  },
  {
    id: 'merge',
    label: 'Merge PDF',
    description: 'Combine PDFs in the order you want with the easiest PDF merger available.',
    endpoint: '/api/merge',
    icon: 'merge',
    lucideIcon: Merge,
    multiple: true,
  },
  {
    id: 'split',
    label: 'Split PDF',
    description: 'Separate one page or a whole set for easy conversion into independent PDF files.',
    endpoint: '/api/split',
    icon: 'call_split',
    lucideIcon: Scissors,
  },
  {
    id: 'convert',
    label: 'Images to PDF',
    description: 'Turn PNG or JPG images into one PDF.',
    endpoint: '/api/convert',
    icon: 'image',
    lucideIcon: FileImage,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'rotate',
    label: 'Rotate PDF',
    description: 'Rotate all pages clockwise by a fixed angle.',
    endpoint: '/api/rotate',
    icon: 'rotate_right',
    lucideIcon: RotateCw,
  },
  {
    id: 'watermark',
    label: 'Watermark PDF',
    description: 'Add a text or image watermark to each page.',
    endpoint: '/api/watermark',
    icon: 'text_fields',
    lucideIcon: Type,
    requiresUser: true,
  },
  {
    id: 'page-numbers',
    label: 'Page Numbers',
    description: 'Place simple page numbers at the bottom center.',
    endpoint: '/api/page-numbers',
    icon: 'pin',
    lucideIcon: Hash,
  },
  {
    id: 'organize',
    label: 'Organize Pages',
    description: 'Reorder pages or remove selected pages.',
    endpoint: '/api/organize',
    icon: 'view_list',
    lucideIcon: Layers,
  },
  {
    id: 'pdf-to-image',
    label: 'PDF to Image',
    description: 'Convert each PDF page into a high-resolution PNG image.',
    endpoint: '',
    icon: 'image',
    lucideIcon: Image,
  },
  {
    id: 'compress-image',
    label: 'Compress Image',
    description: 'Reduce image file size with adjustable quality and dimensions.',
    endpoint: '',
    icon: 'compress',
    lucideIcon: Minimize2,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'remove-bg',
    label: 'Background Remover',
    description: 'Remove backgrounds instantly with AI. Get clean, high-quality transparent PNGs.',
    endpoint: '',
    icon: 'auto_fix_high',
    lucideIcon: Scissors,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'ocr',
    label: 'OCR — Make Searchable',
    description: 'Convert scanned documents into searchable, selectable PDFs using AI-powered text recognition.',
    endpoint: '',
    icon: 'document_scanner',
    lucideIcon: ScanText,
    requiresUser: true,
  },
  {
    id: 'ocr-extract',
    label: 'OCR — Extract Text',
    description: 'Extract all text from scanned or image-based PDFs with confidence scoring.',
    endpoint: '',
    icon: 'manage_search',
    lucideIcon: FileSearch,
    requiresUser: true,
  },
  {
    id: 'html-to-pdf',
    label: 'HTML to PDF',
    description: 'Convert HTML files or rich text into a formatted PDF document.',
    endpoint: '',
    icon: 'language',
    lucideIcon: Globe,
  },
  {
    id: 'flatten-pdf',
    label: 'Flatten PDF',
    description: 'Convert all pages into uneditable images. Strips metadata and forms.',
    endpoint: '',
    icon: 'layers_clear',
    lucideIcon: FileMinus,
  },
  {
    id: 'protect-pdf',
    label: 'Lock PDF',
    description: 'Encrypt your PDF with a password. Requires password to open.',
    endpoint: '',
    icon: 'lock',
    lucideIcon: Lock,
  },
  {
    id: 'unlock-pdf',
    label: 'Unlock PDF',
    description: 'Remove password protection and restrictions from your PDF.',
    endpoint: '',
    icon: 'lock_open',
    lucideIcon: Unlock,
    requiresUser: true,
  },
  {
    id: 'svg-to-png',
    label: 'SVG to PNG',
    description: 'Convert vector SVG files to high-resolution PNG images.',
    endpoint: '',
    icon: 'image',
    lucideIcon: FileImage,
    multiple: true,
  },
  {
    id: 'pdf-to-markdown',
    label: 'PDF to Markdown',
    description: 'Convert PDF documents to clean, structured Markdown — optimized for AI and LLMs.',
    endpoint: '',
    icon: 'code',
    lucideIcon: FileCode2,
  },
  {
    id: 'jpg-to-png',
    label: 'JPG to PNG',
    description: 'Convert JPG or JPEG images into lossless, high-quality PNG format.',
    endpoint: '',
    icon: 'image',
    lucideIcon: FileImage,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'png-to-jpg',
    label: 'PNG to JPG',
    description: 'Convert PNG images to lightweight JPG format with white background fill.',
    endpoint: '',
    icon: 'image',
    lucideIcon: FileImage,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'image-to-webp',
    label: 'Convert to WebP',
    description: 'Convert JPG or PNG images into modern, ultra-compressed WebP format.',
    endpoint: '',
    icon: 'image',
    lucideIcon: FileImage,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'webp-to-jpg',
    label: 'WebP to JPG',
    description: 'Convert modern WebP images into universally compatible JPG format.',
    endpoint: '',
    icon: 'image',
    lucideIcon: FileImage,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'image-merge',
    label: 'Merge Images',
    description: 'Combine multiple images side-by-side, stacked, in a grid, or as Photo + Signature with live preview.',
    endpoint: '',
    icon: 'view_quilt',
    lucideIcon: LayoutGrid,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'passport-photo',
    label: 'Passport Photo Maker',
    description: 'Create official passport, visa, PAN & ID photos with AI background replacement, alignment guides & printable sheets.',
    endpoint: '',
    icon: 'badge',
    lucideIcon: Camera,
    acceptsImages: true,
  },
  {
    id: 'resize-image',
    label: 'Image Resizer & DPI',
    description: 'Resize images by pixels, mm, cm, inches, or % with custom DPI metadata and target KB/MB size control.',
    endpoint: '',
    icon: 'photo_size_select_large',
    lucideIcon: Scaling,
    acceptsImages: true,
    multiple: true,
  },
  {
    id: 'crop-image',
    label: 'Crop & Transform Image',
    description: 'Interactive 8-handle image cropper with aspect presets, fine rotation, flips, and rounded or circle masks.',
    endpoint: '',
    icon: 'crop',
    lucideIcon: Crop,
    acceptsImages: true,
  },
  {
    id: 'signature-maker',
    label: 'Signature Maker',
    description: 'Draw or clean scanned paper signatures with auto-trim, exact portal dimensions, DPI, and KB limit export.',
    endpoint: '',
    icon: 'draw',
    lucideIcon: PenTool,
    acceptsImages: true,
  },
];

const SKIP_PAGE_THUMBNAILS_TOOLS = new Set<Tool>([
  'edit-pdf',
  'merge',
  'convert',
  'compress-image',
  'remove-bg',
  'svg-to-png',
  'jpg-to-png',
  'png-to-jpg',
  'image-to-webp',
  'webp-to-jpg',
  'image-merge',
  'passport-photo',
  'resize-image',
  'crop-image',
  'signature-maker',
]);

const STUDIO_WORKSPACE_TOOLS = new Set<Tool>([
  'image-merge',
  'passport-photo',
  'crop-image',
  'signature-maker',
]);

const CUSTOM_EXTENSION_TOOLS = new Set<Tool>([
  'pdf-to-image',
  'compress-image',
  'resize-image',
  'remove-bg',
  'svg-to-png',
  'jpg-to-png',
  'png-to-jpg',
  'image-to-webp',
  'webp-to-jpg',
]);

const RESIZE_UNITS: ReadonlyArray<PhysicalUnit | '%'> = ['px', 'mm', 'cm', 'in', '%'];
const RESIZE_DPI_OPTIONS: readonly number[] = [72, 96, 150, 200, 300, 600];
const RESIZE_QUICK_PRESETS: ReadonlyArray<{
  label: string;
  width: number;
  height: number;
  hint: string;
}> = [
  { label: '1920 × 1080', width: 1920, height: 1080, hint: 'Full HD' },
  { label: '1080 × 1080', width: 1080, height: 1080, hint: 'Square' },
  { label: '300 × 80', width: 300, height: 80, hint: 'Signature' },
  { label: '200 × 230', width: 200, height: 230, hint: 'Exam Photo' },
];
const RESIZE_FORMAT_OPTIONS: ReadonlyArray<{
  value: ImageOutputFormat | 'original';
  label: string;
}> = [
  { value: 'original', label: 'Original' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WebP' },
];

type CompressionStats = Omit<TargetCompressionResult, 'url' | 'extension'> & {
  targetKb: number | null;
};

function toExactPixels(value: number, unit: PhysicalUnit, dpi: number): number {
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 300;
  switch (unit) {
    case 'px':
      return value;
    case 'in':
      return value * safeDpi;
    case 'cm':
      return (value / 2.54) * safeDpi;
    case 'mm':
      return (value / 25.4) * safeDpi;
  }
}

function formatPhysicalValue(px: number, unit: PhysicalUnit, dpi: number): string {
  if (unit === 'px') {
    return String(Math.max(1, Math.round(px)));
  }
  return String(Number(pixelsToPhysical(px, unit, dpi).toFixed(2)));
}

function convertResizeDimension(
  raw: string,
  fromUnit: PhysicalUnit | '%',
  toUnit: PhysicalUnit | '%',
  dpi: number,
  sourceDimPx: number | null,
): string {
  if (toUnit === '%') {
    if (raw.trim() === '' || !sourceDimPx) return '100';
    if (fromUnit === '%') return raw;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return '100';
    const px = toExactPixels(num, fromUnit, dpi);
    return String(Math.max(1, Math.round((px / sourceDimPx) * 100)));
  }

  if (fromUnit === '%') {
    if (!sourceDimPx) return '';
    const pct = Number(raw);
    const effPct = Number.isFinite(pct) && pct > 0 ? pct : 100;
    return formatPhysicalValue(sourceDimPx * (effPct / 100), toUnit, dpi);
  }

  if (raw.trim() === '') {
    return sourceDimPx ? formatPhysicalValue(sourceDimPx, toUnit, dpi) : '';
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return '';
  const px = toExactPixels(num, fromUnit, dpi);
  return formatPhysicalValue(px, toUnit, dpi);
}

type ViewType = 'main' | 'pricing' | 'solutions' | 'privacy' | 'terms' | 'login' | 'docs' | 'get-started' | 'download';

const getInitialState = () => {
  if (typeof window === 'undefined') return { view: 'main' as ViewType, tool: null as Tool | null };
  let path = window.location.pathname;
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  if (!path || path === '/') return { view: 'main' as ViewType, tool: null as Tool | null };
  if (path.startsWith('/tool/')) {
    const toolId = path.split('/')[2];
    return { view: 'main' as ViewType, tool: (toolId || null) as Tool | null };
  }
  const viewName = path.slice(1) as ViewType;
  return { view: viewName, tool: null as Tool | null };
};

const navigate = (path: string) => {
  if (typeof window !== 'undefined') {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
};

function App() {
  const [view, setView] = useState<ViewType>(getInitialState().view);
  const [activeTool, setActiveTool] = useState<Tool | null>(getInitialState().tool);
  const [landingFile, setLandingFile] = useState<File | null>(null);
  const [landingDragActive, setLandingDragActive] = useState(false);
  const [user, setUser] = useState<{ email: string; token: string } | null>(() =>
    isNative()
      ? {
          email: 'offline-user@pdfquill.local',
          token: 'offline-token',
        }
      : null,
  );

  useEffect(() => {
    if (isNative()) {
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser({
          email: firebaseUser.email || '',
          token: await firebaseUser.getIdToken()
        });
      } else {
        setUser(null);
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!isNative()) return;

    const handleExternalLink = async (e: MouseEvent) => {
      let target = e.target as HTMLElement | null;
      while (target && target !== document.body) {
        if (target.tagName === 'A') {
          const href = target.getAttribute('href');
          if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
            e.preventDefault();
            try {
              const { open } = await import('@tauri-apps/plugin-shell');
              await open(href);
            } catch (err) {
              console.error('Failed to open external link:', err);
            }
            break;
          }
        }
        target = target.parentElement;
      }
    };

    document.addEventListener('click', handleExternalLink);
    return () => document.removeEventListener('click', handleExternalLink);
  }, []);

  const logout = async () => {
    await signOut(auth);
  };
  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('theme');
      if (saved) return saved === 'dark';
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    const root = window.document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  const toggleTheme = () => setIsDarkMode(!isDarkMode);

  // Workspace States
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState('');
  const [downloadUrls, setDownloadUrls] = useState<{ url: string, name: string }[]>([]);
  const [error, setError] = useState('');
  const [splitMode, setSplitMode] = useState<'all' | 'range' | 'color'>('all');
  const [compressLevel, setCompressLevel] = useState<'low' | 'medium' | 'high'>('medium');
  const [allowRasterizeTextPages, setAllowRasterizeTextPages] = useState(false);
  const [targetSizeEnabled, setTargetSizeEnabled] = useState(false);
  const [targetKb, setTargetKb] = useState(100);
  const [compressImageFormat, setCompressImageFormat] = useState<'jpeg' | 'webp'>('jpeg');
  const [compressionStats, setCompressionStats] = useState<CompressionStats | null>(null);
  const [resizeDimsInput, setResizeDimsInput] = useState<{ width: string; height: string }>({
    width: '',
    height: '',
  });
  const [resizeUnit, setResizeUnit] = useState<PhysicalUnit | '%'>('px');
  const [resizeDpi, setResizeDpi] = useState<number>(300);
  const [resizeLockAspect, setResizeLockAspect] = useState<boolean>(true);
  const [resizeFormat, setResizeFormat] = useState<ImageOutputFormat | 'original'>('original');
  const [resizeSourceDims, setResizeSourceDims] = useState<{
    file: File;
    width: number;
    height: number;
  } | null>(null);
  const [pageRange, setPageRange] = useState('');
  const [rotation, setRotation] = useState(90);
  const [rotationMode, setRotationMode] = useState<'all' | 'specific'>('all');
  const [rotationPages, setRotationPages] = useState('');
  const [watermarkMode, setWatermarkMode] = useState<'text' | 'image'>('text');
  const [watermarkText, setWatermarkText] = useState('DRAFT');
  const [watermarkImage, setWatermarkImage] = useState<File | null>(null);
  const [organizeAction, setOrganizeAction] = useState<'reorder' | 'delete'>('reorder');
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [highResPreview, setHighResPreview] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [imageQuality, setImageQuality] = useState(0.75);
  const [imageScale, setImageScale] = useState(1.0);
  const [downloadExtension, setDownloadExtension] = useState('pdf');

  // OCR state
  const [ocrLanguage, setOcrLanguage] = useState('eng');
  const [ocrAutoRotate, setOcrAutoRotate] = useState(true);
  const [ocrDetectQr, setOcrDetectQr] = useState(true);
  const [ocrExtractTables, setOcrExtractTables] = useState(true);
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [ocrTextResult, setOcrTextResult] = useState<OcrTextResult | null>(null);
  const [bgProgress, setBgProgress] = useState<number | null>(null);
  const [processedPreviews, setProcessedPreviews] = useState<ImageRemovalPreview[]>([]);

  // HTML & Encryption state
  const [htmlContent, setHtmlContent] = useState('');
  const [pdfPassword, setPdfPassword] = useState('');

  // Markdown conversion state
  const [markdownResult, setMarkdownResult] = useState<MarkdownResult | null>(null);

  const downloadTextBlob = useCallback((content: string, mimeType: string, filename: string) => {
    const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  // Cached PDF document & page order (visible-only thumbnails rendered by PdfThumbnailGrid)
  const [activePdfDoc, setActivePdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageOrder, setPageOrder] = useState<number[]>([]);
  const [loadingThumbnails, setLoadingThumbnails] = useState(false);
  const [pdfDocError, setPdfDocError] = useState<string | null>(null);
  const [pdfLoadAttempt, setPdfLoadAttempt] = useState(0);
  const [pdfProgress, setPdfProgress] = useState<PdfProgressInfo | null>(null);
  const [jobCancelled, setJobCancelled] = useState(false);
  const [isWorkspaceDragging, setIsWorkspaceDragging] = useState(false);
  const activeJobAbortRef = useRef<AbortController | null>(null);

  const mergeImageInputRef = useRef<HTMLInputElement | null>(null);
  const resizeUnitRef = useRef<PhysicalUnit | '%'>(resizeUnit);
  const resizeDpiRef = useRef<number>(resizeDpi);

  useEffect(() => {
    resizeUnitRef.current = resizeUnit;
    resizeDpiRef.current = resizeDpi;
  }, [resizeUnit, resizeDpi]);

  // Revoke old blob URLs whenever superseded, cleared, or unmounted
  useEffect(() => {
    return () => {
      if (downloadUrl && downloadUrl.startsWith('blob:')) {
        URL.revokeObjectURL(downloadUrl);
      }
    };
  }, [downloadUrl]);

  useEffect(() => {
    return () => {
      downloadUrls.forEach((dl) => {
        if (dl.url.startsWith('blob:')) {
          URL.revokeObjectURL(dl.url);
        }
      });
    };
  }, [downloadUrls]);

  const clearProcessedOutput = useCallback(() => {
    setDownloadUrl((prev) => (prev ? '' : prev));
    setDownloadUrls((prev) => (prev.length > 0 ? [] : prev));
    setCompressionStats((prev) => (prev !== null ? null : prev));
    setError((prev) => (prev ? '' : prev));
    setJobCancelled(false);
  }, []);

  const handleCancelProcessing = useCallback(() => {
    activeJobAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    return () => {
      activeJobAbortRef.current?.abort();
    };
  }, []);

  // Keyboard navigation for preview modal (Escape, ArrowLeft, ArrowRight)
  useEffect(() => {
    if (previewIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setPreviewIndex((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
      } else if (e.key === 'ArrowRight') {
        setPreviewIndex((prev) => (prev !== null && prev < pageOrder.length - 1 ? prev + 1 : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewIndex, pageOrder.length]);

  useEffect(() => {
    const handlePopState = () => {
      const state = getInitialState();
      setView(state.view);
      setActiveTool(state.tool);
      clearProcessedOutput();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [clearProcessedOutput]);

  const handleReorderPages = useCallback(
    (nextOrder: number[]) => {
      setPageOrder(nextOrder);
      if (activeTool === 'organize' && organizeAction === 'reorder') {
        setPageRange(nextOrder.join(','));
      }
    },
    [activeTool, organizeAction],
  );

  const selectedTool = useMemo(
    () => tools.find((tool) => tool.id === activeTool) ?? tools[0],
    [activeTool],
  );

  const selectTool = (tool: Tool) => {
    const toolConfig = tools.find((t) => t.id === tool);
    if (toolConfig?.requiresUser && !user) {
      setError(`Please sign in with Google to use the ${toolConfig.label} feature.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setActiveTool(tool);
    navigate(`/tool/${tool}`);

    if (landingFile) {
      setFiles([landingFile]);
      setLandingFile(null);
    } else {
      setFiles([]);
    }

    setDownloadUrl('');
    setDownloadUrls([]);
    setCompressionStats(null);
    setTargetSizeEnabled(false);
    setTargetKb(100);
    setAllowRasterizeTextPages(false);
    setCompressImageFormat('jpeg');
    setResizeDimsInput({ width: '', height: '' });
    setResizeUnit('px');
    setResizeDpi(300);
    setResizeLockAspect(true);
    setResizeFormat('original');
    setResizeSourceDims(null);
    setError('');
    setWatermarkImage(null);
    setActivePdfDoc(null);
    setPageOrder([]);
    setPreviewIndex(null);
    setPdfDocError(null);
    setOcrProgress(null);
    setOcrTextResult(null);
    setBgProgress(null);
    setProcessedPreviews([]);
    setImageScale(1.0);
    setImageQuality(0.75);
    setMarkdownResult(null);
  };

  const goHome = () => {
    navigate('/');
  };

  const handleDownloadPreviewPdf = async () => {
    if (previewIndex === null || !files[0] || !pageOrder[previewIndex]) return;
    const pageNum = pageOrder[previewIndex];
    try {
      const [{ PDFDocument }, arrayBuffer] = await Promise.all([
        import('pdf-lib'),
        files[0].arrayBuffer(),
      ]);
      const sourceDoc = await PDFDocument.load(arrayBuffer);
      const newDoc = await PDFDocument.create();
      const [copiedPage] = await newDoc.copyPages(sourceDoc, [pageNum - 1]);
      newDoc.addPage(copiedPage);
      const pdfBytes = await newDoc.save();

      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `page-${pageNum}-${files[0].name}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error(err);
    }
  };

  const handleDownloadPreviewPng = async () => {
    if (previewIndex === null || !files[0] || !pageOrder[previewIndex]) return;
    const pageNum = pageOrder[previewIndex];
    let tempUrl: string | null = null;
    try {
      const imgUrl = highResPreview || (tempUrl = await (await import('./lib/pdfThumbnails')).getPageImage(files[0], pageNum, 2000));
      const a = document.createElement('a');
      a.href = imgUrl;
      a.download = `page-${pageNum}-${files[0].name.replace(/\.[^/.]+$/, '')}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      console.error(err);
    } finally {
      if (tempUrl) window.setTimeout(() => revokeBlobUrl(tempUrl), 1000);
    }
  };

  // Acquire one cached PDFDocumentProxy for files[0] and destroy() on remove/change/tool switch
  useEffect(() => {
    const primaryFile = files[0];
    const shouldPreview =
      !!primaryFile &&
      !!activeTool &&
      !SKIP_PAGE_THUMBNAILS_TOOLS.has(activeTool) &&
      (primaryFile.type === 'application/pdf' || primaryFile.name.toLowerCase().endsWith('.pdf'));

    if (!shouldPreview || !primaryFile) {
      Promise.resolve().then(() => {
        setActivePdfDoc(null);
        setPageOrder([]);
        setPdfDocError(null);
        setLoadingThumbnails(false);
        setPreviewIndex(null);
      });
      return;
    }

    let cancelled = false;
    Promise.resolve().then(() => {
      if (cancelled) return;
      setLoadingThumbnails(true);
      setPdfDocError(null);
    });

    import('./lib/pdfThumbnails')
      .then(({ acquirePdfDocument }) => acquirePdfDocument(primaryFile))
      .then((doc) => {
        if (cancelled) return;
        setActivePdfDoc(doc);
        setPageOrder(Array.from({ length: doc.numPages }, (_, i) => i + 1));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setActivePdfDoc(null);
        setPageOrder([]);
        const name = typeof err === 'object' && err !== null && 'name' in err ? String((err as { name: string }).name) : '';
        setPdfDocError(
          name === 'PasswordException'
            ? 'This PDF is password-protected. Unlock it first to preview pages.'
            : 'Could not read this PDF for preview. Check that the file is valid and try again.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingThumbnails(false);
      });

    return () => {
      cancelled = true;
      void import('./lib/pdfThumbnails').then(({ releasePdfDocument }) => releasePdfDocument(primaryFile));
    };
  }, [files, activeTool, pdfLoadAttempt]);

  // Decode natural image dimensions for Image Resizer & DPI tool
  useEffect(() => {
    if (activeTool !== 'resize-image' || files.length === 0) {
      return;
    }
    const targetFile = files[0];
    let cancelled = false;
    const objectUrl = URL.createObjectURL(targetFile);
    let revoked = false;
    const revoke = () => {
      if (!revoked) {
        revoked = true;
        URL.revokeObjectURL(objectUrl);
      }
    };
    const img = new window.Image();
    img.onload = () => {
      revoke();
      if (cancelled) return;
      const width = Math.max(1, img.naturalWidth || img.width || 1);
      const height = Math.max(1, img.naturalHeight || img.height || 1);
      setResizeSourceDims({ file: targetFile, width, height });
      setResizeDimsInput((prev) => {
        if (prev.width !== '' || prev.height !== '') {
          return prev;
        }
        const unit = resizeUnitRef.current;
        const dpi = resizeDpiRef.current;
        if (unit === '%') {
          return { width: '100', height: '100' };
        }
        return {
          width: formatPhysicalValue(width, unit, dpi),
          height: formatPhysicalValue(height, unit, dpi),
        };
      });
    };
    img.onerror = () => {
      revoke();
    };
    img.src = objectUrl;
    return () => {
      cancelled = true;
      revoke();
    };
  }, [activeTool, files]);

  // Fetch high-res image when preview index changes (reuses cached doc, supports cancel, revokes blob URL)
  useEffect(() => {
    const pageNum = previewIndex !== null ? pageOrder[previewIndex] : undefined;
    if (pageNum === undefined || !files[0]) {
      Promise.resolve().then(() => {
        setHighResPreview((prev) => {
          revokeBlobUrl(prev);
          return null;
        });
      });
      return;
    }

    const controller = new AbortController();
    let activeUrl: string | null = null;
    Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setIsLoadingPreview(true);
      import('./lib/pdfThumbnails')
        .then(({ getPageImage }) => getPageImage(files[0], pageNum, 1600, controller.signal))
        .then((url) => {
          if (controller.signal.aborted) {
            revokeBlobUrl(url);
            return;
          }
          activeUrl = url;
          setHighResPreview((prev) => {
            if (prev !== url) revokeBlobUrl(prev);
            return url;
          });
          setIsLoadingPreview(false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          console.error('Failed to load high-res preview:', err);
          setIsLoadingPreview(false);
        });
    });

    return () => {
      controller.abort();
      if (activeUrl) {
        revokeBlobUrl(activeUrl);
      }
    };
  }, [previewIndex, files, pageOrder]);

  // Clean up object URLs created during background removal to prevent memory leaks
  useEffect(() => {
    return () => {
      processedPreviews.forEach((item) => {
        URL.revokeObjectURL(item.originalUrl);
        URL.revokeObjectURL(item.processedUrl);
      });
    };
  }, [processedPreviews]);

  const handleReorderFiles = useCallback(
    (nextFiles: File[]) => {
      setFiles(nextFiles);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!event.target.files || event.target.files.length === 0) return;
    const newFiles = Array.from(event.target.files);

    if (selectedTool.multiple) {
      setFiles((current) => [...current, ...newFiles]);
    } else {
      setFiles([newFiles[0]]);
    }
    clearProcessedOutput();
    event.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isWorkspaceDragging) setIsWorkspaceDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsWorkspaceDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsWorkspaceDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const newFiles = Array.from(e.dataTransfer.files);
      if (selectedTool.multiple) {
        setFiles((current) => [...current, ...newFiles]);
      } else {
        setFiles([newFiles[0]]);
      }
      clearProcessedOutput();
    }
  };

  const removeFile = (index: number) => {
    setFiles((currentFiles) => {
      const next = currentFiles.filter((_file, fileIndex) => fileIndex !== index);
      if (next.length === 0) {
        setResizeDimsInput({ width: '', height: '' });
        setResizeSourceDims(null);
      }
      return next;
    });
    clearProcessedOutput();
  };

  const handleClearFiles = useCallback(() => {
    setFiles([]);
    setActivePdfDoc(null);
    setPageOrder([]);
    setPreviewIndex(null);
    setPdfDocError(null);
    setResizeDimsInput({ width: '', height: '' });
    setResizeSourceDims(null);
    clearProcessedOutput();
  }, [clearProcessedOutput]);

  const handleNativeDownload = useCallback(async (url: string, defaultName: string) => {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeFile } = await import('@tauri-apps/plugin-fs');

      const response = await fetch(url);
      const blob = await response.blob();
      const arrayBuffer = await blob.arrayBuffer();
      const uint8Array = new Uint8Array(arrayBuffer);

      const extension = defaultName.split('.').pop() || '*';
      const savePath = await save({
        defaultPath: defaultName,
        filters: [{
          name: extension.toUpperCase(),
          extensions: [extension]
        }]
      });

      if (savePath) {
        await writeFile(savePath, uint8Array);
      }
    } catch (err) {
      console.error('Error saving file natively:', err);
      alert('Error saving file natively: ' + err);
    }
  }, []);

  const getDailyUsageInfo = useCallback(() => {
    const today = new Date().toISOString().split('T')[0];
    const userLimit = isNative() ? Infinity : (user ? 10 : 2); // Anonymous limit is 2, logged-in limit is 10
    const usageKey = `pdfquill_usage_${today}`;
    const rawCount = parseInt(localStorage.getItem(usageKey) || '0', 10);
    return {
      userLimit,
      usageKey,
      currentUsage: Number.isFinite(rawCount) ? rawCount : 0,
    };
  }, [user]);

  const checkDailyUsageLimit = useCallback((): boolean => {
    const { userLimit, currentUsage } = getDailyUsageInfo();
    if (currentUsage >= userLimit) {
      setError(`Daily processing limit exceeded (${userLimit} max). ${!user ? 'Please sign in to increase your limit to 10.' : 'Please try again tomorrow.'}`);
      return false;
    }
    setError('');
    return true;
  }, [getDailyUsageInfo, user]);

  const recordDailyUsageSuccess = useCallback(() => {
    const { usageKey, currentUsage } = getDailyUsageInfo();
    localStorage.setItem(usageKey, (currentUsage + 1).toString());
  }, [getDailyUsageInfo]);

  const activeResizeSourceDims = useMemo(
    () =>
      activeTool === 'resize-image' && files[0] && resizeSourceDims?.file === files[0]
        ? { width: resizeSourceDims.width, height: resizeSourceDims.height }
        : null,
    [activeTool, files, resizeSourceDims],
  );

  const handleResizeWidthChange = useCallback(
    (nextWidth: string) => {
      clearProcessedOutput();
      if (nextWidth.trim() === '') {
        setResizeDimsInput((prev) => ({ ...prev, width: '' }));
        return;
      }
      const parsed = Number(nextWidth);
      if (resizeLockAspect && Number.isFinite(parsed) && parsed > 0) {
        if (resizeUnit === '%') {
          setResizeDimsInput({ width: nextWidth, height: nextWidth });
          return;
        }
        if (files.length === 1 && activeResizeSourceDims) {
          const pxW = toExactPixels(parsed, resizeUnit, resizeDpi);
          const pxH = Math.max(
            1,
            pxW * (activeResizeSourceDims.height / activeResizeSourceDims.width),
          );
          setResizeDimsInput({
            width: nextWidth,
            height: formatPhysicalValue(pxH, resizeUnit, resizeDpi),
          });
          return;
        }
        setResizeDimsInput({ width: nextWidth, height: '' });
        return;
      }
      setResizeDimsInput((prev) => ({ ...prev, width: nextWidth }));
    },
    [clearProcessedOutput, resizeLockAspect, resizeUnit, files.length, activeResizeSourceDims, resizeDpi],
  );

  const handleResizeHeightChange = useCallback(
    (nextHeight: string) => {
      clearProcessedOutput();
      if (nextHeight.trim() === '') {
        setResizeDimsInput((prev) => ({ ...prev, height: '' }));
        return;
      }
      const parsed = Number(nextHeight);
      if (resizeLockAspect && Number.isFinite(parsed) && parsed > 0) {
        if (resizeUnit === '%') {
          setResizeDimsInput({ width: nextHeight, height: nextHeight });
          return;
        }
        if (files.length === 1 && activeResizeSourceDims) {
          const pxH = toExactPixels(parsed, resizeUnit, resizeDpi);
          const pxW = Math.max(
            1,
            pxH * (activeResizeSourceDims.width / activeResizeSourceDims.height),
          );
          setResizeDimsInput({
            width: formatPhysicalValue(pxW, resizeUnit, resizeDpi),
            height: nextHeight,
          });
          return;
        }
        setResizeDimsInput({ width: '', height: nextHeight });
        return;
      }
      setResizeDimsInput((prev) => ({ ...prev, height: nextHeight }));
    },
    [clearProcessedOutput, resizeLockAspect, resizeUnit, files.length, activeResizeSourceDims, resizeDpi],
  );

  const handleResizeUnitChange = useCallback(
    (nextUnit: PhysicalUnit | '%') => {
      if (nextUnit === resizeUnit) return;
      clearProcessedOutput();
      setResizeDimsInput((prev) => ({
        width: convertResizeDimension(
          prev.width,
          resizeUnit,
          nextUnit,
          resizeDpi,
          activeResizeSourceDims?.width ?? null,
        ),
        height: convertResizeDimension(
          prev.height,
          resizeUnit,
          nextUnit,
          resizeDpi,
          activeResizeSourceDims?.height ?? null,
        ),
      }));
      setResizeUnit(nextUnit);
    },
    [clearProcessedOutput, resizeUnit, resizeDpi, activeResizeSourceDims],
  );

  const handleToggleResizeLockAspect = useCallback(() => {
    clearProcessedOutput();
    const nextLocked = !resizeLockAspect;
    setResizeLockAspect(nextLocked);
    if (!nextLocked) return;

    setResizeDimsInput((prev) => {
      if (resizeUnit === '%') {
        return prev.width.trim() !== '' ? { width: prev.width, height: prev.width } : prev;
      }
      if (files.length === 1 && activeResizeSourceDims && prev.width.trim() !== '') {
        const parsedW = Number(prev.width);
        if (Number.isFinite(parsedW) && parsedW > 0) {
          const pxW = toExactPixels(parsedW, resizeUnit, resizeDpi);
          const pxH = Math.max(
            1,
            pxW * (activeResizeSourceDims.height / activeResizeSourceDims.width),
          );
          return {
            width: prev.width,
            height: formatPhysicalValue(pxH, resizeUnit, resizeDpi),
          };
        }
      }
      if (files.length !== 1 && prev.width.trim() !== '' && prev.height.trim() !== '') {
        return { width: prev.width, height: '' };
      }
      return prev;
    });
  }, [clearProcessedOutput, resizeLockAspect, resizeUnit, files.length, activeResizeSourceDims, resizeDpi]);

  const handleApplyResizePreset = useCallback(
    (width: number, height: number) => {
      clearProcessedOutput();
      setResizeUnit('px');
      setResizeLockAspect(false);
      setResizeDimsInput({ width: String(width), height: String(height) });
    },
    [clearProcessedOutput],
  );

  const processFile = async () => {
    if (files.length === 0 && !(activeTool === 'html-to-pdf' && htmlContent.trim().length > 0)) return;

    const usesTargetSize =
      activeTool === 'compress' ||
      activeTool === 'compress-image' ||
      activeTool === 'resize-image';
    if (usesTargetSize && targetSizeEnabled && (!Number.isFinite(targetKb) || targetKb < 5)) {
      setError('Target size must be at least 5 KB.');
      return;
    }

    if (activeTool === 'watermark' && watermarkMode === 'image' && !watermarkImage) {
      setError('Choose a watermark image first.');
      return;
    }

    if (!checkDailyUsageLimit()) {
      return;
    }

    activeJobAbortRef.current?.abort();
    const jobController = new AbortController();
    activeJobAbortRef.current = jobController;
    const jobSignal = jobController.signal;
    const onPdfProgress = (_pct: number, info?: PdfProgressInfo) => {
      if (jobSignal.aborted) return;
      if (info) setPdfProgress(info);
    };

    setLoading(true);
    setError('');
    setJobCancelled(false);
    setPdfProgress(null);
    setDownloadUrl('');
    setCompressionStats(null);
    setOcrProgress(null);
    setOcrTextResult(null);
    setBgProgress(null);
    setProcessedPreviews([]);
    setDownloadUrls([]);
    setMarkdownResult(null);

    try {
      let resultUrl: string | { url: string; name: string }[] = '';
      if (activeTool === 'merge') {
        const { mergePdfs } = await import('./lib/pdfProcessing');
        resultUrl = await mergePdfs(files, onPdfProgress, jobSignal);
      } else if (activeTool === 'split') {
        const { splitPdf } = await import('./lib/pdfProcessing');
        resultUrl = await splitPdf(files[0], splitMode, pageRange, onPdfProgress, jobSignal);
      } else if (activeTool === 'compress') {
        const { compressPdfToTargetSize, compressPdfWithInfo } = await import('./lib/pdfProcessing');
        const compressOpts = { allowRasterizeTextPages };
        if (targetSizeEnabled) {
          const targetBytes = Math.round(targetKb * 1024);
          const result = await compressPdfToTargetSize(files[0], targetBytes, onPdfProgress, jobSignal, compressOpts);
          resultUrl = result.url;
          setCompressionStats({
            originalBytes: result.originalBytes,
            outputBytes: result.outputBytes,
            targetReached: result.targetReached,
            keptOriginal: result.keptOriginal,
            textPreserved: result.textPreserved,
            rasterizedPages: result.rasterizedPages,
            targetKb,
          });
        } else {
          const result = await compressPdfWithInfo(files[0], compressLevel, onPdfProgress, jobSignal, compressOpts);
          resultUrl = result.url;
          setCompressionStats({
            originalBytes: result.originalBytes,
            outputBytes: result.outputBytes,
            targetReached: true,
            keptOriginal: result.keptOriginal,
            textPreserved: result.textPreserved,
            rasterizedPages: result.rasterizedPages,
            targetKb: null,
          });
        }
      } else if (activeTool === 'rotate') {
        const { rotatePdf } = await import('./lib/pdfProcessing');
        resultUrl = await rotatePdf(files[0], rotation, rotationMode, rotationPages, onPdfProgress, jobSignal);
      } else if (activeTool === 'watermark') {
        const { watermarkPdf } = await import('./lib/pdfProcessing');
        resultUrl = await watermarkPdf(files[0], watermarkMode, watermarkText, watermarkImage, onPdfProgress, jobSignal);
      } else if (activeTool === 'page-numbers') {
        const { addPageNumbers } = await import('./lib/pdfProcessing');
        resultUrl = await addPageNumbers(files[0], onPdfProgress, jobSignal);
      } else if (activeTool === 'organize') {
        const { organizePdf } = await import('./lib/pdfProcessing');
        resultUrl = await organizePdf(files[0], organizeAction, pageRange, onPdfProgress, jobSignal);
      } else if (activeTool === 'convert') {
        const { imagesToPdf } = await import('./lib/pdfProcessing');
        resultUrl = await imagesToPdf(files, onPdfProgress, undefined, jobSignal);
      } else if (activeTool === 'pdf-to-image') {
        const { pdfToImages } = await import('./lib/pdfProcessing');
        const result: ConversionResult = await pdfToImages(files[0], onPdfProgress, jobSignal);
        resultUrl = result.url;
        setDownloadExtension(result.extension);
      } else if (activeTool === 'compress-image') {
        if (targetSizeEnabled) {
          const { compressImagesToTargetSize } = await import('./lib/imageProcessing');
          const targetBytes = Math.round(targetKb * 1024);
          const result = await compressImagesToTargetSize(
            files,
            targetBytes,
            compressImageFormat,
          );
          resultUrl = result.url;
          setDownloadExtension(result.extension);
          setCompressionStats({
            originalBytes: result.originalBytes,
            outputBytes: result.outputBytes,
            targetReached: result.targetReached,
            targetKb,
          });
        } else {
          const { compressImages } = await import('./lib/pdfProcessing');
          const result: ConversionResult = await compressImages(files, imageQuality, imageScale);
          resultUrl = result.url;
          setDownloadExtension(result.extension);
          try {
            const outBlob = await fetch(resultUrl).then((r) => r.blob());
            const originalBytes = files.reduce((sum, f) => sum + f.size, 0);
            setCompressionStats({
              originalBytes,
              outputBytes: outBlob.size,
              targetReached: true,
              targetKb: null,
            });
          } catch {
            // Stats display is best-effort for preset mode
          }
        }
      } else if (activeTool === 'resize-image') {
        const { resizeImages } = await import('./lib/imageProcessing');
        const parsedW =
          resizeDimsInput.width.trim() === '' ? null : Number(resizeDimsInput.width);
        const parsedH =
          resizeDimsInput.height.trim() === '' ? null : Number(resizeDimsInput.height);
        if (parsedW !== null && (!Number.isFinite(parsedW) || parsedW <= 0)) {
          throw new Error('Width must be a positive number.');
        }
        if (parsedH !== null && (!Number.isFinite(parsedH) || parsedH <= 0)) {
          throw new Error('Height must be a positive number.');
        }
        const targetBytes =
          targetSizeEnabled && Number.isFinite(targetKb) && targetKb > 0
            ? Math.round(targetKb * 1024)
            : null;
        const result = await resizeImages(files, {
          width: parsedW,
          height: parsedH,
          unit: resizeUnit,
          dpi: resizeDpi,
          lockAspect: resizeLockAspect,
          format: resizeFormat,
          targetBytes,
        });
        resultUrl = result.url;
        setDownloadExtension(result.extension);
        setCompressionStats({
          originalBytes: result.originalBytes,
          outputBytes: result.outputBytes,
          targetReached: result.targetReached,
          targetKb: targetSizeEnabled ? targetKb : null,
        });
      } else if (activeTool === 'svg-to-png') {
        const { svgToPng } = await import('./lib/imageProcessing');
        const result = await svgToPng(files, imageScale);
        resultUrl = result.url;
        setDownloadExtension(result.extension);
      } else if (activeTool === 'jpg-to-png') {
        const { convertImageFormat } = await import('./lib/imageProcessing');
        const result = await convertImageFormat(files, 'png');
        resultUrl = result.url;
        setDownloadExtension(result.extension);
      } else if (activeTool === 'png-to-jpg') {
        const { convertImageFormat } = await import('./lib/imageProcessing');
        const result = await convertImageFormat(files, 'jpeg', { quality: imageQuality });
        resultUrl = result.url;
        setDownloadExtension(result.extension);
      } else if (activeTool === 'image-to-webp') {
        const { convertImageFormat } = await import('./lib/imageProcessing');
        const result = await convertImageFormat(files, 'webp', { quality: imageQuality });
        resultUrl = result.url;
        setDownloadExtension(result.extension);
      } else if (activeTool === 'webp-to-jpg') {
        const { convertImageFormat } = await import('./lib/imageProcessing');
        const result = await convertImageFormat(files, 'jpeg', { quality: imageQuality });
        resultUrl = result.url;
        setDownloadExtension(result.extension);
      } else if (activeTool === 'remove-bg') {
        const { removeBackground } = await import('./lib/imageProcessing');
        const result: ImageRemovalResult = await removeBackground(files, setBgProgress);
        resultUrl = result.url;
        setDownloadExtension(result.extension);
        setProcessedPreviews(result.previews);
      } else if (activeTool === 'ocr') {
        const { ocrMakeSearchable } = await import('./lib/ocrProcessing');
        resultUrl = await ocrMakeSearchable(files[0], { language: ocrLanguage, autoRotate: ocrAutoRotate, detectQr: ocrDetectQr, extractTables: ocrExtractTables }, setOcrProgress);
      } else if (activeTool === 'ocr-extract') {
        const { ocrExtractText } = await import('./lib/ocrProcessing');
        const textResult = await ocrExtractText(files[0], { language: ocrLanguage, autoRotate: ocrAutoRotate, detectQr: ocrDetectQr, extractTables: ocrExtractTables }, setOcrProgress);
        setOcrTextResult(textResult);
        // No download URL for extract — we show the text inline
        resultUrl = '';
      } else if (activeTool === 'flatten-pdf') {
        const { flattenPdf } = await import('./lib/pdfProcessing');
        resultUrl = await flattenPdf(files[0], onPdfProgress, jobSignal);
      } else if (activeTool === 'protect-pdf') {
        if (!pdfPassword) throw new Error('Password is required to lock the PDF.');
        const { protectPdf } = await import('./lib/pdfProcessing');
        resultUrl = await protectPdf(files[0], pdfPassword);
      } else if (activeTool === 'unlock-pdf') {
        if (!pdfPassword) throw new Error('Password is required to unlock the PDF.');
        const { unlockPdf } = await import('./lib/pdfProcessing');
        resultUrl = await unlockPdf(files[0], pdfPassword);
      } else if (activeTool === 'html-to-pdf') {
        let content = htmlContent;
        if (files.length > 0) {
          content = await files[0].text();
        }
        if (!content.trim()) throw new Error('Please enter some HTML or upload an HTML file.');

        const element = document.createElement('div');
        element.innerHTML = content;

        const { default: html2pdf } = await import('html2pdf.js');
        const blob = await html2pdf().from(element).output('blob');
        resultUrl = URL.createObjectURL(blob);
      } else if (activeTool === 'pdf-to-markdown') {
        const mdResult = await pdfToMarkdown(files[0]);
        setMarkdownResult(mdResult);
        // No direct download URL — we show the markdown inline with download buttons
        resultUrl = '';
      }

      if (Array.isArray(resultUrl)) {
        setDownloadUrls(resultUrl);
      } else {
        setDownloadUrl(resultUrl);
      }

      recordDailyUsageSuccess();
    } catch (requestError: unknown) {
      if (jobSignal.aborted || (requestError instanceof DOMException && requestError.name === 'AbortError')) {
        setJobCancelled(true);
        setError('');
      } else if (requestError instanceof Error) {
        setError(requestError.message);
      } else {
        setError('Operation failed.');
      }
    } finally {
      if (activeJobAbortRef.current === jobController) {
        activeJobAbortRef.current = null;
      }
      setLoading(false);
      setPdfProgress(null);
    }
  };

  const usesTargetSizeControl =
    activeTool === 'compress' ||
    activeTool === 'compress-image' ||
    activeTool === 'resize-image';
  const hasValidTargetSize = !usesTargetSizeControl || !targetSizeEnabled || targetKb >= 5;
  const hasValidResizeInputs =
    activeTool !== 'resize-image' ||
    ((resizeDimsInput.width.trim() === '' ||
      (Number.isFinite(Number(resizeDimsInput.width)) && Number(resizeDimsInput.width) > 0)) &&
      (resizeDimsInput.height.trim() === '' ||
        (Number.isFinite(Number(resizeDimsInput.height)) && Number(resizeDimsInput.height) > 0)));
  const needsPageRange = activeTool === 'organize' || (activeTool === 'split' && splitMode === 'range') || (activeTool === 'rotate' && rotationMode === 'specific');
  const canProcess =
    !loading &&
    hasValidTargetSize &&
    hasValidResizeInputs &&
    (!needsPageRange || pageRange.trim().length > 0 || rotationPages.trim().length > 0) &&
    (files.length > 0 || (activeTool === 'html-to-pdf' && htmlContent.trim().length > 0));

  const downloadFileName = `PDFQuill_${activeTool}${
    activeTool === 'split' && splitMode === 'all'
      ? '.zip'
      : activeTool && CUSTOM_EXTENSION_TOOLS.has(activeTool)
        ? `.${downloadExtension}`
        : '.pdf'
  }`;

  const setCompressLevelWithReset = useCallback(
    (value: 'low' | 'medium' | 'high') => {
      setCompressLevel(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setTargetSizeEnabledWithReset = useCallback(
    (value: boolean) => {
      setTargetSizeEnabled(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setTargetKbWithReset = useCallback(
    (value: number) => {
      setTargetKb(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setCompressImageFormatWithReset = useCallback(
    (value: 'jpeg' | 'webp') => {
      setCompressImageFormat(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setImageQualityWithReset = useCallback(
    (value: number) => {
      setImageQuality(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setImageScaleWithReset = useCallback(
    (value: number) => {
      setImageScale(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setResizeDpiWithReset = useCallback(
    (value: number) => {
      setResizeDpi(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const setResizeFormatWithReset = useCallback(
    (value: ImageOutputFormat | 'original') => {
      setResizeFormat(value);
      clearProcessedOutput();
    },
    [clearProcessedOutput],
  );

  const filteredTools = tools.filter(tool => {
    if (!landingFile) return true;
    const lowerName = landingFile.name.toLowerCase();
    const isSvg = landingFile.type === 'image/svg+xml' || lowerName.endsWith('.svg');
    const isImage =
      !isSvg &&
      (landingFile.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/i.test(lowerName));
    const isPdf = landingFile.type === 'application/pdf' || lowerName.endsWith('.pdf');
    const isHtml =
      landingFile.type === 'text/html' || lowerName.endsWith('.html') || lowerName.endsWith('.htm');

    if (isImage) return tool.acceptsImages;
    if (isPdf) return !tool.acceptsImages || tool.id === 'pdf-to-image';
    if (isSvg) return tool.id === 'svg-to-png';
    if (isHtml) return tool.id === 'html-to-pdf';
    return false;
  });

  const toolGroups = [
    {
      title: "Edit & Organize",
      tools: filteredTools.filter(t => ['edit-pdf', 'merge', 'split', 'rotate', 'watermark', 'page-numbers', 'organize', 'flatten-pdf', 'protect-pdf', 'unlock-pdf'].includes(t.id))
    },
    {
      title: "Convert & Compress",
      tools: filteredTools.filter(t => ['compress', 'convert', 'pdf-to-image', 'compress-image', 'html-to-pdf', 'svg-to-png', 'pdf-to-markdown', 'jpg-to-png', 'png-to-jpg', 'image-to-webp', 'webp-to-jpg'].includes(t.id))
    },
    {
      title: "Image & Photo Studio",
      tools: filteredTools.filter(t => ['image-merge', 'passport-photo', 'resize-image', 'crop-image', 'signature-maker'].includes(t.id))
    },
    {
      title: "AI & Extraction",
      tools: filteredTools.filter(t => ['remove-bg', 'ocr', 'ocr-extract'].includes(t.id))
    }
  ];

  return (
    <div className="min-h-screen selection:bg-primary/20 selection:text-primary">
      {/* Top Navigation Bar (Hidden in full-screen PDF Editor) */}
      {!(activeTool === 'edit-pdf' && files.length > 0) && (
        <nav className="fixed top-0 w-full z-50 glass">
          <div className="flex justify-between items-center h-20 px-8 w-full">
            <div className="flex items-center gap-3 cursor-pointer select-none group" onClick={goHome}>
              <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center shadow-lg shadow-primary/20 group-hover:scale-105 transition-transform duration-300">
                <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="PDFQuill" className="w-7 h-7 object-contain" />
              </div>
              <span className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                <span className="dark:text-white">PDF</span><span className="text-primary">Quill</span>
              </span>
            </div>

            <div className="hidden md:flex items-center gap-8">
              <button onClick={goHome} className={cn("text-base font-semibold transition-colors duration-200", (activeTool === null && view === 'main') ? "text-primary" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100")}>Tools</button>
              <button onClick={() => navigate('/download')} className={cn("text-base font-semibold transition-colors duration-200 flex items-center gap-1.5", view === 'download' ? "text-primary" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100")}>
                <Download size={16} />
                Download
              </button>
              <button onClick={() => navigate('/pricing')} className={cn("text-base font-semibold transition-colors duration-200", view === 'pricing' ? "text-primary" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100")}>Pricing</button>
              <button onClick={() => navigate('/solutions')} className={cn("text-base font-semibold transition-colors duration-200", view === 'solutions' ? "text-primary" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100")}>Solutions</button>
            </div>

            <div className="flex items-center gap-4">
              <button
                onClick={toggleTheme}
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all duration-200"
                aria-label="Toggle theme"
              >
                {isDarkMode ? <Sun size={20} /> : <Moon size={20} />}
              </button>
              {user ? (
                <div className="flex items-center gap-4">
                  <span className="text-base font-semibold text-slate-600 dark:text-slate-400 hidden sm:block">{user.email}</span>
                  <button onClick={logout} className="btn btn-ghost text-base">Logout</button>
                </div>
              ) : (
                <>
                  <button onClick={() => navigate('/login')} className="hidden sm:block btn btn-ghost text-base">Login</button>
                  <button onClick={() => navigate('/get-started')} className="btn btn-primary text-base">Get Started</button>
                </>
              )}
            </div>
          </div>
        </nav>
      )}

      <main className={cn("flex-1", !(activeTool === 'edit-pdf' && files.length > 0) && "pt-20 pb-20")}>
        {view !== 'main' ? (
          <div className={cn("px-6 py-20 mx-auto", (view === 'docs' || view === 'download') ? "max-w-7xl" : "max-w-4xl")}>
            {view === 'pricing' && <PricingView user={user} />}
            {view === 'solutions' && <SolutionsView />}
            {view === 'download' && <DownloadView />}
            {view === 'privacy' && <PrivacyView />}
            {view === 'terms' && <TermsView />}
            {view === 'login' && <LoginView onLogin={(u) => { setUser(u); navigate('/'); localStorage.setItem('user', JSON.stringify(u)); }} />}
            {view === 'docs' && <DocsView />}
            {view === 'get-started' && <GetStartedView />}
            <button onClick={goHome} className="mt-12 btn btn-secondary">Back to Home</button>
          </div>
        ) : activeTool === null ? (
          // Landing View
          <div className="flex flex-col">
            {/* Hero Section */}
            <section className="relative pt-20 pb-16 overflow-hidden">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-4xl h-96 bg-primary/10 blur-[120px] rounded-full -z-10 animate-pulse motion-reduce:animate-none"></div>
              <div className="px-6 max-w-7xl mx-auto text-center">
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6 }}
                >

                  <h1 className="font-display text-4xl md:text-6xl lg:text-7xl font-extrabold text-slate-900 dark:text-white mb-6 tracking-tight leading-[1.1]">
                    Professional PDF tools, <br className="hidden sm:block" />
                    <span className="text-primary">beautifully simplified.</span>
                  </h1>
                  <p className="text-lg md:text-xl text-slate-600 dark:text-slate-400 max-w-2xl mx-auto mb-10 leading-relaxed">
                    Merge, split, compress, and convert your documents with a premium toolkit designed for modern workflows. Fast, private, and 100% free.
                  </p>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-12">
                    <button onClick={() => document.getElementById('tools-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="btn btn-primary px-8 py-4 text-base w-full sm:w-auto">
                      Explore All Tools
                    </button>
                    <button onClick={() => navigate('/docs')} className="btn btn-secondary px-8 py-4 text-base w-full sm:w-auto">
                      View Documentation
                    </button>
                  </div>

                  <div
                    className={cn(
                      "w-full max-w-2xl mx-auto p-8 min-h-[200px] flex flex-col items-center justify-center rounded-2xl border-2 border-dashed transition-all duration-300 relative bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm",
                      landingDragActive ? "border-primary bg-primary/5 scale-105" : "border-slate-300 dark:border-slate-700 hover:border-primary/50"
                    )}
                    onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setLandingDragActive(true); }}
                    onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setLandingDragActive(false); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setLandingDragActive(false);
                      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        setLandingFile(e.dataTransfer.files[0]);
                      }
                    }}
                  >
                    <input
                      type="file"
                      className="hidden"
                      id="landing-file-upload"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          setLandingFile(e.target.files[0]);
                        }
                      }}
                    />

                    {landingFile ? (
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full min-w-0">
                        <div className="flex items-center bg-white dark:bg-slate-800 p-4 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 w-full min-w-0">
                          <div className="flex items-center gap-4 overflow-hidden w-full min-w-0">
                            <div className="p-3 bg-primary/10 text-primary rounded-lg shrink-0">
                              {landingFile.type.startsWith('image/') ? <FileImage size={24} /> : <FileText size={24} />}
                            </div>
                            <div className="text-left truncate flex-1 min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">{landingFile.name}</p>
                              <p className="text-xs text-slate-500">{(landingFile.size / 1024 / 1024).toFixed(2)} MB</p>
                            </div>
                            <button
                              onClick={(e) => { e.stopPropagation(); setLandingFile(null); const el = document.getElementById('landing-file-upload') as HTMLInputElement; if (el) el.value = ''; }}
                              className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors shrink-0"
                            >
                              <X size={20} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <label htmlFor="landing-file-upload" className="flex flex-col items-center justify-center cursor-pointer gap-4">
                        <div className="w-16 h-16 rounded-full bg-primary/10 text-primary flex items-center justify-center shadow-inner">
                          <Upload size={32} />
                        </div>
                        <div>
                          <p className="text-lg font-semibold text-slate-900 dark:text-white mb-1">
                            Drag & drop a file here to start
                          </p>
                          <p className="text-sm text-slate-500 dark:text-slate-400">
                            or click to browse from your computer
                          </p>
                        </div>
                      </label>
                    )}
                  </div>

                  {landingFile && filteredTools.length > 0 && (
                    <div className="mt-6 text-sm font-semibold text-primary animate-pulse">
                      Scroll down to select a tool &darr;
                    </div>
                  )}
                </motion.div>
              </div>
            </section>

            {/* Tool Grid */}
            <section id="tools-grid" className="py-12 px-6 max-w-7xl mx-auto w-full">
              {landingFile && (
                <div className="mb-8 text-center">
                  <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                    Suggested tools for your file
                  </h2>
                </div>
              )}
              <div className="flex flex-col gap-12">
                {filteredTools.length === 0 ? (
                  <div className="col-span-full py-12 text-center bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">No tools support this file format yet</h3>
                    <p className="text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      We're always adding new features. Stay tuned and try our other PDF, Image, and OCR tools!
                    </p>
                  </div>
                ) : (
                  toolGroups.map(group => group.tools.length > 0 && (
                    <div key={group.title}>
                      {!landingFile && (
                        <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white mb-6 border-b border-slate-200 dark:border-slate-800 pb-2">
                          {group.title}
                        </h2>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        {group.tools.map((tool, i) => (
                          <motion.div
                            key={tool.id}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.5, delay: i * 0.1 }}
                            onClick={() => selectTool(tool.id)}
                            className="group card cursor-pointer relative overflow-hidden"
                          >
                            {tool.requiresUser && !user && (
                              <div className="absolute top-4 right-4 text-slate-400 dark:text-slate-500 z-20">
                                <Lock size={20} />
                              </div>
                            )}
                            <div className="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-bl-[100px] -mr-12 -mt-12 group-hover:scale-150 transition-transform duration-500"></div>

                            <div className="relative z-10">
                              <div className="w-14 h-14 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center mb-6 group-hover:bg-primary group-hover:text-white transition-all duration-300 shadow-sm">
                                <tool.lucideIcon size={28} strokeWidth={1.5} />
                              </div>
                              <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mb-2 group-hover:text-primary transition-colors">
                                {tool.label}
                              </h3>
                              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                                {tool.description}
                              </p>

                              <div className="mt-8 flex items-center text-xs font-bold text-primary opacity-0 group-hover:opacity-100 -translate-x-4 group-hover:translate-x-0 transition-all duration-300">
                                TRY IT NOW <ArrowLeft className="ml-2 rotate-180" size={14} />
                              </div>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        ) : activeTool === 'edit-pdf' && files.length > 0 ? (
          <Suspense fallback={<WorkspaceFallback label="Loading PDF editor…" />}>
            <PdfEditor
              file={files[0]}
              onBack={() => {
                setFiles([]);
                setActivePdfDoc(null);
                setPageOrder([]);
                setPreviewIndex(null);
                setPdfDocError(null);
              }}
            />
          </Suspense>
        ) : (
          // Workspace View
          <div className="px-6 py-12">
            <div className="mx-auto max-w-7xl">
              <motion.button
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                onClick={goHome}
                className="mb-8 flex items-center gap-2 text-slate-600 dark:text-slate-400 hover:text-primary transition-colors font-semibold text-sm"
              >
                <ArrowLeft size={16} /> Back to all tools
              </motion.button>

              <motion.header
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-12 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <h2 className="text-4xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">{selectedTool.label}</h2>
                  <p className="mt-3 text-lg text-slate-600 dark:text-slate-400 max-w-xl">{selectedTool.description}</p>
                </div>
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-inner border border-primary/20">
                  <selectedTool.lucideIcon size={40} strokeWidth={1.5} />
                </div>
              </motion.header>

              {activeTool && STUDIO_WORKSPACE_TOOLS.has(activeTool) ? (
                <div className="space-y-6">
                  <AnimatePresence>
                    {error && (
                      <motion.div
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        role="alert"
                        className="flex items-center justify-between gap-4 rounded-2xl border border-red-100 dark:border-red-900/30 bg-red-50 dark:bg-red-900/10 px-6 py-4 text-red-600 dark:text-red-400 shadow-sm"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center shrink-0">
                            <AlertCircle size={20} />
                          </div>
                          <p className="text-sm font-bold">{error}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setError('')}
                          aria-label="Dismiss error"
                          className="rounded-lg p-1.5 text-red-400 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30"
                        >
                          <X size={16} />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <Suspense fallback={<WorkspaceFallback />}>
                  {activeTool === 'image-merge' && (
                    <>
                      <input
                        ref={mergeImageInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={handleFileChange}
                        aria-label="Add images to merge"
                      />
                      <ImageMergeWorkspace
                        files={files}
                        onFilesChange={setFiles}
                        onRequestUploadMore={() => mergeImageInputRef.current?.click()}
                        onBeforeProcess={checkDailyUsageLimit}
                        onSuccessUsage={recordDailyUsageSuccess}
                        onNativeDownload={handleNativeDownload}
                        isNativeApp={isNative()}
                      />
                    </>
                  )}

                  {activeTool === 'passport-photo' && (
                    <PassportPhotoWorkspace
                      file={files[0] ?? null}
                      onSelectFile={(nextFile) => setFiles([nextFile])}
                      onResetFile={() => setFiles([])}
                      onBeforeProcess={checkDailyUsageLimit}
                      onSuccessUsage={recordDailyUsageSuccess}
                      onNativeDownload={handleNativeDownload}
                      isNativeApp={isNative()}
                    />
                  )}

                  {activeTool === 'crop-image' && (
                    <ImageCropWorkspace
                      file={files[0] ?? null}
                      onSelectFile={(nextFile) => setFiles([nextFile])}
                      onResetFile={() => setFiles([])}
                      onBeforeProcess={checkDailyUsageLimit}
                      onSuccessUsage={recordDailyUsageSuccess}
                      onNativeDownload={handleNativeDownload}
                      isNativeApp={isNative()}
                    />
                  )}

                  {activeTool === 'signature-maker' && (
                    <SignatureMakerWorkspace
                      onBeforeProcess={checkDailyUsageLimit}
                      onSuccessUsage={recordDailyUsageSuccess}
                      onNativeDownload={handleNativeDownload}
                      isNativeApp={isNative()}
                    />
                  )}
                  </Suspense>
                </div>
              ) : (
                <div className="flex flex-col lg:flex-row gap-8 items-start">
                  <section className="flex-1 w-full grid gap-8">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: 0.1 }}
                      className="card p-8 group relative"
                    >
                      <input
                        id="file-input"
                        type="file"
                        className="sr-only peer"
                        multiple={selectedTool.multiple}
                        accept={
                          activeTool === 'svg-to-png' ? '.svg' :
                            activeTool === 'jpg-to-png' ? '.jpg,.jpeg,.webp' :
                              activeTool === 'png-to-jpg' ? '.png,.webp' :
                                activeTool === 'image-to-webp' ? '.jpg,.jpeg,.png' :
                                  activeTool === 'webp-to-jpg' ? '.webp' :
                                    selectedTool.acceptsImages ? 'image/*' :
                                      activeTool === 'html-to-pdf' ? '.html,.htm' : '.pdf'
                        }
                        onChange={handleFileChange}
                      />
                      <label
                        htmlFor="file-input"
                        onDragEnter={handleDragOver}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        className={cn(
                          'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 sm:py-16 text-center transition-[transform,border-color,background-color,box-shadow] duration-200 peer-focus-visible:outline-none peer-focus-visible:ring-4 peer-focus-visible:ring-primary/25 peer-focus-visible:border-primary',
                          isWorkspaceDragging
                            ? 'border-primary bg-primary/10 ring-4 ring-primary/15 scale-[1.01]'
                            : files.length > 0
                              ? 'border-primary bg-primary/5 text-primary'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 hover:border-primary/50 group-hover:bg-white dark:group-hover:bg-slate-900 shadow-inner'
                        )}
                      >
                        <div className={cn(
                          "w-16 h-16 rounded-full flex items-center justify-center mb-6 transition-[transform,background-color,color] duration-200",
                          isWorkspaceDragging || files.length > 0 ? "bg-primary text-white scale-105" : "bg-white dark:bg-slate-800 text-slate-400 group-hover:text-primary group-hover:scale-105 shadow-sm"
                        )}>
                          <Upload size={32} aria-hidden="true" />
                        </div>
                        <span className="text-xl font-bold text-slate-900 dark:text-white mb-2">
                          {isWorkspaceDragging
                            ? 'Release to add your files'
                            : files.length > 0
                              ? `${files.length} ${files.length === 1 ? 'file' : 'files'} selected`
                              : `Drop your ${activeTool === 'svg-to-png' ? 'SVG files' :
                              activeTool === 'jpg-to-png' ? 'JPG images' :
                                activeTool === 'png-to-jpg' ? 'PNG images' :
                                  activeTool === 'image-to-webp' ? 'JPG/PNG images' :
                                    activeTool === 'webp-to-jpg' ? 'WebP images' :
                                      selectedTool.acceptsImages ? 'images' :
                                        activeTool === 'html-to-pdf' ? 'HTML files' : 'PDFs'
                            } here`}
                        </span>
                        <p className="text-slate-500 dark:text-slate-400 max-w-xs">
                          {selectedTool.multiple ? 'Click to browse or drag and drop multiple files' : 'Select a single file to begin processing'}
                        </p>
                      </label>
                    </motion.div>

                    {files.length > 0 && (() => {
                      const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
                      const deviceMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
                      const isHeavy = totalBytes >= 25 * 1024 * 1024 || pageOrder.length >= 150 || (typeof deviceMem === 'number' && deviceMem <= 4);
                      return (
                        <div className="grid gap-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-sm shadow-sm">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <FileText size={16} aria-hidden="true" className="text-primary shrink-0" />
                              <span className="font-semibold text-slate-900 dark:text-white truncate">{files[0].name}</span>
                              {files.length > 1 && (
                                <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">+{files.length - 1} more</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                              <span>{formatBytes(totalBytes)}</span>
                              {pageOrder.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{pageOrder.length} {pageOrder.length === 1 ? 'page' : 'pages'}</span>
                                </>
                              )}
                            </div>
                          </div>
                          {isHeavy && (
                            <div
                              role="status"
                              className="flex items-start gap-2.5 rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-2.5 text-xs font-medium text-blue-800 dark:text-blue-200"
                            >
                              <AlertCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                              <span>
                                Large document detected — everything runs locally in your browser. Previews load only for visible pages to keep things calm and responsive.
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {files.length > 0 && (
                      <SortableFileQueue
                        files={files}
                        onReorder={handleReorderFiles}
                        onRemove={removeFile}
                        onClear={handleClearFiles}
                        showOrder={activeTool === 'merge' || activeTool === 'convert'}
                      />
                    )}

                    {/* Page Thumbnails Grid */}
                    {files.length > 0 && activeTool && !SKIP_PAGE_THUMBNAILS_TOOLS.has(activeTool) && (
                    <motion.div
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.15 }}
                      className="card p-6"
                    >
                      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                            Page Preview
                          </h3>
                          {pageOrder.length > 0 && (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full tabular-nums">
                              {pageOrder.length} {pageOrder.length === 1 ? 'page' : 'pages'}
                            </span>
                          )}
                        </div>
                        {activeTool === 'organize' && organizeAction === 'reorder' && (
                          <p className="text-sm text-primary bg-primary/10 px-3 py-1.5 rounded-md flex items-center gap-2 font-medium">
                            <AlertCircle size={16} />
                            Drag or use arrow buttons to reorder pages
                          </p>
                        )}
                      </div>
                      <Suspense fallback={<WorkspaceFallback label="Loading page previews…" />}>
                        <PdfThumbnailGrid
                          pdfDoc={activePdfDoc}
                          pageOrder={pageOrder}
                          isLoadingDoc={loadingThumbnails}
                          docError={pdfDocError}
                          onRetry={() => setPdfLoadAttempt((n) => n + 1)}
                          maxWidth={180}
                          reorderable={activeTool === 'organize' && organizeAction === 'reorder'}
                          onReorder={handleReorderPages}
                          onSelectPage={(idx) => setPreviewIndex(idx)}
                        />
                      </Suspense>
                    </motion.div>
                  )}

                  {/* Page Preview Modal */}
                  <AnimatePresence>
                    {previewIndex !== null && pageOrder[previewIndex] !== undefined && (
                      <motion.div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Page preview for ${files[0]?.name ?? 'document'}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/95 backdrop-blur-sm"
                        onClick={() => setPreviewIndex(null)}
                      >
                        <div className="absolute top-4 sm:top-6 left-4 sm:left-6 text-white font-medium bg-slate-800/80 px-3 sm:px-4 py-2 rounded-lg border border-slate-700 shadow-lg z-10 max-w-[45vw] sm:max-w-[60vw] truncate text-xs sm:text-base">
                          Page Preview for {files[0]?.name}
                        </div>

                        <div className="absolute top-4 sm:top-6 right-4 sm:right-6 flex items-center gap-2 sm:gap-3 z-10">
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDownloadPreviewPdf(); }}
                            className="flex items-center gap-2 px-2 sm:px-3 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 shadow transition-colors text-xs sm:text-sm font-medium"
                            title="Download PDF Page"
                          >
                            <Download size={16} /> <span className="hidden sm:inline">PDF</span>
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleDownloadPreviewPng(); }}
                            className="flex items-center gap-2 px-2 sm:px-3 py-2 bg-white text-slate-800 rounded-lg hover:bg-slate-100 shadow transition-colors text-xs sm:text-sm font-medium"
                            title="Download Page Image"
                          >
                            <Download size={16} /> <span className="hidden sm:inline">Image</span>
                          </button>
                          <button
                            aria-label="Close page preview"
                            onClick={(e) => { e.stopPropagation(); setPreviewIndex(null); }}
                            className="p-2 text-white/70 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors shadow border border-slate-700 ml-1 sm:ml-2"
                          >
                            <X size={20} />
                          </button>
                        </div>

                        {/* Desktop Side Arrows */}
                        {previewIndex > 0 && (
                          <button
                            aria-label="Previous page"
                            onClick={(e) => { e.stopPropagation(); setPreviewIndex(previewIndex - 1); }}
                            className="hidden sm:flex absolute left-6 top-1/2 -translate-y-1/2 p-3 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-colors z-10"
                          >
                            <ChevronLeft size={32} />
                          </button>
                        )}

                        <motion.div
                          initial={{ scale: 0.9, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.9, opacity: 0 }}
                          className="relative max-w-[95vw] max-h-[85vh] sm:max-h-[95vh] flex flex-col items-center pb-16 sm:pb-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="relative flex items-center justify-center min-h-[40vh] sm:min-h-[50vh] min-w-[50vw]">
                            {isLoadingPreview && !highResPreview && (
                              <div className="absolute inset-0 flex items-center justify-center z-10 bg-slate-900/20 rounded-lg">
                                <Loader2 className="animate-spin text-white" size={48} />
                              </div>
                            )}
                            {highResPreview && (
                              <img
                                src={highResPreview}
                                alt={`Page ${pageOrder[previewIndex]}`}
                                className={cn(
                                  "max-w-[90vw] max-h-[80vh] sm:max-h-[90vh] object-contain rounded-lg shadow-2xl bg-white transition-opacity duration-200",
                                  isLoadingPreview ? "opacity-60" : "opacity-100"
                                )}
                              />
                            )}
                          </div>

                          {/* Desktop Page Number */}
                          <div className="hidden sm:block mt-6 px-6 py-2 bg-slate-800 rounded-full text-white font-medium text-sm border border-slate-700 shadow-lg">
                            Page {pageOrder[previewIndex]} of {pageOrder.length}
                          </div>
                        </motion.div>

                        {/* Mobile Bottom Navigation Bar */}
                        <div className="sm:hidden fixed bottom-6 left-1/2 -translate-x-1/2 flex items-center justify-between w-[90vw] max-w-sm bg-slate-800/95 backdrop-blur px-4 py-2 rounded-full border border-slate-700 shadow-2xl z-20">
                          <button
                            aria-label="Previous page"
                            onClick={(e) => { e.stopPropagation(); setPreviewIndex(previewIndex - 1); }}
                            disabled={previewIndex === 0}
                            className="p-3 text-white/70 hover:text-white disabled:opacity-30 transition-colors rounded-full hover:bg-white/10"
                          >
                            <ChevronLeft size={28} />
                          </button>
                          <div className="text-white font-medium text-sm">
                            Page {pageOrder[previewIndex]} of {pageOrder.length}
                          </div>
                          <button
                            aria-label="Next page"
                            onClick={(e) => { e.stopPropagation(); setPreviewIndex(previewIndex + 1); }}
                            disabled={previewIndex === pageOrder.length - 1}
                            className="p-3 text-white/70 hover:text-white disabled:opacity-30 transition-colors rounded-full hover:bg-white/10"
                          >
                            <ChevronRight size={28} />
                          </button>
                        </div>

                        {/* Desktop Side Arrows */}
                        {previewIndex < pageOrder.length - 1 && (
                          <button
                            aria-label="Next page"
                            onClick={(e) => { e.stopPropagation(); setPreviewIndex(previewIndex + 1); }}
                            className="hidden sm:flex absolute right-6 top-1/2 -translate-y-1/2 p-3 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-colors z-10"
                          >
                            <ChevronRight size={32} />
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Previews & Downloads (Wide Layout) */}
                  <AnimatePresence>
                    {activeTool === 'remove-bg' && processedPreviews.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="card p-6 border border-slate-200 dark:border-slate-800"
                      >
                        <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-6">
                          Background Removal Preview
                        </h3>
                        <div className="grid gap-8">
                          {processedPreviews.map((preview, index) => (
                            <div key={index} className="flex flex-col gap-4 border-b border-slate-100 dark:border-slate-800 last:border-b-0 pb-6 last:pb-0">
                              {processedPreviews.length > 1 && (
                                <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{preview.name}</span>
                              )}
                              <div className="grid sm:grid-cols-2 gap-6">
                                <div className="flex flex-col gap-2">
                                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Original</span>
                                  <div className="h-64 sm:h-80 w-full bg-slate-50 dark:bg-slate-950 rounded-xl overflow-hidden flex items-center justify-center p-4 border border-slate-200 dark:border-slate-800">
                                    <img src={preview.originalUrl} alt="Original" className="max-w-full max-h-full object-contain rounded" />
                                  </div>
                                </div>
                                <div className="flex flex-col gap-2">
                                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Background Removed</span>
                                  <div
                                    className="h-64 sm:h-80 w-full rounded-xl overflow-hidden flex items-center justify-center p-4 border border-slate-200 dark:border-slate-800"
                                    style={{
                                      backgroundImage: isDarkMode
                                        ? 'conic-gradient(#1e293b 25%, #0f172a 0 50%, #1e293b 0 75%, #0f172a 0)'
                                        : 'conic-gradient(#f1f5f9 25%, #e2e8f0 0 50%, #f1f5f9 0 75%, #e2e8f0 0)',
                                      backgroundSize: '20px 20px'
                                    }}
                                  >
                                    <img src={preview.processedUrl} alt="Background Removed" className="max-w-full max-h-full object-contain drop-shadow-lg" />
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}


                  </AnimatePresence>
                </section>

                <aside className="w-full lg:w-[380px] shrink-0 grid gap-8 lg:sticky lg:top-28">
                  <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 }}
                    className="card p-8"
                  >
                    <ToolOptions
                      activeTool={activeTool}
                      files={files}
                      user={user}
                      setError={setError}
                      compressLevel={compressLevel}
                      setCompressLevel={setCompressLevelWithReset}
                      allowRasterizeTextPages={allowRasterizeTextPages}
                      setAllowRasterizeTextPages={setAllowRasterizeTextPages}
                      targetSizeEnabled={targetSizeEnabled}
                      setTargetSizeEnabled={setTargetSizeEnabledWithReset}
                      targetKb={targetKb}
                      setTargetKb={setTargetKbWithReset}
                      compressImageFormat={compressImageFormat}
                      setCompressImageFormat={setCompressImageFormatWithReset}
                      resizeWidth={resizeDimsInput.width}
                      resizeHeight={resizeDimsInput.height}
                      onResizeWidthChange={handleResizeWidthChange}
                      onResizeHeightChange={handleResizeHeightChange}
                      resizeUnit={resizeUnit}
                      onResizeUnitChange={handleResizeUnitChange}
                      resizeDpi={resizeDpi}
                      setResizeDpi={setResizeDpiWithReset}
                      resizeLockAspect={resizeLockAspect}
                      onToggleResizeLockAspect={handleToggleResizeLockAspect}
                      onApplyResizePreset={handleApplyResizePreset}
                      resizeFormat={resizeFormat}
                      setResizeFormat={setResizeFormatWithReset}
                      resizeSourceDims={activeResizeSourceDims}
                      splitMode={splitMode}
                      setSplitMode={setSplitMode}
                      pageRange={pageRange}
                      setPageRange={setPageRange}
                      rotation={rotation}
                      setRotation={setRotation}
                      rotationMode={rotationMode}
                      setRotationMode={setRotationMode}
                      rotationPages={rotationPages}
                      setRotationPages={setRotationPages}
                      watermarkMode={watermarkMode}
                      setWatermarkMode={setWatermarkMode}
                      watermarkText={watermarkText}
                      setWatermarkText={setWatermarkText}
                      setWatermarkImage={setWatermarkImage}
                      organizeAction={organizeAction}
                      setOrganizeAction={setOrganizeAction}
                      imageQuality={imageQuality}
                      setImageQuality={setImageQualityWithReset}
                      imageScale={imageScale}
                      setImageScale={setImageScaleWithReset}
                      ocrLanguage={ocrLanguage}
                      setOcrLanguage={setOcrLanguage}
                      ocrAutoRotate={ocrAutoRotate}
                      setOcrAutoRotate={setOcrAutoRotate}
                      ocrDetectQr={ocrDetectQr}
                      setOcrDetectQr={setOcrDetectQr}
                      ocrExtractTables={ocrExtractTables}
                      setOcrExtractTables={setOcrExtractTables}
                      htmlContent={htmlContent}
                      setHtmlContent={setHtmlContent}
                      pdfPassword={pdfPassword}
                      setPdfPassword={setPdfPassword}
                    />

                    <button
                      type="button"
                      onClick={processFile}
                      disabled={!canProcess}
                      className={cn(
                        'btn btn-primary mt-8 w-full py-4 text-lg shadow-xl shadow-primary/20',
                        !canProcess && 'opacity-50 grayscale cursor-not-allowed'
                      )}
                    >
                      {loading ? <Loader2 className="animate-spin mr-2" size={24} /> : <selectedTool.lucideIcon className="mr-2" size={24} />}
                      {loading ? 'Processing...' : `Start ${selectedTool.label}`}
                    </button>

                    {/* Real Worker / Page Progress Display with Cancel */}
                    {loading && pdfProgress && (
                      <motion.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        aria-live="polite"
                        className="mt-6 rounded-2xl border border-blue-100 dark:border-blue-900/40 bg-blue-50/80 dark:bg-blue-950/30 p-5"
                      >
                        <div className="flex items-center justify-between gap-3 mb-3">
                          <span className="text-xs font-bold uppercase tracking-wider text-primary dark:text-blue-400 truncate">
                            {pdfProgress.stage}
                          </span>
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                            {pdfProgress.current !== undefined && pdfProgress.total !== undefined
                              ? `Page ${pdfProgress.current} of ${pdfProgress.total}`
                              : `${pdfProgress.percent}%`}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={pdfProgress.stage}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(pdfProgress.percent)}
                          className="w-full bg-blue-100 dark:bg-blue-900/40 rounded-full h-2.5 overflow-hidden"
                        >
                          <div
                            className="h-full w-full bg-primary rounded-full origin-left transition-transform duration-200 motion-reduce:transition-none"
                            style={{ transform: `scaleX(${Math.max(0, Math.min(1, pdfProgress.percent / 100))})` }}
                          />
                        </div>
                        <div className="mt-3 flex items-center justify-between">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                            {Math.round(pdfProgress.percent)}%
                          </span>
                          <button
                            type="button"
                            onClick={handleCancelProcessing}
                            className="btn btn-secondary text-xs px-3 py-1.5"
                          >
                            Cancel
                          </button>
                        </div>
                      </motion.div>
                    )}

                    {/* Fallback Cancel button when loading without structured progress yet */}
                    {loading && !pdfProgress && !ocrProgress && bgProgress === null && (
                      <div className="mt-4 flex justify-center">
                        <button
                          type="button"
                          onClick={handleCancelProcessing}
                          className="btn btn-secondary text-xs px-4 py-1.5"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {/* OCR Progress Display */}
                    {loading && ocrProgress && (
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        aria-live="polite"
                        className="mt-6 rounded-2xl border border-blue-100 dark:border-blue-900/30 bg-blue-50 dark:bg-blue-900/10 p-6"
                      >
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-black uppercase tracking-widest text-blue-500 dark:text-blue-400">
                            {ocrProgress.phase === 'rendering' && 'Rendering page'}
                            {ocrProgress.phase === 'recognizing' && 'Recognizing text'}
                            {ocrProgress.phase === 'building' && 'Building PDF'}
                          </span>
                          <span className="text-sm font-bold text-blue-600 dark:text-blue-300 tabular-nums">
                            Page {ocrProgress.currentPage} of {ocrProgress.totalPages}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="OCR progress"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(ocrProgress.percent)}
                          className="w-full bg-blue-100 dark:bg-blue-900/30 rounded-full h-3 overflow-hidden"
                        >
                          <div
                            className="h-full w-full bg-gradient-to-r from-blue-500 to-primary rounded-full origin-left transition-transform duration-200 motion-reduce:transition-none"
                            style={{ transform: `scaleX(${Math.max(0, Math.min(1, ocrProgress.percent / 100))})` }}
                          />
                        </div>
                        <p className="mt-2 text-xs font-medium text-blue-500 dark:text-blue-400 text-right tabular-nums">{ocrProgress.percent}%</p>
                      </motion.div>
                    )}

                    {/* Background Removal Progress Display */}
                    {loading && bgProgress !== null && (
                      <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        aria-live="polite"
                        className="mt-6 rounded-2xl border border-blue-100 dark:border-blue-900/30 bg-blue-50 dark:bg-blue-900/10 p-6"
                      >
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-xs font-black uppercase tracking-widest text-blue-500 dark:text-blue-400">
                            Removing Background
                          </span>
                          <span className="text-sm font-bold text-blue-600 dark:text-blue-300 tabular-nums">
                            {bgProgress}%
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="Background removal progress"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(bgProgress)}
                          className="w-full bg-blue-100 dark:bg-blue-900/30 rounded-full h-3 overflow-hidden"
                        >
                          <div
                            className="h-full w-full bg-gradient-to-r from-blue-500 to-primary rounded-full origin-left transition-transform duration-200 motion-reduce:transition-none"
                            style={{ transform: `scaleX(${Math.max(0, Math.min(1, bgProgress / 100))})` }}
                          />
                        </div>
                      </motion.div>
                    )}
                  </motion.div>

                  <AnimatePresence>
                    {jobCancelled && !loading && (
                      <motion.div
                        role="status"
                        aria-live="polite"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.18 }}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-5 py-4 text-sm text-slate-700 dark:text-slate-200 mt-6"
                      >
                        <span className="font-medium">Operation cancelled. Your files are still ready.</span>
                        <button
                          type="button"
                          onClick={() => setJobCancelled(false)}
                          aria-label="Dismiss cancelled notice"
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800"
                        >
                          <X size={16} />
                        </button>
                      </motion.div>
                    )}

                    {downloadUrl && (
                      <motion.div
                        role="status"
                        aria-live="polite"
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -20 }}
                        transition={{ duration: 0.2 }}
                        className="flex flex-col gap-4 rounded-2xl border border-emerald-100 dark:border-emerald-900/30 bg-emerald-50 dark:bg-emerald-900/10 p-6 text-emerald-900 dark:text-emerald-100 shadow-xl shadow-emerald-500/10 mt-6"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle size={24} />
                          </div>
                          <div>
                            <h3 className="font-display text-lg font-extrabold tracking-tight">Ready to Download</h3>
                            <p className="text-emerald-600 dark:text-emerald-400 text-sm font-medium mt-0.5">Processed successfully.</p>
                          </div>
                        </div>
                        <a
                          href={downloadUrl}
                          download={downloadFileName}
                          onClick={(e) => {
                            if (isNative()) {
                              e.preventDefault();
                              handleNativeDownload(downloadUrl, downloadFileName);
                            }
                          }}
                          className="btn bg-emerald-600 text-white hover:bg-emerald-700 w-full py-3 text-base shadow-lg shadow-emerald-600/20 flex justify-center items-center mt-2"
                        >
                          <Download size={18} className="mr-2" />
                          Download File
                        </a>
                        {compressionStats && (
                          <CompressionStatsBanner
                            originalBytes={compressionStats.originalBytes}
                            outputBytes={compressionStats.outputBytes}
                            targetReached={compressionStats.targetReached}
                            targetKb={compressionStats.targetKb}
                            keptOriginal={compressionStats.keptOriginal}
                            textPreserved={compressionStats.textPreserved}
                            rasterizedPages={compressionStats.rasterizedPages}
                          />
                        )}
                      </motion.div>
                    )}

                    {downloadUrls.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -20 }}
                        className="flex flex-col gap-3 rounded-2xl border border-emerald-100 dark:border-emerald-900/30 bg-emerald-50 dark:bg-emerald-900/10 p-6 shadow-xl shadow-emerald-500/10 mt-6"
                      >
                        <div className="flex items-center gap-3 mb-2">
                          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center shrink-0 text-emerald-600 dark:text-emerald-400">
                            <CheckCircle size={20} />
                          </div>
                          <h3 className="font-display text-lg font-extrabold tracking-tight text-emerald-900 dark:text-emerald-100">Downloads Ready</h3>
                        </div>
                        {downloadUrls.map((dl, idx) => (
                          <a
                            key={idx}
                            href={dl.url}
                            download={dl.name}
                            onClick={(e) => {
                              if (isNative()) {
                                e.preventDefault();
                                handleNativeDownload(dl.url, dl.name);
                              }
                            }}
                            className="btn bg-emerald-600 text-white hover:bg-emerald-700 w-full py-3 text-sm shadow-sm shadow-emerald-600/20 flex justify-center items-center"
                          >
                            <Download size={16} className="mr-2" />
                            Download {dl.name.replace('.pdf', '').replace('_', ' ')}
                          </a>
                        ))}
                      </motion.div>
                    )}

                    {error && (
                      <motion.div
                        role="alert"
                        initial={{ opacity: 0, scale: 0.96 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.96 }}
                        transition={{ duration: 0.18 }}
                        className="flex items-start justify-between gap-4 rounded-2xl border border-red-100 dark:border-red-900/30 bg-red-50 dark:bg-red-900/10 px-5 py-4 text-red-700 dark:text-red-300 shadow-sm mt-6"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center shrink-0">
                            <AlertCircle size={18} aria-hidden="true" />
                          </div>
                          <div>
                            <p className="text-sm font-bold">{error}</p>
                            {canProcess && (
                              <button
                                type="button"
                                onClick={processFile}
                                className="mt-2 btn btn-secondary text-xs px-3 py-1"
                              >
                                Try again
                              </button>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setError('')}
                          aria-label="Dismiss error"
                          className="rounded-lg p-1 text-red-400 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 shrink-0"
                        >
                          <X size={16} />
                        </button>
                      </motion.div>
                    )}

                    {/* OCR Extracted Text Results */}
                    {ocrTextResult && activeTool === 'ocr-extract' && (
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -20 }}
                        className="flex flex-col gap-4 rounded-2xl border border-violet-100 dark:border-violet-900/30 bg-violet-50 dark:bg-violet-900/10 p-6 shadow-xl shadow-violet-500/10"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center text-violet-600 dark:text-violet-400">
                              <FileSearch size={20} />
                            </div>
                            <div>
                              <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">Text Extracted</h3>
                              <p className="text-xs font-medium text-violet-500">
                                {ocrTextResult.pages.length} page{ocrTextResult.pages.length !== 1 ? 's' : ''} · Avg. confidence: {ocrTextResult.confidence}%
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(ocrTextResult.text);
                            }}
                            className="btn btn-secondary flex items-center gap-2 text-sm"
                            title="Copy to clipboard"
                          >
                            <Copy size={16} /> Copy
                          </button>
                        </div>

                        {/* Confidence badges per page */}
                        <div className="flex flex-wrap gap-2">
                          {ocrTextResult.pages.map((page) => (
                            <span
                              key={page.pageNumber}
                              className={cn(
                                'inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-bold',
                                page.confidence >= 90
                                  ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                                  : page.confidence >= 70
                                    ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                                    : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
                              )}
                            >
                              P{page.pageNumber}: {page.confidence}%
                            </span>
                          ))}
                        </div>

                        {/* Text preview */}
                        <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                          <pre className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-mono leading-relaxed">
                            {ocrTextResult.text}
                          </pre>
                        </div>

                        {/* QR Codes */}
                        {ocrTextResult.qrs && ocrTextResult.qrs.length > 0 && (
                          <div className="mt-2 space-y-2">
                            <h4 className="text-sm font-bold text-slate-700 dark:text-slate-300">Detected QR Codes:</h4>
                            {ocrTextResult.qrs.map((qr, idx) => (
                              <div key={idx} className="flex items-center justify-between bg-white dark:bg-slate-800 p-3 rounded-lg border border-slate-200 dark:border-slate-700">
                                <span className="text-sm font-mono text-slate-600 dark:text-slate-400 break-all">{qr}</span>
                                <button
                                  onClick={() => navigator.clipboard.writeText(qr)}
                                  className="btn btn-secondary text-xs px-3 py-1"
                                >
                                  Copy
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Downloads */}
                        <div className="flex flex-col gap-3 mt-2">
                          <button
                            type="button"
                            onClick={() => downloadTextBlob(ocrTextResult.text, 'text/plain', 'PDFQuill_extracted_text.txt')}
                            className="w-full btn bg-violet-600 text-white hover:bg-violet-700 px-6 py-3 text-sm shadow-lg shadow-violet-600/20 flex items-center justify-center gap-2"
                          >
                            <Download size={18} /> Download as .txt
                          </button>

                          {ocrTextResult.csv && (
                            <button
                              type="button"
                              onClick={() => downloadTextBlob(ocrTextResult.csv, 'text/csv', 'PDFQuill_extracted_tables.csv')}
                              className="w-full btn bg-emerald-600 text-white hover:bg-emerald-700 px-6 py-3 text-sm shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2"
                            >
                              <Download size={18} /> Download Tables as .csv
                            </button>
                          )}
                        </div>
                      </motion.div>
                    )}

                    {/* Markdown Conversion Result */}
                    {markdownResult && activeTool === 'pdf-to-markdown' && (
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -20 }}
                        className="flex flex-col gap-4 rounded-2xl border border-cyan-100 dark:border-cyan-900/30 bg-cyan-50 dark:bg-cyan-900/10 p-6 shadow-xl shadow-cyan-500/10"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-cyan-100 dark:bg-cyan-900/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
                              <FileCode2 size={20} />
                            </div>
                            <div>
                              <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white">Markdown Ready</h3>
                              <p className="text-xs font-medium text-cyan-500">
                                {markdownResult.text.length.toLocaleString()} characters
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(markdownResult.text);
                            }}
                            className="btn btn-secondary flex items-center gap-2 text-sm"
                            title="Copy to clipboard"
                          >
                            <Copy size={16} /> Copy
                          </button>
                        </div>

                        {/* Markdown preview */}
                        <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
                          <pre className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-mono leading-relaxed">
                            {markdownResult.text}
                          </pre>
                        </div>

                        {/* Download */}
                        <div className="flex flex-col gap-3 mt-2">
                          <button
                            type="button"
                            onClick={() => downloadTextBlob(markdownResult.text, 'text/markdown', 'PDFQuill_converted.md')}
                            className="w-full btn bg-cyan-600 text-white hover:bg-cyan-700 px-6 py-3 text-sm shadow-lg shadow-cyan-600/20 flex items-center justify-center gap-2"
                          >
                            <Download size={18} /> Download as .md
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </aside>
              </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer (Hidden in full-screen PDF Editor) */}
      {!(activeTool === 'edit-pdf' && files.length > 0) && (
        <footer className="w-full py-12 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-950 mt-auto">
          <div className="flex flex-col md:flex-row justify-between items-center gap-8 px-6 max-w-7xl mx-auto">
            <div className="flex flex-col items-center md:items-start gap-2">
              <div className="flex items-center gap-2 select-none cursor-pointer group" onClick={goHome}>
                <div className="w-7 h-7 bg-primary rounded-lg flex items-center justify-center opacity-80 group-hover:opacity-100 transition-opacity">
                  <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="w-5 h-5" />
                </div>
                <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                  <span className="dark:text-white">PDF</span><span className="text-primary">Quill</span>
                </span>
              </div>
              <p className="text-xs font-medium text-slate-500">© {new Date().getFullYear()} PDFQuill Toolkit. Built for security & speed.</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
              <button onClick={() => navigate('/download')} className="text-xs font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest flex items-center gap-1">
                <Download size={13} /> Download App
              </button>
              <button onClick={() => navigate('/privacy')} className="text-xs font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest">Privacy</button>
              <button onClick={() => navigate('/terms')} className="text-xs font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest">Terms</button>
              <a className="text-xs font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest" href="https://github.com/Himal-Joshi/PDFQuill" target="_blank" rel="noopener noreferrer">Github</a>
              <a className="text-xs font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest" href="https://github.com/Himal-Joshi/PDFQuill" target="_blank" rel="noopener noreferrer">Contact</a>

              <a
                href="https://buymemomo.com/Himal_Joshi"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 bg-white rounded-lg px-2.5 py-1.5 shadow-sm hover:shadow hover:-translate-y-0.5 transition-all"
              >
                <img src="https://buymemomo.com/logo.png" alt="" className="h-6 object-contain" />
                <span className="flex items-baseline">
                  <span className="font-bold text-black text-sm tracking-tight leading-none">BuyMe</span>
                  <span className="font-bold text-[#f45d48] text-[15px] leading-none tracking-tight ml-[1px]" style={{ fontFamily: '"Brush Script MT", "Lucida Handwriting", cursive' }}>Momo</span>
                </span>
              </a>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

type ToolOptionsProps = {
  activeTool: Tool | null;
  files: File[];
  user: { email: string; token: string } | null;
  setError: (msg: string) => void;
  compressLevel: 'low' | 'medium' | 'high';
  setCompressLevel: (value: 'low' | 'medium' | 'high') => void;
  allowRasterizeTextPages: boolean;
  setAllowRasterizeTextPages: (value: boolean) => void;
  targetSizeEnabled: boolean;
  setTargetSizeEnabled: (value: boolean) => void;
  targetKb: number;
  setTargetKb: (value: number) => void;
  compressImageFormat: 'jpeg' | 'webp';
  setCompressImageFormat: (value: 'jpeg' | 'webp') => void;
  resizeWidth: string;
  resizeHeight: string;
  onResizeWidthChange: (value: string) => void;
  onResizeHeightChange: (value: string) => void;
  resizeUnit: PhysicalUnit | '%';
  onResizeUnitChange: (value: PhysicalUnit | '%') => void;
  resizeDpi: number;
  setResizeDpi: (value: number) => void;
  resizeLockAspect: boolean;
  onToggleResizeLockAspect: () => void;
  onApplyResizePreset: (width: number, height: number) => void;
  resizeFormat: ImageOutputFormat | 'original';
  setResizeFormat: (value: ImageOutputFormat | 'original') => void;
  resizeSourceDims: { width: number; height: number } | null;
  splitMode: 'all' | 'range' | 'color';
  setSplitMode: (value: 'all' | 'range' | 'color') => void;
  pageRange: string;
  setPageRange: (value: string) => void;
  rotation: number;
  setRotation: (value: number) => void;
  rotationMode: 'all' | 'specific';
  setRotationMode: (value: 'all' | 'specific') => void;
  rotationPages: string;
  setRotationPages: (value: string) => void;
  watermarkMode: 'text' | 'image';
  setWatermarkMode: (value: 'text' | 'image') => void;
  watermarkText: string;
  setWatermarkText: (value: string) => void;
  setWatermarkImage: (value: File | null) => void;
  organizeAction: 'reorder' | 'delete';
  setOrganizeAction: (value: 'reorder' | 'delete') => void;
  imageQuality: number;
  setImageQuality: (value: number) => void;
  imageScale: number;
  setImageScale: (value: number) => void;
  ocrLanguage: string;
  setOcrLanguage: (value: string) => void;
  ocrAutoRotate: boolean;
  setOcrAutoRotate: (value: boolean) => void;
  ocrDetectQr: boolean;
  setOcrDetectQr: (value: boolean) => void;
  ocrExtractTables: boolean;
  setOcrExtractTables: (value: boolean) => void;
  htmlContent: string;
  setHtmlContent: (value: string) => void;
  pdfPassword: string;
  setPdfPassword: (value: string) => void;
};

function ToolOptions({
  activeTool,
  files,
  compressLevel,
  setCompressLevel,
  allowRasterizeTextPages,
  setAllowRasterizeTextPages,
  targetSizeEnabled,
  setTargetSizeEnabled,
  targetKb,
  setTargetKb,
  compressImageFormat,
  setCompressImageFormat,
  resizeWidth,
  resizeHeight,
  onResizeWidthChange,
  onResizeHeightChange,
  resizeUnit,
  onResizeUnitChange,
  resizeDpi,
  setResizeDpi,
  resizeLockAspect,
  onToggleResizeLockAspect,
  onApplyResizePreset,
  resizeFormat,
  setResizeFormat,
  resizeSourceDims,
  splitMode,
  setSplitMode,
  pageRange,
  setPageRange,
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
  user,
  setError,
}: ToolOptionsProps) {
  if (activeTool === 'compress') {
    const totalSize = files.reduce((acc, file) => acc + file.size, 0);
    const sizeInMB = (totalSize / 1024 / 1024).toFixed(2);

    return (
      <div className="grid gap-6">
        <TargetSizeControl
          enabled={targetSizeEnabled}
          onToggleEnabled={setTargetSizeEnabled}
          targetKb={targetKb}
          onChangeTargetKb={setTargetKb}
          presetLabel="Compression Level"
        />

        {!targetSizeEnabled ? (
          <Field label="Compression Level">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[
                { id: 'low', label: 'Low', reduction: 'Lossless first; high-quality JPEG for scans' },
                { id: 'medium', label: 'Medium', reduction: 'Lossless first; balanced JPEG for scans' },
                { id: 'high', label: 'High', reduction: 'Lossless first; compact JPEG for scans' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setCompressLevel(option.id as 'low' | 'medium' | 'high')}
                  className={cn(
                    'rounded-xl border-2 py-4 px-2 flex flex-col items-center justify-center transition-[border-color,background-color] duration-200 text-center',
                    compressLevel === option.id
                      ? 'border-primary bg-primary/5 text-primary shadow-inner'
                      : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-primary/30'
                  )}
                >
                  <span className="text-sm font-bold">{option.label}</span>
                  <span className="text-[11px] font-medium opacity-75 mt-1 leading-snug">{option.reduction}</span>
                </button>
              ))}
            </div>
          </Field>
        ) : (
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tries lossless structural optimization first. If still over your target size, compresses image-only scanned pages (or text pages if you allow it below) and never returns a file larger than the input.
          </p>
        )}

        <label className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 p-3 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={allowRasterizeTextPages}
            onChange={(e) => setAllowRasterizeTextPages(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-amber-400 text-primary focus:ring-primary"
          />
          <span className="text-slate-700 dark:text-slate-300 leading-relaxed">
            <strong className="font-semibold text-slate-900 dark:text-white">Allow rasterizing text pages</strong>
            {' '}— Converts pages with selectable text into JPEG images for maximum size reduction. This removes selectable text and links. Leave off to keep text intact (image-only scans are still compressed automatically).
          </span>
        </label>

        {files.length > 0 && (
          <div className="text-sm text-center font-medium text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 py-3 rounded-xl border border-slate-100 dark:border-slate-800">
            Original PDF Size: <span className="font-bold text-slate-900 dark:text-white">{sizeInMB} MB</span>
          </div>
        )}
      </div>
    );
  }

  if (activeTool === 'split') {
    return (
      <div className="grid gap-6">
        <Field label="Split mode">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { id: 'all', label: 'Every page' },
              { id: 'range', label: 'Specific range' },
              { id: 'color', label: 'Color vs B&W', requiresUser: true },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  if (option.requiresUser && !user) {
                    setError('The Color/Grayscale split feature requires an account. Please sign in with Google.');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                    return;
                  }
                  setSplitMode(option.id as 'all' | 'range' | 'color');
                }}
                className={cn(
                  'rounded-xl border-2 py-4 px-2 text-sm font-bold transition-all duration-200 text-center relative',
                  splitMode === option.id
                    ? 'border-primary bg-primary/5 text-primary shadow-inner'
                    : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-primary/30'
                )}
              >
                {option.label}
                {option.requiresUser && !user && <Lock size={14} className="absolute top-2 right-2 text-slate-400" />}
              </button>
            ))}
          </div>
        </Field>
        {splitMode === 'range' && (
          <Field label="Pages to Extract">
            <input
              value={pageRange}
              onChange={(event) => setPageRange(event.target.value)}
              className="input-control"
              placeholder="e.g. 1-3, 5, 8-10"
            />
          </Field>
        )}
      </div>
    );
  }

  if (activeTool === 'rotate') {
    return (
      <div className="grid gap-6">
        <Field label="Rotation Mode">
          <select
            value={rotationMode}
            onChange={(event) => setRotationMode(event.target.value as 'all' | 'specific')}
            className="input-control"
          >
            <option value="all">Every page</option>
            <option value="specific">Specific pages</option>
          </select>
        </Field>
        {rotationMode === 'specific' && (
          <Field label="Pages to Rotate">
            <input
              value={rotationPages}
              onChange={(event) => setRotationPages(event.target.value)}
              className="input-control"
              placeholder="e.g. 1-3, 5, 8-10"
            />
          </Field>
        )}
        <Field label="Rotation Angle">
          <div className="grid grid-cols-3 gap-4">
            {[90, 180, 270].map((angle) => (
              <button
                key={angle}
                type="button"
                onClick={() => setRotation(angle)}
                className={cn(
                  'rounded-xl border-2 py-4 text-sm font-bold transition-all duration-200',
                  rotation === angle
                    ? 'border-primary bg-primary/5 text-primary shadow-inner'
                    : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-primary/30'
                )}
              >
                {angle}°
              </button>
            ))}
          </div>
        </Field>
      </div>
    );
  }

  if (activeTool === 'watermark') {
    return (
      <div className="grid gap-8">
        <Field label="Watermark type">
          <div className="grid grid-cols-2 gap-4">
            {(['text', 'image'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setWatermarkMode(mode)}
                className={cn(
                  'rounded-xl border-2 py-4 text-sm font-bold capitalize transition-all duration-200',
                  watermarkMode === mode
                    ? 'border-primary bg-primary/5 text-primary shadow-inner'
                    : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:border-primary/30'
                )}
              >
                {mode}
              </button>
            ))}
          </div>
        </Field>
        {watermarkMode === 'text' ? (
          <Field label="Watermark text">
            <input
              value={watermarkText}
              onChange={(event) => setWatermarkText(event.target.value)}
              className="input-control"
              placeholder="Enter watermark text..."
            />
          </Field>
        ) : (
          <Field label="Watermark image">
            <input
              type="file"
              accept=".png,.jpg,.jpeg"
              onChange={(event) => setWatermarkImage(event.target.files?.[0] ?? null)}
              className="input-control file:mr-4 file:py-1 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-primary/10 file:text-primary hover:file:bg-primary/20"
            />
          </Field>
        )}
      </div>
    );
  }

  if (activeTool === 'organize') {
    return (
      <div className="grid gap-6 sm:grid-cols-2">
        <Field label="Action">
          <select
            value={organizeAction}
            onChange={(event) => setOrganizeAction(event.target.value as 'reorder' | 'delete')}
            className="input-control"
          >
            <option value="reorder">Reorder pages</option>
            <option value="delete">Delete pages</option>
          </select>
        </Field>
        <Field label="Page Sequence">
          <input
            value={pageRange}
            onChange={(event) => setPageRange(event.target.value)}
            className="input-control"
            placeholder={organizeAction === 'reorder' ? 'e.g. 3,1,2' : 'e.g. 2,4'}
          />
        </Field>
      </div>
    );
  }

  if (activeTool === 'convert') {
    return <p className="text-sm font-medium text-slate-500 dark:text-slate-400">All selected images will be merged into a single professional PDF document in the specified order.</p>;
  }



  if (activeTool === 'pdf-to-image') {
    return <p className="text-sm font-medium text-slate-500 dark:text-slate-400">Each page will be rendered as a high-resolution PNG image. Multi-page PDFs are delivered as a ZIP archive.</p>;
  }

  if (activeTool === 'compress-image') {
    return (
      <div className="grid gap-6">
        <TargetSizeControl
          enabled={targetSizeEnabled}
          onToggleEnabled={setTargetSizeEnabled}
          targetKb={targetKb}
          onChangeTargetKb={setTargetKb}
          presetLabel="Quality & Scale"
        />

        {!targetSizeEnabled ? (
          <>
            <Field label={`Image Quality (${Math.round(imageQuality * 100)}%)`}>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={imageQuality}
                onChange={(e) => setImageQuality(Number(e.target.value))}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-xs font-medium text-slate-400">
                <span>Low</span>
                <span>High</span>
              </div>
            </Field>
            <Field label={`Resize Scale (${Math.round(imageScale * 100)}%)`}>
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={imageScale}
                onChange={(e) => setImageScale(Number(e.target.value))}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-xs font-medium text-slate-400">
                <span>Small</span>
                <span>Original</span>
              </div>
            </Field>
          </>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2">
              <span className="block text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
                Output Format
              </span>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { value: 'jpeg', label: 'JPG' },
                  { value: 'webp', label: 'WebP' },
                ] as const).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={compressImageFormat === option.value}
                    onClick={() => setCompressImageFormat(option.value)}
                    className={cn(
                      'rounded-xl border py-2 text-xs font-bold transition-all',
                      compressImageFormat === option.value
                        ? 'border-primary bg-primary text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Each image is binary-searched locally to fit under your target size. Multiple files are bundled into a ZIP.
            </p>
          </div>
        )}
      </div>
    );
  }

  if (activeTool === 'resize-image') {
    const parsedW = resizeWidth.trim() === '' ? null : Number(resizeWidth);
    const parsedH = resizeHeight.trim() === '' ? null : Number(resizeHeight);
    const estimatedDims = resizeSourceDims
      ? computeResizeDimensions(
          resizeSourceDims.width,
          resizeSourceDims.height,
          parsedW !== null && Number.isFinite(parsedW) && parsedW > 0 ? parsedW : null,
          parsedH !== null && Number.isFinite(parsedH) && parsedH > 0 ? parsedH : null,
          resizeUnit,
          resizeDpi,
          resizeLockAspect,
        )
      : null;

    return (
      <div className="grid gap-5">
        {resizeSourceDims && (
          <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/60">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {files.length > 1 ? 'First image source' : 'Original size'}
            </span>
            <span className="font-bold tabular-nums text-slate-900 dark:text-white">
              {resizeSourceDims.width} × {resizeSourceDims.height} px
            </span>
          </div>
        )}

        <div className="space-y-2">
          <span className="block text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
            Quick Presets
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {RESIZE_QUICK_PRESETS.map((preset) => {
              const isActive =
                resizeUnit === 'px' &&
                Number(resizeWidth) === preset.width &&
                Number(resizeHeight) === preset.height;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onApplyResizePreset(preset.width, preset.height)}
                  className={cn(
                    'flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-all',
                    isActive
                      ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
                  )}
                >
                  <span className="text-xs font-bold tabular-nums">{preset.label} px</span>
                  <span className="text-[11px] font-medium opacity-75">{preset.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
            Unit
          </span>
          <div
            role="group"
            aria-label="Dimension unit"
            className="grid grid-cols-5 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/80"
          >
            {RESIZE_UNITS.map((unit) => (
              <button
                key={unit}
                type="button"
                aria-pressed={resizeUnit === unit}
                onClick={() => onResizeUnitChange(unit)}
                className={cn(
                  'rounded-lg py-1.5 text-xs font-bold transition-all',
                  resizeUnit === unit
                    ? 'bg-white text-primary shadow-sm dark:bg-slate-950 dark:text-primary'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white',
                )}
              >
                {unit}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
              Dimensions ({resizeUnit})
            </span>
            <button
              type="button"
              aria-pressed={resizeLockAspect}
              onClick={onToggleResizeLockAspect}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-all',
                resizeLockAspect
                  ? 'border-primary bg-primary/10 text-primary dark:bg-primary/15'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300',
              )}
            >
              {resizeLockAspect ? (
                <Link2 size={13} aria-hidden="true" />
              ) : (
                <Unlink2 size={13} aria-hidden="true" />
              )}
              <span>{resizeLockAspect ? 'Aspect Locked' : 'Free Aspect'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Width ({resizeUnit})
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={resizeUnit === 'px' ? 1 : 0.01}
                step={resizeUnit === 'px' || resizeUnit === '%' ? '1' : '0.1'}
                value={resizeWidth}
                onChange={(e) => onResizeWidthChange(e.target.value)}
                placeholder={resizeLockAspect && resizeHeight ? 'Auto' : 'Original'}
                className="input-control font-semibold tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Height ({resizeUnit})
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={resizeUnit === 'px' ? 1 : 0.01}
                step={resizeUnit === 'px' || resizeUnit === '%' ? '1' : '0.1'}
                value={resizeHeight}
                onChange={(e) => onResizeHeightChange(e.target.value)}
                placeholder={resizeLockAspect && resizeWidth ? 'Auto' : 'Original'}
                className="input-control font-semibold tabular-nums"
              />
            </label>
          </div>

          {estimatedDims && (
            <p className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
              Output pixels{files.length > 1 ? ' (first image)' : ''}:{' '}
              <span className="text-slate-800 dark:text-slate-200">
                {estimatedDims.width} × {estimatedDims.height} px
              </span>{' '}
              · {resizeDpi} DPI
            </p>
          )}
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
            DPI Metadata
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {RESIZE_DPI_OPTIONS.map((candidate) => (
              <button
                key={candidate}
                type="button"
                aria-pressed={resizeDpi === candidate}
                onClick={() => setResizeDpi(candidate)}
                className={cn(
                  'rounded-xl border py-2 text-xs font-bold tabular-nums transition-all',
                  resizeDpi === candidate
                    ? 'border-primary bg-primary text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
                )}
              >
                {candidate} DPI
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
            Output Format
          </span>
          <div className="grid grid-cols-4 gap-1.5">
            {RESIZE_FORMAT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={resizeFormat === option.value}
                onClick={() => setResizeFormat(option.value)}
                className={cn(
                  'rounded-xl border py-2 text-xs font-bold transition-all',
                  resizeFormat === option.value
                    ? 'border-primary bg-primary text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <TargetSizeControl
            enabled={targetSizeEnabled}
            onToggleEnabled={setTargetSizeEnabled}
            targetKb={targetKb}
            onChangeTargetKb={setTargetKb}
            presetLabel="Exact Dimensions"
          />
          {targetSizeEnabled && resizeFormat === 'png' && (
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Tip: Choose JPG or WebP to hit small KB targets without shrinking pixel dimensions.
            </p>
          )}
        </div>
      </div>
    );
  }

  if (activeTool === 'remove-bg') {
    return (
      <div className="grid gap-4">
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
          AI-powered background removal runs entirely on your device. Your images are never uploaded to any server.
        </p>
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
          <Lock size={14} className="text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">100% Private — Processed Locally</span>
        </div>
        <div className="text-xs text-slate-400 dark:text-slate-500">
          <p className="mb-1">⚡ First run downloads a ~40 MB AI model (cached automatically).</p>
          <p>🎯 Best results with clear subjects and distinct backgrounds.</p>
        </div>
      </div>
    );
  }

  if (activeTool === 'ocr' || activeTool === 'ocr-extract') {
    return (
      <div className="grid gap-6">
        <Field label="OCR Language">
          <select
            value={ocrLanguage}
            onChange={(e) => setOcrLanguage(e.target.value)}
            className="input-control"
          >
            {OCR_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex items-start gap-3 cursor-pointer group">
            <div className="relative flex items-start">
              <input
                type="checkbox"
                checked={ocrAutoRotate}
                onChange={(e) => setOcrAutoRotate(e.target.checked)}
                className="peer sr-only"
              />
              <div className="w-5 h-5 border-2 border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 peer-checked:bg-primary peer-checked:border-primary transition-colors flex items-center justify-center">
                <CheckCircle size={14} className="text-white opacity-0 peer-checked:opacity-100 transition-opacity" strokeWidth={3} />
              </div>
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold text-slate-700 dark:text-slate-300 group-hover:text-primary transition-colors">Auto-Rotate Pages</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Fixes upside-down scans</span>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer group">
            <div className="relative flex items-start">
              <input
                type="checkbox"
                checked={ocrDetectQr}
                onChange={(e) => setOcrDetectQr(e.target.checked)}
                className="peer sr-only"
              />
              <div className="w-5 h-5 border-2 border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 peer-checked:bg-primary peer-checked:border-primary transition-colors flex items-center justify-center">
                <CheckCircle size={14} className="text-white opacity-0 peer-checked:opacity-100 transition-opacity" strokeWidth={3} />
              </div>
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold text-slate-700 dark:text-slate-300 group-hover:text-primary transition-colors">Detect QR Codes</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Extract links from documents</span>
            </div>
          </label>

          {activeTool === 'ocr-extract' && (
            <label className="flex items-start gap-3 cursor-pointer group col-span-full sm:col-span-1">
              <div className="relative flex items-start">
                <input
                  type="checkbox"
                  checked={ocrExtractTables}
                  onChange={(e) => setOcrExtractTables(e.target.checked)}
                  className="peer sr-only"
                />
                <div className="w-5 h-5 border-2 border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-900 peer-checked:bg-primary peer-checked:border-primary transition-colors flex items-center justify-center">
                  <CheckCircle size={14} className="text-white opacity-0 peer-checked:opacity-100 transition-opacity" strokeWidth={3} />
                </div>
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-bold text-slate-700 dark:text-slate-300 group-hover:text-primary transition-colors">Extract Tables (CSV)</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Groups data into rows/columns</span>
              </div>
            </label>
          )}
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 p-4">
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400 leading-relaxed">
            {activeTool === 'ocr'
              ? '🔍 Scans each page for text and creates an invisible searchable layer. The visual appearance of your PDF remains unchanged.'
              : '📝 Extracts all recognized text with per-page confidence scores. Great for copying text from scanned documents.'}
          </p>
          <p className="text-xs font-medium text-slate-400 dark:text-slate-500 mt-2">
            🔒 100% private — all processing happens in your browser.
          </p>
        </div>
      </div>
    );
  }

  if (activeTool === 'html-to-pdf') {
    return (
      <div className="grid gap-6">
        <Field label="HTML Content">
          <textarea
            value={htmlContent}
            onChange={(e) => setHtmlContent(e.target.value)}
            placeholder="Type or paste your HTML here... OR upload an .html file above."
            className="input-control font-mono text-sm min-h-[200px]"
          />
        </Field>
      </div>
    );
  }

  if (activeTool === 'protect-pdf' || activeTool === 'unlock-pdf') {
    return (
      <div className="grid gap-6">
        <Field label="PDF Password">
          <input
            type="password"
            value={pdfPassword}
            onChange={(e) => setPdfPassword(e.target.value)}
            placeholder={activeTool === 'protect-pdf' ? 'Enter a strong password to lock...' : 'Enter the password to unlock...'}
            className="input-control"
          />
        </Field>
      </div>
    );
  }

  if (activeTool === 'svg-to-png') {
    return (
      <div className="grid gap-6">
        <Field label={`Resolution Scale (${imageScale.toFixed(1)}x)`}>
          <input
            type="range"
            min="0.5"
            max="5"
            step="0.5"
            value={imageScale}
            onChange={(e) => setImageScale(Number(e.target.value))}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs font-medium text-slate-400">
            <span>0.5x (Compact)</span>
            <span>1.0x (Original)</span>
            <span>5.0x (High-Res)</span>
          </div>
        </Field>
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
          Render vector SVG drawings into high-resolution PNG images. SVGs are scaled losslessly before exporting.
        </p>
      </div>
    );
  }

  if (activeTool === 'jpg-to-png') {
    return (
      <div className="grid gap-6">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 p-4">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
            ✨ Converts JPG/JPEG images into uncompressed, lossless PNG graphics.
          </p>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-2">
            No quality loss. Single files download directly; multiple files are bundled in a ZIP.
          </p>
        </div>
      </div>
    );
  }

  if (activeTool === 'png-to-jpg') {
    return (
      <div className="grid gap-6">
        <Field label={`JPEG Quality (${Math.round(imageQuality * 100)}%)`}>
          <input
            type="range"
            min="0.5"
            max="1"
            step="0.05"
            value={imageQuality}
            onChange={(e) => setImageQuality(Number(e.target.value))}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs font-medium text-slate-400">
            <span>50% (Smaller size)</span>
            <span>90% (Recommended)</span>
            <span>100% (Best quality)</span>
          </div>
        </Field>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 p-4">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
            🎨 Transparent areas in PNG images are automatically composited over a clean white background.
          </p>
        </div>
      </div>
    );
  }

  if (activeTool === 'image-to-webp') {
    return (
      <div className="grid gap-6">
        <Field label={`WebP Quality (${Math.round(imageQuality * 100)}%)`}>
          <input
            type="range"
            min="0.5"
            max="1"
            step="0.05"
            value={imageQuality}
            onChange={(e) => setImageQuality(Number(e.target.value))}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs font-medium text-slate-400">
            <span>50% (High compression)</span>
            <span>85% (Balanced)</span>
            <span>100% (Lossless)</span>
          </div>
        </Field>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 p-4">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
            🚀 WebP provides up to 30% smaller file sizes than JPEG with identical visual quality.
          </p>
        </div>
      </div>
    );
  }

  if (activeTool === 'webp-to-jpg') {
    return (
      <div className="grid gap-6">
        <Field label={`JPEG Quality (${Math.round(imageQuality * 100)}%)`}>
          <input
            type="range"
            min="0.5"
            max="1"
            step="0.05"
            value={imageQuality}
            onChange={(e) => setImageQuality(Number(e.target.value))}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs font-medium text-slate-400">
            <span>50% (Smaller size)</span>
            <span>90% (Recommended)</span>
            <span>100% (Best quality)</span>
          </div>
        </Field>
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700 p-4">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
            🖼️ Converts modern WebP images to widely supported JPG format. Transparent pixels are rendered on a white background.
          </p>
        </div>
      </div>
    );
  }

  if (activeTool === null) return null;

  return <p className="text-sm font-medium text-slate-500 dark:text-slate-400">No additional configuration required for this operation.</p>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-3">
      <span className="text-xs font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function PricingView({ user }: { user: { email: string; token: string } | null }) {
  const plans = [
    { name: 'Basic', price: 'Free', features: ['All PDF tools', 'Unlimited files', '100% Secure', 'Ad-free'] },
    { name: 'Pro', price: '$9/mo', features: ['Everything in Basic', 'API Access', 'Priority Support', 'Custom Branding'] },
    { name: 'Enterprise', price: 'Custom', features: ['Everything in Pro', 'SSO & SAML', 'Dedicated Infrastructure', 'SLA Guarantees'] },
  ];

  return (
    <div>
      <div className="text-center mb-12">
        <h2 className="text-4xl font-display font-extrabold text-slate-900 dark:text-white mb-4">Simple, transparent pricing.</h2>
        <div className="inline-block bg-primary/10 text-primary px-4 py-2 rounded-full font-bold text-sm mb-8">
          Note: The Beta version is completely free!
        </div>

        <div className="flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm text-center max-w-2xl mx-auto">
          <p className="text-slate-600 dark:text-slate-300 mb-4 text-sm font-medium">PDFQuill is developed and maintained entirely for free. If it helps you out, consider supporting!</p>
          <a
            href="https://buymemomo.com/Himal_Joshi"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 bg-white p-2 px-5 rounded-xl shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all duration-200"
          >
            <img src="https://buymemomo.com/logo.png" alt="" className="h-10 object-contain" />
            <span className="flex items-baseline">
              <span className="font-bold text-black text-2xl tracking-tighter leading-none">BuyMe</span>
              <span className="font-bold text-[#f45d48] text-[28px] leading-none tracking-tight ml-[2px]" style={{ fontFamily: '"Brush Script MT", "Lucida Handwriting", cursive' }}>Momo</span>
            </span>
          </a>
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-8">
        {plans.map((plan) => (
          <div key={plan.name} className="card p-8 flex flex-col">
            <h3 className="text-xl font-bold mb-2 text-slate-900 dark:text-white">{plan.name}</h3>
            <div className="text-3xl font-extrabold text-primary mb-6">{plan.price}</div>
            <ul className="space-y-4 mb-8 flex-1">
              {plan.features.map((f) => (
                <li key={f} className="text-sm text-slate-600 dark:text-slate-400 flex items-center gap-2">
                  <CheckCircle size={16} className="text-emerald-500" /> {f}
                </li>
              ))}
            </ul>
            <button
              onClick={() => {
                if (!user) {
                  navigate('/login');
                } else if (plan.price !== 'Free') {
                  alert('Payments are disabled in the Beta version. Enjoy PDFQuill for free!');
                }
              }}
              className={cn("btn w-full py-3", plan.name === 'Pro' ? "btn-primary" : "btn-secondary")}
            >
              {user ? `Purchase ${plan.name}` : 'Login to Purchase'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function SolutionsView() {
  const solutions = [
    { title: 'For Developers', desc: 'Integrate PDF processing into your apps with our robust and fast API.' },
    { title: 'For Businesses', desc: 'Automate your document workflows and improve team productivity.' },
    { title: 'For Education', desc: 'Secure and easy-to-use tools for students and faculty members.' },
  ];

  return (
    <div>
      <h2 className="text-4xl font-display font-extrabold mb-12 text-slate-900 dark:text-white">Solutions for every workflow.</h2>
      <div className="grid gap-8">
        {solutions.map((s) => (
          <div key={s.title} className="card p-8">
            <h3 className="text-2xl font-bold mb-4 text-slate-900 dark:text-white">{s.title}</h3>
            <p className="text-lg text-slate-600 dark:text-slate-400">{s.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function DownloadView() {
  const [detectedOs] = useState<'windows' | 'mac' | 'linux'>(() => {
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent.toLowerCase();
      if (ua.includes('mac') || ua.includes('darwin')) {
        return 'mac';
      }
      if (ua.includes('linux')) {
        return 'linux';
      }
    }
    return 'windows';
  });

  const handleDirectDownload = (url: string) => {
    // Initiate direct download via hidden iframe without navigating the page or redirecting
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.src = url;
    document.body.appendChild(iframe);
    setTimeout(() => {
      try {
        document.body.removeChild(iframe);
      } catch {
        // ignore
      }
    }, 15000);
  };

  const platforms = [
    {
      id: 'windows',
      name: 'Windows',
      tagline: 'Windows 10 / 11 (64-bit)',
      badge: detectedOs === 'windows' ? 'Your Operating System' : null,
      icon: (
        <svg className="w-10 h-10 fill-current text-sky-500" viewBox="0 0 24 24">
          <path d="M0 3.449L9.75 2.1v9.451H0m10.949-9.602L24 0v11.4H10.949M0 12.6h9.75v9.451L0 20.699M10.949 12.6H24V24l-12.951-1.951"/>
        </svg>
      ),
      description: 'Native Windows desktop build with hardware-accelerated rendering and background workers.',
      downloads: [
        {
          label: 'Download Setup (.exe)',
          sublabel: 'Recommended for Windows 10 & 11',
          url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_x64-setup.exe',
          primary: true,
          badge: 'Recommended'
        },
        {
          label: 'Download Package (.msi)',
          sublabel: 'Windows Installer for enterprise / IT',
          url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_x64_en-US.msi',
          primary: false,
          badge: 'Enterprise'
        }
      ]
    },
    {
      id: 'mac',
      name: 'macOS',
      tagline: 'macOS 11.0 (Big Sur) or higher',
      badge: detectedOs === 'mac' ? 'Your Operating System' : null,
      icon: (
        <svg className="w-10 h-10 fill-current text-slate-900 dark:text-white" viewBox="0 0 24 24">
          <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.62-.75 1.04-1.8 1.01-2.87-.96.04-2.13.64-2.82 1.44-.55.63-.99 1.67-.92 2.69 1.08.08 2.12-.55 2.73-1.26z"/>
        </svg>
      ),
      description: 'Universal binary optimized for Apple Silicon (M1/M2/M3/M4) and Intel Macs.',
      downloads: [
        {
          label: 'Apple Silicon (.dmg)',
          sublabel: 'Optimized for M1, M2, M3, M4 Macs',
          url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_universal.dmg',
          primary: true,
          badge: 'M1/M2/M3/M4'
        },
        {
          label: 'Intel Mac (.dmg)',
          sublabel: 'For Intel-based Mac computers',
          url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_x64.dmg',
          primary: false,
          badge: 'Intel x64'
        }
      ]
    },
    {
      id: 'linux',
      name: 'Linux',
      tagline: 'Universal (Ubuntu, Debian, Fedora, Arch)',
      badge: detectedOs === 'linux' ? 'Your Operating System' : null,
      icon: (
        <svg className="w-10 h-10 fill-current text-amber-500" viewBox="0 0 24 24">
          <path d="M12.001 0C5.373 0 0 5.373 0 12c0 5.302 3.438 9.8 8.207 11.387.6.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.509 11.509 0 0112 5.803c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576C20.566 21.797 24 12c0-6.627-5.373-12-12-12z"/>
        </svg>
      ),
      description: 'Portable universal standalone AppImage and native Debian/Ubuntu packages.',
      downloads: [
        {
          label: 'AppImage (.AppImage)',
          sublabel: 'Universal single-file binary, runs on any distro',
          url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_amd64.AppImage',
          primary: true,
          badge: 'Universal'
        },
        {
          label: 'Debian / Ubuntu (.deb)',
          sublabel: 'Native package for Debian, Ubuntu, Mint',
          url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_amd64.deb',
          primary: false,
          badge: 'Debian/Ubuntu'
        }
      ]
    }
  ];

  const features = [
    {
      icon: <HardDrive className="w-6 h-6 text-primary" />,
      title: '100% Offline Capability',
      desc: 'All core PDF utilities, compression, encryption, signatures, and OCR execute locally on your machine without an internet connection.'
    },
    {
      icon: <ShieldCheck className="w-6 h-6 text-emerald-500" />,
      title: 'Maximum Privacy & Security',
      desc: 'Zero data leaves your device. Documents never traverse external servers or cloud endpoints, keeping your files confidential.'
    },
    {
      icon: <Zap className="w-6 h-6 text-amber-500" />,
      title: 'No File Size Limits',
      desc: 'Forget 50MB web limits. Process multi-gigabyte files and hundreds of pages smoothly with native Rust and system memory.'
    },
    {
      icon: <Monitor className="w-6 h-6 text-indigo-500" />,
      title: 'Native OS Integration',
      desc: 'Built with Tauri v2 for microscopic memory footprint (<50MB RAM), native file dialogs, and instant startup speed.'
    }
  ];

  return (
    <div className="py-4">
      {/* Header */}
      <div className="text-center max-w-3xl mx-auto mb-16">
        <div className="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-1.5 rounded-full font-bold text-xs uppercase tracking-wider mb-6">
          <Monitor size={14} />
          Cross-Platform Desktop Application
        </div>
        <h2 className="text-4xl md:text-5xl font-display font-extrabold text-slate-900 dark:text-white mb-6 tracking-tight">
          Download PDFQuill for Desktop
        </h2>
        <p className="text-lg text-slate-600 dark:text-slate-400 leading-relaxed mb-8">
          The full power of PDFQuill as a native, lightning-fast desktop application.
          Run completely offline with zero upload limits on Windows, macOS, and Linux.
        </p>

        {/* Quick Direct Download for Detected OS */}
        {(() => {
          const currentPlatform = platforms.find(p => p.id === detectedOs) || platforms[0];
          const primaryDownload = currentPlatform.downloads[0];
          return (
            <div className="flex flex-col items-center justify-center gap-2">
              <a
                href={primaryDownload.url}
                download
                onClick={(e) => {
                  e.preventDefault();
                  handleDirectDownload(primaryDownload.url);
                }}
                className="btn btn-primary px-8 py-4 text-base flex items-center justify-center gap-3 shadow-xl shadow-primary/25 hover:shadow-primary/40 transition-all font-bold"
              >
                <Download size={20} />
                <span>Direct Download for {currentPlatform.name} ({primaryDownload.badge})</span>
              </a>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Detected <strong>{currentPlatform.name}</strong> • v0.1.0 • Standalone Offline App
              </p>
            </div>
          );
        })()}
      </div>

      {/* OS Cards */}
      <div className="grid md:grid-cols-3 gap-8 mb-20">
        {platforms.map((p) => {
          const isSelected = detectedOs === p.id;
          return (
            <div
              key={p.id}
              className={cn(
                "card p-8 flex flex-col justify-between relative transition-all duration-300",
                isSelected
                  ? "ring-2 ring-primary shadow-xl shadow-primary/10 bg-white dark:bg-slate-900 scale-102"
                  : "bg-white/60 dark:bg-slate-900/60 hover:shadow-lg"
              )}
            >
              {p.badge && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-primary text-white text-[11px] font-extrabold uppercase tracking-wider px-3.5 py-1 rounded-full shadow-md">
                  {p.badge}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-6">
                  <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                    {p.icon}
                  </div>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-lg">
                    {p.tagline}
                  </span>
                </div>

                <h3 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">{p.name}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-400 mb-8 leading-relaxed">
                  {p.description}
                </p>
              </div>

              <div className="space-y-3">
                {p.downloads.map((d) => (
                  <a
                    key={d.label}
                    href={d.url}
                    download
                    onClick={(e) => {
                      e.preventDefault();
                      handleDirectDownload(d.url);
                    }}
                    className={cn(
                      "group flex flex-col p-3.5 rounded-xl border transition-all text-left w-full",
                      d.primary
                        ? "bg-primary text-white border-primary hover:bg-primary/95 shadow-md shadow-primary/20"
                        : "bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white hover:border-primary/50"
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm flex items-center gap-1.5">
                        <Download size={15} />
                        {d.label}
                      </span>
                      <span
                        className={cn(
                          "text-[10px] font-extrabold px-2 py-0.5 rounded-md uppercase tracking-wider",
                          d.primary ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                        )}
                      >
                        {d.badge}
                      </span>
                    </div>
                    <span className={cn("text-xs mt-1", d.primary ? "text-white/80" : "text-slate-500 dark:text-slate-400")}>
                      {d.sublabel}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* GitHub Releases Banner */}
      <div className="card p-8 mb-20 bg-gradient-to-br from-slate-900 to-slate-950 text-white border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-xl">
        <div className="text-left">
          <h4 className="text-xl font-bold mb-1 flex items-center gap-2">
            <Globe className="text-primary" size={20} />
            Looking for older builds, checksums, or source code?
          </h4>
          <p className="text-sm text-slate-400">
            All releases are 100% open source under the MIT License. View SHA-256 hashes, release notes, and install instructions on GitHub.
          </p>
        </div>
        <a
          href="https://github.com/Himal-Joshi/PDFQuill/releases"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary bg-white text-slate-900 hover:bg-slate-100 shrink-0 flex items-center gap-2 font-bold px-6 py-3"
        >
          View All Releases <ExternalLink size={16} />
        </a>
      </div>

      {/* Desktop Advantages */}
      <div className="mb-12">
        <div className="text-center mb-12">
          <h3 className="text-3xl font-display font-extrabold text-slate-900 dark:text-white mb-3">
            Why choose PDFQuill Desktop?
          </h3>
          <p className="text-slate-600 dark:text-slate-400 text-base max-w-xl mx-auto">
            Engineered with Tauri v2 and Rust for maximum speed, security, and resource efficiency.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {features.map((f) => (
            <div key={f.title} className="card p-6 bg-white dark:bg-slate-900 flex flex-col">
              <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit mb-4">
                {f.icon}
              </div>
              <h5 className="font-bold text-base text-slate-900 dark:text-white mb-2">{f.title}</h5>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed flex-1">
                {f.desc}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PrivacyView() {
  return (
    <div className="prose dark:prose-invert max-w-none">
      <h2 className="text-4xl font-display font-extrabold mb-8 text-slate-900 dark:text-white">Privacy Policy</h2>
      <p className="text-slate-600 dark:text-slate-400">At PDFQuill, we take your privacy seriously. All file processing is done securely, and files are automatically deleted from our servers after processing.</p>
      <h3 className="text-2xl font-bold mt-8 mb-4 text-slate-900 dark:text-white">1. Data Collection</h3>
      <p className="text-slate-600 dark:text-slate-400">We do not store your PDF files or any data extracted from them. Files are processed in a temporary environment and purged immediately.</p>
      <h3 className="text-2xl font-bold mt-8 mb-4 text-slate-900 dark:text-white">2. Cookies</h3>
      <p className="text-slate-600 dark:text-slate-400">We use local storage to save your theme preference (light/dark mode). No tracking cookies are used.</p>
    </div>
  );
}

function TermsView() {
  return (
    <div className="prose dark:prose-invert max-w-none">
      <h2 className="text-4xl font-display font-extrabold mb-8 text-slate-900 dark:text-white">Terms of Service</h2>
      <p className="text-slate-600 dark:text-slate-400">By using PDFQuill, you agree to the following terms:</p>
      <h3 className="text-2xl font-bold mt-8 mb-4 text-slate-900 dark:text-white">1. Use of Service</h3>
      <p className="text-slate-600 dark:text-slate-400">PDFQuill is provided "as is" without warranty of any kind. We are not responsible for any data loss or issues arising from the use of our tools.</p>
      <h3 className="text-2xl font-bold mt-8 mb-4 text-slate-900 dark:text-white">2. Prohibited Uses</h3>
      <p className="text-slate-600 dark:text-slate-400">You may not use this service for any illegal activities or to process malicious content.</p>
    </div>
  );
}

function LoginView({ onLogin }: { onLogin: (user: { email: string; token: string }) => void }) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleLogin = async () => {
    try {
      setIsLoading(true);
      setError('');
      const userCredential = await signInWithPopup(auth, googleProvider);
      onLogin({ email: userCredential.user.email!, token: await userCredential.user.getIdToken() });
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message || 'Failed to sign in with Google');
      } else {
        setError('Failed to sign in with Google');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto">
      <div className="card p-10 backdrop-blur-xl bg-white/60 dark:bg-slate-900/60 border border-white/20 dark:border-slate-800/50 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-bl-[100px] -mr-16 -mt-16 blur-2xl"></div>
        <div className="absolute bottom-0 left-0 w-24 h-24 bg-blue-500/10 rounded-tr-[100px] -ml-12 -mb-12 blur-xl"></div>

        <div className="relative z-10 text-center">
          <div className="mb-8">
            <h2 className="text-3xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">
              Welcome Back
            </h2>
            <p className="text-slate-600 dark:text-slate-400 mt-2">
              Sign in to sync your preferences and increase your daily limits
            </p>
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="mb-6 p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm font-medium rounded-xl border border-red-100 dark:border-red-900/30 flex items-center justify-center gap-2"
              >
                <AlertCircle size={16} />
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={isLoading}
            className="btn w-full py-4 text-base bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-900 dark:text-white shadow-sm flex items-center justify-center gap-3 transition-colors"
          >
            {isLoading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : (
              <>
                <svg className="w-5 h-5" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                </svg>
                Sign in with Google
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function DocsView() {
  const [selectedTopic, setSelectedTopic] = useState('Quick Start Guide');
  const [searchQuery, setSearchQuery] = useState('');

  const sections = [
    {
      title: 'Getting Started',
      topics: [
        { name: 'Quick Start Guide', icon: FileText, desc: 'Learn the basic workflow of PDFQuill.' },
        { name: 'System Requirements', icon: Globe, desc: 'Technical specifications and browser compatibility.' },
      ]
    },
    {
      title: 'PDF Layout & Assembly',
      topics: [
        { name: 'Merging Documents', icon: Merge, desc: 'Combine multiple PDF files in any order.' },
        { name: 'Splitting & Extracting', icon: Scissors, desc: 'Separate pages, color split, or extract ranges.' },
        { name: 'Organizing & Page Numbers', icon: Layers, desc: 'Reorder pages, delete pages, and add page numbers.' },
        { name: 'Rotating Pages', icon: RotateCw, desc: 'Rotate PDF pages clockwise by a fixed angle.' },
      ]
    },
    {
      title: 'Optimization & Security',
      topics: [
        { name: 'Compression Techniques', icon: Minimize2, desc: 'Optimise file size without losing quality.' },
        { name: 'Encryption & Flattening', icon: Lock, desc: 'Encrypt, decrypt, and flatten PDF files.' },
        { name: 'Watermarking Documents', icon: Type, desc: 'Overlay text or image watermarks on your pages.' },
      ]
    },
    {
      title: 'AI & File Conversion',
      topics: [
        { name: 'AI OCR Text Processing', icon: ScanText, desc: 'Recognise and extract text from scanned documents.' },
        { name: 'AI Background Remover', icon: Image, desc: 'Remove image backgrounds instantly in the browser.' },
        { name: 'Format & Converters', icon: FileImage, desc: 'HTML to PDF, SVG to PNG, Images to PDF, and PDF to Markdown.' },
      ]
    }
  ];

  const allTopics = sections.flatMap(s => s.topics);

  const filteredSections = sections.map(s => ({
    ...s,
    topics: s.topics.filter(t =>
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.desc.toLowerCase().includes(searchQuery.toLowerCase())
    )
  })).filter(s => s.topics.length > 0);

  const activeTopic = allTopics.find(t => t.name === selectedTopic) || allTopics[0];

  const renderTopicContent = (topicName: string) => {
    switch (topicName) {
      case 'Quick Start Guide':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Welcome to PDFQuill, the web's most elegant, private, and powerful client-side PDF toolkit. Follow these simple steps to start processing your documents.
            </p>

            <div className="grid gap-6 mt-8">
              {[
                { step: '1', title: 'Select a Tool', text: 'Browse the dashboard and select the tool you need (e.g., Merge PDF, Compress PDF, AI OCR, etc.).' },
                { step: '2', title: 'Upload Your Files', text: 'Drag and drop your PDF or image files directly into the upload zone, or click to browse files from your local device.' },
                { step: '3', title: 'Adjust Parameters', text: 'Configure custom options for your files, such as split ranges, passwords, quality scales, or page numbers.' },
                { step: '4', title: 'Process & Download', text: 'Click the primary action button to run the tool. Once processing is complete, download your new files instantly.' },
              ].map((s) => (
                <div key={s.step} className="flex gap-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 shadow-sm hover:shadow-md transition-shadow">
                  <div className="flex-shrink-0 w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-lg">
                    {s.step}
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 dark:text-white mb-1">{s.title}</h4>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{s.text}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="my-8 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 shadow-xl">
              <div className="p-2 border-b border-slate-800 flex items-center gap-2 bg-slate-950">
                <span className="w-3.5 h-3.5 rounded-full bg-red-500/80 inline-block"></span>
                <span className="w-3.5 h-3.5 rounded-full bg-yellow-500/80 inline-block"></span>
                <span className="w-3.5 h-3.5 rounded-full bg-green-500/80 inline-block"></span>
                <span className="text-xs text-slate-500 ml-2 font-mono">PDFQuill Client Console</span>
              </div>
              <div className="p-4 flex flex-col md:flex-row items-center gap-6">
                <div className="flex-1 space-y-4">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-primary px-2.5 py-0.5 rounded-full bg-primary/15 border border-primary/20">
                    <CheckCircle size={12} />
                    100% Client-Side
                  </div>
                  <h4 className="text-xl font-bold text-white tracking-tight">Your Privacy is Guaranteed</h4>
                  <p className="text-sm text-slate-400">
                    PDFQuill processes everything on your device. We use cutting-edge client technologies (like WebAssembly and Canvas APIs) so your sensitive documents never traverse the internet.
                  </p>
                </div>
                <div className="w-full md:w-48 h-36 bg-slate-950/50 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800">
                  <img src={`${import.meta.env.BASE_URL}docs/privacy_shield.png`} alt="Privacy Shield" className="h-full w-full object-cover" />
                </div>
              </div>
            </div>

            <div className="mt-8 space-y-4">
              <h4 className="font-bold text-slate-900 dark:text-white">Main Application Dashboard</h4>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                All 19 tools are arranged in an elegant, responsive grid. Simply click a tool to launch its interactive workspace.
              </p>
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 shadow-lg">
                <img src={`${import.meta.env.BASE_URL}docs/dashboard_screenshot.png`} alt="PDFQuill Dashboard Screenshot" className="w-full h-auto object-cover" />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/20 text-blue-800 dark:text-blue-300 text-sm flex gap-3 border border-blue-100 dark:border-blue-900/30">
              <AlertCircle className="flex-shrink-0 mt-0.5" size={18} />
              <div>
                <span className="font-bold">Pro Tip:</span> Guest users get 2 operations per day. Sign in with Google to raise your limit to 10 operations per day and preserve your app preferences!
              </div>
            </div>
          </div>
        );

      case 'System Requirements':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Because PDFQuill executes complex processing directly inside your browser instead of a backend server, certain modern web APIs are required.
            </p>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Supported Platforms</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              {[
                { name: 'Google Chrome', status: 'Fully Supported', version: 'v92+' },
                { name: 'Mozilla Firefox', status: 'Fully Supported', version: 'v90+' },
                { name: 'Apple Safari', status: 'Fully Supported', version: 'v15+' },
                { name: 'Microsoft Edge', status: 'Fully Supported', version: 'v92+' },
              ].map((b) => (
                <div key={b.name} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 flex items-center justify-between shadow-sm">
                  <div>
                    <h5 className="font-bold text-slate-900 dark:text-white">{b.name}</h5>
                    <span className="text-xs text-slate-500">{b.version}</span>
                  </div>
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-1 rounded-md border border-emerald-200 dark:border-emerald-900/30">
                    {b.status}
                  </span>
                </div>
              ))}
            </div>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Under-the-Hood Technologies</h3>
            <div className="space-y-4">
              {[
                { tech: 'WebAssembly (Wasm)', detail: 'Compiles low-level image and PDF processing code to run inside the browser at near-native speeds.' },
                { tech: 'Canvas & WebGL', detail: 'Accelerates PDF page layout extraction, thumbnail generation, and rendering processes.' },
                { tech: 'Tesseract.js OCR engine', detail: 'Runs text recognition models on your graphics hardware using Web Workers to prevent blocking UI interactivity.' },
              ].map((t) => (
                <div key={t.tech} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800/40">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-1">{t.tech}</h5>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{t.detail}</p>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 text-sm flex gap-3 border border-amber-100 dark:border-amber-900/30">
              <AlertCircle className="flex-shrink-0 mt-0.5" size={18} />
              <div>
                <span className="font-bold">Offline Working:</span> Once you load PDFQuill, the core features work entirely offline. Internet connection is only required initially to load the app and download language packs for OCR features.
              </div>
            </div>
          </div>
        );

      case 'Merging Documents':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Combine two or more PDF documents in any order you choose with our premium, high-performance Merger.
            </p>

            <div className="my-8 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 shadow-xl flex flex-col md:flex-row items-center gap-6 p-6">
              <div className="flex-1 space-y-4">
                <h4 className="text-xl font-bold text-white tracking-tight">Visual Assembly Pipeline</h4>
                <p className="text-sm text-slate-400">
                  When you upload multiple files into the Merge PDF tool, PDFQuill shows a grid of cards representing each document. You can drag and drop these blocks or use the navigation buttons to change their relative position before compiling.
                </p>
              </div>
              <div className="w-full md:w-56 h-36 bg-slate-950/50 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800">
                <img src={`${import.meta.env.BASE_URL}docs/pdf_merge.png`} alt="PDF Merge Illustration" className="h-full w-full object-cover" />
              </div>
            </div>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Step-by-Step Guide</h3>
            <ol className="space-y-3 pl-5 list-decimal text-slate-600 dark:text-slate-400">
              <li>Navigate to the homepage and select <strong className="text-slate-900 dark:text-white">Merge PDF</strong>.</li>
              <li>Upload two or more PDF files using the drag-and-drop zone.</li>
              <li>Use the visual cards to verify document order. Click <strong className="text-slate-900 dark:text-white">Move Up</strong> or <strong className="text-slate-900 dark:text-white">Move Down</strong> to adjust alignment.</li>
              <li>Click the primary <strong className="text-slate-900 dark:text-white">Merge PDF</strong> button. PDFQuill will merge the files locally inside your browser cache.</li>
              <li>Click <strong className="text-slate-900 dark:text-white">Download PDF</strong> to save the merged document to your computer.</li>
            </ol>

            <div className="mt-8 space-y-4">
              <h4 className="font-bold text-slate-900 dark:text-white">Workspace Interface</h4>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                The workspace features a drag-and-drop file upload zone, page list validation, and simple controls.
              </p>
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 shadow-lg">
                <img src={`${import.meta.env.BASE_URL}docs/tool_page_screenshot.png`} alt="PDFQuill Merge Workspace" className="w-full h-auto object-cover" />
              </div>
            </div>
          </div>
        );

      case 'Splitting & Extracting':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Extract pages or separate entire documents using our high-speed splitting tool. PDFQuill offers three custom split modes:
            </p>

            <div className="grid gap-6 mt-6">
              {[
                { name: 'Split All Pages', desc: 'Converts a single PDF document of length N into N individual, separate PDF files. Ideal for separating draft chapters or slide sets.' },
                { name: 'Custom Page Range', desc: 'Allows you to input specific pages and ranges (e.g., 1-3, 5, 8) to extract. Only those pages are compiled into a brand new output PDF.' },
                { name: 'Color & B/W Split', desc: 'Automatically analyses each page inside the browser. It splits pages containing color artwork, colored text, or highlights from grayscale pages, and packs them into two separate PDF outputs.' },
              ].map((m) => (
                <div key={m.name} className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60 shadow-sm">
                  <h4 className="font-bold text-slate-900 dark:text-white mb-2">{m.name}</h4>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{m.desc}</p>
                </div>
              ))}
            </div>

            <div className="mt-8 space-y-4">
              <h4 className="font-bold text-slate-900 dark:text-white">Color vs Black & White Separation</h4>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                After the Color/BW split operation processes, you will be presented with separate download links for each compiled document, allowing you to download them individually.
              </p>
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 shadow-lg">
                <img src={`${import.meta.env.BASE_URL}docs/split_color_bw_result.png`} alt="Color vs BW Split results page" className="w-full h-auto object-cover" />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/20 text-blue-800 dark:text-blue-300 text-sm flex gap-3 border border-blue-100 dark:border-blue-900/30">
              <AlertCircle className="flex-shrink-0 mt-0.5" size={18} />
              <div>
                <span className="font-bold">Tip on Page Range Syntax:</span> Use commas to separate individual pages and dashes for ranges. For example: <code className="bg-white dark:bg-slate-900 px-1 py-0.5 rounded font-mono border border-slate-200 dark:border-slate-800">1-4, 7, 10-12</code> gets pages 1, 2, 3, 4, 7, 10, 11, and 12.
              </div>
            </div>
          </div>
        );

      case 'Organizing & Page Numbers':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Rearrange the structure of your documents or number them dynamically.
            </p>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">1. Organize Pages</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Reorder pages by dragging thumbnails into place, or select individual pages to delete them. This enables you to compile final drafts or edit out blank pages locally.
            </p>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800/40">
              <span className="font-bold text-slate-900 dark:text-white">Action Steps:</span>
              <ul className="list-disc pl-5 mt-2 space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
                <li>Upload your PDF file.</li>
                <li>Hold and drag page thumbnails to reorder pages in the workspace grid.</li>
                <li>Hover over a page and click the trash icon to delete a page.</li>
                <li>Click <strong className="text-slate-900 dark:text-white">Start Organize Pages</strong> to finalize.</li>
              </ul>
            </div>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">2. Page Numbers</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Inject page numbers to the bottom center of each sheet. PDFQuill automatically reads page sizes (such as Letter, A4, or Legal) and calculates coordinate overlays dynamically.
            </p>
          </div>
        );

      case 'Rotating Pages':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Rotate PDF pages by custom orientation offsets. This is ideal for correcting scanned documents or landscape sheets.
            </p>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Rotation Angles</h3>
            <ul className="space-y-2 text-slate-600 dark:text-slate-400 list-disc pl-5">
              <li><strong className="text-slate-900 dark:text-white">90 Degrees Clockwise</strong>: Rotates page clockwise into landscape.</li>
              <li><strong className="text-slate-900 dark:text-white">180 Degrees</strong>: Flips the page upside down.</li>
              <li><strong className="text-slate-900 dark:text-white">270 Degrees</strong>: Rotates page counter-clockwise.</li>
            </ul>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Rotation Modes</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-sm">
                <h5 className="font-bold text-slate-900 dark:text-white mb-1">Rotate All Pages</h5>
                <p className="text-xs text-slate-500">Applies the selected rotation offset to every single page in the uploaded PDF document.</p>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-sm">
                <h5 className="font-bold text-slate-900 dark:text-white mb-1">Specific Pages Only</h5>
                <p className="text-xs text-slate-500">Input specific page indexes (e.g., 1, 3, 5) to rotate target sheets while leaving other pages untouched.</p>
              </div>
            </div>
          </div>
        );

      case 'Compression Techniques':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Reduce PDF sizes locally in your browser without sacrificing selectable text by default. PDFQuill runs a lossless structural pass first and never returns a file larger than your input.
            </p>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">How Compression Works</h3>
            <div className="space-y-4">
              {[
                { name: '1. Lossless Structure Pass (qpdf)', desc: 'Runs locally in a Web Worker using object stream generation, flate recompression (level 9), and linearization. Keeps all selectable text, vector graphics, and links intact.' },
                { name: '2. Image-Only Scan Detection', desc: 'Pages with embedded images and virtually no text (scanned PDFs) are compressed as JPEG using your selected preset (Low: 1.6x / 85%, Medium: 1.25x / 68%, High: 0.9x / 48%).' },
                { name: '3. Opt-In Text Page Rasterization', desc: 'Mixed or text-heavy pages are kept crisp and searchable unless you explicitly enable "Allow rasterizing text pages", which flattens those pages into JPEGs.' },
                { name: '4. Size-Safety Guarantee', desc: 'Every candidate is compared against the original file size. If optimization does not shrink the PDF, PDFQuill returns the original file unchanged.' },
              ].map((p) => (
                <div key={p.name} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800/40">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-1">{p.name}</h5>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{p.desc}</p>
                </div>
              ))}
            </div>

            <div className="mt-8 space-y-4">
              <h4 className="font-bold text-slate-900 dark:text-white">Compression Statistics</h4>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                PDFQuill shows your compressed file size stats and renders interactive page thumbnail previews, keeping the entire process fast and visual.
              </p>
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 shadow-lg">
                <img src={`${import.meta.env.BASE_URL}docs/compress_result.png`} alt="Compression results stats page" className="w-full h-auto object-cover" />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 text-sm flex gap-3 border border-emerald-100 dark:border-emerald-900/30">
              <CheckCircle className="flex-shrink-0 mt-0.5" size={18} />
              <div>
                <span className="font-bold">No Server Compression Loss:</span> Unlike online upload portals, the compression is executed by compiling images and assets locally. This ensures your compressed document stays sharp and doesn't suffer artifacts from external server scaling.
              </div>
            </div>
          </div>
        );

      case 'Encryption & Flattening':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              PDFQuill provides high-grade browser-side cryptographic tools to secure, unlock, or flatten your PDF files.
            </p>

            <div className="my-8 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 shadow-xl flex flex-col md:flex-row items-center gap-6 p-6">
              <div className="flex-1 space-y-4">
                <h4 className="text-xl font-bold text-white tracking-tight">Standard Security Features</h4>
                <p className="text-sm text-slate-400">
                  Locking documents creates standard RC4/AES encrypted containers that prompt other viewers for credentials. Unlock mode removes these protections instantly using key vectors.
                </p>
              </div>
              <div className="w-full md:w-56 h-36 bg-slate-950/50 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800">
                <img src={`${import.meta.env.BASE_URL}docs/ocr_extract.png`} alt="Security & Protection" className="h-full w-full object-cover" />
              </div>
            </div>

            <div className="grid gap-6 mt-6">
              {[
                { name: 'Encrypting a PDF (Lock PDF)', detail: 'Protects the document structure with an owner password. This creates a secure layer requiring authentication from readers.' },
                { name: 'Decrypting a PDF (Unlock PDF)', detail: 'Prompts for the active password and removes all security checks, printing limitations, and edit blocks.' },
                { name: 'Flattening a PDF', detail: 'Converts all dynamic form fields, vectors, and typography fonts into a single flat image array per page. This removes all interactive elements and makes it impossible to copy-paste text.' },
              ].map((s) => (
                <div key={s.name} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-100 dark:border-slate-800/40">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-1">{s.name}</h5>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{s.detail}</p>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/20 text-red-800 dark:text-red-300 text-sm flex gap-3 border border-red-100 dark:border-red-900/30">
              <AlertCircle className="flex-shrink-0 mt-0.5" size={18} />
              <div>
                <span className="font-bold">Important Security Notice:</span> Since PDFQuill has no server storage database, we cannot recover password keys. If you encrypt a PDF and lose your password, there is no way for us to retrieve it. Always keep copies of passwords in a safe password manager!
              </div>
            </div>
          </div>
        );

      case 'Watermarking Documents':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Protect your intellectual property or label your files using PDFQuill's Watermark Tool.
            </p>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Watermark Configurations</h3>
            <ul className="space-y-2.5 text-slate-600 dark:text-slate-400 list-disc pl-5 text-sm">
              <li><strong className="text-slate-900 dark:text-white">Text Watermarks</strong>: Add plain custom labels like "DRAFT", "CONFIDENTIAL", or your company name. Customize font size, rotation angle (degrees), opacity transparency, and placement position.</li>
              <li><strong className="text-slate-900 dark:text-white">Image Watermarks</strong>: Upload custom PNG/JPG stamps or logos and superimpose them directly onto the PDF canvas layers.</li>
            </ul>
          </div>
        );

      case 'AI OCR Text Processing':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              PDFQuill packages state-of-the-art client-side Optical Character Recognition (OCR) engines using WebAssembly.
            </p>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-sm">
                <h5 className="font-bold text-slate-900 dark:text-white mb-1">OCR — Make Searchable</h5>
                <p className="text-xs text-slate-500">Injects an invisible, selectable text layer directly beneath your scanned images or document graphics. Allows you to search, highlight, and copy text from raw scans.</p>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-sm">
                <h5 className="font-bold text-slate-900 dark:text-white mb-1">OCR — Extract Text</h5>
                <p className="text-xs text-slate-500">Parses the text out of the document completely and lists the contents in an inline text area container with confidence scores.</p>
              </div>
            </div>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">Advanced Model Features</h3>
            <ul className="list-disc pl-5 space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li><strong className="text-slate-900 dark:text-white">Multi-language support</strong>: Includes packages for English (default), Spanish, French, German, Chinese, and Hindi.</li>
              <li><strong className="text-slate-900 dark:text-white">Auto-rotation correction</strong>: Automatically rotates skewed document sheets before applying text extraction.</li>
              <li><strong className="text-slate-900 dark:text-white">QR Code & Table Detection</strong>: Identifies QR payloads and extracts table bounds.</li>
            </ul>
          </div>
        );

      case 'AI Background Remover':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Remove image backgrounds instantly in your browser using local machine learning models (ONNX runtime via WebGL).
            </p>

            <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-8 mb-4">How it Works</h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Upon choosing a JPEG/PNG, the background removal engine loads a highly optimized image matting model. It separates foreground subjects from their backdrops in real-time, outputting transparent PNG images without sending any details to a server.
            </p>
          </div>
        );

      case 'Format & Converters':
        return (
          <div className="space-y-6 text-slate-700 dark:text-slate-300 leading-relaxed">
            <p className="text-lg text-slate-900 dark:text-slate-100 font-medium">
              Easily convert between documents, images, web files, and markup files.
            </p>

            <div className="grid gap-4 mt-6">
              {[
                { name: 'Images to PDF', desc: 'Turn multiple PNG, JPG, or WebP images into a single compiled PDF file. Drag and drop thumbnails to sort the page order before saving.' },
                { name: 'PDF to Image', desc: 'Rasterizes each page of a PDF file into high-resolution PNG images. Download as a zip file containing the image series.' },
                { name: 'SVG to PNG', desc: 'Converts vector SVG graphics into editable rasterized PNG coordinates, with custom scale adjustments.' },
                { name: 'HTML to PDF', desc: 'Convert web code, HTML files, or rich texts directly into formatted PDF structures using standard rendering dimensions.' },
                { name: 'PDF to Markdown (AI Ready)', desc: 'Converts standard PDFs to clean, structured markdown strings. It preserves headings, bullet lists, bold text, and layout blocks — optimized for copying directly into LLM prompts.' },
              ].map((c) => (
                <div key={c.name} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 shadow-sm">
                  <h5 className="font-bold text-slate-900 dark:text-white mb-1">{c.name}</h5>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{c.desc}</p>
                </div>
              ))}
            </div>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="relative">
      <div className="absolute top-0 right-0 w-80 h-80 bg-primary/5 rounded-full blur-3xl -z-10"></div>
      <div className="flex flex-col lg:flex-row gap-10">
        <div className="w-full lg:w-80 flex-shrink-0">
          <div className="card p-6 sticky top-24 bg-white/60 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200/50 dark:border-slate-800/50 shadow-xl">
            <div className="relative mb-6">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 dark:text-slate-500">
                <FileSearch size={18} />
              </span>
              <input
                type="text"
                placeholder="Search documentation..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
              />
            </div>
            <div className="space-y-6">
              {filteredSections.map((s) => (
                <div key={s.title}>
                  <h4 className="text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-3 px-2">{s.title}</h4>
                  <div className="space-y-1">
                    {s.topics.map((t) => {
                      const TopicIcon = t.icon;
                      const isActive = selectedTopic === t.name;
                      return (
                        <button
                          key={t.name}
                          onClick={() => setSelectedTopic(t.name)}
                          className={cn(
                            "w-full text-left flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold transition-all duration-200",
                            isActive
                              ? "bg-primary text-white shadow-md shadow-primary/20"
                              : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                          )}
                        >
                          <TopicIcon size={16} className={isActive ? "text-white" : "text-slate-400 group-hover:text-slate-600"} />
                          <span className="truncate">{t.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {filteredSections.length === 0 && (
                <div className="text-center py-6 text-slate-400 dark:text-slate-500 text-sm">
                  No matching documentation topics found.
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="card p-8 md:p-10 bg-white/40 dark:bg-slate-900/40 backdrop-blur-xl border border-slate-200/50 dark:border-slate-800/50 shadow-xl min-h-[500px]">
            <div className="flex items-center gap-3 text-primary font-bold text-xs uppercase tracking-wider mb-4 bg-primary/10 px-3 py-1 rounded-full w-fit">
              {sections.find(s => s.topics.some(t => t.name === activeTopic.name))?.title}
            </div>
            <h2 className="text-3xl font-display font-extrabold text-slate-900 dark:text-white mb-3 tracking-tight">
              {activeTopic.name}
            </h2>
            <p className="text-slate-500 dark:text-slate-400 text-base mb-8 pb-6 border-b border-slate-200/50 dark:border-slate-800/50">
              {activeTopic.desc}
            </p>
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTopic.name}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.25 }}
              >
                {renderTopicContent(activeTopic.name)}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

function GetStartedView() {
  const [activeTutorial, setActiveTutorial] = useState<{ title: string, desc: string, videoUrl: string } | null>(null);

  return (
    <div className="text-center">
      <h2 className="text-4xl md:text-5xl font-display font-extrabold mb-8 text-slate-900 dark:text-white">Start Building with PDFQuill</h2>
      <p className="text-xl text-slate-600 dark:text-slate-400 max-w-2xl mx-auto mb-12">Join thousands of users and developers using the world's most modern and private PDF toolkit.</p>
      <div className="grid sm:grid-cols-2 gap-8 max-w-3xl mx-auto">
        <div className="card p-10 bg-primary/5 border-primary/20">
          <h3 className="text-2xl font-bold mb-4 text-slate-900 dark:text-white">For Individuals</h3>
          <p className="text-slate-600 dark:text-slate-400 mb-8">Access all premium tools for free. No credit card required.</p>
          <button onClick={() => navigate('/login')} className="btn btn-primary w-full py-4">Create Free Account</button>
        </div>
        <div className="card p-10 bg-slate-50 dark:bg-slate-900">
          <h3 className="text-2xl font-bold mb-4 text-slate-900 dark:text-white">For Teams</h3>
          <p className="text-slate-600 dark:text-slate-400 mb-8">Collaborative tools, shared assets, and team management.</p>
          <a href="https://github.com/Himal-Joshi/PDFQuill" target="_blank" rel="noopener noreferrer" className="btn btn-secondary w-full py-4 inline-block text-center">Contact Sales</a>
        </div>
      </div>

      <div className="mt-20 max-w-5xl mx-auto">
        <h3 className="text-3xl font-display font-bold mb-10 text-slate-900 dark:text-white text-center">Master the Basics</h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            { title: 'Compress PDF', desc: 'Reduce file size quickly', color: 'from-blue-500 to-cyan-400', videoUrl: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4' },
            { title: 'Organize Pages', desc: 'Reorder and delete pages', color: 'from-purple-500 to-pink-500', videoUrl: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4' },
            { title: 'Merge Documents', desc: 'Combine multiple PDFs', color: 'from-emerald-400 to-teal-500', videoUrl: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4' },
            { title: 'Color & B/W Split', desc: 'Separate color pages', color: 'from-orange-400 to-amber-500', videoUrl: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4' }
          ].map((tutorial, idx) => (
            <div key={idx} onClick={() => setActiveTutorial(tutorial)} className="card overflow-hidden group cursor-pointer hover:-translate-y-1 transition-transform duration-300">
              <div className={`h-32 bg-gradient-to-br ${tutorial.color} relative flex items-center justify-center`}>
                <div className="absolute inset-0 bg-black/10 group-hover:bg-black/0 transition-colors" />
                <PlayCircle className="w-12 h-12 text-white opacity-80 group-hover:opacity-100 group-hover:scale-110 transition-all drop-shadow-md" />
              </div>
              <div className="p-5 bg-white dark:bg-slate-800">
                <h4 className="font-bold text-slate-900 dark:text-white mb-1">{tutorial.title}</h4>
                <p className="text-sm text-slate-500 dark:text-slate-400">{tutorial.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <AnimatePresence>
        {activeTutorial && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm"
            onClick={() => setActiveTutorial(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl overflow-hidden max-w-4xl w-full"
            >
              <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-xl font-bold text-slate-900 dark:text-white">{activeTutorial.title}</h3>
                <button onClick={() => setActiveTutorial(null)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <div className="aspect-video bg-black relative flex items-center justify-center overflow-hidden">
                <video
                  src={activeTutorial.videoUrl}
                  autoPlay
                  loop
                  muted
                  controls
                  className="w-full h-full object-cover"
                >
                  Your browser does not support the video tag.
                </video>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
