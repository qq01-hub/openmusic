import assert from 'node:assert/strict';
import test from 'node:test';
import {
  matchesIpTarget,
  normalizeClientIp,
  normalizeIpTarget,
  toIpBucket,
} from './clientIp.js';
import { _setRoomStorageClientForTests } from './roomStorage.js';
import { addSiteBan, initSiteBans, isSiteBanned, listSiteBans } from './siteBan.js';
import { kickConnectionsMatchingBan } from './kickSiteBan.js';
import { buildSocketRatePrincipal } from './socketRateLimiter.js';
import {
  _resetRoomCreateGuardForTests,
  checkRoomCreateCooldown,
  recordRoomCreate,
} from './roomCreateGuard.js';
import { createProxyTrust } from './trustedProxy.js';

test('normalizeClientIp 规范化 IPv4、端口、逗号头、IPv6 与映射地址，并拒绝非法输入', () => {
  assert.equal(normalizeClientIp('198.51.100.8'), '198.51.100.8');
  assert.equal(normalizeClientIp('198.51.100.8:443'), '198.51.100.8');
  assert.equal(normalizeClientIp('203.0.113.9, 10.0.0.1'), '203.0.113.9');
  assert.equal(normalizeClientIp('2001:0DB8:0001:0002:0000:0000:0000:0001'), '2001:db8:1:2::1');
  assert.equal(normalizeClientIp('[2001:0DB8:0001:0002::0009]:8443'), '2001:db8:1:2::9');
  assert.equal(normalizeClientIp('[2001:DB8::1]'), '2001:db8::1');
  assert.equal(normalizeClientIp('::FFFF:192.0.2.10'), '192.0.2.10');
  assert.equal(normalizeClientIp('0:0:0:0:0:FFFF:192.0.2.10'), '192.0.2.10');
  assert.equal(normalizeClientIp('[::ffff:192.0.2.10]:443'), '192.0.2.10');
  assert.equal(normalizeClientIp('2001:0DB8:1:2::1, 2001:db8:9:9::9'), '2001:db8:1:2::1');

  assert.equal(normalizeClientIp('fe80::1%eth0'), '');
  assert.equal(normalizeClientIp('[fe80::1%eth0]:443'), '');
  assert.equal(normalizeClientIp('[2001:db8::1]:70000'), '');
  assert.equal(normalizeClientIp('198.51.100.8:70000'), '');
  assert.equal(normalizeClientIp('[198.51.100.8]:443'), '');
  assert.equal(normalizeClientIp('not-an-ip'), '');
  assert.equal(normalizeClientIp(''), '');
});

test('toIpBucket 保留 IPv4 与 ::1，将同 /64 临时 IPv6 归并到同一桶并区分不同 /64', () => {
  assert.equal(toIpBucket('198.51.100.8:8080'), '198.51.100.8');
  assert.equal(toIpBucket('::FFFF:198.51.100.8'), '198.51.100.8');
  assert.equal(toIpBucket('0:0:0:0:0:0:0:1'), '::1');

  const first = toIpBucket('2001:0DB8:0001:0002::1');
  const second = toIpBucket('2001:db8:1:2:abcd:ef01:2345:6789');
  const otherSubnet = toIpBucket('2001:db8:1:3::1');

  assert.equal(first, '2001:db8:1:2::/64');
  assert.equal(second, '2001:db8:1:2::/64');
  assert.equal(otherSubnet, '2001:db8:1:3::/64');
  assert.notEqual(first, otherSubnet);
  assert.equal(toIpBucket('fe80::1%eth0'), '');
});

test('normalizeIpTarget 与 matchesIpTarget 支持单 IPv4、单 IPv6 与 IPv6 /64 网段匹配', () => {
  assert.equal(normalizeIpTarget('198.51.100.8'), '198.51.100.8');
  assert.equal(normalizeIpTarget('2001:0DB8:0001:0002:0000:0000:0000:000A'), '2001:db8:1:2::a');
  assert.equal(normalizeIpTarget('2001:0DB8:0001:0002::/64'), '2001:db8:1:2::/64');
  assert.equal(normalizeIpTarget('2001:db8:1:2:ffff::9/64'), '2001:db8:1:2::/64');

  assert.equal(normalizeIpTarget('198.51.100.8/64'), '');
  assert.equal(normalizeIpTarget('::ffff:198.51.100.8/64'), '');
  assert.equal(normalizeIpTarget('2001:db8:1:2::/48'), '');
  assert.equal(normalizeIpTarget('2001:db8:1:2::1, 2001:db8:1:2::2'), '');
  assert.equal(normalizeIpTarget('[2001:db8:1:2::1]:443/64'), '');
  assert.equal(normalizeIpTarget('fe80::1%eth0/64'), '');

  assert.equal(matchesIpTarget('2001:0DB8:0001:0002::0001', '2001:db8:1:2::1'), true);
  assert.equal(matchesIpTarget('2001:db8:1:2::1', '2001:db8:1:2::2'), false);
  assert.equal(matchesIpTarget('2001:0DB8:0001:0002::/64', '2001:db8:1:2:1234:5678::9'), true);
  assert.equal(matchesIpTarget('2001:db8:1:2::/64', '2001:db8:1:3::1'), false);
  assert.equal(matchesIpTarget('2001:db8:1:2::/64', '198.51.100.8'), false);
});

test('siteBan 与 kickSiteBan 规范化历史 IPv6 封禁并支持单地址与 /64 拦截踢人', async () => {
  const kv = new Map([
    ['openmusic:site:bans:wiped_v2', '2026-12-01T00:00:00.000Z'],
    ['openmusic:site:bans', JSON.stringify([
      { id: 'ban_legacy_1', type: 'ip', value: '2001:0DB8:0001:0002:0000:0000:0000:0005', reason: '旧未压缩记录', source: 'manual', at: 100 },
      { id: 'ban_legacy_dup', type: 'ip', value: '2001:db8:1:2::5', reason: '重复记录', source: 'manual', at: 90 },
    ])],
  ]);
  const fakeRedis = {
    async get(key) { return kv.get(key) ?? null; },
    async set(key, value) { kv.set(key, String(value)); return 'OK'; },
    async del(key) { kv.delete(key); return 1; },
  };

  _setRoomStorageClientForTests(fakeRedis);
  try {
    await initSiteBans();
    const loaded = listSiteBans();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].value, '2001:db8:1:2::5');
    assert.equal(JSON.parse(kv.get('openmusic:site:bans')).length, 1);

    const dup = await addSiteBan({ type: 'ip', value: '2001:0db8:1:2::0005', reason: '重复封禁' });
    assert.equal(dup.success, false);

    const badSubnet = await addSiteBan({ type: 'ip', value: '2001:db8:1:2::/48', reason: '过大前缀' });
    assert.equal(badSubnet.success, false);

    const subnetBan = await addSiteBan({ type: 'ip', value: '2001:0DB8:0002:0003:aaaa::1/64', reason: '恶意网段' });
    assert.equal(subnetBan.success, true);
    assert.equal(subnetBan.ban.value, '2001:db8:2:3::/64');

    assert.equal(isSiteBanned({ ip: '2001:0db8:0001:0002::0005' })?.id, 'ban_legacy_1');
    assert.equal(isSiteBanned({ ip: '2001:db8:2:3:9999::abcd' })?.id, subnetBan.ban.id);
    assert.equal(isSiteBanned({ ip: '2001:db8:2:4::1' }), null);

    const disconnected = [];
    const makeSocket = (id, ip) => ({
      id,
      request: { ip },
      handshake: { headers: {} },
      leave() {},
      emit() {},
      disconnect() { disconnected.push(id); },
    });
    const sockets = new Map([
      ['sock_hit_subnet', makeSocket('sock_hit_subnet', '2001:db8:2:3:cafe::1')],
      ['sock_hit_user', makeSocket('sock_hit_user', '198.51.100.1')],
      ['sock_keep', makeSocket('sock_keep', '2001:db8:2:4::1')],
    ]);
    const socketToRoom = new Map([
      ['sock_hit_subnet', 'ROOM1'],
      ['sock_hit_user', 'ROOM1'],
      ['sock_keep', 'ROOM1'],
    ]);
    const socketToUserId = new Map([
      ['sock_hit_subnet', 'user_a'],
      ['sock_hit_user', 'user_b'],
      ['sock_keep', 'user_c'],
    ]);
    const users = new Map([
      ['user_a', { clientIp: '2001:db8:2:3:cafe::1' }],
      ['user_b', { clientIp: '2001:0DB8:0002:0003::88' }],
      ['user_c', { clientIp: '2001:db8:2:4::1' }],
    ]);

    const { kicked } = kickConnectionsMatchingBan(subnetBan.ban, {
      io: { sockets: { sockets } },
      socketToRoom,
      socketToUserId,
      getClientIp: (req) => req?.ip || '',
      getRoomInternal: () => ({ users }),
      removeUser() {},
    });
    assert.equal(kicked, 2);
    assert.deepEqual(disconnected.sort(), ['sock_hit_subnet', 'sock_hit_user']);
    assert.equal(socketToUserId.has('sock_keep'), true);
  } finally {
    _setRoomStorageClientForTests(null);
  }
});

test('Socket 限流主体、匿名建房冷却与可信代理校验正确支持 IPv6 规范化与 /64 归并', () => {
  assert.equal(
    buildSocketRatePrincipal({ userId: '', ip: '2001:0DB8:1:2::11' }),
    'ip:2001:db8:1:2::/64',
  );
  assert.equal(
    buildSocketRatePrincipal({ userId: '', ip: '2001:db8:1:2:ffff::99' }),
    'ip:2001:db8:1:2::/64',
  );
  assert.equal(
    buildSocketRatePrincipal({ userId: '', ip: '2001:db8:1:3::11' }),
    'ip:2001:db8:1:3::/64',
  );

  _resetRoomCreateGuardForTests();
  try {
    recordRoomCreate({ ip: '2001:0DB8:1:2::1' });
    const sameSubnet = checkRoomCreateCooldown({ ip: '2001:db8:1:2:abcd::2' });
    assert.equal(sameSubnet.allowed, false);
    const otherSubnet = checkRoomCreateCooldown({ ip: '2001:db8:1:3::2' });
    assert.equal(otherSubnet.allowed, true);
  } finally {
    _resetRoomCreateGuardForTests();
  }

  const trustedIps = new Set(['127.0.0.1', '::1', normalizeClientIp('2001:0DB8:0000:0000::0010')]);
  const isTrusted = createProxyTrust({ enabled: true, trustedIps, normalizeIp: normalizeClientIp });
  assert.equal(isTrusted('2001:db8::10'), true);
  assert.equal(isTrusted('2001:0DB8::0010'), true);
  assert.equal(isTrusted('::FFFF:127.0.0.1'), true);
  assert.equal(isTrusted('2001:db8::11'), false);
});
