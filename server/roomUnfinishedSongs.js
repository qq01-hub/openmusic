import { getRedisClient, isRedisEnabled } from './roomStorage.js';

export const UNFINISHED_SONGS_KEY_PREFIX = 'openmusic:owner:unfinished_songs:v1:';
export const UNFINISHED_SONGS_TTL_SEC = 15 * 24 * 60 * 60;
export const UNFINISHED_SONGS_TTL_MS = UNFINISHED_SONGS_TTL_SEC * 1000;
export const MAX_UNFINISHED_SONGS = 200;

const VALID_SOURCES = new Set(['netease', 'tencent', 'kugou', 'qishui']);
const AUTO_RANDOM_REQUESTERS = new Set(['私人漫游', '收藏随机', '全房合拍', '指定歌单', '歌手随机']);

/** 串行化同一房主的高频销毁/重建读写，避免销毁后立即开房读到未落盘状态 */
const pendingOwnerOperations = new Map();

function sanitizeOwnerSegment(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 128) return '';
  if (!/^[A-Za-z0-9_.:-]+$/u.test(text)) return '';
  return text;
}

export function buildUnfinishedSongsOwnerKeys({ ownerAccountId, creatorId } = {}) {
  const keys = [];
  const accountId = sanitizeOwnerSegment(ownerAccountId);
  const userId = sanitizeOwnerSegment(creatorId);
  if (accountId) keys.push(`${UNFINISHED_SONGS_KEY_PREFIX}acct:${accountId}`);
  if (userId) keys.push(`${UNFINISHED_SONGS_KEY_PREFIX}user:${userId}`);
  return keys;
}

export function primaryUnfinishedSongsOwnerKey({ ownerAccountId, creatorId } = {}) {
  const keys = buildUnfinishedSongsOwnerKeys({ ownerAccountId, creatorId });
  return keys[0] || '';
}

function enqueueOwnerOp(key, task) {
  if (!key) return task();
  const prev = pendingOwnerOperations.get(key) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const tracked = next.finally(() => {
    if (pendingOwnerOperations.get(key) === tracked) {
      pendingOwnerOperations.delete(key);
    }
  });
  pendingOwnerOperations.set(key, tracked);
  return next;
}

async function waitPendingOwnerOps(keys) {
  const pending = keys.map((key) => pendingOwnerOperations.get(key)).filter(Boolean);
  if (pending.length > 0) {
    await Promise.allSettled(pending);
  }
}

export function isAutoRandomRoomSong(song) {
  if (!song || typeof song !== 'object') return true;
  const requesterId = String(song.requestedById || '').trim();
  if (requesterId) return false;
  const requester = String(song.requestedBy || '').trim();
  if (AUTO_RANDOM_REQUESTERS.has(requester)) return true;
  if (String(song.queueId || '').startsWith('random-')) return true;
  return false;
}

export function normalizeUnfinishedSong(song) {
  if (!song || typeof song !== 'object') return null;
  const id = String(song.id ?? '').trim().slice(0, 128);
  if (!id) return null;
  const rawSource = String(song.source || 'netease').trim().toLowerCase();
  const source = VALID_SOURCES.has(rawSource) ? rawSource : 'netease';
  const name = String(song.name || '').trim().slice(0, 200) || `歌曲 ${id}`;
  const artist = String(song.artist || '').trim().slice(0, 200);
  const album = String(song.album || '').trim().slice(0, 200);
  const pic = String(song.pic || '').trim().slice(0, 2048);
  const rawDuration = Number(song.duration);
  const duration = Number.isFinite(rawDuration) && rawDuration > 0
    ? Math.round(rawDuration < 10_000 ? rawDuration * 1000 : rawDuration)
    : undefined;
  return {
    id,
    source,
    name,
    artist,
    ...(album ? { album } : {}),
    ...(pic ? { pic } : {}),
    ...(duration ? { duration } : {}),
    ...(source === 'netease' && song.isCloud === true ? { isCloud: true } : {}),
  };
}

/**
 * 提取房间内尚未播完的用户点播歌曲（含正在播放的非自动漫游曲 + 待播队列），按 source:id 去重。
 */
export function extractUnfinishedSongsFromRoom(room) {
  if (!room || typeof room !== 'object') return [];
  const songs = [];
  const seen = new Set();
  const append = (candidate, { allowWithoutRequesterId = false } = {}) => {
    if (!candidate || songs.length >= MAX_UNFINISHED_SONGS) return;
    if (!allowWithoutRequesterId && isAutoRandomRoomSong(candidate)) return;
    const normalized = normalizeUnfinishedSong(candidate);
    if (!normalized) return;
    const dedupeKey = `${normalized.source}:${normalized.id}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    songs.push(normalized);
  };

  if (room.current && !isAutoRandomRoomSong(room.current)) {
    append(room.current, { allowWithoutRequesterId: false });
  }
  if (Array.isArray(room.queue)) {
    for (const item of room.queue) {
      if (songs.length >= MAX_UNFINISHED_SONGS) break;
      append(item, { allowWithoutRequesterId: !isAutoRandomRoomSong(item) });
    }
  }
  return songs;
}

function parseStoredUnfinishedSongs(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.songs)) return null;
    const seen = new Set();
    const songs = [];
    for (const item of parsed.songs) {
      if (songs.length >= MAX_UNFINISHED_SONGS) break;
      const normalized = normalizeUnfinishedSong(item);
      if (!normalized) continue;
      const key = `${normalized.source}:${normalized.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      songs.push(normalized);
    }
    if (songs.length === 0) return null;
    return {
      v: 1,
      savedAt: Number.isFinite(Number(parsed.savedAt)) ? Number(parsed.savedAt) : 0,
      roomId: String(parsed.roomId || '').trim().toUpperCase().slice(0, 16),
      roomName: String(parsed.roomName || '').trim().slice(0, 64),
      reason: String(parsed.reason || 'destroy').trim().slice(0, 32),
      songs,
    };
  } catch {
    return null;
  }
}

export function summarizeUnfinishedSongs(record) {
  if (!record || !Array.isArray(record.songs) || record.songs.length === 0) return null;
  return {
    count: record.songs.length,
    roomName: record.roomName || '',
    savedAt: record.savedAt || 0,
    reason: record.reason || 'destroy',
    preview: record.songs.slice(0, 5).map((song) => ({
      id: song.id,
      source: song.source,
      name: song.name,
      artist: song.artist,
    })),
  };
}

export function saveUnfinishedSongsForRoom(room, reason = 'destroy') {
  const key = primaryUnfinishedSongsOwnerKey({
    ownerAccountId: room?.ownerAccountId,
    creatorId: room?.creatorId,
  });
  if (!key) return Promise.resolve({ saved: false, count: 0 });

  const songs = extractUnfinishedSongsFromRoom(room);
  if (songs.length === 0) {
    return Promise.resolve({ saved: false, count: 0 });
  }

  const record = {
    v: 1,
    savedAt: Date.now(),
    roomId: String(room?.id || '').trim().toUpperCase().slice(0, 16),
    roomName: String(room?.name || '').trim().slice(0, 64),
    reason: String(reason || 'destroy').trim().slice(0, 32),
    songs,
  };

  return enqueueOwnerOp(key, async () => {
    const client = getRedisClient();
    if (!isRedisEnabled() || !client) return { saved: false, count: 0 };
    await client.set(key, JSON.stringify(record), { EX: UNFINISHED_SONGS_TTL_SEC });
    return { saved: true, count: songs.length, key };
  });
}

function computeRemainingTtlSec(savedAt, now = Date.now()) {
  const ts = Number(savedAt);
  if (!Number.isFinite(ts) || ts <= 0) return UNFINISHED_SONGS_TTL_SEC;
  const remainingMs = ts + UNFINISHED_SONGS_TTL_MS - now;
  if (remainingMs <= 0) return 0;
  return Math.min(UNFINISHED_SONGS_TTL_SEC, Math.max(1, Math.ceil(remainingMs / 1000)));
}

function isUnfinishedSongsRecordExpired(record, now = Date.now()) {
  const ts = Number(record?.savedAt);
  return Number.isFinite(ts) && ts > 0 && now - ts >= UNFINISHED_SONGS_TTL_MS;
}

export async function getUnfinishedSongsForOwner({ ownerAccountId, creatorId } = {}) {
  const keys = buildUnfinishedSongsOwnerKeys({ ownerAccountId, creatorId });
  if (keys.length === 0) return null;
  await waitPendingOwnerOps(keys);
  const client = getRedisClient();
  if (!isRedisEnabled() || !client) return null;
  const now = Date.now();
  for (const key of keys) {
    const raw = await client.get(key);
    if (!raw) continue;
    const parsed = parseStoredUnfinishedSongs(raw);
    if (!parsed || isUnfinishedSongsRecordExpired(parsed, now)) {
      await client.del(key);
      continue;
    }
    return parsed;
  }
  return null;
}

export async function clearUnfinishedSongsForOwner({ ownerAccountId, creatorId } = {}) {
  const keys = buildUnfinishedSongsOwnerKeys({ ownerAccountId, creatorId });
  if (keys.length === 0) return false;
  await waitPendingOwnerOps(keys);
  const client = getRedisClient();
  if (!isRedisEnabled() || !client) return false;
  await Promise.all(keys.map((key) => client.del(key)));
  return true;
}

export async function migrateUnfinishedSongsForOwner(fromUserId, toAccountId) {
  const sourceKey = primaryUnfinishedSongsOwnerKey({ creatorId: fromUserId });
  const targetKey = primaryUnfinishedSongsOwnerKey({ ownerAccountId: toAccountId });
  if (!sourceKey || !targetKey || sourceKey === targetKey) return false;
  await waitPendingOwnerOps([sourceKey, targetKey]);
  const client = getRedisClient();
  if (!isRedisEnabled() || !client) return false;
  const now = Date.now();
  const sourceRaw = await client.get(sourceKey);
  const sourceRecord = parseStoredUnfinishedSongs(sourceRaw);
  if (!sourceRecord || isUnfinishedSongsRecordExpired(sourceRecord, now)) {
    if (sourceRaw) await client.del(sourceKey);
    return false;
  }
  const targetRaw = await client.get(targetKey);
  const targetRecord = parseStoredUnfinishedSongs(targetRaw);
  const targetValid = targetRecord && !isUnfinishedSongsRecordExpired(targetRecord, now);
  if (!targetValid || sourceRecord.savedAt > targetRecord.savedAt) {
    const ttlSec = computeRemainingTtlSec(sourceRecord.savedAt, now);
    if (ttlSec > 0) {
      await client.set(targetKey, JSON.stringify(sourceRecord), { EX: ttlSec });
    }
  }
  await client.del(sourceKey);
  return true;
}
