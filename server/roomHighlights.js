import { getRedisClient, roomHighlightsKey } from './roomStorage.js';
import { favoriteSongKey } from './favoritesSync.js';
import { createLogger } from './logger.js';

const log = createLogger('room-highlights');

const ROOM_HIGHLIGHTS_TTL_SEC = 14 * 24 * 60 * 60;
const MAX_HIGHLIGHT_ITEMS = 40;
const MAX_TRACKED_USERS_PER_SONG = 32;
const MAX_MEMORY_ROOMS = 200;

const memoryHighlights = new Map();

export { roomHighlightsKey };

function normalizeHighlightSong(song) {
  const id = String(song?.id || '').trim();
  const source = String(song?.source || 'netease').trim();
  const name = String(song?.name || '').trim();
  if (!id || !name) return null;
  const duration = Number(song?.duration);
  return {
    id: id.slice(0, 128),
    source: ['netease', 'tencent', 'kugou', 'qishui'].includes(source) ? source : 'netease',
    name: name.slice(0, 160),
    artist: String(song?.artist || '未知歌手').trim().slice(0, 160) || '未知歌手',
    ...(song?.album ? { album: String(song.album).trim().slice(0, 160) } : {}),
    ...(song?.pic ? { pic: String(song.pic).trim().slice(0, 2048) } : {}),
    ...(Number.isFinite(duration) && duration > 0 ? { duration: Math.round(duration) } : {}),
  };
}

function computeScore(entry) {
  const plays = Math.max(0, Number(entry.playCount) || 0);
  const likes = Math.max(0, Number(entry.likeCount) || 0);
  const favs = Math.max(0, Number(entry.favoriteCount) || 0);
  const skips = Math.max(0, Number(entry.skipCount) || 0);
  return Math.max(0, plays * 2 + likes * 3 + favs * 5 - skips * 4);
}

function sortAndTrimEntries(entries) {
  return entries
    .map((entry) => ({ ...entry, score: computeScore(entry) }))
    .filter((entry) => entry.score > 0 || entry.favoriteCount > 0 || entry.likeCount > 0 || entry.playCount > 0)
    .sort((a, b) => (
      b.score - a.score
      || b.favoriteCount - a.favoriteCount
      || b.likeCount - a.likeCount
      || (Number(b.lastSignalAt) || 0) - (Number(a.lastSignalAt) || 0)
    ))
    .slice(0, MAX_HIGHLIGHT_ITEMS);
}

function setMemoryEntries(normalizedRoomId, entries) {
  if (memoryHighlights.size >= MAX_MEMORY_ROOMS && !memoryHighlights.has(normalizedRoomId)) {
    const oldest = memoryHighlights.keys().next().value;
    if (oldest !== undefined) memoryHighlights.delete(oldest);
  }
  memoryHighlights.set(normalizedRoomId, entries);
}

async function readRoomHighlightEntries(normalizedRoomId) {
  const client = getRedisClient();
  if (client) {
    try {
      const raw = await client.get(roomHighlightsKey(normalizedRoomId));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
      return [];
    } catch (error) {
      log.error('read_room_highlights_failed', { roomId: normalizedRoomId, error });
    }
  }
  return memoryHighlights.get(normalizedRoomId) || [];
}

async function writeRoomHighlightEntries(normalizedRoomId, entries) {
  setMemoryEntries(normalizedRoomId, entries);
  const client = getRedisClient();
  if (!client) return;
  try {
    if (entries.length === 0) {
      await client.del(roomHighlightsKey(normalizedRoomId));
      return;
    }
    await client.set(roomHighlightsKey(normalizedRoomId), JSON.stringify(entries), {
      EX: ROOM_HIGHLIGHTS_TTL_SEC,
    });
  } catch (error) {
    log.error('write_room_highlights_failed', { roomId: normalizedRoomId, error });
  }
}

const highlightLocks = new Map();

function withRoomHighlightLock(rid, fn) {
  const prev = highlightLocks.get(rid) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tracked = next.finally(() => {
    if (highlightLocks.get(rid) === tracked) {
      highlightLocks.delete(rid);
    }
  });
  highlightLocks.set(rid, tracked);
  return next;
}

/**
 * 纯规则记录房间高光信号（0 Token，被动沉淀）。
 * signalType: 'complete' | 'like' | 'favorite' | 'dislike_skip'
 */
export async function recordRoomHighlightSignal(roomId, song, signalType, actorId = '') {
  const rid = String(roomId || '').trim().toUpperCase();
  const normalized = normalizeHighlightSong(song);
  if (!rid || !normalized) return null;
  const key = favoriteSongKey(normalized);
  if (!key) return null;

  return withRoomHighlightLock(rid, async () => {
    const existing = await readRoomHighlightEntries(rid);
    const list = existing.map((item) => ({ ...item }));
    let target = list.find((item) => favoriteSongKey(item) === key);
    const now = Date.now();
    const uid = String(actorId || '').trim();

    if (!target) {
      if (signalType === 'dislike_skip') return null;
      target = {
        ...normalized,
        playCount: 0,
        likeCount: 0,
        favoriteCount: 0,
        skipCount: 0,
        likedUserIds: [],
        favoritedUserIds: [],
        score: 0,
        lastSignalAt: now,
      };
      list.push(target);
    } else {
      Object.assign(target, normalized);
      target.lastSignalAt = now;
    }

    if (signalType === 'complete') {
      target.playCount = (Number(target.playCount) || 0) + 1;
    } else if (signalType === 'like') {
      const likedUsers = Array.isArray(target.likedUserIds) ? [...target.likedUserIds] : [];
      if (uid && !likedUsers.includes(uid)) {
        likedUsers.push(uid);
        if (likedUsers.length > MAX_TRACKED_USERS_PER_SONG) likedUsers.shift();
        target.likedUserIds = likedUsers;
        target.likeCount = Math.max((Number(target.likeCount) || 0) + 1, likedUsers.length);
      } else if (!uid) {
        target.likeCount = (Number(target.likeCount) || 0) + 1;
      }
    } else if (signalType === 'favorite') {
      const favUsers = Array.isArray(target.favoritedUserIds) ? [...target.favoritedUserIds] : [];
      if (uid && !favUsers.includes(uid)) {
        favUsers.push(uid);
        if (favUsers.length > MAX_TRACKED_USERS_PER_SONG) favUsers.shift();
        target.favoritedUserIds = favUsers;
        target.favoriteCount = Math.max((Number(target.favoriteCount) || 0) + 1, favUsers.length);
      } else if (!uid) {
        target.favoriteCount = (Number(target.favoriteCount) || 0) + 1;
      }
    } else if (signalType === 'dislike_skip') {
      target.skipCount = (Number(target.skipCount) || 0) + 1;
    }

    const next = sortAndTrimEntries(list);
    await writeRoomHighlightEntries(rid, next);
    return next.find((item) => favoriteSongKey(item) === key) || null;
  });
}

export function serializePublicRoomHighlight(entry) {
  return {
    id: entry.id,
    source: entry.source,
    name: entry.name,
    artist: entry.artist,
    ...(entry.album ? { album: entry.album } : {}),
    ...(entry.pic ? { pic: entry.pic } : {}),
    ...(entry.duration ? { duration: entry.duration } : {}),
    score: computeScore(entry),
    playCount: Math.max(0, Number(entry.playCount) || 0),
    likeCount: Math.max(0, Number(entry.likeCount) || 0),
    favoriteCount: Math.max(0, Number(entry.favoriteCount) || 0),
    lastSignalAt: Number(entry.lastSignalAt) || 0,
  };
}

export async function listRoomHighlights(roomId, limit = 30) {
  const rid = String(roomId || '').trim().toUpperCase();
  if (!rid) return [];
  const cap = Math.min(Math.max(1, Number(limit) || 30), MAX_HIGHLIGHT_ITEMS);
  const entries = await readRoomHighlightEntries(rid);
  return sortAndTrimEntries(entries).slice(0, cap).map(serializePublicRoomHighlight);
}

export async function clearRoomHighlights(roomId) {
  const rid = String(roomId || '').trim().toUpperCase();
  if (!rid) return;
  memoryHighlights.delete(rid);
  const client = getRedisClient();
  if (!client) return;
  try {
    await client.del(roomHighlightsKey(rid));
  } catch (error) {
    log.error('clear_room_highlights_failed', { roomId: rid, error });
  }
}

export function clearMemoryRoomHighlightsForTests() {
  memoryHighlights.clear();
}
