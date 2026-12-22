import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { fetchMeting, formatMetingFetchError } from './metingFetch.js';
import { fetchCustomMusicApi } from './customMusicApi.js';
import { getRuntimeConfig } from './runtimeConfig.js';
import { createMetingResponseCache } from './metingCache.js';
import { filterSongPayloadByArtist } from './songArtistFilter.js';
import { incrementMetric } from './logger.js';
import { createMetingAssertion } from './metingAssertion.js';
import { isMetingBusinessFailure, normalizeMetingFailure } from './metingError.js';
import { recordRuntimeEvent } from './adminRuntimeLog.js';

// METING_API_URL 支持英文逗号分隔多个上游；METING_API_AUTH 同样支持逗号分隔：
// 与 URL 一一对应；只填一个则应用到所有上游。
const FAIL_COOLDOWN_MS = 60_000;
const UPSTREAM_ATTEMPTS = 2;
const MAX_RECENT_ERRORS = 20;
const METING_RESPONSE_CACHE_MAX = 4096;
/** 明确的 type=url 403 无源结果短时负缓存，避免房间多人重试持续放大上游降级与风控 */
const URL_NO_URL_NEGATIVE_CACHE_TTL_MS = 45_000;
const PREMIUM_METING_QUALITIES = new Set([
  'dolby',
  'jymaster',
  'master',
  'atmos',
  'sky',
  'jyeffect',
  'hires',
  'lossless',
  'flac',
]);

const MULTI_STEP_METING_QUALITIES = new Set([
  ...PREMIUM_METING_QUALITIES,
  'exhigh',
  'higher',
]);

export function isPremiumMetingQuality(quality) {
  return PREMIUM_METING_QUALITIES.has(String(quality || '').trim().toLowerCase());
}

export function isMultiStepMetingQuality(quality) {
  return MULTI_STEP_METING_QUALITIES.has(String(quality || '').trim().toLowerCase());
}

/**
 * 按请求类型与音质档位分配单次上游超时预算：
 * - 高音质 type=url 在上游可能沿多档音质链降级（遇网易 -460 时实测常达 13s~24s），需要更宽裕的单次预算，
 *   配合“超时不再原地重试”既不拉长总等待，又能完整拿到 200 或 403 no url，避免误杀成 502/504 阻断跨源切歌；
 * - 普通 lrc（非 format=json）与跨境 standard/higher/exhigh 也给予更稳健的单次预算，减少偶发抖动告警。
 */
export function resolveMetingRequestTimeoutMs(query, explicitTimeoutMs) {
  const explicit = Number(explicitTimeoutMs);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const type = String(query?.type || '').trim().toLowerCase();
  if (type === 'lrc') {
    return String(query?.format || '').trim().toLowerCase() === 'json' ? 30_000 : 20_000;
  }
  if (type === 'fm') return 20_000;
  if (type === 'url') {
    if (isPremiumMetingQuality(query?.quality)) return 25_000;
    if (isMultiStepMetingQuality(query?.quality)) return 18_000;
    return 15_000;
  }
  return 12_000;
}

export function isNonRetryableUpstreamError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.code === 'METING_TIMEOUT' || err.code === 'ETIMEDOUT' || err.code === 'ABORT_ERR') {
    return true;
  }
  if (err.name === 'AbortError' || err.name === 'TimeoutError') {
    return true;
  }
  return /请求超时|已取消/u.test(String(err.message || ''));
}

const METING_RESPONSE_CACHE = createMetingResponseCache({
  maxEntries: METING_RESPONSE_CACHE_MAX,
  shouldCache: (snapshot) => (
    (snapshot.status >= 200 && snapshot.status < 400 && snapshot.cacheable !== false)
    || Number(snapshot.negativeCacheTtlMs) > 0
  ),
  resolveTtlMs: (snapshot, requestedTtlMs) => (
    Number(snapshot?.negativeCacheTtlMs) > 0
      ? Number(snapshot.negativeCacheTtlMs)
      : requestedTtlMs
  ),
});

const METING_CACHE_TTLS = {
  search: 3 * 60_000,
  url: 10 * 60_000,
  lrc: 60 * 60_000,
  pic: 60 * 60_000,
  song: 10 * 60_000,
  playlist: 3 * 60_000,
  search_playlist: 3 * 60_000,
  album: 10 * 60_000,
  search_album: 3 * 60_000,
  dj_hot: 30 * 60_000,
  dj_detail: 30 * 60_000,
  dj: 5 * 60_000,
  search_dj: 3 * 60_000,
};
const QISHUI_PIC_CACHE_TTL_MS = 10 * 60_000;

function resolveMetingCacheTtlMs(query, type) {
  if (type === 'fm') return 0;
  if (type === 'pic' && String(query?.server || '').trim().toLowerCase() === 'qishui') {
    return QISHUI_PIC_CACHE_TTL_MS;
  }
  return METING_CACHE_TTLS[type] || 15_000;
}

/** HTTP/Socket 请求上下文：失败日志归因到用户与房间 */
const metingRequestContext = new AsyncLocalStorage();

export function runWithMetingRequestContext(context, fn) {
  return metingRequestContext.run({ ...getMetingRequestContext(), ...(context && typeof context === 'object' ? context : {}) }, fn);
}

export function getMetingRequestContext() {
  return metingRequestContext.getStore() || {};
}

/** 避免与 roomManager 循环依赖：由 index 启动时注册 */
let resolveRoomInternal = null;
let invalidateRoomAccount = null;
export function registerMetingRoomResolver(fn, onAccountInvalid = null) {
  resolveRoomInternal = typeof fn === 'function' ? fn : null;
  invalidateRoomAccount = typeof onAccountInvalid === 'function' ? onAccountInvalid : null;
}

/** 读取房间绑定的对应平台账号和私有凭证。 */
function getRoomScopedAccount(roomId, server) {
  if (!resolveRoomInternal || !roomId) return { account: null, cookie: '' };
  try {
    const room = resolveRoomInternal(String(roomId).trim().toUpperCase());
    const plat = String(server || '').trim().toLowerCase();
    if (!['netease', 'tencent', 'kugou', 'qishui'].includes(plat)) return { account: null, cookie: '' };
    const acc = room?.musicAccounts?.[plat];
    const cookie = String(room?.musicAccountSecrets?.[plat] || '').trim();
    return { account: acc || null, cookie };
  } catch {
    return { account: null, cookie: '' };
  }
}

/** 房间会员账号接管全部请求；非会员账号只用于该房间的私人漫游。 */
function roomNeedsScopedProxy(roomId, server, type = '', songId = '') {
  if (getMetingRequestContext().usePublicMeting === true) return false;
  const { account, cookie } = getRoomScopedAccount(roomId, server);
  if (!account || account.isValid === false || !cookie) return false;
  const normalizedType = String(type).trim().toLowerCase();
  if (account.hasVip === true || normalizedType === 'fm') return true;

  // 无会员房间账号只允许当前房间的私人漫游取链，不能接管搜索/点播。
  if (normalizedType === 'url' && (server === 'qishui' || server === 'tencent' || server === 'kugou') && resolveRoomInternal) {
    try {
      const room = resolveRoomInternal(String(roomId).trim().toUpperCase());
      const current = room?.current;
      const targetSongId = String(songId || getMetingRequestContext().songId || '').trim();
      return Boolean(targetSongId)
        && current?.source === server
        && current?.requestedBy === '私人漫游'
        && String(current.id || '').trim() === targetSongId;
    } catch {
      return false;
    }
  }
  return false;
}

let upstreams = [];
let upstreamSignature = '';

let rrCursor = 0;

const METING_RUNTIME_EVENT_THROTTLE_MS = 120_000;
const lastMetingRuntimeEventAt = new Map();

function pushRecentError(upstream, message, query = {}) {
  const ctx = getMetingRequestContext();
  const entry = {
    at: Date.now(),
    message: String(message || '未知错误').trim().slice(0, 240),
    type: String(query?.type || '').slice(0, 32),
    id: String(query?.id || '').slice(0, 80),
    server: String(query?.server || '').slice(0, 32),
    userId: String(ctx.userId || '').slice(0, 64),
    userNickname: String(ctx.userNickname || '').slice(0, 40),
    clientIp: String(ctx.clientIp || '').slice(0, 64),
    roomId: String(ctx.roomId || '').slice(0, 32),
    roomName: String(ctx.roomName || '').slice(0, 60),
  };
  if (!Array.isArray(upstream.recentErrors)) upstream.recentErrors = [];
  upstream.recentErrors.unshift(entry);
  if (upstream.recentErrors.length > MAX_RECENT_ERRORS) {
    upstream.recentErrors.length = MAX_RECENT_ERRORS;
  }
  upstream.lastError = entry.message;
  upstream.lastErrorAt = entry.at;
  const throttleKey = `${upstream.hostname || 'unknown'}|${entry.type}|${entry.message}`;
  const prevEventAt = lastMetingRuntimeEventAt.get(throttleKey) || 0;
  if (entry.at - prevEventAt >= METING_RUNTIME_EVENT_THROTTLE_MS) {
    if (lastMetingRuntimeEventAt.size >= 256) lastMetingRuntimeEventAt.clear();
    lastMetingRuntimeEventAt.set(throttleKey, entry.at);
    recordRuntimeEvent({
      level: 'warn',
      scope: 'meting',
      code: entry.type ? `METING_${entry.type.toUpperCase()}` : 'METING_ERR',
      message: `Meting 上游 ${upstream.hostname || 'unknown'} 异常：${entry.message}`,
      detail: [entry.server, entry.type, entry.roomId ? `房间 ${entry.roomId}` : ''].filter(Boolean).join(' · '),
    });
  }
}

function syncUpstreams() {
  const config = getRuntimeConfig();
  const signature = createHash('sha256').update(`${config.metingApiUrl}\n${config.metingApiAuth}`).digest('hex');
  if (signature === upstreamSignature) return;

  const rawUrls = String(config.metingApiUrl || '').split(',').map((s) => s.trim()).filter(Boolean);
  const rawAuths = String(config.metingApiAuth || '').split(',').map((s) => s.trim());
  const previous = new Map(upstreams.map((upstream) => [upstream.base, upstream]));
  upstreams = rawUrls.map((raw, i) => {
    const base = raw.replace(/\/$/, '');

    let hostname = '';
    try {
      hostname = new URL(base).hostname.toLowerCase();
    } catch {
      hostname = '';
    }
    const auth = rawAuths.length === 1 ? rawAuths[0] : (rawAuths[i] || '');
    const old = previous.get(base);
    const reuseHealth = old?.auth === auth;
    return {
      base,
      auth,
      hostname,
      cooldownUntil: reuseHealth ? old.cooldownUntil : 0,
      okCount: reuseHealth ? old.okCount : 0,
      failCount: reuseHealth ? old.failCount : 0,
      softFailCount: reuseHealth ? (old.softFailCount || 0) : 0,
      lastError: reuseHealth ? old.lastError : '',
      lastErrorAt: reuseHealth ? old.lastErrorAt : 0,
      recentErrors: reuseHealth && Array.isArray(old.recentErrors) ? old.recentErrors : [],
      disabled: Boolean(old?.disabled),
      lastProbeAt: reuseHealth ? old.lastProbeAt : 0,
      lastProbeOk: reuseHealth ? old.lastProbeOk : null,
      probing: Boolean(old?.probing),
    };
  });
  upstreamSignature = signature;
  rrCursor = 0;
}

export function getOrderedMetingAdminEndpoints() {
  syncUpstreams();
  const now = Date.now();
  const enabled = upstreams.filter((u) => !u.disabled && u.auth);
  const healthy = enabled.filter((u) => now >= u.cooldownUntil);
  const cooling = enabled.filter((u) => now < u.cooldownUntil);
  return [...healthy, ...cooling].map((u) => ({ base: u.base, auth: u.auth }));
}

export function getMetingUpstreamBases() {
  syncUpstreams();
  return upstreams.map((u) => u.base);
}

/** 判断地址是否属于当前配置的 Meting 上游，协议不同仍按主机和端口匹配。 */
export function isConfiguredMetingUrl(rawUrl) {
  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    return false;
  }
  const targetPort = target.port || (target.protocol === 'https:' ? '443' : '80');
  return getMetingUpstreamBases().some((base) => {
    try {
      const configured = new URL(base);
      const configuredPort = configured.port || (configured.protocol === 'https:' ? '443' : '80');
      return configured.hostname.toLowerCase() === target.hostname.toLowerCase()
        && configuredPort === targetPort;
    } catch {
      return false;
    }
  });
}

export function isMetingApiHostname(hostname) {
  syncUpstreams();
  const target = String(hostname || '').toLowerCase();
  if (!target) return false;
  return upstreams.some((u) => u.hostname && u.hostname === target);
}

function findUpstream(url) {
  syncUpstreams();
  const target = String(url || '').trim().replace(/\/$/, '');
  return upstreams.find((u) => u.base === target) || null;
}

export function getMetingUpstreamStatus() {
  syncUpstreams();
  const now = Date.now();
  return upstreams.map((u) => {
    const okCount = u.okCount || 0;
    const failCount = u.failCount || 0;
    const softFailCount = u.softFailCount || 0;
    const hardTotal = okCount + failCount;
    return {
      url: u.base,
      type: 'meting',
      disabled: Boolean(u.disabled),
      healthy: !u.disabled && now >= u.cooldownUntil,
      cooldownRemainingSec: u.disabled
        ? 0
        : Math.max(0, Math.ceil((u.cooldownUntil - now) / 1000)),
      okCount,
      failCount,
      softFailCount,
      /** 硬失败口径的成功率，不受单曲无源软失败、短暂冷却影响 */
      successRate: hardTotal > 0 ? Math.round((okCount / hardTotal) * 100) : 100,
      lastError: u.lastError,
      lastErrorAt: u.lastErrorAt || 0,
      recentErrors: Array.isArray(u.recentErrors) ? u.recentErrors.slice(0, MAX_RECENT_ERRORS) : [],
      lastProbeAgoSec: u.lastProbeAt ? Math.max(0, Math.round((now - u.lastProbeAt) / 1000)) : null,
      lastProbeOk: u.lastProbeOk,
    };
  });
}

/** 手动清除冷却，立即参与调度（已禁用的上游仍保持禁用） */
export function resetMetingUpstreamCooldown(url) {
  const upstream = findUpstream(url);
  if (!upstream) return { success: false, error: '上游不存在' };
  upstream.cooldownUntil = 0;
  // 仅解除冷却，保留失败记录便于排查
  return { success: true, upstream: getMetingUpstreamStatus().find((u) => u.url === upstream.base) };
}

/** 临时禁用 / 启用上游；禁用时同时清冷却，启用后立即可调度 */
export function setMetingUpstreamDisabled(url, disabled) {
  const upstream = findUpstream(url);
  if (!upstream) return { success: false, error: '上游不存在' };
  upstream.disabled = Boolean(disabled);
  if (!upstream.disabled) {
    upstream.cooldownUntil = 0;
    upstream.lastError = '';
  }
  return { success: true, upstream: getMetingUpstreamStatus().find((u) => u.url === upstream.base) };
}

export function getMetingBearerAuthForUrl(rawUrl) {
  syncUpstreams();
  if (!isConfiguredMetingUrl(rawUrl)) return '';
  try {
    const target = new URL(rawUrl);
    const targetPort = target.port || (target.protocol === 'https:' ? '443' : '80');
    const upstream = upstreams.find((u) => {
      try {
        const configured = new URL(u.base);
        const configuredPort = configured.port || (configured.protocol === 'https:' ? '443' : '80');
        return configured.hostname.toLowerCase() === target.hostname.toLowerCase()
          && configuredPort === targetPort;
      } catch {
        return false;
      }
    });
    return String(upstream?.auth || '').trim();
  } catch {
    return '';
  }
}

export function buildMetingAuthHeaders(rawUrl) {
  const auth = getMetingBearerAuthForUrl(rawUrl);
  return auth ? { Authorization: `Bearer ${auth}`, ...createMetingAssertion(auth, rawUrl, getMetingRequestContext()) } : {};
}

function resolveScopedCookieForRequest(roomId, server, type = '', songId = '') {
  const ctx = getMetingRequestContext();
  if (ctx.usePublicMeting === true) return { scoped: false, cookie: '', source: '' };
  const normalizedServer = String(server || 'netease').trim().toLowerCase();
  const normalizedType = String(type || '').trim().toLowerCase();
  const normalizedSongId = String(songId || ctx.songId || '').trim();
  // 网易云云盘歌曲：仅该曲目的 type=url 借用一次云盘主人 Cookie，其余请求全部维持共用通道。
  if (
    normalizedType === 'url'
    && normalizedServer === 'netease'
    && ctx.cloudUrlCookie
    && ctx.cloudUrlSongId
    && normalizedSongId === String(ctx.cloudUrlSongId).trim()
  ) {
    const cloudCookie = String(ctx.cloudUrlCookie).trim();
    if (cloudCookie) {
      return { scoped: true, cookie: cloudCookie, source: 'cloud' };
    }
  }
  if (roomNeedsScopedProxy(roomId, normalizedServer, normalizedType, normalizedSongId)) {
    const roomCookie = getRoomScopedAccount(roomId, normalizedServer).cookie;
    if (roomCookie) {
      return { scoped: true, cookie: roomCookie, source: 'room' };
    }
  }
  return { scoped: false, cookie: '', source: '' };
}

function buildUpstreamRequest(upstream, query) {
  const params = new URLSearchParams(query);
  params.delete('auth');
  params.delete('roomId');
  params.delete('room_id');
  // 公共 /api 的 auth 查询参数（兼容旧镜像）；定制接口改走 Bearer
  const ctx = getMetingRequestContext();
  const roomId = String(ctx.roomId || '').trim().toUpperCase();
  const server = String(query?.server || 'netease').trim().toLowerCase();
  const scopedInfo = resolveScopedCookieForRequest(roomId, server, query?.type, query?.id);

  if (scopedInfo.scoped) {
    params.delete('auth');
    if (roomId) params.set('roomId', roomId);
    const headers = {};
    if (!upstream.auth) {
      throw new Error('未配置 Meting API Token：请在管理后台填写与 Meting「API Token」一致的令牌');
    }
    headers.Authorization = `Bearer ${upstream.auth}`;
    if (scopedInfo.cookie) {
      headers['X-OpenMusic-Cookie'] = scopedInfo.cookie;
    }
    return {
      url: `${upstream.base}/admin/openmusic?${params.toString()}`,
      headers,
      scoped: true,
      scopedSource: scopedInfo.source,
    };
  }

  // 公共 API：不带 roomId，只用全站 Cookie 池
  if (!upstream.auth) {
    throw new Error('未配置 Meting API Token：请在管理后台填写与 Meting「API Token」一致的令牌');
  }
  return {
    url: `${upstream.base}/api?${params.toString()}`,
    headers: { Authorization: `Bearer ${upstream.auth}` },
    scoped: false,
    scopedSource: '',
  };
}

export const __test = {
  getRoomScopedAccount,
  roomNeedsScopedProxy,
  resolveScopedCookieForRequest,
  buildUpstreamRequest,
  buildMetingCacheKey,
  resolveMetingCacheTtlMs,
  resolveMetingRequestTimeoutMs,
  isPremiumMetingQuality,
  isMultiStepMetingQuality,
  isNonRetryableUpstreamError,
  extractUrlCandidateFromPayload,
  isNeteaseFakeOuterUrl,
  isCacheableMetingSnapshot,
  snapshotMetingResponse,
  markFailure,
  requestUpstream,
  metingResponseCache: METING_RESPONSE_CACHE,
};

function buildUpstreamUrl(upstream, query) {
  return buildUpstreamRequest(upstream, query).url;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
}

function buildMetingCacheKey(query, options) {
  const context = getMetingRequestContext();
  const quality = String(query?.quality || '').trim();
  const type = String(query?.type || '').trim().toLowerCase();
  const roomId = String(context.roomId || '').trim().toUpperCase();
  const server = String(query?.server || 'netease').trim().toLowerCase();
  const scopedInfo = resolveScopedCookieForRequest(roomId, server, type, query?.id);
  const accountScope = scopedInfo.scoped
    ? createHash('sha256').update(scopedInfo.cookie).digest('hex')
    : '';
  const scopedRoomKey = scopedInfo.scoped || type === 'fm'
    ? (roomId || (scopedInfo.source === 'cloud' ? `cloud:${String(context.cloudUrlScope || context.userId || '').trim()}` : ''))
    : '';
  const sanitizedQuery = {};
  for (const [key, value] of Object.entries(query && typeof query === 'object' ? query : {})) {
    const lower = key.toLowerCase();
    if (lower === 'roomid' || lower === 'room_id' || lower === 'auth' || lower === 'token') continue;
    sanitizedQuery[key] = value;
  }
  return `${upstreamSignature}\n${stableJson({
    query: sanitizedQuery,
    // URL 缓存必须按音质隔离，避免低音质结果复用到高音质请求
    quality,
    options: { method: options?.method || 'GET', redirect: options?.redirect || '' },
    roomId: scopedRoomKey,
    accountScope,
  })}`;
}

function extractUrlCandidateFromPayload(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return '';
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      const candidate = Array.isArray(parsed) ? parsed[0]?.url : parsed?.url;
      return typeof candidate === 'string' ? candidate.trim() : '';
    } catch {
      // 非合法 JSON 时回落按纯文本检测
    }
  }
  return text.replace(/^['"]|['"]$/g, '').trim();
}

function isNeteaseFakeOuterUrl(rawUrl) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) return false;
  try {
    const parsed = new URL(candidate.startsWith('@') ? candidate.slice(1).trim() : candidate);
    const host = parsed.hostname.toLowerCase();
    return (host === 'music.163.com' || host === 'www.music.163.com')
      && /\/song\/media\/outer\/url/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isCacheableMetingSnapshot(snapshot, type) {
  if (!snapshot || snapshot.status < 200 || snapshot.status >= 400) return false;
  if (snapshot.status >= 300 && snapshot.status < 400) {
    const loc = String(snapshot.location || '').trim();
    if (!/^https?:\/\//i.test(loc)) return false;
    if (type === 'url' && isNeteaseFakeOuterUrl(loc)) return false;
  }
  if (type === 'url' && snapshot.status === 200) {
    const candidate = extractUrlCandidateFromPayload(snapshot.body);
    if (isNoUrlPayload(candidate) || isNeteaseFakeOuterUrl(candidate)) return false;
  }
  if ((type === 'search' || type === 'search_playlist' || type === 'search_album' || type === 'search_dj') && snapshot.status === 200) {
    try {
      const parsed = JSON.parse(snapshot.body);
      if (Array.isArray(parsed) && parsed.length === 0) return false;
    } catch {
      // 非 JSON 保持默认判断
    }
  }
  return true;
}

function createCachedMetingResponse(snapshot) {
  const headers = {
    'content-type': snapshot.contentType || '',
    location: snapshot.location || '',
    'x-openmusic-upstream-count': snapshot.upstreamCount === undefined ? '' : String(snapshot.upstreamCount),
    'x-openmusic-upstream-page': snapshot.upstreamPage || '',
  };
  return {
    ok: snapshot.status >= 200 && snapshot.status < 300,
    status: snapshot.status,
    headers: { get: (name) => headers[String(name).toLowerCase()] || null },
    text: async () => snapshot.body,
    json: async () => JSON.parse(snapshot.body),
    clone: () => createCachedMetingResponse(snapshot),
  };
}

async function snapshotMetingResponse(response, type = '') {
  const body = await response.text();
  const snapshot = {
    status: Number(response.status || 0),
    body,
    contentType: response.headers?.get?.('content-type') || '',
    location: response.headers?.get?.('location') || '',
  };
  snapshot.cacheable = isCacheableMetingSnapshot(snapshot, type);
  if (type === 'url' && snapshot.status === 403 && isNoUrlPayload(snapshot.body)) {
    snapshot.negativeCacheTtlMs = URL_NO_URL_NEGATIVE_CACHE_TTL_MS;
  }
  return snapshot;
}

// 轮询起点每次前移；冷却中的上游排到最后兜底（全部故障时仍会尝试）；禁用的完全跳过
function orderedUpstreams() {
  syncUpstreams();
  const enabled = upstreams.filter((u) => !u.disabled);
  if (enabled.length === 0) return [];
  if (enabled.length <= 1) return enabled;
  const start = rrCursor % enabled.length;
  rrCursor = (rrCursor + 1) % enabled.length;
  const rotated = [...enabled.slice(start), ...enabled.slice(0, start)];
  const now = Date.now();
  const healthy = rotated.filter((u) => now >= u.cooldownUntil);
  const cooling = rotated.filter((u) => now < u.cooldownUntil);
  return [...healthy, ...cooling];
}

async function requestUpstream(upstream, query, options, timeoutMs) {
  let lastError;
  const built = buildUpstreamRequest(upstream, query);
  const mergedOptions = {
    ...options,
    headers: {
      ...(options?.headers || {}),
      ...built.headers,
    },
  };
  for (let attempt = 0; attempt < UPSTREAM_ATTEMPTS; attempt += 1) {
    try {
      Object.assign(mergedOptions.headers, createMetingAssertion(upstream.auth, built.url, getMetingRequestContext(), { method: options?.method || 'GET', body: options?.body || '' }));
      let response = await fetchMeting(built.url, mergedOptions, timeoutMs);
      // 兼容直接返回试听地址的网易云上游，转为既有的单曲无链响应，避免缓存片段
      if (query.type === 'url' && query.server === 'netease' && response.status === 200) {
        const reader = typeof response.clone === 'function' ? response.clone() : response;
        const data = await reader.json().catch(() => null);
        const track = Array.isArray(data) ? data[0] : data;
        if (track?.freeTrialInfo || track?.trialOnly === true) {
          response = createCachedMetingResponse({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({ success: false, code: 'MUSIC_URL_UNAVAILABLE', error: 'no url', trialOnly: true }),
          });
        }
      }
      if (built.scoped && response.status === 422) {
        let payload;
        try { payload = await response.json(); } catch { payload = null; }
        if (payload?.code === 'MUSIC_ACCOUNT_INVALID') {
          const ctx = getMetingRequestContext();
          if (built.scopedSource === 'cloud') {
            if (typeof ctx.onCloudCookieInvalid === 'function') {
              await ctx.onCloudCookieInvalid(built.headers['X-OpenMusic-Cookie']);
            }
            return runWithMetingRequestContext(
              { usePublicMeting: true, cloudUrlCookie: '', cloudUrlSongId: '', onCloudCookieInvalid: null },
              () => requestUpstream(upstream, query, options, timeoutMs),
            );
          }
          if (invalidateRoomAccount) {
            await invalidateRoomAccount(ctx.roomId, query.server, built.headers['X-OpenMusic-Cookie']);
          }
          return runWithMetingRequestContext(
            { usePublicMeting: true },
            () => requestUpstream(upstream, query, options, timeoutMs),
          );
        }
      }
      // 房间私有账号单曲无权或遇临时风控/5xx 时，自动回退站点公共 Cookie 池兜底；
      // 网易云云盘曲目（scopedSource === 'cloud'）不可回退公共池，避免误用无权公共账号。
      if (built.scoped && built.scopedSource === 'room' && String(query?.type || '').trim().toLowerCase() === 'url') {
        let shouldFallbackPublic = response.status >= 500;
        if (!shouldFallbackPublic && response.status === 403) {
          try {
            const text = typeof response.clone === 'function'
              ? await response.clone().text()
              : (typeof response.text === 'function' ? await response.text() : '');
            if (isNoUrlPayload(text)) shouldFallbackPublic = true;
          } catch {
            // 读取失败时不强行切换，交由原有错误处理链路兜底
          }
        }
        if (shouldFallbackPublic) {
          try {
            const fallbackResponse = await runWithMetingRequestContext(
              { usePublicMeting: true },
              () => requestUpstream(upstream, query, options, timeoutMs),
            );
            if (fallbackResponse.status < 400) {
              return fallbackResponse;
            }
            if (fallbackResponse.status === 403) {
              const fallbackReader = typeof fallbackResponse.clone === 'function' ? fallbackResponse.clone() : fallbackResponse;
              if ((await fallbackReader.json().catch(() => null))?.trialOnly === true) {
                return fallbackResponse;
              }
            }
          } catch {
            // 公共池兜底异常时保留原始房间请求响应，交由后续重试或错误上报处理
          }
        }
      }
      // 网络抖动和 5xx 快速重试一次；4xx 多为鉴权/参数问题，直接交给切换逻辑。
      if (response.status >= 500 && attempt + 1 < UPSTREAM_ATTEMPTS) {
        let payload;
        try {
          payload = typeof response.clone === 'function'
            ? await response.clone().json()
            : await response.json();
        } catch {
          payload = null;
        }
        if (!isMetingBusinessFailure(payload?.code)) continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      const status = Number(err?.status || 0);
      // 超时或主动取消不再原地重试同一上游，避免 10s+10s 翻倍阻塞与上游风控雪崩
      const retryable = !isNonRetryableUpstreamError(err) && (!status || status >= 500);
      if (!retryable || attempt + 1 >= UPSTREAM_ATTEMPTS) throw err;
    }
  }
  throw lastError || new Error('音源请求失败');
}

const TRANSIENT_PLATFORM_UPSTREAM_CODES = new Set(['UPSTREAM_REQUEST_FAILED', 'UPSTREAM_TIMEOUT']);

function markFailure(upstream, err, query = {}, status = Number(err?.status || 0), failureCode = '') {
  upstream.failCount += 1;
  const singleEnabledUpstream = upstreams.filter((u) => !u.disabled).length <= 1;
  const code = String(failureCode || err?.code || '').trim();
  if (singleEnabledUpstream && upstreams.includes(upstream)) {
    // 单节点部署时，Meting 自身仍在线且返回结构化平台级上游波动（如 QQ 搜索偶发 502）不熔断全站节点；
    // 真实超时或 5xx/网络断开需连续 3 次才进入冷却，避免单次抖动导致运维诊断红警和全平台停摆。
    if (!TRANSIENT_PLATFORM_UPSTREAM_CODES.has(code)) {
      upstream.consecutiveFailures = (upstream.consecutiveFailures || 0) + 1;
      if (upstream.consecutiveFailures >= 3) {
        upstream.cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
      }
    }
  } else {
    upstream.consecutiveFailures = 0;
    upstream.cooldownUntil = Date.now() + FAIL_COOLDOWN_MS;
  }
  if (status === 500 && query.type === 'search' && getMetingRequestContext().musicSuggestions === true) return;
  const message = typeof err === 'string' ? err : formatMetingFetchError(err);
  pushRecentError(upstream, message, query);
}

/** 单曲无源等软失败：仅记 softFailCount，不冷却、不写错误日志 */
function markSoftFailure(upstream, message, query = {}) {
  upstream.softFailCount = (upstream.softFailCount || 0) + 1;
}

function markSuccess(upstream) {
  upstream.okCount += 1;
  upstream.consecutiveFailures = 0;
  upstream.cooldownUntil = 0;
  // 保留 lastError / recentErrors，方便后台查看历史失败
}

/** type=url：上游明确无播放链（VIP/版权/Cookie），属业务软失败，不应冷却上游 */
function isNoUrlPayload(text) {
  const normalized = String(text || '').trim().replace(/^['"]|['"]$/g, '').trim();
  if (!normalized || normalized === 'null' || normalized === '[]' || normalized === '{}') {
    return true;
  }
  if (!normalized.startsWith('{')) return false;
  try {
    const data = JSON.parse(normalized);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    if (data.code && data.code !== 'MUSIC_URL_UNAVAILABLE') return false;
    const err = typeof data.error === 'string' ? data.error.trim().toLowerCase() : '';
    if (err === 'no url' || err === 'empty url') return true;
    const url = typeof data.url === 'string' ? data.url.trim() : '';
    return !url && Object.prototype.hasOwnProperty.call(data, 'url');
  } catch {
    return false;
  }
}

/**
 * 按查询参数请求 Meting API，多上游间轮询负载均衡：
 * 网络错误或 5xx 时将该上游置入 60s 冷却并自动切换下一个。
 */
async function fetchCustomMusicApiFallback(query, timeoutMs) {
  try {
    return await fetchCustomMusicApi(query, { timeoutMs });
  } catch (err) {
    console.warn(`自定义音乐接口兜底失败：${err?.message || err}`);
    return null;
  }
}

/** Meting 为默认上游；仅在其不可用、未命中或没有播放链时使用管理员自定义接口兜底。 */
async function fetchMetingApiUncached(query, options = {}, timeoutMs = 10000) {
  syncUpstreams();
  let metingUnavailableError = null;
  if (upstreams.length === 0) {
    metingUnavailableError = new Error('未配置 METING_API_URL');
  } else if (upstreams.every((upstream) => !String(upstream.auth || '').trim())) {
    metingUnavailableError = new Error('未配置 Meting API Token：请在管理后台填写与 Meting「API Token」一致的令牌');
  }

  const candidates = metingUnavailableError ? [] : orderedUpstreams(query);
  if (!metingUnavailableError && candidates.length === 0) {
    metingUnavailableError = new Error('所有 Meting 上游均已禁用');
  }

  const isSearch = String(query?.type || '') === 'search';
  const isUrl = String(query?.type || '') === 'url';
  let lastError = null;
  let notFoundResponse = null;
  let emptySearchResponse = null;
  let emptyUrlResponse = null;
  let businessFailureResponse = null;
  for (const upstream of candidates) {
    try {
      const response = await requestUpstream(upstream, query, options, timeoutMs);
      // 404 只表示当前上游没有这首歌，不应阻止后续上游继续兜底。
      // 它仍是健康的业务响应；只有全部上游都未命中时才返回最后的 404。
      if (response.status === 404) {
        markSuccess(upstream);
        notFoundResponse = response;
        continue;
      }
      // type=url 的 403 + {"error":"no url"} 是曲库业务失败，不是上游宕机
      if (isUrl && response.status === 403) {
        try {
          const text = typeof response.clone === 'function'
            ? await response.clone().text()
            : await response.text();
          if (isNoUrlPayload(text)) {
            markSoftFailure(upstream, '返回无播放地址', query);
            emptyUrlResponse = response;
            continue;
          }
        } catch {
          // 读正文失败时仍按硬失败处理
        }
      }
      if (response.status === 400) {
        markSuccess(upstream);
        return response;
      }
      if (response.status >= 400) {
        let data;
        try { data = await response.json(); } catch { data = null; }
        const failure = normalizeMetingFailure(data, response.status);
        if (isMetingBusinessFailure(failure.code)) {
          markSoftFailure(upstream, failure.error, query);
          businessFailureResponse = response;
          continue;
        }
        markFailure(upstream, `${failure.code}：${failure.error}`, query, response.status, failure.code);
        lastError = Object.assign(new Error(failure.error), failure);
        continue;
      }
      // 兼容旧镜像的 HTTP 200 业务失败，不计入成功或伪装成空歌曲
      let payload;
      try { payload = await response.json(); } catch { payload = null; }
      if (payload?.success === false || payload?.code === 'MUSIC_ACCOUNT_INVALID'
        || (payload?.success !== true && typeof payload?.error === 'string')) {
        const failure = normalizeMetingFailure(payload, response.status);
        if (isMetingBusinessFailure(failure.code)) {
          markSoftFailure(upstream, failure.error, query);
        } else {
          markFailure(upstream, `${failure.code}：${failure.error}`, query, failure.status, failure.code);
        }
        lastError = Object.assign(new Error(failure.error), failure);
        continue;
      }
      if ((isSearch || query.type === 'fm') && (!payload || typeof payload !== 'object')) {
        markFailure(upstream, 'METING_INVALID_RESPONSE：音源服务返回了无效响应', query, 502);
        lastError = Object.assign(new Error('音源服务返回了无效响应'), { code: 'METING_INVALID_RESPONSE', status: 502 });
        continue;
      }
      markSuccess(upstream);
      // VIP/付费歌曲在部分标准 Meting 上游会返回 HTTP 200，但正文为空、null
      // 或空数组。它不是可播放结果，应继续尝试后续上游。
      if (response.status >= 300 && response.status < 400) {
        const loc = String(response.headers?.get?.('location') || '').trim();
        if ((String(query?.type || '').trim().toLowerCase() === 'pic' && !/^https?:\/\//i.test(loc)) || (isUrl && (!/^https?:\/\//i.test(loc) || isNeteaseFakeOuterUrl(loc)))) {
          markSoftFailure(upstream, '重定向地址无效', query);
          if (isUrl) emptyUrlResponse = response;
          continue;
        }
      }
      if (isUrl && response.status === 200) {
        try {
          const text = typeof response.clone === 'function' ? await response.clone().text() : await response.text();
          const candidate = extractUrlCandidateFromPayload(text);
          if (isNoUrlPayload(candidate)) {
            markSoftFailure(upstream, '返回空播放地址', query);
            emptyUrlResponse = response;
            continue;
          }
          // 网易云 outer/url 假直链（实为 404），当作空结果继续换上游
          if (isNeteaseFakeOuterUrl(candidate)) {
            markSoftFailure(upstream, '返回网易云不可播外链', query);
            emptyUrlResponse = response;
            continue;
          }
        } catch {
          // 无法读取时按原响应返回，交由调用方处理
        }
      }
      // 搜索返回空数组（上游临时限流/曲库缺失时常见）：不算失败，但换下一个上游再试；
      // 全部为空才把空结果返回给调用方（response.text 为缓冲实现，可重复读取）
      if (isSearch && response.status === 200) {
        try {
          const text = typeof response.clone === 'function' ? await response.clone().text() : await response.text();
          const data = JSON.parse(text);
          if (Array.isArray(data) && data.length === 0) {
            emptySearchResponse = response;
            continue;
          }
        } catch {
          // 非 JSON 响应按原样返回，交由调用方处理
        }
      }
      return response;
    } catch (err) {
      markFailure(upstream, err, query);
      lastError = err;
    }
  }
  const metingFallbackResponse = emptySearchResponse || emptyUrlResponse || notFoundResponse || businessFailureResponse;
  const customResponse = await fetchCustomMusicApiFallback(query, timeoutMs);
  if (customResponse) return customResponse;
  if (metingFallbackResponse) return metingFallbackResponse;
  throw lastError || metingUnavailableError || new Error('所有 Meting 上游均不可用');
}

/** 淘汰指定音源和曲目 ID 在各音质档位与房间下的服务端 URL 缓存 */
export function invalidateMetingUrlCache(server, id) {
  const normalizedServer = String(server || 'netease').trim().toLowerCase();
  const normalizedId = String(id || '').trim();
  if (!normalizedId) return 0;
  return METING_RESPONSE_CACHE.deleteWhere((cacheKey) => {
    const separatorIndex = cacheKey.lastIndexOf('\n');
    if (separatorIndex < 0) return false;
    try {
      const parsed = JSON.parse(cacheKey.slice(separatorIndex + 1));
      const query = parsed?.query;
      if (!query || typeof query !== 'object') return false;
      if (String(query.type || '').trim().toLowerCase() !== 'url') return false;
      const keyServer = String(query.server || 'netease').trim().toLowerCase();
      const keyId = String(query.id || '').trim();
      return keyServer === normalizedServer && keyId === normalizedId;
    } catch {
      return false;
    }
  });
}

/**
 * 统一缓存所有公共 Meting API 请求，并合并相同请求的并发 Promise。
 * 私有房间请求通过 roomId 纳入 key，避免不同房间共享私有账号结果。
 */
export async function fetchMetingApi(query, options = {}, timeoutMs) {
  syncUpstreams();
  const effectiveTimeoutMs = resolveMetingRequestTimeoutMs(query, timeoutMs);
  const type = String(query?.type || '').trim().toLowerCase();
  // 漫游每批推荐需要重新请求，仅合并并发请求，避免缓存同一批导致已播去重后持续为空
  const ttlMs = resolveMetingCacheTtlMs(query, type);
  const rawOptions = options && typeof options === 'object' ? options : {};
  const { bypassCache = false, ...fetchOptions } = rawOptions;
  let snapshot;
  if (type === 'fm') {
    snapshot = await snapshotMetingResponse(await fetchMetingApiUncached(query, fetchOptions, effectiveTimeoutMs), type);
  } else {
    const key = buildMetingCacheKey(query, fetchOptions);
    if (bypassCache) {
      snapshot = await snapshotMetingResponse(await fetchMetingApiUncached(query, fetchOptions, effectiveTimeoutMs), type);
      if (ttlMs > 0 && ((snapshot.status >= 200 && snapshot.status < 400 && snapshot.cacheable !== false) || Number(snapshot.negativeCacheTtlMs) > 0)) {
        METING_RESPONSE_CACHE.set(key, snapshot, ttlMs);
      } else {
        METING_RESPONSE_CACHE.delete(key);
      }
    } else {
      snapshot = await METING_RESPONSE_CACHE.get(
        key,
        async () => snapshotMetingResponse(await fetchMetingApiUncached(query, fetchOptions, effectiveTimeoutMs), type),
        ttlMs,
      );
    }
  }
  const keywords = getRuntimeConfig().blockedArtistKeywords;
  if (keywords?.length && snapshot.status >= 200 && snapshot.status < 300
    && ['search', 'song', 'playlist', 'dj', 'djprogram', 'fm'].includes(type)) {
    let payload;
    try {
      payload = JSON.parse(snapshot.body);
    } catch {
      return createCachedMetingResponse(snapshot);
    }
    const filtered = filterSongPayloadByArtist(payload, keywords, () => {
      incrementMetric('music_artist_filter_total', { stage: 'results', type });
    });
    return createCachedMetingResponse({
      ...snapshot,
      body: JSON.stringify(filtered),
      ...(Array.isArray(payload) ? {
        upstreamCount: payload.length,
        upstreamPage: createHash('sha256').update(snapshot.body).digest('hex'),
      } : {}),
    });
  }
  return createCachedMetingResponse(snapshot);
}

// ---------- 主动健康探测 ----------
// 每个周期探测冷却中的上游（故障后快速恢复）；健康上游每 5 个周期探测一次
// （在用户碰到之前发现故障）。METING_HEALTH_PROBE_INTERVAL_MS=0 关闭探测。
const HEALTH_PROBE_INTERVAL_MS = Math.max(
  0,
  parseInt(process.env.METING_HEALTH_PROBE_INTERVAL_MS ?? '60000', 10) || 0,
);
const HEALTHY_PROBE_EVERY_N_TICKS = 5;
const PROBE_TIMEOUT_MS = 8000;
// 用固定关键词做一次轻量搜索，netease 是所有上游风格都支持的探测面
const PROBE_QUERY = { server: 'netease', type: 'search', id: '晴天' };

let probeTick = 0;
let probeTimer = null;

async function probeUpstream(upstream) {
  if (upstream.probing) return;
  upstream.probing = true;
  upstream.lastProbeAt = Date.now();
  try {
    const built = buildUpstreamRequest(upstream, PROBE_QUERY);
    const response = await fetchMeting(built.url, { headers: { ...built.headers, ...createMetingAssertion(upstream.auth, built.url) } }, PROBE_TIMEOUT_MS);
    if (response.status >= 400 && response.status !== 404) {
      markFailure(upstream, `健康探测返回 ${response.status}`, PROBE_QUERY);
      upstream.lastProbeOk = false;
      return;
    }
    const wasUnhealthy = Date.now() < upstream.cooldownUntil;
    upstream.consecutiveFailures = 0;
    upstream.cooldownUntil = 0;
    // 不清除 lastError / recentErrors，后台仍可查看历史失败
    upstream.lastProbeOk = true;
    if (wasUnhealthy) {
      console.log(`Meting 上游恢复：${upstream.base}`);
    }
  } catch (err) {
    markFailure(upstream, err, PROBE_QUERY);
    upstream.lastProbeOk = false;
  } finally {
    upstream.probing = false;
  }
}

export function startMetingHealthProbe() {
  if (HEALTH_PROBE_INTERVAL_MS <= 0 || probeTimer) return;
  probeTimer = setInterval(() => {
    // 上游列表由管理后台运行时配置，每个周期重新同步；禁用的上游不探测
    syncUpstreams();
    probeTick += 1;
    const now = Date.now();
    for (const upstream of upstreams) {
      if (upstream.disabled) continue;
      const unhealthy = now < upstream.cooldownUntil;
      if (unhealthy || probeTick % HEALTHY_PROBE_EVERY_N_TICKS === 0) {
        void probeUpstream(upstream);
      }
    }
  }, HEALTH_PROBE_INTERVAL_MS);
  probeTimer.unref();
  console.log(`🩺 Meting 健康探测已启动（间隔 ${HEALTH_PROBE_INTERVAL_MS / 1000}s）`);
}
