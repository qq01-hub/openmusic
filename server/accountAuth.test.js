import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEmailVerificationMessage,
  createAccountAuthService,
  createEmailCodeQuotaLimiter,
  formatEmailCodeRateLimitMessage,
} from './accountAuth.js';

function createReadStore(entries = []) {
  const values = new Map(entries);
  return { get: async (key) => values.get(key) ?? null };
}

test('按房间身份反查账户所有者，不能把会话过期的账户身份当游客', async () => {
  const ownerId = 'acct_aaaaaaaaaaaaaaaa';
  const service = createAccountAuthService({
    getStore: () => createReadStore([
      ['openmusic:account:room-identity:account_room_123', ownerId],
    ]),
    isStoreReady: () => true,
  });

  assert.equal(await service.getRoomIdentityOwnerAccountId('account_room_123'), ownerId);
  assert.equal(await service.getRoomIdentityOwnerAccountId('guest_room_123'), null);
});

function createMemoryAuthStore() {
  const values = new Map();
  const ttls = new Map();
  return {
    get: async (key) => values.get(key) ?? null,
    set: async (key, value, options = {}) => {
      if (options?.NX && values.has(key)) return null;
      values.set(key, String(value));
      if (Number.isFinite(Number(options?.EX)) && Number(options.EX) > 0) {
        ttls.set(key, Math.ceil(Number(options.EX)));
      }
      return 'OK';
    },
    ttl: async (key) => (values.has(key) ? (ttls.get(key) ?? -1) : -2),
    setTtl: (key, sec) => { ttls.set(key, sec); },
    del: async (key) => {
      const keys = Array.isArray(key) ? key : [key];
      let removed = 0;
      for (const item of keys) {
        ttls.delete(item);
        if (values.delete(item)) removed += 1;
      }
      return removed;
    },
    incr: async (key) => {
      const next = Number(values.get(key) || '0') + 1;
      values.set(key, String(next));
      return next;
    },
    eval: async (script, { keys = [], arguments: args = [] } = {}) => {
      if (script.includes('__ACCOUNT_ID_COLLISION__')) {
        const existing = values.get(keys[0]);
        if (existing) return existing;
        if (values.has(keys[1])) return '__ACCOUNT_ID_COLLISION__';
        values.set(keys[0], args[0]);
        values.set(keys[1], args[1]);
        return args[0];
      }
      if (script.includes('if redis.call(\'EXISTS\', KEYS[1]) == 1 then return 0 end')) {
        if (values.has(keys[0])) return 0;
        values.set(keys[0], args[0]);
        values.set(keys[1], args[1]);
        return 1;
      }
      if (script.includes('if tonumber(redis.call(\'GET\', KEYS[4]) or \'0\') > 5 then return -2 end')) {
        const owner = values.get(keys[0]);
        if (owner && owner !== args[0]) return -1;
        if (values.get(keys[2]) !== args[2]) return -2;
        if (Number(values.get(keys[3]) || '0') > 5) return -2;
        if (values.get(keys[1]) !== args[1]) return 0;
        values.set(keys[0], args[0]);
        values.set(keys[1], args[3]);
        values.delete(keys[2]);
        values.delete(keys[3]);
        return 1;
      }
      if (script.includes('redis.call(\'DEL\', KEYS[1])')) {
        const owner = values.get(keys[0]);
        if (owner && owner !== args[0]) return -1;
        if (values.get(keys[1]) !== args[1]) return -2;
        values.delete(keys[0]);
        values.set(keys[1], args[2]);
        return 1;
      }
      throw new Error(`Unexpected script: ${script}`);
    },
  };
}

test('第三方登录创建的账户可后补绑定邮箱与密码，并支持使用绑定邮箱登录或解绑第三方身份', async () => {
  const store = createMemoryAuthStore();
  const sentCodes = [];
  let idCounter = 0;
  const service = createAccountAuthService({
    getStore: () => store,
    isStoreReady: () => true,
    sendCode: async (payload) => { sentCodes.push(payload); },
    randomId: () => `test_account_${String(++idCounter).padStart(8, '0')}`,
    randomInt: () => 123456,
  });

  const { account: wechatAccount, created } = await service.loginOrRegisterExternalIdentity({
    provider: 'wechat',
    subject: 'wx_filehelper_user_1',
    profile: { username: '微信用户' },
  });
  assert.equal(created, true);
  assert.equal(service.publicAccount(wechatAccount).hasPassword, false);
  assert.equal(service.publicAccount(wechatAccount).email, null);

  await service.requestEmailBindCode(wechatAccount.id, { email: 'binduser@qq.com' });
  assert.equal(sentCodes.length, 1);
  assert.equal(sentCodes[0].purpose, 'bind');
  assert.equal(sentCodes[0].code, '123456');

  const { account: otherAccount } = await service.loginOrRegisterExternalIdentity({
    provider: 'github',
    subject: 'gh_user_2',
    profile: { username: 'gh2' },
  });
  await assert.rejects(
    () => service.bindEmailWithPassword(otherAccount.id, {
      email: 'binduser@qq.com',
      password: 'Password123!',
      code: '123456',
    }),
    (err) => err?.code === 'INVALID_EMAIL_CODE',
  );

  const bound = await service.bindEmailWithPassword(wechatAccount.id, {
    email: 'binduser@qq.com',
    password: 'Password123!',
    code: '123456',
  });
  const publicBound = service.publicAccount(bound);
  assert.equal(publicBound.email, 'binduser@qq.com');
  assert.equal(publicBound.hasPassword, true);
  assert.equal(publicBound.identities.length, 2);

  await assert.rejects(
    () => service.requestEmailBindCode(wechatAccount.id, { email: 'another@qq.com' }),
    (err) => err?.code === 'EMAIL_ALREADY_BOUND',
  );
  await assert.rejects(
    () => service.requestEmailBindCode(otherAccount.id, { email: 'binduser@qq.com' }),
    (err) => err?.code === 'EMAIL_ALREADY_REGISTERED',
  );

  const loggedIn = await service.loginWithEmail({
    email: 'binduser@qq.com',
    password: 'Password123!',
  });
  assert.equal(loggedIn.id, wechatAccount.id);

  const afterUnbind = await service.unbindExternalIdentity(wechatAccount.id, 'wechat');
  assert.equal(service.publicAccount(afterUnbind).identities.length, 1);
  assert.equal(service.publicAccount(afterUnbind).identities[0].provider, 'email');

  await assert.rejects(
    () => service.requestPasswordResetCode({ email: 'not_registered@qq.com' }),
    (err) => err?.code === 'EMAIL_NOT_REGISTERED' && err?.message === '该邮箱未注册' && err?.status === 404,
  );
});

test('发码配额器：预检不消耗配额、按用途隔离且 429 返回精确剩余秒数', () => {
  let clock = 1_000_000;
  const limiter = createEmailCodeQuotaLimiter({
    windowMs: 10 * 60_000,
    max: 3,
    now: () => clock,
  });
  const registerKey = 'account-email-code:register:123456@qq.com';
  const resetKey = 'account-email-code:password-reset:123456@qq.com';

  // 1) check 只读不扣配额
  assert.deepEqual(limiter.check(registerKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.check(registerKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.check(registerKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.check(registerKey), { allowed: true, retryAfterSec: 0 });

  // 2) 注册发码消耗 1 次，找回密码失败未 consume 或在独立桶均不得挤占注册配额
  assert.deepEqual(limiter.consume(registerKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.consume(resetKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.consume(resetKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.consume(resetKey), { allowed: true, retryAfterSec: 0 });
  assert.equal(limiter.check(resetKey).allowed, false);
  assert.equal(limiter.check(registerKey).allowed, true);

  // 3) 注册再消费 2 次达到上限 3/3，随后 check 与 consume 均拒绝并返回精确剩余秒数
  clock += 30_000;
  assert.equal(limiter.consume(registerKey).allowed, true);
  assert.equal(limiter.consume(registerKey).allowed, true);
  const blocked = limiter.check(registerKey);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 570);
  assert.equal(formatEmailCodeRateLimitMessage(blocked.retryAfterSec), '验证码发送过于频繁，请约 10 分钟后重试');
  assert.equal(formatEmailCodeRateLimitMessage(42), '验证码发送过于频繁，请 42 秒后重试');

  // 4) 10 分钟窗口结束后自动重置
  clock += 570_000;
  assert.deepEqual(limiter.check(registerKey), { allowed: true, retryAfterSec: 0 });
  assert.deepEqual(limiter.consume(registerKey), { allowed: true, retryAfterSec: 0 });
});

test('邮箱注册发码冷却返回剩余等待秒数，且完整注册-登录链路不受找回密码 404 干扰', async () => {
  const store = createMemoryAuthStore();
  const sent = [];
  let seq = 0;
  const service = createAccountAuthService({
    getStore: () => store,
    isStoreReady: () => true,
    sendCode: async (payload) => { sent.push(payload); },
    randomId: () => `reg_user_${String(++seq).padStart(12, '0')}`,
    randomInt: () => 654321,
  });

  // 首次发送注册验证码成功
  const res = await service.requestEmailRegistrationCode({ email: '123456@qq.com' });
  assert.equal(res.resendAfterSec, 60);
  assert.equal(sent.length, 1);

  // 未注册邮箱反复尝试找回密码仅返回 404，不影响原有注册验证码有效性
  await assert.rejects(
    () => service.requestPasswordResetCode({ email: '123456@qq.com' }),
    (err) => err?.code === 'EMAIL_NOT_REGISTERED' && err?.status === 404,
  );

  // 冷却期内再次请求注册发码返回 429 并透传 Redis 剩余秒数
  await assert.rejects(
    () => service.requestEmailRegistrationCode({ email: '123456@qq.com' }),
    (err) => err?.code === 'EMAIL_CODE_RATE_LIMITED' && err?.status === 429 && err?.retryAfterSec === 60,
  );

  // 使用之前发出的注册验证码依然可以顺利完成注册并登录
  const created = await service.registerWithEmail({
    email: '123456@qq.com',
    password: 'Password123!',
    code: '654321',
  });
  assert.equal(created.email, '123456@qq.com');

  const loggedIn = await service.loginWithEmail({
    email: '123456@qq.com',
    password: 'Password123!',
  });
  assert.equal(loggedIn.id, created.id);
});

test('验证码邮件模板生成包含 HTML 与纯文本双格式，并严格转义和过滤非法站点链接', () => {
  const sentAt = Date.parse('2026-12-12T00:08:00+08:00');
  const reg = buildEmailVerificationMessage({
    code: '849201',
    purpose: 'register',
    ttlSec: 600,
    siteUrl: 'https://music.qqovo.cn/room/abc',
    sentAt,
  });
  assert.equal(reg.subject, 'OpenMusic 注册验证码');
  assert.match(reg.text, /849201/);
  assert.match(reg.text, /10 分钟内有效/);
  assert.match(reg.text, /2026-12-12 00:08（北京时间）/);
  assert.match(reg.html, /<!DOCTYPE html>/i);
  assert.match(reg.html, />849201</);
  assert.match(reg.html, /注册验证/);
  assert.match(reg.html, /https:\/\/music\.qqovo\.cn/);
  assert.match(reg.html, /2026-12-12 00:08（北京时间）/);

  const bind = buildEmailVerificationMessage({
    code: '330192',
    purpose: 'bind',
    ttlSec: 600,
    siteUrl: '',
    sentAt,
  });
  assert.equal(bind.subject, 'OpenMusic 绑定邮箱验证码');
  assert.match(bind.html, /邮箱绑定/);
  assert.match(bind.html, /OpenMusic 账户安全中心/);

  const reset = buildEmailVerificationMessage({
    code: '<script>alert(1)</script>',
    purpose: 'password-reset',
    ttlSec: 300,
    siteUrl: 'javascript:alert(1)',
    sentAt,
  });
  assert.equal(reset.subject, 'OpenMusic 找回密码验证码');
  assert.match(reset.html, /安全验证/);
  assert.match(reset.html, /5 分钟/);
  assert.doesNotMatch(reset.html, /<script>/i);
  assert.match(reset.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(reset.html, /javascript:/i);
});
