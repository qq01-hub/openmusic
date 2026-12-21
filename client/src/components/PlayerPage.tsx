import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import {
  ChevronDown, Play, Pause, SkipForward, Loader2, Tv, Check, RotateCcw, RotateCw,
} from 'lucide-react';
import { useParams } from 'react-router-dom';
import { copyToClipboard } from '../lib/copyToClipboard';
import { useRoomStore } from '../stores/roomStore';
import { useAudioStore } from '../stores/audioStore';

import { useSocket } from '../hooks/useSocket';
import { useFavorites } from '../hooks/useFavorites';

import { getCoverUrl, getTrackKey } from '../api/music';
import { useTrackLyrics } from '../hooks/useTrackLyrics';
import { patchRoomVisualFx, roomVisualFxLive, subscribeRoomVisualFx } from '../lib/roomVisualFxLive';

import SyncedLyricsPane from './playback/SyncedLyricsPane';
import VinylPlayer from './VinylPlayer';
import SongInfoPanel from './SongInfoPanel';

import PlaybackProgressBar from './playback/PlaybackProgressBar';
import PlaybackTimeLabel from './playback/PlaybackTimeLabel';
import Tooltip from './Tooltip';
import VolumeControl from './VolumeControl';
import FavoriteButton from './FavoriteButton';
import PlayModeButton from './PlayModeButton';
import AmbientCoverLayers from './AmbientCoverLayers';
import { updateMediaSessionPlaybackState } from '../lib/mediaSession';
import { canPauseInRoom, canSeekInRoom } from '../lib/roomPermissions';

interface Props {
  onClose: () => void;
}

export default memo(function PlayerPage({ onClose }: Props) {
  const { roomId } = useParams();
  const [tvCopied, setTvCopied] = useState(false);

  const {
    roomStoreId,
    roomName,
    listenerCount,
    hasRoom,
    current,
    isPlaying,
    lyricOffset,
    hasPendingSkip,
    canSeek,
    canPause,
    canControlPlayback,
    canAdjustLyrics,
  } = useRoomStore(useShallow((s) => {
    const currentRoom = s.room;
    return {
      roomStoreId: currentRoom?.id ?? '',
      roomName: currentRoom?.name ?? '',
      listenerCount: currentRoom?.users?.filter((u) => !u.readOnly).length ?? currentRoom?.userCount ?? 0,
      hasRoom: Boolean(currentRoom),
      current: currentRoom?.current ?? null,
      isPlaying: currentRoom?.isPlaying ?? false,
      lyricOffset: currentRoom?.lyricOffsetSeconds ?? 0,
      hasPendingSkip: currentRoom?.skipRequests?.some((req) => req.requestedBy === s.mySocketId) ?? false,
      canSeek: canSeekInRoom(currentRoom, s.canControlPlayback),
      canPause: canPauseInRoom(currentRoom, s.canControlPlayback),
      canControlPlayback: s.canControlPlayback,
      canAdjustLyrics: s.isOwner || s.isAdmin,
    };
  }));
  const trackLoading = useAudioStore((s) => s.trackLoading);
  const setTrackLoading = useAudioStore((s) => s.setTrackLoading);
  const seekPlayback = useAudioStore((s) => s.seekPlayback);
  const localPlayback = useAudioStore((s) => s.localPlayback);
  const currentTrackKey = current ? getTrackKey(current) : '';
  const actualMedia = useAudioStore((s) => (currentTrackKey ? s.actualMediaByTrack[currentTrackKey] : undefined));
  const { togglePlay, skipSong, requestSkip, adjustRoomLyrics } = useSocket();
  const { isFavorite, toggleFavorite } = useFavorites();
  const vinylFavBusyRef = useRef(false);
  const currentRef = useRef(current);
  const isFavoriteRef = useRef(isFavorite);
  const toggleFavoriteRef = useRef(toggleFavorite);
  currentRef.current = current;
  isFavoriteRef.current = isFavorite;
  toggleFavoriteRef.current = toggleFavorite;
  const [vinylHeartSeq, setVinylHeartSeq] = useState(0);
  const lyricAdjustmentPending = useRef(false);
  const skipPendingRef = useRef(false);
  const skipMsgTimerRef = useRef<number | null>(null);
  const tvCopiedTimerRef = useRef<number | null>(null);
  const [adjustingLyrics, setAdjustingLyrics] = useState(false);
  const [lyricError, setLyricError] = useState('');
  const [closing, setClosing] = useState(false);
  const [playIconSeq, setPlayIconSeq] = useState(0);
  const [skipNudgeSeq, setSkipNudgeSeq] = useState(0);
  const [nudgeCcwSeq, setNudgeCcwSeq] = useState(0);
  const [nudgeCwSeq, setNudgeCwSeq] = useState(0);
  const [offsetHudVisible, setOffsetHudVisible] = useState(false);
  const [showTranslation, setShowTranslation] = useState(
    () => roomVisualFxLive.current.lyricShowTranslation !== false,
  );
  const prevPlayingRef = useRef(isPlaying);
  const closeTimerRef = useRef<number | null>(null);
  const offsetHudTimerRef = useRef<number | null>(null);

  const [skipError, setSkipError] = useState('');
  const [skipMsg, setSkipMsg] = useState('');

  useEffect(() => subscribeRoomVisualFx(() => {
    setShowTranslation(roomVisualFxLive.current.lyricShowTranslation !== false);
  }), []);

  useEffect(() => {
    if (prevPlayingRef.current !== isPlaying) {
      prevPlayingRef.current = isPlaying;
      setPlayIconSeq((s) => s + 1);
    }
  }, [isPlaying]);

  useEffect(() => () => {
    if (skipMsgTimerRef.current !== null) window.clearTimeout(skipMsgTimerRef.current);
    if (tvCopiedTimerRef.current !== null) window.clearTimeout(tvCopiedTimerRef.current);
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    if (offsetHudTimerRef.current !== null) window.clearTimeout(offsetHudTimerRef.current);
  }, []);

  const handleAnimatedClose = useCallback(() => {
    if (closing) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 170);
  }, [closing, onClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleAnimatedClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAnimatedClose]);

  const qualityLabel = actualMedia?.qualityLabel ?? null;
  const displaySource = actualMedia?.source ?? current?.source ?? 'netease';
  const lyrics = useTrackLyrics(current);
  const hasTranslation = useMemo(() => lyrics.some((line) => Boolean(line.translation?.trim())), [lyrics]);

  const handlePlayPause = () => {
    if (!hasRoom) return;
    const next = !isPlaying;
    if (!next) {
      localPlayback?.(false);
    }
    updateMediaSessionPlaybackState(next ? 'playing' : 'paused');
    togglePlay(next);
    if (next) localPlayback?.(true);
  };

  const handleSeek = useCallback((time: number) => {
    seekPlayback?.(time);
  }, [seekPlayback]);

  const handleToggleTranslation = useCallback(() => {
    patchRoomVisualFx({ lyricShowTranslation: !roomVisualFxLive.current.lyricShowTranslation });
  }, []);

  const handleAdjustLyrics = async (delta: number) => {
    if (!current || !canAdjustLyrics || lyricAdjustmentPending.current) return;
    if (delta < 0) setNudgeCcwSeq((s) => s + 1);
    else setNudgeCwSeq((s) => s + 1);
    lyricAdjustmentPending.current = true;
    setAdjustingLyrics(true);
    setLyricError('');
    try {
      const result = await adjustRoomLyrics(current, delta);
      if (!result.success) {
        setLyricError(result.error || '歌词微调失败，请重试');
      } else {
        setOffsetHudVisible(true);
        if (offsetHudTimerRef.current !== null) window.clearTimeout(offsetHudTimerRef.current);
        offsetHudTimerRef.current = window.setTimeout(() => {
          offsetHudTimerRef.current = null;
          setOffsetHudVisible(false);
        }, 2200);
      }
    } catch {
      setLyricError('歌词微调失败，请检查连接后重试');
    } finally {
      lyricAdjustmentPending.current = false;
      setAdjustingLyrics(false);
    }
  };

  const handleSkip = async () => {
    if (skipPendingRef.current) return;
    setSkipNudgeSeq((s) => s + 1);
    skipPendingRef.current = true;
    setSkipError('');
    setSkipMsg('');
    setTrackLoading(true);
    try {
      const res = await skipSong();
      if (!res.success) {
        setTrackLoading(false);
        setSkipError(res.error || '切歌失败');
      }
    } finally {
      skipPendingRef.current = false;
    }
  };

  const handleRequestSkip = async () => {
    if (skipPendingRef.current) return;
    setSkipNudgeSeq((s) => s + 1);
    skipPendingRef.current = true;
    setSkipError('');
    setSkipMsg('');
    try {
      const res = await requestSkip();
      if (res.success) {
        setSkipMsg('已提交切歌申请，等待房主同意');
        if (skipMsgTimerRef.current !== null) window.clearTimeout(skipMsgTimerRef.current);
        skipMsgTimerRef.current = window.setTimeout(() => {
          skipMsgTimerRef.current = null;
          setSkipMsg('');
        }, 3000);
      } else {
        setSkipError(res.error || '申请失败');
      }
    } finally {
      skipPendingRef.current = false;
    }
  };

  const handleVinylDoubleClick = useCallback(() => {
    const song = currentRef.current;
    if (!song || vinylFavBusyRef.current) return;
    vinylFavBusyRef.current = true;
    const nextFavorited = !isFavoriteRef.current(song);
    void toggleFavoriteRef.current(song)
      .then((res) => {
        if (res.success && nextFavorited) {
          setVinylHeartSeq((s) => s + 1);
        }
      })
      .finally(() => {
        vinylFavBusyRef.current = false;
      });
  }, []);

  if (!current) return null;

  const handleCopyTvLink = async () => {
    const id = roomId || roomStoreId;
    if (!id) return;
    const ok = await copyToClipboard(`${window.location.origin}/tv/${id}`);
    if (ok) {
      setTvCopied(true);
      if (tvCopiedTimerRef.current !== null) window.clearTimeout(tvCopiedTimerRef.current);
      tvCopiedTimerRef.current = window.setTimeout(() => {
        tvCopiedTimerRef.current = null;
        setTvCopied(false);
      }, 2000);
    }
  };

  const coverUrl = getCoverUrl(current, 'medium');

  return (
    <div className={`fixed inset-0 z-[60] flex flex-col overflow-hidden isolate bg-[#09090b] ${closing ? 'om-player-sheet-out' : 'om-player-sheet-in'}`}>
      <AmbientCoverLayers coverUrl={coverUrl} />

      <header className="relative z-10 mx-auto flex w-full max-w-[1480px] flex-shrink-0 items-center gap-2 px-3 py-2.5 sm:px-6 sm:py-3.5 2xl:px-10 2xl:py-6 safe-top">
        <Tooltip side="bottom" content="收起歌词页 (Esc)">
          <button
            type="button"
            onClick={handleAnimatedClose}
            aria-label="收起播放器"
            className="om-press flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.06] text-white/85 transition-colors hover:bg-white/[0.14] hover:text-white sm:h-10 sm:w-10 2xl:h-14 2xl:w-14"
          >
            <ChevronDown className="h-5 w-5 sm:h-5 sm:w-5 2xl:h-8 2xl:w-8" />
          </button>
        </Tooltip>

        <div className="flex-1" />

        {hasTranslation && (
          <Tooltip side="bottom" content={showTranslation ? '隐藏翻译歌词' : '显示翻译歌词'}>
            <button
              type="button"
              onClick={handleToggleTranslation}
              aria-pressed={showTranslation}
              aria-label={showTranslation ? '隐藏翻译歌词' : '显示翻译歌词'}
              className={`om-press flex h-9 min-w-9 items-center justify-center rounded-full border px-2.5 text-xs font-medium transition-colors sm:h-10 sm:min-w-10 ${
                showTranslation
                  ? 'border-white/25 bg-white/[0.16] text-white'
                  : 'border-white/[0.09] bg-white/[0.05] text-white/60 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              译
            </button>
          </Tooltip>
        )}

        {canAdjustLyrics && (
          <div className="flex items-center gap-0.5 rounded-full border border-white/[0.09] bg-white/[0.05] p-0.5">
            <Tooltip side="bottom" content={`歌词提前 0.5s${lyricOffset === 0 ? '' : `（${lyricOffset > 0 ? '+' : ''}${lyricOffset.toFixed(1)}s）`}`}>
              <button
                type="button"
                onClick={() => void handleAdjustLyrics(-0.5)}
                disabled={adjustingLyrics || !lyrics.length || lyricOffset <= -30}
                className="om-press flex h-8 w-8 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40 sm:h-9 sm:w-9"
                aria-label="歌词提前 0.5 秒"
              >
                <span key={nudgeCcwSeq} className={nudgeCcwSeq > 0 ? 'om-lyric-nudge-ccw' : 'inline-flex'}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            </Tooltip>
            {(offsetHudVisible || lyricOffset !== 0) && (
              <span
                key={lyricOffset}
                className="om-saved-badge-in px-1.5 text-[11px] font-medium tabular-nums text-white/85"
              >
                {lyricOffset === 0 ? '0.0s' : `${lyricOffset > 0 ? '+' : ''}${lyricOffset.toFixed(1)}s`}
              </span>
            )}
            <span role="status" className="sr-only">{lyricOffset === 0 ? '歌词未调整' : `歌词${lyricOffset < 0 ? '提前' : '延后'} ${Math.abs(lyricOffset).toFixed(1)} 秒`}</span>
            <Tooltip side="bottom" content={`歌词延后 0.5s${lyricOffset === 0 ? '' : `（${lyricOffset > 0 ? '+' : ''}${lyricOffset.toFixed(1)}s）`}`}>
              <button
                type="button"
                onClick={() => void handleAdjustLyrics(0.5)}
                disabled={adjustingLyrics || !lyrics.length || lyricOffset >= 30}
                className="om-press flex h-8 w-8 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/[0.12] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40 sm:h-9 sm:w-9"
                aria-label="歌词延后 0.5 秒"
              >
                <span key={nudgeCwSeq} className={nudgeCwSeq > 0 ? 'om-lyric-nudge-cw' : 'inline-flex'}>
                  <RotateCw className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            </Tooltip>
          </div>
        )}

        <Tooltip side="bottom" content={tvCopied ? '已复制链接' : '复制 TV 链接'}>
          <button
            type="button"
            onClick={handleCopyTvLink}
            className="om-press flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.05] text-white/75 transition-colors hover:bg-white/[0.14] hover:text-white sm:h-10 sm:w-10"
            aria-label="TV 歌词"
          >
            {tvCopied ? (
              <span className="om-check-morph-in text-emerald-400">
                <Check className="h-4 w-4 sm:h-5 sm:w-5" />
              </span>
            ) : (
              <Tv className="h-4 w-4 sm:h-5 sm:w-5" />
            )}
          </button>
        </Tooltip>
      </header>

      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-1 overflow-hidden px-3 sm:gap-4 sm:px-6 lg:flex-row lg:gap-10 lg:px-12 2xl:gap-16 2xl:px-20">
        <div className="flex flex-shrink-0 flex-col items-center justify-center py-0 sm:py-2 lg:w-[44%] lg:py-6 2xl:py-12">
          <div className="relative flex items-center justify-center">
            {/* 唱盘后方柔和氛围光晕，增强舞台层次感（纯静态径向渐变，零滤镜开销） */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-12 rounded-full opacity-75"
              style={{
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.12) 0%, rgb(var(--om-accent-rgb) / 0.12) 34%, transparent 68%)',
              }}
            />
            <Tooltip content={isFavorite(current) ? '双击取消收藏' : '双击收藏'}>
              <div className="relative">
                <VinylPlayer
                  coverUrl={coverUrl}
                  isPlaying={isPlaying}
                  size="large"
                  className="origin-center scale-[0.92] sm:scale-100"
                  onDoubleClick={handleVinylDoubleClick}
                  heartBurstSeq={vinylHeartSeq}
                />
              </div>
            </Tooltip>
          </div>
          {/* 同频状态胶囊：赋予歌词页「一起听歌」的仪式感 */}
          <div className="mt-4 hidden items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.06] px-3.5 py-1.5 text-xs text-white/72 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] lg:inline-flex">
            <span
              className={`h-1.5 w-1.5 rounded-full ${isPlaying ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-white/35'}`}
              aria-hidden="true"
            />
            <span className="max-w-[12rem] truncate font-medium text-white/88">{roomName || '音乐房间'}</span>
            {listenerCount > 0 && (
              <>
                <span className="text-white/25" aria-hidden="true">·</span>
                <span className="tabular-nums text-white/62">{listenerCount} 人同频</span>
              </>
            )}
          </div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:max-w-2xl">
          <SongInfoPanel
            name={current.name}
            artist={current.artist}
            source={displaySource}
            requestedBy={current.requestedBy}
            blendLabel={current.blendLabel}
            qualityLabel={qualityLabel}
            size="large"
            mobileCentered
          />

          <SyncedLyricsPane
            lines={lyrics}
            onSeek={canSeek ? handleSeek : undefined}
            variant="side"
            size="large"
            scrollable
            mobileCentered
          />
        </div>
      </div>

      <footer className="relative z-10 mx-auto w-full max-w-[540px] flex-shrink-0 px-3 pt-1 pb-[max(0.65rem,var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))] sm:px-4 sm:pb-[max(1rem,var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))] 2xl:max-w-[600px] 2xl:pb-[max(1.4rem,var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))]">
        <div className="om-player-footer-glass rounded-[20px] border border-white/[0.11] bg-black/[0.26] px-3.5 py-2 shadow-[0_14px_38px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-md sm:rounded-[22px] sm:px-5 sm:py-2.5">
        <div className="mb-2 flex items-center gap-2.5 sm:mb-2.5 sm:gap-3">
          <span className="w-9 flex-shrink-0 text-right text-[11px] tabular-nums text-white/55 sm:w-10 sm:text-xs">
            <PlaybackTimeLabel song={current} mode="elapsed" />
          </span>
          <div className="min-w-0 flex-1 py-1">
            <PlaybackProgressBar
              song={current}
              onSeek={handleSeek}
              disabled={!canSeek}
              className="h-1 2xl:h-1.5"
              trackClassName="bg-white/20"
              fillClassName="bg-white"
              thumbClassName="h-2.5 w-2.5 2xl:h-3 2xl:w-3"
              showThumb
            />
          </div>
          <span className="w-9 flex-shrink-0 text-left text-[11px] tabular-nums text-white/55 sm:w-10 sm:text-xs">
            <PlaybackTimeLabel song={current} mode="duration" />
          </span>
        </div>

        <div className="relative flex items-center justify-center gap-3 sm:gap-6 2xl:gap-8">
          <VolumeControl
            compact
            iconClassName="w-4 h-4 sm:w-[18px] sm:h-[18px] 2xl:w-5 2xl:h-5"
            sliderClassName="h-20 sm:h-24 2xl:h-28"
            buttonClassName="w-9 h-9 sm:w-9 sm:h-9 2xl:w-11 2xl:h-11 text-white/75 hover:text-white"
          />

          <FavoriteButton
            song={current}
            className="h-9 w-9 text-white/75 hover:text-rose-300 sm:h-9 sm:w-9 2xl:h-11 2xl:w-11"
            iconClassName="w-4 h-4 sm:w-[18px] sm:h-[18px] 2xl:w-5 2xl:h-5"
          />

          <Tooltip content={canPause ? '暂停/播放' : (isPlaying ? '房主正在播放' : '房主已暂停')}>
            <button
              onClick={canPause ? handlePlayPause : undefined}
              disabled={trackLoading || !canPause}
              className={`om-liquid-play-btn flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-80 2xl:h-12 2xl:w-12 ${
                canPause
                  ? 'bg-white text-black shadow-[0_6px_22px_rgba(255,255,255,0.22)]'
                  : 'cursor-not-allowed bg-white/10 text-white/70'
              }`}
              aria-label="播放控制"
            >
              {trackLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <span key={playIconSeq} className={playIconSeq > 0 ? 'om-play-icon-pop' : 'inline-flex items-center justify-center'}>
                  {isPlaying ? (
                    <Pause className="h-5 w-5 fill-current stroke-none" />
                  ) : (
                    <Play className="ml-0.5 h-5 w-5 fill-current" strokeWidth={1.5} />
                  )}
                </span>
              )}
            </button>
          </Tooltip>

          {canControlPlayback ? (
            <Tooltip content="切歌">
              <button
                onClick={handleSkip}
                disabled={trackLoading}
                className="om-press flex h-9 w-9 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50 2xl:h-11 2xl:w-11"
                aria-label="切歌"
              >
                {trackLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin sm:h-[18px] sm:w-[18px] 2xl:h-5 2xl:w-5" />
                ) : (
                  <span key={skipNudgeSeq} className={skipNudgeSeq > 0 ? 'om-skip-nudge' : 'inline-flex items-center justify-center'}>
                    <SkipForward className="h-4 w-4 sm:h-[18px] sm:w-[18px] 2xl:h-5 2xl:w-5" />
                  </span>
                )}
              </button>
            </Tooltip>
          ) : (
            <Tooltip content={hasPendingSkip ? '已申请切歌' : '申请切歌'}>
              <button
                onClick={handleRequestSkip}
                disabled={hasPendingSkip}
                className="om-press flex h-9 w-9 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40 2xl:h-11 2xl:w-11"
                aria-label="申请切歌"
              >
                <span key={skipNudgeSeq} className={skipNudgeSeq > 0 ? 'om-skip-nudge' : 'inline-flex items-center justify-center'}>
                  <SkipForward className="h-4 w-4 sm:h-[18px] sm:w-[18px] 2xl:h-5 2xl:w-5" />
                </span>
              </button>
            </Tooltip>
          )}

          <PlayModeButton
            className="h-9 w-9 2xl:h-11 2xl:w-11"
            iconClassName="h-4 w-4 sm:h-[18px] sm:w-[18px] 2xl:h-5 2xl:w-5"
          />
        </div>

        {canAdjustLyrics && lyricError && <p role="alert" className="mt-1.5 text-center text-xs text-red-300">{lyricError}</p>}

        {(skipError || skipMsg) && (
          <p className={`mt-1.5 text-center text-xs 2xl:mt-2 ${skipMsg ? 'text-amber-300' : 'text-red-300'}`}>
            {skipMsg || skipError}
          </p>
        )}
        </div>
      </footer>
    </div>
  );
});
