import RoomCardBadges from '../components/RoomCardBadges';
import { Suspense, lazy, useState, useEffect, useCallback, useMemo, memo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users, ArrowRight, Lock, ListMusic, Check, ChevronDown,
  Loader2, RefreshCw, Plus, X, Disc3, Sparkles, Github, History, HeartHandshake, Heart,
  Play, Activity, Search, ShieldCheck, Download, Shuffle
} from 'lucide-react';
import { createRoom, checkRoom, consumePrefetchedRooms, listRooms, randomMatchRoom } from '../api/meting';
import { useRoomStore } from '../stores/roomStore';
import { useSocket } from '../hooks/useSocket';
import { isHostPageHidden, subscribeHostVisibility } from '../hooks/useVisualRenderPolicy';
import type { RoomSummary } from '../types';
import { GITHUB_REPO_URL, usePageSeo, useSiteSeoConfig } from '../lib/seo';
import { partitionRoomsByRecent, sortRecentRooms } from '../lib/recentRooms';
import { getStoredRoomPassword } from '../lib/roomPassword';
import { areRoomListsEqual, isLobbyHardLocked, sortLobbyRooms } from '../lib/roomListCompare';
import { resizeCoverUrl } from '../lib/coverUrl';
import { markRoomConfigApplyPending, rememberLatestCreatedRoom } from '../lib/roomConfigCache';
import {
  fetchSiteAnnouncement,
  markSiteAnnouncementSeen,
  shouldAutoShowSiteAnnouncement,
  type SiteAnnouncement,
} from '../lib/siteAnnouncement';
import Tooltip from '../components/Tooltip';
import Toast from '../components/Toast';
import RollingNumber from '../components/RollingNumber';

const ClientDownloadModal = lazy(() => import('../components/ClientDownloadModal'));
const MusicContributionModal = lazy(() => import('../components/MusicContributionModal'));
const DonationShowcase = lazy(() => import('../components/DonationShowcase'));
const SiteAnnouncementPopup = lazy(() => import('../components/SiteAnnouncementPopup'));
const UserGuideTour = lazy(() => import('../components/UserGuideTour'));
const HomeSnowStage = lazy(() => import('../components/home-snow/HomeSnowStage'));
import BrandMark from '../components/BrandMark';
import HomeAuroraBackdrop from '../components/react-bits/HomeAuroraBackdrop';
import { isWeakPlaybackDevice } from '../lib/weakPlaybackDevice';
import GradientText from '../components/react-bits/GradientText';
import ShinyText from '../components/react-bits/ShinyText';
import SpotlightCard from '../components/react-bits/SpotlightCard';
import BlurText from '../components/react-bits/BlurText';
import Magnet from '../components/react-bits/Magnet';
import TiltedCard from '../components/react-bits/TiltedCard';
import BorderGlow from '../components/react-bits/BorderGlow';
import { getRememberedAdminEntryPath } from '../lib/adminEntryShortcut';
import { markGuideFeatureUsed } from '../lib/userGuide';
import { useSiteFeaturesStore } from '../stores/siteFeaturesStore';
import type { MusicAccountPlatform } from '../lib/musicAccountQr';
import { fetchDonations, type DonationEntry } from '../lib/donations';
import { headerIconCls, headerPillCls } from '../lib/homeHeaderActions';
import AccountAccess from '../components/AccountAccess';
import { fetchAccountSession, persistAccountNickname } from '../lib/accountAuth';
import { ensureFreshAccountAccess, hasAnonymousAccess } from '../lib/accountAccessSession';
import MyRoomsAccess from '../components/MyRoomsAccess';
import MusicLoading from '../components/MusicLoading';
import { preloadLazyChunk } from '../lib/lazyWithRetry';

function preloadRoomRouteAndShell() {
  void preloadLazyChunk('Room')
    .then(() => import('../pages/Room'))
    .then(({ preloadRoomShell }) => preloadRoomShell())
    .catch(() => undefined);
}

/** 大厅优先使用 CDN 直链，未解析的封面通过公开图片接口加载 */
function lobbyDirectCoverUrl(pic?: string): string | null {
  const raw = String(pic || '').trim();
  if (!raw) return null;
  if (/^\/api\/rooms\/[A-Za-z0-9_-]{4,64}\/cover(?:\?v=[a-f0-9]{8,32})?$/u.test(raw)) return raw;
  if (!/^https?:\/\//i.test(raw) && !raw.startsWith('/api/meting?')) return null;
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.searchParams.get('type') === 'pic') {
      const server = parsed.searchParams.get('server');
      const id = parsed.searchParams.get('id');
      if (!server || !id) return null;
      return `/api/meting?${new URLSearchParams({ server, type: 'pic', id, size: '96' })}`;
    }
  } catch {
    return null;
  }
  return resizeCoverUrl(raw, 'thumb');
}

function GiteeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1024 1024" fill="currentColor" className={className} aria-hidden>
      <path d="M512 1024q-104 0-199-40-92-39-163-110T40 711Q0 616 0 512t40-199Q79 221 150 150T313 40q95-40 199-40t199 40q92 39 163 110t110 163q40 95 40 199t-40 199q-39 92-110 163T711 984q-95 40-199 40z m259-569H480q-10 0-17.5 7.5T455 480v64q0 10 7.5 17.5T480 569h177q11 0 18.5 7.5T683 594v13q0 31-22.5 53.5T607 683H367q-11 0-18.5-7.5T341 657V417q0-31 22.5-53.5T417 341h354q11 0 18-7t7-18v-63q0-11-7-18t-18-7H417q-38 0-72.5 14T283 283q-27 27-41 61.5T228 417v354q0 11 7 18t18 7h373q46 0 85.5-22.5t62-62Q796 672 796 626V480q0-10-7-17.5t-18-7.5z" />
    </svg>
  );
}

/** 逐字母渐变色：品牌红 → 玫红 → 紫，跨整个词插值（hover 时逐字点亮） */
function buildGradientLetters(text: string) {
  const stops = [
    [255, 77, 85],
    [244, 114, 182],
    [192, 132, 252],
  ];
  return text.split('').map((char, i, arr) => {
    const t = arr.length > 1 ? i / (arr.length - 1) : 0;
    const seg = t * (stops.length - 1);
    const idx = Math.min(Math.floor(seg), stops.length - 2);
    const f = seg - idx;
    const mix = stops[idx].map((v, c) => Math.round(v + (stops[idx + 1][c] - v) * f));
    return { char, color: `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})` };
  });
}

const BRAND_LETTERS = buildGradientLetters('OpenMusic');

const COVER_GRADIENTS = [
  'from-rose-500 to-orange-400',
  'from-sky-500 to-indigo-500',
  'from-violet-500 to-fuchsia-500',
  'from-emerald-500 to-teal-400',
  'from-amber-500 to-red-500',
  'from-cyan-500 to-blue-500',
  'from-pink-500 to-rose-500',
  'from-lime-500 to-emerald-500',
];

const COVER_GLOW_RGB = [
  '244, 63, 94',
  '14, 165, 233',
  '139, 92, 246',
  '16, 185, 129',
  '245, 158, 11',
  '6, 182, 212',
  '236, 72, 153',
  '132, 204, 22',
];

const HOME_ROOM_PAGE_SIZE = 24;

function colorIndexForId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return hash % COVER_GRADIENTS.length;
}

function EqualizerBars({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-end gap-[3px] h-5 ${className}`}>
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className="home-card-anim w-[3px] h-5 rounded-full bg-current origin-bottom animate-equalizer"
          style={{
            animationDelay: `${i * 0.12}s`,
            animationDuration: `${0.7 + (i % 3) * 0.18}s`,
          }}
        />
      ))}
    </span>
  );
}

/** 大厅封面优先自定义封面，否则展示当前歌曲封面 */
function lobbyCoverUrl(room: Pick<RoomSummary, 'customCoverUrl' | 'currentSong'>): string | null {
  const custom = String(room.customCoverUrl || '').trim();
  if (custom.startsWith('data:image/')) return custom;
  if (custom) {
    const fromCustom = lobbyDirectCoverUrl(custom);
    if (fromCustom) return fromCustom;
  }
  return lobbyDirectCoverUrl(room.currentSong?.pic);
}

const RoomCard = memo(function RoomCard({
  room,
  onJoin,
  isScrolling,
  guideAnchor = false,
}: {
  room: RoomSummary;
  onJoin: (room: RoomSummary) => void;
  isScrolling: () => boolean;
  /** 大厅指引高亮用：只标第一张卡片，避免整页列表把遮罩挤没 */
  guideAnchor?: boolean;
}) {
  const isActive = room.isPlaying && room.currentSong;
  const hardLocked = isLobbyHardLocked(room);
  const colorIdx = colorIndexForId(room.id);
  const gradient = COVER_GRADIENTS[colorIdx];
  const glowRgb = COVER_GLOW_RGB[colorIdx];
  const coverUrl = lobbyCoverUrl(room);
  const [coverFailed, setCoverFailed] = useState(false);
  const showCover = Boolean(coverUrl) && !coverFailed;

  useEffect(() => {
    setCoverFailed(false);
  }, [coverUrl]);

  const cardClassName = `group relative w-full text-left rounded-[24px] border overflow-hidden [contain:layout_style_paint]
    ${hardLocked
      ? 'border-white/5 bg-black/40 opacity-60 cursor-not-allowed'
      : 'border-white/10 bg-gradient-to-br from-white/[0.09] to-white/[0.02] shadow-[0_12px_28px_rgba(0,0,0,0.42)] hover:border-white/25 hover:from-white/[0.14] hover:to-white/[0.04]'
    }`;

  const body = (
    <>
      {/* 炫光背景：纯径向渐变替代 blur-3xl 高斯模糊，零离屏滤镜开销 */}
      {isActive && !hardLocked && (
        <div
          className="absolute inset-0 opacity-60 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
          style={{
            background: `radial-gradient(240px circle at 96% 8%, rgba(${glowRgb}, 0.16) 0%, rgba(${glowRgb}, 0.05) 42%, transparent 72%)`,
          }}
        />
      )}

      {/* 顶部细亮线，增强边缘立体感 */}
      {!hardLocked && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[11] h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      )}


      <div className="home-card-3d relative p-5 sm:p-6">
        <div className="home-card-3d flex items-center gap-5">
          {/* 封面区块（悬停倾斜时按需视差浮起） */}
          <div className="home-card-cover-3d relative flex-shrink-0 transition-transform duration-300 ease-out">
            <div className={`relative w-16 h-16 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-gradient-to-br ${gradient} flex items-center justify-center transition-transform duration-300 shadow-[0_10px_22px_rgba(0,0,0,0.52),inset_0_1.5px_0_rgba(255,255,255,0.35),inset_0_-2px_4px_rgba(0,0,0,0.35)] ${hardLocked ? 'grayscale' : 'group-hover:scale-105'}`}>
              {showCover && (
                <img
                  key={coverUrl!}
                  src={coverUrl!}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setCoverFailed(true)}
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
                />
              )}
              {showCover && <div className="absolute inset-0 bg-black/20 pointer-events-none" />}
              {isActive && !hardLocked ? (
                <EqualizerBars className="relative text-white" />
              ) : !showCover ? (
                <Disc3 className={`relative w-8 h-8 sm:w-10 sm:h-10 text-white/90 transition-transform duration-500 ${hardLocked ? '' : 'group-hover:rotate-[20deg]'}`} />
              ) : null}
            </div>
            {isActive && !hardLocked && (
              <span className="absolute -bottom-2 -right-2 w-8 h-8 rounded-full bg-[#111] border border-white/10 flex items-center justify-center shadow-xl transition-transform duration-300 group-hover:scale-110">
                <span className="om-home-play-ring pointer-events-none absolute inset-0 rounded-full border border-netease-red/55" aria-hidden="true" />
                <Play className="relative w-3.5 h-3.5 text-netease-red fill-netease-red ml-0.5" />
              </span>
            )}
          </div>

          {/* 信息区块（悬停倾斜时按需视差浮起） */}
          <div className="home-card-info-3d min-w-0 flex-1 flex flex-col h-full justify-center transition-transform duration-300 ease-out">
            <div className="flex items-center gap-2.5 mb-1.5 min-h-[3.5rem] sm:min-h-[3.75rem]">
              <h3 className={`min-w-0 flex-1 text-xl sm:text-[22px] font-black tracking-tight break-words whitespace-normal leading-snug line-clamp-2 ${hardLocked ? 'text-white/50' : 'text-emboss'}`}>
                {room.name}
              </h3>
              <RoomCardBadges isOwner={room.isOwner} isAdmin={room.isAdmin} hasPassword={room.hasPassword} hardLocked={Boolean(hardLocked)} />
            </div>

            {room.currentSong ? (
              <div className="min-w-0 max-w-full self-start mt-0.5 rounded-lg bg-black/25 px-2.5 py-1 shadow-[inset_0_1.5px_3px_rgba(0,0,0,0.55),0_1px_0_rgba(255,255,255,0.06)]">
                <p className={`flex items-center gap-1.5 text-[13px] truncate transition-colors ${isActive && !hardLocked ? 'text-white/65' : 'text-white/50'} group-hover:text-white/75`}>
                  {isActive && !hardLocked && (
                    <span className="flex-shrink-0 text-netease-red/85 text-[12px]">♪</span>
                  )}
                  <span className="flex-none max-w-full truncate">{room.currentSong.name}</span>
                  <span className="flex-shrink-0 text-white/25">·</span>
                  <span className="min-w-0 truncate text-white/35 group-hover:text-white/50 transition-colors">{room.currentSong.artist}</span>
                </p>
              </div>
            ) : (
              <p className="self-start mt-0.5 rounded-lg bg-black/25 px-2.5 py-1 shadow-[inset_0_1.5px_3px_rgba(0,0,0,0.55),0_1px_0_rgba(255,255,255,0.06)] text-[13px] text-white/30 italic group-hover:text-white/50 transition-colors">等待点播...</p>
            )}

            {!hardLocked && room.tasteMatch && (
              <div className="mt-2 flex items-center">
                <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-white/[0.08] text-white/75 px-2.5 py-0.5 text-[11px] font-medium leading-4 transition-colors group-hover:border-white/20 group-hover:bg-white/[0.12] group-hover:text-white/90">
                  <Sparkles aria-hidden="true" className="om-taste-sparkle h-3 w-3 shrink-0 text-amber-300/75 group-hover:text-amber-200" />
                  <span className="truncate">{room.tasteMatch.reason}</span>
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 sm:gap-5 mt-4 pt-3.5 border-t border-black/40 [box-shadow:inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors">
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
                <span className="inline-flex flex-shrink-0 items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-lg px-1.5 sm:px-2 py-1 text-xs font-semibold text-white/55 group-hover:text-white/85 transition-colors bg-gradient-to-b from-white/[0.09] to-white/[0.02] border border-white/10 shadow-[0_2px_4px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]">
                  <Users className="w-3.5 h-3.5 flex-shrink-0 text-white/40 group-hover:text-emerald-400 group-hover:scale-110 transition-transform duration-200" />
                  {room.userCount}人
                </span>
                <span className="inline-flex flex-shrink-0 items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-lg px-1.5 sm:px-2 py-1 text-xs font-semibold text-white/55 group-hover:text-white/85 transition-colors bg-gradient-to-b from-white/[0.09] to-white/[0.02] border border-white/10 shadow-[0_2px_4px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.12)]">
                  <ListMusic className="w-3.5 h-3.5 flex-shrink-0 text-white/40 group-hover:text-violet-400 group-hover:scale-110 transition-transform duration-200" />
                  {room.queueLength}首
                </span>
              </div>
              
              <span className="ml-auto flex-shrink-0">
                {hardLocked ? (
                  <span className="flex items-center gap-1 whitespace-nowrap text-xs text-red-400/60 font-medium">
                    <Lock className="w-3.5 h-3.5" />
                    已上锁
                  </span>
                ) : (
                  <span className="hidden sm:flex items-center gap-1 text-[13px] text-netease-red opacity-0 translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-[opacity,transform] duration-200 font-bold">
                    立即加入
                    <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <TiltedCard
      disabled={hardLocked}
      isScrolling={isScrolling}
      rotateAmplitude={11}
      scaleOnHover={1.025}
      spotlightColor="rgba(255, 77, 85, 0.2)"
      onClick={() => onJoin(room)}
      data-guide={guideAnchor ? 'home-lobby' : undefined}
      className={cardClassName}
    >
      {body}
    </TiltedCard>
  );
}, (prev, next) => prev.onJoin === next.onJoin
  && prev.isScrolling === next.isScrolling
  && prev.guideAnchor === next.guideAnchor
  && areRoomListsEqual([prev.room], [next.room]));

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 room-feature-scrim backdrop-blur-md transition-opacity"
        onClick={onClose}
        aria-label="关闭"
      />
      <div className="room-feature-dialog relative w-full max-w-md rounded-[32px] border border-white/10 shadow-2xl p-7 animate-fade-in">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-white tracking-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="om-modal-close p-2 rounded-full text-white/40 bg-white/5 hover:text-white hover:bg-white/10"
            aria-label="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Home({ entryReady = true, entranceActive = false, onReady }: { entryReady?: boolean; entranceActive?: boolean; onReady?: () => void }) {
  const [titleHandoff] = useState(entranceActive);
  useEffect(() => { onReady?.(); }, [onReady]);
  const sharedMembershipEnabled = useSiteFeaturesStore((state) => state.sharedMembershipEnabled);
  const homeSnowThemeEnabled = useSiteFeaturesStore((state) => state.homeSnowThemeEnabled);
  const qqGroupUrl = useSiteFeaturesStore((state) => state.qqGroupUrl);
  const contributionPlatforms = useMemo<MusicAccountPlatform[]>(
    () => ['netease', 'tencent', 'kugou', 'qishui'],
    [],
  );
  const contributionEnabled = sharedMembershipEnabled && contributionPlatforms.length > 0;
  const navigate = useNavigate();
  const nickname = useRoomStore((s) => s.nickname);
  const accountId = useRoomStore((s) => s.nicknameAccountId);
  const setNickname = useRoomStore((s) => s.setNicknameDraft);
  const { leaveRoom } = useSocket();

  const siteSeo = useSiteSeoConfig();
  usePageSeo({ pageType: 'home', path: '/', faqs: siteSeo.homeFaqs });
  const headerSnowRef = useRef<HTMLDivElement | null>(null);
  const consoleDriftHostRef = useRef<HTMLDivElement | null>(null);
  const consoleFrostHostRef = useRef<HTMLDivElement | null>(null);
  const consoleSnowPuffRef = useRef<((cleared?: boolean) => void) | null>(null);

  const initialPrefetchedRooms = useMemo(() => consumePrefetchedRooms(), []);
  const [rooms, setRooms] = useState<RoomSummary[]>(() => initialPrefetchedRooms ?? []);
  const [roomListLimit, setRoomListLimit] = useState(HOME_ROOM_PAGE_SIZE);
  const [roomsLoading, setRoomsLoading] = useState(() => initialPrefetchedRooms === null);
  const [actionLoading, setActionLoading] = useState(false);
  const [matchLoading, setMatchLoading] = useState(false);
  const [adminEntryPath] = useState(() => getRememberedAdminEntryPath());
  const [error, setError] = useState('');
  const [matchError, setMatchError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [createRoomName, setCreateRoomName] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [modalError, setModalError] = useState('');
  const [modalErrorSeq, setModalErrorSeq] = useState(0);
  const [nicknameSaved, setNicknameSaved] = useState(false);
  const [refreshDone, setRefreshDone] = useState(false);
  const nicknameDirtyRef = useRef(false);
  const nicknameSavedTimerRef = useRef<number | null>(null);
  const refreshDoneTimerRef = useRef<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => () => {
    if (nicknameSavedTimerRef.current !== null) window.clearTimeout(nicknameSavedTimerRef.current);
    if (refreshDoneTimerRef.current !== null) window.clearTimeout(refreshDoneTimerRef.current);
  }, []);

  const reportModalError = useCallback((message: string) => {
    setModalError(message);
    if (message) setModalErrorSeq((s) => s + 1);
  }, []);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [contributionOpen, setContributionOpen] = useState(false);
  const [donationOpen, setDonationOpen] = useState(false);
  const [donations, setDonations] = useState<DonationEntry[]>([]);
  const [donationsLoading, setDonationsLoading] = useState(false);
  const [siteAnnouncement, setSiteAnnouncement] = useState<SiteAnnouncement | null>(null);
  const [siteAnnouncementOpen, setSiteAnnouncementOpen] = useState(false);
  const [accountPanelOpen, setAccountPanelOpen] = useState(false);

  const requireHomeAccount = useCallback(async () => {
    try {
      if (await fetchAccountSession()) {
        await persistAccountNickname();
        return true;
      }
      if (hasAnonymousAccess()) return true;
      window.dispatchEvent(new Event('openmusic:account-auth-required'));
    } catch (reason) {
      setToast({ message: reason instanceof Error ? reason.message : '账户状态暂不可用，请重试', type: 'error' });
    }
    return false;
  }, []);

  const openRoomDialog = async (kind: 'create' | 'join') => {
    if (!await requireHomeAccount()) return;
    setError('');
    setModalError('');
    if (kind === 'create') setShowCreate(true);
    else setShowJoin(true);
    markGuideFeatureUsed(kind === 'create' ? 'home-create' : 'home-join');
  };

  const openContributionModal = useCallback(async () => {
    if (!await requireHomeAccount()) return;
    setContributionOpen(true);
  }, [requireHomeAccount]);

  const roomsFetchSeq = useRef(0);
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const motionActivityRef = useRef({
    scrolling: false,
    heroHidden: false,
    scrollListeners: new Set<(scrolling: boolean) => void>(),
  });
  const isHomeScrolling = useCallback(() => motionActivityRef.current.scrolling, []);
  const subscribeScrolling = useCallback((listener: (scrolling: boolean) => void) => {
    const state = motionActivityRef.current;
    state.scrollListeners.add(listener);
    listener(state.scrolling);
    return () => {
      state.scrollListeners.delete(listener);
    };
  }, []);

  const heroCopyRef = useRef<HTMLParagraphElement | null>(null);
  const heroCopyRectRef = useRef<DOMRect | null>(null);
  const handleHeroCopyEnter = useCallback(() => {
    if (motionActivityRef.current.scrolling) return;
    heroCopyRectRef.current = heroCopyRef.current?.getBoundingClientRect() ?? null;
  }, []);
  const handleHeroCopyLeave = useCallback(() => {
    heroCopyRectRef.current = null;
  }, []);
  const handleHeroCopyMove = useCallback((e: React.MouseEvent) => {
    if (motionActivityRef.current.scrolling) return;
    const el = heroCopyRef.current;
    if (!el) return;
    const rect = heroCopyRectRef.current ?? el.getBoundingClientRect();
    heroCopyRectRef.current = rect;
    if (rect.width <= 0 || rect.height <= 0) return;
    el.style.setProperty('--hx', `${((e.clientX - rect.left) / rect.width) * 100}%`);
    el.style.setProperty('--hy', `${((e.clientY - rect.top) / rect.height) * 100}%`);
  }, []);

  const btnRectMapRef = useRef(new WeakMap<HTMLButtonElement, DOMRect>());
  const handleBtnEnter = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    if (motionActivityRef.current.scrolling) return;
    btnRectMapRef.current.set(e.currentTarget, e.currentTarget.getBoundingClientRect());
  }, []);
  const handleBtnTilt = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    if (motionActivityRef.current.scrolling) return;
    const el = e.currentTarget;
    let rect = btnRectMapRef.current.get(el);
    if (!rect) {
      rect = el.getBoundingClientRect();
      btnRectMapRef.current.set(el, rect);
    }
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty('--brx', `${(-py * 16).toFixed(2)}deg`);
    el.style.setProperty('--bry', `${(px * 12).toFixed(2)}deg`);
  }, []);

  const resetBtnTilt = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const el = e.currentTarget;
    btnRectMapRef.current.delete(el);
    el.style.setProperty('--brx', '0deg');
    el.style.setProperty('--bry', '0deg');
  }, []);

  const fetchRooms = useCallback(async (silent = false, manual = false) => {
    const seq = ++roomsFetchSeq.current;
    if (!silent) setRoomsLoading(true);

    const maxAttempts = silent ? 2 : 3;
    let succeeded = false;

    try {
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const data = await listRooms();
          if (seq !== roomsFetchSeq.current) return;
          setRooms((prev) => (areRoomListsEqual(prev, data) ? prev : data));
          setError('');
          succeeded = true;
          break;
        } catch {
          if (seq !== roomsFetchSeq.current) return;
          if (attempt < maxAttempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
            if (seq !== roomsFetchSeq.current) return;
          }
        }
      }

      if (seq !== roomsFetchSeq.current) return;
      if (succeeded && manual) {
        setRefreshDone(true);
        if (refreshDoneTimerRef.current !== null) window.clearTimeout(refreshDoneTimerRef.current);
        refreshDoneTimerRef.current = window.setTimeout(() => {
          refreshDoneTimerRef.current = null;
          setRefreshDone(false);
        }, 1300);
      }
      if (!succeeded) {
        // 手动/首屏失败才提示；已有列表时轮询失败保持静默
        if (!silent || roomsRef.current.length === 0) {
          setError('房间列表加载失败，请重试');
        }
      }
    } finally {
      if (seq === roomsFetchSeq.current) {
        setRoomsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (useRoomStore.getState().room) {
      leaveRoom();
    }
  }, [leaveRoom]);

  useEffect(() => {
    if (initialPrefetchedRooms === null) {
      void fetchRooms();
    }
    const POLL_MS = 8000;
    let deferredPollTimer: number | null = null;
    const triggerSilentPoll = () => {
      if (isHostPageHidden()) return;
      // 滚屏瞬间顺延静默刷新，避免整页房间列表 diff 撞上滚屏主线程帧预算
      if (motionActivityRef.current.scrolling) {
        if (deferredPollTimer !== null) window.clearTimeout(deferredPollTimer);
        deferredPollTimer = window.setTimeout(() => {
          deferredPollTimer = null;
          if (!isHostPageHidden()) void fetchRooms(true);
        }, 600);
        return;
      }
      void fetchRooms(true);
    };
    const timer = setInterval(triggerSilentPoll, POLL_MS);
    const onVisible = () => {
      if (!isHostPageHidden()) void fetchRooms(true);
    };
    const unsubscribeVisibility = subscribeHostVisibility(onVisible);
    return () => {
      roomsFetchSeq.current += 1;
      clearInterval(timer);
      if (deferredPollTimer !== null) window.clearTimeout(deferredPollTimer);
      unsubscribeVisibility();
    };
  }, [fetchRooms, initialPrefetchedRooms]);

  // 空闲后再预热热歌榜 / Room chunk，延后至首屏动效和首次滚动稳定后执行，避免抢占主线程
  useEffect(() => {
    let cancelled = false;
    let idleId = 0;
    let timeoutId = 0;
    const ric = typeof window !== 'undefined'
      ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
      : undefined;
    const scheduleWarm = (delayMs: number) => {
      timeoutId = window.setTimeout(() => {
        timeoutId = 0;
        if (cancelled) return;
        const run = () => {
          idleId = 0;
          if (cancelled) return;
          // 正在滚动大厅时延后预热，避免 260KB+ Room chunk 解析打断滚动帧率
          if (motionActivityRef.current.scrolling) {
            scheduleWarm(1200);
            return;
          }
          void ensureFreshAccountAccess()
            .then((authenticated) => authenticated && !cancelled ? import('../api/music/toplist').then((m) => m.getNeteaseHotToplist(200)) : undefined)
            .catch(() => {});
          preloadRoomRouteAndShell();
        };
        if (ric) {
          idleId = ric(run, { timeout: 3500 });
        } else {
          run();
        }
      }, delayMs);
    };
    scheduleWarm(4500);
    return () => {
      cancelled = true;
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idleId && cic) cic(idleId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, []);

  // 零 DOM 写入追踪滚动状态（仅用于延后后台预热与跳过滚屏中的悬停测量），绝不冻结可见特效；
  // Hero 动画仅在完全滚出视口后暂停，顶部极光与顶栏飘雪始终保持丝滑运行
  useEffect(() => {
    const mainEl = mainScrollRef.current;
    const heroEl = heroSectionRef.current;
    if (!mainEl) return;

    const state = motionActivityRef.current;
    let scrollEndTimer: number | null = null;

    const syncHeroHidden = () => {
      if (!heroEl) return;
      if (state.heroHidden) heroEl.dataset.heroPaused = 'true';
      else delete heroEl.dataset.heroPaused;
    };

    const setScrolling = (next: boolean) => {
      if (state.scrolling === next) return;
      state.scrolling = next;
      for (const listener of state.scrollListeners) {
        listener(next);
      }
    };

    const setHeroHidden = (next: boolean) => {
      if (state.heroHidden === next) return;
      state.heroHidden = next;
      syncHeroHidden();
    };

    const onScroll = () => {
      heroCopyRectRef.current = null;
      setScrolling(true);
      if (scrollEndTimer !== null) window.clearTimeout(scrollEndTimer);
      scrollEndTimer = window.setTimeout(() => {
        scrollEndTimer = null;
        setScrolling(false);
      }, 120);
    };

    mainEl.addEventListener('scroll', onScroll, { passive: true });

    let heroObserver: IntersectionObserver | null = null;
    if (heroEl && typeof IntersectionObserver !== 'undefined') {
      heroObserver = new IntersectionObserver(
        ([entry]) => {
          setHeroHidden(!entry?.isIntersecting);
        },
        { root: mainEl, threshold: 0.02 },
      );
      heroObserver.observe(heroEl);
    }

    return () => {
      mainEl.removeEventListener('scroll', onScroll);
      if (scrollEndTimer !== null) window.clearTimeout(scrollEndTimer);
      heroObserver?.disconnect();
      setScrolling(false);
      setHeroHidden(false);
    };
  }, []);

  useEffect(() => {
    if (!donationOpen) return;
    let cancelled = false;
    setDonationsLoading(true);
    void fetchDonations().then((nextDonations) => {
      if (!cancelled) setDonations(nextDonations);
    }).catch(() => undefined).finally(() => {
      if (!cancelled) setDonationsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [donationOpen]);

  useEffect(() => {
    let cancelled = false;
    void fetchSiteAnnouncement().then((announcement) => {
      if (cancelled || !announcement) return;
      setSiteAnnouncement(announcement);
      if (shouldAutoShowSiteAnnouncement(announcement)) {
        setSiteAnnouncementOpen(true);
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCloseSiteAnnouncement = useCallback(() => {
    if (siteAnnouncement?.id) {
      markSiteAnnouncementSeen(siteAnnouncement.id);
    }
    setSiteAnnouncementOpen(false);
  }, [siteAnnouncement?.id]);

  const goToRoom = (roomId: string, password?: string) => {
    preloadRoomRouteAndShell();
    const currentRoom = useRoomStore.getState().room;
    if (currentRoom && currentRoom.id.toUpperCase() !== roomId.toUpperCase()) {
      void leaveRoom();
    }
    navigate(`/room/${roomId}`, { state: password ? { password } : undefined });
  };

  const handleCreate = async () => {
    preloadRoomRouteAndShell();
    if (!await requireHomeAccount()) return;
    setActionLoading(true);
    setError('');
    setMatchError('');
    setModalError('');
    const pwd = createPassword.trim();
    if (pwd && pwd.length < 4) {
      reportModalError('房间密码至少 4 位');
      setActionLoading(false);
      return;
    }
    try {
      const room = await createRoom(createRoomName, createPassword);
      rememberLatestCreatedRoom(room.id);
      markRoomConfigApplyPending(room.id);
      setShowCreate(false);
      setCreateRoomName('');
      setCreatePassword('');
      goToRoom(room.id, pwd || undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message.trim() : '';
      if (msg.startsWith('你创建房间有点频繁啦') || msg.startsWith('刚刚已经创建过房间啦')) {
        setModalError('');
        setToast({ message: msg, type: 'error' });
      } else {
        reportModalError(msg || '创建房间失败，请重试');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleRandomMatch = async () => {
    if (matchLoading) return;
    preloadRoomRouteAndShell();
    if (!await requireHomeAccount()) return;
    setMatchLoading(true);
    setError('');
    setMatchError('');
    setModalError('');
    try {
      const room = await randomMatchRoom();
      goToRoom(room.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message.trim() : '';
      setMatchError(msg || '暂时没有可随机加入的公开房间');
      void fetchRooms(true);
    } finally {
      setMatchLoading(false);
    }
  };

  const handleJoinByCode = async () => {
    preloadRoomRouteAndShell();
    if (!await requireHomeAccount()) return;
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      reportModalError('请输入房间号');
      return;
    }
    setActionLoading(true);
    setError('');
    setMatchError('');
    setModalError('');
    try {
      const result = await checkRoom(code);
      if (!result.exists) {
        reportModalError('房间不存在，请检查房间号');
        return;
      }
      setShowJoin(false);
      setJoinCode('');
      setJoinPassword('');
      goToRoom(code, joinPassword.trim() || undefined);
    } catch {
      reportModalError('加入房间失败，请重试');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRoomCardClick = useCallback(async (room: RoomSummary) => {
    preloadRoomRouteAndShell();
    if (!await requireHomeAccount()) return;
    setError('');
    setMatchError('');
    const storedPassword = getStoredRoomPassword(room.id, accountId);
    if (room.hasPassword && !storedPassword) {
      navigate(`/room/${room.id}`, { state: { hasPassword: true } });
      return;
    }
    goToRoom(room.id, storedPassword);
  }, [accountId, navigate, requireHomeAccount]);

  const { recent: recentRooms, others: otherRooms } = useMemo(() => {
    const { recent, others } = partitionRoomsByRecent(rooms);
    return {
      recent: sortRecentRooms(recent),
      others: sortLobbyRooms(others),
    };
  }, [rooms]);
  const visibleOtherRooms = useMemo(
    () => otherRooms.slice(0, roomListLimit),
    [otherRooms, roomListLimit],
  );

  useEffect(() => {
    setRoomListLimit(HOME_ROOM_PAGE_SIZE);
  }, [otherRooms]);

  // 单一共享 IntersectionObserver 暂停视口外房卡动画（声波/脉冲），减少离屏合成开销
  useEffect(() => {
    const mainEl = mainScrollRef.current;
    if (!mainEl || typeof IntersectionObserver === 'undefined') return;
    const items = mainEl.querySelectorAll<HTMLElement>('.home-room-grid-item');
    if (items.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          if (entry.isIntersecting) {
            delete el.dataset.offscreen;
          } else {
            el.dataset.offscreen = 'true';
          }
        }
      },
      { root: mainEl, rootMargin: '100px 0px' },
    );

    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [recentRooms.length, visibleOtherRooms.length]);

  const inputCls =
    'home-modal-input w-full rounded-2xl px-5 py-3.5 text-white text-[15px] caret-white placeholder:text-white/30 outline-none border border-white/10 bg-[#1a1a1a] focus:border-netease-red/60 transition-[border-color] duration-200';

  const homeOverlayCovered = donationOpen || contributionOpen;
  const homeBackgroundPaused = entranceActive || homeOverlayCovered;

  return (
    <div
      data-home-startup={entranceActive || undefined}
      data-home-quiet={isWeakPlaybackDevice() || undefined}
      data-home-covered={homeOverlayCovered || undefined}
      className={`home-page h-full flex flex-col relative overflow-hidden bg-[#050505] text-white font-sans selection:bg-netease-red/30${titleHandoff ? ' home-hero-handoff' : ''}`}
    >
      {/* React Bits Aurora 背景（弱设备 / 移动端自动降级；仅开屏延迟与全屏遮罩暂停，滚动始终丝滑不闪） */}
      <HomeAuroraBackdrop
        paused={homeBackgroundPaused}
        deferMount={entranceActive}
      />

      {/* 首页下雪特效（1:1 复刻 AGY：仅在输入框与顶部顶栏正上方局部飘雪、顶沿积雪与边角冰霜，关闭时不加载） */}
      {homeSnowThemeEnabled && (
        <Suspense fallback={null}>
          <HomeSnowStage
            paused={homeBackgroundPaused}
            subscribeScrolling={subscribeScrolling}
            headerRef={headerSnowRef}
            consoleDriftHostRef={consoleDriftHostRef}
            consoleFrostHostRef={consoleFrostHostRef}
            consolePuffHandlerRef={consoleSnowPuffRef}
          />
        </Suspense>
      )}

      {/* 悬浮顶栏 */}
      <header data-home-reveal className="home-hero-stage home-hero-stage--header relative z-20 pt-6 px-4 sm:px-6 max-w-7xl mx-auto w-full">
        <div ref={headerSnowRef} className={`home-liquid-header rounded-full px-5 py-3 flex items-center justify-between ${qqGroupUrl ? 'max-[359px]:flex-wrap max-[359px]:gap-y-2' : ''}`}>
          <div className="relative z-[1] flex items-center gap-3">
            <BrandMark className="h-10 w-10 drop-shadow-[0_8px_20px_rgba(255,77,85,.18)]" />
            <span className={`brand-wordmark text-xl font-extrabold tracking-tight select-none ${qqGroupUrl ? 'max-sm:!hidden' : ''}`} aria-label="OpenMusic">
              {BRAND_LETTERS.map((letter, index) => (
                <span
                  key={index}
                  aria-hidden
                  className="brand-letter"
                  style={{
                    transitionDelay: `${index * 28}ms`,
                    ['--brand-c' as string]: letter.color,
                  }}
                >
                  {letter.char}
                </span>
              ))}
            </span>
            <div data-home-primary-actions className="flex items-center gap-1.5 sm:gap-2">
              <AccountAccess
                allowAutoPrompt={false}
                onOpenChange={setAccountPanelOpen}
              />
              <MyRoomsAccess />
            </div>
          </div>

          <div className={`relative z-[1] flex items-center gap-2 sm:gap-2.5 ${qqGroupUrl ? 'max-[359px]:ml-auto' : ''}`}>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Tooltip content="支持 OpenMusic">
                <button type="button" onClick={() => setDonationOpen(true)} className={`om-donate-btn hidden sm:inline-flex ${headerPillCls}`} aria-label="支持 OpenMusic">
                  <Heart className="om-donate-heart h-4 w-4 text-pink-300 fill-current" />
                  <span>赞赏</span>
                </button>
              </Tooltip>
              <Tooltip content="支持 OpenMusic">
                <button type="button" onClick={() => setDonationOpen(true)} className={`om-donate-btn inline-flex sm:hidden ${headerIconCls}`} aria-label="支持 OpenMusic">
                  <Heart className="om-donate-heart h-5 w-5 text-pink-300 fill-current" />
                </button>
              </Tooltip>
              {contributionEnabled && (
                <>
                  <Tooltip content="把会员能力分享给大家">
                    <button type="button" onClick={() => void openContributionModal()} className={`sm:hidden ${headerIconCls}`} aria-label="共享会员">
                      <HeartHandshake className="h-4 w-4 text-rose-200" />
                    </button>
                  </Tooltip>
                  <Tooltip content="把会员能力分享给大家">
                    <button type="button" onClick={() => void openContributionModal()} className={`hidden sm:inline-flex ${headerPillCls}`} aria-label="共享会员">
                      <HeartHandshake className="h-4 w-4 text-rose-200" />
                      <span>共享会员</span>
                    </button>
                  </Tooltip>
                </>
              )}
              <Tooltip content="下载客户端">
                <button type="button" onClick={() => setDownloadModalOpen(true)} className={`inline-flex ${headerIconCls}`} aria-label="下载客户端">
                  <Download className="home-header-icon__download h-5 w-5" />
                </button>
              </Tooltip>
              {qqGroupUrl && (
                <Tooltip content="加入 QQ 群">
                  <a href={qqGroupUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex ${headerIconCls}`} aria-label="加入 QQ 群">
                    <svg viewBox="0 0 1024 1024" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                      <path d="M824.8 613.2c-16-51.4-34.4-94.6-62.7-165.3C766.5 262.2 689.3 112 511.5 112 331.7 112 256.2 265.2 261 447.9c-28.4 70.8-46.7 113.7-62.7 165.3-34 109.5-23 154.8-14.6 155.8 18 2.2 70.1-82.4 70.1-82.4 0 49 25.2 112.9 79.8 159-26.4 8.1-85.7 29.9-71.6 53.8 11.4 19.3 196.2 12.3 249.5 6.3 53.3 6 238.1 13 249.5-6.3 14.1-23.8-45.3-45.7-71.6-53.8 54.6-46.2 79.8-110.1 79.8-159 0 0 52.1 84.6 70.1 82.4 8.5-1.1 19.5-46.4-14.5-155.8z" />
                    </svg>
                  </a>
                </Tooltip>
              )}
              {adminEntryPath && (
                <Tooltip content="管理后台（仅本机可见）">
                  <a href={adminEntryPath} className={`hidden sm:inline-flex ${headerIconCls}`} aria-label="管理后台">
                    <ShieldCheck className="home-header-icon__shield w-5 h-5" />
                  </a>
                </Tooltip>
              )}
              <Tooltip content="Gitee 仓库">
                <a
                  href="https://gitee.com/w3126197382/openmusic"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`hidden sm:inline-flex ${headerIconCls}`}
                  aria-label="Gitee"
                >
                  <GiteeIcon className="home-header-icon__gitee w-5 h-5" />
                </a>
              </Tooltip>
              <Tooltip content="GitHub · 欢迎 Star">
                <a
                  href="https://github.com/qq01-hub/openmusic"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`hidden sm:inline-flex ${headerIconCls}`}
                  aria-label="GitHub"
                >
                  <Github className="w-5 h-5" />
                </a>
              </Tooltip>
            </div>
          </div>
        </div>
      </header>

      {/* 滚动内容区 */}
      <main ref={mainScrollRef} className="home-main-scroll relative z-10 flex-1 overflow-y-auto [overflow-anchor:none] pb-20 custom-scrollbar">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16">
          
          {/* 精简居中版 Hero Section */}
          <section ref={heroSectionRef} className="home-hero mb-16 flex flex-col items-center text-center max-w-3xl mx-auto">
            {/* 状态徽章 */}
            <div data-home-reveal className="home-hero-stage home-hero-stage--badge mb-6 inline-flex">
              <div className="om-liquid-pill inline-flex items-center gap-2 px-4 py-1.5 rounded-full backdrop-blur-sm text-xs sm:text-[13px] font-medium">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <ShinyText
                  text="多人实时同步 · 边听边聊"
                  speed={5.8}
                  color="rgba(255,255,255,0.58)"
                  shineColor="rgba(255,255,255,0.95)"
                />
              </div>
            </div>

            <h1
              data-home-hero-title
              className="home-hero-stage home-hero-stage--title relative w-full text-4xl sm:text-5xl lg:text-[68px] font-black tracking-tight leading-[1.1] mb-5"
            >
              <span data-home-hero-line className="inline-block max-w-full break-keep break-words">
                <BlurText
                  text={siteSeo.heroHeadline}
                  delay={40}
                  startDelay={60}
                  charClassName="hero-char"
                />
              </span>
              {' '}
              <br className="sm:hidden" />
              <span className="relative inline-block max-w-full sm:ml-4 align-baseline home-hero-gradient-enter">
                <span
                  aria-hidden
                  className="pointer-events-none absolute -inset-x-4 -inset-y-2 select-none opacity-45"
                  style={{
                    background: 'radial-gradient(60% 60% at 50% 55%, rgba(255, 77, 85, 0.34), rgba(225, 124, 232, 0.16) 55%, transparent 78%)',
                  }}
                />
                <GradientText
                  className="text-4xl sm:text-5xl lg:text-[68px] font-black tracking-tight leading-[1.1]"
                  colors={['#ff4d55', '#fb7185', '#e17ce8', '#fb7185', '#ff4d55']}
                  animationSpeed={8}
                  direction="diagonal"
                >
                  <span data-home-hero-line className="break-keep break-words">{siteSeo.heroSubline}</span>
                </GradientText>
              </span>
            </h1>

            <p
              data-home-reveal
              ref={heroCopyRef}
              onMouseEnter={handleHeroCopyEnter}
              onMouseMove={handleHeroCopyMove}
              onMouseLeave={handleHeroCopyLeave}
              className="home-hero-stage home-hero-stage--copy hero-copy text-[15px] sm:text-lg mb-10 max-w-xl leading-relaxed"
            >
              打破距离的限制，创造属于你们的
              <br />
              <span className="font-semibold">专属音乐时刻</span>
            </p>

            {/* 居中控制台 — Spotlight + BorderGlow（与房间卡片同款跟手高亮） */}
            <div data-home-reveal className="home-hero-stage home-hero-stage--bar w-full">
              <div ref={consoleDriftHostRef} className="relative w-full rounded-[28px] sm:rounded-full">
                <BorderGlow
                  className="w-full rounded-[28px] sm:rounded-full"
                  color="#ff4d55"
                  colorSecondary="#c084fc"
                  duration={7}
                  bloom={0.55}
                  edgeProximity
                  edgeZone={48}
                  isScrolling={isHomeScrolling}
                >
                  <SpotlightCard
                    surfaceRef={consoleFrostHostRef}
                    className="home-liquid-console w-full rounded-[28px] sm:rounded-full border-0 p-2.5"
                    spotlightColor="rgba(255, 77, 85, 0.22)"
                    isScrolling={isHomeScrolling}
                  >
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <div className="relative flex-1 group" data-guide="home-nickname">
                        <div className="absolute inset-y-0 left-5 flex items-center pointer-events-none">
                          <Users className="w-5 h-5 text-white/40 transition-all duration-300 group-focus-within:text-netease-red group-focus-within:scale-110" />
                        </div>
                        <input
                          type="text"
                          value={nickname}
                          onChange={(e) => {
                            const nextValue = e.target.value;
                            const prevLength = nickname.length;
                            nicknameDirtyRef.current = true;
                            if (nicknameSaved) setNicknameSaved(false);
                            setNickname(nextValue);
                            setError('');
                            if (nextValue.trim()) markGuideFeatureUsed('home-nickname');
                            if (homeSnowThemeEnabled) {
                              if (nextValue.length === 0 && prevLength >= 2) {
                                consoleSnowPuffRef.current?.(true);
                              } else if (nextValue.length > 0) {
                                consoleSnowPuffRef.current?.(false);
                              }
                            }
                          }}
                          placeholder="给自己起个昵称..."
                          maxLength={20}
                          onBlur={() => {
                            const wasDirty = nicknameDirtyRef.current;
                            nicknameDirtyRef.current = false;
                            void persistAccountNickname()
                              .then(() => {
                                if (!wasDirty || !useRoomStore.getState().nickname.trim()) return;
                                setNicknameSaved(true);
                                if (nicknameSavedTimerRef.current !== null) window.clearTimeout(nicknameSavedTimerRef.current);
                                nicknameSavedTimerRef.current = window.setTimeout(() => {
                                  nicknameSavedTimerRef.current = null;
                                  setNicknameSaved(false);
                                }, 1500);
                              })
                              .catch((reason) => {
                                setToast({ message: reason instanceof Error ? reason.message : '昵称保存失败，请稍后重试', type: 'error' });
                              });
                          }}
                          className={`w-full h-12 sm:h-14 bg-transparent pl-14 text-white caret-netease-red placeholder:text-white/30 outline-none rounded-full text-[15px] transition-colors focus:bg-white/[0.04] ${nicknameSaved ? 'pr-24' : 'pr-6'}`}
                        />
                        {nicknameSaved && (
                          <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center">
                            <span
                              role="status"
                              aria-live="polite"
                              className="om-saved-badge-in inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/14 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                            >
                              <Check className="h-3 w-3" strokeWidth={2.8} />
                              <span>已保存</span>
                            </span>
                          </span>
                        )}
                      </div>
                    <div className="flex flex-wrap sm:flex-nowrap gap-2.5">
                      <Magnet className="order-2 flex flex-1 sm:flex-none" strength={0.28} maxOffset={8}>
                        <div data-guide="home-match" className="flex w-full">
                          <button
                            type="button"
                            onClick={() => {
                              markGuideFeatureUsed('home-match');
                              void handleRandomMatch();
                            }}
                            disabled={matchLoading}
                            onMouseEnter={handleBtnEnter}
                            onMouseMove={handleBtnTilt}
                            onMouseLeave={resetBtnTilt}
                            className="btn-shine btn-tilt group/match h-12 sm:h-14 w-full px-5 sm:px-7 rounded-full bg-white/10 hover:bg-white/18 border border-white/10 hover:border-white/25 text-white font-semibold shadow-lg shadow-black/20 whitespace-nowrap disabled:cursor-wait disabled:opacity-70"
                          >
                            <span className="btn-tilt-face flex h-full w-full items-center justify-center gap-2">
                              {matchLoading ? (
                                <>
                                  <Shuffle className="om-match-shuffle h-4 w-4 text-netease-red" />
                                  <span>寻找同频…</span>
                                </>
                              ) : (
                                <>
                                  匹配
                                  <Shuffle className="h-4 w-0 ml-0 opacity-0 -translate-x-1 transition-all duration-300 ease-out group-hover/match:w-4 group-hover/match:ml-1.5 group-hover/match:opacity-100 group-hover/match:translate-x-0 group-focus-visible/match:w-4 group-focus-visible/match:ml-1.5 group-focus-visible/match:opacity-100 group-focus-visible/match:translate-x-0 group-active/match:w-4 group-active/match:ml-1.5 group-active/match:opacity-100 group-active/match:translate-x-0" />
                                </>
                              )}
                            </span>
                          </button>
                        </div>
                      </Magnet>
                      <Magnet className="order-1 flex flex-1 sm:flex-none" strength={0.28} maxOffset={8}>
                        <div data-guide="home-create" className="flex w-full">
                          <button
                            type="button"
                            onClick={() => void openRoomDialog('create')}
                            onMouseEnter={handleBtnEnter}
                            onMouseMove={handleBtnTilt}
                            onMouseLeave={resetBtnTilt}
                            className="btn-shine btn-tilt group/create h-12 sm:h-14 w-full px-6 sm:px-8 rounded-full bg-netease-red hover:bg-netease-red/90 text-white font-semibold shadow-lg shadow-netease-red/25 hover:shadow-xl hover:shadow-netease-red/45 whitespace-nowrap"
                          >
                            <span className="btn-tilt-face flex h-full w-full items-center justify-center gap-2">
                              <Plus className="w-5 h-5 transition-transform duration-300 ease-out group-hover/create:rotate-90" />
                              创建房间
                            </span>
                          </button>
                        </div>
                      </Magnet>
                      <Magnet className="order-3 flex flex-1 sm:flex-none" strength={0.28} maxOffset={8}>
                        <div data-guide="home-join" className="flex w-full">
                          <button
                            type="button"
                            onClick={() => void openRoomDialog('join')}
                            onMouseEnter={handleBtnEnter}
                            onMouseMove={handleBtnTilt}
                            onMouseLeave={resetBtnTilt}
                            className="btn-shine btn-tilt group/join h-12 sm:h-14 w-full px-6 sm:px-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 hover:border-white/25 text-white font-medium whitespace-nowrap"
                          >
                            <span className="btn-tilt-face flex h-full w-full items-center justify-center">
                              加入
                              <ArrowRight className="h-4 w-0 ml-0 opacity-0 -translate-x-1 group-hover/join:w-4 group-hover/join:ml-1.5 group-hover/join:opacity-100 group-hover/join:translate-x-0 transition-all duration-300 ease-out" />
                            </span>
                          </button>
                        </div>
                      </Magnet>
                    </div>
                  </div>
                  </SpotlightCard>
                </BorderGlow>
              </div>
            </div>

            {error && rooms.length > 0 && (
              <div className="mt-4 flex items-center gap-2 px-5 py-3 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 text-sm animate-fade-in">
                <Activity className="w-4 h-4 shrink-0" />
                <span className="flex-1 min-w-0">{error}</span>
                <button
                  type="button"
                  onClick={() => void fetchRooms()}
                  disabled={roomsLoading}
                  className="shrink-0 text-red-300 hover:text-white underline-offset-2 hover:underline disabled:opacity-50"
                >
                  重试
                </button>
                <button
                  type="button"
                  aria-label="关闭提示"
                  onClick={() => setError('')}
                  className="shrink-0 p-0.5 rounded-full text-red-400/70 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {matchError && (
              <div className="mt-4 flex items-center gap-2 px-5 py-3 rounded-full bg-white/[0.06] border border-white/10 text-white/70 text-sm animate-fade-in">
                <Shuffle className="w-4 h-4 shrink-0 text-netease-red/80" />
                <span className="flex-1 min-w-0">{matchError}</span>
                <button
                  type="button"
                  aria-label="关闭提示"
                  onClick={() => setMatchError('')}
                  className="shrink-0 p-0.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </section>

          {/* 房间列表区（突出显示，变宽） */}
          <div className="flex items-center justify-between mb-8 border-b border-white/5 pb-5">
            <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-3">
              大厅
              {rooms.length > 0 && (
                <span className="inline-flex items-baseline gap-1 text-sm font-medium bg-white/10 text-white/80 px-3 py-1 rounded-full align-middle">
                  <RollingNumber value={rooms.length} />
                  <span>个房间</span>
                </span>
              )}
            </h2>
            <button
              type="button"
              onClick={() => void fetchRooms(false, true)}
              disabled={roomsLoading}
              className={`om-press-sm group flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-all disabled:opacity-50 ${
                refreshDone && !roomsLoading
                  ? 'border-emerald-400/30 bg-emerald-400/12 text-emerald-300'
                  : 'text-white/60 hover:text-white bg-white/5 hover:bg-white/10 border-white/5'
              }`}
            >
              {refreshDone && !roomsLoading ? (
                <span className="om-check-morph-in">
                  <Check className="w-4 h-4" strokeWidth={2.5} />
                </span>
              ) : (
                <RefreshCw className={`w-4 h-4 group-hover:rotate-180 transition-transform duration-500 ${roomsLoading ? 'animate-spin' : ''}`} />
              )}
              <span className="hidden sm:inline">{refreshDone && !roomsLoading ? '已更新' : '刷新列表'}</span>
            </button>
          </div>

          {roomsLoading && rooms.length === 0 ? (
            <div data-guide="home-lobby">
              <MusicLoading label="正在寻找房间" inline />
            </div>
          ) : error && rooms.length === 0 ? (
            <div data-guide="home-lobby" className="flex flex-col items-center justify-center py-24 px-4 text-center bg-red-500/[0.04] border border-red-500/15 rounded-[32px]">
              <div className="w-24 h-24 rounded-full bg-red-500/10 flex items-center justify-center mb-6">
                <Activity className="w-10 h-10 text-red-400/80" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-3">房间加载失败</h3>
              <p className="text-white/45 mb-8 max-w-sm">网络不稳定或服务暂时无响应。稍后重试即可，不影响你创建或加入房间。</p>
              <button
                type="button"
                onClick={() => void fetchRooms()}
                disabled={roomsLoading}
                className="flex items-center gap-2 px-8 py-4 rounded-full bg-white text-black font-bold hover:bg-white/90 hover:scale-105 transition-all disabled:opacity-50"
              >
                <RefreshCw className={`w-5 h-5 ${roomsLoading ? 'animate-spin' : ''}`} />
                重新加载
              </button>
            </div>
          ) : rooms.length === 0 ? (
            <div data-guide="home-lobby" className="flex flex-col items-center justify-center py-24 px-4 text-center bg-white/[0.01] border border-white/5 rounded-[32px]">
              <div className="w-24 h-24 rounded-full bg-white/5 flex items-center justify-center mb-6 shadow-inner">
                <Search className="w-10 h-10 text-white/20" />
              </div>
              <h3 className="text-2xl font-bold text-white mb-3">当前没有房间</h3>
              <p className="text-white/40 mb-8 max-w-sm">一切都很安静。不如由你来开启第一首歌，邀请朋友们一起来听吧。</p>
              <button
                type="button"
                onClick={() => void openRoomDialog('create')}
                className="flex items-center gap-2 px-8 py-4 rounded-full bg-white text-black font-bold hover:bg-white/90 hover:scale-105 transition-all"
              >
                <Plus className="w-5 h-5" />
                创建我的房间
              </button>
            </div>
          ) : (
            <div className="home-lobby space-y-10">
              {recentRooms.length > 0 && (
                <section>
                  <div className="flex items-center gap-2 mb-6">
                    <History className="w-5 h-5 text-sky-400" />
                    <h3 className="text-lg font-bold text-white">最近去过</h3>
                  </div>
                  {/* 这里改成了更宽的网格，最大 3 列，从而让卡片变宽 */}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6">
                    {recentRooms.map((room, index) => (
                      <div
                        key={room.id}
                        className={`home-room-grid-item${index < 9 ? ' om-home-card-in' : ''}`}
                        style={index < 9 ? { ['--card-stagger' as string]: `${index * 35}ms` } : undefined}
                      >
                        <RoomCard
                          room={room}
                          onJoin={handleRoomCardClick}
                          isScrolling={isHomeScrolling}
                          guideAnchor={index === 0}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {otherRooms.length > 0 && (
                <section>
                  {recentRooms.length > 0 && (
                    <div className="flex items-center gap-2 mb-6 mt-4">
                      <Search className="w-5 h-5 text-white/50" />
                      <h3 className="text-lg font-bold text-white/80">探索更多</h3>
                    </div>
                  )}
                  {/* 同样最大 3 列，保证宽度充足 */}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 sm:gap-6">
                    {visibleOtherRooms.map((room, index) => (
                      <div
                        key={room.id}
                        className={`home-room-grid-item${index < 9 ? ' om-home-card-in' : ''}`}
                        style={index < 9 ? { ['--card-stagger' as string]: `${Math.min(index + recentRooms.length, 8) * 35}ms` } : undefined}
                      >
                        <RoomCard
                          room={room}
                          onJoin={handleRoomCardClick}
                          isScrolling={isHomeScrolling}
                          guideAnchor={recentRooms.length === 0 && index === 0}
                        />
                      </div>
                    ))}
                  </div>
                  {visibleOtherRooms.length < otherRooms.length && (
                    <div className="mt-6 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setRoomListLimit((limit) => Math.min(otherRooms.length, limit + HOME_ROOM_PAGE_SIZE))}
                        className="rounded-full border border-white/10 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-white/65 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                      >
                        加载更多房间（已显示 {visibleOtherRooms.length}/{otherRooms.length}）
                      </button>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* 极简页脚与按需展开的站点说明/FAQ（默认单行轻巧收口，保留原生 details 语义供搜索引擎完整索引） */}
          <footer className="mt-12 border-t border-white/[0.07] pt-5 pb-4 text-xs text-white/40">
            <div className="relative">
              <details className="group">
                <summary className="inline-flex list-none items-center gap-2 text-white/45 [&::-webkit-details-marker]:hidden">
                  <span onClick={(e) => e.preventDefault()} className="cursor-default">
                    {siteSeo.siteName} · 免费在线多人同步听歌
                  </span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="inline-flex cursor-pointer items-center gap-1 text-white/55 transition-colors hover:text-white">
                    <span>关于</span>
                    <ChevronDown className="h-3.5 w-3.5 transition-transform duration-200 group-open:rotate-180" />
                  </span>
                </summary>

                <div className="mt-4 grid gap-6 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 sm:p-5 lg:grid-cols-12">
                  <div className="space-y-2.5 lg:col-span-6">
                    <h2 className="text-sm font-semibold text-white/85">{siteSeo.aboutTitle}</h2>
                    <p className="text-xs leading-relaxed text-white/55">
                      {siteSeo.aboutText}
                    </p>
                    <ul className="space-y-1 pt-0.5 text-[11px] text-white/50">
                      {siteSeo.featureList.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                          <span aria-hidden="true" className="mt-1.5 h-1 w-1 flex-shrink-0 rounded-full bg-white/30" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-2 lg:col-span-6">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-white/85">常见问题</h2>
                      <Link to="/guide" className="text-[11px] text-white/50 transition-colors hover:text-white">
                        查看全部常见问题 →
                      </Link>
                    </div>
                    <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.07] bg-white/[0.015]">
                      {siteSeo.homeFaqs.map((faq) => (
                        <details key={faq.q} className="group/faq px-3.5 py-2">
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-white/75 transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                            <span>{faq.q}</span>
                            <ChevronDown className="h-3 w-3 flex-shrink-0 text-white/35 transition-transform duration-200 group-open/faq:rotate-180" />
                          </summary>
                          <p className="mt-1.5 text-xs leading-relaxed text-white/50">
                            {faq.a}
                          </p>
                        </details>
                      ))}
                    </div>
                  </div>
                </div>
              </details>

              <nav
                aria-label="站点导航"
                className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-white/45 lg:mt-0 lg:absolute lg:top-0 lg:right-0"
              >
                <Link to="/together" className="transition-colors hover:text-white">一起听场景</Link>
                <Link to="/compare" className="transition-colors hover:text-white">方案对比</Link>
                <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
                <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
                <Link to="/changelog" className="transition-colors hover:text-white">更新日志</Link>
                <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-white">
                  GitHub
                </a>
                {siteSeo.alternateOrigin && (
                  <a
                    href={`${siteSeo.alternateOrigin}/`}
                    rel="alternate"
                    className="transition-colors hover:text-white"
                  >
                    {siteSeo.localeRole === 'china' ? '海外国际站' : siteSeo.localeRole === 'global' ? '国内高速站' : '镜像线路'}
                  </a>
                )}
              </nav>
            </div>
          </footer>
        </div>
      </main>

      {/* 弹窗: 创建房间 */}
      {showCreate && (
        <Modal title="创建新房间" onClose={() => { setShowCreate(false); setCreateRoomName(''); setCreatePassword(''); setModalError(''); }}>
          <form
            className="space-y-5"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              if (!actionLoading) void handleCreate();
            }}
          >
            <div>
              <label className="block text-sm font-medium text-white/60 mb-2 pl-1">给房间起个名字</label>
              <input
                type="text"
                name="om-room-name"
                value={createRoomName}
                onChange={(e) => { setCreateRoomName(e.target.value); if (modalError) setModalError(''); }}
                placeholder="例如：周杰伦专场、深夜EMO"
                maxLength={20}
                className={inputCls}
                autoFocus
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-form-type="other"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-white/60 mb-2 pl-1">访问密码 <span className="text-white/30 font-normal">(可选，至少 4 位)</span></label>
              <input
                type="text"
                inputMode="text"
                name="om-room-gate"
                value={createPassword}
                onChange={(e) => { setCreatePassword(e.target.value); if (modalError) setModalError(''); }}
                placeholder="留空即为公开房间"
                maxLength={32}
                className={`${inputCls} om-secret-input`}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                data-1p-ignore
                data-lpignore="true"
                data-bwignore="true"
                data-form-type="other"
              />
            </div>
            {modalError && (
              <div key={modalErrorSeq} className="om-micro-shake flex items-center gap-2 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                <Activity className="w-4 h-4 flex-shrink-0" />
                {modalError}
              </div>
            )}
            <button
              type="submit"
              disabled={actionLoading}
              className="om-press-sm w-full flex items-center justify-center gap-2 bg-white text-black hover:bg-gray-200 disabled:opacity-50 font-bold py-4 rounded-2xl transition-all mt-2"
            >
              {actionLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
              开启音乐之旅
            </button>
          </form>
        </Modal>
      )}

      {/* 弹窗: 加入房间 */}
      {showJoin && (
        <Modal title="加入房间" onClose={() => { setShowJoin(false); setJoinCode(''); setJoinPassword(''); setModalError(''); }}>
          <form
            className="space-y-5"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              if (!actionLoading) void handleJoinByCode();
            }}
          >
            <div>
              <label className="block text-sm font-medium text-white/60 mb-2 pl-1">房间代码</label>
              <input
                type="text"
                name="om-room-code"
                value={joinCode}
                onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); if (modalError) setModalError(''); }}
                placeholder="输入 6 位房间号"
                maxLength={6}
                className={`${inputCls} uppercase tracking-[0.2em] font-mono text-center text-lg`}
                autoFocus
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-form-type="other"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-white/60 mb-2 pl-1">房间密码 <span className="text-white/30 font-normal">(如未上锁请留空)</span></label>
              <input
                type="text"
                inputMode="text"
                name="om-room-gate-join"
                value={joinPassword}
                onChange={(e) => { setJoinPassword(e.target.value); if (modalError) setModalError(''); }}
                placeholder="输入密码"
                maxLength={32}
                className={`${inputCls} om-secret-input`}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                data-1p-ignore
                data-lpignore="true"
                data-bwignore="true"
                data-form-type="other"
              />
            </div>
            {modalError && (
              <div key={modalErrorSeq} className="om-micro-shake flex items-center gap-2 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                <Activity className="w-4 h-4 flex-shrink-0" />
                {modalError}
              </div>
            )}
            <button
              type="submit"
              disabled={actionLoading}
              className="om-press-sm w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 border border-white/10 disabled:opacity-50 text-white font-bold py-4 rounded-2xl transition-all mt-2"
            >
              {actionLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ArrowRight className="w-5 h-5" />}
              立即加入
            </button>
          </form>
        </Modal>
      )}

      {downloadModalOpen && (
        <Suspense fallback={null}>
          <ClientDownloadModal open onClose={() => setDownloadModalOpen(false)} />
        </Suspense>
      )}
      {contributionOpen && (
        <Suspense fallback={null}>
          <MusicContributionModal open onClose={() => setContributionOpen(false)} defaultProvider={nickname} enabledPlatforms={contributionPlatforms} />
        </Suspense>
      )}
      {donationOpen && (
        <Suspense fallback={null}>
          <DonationShowcase
            open
            onClose={() => setDonationOpen(false)}
            donations={donations}
            loading={donationsLoading}
          />
        </Suspense>
      )}

      {entryReady && siteAnnouncementOpen && (
        <Suspense fallback={null}>
          <SiteAnnouncementPopup
            open
            title={siteAnnouncement?.title}
            text={siteAnnouncement?.text || ''}
            imageUrl={siteAnnouncement?.imageUrl}
            onClose={handleCloseSiteAnnouncement}
          />
        </Suspense>
      )}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {entryReady && (
        <Suspense fallback={null}>
          <UserGuideTour scope="home" paused={siteAnnouncementOpen || accountPanelOpen || showCreate || showJoin || donationOpen || contributionOpen} delayMs={1000} />
        </Suspense>
      )}
    </div>
  );
}
