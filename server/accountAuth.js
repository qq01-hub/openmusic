import { evalRedisScript } from './redisScripts.js';
import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import nodemailer from 'nodemailer';
import { getRedisClient, isRedisEnabled } from './roomStorage.js';
import { getRuntimeConfig } from './runtimeConfig.js';
import { ACCOUNT_ACCESS_TTL_SEC, ACCOUNT_TOKEN_KEY_PREFIX, createAccountTokenService } from './accountTokens.js';
import { riskChallengeChannel } from './riskChallengeBus.js';
import { riskControl } from './riskControl.js';
import { isReservedBotNickname } from './chatAiAuth.js';
import { createLogger } from './logger.js';

const emailLogger = createLogger('account-email');
const authLogger = createLogger('account-auth');

const scrypt = promisify(scryptCallback);

export const ACCOUNT_SESSION_COOKIE = 'openmusic_account_session';
export const ACCOUNT_SESSION_TTL_SEC = ACCOUNT_ACCESS_TTL_SEC;
export const EMAIL_CODE_TTL_SEC = Math.max(
  60,
  Number.parseInt(process.env.EMAIL_CODE_TTL_SEC || String(10 * 60), 10) || 10 * 60,
);
export const EMAIL_CODE_RESEND_INTERVAL_SEC = Math.max(
  10,
  Number.parseInt(process.env.EMAIL_CODE_RESEND_INTERVAL_SEC || '60', 10) || 60,
);
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const ACCOUNT_ID_PREFIX = 'acct_';
const ACCOUNT_KEY_PREFIX = 'openmusic:account:';
const EMAIL_INDEX_PREFIX = `${ACCOUNT_KEY_PREFIX}email:`;
const IDENTITY_INDEX_PREFIX = `${ACCOUNT_KEY_PREFIX}identity:`;
const EMAIL_CODE_PREFIX = `${ACCOUNT_KEY_PREFIX}email-code:`;
const EMAIL_CODE_ATTEMPTS_PREFIX = `${ACCOUNT_KEY_PREFIX}email-code-attempts:`;
const EMAIL_CODE_COOLDOWN_PREFIX = `${ACCOUNT_KEY_PREFIX}email-code-cooldown:`;
const ROOM_IDENTITY_PREFIX = `${ACCOUNT_KEY_PREFIX}room-identity:`;
const ROOM_IDENTITY_ACCOUNT_PREFIX = `${ACCOUNT_KEY_PREFIX}room-identity-account:`;
const PASSWORD_KEY_LENGTH = 64;
const PASSWORD_SCRYPT_OPTIONS = {
  N: 32_768,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
};
const CODE_HASH_SECRET = String(process.env.CLIENT_ID_SECRET || randomBytes(32).toString('hex'));

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const REGISTRATION_EMAIL_DOMAINS = new Set([
  'qq.com', 'foxmail.com', '163.com', '126.com', 'yeah.net',
  'sina.com', 'sina.cn', 'sohu.com', '139.com', '189.cn', 'wo.cn',
  'gmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'yahoo.com', 'aol.com',
  'proton.me', 'protonmail.com',
]);
const EXTERNAL_IDENTITY_PROVIDERS = new Set(['linuxdo', 'github', 'wechat']);

export class AccountAuthError extends Error {
  constructor(code, message, status = 400, options) {
    super(message, options);
    this.name = 'AccountAuthError';
    this.code = code;
    this.status = status;
    const retryAfterSec = Number(options?.retryAfterSec);
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
      this.retryAfterSec = Math.ceil(retryAfterSec);
    }
  }
}

export function formatEmailCodeRateLimitMessage(retryAfterSec = 0) {
  const sec = Number.isFinite(Number(retryAfterSec)) ? Math.ceil(Number(retryAfterSec)) : 0;
  if (sec >= 60) {
    const minutes = Math.ceil(sec / 60);
    return `验证码发送过于频繁，请约 ${minutes} 分钟后重试`;
  }
  if (sec > 0) {
    return `验证码发送过于频繁，请 ${sec} 秒后重试`;
  }
  return '验证码发送过于频繁，请稍后重试';
}

/**
 * 支持只读预检（check）与实际扣减（consume）分离的滑窗配额器：
 * 避免找回密码 404 未注册或人机校验未通过时误烧实际发信配额，同时返回精确剩余等待秒数。
 */
export function createEmailCodeQuotaLimiter({
  windowMs,
  max,
  maxBuckets = 10_000,
  now = () => Date.now(),
}) {
  const buckets = new Map();
  let lastSweepAt = 0;

  function sweep(currentNow) {
    if (currentNow - lastSweepAt < windowMs) return;
    lastSweepAt = currentNow;
    for (const [bucketKey, value] of buckets) {
      if (value.resetAt <= currentNow) buckets.delete(bucketKey);
    }
  }

  function readActiveBucket(key, currentNow) {
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= currentNow) {
      if (bucket) buckets.delete(key);
      return null;
    }
    return bucket;
  }

  function check(key) {
    const currentNow = now();
    sweep(currentNow);
    const bucket = readActiveBucket(key, currentNow);
    if (!bucket || bucket.count < max) {
      return { allowed: true, retryAfterSec: 0 };
    }
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - currentNow) / 1000)),
    };
  }

  function consume(key) {
    const currentNow = now();
    sweep(currentNow);
    const bucket = readActiveBucket(key, currentNow);
    if (!bucket) {
      if (buckets.size >= maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
      buckets.set(key, { count: 1, resetAt: currentNow + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (bucket.count >= max) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - currentNow) / 1000)),
      };
    }
    bucket.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  }

  return { check, consume };
}

async function readCooldownRetryAfterSec(store, cooldownKey) {
  if (typeof store?.ttl !== 'function') return EMAIL_CODE_RESEND_INTERVAL_SEC;
  try {
    const remaining = Number(await store.ttl(cooldownKey));
    if (Number.isFinite(remaining) && remaining > 0) return Math.ceil(remaining);
  } catch {
    // 读取冷却剩余秒数失败时回退默认间隔
  }
  return EMAIL_CODE_RESEND_INTERVAL_SEC;
}

export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : '';
}

function validateRegistrationEmail(value) {
  const email = normalizeEmail(value);
  if (!email) throw new AccountAuthError('INVALID_EMAIL', '请输入有效的邮箱地址', 400);
  if (!REGISTRATION_EMAIL_DOMAINS.has(email.split('@')[1])) {
    throw new AccountAuthError(
      'EMAIL_DOMAIN_NOT_ALLOWED',
      '注册仅支持 QQ、163、Gmail、Outlook 等常见公共邮箱，不支持自定义域名或企业邮箱',
      400,
    );
  }
  return email;
}

export function validatePassword(value) {
  const password = typeof value === 'string' ? value : String(value ?? '');
  if (password.length < 8 || password.length > 128) return false;
  return true;
}

function normalizeAccountId(value) {
  const id = String(value ?? '').trim();
  return /^acct_[a-zA-Z0-9_-]{16,64}$/u.test(id) ? id : '';
}

function normalizeRoomUserId(value) {
  const id = String(value ?? '').trim();
  return /^[a-zA-Z0-9_-]{8,64}$/u.test(id) ? id : '';
}

function accountKey(userId) {
  return `${ACCOUNT_KEY_PREFIX}${userId}`;
}

function roomIdentityKey(userId) {
  return `${ROOM_IDENTITY_PREFIX}${userId}`;
}

function accountRoomIdentityKey(accountId) {
  return `${ROOM_IDENTITY_ACCOUNT_PREFIX}${accountId}`;
}

function emailHash(email) {
  return createHash('sha256').update(email).digest('hex');
}

function emailIndexKey(email) {
  return `${EMAIL_INDEX_PREFIX}${emailHash(email)}`;
}

function normalizeExternalProvider(value) {
  const provider = String(value ?? '').trim().toLowerCase();
  return EXTERNAL_IDENTITY_PROVIDERS.has(provider) ? provider : '';
}

function normalizeIdentitySubject(value) {
  const subject = String(value ?? '').trim();
  return subject && subject.length <= 256 ? subject : '';
}

function identityIndexKey(provider, subject) {
  const normalizedProvider = normalizeExternalProvider(provider);
  const normalizedSubject = normalizeIdentitySubject(subject);
  if (!normalizedProvider || !normalizedSubject) return '';
  const digest = createHash('sha256').update(normalizedSubject).digest('hex');
  return `${IDENTITY_INDEX_PREFIX}${normalizedProvider}:${digest}`;
}

function emailCodeKey(email, purpose = 'register') {
  return `${EMAIL_CODE_PREFIX}${purpose === 'register' ? '' : `${purpose}:`}${emailHash(email)}`;
}

function emailCodeAttemptsKey(email, purpose = 'register') {
  return `${EMAIL_CODE_ATTEMPTS_PREFIX}${purpose === 'register' ? '' : `${purpose}:`}${emailHash(email)}`;
}

function emailCodeCooldownKey(email, purpose = 'register') {
  return `${EMAIL_CODE_COOLDOWN_PREFIX}${purpose === 'register' ? '' : `${purpose}:`}${emailHash(email)}`;
}

function createAccountId(randomId = () => randomBytes(24).toString('base64url')) {
  return `${ACCOUNT_ID_PREFIX}${randomId()}`;
}

function createVerificationCode(randomInt = () => randomBytes(4).readUInt32BE(0)) {
  return String(randomInt() % 1_000_000).padStart(6, '0');
}

function hashVerificationCode(email, code, purpose = 'register') {
  return createHmac('sha256', CODE_HASH_SECRET)
    .update(`${purpose === 'register' ? '' : `${purpose}:`}${email}:${code}`)
    .digest('hex');
}

function safeEqualText(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const normalized = typeof password === 'string' ? password : String(password ?? '');
  const derived = await scrypt(normalized, salt, PASSWORD_KEY_LENGTH, PASSWORD_SCRYPT_OPTIONS);
  return { salt, hash: Buffer.from(derived).toString('hex') };
}

export async function verifyPassword(password, record) {
  if (!record?.salt || !record?.hash) return false;
  try {
    const derived = await scrypt(
      typeof password === 'string' ? password : String(password ?? ''),
      String(record.salt),
      PASSWORD_KEY_LENGTH,
      PASSWORD_SCRYPT_OPTIONS,
    );
    return safeEqualText(Buffer.from(derived).toString('hex'), record.hash);
  } catch (error) {
    authLogger.error('邮箱密码校验计算失败', {
      cryptoCode: ['ERR_CRYPTO_OPERATION_FAILED', 'ERR_CRYPTO_INVALID_SCRYPT_PARAMS', 'ERR_CRYPTO_SCRYPT_NOT_SUPPORTED'].includes(error?.code)
        ? error.code : 'UNKNOWN',
    });
    throw new AccountAuthError('ACCOUNT_SERVICE_ERROR', '账户服务暂不可用，请稍后重试', 503, { cause: error });
  }
}

function publicAccount(account) {
  const normalized = normalizeAccountRecord(account);
  if (!normalized) return null;
  return {
    id: normalized.id,
    email: normalized.email,
    emailVerifiedAt: normalized.emailVerifiedAt || null,
    hasPassword: Boolean(normalized.password),
    nickname: String(normalized.nickname || ''),
    ...(normalized.roomUserId ? { roomUserId: normalized.roomUserId } : {}),
    identities: normalized.identities.map((identity) => ({
      provider: identity.provider,
      username: identity.username || '',
      avatarUrl: identity.avatarUrl || '',
      linkedAt: identity.linkedAt || 0,
    })),
    createdAt: normalized.createdAt,
  };
}

function createSmtpTransporter(config = getRuntimeConfig()) {
  const host = String(config?.smtpHost || '').trim();
  if (!host) return null;

  const port = Number(config?.smtpPort);
  const normalizedPort = Number.isInteger(port) && port >= 1 && port <= 65_535 ? port : 587;
  const user = String(config?.smtpUser || '').trim();
  const pass = String(config?.smtpPass || '');

  return nodemailer.createTransport({
    host,
    port: normalizedPort,
    secure: config?.smtpSecure === true || normalizedPort === 465,
    ...(user ? { auth: { user, pass } } : {}),
  });
}

function assertSmtpConfigured(config = getRuntimeConfig()) {
  if (!String(config.smtpHost || '').trim()) {
    throw new AccountAuthError('EMAIL_NOT_CONFIGURED', '邮箱服务未配置，请联系管理员在后台完成 SMTP 设置', 503);
  }

  const from = String(config.smtpFrom || config.smtpUser || '').trim();
  if (!from) {
    throw new AccountAuthError('EMAIL_NOT_CONFIGURED', '邮箱发件人未配置，请联系管理员在后台完成 SMTP 设置', 503);
  }

  return from;
}

const EMAIL_SENT_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function escapeEmailHtml(value) {
  return String(value ?? '')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function normalizeEmailSiteUrl(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return null;
  try {
    const parsed = new URL(text);
    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
      return null;
    }
    return {
      href: parsed.origin,
      host: parsed.host,
    };
  } catch {
    return null;
  }
}

function formatEmailSentTime(sentAt) {
  const date = new Date(Number.isFinite(Number(sentAt)) && Number(sentAt) > 0 ? Number(sentAt) : Date.now());
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = EMAIL_SENT_TIME_FORMATTER.formatToParts(date);
    const pick = (type) => parts.find((part) => part.type === type)?.value || '';
    return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
  } catch {
    return '';
  }
}

const EMAIL_VERIFICATION_TEMPLATES = {
  register: {
    subject: 'OpenMusic 注册验证码',
    badgeText: '注册验证',
    badgeBg: '#fff1f2',
    badgeBorder: '#fecdd3',
    badgeColor: '#e11d48',
    headline: '欢迎加入 OpenMusic',
    intro: '你正在使用此邮箱注册 OpenMusic 账户，请在页面中输入下方 6 位验证码完成验证。',
    actionLabel: '注册',
    noticeBg: '#f8fafc',
    noticeBorder: '#e2e8f0',
    noticeDot: '#94a3b8',
    noticeTitleColor: '#334155',
    noticeBodyColor: '#64748b',
  },
  bind: {
    subject: 'OpenMusic 绑定邮箱验证码',
    badgeText: '邮箱绑定',
    badgeBg: '#eff6ff',
    badgeBorder: '#bfdbfe',
    badgeColor: '#2563eb',
    headline: '验证你的绑定邮箱',
    intro: '你正在将此邮箱绑定至 OpenMusic 账户，绑定后可用于邮箱密码登录与安全找回。',
    actionLabel: '绑定邮箱',
    noticeBg: '#f8fafc',
    noticeBorder: '#e2e8f0',
    noticeDot: '#60a5fa',
    noticeTitleColor: '#334155',
    noticeBodyColor: '#64748b',
  },
  'password-reset': {
    subject: 'OpenMusic 找回密码验证码',
    badgeText: '安全验证',
    badgeBg: '#fffbeb',
    badgeBorder: '#fde68a',
    badgeColor: '#b45309',
    headline: '重置你的登录密码',
    intro: '我们收到了你的密码找回请求，请在页面中输入下方 6 位验证码继续重置密码。',
    actionLabel: '找回密码',
    noticeBg: '#fffbeb',
    noticeBorder: '#fde68a',
    noticeDot: '#f59e0b',
    noticeTitleColor: '#92400e',
    noticeBodyColor: '#78350f',
  },
};

export function buildEmailVerificationMessage({
  code,
  purpose = 'register',
  ttlSec = EMAIL_CODE_TTL_SEC,
  siteUrl = '',
  sentAt = Date.now(),
}) {
  const tpl = EMAIL_VERIFICATION_TEMPLATES[purpose] || EMAIL_VERIFICATION_TEMPLATES.register;
  const ttlMinutes = Math.max(1, Math.floor((Number(ttlSec) || EMAIL_CODE_TTL_SEC) / 60));
  const safeCodeText = String(code ?? '').trim();
  const safeCodeHtml = escapeEmailHtml(safeCodeText);
  const sentTimeText = formatEmailSentTime(sentAt);
  const site = normalizeEmailSiteUrl(siteUrl);

  const preheaderText = `你的 OpenMusic ${tpl.actionLabel}验证码是 ${safeCodeText}，${ttlMinutes} 分钟内有效，请勿泄露给他人。`;
  const textLines = [
    `你的 OpenMusic ${tpl.actionLabel}验证码是：${safeCodeText}`,
    `验证码 ${ttlMinutes} 分钟内有效，请勿泄露给他人。`,
    '如果不是你本人操作，请直接忽略本邮件，你的账户不会产生任何变更。',
    ...(sentTimeText ? [`发送时间：${sentTimeText}（北京时间）`] : []),
    ...(site ? [`站点地址：${site.href}`] : []),
  ];

  const footerRightHtml = site
    ? `<a href="${escapeEmailHtml(site.href)}" target="_blank" rel="noopener noreferrer" style="color:#64748b;text-decoration:none;font-weight:500;">${escapeEmailHtml(site.host)}</a>`
    : '<span style="color:#94a3b8;">OpenMusic 账户安全中心</span>';

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeEmailHtml(tpl.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#f3f4f6;">
    ${escapeEmailHtml(preheaderText)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background-color:#ffffff;border-radius:18px;border:1px solid #e5e7eb;border-collapse:separate;overflow:hidden;box-shadow:0 12px 32px rgba(15,23,42,0.06);">
          <tr>
            <td style="height:4px;line-height:4px;font-size:0;border-radius:17px 17px 0 0;background-color:#ff4d55;background-image:linear-gradient(90deg,#ff4d55 0%,#ff756b 55%,#fb7185 100%);">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 32px 26px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td valign="middle" style="padding-right:12px;">
                          <table role="presentation" width="38" height="38" cellpadding="0" cellspacing="0" border="0" style="width:38px;height:38px;border-radius:50%;background-color:#18181b;background-image:radial-gradient(circle at 35% 30%,#3f3f46 0%,#18181b 68%);">
                            <tr>
                              <td align="center" valign="middle" style="font-size:0;line-height:0;">
                                <span style="display:inline-block;width:4px;height:4px;border-radius:50%;background-color:#ffffff;border:5px solid #ff4d55;box-sizing:content-box;"></span>
                              </td>
                            </tr>
                          </table>
                        </td>
                        <td valign="middle">
                          <div style="font-size:17px;font-weight:700;color:#111827;letter-spacing:-0.02em;line-height:1.2;">OpenMusic</div>
                          <div style="font-size:12px;color:#6b7280;margin-top:2px;line-height:1.2;">一起听歌 · 实时同步点歌房</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;line-height:1.2;background-color:${tpl.badgeBg};border:1px solid ${tpl.badgeBorder};color:${tpl.badgeColor};white-space:nowrap;">${escapeEmailHtml(tpl.badgeText)}</span>
                  </td>
                </tr>
              </table>

              <div style="height:1px;background-color:#f1f5f9;margin:22px 0 24px 0;font-size:0;line-height:0;">&nbsp;</div>

              <h1 style="margin:0 0 10px 0;font-size:21px;font-weight:700;color:#0f172a;letter-spacing:-0.01em;line-height:1.35;">${escapeEmailHtml(tpl.headline)}</h1>
              <p style="margin:0 0 22px 0;font-size:14px;line-height:1.7;color:#475569;">${escapeEmailHtml(tpl.intro)}</p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;background-image:linear-gradient(180deg,#fffafb 0%,#f8fafc 100%);border:1px solid #eceef2;border-radius:14px;">
                <tr>
                  <td align="center" style="padding:22px 20px 20px 20px;">
                    <div style="font-size:12px;font-weight:500;color:#64748b;letter-spacing:0.06em;margin-bottom:12px;">本次${escapeEmailHtml(tpl.actionLabel)}验证码（双击可全选复制）</div>
                    <div style="font-family:ui-monospace,'SFMono-Regular',Menlo,Monaco,Consolas,'Liberation Mono',monospace;font-size:36px;font-weight:700;letter-spacing:10px;padding-left:10px;line-height:1.25;color:#0f172a;">${safeCodeHtml}</div>
                    <div style="margin-top:14px;">
                      <span style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:#ffffff;border:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.3;">
                        <span style="color:#ff4d55;font-weight:600;">${ttlMinutes} 分钟</span> 内有效 · 仅限本次验证使用
                      </span>
                    </div>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;background-color:${tpl.noticeBg};border-radius:12px;border:1px solid ${tpl.noticeBorder};">
                <tr>
                  <td style="padding:13px 15px;">
                    <div style="font-size:12px;font-weight:600;color:${tpl.noticeTitleColor};margin-bottom:5px;line-height:1.4;">
                      <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background-color:${tpl.noticeDot};vertical-align:middle;margin-right:6px;"></span><span style="vertical-align:middle;">安全提示</span>
                    </div>
                    <div style="font-size:12px;line-height:1.65;color:${tpl.noticeBodyColor};">
                      请勿将此验证码泄露给任何人，工作人员绝不会向你索要验证码。如非你本人发起此操作，请直接忽略本邮件，你的账户不会产生任何变更。
                    </div>
                  </td>
                </tr>
              </table>

              <div style="height:1px;background-color:#f1f5f9;margin:24px 0 16px 0;font-size:0;line-height:0;">&nbsp;</div>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;color:#94a3b8;line-height:1.5;">
                <tr>
                  <td align="left" valign="middle">${sentTimeText ? `发送于 ${escapeEmailHtml(sentTimeText)}（北京时间）` : 'OpenMusic'}</td>
                  <td align="right" valign="middle">${footerRightHtml}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;margin-top:14px;">
          <tr>
            <td align="center" style="font-size:11px;line-height:1.6;color:#9ca3af;">
              此邮件由 OpenMusic 系统自动发送，请勿直接回复。
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject: tpl.subject,
    text: textLines.join('\n'),
    html,
  };
}

async function sendRegistrationCodeBySmtp({ email, code, purpose = 'register' }) {
  const config = getRuntimeConfig();
  const from = assertSmtpConfigured(config);
  const transporter = createSmtpTransporter(config);
  const mail = buildEmailVerificationMessage({
    code,
    purpose,
    ttlSec: EMAIL_CODE_TTL_SEC,
    siteUrl: config.seoCanonicalUrl,
  });
  try {
    await transporter.sendMail({
      from,
      to: email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
    emailLogger.info('验证码邮件已提交 SMTP', { purpose, emailHash: emailHash(email).slice(0, 16) });
  } catch (error) {
    emailLogger.warn('验证码邮件提交 SMTP 失败', {
      purpose,
      emailHash: emailHash(email).slice(0, 16),
      smtpCode: ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EENVELOPE', 'EMESSAGE', 'EDNS'].includes(error?.code) ? error.code : 'UNKNOWN',
      smtpStatus: Number.isInteger(error?.responseCode) ? error.responseCode : null,
    });
    throw new AccountAuthError('EMAIL_SEND_FAILED', '验证码发送失败，请稍后重试', 502, { cause: error });
  }
}

function ensureStore(getStore, isStoreReady) {
  if (!isStoreReady()) {
    throw new AccountAuthError('REDIS_UNAVAILABLE', '账户服务暂不可用，请稍后重试', 503);
  }
  const store = getStore();
  if (!store) {
    throw new AccountAuthError('REDIS_UNAVAILABLE', '账户服务暂不可用，请稍后重试', 503);
  }
  return store;
}

function parseStoredJson(raw) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function normalizeIdentityRecord(identity) {
  if (!identity || typeof identity !== 'object') return null;
  const provider = String(identity.provider || '').trim().toLowerCase();
  if (provider === 'email') {
    const subject = normalizeEmail(identity.subject);
    if (!subject) return null;
    return {
      provider,
      subject,
      linkedAt: Number(identity.linkedAt || identity.createdAt) || 0,
    };
  }
  const normalizedProvider = normalizeExternalProvider(provider);
  const subject = normalizeIdentitySubject(identity.subject);
  if (!normalizedProvider || !subject) return null;
  return {
    provider: normalizedProvider,
    subject,
    username: String(identity.username || '').trim().slice(0, 128),
    avatarUrl: String(identity.avatarUrl || '').trim().slice(0, 2048),
    linkedAt: Number(identity.linkedAt || identity.createdAt) || 0,
  };
}

function normalizeAccountRecord(account) {
  if (!account || typeof account !== 'object' || account.deletedAt) return null;
  const identities = Array.isArray(account.identities)
    ? account.identities.map(normalizeIdentityRecord).filter(Boolean)
    : [];
  const email = normalizeEmail(account.email);
  if (email && !identities.some((identity) => identity.provider === 'email')) {
    identities.unshift({
      provider: 'email',
      subject: email,
      linkedAt: Number(account.emailVerifiedAt || account.createdAt) || 0,
    });
  }
  return { ...account, email: email || null, identities };
}

function createExternalIdentity(provider, subject, profile, linkedAt) {
  return {
    provider,
    subject,
    username: String(profile?.username || '').trim().slice(0, 128),
    avatarUrl: String(profile?.avatarUrl || '').trim().slice(0, 2048),
    linkedAt,
  };
}

function loginMethodCount(account) {
  const externalCount = account.identities.filter((identity) => identity.provider !== 'email').length;
  return (account.password ? 1 : 0) + externalCount;
}

export function createAccountAuthService({
  getStore = getRedisClient,
  isStoreReady = isRedisEnabled,
  sendCode = sendRegistrationCodeBySmtp,
  now = () => Date.now(),
  randomId,
  randomInt,
  roomRandomId = () => randomBytes(18).toString('base64url'),
} = {}) {
  const createId = () => createAccountId(randomId);
  const createCode = () => createVerificationCode(randomInt);

  async function getAccountById(userId) {
    const id = normalizeAccountId(userId);
    if (!id) return null;
    const store = ensureStore(getStore, isStoreReady);
    try {
      return normalizeAccountRecord(parseStoredJson(await store.get(accountKey(id))));
    } catch (error) {
      if (error instanceof AccountAuthError) throw error;
      throw new AccountAuthError('REDIS_UNAVAILABLE', '账户存储暂不可用，请稍后重试', 503);
    }
  }

  async function updateNickname(userId, value, { initializeOnly = false } = {}) {
    const id = normalizeAccountId(userId);
    if (!id) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
    const store = ensureStore(getStore, isStoreReady);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const currentRaw = await store.get(accountKey(id));
      const account = normalizeAccountRecord(parseStoredJson(currentRaw));
      if (!account) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
      // 旧设备缓存和重连请求只能补齐昵称，不能覆盖账户中已有的昵称
      if (initializeOnly && account.nickname) return account;
      if (typeof value !== 'string' || value.length > 200 || !value.trim()) {
        throw new AccountAuthError('INVALID_NICKNAME', '请输入有效的昵称', 400);
      }
      const nickname = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value.trim())]
        .slice(0, 20).map(item => item.segment).join('');
      if (isReservedBotNickname(nickname)) {
        throw new AccountAuthError('INVALID_NICKNAME', '该昵称已被系统保留，请换一个', 400);
      }
      if (account.nickname === nickname) return account;
      const nextAccount = { ...account, nickname, updatedAt: now() };
      const saved = Number(await evalRedisScript(store,
        `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end `
          + `redis.call('SET', KEYS[1], ARGV[2]) return 1`,
        { keys: [accountKey(id)], arguments: [currentRaw, JSON.stringify(nextAccount)] },
      ));
      if (saved === 1) return nextAccount;
    }
    throw new AccountAuthError('ACCOUNT_UPDATE_CONFLICT', '账户状态已变化，请重试', 409);
  }

  async function getRoomIdentityOwnerAccountId(userId) {
    const roomUserId = normalizeRoomUserId(userId);
    if (!roomUserId) return null;
    const store = ensureStore(getStore, isStoreReady);
    const rawOwnerId = String(await store.get(roomIdentityKey(roomUserId)).catch((error) => {
      if (error instanceof AccountAuthError) throw error;
      throw new AccountAuthError('REDIS_UNAVAILABLE', '账户存储暂不可用，请稍后重试', 503);
    }) || '').trim();
    if (!rawOwnerId) return null;
    const ownerId = normalizeAccountId(rawOwnerId);
    if (!ownerId) {
      throw new AccountAuthError('ROOM_IDENTITY_CONFLICT', '账户身份数据异常，请联系管理员', 503);
    }
    return ownerId;
  }

  async function requestEmailRegistrationCode({ email: rawEmail } = {}) {
    const email = validateRegistrationEmail(rawEmail);
    const store = ensureStore(getStore, isStoreReady);

    const existing = await store.get(emailIndexKey(email));
    if (existing) throw new AccountAuthError('EMAIL_ALREADY_REGISTERED', '该邮箱已注册，请直接登录', 409);

    const cooldownKey = emailCodeCooldownKey(email);
    const cooldown = await store.set(
      cooldownKey,
      '1',
      { NX: true, EX: EMAIL_CODE_RESEND_INTERVAL_SEC },
    );
    if (cooldown !== 'OK') {
      const retryAfterSec = await readCooldownRetryAfterSec(store, cooldownKey);
      throw new AccountAuthError(
        'EMAIL_CODE_RATE_LIMITED',
        formatEmailCodeRateLimitMessage(retryAfterSec),
        429,
        { retryAfterSec },
      );
    }

    const code = createCode();
    const record = {
      digest: hashVerificationCode(email, code),
      createdAt: now(),
    };

    try {
      await store.set(emailCodeKey(email), JSON.stringify(record), { EX: EMAIL_CODE_TTL_SEC });
      await store.set(emailCodeAttemptsKey(email), '0', { EX: EMAIL_CODE_TTL_SEC });
      await sendCode({ email, code });
    } catch (error) {
      await store.del(emailCodeKey(email));
      await store.del(emailCodeAttemptsKey(email));
      await store.del(emailCodeCooldownKey(email));
      throw error;
    }

    return { expiresInSec: EMAIL_CODE_TTL_SEC, resendAfterSec: EMAIL_CODE_RESEND_INTERVAL_SEC };
  }

  async function verifyEmailCode(store, email, code, purpose = 'register') {
    const key = emailCodeKey(email, purpose);
    const attemptsKey = emailCodeAttemptsKey(email, purpose);
    const recordRaw = await store.get(key);
    const record = parseStoredJson(recordRaw);
    if (!record || !Number.isFinite(Number(record.createdAt))
      || now() - Number(record.createdAt) >= EMAIL_CODE_TTL_SEC * 1000) {
      throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    }

    const attempts = Number(await store.incr(attemptsKey));
    if (attempts > EMAIL_CODE_MAX_ATTEMPTS) {
      throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    }

    const expected = hashVerificationCode(email, code, purpose);
    if (!safeEqualText(expected, record.digest)) {
      throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    }

    return { codeKey: key, attemptsKey, record, recordRaw };
  }

  async function requestPasswordResetCode({ email: rawEmail } = {}) {
    const email = normalizeEmail(rawEmail);
    if (!email) throw new AccountAuthError('INVALID_EMAIL', '请输入有效的邮箱地址', 400);
    const store = ensureStore(getStore, isStoreReady);
    if (sendCode === sendRegistrationCodeBySmtp) assertSmtpConfigured();
    const id = await store.get(emailIndexKey(email));
    const account = id ? await getAccountById(id) : null;
    if (!account || account.email !== email || !account.password || !account.emailVerifiedAt) {
      const reason = !account ? 'account_missing' : account.email !== email ? 'email_mismatch' : !account.password ? 'password_missing' : 'email_unverified';
      emailLogger.info('找回密码请求未满足发信条件', {
        emailHash: emailHash(email).slice(0, 16),
        reason,
      });
      throw new AccountAuthError('EMAIL_NOT_REGISTERED', '该邮箱未注册', 404);
    }
    const purpose = 'password-reset';
    const cooldownKey = emailCodeCooldownKey(email, purpose);
    const cooldown = await store.set(cooldownKey, '1', { NX: true, EX: EMAIL_CODE_RESEND_INTERVAL_SEC });
    if (cooldown !== 'OK') {
      const retryAfterSec = await readCooldownRetryAfterSec(store, cooldownKey);
      throw new AccountAuthError(
        'EMAIL_CODE_RATE_LIMITED',
        formatEmailCodeRateLimitMessage(retryAfterSec),
        429,
        { retryAfterSec },
      );
    }
    const result = { expiresInSec: EMAIL_CODE_TTL_SEC, resendAfterSec: EMAIL_CODE_RESEND_INTERVAL_SEC };
    const codeKey = emailCodeKey(email, purpose);
    const attemptsKey = emailCodeAttemptsKey(email, purpose);
    const code = createCode();
    try {
      await store.set(codeKey, JSON.stringify({
        digest: hashVerificationCode(email, code, purpose), createdAt: now(), accountId: account.id,
      }), { EX: EMAIL_CODE_TTL_SEC });
      await store.set(attemptsKey, '0', { EX: EMAIL_CODE_TTL_SEC });
      await sendCode({ email, code, purpose });
    } catch (error) {
      await store.del(codeKey);
      await store.del(attemptsKey);
      await store.del(cooldownKey);
      throw error;
    }
    return { ...result, deliveryOutcome: 'smtp_accepted' };
  }

  async function resetPasswordWithEmail({ email: rawEmail, password, code } = {}) {
    const email = normalizeEmail(rawEmail);
    if (!email) throw new AccountAuthError('INVALID_EMAIL', '请输入有效的邮箱地址', 400);
    if (typeof password !== 'string' || !validatePassword(password)) throw new AccountAuthError('INVALID_PASSWORD', '密码长度需为 8–128 位', 400);
    const verificationCode = String(code ?? '').trim();
    const invalidCode = () => new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    if (!/^\d{6}$/u.test(verificationCode)) throw invalidCode();
    const store = ensureStore(getStore, isStoreReady);
    const verified = await verifyEmailCode(store, email, verificationCode, 'password-reset');
    const id = await store.get(emailIndexKey(email));
    if (!normalizeAccountId(id) || id !== verified.record.accountId) throw invalidCode();
    const passwordRecord = await hashPassword(password);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const currentRaw = await store.get(accountKey(id));
      const account = normalizeAccountRecord(parseStoredJson(currentRaw));
      if (!account || account.email !== email || !account.password || !account.emailVerifiedAt) throw invalidCode();
      const next = { ...account, password: passwordRecord, updatedAt: now() };
      // 密码写入、验证码消费与已有会话撤销一次完成，并发重放只能成功一次
      const saved = Number(await evalRedisScript(store, `
        if redis.call('GET', KEYS[1]) ~= ARGV[1] then return -1 end
        if redis.call('GET', KEYS[3]) ~= ARGV[3] then return -1 end
        if tonumber(redis.call('GET', KEYS[4]) or '0') > 5 then return -1 end
        if redis.call('GET', KEYS[2]) ~= ARGV[2] then return 0 end
        local sessions = redis.call('ZRANGE', KEYS[5], 0, -1)
        redis.call('SET', KEYS[2], ARGV[4])
        redis.call('DEL', KEYS[3], KEYS[4])
        for _, sid in ipairs(sessions) do
          redis.call('DEL', ARGV[5] .. 'family:' .. sid, ARGV[5] .. 'grace:' .. sid,
            ARGV[5] .. 'spent:' .. sid, ARGV[5] .. 'proof:' .. sid,
            ARGV[5] .. 'activity:' .. sid, ARGV[5] .. 'network:' .. sid)
          redis.call('PUBLISH', ARGV[6], 'session:' .. sid)
        end
        redis.call('DEL', KEYS[5])
        return 1
      `, {
        keys: [emailIndexKey(email), accountKey(id), verified.codeKey, verified.attemptsKey,
          `${ACCOUNT_TOKEN_KEY_PREFIX}sessions:${id}`],
        arguments: [id, currentRaw, verified.recordRaw, JSON.stringify(next), ACCOUNT_TOKEN_KEY_PREFIX,
          riskChallengeChannel(store)],
      }));
      if (saved === -1) throw invalidCode();
      if (saved === 1) return { ok: true };
    }
    throw new AccountAuthError('ACCOUNT_UPDATE_CONFLICT', '账户状态已变化，请重试', 409);
  }

  async function registerWithEmail({ email: rawEmail, password, code } = {}) {
    const email = validateRegistrationEmail(rawEmail);
    if (!validatePassword(password)) {
      throw new AccountAuthError('INVALID_PASSWORD', '密码长度需为 8–128 位', 400);
    }
    const verificationCode = String(code ?? '').trim();
    if (!/^\d{6}$/u.test(verificationCode)) {
      throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    }

    const store = ensureStore(getStore, isStoreReady);
    const verificationKeys = await verifyEmailCode(store, email, verificationCode);
    const existing = await store.get(emailIndexKey(email));
    if (existing) throw new AccountAuthError('EMAIL_ALREADY_REGISTERED', '该邮箱已注册，请直接登录', 409);

    const id = createId();
    const passwordRecord = await hashPassword(password);
    const createdAt = now();
    const account = {
      id,
      email,
      emailVerifiedAt: createdAt,
      password: passwordRecord,
      identities: [{ provider: 'email', subject: email, linkedAt: createdAt }],
      createdAt,
      updatedAt: createdAt,
    };

    // Redis Lua 保证“邮箱索引 + 账户记录”一次性写入，避免并发注册留下半成品。
    const result = await evalRedisScript(store,
      `if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end `
        + `redis.call('SET', KEYS[1], ARGV[1]) `
        + `redis.call('SET', KEYS[2], ARGV[2]) `
        + `return 1`,
      {
        keys: [emailIndexKey(email), accountKey(id)],
        arguments: [id, JSON.stringify(account)],
      },
    );
    if (Number(result) !== 1) {
      throw new AccountAuthError('EMAIL_ALREADY_REGISTERED', '该邮箱已注册，请直接登录', 409);
    }

    await store.del(verificationKeys.codeKey);
    await store.del(verificationKeys.attemptsKey);

    return account;
  }

  async function requestEmailBindCode(userId, { email: rawEmail } = {}) {
    const id = normalizeAccountId(userId);
    if (!id) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
    const email = validateRegistrationEmail(rawEmail);
    const store = ensureStore(getStore, isStoreReady);

    const account = await getAccountById(id);
    if (!account) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
    if (account.email || account.password) {
      throw new AccountAuthError('EMAIL_ALREADY_BOUND', '当前账户已绑定邮箱与密码', 409);
    }

    const existing = await store.get(emailIndexKey(email));
    if (existing) throw new AccountAuthError('EMAIL_ALREADY_REGISTERED', '该邮箱已被其他账户使用', 409);

    const purpose = 'bind';
    const cooldownKey = emailCodeCooldownKey(email, purpose);
    const cooldown = await store.set(cooldownKey, '1', { NX: true, EX: EMAIL_CODE_RESEND_INTERVAL_SEC });
    if (cooldown !== 'OK') {
      const retryAfterSec = await readCooldownRetryAfterSec(store, cooldownKey);
      throw new AccountAuthError(
        'EMAIL_CODE_RATE_LIMITED',
        formatEmailCodeRateLimitMessage(retryAfterSec),
        429,
        { retryAfterSec },
      );
    }

    const codeKey = emailCodeKey(email, purpose);
    const attemptsKey = emailCodeAttemptsKey(email, purpose);
    const code = createCode();
    try {
      await store.set(codeKey, JSON.stringify({
        digest: hashVerificationCode(email, code, purpose),
        createdAt: now(),
        accountId: account.id,
      }), { EX: EMAIL_CODE_TTL_SEC });
      await store.set(attemptsKey, '0', { EX: EMAIL_CODE_TTL_SEC });
      await sendCode({ email, code, purpose });
    } catch (error) {
      await store.del(codeKey);
      await store.del(attemptsKey);
      await store.del(cooldownKey);
      throw error;
    }

    return { expiresInSec: EMAIL_CODE_TTL_SEC, resendAfterSec: EMAIL_CODE_RESEND_INTERVAL_SEC };
  }

  async function bindEmailWithPassword(userId, { email: rawEmail, password, code } = {}) {
    const id = normalizeAccountId(userId);
    if (!id) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
    const email = validateRegistrationEmail(rawEmail);
    if (!validatePassword(password)) {
      throw new AccountAuthError('INVALID_PASSWORD', '密码长度需为 8–128 位', 400);
    }
    const verificationCode = String(code ?? '').trim();
    if (!/^\d{6}$/u.test(verificationCode)) {
      throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    }

    const store = ensureStore(getStore, isStoreReady);
    const verified = await verifyEmailCode(store, email, verificationCode, 'bind');
    if (verified.record.accountId && verified.record.accountId !== id) {
      throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
    }
    const passwordRecord = await hashPassword(password);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const currentRaw = await store.get(accountKey(id));
      const account = normalizeAccountRecord(parseStoredJson(currentRaw));
      if (!account) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
      if (account.email || account.password) {
        throw new AccountAuthError('EMAIL_ALREADY_BOUND', '当前账户已绑定邮箱与密码', 409);
      }
      const existingOwner = await store.get(emailIndexKey(email));
      if (existingOwner && existingOwner !== id) {
        throw new AccountAuthError('EMAIL_ALREADY_REGISTERED', '该邮箱已被其他账户使用', 409);
      }

      const linkedAt = now();
      const nextAccount = {
        ...account,
        email,
        emailVerifiedAt: linkedAt,
        password: passwordRecord,
        identities: [
          { provider: 'email', subject: email, linkedAt },
          ...account.identities.filter((item) => item.provider !== 'email'),
        ],
        updatedAt: linkedAt,
      };

      const saved = Number(await evalRedisScript(store, `
        local owner = redis.call('GET', KEYS[1])
        if owner and owner ~= ARGV[1] then return -1 end
        if redis.call('GET', KEYS[3]) ~= ARGV[3] then return -2 end
        if tonumber(redis.call('GET', KEYS[4]) or '0') > 5 then return -2 end
        if redis.call('GET', KEYS[2]) ~= ARGV[2] then return 0 end
        redis.call('SET', KEYS[1], ARGV[1])
        redis.call('SET', KEYS[2], ARGV[4])
        redis.call('DEL', KEYS[3], KEYS[4])
        return 1
      `, {
        keys: [emailIndexKey(email), accountKey(id), verified.codeKey, verified.attemptsKey],
        arguments: [id, currentRaw, verified.recordRaw, JSON.stringify(nextAccount)],
      }));
      if (saved === -1) {
        throw new AccountAuthError('EMAIL_ALREADY_REGISTERED', '该邮箱已被其他账户使用', 409);
      }
      if (saved === -2) {
        throw new AccountAuthError('INVALID_EMAIL_CODE', '验证码无效或已过期', 400);
      }
      if (saved === 1) return nextAccount;
    }

    throw new AccountAuthError('ACCOUNT_UPDATE_CONFLICT', '账户状态已变化，请重试', 409);
  }

  async function loginWithEmail({ email: rawEmail, password } = {}) {
    const email = normalizeEmail(rawEmail);
    if (!email || typeof password !== 'string' || password.length === 0) {
      throw new AccountAuthError('AUTH_INVALID', '邮箱或密码错误', 401);
    }
    const store = ensureStore(getStore, isStoreReady);
    const id = await store.get(emailIndexKey(email));
    const account = id ? parseStoredJson(await store.get(accountKey(id))) : null;
    const valid = Boolean(account) && await verifyPassword(password, account.password);
    if (!valid) {
      authLogger.info('邮箱登录校验未通过', {
        emailHash: emailHash(email).slice(0, 16),
        reason: !account ? 'account_missing' : !account.password ? 'password_missing' : 'password_mismatch',
      });
      throw new AccountAuthError('AUTH_INVALID', '邮箱或密码错误', 401);
    }
    return account;
  }

  async function loginOrRegisterExternalIdentity({ provider: rawProvider, subject: rawSubject, profile } = {}) {
    const provider = normalizeExternalProvider(rawProvider);
    const subject = normalizeIdentitySubject(rawSubject);
    if (!provider || !subject) {
      throw new AccountAuthError('INVALID_IDENTITY', '第三方身份无效', 400);
    }
    const store = ensureStore(getStore, isStoreReady);
    const indexKey = identityIndexKey(provider, subject);
    const existingId = await store.get(indexKey);
    if (existingId) {
      const existingAccount = await getAccountById(existingId);
      if (!existingAccount) {
        throw new AccountAuthError('IDENTITY_DATA_INVALID', '第三方身份数据异常，请联系管理员', 503);
      }
      return { account: existingAccount, created: false };
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const id = createId();
      const createdAt = now();
      const account = {
        id,
        email: null,
        emailVerifiedAt: null,
        password: null,
        identities: [createExternalIdentity(provider, subject, profile, createdAt)],
        createdAt,
        updatedAt: createdAt,
      };
      const result = await evalRedisScript(store,
        `local existing = redis.call('GET', KEYS[1]) `
          + `if existing then return existing end `
          + `if redis.call('EXISTS', KEYS[2]) == 1 then return '__ACCOUNT_ID_COLLISION__' end `
          + `redis.call('SET', KEYS[1], ARGV[1]) `
          + `redis.call('SET', KEYS[2], ARGV[2]) `
          + `return ARGV[1]`,
        {
          keys: [indexKey, accountKey(id)],
          arguments: [id, JSON.stringify(account)],
        },
      );
      if (result === '__ACCOUNT_ID_COLLISION__') continue;
      if (result !== id) {
        const racedAccount = await getAccountById(result);
        if (!racedAccount) {
          throw new AccountAuthError('IDENTITY_DATA_INVALID', '第三方身份数据异常，请联系管理员', 503);
        }
        return { account: racedAccount, created: false };
      }
      return { account, created: true };
    }
    throw new AccountAuthError('ACCOUNT_CREATE_FAILED', '账户创建失败，请稍后重试', 503);
  }

  async function bindExternalIdentity(userId, { provider: rawProvider, subject: rawSubject, profile } = {}) {
    const id = normalizeAccountId(userId);
    const provider = normalizeExternalProvider(rawProvider);
    const subject = normalizeIdentitySubject(rawSubject);
    if (!id || !provider || !subject) {
      throw new AccountAuthError('INVALID_IDENTITY', '第三方身份无效', 400);
    }
    const store = ensureStore(getStore, isStoreReady);
    const indexKey = identityIndexKey(provider, subject);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const currentRaw = await store.get(accountKey(id));
      const account = normalizeAccountRecord(parseStoredJson(currentRaw));
      if (!account) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
      const currentProviderIdentity = account.identities.find((identity) => identity.provider === provider);
      if (currentProviderIdentity && currentProviderIdentity.subject !== subject) {
        throw new AccountAuthError('PROVIDER_ALREADY_BOUND', '该账户已绑定同类型的其他身份，请先解绑', 409);
      }
      const ownerId = await store.get(indexKey);
      if (ownerId && ownerId !== id) {
        throw new AccountAuthError('IDENTITY_ALREADY_BOUND', '该第三方身份已被其他账户绑定', 409);
      }

      const linkedAt = now();
      const nextIdentity = createExternalIdentity(provider, subject, profile, linkedAt);
      const identities = account.identities.filter((identity) => identity.provider !== provider);
      const nextAccount = {
        ...account,
        identities: [...identities, nextIdentity],
        updatedAt: linkedAt,
      };
      const result = Number(await evalRedisScript(store,
        `local owner = redis.call('GET', KEYS[1]) `
          + `if owner and owner ~= ARGV[1] then return -1 end `
          + `if redis.call('GET', KEYS[2]) ~= ARGV[2] then return -2 end `
          + `redis.call('SET', KEYS[1], ARGV[1]) `
          + `redis.call('SET', KEYS[2], ARGV[3]) `
          + `return 1`,
        {
          keys: [indexKey, accountKey(id)],
          arguments: [id, currentRaw, JSON.stringify(nextAccount)],
        },
      ));
      if (result === -1) {
        throw new AccountAuthError('IDENTITY_ALREADY_BOUND', '该第三方身份已被其他账户绑定', 409);
      }
      if (result === -2) continue;
      if (result === 1) return nextAccount;
    }
    throw new AccountAuthError('ACCOUNT_UPDATE_CONFLICT', '账户状态已变化，请重试', 409);
  }

  /**
   * 为账户绑定稳定的房间身份。首次登录优先继承当前游客 userId；
   * 若该身份已属于其他账户，则为账户生成新的身份，避免跨账户串号。
   */
  async function ensureRoomUserId(userId, candidateUserId = '') {
    const id = normalizeAccountId(userId);
    if (!id) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
    const store = ensureStore(getStore, isStoreReady);
    const candidate = normalizeRoomUserId(candidateUserId);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const currentRaw = await store.get(accountKey(id));
      const account = normalizeAccountRecord(parseStoredJson(currentRaw));
      if (!account) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);

      const existing = normalizeRoomUserId(account.roomUserId);
      if (existing) {
        const reverseOwner = await store.get(roomIdentityKey(existing));
        if (reverseOwner && reverseOwner !== id) {
          throw new AccountAuthError('ROOM_IDENTITY_CONFLICT', '账户身份数据异常，请联系管理员', 503);
        }
        if (!reverseOwner) {
          const claimed = await store.set(roomIdentityKey(existing), id, { NX: true });
          if (claimed !== 'OK') {
            const owner = await store.get(roomIdentityKey(existing));
            if (owner && owner !== id) {
              throw new AccountAuthError('ROOM_IDENTITY_CONFLICT', '账户身份数据异常，请联系管理员', 503);
            }
          }
        }
        await store.set(accountRoomIdentityKey(id), existing);
        return existing;
      }

      let roomUserId = candidate;
      if (!roomUserId || (await store.get(roomIdentityKey(roomUserId))) !== null) {
        roomUserId = normalizeRoomUserId(roomRandomId());
      }
      if (!roomUserId) {
        throw new AccountAuthError('ROOM_IDENTITY_CREATE_FAILED', '房间身份创建失败，请稍后重试', 503);
      }

      const updatedAt = now();
      const nextAccount = {
        ...account,
        roomUserId,
        updatedAt,
      };
      const result = Number(await evalRedisScript(store,
        `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return -1 end `
          + `local owner = redis.call('GET', KEYS[2]) `
          + `if owner and owner ~= ARGV[2] then return -2 end `
          + `redis.call('SET', KEYS[2], ARGV[2]) `
          + `redis.call('SET', KEYS[3], ARGV[4]) `
          + `redis.call('SET', KEYS[1], ARGV[3]) `
          + `return 1`,
        {
          keys: [accountKey(id), roomIdentityKey(roomUserId), accountRoomIdentityKey(id)],
          arguments: [currentRaw, id, JSON.stringify(nextAccount), roomUserId],
        },
      ));
      if (result === 1) return roomUserId;
      if (result === -2) continue;
    }

    throw new AccountAuthError('ACCOUNT_UPDATE_CONFLICT', '账户状态已变化，请重试', 409);
  }

  async function unbindExternalIdentity(userId, rawProvider) {
    const id = normalizeAccountId(userId);
    const provider = normalizeExternalProvider(rawProvider);
    if (!id || !provider) throw new AccountAuthError('INVALID_IDENTITY', '第三方身份无效', 400);
    const store = ensureStore(getStore, isStoreReady);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const currentRaw = await store.get(accountKey(id));
      const account = normalizeAccountRecord(parseStoredJson(currentRaw));
      if (!account) throw new AccountAuthError('ACCOUNT_NOT_FOUND', '账户不存在', 404);
      const identity = account.identities.find((item) => item.provider === provider);
      if (!identity) throw new AccountAuthError('IDENTITY_NOT_BOUND', '该登录方式尚未绑定', 404);
      if (loginMethodCount(account) <= 1) {
        throw new AccountAuthError('LAST_LOGIN_METHOD', '请至少保留一种可用的登录方式', 409);
      }

      const indexKey = identityIndexKey(provider, identity.subject);
      const updatedAt = now();
      const nextAccount = {
        ...account,
        identities: account.identities.filter((item) => item.provider !== provider),
        updatedAt,
      };
      const result = Number(await evalRedisScript(store,
        `local owner = redis.call('GET', KEYS[1]) `
          + `if owner and owner ~= ARGV[1] then return -1 end `
          + `if redis.call('GET', KEYS[2]) ~= ARGV[2] then return -2 end `
          + `redis.call('DEL', KEYS[1]) `
          + `redis.call('SET', KEYS[2], ARGV[3]) `
          + `return 1`,
        {
          keys: [indexKey, accountKey(id)],
          arguments: [id, currentRaw, JSON.stringify(nextAccount)],
        },
      ));
      if (result === -1) {
        throw new AccountAuthError('IDENTITY_OWNERSHIP_MISMATCH', '身份归属异常，无法解绑', 409);
      }
      if (result === -2) continue;
      if (result === 1) return nextAccount;
    }
    throw new AccountAuthError('ACCOUNT_UPDATE_CONFLICT', '账户状态已变化，请重试', 409);
  }

  const tokens = createAccountTokenService({
    getStore: () => ensureStore(getStore, isStoreReady),
    getAccount: getAccountById,
    now,
    authorizeRefresh: (account) => riskControl.sessionStatus(account.id),
  });

  return {
    getAccountById,
    updateNickname,
    getRoomIdentityOwnerAccountId,
    requestEmailRegistrationCode,
    requestEmailBindCode,
    bindEmailWithPassword,
    requestPasswordResetCode,
    resetPasswordWithEmail,
    registerWithEmail,
    loginWithEmail,
    loginOrRegisterExternalIdentity,
    bindExternalIdentity,
    ensureRoomUserId,
    unbindExternalIdentity,
    listSessions: tokens.listSessions,
    revokeSessionById: tokens.revokeSessionById,
    verifyDeviceRequest: tokens.verifyRequest,
    createSession: tokens.issue,
    resolveSession: tokens.resolve,
    inspectSession: tokens.inspect,
    inspectExpiredSession: tokens.inspectExpired,
    inspectRefreshSession: tokens.inspectRefresh,
    refreshSession: tokens.refresh,
    revokeSession: tokens.revoke,
    bindDeviceKey: tokens.bindDeviceKey,
    publicAccount,
  };
}

const defaultService = createAccountAuthService();

export const requestEmailRegistrationCode = defaultService.requestEmailRegistrationCode;
export const requestEmailBindCode = defaultService.requestEmailBindCode;
export const bindEmailWithPassword = defaultService.bindEmailWithPassword;
export const requestPasswordResetCode = defaultService.requestPasswordResetCode;
export const resetPasswordWithEmail = defaultService.resetPasswordWithEmail;
export const registerWithEmail = defaultService.registerWithEmail;
export const loginWithEmail = defaultService.loginWithEmail;
export const loginOrRegisterExternalIdentity = defaultService.loginOrRegisterExternalIdentity;
export const bindExternalIdentity = defaultService.bindExternalIdentity;
export const ensureRoomUserId = defaultService.ensureRoomUserId;
export const updateAccountNickname = defaultService.updateNickname;
export const getRoomIdentityOwnerAccountId = defaultService.getRoomIdentityOwnerAccountId;
export const unbindExternalIdentity = defaultService.unbindExternalIdentity;
export const createAccountSession = defaultService.createSession;
export const resolveAccountSession = defaultService.resolveSession;
export const inspectAccountSession = defaultService.inspectSession;
export const inspectExpiredAccountSession = defaultService.inspectExpiredSession;
export const inspectAccountRefreshSession = defaultService.inspectRefreshSession;
export const refreshAccountSession = defaultService.refreshSession;
export const revokeAccountSession = defaultService.revokeSession;
export { publicAccount };

export const verifyAccountDeviceRequest = defaultService.verifyDeviceRequest;
export const bindAccountDeviceKey = defaultService.bindDeviceKey;

export const listAccountSessions = defaultService.listSessions;
export const revokeAccountSessionById = defaultService.revokeSessionById;
