import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasNativeSaveImageCapability,
  isNativeAppWebView,
  saveImageWithNative,
  type NativeWebViewWindowLike,
} from './nativeWebView';

const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('nativeWebView：区分普通浏览器、旧版 App 壳与支持保存相册的新版 App 壳', () => {
  assert.equal(isNativeAppWebView({}), false);
  assert.equal(hasNativeSaveImageCapability({}), false);

  const legacyApp: NativeWebViewWindowLike = {
    flutter_inappwebview: { callHandler: async () => ({ ok: false, error: 'unsupported_action' }) },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'token-legacy',
  };
  assert.equal(isNativeAppWebView(legacyApp), true);
  assert.equal(hasNativeSaveImageCapability(legacyApp), false);

  const modernApp: NativeWebViewWindowLike = {
    flutter_inappwebview: { callHandler: async () => ({ ok: true, album: 'OpenMusic' }) },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'token-modern',
    __OPENMUSIC_NATIVE_SAVE_IMAGE__: true,
  };
  assert.equal(isNativeAppWebView(modernApp), true);
  assert.equal(hasNativeSaveImageCapability(modernApp), true);
});

test('saveImageWithNative：新版 App 成功保存到系统相册并携带 bridgeToken', async () => {
  const calls: Array<{ name: string; payload: unknown }> = [];
  const win: NativeWebViewWindowLike = {
    flutter_inappwebview: {
      callHandler: async (name, payload) => {
        calls.push({ name, payload });
        return { ok: true, album: 'OpenMusic' };
      },
    },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'bridge-secret-token',
    __OPENMUSIC_NATIVE_SAVE_IMAGE__: true,
  };

  const result = await saveImageWithNative(
    { dataUrl: SAMPLE_PNG_DATA_URL, filename: 'OpenMusic-房间听歌卡-今日-黑胶画报.png' },
    win,
  );
  assert.deepEqual(result, { ok: true, album: 'OpenMusic' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'omNative');
  assert.deepEqual(calls[0].payload, {
    action: 'saveImage',
    dataUrl: SAMPLE_PNG_DATA_URL,
    filename: 'OpenMusic-房间听歌卡-今日-黑胶画报.png',
    bridgeToken: 'bridge-secret-token',
  });
});

test('saveImageWithNative：旧版 App 壳直接返回 UNSUPPORTED，不向旧桥发送大载荷', async () => {
  let called = false;
  const legacyApp: NativeWebViewWindowLike = {
    flutter_inappwebview: {
      callHandler: async () => {
        called = true;
        return { ok: false, error: 'unsupported_action' };
      },
    },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'token-legacy',
  };

  const result = await saveImageWithNative(
    { dataUrl: SAMPLE_PNG_DATA_URL, filename: 'card.png' },
    legacyApp,
  );
  assert.deepEqual(result, { ok: false, error: 'UNSUPPORTED' });
  assert.equal(called, false);
});

test('saveImageWithNative：校验无效图片并透传权限拒绝与桥接异常错误码', async () => {
  const deniedWin: NativeWebViewWindowLike = {
    flutter_inappwebview: {
      callHandler: async () => ({
        ok: false,
        error: 'PERMISSION_DENIED',
        message: '未授予存储权限',
      }),
    },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'token-1',
    __OPENMUSIC_NATIVE_SAVE_IMAGE__: true,
  };

  assert.deepEqual(
    await saveImageWithNative({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', filename: 'x.svg' }, deniedWin),
    { ok: false, error: 'INVALID_IMAGE', message: '图片格式无效' },
  );

  assert.deepEqual(
    await saveImageWithNative({ dataUrl: SAMPLE_PNG_DATA_URL, filename: 'card.png' }, deniedWin),
    { ok: false, error: 'PERMISSION_DENIED', message: '未授予存储权限' },
  );

  const throwingWin: NativeWebViewWindowLike = {
    flutter_inappwebview: {
      callHandler: async () => {
        throw new Error('bridge disconnected');
      },
    },
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__: 'token-2',
    __OPENMUSIC_NATIVE_SAVE_IMAGE__: true,
  };
  assert.deepEqual(
    await saveImageWithNative({ dataUrl: SAMPLE_PNG_DATA_URL, filename: 'card.png' }, throwingWin),
    { ok: false, error: 'BRIDGE_ERROR' },
  );
});
