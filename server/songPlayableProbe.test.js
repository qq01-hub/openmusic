import test from 'node:test';
import assert from 'node:assert/strict';
import { __test, isSongPlayableOnServer } from './songPlayableProbe.js';
import { _setRoomStorageClientForTests } from './roomStorage.js';
import { createFakeRedis } from './testFakeRedis.js';
import {
  addToQueue,
  addUser,
  adminDestroyRoom,
  createRoom,
  markActiveRoomTrackAsCloud,
  registerCloudPlaybackCredentialResolver,
  skipSong,
} from './roomManager.js';
import { getMetingRequestContext } from './metingUpstream.js';

function makeMockResponse(status, body, headers = {}) {
  const headerMap = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headerMap.get(String(name).toLowerCase()) || null },
    text: async () => body,
    body: { cancel: async () => {} },
  };
}

test('服务端核实 source_error 时绕过缓存并探测 CDN，确认坏链后淘汰缓存并允许切歌', async () => {
  const invalidated = [];
  const seenOptions = [];
  const playable = await isSongPlayableOnServer(
    { id: '21038564', source: 'netease' },
    {
      invalidateUrlCache: (source, id) => {
        invalidated.push(`${source}:${id}`);
      },
      fetchMeting: async (_query, options) => {
        seenOptions.push(options);
        return makeMockResponse(200, JSON.stringify({ url: 'https://m801.music.126.net/broken.mp3' }));
      },
      probeCdn: async () => false,
    },
  );

  assert.equal(playable, false);
  assert.equal(seenOptions.length, 1);
  assert.equal(seenOptions[0]?.bypassCache, true);
  assert.ok(invalidated.length >= 2);
  assert.equal(invalidated[0], 'netease:21038564');
});

test('服务端核实拿到有效音频 CDN 响应时判定可播，避免误切正常歌曲', async () => {
  const probedUrls = [];
  const playable = await isSongPlayableOnServer(
    { id: '21038564', source: 'netease' },
    {
      invalidateUrlCache: () => {},
      fetchMeting: async () => makeMockResponse(302, '', { location: 'https://m801.music.126.net/ok.mp3' }),
      probeCdn: async (url) => {
        probedUrls.push(url);
        return true;
      },
    },
  );

  assert.equal(playable, true);
  assert.deepEqual(probedUrls, ['https://m801.music.126.net/ok.mp3']);
});

test('非音频 Content-Type 判定拦截伪装视频与错误页响应', () => {
  assert.equal(__test.isNonAudioContentType('video/mp4'), true);
  assert.equal(__test.isNonAudioContentType('text/html; charset=utf-8'), true);
  assert.equal(__test.isNonAudioContentType('application/json'), true);
  assert.equal(__test.isNonAudioContentType('audio/mpeg'), false);
  assert.equal(__test.isNonAudioContentType('audio/flac'), false);
  assert.equal(__test.isNonAudioContentType('application/octet-stream'), false);
  assert.equal(__test.isNonAudioContentType(''), false);
});

test('上游返回 503 风控或 429 限流时按临时抖动处理，不误判不可播导致全屋切歌', async () => {
  const invalidated = [];
  for (const status of [503, 502, 429]) {
    const playable = await isSongPlayableOnServer(
      { id: '21038564', source: 'netease' },
      {
        invalidateUrlCache: (source, id) => invalidated.push(`${source}:${id}`),
        fetchMeting: async () => makeMockResponse(status, JSON.stringify({ error: '音乐平台临时风控', code: 'UPSTREAM_RISK_CONTROL' })),
        probeCdn: async () => true,
      },
    );
    assert.equal(playable, true, `HTTP ${status} 不应被误判为无源`);
  }
  // 每次探测前会清一次缓存，但不会额外按坏链二次淘汰
  assert.equal(invalidated.length, 3);
});

test('formatProbeError 遇到空 message 的 AggregateError 返回首因摘要', () => {
  const inner = Object.assign(new Error('connect ETIMEDOUT 1.2.3.4:443'), { code: 'ETIMEDOUT' });
  const agg = new AggregateError([inner], '');
  const formatted = __test.formatProbeError(agg);
  assert.match(formatted, /AggregateError: connect ETIMEDOUT/);
});

test('skipSong(source_error) 核实网易云云盘曲目时自动注入上传者云盘 Cookie，避免走公共池误切', async () => {
  _setRoomStorageClientForTests(createFakeRedis());
  const ownerId = 'user_cloud_probe_1';
  const created = await createRoom({ name: '云盘核实测试房', creatorId: ownerId });
  const roomId = created.id;
  let resolvedOwnerArg = null;
  let observedCtx = null;

  try {
    addUser(roomId, ownerId, '房主', { connectionId: 'conn_cloud_1' });
    await addToQueue(roomId, {
      id: '987654321',
      source: 'netease',
      name: '私有云盘曲',
      artist: '测试',
      duration: 180_000,
    }, { id: ownerId, nickname: '房主' }, { connectionId: 'conn_cloud_1' });
    markActiveRoomTrackAsCloud(roomId, '987654321', { userId: ownerId, accountId: 'acct_cloud_owner' });

    registerCloudPlaybackCredentialResolver(async (arg) => {
      resolvedOwnerArg = arg;
      return { cookie: 'MUSIC_U=cloud-secret' };
    });

    const result = await skipSong(roomId, ownerId, 'conn_cloud_1', {
      reason: 'source_error',
      probePlayable: async () => {
        observedCtx = { ...getMetingRequestContext() };
        return true;
      },
    });
    assert.deepEqual(resolvedOwnerArg, { roomId, userId: ownerId, accountId: 'acct_cloud_owner' });
    assert.equal(observedCtx?.cloudUrlCookie, 'MUSIC_U=cloud-secret');
    assert.equal(observedCtx?.cloudUrlSongId, '987654321');
    assert.match(String(result?.error || ''), /服务端检测音源正常/);
  } finally {
    registerCloudPlaybackCredentialResolver(null);
    adminDestroyRoom(roomId);
  }
});
