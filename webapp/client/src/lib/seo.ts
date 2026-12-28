import { getToolById } from '../data/tools.ts';

const SITE_URL = 'https://pdfquill.vercel.app';
const SITE_NAME = 'PDFQuill';
const DEFAULT_TITLE = 'PDFQuill — Private, browser-based PDF & image toolkit';
const DEFAULT_DESCRIPTION =
  'Merge, split, compress, lock, OCR, and convert PDFs and images locally in your browser. 23 free tools built for speed and privacy.';
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.png`;

interface RouteMeta {
  title: string;
  description: string;
  canonicalPath: string;
  robots?: string;
}

const STATIC_META: Record<string, { title: string; description: string; robots?: string }> = {
  '/': {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
  '/pricing': {
    title: 'Pricing — PDFQuill',
    description: 'PDFQuill is free during beta with local browser-based processing for PDFs and images.',
  },
  '/solutions': {
    title: 'Solutions — PDFQuill',
    description: 'See how students, teams, and professionals use PDFQuill to merge, compress, OCR, and convert documents locally.',
  },
  '/download': {
    title: 'Download desktop app — PDFQuill',
    description: 'Download PDFQuill for Windows, macOS, or Linux with offline OCR, background removal, and unlimited local runs.',
  },
  '/docs': {
    title: 'Documentation — PDFQuill',
    description: 'Guides and reference documentation for all 23 PDFQuill PDF, image, and OCR tools.',
  },
  '/get-started': {
    title: 'Get started — PDFQuill',
    description: 'Quick tutorials to start merging, splitting, compressing, and converting PDFs locally with PDFQuill.',
  },
  '/privacy': {
    title: 'Privacy policy — PDFQuill',
    description: 'How PDFQuill handles your files locally in the browser and what limited features contact a server.',
  },
  '/terms': {
    title: 'Terms of use — PDFQuill',
    description: 'Terms of use for PDFQuill, a free browser-based PDF and image toolkit.',
  },
  '/login': {
    title: 'Log in — PDFQuill',
    description: 'Sign in with Google to unlock higher daily limits and account-gated PDFQuill tools.',
    robots: 'noindex, follow',
  },
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function getRouteMeta(pathname: string, view: string, activeTool: string | null): RouteMeta {
  const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname || '/';

  if (view === 'not-found') {
    return {
      title: `Page not found — ${SITE_NAME}`,
      description: 'The requested PDFQuill page was not found. Search all 23 PDF and image tools instead.',
      canonicalPath: '/',
      robots: 'noindex, follow',
    };
  }

  if (activeTool) {
    const tool = getToolById(activeTool);
    if (tool) {
      const privacySuffix = tool.usesServerEndpoint
        ? ' Runs via /api/pdf_to_md (4.5 MB max).'
        : ' Runs locally in your browser.';
      return {
        title: `${tool.label} — Free online tool | ${SITE_NAME}`,
        description: `${tool.description}${privacySuffix}`,
        canonicalPath: `/tool/${tool.id}`,
      };
    }
  }

  const staticEntry = STATIC_META[clean] ?? STATIC_META['/'];
  return {
    title: staticEntry.title,
    description: staticEntry.description,
    canonicalPath: clean in STATIC_META ? clean : '/',
    robots: staticEntry.robots,
  };
}

export function applyRouteSeo(pathname: string, view: string, activeTool: string | null) {
  if (typeof document === 'undefined') return;
  const meta = getRouteMeta(pathname, view, activeTool);
  const canonicalUrl = `${SITE_URL}${meta.canonicalPath}`;

  document.title = meta.title;
  upsertCanonical(canonicalUrl);
  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', meta.robots ?? 'index, follow');

  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:site_name', SITE_NAME);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:image', DEFAULT_OG_IMAGE);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:url', canonicalUrl);
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', DEFAULT_OG_IMAGE);
}
