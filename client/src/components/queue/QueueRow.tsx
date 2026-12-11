import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Trash2, Zap, ThumbsUp, ThumbsDown, AlertTriangle, Ban, GripVertical, Shuffle, Share2 } from 'lucide-react';
import { getClientId } from '../../lib/clientId';
import { formatCrossSourceTip } from '../../lib/sourceLabels';
import type { RoomMemberTier, QueueItem, MusicSource, Song } from '../../types';
import { useQueuePulseStore } from '../../stores/queuePulseStore';
import SongCover from '../SongCover';
import FavoriteButton from '../FavoriteButton';
import FavoriteCategorySelect from '../FavoriteCategorySelect';
import QueueText from './QueueText';
import QueueTip from './QueueTip';
import MemberQueueFrame from '../MemberQueueFrame';
import MemberTierBadge from '../MemberTierBadge';
import RoleBadge from '../RoleBadge';
import RollingNumber from '../RollingNumber';

export const QUEUE_ROW_HEIGHT = 64;
export const QUEUE_ROW_GAP = 6;
export const QUEUE_ITEM_SIZE = QUEUE_ROW_HEIGHT + QUEUE_ROW_GAP;

type QueueRowSong = QueueItem & { isCurrent: boolean };

interface Props {
  song: QueueRowSong;
  songKey: string;
  index: number;
  isFirstVisualRow?: boolean;
  memberTier?: RoomMemberTier;
  mySocketId: string | null;
  nickname: string;
  canControlPlayback: boolean;
  memberJumpEnabled?: boolean;
  dislikeSkipThreshold?: number;
  /** 房主/管理员可拖拽排序 */
  canReorder?: boolean;
  /** 用户轮播仅比较同一点歌人的点赞数，其他模式遵守手动排序锁定 */
  likeOrderScope?: 'queue' | 'requester' | 'none';
  isDragOver?: boolean;
  rowRef?: React.MutableRefObject<HTMLDivElement | null>;
  onLike: (queueId: string) => void;
  onDislike?: () => void;
  onShare?: (song: QueueRowSong) => void;
  onJump: (queueId: string) => void;
  onRemove: (queueId: string) => void;
  onBan: (song: QueueRowSong) => void;
  onArtistClick?: (artist: string) => void;
  onDragStart?: (queueId: string) => void;
  onDragOver?: (queueId: string, e: React.DragEvent) => void;
  onDrop?: (queueId: string) => void;
  onDragEnd?: () => void;
  /** Pre-computed source status passed from parent to avoid per-row subscriptions */
  hasSourceError?: boolean;
  hasCrossSource?: boolean;
  crossSourceFrom?: MusicSource;
  /** Pre-computed favorite state passed from QueuePanel to avoid per-row useFavorites/useSocket hooks */
  isFavorited?: boolean;
  favoriteCategory?: string;
  favoriteCategories?: string[];
  pureMode: boolean;
  lazyCover?: boolean;
  onToggleFavorite?: (song: Song) => Promise<{ success: boolean; error?: string }>;
  onSelectFavoriteCategory?: (song: QueueRowSong, category: string) => Promise<void>;
}

const EMPTY_CATEGORIES: string[] = [];

const NEIGHBOR_JELLY_ANIM_ID = 'om-queue-neighbor-jelly';

/** 触发目标行上下 1~2 行自然果冻弹开联动（纯 GPU transform，不触发相邻行 React 重渲染） */
function triggerNeighborJellyCascade(rowElement: HTMLElement): void {
  const rowHost = rowElement.closest<HTMLElement>('[data-queue-visual-index]');
  const listRoot = rowHost?.parentElement;
  if (!rowHost || !listRoot) return;
  const centerIndex = Number(rowHost.dataset.queueVisualIndex);
  if (!Number.isFinite(centerIndex)) return;

  const offsets = [-2, -1, 1, 2];
  for (const offset of offsets) {
    const targetIndex = centerIndex + offset;
    if (targetIndex < 0) continue;
    const siblingHost = listRoot.querySelector<HTMLElement>(`[data-queue-visual-index="${targetIndex}"]`);
    const slot = siblingHost?.querySelector<HTMLElement>('[data-queue-row-slot]');
    if (!slot || typeof slot.animate !== 'function') continue;

    for (const anim of slot.getAnimations()) {
      if (anim.id === NEIGHBOR_JELLY_ANIM_ID) {
        anim.oncancel = null;
        anim.onfinish = null;
        anim.cancel();
      }
    }

    const dir = Math.sign(offset);
    const isNear = Math.abs(offset) === 1;
    // 首行上方紧贴滚口，若作为上方邻居则减弱上移并用顶部作缩放锚点，避免顶部裁切
    const isTopNeighbor = targetIndex === 0 && dir < 0;
    const pushPx = isNear ? (isTopNeighbor ? -1.4 : dir * 5.2) : (isTopNeighbor ? -0.6 : dir * 2.2);
    const reboundPx = isNear ? (isTopNeighbor ? 1.2 : -dir * 1.6) : (isTopNeighbor ? 0.5 : -dir * 0.7);
    const tailPx = isNear ? dir * 0.45 : 0;

    slot.style.transformOrigin = isTopNeighbor ? '50% 0%' : 'center';
    const keyframes: Keyframe[] = isNear
      ? [
          { transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)', offset: 0 },
          { transform: `translate3d(0, ${pushPx}px, 0) scale3d(1.007, 0.968, 1)`, offset: 0.26 },
          { transform: `translate3d(0, ${reboundPx}px, 0) scale3d(0.997, 1.014, 1)`, offset: 0.56 },
          { transform: `translate3d(0, ${tailPx}px, 0) scale3d(1.001, 0.996, 1)`, offset: 0.80 },
          { transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)', offset: 1 },
        ]
      : [
          { transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)', offset: 0 },
          { transform: `translate3d(0, ${pushPx}px, 0) scale3d(1.003, 0.986, 1)`, offset: 0.28 },
          { transform: `translate3d(0, ${reboundPx}px, 0) scale3d(0.999, 1.006, 1)`, offset: 0.60 },
          { transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)', offset: 1 },
        ];

    const anim = slot.animate(keyframes, {
      id: NEIGHBOR_JELLY_ANIM_ID,
      duration: isNear ? 600 : 540,
      delay: isNear ? 80 : 135,
      easing: 'cubic-bezier(0.37, 0, 0.63, 1)',
    });
    anim.onfinish = () => {
      if (slot.style.transformOrigin) slot.style.transformOrigin = '';
    };
    anim.oncancel = () => {
      if (slot.style.transformOrigin) slot.style.transformOrigin = '';
    };
  }
}

function QueuePulseCenterIcon({ isLike }: { isLike: boolean }) {
  const uid = useId().replace(/:/g, '');
  if (isLike) {
    const bodyGrad = `om-like-body-${uid}`;
    const cuffGrad = `om-like-cuff-${uid}`;
    return (
      <svg viewBox="0 0 32 32" className="relative h-7 w-7" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={bodyGrad} x1="20%" y1="6%" x2="84%" y2="96%">
            <stop offset="0%" stopColor="#ffe4e8" />
            <stop offset="38%" stopColor="#ff6b75" />
            <stop offset="100%" stopColor="#d92638" />
          </linearGradient>
          <linearGradient id={cuffGrad} x1="15%" y1="8%" x2="88%" y2="94%">
            <stop offset="0%" stopColor="#fff0f2" stopOpacity="0.96" />
            <stop offset="55%" stopColor="#ff8a92" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#d43545" stopOpacity="0.94" />
          </linearGradient>
        </defs>
        <rect
          x="4.4"
          y="13.8"
          width="5.2"
          height="12.2"
          rx="2.4"
          fill={`url(#${cuffGrad})`}
          stroke="rgba(255,245,247,0.45)"
          strokeWidth="0.65"
        />
        <path
          d="M11.6 14.3L15.1 6.7C15.72 5.36 17.16 4.78 18.48 5.26C19.65 5.68 20.32 6.88 20.06 8.1L19.15 12.2H24.25C26.25 12.2 27.72 14.08 27.24 16.02L25.44 23.22C25.04 24.84 23.58 26 21.92 26H13.6C12.5 26 11.6 25.1 11.6 24V14.3Z"
          fill={`url(#${bodyGrad})`}
          stroke="rgba(255,245,247,0.45)"
          strokeWidth="0.65"
          strokeLinejoin="round"
        />
        <path
          d="M16.15 7.95C16.65 7.05 17.45 6.72 18.12 7.06"
          stroke="rgba(255,255,255,0.72)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M21.2 14.35H24.15"
          stroke="rgba(255,255,255,0.52)"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const heartGrad = `om-fav-heart-${uid}`;
  return (
    <svg viewBox="0 0 32 32" className="relative h-7 w-7" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={heartGrad} x1="18%" y1="8%" x2="84%" y2="95%">
          <stop offset="0%" stopColor="#ffe5e9" />
          <stop offset="36%" stopColor="#ff5f6b" />
          <stop offset="100%" stopColor="#d42034" />
        </linearGradient>
      </defs>
      <path
        d="M16 27.55C15.52 27.55 15.05 27.37 14.67 27.03C8.1 21.42 4 17.45 4 12.12C4 8.05 7.12 5.05 10.95 5.05C13.16 5.05 15 6.12 16 7.6C17 6.12 18.84 5.05 21.05 5.05C24.88 5.05 28 8.05 28 12.12C28 17.45 23.9 21.42 17.33 27.03C16.95 27.37 16.48 27.55 16 27.55Z"
        fill={`url(#${heartGrad})`}
        stroke="rgba(255,245,247,0.48)"
        strokeWidth="0.7"
        strokeLinejoin="round"
      />
      <path
        d="M9.35 8.95C7.88 9.68 7.22 11.18 7.46 12.75"
        stroke="rgba(255,255,255,0.74)"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="11.35" cy="8.15" r="0.88" fill="rgba(255,255,255,0.62)" />
    </svg>
  );
}

function sameStringArray(a?: string[], b?: string[]): boolean {
  if (a === b) return true;
  const lenA = a?.length ?? 0;
  const lenB = b?.length ?? 0;
  if (lenA !== lenB) return false;
  if (lenA === 0) return true;
  for (let i = 0; i < lenA; i += 1) {
    if (a![i] !== b![i]) return false;
  }
  return true;
}

function QueueRow({
  song,
  songKey,
  index,
  isFirstVisualRow = false,
  memberTier,
  mySocketId,
  nickname,
  canControlPlayback,
  memberJumpEnabled = false,
  dislikeSkipThreshold = 5,
  canReorder = false,
  likeOrderScope = 'queue',
  isDragOver = false,
  rowRef,
  onLike,
  onDislike,
  onShare,
  onJump,
  onRemove,
  onBan,
  onArtistClick,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  hasSourceError = false,
  hasCrossSource = false,
  crossSourceFrom,
  isFavorited = false,
  favoriteCategory = '',
  favoriteCategories = EMPTY_CATEGORIES,
  pureMode,
  lazyCover = false,
  onToggleFavorite,
  onSelectFavoriteCategory,
}: Props) {
  const activePulse = useQueuePulseStore((state) => pureMode
    ? null
    : state.byQueueId[song.queueId] ?? state.bySongKey[songKey] ?? null);
  const myUserId = mySocketId || getClientId();
  const isMine = !song.isCurrent && Boolean(myUserId && (
    song.requestedById === myUserId
    || (!song.requestedById && song.requestedBy === nickname)
  ));
  const songLikes = song.isCurrent ? song.currentLikedByIds : song.likedByIds;
  const likedByIds = Array.isArray(songLikes) ? songLikes : [];
  const likeCount = likedByIds.length;
  const likedByMe = Boolean(myUserId && likedByIds.includes(myUserId));
  const dislikedByIds = Array.isArray(song.dislikedByIds) ? song.dislikedByIds : [];
  const dislikeCount = dislikedByIds.length;
  const dislikedByMe = Boolean(myUserId && dislikedByIds.includes(myUserId));
  const canLike = !isMine;
  const canJump = !song.isCurrent && (canControlPlayback || (isMine && memberJumpEnabled));
  const canRemove = !song.isCurrent && (canControlPlayback || isMine);
  const isAdminPriority = Boolean(song.ownerPriority && song.priorityBy);
  const isOwnerPriority = Boolean(song.ownerPriority && !song.priorityBy);
  const priorityClass = isAdminPriority ? 'om-queue-row-admin' : isOwnerPriority ? 'om-queue-row-owner' : '';
  const allowDrag = canReorder && !song.isCurrent;
  const rowContainerRef = useRef<HTMLDivElement>(null);
  const likeAnchorRef = useRef<HTMLElement | null>(null);
  const favoriteAnchorRef = useRef<HTMLButtonElement>(null);
  const pulseOverlayRef = useRef<HTMLDivElement>(null);
  const lastCascadedSeqRef = useRef<number | undefined>(undefined);
  const setLikeAnchorRef = useCallback((anchor: HTMLElement | null) => {
    likeAnchorRef.current = anchor;
  }, []);
  // 虚拟列表 DOM 槽位复用或首次挂载到新歌曲时跳过已经发生的脉冲
  const pulseBaselineRef = useRef<{ queueId: string; seq: number | undefined }>({
    queueId: song.queueId,
    seq: activePulse?.seq,
  });
  if (pulseBaselineRef.current.queueId !== song.queueId) {
    pulseBaselineRef.current = { queueId: song.queueId, seq: activePulse?.seq };
  }
  const isLikePulse = activePulse?.kind === 'like';
  // 首次收到点赞时，只读计数可能要等后续队列快照才出现
  const pulseSeq = activePulse && activePulse.seq !== pulseBaselineRef.current.seq && (!isLikePulse || canLike || likeCount > 0)
    ? activePulse.seq
    : undefined;
  const anchorLikeCount = isLikePulse ? likeCount : undefined;

  useLayoutEffect(() => {
    if (pulseSeq === undefined || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const row = rowContainerRef.current;
    const anchor = isLikePulse ? likeAnchorRef.current : favoriteAnchorRef.current;
    const overlay = pulseOverlayRef.current;
    if (!row || !anchor || !overlay) return;

    const rowRect = row.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    if (!rowRect.width || !rowRect.height || !anchorRect.width || !anchorRect.height) return;
    // 整行果冻缩放期间换算回未缩放局部坐标，保证计数刷新重测仍有零偏移
    const rowWidth = row.offsetWidth || rowRect.width;
    const rowHeight = row.offsetHeight || rowRect.height;
    const scaleX = rowWidth > 0 ? rowRect.width / rowWidth : 1;
    const scaleY = rowHeight > 0 ? rowRect.height / rowHeight : 1;
    const originX = (anchorRect.left - rowRect.left + anchorRect.width / 2) / scaleX;
    const originY = (anchorRect.top - rowRect.top + anchorRect.height / 2) / scaleY;
    const maxRadius = Math.hypot(
      Math.max(originX, rowWidth - originX),
      Math.max(originY, rowHeight - originY),
    );

    overlay.style.setProperty('--queue-like-origin-x', `${originX}px`);
    overlay.style.setProperty('--queue-like-origin-y', `${originY}px`);
    overlay.style.setProperty('--queue-like-diameter', `${Math.ceil(maxRadius * 2)}px`);
    overlay.hidden = false;

    if (lastCascadedSeqRef.current !== pulseSeq) {
      lastCascadedSeqRef.current = pulseSeq;
      triggerNeighborJellyCascade(row);
    }
  }, [pulseSeq, isLikePulse, anchorLikeCount]);

  const [categoryPickerForId, setCategoryPickerForId] = useState<string | null>(null);
  const categoryPickerOpen = categoryPickerForId === song.queueId;
  const categoryPickerRootRef = useRef<HTMLDivElement>(null);
  const [categorySavingForId, setCategorySavingForId] = useState<string | null>(null);
  const categorySaving = categorySavingForId === song.queueId;
  const [dislikeNod, setDislikeNod] = useState<{ id: string; seq: number }>({ id: '', seq: 0 });
  const [zapState, setZapState] = useState<{ id: string; seq: number }>({ id: '', seq: 0 });
  const dislikeNodSeq = dislikeNod.id === song.queueId ? dislikeNod.seq : 0;
  const zapSeq = zapState.id === song.queueId ? zapState.seq : 0;
  const nearDislikeThreshold = !pureMode && dislikeSkipThreshold > 1 && dislikeCount > 0 && dislikeCount >= dislikeSkipThreshold - 1;

  // 槽位切换到其他歌曲时主动收起旧分类弹层，防止滚回原歌曲时幽灵般重新弹出
  useEffect(() => {
    setCategoryPickerForId((cur) => (cur && cur !== song.queueId ? null : cur));
  }, [song.queueId]);

  useEffect(() => {
    if (!categoryPickerOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!categoryPickerRootRef.current?.contains(target) && !(target instanceof Element && target.closest('[role="listbox"]'))) setCategoryPickerForId(null);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
  }, [categoryPickerOpen]);

  const handleFavoriteDoubleClick = useCallback(() => {
    setCategoryPickerForId(song.queueId);
  }, [song.queueId]);

  const handleCategoryChange = useCallback(async (category: string) => {
    if (categorySaving || !onSelectFavoriteCategory) return;
    const capturedQueueId = song.queueId;
    const capturedSong = song;
    setCategorySavingForId(capturedQueueId);
    try {
      await onSelectFavoriteCategory(capturedSong, category);
      setCategoryPickerForId((cur) => (cur === capturedQueueId ? null : cur));
    } finally {
      setCategorySavingForId((cur) => (cur === capturedQueueId ? null : cur));
    }
  }, [categorySaving, onSelectFavoriteCategory, song]);

  const dragProps = allowDrag
    ? {
        draggable: true,
        onDragStart: (e: React.DragEvent) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', song.queueId);
          const el = e.currentTarget as HTMLElement;
          // 让 ghost 清晰可见：同步设置亮背景，浏览器在此帧截取 ghost
          el.style.background = 'rgba(30, 41, 59, 0.98)';
          el.style.boxShadow = '0 4px 24px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.1)';
          el.style.opacity = '1';
          requestAnimationFrame(() => {
            // 原位变淡
            el.style.opacity = '0.4';
            el.style.background = '';
            el.style.boxShadow = '';
          });
          onDragStart?.(song.queueId);
        },
        onDragEnd: (e: React.DragEvent) => {
          const el = e.currentTarget as HTMLElement;
          el.style.opacity = '';
          el.style.background = '';
          el.style.boxShadow = '';
          onDragEnd?.();
        },
      }
    : {};

  const likePulseSeq = isLikePulse ? pulseSeq : undefined;
  const likeIcon = (
    <span key={likePulseSeq} className={`inline-flex items-center justify-center${likePulseSeq !== undefined ? ' om-queue-like-icon' : ''}`}>
      <ThumbsUp className="om-ico om-ico--thumb-up h-3.5 w-3.5" />
    </span>
  );

  const rowInner = (
    <>
      {allowDrag ? (
        <span className="flex w-5 flex-shrink-0 cursor-grab items-center justify-center text-white/30 transition-colors active:cursor-grabbing group-hover:text-white/65 hover:text-white/90">
          <GripVertical className="h-4 w-4" />
        </span>
      ) : (
        <span className="w-5 text-center text-[11px] font-medium tabular-nums text-white/38 flex-shrink-0">
          {song.isCurrent ? (
            <span className="inline-flex h-3.5 items-end justify-center gap-[2.5px]" aria-hidden="true">
              <span className="om-eq-bar h-3 w-[2.5px] rounded-full bg-netease-red" style={{ animationDelay: '0ms' }} />
              <span className="om-eq-bar h-3.5 w-[2.5px] rounded-full bg-netease-red" style={{ animationDelay: '220ms' }} />
              <span className="om-eq-bar h-2.5 w-[2.5px] rounded-full bg-netease-red" style={{ animationDelay: '440ms' }} />
            </span>
          ) : (
            index
          )}
        </span>
      )}
      <SongCover
        song={song}
        size="tiny"
        lazy={lazyCover}
        className={`h-11 w-11 flex-shrink-0 rounded-lg bg-netease-card object-cover ring-1 ${
          song.isCurrent
            ? 'ring-white/20 shadow-md shadow-black/40'
            : 'ring-white/[0.08] shadow-sm shadow-black/25'
        }`}
      />
      <div className="flex-1 min-w-0 self-stretch flex flex-col justify-center gap-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <QueueText
            text={song.name}
            as="p"
            className={`min-w-0 flex-1 text-sm leading-5 truncate ${
              song.isCurrent ? 'text-white font-semibold' : 'text-white/92 font-medium'
            }`}
          />
          {hasSourceError && (
            <QueueTip content="音源异常，即将跳过">
              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium leading-tight text-red-400 max-w-[9rem] sm:max-w-none">
                <AlertTriangle className="h-3 w-3 flex-shrink-0" />
                <span className="truncate sm:whitespace-nowrap">源异常</span>
              </span>
            </QueueTip>
          )}
          {!hasSourceError && hasCrossSource && (
            <QueueTip content={formatCrossSourceTip(song.source, crossSourceFrom)}>
              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium leading-tight text-amber-300/95 max-w-[9rem] sm:max-w-none">
                <Shuffle className="h-3 w-3 flex-shrink-0" />
                <span className="truncate sm:whitespace-nowrap">跨源取链</span>
              </span>
            </QueueTip>
          )}
          {isOwnerPriority && !memberTier && <RoleBadge role="owner" />}
          {isAdminPriority && !memberTier && (
            <QueueText
              text={song.priorityBy!}
              as="span"
              className="om-queue-admin-pill flex-shrink-0 max-w-[5rem] rounded-full px-1.5 py-0 text-[9px] font-medium leading-4 truncate"
            />
          )}
          {memberTier && <MemberTierBadge tier={memberTier} />}
          {memberTier && isOwnerPriority && <RoleBadge role="owner" variant="icon" />}
          {memberTier && isAdminPriority && (
            <QueueText
              text={song.priorityBy!}
              as="span"
              className="om-queue-admin-pill flex-shrink-0 max-w-[5rem] rounded-full px-1.5 py-0 text-[9px] font-medium leading-4 truncate"
            />
          )}
          <div ref={categoryPickerRootRef} className="relative flex flex-shrink-0 items-center">
            <FavoriteButton
              song={song}
              favorited={isFavorited}
              onToggle={onToggleFavorite}
              buttonRef={favoriteAnchorRef}
              pulseSeq={isLikePulse ? undefined : pulseSeq}
              className="h-7 w-7 text-white/55 hover:bg-rose-400/12 hover:text-rose-300"
              iconClassName="w-3.5 h-3.5"
              useQueueTip
              onDoubleClick={handleFavoriteDoubleClick}
            />
            {categoryPickerOpen && (
              <div className="absolute right-0 top-full z-40 mt-1 w-32">
                <FavoriteCategorySelect
                  value={favoriteCategory}
                  categories={favoriteCategories}
                  songName={song.name}
                  disabled={categorySaving}
                  openOnMount
                  onChange={(category) => { void handleCategoryChange(category); }}
                />
              </div>
            )}
          </div>
          {onShare && (
            <QueueTip content="分享">
              <button
                type="button"
                onClick={() => onShare(song)}
                className="om-press om-ico-btn rounded-full p-1.5 text-white/55 hover:bg-sky-400/14 hover:text-sky-300 sm:opacity-45 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                aria-label="分享到聊天"
              >
                <Share2 className="om-ico om-ico--share h-3.5 w-3.5" />
              </button>
            </QueueTip>
          )}
          {song.isCurrent && (
            <QueueTip content={likedByMe ? '取消点赞' : '点赞'}>
              <button
                ref={setLikeAnchorRef}
                type="button"
                onClick={() => onLike(song.queueId)}
                aria-label={likedByMe ? '取消点赞' : '点赞'}
                aria-pressed={likedByMe}
                className={`om-press om-ico-btn flex min-w-8 items-center justify-center gap-0.5 rounded-full px-1.5 py-1 text-[11px] tabular-nums ${likedByMe ? 'bg-netease-red/[0.18] text-netease-red' : 'text-white/60 hover:bg-white/[0.1] hover:text-white'}`}
              >
                {likeIcon}
                <RollingNumber value={likeCount} resetKey={song.queueId} />
              </button>
            </QueueTip>
          )}
          {song.isCurrent && onDislike && (
            <QueueTip content={dislikedByMe
              ? `取消踩（${dislikeCount}/${dislikeSkipThreshold}）`
              : `踩歌（${dislikeCount}/${dislikeSkipThreshold}）`}>
              <button
                type="button"
                onClick={() => {
                  if (!pureMode && !dislikedByMe) {
                    setDislikeNod((prev) => ({ id: song.queueId, seq: prev.id === song.queueId ? prev.seq + 1 : 1 }));
                  }
                  onDislike();
                }}
                className={`om-press om-ico-btn flex min-w-7 items-center justify-center gap-0.5 rounded-full px-1.5 py-1 text-[11px] tabular-nums ${
                  dislikedByMe
                    ? 'bg-netease-red/18 text-netease-red'
                    : nearDislikeThreshold
                      ? 'bg-amber-400/16 text-amber-300 opacity-100'
                      : 'text-white/55 hover:bg-white/[0.1] hover:text-white sm:opacity-55 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
                } ${nearDislikeThreshold ? 'om-dislike-warn' : ''}`}
                aria-label="踩歌"
              >
                <span key={dislikeNodSeq} className={dislikeNodSeq > 0 ? 'om-dislike-nod' : 'inline-flex items-center justify-center'}>
                  <ThumbsDown className="om-ico om-ico--thumb-down h-3.5 w-3.5" />
                </span>
                {dislikeCount > 0 && <RollingNumber value={dislikeCount} resetKey={song.queueId} />}
              </button>
            </QueueTip>
          )}
          {!song.isCurrent && (
            <div className="flex flex-shrink-0 items-center gap-0.5">
              {canLike && (
                <QueueTip content={likedByMe ? '取消点赞' : (
                  likeOrderScope === 'requester' || likeOrderScope === 'queue' ? '点赞提序' : '点赞'
                )}>
                  <button
                    ref={setLikeAnchorRef}
                    type="button"
                    onClick={() => onLike(song.queueId)}
                    className={`om-press om-ico-btn flex min-w-8 items-center justify-center gap-0.5 rounded-full px-1.5 py-1 text-[11px] tabular-nums ${
                      likedByMe
                        ? 'bg-netease-red/[0.18] text-netease-red'
                        : 'text-white/[0.58] hover:bg-white/[0.1] hover:text-white'
                    }`}
                    aria-label={likedByMe ? '取消点赞' : '点赞'}
                  >
                    {likeIcon}
                    {likeCount > 0 && <RollingNumber value={likeCount} resetKey={song.queueId} />}
                  </button>
                </QueueTip>
              )}
              {!canLike && likeCount > 0 && (
                <span ref={setLikeAnchorRef} className="flex min-w-8 items-center justify-center gap-0.5 px-1.5 py-1 text-[11px] tabular-nums text-white/50">
                  {likeIcon}
                  <RollingNumber value={likeCount} resetKey={song.queueId} />
                </span>
              )}
              {canJump && (
                <QueueTip content={canControlPlayback ? '插队' : '插队到下一首'}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!pureMode) {
                        setZapState((prev) => ({ id: song.queueId, seq: prev.id === song.queueId ? prev.seq + 1 : 1 }));
                      }
                      onJump(song.queueId);
                    }}
                    className="om-press om-ico-btn rounded-full p-1.5 text-amber-400/80 hover:bg-amber-400/[0.14] hover:text-amber-300 sm:opacity-45 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    aria-label="插队"
                  >
                    <span key={zapSeq} className={zapSeq > 0 ? 'om-zap-jolt' : 'inline-flex items-center justify-center'}>
                      <Zap className="om-ico om-ico--zap h-3.5 w-3.5" />
                    </span>
                  </button>
                </QueueTip>
              )}
              {canRemove && (
                <QueueTip content={canControlPlayback && !isMine ? '移除' : '取消点歌'}>
                  <button
                    type="button"
                    onClick={() => onRemove(song.queueId)}
                    className="om-press om-ico-btn rounded-full p-1.5 text-white/55 hover:bg-netease-red/14 hover:text-netease-red sm:opacity-45 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    aria-label="删除"
                  >
                    <Trash2 className="om-ico om-ico--trash h-3.5 w-3.5" />
                  </button>
                </QueueTip>
              )}
              {canControlPlayback && !song.isCurrent && (
                <QueueTip content="禁播">
                  <button
                    type="button"
                    onClick={() => onBan(song)}
                    className="om-press om-ico-btn rounded-full p-1.5 text-white/55 hover:bg-amber-400/14 hover:text-amber-300 sm:opacity-45 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                    aria-label="禁播"
                  >
                    <Ban className="om-ico om-ico--ban h-3.5 w-3.5" />
                  </button>
                </QueueTip>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 text-[11px] leading-4 text-netease-muted min-w-0">
          {onArtistClick ? (
            <QueueTip content={`搜 ${song.artist}`}>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onArtistClick(song.artist);
                }}
                className="min-w-0 truncate text-left transition-colors hover:text-white hover:underline focus:outline-none focus-visible:text-white focus-visible:underline"
              >
                {song.artist}
              </button>
            </QueueTip>
          ) : (
            <QueueText text={song.artist} className="min-w-0 truncate" />
          )}
          {song.blendLabel ? (
            <QueueText
              text={song.blendLabel}
              className="min-w-0 truncate text-white/55"
            />
          ) : !song.isCurrent && song.requestedBy ? (
            <QueueText
              text={`${song.requestedBy}点的歌`}
              className="min-w-0 truncate text-netease-muted/65"
            />
          ) : null}
        </div>
      </div>
    </>
  );

  const dropHandlers = canReorder
    ? {
        onDragOver: (e: React.DragEvent) => {
          if (song.isCurrent) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          onDragOver?.(song.queueId, e);
        },
        onDrop: (e: React.DragEvent) => {
          if (song.isCurrent) return;
          e.preventDefault();
          onDrop?.(song.queueId);
        },
      }
    : {};

  const dragCursor = allowDrag ? 'cursor-grab active:cursor-grabbing' : '';

  const dropIndicator = isDragOver && (
    <div
      aria-hidden="true"
      className="om-drop-line pointer-events-none absolute -top-[3px] left-2 right-2 z-20 flex items-center"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-netease-red shadow-[0_0_8px_rgb(var(--om-accent-rgb)/0.95)]" />
      <span className="h-[2px] flex-1 bg-gradient-to-r from-netease-red via-amber-300 to-netease-red shadow-[0_0_8px_rgb(var(--om-accent-rgb)/0.85)]" />
      <span className="h-1.5 w-1.5 rounded-full bg-netease-red shadow-[0_0_8px_rgb(var(--om-accent-rgb)/0.95)]" />
    </div>
  );

  const rowJellyClass = pulseSeq !== undefined
    ? `${pulseSeq % 2 === 0 ? ' om-queue-row-jelly-a' : ' om-queue-row-jelly-b'}${isFirstVisualRow ? ' om-queue-row-jelly--top' : ''}`
    : '';

  const pulseOverlay = pulseSeq !== undefined && (
    <div
      key={pulseSeq}
      ref={pulseOverlayRef}
      hidden
      aria-hidden="true"
      className="om-queue-like-pulse pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-xl"
    >
      <div className="om-queue-jelly-surface pointer-events-none absolute inset-0 rounded-xl" />
      <div className="om-queue-like-ring om-queue-like-ring--local" />
      <div className="om-queue-like-ring om-queue-like-ring--wave" />
      <div className="om-queue-like-ring om-queue-like-ring--trail" />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="om-queue-pulse-center relative inline-flex items-center justify-center">
          <span className="om-queue-pulse-aura pointer-events-none absolute" />
          <QueuePulseCenterIcon isLike={isLikePulse} />
        </span>
      </div>
    </div>
  );

  if (memberTier) {
    const memberInnerClassName = song.isCurrent ? 'bg-netease-red/[0.12]' : '';
    return (
      <div ref={rowContainerRef} className={`relative${rowJellyClass}`} {...dropHandlers}>
        {dropIndicator}
        {pulseOverlay}
        <MemberQueueFrame
          variant="queue"
          tier={memberTier}
          className={priorityClass}
          innerClassName={memberInnerClassName}
        >
          <div
            ref={rowRef}
            className={`group flex items-center gap-2.5 px-2.5 py-2 transition-[background-color] duration-150 hover:bg-white/[0.055] ${dragCursor}`}
            style={{ minHeight: QUEUE_ROW_HEIGHT }}
            {...dragProps}
          >
            {rowInner}
          </div>
        </MemberQueueFrame>
      </div>
    );
  }

  return (
    <div ref={rowContainerRef} className={`relative${rowJellyClass}`} {...dropHandlers}>
      {dropIndicator}
      {pulseOverlay}
      <div
        ref={rowRef}
        className={`group flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-[background-color,border-color,transform] duration-150 ${dragCursor} ${
          isDragOver ? 'translate-y-[2px]' : ''
        } ${
          priorityClass || (song.isCurrent
            ? 'om-queue-row-current'
            : 'border-transparent bg-white/[0.024] hover:border-white/[0.075] hover:bg-white/[0.06]')
        }`}
        style={{ minHeight: QUEUE_ROW_HEIGHT }}
        {...dragProps}
      >
        {rowInner}
      </div>
    </div>
  );
}

export const areQueueRowPropsEqual = (prev: Props, next: Props) => (
  prev.index === next.index
  && prev.isFirstVisualRow === next.isFirstVisualRow
  && prev.song.queueId === next.song.queueId
  && prev.song.id === next.song.id
  && prev.song.source === next.song.source
  && prev.song.name === next.song.name
  && prev.song.artist === next.song.artist
  && prev.song.pic === next.song.pic
  && prev.song.isCurrent === next.song.isCurrent
  && prev.song.requestedBy === next.song.requestedBy
  && prev.song.requestedById === next.song.requestedById
  && prev.song.ownerPriority === next.song.ownerPriority
  && prev.song.priorityBy === next.song.priorityBy
  && prev.song.blendLabel === next.song.blendLabel
  && prev.songKey === next.songKey
  && prev.pureMode === next.pureMode
  && prev.lazyCover === next.lazyCover
  && sameStringArray(prev.song.likedByIds, next.song.likedByIds)
  && sameStringArray(prev.song.currentLikedByIds, next.song.currentLikedByIds)
  && sameStringArray(prev.song.dislikedByIds, next.song.dislikedByIds)
  && prev.memberTier === next.memberTier
  && prev.mySocketId === next.mySocketId
  && prev.nickname === next.nickname
  && prev.canControlPlayback === next.canControlPlayback
  && prev.memberJumpEnabled === next.memberJumpEnabled
  && prev.dislikeSkipThreshold === next.dislikeSkipThreshold
  && prev.canReorder === next.canReorder
  && prev.likeOrderScope === next.likeOrderScope
  && prev.isDragOver === next.isDragOver
  && prev.hasSourceError === next.hasSourceError
  && prev.hasCrossSource === next.hasCrossSource
  && prev.crossSourceFrom === next.crossSourceFrom
  && prev.isFavorited === next.isFavorited
  && prev.favoriteCategory === next.favoriteCategory
  && prev.favoriteCategories === next.favoriteCategories
  && prev.onLike === next.onLike
  && prev.onDislike === next.onDislike
  && prev.onShare === next.onShare
  && prev.onJump === next.onJump
  && prev.onRemove === next.onRemove
  && prev.onBan === next.onBan
  && prev.onArtistClick === next.onArtistClick
  && prev.onDragStart === next.onDragStart
  && prev.onDragOver === next.onDragOver
  && prev.onDrop === next.onDrop
  && prev.onDragEnd === next.onDragEnd
  && prev.onToggleFavorite === next.onToggleFavorite
  && prev.onSelectFavoriteCategory === next.onSelectFavoriteCategory
);

export default memo(QueueRow, areQueueRowPropsEqual);
