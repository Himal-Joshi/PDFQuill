export type ToolId =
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

export type ToolGroupId = 'edit' | 'convert' | 'ai';

export interface DeskTool {
  id: ToolId;
  label: string;
  shortLabel: string;
  description: string;
  group: ToolGroupId;
  accept: string;
  acceptsPdf?: boolean;
  acceptsImages?: boolean;
  acceptsSvg?: boolean;
  acceptsHtml?: boolean;
  multiple?: boolean;
  requiresUser?: boolean;
  /** Optional target extension shown on corner-fold sheet animations */
  badge?: string;
  /** Keywords used by `/` search & smart 404 matcher */
  keywords: string[];
  /** True for PDF-to-Markdown, which calls the /api/pdf_to_md converter endpoint */
  usesServerEndpoint?: boolean;
}

export const POPULAR_TOOL_IDS: ToolId[] = [
  'merge',
  'split',
  'compress',
  'convert',
  'organize',
];

export const TOOL_GROUPS: { id: ToolGroupId; title: string; ids: ToolId[] }[] = [
  {
    id: 'edit',
    title: 'Edit & organize',
    ids: [
      'edit-pdf',
      'merge',
      'split',
      'rotate',
      'watermark',
      'page-numbers',
      'organize',
      'flatten-pdf',
      'protect-pdf',
      'unlock-pdf',
    ],
  },
  {
    id: 'convert',
    title: 'Convert & compress',
    ids: [
      'compress',
      'convert',
      'pdf-to-image',
      'compress-image',
      'resize-image',
      'crop-image',
      'image-merge',
      'passport-photo',
      'signature-maker',
      'html-to-pdf',
      'svg-to-png',
      'pdf-to-markdown',
      'jpg-to-png',
      'png-to-jpg',
      'image-to-webp',
      'webp-to-jpg',
    ],
  },
  {
    id: 'ai',
    title: 'AI & extraction',
    ids: ['remove-bg', 'ocr', 'ocr-extract'],
  },
];

export const DESK_TOOLS: DeskTool[] = [
  {
    id: 'edit-pdf',
    label: 'Edit PDF',
    shortLabel: 'Edit PDF',
    description: 'Add text, shapes, drawings, and signatures directly on your PDF.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['annotate', 'sign', 'signature', 'draw', 'fill', 'form', 'stamp', 'text', 'edit'],
  },
  {
    id: 'merge',
    label: 'Merge PDF',
    shortLabel: 'Merge',
    description: 'Combine two or more PDFs in the exact order you set.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    multiple: true,
    keywords: ['combine', 'join', 'append', 'bind', 'concat', 'stack', 'pdf'],
  },
  {
    id: 'split',
    label: 'Split PDF',
    shortLabel: 'Split',
    description: 'Extract a page range, separate pages, or split color from B&W.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['extract', 'separate', 'cut', 'divide', 'range', 'color', 'bw', 'pages'],
  },
  {
    id: 'compress',
    label: 'Compress PDF',
    shortLabel: 'Compress',
    description: 'Shrink PDF file size with low, medium, or strong compression.',
    group: 'convert',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['shrink', 'reduce', 'size', 'smaller', 'optimize', 'email', 'pdf'],
  },
  {
    id: 'rotate',
    label: 'Rotate PDF',
    shortLabel: 'Rotate',
    description: 'Turn all pages or specific pages clockwise by 90°, 180°, or 270°.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['turn', 'orientation', 'landscape', 'portrait', 'sideways', 'upside down'],
  },
  {
    id: 'watermark',
    label: 'Watermark PDF',
    shortLabel: 'Watermark',
    description: 'Stamp a text or image watermark across every page.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    requiresUser: true,
    keywords: ['stamp', 'draft', 'confidential', 'logo', 'overlay', 'mark'],
  },
  {
    id: 'page-numbers',
    label: 'Page numbers',
    shortLabel: 'Page numbers',
    description: 'Stamp simple page numbers at the bottom center of each page.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['number', 'folio', 'footer', 'pagination', 'count', 'stamp'],
  },
  {
    id: 'organize',
    label: 'Organize pages',
    shortLabel: 'Organize',
    description: 'Reorder pages or remove pages you do not need.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['reorder', 'rearrange', 'delete', 'remove', 'sort', 'swap', 'pages'],
  },
  {
    id: 'flatten-pdf',
    label: 'Flatten PDF',
    shortLabel: 'Flatten',
    description: 'Rasterize pages into flat images to lock forms and annotations.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['forms', 'annotations', 'layers', 'rasterize', 'metadata', 'uneditable'],
  },
  {
    id: 'protect-pdf',
    label: 'Lock PDF',
    shortLabel: 'Lock',
    description: 'Protect a PDF with AES-256 encryption and a password.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    keywords: ['encrypt', 'password', 'secure', 'protect', 'lock', 'aes'],
  },
  {
    id: 'unlock-pdf',
    label: 'Unlock PDF',
    shortLabel: 'Unlock',
    description: 'Remove password protection from a PDF you have the password for.',
    group: 'edit',
    accept: '.pdf',
    acceptsPdf: true,
    requiresUser: true,
    keywords: ['decrypt', 'password', 'remove', 'open', 'unlock', 'unprotect'],
  },
  {
    id: 'convert',
    label: 'Images to PDF',
    shortLabel: 'Images to PDF',
    description: 'Pack PNG or JPG images into one clean PDF.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    multiple: true,
    badge: 'PDF',
    keywords: ['jpg to pdf', 'png to pdf', 'photo', 'scan', 'picture', 'convert'],
  },
  {
    id: 'pdf-to-image',
    label: 'PDF to image',
    shortLabel: 'PDF to image',
    description: 'Save each PDF page as a high-resolution PNG image.',
    group: 'convert',
    accept: '.pdf',
    acceptsPdf: true,
    badge: 'PNG',
    keywords: ['png', 'jpg', 'picture', 'export', 'render', 'snapshot', 'image'],
  },
  {
    id: 'compress-image',
    label: 'Compress image',
    shortLabel: 'Compress image',
    description: 'Lower image file size with quality and scale sliders.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    multiple: true,
    keywords: ['shrink', 'resize', 'quality', 'smaller', 'jpg', 'png', 'webp', 'photo'],
  },
  {
    id: 'html-to-pdf',
    label: 'HTML to PDF',
    shortLabel: 'HTML to PDF',
    description: 'Turn an HTML file or pasted markup into a formatted PDF.',
    group: 'convert',
    accept: '.html,.htm',
    acceptsHtml: true,
    badge: 'PDF',
    keywords: ['web', 'markup', 'code', 'invoice', 'print', 'html'],
  },
  {
    id: 'svg-to-png',
    label: 'SVG to PNG',
    shortLabel: 'SVG to PNG',
    description: 'Rasterize vector SVG files to crisp PNG images up to 5× scale.',
    group: 'convert',
    accept: '.svg',
    acceptsSvg: true,
    multiple: true,
    badge: 'PNG',
    keywords: ['vector', 'logo', 'icon', 'raster', 'export', 'svg'],
  },
  {
    id: 'pdf-to-markdown',
    label: 'PDF to Markdown',
    shortLabel: 'PDF to MD',
    description: 'Convert a PDF (up to 4.5 MB) into structured Markdown text.',
    group: 'convert',
    accept: '.pdf',
    acceptsPdf: true,
    badge: 'MD',
    usesServerEndpoint: true,
    keywords: ['md', 'llm', 'ai', 'text', 'notes', 'obsidian', 'markdown'],
  },
  {
    id: 'jpg-to-png',
    label: 'JPG to PNG',
    shortLabel: 'JPG → PNG',
    description: 'Convert JPG or WebP images into lossless PNG files.',
    group: 'convert',
    accept: '.jpg,.jpeg,.webp',
    acceptsImages: true,
    multiple: true,
    badge: 'PNG',
    keywords: ['jpeg', 'png', 'lossless', 'convert', 'image'],
  },
  {
    id: 'png-to-jpg',
    label: 'PNG to JPG',
    shortLabel: 'PNG → JPG',
    description: 'Convert PNG images into lighter JPGs on a white background.',
    group: 'convert',
    accept: '.png,.webp',
    acceptsImages: true,
    multiple: true,
    badge: 'JPG',
    keywords: ['jpeg', 'jpg', 'smaller', 'white background', 'convert', 'image'],
  },
  {
    id: 'image-to-webp',
    label: 'Convert to WebP',
    shortLabel: 'To WebP',
    description: 'Convert JPG or PNG images into compact WebP format.',
    group: 'convert',
    accept: '.jpg,.jpeg,.png',
    acceptsImages: true,
    multiple: true,
    badge: 'WEBP',
    keywords: ['webp', 'modern', 'web', 'smaller', 'convert', 'image'],
  },
  {
    id: 'webp-to-jpg',
    label: 'WebP to JPG',
    shortLabel: 'WebP → JPG',
    description: 'Convert WebP images into widely compatible JPG files.',
    group: 'convert',
    accept: '.webp',
    acceptsImages: true,
    multiple: true,
    badge: 'JPG',
    keywords: ['webp', 'jpg', 'jpeg', 'compatible', 'convert', 'image'],
  },
  {
    id: 'remove-bg',
    label: 'Background remover',
    shortLabel: 'Remove bg',
    description: 'Cut out the subject locally with AI and export a transparent PNG.',
    group: 'ai',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    multiple: true,
    keywords: ['cutout', 'transparent', 'passport', 'portrait', 'photo', 'ai', 'background'],
  },
  {
    id: 'ocr',
    label: 'OCR — make searchable',
    shortLabel: 'OCR searchable',
    description: 'Add a selectable text layer to scanned PDFs right in the browser.',
    group: 'ai',
    accept: '.pdf',
    acceptsPdf: true,
    requiresUser: true,
    keywords: ['scan', 'selectable', 'recognize', 'text', 'tesseract', 'ocr'],
  },
  {
    id: 'ocr-extract',
    label: 'OCR — extract text',
    shortLabel: 'OCR text',
    description: 'Pull text, tables (CSV), and QR codes from scanned PDFs.',
    group: 'ai',
    accept: '.pdf',
    acceptsPdf: true,
    requiresUser: true,
    keywords: ['copy', 'csv', 'table', 'qr', 'scan', 'extract', 'text', 'ocr'],
  },
  {
    id: 'image-merge',
    label: 'Image merge',
    shortLabel: 'Merge images',
    description: 'Join multiple photos side by side, stacked, or in a photo + signature layout.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    multiple: true,
    keywords: ['collage', 'combine', 'stitch', 'photo', 'signature', 'side by side', 'image'],
  },
  {
    id: 'passport-photo',
    label: 'Passport photo',
    shortLabel: 'Passport photo',
    description: 'Crop, replace background, and build printable passport photo sheets.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    keywords: ['visa', 'id', 'portrait', 'print sheet', '35x45', '2x2', 'photo'],
  },
  {
    id: 'resize-image',
    label: 'Resize & DPI',
    shortLabel: 'Resize image',
    description: 'Resize images by pixels, percentage, or physical units with DPI metadata.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    multiple: true,
    keywords: ['dimensions', 'width', 'height', 'dpi', 'cm', 'inch', 'scale', 'resize'],
  },
  {
    id: 'crop-image',
    label: 'Crop image',
    shortLabel: 'Crop image',
    description: 'Crop, rotate, flip, and export images with aspect ratio presets.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    keywords: ['trim', 'cut', 'rotate', 'flip', 'aspect ratio', 'crop'],
  },
  {
    id: 'signature-maker',
    label: 'Signature maker',
    shortLabel: 'Signature',
    description: 'Draw, type, or clean up a scanned signature as a transparent PNG.',
    group: 'convert',
    accept: '.png,.jpg,.jpeg,.webp',
    acceptsImages: true,
    keywords: ['sign', 'autograph', 'transparent', 'scan', 'draw', 'signature'],
  },
];

export function getToolById(id: string | null | undefined): DeskTool | undefined {
  if (!id) return undefined;
  return DESK_TOOLS.find((t) => t.id === id);
}

export type FileKind = 'pdf' | 'image' | 'svg' | 'html' | 'unknown';

export function detectFileKind(file: File): FileKind {
  const mime = (file.type || '').toLowerCase();
  const name = file.name.toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime === 'image/svg+xml' || name.endsWith('.svg')) return 'svg';
  if (mime === 'text/html' || name.endsWith('.html') || name.endsWith('.htm')) return 'html';
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/.test(name)
  ) {
    return 'image';
  }
  return 'unknown';
}

export function getToolsForFiles(files: File[]): DeskTool[] {
  if (files.length === 0) return DESK_TOOLS;
  const kinds = new Set(files.map(detectFileKind));
  if (kinds.size === 1) {
    const [kind] = Array.from(kinds);
    if (kind === 'pdf') {
      const pdfTools = DESK_TOOLS.filter((t) => t.acceptsPdf);
      // Put Merge first when multiple PDFs are dropped
      if (files.length > 1) {
        return [
          ...pdfTools.filter((t) => t.id === 'merge'),
          ...pdfTools.filter((t) => t.id !== 'merge'),
        ];
      }
      return pdfTools;
    }
    if (kind === 'image') {
      return DESK_TOOLS.filter((t) => t.acceptsImages);
    }
    if (kind === 'svg') {
      return DESK_TOOLS.filter((t) => t.acceptsSvg);
    }
    if (kind === 'html') {
      return DESK_TOOLS.filter((t) => t.acceptsHtml);
    }
  }
  // Mixed PDF + images: surface tools that fit any present kind
  if (kinds.has('pdf') && kinds.has('image')) {
    return DESK_TOOLS.filter((t) => t.acceptsPdf || t.acceptsImages);
  }
  return [];
}

export function searchTools(query: string, pool: DeskTool[] = DESK_TOOLS): DeskTool[] {
  const q = query.trim().toLowerCase();
  if (!q) return pool;
  const terms = q.split(/\s+/).filter(Boolean);
  return pool.filter((tool) => {
    const haystack = `${tool.label} ${tool.shortLabel} ${tool.description} ${tool.id} ${tool.keywords.join(' ')}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

/** Suggest closest tools for an unknown URL path like `/merge` or `/compress-pdf`. */
export function suggestToolsForPath(pathname: string): DeskTool[] {
  const slug = pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const lastSegment = slug.split('/').pop() || slug;
  const normalized = lastSegment.replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normalized) return [];

  // Exact or prefix tool id match first
  const exact = DESK_TOOLS.filter(
    (t) =>
      t.id === lastSegment ||
      t.id.startsWith(lastSegment) ||
      lastSegment.startsWith(t.id),
  );
  if (exact.length > 0) return exact.slice(0, 4);

  const tokens = normalized.split(' ').filter((w) => w.length >= 2);
  const scored = DESK_TOOLS.map((tool) => {
    const hay = `${tool.id} ${tool.label} ${tool.keywords.join(' ')}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (tool.id.includes(tok)) score += 4;
      else if (tool.label.toLowerCase().includes(tok)) score += 3;
      else if (hay.includes(tok)) score += 1;
    }
    return { tool, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, 4).map((e) => e.tool);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
