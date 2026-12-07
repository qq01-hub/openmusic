import type { SearchResult } from '../types';
import { getSongUrlInfo, songKey } from '../api/music';
import { resolveQishuiLocalPlaybackUrl, isQishuiLocalPlaybackUrl, retainActivePlaybackUrl } from './qishuiLocalPlayback';
import {
  applyIndependentAudioLoudness,
  applyIndependentAudioVolume,
  getSharedAudio,
  resetIndependentAudioLoudness,
} from './audioElement';
import { getAudioController } from './audioController';
import { configureInlineAudio, isIOS } from './audioUnlock';
import {
  acquireRoomAudio,
  consumeRoomResumeRequest,
  isRoomAudioTakenOver,
  markRoomPausedForLocalPlayback,
  releaseRoomAudio,
  resetRoomAudioPriority,
  unregisterRoomAudio,
} from './roomAudioPriority';
import { useAudioStore } from '../stores/audioStore';
import { useRoomStore } from '../stores/roomStore';
import { getUserPlaybackQuality } from '../api/music/quality';
import { cacheSongAudio, getCachedSongAudio, playSongAudio, releaseSongAudioSource, setSongAudioSource, songAudioCacheKey } from './songAudioCache';

export type SongPreviewStatus = 'idle' | 'loading' | 'playing' | 'error';
export type SongPreviewOwner = 'search' | 'favorites' | 'library';

export type SongPreviewState = {
  key: string | null;
  status: SongPreviewStatus;
  error: string | null;
  currentTime: number;
  duration: number;
};

let previewAudio: HTMLAudioElement | null = null;
let activeKey: string | null = null;
let activePreviewOwner: SongPreviewOwner | null = null;
let status: SongPreviewStatus = 'idle';
let lastError: string | null = null;
let loadToken = 0;
let previewAbortController: AbortController | null = null;

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((cb) => cb());
}

export function applyPreviewVolume(volume: number): void {
  if (!previewAudio) return;
  applyIndependentAudioVolume(previewAudio, volume);
}

function syncPreviewVolume(): void {
  applyPreviewVolume(useAudioStore.getState().volume);
}

function getOrCreatePreviewAudio(): HTMLAudioElement {
  if (!previewAudio) {
    previewAudio = new Audio();
    configureInlineAudio(previewAudio);
    if (isIOS()) previewAudio.crossOrigin = 'anonymous';
    previewAudio.preload = 'metadata';
    syncPreviewVolume();
    const notifyProgress = () => {
      if (activeKey && status === 'playing') notify();
    };
    for (const event of ['timeupdate', 'loadedmetadata', 'durationchange', 'seeked']) {
      previewAudio.addEventListener(event, notifyProgress);
    }
    previewAudio.addEventListener('ended', () => {
      finishPreview({ resumeRoom: true });
    });
    previewAudio.addEventListener('error', () => {
      if (status === 'loading' || status === 'playing') {
        lastError = '试听加载失败';
        status = 'error';
        notify();
        // 播放中出错时 play() 已经 resolve，不会再走下面的 catch，必须在这里归还音频
        releaseAudio();
        resumeRoomAudioIfNeeded();
      }
    });
  }
  return previewAudio;
}

function pauseRoomAudioLocally() {
  const room = useRoomStore.getState().room;
  if (room?.isPlaying) markRoomPausedForLocalPlayback();
  const audio = getSharedAudio();
  if (!audio.paused) {
    audio.pause();
  }
  // 再入队 pause，排在可能已排队的 play/sync 之后，避免被跟播立刻挤掉
  getAudioController().enqueue(() => {
    if (!isRoomAudioTakenOver()) return;
    if (!getSharedAudio().paused) {
      getSharedAudio().pause();
    }
  });
}

function takeOverPreviewAudio() {
  pauseRoomAudioLocally();
  acquireRoomAudio('preview', () => {
    // 被其它本机播放接管：立即停止试听并销毁试听条，避免两路音频同时出声
    loadToken += 1;
    previewAbortController?.abort();
    previewAbortController = null;
    if (previewAudio) {
      previewAudio.pause();
      resetIndependentAudioLoudness(previewAudio);
      releaseSongAudioSource(previewAudio);
      previewAudio.removeAttribute('src');
      previewAudio.load();
    }
    if (status !== 'idle' || activeKey !== null) {
      activeKey = null;
      activePreviewOwner = null;
      status = 'idle';
      lastError = null;
      notify();
    }
  });
}

function releaseAudio(): boolean {
  return releaseRoomAudio('preview');
}

function resumeRoomAudioIfNeeded() {
  // 其它本机播放（如聊天音乐卡片）仍占用音频时不要抢回播放
  if (isRoomAudioTakenOver()) return;
  consumeRoomResumeRequest();
  const room = useRoomStore.getState().room;
  if (room?.isPlaying) {
    useAudioStore.getState().retryPlayback?.(true);
  }
}

function finishPreview(options: { resumeRoom: boolean }) {
  const wasActive = status !== 'idle' || activeKey !== null;
  loadToken += 1;
  previewAbortController?.abort();
  previewAbortController = null;
  const audio = previewAudio;
  if (audio) {
    audio.pause();
    resetIndependentAudioLoudness(audio);
    releaseSongAudioSource(audio);
    audio.removeAttribute('src');
    audio.load();
  }
  activeKey = null;
  activePreviewOwner = null;
  status = 'idle';
  lastError = null;
  const released = releaseAudio();
  unregisterRoomAudio('preview');
  if (wasActive || released) notify();
  if (options.resumeRoom !== false && (wasActive || released)) resumeRoomAudioIfNeeded();
}

export function getSongPreviewState(): SongPreviewState {
  const audio = activeKey && status === 'playing' ? previewAudio : null;
  const duration = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  const currentTime = audio && Number.isFinite(audio.currentTime)
    ? Math.max(0, Math.min(audio.currentTime, duration))
    : 0;
  return { key: activeKey, status, error: lastError, currentTime, duration };
}

export function seekSongPreview(time: number, key: string): void {
  if (!previewAudio || activeKey !== key || !Number.isFinite(time)) return;
  if (status !== 'playing') return;
  const { duration } = getSongPreviewState();
  if (duration <= 0) return;
  previewAudio.currentTime = Math.max(0, Math.min(time, duration));
  notify();
}

export function subscribeSongPreview(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function stopSongPreview(options: { resumeRoom?: boolean; owner?: SongPreviewOwner } = {}) {
  if (options.owner && activePreviewOwner !== options.owner) return;
  if (status === 'idle' && !activeKey) return;
  finishPreview({ resumeRoom: options.resumeRoom !== false });
}

/** 离开房间/重置会话时清理，避免把音频占用带到下一个房间 */
export function resetSongPreview(): void {
  stopSongPreview({ resumeRoom: false });
  resetRoomAudioPriority();
}

export async function toggleSongPreview(song: SearchResult, owner: SongPreviewOwner = 'search'): Promise<void> {
  const key = songKey(song);
  const audio = getOrCreatePreviewAudio();

  if (activeKey === key) {
    if (status === 'loading') return;
    if (status === 'playing') {
      finishPreview({ resumeRoom: true });
      return;
    }
    // error：重新拉流
  }

  const token = ++loadToken;
  audio.pause();
  previewAbortController?.abort();
  const previewAbort = new AbortController();
  previewAbortController = previewAbort;
  activeKey = key;
  activePreviewOwner = owner;
  status = 'loading';
  lastError = null;
  notify();

  takeOverPreviewAudio();

  try {
    const resolved = await getSongUrlInfo(song);
    if (token !== loadToken || activeKey !== key) return;
    let url = resolved.url;
    if (!url) throw new Error('empty url');
    const cacheKey = songAudioCacheKey(song, resolved.qualityLabel || getUserPlaybackQuality(song.source || 'netease'));
    const cachedAudio = await getCachedSongAudio(cacheKey);
    if (token !== loadToken || activeKey !== key) return;
    const sourceUrl = url;
    const recoverLocal = song.source === 'qishui' && isQishuiLocalPlaybackUrl(sourceUrl)
      ? async () => {
        const local = await resolveQishuiLocalPlaybackUrl(sourceUrl, previewAbort.signal);
        if (local.status !== 'ok') throw new Error('汽水试听解密失败');
        retainActivePlaybackUrl(local.url);
        return local.url;
      }
      : undefined;
    if (!cachedAudio && recoverLocal) url = await recoverLocal();
    if (token !== loadToken || activeKey !== key) return;

    setSongAudioSource(audio, url, cachedAudio, cacheKey, recoverLocal);
    applyIndependentAudioLoudness(audio, resolved.loudness);
    await playSongAudio(audio);
    if (token !== loadToken || activeKey !== key) return;
    if (!cachedAudio) void cacheSongAudio(cacheKey, url, previewAbort.signal);
    status = 'playing';
    lastError = null;
    notify();
  } catch (err) {
    if (token !== loadToken) return;
    lastError = err instanceof Error && err.message ? '试听失败，换一首试试' : '试听失败';
    status = 'error';
    notify();
    releaseAudio();
    resumeRoomAudioIfNeeded();
  }
}
