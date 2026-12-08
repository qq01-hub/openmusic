import { memo, useMemo, useRef } from 'react';
import { ListMusic } from 'lucide-react';
import type { PlaylistPlatform, PlaylistSearchItem } from '../api/music/playlist';
import { resizeCoverUrl } from '../lib/coverUrl';
import {
  SONG_RESULT_PAGE_SIZE_OPTIONS,
  type SongResultPageSize,
} from '../lib/songResultPagination';
import { immersiveGlassListFooter, immersiveGlassListRow } from '../lib/immersiveGlass';
import { useProgressiveRenderCount, useVirtualListWindow } from '../hooks/useVirtualListWindow';
import MusicLoading from './MusicLoading';
import PageNumberPagination from './PageNumberPagination';
import PageSizeSelect from './PageSizeSelect';
import { RESULT_BODY_HEIGHT } from './SearchSkeleton';
import SourceBadge from './SourceBadge';
import Tooltip from './Tooltip';

const FALLBACK_PLAYLIST_COVER =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect fill="%23333" width="48" height="48"/><text x="24" y="28" text-anchor="middle" fill="%23666" font-size="16">♪</text></svg>';

interface RowProps {
  playlist: PlaylistSearchItem;
  immersiveGlass: boolean;
  disabled: boolean;
  lazyCover?: boolean;
  onSelect: (platform: PlaylistPlatform, id: string) => void;
}

const PlaylistSearchRow = memo(function PlaylistSearchRow({
  playlist,
  immersiveGlass,
  disabled,
  lazyCover = false,
  onSelect,
}: RowProps) {
  const coverSrc = (playlist.coverImgUrl ? resizeCoverUrl(playlist.coverImgUrl, 'thumb') : '') || FALLBACK_PLAYLIST_COVER;
  const source = playlist.platform === 'qq'
    ? 'tencent'
    : playlist.platform === 'kugou'
      ? 'kugou'
      : playlist.platform === 'qishui'
        ? 'qishui'
        : 'netease';
  const fallbackCreator = playlist.platform === 'qq'
    ? 'QQ歌单'
    : playlist.platform === 'kugou'
      ? '酷狗歌单'
      : playlist.platform === 'qishui'
        ? '汽水歌单'
        : '网易歌单';

  return (
    <Tooltip content="双击查看歌单" side="bottom">
      <div
        className={`om-result-row group flex cursor-pointer items-center gap-2 rounded-xl p-2.5 sm:gap-3 sm:p-3 ${
          immersiveGlass ? immersiveGlassListRow : 'hover:bg-white/[0.06] active:bg-white/[0.08]'
        }`}
        onDoubleClick={() => {
          if (!disabled) onSelect(playlist.platform, playlist.id);
        }}
      >
        <div className="h-12 w-12 flex-shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
          <img
            src={coverSrc}
            alt=""
            width={48}
            height={48}
            loading={lazyCover ? 'lazy' : 'eager'}
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.08]"
          />
        </div>
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-sm font-medium">{playlist.name}</p>
          <p className="truncate text-xs text-netease-muted">
            {playlist.creatorName || fallbackCreator} · {playlist.trackCount} 首
          </p>
        </div>
        <SourceBadge source={source} variant="muted" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(playlist.platform, playlist.id);
          }}
          disabled={disabled}
          className="om-press-sm flex flex-shrink-0 items-center gap-1 rounded-full bg-netease-red/10 px-2.5 py-1 text-xs font-medium text-netease-red transition-colors hover:bg-netease-red hover:text-white disabled:opacity-50"
        >
          <ListMusic className="h-4 w-4" />
          查看
        </button>
      </div>
    </Tooltip>
  );
});

interface Props {
  playlists: PlaylistSearchItem[];
  loading: boolean;
  searching: boolean;
  page: number;
  pageSize: SongResultPageSize;
  total: number;
  totalPages: number;
  resetKey: string;
  fillHeight?: boolean;
  immersiveGlass?: boolean;
  onSelect: (platform: PlaylistPlatform, id: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: SongResultPageSize) => void;
}

function PlaylistSearchList({
  playlists,
  loading,
  searching,
  page,
  pageSize,
  total,
  totalPages,
  resetKey,
  fillHeight = false,
  immersiveGlass = false,
  onSelect,
  onPageChange,
  onPageSizeChange,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const progressiveCount = useProgressiveRenderCount(playlists.length, resetKey, 20, 24);
  const virtual = useVirtualListWindow(scrollRef, {
    count: progressiveCount,
    itemSize: 80,
    resetKey,
  });
  const visiblePlaylists = useMemo(
    () => (virtual.startIndex === 0 && virtual.endIndex === playlists.length
      ? playlists
      : playlists.slice(virtual.startIndex, virtual.endIndex)),
    [playlists, virtual.endIndex, virtual.startIndex],
  );
  const rowDisabled = loading || searching;

  return (
    <div
      className={`flex min-h-0 flex-col ${fillHeight ? 'h-full' : ''}`}
      style={fillHeight ? undefined : { height: RESULT_BODY_HEIGHT }}
    >
      <div
        ref={scrollRef}
        className={`room-modal-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5 ${loading ? 'pointer-events-none' : ''}`}
      >
        <div
          className={`space-y-2 transition-opacity ${loading ? 'opacity-40' : ''}`}
          style={virtual.topSpacerPx > 0 || virtual.bottomSpacerPx > 0
            ? { paddingTop: virtual.topSpacerPx, paddingBottom: virtual.bottomSpacerPx }
            : undefined}
        >
          {visiblePlaylists.map((playlist, idx) => (
            <PlaylistSearchRow
              key={`${playlist.platform}-${playlist.id}`}
              playlist={playlist}
              immersiveGlass={immersiveGlass}
              disabled={rowDisabled}
              lazyCover={virtual.startIndex + idx >= 12}
              onSelect={onSelect}
            />
          ))}
        </div>
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/35">
            <MusicLoading label="正在搜索歌单" compact />
          </div>
        )}
      </div>
      <div
        className={`mt-auto flex-shrink-0 overflow-visible pt-2.5 ${
          immersiveGlass ? immersiveGlassListFooter : 'border-t border-white/[0.06]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PageSizeSelect
              value={pageSize}
              options={SONG_RESULT_PAGE_SIZE_OPTIONS}
              onChange={onPageSizeChange}
            />
            <span className="text-[11px] tabular-nums text-white/42">
              共 {total} 个
            </span>
          </div>
          <PageNumberPagination
            page={page}
            totalPages={totalPages}
            disabled={loading}
            scrollRef={scrollRef}
            onPageChange={onPageChange}
          />
        </div>
      </div>
    </div>
  );
}

export default memo(PlaylistSearchList);
