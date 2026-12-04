import assert from 'node:assert/strict';
import test from 'node:test';
import { assertDeviceSession, createDeviceProof, resetDeviceKeyCache, setDeviceSession } from './deviceProof';
import { forgetAccountAccess, refreshAccountAccess, updateAccountAccess } from './accountAccessSession';
import { calculateSafeAudioCacheBudget } from './songAudioCache';
import { needsApiSign } from './apiSign';

async function computeDeviceKeyId(publicKey: CryptoKey): Promise<string> {
  const jwk = await crypto.subtle.exportKey('jwk', publicKey);
  const normalized = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(normalized))));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

function createFakeIndexedDb(initialEntries: Array<[string, unknown]> = []) {
  const storeData = new Map<string, unknown>(initialEntries);
  const makeRequest = <T>(compute: () => T) => {
    const req: { result?: T; error?: unknown; onsuccess?: () => void; onerror?: () => void } = {};
    queueMicrotask(() => {
      try {
        req.result = compute();
        req.onsuccess?.();
      } catch (error) {
        req.error = error;
        req.onerror?.();
      }
    });
    return req;
  };
  return {
    storeData,
    async databases() {
      return [{ name: 'openmusic-device-proof', version: 1 }];
    },
    open() {
      const openReq: {
        result?: unknown;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
        onerror?: () => void;
        onblocked?: () => void;
      } = {};
      const db = {
        createObjectStore() {},
        close() {},
        transaction(_name: string, mode?: string) {
          const tx: {
            oncomplete?: () => void;
            onabort?: () => void;
            onerror?: () => void;
            objectStore: () => {
              get: (key: string) => unknown;
              add: (value: unknown, key: string) => unknown;
            };
          } = {
            objectStore() {
              return {
                get: (key: string) => makeRequest(() => storeData.get(key)),
                add: (value: unknown, key: string) => {
                  storeData.set(key, value);
                  return makeRequest(() => key);
                },
              };
            },
          };
          if (mode === 'readwrite') {
            setTimeout(() => tx.oncomplete?.(), 0);
          }
          return tx;
        },
      };
      queueMicrotask(() => {
        openReq.result = db;
        openReq.onsuccess?.();
      });
      return openReq;
    },
  };
}

async function withDeviceEnv(initialEntries: Array<[string, unknown]> = []) {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const originalIndexedDb = globalThis.indexedDB;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const fakeDb = createFakeIndexedDb(initialEntries);
  let persistCalls = 0;
  const mismatchPayloads: Array<Record<string, unknown>> = [];

  const fakeWindow = {
    isSecureContext: true,
    location: { origin: 'https://openmusic.test' },
    indexedDB: fakeDb,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true; },
    matchMedia: () => ({ matches: false }),
  };
  const fakeNavigator = {
    storage: {
      persist: async () => {
        persistCalls += 1;
        return true;
      },
      persisted: async () => false,
      estimate: async () => ({ quota: 2 * 1024 * 1024 * 1024, usage: 16 * 1024 * 1024 }),
    },
  };

  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'indexedDB', { value: fakeDb, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: fakeNavigator, configurable: true, writable: true });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/api/auth/providers')) {
      return new Response(JSON.stringify({ serverTime: Date.now() }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/auth/device-mismatch')) {
      mismatchPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }) as typeof fetch;

  resetDeviceKeyCache();
  setDeviceSession('');
  return {
    fakeDb,
    mismatchPayloads,
    getPersistCalls: () => persistCalls,
    restore() {
      forgetAccountAccess();
      setDeviceSession('');
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'fetch', { value: originalFetch, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'indexedDB', { value: originalIndexedDb, configurable: true, writable: true });
      if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    },
  };
}

test('内存缓存的旧密钥失配时会重读 IndexedDB 自动恢复，避免多标签或重建后误踢登录', async () => {
  const keyA = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const keyB = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const keyIdA = await computeDeviceKeyId(keyA.publicKey);
  const keyIdB = await computeDeviceKeyId(keyB.publicKey);
  const env = await withDeviceEnv([['primary:https://openmusic.test', keyA]]);
  try {
    await assertDeviceSession(keyIdA);
    // 模拟另一标签或存储重建把磁盘密钥更新为 keyB
    env.fakeDb.storeData.set('primary:https://openmusic.test', keyB);
    await assertDeviceSession(keyIdB);
    assert.equal(env.mismatchPayloads.length, 0);
  } finally {
    env.restore();
  }
});

test('登录签名始终重读 IndexedDB，磁盘清空后不会把已消失的内存旧密钥绑给新会话', async () => {
  const keyA = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const keyIdA = await computeDeviceKeyId(keyA.publicKey);
  const env = await withDeviceEnv([['primary:https://openmusic.test', keyA]]);
  try {
    await assertDeviceSession(keyIdA);
    // 模拟运行期间浏览器清空了 IndexedDB
    env.fakeDb.storeData.clear();
    const proofEncoded = await createDeviceProof('POST', '/api/auth/email/login', '{}', true);
    const parsed = JSON.parse(Buffer.from(proofEncoded, 'base64url').toString('utf8')) as { key: JsonWebKey };
    const persisted = env.fakeDb.storeData.get('primary:https://openmusic.test') as { publicKey: CryptoKey } | undefined;
    assert.ok(persisted, '重新登录后必须在 IndexedDB 落盘新密钥');
    const persistedJwk = await crypto.subtle.exportKey('jwk', persisted.publicKey);
    assert.equal(parsed.key.x, persistedJwk.x);
    assert.equal(parsed.key.y, persistedJwk.y);
    assert.notEqual(await computeDeviceKeyId(persisted.publicKey), keyIdA);
  } finally {
    env.restore();
  }
});

test('确认密钥失配时上报脱敏诊断信息并按会话与密钥去重', async () => {
  const expectedKey = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const expectedId = await computeDeviceKeyId(expectedKey.publicKey);
  const env = await withDeviceEnv([]);
  try {
    assert.equal(needsApiSign('/api/auth/device-mismatch', 'POST'), false);
    await assert.rejects(() => assertDeviceSession(expectedId), /本机设备密钥已变化，请重新登录/);
    await assert.rejects(() => assertDeviceSession(expectedId), /本机设备密钥已变化，请重新登录/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(env.mismatchPayloads.length, 1);
    assert.equal(env.mismatchPayloads[0]?.stage, 'session');
    assert.equal(env.mismatchPayloads[0]?.keyState, 'recreated');
    assert.equal(env.mismatchPayloads[0]?.storagePersisted, false);
    assert.equal(env.mismatchPayloads[0]?.audioCache, 'empty');
    assert.equal(env.mismatchPayloads[0]?.displayMode, 'browser');
  } finally {
    env.restore();
  }
});

test('访问令牌过期后走续期时，能读取 /api/auth/session 下发的 serverTime 校时并重读变更后的磁盘密钥重试', async () => {
  const keyA = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const keyB = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const keyIdA = await computeDeviceKeyId(keyA.publicKey);
  const keyIdB = await computeDeviceKeyId(keyB.publicKey);
  const sessionId = 'AbCdEfGhIjKlMnOpQrStUvWx';
  const skewedServerTime = Date.now() + 180_000;
  const env = await withDeviceEnv([['primary:https://openmusic.test', keyA]]);
  try {
    await assertDeviceSession(keyIdA);
    // 模拟磁盘密钥已切换为 keyB，且此时访问令牌已过期仅剩刷新令牌
    env.fakeDb.storeData.set('primary:https://openmusic.test', keyB);
    setDeviceSession('');
    updateAccountAccess(null, true);

    const seenProofTs: number[] = [];
    let refreshAttempts = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/auth/session') {
        return new Response(JSON.stringify({
          authenticated: false,
          account: null,
          refreshAvailable: true,
          deviceSessionId: sessionId,
          serverTime: skewedServerTime,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url === '/api/auth/refresh') {
        refreshAttempts += 1;
        const header = (init?.headers as Record<string, string>)['X-OpenMusic-Device'];
        const parsed = JSON.parse(Buffer.from(header, 'base64url').toString('utf8')) as { ts: number; key: JsonWebKey };
        seenProofTs.push(parsed.ts);
        const expectedJwk = await crypto.subtle.exportKey('jwk', keyB.publicKey);
        if (parsed.key.x !== expectedJwk.x || parsed.key.y !== expectedJwk.y) {
          return new Response(JSON.stringify({ code: 'ACCOUNT_DEVICE_PROOF_REQUIRED', error: '设备验证失败' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({
          ok: true,
          session: {
            sessionId,
            deviceKeyId: keyIdB,
            expiresAt: skewedServerTime + 3600_000,
            refreshExpiresAt: skewedServerTime + 7 * 86_400_000,
            serverTime: skewedServerTime,
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`unexpected fetch: ${url}`);
    }) as typeof fetch;

    assert.equal(await refreshAccountAccess(), true);
    assert.equal(refreshAttempts, 2);
    assert.ok(seenProofTs.every((ts) => Math.abs(ts - skewedServerTime) < 5_000), '续期证明时间戳应基于 /api/auth/session 的 serverTime 校时');
    assert.equal(env.mismatchPayloads.length, 0);
  } finally {
    env.restore();
  }
});

test('超过 3 天回访且 IndexedDB 被清时，续期失配自动上报 stage=refresh 与 keyState=recreated', async () => {
  const sessionId = 'ZyXwVuTsRqPoNmLkJiHgFeDc';
  const env = await withDeviceEnv([]);
  try {
    updateAccountAccess(null, true);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/auth/session') {
        return new Response(JSON.stringify({
          authenticated: false,
          account: null,
          refreshAvailable: true,
          deviceSessionId: sessionId,
          serverTime: Date.now(),
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url === '/api/auth/providers') {
        return new Response(JSON.stringify({ serverTime: Date.now() }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/auth/refresh' || url === '/api/auth/device-migrate') {
        return new Response(JSON.stringify({ code: 'ACCOUNT_DEVICE_PROOF_REQUIRED', error: '设备验证失败，请在当前设备重新登录' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/auth/device-mismatch') {
        env.mismatchPayloads.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    }) as typeof fetch;

    await assert.rejects(() => refreshAccountAccess(), /设备验证失败/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(env.mismatchPayloads.length, 1);
    assert.equal(env.mismatchPayloads[0]?.stage, 'refresh');
    assert.equal(env.mismatchPayloads[0]?.keyState, 'recreated');
  } finally {
    env.restore();
  }
});

test('整曲缓存预算在空间不足时停止写入，不再强塞 32 MB 触发整站淘汰', () => {
  const mb = 1024 * 1024;
  // 总配额 300 MB 时保留 256 MB 后只剩 44 MB，其他占用 44 MB 时安全预算应归零
  assert.equal(calculateSafeAudioCacheBudget(256 * mb, 300 * mb, 44 * mb, 0), 0);
  // 已写入的音频缓存本身不应重复扣减预算
  assert.equal(calculateSafeAudioCacheBudget(256 * mb, 1024 * mb, 200 * mb, 180 * mb), 256 * mb);
  // 低余量时最多只用剩余安全空间，不再保底 32 MB
  assert.equal(calculateSafeAudioCacheBudget(256 * mb, 512 * mb, 250 * mb, 0), 6 * mb);
});

test('assertDeviceSession 磁盘读空时仅只读复核，不向 IndexedDB 写入新密钥且仍上报 recreated', async () => {
  const expectedKey = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const expectedId = await computeDeviceKeyId(expectedKey.publicKey);
  const env = await withDeviceEnv([]);
  try {
    await assert.rejects(() => assertDeviceSession(expectedId), /本机设备密钥已变化，请重新登录/);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(env.fakeDb.storeData.size, 0, '只读校验不得向 IndexedDB 写入新生成的密钥');
    assert.equal(env.mismatchPayloads[0]?.keyState, 'recreated');
  } finally {
    env.restore();
  }
});
