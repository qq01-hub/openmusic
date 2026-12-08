import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import {
  buildClientOAuthCallbackUrl,
  consumeClientOAuthHandoff,
  consumeClientOAuthState,
  isNativeOAuthClient,
  issueClientOAuthHandoff,
  normalizeOAuthClientType,
  renderClientOAuthHandoffPage,
  saveClientOAuthState,
} from './clientOAuthHandoff.js';
import { isAccountPublicPath } from './accountAccess.js';

const require = createRequire(import.meta.url);
const {
  findOAuthUrlInArgv,
  isOAuthOpenUrl,
  parseOAuthCallbackUrl,
} = require('../electron/oauthCallback.cjs');

function createLuaAwareFakeRedis() {
  const strings = new Map();
  return {
    strings,
    async get(key) {
      return strings.get(key) ?? null;
    },
    async set(key, value, options = {}) {
      if (options.NX && strings.has(key)) return null;
      strings.set(key, String(value));
      return 'OK';
    },
    async del(key) {
      return strings.delete(key) ? 1 : 0;
    },
    async eval(script, { keys = [], arguments: args = [] } = {}) {
      const key = keys[0];
      const raw = strings.get(key);
      if (raw === undefined) return null;
      if (script.includes('string.sub(raw, 1, #prefix)')) {
        const prefix = `${args[0]}\n`;
        if (!raw.startsWith(prefix)) return 0;
        strings.delete(key);
        return raw.slice(prefix.length);
      }
      strings.delete(key);
      return raw;
    },
  };
}

test('客户端 OAuth 类型归一化与深链构造仅携带非敏感一次性票据', () => {
  assert.equal(normalizeOAuthClientType('app'), 'app');
  assert.equal(normalizeOAuthClientType('DESKTOP'), 'desktop');
  assert.equal(normalizeOAuthClientType('web'), 'web');
  assert.equal(normalizeOAuthClientType('evil'), 'web');
  assert.equal(isNativeOAuthClient('app'), true);
  assert.equal(isNativeOAuthClient('desktop'), true);
  assert.equal(isNativeOAuthClient('web'), false);

  const ticket = randomBytes(32).toString('base64url');
  const url = buildClientOAuthCallbackUrl({ provider: 'github', ticket, purpose: 'account-login' });
  const parsed = new URL(url);
  assert.equal(parsed.protocol, 'openmusic:');
  assert.equal(parsed.hostname, 'auth');
  assert.equal(parsed.pathname, '/callback');
  assert.equal(parsed.searchParams.get('provider'), 'github');
  assert.equal(parsed.searchParams.get('purpose'), 'account-login');
  assert.equal(parsed.searchParams.get('ticket'), ticket);

  assert.throws(() => buildClientOAuthCallbackUrl({ provider: 'google', ticket }));
  assert.throws(() => buildClientOAuthCallbackUrl({ provider: 'github', ticket: 'short-ticket' }));
});

test('客户端 OAuth state 与票据交接：绑定挑战 Cookie、防重放、错误 Cookie 不消耗票据', async () => {
  const redis = createLuaAwareFakeRedis();
  const state = 'signed.oauth.state.token';
  const challengeToken = randomBytes(32).toString('base64url');
  const attackerToken = randomBytes(32).toString('base64url');

  await saveClientOAuthState(redis, {
    provider: 'github',
    state,
    challengeToken,
    client: 'app',
    purpose: 'account-login',
    returnPath: '/room/ABC123',
  });

  const consumedState = await consumeClientOAuthState(redis, { provider: 'github', state });
  assert.ok(consumedState);
  assert.equal(consumedState.client, 'app');
  assert.equal(consumedState.challengeHash, createHash('sha256').update(challengeToken).digest('hex'));
  assert.equal(await consumeClientOAuthState(redis, { provider: 'github', state }), null, 'state 只能消费一次');

  const ticket = await issueClientOAuthHandoff(redis, {
    provider: 'github',
    challengeHash: consumedState.challengeHash,
    client: 'app',
    purpose: 'account-login',
    returnPath: '/room/ABC123',
    outcome: 'ok',
    profile: { id: '42', username: 'octocat', avatarUrl: 'https://avatars.githubusercontent.com/u/42' },
  });

  // 持有错误挑战 Cookie 的攻击者尝试窃取票据 -> 被拒绝，且不破坏原票据
  const mismatch = await consumeClientOAuthHandoff(redis, {
    provider: 'github',
    ticket,
    challengeToken: attackerToken,
  });
  assert.equal(mismatch.status, 'mismatch');

  // 原客户端携正确挑战 Cookie 原子消费成功
  const ok = await consumeClientOAuthHandoff(redis, {
    provider: 'github',
    ticket,
    challengeToken,
  });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.handoff.purpose, 'account-login');
  assert.equal(ok.handoff.returnPath, '/room/ABC123');
  assert.equal(ok.handoff.profile.username, 'octocat');

  // 再次重放 -> 已被删除
  const replay = await consumeClientOAuthHandoff(redis, {
    provider: 'github',
    ticket,
    challengeToken,
  });
  assert.equal(replay.status, 'missing');
});

test('客户端 OAuth 回调落地页正确生成 CSP nonce 并转义深链', () => {
  const ticket = randomBytes(32).toString('base64url');
  const deepLinkUrl = buildClientOAuthCallbackUrl({ provider: 'github', ticket, purpose: 'account-login' });
  const { html, csp } = renderClientOAuthHandoffPage({
    provider: 'github',
    client: 'desktop',
    deepLinkUrl,
    outcome: 'ok',
    nonce: 'test-nonce-123',
  });
  assert.ok(csp.includes("script-src 'nonce-test-nonce-123'"));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(html.includes('OpenMusic 桌面端'));
  assert.ok(html.includes(`nonce="test-nonce-123"`));
  assert.ok(html.includes(`ticket=${ticket}`));
  assert.equal(isAccountPublicPath('/api/auth/github/client-exchange', 'POST'), true);
  assert.equal(isAccountPublicPath('/api/auth/linuxdo/client-exchange', 'POST'), true);
});

test('Electron 协议回调解析：接受合法 openmusic:// 回调并拒绝伪造参数', () => {
  const ticket = randomBytes(32).toString('base64url');
  const validUrl = `openmusic://auth/callback?provider=github&purpose=account-login&ticket=${ticket}`;
  const parsed = parseOAuthCallbackUrl(validUrl);
  assert.deepEqual(parsed, { provider: 'github', ticket, purpose: 'account-login' });
  assert.equal(isOAuthOpenUrl('openmusic://auth/open'), true);
  assert.equal(findOAuthUrlInArgv(['OpenMusic.exe', '--flag', validUrl]), validUrl);
  assert.equal(parseOAuthCallbackUrl('https://evil.example/callback?provider=github&ticket=' + ticket), null);
  assert.equal(parseOAuthCallbackUrl('openmusic://auth/callback?provider=github&ticket=bad'), null);
  assert.equal(parseOAuthCallbackUrl('openmusic://other/callback?provider=github&ticket=' + ticket), null);
});
