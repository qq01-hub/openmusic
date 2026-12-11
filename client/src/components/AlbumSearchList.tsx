import { memo, useMemo, useRef } from 'react';
import { Disc3, Heart } from 'lucide-react';
import { albumKey, type AlbumSearchItem } from '../api/music/album';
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

const FALLBACK_ALBUM_COVER =
  'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect fill="%23333" width="48" height="48"/><text x="24" y="28" text-anchor="middle" fill="%23666" font-size="16">♪</text></svg>';

interface RowProps {
  album: AlbumSearchItem;
  favorited: boolean;
  immersiveGlass: boolean;
  disabled: boolean;
  lazyCover?: boolean;
  onSelect: (album: AlbumSearchItem) => void;
  onToggleFavorite: (album: AlbumSearchItem) => void;
}

const AlbumSearchRow = memo(function AlbumSearchRow({
  album,
  favorited,
  immersiveGlass,
  disabled,
  lazyCover = false,
  onSelect,
  onToggleFavorite,
}: RowProps) {
  const rawCover = album.coverImgUrl || album.pic || '';
  const coverSrc = (rawCover ? resizeCoverUrl(rawCover, 'thumb') : '') || FALLBACK_ALBUM_COVER;
  const fallbackArtist = album.platform === 'qq'
    ? 'QQ专辑'
    : album.platform === 'kugou'
      ? '酷狗专辑'
      : album.platform === 'qishui'
        ? '汽水专辑'
        : '网易专辑';

  const metaParts: string[] = [album.artist || fallbackArtist];
  if (album.publishTime) metaParts.push(album.publishTime.slice(0, 10));
  if (album.trackCount > 0) metaParts.push(`${album.trackCount} 首`);

  return (
    <Tooltip content="双击查看专辑曲目" side="bottom">
      <div
        className={`om-result-row group flex cursor-pointer items-center gap-2 rounded-xl p-2.5 sm:gap-3 sm:p-3 ${
          immersiveGlass ? immersiveGlassListRow : 'hover:bg-white/[0.06] active:bg-white/[0.08]'
        }`}
        onDoubleClick={() => {
          if (!disabled) onSelect(album);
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
          <p className="truncate text-sm font-medium">{album.name}</p>
          <p className="truncate text-xs text-netease-muted">
            {metaParts.join(' · ')}
          </p>
        </div>
        <SourceBadge source={album.source} variant="muted" />
        <Tooltip content={favorited ? '取消收藏专辑' : '收藏专辑'}>
          <button
            type="button"
            aria-label={favorited ? `取消收藏专辑 ${album.name}` : `收藏专辑 ${album.name}`}
            aria-pressed={favorited}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(album);
            }}
            className={`om-press-sm flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors ${
              favorited
                ? 'bg-rose-500/15 text-rose-400 hover:bg-rose-500/25'
                : 'text-white/45 hover:bg-white/10 hover:text-rose-300'
            }`}
          >
            <Heart className={`h-4 w-4 ${favorited ? 'fill-current' : ''}`} />
          </button>
        </Tooltip>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(album);
          }}
          disabled={disabled}
          className="om-press-sm flex flex-shrink-0 items-center gap-1 rounded-full bg-netease-red/10 px-2.5 py-1 text-xs font-medium text-netease-red transition-colors hover:bg-netease-red hover:text-white disabled:opacity-50"
        >
          <Disc3 className="h-4 w-4" />
          查看
        </button>
      </div>
    </Tooltip>
  );
});

interface Props {
  albums: AlbumSearchItem[];
  favoriteAlbumIds: Set<string>;
  loading: boolean;
  searching: boolean;
  page: number;
  pageSize: SongResultPageSize;
  total: number;
  totalPages: number;
  resetKey: string;
  fillHeight?: boolean;
  immersiveGlass?: boolean;
  onSelect: (album: AlbumSearchItem) => void;
  onToggleFavorite: (album: AlbumSearchItem) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: SongResultPageSize) => void;
}

function AlbumSearchList({
  albums,
  favoriteAlbumIds,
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
  onToggleFavorite,
  onPageChange,
  onPageSizeChange,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const useVirtual = albums.length > 40;
  const progressiveCount = useProgressiveRenderCount(useVirtual ? 0 : albums.length, resetKey, 20, 24);
  const virtual = useVirtualListWindow(scrollRef, {
    count: useVirtual ? albums.length : progressiveCount,
    itemSize: 80,
    minVirtualCount: 40,
    resetKey,
  });
  const visibleAlbums = useMemo(
    () => (virtual.startIndex === 0 && virtual.endIndex === albums.length
      ? albums
      : albums.slice(virtual.startIndex, virtual.endIndex)),
    [albums, virtual.endIndex, virtual.startIndex],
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
          {visibleAlbums.map((album, idx) => (
            <AlbumSearchRow
              key={`${album.platform}-${album.id}`}
              album={album}
              favorited={favoriteAlbumIds.has(albumKey(album))}
              immersiveGlass={immersiveGlass}
              disabled={rowDisabled}
              lazyCover={virtual.startIndex + idx >= 12}
              onSelect={onSelect}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
        </div>
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/35">
            <MusicLoading label="正在搜索专辑" compact />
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
              共 {total} 张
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

export default memo(AlbumSearchList);
