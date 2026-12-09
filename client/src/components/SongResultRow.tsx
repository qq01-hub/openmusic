import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Plus, Minus, Loader2, Play, Pause, Share2, UserRound, Zap, Cloud } from 'lucide-react';
import type { FavoriteSong, SearchResult, Song } from '../types';
import { formatDuration, songKey } from '../api/music';
import { usePureModeStore } from '../stores/pureModeStore';
import SongCover from './SongCover';
import SongRowBadges from './SongRowBadges';
import FavoriteButton from './FavoriteButton';
import FavoriteCategorySelect from './FavoriteCategorySelect';
import Tooltip from './Tooltip';
import TruncateTip from './TruncateTip';
import { immersiveGlassListRow } from '../lib/immersiveGlass';
import { useSongPreviewState } from '../hooks/useSongPreviewState';
import { seekSongPreview, stopSongPreview, toggleSongPreview, type SongPreviewOwner } from '../lib/songPreviewPlayer';

interface Props {
  song: SearchResult;
  addingId: string | null;
  alwaysShowActions: boolean;
  inQueue: boolean;
  played: boolean;
  favorited: boolean;
  glassRow?: boolean;
  lazyCover?: boolean;
  previewOwner?: SongPreviewOwner;
  onAdd: (song: SearchResult) => void;
  onRemove?: (song: SearchResult) => void;
  cancelDisabledReason?: string;
  onAddNext?: (song: SearchResult) => void;
  /** 分享到当前房间聊天（音乐卡片） */
  onShare?: (song: SearchResult) => void;
  onArtistClick?: (artist: string) => void;
  /** 由父级传入时避免每行独立订阅 useFavorites / useSocket */
  onToggleFavorite?: (song: Song) => Promise<{ success: boolean; error?: string }>;
  extraActions?: ReactNode;
  onFavoriteChange?: (favorited: boolean) => void;
  onUnfavoriteSong?: (songKey: string) => void;
  favoriteCategory?: string;
  favoriteCategories?: string[];
  updatingFavoriteCategory?: boolean;
  onChangeFavoriteCategory?: (song: FavoriteSong, category: string) => void;
}

function SongResultRow({
  song,
  addingId,
  alwaysShowActions,
  inQueue,
  played,
  favorited,
  glassRow = false,
  lazyCover = false,
  previewOwner = 'search',
  onAdd,
  onRemove,
  cancelDisabledReason,
  onAddNext,
  onShare,
  onArtistClick,
  onToggleFavorite,
  extraActions,
  onFavoriteChange,
  onUnfavoriteSong,
  favoriteCategory,
  favoriteCategories,
  updatingFavoriteCategory = false,
  onChangeFavoriteCategory,
}: Props) {
  const key = songKey(song);
  const artistLine = `${song.artist}${song.album ? ` · ${song.album}` : ''}`;
  const durationLabel = typeof song.duration === 'number' && Number.isFinite(song.duration) && song.duration > 0
    ? formatDuration(song.duration / 1000)
    : null;
  const preview = useSongPreviewState(key);
  const isThisPreview = preview.key === key;
  const previewLoading = isThisPreview && preview.status === 'loading';
  const previewPlaying = isThisPreview && preview.status === 'playing';
  const previewActive = previewPlaying;
  const prevInQueueRef = useRef(inQueue);
  const [addedSeq, setAddedSeq] = useState(0);
  const [rowFlashing, setRowFlashing] = useState(false);

  useEffect(() => {
    const wasInQueue = prevInQueueRef.current;
    prevInQueueRef.current = inQueue;
    if (!wasInQueue && inQueue && !usePureModeStore.getState().enabled) {
      setAddedSeq((s) => s + 1);
      setRowFlashing(true);
      const timer = window.setTimeout(() => setRowFlashing(false), 580);
      return () => window.clearTimeout(timer);
    }
  }, [inQueue]);

  const secondaryVisibility = alwaysShowActions
    ? 'opacity-100'
    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100';

  const handlePreview = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    void toggleSongPreview(song, previewOwner);
  }, [previewOwner, song]);

  const handleAdd = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (preview.key === key) stopSongPreview({ resumeRoom: true });
    onAdd(song);
  }, [key, onAdd, preview.key, song]);

  const handleRemove = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (addingId === key || cancelDisabledReason) return;
    if (preview.key === key) stopSongPreview({ resumeRoom: true });
    onRemove?.(song);
  }, [addingId, cancelDisabledReason, key, onRemove, preview.key, song]);

  const handleShare = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onShare?.(song);
  }, [onShare, song]);

  const handleToggleResult = useCallback((nextFavorited: boolean) => {
    onFavoriteChange?.(nextFavorited);
    if (!nextFavorited) onUnfavoriteSong?.(key);
  }, [key, onFavoriteChange, onUnfavoriteSong]);

  const handleCategoryChange = useCallback((category: string) => {
    onChangeFavoriteCategory?.(song as FavoriteSong, category);
  }, [onChangeFavoriteCategory, song]);

  const canCancelInQueue = Boolean(inQueue && onRemove && !cancelDisabledReason);
  const hasFavoriteCategory = Boolean(favoriteCategories && onChangeFavoriteCategory);
  const mobileCompactBtn = hasFavoriteCategory ? 'h-6 w-6 sm:h-7 sm:w-7' : 'h-7 w-7';

  return (
    <div
      className={`om-result-row group flex ${previewActive || hasFavoriteCategory ? 'flex-wrap sm:flex-nowrap' : ''} cursor-pointer items-center ${hasFavoriteCategory ? 'gap-x-2 gap-y-1.5 px-2 py-2 sm:gap-2.5 sm:px-3 sm:py-2.5' : 'gap-1.5 px-2.5 py-2 sm:gap-2.5 sm:px-3 sm:py-2.5'} rounded-xl ${
        glassRow ? immersiveGlassListRow : 'hover:bg-white/[0.06] active:bg-white/[0.08]'
      } ${rowFlashing ? 'om-row-added-flash' : ''}`}
      onDoubleClick={() => { if (!inQueue && addingId !== key) handleAdd(); }}
    >
      <div className={`relative flex-shrink-0 ${hasFavoriteCategory ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-11 w-11'}`}>
        <SongCover
          song={song}
          lazy={lazyCover}
          className={`${hasFavoriteCategory ? 'h-10 w-10 sm:h-11 sm:w-11' : 'h-11 w-11'} rounded-lg bg-white/[0.06] object-cover ring-1 ${previewPlaying ? 'ring-netease-red/60' : 'ring-white/[0.08]'}`}
        />
        {previewPlaying && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center gap-[2px] rounded-lg bg-black/45"
          >
            <span className="om-eq-bar h-3 w-[2.5px] rounded-full bg-white" style={{ animationDelay: '0ms' }} />
            <span className="om-eq-bar h-3.5 w-[2.5px] rounded-full bg-netease-red" style={{ animationDelay: '180ms' }} />
            <span className="om-eq-bar h-2.5 w-[2.5px] rounded-full bg-white" style={{ animationDelay: '360ms' }} />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <TruncateTip text={song.name} as="p" className="min-w-0 truncate text-sm font-medium text-white/95" />
          {song.source === 'netease' && song.isCloud === true && (
            <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[10px] font-medium leading-none text-sky-200 select-none">
              <Cloud className="h-2.5 w-2.5" />
              云盘
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-xs text-white/50">
          <TruncateTip text={artistLine} as="p" className="min-w-0 truncate" />
          {durationLabel && (
            <span
              className="flex-shrink-0 tabular-nums text-white/38"
              aria-label={`歌曲时长 ${durationLabel}`}
            >
              {durationLabel}
            </span>
          )}
        </div>
        {isThisPreview && preview.status === 'error' && preview.error && (
          <p className="truncate text-[10px] text-amber-400/90">{preview.error}</p>
        )}
      </div>

      <SongRowBadges song={song} status={{ inQueue, played }} />

      <div
        className={hasFavoriteCategory ? 'order-last flex w-full items-center gap-1.5 pl-12 sm:order-none sm:contents' : 'contents'}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <FavoriteButton
          song={song}
          favorited={favorited}
          onToggle={onToggleFavorite}
          showOnHover={!alwaysShowActions}
          className={`${mobileCompactBtn} text-white/50 hover:bg-rose-400/12 hover:text-rose-300`}
          iconClassName="h-3.5 w-3.5"
          onToggleResult={onFavoriteChange || onUnfavoriteSong ? handleToggleResult : undefined}
        />

        {favoriteCategories && onChangeFavoriteCategory && (
          <FavoriteCategorySelect
            value={favoriteCategory || ''}
            categories={favoriteCategories}
            songName={song.name}
            onChange={handleCategoryChange}
            disabled={updatingFavoriteCategory}
          />
        )}

        {extraActions}

        {onArtistClick && (
          <Tooltip content={`搜 ${song.artist}`}>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onArtistClick(song.artist);
              }}
              className={`flex ${mobileCompactBtn} flex-shrink-0 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-white/[0.1] hover:text-white ${secondaryVisibility}`}
              aria-label={`查找 ${song.artist} 的其他歌曲`}
            >
              <UserRound className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )}

        <Tooltip content="分享">
          <button
            type="button"
            onClick={handleShare}
            className={`flex ${mobileCompactBtn} flex-shrink-0 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-sky-400/12 hover:text-sky-300 ${secondaryVisibility}`}
            aria-label="分享到聊天"
          >
            <Share2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <div
          className={previewActive
            ? (hasFavoriteCategory ? 'flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:w-36' : 'order-last flex w-full flex-shrink-0 items-center gap-2 sm:order-none sm:w-36')
            : 'flex-shrink-0'}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Tooltip content={previewPlaying ? '暂停试听' : '试听'}>
            <button
              type="button"
              onClick={handlePreview}
              disabled={previewLoading}
              className={`flex ${mobileCompactBtn} flex-shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-50 ${
                previewPlaying || previewLoading
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/50 hover:bg-white/[0.1] hover:text-white'
              } ${alwaysShowActions || previewActive || previewLoading ? 'opacity-100' : secondaryVisibility}`}
              aria-label={previewPlaying ? '暂停试听' : '试听'}
            >
              {previewLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : previewPlaying ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
          </Tooltip>
          {previewActive && (
            <div className="min-w-0 flex-1">
              <div className="flex justify-between text-[10px] tabular-nums text-netease-muted">
                <span>{formatDuration(preview.currentTime)}</span>
                <span>{preview.duration > 0 ? formatDuration(preview.duration) : ''}</span>
              </div>
              <input
                type="range"
                min={0}
                max={preview.duration || 1}
                step={0.1}
                value={preview.currentTime}
                disabled={preview.duration <= 0}
                onChange={(event) => seekSongPreview(Number(event.currentTarget.value), key)}
                aria-label={`调整 ${song.name} 的试听进度`}
                aria-valuetext={`${formatDuration(preview.currentTime)} / ${formatDuration(preview.duration)}`}
                style={{ ['--volume-pct' as string]: `${preview.duration > 0 ? (preview.currentTime / preview.duration) * 100 : 0}%` }}
                className="volume-range block h-4 w-full cursor-pointer rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/60 disabled:cursor-default disabled:opacity-50"
              />
            </div>
          )}
        </div>
      </div>

      {onAddNext && (
        inQueue ? (
          <span className="h-7 w-7 flex-shrink-0" aria-hidden="true" />
        ) : (
          <Tooltip content="点歌并插队">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                if (preview.key === key) stopSongPreview({ resumeRoom: true });
                onAddNext(song);
              }}
              disabled={addingId === key}
              aria-label="点歌并插队"
              className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-amber-400/85 transition-colors hover:bg-amber-400/12 hover:text-amber-300 disabled:opacity-50 ${secondaryVisibility}`}
            >
              <Zap className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
        )
      )}

      <Tooltip content={inQueue ? (cancelDisabledReason || (onRemove ? '取消点歌' : '已在队列')) : '点歌'}>
        <button
          type="button"
          onClick={inQueue ? (canCancelInQueue ? handleRemove : undefined) : handleAdd}
          disabled={addingId === key || (inQueue && !canCancelInQueue)}
          aria-label={inQueue ? (canCancelInQueue ? '取消点歌' : '已点歌') : '点歌'}
          className={`om-press-sm group/addbtn flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-75 sm:h-7 sm:w-[4.5rem] sm:gap-1 sm:px-2.5 sm:text-xs sm:font-medium ${
            inQueue
              ? canCancelInQueue
                ? 'bg-white/[0.08] text-emerald-300 hover:bg-rose-500/20 hover:text-rose-200'
                : 'bg-white/[0.07] text-emerald-300/85'
              : 'bg-netease-red/14 text-netease-red hover:bg-netease-red hover:text-white'
          } ${rowFlashing && inQueue ? 'om-add-btn-glow' : ''}`}
        >
          {addingId === key ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : inQueue ? (
            <>
              <span key={addedSeq} className={`${addedSeq > 0 ? 'om-check-morph-in ' : ''}${canCancelInQueue ? 'group-hover/addbtn:hidden' : ''}`}>
                <Check className="h-3.5 w-3.5" />
              </span>
              {canCancelInQueue && <Minus className="hidden h-3.5 w-3.5 group-hover/addbtn:inline" />}
              <span className={`hidden sm:inline ${canCancelInQueue ? 'group-hover/addbtn:hidden' : ''}`}>已点</span>
              {canCancelInQueue && <span className="hidden sm:group-hover/addbtn:inline">取消</span>}
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">点歌</span>
            </>
          )}
        </button>
      </Tooltip>
    </div>
  );
}

export default memo(SongResultRow, (prev, next) => {
  const prevKey = songKey(prev.song);
  const nextKey = songKey(next.song);
  return (
    prevKey === nextKey
    && (prev.addingId === prevKey) === (next.addingId === nextKey)
    && prev.alwaysShowActions === next.alwaysShowActions
    && prev.inQueue === next.inQueue
    && prev.played === next.played
    && prev.favorited === next.favorited
    && prev.glassRow === next.glassRow
    && prev.lazyCover === next.lazyCover
    && prev.previewOwner === next.previewOwner
    && prev.onAdd === next.onAdd
    && prev.onAddNext === next.onAddNext
    && prev.onShare === next.onShare
    && prev.onRemove === next.onRemove
    && prev.cancelDisabledReason === next.cancelDisabledReason
    && prev.onArtistClick === next.onArtistClick
    && prev.onToggleFavorite === next.onToggleFavorite
    && prev.extraActions === next.extraActions
    && prev.onFavoriteChange === next.onFavoriteChange
    && prev.onUnfavoriteSong === next.onUnfavoriteSong
    && prev.favoriteCategory === next.favoriteCategory
    && prev.favoriteCategories === next.favoriteCategories
    && prev.updatingFavoriteCategory === next.updatingFavoriteCategory
    && prev.onChangeFavoriteCategory === next.onChangeFavoriteCategory
    && prev.song.name === next.song.name
    && prev.song.artist === next.song.artist
    && prev.song.album === next.song.album
    && prev.song.pic === next.song.pic
    && prev.song.duration === next.song.duration
  );
});
