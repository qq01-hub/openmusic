import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { RoomState } from '../types';
import { useRoomStore } from '../stores/roomStore';
import { bindAudioQueueId } from './audioTrackBinding';
import {
  getClientPlaybackState,
  getClientPlaybackVersion,
  optimisticSetPlaying,
  playbackStateFromRoom,
  resetPlaybackStateCache,
  wasLastPlaybackCommitASeek,
} from './playbackState';

class TestAudio {
  src = '';
  readyState = 1;
  paused = true;
  dataset = {};
  addEventListener() {}
  setAttribute() {}
}

Object.defineProperty(globalThis, 'Audio', { configurable: true, value: TestAudio });
Object.defineProperty(globalThis, 'HTMLMediaElement', { configurable: true, value: { HAVE_METADATA: 1 } });
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Desktop' } });
Object.defineProperty(globalThis, '__APP_VERSION_NOTES__', { configurable: true, value: [] });
const { getSharedAudio } = await import('./audioElement');
const {
  alignPlaybackSnapshotForTrack,
  commitPlaybackState,
  flushPendingPlaybackSnapshot,
  hasPendingPlaybackSnapshot,
  resetPlaybackScheduling,
  schedulePlaybackState,
} = await import('./playbackSchedule');

function setRoom(queueId: string, isPlaying: boolean, currentTime = 0): RoomState {
  const room = {
    id: 'room-1',
    current: { queueId, duration: 180000 },
    currentTime,
    isPlaying,
    playbackRate: 1,
  } as RoomState;
  useRoomStore.setState({ room });
  return room;
}

function bindAudio(queueId: string): void {
  const audio = getSharedAudio();
  audio.src = `blob:${queueId}`;
  bindAudioQueueId(audio, queueId);
}

beforeEach(() => {
  resetPlaybackStateCache();
  resetPlaybackScheduling();
  setRoom('old', false);
  bindAudio('old');
  commitPlaybackState(playbackStateFromRoom('room-1', 'old', false, 72, 14));
});

test('旧歌乐观暂停时保留先于 room_update 到达的新歌快照', () => {
  schedulePlaybackState(playbackStateFromRoom('room-1', 'next', true, 0, 14));
  assert.equal(hasPendingPlaybackSnapshot(), true);
  assert.equal(getClientPlaybackState()?.trackId, 'old');

  setRoom('next', true);
  bindAudio('next');
  assert.equal(flushPendingPlaybackSnapshot(), true);
  assert.equal(getClientPlaybackState()?.trackId, 'next');
  assert.equal(getClientPlaybackState()?.status, 'playing');
});

test('对同一首歌仍丢弃不新于乐观暂停的 playing 快照', () => {
  schedulePlaybackState(playbackStateFromRoom('room-1', 'old', true, 72, 14));
  assert.equal(hasPendingPlaybackSnapshot(), false);
  assert.equal(getClientPlaybackState()?.status, 'paused');
});

test('room_update 补齐新曲时间轴时保留服务端版本并接受随后到达的快照', () => {
  setRoom('next', true, 12);
  bindAudio('next');
  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'next'), true);
  assert.equal(getClientPlaybackState()?.trackId, 'next');
  assert.equal(getClientPlaybackState()?.status, 'playing');
  assert.equal(getClientPlaybackVersion(), 14);
  assert.equal(wasLastPlaybackCommitASeek(), false);

  schedulePlaybackState(playbackStateFromRoom('room-1', 'next', false, 17, 15));
  assert.equal(getClientPlaybackVersion(), 15);
  assert.equal(getClientPlaybackState()?.status, 'paused');
  assert.equal(useRoomStore.getState().room?.currentTime, 17);
});

test('新曲已绑定时优先提交待处理快照，保留快照中的暂停和位置', () => {
  schedulePlaybackState(playbackStateFromRoom('room-1', 'next', false, 26, 15));
  setRoom('next', true, 12);
  bindAudio('next');

  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'next'), true);
  assert.equal(useRoomStore.getState().room?.isPlaying, false);
  assert.equal(getClientPlaybackState()?.positionSec, 26);
});

test('加载过程中不提前用房间快照覆盖旧曲时间轴', () => {
  setRoom('next', true, 12);
  bindAudio('next');
  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'next', { seedFromRoom: false }), false);
  assert.equal(getClientPlaybackState()?.trackId, 'old');
  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'next'), true);
});

test('前一首歌排队中的旧快照不会阻塞下一首歌按 room_update 起播', () => {
  setRoom('next', true, 12);
  schedulePlaybackState(playbackStateFromRoom('room-1', 'old', false, 72, 14));
  assert.equal(hasPendingPlaybackSnapshot(), true);
  bindAudio('next');

  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'next'), true);
  assert.equal(hasPendingPlaybackSnapshot(), false);
  assert.equal(getClientPlaybackState()?.trackId, 'next');
});

test('同曲乐观暂停和远端循环时间轴不会被 room_update 重新播种', () => {
  setRoom('old', true, 72);
  optimisticSetPlaying('room-1', 'old', false, 72);
  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'old'), true);
  assert.equal(getClientPlaybackState()?.status, 'paused');

  schedulePlaybackState(playbackStateFromRoom('room-1', 'old', true, 178, 15));
  schedulePlaybackState(playbackStateFromRoom('room-1', 'old', true, 0, 16));
  assert.equal(wasLastPlaybackCommitASeek(), true);
  assert.equal(alignPlaybackSnapshotForTrack(getSharedAudio(), 'old'), true);
  assert.equal(getClientPlaybackState()?.positionSec, 0);
  assert.equal(wasLastPlaybackCommitASeek(), true);
});
