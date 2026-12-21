import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  Cloud,
  Heart,
  Library,
  ListPlus,
  Loader2,
  Lock,
  Music2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { RoomMusicAccounts, SearchResult, Song } from '../types';
import { songKey } from '../api/music';
import {
  fetchMyLibraryCloud,
  fetchMyLibraryOverview,
  fetchMyLibraryPlaylistTracks,
  MyLibraryApiError,
  type PersonalLibraryCloudData,
  type PersonalLibraryOverview,
  type PersonalLibraryPlaylist,
  type PersonalPlaylistFilter,
} from '../api/myMusicLibrary';
import { KUGOU_EDITION_META, normalizeKugouEdition, type MusicAccountPlatform } from '../lib/musicAccountQr';
import { resizeCoverUrl } from '../lib/coverUrl';
import { useScrollJelly } from '../hooks/useScrollJelly';
import { useProgressiveRenderCount } from '../hooks/useVirtualListWindow';
import {
  immersiveGlassChip,
  immersiveGlassInput,
  immersiveGlassInset,
  immersiveGlassListFooter,
  immersiveGlassModal,
  immersiveGlassSheetHeader,
} from '../lib/immersiveGlass';
import { stopSongPreview } from '../lib/songPreviewPlayer';
import SongResultRow from './SongResultRow';
import PageSizeSelect from './PageSizeSelect';
import PageNumberPagination from './PageNumberPagination';
import Tooltip from './Tooltip';

const PLATFORMS: readonly MusicAccountPlatform[] = ['netease', 'tencent', 'kugou', 'qishui'];
const TRACK_PAGE_SIZE_OPTIONS = [20, 30, 50] as const;
type TrackPageSize = (typeof TRACK_PAGE_SIZE_OPTIONS)[number];
const NETEASE_CLOUD_PLAYLIST_ID = '__netease_cloud__';

function createNeteaseCloudPlaylist(meta?: { total?: number }): PersonalLibraryPlaylist {
  return {
    id: NETEASE_CLOUD_PLAYLIST_ID,
    source: 'netease',
    title: '我的音乐云盘',
    author: '',
    pic: '',
    trackCount: meta?.total || 0,
    category: 'created',
    isLiked: false,
    isPrivate: true,
  };
}

function formatCloudBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb >= 100 ? Math.round(gb) : gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const PLATFORM_META: Record<MusicAccountPlatform, { label: string; dotClass: string }> = {
  netease: { label: '网易云', dotClass: 'bg-rose-400' },
  tencent: { label: 'QQ 音乐', dotClass: 'bg-emerald-400' },
  kugou: { label: '酷狗音乐', dotClass: 'bg-sky-400' },
  qishui: { label: '汽水音乐', dotClass: 'bg-amber-300' },
};

const CATEGORY_TABS: ReadonlyArray<{ id: PersonalPlaylistFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'liked', label: '我喜欢' },
  { id: 'created', label: '自建歌单' },
  { id: 'collected', label: '收藏歌单' },
];

interface Props {
  open: boolean;
  immersive?: boolean;
  roomId?: string;
  isOwner?: boolean;
  accounts: RoomMusicAccounts;
  enabledPlatforms?: MusicAccountPlatform[];
  initialPlatform?: MusicAccountPlatform | null;
  addingId: string | null;
  addingPage?: boolean;
  queueKeys: Set<string>;
  cancelableQueueKeys: Set<string>;
  currentSongKey: string | null;
  playedKeys: Set<string>;
  favoriteKeys: Set<string>;
  onClose: () => void;
  onOpenBindSettings?: () => void;
  onAccountsInvalidated?: () => void;
  onAdd: (song: SearchResult) => Promise<boolean> | void;
  onRemove?: (song: SearchResult) => void;
  onAddNext?: (song: SearchResult) => void;
  onBulkAddSongs?: (songs: SearchResult[]) => Promise<void> | void;
  onShare?: (song: SearchResult) => void;
  onArtistClick?: (artist: string) => void;
  onToggleFavorite?: (song: Song) => Promise<{ success: boolean; error?: string }>;
}

function formatCompactCount(value: number): string {
  if (value >= 100_000) return `${(value / 10_000).toFixed(1)}万`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`;
  return value.toLocaleString('zh-CN');
}

function buildStatsChips(overview: PersonalLibraryOverview | null): string[] {
  const stats = overview?.profile?.stats;
  if (!stats) return [];
  const chips: string[] = [];
  if (typeof stats.level === 'number' && stats.level > 0) chips.push(`Lv.${stats.level}`);
  if (typeof stats.listenSongs === 'number' && stats.listenSongs > 0) chips.push(`听歌 ${formatCompactCount(stats.listenSongs)}`);
  if (typeof stats.createdPlaylistCount === 'number' && stats.createdPlaylistCount > 0) chips.push(`自建 ${stats.createdPlaylistCount}`);
  if (typeof stats.collectedPlaylistCount === 'number' && stats.collectedPlaylistCount > 0) chips.push(`收藏 ${stats.collectedPlaylistCount}`);
  if (chips.length < 3 && typeof stats.fans === 'number' && stats.fans > 0) chips.push(`粉丝 ${formatCompactCount(stats.fans)}`);
  return chips.slice(0, 4);
}

function PlaylistThumb({
  pic,
  isLiked,
  sizeClass = 'h-12 w-12 rounded-xl',
}: {
  pic: string;
  isLiked?: boolean;
  sizeClass?: string;
}) {
  const safePic = pic ? resizeCoverUrl(pic, 'medium') : '';
  const [failedPic, setFailedPic] = useState('');
  const showImg = Boolean(safePic) && failedPic !== safePic;
  return (
    <div className={`relative flex-shrink-0 overflow-hidden bg-white/[0.06] ${sizeClass}`}>
      {showImg ? (
        <img
          src={safePic}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          onError={() => setFailedPic(safePic)}
        />
      ) : (
        <div
          className={`flex h-full w-full items-center justify-center ${
            isLiked
              ? 'bg-gradient-to-br from-rose-500/45 via-pink-500/30 to-amber-400/20 text-rose-200'
              : 'bg-gradient-to-br from-white/10 to-white/[0.03] text-white/40'
          }`}
        >
          {isLiked ? <Heart className="h-5 w-5 fill-current" /> : <Music2 className="h-5 w-5" />}
        </div>
      )}
    </div>
  );
}

export default function AccountMusicLibraryDrawer({
  open,
  immersive = false,
  roomId,
  accounts,
  enabledPlatforms,
  initialPlatform = null,
  addingId,
  addingPage = false,
  queueKeys,
  cancelableQueueKeys,
  currentSongKey,
  playedKeys,
  favoriteKeys,
  onClose,
  onOpenBindSettings,
  onAccountsInvalidated,
  onAdd,
  onRemove,
  onAddNext,
  onBulkAddSongs,
  onShare,
  onArtistClick,
  onToggleFavorite,
}: Props) {
  const availablePlatforms = useMemo(
    () => PLATFORMS.filter((platform) => !enabledPlatforms || enabledPlatforms.includes(platform)),
    [enabledPlatforms],
  );
  const boundPlatforms = useMemo(
    () => availablePlatforms.filter((platform) => Boolean(accounts[platform] && accounts[platform]?.isValid !== false)),
    [accounts, availablePlatforms],
  );

  const [activePlatform, setActivePlatform] = useState<MusicAccountPlatform>(() => {
    if (initialPlatform && boundPlatforms.includes(initialPlatform)) return initialPlatform;
    return boundPlatforms[0] || availablePlatforms[0] || 'netease';
  });
  const [failedAvatarUrl, setFailedAvatarUrl] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<PersonalPlaylistFilter>('all');
  const [playlistKeyword, setPlaylistKeyword] = useState('');

  const [overview, setOverview] = useState<PersonalLibraryOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState('');
  const [overviewErrorCode, setOverviewErrorCode] = useState('');

  const [selectedPlaylist, setSelectedPlaylist] = useState<PersonalLibraryPlaylist | null>(null);
  const [cloudMeta, setCloudMeta] = useState<Pick<PersonalLibraryCloudData, 'total' | 'size' | 'maxSize' | 'nextOffset' | 'hasMore'> | null>(null);
  const [cloudLoadingMore, setCloudLoadingMore] = useState(false);
  const [cloudLoadMoreError, setCloudLoadMoreError] = useState('');
  const [tracks, setTracks] = useState<SearchResult[]>([]);
  const [tracksLoading, setTracksLoading] = useState(false);
  const [tracksError, setTracksError] = useState('');
  const [tracksErrorCode, setTracksErrorCode] = useState('');
  const [trackKeyword, setTrackKeyword] = useState('');
  const deferredTrackKeyword = useDeferredValue(trackKeyword);
  const [trackPage, setTrackPage] = useState(1);
  const [trackPageSize, setTrackPageSize] = useState<TrackPageSize>(30);

  const overviewCacheRef = useRef(new Map<string, PersonalLibraryOverview>());
  const tracksCacheRef = useRef(new Map<string, SearchResult[]>());
  const cloudCacheRef = useRef<PersonalLibraryCloudData | null>(null);
  const overviewAbortRef = useRef<AbortController | null>(null);
  const tracksAbortRef = useRef<AbortController | null>(null);
  const cloudLoadMoreAbortRef = useRef<AbortController | null>(null);
  const overviewScrollRef = useRef<HTMLDivElement | null>(null);
  const tracksScrollRef = useRef<HTMLDivElement | null>(null);
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const onAccountsInvalidatedRef = useRef(onAccountsInvalidated);
  onAccountsInvalidatedRef.current = onAccountsInvalidated;
  const wasOpenRef = useRef(false);
  const lastOverviewLoadKeyRef = useRef('');

  const accountSignature = useMemo(
    () => PLATFORMS.map((p) => `${p}:${accounts[p]?.cookieId || ''}:${accounts[p]?.updatedAt || 0}:${accounts[p]?.isValid !== false}`).join('|'),
    [accounts],
  );

  const activePlatformAccountKey = useMemo(() => {
    const acct = accounts[activePlatform];
    return `${activePlatform}:${acct?.cookieId || ''}:${acct?.updatedAt || 0}:${acct?.isValid !== false}`;
  }, [accounts, activePlatform]);

  useEffect(() => {
    overviewCacheRef.current.clear();
    tracksCacheRef.current.clear();
    cloudCacheRef.current = null;
    cloudLoadMoreAbortRef.current?.abort();
    setCloudMeta(null);
    setCloudLoadingMore(false);
    setCloudLoadMoreError('');
  }, [accountSignature]);

  // 仅在抽屉打开瞬间应用 initialPlatform；后续用户手动切换平台不被强制弹回
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (justOpened && initialPlatform && boundPlatforms.includes(initialPlatform)) {
      setActivePlatform(initialPlatform);
      return;
    }
    if (!boundPlatforms.includes(activePlatform)) {
      // 当前平台因凭证失效正在展示错误引导时，避免立刻跳走让用户看不清原因
      if (overviewErrorCode === 'MUSIC_ACCOUNT_INVALID' || tracksErrorCode === 'MUSIC_ACCOUNT_INVALID') {
        return;
      }
      if (boundPlatforms.length > 0) {
        setActivePlatform(boundPlatforms[0]);
      } else if (availablePlatforms.length > 0) {
        setActivePlatform(availablePlatforms[0]);
      }
    }
  }, [open, initialPlatform, boundPlatforms, availablePlatforms, activePlatform, overviewErrorCode, tracksErrorCode]);

  // 关闭抽屉时中断在途请求并收尾试听
  useEffect(() => {
    if (open) return;
    overviewAbortRef.current?.abort();
    tracksAbortRef.current?.abort();
    cloudLoadMoreAbortRef.current?.abort();
    lastOverviewLoadKeyRef.current = '';
    setSelectedPlaylist(null);
    setCloudLoadingMore(false);
    setCloudLoadMoreError('');
    setTracks([]);
    setTrackKeyword('');
    setPlaylistKeyword('');
    setTrackPage(1);
    stopSongPreview({ resumeRoom: true, owner: 'library' });
  }, [open]);

  // 组件因外层条件渲染直接卸载时，同样中止在途请求并释放试听独占权
  useEffect(() => {
    return () => {
      overviewAbortRef.current?.abort();
      tracksAbortRef.current?.abort();
      cloudLoadMoreAbortRef.current?.abort();
      stopSongPreview({ resumeRoom: true, owner: 'library' });
    };
  }, []);

  // 离开曲目详情时自动收尾试听
  useEffect(() => {
    if (selectedPlaylist) return;
    stopSongPreview({ resumeRoom: true, owner: 'library' });
  }, [selectedPlaylist]);

  // Escape：详情态先返回歌单列表，列表态直接关闭抽屉
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (selectedPlaylist) {
        tracksAbortRef.current?.abort();
        cloudLoadMoreAbortRef.current?.abort();
        setSelectedPlaylist(null);
        setCloudLoadingMore(false);
        setCloudLoadMoreError('');
        setTracksError('');
        setTracksErrorCode('');
        setTrackKeyword('');
        setTrackPage(1);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedPlaylist, onClose]);

  const loadOverview = useCallback(async (platform: MusicAccountPlatform, force = false) => {
    // 无论命中缓存、失效早退还是发起新请求，先中断上一平台的在途请求，杜绝过期响应覆盖
    overviewAbortRef.current?.abort();
    const acct = accountsRef.current[platform];
    if (!acct || acct.isValid === false) {
      setOverview(null);
      setOverviewError('');
      setOverviewErrorCode('');
      setOverviewLoading(false);
      return;
    }
    if (!force) {
      const cached = overviewCacheRef.current.get(platform);
      if (cached) {
        setOverview(cached);
        setOverviewError('');
        setOverviewErrorCode('');
        setOverviewLoading(false);
        return;
      }
    }
    const controller = new AbortController();
    overviewAbortRef.current = controller;
    setOverviewLoading(true);
    setOverviewError('');
    setOverviewErrorCode('');
    try {
      const data = await fetchMyLibraryOverview(platform, roomId, 'all', controller.signal);
      if (controller.signal.aborted) return;
      overviewCacheRef.current.set(platform, data);
      setOverview(data);
    } catch (cause) {
      if (controller.signal.aborted) return;
      const err = cause instanceof MyLibraryApiError ? cause : null;
      setOverview(null);
      setOverviewError(cause instanceof Error ? cause.message : '个人歌单加载失败');
      setOverviewErrorCode(err?.code || '');
      if (err?.code === 'MUSIC_ACCOUNT_INVALID') {
        onAccountsInvalidatedRef.current?.();
      }
    } finally {
      if (!controller.signal.aborted) {
        setOverviewLoading(false);
      }
    }
  }, [roomId]);

  const activePlatformIsBound = boundPlatforms.includes(activePlatform);
  useEffect(() => {
    if (!open || !activePlatformIsBound) return;
    const loadKey = `${roomId}:${activePlatformAccountKey}`;
    if (lastOverviewLoadKeyRef.current === loadKey) return;
    lastOverviewLoadKeyRef.current = loadKey;
    tracksAbortRef.current?.abort();
    setSelectedPlaylist(null);
    setCategoryFilter('all');
    setPlaylistKeyword('');
    void loadOverview(activePlatform, false);
  }, [open, roomId, activePlatform, activePlatformIsBound, activePlatformAccountKey, loadOverview]);

  const openPlaylist = useCallback(async (playlist: PersonalLibraryPlaylist, force = false) => {
    tracksAbortRef.current?.abort();
    cloudLoadMoreAbortRef.current?.abort();
    setSelectedPlaylist(playlist);
    setCloudLoadingMore(false);
    setCloudLoadMoreError('');
    setTrackKeyword('');
    setTrackPage(1);
    setTracksError('');
    setTracksErrorCode('');
    const isNeteaseCloud = playlist.source === 'netease' && playlist.id === NETEASE_CLOUD_PLAYLIST_ID;
    const cacheKey = `${playlist.source}:${playlist.id}`;
    if (!force) {
      if (isNeteaseCloud && cloudCacheRef.current) {
        const cachedCloud = cloudCacheRef.current;
        setCloudMeta({
          total: cachedCloud.total,
          size: cachedCloud.size,
          maxSize: cachedCloud.maxSize,
          nextOffset: cachedCloud.nextOffset,
          hasMore: cachedCloud.hasMore,
        });
        setTracks(cachedCloud.songs);
        setTracksLoading(false);
        return;
      }
      const cached = tracksCacheRef.current.get(cacheKey);
      if (cached) {
        setTracks(cached);
        setTracksLoading(false);
        return;
      }
    }
    const controller = new AbortController();
    tracksAbortRef.current = controller;
    setTracks([]);
    setTracksLoading(true);
    try {
      if (isNeteaseCloud) {
        const result = await fetchMyLibraryCloud(roomId, controller.signal);
        if (controller.signal.aborted) return;
        cloudCacheRef.current = result;
        setCloudMeta({
          total: result.total,
          size: result.size,
          maxSize: result.maxSize,
          nextOffset: result.nextOffset,
          hasMore: result.hasMore,
        });
        setSelectedPlaylist(createNeteaseCloudPlaylist({ total: result.total }));
        setTracks(result.songs);
      } else {
        const result = await fetchMyLibraryPlaylistTracks(playlist.source, playlist.id, roomId, controller.signal);
        if (controller.signal.aborted) return;
        tracksCacheRef.current.set(cacheKey, result.songs);
        setTracks(result.songs);
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      const err = cause instanceof MyLibraryApiError ? cause : null;
      setTracks([]);
      setTracksError(cause instanceof Error ? cause.message : (isNeteaseCloud ? '网易云云盘加载失败' : '歌单曲目加载失败'));
      setTracksErrorCode(err?.code || '');
      if (err?.code === 'MUSIC_ACCOUNT_INVALID') {
        onAccountsInvalidatedRef.current?.();
      }
    } finally {
      if (!controller.signal.aborted) {
        setTracksLoading(false);
      }
    }
  }, [roomId]);

  const handleLoadMoreCloud = useCallback(async () => {
    if (cloudLoadingMore || tracksLoading || !cloudMeta?.hasMore) return;
    cloudLoadMoreAbortRef.current?.abort();
    const controller = new AbortController();
    cloudLoadMoreAbortRef.current = controller;
    setCloudLoadingMore(true);
    setCloudLoadMoreError('');
    try {
      const nextOffset = cloudMeta.nextOffset && cloudMeta.nextOffset > 0
        ? cloudMeta.nextOffset
        : tracks.length;
      const result = await fetchMyLibraryCloud(roomId, controller.signal, { offset: nextOffset });
      if (controller.signal.aborted) return;
      const merged = [...tracks];
      const seenIds = new Set(merged.map((item) => item.id));
      let addedCount = 0;
      for (const song of result.songs) {
        if (!seenIds.has(song.id)) {
          seenIds.add(song.id);
          merged.push(song);
          addedCount += 1;
        }
      }
      const resolvedNextOffset = result.nextOffset && result.nextOffset > nextOffset
        ? result.nextOffset
        : (nextOffset + result.songs.length);
      const resolvedTotal = Math.max(result.total, merged.length);
      const resolvedHasMore = result.songs.length > 0 && Boolean(result.hasMore) && (addedCount > 0 || resolvedNextOffset < resolvedTotal);
      const nextCloud: PersonalLibraryCloudData = {
        platform: 'netease',
        songs: merged,
        total: resolvedTotal,
        size: result.size || cloudMeta.size,
        maxSize: result.maxSize || cloudMeta.maxSize,
        offset: 0,
        nextOffset: resolvedNextOffset,
        hasMore: resolvedHasMore,
      };
      cloudCacheRef.current = nextCloud;
      setCloudMeta({
        total: nextCloud.total,
        size: nextCloud.size,
        maxSize: nextCloud.maxSize,
        nextOffset: nextCloud.nextOffset,
        hasMore: nextCloud.hasMore,
      });
      setSelectedPlaylist(createNeteaseCloudPlaylist({ total: nextCloud.total }));
      setTracks(merged);
    } catch (cause) {
      if (controller.signal.aborted) return;
      const err = cause instanceof MyLibraryApiError ? cause : null;
      setCloudLoadMoreError(cause instanceof Error ? cause.message : '加载更多云盘歌曲失败');
      if (err?.code === 'MUSIC_ACCOUNT_INVALID') {
        onAccountsInvalidatedRef.current?.();
      }
    } finally {
      if (!controller.signal.aborted) {
        setCloudLoadingMore(false);
      }
    }
  }, [cloudLoadingMore, cloudMeta, roomId, tracks, tracksLoading]);

  const handleBackToPlaylists = useCallback(() => {
    tracksAbortRef.current?.abort();
    cloudLoadMoreAbortRef.current?.abort();
    setSelectedPlaylist(null);
    setCloudLoadingMore(false);
    setCloudLoadMoreError('');
    setTracksError('');
    setTracksErrorCode('');
    setTrackKeyword('');
    setTrackPage(1);
  }, []);

  const handleRefresh = useCallback(() => {
    if (selectedPlaylist) {
      void openPlaylist(selectedPlaylist, true);
    } else if (boundPlatforms.includes(activePlatform)) {
      void loadOverview(activePlatform, true);
    }
  }, [activePlatform, boundPlatforms, loadOverview, openPlaylist, selectedPlaylist]);

  const matchedOverview = overview?.platform === activePlatform ? overview : null;
  const playlists = matchedOverview?.playlists || [];
  const likedPlaylist = useMemo(
    () => playlists.find((item) => item.isLiked || item.category === 'liked') || null,
    [playlists],
  );

  const categoryCounts = useMemo(() => {
    let liked = 0;
    let created = 0;
    let collected = 0;
    for (const item of playlists) {
      if (item.isLiked || item.category === 'liked') {
        liked += 1;
        created += 1;
      } else if (item.category === 'collected') {
        collected += 1;
      } else {
        created += 1;
      }
    }
    return { all: playlists.length, liked, created, collected };
  }, [playlists]);

  const filteredPlaylists = useMemo(() => {
    const q = playlistKeyword.trim().toLowerCase();
    return playlists.filter((item) => {
      if (categoryFilter === 'liked' && !(item.isLiked || item.category === 'liked')) return false;
      if (categoryFilter === 'created' && item.category === 'collected') return false;
      if (categoryFilter === 'collected' && item.category !== 'collected') return false;
      if (!q) return true;
      return item.title.toLowerCase().includes(q) || item.author.toLowerCase().includes(q);
    });
  }, [playlists, categoryFilter, playlistKeyword]);

  const featuredLikedInView = useMemo(() => {
    if (!likedPlaylist) return null;
    if (categoryFilter !== 'all' && categoryFilter !== 'liked') return null;
    if (playlistKeyword.trim()) return null;
    return likedPlaylist;
  }, [categoryFilter, likedPlaylist, playlistKeyword]);

  const regularPlaylists = useMemo(() => {
    if (!featuredLikedInView) return filteredPlaylists;
    return filteredPlaylists.filter((item) => item.id !== featuredLikedInView.id);
  }, [featuredLikedInView, filteredPlaylists]);

  const filteredTracks = useMemo(() => {
    const q = deferredTrackKeyword.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter((song) => (
      String(song.name || '').toLowerCase().includes(q)
      || String(song.artist || '').toLowerCase().includes(q)
      || String(song.album || '').toLowerCase().includes(q)
    ));
  }, [tracks, deferredTrackKeyword]);

  const trackTotalPages = Math.max(1, Math.ceil(filteredTracks.length / trackPageSize));
  const safeTrackPage = Math.min(trackPage, trackTotalPages);
  const pagedTracks = useMemo(() => {
    const start = (safeTrackPage - 1) * trackPageSize;
    return filteredTracks.slice(start, start + trackPageSize);
  }, [filteredTracks, safeTrackPage, trackPageSize]);

  useEffect(() => {
    if (trackPage > trackTotalPages) {
      setTrackPage(trackTotalPages);
    }
  }, [trackPage, trackTotalPages]);

  const statsChips = useMemo(() => buildStatsChips(matchedOverview), [matchedOverview]);

  const handleArtistSearch = useCallback((artist: string) => {
    if (!onArtistClick) return;
    onClose();
    onArtistClick(artist);
  }, [onArtistClick, onClose]);

  const tracksResetKey = `${selectedPlaylist?.id || ''}:${safeTrackPage}:${trackPageSize}:${deferredTrackKeyword}`;
  const progressiveTrackCount = useProgressiveRenderCount(
    open && selectedPlaylist ? pagedTracks.length : 0,
    tracksResetKey,
    20,
    28,
  );
  const visiblePagedTracks = useMemo(
    () => (progressiveTrackCount >= pagedTracks.length ? pagedTracks : pagedTracks.slice(0, progressiveTrackCount)),
    [pagedTracks, progressiveTrackCount],
  );

  useScrollJelly(overviewScrollRef, {
    enabled: open && !selectedPlaylist,
    resetKey: `${activePlatform}:${categoryFilter}`,
    itemSelector: ':scope > .grid > button, :scope > button',
  });

  useScrollJelly(tracksScrollRef, {
    enabled: open && Boolean(selectedPlaylist),
    resetKey: tracksResetKey,
  });

  if (!open) return null;

  const activeAccount = accounts[activePlatform];
  const activeProfile = matchedOverview?.profile;
  const rawAvatarUrl = activeProfile?.avatarUrl || activeAccount?.avatarUrl || '';
  const resolvedAvatarUrl = rawAvatarUrl ? resizeCoverUrl(rawAvatarUrl, 'thumb') : '';
  const activeKugouEdition = activePlatform === 'kugou' && (activeProfile?.kugouPlatform || activeAccount?.kugouPlatform)
    ? normalizeKugouEdition(activeProfile?.kugouPlatform || activeAccount?.kugouPlatform)
    : undefined;
  const isSelectedCloud = Boolean(
    selectedPlaylist
    && selectedPlaylist.source === 'netease'
    && selectedPlaylist.id === NETEASE_CLOUD_PLAYLIST_ID,
  );
  const showNeteaseCloudEntry = activePlatform === 'netease'
    && !playlistKeyword.trim()
    && (categoryFilter === 'all' || categoryFilter === 'created');
  const isBusy = selectedPlaylist ? tracksLoading : overviewLoading;
  const activeError = selectedPlaylist ? tracksError : overviewError;
  const activeErrorCode = selectedPlaylist ? tracksErrorCode : overviewErrorCode;
  const inputSurfaceClass = immersive
    ? immersiveGlassInput
    : 'border border-white/10 bg-white/[0.04] focus:border-white/25';

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center px-3 pt-[calc(var(--om-safe-top,env(safe-area-inset-top,0px))+0.75rem)] pb-[calc(var(--om-safe-bottom,env(safe-area-inset-bottom,0px))+1rem)] sm:p-4">
      <button
        type="button"
        className="absolute inset-0 room-feature-scrim"
        onClick={onClose}
        aria-label="关闭个人歌单"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="个人歌单与我喜欢"
        className={`room-modal-panel om-scroll-dialog room-feature-dialog relative z-10 flex min-h-0 h-[min(86vh,760px)] max-h-[calc(100dvh-var(--om-safe-top,env(safe-area-inset-top,0px))-var(--om-safe-bottom,env(safe-area-inset-bottom,0px))-1.75rem)] sm:max-h-[min(86vh,760px)] w-full max-w-3xl flex-col overflow-hidden shadow-2xl animate-fade-in ${
          immersive ? immersiveGlassModal : 'rounded-2xl border border-white/10'
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        {/* 顶栏 */}
        <div
          className={`flex flex-shrink-0 items-center justify-between gap-2 px-4 py-3 ${
            immersive ? immersiveGlassSheetHeader : 'border-b border-netease-border/40'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {selectedPlaylist ? (
              <button
                type="button"
                onClick={handleBackToPlaylists}
                className="inline-flex flex-shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-white/75 transition-colors hover:bg-white/10 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>返回</span>
              </button>
            ) : (
              <Library className="h-4 w-4 flex-shrink-0 text-rose-300" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-sm font-semibold text-white">
                  {selectedPlaylist ? selectedPlaylist.title : '个人歌单'}
                </h2>
                {selectedPlaylist?.isLiked && (
                  <span className="flex-shrink-0 rounded-full bg-rose-400/20 px-1.5 py-0.5 text-[10px] text-rose-200">
                    我喜欢
                  </span>
                )}
                {isSelectedCloud && (
                  <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[10px] text-sky-200">
                    <Cloud className="h-2.5 w-2.5" />
                    云盘
                  </span>
                )}
                {selectedPlaylist?.isPrivate && !isSelectedCloud && (
                  <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70">
                    <Lock className="h-2.5 w-2.5" />
                    私密
                  </span>
                )}
              </div>
              {selectedPlaylist && (
                <p className="mt-0.5 truncate text-[11px] text-netease-muted">
                  {PLATFORM_META[selectedPlaylist.source].label}
                  {isSelectedCloud && cloudMeta && cloudMeta.total > tracks.length
                    ? ` · 已加载 ${tracks.length} / ${cloudMeta.total} 首`
                    : tracks.length > 0
                      ? ` · ${tracks.length} 首`
                      : selectedPlaylist.trackCount > 0
                        ? ` · ${selectedPlaylist.trackCount} 首`
                        : ''}
                  {isSelectedCloud && cloudMeta && cloudMeta.maxSize > 0
                    ? ` · 已用 ${formatCloudBytes(cloudMeta.size)} / ${formatCloudBytes(cloudMeta.maxSize)}`
                    : selectedPlaylist.author ? ` · ${selectedPlaylist.author}` : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center gap-1.5">
            {selectedPlaylist && onBulkAddSongs && pagedTracks.length > 0 && !tracksLoading && (
              <button
                type="button"
                disabled={addingPage}
                onClick={() => void onBulkAddSongs(pagedTracks)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-netease-red transition-colors hover:bg-netease-red/12 disabled:opacity-45 sm:px-2.5"
              >
                {addingPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ListPlus className="h-3.5 w-3.5" />}
                <span className="sm:hidden">点本页</span>
                <span className="hidden sm:inline">一键点歌本页</span>
              </button>
            )}
            {boundPlatforms.length > 0 && (
              <Tooltip content="刷新">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleRefresh}
                  className="rounded-full p-1.5 text-netease-muted transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
                  aria-label="刷新"
                >
                  <RefreshCw className={`h-4 w-4 ${isBusy ? 'animate-spin' : ''}`} />
                </button>
              </Tooltip>
            )}
            <Tooltip content="关闭">
              <button
                type="button"
                onClick={onClose}
                className="om-modal-close rounded-full p-1.5 text-netease-muted hover:bg-white/10 hover:text-white"
                aria-label="关闭"
              >
                <X className="h-5 w-5" />
              </button>
            </Tooltip>
          </div>
        </div>

        {/* 未绑定任何平台账号时的引导态 */}
        {boundPlatforms.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05] text-rose-300">
              <Library className="h-7 w-7" />
            </div>
            <h3 className="mt-4 text-base font-medium text-white">还没有绑定音乐平台账号</h3>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-netease-muted">
              扫码绑定网易云、QQ 音乐、酷狗或汽水账号后，可直接在这里浏览你的「我喜欢」、自建与收藏歌单并一键点歌。
            </p>
            {onOpenBindSettings ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBindSettings();
                }}
                className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-netease-red px-5 py-2 text-xs font-medium text-white transition-colors hover:bg-netease-red/90"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>去绑定音源账号</span>
              </button>
            ) : (
              <p className="mt-4 text-[11px] text-white/45">
                可在房间设置「账号」分页中绑定音乐平台账号
              </p>
            )}
          </div>
        ) : !selectedPlaylist ? (
          /* ===================== 歌单总览视图 ===================== */
          <>
            {/* 平台切换条 + 绑定更多入口 */}
            <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
              <div role="tablist" aria-label="已绑定平台" className="scrollbar-hide flex min-w-0 items-center gap-1.5 overflow-x-auto">
                {boundPlatforms.map((platform) => {
                  const selected = platform === activePlatform;
                  const acct = accounts[platform];
                  const normalizedEdition = platform === 'kugou' ? normalizeKugouEdition(acct?.kugouPlatform) : undefined;
                  const editionTag = normalizedEdition ? KUGOU_EDITION_META[normalizedEdition].shortLabel : '';
                  return (
                    <button
                      key={platform}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActivePlatform(platform)}
                      className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'bg-white/14 text-white shadow-sm ring-1 ring-white/15'
                          : immersive
                            ? `${immersiveGlassChip} text-white/65 hover:text-white`
                            : 'bg-white/[0.04] text-white/60 hover:bg-white/[0.08] hover:text-white/90'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${PLATFORM_META[platform].dotClass}`} aria-hidden="true" />
                      <span>{PLATFORM_META[platform].label}</span>
                      {editionTag && <span className="text-[10px] text-white/55">{editionTag}</span>}
                    </button>
                  );
                })}
              </div>
              {onOpenBindSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBindSettings();
                  }}
                  className="inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-white/75 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Plus className="h-3 w-3" />
                  <span>管理账号</span>
                </button>
              )}
            </div>

            <div ref={overviewScrollRef} className="room-modal-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5 space-y-3.5">
              {/* 账号资料胶囊条 */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-3.5 py-3 ${
                  immersive ? immersiveGlassInset : 'border border-white/10 bg-white/[0.03]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  {resolvedAvatarUrl && failedAvatarUrl !== resolvedAvatarUrl ? (
                    <img
                      src={resolvedAvatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setFailedAvatarUrl(resolvedAvatarUrl)}
                      className="h-10 w-10 flex-shrink-0 rounded-full object-cover ring-1 ring-white/15"
                    />
                  ) : (
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-medium text-white/70">
                      {PLATFORM_META[activePlatform].label.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-white">
                        {activeProfile?.nickname || activeAccount?.nickname || '已登录账号'}
                      </span>
                      {activeKugouEdition && (
                        <span className="rounded-full bg-sky-400/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                          {KUGOU_EDITION_META[activeKugouEdition].shortLabel}
                        </span>
                      )}
                      {(activeProfile?.hasSvip || activeAccount?.hasSvip) ? (
                        <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                          SVIP
                        </span>
                      ) : (activeProfile?.hasVip || activeAccount?.hasVip) ? (
                        <span className="rounded-full bg-emerald-400/18 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200">
                          VIP
                        </span>
                      ) : null}
                    </div>
                    {activeProfile?.signature ? (
                      <p className="mt-0.5 truncate text-[11px] text-white/48">{activeProfile.signature}</p>
                    ) : (
                      <p className="mt-0.5 text-[11px] text-white/45">
                        点击任意歌单或「我喜欢」即可直接选歌点播
                      </p>
                    )}
                  </div>
                </div>
                {statsChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {statsChips.map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] tabular-nums text-white/68"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 分类切换 + 歌单名筛选 */}
              {!overviewError && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {CATEGORY_TABS.map((tab) => {
                      const active = categoryFilter === tab.id;
                      const count = categoryCounts[tab.id];
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCategoryFilter(tab.id)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs transition-colors ${
                            active
                              ? 'bg-white/14 font-medium text-white'
                              : 'text-white/55 hover:bg-white/[0.06] hover:text-white/85'
                          }`}
                        >
                          {tab.id === 'liked' && <Heart className="h-3 w-3 text-rose-300" />}
                          <span>{tab.label}</span>
                          {!overviewLoading && count > 0 && (
                            <span className="text-[10px] tabular-nums text-white/45">{count}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {playlists.length > 6 && (
                    <div className="relative w-full sm:w-48">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
                      <input
                        type="text"
                        value={playlistKeyword}
                        onChange={(event) => setPlaylistKeyword(event.target.value)}
                        placeholder="筛选歌单…"
                        aria-label="筛选歌单"
                        className={`w-full rounded-full py-1 pl-8 pr-7 text-xs text-white outline-none placeholder:text-white/35 ${inputSurfaceClass}`}
                      />
                      {playlistKeyword && (
                        <button
                          type="button"
                          onClick={() => setPlaylistKeyword('')}
                          aria-label="清空筛选"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 加载态 */}
              {overviewLoading && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {Array.from({ length: 6 }, (_, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] p-2.5"
                    >
                      <div className="h-12 w-12 flex-shrink-0 rounded-xl skeleton-shimmer" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="h-3.5 w-2/3 rounded skeleton-shimmer" />
                        <div className="h-2.5 w-1/3 rounded skeleton-shimmer" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 异常态（含登录态失效与 Meting 版本不支持） */}
              {!overviewLoading && activeError && (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-400/[0.06] px-5 py-8 text-center">
                  <AlertCircle className="h-7 w-7 text-amber-300" />
                  <p className="mt-2.5 text-sm font-medium text-amber-100">{activeError}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {activeErrorCode === 'MUSIC_ACCOUNT_INVALID' ? (
                      onOpenBindSettings ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenBindSettings();
                          }}
                          className="rounded-full bg-netease-red px-4 py-1.5 text-xs font-medium text-white hover:bg-netease-red/90"
                        >
                          重新扫码绑定
                        </button>
                      ) : (
                        <span className="text-xs text-white/55">请前往房间设置重新绑定该平台后刷新</span>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => void loadOverview(activePlatform, true)}
                        className="rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/15"
                      >
                        重试
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 歌单列表内容 */}
              {!overviewLoading && !activeError && (
                <>
                  {/* 「我喜欢」与网易云「音乐云盘」置顶入口 */}
                  {(featuredLikedInView || showNeteaseCloudEntry) && (
                    <div className={featuredLikedInView && showNeteaseCloudEntry ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2' : 'space-y-2.5'}>
                      {featuredLikedInView && (
                        <button
                          type="button"
                          onClick={() => void openPlaylist(featuredLikedInView)}
                          className="group relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-2xl border border-rose-300/25 bg-gradient-to-r from-rose-500/[0.16] via-pink-500/[0.08] to-white/[0.03] p-3 text-left transition-all hover:border-rose-300/45 hover:from-rose-500/[0.22]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <PlaylistThumb pic={featuredLikedInView.pic} isLiked sizeClass="h-14 w-14 rounded-xl" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <Heart className="h-3.5 w-3.5 flex-shrink-0 fill-rose-400 text-rose-400" />
                                <span className="truncate text-sm font-semibold text-white">
                                  {featuredLikedInView.title}
                                </span>
                                {featuredLikedInView.isPrivate && (
                                  <Lock className="h-3 w-3 flex-shrink-0 text-white/45" />
                                )}
                              </div>
                              <p className="mt-1 text-xs text-rose-100/72">
                                {featuredLikedInView.trackCount > 0
                                  ? `共 ${featuredLikedInView.trackCount} 首 · 点击进入直接点歌`
                                  : '点击进入浏览喜欢的音乐并点歌'}
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-rose-400/20 text-rose-100 transition-transform group-hover:scale-105 group-hover:bg-rose-400/35">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                          </span>
                        </button>
                      )}
                      {showNeteaseCloudEntry && (
                        <button
                          type="button"
                          onClick={() => void openPlaylist(createNeteaseCloudPlaylist({ total: cloudMeta?.total }))}
                          className="group relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-2xl border border-sky-300/25 bg-gradient-to-r from-sky-500/[0.15] via-cyan-500/[0.07] to-white/[0.03] p-3 text-left transition-all hover:border-sky-300/45 hover:from-sky-500/[0.22]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400/35 via-cyan-500/20 to-indigo-400/15 text-sky-200">
                              <Cloud className="h-6 w-6" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-semibold text-white">
                                  我的音乐云盘
                                </span>
                                <span className="flex-shrink-0 rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[10px] text-sky-200">
                                  云盘
                                </span>
                              </div>
                              <p className="mt-1 truncate text-xs text-sky-100/72">
                                {cloudMeta
                                  ? `共 ${cloudMeta.total} 首 · 点歌全房共享播放`
                                  : '点播网易云个人云盘曲目，全房共享听'}
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-sky-400/20 text-sky-100 transition-transform group-hover:scale-105 group-hover:bg-sky-400/35">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 自建 / 收藏歌单网格 */}
                  {regularPlaylists.length > 0 ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {regularPlaylists.map((playlist) => (
                        <button
                          key={playlist.id}
                          type="button"
                          onClick={() => void openPlaylist(playlist)}
                          className={`modal-card-grid-item group flex items-center gap-3 rounded-xl p-2.5 text-left transition-colors ${
                            immersive
                              ? `${immersiveGlassInset} hover:bg-white/[0.08]`
                              : 'border border-white/[0.07] bg-white/[0.03] hover:border-white/18 hover:bg-white/[0.06]'
                          }`}
                        >
                          <PlaylistThumb pic={playlist.pic} isLiked={playlist.isLiked} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="truncate text-sm font-medium text-white/95 group-hover:text-white">
                                {playlist.title}
                              </span>
                              {playlist.isPrivate && (
                                <Lock className="h-3 w-3 flex-shrink-0 text-white/40" />
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-netease-muted">
                              {playlist.trackCount > 0 ? `${playlist.trackCount} 首` : '点击查看'}
                              {playlist.category === 'collected'
                                ? ` · 收藏${playlist.author ? ` · ${playlist.author}` : ''}`
                                : playlist.isLiked
                                  ? ' · 我喜欢'
                                  : ' · 自建'}
                            </p>
                          </div>
                          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-white/60 opacity-0 transition-opacity group-hover:opacity-100">
                            <Play className="ml-0.5 h-3 w-3 fill-current" />
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : !featuredLikedInView && !showNeteaseCloudEntry ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-netease-muted">
                      <Sparkles className="mb-2 h-6 w-6 opacity-40" />
                      <p>{playlistKeyword ? '没有匹配的歌单' : '当前分类暂无歌单'}</p>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </>
        ) : (
          /* ===================== 歌单曲目点歌视图 ===================== */
          <>
            {/* 曲目筛选栏 */}
            <div className="flex flex-shrink-0 items-center gap-2 border-b border-white/[0.06] px-4 py-2.5">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/38" />
                <input
                  type="text"
                  value={trackKeyword}
                  onChange={(event) => {
                    setTrackKeyword(event.target.value);
                    setTrackPage(1);
                  }}
                  placeholder="搜索歌单内歌曲、歌手或专辑…"
                  aria-label="搜索歌单内歌曲"
                  className={`w-full rounded-xl py-1.5 pl-8 pr-8 text-xs text-white outline-none placeholder:text-white/35 ${inputSurfaceClass}`}
                />
                {trackKeyword && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrackKeyword('');
                      setTrackPage(1);
                    }}
                    aria-label="清空搜索"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {!tracksLoading && tracks.length > 0 && (
                <span className="flex-shrink-0 text-[11px] tabular-nums text-white/45">
                  {trackKeyword
                    ? `${filteredTracks.length} / ${tracks.length} 首`
                    : isSelectedCloud && cloudMeta && cloudMeta.total > tracks.length
                      ? `${tracks.length} / ${cloudMeta.total} 首`
                      : `${tracks.length} 首`}
                </span>
              )}
            </div>

            <div
              ref={tracksScrollRef}
              className="room-modal-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2.5 sm:px-4"
            >
              {tracksLoading ? (
                <div className="space-y-2 py-2">
                  {Array.from({ length: 8 }, (_, index) => (
                    <div key={index} className="flex items-center gap-3 rounded-xl px-2 py-2">
                      <div className="h-10 w-10 flex-shrink-0 rounded-lg skeleton-shimmer" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="h-3.5 w-1/2 rounded skeleton-shimmer" />
                        <div className="h-2.5 w-1/3 rounded skeleton-shimmer" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : tracksError ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-400/[0.06] px-5 py-10 text-center">
                  <AlertCircle className="h-7 w-7 text-amber-300" />
                  <p className="mt-2.5 text-sm font-medium text-amber-100">{tracksError}</p>
                  <div className="mt-4 flex items-center gap-2">
                    {tracksErrorCode === 'MUSIC_ACCOUNT_INVALID' ? (
                      onOpenBindSettings ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenBindSettings();
                          }}
                          className="rounded-full bg-netease-red px-4 py-1.5 text-xs font-medium text-white hover:bg-netease-red/90"
                        >
                          重新扫码绑定
                        </button>
                      ) : (
                        <span className="text-xs text-white/55">请前往房间设置重新绑定该平台后刷新</span>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => void openPlaylist(selectedPlaylist, true)}
                        className="rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-xs font-medium text-white hover:bg-white/15"
                      >
                        重试
                      </button>
                    )}
                  </div>
                </div>
              ) : filteredTracks.length === 0 ? (
                <div className="py-16 text-center text-sm text-netease-muted">
                  {isSelectedCloud ? (
                    <Cloud className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  ) : (
                    <Music2 className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  )}
                  {tracks.length === 0
                    ? (isSelectedCloud ? '你的网易云音乐云盘暂无歌曲' : '这个歌单暂时没有可读取的歌曲')
                    : '没有匹配的歌曲'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {visiblePagedTracks.map((song, idx) => {
                    const key = songKey(song);
                    return (
                      <SongResultRow
                        key={`${key}:${(safeTrackPage - 1) * trackPageSize + idx}`}
                        song={song}
                        addingId={addingId}
                        alwaysShowActions
                        inQueue={queueKeys.has(key)}
                        played={playedKeys.has(key)}
                        favorited={favoriteKeys.has(key)}
                        glassRow={immersive}
                        lazyCover={idx >= 16}
                        previewOwner="library"
                        onAdd={onAdd}
                        onRemove={onRemove}
                        cancelDisabledReason={
                          queueKeys.has(key) && !cancelableQueueKeys.has(key)
                            ? currentSongKey === key ? '正在播放的歌曲不能取消' : '只能取消自己点的歌'
                            : undefined
                        }
                        onAddNext={onAddNext}
                        onShare={onShare}
                        onArtistClick={onArtistClick ? handleArtistSearch : undefined}
                        onToggleFavorite={onToggleFavorite}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            {!tracksLoading && filteredTracks.length > 0 && (
              <div
                className={`flex-shrink-0 px-4 py-2.5 ${
                  immersive ? immersiveGlassListFooter : 'border-t border-white/[0.06]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PageSizeSelect
                      value={trackPageSize}
                      options={TRACK_PAGE_SIZE_OPTIONS}
                      onChange={(size) => {
                        setTrackPageSize(size);
                        setTrackPage(1);
                      }}
                    />
                    <span className="text-[11px] tabular-nums text-white/42">
                      {isSelectedCloud && cloudMeta && cloudMeta.total > tracks.length && !trackKeyword
                        ? `已加载 ${tracks.length} / 共 ${cloudMeta.total} 首`
                        : `共 ${filteredTracks.length} 首`}
                    </span>
                    {isSelectedCloud && cloudMeta?.hasMore && (
                      <button
                        type="button"
                        disabled={cloudLoadingMore}
                        onClick={() => void handleLoadMoreCloud()}
                        className="inline-flex items-center gap-1 rounded-full border border-sky-300/30 bg-sky-400/12 px-2.5 py-0.5 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-400/22 disabled:opacity-50"
                      >
                        {cloudLoadingMore && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{cloudLoadingMore ? '加载中…' : '加载更多'}</span>
                      </button>
                    )}
                    {isSelectedCloud && cloudLoadMoreError && (
                      <span className="text-[11px] text-amber-300">{cloudLoadMoreError}</span>
                    )}
                  </div>
                  <PageNumberPagination
                    page={safeTrackPage}
                    totalPages={trackTotalPages}
                    scrollRef={tracksScrollRef}
                    onPageChange={setTrackPage}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
