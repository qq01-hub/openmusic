import { evalRedisScript } from './redisScripts.js';
import { FAVORITE_OWNER_ACTIVE_LUA } from './accountDataGuard.js';
import { createLatestWriteQueue } from './coalescedRoomWrites.js';
import { decryptRoomSecrets, encryptRoomSecrets } from './roomCredentialCrypto.js';
import { getRuntimeConfig } from './runtimeConfig.js';
import { randomBytes } from 'node:crypto';
import { createLogger, incrementMetric } from './logger.js';
import { createRoomChatStore, roomChatKey, ROOM_CHAT_STORAGE_VERSION } from './roomChatStorage.js';
import { appendMissingFavoriteSongs, appendMissingFavoriteAlbums, favoriteAlbumKey, MAX_FAVORITE_ALBUMS } from './favoritesSync.js';
import { expireMigratedFavoriteSource } from './favoriteRetention.js';
import { invalidateUserFavoritesCache } from './roomBlend.js';
import { recordRuntimeEvent } from './adminRuntimeLog.js';

export const ROOM_IDS_KEY = 'openmusic:room_ids';
export const roomKey = (id) => `openmusic:room:${id}`;
export const roomHighlightsKey = (id) => `openmusic:room_highlights:${String(id || '').trim().toUpperCase()}`;
const accountRoomsKey = (accountId) => `openmusic:account:rooms:${accountId}`;
const log = createLogger('room-storage');

let redisClient = null;
let enabled = false;
const roomChatStore = createRoomChatStore({
  getClient: () => (enabled ? redisClient : null),
  onMode: (roomId, mode) => { if (mode !== 'noop') incrementMetric('room_chat_storage_total', { mode }); },
});
let redisInitPromise;
const roomStorageOperations = new Map();
const roomWriteQueue = createLatestWriteQueue({
  idleDelayMs: 100,
  write: (id, snapshot) => enqueueRoomStorageOperation(id, () => saveRoomToStorageNow(snapshot)),
  onError: (err) => {
    incrementMetric('room_storage_retry_total');
    recordRuntimeEvent({
      level: 'warn',
      scope: 'redis',
      code: 'ROOM_WRITE_RETRY',
      message: '房间状态异步落盘失败，已进入队列重试',
      detail: err?.message || '',
    });
  },
});

function parseRedisDb(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return undefined;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function getRedisConnectionOptions(env = process.env) {
  const url = String(env.REDIS_URL || '').trim();
  const host = String(env.REDIS_HOST || '').trim();

  if (!url && !host) return null;

  const username = String(env.REDIS_USERNAME || '').trim();
  const password = String(env.REDIS_PASSWORD || '').trim();
  const database = parseRedisDb(env.REDIS_DB);

  if (url) {
    const options = { url, disableOfflineQueue: true, commandsQueueMaxLength: 4096, socket: { connectTimeout: 5000 } };
    if (username) options.username = username;
    if (password) options.password = password;
    if (database !== undefined) options.database = database;
    return options;
  }

  const port = parseInt(env.REDIS_PORT || '6379', 10) || 6379;
  const options = {
    socket: { host, port, connectTimeout: 5000 },
    disableOfflineQueue: true, commandsQueueMaxLength: 4096,
  };
  if (username) options.username = username;
  if (password) options.password = password;
  if (database !== undefined) options.database = database;
  return options;
}

function describeRedisTarget(options) {
  if (options.url) {
    try {
      const parsed = new URL(options.url);
      const db = options.database ?? (parsed.pathname?.replace(/^\//, '') || '0');
      return `${parsed.hostname}:${parsed.port || 6379} db=${db}`;
    } catch {
      return 'REDIS_URL';
    }
  }
  const host = options.socket?.host || 'localhost';
  const port = options.socket?.port || 6379;
  const db = options.database ?? 0;
  return `${host}:${port} db=${db}`;
}

export function isRedisEnabled() {
  return enabled;
}

export function getRedisClient() {
  return enabled ? redisClient : null;
}

/** 仅供测试注入假 Redis 客户端（与 roomCreateGuard 的 _set...ForTests 同惯例） */
export function _setRoomStorageClientForTests(client) {
  roomChatStore.forgetAll();
  redisClient = client || null;
  enabled = Boolean(client);
  redisInitPromise = undefined;
}

/** .env 中是否配置了 Redis 连接（未配置视为首次部署，进入安装向导） */
export function hasRedisEnvConfig() {
  return Boolean(
    (process.env.REDIS_URL || '').trim()
    || (process.env.REDIS_HOST || '').trim(),
  );
}

export function initRoomStorage() {
  if (redisInitPromise) return redisInitPromise;
  redisInitPromise = initializeRoomStorage().finally(() => { redisInitPromise = undefined; });
  return redisInitPromise;
}

async function initializeRoomStorage() {
  if (redisClient?.isOpen) return enabled;
  if (redisClient) {
    redisClient = null;
    enabled = false;
  }

  const options = getRedisConnectionOptions();
  if (!options) {
    log.info('redis_not_configured');
    return false;
  }

  try {
    const { createClient } = await import('redis');
    let connected = false;
    options.socket = { ...options.socket, reconnectStrategy: retries => !connected && retries >= 3
      ? new Error('Redis initial connection retry budget exhausted')
      : Math.min(250 * (2 ** Math.min(retries, 5)), 5000) + Math.floor(Math.random() * 200) };
    redisClient = createClient(options);
    redisClient.on('ready', () => {
      connected = true;
      roomChatStore.forgetAll();
    });
    redisClient.on('error', (err) => {
      incrementMetric('redis_error_total', { phase: 'runtime' });
      log.error('redis_runtime_error', { error: err });
      recordRuntimeEvent({
        level: 'error',
        scope: 'redis',
        code: 'REDIS_RUNTIME',
        message: `Redis 运行期错误：${err?.message || '连接异常'}`,
      });
    });
    await redisClient.connect();
    enabled = true;
    log.info('redis_connected', { target: describeRedisTarget(options) });
    return true;
  } catch (err) {
    incrementMetric('redis_error_total', { phase: 'connect' });
    log.error('redis_connect_failed', { error: err });
    recordRuntimeEvent({
      level: 'error',
      scope: 'redis',
      code: 'REDIS_CONNECT',
      message: `Redis 连接失败：${err?.message || '无法连接'}`,
    });
    redisClient = null;
    enabled = false;
    return false;
  }
}

export async function loadAllRoomsFromStorage() {
  if (!enabled || !redisClient) return [];

  const rooms = [];
  const seen = new Set();
  for await (const batch of redisClient.sScanIterator(ROOM_IDS_KEY, { COUNT: 100 })) {
    const ids = batch.filter(id => !seen.has(id));
    ids.forEach(id => seen.add(id));
    for (let offset = 0; offset < ids.length; offset += 100) {
      const chunk = ids.slice(offset, offset + 100);
      const values = await redisClient.mGet(chunk.map(roomKey));
      const parsedRooms = [];
      for (let index = 0; index < values.length; index++) {
        if (!values[index]) continue;
        try {
          parsedRooms.push(JSON.parse(values[index]));
        } catch (err) {
          incrementMetric('redis_error_total', { phase: 'load_room' });
          log.warn('redis_room_payload_invalid', { roomId: chunk[index], error: err });
        }
      }
      // chat 列表按 chunk 并行加载，避免房间多时逐房串行往返拖慢启动
      await Promise.all(parsedRooms.map(async (room) => {
        try {
          if (Array.isArray(room.messages)) {
            // 旧格式：聊天内嵌在快照里。内存中照常交给 restore 使用，
            // 同时迁移到独立 chat 列表并把主快照改写为新格式（幂等，失败下次启动重试）。
            const legacyMessages = room.messages;
            try {
              await roomChatStore.migrateLegacy(room.id, legacyMessages);
              // 注意：此处 room.musicAccountSecrets 仍是存储形态（密文），必须原样写回，禁止二次加密
              const migrated = { ...room, chatStorageVersion: ROOM_CHAT_STORAGE_VERSION };
              delete migrated.messages;
              await redisClient.set(roomKey(room.id), JSON.stringify(migrated));
            } catch (migrationErr) {
              incrementMetric('redis_error_total', { phase: 'migrate_room_chat' });
              log.warn('redis_room_chat_migration_failed', { roomId: room.id, error: migrationErr });
            }
          } else {
            room.messages = await roomChatStore.loadChat(room.id);
            roomChatStore.noteLoaded(room.id, room.messages);
          }
          room.musicAccountSecrets = decryptRoomSecrets(room.musicAccountSecrets, room.id);
          rooms.push(room);
        } catch (err) {
          incrementMetric('redis_error_total', { phase: 'load_room' });
          log.warn('redis_room_payload_invalid', { roomId: room.id, error: err });
        }
      }));
    }
  }

  return rooms;
}

async function saveRoomToStorageNow(roomSnapshot) {
  if (!enabled || !redisClient) return;

  try {
    // 聊天拆到独立列表键，主快照不再内嵌 messages（chatStorageVersion 标记新格式）。
    // 快照未带 messages 字段时不动 chat 键，保持旧行为。
    const hasChat = Array.isArray(roomSnapshot.messages);
    if (hasChat) await roomChatStore.saveChat(roomSnapshot.id, roomSnapshot.messages);
    const persisted = {
      ...roomSnapshot,
      musicAccountSecrets: encryptRoomSecrets(roomSnapshot.musicAccountSecrets, roomSnapshot.id),
    };
    if (hasChat) {
      delete persisted.messages;
      persisted.chatStorageVersion = ROOM_CHAT_STORAGE_VERSION;
    }
    const payload = JSON.stringify(persisted);
    const transaction = redisClient.multi().set(roomKey(roomSnapshot.id), payload).sAdd(ROOM_IDS_KEY, roomSnapshot.id);
    if (roomSnapshot.ownerAccountId) transaction.sAdd(accountRoomsKey(roomSnapshot.ownerAccountId), String(roomSnapshot.id).trim().toUpperCase());
    await transaction.exec();
  } catch (err) {
    incrementMetric('redis_error_total', { phase: 'save_room' });
    log.error('redis_save_room_failed', { roomId: roomSnapshot.id, error: err });
    throw err;
  }
}

function enqueueRoomStorageOperation(roomId, operation) {
  const id = String(roomId || '').trim().toUpperCase();
  const previous = roomStorageOperations.get(id) || Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(operation)
    .finally(() => {
      if (roomStorageOperations.get(id) === next) roomStorageOperations.delete(id);
    });
  roomStorageOperations.set(id, next);
  return next;
}

export function saveRoomToStorage(roomSnapshot) {
  if (!enabled || !redisClient) return Promise.resolve();
  cancelQueuedRoomSave(roomSnapshot?.id);
  return enqueueRoomStorageOperation(roomSnapshot?.id, () => saveRoomToStorageNow(roomSnapshot));
}

/** 每房间最多保留一个最新待写快照，最多八个房间并发落盘 */
export function queueSaveRoomToStorage(roomSnapshot) {
  if (!enabled || !redisClient) return;
  const id = String(roomSnapshot?.id || '').trim().toUpperCase();
  if (!id) return;
  if (roomWriteQueue.enqueue(id, { ...roomSnapshot, id })) incrementMetric('room_storage_coalesced_total');
}

export function cancelQueuedRoomSave(roomId) {
  roomWriteQueue.cancel(String(roomId || '').trim().toUpperCase());
}

export function getRoomWriteQueueStats() {
  return { pendingRooms: roomWriteQueue.pendingCount, activeRooms: roomWriteQueue.activeCount, serializedRoomOperations: roomStorageOperations.size };
}

/** 供后台概览展示的轻量 Redis 健康与内存水位摘要（安全降级，绝不阻塞接口） */
export async function getRedisHealthSummary() {
  if (!enabled || !redisClient) {
    return { enabled: false, usedMemoryMb: 0, maxMemoryMb: 0, dbSize: 0, usagePercent: null };
  }
  try {
    const [infoText, dbSize] = await Promise.all([
      redisClient.info('memory'),
      redisClient.dbSize(),
    ]);
    const usedBytes = Number(infoText.match(/used_memory:(\d+)/)?.[1] || 0);
    const maxBytes = Number(infoText.match(/maxmemory:(\d+)/)?.[1] || 0);
    const usedMemoryMb = Number((usedBytes / (1024 * 1024)).toFixed(1));
    const maxMemoryMb = maxBytes > 0 ? Number((maxBytes / (1024 * 1024)).toFixed(1)) : 0;
    const usagePercent = maxBytes > 0 ? Number(((usedBytes / maxBytes) * 100).toFixed(1)) : null;
    return {
      enabled: true,
      usedMemoryMb,
      maxMemoryMb,
      dbSize: Number(dbSize) || 0,
      usagePercent,
    };
  } catch {
    return { enabled: true, usedMemoryMb: 0, maxMemoryMb: 0, dbSize: 0, usagePercent: null };
  }
}

export async function flushRoomStorageWrites() {
  await roomWriteQueue.flush();
  await Promise.all([...roomStorageOperations.values()]);
}

export async function deleteRoomFromStorage(roomId, accountId = '') {
  if (!enabled || !redisClient) return;

  cancelQueuedRoomSave(roomId);
  return enqueueRoomStorageOperation(roomId, async () => {
    roomChatStore.forget(roomId);
    try {
      const transaction = redisClient.multi()
        .del(roomKey(roomId))
        .del(roomChatKey(roomId))
        .del(roomHighlightsKey(roomId))
        .sRem(ROOM_IDS_KEY, roomId);
      if (accountId) transaction.sRem(accountRoomsKey(accountId), String(roomId || '').trim().toUpperCase());
      await transaction.exec();
    } catch (err) {
      incrementMetric('redis_error_total', { phase: 'delete_room' });
      log.error('redis_delete_room_failed', { roomId, error: err });
    }
  });
}

export async function addRoomToAccountIndex(accountId, roomId) {
  const aid = String(accountId || '').trim();
  const rid = String(roomId || '').trim().toUpperCase();
  if (!enabled || !redisClient || !aid || !rid) return false;
  return enqueueRoomStorageOperation(rid, async () => {
    try {
      await redisClient.sAdd(accountRoomsKey(aid), rid);
      return true;
    } catch (err) {
      incrementMetric('redis_error_total', { phase: 'account_room_index_add' });
      log.error('redis_account_room_index_add_failed', { accountId: aid, roomId: rid, error: err });
      return false;
    }
  });
}

export async function removeRoomFromAccountIndex(accountId, roomId) {
  const aid = String(accountId || '').trim();
  const rid = String(roomId || '').trim().toUpperCase();
  if (!enabled || !redisClient || !aid || !rid) return false;
  return enqueueRoomStorageOperation(rid, async () => {
    try {
      await redisClient.sRem(accountRoomsKey(aid), rid);
      return true;
    } catch (err) {
      incrementMetric('redis_error_total', { phase: 'account_room_index_remove' });
      log.error('redis_account_room_index_remove_failed', { accountId: aid, roomId: rid, error: err });
      return false;
    }
  });
}

export async function listRoomIdsForAccount(accountId) {
  const aid = String(accountId || '').trim();
  if (!enabled || !redisClient || !aid) return [];
  try {
    return await redisClient.sMembers(accountRoomsKey(aid));
  } catch (err) {
    incrementMetric('redis_error_total', { phase: 'account_room_index_list' });
    log.error('redis_account_room_index_list_failed', { accountId: aid, error: err });
    return null;
  }
}

const FAVORITES_PREFIX = 'openmusic:favorites:';
const FAVORITE_CATEGORIES_PREFIX = 'openmusic:favorite-categories:';
const FAVORITE_ALBUMS_PREFIX = 'openmusic:favorite-albums:';
const MAX_FAVORITES = 5000;
const MAX_FAVORITE_CATEGORIES = 50;
const MAX_FAVORITE_CATEGORY_NAME_LENGTH = 30;
const FAVORITES_CAS_RETRIES = 8;
const FAVORITE_SHARE_PREFIX = 'openmusic:favorite-share:';
const FAVORITE_SHARE_OWNER_PREFIX = 'openmusic:favorite-share-owner:';
const FAVORITE_SHARE_TOKEN_BYTES = 6;
const FAVORITE_SHARE_TOKEN_LENGTH = 8;
const FAVORITE_SHARE_VERSION = 3;
const NETEASE_CLOUD_IDS_PREFIX = 'openmusic:netease_cloud_ids:';
const NETEASE_CLOUD_IDS_TTL_SEC = 90 * 24 * 60 * 60;
const MAX_NETEASE_CLOUD_IDS_PER_BATCH = 20000;
const NETEASE_CLOUD_IDS_CHUNK_SIZE = 500;
const FAVORITES_CAS_SCRIPT = `${FAVORITE_OWNER_ACTIVE_LUA}
local current = redis.call('GET', KEYS[1])
if ARGV[1] == '0' then
  if current then return 0 end
elseif not current or current ~= ARGV[2] then
  return 0
end
if ARGV[3] == '[]' then
  if current then redis.call('DEL', KEYS[1]) end
elseif current ~= ARGV[3] then
  local pttl = redis.call('PTTL', KEYS[1])
  if pttl >= 0 then
    local px = pttl > 0 and pttl or 1
    redis.call('SET', KEYS[1], ARGV[3], 'PX', px)
  else
    redis.call('SET', KEYS[1], ARGV[3])
  end
end
return 1
`;
const FAVORITE_COLLECTION_CAS_SCRIPT = `${FAVORITE_OWNER_ACTIVE_LUA}
for i = 1, #KEYS do
  local offset = (i - 1) * 3
  local current = redis.call('GET', KEYS[i])
  if ARGV[offset + 1] == '0' then
    if current then return 0 end
  elseif not current or current ~= ARGV[offset + 2] then
    return 0
  end
end
for i = 1, #KEYS do
  local offset = (i - 1) * 3
  if ARGV[offset + 3] == '[]' then
    if ARGV[offset + 1] ~= '0' then redis.call('DEL', KEYS[i]) end
  elseif ARGV[offset + 2] ~= ARGV[offset + 3] then
    local pttl = redis.call('PTTL', KEYS[i])
    if pttl >= 0 then
      local px = pttl > 0 and pttl or 1
      redis.call('SET', KEYS[i], ARGV[offset + 3], 'PX', px)
    else
      redis.call('SET', KEYS[i], ARGV[offset + 3])
    end
  end
end
return 1
`;

function favoriteKey(userId) {
  return `${FAVORITES_PREFIX}${userId}`;
}

function favoriteCategoriesKey(userId) {
  return `${FAVORITE_CATEGORIES_PREFIX}${userId}`;
}

function favoriteAlbumsKey(userId) {
  return `${FAVORITE_ALBUMS_PREFIX}${userId}`;
}

function songFavoriteId(song) {
  return `${song?.source || 'netease'}:${song?.id || ''}`;
}

function normalizeFavoriteCategoryName(value) {
  return String(value || '').trim().slice(0, MAX_FAVORITE_CATEGORY_NAME_LENGTH);
}

export function applyFavoriteCategory(items, favorite, category) {
  const targetId = songFavoriteId(favorite);
  const nextCategory = normalizeFavoriteCategoryName(category);
  return items.map((item) => {
    if (songFavoriteId(item) !== targetId) return item;
    if (nextCategory) return { ...item, category: nextCategory };
    const { category: _category, ...withoutCategory } = item;
    return withoutCategory;
  });
}

function normalizeFavoriteSong(song) {
  if (!song || typeof song !== 'object') return null;
  const id = String(song.id || '').trim();
  const source = String(song.source || 'netease').trim();
  const name = String(song.name || '').trim();
  const artist = String(song.artist || '').trim();
  if (!id || !source || !name) return null;
  return {
    id,
    source,
    name,
    artist,
    album: String(song.album || '').trim(),
    pic: String(song.pic || '').trim(),
    duration: Number.isFinite(Number(song.duration)) ? Number(song.duration) : undefined,
    url: song.url ? String(song.url) : undefined,
    lrc: song.lrc ? String(song.lrc) : undefined,
    ...(source === 'netease' && song.isCloud === true ? { isCloud: true } : {}),
    ...(normalizeFavoriteCategoryName(song.category) ? { category: normalizeFavoriteCategoryName(song.category) } : {}),
    favoritedAt: Date.now(),
  };
}

function parseFavorites(raw) {
  if (raw == null) return [];
  try {
    const items = JSON.parse(raw);
    if (Array.isArray(items)) return items;
  } catch {
    // 损坏的数据不能按空收藏处理，否则下次写入会覆盖原始内容。
  }
  throw new Error('收藏数据读取失败，请稍后重试');
}

async function readFavoritesSnapshot(userId) {
  if (!enabled || !redisClient) throw new Error('收藏存储暂不可用，请稍后重试');
  const raw = await redisClient.get(favoriteKey(userId));
  return { raw, items: parseFavorites(raw) };
}

async function readFavorites(userId) {
  const snapshot = await readFavoritesSnapshot(userId);
  return snapshot.items;
}

function capFavorites(items) {
  return items.slice(0, MAX_FAVORITES);
}

async function compareAndSwapFavorites(userId, expectedRaw, items) {
  if (!enabled || !redisClient) throw new Error('Redis 不可用，收藏无法保存');
  const result = await evalRedisScript(redisClient, FAVORITES_CAS_SCRIPT, {
    keys: [favoriteKey(userId)],
    arguments: [
      expectedRaw === null ? '0' : '1',
      expectedRaw || '',
      JSON.stringify(capFavorites(items)),
    ],
  });
  return Number(result) === 1;
}

async function mutateFavoritesAtomically(userId, update) {
  if (!enabled || !redisClient) throw new Error('Redis 不可用，收藏无法保存');
  for (let attempt = 0; attempt < FAVORITES_CAS_RETRIES; attempt += 1) {
    const snapshot = await readFavoritesSnapshot(userId);
    const mutation = update(snapshot.items);
    let items = capFavorites(mutation.items);
    let success;
    if (items.some(item => item.category)) {
      const categories = await readFavoriteCategorySnapshot(userId);
      items = items.map(item => {
        if (!item.category) return item;
        const category = categories.categories.find(name => name.toLowerCase() === String(item.category).trim().toLowerCase());
        if (category) return { ...item, category };
        const { category: _category, ...uncategorized } = item;
        return uncategorized;
      });
      success = Number(await evalRedisScript(redisClient, FAVORITE_COLLECTION_CAS_SCRIPT, {
        keys: [favoriteCategoriesKey(userId), favoriteKey(userId)],
        arguments: [
          categories.raw === null ? '0' : '1', categories.raw || '', JSON.stringify(categories.categories),
          snapshot.raw === null ? '0' : '1', snapshot.raw || '', JSON.stringify(items),
        ],
      })) === 1;
    } else {
      success = await compareAndSwapFavorites(userId, snapshot.raw, items);
    }
    if (success) {
      return { ...mutation, items };
    }
  }
  const error = new Error('收藏状态已被并发修改，请重试');
  error.code = 'FAVORITES_CONFLICT';
  throw error;
}

export async function listFavoriteSongs(userId) {
  const id = String(userId || '').trim();
  if (!id) return [];
  return readFavorites(id);
}

export async function retainMigratedFavoriteSource(userId) {
  const id = String(userId || '').trim();
  if (!id || !enabled || !redisClient) return false;
  try {
    return await expireMigratedFavoriteSource(redisClient, [
      favoriteKey(id),
      favoriteCategoriesKey(id),
      favoriteAlbumsKey(id),
    ]);
  } catch (error) {
    incrementMetric('redis_error_total', { phase: 'favorite_migration_source_retention' });
    log.error('favorite_migration_source_retention_failed', { userId: id, error });
    return false;
  }
}

async function readFavoriteCategorySnapshot(id) {
  if (!enabled || !redisClient) throw new Error('收藏分类存储暂不可用');
  const raw = await redisClient.get(favoriteCategoriesKey(id));
  let categories;
  try { categories = raw === null ? [] : JSON.parse(raw); } catch { throw new Error('收藏分类数据损坏，未覆盖原数据'); }
  if (!Array.isArray(categories) || categories.some(value => typeof value !== 'string')) throw new Error('收藏分类数据损坏，未覆盖原数据');
  return { raw, categories: categories.slice(0, MAX_FAVORITE_CATEGORIES) };
}

async function mutateFavoriteCategories(id, update) {
  for (let attempt = 0; attempt < FAVORITES_CAS_RETRIES; attempt++) {
    const snapshot = await readFavoriteCategorySnapshot(id);
    const result = update(snapshot.categories);
    if (result.error) return result;
    const success = await evalRedisScript(redisClient, FAVORITES_CAS_SCRIPT, {
      keys: [favoriteCategoriesKey(id)], arguments: [snapshot.raw === null ? '0' : '1', snapshot.raw || '', JSON.stringify(result.categories)],
    });
    if (Number(success) === 1) return result;
  }
  return { error: '收藏分类已被并发修改，请重试' };
}

export async function listFavoriteCategories(userId) {
  const id = String(userId || '').trim();
  if (!id) return [];
  return (await readFavoriteCategorySnapshot(id)).categories;
}

export async function importFavoriteCategories(userId, categories) {
  const id = String(userId || '').trim();
  if (!id || !Array.isArray(categories)) return { error: '收藏分类数据格式无效' };
  try {
    return await mutateFavoriteCategories(id, current => {
      const next = [...current];
      for (const value of categories) {
        const name = normalizeFavoriteCategoryName(value);
        if (!name || next.some(item => item.toLowerCase() === name.toLowerCase())) continue;
        if (next.length >= MAX_FAVORITE_CATEGORIES) break;
        next.push(name);
      }
      return { categories: next };
    });
  } catch (error) { return { error: error.message || '收藏分类保存失败' }; }
}

export async function createFavoriteCategory(userId, name) {
  const id = String(userId || '').trim();
  const rawCategoryName = String(name || '').trim();
  const categoryName = normalizeFavoriteCategoryName(rawCategoryName);
  if (!id) return { error: '用户身份无效' };
  if (!categoryName || categoryName.length !== rawCategoryName.length) return { error: `分类名称需为 1-${MAX_FAVORITE_CATEGORY_NAME_LENGTH} 个字符` };
  if (categoryName === '未分类') return { error: '“未分类”是系统分类，不能重复创建' };
  try {
    return await mutateFavoriteCategories(id, categories => {
      if (categories.some(value => value.toLowerCase() === categoryName.toLowerCase())) return { error: '该分类已存在' };
      if (categories.length >= MAX_FAVORITE_CATEGORIES) return { error: '自定义分类已达到上限' };
      return { categories: [...categories, categoryName], category: categoryName };
    });
  } catch (error) { return { error: error.message || '分类保存失败' }; }
}

export async function renameFavoriteCategory(userId, oldName, newName) {
  const id = String(userId || '').trim();
  const rawOldName = typeof oldName === 'string' ? oldName.trim() : '';
  const sourceCategory = normalizeFavoriteCategoryName(rawOldName);
  const rawNewName = typeof newName === 'string' ? newName.trim() : '';
  const targetCategory = normalizeFavoriteCategoryName(rawNewName);
  if (!id) return { error: '用户身份无效', code: 'AUTH_REQUIRED' };
  if (!sourceCategory || sourceCategory !== rawOldName || sourceCategory === '未分类' || sourceCategory === '全部收藏') {
    return { error: '原收藏分类无效', code: 'INVALID_FAVORITE_CATEGORY' };
  }
  if (!targetCategory || targetCategory.length !== rawNewName.length) {
    return { error: `分类名称需为 1-${MAX_FAVORITE_CATEGORY_NAME_LENGTH} 个字符`, code: 'INVALID_FAVORITE_CATEGORY' };
  }
  if (targetCategory === '未分类' || targetCategory === '全部收藏') {
    return { error: `“${targetCategory}”是系统分类，不能使用该名称`, code: 'INVALID_FAVORITE_CATEGORY' };
  }
  try {
    for (let attempt = 0; attempt < FAVORITES_CAS_RETRIES; attempt++) {
      const [categorySnapshot, favoriteSnapshot] = await Promise.all([
        readFavoriteCategorySnapshot(id), readFavoritesSnapshot(id),
      ]);
      const existingIndex = categorySnapshot.categories.findIndex(item => item.toLowerCase() === sourceCategory.toLowerCase());
      if (existingIndex < 0) {
        return { error: '原收藏分类不存在', code: 'FAVORITE_CATEGORY_NOT_FOUND' };
      }
      if (categorySnapshot.categories.some((item, idx) => idx !== existingIndex && item.toLowerCase() === targetCategory.toLowerCase())) {
        return { error: '该分类已存在', code: 'FAVORITE_CATEGORY_EXISTS' };
      }
      if (categorySnapshot.categories[existingIndex] === targetCategory) {
        return { category: targetCategory, categories: categorySnapshot.categories, favorites: favoriteSnapshot.items };
      }
      const categories = categorySnapshot.categories.map((item, idx) => (idx === existingIndex ? targetCategory : item));
      const favorites = favoriteSnapshot.items.map(item => (
        String(item.category || '').trim().toLowerCase() === sourceCategory.toLowerCase()
          ? { ...item, category: targetCategory }
          : item
      ));
      const success = await evalRedisScript(redisClient, FAVORITE_COLLECTION_CAS_SCRIPT, {
        keys: [favoriteCategoriesKey(id), favoriteKey(id)],
        arguments: [
          categorySnapshot.raw === null ? '0' : '1', categorySnapshot.raw || '', JSON.stringify(categories),
          favoriteSnapshot.raw === null ? '0' : '1', favoriteSnapshot.raw || '', JSON.stringify(favorites),
        ],
      });
      if (Number(success) === 1) return { category: targetCategory, categories, favorites };
    }
    return { error: '收藏状态已被并发修改，请重试', code: 'FAVORITES_CONFLICT' };
  } catch {
    return { error: '分类改名失败，请稍后重试', code: 'FAVORITES_STORAGE_ERROR' };
  }
}

export async function deleteFavoriteCategory(userId, name, keepSongs = true) {
  const id = String(userId || '').trim();
  const rawName = typeof name === 'string' ? name.trim() : '';
  const categoryName = normalizeFavoriteCategoryName(rawName);
  if (!id || !categoryName || categoryName !== rawName || categoryName === '未分类' || typeof keepSongs !== 'boolean') {
    return { error: '收藏分类无效', code: 'INVALID_FAVORITE_CATEGORY' };
  }
  try {
    for (let attempt = 0; attempt < FAVORITES_CAS_RETRIES; attempt++) {
      const [categorySnapshot, favoriteSnapshot] = await Promise.all([
        readFavoriteCategorySnapshot(id), readFavoritesSnapshot(id),
      ]);
      const categories = categorySnapshot.categories.filter(item => item.toLowerCase() !== categoryName.toLowerCase());
      const favorites = favoriteSnapshot.items.flatMap(item => {
        if (String(item.category || '').trim().toLowerCase() !== categoryName.toLowerCase()) return [item];
        if (!keepSongs) return [];
        const { category: _category, ...uncategorized } = item;
        return [uncategorized];
      });
      // 同时比较并写入两个快照，失败时不产生部分删除
      const success = await evalRedisScript(redisClient, FAVORITE_COLLECTION_CAS_SCRIPT, {
        keys: [favoriteCategoriesKey(id), favoriteKey(id)],
        arguments: [
          categorySnapshot.raw === null ? '0' : '1', categorySnapshot.raw || '', JSON.stringify(categories),
          favoriteSnapshot.raw === null ? '0' : '1', favoriteSnapshot.raw || '', JSON.stringify(favorites),
        ],
      });
      if (Number(success) === 1) return { categories, favorites };
    }
    return { error: '收藏状态已被并发修改，请重试', code: 'FAVORITES_CONFLICT' };
  } catch (error) { return { error: error.message || '分类删除失败', code: 'FAVORITES_STORAGE_ERROR' }; }
}

export async function setFavoriteCategory(userId, favorite, category) {
  const id = String(userId || '').trim();
  const favoriteId = songFavoriteId(favorite);
  const rawCategory = String(category || '').trim();
  const categoryName = normalizeFavoriteCategoryName(rawCategory);
  if (!id || !favoriteId || favoriteId.endsWith(':')) return { error: '收藏歌曲无效' };
  if (rawCategory && (!categoryName || categoryName.length !== rawCategory.length)) {
    return { error: `分类名称需为 1-${MAX_FAVORITE_CATEGORY_NAME_LENGTH} 个字符` };
  }

  try {
    for (let attempt = 0; attempt < FAVORITES_CAS_RETRIES; attempt++) {
      const [categorySnapshot, favoriteSnapshot] = await Promise.all([
        readFavoriteCategorySnapshot(id), readFavoritesSnapshot(id),
      ]);
      const resolvedCategory = categoryName
        ? categorySnapshot.categories.find(item => item.toLowerCase() === categoryName.toLowerCase()) || ''
        : '';
      if (categoryName && !resolvedCategory) return { error: '请选择已创建的收藏分类' };
      if (!favoriteSnapshot.items.some(item => songFavoriteId(item) === favoriteId)) return { error: '收藏歌曲不存在' };
      const favorites = applyFavoriteCategory(favoriteSnapshot.items, favorite, resolvedCategory);
      const success = await evalRedisScript(redisClient, FAVORITE_COLLECTION_CAS_SCRIPT, {
        keys: [favoriteCategoriesKey(id), favoriteKey(id)],
        arguments: [
          categorySnapshot.raw === null ? '0' : '1', categorySnapshot.raw || '', JSON.stringify(categorySnapshot.categories),
          favoriteSnapshot.raw === null ? '0' : '1', favoriteSnapshot.raw || '', JSON.stringify(favorites),
        ],
      });
      if (Number(success) === 1) return { favorites, category: resolvedCategory || null };
    }
    return { error: '收藏状态已被并发修改，请重试' };
  } catch (err) {
    return { error: err.message || '收藏分类保存失败' };
  }
}

export async function setFavoriteSong(userId, song, favorite) {
  const id = String(userId || '').trim();
  const clean = normalizeFavoriteSong(song);
  if (!id || !clean) return { error: '收藏歌曲无效' };

  try {
    const mutation = await mutateFavoritesAtomically(id, (items) => {
      const favId = songFavoriteId(clean);
      const exists = items.some((item) => songFavoriteId(item) === favId);
      let next = items;
      if (favorite && !exists) {
        next = [clean, ...items];
      } else if (favorite && exists && clean.isCloud === true) {
        next = items.map((item) => (songFavoriteId(item) === favId && item.isCloud !== true ? { ...item, isCloud: true } : item));
      } else if (!favorite && exists) {
        next = items.filter((item) => songFavoriteId(item) !== favId);
      }
      return { items: next };
    });
    invalidateUserFavoritesCache(id);
    return { favorites: mutation.items, favorite: Boolean(favorite) };
  } catch (err) {
    return { error: err.message || '收藏保存失败' };
  }
}

function normalizeStoredFavoriteAlbum(album) {
  if (!album || typeof album !== 'object' || Array.isArray(album)) return null;
  const id = String(album.id || '').trim();
  const rawSource = String(album.source || album.platform || '').trim().toLowerCase();
  const source = rawSource === 'qq' ? 'tencent' : rawSource;
  const name = String(album.name || album.title || '').trim().slice(0, 200);
  if (!id || !['netease', 'tencent', 'kugou', 'qishui'].includes(source) || !name) return null;
  const artist = String(album.artist || album.author || '').trim().slice(0, 200);
  const pic = String(album.pic || album.coverImgUrl || '').trim().slice(0, 1000);
  const rawTrackCount = Number(album.trackCount);
  const trackCount = Number.isFinite(rawTrackCount) && rawTrackCount >= 0
    ? Math.min(10000, Math.floor(rawTrackCount))
    : undefined;
  const publishTime = String(album.publishTime || '').trim().slice(0, 32);
  const savedAt = Number.isFinite(Number(album.savedAt)) && Number(album.savedAt) > 0
    ? Math.floor(Number(album.savedAt))
    : Date.now();
  return {
    id,
    source,
    name,
    artist,
    ...(pic ? { pic } : {}),
    ...(trackCount !== undefined ? { trackCount } : {}),
    ...(publishTime ? { publishTime } : {}),
    savedAt,
  };
}

function parseFavoriteAlbums(raw) {
  if (raw === null || raw === undefined) return [];
  try {
    const items = JSON.parse(raw);
    if (Array.isArray(items)) return items;
  } catch {
    // 损坏的数据不能按空收藏处理，避免静默覆盖
  }
  throw new Error('专辑收藏数据读取失败，请稍后重试');
}

async function readFavoriteAlbumsSnapshot(userId) {
  if (!enabled || !redisClient) throw new Error('专辑收藏存储暂不可用，请稍后重试');
  const raw = await redisClient.get(favoriteAlbumsKey(userId));
  return { raw, items: parseFavoriteAlbums(raw) };
}

async function mutateFavoriteAlbumsAtomically(userId, update) {
  if (!enabled || !redisClient) throw new Error('Redis 不可用，专辑收藏无法保存');
  for (let attempt = 0; attempt < FAVORITES_CAS_RETRIES; attempt += 1) {
    const snapshot = await readFavoriteAlbumsSnapshot(userId);
    const mutation = update(snapshot.items);
    if (mutation.error) return mutation;
    const items = mutation.items.slice(0, MAX_FAVORITE_ALBUMS);
    const success = Number(await evalRedisScript(redisClient, FAVORITES_CAS_SCRIPT, {
      keys: [favoriteAlbumsKey(userId)],
      arguments: [
        snapshot.raw === null ? '0' : '1',
        snapshot.raw || '',
        JSON.stringify(items),
      ],
    })) === 1;
    if (success) {
      return { ...mutation, items };
    }
  }
  const error = new Error('专辑收藏状态已被并发修改，请重试');
  error.code = 'FAVORITES_CONFLICT';
  throw error;
}

export async function listFavoriteAlbums(userId) {
  const id = String(userId || '').trim();
  if (!id) return [];
  return (await readFavoriteAlbumsSnapshot(id)).items;
}

export async function setFavoriteAlbum(userId, album, favorite) {
  const id = String(userId || '').trim();
  const clean = normalizeStoredFavoriteAlbum(album);
  if (!id || !clean) return { error: '收藏专辑无效' };

  try {
    const mutation = await mutateFavoriteAlbumsAtomically(id, (items) => {
      const targetKey = favoriteAlbumKey(clean);
      const exists = items.some((item) => favoriteAlbumKey(item) === targetKey);
      let next = items;
      if (favorite && !exists) {
        if (items.length >= MAX_FAVORITE_ALBUMS) {
          return { error: `收藏专辑已达上限（最多 ${MAX_FAVORITE_ALBUMS} 张）`, code: 'FAVORITE_ALBUMS_LIMIT' };
        }
        next = [clean, ...items];
      } else if (favorite && exists) {
        next = items.map((item) => (favoriteAlbumKey(item) === targetKey
          ? { ...item, ...clean, savedAt: item.savedAt || clean.savedAt }
          : item));
      } else if (!favorite && exists) {
        next = items.filter((item) => favoriteAlbumKey(item) !== targetKey);
      }
      return { items: next };
    });
    if (mutation.error) return mutation;
    return { albums: mutation.items, favorite: Boolean(favorite), maxAlbums: MAX_FAVORITE_ALBUMS };
  } catch (err) {
    return { error: err.message || '专辑收藏保存失败' };
  }
}

export async function importFavoriteAlbums(userId, albums, options = {}) {
  const id = String(userId || '').trim();
  if (!id || !Array.isArray(albums)) return { error: '专辑收藏数据格式无效' };
  const cleaned = albums.map(normalizeStoredFavoriteAlbum).filter(Boolean);
  if (cleaned.length === 0) {
    return { albums: await listFavoriteAlbums(id), imported: 0, dropped: 0, maxAlbums: MAX_FAVORITE_ALBUMS };
  }

  try {
    const mutation = await mutateFavoriteAlbumsAtomically(id, (items) => {
      if (options.preserveExistingOrder) {
        return appendMissingFavoriteAlbums(items, cleaned, MAX_FAVORITE_ALBUMS);
      }
      const existingKeys = new Set(items.map(favoriteAlbumKey).filter(Boolean));
      const added = [];
      let dropped = 0;
      for (const album of cleaned) {
        const key = favoriteAlbumKey(album);
        if (!key || existingKeys.has(key)) continue;
        existingKeys.add(key);
        if (items.length + added.length < MAX_FAVORITE_ALBUMS) added.push(album);
        else dropped += 1;
      }
      return {
        items: [...added, ...items],
        imported: added.length,
        dropped,
      };
    });
    if (mutation.error) return mutation;
    return {
      albums: mutation.items,
      imported: mutation.imported || 0,
      dropped: mutation.dropped || 0,
      maxAlbums: MAX_FAVORITE_ALBUMS,
    };
  } catch (err) {
    return { error: err.message || '专辑收藏导入失败' };
  }
}

function favoriteShareKey(code) {
  return `${FAVORITE_SHARE_PREFIX}${code}`;
}

function favoriteShareOwnerKey(userId) {
  return `${FAVORITE_SHARE_OWNER_PREFIX}${userId}`;
}

function normalizeFavoriteShareCode(code) {
  return String(code || '').trim();
}

function createFavoriteShareCode() {
  return randomBytes(FAVORITE_SHARE_TOKEN_BYTES).toString('base64url');
}

export function isFavoriteShareCode(code) {
  return new RegExp(`^[A-Za-z0-9_-]{${FAVORITE_SHARE_TOKEN_LENGTH}}$`).test(code);
}

/**
 * 分享固定创建时的收藏快照，令牌到期后不可再读取；不再引用分享者的实时收藏。
 */
export function parseFavoriteShareReference(raw) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    const expiresAt = Number(value?.expiresAt) || 0;
    const songs = Array.isArray(value?.songs) ? value.songs : null;
    if (value?.version !== FAVORITE_SHARE_VERSION || !songs || !expiresAt) return null;
    return { version: FAVORITE_SHARE_VERSION, songs, expiresAt };
  } catch {
    return null;
  }
}

async function invalidateFavoriteShareOwner(userId, code = '') {
  const ownerKey = favoriteShareOwnerKey(userId);
  await evalRedisScript(redisClient, `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`, { keys: [ownerKey], arguments: [code] });
}

async function getExistingFavoriteShare(userId) {
  const ownerKey = favoriteShareOwnerKey(userId);
  const code = normalizeFavoriteShareCode(await redisClient.get(ownerKey));
  if (!isFavoriteShareCode(code)) {
    if (code) await invalidateFavoriteShareOwner(userId, code);
    return null;
  }
  const reference = parseFavoriteShareReference(await redisClient.get(favoriteShareKey(code)));
  if (reference && reference.expiresAt > Date.now()) return { code, reference };
  await redisClient.del(favoriteShareKey(code));
  await invalidateFavoriteShareOwner(userId, code);
  return null;
}

export async function createFavoriteShare(userId) {
  const id = String(userId || '').trim();
  if (!id) return { error: '用户身份无效' };
  if (!enabled || !redisClient) return { error: 'Redis 不可用，分享码无法创建' };

  const existing = await getExistingFavoriteShare(id);
  if (existing) {
    return { code: existing.code, count: existing.reference.songs.length, expiresAt: existing.reference.expiresAt };
  }

  const songs = await listFavoriteSongs(id);
  const favoriteShareTtlMs = getRuntimeConfig().favoriteShareTtlMs;
  const expiresAt = Date.now() + favoriteShareTtlMs;
  const reference = JSON.stringify({
    version: FAVORITE_SHARE_VERSION,
    songs,
    createdAt: Date.now(),
    expiresAt,
  });
  const ttl = Math.max(1, Math.ceil(favoriteShareTtlMs / 1000));

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = createFavoriteShareCode();
    const created = await evalRedisScript(redisClient, `${FAVORITE_OWNER_ACTIVE_LUA}
      if redis.call('EXISTS', KEYS[3]) == 1 then return 0 end
      if not redis.call('SET', KEYS[2], ARGV[1], 'NX', 'EX', ARGV[3]) then return 0 end
      redis.call('SET', KEYS[3], ARGV[2], 'EX', ARGV[3])
      return 1
    `, { keys: [favoriteKey(id), favoriteShareKey(code), favoriteShareOwnerKey(id)], arguments: [reference, code, String(ttl)] });
    if (Number(created) === 1) return { code, count: songs.length, expiresAt };
    const winner = await getExistingFavoriteShare(id);
    if (winner) {
      return { code: winner.code, count: winner.reference.songs.length, expiresAt: winner.reference.expiresAt };
    }
  }
  return { error: '分享码创建失败，请重试' };
}

export async function revokeFavoriteShare(userId) {
  const id = String(userId || '').trim();
  if (!id) return { error: '用户身份无效' };
  if (!enabled || !redisClient) return { error: 'Redis 不可用，分享码无法撤销' };
  const code = normalizeFavoriteShareCode(await redisClient.get(favoriteShareOwnerKey(id)));
  if (!code) return { revoked: false };
  const revoked = await evalRedisScript(redisClient, `
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    redis.call('DEL', KEYS[1])
    if ARGV[2] == '1' then redis.call('DEL', KEYS[2]) end
    return 1
  `, { keys: [favoriteShareOwnerKey(id), favoriteShareKey(code)], arguments: [code, isFavoriteShareCode(code) ? '1' : '0'] });
  return { revoked: revoked === 1 };
}

export async function previewFavoriteShare(code) {
  const normalized = normalizeFavoriteShareCode(code);
  if (!isFavoriteShareCode(normalized) || !enabled || !redisClient) return { error: '分享码无效' };
  const reference = parseFavoriteShareReference(await redisClient.get(favoriteShareKey(normalized)));
  if (!reference) return { error: '分享码无效或已过期' };
  if (reference.expiresAt <= Date.now()) {
    await redisClient.del(favoriteShareKey(normalized));
    return { error: '分享码已过期' };
  }
  return { code: normalized, songs: reference.songs, expiresAt: reference.expiresAt };
}

export async function importFavoriteShare(userId, code, selectedIds) {
  const preview = await previewFavoriteShare(code);
  if (preview.error) return preview;
  if (!Array.isArray(selectedIds) || selectedIds.length === 0 || selectedIds.length > 1000) return { error: '请选择要导入的歌曲' };
  const selected = new Set(selectedIds.map((id) => String(id || '').trim()).filter(Boolean));
  const songs = preview.songs
    .filter((song) => selected.has(songFavoriteId(song)) || selected.has(`${song.source || 'netease'}-${song.id}`))
    .map((song) => {
      if (!song || typeof song !== 'object') return song;
      const { isCloud: _isCloud, ...rest } = song;
      return rest;
    });
  if (!songs.length) return { error: '没有可导入的歌曲' };
  return importFavoriteSongs(userId, songs);
}

export async function importFavoriteSongs(userId, songs, options = {}) {
  const id = String(userId || '').trim();
  if (!id) return { error: '用户身份无效' };
  if (!Array.isArray(songs)) return { error: '收藏数据格式无效' };

  const imported = songs.map(normalizeFavoriteSong).filter(Boolean);
  if (imported.length === 0) return { error: '没有可导入的歌曲' };

  try {
    const mutation = await mutateFavoritesAtomically(id, (items) => {
      // 已有收藏优先保留：导入只填补剩余容量，不能静默挤掉用户旧收藏。
      const current = capFavorites(items);
      if (options.preserveExistingOrder) {
        return appendMissingFavoriteSongs(current, imported, MAX_FAVORITES);
      }
      const seen = new Set(current.map(songFavoriteId));
      const candidates = [];

      for (const song of imported) {
        const favId = songFavoriteId(song);
        if (seen.has(favId)) continue;
        seen.add(favId);
        candidates.push(song);
      }

      const accepted = candidates.slice(0, Math.max(0, MAX_FAVORITES - current.length));
      return {
        items: [...accepted, ...current],
        imported: accepted.length,
        dropped: candidates.length - accepted.length,
      };
    });
    invalidateUserFavoritesCache(id);
    return {
      favorites: mutation.items,
      imported: mutation.imported,
      dropped: mutation.dropped,
      maxFavorites: MAX_FAVORITES,
    };
  } catch (err) {
    return { error: err.message || '收藏保存失败' };
  }
}

function normalizeNeteaseCloudOwnerKey(rawKey) {
  const clean = String(rawKey || '').trim().slice(0, 140);
  if (!clean || !/^(acct|uid):[A-Za-z0-9._:-]+$/.test(clean)) return '';
  return clean;
}

function neteaseCloudIdsKey(ownerKey) {
  return `${NETEASE_CLOUD_IDS_PREFIX}${ownerKey}`;
}

export async function rememberUserNeteaseCloudSongIds(ownerKeys, songIds) {
  if (!enabled || !redisClient) return false;
  const keys = Array.from(new Set((Array.isArray(ownerKeys) ? ownerKeys : [ownerKeys])
    .map(normalizeNeteaseCloudOwnerKey)
    .filter(Boolean))).slice(0, 4);
  if (keys.length === 0) return false;

  const cleanIds = [];
  const seen = new Set();
  for (const rawId of (Array.isArray(songIds) ? songIds : [songIds])) {
    const id = String(rawId || '').trim();
    if (!id || id.length > 128 || seen.has(id)) continue;
    seen.add(id);
    cleanIds.push(id);
    if (cleanIds.length >= MAX_NETEASE_CLOUD_IDS_PER_BATCH) break;
  }
  if (cleanIds.length === 0) return false;

  try {
    for (const ownerKey of keys) {
      const redisKey = neteaseCloudIdsKey(ownerKey);
      for (let i = 0; i < cleanIds.length; i += NETEASE_CLOUD_IDS_CHUNK_SIZE) {
        const chunk = cleanIds.slice(i, i + NETEASE_CLOUD_IDS_CHUNK_SIZE);
        await redisClient.sAdd(redisKey, chunk);
      }
      await redisClient.expire(redisKey, NETEASE_CLOUD_IDS_TTL_SEC);
    }
    return true;
  } catch (err) {
    log.warn('remember_netease_cloud_ids_failed', { error: err?.message || err });
    return false;
  }
}

export async function hasUserNeteaseCloudSongId(ownerKeys, songId) {
  if (!enabled || !redisClient) return false;
  const cleanId = String(songId || '').trim();
  if (!cleanId || cleanId.length > 128) return false;
  const keys = Array.from(new Set((Array.isArray(ownerKeys) ? ownerKeys : [ownerKeys])
    .map(normalizeNeteaseCloudOwnerKey)
    .filter(Boolean))).slice(0, 4);
  if (keys.length === 0) return false;

  try {
    for (const ownerKey of keys) {
      const exists = await redisClient.sIsMember(neteaseCloudIdsKey(ownerKey), cleanId);
      if (Boolean(exists)) return true;
    }
    return false;
  } catch (err) {
    log.warn('check_netease_cloud_id_failed', { error: err?.message || err });
    return false;
  }
}

export async function markFavoriteSongAsCloud(userId, songId) {
  const id = String(userId || '').trim();
  const cleanSongId = String(songId || '').trim();
  if (!id || !cleanSongId || !enabled || !redisClient) return false;
  try {
    const targetFavId = `netease:${cleanSongId}`;
    const existing = await readFavorites(id);
    if (!existing.some((item) => songFavoriteId(item) === targetFavId && item.isCloud !== true)) {
      return false;
    }
    let changed = false;
    await mutateFavoritesAtomically(id, (items) => {
      const next = items.map((item) => {
        if (songFavoriteId(item) !== targetFavId || item.isCloud === true) return item;
        changed = true;
        return { ...item, isCloud: true };
      });
      return { items: next };
    });
    if (changed) invalidateUserFavoritesCache(id);
    return changed;
  } catch (err) {
    log.warn('mark_favorite_cloud_failed', { userId: id, songId: cleanSongId, error: err?.message || err });
    return false;
  }
}
