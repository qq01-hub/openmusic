import { createHash, randomBytes } from 'node:crypto';
import { evalRedisScript } from './redisScripts.js';
import { sanitizeReturnPath } from './oauthProvider.js';

export const OAUTH_CLIENT_SCHEME = 'openmusic';
export const OAUTH_CLIENT_TYPES = new Set(['app', 'desktop']);
export const OAUTH_CLIENT_PROVIDERS = new Set(['github', 'linuxdo']);
export const OAUTH_CLIENT_PURPOSES = new Set(['account-login', 'account-bind', 'bind', 'recover']);

const CLIENT_OAUTH_STATE_TTL_SEC = 600;
const CLIENT_OAUTH_HANDOFF_TTL_SEC = 180;
const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

const CONSUME_CLIENT_STATE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
redis.call('DEL', KEYS[1])
return raw
`;

const CONSUME_CLIENT_HANDOFF_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return nil end
local prefix = ARGV[1] .. '\\n'
if string.sub(raw, 1, #prefix) ~= prefix then return 0 end
redis.call('DEL', KEYS[1])
return string.sub(raw, #prefix + 1)
`;

function sha256Hex(value) {
  return createHash('sha256').update(String(value || '')).digest('hex');
}

function clientOAuthStateKey(provider, state) {
  return `openmusic:account:oauth-client-state:${provider}:${sha256Hex(state)}`;
}

function clientOAuthHandoffKey(provider, ticket) {
  return `openmusic:account:oauth-client-handoff:${provider}:${sha256Hex(ticket)}`;
}

export function normalizeOAuthClientType(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  return OAUTH_CLIENT_TYPES.has(value) ? value : 'web';
}

export function isNativeOAuthClient(clientType) {
  return OAUTH_CLIENT_TYPES.has(String(clientType || '').trim().toLowerCase());
}

export function isValidOpaqueOAuthToken(value) {
  return typeof value === 'string' && OPAQUE_TOKEN_PATTERN.test(value);
}

export function buildClientOAuthCallbackUrl({ provider, ticket, purpose = '' }) {
  if (!OAUTH_CLIENT_PROVIDERS.has(provider)) {
    throw new Error('Unsupported OAuth provider');
  }
  if (!isValidOpaqueOAuthToken(ticket)) {
    throw new Error('Invalid OAuth handoff ticket');
  }
  const params = new URLSearchParams({
    provider,
    ticket,
  });
  if (OAUTH_CLIENT_PURPOSES.has(purpose)) {
    params.set('purpose', purpose);
  }
  return `${OAUTH_CLIENT_SCHEME}://auth/callback?${params.toString()}`;
}

export async function saveClientOAuthState(store, {
  provider,
  state,
  challengeToken,
  client,
  purpose,
  returnPath,
}) {
  if (!store || !OAUTH_CLIENT_PROVIDERS.has(provider) || !isNativeOAuthClient(client)) {
    throw new Error('Invalid client OAuth state arguments');
  }
  if (typeof state !== 'string' || !state || state.length > 4096 || !isValidOpaqueOAuthToken(challengeToken)) {
    throw new Error('Invalid client OAuth state token');
  }
  const record = {
    challengeHash: sha256Hex(challengeToken),
    client,
    purpose: OAUTH_CLIENT_PURPOSES.has(purpose) ? purpose : 'bind',
    returnPath: sanitizeReturnPath(returnPath),
    createdAt: Date.now(),
  };
  const saved = await store.set(
    clientOAuthStateKey(provider, state),
    JSON.stringify(record),
    { NX: true, EX: CLIENT_OAUTH_STATE_TTL_SEC },
  );
  if (saved !== 'OK') {
    throw new Error('Client OAuth state not saved');
  }
  return record;
}

export async function consumeClientOAuthState(store, { provider, state }) {
  if (!store || !OAUTH_CLIENT_PROVIDERS.has(provider) || typeof state !== 'string' || !state || state.length > 4096) {
    return null;
  }
  const raw = await evalRedisScript(store, CONSUME_CLIENT_STATE_SCRIPT, {
    keys: [clientOAuthStateKey(provider, state)],
    arguments: [],
  });
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.challengeHash !== 'string' || !/^[a-f0-9]{64}$/u.test(parsed.challengeHash)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function issueClientOAuthHandoff(store, {
  provider,
  challengeHash,
  client,
  purpose,
  returnPath,
  outcome = 'ok',
  reason = '',
  profile = null,
  accountId = '',
  userId = '',
  roomId = '',
  deviceKey = null,
}) {
  if (!store || !OAUTH_CLIENT_PROVIDERS.has(provider) || !isNativeOAuthClient(client) || !OAUTH_CLIENT_PURPOSES.has(purpose)) {
    throw new Error('Invalid client OAuth handoff arguments');
  }
  if (typeof challengeHash !== 'string' || !/^[a-f0-9]{64}$/u.test(challengeHash)) {
    throw new Error('Invalid client OAuth challenge hash');
  }
  const ticket = randomBytes(32).toString('base64url');
  const payload = {
    provider,
    client,
    purpose,
    returnPath: sanitizeReturnPath(returnPath),
    outcome: outcome === 'ok' ? 'ok' : 'error',
    reason: typeof reason === 'string' ? reason.slice(0, 64) : '',
    profile: profile && typeof profile === 'object'
      ? {
          id: String(profile.id || '').slice(0, 128),
          username: String(profile.username || '').slice(0, 128),
          avatarUrl: String(profile.avatarUrl || '').slice(0, 1024),
        }
      : null,
    accountId: String(accountId || '').slice(0, 128),
    userId: String(userId || '').slice(0, 128),
    roomId: String(roomId || '').trim().toUpperCase().slice(0, 16),
    deviceKey: deviceKey && typeof deviceKey === 'object' ? deviceKey : null,
    issuedAt: Date.now(),
  };
  const storedValue = `${challengeHash}\n${JSON.stringify(payload)}`;
  const saved = await store.set(
    clientOAuthHandoffKey(provider, ticket),
    storedValue,
    { NX: true, EX: CLIENT_OAUTH_HANDOFF_TTL_SEC },
  );
  if (saved !== 'OK') {
    throw new Error('Client OAuth handoff not saved');
  }
  return ticket;
}

/**
 * 原子核验客户端挑战 Cookie 并消费一次性票据。
 * 返回 { status: 'ok', handoff } | { status: 'mismatch' } | { status: 'missing' }
 */
export async function consumeClientOAuthHandoff(store, { provider, ticket, challengeToken }) {
  if (!store || !OAUTH_CLIENT_PROVIDERS.has(provider) || !isValidOpaqueOAuthToken(ticket) || !isValidOpaqueOAuthToken(challengeToken)) {
    return { status: 'missing' };
  }
  const result = await evalRedisScript(store, CONSUME_CLIENT_HANDOFF_SCRIPT, {
    keys: [clientOAuthHandoffKey(provider, ticket)],
    arguments: [sha256Hex(challengeToken)],
  });
  if (result === null || result === undefined) {
    return { status: 'missing' };
  }
  if (result === 0 || result === '0') {
    return { status: 'mismatch' };
  }
  if (typeof result !== 'string' || !result) {
    return { status: 'missing' };
  }
  try {
    const handoff = JSON.parse(result);
    if (!handoff || typeof handoff !== 'object' || handoff.provider !== provider || !OAUTH_CLIENT_PURPOSES.has(handoff.purpose)) {
      return { status: 'missing' };
    }
    return { status: 'ok', handoff };
  } catch {
    return { status: 'missing' };
  }
}

function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderClientOAuthHandoffPage({
  provider,
  client,
  deepLinkUrl,
  outcome = 'ok',
  nonce = randomBytes(16).toString('base64'),
}) {
  const providerLabel = provider === 'github' ? 'GitHub' : 'Linux.do';
  const clientLabel = client === 'desktop' ? 'OpenMusic 桌面端' : 'OpenMusic 客户端';
  const ok = outcome === 'ok';
  const heading = ok ? `${providerLabel} 授权完成` : `${providerLabel} 授权未完成`;
  const subtitle = ok
    ? `正在返回 ${clientLabel} 完成登录，请稍候…`
    : `正在返回 ${clientLabel} 显示结果…`;
  const escapedHref = escapeHtml(deepLinkUrl);
  const safeJsonHref = JSON.stringify(deepLinkUrl).replaceAll('<', '\\u003c');
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/>
<meta name="referrer" content="no-referrer"/>
<title>${escapeHtml(heading)} - OpenMusic</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: radial-gradient(circle at top, #23161b 0%, #0d0d10 60%);
    color: #f4f4f5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  .card {
    width: 100%;
    max-width: 400px;
    padding: 28px 24px;
    border-radius: 20px;
    background: rgba(24, 24, 29, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.1);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    text-align: center;
  }
  .badge {
    width: 48px;
    height: 48px;
    margin: 0 auto 16px;
    border-radius: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 22px;
    font-weight: 700;
    background: ${ok ? 'rgba(236, 65, 65, 0.16)' : 'rgba(245, 158, 11, 0.16)'};
    color: ${ok ? '#fb7185' : '#fbbf24'};
    border: 1px solid ${ok ? 'rgba(236, 65, 65, 0.35)' : 'rgba(245, 158, 11, 0.35)'};
  }
  h1 { margin: 0 0 10px; font-size: 20px; font-weight: 600; }
  p { margin: 0 0 22px; font-size: 14px; line-height: 1.6; color: rgba(255, 255, 255, 0.72); }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 46px;
    padding: 0 18px;
    border-radius: 12px;
    background: #ec4141;
    color: #fff;
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
    transition: opacity .15s ease;
  }
  .btn:hover { opacity: 0.9; }
  .hint {
    margin-top: 16px;
    margin-bottom: 0;
    font-size: 12px;
    color: rgba(255, 255, 255, 0.48);
  }
</style>
</head>
<body>
  <main class="card">
    <div class="badge">${ok ? '✓' : '!'}</div>
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(subtitle)}</p>
    <a class="btn" id="open-client-link" href="${escapedHref}">返回 ${escapeHtml(clientLabel)}</a>
    <p class="hint">如果浏览器未自动唤起，请点击上方按钮；完成后可关闭本页面。</p>
  </main>
  <script nonce="${escapeHtml(nonce)}">
    (function () {
      var target = ${safeJsonHref};
      try { window.location.href = target; } catch (e) {}
    })();
  </script>
</body>
</html>`;
  return {
    html,
    csp: `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
}
