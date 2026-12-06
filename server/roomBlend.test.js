import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFavoriteTasteProfile,
  clearUserFavoritesCache,
  findRoomFavoriteCoincidences,
  getCachedUserFavoritesEntry,
  invalidateUserFavoritesCache,
  normalizeArtistTokens,
  selectRoomBlendSong,
} from './roomBlend.js';
import {
  clearMemoryRoomHighlightsForTests,
  clearRoomHighlights,
  listRoomHighlights,
  recordRoomHighlightSignal,
  roomHighlightsKey,
} from './roomHighlights.js';
import {
  computeRandomMatchTasteBoost,
  computeRoomTasteMatch,
} from './lobbyTasteMatch.js';
import { _setRoomStorageClientForTests } from './roomStorage.js';
import { createFakeRedis } from './testFakeRedis.js';

const song = (id, name, artist, source = 'netease') => ({ id, source, name, artist });

test('normalizeArtistTokens splits multi-artist names and removes placeholders', () => {
  assert.deepEqual(normalizeArtistTokens('周杰伦 / 费玉清'), ['周杰伦', '费玉清']);
  assert.deepEqual(normalizeArtistTokens('Taylor Swift & Ed Sheeran'), ['taylor swift', 'ed sheeran']);
  assert.deepEqual(normalizeArtistTokens('未知歌手'), []);
});

test('selectRoomBlendSong prefers Tier 1 shared songs, then Tier 2 shared artists, then Tier 3 member rotation', () => {
  const sharedTrack = song('1', '晴天', '周杰伦');
  const sharedArtistTrack = song('2', '七里香', '周杰伦');
  const bobUnique = song('3', '富士山下', '陈奕迅');
  const aliceUnique = song('4', '稻香', '林俊杰');

  const buckets = [
    { userId: 'u1', nickname: '小明', favorites: [sharedTrack, aliceUnique] },
    { userId: 'u2', nickname: '小红', favorites: [sharedTrack, sharedArtistTrack, bobUnique] },
  ];

  // Tier 1: shared song
  const first = selectRoomBlendSong(buckets, { random: () => 0 });
  assert.equal(first?.song.id, '1');
  assert.equal(first?.matchKind, 'shared_song');
  assert.equal(first?.blendLabel, '房内 2 人共同收藏');

  // Tier 2: shared artist after shared song is played
  const second = selectRoomBlendSong(buckets, {
    playedKeys: new Set(['netease:1']),
    lastContributorId: 'u1',
    random: () => 0,
  });
  assert.equal(second?.song.id, '2');
  assert.equal(second?.matchKind, 'shared_artist');
  assert.match(second?.blendLabel || '', /共鸣歌手/);

  // Tier 3: rotates contributor fairly
  const third = selectRoomBlendSong(buckets, {
    playedKeys: new Set(['netease:1', 'netease:2']),
    lastContributorId: 'u2',
    random: () => 0,
  });
  assert.equal(third?.contributorId, 'u1');
  assert.equal(third?.song.id, '4');
  assert.equal(third?.blendLabel, '来自 小明 的收藏');
});

test('selectRoomBlendSong respects isAllowed filter and falls back cleanly when all played', () => {
  const s1 = song('1', 'A', '歌手甲');
  const s2 = song('2', 'B', '歌手乙');
  const buckets = [{ userId: 'u1', nickname: '甲', favorites: [s1, s2] }];

  const filtered = selectRoomBlendSong(buckets, {
    isAllowed: (item) => item.id !== '1',
    random: () => 0,
  });
  assert.equal(filtered?.song.id, '2');

  const cycled = selectRoomBlendSong(buckets, {
    currentSong: s1,
    playedKeys: new Set(['netease:1', 'netease:2']),
    random: () => 0,
  });
  assert.equal(cycled?.song.id, '2');
});

test('getCachedUserFavoritesEntry caches reads and invalidates cleanly on mutation', async () => {
  clearUserFavoritesCache();
  let loads = 0;
  const loader = async () => {
    loads += 1;
    return [song(String(loads), `歌${loads}`, '歌手')];
  };

  const first = await getCachedUserFavoritesEntry('u-cache', loader);
  const second = await getCachedUserFavoritesEntry('u-cache', loader);
  assert.equal(loads, 1);
  assert.equal(first.favorites[0].id, '1');
  assert.equal(second.favorites[0].id, '1');

  invalidateUserFavoritesCache('u-cache');
  const third = await getCachedUserFavoritesEntry('u-cache', loader);
  assert.equal(loads, 2);
  assert.equal(third.favorites[0].id, '2');
});

test('findRoomFavoriteCoincidences finds other online members who favorited the same song', async () => {
  clearUserFavoritesCache();
  const target = song('88', '夜曲', '周杰伦');
  const store = {
    u1: [target],
    u2: [target],
    u3: [song('99', '反方向的钟', '周杰伦')],
    u4: [target],
  };
  const users = [
    { id: 'u1', nickname: '自己', readOnly: false },
    { id: 'u2', nickname: '阿强', readOnly: false },
    { id: 'u3', nickname: '阿珍', readOnly: false },
    { id: 'u4', nickname: '电视屏', readOnly: true },
  ];

  const result = await findRoomFavoriteCoincidences(target, 'u1', users, async (uid) => store[uid] || []);
  assert.equal(result.count, 1);
  assert.deepEqual(result.nicknames, ['阿强']);
});

test('roomHighlights scores signals, dedupes per user, hides private userIds, and persists to Redis', async () => {
  const redis = createFakeRedis();
  _setRoomStorageClientForTests(redis);
  clearMemoryRoomHighlightsForTests();

  try {
    const a = song('10', '花海', '周杰伦');
    const b = song('11', '平凡之路', '朴树');

    await recordRoomHighlightSignal('ROOM1', a, 'complete');
    await recordRoomHighlightSignal('ROOM1', a, 'like', 'u1');
    await recordRoomHighlightSignal('ROOM1', a, 'like', 'u1'); // deduped
    await recordRoomHighlightSignal('ROOM1', a, 'favorite', 'u2');
    await recordRoomHighlightSignal('ROOM1', b, 'complete');
    await recordRoomHighlightSignal('ROOM1', b, 'dislike_skip', 'u3');

    const items = await listRoomHighlights('ROOM1', 10);
    assert.equal(items.length, 2);
    assert.equal(items[0].id, '10');
    assert.equal(items[0].playCount, 1);
    assert.equal(items[0].likeCount, 1);
    assert.equal(items[0].favoriteCount, 1);
    assert.equal(items[0].score, 10);
    assert.equal('likedUserIds' in items[0], false);
    assert.equal('favoritedUserIds' in items[0], false);
    assert.ok(redis.strings.has(roomHighlightsKey('ROOM1')));

    await clearRoomHighlights('ROOM1');
    assert.equal(redis.strings.has(roomHighlightsKey('ROOM1')), false);
    assert.deepEqual(await listRoomHighlights('ROOM1', 10), []);
  } finally {
    _setRoomStorageClientForTests(null);
    clearMemoryRoomHighlightsForTests();
  }
});

test('computeRoomTasteMatch enforces public-only privacy and ranks song/artist/taste overlaps', () => {
  const viewerProfile = buildFavoriteTasteProfile([
    song('1', '晴天', '周杰伦'),
    song('2', '七里香', '周杰伦'),
    song('3', '富士山下', '陈奕迅'),
  ]);

  // Private / locked rooms must never leak taste matches
  assert.equal(
    computeRoomTasteMatch(viewerProfile, {
      isPublicOpen: false,
      currentSong: song('1', '晴天', '周杰伦'),
      queue: [],
      memberProfiles: [viewerProfile],
    }),
    null,
  );

  const exactHit = computeRoomTasteMatch(viewerProfile, {
    isPublicOpen: true,
    currentSong: song('1', '晴天', '周杰伦'),
    queue: [],
    memberProfiles: [],
  });
  assert.equal(exactHit?.highlight, 'song');
  assert.equal(exactHit?.reason, '正在放你的收藏');
  assert.ok((exactHit?.score || 0) >= 82);
  assert.equal(computeRandomMatchTasteBoost(exactHit), 36);

  const artistHit = computeRoomTasteMatch(viewerProfile, {
    isPublicOpen: true,
    currentSong: song('55', '青花瓷', '周杰伦'),
    queue: [],
    memberProfiles: [],
  });
  assert.equal(artistHit?.highlight, 'artist');
  assert.equal(artistHit?.reason, '正在放你收藏的歌手');

  const tasteHit = computeRoomTasteMatch(viewerProfile, {
    isPublicOpen: true,
    currentSong: song('999', '无关曲', '陌生人'),
    queue: [],
    memberProfiles: [
      buildFavoriteTasteProfile([
        song('1', '晴天', '周杰伦'),
        song('3', '富士山下', '陈奕迅'),
      ]),
    ],
  });
  assert.equal(tasteHit?.highlight, 'taste');
  assert.match(tasteHit?.reason || '', /^口味重合 \d+%$/);
});
