/**
 * 调用 Meting-API 管理接口（扫码登录 / VIP Cookie 绑定 / 一次性漫游）。
 *
 * VIP 不共享：Cookie 仅存 OpenMusic 房间，通过定制接口私有取歌。
 * VIP 共享：加入 Meting Cookie 池（等同后台新增 Cookie），全站可用。
 * 无 VIP：不上传 Meting，Cookie 仅存 OpenMusic 房间，只用于网易漫游。
 *
 * 鉴权：Authorization: Bearer <metingApiAuth>（需与 Meting「API Token」一致）
 */
import { fetchMeting, formatMetingFetchError } from './metingFetch.js';
import { createMetingAssertion } from './metingAssertion.js';
import {
  getMetingRequestContext,
  getMetingUpstreamBases,
  getOrderedMetingAdminEndpoints,
  isConfiguredMetingUrl,
} from './metingUpstream.js';
import { isBlockedMediaHostname } from './mediaProxy.js';
import { getRuntimeConfig } from './runtimeConfig.js';
import { normalizeMetingFailure } from './metingError.js';

export const MUSIC_ACCOUNT_PLATFORMS = ['netease', 'tencent', 'kugou', 'qishui'];
export const KUGOU_PLATFORMS = ['lite', 'standard'];

export function isMusicAccountPlatform(platform) {
  return MUSIC_ACCOUNT_PLATFORMS.includes(platform);
}

export function normalizeKugouPlatform(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (['lite', 'concept', 'youth'].includes(normalized)) return 'lite';
  if (['standard', 'default', 'normal', 'official'].includes(normalized)) return 'standard';
  return '';
}

function extractKugouPlatformFromCookieString(rawCookie) {
  const text = String(rawCookie || '');
  if (!text) return '';
  const match = text.match(/(?:^|;)\s*(?:KUGOU_API_PLATFORM|kg_platform)=([^;]+)/i);
  return normalizeKugouPlatform(match?.[1]);
}

export function resolveKugouPlatform(cookieObj = null, userInfo = null, rawCookie = '', fallback = '') {
  return (
    normalizeKugouPlatform(userInfo?.kugouPlatform)
    || normalizeKugouPlatform(cookieObj?.kugouPlatform)
    || normalizeKugouPlatform(cookieObj?.userInfo?.kugouPlatform)
    || extractKugouPlatformFromCookieString(rawCookie || cookieObj?.cookie || cookieObj?.cookiePreview || '')
    || normalizeKugouPlatform(fallback)
    || ''
  );
}

function normalizeMusicAccountPlatform(platform) {
  return isMusicAccountPlatform(platform) ? platform : 'netease';
}

/** 兼容 Meting 管理接口的常见响应包装。 */
export function extractMetingAdminPayload(response) {
  if (response && typeof response === 'object' && response.data !== undefined) {
    return response.data;
  }
  if (response && typeof response === 'object' && response.account !== undefined) {
    return response.account;
  }
  return response;
}

/** 兼容 Cookie 管理接口返回数组、{ cookies } 和多层 data 包装。 */
export function extractMetingCookieList(response) {
  let payload = response;
  for (let i = 0; i < 3; i += 1) {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== 'object') return [];
    if (Array.isArray(payload.cookies)) return payload.cookies;
    if (payload.data !== undefined) {
      payload = payload.data;
      continue;
    }
    return [];
  }
  return Array.isArray(payload) ? payload : [];
}

async function metingAdminFetch(
  path,
  {
    method = 'GET',
    body,
    timeoutMs = 20000,
    retryOnFailover = (method === 'GET' || method === 'HEAD'),
    preferredBase = '',
    extraHeaders = null,
    signal = undefined,
  } = {},
) {
  const configuredBases = getMetingUpstreamBases();
  if (configuredBases.length === 0) {
    return { ok: false, status: 503, code: 'METING_NOT_CONFIGURED', error: '未配置 METING_API_URL' };
  }
  let endpoints = getOrderedMetingAdminEndpoints();
  if (preferredBase) {
    const matched = endpoints.find((e) => e.base === preferredBase);
    if (matched) endpoints = [matched];
  }
  if (endpoints.length === 0) {
    const config = getRuntimeConfig();
    const hasAuth = Boolean(String(config.metingApiAuth || '').split(',').map((s) => s.trim()).find(Boolean));
    return {
      ok: false,
      status: 503,
      code: hasAuth ? 'METING_UPSTREAM_DISABLED' : 'METING_NOT_CONFIGURED',
      error: hasAuth
        ? '所有 Meting 上游均已禁用'
        : '未配置 Meting API Token：请在管理后台填写与 Meting「API Token」一致的令牌',
    };
  }

  let lastFailure = null;
  for (let i = 0; i < endpoints.length; i += 1) {
    const { base, auth } = endpoints[i];
    const hasNext = retryOnFailover && i + 1 < endpoints.length;
    const url = `${base.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
    try {
      const response = await fetchMeting(
        url,
        {
          method,
          signal,
          headers: {
            Authorization: `Bearer ${auth}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(extraHeaders && typeof extraHeaders === 'object' ? extraHeaders : {}),
            ...createMetingAssertion(auth, url, getMetingRequestContext(), { method, body: body === undefined ? '' : JSON.stringify(body) }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
        timeoutMs,
      );
      const text = await response.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!response.ok) {
        const failure = {
          ...normalizeMetingFailure(data, response.status),
          data,
        };
        if (hasNext && response.status >= 500) {
          lastFailure = failure;
          continue;
        }
        return failure;
      }
      if (data && (data.success === false || data.code === 'MUSIC_ACCOUNT_INVALID')) {
        return { ...normalizeMetingFailure(data, response.status), data };
      }
      if (!data || typeof data !== 'object') {
        const invalid = { ok: false, status: 502, code: 'METING_INVALID_RESPONSE', error: '音源服务返回了无效响应' };
        if (hasNext) {
          lastFailure = invalid;
          continue;
        }
        return invalid;
      }
      return { ok: true, data, upstreamBase: base };
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return { ok: false, status: 499, code: 'REQUEST_ABORTED', error: '请求已取消' };
      }
      const timedOut = /timeout|超时/iu.test(formatMetingFetchError(err));
      lastFailure = { ok: false, status: timedOut ? 504 : 502, code: timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_REQUEST_FAILED', error: timedOut ? '音源服务请求超时' : '音源服务连接失败' };
      if (!hasNext) return lastFailure;
    }
  }
  return lastFailure || { ok: false, status: 502, code: 'UPSTREAM_REQUEST_FAILED', error: '音源服务连接失败' };
}

function userInfoHasVip(userInfo) {
  if (!userInfo || typeof userInfo !== 'object') return false;
  if (userInfo.canPlaySvip === true) return true;
  if (userInfo.canPlayVip === true) return true;
  if (userInfo.canPlayVip === false) return false;
  return Boolean(
    userInfo.isSvip
    || (Number(userInfo.svipType) || 0) > 0
    || userInfo.isVip
    || (Number(userInfo.vipType) || 0) > 0,
  );
}

function userInfoHasSvip(userInfo) {
  if (!userInfo || typeof userInfo !== 'object') return false;
  return Boolean(userInfo.canPlaySvip || userInfo.isSvip || (Number(userInfo.svipType) || 0) > 0);
}

export function toPublicMusicAccount(cookie, extras = {}) {
  if (!cookie || typeof cookie !== 'object') return null;
  const info = cookie.userInfo || {};
  const platform = normalizeMusicAccountPlatform(cookie.platform);
  const hasVip = Boolean(
    extras.hasVip ?? cookie.hasVip ?? userInfoHasVip(info),
  );
  const kugouPlatform = platform === 'kugou'
    ? resolveKugouPlatform(cookie, info, extras.cookie || '', extras.kugouPlatform || '')
    : '';
  return {
    cookieId: String(cookie.id || cookie.cookieId || extras.cookieId || ''),
    platform,
    ...(kugouPlatform ? { kugouPlatform } : {}),
    shared: hasVip ? Boolean(extras.shared ?? cookie.shared) : false,
    hasVip,
    hasSvip: hasVip && Boolean(extras.hasSvip ?? cookie.hasSvip ?? userInfoHasSvip(info)),
    canSearchSongs: info.canSearchSongs !== false,
    canSearchPlaylists: info.canSearchPlaylists !== false,
    /** vip=搜索/播放；fm=仅网易漫游（不入 Meting） */
    usage: hasVip ? 'vip' : 'fm',
    nickname: String(info.nickname || cookie.nickname || cookie.note || ''),
    providerName: String(cookie.providerName || ''),
    avatarUrl: String(info.avatarUrl || cookie.avatarUrl || ''),
    userId: info.userId != null ? String(info.userId) : String(cookie.userId || ''),
    isValid: cookie.isValid !== false,
    updatedAt: Number(cookie.updatedAt) || Date.now(),
  };
}

export async function createMusicQrSession(platform, options = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, error: '不支持的音源平台' };
  }
  const kugouPlatform = platform === 'kugou'
    ? normalizeKugouPlatform(options?.kugouPlatform || options?.edition)
    : '';
  const body = kugouPlatform ? { platform, kugouPlatform } : { platform };
  const result = await metingAdminFetch('/admin/qr/create', {
    method: 'POST',
    body,
  });
  if (!result.ok) return result;
  return { ok: true, data: result.data?.data || result.data };
}

export async function checkMusicQrSession(payload) {
  const platform = payload?.platform;
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, error: '不支持的音源平台' };
  }
  const key = String(payload?.key || '').trim();
  const qrsig = String(payload?.qrsig || key).trim();
  if (platform === 'tencent' ? !qrsig : !key) {
    return { ok: false, error: '扫码会话无效，请重新生成二维码' };
  }
  const body =
    platform === 'qishui'
      ? { platform, key }
      : platform === 'tencent'
      ? {
          platform,
          qrsig,
          ptqrtoken: payload.ptqrtoken,
        }
      : { platform, key };
  // QQ 授权换 Cookie 可能较慢，单独加长超时
  const result = await metingAdminFetch('/admin/qr/check', {
    method: 'POST',
    body,
    timeoutMs: 45000,
  });
  if (!result.ok) return result;
  return { ok: true, data: result.data?.data || result.data };
}

async function metingAdminAsset(path, timeoutMs = 20000) {
  const configuredBases = getMetingUpstreamBases();
  if (configuredBases.length === 0) {
    return { ok: false, status: 503, code: 'METING_NOT_CONFIGURED', error: '未配置 METING_API_URL' };
  }
  const endpoints = getOrderedMetingAdminEndpoints();
  if (endpoints.length === 0) {
    const config = getRuntimeConfig();
    const hasAuth = Boolean(String(config.metingApiAuth || '').split(',').map((s) => s.trim()).find(Boolean));
    return {
      ok: false,
      status: 503,
      code: hasAuth ? 'METING_UPSTREAM_DISABLED' : 'METING_NOT_CONFIGURED',
      error: hasAuth ? '所有 Meting 上游均已禁用' : '未配置 Meting API Token',
    };
  }

  let lastFailure = null;
  for (let i = 0; i < endpoints.length; i += 1) {
    const { base, auth } = endpoints[i];
    const hasNext = i + 1 < endpoints.length;
    const url = `${base.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
    try {
      const response = await fetchMeting(url, {
        headers: {
          Authorization: `Bearer ${auth}`,
          Accept: '*/*',
          ...createMetingAssertion(auth, url, getMetingRequestContext()),
        },
      }, timeoutMs);
      const body = Buffer.from(await response.arrayBuffer());
      if (!response.ok) {
        let payload;
        try { payload = JSON.parse(body.toString('utf8')); } catch { payload = null; }
        const failure = normalizeMetingFailure(payload, response.status);
        if (hasNext && response.status >= 500) {
          lastFailure = failure;
          continue;
        }
        return failure;
      }
      return { ok: true, contentType: response.headers.get('content-type') || 'application/octet-stream', body };
    } catch (err) {
      const timedOut = /timeout|超时/iu.test(formatMetingFetchError(err));
      lastFailure = { ok: false, status: timedOut ? 504 : 502, code: timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_REQUEST_FAILED', error: timedOut ? '音源服务请求超时' : '音源服务连接失败' };
      if (!hasNext) return lastFailure;
    }
  }
  return lastFailure || { ok: false, status: 502, code: 'UPSTREAM_REQUEST_FAILED', error: '音源服务连接失败' };
}

export async function startQishuiVerification(key) {
  const result = await metingAdminFetch('/admin/qr/qishui/verify/start', {
    method: 'POST',
    body: { key },
    timeoutMs: 45_000,
  });
  if (!result.ok) return result;
  return { ok: true, data: result.data?.data || result.data };
}

export async function requestQishuiVerification(key, request) {
  const result = await metingAdminFetch('/admin/qr/qishui/request', {
    method: 'POST',
    body: { key, request },
    timeoutMs: 180_000,
  });
  if (!result.ok) return result;
  return { ok: true, data: result.data?.data || result.data };
}

export async function completeQishuiVerification(key) {
  const result = await metingAdminFetch('/admin/qr/qishui/verify/complete', {
    method: 'POST',
    body: { key },
    timeoutMs: 180_000,
  });
  if (!result.ok) return result;
  return { ok: true, data: result.data?.data || result.data };
}

export async function fetchQishuiVerificationAsset(name) {
  return metingAdminAsset(`/admin/qr/qishui/security/${encodeURIComponent(String(name || ''))}`, 45_000);
}

export async function validateMusicCookie(platform, cookie, options = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, error: '不支持的音源平台' };
  }
  const credential = typeof cookie === 'string' ? cookie.trim() : '';
  if (!credential) return { ok: false, error: '登录凭证为空，请重新扫码' };
  const kugouPlatform = platform === 'kugou'
    ? resolveKugouPlatform(null, null, credential, options?.kugouPlatform || options?.edition || '')
    : '';
  const result = await metingAdminFetch('/admin/cookies/validate', {
    method: 'POST',
    body: {
      platform,
      cookie: credential,
      ...(kugouPlatform ? { kugouPlatform } : {}),
    },
  });
  if (!result.ok) return result;
  const payload = result.data?.data || result.data;
  const userInfo = payload?.userInfo || null;
  const resolvedKugouPlatform = platform === 'kugou'
    ? resolveKugouPlatform(payload, userInfo, credential, kugouPlatform)
    : '';
  return {
    ok: true,
    data: {
      valid: Boolean(payload?.valid),
      error: payload?.error || '',
      userInfo,
      hasVip: userInfoHasVip(userInfo),
      hasSvip: userInfoHasSvip(userInfo),
      ...(resolvedKugouPlatform ? { kugouPlatform: resolvedKugouPlatform } : {}),
    },
  };
}

/** 进程内串行互斥锁：防止同号并发共享或同房双击写重入导致 Meting 写入重复记录。 */
const sharedPoolLocks = new Map();
async function withSharedPoolLock(lockKey, task) {
  const key = String(lockKey || 'global');
  const prev = sharedPoolLocks.get(key) || Promise.resolve();
  let release = () => {};
  const next = new Promise((resolve) => { release = resolve; });
  const chain = prev.then(() => next);
  sharedPoolLocks.set(key, chain);
  await prev;
  try {
    return await task();
  } finally {
    release();
    if (sharedPoolLocks.get(key) === chain) {
      sharedPoolLocks.delete(key);
    }
  }
}

/** 剥离 HTTP 头非法换行与控制字符，避免异常 Cookie 触发 ERR_INVALID_CHAR。 */
function sanitizeHeaderCookie(rawCookie) {
  return String(rawCookie || '').replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim();
}

/** 若酷狗 Cookie 未显式包含版本字段且已知版本，补齐 KUGOU_API_PLATFORM 保证下游双版本一致。 */
function ensureKugouCookiePlatform(platform, rawCookie, kugouPlatform = '') {
  const cleaned = sanitizeHeaderCookie(rawCookie);
  if (platform !== 'kugou' || !cleaned) return cleaned;
  const edition = normalizeKugouPlatform(kugouPlatform);
  if (!edition || /(?:^|;)\s*(?:KUGOU_API_PLATFORM|kg_platform)=/i.test(cleaned)) return cleaned;
  return `${cleaned.replace(/;\s*$/, '')}; KUGOU_API_PLATFORM=${edition}`;
}

/** 严格解析房间备注：按最后一个 ` / 提供人：` 切分，仅取其前紧邻括号中的房间号与之后的提供人，杜绝房名/昵称注入串房或泄露房间号。 */
function parseRoomCookieNote(rawNote) {
  const text = String(rawNote || '').trim();
  if (!text) return { isRoom: false, roomId: '', provider: '' };
  const markerMatch = text.match(/^(.*?)\s*\/\s*提供人[：:]\s*([^/]*)$/u);
  const left = markerMatch ? markerMatch[1].trim() : text;
  const provider = markerMatch ? markerMatch[2].trim() : '';
  const idMatch = left.match(/[（(]([A-Za-z0-9_-]{4,32})[）)]\s*$/u);
  const roomId = idMatch ? idMatch[1].toUpperCase() : '';
  const isRoom = Boolean(
    roomId && (/^房间[：:（(]/u.test(left) || Boolean(markerMatch)),
  ) || /^房间[：:（(]/u.test(left);
  return { isRoom, roomId, provider };
}

function cookieBelongsToRoom(cookie, roomId) {
  const id = String(roomId || '').trim().toUpperCase();
  if (!id || !cookie || cookie.source === 'contribution') return false;
  const parsed = parseRoomCookieNote(cookie.note);
  return parsed.roomId === id;
}

async function deleteRoomRecordsFromList(cookies, roomId, platform, preferredBase = '', excludeCookieId = '') {
  const id = String(roomId || '').trim().toUpperCase();
  const plat = normalizeMusicAccountPlatform(platform);
  const skipId = String(excludeCookieId || '').trim();
  if (!id) return { ok: true };
  const records = (Array.isArray(cookies) ? cookies : []).filter((item) => (
    normalizeMusicAccountPlatform(item?.platform) === plat
      && cookieBelongsToRoom(item, id)
      && (!skipId || String(item?.id || '').trim() !== skipId)
  ));
  for (const record of records) {
    const path = `/admin/cookies/${encodeURIComponent(String(record.id || ''))}`;
    const deleted = await metingAdminFetch(path, { method: 'DELETE', preferredBase });
    if (!deleted.ok && deleted.status !== 404) return deleted;
  }
  return { ok: true };
}

/**
 * 校验并标准化个人音源账号凭证（用于普通成员个人歌单、云盘与收藏同步，不修改任何房间状态）。
 */
export async function preparePersonalMusicAccount({
  accountId,
  platform,
  cookie,
  kugouPlatform = '',
  providerName = '',
}, {
  validate = validateMusicCookie,
} = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, error: '不支持的音源平台' };
  }
  const plat = platform;
  const validation = await validate(plat, cookie, { kugouPlatform });
  if (!validation.ok) return validation;
  if (!validation.data.valid) {
    return { ok: false, error: validation.data.error || '账号验证失败' };
  }
  const hasVip = validation.data.hasVip;
  const userInfo = validation.data.userInfo;
  const resolvedKugouPlatform = plat === 'kugou'
    ? resolveKugouPlatform(null, userInfo, cookie, validation.data.kugouPlatform || kugouPlatform)
    : '';
  const normalizedCookie = ensureKugouCookiePlatform(plat, cookie, resolvedKugouPlatform);
  const cleanAccountId = String(accountId || '').trim() || 'personal';
  return {
    ok: true,
    cookie: normalizedCookie,
    data: toPublicMusicAccount(
      {
        id: `personal-${cleanAccountId}-${plat}`,
        platform: plat,
        shared: false,
        providerName: String(providerName || '').trim().slice(0, 64),
        userInfo,
        isValid: true,
        updatedAt: Date.now(),
      },
      {
        hasVip,
        hasSvip: validation.data.hasSvip,
        cookie: normalizedCookie,
        kugouPlatform: resolvedKugouPlatform,
      },
    ),
  };
}

/**
 * 扫码成功后绑定：
 * - VIP 共享 → 先校验 Meting 共享池（拦截同号重复与首页/房间互斥），通过后替换本房旧记录并写入 Meting
 * - VIP 不共享 → 仅存 OpenMusic 房间私有凭证，并清理该房旧共享记录
 * - 无 VIP 四平台 → 不上传 Meting，不支持共享，仅保留房间私有凭证（用于个人歌单与支持的漫游）
 */
export async function bindRoomMusicAccount({
  roomId,
  platform,
  cookie,
  shared,
  note,
  providerName = '',
  kugouPlatform = '',
  strictShareCheck = false,
}, {
  validate = validateMusicCookie,
  unbind = unbindRoomMusicAccount,
} = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, error: '不支持的音源平台' };
  }
  const plat = platform;
  const validation = await validate(plat, cookie, { kugouPlatform });
  if (!validation.ok) return validation;
  if (!validation.data.valid) {
    return { ok: false, error: validation.data.error || '账号验证失败' };
  }

  const hasVip = validation.data.hasVip;
  const userInfo = validation.data.userInfo;
  const resolvedKugouPlatform = plat === 'kugou'
    ? resolveKugouPlatform(null, userInfo, cookie, validation.data.kugouPlatform || kugouPlatform)
    : '';
  const normalizedCookie = ensureKugouCookiePlatform(plat, cookie, resolvedKugouPlatform);

  if (!hasVip) {
    // 无 VIP 四平台均允许房间私有绑定（不上传 Meting，不支持共享），同时清理该房可能残留的旧共享记录。
    await unbind(roomId, plat);
    return {
      ok: true,
      localOnly: true,
      cookie: normalizedCookie,
      data: toPublicMusicAccount(
        {
          id: `local-${String(roomId || '').toUpperCase()}-${plat}`,
          platform: plat,
          shared: false,
          userInfo,
          isValid: true,
          updatedAt: Date.now(),
        },
        { hasVip: false, cookie: normalizedCookie, kugouPlatform: resolvedKugouPlatform },
      ),
      message: plat === 'tencent'
        ? '账号暂无 VIP，已仅在本房保存，可浏览个人歌单（不支持共享）'
        : '账号暂无 VIP，已仅在本房保存，可用于个人歌单与漫游（不支持共享）',
    };
  }

  if (!shared) {
    // 未共享账号不写入 Meting，并清理该房间在共享池中的账号记录。
    await unbind(roomId, plat);
    return {
      ok: true,
      localOnly: true,
      cookie: normalizedCookie,
      data: toPublicMusicAccount(
        {
          id: `local-${String(roomId || '').toUpperCase()}-${plat}`,
          platform: plat,
          shared: false,
          userInfo,
          isValid: true,
          updatedAt: Date.now(),
        },
        { hasVip: true, hasSvip: validation.data.hasSvip, cookie: normalizedCookie, kugouPlatform: resolvedKugouPlatform },
      ),
    };
  }

  const targetUid = resolveNormalizedAccountUid(plat, userInfo, normalizedCookie);
  const lockKey = targetUid ? `uid:${plat}:${targetUid}` : `room:${String(roomId || '').trim().toUpperCase()}:${plat}`;
  return withSharedPoolLock(lockKey, async () => {
    const poolRes = await metingAdminFetch('/admin/cookies');
    if (!poolRes.ok) return poolRes;
    const poolCookies = extractMetingCookieList(poolRes.data);
    const existing = findExistingSharedCookie(poolCookies, {
      platform: plat,
      userInfo,
      cookie: normalizedCookie,
      excludeRoomId: roomId,
    });
    if (existing) {
      const notice = buildAlreadySharedNotice(existing.source, 'room');
      if (strictShareCheck) {
        return {
          ok: false,
          status: 409,
          alreadyShared: true,
          existingSource: existing.source,
          code: notice.code,
          error: notice.message,
        };
      }
      // 房间新扫码时勾选了「共享」但同号已在首页或其他房间共享：不重复入池，温和转为本房私有绑定
      await deleteRoomRecordsFromList(poolCookies, roomId, plat, poolRes.upstreamBase || '');
      invalidateMusicContributionsCache();
      return {
        ok: true,
        localOnly: true,
        shareIntercepted: true,
        alreadyShared: true,
        existingSource: existing.source,
        code: notice.code,
        cookie: normalizedCookie,
        data: toPublicMusicAccount(
          {
            id: `local-${String(roomId || '').toUpperCase()}-${plat}`,
            platform: plat,
            shared: false,
            userInfo,
            isValid: true,
            updatedAt: Date.now(),
          },
          { hasVip: true, hasSvip: validation.data.hasSvip, cookie: normalizedCookie, kugouPlatform: resolvedKugouPlatform },
        ),
        message: `已绑定到本房间（仅房间可用）· ${notice.message}`,
      };
    }

    // 先写入新记录再删除本房旧记录，避免上游 POST 失败时丢失原有有效共享 Cookie
    const result = await metingAdminFetch('/admin/cookies', {
      method: 'POST',
      preferredBase: poolRes.upstreamBase || '',
      body: {
        platform: plat,
        cookie: normalizedCookie,
        note: note || `房间（${String(roomId || '').trim().toUpperCase()}）`,
        ...(resolvedKugouPlatform ? { kugouPlatform: resolvedKugouPlatform } : {}),
      },
    });
    if (!result.ok) return result;
    const created = extractMetingAdminPayload(result.data);
    await deleteRoomRecordsFromList(poolCookies, roomId, plat, poolRes.upstreamBase || '', String(created?.id || ''));
    invalidateMusicContributionsCache();
    return {
      ok: true,
      localOnly: false,
      data: toPublicMusicAccount(created, {
        hasVip: true,
        hasSvip: validation.data.hasSvip,
        shared: Boolean(shared),
        cookie: normalizedCookie,
        kugouPlatform: resolvedKugouPlatform,
      }),
      cookie: normalizedCookie,
      message: result.data?.message || (shared ? '已共享到全站' : '已绑定仅本房间'),
    };
  });
}

/** 一次性漫游：Cookie 不入库 */
export async function fetchEphemeralFmSong(cookie, mode = '', platform = 'netease', excludeIds = []) {
  const plat = normalizeMusicAccountPlatform(platform);
  const result = await metingAdminFetch('/admin/fm', {
    method: 'POST',
    body: { cookie, mode, platform: plat, excludeIds },
    retryOnFailover: true,
  });
  if (!result.ok) return result;
  return { ok: true, data: result.data?.data ?? result.data };
}

export async function fetchRoomMusicAccounts(roomId) {
  const id = String(roomId || '').trim().toUpperCase();
  if (!id) return { ok: false, error: '缺少房间 ID' };
  const result = await metingAdminFetch('/admin/cookies');
  if (!result.ok) return result;
  const accounts = extractMetingCookieList(result.data)
    .filter((cookie) => cookieBelongsToRoom(cookie, id))
    .reduce((mapped, cookie) => {
      const platform = normalizeMusicAccountPlatform(cookie?.platform);
      if (!mapped[platform]) mapped[platform] = toPublicMusicAccount(cookie, { shared: true });
      return mapped;
    }, {});
  return {
    ok: true,
    data: {
      netease: accounts.netease || null,
      tencent: accounts.tencent || null,
      kugou: accounts.kugou || null,
      qishui: accounts.qishui || null,
    },
  };
}

async function removeRoomCookieRecords(roomId, platform) {
  const id = String(roomId || '').trim().toUpperCase();
  const plat = normalizeMusicAccountPlatform(platform);
  const result = await metingAdminFetch('/admin/cookies');
  if (!result.ok) return result;
  const deleted = await deleteRoomRecordsFromList(
    extractMetingCookieList(result.data),
    id,
    plat,
    result.upstreamBase || '',
  );
  if (deleted.ok) invalidateMusicContributionsCache();
  return deleted;
}

export async function setRoomMusicAccountShared(
  roomId,
  platform,
  shared,
  cookie = '',
  note = '',
  providerName = '',
  kugouPlatform = '',
) {
  const id = String(roomId || '').trim().toUpperCase();
  const plat = normalizeMusicAccountPlatform(platform);
  if (shared) {
    return bindRoomMusicAccount({
      roomId: id,
      platform: plat,
      cookie,
      shared: true,
      note: note || ('房间（' + id + '） / 提供人：未知'),
      providerName,
      kugouPlatform,
      strictShareCheck: true,
    });
  }
  return removeRoomCookieRecords(id, plat);
}

export async function unbindRoomMusicAccount(roomId, platform) {
  return removeRoomCookieRecords(roomId, platform);
}

const GENERIC_PROVIDER_NAMES = new Set(['', '未知', 'admin', 'qq用户', '热心听友', '匿名', 'anonymous']);

function isRoomSharedCookieNote(note) {
  return parseRoomCookieNote(note).isRoom;
}

function normalizeProviderDisplayName(raw) {
  const text = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!text || GENERIC_PROVIDER_NAMES.has(text.toLowerCase())) return '';
  return text;
}

function extractRoomProviderName(note, userInfo) {
  const fromNote = normalizeProviderDisplayName(parseRoomCookieNote(note).provider);
  if (fromNote) return fromNote;
  const fromNick = normalizeProviderDisplayName(userInfo?.nickname);
  if (fromNick) return fromNick;
  return '热心听友';
}

function extractHomepageProviderName(cookie, userInfo) {
  const fromField = normalizeProviderDisplayName(cookie?.providerName);
  if (fromField) return fromField;
  const note = String(cookie?.note || '').trim();
  const noteMatch = note.match(/^首页共享\s*[·:：-]\s*(.+)$/u);
  const fromNote = normalizeProviderDisplayName(noteMatch?.[1]);
  if (fromNote) return fromNote;
  const fromNick = normalizeProviderDisplayName(userInfo?.nickname);
  if (fromNick) return fromNick;
  return '热心听友';
}

function resolveCookieMembership(cookie, platform) {
  const info = cookie?.userInfo || {};
  const hasSvip = platform === 'qishui'
    ? Boolean(info.isSvip || info.canPlaySvip || (Number(info.svipType) || 0) > 0)
    : Boolean(
      info.isSvip
      || info.canPlaySvip
      || (Number(info.svipType) || 0) > 0
      || cookie?.hasSvip,
    );
  const hasVip = Boolean(
    hasSvip
    || cookie?.hasVip
    || info.isVip
    || info.canPlayVip
    || (Number(info.vipType) || 0) > 0,
  );
  return { hasVip, hasSvip };
}

function normalizeAccountUidValue(platform, value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '0') return '';
  if (platform === 'tencent') {
    const stripped = raw.replace(/^o0*(?=\d+$)/i, '');
    return stripped && stripped !== '0' ? stripped : '';
  }
  return raw;
}

function extractUidFromRawCookie(platform, rawCookie) {
  const text = String(rawCookie || '');
  if (!text) return '';
  if (platform === 'kugou') {
    const match = text.match(/(?:^|;)\s*userid=([^;]+)/i);
    return normalizeAccountUidValue('kugou', match?.[1]);
  }
  if (platform === 'tencent') {
    for (const part of text.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      if (['uin', 'p_uin', 'wxuin', 'qqmusic_uin', 'str_musicid'].includes(key)) {
        const normalized = normalizeAccountUidValue('tencent', val);
        if (normalized) return normalized;
      }
    }
  }
  return '';
}

export function resolveNormalizedAccountUid(platform, userInfo = null, rawCookie = '') {
  const info = userInfo && typeof userInfo === 'object' ? userInfo : {};
  for (const candidate of [info.userId, info.uid, info.uin, info.openId]) {
    const normalized = normalizeAccountUidValue(platform, candidate);
    if (normalized) return normalized;
  }
  return extractUidFromRawCookie(platform, rawCookie);
}

function resolveCookieAccountUid(cookie) {
  const plat = String(cookie?.platform || '').trim().toLowerCase();
  return resolveNormalizedAccountUid(plat, cookie?.userInfo, cookie?.cookie || '');
}

/**
 * 校验账号是否已在 Meting 共享池中存在有效活跃 VIP 记录（支持首页与房间互斥）：
 * - 仅命中启用且有效且具备 VIP 权益的记录；已失效或禁用的旧记录允许重新共享恢复
 * - 若传入 excludeRoomId，则忽略该房间自身已有记录（允许同房重扫或切换版本）
 */
export function findExistingSharedCookie(cookies, {
  platform,
  userInfo = null,
  cookie = '',
  excludeRoomId = '',
} = {}) {
  const targetPlatform = String(platform || '').trim().toLowerCase();
  if (!isMusicAccountPlatform(targetPlatform)) return null;
  const targetUid = resolveNormalizedAccountUid(targetPlatform, userInfo, cookie);
  if (!targetUid) return null;

  const list = Array.isArray(cookies) ? cookies : [];
  let roomMatch = null;
  let poolMatch = null;

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    if (item.isActive === false || item.isValid === false) continue;
    const itemPlatform = String(item.platform || '').trim().toLowerCase();
    if (itemPlatform !== targetPlatform) continue;

    const { hasVip } = resolveCookieMembership(item, itemPlatform);
    if (!hasVip) continue;

    const itemUid = resolveNormalizedAccountUid(
      itemPlatform,
      item.userInfo,
      item.cookie || item.cookiePreview || '',
    );
    if (!itemUid || itemUid !== targetUid) continue;

    if (excludeRoomId && cookieBelongsToRoom(item, excludeRoomId)) {
      continue;
    }

    const isHomepage = item.source === 'contribution'
      || Boolean(item.contributionKey)
      || String(item.note || '').startsWith('contribution:');
    if (isHomepage) {
      return {
        source: 'homepage',
        cookieId: String(item.id || ''),
        platform: itemPlatform,
        kugouPlatform: itemPlatform === 'kugou' ? resolveKugouPlatform(item, item.userInfo) : '',
      };
    }

    const isRoom = item.source === 'room' || isRoomSharedCookieNote(item.note);
    if (isRoom) {
      if (!roomMatch) {
        roomMatch = {
          source: 'room',
          cookieId: String(item.id || ''),
          platform: itemPlatform,
          kugouPlatform: itemPlatform === 'kugou' ? resolveKugouPlatform(item, item.userInfo) : '',
        };
      }
      continue;
    }

    if (!poolMatch) {
      poolMatch = {
        source: 'pool',
        cookieId: String(item.id || ''),
        platform: itemPlatform,
        kugouPlatform: itemPlatform === 'kugou' ? resolveKugouPlatform(item, item.userInfo) : '',
      };
    }
  }

  return roomMatch || poolMatch;
}

export function buildAlreadySharedNotice(existingSource, targetScope = 'homepage') {
  if (targetScope === 'room') {
    if (existingSource === 'homepage') {
      return {
        code: 'MUSIC_ACCOUNT_ALREADY_SHARED_ON_HOMEPAGE',
        message: '这个账号已在首页共享过会员啦，首页与房间共享互斥，本房间保留私有使用即可，谢谢你的心意 ♪',
      };
    }
    if (existingSource === 'room') {
      return {
        code: 'MUSIC_ACCOUNT_ALREADY_SHARED_IN_ROOM',
        message: '这个账号已在其他房间开启全站共享啦，无需重复共享，感谢你的持续支持 ♪',
      };
    }
    return {
      code: 'MUSIC_ACCOUNT_ALREADY_SHARED',
      message: '这个账号已经在全站共享池里啦，本房间保留私有使用即可，谢谢你的热心支持 ♪',
    };
  }

  if (existingSource === 'room') {
    return {
      code: 'MUSIC_ACCOUNT_ALREADY_SHARED_IN_ROOM',
      message: '这个账号已在房间开启全站共享啦，首页与房间共享互斥，无需重复添加，谢谢你的暖心支持 ♪',
    };
  }
  if (existingSource === 'homepage') {
    return {
      code: 'MUSIC_ACCOUNT_ALREADY_SHARED',
      message: '这个账号已经在首页参与全站共享啦，不用重复添加，谢谢你的暖心支持 ♪',
    };
  }
  return {
    code: 'MUSIC_ACCOUNT_ALREADY_SHARED',
    message: '这个账号已经在全站共享池里啦，不用重复添加，谢谢你的热心支持 ♪',
  };
}

/**
 * 从 Meting Cookie 池聚合公开共享致谢名单（同时纳入首页共享与房间共享的有效 VIP/SVIP 账号）：
 * - 过滤已禁用、已失效、无 VIP 权限的账号及站长非共享兜底号
 * - 按 (platform, accountUid) 去重：同一账号同时在首页和房间共享时优先保留首页署名，多房共享保留最新一条并合并最高会员等级
 * - 仅返回脱敏后的公开字段，不透出 Cookie、房间名、房间号或用户 UID
 */
export function buildSharedContributionsFromCookies(cookies, limit = 200) {
  const maxItems = Math.min(Math.max(1, Math.floor(Number(limit) || 200)), 500);
  const list = Array.isArray(cookies) ? cookies : [];
  const deduped = new Map();

  for (const cookie of list) {
    if (!cookie || typeof cookie !== 'object') continue;
    if (cookie.isActive === false || cookie.isValid === false) continue;
    const rawPlatform = String(cookie.platform || '').trim().toLowerCase();
    if (!isMusicAccountPlatform(rawPlatform)) continue;

    const { hasVip, hasSvip } = resolveCookieMembership(cookie, rawPlatform);
    if (!hasVip) continue;

    const isHomepage = cookie.source === 'contribution'
      || Boolean(cookie.contributionKey)
      || String(cookie.note || '').startsWith('contribution:');
    const isRoom = !isHomepage && (cookie.source === 'room' || isRoomSharedCookieNote(cookie.note));
    if (!isHomepage && !isRoom) continue;

    const source = isHomepage ? 'homepage' : 'room';
    const info = cookie.userInfo || {};
    const providerName = isHomepage
      ? extractHomepageProviderName(cookie, info)
      : extractRoomProviderName(cookie.note, info);
    const tier = hasSvip ? 'svip' : 'vip';
    const updatedAt = Number(cookie.updatedAt) || Number(cookie.createdAt) || 0;
    const sortAt = Number(cookie.createdAt) || updatedAt;
    const kugouPlatform = rawPlatform === 'kugou'
      ? resolveKugouPlatform(cookie, info)
      : '';

    const uid = resolveCookieAccountUid(cookie);
    const dedupeKey = uid
      ? `${rawPlatform}:uid:${uid}`
      : `${rawPlatform}:name:${providerName.toLowerCase() === '热心听友' ? String(cookie.id || sortAt) : providerName.toLowerCase()}`;

    const candidate = {
      providerName,
      platform: rawPlatform,
      tier,
      source,
      updatedAt,
      kugouPlatform,
      _sortAt: sortAt,
    };

    const existing = deduped.get(dedupeKey);
    if (!existing) {
      deduped.set(dedupeKey, candidate);
      continue;
    }

    const mergedTier = existing.tier === 'svip' || candidate.tier === 'svip' ? 'svip' : 'vip';
    const mergedUpdatedAt = Math.max(existing.updatedAt, candidate.updatedAt);
    const mergedSortAt = Math.max(existing._sortAt, candidate._sortAt);

    // 同一账号同时在首页与房间共享时优先保留首页署名；同来源保留最新一条
    const preferCandidate =
      (candidate.source === 'homepage' && existing.source !== 'homepage')
      || (candidate.source === existing.source && candidate.updatedAt >= existing.updatedAt);

    const winner = preferCandidate ? candidate : existing;
    deduped.set(dedupeKey, {
      ...winner,
      kugouPlatform: winner.kugouPlatform || existing.kugouPlatform || candidate.kugouPlatform || '',
      tier: mergedTier,
      updatedAt: mergedUpdatedAt,
      _sortAt: mergedSortAt,
    });
  }

  return [...deduped.values()]
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier === 'svip' ? -1 : 1;
      return (b._sortAt - a._sortAt) || (b.updatedAt - a.updatedAt);
    })
    .slice(0, maxItems)
    .map((item) => ({
      providerName: item.providerName,
      platform: item.platform,
      tier: item.tier,
      source: item.source,
      updatedAt: item.updatedAt,
      ...(item.kugouPlatform ? { kugouPlatform: item.kugouPlatform } : {}),
    }));
}

const CONTRIBUTIONS_CACHE_TTL_MS = 20_000;
let contributionsCache = { expiresAt: 0, items: null };
let contributionsInflight = null;

export function invalidateMusicContributionsCache() {
  contributionsCache = { expiresAt: 0, items: null };
}

export async function fetchMusicContributions(limit = 200) {
  const safeLimit = Math.min(Math.max(1, Math.floor(Number(limit) || 200)), 500);
  const now = Date.now();
  if (contributionsCache.items && now < contributionsCache.expiresAt) {
    return { ok: true, data: contributionsCache.items.slice(0, safeLimit) };
  }
  if (!contributionsInflight) {
    contributionsInflight = (async () => {
      const cookiesRes = await metingAdminFetch('/admin/cookies');
      if (cookiesRes.ok) {
        const full = buildSharedContributionsFromCookies(extractMetingCookieList(cookiesRes.data), 500);
        contributionsCache = { expiresAt: Date.now() + CONTRIBUTIONS_CACHE_TTL_MS, items: full };
        return { ok: true, data: full };
      }
      const result = await metingAdminFetch('/admin/contributions?limit=500');
      if (!result.ok) return result;
      const fallbackItems = Array.isArray(result.data?.data) ? result.data.data : [];
      contributionsCache = { expiresAt: Date.now() + CONTRIBUTIONS_CACHE_TTL_MS, items: fallbackItems };
      return { ok: true, data: fallbackItems };
    })().finally(() => {
      contributionsInflight = null;
    });
  }
  const shared = await contributionsInflight;
  if (!shared.ok) return shared;
  return { ok: true, data: shared.data.slice(0, safeLimit) };
}


/**
 * 按平台检查当前 Cookie 池的会员能力。
 * 各平台高级音质均按对应账号实际会员等级判断，汽水只读取 PC 会员接口明确返回的 SVIP 字段。
 */
export async function getMetingQualityCapabilities() {
  const result = await metingAdminFetch('/admin/cookies');
  if (!result.ok) return result;
  const cookies = extractMetingCookieList(result.data);
  const capabilities = {
    neteaseSvip: false,
    tencentSvip: false,
    qishuiVip: false,
    qishuiSvip: false,
  };
  cookies.forEach((cookie) => {
    if (cookie?.isActive === false || cookie?.isValid === false) return false;
    const info = cookie?.userInfo || {};
    const hasSvip = cookie?.platform === 'qishui'
      ? Boolean(info.isSvip || info.canPlaySvip || (Number(info.svipType) || 0) > 0)
      : Boolean(
        info.isSvip
        || info.canPlaySvip
        || (Number(info.svipType) || 0) > 0
        || cookie.hasSvip,
      );
    const hasVip = Boolean(
      cookie.hasVip
      || info.isVip
      || info.canPlayVip
      || info.isSvip
      || info.canPlaySvip
      || (Number(info.vipType) || 0) > 0
      || (Number(info.svipType) || 0) > 0,
    );
    if (cookie?.platform === 'netease' && hasSvip) capabilities.neteaseSvip = true;
    if (cookie?.platform === 'tencent' && hasSvip) capabilities.tencentSvip = true;
    if (cookie?.platform === 'qishui' && hasVip) capabilities.qishuiVip = true;
    if (cookie?.platform === 'qishui' && hasSvip) capabilities.qishuiSvip = true;
  });
  return {
    ok: true,
    hasSvip: capabilities.neteaseSvip || capabilities.tencentSvip,
    ...capabilities,
  };
}

/** 检查 Meting Cookie 池是否存在指定平台的有效会员账号。 */
export async function hasMetingVipAccount(platform) {
  const target = normalizeMusicAccountPlatform(platform);
  const result = await metingAdminFetch('/admin/cookies');
  if (!result.ok) return result;
  const cookies = extractMetingCookieList(result.data);
  const hasVip = cookies.some((cookie) => {
    if (cookie?.platform !== target || cookie?.isActive === false || cookie?.isValid === false) return false;
    const info = cookie?.userInfo || {};
    return Boolean(cookie.hasVip || info.isVip || info.canPlayVip || info.isSvip || info.canPlaySvip || Number(info.vipType) > 0);
  });
  return { ok: true, hasVip };
}

/** 首页贡献会员 Cookie：先校验凭证并查重 Meting 共享池（拦截同号重复与房间共享互斥），再提交 Meting。 */
export async function contributeMusicAccount(
  platform,
  cookie,
  providerName = '',
  revokeToken = '',
  kugouPlatform = '',
) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, error: '不支持的音源平台' };
  }
  const validation = await validateMusicCookie(platform, cookie, { kugouPlatform });
  if (!validation.ok) return validation;
  if (!validation.data.valid) {
    return { ok: false, status: 400, error: validation.data.error || '账号验证失败' };
  }
  if (!validation.data.hasVip) {
    return {
      ok: false,
      status: 400,
      error: '这个账号暂时没有会员播放权益，暂时不能加入共享池；如果是在房间里绑定，仍然可以用来漫游哦～',
    };
  }
  const resolvedKugouPlatform = platform === 'kugou'
    ? resolveKugouPlatform(null, validation.data.userInfo, cookie, validation.data.kugouPlatform || kugouPlatform)
    : '';
  const normalizedCookie = ensureKugouCookiePlatform(platform, cookie, resolvedKugouPlatform);

  const targetUid = resolveNormalizedAccountUid(platform, validation.data.userInfo, normalizedCookie);
  const lockKey = targetUid ? `uid:${platform}:${targetUid}` : `contrib:${platform}`;
  return withSharedPoolLock(lockKey, async () => {
    const poolRes = await metingAdminFetch('/admin/cookies');
    if (!poolRes.ok) return poolRes;
    const existing = findExistingSharedCookie(extractMetingCookieList(poolRes.data), {
      platform,
      userInfo: validation.data.userInfo,
      cookie: normalizedCookie,
    });
    if (existing) {
      const notice = buildAlreadySharedNotice(existing.source, 'homepage');
      return {
        ok: false,
        status: 409,
        alreadyShared: true,
        existingSource: existing.source,
        code: notice.code,
        error: notice.message,
      };
    }

    const result = await metingAdminFetch('/admin/contribute', {
      method: 'POST',
      preferredBase: poolRes.upstreamBase || '',
      body: {
        platform,
        cookie: normalizedCookie,
        providerName,
        revokeToken,
        ...(resolvedKugouPlatform ? { kugouPlatform: resolvedKugouPlatform } : {}),
      },
      timeoutMs: 45000,
    });
    if (!result.ok) return result;
    invalidateMusicContributionsCache();
    return {
      ok: true,
      data: result.data?.data || result.data,
      updated: Boolean(result.data?.updated),
      message: result.data?.message || '共享成功，谢谢你帮大家点亮更多好歌 ♪',
      revokeToken: String(result.data?.revokeToken || revokeToken || ''),
    };
  });
}

export async function revokeMusicContribution(revokeToken) {
  const token = String(revokeToken || '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return { ok: false, error: '撤销 ID 无效' };
  const result = await metingAdminFetch('/admin/contributions/revoke', {
    method: 'POST',
    body: { revokeToken: token },
  });
  if (!result.ok) return result;
  invalidateMusicContributionsCache();
  return { ok: true, message: result.data?.message || '共享已取消' };
}

/** 服务启动/房间刷新时迁移旧的“未共享房间 Cookie”到 OpenMusic 私有存储。 */
export async function fetchRoomMusicAccountCredentials(roomId) {
  const id = String(roomId || '').trim().toUpperCase();
  if (!id) return { ok: false, error: '缺少房间 ID' };
  const result = await metingAdminFetch(`/admin/room-cookies/${encodeURIComponent(id)}/credentials`);
  if (!result.ok) return result;
  const raw = extractMetingAdminPayload(result.data) || {};
  return {
    ok: true,
    data: Object.fromEntries(
      Object.entries(raw).map(([platform, item]) => [
        platform,
        {
          cookie: String(item?.cookie || ''),
          shared: Boolean(item?.shared),
          account: toPublicMusicAccount(item?.account, {
            hasVip: Boolean(item?.account?.hasVip),
            hasSvip: Boolean(item?.account?.hasSvip),
            cookie: String(item?.cookie || ''),
          }),
        },
      ]),
    ),
  };
}

const VALID_USER_PLAYLIST_FILTERS = new Set(['all', 'liked', 'created', 'collected']);

function extractQueryParamId(rawUrl) {
  const match = String(rawUrl || '').match(/[?&]id=([^&]+)/i);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]).trim();
  } catch {
    return match[1].trim();
  }
}

const MAX_PERSONAL_LIBRARY_PLAYLISTS = 500;
const MAX_PERSONAL_LIBRARY_SONGS = 5000;

/** 规范化个人歌库封面/头像地址，绝不透出 Meting 内网或私有主机地址；相对代理统一使用 /api/meting。 */
export function normalizePersonalLibraryPic(rawPic, platform = 'netease') {
  const value = String(rawPic ?? '').trim();
  if (!value) return '';
  if (value.startsWith('/api/meting?')) {
    try {
      const parsed = new URL(value, 'https://openmusic.local');
      const s = String(parsed.searchParams.get('server') || platform).trim().toLowerCase();
      const type = String(parsed.searchParams.get('type') || '').trim().toLowerCase();
      const id = String(parsed.searchParams.get('id') || '').trim();
      if (isMusicAccountPlatform(s) && type === 'pic' && id && id.length <= 256) {
        return `/api/meting?server=${encodeURIComponent(s)}&type=pic&id=${encodeURIComponent(id)}`;
      }
      return '';
    } catch {
      return '';
    }
  }
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      if (parsed.username || parsed.password) return '';
      if (isConfiguredMetingUrl(value)) {
        const s = String(parsed.searchParams.get('server') || platform).trim().toLowerCase();
        const type = String(parsed.searchParams.get('type') || '').trim().toLowerCase();
        const id = String(parsed.searchParams.get('id') || '').trim();
        if (isMusicAccountPlatform(s) && type === 'pic' && id && id.length <= 256) {
          return `/api/meting?server=${encodeURIComponent(s)}&type=pic&id=${encodeURIComponent(id)}`;
        }
        return '';
      }
      if (isBlockedMediaHostname(parsed.hostname) || (!parsed.hostname.includes('.') && !parsed.hostname.includes(':'))) {
        return '';
      }
      return value.replace(/^http:\/\//i, 'https://');
    } catch {
      return '';
    }
  }
  if (!value.startsWith('@') && !value.startsWith('/') && value.length <= 256 && isMusicAccountPlatform(platform)) {
    return `/api/meting?server=${encodeURIComponent(platform)}&type=pic&id=${encodeURIComponent(value)}`;
  }
  return '';
}

export function normalizePersonalLibraryProfile(raw, platform, fallbackAccount = null) {
  const plat = normalizeMusicAccountPlatform(raw?.platform || platform);
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawStats = src.stats && typeof src.stats === 'object' ? src.stats : {};
  const stats = {};
  for (const key of ['level', 'listenSongs', 'createDays', 'follows', 'fans', 'createdPlaylistCount', 'collectedPlaylistCount']) {
    const val = rawStats[key];
    if (val === undefined || val === null || typeof val === 'boolean' || (typeof val === 'string' && !val.trim())) continue;
    if (Number.isFinite(Number(val))) {
      stats[key] = Math.max(0, Math.floor(Number(val)));
    }
  }
  const hasSvip = Boolean(src.isSvip || src.canPlaySvip || fallbackAccount?.hasSvip);
  const hasVip = Boolean(hasSvip || src.isVip || src.canPlayVip || fallbackAccount?.hasVip);
  const kugouPlatform = plat === 'kugou'
    ? (normalizeKugouPlatform(src.kugouPlatform) || normalizeKugouPlatform(fallbackAccount?.kugouPlatform) || '')
    : '';
  return {
    platform: plat,
    ...(kugouPlatform ? { kugouPlatform } : {}),
    userId: String(src.userId || fallbackAccount?.userId || '').slice(0, 64),
    nickname: String(src.nickname || fallbackAccount?.nickname || '已登录用户').trim().slice(0, 64),
    avatarUrl: normalizePersonalLibraryPic(src.avatarUrl || fallbackAccount?.avatarUrl || '', plat),
    signature: String(src.signature || '').trim().slice(0, 200),
    hasVip,
    hasSvip,
    stats,
  };
}

export function normalizePersonalLibraryPlaylist(raw, platform) {
  if (!raw || typeof raw !== 'object') return null;
  const plat = normalizeMusicAccountPlatform(raw.source || platform);
  const id = String(raw.id || '').trim();
  if (!id || id.length > 256) return null;
  const isLiked = Boolean(raw.isLiked || raw.category === 'liked');
  const category = isLiked
    ? 'liked'
    : raw.category === 'collected'
      ? 'collected'
      : 'created';
  return {
    id,
    source: plat,
    title: String(raw.title || raw.name || (isLiked ? '我喜欢的音乐' : '未命名歌单')).trim().slice(0, 120),
    author: String(raw.author || raw.creator?.nickname || '').trim().slice(0, 80),
    pic: normalizePersonalLibraryPic(raw.pic || raw.coverImgUrl || raw.cover || '', plat),
    trackCount: Math.max(0, Math.floor(Number(raw.trackCount ?? raw.songCount ?? 0) || 0)),
    category,
    isLiked,
    isPrivate: Boolean(raw.isPrivate),
  };
}

export function normalizePersonalLibrarySong(raw, platform) {
  if (!raw || typeof raw !== 'object') return null;
  const plat = normalizeMusicAccountPlatform(raw.source || platform);
  const idFromUrl = typeof raw.url === 'string' && raw.url.includes('?')
    ? extractQueryParamId(raw.url)
    : '';
  const rawUrlId = !idFromUrl && (
    typeof raw.url === 'number'
    || (typeof raw.url === 'string' && raw.url.trim() && !/^https?:\/\//i.test(raw.url.trim()))
  )
    ? String(raw.url).trim()
    : '';
  const id = String(raw.id || raw.songmid || raw.mid || idFromUrl || rawUrlId || '').trim();
  if (!id || id.length > 256) return null;

  const rawArtist = raw.author ?? raw.artist ?? raw.artists ?? raw.singer ?? '';
  const artist = Array.isArray(rawArtist)
    ? rawArtist.map((item) => (typeof item === 'string' ? item : String(item?.name || ''))).filter(Boolean).join(' / ')
    : String(rawArtist || '').trim();

  const rawDuration = Number(raw.duration ?? raw.dt ?? raw.interval ?? raw.time);
  const duration = Number.isFinite(rawDuration) && rawDuration > 0
    ? Math.round(rawDuration < 10_000 ? rawDuration * 1000 : rawDuration)
    : undefined;

  return {
    id,
    source: plat,
    name: String(raw.title || raw.name || '未知歌曲').trim().slice(0, 160),
    artist: (artist || '未知歌手').slice(0, 160),
    album: String(raw.album || raw.album_name || '').trim().slice(0, 160),
    pic: normalizePersonalLibraryPic(raw.pic || raw.cover || '', plat),
    ...(duration ? { duration } : {}),
  };
}

function classifyPersonalLibraryFailure(result, { allowUnsupported400 = false } = {}) {
  if (result?.code === 'MUSIC_VERIFICATION_REQUIRED') {
    return {
      ok: false,
      status: 422,
      code: 'MUSIC_VERIFICATION_REQUIRED',
      error: result?.error || '该平台账号需要安全验证，请在官方客户端确认后重试',
    };
  }
  if (result?.code === 'MUSIC_ACCOUNT_INVALID' || (result?.status === 422 && !result?.code)) {
    return {
      ok: false,
      status: 422,
      code: 'MUSIC_ACCOUNT_INVALID',
      error: result?.error || '该平台登录态已失效，请重新扫码绑定',
    };
  }
  if (allowUnsupported400) {
    const msg = String(result?.error || '');
    if (
      result?.code === 'INVALID_MUSIC_REQUEST'
      || result?.code === 'METING_INVALID_REQUEST'
      || (result?.status === 400 && /参数无效|不支持|不合法/.test(msg))
    ) {
      return {
        ok: false,
        status: 501,
        code: 'METING_USER_LIBRARY_UNSUPPORTED',
        error: '当前音源服务版本暂不支持读取个人歌单，请升级 Meting-API 后重试',
      };
    }
  }
  return result;
}

export async function fetchMetingUserProfile(platform, cookie, { kugouPlatform = '', signal } = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, status: 400, code: 'INVALID_MUSIC_PLATFORM', error: '不支持的音源平台' };
  }
  const credential = ensureKugouCookiePlatform(platform, cookie, kugouPlatform);
  if (!credential) {
    return { ok: false, status: 400, code: 'MUSIC_COOKIE_REQUIRED', error: '未绑定该平台音乐账号' };
  }
  const params = new URLSearchParams({ server: platform, type: 'user_profile' });
  const result = await metingAdminFetch(`/admin/openmusic?${params.toString()}`, {
    method: 'GET',
    timeoutMs: 20_000,
    signal,
    extraHeaders: { 'X-OpenMusic-Cookie': credential },
  });
  if (!result.ok) return classifyPersonalLibraryFailure(result, { allowUnsupported400: true });
  return { ok: true, data: result.data };
}

export async function fetchMetingUserPlaylists(platform, cookie, filter = 'all', { kugouPlatform = '', signal } = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, status: 400, code: 'INVALID_MUSIC_PLATFORM', error: '不支持的音源平台' };
  }
  const credential = ensureKugouCookiePlatform(platform, cookie, kugouPlatform);
  if (!credential) {
    return { ok: false, status: 400, code: 'MUSIC_COOKIE_REQUIRED', error: '未绑定该平台音乐账号' };
  }
  const safeFilter = VALID_USER_PLAYLIST_FILTERS.has(String(filter || '').trim().toLowerCase())
    ? String(filter).trim().toLowerCase()
    : 'all';
  const params = new URLSearchParams({ server: platform, type: 'user_playlist', id: safeFilter });
  const result = await metingAdminFetch(`/admin/openmusic?${params.toString()}`, {
    method: 'GET',
    timeoutMs: 25_000,
    signal,
    extraHeaders: { 'X-OpenMusic-Cookie': credential },
  });
  if (!result.ok) return classifyPersonalLibraryFailure(result, { allowUnsupported400: true });
  const rawList = Array.isArray(result.data)
    ? result.data
    : (Array.isArray(result.data?.data) ? result.data.data : []);
  const playlists = rawList
    .slice(0, MAX_PERSONAL_LIBRARY_PLAYLISTS)
    .map((item) => normalizePersonalLibraryPlaylist(item, platform))
    .filter(Boolean);
  return { ok: true, data: playlists };
}

export async function fetchMetingUserPlaylistTracks(platform, cookie, playlistId, { kugouPlatform = '', signal } = {}) {
  if (!isMusicAccountPlatform(platform)) {
    return { ok: false, status: 400, code: 'INVALID_MUSIC_PLATFORM', error: '不支持的音源平台' };
  }
  const credential = ensureKugouCookiePlatform(platform, cookie, kugouPlatform);
  if (!credential) {
    return { ok: false, status: 400, code: 'MUSIC_COOKIE_REQUIRED', error: '未绑定该平台音乐账号' };
  }
  const id = String(playlistId || '').trim();
  if (!id || id.length > 256 || /[\s?&#\r\n\u0000-\u001f\u007f]/.test(id)) {
    return { ok: false, status: 400, code: 'INVALID_PLAYLIST_ID', error: '歌单 ID 无效' };
  }
  const params = new URLSearchParams({ server: platform, type: 'playlist', id });
  const result = await metingAdminFetch(`/admin/openmusic?${params.toString()}`, {
    method: 'GET',
    timeoutMs: 45_000,
    signal,
    extraHeaders: { 'X-OpenMusic-Cookie': credential },
  });
  if (!result.ok) return classifyPersonalLibraryFailure(result, { allowUnsupported400: false });
  const rawList = Array.isArray(result.data)
    ? result.data
    : (Array.isArray(result.data?.data) ? result.data.data : []);
  const songs = rawList
    .slice(0, MAX_PERSONAL_LIBRARY_SONGS)
    .map((item) => normalizePersonalLibrarySong(item, platform))
    .filter(Boolean);
  return { ok: true, data: songs };
}

export async function fetchMetingUserCloud(
  cookie,
  { offset, limit, signal } = {},
  { requestAdmin = metingAdminFetch } = {},
) {
  const credential = String(cookie || '').trim();
  if (!credential) {
    return { ok: false, status: 400, code: 'MUSIC_COOKIE_REQUIRED', error: '未绑定网易云音乐账号' };
  }
  const normalizedOffset = Number.isInteger(offset) && offset > 0 ? offset : 0;
  const normalizedLimit = Number.isInteger(limit) && limit > 0
    ? Math.min(limit, MAX_PERSONAL_LIBRARY_SONGS)
    : 0;
  const params = new URLSearchParams({ server: 'netease', type: 'user_cloud' });
  if (normalizedOffset > 0) params.set('offset', String(normalizedOffset));
  if (normalizedLimit > 0) params.set('limit', String(normalizedLimit));
  const result = await requestAdmin(`/admin/openmusic?${params.toString()}`, {
    method: 'GET',
    timeoutMs: 50_000,
    signal,
    extraHeaders: { 'X-OpenMusic-Cookie': credential },
  });
  if (!result.ok) return classifyPersonalLibraryFailure(result, { allowUnsupported400: true });
  const payload = result.data && typeof result.data === 'object' ? result.data : {};
  const rawList = Array.isArray(payload.songs)
    ? payload.songs
    : (Array.isArray(payload.data) ? payload.data : (Array.isArray(result.data) ? result.data : []));
  const songs = rawList
    .slice(0, MAX_PERSONAL_LIBRARY_SONGS)
    .map((item) => {
      const normalized = normalizePersonalLibrarySong(item, 'netease');
      if (!normalized) return null;
      const fileSize = Number(item?.fileSize || 0);
      const bitrate = Number(item?.bitrate || 0);
      return {
        ...normalized,
        isCloud: true,
        ...(Number.isFinite(fileSize) && fileSize > 0 ? { fileSize } : {}),
        ...(Number.isFinite(bitrate) && bitrate > 0 ? { bitrate } : {}),
      };
    })
    .filter(Boolean);
  const nextOffsetRaw = Number(payload.nextOffset);
  const nextOffset = Number.isFinite(nextOffsetRaw) && nextOffsetRaw >= normalizedOffset
    ? nextOffsetRaw
    : (normalizedOffset + songs.length);
  const total = Math.max(Number(payload.total ?? payload.count ?? nextOffset) || 0, nextOffset, songs.length);
  const size = Math.max(0, Number(payload.size || 0) || 0);
  const maxSize = Math.max(0, Number(payload.maxSize || 0) || 0);
  const hasMore = typeof payload.hasMore === 'boolean'
    ? payload.hasMore
    : (nextOffset < total);
  return {
    ok: true,
    data: {
      songs,
      total,
      size,
      maxSize,
      offset: normalizedOffset,
      nextOffset,
      hasMore,
    },
  };
}

export async function syncMetingUserFavorite({
  platform,
  id,
  like,
  cookie,
  kugouPlatform = '',
  name = '',
  artist = '',
  signal,
} = {}, { requestAdmin = metingAdminFetch } = {}) {
  const normalizedPlatform = String(platform || '').trim().toLowerCase();
  const plat = isMusicAccountPlatform(normalizedPlatform) ? normalizedPlatform : '';
  if (!plat) {
    return { ok: false, status: 400, code: 'INVALID_MUSIC_PLATFORM', error: '不支持的音源平台' };
  }
  const songId = String(id || '').trim();
  if (!songId || songId.length > 128) {
    return { ok: false, status: 400, code: 'INVALID_SONG_ID', error: '歌曲 ID 无效' };
  }
  if (typeof like !== 'boolean') {
    return { ok: false, status: 400, code: 'INVALID_LIKE_FLAG', error: '收藏状态无效' };
  }
  const credential = ensureKugouCookiePlatform(plat, cookie, kugouPlatform);
  if (!credential) {
    return { ok: false, status: 400, code: 'MUSIC_COOKIE_REQUIRED', error: '未绑定该平台音乐账号' };
  }
  const result = await requestAdmin('/admin/openmusic/favorite', {
    method: 'POST',
    timeoutMs: 18_000,
    signal,
    extraHeaders: { 'X-OpenMusic-Cookie': credential },
    body: {
      server: plat,
      id: songId,
      like,
      ...(name ? { name: String(name).trim().slice(0, 120) } : {}),
      ...(artist ? { artist: String(artist).trim().slice(0, 120) } : {}),
    },
  });
  if (!result.ok) {
    if (result.status === 404 || result.code === 'FAVORITE_SYNC_UNSUPPORTED') {
      return {
        ok: false,
        status: 501,
        code: 'METING_FAVORITE_SYNC_UNSUPPORTED',
        error: '当前音源服务版本暂不支持收藏同步，请升级 Meting-API',
      };
    }
    if (result.code === 'FAVORITE_SYNC_REJECTED') {
      return {
        ok: false,
        status: 422,
        code: 'FAVORITE_SYNC_REJECTED',
        error: result.error || '平台暂不支持同步该歌曲的喜欢状态',
      };
    }
    if (result.code === 'SONG_NOT_FOUND') {
      return {
        ok: false,
        status: 404,
        code: 'SONG_NOT_FOUND',
        error: result.error || '对应平台未找到该歌曲',
      };
    }
    return classifyPersonalLibraryFailure(result, { allowUnsupported400: false });
  }
  return { ok: true, data: result.data };
}
