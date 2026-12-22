import { useEffect, useRef, useCallback, useState, type MutableRefObject } from 'react';
import { useRoomStore } from '../stores/roomStore';
import { useAudioStore } from '../stores/audioStore';
import { useSocket, ensureRoomSocketAlive } from '../hooks/useSocket';
import { useMediaSession } from '../hooks/useMediaSession';
import { getTrackKey } from '../api/music';
import { snapSmoothPlaybackTime } from '../hooks/useSmoothPlaybackTime';
import {
  isTrustedMediaDurationSeconds,
  resolveAutoSkipThresholdSeconds,
  resolveDisplayDurationSeconds,
  resolveReferenceDurationSeconds,
  resolveTrackDurationSeconds,
} from '../hooks/useTrackDuration';
import { reportTrackDurationToServer } from '../lib/reportTrackDuration';
import {
  applyTailFadeForTime,
  applyTrackLoudness,
  cancelAudioFade,
  ensureSharedAudioOutputHealthy,
  fadeInSharedAudio,
  getSharedAudioOutput,
  hasSharedAudioOutput,
  resetSharedAudioElement,
  resumeSharedAudioOutput,
  setSharedAudioRouting,
  shouldUseIosSharedWebAudioRouting,
} from '../lib/audioElement';
import type { QueueItem } from '../types';
import { getAudioController } from '../lib/audioController';
import {
  onWeChatBridgeReady,
  ensureIosPlaybackAudioSession,
  playInUserGesture,
  unlockAudioElementInGesture,
  tryPlayWithAutoplayFallback,
  assessPlaybackResult,
  playbackNeedsUnlock,
  isAudioSessionUnlocked,
  markAudioSessionUnlocked,
  resetAudioSessionUnlocked,
  shouldShowUnlockOverlay,
  shouldPromptAudioUnlock,
  shouldProbeAudioUnlock,
  isIOS,
  isMobileDevice,
  isRestrictedAutoplayEnv,
  type PlayResult,
} from '../lib/audioUnlock';
import {
  installBackgroundPlaybackGuards,
  isLikelySystemMediaSuspend,
} from '../lib/backgroundPlayback';
import {
  setBackgroundKeepaliveActive,
} from '../lib/backgroundKeepalive';
import {
  engageBackgroundAudioBridge,
  getSilentWavDataUrl,
  isBackgroundAudioBridgePrimed,
  primeBackgroundAudioBridge,
  releaseBackgroundAudioBridge,
  subscribeBackgroundAudioBridgeSettled,
} from '../lib/backgroundAudioBridge';
import { createWorkerInterval, createWorkerTimeout } from '../lib/workerTimer';
import { ensureGalaxyAudioOutputIfLoaded } from '../lib/galaxyAudioBridge';
import { canSeekInRoom } from '../lib/roomPermissions';
import {
  prefetchUpcomingFromRoom,
  rememberSongUrl,
  resolveSongUrl,
  syncActualQualityFromCache,
  isTrackSourceError,
  isTrackTrialOnly,
  clearTrackSourceError,
  clearTrackCrossSource,
  fetchServiceFallbackEntry,
  invalidateTrackUrlCache,
  invalidateUnloadedSongUrlCache,
  isTrackCrossSource,
  markTrackCrossSource,
  isCachedUrlCrossSource,
  getCachedUrlCrossSourceFrom,
  getTrackCrossSourceFrom,
} from '../lib/songPreloadCache';
import { resolveQishuiLocalPlaybackUrl, retainQishuiPlaybackUrl } from '../lib/qishuiLocalPlayback';
import {
  cacheSongAudio,
  getCachedSongAudio,
  releaseSongAudioSource,
  setSongAudioSource,
  shouldAutoCacheSongAudio,
  songAudioCacheKey,
} from '../lib/songAudioCache';
import { seekAudioTo, isExpectedAudioSeek, finishAudioSeek } from '../lib/audioSeek';
import { emitListeningHeartbeat } from './useSocket';
import { refreshSignedApiUrl, resolveSignedApiUrl, stripApiSignParams } from '../lib/signedApiUrl';
import { isProxiedMediaUrl, isSameOriginMediaUrl, isWebAudioSafeMediaUrl, shouldProxyPlaybackUrl, toProxiedMediaUrl } from '../lib/mediaProxyUrl';
import { shouldProxySongPlaybackUrl } from '../lib/roomVisualPreset';
import {
  classifyMediaPlaybackError,
  isAuthPlaybackError,
  isSourceUnavailableMessage,
  MAX_TEMP_PLAYBACK_RETRIES,
  SourceUnavailableError,
} from '../lib/audioPlaybackError';
import { isHumanCheckPending } from '../lib/humanCheckState';
import { isSessionBootstrapLoginRequired } from '../lib/sessionBootstrap';
import {
  recordSongPlaybackFailure,
  recordSongPlaybackSuccess,
  isPlaybackQualityLockedToLowest,
  lockPlaybackQualityToLowest,
} from '../lib/playbackQualityLock';
import { waitForAudioCanPlay, waitForAudioMinimumReady } from '../lib/audioReady';
import {
  createPlaybackProgressWatchdog,
  createTrackRecoveryTracker,
  isSourceUnavailableRecoveryReason,
  planStalledPlaybackRecovery,
  shouldInvalidateUrlCacheOnRecovery,
  shouldPauseForAudioUnlock,
  shouldWatchdogTriggerReload,
} from '../lib/audioRecoveryPolicy';
import { applyFollowerSync, applyVisibilityResume, applyPostBufferSync, isEndedWhileServerPlaying } from '../lib/playbackSync';
import { resetDriftController } from '../lib/driftController';
import { getClientPlaybackState, getPlaybackTime, optimisticSeekPosition, optimisticSetPlaying, wasLastPlaybackCommitASeek } from '../lib/playbackState';
import { attachAudioBufferingListeners, isAudioBuffering, resetAudioBufferingState, setAudioBufferEndHandler } from '../lib/audioBuffering';
import { alignPlaybackSnapshotForTrack, flushPendingPlaybackSnapshot } from '../lib/playbackSchedule';
import { stopSongPreview } from '../lib/songPreviewPlayer';
import {
  getRoomAudioOwner,
  isRoomAudioTakenOver,
  resetRoomAudioPriority,
} from '../lib/roomAudioPriority';
import { stopChatCardPlayback } from '../lib/chatCardPlayer';
import {
  bindAudioQueueId,
  clearAudioQueueBinding,
  canSyncAudioForQueue,
  getAudioBoundQueueId,
  isAudioBoundToQueue,
  shouldSkipTrackLoad,
} from '../lib/audioTrackBinding';
import { debugLine, debugLog } from '../lib/debugTools';
import {
  getDowngradedQuality,
  getLowestQuality,
  getQualityLabel,
  getUserPlaybackQuality,
} from '../api/music/quality';

const LOCAL_RECOVERY_TOAST_COOLDOWN_MS = 20000;
/** 同一曲本机取链连续失败多少次后，主控请求服务端核实并切歌 */
const SOURCE_ERROR_SERVER_VERIFY_AFTER = 2;
/** 单次取链（含跨源）总超时，避免卡在 loading 拖死全屋 */
const RESOLVE_URL_TIMEOUT_MS = 15000;
/** 主控 loading 过久仍无结果时强制走音源异常切歌 */
const LEADER_LOAD_STUCK_SKIP_MS = 20000;
/** 主控长时间无法把 audio 绑到当前曲时强制切歌（无 duration 时服务端也不会自动推进） */
const LEADER_BIND_MISMATCH_SKIP_MS = 25000;
/** 汽水客户端解密可能受网络和设备性能影响，不能按普通直链时限误判。 */
const QISHUI_LEADER_LOAD_STUCK_SKIP_MS = 100000;
const QISHUI_LEADER_BIND_MISMATCH_SKIP_MS = 105000;
/** 源异常切歌提示节流，避免 watchdog 反复弹 toast */
const SOURCE_ERROR_SKIP_TOAST_COOLDOWN_MS = 20000;
let localRecoveryTimer: (() => void) | null = null;
let localRecoveryQueueId: string | null = null;
let lastLocalRecoveryToastAt = 0;
let lastSourceErrorSkipToastAt = 0;
const localRecoveryTracker = createTrackRecoveryTracker();

function clearLocalRecoveryTimer(queueId?: string): void {
  if (!localRecoveryTimer) return;
  if (queueId && localRecoveryQueueId !== queueId) return;
  localRecoveryTimer();
  localRecoveryTimer = null;
  localRecoveryQueueId = null;
}

function hasPendingLocalRecovery(queueId: string): boolean {
  return Boolean(localRecoveryTimer && localRecoveryQueueId === queueId);
}

function notifyPlaybackToast(message: string, type: 'success' | 'error' = 'error') {
  window.dispatchEvent(new CustomEvent('openmusic:visual-toast', {
    detail: { message, type },
  }));
}

function isSourceUnavailableReason(reason: string): boolean {
  return isSourceUnavailableRecoveryReason(reason);
}

/**
 * 本机播放失败时降到最低音质（仅本机，不影响房间设置），并提示用户。
 * @returns 本次是否新触发了降档
 */
function ensureLowestQualityForLocalRecovery(song: QueueItem): boolean {
  const source = song.source || 'netease';
  // 汽水只提供完整流且无降级音质接口，不对其触发标准档锁定或降级提示
  if (source === 'qishui') return false;
  const current = getUserPlaybackQuality(source);
  const lowest = getLowestQuality(source);
  if (!lowest) return false;

  const alreadyLowest = Boolean(
    current && (current === lowest || isPlaybackQualityLockedToLowest()),
  );
  if (alreadyLowest) return false;

  lockPlaybackQualityToLowest();
  invalidateTrackUrlCache(song);
  return true;
}

function sourceSkipMessage(song: QueueItem) {
  return isTrackTrialOnly(song) ? '这首歌仅提供试听，正在跳过…' : '音源异常，正在跳过…';
}

function notifyLocalRecoveryToast(
  song: QueueItem,
  options: { qualityDowngraded: boolean; reason: string },
) {
  const now = Date.now();
  if (now - lastLocalRecoveryToastAt < LOCAL_RECOVERY_TOAST_COOLDOWN_MS) return;
  lastLocalRecoveryToastAt = now;

  if (isSourceUnavailableReason(options.reason)) {
    notifyPlaybackToast(isTrackTrialOnly(song) ? '这首歌仅提供试听，正在重试完整版…' : '音源异常，正在确认…', 'error');
    return;
  }

  const source = song.source || 'netease';
  const lowestLabel = getQualityLabel(getLowestQuality(source) || undefined, source);
  if (options.qualityDowngraded) {
    notifyPlaybackToast(`网络不稳定，已自动切换为「${lowestLabel}」并重试`, 'error');
    return;
  }
  notifyPlaybackToast('网络不稳定，正在重试加载', 'error');
}

/** 播放出错/卡顿时换发新签名并续播，避免 om_ts 过期后 Range 请求 403 */
async function reloadAudioWithFreshSign(
  audio: HTMLAudioElement,
  targetQueueId: string,
  resumePlayback: (audio: HTMLAudioElement, queueId: string) => Promise<void>,
): Promise<void> {
  if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;
  const checkStillValid = () => {
    if (getAudioController().audio !== audio) return false;
    const live = useRoomStore.getState().room;
    return live?.current?.queueId === targetQueueId && isAudioBoundToQueue(audio, targetQueueId);
  };
  if (!checkStillValid()) return;
  const prevSrc = audio.currentSrc || audio.src;
  if (!prevSrc) {
    audio.load();
    await resumePlayback(audio, targetQueueId);
    return;
  }
  let fresh: string;
  try {
    fresh = (await refreshSignedApiUrl(prevSrc)) || prevSrc;
  } catch (error) {
    if (isAuthPlaybackError(error) || isSessionBootstrapLoginRequired()) {
      audio.pause();
      return;
    }
    throw error;
  }
  if (!checkStillValid()) return;
  const normalizedPrev = (() => {
    try { return new URL(prevSrc, window.location.origin).href; } catch { return prevSrc; }
  })();
  const normalizedFresh = (() => {
    try { return new URL(fresh, window.location.origin).href; } catch { return fresh; }
  })();
  const resumeAt = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
  // 若代理流仍在正常加载且地址未变，勿调 load() 清空已有缓冲重头拉取
  if (normalizedFresh === normalizedPrev && !audio.error && audio.networkState === HTMLMediaElement.NETWORK_LOADING) {
    await resumePlayback(audio, targetQueueId);
    return;
  }
  if (normalizedFresh !== normalizedPrev) {
    audio.src = fresh;
  }
  audio.load();
  if (resumeAt > 0) {
    await waitForAudioMinimumReady(audio);
    if (!checkStillValid()) return;
    try {
      seekAudioTo(audio, resumeAt);
    } catch {
      // ignore
    }
  }
  await resumePlayback(audio, targetQueueId);
}

let audioListenersAttached = false;
let audioListenersTarget: HTMLAudioElement | null = null;
let enforcingFollowerSeek = false;

/** 播放中低频漂移校准（非 RAF，避免高频 seek） */
const CALIBRATION_INTERVAL_MS = 6000;
/** 音源脱节时重试 load 的最小间隔 */
const LOAD_WATCHDOG_INTERVAL_MS = 4000;
/** 检测“界面走进度但本机音频停滞/无声”的轮询间隔 */
const PROGRESS_STALL_POLL_MS = 1500;

type LoadLock = {
  queueId: string | null;
  gen: number;
};

const EMPTY_LOAD_LOCK: LoadLock = { queueId: null, gen: 0 };

function releaseLoadLock(lockRef: { current: LoadLock }, queueId: string, gen: number): void {
  const lock = lockRef.current;
  if (lock.queueId === queueId && lock.gen === gen) {
    lockRef.current = EMPTY_LOAD_LOCK;
  }
}

interface AudioRuntime {
  audioRef: MutableRefObject<HTMLAudioElement | null>;
  endedTrackKey: MutableRefObject<string | null>;
  skippingRef: MutableRefObject<boolean>;
  intentionalLocalPauseRef: MutableRefObject<boolean>;
  /** 切歌/换源窗口：禁止 pause/ended/MediaSession 自动 play，避免旧曲被 seek 0 后闪播 */
  suppressAutoResumeRef: MutableRefObject<boolean>;
  currentLoudnessRef: MutableRefObject<{ gain?: number; peak?: number; lra?: number } | undefined>;
  tempRetries: MutableRefObject<number>;
  lowestFallbackAttempted: MutableRefObject<boolean>;
  successRecordedTrackKey: MutableRefObject<string | null>;
  stallRetryTimer: MutableRefObject<(() => void) | null>;
  /** 首次解密较慢时，metadata 到达后补一次播放和进度对齐 */
  readyRecoveryTimer: MutableRefObject<(() => void) | null>;
  /** 曲末播完后兜底核对房间是否推进，避免静默脱节停播 */
  endedAuditTimer: MutableRefObject<(() => void) | null>;
  loadGeneration: MutableRefObject<number>;
  /** 主控本机失败：仅本地重试，不触发全屋切歌 */
  scheduleLocalRecovery: (song: QueueItem, reason: string) => void;
  recoverStalledPlayback: (
    song: QueueItem,
    triggerReason: 'audio_stalled' | 'progress_watchdog' | 'sync_play_stalled',
    forcedStage?: number,
  ) => void;
  requestSkip: (options?: {
    bypassThrottle?: boolean;
    reason?: 'manual' | 'source_error' | 'system';
  }) => boolean;
  finishSong: (queueId: string) => Promise<{ success: boolean; error?: string }>;
  resumeRecoveredAudio: (audio: HTMLAudioElement, queueId: string) => Promise<void>;
  recoverReadyAudio: (audio: HTMLAudioElement) => void;
}

let activeAudioRuntime: AudioRuntime | null = null;

const UNLOCK_POLL_MS = isMobileDevice() ? 120 : 800;

function trackKeyOf(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>) {
  return getTrackKey(song);
}

function revertUnauthorizedSeek(audio: HTMLAudioElement): void {
  const { room: live, canControlPlayback } = useRoomStore.getState();
  if (canSeekInRoom(live, canControlPlayback)) return;
  const current = live?.current;
  if (!current || !isAudioBoundToQueue(audio, current.queueId)) return;
  if (isExpectedAudioSeek(audio)) return;

  const state = getClientPlaybackState();
  const expected = state?.trackId === current.queueId
    ? getPlaybackTime(state)
    : (live.currentTime ?? 0);
  if (!Number.isFinite(expected) || Math.abs(audio.currentTime - expected) < 0.15) return;

  enforcingFollowerSeek = true;
  try {
    seekAudioTo(audio, Math.max(0, expected));
    snapSmoothPlaybackTime(expected);
  } finally {
    enforcingFollowerSeek = false;
  }
}

function durationSources() {
  const { lrcDurationMs, lrcTrackKey, mediaDurationMs, mediaTrackKey } = useAudioStore.getState();
  return { lrcDurationMs, lrcTrackKey, mediaDurationMs, mediaTrackKey };
}

function capSeekTime(time: number, song: QueueItem | null | undefined, mediaDur: number): number {
  const sources = durationSources();
  const referenceDur = song ? resolveReferenceDurationSeconds(song, sources) : 0;
  const fileDur = isTrustedMediaDurationSeconds(mediaDur, referenceDur) ? mediaDur : 0;
  const trackDur = song ? resolveTrackDurationSeconds(song, sources) : 0;
  const displayDur = song ? resolveDisplayDurationSeconds(song, sources) : fileDur;
  const capBase = fileDur || trackDur || (song ? resolveAutoSkipThresholdSeconds(song, sources, fileDur) : 0) || displayDur;
  const cap = capBase > 0 ? capBase - 0.05 : time;
  return Math.max(0, Math.min(time, cap));
}

function tryFlushPendingSnapshot(): boolean {
  return flushPendingPlaybackSnapshot();
}

function syncMediaDuration(audio: HTMLAudioElement, song: QueueItem, trackKey: string) {
  const dur = audio.duration;
  const referenceDur = resolveReferenceDurationSeconds(song, durationSources());
  if (!isTrustedMediaDurationSeconds(dur, referenceDur)) return;
  const durationMs = Math.round(dur * 1000);
  useAudioStore.getState().setMediaDuration(trackKey, durationMs);
  reportTrackDurationToServer(song.queueId, durationMs);
}

interface UseAudioPlayerOptions {
  tvMode?: boolean;
}

export function useAudioPlayer(options: UseAudioPlayerOptions = {}) {
  const tvMode = options.tvMode ?? false;
  const controller = getAudioController();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const room = useRoomStore((s) => s.room);
  const isPlaybackLeader = useRoomStore((s) => s.isPlaybackLeader);
  const trackLoading = useAudioStore((s) => s.trackLoading);
  const setTrackLoading = useAudioStore((s) => s.setTrackLoading);
  const setLrcDuration = useAudioStore((s) => s.setLrcDuration);
  const setMediaDuration = useAudioStore((s) => s.setMediaDuration);
  const setSeekPlayback = useAudioStore((s) => s.setSeekPlayback);
  const setLocalPlayback = useAudioStore((s) => s.setLocalPlayback);
  const setSoftResumeLocalAudio = useAudioStore((s) => s.setSoftResumeLocalAudio);
  const setNeedsAudioUnlock = useAudioStore((s) => s.setNeedsAudioUnlock);
  const needsAudioUnlock = useAudioStore((s) => s.needsAudioUnlock);
  const setRetryPlayback = useAudioStore((s) => s.setRetryPlayback);
  const playbackVersion = useAudioStore((s) => s.playbackVersion);
  const trackReloadNonce = useAudioStore((s) => s.trackReloadNonce);
  const { togglePlay, seek, skipSong, finishSong, requestSkip: requestSkipVote, reportPlaybackMedia } = useSocket();

  useEffect(() => {
    const rate = Number(room?.playbackRate ?? 1);
    const nextRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    controller.enqueue(() => {
      resetDriftController(controller.audio, nextRate);
    });
  }, [controller, room?.playbackRate]);


  const endedTrackKey = useRef<string | null>(null);
  const loadGeneration = useRef(0);
  const loadLockRef = useRef<LoadLock>(EMPTY_LOAD_LOCK);
  const lastTrackReloadNonceRef = useRef(0);
  const [loadRetryNonce, setLoadRetryNonce] = useState(0);
  const skippingRef = useRef(false);
  /** 本端主动 pause 时抑制 pause 事件里的自动续播 */
  const intentionalLocalPauseRef = useRef(false);
  const intentionalLocalPauseTimerRef = useRef<number | null>(null);
  /** 切歌取链/换源完成前禁止任何自动 play（后台节流时窗口更长） */
  const suppressAutoResumeRef = useRef(false);
  const justSkippedRef = useRef(false);
  const prevQueueIdRef = useRef<string | null>(null);
  const tempRetries = useRef(0);
  const lowestFallbackAttempted = useRef(false);
  const successRecordedTrackKey = useRef<string | null>(null);
  const stallRetryTimer = useRef<(() => void) | null>(null);
  const readyRecoveryTimer = useRef<(() => void) | null>(null);
  const endedAuditTimer = useRef<(() => void) | null>(null);
  const stuckUnreadySinceRef = useRef<{ queueId: string; since: number } | null>(null);
  const lastSkipAt = useRef(0);
  const wasLeaderRef = useRef(isPlaybackLeader);
  const resolveFailCountRef = useRef<{ queueId: string; count: number } | null>(null);
  /** 当前曲目本地汽水解密任务；切歌时立即终止，避免旧曲继续占用浏览器 CPU/带宽。 */
  const qishuiLocalAbortRef = useRef<AbortController | null>(null);
  const audioCacheAbortRef = useRef<AbortController | null>(null);
  const loadWaitAbortRef = useRef<AbortController | null>(null);
  const currentLoudnessRef = useRef<{ gain?: number; peak?: number; lra?: number } | undefined>(undefined);
  const playbackProgressWatchdogRef = useRef(createPlaybackProgressWatchdog());
  const stallRecoveryInFlightRef = useRef<{ queueId: string } | null>(null);
  const initAudioRef = useRef<(() => HTMLAudioElement) | null>(null);
  const recoverStalledPlaybackRef = useRef<AudioRuntime['recoverStalledPlayback'] | null>(null);
  const scheduleLocalRecoveryRef = useRef<AudioRuntime['scheduleLocalRecovery'] | null>(null);

  const shouldSkipForEndedTrackKey = useCallback((song: QueueItem, audio: HTMLAudioElement): boolean => {
    if (isEndedWhileServerPlaying(audio, song)) return false;
    return endedTrackKey.current === trackKeyOf(song);
  }, []);

  const handleBeyondDuration = useCallback((song: QueueItem) => {
    const live = useRoomStore.getState();
    if (document.hidden && live.room?.isPlaying) {
      engageBackgroundAudioBridge('beyond_duration');
    }
    if (!live.isPlaybackLeader) {
      void ensureRoomSocketAlive('track_ended');
      return;
    }
    void finishSong(song.queueId).then((res) => {
      if (!res.success) {
        void ensureRoomSocketAlive('track_ended');
      }
    });
  }, [finishSong]);

  const playAudio = useCallback(async (audio: HTMLAudioElement) => {
    if (isRoomAudioTakenOver()) {
      if (!audio.paused) audio.pause();
      return 'played' as PlayResult;
    }
    const result = await tryPlayWithAutoplayFallback(audio, tvMode);
    return assessPlaybackResult(audio, result);
  }, [tvMode]);

  const applyPlaybackResult = useCallback((
    result: PlayResult,
    audio: HTMLAudioElement,
    liveRoom: NonNullable<typeof room>,
  ) => {
    if (isRoomAudioTakenOver()) {
      if (!audio.paused) audio.pause();
      return;
    }
    const latestRoom = useRoomStore.getState().room;
    if (
      !latestRoom?.current
      || !liveRoom.current
      || latestRoom.id !== liveRoom.id
      || !latestRoom.isPlaying
      || controller.audio !== audio
      || !isAudioBoundToQueue(audio, latestRoom.current.queueId)
      || trackKeyOf(latestRoom.current) !== trackKeyOf(liveRoom.current)
    ) {
      return;
    }

    if (playbackNeedsUnlock(result, audio)) {
      const stillLoading = useAudioStore.getState().trackLoading;
      if (!stillLoading && skippingRef.current) return;
      if (stillLoading && !isRestrictedAutoplayEnv()) return;
      if (stillLoading && !audio.src) return;

      // 元素本身并未暂停，却被 verifyPlaybackStarted 判定未前进：属于流卡顿/解码器假死而非自动播放受限
      if (result === 'error' && !audio.paused && !audio.ended) {
        recoverStalledPlaybackRef.current?.(latestRoom.current, 'sync_play_stalled');
        return;
      }

      if (isAudioSessionUnlocked()) {
        // 后台单次播放受阻/缓冲超时，不可重置已解锁标记，否则后续自动切歌与看门狗会全部锁死在 waitingForAudioUnlock
        if (document.hidden) {
          if (latestRoom.isPlaying) {
            engageBackgroundAudioBridge('background_play_retry');
          }
          scheduleLocalRecoveryRef.current?.(latestRoom.current, 'playback_stalled');
          return;
        }
        controller.enqueue(async () => {
          const live = useRoomStore.getState().room;
          if (!live?.isPlaying || !live.current || live.id !== latestRoom.id || live.current.queueId !== latestRoom.current?.queueId
            || controller.audio !== audio || !isAudioBoundToQueue(audio, live.current.queueId) || isRoomAudioTakenOver()) return;
          const retry = await playAudio(audio);
          if (playbackNeedsUnlock(retry, audio) && audio.paused && controller.audio === audio
            && useRoomStore.getState().room?.current?.queueId === live.current.queueId
            && useRoomStore.getState().room?.isPlaying && !isRoomAudioTakenOver()) {
            if (document.hidden) {
              scheduleLocalRecoveryRef.current?.(live.current, 'playback_stalled');
              return;
            }
            resetAudioSessionUnlocked();
            if (shouldShowUnlockOverlay()) {
              useAudioStore.getState().setNeedsAudioUnlock(true);
            }
          }
        });
        return;
      }
      if (shouldShowUnlockOverlay()) {
        setNeedsAudioUnlock(true);
      }
      return;
    }
    setNeedsAudioUnlock(false);
  }, [controller, playAudio, setNeedsAudioUnlock]);

  const resumeRecoveredAudio = useCallback(async (audio: HTMLAudioElement, queueId: string) => {
    const live = useRoomStore.getState().room;
    if (live?.current?.queueId !== queueId || !live.isPlaying || controller.audio !== audio
      || !isAudioBoundToQueue(audio, queueId) || isRoomAudioTakenOver()) return;
    alignPlaybackSnapshotForTrack(audio, queueId, { seedFromRoom: !useAudioStore.getState().trackLoading });
    const latest = useRoomStore.getState().room;
    if (!latest?.isPlaying || latest.id !== live.id || latest.current?.queueId !== queueId) return;
    const result = await playAudio(audio);
    applyPlaybackResult(result, audio, latest);
  }, [controller, playAudio, applyPlaybackResult]);

  const prepareRecoveryUrl = useCallback(async (url: string, source: QueueItem['source'], keepProxy = false) => {
    const useProxy = source !== 'qishui'
      && shouldProxyPlaybackUrl(url, keepProxy || shouldProxySongPlaybackUrl());
    const routedUrl = useProxy ? toProxiedMediaUrl(url) : url;
    return (await resolveSignedApiUrl(routedUrl)) || routedUrl;
  }, []);

  const replaceRecoverySource = useCallback(async (
    previousAudio: HTMLAudioElement,
    queueId: string,
    url: string,
    { resumeAt = 0, rebuild = false }: { resumeAt?: number; rebuild?: boolean } = {},
  ) => {
    const live = useRoomStore.getState().room;
    if (live?.current?.queueId !== queueId || controller.audio !== previousAudio
      || !isAudioBoundToQueue(previousAudio, queueId)) return;

    const safeOutput = isWebAudioSafeMediaUrl(url);
    suppressAutoResumeRef.current = true;
    let audio = previousAudio;
    try {
      previousAudio.pause();
      // iOS 后台严禁销毁重建 <audio> 元素，否则新元素丢失用户手势授权导致后续 NotAllowedError 与灵动岛丢失
      const allowRebuild = rebuild && !(isIOS() && typeof document !== 'undefined' && document.hidden);
      const rebuiltForRouting = !safeOutput && setSharedAudioRouting(false, { preserveQueue: true });
      if (allowRebuild && !rebuiltForRouting) resetSharedAudioElement({ preserveQueue: true });
      if (allowRebuild || rebuiltForRouting) audio = initAudioRef.current?.() ?? controller.audio;
      const visualProxy = shouldProxySongPlaybackUrl();
      if (safeOutput && (shouldUseIosSharedWebAudioRouting(useAudioStore.getState().volume, visualProxy) || visualProxy)) {
        setSharedAudioRouting(true);
      }
      releaseSongAudioSource(audio);
      applyTrackLoudness(currentLoudnessRef.current);
      audio.src = url;
      bindAudioQueueId(audio, queueId);
      audio.load();
      if (resumeAt > 0) {
        await waitForAudioMinimumReady(audio);
        if (controller.audio !== audio || useRoomStore.getState().room?.current?.queueId !== queueId
          || !isAudioBoundToQueue(audio, queueId)) return;
        try { seekAudioTo(audio, resumeAt); } catch { /* metadata 尚未就绪 */ }
      }
    } finally {
      if (controller.audio === audio && useRoomStore.getState().room?.current?.queueId === queueId) {
        suppressAutoResumeRef.current = false;
      }
    }
    await resumeRecoveredAudio(audio, queueId);
  }, [controller, resumeRecoveredAudio]);

  const handleSyncResult = useCallback((
    result: Awaited<ReturnType<typeof applyFollowerSync>>,
    audio: HTMLAudioElement,
    liveRoom: NonNullable<typeof room>,
    song: QueueItem,
  ) => {
    if (result === 'beyond_duration') {
      const mediaDur = audio.duration;
      if (Number.isFinite(mediaDur) && mediaDur > 0) {
        reportTrackDurationToServer(song.queueId, Math.round(mediaDur * 1000));
      }
      handleBeyondDuration(song);
      return;
    }
    if (result === 'blocked' || result === 'error') {
      applyPlaybackResult(result, audio, liveRoom);
    } else if (result === 'played') {
      endedTrackKey.current = null;
      setNeedsAudioUnlock(false);
    }
  }, [applyPlaybackResult, handleBeyondDuration, setNeedsAudioUnlock]);

  const enqueuePause = useCallback(() => {
    // 先同步抬闸，再入队 pause：后台队列延迟时也能挡住 pause 自动续播
    suppressAutoResumeRef.current = true;
    controller.enqueue(() => {
      clearAudioQueueBinding(controller.audio);
      controller.audio.pause();
    });
  }, [controller]);

  const applySync = useCallback((
    options: { forceZero?: boolean; forceTime?: number; forceCorrection?: boolean; afterTrackLoad?: boolean } = {},
  ) => {
    const queueId = useRoomStore.getState().room?.current?.queueId;
    controller.enqueue(async () => {
      // 本机被更高优先级占用（试听 / 聊天音乐卡片）时禁止跟播，避免抢回音频输出
      if (isRoomAudioTakenOver()) return;
      const liveRoom = useRoomStore.getState().room;
      if (!liveRoom?.current || skippingRef.current) return;
      const song = liveRoom.current;
      if (song.queueId !== queueId) return;
      const audio = controller.audio;
      if (!isAudioBoundToQueue(audio, song.queueId)) return;
      if (shouldSkipForEndedTrackKey(song, audio)) return;
      if (!alignPlaybackSnapshotForTrack(audio, song.queueId, { seedFromRoom: !useAudioStore.getState().trackLoading })) return;
      if (!audio.src) return;
      let forceTime = options.forceTime;
      if (options.afterTrackLoad) {
        const state = getClientPlaybackState();
        const target = state ? getPlaybackTime(state) : Math.max(0, Number(liveRoom.currentTime) || 0);
        const remoteSeek = wasLastPlaybackCommitASeek();
        const roomPlaying = useRoomStore.getState().room?.isPlaying;
        if (!roomPlaying || audio.paused || audio.currentTime <= 0 || Math.abs(target - audio.currentTime) >= 6 || remoteSeek) {
          forceTime = roomPlaying && !remoteSeek && target < 6 && audio.currentTime < 1 ? 0 : target;
        }
      }
      const result = await applyFollowerSync(audio, {
        song,
        capTime: (time, mediaDur) => capSeekTime(time, song, mediaDur),
        tvMode,
        forceZero: options.forceZero,
        forceTime,
        forceCorrection: options.forceCorrection,
      });

      handleSyncResult(result, audio, liveRoom, song);
    });
  }, [controller, tvMode, shouldSkipForEndedTrackKey, handleSyncResult]);

  const recoverReadyAudio = useCallback((audio: HTMLAudioElement) => {
    if (isRoomAudioTakenOver() || skippingRef.current) return;
    // loadedmetadata/loadeddata 早于 canplay，加载缓冲期间不提前触发强制跳转与开播
    if (useAudioStore.getState().trackLoading) return;
    const liveRoom = useRoomStore.getState().room;
    if (!liveRoom?.current || !liveRoom.isPlaying) return;
    if (!isAudioBoundToQueue(audio, liveRoom.current.queueId)) return;
    if (audio.readyState < HTMLMediaElement.HAVE_METADATA) return;

    if (!alignPlaybackSnapshotForTrack(audio, liveRoom.current.queueId)) return;
    const playbackState = getClientPlaybackState();
    const targetTime = playbackState
      ? getPlaybackTime(playbackState)
      : Math.max(0, Number(liveRoom.currentTime) || 0);
    if (!audio.paused && audio.currentTime > 0.05 && Math.abs(targetTime - audio.currentTime) < 6) {
      return;
    }
    // 曲首刚开播（< 6s）且本机已在头部时保持从 0s 连续播放，避免 loadeddata 晚到触发二次跳秒
    applySync({ forceTime: targetTime < 6 && audio.currentTime < 1 ? 0 : targetTime });
  }, [applySync]);

  const applyVisibilitySync = useCallback(() => {
    controller.enqueue(async () => {
      if (isRoomAudioTakenOver()) return;
      const liveRoom = useRoomStore.getState().room;
      if (!liveRoom?.current || !liveRoom.isPlaying || skippingRef.current) return;
      const song = liveRoom.current;
      const audio = controller.audio;
      if (!isAudioBoundToQueue(audio, song.queueId)) return;
      if (shouldSkipForEndedTrackKey(song, audio)) return;
      if (!alignPlaybackSnapshotForTrack(audio, song.queueId)) return;
      if (!audio.src) return;

      // 长时间后台后媒体可能 error / 签名失效，先换签再续播
      if (audio.error || audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
        await reloadAudioWithFreshSign(audio, song.queueId, resumeRecoveredAudio);
        const latestAfterReload = useRoomStore.getState().room;
        if (!latestAfterReload?.current || latestAfterReload.current.queueId !== song.queueId || !latestAfterReload.isPlaying || isRoomAudioTakenOver()) return;
      }

      const result = await applyVisibilityResume(audio, {
        song,
        capTime: (time, mediaDur) => capSeekTime(time, song, mediaDur),
        tvMode,
      });
      const latestAfterResume = useRoomStore.getState().room;
      if (!latestAfterResume?.current || latestAfterResume.current.queueId !== song.queueId || !latestAfterResume.isPlaying || isRoomAudioTakenOver()) return;

      // 媒体错误时先换签重试；若外链 CDN 签名本身过期仍失败，失效缓存强制重新取链续播
      if (result === 'error' && audio.paused && latestAfterResume.isPlaying) {
        await reloadAudioWithFreshSign(audio, song.queueId, resumeRecoveredAudio);
        const latestAfterRetryReload = useRoomStore.getState().room;
        if (!latestAfterRetryReload?.current || latestAfterRetryReload.current.queueId !== song.queueId || !latestAfterRetryReload.isPlaying || isRoomAudioTakenOver()) return;
        const retry = await applyVisibilityResume(audio, {
          song,
          capTime: (time, mediaDur) => capSeekTime(time, song, mediaDur),
          tvMode,
        });
        const latestAfterRetry = useRoomStore.getState().room;
        if (!latestAfterRetry?.current || latestAfterRetry.current.queueId !== song.queueId || !latestAfterRetry.isPlaying || isRoomAudioTakenOver()) return;
        if (retry === 'error' && audio.paused) {
          invalidateTrackUrlCache(song);
          clearAudioQueueBinding(audio);
          loadLockRef.current = EMPTY_LOAD_LOCK;
          localRecoveryTracker.reset(song.queueId);
          setLoadRetryNonce((count) => count + 1);
          return;
        }
        handleSyncResult(retry, audio, latestAfterRetry, song);
        return;
      }

      handleSyncResult(result, audio, latestAfterResume, song);
    });
  }, [controller, tvMode, shouldSkipForEndedTrackKey, handleSyncResult, resumeRecoveredAudio]);

  /**
   * 本机加载或播放失败时按指数退避与上限做本地恢复，避免看门狗与定时器互抢穿透后端取链
   */
  const scheduleLocalRecovery = useCallback((song: QueueItem, reason: string) => {
    if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;
    const queueId = song.queueId;
    if (hasPendingLocalRecovery(queueId)) return;

    loadWaitAbortRef.current?.abort();
    loadWaitAbortRef.current = null;
    clearLocalRecoveryTimer();

    const isHidden = typeof document !== 'undefined' && document.hidden;
    const attemptState = localRecoveryTracker.nextAttempt(queueId, reason, isHidden);
    if (attemptState.exhausted || attemptState.delayMs === null) {
      debugLog('local_playback_recovery_exhausted', debugLine({
        reason,
        queueId,
        attempts: attemptState.attempt,
        hidden: isHidden,
      }));
      return;
    }

    const sourceIssue = isSourceUnavailableReason(reason);
    const qualityDowngraded = (sourceIssue || reason === 'source_error_rejected')
      ? false
      : ensureLowestQualityForLocalRecovery(song);
    notifyLocalRecoveryToast(song, { qualityDowngraded, reason });

    const delayMs = attemptState.delayMs;
    const shouldInvalidateCache = shouldInvalidateUrlCacheOnRecovery(reason, attemptState.attempt);

    debugLog('local_playback_recovery', debugLine({
      reason,
      queueId,
      attempt: attemptState.attempt,
      delayMs,
      qualityDowngraded,
      invalidateCache: shouldInvalidateCache,
      skipRoom: false,
    }));

    localRecoveryQueueId = queueId;
    localRecoveryTimer = createWorkerTimeout(() => {
      localRecoveryTimer = null;
      localRecoveryQueueId = null;

      const live = useRoomStore.getState().room?.current;
      if (!live || live.queueId !== queueId) return;

      clearTrackSourceError(live);
      if (shouldInvalidateCache) {
        invalidateTrackUrlCache(live);
      }
      tempRetries.current = 0;
      if (attemptState.attempt <= 1) {
        lowestFallbackAttempted.current = false;
      }
      loadLockRef.current = EMPTY_LOAD_LOCK;
      setLoadRetryNonce((count) => count + 1);
    }, delayMs);
  }, []);
  scheduleLocalRecoveryRef.current = scheduleLocalRecovery;

  /**
   * 本机播放态下 audio.currentTime 停滞 / stalled / 假播时的阶梯自愈：
   * 直链切代理 → 降一档音质并重建 <audio>（释放卡死解码器/高采样输出流）→ 本地退避恢复。
   */
  const recoverStalledPlayback = useCallback((
    song: QueueItem,
    triggerReason: 'audio_stalled' | 'progress_watchdog' | 'sync_play_stalled',
    forcedStage?: number,
  ) => {
    if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;
    if (skippingRef.current || isRoomAudioTakenOver()) return;
    const targetQueueId = song.queueId;
    if (hasPendingLocalRecovery(targetQueueId) || localRecoveryTracker.isExhausted(targetQueueId)) return;
    if (stallRecoveryInFlightRef.current?.queueId === targetQueueId) return;

    const liveBefore = useRoomStore.getState().room;
    if (!liveBefore?.current || liveBefore.current.queueId !== targetQueueId || !liveBefore.isPlaying) return;

    const stage = forcedStage ?? playbackProgressWatchdogRef.current.markRecoveryTriggered(targetQueueId, Date.now());
    const audioBefore = controller.audio;
    const generation = loadGeneration.current;
    const isCurrentRecovery = () => loadGeneration.current === generation
      && useRoomStore.getState().room?.current?.queueId === targetQueueId
      && controller.audio === audioBefore
      && isAudioBoundToQueue(audioBefore, targetQueueId);
    const currentSrc = audioBefore.currentSrc || audioBefore.src || '';
    const source = song.source || 'netease';
    const isQishui = source === 'qishui';
    const isProxied = Boolean(currentSrc && isProxiedMediaUrl(currentSrc));
    const canProxy = Boolean(!isQishui && currentSrc && !isProxied && !isSameOriginMediaUrl(currentSrc));
    const activeQuality = isPlaybackQualityLockedToLowest()
      ? getLowestQuality(source)
      : getUserPlaybackQuality(source);
    const canDowngradeQuality = !isQishui && Boolean(activeQuality && getDowngradedQuality(source, activeQuality));

    const action = planStalledPlaybackRecovery({
      stage,
      isProxied,
      canProxy,
      canDowngradeQuality,
      isQishui,
    });

    const rawAudioTime = Number.isFinite(audioBefore.currentTime) ? audioBefore.currentTime : 0;
    const pbState = getClientPlaybackState();
    const roomTime = pbState && (!pbState.trackId || pbState.trackId === targetQueueId)
      ? getPlaybackTime(pbState)
      : Math.max(0, Number(liveBefore.currentTime) || 0);
    const resumeAt = capSeekTime(rawAudioTime > 0.25 ? rawAudioTime : roomTime, song, audioBefore.duration);

    debugLog('audio_stall_recovery', debugLine({
      queueId: targetQueueId,
      trigger: triggerReason,
      stage,
      action,
      readyState: audioBefore.readyState,
      networkState: audioBefore.networkState,
      seeking: audioBefore.seeking,
      audioTime: Number(rawAudioTime.toFixed(3)),
      resumeAt: Number(resumeAt.toFixed(3)),
      proxied: isProxied,
    }));

    const recovery = { queueId: targetQueueId };
    stallRecoveryInFlightRef.current = recovery;

    const applyUrlOnAudio = async (nextUrl: string, rebuildElement: boolean) => {
      await controller.exec(async () => {
        const liveNow = useRoomStore.getState().room;
        if (!isCurrentRecovery() || !liveNow?.isPlaying || isRoomAudioTakenOver()) {
          return;
        }
        await replaceRecoverySource(audioBefore, targetQueueId, nextUrl, {
          resumeAt: resumeAt > 0.25 ? resumeAt : 0,
          rebuild: rebuildElement,
        });
      });
    };

    void (async () => {
      try {
        if (action === 'switch_proxy') {
          const proxied = toProxiedMediaUrl(currentSrc);
          if (proxied && proxied !== currentSrc) {
            const signedProxied = await refreshSignedApiUrl(proxied);
            if (signedProxied) {
              await applyUrlOnAudio(signedProxied, false);
              return;
            }
          }
        }

        if (action === 'downgrade_quality') {
          invalidateTrackUrlCache(song);
          const fallbackEntry = await fetchServiceFallbackEntry(song, { lockGlobalLowest: false });
          const liveNow = useRoomStore.getState().room;
          if (!isCurrentRecovery() || !liveNow?.isPlaying) return;
          if (fallbackEntry?.url) {
            currentLoudnessRef.current = fallbackEntry.loudness;
            const fallbackCrossSource = Boolean(fallbackEntry.crossSource);
            const fallbackSource = fallbackCrossSource
              ? (fallbackEntry.crossSourceFrom || getCachedUrlCrossSourceFrom(song) || song.source || 'netease')
              : (song.source || 'netease');
            if (fallbackCrossSource) {
              markTrackCrossSource(song, fallbackSource);
            } else {
              clearTrackCrossSource(song);
            }
            useAudioStore.getState().setActualMedia(trackKeyOf(song), {
              qualityLabel: fallbackEntry.qualityLabel ?? null,
              source: fallbackSource,
            });
            const signedFallback = await prepareRecoveryUrl(fallbackEntry.url, fallbackSource, isProxied);
            rememberSongUrl(
              trackKeyOf(song),
              signedFallback,
              fallbackEntry.qualityLabel,
              fallbackCrossSource,
              fallbackCrossSource ? fallbackSource : undefined,
              fallbackEntry.loudness,
              fallbackEntry.duration,
            );
            await applyUrlOnAudio(signedFallback, true);
            const nextLabel = useAudioStore.getState().actualQualityByTrack[trackKeyOf(song)];
            const now = Date.now();
            if (now - lastLocalRecoveryToastAt >= LOCAL_RECOVERY_TOAST_COOLDOWN_MS) {
              lastLocalRecoveryToastAt = now;
              notifyPlaybackToast(
                nextLabel ? `当前音频流卡顿，已切至「${nextLabel}」续播` : '当前音频流卡顿，已自动切换音质续播',
                'error',
              );
            }
            return;
          }
        }

        if (action === 'rebuild_audio') {
          let targetUrl = currentSrc && !currentSrc.startsWith('blob:') ? currentSrc : '';
          if (!targetUrl) {
            const resolved = await resolveSongUrl(song, { refresh: true }).catch(() => null);
            targetUrl = resolved?.url || '';
          }
          const liveNow = useRoomStore.getState().room;
          if (!isCurrentRecovery() || !liveNow?.isPlaying) return;
          if (targetUrl) {
            const routed = await prepareRecoveryUrl(targetUrl, getTrackCrossSourceFrom(song) || song.source);
            const signed = (await refreshSignedApiUrl(routed)) || routed;
            await applyUrlOnAudio(signed, true);
            return;
          }
        }

        if (action === 'reload_same') {
          await controller.exec(async () => {
            if (!isCurrentRecovery()) return;
            await reloadAudioWithFreshSign(audioBefore, targetQueueId, resumeRecoveredAudio);
          });
          return;
        }

        const liveFallback = useRoomStore.getState().room;
        if (!isCurrentRecovery() || !liveFallback?.isPlaying) return;
        if (!(isIOS() && typeof document !== 'undefined' && document.hidden)) {
          resetSharedAudioElement();
          initAudioRef.current?.();
        }
        scheduleLocalRecovery(song, isQishui ? 'qishui_playback_failed' : 'playback_stalled');
      } catch (error) {
        if (isAuthPlaybackError(error) || isSessionBootstrapLoginRequired()) {
          if (isCurrentRecovery()) audioBefore.pause();
          return;
        }
        const liveErr = useRoomStore.getState().room;
        if (loadGeneration.current === generation && liveErr?.current?.queueId === targetQueueId && liveErr.isPlaying) {
          scheduleLocalRecovery(song, isQishui ? 'qishui_playback_failed' : 'playback_stalled');
        }
      } finally {
        if (stallRecoveryInFlightRef.current === recovery) {
          stallRecoveryInFlightRef.current = null;
        }
      }
    })();
  }, [controller, prepareRecoveryUrl, replaceRecoverySource, resumeRecoveredAudio, scheduleLocalRecovery]);
  recoverStalledPlaybackRef.current = recoverStalledPlayback;

  const requestSkip = useCallback((options: {
    bypassThrottle?: boolean;
    reason?: 'manual' | 'source_error' | 'system';
  } = {}): boolean => {
    // 早退时绝不留下 loadLock：调用方（源异常路径）可能已依赖「未启动则不占锁」
    if (skippingRef.current) return false;
    const { isPlaybackLeader, room: live } = useRoomStore.getState();
    if (!isPlaybackLeader) return false;

    const now = Date.now();
    if (!options.bypassThrottle && now - lastSkipAt.current < 2000) return false;
    lastSkipAt.current = now;

    const sourceErrorSkip = options.reason === 'source_error';
    const lockedQueueId = live?.current?.queueId || null;

    skippingRef.current = true;
    justSkippedRef.current = true;
    suppressAutoResumeRef.current = true;
    loadGeneration.current += 1;
    // 打断进行中的 loadTrack：必须立刻清 loading，否则 finally 因 gen 不匹配会永久卡在加载中
    setTrackLoading(false);
    // source_error：短暂锁住当前曲，避免 skip 等待期间 effect 又去反复取链
    if (sourceErrorSkip && lockedQueueId) {
      loadLockRef.current = { queueId: lockedQueueId, gen: loadGeneration.current };
    } else {
      loadLockRef.current = EMPTY_LOAD_LOCK;
    }
    useAudioStore.getState().setNeedsAudioUnlock(false);
    controller.clearQueue();
    controller.enqueue(() => {
      clearAudioQueueBinding(controller.audio);
      controller.audio.pause();
    });
    snapSmoothPlaybackTime(0);
    if (live) {
      useRoomStore.getState().setRoom({ ...live, currentTime: 0 });
    }

    const unlockAfterSkipFailure = () => {
      loadLockRef.current = EMPTY_LOAD_LOCK;
      setTrackLoading(false);
      // 允许 watchdog / recovery 再次接手，避免「跳歌失败后整屋卡死」
      if (lockedQueueId && useRoomStore.getState().room?.current?.queueId === lockedQueueId) {
        setLoadRetryNonce((n) => n + 1);
      }
    };

    skipSong({ reason: options.reason || 'manual' }).then(async (res) => {
      if (!res.success && sourceErrorSkip) {
        // 服务端确认音源仍可用时，只能视为主控本机问题；禁止强制切歌影响全房间。
        // 解锁后交给退避恢复定时器重试当前歌曲，避免无延迟死循环
        loadLockRef.current = EMPTY_LOAD_LOCK;
        setTrackLoading(false);
        const liveCurrent = useRoomStore.getState().room?.current;
        if (lockedQueueId && liveCurrent?.queueId === lockedQueueId) {
          scheduleLocalRecovery(liveCurrent, 'source_error_rejected');
        }
        notifyPlaybackToast('服务端检测音源正常，正在本地重试…', 'error');
        return;
      }
      if (!res.success) {
        unlockAfterSkipFailure();
        if (res.error) notifyPlaybackToast(res.error, 'error');
      }
    }).catch(() => {
      unlockAfterSkipFailure();
    }).finally(() => {
      skippingRef.current = false;
    });
    return true;
  }, [controller, skipSong, setTrackLoading, scheduleLocalRecovery]);

  const initAudio = useCallback(() => {
    const audio = controller.audio;
    audioRef.current = audio;
    activeAudioRuntime = {
      audioRef,
      endedTrackKey,
      skippingRef,
      intentionalLocalPauseRef,
      suppressAutoResumeRef,
      currentLoudnessRef,
      tempRetries,
      lowestFallbackAttempted,
      successRecordedTrackKey,
      stallRetryTimer,
      readyRecoveryTimer,
      endedAuditTimer,
      loadGeneration,
      scheduleLocalRecovery,
      recoverStalledPlayback,
      requestSkip,
      finishSong,
      resumeRecoveredAudio,
      recoverReadyAudio,
    };

    if (!audioListenersAttached || audioListenersTarget !== audio) {
      audioListenersAttached = true;
      audioListenersTarget = audio;
      attachAudioBufferingListeners(audio);

      audio.addEventListener('ended', () => {
        const runtime = activeAudioRuntime;
        if (!runtime) return;
        // 息屏时部分移动端 WebView 会误触发 ended（未真正播完），不可据此切歌/停房；
        // 桌面端真实 EOF 不做此拦截，且对无有效 duration 的流式音频也允许正常结束。
        if (isMobileDevice() && (document.hidden || isLikelySystemMediaSuspend())) {
          const dur = audio.duration;
          const nearEnd = (Number.isFinite(dur) && dur > 0)
            ? audio.currentTime >= dur - 3
            : audio.currentTime >= 10;
          if (!nearEnd) {
            if (runtime.suppressAutoResumeRef.current) return;
            const live = useRoomStore.getState();
            if (live.room?.isPlaying && live.room.current) {
              // ended 状态下 play() 会把进度归零，续播后钉回原处
              const resumeAt = audio.currentTime;
              void audio.play().then(() => {
                if (resumeAt > 1 && audio.currentTime < resumeAt - 1) {
                  seekAudioTo(audio, resumeAt);
                }
              }).catch(() => {});
            }
            return;
          }
        }
        const live = useRoomStore.getState();
        const current = live.room?.current;
        if (!current) return;
        if (!isAudioBoundToQueue(audio, current.queueId)) return;

        const pbState = getClientPlaybackState();
        const serverStillPlaying = pbState?.status === 'playing'
          && (!pbState.trackId || pbState.trackId === current.queueId);

        if (serverStillPlaying) {
          runtime.endedTrackKey.current = null;
        } else {
          runtime.endedTrackKey.current = trackKeyOf(current);
        }

        if (document.hidden && live.room?.isPlaying) {
          // 曲末到服务端切歌与下一首出声之间存在数秒网络空窗，桌面与移动端均用静音保活轨托住会话，
          // 防止 Chrome/Edge 将后台页签降级为无声页签进入 60s 定时器深度节流。
          engageBackgroundAudioBridge('track_ended');
        }
        audio.pause();
        const endedQueueId = current.queueId;
        if (useRoomStore.getState().isPlaybackLeader) {
          void runtime.finishSong(endedQueueId).then((res) => {
            if (!res.success) {
              void ensureRoomSocketAlive('track_ended');
            }
          });
        }
        runtime.endedAuditTimer.current?.();
        runtime.endedAuditTimer.current = createWorkerTimeout(() => {
          runtime.endedAuditTimer.current = null;
          const latest = useRoomStore.getState();
          if (
            !latest.room?.isPlaying
            || latest.room.current?.queueId !== endedQueueId
            || controller.audio !== audio
            || !audio.ended
          ) {
            return;
          }
          if (latest.isPlaybackLeader) {
            void runtime.finishSong(endedQueueId);
          }
          void ensureRoomSocketAlive('track_ended');
        }, 4000);
      });

      audio.addEventListener('pause', () => {
        // 本机被更高优先级占用（试听 / 聊天音乐卡片）时不自动恢复房间播放
        if (isRoomAudioTakenOver()) return;
        const runtime = activeAudioRuntime;
        // 仅对抗息屏瞬间的系统挂起；锁屏控件主动暂停不在此窗口内
        if (runtime?.intentionalLocalPauseRef?.current) return;
        // 播完触发的 pause：此时元素处于 ended，play() 会从 0 重放同一首。
        // 后台切歌要等取链，旧曲会被从头顶播两秒；恢复交给 applyFollowerSync。
        if (audio.ended) return;
        // 切歌/换源窗口：旧 src 可能被误 play，尤其是后台主线程节流时
        if (runtime?.suppressAutoResumeRef.current) return;
        if (isLikelySystemMediaSuspend()) {
          const live = useRoomStore.getState();
          if (!live.room?.isPlaying || !live.room.current) return;
          if (!isAudioBoundToQueue(audio, live.room.current.queueId)) return;
          void audio.play().catch(() => {});
          return;
        }
        // 系统关掉媒体卡片时可能直接 pause 元素，房间仍在播 → 静默续上，不碰进度条
        const live = useRoomStore.getState();
        if (!live.room?.isPlaying || !live.room.current) return;
        if (!isAudioBoundToQueue(audio, live.room.current.queueId)) return;
        void audio.play().catch(() => {});
      });

      audio.addEventListener('seeking', () => {
        if (enforcingFollowerSeek) return;
        revertUnauthorizedSeek(audio);
      });

      audio.addEventListener('seeked', () => {
        if (enforcingFollowerSeek) return;
        if (isExpectedAudioSeek(audio)) {
          finishAudioSeek(audio);
          return;
        }
        revertUnauthorizedSeek(audio);
      });

      audio.addEventListener('error', () => {
        const runtime = activeAudioRuntime;
        if (!runtime) return;
        debugLog('audio_error', debugLine({
          queueId: useRoomStore.getState().room?.current?.queueId ?? null,
          readyState: audio.readyState,
          networkState: audio.networkState,
          errorCode: audio.error?.code ?? null,
          errorMessage: audio.error?.message || null,
          proxied: Boolean(audio.currentSrc && isProxiedMediaUrl(audio.currentSrc)),
        }));
        const live = useRoomStore.getState();
        if (!live.room?.current || runtime.skippingRef.current) return;
        if (!isAudioBoundToQueue(audio, live.room.current.queueId)) return;

        const song = live.room.current;
        const generation = runtime.loadGeneration.current;
        const failedSrc = audio.src;
        const isCurrentError = () => runtime.loadGeneration.current === generation
          && controller.audio === audio
          && useRoomStore.getState().room?.current?.queueId === song.queueId
          && isAudioBoundToQueue(audio, song.queueId)
          && audio.src === failedSrc;
        const recoverFailedAttempt = (error: unknown) => {
          if (!isCurrentError()) return;
          if (isAuthPlaybackError(error) || isSessionBootstrapLoginRequired()) {
            audio.pause();
            return;
          }
          runtime.scheduleLocalRecovery(song, 'load_track_failed');
        };

        if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;

        recordSongPlaybackFailure();

        if (
          (song.source || 'netease') !== 'qishui'
          && failedSrc
          && !isSameOriginMediaUrl(failedSrc)
          && !isProxiedMediaUrl(failedSrc)
          && runtime.tempRetries.current < MAX_TEMP_PLAYBACK_RETRIES
        ) {
          const proxied = toProxiedMediaUrl(failedSrc);
          if (proxied && proxied !== failedSrc) {
            runtime.tempRetries.current += 1;
            const targetQueueId = song.queueId;
            void controller.exec(async () => {
              if (!isCurrentError()) return;
              const freshProxied = (await refreshSignedApiUrl(proxied)) || proxied;
              if (!isCurrentError()) return;
              const resumeAt = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
              await replaceRecoverySource(audio, targetQueueId, freshProxied, { resumeAt });
            }).catch(recoverFailedAttempt);
            return;
          }
        }

        // 汽水严禁回退到 media-proxy（那是服务端拉密文/解密路径）；只走本地解密或恢复逻辑。
        if ((song.source || 'netease') === 'qishui') {
          void classifyMediaPlaybackError(audio).then((errorClass) => {
            if (!isCurrentError()) return;
            if (errorClass === 'auth') {
              controller.audio.pause();
              return;
            }
            if (errorClass === 'temporary' && runtime.tempRetries.current < MAX_TEMP_PLAYBACK_RETRIES) {
              runtime.tempRetries.current += 1;
              invalidateTrackUrlCache(song);
              runtime.scheduleLocalRecovery(song, 'qishui_temp_retry');
              return;
            }
            runtime.scheduleLocalRecovery(song, 'qishui_playback_failed');
          }).catch(recoverFailedAttempt);
          return;
        }

        const targetQueueId = song.queueId;
        void classifyMediaPlaybackError(audio).then((errorClass) => {
          if (!isCurrentError()) return;
          if (errorClass === 'auth') {
            controller.audio.pause();
            return;
          }
          if (errorClass === 'temporary') {
            if (runtime.tempRetries.current < MAX_TEMP_PLAYBACK_RETRIES) {
              runtime.tempRetries.current += 1;
              void controller.exec(async () => {
                if (!isCurrentError()) return;
                await reloadAudioWithFreshSign(audio, targetQueueId, runtime.resumeRecoveredAudio);
              }).catch(recoverFailedAttempt);
              return;
            }
            // 重试耗尽：只本地恢复，不因房主网络差而全屋切歌
            runtime.scheduleLocalRecovery(song, 'temp_retries_exhausted');
            return;
          }

          // 服务端返回了不可播放的媒体（例如伪装成 .flac 的 video/mp4）时，
          // 先清掉各音质旧缓存，避免下一次加载再次命中同一坏链。
          invalidateTrackUrlCache(song);

          if (runtime.lowestFallbackAttempted.current) {
            const latestRoom = useRoomStore.getState();
            if (
              latestRoom.isPlaybackLeader
              && latestRoom.room?.current?.queueId === song.queueId
              && localRecoveryTracker.consumeAutoSourceErrorSkip(song.queueId)
            ) {
              runtime.requestSkip({ reason: 'source_error' });
              return;
            }
            runtime.scheduleLocalRecovery(song, 'service_fallback_exhausted');
            return;
          }

          const isCodecUnsupported = audio.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED;
          runtime.lowestFallbackAttempted.current = true;
          const beforeLocked = isPlaybackQualityLockedToLowest();
          return fetchServiceFallbackEntry(song, { lockGlobalLowest: !isCodecUnsupported }).then(async (fallbackEntry) => {
            if (!isCurrentError()) return;
            if (fallbackEntry?.url) {
              if (!isCodecUnsupported) {
                const qualityDowngraded = ensureLowestQualityForLocalRecovery(song)
                  || (!beforeLocked && isPlaybackQualityLockedToLowest());
                notifyLocalRecoveryToast(song, { qualityDowngraded, reason: 'media_quality_fallback' });
              }
              runtime.tempRetries.current = 0;
              const fallbackCrossSource = Boolean(fallbackEntry.crossSource);
              const fallbackSource = fallbackCrossSource
                ? (fallbackEntry.crossSourceFrom || getCachedUrlCrossSourceFrom(song) || song.source || 'netease')
                : (song.source || 'netease');
              if (fallbackCrossSource) {
                markTrackCrossSource(song, fallbackSource);
              } else {
                clearTrackCrossSource(song);
              }
              useAudioStore.getState().setActualMedia(trackKeyOf(song), {
                qualityLabel: fallbackEntry.qualityLabel ?? null,
                source: fallbackSource,
              });
              const freshFallback = await prepareRecoveryUrl(fallbackEntry.url, fallbackSource);
              if (!isCurrentError()) return;
              rememberSongUrl(
                trackKeyOf(song),
                freshFallback,
                fallbackEntry.qualityLabel,
                fallbackCrossSource,
                fallbackCrossSource ? fallbackSource : undefined,
                fallbackEntry.loudness,
                fallbackEntry.duration,
              );
              await controller.exec(async () => {
                if (!isCurrentError()) return;
                runtime.currentLoudnessRef.current = fallbackEntry.loudness;
                // 直接换 src，勿对旧媒体 seek 0（否则可能闪播旧源开头）
                await replaceRecoverySource(audio, targetQueueId, freshFallback);
              });
              return;
            }
            const latestRoom = useRoomStore.getState();
            if (
              latestRoom.isPlaybackLeader
              && latestRoom.room?.current?.queueId === song.queueId
              && localRecoveryTracker.consumeAutoSourceErrorSkip(song.queueId)
            ) {
              runtime.requestSkip({ reason: 'source_error' });
              return;
            }
            runtime.scheduleLocalRecovery(song, 'service_no_fallback');
          });
        }).catch(recoverFailedAttempt);
      });

      audio.addEventListener('stalled', () => {
        const runtime = activeAudioRuntime;
        if (!runtime) return;
        const live = useRoomStore.getState();
        if (!live.room?.current || runtime.skippingRef.current) return;
        if (!isAudioBoundToQueue(audio, live.room.current.queueId)) return;
        if (audio.paused || audio.ended) return;
        if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
        if (runtime.stallRetryTimer.current) return;

        debugLog('audio_stalled', debugLine({
          queueId: live.room.current.queueId,
          readyState: audio.readyState,
          networkState: audio.networkState,
          currentTime: Number.isFinite(audio.currentTime) ? Number(audio.currentTime.toFixed(3)) : null,
          bufferedAhead: audio.buffered.length > 0
            ? Number((audio.buffered.end(audio.buffered.length - 1) - audio.currentTime).toFixed(3))
            : 0,
          proxied: Boolean(audio.currentSrc && isProxiedMediaUrl(audio.currentSrc)),
          retryCount: runtime.tempRetries.current,
        }));

        const targetQueueId = live.room.current.queueId;
        runtime.stallRetryTimer.current = createWorkerTimeout(() => {
          runtime.stallRetryTimer.current = null;
          if (controller.audio !== audio || !isAudioBoundToQueue(audio, targetQueueId)) return;
          if (audio.paused || audio.ended) return;
          if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
          const latestRoom = useRoomStore.getState().room;
          const current = latestRoom?.current;
          if (!current || current.queueId !== targetQueueId || !latestRoom.isPlaying) return;
          runtime.recoverStalledPlayback(current, 'audio_stalled');
        }, isProxiedMediaUrl(audio.currentSrc || audio.src) ? 5000 : 2500);
      });

      audio.addEventListener('playing', () => {
        ensureIosPlaybackAudioSession();
        // 主音轨已真实出声，立刻释放后台保活轨，确保主曲目 100% 独占系统 MediaSession / 灵动岛
        releaseBackgroundAudioBridge();
        const liveRoom = useRoomStore.getState().room;
        if (liveRoom?.isPlaying && liveRoom.current && isAudioBoundToQueue(audio, liveRoom.current.queueId)
          && controller.audio === audio && !audio.paused && !audio.ended) {
          getSharedAudioOutput();
          ensureSharedAudioOutputHealthy();
        }
        const runtime = activeAudioRuntime;
        if (runtime) {
          runtime.tempRetries.current = 0;
          if (runtime.stallRetryTimer.current) {
            runtime.stallRetryTimer.current();
            runtime.stallRetryTimer.current = null;
          }
          if (runtime.endedAuditTimer.current) {
            runtime.endedAuditTimer.current();
            runtime.endedAuditTimer.current = null;
          }

          const live = liveRoom?.current;
          if (live) {
            clearLocalRecoveryTimer(live.queueId);
            localRecoveryTracker.reset(live.queueId);
            const trackKey = trackKeyOf(live);
            if (runtime.successRecordedTrackKey.current !== trackKey) {
              runtime.successRecordedTrackKey.current = trackKey;
              if (audio.currentTime < 3.5) {
                fadeInSharedAudio(650);
              } else {
                cancelAudioFade(true);
              }
              const recovered = recordSongPlaybackSuccess();
              if (recovered) {
                invalidateUnloadedSongUrlCache(trackKey);
                const preferred = getUserPlaybackQuality(live.source || 'netease');
                notifyPlaybackToast(
                  `网络已恢复，已切回「${getQualityLabel(preferred, live.source || 'netease')}」`,
                  'success',
                );
              }
            }
          }
        }
        ensureGalaxyAudioOutputIfLoaded();
        markAudioSessionUnlocked();
        useAudioStore.getState().setNeedsAudioUnlock(false);
        const live = useRoomStore.getState().room;
        if (live?.queue.length || live?.nextRandom) {
          prefetchUpcomingFromRoom(live, { includeCurrent: false });
        }
      });

      audio.addEventListener('loadedmetadata', () => {
        const runtime = activeAudioRuntime;
        if (!runtime) return;
        const live = useRoomStore.getState().room?.current;
        if (!live || !isAudioBoundToQueue(audio, live.queueId)) return;
        syncMediaDuration(audio, live, trackKeyOf(live));
        tryFlushPendingSnapshot();
        if (runtime?.readyRecoveryTimer.current == null) {
          runtime.readyRecoveryTimer.current = createWorkerTimeout(() => {
            runtime.readyRecoveryTimer.current = null;
            runtime.recoverReadyAudio(audio);
          }, 0);
        }
      });

      audio.addEventListener('loadeddata', () => {
        const runtime = activeAudioRuntime;
        if (!runtime) return;
        const live = useRoomStore.getState().room?.current;
        if (!live || !isAudioBoundToQueue(audio, live.queueId)) return;
        syncMediaDuration(audio, live, trackKeyOf(live));
        tryFlushPendingSnapshot();
        if (runtime?.readyRecoveryTimer.current == null) {
          runtime.readyRecoveryTimer.current = createWorkerTimeout(() => {
            runtime.readyRecoveryTimer.current = null;
            runtime.recoverReadyAudio(audio);
          }, 0);
        }
      });

      audio.addEventListener('durationchange', () => {
        const runtime = activeAudioRuntime;
        if (!runtime) return;
        const live = useRoomStore.getState().room?.current;
        if (!live || !isAudioBoundToQueue(audio, live.queueId)) return;
        syncMediaDuration(audio, live, trackKeyOf(live));
      });

      audio.addEventListener('timeupdate', () => {
        if (audio.paused || audio.ended) return;
        const live = useRoomStore.getState().room?.current;
        if (!live || !isAudioBoundToQueue(audio, live.queueId)) return;
        const durationSec = Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : (Number(live.duration) > 0 ? Number(live.duration) / 1000 : 0);
        if (durationSec > 0) {
          applyTailFadeForTime(audio.currentTime, durationSec);
        }
      });
    }

    return audio;
  }, [controller, scheduleLocalRecovery, recoverStalledPlayback, requestSkip, finishSong, prepareRecoveryUrl, replaceRecoverySource, resumeRecoveredAudio, recoverReadyAudio]);
  initAudioRef.current = initAudio;

  const retryPlayback = useCallback(async (fromUserGesture = false) => {
    const liveRoom = useRoomStore.getState().room;
    if (!liveRoom?.current) return;
    if ((isHumanCheckPending() || isSessionBootstrapLoginRequired()) && !fromUserGesture) return;

    if (!liveRoom.isPlaying && !fromUserGesture) {
      setNeedsAudioUnlock(false);
      return;
    }

    // 用户主动恢复房间播放时结束本机占用（试听 / 卡片播放）；静默跟播则继续让路
    if (isRoomAudioTakenOver()) {
      if (!fromUserGesture) return;
      if (getRoomAudioOwner() === 'chat_card') stopChatCardPlayback({ resumeRoom: false });
      else stopSongPreview({ resumeRoom: false });
    }

    if (fromUserGesture) {
      ensureIosPlaybackAudioSession();
      markAudioSessionUnlocked();
      const audio = controller.audio;
      // iOS 上主音轨已出声时不再插播静音保活轨，避免与主音频争抢系统 Now Playing / 灵动岛
      if (!isIOS() || audio.paused || audio.ended) {
        void primeBackgroundAudioBridge();
      }
      setNeedsAudioUnlock(false);
      clearLocalRecoveryTimer(liveRoom.current.queueId);
      localRecoveryTracker.reset(liveRoom.current.queueId);
      playbackProgressWatchdogRef.current.reset(liveRoom.current.queueId);
      stallRecoveryInFlightRef.current = null;
      tryFlushPendingSnapshot();
      if (isAudioBoundToQueue(audio, liveRoom.current.queueId)) {
        playInUserGesture(audio);
      } else {
        // 首次进房取链尚未完成时，趁本次点击手势先激活主 <audio> 元素，避免取链完成后被浏览器静默拦住；
        // 且若当前正在取链（trackLoading=true），不清空 loadLockRef 重启取链，防止打断首次加载。
        if (audio.src) {
          playInUserGesture(audio);
        } else {
          unlockAudioElementInGesture(audio, getSilentWavDataUrl());
        }
        if (!useAudioStore.getState().trackLoading) {
          loadLockRef.current = EMPTY_LOAD_LOCK;
          setLoadRetryNonce((count) => count + 1);
        }
        return;
      }
    }

    if (!canSyncAudioForQueue(controller.audio, liveRoom.current.queueId)) return;

    // 解锁/补播：必须先对齐服务端进度，routine 同步 mid-track 不会 seek
    applySync({ forceCorrection: true });
  }, [controller, applySync, setNeedsAudioUnlock]);

  useEffect(() => {
    if (!room?.current) return;
    if (shouldPromptAudioUnlock(Boolean(room.isPlaying))) {
      setNeedsAudioUnlock(true);
    }
  }, [room?.current?.queueId, room?.current?.id, room?.current?.source, room?.isPlaying, setNeedsAudioUnlock]);

  // Layer 1：初始化 — 仅 track 变化时 load，所有音频写操作走队列
  useEffect(() => {
    initAudio();
    const current = room?.current;

    if (!current) {
      releaseBackgroundAudioBridge();
      resetAudioBufferingState();
      endedAuditTimer.current?.();
      endedAuditTimer.current = null;
      stuckUnreadySinceRef.current = null;
      audioCacheAbortRef.current?.abort();
      loadWaitAbortRef.current?.abort();
      loadWaitAbortRef.current = null;
      clearLocalRecoveryTimer();
      localRecoveryTracker.reset();
      playbackProgressWatchdogRef.current.reset();
      stallRecoveryInFlightRef.current = null;
      loadGeneration.current += 1;
      loadLockRef.current = EMPTY_LOAD_LOCK;
      suppressAutoResumeRef.current = false;
      retainQishuiPlaybackUrl('');
      controller.enqueue(() => {
        const audio = controller.audio;
        audio.pause();
        releaseSongAudioSource(audio);
        clearAudioQueueBinding(audio);
        audio.removeAttribute('src');
        audio.load();
      });
      endedTrackKey.current = null;
      prevQueueIdRef.current = null;
      tempRetries.current = 0;
      setTrackLoading(false);
      setLrcDuration(null, null);
      setMediaDuration(null, null);
      return;
    }

    const trackKey = trackKeyOf(current);

    if (trackReloadNonce !== lastTrackReloadNonceRef.current) {
      lastTrackReloadNonceRef.current = trackReloadNonce;
      suppressAutoResumeRef.current = true;
      resetAudioBufferingState();
      endedAuditTimer.current?.();
      endedAuditTimer.current = null;
      stuckUnreadySinceRef.current = null;
      clearAudioQueueBinding(controller.audio);
      loadLockRef.current = EMPTY_LOAD_LOCK;
      loadWaitAbortRef.current?.abort();
      loadWaitAbortRef.current = null;
      clearLocalRecoveryTimer();
      localRecoveryTracker.reset(current.queueId);
      playbackProgressWatchdogRef.current.reset(current.queueId);
      stallRecoveryInFlightRef.current = null;
    }

    if (prevQueueIdRef.current && prevQueueIdRef.current !== current.queueId) {
      audioCacheAbortRef.current?.abort();
      loadWaitAbortRef.current?.abort();
      loadWaitAbortRef.current = null;
      endedAuditTimer.current?.();
      endedAuditTimer.current = null;
      stuckUnreadySinceRef.current = null;
      resetAudioBufferingState();
      loadGeneration.current += 1;
      loadLockRef.current = EMPTY_LOAD_LOCK;
      justSkippedRef.current = true;
      suppressAutoResumeRef.current = true;
      endedTrackKey.current = null;
      clearLocalRecoveryTimer();
      localRecoveryTracker.reset();
      playbackProgressWatchdogRef.current.reset();
      stallRecoveryInFlightRef.current = null;
      const keepAudioSessionAlive = Boolean(
        document.hidden
        && useRoomStore.getState().room?.isPlaying
        && isAudioSessionUnlocked(),
      );
      if (keepAudioSessionAlive) {
        // 后台切歌（桌面与移动端统一）：先用静音保活轨接棒，且切链前不 removeAttribute('src') + load()，
        // 避免移动端收回 AudioSession 或桌面 Chrome/Edge 进入无声页签 60s 深度节流。
        engageBackgroundAudioBridge('track_switch');
      }
      enqueuePause();
      controller.enqueue(() => {
        const audio = controller.audio;
        audio.pause();
        releaseSongAudioSource(audio);
        clearAudioQueueBinding(audio);
        if (!keepAudioSessionAlive) {
          audio.removeAttribute('src');
          audio.load();
        }
      });
      snapSmoothPlaybackTime(0);
    }
    prevQueueIdRef.current = current.queueId;
    if (endedTrackKey.current && endedTrackKey.current !== trackKey) {
      endedTrackKey.current = null;
    }

    if (shouldSkipTrackLoad(controller.audio, current.queueId)) {
      suppressAutoResumeRef.current = false;
      syncActualQualityFromCache(current);
      return;
    }

    if (loadLockRef.current.queueId === current.queueId) {
      return;
    }

    if (isTrackSourceError(current)) {
      setTrackLoading(false);
      if (useRoomStore.getState().isPlaybackLeader) {
        // 预取已确认无源：主控核实切歌。loadLock 仅由 requestSkip 在真正启动后写入，
        // 避免节流/跳歌中早退时永久占锁导致「源异常不切歌」
        const now = Date.now();
        if (now - lastSourceErrorSkipToastAt >= SOURCE_ERROR_SKIP_TOAST_COOLDOWN_MS) {
          lastSourceErrorSkipToastAt = now;
          notifyPlaybackToast(sourceSkipMessage(current), 'error');
        }
        requestSkip({ reason: 'source_error' });
        return;
      }
      // 成员：角标仅提示，仍尝试取链；房主切歌后会收到 room_update
      clearTrackSourceError(current);
    }

    const gen = ++loadGeneration.current;
    const queueId = current.queueId;

    // 同步占锁：避免 effect 连跑两次时都通过「无锁」检查，导致同曲两次 qishui-source（同 t，第一次被 abort）
    loadLockRef.current = { queueId, gen };
    clearLocalRecoveryTimer(queueId);
    qishuiLocalAbortRef.current?.abort();
    qishuiLocalAbortRef.current = null;
    audioCacheAbortRef.current?.abort();
    const audioCacheAbort = new AbortController();
    audioCacheAbortRef.current = audioCacheAbort;
    loadWaitAbortRef.current?.abort();
    const loadWaitAbort = new AbortController();
    loadWaitAbortRef.current = loadWaitAbort;

    const loadTrack = async () => {
      const loadStartedAt = performance.now();
      tempRetries.current = 0;
      if (localRecoveryTracker.getAttempts(queueId) === 0) {
        lowestFallbackAttempted.current = false;
      }
      successRecordedTrackKey.current = null;
      setTrackLoading(true);
      debugLog('track_load_start', debugLine({
        queueId,
        trackKey,
        source: current.source || 'netease',
        previousAudioBound: getAudioBoundQueueId(controller.audio),
      }));

      try {
        const liveBeforeLoad = useRoomStore.getState().room;
        if (!shouldPromptAudioUnlock(Boolean(liveBeforeLoad?.isPlaying))) {
          setNeedsAudioUnlock(false);
        } else {
          setNeedsAudioUnlock(true);
        }
        setLrcDuration(null, null);
        setMediaDuration(null, null);

        let url: string;
        let playbackUrl: string;
        let qualityLabel: string | undefined;
        let crossSource = false;
        let crossSourceFrom: ReturnType<typeof getTrackCrossSourceFrom>;
        let loudness: { gain?: number; peak?: number; lra?: number } | undefined;
        let duration: number | undefined;
        let cachedAudio: Blob | null = null;
        let audioCacheKey = '';
        try {
          if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;
          let cancelResolveTimeout: (() => void) | null = null;
          const resolved = await Promise.race([
            resolveSongUrl(current),
            new Promise<never>((_, reject) => {
              cancelResolveTimeout = createWorkerTimeout(() => {
                reject(new TypeError('取链超时，请稍后重试'));
              }, RESOLVE_URL_TIMEOUT_MS);
            }),
          ]).finally(() => {
            cancelResolveTimeout?.();
            cancelResolveTimeout = null;
          });
          if (gen !== loadGeneration.current) return;
          url = (await resolveSignedApiUrl(resolved.url)) || resolved.url;
          if (gen !== loadGeneration.current) return;
          playbackUrl = url;
          audioCacheKey = songAudioCacheKey(current, resolved.qualityLabel || getUserPlaybackQuality(current.source || 'netease'));
          // 先走既有取链和权限链路，再复用完整音频，跨源兜底不冒充原平台缓存
          if (!resolved.crossSource && !isTrackCrossSource(current) && !isCachedUrlCrossSource(current)) {
            cachedAudio = await getCachedSongAudio(audioCacheKey);
            if (gen !== loadGeneration.current) return;
          }
          debugLog('track_resolve_done', debugLine({
            queueId,
            elapsedMs: Math.round(performance.now() - loadStartedAt),
            source: current.source || 'netease',
            proxied: Boolean(url && isProxiedMediaUrl(url)),
            quality: resolved.qualityLabel || null,
            crossSource: Boolean(resolved.crossSource),
            cachedAudio: Boolean(cachedAudio),
          }));
          let resolvedMeta = resolved;
          // 仅汽水播放会话需要本地解密。跨源成功后 current.source 仍是 qishui，
          // 但 resolved.url 已是网易/QQ 直链，不能再误送进汽水解密器。
          if (!cachedAudio && current.source === 'qishui' && /\/api\/qishui-source(?:\?|$)/i.test(url)) {
            const localAbort = new AbortController();
            qishuiLocalAbortRef.current = localAbort;
            let localResult = await resolveQishuiLocalPlaybackUrl(url, localAbort.signal);
            // 服务重启后旧的汽水播放会话会失效；清掉缓存地址后重取一次。
            if (localResult.status === 'failed' && !localAbort.signal.aborted) {
              invalidateTrackUrlCache(current);
              const refreshed = await resolveSongUrl(current);
              if (gen !== loadGeneration.current) return;
              resolvedMeta = refreshed;
              url = (await resolveSignedApiUrl(refreshed.url)) || refreshed.url;
              if (!/\/api\/qishui-source(?:\?|$)/i.test(url)) {
                playbackUrl = url;
                localResult = { status: 'ok', url: playbackUrl };
              } else {
                localResult = await resolveQishuiLocalPlaybackUrl(url, localAbort.signal);
              }
            }
            if (gen !== loadGeneration.current || localAbort.signal.aborted || localResult.status === 'aborted') {
              return;
            }
            if (localResult.status === 'source-unavailable') {
              invalidateTrackUrlCache(current);
              const fallbackEntry = await fetchServiceFallbackEntry(current);
              if (!fallbackEntry?.url) throw new SourceUnavailableError('no url');
              playbackUrl = (await resolveSignedApiUrl(fallbackEntry.url)) || fallbackEntry.url;
              resolvedMeta = {
                ...resolvedMeta,
                url: playbackUrl,
                qualityLabel: fallbackEntry.qualityLabel,
                loudness: fallbackEntry.loudness,
                duration: fallbackEntry.duration ?? resolvedMeta.duration,
                crossSource: true,
                crossSourceFrom: fallbackEntry.crossSourceFrom
                  || getCachedUrlCrossSourceFrom(current)
                  || getTrackCrossSourceFrom(current),
              };
            } else if (localResult.status !== 'ok') {
              throw new Error('汽水解密失败，请刷新重试');
            }
            if (localResult.status === 'ok' && localResult.url !== playbackUrl) {
              playbackUrl = localResult.url;
            }
          }
          qualityLabel = resolvedMeta.qualityLabel;
          crossSource = Boolean(resolvedMeta.crossSource);
          crossSourceFrom = crossSource
            ? (resolvedMeta.crossSourceFrom
              || getCachedUrlCrossSourceFrom(current)
              || getTrackCrossSourceFrom(current))
            : undefined;
          loudness = resolvedMeta.loudness;
          duration = resolvedMeta.duration;
          audioCacheKey = songAudioCacheKey(current, qualityLabel || getUserPlaybackQuality(current.source || 'netease'));
          if (crossSource) {
            markTrackCrossSource(current, crossSourceFrom);
          } else {
            clearTrackCrossSource(current);
          }
          if (resolveFailCountRef.current?.queueId === queueId) {
            resolveFailCountRef.current = null;
          }
        } catch (err) {
          console.error('Failed to load song:', err);
          if (gen !== loadGeneration.current) return;
          clearAudioQueueBinding(controller.audio);

          const isLeader = useRoomStore.getState().isPlaybackLeader;
          const errMessage = err instanceof Error ? err.message : '';
          if (errMessage === '汽水解密失败，请刷新重试') {
            notifyPlaybackToast(errMessage, 'error');
            scheduleLocalRecovery(current, 'qishui_playback_failed');
            return;
          }
          const timedOut = /取链超时/.test(errMessage);
          const sourceUnavailable = err instanceof SourceUnavailableError
            || isSourceUnavailableMessage(errMessage)
            || isTrackSourceError(current);

          if (isLeader && (sourceUnavailable || timedOut)) {
            const prev = resolveFailCountRef.current;
            const count = prev?.queueId === queueId ? prev.count + 1 : 1;
            resolveFailCountRef.current = { queueId, count };
            if (
              (count >= SOURCE_ERROR_SERVER_VERIFY_AFTER || timedOut)
              && localRecoveryTracker.consumeAutoSourceErrorSkip(queueId)
            ) {
              // 多次失败或取链超时：主控切歌，避免 loading 挂死拖垮全屋
              resolveFailCountRef.current = null;
              notifyPlaybackToast(
                timedOut ? '音源加载超时，正在跳过…' : sourceSkipMessage(current),
                'error',
              );
              requestSkip({ reason: 'source_error' });
              return;
            }
            scheduleLocalRecovery(current, 'source_unavailable');
            return;
          }
          scheduleLocalRecovery(current, sourceUnavailable ? 'source_unavailable' : 'resolve_url_failed');
          return;
        }

        if (gen !== loadGeneration.current) return;

        // iOS 后台若当前共享 <audio> 已接入 Web Audio，而新曲是第三方直链：
        // 改走同源 media-proxy 以复用同一已解锁 <audio>，严禁在后台重建 <audio> 导致 NotAllowedError。
        if (
          isIOS()
          && document.hidden
          && hasSharedAudioOutput()
          && !cachedAudio
          && (current.source || 'netease') !== 'qishui'
          && !isWebAudioSafeMediaUrl(playbackUrl)
        ) {
          const proxiedForIosBg = toProxiedMediaUrl(playbackUrl);
          if (proxiedForIosBg && proxiedForIosBg !== playbackUrl) {
            playbackUrl = (await resolveSignedApiUrl(proxiedForIosBg)) || proxiedForIosBg;
            if (gen !== loadGeneration.current) return;
          }
        }

        let backgroundAutoStart = false;
        await controller.exec(async () => {
          if (gen !== loadGeneration.current) return;
          const liveNow = useRoomStore.getState().room?.current;
          if (!liveNow || liveNow.queueId !== current.queueId) return;
          // 换源前保持 suppress：禁止对旧 src seek 0，否则后台竞态 play 会闪播旧曲开头
          suppressAutoResumeRef.current = true;
          const visualProxy = shouldProxySongPlaybackUrl();
          const useWebAudioOutput = (Boolean(cachedAudio) || isWebAudioSafeMediaUrl(playbackUrl))
            && (shouldUseIosSharedWebAudioRouting(useAudioStore.getState().volume, visualProxy)
              || visualProxy
              || (isIOS() && document.hidden && hasSharedAudioOutput()));
          setSharedAudioRouting(useWebAudioOutput, { preserveQueue: true });
          const audio = initAudio();
          currentLoudnessRef.current = loudness;
          applyTrackLoudness(loudness);
          audio.pause();
          clearAudioQueueBinding(audio);
          // 先用已知进度占位，避免换源瞬间进度条跳回 0；真正对齐在 load 完成后 forceTime
          {
            const pb = getClientPlaybackState();
            const previewTime = pb?.trackId === current.queueId
              ? getPlaybackTime(pb)
              : Math.max(0, Number(useRoomStore.getState().room?.currentTime) || 0);
            snapSmoothPlaybackTime(justSkippedRef.current ? 0 : previewTime);
          }
          retainQishuiPlaybackUrl(cachedAudio ? '' : playbackUrl);
          const recoverQishui = current.source === 'qishui' && /\/api\/qishui-source(?:\?|$)/i.test(url)
            ? async () => {
              const local = await resolveQishuiLocalPlaybackUrl(url, audioCacheAbort.signal);
              if (local.status !== 'ok') throw new Error('汽水缓存回退失败');
              retainQishuiPlaybackUrl(local.url);
              return local.url;
            }
            : undefined;
          setSongAudioSource(audio, playbackUrl, cachedAudio, audioCacheKey, recoverQishui, async (fallbackUrl, time) => {
            try {
              const nextUrl = await prepareRecoveryUrl(fallbackUrl, crossSourceFrom || current.source);
              await controller.exec(async () => {
                if (audioCacheAbort.signal.aborted || gen !== loadGeneration.current) return;
                await replaceRecoverySource(audio, queueId, nextUrl, { resumeAt: time });
              });
            } catch (error) {
              if (audioCacheAbort.signal.aborted || gen !== loadGeneration.current) return;
              if (isAuthPlaybackError(error) || isSessionBootstrapLoginRequired()) {
                controller.audio.pause();
                return;
              }
              scheduleLocalRecovery(current, 'load_track_failed');
            }
          });
          bindAudioQueueId(audio, current.queueId);
          audio.load();
          if (
            document.hidden
            && useRoomStore.getState().room?.isPlaying
            && (!isRestrictedAutoplayEnv() || isAudioSessionUnlocked())
            && !isRoomAudioTakenOver()
          ) {
            backgroundAutoStart = true;
            // 后台换源后立刻触发 play() 唤醒浏览器媒体加载，避免移动端后台暂停态 load() 拒绝拉流卡在 readyState=0
            suppressAutoResumeRef.current = false;
            void audio.play().catch(() => {});
          }
          debugLog('track_audio_bound', debugLine({
            queueId: current.queueId,
            elapsedMs: Math.round(performance.now() - loadStartedAt),
            proxied: isProxiedMediaUrl(playbackUrl),
          }));
        });

        if (gen !== loadGeneration.current) return;

        const liveAfterSrc = useRoomStore.getState().room;
        if (
          isRestrictedAutoplayEnv()
          && liveAfterSrc?.isPlaying
          && liveAfterSrc.current
          && trackKeyOf(liveAfterSrc.current) === trackKey
        ) {
          const earlyProbeExecuted = await controller.exec(async () => {
            if (gen !== loadGeneration.current) return;
            const audio = controller.audio;
            if (!shouldProbeAudioUnlock(audio)) return;
            const earlyProbe = await playAudio(audio);
            if (gen !== loadGeneration.current) return;
            if (playbackNeedsUnlock(earlyProbe, audio) && liveAfterSrc) {
              applyPlaybackResult(earlyProbe, audio, liveAfterSrc);
            }
          });
          if (!earlyProbeExecuted || gen !== loadGeneration.current) return;
        }

        const waitingForAudioUnlock = shouldPauseForAudioUnlock({
          restrictedAutoplay: isRestrictedAutoplayEnv(),
          needsAudioUnlock: useAudioStore.getState().needsAudioUnlock,
          audioPaused: controller.audio.paused,
          hasAudioError: Boolean(controller.audio.error),
        });

        if (!waitingForAudioUnlock && !justSkippedRef.current) {
          const pbBeforeWait = getClientPlaybackState();
          const initialOffset = pbBeforeWait && (!pbBeforeWait.trackId || pbBeforeWait.trackId === current.queueId)
            ? getPlaybackTime(pbBeforeWait)
            : Math.max(0, Number(useRoomStore.getState().room?.currentTime) || 0);
          if (initialOffset >= 5) {
            await waitForAudioMinimumReady(controller.audio);
            if (gen !== loadGeneration.current) return;
            try {
              seekAudioTo(controller.audio, capSeekTime(initialOffset, current, controller.audio.duration));
            } catch {
              // ignore seek before metadata
            }
          }
        }

        if (!waitingForAudioUnlock) {
          await waitForAudioCanPlay(
            controller.audio,
            backgroundAutoStart ? 8000 : undefined,
            { signal: loadWaitAbort.signal },
          );
        } else {
          debugLog('track_waiting_audio_unlock', debugLine({
            queueId: current.queueId,
            elapsedMs: Math.round(performance.now() - loadStartedAt),
            readyState: controller.audio.readyState,
          }));
        }
        if (gen !== loadGeneration.current) return;
        debugLog('track_audio_ready', debugLine({
          queueId: current.queueId,
          elapsedMs: Math.round(performance.now() - loadStartedAt),
          readyState: controller.audio.readyState,
          duration: Number.isFinite(controller.audio.duration) ? Number(controller.audio.duration.toFixed(3)) : null,
          networkState: controller.audio.networkState,
        }));

        // 仅缓存/同步服务端地址；blob: 只属于当前浏览器，不能发给房间内其他用户。
        if (!cachedAudio && !crossSource && shouldAutoCacheSongAudio(qualityLabel, duration || current.duration)) {
          const audio = controller.audio;
          let cacheDelayTimer: number | null = null;
          const clearCacheDelay = () => {
            if (cacheDelayTimer !== null) {
              window.clearTimeout(cacheDelayTimer);
              cacheDelayTimer = null;
            }
          };
          audioCacheAbort.signal.addEventListener('abort', clearCacheDelay, { once: true });
          const scheduleSavePlayingTrack = () => {
            if (cacheDelayTimer !== null || audioCacheAbort.signal.aborted) return;
            cacheDelayTimer = window.setTimeout(() => {
              cacheDelayTimer = null;
              if (
                !audioCacheAbort.signal.aborted
                && isAudioBoundToQueue(audio, current.queueId)
                && !audio.paused
                && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
              ) {
                void cacheSongAudio(audioCacheKey, playbackUrl, audioCacheAbort.signal);
              }
            }, 4000);
          };
          if (!audio.paused && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
            scheduleSavePlayingTrack();
          } else {
            audio.addEventListener('playing', scheduleSavePlayingTrack, { once: true, signal: audioCacheAbort.signal });
          }
        }
        rememberSongUrl(trackKey, url, qualityLabel, crossSource, crossSourceFrom, loudness, duration);
        if (duration && duration > 0) {
          const live = useRoomStore.getState().room;
          if (live?.current?.queueId === current.queueId && live.current.duration !== duration) {
            useRoomStore.getState().setRoom({
              ...live,
              current: { ...live.current, duration },
            });
          }
          setMediaDuration(trackKey, duration);
          reportTrackDurationToServer(current.queueId, duration);
        }
        useAudioStore.getState().setActualMedia(trackKey, {
          qualityLabel,
          source: crossSource ? crossSourceFrom : (current.source || 'netease'),
        });
        // 向房间分享当前曲链接，后续进房者可直接命中缓存
        reportPlaybackMedia({
          trackId: current.queueId,
          url: stripApiSignParams(url),
          qualityLabel,
          crossSource,
          crossSourceFrom,
          loudness,
          duration,
        });
        syncMediaDuration(controller.audio, current, trackKey);
        tryFlushPendingSnapshot();

        const liveAfterLoad = useRoomStore.getState().room;
        if (
          isRestrictedAutoplayEnv()
          && liveAfterLoad?.isPlaying
          && liveAfterLoad.current
          && trackKeyOf(liveAfterLoad.current) === trackKey
          && !useAudioStore.getState().needsAudioUnlock
        ) {
          const probeExecuted = await controller.exec(async () => {
            if (gen !== loadGeneration.current) return;
            const audio = controller.audio;
            if (!shouldProbeAudioUnlock(audio)) return;
            const probe = await playAudio(audio);
            if (gen !== loadGeneration.current) return;
            if (playbackNeedsUnlock(probe, audio) && liveAfterLoad) {
              applyPlaybackResult(probe, audio, liveAfterLoad);
            }
          });
          if (!probeExecuted || gen !== loadGeneration.current) return;
        }

        const liveRoom = useRoomStore.getState().room;
        if (liveRoom) prefetchUpcomingFromRoom(liveRoom);
      } catch (err) {
        if (gen !== loadGeneration.current || loadWaitAbort.signal.aborted) return;
        const waitingForAudioUnlock = shouldPauseForAudioUnlock({
          restrictedAutoplay: isRestrictedAutoplayEnv(),
          needsAudioUnlock: useAudioStore.getState().needsAudioUnlock,
          audioPaused: controller.audio.paused,
          hasAudioError: Boolean(controller.audio.error),
        });
        if (waitingForAudioUnlock) {
          debugLog('track_load_paused_for_unlock', debugLine({
            queueId: current.queueId,
            elapsedMs: Math.round(performance.now() - loadStartedAt),
          }));
          return;
        }
        if (isAuthPlaybackError(err) || isSessionBootstrapLoginRequired()) {
          controller.audio.pause();
          clearAudioQueueBinding(controller.audio);
          return;
        }
        console.error('Failed to load song:', err);
        debugLog('track_load_failed', debugLine({
          queueId: current.queueId,
          elapsedMs: Math.round(performance.now() - loadStartedAt),
          error: err instanceof Error ? err.message : String(err),
        }));
        clearAudioQueueBinding(controller.audio);
        scheduleLocalRecovery(current, 'load_track_failed');
      } finally {
        if (loadWaitAbortRef.current === loadWaitAbort) {
          loadWaitAbortRef.current = null;
        }
        releaseLoadLock(loadLockRef, queueId, gen);
        if (gen === loadGeneration.current) {
          setTrackLoading(false);
          debugLog('track_load_end', debugLine({
            queueId,
            elapsedMs: Math.round(performance.now() - loadStartedAt),
            boundQueueId: getAudioBoundQueueId(controller.audio),
            readyState: controller.audio.readyState,
            loadingCleared: true,
          }));
          const live = useRoomStore.getState().room;
          // 新曲已绑定：放开自动续播闸，再走 forceZero/校正同步
          if (live?.current?.queueId === queueId && isAudioBoundToQueue(controller.audio, queueId)) {
            suppressAutoResumeRef.current = false;
          }
          if (
            live?.current
            && live.current.queueId === queueId
            && trackKeyOf(live.current) === trackKey
          ) {
            if (
              canSyncAudioForQueue(controller.audio, live.current.queueId)
              || (isAudioBoundToQueue(controller.audio, live.current.queueId) && !controller.audio.paused)
            ) {
              justSkippedRef.current = false;
              applySync({ afterTrackLoad: true });
            } else if (
              live.isPlaying
              && isAudioBoundToQueue(controller.audio, live.current.queueId)
              && controller.audio.paused
              && controller.audio.readyState < HTMLMediaElement.HAVE_METADATA
              && !shouldPauseForAudioUnlock({
                restrictedAutoplay: isRestrictedAutoplayEnv(),
                needsAudioUnlock: useAudioStore.getState().needsAudioUnlock,
                audioPaused: controller.audio.paused,
                hasAudioError: Boolean(controller.audio.error),
              })
            ) {
              // 后台 load 结束时既未达到 HAVE_METADATA 又已处于暂停态，不可留作永久已绑定死锁
              clearAudioQueueBinding(controller.audio);
              scheduleLocalRecovery(live.current, 'load_track_failed');
            }
          }
        }
      }
    };

    void loadTrack();
  }, [
    room?.current?.id,
    room?.current?.queueId,
    room?.current?.source,
    loadRetryNonce,
    trackReloadNonce,
    tvMode,
    initAudio,
    controller,
    requestSkip,
    scheduleLocalRecovery,
    enqueuePause,
    applySync,
    setTrackLoading,
    setLrcDuration,
    setMediaDuration,
    setNeedsAudioUnlock,
    playAudio,
    applyPlaybackResult,
    prepareRecoveryUrl,
    replaceRecoverySource,
    reportPlaybackMedia,
  ]);

  // 主控 loading 过久：强制切歌，防止取链挂起/跳歌失败后全屋卡死（刷新才能恢复）
  useEffect(() => {
    if (!trackLoading || !isPlaybackLeader) return;
    const queueId = room?.current?.queueId;
    if (!queueId) return;

    const timeoutMs = room?.current?.source === 'qishui'
      ? QISHUI_LEADER_LOAD_STUCK_SKIP_MS
      : LEADER_LOAD_STUCK_SKIP_MS;
    const cancelTimer = createWorkerTimeout(() => {
      const live = useRoomStore.getState();
      if (!live.isPlaybackLeader || skippingRef.current) return;
      if (!useAudioStore.getState().trackLoading) return;
      if (live.room?.current?.queueId !== queueId) return;
      if (!localRecoveryTracker.consumeAutoSourceErrorSkip(queueId)) return;

      debugLog('leader_load_stuck_skip', debugLine({
        queueId,
        afterMs: timeoutMs,
      }));
      notifyPlaybackToast('音源加载超时，正在跳过…', 'error');
      requestSkip({ reason: 'source_error', bypassThrottle: true });
    }, timeoutMs);

    return cancelTimer;
  }, [trackLoading, isPlaybackLeader, room?.current?.queueId, requestSkip]);

  // 主控：房间在播但 audio 长时间绑不上当前曲（后台切歌/源异常/无 duration）→ 强制推进
  useEffect(() => {
    if (!isPlaybackLeader || !room?.isPlaying) return;
    const queueId = room?.current?.queueId;
    if (!queueId) return;
    if (canSyncAudioForQueue(controller.audio, queueId)) return;

    const timeoutMs = room.current?.source === 'qishui'
      ? QISHUI_LEADER_BIND_MISMATCH_SKIP_MS
      : LEADER_BIND_MISMATCH_SKIP_MS;
    const cancelTimer = createWorkerTimeout(() => {
      const live = useRoomStore.getState();
      if (!live.isPlaybackLeader || skippingRef.current) return;
      const current = live.room?.current;
      if (!current || current.queueId !== queueId || !live.room?.isPlaying) return;
      if (canSyncAudioForQueue(controller.audio, queueId)) return;
      // 仍在取链：交给 LEADER_LOAD_STUCK_SKIP；此处专治 loading=false 却永久脱节
      if (useAudioStore.getState().trackLoading) return;
      if (useAudioStore.getState().needsAudioUnlock) return;
      if (!localRecoveryTracker.consumeAutoSourceErrorSkip(queueId)) return;

      debugLog('leader_bind_mismatch_skip', debugLine({
        queueId,
        afterMs: timeoutMs,
        sourceError: isTrackSourceError(current),
      }));
      loadLockRef.current = EMPTY_LOAD_LOCK;
      const now = Date.now();
      if (now - lastSourceErrorSkipToastAt >= SOURCE_ERROR_SKIP_TOAST_COOLDOWN_MS) {
        lastSourceErrorSkipToastAt = now;
        notifyPlaybackToast(
          isTrackSourceError(current) ? sourceSkipMessage(current) : '播放异常，正在跳过…',
          'error',
        );
      }
      requestSkip({ reason: 'source_error', bypassThrottle: true });
    }, timeoutMs);

    return cancelTimer;
  }, [
    isPlaybackLeader,
    room?.isPlaying,
    room?.current?.queueId,
    requestSkip,
    controller,
  ]);

  // 在房期间开启 Web Lock + Worker，并在首次用户手势时静默预解锁后台保活音轨（桌面与移动端均生效）
  useEffect(() => {
    const inRoom = Boolean(room?.id);
    setBackgroundKeepaliveActive(inRoom);
    if (!inRoom) {
      releaseBackgroundAudioBridge();
      return () => setBackgroundKeepaliveActive(false);
    }
    const detachGestureListeners = () => {
      if (typeof document === 'undefined') return;
      document.removeEventListener('touchend', onFirstGesture, { capture: true });
      document.removeEventListener('click', onFirstGesture, { capture: true });
      document.removeEventListener('keydown', onFirstGesture, { capture: true });
    };
    const onFirstGesture = () => {
      ensureIosPlaybackAudioSession();
      const mainAudio = controller.audio;
      // iOS 主音轨已正常播放时，禁止因页面普通点击/滑动插播静音副音轨打断灵动岛
      if (isIOS() && !mainAudio.paused && !mainAudio.ended && mainAudio.currentTime > 0) {
        return;
      }
      // 仅在保活轨真正 play() 成功后才摘除监听：Android Chrome 中非激活事件会导致首次预解锁被拒，
      // 保留监听直到有效 click/touchend/keydown 真正预激活成功，防止后台切歌时 primed 恒为 false。
      void primeBackgroundAudioBridge().then((primed) => {
        if (primed || isBackgroundAudioBridgePrimed()) {
          detachGestureListeners();
        }
      });
    };
    const unsubBridgeSettled = subscribeBackgroundAudioBridgeSettled(() => {
      if (isRoomAudioTakenOver() || intentionalLocalPauseRef.current || suppressAutoResumeRef.current) return;
      const liveRoom = useRoomStore.getState().room;
      const mainAudio = controller.audio;
      if (
        liveRoom?.isPlaying
        && liveRoom.current
        && isAudioSessionUnlocked()
        && isAudioBoundToQueue(mainAudio, liveRoom.current.queueId)
        && mainAudio.paused
        && !mainAudio.ended
      ) {
        void mainAudio.play().catch(() => {});
      }
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('touchend', onFirstGesture, { capture: true, passive: true });
      document.addEventListener('click', onFirstGesture, { capture: true, passive: true });
      document.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
    }
    return () => {
      setBackgroundKeepaliveActive(false);
      releaseBackgroundAudioBridge();
      unsubBridgeSettled();
      detachGestureListeners();
    };
  }, [room?.id, controller]);

  // 房间暂停时立即释放后台保活轨，避免静音音轨空跑耗电或误导系统媒体状态
  useEffect(() => {
    if (!room?.isPlaying) {
      releaseBackgroundAudioBridge();
    }
  }, [room?.isPlaying]);

  // room.current 与 audio.src 脱节时重试 load；源异常占锁时主动解锁并重试切歌
  // 用共享 Worker 定时器叫醒主线程，避免后台 setInterval 被节流拖垮
  useEffect(() => {
    let lastWatchdogAt = 0;
    const runLoadWatchdog = () => {
      if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;
      const now = Date.now();
      if (now - lastWatchdogAt < LOAD_WATCHDOG_INTERVAL_MS) return;
      lastWatchdogAt = now;

      const live = useRoomStore.getState();
      const liveRoom = live.room;
      const current = liveRoom?.current;
      if (!current) return;
      const audio = controller.audio;
      const pendingRecovery = hasPendingLocalRecovery(current.queueId);
      const recoveryExhausted = localRecoveryTracker.isExhausted(current.queueId);
      const waitingForAudioUnlock = shouldPauseForAudioUnlock({
        restrictedAutoplay: isRestrictedAutoplayEnv(),
        needsAudioUnlock: useAudioStore.getState().needsAudioUnlock,
        audioPaused: audio.paused,
        hasAudioError: Boolean(audio.error),
      });

      // 主控卡在「源异常 + loadLock / 未跳成」：解开锁并触发 load effect 再次 requestSkip
      if (
        live.isPlaybackLeader
        && liveRoom?.isPlaying
        && isTrackSourceError(current)
        && !skippingRef.current
        && !useAudioStore.getState().trackLoading
        && !pendingRecovery
        && !recoveryExhausted
        && !waitingForAudioUnlock
      ) {
        if (loadLockRef.current.queueId === current.queueId) {
          loadLockRef.current = EMPTY_LOAD_LOCK;
        }
        if (!canSyncAudioForQueue(audio, current.queueId)) {
          setLoadRetryNonce((count) => count + 1);
          return;
        }
      }

      // 兜底：已绑定当前 queueId 却长期停在 readyState < HAVE_METADATA（如后台静默暂停导致拉流挂起）
      if (
        liveRoom.isPlaying
        && isAudioBoundToQueue(audio, current.queueId)
        && !canSyncAudioForQueue(audio, current.queueId)
        && !useAudioStore.getState().trackLoading
        && !loadLockRef.current.queueId
        && !skippingRef.current
        && !isRoomAudioTakenOver()
        && !pendingRecovery
        && !recoveryExhausted
        && !waitingForAudioUnlock
      ) {
        const tracker = stuckUnreadySinceRef.current;
        if (!tracker || tracker.queueId !== current.queueId) {
          stuckUnreadySinceRef.current = { queueId: current.queueId, since: now };
          if (audio.paused && !audio.error && (!isRestrictedAutoplayEnv() || isAudioSessionUnlocked())) {
            void audio.play().catch(() => {});
          }
          return;
        }
        if (audio.error || now - tracker.since >= 10_000) {
          stuckUnreadySinceRef.current = null;
          clearAudioQueueBinding(audio);
          loadLockRef.current = EMPTY_LOAD_LOCK;
          scheduleLocalRecoveryRef.current?.(current, 'load_track_failed');
          return;
        }
        return;
      }
      if (stuckUnreadySinceRef.current?.queueId === current.queueId) {
        stuckUnreadySinceRef.current = null;
      }

      if (!shouldWatchdogTriggerReload({
        isPlaying: Boolean(liveRoom.isPlaying),
        isTrackLoaded: shouldSkipTrackLoad(audio, current.queueId),
        hasLoadLock: Boolean(loadLockRef.current.queueId),
        trackLoading: useAudioStore.getState().trackLoading,
        hasPendingRecovery: pendingRecovery,
        recoveryExhausted,
        waitingForAudioUnlock,
      })) {
        return;
      }
      setLoadRetryNonce((count) => count + 1);
    };

    return createWorkerInterval(runLoadWatchdog, LOAD_WATCHDOG_INTERVAL_MS);
  }, [controller]);

  // 播放停滞看门狗：捕获持续 waiting / 漏发 stalled / 192kHz 解码器假死导致的“进度走但本机无声”
  useEffect(() => {
    const checkProgressStall = () => {
      if (isHumanCheckPending() || isSessionBootstrapLoginRequired()) return;
      const liveRoom = useRoomStore.getState().room;
      const current = liveRoom?.current ?? null;
      const audio = controller.audio;
      const audioStore = useAudioStore.getState();
      const queueId = current?.queueId ?? null;
      if (liveRoom?.isPlaying && queueId && isAudioBoundToQueue(audio, queueId) && !audio.paused && !audio.ended) {
        ensureSharedAudioOutputHealthy();
      }
      const observation = playbackProgressWatchdogRef.current.observe({
        nowMs: Date.now(),
        queueId,
        roomPlaying: Boolean(liveRoom?.isPlaying),
        audioBound: Boolean(queueId && isAudioBoundToQueue(audio, queueId)),
        audioPaused: audio.paused,
        audioEnded: audio.ended,
        hasAudioError: Boolean(audio.error),
        audioSeeking: audio.seeking,
        audioCurrentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        trackLoading: audioStore.trackLoading,
        skipping: skippingRef.current,
        roomTakenOver: isRoomAudioTakenOver(),
        needsAudioUnlock: audioStore.needsAudioUnlock,
        controllerRunning: controller.isRunning || Boolean(queueId && stallRecoveryInFlightRef.current?.queueId === queueId),
        hasPendingRecovery: Boolean(queueId && hasPendingLocalRecovery(queueId)),
        recoveryExhausted: Boolean(queueId && localRecoveryTracker.isExhausted(queueId)),
        documentHidden: document.hidden,
      });
      if (!observation.stalled || !current) return;
      recoverStalledPlayback(current, 'progress_watchdog', observation.stage);
    };

    return createWorkerInterval(checkProgressStall, PROGRESS_STALL_POLL_MS);
  }, [controller, recoverStalledPlayback]);

  // 服务端 PlaybackState（150ms 防抖后）→ 统一同步
  useEffect(() => {
    if (trackLoading) return;
    if (isRoomAudioTakenOver()) return;
    const liveRoom = useRoomStore.getState().room;
    if (!liveRoom?.current) return;
    if (!canSyncAudioForQueue(controller.audio, liveRoom.current.queueId)) return;
    if (!alignPlaybackSnapshotForTrack(controller.audio, liveRoom.current.queueId)) return;
    if (skippingRef.current) return;

    const wasNewTrack = justSkippedRef.current;
    justSkippedRef.current = false;
    if (!wasNewTrack && shouldSkipForEndedTrackKey(liveRoom.current, controller.audio)) return;

    applySync(wasNewTrack ? { afterTrackLoad: true } : { forceCorrection: true });
  }, [playbackVersion, trackLoading, applySync, shouldSkipForEndedTrackKey, controller]);

  // 离散同步：Worker 驱动保活，后台可补播或利用已有缓冲追赶，前台仅曲末对齐
  useEffect(() => {
    if (tvMode) return;

    return createWorkerInterval(() => {
      if (isRoomAudioTakenOver()) return;
      const liveRoom = useRoomStore.getState().room;
      if (!liveRoom?.current || !liveRoom.isPlaying) return;
      if (skippingRef.current || controller.isRunning) return;
      if (useAudioStore.getState().trackLoading) return;
      if (isAudioBuffering(controller.audio)) return;
      if (!canSyncAudioForQueue(controller.audio, liveRoom.current.queueId)) return;
      if (!alignPlaybackSnapshotForTrack(controller.audio, liveRoom.current.queueId)) return;
      if (shouldSkipForEndedTrackKey(liveRoom.current, controller.audio)) return;
      if (!controller.audio.src) return;
      applySync();
    }, CALIBRATION_INTERVAL_MS);
  }, [tvMode, controller, applySync, shouldSkipForEndedTrackKey, room?.isPlaying, room?.current?.queueId]);

  useEffect(() => {
    setAudioBufferEndHandler((audio) => {
      if (isRoomAudioTakenOver()) return;
      const liveRoom = useRoomStore.getState().room;
      if (!liveRoom?.current || skippingRef.current) return;
      if (!canSyncAudioForQueue(controller.audio, liveRoom.current.queueId)) return;
      if (useAudioStore.getState().trackLoading) return;
      if (!alignPlaybackSnapshotForTrack(controller.audio, liveRoom.current.queueId)) return;

      const song = liveRoom.current;
      controller.enqueue(async () => {
        if (isRoomAudioTakenOver()) return;
        await applyPostBufferSync(audio, {
          song,
          capTime: (time, mediaDur) => capSeekTime(time, song, mediaDur),
          tvMode,
        });
      });
    });
    return () => setAudioBufferEndHandler(null);
  }, [controller, tvMode]);

  // 刚成为播放主控：对齐服务端时间轴
  useEffect(() => {
    const becameLeader = isPlaybackLeader && !wasLeaderRef.current;
    wasLeaderRef.current = isPlaybackLeader;
    if (!becameLeader || tvMode || trackLoading) return;

    const current = room?.current;
    if (!current) return;
    if (!canSyncAudioForQueue(controller.audio, current.queueId)) return;

    applySync();
  }, [isPlaybackLeader, tvMode, room?.current?.queueId, trackLoading, applySync, controller]);

  // visibilitychange / pageshow / focus：切走不做任何事；切回强制对齐并续播；脱节则重载/切歌
  useEffect(() => {
    installBackgroundPlaybackGuards();
    let resumeTimer: number | null = null;

    const resumeFromForeground = () => {
      if (document.hidden) return;
      if (isRoomAudioTakenOver()) return;

      const live = useRoomStore.getState();
      const liveRoom = live.room;
      if (!liveRoom?.current || !liveRoom.isPlaying) return;
      if (skippingRef.current) return;
      ensureIosPlaybackAudioSession();
      ensureSharedAudioOutputHealthy();

      const current = liveRoom.current;
      if (!canSyncAudioForQueue(controller.audio, current.queueId)) {
        if (
          isAudioBoundToQueue(controller.audio, current.queueId)
          && shouldPauseForAudioUnlock({
            restrictedAutoplay: isRestrictedAutoplayEnv(),
            needsAudioUnlock: useAudioStore.getState().needsAudioUnlock,
            audioPaused: controller.audio.paused,
            hasAudioError: Boolean(controller.audio.error),
          })
        ) {
          return;
        }
        if (useAudioStore.getState().trackLoading || hasPendingLocalRecovery(current.queueId)) {
          return;
        }
        if (localRecoveryTracker.isExhausted(current.queueId)) {
          if (!localRecoveryTracker.canRetryOnForeground(current.queueId)) {
            return;
          }
          localRecoveryTracker.markForegroundRetryUsed(current.queueId);
        }
        // 回前台发现音源脱节：解开 load 锁；源异常则主控立刻切歌，否则触发重新取链
        loadLockRef.current = EMPTY_LOAD_LOCK;
        if (
          live.isPlaybackLeader
          && isTrackSourceError(current)
          && localRecoveryTracker.consumeAutoSourceErrorSkip(current.queueId)
        ) {
          const now = Date.now();
          if (now - lastSourceErrorSkipToastAt >= SOURCE_ERROR_SKIP_TOAST_COOLDOWN_MS) {
            lastSourceErrorSkipToastAt = now;
            notifyPlaybackToast(sourceSkipMessage(current), 'error');
          }
          requestSkip({ reason: 'source_error', bypassThrottle: true });
          return;
        }
        if (!useAudioStore.getState().trackLoading) {
          setLoadRetryNonce((count) => count + 1);
        }
        return;
      }

      if (shouldSkipForEndedTrackKey(current, controller.audio)) return;
      if (useAudioStore.getState().trackLoading) return;
      if (!controller.audio.src) return;

      if (!alignPlaybackSnapshotForTrack(controller.audio, current.queueId)) return;
      applyVisibilitySync();

      // 部分 Android WebView 抢焦点后首次 play 会静默失败，短延迟再补一次
      if (resumeTimer != null) window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        if (document.hidden) return;
        const roomNow = useRoomStore.getState().room;
        const audio = controller.audio;
        if (!roomNow?.current || !roomNow.isPlaying || !audio.src) return;
        if (!audio.paused && !audio.ended) return;
        if (!canSyncAudioForQueue(audio, roomNow.current.queueId)) return;
        applyVisibilitySync();
      }, 400);
    };

    const onVisibilityChange = () => {
      if (document.hidden) return;
      resumeFromForeground();
    };

    const onRoomRejoined = () => {
      if (isRoomAudioTakenOver() || skippingRef.current) return;
      const live = useRoomStore.getState();
      const liveRoom = live.room;
      if (!liveRoom?.current || !liveRoom.isPlaying) {
        releaseBackgroundAudioBridge();
        return;
      }
      const current = liveRoom.current;
      const audio = controller.audio;
      // 断线期间歌曲自然播完：重连回来后若本机仍是播放主控且停在旧曲末尾，立即补发 finishSong 推进下一首
      if (
        live.isPlaybackLeader
        && isAudioBoundToQueue(audio, current.queueId)
        && audio.ended
      ) {
        void finishSong(current.queueId);
        return;
      }
      if (!canSyncAudioForQueue(audio, current.queueId)) {
        if (!useAudioStore.getState().trackLoading) {
          if (localRecoveryTracker.canRetryOnForeground(current.queueId)) {
            localRecoveryTracker.markForegroundRetryUsed(current.queueId);
          }
          loadLockRef.current = EMPTY_LOAD_LOCK;
          setLoadRetryNonce((count) => count + 1);
        }
        return;
      }
      if (document.hidden) {
        applySync({ forceCorrection: true });
      } else {
        resumeFromForeground();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', resumeFromForeground);
    window.addEventListener('focus', resumeFromForeground);
    window.addEventListener('openmusic:room-rejoined', onRoomRejoined);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', resumeFromForeground);
      window.removeEventListener('focus', resumeFromForeground);
      window.removeEventListener('openmusic:room-rejoined', onRoomRejoined);
      if (resumeTimer != null) window.clearTimeout(resumeTimer);
    };
  }, [controller, applyVisibilitySync, applySync, shouldSkipForEndedTrackKey, requestSkip, finishSong]);

  const handlePlayPause = useCallback(() => {
    if (!room) return;
    if (!room.isPlaying) primeBackgroundAudioBridge();
    else releaseBackgroundAudioBridge();
    togglePlay(!room.isPlaying);
  }, [room, togglePlay]);

  const handleLocalPlayback = useCallback((isPlaying: boolean) => {
    const live = useRoomStore.getState().room;
    const audio = controller.audio;
    if (!isPlaying) {
      releaseBackgroundAudioBridge();
      if (intentionalLocalPauseTimerRef.current != null) {
        window.clearTimeout(intentionalLocalPauseTimerRef.current);
      }
      intentionalLocalPauseRef.current = true;
      audio.pause();
      // 延迟清除，覆盖同步或异步派发的 pause 事件窗口，避免被自动续播顶掉
      intentionalLocalPauseTimerRef.current = window.setTimeout(() => {
        intentionalLocalPauseTimerRef.current = null;
        intentionalLocalPauseRef.current = false;
      }, 250);
      if (live?.current) {
        const pos = Number.isFinite(audio.currentTime) && audio.currentTime > 0
          ? audio.currentTime
          : (live.currentTime || 0);
        optimisticSetPlaying(live.id, live.current.queueId, false, pos);
        useRoomStore.getState().setRoom({ ...live, isPlaying: false, currentTime: pos });
        snapSmoothPlaybackTime(pos);
      } else if (live) {
        useRoomStore.getState().setRoom({ ...live, isPlaying: false });
      }
      return;
    }
    if (intentionalLocalPauseTimerRef.current != null) {
      window.clearTimeout(intentionalLocalPauseTimerRef.current);
      intentionalLocalPauseTimerRef.current = null;
    }
    intentionalLocalPauseRef.current = false;
    if (live?.current) {
      const pos = Number.isFinite(audio.currentTime) && audio.currentTime > 0
        ? audio.currentTime
        : (live.currentTime || 0);
      optimisticSetPlaying(live.id, live.current.queueId, true, pos);
      useRoomStore.getState().setRoom({ ...live, isPlaying: true, currentTime: pos });
    }
    useAudioStore.getState().retryPlayback?.(true);
  }, [controller]);

  const handleSoftResumeLocalAudio = useCallback(() => {
    if (isRoomAudioTakenOver()) return;
    if (suppressAutoResumeRef.current) return;
    const live = useRoomStore.getState().room;
    const audio = controller.audio;
    if (!live?.isPlaying || !live.current) return;
    if (!isAudioBoundToQueue(audio, live.current.queueId)) return;
    if (!audio.src || audio.ended) return;
    resumeSharedAudioOutput();
    if (!audio.paused) return;
    void audio.play().catch(() => {});
  }, [controller]);

  const handleSeek = useCallback((time: number) => {
    const { room: live, canControlPlayback } = useRoomStore.getState();
    if (!canSeekInRoom(live, canControlPlayback)) return;

    const current = live?.current;
    if (!live || !current) return;

    const capped = capSeekTime(time, current, controller.audio.duration);
    endedTrackKey.current = null;
    const optimistic = optimisticSeekPosition(live.id, current.queueId, capped, live.isPlaying);
    useAudioStore.getState().setPlaybackVersion(optimistic.version);
    snapSmoothPlaybackTime(capped);
    live.currentTime = capped;

    if (canSyncAudioForQueue(controller.audio, current.queueId)) {
      cancelAudioFade(true);
      controller.audio.currentTime = capped;
      applySync({ forceTime: capped });
    }
    seek(capped);
  }, [controller, seek, applySync]);

  useMediaSession({
    enabled: !tvMode,
    togglePlay,
    skipSong,
    requestSkip: requestSkipVote,
    seekTo: handleSeek,
  });

  useEffect(() => {
    setSeekPlayback(handleSeek);
    return () => setSeekPlayback(null);
  }, [handleSeek, setSeekPlayback]);

  useEffect(() => {
    setLocalPlayback(handleLocalPlayback);
    return () => setLocalPlayback(null);
  }, [handleLocalPlayback, setLocalPlayback]);

  useEffect(() => {
    setSoftResumeLocalAudio(handleSoftResumeLocalAudio);
    return () => setSoftResumeLocalAudio(null);
  }, [handleSoftResumeLocalAudio, setSoftResumeLocalAudio]);

  useEffect(() => {
    setRetryPlayback(retryPlayback);
    return () => setRetryPlayback(null);
  }, [retryPlayback, setRetryPlayback]);

  // 离开房间时清掉本机音频占用，避免带入下一个房间
  useEffect(() => () => {
    resetRoomAudioPriority();
  }, []);
  useEffect(() => {
    return onWeChatBridgeReady(() => {
      const liveRoom = useRoomStore.getState().room;
      if (isRoomAudioTakenOver()) return;
      if (!controller.audio.src || !liveRoom?.current || !liveRoom.isPlaying) return;
      if (useAudioStore.getState().trackLoading || skippingRef.current) return;
      if (!alignPlaybackSnapshotForTrack(controller.audio, liveRoom.current.queueId)) return;
      applySync();
    });
  }, [applySync]);

  useEffect(() => {
    if (!needsAudioUnlock || !shouldShowUnlockOverlay()) return;
    if (!tvMode) return;

    const unlock = () => {
      markAudioSessionUnlocked();
      useAudioStore.getState().setNeedsAudioUnlock(false);
      useAudioStore.getState().retryPlayback?.(true);
    };

    document.addEventListener('keydown', unlock, { capture: true });
    return () => document.removeEventListener('keydown', unlock, { capture: true });
  }, [tvMode, needsAudioUnlock]);

  useEffect(() => {
    const check = () => {
      if (document.hidden) return;
      if (isRoomAudioTakenOver()) return;
      const liveRoom = useRoomStore.getState().room;
      if (!liveRoom?.current || !liveRoom.isPlaying) return;
      const loading = useAudioStore.getState().trackLoading;
      if (loading && (!isRestrictedAutoplayEnv() || !controller.audio.src)) return;
      if (skippingRef.current || controller.isRunning) return;
      if (!controller.audio.src || !controller.audio.paused) return;
      if (!canSyncAudioForQueue(controller.audio, liveRoom.current.queueId)) return;
      if (!alignPlaybackSnapshotForTrack(controller.audio, liveRoom.current.queueId, { seedFromRoom: !loading })) return;
      if (shouldSkipForEndedTrackKey(liveRoom.current, controller.audio)) return;

      // 等待解锁期间也要把暂停的 audio 对齐到服务端，点击后不会从旧进度开播
      applySync({ forceCorrection: true });
    };

    const id = window.setInterval(check, UNLOCK_POLL_MS);
    return () => window.clearInterval(id);
  }, [controller, room?.current?.queueId, room?.isPlaying, applySync, shouldSkipForEndedTrackKey]);

  useEffect(() => {
    const roomState = useRoomStore.getState().room;
    if (!roomState?.current) return;
    if (!canSyncAudioForQueue(controller.audio, roomState.current.queueId)) return;
    prefetchUpcomingFromRoom(roomState, { includeCurrent: roomState.isPlaying });
  }, [room?.queue, room?.nextRandom?.queueId, room?.nextRandom?.id, room?.current?.queueId, room?.current?.id, room?.current?.source]);

  useEffect(() => {
    return () => {
      loadGeneration.current += 1;
      qishuiLocalAbortRef.current?.abort();
      qishuiLocalAbortRef.current = null;
      audioCacheAbortRef.current?.abort();
      loadWaitAbortRef.current?.abort();
      loadWaitAbortRef.current = null;
      // 共享 audio 跨房间页和电视页复用，Blob 在换源或清空曲目时释放
      loadLockRef.current = EMPTY_LOAD_LOCK;
      if (readyRecoveryTimer.current) {
        readyRecoveryTimer.current();
        readyRecoveryTimer.current = null;
      }
      if (stallRetryTimer.current) {
        stallRetryTimer.current();
        stallRetryTimer.current = null;
      }
      if (endedAuditTimer.current) {
        endedAuditTimer.current();
        endedAuditTimer.current = null;
      }
      stuckUnreadySinceRef.current = null;
      if (intentionalLocalPauseTimerRef.current != null) {
        window.clearTimeout(intentionalLocalPauseTimerRef.current);
        intentionalLocalPauseTimerRef.current = null;
      }
      intentionalLocalPauseRef.current = false;
      if (activeAudioRuntime?.audioRef === audioRef) {
        clearLocalRecoveryTimer();
        activeAudioRuntime = null;
      }
      playbackProgressWatchdogRef.current.reset();
      stallRecoveryInFlightRef.current = null;
      releaseBackgroundAudioBridge();
    };
  }, []);

  const handleSkip = useCallback(() => {
    requestSkip({ reason: 'manual' });
  }, [requestSkip]);

  useEffect(() => {
    const audio = controller.audio;
    let lastTime = -1;
    let lastQueueId = '';
    let lastSentPlaying = false;

    const sendHeartbeat = () => {
      const liveRoom = useRoomStore.getState().room;
      const queueId = liveRoom?.current?.queueId || '';
      const audioLoading = useAudioStore.getState().trackLoading;
      const isActiveRoomAudio = Boolean(
        liveRoom?.id
        && liveRoom.isPlaying
        && queueId
        && !audioLoading
        && !isRoomAudioTakenOver()
        && !audio.paused
        && !audio.ended
        && audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA,
      );
      let playingNow = isActiveRoomAudio;
      if (playingNow) {
        const curTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        const stalled =
          lastQueueId === queueId
          && lastTime >= 0
          && Math.abs(curTime - lastTime) < 0.05
          && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
        if (stalled) playingNow = false;
        lastTime = curTime;
        lastQueueId = queueId;
      } else {
        lastTime = -1;
        lastQueueId = '';
      }

      if (playingNow) {
        lastSentPlaying = true;
        emitListeningHeartbeat({ playing: true, queueId });
      } else if (lastSentPlaying) {
        lastSentPlaying = false;
        emitListeningHeartbeat({ playing: false });
      }
    };

    const onPauseOrEnd = () => {
      if (lastSentPlaying) {
        lastSentPlaying = false;
        emitListeningHeartbeat({ playing: false });
      }
      lastTime = -1;
    };

    audio.addEventListener('pause', onPauseOrEnd);
    audio.addEventListener('ended', onPauseOrEnd);
    audio.addEventListener('playing', sendHeartbeat);
    const timer = window.setInterval(sendHeartbeat, 5000);
    sendHeartbeat();

    return () => {
      window.clearInterval(timer);
      audio.removeEventListener('pause', onPauseOrEnd);
      audio.removeEventListener('ended', onPauseOrEnd);
      audio.removeEventListener('playing', sendHeartbeat);
      if (lastSentPlaying) {
        emitListeningHeartbeat({ playing: false });
      }
    };
  }, [controller, room?.id, room?.isPlaying, room?.current?.queueId]);

  return { handlePlayPause, handleSeek, handleSkip, audioRef };
}
