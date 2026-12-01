const KEY_STATES = new Set(['recreated', 'existing_mismatch', 'legacy_mismatch', 'unknown']);
const AUDIO_CACHE_STATES = new Set(['present', 'empty', 'unknown']);
const DISPLAY_MODES = new Set(['standalone', 'browser', 'unknown']);
const MISMATCH_STAGES = new Set(['session', 'refresh', 'unknown']);
const MAX_STORAGE_MB = 10_000_000;

function clampStorageMb(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.min(MAX_STORAGE_MB, Math.round(value));
}

export function classifyBrowserFamily(userAgent) {
  const ua = typeof userAgent === 'string' ? userAgent.slice(0, 512) : '';
  if (!ua) return 'other';
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  if (/Electron\//i.test(ua)) return 'electron';
  if (/\b(?:iPhone|iPad|iPod)\b/i.test(ua)) return 'ios_webkit';
  if (/\bAndroid\b/i.test(ua) && (/;\s*wv\)/i.test(ua) || /Version\/[\d.]+.*Chrome\//i.test(ua))) {
    return 'android_webview';
  }
  if (/\bEdg(?:A|iOS)?\//i.test(ua)) return 'edge';
  if (/\bFirefox\//i.test(ua)) return 'firefox';
  if (/\b(?:Chrome|CriOS)\//i.test(ua)) return 'chrome';
  if (/\bSafari\//i.test(ua)) return 'safari';
  return 'other';
}

export function sanitizeDeviceMismatchReport(body) {
  const source = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const keyState = KEY_STATES.has(source.keyState) ? source.keyState : 'unknown';
  const audioCache = AUDIO_CACHE_STATES.has(source.audioCache) ? source.audioCache : 'unknown';
  const displayMode = DISPLAY_MODES.has(source.displayMode) ? source.displayMode : 'unknown';
  const stage = MISMATCH_STAGES.has(source.stage) ? source.stage : 'unknown';
  return {
    stage,
    keyState,
    storagePersisted: typeof source.storagePersisted === 'boolean' ? source.storagePersisted : null,
    quotaMb: clampStorageMb(source.quotaMb),
    usageMb: clampStorageMb(source.usageMb),
    audioCache,
    bucketIsolated: typeof source.bucketIsolated === 'boolean' ? source.bucketIsolated : null,
    displayMode,
  };
}

export function classifyDeviceMismatchCause({
  keyState,
  browserFamily,
  sessionAgeHours,
  storagePersisted,
  audioCache,
}) {
  if (keyState === 'existing_mismatch' || keyState === 'legacy_mismatch') {
    return 'existing_key_conflict';
  }
  if (
    keyState === 'recreated'
    && (browserFamily === 'ios_webkit' || browserFamily === 'safari')
    && typeof sessionAgeHours === 'number'
    && sessionAgeHours >= 168
  ) {
    return 'webkit_itp_7d';
  }
  if (keyState === 'recreated' && audioCache === 'empty' && storagePersisted === false) {
    return 'storage_evicted_or_cleared';
  }
  if (keyState === 'recreated') {
    return 'indexeddb_missing';
  }
  return 'unknown';
}

export function buildDeviceMismatchAuditDetail({ session, body, userAgent = '', now = Date.now() }) {
  const sanitized = sanitizeDeviceMismatchReport(body);
  const browserFamily = classifyBrowserFamily(userAgent);
  const sessionAgeHours = Number.isFinite(session?.createdAt)
    ? Math.max(0, Math.round((now - session.createdAt) / 3_600_000))
    : null;
  const likelyCause = classifyDeviceMismatchCause({
    ...sanitized,
    browserFamily,
    sessionAgeHours,
  });
  return {
    accountId: typeof session?.account?.id === 'string' ? session.account.id : '',
    sessionIdPrefix: typeof session?.sessionId === 'string' ? session.sessionId.slice(0, 6) : '',
    likelyCause,
    browserFamily,
    sessionAgeHours,
    ...sanitized,
  };
}
