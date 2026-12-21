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

function readEnvSafeAreaBottomPx(): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  try {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(probe);
    const height = probe.getBoundingClientRect().height;
    probe.remove();
    return Number.isFinite(height) && height > 0 ? height : 0;
  } catch {
    return 0;
  }
}

function syncNativeSafeAreas(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const win = window as Window & {
    flutter_inappwebview?: unknown;
  };
  const hasNativeShell = Object.prototype.hasOwnProperty.call(window, '__OPENMUSIC_NATIVE_BRIDGE_TOKEN__')
    || Boolean(win.flutter_inappwebview);
  const hasNativeSafeBottom = Object.prototype.hasOwnProperty.call(window, '__OPENMUSIC_NATIVE_SAFE_BOTTOM__');
  const isAndroid = /\bAndroid\b/i.test(navigator.userAgent || '');
  const isFullscreen = Boolean(window.matchMedia?.('(display-mode: fullscreen)').matches);
  const root = document.documentElement;
  root.classList.toggle('om-native-safe-top', hasNativeShell || (isAndroid && !isFullscreen));
  root.classList.toggle('om-native-safe-bottom', hasNativeSafeBottom);

  // 兼容已安装的旧版 Android App（edgeToEdge 且 SafeArea(bottom:false)）：
  // Android WebView 常上报 env(safe-area-inset-bottom)=0px，未声明原生底栏避让时补齐三键导航栏兜底高度。
  if (hasNativeSafeBottom) {
    root.style.removeProperty('--om-safe-bottom');
  } else if (hasNativeShell && isAndroid && readEnvSafeAreaBottomPx() < 8) {
    root.style.setProperty('--om-safe-bottom', '48px');
  } else {
    root.style.removeProperty('--om-safe-bottom');
  }
}

syncNativeSafeAreas();
window.addEventListener('flutterInAppWebViewPlatformReady', syncNativeSafeAreas);
window.addEventListener('resize', syncNativeSafeAreas);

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
