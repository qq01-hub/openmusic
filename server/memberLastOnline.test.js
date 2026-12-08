import assert from 'node:assert/strict';
import test from 'node:test';
import {
  _setRoomStorageClientForTests,
  loadAllRoomsFromStorage,
} from './roomStorage.js';
import { createFakeRedis } from './testFakeRedis.js';
import {
  addUser,
  adminDestroyRoom,
  createRoom,
  flushAllPendingRoomPersists,
  prepareRoomBroadcast,
  prepareRoomPresence,
  removeUser,
  restoreRoomFromStorage,
  roomPresenceForViewer,
  roomUpdateForViewer,
  serializeRoomForViewer,
  setRoomMemberTier,
} from './roomManager.js';

test('贵宾上次在线时间：进房/离房记录、仅管理视角下发与快照持久化', async () => {
  const redis = createFakeRedis();
  _setRoomStorageClientForTests(redis);

  const ownerId = 'user_owner_01';
  const vipId = 'user_vip_0001';
  const guestId = 'user_guest_01';
  const created = await createRoom({ name: '贵宾在线测试房', creatorId: ownerId });
  const roomId = created.id;

  try {
    addUser(roomId, ownerId, '房主', { connectionId: 'conn_owner' });
    addUser(roomId, vipId, '真爱粉甲', { connectionId: 'conn_vip' });
    addUser(roomId, guestId, '路人乙', { connectionId: 'conn_guest' });

    const tierRes = setRoomMemberTier(roomId, ownerId, vipId, {
      badgeLabel: '真爱粉',
      badgeColor: '#f6d365',
    }, 'conn_owner');
    assert.equal(tierRes.error, undefined);

    const beforeLeave = serializeRoomForViewer(roomId, ownerId);
    assert.ok(beforeLeave.userLastOnlineAt?.[vipId] > 0, '房主进房快照应含贵宾最近在线时间');

    const guestBefore = serializeRoomForViewer(roomId, guestId);
    assert.equal(guestBefore.userLastOnlineAt, undefined, '普通成员不应收到 userLastOnlineAt');

    const joinAt = beforeLeave.userLastOnlineAt[vipId];
    await new Promise((resolve) => setTimeout(resolve, 15));
    removeUser(roomId, vipId, 'conn_vip');

    const ownerAfter = serializeRoomForViewer(roomId, ownerId);
    assert.ok(ownerAfter.userLastOnlineAt?.[vipId] >= joinAt, '离房后应刷新贵宾上次在线时间');

    const broadcast = prepareRoomBroadcast(roomId);
    assert.ok(roomUpdateForViewer(broadcast, ownerId).userLastOnlineAt?.[vipId] >= joinAt);
    assert.equal(roomUpdateForViewer(broadcast, guestId).userLastOnlineAt, undefined);

    const presence = prepareRoomPresence(roomId);
    assert.ok(roomPresenceForViewer(presence, ownerId).userLastOnlineAt?.[vipId] >= joinAt);
    assert.equal(roomPresenceForViewer(presence, guestId).userLastOnlineAt, undefined);

    await flushAllPendingRoomPersists();
    const storedRooms = await loadAllRoomsFromStorage();
    const stored = storedRooms.find((item) => item.id === roomId);
    assert.ok(stored?.userLastOnlineAt?.[vipId] >= joinAt, '持久化快照应写入 userLastOnlineAt');

    // 验证往返恢复后保留最新离房时间戳
    const restored = restoreRoomFromStorage(stored);
    assert.equal(restored.userLastOnlineAt.get(vipId), stored.userLastOnlineAt[vipId]);
  } finally {
    await flushAllPendingRoomPersists();
    adminDestroyRoom(roomId);
  }
});

test('旧 Redis 快照兼容：无 userLastOnlineAt 时自动从 ownerLastJoinedAtByUserId 回填贵宾上次在线时间', () => {
  const legacySeenAt = Date.now() - 25 * 86_400_000;
  const restored = restoreRoomFromStorage({
    id: 'LEGAC1',
    name: '历史老房',
    creatorId: 'user_owner_01',
    ownerLastJoinedAtByUserId: {
      user_owner_01: Date.now() - 1000,
      user_old_vip1: legacySeenAt,
    },
    userNicknames: {
      user_owner_01: '老房主',
      user_old_vip1: '老贵宾',
    },
    memberTiers: {
      user_old_vip1: {
        userId: 'user_old_vip1',
        badgeLabel: '殿堂',
        badgeColor: '#f6d365',
        borderStyleId: 'solid',
        borderColor: '#f6d365',
        assignedAt: legacySeenAt - 86_400_000,
      },
    },
    queue: [],
    current: null,
  });

  assert.equal(restored.userLastOnlineAt.get('user_old_vip1'), legacySeenAt);
});
