import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { MotionConfig } from 'framer-motion';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import { isNative } from './lib/platform';
import { applyRouteSeo } from './lib/seo';
import { getToolById, type ToolId } from './data/tools';
import { PaperHeader } from './components/desk/PaperHeader';
import { PaperFooter } from './components/desk/PaperFooter';
import { HomeDesk } from './components/desk/HomeDesk';
import { MergeWorkspace } from './components/desk/MergeWorkspace';
import { ToolWorkspace } from './components/desk/ToolWorkspace';
import { ResizeImageWorkspace } from './components/desk/ResizeImageWorkspace';
import { NotFoundView } from './components/desk/NotFoundView';
import { DownloadView } from './components/desk/DownloadView';
import { PaperDropArea } from './components/desk/PaperDropArea';
import { ToolSheet } from './components/desk/ToolSheet';
import { PaperToast, type ToastItem } from './components/desk/PaperToast';
import {
  DocsView,
  GetStartedView,
  LoginView,
  PricingView,
  PrivacyView,
  SolutionsView,
  TermsView,
} from './components/desk/StaticPages';
import { PdfEditor } from './components/editor/PdfEditor';
import { ImageMergeWorkspace } from './components/image-tools/ImageMergeWorkspace';
import { PassportPhotoWorkspace } from './components/image-tools/PassportPhotoWorkspace';
import { ImageCropWorkspace } from './components/image-tools/ImageCropWorkspace';
import { SignatureMakerWorkspace } from './components/image-tools/SignatureMakerWorkspace';

type ViewType =
  | 'main'
  | 'pricing'
  | 'solutions'
  | 'download'
  | 'privacy'
  | 'terms'
  | 'login'
  | 'docs'
  | 'get-started'
  | 'not-found';

const STATIC_VIEWS: readonly ViewType[] = [
  'pricing',
  'solutions',
  'download',
  'privacy',
  'terms',
  'login',
  'docs',
  'get-started',
];

function getInitialRoute(): {
  view: ViewType;
  tool: ToolId | null;
  pathname: string;
} {
  if (typeof window === 'undefined') {
    return { view: 'main', tool: null, pathname: '/' };
  }
  let path = window.location.pathname;
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  if (!path || path === '/') {
    return { view: 'main', tool: null, pathname: '/' };
  }
  if (path.startsWith('/tool/')) {
    const toolId = path.split('/')[2];
    const valid = getToolById(toolId);
    if (valid) {
      return { view: 'main', tool: valid.id, pathname: path };
    }
    return { view: 'not-found', tool: null, pathname: path };
  }
  const viewName = path.slice(1) as ViewType;
  if (STATIC_VIEWS.includes(viewName)) {
    return { view: viewName, tool: null, pathname: path };
  }
  return { view: 'not-found', tool: null, pathname: path };
}

function navigate(path: string) {
  if (typeof window !== 'undefined') {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }
}

function getTodayUsageKey() {
  return `pdfquill_usage_${new Date().toISOString().split('T')[0]}`;
}

function readTodayUsage(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return parseInt(localStorage.getItem(getTodayUsageKey()) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

function App() {
  const [route, setRoute] = useState(getInitialRoute);
  const { view, tool: activeTool, pathname: currentPath } = route;

  const [landingFiles, setLandingFiles] = useState<File[]>([]);
  const [workspaceFiles, setWorkspaceFiles] = useState<File[]>([]);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [toolSessionKey, setToolSessionKey] = useState(0);
  const [usedToday, setUsedToday] = useState<number>(() => readTodayUsage());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mergeImageInputRef = useRef<HTMLInputElement | null>(null);

  const [user, setUser] = useState<{ email: string; token: string } | null>(() =>
    isNative()
      ? { email: 'offline-user@pdfquill.local', token: 'offline-token' }
      : null,
  );

  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    const handlePopState = () => {
      setRoute(getInitialRoute());
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    applyRouteSeo(currentPath, view, activeTool);
  }, [currentPath, view, activeTool]);

  useEffect(() => {
    if (isNative()) return;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser({
          email: firebaseUser.email || '',
          token: await firebaseUser.getIdToken(),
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

  useEffect(() => {
    const root = window.document.documentElement;
    root.classList.toggle('dark', isDarkMode);
    root.classList.toggle('light', !isDarkMode);
  }, [isDarkMode]);

  const toggleTheme = () => {
    const targetDark = !isDarkMode;
    setIsDarkMode(targetDark);
    try {
      const osDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const meta = document.querySelector('meta[name="color-scheme"]');
      if (targetDark === osDark) {
        localStorage.removeItem('theme');
        if (meta) meta.setAttribute('content', 'light dark');
      } else {
        const value = targetDark ? 'dark' : 'light';
        localStorage.setItem('theme', value);
        if (meta) meta.setAttribute('content', value);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const logout = async () => {
    localStorage.removeItem('user');
    await signOut(auth);
  };

  const dailyLimit = isNative() ? Infinity : user ? 10 : 2;

  const consumeUsage = useCallback(() => {
    const next = readTodayUsage() + 1;
    try {
      localStorage.setItem(getTodayUsageKey(), next.toString());
    } catch {
      // Ignore storage errors
    }
    setUsedToday(next);
  }, []);

  const checkDailyUsageLimit = useCallback((): boolean => {
    const current = readTodayUsage();
    if (current >= dailyLimit) {
      setToast({
        id: `limit-${Date.now()}`,
        message: `Daily limit reached (${dailyLimit} of ${dailyLimit} used today).`,
        tone: 'error',
        durationMs: 5000,
      });
      return false;
    }
    return true;
  }, [dailyLimit]);

  const handleNativeDownload = useCallback(async (url: string, defaultName: string) => {
    try {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { writeFile } = await import('@tauri-apps/plugin-fs');

      const response = await fetch(url);
      const blob = await response.blob();
      const uint8Array = new Uint8Array(await blob.arrayBuffer());
      const extension = defaultName.split('.').pop() || '*';

      const savePath = await save({
        defaultPath: defaultName,
        filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
      });

      if (savePath) {
        await writeFile(savePath, uint8Array);
      }
    } catch (err) {
      console.error('Error saving file natively:', err);
      setToast({
        id: `save-err-${Date.now()}`,
        message: 'Could not save the file on this device. Please try again.',
        tone: 'error',
        durationMs: 5000,
      });
    }
  }, []);

  const handleDeskDownload = useCallback(
    async (url: string, fileName: string) => {
      if (isNative()) {
        await handleNativeDownload(url, fileName);
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    },
    [handleNativeDownload],
  );

  const selectTool = (toolId: ToolId, incomingFiles?: File[]) => {
    const toolConfig = getToolById(toolId);
    if (!toolConfig) return;

    if (toolConfig.requiresUser && !user) {
      const msg = `Sign in with Google to use ${toolConfig.label}. It is free and raises your daily limit to 10 runs.`;
      setLandingError(msg);
      if (view !== 'main' || activeTool !== null) {
        navigate('/');
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    setLandingError(null);
    if (incomingFiles && incomingFiles.length > 0) {
      setWorkspaceFiles(incomingFiles);
      setLandingFiles([]);
    } else if (landingFiles.length > 0) {
      setWorkspaceFiles(landingFiles);
      setLandingFiles([]);
    } else {
      setWorkspaceFiles([]);
    }
    setToolSessionKey((k) => k + 1);
    navigate(`/tool/${toolId}`);
  };

  const goHome = () => navigate('/');

  const handleSearchClick = () => {
    if (view !== 'main' || activeTool !== null) {
      navigate('/');
      window.setTimeout(() => {
        searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        searchInputRef.current?.focus();
      }, 60);
    } else {
      searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      searchInputRef.current?.focus();
    }
  };

  const selectedTool = activeTool ? getToolById(activeTool) : undefined;
  const isFullscreenPdfEditor = activeTool === 'edit-pdf' && workspaceFiles.length > 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-dvh flex-col bg-[var(--desk)] text-[var(--ink-text)]">
        {!isFullscreenPdfEditor && (
          <PaperHeader
            activePath={currentPath}
            isDarkMode={isDarkMode}
            onToggleTheme={toggleTheme}
            user={user}
            onNavigate={(path) => {
              setLandingError(null);
              navigate(path);
            }}
            onLogout={logout}
            onSearchClick={handleSearchClick}
          />
        )}

        <main className={isFullscreenPdfEditor ? 'flex-1' : 'flex-1 pb-14'}>
          {view === 'not-found' ? (
            <NotFoundView
              pathname={currentPath}
              onNavigate={navigate}
              onSelectTool={(toolId) => selectTool(toolId)}
            />
          ) : view !== 'main' ? (
            <div className="mx-auto w-full max-w-[1180px] px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
              {view === 'pricing' && (
                <PricingView user={user} onNavigate={navigate} />
              )}
              {view === 'solutions' && (
                <SolutionsView onSelectTool={(id) => selectTool(id)} />
              )}
              {view === 'download' && <DownloadView />}
              {view === 'privacy' && <PrivacyView />}
              {view === 'terms' && <TermsView />}
              {view === 'login' && (
                <LoginView
                  onLogin={(u) => {
                    setUser(u);
                    localStorage.setItem('user', JSON.stringify(u));
                    navigate('/');
                  }}
                />
              )}
              {view === 'docs' && (
                <DocsView onSelectTool={(id) => selectTool(id)} />
              )}
              {view === 'get-started' && (
                <GetStartedView
                  onNavigate={navigate}
                  onSelectTool={(id) => selectTool(id)}
                />
              )}
              <button
                type="button"
                onClick={goHome}
                className="desk-btn desk-btn-secondary mt-10"
              >
                Back to desk
              </button>
            </div>
          ) : !activeTool || !selectedTool ? (
            <HomeDesk
              user={user}
              droppedFiles={landingFiles}
              onDroppedFilesChange={(nextFiles) => {
                setLandingFiles(nextFiles);
                if (nextFiles.length > 0) setLandingError(null);
              }}
              onSelectTool={(toolId, passedFiles) => selectTool(toolId, passedFiles)}
              onNavigate={navigate}
              landingError={landingError}
              onDismissError={() => setLandingError(null)}
              searchInputRef={searchInputRef}
            />
          ) : selectedTool.requiresUser && !user ? (
            <section className="mx-auto max-w-xl px-4 py-14 sm:px-6">
              <div className="paper-sheet p-6 sm:p-8">
                <p className="mb-2 text-xs font-semibold text-[var(--pencil-red-text)]">
                  Sign in required
                </p>
                <h1 className="text-2xl font-bold text-[var(--ink-text)]">
                  {selectedTool.label} needs an account
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                  Sign in with Google to use {selectedTool.label}. Your files still stay on your device, and your daily limit increases from 2 to 10 runs.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="desk-btn desk-btn-primary"
                  >
                    Log in with Google
                  </button>
                  <button
                    type="button"
                    onClick={goHome}
                    className="desk-btn desk-btn-secondary"
                  >
                    Back to all tools
                  </button>
                </div>
              </div>
            </section>
          ) : activeTool === 'edit-pdf' ? (
            workspaceFiles.length > 0 ? (
              <PdfEditor
                file={workspaceFiles[0]}
                onBack={() => setWorkspaceFiles([])}
              />
            ) : (
              <section className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
                <button
                  type="button"
                  onClick={goHome}
                  className="desk-btn desk-btn-ghost -ml-3 mb-3 px-3 text-sm"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  All tools
                </button>
                <div className="mb-6 flex items-start gap-4">
                  <div className="tool-sheet-trigger shrink-0 pt-0.5">
                    <ToolSheet toolId="edit-pdf" size="lg" />
                  </div>
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
                      Edit PDF
                    </h1>
                    <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-[var(--ink-muted)]">
                      {selectedTool.description}
                    </p>
                  </div>
                </div>
                <PaperDropArea
                  accept=".pdf"
                  multiple={false}
                  onFiles={(incoming) => setWorkspaceFiles(incoming.slice(0, 1))}
                  headline="Drop a PDF to open the editor"
                  hint="Add text, shapes, drawings, stamps, and signatures locally in your browser."
                  buttonLabel="Choose PDF"
                />
              </section>
            )
          ) : activeTool === 'merge' ? (
            <MergeWorkspace
              key={`merge-${toolSessionKey}`}
              initialFiles={workspaceFiles}
              user={user}
              dailyLimit={dailyLimit}
              usedToday={usedToday}
              onConsumeUsage={consumeUsage}
              onBack={goHome}
              onOpenTool={(toolId, passedFiles) => selectTool(toolId, passedFiles)}
              onToast={setToast}
              onDownload={handleDeskDownload}
            />
          ) : activeTool === 'resize-image' ? (
            <ResizeImageWorkspace
              key={`resize-${toolSessionKey}`}
              initialFiles={workspaceFiles}
              dailyLimit={dailyLimit}
              usedToday={usedToday}
              onConsumeUsage={consumeUsage}
              onBack={goHome}
              onDownload={handleDeskDownload}
            />
          ) : activeTool === 'image-merge' ||
            activeTool === 'passport-photo' ||
            activeTool === 'crop-image' ||
            activeTool === 'signature-maker' ? (
            <section className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
              <button
                type="button"
                onClick={goHome}
                className="desk-btn desk-btn-ghost -ml-3 mb-3 px-3 text-sm"
              >
                <ArrowLeft size={16} aria-hidden="true" />
                All tools
              </button>
              <div className="mb-6 flex items-start gap-4">
                <div className="tool-sheet-trigger shrink-0 pt-0.5">
                  <ToolSheet toolId={activeTool} size="lg" />
                </div>
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--ink-text)] sm:text-4xl">
                    {selectedTool.label}
                  </h1>
                  <p className="mt-1.5 max-w-2xl text-[0.9375rem] leading-relaxed text-[var(--ink-muted)]">
                    {selectedTool.description}
                  </p>
                </div>
              </div>

              {activeTool === 'image-merge' && (
                <>
                  <input
                    ref={mergeImageInputRef}
                    id="merge-images-input"
                    type="file"
                    accept="image/*"
                    multiple
                    aria-label="Add images to merge"
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        setWorkspaceFiles((prev) => [
                          ...prev,
                          ...Array.from(e.target.files!),
                        ]);
                      }
                      e.target.value = '';
                    }}
                  />
                  <ImageMergeWorkspace
                    files={workspaceFiles}
                    onFilesChange={setWorkspaceFiles}
                    onRequestUploadMore={() => mergeImageInputRef.current?.click()}
                    onBeforeProcess={checkDailyUsageLimit}
                    onSuccessUsage={consumeUsage}
                    onNativeDownload={handleNativeDownload}
                    isNativeApp={isNative()}
                  />
                </>
              )}

              {activeTool === 'passport-photo' && (
                <PassportPhotoWorkspace
                  file={workspaceFiles[0] ?? null}
                  onSelectFile={(nextFile) => setWorkspaceFiles([nextFile])}
                  onResetFile={() => setWorkspaceFiles([])}
                  onBeforeProcess={checkDailyUsageLimit}
                  onSuccessUsage={consumeUsage}
                  onNativeDownload={handleNativeDownload}
                  isNativeApp={isNative()}
                />
              )}

              {activeTool === 'crop-image' && (
                <ImageCropWorkspace
                  file={workspaceFiles[0] ?? null}
                  onSelectFile={(nextFile) => setWorkspaceFiles([nextFile])}
                  onResetFile={() => setWorkspaceFiles([])}
                  onBeforeProcess={checkDailyUsageLimit}
                  onSuccessUsage={consumeUsage}
                  onNativeDownload={handleNativeDownload}
                  isNativeApp={isNative()}
                />
              )}

              {activeTool === 'signature-maker' && (
                <SignatureMakerWorkspace
                  onBeforeProcess={checkDailyUsageLimit}
                  onSuccessUsage={consumeUsage}
                  onNativeDownload={handleNativeDownload}
                  isNativeApp={isNative()}
                />
              )}
            </section>
          ) : (
            <ToolWorkspace
              key={`${activeTool}-${toolSessionKey}`}
              toolId={activeTool}
              initialFiles={workspaceFiles}
              user={user}
              dailyLimit={dailyLimit}
              usedToday={usedToday}
              onConsumeUsage={consumeUsage}
              onBack={goHome}
              onNavigate={navigate}
              onToast={setToast}
              onDownload={handleDeskDownload}
            />
          )}
        </main>

        {!isFullscreenPdfEditor && <PaperFooter onNavigate={navigate} />}
        <PaperToast toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </MotionConfig>
  );
}

export default App;
