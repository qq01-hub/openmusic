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
