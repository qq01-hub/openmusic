import { createHash } from 'node:crypto';
import { getRedisClient } from './roomStorage.js';
import { favoriteSongKey } from './favoritesSync.js';
import { createLogger } from './logger.js';

const log = createLogger('listening-stats');

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_BUCKET_TTL_SEC = 45 * 24 * 60 * 60;
const TOTAL_BUCKET_TTL_SEC = 365 * 24 * 60 * 60;
const HEARTBEAT_TTL_MS = 14_000;
const FLUSH_INTERVAL_MS = 15_000;
const MAX_SONGS_PER_BUCKET = 200;
const MAX_UNIQUE_IDS_PER_BUCKET = 12_000;
const MAX_ACTIVE_DAYS_PER_USER = 3660;
const MAX_CACHE_ENTRIES = 1200;
const MAX_TRACKED_ROUNDS = 4000;
const PLAY_COUNT_MIN_SEC = 30;

export const roomDayStatsKey = (roomId, dayKey) => `openmusic:lstats:room:${roomId}:day:${dayKey}`;
export const roomTotalStatsKey = (roomId) => `openmusic:lstats:room:${roomId}:total`;
export const userDayStatsKey = (roomId, userId, dayKey) => `openmusic:lstats:user:${roomId}:${userId}:day:${dayKey}`;
export const userTotalStatsKey = (roomId, userId) => `openmusic:lstats:user:${roomId}:${userId}:total`;

function normalizeRoomId(raw) {
  return String(raw || '').trim().toUpperCase();
}

function normalizeUserId(raw) {
  return String(raw || '').trim().slice(0, 128);
}

function shortHash(value) {
  return createHash('sha1').update(String(value || '')).digest('base64url').slice(0, 10);
}

export function formatBeijingDayKey(nowMs = Date.now()) {
  const shifted = new Date(nowMs + BEIJING_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatBeijingMonthDay(dayKey) {
  const [, m = '01', d = '01'] = String(dayKey || '').split('-');
  return `${m}.${d}`;
}

export function formatBeijingClock(nowMs = Date.now()) {
  const shifted = new Date(nowMs + BEIJING_OFFSET_MS);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function shiftDayKey(dayKey, deltaDays) {
  const [y, m, d] = String(dayKey).split('-').map(Number);
  const baseUtc = Date.UTC(y, (m || 1) - 1, d || 1);
  const next = new Date(baseUtc + deltaDays * DAY_MS);
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function normalizeTrackMeta(track) {
  if (!track || typeof track !== 'object') return null;
  const id = String(track.id || '').trim();
  const name = String(track.name || '').trim();
  if (!id || !name) return null;
  const source = ['netease', 'tencent', 'kugou', 'qishui'].includes(String(track.source || '').trim())
    ? String(track.source).trim()
    : 'netease';
  const artist = String(track.artist || '未知歌手').trim().slice(0, 120) || '未知歌手';
  const rawDuration = Number(track.duration);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0
    ? (rawDuration > 10_000 ? rawDuration / 1000 : rawDuration)
    : 0;
  const key = favoriteSongKey({ id, source, name, artist });
  if (!key) return null;
  return {
    key,
    id: id.slice(0, 128),
    source,
    name: name.slice(0, 120),
    artist,
    durationSec: Math.min(86_400, Math.max(0, durationSec)),
  };
}

function createEmptyRoomBucket(dayKey = '') {
  return {
    v: 1,
    firstDay: dayKey || '',
    durationSec: 0,
    playCount: 0,
    peak: 0,
    peakAt: 0,
    listeners: [],
    listenerOverflow: 0,
    songs: {},
  };
}

function createEmptyUserBucket(dayKey = '') {
  return {
    v: 1,
    firstDay: dayKey || '',
    durationSec: 0,
    listenCount: 0,
    requestedCount: 0,
    uniqueSongs: [],
    uniqueSongOverflow: 0,
    activeDays: [],
    songs: {},
  };
}

function sanitizeRoomBucket(raw, fallbackDay = '') {
  const base = createEmptyRoomBucket(fallbackDay);
  if (!raw || typeof raw !== 'object') return base;
  base.firstDay = typeof raw.firstDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.firstDay) ? raw.firstDay : fallbackDay;
  base.durationSec = Math.max(0, Number(raw.durationSec) || 0);
  base.playCount = Math.max(0, Math.floor(Number(raw.playCount) || 0));
  base.peak = Math.max(0, Math.floor(Number(raw.peak) || 0));
  base.peakAt = Math.max(0, Number(raw.peakAt) || 0);
  base.listeners = Array.isArray(raw.listeners) ? raw.listeners.filter((x) => typeof x === 'string').slice(0, MAX_UNIQUE_IDS_PER_BUCKET) : [];
  base.listenerOverflow = Math.max(0, Math.floor(Number(raw.listenerOverflow) || 0));
  if (raw.songs && typeof raw.songs === 'object') {
    const entries = Object.entries(raw.songs)
      .filter(([, item]) => item && typeof item === 'object' && Number(item.count) > 0)
      .slice(0, MAX_SONGS_PER_BUCKET);
    for (const [k, item] of entries) {
      base.songs[k] = {
        name: String(item.name || '').slice(0, 120),
        artist: String(item.artist || '未知歌手').slice(0, 120),
        count: Math.max(1, Math.floor(Number(item.count) || 1)),
      };
    }
  }
  return base;
}

function sanitizeUserBucket(raw, fallbackDay = '') {
  const base = createEmptyUserBucket(fallbackDay);
  if (!raw || typeof raw !== 'object') return base;
  base.firstDay = typeof raw.firstDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.firstDay) ? raw.firstDay : fallbackDay;
  base.durationSec = Math.max(0, Number(raw.durationSec) || 0);
  base.listenCount = Math.max(0, Math.floor(Number(raw.listenCount) || 0));
  base.requestedCount = Math.max(0, Math.floor(Number(raw.requestedCount) || 0));
  base.uniqueSongs = Array.isArray(raw.uniqueSongs) ? raw.uniqueSongs.filter((x) => typeof x === 'string').slice(0, MAX_UNIQUE_IDS_PER_BUCKET) : [];
  base.uniqueSongOverflow = Math.max(0, Math.floor(Number(raw.uniqueSongOverflow) || 0));
  base.activeDays = Array.isArray(raw.activeDays)
    ? raw.activeDays.filter((x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)).slice(-MAX_ACTIVE_DAYS_PER_USER)
    : [];
  if (raw.songs && typeof raw.songs === 'object') {
    const entries = Object.entries(raw.songs)
      .filter(([, item]) => item && typeof item === 'object' && Number(item.count) > 0)
      .slice(0, MAX_SONGS_PER_BUCKET);
    for (const [k, item] of entries) {
      base.songs[k] = {
        name: String(item.name || '').slice(0, 120),
        artist: String(item.artist || '未知歌手').slice(0, 120),
        count: Math.max(1, Math.floor(Number(item.count) || 1)),
      };
    }
  }
  return base;
}

function addUniqueToken(list, token, overflowKey, target) {
  if (!token) return;
  if (list.includes(token)) return;
  if (list.length < MAX_UNIQUE_IDS_PER_BUCKET) {
    list.push(token);
  } else {
    target[overflowKey] = (target[overflowKey] || 0) + 1;
  }
}

function incrementBucketSong(bucket, track) {
  if (!track) return;
  const existing = bucket.songs[track.key];
  if (existing) {
    existing.count += 1;
    if (track.name) existing.name = track.name;
    if (track.artist) existing.artist = track.artist;
    return;
  }
  const keys = Object.keys(bucket.songs);
  if (keys.length >= MAX_SONGS_PER_BUCKET) {
    let minKey = keys[0];
    let minCount = bucket.songs[minKey]?.count ?? Infinity;
    for (let i = 1; i < keys.length; i += 1) {
      const c = bucket.songs[keys[i]]?.count ?? 0;
      if (c < minCount) {
        minCount = c;
        minKey = keys[i];
      }
    }
    if (minCount <= 1) {
      delete bucket.songs[minKey];
    } else {
      return;
    }
  }
  bucket.songs[track.key] = {
    name: track.name,
    artist: track.artist,
    count: 1,
  };
}

function pickTopSong(songsMap) {
  let best = null;
  for (const item of Object.values(songsMap || {})) {
    if (!item || !item.name || !(item.count > 0)) continue;
    if (!best || item.count > best.count) {
      best = item;
    }
  }
  if (!best) return null;
  return {
    name: best.name,
    artist: best.artist || '未知歌手',
    count: best.count,
  };
}

function thresholdForTrack(track) {
  if (track?.durationSec > 0 && track.durationSec < PLAY_COUNT_MIN_SEC) {
    return Math.max(5, Math.floor(track.durationSec * 0.8));
  }
  return PLAY_COUNT_MIN_SEC;
}

/**
 * 内存缓存与运行时状态
 */
const bucketCache = new Map();
const dirtyBuckets = new Map(); // redisKey -> { ttlSec, kind: 'room'|'user' }
const loadingPromises = new Map();

/** socketId -> { roomId, userId, queueId, lastSeenAt } */
const activeSockets = new Map();
/** roundKey -> { elapsedSec, counted, lastTouchedAt } */
const roomRounds = new Map();
const userRounds = new Map();

let flushTimer = null;
let flushInFlight = null;

function setCachedBucket(redisKey, value) {
  if (bucketCache.size >= MAX_CACHE_ENTRIES && !bucketCache.has(redisKey)) {
    for (const key of bucketCache.keys()) {
      if (!dirtyBuckets.has(key)) {
        bucketCache.delete(key);
        break;
      }
    }
  }
  bucketCache.set(redisKey, value);
}

async function loadBucket(redisKey, kind, fallbackDay = '') {
  if (bucketCache.has(redisKey)) return bucketCache.get(redisKey);
  if (loadingPromises.has(redisKey)) return loadingPromises.get(redisKey);

  const task = (async () => {
    const client = getRedisClient();
    let parsed = null;
    if (client) {
      try {
        const raw = await client.get(redisKey);
        if (raw) parsed = JSON.parse(raw);
      } catch (error) {
        log.warn('read_bucket_failed', { key: redisKey, error: error?.message || String(error) });
      }
    }
    // 并发保护：若等待期间已有本地写入，保留本地数据并做必要合并
    if (bucketCache.has(redisKey)) return bucketCache.get(redisKey);
    const sanitized = kind === 'room'
      ? sanitizeRoomBucket(parsed, fallbackDay)
      : sanitizeUserBucket(parsed, fallbackDay);
    setCachedBucket(redisKey, sanitized);
    return sanitized;
  })();

  loadingPromises.set(redisKey, task);
  try {
    return await task;
  } finally {
    if (loadingPromises.get(redisKey) === task) {
      loadingPromises.delete(redisKey);
    }
  }
}

async function loadBucketsBatch(entries) {
  const results = new Map();
  const missing = [];
  for (const entry of entries) {
    if (bucketCache.has(entry.key)) {
      results.set(entry.key, bucketCache.get(entry.key));
    } else {
      missing.push(entry);
    }
  }
  if (missing.length === 0) return results;

  const client = getRedisClient();
  if (client && typeof client.mGet === 'function') {
    try {
      const raws = await client.mGet(missing.map((e) => e.key));
      for (let i = 0; i < missing.length; i += 1) {
        const entry = missing[i];
        let parsed = null;
        if (raws[i]) {
          try {
            parsed = JSON.parse(raws[i]);
          } catch (error) {
            log.warn('parse_bucket_failed', { key: entry.key, error: error?.message || String(error) });
          }
        }
        const bucket = entry.kind === 'room'
          ? sanitizeRoomBucket(parsed, entry.fallbackDay)
          : sanitizeUserBucket(parsed, entry.fallbackDay);
        if (!bucketCache.has(entry.key)) setCachedBucket(entry.key, bucket);
        results.set(entry.key, bucketCache.get(entry.key));
      }
      return results;
    } catch (error) {
      log.warn('mget_buckets_failed', { count: missing.length, error: error?.message || String(error) });
    }
  }

  for (const entry of missing) {
    const bucket = await loadBucket(entry.key, entry.kind, entry.fallbackDay);
    results.set(entry.key, bucket);
  }
  return results;
}

function markDirty(redisKey, ttlSec) {
  dirtyBuckets.set(redisKey, ttlSec);
  scheduleFlush();
}

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushListeningStats();
  }, FLUSH_INTERVAL_MS);
  flushTimer.unref?.();
}

export async function flushListeningStats() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (flushInFlight) return flushInFlight;
  if (dirtyBuckets.size === 0) return;

  const snapshot = Array.from(dirtyBuckets.entries());
  dirtyBuckets.clear();

  flushInFlight = (async () => {
    const client = getRedisClient();
    if (!client) return;
    for (const [redisKey, ttlSec] of snapshot) {
      const bucket = bucketCache.get(redisKey);
      if (!bucket) continue;
      try {
        await client.set(redisKey, JSON.stringify(bucket), { EX: ttlSec });
      } catch (error) {
        log.error('write_bucket_failed', { key: redisKey, error: error?.message || String(error) });
        if (!dirtyBuckets.has(redisKey)) {
          dirtyBuckets.set(redisKey, ttlSec);
        }
      }
    }
  })();

  try {
    await flushInFlight;
  } finally {
    flushInFlight = null;
  }
}

function pruneRoundsMap(map, nowMs) {
  if (map.size <= MAX_TRACKED_ROUNDS) return;
  const cutoff = nowMs - 30 * 60 * 1000;
  for (const [k, v] of map.entries()) {
    if (v.lastTouchedAt < cutoff) map.delete(k);
  }
  while (map.size > MAX_TRACKED_ROUNDS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * 客户端上报真实播放心跳。
 */
export function recordListeningHeartbeat({ socketId, roomId, userId, playing, queueId, nowMs = Date.now() }) {
  const sid = String(socketId || '').trim();
  if (!sid) return;
  const rid = normalizeRoomId(roomId);
  const uid = normalizeUserId(userId);
  const qid = String(queueId || '').trim().slice(0, 128);
  if (!playing || !rid || !uid || !qid) {
    activeSockets.delete(sid);
    return;
  }
  activeSockets.set(sid, {
    roomId: rid,
    userId: uid,
    queueId: qid,
    lastSeenAt: nowMs,
  });
}

export function clearSocketListening(socketId) {
  const sid = String(socketId || '').trim();
  if (!sid) return;
  activeSockets.delete(sid);
}

/**
 * 记录用户在房间点歌（用于今日 / 昨日「我点的歌」统计）。
 */
export async function recordUserSongRequest(roomId, userId, count = 1, nowMs = Date.now()) {
  const rid = normalizeRoomId(roomId);
  const uid = normalizeUserId(userId);
  const delta = Math.max(0, Math.min(100, Math.floor(Number(count) || 0)));
  if (!rid || !uid || delta <= 0) return;

  const dayKey = formatBeijingDayKey(nowMs);
  const dayRedisKey = userDayStatsKey(rid, uid, dayKey);
  const totalRedisKey = userTotalStatsKey(rid, uid);

  const [dayBucket, totalBucket] = await Promise.all([
    loadBucket(dayRedisKey, 'user', dayKey),
    loadBucket(totalRedisKey, 'user', dayKey),
  ]);

  if (!dayBucket.firstDay) dayBucket.firstDay = dayKey;
  if (!totalBucket.firstDay) totalBucket.firstDay = dayKey;
  dayBucket.requestedCount += delta;
  totalBucket.requestedCount += delta;

  markDirty(dayRedisKey, DAY_BUCKET_TTL_SEC);
  markDirty(totalRedisKey, TOTAL_BUCKET_TTL_SEC);
}

/**
 * 定时采样一个 tick（建议每 5 秒调用一次）。
 * getRoomState(roomId) => { isPlaying: boolean, current: Song | null } | null
 */
export async function sampleListeningTick(getRoomState, tickSec = 5, nowMs = Date.now()) {
  const stepSec = Math.max(1, Math.min(30, Number(tickSec) || 5));
  const expireBefore = nowMs - HEARTBEAT_TTL_MS;

  /** roomId -> Map<userId, queueId> */
  const byRoom = new Map();
  for (const [sid, entry] of activeSockets.entries()) {
    if (entry.lastSeenAt < expireBefore) {
      activeSockets.delete(sid);
      continue;
    }
    let userMap = byRoom.get(entry.roomId);
    if (!userMap) {
      userMap = new Map();
      byRoom.set(entry.roomId, userMap);
    }
    // 同一用户多台设备同时收听只记一份（按 userId 去重）
    if (!userMap.has(entry.userId)) {
      userMap.set(entry.userId, entry.queueId);
    }
  }

  if (byRoom.size === 0) return;

  const dayKey = formatBeijingDayKey(nowMs);

  for (const [rid, userQueueMap] of byRoom.entries()) {
    const roomState = typeof getRoomState === 'function' ? getRoomState(rid) : null;
    if (!roomState || !roomState.isPlaying || !roomState.current) continue;
    const currentQueueId = String(roomState.current.queueId || '').trim();
    const track = normalizeTrackMeta(roomState.current);
    if (!currentQueueId || !track) continue;

    // 仅统计当前正在听本房当前曲目的活跃去重听众
    const activeUserIds = [];
    for (const [uid, reportedQid] of userQueueMap.entries()) {
      if (reportedQid === currentQueueId) activeUserIds.push(uid);
    }
    if (activeUserIds.length === 0) continue;

    const roomDayKey = roomDayStatsKey(rid, dayKey);
    const roomTotalKey = roomTotalStatsKey(rid);
    const [roomDay, roomTotal] = await Promise.all([
      loadBucket(roomDayKey, 'room', dayKey),
      loadBucket(roomTotalKey, 'room', dayKey),
    ]);

    if (!roomDay.firstDay) roomDay.firstDay = dayKey;
    if (!roomTotal.firstDay) roomTotal.firstDay = dayKey;

    const concurrent = activeUserIds.length;
    // 至少 1 人在听计 1 份房间播放时长
    roomDay.durationSec += stepSec;
    roomTotal.durationSec += stepSec;

    if (concurrent > roomDay.peak) {
      roomDay.peak = concurrent;
      roomDay.peakAt = nowMs;
    }
    if (concurrent > roomTotal.peak) {
      roomTotal.peak = concurrent;
      roomTotal.peakAt = nowMs;
    }

    for (const uid of activeUserIds) {
      const token = shortHash(uid);
      addUniqueToken(roomDay.listeners, token, 'listenerOverflow', roomDay);
      addUniqueToken(roomTotal.listeners, token, 'listenerOverflow', roomTotal);
    }

    const thresholdSec = thresholdForTrack(track);
    const roomRoundKey = `${rid}:${currentQueueId}`;
    let roomRound = roomRounds.get(roomRoundKey);
    if (!roomRound) {
      roomRound = { elapsedSec: 0, counted: false, lastTouchedAt: nowMs };
      roomRounds.set(roomRoundKey, roomRound);
    }
    roomRound.elapsedSec += stepSec;
    roomRound.lastTouchedAt = nowMs;
    if (!roomRound.counted && roomRound.elapsedSec >= thresholdSec) {
      roomRound.counted = true;
      roomDay.playCount += 1;
      roomTotal.playCount += 1;
      incrementBucketSong(roomDay, track);
      incrementBucketSong(roomTotal, track);
    }

    markDirty(roomDayKey, DAY_BUCKET_TTL_SEC);
    markDirty(roomTotalKey, TOTAL_BUCKET_TTL_SEC);

    // 个人统计（多设备已在 activeUserIds 去重）
    const songToken = shortHash(track.key);
    for (const uid of activeUserIds) {
      const uDayKey = userDayStatsKey(rid, uid, dayKey);
      const uTotalKey = userTotalStatsKey(rid, uid);
      const [uDay, uTotal] = await Promise.all([
        loadBucket(uDayKey, 'user', dayKey),
        loadBucket(uTotalKey, 'user', dayKey),
      ]);
      if (!uDay.firstDay) uDay.firstDay = dayKey;
      if (!uTotal.firstDay) uTotal.firstDay = dayKey;

      uDay.durationSec += stepSec;
      uTotal.durationSec += stepSec;
      if (!uDay.activeDays.includes(dayKey)) uDay.activeDays.push(dayKey);
      if (!uTotal.activeDays.includes(dayKey)) {
        uTotal.activeDays.push(dayKey);
        if (uTotal.activeDays.length > MAX_ACTIVE_DAYS_PER_USER) {
          uTotal.activeDays.shift();
        }
      }

      const uRoundKey = `${rid}:${uid}:${currentQueueId}`;
      let uRound = userRounds.get(uRoundKey);
      if (!uRound) {
        uRound = { elapsedSec: 0, counted: false, lastTouchedAt: nowMs };
        userRounds.set(uRoundKey, uRound);
      }
      uRound.elapsedSec += stepSec;
      uRound.lastTouchedAt = nowMs;
      if (!uRound.counted && uRound.elapsedSec >= thresholdSec) {
        uRound.counted = true;
        uDay.listenCount += 1;
        uTotal.listenCount += 1;
        addUniqueToken(uDay.uniqueSongs, songToken, 'uniqueSongOverflow', uDay);
        addUniqueToken(uTotal.uniqueSongs, songToken, 'uniqueSongOverflow', uTotal);
        incrementBucketSong(uDay, track);
        incrementBucketSong(uTotal, track);
      }

      markDirty(uDayKey, DAY_BUCKET_TTL_SEC);
      markDirty(uTotalKey, TOTAL_BUCKET_TTL_SEC);
    }
  }

  pruneRoundsMap(roomRounds, nowMs);
  pruneRoundsMap(userRounds, nowMs);
}

function mergeRoomBuckets(buckets) {
  let durationSec = 0;
  let playCount = 0;
  let peak = 0;
  let peakAt = 0;
  const listenerSet = new Set();
  let listenerOverflow = 0;
  const songs = {};

  for (const b of buckets) {
    if (!b) continue;
    durationSec += Number(b.durationSec) || 0;
    playCount += Number(b.playCount) || 0;
    if ((Number(b.peak) || 0) > peak) {
      peak = Number(b.peak) || 0;
      peakAt = Number(b.peakAt) || 0;
    }
    for (const token of b.listeners || []) listenerSet.add(token);
    listenerOverflow += Number(b.listenerOverflow) || 0;
    for (const [k, item] of Object.entries(b.songs || {})) {
      if (!item || !(item.count > 0)) continue;
      if (!songs[k]) {
        songs[k] = { name: item.name, artist: item.artist, count: item.count };
      } else {
        songs[k].count += item.count;
      }
    }
  }

  return {
    durationSec: Math.round(durationSec),
    playCount,
    peak,
    peakAt,
    listenerCount: listenerSet.size + listenerOverflow,
    topSong: pickTopSong(songs),
  };
}

function mergeUserBuckets(buckets) {
  let durationSec = 0;
  let listenCount = 0;
  let requestedCount = 0;
  const uniqueSongs = new Set();
  let uniqueSongOverflow = 0;
  const activeDays = new Set();
  const songs = {};

  for (const b of buckets) {
    if (!b) continue;
    durationSec += Number(b.durationSec) || 0;
    listenCount += Number(b.listenCount) || 0;
    requestedCount += Number(b.requestedCount) || 0;
    for (const token of b.uniqueSongs || []) uniqueSongs.add(token);
    uniqueSongOverflow += Number(b.uniqueSongOverflow) || 0;
    for (const day of b.activeDays || []) activeDays.add(day);
    for (const [k, item] of Object.entries(b.songs || {})) {
      if (!item || !(item.count > 0)) continue;
      if (!songs[k]) {
        songs[k] = { name: item.name, artist: item.artist, count: item.count };
      } else {
        songs[k].count += item.count;
      }
    }
  }

  return {
    durationSec: Math.round(durationSec),
    listenCount,
    uniqueSongCount: uniqueSongs.size + uniqueSongOverflow,
    activeDayCount: activeDays.size,
    requestedCount,
    topSong: pickTopSong(songs),
  };
}

function formatMoment(peakAt, includeDate) {
  if (!peakAt || !Number.isFinite(peakAt) || peakAt <= 0) return '';
  const clock = formatBeijingClock(peakAt);
  if (!includeDate) return clock;
  return `${formatBeijingMonthDay(formatBeijingDayKey(peakAt))}  ${clock}`;
}

function buildPeriodSnapshot({ id, label, dateLabel, includeDateInMoment, roomAgg, userAgg }) {
  return {
    id,
    label,
    dateLabel,
    peak: roomAgg.peak,
    peakMoment: formatMoment(roomAgg.peakAt, includeDateInMoment),
    room: {
      durationSec: roomAgg.durationSec,
      playCount: roomAgg.playCount,
      listenerCount: roomAgg.listenerCount,
      topSong: roomAgg.topSong,
    },
    me: {
      durationSec: userAgg.durationSec,
      listenCount: userAgg.listenCount,
      uniqueSongCount: userAgg.uniqueSongCount,
      activeDayCount: userAgg.activeDayCount,
      requestedCount: userAgg.requestedCount,
      topSong: userAgg.topSong,
    },
  };
}

/**
 * 读取指定房间及当前用户的五周期听歌卡统计快照。
 */
export async function getRoomListeningCardStats(roomId, userId = '', nowMs = Date.now()) {
  const rid = normalizeRoomId(roomId);
  const uid = normalizeUserId(userId);
  const todayKey = formatBeijingDayKey(nowMs);
  const yesterdayKey = shiftDayKey(todayKey, -1);

  const last30Keys = [];
  for (let offset = 30; offset >= 1; offset -= 1) {
    last30Keys.push(shiftDayKey(todayKey, -offset));
  }
  const last7Keys = last30Keys.slice(-7);

  const batchEntries = [
    { key: roomDayStatsKey(rid, todayKey), kind: 'room', fallbackDay: todayKey },
    { key: roomTotalStatsKey(rid), kind: 'room', fallbackDay: todayKey },
    ...last30Keys.map((day) => ({ key: roomDayStatsKey(rid, day), kind: 'room', fallbackDay: day })),
  ];
  if (uid) {
    batchEntries.push(
      { key: userDayStatsKey(rid, uid, todayKey), kind: 'user', fallbackDay: todayKey },
      { key: userTotalStatsKey(rid, uid), kind: 'user', fallbackDay: todayKey },
      ...last30Keys.map((day) => ({ key: userDayStatsKey(rid, uid, day), kind: 'user', fallbackDay: day })),
    );
  }

  const loaded = await loadBucketsBatch(batchEntries);
  const getRoomDay = (day) => loaded.get(roomDayStatsKey(rid, day)) || createEmptyRoomBucket(day);
  const getUserDay = (day) => (uid ? loaded.get(userDayStatsKey(rid, day ? uid : '', day)) : null);
  const roomToday = getRoomDay(todayKey);
  const roomYesterday = getRoomDay(yesterdayKey);
  const room7d = last7Keys.map(getRoomDay);
  const room30d = last30Keys.map(getRoomDay);
  const roomTotal = loaded.get(roomTotalStatsKey(rid)) || createEmptyRoomBucket(todayKey);

  const userToday = uid ? (loaded.get(userDayStatsKey(rid, uid, todayKey)) || createEmptyUserBucket(todayKey)) : createEmptyUserBucket(todayKey);
  const userYesterday = uid ? (loaded.get(userDayStatsKey(rid, uid, yesterdayKey)) || createEmptyUserBucket(yesterdayKey)) : createEmptyUserBucket(yesterdayKey);
  const user7d = uid ? last7Keys.map((day) => loaded.get(userDayStatsKey(rid, uid, day)) || createEmptyUserBucket(day)) : [];
  const user30d = uid ? last30Keys.map((day) => loaded.get(userDayStatsKey(rid, uid, day)) || createEmptyUserBucket(day)) : [];
  const userTotal = uid ? (loaded.get(userTotalStatsKey(rid, uid)) || createEmptyUserBucket(todayKey)) : createEmptyUserBucket(todayKey);

  // avoid unused variable warning
  void getUserDay;

  const totalStartDay = roomTotal.firstDay || userTotal.firstDay || todayKey;
  const totalDateLabel = totalStartDay === todayKey
    ? `${formatBeijingMonthDay(todayKey)} 起  截至 ${formatBeijingClock(nowMs)}`
    : `${formatBeijingMonthDay(totalStartDay)} — ${formatBeijingMonthDay(todayKey)}`;

  const periods = [
    buildPeriodSnapshot({
      id: 'today',
      label: '今日',
      dateLabel: `${formatBeijingMonthDay(todayKey)}  截至 ${formatBeijingClock(nowMs)}`,
      includeDateInMoment: false,
      roomAgg: mergeRoomBuckets([roomToday]),
      userAgg: mergeUserBuckets([userToday]),
    }),
    buildPeriodSnapshot({
      id: 'yesterday',
      label: '昨日',
      dateLabel: formatBeijingMonthDay(yesterdayKey),
      includeDateInMoment: false,
      roomAgg: mergeRoomBuckets([roomYesterday]),
      userAgg: mergeUserBuckets([userYesterday]),
    }),
    buildPeriodSnapshot({
      id: '7d',
      label: '近 7 天',
      dateLabel: `${formatBeijingMonthDay(last7Keys[0])} — ${formatBeijingMonthDay(yesterdayKey)}`,
      includeDateInMoment: true,
      roomAgg: mergeRoomBuckets(room7d),
      userAgg: mergeUserBuckets(user7d),
    }),
    buildPeriodSnapshot({
      id: '30d',
      label: '近 30 天',
      dateLabel: `${formatBeijingMonthDay(last30Keys[0])} — ${formatBeijingMonthDay(yesterdayKey)}`,
      includeDateInMoment: true,
      roomAgg: mergeRoomBuckets(room30d),
      userAgg: mergeUserBuckets(user30d),
    }),
    buildPeriodSnapshot({
      id: 'total',
      label: '累计',
      dateLabel: totalDateLabel,
      includeDateInMoment: true,
      roomAgg: mergeRoomBuckets([roomTotal]),
      userAgg: mergeUserBuckets([userTotal]),
    }),
  ];

  return {
    roomId: rid,
    generatedAt: nowMs,
    hasPersonalIdentity: Boolean(uid),
    periods,
  };
}

export function _resetListeningStatsForTests() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  bucketCache.clear();
  dirtyBuckets.clear();
  loadingPromises.clear();
  activeSockets.clear();
  roomRounds.clear();
  userRounds.clear();
}
