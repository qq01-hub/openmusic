import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Share2, Shuffle, ThumbsDown, ThumbsUp } from 'lucide-react';
import { getClientId } from '../../lib/clientId';
import { getDisplayInitial } from '../../lib/displayInitial';
import { resolveRoomAvatarUrl } from '../../lib/avatarImage';
import { formatCrossSourceTip } from '../../lib/sourceLabels';
import { readLocalPlaybackTime, useSmoothPlaybackTimeEffect } from '../../hooks/useSmoothPlaybackTime';
import { clampPlaybackTime, useTrackDuration } from '../../hooks/useTrackDuration';
import { useQueuePulseStore } from '../../stores/queuePulseStore';
import { useRoomStore } from '../../stores/roomStore';
import type { MusicSource, QueueItem, RoomMemberTier, Song } from '../../types';
import FavoriteButton from '../FavoriteButton';
import FavoriteCategorySelect from '../FavoriteCategorySelect';
import MemberQueueFrame from '../MemberQueueFrame';
import MemberTierBadge from '../MemberTierBadge';
import RoleBadge from '../RoleBadge';
import RollingNumber from '../RollingNumber';
import SongCover from '../SongCover';
import QueueText from './QueueText';
import QueueTip from './QueueTip';

type QueueRowSong = QueueItem & { isCurrent: boolean };

interface Props {
  song: QueueRowSong;
  songKey: string;
  memberTier?: RoomMemberTier;
  mySocketId: string | null;
  dislikeSkipThreshold?: number;
  onLike: (queueId: string) => void;
  onDislike?: () => void;
  onShare?: (song: QueueRowSong) => void;
  onArtistClick?: (artist: string) => void;
  hasSourceError?: boolean;
  hasCrossSource?: boolean;
  crossSourceFrom?: MusicSource;
  isFavorited?: boolean;
  favoriteCategory?: string;
  favoriteCategories?: string[];
  pureMode: boolean;
  onToggleFavorite?: (song: Song) => Promise<{ success: boolean; error?: string }>;
  onSelectFavoriteCategory?: (song: QueueRowSong, category: string) => Promise<void>;
}

const EMPTY_CATEGORIES: string[] = [];

function HeroPulseCenterIcon({ isLike }: { isLike: boolean }) {
  const uid = useId().replace(/:/g, '');
  if (isLike) {
    const bodyGrad = `om-hero-like-${uid}`;
    return (
      <svg viewBox="0 0 32 32" className="relative h-7 w-7" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={bodyGrad} x1="20%" y1="6%" x2="84%" y2="96%">
            <stop offset="0%" stopColor="#ffe4e8" />
            <stop offset="38%" stopColor="#ff6b75" />
            <stop offset="100%" stopColor="#d92638" />
          </linearGradient>
        </defs>
        <rect x="4.4" y="13.8" width="5.2" height="12.2" rx="2.4" fill={`url(#${bodyGrad})`} stroke="rgba(255,245,247,0.45)" strokeWidth="0.65" />
        <path
          d="M11.6 14.3L15.1 6.7C15.72 5.36 17.16 4.78 18.48 5.26C19.65 5.68 20.32 6.88 20.06 8.1L19.15 12.2H24.25C26.25 12.2 27.72 14.08 27.24 16.02L25.44 23.22C25.04 24.84 23.58 26 21.92 26H13.6C12.5 26 11.6 25.1 11.6 24V14.3Z"
          fill={`url(#${bodyGrad})`}
          stroke="rgba(255,245,247,0.45)"
          strokeWidth="0.65"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  const heartGrad = `om-hero-fav-${uid}`;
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
    </svg>
  );
}

/** 底缘 2px 流光进度丝（贴齐卡片左右边缘，由外层圆角自然裁切；零 React 重渲染直写单个节点的 GPU scaleX） */
const QueueHeroProgressThread = memo(function QueueHeroProgressThread({ song }: { song: QueueItem }) {
  const duration = useTrackDuration(song);
  const fillRef = useRef<HTMLDivElement>(null);
  const lastRatioRef = useRef(-1);

  const applyTime = (currentTime: number) => {
    const el = fillRef.current;
    if (!el) return;
    const clamped = clampPlaybackTime(currentTime, duration);
    const ratio = duration > 0 ? Math.min(1, Math.max(0, clamped / duration)) : 0;
    const quantized = Math.round(ratio * 2000) / 2000;
    if (quantized === lastRatioRef.current) return;
    lastRatioRef.current = quantized;
    el.style.transform = `scaleX(${quantized})`;
  };

  useSmoothPlaybackTimeEffect(applyTime);

  useEffect(() => {
    applyTime(readLocalPlaybackTime(song));
  }, [duration, song.queueId, song.id, song.source]);

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-white/[0.08] [contain:strict]" aria-hidden="true">
      <div
        ref={fillRef}
        className="h-full w-full origin-left bg-netease-red will-change-transform shadow-[0_0_8px_rgb(var(--om-accent-rgb)/0.65)]"
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
});

function QueueCurrentHeroCard({
  song,
  songKey,
  memberTier,
  mySocketId,
  dislikeSkipThreshold = 5,
  onLike,
  onDislike,
  onShare,
  onArtistClick,
  hasSourceError = false,
  hasCrossSource = false,
  crossSourceFrom,
  isFavorited = false,
  favoriteCategory = '',
  favoriteCategories = EMPTY_CATEGORIES,
  pureMode,
  onToggleFavorite,
  onSelectFavoriteCategory,
}: Props) {
  const isPlaying = useRoomStore((s) => s.room?.isPlaying ?? false);
  const myAvatarUrl = useRoomStore((s) => s.avatar_url);
  const roomAvatarUrl = useRoomStore((s) => (
    song.requestedById ? s.room?.userAvatarUrls?.[song.requestedById] : undefined
  ));
  const activePulse = useQueuePulseStore((state) => (
    pureMode ? null : state.byQueueId[song.queueId] ?? state.bySongKey[songKey] ?? null
  ));

  const myUserId = mySocketId || getClientId();
  const likedByIds = Array.isArray(song.currentLikedByIds) ? song.currentLikedByIds : [];
  const likeCount = likedByIds.length;
  const likedByMe = Boolean(myUserId && likedByIds.includes(myUserId));
  const dislikedByIds = Array.isArray(song.dislikedByIds) ? song.dislikedByIds : [];
  const dislikeCount = dislikedByIds.length;
  const dislikedByMe = Boolean(myUserId && dislikedByIds.includes(myUserId));
  const isAdminPriority = Boolean(song.ownerPriority && song.priorityBy);
  const isOwnerPriority = Boolean(song.ownerPriority && !song.priorityBy);
  const priorityClass = isAdminPriority ? 'om-queue-row-admin' : isOwnerPriority ? 'om-queue-row-owner' : '';

  const rowContainerRef = useRef<HTMLDivElement>(null);
  const likeAnchorRef = useRef<HTMLButtonElement>(null);
  const favoriteAnchorRef = useRef<HTMLButtonElement>(null);
  const pulseOverlayRef = useRef<HTMLDivElement>(null);
  const pulseSeqAtMount = useRef(activePulse?.seq);
  const isLikePulse = activePulse?.kind === 'like';
  const pulseSeq = activePulse && activePulse.seq !== pulseSeqAtMount.current
    ? activePulse.seq
    : undefined;

  useLayoutEffect(() => {
    if (pulseSeq === undefined || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const row = rowContainerRef.current;
    const anchor = isLikePulse ? likeAnchorRef.current : favoriteAnchorRef.current;
    const overlay = pulseOverlayRef.current;
    if (!row || !anchor || !overlay) return;

    const rowRect = row.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    if (!rowRect.width || !rowRect.height || !anchorRect.width || !anchorRect.height) return;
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
  }, [pulseSeq, isLikePulse, likeCount]);

  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const categoryPickerRootRef = useRef<HTMLDivElement>(null);
  const [categorySaving, setCategorySaving] = useState(false);
  const [dislikeNodSeq, setDislikeNodSeq] = useState(0);
  const nearDislikeThreshold = !pureMode && dislikeSkipThreshold > 1 && dislikeCount > 0 && dislikeCount >= dislikeSkipThreshold - 1;

  useEffect(() => {
    if (!categoryPickerOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!categoryPickerRootRef.current?.contains(target) && !(target instanceof Element && target.closest('[role="listbox"]'))) {
        setCategoryPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
  }, [categoryPickerOpen]);

  const handleFavoriteDoubleClick = useCallback(() => {
    setCategoryPickerOpen(true);
  }, []);

  const handleCategoryChange = useCallback(async (category: string) => {
    if (categorySaving || !onSelectFavoriteCategory) return;
    setCategorySaving(true);
    try {
      await onSelectFavoriteCategory(song, category);
      setCategoryPickerOpen(false);
    } finally {
      setCategorySaving(false);
    }
  }, [categorySaving, onSelectFavoriteCategory, song]);

  const isRequesterMe = Boolean(myUserId && song.requestedById && song.requestedById === myUserId);
  const requesterAvatarUrl = song.requestedBy
    ? resolveRoomAvatarUrl(isRequesterMe ? myAvatarUrl : undefined, roomAvatarUrl)
    : '';

  const likePulseSeq = isLikePulse ? pulseSeq : undefined;
  const likeIcon = (
    <span key={likePulseSeq} className={`inline-flex items-center justify-center${likePulseSeq !== undefined ? ' om-queue-like-icon' : ''}`}>
      <ThumbsUp className="om-ico om-ico--thumb-up h-3.5 w-3.5" />
    </span>
  );

  const cardInner = (
    <>
      <div className="relative flex-shrink-0">
        {!pureMode && (
          <span
            key={pulseSeq}
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-1.5 rounded-2xl bg-netease-red/35 blur-xl transition-opacity duration-500 ${
              pulseSeq !== undefined ? 'om-hero-aura-pulse' : 'opacity-40'
            }`}
          />
        )}
        <SongCover
          song={song}
          size="thumb"
          eager
          lazy={false}
          className="relative h-14 w-14 flex-shrink-0 rounded-xl bg-netease-card object-cover shadow-lg shadow-black/45 ring-1 ring-white/[0.16] sm:h-[58px] sm:w-[58px]"
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 self-stretch">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="inline-flex h-3.5 flex-shrink-0 items-end justify-center gap-[2.5px]" aria-hidden="true">
            <span
              className="om-eq-bar h-3 w-[2.5px] rounded-full bg-netease-red"
              style={{ animationDelay: '0ms', animationPlayState: isPlaying ? 'running' : 'paused' }}
            />
            <span
              className="om-eq-bar h-3.5 w-[2.5px] rounded-full bg-netease-red"
              style={{ animationDelay: '220ms', animationPlayState: isPlaying ? 'running' : 'paused' }}
            />
            <span
              className="om-eq-bar h-2.5 w-[2.5px] rounded-full bg-netease-red"
              style={{ animationDelay: '440ms', animationPlayState: isPlaying ? 'running' : 'paused' }}
            />
          </span>

          <QueueText
            text={song.name}
            as="p"
            className="min-w-0 flex-1 truncate text-sm font-medium leading-5 tracking-tight text-white sm:text-base sm:font-semibold"
          />

          {hasSourceError && (
            <QueueTip content="音源异常，即将跳过">
              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-[9px] font-medium leading-tight text-red-300 sm:text-[10px]">
                <AlertTriangle className="h-3 w-3 flex-shrink-0" />
                <span className="truncate sm:whitespace-nowrap">源异常</span>
              </span>
            </QueueTip>
          )}
          {!hasSourceError && hasCrossSource && (
            <QueueTip content={formatCrossSourceTip(song.source, crossSourceFrom)}>
              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-md border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 text-[9px] font-medium leading-tight text-amber-300/95 sm:text-[10px]">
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
              className="om-queue-admin-pill max-w-[5rem] flex-shrink-0 truncate rounded-full px-1.5 py-0 text-[9px] font-medium leading-4"
            />
          )}
          {memberTier && <MemberTierBadge tier={memberTier} />}
          {memberTier && isOwnerPriority && <RoleBadge role="owner" variant="icon" />}
          {memberTier && isAdminPriority && (
            <QueueText
              text={song.priorityBy!}
              as="span"
              className="om-queue-admin-pill max-w-[5rem] flex-shrink-0 truncate rounded-full px-1.5 py-0 text-[9px] font-medium leading-4"
            />
          )}

          <div ref={categoryPickerRootRef} className="relative flex flex-shrink-0 items-center">
            <FavoriteButton
              song={song}
              favorited={isFavorited}
              onToggle={onToggleFavorite}
              buttonRef={favoriteAnchorRef}
              pulseSeq={isLikePulse ? undefined : pulseSeq}
              className="h-7 w-7 text-white/65 hover:bg-rose-400/14 hover:text-rose-300"
              iconClassName="h-3.5 w-3.5"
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
                className="om-press om-ico-btn rounded-full p-1.5 text-white/60 hover:bg-sky-400/14 hover:text-sky-300"
                aria-label="分享到聊天"
              >
                <Share2 className="om-ico om-ico--share h-3.5 w-3.5" />
              </button>
            </QueueTip>
          )}

          <QueueTip content={likedByMe ? '取消点赞' : '点赞'}>
            <button
              ref={likeAnchorRef}
              type="button"
              onClick={() => onLike(song.queueId)}
              aria-label={likedByMe ? '取消点赞' : '点赞'}
              aria-pressed={likedByMe}
              className={`om-press om-ico-btn flex min-w-8 items-center justify-center gap-0.5 rounded-full px-1.5 py-1 text-[11px] tabular-nums ${
                likedByMe ? 'bg-netease-red/20 text-netease-red' : 'text-white/65 hover:bg-white/[0.1] hover:text-white'
              }`}
            >
              {likeIcon}
              <RollingNumber value={likeCount} />
            </button>
          </QueueTip>

          {onDislike && (
            <QueueTip content={dislikedByMe
              ? `取消踩（${dislikeCount}/${dislikeSkipThreshold}）`
              : `踩歌（${dislikeCount}/${dislikeSkipThreshold}）`}
            >
              <button
                type="button"
                onClick={() => {
                  if (!pureMode && !dislikedByMe) setDislikeNodSeq((s) => s + 1);
                  onDislike();
                }}
                className={`om-press om-ico-btn flex min-w-7 items-center justify-center gap-0.5 rounded-full px-1.5 py-1 text-[11px] tabular-nums ${
                  dislikedByMe
                    ? 'bg-netease-red/20 text-netease-red'
                    : nearDislikeThreshold
                      ? 'bg-amber-400/16 text-amber-300'
                      : 'text-white/60 hover:bg-white/[0.1] hover:text-white'
                } ${nearDislikeThreshold ? 'om-dislike-warn' : ''}`}
                aria-label="踩歌"
              >
                <span key={dislikeNodSeq} className={dislikeNodSeq > 0 ? 'om-dislike-nod' : 'inline-flex items-center justify-center'}>
                  <ThumbsDown className="om-ico om-ico--thumb-down h-3.5 w-3.5" />
                </span>
                {dislikeCount > 0 && <RollingNumber value={dislikeCount} />}
              </button>
            </QueueTip>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-1.5 text-xs leading-4 text-white/62">
          {onArtistClick ? (
            <QueueTip content={`搜 ${song.artist}`}>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onArtistClick(song.artist);
                }}
                className="min-w-0 truncate text-left font-medium text-white/75 transition-colors hover:text-white hover:underline focus:outline-none focus-visible:text-white focus-visible:underline"
              >
                {song.artist}
              </button>
            </QueueTip>
          ) : (
            <QueueText text={song.artist} className="min-w-0 truncate font-medium text-white/75" />
          )}

          <span className="shrink-0 text-white/25" aria-hidden="true">·</span>

          {song.blendLabel ? (
            <QueueText text={song.blendLabel} className="min-w-0 truncate text-white/58" />
          ) : song.requestedBy ? (
            <span className="inline-flex min-w-0 items-center gap-1 text-white/58">
              <span
                aria-hidden="true"
                className="inline-flex h-4 w-4 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/[0.12] text-[9px] font-semibold text-white/85 ring-1 ring-white/15"
              >
                {requesterAvatarUrl ? (
                  <img src={requesterAvatarUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  getDisplayInitial(song.requestedBy)
                )}
              </span>
              <span className="truncate">{song.requestedBy} 点的歌</span>
            </span>
          ) : (
            <span className="truncate text-white/45">漫游播放</span>
          )}
        </div>
      </div>

      {!pureMode && <QueueHeroProgressThread song={song} />}
    </>
  );

  const rowJellyClass = pulseSeq !== undefined
    ? `${pulseSeq % 2 === 0 ? ' om-queue-row-jelly-a' : ' om-queue-row-jelly-b'} om-queue-row-jelly--top`
    : '';

  const pulseOverlay = pulseSeq !== undefined && (
    <div
      key={pulseSeq}
      ref={pulseOverlayRef}
      hidden
      aria-hidden="true"
      className="om-queue-like-pulse pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-2xl"
    >
      <div className="om-queue-jelly-surface pointer-events-none absolute inset-0 rounded-2xl" />
      <div className="om-queue-like-ring om-queue-like-ring--local" />
      <div className="om-queue-like-ring om-queue-like-ring--wave" />
      <div className="om-queue-like-ring om-queue-like-ring--trail" />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="om-queue-pulse-center relative inline-flex items-center justify-center">
          <span className="om-queue-pulse-aura pointer-events-none absolute" />
          <HeroPulseCenterIcon isLike={isLikePulse} />
        </span>
      </div>
    </div>
  );

  if (memberTier) {
    return (
      <div ref={rowContainerRef} className={`relative flex-shrink-0${rowJellyClass}`} data-queue-row={song.queueId}>
        {pulseOverlay}
        <MemberQueueFrame
          variant="queue"
          tier={memberTier}
          className={`member-queue-compact--hero ${priorityClass}`}
        >
          <div className="group relative flex items-center gap-3 p-2.5 sm:gap-3.5 sm:p-3">
            {cardInner}
          </div>
        </MemberQueueFrame>
      </div>
    );
  }

  return (
    <div ref={rowContainerRef} className={`relative flex-shrink-0${rowJellyClass}`} data-queue-row={song.queueId}>
      {pulseOverlay}
      <div className={`${priorityClass || 'om-queue-hero-card'} group relative flex items-center gap-3 overflow-hidden rounded-2xl border p-2.5 sm:gap-3.5 sm:p-3`}>
        {cardInner}
      </div>
    </div>
  );
}

export default memo(QueueCurrentHeroCard);
