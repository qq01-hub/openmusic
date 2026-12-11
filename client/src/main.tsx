import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { installOpenMusicDebug } from './lib/debugTools';
import { installVisibilitySync } from './lib/visibilitySync';
import { hydrateSeoFromSsrState } from './lib/seo';
import { ensureSessionBootstrap } from './lib/sessionBootstrap';
import { refreshQualityCapabilities } from './api/music/quality';
import { applyStoredRoomThemeColor } from './lib/roomThemeColor';
import { installLiquidGlassSystem } from './lib/liquidGlass';
import { installPerfGuard } from './lib/perfGuard';
import { installDelegatedTooltips } from './lib/delegatedTooltip';
import { installGuideUsageTracking } from './lib/userGuide';
import { prefetchLoadingQuote } from './lib/loadingQuote';
import { fetchAccountSession } from './lib/accountAuth';

function syncNativeSafeAreaTop(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const win = window as Window & {
    flutter_inappwebview?: unknown;
  };
  const hasNativeShell = Object.prototype.hasOwnProperty.call(window, '__OPENMUSIC_NATIVE_BRIDGE_TOKEN__')
    || Boolean(win.flutter_inappwebview);
  const isAndroid = /\bAndroid\b/i.test(navigator.userAgent || '');
  const isFullscreen = Boolean(window.matchMedia?.('(display-mode: fullscreen)').matches);
  document.documentElement.classList.toggle('om-native-safe-top', hasNativeShell || (isAndroid && !isFullscreen));
}

syncNativeSafeAreaTop();
window.addEventListener('flutterInAppWebViewPlatformReady', syncNativeSafeAreaTop);

applyStoredRoomThemeColor();
installPerfGuard();
installDelegatedTooltips();
installLiquidGlassSystem();
const initialAccountSession = fetchAccountSession().catch(() => undefined);
installOpenMusicDebug();
installVisibilitySync();
installGuideUsageTracking();
void prefetchLoadingQuote();
hydrateSeoFromSsrState();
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
