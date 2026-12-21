import { HUMAN_GATE_LUA, HUMAN_COMPLETE_SCRIPT, humanChallengeSnapshot } from './riskHumanChallenge.js';
import { riskChallengeChannel } from './riskChallengeBus.js';
import { getRuntimeConfig } from './runtimeConfig.js';
import { evalRedisScript } from './redisScripts.js';
import { createHash, randomBytes } from 'node:crypto';
import { getRedisClient } from './roomStorage.js';
import { normalizeRiskError } from './riskErrors.js';
import { normalizeMusicResponseEvent, summarizeMusicSamples } from './riskMusicResponse.js';
import { normalizeClientIp, normalizeIpTarget, toIpBucket } from './clientIp.js';

const DAY = 86_400_000;
const CHINA_OFFSET = 8 * 60 * 60 * 1000;
const HISTORY_SEC = 90 * 86_400;
const DEFAULT_POLICY = Object.freeze({
  minuteLimit: 600,
  dayLimit: 50_000,
  musicMinuteLimit: 120,
  musicDayLimit: 10_000,
  ipMinuteLimit: 3_000,
  ipUrlMinuteLimit: 120,
  urlMinuteLimit: 30,
  urlBurstLimit: 8,
});
const STATUSES = new Set(['normal', 'watch', 'blocked']);
const ACCOUNT_PATTERN = /^acct_[a-zA-Z0-9_-]{16,64}$/u;
const NON_CLIENT_ERROR_CATEGORIES = new Set(['upstream', 'configuration', 'unavailable', 'server']);
const NON_CLIENT_ERROR_CODES = new Set(['MUSIC_URL_UNAVAILABLE', 'COVER_UNAVAILABLE']);
const MEDIA_CONTINUATION_ACCOUNT_LIMIT = 180;
const MEDIA_CONTINUATION_IP_LIMIT = 900;
const MAX_TEMP_BLOCK_MINUTES = 43_200;

function isClientAttributableError(error) {
  return Boolean(error && !NON_CLIENT_ERROR_CATEGORIES.has(error.category) && !NON_CLIENT_ERROR_CODES.has(error.code));
}

function isAutomationUserAgent(userAgent) {
  const normalized = String(userAgent || '').slice(0, 320);
  if (!normalized) return false;
  if (/curl|wget|python-requests|python-urllib|aiohttp|httpx|go-http-client|scrapy|headless|selenium|playwright|puppeteer|node-fetch|undici|axios/iu.test(normalized)) {
    return true;
  }
  return !/openmusic/iu.test(normalized) && /okhttp|dart\//iu.test(normalized);
}

export class RiskControlError extends Error {
  constructor(code, message, status = 503) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function accountId(value) {
  if (!ACCOUNT_PATTERN.test(String(value || ''))) throw new RiskControlError('RISK_ACCOUNT_INVALID', '账户标识无效', 400);
  return String(value);
}

function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function parseJsonRecords(entries) {
  const parsed = [];
  for (const raw of entries) {
    const item = safeJsonParse(raw, null);
    if (item && typeof item === 'object' && !Array.isArray(item)) parsed.push(item);
  }
  return parsed;
}

function cleanIp(value) {
  return normalizeClientIp(value) || 'unknown';
}

function cleanIpBucket(value) {
  return toIpBucket(value) || 'unknown';
}

export function latestRiskIp(entries) {
  return entries
    .filter(entry => entry && typeof entry.ip === 'string' && Boolean(normalizeClientIp(entry.ip)))
    .sort((left, right) => Number(right.lastSeenAt || 0) - Number(left.lastSeenAt || 0))[0]?.ip || '';
}

export function validateRiskPolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RiskControlError('RISK_POLICY_INVALID', '风控额度无效', 400);
  for (const [name, value] of Object.entries(input)) {
    if (!Object.hasOwn(DEFAULT_POLICY, name) || !Number.isSafeInteger(value) || value < 1 || value > 10_000_000) {
      throw new RiskControlError('RISK_POLICY_INVALID', '额度必须为 1 至 10000000 的整数，且不能包含未知字段', 400);
    }
  }
  return { ...DEFAULT_POLICY, ...input };
}

export const riskDate = timestamp => new Date(timestamp + CHINA_OFFSET).toISOString().slice(0, 10);
export const riskDayRemaining = timestamp => Math.ceil((DAY - (timestamp + CHINA_OFFSET) % DAY) / 1000);

const MUSIC_OPERATIONS = ['url', 'search', 'lrc', 'song', 'playlist', 'search_playlist', 'fm', 'source', 'media'];

const RULES = [
  { id: 'denied', label: '当日多次触发额度或封禁', threshold: 20, points: 20, highThreshold: 120, highPoints: 40 },
  { id: 'ipCount', label: '近 24 小时使用多个访问 IP', threshold: 8, points: 15, highThreshold: 15, highPoints: 25 },
  { id: 'minutePeak', label: '当日请求存在突发高峰', threshold: 600, points: 30 },
  { id: 'sharedAccounts', label: '同 IP 关联账户，仅供共享网络复核', threshold: 5, points: 0 },
  { id: 'musicIpChanges', label: '近 10 分钟歌曲请求使用至少 4 个 IP 且频繁切换', threshold: 10, points: 20, highThreshold: 20, highPoints: 30 },
  { id: 'authFailures', label: '当日账户凭据多次验证失败，可能正在被攻击', threshold: 10, points: 15, highThreshold: 50, highPoints: 25 },
  { id: 'clientCount', label: '近 24 小时登录客户端特征较多，可被伪造需复核', threshold: 5, points: 10 },
  { id: 'roomHopping', label: '当日高频进入多个不同房间', threshold: 1, points: 15 },
  { id: 'highErrorRate', label: '当日客户端异常错误较多且比例达到 30%', threshold: 1, points: 15 },
  { id: 'operationConcentration', label: '当日音乐操作至少 200 次且单一操作占比达到 90%', threshold: 90, points: 15 },
  { id: 'musicWithoutContext', label: '当日音乐请求至少 500 次、实时操作占比不超过 0.5% 且无成功入房', threshold: 1, points: 20 },
  { id: 'musicMinutePeak', label: '当日音乐请求分钟峰值达到 100', threshold: 100, points: 15 },
  { id: 'urlMinuteBurst', label: '同一账户同 IP 在 60 秒内成功取链至少 11 首不同歌曲，16 首加重', threshold: 11, points: 10, highThreshold: 16, highPoints: 20 },
  { id: 'untrustedForwarded', label: '非可信代理来源携带转发头，已忽略，需检查代理配置', threshold: 20, points: 0 },
  { id: 'toolClientBurst', label: '工具类客户端声明伴随大量音乐请求且无成功入房', threshold: 1, points: 10 },
  { id: 'urlHarvesting', label: '成功取链至少 500 次且缺少房间及实时上下文，不含替代曲', threshold: 1, points: 10 },
  { id: 'emptyResponseRate', label: '已记录响应至少 100 次且空结果达到 80%，需先排除上游故障', threshold: 80, points: 0 },
  { id: 'musicOnlyBurst', label: '当日请求达到 1000 且音乐请求占比超过 90%', threshold: 1, points: 10 },
  { id: 'sessionSharing', label: '单会话 10 分钟内跨多个 IP 高频切换，疑似凭据共享或代理池', threshold: 1, points: 20 },
];
const RULES_LUA = `local RISK_RULES = {${RULES.map(rule => `{id='${rule.id}',threshold=${rule.threshold},points=${rule.points}${rule.highThreshold ? `,highThreshold=${rule.highThreshold},highPoints=${rule.highPoints}` : ''}}`).join(',')}}`;
const POLICY_CACHE_TTL_MS = 3_000;
const MAX_ENSURED_DAILY_KEYS = 10_000;

export function evaluateRisk(input = {}) {
  const operationCounts = MUSIC_OPERATIONS.map(key => Math.max(0, Number(input.operations?.[key]) || 0));
  const operationTotal = operationCounts.reduce((sum, value) => sum + value, 0);
  const concentration = operationTotal >= 200 && input.musicRequests >= 200 ? Math.floor(Math.max(...operationCounts) / operationTotal * 100) : 0;
  const hasRoomContext = (Number(input.roomJoins) || 0) > 0 || (Number(input.roomContext) || 0) > 0;
  const effectiveErrors = input.clientErrors !== undefined ? Math.max(0, Number(input.clientErrors) || 0) : Math.max(0, Number(input.errors) || 0);
  const signals = { ...input,
    toolClientBurst: !input.dailyEstimated && input.automationClientRequests >= 200 && input.musicRequests >= 200 && !hasRoomContext ? 1 : 0,
    urlHarvesting: !input.dailyEstimated && input.responseUrlOk >= 500 && !hasRoomContext && input.socketRequests >= 0 && input.socketRequests / input.responseUrlOk <= 0.005 ? 1 : 0,
    emptyResponseRate: input.responseTotal >= 100 ? Math.floor((input.responseEmpty || 0) / input.responseTotal * 100) : 0,
    operationConcentration: input.dailyEstimated ? 0 : concentration,
    musicWithoutContext: !input.dailyEstimated && input.musicRequests >= 500 && !hasRoomContext && input.socketRequests >= 0 && input.socketRequests / input.musicRequests <= 0.005 ? 1 : 0,
    musicIpChanges: input.musicIpCount >= 4 ? input.musicIpChanges : 0,
    roomHopping: input.roomCount >= 10 && input.roomJoins >= 30 ? 1 : 0,
    highErrorRate: effectiveErrors >= 50 && (input.requests || 0) >= 100 && effectiveErrors / Math.max(1, input.requests || 0) >= 0.3 ? 1 : 0,
    musicOnlyBurst: input.requests >= 1000 && input.musicRequests / input.requests > 0.9 ? 1 : 0,
    urlMinuteBurst: input.urlIpMinutePeak,
    sessionSharing: (Number(input.sessionShared) || 0) > 0 ? 1 : 0,
  };
  const factors = RULES.map(rule => {
    const value = Math.max(0, Number(signals[rule.id]) || 0);
    const points = rule.highThreshold && value >= rule.highThreshold ? rule.highPoints : value >= rule.threshold ? rule.points : 0;
    const window = rule.id === 'musicIpChanges' ? '近 10 分钟' : rule.id === 'urlMinuteBurst' ? '今日滚动 60 秒峰值' : ['ipCount', 'clientCount'].includes(rule.id) ? '近 24 小时' : rule.id === 'sharedAccounts' ? '近 90 天关联' : '北京时间今日';
    const category = ['ipCount', 'musicIpChanges', 'sharedAccounts', 'untrustedForwarded'].includes(rule.id) ? '网络与代理' : ['authFailures', 'clientCount', 'toolClientBurst', 'sessionSharing'].includes(rule.id) ? '身份与客户端' : ['highErrorRate', 'emptyResponseRate', 'urlHarvesting'].includes(rule.id) ? '响应质量' : '请求行为';
    return { id: rule.id, label: rule.label, value, points, threshold: rule.threshold, maxPoints: rule.highPoints || rule.points, matched: value >= rule.threshold, window, category };
  });
  const score = Math.min(100, factors.reduce((sum, factor) => sum + factor.points, 0));
  return { score, level: score >= 60 ? 'high' : score >= 30 ? 'medium' : 'low', reasons: factors.filter(factor => factor.points).map(factor => factor.label), factors };
}

const SCORE_LUA = `
${RULES_LUA}
local function resolveEffectiveStatus(profile, statusPrefix, mainScores, mainRecent, blockedScores, blockedRecent, id, now)
  local status = redis.call('HGET', profile, 'status') or 'normal'
  if status ~= 'normal' and status ~= 'watch' and status ~= 'blocked' then return nil end
  if status == 'blocked' then
    local blockedUntil = tonumber(redis.call('HGET', profile, 'blockedUntil') or '0')
    if blockedUntil > 0 and now >= blockedUntil then
      status = 'normal'
      redis.call('HSET', profile, 'status', 'normal')
      redis.call('HDEL', profile, 'blockedUntil')
      redis.call('ZREM', statusPrefix .. 'blocked', id)
      redis.call('ZADD', statusPrefix .. 'normal', now, id)
      local prevScore = tonumber(redis.call('HGET', profile, 'score') or '0')
      redis.call('ZREM', blockedScores, id)
      redis.call('ZREM', blockedRecent, id)
      redis.call('ZADD', mainScores, prevScore, id)
      redis.call('ZADD', mainRecent, now, id)
    end
  end
  return status
end
local function scoreRisk(profile, daily, ips, shared, clients, rooms, now, musicIps, musicChanges)
  local fields = {'requests', 'music', 'denied', 'minutePeak', 'authFailures', 'roomJoins', 'errors', 'socketRequests', 'operation_url', 'operation_search', 'operation_lrc', 'operation_song', 'operation_playlist', 'operation_search_playlist', 'operation_fm', 'operation_source', 'operation_media', 'musicMinutePeak', 'untrustedForwarded', 'automationClientRequests', 'response_url_ok', 'response_total', 'response_empty', 'urlIpMinutePeak', 'roomContext', 'clientErrors', 'sessionShared'}
  local raw = redis.call('HMGET', daily, unpack(fields))
  local counts = {}
  for index, field in ipairs(fields) do counts[field] = tonumber(raw[index]) or 0 end
  local function count(field) return counts[field] or 0 end
  local operationTotal = 0
  local operationMax = 0
  for index = 9, 17 do
    local value = count(fields[index])
    operationTotal = operationTotal + value
    operationMax = math.max(operationMax, value)
  end
  local estimated = redis.call('GET', daily .. ':seeded') == 'utc-conservative'
  local ipCount = redis.call('ZCOUNT', ips, now - 86400000, '+inf')
  local unknown = redis.call('ZSCORE', ips, 'unknown')
  if unknown and tonumber(unknown) >= now - 86400000 then ipCount = ipCount - 1 end
  local requests = count('requests')
  local music = count('music')
  local hasRoomContext = count('roomJoins') > 0 or count('roomContext') > 0
  local effectiveErrors = raw[26] ~= false and (tonumber(raw[26]) or 0) or count('errors')
  local values = {denied=count('denied'), ipCount=ipCount, minutePeak=count('minutePeak'), sharedAccounts=shared,
    musicIpChanges=redis.call('ZCOUNT', musicIps, now - 600000, '+inf') >= 4 and redis.call('ZCOUNT', musicChanges, now - 600000, '+inf') or 0,
    authFailures=count('authFailures'), clientCount=redis.call('ZCOUNT', clients, now - 86400000, '+inf'),
    roomHopping=redis.call('ZCARD', rooms) >= 10 and count('roomJoins') >= 30 and 1 or 0,
    highErrorRate=effectiveErrors >= 50 and requests >= 100 and effectiveErrors / math.max(1, requests) >= 0.3 and 1 or 0,
    operationConcentration=not estimated and music >= 200 and operationTotal >= 200 and math.floor(operationMax / operationTotal * 100) or 0,
    musicWithoutContext=not estimated and music >= 500 and not hasRoomContext and count('socketRequests') / music <= 0.005 and 1 or 0,
    musicMinutePeak=count('musicMinutePeak'), urlMinuteBurst=count('urlIpMinutePeak'), untrustedForwarded=count('untrustedForwarded'),
    toolClientBurst=not estimated and count('automationClientRequests') >= 200 and music >= 200 and not hasRoomContext and 1 or 0,
    urlHarvesting=not estimated and count('response_url_ok') >= 500 and not hasRoomContext and count('socketRequests') / count('response_url_ok') <= 0.005 and 1 or 0,
    emptyResponseRate=count('response_total') >= 100 and math.floor(count('response_empty') / count('response_total') * 100) or 0,
    musicOnlyBurst=requests >= 1000 and music / requests > 0.9 and 1 or 0,
    sessionSharing=count('sessionShared') > 0 and 1 or 0}
  local score = 0
  for _, rule in ipairs(RISK_RULES) do
    local value = values[rule.id] or 0
    if rule.highThreshold and value >= rule.highThreshold then score = score + rule.highPoints
    elseif value >= rule.threshold then score = score + rule.points end
  end
  return math.min(100, score)
end
local function trackClient(index, records, hash, agent, now)
  if hash == '' then return end
  redis.call('ZADD', index, now, hash)
  redis.call('HSET', records, hash, agent)
  local old = redis.call('ZRANGEBYSCORE', index, '-inf', now - 7776000000)
  for _, value in ipairs(old) do redis.call('ZREM', index, value); redis.call('HDEL', records, value) end
  local overflow = redis.call('ZRANGE', index, 0, -51)
  for _, value in ipairs(overflow) do redis.call('ZREM', index, value); redis.call('HDEL', records, value) end
  redis.call('EXPIRE', index, 7776000)
  redis.call('EXPIRE', records, 7776000)
end
`;

function clientSignal(agent) {
  const value = String(agent || '').replace(/[\r\n\x00-\x1f]/gu, '').slice(0, 320);
  return value ? [createHash('sha256').update(value).digest('hex'), value] : ['', ''];
}

function safeIdentity(account, fallback = {}) {
  if (account?.deletedAt) return {
    displayName: '已注销账户', email: '', emailVerified: false, hasPassword: false,
    identities: [], identityCount: 0, identityAvailable: false, roomUserId: '',
    deletedAt: account.deletedAt, deletionPending: Boolean(account.deletionPending),
  };
  const email = String(account ? account.email || '' : fallback.email || '');
  const identities = (Array.isArray(account?.identities) ? account.identities : []).filter(entry => ['email', 'github', 'linuxdo', 'wechat'].includes(entry.provider)).map(entry => ({
    provider: entry.provider, username: String(entry.username || '').slice(0, 128), linkedAt: Number(entry.linkedAt || 0),
    subjectHint: entry.provider === 'email' ? '' : entry.subject ? (String(entry.subject).length > 6 ? `${String(entry.subject).slice(0, 2)}***${String(entry.subject).slice(-2)}` : '***') : '',
  }));
  return { displayName: account?.nickname || identities.find(entry => entry.username)?.username || fallback.nickname || email.split('@')[0] || '',
    email, emailVerified: Boolean(account?.emailVerifiedAt), hasPassword: Boolean(account?.password),
    identities, identityCount: identities.length, identityAvailable: Boolean(account), roomUserId: String(account?.roomUserId || '') };
}

export function matchesRiskAccountName(query, account = {}, nicknames = []) {
  const normalized = query.normalize('NFKC').toLowerCase();
  const names = [account.nickname, account.displayName, ...nicknames,
    ...(account.identities || []).map(identity => identity.username)];
  return names.some(value => typeof value === 'string' && value.normalize('NFKC').toLowerCase().includes(normalized));
}

const CONSUME_SCRIPT = `${SCORE_LUA}
${HUMAN_GATE_LUA}
local now = tonumber(ARGV[1])
local id = ARGV[2]
local ip = ARGV[3]
local ipBucket = (ARGV[31] and ARGV[31] ~= '') and ARGV[31] or ip
local kind = ARGV[4]
redis.call('HSETNX', KEYS[1], 'firstSeenAt', ARGV[1])
redis.call('HSETNX', KEYS[1], 'status', 'normal')
redis.call('HSET', KEYS[1], 'lastSeenAt', ARGV[1], 'lastRequestIp', ip, 'lastNetworkIp', ip, 'email', ARGV[5], 'createdAt', ARGV[6])
redis.call('HDEL', KEYS[1], 'scoreResetAt')
redis.call('ZADD', KEYS[2], now, id)
local status = resolveEffectiveStatus(KEYS[1], KEYS[10], KEYS[21], KEYS[22], KEYS[23], KEYS[24], id, now)
if not status then return redis.error_reply('Invalid risk status') end
redis.call('ZADD', KEYS[10] .. status, now, id)
redis.call('HINCRBY', KEYS[1], 'requests', 1)
redis.call('HINCRBY', KEYS[1], kind .. 'Requests', 1)
if kind == 'image' then
  local daily = redis.call('HINCRBY', KEYS[4], 'requests', 1)
  redis.call('HINCRBY', KEYS[4], 'imageRequests', 1)
  redis.call('EXPIRE', KEYS[4], 3024000)
  redis.call('ZADD', KEYS[25], daily, id)
  redis.call('EXPIRE', KEYS[25], 172800)
  local score = tonumber(redis.call('HGET', KEYS[1], 'score') or '0')
  local code = ''
  if status == 'blocked' then
    code = 'ACCOUNT_RISK_BLOCKED'
  elseif ARGV[21] == '1' and redis.call('HGET', KEYS[1], 'humanBypass') ~= '1' and redis.call('HEXISTS', KEYS[1], 'humanPending') == 1 then
    code = 'ACCOUNT_HUMAN_CHECK_REQUIRED'
  end
  local minute = tonumber(redis.call('HGET', KEYS[3], 'requests') or '0')
  local limitedDaily = math.max(0, daily - tonumber(redis.call('HGET', KEYS[4], 'imageRequests') or '0'))
  local musicDay = tonumber(redis.call('HGET', KEYS[4], 'music') or '0')
  return {code, minute, limitedDaily, musicDay, score, 0}
end
local minute = redis.call('HINCRBY', KEYS[3], 'requests', 1)
local daily = redis.call('HINCRBY', KEYS[4], 'requests', 1)
redis.call('ZADD', KEYS[25], daily, id)
redis.call('EXPIRE', KEYS[25], 172800)
local ipMinute = redis.call('INCR', KEYS[5])
redis.call('EXPIRE', KEYS[3], 120)
redis.call('EXPIRE', KEYS[4], 3024000)
redis.call('EXPIRE', KEYS[5], 120)
local musicMinute = tonumber(redis.call('HGET', KEYS[3], 'music') or '0')
local musicDay = tonumber(redis.call('HGET', KEYS[4], 'music') or '0')
if kind == 'music' or ARGV[13] == '1' then
  musicMinute = redis.call('HINCRBY', KEYS[3], 'music', 1)
  musicDay = redis.call('HINCRBY', KEYS[4], 'music', 1)
  if kind ~= 'music' then
    redis.call('HINCRBY', KEYS[1], 'musicRequests', 1)
    redis.call('HINCRBY', KEYS[4], 'musicRequests', 1)
  end
end
redis.call('HINCRBY', KEYS[4], kind .. 'Requests', 1)
redis.call('HINCRBY', KEYS[4], 'operation_' .. ARGV[12], 1)
local peak = tonumber(redis.call('HGET', KEYS[4], 'minutePeak') or '0')
if minute > peak then redis.call('HSET', KEYS[4], 'minutePeak', minute) end
if musicMinute > tonumber(redis.call('HGET', KEYS[4], 'musicMinutePeak') or '0') then redis.call('HSET', KEYS[4], 'musicMinutePeak', musicMinute) end
if ARGV[18] ~= '' then redis.call('HSET', KEYS[1], 'lastNetworkRoute', ARGV[18]) end
if ARGV[19] == '1' then redis.call('HINCRBY', KEYS[4], 'untrustedForwarded', 1) end
if ARGV[20] == '1' then redis.call('HINCRBY', KEYS[4], 'automationClientRequests', 1) end
if ARGV[28] == '1' then redis.call('HSETNX', KEYS[4], 'roomContext', 1) end
if ARGV[30] == '1' then redis.call('HINCRBY', KEYS[4], 'sessionShared', 1) end
local code = ''
local throttleFactor = (status == 'watch' or ARGV[29] == '1') and 0.5 or 1
local effectiveMusicMinuteLimit = math.max(1, math.floor(tonumber(ARGV[9]) * throttleFactor))
local effectiveMusicDayLimit = math.max(1, math.floor(tonumber(ARGV[10]) * throttleFactor))
local effectiveUrlMinuteLimit = math.max(1, math.floor(tonumber(ARGV[25]) * throttleFactor))
local effectiveUrlBurstLimit = math.max(1, math.floor(tonumber(ARGV[26]) * throttleFactor))
-- 账户级取链预算，不按会话或 IP 拆分，使用既有 Hash，不为歌曲或请求新增键
local urlLimited = false
if kind == 'music' and (ARGV[12] == 'url' or ARGV[12] == 'source' or ARGV[12] == 'song') then
  local capacity = effectiveUrlBurstLimit
  local previous = tonumber(redis.call('HGET', KEYS[1], 'urlBudgetAt') or now)
  local tokens = math.min(capacity, tonumber(redis.call('HGET', KEYS[1], 'urlBudgetTokens') or capacity)
    + math.max(0, now - previous) * capacity / 10000)
  local urlMinute = redis.call('HINCRBY', KEYS[3], 'urlRequests', 1)
  local ipUrlMinute = ip == 'unknown' and 0 or redis.call('INCR', KEYS[27])
  if ip ~= 'unknown' then redis.call('EXPIRE', KEYS[27], 120) end
  urlLimited = tokens < 1 or urlMinute > effectiveUrlMinuteLimit or (ip ~= 'unknown' and ipUrlMinute > tonumber(ARGV[14]))
  if not urlLimited then tokens = tokens - 1 end
  redis.call('HSET', KEYS[1], 'urlBudgetAt', math.max(now, previous), 'urlBudgetTokens', tokens)
end
local limitedDaily = daily - tonumber(redis.call('HGET', KEYS[4], 'imageRequests') or '0')
local limited = minute > tonumber(ARGV[7]) or limitedDaily > tonumber(ARGV[8]) or ipMinute > tonumber(ARGV[11])
  or musicMinute > effectiveMusicMinuteLimit or musicDay > effectiveMusicDayLimit or urlLimited
if status == 'blocked' then code = 'ACCOUNT_RISK_BLOCKED'
elseif limited then code = 'ACCOUNT_RATE_LIMITED' end
if code ~= '' then
  redis.call('HINCRBY', KEYS[1], 'denied', 1)
  redis.call('HINCRBY', KEYS[4], 'denied', 1)
  redis.call('HSET', KEYS[1], 'lastDeniedAt', now, 'lastDeniedCode', code)
end
if ip ~= ipBucket then redis.call('ZREM', KEYS[6], ip) end
redis.call('ZADD', KEYS[6], now, ipBucket)
redis.call('ZREMRANGEBYSCORE', KEYS[6], '-inf', now - 86400000)
redis.call('ZREMRANGEBYRANK', KEYS[6], 0, -501)
redis.call('EXPIRE', KEYS[6], 172800)
redis.call('ZADD', KEYS[7], now, id)
redis.call('ZREMRANGEBYSCORE', KEYS[7], '-inf', now - 7776000000)
redis.call('ZREMRANGEBYRANK', KEYS[7], 0, -2001)
redis.call('EXPIRE', KEYS[7], 7776000)
local shared = redis.call('ZCARD', KEYS[7])
trackClient(KEYS[13], KEYS[14], ARGV[15], ARGV[16], now)
if ip == 'unknown' then shared = 0 end
local sequence = redis.call('HGET', KEYS[1], 'requests')
local isMusic = kind == 'music' or ARGV[13] == '1'
if isMusic and ip ~= 'unknown' then
  local previous = redis.call('HMGET', KEYS[1], 'lastMusicBucket', 'lastMusicAt', 'lastMusicChangeAt')
  if previous[1] and previous[1] ~= ipBucket and tonumber(previous[2] or '0') >= now - 600000 and now - tonumber(previous[3] or '0') >= 15000 then
    redis.call('ZADD', KEYS[16], now, ARGV[1] .. ':' .. sequence)
    redis.call('HSET', KEYS[1], 'lastMusicChangeAt', now)
  end
  redis.call('HSET', KEYS[1], 'lastMusicIp', ip, 'lastMusicBucket', ipBucket, 'lastMusicAt', now)
  if ip ~= ipBucket then redis.call('ZREM', KEYS[15], ip) end
  redis.call('ZADD', KEYS[15], now, ipBucket)
end
for _, key in ipairs({KEYS[15], KEYS[16]}) do
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - 600000)
  redis.call('ZREMRANGEBYRANK', key, 0, -501)
  redis.call('EXPIRE', key, 1200)
end
if ip ~= 'unknown' then
  redis.call('ZADD', KEYS[20], now, ip)
  redis.call('ZREMRANGEBYSCORE', KEYS[20], '-inf', now - 7776000000)
  redis.call('ZREMRANGEBYRANK', KEYS[20], 0, -201)
  redis.call('EXPIRE', KEYS[20], 7776000)
end
local rawGroup = redis.call('HGET', KEYS[18], ip)
local group = rawGroup and cjson.decode(rawGroup) or {ip=ip, total=0, music=0, socket=0, image=0, api=0, firstSeenAt=now}
group.total = group.total + 1
group[kind] = (group[kind] or 0) + 1
if isMusic and kind ~= 'music' then group.music = group.music + 1 end
group.lastSeenAt = now
redis.call('HSET', KEYS[18], ip, cjson.encode(group))
redis.call('ZADD', KEYS[17], now, ip)
local stale = redis.call('ZRANGEBYSCORE', KEYS[17], '-inf', now - 7776000000)
for _, address in ipairs(stale) do redis.call('ZREM', KEYS[17], address); redis.call('HDEL', KEYS[18], address) end
local overflow = redis.call('ZRANGE', KEYS[17], 0, -201)
for _, address in ipairs(overflow) do redis.call('ZREM', KEYS[17], address); redis.call('HDEL', KEYS[18], address) end
redis.call('EXPIRE', KEYS[17], 7776000)
redis.call('EXPIRE', KEYS[18], 7776000)
if isMusic or kind == 'socket' then
  redis.call('LPUSH', KEYS[19], cjson.encode({id=ARGV[17], at=now, ip=ip, kind=kind, operation=ARGV[12], event=ARGV[27] or ''}))
  redis.call('LTRIM', KEYS[19], 0, 199)
  redis.call('EXPIRE', KEYS[19], 86400)
end
local score = scoreRisk(KEYS[1], KEYS[4], KEYS[6], shared, KEYS[13], KEYS[12], now, KEYS[15], KEYS[16])
local challengeScoreThreshold = status == 'watch' and 45 or 60
local urlBurstHuman = kind == 'music' and (ARGV[12] == 'url' or ARGV[12] == 'source') and ip ~= 'unknown'
  and redis.call('ZCOUNT', KEYS[26], '(' .. (now - 60000), now) >= 11
local gateOutcome = 0
if ARGV[21] == '1' and ARGV[12] ~= 'refresh' and code ~= 'ACCOUNT_RISK_BLOCKED' then
  gateOutcome = humanGate(KEYS[1], now, ARGV[22], ARGV[23], (code == '' and score >= challengeScoreThreshold) or urlBurstHuman, ARGV[24], id)
end
if gateOutcome >= 1 then
  code = 'ACCOUNT_HUMAN_CHECK_REQUIRED'
  if gateOutcome == 2 and status == 'normal' then
    status = 'watch'
    redis.call('ZREM', KEYS[10] .. 'normal', id)
    redis.call('HSET', KEYS[1], 'status', 'watch', 'reason', '当日多次触发异常人机校验，系统自动转为关注观察并收紧取链配额', 'decisionAt', now)
    redis.call('ZADD', KEYS[10] .. 'watch', now, id)
    redis.call('LPUSH', KEYS[29], cjson.encode({at=now, previousStatus='normal', status='watch', reason='当日多次触发异常人机校验，系统自动转为关注观察', auto=true}))
    redis.call('LTRIM', KEYS[29], 0, 99)
    redis.call('EXPIRE', KEYS[29], 7776000)
  end
end
redis.call('HSET', KEYS[1], 'score', score, 'scoreAt', now)
redis.call('ZADD', KEYS[8], score, id)
redis.call('ZADD', KEYS[28], score, id)
redis.call('EXPIRE', KEYS[28], 604800)
if status == 'blocked' then
  redis.call('ZREM', KEYS[21], id); redis.call('ZREM', KEYS[22], id)
  redis.call('ZADD', KEYS[23], score, id); redis.call('ZADD', KEYS[24], now, id)
else
  redis.call('ZADD', KEYS[21], score, id); redis.call('ZADD', KEYS[22], now, id)
  redis.call('ZREM', KEYS[23], id); redis.call('ZREM', KEYS[24], id)
end
if code ~= '' and redis.call('SET', KEYS[9], '1', 'EX', 60, 'NX') then
  while redis.call('LLEN', KEYS[11]) > 0 do
    local oldest = cjson.decode(redis.call('LINDEX', KEYS[11], -1))
    if tonumber(oldest.at) >= now - 7776000000 then break end
    redis.call('RPOP', KEYS[11])
  end
  redis.call('LPUSH', KEYS[11], cjson.encode({at=now, accountId=id, ip=ip, kind=kind, code=code}))
  redis.call('LTRIM', KEYS[11], 0, 1999)
  redis.call('EXPIRE', KEYS[11], 7776000)
end
return {code, minute, limitedDaily, musicDay, score, limited and 1 or 0}
`;

const MEDIA_CONTINUATION_SCRIPT = `${SCORE_LUA}
local now = tonumber(ARGV[1])
local id = ARGV[2]
local ip = ARGV[3]
local status = resolveEffectiveStatus(KEYS[1], KEYS[4], KEYS[5], KEYS[6], KEYS[7], KEYS[8], id, now)
if not status then return redis.error_reply('Invalid risk status') end
if status == 'blocked' then return {'ACCOUNT_RISK_BLOCKED', 0} end
if ARGV[4] == '1' and redis.call('HGET', KEYS[1], 'humanBypass') ~= '1' and redis.call('HEXISTS', KEYS[1], 'humanPending') == 1 then
  return {'ACCOUNT_HUMAN_CHECK_REQUIRED', 0}
end
local accountLimit = status == 'watch' and math.max(1, math.floor(tonumber(ARGV[5]) * 0.5)) or tonumber(ARGV[5])
local accountCount = redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[2], 120)
local ipCount = ip == 'unknown' and 0 or redis.call('INCR', KEYS[3])
if ip ~= 'unknown' then redis.call('EXPIRE', KEYS[3], 120) end
if accountCount > accountLimit or (ip ~= 'unknown' and ipCount > tonumber(ARGV[6])) then
  return {'ACCOUNT_RATE_LIMITED', 1}
end
return {'', 0}
`;

const LOGIN_SCRIPT = `${SCORE_LUA}
local ipBucket = (ARGV[11] and ARGV[11] ~= '') and ARGV[11] or ARGV[3]
redis.call('HSETNX', KEYS[1], 'firstSeenAt', ARGV[1])
redis.call('HSETNX', KEYS[1], 'status', 'normal')
redis.call('HSET', KEYS[1], 'lastSeenAt', ARGV[1], 'lastLoginAt', ARGV[1], 'lastLoginIp', ARGV[3], 'lastNetworkIp', ARGV[3], 'email', ARGV[4], 'createdAt', ARGV[5])
redis.call('HDEL', KEYS[1], 'scoreResetAt')
if ARGV[6] == '1' then redis.call('HSETNX', KEYS[1], 'registrationIp', ARGV[3]) end
redis.call('HINCRBY', KEYS[1], 'loginCount', 1)
if ARGV[10] == '1' then redis.call('HSET', KEYS[1], 'lastHumanVerifiedAt', ARGV[1]) end
redis.call('ZADD', KEYS[2], ARGV[1], ARGV[2])
local status = resolveEffectiveStatus(KEYS[1], KEYS[8], KEYS[11], KEYS[12], KEYS[13], KEYS[14], ARGV[2], tonumber(ARGV[1]))
if not status then return redis.error_reply('Invalid risk status') end
redis.call('ZADD', KEYS[8] .. status, ARGV[1], ARGV[2])
local score = tonumber(redis.call('HGET', KEYS[1], 'score') or '0')
if status == 'blocked' then
  redis.call('ZREM', KEYS[11], ARGV[2]); redis.call('ZREM', KEYS[12], ARGV[2]); redis.call('ZADD', KEYS[13], score, ARGV[2]); redis.call('ZADD', KEYS[14], ARGV[1], ARGV[2])
else
  redis.call('ZADD', KEYS[11], score, ARGV[2]); redis.call('ZADD', KEYS[12], ARGV[1], ARGV[2]); redis.call('ZREM', KEYS[13], ARGV[2]); redis.call('ZREM', KEYS[14], ARGV[2])
end
redis.call('ZADD', KEYS[3], ARGV[1], ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', tonumber(ARGV[1]) - 7776000000)
redis.call('ZREMRANGEBYRANK', KEYS[3], 0, -101)
redis.call('EXPIRE', KEYS[3], 7776000)
if ARGV[3] ~= ipBucket then redis.call('ZREM', KEYS[4], ARGV[3]) end
redis.call('ZADD', KEYS[4], ARGV[1], ipBucket)
redis.call('ZREMRANGEBYSCORE', KEYS[4], '-inf', tonumber(ARGV[1]) - 86400000)
redis.call('ZREMRANGEBYRANK', KEYS[4], 0, -501)
redis.call('EXPIRE', KEYS[4], 172800)
redis.call('ZADD', KEYS[5], ARGV[1], ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[5], '-inf', tonumber(ARGV[1]) - 7776000000)
redis.call('ZREMRANGEBYRANK', KEYS[5], 0, -2001)
redis.call('EXPIRE', KEYS[5], 7776000)
redis.call('LPUSH', KEYS[6], ARGV[7])
redis.call('LTRIM', KEYS[6], 0, 99)
while redis.call('LLEN', KEYS[6]) > 0 do
  local oldest = cjson.decode(redis.call('LINDEX', KEYS[6], -1))
  if tonumber(oldest.at) >= tonumber(ARGV[1]) - 7776000000 then break end
  redis.call('RPOP', KEYS[6])
end
redis.call('EXPIRE', KEYS[6], 7776000)
redis.call('ZADD', KEYS[7], 'NX', 0, ARGV[2])
trackClient(KEYS[9], KEYS[10], ARGV[8], ARGV[9], tonumber(ARGV[1]))
return 1
`;

const MUSIC_RESPONSE_SCRIPT = `
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
      if redis.call('HEXISTS', KEYS[3], ARGV[1]) == 1 then return 0 end
      redis.call('HSET', KEYS[3], ARGV[1], ARGV[2])
      redis.call('LPUSH', KEYS[2], ARGV[1])
      if redis.call('LLEN', KEYS[2]) > 200 then
        local old = redis.call('RPOP', KEYS[2])
        redis.call('HDEL', KEYS[3], old)
      end
      redis.call('EXPIRE', KEYS[2], 86400)
      redis.call('EXPIRE', KEYS[3], 86400)
      redis.call('HINCRBY', KEYS[4], 'response_' .. ARGV[3], 1)
      redis.call('HINCRBY', KEYS[4], 'response_total', 1)
      local isPlaybackLink = ARGV[5] == 'url' or ARGV[5] == 'source'
      if isPlaybackLink and ARGV[3] == 'ok' then redis.call('HINCRBY', KEYS[4], 'response_url_ok', 1) end
      redis.call('HINCRBY', KEYS[4], 'response_duration_ms', ARGV[4])
      redis.call('EXPIRE', KEYS[4], 3024000)
      local at = tonumber(ARGV[6])
      if isPlaybackLink and ARGV[3] == 'ok' and ARGV[7] ~= 'unknown'
        and tonumber(ARGV[8]) >= 200 and tonumber(ARGV[8]) < 300 then
        local eventTime = tonumber(ARGV[9])
        local latest = redis.call('ZREVRANGE', KEYS[5], 0, 0, 'WITHSCORES')
        local windowEnd = math.max(at, tonumber(latest[2]) or at)
        redis.call('ZREMRANGEBYSCORE', KEYS[5], '-inf', windowEnd - 60000)
        if eventTime > windowEnd - 60000 then redis.call('ZADD', KEYS[5], eventTime, ARGV[10]) end
        redis.call('ZREMRANGEBYRANK', KEYS[5], 0, -501)
        redis.call('EXPIRE', KEYS[5], 120)
        local count = redis.call('ZCARD', KEYS[5])
        if count > tonumber(redis.call('HGET', KEYS[6], 'urlIpMinutePeak') or '0') then
          redis.call('HSET', KEYS[6], 'urlIpMinutePeak', count)
          redis.call('EXPIRE', KEYS[6], 3024000)
          redis.call('HSET', KEYS[1], 'lastSeenAt', math.max(at, tonumber(redis.call('HGET', KEYS[1], 'lastSeenAt') or '0')))
          redis.call('HDEL', KEYS[1], 'scoreResetAt')
          return 2
        end
      end
      return 1
    `;

export function createRiskControl({ getStore = getRedisClient, prefix = 'openmusic:risk:v1:', now = () => Date.now() } = {}) {
  let cachedPolicy = null;
  let cachedPolicyAt = 0;
  let cachedCutoverDate = '';
  const ensuredDailyKeys = new Set();
  function store() {
    const client = getStore();
    if (!client) throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风控存储暂不可用，请稍后重试');
    return client;
  }
  async function run(operation) {
    try { return await operation(store()); }
    catch (error) {
      if (error instanceof RiskControlError) throw error;
      throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风控存储暂不可用，请稍后重试');
    }
  }
  const profileKey = (id) => `${prefix}account:${accountId(id)}`;
  const ipHashKey = (value) => `${prefix}ip:${createHash('sha256').update(value).digest('hex')}`;
  const exactIpKey = (ip) => ipHashKey(cleanIp(ip));
  const ipKey = (ip) => ipHashKey(cleanIpBucket(ip));
  const dateKey = riskDate;
  const dailyKey = (id, timestamp) => `${prefix}day-cn:${id}:${dateKey(timestamp)}`;
  const roomDayKey = (id, timestamp) => `${prefix}room-day:${id}:${dateKey(timestamp)}`;

  async function ensureDaily(id, timestamp) {
    const date = dateKey(timestamp);
    if (cachedCutoverDate && cachedCutoverDate !== date) return;
    const cacheKey = `${id}:${date}`;
    if (ensuredDailyKeys.has(cacheKey)) return;
    const start = Math.floor((timestamp + CHINA_OFFSET) / DAY) * DAY - CHINA_OFFSET;
    const legacy = [start, start + DAY - 1].map(value => `${prefix}day:${id}:${new Date(value).toISOString().slice(0, 10)}`);
    const cutover = await run(client => evalRedisScript(client, `
      local cutover = redis.call('GET', KEYS[4])
      if not cutover then cutover = ARGV[1]; redis.call('SET', KEYS[4], cutover) end
      if cutover ~= ARGV[1] then return cutover end
      if redis.call('EXISTS', KEYS[5]) == 1 then return cutover end
      local imported = false
      for index = 2, 3 do
        local fields = redis.call('HGETALL', KEYS[index])
        for field = 1, #fields, 2 do
          local count = tonumber(fields[field + 1])
          if count and count >= 0 and count == math.floor(count) then
            imported = true
            if fields[field] == 'minutePeak' then
              local current = tonumber(redis.call('HGET', KEYS[1], fields[field]) or '0')
              redis.call('HSET', KEYS[1], fields[field], math.max(current, count))
            else redis.call('HINCRBY', KEYS[1], fields[field], count) end
          end
        end
      end
      if imported then
        redis.call('SET', KEYS[5], 'utc-conservative', 'EX', 3024000)
        redis.call('EXPIRE', KEYS[1], 3024000)
      end
      return cutover
    `, { keys: [dailyKey(id, timestamp), ...legacy, `${prefix}china-day-cutover`, `${dailyKey(id, timestamp)}:seeded`], arguments: [date] }));
    if (typeof cutover === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(cutover)) cachedCutoverDate = cutover;
    if (ensuredDailyKeys.size >= MAX_ENSURED_DAILY_KEYS) ensuredDailyKeys.clear();
    ensuredDailyKeys.add(cacheKey);
  }

  async function refreshScore(id) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const timestamp = now();
      const addresses = await run(client => client.hmGet(profileKey(id), ['lastNetworkIp', 'lastRequestIp', 'lastLoginIp']));
      const expected = addresses.find(Boolean) || '';
      const address = cleanIp(expected);
      const bucket = cleanIpBucket(address);
      const result = await run(client => evalRedisScript(client, `${SCORE_LUA}
        if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
        local current = redis.call('HGET', KEYS[1], 'lastNetworkIp') or redis.call('HGET', KEYS[1], 'lastRequestIp') or redis.call('HGET', KEYS[1], 'lastLoginIp') or ''
        if current ~= ARGV[5] then return -1 end
        if tonumber(redis.call('HGET', KEYS[1], 'scoreAt') or '0') > tonumber(ARGV[1]) then return tonumber(redis.call('HGET', KEYS[1], 'score') or '0') end
        local resetAt = tonumber(redis.call('HGET', KEYS[1], 'scoreResetAt') or '0')
        local seen = tonumber(redis.call('HGET', KEYS[1], 'lastSeenAt') or ARGV[1])
        local shared = ARGV[4] == 'unknown' and 0 or redis.call('ZCOUNT', KEYS[4], tonumber(ARGV[1]) - 7776000000, '+inf')
        local score = resetAt >= seen and 0 or scoreRisk(KEYS[1], KEYS[2], KEYS[3], shared, KEYS[5], KEYS[6], tonumber(ARGV[1]), KEYS[8], KEYS[9])
        redis.call('HSET', KEYS[1], 'score', score, 'scoreAt', ARGV[1])
        redis.call('ZADD', KEYS[7], score, ARGV[3])
        redis.call('ZADD', KEYS[14], score, ARGV[3])
        redis.call('EXPIRE', KEYS[14], 604800)
        if redis.call('HGET', KEYS[1], 'status') == 'blocked' then
          redis.call('ZREM', KEYS[10], ARGV[3]); redis.call('ZREM', KEYS[11], ARGV[3]); redis.call('ZADD', KEYS[12], score, ARGV[3]); redis.call('ZADD', KEYS[13], seen, ARGV[3])
        else
          redis.call('ZADD', KEYS[10], score, ARGV[3]); redis.call('ZADD', KEYS[11], seen, ARGV[3]); redis.call('ZREM', KEYS[12], ARGV[3]); redis.call('ZREM', KEYS[13], ARGV[3])
        end
        return score
      `, { keys: [profileKey(id), dailyKey(id, timestamp), `${prefix}recent-ips:${id}`, ipKey(address), `${prefix}clients:${id}`, roomDayKey(id, timestamp), `${prefix}scores`, `${prefix}music-ips:${id}`, `${prefix}music-ip-changes:${id}`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`, `${prefix}day-scores:${dateKey(timestamp)}`], arguments: [String(timestamp), '', id, bucket, expected] }));
      if (result !== -1) {
        if (!Number.isSafeInteger(result) || result < 0 || result > 100) throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风险评分暂不可用，请稍后重试');
        return result;
      }
    }
    throw new RiskControlError('RISK_SCORE_CONFLICT', '账户活动变化较快，请稍后重试');
  }

  async function getPolicy({ fresh = false } = {}) {
    const timestamp = now();
    if (!fresh && cachedPolicy && timestamp - cachedPolicyAt < POLICY_CACHE_TTL_MS && timestamp >= cachedPolicyAt) {
      return { ...cachedPolicy };
    }
    return run(async (client) => {
      const raw = await client.get(`${prefix}policy`);
      const parsed = safeJsonParse(raw, null);
      const policy = parsed ? validateRiskPolicy(parsed) : { ...DEFAULT_POLICY };
      cachedPolicy = { ...policy };
      cachedPolicyAt = timestamp;
      return policy;
    });
  }

  async function setPolicy(input) {
    validateRiskPolicy(input);
    const policy = validateRiskPolicy({ ...await getPolicy({ fresh: true }), ...input });
    await run((client) => client.set(`${prefix}policy`, JSON.stringify(policy)));
    cachedPolicy = { ...policy };
    cachedPolicyAt = now();
    return policy;
  }

  async function expireTemporaryBlock(id, timestamp) {
    await run(client => evalRedisScript(client, `${SCORE_LUA}
      resolveEffectiveStatus(KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5], KEYS[6], ARGV[1], tonumber(ARGV[2]))
      return 1
    `, { keys: [profileKey(id), `${prefix}status:`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`], arguments: [id, String(timestamp)] }));
  }

  async function sessionStatus(id) {
    const [status, rawBlockedUntil] = await run(async (client) => (
      typeof client.hmGet === 'function'
        ? client.hmGet(profileKey(id), ['status', 'blockedUntil'])
        : [await client.hGet(profileKey(id), 'status'), await client.hGet(profileKey(id), 'blockedUntil')]
    ));
    if (status !== null && !STATUSES.has(status)) throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风控存储暂不可用，请稍后重试');
    const blockedUntil = Number(rawBlockedUntil || 0);
    const timestamp = now();
    if (status === 'blocked' && blockedUntil > 0 && timestamp >= blockedUntil) {
      await expireTemporaryBlock(id, timestamp);
      return 'normal';
    }
    return status || 'normal';
  }

  async function assertAllowed(id, { human = false } = {}) {
    const [rawStatus, rawBlockedUntil, pending, bypass] = human
      ? await run(client => client.hmGet(profileKey(id), ['status', 'blockedUntil', 'humanPending', 'humanBypass']))
      : [await sessionStatus(id), null, null, null];
    let status = rawStatus;
    if (status !== null && status !== undefined && !STATUSES.has(status)) throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风控存储暂不可用，请稍后重试');
    const blockedUntil = Number(rawBlockedUntil || 0);
    const timestamp = now();
    if (human && status === 'blocked' && blockedUntil > 0 && timestamp >= blockedUntil) {
      await expireTemporaryBlock(id, timestamp);
      status = 'normal';
    }
    if (status === 'blocked') throw new RiskControlError('ACCOUNT_RISK_BLOCKED', '账户访问已受限，请联系管理员复核', 403);
    const config = getRuntimeConfig();
    if (human && config.riskChallengeEnabled && config.turnstileEnabled && pending && bypass !== '1') {
      throw new RiskControlError('ACCOUNT_HUMAN_CHECK_REQUIRED', '访问行为异常，请先完成人机验证', 403);
    }
  }

  async function recordLogin(account, { ip, method = 'session', registration = false, userAgent = '', humanVerifiedAt = 0 } = {}) {
    const id = accountId(account?.id);
    const timestamp = now();
    const address = cleanIp(ip);
    const bucket = cleanIpBucket(address);
    await ensureDaily(id, timestamp);
    const result = await run((client) => evalRedisScript(client, LOGIN_SCRIPT, {
      keys: [profileKey(id), `${prefix}accounts`, `${prefix}ips:${id}`, `${prefix}recent-ips:${id}`, ipKey(address), `${prefix}logins:${id}`, `${prefix}scores`, `${prefix}status:`, `${prefix}clients:${id}`, `${prefix}client-info:${id}`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`],
      arguments: [String(timestamp), id, address, String(account.email || ''), String(account.createdAt || 0), registration ? '1' : '0', JSON.stringify({ at: timestamp, ip: address, method, userAgent: clientSignal(userAgent)[1] }), ...clientSignal(userAgent), Number.isSafeInteger(humanVerifiedAt) && humanVerifiedAt > 0 && humanVerifiedAt <= timestamp && humanVerifiedAt >= timestamp - 300000 ? '1' : '0', bucket],
    }));
    if (!result) throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '登录记录暂不可用，请稍后重试');
    await refreshScore(id);
  }

  async function consume(account, { ip, kind = 'api', operation = '', eventName = '', music = false, userAgent = '', network = {}, inRoom = false, legacyUnbound = false, sessionShared = false } = {}) {
    const id = accountId(account?.id);
    const timestamp = now();
    const address = cleanIp(ip);
    const bucket = cleanIpBucket(address);
    const requestId = randomBytes(16).toString('hex');
    const category = ['api', 'music', 'socket', 'image'].includes(kind) ? kind : 'api';
    const action = ['url', 'search', 'pic', 'lrc', 'song', 'playlist', 'search_playlist', 'fm', 'source', 'media', 'qr', 'queue', 'refresh'].includes(operation) ? operation : category;
    const [policy] = await Promise.all([getPolicy(), ensureDaily(id, timestamp)]);
    const bucketHash = createHash('sha256').update(bucket).digest('hex');
    const bucketIpKey = `${prefix}ip:${bucketHash}`;
    const today = dateKey(timestamp);
    const minuteBucket = Math.floor(timestamp / 60_000);
    const runtimeConfig = getRuntimeConfig();
    const options = {
      keys: [profileKey(id), `${prefix}accounts`, `${prefix}minute:${id}:${minuteBucket}`, `${prefix}day-cn:${id}:${today}`, `${bucketIpKey}:minute:${minuteBucket}`, `${prefix}recent-ips:${id}`, bucketIpKey, `${prefix}scores`, `${prefix}alert:${id}`, `${prefix}status:`, `${prefix}events`, `${prefix}room-day:${id}:${today}`, `${prefix}clients:${id}`, `${prefix}client-info:${id}`, `${prefix}music-ips:${id}`, `${prefix}music-ip-changes:${id}`, `${prefix}request-ips:${id}`, `${prefix}request-ip-counts:${id}`, `${prefix}request-events:${id}`, `${prefix}ips:${id}`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`, `${prefix}today-requests:${today}`, `${prefix}url-window:${id}:${bucketHash}`, `${bucketIpKey}:url-minute:${minuteBucket}`, `${prefix}day-scores:${today}`, `${prefix}decisions:${id}`],
      arguments: [String(timestamp), id, address, category, String(account.email || ''), String(account.createdAt || 0), ...[policy.minuteLimit, policy.dayLimit, policy.musicMinuteLimit, policy.musicDayLimit, policy.ipMinuteLimit].map(String), action, music ? '1' : '0', String(policy.ipUrlMinuteLimit), ...clientSignal(userAgent), requestId, ['direct', 'trusted_proxy'].includes(network.route) ? network.route : '', network.untrustedForwarded === true ? '1' : '0', isAutomationUserAgent(userAgent) ? '1' : '0', runtimeConfig.riskChallengeEnabled && runtimeConfig.turnstileEnabled ? '1' : '0', today, randomBytes(24).toString('hex'), String(eventName || '').replace(/[\r\n\x00-\x1f\x7f]/gu, '').slice(0, 96)],
    };
    const result = await run(client => evalRedisScript(client, CONSUME_SCRIPT, {
      ...options, arguments: [...options.arguments.slice(0, -1), riskChallengeChannel(client, prefix), String(policy.urlMinuteLimit), String(policy.urlBurstLimit), options.arguments.at(-1), inRoom ? '1' : '0', legacyUnbound ? '1' : '0', sessionShared ? '1' : '0', bucket],
    }));
    if (!Array.isArray(result) || result.length !== 6 || !['', 'ACCOUNT_RISK_BLOCKED', 'ACCOUNT_RATE_LIMITED', 'ACCOUNT_HUMAN_CHECK_REQUIRED'].includes(result[0])
      || result.slice(1).some((value) => !Number.isSafeInteger(value) || value < 0)
      || result[4] > 100 || ![0, 1].includes(result[5]) || (result[0] === '' && result[5] !== 0)
      || (result[0] === 'ACCOUNT_RATE_LIMITED' && result[5] !== 1)) {
      throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风控存储暂不可用，请稍后重试');
    }
    const code = String(result[0]);
    const dailyExhausted = Number(result[2]) > policy.dayLimit || Number(result[3]) > policy.musicDayLimit;
    const retryAfter = dailyExhausted ? riskDayRemaining(timestamp) : 60 - Math.floor(timestamp / 1000) % 60;
    return { allowed: !code, code, requestId, at: timestamp, status: ['ACCOUNT_RISK_BLOCKED', 'ACCOUNT_HUMAN_CHECK_REQUIRED'].includes(code) ? 403 : 429, limited: code !== 'ACCOUNT_HUMAN_CHECK_REQUIRED' && Number(result[5]) === 1, retryAfter, minute: Number(result[1]), daily: Number(result[2]), musicDaily: Number(result[3]), score: Number(result[4]) };
  }

  async function consumeMediaContinuation(account, { ip } = {}) {
    const id = accountId(account?.id);
    const timestamp = now();
    const address = cleanIp(ip);
    const bucket = cleanIpBucket(address);
    const bucketIpKey = ipHashKey(bucket);
    const minuteBucket = Math.floor(timestamp / 60_000);
    const runtimeConfig = getRuntimeConfig();
    const result = await run(client => evalRedisScript(client, MEDIA_CONTINUATION_SCRIPT, {
      keys: [profileKey(id), `${prefix}media-cont:${id}:${minuteBucket}`, `${bucketIpKey}:media-cont:${minuteBucket}`, `${prefix}status:`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`],
      arguments: [String(timestamp), id, bucket, runtimeConfig.riskChallengeEnabled && runtimeConfig.turnstileEnabled ? '1' : '0', String(MEDIA_CONTINUATION_ACCOUNT_LIMIT), String(MEDIA_CONTINUATION_IP_LIMIT)],
    }));
    if (!Array.isArray(result) || result.length !== 2 || !['', 'ACCOUNT_RISK_BLOCKED', 'ACCOUNT_RATE_LIMITED', 'ACCOUNT_HUMAN_CHECK_REQUIRED'].includes(result[0])) {
      throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', '风控存储暂不可用，请稍后重试');
    }
    const code = String(result[0]);
    const retryAfter = 60 - Math.floor(timestamp / 1000) % 60;
    return {
      allowed: !code,
      code,
      status: ['ACCOUNT_RISK_BLOCKED', 'ACCOUNT_HUMAN_CHECK_REQUIRED'].includes(code) ? 403 : 429,
      limited: Number(result[1]) === 1,
      retryAfter,
    };
  }

  async function recordAiCall(id, { taskType = 'text' } = {}) {
    id = accountId(id);
    if (!['text', 'vision'].includes(taskType)) throw new RiskControlError('RISK_AI_EVENT_INVALID', 'AI调用类型无效', 400);
    const timestamp = now();
    await ensureDaily(id, timestamp);
    const result = await run(client => evalRedisScript(client, `
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
      local field = ARGV[2] == 'vision' and 'aiVisionRequests' or 'aiTextRequests'
      for index = 1, 2 do
        redis.call('HINCRBY', KEYS[index], 'aiRequests', 1)
        redis.call('HINCRBY', KEYS[index], field, 1)
        local previous = tonumber(redis.call('HGET', KEYS[index], 'lastAiRequestAt') or '0')
        redis.call('HSET', KEYS[index], 'lastAiRequestAt', math.max(previous, tonumber(ARGV[1])))
      end
      redis.call('EXPIRE', KEYS[2], 3024000)
      return 1
    `, { keys: [profileKey(id), dailyKey(id, timestamp)], arguments: [String(timestamp), taskType] }));
    if (result !== 1) throw new RiskControlError('RISK_STORAGE_UNAVAILABLE', 'AI调用记录暂不可用，请稍后重试');
  }

  async function humanChallengeStatus(id) {
    const profile = await run(client => client.hGetAll(profileKey(id)));
    return humanChallengeSnapshot(profile, dateKey(now()));
  }

  async function completeHumanChallenge(id, challengeId) {
    if (typeof challengeId !== 'string' || !/^[a-f0-9]{48}$/u.test(challengeId)) throw new RiskControlError('HUMAN_CHECK_FAILED', '验证轮次无效，请重新加载', 403);
    const timestamp = now();
    const result = await run(client => evalRedisScript(client, HUMAN_COMPLETE_SCRIPT, {
      keys: [profileKey(id)], arguments: [String(timestamp), dateKey(timestamp), challengeId, String(getRuntimeConfig().riskChallengeCooldownMinutes * 60000)],
    }));
    if (Number(result) !== 1) throw new RiskControlError('HUMAN_CHECK_FAILED', '验证轮次已变化或账户已受限，请重新加载', 403);
    return humanChallengeStatus(id);
  }

  async function forceHumanChallenge(id, input) {
    if (typeof input?.reason !== 'string' || !input.reason.trim() || input.reason.length > 200) throw new RiskControlError('RISK_DECISION_INVALID', '请填写 200 字内的发送原因', 400);
    const config = getRuntimeConfig();
    if (!config.riskChallengeEnabled || !config.turnstileEnabled) throw new RiskControlError('HUMAN_CHECK_DISABLED', '请先在管理后台启用异常访问人机验证和 Turnstile', 409);
    const timestamp = now();
    const result = await run(client => evalRedisScript(client, `${HUMAN_GATE_LUA}
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 'missing' end
      if redis.call('HGET', KEYS[1], 'status') == 'blocked' then return 'blocked' end
      if redis.call('HGET', KEYS[1], 'humanBypass') == '1' then return 'bypass' end
      if redis.call('HEXISTS', KEYS[1], 'humanPending') == 1 then return 'pending' end
      humanGate(KEYS[1], ARGV[1], ARGV[2], ARGV[3], true, ARGV[4], ARGV[5], true)
      return 'created'
    `, { keys: [profileKey(id)], arguments: [String(timestamp), dateKey(timestamp), randomBytes(24).toString('hex'), riskChallengeChannel(client, prefix), accountId(id)] }));
    if (result === 'missing') throw new RiskControlError('RISK_ACCOUNT_NOT_FOUND', '尚无账户风控记录', 404);
    if (result === 'blocked') throw new RiskControlError('ACCOUNT_RISK_BLOCKED', '账户已封禁，无法发送验证', 409);
    if (result === 'bypass') throw new RiskControlError('HUMAN_CHECK_BYPASSED', '请先撤销该账户的长期放行', 409);
    return { ...await humanChallengeStatus(id), created: result === 'created' };
  }

  async function setHumanChallengeBypass(id, input) {
    if (typeof input?.bypass !== 'boolean' || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 200) throw new RiskControlError('RISK_DECISION_INVALID', '请填写放行状态及 200 字内的原因', 400);
    const result = await run(client => evalRedisScript(client, `
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
      local previous = redis.call('HGET', KEYS[1], 'humanBypass')
      redis.call('HSET', KEYS[1], 'humanBypass', ARGV[1], 'humanBypassReason', ARGV[2])
      if previous == '1' and ARGV[1] == '0' and redis.call('HEXISTS', KEYS[1], 'humanPending') == 1 then
        redis.call('PUBLISH', ARGV[3], ARGV[4])
      end
      return 1
    `, { keys: [profileKey(id)], arguments: [input.bypass ? '1' : '0', input.reason.trim(), riskChallengeChannel(client, prefix), accountId(id)] }));
    if (Number(result) !== 1) throw new RiskControlError('RISK_ACCOUNT_NOT_FOUND', '尚无账户风控记录', 404);
    return humanChallengeStatus(id);
  }

  async function recordMusicResponse(id, input) {
    accountId(id);
    const event = normalizeMusicResponseEvent(input);
    const timestamp = now();
    if (!event || event.at < timestamp - DAY || event.at > timestamp) throw new RiskControlError('RISK_RESPONSE_INVALID', '歌曲响应摘要无效', 400);
    event.ip = cleanIp(input.ip);
    const bucket = cleanIpBucket(event.ip);
    const returnedSong = event.songs?.[0];
    const targetSongId = returnedSong?.id || event.requestedSongId;
    const targetSource = returnedSong?.source || event.source;
    const songMember = targetSongId ? `${targetSource || event.operation}:${targetSongId}` : event.requestId;
    // 每个响应只执行一次固定规模脚本，去重和淘汰在同一原子操作完成
    const recorded = await run(client => evalRedisScript(client, MUSIC_RESPONSE_SCRIPT, { keys: [profileKey(id), `${prefix}music-response-order:${id}`, `${prefix}music-responses:${id}`, dailyKey(id, event.at), `${prefix}url-window:${id}:${createHash('sha256').update(bucket).digest('hex')}`, dailyKey(id, timestamp)],
      arguments: [event.requestId, JSON.stringify(event), event.outcome, String(event.durationMs), event.operation, String(timestamp), bucket, String(event.status), String(event.at), songMember] }));
    if (recorded === 2) await refreshScore(id);
  }

  async function recordOutcome(id, status, requestAt = now(), context = {}) {
    const error = normalizeRiskError(status, context);
    if (!error) return;
    if (!Number.isSafeInteger(requestAt) || requestAt < 0 || requestAt > now()) throw new RiskControlError('RISK_TIME_INVALID', '请求时间无效', 400);
    const timestamp = requestAt;
    const groupId = createHash('sha256').update(JSON.stringify(error)).digest('hex').slice(0, 24);
    const event = { ...error, at: timestamp, groupId };
    const clientAttributable = isClientAttributableError(error);
    await ensureDaily(accountId(id), timestamp);
    const recorded = await run(client => evalRedisScript(client, `
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
      redis.call('HINCRBY', KEYS[1], 'errors', 1)
      redis.call('HINCRBY', KEYS[2], 'errors', 1)
      redis.call('HSETNX', KEYS[2], 'clientErrors', 0)
      if ARGV[2] == '1' then redis.call('HINCRBY', KEYS[2], 'clientErrors', 1) end
      redis.call('EXPIRE', KEYS[2], 3024000)
      local event = cjson.decode(ARGV[1])
      local groupId = event.groupId
      if redis.call('HEXISTS', KEYS[3], groupId) == 0 and redis.call('HLEN', KEYS[3]) >= 100 then groupId = 'overflow' end
      local raw = redis.call('HGET', KEYS[3], groupId)
      local group = raw and cjson.decode(raw) or cjson.decode(ARGV[1])
      if groupId == 'overflow' and not raw then
        group = {code='OTHER_ERRORS', category='other', label='其他错误（分类已达上限）', status=0, operation='api', method='OTHER', source=''}
      end
      group.groupId = groupId
      group.count = (group.count or 0) + 1
      group.firstSeenAt = math.min(group.firstSeenAt or event.at, event.at)
      group.lastSeenAt = math.max(group.lastSeenAt or event.at, event.at)
      redis.call('HSET', KEYS[3], groupId, cjson.encode(group))
      redis.call('HINCRBY', KEYS[2], 'error_group_' .. groupId, 1)
      redis.call('HINCRBY', KEYS[4], 'trackedTotal', 1)
      local since = tonumber(redis.call('HGET', KEYS[4], 'sinceAt') or event.at)
      redis.call('HSET', KEYS[4], 'sinceAt', math.min(since, event.at))
      redis.call('LPUSH', KEYS[5], ARGV[1])
      redis.call('LTRIM', KEYS[5], 0, 99)
      redis.call('EXPIRE', KEYS[5], 7776000)
      redis.call('EXPIRE', KEYS[3], 7776000)
      redis.call('EXPIRE', KEYS[4], 7776000)
      return 1
    `, { keys: [profileKey(id), dailyKey(id, timestamp), `${prefix}error-groups:${id}`, `${prefix}error-meta:${id}`, `${prefix}error-events:${id}`], arguments: [JSON.stringify(event), clientAttributable ? '1' : '0'] }));
    if (recorded !== 1) return;
    await refreshScore(id);
  }

  async function recordRoomVisit(id, { roomId, roomName = '', nickname = '', ip, readOnly = false } = {}) {
    accountId(id);
    const normalized = String(roomId || '').trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,64}$/u.test(normalized)) throw new RiskControlError('RISK_ROOM_INVALID', '房间标识无效', 400);
    const timestamp = now();
    await ensureDaily(id, timestamp);
    const recorded = await run(client => evalRedisScript(client, `
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
      local previous = redis.call('HGET', KEYS[3], ARGV[1])
      local room = previous and cjson.decode(previous) or {firstSeenAt=tonumber(ARGV[2]), joins=0, lastCountedAt=0}
      if tonumber(ARGV[2]) - tonumber(room.lastCountedAt or 0) >= 60000 then
        room.joins = room.joins + 1; room.lastCountedAt = tonumber(ARGV[2])
        redis.call('HINCRBY', KEYS[1], 'roomJoins', 1)
        redis.call('HINCRBY', KEYS[5], 'roomJoins', 1)
      end
      room.roomId = ARGV[1]; room.roomName = ARGV[3]; room.nickname = ARGV[4]
      room.lastSeenAt = tonumber(ARGV[2]); room.ip = ARGV[5]; room.readOnly = ARGV[6] == '1'
      redis.call('HSET', KEYS[3], ARGV[1], cjson.encode(room))
      redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
      local old = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', tonumber(ARGV[2]) - 7776000000)
      for _, value in ipairs(old) do redis.call('ZREM', KEYS[2], value); redis.call('HDEL', KEYS[3], value) end
      local overflow = redis.call('ZRANGE', KEYS[2], 0, -201)
      for _, value in ipairs(overflow) do redis.call('ZREM', KEYS[2], value); redis.call('HDEL', KEYS[3], value) end
      redis.call('EXPIRE', KEYS[2], 7776000); redis.call('EXPIRE', KEYS[3], 7776000)
      redis.call('ZADD', KEYS[4], ARGV[2], ARGV[1]); redis.call('EXPIRE', KEYS[4], 172800)
      redis.call('EXPIRE', KEYS[5], 3024000)
      redis.call('HSET', KEYS[1], 'nickname', ARGV[4], 'lastRoomId', ARGV[1], 'lastRoomAt', ARGV[2])
      return 1
    `, { keys: [profileKey(id), `${prefix}rooms:${id}`, `${prefix}room-info:${id}`, roomDayKey(id, timestamp), dailyKey(id, timestamp)], arguments: [normalized, String(timestamp), String(roomName).slice(0, 80), String(nickname).slice(0, 64), cleanIp(ip), readOnly ? '1' : '0'] }));
    if (recorded === 1) await refreshScore(id);
  }

  async function recordNickname(id, nickname) {
    accountId(id);
    const value = String(nickname || '').trim().slice(0, 64);
    if (!value) return;
    await run(client => evalRedisScript(client, `
      if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
      redis.call('HSET', KEYS[1], 'nickname', ARGV[1])
      redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1])
      redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', tonumber(ARGV[2]) - 7776000000)
      redis.call('ZREMRANGEBYRANK', KEYS[2], 0, -21)
      redis.call('EXPIRE', KEYS[2], 7776000)
      return 1
    `, { keys: [profileKey(id), `${prefix}nicknames:${id}`], arguments: [value, String(now())] }));
  }

  async function recordAuthFailure({ ip, code = 'AUTH_INVALID', email = '' }) {
    const event = { at: now(), ip: cleanIp(ip), code: String(code).slice(0, 64), accountHash: email ? createHash('sha256').update(String(email).toLowerCase()).digest('hex').slice(0, 16) : '' };
    await run((client) => evalRedisScript(client, `
      while redis.call('LLEN', KEYS[1]) > 0 do
        local oldest = cjson.decode(redis.call('LINDEX', KEYS[1], -1))
        if tonumber(oldest.at) >= tonumber(ARGV[2]) - 7776000000 then break end
        redis.call('RPOP', KEYS[1])
      end
      redis.call('LPUSH', KEYS[1], ARGV[1])
      redis.call('LTRIM', KEYS[1], 0, 1999)
      redis.call('EXPIRE', KEYS[1], 7776000)
      return 1
    `, { keys: [`${prefix}events`], arguments: [JSON.stringify(event), String(now())] }));
    if (code === 'AUTH_INVALID' && typeof email === 'string' && email.length <= 254) {
      const id = await run(client => client.get(`openmusic:account:email:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`));
      if (id && ACCOUNT_PATTERN.test(id)) {
        await ensureDaily(id, now());
        const recorded = await run(client => evalRedisScript(client, `
          if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return 0 end
          redis.call('HINCRBY', KEYS[1], 'authFailures', 1)
          redis.call('HSET', KEYS[1], 'lastAuthFailureAt', ARGV[1])
          redis.call('HINCRBY', KEYS[2], 'authFailures', 1)
          redis.call('EXPIRE', KEYS[2], 3024000)
          return 1
        `, { keys: [profileKey(id), dailyKey(id, now())], arguments: [String(now())] }));
        if (recorded === 1) {
          await refreshScore(id);
        }
      }
    }
  }

  async function summary(id) {
    return run(async (client) => {
      const profile = await client.hGetAll(profileKey(id));
      if (!profile.firstSeenAt) return null;
      const timestamp = now();
      const latestIp = cleanIp(profile.lastNetworkIp || profile.lastRequestIp || profile.lastLoginIp);
      const hasLatestIp = latestIp !== 'unknown';
      const todayDailyKey = dailyKey(id, timestamp);
      let daily;
      let rawIpCount;
      let sharedAccounts;
      let rawAccount;
      let clientCount;
      let roomCount;
      let roomHistoryCount;
      let estimated;
      let unknownIpAt;
      let musicIpCount;
      let musicIpChanges;
      if (typeof client.multi === 'function') {
        const batch = client.multi()
          .hGetAll(todayDailyKey)
          .zCount(`${prefix}recent-ips:${id}`, timestamp - DAY, '+inf')
          .get(`openmusic:account:${id}`)
          .zCount(`${prefix}clients:${id}`, timestamp - DAY, '+inf')
          .zCard(roomDayKey(id, timestamp))
          .zCount(`${prefix}rooms:${id}`, timestamp - HISTORY_SEC * 1000, '+inf')
          .get(`${todayDailyKey}:seeded`)
          .zScore(`${prefix}recent-ips:${id}`, 'unknown')
          .zCount(`${prefix}music-ips:${id}`, timestamp - 600000, '+inf')
          .zCount(`${prefix}music-ip-changes:${id}`, timestamp - 600000, '+inf');
        if (hasLatestIp) batch.zCount(ipKey(latestIp), timestamp - HISTORY_SEC * 1000, '+inf');
        const results = await batch.exec();
        [daily, rawIpCount, rawAccount, clientCount, roomCount, roomHistoryCount, estimated, unknownIpAt, musicIpCount, musicIpChanges] = results;
        sharedAccounts = hasLatestIp ? results[10] : 0;
      } else {
        [daily, rawIpCount, sharedAccounts, rawAccount, clientCount, roomCount, roomHistoryCount, estimated, unknownIpAt, musicIpCount, musicIpChanges] = await Promise.all([
          client.hGetAll(todayDailyKey),
          client.zCount(`${prefix}recent-ips:${id}`, timestamp - DAY, '+inf'),
          hasLatestIp ? client.zCount(ipKey(latestIp), timestamp - HISTORY_SEC * 1000, '+inf') : 0,
          client.get(`openmusic:account:${id}`),
          client.zCount(`${prefix}clients:${id}`, timestamp - DAY, '+inf'),
          client.zCard(roomDayKey(id, timestamp)),
          client.zCount(`${prefix}rooms:${id}`, timestamp - HISTORY_SEC * 1000, '+inf'),
          client.get(`${todayDailyKey}:seeded`),
          client.zScore(`${prefix}recent-ips:${id}`, 'unknown'),
          client.zCount(`${prefix}music-ips:${id}`, timestamp - 600000, '+inf'),
          client.zCount(`${prefix}music-ip-changes:${id}`, timestamp - 600000, '+inf'),
        ]);
      }
      const ipCount = rawIpCount - (unknownIpAt !== null && unknownIpAt >= timestamp - DAY ? 1 : 0);
      const account = safeJsonParse(rawAccount, null);
      const counts = Object.fromEntries(Object.entries(daily).map(([name, value]) => [name, Number(value)]));
      const evaluated = evaluateRisk({ musicMinutePeak: counts.musicMinutePeak, untrustedForwarded: counts.untrustedForwarded, automationClientRequests: counts.automationClientRequests, responseUrlOk: counts.response_url_ok, responseTotal: counts.response_total, responseEmpty: counts.response_empty, denied: counts.denied, minutePeak: counts.minutePeak, ipCount, sharedAccounts, musicIpCount, musicIpChanges,
        authFailures: counts.authFailures, clientCount, roomCount, errors: counts.errors,
        clientErrors: Object.hasOwn(daily, 'clientErrors') ? counts.clientErrors : undefined,
        roomContext: counts.roomContext || 0,
        sessionShared: counts.sessionShared || 0,
        requests: counts.requests, musicRequests: counts.music, urlIpMinutePeak: counts.urlIpMinutePeak || 0, socketRequests: counts.socketRequests || 0, roomJoins: counts.roomJoins || 0,
        operations: Object.fromEntries(MUSIC_OPERATIONS.map(key => [key, counts[`operation_${key}`] || 0])), dailyEstimated: estimated === 'utc-conservative', accountAge: Number(profile.createdAt) > 0 ? timestamp - Number(profile.createdAt) : -1 });
      if (Number(profile.scoreResetAt || 0) >= Number(profile.lastSeenAt || 0)) {
        evaluated.score = 0;
        evaluated.level = 'low';
        evaluated.reasons = [];
        evaluated.factors = evaluated.factors.map(factor => ({ ...factor, points: 0, matched: false }));
      }
      const rawBlockedUntil = Number(profile.blockedUntil || 0);
      const tempBlockExpired = profile.status === 'blocked' && rawBlockedUntil > 0 && timestamp >= rawBlockedUntil;
      const effectiveStatus = tempBlockExpired ? 'normal' : (profile.status || 'normal');
      const blockedUntil = effectiveStatus === 'blocked' ? rawBlockedUntil : 0;
      if (tempBlockExpired) {
        void expireTemporaryBlock(id, timestamp).catch(() => {});
      }
      const storedScore = Number(profile.score || 0);
      const scoredAt = Number(profile.scoreAt || 0);
      const scoreStaleDay = storedScore > 0 && scoredAt > 0 && dateKey(scoredAt) !== dateKey(timestamp);
      const effectiveSampledScore = scoreStaleDay ? evaluated.score : storedScore;
      if (scoreStaleDay && effectiveSampledScore !== storedScore) {
        void evalRedisScript(client, `
          if tonumber(redis.call('HGET', KEYS[1], 'scoreAt') or '0') ~= tonumber(ARGV[1]) then return 0 end
          local nextScore = tonumber(ARGV[3]) or 0
          redis.call('HSET', KEYS[1], 'score', nextScore)
          redis.call('ZADD', KEYS[2], nextScore, ARGV[2])
          if redis.call('HGET', KEYS[1], 'status') ~= 'blocked' then redis.call('ZADD', KEYS[3], nextScore, ARGV[2]) end
          return 1
        `, { keys: [profileKey(id), `${prefix}scores`, `${prefix}main-scores`], arguments: [String(scoredAt), id, String(effectiveSampledScore)] }).catch(() => {});
      }
      return {
        humanChallenge: humanChallengeSnapshot(profile, dateKey(timestamp)),
        id, email: profile.email || '', status: effectiveStatus, blockedUntil, tags: (() => { const parsed = safeJsonParse(profile.tags || '[]', []); return Array.isArray(parsed) ? parsed : []; })(), note: profile.note || '', reason: profile.reason || '',
        createdAt: Number(profile.createdAt || 0), firstSeenAt: Number(profile.firstSeenAt), lastSeenAt: Number(profile.lastSeenAt),
        registrationIp: profile.registrationIp || '', lastLoginIp: profile.lastLoginIp || '', lastRequestIp: profile.lastRequestIp || '', lastLoginAt: Number(profile.lastLoginAt || 0), loginCount: Number(profile.loginCount || 0),
        requests: Number(profile.requests || 0), musicRequests: Number(profile.musicRequests || 0), socketRequests: Number(profile.socketRequests || 0), denied: Number(profile.denied || 0), errors: Number(profile.errors || 0),
        aiRequests: Number(profile.aiRequests || 0), aiTextRequests: Number(profile.aiTextRequests || 0), aiVisionRequests: Number(profile.aiVisionRequests || 0), lastAiRequestAt: Number(profile.lastAiRequestAt || 0),
        nickname: profile.nickname || '', networkIp: profile.lastNetworkIp || profile.lastRequestIp || profile.lastLoginIp || '', lastRoomId: profile.lastRoomId || '', lastRoomAt: Number(profile.lastRoomAt || 0),
        roomJoins: Number(profile.roomJoins || 0), roomCount, roomHistoryCount, clientCount,
        authFailures: Number(profile.authFailures || 0), lastAuthFailureAt: Number(profile.lastAuthFailureAt || 0),
        lastNetworkRoute: profile.lastNetworkRoute || '', lastHumanVerifiedAt: Number(profile.lastHumanVerifiedAt || 0), sampledScore: effectiveSampledScore, scoredAt,
        ...safeIdentity(account, profile),
        daily: counts, dailyEstimated: estimated === 'utc-conservative', ipCount, sharedAccounts, musicIpCount, musicIpChanges,
        ...evaluated,
      };
    });
  }

  async function ensureStatusIndex() {
    for (let batch = 0; batch < 100; batch++) {
      const ready = await run(client => evalRedisScript(client, `
        if redis.call('EXISTS', KEYS[1]) == 1 then return 1 end
        local cursor = redis.call('GET', KEYS[2]) or '0'
        local scan = redis.call('ZSCAN', KEYS[3], cursor, 'COUNT', 200)
        for index = 1, #scan[2], 2 do
          local id = scan[2][index]
          local profile = ARGV[1] .. id
          if redis.call('HEXISTS', profile, 'firstSeenAt') == 1 then
            local status = redis.call('HGET', profile, 'status') or 'normal'
            if status ~= 'normal' and status ~= 'watch' and status ~= 'blocked' then return redis.error_reply('Invalid risk status') end
            for _, candidate in ipairs({'normal', 'watch', 'blocked'}) do
              if candidate ~= status then redis.call('ZREM', ARGV[2] .. candidate, id) end
            end
            redis.call('ZADD', ARGV[2] .. status, scan[2][index + 1], id)
            redis.call('ZADD', KEYS[4], 'NX', tonumber(redis.call('HGET', profile, 'score') or '0'), id)
            local score = tonumber(redis.call('ZSCORE', KEYS[4], id) or '0')
            if status == 'blocked' then
              redis.call('ZREM', KEYS[5], id); redis.call('ZREM', KEYS[6], id); redis.call('ZADD', KEYS[7], score, id); redis.call('ZADD', KEYS[8], scan[2][index + 1], id)
            else
              redis.call('ZADD', KEYS[5], score, id); redis.call('ZADD', KEYS[6], scan[2][index + 1], id); redis.call('ZREM', KEYS[7], id); redis.call('ZREM', KEYS[8], id)
            end
          end
        end
        if scan[1] == '0' then
          redis.call('SET', KEYS[1], '1')
          redis.call('DEL', KEYS[2], KEYS[9], KEYS[10], KEYS[11], KEYS[12], KEYS[13], KEYS[14])
          return 1
        end
        redis.call('SET', KEYS[2], scan[1], 'EX', 604800)
        return 0
      `, { keys: [`${prefix}status-index:v5`, `${prefix}status-index:cursor:v5`, `${prefix}accounts`, `${prefix}scores`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`, `${prefix}status-index:v2`, `${prefix}status-index:cursor:v2`, `${prefix}status-index:v3`, `${prefix}status-index:cursor:v3`, `${prefix}status-index:v4`, `${prefix}status-index:cursor:v4`], arguments: [`${prefix}account:`, `${prefix}status:`] }));
      if (ready === 1) return;
    }
    throw new RiskControlError('RISK_INDEX_BUILDING', '历史风控索引整理中，请稍后刷新');
  }

  async function searchIdentitySnapshot(key, query) {
    const total = await run(client => client.zCard(key));
    if (total > 50_000) throw new RiskControlError('RISK_SEARCH_TOO_BROAD', '账户范围较大，请使用完整账户 ID、完整邮箱或 IP 精确搜索', 400);
    const normalized = query.normalize('NFKC').toLowerCase();
    const startedAt = Date.now();
    const matches = [];
    for (let offset = 0; offset < total; offset += 100) {
      if (Date.now() - startedAt > 5000) throw new RiskControlError('RISK_SEARCH_TIMEOUT', '搜索超时，请使用完整账户 ID、完整邮箱或 IP 重试');
      const ids = await run(client => client.zRange(key, offset, offset + 99));
      const minNicknameAt = now() - HISTORY_SEC * 1000;
      const found = await run(async client => {
        if (typeof client.multi === 'function' && ids.length) {
          const batch = client.multi();
          for (const id of ids) {
            batch.get(`openmusic:account:${id}`);
            batch.hmGet(profileKey(id), ['nickname', 'email', 'registrationIp', 'lastLoginIp', 'lastRequestIp', 'firstSeenAt', 'tags']);
            batch.zRange(`${prefix}nicknames:${id}`, minNicknameAt, '+inf', { BY: 'SCORE' });
          }
          const rows = await batch.exec();
          return ids.map((id, index) => {
            const rawAccount = rows[index * 3];
            const fields = rows[index * 3 + 1] || [];
            const nicknames = rows[index * 3 + 2] || [];
            if (!fields[5]) return null;
            const account = safeJsonParse(rawAccount, null);
            const identity = safeIdentity(account, { nickname: fields[0], email: fields[1] });
            const matched = !account?.deletedAt && matchesRiskAccountName(normalized, account || {}, [fields[0], ...nicknames]);
            const exactIdentity = id === query || identity.roomUserId === query;
            const subjectMatched = Array.isArray(account?.identities) && account.identities.some(entry => typeof entry.subject === 'string' && entry.subject === query);
            return matched || exactIdentity || (!account?.deletedAt && subjectMatched) ? id : null;
          });
        }
        return Promise.all(ids.map(async id => {
          const [rawAccount, fields, nicknames] = await Promise.all([
            client.get(`openmusic:account:${id}`),
            client.hmGet(profileKey(id), ['nickname', 'email', 'registrationIp', 'lastLoginIp', 'lastRequestIp', 'firstSeenAt', 'tags']),
            client.zRange(`${prefix}nicknames:${id}`, minNicknameAt, '+inf', { BY: 'SCORE' }),
          ]);
          if (!fields[5]) return null;
          const account = safeJsonParse(rawAccount, null);
          const identity = safeIdentity(account, { nickname: fields[0], email: fields[1] });
          const matched = !account?.deletedAt && matchesRiskAccountName(normalized, account || {}, [fields[0], ...nicknames]);
          const exactIdentity = id === query || identity.roomUserId === query;
          const subjectMatched = Array.isArray(account?.identities) && account.identities.some(entry => typeof entry.subject === 'string' && entry.subject === query);
          return matched || exactIdentity || (!account?.deletedAt && subjectMatched) ? id : null;
        }));
      });
      matches.push(...found.filter(Boolean));
    }
    await run(client => evalRedisScript(client, `
      local ids = cjson.decode(ARGV[1])
      if #ids == 0 then redis.call('DEL', KEYS[1]); return 1 end
      for _, id in ipairs(ids) do redis.call('ZADD', KEYS[2], 0, id) end
      redis.call('EXPIRE', KEYS[2], 30)
      redis.call('ZINTERSTORE', KEYS[1], 2, KEYS[1], KEYS[2], 'WEIGHTS', 1, 0)
      redis.call('EXPIRE', KEYS[1], 30)
      return 1
    `, { keys: [key, `${key}:matches`], arguments: [JSON.stringify(matches)] }));
  }

  async function ensureTodayIndex(timestamp) {
    const date = dateKey(timestamp);
    const readyKey = `${prefix}today-index:${date}:ready`;
    const cursorKey = `${prefix}today-index:${date}:cursor`;
    for (let batch = 0; batch < 100; batch++) {
      const scan = await run(client => evalRedisScript(client, `
        if redis.call('EXISTS', KEYS[1]) == 1 then return '' end
        local scan = redis.call('ZSCAN', KEYS[3], redis.call('GET', KEYS[2]) or '0', 'COUNT', 100)
        local ids = {}
        for index = 1, #scan[2], 2 do table.insert(ids, scan[2][index]) end
        return cjson.encode({cursor=scan[1], ids=ids})
      `, { keys: [readyKey, cursorKey, `${prefix}accounts`], arguments: [] }));
      if (!scan) return;
      const { cursor, ids } = JSON.parse(scan);
      // 先兼容旧日统计，再在原子操作中读取最新计数，重复或并发初始化不会覆盖新请求
      for (let offset = 0; offset < ids.length; offset += 20) {
        await Promise.all(ids.slice(offset, offset + 20).map(id => ensureDaily(id, timestamp)));
      }
      await run(client => evalRedisScript(client, `
        local ids = cjson.decode(ARGV[1])
        for _, id in ipairs(ids) do
          local requests = tonumber(redis.call('HGET', ARGV[2] .. id .. ':' .. ARGV[3], 'requests') or '0')
          if requests > 0 then redis.call('ZADD', KEYS[1], requests, id) end
        end
        if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('EXPIRE', KEYS[1], 172800) end
        if ARGV[4] == '0' then redis.call('SET', KEYS[2], '1', 'EX', 172800); redis.call('DEL', KEYS[3])
        else redis.call('SET', KEYS[3], ARGV[4], 'EX', 86400) end
        return 1
      `, { keys: [`${prefix}today-requests:${date}`, readyKey, cursorKey], arguments: [JSON.stringify(ids), `${prefix}day-cn:`, date, cursor] }));
      if (cursor === '0') return;
    }
    throw new RiskControlError('RISK_INDEX_BUILDING', '今日请求索引整理中，请稍后刷新');
  }

  async function list({ page = 1, pageSize = 20, status = '', pool = status === 'blocked' ? 'blocked' : 'main', order = 'risk', q = '' } = {}) {
    const currentPage = Math.min(100_000, Math.max(1, Number.parseInt(page, 10) || 1));
    const size = Math.min(100, Math.max(1, Number.parseInt(pageSize, 10) || 20));
    if (status && !STATUSES.has(status)) throw new RiskControlError('RISK_FILTER_INVALID', '账户状态无效', 400);
    if (!['main', 'blocked', 'all'].includes(pool)) throw new RiskControlError('RISK_FILTER_INVALID', '账户池无效', 400);
    const effectiveStatus = pool === 'blocked' && !status ? 'blocked' : status;
    const baseRiskKey = pool === 'main' ? `${prefix}main-scores` : pool === 'blocked' ? `${prefix}blocked-scores` : `${prefix}scores`;
    const baseRecentKey = pool === 'main' ? `${prefix}main-recent` : pool === 'blocked' ? `${prefix}blocked-recent` : `${prefix}accounts`;
    let baseKey = order === 'risk' ? baseRiskKey : baseRecentKey;
    if (!['risk', 'recent', 'today'].includes(order)) throw new RiskControlError('RISK_FILTER_INVALID', '排序方式无效', 400);
    if (typeof q !== 'string' || q.length > 254 || /[\x00-\x1f]/u.test(q)) throw new RiskControlError('RISK_FILTER_INVALID', '搜索内容需为 254 字以内的单行文字', 400);
    await ensureStatusIndex();
    if (order === 'today') {
      const timestamp = now();
      await ensureTodayIndex(timestamp);
      baseKey = `${prefix}view:${randomBytes(12).toString('hex')}`;
      await run(client => evalRedisScript(client, `
        redis.call('ZUNIONSTORE', KEYS[1], 2, KEYS[2], KEYS[3], 'WEIGHTS', 1, 0)
        redis.call('ZINTERSTORE', KEYS[1], 2, KEYS[1], KEYS[3], 'WEIGHTS', 1, 0)
        redis.call('EXPIRE', KEYS[1], 30)
        return 1
      `, { keys: [baseKey, `${prefix}today-requests:${dateKey(timestamp)}`, baseRecentKey], arguments: [] }));
    }
    const query = q.trim();
    async function readPage(key) {
      const todayScoreKey = `${prefix}day-scores:${dateKey(now())}`;
      const [total, ids, high, blocked] = await run((client) => Promise.all([
        client.zCard(key), client.zRangeWithScores(key, (currentPage - 1) * size, currentPage * size - 1, { REV: true }),
        client.zCount(todayScoreKey, 60, '+inf'), client.zCard(`${prefix}status:blocked`),
      ]));
      const items = (await Promise.all(ids.map(async entry => {
        const item = await summary(entry.value);
        if (!item || (pool !== 'all' && (item.status === 'blocked') !== (pool === 'blocked'))) return null;
        const resetZeroed = item.sampledScore === 0 && item.score === 0;
        return { ...item, queueScore: resetZeroed ? 0 : (order === 'risk' ? entry.score : item.sampledScore) };
      }))).filter(Boolean);
      return { items, total, page: currentPage, pageSize: size, pool, high, blocked, scoreUpdatedOnActivity: true, timeZone: 'Asia/Shanghai', generatedAt: now() };
    }
    // 无筛选轮询直接读持久索引，避免每 30 秒复制整个账户集合
    if (!query && !effectiveStatus) return readPage(baseKey);
    if (!query && pool === 'blocked' && effectiveStatus === 'blocked') return readPage(baseKey);
    let matches = null;
    let identityQuery = '';
    if (query) {
      const ipQuery = normalizeIpTarget(query);
      if (ACCOUNT_PATTERN.test(query)) matches = [query];
      else if (ipQuery) {
        const minAt = now() - HISTORY_SEC * 1000;
        const primaryKey = ipQuery.endsWith('/64') ? ipHashKey(ipQuery) : ipKey(ipQuery);
        const exactKey = ipQuery.endsWith('/64') ? primaryKey : exactIpKey(ipQuery);
        matches = await run(async client => {
          if (exactKey === primaryKey) return client.zRange(primaryKey, minAt, '+inf', { BY: 'SCORE' });
          const [bucketIds, exactIds] = await Promise.all([
            client.zRange(primaryKey, minAt, '+inf', { BY: 'SCORE' }),
            client.zRange(exactKey, minAt, '+inf', { BY: 'SCORE' }),
          ]);
          return [...new Set([...bucketIds, ...exactIds])];
        });
      }
      else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(query)) {
        const id = await run(client => client.get(`openmusic:account:email:${createHash('sha256').update(query.toLowerCase()).digest('hex')}`));
        matches = id && ACCOUNT_PATTERN.test(id) ? [id] : [];
      } else identityQuery = query;
    }
    if (identityQuery) {
      const scopeSize = await run(client => client.zCard(effectiveStatus ? `${prefix}status:${effectiveStatus}` : baseKey));
      if (scopeSize > 50_000) throw new RiskControlError('RISK_SEARCH_TOO_BROAD', '账户范围较大，请使用完整账户 ID、完整邮箱或 IP 精确搜索', 400);
    }
    const key = `${prefix}view:${randomBytes(12).toString('hex')}`;
    await run(client => evalRedisScript(client, `
      if ARGV[2] == '1' then
        local ids = cjson.decode(ARGV[3])
        for _, id in ipairs(ids) do
          local score = redis.call('ZSCORE', KEYS[3], id)
          if score and (ARGV[1] ~= '1' or redis.call('ZSCORE', KEYS[4], id)) then
            redis.call('ZADD', KEYS[1], score, id)
          end
        end
      elseif ARGV[1] == '1' then
        redis.call('ZINTERSTORE', KEYS[1], 2, KEYS[3], KEYS[4], 'WEIGHTS', 1, 0)
      else
        redis.call('ZUNIONSTORE', KEYS[1], 1, KEYS[3])
      end
      redis.call('EXPIRE', KEYS[1], 30)
      return 1
    `, { keys: [key, `${prefix}accounts`, baseKey, `${prefix}status:${effectiveStatus}`], arguments: [effectiveStatus ? '1' : '0', matches ? '1' : '0', JSON.stringify(matches || [])] }));
    try {
      if (identityQuery) await searchIdentitySnapshot(key, identityQuery);
      return await readPage(key);
    } finally { await run(client => client.del([key, `${key}:matches`])); }
  }

  async function detail(id) {
    accountId(id);
    const result = await summary(id);
    if (!result) throw new RiskControlError('RISK_ACCOUNT_NOT_FOUND', '尚无账户风控记录', 404);
    const timestamp = now();
    const cnDates = Array.from({ length: 14 }, (_, index) => dateKey(timestamp - index * DAY));
    const utcDates = Array.from({ length: 14 }, (_, index) => new Date(timestamp - index * DAY).toISOString().slice(0, 10));
    const networkIp = cleanIp(result.networkIp);
    const networkBucket = cleanIpBucket(networkIp);
    const hasNetworkIp = networkBucket !== 'unknown';
    const hasLegacyExactIp = hasNetworkIp && networkBucket !== networkIp;
    const [policy, detailBatch] = await Promise.all([
      getPolicy({ fresh: true }),
      run(async (client) => {
        if (typeof client.multi === 'function') {
          const batch = client.multi()
            .zRangeWithScores(`${prefix}ips:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE', REV: false })
            .lRange(`${prefix}logins:${id}`, 0, 99)
            .zRange(`${prefix}rooms:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE' })
            .zRangeWithScores(`${prefix}clients:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE' })
            .lRange(`${prefix}decisions:${id}`, 0, 99)
            .zRangeWithScores(`${prefix}nicknames:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE' })
            .hVals(`${prefix}request-ip-counts:${id}`)
            .lRange(`${prefix}request-events:${id}`, 0, 199);
          for (const date of cnDates) batch.hGetAll(`${prefix}day-cn:${id}:${date}`);
          for (const date of utcDates) batch.hGetAll(`${prefix}day:${id}:${date}`);
          if (hasNetworkIp) {
            batch.zRange(ipKey(networkIp), '+inf', timestamp - HISTORY_SEC * 1000, { BY: 'SCORE', REV: true, LIMIT: { offset: 0, count: 20 } });
            if (hasLegacyExactIp) {
              batch.zRange(exactIpKey(networkIp), '+inf', timestamp - HISTORY_SEC * 1000, { BY: 'SCORE', REV: true, LIMIT: { offset: 0, count: 20 } });
            }
          }
          const values = await batch.exec();
          const [ips, logins, roomIds, clientIds, decisions, nicknames, ipRequests, requestEvents] = values;
          const days = cnDates.map((date, index) => ({ date, ...(values[8 + index] || {}) }));
          const legacyDays = utcDates.map((date, index) => ({ date, timeZone: 'UTC', ...(values[22 + index] || {}) }));
          const related = hasNetworkIp
            ? [...new Set([...(values[36] || []), ...(hasLegacyExactIp ? (values[37] || []) : [])])].slice(0, 20)
            : [];
          return { ips, logins, days, related, roomIds, clientIds, decisions, legacyDays, nicknames, ipRequests, requestEvents };
        }
        const [ips, logins, days, related, roomIds, clientIds, decisions, legacyDays, nicknames, ipRequests, requestEvents] = await Promise.all([
          client.zRangeWithScores(`${prefix}ips:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE', REV: false }),
          client.lRange(`${prefix}logins:${id}`, 0, 99),
          Promise.all(cnDates.map(async (date) => ({ date, ...await client.hGetAll(`${prefix}day-cn:${id}:${date}`) }))),
          hasNetworkIp
            ? Promise.all([
              client.zRange(ipKey(networkIp), '+inf', timestamp - HISTORY_SEC * 1000, { BY: 'SCORE', REV: true, LIMIT: { offset: 0, count: 20 } }),
              hasLegacyExactIp
                ? client.zRange(exactIpKey(networkIp), '+inf', timestamp - HISTORY_SEC * 1000, { BY: 'SCORE', REV: true, LIMIT: { offset: 0, count: 20 } })
                : [],
            ]).then(([bucketIds, exactIds]) => [...new Set([...bucketIds, ...exactIds])].slice(0, 20))
            : [],
          client.zRange(`${prefix}rooms:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE' }),
          client.zRangeWithScores(`${prefix}clients:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE' }),
          client.lRange(`${prefix}decisions:${id}`, 0, 99),
          Promise.all(utcDates.map(async (date) => ({ date, timeZone: 'UTC', ...await client.hGetAll(`${prefix}day:${id}:${date}`) }))),
          client.zRangeWithScores(`${prefix}nicknames:${id}`, timestamp - HISTORY_SEC * 1000, '+inf', { BY: 'SCORE' }),
          client.hVals(`${prefix}request-ip-counts:${id}`),
          client.lRange(`${prefix}request-events:${id}`, 0, 199),
        ]);
        return { ips, logins, days, related, roomIds, clientIds, decisions, legacyDays, nicknames, ipRequests, requestEvents };
      }),
    ]);
    const { ips, logins, days, related, roomIds, clientIds, decisions, legacyDays, nicknames, ipRequests, requestEvents } = detailBatch;
    const [rooms, clients, errorSnapshot, rawMusicResponses] = await run(client => Promise.all([
      roomIds.length ? client.hmGet(`${prefix}room-info:${id}`, roomIds).then(entries => parseJsonRecords(entries).sort((left, right) => Number(right.lastSeenAt || 0) - Number(left.lastSeenAt || 0))) : [],
      clientIds.length ? client.hmGet(`${prefix}client-info:${id}`, clientIds.map(entry => entry.value)).then(entries => entries.map((agent, index) => ({ userAgent: agent || '', lastSeenAt: clientIds[index].score })).sort((left, right) => right.lastSeenAt - left.lastSeenAt)) : [],
      client.multi().hGetAll(`${prefix}error-groups:${id}`).hGetAll(`${prefix}error-meta:${id}`)
        .lRange(`${prefix}error-events:${id}`, 0, 99).hGet(profileKey(id), 'errors').hGetAll(dailyKey(id, timestamp)).exec(),
      client.hVals(`${prefix}music-responses:${id}`),
    ]));
    const [errorGroups, errorMeta, errorEvents, errorTotal, errorDaily] = errorSnapshot;
    const musicResponses = parseJsonRecords(rawMusicResponses).filter(event => Number(event.at || 0) >= timestamp - DAY).sort((a, b) => Number(b.at || 0) - Number(a.at || 0));
    const responseById = new Map(musicResponses.map(event => [event.requestId, event]));
    return { ...result, errors: Number(errorTotal || 0), daily: { ...result.daily, errors: Number(errorDaily.errors || 0) }, ips: ips.map((entry) => ({ ip: entry.value, lastSeenAt: entry.score })).reverse(), logins: parseJsonRecords(logins).filter((entry) => Number(entry.at || 0) >= timestamp - HISTORY_SEC * 1000), days, relatedAccounts: related,
      rooms, clients, decisions: parseJsonRecords(decisions).filter(entry => Number(entry.at || 0) >= timestamp - HISTORY_SEC * 1000), policy,
      ipRequests: parseJsonRecords(ipRequests).filter(entry => Number(entry.lastSeenAt || 0) >= timestamp - HISTORY_SEC * 1000).sort((a, b) => Number(b.lastSeenAt || 0) - Number(a.lastSeenAt || 0)),
      requestEvents: parseJsonRecords(requestEvents).filter(entry => Number(entry.at || 0) >= timestamp - DAY).map(entry => ({ ...entry, response: responseById.get(String(entry.id)) })),
      musicResponses, musicResponseAnalysis: summarizeMusicSamples(musicResponses),
      nicknames: nicknames.map(entry => ({ name: entry.value, lastSeenAt: entry.score })).reverse(),
      errorBreakdown: {
        trackedTotal: Number(errorMeta.trackedTotal || 0), sinceAt: Number(errorMeta.sinceAt || 0),
        legacyUnclassified: Math.max(0, Number(errorTotal || 0) - Number(errorMeta.trackedTotal || 0)),
        groups: parseJsonRecords(Object.values(errorGroups)).map(group => ({ ...group, today: Number(errorDaily[`error_group_${group.groupId}`] || 0) })).filter(group => Number(group.lastSeenAt || 0) >= timestamp - HISTORY_SEC * 1000).sort((left, right) => Number(right.count || 0) - Number(left.count || 0) || Number(right.lastSeenAt || 0) - Number(left.lastSeenAt || 0)),
        recent: parseJsonRecords(errorEvents).filter(event => Number(event.at || 0) >= timestamp - HISTORY_SEC * 1000).sort((left, right) => Number(right.at || 0) - Number(left.at || 0)),
      },
      legacyDays: legacyDays.filter(day => Object.keys(day).length > 2), timeZone: 'Asia/Shanghai', retention: { ipDays: 90, loginEntries: 100, dailyDays: 35, roomEntries: 200, clientEntries: 50, decisionEntries: 100 } };
  }

  async function setDecision(id, input) {
    accountId(id);
    const rawDuration = input?.durationMinutes;
    const durationMinutes = rawDuration === undefined || rawDuration === null || rawDuration === 0 ? 0 : rawDuration;
    if (!input || !STATUSES.has(input.status) || !Array.isArray(input.tags) || input.tags.length > 10 || input.tags.some((tag) => typeof tag !== 'string' || !tag.trim() || tag.length > 24) || typeof input.note !== 'string' || input.note.length > 500 || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 200) {
      throw new RiskControlError('RISK_DECISION_INVALID', '处置状态、标签、备注或处置原因无效', 400);
    }
    if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 0 || durationMinutes > MAX_TEMP_BLOCK_MINUTES || (input.status !== 'blocked' && durationMinutes > 0)) {
      throw new RiskControlError('RISK_DECISION_INVALID', '临时限制时长需为 1 至 43200 分钟，且仅对限制访问生效', 400);
    }
    const timestamp = now();
    const blockedUntil = input.status === 'blocked' && durationMinutes > 0 ? timestamp + durationMinutes * 60_000 : 0;
    const decision = { status: input.status, blockedUntil, durationMinutes, tags: [...new Set(input.tags.map((tag) => tag.trim()))], note: input.note, reason: input.reason.trim() };
    await run((client) => evalRedisScript(client, `
      if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
      local previous = redis.call('HGET', KEYS[1], 'status') or 'normal'
      redis.call('ZREM', KEYS[2] .. previous, ARGV[1])
      redis.call('HSET', KEYS[1], 'status', ARGV[2], 'tags', ARGV[3], 'note', ARGV[4], 'reason', ARGV[5], 'decisionAt', ARGV[6])
      local untilAt = tonumber(ARGV[7]) or 0
      if ARGV[2] == 'blocked' and untilAt > 0 then redis.call('HSET', KEYS[1], 'blockedUntil', untilAt)
      else redis.call('HDEL', KEYS[1], 'blockedUntil') end
      redis.call('ZADD', KEYS[2] .. ARGV[2], ARGV[6], ARGV[1])
      local score = tonumber(redis.call('HGET', KEYS[1], 'score') or '0')
      local seen = tonumber(redis.call('HGET', KEYS[1], 'lastSeenAt') or ARGV[6])
      redis.call('ZADD', KEYS[8], score, ARGV[1])
      if ARGV[2] == 'blocked' then
        redis.call('ZREM', KEYS[4], ARGV[1]); redis.call('ZREM', KEYS[5], ARGV[1]); redis.call('ZADD', KEYS[6], score, ARGV[1]); redis.call('ZADD', KEYS[7], seen, ARGV[1])
      else
        redis.call('ZADD', KEYS[4], score, ARGV[1]); redis.call('ZADD', KEYS[5], seen, ARGV[1]); redis.call('ZREM', KEYS[6], ARGV[1]); redis.call('ZREM', KEYS[7], ARGV[1])
      end
      redis.call('LPUSH', KEYS[3], cjson.encode({at=tonumber(ARGV[6]), previousStatus=previous, status=ARGV[2], reason=ARGV[5], blockedUntil=untilAt > 0 and untilAt or nil}))
      redis.call('LTRIM', KEYS[3], 0, 99)
      redis.call('EXPIRE', KEYS[3], 7776000)
      return 1
    `, { keys: [profileKey(id), `${prefix}status:`, `${prefix}decisions:${id}`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`, `${prefix}scores`], arguments: [id, decision.status, JSON.stringify(decision.tags), decision.note, decision.reason, String(timestamp), String(blockedUntil)] }).then((result) => {
      if (!result) throw new RiskControlError('RISK_ACCOUNT_NOT_FOUND', '尚无账户风控记录', 404);
    }));
    return decision;
  }

  async function resetRisk(id, input) {
    accountId(id);
    if (!input || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 200) {
      throw new RiskControlError('RISK_RESET_INVALID', '请填写 1 至 200 字的重置原因', 400);
    }
    const timestamp = now();
    const reason = input.reason.trim();
    const previousStatus = await sessionStatus(id);
    const result = await run(client => evalRedisScript(client, `
      if redis.call('HEXISTS', KEYS[1], 'firstSeenAt') == 0 then return cjson.encode({ found = 0 }) end
      local latest = redis.call('ZREVRANGE', KEYS[2], 0, 0, 'WITHSCORES')
      local latestIp = latest[1] or ''
      if latestIp == 'unknown' then latestIp = '' end
      redis.call('HSET', KEYS[1], 'status', 'normal', 'score', 0, 'scoreAt', ARGV[1], 'scoreResetAt', ARGV[1], 'decisionAt', ARGV[1], 'humanTriggers', 0)
      if latestIp ~= '' then redis.call('HSET', KEYS[1], 'lastNetworkIp', latestIp, 'lastRequestIp', latestIp) end
      redis.call('HDEL', KEYS[1], 'blockedUntil', 'humanPending', 'humanCooldownUntil', 'lastHumanVerifiedAt')
      -- 同步清零当日历史突发/拒绝/异常计数与 10 分钟切换滑窗，避免在线用户重置后下一请求立即反弹回高风险或自动转 watch
      redis.call('HDEL', KEYS[11], 'denied', 'minutePeak', 'musicMinutePeak', 'urlIpMinutePeak', 'errors', 'clientErrors', 'authFailures', 'sessionShared', 'untrustedForwarded', 'automationClientRequests')
      redis.call('DEL', KEYS[12], KEYS[13])
      redis.call('ZREM', KEYS[5], ARGV[2])
      redis.call('ZREM', KEYS[6], ARGV[2])
      redis.call('ZADD', KEYS[3], 0, ARGV[2])
      redis.call('ZADD', KEYS[4], ARGV[1], ARGV[2])
      redis.call('ZADD', KEYS[9], 0, ARGV[2])
      redis.call('ZADD', KEYS[10], 0, ARGV[2])
      redis.call('EXPIRE', KEYS[10], 604800)
      for _, status in ipairs({'normal', 'watch', 'blocked'}) do redis.call('ZREM', KEYS[7] .. status, ARGV[2]) end
      redis.call('ZADD', KEYS[7] .. 'normal', ARGV[1], ARGV[2])
      redis.call('LPUSH', KEYS[8], cjson.encode({at=tonumber(ARGV[1]), previousStatus=ARGV[3], status='normal', reason=ARGV[4], reset=true}))
      redis.call('LTRIM', KEYS[8], 0, 99)
      redis.call('EXPIRE', KEYS[8], 7776000)
      return cjson.encode({ found = 1, latestIp = latestIp })
    `, { keys: [profileKey(id), `${prefix}ips:${id}`, `${prefix}main-scores`, `${prefix}main-recent`, `${prefix}blocked-scores`, `${prefix}blocked-recent`, `${prefix}status:`, `${prefix}decisions:${id}`, `${prefix}scores`, `${prefix}day-scores:${dateKey(timestamp)}`, dailyKey(id, timestamp), `${prefix}music-ips:${id}`, `${prefix}music-ip-changes:${id}`], arguments: [String(timestamp), id, previousStatus, reason] }));
    const parsed = safeJsonParse(result, {});
    if (!parsed?.found) throw new RiskControlError('RISK_ACCOUNT_NOT_FOUND', '尚无账户风控记录', 404);
    return { ok: true, status: 'normal', score: 0, latestIp: parsed.latestIp || '', resetAt: timestamp };
  }

  async function events() {
    return run(async (client) => parseJsonRecords(await client.lRange(`${prefix}events`, 0, 199)).filter((entry) => Number(entry.at || 0) >= now() - HISTORY_SEC * 1000));
  }

  async function clearHistory(input) {
    if (input?.confirm !== 'CLEAR_RISK_HISTORY') throw new RiskControlError('RISK_CLEAR_CONFIRM_REQUIRED', '请先确认清除全站风控历史数据', 400);
    const client = store();
    const lockKey = `${prefix}history-clear-lock`;
    const token = randomBytes(24).toString('hex');
    if (!await run(() => client.set(lockKey, token, { NX: true, EX: 300 }))) {
      throw new RiskControlError('RISK_CLEAR_IN_PROGRESS', '历史数据正在清理，请稍后刷新', 409);
    }
    ensuredDailyKeys.clear();
    const startedAt = now();
    const seen = new Set();
    let accounts = 0;
    const histories = ['ips', 'recent-ips', 'logins', 'clients', 'client-info', 'music-ips', 'music-ip-changes', 'request-ips', 'request-ip-counts', 'request-events', 'music-response-order', 'music-responses', 'rooms', 'room-info', 'nicknames', 'error-groups', 'error-meta', 'error-events'];
    const checkLock = `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return redis.error_reply('History clear lock expired') end\nredis.call('EXPIRE', KEYS[1], 300)\n`;
    try {
      // 分批扫描并仅处理已知历史键，账户清理与正常请求各自原子执行
      for await (const keys of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
        await run(() => evalRedisScript(client, `${checkLock}return 1`, { keys: [lockKey], arguments: [token] }));
        for (const key of keys) {
          const suffix = key.slice(prefix.length);
          const id = suffix.startsWith('account:') ? suffix.slice(8) : '';
          if (ACCOUNT_PATTERN.test(id) && !seen.has(id)) {
            seen.add(id);
            const timestamp = now();
            await ensureDaily(id, timestamp);
            accounts += await run(() => evalRedisScript(client, `${checkLock}
              if redis.call('HEXISTS', KEYS[2], 'firstSeenAt') == 0 then return 0 end
              for index = 4, #KEYS do redis.call('DEL', KEYS[index]) end
              redis.call('HDEL', KEYS[2], 'registrationIp', 'lastLoginIp', 'lastLoginAt', 'lastHumanVerifiedAt', 'lastNetworkRoute', 'lastRequestIp', 'lastNetworkIp', 'lastMusicIp', 'lastMusicBucket', 'lastMusicAt', 'lastMusicChangeAt', 'lastRoomId', 'lastRoomAt', 'lastAuthFailureAt', 'lastDeniedAt', 'lastDeniedCode')
              redis.call('HSET', KEYS[2], 'loginCount', 0)
              for _, field in ipairs({'requests', 'musicRequests', 'socketRequests', 'imageRequests', 'apiRequests', 'denied', 'errors', 'authFailures', 'roomJoins', 'aiRequests', 'aiTextRequests', 'aiVisionRequests', 'lastAiRequestAt'}) do
                local dailyField = field == 'musicRequests' and 'music' or field
                redis.call('HSET', KEYS[2], field, redis.call('HGET', KEYS[3], dailyField) or '0')
              end
              return 1
            `, { keys: [lockKey, profileKey(id), dailyKey(id, timestamp), ...histories.map(kind => `${prefix}${kind}:${id}`)], arguments: [token] }));
            await refreshScore(id);
          } else if (/^ip:[a-f0-9]{64}$/u.test(suffix)) {
            // 保留本次清理开始后重新活跃的 IP 关联及独立的 IP 分钟额度
            await run(() => evalRedisScript(client, `${checkLock}return redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', ARGV[2])`, { keys: [lockKey, key], arguments: [token, String(startedAt)] }));
          } else {
            const day = suffix.match(/^(day-cn|day|room-day):(acct_[a-zA-Z0-9_-]{16,64}):(\d{4}-\d{2}-\d{2})(:seeded)?$/u);
            if (!day) continue;
            const timestamp = now();
            const earliestUtc = new Date(Math.floor((timestamp + CHINA_OFFSET) / DAY) * DAY - CHINA_OFFSET).toISOString().slice(0, 10);
            // 旧 UTC 桶仍可能参与今日迁移，连同今日迁移标记一起保留
            if (day[3] < (day[1] === 'day' ? earliestUtc : dateKey(timestamp))) {
              await run(() => evalRedisScript(client, `${checkLock}return redis.call('DEL', KEYS[2])`, { keys: [lockKey, key], arguments: [token] }));
            }
          }
        }
      }
      await run(() => evalRedisScript(client, `${checkLock}
        local events = redis.call('LRANGE', KEYS[2], 0, -1)
        redis.call('DEL', KEYS[2])
        for _, raw in ipairs(events) do
          if tonumber(cjson.decode(raw).at) > tonumber(ARGV[2]) then redis.call('RPUSH', KEYS[2], raw) end
        end
        redis.call('EXPIRE', KEYS[2], 7776000)
        return 1
      `, { keys: [lockKey, `${prefix}events`], arguments: [token, String(startedAt)] }));
      return { ok: true, accounts, clearedAt: now() };
    } catch (error) {
      if (error instanceof RiskControlError && error.status !== 503) throw error;
      throw new RiskControlError('RISK_HISTORY_CLEAR_FAILED', '清理未完成，部分历史记录可能已清理，请重试');
    } finally {
      await run(() => evalRedisScript(client, `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`, { keys: [lockKey], arguments: [token] }));
    }
  }

  async function getSummary() {
    try {
      const [totalAccounts, watchCount, blockedCount, highRiskCount] = await run(client => Promise.all([
        client.zCard(`${prefix}accounts`),
        client.zCard(`${prefix}status:watch`),
        client.zCard(`${prefix}status:blocked`),
        client.zCount(`${prefix}main-scores`, 60, '+inf'),
      ]));
      return {
        totalAccounts: Number(totalAccounts) || 0,
        watchCount: Number(watchCount) || 0,
        blockedCount: Number(blockedCount) || 0,
        highRiskCount: Number(highRiskCount) || 0,
      };
    } catch {
      return null;
    }
  }

  return { humanChallengeStatus, completeHumanChallenge, forceHumanChallenge, setHumanChallengeBypass, getPolicy, setPolicy, sessionStatus, assertAllowed, recordLogin, consume, consumeMediaContinuation, recordAiCall, recordMusicResponse, recordOutcome, recordRoomVisit, recordNickname, recordAuthFailure, list, detail, setDecision, resetRisk, events, clearHistory, getSummary };
}

export const riskControl = createRiskControl();
