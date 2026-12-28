export interface PaperFooterProps {
  onNavigate: (path: string) => void;
}

export function PaperFooter({ onNavigate }: PaperFooterProps) {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto border-t border-[var(--desk-rule)] bg-[var(--paper-tint)]">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <img
              src={`${import.meta.env.BASE_URL}logo.svg`}
              alt=""
              width="20"
              height="20"
              className="h-5 w-5 shrink-0"
            />
            <p className="font-display text-sm font-bold tracking-tight text-[var(--ink-text)]">
              PDFQuill
            </p>
          </div>
          <p className="text-sm text-[var(--ink-subtle)]">
            © {year} PDFQuill. Local-first PDF toolkit.
          </p>
        </div>

        <nav
          aria-label="Footer"
          className="flex flex-wrap items-center gap-x-5 gap-y-2"
        >
          <button
            type="button"
            onClick={() => onNavigate('/privacy')}
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--ink-subtle)] whitespace-nowrap transition-colors hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            Privacy
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/terms')}
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--ink-subtle)] whitespace-nowrap transition-colors hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            Terms
          </button>
          <a
            href="https://github.com/Himal-Joshi/PDFQuill"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--ink-subtle)] whitespace-nowrap transition-colors hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            GitHub
          </a>
          <a
            href="https://github.com/Himal-Joshi/PDFQuill"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--ink-subtle)] whitespace-nowrap transition-colors hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            Contact
          </a>
          <a
            href="https://buymemomo.com/Himal_Joshi"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-paper)] border border-[#c9d1cf] bg-white px-3 py-1.5 text-sm font-semibold text-[#101426] shadow-[0_1px_0_#c9d1cf] whitespace-nowrap transition-colors hover:bg-[#f6f8f7] motion-reduce:transition-none"
          >
            <img
              src="https://buymemomo.com/logo.png"
              alt=""
              width="20"
              height="20"
              className="h-5 w-5 object-contain"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <span className="inline-flex items-baseline leading-none">
              <span className="font-bold tracking-tight text-[#101426]">BuyMe</span>
              <span className="ml-[1px] font-bold tracking-tight text-[#b42318]">Momo</span>
            </span>
          </a>
        </nav>
      </div>
    </footer>
  );
}
