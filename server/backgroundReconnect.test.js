import assert from 'node:assert/strict';
import test from 'node:test';
import { _setRoomStorageClientForTests } from './roomStorage.js';
import { createFakeRedis } from './testFakeRedis.js';
import {
  addToQueue,
  addUser,
  adminDestroyRoom,
  createRoom,
  getRoomInternal,
  removeUser,
  setPlaying,
} from './roomManager.js';
import { getSocketEventRatePolicy } from './socketRateLimiter.js';

test('被动断线导致空房冻结后，原成员在宽限窗内 rejoin 自动恢复播放', async () => {
  _setRoomStorageClientForTests(createFakeRedis());

  const ownerId = 'user_bg_owner1';
  const created = await createRoom({ name: '后台断联续播测试房', creatorId: ownerId });
  const roomId = created.id;

  try {
    addUser(roomId, ownerId, '房主', { connectionId: 'conn_1' });
    const addRes = await addToQueue(roomId, {
      id: '10001',
      source: 'netease',
      name: '测试曲目',
      artist: '测试歌手',
      duration: 210_000,
    }, { id: ownerId, nickname: '房主' }, { connectionId: 'conn_1' });
    assert.equal(addRes.error, undefined);

    const internalBefore = getRoomInternal(roomId);
    assert.equal(internalBefore.isPlaying, true);
    assert.ok(internalBefore.current);

    // 模拟手机锁屏/切后台被动断线
    const removed = removeUser(roomId, ownerId, 'conn_1', { reason: 'disconnect' });
    assert.equal(removed.empty, true);
    assert.equal(internalBefore.isPlaying, false, '空房后应先暂停冻结');
    assert.ok(internalBefore.emptyDisconnectResumeUntil > Date.now(), '应记录被动断线短窗恢复截止时间');

    // 原成员通过自动重连 rejoin 回到房间 -> 自动恢复播放
    const rejoined = addUser(roomId, ownerId, '房主', {
      connectionId: 'conn_2',
      rejoin: true,
    });
    assert.equal(rejoined.isPlaying, true, '宽限窗内 rejoin 应自动恢复播放');
    assert.ok(internalBefore.startedAt > 0, '恢复播放后应重建 startedAt');
    assert.equal(internalBefore.emptyDisconnectResumeUntil, 0, '恢复后应清空一次性自动续播标记');
  } finally {
    adminDestroyRoom(roomId);
  }
});

test('主动离房或主动暂停后，rejoin 不会误恢复播放', async () => {
  _setRoomStorageClientForTests(createFakeRedis());

  const ownerId = 'user_bg_owner2';
  const created = await createRoom({ name: '主动退房不续播测试', creatorId: ownerId });
  const roomId = created.id;

  try {
    addUser(roomId, ownerId, '房主', { connectionId: 'conn_1' });
    await addToQueue(roomId, {
      id: '10002',
      source: 'netease',
      name: '测试曲目二',
      artist: '测试歌手',
      duration: 180_000,
    }, { id: ownerId, nickname: '房主' }, { connectionId: 'conn_1' });

    // 1. 主动 leave_room 退出空房
    removeUser(roomId, ownerId, 'conn_1', { reason: 'leave' });
    const afterLeaveRejoin = addUser(roomId, ownerId, '房主', {
      connectionId: 'conn_2',
      rejoin: true,
    });
    assert.equal(afterLeaveRejoin.isPlaying, false, '主动退出后重连不应自动开播');

    // 2. 房主恢复播放后再手动暂停，然后被动断线
    setPlaying(roomId, ownerId, true, 'conn_2');
    setPlaying(roomId, ownerId, false, 'conn_2');
    removeUser(roomId, ownerId, 'conn_2', { reason: 'disconnect' });
    const afterPausedDisconnect = addUser(roomId, ownerId, '房主', {
      connectionId: 'conn_3',
      rejoin: true,
    });
    assert.equal(afterPausedDisconnect.isPlaying, false, '断线前原本暂停的房间重连后应维持暂停');

    // 3. 断线冻结但超过宽限窗后，rejoin 不再自动续播
    setPlaying(roomId, ownerId, true, 'conn_3');
    removeUser(roomId, ownerId, 'conn_3', { reason: 'disconnect' });
    const internal = getRoomInternal(roomId);
    internal.emptyDisconnectResumeUntil = Date.now() - 1000;
    const afterExpired = addUser(roomId, ownerId, '房主', {
      connectionId: 'conn_4',
      rejoin: true,
    });
    assert.equal(afterExpired.isPlaying, false, '超出恢复窗口后 rejoin 不应自动续播');
  } finally {
    adminDestroyRoom(roomId);
  }
});

test('client_ping 事件已配置合理的限流策略', () => {
  const policy = getSocketEventRatePolicy('client_ping');
  assert.ok(policy, 'client_ping 必须受限流保护');
  assert.equal(policy.windowMs, 60_000);
  assert.ok(policy.max >= 30 && policy.max <= 120);
});
