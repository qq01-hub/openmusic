import { useEffect, useRef } from 'react';
import { useRoomStore } from '../stores/roomStore';
import { useAudioStore } from '../stores/audioStore';
import {
  resolveDisplayDurationSeconds,
} from './useTrackDuration';
import {
  bindMediaSessionActions,
  clearMediaSession,
  isMediaSessionSupported,
  updateMediaSessionMetadata,
  updateMediaSessionPlaybackState,
  updateMediaSessionPositionState,
} from '../lib/mediaSession';
import {
  installBackgroundPlaybackGuards,
  shouldIgnoreBackgroundRoomPause,
} from '../lib/backgroundPlayback';
import { canPauseInRoom, canSeekInRoom } from '../lib/roomPermissions';
import { getSharedAudio, subscribeSharedAudioChange } from '../lib/audioElement';
import { isAudioBoundToQueue } from '../lib/audioTrackBinding';
import { getClientPlaybackState, getPlaybackTime } from '../lib/playbackState';
import { ensureIosPlaybackAudioSession, isIOS, isMobileDevice } from '../lib/audioUnlock';
import { primeBackgroundAudioBridge, subscribeBackgroundAudioBridgeSettled } from '../lib/backgroundAudioBridge';
import { createWorkerInterval } from '../lib/workerTimer';
import { ensureRoomSocketAlive } from './useSocket';
import type { RoomState } from '../types';

const SEEK_STEP_SEC = 10;
/** 后台低频偏差巡检间隔；系统原生按 playbackRate 自动推进进度，无需每秒覆写造成灵动岛跳帧 */
const POSITION_DRIFT_POLL_MS = 5000;
const POSITION_DRIFT_RESYNC_SEC = 1.2;

type MediaSessionControls = {
  /** false 时禁用（如 TV 投屏页不占用系统媒体会话） */
  enabled?: boolean;
  togglePlay: (isPlaying: boolean) => void | Promise<boolean>;
  skipSong: () => Promise<{ success: boolean; error?: string }>;
  requestSkip: () => Promise<{ success: boolean; error?: string }>;
  seekTo: (time: number) => void;
};

/** 系统媒体栏各按键是否可用：房间开关 ∩ 成员权限 */
function resolveSystemMediaControlFlags(
  room: RoomState | null | undefined,
  canControlPlayback: boolean,
): { playBound: boolean; prevBound: boolean; nextBound: boolean } {
  const systemPlay = room?.systemMediaPlayBound !== false;
  const systemSkip = room?.systemMediaSkipBound !== false;
  return {
    playBound: systemPlay && canPauseInRoom(room, canControlPlayback),
    prevBound: canSeekInRoom(room, canControlPlayback),
    nextBound: systemSkip && canControlPlayback,
  };
}

/**
 * 读取真实播放进度（脱离前台 rAF 的 smoothPlaybackTime），
 * 确保锁屏与 iOS 灵动岛在后台进度准确不卡死。
 */
function readLiveMediaPositionSeconds(queueId: string, fallbackTime: number): number {
  const audio = getSharedAudio();
  if (
    audio.src
    && isAudioBoundToQueue(audio, queueId)
    && audio.readyState >= HTMLMediaElement.HAVE_METADATA
    && Number.isFinite(audio.currentTime)
    && audio.currentTime >= 0
  ) {
    return audio.currentTime;
  }
  const pbState = getClientPlaybackState();
  if (pbState && (!pbState.trackId || pbState.trackId === queueId)) {
    const serverTime = getPlaybackTime(pbState);
    if (Number.isFinite(serverTime) && serverTime >= 0) return serverTime;
  }
  return Number.isFinite(fallbackTime) && fallbackTime >= 0 ? fallbackTime : 0;
}

function resolveRoomPlaybackRate(room: RoomState | null | undefined): number {
  const rate = Number(room?.playbackRate ?? 1);
  return Number.isFinite(rate) && rate > 0 ? rate : 1;
}

/**
 * 将房间播放/暂停/切歌同步到系统媒体控件（锁屏、通知栏、iOS 灵动岛、Android 实况胶囊、耳机键、键盘多媒体键）。
 * 无对应权限时不注册/不展示按键。
 */
export function useMediaSession({
  enabled = true,
  togglePlay,
  skipSong,
  requestSkip,
  seekTo,
}: MediaSessionControls): void {
  const controlsRef = useRef({ togglePlay, skipSong, requestSkip, seekTo });
  controlsRef.current = { togglePlay, skipSong, requestSkip, seekTo };

  useEffect(() => {
    if (!enabled) {
      clearMediaSession();
      return;
    }

    const webSessionOk = isMediaSessionSupported();
    if (!webSessionOk) return;

    installBackgroundPlaybackGuards();

    let pendingPauseTimer: number | null = null;
    let lastPosAnchor: {
      queueId: string;
      duration: number;
      position: number;
      playbackRate: number;
      isPlaying: boolean;
      syncedAtMs: number;
    } | null = null;

    let trackedAudio: HTMLAudioElement | null = null;

    const softResumeOnly = () => {
      if (!useRoomStore.getState().room?.isPlaying) return;
      useAudioStore.getState().softResumeLocalAudio?.();
      updateMediaSessionPlaybackState('playing', { force: true });
    };

    const toggleLocalMute = () => {
      const store = useAudioStore.getState();
      if (store.volume > 0) {
        try { localStorage.setItem('openmusic:volume-before-mute', String(store.volume)); } catch { /* ignore */ }
        store.setVolume(0);
      } else {
        let prev = 1;
        try { prev = Number(localStorage.getItem('openmusic:volume-before-mute')) || 1; } catch { /* ignore */ }
        store.setVolume(Math.max(0.05, prev));
      }
      softResumeOnly();
    };

    const cancelPendingPause = () => {
      if (pendingPauseTimer != null) {
        window.clearTimeout(pendingPauseTimer);
        pendingPauseTimer = null;
      }
    };

    const syncPosition = (force = false) => {
      const room = useRoomStore.getState().room;
      const current = room?.current;
      if (!current) {
        lastPosAnchor = null;
        return;
      }

      const { smoothPlaybackTime, mediaDurationMs, mediaTrackKey, lrcDurationMs, lrcTrackKey } = useAudioStore.getState();
      const duration = resolveDisplayDurationSeconds(current, {
        lrcDurationMs,
        lrcTrackKey,
        mediaDurationMs,
        mediaTrackKey,
      });
      if (!(duration > 0)) return;

      const rawPosition = readLiveMediaPositionSeconds(current.queueId, smoothPlaybackTime);
      const position = Math.min(Math.max(0, rawPosition), duration);
      const playbackRate = resolveRoomPlaybackRate(room);
      const isPlaying = Boolean(room.isPlaying);
      const now = Date.now();

      if (!force && lastPosAnchor && lastPosAnchor.queueId === current.queueId) {
        const elapsedSec = isPlaying ? Math.max(0, (now - lastPosAnchor.syncedAtMs) / 1000) * playbackRate : 0;
        const expectedPos = Math.min(duration, lastPosAnchor.position + elapsedSec);
        const sameMeta = Math.abs(lastPosAnchor.duration - duration) < 0.5
          && Math.abs(lastPosAnchor.playbackRate - playbackRate) < 0.01
          && lastPosAnchor.isPlaying === isPlaying;
        if (sameMeta && Math.abs(position - expectedPos) < POSITION_DRIFT_RESYNC_SEC) {
          return;
        }
      }

      lastPosAnchor = {
        queueId: current.queueId,
        duration,
        position,
        playbackRate,
        isPlaying,
        syncedAtMs: now,
      };
      updateMediaSessionPositionState({
        duration,
        position,
        playbackRate,
      }, { force });
    };

    const resolveEffectivePlaybackState = (room: RoomState | null | undefined): 'none' | 'playing' | 'paused' => {
      if (!room?.current) return 'none';
      if (!room.isPlaying) return 'paused';
      // 尚未通过手势解锁且本机音频仍暂停时，先报 paused，待真正出声后再由 paused -> playing 干净跃迁以稳定注册 iOS 灵动岛
      if (useAudioStore.getState().needsAudioUnlock && getSharedAudio().paused) return 'paused';
      return 'playing';
    };

    const syncMetadataAndState = (force = false) => {
      const store = useRoomStore.getState();
      const room = store.room;
      const current = room?.current ?? null;
      updateMediaSessionMetadata(current, { force });
      updateMediaSessionPlaybackState(resolveEffectivePlaybackState(room), { force });
    };

    const refreshAllSystemMedia = (force = false) => {
      syncMetadataAndState(force);
      syncPosition(force);
    };

    const handlePlay = () => {
      const { room, canControlPlayback } = useRoomStore.getState();
      if (!room?.current) return;
      cancelPendingPause();
      ensureIosPlaybackAudioSession();
      const sharedAudio = getSharedAudio();
      if (!isIOS() || sharedAudio.paused || sharedAudio.ended) {
        void primeBackgroundAudioBridge();
      }
      void ensureRoomSocketAlive('media_action');
      if (!resolveSystemMediaControlFlags(room, canControlPlayback).playBound) {
        toggleLocalMute();
        return;
      }
      const { localPlayback } = useAudioStore.getState();
      if (!room.isPlaying) {
        updateMediaSessionPlaybackState('playing', { force: true });
        void controlsRef.current.togglePlay(true);
        localPlayback?.(true);
      } else {
        localPlayback?.(true);
        updateMediaSessionPlaybackState('playing', { force: true });
      }
      syncPosition(true);
    };

    const applyPauseOrMute = () => {
      const { room, canControlPlayback } = useRoomStore.getState();
      if (!room?.current) return;

      const hasPausePermission = resolveSystemMediaControlFlags(room, canControlPlayback).playBound;

      if (!hasPausePermission) {
        toggleLocalMute();
        return;
      }

      if (shouldIgnoreBackgroundRoomPause() && room.isPlaying) {
        softResumeOnly();
        return;
      }

      void ensureRoomSocketAlive('media_action');
      updateMediaSessionPlaybackState('paused', { force: true });
      useAudioStore.getState().localPlayback?.(false);
      void controlsRef.current.togglePlay(false);
      syncPosition(true);
    };

    const handlePause = () => {
      const { room } = useRoomStore.getState();
      if (!room?.current) return;
      // Safari 在切歌/替换 audio.src 时可能误发一次 Media Session pause。
      // 这类 pause 不能被成员的“本地静音”兼容逻辑处理，否则会把音量持久化为 0。
      const pauseTrackId = room.current.queueId;
      const pauseDuringTrackLoad = useAudioStore.getState().trackLoading;
      if (pauseDuringTrackLoad) {
        softResumeOnly();
        return;
      }
      // 移动端后台切走后 window.setTimeout 会被节流至 1s+，锁屏/灵动岛点击暂停需立即响应；
      // 仅桌面端保留 120ms 防抖以合并 Windows 关闭媒体卡片时的 pause -> stop。
      if (isMobileDevice() && document.hidden) {
        cancelPendingPause();
        applyPauseOrMute();
        return;
      }
      cancelPendingPause();
      pendingPauseTimer = window.setTimeout(() => {
        pendingPauseTimer = null;
        const latestRoom = useRoomStore.getState().room;
        const trackChanged = latestRoom?.current?.queueId !== pauseTrackId;
        const trackIsLoading = useAudioStore.getState().trackLoading;
        if (pauseDuringTrackLoad || trackChanged || trackIsLoading) {
          softResumeOnly();
          return;
        }
        applyPauseOrMute();
      }, 120);
    };

    const handleStop = () => {
      // 关闭系统媒体卡片：取消误触发的 pause，只软续播，不改房态/进度
      cancelPendingPause();
      const room = useRoomStore.getState().room;
      if (!room?.current) return;
      if (room.isPlaying) {
        softResumeOnly();
      }
    };

    const handleNext = () => {
      const { room, canControlPlayback } = useRoomStore.getState();
      if (!resolveSystemMediaControlFlags(room, canControlPlayback).nextBound) return;
      void ensureRoomSocketAlive('media_action');
      useAudioStore.getState().setTrackLoading(true);
      void controlsRef.current.skipSong().then((res) => {
        if (!res.success) useAudioStore.getState().setTrackLoading(false);
      });
    };

    const handlePrevious = () => {
      const { room, canControlPlayback } = useRoomStore.getState();
      if (!resolveSystemMediaControlFlags(room, canControlPlayback).prevBound) return;
      void ensureRoomSocketAlive('media_action');
      const current = room?.current;
      const time = current
        ? readLiveMediaPositionSeconds(current.queueId, useAudioStore.getState().smoothPlaybackTime)
        : useAudioStore.getState().smoothPlaybackTime;
      controlsRef.current.seekTo(Math.max(0, time - SEEK_STEP_SEC));
    };

    const syncHandlers = () => {
      const state = useRoomStore.getState();
      const canControl = state.canControlPlayback;
      const canSeek = canSeekInRoom(state.room, canControl);
      const hasTrack = Boolean(state.room?.current);
      const { prevBound, nextBound } = resolveSystemMediaControlFlags(state.room, canControl);

      bindMediaSessionActions({
        play: hasTrack ? handlePlay : undefined,
        pause: hasTrack ? handlePause : undefined,
        nexttrack: hasTrack && nextBound ? handleNext : undefined,
        previoustrack: hasTrack && prevBound ? handlePrevious : undefined,
        seekbackward: hasTrack && canSeek
          ? (details) => {
            void ensureRoomSocketAlive('media_action');
            const step = Number(details.seekOffset) > 0 ? Number(details.seekOffset) : SEEK_STEP_SEC;
            const current = useRoomStore.getState().room?.current;
            const time = current
              ? readLiveMediaPositionSeconds(current.queueId, useAudioStore.getState().smoothPlaybackTime)
              : useAudioStore.getState().smoothPlaybackTime;
            controlsRef.current.seekTo(Math.max(0, time - step));
          }
          : undefined,
        seekforward: hasTrack && canSeek
          ? (details) => {
            void ensureRoomSocketAlive('media_action');
            const step = Number(details.seekOffset) > 0 ? Number(details.seekOffset) : SEEK_STEP_SEC;
            const current = useRoomStore.getState().room?.current;
            const time = current
              ? readLiveMediaPositionSeconds(current.queueId, useAudioStore.getState().smoothPlaybackTime)
              : useAudioStore.getState().smoothPlaybackTime;
            controlsRef.current.seekTo(time + step);
          }
          : undefined,
        seekto: hasTrack && canSeek
          ? (details) => {
            if (typeof details.seekTime !== 'number' || !Number.isFinite(details.seekTime)) return;
            void ensureRoomSocketAlive('media_action');
            controlsRef.current.seekTo(Math.max(0, details.seekTime));
          }
          : undefined,
        stop: hasTrack ? handleStop : undefined,
      });
    };

    const onAudioPlaying = () => {
      // 主音轨起播/切歌出声：强制同步元数据、播放态与真实进度，牢牢钉住 iOS 灵动岛与 Android 锁屏卡片
      refreshAllSystemMedia(true);
    };
    const onAudioMetaOrSeek = () => {
      syncPosition(true);
    };
    const onAudioPause = () => {
      const room = useRoomStore.getState().room;
      if (room?.current && !room.isPlaying) {
        updateMediaSessionPlaybackState('paused', { force: true });
        syncPosition(true);
      }
    };

    const detachAudioListeners = () => {
      if (!trackedAudio) return;
      trackedAudio.removeEventListener('playing', onAudioPlaying);
      trackedAudio.removeEventListener('loadedmetadata', onAudioMetaOrSeek);
      trackedAudio.removeEventListener('durationchange', onAudioMetaOrSeek);
      trackedAudio.removeEventListener('seeked', onAudioMetaOrSeek);
      trackedAudio.removeEventListener('pause', onAudioPause);
      trackedAudio = null;
    };

    const ensureAudioListeners = () => {
      const audio = getSharedAudio();
      if (trackedAudio === audio) return;
      detachAudioListeners();
      trackedAudio = audio;
      audio.addEventListener('playing', onAudioPlaying);
      audio.addEventListener('loadedmetadata', onAudioMetaOrSeek);
      audio.addEventListener('durationchange', onAudioMetaOrSeek);
      audio.addEventListener('seeked', onAudioMetaOrSeek);
      audio.addEventListener('pause', onAudioPause);
    };

    ensureAudioListeners();
    syncHandlers();
    refreshAllSystemMedia(true);

    const unsubRoom = useRoomStore.subscribe((state, prev) => {
      ensureAudioListeners();
      if (
        state.room?.current?.queueId !== prev.room?.current?.queueId
        || state.room?.current?.name !== prev.room?.current?.name
        || state.room?.current?.artist !== prev.room?.current?.artist
        || state.room?.current?.pic !== prev.room?.current?.pic
        || state.room?.isPlaying !== prev.room?.isPlaying
        || state.room?.playbackRate !== prev.room?.playbackRate
        || state.canControlPlayback !== prev.canControlPlayback
        || state.room?.memberSeekEnabled !== prev.room?.memberSeekEnabled
        || state.room?.memberPauseEnabled !== prev.room?.memberPauseEnabled
        || state.room?.systemMediaPlayBound !== prev.room?.systemMediaPlayBound
        || state.room?.systemMediaSkipBound !== prev.room?.systemMediaSkipBound
        || Boolean(state.room?.current) !== Boolean(prev.room?.current)
      ) {
        syncHandlers();
        refreshAllSystemMedia(true);
      }
    });

    const unsubAudio = useAudioStore.subscribe((state, prev) => {
      ensureAudioListeners();
      if (
        state.mediaDurationMs !== prev.mediaDurationMs
        || state.lrcDurationMs !== prev.lrcDurationMs
        || state.playbackVersion !== prev.playbackVersion
        || state.needsAudioUnlock !== prev.needsAudioUnlock
      ) {
        syncPosition(true);
        syncMetadataAndState(state.needsAudioUnlock !== prev.needsAudioUnlock && !state.needsAudioUnlock);
      }
    });

    const unsubSharedAudio = subscribeSharedAudioChange(() => {
      ensureAudioListeners();
    });

    const unsubBridgeSettled = subscribeBackgroundAudioBridgeSettled(() => {
      ensureAudioListeners();
      refreshAllSystemMedia(true);
    });

    const onVisibilityChange = () => {
      ensureAudioListeners();
      if (document.hidden) {
        // 切入后台瞬间切忌强制覆写 MediaMetadata，避免 WebKit 在挂起边界重拉封面图导致灵动岛丢会话
        syncMetadataAndState(false);
        syncPosition(false);
        return;
      }
      refreshAllSystemMedia(true);
    };
    const onRoomRejoined = () => {
      ensureAudioListeners();
      refreshAllSystemMedia(true);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('openmusic:room-rejoined', onRoomRejoined);

    const stopPositionWorker = createWorkerInterval(() => {
      ensureAudioListeners();
      syncPosition(false);
    }, POSITION_DRIFT_POLL_MS);

    return () => {
      cancelPendingPause();
      detachAudioListeners();
      unsubRoom();
      unsubAudio();
      unsubSharedAudio();
      unsubBridgeSettled();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('openmusic:room-rejoined', onRoomRejoined);
      stopPositionWorker();
      clearMediaSession();
    };
  }, [enabled]);
}
