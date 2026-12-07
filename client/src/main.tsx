import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { installOpenMusicDebug } from './lib/debugTools';
import { installVisibilitySync } from './lib/visibilitySync';
import { applyPageSeo, fetchSiteSeo, removeSeoBootstrap } from './lib/seo';
import { ensureSessionBootstrap } from './lib/sessionBootstrap';
import { refreshQualityCapabilities } from './api/music/quality';
import { applyStoredRoomThemeColor } from './lib/roomThemeColor';
import { installLiquidGlassSystem } from './lib/liquidGlass';
import { installGuideUsageTracking } from './lib/userGuide';
import { prefetchLoadingQuote } from './lib/loadingQuote';
import { fetchAccountSession } from './lib/accountAuth';

function syncNativeSafeAreaTop(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const win = window as Window & {
    flutter_inappwebview?: unknown;
    __OPENMUSIC_HARMONY_APP__?: boolean;
  };
  const hasNativeShell = Object.prototype.hasOwnProperty.call(window, '__OPENMUSIC_NATIVE_BRIDGE_TOKEN__')
    || Boolean(win.flutter_inappwebview)
    || win.__OPENMUSIC_HARMONY_APP__ === true;
  const isAndroid = /\bAndroid\b/i.test(navigator.userAgent || '');
  const isFullscreen = Boolean(window.matchMedia?.('(display-mode: fullscreen)').matches);
  document.documentElement.classList.toggle('om-native-safe-top', hasNativeShell || (isAndroid && !isFullscreen));
}

syncNativeSafeAreaTop();
window.addEventListener('flutterInAppWebViewPlatformReady', syncNativeSafeAreaTop);

applyStoredRoomThemeColor();
installLiquidGlassSystem();
const initialAccountSession = fetchAccountSession().catch(() => undefined);
installOpenMusicDebug();
installVisibilitySync();
installGuideUsageTracking();
void prefetchLoadingQuote();
void fetchSiteSeo().then(() => applyPageSeo());
applyPageSeo();
void initialAccountSession.finally(() => {
  void ensureSessionBootstrap().then((clientId) => {
    if (!clientId) return;
    const refresh = () => void refreshQualityCapabilities();
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(refresh, { timeout: 5000 });
    } else {
      window.setTimeout(refresh, 2500);
    }
  });
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

removeSeoBootstrap();
