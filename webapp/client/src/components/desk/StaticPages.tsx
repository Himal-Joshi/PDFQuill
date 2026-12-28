import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CloudUpload,
  FileText,
  Keyboard,
  Laptop,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import {
  DESK_TOOLS,
  POPULAR_TOOL_IDS,
  getToolById,
  type DeskTool,
  type ToolId,
} from '../../data/tools';
import { auth, googleProvider } from '../../lib/firebase';
import { ToolSheet } from './ToolSheet';

const GITHUB_URL = 'https://github.com/Himal-Joshi/PDFQuill';
const BUY_ME_MOMO_URL = 'https://buymemomo.com/Himal_Joshi';

const LOCAL_TOOL_COUNT = DESK_TOOLS.filter((t) => !t.usesServerEndpoint).length;
const TOTAL_TOOL_COUNT = DESK_TOOLS.length;

const OCR_LANGUAGE_NAMES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Italian',
  'Portuguese',
  'Nepali',
  'Hindi',
  'Chinese (Simplified)',
  'Chinese (Traditional)',
  'Japanese',
  'Korean',
  'Arabic',
  'Russian',
  'Thai',
  'Vietnamese',
  'Polish',
  'Turkish',
  'Dutch',
  'Swedish',
] as const;

const PAGE_CONTAINER =
  'mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6 sm:py-14 lg:px-8';

function getFirebaseErrorMessage(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code: unknown }).code);
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Sign-in popup closed before finishing. Click below whenever you want to try again.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while contacting Google sign-in. Check your connection and retry.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'This domain is not authorized for Google sign-in yet. Check the Firebase Auth settings.';
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'Could not sign in with Google. Please try again.';
}

function BuyMeMomoPill({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href={BUY_ME_MOMO_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-paper)] border border-[#c9d1cf] bg-white text-[#101426] shadow-[0_1px_0_#c9d1cf] transition-colors hover:bg-[#f6f8f7] motion-reduce:transition-none ${
        compact ? 'px-3.5 py-2 text-sm' : 'px-4 py-2.5 text-base'
      }`}
    >
      <img
        src="https://buymemomo.com/logo.png"
        alt=""
        width={compact ? 20 : 24}
        height={compact ? 20 : 24}
        className={compact ? 'h-5 w-5 object-contain' : 'h-6 w-6 object-contain'}
        onError={(e) => {
          e.currentTarget.style.display = 'none';
        }}
      />
      <span className="inline-flex items-baseline leading-none whitespace-nowrap">
        <span className="font-bold tracking-tight text-[#101426]">BuyMe</span>
        <span className="ml-[1px] font-bold tracking-tight text-[#b42318]">Momo</span>
      </span>
    </a>
  );
}

function PageHeaderBlock({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <header className="max-w-[760px]">
      <p className="text-sm font-semibold text-[var(--ink-primary)]">{eyebrow}</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
        {title}
      </h1>
      <p className="mt-3 text-base leading-relaxed text-[var(--ink-muted)]">
        {description}
      </p>
      {children}
    </header>
  );
}

function ToolActionButton({
  tool,
  onSelectTool,
  label,
}: {
  tool: DeskTool;
  onSelectTool?: (toolId: ToolId) => void;
  label?: string;
}) {
  const [hovered, setHovered] = useState(false);

  if (!onSelectTool) {
    return (
      <span className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-btn)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-3 py-2 text-sm font-medium text-[var(--ink-text)]">
        <ToolSheet toolId={tool.id} size="sm" className="h-7 w-6 shrink-0" />
        <span>{label ?? tool.label}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelectTool(tool.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      className="desk-btn desk-btn-secondary h-auto min-h-[44px] justify-start px-3 py-2 text-left"
    >
      <ToolSheet
        toolId={tool.id}
        active={hovered}
        size="sm"
        className="h-7 w-6 shrink-0"
      />
      <span>{label ?? tool.label}</span>
      <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-[var(--ink-subtle)]" aria-hidden="true" />
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. PricingView                                                             */
/* -------------------------------------------------------------------------- */

export interface PricingViewProps {
  user: { email: string; token: string } | null;
  onNavigate?: (path: string) => void;
}

export function PricingView({ user, onNavigate }: PricingViewProps) {
  const tiers = [
    {
      id: 'guest',
      name: 'Free guest',
      price: '$0',
      limit: '2 runs/day',
      summary: 'Open PDFQuill and run core tools in your browser with no account.',
      icon: FileText,
      features: [
        'Merge, split (all or range), compress, rotate, organize, page numbers, flatten, and lock',
        'Images to PDF, PDF to image, HTML to PDF, SVG to PNG, and image format tools',
        'Background remover and PDF to Markdown (up to 4.5 MB)',
        '22 of 23 tools run locally in your browser',
      ],
    },
    {
      id: 'account',
      name: 'Free signed-in account',
      price: '$0',
      limit: '10 runs/day',
      summary: 'Sign in with Google to raise the daily browser cap and unlock extra tools.',
      icon: UserCheck,
      features: [
        'Everything in Free guest',
        'Raises daily browser limit from 2 to 10 runs',
        'Unlocks Watermark PDF (text or image stamp)',
        'Unlocks OCR (make searchable & extract text, tables, QR)',
        'Unlocks Unlock PDF and Split color vs. B&W mode',
      ],
    },
    {
      id: 'desktop',
      name: 'Desktop offline',
      price: '$0',
      limit: 'Unlimited local runs',
      summary: 'Run PDFQuill natively on your machine with bundled assets and no daily cap.',
      icon: Laptop,
      features: [
        'No daily run limit and no sign-in needed for local tasks',
        'Bundled pdf.js and background-removal assets for offline use',
        'Runs directly on your computer with local file dialogs',
        'Open-source builds available from the GitHub repository',
      ],
    },
  ] as const;

  return (
    <section className={PAGE_CONTAINER}>
      <PageHeaderBlock
        eyebrow="Pricing"
        title="Free during beta, with clear daily limits."
        description="PDFQuill does not charge for anything right now. The limits below reflect what the app actually enforces today — no hidden paywalls or mock checkout buttons."
      >
        <div className="mt-5 inline-flex items-start gap-2.5 border-l-[3px] border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] px-4 py-3 text-sm text-[var(--ink-text)]">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
          <p>
            <strong>Beta notice:</strong> Paid Pro and Enterprise plans are not billed yet.
            Enjoy the current web and desktop builds for free.
          </p>
        </div>
      </PageHeaderBlock>

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        {tiers.map((tier) => {
          const Icon = tier.icon;
          const isCurrent =
            (tier.id === 'account' && Boolean(user)) ||
            (tier.id === 'guest' && !user);

          return (
            <article key={tier.id} className="paper-sheet flex flex-col p-6">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] text-[var(--ink-primary)]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                {isCurrent && (
                  <span className="rounded-[var(--radius-paper)] border border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--ink-primary)]">
                    Current tier
                  </span>
                )}
              </div>

              <h2 className="mt-4 font-display text-xl font-bold text-[var(--ink-text)]">
                {tier.name}
              </h2>
              <div className="mt-2 flex items-baseline gap-2.5">
                <span className="font-display text-3xl font-bold text-[var(--ink-text)] tabular-nums">
                  {tier.price}
                </span>
                <span className="text-sm font-semibold text-[var(--ink-primary)] tabular-nums">
                  {tier.limit}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                {tier.summary}
              </p>

              <ul className="mt-5 flex-1 space-y-2.5 border-t border-[var(--desk-rule)] pt-4">
                {tier.features.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-[var(--ink-muted)]">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-6">
                {tier.id === 'guest' && (
                  <button
                    type="button"
                    onClick={() => onNavigate?.('/')}
                    className="desk-btn desk-btn-secondary w-full"
                  >
                    <span>Open tools</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                {tier.id === 'account' &&
                  (user ? (
                    <p className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-btn)] border border-[var(--desk-rule)] bg-[var(--paper-tint)] px-3 text-sm font-medium text-[var(--ink-text)]">
                      Signed in as {user.email}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate?.('/login')}
                      className="desk-btn desk-btn-primary w-full"
                    >
                      <span>Sign in with Google</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ))}
                {tier.id === 'desktop' && (
                  <a
                    href={GITHUB_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="desk-btn desk-btn-secondary w-full"
                  >
                    <span>View source on GitHub</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="paper-sheet p-6">
          <h2 className="font-display text-lg font-bold text-[var(--ink-text)]">
            What about Pro and Enterprise?
          </h2>
          <p className="mt-2 max-w-[68ch] text-sm leading-relaxed text-[var(--ink-muted)]">
            Billing, team accounts, SSO, and hosted API access are not available yet.
            If you need a higher cap today, run the open-source desktop build locally
            for unlimited offline runs.
          </p>
        </div>

        <div className="paper-sheet flex flex-col justify-between gap-4 p-6 lg:w-[340px]">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--ink-text)]">
              Support PDFQuill
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">
              PDFQuill is maintained for free with no ads. If it saved you time, you can
              chip in on BuyMeMomo.
            </p>
          </div>
          <div>
            <BuyMeMomoPill />
          </div>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. SolutionsView                                                           */
/* -------------------------------------------------------------------------- */

export interface SolutionsViewProps {
  onSelectTool?: (toolId: ToolId) => void;
}

const WORKFLOW_GROUPS: {
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  steps: string[];
  toolIds: ToolId[];
}[] = [
  {
    id: 'students',
    eyebrow: 'Workflow 1',
    title: 'Students & researchers',
    summary:
      'Turn lecture scans, lab packets, and reading lists into compact, searchable files you can actually quote and submit.',
    steps: [
      'Combine weekly handouts or appendix PDFs in exact chapter order.',
      'Shrink oversized submissions before hitting course-portal upload limits.',
      'Pull selectable text, tables (CSV), or Markdown from papers and scans.',
    ],
    toolIds: ['merge', 'compress', 'ocr-extract', 'pdf-to-markdown', 'page-numbers'],
  },
  {
    id: 'contracts',
    eyebrow: 'Workflow 2',
    title: 'Teams & contracts',
    summary:
      'Prepare agreements for review, lock sensitive packets with AES-256 encryption, and flatten signed forms so fields stay put.',
    steps: [
      'Stamp a draft or confidential watermark across every page before circulation.',
      'Extract only the signature pages or separate color exhibits from B&W text.',
      'Encrypt outbound files with a password, or unlock documents you already have access to.',
    ],
    toolIds: ['protect-pdf', 'unlock-pdf', 'watermark', 'flatten-pdf', 'split', 'organize'],
  },
  {
    id: 'designers',
    eyebrow: 'Workflow 3',
    title: 'Designers & web assets',
    summary:
      'Clean up portraits, rasterize vector marks, and shrink images for the web without leaving your browser.',
    steps: [
      'Cut out image backgrounds locally to export transparent PNGs.',
      'Convert JPG/PNG sets to compact WebP or dial down dimensions for faster page loads.',
      'Rasterize SVG icons at up to 5× scale or pack proofs into one review PDF.',
    ],
    toolIds: ['remove-bg', 'image-to-webp', 'compress-image', 'svg-to-png', 'convert', 'pdf-to-image'],
  },
];

export function SolutionsView({ onSelectTool }: SolutionsViewProps) {
  return (
    <section className={PAGE_CONTAINER}>
      <PageHeaderBlock
        eyebrow="Solutions"
        title="Practical workflows built from the tools already on the desk."
        description="Pick a workflow below to jump straight into the matching tools — no separate accounts, plugins, or templates required."
      />

      <div className="mt-8 space-y-5">
        {WORKFLOW_GROUPS.map((workflow) => (
          <article key={workflow.id} className="paper-sheet p-6 sm:p-7">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,380px)]">
              <div>
                <p className="text-sm font-semibold text-[var(--ink-primary)]">
                  {workflow.eyebrow}
                </p>
                <h2 className="mt-1 font-display text-2xl font-bold text-[var(--ink-text)]">
                  {workflow.title}
                </h2>
                <p className="mt-2.5 max-w-[60ch] text-base leading-relaxed text-[var(--ink-muted)]">
                  {workflow.summary}
                </p>
                <ul className="mt-4 space-y-2 border-t border-[var(--desk-rule)] pt-4">
                  {workflow.steps.map((step) => (
                    <li
                      key={step}
                      className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--ink-muted)]"
                    >
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]"
                        aria-hidden="true"
                      />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-col gap-2 lg:border-l lg:border-[var(--desk-rule)] lg:pl-6">
                <p className="text-sm font-semibold text-[var(--ink-text)]">
                  Jump to a tool
                </p>
                <div className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  {workflow.toolIds.map((toolId) => {
                    const tool = getToolById(toolId);
                    if (!tool) return null;
                    return (
                      <ToolActionButton
                        key={tool.id}
                        tool={tool}
                        onSelectTool={onSelectTool}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. PrivacyView                                                             */
/* -------------------------------------------------------------------------- */

export function PrivacyView() {
  return (
    <section className={PAGE_CONTAINER}>
      <PageHeaderBlock
        eyebrow="Privacy policy"
        title="How PDFQuill handles your files and browser data."
        description={`PDFQuill is built to keep document processing on your own device wherever possible. ${LOCAL_TOOL_COUNT} of ${TOTAL_TOOL_COUNT} tools run entirely inside your browser with zero file uploads.`}
      />

      <div className="mt-8 max-w-[820px] space-y-5">
        <div className="paper-sheet p-6">
          <div className="flex items-start gap-3">
            <ShieldCheck
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ink-primary)]"
              aria-hidden="true"
            />
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
                1. Local browser processing ({LOCAL_TOOL_COUNT} of {TOTAL_TOOL_COUNT} tools)
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                When you merge, split, compress, rotate, watermark, number, organize,
                flatten, lock, unlock, convert images, rasterize SVGs, convert HTML,
                run OCR, or remove backgrounds, all reading and writing happens in your
                browser using JavaScript and WebAssembly. Your source files are not
                uploaded to a PDFQuill backend and are never saved on our servers.
              </p>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                On the web app, heavy browser helpers (such as the pdf.js worker, OCR
                language files, and the background-removal model) may be downloaded on
                first use and cached by your browser. Your documents stay local while
                those tools run. In the desktop app, those assets are bundled offline.
              </p>
            </div>
          </div>
        </div>

        <div className="paper-sheet border-l-[3px] border-l-[var(--pencil-red)] p-6">
          <div className="flex items-start gap-3">
            <CloudUpload
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--pencil-red-text)]"
              aria-hidden="true"
            />
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
                2. The one server exception: PDF to Markdown
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                Unlike the other {LOCAL_TOOL_COUNT} tools,{' '}
                <strong className="text-[var(--ink-text)]">PDF to Markdown</strong> sends
                your chosen PDF (up to 4.5 MB, base64-encoded JSON) to the app&apos;s{' '}
                <code className="rounded-[3px] bg-[var(--paper-tint)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-text)]">
                  /api/pdf_to_md
                </code>{' '}
                endpoint solely to parse the document and return Markdown text. Do not
                use PDF to Markdown with files you cannot send over the network; every
                other PDFQuill tool keeps your file strictly on your device.
              </p>
            </div>
          </div>
        </div>

        <div className="paper-sheet p-6">
          <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
            3. Browser storage (localStorage)
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            PDFQuill does not set advertising cookies or run third-party ad trackers. It
            stores only a small set of functional keys in your browser&apos;s{' '}
            <code className="rounded-[3px] bg-[var(--paper-tint)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-text)]">
              localStorage
            </code>
            :
          </p>
          <ul className="mt-3 space-y-2 text-sm text-[var(--ink-muted)]">
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
              <span>
                <code className="rounded-[3px] bg-[var(--paper-tint)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-text)]">
                  theme
                </code>{' '}
                — remembers your light or dark mode choice.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
              <span>
                <code className="rounded-[3px] bg-[var(--paper-tint)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-text)]">
                  pdfquill_usage_YYYY-MM-DD
                </code>{' '}
                — tracks your daily run count in the browser (2 for guests, 10 when
                signed in).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
              <span>
                <code className="rounded-[3px] bg-[var(--paper-tint)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-text)]">
                  user
                </code>{' '}
                — stores basic signed-in session state (email and token) only if you
                choose to sign in; cleared on log out.
              </span>
            </li>
          </ul>
        </div>

        <div className="paper-sheet p-6">
          <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
            4. Optional Google sign-in (Firebase Auth)
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            Signing in is optional. If you click Log in with Google, authentication runs
            through Firebase Auth via a Google popup. PDFQuill receives your email
            address and ID token solely to recognize your signed-in state, raise the
            daily browser limit from 2 to 10 runs, and unlock Watermark, OCR, Unlock, and
            Split color vs. B&amp;W mode.
          </p>
        </div>

        <div className="paper-sheet p-6">
          <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
            5. Open-source audit &amp; questions
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            You can inspect how each tool handles files in the public repository on{' '}
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--ink-primary)] underline decoration-[var(--ink-primary)] underline-offset-2"
            >
              GitHub
            </a>
            . Open an issue there if you spot a privacy issue or have a question.
          </p>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. TermsView                                                               */
/* -------------------------------------------------------------------------- */

export function TermsView() {
  return (
    <section className={PAGE_CONTAINER}>
      <PageHeaderBlock
        eyebrow="Terms of service"
        title="Plain terms for using PDFQuill."
        description="PDFQuill is provided free in beta as an open-source utility. By using the web or desktop app, you agree to the short terms below."
      />

      <div className="mt-8 max-w-[820px] space-y-5">
        <article className="paper-sheet p-6">
          <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
            1. Free beta service
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            PDFQuill is currently offered free of charge with daily browser limits (2
            runs/day for guests, 10 runs/day when signed in) and unlimited local runs on
            the desktop app. Features, tool availability, and usage limits may change as
            the project evolves.
          </p>
        </article>

        <article className="paper-sheet p-6">
          <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
            2. Responsibility for your documents
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            You are responsible for the files you open, modify, unlock, or convert with
            PDFQuill, and for ensuring you have the legal right to process them. Do not
            use the service for unlawful activity or to handle malicious files. Always
            keep backups of important originals before deleting pages, compressing,
            flattening, or encrypting a document.
          </p>
        </article>

        <article className="paper-sheet p-6">
          <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
            3. Open-source &amp; &ldquo;as is&rdquo; notice
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
            PDFQuill is provided &ldquo;as is&rdquo; without warranties of any kind,
            express or implied, including fitness for a particular purpose, uninterrupted
            availability, or guaranteed OCR/layout accuracy. We are not liable for data
            loss or indirect damages arising from use of the tools.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
            Source code, license details, and issue tracking live at{' '}
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[var(--ink-primary)] underline decoration-[var(--ink-primary)] underline-offset-2"
            >
              <span>github.com/Himal-Joshi/PDFQuill</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            .
          </p>
        </article>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. LoginView                                                               */
/* -------------------------------------------------------------------------- */

export interface LoginViewProps {
  onLogin: (user: { email: string; token: string }) => void;
}

export function LoginView({ onLogin }: LoginViewProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleLogin = async () => {
    try {
      setIsLoading(true);
      setError('');
      const credential = await signInWithPopup(auth, googleProvider);
      const email = credential.user.email;
      if (!email) {
        throw new Error('Google sign-in did not return an email address.');
      }
      const token = await credential.user.getIdToken();
      onLogin({ email, token });
    } catch (err: unknown) {
      setError(getFirebaseErrorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section className={PAGE_CONTAINER}>
      <div className="paper-sheet max-w-[480px] p-6 sm:p-8">
        <p className="text-sm font-semibold text-[var(--ink-primary)]">Account</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--ink-text)]">
          Sign in to PDFQuill
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[var(--ink-muted)]">
          Signing in is free and optional. Your local PDFs stay on your device — Google
          sign-in only raises browser limits and unlocks gated tools.
        </p>

        <ul className="mt-5 space-y-2 border-t border-b border-[var(--desk-rule)] py-4 text-sm text-[var(--ink-muted)]">
          <li className="flex items-start gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
            <span>Raises your daily browser limit from 2 to 10 runs</span>
          </li>
          <li className="flex items-start gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
            <span>Unlocks Watermark PDF, OCR tools, and Unlock PDF</span>
          </li>
          <li className="flex items-start gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
            <span>Unlocks Split PDF color vs. B&amp;W separation</span>
          </li>
        </ul>

        {error && (
          <div
            role="alert"
            className="mt-5 border-l-[3px] border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--pencil-red-text)]"
          >
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={isLoading}
          className="desk-btn desk-btn-secondary mt-5 w-full justify-center"
        >
          {isLoading ? (
            <>
              <Loader2
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              <span>Signing in with Google...</span>
            </>
          ) : (
            <>
              <svg
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  fill="#4285F4"
                />
                <path
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  fill="#34A853"
                />
                <path
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  fill="#EA4335"
                />
              </svg>
              <span>Log in with Google</span>
            </>
          )}
        </button>

        <p className="mt-4 text-xs leading-relaxed text-[var(--ink-subtle)]">
          Using the desktop app offline? You already have unlimited local runs without
          signing in.
        </p>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. DocsView                                                                */
/* -------------------------------------------------------------------------- */

export interface DocsViewProps {
  onSelectTool?: (toolId: ToolId) => void;
}

interface DocSection {
  id: string;
  title: string;
  summary: string;
  toolIds: ToolId[];
  keywords: string[];
  bullets: string[];
  callout?: {
    tone: 'info' | 'warning';
    text: string;
  };
  extra?: 'languages' | 'shortcuts' | 'limits';
}

const DOC_SECTIONS: DocSection[] = [
  {
    id: 'quick-start',
    title: 'Quick start',
    summary:
      'Start from any tool on the home desk or drop files straight onto the sheet area — PDFQuill narrows the choices to tools that accept your file type.',
    toolIds: [],
    keywords: ['start', 'begin', 'upload', 'drop', 'basics', 'overview', '23 tools'],
    bullets: [
      `Browse all ${TOTAL_TOOL_COUNT} tools grouped into Edit & organize, Convert & compress, and AI & extraction.`,
      'Drop one or more PDFs, images, SVGs, or HTML files directly on the desk to filter matching tools automatically.',
      'Configure tool options, run locally in your browser, and download the output (single file or ZIP bundle).',
      'Press / anywhere outside an input to jump to tool search, or Esc to dismiss dialogs and clear search.',
    ],
  },
  {
    id: 'privacy-local',
    title: 'Privacy & local processing',
    summary:
      `${LOCAL_TOOL_COUNT} of ${TOTAL_TOOL_COUNT} tools run 100% locally in your browser with JavaScript and WebAssembly. Your documents are never uploaded to a server for those tools.`,
    toolIds: ['pdf-to-markdown'],
    keywords: ['privacy', 'local', 'wasm', 'offline', 'server', 'api', 'pdf_to_md', 'limits', 'daily', 'sign in'],
    bullets: [
      'Core PDF and image tools execute directly in browser memory using pdf-lib, pdf.js, qpdf-run, Tesseract.js, and on-device image models.',
      'Web daily limits: 2 runs/day as a guest, 10 runs/day when signed in with Google. The desktop app has unlimited local runs.',
      'Free sign-in unlocks Watermark PDF, OCR — make searchable, OCR — extract text, Unlock PDF, and Split PDF color vs. B&W mode.',
    ],
    callout: {
      tone: 'warning',
      text: 'Server exception: PDF to Markdown sends the selected PDF (up to 4.5 MB) to /api/pdf_to_md solely to parse it and return Markdown text. Every other tool stays strictly on your device.',
    },
    extra: 'limits',
  },
  {
    id: 'merging',
    title: 'Merging PDFs',
    summary:
      'Combine two or more PDFs into one document in the exact order you set, with live previews and reversible removal.',
    toolIds: ['merge'],
    keywords: ['merge', 'combine', 'join', 'preview', 'reorder', 'drag', 'arrow', 'crumple', 'undo', 'cancel', 'filename'],
    bullets: [
      'Each queued PDF shows a live page-1 thumbnail preview; click a thumbnail to open a sharper preview sheet.',
      'Reorder documents by dragging rows with the grip handle or using the Up and Down arrow buttons (keyboard-friendly).',
      'Removing a file plays a quick crumple exit and shows a 5-second Undo toast so accidental removals are easy to restore.',
      'Set a custom output file name before merging, track progress in the processing tray, and cancel a running merge at any time.',
    ],
  },
  {
    id: 'splitting',
    title: 'Splitting & extracting',
    summary:
      'Break a PDF into single-page PDFs, pull out a custom page range, or separate color pages from black-and-white sheets.',
    toolIds: ['split'],
    keywords: ['split', 'extract', 'range', 'color', 'bw', 'black and white', 'zip', 'pages'],
    bullets: [
      'All pages: exports each page as its own PDF inside a single ZIP archive.',
      'Page range: enter comma-separated pages or ranges such as 1-3, 5 to create one extracted PDF.',
      'Color vs. B&W: scans low-resolution page previews for colored pixels and exports separate Color_Pages.pdf and B&W outputs (requires free sign-in).',
    ],
  },
  {
    id: 'organizing',
    title: 'Organizing, rotating, page numbers & flattening',
    summary:
      'Adjust page order, fix sideways scans, add bottom-center page numbers, or lock interactive form fields into flat image pages.',
    toolIds: ['organize', 'rotate', 'page-numbers', 'flatten-pdf'],
    keywords: ['organize', 'reorder', 'delete', 'rotate', '90', '180', '270', 'page numbers', 'flatten', 'forms', 'annotations'],
    bullets: [
      'Organize pages: rearrange page thumbnails or delete selected pages with a sequence.',
      'Rotate PDF: turn all pages or a specific page range clockwise by 90°, 180°, or 270°.',
      'Page numbers: stamp clean page numbers centered along the bottom margin of each page.',
      'Flatten PDF: rasterizes pages at 2× scale into flat images so forms, annotations, and layers cannot be edited.',
    ],
  },
  {
    id: 'security',
    title: 'Watermarking & password lock/unlock',
    summary:
      'Stamp ownership marks across pages, encrypt PDFs with AES-256, or strip a password when you already know it.',
    toolIds: ['watermark', 'protect-pdf', 'unlock-pdf'],
    keywords: ['watermark', 'stamp', 'draft', 'logo', 'lock', 'protect', 'encrypt', 'aes-256', 'aes', 'password', 'unlock', 'decrypt'],
    bullets: [
      'Watermark PDF (free sign-in): place a text watermark or scaled image watermark centered across every page.',
      'Lock PDF: encrypts your file with AES-256 protection using qpdf-run WebAssembly right in the browser.',
      'Unlock PDF (free sign-in): removes password protection from a PDF once you provide its valid password.',
    ],
  },
  {
    id: 'compressing',
    title: 'Compressing PDFs & images',
    summary:
      'Trim oversized email attachments and web photos using adjustable quality and resolution controls.',
    toolIds: ['compress', 'compress-image'],
    keywords: ['compress', 'shrink', 'smaller', 'size', 'quality', 'scale', 'low', 'medium', 'high', 'jpeg'],
    bullets: [
      'Compress PDF offers Low (2× scale, 0.9 JPEG quality), Medium (1.5×, 0.7), and High (1×, 0.5) compression presets.',
      'Compress image supports multiple PNG, JPG, or WebP files with quality and dimension scale sliders.',
    ],
  },
  {
    id: 'conversions',
    title: 'Format conversions',
    summary:
      'Move documents and graphics between PDF, PNG, JPG, WebP, SVG, HTML, and Markdown formats.',
    toolIds: [
      'convert',
      'pdf-to-image',
      'html-to-pdf',
      'svg-to-png',
      'pdf-to-markdown',
      'jpg-to-png',
      'png-to-jpg',
      'image-to-webp',
      'webp-to-jpg',
    ],
    keywords: [
      'convert',
      'images to pdf',
      'pdf to image',
      'html',
      'svg',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'markdown',
      'md',
      '5x',
    ],
    bullets: [
      'Images to PDF packs multiple PNG, JPG, or WebP images into a single PDF document.',
      'PDF to image renders each page to a high-resolution PNG (2× scale) locally.',
      'HTML to PDF turns an uploaded .html/.htm file or pasted markup into a formatted PDF via html2pdf.js.',
      'SVG to PNG rasterizes vector files into PNGs at up to 5× scale; supports multiple files.',
      'PDF to Markdown parses a PDF up to 4.5 MB into structured Markdown via /api/pdf_to_md (server exception).',
      'JPG to PNG, PNG to JPG (white background), Convert to WebP, and WebP to JPG convert single or batched images locally.',
    ],
  },
  {
    id: 'ocr-ai',
    title: 'OCR & background remover',
    summary:
      'Recognize text in 20 languages from scanned PDFs and cut out image subjects locally with on-device AI.',
    toolIds: ['ocr', 'ocr-extract', 'remove-bg'],
    keywords: ['ocr', 'scan', 'tesseract', 'languages', 'table', 'csv', 'qr', 'background', 'remove', 'cutout', 'ai', '40 mb', 'model'],
    bullets: [
      'OCR — make searchable (free sign-in): renders scanned pages (~300 DPI) and embeds a selectable text layer using Tesseract.js.',
      'OCR — extract text (free sign-in): extracts text with confidence scoring, optional table-to-CSV export, and QR code detection.',
      'Background remover: runs an on-device AI model (~40 MB download cached by your browser on first run, or bundled offline in the desktop app) and exports transparent PNGs (ZIP for multiple images).',
    ],
    extra: 'languages',
  },
  {
    id: 'shortcuts',
    title: 'Keyboard shortcuts',
    summary: 'Quick keys for finding tools and dismissing open panels without reaching for the mouse.',
    toolIds: [],
    keywords: ['keyboard', 'shortcut', 'slash', 'esc', 'escape', 'accessibility', 'a11y'],
    bullets: [
      'All primary controls meet 44 px minimum target height and display high-contrast focus outlines.',
      'In Merge PDF, use the Up and Down buttons on any row to reorder files without dragging.',
    ],
    extra: 'shortcuts',
  },
];

function toolMatchesQuery(tool: DeskTool | undefined, q: string): boolean {
  if (!tool) return false;
  const hay = `${tool.label} ${tool.shortLabel} ${tool.description} ${tool.id} ${tool.keywords.join(' ')}`.toLowerCase();
  return hay.includes(q);
}

export function DocsView({ onSelectTool }: DocsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(DOC_SECTIONS[0].id);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return DOC_SECTIONS;
    const terms = q.split(/\s+/).filter(Boolean);
    return DOC_SECTIONS.filter((section) => {
      const text = `${section.title} ${section.summary} ${section.bullets.join(' ')} ${section.keywords.join(' ')}`.toLowerCase();
      const tools = section.toolIds.map((id) => getToolById(id));
      return terms.every(
        (term) =>
          text.includes(term) || tools.some((tool) => toolMatchesQuery(tool, term)),
      );
    });
  }, [searchQuery]);

  const activeSection =
    filteredSections.find((s) => s.id === selectedId) ?? filteredSections[0] ?? null;

  return (
    <section className={PAGE_CONTAINER}>
      <PageHeaderBlock
        eyebrow="Documentation"
        title={`Reference for all ${TOTAL_TOOL_COUNT} tools.`}
        description="Accurate limits, local-processing notes, and step-by-step usage details matching the live PDFQuill build."
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start">
        <aside aria-label="Documentation topics" className="paper-sheet p-4">
          <label htmlFor="docs-search-input" className="sr-only">
            Search documentation
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-subtle)]"
              aria-hidden="true"
            />
            <input
              id="docs-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  setSearchQuery('');
                }
              }}
              placeholder="Search tools or topics..."
              className="desk-input pr-11 pl-9 text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear documentation search"
                className="absolute top-1/2 right-0 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-muted)] hover:text-[var(--ink-text)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <p className="mt-3 text-xs font-medium text-[var(--ink-subtle)] tabular-nums">
            {filteredSections.length} of {DOC_SECTIONS.length} topics · {TOTAL_TOOL_COUNT} tools covered
          </p>

          <nav className="mt-2 flex flex-col gap-1">
            {filteredSections.map((section) => {
              const isSelected = activeSection?.id === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setSelectedId(section.id)}
                  aria-current={isSelected ? 'page' : undefined}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-paper)] border-l-[3px] px-3 py-2 text-left text-sm transition-colors motion-reduce:transition-none ${
                    isSelected
                      ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] font-semibold text-[var(--ink-text)]'
                      : 'border-transparent font-medium text-[var(--ink-muted)] hover:bg-[var(--paper-tint)] hover:text-[var(--ink-text)]'
                  }`}
                >
                  <span className="leading-snug">{section.title}</span>
                  {section.toolIds.length > 0 && (
                    <span className="shrink-0 text-xs text-[var(--ink-subtle)] tabular-nums">
                      {section.toolIds.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0">
          {!activeSection ? (
            <div className="paper-sheet flex flex-wrap items-center justify-between gap-3 p-6">
              <p className="text-sm text-[var(--ink-muted)]">
                No documentation topics match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="desk-btn desk-btn-secondary"
              >
                Clear search
              </button>
            </div>
          ) : (
            <article className="paper-sheet p-6 sm:p-8">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
                <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Reference</span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-bold text-[var(--ink-text)] sm:text-3xl">
                {activeSection.title}
              </h2>
              <p className="mt-3 max-w-[68ch] text-base leading-relaxed text-[var(--ink-muted)]">
                {activeSection.summary}
              </p>

              {activeSection.callout && (
                <div
                  className={`mt-5 border-l-[3px] px-4 py-3 text-sm leading-relaxed ${
                    activeSection.callout.tone === 'warning'
                      ? 'border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] text-[var(--pencil-red-text)]'
                      : 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] text-[var(--ink-text)]'
                  }`}
                >
                  {activeSection.callout.text}
                </div>
              )}

              <ul className="mt-6 space-y-3 border-t border-[var(--desk-rule)] pt-5">
                {activeSection.bullets.map((bullet) => (
                  <li
                    key={bullet}
                    className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--ink-muted)]"
                  >
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink-primary)]"
                      aria-hidden="true"
                    />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>

              {activeSection.extra === 'limits' && (
                <div className="mt-6 overflow-x-auto border-t border-[var(--desk-rule)] pt-5">
                  <table className="w-full min-w-[420px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--desk-rule)] text-[var(--ink-text)]">
                        <th className="py-2 pr-4 font-semibold">Mode</th>
                        <th className="py-2 pr-4 font-semibold">Daily limit</th>
                        <th className="py-2 font-semibold">Extra unlocks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--desk-rule)] text-[var(--ink-muted)]">
                      <tr>
                        <td className="py-2.5 pr-4 font-medium text-[var(--ink-text)]">
                          Web guest
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums">2 runs/day</td>
                        <td className="py-2.5">Core local tools &amp; PDF to Markdown</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4 font-medium text-[var(--ink-text)]">
                          Web signed-in
                        </td>
                        <td className="py-2.5 pr-4 tabular-nums">10 runs/day</td>
                        <td className="py-2.5">
                          Watermark, OCR, Unlock PDF, Split color/B&amp;W
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4 font-medium text-[var(--ink-text)]">
                          Desktop offline
                        </td>
                        <td className="py-2.5 pr-4">Unlimited</td>
                        <td className="py-2.5">Bundled local assets, no daily cap</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {activeSection.extra === 'languages' && (
                <div className="mt-6 border-t border-[var(--desk-rule)] pt-5">
                  <h3 className="font-display text-base font-bold text-[var(--ink-text)]">
                    Supported OCR languages ({OCR_LANGUAGE_NAMES.length})
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                    {OCR_LANGUAGE_NAMES.join(', ')}.
                  </p>
                </div>
              )}

              {activeSection.extra === 'shortcuts' && (
                <div className="mt-6 border-t border-[var(--desk-rule)] pt-5">
                  <div className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink-text)]">
                    <Keyboard className="h-4 w-4 text-[var(--ink-primary)]" aria-hidden="true" />
                    <span>Desk shortcuts</span>
                  </div>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-3.5 py-2.5 text-sm">
                      <span className="text-[var(--ink-muted)]">Focus tool search</span>
                      <kbd className="rounded-[4px] border border-[var(--paper-edge)] bg-[var(--paper)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--ink-text)]">
                        /
                      </kbd>
                    </div>
                    <div className="flex items-center justify-between gap-3 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-3.5 py-2.5 text-sm">
                      <span className="text-[var(--ink-muted)]">Dismiss dialog or clear search</span>
                      <kbd className="rounded-[4px] border border-[var(--paper-edge)] bg-[var(--paper)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--ink-text)]">
                        Esc
                      </kbd>
                    </div>
                  </div>
                </div>
              )}

              {activeSection.toolIds.length > 0 && (
                <div className="mt-6 border-t border-[var(--desk-rule)] pt-5">
                  <h3 className="font-display text-base font-bold text-[var(--ink-text)]">
                    Tools in this section
                  </h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {activeSection.toolIds.map((toolId) => {
                      const tool = getToolById(toolId);
                      if (!tool) return null;
                      return (
                        <div
                          key={tool.id}
                          className="flex flex-col justify-between gap-3 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper-tint)] p-4"
                        >
                          <div className="flex items-start gap-3">
                            <ToolSheet
                              toolId={tool.id}
                              size="sm"
                              className="shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-display text-sm font-bold text-[var(--ink-text)]">
                                  {tool.label}
                                </p>
                                {tool.requiresUser && (
                                  <span className="inline-flex items-center gap-1 rounded-[var(--radius-paper)] border border-[var(--paper-edge)] bg-[var(--paper)] px-1.5 py-0.5 text-xs font-medium text-[var(--ink-subtle)]">
                                    <Lock className="h-3 w-3" aria-hidden="true" />
                                    <span>Sign-in</span>
                                  </span>
                                )}
                                {tool.usesServerEndpoint && (
                                  <span className="inline-flex items-center gap-1 rounded-[var(--radius-paper)] border border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-1.5 py-0.5 text-xs font-medium text-[var(--pencil-red-text)]">
                                    <span>/api/pdf_to_md</span>
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                                {tool.description}
                              </p>
                            </div>
                          </div>
                          {onSelectTool && (
                            <button
                              type="button"
                              onClick={() => onSelectTool(tool.id)}
                              className="desk-btn desk-btn-secondary w-full justify-between text-sm"
                            >
                              <span>Open {tool.label}</span>
                              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          )}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. GetStartedView                                                          */
/* -------------------------------------------------------------------------- */

export interface GetStartedViewProps {
  onNavigate?: (path: string) => void;
  onSelectTool?: (toolId: ToolId) => void;
}

const GETTING_STARTED_STEPS = [
  {
    step: '1',
    title: 'Drop a file',
    body: 'Pick a tool from the desk or drop PDFs, images, SVGs, or HTML files directly on the page. PDFQuill filters to the tools that accept your format.',
  },
  {
    step: '2',
    title: 'Review & tweak',
    body: 'Inspect previews, reorder pages by drag or arrow keys, pick compression presets, enter a page range, or add a password before running.',
  },
  {
    step: '3',
    title: 'Download & Undo if needed',
    body: 'Save your finished PDF, PNG, WebP, Markdown, or ZIP directly. Removed a file by mistake in Merge? Hit Undo within 5 seconds to bring it back.',
  },
] as const;

export function GetStartedView({ onNavigate, onSelectTool }: GetStartedViewProps) {
  const popularTools = POPULAR_TOOL_IDS.map((id) => getToolById(id)).filter(
    (tool): tool is DeskTool => Boolean(tool),
  );

  return (
    <section className={PAGE_CONTAINER}>
      <PageHeaderBlock
        eyebrow="Get started"
        title="Three steps from raw file to finished document."
        description="No account required for core tools, no watermarks on free output, and 22 of 23 tools run directly in your browser."
      />

      <div className="mt-8 grid gap-5 md:grid-cols-3">
        {GETTING_STARTED_STEPS.map((item) => (
          <article key={item.step} className="paper-sheet flex flex-col p-6">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-paper)] bg-[var(--ink-primary)] font-display text-sm font-bold text-[var(--ink-primary-fg)] tabular-nums">
              {item.step}
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-[var(--ink-text)]">
              {item.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
              {item.body}
            </p>
          </article>
        ))}
      </div>

      <div className="paper-sheet mt-6 p-6 sm:p-7">
        <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
          Popular tools
        </h2>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          Jump straight into one of the five most-used tools on the desk.
        </p>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {popularTools.map((tool) => (
            <ToolActionButton
              key={tool.id}
              tool={tool}
              onSelectTool={onSelectTool}
            />
          ))}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/docs')}
            className="desk-btn desk-btn-primary"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>Read documentation</span>
          </button>
        )}
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="desk-btn desk-btn-secondary"
        >
          <span>View on GitHub</span>
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </a>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="desk-btn desk-btn-ghost"
          >
            <span>Back to desk</span>
          </button>
        )}
      </div>
    </section>
  );
}
