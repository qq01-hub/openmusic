import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FAVORITE_SYNC_PREFS,
  createFavoritePlatformSyncCoordinator,
  createFavoriteSyncPrefsStore,
  normalizeFavoriteSyncPrefs,
  parseFavoriteSyncPrefsPatch,
  shouldSyncFavoriteAction,
} from './favoritePlatformSync.js';

function createMemoryRedis() {
  const kv = new Map();
  return {
    async get(key) {
      return kv.has(key) ? kv.get(key) : null;
    },
    async set(key, value) {
      kv.set(key, String(value));
      return 'OK';
    },
    dump: kv,
  };
}

test('默认配置关闭平台收藏同步且取消收藏不同步', () => {
  assert.deepEqual(DEFAULT_FAVORITE_SYNC_PREFS, {
    syncEnabled: false,
    syncUnfavorite: false,
  });
  assert.deepEqual(normalizeFavoriteSyncPrefs(null), DEFAULT_FAVORITE_SYNC_PREFS);
  assert.equal(shouldSyncFavoriteAction(DEFAULT_FAVORITE_SYNC_PREFS, true), false);
  assert.equal(shouldSyncFavoriteAction(DEFAULT_FAVORITE_SYNC_PREFS, false), false);
  assert.equal(shouldSyncFavoriteAction({ syncEnabled: true, syncUnfavorite: false }, true), true);
  assert.equal(shouldSyncFavoriteAction({ syncEnabled: true, syncUnfavorite: false }, false), false);
  assert.equal(shouldSyncFavoriteAction({ syncEnabled: true, syncUnfavorite: true }, false), true);
  assert.equal(shouldSyncFavoriteAction({ syncEnabled: false, syncUnfavorite: true }, false), false);
});

test('开关配置校验、Redis 持久化与登录迁移', async () => {
  assert.ok(parseFavoriteSyncPrefsPatch(null).error);
  assert.ok(parseFavoriteSyncPrefsPatch({}).error);
  assert.ok(parseFavoriteSyncPrefsPatch({ syncEnabled: 'true' }).error);
  assert.deepEqual(parseFavoriteSyncPrefsPatch({ syncEnabled: true }), { patch: { syncEnabled: true } });

  const redis = createMemoryRedis();
  const store = createFavoriteSyncPrefsStore({ getStore: () => redis });

  assert.deepEqual(await store.getPrefs('user_1001'), { syncEnabled: false, syncUnfavorite: false });
  assert.deepEqual(await store.setPrefs('user_1001', { syncEnabled: true }), {
    syncEnabled: true,
    syncUnfavorite: false,
  });
  assert.deepEqual(await store.setPrefs('user_1001', { syncUnfavorite: true }), {
    syncEnabled: true,
    syncUnfavorite: true,
  });

  // 游客配置迁移到正式账号；正式账号已有配置时不覆盖
  assert.equal(await store.migratePrefs('user_1001', 'acct_2002'), true);
  assert.deepEqual(await store.getPrefs('acct_2002'), { syncEnabled: true, syncUnfavorite: true });
  await store.setPrefs('acct_2002', { syncEnabled: false });
  assert.equal(await store.migratePrefs('user_1001', 'acct_2002'), false);
  assert.deepEqual(await store.getPrefs('acct_2002'), { syncEnabled: false, syncUnfavorite: true });
});

test('协调器防抖合并连续点击，并严格遵守关闭/取消开关与限流', async () => {
  const calls = [];
  const results = [];
  let currentPrefs = { syncEnabled: true, syncUnfavorite: false };
  const coordinator = createFavoritePlatformSyncCoordinator({
    getPrefs: async () => currentPrefs,
    resolveCredential: async (platform) => ({
      source: 'account',
      accountId: 'acct_1',
      cookie: `${platform}=secret`,
      account: { isValid: true, kugouPlatform: 'standard' },
    }),
    syncUpstream: async (req) => {
      calls.push(req);
      return { ok: true };
    },
    debounceMs: 25,
    rateMax: 2,
  });

  const song = { id: '25706282', source: 'netease', name: '夜空中最亮的星', artist: '逃跑计划' };
  // 连续快速点击 收藏 -> 取消 -> 收藏，只发送最终状态一次
  coordinator.schedule({ userId: 'user_1001', song, favorite: true, onResult: (r) => results.push(r) });
  coordinator.schedule({ userId: 'user_1001', song, favorite: false, onResult: (r) => results.push(r) });
  coordinator.schedule({ userId: 'user_1001', song, favorite: true, onResult: (r) => results.push(r) });
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].like, true);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);

  // syncUnfavorite 为 false 时取消收藏不请求上游
  await coordinator.executeSync({ userId: 'user_1001', song, favorite: false, onResult: (r) => results.push(r) });
  assert.equal(calls.length, 1);

  // 开启 syncUnfavorite 后可同步取消收藏
  currentPrefs = { syncEnabled: true, syncUnfavorite: true };
  await coordinator.executeSync({ userId: 'user_1001', song, favorite: false, onResult: (r) => results.push(r) });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].like, false);

  // 超过每分钟上限触发限流提示且不打上游
  const limited = await coordinator.executeSync({ userId: 'user_1001', song, favorite: true, onResult: (r) => results.push(r) });
  assert.equal(calls.length, 2);
  assert.equal(limited.code, 'FAVORITE_SYNC_RATE_LIMITED');
  coordinator.dispose();
});

test('上游返回 422 MUSIC_ACCOUNT_INVALID 时自动触发账号失效回调，业务拒绝不误伤登录态', async () => {
  const invalidated = [];
  const coordinator = createFavoritePlatformSyncCoordinator({
    getPrefs: async () => ({ syncEnabled: true, syncUnfavorite: true }),
    resolveCredential: async () => ({
      source: 'room',
      roomId: 'TEST01',
      cookie: 'MUSIC_U=expired',
      account: { isValid: true },
    }),
    syncUpstream: async ({ id }) => (
      id === '1'
        ? { ok: false, code: 'MUSIC_ACCOUNT_INVALID', error: '账号已失效' }
        : { ok: false, code: 'FAVORITE_SYNC_REJECTED', error: '版权限制' }
    ),
    onInvalidCredential: async (entry, platform) => {
      invalidated.push({ roomId: entry.roomId, platform });
    },
    debounceMs: 0,
  });

  const r1 = await coordinator.executeSync({
    userId: 'user_1001',
    song: { id: '1', source: 'netease', name: 'A', artist: 'B' },
    favorite: true,
  });
  assert.equal(r1.code, 'MUSIC_ACCOUNT_INVALID');
  assert.deepEqual(invalidated, [{ roomId: 'TEST01', platform: 'netease' }]);

  const r2 = await coordinator.executeSync({
    userId: 'user_1001',
    song: { id: '2', source: 'netease', name: 'C', artist: 'D' },
    favorite: true,
  });
  assert.equal(r2.code, 'FAVORITE_SYNC_REJECTED');
  assert.equal(invalidated.length, 1);
  coordinator.dispose();
});

test('回归：协调器未传默认 resolveCredential 时，必须使用 schedule 单次任务传入的 resolveCredential', async () => {
  const calls = [];
  const results = [];
  const errors = [];
  // 复刻 server/index.js 的真实实例化方式：构造函数不传 resolveCredential
  const coordinator = createFavoritePlatformSyncCoordinator({
    getPrefs: async () => ({ syncEnabled: true, syncUnfavorite: true }),
    syncUpstream: async (req) => {
      calls.push(req);
      return { ok: true };
    },
    onError: (err, meta) => errors.push({ message: err?.message, ...meta }),
    debounceMs: 10,
  });

  const song = { id: '1973665667', source: 'netease', name: '测试曲目', artist: '测试歌手' };
  coordinator.schedule({
    userId: '-szjWl2ZIIxE1234567890ab',
    song,
    favorite: true,
    metingContext: { userId: '-szjWl2ZIIxE1234567890ab', accountId: 'acct_test_1234567890123456' },
    resolveCredential: async (platform) => ({
      source: 'account',
      roomId: '',
      accountId: 'acct_test_1234567890123456',
      account: { isValid: true },
      cookie: `MUSIC_U=mock_${platform}`,
    }),
    onResult: (r) => results.push(r),
  });

  await new Promise((r) => setTimeout(r, 40));

  assert.equal(errors.length, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].platform, 'netease');
  assert.equal(calls[0].id, '1973665667');
  assert.equal(calls[0].like, true);
  assert.equal(calls[0].cookie, 'MUSIC_U=mock_netease');
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);

  // 未提供任何 resolveCredential 时应通过 onError 显式告警而非静默吞错
  const missingResult = await coordinator.executeSync({
    userId: 'user_1001',
    song,
    favorite: true,
  });
  assert.equal(missingResult, null);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].stage, 'resolve_credential_missing');
  coordinator.dispose();
});

test('端到端联调：协调器 -> syncMetingUserFavorite -> POST /admin/openmusic/favorite 契约与平台校验', async () => {
  const { syncMetingUserFavorite } = await import('./metingAdmin.js');
  const { createMetingAssertion } = await import('./metingAssertion.js');

  const received = [];
  const coordinator = createFavoritePlatformSyncCoordinator({
    getPrefs: async () => ({ syncEnabled: true, syncUnfavorite: true }),
    syncUpstream: ({ metingContext, ...payload }) => syncMetingUserFavorite(payload, {
      requestAdmin: async (path, options) => {
        const bodyJson = JSON.stringify(options.body);
        const assertionHeaders = createMetingAssertion(
          'test_meting_token_secret',
          `http://127.0.0.1:3000${path}`,
          metingContext,
          { method: options.method, body: bodyJson },
        );
        received.push({ path, options, assertionHeaders });
        return { ok: true, data: { success: true, platform: options.body.server, id: options.body.id, liked: options.body.like } };
      },
    }),
    debounceMs: 0,
  });

  const results = [];
  await new Promise((resolve) => {
    coordinator.schedule({
      userId: 'user_e2e_01',
      song: { id: 'abcdef123456', source: 'kugou', name: '晴天', artist: '周杰伦' },
      favorite: true,
      metingContext: { accountId: 'acct_e2e_1234567890123456' },
      resolveCredential: async () => ({
        source: 'account',
        accountId: 'acct_e2e_1234567890123456',
        account: { isValid: true, kugouPlatform: 'standard' },
        cookie: 'token=tok_1; userid=10001',
      }),
      onResult: (r) => {
        results.push(r);
        resolve();
      },
    });
  });

  assert.equal(received.length, 1);
  assert.equal(received[0].path, '/admin/openmusic/favorite');
  assert.equal(received[0].options.method, 'POST');
  assert.match(received[0].options.extraHeaders['X-OpenMusic-Cookie'], /KUGOU_API_PLATFORM=standard/);
  assert.ok(received[0].assertionHeaders['X-OpenMusic-Assertion']);
  assert.ok(received[0].assertionHeaders['X-OpenMusic-Signature']);
  assert.deepEqual(received[0].options.body, {
    server: 'kugou',
    id: 'abcdef123456',
    like: true,
    name: '晴天',
    artist: '周杰伦',
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, true);

  // 非法平台必须明确拒绝，不回退到 netease
  const invalidRes = await syncMetingUserFavorite({
    platform: 'spotify',
    id: '123',
    like: true,
    cookie: 'abc=1',
  });
  assert.equal(invalidRes.ok, false);
  assert.equal(invalidRes.code, 'INVALID_MUSIC_PLATFORM');

  coordinator.dispose();
});
