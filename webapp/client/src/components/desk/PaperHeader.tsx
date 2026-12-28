import { useState } from 'react';
import { LogOut, Menu, Moon, Search, Sun } from 'lucide-react';
import { DeskDialog } from './DeskDialog';

export interface PaperHeaderProps {
  activePath: string;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  user: { email: string; token: string } | null;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  onSearchClick?: () => void;
}

const NAV_ITEMS: { label: string; path: string }[] = [
  { label: 'Tools', path: '/' },
  { label: 'Pricing', path: '/pricing' },
  { label: 'Solutions', path: '/solutions' },
  { label: 'Docs', path: '/docs' },
];

function isNavActive(activePath: string, itemPath: string): boolean {
  const clean = activePath.split('?')[0].split('#')[0] || '/';
  if (itemPath === '/') {
    return clean === '/' || clean.startsWith('/tools');
  }
  return clean === itemPath || clean.startsWith(`${itemPath}/`);
}

function BrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="h-7 w-7 shrink-0"
    >
      {/* Flat sheet silhouette — locked to signature fountain-pen blue in light and dark mode */}
      <path
        d="M5 3C3.89543 3 3 3.89543 3 5V23C3 24.1046 3.89543 25 5 25H23C24.1046 25 25 24.1046 25 23V9L19 3H5Z"
        fill="#1D2F8F"
        strokeWidth="0.75"
        className="stroke-transparent dark:stroke-white/25"
      />
      {/* Corner fold cutout */}
      <path d="M19 3V9H25L19 3Z" fill="#FFFFFF" fillOpacity="0.32" />
      {/* Fountain pen nib cutout */}
      <path
        d="M9.5 19.5L11.2 13L18.2 10.6L16.2 17.6L9.5 19.5Z"
        fill="#FFFFFF"
      />
      {/* Nib ink slit & breather hole */}
      <line
        x1="9.6"
        y1="19.4"
        x2="13.8"
        y2="15.2"
        stroke="#1D2F8F"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="14.2" cy="14.8" r="1.1" fill="#1D2F8F" />
    </svg>
  );
}

export function PaperHeader({
  activePath,
  isDarkMode,
  onToggleTheme,
  user,
  onNavigate,
  onLogout,
  onSearchClick,
}: PaperHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleNavigate = (path: string) => {
    setMenuOpen(false);
    onNavigate(path);
  };

  const handleSearch = () => {
    setMenuOpen(false);
    if (onSearchClick) {
      onSearchClick();
    } else {
      onNavigate('/');
    }
  };

  const handleLogout = () => {
    setMenuOpen(false);
    onLogout();
  };

  const themeLabel = isDarkMode ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--desk-rule)] bg-[var(--desk)]">
      <div className="mx-auto flex min-h-[60px] max-w-[1180px] items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        {/* Left: Brand + desktop navigation */}
        <div className="flex min-w-0 items-center gap-2 lg:gap-6">
          <button
            type="button"
            onClick={() => handleNavigate('/')}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[var(--radius-btn)] pr-2 text-left whitespace-nowrap transition-opacity hover:opacity-85 motion-reduce:transition-none"
          >
            <BrandMark />
            <span className="font-display text-lg font-bold tracking-tight text-[var(--ink-text)] whitespace-nowrap">
              PDFQuill
            </span>
          </button>

          <nav
            aria-label="Primary"
            className="hidden md:flex md:items-center md:gap-0.5"
          >
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(activePath, item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleNavigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'relative inline-flex min-h-[44px] items-center px-3 text-sm font-semibold whitespace-nowrap transition-colors motion-reduce:transition-none',
                    active
                      ? 'text-[var(--ink-text)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-text)]',
                  ].join(' ')}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute right-3 bottom-1.5 left-3 h-[2px] bg-[var(--ink-primary)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right: Desktop controls */}
        <div className="hidden md:flex md:items-center md:gap-2">
          <button
            type="button"
            onClick={handleSearch}
            aria-label="Search tools"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-btn)] border border-[var(--paper-edge)] bg-[var(--paper)] px-3 text-sm font-medium text-[var(--ink-muted)] whitespace-nowrap transition-colors hover:border-[var(--ink-subtle)] hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline">Search</span>
            <kbd className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-[4px] border border-[var(--paper-edge)] bg-[var(--paper-tint)] px-1 font-sans text-[11px] font-semibold text-[var(--ink-subtle)]">
              /
            </kbd>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={themeLabel}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--desk-sunk)] hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            {isDarkMode ? (
              <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>

          {user ? (
            <div className="flex items-center gap-2 pl-1">
              <span
                title={user.email}
                className="max-w-[120px] truncate text-sm font-medium text-[var(--ink-muted)] lg:max-w-[190px]"
              >
                {user.email}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="desk-btn desk-btn-secondary px-3.5 text-sm"
              >
                Log out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 pl-1">
              <button
                type="button"
                onClick={() => handleNavigate('/login')}
                className="desk-btn desk-btn-ghost px-3 text-sm"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('/signup')}
                className="desk-btn desk-btn-primary px-3.5 text-sm"
              >
                Get started
              </button>
            </div>
          )}
        </div>

        {/* Right: Mobile controls (390px clean) */}
        <div className="flex items-center gap-1 md:hidden">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={themeLabel}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--desk-sunk)] hover:text-[var(--ink-text)] motion-reduce:transition-none"
          >
            {isDarkMode ? (
              <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-text)] transition-colors hover:bg-[var(--desk-sunk)] motion-reduce:transition-none"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <DeskDialog
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title="Menu"
      >
        <div className="flex flex-col gap-1">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(activePath, item.path);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => handleNavigate(item.path)}
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'flex min-h-[44px] w-full items-center justify-between rounded-[var(--radius-paper)] border-l-2 px-3.5 text-left text-base font-semibold transition-colors motion-reduce:transition-none',
                    active
                      ? 'border-[var(--ink-primary)] bg-[var(--ink-primary-soft)] text-[var(--ink-primary)]'
                      : 'border-transparent text-[var(--ink-text)] hover:bg-[var(--paper-tint)]',
                  ].join(' ')}
                >
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="my-2 border-t border-[var(--desk-rule)]" />

          <button
            type="button"
            onClick={handleSearch}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-[var(--radius-paper)] px-3.5 text-left text-base font-medium text-[var(--ink-text)] transition-colors hover:bg-[var(--paper-tint)] motion-reduce:transition-none"
          >
            <Search className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            <span>Search tools</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleTheme();
              setMenuOpen(false);
            }}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-[var(--radius-paper)] px-3.5 text-left text-base font-medium text-[var(--ink-text)] transition-colors hover:bg-[var(--paper-tint)] motion-reduce:transition-none"
          >
            {isDarkMode ? (
              <Sun className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
            )}
            <span>{themeLabel}</span>
          </button>

          <div className="my-2 border-t border-[var(--desk-rule)]" />

          {user ? (
            <div className="flex flex-col gap-2 px-1 pt-1">
              <p className="break-all px-2.5 text-sm text-[var(--ink-muted)]">
                Signed in as <span className="font-medium text-[var(--ink-text)]">{user.email}</span>
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="desk-btn desk-btn-secondary w-full justify-center"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Log out</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleNavigate('/login')}
                className="desk-btn desk-btn-secondary w-full justify-center"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => handleNavigate('/signup')}
                className="desk-btn desk-btn-primary w-full justify-center"
              >
                Get started
              </button>
            </div>
          )}
        </div>
      </DeskDialog>
    </header>
  );
}
