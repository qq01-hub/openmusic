const { app, BrowserWindow, globalShortcut, ipcMain, Menu, screen, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { TRAY_LYRICS_BOUNDS, lockLyricsBounds, shouldHideToTray } = require('./windowBehavior.cjs');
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
let lyricsWindow;
let lyricsSettingsWindow;
let lyricsStyle = { ...DEFAULT_LYRICS_STYLE };
let lyricsLocked = false;
let lyricsPosition = null;
let lyricsPreferencesPath = '';
let lyricsDragOffset = null;
let saveLyricsPrefsTimer = null;
let lastLyrics = { title: 'OpenMusic', artist: '', source: '', pic: '', activeText: '暂无歌词', translation: '', nextText: '' };
const GLOBAL_FAVORITE_SHORTCUT = 'Alt+Shift+L';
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

function handleIncomingProtocolUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  const parsed = parseOAuthCallbackUrl(rawUrl);
  if (!parsed && !isOAuthOpenUrl(rawUrl)) return false;
  showMainWindow();
  if (!parsed) return true;
  pendingOAuthCallback = parsed;
  if (mainWindowReadyForOAuth && isMainWindowOnExpectedOrigin()) {
    sendToWindow(mainWindow, 'oauth-callback', parsed);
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
    width: 1600, height: 920, minWidth: 1080, minHeight: 700,
    backgroundColor: '#09090b', icon: appIcon, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
    },
  });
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
  mainWindow.on('hide', () => notifyVisibility(false));
  mainWindow.on('minimize', () => notifyVisibility(false));
  mainWindow.on('show', () => notifyVisibility(true));
  mainWindow.on('restore', () => notifyVisibility(true));
  mainWindow.on('close', (event) => { if (shouldHideToTray(isQuitting)) { event.preventDefault(); mainWindow.hide(); } });
  mainWindow.on('closed', () => {
    mainWindowReadyForOAuth = false;
    mainWindow = undefined;
  });
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindowReadyForOAuth = isMainWindowOnExpectedOrigin();
    if (mainWindowReadyForOAuth && pendingOAuthCallback) {
      sendToWindow(mainWindow, 'oauth-callback', pendingOAuthCallback);
    }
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

function setLyricsLocked(locked) {
  lyricsLocked = Boolean(locked);
  if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.setMovable(!lyricsLocked);
  sendToWindow(lyricsWindow, 'lyrics-lock-update', lyricsLocked);
  saveLyricsPreferences();
}

function lyricsWorkArea() {
  const point = lyricsWindow && !lyricsWindow.isDestroyed() ? lyricsWindow.getBounds() : screen.getCursorScreenPoint();
  return screen.getDisplayMatching(typeof point.width === 'number' && typeof point.height === 'number' ? point : { x: point.x, y: point.y, width: 1, height: 1 }).workArea;
}

function positionLyricsWindow() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  const workArea = lyricsWorkArea();
  const [width, height] = lyricsWindow.getSize();
  if (lyricsPosition) {
    lyricsWindow.setPosition(lyricsPosition.x, lyricsPosition.y);
    constrainLyricsWindow();
    return;
  }
  lyricsWindow.setPosition(
    Math.round(workArea.x + (workArea.width - width) / 2),
    Math.max(workArea.y, workArea.y + workArea.height - height - 6),
  );
}

function constrainLyricsWindow() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  const bounds = lyricsWindow.getBounds();
  const workArea = screen.getDisplayMatching(bounds).workArea;
  const maxX = workArea.x + workArea.width - bounds.width;
  const maxY = workArea.y + workArea.height - bounds.height;
  const x = Math.min(Math.max(bounds.x, workArea.x), maxX);
  const y = Math.min(Math.max(bounds.y, workArea.y), maxY);
  if (x !== bounds.x || y !== bounds.y) lyricsWindow.setPosition(x, y);
}

function showLyricsSettings() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed()) { lyricsSettingsWindow.show(); lyricsSettingsWindow.focus(); return; }
  const parentBounds = lyricsWindow.getBounds();
  const width = 266;
  const height = 258;
  const workArea = screen.getDisplayMatching(parentBounds).workArea;
  const x = Math.min(Math.max(parentBounds.x + parentBounds.width - width, workArea.x), workArea.x + workArea.width - width);
  const y = Math.max(workArea.y, parentBounds.y - height - 8);
  lyricsSettingsWindow = new BrowserWindow({
    width, height, x, y, parent: lyricsWindow, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true,
    backgroundColor: '#151515', show: false,
    webPreferences: { preload: path.join(__dirname, 'lyrics-settings-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  lyricsSettingsWindow.once('ready-to-show', () => lyricsSettingsWindow?.show());
  lyricsSettingsWindow.on('closed', () => { lyricsSettingsWindow = undefined; });
  void lyricsSettingsWindow.loadFile(path.join(__dirname, 'lyrics-settings.html'));
}

function openLyricsContextMenu() {
  if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
  const menu = Menu.buildFromTemplate([
    { label: lyricsLocked ? '解锁歌词位置' : '锁定歌词位置', click: () => setLyricsLocked(!lyricsLocked) },
    { label: '歌词样式…', click: showLyricsSettings },
    { type: 'separator' },
    { label: '关闭桌面歌词', click: () => { if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.close(); } },
  ]);
  menu.popup({ window: lyricsWindow });
}

function createLyricsWindow() {
  if (lyricsWindow && !lyricsWindow.isDestroyed()) { lyricsWindow.showInactive(); return; }
  lyricsWindow = new BrowserWindow({
    width: TRAY_LYRICS_BOUNDS.width, height: TRAY_LYRICS_BOUNDS.height,
    minWidth: TRAY_LYRICS_BOUNDS.width, minHeight: TRAY_LYRICS_BOUNDS.height,
    maxWidth: TRAY_LYRICS_BOUNDS.width, maxHeight: TRAY_LYRICS_BOUNDS.height,
    frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true, focusable: false,
    resizable: false, skipTaskbar: true, hasShadow: false, icon: appIcon, title: 'OpenMusic 桌面歌词',
    webPreferences: { preload: path.join(__dirname, 'lyrics-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  lyricsWindow.setAlwaysOnTop(true, 'floating');
  lyricsWindow.setMovable(!lyricsLocked);
  lyricsWindow.on('closed', () => {
    lyricsDragOffset = null;
    if (saveLyricsPrefsTimer) saveLyricsPreferences();
    lyricsWindow = undefined;
    if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed()) lyricsSettingsWindow.close();
    sendToWindow(mainWindow, 'lyrics-closed');
  });
  lyricsWindow.on('will-resize', (event) => { event.preventDefault(); });
  lyricsWindow.on('resize', () => {
    if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
    const bounds = lyricsWindow.getBounds();
    if (!bounds || (bounds.width === TRAY_LYRICS_BOUNDS.width && bounds.height === TRAY_LYRICS_BOUNDS.height)) return;
    lyricsWindow.setBounds(lockLyricsBounds(bounds));
  });
  lyricsWindow.on('move', () => {
    constrainLyricsWindow();
    if (!lyricsWindow || lyricsWindow.isDestroyed()) return;
    const bounds = lyricsWindow.getBounds();
    if (!bounds) return;
    lyricsPosition = { x: bounds.x, y: bounds.y };
    scheduleSaveLyricsPreferences();
  });
  lyricsWindow.webContents.on('context-menu', openLyricsContextMenu);
  positionLyricsWindow();
  lyricsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void lyricsWindow.loadFile(path.join(__dirname, 'lyrics.html')).then(() => {
    sendToWindow(lyricsWindow, 'lyrics-update', lastLyrics);
    sendToWindow(lyricsWindow, 'lyrics-style-update', lyricsStyle);
    sendToWindow(lyricsWindow, 'lyrics-lock-update', lyricsLocked);
  });
}

function sanitizeLyrics(value) {
  const text = (input, max) => typeof input === 'string' ? input.slice(0, max) : '';
  let pic = text(value?.pic, 2048);
  if (pic) {
    try { pic = new URL(pic, appUrl).protocol.match(/^https?:$/) ? new URL(pic, appUrl).href : ''; } catch { pic = ''; }
  }
  return { title: text(value?.title, 160), artist: text(value?.artist, 160), source: text(value?.source, 32), pic, activeText: text(value?.activeText, 500) || '暂无歌词', translation: text(value?.translation, 500), nextText: text(value?.nextText, 500) };
}

function broadcastLyricsStyle() {
  sendToWindow(lyricsWindow, 'lyrics-style-update', lyricsStyle);
  sendToWindow(lyricsSettingsWindow, 'lyrics-style-update', lyricsStyle);
}

ipcMain.handle('lyrics-open', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  createLyricsWindow();
});
ipcMain.handle('lyrics-close', (event) => {
  if (!isTrustedIpcSender(event, [mainWindow, lyricsWindow])) return;
  if (lyricsWindow && !lyricsWindow.isDestroyed()) lyricsWindow.close();
});
ipcMain.handle('lyrics-settings-open', (event) => {
  if (!isTrustedIpcSender(event, [lyricsWindow])) return;
  showLyricsSettings();
});
ipcMain.handle('lyrics-settings-close', (event) => {
  if (!isTrustedIpcSender(event, [lyricsSettingsWindow])) return;
  if (lyricsSettingsWindow && !lyricsSettingsWindow.isDestroyed()) lyricsSettingsWindow.close();
});
ipcMain.handle('lyrics-lock-toggle', (event) => {
  if (!isTrustedIpcSender(event, [lyricsWindow])) return lyricsLocked;
  setLyricsLocked(!lyricsLocked);
  return lyricsLocked;
});
ipcMain.on('lyrics-drag-start', (event) => {
  if (lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed() || !isTrustedIpcSender(event, [lyricsWindow])) return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = lyricsWindow.getBounds();
  lyricsDragOffset = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };
});
ipcMain.on('lyrics-drag-move', (event) => {
  if (!lyricsDragOffset || lyricsLocked || !lyricsWindow || lyricsWindow.isDestroyed() || !isTrustedIpcSender(event, [lyricsWindow])) return;
  const cursor = screen.getCursorScreenPoint();
  lyricsWindow.setPosition(cursor.x - lyricsDragOffset.x, cursor.y - lyricsDragOffset.y);
  constrainLyricsWindow();
});
ipcMain.on('lyrics-drag-end', (event) => {
  if (isTrustedIpcSender(event, [lyricsWindow])) lyricsDragOffset = null;
});
ipcMain.on('lyrics-update', (event, value) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  lastLyrics = sanitizeLyrics(value);
  sendToWindow(lyricsWindow, 'lyrics-update', lastLyrics);
});
ipcMain.on('lyrics-pulse', (event, value) => {
  if (!isTrustedIpcSender(event, [mainWindow])) return;
  const pulse = sanitizeLyricsPulse(value);
  if (!pulse) return;
  sendToWindow(lyricsWindow, 'lyrics-pulse', pulse);
});
ipcMain.handle('lyrics-style-get', (event) => (
  isTrustedIpcSender(event, [lyricsSettingsWindow, lyricsWindow]) ? lyricsStyle : null
));
ipcMain.on('lyrics-style-set', (event, value) => {
  if (!isTrustedIpcSender(event, [lyricsSettingsWindow])) return;
  lyricsStyle = normalizeLyricsStyle({ ...lyricsStyle, ...value });
  broadcastLyricsStyle();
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

function createTray() {
  tray = new Tray(appIcon);
  tray.setToolTip('OpenMusic');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 OpenMusic', click: showMainWindow },
    { label: '打开桌面歌词', click: createLyricsWindow },
    { label: `收藏当前歌曲 (${GLOBAL_FAVORITE_SHORTCUT})`, click: triggerGlobalFavorite },
    { type: 'separator' },
    { label: '退出 OpenMusic', click: () => { isQuitting = true; app.quit(); } },
  ]));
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
    createMainWindow(); createTray();
    try {
      globalShortcut.register(GLOBAL_FAVORITE_SHORTCUT, triggerGlobalFavorite);
    } catch {
      // 快捷键被其他程序占用时静默降级，仍可从托盘菜单触发
    }
    screen.on('display-metrics-changed', () => constrainLyricsWindow());
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); else showMainWindow(); });
  });
}
app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
});
app.on('before-quit', () => {
  isQuitting = true;
  if (saveLyricsPrefsTimer) saveLyricsPreferences();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
