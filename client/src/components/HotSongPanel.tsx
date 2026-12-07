import { memo, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { Check, Flame, Heart, Plus, Loader2, Sparkles, ThumbsUp } from 'lucide-react';
import type { RoomHighlightItem, SearchResult } from '../types';
import { songKey } from '../api/music';
import { useVirtualListWindow } from '../hooks/useVirtualListWindow';
import { useRoomQueueKeys } from '../hooks/useRoomSongKeySets';
import { isHostPageHidden } from '../hooks/useVisualRenderPolicy';
import { useRoomStore } from '../stores/roomStore';
import { usePureModeStore } from '../stores/pureModeStore';
import {
  type HotRankSource,
  getNeteaseHotToplist,
  getPlatformHotSongs,
  getRoomHighlights,
  peekNeteaseHotToplist,
} from '../api/music/toplist';
import SongCover from './SongCover';
import TruncateTip from './TruncateTip';
import Tooltip from './Tooltip';
import MusicLoading from './MusicLoading';

interface Props {
  addingId: string | null;
  onAdd: (song: SearchResult) => void;
  compact?: boolean;
  embedded?: boolean;
  compactLimit?: number;
  neteaseEnabled?: boolean;
}

const TOPLIST_LIMIT = 200;
const PLATFORM_LIMIT = 100;
const HIGHLIGHTS_LIMIT = 40;
const COMPACT_LIMIT = 30;
const SOURCE_STORAGE_KEY = 'openmusic:hot-rank-source';
type HotRankSong = SearchResult & Partial<Pick<RoomHighlightItem, 'favoriteCount' | 'likeCount' | 'playCount'>>;
type HotRankView = {
  title: string;
  songs: HotRankSong[];
  loading: boolean;
  error: string;
};

function readStoredSource(): HotRankSource {
  try {
    const v = localStorage.getItem(SOURCE_STORAGE_KEY);
    if (v === 'platform' || v === 'netease' || v === 'highlights') return v;
  } catch {
    // private mode
  }
  return 'netease';
}

function rankClass(rank: number) {
  if (rank === 1) return 'text-amber-300 font-bold tabular-nums drop-shadow-[0_0_8px_rgba(251,191,36,0.35)]';
  if (rank === 2) return 'text-slate-200/90 font-semibold tabular-nums';
  if (rank === 3) return 'text-orange-300/85 font-semibold tabular-nums';
  return 'text-white/36 font-medium tabular-nums';
}

const ToplistRow = memo(function ToplistRow({
  song,
  rank,
  isAdding,
  inQueue,
  onAdd,
  showSignals = false,
}: {
  song: HotRankSong;
  rank: number;
  isAdding: boolean;
  inQueue: boolean;
  onAdd: (song: SearchResult) => void;
  showSignals?: boolean;
}) {
  const favCount = Number(song.favoriteCount) || 0;
  const likeCount = Number(song.likeCount) || 0;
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

  return (
    <div
      className={`group flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-[background-color] duration-150 hover:bg-white/[0.06] ${
        rowFlashing ? 'om-row-added-flash' : ''
      }`}
      onDoubleClick={() => onAdd(song)}
    >
      <span className={`w-5 flex-shrink-0 text-center text-[11px] leading-none ${rankClass(rank)}`}>
        {rank}
      </span>
      <SongCover
        song={song}
        size="thumb"
        lazy={false}
        className="h-9 w-9 flex-shrink-0 rounded-lg bg-netease-card object-cover ring-1 ring-white/[0.08]"
      />
      <div className="min-w-0 flex-1 self-stretch flex flex-col justify-center gap-0.5">
        <TruncateTip
          text={song.name}
          as="p"
          className="min-w-0 truncate text-sm font-medium leading-5 text-white/92"
        />
        <div className="flex items-center gap-1.5 min-w-0">
          <TruncateTip
            text={song.artist}
            as="p"
            className="min-w-0 flex-1 truncate text-[11px] leading-4 text-netease-muted"
          />
          {showSignals && (favCount > 0 || likeCount > 0) && (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[10px] leading-4 tabular-nums text-white/45">
              {favCount > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <Heart className="h-2.5 w-2.5 fill-current text-netease-red/75" />
                  {favCount}
                </span>
              )}
              {likeCount > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <ThumbsUp className="h-2.5 w-2.5 text-white/45" />
                  {likeCount}
                </span>
              )}
            </span>
          )}
        </div>
      </div>
      <Tooltip content={inQueue ? '已在队列' : '点歌'}>
        <button
          type="button"
          onClick={() => onAdd(song)}
          disabled={isAdding}
          className={`om-press flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full disabled:opacity-50 ${
            isAdding
              ? 'bg-netease-red/20 text-netease-red opacity-100'
              : inQueue
                ? 'bg-emerald-400/14 text-emerald-300 opacity-100'
                : 'bg-white/[0.07] text-white/70 opacity-100 hover:bg-netease-red hover:text-white sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
          } ${rowFlashing && inQueue ? 'om-add-btn-glow' : ''}`}
          aria-label={inQueue ? '已在队列' : '点歌'}
        >
          {isAdding ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : inQueue ? (
            <span key={addedSeq} className={addedSeq > 0 ? 'om-check-morph-in' : undefined}>
              <Check className="h-3.5 w-3.5" />
            </span>
          ) : (
            <Plus className="h-3.5 w-3.5" />
          )}
        </button>
      </Tooltip>
    </div>
  );
});

const CompactToplistCard = memo(function CompactToplistCard({
  song,
  rank,
  isAdding,
  inQueue,
  onAdd,
}: {
  song: SearchResult;
  rank: number;
  isAdding: boolean;
  inQueue: boolean;
  onAdd: (song: SearchResult) => void;
}) {
  const prevInQueueRef = useRef(inQueue);
  const [addedSeq, setAddedSeq] = useState(0);

  useEffect(() => {
    const wasInQueue = prevInQueueRef.current;
    prevInQueueRef.current = inQueue;
    if (!wasInQueue && inQueue && !usePureModeStore.getState().enabled) {
      setAddedSeq((s) => s + 1);
    }
  }, [inQueue]);

  return (
    <button
      type="button"
      onClick={() => onAdd(song)}
      disabled={isAdding}
      className="om-press-sm group flex w-[4.25rem] flex-shrink-0 flex-col text-left disabled:opacity-50"
    >
      <div className={`relative aspect-square overflow-hidden rounded-lg bg-netease-card ring-1 ${inQueue ? 'ring-emerald-400/45' : 'ring-white/[0.08]'}`}>
        <SongCover song={song} size="thumb" className="h-full w-full object-cover" />
        <span className={`absolute left-0.5 top-0.5 rounded px-1 text-[9px] font-bold leading-4 ${rankClass(rank)} bg-black/50`}>
          {rank}
        </span>
        {inQueue && !isAdding && (
          <span
            key={addedSeq}
            className={`${addedSeq > 0 ? 'om-check-morph-in ' : ''}absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/90 text-white shadow`}
          >
            <Check className="h-2.5 w-2.5" strokeWidth={3} />
          </span>
        )}
        {isAdding && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/45">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
          </span>
        )}
      </div>
      <p className="mt-1 truncate text-[11px] leading-4 text-white/88">{song.name}</p>
      <p className="mt-0.5 truncate text-[10px] leading-3 text-netease-muted">{song.artist}</p>
    </button>
  );
});

function SourceSwitch({
  source,
  onChange,
  neteaseEnabled,
  hasRoom,
}: {
  source: HotRankSource;
  onChange: (next: HotRankSource) => void;
  neteaseEnabled: boolean;
  hasRoom: boolean;
}) {
  const items: Array<{ id: HotRankSource; label: string }> = [];
  if (neteaseEnabled) items.push({ id: 'netease', label: '网易' });
  items.push({ id: 'platform', label: '平台' });
  if (hasRoom) items.push({ id: 'highlights', label: '本房精选' });

  const groupRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Partial<Record<HotRankSource, HTMLButtonElement | null>>>({});
  const [lens, setLens] = useState<{ left: number; width: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const measure = () => {
      const activeBtn = btnRefs.current[source];
      if (!activeBtn) return;
      const left = activeBtn.offsetLeft;
      const width = activeBtn.offsetWidth;
      setLens((prev) => (prev && prev.left === left && prev.width === width ? prev : { left, width }));
    };
    measure();
    const group = groupRef.current;
    if (!group || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(group);
    return () => ro.disconnect();
  }, [source, neteaseEnabled, hasRoom]);

  useEffect(() => {
    if (!lens || ready) return;
    const rafId = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(rafId);
  }, [lens, ready]);

  return (
    <div
      ref={groupRef}
      className="om-segmented om-segmented--auto flex-shrink-0"
      data-seg-ready={ready ? '1' : undefined}
      style={lens ? {
        ['--seg-x' as string]: `${lens.left}px`,
        ['--seg-w' as string]: `${lens.width}px`,
      } : undefined}
      role="group"
      aria-label="热榜数据源"
    >
      {lens && <span aria-hidden="true" className="om-segmented-lens" />}
      {items.map(({ id, label }) => (
        <button
          key={id}
          ref={(el) => { btnRefs.current[id] = el; }}
          type="button"
          onClick={() => onChange(id)}
          className={`om-segmented-btn whitespace-nowrap rounded-[10px] px-2 py-0.5 text-[11px] font-medium leading-4 ${
            source === id
              ? 'text-white'
              : 'text-white/55 hover:text-white/90'
          }`}
          aria-pressed={source === id}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default memo(function HotSongPanel({
  addingId,
  onAdd,
  compact = false,
  embedded = false,
  compactLimit = COMPACT_LIMIT,
  neteaseEnabled = true,
}: Props) {
  const roomId = useRoomStore((s) => s.room?.id || '');
  const queueKeys = useRoomQueueKeys();
  const [source, setSource] = useState<HotRankSource>(() => {
    const stored = readStoredSource();
    if (!neteaseEnabled && stored === 'netease') return 'platform';
    return stored;
  });
  const cached = source === 'netease' ? peekNeteaseHotToplist(TOPLIST_LIMIT) : null;
  const [views, setViews] = useState<Record<HotRankSource, HotRankView>>(() => ({
    netease: {
      title: cached?.name?.trim() || '网易热榜',
      songs: cached?.songs ?? [],
      loading: !cached,
      error: '',
    },
    platform: {
      title: '平台热榜',
      songs: [],
      loading: false,
      error: '',
    },
    highlights: {
      title: '本房精选',
      songs: [],
      loading: false,
      error: '',
    },
  }));
  const currentView = views[source];
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const handleRowAdd = useCallback((song: SearchResult) => {
    onAddRef.current(song);
  }, []);
  const { startIndex, endIndex, topSpacerPx, bottomSpacerPx } = useVirtualListWindow(scrollBodyRef, {
    count: compact ? 0 : currentView.songs.length,
    itemSize: 52,
    defaultViewportHeight: 680,
    resetKey: source,
  });

  useEffect(() => {
    if (!neteaseEnabled && source === 'netease') setSource('platform');
    if (!roomId && source === 'highlights') setSource(neteaseEnabled ? 'netease' : 'platform');
  }, [neteaseEnabled, roomId, source]);

  const handleSourceChange = useCallback((next: HotRankSource) => {
    setSource(next);
    try {
      localStorage.setItem(SOURCE_STORAGE_KEY, next);
    } catch {
      // private mode
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async (silent = false) => {
      if (source === 'netease') {
        const hit = peekNeteaseHotToplist(TOPLIST_LIMIT);
        if (hit && !silent) {
          setViews((prev) => ({
            ...prev,
            netease: { title: hit.name?.trim() || '网易热榜', songs: hit.songs, error: '', loading: false },
          }));
          return;
        }
        if (!silent) {
          setViews((prev) => ({
            ...prev,
            netease: { ...prev.netease, loading: true, error: '', title: '网易热榜' },
          }));
        }
        try {
          const data = await getNeteaseHotToplist(TOPLIST_LIMIT);
          if (cancelled) return;
          setViews((prev) => ({
            ...prev,
            netease: { title: data.name?.trim() || '网易热榜', songs: data.songs, error: '', loading: false },
          }));
        } catch (err: unknown) {
          if (cancelled) return;
          if (!silent) {
            setViews((prev) => ({
              ...prev,
              netease: { ...prev.netease, error: err instanceof Error ? err.message : '加载失败', loading: false },
            }));
          }
        } finally {
          // 成功/失败分支已更新对应平台状态。
        }
        return;
      }

      if (source === 'highlights') {
        if (!roomId) return;
        if (!silent) {
          setViews((prev) => ({
            ...prev,
            highlights: { ...prev.highlights, loading: true, error: '', title: '本房精选' },
          }));
        }
        try {
          const data = await getRoomHighlights(roomId, HIGHLIGHTS_LIMIT);
          if (cancelled) return;
          setViews((prev) => ({
            ...prev,
            highlights: { title: '本房精选', songs: data, error: '', loading: false },
          }));
        } catch (err: unknown) {
          if (cancelled) return;
          if (!silent) {
            setViews((prev) => ({
              ...prev,
              highlights: { ...prev.highlights, error: err instanceof Error ? err.message : '加载失败', loading: false },
            }));
          }
        }
        return;
      }

      if (!silent) {
        setViews((prev) => ({
          ...prev,
          platform: { ...prev.platform, loading: true, error: '', title: '平台热榜' },
        }));
      }
      try {
        const data = await getPlatformHotSongs(PLATFORM_LIMIT);
        if (cancelled) return;
        // 不展示 count，只复用热榜行布局
        const nextSongs = data.map((song) => ({
            id: song.id,
            source: song.source,
            name: song.name,
            artist: song.artist,
            album: song.album,
            pic: song.pic,
            duration: song.duration,
          }));
        setViews((prev) => ({
          ...prev,
          platform: { title: '平台热榜', songs: nextSongs, error: '', loading: false },
        }));
      } catch (err: unknown) {
        if (cancelled) return;
        if (!silent) {
          setViews((prev) => ({
            ...prev,
            platform: { ...prev.platform, error: err instanceof Error ? err.message : '加载失败', loading: false },
          }));
        }
      } finally {
        // 成功/失败分支已更新对应平台状态。
      }
    };

    void load();

    // 平台热榜与本房精选定时刷新；网易按日缓存，无需轮询
    let timer: number | undefined;
    if (source === 'platform' || source === 'highlights') {
      timer = window.setInterval(() => {
        if (isHostPageHidden()) return;
        void load(true);
      }, 30_000);
    }

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [source, neteaseEnabled, roomId]);

  const renderBody = (viewSource: HotRankSource) => {
    const view = views[viewSource];
    const displaySongs = compact ? view.songs.slice(0, compactLimit) : view.songs;
    const emptyHint = viewSource === 'highlights'
      ? '本房精选自动沉淀中，完播、点赞或收藏的歌会出现在这里'
      : viewSource === 'platform'
        ? '暂无平台热榜，播完点歌会出现在这里'
        : '暂无热榜歌曲';

    if (view.loading && view.songs.length === 0) {
      return compact ? (
        <MusicLoading label="正在加载热榜" compact />
      ) : (
        <MusicLoading label="正在加载热榜" compact />
      );
    }
    if (view.error && view.songs.length === 0) {
      return compact ? (
        <p className="py-3 text-center text-xs text-netease-muted">{view.error}</p>
      ) : (
        <div className="flex flex-col items-center justify-center px-3 py-12 text-netease-muted">
          <Flame className="mb-2 h-6 w-6 opacity-30" />
          <p className="text-center text-xs">{view.error}</p>
        </div>
      );
    }
    if (displaySongs.length === 0) {
      return compact ? (
        <p className="py-3 text-center text-xs text-netease-muted">{emptyHint}</p>
      ) : (
        <div className="flex flex-col items-center justify-center px-3 py-12 text-netease-muted">
          <Flame className="mb-2 h-6 w-6 opacity-30" />
          <p className="text-center text-xs">{emptyHint}</p>
        </div>
      );
    }
    if (compact) {
      return (
        <div className="overflow-x-auto overscroll-x-contain touch-pan-x pb-0.5 [-webkit-overflow-scrolling:touch]">
          <div className="flex w-max gap-2.5">
            {displaySongs.map((song, i) => {
              const key = songKey(song);
              return <CompactToplistCard key={key} song={song} rank={i + 1} isAdding={addingId === key} inQueue={queueKeys.has(key)} onAdd={handleRowAdd} />;
            })}
          </div>
        </div>
      );
    }
    const visibleSongs = startIndex === 0 && endIndex === displaySongs.length
      ? displaySongs
      : displaySongs.slice(startIndex, endIndex);
    return (
      <div
        className="space-y-1"
        style={topSpacerPx > 0 || bottomSpacerPx > 0
          ? { paddingTop: topSpacerPx, paddingBottom: bottomSpacerPx }
          : undefined}
      >
        {visibleSongs.map((song, idx) => {
          const rank = startIndex + idx + 1;
          const key = songKey(song);
          return <ToplistRow key={key} song={song} rank={rank} isAdding={addingId === key} inQueue={queueKeys.has(key)} onAdd={handleRowAdd} showSignals={viewSource === 'highlights'} />;
        })}
      </div>
    );
  };

  const header = (
    <div className="flex flex-shrink-0 items-center gap-1.5 px-3.5 py-2.5">
      {source === 'highlights' ? (
        <Sparkles className="h-3.5 w-3.5 flex-shrink-0 text-white/75" />
      ) : (
        <Flame className="h-3.5 w-3.5 flex-shrink-0 text-orange-400/90" />
      )}
      <h2 className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight text-white/95">{currentView.title}</h2>
      <SourceSwitch source={source} onChange={handleSourceChange} neteaseEnabled={neteaseEnabled} hasRoom={Boolean(roomId)} />
    </div>
  );

  if (compact) {
    return (
      <div className="surface-panel room-main-panel room-main-panel--hot flex-shrink-0 overflow-hidden rounded-2xl">
        {header}
        <div className="room-panel-divider border-t px-2 pb-2 pt-1.5">
          {renderBody(source)}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex min-h-0 flex-col ${
        embedded
          ? 'h-full flex-1'
          : 'surface-panel room-main-panel room-main-panel--hot h-full overflow-hidden rounded-2xl'
      }`}
    >
      <div className="room-panel-divider border-b">{header}</div>

      <div
        ref={scrollBodyRef}
        className="room-modal-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-3 pt-1 [-webkit-mask-image:linear-gradient(180deg,#000_0%,#000_calc(100%-22px),transparent_100%)] [mask-image:linear-gradient(180deg,#000_0%,#000_calc(100%-22px),transparent_100%)]"
      >
        {renderBody(source)}
      </div>
    </div>
  );
});
