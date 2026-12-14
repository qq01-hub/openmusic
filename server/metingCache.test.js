import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMetingResponseCache } from './metingCache.js';
import {
  __test as metingUpstreamTest,
  invalidateMetingUrlCache,
  registerMetingRoomResolver,
  runWithMetingRequestContext,
} from './metingUpstream.js';
import { fetchCustomMusicApi, getJsonPath, normalizeMusicApis } from './customMusicApi.js';

test('搜索联想的 Meting 500 不写后台错误记录，但保留失败计数和冷却', () => {
  const upstream = { failCount: 0, recentErrors: [], lastError: '已有错误', lastErrorAt: 1 };
  runWithMetingRequestContext({ musicSuggestions: true }, () => {
    metingUpstreamTest.markFailure(upstream, '上游返回 500', { type: 'search' }, 500);
  });
  assert.equal(upstream.failCount, 1);
  assert.ok(upstream.cooldownUntil > Date.now());
  assert.deepEqual(upstream.recentErrors, []);
  assert.equal(upstream.lastError, '已有错误');
  assert.equal(upstream.lastErrorAt, 1);

  for (const { context, type, status } of [
    { context: {}, type: 'search', status: 500 },
    { context: { musicSuggestions: true }, type: 'search', status: 502 },
    { context: { musicSuggestions: true }, type: 'search', status: 403 },
    { context: { musicSuggestions: true }, type: 'search', status: 0 },
    { context: { musicSuggestions: true }, type: 'url', status: 500 },
  ]) {
    runWithMetingRequestContext(context, () => {
      metingUpstreamTest.markFailure(upstream, `上游返回 ${status}`, { type }, status);
    });
  }
  assert.equal(upstream.recentErrors.length, 5);
  assert.equal(upstream.failCount, 6);
});

test('相同 Meting 请求并发时只执行一次加载，并复用响应', async () => {
  const cache = createMetingResponseCache({ ttlMs: 60_000 });
  let loads = 0;
  const loader = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { status: 200, body: '{"url":"https://cdn.example/song.mp3"}' };
  };

  const [first, second] = await Promise.all([
    cache.get('netease:url:1', loader),
    cache.get('netease:url:1', loader),
  ]);

  assert.equal(loads, 1);
  assert.deepEqual(first, second);
  assert.deepEqual(await cache.get('netease:url:1', loader), first);
  assert.equal(loads, 1);
});

test('切歌瞬间同一房间的大量 URL 请求只触发一次上游加载', async () => {
  const cache = createMetingResponseCache({ ttlMs: 60_000 });
  let loads = 0;
  const loader = async () => {
    loads += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { status: 200, body: 'url' };
  };

  const requests = await runWithMetingRequestContext(
    { roomId: 'ROOM1' },
    () => Promise.all(Array.from({ length: 100 }, () => cache.get('netease:url:1:high', loader))),
  );

  assert.equal(loads, 1);
  assert.equal(requests.length, 100);
  assert.ok(requests.every((result) => result.body === 'url'));
});

test('未绑定私有账号的公共房间共享 URL 缓存键并剥离敏感透传参数', () => {
  const makeKey = (roomId, extra = {}) => runWithMetingRequestContext(
    { roomId },
    () => metingUpstreamTest.buildMetingCacheKey(
      { server: 'netease', type: 'url', id: '1', quality: 'high', ...extra },
      {},
    ),
  );

  assert.equal(makeKey('ROOM1', { roomId: 'ROOM1', auth: 'secret-a' }), makeKey('ROOM2', { room_id: 'ROOM2', token: 'secret-b' }));
});

test('绑定私有音乐账号的房间按账号和房间隔离缓存键', () => {
  registerMetingRoomResolver((roomId) => ({
    musicAccounts: roomId === 'PRIV1'
      ? { netease: { hasVip: true, isValid: true } }
      : null,
    musicAccountSecrets: roomId === 'PRIV1'
      ? { netease: 'MUSIC_U=room-private-cookie-1' }
      : null,
  }));
  try {
    const privateKey = runWithMetingRequestContext(
      { roomId: 'PRIV1' },
      () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '1', quality: 'high' }, {}),
    );
    const publicKey = runWithMetingRequestContext(
      { roomId: 'PUB2' },
      () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '1', quality: 'high' }, {}),
    );
    assert.notEqual(privateKey, publicKey);
  } finally {
    registerMetingRoomResolver(null);
  }
});

test('空播放链、JSON 包装的网易云 outer/url 假直链与空搜索数组不会写入缓存', async () => {
  const fakeOuterSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response(JSON.stringify({ url: 'https://music.163.com/song/media/outer/url?id=12345.mp3' }), { status: 200 }),
    'url',
  );
  assert.equal(fakeOuterSnapshot.cacheable, false);
  assert.equal(metingUpstreamTest.isNeteaseFakeOuterUrl(metingUpstreamTest.extractUrlCandidateFromPayload(fakeOuterSnapshot.body)), true);

  const emptyUrlSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response(JSON.stringify({ url: '' }), { status: 200 }),
    'url',
  );
  assert.equal(emptyUrlSnapshot.cacheable, false);

  const emptySearchSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response('[]', { status: 200 }),
    'search',
  );
  assert.equal(emptySearchSnapshot.cacheable, false);

  const validUrlSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response(JSON.stringify({ url: 'https://m701.music.126.net/real-song.mp3' }), { status: 200 }),
    'url',
  );
  assert.equal(validUrlSnapshot.cacheable, true);
});

test('自定义音乐接口拦截原型链访问、内网 SSRF 地址并在多操作间共享响应缓存', async () => {
  assert.equal(getJsonPath({ data: { url: 'ok' } }, '$.__proto__.polluted'), undefined);
  assert.equal(getJsonPath({ data: { url: 'ok' } }, '$.constructor.name'), undefined);
  assert.equal(getJsonPath({ data: { url: 'ok' } }, '$.data.url'), 'ok');

  assert.throws(() => normalizeMusicApis([{
    id: 'local-ssrf',
    platforms: ['netease'],
    operations: ['url'],
    url: 'http://169.254.169.254/latest/meta-data/',
    mapping: { url: '$.url' },
  }]), /内网|元数据/);

  let upstreamCalls = 0;
  const config = {
    musicApis: normalizeMusicApis([{
      id: 'shared-multi-op',
      platforms: ['netease'],
      operations: ['url', 'lrc'],
      url: 'https://api.example.com/song?id={id}',
      mapping: { url: '$.url', lrc: '$.lrc' },
    }]),
  };
  const mockFetch = async () => {
    upstreamCalls += 1;
    return new Response(JSON.stringify({
      url: 'https://cdn.example.com/track.mp3',
      lrc: '[00:00.00]测试歌词',
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const urlRes = await fetchCustomMusicApi(
    { server: 'netease', type: 'url', id: '42' },
    { config, fetchImpl: mockFetch },
  );
  const lrcRes = await fetchCustomMusicApi(
    { server: 'netease', type: 'lrc', id: '42' },
    { config, fetchImpl: mockFetch },
  );
  assert.equal(await urlRes.text(), 'https://cdn.example.com/track.mp3');
  assert.equal(await lrcRes.text(), '[00:00.00]测试歌词');
  assert.equal(upstreamCalls, 1);
});

test('加载失败不会污染缓存，下一次请求可以重试', async () => {
  const cache = createMetingResponseCache({ ttlMs: 60_000 });
  let loads = 0;
  const loader = async () => {
    loads += 1;
    if (loads === 1) throw new Error('upstream down');
    return { status: 200, body: 'ok' };
  };

  await assert.rejects(cache.get('netease:search:test', loader), /upstream down/);
  assert.deepEqual(await cache.get('netease:search:test', loader), { status: 200, body: 'ok' });
  assert.equal(loads, 2);
});

test('歌曲 URL 缓存键区分不同音质', () => {
  const standard = metingUpstreamTest.buildMetingCacheKey(
    { server: 'netease', type: 'url', id: '1', quality: 'standard' },
    {},
  );
  const high = metingUpstreamTest.buildMetingCacheKey(
    { server: 'netease', type: 'url', id: '1', quality: 'high' },
    {},
  );

  assert.notEqual(standard, high);
});

test('缓存支持按条件淘汰单曲 URL，不影响同曲歌词及其他歌曲缓存', () => {
  const cache = metingUpstreamTest.metingResponseCache;
  cache.clear();
  const targetStandard = runWithMetingRequestContext(
    { roomId: 'ROOM1' },
    () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '21038564', quality: 'standard' }, {}),
  );
  const targetLossless = runWithMetingRequestContext(
    { roomId: 'ROOM2' },
    () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '21038564', quality: 'lossless' }, {}),
  );
  const targetLyrics = runWithMetingRequestContext(
    { roomId: 'ROOM1' },
    () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'lrc', id: '21038564' }, {}),
  );
  const otherSongUrl = runWithMetingRequestContext(
    { roomId: 'ROOM1' },
    () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '999999', quality: 'standard' }, {}),
  );

  cache.set(targetStandard, { status: 200, body: '{"url":"https://cdn.example/1.mp3"}' }, 60_000);
  cache.set(targetLossless, { status: 200, body: '{"url":"https://cdn.example/2.flac"}' }, 60_000);
  cache.set(targetLyrics, { status: 200, body: '[00:00.00]test' }, 60_000);
  cache.set(otherSongUrl, { status: 200, body: '{"url":"https://cdn.example/other.mp3"}' }, 60_000);

  const removed = invalidateMetingUrlCache('netease', '21038564');
  assert.equal(removed, 2);
  assert.equal(cache.size(), 2);
  cache.clear();
});

test('Meting 封面解析缓存按平台区分 TTL，汽水短缓存而标准平台长缓存', () => {
  assert.equal(metingUpstreamTest.resolveMetingCacheTtlMs({ server: 'qishui' }, 'pic'), 10 * 60_000);
  assert.equal(metingUpstreamTest.resolveMetingCacheTtlMs({ server: 'netease' }, 'pic'), 60 * 60_000);
  assert.equal(metingUpstreamTest.resolveMetingCacheTtlMs({ server: 'netease' }, 'fm'), 0);
});

test('网易云云盘仅对当前云盘曲目的 type=url 借用上传者 Cookie，其余请求全部维持共用通道且房内共享缓存', () => {
  registerMetingRoomResolver((roomId) => ({
    musicAccounts: roomId === 'VIPRM1'
      ? { netease: { hasVip: true, isValid: true } }
      : null,
    musicAccountSecrets: roomId === 'VIPRM1'
      ? { netease: 'MUSIC_U=room-vip-owner-cookie' }
      : null,
  }));
  const upstream = { base: 'http://127.0.0.1:3000', auth: 'test-token' };
  const cloudCtx = {
    roomId: 'PUBRM1',
    userId: 'guest-user-1',
    cloudUrlCookie: 'MUSIC_U=cloud-uploader-cookie',
    cloudUrlSongId: '186016',
  };
  try {
    // 1. 普通房间内：目标云盘曲目的 type=url 走 /admin/openmusic 并携带上传者 Cookie
    const urlBuilt = runWithMetingRequestContext(
      cloudCtx,
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'netease', type: 'url', id: '186016', quality: 'lossless' }),
    );
    assert.equal(urlBuilt.scoped, true);
    assert.equal(urlBuilt.scopedSource, 'cloud');
    assert.match(urlBuilt.url, /\/admin\/openmusic\?/);
    assert.equal(urlBuilt.headers['X-OpenMusic-Cookie'], 'MUSIC_U=cloud-uploader-cookie');

    // 2. 同一曲目的 lrc / pic、其他曲目的 url、或其他平台的 url 绝不借用云盘 Cookie
    const lrcBuilt = runWithMetingRequestContext(
      cloudCtx,
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'netease', type: 'lrc', id: '186016' }),
    );
    assert.equal(lrcBuilt.scoped, false);
    assert.match(lrcBuilt.url, /\/api\?/);
    assert.equal(lrcBuilt.headers['X-OpenMusic-Cookie'], undefined);

    const picBuilt = runWithMetingRequestContext(
      cloudCtx,
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'netease', type: 'pic', id: '186016' }),
    );
    assert.equal(picBuilt.scoped, false);

    const otherSongBuilt = runWithMetingRequestContext(
      cloudCtx,
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'netease', type: 'url', id: '999999', quality: 'lossless' }),
    );
    assert.equal(otherSongBuilt.scoped, false);
    assert.equal(otherSongBuilt.headers['X-OpenMusic-Cookie'], undefined);

    const otherPlatformBuilt = runWithMetingRequestContext(
      cloudCtx,
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'tencent', type: 'url', id: '186016', quality: 'lossless' }),
    );
    assert.equal(otherPlatformBuilt.scoped, false);

    // 3. 在 VIP 房主的房间内，普通房友点的云盘曲目优先使用上传者 Cookie，避免房主 VIP Cookie 查不到房友私有云盘
    const guestCloudInVipRoom = runWithMetingRequestContext(
      { ...cloudCtx, roomId: 'VIPRM1' },
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'netease', type: 'url', id: '186016', quality: 'lossless' }),
    );
    assert.equal(guestCloudInVipRoom.scopedSource, 'cloud');
    assert.equal(guestCloudInVipRoom.headers['X-OpenMusic-Cookie'], 'MUSIC_U=cloud-uploader-cookie');

    // 而同房其他歌曲仍正常走房主 VIP Cookie
    const normalSongInVipRoom = runWithMetingRequestContext(
      { ...cloudCtx, roomId: 'VIPRM1' },
      () => metingUpstreamTest.buildUpstreamRequest(upstream, { server: 'netease', type: 'url', id: '999999', quality: 'lossless' }),
    );
    assert.equal(normalSongInVipRoom.scopedSource, 'room');
    assert.equal(normalSongInVipRoom.headers['X-OpenMusic-Cookie'], 'MUSIC_U=room-vip-owner-cookie');

    // 4. 同一房间不同房友共用同一份云盘 URL 缓存键（全房只换一次链），且与公共池缓存键严格隔离
    const keyMemberA = runWithMetingRequestContext(
      { ...cloudCtx, userId: 'member-a' },
      () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '186016', quality: 'lossless' }, {}),
    );
    const keyMemberB = runWithMetingRequestContext(
      { ...cloudCtx, userId: 'member-b' },
      () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '186016', quality: 'lossless' }, {}),
    );
    const keyPublic = runWithMetingRequestContext(
      { roomId: 'PUBRM1', userId: 'member-a' },
      () => metingUpstreamTest.buildMetingCacheKey({ server: 'netease', type: 'url', id: '186016', quality: 'lossless' }, {}),
    );
    assert.equal(keyMemberA, keyMemberB);
    assert.notEqual(keyMemberA, keyPublic);
  } finally {
    registerMetingRoomResolver(null);
  }
});

test('高音质 type=url 分配更宽裕超时预算，且请求超时后不再原地二次重试同一上游', async () => {
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'jyeffect' }), 25_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'dolby' }), 25_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'lossless' }), 25_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'exhigh' }), 18_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'higher' }), 18_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'standard' }), 15_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'lrc' }), 20_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'lrc', format: 'json' }), 30_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'search' }), 12_000);
  assert.equal(metingUpstreamTest.resolveMetingRequestTimeoutMs({ type: 'url', quality: 'jyeffect' }, 6_000), 6_000);
  assert.equal(metingUpstreamTest.isMultiStepMetingQuality('jyeffect'), true);
  assert.equal(metingUpstreamTest.isMultiStepMetingQuality('higher'), true);
  assert.equal(metingUpstreamTest.isMultiStepMetingQuality('standard'), false);

  let hitCount = 0;
  const server = http.createServer((_req, res) => {
    hitCount += 1;
    setTimeout(() => {
      if (!res.destroyed) {
        res.writeHead(200);
        res.end('too-late');
      }
    }, 400);
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const upstream = {
      base: `http://127.0.0.1:${server.address().port}`,
      auth: 'test-token',
      hostname: '127.0.0.1',
    };
    await assert.rejects(
      metingUpstreamTest.requestUpstream(
        upstream,
        { server: 'netease', type: 'url', id: '25653005', quality: 'jyeffect' },
        { redirect: 'manual' },
        80,
      ),
      (err) => err?.code === 'METING_TIMEOUT',
    );
    assert.equal(hitCount, 1, '超时请求不得原地重试同一上游，避免 10s+10s 翻倍雪崩');
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
});

test('明确 403 no url 使用短时负缓存且可被 invalidateMetingUrlCache 立即淘汰，不污染 5xx/非无源错误', async () => {
  const noUrlSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response(JSON.stringify({ success: false, error: 'no url', code: 'MUSIC_URL_UNAVAILABLE' }), { status: 403 }),
    'url',
  );
  assert.equal(noUrlSnapshot.cacheable, false);
  assert.equal(noUrlSnapshot.negativeCacheTtlMs, 45_000);

  const deniedSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response(JSON.stringify({ error: 'forbidden', code: 'OPENMUSIC_AUTH_REQUIRED' }), { status: 403 }),
    'url',
  );
  assert.equal(deniedSnapshot.negativeCacheTtlMs, undefined);

  const serverErrorSnapshot = await metingUpstreamTest.snapshotMetingResponse(
    new Response(JSON.stringify({ error: 'upstream error' }), { status: 502 }),
    'url',
  );
  assert.equal(serverErrorSnapshot.negativeCacheTtlMs, undefined);

  const cache = createMetingResponseCache({
    ttlMs: 10 * 60_000,
    shouldCache: (snap) => (snap.status >= 200 && snap.status < 400 && snap.cacheable !== false) || Number(snap.negativeCacheTtlMs) > 0,
    resolveTtlMs: (snap, requestedTtlMs) => (Number(snap?.negativeCacheTtlMs) > 0 ? Number(snap.negativeCacheTtlMs) : requestedTtlMs),
  });
  let loads = 0;
  const loader = async () => {
    loads += 1;
    return { status: 403, body: '{"error":"no url"}', cacheable: false, negativeCacheTtlMs: 50 };
  };
  const first = await cache.get('neg:25653005', loader);
  const second = await cache.get('neg:25653005', loader);
  assert.equal(loads, 1);
  assert.equal(first.status, 403);
  assert.equal(second.status, 403);

  // 超过短时 TTL 后自动恢复重新探测
  await new Promise((resolve) => setTimeout(resolve, 65));
  await cache.get('neg:25653005', loader);
  assert.equal(loads, 2);

  // 支持通过 invalidateMetingUrlCache 主动淘汰负缓存条目
  const key = metingUpstreamTest.buildMetingCacheKey(
    { server: 'netease', type: 'url', id: '25653005', quality: 'jyeffect' },
    {},
  );
  assert.equal(metingUpstreamTest.metingResponseCache.set(key, noUrlSnapshot, 10 * 60_000), true);
  assert.ok(invalidateMetingUrlCache('netease', '25653005') >= 1);
});

test('房间私有账号 type=url 遇 403 no url 或 503 风控自动回退公共池，云盘曲目不回退', async () => {
  const seenRequests = [];
  let scopedStatus = 403;
  const server = http.createServer((req, res) => {
    seenRequests.push({
      path: new URL(req.url, 'http://127.0.0.1').pathname,
      cookie: req.headers['x-openmusic-cookie'] || '',
    });
    if (req.url.startsWith('/admin/openmusic')) {
      res.writeHead(scopedStatus, { 'Content-Type': 'application/json' });
      res.end(scopedStatus === 403
        ? JSON.stringify({ success: false, error: 'no url', code: 'MUSIC_URL_UNAVAILABLE' })
        : JSON.stringify({ success: false, error: '音乐平台临时风控', code: 'UPSTREAM_RISK_CONTROL' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url: 'https://m801.music.126.net/public-fallback.mp3' }));
  });

  registerMetingRoomResolver((roomId) => ({
    musicAccounts: roomId === 'VCKA7K' ? { netease: { hasVip: true, isValid: true } } : null,
    musicAccountSecrets: roomId === 'VCKA7K' ? { netease: 'MUSIC_U=room-private' } : null,
  }));

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const upstream = {
      base: `http://127.0.0.1:${server.address().port}`,
      auth: 'test-token',
      hostname: '127.0.0.1',
    };

    // 1. 房间私有账号 403 no url -> 自动回退公共池 /api
    scopedStatus = 403;
    const res403 = await runWithMetingRequestContext(
      { roomId: 'VCKA7K' },
      () => metingUpstreamTest.requestUpstream(upstream, { server: 'netease', type: 'url', id: '21038564' }, { redirect: 'manual' }, 2000),
    );
    assert.equal(res403.status, 200);
    assert.match(await res403.text(), /public-fallback\.mp3/);
    assert.deepEqual(seenRequests.map((r) => r.path), ['/admin/openmusic', '/api']);
    assert.equal(seenRequests[0].cookie, 'MUSIC_U=room-private');
    assert.equal(seenRequests[1].cookie, '');

    // 2. 房间私有账号 503 风控 -> 自动回退公共池 /api
    seenRequests.length = 0;
    scopedStatus = 503;
    const res503 = await runWithMetingRequestContext(
      { roomId: 'VCKA7K' },
      () => metingUpstreamTest.requestUpstream(upstream, { server: 'netease', type: 'url', id: '21038564' }, { redirect: 'manual' }, 2000),
    );
    assert.equal(res503.status, 200);
    assert.deepEqual(seenRequests.map((r) => r.path), ['/admin/openmusic', '/api']);

    // 3. 网易云云盘曲目 403 -> 不得回退公共池
    seenRequests.length = 0;
    scopedStatus = 403;
    const resCloud = await runWithMetingRequestContext(
      { roomId: 'VCKA7K', cloudUrlCookie: 'MUSIC_U=cloud-owner', cloudUrlSongId: '99887766' },
      () => metingUpstreamTest.requestUpstream(upstream, { server: 'netease', type: 'url', id: '99887766' }, { redirect: 'manual' }, 2000),
    );
    assert.equal(resCloud.status, 403);
    assert.deepEqual(seenRequests.map((r) => r.path), ['/admin/openmusic']);
    assert.equal(seenRequests[0].cookie, 'MUSIC_U=cloud-owner');
  } finally {
    registerMetingRoomResolver(null);
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
});
