import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeviceMismatchAuditDetail,
  classifyBrowserFamily,
  classifyDeviceMismatchCause,
  sanitizeDeviceMismatchReport,
} from './deviceMismatch.js';
import { isAccountPublicPath } from './accountAccess.js';

test('设备失配诊断接口放行 POST 并拒绝 GET 公共放行', () => {
  assert.equal(isAccountPublicPath('/api/auth/device-mismatch', 'POST'), true);
  assert.equal(isAccountPublicPath('/api/auth/device-mismatch', 'GET'), false);
});

test('浏览器归类准确区分 iOS WebKit、Safari、微信、Electron、Android WebView 与桌面浏览器', () => {
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1'), 'ios_webkit');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'), 'safari');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 MicroMessenger/8.0.50'), 'wechat');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36'), 'electron');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36'), 'android_webview');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0'), 'edge');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36'), 'chrome');
  assert.equal(classifyBrowserFamily('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'), 'firefox');
  assert.equal(classifyBrowserFamily(''), 'other');
});

test('上报字段严格白名单清洗并截断异常数值', () => {
  assert.deepEqual(sanitizeDeviceMismatchReport({
    stage: 'refresh',
    keyState: 'recreated',
    storagePersisted: false,
    quotaMb: 2048.6,
    usageMb: 512.2,
    audioCache: 'empty',
    bucketIsolated: false,
    displayMode: 'browser',
    secret: 'should-be-dropped',
  }), {
    stage: 'refresh',
    keyState: 'recreated',
    storagePersisted: false,
    quotaMb: 2049,
    usageMb: 512,
    audioCache: 'empty',
    bucketIsolated: false,
    displayMode: 'browser',
  });

  assert.deepEqual(sanitizeDeviceMismatchReport({
    stage: 'evil',
    keyState: 'injected',
    storagePersisted: 'yes',
    quotaMb: -10,
    usageMb: Number.POSITIVE_INFINITY,
    audioCache: 'bad',
    bucketIsolated: 1,
    displayMode: 'evil',
  }), {
    stage: 'unknown',
    keyState: 'unknown',
    storagePersisted: null,
    quotaMb: null,
    usageMb: null,
    audioCache: 'unknown',
    bucketIsolated: null,
    displayMode: 'unknown',
  });
});

test('失配归因覆盖 WebKit 7 天清理、整站存储淘汰、已有密钥冲突与脱敏审计字段', () => {
  const now = 1_800_000_000_000;
  assert.equal(classifyDeviceMismatchCause({
    keyState: 'recreated',
    browserFamily: 'ios_webkit',
    sessionAgeHours: 192,
    storagePersisted: false,
    audioCache: 'empty',
  }), 'webkit_itp_7d');

  assert.equal(classifyDeviceMismatchCause({
    keyState: 'recreated',
    browserFamily: 'chrome',
    sessionAgeHours: 24,
    storagePersisted: false,
    audioCache: 'empty',
  }), 'storage_evicted_or_cleared');

  assert.equal(classifyDeviceMismatchCause({
    keyState: 'existing_mismatch',
    browserFamily: 'chrome',
    sessionAgeHours: 1,
    storagePersisted: true,
    audioCache: 'present',
  }), 'existing_key_conflict');

  const detail = buildDeviceMismatchAuditDetail({
    session: {
      sessionId: 'sess_1234567890abcdefghij',
      createdAt: now - 36 * 3_600_000,
      account: { id: 'acct_test_1234567890' },
    },
    body: {
      stage: 'session',
      keyState: 'recreated',
      storagePersisted: false,
      quotaMb: 4096,
      usageMb: 2,
      audioCache: 'empty',
      bucketIsolated: false,
      displayMode: 'browser',
    },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    now,
  });

  assert.deepEqual(detail, {
    accountId: 'acct_test_1234567890',
    sessionIdPrefix: 'sess_1',
    likelyCause: 'storage_evicted_or_cleared',
    browserFamily: 'chrome',
    sessionAgeHours: 36,
    stage: 'session',
    keyState: 'recreated',
    storagePersisted: false,
    quotaMb: 4096,
    usageMb: 2,
    audioCache: 'empty',
    bucketIsolated: false,
    displayMode: 'browser',
  });
});
