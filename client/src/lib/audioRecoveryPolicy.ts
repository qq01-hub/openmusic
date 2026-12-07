export const MAX_LOCAL_RECOVERY_ATTEMPTS = 4;
export const MAX_AUTO_SOURCE_ERROR_SKIPS_PER_TRACK = 2;
export const PLAYBACK_STALL_VISIBLE_MS = 4500;
export const PLAYBACK_STALL_HIDDEN_MS = 8000;
export const PLAYBACK_STALL_RECOVERY_COOLDOWN_MS = 5000;
export const PLAYBACK_STALL_HEALTHY_ADVANCE_SEC = 1.5;

export type StalledPlaybackAction =
  | 'switch_proxy'
  | 'rebuild_audio'
  | 'reload_same'
  | 'downgrade_quality'
  | 'local_recovery';

const NORMAL_RECOVERY_DELAYS_MS = [5000, 15000, 30000, 60000] as const;
const SOURCE_UNAVAILABLE_RECOVERY_DELAYS_MS = [3000, 10000, 30000, 60000] as const;

export function isSourceUnavailableRecoveryReason(reason: string): boolean {
  return reason === 'source_unavailable'
    || reason === 'source_error_marked_local'
    || reason === 'service_fallback_exhausted'
    || reason === 'service_no_fallback';
}

/** 按失败原因和当前重试次数返回退避毫秒数；超过单曲上限返回 null 停止自动重试 */
export function getLocalRecoveryDelayMs(attempt: number, reason: string): number | null {
  if (!Number.isFinite(attempt) || attempt < 1 || attempt > MAX_LOCAL_RECOVERY_ATTEMPTS) {
    return null;
  }
  const schedule = isSourceUnavailableRecoveryReason(reason)
    ? SOURCE_UNAVAILABLE_RECOVERY_DELAYS_MS
    : NORMAL_RECOVERY_DELAYS_MS;
  return schedule[Math.min(attempt - 1, schedule.length - 1)];
}

/** 仅在确认源异常或二次缓冲超时时失效前端 URL 缓存，避免普通超时反复穿透后端取链 */
export function shouldInvalidateUrlCacheOnRecovery(reason: string, attempt: number): boolean {
  if (attempt < 1) return false;
  if (
    isSourceUnavailableRecoveryReason(reason)
    || reason === 'playback_stalled'
    || reason === 'qishui_temp_retry'
    || reason === 'qishui_playback_failed'
  ) {
    return attempt <= 2;
  }
  if (reason === 'load_track_failed') {
    return attempt === 2;
  }
  return false;
}

/** 微信/移动端等受限自动播放环境尚未手势解锁时，保持音频绑定等待点击，不判为缓冲超时失败 */
export function shouldPauseForAudioUnlock(state: {
  restrictedAutoplay: boolean;
  needsAudioUnlock: boolean;
  audioPaused: boolean;
  hasAudioError: boolean;
}): boolean {
  return Boolean(
    state.restrictedAutoplay
    && state.needsAudioUnlock
    && state.audioPaused
    && !state.hasAudioError,
  );
}

/** 看门狗门禁：存在待执行退避定时器、等待解锁或已达单曲重试上限时禁止抢跑重拉 */
export function shouldWatchdogTriggerReload(state: {
  isPlaying: boolean;
  isTrackLoaded: boolean;
  hasLoadLock: boolean;
  trackLoading: boolean;
  hasPendingRecovery: boolean;
  recoveryExhausted: boolean;
  waitingForAudioUnlock: boolean;
}): boolean {
  if (!state.isPlaying) return false;
  if (state.isTrackLoaded) return false;
  if (state.hasLoadLock || state.trackLoading) return false;
  if (state.hasPendingRecovery || state.recoveryExhausted || state.waitingForAudioUnlock) return false;
  return true;
}

export interface TrackRecoveryState {
  queueId: string | null;
  attempts: number;
  exhausted: boolean;
  exhaustedWhileHidden: boolean;
  foregroundRetryUsed: boolean;
  autoSourceErrorSkips: number;
}

export interface TrackRecoveryTracker {
  nextAttempt: (queueId: string, reason: string, isHidden?: boolean) => {
    attempt: number;
    delayMs: number | null;
    exhausted: boolean;
  };
  isExhausted: (queueId: string) => boolean;
  canRetryOnForeground: (queueId: string) => boolean;
  markForegroundRetryUsed: (queueId: string) => void;
  consumeAutoSourceErrorSkip: (queueId: string) => boolean;
  getAttempts: (queueId: string) => number;
  reset: (queueId?: string) => void;
}

export function createTrackRecoveryTracker(): TrackRecoveryTracker {
  const state: TrackRecoveryState = {
    queueId: null,
    attempts: 0,
    exhausted: false,
    exhaustedWhileHidden: false,
    foregroundRetryUsed: false,
    autoSourceErrorSkips: 0,
  };

  const ensureQueue = (queueId: string) => {
    if (state.queueId === queueId) return;
    state.queueId = queueId;
    state.attempts = 0;
    state.exhausted = false;
    state.exhaustedWhileHidden = false;
    state.foregroundRetryUsed = false;
    state.autoSourceErrorSkips = 0;
  };

  return {
    nextAttempt(queueId: string, reason: string, isHidden = false) {
      ensureQueue(queueId);
      const next = state.attempts + 1;
      const delayMs = getLocalRecoveryDelayMs(next, reason);
      state.attempts = next;
      if (delayMs === null) {
        state.exhausted = true;
        if (isHidden) state.exhaustedWhileHidden = true;
        return { attempt: next, delayMs: null, exhausted: true };
      }
      return { attempt: next, delayMs, exhausted: false };
    },
    isExhausted(queueId: string) {
      return state.queueId === queueId && state.exhausted;
    },
    canRetryOnForeground(queueId: string) {
      return state.queueId === queueId
        && state.exhausted
        && state.exhaustedWhileHidden
        && !state.foregroundRetryUsed;
    },
    markForegroundRetryUsed(queueId: string) {
      if (state.queueId !== queueId) return;
      state.foregroundRetryUsed = true;
      state.exhausted = false;
      state.attempts = Math.max(0, MAX_LOCAL_RECOVERY_ATTEMPTS - 1);
    },
    consumeAutoSourceErrorSkip(queueId: string) {
      ensureQueue(queueId);
      if (state.autoSourceErrorSkips >= MAX_AUTO_SOURCE_ERROR_SKIPS_PER_TRACK) {
        return false;
      }
      state.autoSourceErrorSkips += 1;
      return true;
    },
    getAttempts(queueId: string) {
      return state.queueId === queueId ? state.attempts : 0;
    },
    reset(queueId?: string) {
      if (queueId && state.queueId !== queueId) return;
      state.queueId = null;
      state.attempts = 0;
      state.exhausted = false;
      state.exhaustedWhileHidden = false;
      state.foregroundRetryUsed = false;
      state.autoSourceErrorSkips = 0;
    },
  };
}

/**
 * 播放停滞/假播（!paused 但 currentTime 长时间不前进）时的阶梯自愈策略：
 * - 非汽水直链首轮切同源 /api/media-proxy；
 * - 次轮降一档音质并重建 <audio>（释放卡死的解码器/192kHz WASAPI 输出流）；
 * - 若已最低档或无法降档，则重建 <audio> 续播，仍失败交由指数退避 local_recovery。
 */
export function planStalledPlaybackRecovery(input: {
  stage: number;
  isProxied: boolean;
  canProxy: boolean;
  canDowngradeQuality: boolean;
  isQishui: boolean;
}): StalledPlaybackAction {
  const { stage, isProxied, canProxy, canDowngradeQuality, isQishui } = input;
  if (isQishui) {
    return stage <= 1 ? 'reload_same' : 'local_recovery';
  }
  if (stage <= 1) {
    if (!isProxied && canProxy) return 'switch_proxy';
    return 'rebuild_audio';
  }
  if (stage === 2) {
    return canDowngradeQuality ? 'downgrade_quality' : 'rebuild_audio';
  }
  if (stage === 3 && canDowngradeQuality && !isProxied) {
    return 'downgrade_quality';
  }
  return 'local_recovery';
}

export interface PlaybackProgressSample {
  nowMs: number;
  queueId: string | null;
  roomPlaying: boolean;
  audioBound: boolean;
  audioPaused: boolean;
  audioEnded: boolean;
  hasAudioError: boolean;
  audioSeeking: boolean;
  audioCurrentTime: number;
  trackLoading: boolean;
  skipping: boolean;
  roomTakenOver: boolean;
  needsAudioUnlock: boolean;
  controllerRunning: boolean;
  hasPendingRecovery: boolean;
  recoveryExhausted: boolean;
  documentHidden: boolean;
}

export interface PlaybackProgressWatchdog {
  observe: (sample: PlaybackProgressSample) => { stalled: boolean; stage: number; frozenMs: number };
  markRecoveryTriggered: (queueId: string, nowMs: number) => number;
  getStage: (queueId: string) => number;
  reset: (queueId?: string) => void;
}

/**
 * 监控播放态下本机 audio.currentTime 是否真实推进，捕获被 waiting / 漏发 stalled /
 * 192kHz 解码器假死掩盖的“进度走但无声”场景。
 */
export function createPlaybackProgressWatchdog(): PlaybackProgressWatchdog {
  let queueId: string | null = null;
  let lastTime = -1;
  let lastAdvanceAtMs = 0;
  let healthyBaselineTime = -1;
  let stage = 0;
  let lastRecoveryAtMs = 0;

  const resetProgressAnchor = (nextTime: number, nowMs: number) => {
    lastTime = nextTime;
    lastAdvanceAtMs = nowMs;
  };

  const resetAll = () => {
    queueId = null;
    lastTime = -1;
    lastAdvanceAtMs = 0;
    healthyBaselineTime = -1;
    stage = 0;
    lastRecoveryAtMs = 0;
  };

  return {
    observe(sample) {
      if (
        !sample.queueId
        || !sample.roomPlaying
        || !sample.audioBound
        || sample.audioPaused
        || sample.audioEnded
        || sample.hasAudioError
        || sample.trackLoading
        || sample.skipping
        || sample.roomTakenOver
        || sample.needsAudioUnlock
        || sample.controllerRunning
        || sample.hasPendingRecovery
        || sample.recoveryExhausted
      ) {
        if (!sample.queueId || (queueId && sample.queueId !== queueId)) {
          resetAll();
        } else {
          // 暂停/加载/切回期间暂停计时，但保留同曲已累计的阶梯 stage
          lastAdvanceAtMs = 0;
          lastTime = -1;
        }
        return { stalled: false, stage, frozenMs: 0 };
      }

      const safeTime = Number.isFinite(sample.audioCurrentTime) && sample.audioCurrentTime >= 0
        ? sample.audioCurrentTime
        : 0;

      if (queueId !== sample.queueId) {
        queueId = sample.queueId;
        stage = 0;
        lastRecoveryAtMs = 0;
        healthyBaselineTime = safeTime;
        resetProgressAnchor(safeTime, sample.nowMs);
        return { stalled: false, stage, frozenMs: 0 };
      }

      if (lastAdvanceAtMs === 0 || lastTime < 0) {
        if (healthyBaselineTime < 0) healthyBaselineTime = safeTime;
        resetProgressAnchor(safeTime, sample.nowMs);
        return { stalled: false, stage, frozenMs: 0 };
      }

      const delta = safeTime - lastTime;
      if (!sample.audioSeeking && Math.abs(delta) >= 0.05) {
        resetProgressAnchor(safeTime, sample.nowMs);
        if (delta > 0) {
          if (healthyBaselineTime < 0 || safeTime < healthyBaselineTime) {
            healthyBaselineTime = safeTime;
          } else if (stage > 0 && safeTime - healthyBaselineTime >= PLAYBACK_STALL_HEALTHY_ADVANCE_SEC) {
            stage = 0;
          }
        } else {
          healthyBaselineTime = safeTime;
        }
        return { stalled: false, stage, frozenMs: 0 };
      }

      const frozenMs = Math.max(0, sample.nowMs - lastAdvanceAtMs);
      const thresholdMs = sample.documentHidden ? PLAYBACK_STALL_HIDDEN_MS : PLAYBACK_STALL_VISIBLE_MS;
      if (frozenMs < thresholdMs) {
        return { stalled: false, stage, frozenMs };
      }
      if (lastRecoveryAtMs > 0 && sample.nowMs - lastRecoveryAtMs < PLAYBACK_STALL_RECOVERY_COOLDOWN_MS) {
        return { stalled: false, stage, frozenMs };
      }

      stage += 1;
      lastRecoveryAtMs = sample.nowMs;
      healthyBaselineTime = safeTime;
      resetProgressAnchor(safeTime, sample.nowMs);
      return { stalled: true, stage, frozenMs };
    },
    markRecoveryTriggered(targetQueueId, nowMs) {
      if (queueId !== targetQueueId) {
        queueId = targetQueueId;
        stage = 0;
      }
      stage += 1;
      lastRecoveryAtMs = nowMs;
      lastAdvanceAtMs = nowMs;
      healthyBaselineTime = -1;
      return stage;
    },
    getStage(targetQueueId) {
      return queueId === targetQueueId ? stage : 0;
    },
    reset(targetQueueId) {
      if (targetQueueId && queueId !== targetQueueId) return;
      resetAll();
    },
  };
}
