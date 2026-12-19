import { createHmac, timingSafeEqual, randomBytes } from 'crypto';
import { getRedisClient, isRedisEnabled } from './roomStorage.js';

// linuxdoAuth.js 和 githubAuth.js 除了接口地址/字段名以外几乎是同一套逻辑
// （state 签名验证、Redis 绑定存取、防止旧绑定悬挂）；这里抽成一个工厂，
// 两个模块只保留各自平台特有的 URL 构造 / code 换 token / 用户信息解析。

// 未配置 CLIENT_ID_SECRET 时的兜底：必须是进程启动时随机生成、不可预测的值——
// 之前用固定字符串兜底，任何拿到这份开源代码的人都能算出同样的签名，
// 使 state 形同虚设。随机兜底每次重启会变，但只影响「10 分钟内未完成的登录跳转」，
// 不影响已持久化的绑定关系本身。
const FALLBACK_STATE_SECRET = randomBytes(32).toString('hex');

function stateSecret() {
  return String(process.env.CLIENT_ID_SECRET || FALLBACK_STATE_SECRET);
}

const OAUTH_DIAGNOSTIC_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'ERR_TLS_CERT_ALTNAME_INVALID', 'OAUTH_HTTP_ERROR', 'OAUTH_RESPONSE_INVALID', 'OAUTH_RESPONSE_TOO_LARGE', 'invalid_client', 'invalid_grant', 'invalid_scope', 'redirect_uri_mismatch', 'bad_verification_code', 'incorrect_client_credentials', 'access_denied', 'ACCOUNT_KEY_UNAVAILABLE', 'ACCOUNT_SESSION_UNAVAILABLE', 'RISK_STORAGE_UNAVAILABLE', 'REDIS_UNAVAILABLE', 'IDENTITY_ALREADY_BOUND', 'PROVIDER_ALREADY_BOUND', 'ACCOUNT_RISK_BLOCKED']);
export function oauthFailureDetails(error, stage) {
  const candidate = error?.code || error?.cause?.code;
  return { stage, code: OAUTH_DIAGNOSTIC_CODES.has(candidate) ? candidate : ['AbortError', 'TimeoutError'].includes(error?.name) ? 'TIMEOUT' : 'OAUTH_FAILED', ...(Number.isInteger(error?.upstreamStatus) ? { upstreamStatus: error.upstreamStatus } : {}) };
}
export function oauthUpstreamError(status, code = 'OAUTH_HTTP_ERROR') {
  return Object.assign(new Error('OAuth 上游请求失败'), { code: OAUTH_DIAGNOSTIC_CODES.has(code) ? code : 'OAUTH_RESPONSE_INVALID', upstreamStatus: status });
}

export function createOAuthFailureReporter({ audit, metric, log = console.error, now = Date.now }) {
  const lastAudit = new Map();
  const stages = new Set(['configuration', 'state_signature', 'state_binding', 'token', 'profile', 'account_session']);
  const localCodes = new Set(['NOT_CONFIGURED', 'INVALID_OR_EXPIRED_STATE', 'MISSING_OR_USED_CHALLENGE', 'TIMEOUT', 'OAUTH_FAILED']);
  return (provider, failure) => {
    if (!['linuxdo', 'github'].includes(provider) || !stages.has(failure?.stage)) return;
    const detail = {
      provider, stage: failure.stage,
      code: OAUTH_DIAGNOSTIC_CODES.has(failure.code) || localCodes.has(failure.code) ? failure.code : 'OAUTH_FAILED',
      ...(Number.isInteger(failure.upstreamStatus) && failure.upstreamStatus >= 100 && failure.upstreamStatus <= 599 ? { upstreamStatus: failure.upstreamStatus } : {}),
    };
    metric('oauth_callback_failure_total', { provider, stage: detail.stage, code: detail.code });
    // 每进程最多 12 个固定槽位，同一提供方和阶段每分钟最多写一条既有审计
    const key = `${provider}:${detail.stage}`;
    const timestamp = now();
    if (lastAudit.has(key) && timestamp - lastAudit.get(key) < 60000) return;
    lastAudit.set(key, timestamp);
    log('OAuth callback failed', detail);
    audit('oauth_callback_failed', detail);
  };
}

import { isBlockedMediaHostname } from './mediaProxy.js';

// 授权码、客户端密钥和 Bearer 凭据不得跟随重定向，且必须拦截内网/回环/元数据地址，响应体受总超时与大小限制
export async function fetchOAuthJson(url, options = {}, timeoutMs = 10000) {
  let parsedUrl;
  try {
    parsedUrl = new URL(String(url || '').trim());
  } catch {
    throw oauthUpstreamError(400, 'OAUTH_URL_INVALID');
  }
  if ((parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') || parsedUrl.username || parsedUrl.password) {
    throw oauthUpstreamError(400, 'OAUTH_URL_INVALID');
  }
  if (process.env.NODE_ENV === 'production' && isBlockedMediaHostname(parsedUrl.hostname)) {
    throw oauthUpstreamError(400, 'OAUTH_URL_BLOCKED');
  }
  const controller = new AbortController();
  let reader;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error('OAuth 上游请求超时'), { code: 'ETIMEDOUT' }));
      controller.abort();
      void reader?.cancel().catch(() => {});
    }, timeoutMs);
  });
  try {
    return await Promise.race([timeout, (async () => {
      const response = await fetch(url, { ...options, redirect: 'error', signal: controller.signal });
      if (!response.body) throw oauthUpstreamError(response.status, response.ok ? 'OAUTH_RESPONSE_INVALID' : 'OAUTH_HTTP_ERROR');
      reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 262144) {
            void reader.cancel().catch(() => {});
            throw oauthUpstreamError(response.status, 'OAUTH_RESPONSE_TOO_LARGE');
          }
          chunks.push(Buffer.from(value));
        }
      } finally { reader.releaseLock(); }
      let data;
      try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { throw oauthUpstreamError(response.status, response.ok ? 'OAUTH_RESPONSE_INVALID' : 'OAUTH_HTTP_ERROR'); }
      if (!response.ok) throw oauthUpstreamError(response.status, data?.error || 'OAUTH_HTTP_ERROR');
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw oauthUpstreamError(response.status, 'OAUTH_RESPONSE_INVALID');
      return data;
    })()]);
  } finally { clearTimeout(timer); }
}

/** 仅允许跳回站内相对路径，避免 state 被用来做开放重定向 */
export function sanitizeReturnPath(path) {
  const value = String(path || '').trim();
  if (!/^\/[a-zA-Z0-9\-._~/%]*$/.test(value)) return '/';
  if (value.startsWith('//')) return '/'; // 防止 //evil.com 这类协议相对 URL
  return value;
}

/**
 * @param {object} opts
 * @param {string} opts.idField - 绑定记录里第三方账号 ID 的字段名，如 'linuxdoId' / 'githubId'
 * @param {string} opts.bindPrefix - Redis：providerId -> userId
 * @param {string} opts.profilePrefix - Redis：userId -> { [idField], username, avatarUrl, boundAt }
 * @param {(state: string) => string} opts.buildAuthorizeUrl
 * @param {(code: string) => Promise<string>} opts.exchangeCode - 返回 access_token
 * @param {(accessToken: string) => Promise<{ id: string, username: string, avatarUrl: string }>} opts.fetchProfile
 * @param {number} [opts.stateTtlSec] - 授权跳转允许的最长耗时（默认 10 分钟）
 */
export function createOAuthProvider(opts) {
  const stateTtlSec = opts.stateTtlSec ?? 10 * 60;
  const configuredRedis = opts.redis || null;
  const { idField, bindPrefix, profilePrefix } = opts;
  const normalizeRoomId = (value) => {
    const normalized = String(value ?? '').trim().toUpperCase();
    return /^[A-Z0-9]{4,16}$/.test(normalized) ? normalized : null;
  };
  const bindKey = (providerId, roomId) => roomId ? `${bindPrefix}${providerId}:${roomId}` : `${bindPrefix}${providerId}`;
  const profileKey = (userId, roomId) => roomId ? `${profilePrefix}${userId}:${roomId}` : `${profilePrefix}${userId}`;

  /**
   * 无状态签名 state，避免额外的服务端会话存储。
   * @param {{ purpose: string, userId?: string, returnPath?: string }} payload
   */
  function signState(payload) {
    const body = JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000) });
    const encoded = Buffer.from(body, 'utf8').toString('base64url');
    const sig = createHmac('sha256', stateSecret()).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifyState(token) {
    const raw = String(token || '');
    const dot = raw.lastIndexOf('.');
    if (dot <= 0) return null;
    const encoded = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);

    try {
      const expected = Buffer.from(createHmac('sha256', stateSecret()).update(encoded).digest('base64url'));
      const actual = Buffer.from(sig);
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      const iat = Number(payload.iat);
      if (!Number.isFinite(iat) || Math.floor(Date.now() / 1000) - iat > stateTtlSec) return null;
      return payload;
    } catch {
      return null;
    }
  }

  async function getProfileForUser(userId, roomId) {
    const client = configuredRedis || getRedisClient();
    if ((!configuredRedis && !isRedisEnabled()) || !client) return null;
    const id = String(userId || '').trim();
    if (!id) return null;
    try {
      const rid = normalizeRoomId(roomId);
      const keys = rid ? [profileKey(id, rid), profileKey(id, null)] : [profileKey(id, null)];
      for (const key of keys) {
        const raw = await client.get(key);
        if (!raw) continue;
        return JSON.parse(raw);
      }
      return null;
    } catch {
      return null;
    }
  }

  async function bindToUser(providerId, userId, profile, roomId) {
    const client = configuredRedis || getRedisClient();
    if ((!configuredRedis && !isRedisEnabled()) || !client) throw new Error('Redis 不可用，无法保存绑定');

    const rid = normalizeRoomId(roomId);
    const currentBindKey = bindKey(providerId, rid);
    const existingUserId = await client.get(currentBindKey);
    if (existingUserId && existingUserId !== userId) {
      if (rid) throw new Error('该房间已绑定其他房主身份');
      // 兼容旧的全局绑定：这个第三方账号之前绑定给别的 userId 的旧关联需要清掉。
      await client.del(`${profilePrefix}${existingUserId}`);
    }

    // 这个 userId 之前绑定过别的第三方账号也要一并清掉，否则旧账号仍能找回这个身份
    // （换绑后旧账号继续拥有恢复权限，等于换绑形同虚设）
    const previousRaw = await client.get(profileKey(userId, rid));
    let previousProfile = null;
    if (previousRaw) {
      try { previousProfile = JSON.parse(previousRaw); } catch { previousProfile = null; }
    }
    if (previousProfile?.[idField] && previousProfile[idField] !== providerId) {
      await client.del(bindKey(previousProfile[idField], rid));
    }

    const record = {
      [idField]: providerId,
      username: profile?.username || '',
      avatarUrl: profile?.avatarUrl || '',
      boundAt: Date.now(),
      ...(rid ? { roomId: rid } : {}),
    };
    await client.set(currentBindKey, userId);
    await client.set(profileKey(userId, rid), JSON.stringify(record));
    return record;
  }

  async function getUserIdFor(providerId, roomId) {
    const client = configuredRedis || getRedisClient();
    if ((!configuredRedis && !isRedisEnabled()) || !client) return null;
    const id = String(providerId || '').trim();
    if (!id) return null;
    const rid = normalizeRoomId(roomId);
    const userId = await client.get(bindKey(id, rid));
    if (userId) return userId;
    return rid ? client.get(bindKey(id, null)) : null;
  }

  async function unbindForUser(userId, roomId) {
    const client = configuredRedis || getRedisClient();
    if ((!configuredRedis && !isRedisEnabled()) || !client) return false;
    const rid = normalizeRoomId(roomId);
    const profile = await getProfileForUser(userId, rid);
    if (profile?.[idField]) {
      await client.del(bindKey(profile[idField], rid));
      if (!profile.roomId) await client.del(bindKey(profile[idField], null));
    }
    await client.del(profileKey(userId, rid));
    if (!profile?.roomId) {
      await client.del(profileKey(userId, null));
    }
    return true;
  }

  async function deleteMatchedKeys(client, pattern) {
    const pending = [];
    for await (const entry of client.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      if (Array.isArray(entry)) {
        for (const item of entry) {
          if (typeof item === 'string' && item) pending.push(item);
        }
      } else if (typeof entry === 'string' && entry) {
        pending.push(entry);
      }
      while (pending.length >= 200) {
        await client.del(pending.splice(0, 200));
      }
    }
    if (pending.length > 0) {
      await client.del(pending);
    }
  }

  async function clearBindingsForRoom(roomId) {
    const client = configuredRedis || getRedisClient();
    if ((!configuredRedis && !isRedisEnabled()) || !client) return false;
    const rid = normalizeRoomId(roomId);
    if (!rid || typeof client.scanIterator !== 'function') return false;
    await deleteMatchedKeys(client, `${bindPrefix}*:${rid}`);
    await deleteMatchedKeys(client, `${profilePrefix}*:${rid}`);
    return true;
  }

  return {
    signState,
    verifyState,
    buildAuthorizeUrl: opts.buildAuthorizeUrl,
    exchangeCode: opts.exchangeCode,
    fetchProfile: opts.fetchProfile,
    bindToUser,
    getUserIdFor,
    getProfileForUser,
    unbindForUser,
    clearBindingsForRoom,
  };
}
