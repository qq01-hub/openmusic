import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACKGROUND_PROBE_SILENCE_MS,
  FOREGROUND_PROBE_SILENCE_MS,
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
