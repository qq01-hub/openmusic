import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyMediaPlaybackError,
  classifySongUrlFetchError,
  getRateLimitRetryAfterSec,
  isRateLimitPlaybackError,
} from './audioPlaybackError';
import { forgetAccountAccess, updateAccountAccess } from './accountAccessSession';
import { resetSessionBootstrap } from './sessionBootstrap';

const SESSION_ID = 'AbCdEfGhIjKlMnOpQrStUvWx';

async function setup() {
  const originals = {
    window: globalThis.window,
    fetch: globalThis.fetch,
    indexedDB: globalThis.indexedDB,
    media: globalThis.MediaError,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  };
  const events: string[] = [];
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }))));
  const deviceKeyId = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  const fakeDb = {
    open() {
      const request: { result?: unknown; onsuccess?: () => void } = {};
      const db = {
        createObjectStore() {},
        close() {},
        transaction() {
          return {
            objectStore() {
              return {
                get() {
                  const result: { result?: unknown; onsuccess?: () => void } = {};
                  queueMicrotask(() => { result.result = keyPair; result.onsuccess?.(); });
                  return result;
                },
              };
            },
          };
        },
      };
      queueMicrotask(() => { request.result = db; request.onsuccess?.(); });
      return request;
    },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      isSecureContext: true,
      location: { origin: 'https://openmusic.test', href: 'https://openmusic.test/room/TEST' },
      indexedDB: fakeDb,
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent(e: Event) { events.push(e.type); return true; },
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fakeDb });
  Object.defineProperty(globalThis, 'MediaError', { configurable: true, value: { MEDIA_ERR_NETWORK: 2 } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  return {
    events,
    deviceKeyId,
    restore() {
      forgetAccountAccess();
      resetSessionBootstrap();
      Object.defineProperty(globalThis, 'window', { configurable: true, value: originals.window });
      Object.defineProperty(globalThis, 'fetch', { configurable: true, value: originals.fetch });
      Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: originals.indexedDB });
      Object.defineProperty(globalThis, 'MediaError', { configurable: true, value: originals.media });
      if (originals.navigator) Object.defineProperty(globalThis, 'navigator', originals.navigator);
    },
  };
}

test('外链 401、上游透传 401 与无 code 裸 401 均按音源异常处理且不触发掉登录', async () => {
  const env = await setup();
  try {
    const now = Date.now();
    updateAccountAccess({ sessionId: SESSION_ID, deviceKeyId: env.deviceKeyId, expiresAt: now + 3_600_000, refreshExpiresAt: now + 86_400_000, serverTime: now });

    const externalUrls: string[] = [];
    globalThis.fetch = (async (input) => {
      externalUrls.push(String(input));
      return new Response(null, { status: 401 });
    }) as typeof fetch;
    assert.equal(await classifyMediaPlaybackError({ currentSrc: 'https://cdn.example/a.mp3', error: { code: 2 } } as unknown as HTMLAudioElement), 'service');
    assert.deepEqual(externalUrls, ['https://cdn.example/a.mp3']);
    assert.deepEqual(env.events, []);

    globalThis.fetch = (async (input) => {
      if (String(input) === '/api/session/bootstrap') return new Response(JSON.stringify({ clientId: 'user_audio_1' }), { status: 200 });
      return new Response(JSON.stringify({ code: 'MEDIA_UPSTREAM_HTTP_ERROR' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    assert.equal(await classifyMediaPlaybackError({ currentSrc: '/api/media-proxy?url=a', error: { code: 2 } } as unknown as HTMLAudioElement), 'service');
    assert.deepEqual(env.events, []);

    globalThis.fetch = (async (input) => {
      if (String(input) === '/api/session/bootstrap') return new Response(JSON.stringify({ clientId: 'user_audio_1' }), { status: 200 });
      return new Response('unauthorized', { status: 401, headers: { 'Content-Type': 'text/plain' } });
    }) as typeof fetch;
    assert.equal(await classifyMediaPlaybackError({ currentSrc: '/api/media-proxy?url=b', error: { code: 2 } } as unknown as HTMLAudioElement), 'service');
    assert.deepEqual(env.events, []);
  } finally {
    env.restore();
  }
});

test('同源明确账户 401 续期成功后按临时故障重试且不触发掉登录', async () => {
  const env = await setup();
  try {
    const now = Date.now();
    updateAccountAccess({ sessionId: SESSION_ID, deviceKeyId: env.deviceKeyId, expiresAt: now + 3_600_000, refreshExpiresAt: now + 86_400_000, serverTime: now });
    let refreshed = false;
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url === '/api/session/bootstrap') return new Response(JSON.stringify({ clientId: 'user_audio_2' }), { status: 200 });
      if (url === '/api/auth/refresh') {
        refreshed = true;
        return new Response(JSON.stringify({
          ok: true,
          session: { sessionId: SESSION_ID, deviceKeyId: env.deviceKeyId, expiresAt: now + 7_200_000, refreshExpiresAt: now + 86_400_000, serverTime: now },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ code: 'ACCOUNT_AUTH_REQUIRED' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    assert.equal(await classifyMediaPlaybackError({ currentSrc: '/api/media-proxy?url=c', error: { code: 2 } } as unknown as HTMLAudioElement), 'temporary');
    assert.equal(refreshed, true);
    assert.equal(env.events.includes('openmusic:account-auth-required'), false);
  } finally {
    env.restore();
  }
});

test('HTTP 429 与 ACCOUNT_RATE_LIMITED 归类为 temporary，绝不误判为 service 触发自动切歌', () => {
  const rateLimitErr = Object.assign(new Error('请求额度已用尽，请稍后重试'), {
    status: 429,
    code: 'ACCOUNT_RATE_LIMITED',
    retryAfterSec: 18,
  });
  assert.equal(isRateLimitPlaybackError(rateLimitErr), true);
  assert.equal(getRateLimitRetryAfterSec(rateLimitErr), 18);
  assert.equal(classifySongUrlFetchError(rateLimitErr), 'temporary');

  const textOnlyErr = new Error('请求额度已用尽，请稍后重试');
  assert.equal(isRateLimitPlaybackError(textOnlyErr), true);
  assert.equal(classifySongUrlFetchError(textOnlyErr), 'temporary');
});
