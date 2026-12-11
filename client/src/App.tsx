import { Suspense, useCallback, useEffect, useState } from 'react';
import { Outlet, Routes, Route, useLocation, useParams } from 'react-router-dom';
import AppUpdateGate from './components/AppUpdateGate';
import AppErrorBoundary from './components/AppErrorBoundary';
import ClientOAuthBridge from './components/ClientOAuthBridge';
import NotFoundPage from './components/NotFoundPage';
import { rememberAdminEntryPath } from './lib/adminEntryShortcut';
import { lazyWithRetry } from './lib/lazyWithRetry';
import StartupSplash from './components/StartupSplash';
import { getSsrSetupRequired } from './lib/seo';

const STARTUP_SEEN_KEY = 'openmusic:startup-splash-seen-day';
const SEARCH_CRAWLER_UA_RE = /Googlebot|Google-Extended|GoogleOther|Baiduspider|bingbot|BingPreview|360Spider|Sogou|Bytespider|ToutiaoSpider|YisouSpider|YandexBot|Applebot|PetalBot|DuckDuckBot|OAI-SearchBot|ChatGPT-User|GPTBot|PerplexityBot|Perplexity-User|ClaudeBot|Claude-SearchBot|Claude-User|Meta-ExternalAgent|Amazonbot|CCBot|HeadlessChrome/i;

function isSearchCrawlerBrowser() {
  if (typeof navigator === 'undefined') return false;
  return SEARCH_CRAWLER_UA_RE.test(navigator.userAgent || '');
}

function currentChinaDate() {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function hasSeenStartupToday() {
  try { return localStorage.getItem(STARTUP_SEEN_KEY) === currentChinaDate(); }
  catch { return false; }
}

function markStartupSeenToday() {
  try { localStorage.setItem(STARTUP_SEEN_KEY, currentChinaDate()); }
  catch { /* 当前页面仍然正常展示 */ }
}
import MusicLoading from './components/MusicLoading';
import { prefetchRooms } from './api/meting';
const AccountGate = lazyWithRetry(() => import('./components/AccountGate'), 'AccountGate');

const Home = lazyWithRetry(() => import('./pages/Home'), 'Home');
const TogetherPage = lazyWithRetry(() => import('./pages/TogetherPage'), 'TogetherPage');
const ComparePage = lazyWithRetry(() => import('./pages/ComparePage'), 'ComparePage');
const GuidePage = lazyWithRetry(() => import('./pages/GuidePage'), 'GuidePage');
const DownloadPage = lazyWithRetry(() => import('./pages/DownloadPage'), 'DownloadPage');
const ChangelogPage = lazyWithRetry(() => import('./pages/ChangelogPage'), 'ChangelogPage');
const Room = lazyWithRetry(() => import('./pages/Room'), 'Room');
const TvDisplay = lazyWithRetry(() => import('./pages/TvDisplay'), 'TvDisplay');
const Admin = lazyWithRetry(() => import('./pages/Admin'), 'Admin');
const Setup = lazyWithRetry(() => import('./pages/Setup'), 'Setup');

let adminBundlePreload: Promise<unknown> | null = null;
function preloadAdminBundle() {
  if (!adminBundlePreload) {
    adminBundlePreload = Admin.preload().then((mod) => {
      if (!mod) adminBundlePreload = null;
      return mod;
    });
  }
  return adminBundlePreload;
}

let initialRouteBundleReady = false;
let initialRoutePreloadPromise: Promise<unknown> = Promise.resolve();
let initialSetupStatusPromise: Promise<boolean> | null = null;

function getInitialSetupStatusPromise(): Promise<boolean> {
  if (!initialSetupStatusPromise) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 10000);
    initialSetupStatusPromise = fetch('/api/setup/status', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => response.json())
      .then((data) => Boolean(data.setupRequired))
      .catch(() => false)
      .finally(() => window.clearTimeout(timer));
  }
  return initialSetupStatusPromise;
}

const SSR_SETUP_REQUIRED = getSsrSetupRequired();

if (typeof window !== 'undefined') {
  const initialPath = window.location.pathname;
  const isDocRoute = initialPath === '/together'
    || initialPath === '/compare'
    || initialPath === '/guide'
    || initialPath === '/download'
    || initialPath === '/changelog';
  if (SSR_SETUP_REQUIRED === null && !isDocRoute) {
    void getInitialSetupStatusPromise();
  }
  const tasks: Promise<unknown>[] = [];
  if (!isDocRoute) {
    tasks.push(AccountGate.preload());
  }
  if (initialPath === '/') {
    void prefetchRooms().catch(() => undefined);
    tasks.push(Home.preload());
  } else if (initialPath === '/together') {
    tasks.push(TogetherPage.preload());
  } else if (initialPath === '/compare') {
    tasks.push(ComparePage.preload());
  } else if (initialPath === '/guide') {
    tasks.push(GuidePage.preload());
  } else if (initialPath === '/download') {
    tasks.push(DownloadPage.preload());
  } else if (initialPath === '/changelog') {
    tasks.push(ChangelogPage.preload());
  } else if (initialPath.startsWith('/room/')) {
    tasks.push(
      Room.preload()
        .then(() => import('./pages/Room'))
        .then((m) => m.preloadRoomShell())
        .catch(() => undefined),
    );
  } else if (initialPath.startsWith('/tv/')) {
    tasks.push(TvDisplay.preload());
  }
  initialRoutePreloadPromise = Promise.all(tasks).finally(() => {
    initialRouteBundleReady = true;
  });
}

function KeyedRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  return <Room key={roomId} />;
}

function RouteFallback() {
  const location = useLocation();
  const label = location.pathname.startsWith('/room/') || location.pathname.startsWith('/tv/')
    ? '正在连接房间'
    : '正在连接音乐空间';
  return <MusicLoading label={label} />;
}

function NotFound() {
  return <NotFoundPage />;
}

/** 与服务端 sanitizeAdminEntryPath 对齐：仅合法形态才打 gate，避免 * 通配放大探测 */
function looksLikeAdminEntryPath(pathname: string): boolean {
  if (pathname === '/admin') return true;
  return /^\/[A-Za-z0-9_-]{8,64}$/.test(pathname);
}

/** 仅当当前 pathname 匹配服务端配置的管理入口时渲染后台 */
function AdminGate() {
  const location = useLocation();
  const [match, setMatch] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    const path = location.pathname;

    if (
      path.includes('.')
      || path.startsWith('/assets')
      || path.startsWith('/qface')
      || path.startsWith('/vendor')
      || !looksLikeAdminEntryPath(path)
    ) {
      setMatch(false);
      return;
    }

    setMatch(null);
    (async () => {
      try {
        const res = await fetch('/api/admin/gate', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path }),
        });
        const data = await res.json().catch(() => ({}));
        const matched = Boolean(data.match);
        if (matched && !cancelled) {
          await preloadAdminBundle();
        }
        if (!cancelled) {
          setMatch(matched);
          // 只在真正命中管理入口的这台设备本地记住路径，方便下次从首页快捷进入
          if (matched) rememberAdminEntryPath(path);
        }
      } catch {
        if (!cancelled) setMatch(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  if (match === null) return <RouteFallback />;
  if (!match) return <NotFound />;
  return <Admin />;
}

export default function App() {
  const location = useLocation();
  const isPublicDocRoute = location.pathname === '/together'
    || location.pathname === '/compare'
    || location.pathname === '/guide'
    || location.pathname === '/download'
    || location.pathname === '/changelog';
  const [setupRequired, setSetupRequired] = useState<boolean | null>(() => (
    SSR_SETUP_REQUIRED !== null ? SSR_SETUP_REQUIRED : isPublicDocRoute ? false : null
  ));
  const [startupEntered, setStartupEntered] = useState(
    () => location.pathname !== '/' || hasSeenStartupToday() || isSearchCrawlerBrowser(),
  );
  const [startupSettled, setStartupSettled] = useState(false);
  const [homeReady, setHomeReady] = useState(false);
  const handleHomeReady = useCallback(() => setHomeReady(true), []);
  const handleStartupEnter = useCallback(() => {
    markStartupSeenToday();
    setStartupEntered(true);
  }, []);
  const showStartup = !startupEntered && location.pathname === '/' && setupRequired !== true;

  useEffect(() => {
    if (location.pathname !== '/' || setupRequired === true) setStartupEntered(true);
  }, [location.pathname, setupRequired]);

  useEffect(() => {
    if (!startupEntered) return;
    // Keep automatic overlays from covering the title handoff.
    const timer = window.setTimeout(() => setStartupSettled(true), 900);
    return () => window.clearTimeout(timer);
  }, [startupEntered]);

  useEffect(() => {
    if (SSR_SETUP_REQUIRED !== null) return;
    let cancelled = false;
    Promise.all([
      getInitialSetupStatusPromise(),
      initialRouteBundleReady ? Promise.resolve() : initialRoutePreloadPromise,
    ]).then(([required]) => {
      if (!cancelled) setSetupRequired(required);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      {showStartup && <StartupSplash ready={homeReady} onEnter={handleStartupEnter} />}
      <div className="h-full">
        {setupRequired === false && <ClientOAuthBridge />}
        {setupRequired === false && startupSettled && <AppUpdateGate />}
        <AppErrorBoundary resetKey={location.pathname} onError={handleStartupEnter}>
          <Suspense fallback={<RouteFallback />}>
            {setupRequired === null ? <RouteFallback /> : setupRequired ? (
              <Setup />
            ) : (
              <Routes>
                <Route path="/together" element={<TogetherPage />} />
                <Route path="/compare" element={<ComparePage />} />
                <Route path="/guide" element={<GuidePage />} />
                <Route path="/download" element={<DownloadPage />} />
                <Route path="/changelog" element={<ChangelogPage />} />
                <Route
                  element={
                    <AccountGate
                      allowPreview={location.pathname === '/'}
                      onReady={location.pathname === '/' ? handleHomeReady : undefined}
                    >
                      <Outlet />
                    </AccountGate>
                  }
                >
                  <Route path="/" element={<Home entryReady={startupSettled} entranceActive={showStartup} onReady={handleHomeReady} />} />
                  <Route path="/room/:roomId" element={<KeyedRoom />} />
                  <Route path="/tv/:roomId" element={<TvDisplay />} />
                </Route>
                <Route path="*" element={<AdminGate />} />
              </Routes>
            )}
          </Suspense>
        </AppErrorBoundary>
      </div>
    </>
  );
}
