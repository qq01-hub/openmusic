import { createPortal } from 'react-dom';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { Captions } from 'lucide-react';
import type { LyricLine, QueueItem } from '../types';
import { useTrackLyrics } from '../hooks/useTrackLyrics';
import { readLocalPlaybackTime, useActiveLyricPosition, useSmoothPlaybackTimeEffect } from '../hooks/useSmoothPlaybackTime';
import { useTrackDuration } from '../hooks/useTrackDuration';
import { filterDisplayLyrics, getCoverUrl, getTrackKey, LYRIC_SYNC_LEAD_SEC } from '../api/music';
import { computeWordSweepStates, resolveLineWords } from '../lib/wordLyrics';
import { createElectronLyricsPayload, isElectronRenderer } from '../lib/electronLyrics';
import { getSourceShortLabel } from '../lib/sourceLabels';
import { useSignedApiUrl } from '../lib/signedApiUrl';
import { useFavorites } from '../hooks/useFavorites';
import { useSocket } from '../hooks/useSocket';
import { canPauseInRoom, canSeekInRoom } from '../lib/roomPermissions';
import { normalizePlayMode, nextPlayMode, PLAY_MODE_META } from '../lib/playMode';
import { useAudioStore } from '../stores/audioStore';
import { useRoomStore } from '../stores/roomStore';
import { useChatSystemToastStore } from '../stores/chatSystemToastStore';
import { markGuideFeatureUsed } from '../lib/userGuide';
import Tooltip from './Tooltip';

interface Props {
  song: QueueItem | null;
}

interface HostProps extends Props {
  togglePlay?: (isPlaying: boolean) => Promise<boolean>;
  skipSong?: () => Promise<{ success: boolean; error?: string }>;
  onOpenPlayer?: () => void;
}

interface DesktopLyricsStoreState {
  electronOpen: boolean;
  pipWindow: Window | null;
  pipAlign: 'left' | 'center';
  setElectronOpen: (open: boolean) => void;
  setPipWindow: (win: Window | null) => void;
  togglePipAlign: () => void;
}

const useDesktopLyricsStore = create<DesktopLyricsStoreState>((set) => ({
  electronOpen: false,
  pipWindow: null,
  pipAlign: 'left',
  setElectronOpen: (electronOpen) => set({ electronOpen }),
  setPipWindow: (pipWindow) => set({ pipWindow }),
  togglePipAlign: () => set((s) => ({ pipAlign: s.pipAlign === 'left' ? 'center' : 'left' })),
}));

const PIP_STYLE = `
  :root {
    --lyrics-scale: 1;
    --sweep-pct: 100%;
    color-scheme: dark;
    font-family: "Source Han Sans SC", "Segoe UI Variable Text", "Segoe UI", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; background: #181a1f; color: #f6f7f8; -webkit-font-smoothing: antialiased; }
  body { display: flex; align-items: stretch; }
  .taskbar-pip {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: flex;
    width: 100%;
    height: 100%;
    align-items: center;
    gap: calc(10px * var(--lyrics-scale));
    padding: calc(6px * var(--lyrics-scale)) calc(12px * var(--lyrics-scale));
    user-select: none;
  }
  .taskbar-pip.is-center { justify-content: center; }
  .taskbar-pip__backdrop {
    position: absolute;
    z-index: -2;
    inset: -24px;
    width: calc(100% + 48px);
    height: calc(100% + 48px);
    object-fit: cover;
    filter: blur(26px) saturate(1.2);
    opacity: 0.30;
    pointer-events: none;
  }
  .taskbar-pip::after {
    content: "";
    position: absolute;
    z-index: -1;
    inset: 0;
    background: linear-gradient(90deg, rgba(24, 26, 31, 0.88), rgba(28, 30, 36, 0.84));
    pointer-events: none;
  }
  .taskbar-pip__cover {
    width: calc(34px * var(--lyrics-scale));
    height: calc(34px * var(--lyrics-scale));
    flex-shrink: 0;
    border-radius: calc(6px * var(--lyrics-scale));
    object-fit: cover;
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
  }
  .taskbar-pip__lines {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    gap: calc(2px * var(--lyrics-scale));
  }
  .taskbar-pip.is-center .taskbar-pip__lines {
    align-items: center;
    text-align: center;
  }
  .taskbar-pip__active {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: calc(15px * var(--lyrics-scale));
    font-weight: 600;
    line-height: 1.22;
    color: #f6f7f8;
  }
  .taskbar-pip__active.has-sweep > span {
    background-image: linear-gradient(
      90deg,
      #f6f7f8 0%,
      #f6f7f8 max(0%, calc(var(--sweep-pct) - 2.5%)),
      rgba(255, 255, 255, 0.48) min(100%, calc(var(--sweep-pct) + 2.5%)),
      rgba(255, 255, 255, 0.48) 100%
    );
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .taskbar-pip__sub {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: calc(12px * var(--lyrics-scale));
    font-weight: 400;
    line-height: 1.18;
    color: #a9adb5;
  }
  .taskbar-pip__rail {
    position: absolute;
    top: 50%;
    right: 8px;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 4px;
    border-radius: 10px;
    background: rgba(36, 38, 42, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.09);
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .taskbar-pip:hover .taskbar-pip__rail { opacity: 1; }
  .taskbar-pip__icon-btn {
    width: 28px;
    height: 26px;
    border: 0;
    background: transparent;
    color: #f6f7f8;
    opacity: 0.84;
    border-radius: 7px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    padding: 0;
  }
  .taskbar-pip__icon-btn:hover { opacity: 1; background: rgba(255, 255, 255, 0.09); }
  .taskbar-pip__icon-btn.is-fav { color: #f24e6c; opacity: 0.96; }
  .taskbar-pip__icon-btn.is-fav svg path { fill: #f24e6c; stroke: #f24e6c; }
`;

function notify(message: string, type: 'success' | 'error' = 'error') {
  window.dispatchEvent(new CustomEvent('openmusic:visual-toast', { detail: { message, type } }));
}

function computeLineSweepRatio(
  line: LyricLine | null,
  nextLineTime: number | undefined,
  trackDuration: number,
  syncTimeSec: number,
): number | null {
  if (!line || !line.text.trim()) return null;
  const words = resolveLineWords(line, nextLineTime, trackDuration);
  if (words.length > 0) {
    const states = computeWordSweepStates(words, syncTimeSec);
    let totalChars = 0;
    let sungChars = 0;
    for (let i = 0; i < words.length; i += 1) {
      const weight = Math.max(1, Array.from(words[i].text).length);
      totalChars += weight;
      const st = states[i];
      if (st.status === 'sung') sungChars += weight;
      else if (st.status === 'active') sungChars += weight * st.progress;
    }
    return totalChars > 0 ? Math.max(0, Math.min(1, sungChars / totalChars)) : null;
  }
  const end = line.endTime ?? nextLineTime ?? (trackDuration > line.time ? trackDuration : line.time + 3.5);
  const span = Math.max(0.25, end - line.time);
  return Math.max(0, Math.min(1, (syncTimeSec - line.time) / span));
}

function useDesktopLyricsState(song: QueueItem | null) {
  const duration = useTrackDuration(song);
  const lyrics = useTrackLyrics(song);
  const displayLines = useMemo(() => filterDisplayLyrics(lyrics), [lyrics]);
  const { activeIndex } = useActiveLyricPosition(displayLines, duration);
  return { displayLines, activeIndex, duration };
}

function DesktopLyricsContent({ song, pipDoc }: Props & { pipDoc: Document }) {
  const { displayLines, activeIndex, duration } = useDesktopLyricsState(song);
  const isPlaying = useRoomStore((s) => Boolean(s.room?.isPlaying));
  const pipAlign = useDesktopLyricsStore((s) => s.pipAlign);
  const togglePipAlign = useDesktopLyricsStore((s) => s.togglePipAlign);
  const { isFavorite, toggleFavorite } = useFavorites();
  const favorited = isFavorite(song);
  const trackKey = song ? getTrackKey(song) : '';
  const actualSource = useAudioStore((s) => (trackKey ? s.actualMediaByTrack[trackKey]?.source : undefined));
  const displaySource = actualSource || song?.source || 'netease';
  const rawCoverUrl = song ? getCoverUrl(song, 'thumb') : null;
  const signedCoverUrl = useSignedApiUrl(rawCoverUrl);
  const [coverBroken, setCoverBroken] = useState(false);

  useEffect(() => {
    setCoverBroken(false);
  }, [signedCoverUrl]);

  const active = activeIndex >= 0 ? displayLines[activeIndex] : null;
  const next = activeIndex >= 0 ? displayLines[activeIndex + 1] : null;

  useEffect(() => {
    const root = pipDoc.documentElement;
    if (!song || !active) {
      root.style.setProperty('--sweep-pct', '100%');
      return;
    }
    const writeSweep = () => {
      const raw = readLocalPlaybackTime(song);
      const ratio = computeLineSweepRatio(active, next?.time, duration, raw + LYRIC_SYNC_LEAD_SEC);
      root.style.setProperty('--sweep-pct', `${((ratio ?? 1) * 100).toFixed(1)}%`);
    };
    writeSweep();
    if (!isPlaying) return;
    const timer = window.setInterval(writeSweep, 50);
    return () => window.clearInterval(timer);
  }, [active, duration, isPlaying, next?.time, pipDoc, song]);

  if (!song) {
    return (
      <main className={`taskbar-pip ${pipAlign === 'center' ? 'is-center' : ''}`} aria-live="polite">
        <div className="taskbar-pip__lines">
          <div className="taskbar-pip__active"><span>暂无播放歌曲</span></div>
          <div className="taskbar-pip__sub">OpenMusic 桌面歌词</div>
        </div>
      </main>
    );
  }

  const subText = active?.translation
    || (next?.text && next.text !== active?.text ? next.text : '')
    || `${song.artist} · ${song.name} · ${getSourceShortLabel(displaySource)}`;

  return (
    <main className={`taskbar-pip ${pipAlign === 'center' ? 'is-center' : ''}`} aria-live="polite">
      {signedCoverUrl && !coverBroken && (
        <>
          <img
            key={`bg:${song.source}:${song.id}:${signedCoverUrl}`}
            className="taskbar-pip__backdrop"
            src={signedCoverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setCoverBroken(true)}
          />
          <img
            key={`fg:${song.source}:${song.id}:${signedCoverUrl}`}
            className="taskbar-pip__cover"
            src={signedCoverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setCoverBroken(true)}
          />
        </>
      )}
      <div className="taskbar-pip__lines">
        <div className={`taskbar-pip__active ${active ? 'has-sweep' : ''}`}>
          <span>{active?.text || (displayLines.length ? displayLines[0].text : '暂无歌词')}</span>
        </div>
        {subText ? <div className="taskbar-pip__sub">{subText}</div> : null}
      </div>
      <div className="taskbar-pip__rail" role="group" aria-label="歌词快捷操作">
        <button
          type="button"
          className={`taskbar-pip__icon-btn ${favorited ? 'is-fav' : ''}`}
          aria-label={favorited ? '取消收藏' : '收藏当前歌曲'}
          onClick={() => { void toggleFavorite(song); }}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
          </svg>
        </button>
        <button
          type="button"
          className="taskbar-pip__icon-btn"
          aria-label={pipAlign === 'left' ? '切换居中对齐' : '切换左对齐'}
          onClick={togglePipAlign}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {pipAlign === 'left' ? (
              <>
                <path d="M17 12H7" />
                <path d="M19 6H5" />
                <path d="M15 18H9" />
              </>
            ) : (
              <>
                <path d="M15 12H3" />
                <path d="M21 6H3" />
                <path d="M17 18H3" />
              </>
            )}
          </svg>
        </button>
      </div>
    </main>
  );
}

function ElectronLyricsBridge({ song, favorited }: Props & { favorited: boolean }) {
  const { displayLines, activeIndex, duration } = useDesktopLyricsState(song);
  const isPlaying = useRoomStore((s) => Boolean(s.room?.isPlaying));
  const playMode = useRoomStore((s) => normalizePlayMode(s.room?.playMode));
  const canControlPlayback = useRoomStore((s) => s.canControlPlayback);
  const canPause = useRoomStore((s) => canPauseInRoom(s.room, s.canControlPlayback));
  const canSeek = useRoomStore((s) => canSeekInRoom(s.room, s.canControlPlayback));
  const trackKey = song ? getTrackKey(song) : '';
  const actualSource = useAudioStore((s) => (trackKey ? s.actualMediaByTrack[trackKey]?.source : undefined));
  const displaySource = actualSource || song?.source || 'netease';
  const rawCoverUrl = song ? getCoverUrl(song, 'thumb') : null;
  const signedCoverUrl = useSignedApiUrl(rawCoverUrl);
  const api = window.electronAPI!;
  const active = activeIndex >= 0 ? displayLines[activeIndex] : null;
  const next = activeIndex >= 0 ? displayLines[activeIndex + 1] : null;
  const lastProgressSentRef = useRef<number>(-1);
  const lastElapsedSentRef = useRef<number>(-1);

  const emitSnapshot = useCallback((overrideRawTime?: number) => {
    if (!song) {
      lastProgressSentRef.current = -1;
      lastElapsedSentRef.current = -1;
      api.updateLyrics(createElectronLyricsPayload({
        title: 'OpenMusic',
        artist: '',
        source: '',
        activeText: '暂无播放歌曲',
        isPlaying: false,
        elapsedSec: 0,
        durationSec: 0,
        favorited: false,
      }));
      return;
    }
    const rawTime = overrideRawTime ?? readLocalPlaybackTime(song);
    const progress = active
      ? computeLineSweepRatio(active, next?.time, duration, rawTime + LYRIC_SYNC_LEAD_SEC)
      : null;
    lastProgressSentRef.current = progress ?? -1;
    lastElapsedSentRef.current = rawTime;
    api.updateLyrics(createElectronLyricsPayload({
      title: song.name,
      artist: song.artist,
      source: getSourceShortLabel(displaySource),
      pic: signedCoverUrl || song.pic,
      activeText: active?.text || (displayLines.length ? displayLines[0].text : '暂无歌词'),
      translation: active?.translation,
      nextText: next?.text,
      progress,
      isPlaying,
      elapsedSec: rawTime,
      durationSec: duration,
      favorited,
      playMode,
      canPause,
      canSkip: true,
      canSeek,
      canChangeMode: canControlPlayback,
    }));
  }, [
    active,
    api,
    canControlPlayback,
    canPause,
    canSeek,
    displayLines,
    displaySource,
    duration,
    favorited,
    isPlaying,
    next?.text,
    next?.time,
    playMode,
    signedCoverUrl,
    song,
  ]);

  useEffect(() => {
    emitSnapshot();
  }, [emitSnapshot]);

  useSmoothPlaybackTimeEffect(
    (rawTime) => {
      emitSnapshot(rawTime);
    },
    Boolean(song && active),
  );

  useEffect(() => {
    if (!song || !isPlaying) return;
    const timer = window.setInterval(() => {
      const rawTime = readLocalPlaybackTime(song);
      const nextProgress = active
        ? computeLineSweepRatio(active, next?.time, duration, rawTime + LYRIC_SYNC_LEAD_SEC)
        : null;
      const progressMoved = nextProgress !== null && Math.abs(nextProgress - lastProgressSentRef.current) >= 0.012;
      const elapsedMoved = Math.abs(rawTime - lastElapsedSentRef.current) >= 0.45;
      if (!progressMoved && !elapsedMoved) return;
      emitSnapshot(rawTime);
    }, 60);
    return () => window.clearInterval(timer);
  }, [active, duration, emitSnapshot, isPlaying, next?.time, song]);

  return null;
}

/**
 * 房间顶层常驻桌面歌词宿主：
 * 1) 进出沉浸模式或纯净模式隐藏底栏卸载 MiniPlayer 时，不中断已开启的桌面/任务栏歌词；
 * 2) 从 Electron 系统托盘直接打开任务栏歌词时，自动感知并推送实时歌词与逐字扫光进度。
 */
export function DesktopLyricsHost({ song, togglePlay, skipSong, onOpenPlayer }: HostProps) {
  const electron = isElectronRenderer();
  const electronOpen = useDesktopLyricsStore((s) => s.electronOpen);
  const pipWindow = useDesktopLyricsStore((s) => s.pipWindow);
  const setElectronOpen = useDesktopLyricsStore((s) => s.setElectronOpen);
  const setPipWindow = useDesktopLyricsStore((s) => s.setPipWindow);
  const { isFavorite, toggleFavorite } = useFavorites();
  const { requestSkip, setRoomPlayMode } = useSocket();
  const favorited = isFavorite(song);

  const songRef = useRef(song);
  const isFavoriteRef = useRef(isFavorite);
  const toggleFavoriteRef = useRef(toggleFavorite);
  const controlsRef = useRef({ togglePlay, skipSong, requestSkip, setRoomPlayMode, onOpenPlayer });
  const globalFavoriteBusyRef = useRef(false);
  songRef.current = song;
  isFavoriteRef.current = isFavorite;
  toggleFavoriteRef.current = toggleFavorite;
  controlsRef.current = { togglePlay, skipSong, requestSkip, setRoomPlayMode, onOpenPlayer };

  useEffect(() => {
    if (!electron) return;
    const api = window.electronAPI;
    let disposed = false;
    void api?.isLyricsOpen?.().then((open) => {
      if (!disposed) setElectronOpen(Boolean(open));
    }).catch(() => {});
    const offOpened = api?.onLyricsOpened?.(() => setElectronOpen(true));
    const offClosed = api?.onLyricsClosed?.(() => setElectronOpen(false));
    const offFav = api?.onGlobalToggleFavorite?.(() => {
      const currentSong = songRef.current;
      if (!currentSong || globalFavoriteBusyRef.current) return;
      globalFavoriteBusyRef.current = true;
      const wasFavorited = isFavoriteRef.current(currentSong);
      void toggleFavoriteRef.current(currentSong).then((res) => {
        if (!res.success) {
          window.electronAPI?.sendLyricsPulse?.({ kind: 'info', text: res.error || '收藏失败' });
          return;
        }
        const nowFavorited = !wasFavorited;
        const text = nowFavorited ? `♥ 已收藏《${currentSong.name}》` : `已取消收藏《${currentSong.name}》`;
        window.electronAPI?.sendLyricsPulse?.({ kind: nowFavorited ? 'favorite' : 'info', text });
        if (!nowFavorited) {
          useChatSystemToastStore.getState().show(text);
        }
      }).finally(() => {
        globalFavoriteBusyRef.current = false;
      });
    });
    const offAction = api?.onLyricsAction?.((action) => {
      if (!action?.type) return;
      const roomState = useRoomStore.getState();
      const room = roomState.room;
      const currentSong = songRef.current;
      if (action.type === 'open-app') {
        controlsRef.current.onOpenPlayer?.();
        return;
      }
      if (!currentSong || !room) return;
      if (action.type === 'toggle-play') {
        if (canPauseInRoom(room, roomState.canControlPlayback) && controlsRef.current.togglePlay) {
          void controlsRef.current.togglePlay(!room.isPlaying);
        } else {
          window.electronAPI?.sendLyricsPulse?.({ kind: 'info', text: '当前房间仅房主/管理员可暂停或继续播放' });
        }
        return;
      }
      if (action.type === 'next') {
        if (roomState.canControlPlayback && controlsRef.current.skipSong) {
          void controlsRef.current.skipSong().then((res) => {
            if (!res.success && res.error) {
              window.electronAPI?.sendLyricsPulse?.({ kind: 'info', text: res.error });
            }
          });
        } else {
          void controlsRef.current.requestSkip().then((res) => {
            window.electronAPI?.sendLyricsPulse?.({
              kind: 'info',
              text: res.success ? '已发起投票切歌' : (res.error || '切歌请求失败'),
            });
          });
        }
        return;
      }
      if (action.type === 'prev') {
        if (canSeekInRoom(room, roomState.canControlPlayback)) {
          const cur = readLocalPlaybackTime(currentSong);
          useAudioStore.getState().seekPlayback?.(Math.max(0, cur - 10));
        }
        return;
      }
      if (action.type === 'seek') {
        const target = Number(action.timeSec);
        if (canSeekInRoom(room, roomState.canControlPlayback) && Number.isFinite(target) && target >= 0) {
          useAudioStore.getState().seekPlayback?.(target);
        }
        return;
      }
      if (action.type === 'cycle-play-mode') {
        if (!roomState.canControlPlayback) {
          window.electronAPI?.sendLyricsPulse?.({ kind: 'info', text: '仅房主/管理员可切换房间播放顺序' });
          return;
        }
        const currentMode = normalizePlayMode(room.playMode);
        let nextMode = nextPlayMode(currentMode);
        if (nextMode === 'artist-shuffle' && !room.artistShuffle) {
          nextMode = nextPlayMode(nextMode);
        }
        void controlsRef.current.setRoomPlayMode(nextMode).then((res) => {
          window.electronAPI?.sendLyricsPulse?.({
            kind: 'info',
            text: res.success ? `播放顺序：${PLAY_MODE_META[nextMode].label}` : (res.error || '切换失败'),
          });
        });
      }
    });
    return () => {
      disposed = true;
      offOpened?.();
      offClosed?.();
      offFav?.();
      offAction?.();
    };
  }, [electron, setElectronOpen]);

  useEffect(() => {
    if (pipWindow?.closed) setPipWindow(null);
  }, [pipWindow, setPipWindow]);

  useEffect(() => () => {
    const livePip = useDesktopLyricsStore.getState().pipWindow;
    if (livePip && !livePip.closed) {
      livePip.close();
      useDesktopLyricsStore.getState().setPipWindow(null);
    }
    if (electron && useDesktopLyricsStore.getState().electronOpen) {
      window.electronAPI?.updateLyrics(createElectronLyricsPayload({
        title: 'OpenMusic',
        artist: '',
        source: '',
        activeText: '暂无播放歌曲',
      }));
    }
  }, [electron]);

  return (
    <>
      {electron && electronOpen && <ElectronLyricsBridge song={song} favorited={favorited} />}
      {!electron && pipWindow && !pipWindow.closed
        ? createPortal(<DesktopLyricsContent song={song} pipDoc={pipWindow.document} />, pipWindow.document.body)
        : null}
    </>
  );
}

export default function DesktopLyricsPiP(_props: Props) {
  const electron = isElectronRenderer();
  const electronOpen = useDesktopLyricsStore((s) => s.electronOpen);
  const pipWindow = useDesktopLyricsStore((s) => s.pipWindow);
  const setElectronOpen = useDesktopLyricsStore((s) => s.setElectronOpen);
  const setPipWindow = useDesktopLyricsStore((s) => s.setPipWindow);

  const toggleOpen = useCallback(async () => {
    markGuideFeatureUsed('room-desktop-lyrics');
    if (electron) {
      if (electronOpen) {
        await window.electronAPI?.closeLyrics();
        setElectronOpen(false);
        return;
      }
      try {
        await window.electronAPI?.openLyrics();
        setElectronOpen(true);
      } catch {
        notify('任务栏歌词窗口打开失败，请重试');
      }
      return;
    }
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
      return;
    }
    const api = window.documentPictureInPicture;
    if (!api) {
      notify('当前浏览器不支持桌面歌词，请使用最新版 Chrome、Edge 或下载桌面客户端');
      return;
    }
    try {
      const nextWindow = await api.requestWindow({ width: 460, height: 64 });
      nextWindow.document.title = 'OpenMusic 桌面歌词';
      const style = nextWindow.document.createElement('style');
      style.textContent = PIP_STYLE;
      nextWindow.document.head.appendChild(style);
      const syncWindowScale = () => {
        const scale = Math.min(1.4, Math.max(0.82, Math.min(nextWindow.innerWidth / 440, nextWindow.innerHeight / 58)));
        nextWindow.document.documentElement.style.setProperty('--lyrics-scale', scale.toFixed(3));
      };
      syncWindowScale();
      nextWindow.addEventListener('resize', syncWindowScale);
      nextWindow.addEventListener('pagehide', () => {
        nextWindow.removeEventListener('resize', syncWindowScale);
        setPipWindow(null);
      }, { once: true });
      setPipWindow(nextWindow);
    } catch (error) {
      if ((error as DOMException)?.name !== 'AbortError') {
        notify('桌面歌词窗口打开失败，请重试');
      }
    }
  }, [electron, electronOpen, pipWindow, setElectronOpen, setPipWindow]);

  const isOpen = electron ? electronOpen : Boolean(pipWindow && !pipWindow.closed);
  const tipLabel = isOpen
    ? (electron ? '关闭任务栏歌词' : '关闭桌面歌词')
    : (electron ? '任务栏歌词 (TaskbarLyrics)' : '桌面歌词');

  return (
    <Tooltip content={tipLabel}>
      <button
        type="button"
        data-guide="room-desktop-lyrics"
        onClick={() => void toggleOpen()}
        className={`om-press om-ico-btn relative inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full hover:bg-white/[0.09] ${
          isOpen ? 'bg-white/[0.1] text-white' : 'text-white/60 hover:text-white'
        }`}
        aria-label={isOpen ? '关闭桌面歌词' : '打开桌面歌词'}
        aria-pressed={isOpen}
      >
        <Captions className="om-ico om-ico--lyrics h-4 w-4" aria-hidden />
        {isOpen && (
          <span
            className="om-pip-dot-breathe pointer-events-none absolute inset-x-0 bottom-0.5 mx-auto h-1 w-1 rounded-full bg-netease-red"
            aria-hidden="true"
          />
        )}
      </button>
    </Tooltip>
  );
}
