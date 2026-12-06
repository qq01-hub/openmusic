import { favoriteSongKey } from './favoritesSync.js';

const USER_FAVORITES_CACHE_TTL_MS = 30_000;
const USER_FAVORITES_CACHE_MAX = 500;
const UNKNOWN_ARTIST_TOKENS = new Set(['未知歌手', 'unknown', 'unknown artist', 'various artists', '群星']);

/** 非权威短 TTL 内存加速缓存；任何收藏变更必须立即失效，以 Redis 为唯一权威源 */
const userFavoritesCache = new Map();

export function normalizeArtistTokens(artist) {
  const raw = String(artist || '').trim();
  if (!raw) return [];
  const parts = raw
    .split(/\s*(?:\/|&|、|,|，|;|\bfeat\.?\b|\bft\.?\b|×|x\s+)\s*/iu)
    .map((part) => part.trim().normalize('NFKC').toLowerCase())
    .filter((token) => token.length >= 1 && !UNKNOWN_ARTIST_TOKENS.has(token));
  return [...new Set(parts)];
}

export function buildFavoriteTasteProfile(favorites) {
  const songKeys = new Set();
  const artistTokens = new Set();
  const list = Array.isArray(favorites) ? favorites : [];
  for (const song of list) {
    const key = favoriteSongKey(song);
    if (key) songKeys.add(key);
    for (const token of normalizeArtistTokens(song?.artist)) {
      artistTokens.add(token);
    }
  }
  return {
    songKeys,
    artistTokens,
    songCount: songKeys.size,
  };
}

function pruneCacheIfNeeded(now) {
  if (userFavoritesCache.size < USER_FAVORITES_CACHE_MAX) return;
  for (const [key, entry] of userFavoritesCache.entries()) {
    if (entry.expiresAt <= now) userFavoritesCache.delete(key);
  }
  while (userFavoritesCache.size >= USER_FAVORITES_CACHE_MAX) {
    const oldestKey = userFavoritesCache.keys().next().value;
    if (oldestKey === undefined) break;
    userFavoritesCache.delete(oldestKey);
  }
}

export async function getCachedUserFavoritesEntry(userId, loader) {
  const id = String(userId || '').trim();
  if (!id || typeof loader !== 'function') {
    return { favorites: [], profile: buildFavoriteTasteProfile([]) };
  }
  const now = Date.now();
  const existing = userFavoritesCache.get(id);
  if (existing && existing.expiresAt > now) {
    return existing.value;
  }
  const favorites = await loader(id);
  const safeList = Array.isArray(favorites) ? favorites : [];
  const value = {
    favorites: safeList,
    profile: buildFavoriteTasteProfile(safeList),
  };
  pruneCacheIfNeeded(now);
  userFavoritesCache.set(id, { value, expiresAt: now + USER_FAVORITES_CACHE_TTL_MS });
  return value;
}

export function invalidateUserFavoritesCache(userId) {
  const id = String(userId || '').trim();
  if (!id) return;
  userFavoritesCache.delete(id);
}

export function clearUserFavoritesCache() {
  userFavoritesCache.clear();
}

function pickRandomItem(items, random = Math.random) {
  if (!items.length) return null;
  const idx = Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)));
  return items[idx];
}

function pickWeightedItem(entries, random = Math.random) {
  if (!entries.length) return null;
  const total = entries.reduce((sum, entry) => sum + Math.max(0.01, Number(entry.weight) || 1), 0);
  let cursor = random() * total;
  for (const entry of entries) {
    cursor -= Math.max(0.01, Number(entry.weight) || 1);
    if (cursor <= 0) return entry;
  }
  return entries[entries.length - 1];
}

function safeNickname(nickname) {
  const clean = String(nickname || '').trim().slice(0, 20);
  return clean || '房友';
}

function rotateMemberBuckets(buckets, lastContributorId) {
  if (buckets.length <= 1 || !lastContributorId) return buckets;
  const idx = buckets.findIndex((bucket) => bucket.userId === lastContributorId);
  if (idx < 0) return buckets;
  return [...buckets.slice(idx + 1), ...buckets.slice(0, idx + 1)];
}

/**
 * 全房实时合拍选歌（0 Token，纯集合交集 + 歌手共鸣 + 成员轮换）。
 *
 * 优先级：
 * 1. 房内 >= 2 位在线成员共同收藏的歌曲（按重合人数加权）
 * 2. 房内 >= 2 位在线成员共同收藏过的歌手的歌曲（按贡献者轮换）
 * 3. 按在线成员轮流从各自私藏中抽取
 */
export function selectRoomBlendSong(memberBuckets, options = {}) {
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const currentKey = options.currentSong ? favoriteSongKey(options.currentSong) : '';
  const playedKeys = options.playedKeys instanceof Set ? options.playedKeys : new Set();
  const isAllowed = typeof options.isAllowed === 'function' ? options.isAllowed : () => true;
  const lastContributorId = String(options.lastContributorId || '').trim();

  const normalizedBuckets = [];
  for (const raw of Array.isArray(memberBuckets) ? memberBuckets : []) {
    const userId = String(raw?.userId || '').trim();
    if (!userId) continue;
    const nickname = safeNickname(raw?.nickname);
    const seen = new Set();
    const songs = [];
    for (const song of Array.isArray(raw?.favorites) ? raw.favorites : []) {
      const key = favoriteSongKey(song);
      if (!key || seen.has(key) || !isAllowed(song)) continue;
      seen.add(key);
      songs.push(song);
    }
    if (songs.length > 0) {
      normalizedBuckets.push({ userId, nickname, songs });
    }
  }

  if (normalizedBuckets.length === 0) return null;

  const pickWithPlayedFallback = (candidates) => {
    const notCurrent = candidates.filter((item) => item.key !== currentKey);
    const unplayed = notCurrent.filter((item) => !playedKeys.has(item.key));
    if (unplayed.length > 0) return unplayed;
    if (notCurrent.length > 0) return notCurrent;
    return candidates;
  };

  // Tier 1：房内 >= 2 人共同收藏的曲目
  if (normalizedBuckets.length >= 2) {
    const songOwners = new Map();
    for (const bucket of normalizedBuckets) {
      for (const song of bucket.songs) {
        const key = favoriteSongKey(song);
        let entry = songOwners.get(key);
        if (!entry) {
          entry = { key, song, owners: [] };
          songOwners.set(key, entry);
        }
        entry.owners.push({ userId: bucket.userId, nickname: bucket.nickname });
      }
    }

    const sharedSongs = Array.from(songOwners.values()).filter((entry) => entry.owners.length >= 2);
    if (sharedSongs.length > 0) {
      const unplayedShared = sharedSongs.filter((entry) => entry.key !== currentKey && !playedKeys.has(entry.key));
      if (unplayedShared.length > 0) {
        const chosen = pickWeightedItem(
          unplayedShared.map((entry) => ({ ...entry, weight: entry.owners.length ** 2 })),
          random,
        );
        if (chosen) {
          const contributor = chosen.owners.find((o) => o.userId !== lastContributorId) || chosen.owners[0];
          return {
            song: chosen.song,
            contributorId: contributor.userId,
            contributorNickname: contributor.nickname,
            matchKind: 'shared_song',
            matchCount: chosen.owners.length,
            blendLabel: `房内 ${chosen.owners.length} 人共同收藏`,
          };
        }
      }
    }

    // Tier 2：房内 >= 2 人收藏中重合的歌手
    const artistOwners = new Map();
    for (const bucket of normalizedBuckets) {
      const seenArtists = new Set();
      for (const song of bucket.songs) {
        for (const token of normalizeArtistTokens(song.artist)) {
          if (seenArtists.has(token)) continue;
          seenArtists.add(token);
          artistOwners.set(token, (artistOwners.get(token) || 0) + 1);
        }
      }
    }
    const sharedArtists = new Set(
      Array.from(artistOwners.entries())
        .filter(([, count]) => count >= 2)
        .map(([token]) => token),
    );

    if (sharedArtists.size > 0) {
      const rotated = rotateMemberBuckets(normalizedBuckets, lastContributorId);
      for (const bucket of rotated) {
        const artistMatches = bucket.songs
          .map((song) => ({ key: favoriteSongKey(song), song }))
          .filter((entry) => entry.key !== currentKey && !playedKeys.has(entry.key)
            && normalizeArtistTokens(entry.song.artist).some((token) => sharedArtists.has(token)));
        if (artistMatches.length > 0) {
          const picked = pickRandomItem(artistMatches, random);
          if (picked) {
            return {
              song: picked.song,
              contributorId: bucket.userId,
              contributorNickname: bucket.nickname,
              matchKind: 'shared_artist',
              matchCount: 2,
              blendLabel: `共鸣歌手 · 来自 ${bucket.nickname} 收藏`,
            };
          }
        }
      }
    }
  }

  // Tier 3：按在线成员轮流从私藏中抽取
  const rotated = rotateMemberBuckets(normalizedBuckets, lastContributorId);
  for (const bucket of rotated) {
    const candidates = bucket.songs.map((song) => ({ key: favoriteSongKey(song), song }));
    const unplayed = candidates.filter((entry) => entry.key !== currentKey && !playedKeys.has(entry.key));
    if (unplayed.length > 0) {
      const picked = pickRandomItem(unplayed, random);
      if (picked) {
        return {
          song: picked.song,
          contributorId: bucket.userId,
          contributorNickname: bucket.nickname,
          matchKind: 'member_favorite',
          matchCount: 1,
          blendLabel: `来自 ${bucket.nickname} 的收藏`,
        };
      }
    }
  }

  // 所有曲目都刚播过一轮时：轮换成员并尽量避开当前曲
  const fallbackBucket = rotated[0];
  const fallbackPool = pickWithPlayedFallback(
    fallbackBucket.songs.map((song) => ({ key: favoriteSongKey(song), song })),
  );
  const fallbackPicked = pickRandomItem(fallbackPool, random);
  if (!fallbackPicked) return null;
  return {
    song: fallbackPicked.song,
    contributorId: fallbackBucket.userId,
    contributorNickname: fallbackBucket.nickname,
    matchKind: 'member_favorite',
    matchCount: 1,
    blendLabel: `来自 ${fallbackBucket.nickname} 的收藏`,
  };
}

/**
 * 零打字同频检测：查询房间内其他在线成员是否也收藏了同一首歌（0 Token）。
 */
export async function findRoomFavoriteCoincidences(song, actorId, onlineUsers, loadFavorites) {
  const targetKey = favoriteSongKey(song);
  const selfId = String(actorId || '').trim();
  if (!targetKey || !Array.isArray(onlineUsers) || onlineUsers.length <= 1) {
    return { count: 0, nicknames: [] };
  }

  const others = onlineUsers
    .filter((u) => u && !u.readOnly && String(u.id || '').trim() && String(u.id).trim() !== selfId)
    .slice(0, 40);
  if (others.length === 0) return { count: 0, nicknames: [] };

  const entries = await Promise.all(
    others.map(async (member) => {
      try {
        const cached = await getCachedUserFavoritesEntry(member.id, loadFavorites);
        return cached.profile.songKeys.has(targetKey) ? safeNickname(member.nickname) : null;
      } catch {
        return null;
      }
    }),
  );

  const matched = entries.filter(Boolean);
  return {
    count: matched.length,
    nicknames: matched.slice(0, 3),
  };
}
