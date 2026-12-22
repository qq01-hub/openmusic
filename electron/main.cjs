const { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeTheme, screen, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {
  LYRICS_CONTROL_PANEL_BOUNDS,
  computeControlPanelPosition,
  computeLockedDockHitRect,
  computeTaskbarSlotPosition,
  constrainBoundsToDisplay,
  detectTaskbarMetrics,
  isPointInRect,
  lockLyricsBounds,
  resolveLyricsWindowSize,
  shouldHideToTray,
} = require('./windowBehavior.cjs');
const { DEFAULT_LYRICS_STYLE, normalizeLyricsStyle } = require('./lyrics-style.cjs');
const { readLyricsPreferences, writeLyricsPreferences } = require('./lyrics-preferences.cjs');
const {
  OAUTH_PROTOCOL_SCHEME,
  findOAuthUrlInArgv,
  isOAuthOpenUrl,
  parseOAuthCallbackUrl,
} = require('./oauthCallback.cjs');

function readPackagedAppUrl() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'desktop-runtime-config.json'), 'utf8'));
    const url = new URL(String(raw?.appUrl || '').trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    return url.origin;
  } catch {
    return '';
  }
}

const appUrl = process.env.OPENMUSIC_URL
  || (app.isPackaged ? readPackagedAppUrl() || 'http://localhost:4000' : 'http://localhost:5173');
const expectedAppOrigin = (() => {
  try {
    return new URL(appUrl).origin;
  } catch {
    return '';
  }
})();
const appIcon = path.join(__dirname, 'openmusic.ico');
Menu.setApplicationMenu(null);

let mainWindow;
let tray;
let isQuitting = false;
let pendingOAuthCallback = null;
let mainWindowReadyForOAuth = false;
let mainWindowReloadTimer = null;
let mainWindowRetryCount = 0;
let lyricsWindow;
let lyricsControlWindow;
let lyricsSettingsWindow;
let lyricsStyle = { ...DEFAULT_LYRICS_STYLE };
let lyricsLocked = false;
let lyricsPosition = null;
let lyricsPreferencesPath = '';
let lyricsDragState = null;
let lyricsDragTimer = null;
let isAdjustingLyricsBounds = false;
let saveLyricsPrefsTimer = null;
let lyricsTopmostTimer = null;
let lyricsTopmostBurstTimers = [];
let lastTaskbarPointerAt = 0;
let lastForceReassertAt = 0;
let lyricsLockedPointerTimer = null;
let lyricsLockedHovering = false;
let lyricsLockedInteractive = false;
let lyricsContextMenuOpen = false;
let lastLyrics = {
  title: 'OpenMusic',
  artist: '',
  source: '',
  pic: '',
  activeText: '暂无歌词',
  translation: '',
  nextText: '',
  progress: null,
  isPlaying: false,
  elapsedSec: 0,
  durationSec: 0,
  favorited: false,
  playMode: 'order',
  canPause: true,
  canSkip: true,
  canSeek: false,
  canChangeMode: true,
};
const VALID_PLAY_MODES = new Set([
  'order',
  'shuffle',
  'user-round-robin',
  'favorite-shuffle',
  'room-blend',
  'artist-shuffle',
  'loop-one',
  'loop-all',
  'shuffle-loop',
]);
const VALID_LYRICS_ACTIONS = new Set(['open-app', 'toggle-play', 'prev', 'next', 'seek', 'toggle-favorite', 'cycle-play-mode']);
const GLOBAL_FAVORITE_SHORTCUT = 'Alt+Shift+L';
const GLOBAL_LOCK_SHORTCUT = 'Alt+Shift+K';
const PULSE_KINDS = new Set(['like', 'favorite', 'coincidence', 'info']);

function sanitizeLyricsPulse(value) {
  if (!value || typeof value !== 'object') return null;
  const kind = PULSE_KINDS.has(value.kind) ? value.kind : 'info';
  const text = typeof value.text === 'string' ? value.text.trim().slice(0, 80) : '';
  if (!text) return null;
  return { kind, text };
}

function triggerGlobalFavorite() {
  sendToWindow(mainWindow, 'global-toggle-favorite');
}

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isTrustedIpcSender(event, allowedWindows) {
  const sender = event?.sender;
  if (!sender || sender.isDestroyed()) return false;
  if (event.senderFrame && sender.mainFrame && event.senderFrame !== sender.mainFrame) return false;
  const matched = allowedWindows.find((win) => win && !win.isDestroyed() && win.webContents === sender);
  if (!matched) return false;
  const frameUrl = String(event?.senderFrame?.url || sender.getURL?.() || '').trim();
  if (matched === mainWindow) {
    if (!expectedAppOrigin || !frameUrl) return false;
    try {
      return new URL(frameUrl).origin === expectedAppOrigin;
    } catch {
      return false;
    }
  }
  return frameUrl.startsWith('file://');
}

function sendToWindow(win, channel, ...args) {
  if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) return;
  win.webContents.send(channel, ...args);
}

function isMainWindowOnExpectedOrigin() {
  if (!mainWindow || mainWindow.isDestroyed() || !expectedAppOrigin) return false;
  try {
    return new URL(mainWindow.webContents.getURL()).origin === expectedAppOrigin;
  } catch {
    return false;
  }
}

function attachNavigationGuards(win, allowedMode) {
  if (!win || win.isDestroyed()) return;
  const isAllowedTarget = (targetUrl) => {
    const raw = String(targetUrl || '').trim();
    if (!raw) return false;
    if (allowedMode === 'local-file') {
      return raw.startsWith('file://');
    }
    if (raw.startsWith('data:text/html')) return true;
    if (!expectedAppOrigin) return false;
    try {
      return new URL(raw).origin === expectedAppOrigin;
    } catch {
      return false;
    }
  };
  const guard = (event, targetUrl) => {
    if (isAllowedTarget(targetUrl)) return;
    event.preventDefault();
    if (allowedMode === 'app-origin' && isSafeExternalUrl(targetUrl)) {
      void shell.openExternal(String(targetUrl).trim());
    }
  };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
}

function buildOfflineRecoveryDataUrl(reasonText) {
  const safeReason = String(reasonText || '服务连接中断').replace(/[<>&"']/g, '');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>OpenMusic 正在重连</title><style>
    body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#09090b;color:#f4f4f5;font-family:"Microsoft YaHei UI",system-ui,sans-serif;user-select:none}
    h1{margin:0;font-size:16px;font-weight:600}
    p{margin:0;font-size:12.5px;color:#a1a1aa}
  </style></head><body><h1>正在重新连接音乐空间…</h1><p>${safeReason}，即将自动重试</p></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function scheduleMainWindowReconnect(reasonText) {
  if (isQuitting || !mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindowReloadTimer) clearTimeout(mainWindowReloadTimer);
  const delay = Math.min(15000, 1500 * (2 ** Math.min(mainWindowRetryCount++, 3)));
  try {
    void mainWindow.loadURL(buildOfflineRecoveryDataUrl(reasonText));
    if (!mainWindow.isVisible()) mainWindow.show();
  } catch {
    // ignore fallback render error
  }
  mainWindowReloadTimer = setTimeout(() => {
    mainWindowReloadTimer = null;
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(appUrl);
    }
  }, delay);
}

function handleIncomingProtocolUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  const parsed = parseOAuthCallbackUrl(rawUrl);
  if (!parsed && !isOAuthOpenUrl(rawUrl)) return false;
  showMainWindow();
  if (!parsed) return true;
  if (mainWindowReadyForOAuth && isMainWindowOnExpectedOrigin()) {
    pendingOAuthCallback = null;
    sendToWindow(mainWindow, 'oauth-callback', parsed);
  } else {
    pendingOAuthCallback = parsed;
  }
  return true;
}

function registerOAuthProtocolClient() {
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(OAUTH_PROTOCOL_SCHEME, process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient(OAUTH_PROTOCOL_SCHEME);
    }
  } catch {
    // 协议注册失败时不阻断桌面端启动
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#09090b',
    icon: appIcon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  attachNavigationGuards(mainWindow, 'app-origin');
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });
  const notifyVisibility = (visible) => {
    sendToWindow(mainWindow, 'window-visibility-change', Boolean(visible));
  };
  const syncActualVisibility = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    notifyVisibility(mainWindow.isVisible() && !mainWindow.isMinimized());
  };
  mainWindow.on('hide', () => {
    notifyVisibility(false);
    scheduleLyricsTopmostRestore();
  });
  mainWindow.on('minimize', () => {
    notifyVisibility(false);
    scheduleLyricsTopmostRestore();
  });
  mainWindow.on('show', () => {
    notifyVisibility(true);
    scheduleLyricsTopmostRestore();
  });
  mainWindow.on('restore', () => {
    notifyVisibility(true);
    scheduleLyricsTopmostRestore();
  });
  mainWindow.on('focus', () => {
    syncActualVisibility();
    scheduleLyricsTopmostRestore();
  });
  mainWindow.on('blur', () => {
    scheduleLyricsTopmostRestore();
  });
  mainWindow.on('close', (event) => {
    if (shouldHideToTray(isQuitting)) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    if (mainWindowReloadTimer) {
      clearTimeout(mainWindowReloadTimer);
      mainWindowReloadTimer = null;
    }
    mainWindowReadyForOAuth = false;
    mainWindow = undefined;
  });
  mainWindow.webContents.on('did-finish-load', () => {
    const onExpected = isMainWindowOnExpectedOrigin();
    mainWindowReadyForOAuth = onExpected;
    if (onExpected) {
      mainWindowRetryCount = 0;
      syncActualVisibility();
      if (lyricsWindow && !lyricsWindow.isDestroyed()) {
        sendToWindow(mainWindow, 'lyrics-opened');
      }
      if (pendingOAuthCallback) {
        const callbackPayload = pendingOAuthCallback;
        pendingOAuthCallback = null;
        sendToWindow(mainWindow, 'oauth-callback', callbackPayload);
      }
    }
  });
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (String(validatedURL || '').startsWith('data:')) return;
    scheduleMainWindowReconnect(errorDescription || `加载失败 (${errorCode})`);
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (isQuitting || details?.reason === 'clean-exit') return;
    scheduleMainWindowReconnect('渲染引擎已自动重启');
  });
  void mainWindow.loadURL(appUrl);
}

function saveLyricsPreferences() {
  if (!lyricsPreferencesPath) return;
  if (saveLyricsPrefsTimer) {
    clearTimeout(saveLyricsPrefsTimer);
    saveLyricsPrefsTimer = null;
  }
  writeLyricsPreferences(lyricsPreferencesPath, { locked: lyricsLocked, position: lyricsPosition, style: lyricsStyle });
}

function scheduleSaveLyricsPreferences() {
  if (!lyricsPreferencesPath) return;
  if (saveLyricsPrefsTimer) clearTimeout(saveLyricsPrefsTimer);
  saveLyricsPrefsTimer = setTimeout(() => {
    saveLyricsPrefsTimer = null;
    writeLyricsPreferences(lyricsPreferencesPath, { locked: lyricsLocked, position: lyricsPosition, style: lyricsStyle });
  }, 300);
}

function currentLyricsDisplay() {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    return screen.getDisplayMatching(lyricsWindow.getBounds());
  }
  const cursor = screen.getCursorScreenPoint();
  return screen.getDisplayNearestPoint(cursor) || screen.getPrimaryDisplay();
}

function stopLyricsTopmostGuard() {
  if (lyricsTopmostTimer) {
    clearInterval(lyricsTopmostTimer);
    lyricsTopmostTimer = null;
  }
  while (lyricsTopmostBurstTimers.length > 0) {
    clearTimeout(lyricsTopmostBurstTimers.pop());
  }
}

function liftOverlayAboveTaskbar(win, forceReassert = false) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized?.()) {
    win.restore();
    win.showInactive();
  }
  if (!win.isVisible()) return;
  if (forceReassert && process.platform === 'win32') {
    // Electron 在 Windows 下对已 topmost 窗口重复 setAlwaysOnTop(true) 可能跳过 SetWindowPos，
    // 在明确失焦/任务栏交互后的突发脉冲中重申一次可把被 Shell_TrayWnd 压住的窗口顶回最前。
    win.setAlwaysOnTop(false);
  }
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  if (process.platform === 'win32') {
    win.moveTop();
  }
}

function ensureLyricsTopmost(options = {}) {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  if (lyricsDragState || lyricsContextMenuOpen) return;
  const forceReassert = Boolean(options?.forceReassert);
  const isTaskbar = lyricsStyle.mode !== 'floating';
  if (isTaskbar) {
    if (lyricsWindow.isMinimized?.()) {
      lyricsWindow.restore();
      lyricsWindow.showInactive();
    }
    if (!lyricsWindow.isVisible()) return;
    liftOverlayAboveTaskbar(lyricsWindow, forceReassert);
  } else {
    if (!lyricsWindow.isVisible()) return;
    lyricsWindow.setAlwaysOnTop(true, 'floating');
  }
  if (lyricsControlWindow && !lyricsControlWindow.isDestroyed() && lyricsControlWindow.isVisible()) {
    liftOverlayAboveTaskbar(lyricsControlWindow, false);
  }
  if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed() && lyricsSettingsWindow.isVisible()) {
    liftOverlayAboveTaskbar(lyricsSettingsWindow, false);
  }
}

function scheduleLyricsTopmostRestore(delays = [40, 180, 460]) {
  if (!lyricsWindow || lyricsWindow.isDestroyed() || lyricsStyle.mode === 'floating') return;
  const list = Array.isArray(delays) ? delays : [delays];
  while (lyricsTopmostBurstTimers.length > 0) {
    clearTimeout(lyricsTopmostBurstTimers.pop());
  }
  list.forEach((delayMs, index) => {
    const timer = setTimeout(() => {
      lyricsTopmostBurstTimers = lyricsTopmostBurstTimers.filter((id) => id !== timer);
      // 第二拍若窗口仍被任务栏压住，做一次轻量重申以穿透 Win11 Shell_TrayWnd 激活置顶
      ensureLyricsTopmost({ forceReassert: index === 1 });
    }, Math.max(0, Number(delayMs) || 0));
    lyricsTopmostBurstTimers.push(timer);
  });
}

function tickLyricsTopmostGuard() {
  if (!lyricsWindow || lyricsWindow.isDestroyed() || lyricsStyle.mode === 'floating') return;
  if (lyricsDragState || lyricsContextMenuOpen) return;
  const now = Date.now();
  let shouldForce = false;
  try {
    const cursor = screen.getCursorScreenPoint();
    const bounds = lyricsWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const taskbarRect = detectTaskbarMetrics(display).barBounds;
    const onTaskbar = isPointInRect(cursor, taskbarRect);
    const onLyrics = isPointInRect(cursor, bounds);
    if (onTaskbar && !onLyrics) {
      lastTaskbarPointerAt = now;
    }
    // 用户光标在任务栏非歌词区交互（点击任务栏图标/空白处/开始菜单）或刚离开 2 秒内，
    // 按 650ms 节流重申置顶，避免在其他应用前置时点任务栏导致歌词被压在后面。
    if (!onLyrics && lastTaskbarPointerAt > 0 && now - lastTaskbarPointerAt <= 2200 && now - lastForceReassertAt >= 650) {
      lastForceReassertAt = now;
      shouldForce = true;
    }
  } catch {
    // 读光标异常时回退普通 moveTop
  }
  ensureLyricsTopmost({ forceReassert: shouldForce });
}

function syncLyricsTopmostGuard() {
  const shouldGuard = Boolean(
    process.platform === 'win32'
    && lyricsWindow
    && !lyricsWindow.isDestroyed()
    && lyricsStyle.mode !== 'floating',
  );
  if (!shouldGuard) {
    stopLyricsTopmostGuard();
    return;
  }
  if (!lyricsTopmostTimer) {
    lyricsTopmostTimer = setInterval(tickLyricsTopmostGuard, 250);
  }
}

function stopLockedPointerWatcher() {
  if (lyricsLockedPointerTimer) {
    clearInterval(lyricsLockedPointerTimer);
    lyricsLockedPointerTimer = null;
  }
  const wasHovering = lyricsLockedHovering;
  lyricsLockedHovering = false;
  lyricsLockedInteractive = false;
  if (wasHovering) {
    sendToWindow(lyricsWindow, 'lyrics-locked-hover', false);
  }
}

function pollLockedPointerState() {
  if (!lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed() || !lyricsWindow.isVisible()) {
    stopLockedPointerWatcher();
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  const bounds = lyricsWindow.getBounds();
  const insideWindow = isPointInRect(cursor, bounds);
  if (insideWindow !== lyricsLockedHovering) {
    lyricsLockedHovering = insideWindow;
    sendToWindow(lyricsWindow, 'lyrics-locked-hover', insideWindow);
  }
  const dockRect = computeLockedDockHitRect(bounds, lyricsStyle.mode);
  const inDock = insideWindow && isPointInRect(cursor, dockRect);
  if (inDock !== lyricsLockedInteractive) {
    lyricsLockedInteractive = inDock;
    if (inDock) {
      lyricsWindow.setIgnoreMouseEvents(false);
      ensureLyricsTopmost();
    } else {
      lyricsWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  }
}

function syncLockedPointerWatcher() {
  if (!lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed()) {
    stopLockedPointerWatcher();
    return;
  }
  if (!lyricsLockedPointerTimer) {
    lyricsLockedPointerTimer = setInterval(pollLockedPointerState, 100);
  }
  pollLockedPointerState();
}

function applyLyricsWindowInteractivity() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  const isTaskbar = lyricsStyle.mode !== 'floating';
  lyricsWindow.setAlwaysOnTop(true, isTaskbar ? 'screen-saver' : 'floating', isTaskbar ? 1 : 0);
  lyricsWindow.setMovable(!lyricsLocked);
  if (lyricsLocked) {
    if (!lyricsLockedInteractive) {
      lyricsWindow.setIgnoreMouseEvents(true, { forward: true });
    }
    syncLockedPointerWatcher();
  } else {
    stopLockedPointerWatcher();
    lyricsWindow.setIgnoreMouseEvents(false);
  }
  syncLyricsTopmostGuard();
}

function applyLyricsWindowGeometry(reposition = false) {
  if (!lyricsWindow || lyricsWindow.isDestroyed() || isAdjustingLyricsBounds) return;
  isAdjustingLyricsBounds = true;
  try {
    const display = currentLyricsDisplay();
    const size = resolveLyricsWindowSize(lyricsStyle, display);
    lyricsWindow.setMinimumSize(size.width, size.height);
    lyricsWindow.setMaximumSize(size.width, size.height);

    let nextPos;
    if (lyricsStyle.mode !== 'floating') {
      nextPos = computeTaskbarSlotPosition(lyricsStyle, size, display, lyricsPosition);
    } else if (!reposition && lyricsPosition) {
      nextPos = constrainBoundsToDisplay({ ...lyricsPosition, ...size }, display, 'floating');
    } else {
      const workArea = display.workArea;
      nextPos = {
        x: Math.round(workArea.x + (workArea.width - size.width) / 2),
        y: Math.max(workArea.y, workArea.y + workArea.height - size.height - 8),
      };
    }

    const current = lyricsWindow.getBounds();
    if (
      Math.abs(current.x - nextPos.x) > 1
      || Math.abs(current.y - nextPos.y) > 1
      || current.width !== size.width
      || current.height !== size.height
    ) {
      lyricsWindow.setBounds({ x: nextPos.x, y: nextPos.y, width: size.width, height: size.height });
    }
    syncLyricsControlWindowPosition();
    applyLyricsWindowInteractivity();
  } finally {
    isAdjustingLyricsBounds = false;
  }
}

function constrainLyricsWindow() {
  if (!lyricsWindow || lyricsWindow.isDestroyed() || isAdjustingLyricsBounds) return;
  isAdjustingLyricsBounds = true;
  try {
    const bounds = lyricsWindow.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const clamped = constrainBoundsToDisplay(bounds, display, lyricsStyle.mode);
    if (Math.abs(clamped.x - bounds.x) > 1 || Math.abs(clamped.y - bounds.y) > 1) {
      lyricsWindow.setPosition(clamped.x, clamped.y);
    }
  } finally {
    isAdjustingLyricsBounds = false;
  }
}

function broadcastLyricsLock() {
  sendToWindow(lyricsWindow, 'lyrics-lock-update', lyricsLocked);
  sendToWindow(lyricsControlWindow, 'lyrics-lock-update', lyricsLocked);
  sendToWindow(lyricsSettingsWindow, 'lyrics-lock-update', lyricsLocked);
}

function setLyricsLocked(locked, options = {}) {
  lyricsLocked = Boolean(locked);
  if (!lyricsLocked) {
    lyricsLockedInteractive = false;
  }
  applyLyricsWindowInteractivity();
  broadcastLyricsLock();
  if (options.notify) {
    sendToWindow(lyricsWindow, 'lyrics-pulse', {
      kind: 'info',
      text: lyricsLocked
        ? `已锁定并开启穿透（移至右侧解锁或按 ${GLOBAL_LOCK_SHORTCUT}）`
        : '已解锁歌词位置（关闭鼠标穿透）',
    });
  }
  refreshTrayMenu();
  saveLyricsPreferences();
}

function syncLyricsControlWindowPosition() {
  if (!lyricsControlWindow || lyricsControlWindow.isDestroyed() || !lyricsWindow || lyricsWindow.isDestroyed()) return;
  const bounds = lyricsWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const pos = computeControlPanelPosition(bounds, display);
  lyricsControlWindow.setBounds({
    x: pos.x,
    y: pos.y,
    width: LYRICS_CONTROL_PANEL_BOUNDS.width,
    height: LYRICS_CONTROL_PANEL_BOUNDS.height,
  });
}

function notifyControlPanelState() {
  const open = Boolean(lyricsControlWindow && !lyricsControlWindow.isDestroyed() && lyricsControlWindow.isVisible());
  sendToWindow(lyricsWindow, 'lyrics-control-state', open);
  refreshTrayMenu();
}

function closeLyricsControlPanel() {
  if (lyricsControlWindow && !lyricsControlWindow.isDestroyed()) {
    lyricsControlWindow.close();
  }
  lyricsControlWindow = undefined;
  notifyControlPanelState();
}

function toggleLyricsControlPanel(explicitOpen) {
  if (!lyricsWindow || lyricsWindow.isDestroyed() || lyricsStyle.mode === 'floating') {
    closeLyricsControlPanel();
    return false;
  }
  const currentlyOpen = Boolean(lyricsControlWindow && !lyricsControlWindow.isDestroyed() && lyricsControlWindow.isVisible());
  const shouldOpen = typeof explicitOpen === 'boolean' ? explicitOpen : !currentlyOpen;
  if (!shouldOpen) {
    closeLyricsControlPanel();
    return false;
  }
  if (lyricsControlWindow && !lyricsControlWindow.isDestroyed()) {
    syncLyricsControlWindowPosition();
    lyricsControlWindow.showInactive();
    ensureLyricsTopmost();
    notifyControlPanelState();
    return true;
  }
  const bounds = lyricsWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const pos = computeControlPanelPosition(bounds, display);
  lyricsControlWindow = new BrowserWindow({
    width: LYRICS_CONTROL_PANEL_BOUNDS.width,
    height: LYRICS_CONTROL_PANEL_BOUNDS.height,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
    title: 'TaskbarLyrics 播放控制',
    webPreferences: {
      preload: path.join(__dirname, 'lyrics-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  lyricsControlWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  attachNavigationGuards(lyricsControlWindow, 'local-file');
  lyricsControlWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  lyricsControlWindow.on('closed', () => {
    lyricsControlWindow = undefined;
    notifyControlPanelState();
  });
  void lyricsControlWindow.loadFile(path.join(__dirname, 'lyrics-control.html')).then(() => {
    if (!lyricsControlWindow || lyricsControlWindow.isDestroyed()) return;
    sendToWindow(lyricsControlWindow, 'lyrics-style-update', stylePayloadWithSystemTheme());
    sendToWindow(lyricsControlWindow, 'lyrics-update', lastLyrics);
    sendToWindow(lyricsControlWindow, 'lyrics-lock-update', lyricsLocked);
    syncLyricsControlWindowPosition();
    lyricsControlWindow.showInactive();
    ensureLyricsTopmost();
    notifyControlPanelState();
  });
  return true;
}

function stylePayloadWithSystemTheme() {
  return {
    ...lyricsStyle,
    systemDark: nativeTheme ? Boolean(nativeTheme.shouldUseDarkColors) : true,
  };
}

function broadcastLyricsStyle() {
  const payload = stylePayloadWithSystemTheme();
  sendToWindow(lyricsWindow, 'lyrics-style-update', payload);
  sendToWindow(lyricsControlWindow, 'lyrics-style-update', payload);
  sendToWindow(lyricsSettingsWindow, 'lyrics-style-update', payload);
}

function toggleLyricsDisplayMode() {
  const nextMode = lyricsStyle.mode === 'floating' ? 'taskbar' : 'floating';
  if (nextMode === 'floating') closeLyricsControlPanel();
  const patch = nextMode === 'floating'
    ? {
      mode: 'floating',
      width: 548,
      align: 'left',
      activeFontSize: Math.max(18, lyricsStyle.activeFontSize),
      translationFontSize: Math.max(13, lyricsStyle.translationFontSize),
    }
    : {
      mode: 'taskbar',
      width: 440,
      align: lyricsStyle.taskbarSlot === 'right' ? 'right' : 'left',
      activeFontSize: Math.min(15, lyricsStyle.activeFontSize),
      translationFontSize: Math.min(12, lyricsStyle.translationFontSize),
    };
  lyricsStyle = normalizeLyricsStyle({ ...lyricsStyle, ...patch });
  applyLyricsWindowGeometry(true);
  broadcastLyricsStyle();
  refreshTrayMenu();
  scheduleSaveLyricsPreferences();
}

function showLyricsSettings() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) {
    createLyricsWindow();
  }
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed()) {
    lyricsSettingsWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    lyricsSettingsWindow.show();
    if (process.platform === 'win32') lyricsSettingsWindow.moveTop();
    lyricsSettingsWindow.focus();
    return;
  }
  const parentBounds = lyricsWindow.getBounds();
  const width = 308;
  const height = 438;
  const workArea = screen.getDisplayMatching(parentBounds).workArea;
  const x = Math.min(Math.max(parentBounds.x, workArea.x + 8), Math.max(workArea.x + 8, workArea.x + workArea.width - width - 8));
  const y = Math.min(
    Math.max(workArea.y + 8, parentBounds.y - height - 8),
    Math.max(workArea.y + 8, workArea.y + workArea.height - height - 8),
  );
  lyricsSettingsWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#141519',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'lyrics-settings-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  lyricsSettingsWindow.setAlwaysOnTop(true, 'screen-saver', 1);
  attachNavigationGuards(lyricsSettingsWindow, 'local-file');
  lyricsSettingsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  lyricsSettingsWindow.once('ready-to-show', () => {
    if (!lyricsSettingsWindow || lyricsSettingsWindow.isDestroyed()) return;
    lyricsSettingsWindow.show();
    if (process.platform === 'win32') lyricsSettingsWindow.moveTop();
    lyricsSettingsWindow.focus();
  });
  lyricsSettingsWindow.on('closed', () => {
    lyricsSettingsWindow = undefined;
  });
  void lyricsSettingsWindow.loadFile(path.join(__dirname, 'lyrics-settings.html')).then(() => {
    sendToWindow(lyricsSettingsWindow, 'lyrics-lock-update', lyricsLocked);
  });
}

function openLyricsContextMenu() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  const isTaskbar = lyricsStyle.mode !== 'floating';
  const controlOpen = Boolean(lyricsControlWindow && !lyricsControlWindow.isDestroyed() && lyricsControlWindow.isVisible());
  const template = [
    ...(isTaskbar ? [{
      label: controlOpen ? '收起播放控制面板' : '展开播放控制面板（切歌/收藏）',
      click: () => toggleLyricsControlPanel(),
    }] : []),
    {
      label: isTaskbar ? '切换为桌面悬浮歌词' : '切换为任务栏嵌入 (TaskbarLyrics)',
      click: toggleLyricsDisplayMode,
    },
    {
      label: lyricsLocked ? `解锁歌词位置（关闭穿透 ${GLOBAL_LOCK_SHORTCUT}）` : `锁定并开启鼠标穿透 (${GLOBAL_LOCK_SHORTCUT})`,
      click: () => setLyricsLocked(!lyricsLocked, { notify: true }),
    },
    { label: '歌词样式设置…', click: showLyricsSettings },
    { type: 'separator' },
    {
      label: '关闭任务栏/桌面歌词',
      click: () => {
        if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.close();
      },
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  lyricsContextMenuOpen = true;
  menu.popup({
    window: lyricsWindow,
    callback: () => {
      lyricsContextMenuOpen = false;
      scheduleLyricsTopmostRestore(80);
    },
  });
}

function createLyricsWindow() {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) {
    lyricsWindow.showInactive();
    applyLyricsWindowInteractivity();
    sendToWindow(mainWindow, 'lyrics-opened');
    refreshTrayMenu();
    return;
  }
  const display = currentLyricsDisplay();
  const initialSize = resolveLyricsWindowSize(lyricsStyle, display);
  lyricsWindow = new BrowserWindow({
    width: initialSize.width,
    height: initialSize.height,
    minWidth: initialSize.width,
    minHeight: initialSize.height,
    maxWidth: initialSize.width,
    maxHeight: initialSize.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    focusable: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
    icon: appIcon,
    title: 'OpenMusic 任务栏歌词',
    webPreferences: {
      preload: path.join(__dirname, 'lyrics-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  lyricsWindow.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true });
  lyricsWindow.on('blur', () => scheduleLyricsTopmostRestore([40, 180]));
  lyricsWindow.on('minimize', () => {
    if (lyricsStyle.mode !== 'floating' && lyricsWindow && !lyricsWindow.isDestroyed()) {
      lyricsWindow.restore();
      lyricsWindow.showInactive();
      scheduleLyricsTopmostRestore([40, 180]);
    }
  });
  attachNavigationGuards(lyricsWindow, 'local-file');
  lyricsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  lyricsWindow.on('closed', () => {
    stopLyricsDragSession(false);
    lyricsContextMenuOpen = false;
    stopLyricsTopmostGuard();
    stopLockedPointerWatcher();
    if (saveLyricsPrefsTimer) saveLyricsPreferences();
    lyricsWindow = undefined;
    closeLyricsControlPanel();
    if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed()) lyricsSettingsWindow.close();
    sendToWindow(mainWindow, 'lyrics-closed');
    refreshTrayMenu();
  });
  lyricsWindow.on('will-resize', (event) => {
    event.preventDefault();
  });
  lyricsWindow.on('resize', () => {
    if (!lyricsWindow || lyricsWindow.isDestroyed() || isAdjustingLyricsBounds) return;
    const size = resolveLyricsWindowSize(lyricsStyle, currentLyricsDisplay());
    const bounds = lyricsWindow.getBounds();
    if (!bounds || (bounds.width === size.width && bounds.height === size.height)) return;
    isAdjustingLyricsBounds = true;
    try {
      lyricsWindow.setBounds(lockLyricsBounds(bounds, size));
    } finally {
      isAdjustingLyricsBounds = false;
    }
  });
  lyricsWindow.on('move', () => {
    if (!lyricsWindow || lyricsWindow.isDestroyed() || isAdjustingLyricsBounds || lyricsDragState) return;
    constrainLyricsWindow();
    const bounds = lyricsWindow.getBounds();
    if (!bounds) return;
    lyricsPosition = { x: bounds.x, y: bounds.y };
    syncLyricsControlWindowPosition();
    scheduleSaveLyricsPreferences();
  });
  lyricsWindow.webContents.on('context-menu', openLyricsContextMenu);
  applyLyricsWindowGeometry(true);
  sendToWindow(mainWindow, 'lyrics-opened');
  refreshTrayMenu();
  void lyricsWindow.loadFile(path.join(__dirname, 'lyrics.html')).then(() => {
    sendToWindow(lyricsWindow, 'lyrics-update', lastLyrics);
    broadcastLyricsStyle();
    sendToWindow(lyricsWindow, 'lyrics-lock-update', lyricsLocked);
  });
}

function sanitizeLyrics(value) {
  const text = (input, max) => (typeof input === 'string' ? input.slice(0, max) : '');
  let pic = text(value?.pic, 2048);
  if (pic) {
    try {
      pic = new URL(pic, appUrl).protocol.match(/^https?:$/) ? new URL(pic, appUrl).href : '';
    } catch {
      pic = '';
    }
  }
  const rawProgress = value?.progress;
  const progress = typeof rawProgress === 'number' && Number.isFinite(rawProgress)
    ? Math.max(0, Math.min(1, rawProgress))
    : null;
  const clampSec = (input) => {
    const n = Number(input);
    return Number.isFinite(n) && n >= 0 ? Math.min(86400, Math.round(n * 10) / 10) : 0;
  };
  const playMode = typeof value?.playMode === 'string' && VALID_PLAY_MODES.has(value.playMode)
    ? value.playMode
    : 'order';
  return {
    title: text(value?.title, 160),
    artist: text(value?.artist, 160),
    source: text(value?.source, 32),
    pic,
    activeText: text(value?.activeText, 500) || '暂无歌词',
    translation: text(value?.translation, 500),
    nextText: text(value?.nextText, 500),
    progress,
    isPlaying: Boolean(value?.isPlaying),
    elapsedSec: clampSec(value?.elapsedSec),
    durationSec: clampSec(value?.durationSec),
    favorited: Boolean(value?.favorited),
    playMode,
    canPause: value?.canPause !== false,
    canSkip: value?.canSkip !== false,
    canSeek: Boolean(value?.canSeek),
    canChangeMode: value?.canChangeMode !== false,
  };
}

ipcMain.handle('lyrics-open', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  createLyricsWindow();
});
ipcMain.handle('lyrics-close', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow, lyricsWindow])) return;
  if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.close();
});
ipcMain.handle('lyrics-is-open', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return false;
  return Boolean(lyricsWindow && !lyricsWindow.isDestroyed());
});
ipcMain.handle('lyrics-settings-open', (event) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow])) return;
  showLyricsSettings();
});
ipcMain.handle('lyrics-settings-close', (event) => {
  if (!isTrustedIpcSender(event, [lyricsSettingsWindow])) return;
  if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed()) lyricsSettingsWindow.close();
});
ipcMain.handle('lyrics-lock-get', (event) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow, lyricsSettingsWindow])) return false;
  return lyricsLocked;
});
ipcMain.handle('lyrics-lock-set', (event, value) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow, lyricsSettingsWindow])) return lyricsLocked;
  setLyricsLocked(Boolean(value));
  return lyricsLocked;
});
ipcMain.handle('lyrics-lock-toggle', (event) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow, lyricsSettingsWindow])) return lyricsLocked;
  setLyricsLocked(!lyricsLocked, { notify: true });
  return lyricsLocked;
});
ipcMain.handle('lyrics-mode-toggle', (event) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow])) return lyricsStyle.mode;
  toggleLyricsDisplayMode();
  return lyricsStyle.mode;
});
ipcMain.handle('lyrics-control-toggle', (event, explicitOpen) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow, mainWindow])) return false;
  return toggleLyricsControlPanel(typeof explicitOpen === 'boolean' ? explicitOpen : undefined);
});
ipcMain.on('lyrics-action', (event, rawAction) => {
  if (!isTrustedIpcSender(event, [lyricsWindow, lyricsControlWindow])) return;
  const type = typeof rawAction?.type === 'string' ? rawAction.type : '';
  if (!VALID_LYRICS_ACTIONS.has(type)) return;
  if (type === 'open-app') {
    showMainWindow();
    sendToWindow(mainWindow, 'lyrics-action', { type: 'open-app' });
    return;
  }
  if (type === 'toggle-favorite') {
    triggerGlobalFavorite();
    return;
  }
  if (type === 'seek') {
    const timeSec = Number(rawAction?.timeSec);
    if (!Number.isFinite(timeSec) || timeSec < 0) return;
    sendToWindow(mainWindow, 'lyrics-action', { type: 'seek', timeSec: Math.min(86400, Math.round(timeSec * 10) / 10) });
    return;
  }
  sendToWindow(mainWindow, 'lyrics-action', { type });
});
function stepLyricsDrag() {
  if (!lyricsDragState || lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed()) {
    stopLyricsDragSession(false);
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  if (cursor.x === lyricsDragState.lastCursorX && cursor.y === lyricsDragState.lastCursorY) return;
  lyricsDragState.lastCursorX = cursor.x;
  lyricsDragState.lastCursorY = cursor.y;

  const rawX = cursor.x - lyricsDragState.offsetX;
  const rawY = cursor.y - lyricsDragState.offsetY;
  const display = screen.getDisplayNearestPoint(cursor) || lyricsDragState.display || currentLyricsDisplay();
  const size = resolveLyricsWindowSize(lyricsStyle, display);

  let nextPos;
  if (lyricsStyle.mode !== 'floating') {
    nextPos = computeTaskbarSlotPosition(
      { ...lyricsStyle, taskbarSlot: 'custom' },
      size,
      display,
      { x: rawX, y: rawY },
    );
  } else {
    nextPos = constrainBoundsToDisplay(
      { x: Math.round(rawX), y: Math.round(rawY), width: size.width, height: size.height },
      display,
      'floating',
    );
  }

  if (
    nextPos.x === lyricsDragState.lastX
    && nextPos.y === lyricsDragState.lastY
    && size.width === lyricsDragState.lastW
    && size.height === lyricsDragState.lastH
  ) {
    return;
  }

  lyricsDragState.lastX = nextPos.x;
  lyricsDragState.lastY = nextPos.y;
  lyricsDragState.lastW = size.width;
  lyricsDragState.lastH = size.height;
  lyricsDragState.moved = true;
  lyricsPosition = { x: nextPos.x, y: nextPos.y };

  // Windows 高 DPI 下裸调 setPosition 易触发 1px 尺寸误差和 resize 回拉；
  // 统一使用 setBounds 锁定目标宽高并隔离 move/resize 回调，消除拖动抖动。
  isAdjustingLyricsBounds = true;
  try {
    lyricsWindow.setBounds({
      x: nextPos.x,
      y: nextPos.y,
      width: size.width,
      height: size.height,
    });
    if (lyricsControlWindow && !lyricsControlWindow.isDestroyed() && lyricsControlWindow.isVisible()) {
      syncLyricsControlWindowPosition();
    }
  } finally {
    isAdjustingLyricsBounds = false;
  }
}

function stopLyricsDragSession(commit = true) {
  if (lyricsDragTimer) {
    clearInterval(lyricsDragTimer);
    lyricsDragTimer = null;
  }
  const prev = lyricsDragState;
  lyricsDragState = null;
  if (!commit || !prev || !prev.moved) return;
  if (lyricsStyle.mode !== 'floating' && lyricsStyle.taskbarSlot !== 'custom') {
    lyricsStyle = normalizeLyricsStyle({ ...lyricsStyle, taskbarSlot: 'custom' });
    broadcastLyricsStyle();
  }
  syncLyricsControlWindowPosition();
  scheduleSaveLyricsPreferences();
}

ipcMain.on('lyrics-drag-start', (event) => {
  if (lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed() || !isTrustedIpcSender(event, [lyricsWindow])) return;
  stopLyricsDragSession(false);
  const cursor = screen.getCursorScreenPoint();
  const bounds = lyricsWindow.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const size = resolveLyricsWindowSize(lyricsStyle, display);
  lyricsDragState = {
    offsetX: cursor.x - bounds.x,
    offsetY: cursor.y - bounds.y,
    lastCursorX: cursor.x,
    lastCursorY: cursor.y,
    lastX: bounds.x,
    lastY: bounds.y,
    lastW: size.width,
    lastH: size.height,
    display,
    moved: false,
  };
  lyricsDragTimer = setInterval(stepLyricsDrag, 12);
});
ipcMain.on('lyrics-drag-move', (event) => {
  if (!lyricsDragState || lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed() || !isTrustedIpcSender(event, [lyricsWindow])) return;
  stepLyricsDrag();
});
ipcMain.on('lyrics-drag-end', (event) => {
  if (isTrustedIpcSender(event, [lyricsWindow])) stopLyricsDragSession(true);
});
ipcMain.on('lyrics-update', (event, value) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  lastLyrics = sanitizeLyrics(value);
  sendToWindow(lyricsWindow, 'lyrics-update', lastLyrics);
  sendToWindow(lyricsControlWindow, 'lyrics-update', lastLyrics);
});
ipcMain.on('lyrics-pulse', (event, value) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  const pulse = sanitizeLyricsPulse(value);
  if (!pulse) return;
  sendToWindow(lyricsWindow, 'lyrics-pulse', pulse);
});
ipcMain.handle('lyrics-style-get', (event) => (
  isTrustedIpcSender(event, [lyricsSettingsWindow, lyricsWindow]) ? stylePayloadWithSystemTheme() : null
));
ipcMain.on('lyrics-style-set', (event, value) => {
  if (!isTrustedIpcSender(event, [lyricsSettingsWindow])) return;
  const prevMode = lyricsStyle.mode;
  const prevSlot = lyricsStyle.taskbarSlot;
  const prevWidth = lyricsStyle.width;
  lyricsStyle = normalizeLyricsStyle({ ...lyricsStyle, ...value });
  if (lyricsStyle.mode === 'floating') closeLyricsControlPanel();
  if (
    prevMode !== lyricsStyle.mode
    || prevSlot !== lyricsStyle.taskbarSlot
    || prevWidth !== lyricsStyle.width
  ) {
    applyLyricsWindowGeometry(prevMode !== lyricsStyle.mode || prevSlot !== lyricsStyle.taskbarSlot);
  }
  broadcastLyricsStyle();
  refreshTrayMenu();
  scheduleSaveLyricsPreferences();
});

ipcMain.handle('app-show-main', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  showMainWindow();
});
ipcMain.handle('open-external', async (event, rawUrl) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return false;
  if (!isSafeExternalUrl(rawUrl)) return false;
  await shell.openExternal(String(rawUrl).trim());
  return true;
});
ipcMain.handle('oauth-consume-pending', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return null;
  const payload = pendingOAuthCallback;
  pendingOAuthCallback = null;
  return payload;
});
ipcMain.handle('app-quit', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  isQuitting = true;
  app.quit();
});

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed?.()) return;
  const lyricsOpen = Boolean(lyricsWindow && !lyricsWindow.isDestroyed());
  const isTaskbar = lyricsStyle.mode !== 'floating';
  const controlOpen = Boolean(lyricsControlWindow && !lyricsControlWindow.isDestroyed() && lyricsControlWindow.isVisible());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 OpenMusic', click: showMainWindow },
    {
      label: lyricsOpen ? '关闭任务栏/桌面歌词' : '打开任务栏歌词 (TaskbarLyrics)',
      click: () => {
        if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.close();
        else createLyricsWindow();
      },
    },
    ...(lyricsOpen && isTaskbar ? [{
      label: controlOpen ? '收起播放控制面板' : '展开播放控制面板（切歌/收藏）',
      click: () => toggleLyricsControlPanel(),
    }] : []),
    {
      label: lyricsLocked
        ? `解锁歌词位置（关闭穿透 ${GLOBAL_LOCK_SHORTCUT}）`
        : `锁定歌词位置（鼠标穿透 ${GLOBAL_LOCK_SHORTCUT}）`,
      enabled: lyricsOpen,
      click: () => setLyricsLocked(!lyricsLocked, { notify: true }),
    },
    {
      label: isTaskbar ? '切换为桌面悬浮歌词' : '切换为任务栏嵌入歌词',
      enabled: lyricsOpen,
      click: toggleLyricsDisplayMode,
    },
    { label: '歌词样式设置…', click: showLyricsSettings },
    { label: `收藏当前歌曲 (${GLOBAL_FAVORITE_SHORTCUT})`, click: triggerGlobalFavorite },
    { type: 'separator' },
    {
      label: '退出 OpenMusic',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]));
}

function createTray() {
  tray = new Tray(appIcon);
  tray.setToolTip('OpenMusic');
  refreshTrayMenu();
  tray.on('double-click', showMainWindow);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const incomingUrl = findOAuthUrlInArgv(argv);
    if (incomingUrl) {
      handleIncomingProtocolUrl(incomingUrl);
      return;
    }
    showMainWindow();
  });

  app.on('open-url', (event, rawUrl) => {
    event.preventDefault();
    if (app.isReady()) {
      handleIncomingProtocolUrl(rawUrl);
    } else {
      const parsed = parseOAuthCallbackUrl(rawUrl);
      if (parsed) pendingOAuthCallback = parsed;
    }
  });

  app.whenReady().then(() => {
    registerOAuthProtocolClient();
    const initialOAuthUrl = findOAuthUrlInArgv(process.argv);
    if (initialOAuthUrl) {
      const parsed = parseOAuthCallbackUrl(initialOAuthUrl);
      if (parsed) pendingOAuthCallback = parsed;
    }
    lyricsPreferencesPath = path.join(app.getPath('userData'), 'lyrics-preferences.json');
    const preferences = readLyricsPreferences(lyricsPreferencesPath);
    lyricsStyle = preferences.style;
    lyricsLocked = preferences.locked;
    lyricsPosition = preferences.position;
    createMainWindow();
    createTray();
    try {
      globalShortcut.register(GLOBAL_FAVORITE_SHORTCUT, triggerGlobalFavorite);
    } catch {
      // 快捷键被其他程序占用时静默降级，仍可从托盘菜单触发
    }
    try {
      globalShortcut.register(GLOBAL_LOCK_SHORTCUT, () => {
        if (lyricsWindow && !lyricsWindow.isDestroyed()) {
          setLyricsLocked(!lyricsLocked, { notify: true });
        }
      });
    } catch {
      // 快捷键被其他程序占用时静默降级，仍可从悬停胶囊/设置/托盘解锁
    }
    app.on('browser-window-blur', () => scheduleLyricsTopmostRestore());
    screen.on('display-metrics-changed', () => applyLyricsWindowGeometry(false));
    nativeTheme?.on?.('updated', () => broadcastLyricsStyle());
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
      else showMainWindow();
    });
  });
}

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* ignore */
  }
});
app.on('before-quit', () => {
  isQuitting = true;
  stopLyricsDragSession(false);
  stopLyricsTopmostGuard();
  stopLockedPointerWatcher();
  if (saveLyricsPrefsTimer) saveLyricsPreferences();
  try {
    tray?.destroy();
    tray = undefined;
  } catch {
    /* ignore */
  }
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
