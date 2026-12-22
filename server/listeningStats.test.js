import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeRedis } from './testFakeRedis.js';
import { _setRoomStorageClientForTests } from './roomStorage.js';
import {
  _resetListeningStatsForTests,
  clearSocketListening,
  flushListeningStats,
  formatBeijingDayKey,
  getRoomListeningCardStats,
  recordListeningHeartbeat,
  recordUserSongRequest,
  sampleListeningTick,
} from './listeningStats.js';

function withFakeRedis(fn) {
  return async () => {
    const fake = createFakeRedis();
    _setRoomStorageClientForTests(fake);
    _resetListeningStatsForTests();
    try {
      await fn(fake);
    } finally {
      _resetListeningStatsForTests();
      _setRoomStorageClientForTests(null);
    }
  };
}

test('listeningStats: 多设备去重、房间时长与个人时长隔离、满 30 秒计次不重复', withFakeRedis(async () => {
  const baseMs = Date.parse('2026-12-22T12:00:00+08:00');
  const song = {
    queueId: 'q-1',
    id: '1001',
    source: 'netease',
    name: '晴天',
    artist: '周杰伦',
    duration: 269000,
  };
  const getRoomState = (rid) => (rid === 'ROOM1' ? { isPlaying: true, current: song } : null);

  // 用户 A 开 2 台设备，用户 B 开 1 台设备 -> 同时在听峰值应为 2，房间与个人各计 1 份时长
  for (let i = 0; i < 7; i += 1) {
    const now = baseMs + i * 5000;
    recordListeningHeartbeat({ socketId: 's-a1', roomId: 'ROOM1', userId: 'user-a', playing: true, queueId: 'q-1', nowMs: now });
    recordListeningHeartbeat({ socketId: 's-a2', roomId: 'ROOM1', userId: 'user-a', playing: true, queueId: 'q-1', nowMs: now });
    recordListeningHeartbeat({ socketId: 's-b1', roomId: 'ROOM1', userId: 'user-b', playing: true, queueId: 'q-1', nowMs: now });
    await sampleListeningTick(getRoomState, 5, now);
  }

  // 用户 B 停播，仅用户 A 再听 15 秒（同一轮不再重复计次）
  clearSocketListening('s-b1');
  for (let i = 7; i < 10; i += 1) {
    const now = baseMs + i * 5000;
    recordListeningHeartbeat({ socketId: 's-a1', roomId: 'ROOM1', userId: 'user-a', playing: true, queueId: 'q-1', nowMs: now });
    await sampleListeningTick(getRoomState, 5, now);
  }

  await recordUserSongRequest('ROOM1', 'user-a', 3, baseMs + 50_000);

  const cardA = await getRoomListeningCardStats('ROOM1', 'user-a', baseMs + 50_000);
  const todayA = cardA.periods[0];
  assert.equal(todayA.id, 'today');
  assert.equal(todayA.peak, 2);
  assert.equal(todayA.peakMoment, '12:00');
  assert.equal(todayA.room.durationSec, 50);
  assert.equal(todayA.room.playCount, 1);
  assert.equal(todayA.room.listenerCount, 2);
  assert.deepEqual(todayA.room.topSong, { name: '晴天', artist: '周杰伦', count: 1 });

  assert.equal(todayA.me.durationSec, 50);
  assert.equal(todayA.me.listenCount, 1);
  assert.equal(todayA.me.uniqueSongCount, 1);
  assert.equal(todayA.me.requestedCount, 3);
  assert.equal(todayA.me.activeDayCount, 1);
  assert.deepEqual(todayA.me.topSong, { name: '晴天', artist: '周杰伦', count: 1 });

  // 个人卡隔离：用户 B 只看到自己的 35 秒与 0 点歌
  const cardB = await getRoomListeningCardStats('ROOM1', 'user-b', baseMs + 50_000);
  assert.equal(cardB.periods[0].me.durationSec, 35);
  assert.equal(cardB.periods[0].me.requestedCount, 0);
  assert.equal(cardB.periods[0].me.listenCount, 1);
}));

test('listeningStats: 短曲完整播完计次、暂停不计、Redis 落盘与重启恢复', withFakeRedis(async () => {
  const day1Ms = Date.parse('2026-12-21T21:30:00+08:00');
  const day2Ms = Date.parse('2026-12-22T10:15:00+08:00');
  const shortSong = {
    queueId: 'q-short',
    id: '2002',
    source: 'netease',
    name: '序曲',
    artist: '乐队',
    duration: 15000, // 15秒短曲，阈值 12 秒
  };

  // 暂停态不计时
  recordListeningHeartbeat({ socketId: 's1', roomId: 'R2', userId: 'u1', playing: true, queueId: 'q-short', nowMs: day1Ms });
  await sampleListeningTick(() => ({ isPlaying: false, current: shortSong }), 5, day1Ms);

  // 正常播 3 个 tick（15 秒 >= 12 秒），应计 1 次
  for (let i = 0; i < 3; i += 1) {
    const t = day1Ms + (i + 1) * 5000;
    recordListeningHeartbeat({ socketId: 's1', roomId: 'R2', userId: 'u1', playing: true, queueId: 'q-short', nowMs: t });
    await sampleListeningTick(() => ({ isPlaying: true, current: shortSong }), 5, t);
  }

  await flushListeningStats();
  // 模拟服务重启：清空内存缓存，从 Redis 恢复
  _resetListeningStatsForTests();

  const stats = await getRoomListeningCardStats('R2', 'u1', day2Ms);
  assert.equal(formatBeijingDayKey(day1Ms), '2026-12-21');
  const yesterday = stats.periods.find((p) => p.id === 'yesterday');
  const sevenDays = stats.periods.find((p) => p.id === '7d');
  const total = stats.periods.find((p) => p.id === 'total');

  assert.equal(yesterday.room.durationSec, 15);
  assert.equal(yesterday.room.playCount, 1);
  assert.equal(yesterday.me.listenCount, 1);
  assert.equal(sevenDays.room.playCount, 1);
  assert.equal(total.room.durationSec, 15);
  assert.equal(total.me.activeDayCount, 1);
}));
