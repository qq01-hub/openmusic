import assert from 'node:assert/strict';
import test from 'node:test';
import { _setRoomStorageClientForTests } from './roomStorage.js';
import { createFakeRedis } from './testFakeRedis.js';
import {
  addToQueue,
  addUser,
  adminDestroyRoom,
  clearRoomUnfinishedSongsPrompt,
  createRoom,
  flushAllPendingRoomPersists,
  getRoomInternal,
  removeUser,
  restoreRoomFromStorage,
  reuseIdleOwnedRoom,
  snapshotRoomForStorage,
  sweepStaleEmptyRooms,
} from './roomManager.js';
import {
  MAX_UNFINISHED_SONGS,
  UNFINISHED_SONGS_KEY_PREFIX,
  UNFINISHED_SONGS_TTL_SEC,
  clearUnfinishedSongsForOwner,
  clearUnfinishedSongsIfMatches,
  extractUnfinishedSongsFromRoom,
  getUnfinishedSongsForOwner,
  migrateUnfinishedSongsForOwner,
  normalizeUnfinishedSong,
  replaceUnfinishedSongsForOwner,
  summarizeUnfinishedSongs,
} from './roomUnfinishedSongs.js';

test('extractUnfinishedSongsFromRoom：包含未播完当前曲与待播队列、去重并排除自动漫游曲', () => {
  const songs = extractUnfinishedSongsFromRoom({
    current: {
      id: '1001',
      source: 'netease',
      name: '晴天',
      artist: '周杰伦',
      requestedBy: '房主',
      requestedById: 'user_owner',
    },
    queue: [
      { id: '1001', source: 'netease', name: '晴天（重复）', artist: '周杰伦', requestedBy: '房主', requestedById: 'user_owner' },
      { id: '2002', source: 'tencent', name: '七里香', artist: '周杰伦', requestedBy: '听友A', requestedById: 'user_a', duration: 299000 },
      { id: '3003', source: 'netease', name: '云盘曲', artist: '歌手', requestedBy: '房主', requestedById: 'user_owner', isCloud: true },
    ],
  });

  assert.equal(songs.length, 3);
  assert.deepEqual(songs.map((s) => `${s.source}:${s.id}`), ['netease:1001', 'tencent:2002', 'netease:3003']);
  assert.equal(songs[2].isCloud, true);

  const randomOnly = extractUnfinishedSongsFromRoom({
    current: {
      queueId: 'random-abc',
      id: '9999',
      source: 'netease',
      name: '随机漫游歌',
      artist: '未知',
      requestedBy: '私人漫游',
      requestedById: '',
    },
    queue: [],
  });
  assert.deepEqual(randomOnly, []);
});

test('管理员销毁 / 房主手动销毁 / 自动销毁 / 空闲房复用均持久化未播完歌曲并在下次开房支持恢复与清除', async () => {
  const redis = createFakeRedis();
  _setRoomStorageClientForTests(redis);

  const accountId = 'acct_unfinished_01';
  const ownerId = 'user_unfinished_01';
  let roomAId = '';
  let roomBId = '';
  let roomCId = '';

  try {
    // 1. 管理员手动销毁：保存正在播的曲目 + 队列中未播完歌曲
    const roomA = await createRoom({ name: '老房间A', creatorId: ownerId, ownerAccountId: accountId });
    roomAId = roomA.id;
    addUser(roomAId, ownerId, '房主', { connectionId: 'conn_a' });
    await addToQueue(roomAId, { id: 's1', source: 'netease', name: '稻香', artist: '周杰伦' }, { id: ownerId, nickname: '房主' });
    await addToQueue(roomAId, { id: 's2', source: 'tencent', name: '夜曲', artist: '周杰伦' }, { id: ownerId, nickname: '房主' });
    await addToQueue(roomAId, { id: 's3', source: 'kugou', name: '花海', artist: '周杰伦' }, { id: ownerId, nickname: '房主' });

    const adminDestroyed = adminDestroyRoom(roomAId, { reason: 'admin_destroy' });
    assert.equal(adminDestroyed.success, true);

    const savedAfterAdmin = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    assert.ok(savedAfterAdmin);
    assert.equal(savedAfterAdmin.reason, 'admin_destroy');
    assert.equal(savedAfterAdmin.roomName, '老房间A');
    assert.deepEqual(savedAfterAdmin.songs.map((s) => `${s.source}:${s.id}`), ['netease:s1', 'tencent:s2', 'kugou:s3']);

    const summary = summarizeUnfinishedSongs(savedAfterAdmin);
    assert.equal(summary.count, 3);
    assert.equal(summary.preview.length, 3);

    // 2. 下一次开新房：新房带有恢复提示标记，支持持久化往返
    const roomB = await createRoom({ name: '新房间B', creatorId: ownerId, ownerAccountId: accountId });
    roomBId = roomB.id;
    const internalB = getRoomInternal(roomBId);
    assert.equal(internalB.offerUnfinishedSongsPrompt, true);
    const roundTrip = restoreRoomFromStorage(snapshotRoomForStorage(internalB));
    assert.equal(roundTrip.offerUnfinishedSongsPrompt, true);

    // 模拟选择恢复：重新加入队列并清除缓存
    addUser(roomBId, ownerId, '房主', { connectionId: 'conn_b' });
    for (const song of savedAfterAdmin.songs) {
      const added = await addToQueue(roomBId, song, { id: ownerId, nickname: '房主' }, { silentSystemMessage: true });
      assert.equal(added.error, undefined);
    }
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    clearRoomUnfinishedSongsPrompt(roomBId);

    assert.equal(await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId }), null);
    assert.equal(getRoomInternal(roomBId).offerUnfinishedSongsPrompt, false);
    assert.equal(getRoomInternal(roomBId).current?.id, 's1');
    assert.deepEqual(getRoomInternal(roomBId).queue.map((item) => item.id), ['s2', 's3']);

    // 3. 空房自动销毁（sweepStaleEmptyRooms）：保存未播完歌曲
    removeUser(roomBId, ownerId, 'conn_b');
    const staleB = getRoomInternal(roomBId);
    staleB.emptySince = Date.now() - 10 * 60 * 1000;
    staleB.destroyAt = Date.now() - 1000;
    sweepStaleEmptyRooms();
    assert.equal(getRoomInternal(roomBId), undefined, '过期空房应已自动销毁');

    const savedAfterAuto = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    assert.ok(savedAfterAuto);
    assert.equal(savedAfterAuto.reason, 'auto_destroy');
    assert.deepEqual(savedAfterAuto.songs.map((s) => s.id), ['s1', 's2', 's3']);

    // 4. 销毁一个空队列房间不得覆盖已保存的未播完缓存
    const roomC = await createRoom({ name: '空房间C', creatorId: ownerId, ownerAccountId: accountId });
    roomCId = roomC.id;
    adminDestroyRoom(roomCId, { reason: 'owner_destroy' });
    const preserved = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    assert.ok(preserved);
    assert.deepEqual(preserved.songs.map((s) => s.id), ['s1', 's2', 's3']);

    // 5. 选择不恢复并清除 -> 缓存立即清除
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    assert.equal(await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId }), null);

    // 6. 空闲自建房被复用前同样保存未播完歌曲
    const roomD = await createRoom({ name: '待复用房D', creatorId: ownerId, ownerAccountId: accountId });
    addUser(roomD.id, ownerId, '房主', { connectionId: 'conn_d' });
    await addToQueue(roomD.id, { id: 's9', source: 'netease', name: '兰亭序', artist: '周杰伦' }, { id: ownerId, nickname: '房主' });
    removeUser(roomD.id, ownerId, 'conn_d');
    await reuseIdleOwnedRoom(roomD.id, { name: '复用后的房D' });
    const savedAfterReuse = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    assert.ok(savedAfterReuse);
    assert.equal(savedAfterReuse.reason, 'room_reused');
    assert.deepEqual(savedAfterReuse.songs.map((s) => s.id), ['s9']);
    assert.equal(getRoomInternal(roomD.id).offerUnfinishedSongsPrompt, true);
    adminDestroyRoom(roomD.id);
  } finally {
    await flushAllPendingRoomPersists();
    if (roomAId) adminDestroyRoom(roomAId);
    if (roomBId) adminDestroyRoom(roomBId);
    if (roomCId) adminDestroyRoom(roomCId);
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  }
});

test('匿名游客房主未播完歌曲可在登录正式账户时迁移', async () => {
  const redis = createFakeRedis();
  _setRoomStorageClientForTests(redis);

  const guestId = 'guest_owner_99';
  const accountId = 'acct_migrated_99';
  const room = await createRoom({ name: '游客房', creatorId: guestId });
  try {
    addUser(room.id, guestId, '游客房主', { connectionId: 'conn_g' });
    await addToQueue(room.id, { id: 'g1', source: 'netease', name: '夜的第七章', artist: '周杰伦' }, { id: guestId, nickname: '游客房主' });
    adminDestroyRoom(room.id, { reason: 'owner_destroy' });

    const migrated = await migrateUnfinishedSongsForOwner(guestId, accountId);
    assert.equal(migrated, true);

    const byAccount = await getUnfinishedSongsForOwner({ ownerAccountId: accountId });
    assert.ok(byAccount);
    assert.deepEqual(byAccount.songs.map((s) => s.id), ['g1']);
    assert.equal(await getUnfinishedSongsForOwner({ creatorId: guestId }), null);
  } finally {
    await flushAllPendingRoomPersists();
    adminDestroyRoom(room.id);
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: guestId });
  }
});

test('销毁房间未播完歌曲保存上限严格为 15 天，超期记录读取时自动失效清理且迁移不延长上限', async () => {
  assert.equal(UNFINISHED_SONGS_TTL_SEC, 15 * 24 * 60 * 60);

  const redis = createFakeRedis();
  const recordedEx = new Map();
  const rawSet = redis.set.bind(redis);
  redis.set = async (key, value, options) => {
    if (options?.EX !== undefined) recordedEx.set(key, options.EX);
    return rawSet(key, value, options);
  };
  _setRoomStorageClientForTests(redis);

  const ownerId = 'user_ttl_owner_01';
  const accountId = 'acct_ttl_owner_01';
  const room = await createRoom({ name: '有效期测试房', creatorId: ownerId, ownerAccountId: accountId });
  try {
    addUser(room.id, ownerId, '房主', { connectionId: 'conn_ttl' });
    await addToQueue(room.id, { id: 't1', source: 'netease', name: '以父之名', artist: '周杰伦' }, { id: ownerId, nickname: '房主' });
    adminDestroyRoom(room.id, { reason: 'owner_destroy' });

    const saved = await getUnfinishedSongsForOwner({ ownerAccountId: accountId });
    assert.ok(saved);
    const acctKey = `${UNFINISHED_SONGS_KEY_PREFIX}acct:${accountId}`;
    assert.equal(recordedEx.get(acctKey), 15 * 24 * 60 * 60);

    // 超过 15 天的历史缓存读取时必须视为过期并立即清理
    await rawSet(acctKey, JSON.stringify({
      ...saved,
      savedAt: Date.now() - (15 * 24 * 60 * 60 * 1000 + 60_000),
    }));
    assert.equal(await getUnfinishedSongsForOwner({ ownerAccountId: accountId }), null);
    assert.equal(await redis.get(acctKey), null);

    // 游客缓存已保存 10 天时迁移到账户，剩余 TTL 不得重新拉长回 15 天
    const guestId = 'guest_ttl_02';
    const targetAcct = 'acct_ttl_02';
    const guestKey = `${UNFINISHED_SONGS_KEY_PREFIX}user:${guestId}`;
    const targetKey = `${UNFINISHED_SONGS_KEY_PREFIX}acct:${targetAcct}`;
    await rawSet(guestKey, JSON.stringify({
      v: 1,
      savedAt: Date.now() - 10 * 24 * 60 * 60 * 1000,
      roomId: 'ROOM99',
      roomName: '旧游客房',
      reason: 'auto_destroy',
      songs: [{ id: 'g9', source: 'netease', name: '晴天', artist: '周杰伦' }],
    }));
    const migrated = await migrateUnfinishedSongsForOwner(guestId, targetAcct);
    assert.equal(migrated, true);
    const migratedEx = recordedEx.get(targetKey);
    assert.ok(migratedEx > 4 * 24 * 60 * 60 && migratedEx <= 5 * 24 * 60 * 60 + 5, `迁移后剩余 TTL 应约为 5 天，实际为 ${migratedEx}`);
  } finally {
    await flushAllPendingRoomPersists();
    adminDestroyRoom(room.id);
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  }
});

test('满 500 队列加 1 首在播（共 501 首）销毁完整归档且部分恢复后保留剩余曲目与原 TTL', async () => {
  assert.equal(MAX_UNFINISHED_SONGS, 501);
  const redis = createFakeRedis();
  const recordedEx = new Map();
  const rawSet = redis.set.bind(redis);
  redis.set = async (key, value, options) => {
    if (options?.EX !== undefined) recordedEx.set(key, options.EX);
    return rawSet(key, value, options);
  };
  _setRoomStorageClientForTests(redis);

  const ownerId = 'owner_full_501';
  const accountId = 'acct_full_501';
  const roomObj = {
    id: 'FULL501',
    name: '满队房',
    creatorId: ownerId,
    ownerAccountId: accountId,
    current: { id: 'cur_0', source: 'netease', name: '在播曲', artist: '歌手', requestedBy: '房主', requestedById: ownerId },
    queue: Array.from({ length: 500 }, (_, i) => ({
      id: `q_${i + 1}`,
      source: 'netease',
      name: `待播 ${i + 1}`,
      artist: '歌手',
      requestedBy: '房主',
      requestedById: ownerId,
    })),
  };

  const extracted = extractUnfinishedSongsFromRoom(roomObj);
  assert.equal(extracted.length, 501);
  assert.equal(extracted[0].id, 'cur_0');
  assert.equal(extracted[500].id, 'q_500');

  try {
    const savedAt = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const partial = await replaceUnfinishedSongsForOwner(
      { ownerAccountId: accountId, creatorId: ownerId },
      { savedAt, roomId: 'FULL501', roomName: '满队房', reason: 'owner_destroy' },
      extracted.slice(100),
    );
    assert.equal(partial.saved, true);
    assert.equal(partial.count, 401);

    const readBack = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
    assert.ok(readBack);
    assert.equal(readBack.songs.length, 401);
    assert.equal(readBack.songs[0].id, 'q_100');
    assert.equal(readBack.songs[400].id, 'q_500');

    const acctKey = `${UNFINISHED_SONGS_KEY_PREFIX}acct:${accountId}`;
    const ex = recordedEx.get(acctKey);
    assert.ok(ex > 11 * 24 * 60 * 60 && ex <= 12 * 24 * 60 * 60 + 5, `剩余 TTL 应保持约 12 天，实际 ${ex}`);
  } finally {
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  }
});

test('并发恢复 CAS 防旧快照复活或覆盖新记录，且写入失败不泄漏 unhandledRejection，短曲时长不被放大', async () => {
  const redis = createFakeRedis();
  _setRoomStorageClientForTests(redis);

  const ownerId = 'owner_cas_01';
  const accountId = 'acct_cas_01';
  const acctKey = `${UNFINISHED_SONGS_KEY_PREFIX}acct:${accountId}`;

  // 1. 短曲 5000ms（5 秒）必须原样保留毫秒，不得被放大 1000 倍
  const shortNorm = normalizeUnfinishedSong({ id: 'short_5s', source: 'netease', name: '前奏', artist: '歌手', duration: 5000 });
  assert.equal(shortNorm?.duration, 5000);
  const legacySec = normalizeUnfinishedSong({ id: 'legacy_269s', source: 'netease', name: '旧曲', artist: '歌手', duration: 269 });
  assert.equal(legacySec?.duration, 269000);

  // 2. A 读取旧快照后，B 点击不恢复清空记录 -> A 的 requireMatch 部分写回不得复活旧记录
  const initialRecord = {
    v: 1,
    savedAt: Date.now() - 10_000,
    roomId: 'ROOMA',
    roomName: '房A',
    reason: 'owner_destroy',
    songs: [
      { id: 's1', source: 'netease', name: '歌1', artist: '歌手' },
      { id: 's2', source: 'netease', name: '歌2', artist: '歌手' },
    ],
  };
  await redis.set(acctKey, JSON.stringify(initialRecord));
  const snapA = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  assert.ok(snapA);

  await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  const resurrected = await replaceUnfinishedSongsForOwner(
    { ownerAccountId: accountId, creatorId: ownerId },
    snapA,
    snapA.songs.slice(1),
    { requireMatch: true },
  );
  assert.equal(resurrected.saved, false);
  assert.equal(resurrected.stale, true);
  assert.equal(resurrected.replacedByNewer, false);
  assert.equal(await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId }), null);

  // 3. A 读取旧快照后，另一个新房间销毁写入更新记录 -> A 的 clearIfMatches 与 requireMatch 写回均不得破坏新记录
  await redis.set(acctKey, JSON.stringify(initialRecord));
  const snapOld = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  const newerRecord = {
    v: 1,
    savedAt: Date.now(),
    roomId: 'ROOMB',
    roomName: '新房B',
    reason: 'owner_destroy',
    songs: [{ id: 'new_1', source: 'tencent', name: '新歌', artist: '歌手' }],
  };
  await redis.set(acctKey, JSON.stringify(newerRecord));

  const staleReplace = await replaceUnfinishedSongsForOwner(
    { ownerAccountId: accountId, creatorId: ownerId },
    snapOld,
    snapOld.songs.slice(1),
    { requireMatch: true },
  );
  assert.equal(staleReplace.saved, false);
  assert.equal(staleReplace.replacedByNewer, true);

  const staleClear = await clearUnfinishedSongsIfMatches({ ownerAccountId: accountId, creatorId: ownerId }, snapOld);
  assert.equal(staleClear.cleared, false);
  assert.equal(staleClear.replacedByNewer, true);

  const intact = await getUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  assert.equal(intact?.roomId, 'ROOMB');
  assert.deepEqual(intact?.songs.map((s) => s.id), ['new_1']);

  // 4. Redis SET 抛错时调用方捕获拒绝，进程不得触发 unhandledRejection
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const origSet = redis.set.bind(redis);
  redis.set = async () => {
    throw new Error('simulated redis write failure');
  };
  try {
    await assert.rejects(
      () => replaceUnfinishedSongsForOwner(
        { ownerAccountId: accountId, creatorId: ownerId },
        intact,
        intact.songs,
        { requireMatch: true },
      ),
      /simulated redis write failure/,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(unhandled.length, 0, '不得产生未处理的 Promise 拒绝');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    redis.set = origSet;
    await clearUnfinishedSongsForOwner({ ownerAccountId: accountId, creatorId: ownerId });
  }
});
