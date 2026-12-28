import { useState } from 'react';
import { Download, HardDrive, ShieldCheck, Zap } from 'lucide-react';

interface DownloadOption {
  label: string;
  sublabel: string;
  url: string;
  primary: boolean;
  badge: string;
}

interface PlatformCard {
  id: 'windows' | 'mac' | 'linux';
  name: string;
  tagline: string;
  description: string;
  downloads: DownloadOption[];
}

const PLATFORMS: PlatformCard[] = [
  {
    id: 'windows',
    name: 'Windows',
    tagline: 'Windows 10 / 11 (64-bit)',
    description:
      'Native Windows desktop build with bundled offline OCR and background removal assets.',
    downloads: [
      {
        label: 'Download setup (.exe)',
        sublabel: 'Recommended for Windows 10 & 11',
        url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_x64-setup.exe',
        primary: true,
        badge: 'Recommended',
      },
      {
        label: 'Download package (.msi)',
        sublabel: 'Windows Installer for IT / enterprise',
        url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_x64_en-US.msi',
        primary: false,
        badge: 'Enterprise',
      },
    ],
  },
  {
    id: 'mac',
    name: 'macOS',
    tagline: 'macOS 11.0 (Big Sur) or later',
    description:
      'Universal build optimized for Apple Silicon (M1/M2/M3/M4) and Intel Macs.',
    downloads: [
      {
        label: 'Apple Silicon (.dmg)',
        sublabel: 'Optimized for M1, M2, M3, M4 Macs',
        url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_universal.dmg',
        primary: true,
        badge: 'Universal',
      },
      {
        label: 'Intel Mac (.dmg)',
        sublabel: 'For Intel-based Mac computers',
        url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_x64.dmg',
        primary: false,
        badge: 'Intel x64',
      },
    ],
  },
  {
    id: 'linux',
    name: 'Linux',
    tagline: 'Ubuntu, Debian, Fedora, Arch',
    description:
      'Portable single-file AppImage and native Debian/Ubuntu .deb package.',
    downloads: [
      {
        label: 'AppImage (.AppImage)',
        sublabel: 'Universal single-file binary',
        url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_amd64.AppImage',
        primary: true,
        badge: 'Universal',
      },
      {
        label: 'Debian / Ubuntu (.deb)',
        sublabel: 'Native package for Debian, Ubuntu, Mint',
        url: 'https://github.com/Himal-Joshi/PDFQuill/releases/download/v0.1.0/PDFQuill_0.1.0_amd64.deb',
        primary: false,
        badge: 'Debian/Ubuntu',
      },
    ],
  },
];

export function DownloadView() {
  const [detectedOs] = useState<'windows' | 'mac' | 'linux'>(() => {
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent.toLowerCase();
      if (ua.includes('mac') || ua.includes('darwin')) return 'mac';
      if (ua.includes('linux')) return 'linux';
    }
    return 'windows';
  });

  return (
    <section className="space-y-8">
      <div className="max-w-2xl">
        <p className="text-sm font-semibold text-[var(--ink-primary)]">
          Desktop app · v0.1.0
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
          PDFQuill for desktop
        </h1>
        <p className="mt-3 text-base leading-relaxed text-[var(--ink-muted)]">
          Run PDFQuill offline with bundled OCR and AI models, native save dialogs, and no daily browser limit.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {PLATFORMS.map((platform) => {
          const isCurrent = platform.id === detectedOs;
          return (
            <article
              key={platform.id}
              className={[
                'paper-sheet flex flex-col p-5',
                isCurrent ? 'border-[var(--ink-primary)]' : '',
              ].join(' ')}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-bold text-[var(--ink-text)]">
                    {platform.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--ink-subtle)]">
                    {platform.tagline}
                  </p>
                </div>
                {isCurrent && (
                  <span className="shrink-0 rounded-[var(--radius-paper)] bg-[var(--highlighter)] px-2 py-0.5 text-xs font-semibold text-[var(--highlighter-ink)]">
                    This device
                  </span>
                )}
              </div>

              <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
                {platform.description}
              </p>

              <div className="mt-auto space-y-2.5 pt-5">
                {platform.downloads.map((dl) => (
                  <a
                    key={dl.url}
                    href={dl.url}
                    className={[
                      'desk-btn w-full justify-between px-3.5 text-sm',
                      dl.primary ? 'desk-btn-primary' : 'desk-btn-secondary',
                    ].join(' ')}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Download size={16} aria-hidden="true" />
                      {dl.label}
                    </span>
                    <span className="shrink-0 text-xs opacity-80">{dl.badge}</span>
                  </a>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      <div className="grid gap-4 border-t border-[var(--desk-rule)] pt-6 sm:grid-cols-3">
        <div className="flex items-start gap-3">
          <HardDrive size={18} className="mt-0.5 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink-text)]">Works offline</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Local WASM workers and AI assets run without an internet connection.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink-text)]">Unlimited local runs</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              No sign-in required and no daily browser cap in desktop mode.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Zap size={18} className="mt-0.5 shrink-0 text-[var(--ink-primary)]" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[var(--ink-text)]">Native file saving</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              Uses your OS save dialog directly instead of browser download folders.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
