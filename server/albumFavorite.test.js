import assert from 'node:assert/strict';
import test from 'node:test';
import {
  importAlbum,
  normalizeAlbumSearchItem,
  parseAlbumInput,
  searchAlbums,
} from './albumService.js';
import { sanitizeFavoriteAlbumInput } from './favoriteSongInput.js';
import { FAVORITE_OWNER_ACTIVE_LUA } from './accountDataGuard.js';
import { analyzeFavoritesMigration, MAX_FAVORITE_ALBUMS } from './favoritesSync.js';
import {
  _setRoomStorageClientForTests,
  importFavoriteAlbums,
  listFavoriteAlbums,
  retainMigratedFavoriteSource,
  setFavoriteAlbum,
} from './roomStorage.js';
import { createFakeRedis } from './testFakeRedis.js';
import { musicRequestContext, summarizeMusicResponse } from './riskMusicResponse.js';
import {
  addToQueue,
  addUser,
  adminDestroyRoom,
  createRoom,
  getRoomInternal,
  setSongRequestEnabled,
} from './roomManager.js';

test('parseAlbumInput 支持四平台 ID 与分享链接并拒绝非法输入', () => {
  assert.equal(parseAlbumInput('netease', '18911'), '18911');
  assert.equal(parseAlbumInput('netease', 'https://music.163.com/album?id=18911'), '18911');
  assert.equal(parseAlbumInput('netease', 'https://music.163.com/m/album?foo=1&id=18911'), '18911');
  assert.equal(parseAlbumInput('netease', '分享周杰伦的专辑 https://music.163.com/#/album?id=18911 来自网易云'), '18911');
  assert.equal(parseAlbumInput('netease', 'https://music.163.com/playlist?id=18911'), null);

  assert.equal(parseAlbumInput('qq', '000MkMni19ClKG'), '000MkMni19ClKG');
  assert.equal(parseAlbumInput('qq', 'https://y.qq.com/n/ryqq/albumDetail/000MkMni19ClKG'), '000MkMni19ClKG');
  assert.equal(parseAlbumInput('qq', 'https://i.y.qq.com/n2/m/share/details/album.html?albummid=000MkMni19ClKG'), '000MkMni19ClKG');

  assert.equal(parseAlbumInput('kugou', '974587'), '974587');
  assert.equal(parseAlbumInput('kugou', 'https://www.kugou.com/album/info/974587/'), '974587');

  assert.equal(parseAlbumInput('qishui', '701234567890'), '701234567890');
  assert.equal(parseAlbumInput('qishui', 'https://music.douyin.com/qishui/share/album?album_id=701234567890'), '701234567890');
});

test('searchAlbums 支持四平台交错合并、禁用音源过滤与旧版 Meting 公开兜底', async () => {
  const metingCalls = [];
  const fetchApi = async (query) => {
    metingCalls.push(query);
    if (query.server === 'netease') {
      // 模拟旧版 Meting 返回 400 不支持 search_album，验证公开兜底生效
      return new Response(JSON.stringify({ status: 400 }), { status: 400 });
    }
    if (query.server === 'tencent') {
      return new Response(JSON.stringify([
        { id: '000MkMni19ClKG', title: '叶惠美', author: '周杰伦', trackCount: 11, publishTime: '2003-07-31' },
      ]), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };
  const fallbackFetch = async (url) => {
    if (String(url).includes('music.163.com/api/search/get/web')) {
      return new Response(JSON.stringify({
        result: {
          albums: [
            { id: 18911, name: '范特西', artist: { name: '周杰伦' }, picUrl: 'http://p1.music.126.net/a.jpg', size: 10, publishTime: 1000483200000 },
          ],
        },
      }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const result = await searchAlbums({
    keyword: '周杰伦',
    channel: 'all',
    page: 1,
    limit: 20,
    enabledSources: { netease: true, tencent: true, kugou: false, qishui: false },
    fetchApi,
    withContext: (_ctx, fn) => fn(),
    fallbackFetch,
  });

  assert.deepEqual(metingCalls.map((c) => `${c.server}:${c.type}`), ['netease:search_album', 'tencent:search_album']);
  assert.equal(result.total, 2);
  assert.deepEqual(result.albums.map((a) => `${a.platform}:${a.id}`), ['netease:18911', 'qq:000MkMni19ClKG']);
  assert.equal(result.albums[0].pic, 'https://p1.music.126.net/a.jpg');
  assert.match(result.albums[1].pic, /^https:\/\/y\.gtimg\.cn\/music\/photo_new\/T002R300x300M000000MkMni19ClKG\.jpg$/);
});

test('importAlbum 在 Meting 升级与未升级场景下均可规范化返回专辑与曲目', async () => {
  // 1. Meting 已支持 type=album
  const okRes = await importAlbum({
    platform: 'kugou',
    input: '974587',
    hintAlbum: { name: '七里香', artist: '周杰伦', pic: 'https://img.example.com/q.jpg', publishTime: '2004-08-03' },
    fetchApi: async () => new Response(JSON.stringify([
      { id: 'abc123', title: '七里香', author: '周杰伦', album: '七里香', duration: 299 },
    ]), { status: 200 }),
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(okRes.album.id, '974587');
  assert.equal(okRes.album.platform, 'kugou');
  assert.equal(okRes.album.name, '七里香');
  assert.equal(okRes.songs.length, 1);
  assert.equal(okRes.songs[0].duration, 299000);

  // 2. 旧版 Meting 返回 400 -> 网易云自动走公开专辑详情兜底
  const fallbackRes = await importAlbum({
    platform: 'netease',
    input: 'https://music.163.com/#/album?id=18911',
    fetchApi: async () => new Response('{}', { status: 400 }),
    withContext: (_ctx, fn) => fn(),
    fallbackFetch: async () => new Response(JSON.stringify({
      code: 200,
      album: { id: 18911, name: '范特西', artist: { name: '周杰伦' }, picUrl: 'https://p1.music.126.net/f.jpg', size: 2, publishTime: 1000483200000 },
      songs: [
        { id: 186016, name: '爱在西元前', ar: [{ name: '周杰伦' }], dt: 234000 },
        { id: 186017, name: '爸我回来了', ar: [{ name: '周杰伦' }], dt: 235000 },
      ],
    }), { status: 200 }),
  });
  assert.equal(fallbackRes.album.name, '范特西');
  assert.equal(fallbackRes.total, 2);
  assert.deepEqual(fallbackRes.songs.map((s) => s.name), ['爱在西元前', '爸我回来了']);
  assert.equal(fallbackRes.songs[0].album, '范特西');
});

test('sanitizeFavoriteAlbumInput 过滤非法协议与恶意输入并规范平台字段', () => {
  const clean = sanitizeFavoriteAlbumInput({
    id: '000MkMni19ClKG',
    platform: 'qq',
    name: '叶惠美',
    artist: '周杰伦',
    pic: 'javascript:alert(1)',
    trackCount: 11,
    publishTime: '2003-07-31',
  });
  assert.ok(clean);
  assert.equal(clean.source, 'tencent');
  assert.equal(clean.pic, undefined);
  assert.equal(clean.trackCount, 11);

  assert.equal(sanitizeFavoriteAlbumInput({ id: '../evil', source: 'netease', name: 'x' }), null);
  assert.equal(sanitizeFavoriteAlbumInput({ id: '123', source: 'unknown', name: 'x' }), null);
  assert.equal(sanitizeFavoriteAlbumInput({ id: '123', source: 'netease', name: '' }), null);
  assert.ok(normalizeAlbumSearchItem({ id: '123', name: 'A' }, 'netease'));
});

test('Redis 专辑收藏 CAS 增删、去重、容量上限、游客迁移与过期保留全链路', async () => {
  const redis = createFakeRedis();
  const expirations = new Map();
  const origExpire = redis.expire?.bind(redis);
  redis.expire = async (key, ttlSec) => {
    expirations.set(key, ttlSec);
    return origExpire ? origExpire(key, ttlSec) : 1;
  };
  redis.eval = async (_script, { keys = [], arguments: args = [] } = {}) => {
    const key = keys[0];
    const [expectedExists, expectedRaw, nextRaw] = args;
    const current = await redis.get(key);
    if (expectedExists === '0') {
      if (current !== null) return 0;
    } else if (current === null || current !== expectedRaw) {
      return 0;
    }
    if (nextRaw === '[]') {
      if (current !== null) await redis.del(key);
    } else if (current !== nextRaw) {
      await redis.set(key, nextRaw);
    }
    return 1;
  };
  _setRoomStorageClientForTests(redis);

  const guestId = 'guest_album_user_1';
  const accountUserId = 'acct_album_user_1';

  const a1 = { id: '18911', source: 'netease', name: '范特西', artist: '周杰伦', trackCount: 10, publishTime: '2001-09-14' };
  const a2 = { id: '000MkMni19ClKG', source: 'tencent', name: '叶惠美', artist: '周杰伦', trackCount: 11, publishTime: '2003-07-31' };

  const added1 = await setFavoriteAlbum(guestId, a1, true);
  assert.equal(added1.error, undefined);
  assert.equal(added1.favorite, true);
  assert.equal(added1.albums.length, 1);

  // 重复收藏更新元信息而不产生重复条目
  const updated1 = await setFavoriteAlbum(guestId, { ...a1, trackCount: 12 }, true);
  assert.equal(updated1.albums.length, 1);
  assert.equal(updated1.albums[0].trackCount, 12);

  await setFavoriteAlbum(guestId, a2, true);
  const listedGuest = await listFavoriteAlbums(guestId);
  assert.deepEqual(listedGuest.map((x) => `${x.source}:${x.id}`), ['tencent:000MkMni19ClKG', 'netease:18911']);

  // 迁移分析与合并导入
  await setFavoriteAlbum(accountUserId, a1, true);
  const plan = analyzeFavoritesMigration({
    accountFavoriteAlbums: await listFavoriteAlbums(accountUserId),
    guestFavoriteAlbums: listedGuest,
  });
  assert.equal(plan.missingFavoriteAlbums, 1);
  assert.equal(plan.droppedFavoriteAlbums, 0);

  const imported = await importFavoriteAlbums(accountUserId, listedGuest, { preserveExistingOrder: true });
  assert.equal(imported.imported, 1);
  assert.equal(imported.dropped, 0);
  assert.equal(imported.albums.length, 2);

  // 取消收藏
  const removed = await setFavoriteAlbum(accountUserId, a2, false);
  assert.equal(removed.favorite, false);
  assert.equal(removed.albums.length, 1);

  // 迁移源键保留 TTL 覆盖 openmusic:favorite-albums:<uid>
  const retained = await retainMigratedFavoriteSource(guestId);
  assert.equal(retained, true);
  assert.ok((expirations.get(`openmusic:favorite-albums:${guestId}`) || 0) > 0);

  // 容量上限校验
  const fullBatch = Array.from({ length: MAX_FAVORITE_ALBUMS }, (_, i) => ({
    id: `alb_${i}`,
    source: 'netease',
    name: `专辑 ${i}`,
    artist: '歌手',
  }));
  const limitUser = 'user_album_limit_test';
  const batchRes = await importFavoriteAlbums(limitUser, fullBatch);
  assert.equal(batchRes.albums.length, MAX_FAVORITE_ALBUMS);
  const overflowRes = await setFavoriteAlbum(limitUser, { id: 'alb_overflow', source: 'netease', name: '超限专辑', artist: '歌手' }, true);
  assert.equal(overflowRes.code, 'FAVORITE_ALBUMS_LIMIT');
});

test('播放队列默认上限提升至 500 且保留历史档位兼容', async () => {
  const redis = createFakeRedis();
  _setRoomStorageClientForTests(redis);

  const ownerId = 'owner_queue_500';
  const room = await createRoom({ name: '500上限测试房', creatorId: ownerId });
  try {
    const internal = getRoomInternal(room.id);
    assert.equal(internal.queueMaxLength, 500);

    addUser(room.id, ownerId, '房主', { connectionId: 'conn_q500' });
    // 可合法切换 300 / 500 / 200 等档位，非法档位回退默认 500
    setSongRequestEnabled(room.id, ownerId, { queueMaxLength: 300 }, 'conn_q500');
    assert.equal(getRoomInternal(room.id).queueMaxLength, 300);
    setSongRequestEnabled(room.id, ownerId, { queueMaxLength: 999 }, 'conn_q500');
    assert.equal(getRoomInternal(room.id).queueMaxLength, 500);

    // 点歌超过 200 首（例如 205 首）不再被旧上限拦截
    for (let i = 0; i < 205; i += 1) {
      const res = await addToQueue(
        room.id,
        { id: `q_${i}`, source: 'netease', name: `歌曲 ${i}`, artist: '测试歌手' },
        { id: ownerId, nickname: '房主' },
        { silentSystemMessage: true },
      );
      assert.equal(res.error, undefined);
    }
    // 第 1 首进入 current，其余 204 首在待播队列
    assert.equal(getRoomInternal(room.id).queue.length, 204);
  } finally {
    adminDestroyRoom(room.id, { reason: 'test_cleanup' });
  }
});

test('风控上下文与响应摘要正确识别专辑搜索与专辑详情操作', () => {
  const searchCtx = musicRequestContext('/api/music/albums/search', { channel: 'qq' });
  assert.deepEqual(searchCtx, { operation: 'search_album', source: 'tencent', requestedSongId: '' });
  const summary = summarizeMusicResponse(searchCtx, { albums: [{ id: '1', name: '叶惠美' }] }, { status: 200 });
  assert.equal(summary.outcome, 'ok');
  assert.equal(summary.resultCount, 1);

  const importCtx = musicRequestContext('/api/music/album/import', {});
  assert.deepEqual(importCtx, { operation: 'album', source: '', requestedSongId: '' });
});

test('searchAlbums 先过滤被屏蔽歌手再统计总数并分页，不丢失后续页合法专辑', async () => {
  const fetchApi = async (query) => {
    if (query.server === 'netease') {
      return new Response(JSON.stringify([
        { id: '1', title: '屏蔽专辑', author: '封禁歌手', trackCount: 8 },
        { id: '2', title: '正常专辑A', author: '周杰伦', trackCount: 10 },
        { id: '3', title: '正常专辑B', author: '林俊杰', trackCount: 12 },
      ]), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };
  const filterAlbums = (list) => list.filter((a) => !a.artist.includes('封禁歌手'));
  const page1 = await searchAlbums({
    keyword: '测试',
    channel: 'netease',
    page: 1,
    limit: 1,
    enabledSources: { netease: true, tencent: false, kugou: false, qishui: false },
    filterAlbums,
    fetchApi,
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(page1.total, 2);
  assert.deepEqual(page1.albums.map((a) => a.id), ['2']);

  const page2 = await searchAlbums({
    keyword: '测试',
    channel: 'netease',
    page: 2,
    limit: 1,
    enabledSources: { netease: true, tencent: false, kugou: false, qishui: false },
    filterAlbums,
    fetchApi,
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(page2.total, 2);
  assert.deepEqual(page2.albums.map((a) => a.id), ['3']);
});

test('importAlbum 短曲按平台契约保留准确毫秒，且 hintAlbum 不得覆盖上游或污染共享缓存', async () => {
  // 1. 网易云 Meting 曲目 duration=8000 为毫秒（8 秒），不得误放大为 8000000
  const neteaseShort = await importAlbum({
    platform: 'netease',
    input: '99887766',
    fetchApi: async () => new Response(JSON.stringify([
      { id: 'short_1', title: '前奏', author: '周杰伦', album: '真实专辑名', duration: 8000 },
    ]), { status: 200 }),
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(neteaseShort.songs[0].duration, 8000);
  assert.equal(neteaseShort.album.name, '真实专辑名');

  // 2. 汽水曲目 duration=8 为秒（8000ms），且第一次请求的客户端 hintAlbum 不得覆盖上游也不得写入共享缓存污染其他会话
  const qishuiId = 'qishui_isolated_meta_01';
  const req1 = await importAlbum({
    platform: 'qishui',
    input: qishuiId,
    hintAlbum: { name: '恶意伪造专辑名', artist: '伪造歌手' },
    fetchApi: async () => new Response(JSON.stringify([
      { id: 'qs_1', name: '短曲', artist: '原唱歌手', album: '', duration: 8 },
    ]), { status: 200 }),
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(req1.songs[0].duration, 8000);
  // 首请求在缺少上游专辑名时仅用于本次展示
  assert.equal(req1.album.name, '恶意伪造专辑名');
  assert.equal(req1.album.artist, '原唱歌手');

  // 第二次独立会话省略 hintAlbum，绝不能读到第一次提交的伪造标题
  const req2 = await importAlbum({
    platform: 'qishui',
    input: qishuiId,
    fetchApi: async () => new Response(JSON.stringify([
      { id: 'qs_1', name: '短曲', artist: '原唱歌手', album: '', duration: 8 },
    ]), { status: 200 }),
    withContext: (_ctx, fn) => fn(),
  });
  assert.notEqual(req2.album.name, '恶意伪造专辑名');
  assert.equal(req2.album.artist, '原唱歌手');

  // 第三次请求带合法 hintAlbum 时，缓存里的空专辑名不得被占位「未知专辑」覆盖压过本次提示
  const req3 = await importAlbum({
    platform: 'qishui',
    input: qishuiId,
    hintAlbum: { name: '合法展示专辑名' },
    fetchApi: async () => new Response(JSON.stringify([
      { id: 'qs_1', name: '短曲', artist: '原唱歌手', album: '', duration: 8 },
    ]), { status: 200 }),
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(req3.album.name, '合法展示专辑名');

  // 3. 上游返回 album.name 但曲目省略 album 时，曲目级专辑名必须优先取上游值而非客户端 hintAlbum
  const upstreamWins = await importAlbum({
    platform: 'qishui',
    input: 'qishui_upstream_wins_02',
    hintAlbum: { name: '客户端误导提示' },
    fetchApi: async () => new Response(JSON.stringify({
      album: { id: 'qishui_upstream_wins_02', name: '上游确认专辑', artist: '上游歌手' },
      songs: [{ id: 'qs_u1', name: '曲目1', artist: '上游歌手', album: '', duration: 5 }],
    }), { status: 200 }),
    withContext: (_ctx, fn) => fn(),
  });
  assert.equal(upstreamWins.album.name, '上游确认专辑');
  assert.equal(upstreamWins.songs[0].album, '上游确认专辑');
  assert.equal(upstreamWins.songs[0].duration, 5000);

  // 4. 5000ms 短曲进入房间队列后，序列化结果仍保持 5000ms 不被放大 1000 倍
  const shortRoom = await createRoom({ name: '短曲时长测试房', creatorId: 'short_dur_owner' });
  try {
    addUser(shortRoom.id, 'short_dur_owner', '房主', { connectionId: 'conn_short' });
    const addRes = await addToQueue(
      shortRoom.id,
      upstreamWins.songs[0],
      { id: 'short_dur_owner', nickname: '房主' },
      { silentSystemMessage: true },
    );
    assert.equal(addRes.error, undefined);
    assert.equal(addRes.room.current?.duration, 5000);
  } finally {
    adminDestroyRoom(shortRoom.id, { reason: 'test_cleanup' });
  }
});

test('注销守卫 Lua 覆盖专辑收藏键，且 CAS 写入保留迁移源键已有 TTL', async () => {
  assert.match(FAVORITE_OWNER_ACTIVE_LUA, /openmusic:favorite%-albums:/);

  const redis = createFakeRedis();
  let capturedScript = '';
  redis.eval = async (script, { keys = [], arguments: args = [] } = {}) => {
    capturedScript = script;
    const key = keys[0];
    const [expectedExists, expectedRaw, nextRaw] = args;
    const current = await redis.get(key);
    if (expectedExists === '0') {
      if (current !== null) return 0;
    } else if (current === null || current !== expectedRaw) {
      return 0;
    }
    if (nextRaw === '[]') {
      if (current !== null) await redis.del(key);
    } else if (current !== nextRaw) {
      await redis.set(key, nextRaw);
    }
    return 1;
  };
  _setRoomStorageClientForTests(redis);

  const res = await setFavoriteAlbum('ttl_guard_user', {
    id: '18911',
    source: 'netease',
    name: '范特西',
    artist: '周杰伦',
  }, true);
  assert.equal(res.error, undefined);
  assert.match(capturedScript, /openmusic:favorite%-albums:/);
  assert.match(capturedScript, /PTTL/);
  assert.match(capturedScript, /pttl >= 0/);
  assert.match(capturedScript, /'PX',\s*px/);
});
