import type { PlaybackState } from '../types';
import { useAudioStore } from '../stores/audioStore';
import { useRoomStore } from '../stores/roomStore';
import { getSharedAudio } from './audioElement';
import { isAudioBoundToQueue } from './audioTrackBinding';
import { debugLine, debugLog } from './debugTools';
import {
  applyPlaybackState,
  getClientPlaybackState,
  getClientPlaybackVersion,
  getPlaybackTime,
  playbackStateFromRoom,
  resetPlaybackStateCache,
} from './playbackState';
import type { RoomState } from '../types';

type PendingSnapshot = {
  state: PlaybackState;
  receivedAt: number;
};

let pendingSnapshot: PendingSnapshot | null = null;

function syncRoomPlaybackFromState(state: PlaybackState) {
  const { room } = useRoomStore.getState();
  if (!room || room.id !== state.roomId) return;
  if (!room.current || room.current.queueId !== state.trackId) return;

  const nextPlaying = state.status === 'playing';
  const nextTime = getPlaybackTime(state);
  // 纯进度漂移只原地同步 currentTime，避免 playback_state 产生新 room 引用触发整页重渲染
  if (room.isPlaying === nextPlaying) {
    room.currentTime = nextTime;
    return;
  }

  useRoomStore.getState().setRoom({
    ...room,
    currentTime: nextTime,
    isPlaying: nextPlaying,
  });
}

/** 用户已乐观暂停时，丢弃仍标记 playing 的过期 pending，避免缓冲完成后误续播 */
function shouldDropPendingAgainstOptimisticPause(state: PlaybackState): boolean {
  const room = useRoomStore.getState().room;
  if (!room || room.id !== state.roomId) return false;
  if (room.isPlaying) return false;
  if (state.status !== 'playing') return false;
  if (state.trackId !== (getClientPlaybackState()?.trackId ?? room.current?.queueId)) return false;

  // 仅丢弃不新于本地已知版本的旧 playing 快照。暂停后房主再次播放
  // 会产生更高版本的服务端快照，不能因为本地仍是暂停态而误丢弃。
  return state.version <= getClientPlaybackVersion();
}

function isAudioReadyForSnapshot(state: PlaybackState): boolean {
  const room = useRoomStore.getState().room;
  if (room?.id !== state.roomId || room.current?.queueId !== state.trackId) return false;
  return isBoundAudioReady(getSharedAudio(), state.trackId);
}

function isBoundAudioReady(audio: HTMLAudioElement, trackId: string): boolean {
  if (!audio.src || !isAudioBoundToQueue(audio, trackId)) return false;
  // HAVE_METADATA 即可提交状态；流式代理或后台已触发 play 时不再因 duration 未定阻塞新曲快照
  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) return true;
  return !audio.paused && !audio.error;
}

function queueSnapshot(state: PlaybackState, receivedAt: number): void {
  if (!pendingSnapshot || state.version >= pendingSnapshot.state.version) {
    pendingSnapshot = { state, receivedAt };
  }
}

function logPlaybackCommit(
  state: PlaybackState,
  receivedAt: number,
  committedAt: number,
  via: 'live' | 'flush_pending',
): void {
  const snapshotAgeMs = committedAt - receivedAt;
  const serverAgeMs = committedAt - (state.serverNowMs || state.updatedAt || committedAt);
  debugLog('playback_state_commit', debugLine({
    via,
    version: state.version,
    trackId: state.trackId,
    positionSec: Number(state.positionSec.toFixed(3)),
    snapshotAgeMs,
    serverAgeMs,
    receivedAt,
    committedAt,
    startedAt: state.startedAt || 0,
  }));
}

/** 立即应用（加入房间等初始同步） */
export function commitPlaybackState(
  state: PlaybackState,
  receivedAt = Date.now(),
): boolean {
  const committedAt = Date.now();
  if (!applyPlaybackState(state, { receivedAt, committedAt })) return false;
  useAudioStore.getState().setPlaybackVersion(state.version);
  syncRoomPlaybackFromState(state);
  return true;
}

/** 应用服务端播放状态；audio 未 ready 时先入队，避免 currentTime=0 跳秒 */
export function schedulePlaybackState(state: PlaybackState): void {
  if (useRoomStore.getState().room?.id !== state.roomId) return;
  if (state.version < getClientPlaybackVersion()) return;
  const receivedAt = Date.now();
  if (shouldDropPendingAgainstOptimisticPause(state)) {
    debugLog('playback_state_drop_optimistic_pause', debugLine({
      version: state.version,
      trackId: state.trackId,
      positionSec: Number(state.positionSec.toFixed(3)),
      receivedAt,
    }));
    return;
  }
  if (!isAudioReadyForSnapshot(state)) {
    queueSnapshot(state, receivedAt);
    debugLog('playback_state_queued', debugLine({
      version: state.version,
      trackId: state.trackId,
      positionSec: Number(state.positionSec.toFixed(3)),
      receivedAt,
    }));
    return;
  }
  pendingSnapshot = null;
  const committedAt = Date.now();
  logPlaybackCommit(state, receivedAt, committedAt, 'live');
  commitPlaybackState(state, receivedAt);
}

/** audio ready 后刷入待处理的 snapshot */
export function flushPendingPlaybackSnapshot(): boolean {
  if (!pendingSnapshot) return false;
  const { state, receivedAt } = pendingSnapshot;
  const clientVersion = getClientPlaybackVersion();
  const currentRoom = useRoomStore.getState().room;
  const isPreviousTrack = state.roomId === currentRoom?.id
    && currentRoom.current?.queueId !== state.trackId
    && state.trackId === getClientPlaybackState()?.trackId;
  if ((currentRoom && currentRoom.id !== state.roomId)
    || state.version < clientVersion
    || (isPreviousTrack && state.version === clientVersion)
    || shouldDropPendingAgainstOptimisticPause(state)) {
    pendingSnapshot = null;
    return false;
  }
  if (!isAudioReadyForSnapshot(state)) return false;
  pendingSnapshot = null;
  const committedAt = Date.now();
  logPlaybackCommit(state, receivedAt, committedAt, 'flush_pending');
  return commitPlaybackState(state, receivedAt);
}

export function hasPendingPlaybackSnapshot(): boolean {
  return pendingSnapshot !== null;
}

export function resetPlaybackScheduling(): void {
  pendingSnapshot = null;
}

export function seedPlaybackFromRoom(room: RoomState): void {
  if (!room.current) {
    resetPlaybackStateCache();
    resetPlaybackScheduling();
    useAudioStore.getState().setPlaybackVersion(0);
    return;
  }
  const state = playbackStateFromRoom(
    room.id,
    room.current.queueId,
    room.isPlaying,
    room.currentTime,
    getClientPlaybackVersion(),
    room.current.duration ?? 0,
    room.playbackRate ?? 1,
  );
  schedulePlaybackState(state);
}

/** 音频已就绪且还没有新曲快照时，先按 room_update 起播，保留服务端版本 */
export function alignPlaybackSnapshotForTrack(
  audio: HTMLAudioElement,
  queueId: string,
  { seedFromRoom = true } = {},
): boolean {
  flushPendingPlaybackSnapshot();
  const room = useRoomStore.getState().room;
  if (room?.current?.queueId !== queueId) return false;
  const state = getClientPlaybackState();
  if (state?.trackId === queueId && state.roomId === room.id) return true;
  if (seedFromRoom && room.isPlaying && !hasPendingPlaybackSnapshot() && isBoundAudioReady(audio, queueId)) {
    seedPlaybackFromRoom(room);
    return getClientPlaybackState()?.trackId === queueId;
  }
  return !state?.trackId;
}
