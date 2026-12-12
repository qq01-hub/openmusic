import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACKGROUND_PROBE_SILENCE_MS,
  BACKGROUND_ROOM_AUDIT_MS,
  FOREGROUND_PROBE_SILENCE_MS,
  FOREGROUND_ROOM_AUDIT_MS,
  SOCKET_PROBE_COOLDOWN_MS,
  decideSocketHealthAction,
  doesPingIndicateRoomDesync,
} from './socketLifecycle';

test('断线状态下任意触发器都应立刻重连', () => {
  for (const trigger of ['foreground', 'online', 'background_tick', 'media_action', 'track_ended'] as const) {
    assert.equal(
      decideSocketHealthAction({
        connected: false,
        lastInboundAt: 10_000,
        lastProbeAt: 9_900,
        now: 10_100,
        trigger,
      }),
      'reconnect_now',
      trigger,
    );
  }
});

test('切回前台时近期刚收到服务端包不重复探活，静默超时则探活且受冷却防抖', () => {
  const base = 100_000;
  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 1_000,
      lastProbeAt: 0,
      now: base,
      trigger: 'foreground',
    }),
    'none',
  );

  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - FOREGROUND_PROBE_SILENCE_MS - 100,
      lastProbeAt: 0,
      now: base,
      trigger: 'foreground',
    }),
    'probe',
  );

  // visibilitychange + focus 同刻连发：受冷却防抖不重复发 ping
  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - FOREGROUND_PROBE_SILENCE_MS - 100,
      lastProbeAt: base - SOCKET_PROBE_COOLDOWN_MS + 200,
      now: base,
      trigger: 'foreground',
    }),
    'none',
  );
});

test('后台巡检仅在长时间无入站包（含 engine pong）时主动探活', () => {
  const base = 200_000;
  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 15_000,
      lastProbeAt: 0,
      now: base,
      trigger: 'background_tick',
    }),
    'none',
  );

  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - BACKGROUND_PROBE_SILENCE_MS - 1,
      lastProbeAt: 0,
      now: base,
      trigger: 'background_tick',
    }),
    'probe',
  );
});

test('后台即使 Engine.IO 传输层持续收到 ping，长时间无房间事件也会定期发起房间状态核对', () => {
  const base = 300_000;
  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 2_000,
      lastRoomEventAt: base - 10_000,
      lastProbeAt: 0,
      now: base,
      trigger: 'background_tick',
    }),
    'none',
  );

  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 2_000,
      lastRoomEventAt: base - BACKGROUND_ROOM_AUDIT_MS - 100,
      lastProbeAt: base - BACKGROUND_ROOM_AUDIT_MS - 100,
      now: base,
      trigger: 'background_tick',
    }),
    'probe',
  );

  // 回前台时即使 1s 前刚收到传输层 ping，若久无房间事件也应立刻核对
  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 1_000,
      lastRoomEventAt: base - FOREGROUND_ROOM_AUDIT_MS - 100,
      lastProbeAt: 0,
      now: base,
      trigger: 'foreground',
    }),
    'probe',
  );
});

test('track_ended 触发时不受传输层心跳掩盖，冷却后立即探活核对切歌', () => {
  const base = 400_000;
  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 100,
      lastRoomEventAt: base - 100,
      lastProbeAt: base - 500,
      now: base,
      trigger: 'track_ended',
    }),
    'none',
  );

  assert.equal(
    decideSocketHealthAction({
      connected: true,
      lastInboundAt: base - 100,
      lastRoomEventAt: base - 100,
      lastProbeAt: base - 1_500,
      now: base,
      trigger: 'track_ended',
    }),
    'probe',
  );
});

test('doesPingIndicateRoomDesync 准确识别离房、漏切歌、漏暂停与版本滞后', () => {
  const local = { trackId: 'q1', isPlaying: true, playbackVersion: 5 };
  assert.equal(doesPingIndicateRoomDesync(null, local), true);
  assert.equal(doesPingIndicateRoomDesync({ ok: false, inRoom: true, trackId: 'q1', isPlaying: true, playbackVersion: 5 }, local), true);
  assert.equal(doesPingIndicateRoomDesync({ ok: true, inRoom: false, trackId: 'q1', isPlaying: true, playbackVersion: 5 }, local), true);
  assert.equal(doesPingIndicateRoomDesync({ ok: true, inRoom: true, trackId: 'q2', isPlaying: true, playbackVersion: 5 }, local), true);
  assert.equal(doesPingIndicateRoomDesync({ ok: true, inRoom: true, trackId: 'q1', isPlaying: false, playbackVersion: 5 }, local), true);
  assert.equal(doesPingIndicateRoomDesync({ ok: true, inRoom: true, trackId: 'q1', isPlaying: true, playbackVersion: 6 }, local), true);
  assert.equal(doesPingIndicateRoomDesync({ ok: true, inRoom: true, trackId: 'q1', isPlaying: true, playbackVersion: 5 }, local), false);
});
