import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import {
  createAccountTokenService,
  accountTokenSessionId,
  ACCOUNT_ACCESS_TTL_SEC,
  ACCOUNT_REFRESH_GRACE_SEC,
} from './accountTokens.js';
import { CONSUME_DEVICE_PROOF, verifyDeviceProof } from './deviceProof.js';

const USER_ID = 'acct_1234567890abcdef';
const OTHER_USER_ID = 'acct_fedcba0987654321';
const PREFIX = 'test:auth:';
const enc = (value) => `enc(${value})`;
const dec = (value) => (typeof value === 'string' && value.startsWith('enc(') && value.endsWith(')'))
  ? value.slice(4, -1)
  : null;

/**
 * 内存版令牌存储：get/set/del/hExists + eval 垫片。
 * eval 只复刻 issue 的建会话脚本与 refresh 的 ROTATE_SCRIPT 的可观察语义
 * （当前/上一代哈希、宽限期缓存、spent 集合、replay 时整族删除），不连真 Redis。
 */
function createFakeTokenStore() {
  const strings = new Map();
  const hashes = new Map();
  const client = {
    options: { database: 0 },
    strings,
    hashes,
    async get(key) { return strings.get(key) ?? null; },
    async set(key, value) { strings.set(key, String(value)); return 'OK'; },
    async del(...keys) {
      let n = 0;
      for (const key of keys.flat()) {
        if (strings.delete(key) || hashes.delete(key)) n += 1;
      }
      return n;
    },
    async hExists(key, field) { return hashes.get(key)?.has(field) ? 1 : 0; },
    async eval(script, { keys, arguments: args }) {
      if (script.includes('ZREMRANGEBYSCORE')) {
        // issue 建会话：账户不存在/已删返回 -2，已有同 sid 返回 0，否则写入返回 1
        const [familyKey, , accountKey] = keys;
        const accountRaw = strings.get(accountKey);
        if (!accountRaw || JSON.parse(accountRaw).deletedAt) return -2;
        if (strings.has(familyKey)) return 0;
        strings.set(familyKey, args[1]);
        return 1;
      }
      if (script.includes("'replay'")) {
        // ROTATE_SCRIPT 语义复刻
        const [familyKey, graceKey, spentKey, , proofKey, activityKey, networkKey] = keys;
        const raw = strings.get(familyKey);
        if (!raw) return ['invalid'];
        const record = JSON.parse(raw);
        const now = Number(args[0]);
        if (Number(record.expiresAt) <= now) return ['invalid'];
        const previous = record.previousHash === args[1];
        const current = record.refreshHash === args[1];
        if ((current || previous) && Number(record.graceUntil || 0) > now) {
          const cached = strings.get(graceKey);
          if (cached) return ['ok', cached];
        }
        if (!current) {
          if (hashes.get(spentKey)?.has(args[1])) {
            for (const key of [familyKey, graceKey, spentKey, proofKey, activityKey, networkKey]) {
              strings.delete(key);
              hashes.delete(key);
            }
            return ['replay'];
          }
          return ['invalid'];
        }
        if (raw !== args[2]) return ['conflict'];
        if (!hashes.has(spentKey)) hashes.set(spentKey, new Map());
        hashes.get(spentKey).set(args[1], '1');
        strings.set(familyKey, args[3]);
        strings.set(graceKey, args[4]);
        return ['ok', args[4]];
      }
      throw new Error('fake token store: 未实现的 eval 脚本');
    },
  };
  return client;
}

function createHarness() {
  const store = createFakeTokenStore();
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  store.strings.set(`${PREFIX}signing-key`, JSON.stringify({
    version: 1,
    publicKey: publicPem,
    privateKey: enc(privatePem),
  }));
  store.strings.set(`openmusic:account:${USER_ID}`, JSON.stringify({ id: USER_ID }));
  let nowMs = 1_700_000_000_000;
  const accounts = new Map([[USER_ID, { id: USER_ID }]]);
  const service = createAccountTokenService({
    getStore: () => store,
    getAccount: async (id) => accounts.get(id) || null,
    now: () => nowMs,
    prefix: PREFIX,
    encrypt: enc,
    decrypt: dec,
  });
  return {
    store,
    service,
    familyKey: (sid) => `${PREFIX}family:${sid}`,
    advanceMs(ms) { nowMs += ms; },
    async issue() {
      return service.issue(USER_ID, undefined, { allowLegacy: true });
    },
    editRecord(sid, patch) {
      const key = `${PREFIX}family:${sid}`;
      const record = JSON.parse(store.strings.get(key));
      store.strings.set(key, JSON.stringify({ ...record, ...patch }));
    },
  };
}

test('inspect：签发后可验出会话，字段与令牌一致', async () => {
  const h = createHarness();
  const issued = await h.issue();
  const session = await h.service.inspect(issued.accessToken);
  assert.ok(session);
  assert.equal(session.account.id, USER_ID);
  assert.equal(session.sessionId, issued.sessionId);
  assert.equal(accountTokenSessionId(issued.accessToken), issued.sessionId);
  assert.equal(session.expiresAt, issued.expiresAt);
});

test('inspect：签名被篡改的令牌被拒', async () => {
  const h = createHarness();
  const issued = await h.issue();
  const parts = issued.accessToken.split('.');
  const forgedClaims = Buffer.from(JSON.stringify({
    iss: 'openmusic', aud: 'openmusic-account', sub: OTHER_USER_ID,
    sid: issued.sessionId, iat: 1_700_000_000, exp: 1_700_000_000 + ACCOUNT_ACCESS_TTL_SEC,
  })).toString('base64url');
  assert.equal(await h.service.inspect(`${parts[0]}.${forgedClaims}.${parts[2]}`), null);
  assert.equal(await h.service.inspect('not-a-token'), null);
});

test('inspect：access 令牌过期后被拒', async () => {
  const h = createHarness();
  const issued = await h.issue();
  h.advanceMs((ACCOUNT_ACCESS_TTL_SEC + 60) * 1000);
  assert.equal(await h.service.inspect(issued.accessToken), null);
});

test('inspect：会话记录版本不符 / userId 不符 / 记录过期 / 记录缺失均被拒', async () => {
  const h = createHarness();
  const issued = await h.issue();

  h.editRecord(issued.sessionId, { version: 1 });
  assert.equal(await h.service.inspect(issued.accessToken), null, 'version !== 2 应拒绝');

  h.editRecord(issued.sessionId, { version: 2, userId: OTHER_USER_ID });
  assert.equal(await h.service.inspect(issued.accessToken), null, 'userId 与 claims.sub 不符应拒绝');

  h.editRecord(issued.sessionId, { userId: USER_ID, expiresAt: 1_600_000_000 });
  assert.equal(await h.service.inspect(issued.accessToken), null, '记录已过期应拒绝');

  h.store.strings.delete(h.familyKey(issued.sessionId));
  assert.equal(await h.service.inspect(issued.accessToken), null, '记录缺失应拒绝');
});

test('refresh：轮换后新旧令牌更替，宽限期内旧令牌返回同一新对', async () => {
  const h = createHarness();
  const issued = await h.issue();
  const rotated = await h.service.refresh(issued.refreshToken);
  assert.notEqual(rotated.refreshToken, issued.refreshToken);
  assert.equal(rotated.sessionId, issued.sessionId);
  assert.ok(await h.service.inspect(rotated.accessToken), '新 access 应可验');

  const graceReplay = await h.service.refresh(issued.refreshToken);
  assert.equal(graceReplay.refreshToken, rotated.refreshToken, '宽限期内重复提交旧令牌应返回缓存的新对而非判重放');

  h.advanceMs(Math.max(1000, (ACCOUNT_REFRESH_GRACE_SEC - 10) * 1000));
  const lateGraceReplay = await h.service.refresh(issued.refreshToken);
  assert.equal(lateGraceReplay.refreshToken, rotated.refreshToken, '宽限期尾段重传旧刷新令牌仍应命中缓存新对');
});

test('refresh：宽限期后复用旧 refresh 判 replay 并吊销整族会话', async () => {
  const h = createHarness();
  const issued = await h.issue();
  const rotated = await h.service.refresh(issued.refreshToken);

  h.advanceMs((ACCOUNT_REFRESH_GRACE_SEC + 1) * 1000);
  await assert.rejects(
    () => h.service.refresh(issued.refreshToken),
    (err) => err.code === 'ACCOUNT_REFRESH_REUSED',
  );
  assert.equal(await h.service.inspect(rotated.accessToken), null, 'replay 后整族会话应被吊销');
});

test('refresh：格式非法的令牌直接判无效', async () => {
  const h = createHarness();
  await assert.rejects(
    () => h.service.refresh('garbage'),
    (err) => err.code === 'ACCOUNT_REFRESH_INVALID',
  );
});

test('inspectRefresh：access 过期后仍可查验当前有效刷新会话，轮换后旧刷新令牌被拒', async () => {
  const h = createHarness();
  const issued = await h.issue();
  h.advanceMs((ACCOUNT_ACCESS_TTL_SEC + 60) * 1000);
  assert.equal(await h.service.inspect(issued.accessToken), null);

  const inspected = await h.service.inspectRefresh(issued.refreshToken);
  assert.ok(inspected);
  assert.equal(inspected.sessionId, issued.sessionId);
  assert.equal(inspected.account.id, USER_ID);

  const rotated = await h.service.refresh(issued.refreshToken);
  assert.equal(await h.service.inspectRefresh(issued.refreshToken), null, '已轮换的旧 refresh 不得通过只读查验');
  const rotatedInspected = await h.service.inspectRefresh(rotated.refreshToken);
  assert.equal(rotatedInspected?.sessionId, issued.sessionId);
});

test('verifyDeviceProof：非登录会话验签通过但时钟偏差超过 60 秒时返回 ACCOUNT_DEVICE_CLOCK_SKEW，伪造签名仍返回 ACCOUNT_DEVICE_PROOF_REQUIRED', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const expectedKey = publicKey.export({ format: 'jwk' });
  const sid = 'abcdefghijklmnopqrstuvwx';
  const now = 1_700_000_000_000;
  const skewedTs = now - 120_000;
  const nonce = randomBytes(24).toString('base64url');
  const req = { method: 'GET', originalUrl: '/api/meting?server=netease&type=url&id=1', rawBody: Buffer.alloc(0) };
  const digest = createHash('sha256').update(req.rawBody).digest('base64url');
  const message = ['openmusic-device-v1', sid, 'GET', req.originalUrl, digest, skewedTs, nonce].join('\n');
  const sig = sign('sha256', Buffer.from(message), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const validSkewed = Buffer.from(JSON.stringify({ v: 1, sid, ts: skewedTs, nonce, sig })).toString('base64url');

  assert.throws(
    () => verifyDeviceProof(req, validSkewed, expectedKey, sid, now),
    (err) => err.code === 'ACCOUNT_DEVICE_CLOCK_SKEW' && err.status === 401,
  );

  const forgedSig = Buffer.from(JSON.stringify({
    v: 1,
    sid,
    ts: skewedTs,
    nonce,
    sig: randomBytes(64).toString('base64url'),
  })).toString('base64url');
  assert.throws(
    () => verifyDeviceProof(req, forgedSig, expectedKey, sid, now),
    (err) => err.code === 'ACCOUNT_DEVICE_PROOF_REQUIRED' && err.status === 401,
  );
});

test('verifyRequest 对同 /64 临时 IPv6 归并计数不误判会话共享，跨多个 /64 频繁切换正常检出', async () => {
  const h = createHarness();
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const deviceKey = publicKey.export({ format: 'jwk' });
  const issued = await h.service.issue(USER_ID, deviceKey);

  const nonceSets = new Map();
  const networkSets = new Map();
  const capturedCalls = [];
  const originalEval = h.store.eval.bind(h.store);
  h.store.eval = async (script, options) => {
    if (script === CONSUME_DEVICE_PROOF) {
      const [familyKey, proofKey, activityKey, networkKey] = options.keys;
      const [nowRaw, nonce, _expireAt, ip, bucketArg] = options.arguments;
      capturedCalls.push({ ip, bucket: bucketArg });
      if (!h.store.strings.has(familyKey)) return 0;
      if (!nonceSets.has(proofKey)) nonceSets.set(proofKey, new Set());
      if (nonceSets.get(proofKey).has(nonce)) return -1;
      nonceSets.get(proofKey).add(nonce);

      const nowMs = Number(nowRaw);
      const bucket = bucketArg || ip;
      let shared = false;
      if (ip) {
        if (!h.store.hashes.has(activityKey)) h.store.hashes.set(activityKey, new Map());
        const activity = h.store.hashes.get(activityKey);
        const lastIp = activity.get('lastIp') || '';
        let lastBucket = activity.get('lastBucket') || '';
        const seen = Number(activity.get('lastSeenAt') || '0');
        const windowExpired = nowMs - Number(activity.get('windowAt') || '0') >= 600_000;
        if (lastBucket !== bucket || lastIp !== ip || nowMs - seen >= 15_000 || windowExpired) {
          if (windowExpired || !lastBucket) {
            activity.set('windowAt', String(nowMs));
            activity.set('ipChanges', '0');
            networkSets.delete(networkKey);
            lastBucket = '';
          }
          if (lastBucket && lastBucket !== bucket) {
            activity.set('ipChanges', String(Number(activity.get('ipChanges') || '0') + 1));
          }
          if (!networkSets.has(networkKey)) networkSets.set(networkKey, new Map());
          networkSets.get(networkKey).set(bucket, nowMs);
          const count = networkSets.get(networkKey).size;
          const changes = Number(activity.get('ipChanges') || '0');
          activity.set('lastIp', ip);
          activity.set('lastBucket', bucket);
          activity.set('lastSeenAt', String(nowMs));
          activity.set('ipCount', String(count));
          if (count >= 3 && changes >= 6) {
            activity.set('sharedAt', String(nowMs));
            shared = true;
          } else if (Number(activity.get('sharedAt') || '0') >= nowMs - 600_000) {
            shared = true;
          }
        }
      }
      return shared ? 2 : 1;
    }
    return originalEval(script, options);
  };

  let ts = 1_700_000_000_000;
  const signReq = (path) => {
    const nonce = randomBytes(24).toString('base64url');
    const req = { method: 'GET', originalUrl: path, rawBody: Buffer.alloc(0), headers: {} };
    const digest = createHash('sha256').update(req.rawBody).digest('base64url');
    const message = ['openmusic-device-v1', issued.sessionId, 'GET', path, digest, ts, nonce].join('\n');
    const sig = sign('sha256', Buffer.from(message), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    req.headers['x-openmusic-device'] = Buffer.from(JSON.stringify({ v: 1, sid: issued.sessionId, ts, nonce, sig })).toString('base64url');
    return req;
  };

  assert.equal(CONSUME_DEVICE_PROOF.includes("local bucket = (ARGV[5] and ARGV[5] ~= '') and ARGV[5] or ip"), true);
  assert.equal(CONSUME_DEVICE_PROOF.includes("redis.call('HSET', KEYS[3], 'lastIp', ip, 'lastBucket', bucket, 'lastSeenAt', now, 'ipCount', count)"), true);

  // 同 /64 下轮换 8 个不同隐私临时地址，保留完整 lastIp 且不误判共享
  for (let index = 1; index <= 8; index += 1) {
    ts += 1_000;
    h.advanceMs(1_000);
    const rawIp = `2001:0DB8:0001:0002::${index.toString(16)}`;
    const verified = await h.service.verifyRequest(issued.accessToken, signReq(`/api/meting?i=${index}`), { ip: rawIp });
    assert.equal(Boolean(verified.sessionShared), false);
  }
  assert.equal(capturedCalls[0].ip, '2001:db8:1:2::1');
  assert.equal(capturedCalls[0].bucket, '2001:db8:1:2::/64');
  const activityHash = h.store.hashes.get(`${PREFIX}activity:${issued.sessionId}`);
  assert.equal(activityHash.get('lastIp'), '2001:db8:1:2::8');
  assert.equal(activityHash.get('lastBucket'), '2001:db8:1:2::/64');
  assert.equal(activityHash.get('ipCount'), '1');
  assert.equal(activityHash.get('ipChanges'), '0');

  // 跨 3 个不同 /64 前缀连续切换 6 次后触发 sessionShared
  const crossSubnets = [
    '2001:db8:1:3::1',
    '2001:db8:1:4::1',
    '2001:db8:1:2::9',
    '2001:db8:1:3::2',
    '2001:db8:1:4::2',
    '2001:db8:1:2::a',
  ];
  let lastVerified;
  for (const [offset, address] of crossSubnets.entries()) {
    ts += 1_000;
    h.advanceMs(1_000);
    lastVerified = await h.service.verifyRequest(issued.accessToken, signReq(`/api/meting?cross=${offset}`), { ip: address });
  }
  assert.equal(lastVerified.sessionShared, true);
  assert.equal(activityHash.get('ipCount'), '3');
  assert.equal(activityHash.get('ipChanges'), '6');
});

test('verifyDeviceProof：合法私钥携带陈旧 sid 返回 ACCOUNT_DEVICE_SESSION_MISMATCH，伪造签名仍返回 ACCOUNT_DEVICE_PROOF_REQUIRED', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const expectedKey = publicKey.export({ format: 'jwk' });
  const staleSid = 'staleSessionId1234567890';
  const activeSid = 'activeSessionId123456789';
  const now = 1_700_000_000_000;
  const nonce = randomBytes(24).toString('base64url');
  const req = { method: 'GET', originalUrl: '/api/meting?server=netease&type=url&id=1', rawBody: Buffer.alloc(0) };
  const digest = createHash('sha256').update(req.rawBody).digest('base64url');
  const message = ['openmusic-device-v1', staleSid, 'GET', req.originalUrl, digest, now, nonce].join('\n');
  const sig = sign('sha256', Buffer.from(message), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const validStale = Buffer.from(JSON.stringify({ v: 1, sid: staleSid, ts: now, nonce, sig })).toString('base64url');

  assert.throws(
    () => verifyDeviceProof(req, validStale, expectedKey, activeSid, now),
    (err) => err.code === 'ACCOUNT_DEVICE_SESSION_MISMATCH' && err.status === 401,
  );

  const forgedStale = Buffer.from(JSON.stringify({
    v: 1,
    sid: staleSid,
    ts: now,
    nonce,
    sig: randomBytes(64).toString('base64url'),
  })).toString('base64url');
  assert.throws(
    () => verifyDeviceProof(req, forgedStale, expectedKey, activeSid, now),
    (err) => err.code === 'ACCOUNT_DEVICE_PROOF_REQUIRED' && err.status === 401,
  );
});

test('inspectExpired 与 refresh 返回 account、proofStatus=0 返回 ACCOUNT_SESSION_INVALID', async () => {
  const h = createHarness();
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const deviceKey = publicKey.export({ format: 'jwk' });
  const issued = await h.service.issue(USER_ID, deviceKey);

  // 未过期时 inspectExpired 返回 null
  assert.equal(await h.service.inspectExpired(issued.accessToken), null);

  // refresh 返回附带 account 且宽限期为 180 秒
  assert.equal(ACCOUNT_REFRESH_GRACE_SEC, 180);
  const rotated = await h.service.refresh(issued.refreshToken);
  assert.equal(rotated.account?.id, USER_ID);

  // access 过期后 inspectExpired 命中有效会话族；会话删除后返回 null
  h.advanceMs((ACCOUNT_ACCESS_TTL_SEC + 60) * 1000);
  const expired = await h.service.inspectExpired(rotated.accessToken);
  assert.deepEqual(expired, { sessionId: rotated.sessionId, userId: USER_ID });

  // CONSUME_DEVICE_PROOF 返回 0 时抛 ACCOUNT_SESSION_INVALID 而非 ACCOUNT_DEVICE_PROOF_REPLAY
  const originalEval = h.store.eval.bind(h.store);
  h.store.eval = async (script, options) => (script === CONSUME_DEVICE_PROOF ? 0 : originalEval(script, options));
  const now = 1_700_000_000_000 + (ACCOUNT_ACCESS_TTL_SEC + 60) * 1000;
  const nonce = randomBytes(24).toString('base64url');
  const req = { method: 'POST', originalUrl: '/api/auth/refresh', rawBody: Buffer.alloc(0), headers: {} };
  const digest = createHash('sha256').update(req.rawBody).digest('base64url');
  const message = ['openmusic-device-v1', rotated.sessionId, 'POST', req.originalUrl, digest, now, nonce].join('\n');
  const sig = sign('sha256', Buffer.from(message), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  req.headers['x-openmusic-device'] = Buffer.from(JSON.stringify({ v: 1, sid: rotated.sessionId, ts: now, nonce, sig })).toString('base64url');
  await assert.rejects(
    () => h.service.verifyRequest(rotated.refreshToken, req, { refresh: true }),
    (err) => err.code === 'ACCOUNT_SESSION_INVALID' && err.status === 401,
  );

  h.store.strings.delete(h.familyKey(rotated.sessionId));
  assert.equal(await h.service.inspectExpired(rotated.accessToken), null);
});
