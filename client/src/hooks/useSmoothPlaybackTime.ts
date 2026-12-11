import { useEffect, useRef, useState } from 'react';

import { useRoomStore } from '../stores/roomStore';
import { useAudioStore } from '../stores/audioStore';
import { clampPlaybackTime, resolveDisplayDurationSeconds } from '../hooks/useTrackDuration';
import { getClientPlaybackState, getPlaybackTime } from '../lib/playbackState';
import { getSharedAudio } from '../lib/audioElement';
import { isAudioBoundToQueue } from '../lib/audioTrackBinding';
import { isRoomAudioTakenOver } from '../lib/roomAudioPriority';
import { selectDisplayedPlaybackTime } from '../lib/displayedPlaybackTime';
import { findActiveLyricIndex } from '../lib/lyricActiveIndex';
import { LYRIC_SYNC_LEAD_SEC } from '../api/music';
import { isPerfLiteActive } from '../lib/perfGuard';
import { isHostPageHidden, subscribeHostVisibility } from './useVisualRenderPolicy';
import type { LyricLine, Song, QueueItem } from '../types';

type TimeCapSong = Pick<Song, 'duration' | 'id' | 'source'> & Partial<Pick<QueueItem, 'queueId'>>;

const HIDDEN_TICK_MS = 250;
const VISIBLE_TICK_MIN_MS = 100;
const LITE_VISIBLE_TICK_MIN_MS = 160;

let rafId = 0;
let hiddenTimerId: ReturnType<typeof setTimeout> | null = null;
let unsubscribeVisibility: (() => void) | null = null;
let loopSubscribers = 0;
let storeTimeSubscribers = 0;
let lastTrackKey = '';
let lastPublishedTime = 0;
let lastStorePublishedSecond = -1;
let lastTickAt = 0;
const directTimeListeners = new Set<(time: number) => void>();

function publishSmoothPlaybackTime(time: number, force = false) {
  if (!force && Math.abs(time - lastPublishedTime) < 0.05) return;
  lastPublishedTime = time;

  // 先通知零 React 重渲染的直连订阅者（进度条 DOM ref、歌词行号二分判定）
  if (directTimeListeners.size > 0) {
    directTimeListeners.forEach((listener) => listener(time));
  }

  // 仅当存在直接订阅原始浮点时间的 React 组件，或整秒发生变化时才写入 Zustand，消除 22Hz 全局 Store 广播
  const sec = Math.floor(time);
  if (force || storeTimeSubscribers > 0 || sec !== lastStorePublishedSecond) {
    lastStorePublishedSecond = sec;
    useAudioStore.getState().setSmoothPlaybackTime(time);
  }
}

function getSongDisplayDurationSec(song: TimeCapSong | null | undefined): number {
  if (!song) return 0;
  const { lrcDurationMs, lrcTrackKey, mediaDurationMs, mediaTrackKey } = useAudioStore.getState();
  return resolveDisplayDurationSeconds(song, {
    lrcDurationMs,
    lrcTrackKey,
    mediaDurationMs,
    mediaTrackKey,
  });
}

function capSongTime(time: number, song: TimeCapSong | null | undefined): number {
  const dur = getSongDisplayDurationSec(song);
  return dur > 0 ? Math.min(time, dur) : time;
}

function stateMatchesSong(song: TimeCapSong | null | undefined): boolean {
  const state = getClientPlaybackState();
  if (!state?.trackId || !song?.queueId) return true;
  return state.trackId === song.queueId;
}

function readAudioCurrentTime(song: TimeCapSong | null | undefined): number | null {
  const audio = getSharedAudio();
  if (!audio.src || !Number.isFinite(audio.currentTime)) return null;
  return capSongTime(audio.currentTime, song);
}

/**
 * 全音源播放中优先以本机实际出声位置显示，消除切歌缓冲导致的整首抢跑
 * 试听占用、待解锁、暂停或刚进房未就绪时回退房间时间轴，避免进度闪跳
 */
function resolveDisplayedPlaybackTime(song: TimeCapSong | null | undefined): number | null {
  if (!song || !stateMatchesSong(song)) return null;
  const audio = getSharedAudio();
  const state = getClientPlaybackState();
  const audioStore = useAudioStore.getState();
  const audioBound = Boolean(song.queueId && isAudioBoundToQueue(audio, song.queueId));
  const audioCurrentTime = audioBound ? readAudioCurrentTime(song) : null;
  const stateTime = state ? capSongTime(getPlaybackTime(state), song) : null;
  const selected = selectDisplayedPlaybackTime({
    audioBound,
    audioCurrentTime,
    audioPaused: audio.paused,
    audioSeeking: audio.seeking,
    audioReadyState: audio.readyState,
    trackLoading: audioStore.trackLoading,
    roomTakenOver: isRoomAudioTakenOver(),
    needsAudioUnlock: audioStore.needsAudioUnlock,
    stateTime,
    statePlaying: state ? state.status === 'playing' : Boolean(useRoomStore.getState().room?.isPlaying),
    songSource: song.source,
  });
  return selected !== null ? selected : readAudioCurrentTime(song);
}

function publishAudioTimeForSong(song: TimeCapSong | null | undefined, force = false) {
  if (!stateMatchesSong(song)) return;
  const displayed = resolveDisplayedPlaybackTime(song);
  if (displayed !== null) {
    publishSmoothPlaybackTime(displayed, force);
    return;
  }
  const state = getClientPlaybackState();
  if (state) {
    publishSmoothPlaybackTime(capSongTime(getPlaybackTime(state), song), force);
  }
}

function clearScheduledTick() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (hiddenTimerId !== null) {
    clearTimeout(hiddenTimerId);
    hiddenTimerId = null;
  }
}

function stopLoop() {
  clearScheduledTick();
  unsubscribeVisibility?.();
  unsubscribeVisibility = null;
}

function scheduleNextTick() {
  clearScheduledTick();
  if (loopSubscribers <= 0) {
    stopLoop();
    return;
  }
  if (isHostPageHidden()) {
    hiddenTimerId = setTimeout(tick, HIDDEN_TICK_MS);
    return;
  }
  rafId = requestAnimationFrame(tick);
}

function tick(now?: number) {
  rafId = 0;
  hiddenTimerId = null;
  if (loopSubscribers <= 0) {
    stopLoop();
    return;
  }

  const ts = typeof now === 'number' ? now : performance.now();
  const minInterval = isPerfLiteActive() ? LITE_VISIBLE_TICK_MIN_MS : VISIBLE_TICK_MIN_MS;
  if (ts - lastTickAt >= minInterval) {
    lastTickAt = ts;
    const { room } = useRoomStore.getState();
    publishAudioTimeForSong(room?.current ?? null);
  }
  scheduleNextTick();
}

function startLoop() {
  if (!unsubscribeVisibility) {
    unsubscribeVisibility = subscribeHostVisibility(() => {
      if (loopSubscribers <= 0) {
        stopLoop();
        return;
      }
      const { room } = useRoomStore.getState();
      publishAudioTimeForSong(room?.current ?? null, true);
      scheduleNextTick();
    });
  }
  if (!rafId && hiddenTimerId === null) {
    scheduleNextTick();
  }
}

/** seek / 切歌时立即对齐进度 */
export function snapSmoothPlaybackTime(time: number) {
  publishSmoothPlaybackTime(time, true);
}

export function readLocalPlaybackTime(song: TimeCapSong | null | undefined): number {
  const displayed = resolveDisplayedPlaybackTime(song);
  if (displayed !== null) return displayed;
  if (!song || !stateMatchesSong(song)) {
    return useAudioStore.getState().smoothPlaybackTime;
  }
  const fromAudio = readAudioCurrentTime(song);
  if (fromAudio !== null) return fromAudio;
  return capSongTime(getPlaybackTime(getClientPlaybackState()), song);
}

function usePlaybackTimeLoop(
  isPlaying: boolean,
  current: TimeCapSong | null | undefined,
  playbackVersion: number,
) {
  useEffect(() => {
    const trackKey = current ? `${current.source}:${current.id}:${current.queueId}` : '';
    const trackChanged = trackKey !== lastTrackKey;
    lastTrackKey = trackKey;

    if (trackChanged) {
      snapSmoothPlaybackTime(0);
    }
  }, [playbackVersion, current?.queueId, current?.id, current?.source]);

  useEffect(() => {
    publishAudioTimeForSong(current ?? null, true);

    if (!isPlaying) {
      return;
    }

    loopSubscribers += 1;
    startLoop();

    return () => {
      loopSubscribers -= 1;
      if (loopSubscribers <= 0) stopLoop();
    };
  }, [isPlaying, current?.queueId, current?.id, current?.source, playbackVersion]);
}

/**
 * 零 React 重渲染订阅播放时间：适合进度条 DOM ref 直写等高频纯视觉更新。
 */
export function useSmoothPlaybackTimeEffect(
  onTime: (time: number) => void,
  enabled = true,
): void {
  const isPlaying = useRoomStore((s) => s.room?.isPlaying ?? false);
  const current = useRoomStore((s) => s.room?.current);
  const playbackVersion = useAudioStore((s) => s.playbackVersion);
  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  usePlaybackTimeLoop(enabled && isPlaying, current, playbackVersion);

  useEffect(() => {
    if (!enabled) return;
    const notify = (time: number) => onTimeRef.current(time);
    directTimeListeners.add(notify);
    notify(readLocalPlaybackTime(useRoomStore.getState().room?.current ?? null));
    return () => {
      directTimeListeners.delete(notify);
    };
  }, [enabled, current?.queueId, current?.id, current?.source, playbackVersion]);
}

/**
 * 精准订阅当前高亮歌词行号：在全局 RAF 回调内完成 O(log N) 二分计算，
 * 仅当行号或首句前状态真正切换（约每 3~5 秒一次）时才触发 React 重渲染，
 * 彻底消除 22Hz 歌词容器空转重绘。
 */
export function useActiveLyricPosition(
  displayLines: LyricLine[],
  duration = 0,
): { activeIndex: number; beforeFirstLine: boolean } {
  const isPlaying = useRoomStore((s) => s.room?.isPlaying ?? false);
  const current = useRoomStore((s) => s.room?.current);
  const playbackVersion = useAudioStore((s) => s.playbackVersion);
  const linesRef = useRef(displayLines);
  const durationRef = useRef(duration);
  linesRef.current = displayLines;
  durationRef.current = duration;

  const compute = (rawTime: number) => {
    const lines = linesRef.current;
    const dur = durationRef.current;
    const displayTime = dur > 0 ? clampPlaybackTime(rawTime, dur) : rawTime;
    const syncTime = displayTime + LYRIC_SYNC_LEAD_SEC;
    const activeIndex = findActiveLyricIndex(lines, syncTime);
    const beforeFirstLine = lines.length > 0 && activeIndex < 0 && syncTime < lines[0].time;
    return { activeIndex, beforeFirstLine };
  };

  const [pos, setPos] = useState(() => compute(readLocalPlaybackTime(current ?? null)));

  usePlaybackTimeLoop(isPlaying, current, playbackVersion);

  useEffect(() => {
    const sync = (rawTime: number) => {
      const next = compute(rawTime);
      setPos((prev) => (
        prev.activeIndex === next.activeIndex && prev.beforeFirstLine === next.beforeFirstLine
          ? prev
          : next
      ));
    };
    directTimeListeners.add(sync);
    sync(readLocalPlaybackTime(useRoomStore.getState().room?.current ?? null));
    return () => {
      directTimeListeners.delete(sync);
    };
  }, [displayLines, duration, current?.queueId, current?.id, current?.source, playbackVersion]);

  return pos;
}

/**
 * 歌词与进度条用的高频播放时间（全局单例 RAF）
 * 播放中且本机音频已绑定就绪时优先读取本机 audio.currentTime，其余状态回退房间时钟
 */
export function useSmoothPlaybackTime(): number {
  const isPlaying = useRoomStore((s) => s.room?.isPlaying ?? false);
  const current = useRoomStore((s) => s.room?.current);
  const playbackVersion = useAudioStore((s) => s.playbackVersion);
  useEffect(() => {
    storeTimeSubscribers += 1;
    return () => {
      storeTimeSubscribers = Math.max(0, storeTimeSubscribers - 1);
    };
  }, []);
  // RAF 写入 smoothPlaybackTime 以驱动重绘；展示值始终读本机 audio
  useAudioStore((s) => s.smoothPlaybackTime);
  usePlaybackTimeLoop(isPlaying, current, playbackVersion);

  return readLocalPlaybackTime(current ?? null);
}

/** 仅在整秒变化时重渲染，供纯 mm:ss 时间文本使用 */
export function useSmoothPlaybackSecond(): number {
  const isPlaying = useRoomStore((s) => s.room?.isPlaying ?? false);
  const current = useRoomStore((s) => s.room?.current);
  const playbackVersion = useAudioStore((s) => s.playbackVersion);
  useAudioStore((s) => Math.floor(s.smoothPlaybackTime));
  usePlaybackTimeLoop(isPlaying, current, playbackVersion);

  return Math.floor(readLocalPlaybackTime(current ?? null));
}
