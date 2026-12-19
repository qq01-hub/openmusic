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
import { useAudioStore } from '../stores/audioStore';
import { useRoomStore } from '../stores/roomStore';
import { useChatSystemToastStore } from '../stores/chatSystemToastStore';
import { markGuideFeatureUsed } from '../lib/userGuide';
import Tooltip from './Tooltip';

interface Props {
  song: QueueItem | null;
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
    font-family: "Segoe UI Variable Text", "Segoe UI", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;
  }
  * { box-sizing: border-box; }
  html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; background: #14161b; color: #fff; -webkit-font-smoothing: antialiased; }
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
    filter: blur(26px) saturate(1.22);
    opacity: 0.34;
    pointer-events: none;
  }
  .taskbar-pip::after {
    content: "";
    position: absolute;
    z-index: -1;
    inset: 0;
    background: linear-gradient(90deg, rgba(15, 17, 23, 0.86), rgba(18, 21, 28, 0.80));
    pointer-events: none;
  }
  .taskbar-pip__cover {
    width: calc(34px * var(--lyrics-scale));
    height: calc(34px * var(--lyrics-scale));
    flex-shrink: 0;
    border-radius: calc(7px * var(--lyrics-scale));
    object-fit: cover;
    border: 1px solid rgba(255, 255, 255, 0.14);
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
    color: #fff;
  }
  .taskbar-pip__active.has-sweep > span {
    background-image: linear-gradient(
      90deg,
      #ffffff 0%,
      #ffffff max(0%, calc(var(--sweep-pct) - 3%)),
      rgba(255, 255, 255, 0.48) min(100%, calc(var(--sweep-pct) + 3%)),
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
    color: rgba(226, 232, 240, 0.72);
  }
  .taskbar-pip__tools {
    position: absolute;
    top: 6px;
    right: 8px;
    display: flex;
    gap: 4px;
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .taskbar-pip:hover .taskbar-pip__tools { opacity: 1; }
  .taskbar-pip__btn {
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.10);
    color: rgba(255, 255, 255, 0.88);
    border-radius: 5px;
    padding: 2px 6px;
    font-size: 11px;
    cursor: pointer;
  }
  .taskbar-pip__btn:hover { background: rgba(255, 255, 255, 0.22); color: #fff; }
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
      <div className="taskbar-pip__tools">
        <button type="button" className="taskbar-pip__btn" onClick={togglePipAlign}>
          {pipAlign === 'left' ? '居中' : '靠左'}
        </button>
      </div>
    </main>
  );
}

function ElectronLyricsBridge({ song }: Props) {
  const { displayLines, activeIndex, duration } = useDesktopLyricsState(song);
  const isPlaying = useRoomStore((s) => Boolean(s.room?.isPlaying));
  const trackKey = song ? getTrackKey(song) : '';
  const actualSource = useAudioStore((s) => (trackKey ? s.actualMediaByTrack[trackKey]?.source : undefined));
  const displaySource = actualSource || song?.source || 'netease';
  const rawCoverUrl = song ? getCoverUrl(song, 'thumb') : null;
  const signedCoverUrl = useSignedApiUrl(rawCoverUrl);
  const api = window.electronAPI!;
  const active = activeIndex >= 0 ? displayLines[activeIndex] : null;
  const next = activeIndex >= 0 ? displayLines[activeIndex + 1] : null;
  const lastProgressSentRef = useRef<number>(-1);

  const emitSnapshot = useCallback((overrideRawTime?: number) => {
    if (!song) {
      lastProgressSentRef.current = -1;
      api.updateLyrics(createElectronLyricsPayload({
        title: 'OpenMusic',
        artist: '',
        source: '',
        activeText: '暂无播放歌曲',
      }));
      return;
    }
    const rawTime = overrideRawTime ?? readLocalPlaybackTime(song);
    const progress = active
      ? computeLineSweepRatio(active, next?.time, duration, rawTime + LYRIC_SYNC_LEAD_SEC)
      : null;
    if (progress !== null) {
      lastProgressSentRef.current = progress;
    } else {
      lastProgressSentRef.current = -1;
    }
    api.updateLyrics(createElectronLyricsPayload({
      title: song.name,
      artist: song.artist,
      source: getSourceShortLabel(displaySource),
      pic: signedCoverUrl || song.pic,
      activeText: active?.text || (displayLines.length ? displayLines[0].text : '暂无歌词'),
      translation: active?.translation,
      nextText: next?.text,
      progress,
    }));
  }, [active, api, displayLines, displaySource, duration, next?.text, next?.time, signedCoverUrl, song]);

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
    if (!song || !active || !isPlaying) return;
    const timer = window.setInterval(() => {
      const rawTime = readLocalPlaybackTime(song);
      const nextProgress = computeLineSweepRatio(active, next?.time, duration, rawTime + LYRIC_SYNC_LEAD_SEC);
      if (nextProgress === null) return;
      if (Math.abs(nextProgress - lastProgressSentRef.current) < 0.012) return;
      emitSnapshot(rawTime);
    }, 55);
    return () => window.clearInterval(timer);
  }, [active, duration, emitSnapshot, isPlaying, next?.time, song]);

  return null;
}

/**
 * 房间顶层常驻桌面歌词宿主：
 * 1) 进出沉浸模式或纯净模式隐藏底栏卸载 MiniPlayer 时，不中断已开启的桌面/任务栏歌词；
 * 2) 从 Electron 系统托盘直接打开任务栏歌词时，自动感知并推送实时歌词与逐字扫光进度。
 */
export function DesktopLyricsHost({ song }: Props) {
  const electron = isElectronRenderer();
  const electronOpen = useDesktopLyricsStore((s) => s.electronOpen);
  const pipWindow = useDesktopLyricsStore((s) => s.pipWindow);
  const setElectronOpen = useDesktopLyricsStore((s) => s.setElectronOpen);
  const setPipWindow = useDesktopLyricsStore((s) => s.setPipWindow);
  const { isFavorite, toggleFavorite } = useFavorites();
  const songRef = useRef(song);
  const isFavoriteRef = useRef(isFavorite);
  const toggleFavoriteRef = useRef(toggleFavorite);
  const globalFavoriteBusyRef = useRef(false);
  songRef.current = song;
  isFavoriteRef.current = isFavorite;
  toggleFavoriteRef.current = toggleFavorite;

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
    return () => {
      disposed = true;
      offOpened?.();
      offClosed?.();
      offFav?.();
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
      {electron && electronOpen && <ElectronLyricsBridge song={song} />}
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
