import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Search, X } from 'lucide-react';
import {
  DESK_TOOLS,
  searchTools,
  suggestToolsForPath,
  type ToolId,
} from '../../data/tools';
import { ToolSheet } from './ToolSheet';

export interface NotFoundViewProps {
  pathname: string;
  onNavigate: (path: string) => void;
  onSelectTool: (toolId: ToolId) => void;
}

export function NotFoundView({
  pathname,
  onNavigate,
  onSelectTool,
}: NotFoundViewProps) {
  const [query, setQuery] = useState('');
  const [activeToolId, setActiveToolId] = useState<ToolId | null>(null);

  const suggestions = useMemo(() => suggestToolsForPath(pathname), [pathname]);
  const matches = useMemo(
    () => (query.trim() ? searchTools(query) : []),
    [query],
  );

  const displayedPath = pathname || '/';

  return (
    <section className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6 sm:py-16 lg:px-8">
      <div className="max-w-[760px]">
        <p className="inline-flex items-center border-l-[3px] border-[var(--pencil-red)] bg-[var(--pencil-red-soft)] px-3 py-1 text-sm font-semibold text-[var(--pencil-red-text)] tabular-nums">
          404 · Page not found
        </p>

        <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
          Nothing is on the desk at{' '}
          <span className="inline-block max-w-full break-words [overflow-wrap:anywhere] text-[var(--ink-primary)]">
            {displayedPath}
          </span>
        </h1>

        <p className="mt-3 text-base leading-relaxed text-[var(--ink-muted)]">
          Check the address, open a close match below, or search all{' '}
          <span className="tabular-nums">{DESK_TOOLS.length}</span> tools.
        </p>

        {suggestions.length > 0 && (
          <div className="mt-8">
            <h2 className="font-display text-lg font-semibold text-[var(--ink-text)]">
              Closest matches
            </h2>
            <div className="mt-3 flex flex-col gap-2.5">
              {suggestions.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTool(tool.id)}
                  onMouseEnter={() => setActiveToolId(tool.id)}
                  onMouseLeave={() =>
                    setActiveToolId((curr) => (curr === tool.id ? null : curr))
                  }
                  onFocus={() => setActiveToolId(tool.id)}
                  onBlur={() =>
                    setActiveToolId((curr) => (curr === tool.id ? null : curr))
                  }
                  className="paper-sheet paper-sheet-lift flex w-full items-center justify-between gap-4 p-3.5 text-left"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="shrink-0">
                      <ToolSheet
                        toolId={tool.id}
                        active={activeToolId === tool.id}
                        size="sm"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-base font-semibold text-[var(--ink-text)]">
                        {tool.label}
                      </p>
                      <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                        {tool.description}
                      </p>
                    </div>
                  </div>
                  <span className="hidden shrink-0 items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)] sm:inline-flex">
                    <span>Open {tool.label}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-8">
          <label
            htmlFor="not-found-tool-search"
            className="block font-display text-lg font-semibold text-[var(--ink-text)]"
          >
            Find a tool
          </label>
          <div className="relative mt-2.5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--ink-subtle)]"
            />
            <input
              id="not-found-tool-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  setQuery('');
                }
              }}
              placeholder="Search tools, formats, or tasks..."
              className="desk-input pr-12 pl-10"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-0 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-[var(--radius-btn)] text-[var(--ink-muted)] hover:text-[var(--ink-text)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {query.trim() && (
            <div className="mt-3">
              {matches.length === 0 ? (
                <div className="paper-sheet flex flex-wrap items-center justify-between gap-3 p-4">
                  <p className="text-sm text-[var(--ink-muted)]">
                    No tools match &ldquo;{query.trim()}&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="desk-btn desk-btn-secondary"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-[var(--ink-subtle)] tabular-nums">
                    {matches.length} {matches.length === 1 ? 'tool matches' : 'tools match'} &ldquo;{query.trim()}&rdquo;
                  </p>
                  {matches.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => onSelectTool(tool.id)}
                      onMouseEnter={() => setActiveToolId(tool.id)}
                      onMouseLeave={() =>
                        setActiveToolId((curr) => (curr === tool.id ? null : curr))
                      }
                      onFocus={() => setActiveToolId(tool.id)}
                      onBlur={() =>
                        setActiveToolId((curr) => (curr === tool.id ? null : curr))
                      }
                      className="paper-sheet paper-sheet-lift flex w-full items-center justify-between gap-3 p-3 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="shrink-0">
                          <ToolSheet
                            toolId={tool.id}
                            active={activeToolId === tool.id}
                            size="sm"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-display text-sm font-semibold text-[var(--ink-text)]">
                            {tool.label}
                          </p>
                          <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                            {tool.description}
                          </p>
                        </div>
                      </div>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-[var(--ink-subtle)]"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-8">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="desk-btn desk-btn-secondary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to desk</span>
          </button>
        </div>
      </div>
    </section>
  );
}
