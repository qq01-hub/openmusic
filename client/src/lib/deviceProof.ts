import { isAccountSessionRevisionEvent } from './accountSessionSignal';
import { createAccountSessionSupersededError } from './accountSessionRecovery';
import { cleanupLegacyDefaultAudioCacheIfIsolated, inspectSongAudioCacheStatus } from './songAudioCache';

type DeviceKeys = { privateKey: CryptoKey; publicKey: CryptoKey };
type DeviceKeySource = 'stored' | 'migrated_legacy' | 'created';
type LoadedDeviceKeys = { keys: DeviceKeys; source: DeviceKeySource };
type DeviceMismatchKeyState = 'recreated' | 'existing_mismatch' | 'legacy_mismatch' | 'unknown';
type DeviceMismatchStage = 'session' | 'refresh';

let keyPromise: Promise<LoadedDeviceKeys> | undefined;
let contextPromise: Promise<string> | undefined;
let sessionId = '';
let sessionRevision = 0;
let clockOffset = 0;
let lastLoadedKeyId = '';
let createdKeyIdInPage = '';
let persistentStorageRequested = false;
const reportedMismatches = new Set<string>();
const encoder = new TextEncoder();
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function setDeviceSession(id: string, serverTime?: number) {
  const next = /^[A-Za-z0-9_-]{24}$/.test(id) ? id : '';
  if (next !== sessionId) sessionRevision++;
  sessionId = next;
  if (Number.isFinite(serverTime)) clockOffset = Number(serverTime) - Date.now();
}

export function resetDeviceKeyCache() {
  keyPromise = undefined;
  lastLoadedKeyId = '';
  createdKeyIdInPage = '';
  reportedMismatches.clear();
}

function requestPersistentStorage() {
  if (persistentStorageRequested || typeof navigator === 'undefined' || typeof navigator.storage?.persist !== 'function') {
    return;
  }
  persistentStorageRequested = true;
  void navigator.storage.persist().catch(() => undefined);
}

async function computeJwkKeyId(key: JsonWebKey): Promise<string> {
  const normalized = { kty: 'EC', crv: 'P-256', x: key.x, y: key.y };
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(normalized))));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function computePublicKeyId(publicKey: CryptoKey): Promise<string> {
  return computeJwkKeyId(await crypto.subtle.exportKey('jwk', publicKey));
}

function resolveMismatchKeyState(actual: string, source: DeviceKeySource): DeviceMismatchKeyState {
  if (source === 'created' || (createdKeyIdInPage !== '' && createdKeyIdInPage === actual)) return 'recreated';
  if (source === 'migrated_legacy') return 'legacy_mismatch';
  return 'existing_mismatch';
}

function withShortTimeout<T>(promise: Promise<T>, timeoutMs = 500): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

export function createCompatibleTimeoutSignal(timeoutMs: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(timeoutMs);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
}

async function readDeviceKeys(createIfMissing: boolean): Promise<LoadedDeviceKeys | undefined> {
  const deadline = createCompatibleTimeoutSignal(5000);
  const wait = <T>(operation: Promise<T>, cancel?: () => void): Promise<T> => new Promise((resolve, reject) => {
    const onTimeout = () => {
      reject(new Error('设备存储暂不可用，请稍后重试'));
      cancel?.();
    };
    operation.then(resolve, reject).finally(() => deadline.removeEventListener('abort', onTimeout));
    if (deadline.aborted) onTimeout();
    else deadline.addEventListener('abort', onTimeout, { once: true });
  });
    if (!window.isSecureContext || !crypto.subtle || !window.indexedDB) throw new Error('此环境不支持安全设备验证，请使用 HTTPS 和新版浏览器');
    const db = await wait(new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('openmusic-device-proof', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('keys');
      request.onsuccess = () => {
        if (deadline.aborted) request.result.close();
        else resolve(request.result);
      };
      request.onerror = () => reject(new Error('无法读取设备密钥，请检查浏览器存储权限'));
      request.onblocked = () => reject(new Error('设备存储正在更新，请关闭其他本站页面后重试'));
    }));
    try {
      const keyId = `primary:${window.location.origin}`;
      const read = (id: string) => wait(new Promise<DeviceKeys | undefined>((resolve, reject) => {
        const request = db.transaction('keys').objectStore('keys').get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }));
      const existing = await read(keyId);
      if (existing) {
        requestPersistentStorage();
        return { keys: existing, source: 'stored' as const };
      }
      const legacyRead = await read('primary');
      if (!createIfMissing) return legacyRead ? { keys: legacyRead, source: 'migrated_legacy' } : undefined;
      const generated = legacyRead || await wait(crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']));
      // 事务内再次读取，多个标签同时首登也只落一把密钥
      const tx = db.transaction('keys', 'readwrite');
      const saved = await wait(new Promise<LoadedDeviceKeys>((resolve, reject) => {
        const store = tx.objectStore('keys');
        const request = store.get(keyId);
        let selected = generated;
        let source: DeviceKeySource = legacyRead ? 'migrated_legacy' : 'created';
        request.onsuccess = () => {
          if (request.result) {
            selected = request.result;
            source = 'stored';
          } else {
            // 复用升级前的本站密钥，不因增加命名空间更换已有私钥
            const legacy = store.get('primary');
            legacy.onsuccess = () => {
              if (legacy.result) {
                selected = legacy.result;
                source = 'migrated_legacy';
              } else {
                selected = generated;
                source = 'created';
              }
              store.add(selected, keyId);
            };
          }
        };
        tx.oncomplete = () => resolve({ keys: selected, source });
        tx.onabort = () => reject(new Error('设备密钥保存失败，请检查浏览器存储权限'));
        tx.onerror = () => reject(tx.error);
      }), () => {
        try { tx.abort(); } catch { /* 事务已结束 */ }
      });
      requestPersistentStorage();
      return saved;
    } finally { db.close(); }
}

async function loadDeviceKeys(forceReload = false): Promise<LoadedDeviceKeys> {
  if (forceReload) keyPromise = undefined;
  if (!keyPromise) {
    const pending = readDeviceKeys(true).then((loaded) => {
      if (!loaded) throw new Error('无法读取设备密钥');
      return loaded;
    }).catch((error) => {
      if (keyPromise === pending) keyPromise = undefined;
      throw error;
    });
    keyPromise = pending;
  }
  return keyPromise;
}

function readStoredDeviceKeys(forceReload = false): Promise<LoadedDeviceKeys | undefined> {
  return (!forceReload && keyPromise) || readDeviceKeys(false);
}

function detectDisplayMode(): 'standalone' | 'browser' | 'unknown' {
  try {
    if (typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true) {
      return 'standalone';
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser';
    }
  } catch {
    // 忽略显示模式查询异常
  }
  return 'unknown';
}

async function reportDeviceKeyMismatch(
  expected: string,
  actual: string,
  keyState: DeviceMismatchKeyState,
  stage: DeviceMismatchStage = 'session',
): Promise<void> {
  if (typeof fetch !== 'function') return;
  const dedupeKey = `${stage}:${expected}:${actual}`;
  if (reportedMismatches.has(dedupeKey)) return;
  if (reportedMismatches.size >= 16) reportedMismatches.clear();
  reportedMismatches.add(dedupeKey);
  try {
    let storagePersisted: boolean | null = null;
    let quotaMb: number | null = null;
    let usageMb: number | null = null;
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.persisted === 'function') {
        storagePersisted = await withShortTimeout(navigator.storage.persisted());
      }
      if (typeof navigator.storage.estimate === 'function') {
        const estimate = await withShortTimeout(navigator.storage.estimate());
        if (estimate && Number.isFinite(estimate.quota) && Number(estimate.quota) >= 0) {
          quotaMb = Math.round(Number(estimate.quota) / (1024 * 1024));
        }
        if (estimate && Number.isFinite(estimate.usage) && Number(estimate.usage) >= 0) {
          usageMb = Math.round(Number(estimate.usage) / (1024 * 1024));
        }
      }
    }
    const audioStatus = await inspectSongAudioCacheStatus().catch(() => ({
      audioCache: 'unknown' as const,
      bucketIsolated: null,
    }));
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(4000)
      : undefined;
    await fetch('/api/auth/device-mismatch', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-OpenMusic-Request': '1',
      },
      body: JSON.stringify({
        stage,
        keyState,
        storagePersisted,
        quotaMb,
        usageMb,
        audioCache: audioStatus.audioCache,
        bucketIsolated: audioStatus.bucketIsolated,
        displayMode: detectDisplayMode(),
      }),
      signal,
    });
  } catch {
    // 诊断上报仅辅助排障，失败不影响主流程
  }
}

export async function assertDeviceSession(expected?: string | null): Promise<void> {
  if (!expected) throw Object.assign(new Error('安全验证已升级，请重新登录一次'), { code: 'ACCOUNT_DEVICE_PROOF_REQUIRED', status: 401 });
  const usedCached = Boolean(keyPromise);
  let loaded = await readStoredDeviceKeys();
  let actual = loaded ? await computePublicKeyId(loaded.keys.publicKey) : '';
  if (!loaded || (actual !== expected && usedCached)) {
    loaded = await readStoredDeviceKeys(true);
    actual = loaded ? await computePublicKeyId(loaded.keys.publicKey) : '';
  }
  if (actual !== expected) {
    const keyState = loaded ? resolveMismatchKeyState(actual, loaded.source) : 'recreated';
    void reportDeviceKeyMismatch(expected, actual || 'missing', keyState, 'session');
    throw Object.assign(new Error('本机设备密钥已变化，请重新登录'), { code: 'ACCOUNT_DEVICE_PROOF_REQUIRED', status: 401 });
  }
  if (loaded) keyPromise = Promise.resolve(loaded);
  lastLoadedKeyId = actual;
  cleanupLegacyDefaultAudioCacheIfIsolated();
}

export async function reloadDeviceKeysIfChanged(): Promise<boolean> {
  const previousId = lastLoadedKeyId;
  const loaded = await loadDeviceKeys(true);
  const actual = await computePublicKeyId(loaded.keys.publicKey);
  lastLoadedKeyId = actual;
  if (loaded.source === 'created') createdKeyIdInPage = actual;
  return Boolean(previousId && actual !== previousId);
}

export async function reportCurrentDeviceKeyMismatch(scope: string, stage: DeviceMismatchStage = 'refresh'): Promise<void> {
  try {
    const loaded = await loadDeviceKeys(false);
    const actual = await computePublicKeyId(loaded.keys.publicKey);
    lastLoadedKeyId = actual;
    if (loaded.source === 'created') createdKeyIdInPage = actual;
    await reportDeviceKeyMismatch(scope, actual, resolveMismatchKeyState(actual, loaded.source), stage);
  } catch {
    // 诊断上报仅辅助排障，失败不影响主流程
  }
}

async function currentSession(): Promise<string> {
  if (sessionId) return sessionId;
  if (!contextPromise) contextPromise = (async () => {
    const revision = sessionRevision;
    const initialSessionId = sessionId;
    const response = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store', signal: createCompatibleTimeoutSignal(8000) });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || '请重新登录以验证设备'), { code: data.code, status: response.status });
    const nextSid = data.session?.sessionId || data.deviceSessionId || '';
    if (revision !== sessionRevision) {
      if (!initialSessionId && sessionId && sessionId === nextSid) return sessionId;
      throw createAccountSessionSupersededError('账户已变化，请重新操作');
    }
    setDeviceSession(nextSid, data.session?.serverTime ?? data.serverTime);
    if (!sessionId) throw Object.assign(new Error('请先登录账户'), { code: 'ACCOUNT_AUTH_REQUIRED', status: 401 });
    return sessionId;
  })().finally(() => { contextPromise = undefined; });
  return contextPromise;
}

export async function syncDeviceSessionFromServer(signal?: AbortSignal): Promise<boolean> {
  const revision = sessionRevision;
  const response = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store', signal: signal || createCompatibleTimeoutSignal(8000) });
  if (!response.ok) return false;
  const data = await response.json();
  if (revision !== sessionRevision) throw createAccountSessionSupersededError('账户已变化，请重新操作');
  const sid = data.session?.sessionId || data.deviceSessionId;
  if (typeof sid !== 'string' || !/^[A-Za-z0-9_-]{24}$/.test(sid)) return false;
  setDeviceSession(sid, data.session?.serverTime ?? data.serverTime);
  return true;
}

async function getLoginProofTime(signal?: AbortSignal): Promise<number> {
  const startedAt = performance.now();
  try {
    const response = await fetch('/api/auth/providers', {
      cache: 'no-store',
      signal: signal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([createCompatibleTimeoutSignal(3000), signal])
        : createCompatibleTimeoutSignal(3000),
    });
    if (response.ok) {
      const { serverTime } = await response.json();
      if (Number.isSafeInteger(serverTime) && serverTime > 0) {
        return serverTime + Math.round((performance.now() - startedAt) / 2);
      }
    }
  } catch {
    signal?.throwIfAborted();
  }
  return Date.now() + clockOffset;
}

export async function syncDeviceClockFromServer(signal?: AbortSignal): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  const startedAt = performance.now();
  try {
    const signals: AbortSignal[] = [];
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      signals.push(AbortSignal.timeout(4000));
    }
    if (signal) signals.push(signal);
    const requestSignal = signals.length > 1 && typeof AbortSignal.any === 'function'
      ? AbortSignal.any(signals)
      : signals[0];
    const response = await fetch('/api/auth/providers', {
      cache: 'no-store',
      signal: requestSignal,
    });
    if (response.ok) {
      const data = await response.json().catch(() => null) as { serverTime?: unknown } | null;
      if (Number.isSafeInteger(data?.serverTime) && Number(data?.serverTime) > 0) {
        clockOffset = Number(data?.serverTime) + Math.round((performance.now() - startedAt) / 2) - Date.now();
        return true;
      }
    }
  } catch {
    signal?.throwIfAborted();
  }
  return false;
}

export async function createDeviceProof(method: string, path: string, body = '', login = false, signal?: AbortSignal): Promise<string> {
  // 登录/迁移签发前强制重读 IndexedDB，防止将已从磁盘清除的内存旧密钥绑给新会话
  const loaded = await loadDeviceKeys(login);
  const { keys } = loaded;
  const sid = login ? 'login' : await currentSession();
  const ts = login ? await getLoginProofTime(signal) : Date.now() + clockOffset;
  const nonce = base64(crypto.getRandomValues(new Uint8Array(24)));
  const digest = base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(body))));
  const message = ['openmusic-device-v1', sid, method.toUpperCase(), path, digest, ts, nonce].join('\n');
  const sig = base64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, encoder.encode(message))));
  const key = await crypto.subtle.exportKey('jwk', keys.publicKey);
  if (login || loaded.source === 'created' || !lastLoadedKeyId) {
    lastLoadedKeyId = await computeJwkKeyId(key);
    if (loaded.source === 'created') createdKeyIdInPage = lastLoadedKeyId;
  }
  return base64(encoder.encode(JSON.stringify({ v: 1, sid, ts, nonce, sig, key })));
}

if (typeof window !== 'undefined') {
  window.addEventListener('openmusic:account-session-changed', () => { sessionRevision++; sessionId = ''; resetDeviceKeyCache(); });
  window.addEventListener('storage', event => {
    if (isAccountSessionRevisionEvent(event)) { sessionRevision++; sessionId = ''; resetDeviceKeyCache(); }
  });
}

