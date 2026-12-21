import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldPrefetchCurrentSong } from './playbackPrefetchPolicy';
import { sanitizeQualityLabelForSource } from './playbackQualityLabel';
import { useAudioStore } from '../stores/audioStore';
import {
  clearSongUrlCache,
  clearTrackCrossSource,
  getTrackCrossSourceFrom,
  isTrackCrossSource,
  isTrackSourceError,
  markTrackCrossSource,
  rememberSongUrl,
  resetUrlRateLimitCooldown,
  resolveSongUrl,
  seedSharedSongUrl,
  syncActualQualityFromCache,
} from './songPreloadCache';
import { getTrackKey } from '../api/music';
import { setAnonymousAccess } from './accountAccessSession';
import { resetSessionBootstrap } from './sessionBootstrap';
import type { QueueItem } from '../types';

function makeNeteaseTrack(queueId: string, id = '518686034'): QueueItem {
  return {
    queueId,
    id,
    source: 'netease',
    name: '云烟成雨',
    artist: '房东的猫',
    requestedBy: '__无名__',
    addedAt: Date.now(),
  };
}

test('暂停房间不预取当前歌曲播放地址', () => {
  assert.equal(shouldPrefetchCurrentSong({ isPlaying: false }), false);
  assert.equal(shouldPrefetchCurrentSong({ isPlaying: true }), true);
});

test('sanitizeQualityLabelForSource 拦截跨平台专属音质名称并保留本平台/通用音质', () => {
  assert.equal(sanitizeQualityLabelForSource('高清臻音', 'tencent'), '');
  assert.equal(sanitizeQualityLabelForSource('超清母带', 'tencent'), '');
  assert.equal(sanitizeQualityLabelForSource('高解析度无损', 'kugou'), '');
  assert.equal(sanitizeQualityLabelForSource('SQ无损品质', 'netease'), '');
  assert.equal(sanitizeQualityLabelForSource('标准品质', 'netease'), '');
  assert.equal(sanitizeQualityLabelForSource('录音室音质', 'tencent'), '');

  assert.equal(sanitizeQualityLabelForSource('高清臻音', 'netease'), '高清臻音');
  assert.equal(sanitizeQualityLabelForSource('标准品质', 'tencent'), '标准品质');
  assert.equal(sanitizeQualityLabelForSource('HQ高品质', 'tencent'), 'HQ高品质');
  assert.equal(sanitizeQualityLabelForSource('SQ无损品质', 'tencent'), 'SQ无损品质');
  assert.equal(sanitizeQualityLabelForSource('无损', 'tencent'), '无损');
});

test('audioStore.setActualMedia 切换平台时不沿用旧平台音质标签，同平台无音质回传则保留', () => {
  const key = 'netease:518686034:test-audio-store';
  const store = useAudioStore.getState();

  store.setActualMedia(key, { qualityLabel: '高清臻音', source: 'netease' });
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    qualityLabel: '高清臻音',
    source: 'netease',
  });

  // 同平台未返回音质时保留原音质
  store.setActualMedia(key, { qualityLabel: null, source: 'netease' });
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    qualityLabel: '高清臻音',
    source: 'netease',
  });

  // 跨源切到 QQ 且未返回音质时，必须清空网易「高清臻音」
  store.setActualMedia(key, { qualityLabel: null, source: 'tencent' });
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    source: 'tencent',
  });
  assert.equal(useAudioStore.getState().actualQualityByTrack[key], undefined);

  // 跨源切到 QQ 并误传网易专属标签时，也必须过滤掉
  store.setActualMedia(key, { qualityLabel: '高清臻音', source: 'tencent' });
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    source: 'tencent',
  });

  // 写入 QQ 真实音质后正常展示
  store.setActualMedia(key, { qualityLabel: '标准品质', source: 'tencent' });
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    qualityLabel: '标准品质',
    source: 'tencent',
  });

  store.setActualMedia(key, { qualityLabel: null, source: null });
});

test('本机已跨源切到 QQ 后，房间周期性 playback_state 下发的网易共享链不得回写底栏音质与来源', () => {
  clearSongUrlCache();
  const song = makeNeteaseTrack('q-cross-qq-1');
  const key = getTrackKey(song);

  // 1. 本机跨源到 QQ 成功
  markTrackCrossSource(song, 'tencent');
  rememberSongUrl(key, 'https://ws.stream.qqmusic.qq.com/C400test.m4a', '标准品质', true, 'tencent');
  useAudioStore.getState().setActualMedia(key, { qualityLabel: '标准品质', source: 'tencent' });

  // 2. 房间广播另一成员的网易「高清臻音」共享链（非跨源）
  const applied = seedSharedSongUrl(song, {
    url: 'https://m701.music.126.net/test-netease.flac',
    qualityLabel: '高清臻音',
    crossSource: false,
  });

  assert.equal(applied, false);
  assert.equal(isTrackCrossSource(song), true);
  assert.equal(getTrackCrossSourceFrom(song), 'tencent');
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    qualityLabel: '标准品质',
    source: 'tencent',
  });

  // 3. 跳过重加载同步缓存时仍保持 QQ 与 QQ 音质
  syncActualQualityFromCache(song);
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    qualityLabel: '标准品质',
    source: 'tencent',
  });

  clearTrackCrossSource(song);
  useAudioStore.getState().setActualMedia(key, { qualityLabel: null, source: null });
  clearSongUrlCache();
});

test('首次注入跨源 QQ 共享链时自动过滤错配的网易音质标签并保留真实 QQ 来源', () => {
  clearSongUrlCache();
  const song = makeNeteaseTrack('q-cross-qq-2', '518686035');
  const key = getTrackKey(song);

  const applied = seedSharedSongUrl(song, {
    url: 'https://ws.stream.qqmusic.qq.com/C400test2.m4a',
    qualityLabel: '高清臻音',
    crossSource: true,
    crossSourceFrom: 'tencent',
  });

  assert.equal(applied, true);
  assert.equal(isTrackCrossSource(song), true);
  assert.equal(getTrackCrossSourceFrom(song), 'tencent');
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    source: 'tencent',
  });

  // 原平台切回时 rememberSongUrl 不泄漏旧平台 crossSourceFrom / qualityLabel
  rememberSongUrl(key, 'https://m701.music.126.net/back-to-netease.mp3', '标准', false);
  syncActualQualityFromCache(song);
  assert.equal(isTrackCrossSource(song), false);
  assert.deepEqual(useAudioStore.getState().actualMediaByTrack[key], {
    qualityLabel: '标准',
    source: 'netease',
  });

  useAudioStore.getState().setActualMedia(key, { qualityLabel: null, source: null });
  clearSongUrlCache();
});

test('取链命中 HTTP 429 时进入冷却，不触发跨源搜歌或将歌曲标成源异常跳过', async () => {
  clearSongUrlCache();
  resetUrlRateLimitCooldown();
  resetSessionBootstrap();
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: { origin: 'https://openmusic.test', href: 'https://openmusic.test/room/TEST' },
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() { return true; },
    },
  });
  setAnonymousAccess(true);

  let metingUrlCount = 0;
  let otherMetingCount = 0;
  globalThis.fetch = (async (input) => {
    const url = String(input);
    if (url.includes('/api/session/bootstrap')) {
      return new Response(JSON.stringify({ clientId: 'user_rate_limit_test' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/meting') && url.includes('type=url')) {
      metingUrlCount += 1;
      return new Response(JSON.stringify({
        error: '请求额度已用尽，请稍后重试',
        code: 'ACCOUNT_RATE_LIMITED',
      }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '20' },
      });
    }
    if (url.includes('/api/meting')) {
      otherMetingCount += 1;
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  const song = makeNeteaseTrack('q-rate-limit-1', '99887766');
  try {
    await assert.rejects(
      () => resolveSongUrl(song, { refresh: true }),
      (err: unknown) => err instanceof TypeError,
    );
    // 命中 429 后仅发起 1 次 url 请求，绝不降级音质或发起跨源搜歌/拉歌词
    assert.equal(metingUrlCount, 1);
    assert.equal(otherMetingCount, 0);
    assert.equal(isTrackSourceError(song), false);

    // 冷却期内再次调用 resolveSongUrl 直接本地退避，不继续发网络请求
    await assert.rejects(
      () => resolveSongUrl(makeNeteaseTrack('q-rate-limit-2', '99887767'), { refresh: true }),
      (err: unknown) => err instanceof TypeError,
    );
    assert.equal(metingUrlCount, 1);
    assert.equal(otherMetingCount, 0);
  } finally {
    setAnonymousAccess(false);
    resetSessionBootstrap();
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
    resetUrlRateLimitCooldown();
    clearSongUrlCache();
  }
});
