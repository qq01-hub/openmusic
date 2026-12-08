import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOAuthStartUrl,
  detectOAuthClientType,
  isLegacyNativeAppShell,
  parseClientOAuthCallbackPayload,
} from './clientOAuth';
import { needsApiSign } from './apiSign';

test('detectOAuthClientType：准确识别新版 App、旧版 App、Electron 桌面端与普通网页', () => {
  assert.equal(detectOAuthClientType({}), 'web');
  assert.equal(isLegacyNativeAppShell({}), false);

  const newAppWin = {
    flutter_inappwebview: { callHandler: async () => ({}) },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'bridge-token-123',
    __OPENMUSIC_NATIVE_OAUTH_CALLBACK__: true,
  };
  assert.equal(detectOAuthClientType(newAppWin), 'app');
  assert.equal(isLegacyNativeAppShell(newAppWin), false);

  const legacyAppWin = {
    flutter_inappwebview: { callHandler: async () => ({}) },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'bridge-token-123',
  };
  assert.equal(detectOAuthClientType(legacyAppWin), 'web');
  assert.equal(isLegacyNativeAppShell(legacyAppWin), true);

  const desktopWin = {
    electronAPI: {
      openExternal: async () => true,
      onOAuthCallback: () => () => {},
    },
  };
  assert.equal(detectOAuthClientType(desktopWin), 'desktop');
  assert.equal(isLegacyNativeAppShell(desktopWin), false);
});

test('buildOAuthStartUrl：仅在 app / desktop 客户端携带 client 与 responseMode=json 标识', () => {
  const appUrl = new URL(
    buildOAuthStartUrl({ provider: 'github', purpose: 'account-login', returnPath: '/room/ABC123', client: 'app' }),
    'https://music.example.com',
  );
  assert.equal(appUrl.pathname, '/api/auth/github/start');
  assert.equal(appUrl.searchParams.get('client'), 'app');
  assert.equal(appUrl.searchParams.get('responseMode'), 'json');
  assert.equal(appUrl.searchParams.get('purpose'), 'account-login');
  assert.equal(appUrl.searchParams.get('returnPath'), '/room/ABC123');

  const desktopUrl = new URL(
    buildOAuthStartUrl({ provider: 'linuxdo', purpose: 'bind', roomId: 'ROOM01', returnPath: '/room/ROOM01', client: 'desktop' }),
    'https://music.example.com',
  );
  assert.equal(desktopUrl.searchParams.get('client'), 'desktop');
  assert.equal(desktopUrl.searchParams.get('responseMode'), 'json');
  assert.equal(desktopUrl.searchParams.get('roomId'), 'ROOM01');

  const webUrl = new URL(
    buildOAuthStartUrl({ provider: 'github', purpose: 'account-login', returnPath: '/', client: 'web' }),
    'https://music.example.com',
  );
  assert.equal(webUrl.searchParams.get('client'), null);
  assert.equal(webUrl.searchParams.get('responseMode'), null);
});

test('parseClientOAuthCallbackPayload：校验 provider、43 位票据与 purpose 白名单', () => {
  const ticket = 'A'.repeat(43);
  assert.deepEqual(
    parseClientOAuthCallbackPayload({ provider: 'GitHub', ticket, purpose: 'account-login' }),
    { provider: 'github', ticket, purpose: 'account-login' },
  );
  assert.deepEqual(
    parseClientOAuthCallbackPayload({ provider: 'linuxdo', ticket, purpose: 'invalid-purpose' }),
    { provider: 'linuxdo', ticket },
  );
  assert.equal(parseClientOAuthCallbackPayload({ provider: 'google', ticket }), null);
  assert.equal(parseClientOAuthCallbackPayload({ provider: 'github', ticket: 'too-short' }), null);
  assert.equal(parseClientOAuthCallbackPayload(null), null);
});

test('needsApiSign：客户端 OAuth 票据交换接口属于公开认证入口，不提前要求登录 bootstrap', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { location: { origin: 'https://music.example.com' } };
  try {
    assert.equal(needsApiSign('https://music.example.com/api/auth/github/client-exchange', 'POST'), false);
    assert.equal(needsApiSign('https://music.example.com/api/auth/linuxdo/client-exchange', 'POST'), false);
  } finally {
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});
