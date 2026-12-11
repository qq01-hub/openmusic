import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, memo, type KeyboardEvent } from 'react';
import { Music, Search, X } from 'lucide-react';
import { songKey } from '../api/music';
import QueueRow, { QUEUE_ITEM_SIZE, QUEUE_ROW_GAP, QUEUE_ROW_HEIGHT, areQueueRowPropsEqual } from './queue/QueueRow';
import QueueCurrentHeroCard from './queue/QueueCurrentHeroCard';
import QueueTip from './queue/QueueTip';
import SongCover from './SongCover';
import type { RoomMemberTier, QueueItem, FavoriteSong, Song } from '../types';
import { useQueueRowActions, type QueueSourceStatus } from '../hooks/useQueueRowActions';
import { filterQueueSongs, type QueueRowSong, type QueueSearchMatch } from '../lib/queueSearch';
import { usePureModeStore } from '../stores/pureModeStore';
import { useRoomStore } from '../stores/roomStore';
import {
  createVirtualIndexScrollJellyController,
  type VirtualScrollJellyController,
} from '../lib/scrollJelly';
import { markListScrollActive } from '../lib/coverBorderTrim';
import { isPerfLiteActive } from '../lib/perfGuard';
import { useProgressiveRenderCount } from '../hooks/useVirtualListWindow';
import { useScrollJelly } from '../hooks/useScrollJelly';

const VISIBLE_ROWS = 3;
const LIST_HEIGHT = VISIBLE_ROWS * QUEUE_ROW_HEIGHT + (VISIBLE_ROWS - 1) * QUEUE_ROW_GAP;
/** 超过 32 首即启用 rAF 步进虚拟列表，避免 50~500 首队列全量挂载上万 DOM 节点导致低配设备严重掉帧 */
const QUEUE_NATIVE_MAX_COUNT = 32;
/** 步进窗口粒度（每滚 4 行 / 280px 才更新一次可见窗，中间滚动 100% 走合成线程零 React 重渲染） */
const VIRTUAL_STEP_ROWS = 4;
const VIRTUAL_OVERSCAN_ROWS = 6;
const QUEUE_FLOW_ANIM_ID = 'om-queue-flow';
const QUEUE_HERO_ANIM_ID = 'om-queue-hero-flow';
const QUEUE_ENTER_FLASH_MS = 700;
const QUEUE_HERO_EXIT_MS = 380;
const QUEUE_HERO_SHEEN_MS = 640;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cancelElementAnimById(el: HTMLElement, animId: string): void {
  if (typeof el.getAnimations !== 'function') return;
  for (const anim of el.getAnimations()) {
    if (anim.id === animId) anim.cancel();
  }
}

type RowData = {
  matches: QueueSearchMatch[];
  memberTiers: Record<string, RoomMemberTier> | undefined;
  mySocketId: string | null;
  nickname: string;
  canControlPlayback: boolean;
  memberJumpEnabled: boolean;
  dislikeSkipThreshold: number;
  canReorder: boolean;
  likeOrderScope: 'queue' | 'requester' | 'none';
  dragFromId: string | null;
  dragOverQueueId: string | null;
  sourceStatusMap: Map<string, QueueSourceStatus>;
  favoriteIds: Set<string>;
  favoriteSongMap: Map<string, FavoriteSong>;
  favoriteCategories: string[];
  pureMode: boolean;
  onLike: (queueId: string) => void;
  onDislike: () => void;
  onJump: (queueId: string) => void;
  onRemove: (queueId: string) => void;
  onBan: (song: QueueRowSong) => void;
  onArtistClick?: (artist: string) => void;
  onShareSong?: (song: QueueRowSong) => void;
  onDragStart: (queueId: string) => void;
  onDragOver: (queueId: string) => void;
  onDrop: (queueId: string) => void;
  onDragEnd: () => void;
  onToggleFavorite: (song: Song) => Promise<{ success: boolean; error?: string }>;
  onSelectFavoriteCategory: (song: QueueRowSong, category: string) => Promise<void>;
  onResetSlotEffects: (slotEl: HTMLElement) => void;
};

function getQueueRowProps(data: RowData, index: number) {
  const match = data.matches[index];
  if (!match) return null;
  const { song, queueIndex } = match;
  const ss = data.sourceStatusMap.get(song.queueId);
  const sKey = songKey(song);
  return {
    song,
    songKey: sKey,
    index: queueIndex,
    isFirstVisualRow: index === 0,
    pureMode: data.pureMode,
    memberTier: song.requestedById ? data.memberTiers?.[song.requestedById] : undefined,
    mySocketId: data.mySocketId,
    nickname: data.nickname,
    canControlPlayback: data.canControlPlayback,
    memberJumpEnabled: data.memberJumpEnabled,
    dislikeSkipThreshold: data.dislikeSkipThreshold,
    canReorder: data.canReorder,
    likeOrderScope: data.likeOrderScope,
    isDragOver: data.dragOverQueueId === song.queueId
      && data.dragFromId !== song.queueId
      && !song.isCurrent,
    onLike: data.onLike,
    onDislike: song.isCurrent ? data.onDislike : undefined,
    onShare: data.onShareSong,
    onJump: data.onJump,
    onRemove: data.onRemove,
    onBan: data.onBan,
    onArtistClick: data.onArtistClick,
    onDragStart: data.onDragStart,
    onDragOver: data.onDragOver,
    onDrop: data.onDrop,
    onDragEnd: data.onDragEnd,
    hasSourceError: ss?.error,
    hasCrossSource: ss?.cross,
    crossSourceFrom: ss?.crossFrom,
    isFavorited: data.favoriteIds.has(sKey),
    favoriteCategory: data.favoriteSongMap.get(sKey)?.category || '',
    favoriteCategories: data.favoriteCategories,
    onToggleFavorite: data.onToggleFavorite,
    onSelectFavoriteCategory: data.onSelectFavoriteCategory,
  };
}

const VirtualQueueRow = memo(function VirtualQueueRow({
  index,
  topPx,
  data,
}: {
  index: number;
  topPx: number;
  data: RowData;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const rowProps = getQueueRowProps(data, index);
  const queueId = rowProps?.song.queueId ?? null;
  const prevQueueIdRef = useRef<string | null>(queueId);

  // 槽位切换到另一首歌时立即清理旧焦点与入场/重排残留动画，防止键盘误操作与动画串行
  useLayoutEffect(() => {
    if (prevQueueIdRef.current && prevQueueIdRef.current !== queueId) {
      const host = hostRef.current;
      const active = document.activeElement;
      if (host && active instanceof HTMLElement && host.contains(active)) {
        active.blur();
      }
      if (slotRef.current) {
        data.onResetSlotEffects(slotRef.current);
      }
    }
    prevQueueIdRef.current = queueId;
  }, [queueId, data.onResetSlotEffects]);

  if (!rowProps) return null;
  return (
    <div
      ref={hostRef}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: QUEUE_ITEM_SIZE,
        transform: `translate3d(0, ${topPx}px, 0)`,
      }}
      className="[contain:layout_style_paint]"
      data-queue-row={rowProps.song.queueId}
      data-queue-visual-index={index}
    >
      <div
        ref={slotRef}
        data-queue-row-slot
        className="om-queue-row-slot"
        style={{ height: QUEUE_ITEM_SIZE, paddingBottom: QUEUE_ROW_GAP, paddingInline: 6 }}
      >
        <QueueRow {...rowProps} />
      </div>
    </div>
  );
}, (prev, next) => {
  if (prev.index !== next.index || prev.topPx !== next.topPx) return false;
  if (prev.data === next.data) return true;
  const prevRow = getQueueRowProps(prev.data, prev.index);
  const nextRow = getQueueRowProps(next.data, next.index);
  return prevRow && nextRow ? areQueueRowPropsEqual(prevRow, nextRow) : prevRow === nextRow;
});

interface Props {
  fillHeight?: boolean;
  searchOpen?: boolean;
  onCloseSearch?: () => void;
  onArtistClick?: (artist: string) => void;
  onShareSong?: (song: QueueItem) => void;
}

export default memo(function QueuePanel({
  fillHeight = false,
  searchOpen = false,
  onCloseSearch,
  onArtistClick,
  onShareSong,
}: Props) {
  const {
    currentSong,
    allSongs,
    memberTiers,
    hasRoom,
    nickname,
    mySocketId,
    canControlPlayback,
    memberJumpEnabled,
    dislikeSkipThreshold,
    likeOrderScope,
    sourceStatusMap,
    favoriteIds,
    favoriteSongMap,
    favoriteCategories,
    reorderQueue,
    removeSong,
    toggleFavorite,
    showQueueMessage,
    handleJumpRequest,
    handleLike,
    handleDislike,
    handleBanSong,
    handleSelectFavoriteCategory,
  } = useQueueRowActions();
  const [dragFromId, setDragFromId] = useState<string | null>(null);
  const [dragOverQueueId, setDragOverQueueId] = useState<string | null>(null);
  const pureMode = usePureModeStore((s) => s.enabled);
  const roomId = useRoomStore((s) => s.room?.id ?? '');
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const scrollJellyRef = useRef<VirtualScrollJellyController | null>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const heroInnerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [virtualListHeight, setVirtualListHeight] = useState(LIST_HEIGHT);
  const virtualScrollRafRef = useRef(0);
  const virtualRangeRef = useRef({ start: 0, end: 18 });
  const [virtualRange, setVirtualRange] = useState(() => ({ start: 0, end: 18 }));
  const [domAnchorMod, setDomAnchorMod] = useState(0);
  const domOrderTimerRef = useRef<number | null>(null);
  const dragFromIdRef = useRef<string | null>(null);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [outgoingHero, setOutgoingHero] = useState<{ song: QueueRowSong; seq: number } | null>(null);
  const [heroSheenSeq, setHeroSheenSeq] = useState(0);
  const motionSeqRef = useRef(0);
  const outgoingTimerRef = useRef<number | null>(null);
  const heroSheenTimerRef = useRef<number | null>(null);
  const flashTimersRef = useRef<Map<HTMLElement, number>>(new Map());
  const prevSnapshotRef = useRef<{
    initialized: boolean;
    roomId: string;
    keyword: string;
    current: QueueRowSong | null;
    waitingIndexById: Map<string, number>;
    allIds: Set<string>;
  }>({
    initialized: false,
    roomId: '',
    keyword: '',
    current: null,
    waitingIndexById: new Map(),
    allIds: new Set(),
  });

  const currentKey = currentSong?.queueId || '';
  const trimmedKeyword = searchOpen ? searchKeyword.trim() : '';
  const isFiltering = trimmedKeyword.length > 0;

  const displayedMatches = useMemo<QueueSearchMatch[]>(() => {
    if (isFiltering) {
      return filterQueueSongs(allSongs, trimmedKeyword);
    }
    return allSongs.map((song, queueIndex) => ({ song, queueIndex, score: 1 }));
  }, [allSongs, isFiltering, trimmedKeyword]);

  const currentMatch = displayedMatches[0]?.song.isCurrent ? displayedMatches[0] : null;
  const waitingMatches = useMemo(
    () => (currentMatch ? displayedMatches.slice(1) : displayedMatches),
    [currentMatch, displayedMatches],
  );

  const hasWaitingSongs = waitingMatches.length > 0;
  const useVirtualizedQueue = waitingMatches.length > QUEUE_NATIVE_MAX_COUNT;
  const queueResetKey = `${roomId || ''}:${trimmedKeyword}`;
  const nativeVisibleCount = useProgressiveRenderCount(
    useVirtualizedQueue ? 0 : waitingMatches.length,
    queueResetKey,
    20,
    28,
  );
  const inlineWaitingHeight = currentMatch
    ? Math.min(2, waitingMatches.length) * QUEUE_ITEM_SIZE - QUEUE_ROW_GAP
    : LIST_HEIGHT;

  useEffect(() => {
    if (!searchOpen) {
      setSearchKeyword('');
      return;
    }
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  const effectiveVirtualHeight = fillHeight ? virtualListHeight : inlineWaitingHeight;
  const virtualVisibleRows = Math.max(1, Math.ceil(effectiveVirtualHeight / QUEUE_ITEM_SIZE));
  // 固定顺序真环形 DOM 槽位池：永远按 slot 0..slotCount-1 同序挂载，滚屏 500 首时 0 createElement / 0 removeChild / 0 appendChild
  const virtualSlotCount = Math.min(
    waitingMatches.length,
    virtualVisibleRows + VIRTUAL_STEP_ROWS + VIRTUAL_OVERSCAN_ROWS * 2,
  );

  const computeVirtualRange = useCallback((scrollTop: number, totalCount: number, viewportHeight: number) => {
    if (totalCount <= 0) return { start: 0, end: -1 };
    const visRows = Math.max(1, Math.ceil(viewportHeight / QUEUE_ITEM_SIZE));
    const slotCap = Math.min(totalCount, visRows + VIRTUAL_STEP_ROWS + VIRTUAL_OVERSCAN_ROWS * 2);
    const visStart = Math.max(0, Math.floor(scrollTop / QUEUE_ITEM_SIZE));
    const snapped = Math.floor(visStart / VIRTUAL_STEP_ROWS) * VIRTUAL_STEP_ROWS;
    const maxStart = Math.max(0, totalCount - slotCap);
    const start = Math.max(0, Math.min(maxStart, snapped - VIRTUAL_OVERSCAN_ROWS));
    const end = Math.min(totalCount - 1, start + slotCap - 1);
    return { start, end };
  }, []);

  useEffect(() => {
    if (scrollRootRef.current) {
      scrollRootRef.current.scrollTop = 0;
    }
    scrollJellyRef.current?.reset();
    if (useVirtualizedQueue) {
      const next = computeVirtualRange(0, waitingMatches.length, effectiveVirtualHeight);
      virtualRangeRef.current = next;
      setVirtualRange(next);
    }
  }, [trimmedKeyword, roomId, useVirtualizedQueue]);

  useLayoutEffect(() => {
    if (!useVirtualizedQueue) return;
    const top = scrollRootRef.current?.scrollTop ?? 0;
    const next = computeVirtualRange(top, waitingMatches.length, effectiveVirtualHeight);
    if (next.start !== virtualRangeRef.current.start || next.end !== virtualRangeRef.current.end) {
      virtualRangeRef.current = next;
      setVirtualRange(next);
    }
  }, [useVirtualizedQueue, waitingMatches.length, effectiveVirtualHeight, computeVirtualRange]);

  useScrollJelly(scrollRootRef, {
    enabled: hasWaitingSongs && !useVirtualizedQueue,
    resetKey: queueResetKey,
    itemSelector: '[data-queue-row-slot]',
  });

  useEffect(() => {
    if (!hasWaitingSongs || pureMode || !useVirtualizedQueue) {
      scrollJellyRef.current?.destroy();
      scrollJellyRef.current = null;
      return;
    }
    const scrollEl = scrollRootRef.current;
    if (!scrollEl) return;
    const controller = createVirtualIndexScrollJellyController(scrollEl, {
      disabled: () => usePureModeStore.getState().enabled || isPerfLiteActive(),
      resolveSlot: (root, visualIndex) => root.querySelector<HTMLElement>(
        `[data-queue-visual-index="${visualIndex}"] [data-queue-row-slot]`,
      ),
    });
    scrollJellyRef.current = controller;
    return () => {
      controller.destroy();
      if (scrollJellyRef.current === controller) {
        scrollJellyRef.current = null;
      }
    };
  }, [hasWaitingSongs, pureMode, useVirtualizedQueue]);

  // 原生 passive 滚动监听 + rAF 合并步进窗口：280px 连续滚屏内零 React setState / 零重排，彻底解放低配主线程
  useEffect(() => {
    if (!useVirtualizedQueue || !hasWaitingSongs) return;
    const scrollEl = scrollRootRef.current;
    if (!scrollEl) return;
    const totalCount = waitingMatches.length;
    const viewportHeight = effectiveVirtualHeight;

    const flush = () => {
      virtualScrollRafRef.current = 0;
      const top = scrollEl.scrollTop;
      if (!isPerfLiteActive() && scrollJellyRef.current) {
        const visStart = Math.max(0, Math.floor(top / QUEUE_ITEM_SIZE));
        const visStop = Math.min(totalCount - 1, Math.ceil((top + viewportHeight) / QUEUE_ITEM_SIZE));
        scrollJellyRef.current.onScrollOffset(top);
        scrollJellyRef.current.onVisibleWindowChange(visStart, visStop);
      }
      const next = computeVirtualRange(top, totalCount, viewportHeight);
      if (next.start !== virtualRangeRef.current.start || next.end !== virtualRangeRef.current.end) {
        virtualRangeRef.current = next;
        setVirtualRange(next);
      }
    };

    const syncVisualDomOrder = () => {
      const slotCap = Math.min(totalCount, Math.max(1, Math.ceil(viewportHeight / QUEUE_ITEM_SIZE)) + VIRTUAL_STEP_ROWS + VIRTUAL_OVERSCAN_ROWS * 2);
      if (slotCap <= 0) return;
      const maxStart = Math.max(0, totalCount - slotCap);
      const clamped = Math.max(0, Math.min(virtualRangeRef.current.start, maxStart));
      setDomAnchorMod(clamped % slotCap);
    };

    const onScroll = () => {
      markListScrollActive(320);
      if (!virtualScrollRafRef.current) {
        virtualScrollRafRef.current = requestAnimationFrame(flush);
      }
      if (domOrderTimerRef.current !== null) window.clearTimeout(domOrderTimerRef.current);
      domOrderTimerRef.current = window.setTimeout(() => {
        domOrderTimerRef.current = null;
        syncVisualDomOrder();
      }, 220);
    };

    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', onScroll);
      if (virtualScrollRafRef.current) {
        cancelAnimationFrame(virtualScrollRafRef.current);
        virtualScrollRafRef.current = 0;
      }
      if (domOrderTimerRef.current !== null) {
        window.clearTimeout(domOrderTimerRef.current);
        domOrderTimerRef.current = null;
      }
    };
  }, [useVirtualizedQueue, hasWaitingSongs, waitingMatches.length, effectiveVirtualHeight, computeVirtualRange]);

  const handleQueueScrollActive = useCallback(() => {
    markListScrollActive(320);
  }, []);

  useLayoutEffect(() => {
    if (!fillHeight || !hasRoom || !hasWaitingSongs || !useVirtualizedQueue) return;
    const container = listContainerRef.current;
    if (!container) return;
    const h = Math.floor(container.clientHeight);
    if (h > 0) setVirtualListHeight(h);
    const ro = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.height ?? 0);
      if (next > 0) setVirtualListHeight(next);
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [fillHeight, hasRoom, hasWaitingSongs, useVirtualizedQueue, Boolean(currentMatch), searchOpen]);

  const handleSearchKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    setSearchKeyword('');
    onCloseSearch?.();
  }, [onCloseSearch]);

  const handleClearSearch = useCallback(() => {
    setSearchKeyword('');
    searchInputRef.current?.focus();
  }, []);

  const handleCloseSearch = useCallback(() => {
    setSearchKeyword('');
    onCloseSearch?.();
  }, [onCloseSearch]);

  const handleDragStart = useCallback((queueId: string) => {
    dragFromIdRef.current = queueId;
    setDragFromId(queueId);
  }, []);

  const handleDragOver = useCallback((queueId: string) => {
    setDragOverQueueId((prev) => (prev === queueId ? prev : queueId));
  }, []);

  const autoScrollRef = useRef<number>(0);

  useEffect(() => () => {
    cancelAnimationFrame(autoScrollRef.current);
    if (outgoingTimerRef.current !== null) window.clearTimeout(outgoingTimerRef.current);
    if (heroSheenTimerRef.current !== null) window.clearTimeout(heroSheenTimerRef.current);
    for (const timer of flashTimersRef.current.values()) window.clearTimeout(timer);
    flashTimersRef.current.clear();
  }, []);

  useLayoutEffect(() => {
    const nextWaitingIndexById = new Map<string, number>();
    const nextAllIds = new Set<string>();
    const nextCurrent = currentMatch?.song ?? null;
    if (nextCurrent?.queueId) nextAllIds.add(nextCurrent.queueId);
    for (let i = 0; i < waitingMatches.length; i += 1) {
      const id = waitingMatches[i]?.song.queueId;
      if (!id) continue;
      nextWaitingIndexById.set(id, i);
      nextAllIds.add(id);
    }

    const prev = prevSnapshotRef.current;
    prevSnapshotRef.current = {
      initialized: hasRoom,
      roomId,
      keyword: trimmedKeyword,
      current: nextCurrent,
      waitingIndexById: nextWaitingIndexById,
      allIds: nextAllIds,
    };

    const clearHeroOverlays = () => {
      if (outgoingTimerRef.current !== null) {
        window.clearTimeout(outgoingTimerRef.current);
        outgoingTimerRef.current = null;
      }
      if (heroSheenTimerRef.current !== null) {
        window.clearTimeout(heroSheenTimerRef.current);
        heroSheenTimerRef.current = null;
      }
      setOutgoingHero((cur) => (cur ? null : cur));
      setHeroSheenSeq((cur) => (cur ? 0 : cur));
    };

    if (
      !hasRoom
      || !prev.initialized
      || prev.roomId !== roomId
      || prev.keyword !== trimmedKeyword
      || isFiltering
      || pureMode
      || prefersReducedMotion()
    ) {
      clearHeroOverlays();
      return;
    }

    const prevCurrent = prev.current;
    const prevCurrentId = prevCurrent?.queueId || '';
    const nextCurrentId = nextCurrent?.queueId || '';

    // 1) 在播歌曲切歌 / 首次入队起播动效
    if (prevCurrentId !== nextCurrentId) {
      if (outgoingTimerRef.current !== null) {
        window.clearTimeout(outgoingTimerRef.current);
        outgoingTimerRef.current = null;
      }
      if (heroSheenTimerRef.current !== null) {
        window.clearTimeout(heroSheenTimerRef.current);
        heroSheenTimerRef.current = null;
      }

      if (prevCurrent && nextCurrent) {
        const seq = ++motionSeqRef.current;
        setOutgoingHero({ song: prevCurrent, seq });
        outgoingTimerRef.current = window.setTimeout(() => {
          outgoingTimerRef.current = null;
          setOutgoingHero((cur) => (cur?.seq === seq ? null : cur));
        }, QUEUE_HERO_EXIT_MS);
      } else {
        setOutgoingHero((cur) => (cur ? null : cur));
      }

      if (nextCurrent) {
        const promotedFromWaiting = prev.waitingIndexById.has(nextCurrentId);
        const heroEl = heroInnerRef.current;
        if (heroEl && typeof heroEl.animate === 'function') {
          cancelElementAnimById(heroEl, QUEUE_HERO_ANIM_ID);
          heroEl.animate(
            promotedFromWaiting
              ? [
                  { transform: 'translate3d(0, 32px, 0) scale(0.974)', opacity: 0.2 },
                  { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
                ]
              : [
                  { transform: 'translate3d(0, 14px, 0) scale(0.984)', opacity: 0 },
                  { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
                ],
            {
              id: QUEUE_HERO_ANIM_ID,
              duration: promotedFromWaiting ? 430 : 390,
              easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
              fill: 'backwards',
            },
          );
        }

        const sheenSeq = ++motionSeqRef.current;
        setHeroSheenSeq(sheenSeq);
        heroSheenTimerRef.current = window.setTimeout(() => {
          heroSheenTimerRef.current = null;
          setHeroSheenSeq((cur) => (cur === sheenSeq ? 0 : cur));
        }, QUEUE_HERO_SHEEN_MS);
      } else {
        setHeroSheenSeq((cur) => (cur ? 0 : cur));
      }
    }

    // 2) 待播列表：点歌入队滑入 + 高亮扫光，及切歌/插队/移除时的顺滑 FLIP 补位
    const container = listContainerRef.current;
    if (!container || waitingMatches.length === 0) return;

    const rowHosts = container.querySelectorAll<HTMLElement>('[data-queue-row]');
    let enterRank = 0;
    for (const host of rowHosts) {
      const id = host.dataset.queueRow;
      if (!id) continue;
      const nextIdx = nextWaitingIndexById.get(id);
      if (nextIdx === undefined) continue;
      const slot = host.querySelector<HTMLElement>('[data-queue-row-slot]');
      if (!slot || typeof slot.animate !== 'function') continue;

      if (!prev.allIds.has(id)) {
        const delay = Math.min(enterRank, 5) * 32;
        enterRank += 1;
        cancelElementAnimById(slot, QUEUE_FLOW_ANIM_ID);
        slot.animate(
          [
            { transform: 'translate3d(0, 16px, 0) scale(0.972)', opacity: 0, offset: 0 },
            { transform: 'translate3d(0, -1.5px, 0) scale(1.003)', opacity: 1, offset: 0.68 },
            { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1, offset: 1 },
          ],
          {
            id: QUEUE_FLOW_ANIM_ID,
            duration: 420,
            delay,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'backwards',
          },
        );
        const prevTimer = flashTimersRef.current.get(slot);
        if (prevTimer !== undefined) window.clearTimeout(prevTimer);
        slot.classList.remove('om-queue-row-slot--entering');
        // 强制重排以重启高亮微光（仅在真正新入队行上触发）
        void slot.offsetWidth;
        slot.classList.add('om-queue-row-slot--entering');
        const clearTimer = window.setTimeout(() => {
          slot.classList.remove('om-queue-row-slot--entering');
          flashTimersRef.current.delete(slot);
        }, QUEUE_ENTER_FLASH_MS + delay);
        flashTimersRef.current.set(slot, clearTimer);
        continue;
      }

      const prevIdx = prev.waitingIndexById.get(id);
      if (prevIdx !== undefined && prevIdx !== nextIdx) {
        const clampedDelta = Math.max(-4, Math.min(4, nextIdx - prevIdx));
        const fromY = -clampedDelta * QUEUE_ITEM_SIZE;
        const promotedToTop = prevCurrentId === nextCurrentId && nextIdx === 0 && prevIdx > 0;
        const animDelay = Math.min(nextIdx, 5) * 20;
        cancelElementAnimById(slot, QUEUE_FLOW_ANIM_ID);
        slot.animate(
          [
            { transform: `translate3d(0, ${fromY}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          {
            id: QUEUE_FLOW_ANIM_ID,
            duration: 380,
            delay: animDelay,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'backwards',
          },
        );
        if (promotedToTop) {
          const prevTimer = flashTimersRef.current.get(slot);
          if (prevTimer !== undefined) window.clearTimeout(prevTimer);
          slot.classList.remove('om-queue-row-slot--jumped');
          void slot.offsetWidth;
          slot.classList.add('om-queue-row-slot--jumped');
          const clearTimer = window.setTimeout(() => {
            slot.classList.remove('om-queue-row-slot--jumped');
            flashTimersRef.current.delete(slot);
          }, 760 + animDelay);
          flashTimersRef.current.set(slot, clearTimer);
        }
      }
    }
  }, [hasRoom, roomId, trimmedKeyword, isFiltering, pureMode, currentMatch, waitingMatches]);

  const handleDragEnd = useCallback(() => {
    dragFromIdRef.current = null;
    setDragFromId(null);
    setDragOverQueueId(null);
    cancelAnimationFrame(autoScrollRef.current);
  }, []);

  const handleContainerDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = listContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const edgeZone = 50;
    const scrollEl = scrollRootRef.current;
    if (!scrollEl) return;

    cancelAnimationFrame(autoScrollRef.current);
    if (y < edgeZone) {
      const speed = Math.max(2, (edgeZone - y) * 0.3);
      autoScrollRef.current = requestAnimationFrame(() => { scrollEl.scrollTop -= speed; });
    } else if (y > rect.height - edgeZone) {
      const speed = Math.max(2, (y - (rect.height - edgeZone)) * 0.3);
      autoScrollRef.current = requestAnimationFrame(() => { scrollEl.scrollTop += speed; });
    }
  }, []);

  const handleDrop = useCallback(async (targetQueueId: string) => {
    cancelAnimationFrame(autoScrollRef.current);
    const fromId = dragFromIdRef.current;
    dragFromIdRef.current = null;
    setDragFromId(null);
    setDragOverQueueId(null);
    if (!fromId || fromId === targetQueueId || !canControlPlayback) return;

    const queue = useRoomStore.getState().room?.queue || [];
    const queueIds = queue.map((s) => s.queueId).filter(Boolean);
    const fromIndex = queueIds.indexOf(fromId);
    const toIndex = queueIds.indexOf(targetQueueId);
    if (fromIndex < 0 || toIndex < 0) return;

    const next = [...queueIds];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);

    const res = await reorderQueue(next, fromId);
    if (!res.success) {
      showQueueMessage(res.error || '排序失败');
    }
  }, [canControlPlayback, reorderQueue, showQueueMessage]);

  const handleResetSlotEffects = useCallback((slotEl: HTMLElement) => {
    cancelElementAnimById(slotEl, QUEUE_FLOW_ANIM_ID);
    const prevTimer = flashTimersRef.current.get(slotEl);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      flashTimersRef.current.delete(slotEl);
    }
    slotEl.classList.remove('om-queue-row-slot--entering', 'om-queue-row-slot--jumped');
  }, []);

  const rowData = useMemo<RowData>(() => ({
    matches: waitingMatches,
    memberTiers,
    mySocketId,
    nickname,
    canControlPlayback,
    memberJumpEnabled,
    dislikeSkipThreshold,
    canReorder: canControlPlayback && !isFiltering,
    likeOrderScope,
    dragFromId,
    dragOverQueueId,
    sourceStatusMap,
    favoriteIds,
    favoriteSongMap,
    favoriteCategories,
    pureMode,
    onLike: handleLike,
    onDislike: handleDislike,
    onJump: handleJumpRequest,
    onRemove: removeSong,
    onBan: handleBanSong,
    onArtistClick,
    onShareSong,
    onDragStart: handleDragStart,
    onDragOver: handleDragOver,
    onDrop: handleDrop,
    onDragEnd: handleDragEnd,
    onToggleFavorite: toggleFavorite,
    onSelectFavoriteCategory: handleSelectFavoriteCategory,
    onResetSlotEffects: handleResetSlotEffects,
  }), [
    waitingMatches,
    memberTiers,
    mySocketId,
    nickname,
    canControlPlayback,
    memberJumpEnabled,
    dislikeSkipThreshold,
    isFiltering,
    likeOrderScope,
    dragFromId,
    dragOverQueueId,
    sourceStatusMap,
    favoriteIds,
    favoriteSongMap,
    favoriteCategories,
    pureMode,
    handleLike,
    handleDislike,
    handleJumpRequest,
    removeSong,
    handleBanSong,
    onArtistClick,
    onShareSong,
    handleDragStart,
    handleDragOver,
    handleDrop,
    handleDragEnd,
    toggleFavorite,
    handleSelectFavoriteCategory,
    handleResetSlotEffects,
  ]);

  if (!hasRoom) return null;

  const searchBarNode = searchOpen ? (
    <div className="om-queue-search-in mb-2 flex shrink-0 items-center gap-1.5" data-queue-inline-search>
      <div className="relative flex min-w-0 flex-1 items-center rounded-xl border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5 transition-colors focus-within:border-netease-red/55">
        <Search className="mr-2 h-3.5 w-3.5 shrink-0 text-netease-muted" />
        <input
          ref={searchInputRef}
          type="text"
          value={searchKeyword}
          onChange={(event) => setSearchKeyword(event.target.value)}
          onKeyDown={handleSearchKeyDown}
          placeholder="搜索歌名、歌手、专辑或点歌人"
          aria-label="搜索播放队列"
          className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-netease-muted focus:outline-none"
        />
        {isFiltering && (
          <span className="ml-1.5 shrink-0 text-[11px] tabular-nums text-netease-muted">
            {displayedMatches.length} / {allSongs.length}
          </span>
        )}
        {searchKeyword && (
          <QueueTip content="清空关键词">
            <button
              type="button"
              onClick={handleClearSearch}
              className="om-press ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-netease-muted transition-colors hover:bg-white/10 hover:text-white"
              aria-label="清空搜索词"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </QueueTip>
        )}
      </div>
      {onCloseSearch && (
        <button
          type="button"
          onClick={handleCloseSearch}
          className="om-press-sm shrink-0 rounded-lg px-2 py-1.5 text-xs text-netease-muted transition-colors hover:bg-white/10 hover:text-white"
        >
          收起
        </button>
      )}
    </div>
  ) : null;

  const currentHeroNode = currentMatch ? (() => {
    const heroSong = currentMatch.song;
    const heroKey = songKey(heroSong);
    const ss = sourceStatusMap.get(heroSong.queueId);
    return (
      <div className="relative mb-2 flex-shrink-0" data-queue-hero-stage>
        {outgoingHero && outgoingHero.song.queueId !== heroSong.queueId && (
          <div
            key={`hero-out-${outgoingHero.seq}`}
            aria-hidden="true"
            data-queue-hero-exiting={outgoingHero.song.queueId}
            className="om-queue-hero-exit om-queue-hero-card absolute inset-x-0 top-0 z-0 flex items-center gap-3 overflow-hidden rounded-2xl border p-2.5 sm:gap-3.5 sm:p-3"
          >
            <SongCover
              song={outgoingHero.song}
              size="thumb"
              lazy={false}
              className="h-14 w-14 flex-shrink-0 rounded-xl bg-netease-card object-cover shadow-lg shadow-black/45 ring-1 ring-white/[0.14] sm:h-[58px] sm:w-[58px]"
            />
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
              <p className="truncate text-[15px] font-semibold leading-5 tracking-tight text-white/90 sm:text-base">
                {outgoingHero.song.name}
              </p>
              <p className="truncate text-xs leading-4 text-white/55">
                {outgoingHero.song.artist}
                {outgoingHero.song.requestedBy ? ` · ${outgoingHero.song.requestedBy} 点的歌` : ' · 漫游播放'}
              </p>
            </div>
          </div>
        )}
        <div ref={heroInnerRef} className="relative z-[1]">
          <QueueCurrentHeroCard
            key={currentKey || heroSong.queueId}
            song={heroSong}
            songKey={heroKey}
            memberTier={heroSong.requestedById ? memberTiers?.[heroSong.requestedById] : undefined}
            mySocketId={mySocketId}
            dislikeSkipThreshold={dislikeSkipThreshold}
            onLike={handleLike}
            onDislike={handleDislike}
            onShare={onShareSong}
            onArtistClick={onArtistClick}
            hasSourceError={ss?.error}
            hasCrossSource={ss?.cross}
            crossSourceFrom={ss?.crossFrom}
            isFavorited={favoriteIds.has(heroKey)}
            favoriteCategory={favoriteSongMap.get(heroKey)?.category || ''}
            favoriteCategories={favoriteCategories}
            pureMode={pureMode}
            onToggleFavorite={toggleFavorite}
            onSelectFavoriteCategory={handleSelectFavoriteCategory}
          />
          {heroSheenSeq > 0 && (
            <div
              key={`hero-sheen-${heroSheenSeq}`}
              aria-hidden="true"
              className="om-queue-hero-sheen absolute inset-0 z-20 rounded-2xl"
            />
          )}
        </div>
      </div>
    );
  })() : null;

  return (
    <div className={`flex flex-col ${fillHeight ? 'h-full min-h-0' : ''}`}>
      {searchBarNode}
      {allSongs.length === 0 ? (
        <div
          className={`flex flex-col items-center justify-center text-netease-muted ${
            fillHeight ? 'flex-1 min-h-0' : ''
          }`}
          style={fillHeight ? undefined : { height: LIST_HEIGHT }}
        >
          <Music className="mb-2 h-7 w-7 opacity-30" />
          <p className="text-center text-xs">队列为空，搜索或双击点歌</p>
        </div>
      ) : displayedMatches.length === 0 ? (
        <div
          className={`flex flex-col items-center justify-center px-4 text-center text-netease-muted ${
            fillHeight ? 'flex-1 min-h-0' : ''
          }`}
          style={fillHeight ? undefined : { height: LIST_HEIGHT }}
        >
          <Search className="mb-2 h-6 w-6 opacity-35" />
          <p className="text-xs text-white/75">未找到与「{trimmedKeyword}」匹配的歌曲</p>
          <p className="mt-1 text-[11px] text-netease-muted">换个歌名、歌手、专辑或点歌人试试</p>
          <button
            type="button"
            onClick={handleClearSearch}
            className="mt-2.5 rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-white/80 transition-colors hover:bg-white/12 hover:text-white"
          >
            清空搜索
          </button>
        </div>
      ) : (
        <>
          {currentHeroNode}
          {hasWaitingSongs ? (
            <div
              ref={listContainerRef}
              className={`-mx-1.5 ${fillHeight ? 'flex-1 min-h-0' : ''}`}
              style={fillHeight ? undefined : { height: inlineWaitingHeight }}
              onDragOver={handleContainerDragOver}
            >
              {useVirtualizedQueue ? (
                <div
                  ref={scrollRootRef}
                  className="queue-scroll-viewport overflow-y-auto"
                  style={{ height: effectiveVirtualHeight, width: '100%', overflowAnchor: 'none' }}
                  onKeyDownCapture={(event) => {
                    if (event.key !== 'Tab' || virtualSlotCount <= 0) return;
                    const maxStart = Math.max(0, waitingMatches.length - virtualSlotCount);
                    const clamped = Math.max(0, Math.min(virtualRangeRef.current.start, maxStart));
                    setDomAnchorMod(clamped % virtualSlotCount);
                  }}
                >
                  <div style={{ position: 'relative', height: waitingMatches.length * QUEUE_ITEM_SIZE, width: '100%' }}>
                    {(() => {
                      const nodes: React.ReactNode[] = [];
                      const slotCount = virtualSlotCount;
                      if (slotCount <= 0) return nodes;
                      const maxStart = Math.max(0, waitingMatches.length - slotCount);
                      const clampedStart = Math.max(0, Math.min(virtualRange.start, maxStart));
                      const baseMod = clampedStart % slotCount;
                      const anchorMod = ((domAnchorMod % slotCount) + slotCount) % slotCount;
                      // 滚动期间按 anchorMod 保持恒定 DOM 顺序（0 appendChild/insertBefore）；停滚空闲或按 Tab 后对齐视觉顺序
                      for (let pos = 0; pos < slotCount; pos += 1) {
                        const slot = (anchorMod + pos) % slotCount;
                        const offset = (slot - baseMod + slotCount) % slotCount;
                        const idx = clampedStart + offset;
                        if (idx >= waitingMatches.length) continue;
                        nodes.push(
                          <VirtualQueueRow
                            key={`qslot-${slot}`}
                            index={idx}
                            topPx={idx * QUEUE_ITEM_SIZE}
                            data={rowData}
                          />,
                        );
                      }
                      return nodes;
                    })()}
                  </div>
                </div>
              ) : (
                <div
                  ref={scrollRootRef}
                  onScroll={handleQueueScrollActive}
                  className="queue-scroll-viewport h-full overflow-y-auto"
                >
                  <div>
                    {(nativeVisibleCount >= waitingMatches.length
                      ? waitingMatches
                      : waitingMatches.slice(0, nativeVisibleCount)
                    ).map((_, idx) => {
                      const rowProps = getQueueRowProps(rowData, idx);
                      if (!rowProps) return null;
                      return (
                        <div
                          key={rowProps.song.queueId ?? idx}
                          data-queue-row={rowProps.song.queueId}
                          data-queue-visual-index={idx}
                        >
                          <div
                            data-queue-row-slot
                            className="om-queue-row-slot"
                            style={{ height: QUEUE_ITEM_SIZE, paddingBottom: QUEUE_ROW_GAP, paddingInline: 6 }}
                          >
                            <QueueRow {...rowProps} lazyCover={idx >= 16} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : fillHeight ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 text-center">
              <p className="text-xs text-white/40">暂无待播歌曲 · 搜索或从热榜点歌接力</p>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
});
