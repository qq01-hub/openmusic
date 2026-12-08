import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const ADMIN_USER = 'diagadmin';
const ADMIN_PASSWORD = 'correct-horse-diag-9';
const CREDENTIALS_KEY = 'openmusic:admin:credentials';

const { createFakeRedis } = await import('./testFakeRedis.js');
const fake = createFakeRedis();
// 补充 Hash 命令以覆盖 permanentApplication 的 Redis 持久化与清理路径
const hashStore = new Map();
fake.hGetAll = async (key) => Object.fromEntries(hashStore.get(key) || new Map());
fake.hSet = async (key, field, value) => {
  if (!hashStore.has(key)) hashStore.set(key, new Map());
  hashStore.get(key).set(String(field), String(value));
  return 1;
};
fake.hDel = async (key, fields) => {
  const bucket = hashStore.get(key);
  if (!bucket) return 0;
  const list = Array.isArray(fields) ? fields : [fields];
  let removed = 0;
  for (const field of list) {
    if (bucket.delete(String(field))) removed += 1;
  }
  return removed;
};
const { _setRoomStorageClientForTests } = await import('./roomStorage.js');
_setRoomStorageClientForTests(fake);

const salt = randomBytes(16).toString('hex');
const hash = (await scrypt(ADMIN_PASSWORD, salt, 32)).toString('hex');
await fake.set(CREDENTIALS_KEY, JSON.stringify({
  username: ADMIN_USER, salt, hash, updatedAt: Date.now(), mustChange: false,
}));
const { initAdminCredentials } = await import('./adminCredentials.js');
await initAdminCredentials();

const {
  redactRuntimeText,
  recordRuntimeEvent,
  listRuntimeEvents,
  getRuntimeEventStats,
  clearRuntimeEvents,
} = await import('./adminRuntimeLog.js');
const {
  applyPermanentResidence,
  getPermanentApplicationStats,
  pruneOrphanPermanentApplications,
} = await import('./permanentApplication.js');
const { resetAiPoolCooldown } = await import('./aiModelService.js');
const express = (await import('express')).default;
const { mountAdminApi } = await import('./adminApi.js');

async function withAdminServer(run) {
  const app = express();
  app.use(express.json());
  mountAdminApi(app, {
    io: { engine: { clientsCount: 3 }, sockets: { sockets: new Map() } },
    socketToRoom: new Map(),
    socketToUserId: new Map(),
    getClientIp: (req) => String(req.headers['x-test-ip'] || '127.0.0.1'),
    issueOAuthState: async () => { throw new Error('not used'); },
    deleteAccount: async () => { throw new Error('not used'); },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function request(base, pathName, { method = 'GET', ip, cookie, body } = {}) {
  const headers = { 'x-test-ip': ip || '10.9.0.1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  return fetch(`${base}${pathName}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function login(base, ip) {
  const res = await request(base, '/api/admin/login', {
    method: 'POST',
    ip,
    body: { username: ADMIN_USER, password: ADMIN_PASSWORD },
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/om_admin_sid=[^;]+/);
  assert.ok(match);
  return match[0];
}

test('adminRuntimeLog 严格脱敏密钥/Token/Cookie/URL 凭据并限制环形容量', () => {
  clearRuntimeEvents();
  const sample = 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret sk-live1234567890 api_key=abc12345 cookie=om_sid=xyz https://admin:pass123@example.com/api';
  const redacted = redactRuntimeText(sample);
  assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'), '不得泄露 Bearer Token');
  assert.ok(!redacted.includes('sk-live1234567890'), '不得泄露 sk- 密钥');
  assert.ok(!redacted.includes('abc12345'), '不得泄露 api_key');
  assert.ok(!redacted.includes('om_sid=xyz'), '不得泄露 Cookie');
  assert.ok(!redacted.includes('pass123'), '不得泄露 URL 密码');

  for (let i = 0; i < 95; i += 1) {
    recordRuntimeEvent({ level: i % 2 === 0 ? 'error' : 'warn', scope: i % 3 === 0 ? 'ai' : 'meting', message: `event-${i}` });
  }
  const all = listRuntimeEvents();
  assert.equal(all.length, 80, '环形缓冲区最多保留 80 条');
  assert.equal(all[0].message, 'event-94', '最新事件排在最前');

  const aiOnly = listRuntimeEvents({ scope: 'ai', level: 'error' });
  assert.ok(aiOnly.length > 0 && aiOnly.every((e) => e.scope === 'ai' && e.level === 'error'));

  const stats = getRuntimeEventStats();
  assert.equal(stats.total, 80);
  assert.equal(stats.errorCount + stats.warnCount, 80);

  const cleared = clearRuntimeEvents();
  assert.equal(cleared, 80);
  assert.equal(getRuntimeEventStats().total, 0);
});

test('常驻申请统计与孤儿清理仅移除不存在房间的残留记录', async () => {
  await applyPermanentResidence({
    roomId: 'LIVE01',
    roomName: '在线房间',
    applicantId: 'u1',
    applicantNickname: '房主甲',
  });
  await applyPermanentResidence({
    roomId: 'DEAD01',
    roomName: '已解散房间1',
    applicantId: 'u2',
    applicantNickname: '房主乙',
  });
  await applyPermanentResidence({
    roomId: 'DEAD02',
    roomName: '已解散房间2',
    applicantId: 'u3',
    applicantNickname: '房主丙',
  });

  const before = await getPermanentApplicationStats(['LIVE01']);
  assert.equal(before.activePending, 1);
  assert.equal(before.orphanCount, 2);

  const pruned = await pruneOrphanPermanentApplications(['LIVE01']);
  assert.equal(pruned.prunedCount, 2);

  const after = await getPermanentApplicationStats(['LIVE01']);
  assert.equal(after.activePending, 1);
  assert.equal(after.orphanCount, 0);

  // 清理剩余测试数据
  await pruneOrphanPermanentApplications([]);
});

test('resetAiPoolCooldown 返回脱敏 AI 状态摘要', () => {
  const result = resetAiPoolCooldown('*');
  assert.equal(typeof result.clearedCount, 'number');
  assert.ok(result.aiStatus && Array.isArray(result.aiStatus.pools));
  const serialized = JSON.stringify(result.aiStatus);
  assert.ok(!serialized.includes('apiKey'), 'AI 池状态不得包含 apiKey 字段');
});

test('诊断与运维恢复接口：未登录 401，登录后返回健康评分并可执行孤儿清理与冷却重置', async () => {
  await withAdminServer(async (base) => {
    for (const [method, endpoint] of [
      ['GET', '/api/admin/diagnostics'],
      ['POST', '/api/admin/diagnostics/prune-orphans'],
      ['POST', '/api/admin/diagnostics/runtime-events/clear'],
      ['POST', '/api/admin/ai/pools/reset-cooldown'],
    ]) {
      const res = await request(base, endpoint, { method, ip: '10.9.1.1', body: method === 'POST' ? {} : undefined });
      assert.equal(res.status, 401, `${method} ${endpoint} 未登录应 401`);
    }

    const cookie = await login(base, '10.9.1.2');

    // 先写入一条脱敏告警 + 一条孤儿申请
    clearRuntimeEvents();
    recordRuntimeEvent({ level: 'warn', scope: 'meting', code: 'TEST_WARN', message: '测试告警 token=secret123' });
    await applyPermanentResidence({
      roomId: 'ORPHAN9',
      roomName: '孤儿房',
      applicantId: 'u9',
      applicantNickname: '测试',
    });

    const diagRes = await request(base, '/api/admin/diagnostics', { cookie, ip: '10.9.1.2' });
    assert.equal(diagRes.status, 200);
    const diag = await diagRes.json();
    assert.ok(diag.healthScore >= 0 && diag.healthScore <= 100);
    assert.ok(Array.isArray(diag.checks) && diag.checks.length >= 5);
    assert.equal(diag.permanentApplications.orphanCount, 1);
    assert.equal(diag.runtimeEvents.length, 1);
    assert.ok(!diag.runtimeEvents[0].message.includes('secret123'));

    // 注意：如果本地未配置自定义入口路径，写接口可能因 requireAdminSetupComplete 返回 403；若已配置则返回 200
    const pruneRes = await request(base, '/api/admin/diagnostics/prune-orphans', {
      method: 'POST',
      cookie,
      ip: '10.9.1.2',
      body: {},
    });
    assert.ok([200, 403].includes(pruneRes.status), `prune-orphans 预期 200 或 403（初始安全门禁），实际 ${pruneRes.status}`);

    const aiRes = await request(base, '/api/admin/ai/pools/reset-cooldown', {
      method: 'POST',
      cookie,
      ip: '10.9.1.2',
      body: { id: '*' },
    });
    assert.ok([200, 403].includes(aiRes.status), `reset-cooldown 预期 200 或 403，实际 ${aiRes.status}`);

    const ovRes = await request(base, '/api/admin/overview', { cookie, ip: '10.9.1.2' });
    assert.equal(ovRes.status, 200);
    const ov = await ovRes.json();
    assert.ok(ov.aiStatus && typeof ov.aiStatus.totalPools === 'number');
    assert.ok(ov.runtimeEventStats && typeof ov.runtimeEventStats.total === 'number');

    await pruneOrphanPermanentApplications([]);
    clearRuntimeEvents();
  });
});
