import type { Song } from '../types';
import { isWebAudioSafeMediaUrl } from './mediaProxyUrl';

const DATABASE_NAME = 'openmusic-song-audio-v1';
const AUDIO_STORAGE_BUCKET = 'openmusic-song-audio';
const AUDIO_STORE = 'audio';
const META_STORE = 'metadata';
const DESKTOP_MAX_CACHE_BYTES = 256 * 1024 * 1024;
const MOBILE_MAX_CACHE_BYTES = 128 * 1024 * 1024;
const DESKTOP_MAX_SONG_BYTES = 48 * 1024 * 1024;
const MOBILE_MAX_SONG_BYTES = 20 * 1024 * 1024;
const DESKTOP_MAX_CACHE_SONGS = 32;
const MOBILE_MAX_CACHE_SONGS = 24;
const MAX_AUTO_CACHE_DURATION_MS = 12 * 60 * 1000;
const LOSSLESS_QUALITY_PATTERN = /无损|母带|沉浸|环绕|空间|全景|flac|hires|hi-res|jymaster|jyeffect|sky|lossless|dolby/iu;
const CACHE_TTL_MS = 7 * 24 * 60 * 60_000;
const MIN_STORAGE_RESERVE_BYTES = 256 * 1024 * 1024;
const STORAGE_RESERVE_RATIO = 0.25;

type StorageBucketLike = {
  indexedDB?: IDBFactory;
};

type StorageBucketManagerLike = {
  open: (name: string, options?: { persisted?: boolean; durability?: 'strict' | 'relaxed' }) => Promise<StorageBucketLike>;
};

type IndexedDbWithDatabases = IDBFactory & {
  databases?: () => Promise<Array<{ name?: string }>>;
};

type NetworkConnectionLike = {
  saveData?: boolean;
  effectiveType?: string;
};

function isMobileCacheProfile(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/iu.test(ua)) return true;
  try {
    return window.matchMedia?.('(pointer: coarse)')?.matches === true;
  } catch {
    return false;
  }
}

function getCacheLimits() {
  const mobile = isMobileCacheProfile();
  return {
    mobile,
    maxCacheBytes: mobile ? MOBILE_MAX_CACHE_BYTES : DESKTOP_MAX_CACHE_BYTES,
    maxSongBytes: mobile ? MOBILE_MAX_SONG_BYTES : DESKTOP_MAX_SONG_BYTES,
    maxCacheSongs: mobile ? MOBILE_MAX_CACHE_SONGS : DESKTOP_MAX_CACHE_SONGS,
  };
}

function isConstrainedNetwork(): boolean {
  if (typeof navigator === 'undefined') return false;
  const connection = (navigator as Navigator & { connection?: NetworkConnectionLike }).connection;
  if (!connection) return false;
  if (connection.saveData) return true;
  const effectiveType = String(connection.effectiveType || '').toLowerCase();
  return effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';
}

export function shouldAutoCacheSongAudio(qualityLabel?: string, durationMs?: number): boolean {
  if (typeof indexedDB === 'undefined') return false;
  if (isMobileCacheProfile() || isConstrainedNetwork()) return false;
  if (qualityLabel && LOSSLESS_QUALITY_PATTERN.test(qualityLabel)) return false;
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > MAX_AUTO_CACHE_DURATION_MS) return false;
  return true;
}

export function calculateSafeAudioCacheBudget(
  maxCacheBytes: number,
  quota?: number,
  usage?: number,
  existingCacheBytes = 0,
): number {
  if (!Number.isFinite(quota) || quota === undefined || quota <= 0) return maxCacheBytes;
  const reserve = Math.max(MIN_STORAGE_RESERVE_BYTES, Math.floor(quota * STORAGE_RESERVE_RATIO));
  const safeTotal = Math.max(0, quota - reserve);
  const normalizedExisting = Number.isFinite(existingCacheBytes) && existingCacheBytes > 0 ? existingCacheBytes : 0;
  const otherUsage = Number.isFinite(usage) && usage !== undefined && usage >= 0
    ? Math.max(0, usage - normalizedExisting)
    : 0;
  const available = Math.max(0, safeTotal - otherUsage);
  return Math.min(maxCacheBytes, available);
}

async function readStorageEstimate(): Promise<{ quota?: number; usage?: number } | null> {
  if (typeof navigator === 'undefined' || typeof navigator.storage?.estimate !== 'function') {
    return null;
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      quota: Number(estimate?.quota),
      usage: Number(estimate?.usage),
    };
  } catch {
    return null;
  }
}

type CacheMetadata = { key: string; size: number; createdAt: number; usedAt: number };
type CachedAudioFallback = (url: string, time: number) => Promise<void>;
type LocalAudioSource = {
  key: string;
  objectUrl: string;
  remoteUrl: string;
  resolveFallback?: () => Promise<string>;
  applyFallback?: CachedAudioFallback;
};

const pendingDownloads = new Map<string, Promise<void>>();
const rejectedKeys = new Set<string>();
const localSources = new WeakMap<HTMLAudioElement, LocalAudioSource>();
const sourceRecoveries = new WeakMap<HTMLAudioElement, Promise<void>>();
const recoveryListeners = new WeakSet<HTMLAudioElement>();
let downloadChain: Promise<void> = Promise.resolve();
let databasePromise: Promise<IDBDatabase | null> | null = null;
let bucketFactoryPromise: Promise<{ factory: IDBFactory; isolated: boolean } | null> | null = null;
let legacyDefaultCleanupScheduled = false;

function resolveAudioIndexedDb(): Promise<{ factory: IDBFactory; isolated: boolean } | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (bucketFactoryPromise) return bucketFactoryPromise;
  let pending: Promise<{ factory: IDBFactory; isolated: boolean } | null> | null = null;
  pending = (async () => {
    const bucketManager = typeof navigator !== 'undefined'
      ? (navigator as Navigator & { storageBuckets?: StorageBucketManagerLike }).storageBuckets
      : undefined;
    if (bucketManager && typeof bucketManager.open === 'function') {
      try {
        // 独立非持久化桶：磁盘紧张时优先淘汰音频缓存，不连带清空默认桶里的设备密钥
        const bucket = await bucketManager.open(AUDIO_STORAGE_BUCKET, {
          persisted: false,
          durability: 'relaxed',
        });
        if (bucket?.indexedDB && bucket.indexedDB !== indexedDB) {
          return { factory: bucket.indexedDB, isolated: true };
        }
      } catch {
        // 浏览器不支持或策略拒绝独立桶时回退默认 IndexedDB
      }
    }
    return { factory: indexedDB, isolated: false };
  })().catch(() => {
    if (bucketFactoryPromise === pending) bucketFactoryPromise = null;
    return typeof indexedDB !== 'undefined' ? { factory: indexedDB, isolated: false } : null;
  });
  bucketFactoryPromise = pending;
  return pending;
}

function cleanupLegacyDefaultAudioCache(): void {
  if (legacyDefaultCleanupScheduled || typeof indexedDB === 'undefined' || typeof indexedDB.deleteDatabase !== 'function') {
    return;
  }
  legacyDefaultCleanupScheduled = true;
  try {
    indexedDB.deleteDatabase(DATABASE_NAME);
  } catch {
    // 清理旧缓存库失败不影响当前播放与独立桶写入
  }
}

export function cleanupLegacyDefaultAudioCacheIfIsolated(): void {
  if (legacyDefaultCleanupScheduled || typeof indexedDB === 'undefined') return;
  void resolveAudioIndexedDb().then((resolved) => {
    if (resolved?.isolated) cleanupLegacyDefaultAudioCache();
  }).catch(() => undefined);
}

export async function inspectSongAudioCacheStatus(): Promise<{
  audioCache: 'present' | 'empty' | 'unknown';
  bucketIsolated: boolean | null;
}> {
  const resolved = await resolveAudioIndexedDb();
  if (!resolved) return { audioCache: 'unknown', bucketIsolated: null };
  const factory = resolved.factory as IndexedDbWithDatabases;
  if (typeof factory.databases !== 'function') {
    return { audioCache: 'unknown', bucketIsolated: resolved.isolated };
  }
  try {
    const listed = await Promise.race([
      factory.databases(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    if (!Array.isArray(listed)) return { audioCache: 'unknown', bucketIsolated: resolved.isolated };
    if (!listed.some((item) => item?.name === DATABASE_NAME)) {
      return { audioCache: 'empty', bucketIsolated: resolved.isolated };
    }
    const count = await new Promise<number | null>((resolve) => {
      let settled = false;
      const finish = (value: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => finish(null), 500);
      try {
        const openRequest = factory.open(DATABASE_NAME, 1);
        openRequest.onsuccess = () => {
          const db = openRequest.result;
          if (!db.objectStoreNames.contains(META_STORE)) {
            db.close();
            finish(0);
            return;
          }
          try {
            const tx = db.transaction(META_STORE, 'readonly');
            const countRequest = tx.objectStore(META_STORE).count();
            countRequest.onsuccess = () => { db.close(); finish(Number(countRequest.result) || 0); };
            countRequest.onerror = () => { db.close(); finish(null); };
          } catch {
            db.close();
            finish(null);
          }
        };
        openRequest.onerror = () => finish(null);
        openRequest.onblocked = () => finish(null);
      } catch {
        finish(null);
      }
    });
    if (count === null) return { audioCache: 'unknown', bucketIsolated: resolved.isolated };
    return { audioCache: count > 0 ? 'present' : 'empty', bucketIsolated: resolved.isolated };
  } catch {
    return { audioCache: 'unknown', bucketIsolated: resolved.isolated };
  }
}

/** 不含用户、房间、queueId 或临时签名，同一设备按平台、歌曲和实际音质复用 */
export function songAudioCacheKey(song: Pick<Song, 'id' | 'source'>, quality?: string): string {
  return JSON.stringify([song.source || 'netease', String(song.id), quality?.trim() || 'default']);
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (databasePromise) return databasePromise;
  let pending: Promise<IDBDatabase | null> | null = null;
  const clearIfCurrent = () => {
    if (databasePromise === pending) databasePromise = null;
  };
  pending = (async (): Promise<IDBDatabase | null> => {
    const resolved = await resolveAudioIndexedDb();
    if (!resolved) {
      clearIfCurrent();
      return null;
    }
    return await new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const finish = (db: IDBDatabase | null) => {
        if (settled) { db?.close(); return; }
        settled = true;
        clearTimeout(timer);
        if (!db) clearIfCurrent();
        resolve(db);
      };
      // 隐私模式、升级阻塞或磁盘故障不能阻塞正常在线播放
      const timer = setTimeout(() => finish(null), 1000);
      try {
        const request = resolved.factory.open(DATABASE_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(AUDIO_STORE)) db.createObjectStore(AUDIO_STORE);
          if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'key' });
        };
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            clearIfCurrent();
            db.close();
          };
          db.onclose = () => {
            clearIfCurrent();
          };
          if (resolved.isolated) cleanupLegacyDefaultAudioCache();
          finish(db);
        };
        request.onerror = () => finish(null);
        request.onblocked = () => finish(null);
      } catch {
        finish(null);
      }
    });
  })();
  databasePromise = pending;
  return pending;
}

function safeAbortTransaction(tx: IDBTransaction): void {
  try {
    tx.abort();
  } catch {
    // 事务已自动提交或中止时，部分移动端 WebView/浏览器会抛 InvalidStateError
  }
}

export async function getCachedSongAudio(key: string): Promise<Blob | null> {
  if (rejectedKeys.has(key)) return null;
  const db = await openDatabase();
  if (!db) return null;
  try {
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction([AUDIO_STORE, META_STORE], 'readwrite');
      let result: Blob | null = null;
      let settled = false;
      const finish = (value: Blob | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        safeAbortTransaction(tx);
        finish(null);
      }, 500);
      const metadata = tx.objectStore(META_STORE);
      const audio = tx.objectStore(AUDIO_STORE);
      const request = metadata.get(key);
      request.onsuccess = () => {
        const meta = request.result as CacheMetadata | undefined;
        if (!meta) return;
        if (!Number.isFinite(meta.createdAt) || Date.now() - meta.createdAt > CACHE_TTL_MS) {
          metadata.delete(key);
          audio.delete(key);
          return;
        }
        const content = audio.get(key);
        content.onsuccess = () => {
          const blob = content.result;
          if (blob instanceof Blob && blob.size > 0 && blob.size === meta.size && blob.size <= DESKTOP_MAX_SONG_BYTES) {
            result = blob;
            metadata.put({ ...meta, usedAt: Date.now() });
          } else {
            metadata.delete(key);
            audio.delete(key);
          }
        };
      };
      tx.oncomplete = () => finish(rejectedKeys.has(key) ? null : result);
      tx.onabort = tx.onerror = () => finish(null);
    });
  } catch {
    databasePromise = null;
    return null;
  }
}

async function hasValidCachedSongAudio(db: IDBDatabase, key: string): Promise<boolean> {
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction([AUDIO_STORE, META_STORE], 'readonly');
      let exists = false;
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        safeAbortTransaction(tx);
        finish(false);
      }, 500);
      const metadata = tx.objectStore(META_STORE);
      const audio = tx.objectStore(AUDIO_STORE);
      const request = metadata.get(key);
      request.onsuccess = () => {
        const meta = request.result as CacheMetadata | undefined;
        if (!meta || !Number.isFinite(meta.createdAt) || Date.now() - meta.createdAt > CACHE_TTL_MS || meta.size <= 0 || meta.size > DESKTOP_MAX_SONG_BYTES) {
          return;
        }
        const audioCheck = typeof audio.getKey === 'function' ? audio.getKey(key) : audio.get(key);
        audioCheck.onsuccess = () => {
          exists = audioCheck.result !== undefined && audioCheck.result !== null;
        };
      };
      tx.oncomplete = () => finish(!rejectedKeys.has(key) && exists);
      tx.onabort = tx.onerror = () => finish(false);
    });
  } catch {
    databasePromise = null;
    return false;
  }
}

async function storeAudio(db: IDBDatabase, key: string, blob: Blob, signal: AbortSignal): Promise<void> {
  if (signal.aborted || rejectedKeys.has(key)) return;
  const { maxCacheBytes, maxCacheSongs } = getCacheLimits();
  if (blob.size > maxCacheBytes) return;
  const estimate = await readStorageEstimate();
  if (signal.aborted || rejectedKeys.has(key)) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([AUDIO_STORE, META_STORE], 'readwrite');
    let settled = false;
    const cleanup = () => signal.removeEventListener('abort', abort);
    const finishResolve = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const abort = () => {
      safeAbortTransaction(tx);
      finishReject(new Error('音频缓存写入已取消'));
    };
    signal.addEventListener('abort', abort, { once: true });
    const metadata = tx.objectStore(META_STORE);
    const audio = tx.objectStore(AUDIO_STORE);
    const request = metadata.getAll();
    request.onsuccess = () => {
      const now = Date.now();
      const entries = (request.result as CacheMetadata[]).filter((entry) => {
        if (entry.key === key || now - entry.createdAt > CACHE_TTL_MS) {
          metadata.delete(entry.key);
          audio.delete(entry.key);
          return false;
        }
        return true;
      }).sort((a, b) => a.usedAt - b.usedAt);
      let total = entries.reduce((size, entry) => size + entry.size, 0);
      const effectiveBudget = calculateSafeAudioCacheBudget(
        maxCacheBytes,
        estimate?.quota,
        estimate?.usage,
        total,
      );
      if (blob.size > effectiveBudget) return;
      while (entries.length >= maxCacheSongs || total + blob.size > effectiveBudget) {
        const oldest = entries.shift();
        if (!oldest) break;
        total -= oldest.size;
        metadata.delete(oldest.key);
        audio.delete(oldest.key);
      }
      if (total + blob.size > effectiveBudget) return;
      audio.put(blob, key);
      metadata.put({ key, size: blob.size, createdAt: now, usedAt: now } satisfies CacheMetadata);
    };
    tx.oncomplete = () => finishResolve();
    tx.onabort = tx.onerror = () => finishReject(tx.error || new Error('音频缓存写入失败'));
  });
}

async function downloadAudio(url: string, signal: AbortSignal): Promise<Blob | null> {
  const { maxSongBytes } = getCacheLimits();
  const response = await fetch(url, { credentials: 'same-origin', cache: 'force-cache', signal });
  const type = response.headers.get('Content-Type') || '';
  // 206 首包、播放列表和错误页都不是完整音频，禁止当作整曲持久化
  if (response.status !== 200 || response.headers.has('Content-Range')
    || !/^(audio\/|application\/octet-stream(?:;|$))/i.test(type)
    || /mpegurl|playlist/i.test(type) || !response.body) {
    await response.body?.cancel();
    return null;
  }
  const expectedSize = Number(response.headers.get('Content-Length'));
  if (expectedSize > maxSongBytes) { await response.body.cancel(); return null; }
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (signal.aborted || size > maxSongBytes) {
        await reader.cancel();
        return null;
      }
      const chunk = value.buffer instanceof ArrayBuffer
        && value.byteOffset === 0
        && value.byteLength === value.buffer.byteLength
        ? value.buffer
        : value.slice().buffer;
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size || signal.aborted || (expectedSize > 0 && !response.headers.has('Content-Encoding') && size !== expectedSize)) return null;
  return new Blob(chunks, { type: type.split(';')[0] });
}

/** 当前曲可播放后再后台保存，失败不影响播放器，也不额外开启服务端代理 */
export function cacheSongAudio(key: string, url: string, signal?: AbortSignal): Promise<void> {
  if (
    signal?.aborted
    || rejectedKeys.has(key)
    || typeof indexedDB === 'undefined'
    || isMobileCacheProfile()
    || isConstrainedNetwork()
  ) return Promise.resolve();
  const existing = pendingDownloads.get(key);
  if (existing) return existing;
  const task = downloadChain.then(async () => {
    if (signal?.aborted || rejectedKeys.has(key)) return;
    const db = await openDatabase();
    if (!db) return;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) controller.abort();
    const timer = setTimeout(abort, 60_000);
    try {
      if (controller.signal.aborted || await hasValidCachedSongAudio(db, key)) return;
      const blob = await downloadAudio(url, controller.signal);
      if (blob) await storeAudio(db, key, blob, controller.signal);
    } catch {
      // 跨域拒绝、磁盘配额不足和中断均保留原来的在线播放链路
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }).finally(() => pendingDownloads.delete(key));
  pendingDownloads.set(key, task);
  // 同时最多下载一首，限制整曲缓冲占用和带宽竞争
  downloadChain = task.catch(() => undefined);
  return task;
}

async function discardAudio(key: string): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  try {
    const tx = db.transaction([AUDIO_STORE, META_STORE], 'readwrite');
    tx.objectStore(AUDIO_STORE).delete(key);
    tx.objectStore(META_STORE).delete(key);
    await new Promise<void>((resolve) => { tx.oncomplete = tx.onabort = tx.onerror = () => resolve(); });
  } catch {
    databasePromise = null;
  }
}

export function releaseSongAudioSource(audio: HTMLAudioElement): void {
  const previous = localSources.get(audio);
  if (previous) URL.revokeObjectURL(previous.objectUrl);
  localSources.delete(audio);
  sourceRecoveries.delete(audio);
}

export function hasUnsafeCachedAudioFallback(audio: HTMLAudioElement): boolean {
  const local = localSources.get(audio);
  return Boolean(local && !local.applyFallback && !local.resolveFallback && !isWebAudioSafeMediaUrl(local.remoteUrl));
}

/** 试听初次 play 因本地缓存损坏被拒绝时，等待在线源恢复后续播 */
export async function playSongAudio(audio: HTMLAudioElement): Promise<void> {
  try {
    await audio.play();
  } catch (error) {
    const recovery = sourceRecoveries.get(audio);
    if (!recovery) throw error;
    await recovery;
    if (sourceRecoveries.get(audio) !== recovery) return;
    sourceRecoveries.delete(audio);
    await audio.play();
  }
}

/** Blob 仅绑定本机 audio，不进入房间共享链接或 sessionStorage */
export function setSongAudioSource(
  audio: HTMLAudioElement,
  remoteUrl: string,
  blob: Blob | null,
  key: string,
  resolveFallback?: () => Promise<string>,
  applyFallback?: CachedAudioFallback,
): void {
  releaseSongAudioSource(audio);
  if (!recoveryListeners.has(audio)) {
    recoveryListeners.add(audio);
    audio.addEventListener('error', (event) => {
      const local = localSources.get(audio);
      if (!local || (audio.currentSrc || audio.src) !== local.objectUrl) return;
      // 捕获阶段先回退在线源，避免坏缓存触发全房间跳歌或音质降级
      event.stopImmediatePropagation();
      rejectedKeys.add(local.key);
      void discardAudio(local.key).catch(() => {});
      const time = audio.currentTime;
      const shouldPlay = !audio.paused;
      audio.pause();
      releaseSongAudioSource(audio);
      const recover = async () => {
        const fallbackUrl = local.resolveFallback ? await local.resolveFallback() : local.remoteUrl;
        if (sourceRecoveries.get(audio) !== recovery || audio.src !== local.objectUrl) return;
        if (local.applyFallback) {
          await local.applyFallback(fallbackUrl, time);
          return;
        }
        audio.src = fallbackUrl;
        const expectedUrl = audio.src;
        audio.addEventListener('loadedmetadata', () => {
          if (audio.src !== expectedUrl) return;
          if (Number.isFinite(time) && time > 0) audio.currentTime = time;
          if (shouldPlay) void audio.play().catch(() => {});
        }, { once: true });
        audio.load();
      };
      const recovery: Promise<void> = Promise.resolve().then(recover);
      sourceRecoveries.set(audio, recovery);
      void recovery.catch(() => {
        if (audio.src === local.objectUrl) audio.dispatchEvent(new Event('error'));
      });
    }, { capture: true });
  }
  if (blob) {
    const objectUrl = URL.createObjectURL(blob);
    localSources.set(audio, {
      key, objectUrl, remoteUrl: new URL(remoteUrl, document.baseURI).href, resolveFallback, applyFallback,
    });
    audio.src = objectUrl;
  } else {
    audio.src = remoteUrl;
  }
}
