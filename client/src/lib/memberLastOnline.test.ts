import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareOfflineMembersByStaleness,
  formatMemberDateOnly,
  formatMemberLastOnlineExact,
  formatMemberLastOnlineShort,
} from './memberLastOnline';
import { mergeRoomState } from './mergeRoomState';
import { isRoomStateEquivalent } from './roomStateEquality';
import type { RoomState } from '../types';

const NOW = new Date('2026-12-08T18:00:00+08:00').getTime();

test('formatMemberLastOnlineShort formats relative durations and stale threshold accurately', () => {
  assert.deepEqual(formatMemberLastOnlineShort(undefined, NOW), { text: '暂无记录', stale: true });
  assert.deepEqual(formatMemberLastOnlineShort(0, NOW), { text: '暂无记录', stale: true });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 30_000, NOW), { text: '刚刚在线', stale: false });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 12 * 60_000, NOW), { text: '12 分钟前', stale: false });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 5 * 3_600_000, NOW), { text: '5 小时前', stale: false });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 3 * 86_400_000, NOW), { text: '3 天前', stale: false });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 14 * 86_400_000, NOW), { text: '14 天前', stale: true });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 45 * 86_400_000, NOW), { text: '1 个月前', stale: true });
  assert.deepEqual(formatMemberLastOnlineShort(NOW - 400 * 86_400_000, NOW), { text: '1 年前', stale: true });
});

test('formatMemberLastOnlineExact and formatMemberDateOnly handle valid and invalid timestamps', () => {
  assert.equal(formatMemberLastOnlineExact(undefined), '暂无记录');
  assert.equal(formatMemberDateOnly(undefined), '');
  const exact = formatMemberLastOnlineExact(NOW);
  assert.match(exact, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  const dateOnly = formatMemberDateOnly(NOW);
  assert.match(dateOnly, /^\d{4}-\d{2}-\d{2}$/);
});

test('compareOfflineMembersByStaleness sorts unknown/oldest offline VIPs first', () => {
  const list = [
    { nickname: '最近来过', lastOnlineAt: NOW - 2 * 3_600_000 },
    { nickname: '半月未见', lastOnlineAt: NOW - 15 * 86_400_000 },
    { nickname: '历史贵宾', lastOnlineAt: undefined },
    { nickname: '两月未见', lastOnlineAt: NOW - 60 * 86_400_000 },
  ];
  list.sort(compareOfflineMembersByStaleness);
  assert.deepEqual(
    list.map((item) => item.nickname),
    ['历史贵宾', '两月未见', '半月未见', '最近来过'],
  );
});

test('mergeRoomState and isRoomStateEquivalent propagate userLastOnlineAt updates', () => {
  const base: RoomState = {
    id: 'R1',
    name: '测试房',
    hasPassword: false,
    ownerId: 'u_owner',
    creatorId: 'u_owner',
    queue: [],
    current: null,
    isPlaying: false,
    currentTime: 0,
    users: [],
    userCount: 0,
    jumpRequests: [],
    skipRequests: [],
    userLastOnlineAt: { u_vip1: 1000, u_vip2: 2000 },
  };
  const updated: RoomState = {
    ...base,
    userLastOnlineAt: { u_vip2: 3000 },
  };
  assert.equal(isRoomStateEquivalent(updated, base), false);
  const merged = mergeRoomState(updated, base);
  assert.deepEqual(merged.userLastOnlineAt, { u_vip1: 1000, u_vip2: 3000 });
});
