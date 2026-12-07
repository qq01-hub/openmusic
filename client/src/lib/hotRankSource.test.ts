import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HOT_RANK_SOURCE_STORAGE_KEY,
  readStoredHotRankSource,
  resolveEffectiveHotRankSource,
  writeStoredHotRankSource,
} from './hotRankSource';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test('热榜偏好完整记录并回读 网易 / 平台 / 本房精选 三项选择', () => {
  const storage = createMemoryStorage();
  assert.equal(readStoredHotRankSource(storage), 'netease');

  for (const choice of ['netease', 'platform', 'highlights'] as const) {
    writeStoredHotRankSource(choice, storage);
    assert.equal(storage.getItem(HOT_RANK_SOURCE_STORAGE_KEY), choice);
    assert.equal(readStoredHotRankSource(storage), choice);
  }

  storage.setItem(HOT_RANK_SOURCE_STORAGE_KEY, 'invalid');
  assert.equal(readStoredHotRankSource(storage), 'netease');
});

test('音源列表异步就绪或断线重连时自动恢复用户偏好的热榜，不永久卡在平台榜', () => {
  // 场景 1：用户偏好「网易」，首帧 sources 未加载（neteaseEnabled=false）暂显 platform，就绪后自动回到 netease
  assert.equal(
    resolveEffectiveHotRankSource('netease', { neteaseEnabled: false, hasRoom: true }),
    'platform',
  );
  assert.equal(
    resolveEffectiveHotRankSource('netease', { neteaseEnabled: true, hasRoom: true }),
    'netease',
  );

  // 场景 2：用户偏好「本房精选」，roomId 暂空时暂降级，进房/重连后自动回到 highlights
  assert.equal(
    resolveEffectiveHotRankSource('highlights', { neteaseEnabled: true, hasRoom: false }),
    'netease',
  );
  assert.equal(
    resolveEffectiveHotRankSource('highlights', { neteaseEnabled: true, hasRoom: true }),
    'highlights',
  );

  // 场景 3：用户明确选了「平台」，即使网易与房间均可用也保持在 platform
  assert.equal(
    resolveEffectiveHotRankSource('platform', { neteaseEnabled: true, hasRoom: true }),
    'platform',
  );
});
