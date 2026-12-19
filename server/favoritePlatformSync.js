const KEY_PREFIX = 'openmusic:favorite:sync-prefs:';
const OWNER_ID_PATTERN = /^[A-Za-z0-9_-]{4,96}$/u;
const SUPPORTED_PLATFORMS = new Set(['netease', 'tencent', 'kugou', 'qishui']);

export const DEFAULT_FAVORITE_SYNC_PREFS = Object.freeze({
  syncEnabled: false,
  syncUnfavorite: false,
});

function sanitizeOwnerId(rawId) {
  const id = String(rawId || '').trim();
  return OWNER_ID_PATTERN.test(id) ? id : '';
}

function prefsKey(ownerId) {
  return `${KEY_PREFIX}${ownerId}`;
}

export function normalizeFavoriteSyncPrefs(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FAVORITE_SYNC_PREFS };
  }
  return {
    syncEnabled: raw.syncEnabled === true,
    syncUnfavorite: raw.syncUnfavorite === true,
  };
}

export function parseFavoriteSyncPrefsPatch(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: '参数格式无效' };
  }
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(raw, 'syncEnabled')) {
    if (typeof raw.syncEnabled !== 'boolean') return { error: 'syncEnabled 必须为布尔值' };
    patch.syncEnabled = raw.syncEnabled;
  }
  if (Object.prototype.hasOwnProperty.call(raw, 'syncUnfavorite')) {
    if (typeof raw.syncUnfavorite !== 'boolean') return { error: 'syncUnfavorite 必须为布尔值' };
    patch.syncUnfavorite = raw.syncUnfavorite;
  }
  if (Object.keys(patch).length === 0) {
    return { error: '请至少指定一项同步开关设置' };
  }
  return { patch };
}

export function shouldSyncFavoriteAction(prefs, favorite) {
  const normalized = normalizeFavoriteSyncPrefs(prefs);
  if (!normalized.syncEnabled) return false;
  if (!favorite && !normalized.syncUnfavorite) return false;
  return true;
}

export function createFavoriteSyncPrefsStore({ getStore } = {}) {
  function requireStore() {
    const store = typeof getStore === 'function' ? getStore() : null;
    if (!store) {
      const error = new Error('收藏同步配置服务暂不可用，请稍后重试');
      error.code = 'REDIS_UNAVAILABLE';
      error.status = 503;
      throw error;
    }
    return store;
  }

  async function getPrefs(rawOwnerId) {
    const ownerId = sanitizeOwnerId(rawOwnerId);
    if (!ownerId) return { ...DEFAULT_FAVORITE_SYNC_PREFS };
    const store = typeof getStore === 'function' ? getStore() : null;
    if (!store) return { ...DEFAULT_FAVORITE_SYNC_PREFS };
    try {
      const raw = await store.get(prefsKey(ownerId));
      if (!raw) return { ...DEFAULT_FAVORITE_SYNC_PREFS };
      return normalizeFavoriteSyncPrefs(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_FAVORITE_SYNC_PREFS };
    }
  }

  async function setPrefs(rawOwnerId, rawInput) {
    const ownerId = sanitizeOwnerId(rawOwnerId);
    if (!ownerId) {
      const error = new Error('会话未就绪，请刷新页面后重试');
      error.code = 'AUTH_REQUIRED';
      error.status = 401;
      throw error;
    }
    const parsed = parseFavoriteSyncPrefsPatch(rawInput);
    if (parsed.error) {
      const error = new Error(parsed.error);
      error.code = 'INVALID_FAVORITE_SYNC_PREFS';
      error.status = 400;
      throw error;
    }
    const store = requireStore();
    const current = await getPrefs(ownerId);
    const next = normalizeFavoriteSyncPrefs({ ...current, ...parsed.patch });
    await store.set(prefsKey(ownerId), JSON.stringify({
      ...next,
      updatedAt: Date.now(),
    }));
    return next;
  }

  async function migratePrefs(rawFromId, rawToId) {
    const fromId = sanitizeOwnerId(rawFromId);
    const toId = sanitizeOwnerId(rawToId);
    if (!fromId || !toId || fromId === toId) return false;
    const store = typeof getStore === 'function' ? getStore() : null;
    if (!store) return false;
    try {
      const [fromRaw, toRaw] = await Promise.all([
        store.get(prefsKey(fromId)),
        store.get(prefsKey(toId)),
      ]);
      if (!fromRaw || toRaw) return false;
      const migrated = normalizeFavoriteSyncPrefs(JSON.parse(fromRaw));
      await store.set(prefsKey(toId), JSON.stringify({ ...migrated, updatedAt: Date.now() }));
      return true;
    } catch {
      return false;
    }
  }

  return { getPrefs, setPrefs, migratePrefs };
}

/**
 * 异步协调 OpenMusic 收藏与上游音乐平台「我喜欢」的同步：
 * - 同用户同曲短时防抖合并（狂点爱心只发最终态）
 * - 每用户每平台滑动窗口限流（防止上游风控）
 * - 永不阻塞或回滚 OpenMusic Redis 权威收藏
 */
export function createFavoritePlatformSyncCoordinator({
  getPrefs,
  resolveCredential,
  isPlatformEnabled = () => true,
  syncUpstream,
  onInvalidCredential = async () => {},
  onError = null,
  debounceMs = 350,
  rateWindowMs = 60_000,
  rateMax = 20,
  now = () => Date.now(),
} = {}) {
  const pendingTimers = new Map();
  const rateBuckets = new Map();

  function reportError(stage, error, meta = {}) {
    try {
      onError?.(error, { stage, ...meta });
    } catch {
      // ignore logger failures
    }
  }

  let lastRateSweepAt = 0;

  function consumeRateLimit(userId, platform) {
    const ts = now();
    const key = `${userId}:${platform}`;
    const entries = (rateBuckets.get(key) || []).filter((t) => ts - t < rateWindowMs);
    if (entries.length >= rateMax) {
      rateBuckets.delete(key);
      rateBuckets.set(key, entries);
      return false;
    }
    entries.push(ts);
    rateBuckets.delete(key);
    rateBuckets.set(key, entries);
    if (rateBuckets.size > 4096) {
      if (ts - lastRateSweepAt >= 10_000) {
        lastRateSweepAt = ts;
        for (const [bucketKey, timestamps] of rateBuckets.entries()) {
          if (!timestamps.some((t) => ts - t < rateWindowMs)) rateBuckets.delete(bucketKey);
        }
      }
      while (rateBuckets.size > 4096) {
        const oldest = rateBuckets.keys().next().value;
        if (oldest === undefined) break;
        rateBuckets.delete(oldest);
      }
    }
    return true;
  }

  async function executeSync(job) {
    const { userId, song, favorite, onResult } = job || {};
    const credentialResolver = typeof job?.resolveCredential === 'function'
      ? job.resolveCredential
      : resolveCredential;
    const platform = String(song?.source || '').trim().toLowerCase();
    const songId = String(song?.id || '').trim();
    const songName = String(song?.name || '').trim();
    if (!SUPPORTED_PLATFORMS.has(platform) || !songId) return null;

    let prefs;
    try {
      prefs = await getPrefs(userId);
    } catch (error) {
      reportError('get_prefs', error, { platform, songId });
      return null;
    }
    if (!shouldSyncFavoriteAction(prefs, favorite)) return null;
    if (!isPlatformEnabled(platform)) return null;

    if (typeof credentialResolver !== 'function') {
      reportError('resolve_credential_missing', new Error('resolveCredential is not a function'), { platform, songId });
      return null;
    }

    let entry = null;
    try {
      entry = await credentialResolver(platform);
    } catch (error) {
      reportError('resolve_credential', error, { platform, songId });
      entry = null;
    }
    if (!entry?.cookie || entry.account?.isValid === false) return null;

    if (!consumeRateLimit(userId, platform)) {
      const payload = {
        platform,
        songId,
        songName,
        like: Boolean(favorite),
        ok: false,
        code: 'FAVORITE_SYNC_RATE_LIMITED',
        error: '平台收藏同步过于频繁，本次未同步，请稍后再试',
      };
      onResult?.(payload);
      return payload;
    }

    let result;
    try {
      result = await syncUpstream({
        platform,
        id: songId,
        like: Boolean(favorite),
        name: songName,
        artist: String(song?.artist || '').trim(),
        cookie: entry.cookie,
        kugouPlatform: entry.account?.kugouPlatform || '',
        metingContext: job.metingContext,
      });
    } catch (error) {
      result = {
        ok: false,
        code: error?.code || 'UPSTREAM_REQUEST_FAILED',
        error: error?.message || '平台收藏同步失败',
      };
    }

    if (!result?.ok) {
      if (result?.code === 'MUSIC_ACCOUNT_INVALID') {
        try {
          await onInvalidCredential(entry, platform);
        } catch {
          // ignore invalidation failure
        }
      }
      const payload = {
        platform,
        songId,
        songName,
        like: Boolean(favorite),
        ok: false,
        code: result?.code || 'UPSTREAM_REQUEST_FAILED',
        error: result?.error || '平台收藏同步失败',
      };
      onResult?.(payload);
      return payload;
    }

    const payload = {
      platform,
      songId,
      songName,
      like: Boolean(favorite),
      ok: true,
    };
    onResult?.(payload);
    return payload;
  }

  function schedule({ userId, song, favorite, resolveCredential: jobResolver, metingContext, onResult }) {
    const cleanUserId = sanitizeOwnerId(userId);
    const platform = String(song?.source || '').trim().toLowerCase();
    const songId = String(song?.id || '').trim();
    if (!cleanUserId || !SUPPORTED_PLATFORMS.has(platform) || !songId) return;

    const dedupeKey = `${cleanUserId}:${platform}:${songId}`;
    const existing = pendingTimers.get(dedupeKey);
    if (existing) clearTimeout(existing.timer);

    const job = {
      userId: cleanUserId,
      song,
      favorite: Boolean(favorite),
      resolveCredential: jobResolver || resolveCredential,
      metingContext,
      onResult,
    };
    if (debounceMs <= 0) {
      void executeSync(job);
      return;
    }
    const timer = setTimeout(() => {
      pendingTimers.delete(dedupeKey);
      void executeSync(job);
    }, debounceMs);
    if (typeof timer.unref === 'function') timer.unref();
    pendingTimers.set(dedupeKey, { timer, job });
  }

  function dispose() {
    for (const { timer } of pendingTimers.values()) clearTimeout(timer);
    pendingTimers.clear();
  }

  return { schedule, executeSync, dispose };
}
