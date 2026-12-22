import { memo, useState, useEffect, useLayoutEffect, useCallback, useDeferredValue, useRef, useMemo, Suspense } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { createPortal } from 'react-dom';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import MusicLoading from '../components/MusicLoading';
import { mergeFavoriteImportStats } from '../lib/favoriteImport';
import { filterCrossPlatformDuplicates, type FavoriteDuplicateMode } from '../lib/favoriteDuplicates';

import { useParams, useNavigate, useLocation } from 'react-router-dom';

import { Search, Loader2, Check, LogOut, X, Heart, Plus, Download, ListMusic, Upload, History, ListPlus, Pencil, Share2, Lock, LockOpen, ChevronLeft, SlidersHorizontal, Shield, Maximize2, Smartphone, ImagePlus, MoreHorizontal, RefreshCw, Users, Trash2, Shuffle, Dices, Megaphone, Radio, Library, Cloud, Disc3, BarChart3 } from 'lucide-react';
import { copyToClipboard } from '../lib/copyToClipboard';
import { isSongInRoomQueue } from '../lib/roomSongStatus';

import { searchAllSongs, getAvailableSources, getSongByShareLink, listRooms, type SearchFilterMode } from '../api/music';
import { importPlaylist, searchPlaylists, type PlaylistSearchItem, type PlaylistPlatform, type PlaylistChannelFilter as PlaylistChannelFilterMode } from '../api/music/playlist';
import {
  albumKey,
  albumSourceToPlatform,
  importAlbum,
  searchAlbums,
  toFavoriteAlbumInput,
  type AlbumChannelFilter as AlbumChannelFilterMode,
  type AlbumPlatform,
  type AlbumSearchItem,
} from '../api/music/album';
import { fetchDjPrograms, type DjRadioItem } from '../api/music/djRadio';
import { fetchMyLibraryAccounts } from '../api/myMusicLibrary';
import {
  bindPersonalMusicAccount,
  checkPersonalMusicQr,
  createPersonalMusicQr,
  setPersonalMusicShared,
  unbindPersonalMusicAccount,
} from '../api/accountMusic';
import type { MusicAccountPlatform } from '../lib/musicAccountQr';
import { getRecommendedPlaylists } from '../lib/recommendedPlaylists';
import { getDjRadiosByMode } from '../lib/djRadios';
import { normalizeFmMode, normalizeFmSource, type FmSource } from '../api/music/fmMode';
import { refreshQualityCapabilities } from '../api/music/quality';
import { addSongsToQueue, formatBulkAddToast } from '../lib/addSongsToQueue';
import { rememberPlaylistImportHistory } from '../lib/playlistImportHistory';
import { detectPlaylistLink } from '../lib/playlistLink';
import { detectAlbumLink } from '../lib/albumLink';
import { detectSongLink } from '../lib/songLink';
import { consumeLinuxdoReturnParam, fetchLinuxdoStatus, type LinuxdoBinding } from '../lib/linuxdoAuth';
import { consumeGithubReturnParam, fetchGithubStatus, type GithubBinding } from '../lib/githubAuth';
import { fetchWechatUinStatus, type WechatUinBinding } from '../lib/wechatUinAuth';
import { hasAnonymousAccess } from '../lib/accountAccessSession';

import type { BannedSong, FavoriteAlbum, FavoriteSong, ForbiddenWord, MusicSource, RoomAudioQuality, RoomMemberSettings, RoomMemberTier, RoomMusicAccounts, RoomSummary, RoomUser, SearchResult, Song, SongHistoryItem, UnfinishedSongsPrompt } from '../types';

import type { MusicProviderMeta } from '../api/music/types';

import { useRoomStore } from '../stores/roomStore';
import { usePureModeStore } from '../stores/pureModeStore';
import { useImmersiveModeStore } from '../stores/immersiveModeStore';

import { useSocket } from '../hooks/useSocket';
import { useFavorites } from '../hooks/useFavorites';
import { createRandomNickname } from '../lib/randomNickname';
import { usePageSeo } from '../lib/seo';
import {
  applyPureModeDisguise,
  clearPureModeDisguise,
} from '../lib/roomPureMode';
import { normalizeDislikeSkipMode } from '../lib/dislikeSkip';

import { songKey, getCoverUrl, getTrackKey } from '../api/music';
import { resizeCoverUrl } from '../lib/coverUrl';
import SongCover from '../components/SongCover';
import { fileToRoomCoverDataUrl, isSupportedRoomCoverFile } from '../lib/roomCoverImage';

import AudioEngine from '../components/AudioEngine';
import { DesktopLyricsHost } from '../components/DesktopLyricsPiP';
import NativeWebViewBridge from '../components/NativeWebViewBridge';

import SourceBadge from '../components/SourceBadge';
import RollingNumber from '../components/RollingNumber';
import SearchFilterSelect from '../components/SearchFilterSelect';
import PlaylistChannelFilter from '../components/PlaylistChannelFilter';
import PageNumberPagination from '../components/PageNumberPagination';
import SearchSkeleton from '../components/SearchSkeleton';
import PlaylistSearchList from '../components/PlaylistSearchList';
import AlbumSearchList from '../components/AlbumSearchList';
import SongResultList from '../components/SongResultList';
import SongResultRow from '../components/SongResultRow';
import SearchInputWithSuggestions, { type SelectedMusicSuggestion } from '../components/SearchInputWithSuggestions';
import { addSearchHistory, readSearchHistory, writeSearchHistory, type SearchHistoryMode } from '../lib/searchHistory';
import {
  getStoredSongResultPageSize,
  setStoredSongResultPageSize,
  type SongResultPageSize,
} from '../lib/songResultPagination';
import ConfirmModal from '../components/ConfirmModal';
import { modalEventBoundary } from '../components/Modal';
import FavoriteButton from '../components/FavoriteButton';
import PageSizeSelect from '../components/PageSizeSelect';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useCancelableQueueKeys, useRoomSongKeySets } from '../hooks/useRoomSongKeySets';
import { useProgressiveRenderCount, useVirtualListWindow } from '../hooks/useVirtualListWindow';
import { useSongHistoryStore } from '../stores/songHistoryStore';

import RoomFmModeBadge from '../components/RoomFmModeBadge';
import type { SongRequestSettings } from '../components/RoomSettingsModal';
import RoomQualityBadge from '../components/RoomQualityBadge';
import { useSiteFeaturesStore } from '../stores/siteFeaturesStore';
import { resolveEffectiveAudioQuality, useUserQualityStore } from '../stores/userQualityStore';
import { invalidateUnloadedSongUrlCache, prefetchUpcomingFromRoom } from '../lib/songPreloadCache';
import { stopSongPreview } from '../lib/songPreviewPlayer';
import { DEFAULT_MEMBER_SETTINGS } from '../lib/memberTierPresets';
import { getSongRequestBlockReason } from '../lib/roomPermissions';
import { markAnnouncementSeen, shouldAutoShowAnnouncement } from '../lib/announcementSeen';
import JumpRequestBanner from '../components/JumpRequestBanner';
import Toast from '../components/Toast';
import ShareSongCardModal from '../components/ShareSongCardModal';
import QueueSystemToast, { UpcomingSongNotice } from '../components/QueueSystemToast';
import QueueTip from '../components/queue/QueueTip';
import Tooltip from '../components/Tooltip';
import RoomThemeColorPicker from '../components/RoomThemeColorPicker';
import UserRoleMarks from '../components/UserRoleMarks';
import { getRecentRoomIds, rememberRoomVisit } from '../lib/recentRooms';
import { sortRoomSwitcherRooms } from '../lib/roomSwitcher';
import { ensureRoomChromeInit } from '../lib/roomChromeInit';
import { buildRoomSharePayload } from '../lib/roomShare';
import RoomShareModal from '../components/RoomShareModal';
import {
  getStoredRoomPassword,
  parseRoomPasswordFromSearch,
  rememberRoomPassword,
  clearStoredRoomPassword,
  stripRoomPasswordFromSearch,
} from '../lib/roomPassword';
import { isMobileDevice } from '../lib/audioUnlock';
import { exitDocumentFullscreen } from '../lib/browserFullscreen';
import {
  readRoomVisualFx,
  roomAmbientGlassClass,
  roomVisualModeUsesTransparentChrome,
  readRoomVisualMode,
  writeRoomVisualMode,
  shouldProxySongPlaybackUrl,
  DEFAULT_ROOM_VISUAL_FX,
  type RoomVisualFxSettings,
  type RoomVisualMode,
} from '../lib/roomVisualPreset';
import {
  immersiveGlassChip,
  immersiveGlassListRow,
  immersiveGlassModal,
  immersiveGlassSheetHeader,
  immersiveGlassListFooter,
} from '../lib/immersiveGlass';

const PlayerPage = lazyWithRetry(() => import('../components/PlayerPage'), 'PlayerPage');
const ListeningCardModal = lazyWithRetry(() => import('../components/ListeningCardModal'), 'ListeningCardModal');
const PlaylistImportModal = lazyWithRetry(() => import('../components/PlaylistImportModal'), 'PlaylistImportModal');
const loadRecommendedPlaylistsDrawer = () => import('../components/RecommendedPlaylistsDrawer');
const loadDjRadioDrawer = () => import('../components/DjRadioDrawer');
const loadAccountMusicLibraryDrawer = () => import('../components/AccountMusicLibraryDrawer');
const RecommendedPlaylistsDrawer = lazyWithRetry(loadRecommendedPlaylistsDrawer, 'RecommendedPlaylistsDrawer');
const DjRadioDrawer = lazyWithRetry(loadDjRadioDrawer, 'DjRadioDrawer');
const AccountMusicLibraryDrawer = lazyWithRetry(loadAccountMusicLibraryDrawer, 'AccountMusicLibraryDrawer');
const ClientDownloadModal = lazyWithRetry(() => import('../components/ClientDownloadModal'), 'ClientDownloadModal');
const RoomMemberModal = lazyWithRetry(() => import('../components/RoomMemberModal'), 'RoomMemberModal');
const RoomSettingsModal = lazyWithRetry(() => import('../components/RoomSettingsModal'), 'RoomSettingsModal');
const RoomVisualFxPanel = lazyWithRetry(() => import('../components/RoomVisualFxPanel'), 'RoomVisualFxPanel');
const RoomImmersiveShell = lazyWithRetry(() => import('../components/immersive/RoomImmersiveShell'), 'RoomImmersiveShell');
const ImmersiveFxSettingsPanel = lazyWithRetry(() => import('../components/immersive/ImmersiveFxSettingsPanel'), 'ImmersiveFxSettingsPanel');
const ImmersiveExitModal = lazyWithRetry(() => import('../components/immersive/ImmersiveExitModal'), 'ImmersiveExitModal');
const ImmersiveTransitionOverlay = lazyWithRetry(() => import('../components/immersive/ImmersiveTransitionOverlay'), 'ImmersiveTransitionOverlay');

function isFavoriteShareCode(value: string) {
  return /^[A-Za-z0-9_-]{8}$/.test(value);
}
const ChatPanel = lazyWithRetry(() => import('../components/ChatPanel'), 'ChatPanel');
const PureModeChatDock = lazyWithRetry(() => import('../components/PureModeChatDock'), 'PureModeChatDock');
const QueuePanel = lazyWithRetry(() => import('../components/QueuePanel'), 'QueuePanel');
const HotSongPanel = lazyWithRetry(() => import('../components/HotSongPanel'), 'HotSongPanel');
const OnlineUsers = lazyWithRetry(() => import('../components/OnlineUsers'), 'OnlineUsers');
const RoomAmbientBackground = lazyWithRetry(() => import('../components/RoomAmbientBackground'), 'RoomAmbientBackground');
const MiniPlayer = lazyWithRetry(() => import('../components/MiniPlayer'), 'MiniPlayer');
const RoomQualityModal = lazyWithRetry(() => import('../components/RoomQualityModal'), 'RoomQualityModal');
const RoomAnnouncementPopup = lazyWithRetry(() => import('../components/RoomAnnouncementPopup'), 'RoomAnnouncementPopup');

let roomShellPreload: Promise<void> | null = null;
let roomShellReadyLoaded = false;

export function preloadRoomShell() {
  const needsImmersivePreload = useImmersiveModeStore.getState().enabled;
  if (roomShellReadyLoaded && (!needsImmersivePreload || RoomImmersiveShell.isLoaded())) {
    return Promise.resolve();
  }
  if (!roomShellPreload) {
    roomShellPreload = Promise.all([
      ChatPanel.preload(),
      MiniPlayer.preload(),
      OnlineUsers.preload(),
      QueuePanel.preload(),
      RoomAmbientBackground.preload(),
      HotSongPanel.preload(),
      ...(needsImmersivePreload
        ? [
          RoomImmersiveShell.preload(),
          ImmersiveFxSettingsPanel.preload(),
          ImmersiveTransitionOverlay.preload(),
        ]
        : []),
    ]).then((results) => {
      if (results.every(Boolean)) {
        roomShellReadyLoaded = true;
      } else {
        roomShellPreload = null;
      }
    }).catch((error) => {
      roomShellPreload = null;
      throw error;
    });
  }
  return roomShellPreload;
}

function ensureGalaxyAudioOutputLazy() {
  void import('../components/galaxy/lib/galaxyAudio').then((m) => m.ensureGalaxyAudioOutput());
}

import {
  commitRoomVisualFx,
  patchRoomVisualFx,
  roomVisualFxLive,
} from '../lib/roomVisualFxLive';
import { getSharedAudio, resetSharedAudioElement, setSharedAudioRouting } from '../lib/audioElement';
import { isWebAudioSafeMediaUrl } from '../lib/mediaProxyUrl';
import { useAudioStore } from '../stores/audioStore';
import { markGuideFeatureUsed } from '../lib/userGuide';
import UserGuideTour from '../components/UserGuideTour';
import {
  createEnterSteps,
  createExitSteps,
  ensureMinimumLoadingDuration,
  IMMERSIVE_REVEAL_IN_MS,
  IMMERSIVE_REVEAL_OUT_MS,
  immersiveTimingCssVars,
  runImmersiveEnterPrep,
  runImmersiveExitPrep,
  type ImmersiveTransitionState,
} from '../lib/immersiveTransition';


const EMPTY_BANNED_SONGS: BannedSong[] = [];
const EMPTY_FORBIDDEN_WORDS: ForbiddenWord[] = [];
const EMPTY_ROOM_USERS: RoomUser[] = [];
const EMPTY_MUSIC_ACCOUNTS: RoomMusicAccounts = { netease: null, tencent: null, kugou: null, qishui: null };

function isCompactLabelHidden(anchor: HTMLElement): boolean {
  const label = anchor.querySelector<HTMLElement>('[data-compact-label]');
  return !label || label.offsetParent === null;
}

function mapImportedSource(source: unknown): MusicSource {
  if (source === 'wy' || source === 'netease') return 'netease';
  if (source === 'qq' || source === 'tencent') return 'tencent';
  if (source === 'kugou') return 'kugou';
  return 'netease';
}

function normalizeImportedFavorite(raw: unknown): Song | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, any>;
  const id = String(item.id || item.mediaMid || '').trim();
  const name = String(item.name || '').trim();
  const artist = String(item.artist || item.album?.artist || '').trim();
  if (!id || !name) return null;
  return {
    id,
    source: mapImportedSource(item.source),
    name,
    artist: artist || '未知歌手',
    album: typeof item.album?.name === 'string' ? item.album.name : undefined,
    pic: String(item.pictureUrl || item.pic || item.album?.pictureUrl || '').trim() || undefined,
    duration: Number.isFinite(Number(item.duration)) ? Number(item.duration) : undefined,
    lrc: typeof item.lyric === 'string' ? item.lyric : undefined,
  };
}

function parseFavoriteImportJson(text: string): Song[] {
  const parsed = JSON.parse(text) as unknown;
  const rawItems = Array.isArray(parsed) ? parsed : Object.values(parsed as Record<string, unknown> || {});
  return rawItems.map(normalizeImportedFavorite).filter(Boolean) as Song[];
}

function chunkSongs<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function formatHistoryTime(time: number) {
  if (!time) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(time));
  } catch {
    return '';
  }
}

const FAVORITES_IMPORT_BATCH_SIZE = 500;
const FAVORITES_PAGE_SIZE_OPTIONS = [15, 30, 50, 100] as const;
type FavoritesPageSize = (typeof FAVORITES_PAGE_SIZE_OPTIONS)[number];
const DEFAULT_FAVORITES_PAGE_SIZE: FavoritesPageSize = 15;
type SearchMode = 'song' | 'playlist' | 'album';

interface PlaylistSearchBackup {
  keyword: string;
  results: PlaylistSearchItem[];
  page: number;
  total: number;
  channel: PlaylistChannelFilterMode;
  pageSize: SongResultPageSize;
}

interface AlbumSearchBackup {
  keyword: string;
  results: AlbumSearchItem[];
  page: number;
  total: number;
  channel: AlbumChannelFilterMode;
  pageSize: SongResultPageSize;
}

type SearchDetailOrigin = 'radio' | 'recommend-playlist' | 'favorite-albums';

const RoomOnlineUsersBridge = memo(function RoomOnlineUsersBridge({
  onNotice,
}: {
  onNotice: (message: string, type?: 'success' | 'error') => void;
}) {
  const snapshot = useRoomStore(useShallow((s) => {
    const r = s.room;
    if (!r) return null;
    return { users: r.users, creatorId: r.creatorId, memberTiers: r.memberTiers };
  }));
  if (!snapshot) return null;
  return (
    <OnlineUsers
      users={snapshot.users}
      creatorId={snapshot.creatorId}
      memberTiers={snapshot.memberTiers}
      onNotice={onNotice}
    />
  );
});

const RoomOnlineCountBadge = memo(function RoomOnlineCountBadge() {
  const userCount = useRoomStore((s) => s.room?.userCount ?? 0);
  return (
    <span className="inline-flex items-baseline gap-0.5">
      <RollingNumber value={userCount} />
      <span>人在线</span>
    </span>
  );
});


export default function Room() {
  const { roomId } = useParams<{ roomId: string }>();

  const navigate = useNavigate();

  const location = useLocation();

  const urlPassword = parseRoomPasswordFromSearch(location.search);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [joinPasswordOverride, setJoinPasswordOverride] = useState<string | undefined>(undefined);
  const [needsPasswordPrompt, setNeedsPasswordPrompt] = useState(false);
  const [ignoreUrlPassword, setIgnoreUrlPassword] = useState(false);

  const accountId = useRoomStore((s) => s.nicknameAccountId);
  const statePassword = (location.state as { password?: string } | null)?.password;
  const roomPassword = useMemo(
    () =>
      joinPasswordOverride
      || statePassword
      || (!ignoreUrlPassword ? urlPassword : undefined)
      || getStoredRoomPassword(roomId, accountId),
    [accountId, ignoreUrlPassword, joinPasswordOverride, roomId, statePassword, urlPassword],
  );

  // 切换房间时重置密码输入、错误状态与全屏歌词展开态，避免残留上一个房间的状态
  useEffect(() => {
    setPasswordDraft('');
    setJoinPasswordOverride(undefined);
    setNeedsPasswordPrompt(false);
    setIgnoreUrlPassword(false);
    setJoinError('');
    useRoomStore.getState().setShowPlayer(false);
  }, [roomId]);

  // 分享链接带 ?pwd= 时立刻写入 sessionStorage 并清掉 URL，降低历史/Referer 泄露
  useEffect(() => {
    if (!roomId) return;
    const fromUrl = parseRoomPasswordFromSearch(location.search);
    if (!fromUrl) return;
    rememberRoomPassword(roomId, fromUrl, useRoomStore.getState().nicknameAccountId);
    const nextSearch = stripRoomPasswordFromSearch(location.search);
    if (nextSearch === location.search) return;
    navigate(
      { pathname: location.pathname, search: nextSearch },
      { replace: true, state: location.state },
    );
  }, [roomId, location.pathname, location.search, location.state, navigate]);

  const room = useRoomStore(useShallow((s) => {
    const r = s.room;
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      creatorId: r.creatorId,
      ownerAccountId: r.ownerAccountId,
      hasPassword: r.hasPassword,
      isLocked: r.isLocked,
      current: r.current,
      isPlaying: r.isPlaying,
      randomLoading: r.randomLoading,
      randomError: r.randomError,
      audioQuality: r.audioQuality,
      playbackRate: r.playbackRate,
      customCoverUrl: r.customCoverUrl,
      announcementEnabled: r.announcementEnabled,
      announcementText: r.announcementText,
      fmSource: r.fmSource,
      neteaseFmMode: r.neteaseFmMode,
      fmModeBeforeOff: r.fmModeBeforeOff,
      playlistRoaming: r.playlistRoaming,
      chatHistoryVisibleOnJoin: r.chatHistoryVisibleOnJoin,
      chatShowAvatars: r.chatShowAvatars,
      hideIpLocation: r.hideIpLocation,
      joinNoticeEnabled: r.joinNoticeEnabled,
      joinNoticeCooldownSec: r.joinNoticeCooldownSec,
      roomAi: r.roomAi,
      roomAiEnabled: r.roomAiEnabled,
      roomAiDeskPetEnabled: r.roomAiDeskPetEnabled,
      roomAiBotName: r.roomAiBotName,
      roomAiPersona: r.roomAiPersona,
      songRequestEnabled: r.songRequestEnabled,
      queueLikeSortEnabled: r.queueLikeSortEnabled,
      memberJumpEnabled: r.memberJumpEnabled,
      memberSeekEnabled: r.memberSeekEnabled,
      memberPauseEnabled: r.memberPauseEnabled,
      systemMediaPlayBound: r.systemMediaPlayBound,
      systemMediaSkipBound: r.systemMediaSkipBound,
      dislikeSkipMode: r.dislikeSkipMode,
      dislikeSkipThreshold: r.dislikeSkipThreshold,
      dislikeSkipPercent: r.dislikeSkipPercent,
      clearSongsOnLeaveEnabled: r.clearSongsOnLeaveEnabled,
      clearSongsOnLeaveDelaySec: r.clearSongsOnLeaveDelaySec,
      deferOfflineRequesterSongs: r.deferOfflineRequesterSongs,
      songRequestMinStaySec: r.songRequestMinStaySec,
      songRequestMaxPerUser: r.songRequestMaxPerUser,
      songRequestCooldownSec: r.songRequestCooldownSec,
      queueMaxLength: r.queueMaxLength,
      bannedSongs: r.bannedSongs,
      forbiddenWords: r.forbiddenWords,
      maxAdmins: r.maxAdmins,
      adminSelfManageMemberTierEnabled: r.adminSelfManageMemberTierEnabled,
      protectedFromDestroy: r.protectedFromDestroy,
      permanentApplication: r.permanentApplication,
      musicAccounts: r.musicAccounts,
    };
  }));
  const queueLength = useRoomStore((s) => s.room?.queue.length ?? 0);
  const myMemberTier = useRoomStore((s) => (s.mySocketId ? s.room?.memberTiers?.[s.mySocketId] : undefined));
  const nickname = useRoomStore((s) => s.nickname);
  const showPlayer = useRoomStore((s) => s.showPlayer);
  const setShowPlayer = useRoomStore((s) => s.setShowPlayer);
  const isOwner = useRoomStore((s) => s.isOwner);
  const isAdmin = useRoomStore((s) => s.isAdmin);
  const canControlPlayback = useRoomStore((s) => s.canControlPlayback);
  const mySocketId = useRoomStore((s) => s.mySocketId);
  const exitReason = useRoomStore((s) => s.exitReason);

  const pureMode = usePureModeStore((s) => s.enabled);
  const setPureModeEnabled = usePureModeStore((s) => s.setEnabled);
  const immersiveMode = useImmersiveModeStore((s) => s.enabled);
  const setImmersiveModeEnabled = useImmersiveModeStore((s) => s.setEnabled);
  const setImmersiveQualityCapActive = useImmersiveModeStore((s) => s.setQualityCapActive);
  const [purePlayerHidden, setPurePlayerHidden] = useState(false);

  const roomPageTitle = room?.name ? `${room.name} 房间` : '正在加入房间';

  usePageSeo({
    title: roomPageTitle,
    description: room?.current
      ? `正在播放「${room.current.name}」— 加入 ${room.name} 多人同步听歌、点歌、聊天`
      : '多人实时同步听歌、搜索点歌、歌词滚动、房间聊天',
    path: roomId ? `/room/${roomId}` : undefined,
    noindex: true,
  });

  const { joinRoom, addSong, addSongs, removeSong, leaveRoom, shareSongToChat, createFavoriteShare, revokeFavoriteShare, previewFavoriteShare, importFavoriteShare, renameRoomName, setRoomLock, setRoomFmMode, setRoomPlaylistRoaming, setRoomAnnouncement, setRoomCustomCover, setChatHistoryVisibleOnJoin, setChatShowAvatars, setRoomHideIpLocation, setRoomJoinNotice, setRoomAiSettings, setRoomMaxAdmins, setRoomAdminSelfManageMemberTier, setRoomPlaybackRate, setSongRequestEnabled, unbanRoomSong, addRoomForbiddenWord, removeRoomForbiddenWord, setRoomMemberTier, removeRoomMemberTier, setRoomMemberSettings, loadSongHistory, transferOwner, destroyRoom, restoreUnfinishedSongs, clearUnfinishedSongs, applyRoomPermanent, cancelRoomPermanent, clearQueue, shuffleQueue, createMusicAccountQr, checkMusicAccountQr, bindMusicAccount, listMusicAccounts, setMusicAccountShared, unbindMusicAccount, skipSong, togglePlay } = useSocket();
  const {
    favoriteIds,
    favoriteAlbums,
    favoriteAlbumIds,
    toggleFavorite,
    toggleFavoriteAlbum,
    listFavorites,
    listFavoriteAlbums,
    setFavoriteCategory,
    importFavorites,
    applyFavorites,
    favorites: cachedFavorites,
    categories: favoriteCategories,
    listCategories,
    addCategory,
    renameCategory,
    deleteCategory,
  } = useFavorites();
  const { queueKeys, playedKeys } = useRoomSongKeySets();
  const currentSongKey = room?.current ? songKey(room.current) : '';
  const isCurrentUserReadOnly = useRoomStore((s) =>
    Boolean(s.room?.users.find((user) => user.id === s.mySocketId)?.readOnly),
  );
  const cancelableQueueKeys = useCancelableQueueKeys(
    isCurrentUserReadOnly,
    canControlPlayback,
    mySocketId,
    nickname,
  );



  const [sources, setSources] = useState<MusicProviderMeta[]>([]);
  const [sourcesLoaded, setSourcesLoaded] = useState(false);
  const enabledFmSources = useMemo(
    () => sources
      .map((source) => source.id)
      .filter((source): source is FmSource => source === 'netease' || source === 'tencent' || source === 'kugou' || source === 'qishui'),
    [sources],
  );
  const activeFmSource = useMemo(() => {
    const source = normalizeFmSource(room?.fmSource);
    return enabledFmSources.includes(source) ? source : (enabledFmSources[0] || source);
  }, [enabledFmSources, room?.fmSource]);
  const searchableSourceIds = useMemo(
    () => sources.filter((s) => s.supportsSearch).map((s) => s.id),
    [sources],
  );
  const searchableCount = searchableSourceIds.length;
  const qqImportEnabled = useMemo(
    () => sources.some((s) => s.id === 'tencent' && s.supportsSearch),
    [sources],
  );
  const neteaseEnabled = useMemo(
    () => sources.some((s) => s.id === 'netease'),
    [sources],
  );
  // 音源清单尚未拉回前先乐观允许网易热榜，避免进房首帧闪跳到「平台」并多发一次无用热榜请求
  const hotNeteaseEnabled = !sourcesLoaded || neteaseEnabled;

  const [query, setQuery] = useState('');
  const [songSearchHistory, setSongSearchHistory] = useState<string[]>(() => readSearchHistory('song'));
  const [playlistSearchHistory, setPlaylistSearchHistory] = useState<string[]>(() => readSearchHistory('playlist'));
  const [albumSearchHistory, setAlbumSearchHistory] = useState<string[]>(() => readSearchHistory('album'));

  const [results, setResults] = useState<SearchResult[]>([]);

  const [searching, setSearching] = useState(false);
  const [playlistSearchLoading, setPlaylistSearchLoading] = useState(false);
  const [albumSearchLoading, setAlbumSearchLoading] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [shellReady, setShellReady] = useState(() => roomShellReadyLoaded);

  const [addingId, setAddingId] = useState<string | null>(null);
  const cancelSongPendingRef = useRef(false);
  const [addingPage, setAddingPage] = useState(false);
  const [listPageSongs, setListPageSongs] = useState<SearchResult[]>([]);
  const [clearQueueConfirmOpen, setClearQueueConfirmOpen] = useState(false);
  const [clearingQueue, setClearingQueue] = useState(false);
  const [unfinishedSongsPrompt, setUnfinishedSongsPrompt] = useState<UnfinishedSongsPrompt | null>(null);
  const [unfinishedSongsBusy, setUnfinishedSongsBusy] = useState<'restore' | 'clear' | null>(null);
  const [shufflingQueue, setShufflingQueue] = useState(false);
  const [shuffleFlipSeq, setShuffleFlipSeq] = useState(0);
  const [diceRollSeq, setDiceRollSeq] = useState(0);
  const [roomCodeCopied, setRoomCodeCopied] = useState(false);
  const roomCodeCopiedTimerRef = useRef<number | null>(null);
  const [queueSearchOpen, setQueueSearchOpen] = useState(false);
  useEffect(() => () => {
    if (roomCodeCopiedTimerRef.current !== null) window.clearTimeout(roomCodeCopiedTimerRef.current);
  }, []);
  const handleToggleQueueSearch = useCallback(() => {
    markGuideFeatureUsed('room-queue');
    setQueueSearchOpen((prev) => !prev);
  }, []);
  const handleCloseQueueSearch = useCallback(() => {
    setQueueSearchOpen(false);
  }, []);

  const [sharePayload, setSharePayload] = useState<{ url: string; text: string } | null>(null);
  const [searchedKeyword, setSearchedKeyword] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('song');
  const [activeSearchMode, setActiveSearchMode] = useState<SearchMode>('song');
  const [overlaySearchMode, setOverlaySearchMode] = useState<SearchMode>('song');
  const [overlayQuery, setOverlayQuery] = useState('');
  const rememberSearch = useCallback((mode: SearchHistoryMode, keyword: string) => {
    const setter = mode === 'song'
      ? setSongSearchHistory
      : mode === 'playlist'
        ? setPlaylistSearchHistory
        : setAlbumSearchHistory;
    setter((current) => addSearchHistory(current, keyword));
  }, []);
  useEffect(() => writeSearchHistory('song', songSearchHistory), [songSearchHistory]);
  useEffect(() => writeSearchHistory('playlist', playlistSearchHistory), [playlistSearchHistory]);
  useEffect(() => writeSearchHistory('album', albumSearchHistory), [albumSearchHistory]);
  const prevOverlayOpenRef = useRef(false);
  const songSearchRequestRef = useRef(0);
  const songSearchAbortRef = useRef<AbortController | null>(null);
  const songArtistFilterRef = useRef<string | undefined>(undefined);
  useEffect(() => () => {
    songSearchRequestRef.current += 1;
    songSearchAbortRef.current?.abort();
  }, []);
  const [searchFilterMode, setSearchFilterMode] = useState<SearchFilterMode>('smart');
  const [playlistImportOpen, setPlaylistImportOpen] = useState(false);
  const [recommendDrawerOpen, setRecommendDrawerOpen] = useState(false);
  const [djRadioDrawerOpen, setDjRadioDrawerOpen] = useState(false);
  const [accountLibraryOpen, setAccountLibraryOpen] = useState(false);
  const [accountLibraryInitialPlatform, setAccountLibraryInitialPlatform] = useState<MusicAccountPlatform | null>(null);
  const [personalMusicAccounts, setPersonalMusicAccounts] = useState<RoomMusicAccounts>(EMPTY_MUSIC_ACCOUNTS);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [roomSwitcherOpen, setRoomSwitcherOpen] = useState(false);
  const [roomSwitcherLoading, setRoomSwitcherLoading] = useState(false);
  const [roomSwitcherError, setRoomSwitcherError] = useState('');
  const [roomSwitcherRooms, setRoomSwitcherRooms] = useState<RoomSummary[]>([]);
  const roomSwitcherRef = useRef<HTMLDivElement>(null);
  const roomSwitcherMenuRef = useRef<HTMLDivElement>(null);
  const [roomSwitcherPos, setRoomSwitcherPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [isPlaylistResults, setIsPlaylistResults] = useState(false);
  const [isAlbumResults, setIsAlbumResults] = useState(false);
  const [activeAlbumDetail, setActiveAlbumDetail] = useState<AlbumSearchItem | null>(null);
  const [savingAlbumTracks, setSavingAlbumTracks] = useState(false);
  const [isRadioResults, setIsRadioResults] = useState(false);
  const [searchDetailOrigin, setSearchDetailOrigin] = useState<SearchDetailOrigin | null>(null);
  const [playlistSearchResults, setPlaylistSearchResults] = useState<PlaylistSearchItem[]>([]);
  const [playlistSearchPage, setPlaylistSearchPage] = useState(1);
  const [playlistSearchPageSize, setPlaylistSearchPageSize] = useState<SongResultPageSize>(getStoredSongResultPageSize);
  const [playlistSearchTotal, setPlaylistSearchTotal] = useState(0);
  const [albumSearchResults, setAlbumSearchResults] = useState<AlbumSearchItem[]>([]);
  const [albumSearchPage, setAlbumSearchPage] = useState(1);
  const [albumSearchPageSize, setAlbumSearchPageSize] = useState<SongResultPageSize>(getStoredSongResultPageSize);
  const [albumSearchTotal, setAlbumSearchTotal] = useState(0);
  const [albumChannelFilter, setAlbumChannelFilter] = useState<AlbumChannelFilterMode>('all');
  const [albumSearchBackup, setAlbumSearchBackup] = useState<AlbumSearchBackup | null>(null);
  const albumSearchRequestRef = useRef(0);
  const albumSearchAbortRef = useRef<AbortController | null>(null);
  const albumImportRequestRef = useRef(0);
  const albumImportAbortRef = useRef<AbortController | null>(null);
  const playlistSearchRequestRef = useRef(0);
  const playlistImportRequestRef = useRef(0);
  const playlistImportAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    albumSearchRequestRef.current += 1;
    albumSearchAbortRef.current?.abort();
    albumImportRequestRef.current += 1;
    albumImportAbortRef.current?.abort();
    playlistSearchRequestRef.current += 1;
    playlistImportRequestRef.current += 1;
    playlistImportAbortRef.current?.abort();
  }, []);
  const [radioProgramRadio, setRadioProgramRadio] = useState<DjRadioItem | null>(null);
  const [radioProgramPage, setRadioProgramPage] = useState(1);
  const [radioProgramPageSize, setRadioProgramPageSize] = useState<SongResultPageSize>(getStoredSongResultPageSize);
  const [radioProgramTotal, setRadioProgramTotal] = useState(0);
  const [radioProgramLoading, setRadioProgramLoading] = useState(false);
  const radioProgramRequestRef = useRef(0);
  const radioProgramAbortRef = useRef<AbortController | null>(null);
  const radioProgramTotalRef = useRef(0);
  const resetRadioProgramState = useCallback(() => {
    radioProgramRequestRef.current += 1;
    radioProgramAbortRef.current?.abort();
    radioProgramTotalRef.current = 0;
    setRadioProgramRadio(null);
    setRadioProgramPage(1);
    setRadioProgramTotal(0);
    setRadioProgramLoading(false);
  }, []);
  useEffect(() => () => {
    radioProgramRequestRef.current += 1;
    radioProgramAbortRef.current?.abort();
  }, []);
  const [playlistChannelFilter, setPlaylistChannelFilter] = useState<PlaylistChannelFilterMode>('all');
  const [playlistSearchBackup, setPlaylistSearchBackup] = useState<PlaylistSearchBackup | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [immersiveExitPromptOpen, setImmersiveExitPromptOpen] = useState(false);
  const [immersiveTransition, setImmersiveTransition] = useState<ImmersiveTransitionState | null>(null);
  const [immersiveShellMotion, setImmersiveShellMotion] = useState<'entering' | 'exiting' | null>(null);
  const immersiveTransitionRef = useRef(false);
  const [visualMode, setVisualMode] = useState<RoomVisualMode>(readRoomVisualMode);
  const [immersivePanelFocus, setImmersivePanelFocus] = useState<'search' | 'queue' | 'chat' | null>(null);
  const [visualFx, setVisualFx] = useState<RoomVisualFxSettings>(() => {
    const fx = readRoomVisualFx();
    roomVisualFxLive.current = fx;
    return fx;
  });
  const [visualFxOpen, setVisualFxOpen] = useState(false);
  const [visualFxDragging, setVisualFxDragging] = useState(false);
  const [playerChunkReady, setPlayerChunkReady] = useState(() => PlayerPage.isLoaded());
  const [immersiveShellReady, setImmersiveShellReady] = useState(() => RoomImmersiveShell.isLoaded());

  useEffect(() => {
    if (!showPlayer || playerChunkReady) return;
    let cancelled = false;
    void PlayerPage.preload().then((mod) => {
      if (!cancelled && mod) setPlayerChunkReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [showPlayer, playerChunkReady]);

  useEffect(() => {
    if (!immersiveMode || immersiveShellReady) return;
    let cancelled = false;
    void Promise.all([
      RoomImmersiveShell.preload(),
      ImmersiveFxSettingsPanel.preload(),
    ]).then(([shellMod]) => {
      if (!cancelled && shellMod) setImmersiveShellReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [immersiveMode, immersiveShellReady]);

  useEffect(() => {
    if (!immersiveMode && !visualFxOpen && visualFxDragging) {
      setVisualFxDragging(false);
    }
  }, [immersiveMode, visualFxOpen, visualFxDragging]);
  const isLgUp = useMediaQuery('(min-width: 1024px)');
  const isSmUp = useMediaQuery('(min-width: 640px)');
  const isTablet = useMediaQuery('(min-width: 768px) and (max-width: 1023px)');
  const isMdUp = isLgUp || isTablet;
  const canUseImmersive = isMdUp && !pureMode;
  const showImmersiveEntry = canUseImmersive;
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [listeningCardOpen, setListeningCardOpen] = useState(false);
  const [favoritesTab, setFavoritesTab] = useState<'songs' | 'albums'>('songs');
  const [favoriteAlbumQuery, setFavoriteAlbumQuery] = useState('');
  const [songHistoryOpen, setSongHistoryOpen] = useState(false);
  const [favoritesLoading, setFavoritesLoading] = useState(false);
  const [favoriteShareOpen, setFavoriteShareOpen] = useState(false);
  const [favoriteShareMode, setFavoriteShareMode] = useState<'create' | 'import'>('create');
  const [favoriteSharePage, setFavoriteSharePage] = useState(1);
  const [favoriteSharePageSize] = useState<FavoritesPageSize>(DEFAULT_FAVORITES_PAGE_SIZE);
  const [favoriteShareCode, setFavoriteShareCode] = useState('');
  const [favoriteShareSongs, setFavoriteShareSongs] = useState<FavoriteSong[]>([]);
  const [favoriteShareSelected, setFavoriteShareSelected] = useState<Set<string>>(new Set());
  const [favoriteShareLoading, setFavoriteShareLoading] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteSong[]>(() => cachedFavorites);
  const [favoriteQuery, setFavoriteQuery] = useState('');
  const [favoriteDuplicateMode, setFavoriteDuplicateMode] = useState<FavoriteDuplicateMode>('none');
  const [favoriteDuplicatePickerOpen, setFavoriteDuplicatePickerOpen] = useState(false);
  const [activeFavoriteCategory, setActiveFavoriteCategory] = useState('全部收藏');
  const [newFavoriteCategoryOpen, setNewFavoriteCategoryOpen] = useState(false);
  const [newFavoriteCategoryName, setNewFavoriteCategoryName] = useState('');
  const [creatingFavoriteCategory, setCreatingFavoriteCategory] = useState(false);
  const [updatingFavoriteCategoryId, setUpdatingFavoriteCategoryId] = useState<string | null>(null);
  const [favoritePage, setFavoritePage] = useState(1);
  const [favoritePageSize, setFavoritePageSize] = useState<FavoritesPageSize>(DEFAULT_FAVORITES_PAGE_SIZE);
  const [addingAllFavorites, setAddingAllFavorites] = useState(false);
  const [addingRandomFavorite, setAddingRandomFavorite] = useState(false);
  const [importingFavorites, setImportingFavorites] = useState(false);
  const [favoritesImportProgress, setFavoritesImportProgress] = useState('');
  const [deletingFavoriteCategory, setDeletingFavoriteCategory] = useState<string | null>(null);
  const [deleteFavoriteCategoryTarget, setDeleteFavoriteCategoryTarget] = useState<string | null>(null);
  const [renameFavoriteCategoryTarget, setRenameFavoriteCategoryTarget] = useState<string | null>(null);
  const [renameFavoriteCategoryName, setRenameFavoriteCategoryName] = useState('');
  const [renamingFavoriteCategory, setRenamingFavoriteCategory] = useState(false);
  const renameFavoriteCategoryPendingRef = useRef(false);
  const [replayedHistoryKeys, setReplayedHistoryKeys] = useState<Set<string>>(() => new Set());
  const replayingHistoryRef = useRef(new Set<string>());

  useEffect(() => {
    setReplayedHistoryKeys(new Set());
  }, [room?.id]);

  useEffect(() => {
    setReplayedHistoryKeys((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const key of prev) {
        if (queueKeys.has(key)) next.add(key);
      }
      return next.size === prev.size ? prev : next;
    });
  }, [queueKeys]);

  useEffect(() => {
    setFavorites(cachedFavorites);
  }, [cachedFavorites]);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameSaving, setRenameSaving] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [coverDraft, setCoverDraft] = useState('');
  const [coverError, setCoverError] = useState('');
  const [coverSaving, setCoverSaving] = useState(false);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const [lockOpen, setLockOpen] = useState(false);
  const [leaveRoomConfirmOpen, setLeaveRoomConfirmOpen] = useState(false);
  const [lockPassword, setLockPassword] = useState('');
  const [lockSaving, setLockSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'fm' | 'account' | 'chat' | 'identity' | undefined>(undefined);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'desk-pet' | undefined>();

  const personalMusicReqSeqRef = useRef(0);
  const addingPageRef = useRef(false);

  const refreshPersonalMusicAccounts = useCallback(() => {
    const reqSeq = ++personalMusicReqSeqRef.current;
    return fetchMyLibraryAccounts(roomId, { includeInvalid: true })
      .then((accounts) => {
        if (reqSeq !== personalMusicReqSeqRef.current) return { success: true, data: accounts };
        setPersonalMusicAccounts((prev) => (
          JSON.stringify(prev) === JSON.stringify(accounts) ? prev : accounts
        ));
        return { success: true, data: accounts };
      })
      .catch((error: unknown) => ({
        success: false,
        error: error instanceof Error ? error.message : '读取绑定账号失败',
      }));
  }, [roomId]);

  const handleBindPersonalMusic = useCallback(async (payload: { sessionId: string; shared?: boolean }) => {
    const res = await bindPersonalMusicAccount(payload);
    if (res.success) {
      if (res.accounts) {
        setPersonalMusicAccounts(res.accounts);
      } else {
        void refreshPersonalMusicAccounts();
      }
    }
    return res;
  }, [refreshPersonalMusicAccounts]);

  const handleSetPersonalMusicShared = useCallback(async (platform: MusicAccountPlatform, shared: boolean) => {
    const res = await setPersonalMusicShared(platform, shared);
    if (res.success) {
      if (res.accounts) {
        setPersonalMusicAccounts(res.accounts);
      } else if (res.account) {
        setPersonalMusicAccounts((prev) => ({ ...prev, [platform]: res.account || null }));
      }
    }
    return res;
  }, []);

  const handleUnbindPersonalMusic = useCallback(async (platform: MusicAccountPlatform) => {
    const res = await unbindPersonalMusicAccount(platform);
    if (res.success) {
      if (res.accounts) {
        setPersonalMusicAccounts(res.accounts);
      } else {
        setPersonalMusicAccounts((prev) => ({ ...prev, [platform]: null }));
      }
    }
    return res;
  }, []);

  const ownerMusicAccountsSignature = useMemo(() => {
    if (!isOwner || !room?.musicAccounts) return '';
    return (['netease', 'tencent', 'kugou', 'qishui'] as const)
      .map((plat) => `${plat}:${room.musicAccounts?.[plat]?.cookieId || ''}:${room.musicAccounts?.[plat]?.updatedAt || 0}:${room.musicAccounts?.[plat]?.isValid !== false}`)
      .join('|');
  }, [isOwner, room?.musicAccounts]);

  useEffect(() => {
    personalMusicReqSeqRef.current += 1;
    setPersonalMusicAccounts(EMPTY_MUSIC_ACCOUNTS);
  }, [roomId]);

  useEffect(() => {
    if (!room?.id) return;
    refreshPersonalMusicAccounts();
  }, [room?.id, isOwner, ownerMusicAccountsSignature, refreshPersonalMusicAccounts]);

  const effectivePersonalMusicAccounts = useMemo<RoomMusicAccounts>(() => {
    if (!isOwner) return personalMusicAccounts;
    const roomAccounts = room?.musicAccounts ?? EMPTY_MUSIC_ACCOUNTS;
    const pickAccount = (plat: MusicAccountPlatform) => {
      const roomAcct = roomAccounts[plat];
      if (roomAcct) return roomAcct.isValid !== false ? roomAcct : null;
      return personalMusicAccounts[plat];
    };
    return {
      netease: pickAccount('netease'),
      tencent: pickAccount('tencent'),
      kugou: pickAccount('kugou'),
      qishui: pickAccount('qishui'),
    };
  }, [isOwner, personalMusicAccounts, room?.musicAccounts]);

  const handleCloseAccountLibrary = useCallback(() => {
    setAccountLibraryOpen(false);
  }, []);

  const handleAccountLibraryInvalidated = useCallback(() => {
    refreshPersonalMusicAccounts();
    if (isOwner) void listMusicAccounts();
  }, [isOwner, listMusicAccounts, refreshPersonalMusicAccounts]);

  const showAccountLibraryEntry = enabledFmSources.length > 0;

  const openAccountMusicLibrary = useCallback((platform?: MusicAccountPlatform) => {
    markGuideFeatureUsed('room-search');
    setAccountLibraryInitialPlatform(platform ?? null);
    setAccountLibraryOpen(true);
    refreshPersonalMusicAccounts();
  }, [refreshPersonalMusicAccounts]);

  const handleOpenBindAccountSettings = useCallback(() => {
    setSettingsInitialTab('account');
    setSettingsInitialSection(undefined);
    setSettingsOpen(true);
  }, []);

  const handleOpenMusicLibraryFromSettings = useCallback((platform: MusicAccountPlatform) => {
    setSettingsOpen(false);
    openAccountMusicLibrary(platform);
  }, [openAccountMusicLibrary]);

  const warmAccountMusicLibraryModal = useCallback(() => {
    void loadAccountMusicLibraryDrawer();
  }, []);

  useEffect(() => {
    const onOpenSettingsEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: 'fm' | 'account' | 'chat' | 'identity'; section?: 'desk-pet' }>).detail;
      setSettingsInitialTab(detail?.tab ?? 'chat');
      setSettingsInitialSection(detail?.section);
      setSettingsOpen(true);
    };
    window.addEventListener('openmusic:open-room-settings', onOpenSettingsEvent);
    return () => window.removeEventListener('openmusic:open-room-settings', onOpenSettingsEvent);
  }, []);
  const [fmSaving, setFmSaving] = useState(false);
  const [transferSaving, setTransferSaving] = useState(false);
  const [destroySaving, setDestroySaving] = useState(false);
  const [permanentSaving, setPermanentSaving] = useState(false);
  const [announcementSaving, setAnnouncementSaving] = useState(false);
  const [announcementPopupOpen, setAnnouncementPopupOpen] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const modalRoomData = useRoomStore(useShallow((s) => {
    if (!settingsOpen && !memberOpen) return null;
    const r = s.room;
    if (!r) return null;
    return {
      users: r.users,
      userNicknames: r.userNicknames,
      userLastOnlineAt: r.userLastOnlineAt,
      adminIds: r.adminIds,
      memberTiers: r.memberTiers,
      memberSettings: r.memberSettings,
    };
  }));
  const [qualityOpen, setQualityOpen] = useState(false);
  const sharedMembershipEnabled = useSiteFeaturesStore((s) => s.sharedMembershipEnabled);
  const [memberSaving, setMemberSaving] = useState(false);
  const [songRequestSaving, setSongRequestSaving] = useState(false);
  const [chatHistorySaving, setChatHistorySaving] = useState(false);
  const [chatAvatarsSaving, setChatAvatarsSaving] = useState(false);
  const [hideIpLocationSaving, setHideIpLocationSaving] = useState(false);
  const [joinNoticeSaving, setJoinNoticeSaving] = useState(false);
  const [roomAiSaving, setRoomAiSaving] = useState(false);
  const roomAiSavingRef = useRef(false);
  const [maxAdminsSaving, setMaxAdminsSaving] = useState(false);
  const [adminSelfManageMemberTierSaving, setAdminSelfManageMemberTierSaving] = useState(false);
  const [playbackRateSaving, setPlaybackRateSaving] = useState(false);
  const [forbiddenWordSaving, setForbiddenWordSaving] = useState(false);
  const lastSongRequestAtRef = useRef(0);
  const favoritesScrollRef = useRef<HTMLDivElement>(null);
  const favoriteAlbumsScrollRef = useRef<HTMLDivElement>(null);
  const songHistoryScrollRef = useRef<HTMLDivElement>(null);
  const songHistoryItems = useSongHistoryStore((s) => s.songs);
  const songHistoryLoading = useSongHistoryStore((s) => s.loading);

  useEffect(() => {
    return ensureRoomChromeInit();
  }, []);

  useEffect(() => {
    if (!songHistoryOpen || !room?.id) return;
    void loadSongHistory();
  }, [songHistoryOpen, room?.id, loadSongHistory]);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  const loadRoomSwitcherRooms = useCallback(async () => {
    setRoomSwitcherLoading(true);
    setRoomSwitcherError('');
    try {
      setRoomSwitcherRooms(await listRooms());
    } catch {
      setRoomSwitcherError('房间列表加载失败');
    } finally {
      setRoomSwitcherLoading(false);
    }
  }, []);

  const handleRoomSwitcherToggle = useCallback(() => {
    const nextOpen = !roomSwitcherOpen;
    setRoomSwitcherOpen(nextOpen);
    if (nextOpen) void loadRoomSwitcherRooms();
  }, [loadRoomSwitcherRooms, roomSwitcherOpen]);

  const handleRoomSwitch = useCallback((target: RoomSummary) => {
    if (!roomId || target.id.toUpperCase() === roomId.toUpperCase()) {
      setRoomSwitcherOpen(false);
      return;
    }
    const password = getStoredRoomPassword(target.id, accountId);
    setRoomSwitcherOpen(false);
    if (target.hasPassword && !password) {
      navigate(`/room/${target.id}`, { state: { hasPassword: true } });
      return;
    }
    navigate(`/room/${target.id}`, { state: password ? { password } : undefined });
  }, [accountId, navigate, roomId]);

  const roomSwitcherItems = useMemo(
    () => sortRoomSwitcherRooms(roomSwitcherRooms, roomId || '', getRecentRoomIds()),
    [roomId, roomSwitcherRooms],
  );

  const computeRoomSwitcherPos = useCallback(() => {
    const anchor = roomSwitcherRef.current;
    if (!anchor) return null;
    const rect = anchor.getBoundingClientRect();
    const margin = 12;
    const width = Math.min(336, Math.max(240, window.innerWidth - margin * 2));
    const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin));
    const top = Math.max(margin, rect.bottom + 10);
    return { top, left, width };
  }, []);

  useLayoutEffect(() => {
    if (!roomSwitcherOpen) {
      setRoomSwitcherPos(null);
      return;
    }
    const syncPosition = () => setRoomSwitcherPos(computeRoomSwitcherPos());
    syncPosition();
    const handleScroll = (event: Event) => {
      if (event.target instanceof Node && roomSwitcherMenuRef.current?.contains(event.target)) return;
      syncPosition();
    };
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [roomSwitcherOpen, computeRoomSwitcherPos]);

  useEffect(() => {
    if (!roomSwitcherOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (roomSwitcherRef.current?.contains(target) || roomSwitcherMenuRef.current?.contains(target)) return;
      setRoomSwitcherOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRoomSwitcherOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [roomSwitcherOpen]);

  useEffect(() => {
    const onVisualToast = (e: Event) => {
      const detail = (e as CustomEvent<{ message: string; type?: 'success' | 'error' }>).detail;
      if (detail?.message) showToast(detail.message, detail.type || 'success');
    };
    window.addEventListener('openmusic:visual-toast', onVisualToast);
    return () => window.removeEventListener('openmusic:visual-toast', onVisualToast);
  }, [showToast]);

  const closeToast = useCallback(() => setToast(null), []);
  const handleCloseSettingsModal = useCallback(() => {
    setSettingsOpen(false);
    setSettingsInitialSection(undefined);
  }, []);
  const handleOpenPlayer = useCallback(() => setShowPlayer(true), [setShowPlayer]);
  const handleClosePlayer = useCallback(() => setShowPlayer(false), [setShowPlayer]);

  const handleClearQueue = useCallback(async () => {
    if (clearingQueue) return;
    setClearingQueue(true);
    const res = await clearQueue();
    setClearingQueue(false);
    if (res.success) {
      setClearQueueConfirmOpen(false);
      showToast('已清空待播列表', 'success');
    } else {
      showToast(res.error || '清空失败', 'error');
    }
  }, [clearQueue, clearingQueue, showToast]);

  const handleRestoreUnfinishedSongs = useCallback(async () => {
    if (unfinishedSongsBusy) return;
    setUnfinishedSongsBusy('restore');
    const res = await restoreUnfinishedSongs();
    setUnfinishedSongsBusy(null);
    if (res.success) {
      const remaining = Number(res.remaining) || 0;
      setUnfinishedSongsPrompt(remaining > 0 && res.unfinishedSongsPrompt ? res.unfinishedSongsPrompt : null);
      const restored = Number(res.restored) || 0;
      const skipped = Number(res.skipped) || 0;
      const failed = Number(res.failed) || 0;
      if (restored > 0 && skipped === 0 && failed === 0) {
        showToast(`已恢复 ${restored} 首未播完歌曲到队列`, 'success');
      } else if (restored > 0) {
        const extra = [
          skipped > 0 ? `${skipped} 首已跳过` : '',
          remaining > 0 ? `${remaining} 首因队列已满已保留待后续恢复` : (failed > 0 ? `${failed} 首超出上限` : ''),
        ].filter(Boolean).join('，');
        showToast(`已恢复 ${restored} 首未播完歌曲（${extra}）`, 'success');
      } else if (remaining > 0) {
        showToast(`当前队列已满，${remaining} 首未播完歌曲已保留`, 'error');
      } else {
        showToast('未播完歌曲均已在当前队列中或已被过滤', 'success');
      }
      return;
    }
    if (res.code === 'UNFINISHED_SONGS_EMPTY') {
      setUnfinishedSongsPrompt(null);
    }
    showToast(res.error || '恢复未播完歌曲失败', 'error');
  }, [restoreUnfinishedSongs, showToast, unfinishedSongsBusy]);

  const handleClearUnfinishedSongs = useCallback(async () => {
    if (unfinishedSongsBusy) return;
    setUnfinishedSongsBusy('clear');
    const res = await clearUnfinishedSongs();
    setUnfinishedSongsBusy(null);
    if (res.success) {
      setUnfinishedSongsPrompt(null);
      showToast('已清除上次未播完歌曲缓存', 'success');
    } else {
      showToast(res.error || '清除未播完歌曲缓存失败', 'error');
    }
  }, [clearUnfinishedSongs, showToast, unfinishedSongsBusy]);

  const handleShuffleQueue = useCallback(async () => {
    if (shufflingQueue) return;
    if (!usePureModeStore.getState().enabled) setShuffleFlipSeq((s) => s + 1);
    setShufflingQueue(true);
    const res = await shuffleQueue();
    setShufflingQueue(false);
    if (res.success) {
      markGuideFeatureUsed('room-queue');
      showToast('已随机打乱播放队列', 'success');
    } else {
      showToast(res.error || '打乱队列失败', 'error');
    }
  }, [shuffleQueue, shufflingQueue, showToast]);

  useEffect(() => {
    const result = consumeLinuxdoReturnParam() || consumeGithubReturnParam();
    if (result) showToast(result.message, result.type);
  }, [showToast]);

  // 找回身份入口需要对所有人可见：换设备/清 Cookie 后正是不再被识别为房主/管理员的状态，
  // 不能把这个入口也一起挡在 canModerate 后面，否则找回功能在它本该生效的场景里反而打不开。
  // 进房预取 OAuth 状态，避免打开设置时「身份」栏异步闪现。
  const [identityProviders, setIdentityProviders] = useState<{
    wechatUinEnabled: boolean;
    wechatUinBound: WechatUinBinding | null;
    linuxdoEnabled: boolean;
    githubEnabled: boolean;
    linuxdoBound: LinuxdoBinding | null;
    githubBound: GithubBinding | null;
  }>({
    wechatUinEnabled: false,
    wechatUinBound: null,
    linuxdoEnabled: false,
    githubEnabled: false,
    linuxdoBound: null,
    githubBound: null,
  });
  const identityRecoveryAvailable = identityProviders.wechatUinEnabled || identityProviders.linuxdoEnabled || identityProviders.githubEnabled;
  useEffect(() => {
    let cancelled = false;
    const loadIdentityProviders = () => {
      void Promise.all([fetchWechatUinStatus(roomId), fetchLinuxdoStatus(roomId), fetchGithubStatus(roomId)]).then(([wechat, linuxdo, github]) => {
        if (cancelled) return;
        setIdentityProviders({
          wechatUinEnabled: wechat.enabled,
          wechatUinBound: wechat.bound,
          linuxdoEnabled: linuxdo.enabled,
          githubEnabled: github.enabled,
          linuxdoBound: linuxdo.bound,
          githubBound: github.bound,
        });
      });
    };
    loadIdentityProviders();
    window.addEventListener('openmusic:room-oauth-updated', loadIdentityProviders);
    return () => {
      cancelled = true;
      window.removeEventListener('openmusic:room-oauth-updated', loadIdentityProviders);
    };
  }, [roomId]);

  const isCreator = Boolean(room?.creatorId && mySocketId && room.creatorId === mySocketId);
  const getCurrentSongRequestBlockReason = useCallback(() => {
    const state = useRoomStore.getState();
    return getSongRequestBlockReason(
      state.room,
      state.isOwner,
      state.isAdmin,
      state.mySocketId,
      lastSongRequestAtRef.current || null,
      state.canControlPlayback,
    );
  }, []);
  const canModerate = isOwner || isAdmin;
  // 普通成员在点歌冷却开启时隐藏批量点歌，房主/管理员不受此限制
  const showBulkAddSong = canModerate || (room?.songRequestCooldownSec ?? 0) <= 0;
  const canOpenRoomSettings = true;
  const songRequestSettings: SongRequestSettings = useMemo(() => ({
    enabled: room?.songRequestEnabled !== false,
    queueLikeSortEnabled: room?.queueLikeSortEnabled !== false,
    memberJumpEnabled: Boolean(room?.memberJumpEnabled),
    memberSeekEnabled: Boolean(room?.memberSeekEnabled),
    memberPauseEnabled: Boolean(room?.memberPauseEnabled),
    systemMediaPlayBound: room?.systemMediaPlayBound !== false,
    systemMediaSkipBound: room?.systemMediaSkipBound !== false,
    dislikeSkipMode: normalizeDislikeSkipMode(room?.dislikeSkipMode),
    dislikeSkipThreshold: Math.max(1, room?.dislikeSkipThreshold ?? 5),
    dislikeSkipPercent: Math.min(100, Math.max(1, room?.dislikeSkipPercent ?? 50)),
    clearSongsOnLeaveEnabled: Boolean(room?.clearSongsOnLeaveEnabled),
    clearSongsOnLeaveDelayMinutes: Math.floor((room?.clearSongsOnLeaveDelaySec ?? 60) / 60),
    deferOfflineRequesterSongs: room?.deferOfflineRequesterSongs !== false,
    minStayMinutes: Math.floor((room?.songRequestMinStaySec ?? 0) / 60),
    maxPerUser: room?.songRequestMaxPerUser ?? 0,
    cooldownSec: room?.songRequestCooldownSec ?? 0,
    queueMaxLength: room?.queueMaxLength ?? 500,
  }), [
    room?.songRequestEnabled,
    room?.queueLikeSortEnabled,
    room?.memberJumpEnabled,
    room?.memberSeekEnabled,
    room?.memberPauseEnabled,
    room?.systemMediaPlayBound,
    room?.systemMediaSkipBound,
    room?.dislikeSkipMode,
    room?.dislikeSkipThreshold,
    room?.dislikeSkipPercent,
    room?.clearSongsOnLeaveEnabled,
    room?.clearSongsOnLeaveDelaySec,
    room?.deferOfflineRequesterSongs,
    room?.songRequestMinStaySec,
    room?.songRequestMaxPerUser,
    room?.songRequestCooldownSec,
    room?.queueMaxLength,
  ]);

  const openRenameModal = useCallback(() => {
    if (!room) return;
    setRenameDraft(room.name);
    setRenameOpen(true);
  }, [room]);

  const handleRenameRoom = useCallback(async () => {
    const nextName = renameDraft.trim();
    if (!nextName || renameSaving) return;
    setRenameSaving(true);
    const res = await renameRoomName(nextName);
    setRenameSaving(false);
    if (res.success) {
      setRenameOpen(false);
      showToast('房间名称已更新', 'success');
    } else {
      showToast(res.error || '改名失败', 'error');
    }
  }, [renameDraft, renameSaving, renameRoomName, showToast]);

  const openCoverModal = useCallback(() => {
    if (!room || !isCreator) return;
    setCoverDraft(room.customCoverUrl || '');
    setCoverError('');
    setCoverOpen(true);
  }, [room, isCreator]);

  const handleCoverFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    if (!isSupportedRoomCoverFile(file)) {
      setCoverError('仅支持 JPG / PNG 图片');
      return;
    }
    setCoverError('');
    try {
      setCoverDraft(await fileToRoomCoverDataUrl(file));
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : '图片处理失败');
    }
  }, []);

  const handleSaveCustomCover = useCallback(async () => {
    if (coverSaving) return;
    const next = coverDraft.trim();
    const current = (room?.customCoverUrl || '').trim();
    if (next === current) {
      setCoverOpen(false);
      return;
    }
    setCoverSaving(true);
    const res = await setRoomCustomCover(next);
    setCoverSaving(false);
    if (res.success) {
      setCoverOpen(false);
      showToast(next ? '房间封面已自定义，将不再跟随歌曲变更' : '已取消自定义封面，恢复跟随歌曲', 'success');
    } else {
      showToast(res.error || '封面设置失败', 'error');
    }
  }, [coverDraft, coverSaving, room?.customCoverUrl, setRoomCustomCover, showToast]);

  const handleClearCustomCover = useCallback(async () => {
    if (coverSaving) return;
    if (!(room?.customCoverUrl || '').trim()) {
      setCoverDraft('');
      setCoverOpen(false);
      return;
    }
    setCoverSaving(true);
    const res = await setRoomCustomCover('');
    setCoverSaving(false);
    if (res.success) {
      setCoverDraft('');
      setCoverOpen(false);
      showToast('已取消自定义封面，恢复跟随歌曲', 'success');
    } else {
      showToast(res.error || '取消失败', 'error');
    }
  }, [coverSaving, room?.customCoverUrl, setRoomCustomCover, showToast]);

  const headerCoverSong = useMemo(() => {
    if (room?.customCoverUrl) {
      return { id: 'room-custom-cover', source: 'netease' as const, pic: room.customCoverUrl };
    }
    return room?.current ?? null;
  }, [room?.customCoverUrl, room?.current]);

  const openLockModal = useCallback(() => {
    setLockPassword('');
    setLockOpen(true);
  }, []);

  const handleUnlockRoom = useCallback(async () => {
    if (lockSaving) return;
    setLockSaving(true);
    const res = await setRoomLock(false);
    setLockSaving(false);
    if (res.success) {
      setLockOpen(false);
      showToast('房间已解锁', 'success');
    } else {
      showToast(res.error || '解锁失败', 'error');
    }
  }, [lockSaving, setRoomLock, showToast]);

  const handleLockRoom = useCallback(async () => {
    if (lockSaving) return;
    const pwd = lockPassword.trim();
    if (pwd && pwd.length < 4) {
      showToast('房间密码至少 4 位', 'error');
      return;
    }
    setLockSaving(true);
    const res = await setRoomLock(true, pwd || undefined);
    setLockSaving(false);
    if (res.success) {
      if (pwd && room?.id) rememberRoomPassword(room.id, pwd, accountId);
      setLockOpen(false);
      setLockPassword('');
      showToast(pwd ? '房间已上锁（他人需密码，创建者免密）' : '房间已上锁（他人无法进入，创建者免密）', 'success');
    } else {
      showToast(res.error || '上锁失败', 'error');
    }
  }, [accountId, lockPassword, lockSaving, room?.id, setRoomLock, showToast]);

  const duplicateFilteredFavorites = useMemo(
    () => filterCrossPlatformDuplicates(favorites, favoriteDuplicateMode),
    [favoriteDuplicateMode, favorites],
  );

  const deferredFavoriteQuery = useDeferredValue(favoriteQuery);
  const filteredFavorites = useMemo(() => {
    const keyword = deferredFavoriteQuery.trim().toLowerCase();
    return duplicateFilteredFavorites.filter((song) => {
      if (activeFavoriteCategory === '未分类') {
        if (String(song.category || '').trim()) return false;
      } else if (activeFavoriteCategory !== '全部收藏') {
        if (String(song.category || '').trim() !== activeFavoriteCategory) return false;
      }
      if (!keyword) return true;
      return [song.name, song.artist, song.album, song.lrc].some((value) => String(value || '').toLowerCase().includes(keyword));
    });
  }, [activeFavoriteCategory, deferredFavoriteQuery, duplicateFilteredFavorites]);

  const favoriteTotalPages = Math.max(1, Math.ceil(filteredFavorites.length / favoritePageSize));
  const pagedFavorites = useMemo(() => filteredFavorites.slice(
    (favoritePage - 1) * favoritePageSize,
    favoritePage * favoritePageSize,
  ), [favoritePage, favoritePageSize, filteredFavorites]);
  const favoritesResetKey = `${favoritesOpen ? 'open' : 'closed'}:${activeFavoriteCategory}:${deferredFavoriteQuery}:${favoritePage}:${favoritePageSize}:${favoriteDuplicateMode}`;
  const favoritesProgressiveCount = useProgressiveRenderCount(
    favoritesOpen ? pagedFavorites.length : 0,
    favoritesResetKey,
    20,
    28,
  );
  const favoritesVirtual = useVirtualListWindow(favoritesScrollRef, {
    count: favoritesProgressiveCount,
    itemSize: 80,
    resetKey: favoritesResetKey,
  });
  const visiblePagedFavorites = useMemo(
    () => (favoritesVirtual.startIndex === 0 && favoritesVirtual.endIndex === pagedFavorites.length
      ? pagedFavorites
      : pagedFavorites.slice(favoritesVirtual.startIndex, favoritesVirtual.endIndex)),
    [favoritesVirtual.endIndex, favoritesVirtual.startIndex, pagedFavorites],
  );
  const songHistoryResetKey = songHistoryOpen ? songHistoryItems.length : 0;
  const songHistoryProgressiveCount = useProgressiveRenderCount(
    songHistoryOpen ? songHistoryItems.length : 0,
    songHistoryResetKey,
    20,
    28,
  );
  const songHistoryVirtual = useVirtualListWindow(songHistoryScrollRef, {
    count: songHistoryProgressiveCount,
    itemSize: 80,
    resetKey: songHistoryResetKey,
  });
  const visibleSongHistoryItems = useMemo(
    () => (songHistoryVirtual.startIndex === 0 && songHistoryVirtual.endIndex === songHistoryItems.length
      ? songHistoryItems
      : songHistoryItems.slice(songHistoryVirtual.startIndex, songHistoryVirtual.endIndex)),
    [songHistoryItems, songHistoryVirtual.endIndex, songHistoryVirtual.startIndex],
  );

  useEffect(() => {
    setFavoritePage(1);
  }, [activeFavoriteCategory, favoriteQuery, favoritePageSize, favoriteDuplicateMode]);

  useEffect(() => {
    if (favoritePage > favoriteTotalPages) {
      setFavoritePage(favoriteTotalPages);
    }
  }, [favoritePage, favoriteTotalPages]);

  const openFavorites = useCallback(async () => {
    setFavoritesOpen(true);
    setFavoritePage(1);
    if (cachedFavorites.length === 0) {
      setFavoritesLoading(true);
    }
    void listCategories();
    void listFavoriteAlbums();
    const res = await listFavorites();
    setFavoritesLoading(false);
    if (res.success) {
      const next = res.favorites || [];
      setFavorites(next);
      applyFavorites(next);
    } else {
      showToast(res.error || '收藏列表加载失败', 'error');
    }
  }, [cachedFavorites.length, listFavorites, listFavoriteAlbums, listCategories, showToast, applyFavorites]);

  const deferredFavoriteAlbumQuery = useDeferredValue(favoriteAlbumQuery);
  const filteredFavoriteAlbums = useMemo(() => {
    const q = deferredFavoriteAlbumQuery.trim().toLowerCase();
    if (!q) return favoriteAlbums;
    return favoriteAlbums.filter((album) =>
      album.name.toLowerCase().includes(q)
      || album.artist.toLowerCase().includes(q),
    );
  }, [favoriteAlbums, deferredFavoriteAlbumQuery]);
  const favoriteAlbumsResetKey = `${favoritesOpen && favoritesTab === 'albums' ? 'open' : 'closed'}:${deferredFavoriteAlbumQuery.trim()}:${isSmUp ? 'sm' : 'xs'}`;
  const favoriteAlbumsVirtual = useVirtualListWindow(favoriteAlbumsScrollRef, {
    count: favoritesOpen && favoritesTab === 'albums' ? filteredFavoriteAlbums.length : 0,
    // 严格匹配行高 + 间距：窄屏 h-[68px]+space-y-1.5(6px)=74px，桌面 h-[72px]+space-y-2(8px)=80px
    itemSize: isSmUp ? 80 : 74,
    minVirtualCount: 24,
    resetKey: favoriteAlbumsResetKey,
  });
  const visibleFavoriteAlbums = useMemo(
    () => (favoriteAlbumsVirtual.startIndex === 0 && favoriteAlbumsVirtual.endIndex === filteredFavoriteAlbums.length
      ? filteredFavoriteAlbums
      : filteredFavoriteAlbums.slice(favoriteAlbumsVirtual.startIndex, favoriteAlbumsVirtual.endIndex)),
    [favoriteAlbumsVirtual.endIndex, favoriteAlbumsVirtual.startIndex, filteredFavoriteAlbums],
  );

  // 收藏弹框的试听由全局播放器驱动，不随弹框卸载停止；
  // 关闭收藏或在其上叠开分享弹框时主动收尾，避免看不见的弹框继续出声
  useEffect(() => {
    if (!favoritesOpen || favoriteShareOpen) return;
    return () => stopSongPreview({ resumeRoom: true, owner: 'favorites' });
  }, [favoriteShareOpen, favoritesOpen]);

  const handleCreateFavoriteCategory = useCallback(async () => {
    const name = newFavoriteCategoryName.trim();
    if (!name || creatingFavoriteCategory) return;
    setCreatingFavoriteCategory(true);
    const result = await addCategory(name);
    setCreatingFavoriteCategory(false);
    if (!result.success) {
      showToast(result.error || '分类创建失败', 'error');
      return;
    }
    setActiveFavoriteCategory(result.category || name);
    setNewFavoriteCategoryName('');
    setNewFavoriteCategoryOpen(false);
    showToast('分类已创建', 'success');
  }, [addCategory, creatingFavoriteCategory, newFavoriteCategoryName, showToast]);

  const handleRenameFavoriteCategory = useCallback(async () => {
    const oldName = renameFavoriteCategoryTarget;
    const nextName = renameFavoriteCategoryName.trim();
    if (!oldName || !nextName || renameFavoriteCategoryPendingRef.current) return;
    if (nextName === oldName) {
      setRenameFavoriteCategoryTarget(null);
      setRenameFavoriteCategoryName('');
      return;
    }
    renameFavoriteCategoryPendingRef.current = true;
    setRenamingFavoriteCategory(true);
    const result = await renameCategory(oldName, nextName).finally(() => {
      renameFavoriteCategoryPendingRef.current = false;
      setRenamingFavoriteCategory(false);
    });
    if (!result.success) {
      showToast(result.error || '分类改名失败', 'error');
      return;
    }
    if (result.favorites) {
      setFavorites(result.favorites);
      applyFavorites(result.favorites);
    }
    setActiveFavoriteCategory(result.category || nextName);
    setRenameFavoriteCategoryTarget(null);
    setRenameFavoriteCategoryName('');
    showToast('分类名称已修改', 'success');
  }, [applyFavorites, renameCategory, renameFavoriteCategoryName, renameFavoriteCategoryTarget, showToast]);

  const handleDeleteFavoriteCategory = useCallback(async (category: string, keepSongs: boolean) => {
    if (deletingFavoriteCategory) return;
    setDeletingFavoriteCategory(category);
    const result = await deleteCategory(category, keepSongs);
    setDeletingFavoriteCategory(null);
    if (!result.success) {
      showToast(result.error || '分类删除失败', 'error');
      return;
    }
    if (result.favorites) { setFavorites(result.favorites); applyFavorites(result.favorites); }
    setDeleteFavoriteCategoryTarget(null);
    setActiveFavoriteCategory('全部收藏');
    showToast(keepSongs ? '分类已删除，歌曲已移入未分类' : '分类和其中歌曲已删除', 'success');
  }, [applyFavorites, deleteCategory, deletingFavoriteCategory, showToast]);

  const handleChangeFavoriteCategory = useCallback(async (song: FavoriteSong, category: string) => {
    const key = songKey(song);
    if (updatingFavoriteCategoryId === key) return;
    const current = String(song.category || '').trim();
    if (current === category.trim()) return;
    setUpdatingFavoriteCategoryId(key);
    const result = await setFavoriteCategory(song, category);
    setUpdatingFavoriteCategoryId(null);
    if (!result.success) {
      showToast(result.error || '分类更新失败', 'error');
      return;
    }
    if (result.favorites) {
      setFavorites(result.favorites);
      applyFavorites(result.favorites);
    }
  }, [applyFavorites, setFavoriteCategory, showToast, updatingFavoriteCategoryId]);

  const handleUnfavoriteSong = useCallback((targetKey: string) => {
    setFavorites((current) => current.filter((item) => songKey(item) !== targetKey));
  }, []);

  const createShareCode = useCallback(async () => {
    const res = await createFavoriteShare();
    if (res.success && res.code) {
      setFavoriteShareCode(res.code);
      try {
        await navigator.clipboard?.writeText(res.code);
      } catch {
        // 剪贴板权限不可用时仍保留分享码，用户可手动复制。
      }
      showToast(`分享码 ${res.code} 已就绪`, 'success');
    } else showToast(res.error || '分享码创建失败', 'error');
  }, [createFavoriteShare, showToast]);

  const revokeShareCode = useCallback(async () => {
    const res = await revokeFavoriteShare();
    if (!res.success) return showToast(res.error || '分享码撤销失败', 'error');
    setFavoriteShareCode('');
    showToast(res.revoked ? '分享码已撤销' : '当前没有可撤销的分享码', 'success');
  }, [revokeFavoriteShare, showToast]);

  const previewShareCode = useCallback(async () => {
    setFavoriteShareLoading(true);
    const res = await previewFavoriteShare(favoriteShareCode);
    setFavoriteShareLoading(false);
    if (!res.success) return showToast(res.error || '分享码无效', 'error');
    const songs = res.songs || [];
    setFavoriteShareSongs(songs);
    setFavoriteShareSelected(new Set(songs.map(songKey)));
    setFavoriteSharePage(1);
  }, [favoriteShareCode, previewFavoriteShare, showToast]);

  const importShareFavorites = useCallback(async () => {
    const res = await importFavoriteShare(favoriteShareCode, [...favoriteShareSelected]);
    if (!res.success) return showToast(res.error || '导入失败', 'error');
    if (res.favorites) { setFavorites(res.favorites); applyFavorites(res.favorites); }
    setFavoriteShareOpen(false);
    showToast(`已复制 ${res.imported || 0} 首收藏${res.dropped ? `，${res.dropped} 首因容量上限未导入` : ''}`, 'success');
  }, [favoriteShareCode, favoriteShareSelected, importFavoriteShare, showToast, applyFavorites]);

  const handleAddPageFavorites = useCallback(async () => {
    if (addingAllFavorites || pagedFavorites.length === 0) return;
    setAddingAllFavorites(true);
    try {
      const result = await addSongsToQueue(pagedFavorites, {
        getRoom: () => useRoomStore.getState().room,
        addSong,
        addSongs,
      });
      const toast = formatBulkAddToast(result);
      showToast(toast.message, toast.type);
    } finally {
      setAddingAllFavorites(false);
    }
  }, [addingAllFavorites, pagedFavorites, addSong, addSongs, showToast]);

  const handleAddRandomFavorite = useCallback(async () => {
    if (addingRandomFavorite) return;
    if (!usePureModeStore.getState().enabled) setDiceRollSeq((s) => s + 1);
    const blockReason = getCurrentSongRequestBlockReason();
    if (blockReason) {
      showToast(blockReason, 'error');
      return;
    }
    setAddingRandomFavorite(true);
    try {
      const res = await listFavorites();
      if (!res.success) {
        showToast(res.error || '收藏列表加载失败', 'error');
        return;
      }
      const allFavorites = res.favorites || [];
      setFavorites(allFavorites);
      applyFavorites(allFavorites);
      if (allFavorites.length === 0) {
        showToast('收藏夹暂无歌曲', 'error');
        return;
      }
      const currentRoom = useRoomStore.getState().room;
      const candidates = allFavorites.filter((song) => !isSongInRoomQueue(currentRoom, song));
      if (candidates.length === 0) {
        showToast('收藏歌曲均已在播放队列中', 'error');
        return;
      }
      const picked = candidates[Math.floor(Math.random() * candidates.length)];
      const addRes = await addSong({
        id: picked.id,
        source: picked.source,
        name: picked.name,
        artist: picked.artist,
        album: picked.album,
        pic: picked.pic,
        duration: picked.duration,
        url: picked.url,
        lrc: picked.lrc,
      });
      if (addRes.success) {
        markGuideFeatureUsed('room-queue');
        lastSongRequestAtRef.current = Date.now();
        showToast(`已随机点入：${picked.name}`, 'success');
      } else if (addRes.error) {
        showToast(addRes.error, 'error');
      }
    } finally {
      setAddingRandomFavorite(false);
    }
  }, [addingRandomFavorite, getCurrentSongRequestBlockReason, listFavorites, applyFavorites, addSong, showToast]);

  const handleImportFavoritesJson = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setImportingFavorites(true);
      setFavoritesImportProgress('');
      try {
        const songs = parseFavoriteImportJson(await file.text());
        if (songs.length === 0) {
          showToast('JSON 中没有可导入的歌曲', 'error');
          return;
        }
        const batches = chunkSongs(songs, FAVORITES_IMPORT_BATCH_SIZE);
        let stats = { imported: 0, dropped: 0 };
        let maxFavorites = 5000;
        for (let index = 0; index < batches.length; index += 1) {
          setFavoritesImportProgress(`导入进度 ${Math.min((index + 1) * FAVORITES_IMPORT_BATCH_SIZE, songs.length)}/${songs.length}`);
          const res = await importFavorites(batches[index]);
          if (!res.success) {
            showToast(res.error || `导入到 ${index * FAVORITES_IMPORT_BATCH_SIZE}/${songs.length} 时失败`, 'error');
            return;
          }
          stats = mergeFavoriteImportStats(stats, res);
          if (res.maxFavorites) maxFavorites = res.maxFavorites;
          if (res.favorites) {
            setFavorites(res.favorites);
            applyFavorites(res.favorites);
          }
        }
        if (stats.dropped > 0) {
          showToast(`已导入 ${stats.imported} 首新收藏，${stats.dropped} 首因超出 ${maxFavorites} 首上限未导入`, 'success');
        } else {
          showToast(`已导入 ${stats.imported} 首新收藏，重复歌曲已跳过`, 'success');
        }
      } catch {
        showToast('JSON 解析失败，请检查文件格式', 'error');
      } finally {
        setImportingFavorites(false);
        setFavoritesImportProgress('');
      }
    };
    input.click();
  }, [importFavorites, showToast, applyFavorites]);

  const handleExportFavoritesJson = useCallback(() => {
    const data = Object.fromEntries(favorites.map((song) => [
      `${song.source}:${song.id}`,
      {
        id: song.id,
        source: song.source,
        name: song.name,
        artist: song.artist,
        album: song.album || '',
        pic: song.pic || '',
        duration: song.duration || 0,
        lrc: song.lrc || '',
        favoritedAt: song.favoritedAt || Date.now(),
      },
    ]));
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `openmusic-favorites-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [favorites]);

  const warmRecommendPlaylistsModal = useCallback(() => {
    void loadRecommendedPlaylistsDrawer();
    void getRecommendedPlaylists().catch(() => undefined);
  }, []);

  const warmDjRadioModal = useCallback(() => {
    if (!neteaseEnabled) return;
    void loadDjRadioDrawer();
    void getDjRadiosByMode('hot').catch(() => undefined);
  }, [neteaseEnabled]);

  useEffect(() => {
    if (!room?.id) return;
    const timer = window.setTimeout(() => {
      warmRecommendPlaylistsModal();
      warmDjRadioModal();
      void PlayerPage.preload().then((mod) => {
        if (mod) setPlayerChunkReady(true);
      });
      void ImmersiveTransitionOverlay.preload();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [room?.id, warmRecommendPlaylistsModal, warmDjRadioModal]);

  useEffect(() => {
    if (!roomId) return;
    let cancelled = false;
    let redirectTimer: number | undefined;
    void preloadRoomShell().then(() => {
      if (!cancelled) setShellReady(true);
    }).catch(() => {
      if (!cancelled) setShellReady(true);
    });

    // 清除上一次会话残留的退出原因（如“房间已被站点管理员解散”），
    // 否则新建/加入房间后页面会误判为已被踢出并弹回大厅
    if (useRoomStore.getState().exitReason) {
      useRoomStore.getState().setExitReason(null);
    }

    let nick = useRoomStore.getState().nickname.trim();
    if (!nick) {
      nick = createRandomNickname();
      useRoomStore.getState().setNickname(nick);
    }

    // 清除上一次被踢/被解散残留的退出原因，否则新房间会误显示旧提示并被弹回首页
    useRoomStore.getState().setExitReason(null);

    const navState = location.state as { hasPassword?: boolean } | null;
    if (navState?.hasPassword && !roomPassword?.trim()) {
      setNeedsPasswordPrompt(true);
      return;
    }

    let recoveryAttempt = 0;
    const attemptJoin = () => Promise.all([
      joinRoom(roomId, nick, roomPassword),
      preloadRoomShell().catch(() => undefined),
    ]).then(([res]) => {
      if (cancelled) return;
      if (!res.success) {
        if (res.needsPassword) {
          const sentPassword = Boolean(roomPassword?.trim());
          if (sentPassword) {
            clearStoredRoomPassword(roomId, accountId);
          }
          setNeedsPasswordPrompt(true);
          setIgnoreUrlPassword(true);
          setJoinError(sentPassword ? (res.error || '密码错误') : '');
          if (parseRoomPasswordFromSearch(location.search)) {
            const nextSearch = stripRoomPasswordFromSearch(location.search);
            navigate(
              { pathname: location.pathname, search: nextSearch },
              { replace: true, state: location.state },
            );
          }
          return;
        }
        if (res.needsSession) {
          // 发布或临时连接故障保留当前入口，真实账户失效由 AccountGate 处理
          setJoinError('');
          redirectTimer = window.setTimeout(() => { if (!cancelled) void attemptJoin(); }, Math.min(30000, 1500 * 2 ** Math.min(recoveryAttempt++, 5)));
          return;
        }
        // 房间不存在等永久失败：清掉残留会话，避免重连逻辑一直转圈重试
        void leaveRoom();
        setJoinError(res.error || '加入房间失败');
        redirectTimer = window.setTimeout(() => navigate('/'), 2000);
        return;
      }

      setNeedsPasswordPrompt(false);
      rememberRoomPassword(roomId, roomPassword, accountId);
      rememberRoomVisit(roomId);
      if (res.unfinishedSongsPrompt && res.unfinishedSongsPrompt.count > 0) {
        setUnfinishedSongsPrompt(res.unfinishedSongsPrompt);
      }
      if (
        res.room
        && shouldAutoShowAnnouncement(res.room.id, res.room.announcementEnabled, res.room.announcementText)
      ) {
        setAnnouncementPopupOpen(true);
      }
    });

    void attemptJoin();

    return () => {
      cancelled = true;
      if (redirectTimer) window.clearTimeout(redirectTimer);
      // 刷新/关闭页面时不主动 leave，避免房间被暂停；依赖 socket 断开与重连
    };
  }, [roomId, roomPassword, joinRoom, leaveRoom, navigate, location.pathname, location.search, location.state]);

  useEffect(() => {
    if (!room?.id) return;
    if (!parseRoomPasswordFromSearch(location.search)) return;
    const nextSearch = stripRoomPasswordFromSearch(location.search);
    if (nextSearch === location.search) return;
    navigate(
      { pathname: location.pathname, search: nextSearch },
      { replace: true, state: location.state },
    );
  }, [room?.id, location.pathname, location.search, location.state, navigate]);

  useEffect(() => {
    if (!room?.id) return;
    if (shouldAutoShowAnnouncement(room.id, room.announcementEnabled, room.announcementText)) {
      setAnnouncementPopupOpen(true);
    }
  }, [room?.id, room?.announcementEnabled, room?.announcementText]);

  useEffect(() => {
    if (!exitReason) return;
    const redirectTimer = window.setTimeout(() => navigate('/'), 2500);
    return () => window.clearTimeout(redirectTimer);
  }, [exitReason, navigate]);

  useEffect(() => {
    let cancelled = false;
    void getAvailableSources().then((nextSources) => {
      if (!cancelled) {
        setSources(nextSources);
        setSourcesLoaded(true);
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const overlayOpen = Boolean(searchedKeyword || searching || playlistSearchLoading || albumSearchLoading);
    const anyModalOverlayOpen = overlayOpen
      || showPlayer
      || settingsOpen
      || favoritesOpen
      || songHistoryOpen
      || accountLibraryOpen
      || recommendDrawerOpen
      || djRadioDrawerOpen
      || memberOpen
      || playlistImportOpen
      || favoriteShareOpen
      || listeningCardOpen;
    document.documentElement.classList.toggle('om-overlay-open', anyModalOverlayOpen && !immersiveMode);
    if (overlayOpen && !prevOverlayOpenRef.current) {
      setOverlaySearchMode(activeSearchMode);
      const fromSearched = searchedKeyword.trim();
      let keyword = '';
      if (fromSearched.startsWith('歌单：')) {
        keyword = playlistSearchBackup?.keyword.trim() || '';
      } else if (fromSearched.startsWith('专辑：')) {
        keyword = albumSearchBackup?.keyword.trim() || '';
      } else if (!fromSearched.startsWith('正在')) {
        keyword = fromSearched;
      } else {
        keyword = query.trim();
      }
      setOverlayQuery(keyword);
    }
    prevOverlayOpenRef.current = overlayOpen;
  }, [
    activeSearchMode,
    searchedKeyword,
    searching,
    playlistSearchLoading,
    albumSearchLoading,
    playlistSearchBackup,
    albumSearchBackup,
    query,
    showPlayer,
    settingsOpen,
    favoritesOpen,
    songHistoryOpen,
    accountLibraryOpen,
    recommendDrawerOpen,
    djRadioDrawerOpen,
    memberOpen,
    playlistImportOpen,
    favoriteShareOpen,
    listeningCardOpen,
    immersiveMode,
  ]);

  useEffect(() => () => {
    document.documentElement.classList.remove('om-overlay-open');
  }, []);

  const cancelPendingSearchRequests = useCallback(() => {
    songSearchRequestRef.current += 1;
    songSearchAbortRef.current?.abort();
    playlistSearchRequestRef.current += 1;
    playlistImportRequestRef.current += 1;
    playlistImportAbortRef.current?.abort();
    albumSearchRequestRef.current += 1;
    albumSearchAbortRef.current?.abort();
    albumImportRequestRef.current += 1;
    albumImportAbortRef.current?.abort();
  }, []);

  const doSearch = useCallback(async (
    keyword: string,
    filterMode = searchFilterMode,
    suggestion?: SelectedMusicSuggestion,
    artistFilter?: string,
  ) => {
    cancelPendingSearchRequests();
    const requestId = ++songSearchRequestRef.current;
    songArtistFilterRef.current = artistFilter;
    const controller = new AbortController();
    songSearchAbortRef.current = controller;

    resetRadioProgramState();
    setPlaylistSearchLoading(false);
    setAlbumSearchLoading(false);
    if (isRadioResults) {
      setIsRadioResults(false);
      setSearchDetailOrigin(null);
    }

    if (!keyword.trim()) {

      if (requestId === songSearchRequestRef.current) {
        setResults([]);
        setSearching(false);
      }

      return;

    }

    setSearching(true);
    const songLink = artistFilter ? null : detectSongLink(keyword);
    if (songLink) setResults([]);

    try {

      // 音源配置还在加载时不能传空数组，否则 searchAllSongs 会直接返回空结果。
      const songs = songLink ? [await getSongByShareLink(songLink, controller.signal)] : await searchAllSongs(keyword, sources.length > 0 ? sources : undefined, {
        filterMode,
        suggestion,
        artist: artistFilter,
        signal: controller.signal,
      });

      if (requestId === songSearchRequestRef.current) setResults(songs);

    } catch (error) {

      if (requestId === songSearchRequestRef.current && !controller.signal.aborted) {
        setResults([]);
        if (songLink) showToast(error instanceof Error ? error.message : '单曲链接解析失败', 'error');
      }

    } finally {

      if (requestId === songSearchRequestRef.current) setSearching(false);

    }

  }, [sources, searchFilterMode, isRadioResults, resetRadioProgramState, showToast, cancelPendingSearchRequests]);

  const handleSearchFilterChange = useCallback((next: SearchFilterMode) => {
    if (isPlaylistResults || isAlbumResults || isRadioResults) return;
    setSearchFilterMode(next);
    if (searchedKeyword.trim()) {
      doSearch(searchedKeyword, next, undefined, songArtistFilterRef.current);
    }
  }, [isPlaylistResults, isAlbumResults, isRadioResults, searchedKeyword, doSearch]);

  const doPlaylistSearch = useCallback(async (
    keyword: string,
    page = 1,
    channel = playlistChannelFilter,
    limit = playlistSearchPageSize,
  ) => {
    cancelPendingSearchRequests();
    const reqId = ++playlistSearchRequestRef.current;
    resetRadioProgramState();
    setSearching(false);
    setAlbumSearchLoading(false);
    const trimmed = keyword.trim();
    if (!trimmed) {
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      setPlaylistSearchLoading(false);
      return;
    }
    setPlaylistSearchLoading(true);
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setResults([]);
    try {
      const data = await searchPlaylists(trimmed, page, limit, channel);
      if (reqId !== playlistSearchRequestRef.current) return;
      setPlaylistSearchResults(data.playlists);
      setPlaylistSearchPage(data.page);
      setPlaylistSearchTotal(data.total);
      setPlaylistSearchLoading(false);
    } catch (err) {
      if (reqId !== playlistSearchRequestRef.current) return;
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      setPlaylistSearchLoading(false);
      showToast(err instanceof Error ? err.message : '歌单搜索失败', 'error');
    }
  }, [playlistChannelFilter, playlistSearchPageSize, showToast, resetRadioProgramState, cancelPendingSearchRequests]);

  const handlePlaylistPageChange = useCallback((nextPage: number) => {
    void doPlaylistSearch(searchedKeyword, nextPage);
  }, [searchedKeyword, doPlaylistSearch]);

  const handlePlaylistPageSizeChange = useCallback((next: SongResultPageSize) => {
    setPlaylistSearchPageSize(next);
    setStoredSongResultPageSize(next);
    if (searchedKeyword.trim() && activeSearchMode === 'playlist') {
      void doPlaylistSearch(searchedKeyword, 1, playlistChannelFilter, next);
    }
  }, [searchedKeyword, activeSearchMode, playlistChannelFilter, doPlaylistSearch]);

  const handlePlaylistChannelChange = useCallback((next: PlaylistChannelFilterMode) => {
    setPlaylistChannelFilter(next);
    if (searchedKeyword.trim() && activeSearchMode === 'playlist') {
      void doPlaylistSearch(searchedKeyword, 1, next);
    }
  }, [searchedKeyword, activeSearchMode, doPlaylistSearch]);

  const doAlbumSearch = useCallback(async (
    keyword: string,
    page = 1,
    channel = albumChannelFilter,
    limit = albumSearchPageSize,
  ) => {
    cancelPendingSearchRequests();
    const reqId = ++albumSearchRequestRef.current;
    const controller = new AbortController();
    albumSearchAbortRef.current = controller;
    resetRadioProgramState();
    setSearching(false);
    setPlaylistSearchLoading(false);
    const trimmed = keyword.trim();
    if (!trimmed) {
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      setAlbumSearchLoading(false);
      return;
    }
    setAlbumSearchLoading(true);
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setResults([]);
    try {
      const data = await searchAlbums(trimmed, page, limit, channel, controller.signal);
      if (reqId !== albumSearchRequestRef.current) return;
      setAlbumSearchResults(data.albums);
      setAlbumSearchPage(data.page);
      setAlbumSearchTotal(data.total);
      setAlbumSearchLoading(false);
    } catch (err) {
      if (reqId !== albumSearchRequestRef.current || controller.signal.aborted) return;
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      setAlbumSearchLoading(false);
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      showToast(isTimeout ? '专辑搜索超时，请重试' : (err instanceof Error ? err.message : '专辑搜索失败'), 'error');
    }
  }, [albumChannelFilter, albumSearchPageSize, showToast, resetRadioProgramState, cancelPendingSearchRequests]);

  const handleAlbumPageChange = useCallback((nextPage: number) => {
    void doAlbumSearch(searchedKeyword, nextPage);
  }, [searchedKeyword, doAlbumSearch]);

  const handleAlbumPageSizeChange = useCallback((next: SongResultPageSize) => {
    setAlbumSearchPageSize(next);
    setStoredSongResultPageSize(next);
    if (searchedKeyword.trim() && activeSearchMode === 'album') {
      void doAlbumSearch(searchedKeyword, 1, albumChannelFilter, next);
    }
  }, [searchedKeyword, activeSearchMode, albumChannelFilter, doAlbumSearch]);

  const handleAlbumChannelChange = useCallback((next: AlbumChannelFilterMode) => {
    setAlbumChannelFilter(next);
    if (searchedKeyword.trim() && activeSearchMode === 'album') {
      void doAlbumSearch(searchedKeyword, 1, next);
    }
  }, [searchedKeyword, activeSearchMode, doAlbumSearch]);

  const handleAlbumImport = useCallback(async (
    platform: AlbumPlatform,
    input: string,
    options?: { hintAlbum?: Partial<AlbumSearchItem> | null; origin?: SearchDetailOrigin | null },
  ) => {
    cancelPendingSearchRequests();
    const importReqId = ++albumImportRequestRef.current;
    const importController = new AbortController();
    albumImportAbortRef.current = importController;
    resetRadioProgramState();
    setPlaylistSearchLoading(false);
    setAlbumSearchLoading(false);

    if (!options?.origin && activeSearchMode === 'album' && searchedKeyword.trim() && albumSearchResults.length > 0) {
      setAlbumSearchBackup({
        keyword: searchedKeyword,
        results: albumSearchResults,
        page: albumSearchPage,
        total: albumSearchTotal,
        channel: albumChannelFilter,
        pageSize: albumSearchPageSize,
      });
    } else if (options?.origin) {
      setSearchDetailOrigin(options.origin);
    }

    setSearching(true);
    setIsPlaylistResults(false);
    setIsAlbumResults(true);
    setIsRadioResults(false);
    setActiveAlbumDetail(null);
    if (!isLgUp) {
      setSearchMode('song');
    }
    setActiveSearchMode('song');
    setOverlaySearchMode('song');
    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setAlbumSearchResults([]);
    setAlbumSearchTotal(0);
    const platformLabel = platform === 'netease' ? '网易' : platform === 'qq' ? 'QQ' : platform === 'kugou' ? '酷狗' : '汽水';
    setSearchedKeyword(`正在加载${platformLabel}专辑…`);
    setResults([]);

    try {
      const result = await importAlbum(platform, input, options?.hintAlbum, importController.signal);
      if (importReqId !== albumImportRequestRef.current) return;
      setActiveAlbumDetail(result.album);
      setResults(result.songs);
      setSearchedKeyword(`专辑：${result.album.name}`);
      if (result.songs.length === 0) {
        showToast('专辑为空或曲目暂不可解析', 'error');
      }
    } catch (err) {
      if (importReqId !== albumImportRequestRef.current || importController.signal.aborted) return;
      setResults([]);
      setSearchedKeyword('');
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setSearchDetailOrigin(null);
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      showToast(isTimeout ? '专辑加载超时，请重试' : (err instanceof Error ? err.message : '专辑加载失败'), 'error');
    } finally {
      if (importReqId === albumImportRequestRef.current) {
        setSearching(false);
      }
    }
  }, [showToast, activeSearchMode, searchedKeyword, albumSearchResults, albumSearchPage, albumSearchTotal, albumChannelFilter, albumSearchPageSize, isLgUp, resetRadioProgramState, cancelPendingSearchRequests]);

  const handleSelectAlbumFromSearch = useCallback((album: AlbumSearchItem) => {
    void handleAlbumImport(album.platform, album.id, { hintAlbum: album });
  }, [handleAlbumImport]);

  const handleToggleFavoriteAlbumItem = useCallback((album: AlbumSearchItem | FavoriteAlbum) => {
    const input: FavoriteAlbum = 'platform' in album ? toFavoriteAlbumInput(album) : album;
    void toggleFavoriteAlbum(input);
  }, [toggleFavoriteAlbum]);

  const handleOpenFavoriteAlbum = useCallback((album: FavoriteAlbum) => {
    setFavoritesOpen(false);
    const platform = albumSourceToPlatform(album.source);
    void handleAlbumImport(platform, album.id, {
      origin: 'favorite-albums',
      hintAlbum: {
        id: album.id,
        platform,
        source: album.source,
        name: album.name,
        artist: album.artist,
        pic: album.pic,
        coverImgUrl: album.pic,
        trackCount: album.trackCount || 0,
        publishTime: album.publishTime,
      },
    });
  }, [handleAlbumImport]);

  const handleFavoriteAllAlbumTracks = useCallback(async () => {
    if (savingAlbumTracks || results.length === 0) return;
    setSavingAlbumTracks(true);
    try {
      const res = await importFavorites(results);
      if (!res.success) {
        showToast(res.error || '批量收藏失败', 'error');
        return;
      }
      const imported = res.imported ?? 0;
      const dropped = res.dropped ?? 0;
      if (imported > 0) {
        showToast(dropped > 0 ? `已收藏 ${imported} 首专辑歌曲（${dropped} 首因上限未保存）` : `已收藏本专辑 ${imported} 首歌曲`, 'success');
      } else {
        showToast('本专辑歌曲均已在我的收藏中', 'success');
      }
    } finally {
      setSavingAlbumTracks(false);
    }
  }, [savingAlbumTracks, results, importFavorites, showToast]);

  const handlePlaylistImport = useCallback(async (
    platform: PlaylistPlatform,
    input: string,
    options?: { deferOverlay?: boolean },
  ) => {
    cancelPendingSearchRequests();
    const playlistImportReqId = ++playlistImportRequestRef.current;
    const importController = new AbortController();
    playlistImportAbortRef.current = importController;
    resetRadioProgramState();
    setSearching(false);
    setPlaylistSearchLoading(false);
    setAlbumSearchLoading(false);
    setPlaylistImportOpen(false);
    if (activeSearchMode === 'playlist' && searchedKeyword.trim() && playlistSearchResults.length > 0) {
      setPlaylistSearchBackup({
        keyword: searchedKeyword,
        results: playlistSearchResults,
        page: playlistSearchPage,
        total: playlistSearchTotal,
        channel: playlistChannelFilter,
        pageSize: playlistSearchPageSize,
      });
    }
    const deferOverlay = options?.deferOverlay ?? false;

    if (!deferOverlay) {
      setSearching(true);
      setIsPlaylistResults(true);
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setIsRadioResults(false);
      if (!isLgUp) {
        setSearchMode('song');
      }
      setActiveSearchMode('song');
      setOverlaySearchMode('song');
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      const platformLabel = platform === 'netease' ? '网易' : platform === 'qq' ? 'QQ' : '汽水';
      setSearchedKeyword(`正在解析${platformLabel}歌单…`);
      setResults([]);
    }

    try {
      const result = await importPlaylist(platform, input, importController.signal);
      if (playlistImportReqId !== playlistImportRequestRef.current) return;
      if (result.playlistId) {
        rememberPlaylistImportHistory({ platform, playlistId: result.playlistId, name: result.name });
      }

      if (deferOverlay) {
        if (!isLgUp) {
          setSearchMode('song');
        }
        setRecommendDrawerOpen(false);
        setIsPlaylistResults(true);
        setIsAlbumResults(false);
        setActiveAlbumDetail(null);
        setIsRadioResults(false);
        setActiveSearchMode('song');
        setOverlaySearchMode('song');
        setPlaylistSearchResults([]);
        setPlaylistSearchTotal(0);
        setAlbumSearchResults([]);
        setAlbumSearchTotal(0);
      }

      setResults(result.songs);
      setSearchedKeyword(`歌单：${result.name}`);

      if (result.songs.length === 0) {
        showToast('歌单为空或歌曲无法解析', 'error');
      } else if (result.failed && result.failed > 0) {
        showToast(`已解析 ${result.songs.length} 首，${result.failed} 首失败，请自选点歌`, 'success');
      } else {
        showToast(`已解析 ${result.songs.length} 首，请在结果中自选点歌`, 'success');
      }
    } catch (err) {
      if (playlistImportReqId !== playlistImportRequestRef.current || importController.signal.aborted) return;
      setResults([]);
      setSearchedKeyword('');
      setIsPlaylistResults(false);
      setIsRadioResults(false);
      setSearchDetailOrigin(null);
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      showToast(isTimeout ? '歌单解析超时，请重试' : (err instanceof Error ? err.message : '歌单解析失败'), 'error');
    } finally {
      if (!deferOverlay && playlistImportReqId === playlistImportRequestRef.current) {
        setSearching(false);
      }
    }
  }, [showToast, activeSearchMode, searchedKeyword, playlistSearchResults, playlistSearchPage, playlistSearchTotal, playlistChannelFilter, playlistSearchPageSize, isLgUp, resetRadioProgramState, cancelPendingSearchRequests]);

  const handleRecommendPlaylistSelect = useCallback(async (playlist: PlaylistSearchItem) => {
    setSearchDetailOrigin('recommend-playlist');
    await handlePlaylistImport(playlist.platform, playlist.id, { deferOverlay: true });
  }, [handlePlaylistImport]);

  const handleSelectPlaylistFromSearch = useCallback((platform: PlaylistPlatform, id: string) => {
    void handlePlaylistImport(platform, id);
  }, [handlePlaylistImport]);

  const applyRadioProgramPage = useCallback(async (
    radio: DjRadioItem,
    page: number,
    pageSize: SongResultPageSize,
    initial = false,
  ) => {
    const requestId = ++radioProgramRequestRef.current;
    radioProgramAbortRef.current?.abort();
    const controller = new AbortController();
    radioProgramAbortRef.current = controller;
    setRadioProgramLoading(true);

    try {
      const result = await fetchDjPrograms(radio.id, page, pageSize, controller.signal, {
        knownName: radio.name,
        knownTotal: radio.trackCount,
      });
      if (radioProgramRequestRef.current !== requestId) return;

      const knownTotal = result.total > 0
        ? result.total
        : radio.trackCount > 0
          ? radio.trackCount
          : radioProgramTotalRef.current;
      const fallbackTotal = result.upstreamCount >= pageSize
        ? page * pageSize + 1
        : (page - 1) * pageSize + result.upstreamCount;
      const total = knownTotal > 0 ? knownTotal : fallbackTotal;

      if (initial) {
        setDjRadioDrawerOpen(false);
      }
      setRadioProgramRadio(radio);
      setRadioProgramPage(page);
      radioProgramTotalRef.current = total;
      setRadioProgramTotal(total);
      setIsRadioResults(true);
      setIsPlaylistResults(false);
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setSearchDetailOrigin('radio');
      setActiveSearchMode('song');
      setOverlaySearchMode('song');
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      setResults(result.songs);
      setSearchedKeyword(`电台：${result.name || radio.name}`);

      if (initial) {
        if (result.songs.length === 0) {
          showToast(result.upstreamCount > 0 ? '本页节目已被站点过滤' : '电台暂无可用节目', 'error');
        } else {
          showToast('电台节目已分页加载，请翻页自选点歌', 'success');
        }
      }
    } catch (err) {
      if (controller.signal.aborted || radioProgramRequestRef.current !== requestId) return;
      if (initial) {
        setResults([]);
        setSearchedKeyword('');
        setIsRadioResults(false);
        setSearchDetailOrigin(null);
        setRadioProgramRadio(null);
        radioProgramTotalRef.current = 0;
        setRadioProgramTotal(0);
      }
      showToast(err instanceof Error ? err.message : '电台加载失败', 'error');
    } finally {
      if (radioProgramRequestRef.current === requestId) {
        setRadioProgramLoading(false);
      }
    }
  }, [showToast]);

  const handleDjRadioSelect = useCallback(async (radio: DjRadioItem) => {
    cancelPendingSearchRequests();
    setSearching(false);
    setPlaylistSearchLoading(false);
    setAlbumSearchLoading(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    if (activeSearchMode === 'playlist' && searchedKeyword.trim() && playlistSearchResults.length > 0) {
      setPlaylistSearchBackup({
        keyword: searchedKeyword,
        results: playlistSearchResults,
        page: playlistSearchPage,
        total: playlistSearchTotal,
        channel: playlistChannelFilter,
        pageSize: playlistSearchPageSize,
      });
    }

    const pageSize = getStoredSongResultPageSize();
    resetRadioProgramState();
    setRadioProgramPageSize(pageSize);
    if (!isLgUp) {
      setSearchMode('song');
    }
    await applyRadioProgramPage(radio, 1, pageSize, true);
  }, [
    cancelPendingSearchRequests,
    activeSearchMode,
    searchedKeyword,
    playlistSearchResults,
    playlistSearchPage,
    playlistSearchTotal,
    playlistChannelFilter,
    playlistSearchPageSize,
    isLgUp,
    resetRadioProgramState,
    applyRadioProgramPage,
  ]);

  const handleRadioProgramPageChange = useCallback((page: number) => {
    if (!radioProgramRadio || radioProgramLoading || page === radioProgramPage) return;
    void applyRadioProgramPage(radioProgramRadio, page, radioProgramPageSize);
  }, [radioProgramRadio, radioProgramLoading, radioProgramPage, radioProgramPageSize, applyRadioProgramPage]);

  const handleRadioProgramPageSizeChange = useCallback((size: SongResultPageSize) => {
    setRadioProgramPageSize(size);
    if (!radioProgramRadio) return;
    void applyRadioProgramPage(radioProgramRadio, 1, size);
  }, [radioProgramRadio, applyRadioProgramPage]);

  const handleArtistClick = useCallback((artist: string) => {
    const keyword = artist.trim();
    if (!keyword) return;
    setActiveSearchMode('song');
    setSearchMode('song');
    setOverlaySearchMode('song');
    setIsPlaylistResults(false);
    setIsRadioResults(false);
    setSearchDetailOrigin(null);
    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setQuery(keyword);
    setOverlayQuery(keyword);
    setSearchedKeyword(keyword);
    void doSearch(keyword, searchFilterMode, undefined, keyword);
  }, [doSearch, searchFilterMode]);

  const handleSearch = useCallback((selectedKeyword?: string, suggestion?: SelectedMusicSuggestion) => {
    const keyword = (selectedKeyword ?? query).trim();
    const songLink = detectSongLink(keyword);
    if (keyword && !songLink) rememberSearch(searchMode, keyword);
    const detectedAlbumPlatform = songLink ? null : detectAlbumLink(keyword);
    if (detectedAlbumPlatform) {
      void handleAlbumImport(detectedAlbumPlatform, keyword);
      return;
    }
    const detectedPlatform = songLink ? null : detectPlaylistLink(keyword);
    if (detectedPlatform) {
      void handlePlaylistImport(detectedPlatform, keyword);
      return;
    }
    if (songLink) setSearchMode('song');
    setActiveSearchMode(songLink ? 'song' : searchMode);
    if (!songLink && searchMode === 'playlist') {
      setSearchedKeyword(keyword);
      setIsPlaylistResults(false);
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      void doPlaylistSearch(keyword, 1);
      return;
    }
    if (!songLink && searchMode === 'album') {
      setSearchedKeyword(keyword);
      setIsPlaylistResults(false);
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      void doAlbumSearch(keyword, 1);
      return;
    }
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setAlbumSearchResults([]);
    setAlbumSearchTotal(0);
    setSearchedKeyword(keyword);
    void doSearch(keyword, searchFilterMode, suggestion);
  }, [query, searchMode, searchFilterMode, doPlaylistSearch, doAlbumSearch, doSearch, handlePlaylistImport, handleAlbumImport, rememberSearch]);

  const handleSearchModeChange = useCallback((mode: SearchMode) => {
    if (mode === searchMode) return;

    const fromQuery = query.trim();
    let keyword = fromQuery;
    if (!keyword) {
      const fromSearched = searchedKeyword.trim();
      if (fromSearched.startsWith('歌单：')) {
        keyword = playlistSearchBackup?.keyword.trim() || '';
      } else if (fromSearched.startsWith('专辑：')) {
        keyword = albumSearchBackup?.keyword.trim() || '';
      } else if (!fromSearched.startsWith('正在')) {
        keyword = fromSearched;
      }
    }
    if (!keyword) {
      setSearchMode(mode);
      return;
    }

    setSearchMode(mode);
    setActiveSearchMode(mode);
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);

    if (mode === 'playlist') {
      setResults([]);
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      setSearchedKeyword(keyword);
      void doPlaylistSearch(keyword, 1);
      return;
    }
    if (mode === 'album') {
      setResults([]);
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      setSearchedKeyword(keyword);
      void doAlbumSearch(keyword, 1);
      return;
    }

    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setAlbumSearchResults([]);
    setAlbumSearchTotal(0);
    setSearchedKeyword(keyword);
    void doSearch(keyword);
  }, [searchMode, query, searchedKeyword, playlistSearchBackup, albumSearchBackup, doPlaylistSearch, doAlbumSearch, doSearch]);

  const handleOverlaySearch = useCallback((selectedKeyword?: string, suggestion?: SelectedMusicSuggestion) => {
    const keyword = (selectedKeyword ?? overlayQuery).trim();
    const songLink = detectSongLink(keyword);
    if (keyword && !songLink) rememberSearch(overlaySearchMode, keyword);
    const detectedAlbumPlatform = songLink ? null : detectAlbumLink(keyword);
    if (detectedAlbumPlatform) {
      void handleAlbumImport(detectedAlbumPlatform, keyword);
      return;
    }
    const detectedPlatform = songLink ? null : detectPlaylistLink(keyword);
    if (detectedPlatform) {
      void handlePlaylistImport(detectedPlatform, keyword);
      return;
    }
    if (songLink) setOverlaySearchMode('song');
    setActiveSearchMode(songLink ? 'song' : overlaySearchMode);
    if (!songLink && overlaySearchMode === 'playlist') {
      setSearchedKeyword(keyword);
      setIsPlaylistResults(false);
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      void doPlaylistSearch(keyword, 1);
      return;
    }
    if (!songLink && overlaySearchMode === 'album') {
      setSearchedKeyword(keyword);
      setIsPlaylistResults(false);
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      void doAlbumSearch(keyword, 1);
      return;
    }
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setAlbumSearchResults([]);
    setAlbumSearchTotal(0);
    setSearchedKeyword(keyword);
    void doSearch(keyword, searchFilterMode, suggestion);
  }, [overlayQuery, overlaySearchMode, searchFilterMode, doPlaylistSearch, doAlbumSearch, doSearch, handlePlaylistImport, handleAlbumImport, rememberSearch]);

  const handleOverlaySearchModeChange = useCallback((mode: SearchMode) => {
    if (mode === overlaySearchMode) return;

    const fromQuery = overlayQuery.trim();
    let keyword = fromQuery;
    if (!keyword) {
      const fromSearched = searchedKeyword.trim();
      if (fromSearched.startsWith('歌单：')) {
        keyword = playlistSearchBackup?.keyword.trim() || '';
      } else if (fromSearched.startsWith('专辑：')) {
        keyword = albumSearchBackup?.keyword.trim() || '';
      } else if (!fromSearched.startsWith('正在')) {
        keyword = fromSearched;
      }
    }
    if (!keyword) {
      setOverlaySearchMode(mode);
      return;
    }

    setOverlaySearchMode(mode);
    setActiveSearchMode(mode);
    setOverlayQuery(keyword);
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);

    if (mode === 'playlist') {
      setResults([]);
      setAlbumSearchResults([]);
      setAlbumSearchTotal(0);
      setSearchedKeyword(keyword);
      void doPlaylistSearch(keyword, 1);
      return;
    }
    if (mode === 'album') {
      setResults([]);
      setPlaylistSearchResults([]);
      setPlaylistSearchTotal(0);
      setSearchedKeyword(keyword);
      void doAlbumSearch(keyword, 1);
      return;
    }

    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setAlbumSearchResults([]);
    setAlbumSearchTotal(0);
    setSearchedKeyword(keyword);
    void doSearch(keyword);
  }, [overlaySearchMode, overlayQuery, searchedKeyword, playlistSearchBackup, albumSearchBackup, doPlaylistSearch, doAlbumSearch, doSearch]);

  const clearSearchResults = useCallback(() => {
    songArtistFilterRef.current = undefined;
    cancelPendingSearchRequests();
    resetRadioProgramState();
    setQuery('');
    setOverlayQuery('');
    setResults([]);
    setPlaylistSearchResults([]);
    setPlaylistSearchTotal(0);
    setPlaylistSearchLoading(false);
    setAlbumSearchResults([]);
    setAlbumSearchTotal(0);
    setAlbumSearchLoading(false);
    setSearching(false); // 立即停止搜索状态
    setSearchedKeyword('');
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setIsRadioResults(false);
    setSearchDetailOrigin(null);
    setListPageSongs([]);
    setPlaylistSearchBackup(null);
    setAlbumSearchBackup(null);
    setActiveSearchMode('song');
    setOverlaySearchMode('song');
  }, [cancelPendingSearchRequests, resetRadioProgramState]);

  const handleBackToPlaylistSearch = useCallback(() => {
    cancelPendingSearchRequests();
    resetRadioProgramState();
    setSearching(false);
    setPlaylistSearchLoading(false);
    setAlbumSearchLoading(false);
    if (!playlistSearchBackup) {
      clearSearchResults();
      return;
    }
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setIsRadioResults(false);
    setSearchDetailOrigin(null);
    setResults([]);
    setActiveSearchMode('playlist');
    setOverlaySearchMode('playlist');
    setSearchedKeyword(playlistSearchBackup.keyword);
    setOverlayQuery(playlistSearchBackup.keyword);
    if (!isLgUp) {
      setSearchMode('playlist');
      setQuery(playlistSearchBackup.keyword);
    }
    setPlaylistSearchResults(playlistSearchBackup.results);
    setPlaylistSearchPage(playlistSearchBackup.page);
    setPlaylistSearchTotal(playlistSearchBackup.total);
    setPlaylistChannelFilter(playlistSearchBackup.channel);
    setPlaylistSearchPageSize(playlistSearchBackup.pageSize);
    setListPageSongs([]);
  }, [cancelPendingSearchRequests, resetRadioProgramState, playlistSearchBackup, clearSearchResults, isLgUp]);

  const handleBackToAlbumSearch = useCallback(() => {
    cancelPendingSearchRequests();
    resetRadioProgramState();
    setSearching(false);
    setPlaylistSearchLoading(false);
    setAlbumSearchLoading(false);
    if (!albumSearchBackup) {
      clearSearchResults();
      return;
    }
    setIsPlaylistResults(false);
    setIsAlbumResults(false);
    setActiveAlbumDetail(null);
    setIsRadioResults(false);
    setSearchDetailOrigin(null);
    setResults([]);
    setActiveSearchMode('album');
    setOverlaySearchMode('album');
    setSearchedKeyword(albumSearchBackup.keyword);
    setOverlayQuery(albumSearchBackup.keyword);
    if (!isLgUp) {
      setSearchMode('album');
      setQuery(albumSearchBackup.keyword);
    }
    setAlbumSearchResults(albumSearchBackup.results);
    setAlbumSearchPage(albumSearchBackup.page);
    setAlbumSearchTotal(albumSearchBackup.total);
    setAlbumChannelFilter(albumSearchBackup.channel);
    setAlbumSearchPageSize(albumSearchBackup.pageSize);
    setListPageSongs([]);
  }, [cancelPendingSearchRequests, resetRadioProgramState, albumSearchBackup, clearSearchResults, isLgUp]);

  const handleBackFromDetail = useCallback(() => {
    cancelPendingSearchRequests();
    if (searchDetailOrigin === 'radio') {
      resetRadioProgramState();
      setIsRadioResults(false);
      setResults([]);
      setSearchedKeyword('');
      setSearching(false);
      setSearchDetailOrigin(null);
      setListPageSongs([]);
      setActiveSearchMode('song');
      setOverlaySearchMode('song');
      setDjRadioDrawerOpen(true);
      return;
    }
    if (searchDetailOrigin === 'recommend-playlist') {
      resetRadioProgramState();
      setIsPlaylistResults(false);
      setResults([]);
      setSearchedKeyword('');
      setSearching(false);
      setSearchDetailOrigin(null);
      setListPageSongs([]);
      setActiveSearchMode('song');
      setOverlaySearchMode('song');
      setRecommendDrawerOpen(true);
      return;
    }
    if (searchDetailOrigin === 'favorite-albums') {
      resetRadioProgramState();
      setIsAlbumResults(false);
      setActiveAlbumDetail(null);
      setResults([]);
      setSearchedKeyword('');
      setSearching(false);
      setSearchDetailOrigin(null);
      setListPageSongs([]);
      setActiveSearchMode('song');
      setOverlaySearchMode('song');
      setFavoritesTab('albums');
      setFavoritesOpen(true);
      return;
    }
    if (isAlbumResults && albumSearchBackup) {
      handleBackToAlbumSearch();
    } else if (isPlaylistResults && playlistSearchBackup) {
      handleBackToPlaylistSearch();
    } else {
      clearSearchResults();
    }
  }, [cancelPendingSearchRequests, searchDetailOrigin, isAlbumResults, albumSearchBackup, isPlaylistResults, playlistSearchBackup, handleBackToAlbumSearch, handleBackToPlaylistSearch, clearSearchResults, resetRadioProgramState]);

  const handleAdd = useCallback(async (song: SearchResult, jump = false): Promise<boolean> => {
    const blockReason = getCurrentSongRequestBlockReason();
    if (blockReason) {
      showToast(blockReason, 'error');
      return false;
    }
    const key = songKey(song);
    setAddingId(key);
    const res = await addSong({
      id: song.id,
      source: song.source,
      name: song.name,
      artist: song.artist,
      album: song.album,
      pic: song.pic,
      duration: song.duration,
      url: song.url,
      lrc: song.lrc,
      ...(song.isCloud === true && song.source === 'netease' ? { isCloud: true } : {}),
    }, { jump });
    setAddingId(null);
    if (res.success) {
      lastSongRequestAtRef.current = Date.now();
      if (jump) showToast('已点歌并插队到下一首', 'success');
      return true;
    }
    if (res.error) {
      showToast(res.error, 'error');
    }
    return false;
  }, [getCurrentSongRequestBlockReason, addSong, showToast]);

  const handleReplayHistorySong = useCallback(async (song: SongHistoryItem) => {
    const key = songKey(song);
    if (replayingHistoryRef.current.has(key)) return;
    replayingHistoryRef.current.add(key);
    const requestRoomId = useRoomStore.getState().room?.id;
    const ok = await handleAdd(song as SearchResult).finally(() => replayingHistoryRef.current.delete(key));
    if (useRoomStore.getState().room?.id !== requestRoomId) return;
    if (ok) {
      setReplayedHistoryKeys((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    }
  }, [handleAdd]);

  const handleAddNext = useCallback((song: SearchResult) => {
    void handleAdd(song, true);
  }, [handleAdd]);

  const handleRemoveFromSearch = useCallback(async (song: SearchResult) => {
    if (cancelSongPendingRef.current) return;
    const key = songKey(song);
    const queued = useRoomStore.getState().room?.queue.find((item) => songKey(item) === key);
    if (!queued) {
      showToast('歌曲已不在待播队列', 'error');
      return;
    }
    cancelSongPendingRef.current = true;
    setAddingId(key);
    try {
      const success = await removeSong(queued.queueId);
      showToast(success ? '已取消点歌' : '取消点歌失败，可能无权限或歌曲已开始播放', success ? 'success' : 'error');
    } finally {
      cancelSongPendingRef.current = false;
      setAddingId(current => current === key ? null : current);
    }
  }, [removeSong, showToast]);

  const handleListPageResultsChange = useCallback((songs: SearchResult[]) => {
    setListPageSongs((prev) => {
      if (prev === songs) return prev;
      if (prev.length === songs.length && prev.every((item, idx) => item === songs[idx])) return prev;
      return songs;
    });
  }, []);

  /** 分享音乐卡片到当前房间聊天：先弹窗确认文案，再发送；不限房间播放 */
  const [shareCardSong, setShareCardSong] = useState<Song | null>(null);
  const [shareCardSending, setShareCardSending] = useState(false);

  const handleShareSongToChat = useCallback((song: Song) => {
    if (!song?.id || !song.name) {
      showToast('歌曲信息不完整，无法分享', 'error');
      return;
    }
    setShareCardSong({
      id: song.id,
      source: song.source || 'netease',
      name: song.name,
      artist: song.artist || '未知歌手',
      album: song.album,
      duration: song.duration,
      pic: song.pic,
    });
  }, [showToast]);

  const closeShareCardModal = useCallback(() => {
    if (shareCardSending) return;
    setShareCardSong(null);
  }, [shareCardSending]);

  const confirmShareSongToChat = useCallback(async (text: string) => {
    if (!shareCardSong || shareCardSending) return;
    setShareCardSending(true);
    const res = await shareSongToChat({
      id: shareCardSong.id,
      source: shareCardSong.source,
      name: shareCardSong.name,
      artist: shareCardSong.artist,
      album: shareCardSong.album,
      duration: shareCardSong.duration,
      pic: shareCardSong.pic,
    }, text);
    setShareCardSending(false);
    if (res.success) {
      setShareCardSong(null);
      showToast('已分享到聊天', 'success');
      return;
    }
    showToast(res.error || '分享失败', 'error');
  }, [shareCardSending, shareCardSong, shareSongToChat, showToast]);

  const handleAddMany = useCallback(async (songs: SearchResult[]) => {
    if (addingPageRef.current || addingPage || songs.length === 0) return;
    const blockReason = getSongRequestBlockReason(
      useRoomStore.getState().room,
      isOwner,
      isAdmin,
      useRoomStore.getState().mySocketId,
      lastSongRequestAtRef.current || null,
      useRoomStore.getState().canControlPlayback,
    );
    if (blockReason) {
      showToast(blockReason, 'error');
      return;
    }
    addingPageRef.current = true;
    setAddingPage(true);
    try {
      const result = await addSongsToQueue(songs, {
        getRoom: () => useRoomStore.getState().room,
        addSong,
        addSongs,
      });
      const toast = formatBulkAddToast(result);
      showToast(toast.message, toast.type);
    } finally {
      addingPageRef.current = false;
      setAddingPage(false);
    }
  }, [addingPage, addSong, addSongs, showToast, isOwner, isAdmin]);

  const handleSaveFmMode = useCallback(async (mode: string, source?: FmSource) => {
    if (fmSaving) return;
    setFmSaving(true);
    const res = await setRoomFmMode(mode, source);
    setFmSaving(false);
    if (res.success) {
      showToast('漫游模式已更新', 'success');
    } else {
      showToast(res.error || '漫游模式设置失败', 'error');
    }
  }, [fmSaving, setRoomFmMode, showToast]);

  const handleSavePlaylistRoaming = useCallback(async (payload: { platform?: 'netease' | 'qq' | 'kugou' | 'qishui'; input?: string; clear?: boolean; playlistId?: string; playlistSource?: FmSource; playlistName?: string; dedupeByName?: boolean; playlistEnabled?: boolean }) => {
    const res = await setRoomPlaylistRoaming(payload);
    if (res.success) {
      showToast(payload.clear ? (payload.playlistId ? '已移出歌单' : '已清除全部歌单') : typeof payload.dedupeByName === 'boolean' && !payload.input ? '歌名去重设置已更新' : '指定歌单已更新', 'success');
    } else {
      showToast(res.error || '指定歌单设置失败', 'error');
    }
    return res;
  }, [setRoomPlaylistRoaming, showToast]);

  const handleTransferOwner = useCallback(async (userId: string) => {
    if (transferSaving) return;
    setTransferSaving(true);
    const res = await transferOwner(userId);
    setTransferSaving(false);
    if (res.success) {
      showToast(res.message || '房主已转让', 'success');
      setSettingsOpen(false);
    } else {
      showToast(res.error || '转让失败', 'error');
    }
  }, [transferSaving, transferOwner, showToast]);

  const handleDestroyRoom = useCallback(async () => {
    if (destroySaving) return;
    setDestroySaving(true);
    const res = await destroyRoom();
    setDestroySaving(false);
    if (res.success) {
      setSettingsOpen(false);
      // 服务端会踢出所有人（含自己），由 kicked 带回首页
    } else {
      showToast(res.error || '解散失败', 'error');
    }
  }, [destroySaving, destroyRoom, showToast]);

  const handleApplyPermanent = useCallback(async (note?: string) => {
    if (permanentSaving) return;
    setPermanentSaving(true);
    const res = await applyRoomPermanent(note);
    setPermanentSaving(false);
    if (res.success) {
      showToast('常驻申请已提交，请等待管理员审核', 'success');
    } else {
      showToast(res.error || '提交失败', 'error');
    }
  }, [permanentSaving, applyRoomPermanent, showToast]);

  const handleCancelPermanent = useCallback(async () => {
    if (permanentSaving) return;
    setPermanentSaving(true);
    const res = await cancelRoomPermanent();
    setPermanentSaving(false);
    if (res.success) {
      showToast('已撤销常驻申请', 'success');
    } else {
      showToast(res.error || '撤销失败', 'error');
    }
  }, [permanentSaving, cancelRoomPermanent, showToast]);

  const handleSaveAnnouncement = useCallback(async (options: { enabled: boolean; text: string }) => {
    if (announcementSaving) return;
    setAnnouncementSaving(true);
    const res = await setRoomAnnouncement(options);
    setAnnouncementSaving(false);
    if (res.success) {
      showToast('公告已更新', 'success');
    } else {
      showToast(res.error || '公告设置失败', 'error');
    }
  }, [announcementSaving, setRoomAnnouncement, showToast]);

  const handleSaveChatHistory = useCallback(async (enabled: boolean) => {
    if (chatHistorySaving) return;
    setChatHistorySaving(true);
    const res = await setChatHistoryVisibleOnJoin(enabled);
    setChatHistorySaving(false);
    if (res.success) {
      showToast(enabled ? '已允许进房查看历史消息' : '已关闭进房查看历史消息', 'success');
    } else {
      showToast(res.error || '聊天设置失败', 'error');
    }
  }, [chatHistorySaving, setChatHistoryVisibleOnJoin, showToast]);

  const handleSaveChatShowAvatars = useCallback(async (enabled: boolean) => {
    if (chatAvatarsSaving) return;
    setChatAvatarsSaving(true);
    const res = await setChatShowAvatars(enabled);
    setChatAvatarsSaving(false);
    if (res.success) {
      showToast(enabled ? '已开启聊天室头像' : '已关闭聊天室头像', 'success');
    } else {
      showToast(res.error || '聊天头像设置失败', 'error');
    }
  }, [chatAvatarsSaving, setChatShowAvatars, showToast]);

  const handleSaveHideIpLocation = useCallback(async (hidden: boolean) => {
    if (hideIpLocationSaving) return;
    setHideIpLocationSaving(true);
    const res = await setRoomHideIpLocation(hidden);
    setHideIpLocationSaving(false);
    if (res.success) {
      showToast(hidden ? '已隐藏用户 IP 归属' : '已显示用户 IP 归属', 'success');
    } else {
      showToast(res.error || 'IP 归属设置失败', 'error');
    }
  }, [hideIpLocationSaving, setRoomHideIpLocation, showToast]);

  const handleSaveJoinNotice = useCallback(async (settings: {
    enabled: boolean;
    cooldownMinutes: number;
  }) => {
    if (joinNoticeSaving) return;
    setJoinNoticeSaving(true);
    const res = await setRoomJoinNotice({
      enabled: settings.enabled,
      cooldownSec: settings.cooldownMinutes * 60,
    });
    setJoinNoticeSaving(false);
    if (res.success) {
      showToast('进房提醒已更新', 'success');
    } else {
      showToast(res.error || '进房提醒设置失败', 'error');
    }
  }, [joinNoticeSaving, setRoomJoinNotice, showToast]);

  const handleSaveRoomAi = useCallback(async (settings: {
    enabled?: boolean;
    deskPetEnabled?: boolean;
    botName?: string;
    persona?: string;
  }) => {
    if (roomAiSavingRef.current) return;
    roomAiSavingRef.current = true;
    setRoomAiSaving(true);
    try {
      const res = await setRoomAiSettings(settings);
      if (res.success) {
        showToast('AI 与桌宠设置已更新', 'success');
      } else {
        showToast(res.error || 'AI 与桌宠设置失败', 'error');
      }
    } catch {
      showToast('AI 与桌宠设置失败，请重试', 'error');
    } finally {
      roomAiSavingRef.current = false;
      setRoomAiSaving(false);
    }
  }, [setRoomAiSettings, showToast]);

  const handleSaveAdminSelfManageMemberTier = useCallback(async (enabled: boolean) => {
    if (adminSelfManageMemberTierSaving) return;
    setAdminSelfManageMemberTierSaving(true);
    const res = await setRoomAdminSelfManageMemberTier(enabled);
    setAdminSelfManageMemberTierSaving(false);
    if (!res.success) showToast(res.error || '贵宾权限设置失败', 'error');
  }, [adminSelfManageMemberTierSaving, setRoomAdminSelfManageMemberTier, showToast]);

  const handleSaveMaxAdmins = useCallback(async (next: number) => {
    if (maxAdminsSaving) return;
    setMaxAdminsSaving(true);
    try {
      const res = await setRoomMaxAdmins(next);
      if (!res.success) showToast(res.error || '保存失败');
    } finally {
      setMaxAdminsSaving(false);
    }
  }, [maxAdminsSaving, setRoomMaxAdmins, showToast]);

  const handleSavePlaybackRate = useCallback(async (nextRate: number) => {
    if (playbackRateSaving) return;
    setPlaybackRateSaving(true);
    const res = await setRoomPlaybackRate(nextRate);
    setPlaybackRateSaving(false);
    if (!res.success) showToast(res.error || '倍速设置失败', 'error');
  }, [playbackRateSaving, setRoomPlaybackRate, showToast]);

  const handleSaveSongRequestSettings = useCallback(async (settings: SongRequestSettings) => {
    if (songRequestSaving) return;
    setSongRequestSaving(true);
    const res = await setSongRequestEnabled({
      enabled: settings.enabled,
      queueLikeSortEnabled: settings.queueLikeSortEnabled,
      memberJumpEnabled: settings.memberJumpEnabled,
      memberSeekEnabled: settings.memberSeekEnabled,
      memberPauseEnabled: settings.memberPauseEnabled,
      systemMediaPlayBound: settings.systemMediaPlayBound,
      systemMediaSkipBound: settings.systemMediaSkipBound,
      dislikeSkipMode: settings.dislikeSkipMode,
      dislikeSkipThreshold: settings.dislikeSkipThreshold,
      dislikeSkipPercent: settings.dislikeSkipPercent,
      clearSongsOnLeaveEnabled: settings.clearSongsOnLeaveEnabled,
      clearSongsOnLeaveDelaySec: settings.clearSongsOnLeaveDelayMinutes * 60,
      deferOfflineRequesterSongs: settings.deferOfflineRequesterSongs,
      minStaySec: settings.minStayMinutes * 60,
      maxPerUser: settings.maxPerUser,
      cooldownSec: settings.cooldownSec,
      queueMaxLength: settings.queueMaxLength,
    });
    setSongRequestSaving(false);
    if (res.success) {
      showToast('点歌规则已更新', 'success');
    } else {
      showToast(res.error || '点歌设置失败', 'error');
    }
  }, [songRequestSaving, setSongRequestEnabled, showToast]);

  const handleUnbanSong = useCallback(async (name: string) => {
    if (songRequestSaving) return;
    setSongRequestSaving(true);
    const res = await unbanRoomSong(name);
    setSongRequestSaving(false);
    if (res.success) {
      showToast('已解除禁播', 'success');
    } else {
      showToast(res.error || '解除禁播失败', 'error');
    }
  }, [songRequestSaving, unbanRoomSong, showToast]);

  const handleAddForbiddenWord = useCallback(async (word: string) => {
    if (forbiddenWordSaving) return false;
    setForbiddenWordSaving(true);
    const res = await addRoomForbiddenWord(word);
    setForbiddenWordSaving(false);
    if (res.success) {
      showToast('已添加违禁词', 'success');
      return true;
    }
    showToast(res.error || '添加违禁词失败', 'error');
    return false;
  }, [forbiddenWordSaving, addRoomForbiddenWord, showToast]);

  const handleRemoveForbiddenWord = useCallback(async (word: string) => {
    if (forbiddenWordSaving) return;
    setForbiddenWordSaving(true);
    const res = await removeRoomForbiddenWord(word);
    setForbiddenWordSaving(false);
    if (res.success) {
      showToast('已删除违禁词', 'success');
    } else {
      showToast(res.error || '删除违禁词失败', 'error');
    }
  }, [forbiddenWordSaving, removeRoomForbiddenWord, showToast]);

  const handleOpenMemberModalFromSettings = useCallback(() => {
    setSettingsOpen(false);
    setMemberOpen(true);
  }, []);

  const handleSaveMemberSettings = useCallback(async (settings: RoomMemberSettings) => {
    if (memberSaving) return;
    setMemberSaving(true);
    const res = await setRoomMemberSettings(settings);
    setMemberSaving(false);
    if (res.success) {
      showToast('贵宾设置已更新', 'success');
    } else {
      showToast(res.error || '贵宾设置失败', 'error');
    }
  }, [memberSaving, setRoomMemberSettings, showToast]);

  const handleSaveUserQuality = useCallback((quality: RoomAudioQuality) => {
    useUserQualityStore.getState().setQuality(quality);
    const liveRoom = useRoomStore.getState().room;
    // 必须用 getTrackKey：URL 缓存键是 queueId-source，不是 songKey(source-id)
    const keepTrackKey = liveRoom?.current ? getTrackKey(liveRoom.current) : null;
    invalidateUnloadedSongUrlCache(keepTrackKey);
    // 只预取后续曲目；重拉当前曲会用新音质覆盖标签，尽管音频仍是旧档
    if (liveRoom) prefetchUpcomingFromRoom(liveRoom, { includeCurrent: false });
    showToast('音质已更新，当前歌曲继续播放', 'success');
  }, [showToast]);

  const handleAssignMemberTier = useCallback(async (userId: string, tier: Omit<RoomMemberTier, 'userId' | 'assignedAt'>) => {
    if (memberSaving) return;
    setMemberSaving(true);
    const res = await setRoomMemberTier(userId, tier);
    setMemberSaving(false);
    if (res.success) {
      showToast('已赋予贵宾身份', 'success');
    } else {
      showToast(res.error || '赋予失败', 'error');
    }
  }, [memberSaving, setRoomMemberTier, showToast]);

  const handleRemoveMemberTier = useCallback(async (userId: string) => {
    if (memberSaving) return;
    setMemberSaving(true);
    const res = await removeRoomMemberTier(userId);
    setMemberSaving(false);
    if (res.success) {
      showToast('已移除贵宾身份', 'success');
    } else {
      showToast(res.error || '移除失败', 'error');
    }
  }, [memberSaving, removeRoomMemberTier, showToast]);

  const handleCloseAnnouncementPopup = useCallback(() => {
    if (room?.id && room.announcementEnabled && room.announcementText?.trim()) {
      markAnnouncementSeen(room.id, room.announcementEnabled, room.announcementText);
    }
    setAnnouncementPopupOpen(false);
  }, [room]);

  const handleAddCurrentPage = useCallback(() => {
    void handleAddMany(listPageSongs);
  }, [handleAddMany, listPageSongs]);

  const listeningCardShare = useMemo(() => {
    if (!room?.id) return { url: '', text: '' };
    const sharePassword = room.hasPassword
      ? (getStoredRoomPassword(room.id, accountId) || lockPassword.trim() || undefined)
      : undefined;
    return buildRoomSharePayload({
      inviterNickname: nickname,
      roomId: room.id,
      roomName: room.name,
      password: sharePassword,
      currentSong: room.current
        ? { name: room.current.name, artist: room.current.artist }
        : null,
      isPlaying: room.isPlaying,
    });
  }, [room?.id, room?.name, room?.hasPassword, room?.current, room?.isPlaying, accountId, lockPassword, nickname]);

  const handleOpenRoomShare = () => {
    if (!room?.id) return;
    let sharePassword: string | undefined;
    if (room.hasPassword) {
      sharePassword = getStoredRoomPassword(room.id, accountId) || lockPassword.trim() || undefined;
      if (!sharePassword) {
        showToast('无法获取房间密码，请在房间设置中重新设置密码后再分享', 'error');
        return;
      }
    }
    const payload = buildRoomSharePayload({
      inviterNickname: nickname,
      roomId: room.id,
      roomName: room.name,
      password: sharePassword,
      currentSong: room.current
        ? { name: room.current.name, artist: room.current.artist }
        : null,
      isPlaying: room.isPlaying,
    });
    setSharePayload(payload);
  };

  const displayVisualMode: RoomVisualMode = pureMode ? 'off' : (canUseImmersive ? visualMode : 'cover-bg');
  const ambientGlassClass = roomAmbientGlassClass(displayVisualMode);
  const ambientBackgroundRetained = roomVisualModeUsesTransparentChrome(displayVisualMode);

  const handlePureModeToggle = useCallback(() => {
    const next = !pureMode;
    setPureModeEnabled(next);
    if (next) {
      void exitDocumentFullscreen();
      setImmersiveModeEnabled(false);
      setVisualFxOpen(false);
      setPurePlayerHidden(false);
      if (searchMode !== 'song') {
        setSearchMode('song');
        setActiveSearchMode('song');
        setOverlaySearchMode('song');
      }
      applyPureModeDisguise();
      showToast('已开启纯净模式', 'success');
    } else {
      clearPureModeDisguise(roomPageTitle);
      showToast('已退出纯净模式', 'success');
    }
  }, [pureMode, setPureModeEnabled, setImmersiveModeEnabled, searchMode, roomPageTitle, showToast]);

  const applyVisualMode = useCallback(
    (mode: RoomVisualMode, options?: { notifyProxyChange?: boolean; reloadAudio?: boolean }) => {
      if (!canUseImmersive && mode !== 'cover-bg') return;
      const prevNeedsProxy = shouldProxySongPlaybackUrl(visualMode);
      const nextNeedsProxy = shouldProxySongPlaybackUrl(mode);
      setVisualMode(mode);
      writeRoomVisualMode(mode);
      const shouldReloadAudio = options?.reloadAudio !== false;
      // 汽水始终本地解密为 blob:，沉浸开关不改变代理需求，避免无谓重解密占内存
      const currentIsQishui = (room?.current?.source || '') === 'qishui';
      const currentIsKugou = (room?.current?.source || '') === 'kugou';
      const willReloadAudio = Boolean(
        shouldReloadAudio && prevNeedsProxy !== nextNeedsProxy && room?.current && !currentIsQishui && !currentIsKugou,
      );
      const rebuilt = setSharedAudioRouting(nextNeedsProxy, { preserveCurrentOutput: !willReloadAudio });
      if (willReloadAudio) {
        if (!rebuilt) resetSharedAudioElement();
        useAudioStore.getState().requestTrackReload();
        if (options?.notifyProxyChange !== false) {
          showToast('背景已切换，当前歌曲正在重新加载', 'success');
        }
      }
    },
    [canUseImmersive, room?.current, showToast, visualMode],
  );

  const refreshPlaybackUrlCacheForQuality = useCallback(() => {
    const liveRoom = useRoomStore.getState().room;
    const keepTrackKey = liveRoom?.current ? getTrackKey(liveRoom.current) : null;
    invalidateUnloadedSongUrlCache(keepTrackKey);
    if (liveRoom) prefetchUpcomingFromRoom(liveRoom, { includeCurrent: false });
  }, []);

  const runImmersiveExit = useCallback(async (kind: 'keep-bg' | 'cover-bg') => {
    if (immersiveTransitionRef.current) return;
    immersiveTransitionRef.current = true;
    setImmersiveExitPromptOpen(false);
    void exitDocumentFullscreen();

    const liveRoom = useRoomStore.getState().room;
    const currentSong = liveRoom?.current ?? null;
    const initialSteps = createExitSteps(kind === 'cover-bg');
    const startedAt = Date.now();

    setImmersiveTransition({
      direction: 'exit',
      phase: 'loading',
      steps: initialSteps,
    });

    let recoveryPending = false;
    try {
      try {
        await runImmersiveExitPrep({
          kind,
          song: currentSong,
          visualMode,
          steps: initialSteps,
          applyVisualMode,
          onStepsChange: (steps) => {
            setImmersiveTransition((prev) => (prev ? { ...prev, steps } : prev));
          },
        });
      } catch (error) {
        // 退出界面不能被音频重载或媒体元数据超时阻塞，音频可在后台继续恢复。
        recoveryPending = true;
        console.warn('Immersive exit preparation is still recovering:', error);
      }

      await ensureMinimumLoadingDuration(startedAt);

      setImmersiveTransition((prev) => (prev ? { ...prev, phase: 'reveal' } : prev));
      setImmersiveShellMotion('exiting');
      ensureGalaxyAudioOutputLazy();

      await new Promise((resolve) => window.setTimeout(resolve, IMMERSIVE_REVEAL_OUT_MS));

    } catch (error) {
      recoveryPending = true;
      console.error('Unexpected immersive exit error:', error);
    } finally {
      // 无论背景或音频恢复是否及时完成，都必须先退出沉浸界面，避免用户被困住。
      setImmersiveModeEnabled(false);
      setVisualFxOpen(false);
      setImmersivePanelFocus(null);
      ensureGalaxyAudioOutputLazy();
      refreshPlaybackUrlCacheForQuality();
      immersiveTransitionRef.current = false;
      setImmersiveTransition(null);
      setImmersiveShellMotion(null);

      showToast(
        recoveryPending
          ? '已退出沉浸模式，音频正在后台恢复'
          : kind === 'cover-bg'
            ? '已退出沉浸模式，并切回封面背景'
            : '已退出沉浸模式，保留当前动态背景',
        'success',
      );
    }
  }, [applyVisualMode, refreshPlaybackUrlCacheForQuality, setImmersiveModeEnabled, showToast, visualMode]);

  const handleImmersiveExitKeepBackground = useCallback(() => {
    void runImmersiveExit('keep-bg');
  }, [runImmersiveExit]);

  const handleImmersiveExitToCover = useCallback(() => {
    void runImmersiveExit('cover-bg');
  }, [runImmersiveExit]);

  const handleImmersiveToggle = useCallback(() => {
    if (immersiveMode) {
      setImmersiveExitPromptOpen(true);
      return;
    }
    if (immersiveTransitionRef.current) return;

    const liveRoom = useRoomStore.getState().room;
    const currentSong = liveRoom?.current ?? null;
    const prevVisualMode = visualMode;
    const targetMode: RoomVisualMode = visualMode === 'cover-bg' ? 'emily' : visualMode;
    const needsModeSwitch = visualMode === 'cover-bg';
    const currentAudio = getSharedAudio();
    const currentAudioSrc = currentAudio.currentSrc || currentAudio.src || '';
    const alreadyProxiedOrSameOrigin = Boolean(
      currentAudioSrc && isWebAudioSafeMediaUrl(currentAudioSrc),
    );
    const needsProxyReload =
      Boolean(currentSong)
      && (currentSong?.source || '') !== 'qishui'
      && !alreadyProxiedOrSameOrigin
      && shouldProxySongPlaybackUrl(targetMode)
      && !shouldProxySongPlaybackUrl(visualMode);
    const needsCover = Boolean(currentSong);
    const initialSteps = createEnterSteps(needsCover, needsProxyReload);
    const startedAt = Date.now();

    immersiveTransitionRef.current = true;
    setImmersiveTransition({
      direction: 'enter',
      phase: 'loading',
      steps: initialSteps,
    });

    // 沉浸仅临时封顶「极高」，不改写用户音质设置；设置更低时沿用设置
    setImmersiveQualityCapActive(true);
    refreshPlaybackUrlCacheForQuality();

    void (async () => {
      try {
        await runImmersiveEnterPrep({
          song: currentSong,
          needsProxyReload,
          needsCover,
          needsModeSwitch,
          mode: targetMode,
          steps: initialSteps,
          applyVisualMode: (mode, opts) => applyVisualMode(mode, { ...opts, reloadAudio: false }),
          onStepsChange: (steps) => {
            setImmersiveTransition((prev) => (prev ? { ...prev, steps } : prev));
          },
        });

        await ensureMinimumLoadingDuration(startedAt);

        setImmersiveTransition((prev) => (prev ? { ...prev, phase: 'reveal' } : prev));
        setImmersiveShellMotion('entering');
        setImmersiveShellReady(true);
        setImmersiveModeEnabled(true);
        setVisualFxOpen(false);
        ensureGalaxyAudioOutputLazy();

        await new Promise((resolve) => window.setTimeout(resolve, IMMERSIVE_REVEAL_IN_MS));
        showToast('已进入沉浸模式', 'success');
      } catch (error) {
        console.error('Failed to enter immersive mode:', error);
        if (needsModeSwitch) {
          applyVisualMode(prevVisualMode, { notifyProxyChange: false, reloadAudio: false });
        }
        setImmersiveQualityCapActive(false);
        refreshPlaybackUrlCacheForQuality();
        showToast('沉浸模式加载失败，请重试', 'error');
      } finally {
        immersiveTransitionRef.current = false;
        setImmersiveTransition(null);
        setImmersiveShellMotion(null);
      }
    })();
  }, [
    applyVisualMode,
    immersiveMode,
    refreshPlaybackUrlCacheForQuality,
    setImmersiveModeEnabled,
    setImmersiveQualityCapActive,
    showToast,
    visualMode,
  ]);

  useEffect(() => {
    if (!showImmersiveEntry && immersiveMode) {
      void exitDocumentFullscreen();
      setImmersiveModeEnabled(false);
    }
  }, [showImmersiveEntry, immersiveMode, setImmersiveModeEnabled]);

  useEffect(() => {
    if (pureMode && immersiveMode) {
      void exitDocumentFullscreen();
      setImmersiveModeEnabled(false);
    }
  }, [pureMode, immersiveMode, setImmersiveModeEnabled]);

  // 手机端不提供纯净模式入口；若本地残留开启状态则自动关掉
  useEffect(() => {
    if (!isMobileDevice() || !pureMode) return;
    setPureModeEnabled(false);
    clearPureModeDisguise(roomPageTitle);
  }, [pureMode, setPureModeEnabled, roomPageTitle]);

  useEffect(() => {
    if (pureMode) {
      applyPureModeDisguise();
    }
    return () => {
      if (pureMode) clearPureModeDisguise(roomPageTitle);
    };
  }, [pureMode, roomPageTitle]);

  useEffect(() => {
    if (!leaveRoomConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLeaveRoomConfirmOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leaveRoomConfirmOpen]);

  useEffect(() => {
    if (!pureMode) {
      setPurePlayerHidden(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || leaveRoomConfirmOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      setPurePlayerHidden((hidden) => !hidden);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pureMode, leaveRoomConfirmOpen]);

  const handleVisualModeChange = (mode: RoomVisualMode) => {
    applyVisualMode(mode, { notifyProxyChange: true });
  };

  useEffect(() => {
    if (!canUseImmersive) setVisualFxOpen(false);
  }, [canUseImmersive]);

  const patchVisualFx = (patch: Partial<RoomVisualFxSettings>) => {
    if (!canUseImmersive) return;
    const next = patchRoomVisualFx(patch);
    setVisualFx(next);
  };

  const resetVisualFx = () => {
    const next = commitRoomVisualFx({ ...DEFAULT_ROOM_VISUAL_FX });
    setVisualFx(next);
  };


  const handlePasswordJoin = useCallback(() => {
    const pwd = passwordDraft.trim();
    if (!pwd) {
      setJoinError('请输入房间密码');
      return;
    }
    setJoinError('');
    setJoinPasswordOverride(pwd);
  }, [passwordDraft]);

  const radioProgramTotalPages = Math.max(1, Math.ceil(radioProgramTotal / radioProgramPageSize));
  const radioProgramPagination = useMemo(() => (
    isRadioResults
      ? {
          page: radioProgramPage,
          pageSize: radioProgramPageSize,
          totalPages: radioProgramTotalPages,
          total: radioProgramTotal > 0 ? radioProgramTotal : results.length,
          loading: radioProgramLoading,
          onPageChange: handleRadioProgramPageChange,
          onPageSizeChange: handleRadioProgramPageSizeChange,
        }
      : undefined
  ), [
    isRadioResults,
    radioProgramPage,
    radioProgramPageSize,
    radioProgramTotalPages,
    radioProgramTotal,
    radioProgramLoading,
    results.length,
    handleRadioProgramPageChange,
    handleRadioProgramPageSizeChange,
  ]);


  if (needsPasswordPrompt && (!room || room.id.toUpperCase() !== roomId?.toUpperCase())) {

    return (

      <div className="min-h-full flex items-center justify-center px-6">

        <div className="w-full max-w-sm rounded-2xl border border-netease-border/60 bg-netease-card/80 p-6 shadow-xl">
          <h2 className="text-lg font-medium text-white mb-1">需要房间密码</h2>
          <p className="text-sm text-netease-muted mb-4">输入密码后即可进入房间</p>
          <label className="block text-xs text-white/50 mb-1.5">房间密码</label>
          <input
            type="text"
            inputMode="text"
            name="om-room-gate-entry"
            value={passwordDraft}
            onChange={(e) => {
              setPasswordDraft(e.target.value);
              if (joinError) setJoinError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handlePasswordJoin();
            }}
            maxLength={32}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            data-bwignore="true"
            data-form-type="other"
            placeholder="输入房间密码"
            className="om-secret-input w-full bg-netease-dark border border-netease-border rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-netease-muted/50 focus:outline-none focus:border-netease-red/50 mb-3"
          />
          {joinError && <p className="text-xs text-netease-red mb-3">{joinError}</p>}
          <button
            type="button"
            onClick={handlePasswordJoin}
            className="w-full bg-netease-red hover:bg-netease-red/85 text-white font-medium py-3 rounded-xl transition-colors"
          >
            进入房间
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full mt-2 text-sm text-white/50 hover:text-white/80 py-2 transition-colors"
          >
            返回大厅
          </button>
        </div>

      </div>

    );

  }


  if (joinError) {

    return (

      <div className="min-h-full flex items-center justify-center">

        <p className="text-netease-red">{joinError}，正在返回...</p>

      </div>

    );

  }

  if (exitReason) {

    return (

      <div className="min-h-full flex items-center justify-center px-6 text-center">

        <p className="text-netease-red">{exitReason}，正在返回...</p>

      </div>

    );

  }

  if (!room || !shellReady || room.id.toUpperCase() !== roomId?.toUpperCase()) {

    return (

      <MusicLoading label="正在连接房间" />

    );

  }



  const queueCount = (room.current ? 1 : 0) + queueLength;
  const canClearQueue = isOwner && queueLength > 0;
  const showDesktopSearchOverlay = Boolean(searchedKeyword || searching || playlistSearchLoading || albumSearchLoading);
  const isCuratedDetailView = isPlaylistResults || isAlbumResults || isRadioResults;
  const canBackFromDetail = isRadioResults
    || searchDetailOrigin === 'recommend-playlist'
    || searchDetailOrigin === 'favorite-albums'
    || (isAlbumResults && Boolean(albumSearchBackup))
    || (isPlaylistResults && Boolean(playlistSearchBackup));
  const searchOverlayTitle = isRadioResults
    ? '电台详情'
    : isAlbumResults
      ? '专辑详情'
      : isPlaylistResults
        ? '歌单详情'
        : '搜索结果';
  const searchBackLabel = isRadioResults
    ? '返回电台'
    : searchDetailOrigin === 'recommend-playlist'
      ? '返回热榜'
      : searchDetailOrigin === 'favorite-albums'
        ? '返回收藏'
        : isAlbumResults
          ? '返回专辑'
          : '返回歌单';
  const showPlaylistSearch = activeSearchMode === 'playlist' && Boolean(searchedKeyword || playlistSearchLoading);
  const hasPlaylistSearchResults = showPlaylistSearch && playlistSearchResults.length > 0;
  const showPlaylistEmpty = showPlaylistSearch && !playlistSearchLoading && playlistSearchResults.length === 0;
  const showPlaylistSkeleton = showPlaylistSearch && playlistSearchLoading && playlistSearchResults.length === 0;
  const playlistSearchTotalPages = Math.max(1, Math.ceil(playlistSearchTotal / playlistSearchPageSize));

  const showAlbumSearch = activeSearchMode === 'album' && Boolean(searchedKeyword || albumSearchLoading);
  const hasAlbumSearchResults = showAlbumSearch && albumSearchResults.length > 0;
  const showAlbumEmpty = showAlbumSearch && !albumSearchLoading && albumSearchResults.length === 0;
  const showAlbumSkeleton = showAlbumSearch && albumSearchLoading && albumSearchResults.length === 0;
  const albumSearchTotalPages = Math.max(1, Math.ceil(albumSearchTotal / albumSearchPageSize));

  const externalSearchButtonLoading = showDesktopSearchOverlay
    ? false
    : searchMode === 'song'
      ? searching
      : searchMode === 'playlist'
        ? playlistSearchLoading && playlistSearchResults.length === 0
        : albumSearchLoading && albumSearchResults.length === 0;

  const overlaySearchButtonLoading = overlaySearchMode === 'song'
    ? searching
    : overlaySearchMode === 'playlist'
      ? playlistSearchLoading && playlistSearchResults.length === 0
      : albumSearchLoading && albumSearchResults.length === 0;

  const renderResultsSummary = () => {
    if (activeSearchMode === 'playlist' && playlistSearchLoading) {
      return `正在搜索歌单「${searchedKeyword}」...`;
    }
    if (activeSearchMode === 'album' && albumSearchLoading) {
      return `正在搜索专辑「${searchedKeyword}」...`;
    }
    if (searching) {
      if (isRadioResults || isAlbumResults) return searchedKeyword;
      return isPlaylistResults ? searchedKeyword : `正在搜索「${searchedKeyword}」...`;
    }
    if (hasPlaylistSearchResults) return `找到 ${playlistSearchTotal || playlistSearchResults.length} 个相关歌单`;
    if (hasAlbumSearchResults) return `找到 ${albumSearchTotal || albumSearchResults.length} 张相关专辑`;
    if (results.length === 0) {
      if (showPlaylistSearch) return '没有找到相关歌单';
      if (showAlbumSearch) return '没有找到相关专辑';
      if (isRadioResults) return '本页暂无可显示的节目';
      if (isAlbumResults) return '专辑为空或暂不可解析';
      return isPlaylistResults ? '歌单为空或链接无效' : `「${searchedKeyword}」无相关结果`;
    }
    if (isRadioResults) {
      const name = searchedKeyword.replace(/^电台：/, '');
      const count = radioProgramTotal > 0 ? radioProgramTotal : results.length;
      return `「${name}」共 ${count} 首，请翻页自选点歌`;
    }
    if (isAlbumResults) {
      const name = activeAlbumDetail?.name || searchedKeyword.replace(/^专辑：/, '');
      return `「${name}」共 ${results.length} 首，请自选点歌`;
    }
    if (isPlaylistResults) {
      const name = searchedKeyword.replace(/^歌单：/, '');
      return `「${name}」共 ${results.length} 首，请自选点歌`;
    }
    return `找到 ${results.length} 首相关歌曲`;
  };

  const showSongListResults = Boolean(
    !searching && searchedKeyword && !showPlaylistSearch && !showAlbumSearch && results.length > 0,
  );

  const renderBulkAddPageButton = (className = '') => {
    if (!showBulkAddSong) return null;
    return (
      <button
        type="button"
        onClick={handleAddCurrentPage}
        disabled={addingPage || listPageSongs.length === 0}
        className={`flex flex-shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-netease-red transition-colors hover:bg-netease-red/10 disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
      >
        {addingPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ListPlus className="h-3.5 w-3.5" />}
        一键点歌本页
      </button>
    );
  };

  const renderQueueSection = (fillHeight = false) => (
    <div
      data-guide="room-queue"
      className={`surface-panel room-main-panel room-main-panel--queue rounded-2xl overflow-hidden flex flex-col ${
        fillHeight ? 'h-full flex-1 min-h-0' : 'flex-shrink-0'
      }`}
    >
      <div className="room-panel-divider relative flex items-center justify-between px-4 py-2.5 sm:py-3 border-b flex-shrink-0">
        <div className="mr-3 flex min-w-0 flex-1 items-center gap-2">
          <h2 className="shrink-0 text-sm font-semibold tracking-tight text-white/95">播放队列</h2>
          <QueueTip content={queueSearchOpen ? '收起搜索' : '搜索队列'}>
            <button
              type="button"
              onClick={handleToggleQueueSearch}
              className={`om-press om-ico-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                queueSearchOpen
                  ? 'bg-netease-red/18 text-netease-red'
                  : 'text-netease-muted hover:bg-white/[0.09] hover:text-white'
              }`}
              aria-label={queueSearchOpen ? '收起队列搜索' : '搜索播放队列'}
              aria-expanded={queueSearchOpen}
            >
              <Search className="om-ico om-ico--search h-3.5 w-3.5" />
            </button>
          </QueueTip>
          <div className="flex min-h-6 min-w-0 flex-1 items-center">
            <UpcomingSongNotice />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canClearQueue && (
            <button
              type="button"
              onClick={() => setClearQueueConfirmOpen(true)}
              className="om-press-sm rounded-full px-2 py-1 text-xs text-netease-muted hover:bg-netease-red/12 hover:text-netease-red"
            >
              清空列表
            </button>
          )}
          {canControlPlayback && (
            <QueueTip content={queueLength < 2 ? '至少需 2 首待播' : '打乱队列'}>
              <button
                type="button"
                onClick={() => void handleShuffleQueue()}
                disabled={shufflingQueue || queueLength < 2}
                className="om-press om-ico-btn inline-flex h-7 w-7 items-center justify-center rounded-full text-netease-muted hover:bg-white/[0.09] hover:text-white disabled:opacity-40"
                aria-label="随机打乱播放队列"
              >
                {shufflingQueue ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span key={shuffleFlipSeq} className={shuffleFlipSeq > 0 ? 'om-shuffle-flip' : 'inline-flex items-center justify-center'}>
                    <Shuffle className="om-ico om-ico--shuffle h-3.5 w-3.5" />
                  </span>
                )}
              </button>
            </QueueTip>
          )}
          <QueueTip content="随机点收藏">
            <button
              type="button"
              onClick={() => void handleAddRandomFavorite()}
              disabled={addingRandomFavorite}
              className="om-press om-ico-btn inline-flex h-7 w-7 items-center justify-center rounded-full text-netease-muted hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
              aria-label="从收藏随机点歌"
            >
              {addingRandomFavorite ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span key={diceRollSeq} className={diceRollSeq > 0 ? 'om-dice-roll' : 'inline-flex items-center justify-center'}>
                  <Dices className="om-ico om-ico--dice h-3.5 w-3.5" />
                </span>
              )}
            </button>
          </QueueTip>
          <span className="ml-0.5 inline-flex items-baseline gap-0.5 rounded-full bg-white/[0.055] px-2 py-0.5 text-[11px] tabular-nums text-white/60">
            {queueCount > 0 ? (
              <>
                <span>共</span>
                <RollingNumber value={queueCount} />
                <span>首</span>
              </>
            ) : '暂无歌曲'}
          </span>
        </div>
        <QueueSystemToast />
      </div>
      <div className={`p-2 ${fillHeight ? 'flex-1 min-h-0 overflow-hidden flex flex-col' : ''}`}>
        <QueuePanel
          fillHeight={fillHeight}
          searchOpen={queueSearchOpen}
          onCloseSearch={handleCloseQueueSearch}
          onArtistClick={handleArtistClick}
          onShareSong={handleShareSongToChat}
        />
      </div>
    </div>
  );

  const hasSearchQuery = Boolean(query.trim());
  const searchBar = (
    <div className="om-command-bar group mb-2.5 flex items-center gap-1.5 rounded-2xl p-1.5 lg:mb-1.5">
      {!pureMode && (
        <div
          className="om-segmented flex-shrink-0"
          style={{
            ['--seg-count' as string]: 3,
            ['--seg-index' as string]: searchMode === 'album' ? 2 : searchMode === 'playlist' ? 1 : 0,
          }}
        >
          <span aria-hidden="true" className="om-segmented-lens" />
          {([
            ['song', '歌曲'],
            ['playlist', '歌单'],
            ['album', '专辑'],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => handleSearchModeChange(mode)}
              className={`om-segmented-btn rounded-[10px] px-2 py-1.5 text-xs font-medium sm:px-2.5 sm:py-1.5 sm:text-[13px] ${
                searchMode === mode
                  ? 'text-white'
                  : 'text-white/55 hover:text-white/90'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="relative flex-1 min-w-0">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-white/40 transition-colors duration-150 group-focus-within:text-white/80 sm:left-3" />
        <SearchInputWithSuggestions
          value={query}
          onChange={setQuery}
          onSearch={handleSearch}
          searchHistory={searchMode === 'playlist' ? playlistSearchHistory : searchMode === 'album' ? albumSearchHistory : songSearchHistory}
          placeholder={searchMode === 'playlist' ? '搜索歌单...' : searchMode === 'album' ? '搜索专辑、歌手，或粘贴专辑链接…' : '搜索歌曲、歌手，或粘贴分享链接…'}
          searching={searching}
          suggestionsEnabled={searchMode === 'song' && !showDesktopSearchOverlay}
          clearable
          className="w-full bg-transparent py-2 pl-8 pr-2 text-sm text-white placeholder:text-white/35 focus:outline-none sm:py-2.5 sm:pl-9 sm:text-[15px]"
        />
      </div>
      <button
        type="button"
        onClick={() => {
          markGuideFeatureUsed('room-search');
          handleSearch();
        }}
        disabled={!hasSearchQuery || (searchMode === 'song' && searching)}
        className={`om-press flex flex-shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:cursor-not-allowed sm:px-4 sm:text-sm ${
          hasSearchQuery
            ? 'bg-netease-red text-white shadow-[0_6px_16px_rgb(var(--om-accent-rgb)/0.34)] hover:brightness-110 disabled:opacity-55'
            : 'bg-white/[0.06] text-white/35'
        }`}
      >
        {externalSearchButtonLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-3.5 w-3.5 sm:hidden" />}
        <span className="hidden sm:inline">搜索</span>
      </button>
    </div>
  );

  const playlistSearchResetKey = `${searchedKeyword}:${playlistSearchPage}:${playlistSearchPageSize}:${playlistChannelFilter}`;
  const albumSearchResetKey = `${searchedKeyword}:${albumSearchPage}:${albumSearchPageSize}:${albumChannelFilter}`;

  const renderPlaylistSearchList = (fillHeight = false, immersiveGlass = false) => (
    <PlaylistSearchList
      playlists={playlistSearchResults}
      loading={playlistSearchLoading}
      searching={searching}
      page={playlistSearchPage}
      pageSize={playlistSearchPageSize}
      total={playlistSearchTotal}
      totalPages={playlistSearchTotalPages}
      resetKey={playlistSearchResetKey}
      fillHeight={fillHeight}
      immersiveGlass={immersiveGlass}
      onSelect={handleSelectPlaylistFromSearch}
      onPageChange={handlePlaylistPageChange}
      onPageSizeChange={handlePlaylistPageSizeChange}
    />
  );

  const renderAlbumSearchList = (fillHeight = false, immersiveGlass = false) => (
    <AlbumSearchList
      albums={albumSearchResults}
      favoriteAlbumIds={favoriteAlbumIds}
      loading={albumSearchLoading}
      searching={searching}
      page={albumSearchPage}
      pageSize={albumSearchPageSize}
      total={albumSearchTotal}
      totalPages={albumSearchTotalPages}
      resetKey={albumSearchResetKey}
      fillHeight={fillHeight}
      immersiveGlass={immersiveGlass}
      onSelect={handleSelectAlbumFromSearch}
      onToggleFavorite={handleToggleFavoriteAlbumItem}
      onPageChange={handleAlbumPageChange}
      onPageSizeChange={handleAlbumPageSizeChange}
    />
  );

  const renderAlbumDetailBanner = (immersiveGlass = false) => {
    if (!isAlbumResults || !activeAlbumDetail || searching) return null;
    const isFav = favoriteAlbumIds.has(albumKey(activeAlbumDetail));
    const coverSrc = activeAlbumDetail.coverImgUrl || activeAlbumDetail.pic || '';
    const resizedCover = coverSrc ? resizeCoverUrl(coverSrc, 'thumb') : '';
    const meta = [
      activeAlbumDetail.artist,
      activeAlbumDetail.publishTime?.slice(0, 10),
      results.length > 0 ? `${results.length} 首` : '',
    ].filter(Boolean).join(' · ');

    return (
      <div
        className={`mb-2.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 flex-shrink-0 ${
          immersiveGlass
            ? 'border border-white/10 bg-white/[0.04]'
            : 'border border-white/[0.08] bg-white/[0.03]'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="h-11 w-11 flex-shrink-0 overflow-hidden rounded-lg bg-white/[0.06] flex items-center justify-center">
            {resizedCover ? (
              <img src={resizedCover} alt="" width={44} height={44} className="h-full w-full object-cover" />
            ) : (
              <Disc3 className="h-5 w-5 text-white/35" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p className="truncate text-sm font-medium text-white">{activeAlbumDetail.name}</p>
              <SourceBadge source={activeAlbumDetail.source} variant="muted" />
            </div>
            {meta && <p className="mt-0.5 truncate text-xs text-netease-muted">{meta}</p>}
          </div>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <Tooltip content={isFav ? '从我的收藏移除该专辑' : '收藏整张专辑，方便随时查看点歌'}>
            <button
              type="button"
              onClick={() => handleToggleFavoriteAlbumItem(activeAlbumDetail)}
              aria-pressed={isFav}
              className={`om-press-sm flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                isFav
                  ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                  : 'bg-white/[0.07] text-white/80 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
              <span>{isFav ? '已收藏专辑' : '收藏专辑'}</span>
            </button>
          </Tooltip>
          {results.length > 0 && (
            <Tooltip content="将本专辑全部歌曲批量加入「我的收藏」">
              <button
                type="button"
                onClick={() => void handleFavoriteAllAlbumTracks()}
                disabled={savingAlbumTracks}
                className="om-press-sm flex items-center gap-1 rounded-lg bg-white/[0.07] px-2.5 py-1.5 text-xs font-medium text-white/80 transition-colors hover:bg-white/[0.12] hover:text-white disabled:opacity-50"
              >
                {savingAlbumTracks ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                <span>收藏全部歌曲</span>
              </button>
            </Tooltip>
          )}
        </div>
      </div>
    );
  };

  const overlaySearchBar = (
    <div className="om-command-bar group flex flex-shrink-0 items-center gap-1.5 rounded-2xl p-1.5">
      {!pureMode && (
        <div
          className="om-segmented flex-shrink-0"
          style={{
            ['--seg-count' as string]: 3,
            ['--seg-index' as string]: overlaySearchMode === 'album' ? 2 : overlaySearchMode === 'playlist' ? 1 : 0,
          }}
        >
          <span aria-hidden="true" className="om-segmented-lens" />
          {([
            ['song', '歌曲'],
            ['playlist', '歌单'],
            ['album', '专辑'],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => handleOverlaySearchModeChange(mode)}
              className={`om-segmented-btn rounded-[10px] px-2 py-1.5 text-xs font-medium sm:px-2.5 ${
                overlaySearchMode === mode
                  ? 'text-white'
                  : 'text-white/55 hover:text-white/90'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-white/40 transition-colors group-focus-within:text-white/80" />
        <SearchInputWithSuggestions
          value={overlayQuery}
          onChange={setOverlayQuery}
          onSearch={handleOverlaySearch}
          searchHistory={overlaySearchMode === 'playlist' ? playlistSearchHistory : overlaySearchMode === 'album' ? albumSearchHistory : songSearchHistory}
          placeholder={overlaySearchMode === 'playlist' ? '搜索歌单...' : overlaySearchMode === 'album' ? '搜索专辑、歌手，或粘贴专辑链接…' : '搜索歌曲、歌手，或粘贴分享链接…'}
          searching={overlaySearchMode === 'song' && searching}
          suggestionsEnabled={overlaySearchMode === 'song'}
          clearable
          className="w-full bg-transparent py-2 pl-9 pr-3 text-sm text-white placeholder:text-white/35 focus:outline-none"
        />
      </div>
      <button
        type="button"
        onClick={() => handleOverlaySearch()}
        disabled={!overlayQuery.trim() || (overlaySearchMode === 'song' && searching)}
        className={`om-press flex flex-shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:cursor-not-allowed sm:text-sm ${
          overlayQuery.trim()
            ? 'bg-netease-red text-white shadow-[0_6px_16px_rgb(var(--om-accent-rgb)/0.34)] hover:brightness-110 disabled:opacity-55'
            : 'bg-white/[0.06] text-white/35'
        }`}
      >
        {overlaySearchButtonLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-3.5 w-3.5 sm:hidden" />}
        <span>搜索</span>
      </button>
    </div>
  );

  const immersiveSearchBar = (
    <div className="w-full">
      <div id="search-box" className="mineradio-glass-search-box">
        <Search className="mr-2.5 h-4 w-4 flex-shrink-0 text-white/30" />
        <SearchInputWithSuggestions
          value={query}
          onChange={setQuery}
          onSearch={handleSearch}
          searchHistory={searchMode === 'playlist' ? playlistSearchHistory : searchMode === 'album' ? albumSearchHistory : songSearchHistory}
          placeholder={searchMode === 'playlist' ? '搜索歌单...' : searchMode === 'album' ? '搜索专辑、歌手，或粘贴专辑链接…' : '搜索歌曲、歌手，或粘贴分享链接…'}
          searching={searchMode === 'song' && searching}
          suggestionsEnabled={searchMode === 'song' && !showDesktopSearchOverlay}
          className="min-w-0 flex-1 border-none bg-transparent text-[13.5px] tracking-wide text-white outline-none placeholder:text-white/22"
        />
        <button
          type="button"
          onClick={() => {
            markGuideFeatureUsed('room-search');
            handleSearch();
          }}
          disabled={!query.trim() || (searchMode === 'song' && searching)}
          className="ml-3 flex-shrink-0 rounded-full px-3 py-1 text-[11px] font-medium text-[#eafffb] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {externalSearchButtonLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : '搜索'}
        </button>
      </div>
      <div className="mt-2 flex justify-center">
        <div id="search-mode-tabs" className="mineradio-search-mode-tabs">
        {([
          ['song', '歌曲'],
          ['playlist', '歌单'],
          ['album', '专辑'],
        ] as const).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => handleSearchModeChange(mode)}
            className={searchMode === mode ? 'active' : undefined}
          >
            {label}
          </button>
        ))}
        </div>
      </div>
    </div>
  );

  const immersiveSearchExtras = (
    <div className="scrollbar-hide flex items-center justify-start gap-1.5 overflow-x-auto sm:justify-center">
      <button
        type="button"
        onClick={() => {
          markGuideFeatureUsed('room-search');
          setSongHistoryOpen(true);
        }}
        className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/55 ${immersiveGlassChip}`}
      >
        播放历史
      </button>
      <button
        type="button"
        onMouseEnter={warmRecommendPlaylistsModal}
        onFocus={warmRecommendPlaylistsModal}
        onClick={() => {
          markGuideFeatureUsed('room-search');
          setRecommendDrawerOpen(true);
        }}
        className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/55 ${immersiveGlassChip}`}
      >
        热榜歌单
      </button>
{neteaseEnabled && (
      <button
        type="button"
        onMouseEnter={warmDjRadioModal}
        onFocus={warmDjRadioModal}
        onClick={() => {
          markGuideFeatureUsed('room-search');
          setDjRadioDrawerOpen(true);
        }}
        className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/55 ${immersiveGlassChip}`}
      >
        音乐电台
      </button>
)}
      {showAccountLibraryEntry && (
        <button
          type="button"
          onMouseEnter={warmAccountMusicLibraryModal}
          onFocus={warmAccountMusicLibraryModal}
          onClick={() => openAccountMusicLibrary()}
          className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/75 ${immersiveGlassChip}`}
        >
          个人歌单
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          markGuideFeatureUsed('room-search');
          openFavorites();
        }}
        className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/55 ${immersiveGlassChip}`}
      >
        我的收藏
      </button>
      <button
        type="button"
        onClick={() => {
          markGuideFeatureUsed('room-search');
          setPlaylistImportOpen(true);
        }}
        className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/55 ${immersiveGlassChip}`}
      >
        导入歌单
      </button>
    </div>
  );

  const renderSearchResultsCore = (fillHeight = true, immersiveGlass = false) => (
    <div className={`flex min-h-0 flex-col ${fillHeight ? 'h-full flex-1' : ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          {canBackFromDetail && (
            <button
              type="button"
              onClick={handleBackFromDetail}
              className="flex flex-shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-white/55 transition-colors hover:bg-white/10 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              {searchBackLabel}
            </button>
          )}
          <p className="min-w-0 truncate text-xs text-white/55">{renderResultsSummary()}</p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          {showPlaylistSearch && (
            <PlaylistChannelFilter value={playlistChannelFilter} onChange={handlePlaylistChannelChange} />
          )}
          {showAlbumSearch && (
            <PlaylistChannelFilter value={albumChannelFilter} onChange={handleAlbumChannelChange} ariaLabel="专辑渠道筛选" />
          )}
          {!searching && searchableCount > 0 && !isCuratedDetailView && activeSearchMode === 'song' && (
            <SearchFilterSelect
              value={searchFilterMode}
              onChange={handleSearchFilterChange}
              searchableSourceIds={searchableSourceIds}
            />
          )}
          {showSongListResults && renderBulkAddPageButton('px-2.5 py-1.5')}
          <button
            type="button"
            onClick={clearSearchResults}
            className="rounded-lg px-2 py-1 text-xs text-white/45 transition-colors hover:bg-white/10 hover:text-white"
          >
            清除
          </button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {searching && searchedKeyword && !showPlaylistSearch && !showAlbumSearch && <SearchSkeleton fillHeight />}
        {showPlaylistSkeleton && (
          <SearchSkeleton fillHeight count={playlistSearchPageSize} showPaginationFooter={false} />
        )}
        {showAlbumSkeleton && (
          <SearchSkeleton fillHeight count={albumSearchPageSize} showPaginationFooter={false} />
        )}
        {!searching && !playlistSearchLoading && !albumSearchLoading && searchedKeyword && !isRadioResults && !hasPlaylistSearchResults && !hasAlbumSearchResults && results.length === 0 && (
          <div className="flex flex-1 items-center justify-center py-10 text-center text-sm text-white/45 animate-fade-in">
            <p>{showPlaylistEmpty ? '没有找到相关歌单' : showAlbumEmpty ? '没有找到相关专辑' : isAlbumResults ? '专辑为空或暂不可解析' : isPlaylistResults ? '歌单为空或链接无效' : '换个关键词试试'}</p>
          </div>
        )}
        {hasPlaylistSearchResults && renderPlaylistSearchList(true, immersiveGlass)}
        {hasAlbumSearchResults && renderAlbumSearchList(true, immersiveGlass)}
        {renderAlbumDetailBanner(immersiveGlass)}
        {!searching && searchedKeyword && !showPlaylistSearch && !showAlbumSearch && (
          <SongResultList
            results={results}
            addingId={addingId}
            onAdd={handleAdd}
            onRemove={handleRemoveFromSearch}
            onAddNext={canControlPlayback || room?.memberJumpEnabled ? handleAddNext : undefined}
            onShare={handleShareSongToChat}
            onArtistClick={handleArtistClick}
            keyword={searchedKeyword}
            alwaysShowActions
            fillHeight
            immersiveGlass={immersiveGlass}
            onPageResultsChange={handleListPageResultsChange}
            pagination={radioProgramPagination}
          />
        )}
      </div>
    </div>
  );



  return (
    <Suspense fallback={<MusicLoading label="正在连接房间" />}>
    <div
      role="main"
      className={`room-ambient-root relative isolate flex h-full flex-col overflow-hidden ${
        ambientBackgroundRetained ? 'room-ambient-root--transparent' : ''
      }`}
      style={immersiveTransition || immersiveShellMotion ? immersiveTimingCssVars() : undefined}
    >

      <NativeWebViewBridge
        song={room.current}
        isPlaying={Boolean(room.isPlaying)}
        skipSong={skipSong}
        togglePlay={togglePlay}
        showLyrics={handleOpenPlayer}
      />

      <Suspense fallback={null}>
        <ImmersiveTransitionOverlay
          transition={immersiveTransition}
          coverUrl={room.current ? getCoverUrl(room.current, 'medium') : null}
        />
      </Suspense>

      <RoomAmbientBackground
        song={room.current}
        visualMode={displayVisualMode}
        isPlaying={Boolean(room.isPlaying) && !(showPlayer && playerChunkReady)}
        occluded={Boolean(showPlayer && room.current && playerChunkReady)}
        immersivePanelFocus={immersiveMode ? immersivePanelFocus : null}
      />

      {immersiveMode && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-40 flex items-start justify-end p-4 pointer-events-none">
              <button
                type="button"
                onClick={() => setImmersiveModeEnabled(false)}
                className="pointer-events-auto rounded-xl border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white/80 backdrop-blur-xl transition-colors hover:bg-black/65 hover:text-white"
              >
                退出沉浸
              </button>
            </div>
          }
        >
          <RoomImmersiveShell
            hasCurrentSong={Boolean(room.current)}
            className={
              immersiveShellMotion === 'entering'
                ? 'is-shell-entering'
                : immersiveShellMotion === 'exiting'
                  ? 'is-shell-exiting'
                  : undefined
            }
            onExit={() => {
              if (immersiveTransition) return;
              setImmersiveExitPromptOpen(true);
            }}
            onPanelFocusChange={setImmersivePanelFocus}
            searchBar={
              showDesktopSearchOverlay && isCuratedDetailView ? null : immersiveSearchBar
            }
            searchExtras={
              showDesktopSearchOverlay && isCuratedDetailView ? null : immersiveSearchExtras
            }
            showSearchResults={showDesktopSearchOverlay}
            searchResults={
              showDesktopSearchOverlay ? (
                <div className="flex h-full min-h-0 flex-col overflow-hidden">
                  {renderSearchResultsCore(true, true)}
                </div>
              ) : null
            }
            queueContent={
              <QueuePanel
                fillHeight
                searchOpen={queueSearchOpen}
                onCloseSearch={handleCloseQueueSearch}
                onArtistClick={handleArtistClick}
                onShareSong={handleShareSongToChat}
              />
            }
            queueSearchOpen={queueSearchOpen}
            onToggleQueueSearch={handleToggleQueueSearch}
            queueHeaderActions={
              <>
                {canControlPlayback && (
                  <QueueTip content={queueLength < 2 ? '至少需 2 首待播' : '打乱队列'}>
                    <button
                      type="button"
                      onClick={() => void handleShuffleQueue()}
                      disabled={shufflingQueue || queueLength < 2}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-white/55 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
                      aria-label="随机打乱播放队列"
                    >
                      {shufflingQueue ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Shuffle className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </QueueTip>
                )}
                <QueueTip content="随机点收藏">
                  <button
                    type="button"
                    onClick={() => void handleAddRandomFavorite()}
                    disabled={addingRandomFavorite}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-white/55 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                    aria-label="从收藏随机点歌"
                  >
                    {addingRandomFavorite ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Dices className="h-3.5 w-3.5" />
                    )}
                  </button>
                </QueueTip>
              </>
            }
            chatContent={<ChatPanel />}
            settingsPanel={
              <ImmersiveFxSettingsPanel
                value={visualFx}
                onPatch={patchVisualFx}
                onReset={resetVisualFx}
                visualMode={visualMode}
                onVisualModeChange={handleVisualModeChange}
                onDraggingChange={setVisualFxDragging}
                coverUrl={room.current ? getCoverUrl(room.current, 'medium') : null}
              />
            }
            player={
              room.current || room.randomLoading || room.randomError ? (
                <MiniPlayer variant="immersive" onExpand={handleOpenPlayer} />
              ) : (
                <div className="mineradio-glass-bar px-4 py-3 text-center text-xs text-white/45">等待播放…</div>
              )
            }
          />
        </Suspense>
      )}

      {immersiveExitPromptOpen ? (
        <Suspense fallback={null}>
          <ImmersiveExitModal
            open={immersiveExitPromptOpen}
            onKeepBackground={handleImmersiveExitKeepBackground}
            onSwitchCoverBg={handleImmersiveExitToCover}
            onCancel={() => setImmersiveExitPromptOpen(false)}
          />
        </Suspense>
      ) : null}

      {visualFxOpen && !immersiveMode ? (
        <Suspense fallback={null}>
          <RoomVisualFxPanel
            open
            value={visualFx}
            onPatch={patchVisualFx}
            onReset={resetVisualFx}
            onClose={() => setVisualFxOpen(false)}
            onDraggingChange={setVisualFxDragging}
          />
        </Suspense>
      ) : null}

      <AudioEngine />
      <DesktopLyricsHost
        song={room.current}
        togglePlay={togglePlay}
        skipSong={skipSong}
        onOpenPlayer={handleOpenPlayer}
      />

      {shareCardSong && (
        <ShareSongCardModal
          open
          song={shareCardSong}
          loading={shareCardSending}
          onCancel={closeShareCardModal}
          onConfirm={(text) => void confirmShareSongToChat(text)}
        />
      )}

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={closeToast}
          offsetClassName="top-[max(4.5rem,calc(var(--om-safe-top,env(safe-area-inset-top,0px))+4rem))]"
        />
      )}

      {settingsOpen ? (
      <Suspense fallback={null}>
      <RoomSettingsModal
        open={settingsOpen}
        isOwner={isOwner}
        canModerate={canModerate}
        fmMode={normalizeFmMode(room?.neteaseFmMode)}
        fmSource={activeFmSource}
        enabledFmSources={enabledFmSources}
        enabledMusicAccountPlatforms={enabledFmSources}
        fmModeBeforeOff={room?.fmModeBeforeOff}
        initialTab={settingsInitialTab ?? (isOwner ? 'fm' : canModerate ? 'chat' : (enabledFmSources.length > 0 ? 'account' : 'chat'))}
        initialSection={settingsInitialSection}
        playlistRoaming={room?.playlistRoaming}
        fmSaving={fmSaving}
        announcementEnabled={Boolean(room?.announcementEnabled)}
        announcementText={room?.announcementText || ''}
        announcementSaving={announcementSaving}
        chatHistoryVisibleOnJoin={Boolean(room?.chatHistoryVisibleOnJoin)}
        chatHistorySaving={chatHistorySaving}
        chatShowAvatars={Boolean(room?.chatShowAvatars)}
        chatAvatarsSaving={chatAvatarsSaving}
        hideIpLocation={Boolean(room?.hideIpLocation)}
        hideIpLocationSaving={hideIpLocationSaving}
        joinNoticeEnabled={room?.joinNoticeEnabled !== false}
        joinNoticeCooldownMinutes={Math.floor((room?.joinNoticeCooldownSec ?? 180) / 60)}
        joinNoticeSaving={joinNoticeSaving}
        roomAiEnabled={room?.roomAiEnabled !== false}
        roomAiDeskPetEnabled={room?.roomAiDeskPetEnabled === true && room?.roomAi?.deskPetEnabled !== false}
        roomAiBotName={room?.roomAiBotName || ''}
        roomAiPersona={room?.roomAiPersona || room?.roomAi?.roomAiPersona || ''}
        globalAiEnabled={Boolean(room?.roomAi?.globalEnabled)}
        defaultAiBotName={room?.roomAi?.defaultBotName || '小肥鱼'}
        roomAiSaving={roomAiSaving}
        songRequest={songRequestSettings}
        songRequestSaving={songRequestSaving}
        bannedSongs={room?.bannedSongs ?? EMPTY_BANNED_SONGS}
        onUnbanSong={handleUnbanSong}
        forbiddenWords={room?.forbiddenWords ?? EMPTY_FORBIDDEN_WORDS}
        forbiddenWordSaving={forbiddenWordSaving}
        onAddForbiddenWord={handleAddForbiddenWord}
        onRemoveForbiddenWord={handleRemoveForbiddenWord}
        memberTierCount={Object.keys(modalRoomData?.memberTiers ?? {}).length}
        users={modalRoomData?.users ?? EMPTY_ROOM_USERS}
        myUserId={mySocketId}
        transferSaving={transferSaving}
        destroySaving={destroySaving}
        roomId={roomId}
        ownerAccountId={room?.ownerAccountId}
        anonymousLoginEnabled={hasAnonymousAccess()}
        protectedFromDestroy={Boolean(room?.protectedFromDestroy)}
        permanentApplication={room?.permanentApplication ?? null}
        permanentSaving={permanentSaving}
        identityWechatUinEnabled={identityProviders.wechatUinEnabled}
        identityWechatUinBound={identityProviders.wechatUinBound}
        identityLinuxdoEnabled={identityProviders.linuxdoEnabled}
        identityGithubEnabled={identityProviders.githubEnabled}
        identityLinuxdoBound={identityProviders.linuxdoBound}
        identityGithubBound={identityProviders.githubBound}
        musicAccounts={isOwner ? (room?.musicAccounts ?? EMPTY_MUSIC_ACCOUNTS) : personalMusicAccounts}
        sharedMembershipEnabled={sharedMembershipEnabled}
        onMusicAccountCreateQr={isOwner ? createMusicAccountQr : createPersonalMusicQr}
        onMusicAccountCheckQr={isOwner ? checkMusicAccountQr : checkPersonalMusicQr}
        onMusicAccountBind={isOwner ? bindMusicAccount : handleBindPersonalMusic}
        onMusicAccountRefresh={isOwner ? listMusicAccounts : refreshPersonalMusicAccounts}
        onMusicAccountSetShared={isOwner ? setMusicAccountShared : handleSetPersonalMusicShared}
        onMusicAccountUnbind={isOwner ? unbindMusicAccount : handleUnbindPersonalMusic}
        onOpenMusicLibrary={handleOpenMusicLibraryFromSettings}
        onClose={handleCloseSettingsModal}
        onSaveFmMode={handleSaveFmMode}
        onSavePlaylistRoaming={handleSavePlaylistRoaming}
        onOpenMemberModal={handleOpenMemberModalFromSettings}
        onSaveAnnouncement={handleSaveAnnouncement}
        onSaveChatHistory={handleSaveChatHistory}
        onSaveChatShowAvatars={handleSaveChatShowAvatars}
        onSaveHideIpLocation={handleSaveHideIpLocation}
        onSaveJoinNotice={handleSaveJoinNotice}
        onSaveRoomAi={handleSaveRoomAi}
        onSaveSongRequest={handleSaveSongRequestSettings}
        onTransferOwner={handleTransferOwner}
        onDestroyRoom={handleDestroyRoom}
        onApplyPermanent={handleApplyPermanent}
        onCancelPermanent={handleCancelPermanent}
        maxAdmins={room?.maxAdmins ?? 5}
        maxAdminsSaving={maxAdminsSaving}
        adminSelfManageMemberTierEnabled={Boolean(room?.adminSelfManageMemberTierEnabled)}
        adminSelfManageMemberTierSaving={adminSelfManageMemberTierSaving}
        playbackRate={room?.playbackRate ?? 1}
        playbackRateSaving={playbackRateSaving}
        onSaveMaxAdmins={handleSaveMaxAdmins}
        onSaveAdminSelfManageMemberTier={handleSaveAdminSelfManageMemberTier}
        onSavePlaybackRate={handleSavePlaybackRate}
      />
      </Suspense>
      ) : null}

      {memberOpen ? (
      <Suspense fallback={null}>
      <RoomMemberModal
        open={memberOpen}
        users={modalRoomData?.users ?? []}
        userNicknames={modalRoomData?.userNicknames ?? {}}
        userLastOnlineAt={modalRoomData?.userLastOnlineAt ?? {}}
        creatorId={room?.creatorId ?? undefined}
        adminIds={modalRoomData?.adminIds ?? []}
        isOwner={isOwner}
        myUserId={mySocketId}
        adminSelfManageMemberTierEnabled={Boolean(room?.adminSelfManageMemberTierEnabled)}
        memberTiers={modalRoomData?.memberTiers ?? {}}
        memberSettings={modalRoomData?.memberSettings ?? DEFAULT_MEMBER_SETTINGS}
        saving={memberSaving}
        onClose={() => setMemberOpen(false)}
        onSaveSettings={handleSaveMemberSettings}
        onSaveTier={handleAssignMemberTier}
        onRemoveTier={handleRemoveMemberTier}
      />
      </Suspense>
      ) : null}

      {qualityOpen ? (
        <Suspense fallback={null}>
          <RoomQualityModal
            open={qualityOpen}
            value={resolveEffectiveAudioQuality(room?.audioQuality)}
            onClose={() => setQualityOpen(false)}
            onSave={handleSaveUserQuality}
          />
        </Suspense>
      ) : null}

      <RoomShareModal
        open={sharePayload !== null}
        shareUrl={sharePayload?.url || ''}
        shareText={sharePayload?.text || ''}
        onClose={() => setSharePayload(null)}
        onCopied={() => showToast('邀请文案已复制', 'success')}
        onOpenListeningCard={() => setListeningCardOpen(true)}
      />

      {listeningCardOpen && room?.id ? (
        <Suspense fallback={null}>
          <ListeningCardModal
            open={listeningCardOpen}
            roomId={room.id}
            roomName={room.name}
            shareUrl={listeningCardShare.url}
            shareText={listeningCardShare.text}
            onClose={() => setListeningCardOpen(false)}
            onToast={(message, type) => showToast(message, type)}
          />
        </Suspense>
      ) : null}

      {announcementPopupOpen ? (
        <Suspense fallback={null}>
          <RoomAnnouncementPopup
            open={announcementPopupOpen}
            text={room?.announcementText || ''}
            onClose={handleCloseAnnouncementPopup}
          />
        </Suspense>
      ) : null}

      <div
        aria-hidden={Boolean((showPlayer && room.current && playerChunkReady) || (immersiveMode && immersiveShellReady && !immersiveTransition)) || undefined}
        style={
          (showPlayer && room.current && playerChunkReady) || (immersiveMode && immersiveShellReady && !immersiveTransition)
            ? { contentVisibility: 'hidden' }
            : undefined
        }
        className={`room-page-chrome relative z-10 flex min-h-0 flex-1 flex-col transition-opacity duration-200 ${
          (immersiveMode && immersiveShellReady) || visualFxDragging ? 'pointer-events-none opacity-0' : ''
        }`}
      >
      <header className={`relative z-30 flex-shrink-0 border-b px-3 py-2 sm:px-4 sm:py-2.5 safe-top ${ambientGlassClass}`} data-guide="room-header">

        <div className="mx-auto flex max-w-[1680px] flex-col gap-2 md:flex-row md:items-center md:justify-between md:gap-4">

          <div className="flex min-w-0 items-start justify-between gap-2.5 md:flex-1 md:items-center md:justify-start md:gap-3.5">

            {(headerCoverSong || isCreator) && !pureMode && (
              <Tooltip side="bottom" content={isCreator ? (room.customCoverUrl ? '修改封面' : '设置封面') : undefined}>
                <div className="relative hidden flex-shrink-0 sm:block">
                  {isCreator ? (
                    <button
                      type="button"
                      onClick={openCoverModal}
                      className="group relative block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-netease-red/60"
                      aria-label={room.customCoverUrl ? '修改房间封面' : '设置房间封面'}
                    >
                      {headerCoverSong ? (
                        <SongCover
                          song={headerCoverSong}
                          eager
                          className="h-14 w-14 rounded-xl border border-white/10 bg-surface-raised object-cover shadow-lg shadow-black/30 transition-opacity group-hover:opacity-80"
                        />
                      ) : (
                        <span className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-white/20 bg-surface-raised text-netease-muted transition-colors group-hover:border-white/40 group-hover:text-white">
                          <ImagePlus className="h-4 w-4" />
                        </span>
                      )}
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                        <ImagePlus className="h-4 w-4 text-white" />
                      </span>
                    </button>
                  ) : headerCoverSong ? (
                    <SongCover
                      song={headerCoverSong}
                      eager
                      className="h-14 w-14 rounded-xl border border-white/10 bg-surface-raised object-cover shadow-lg shadow-black/30"
                    />
                  ) : null}
                  {room.isPlaying && headerCoverSong && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-surface-base shadow-md shadow-netease-red/30"
                    >
                      <span className="flex h-3 w-3 items-center justify-center rounded-full bg-netease-red">
                        <span className="om-header-playing-pulse h-1.5 w-1.5 animate-pulse rounded-full bg-white will-change-[opacity]" />
                      </span>
                    </span>
                  )}
                </div>
              </Tooltip>
            )}

            <div className="min-w-0 flex-1">

              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">

                <h1 className="min-w-0 truncate text-base font-semibold leading-snug sm:text-lg">
                  <span className="truncate">{room.name}</span>
                </h1>

                {isCreator && (
                  <>
                    <Tooltip side="bottom" content="修改房间名">
                      <button
                        type="button"
                        onClick={openRenameModal}
                        className="om-ico-btn flex-shrink-0 rounded-lg p-1 text-netease-muted transition-colors hover:bg-white/10 hover:text-white"
                        aria-label="修改房间名"
                      >
                        <Pencil className="om-ico om-ico--write w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                    <Tooltip side="bottom" content={room.customCoverUrl ? '修改封面' : '设置封面'}>
                      <button
                        type="button"
                        onClick={openCoverModal}
                        className={`om-ico-btn flex-shrink-0 rounded-lg p-1 transition-colors hover:bg-white/10 sm:hidden ${
                          room.customCoverUrl ? 'text-amber-400' : 'text-netease-muted hover:text-white'
                        }`}
                        aria-label={room.customCoverUrl ? '修改房间封面' : '设置房间封面'}
                      >
                        <ImagePlus className="om-ico om-ico--pop w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                    <Tooltip side="bottom" content={room.isLocked ? '房间已上锁' : '房间上锁'}>
                      <button
                        type="button"
                        onClick={openLockModal}
                        className={`om-ico-btn flex-shrink-0 rounded-lg p-1 transition-colors hover:bg-white/10 ${room.isLocked ? 'text-amber-400' : 'text-netease-muted hover:text-white'}`}
                        aria-label={room.isLocked ? '房间已上锁' : '房间上锁'}
                      >
                        {room.isLocked ? <Lock className="om-ico om-ico--lock w-3.5 h-3.5" /> : <LockOpen className="om-ico om-ico--lock w-3.5 h-3.5" />}
                      </button>
                    </Tooltip>
                  </>
                )}

                {!isCreator && (room.isLocked || room.hasPassword) && (
                  <Tooltip side="bottom" content={room.hasPassword ? '密码房' : '已上锁'}>
                    <span className="flex-shrink-0 text-amber-400/90">
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                  </Tooltip>
                )}

                <UserRoleMarks
                  isOwner={isOwner}
                  isAdmin={(isAdmin || canControlPlayback) && !isOwner}
                  memberTier={myMemberTier}
                />

                {canOpenRoomSettings && (
                  <Tooltip side="bottom" content="房间设置">
                    <button
                      type="button"
                      onClick={() => {
                        markGuideFeatureUsed('room-header');
                        setSettingsInitialTab(isOwner ? 'fm' : canModerate ? 'chat' : (enabledFmSources.length > 0 ? 'account' : 'chat'));
                        setSettingsOpen(true);
                      }}
                      className="om-ico-btn flex-shrink-0 rounded-lg p-1 text-netease-muted transition-colors hover:bg-white/10 hover:text-white"
                      aria-label="房间设置"
                    >
                      <SlidersHorizontal className="om-ico om-ico--sliders w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                )}

                {!canModerate && identityRecoveryAvailable && (
                  <Tooltip side="bottom" content="找回房间身份">
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsInitialTab('identity');
                        setSettingsOpen(true);
                      }}
                      className="om-ico-btn flex-shrink-0 rounded-lg p-1 text-netease-muted transition-colors hover:bg-white/10 hover:text-white"
                      aria-label="找回房间身份"
                    >
                      <Shield className="om-ico om-ico--shield w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                )}

              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] leading-none text-white/60">
                <Tooltip side="bottom" content={roomCodeCopied ? '已复制' : '复制房间号'}>
                  <button
                    type="button"
                    onClick={() => {
                      void copyToClipboard(room.id).then((ok) => {
                        if (ok) {
                          setRoomCodeCopied(true);
                          if (roomCodeCopiedTimerRef.current !== null) window.clearTimeout(roomCodeCopiedTimerRef.current);
                          roomCodeCopiedTimerRef.current = window.setTimeout(() => {
                            roomCodeCopiedTimerRef.current = null;
                            setRoomCodeCopied(false);
                          }, 1800);
                        }
                        showToast(ok ? '房间号已复制' : '复制失败，请手动复制', ok ? 'success' : 'error');
                      });
                    }}
                    className={`om-press-sm -ml-1 inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] transition-colors ${
                      roomCodeCopied
                        ? 'bg-emerald-400/14 text-emerald-300'
                        : 'text-white/55 hover:bg-white/[0.08] hover:text-white/90'
                    }`}
                  >
                    <span>房间号</span>
                    <span className={`font-mono font-semibold tracking-wider ${roomCodeCopied ? 'text-emerald-300' : 'text-netease-red'}`}>{room.id}</span>
                    {roomCodeCopied && (
                      <span className="om-check-morph-in text-emerald-300" aria-hidden="true">
                        <Check className="h-3 w-3" strokeWidth={2.8} />
                      </span>
                    )}
                  </button>
                </Tooltip>

                {pureMode && (
                  <>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="whitespace-nowrap text-[10px] text-white/38">
                      Esc 隐藏/显示播放器
                    </span>
                  </>
                )}

                {!pureMode && (
                  <>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-0.5 text-white/78">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" aria-hidden="true" />
                      <RoomOnlineCountBadge />
                    </span>

                    {room.announcementEnabled && room.announcementText?.trim() && (
                      <>
                        <span className="text-white/20" aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setAnnouncementPopupOpen(true)}
                          className="om-press-sm om-ico-btn inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-400/12 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-400/20 hover:text-amber-200"
                        >
                          <Megaphone className="om-ico om-ico--megaphone h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                          <span>查看公告</span>
                        </button>
                      </>
                    )}

                    <span className="text-white/20" aria-hidden="true">·</span>
                    <RoomFmModeBadge
                      borderless
                      className="min-w-0"
                      fmMode={room.neteaseFmMode}
                      fmSource={room.fmSource}
                      playlistRoamingCount={room.playlistRoaming?.playlists.length || 0}
                      clickable={isOwner}
                      onClick={() => {
                        markGuideFeatureUsed('room-header');
                        setSettingsInitialTab('fm');
                        setSettingsOpen(true);
                        void refreshQualityCapabilities();
                      }}
                    />

                    <span className="hidden text-white/20 sm:inline" aria-hidden="true">·</span>
                    <RoomQualityBadge
                      compact
                      borderless
                      className="shrink-0"
                      onClick={() => {
                        markGuideFeatureUsed('room-header');
                        setQualityOpen(true);
                      }}
                    />

                    {(room.songRequestMaxPerUser ?? 0) > 0 && (
                      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-white/55">
                        每人最多 {room.songRequestMaxPerUser} 首待播
                      </span>
                    )}
                    {(room.queueMaxLength ?? 500) < 500 && (
                      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-white/55">
                        队列上限 {room.queueMaxLength} 首
                      </span>
                    )}
                    {room.songRequestEnabled === false && (
                      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-400/12 px-2 py-0.5 text-[10px] text-amber-300">
                        禁止点歌
                      </span>
                    )}
                    {(room.songRequestMinStaySec ?? 0) > 0 && (
                      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-white/55">
                        进房 {Math.ceil((room.songRequestMinStaySec ?? 0) / 60)} 分钟后可点歌
                      </span>
                    )}
                    {(room.songRequestCooldownSec ?? 0) > 0 && (
                      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-white/55">
                        点歌冷却 {room.songRequestCooldownSec} 秒
                      </span>
                    )}
                  </>
                )}
              </div>

            </div>

            {room && !isMdUp && (
              <div className="flex-shrink-0 pt-0.5">
                <RoomOnlineUsersBridge onNotice={showToast} />
              </div>
            )}

          </div>

          <div className="flex shrink-0 items-center justify-end gap-2">

            <div className="om-glass-toolbar-group flex w-full shrink-0 items-center justify-between gap-0.5 rounded-full px-1 py-1 sm:w-auto sm:justify-start">

              {isMobileDevice() && (
                <Tooltip side="bottom" content="下载客户端">
                  <button
                    type="button"
                    onClick={() => setDownloadModalOpen(true)}
                    className="om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs text-netease-muted hover:bg-white/[0.1] hover:text-white"
                    aria-label="下载客户端"
                  >
                    <Smartphone className="om-ico om-ico--pop h-4 w-4 shrink-0" />
                  </button>
                </Tooltip>
              )}

              <RoomThemeColorPicker />

              {!isMobileDevice() && (
                <Tooltip side="bottom" content={pureMode ? '退出纯净模式' : '极简界面 · 伪装标签页'}>
                  <button
                    type="button"
                    onClick={() => {
                      markGuideFeatureUsed('room-header');
                      handlePureModeToggle();
                    }}
                    className={`om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs hover:bg-white/[0.1] min-[1200px]:px-3 ${
                      pureMode ? 'bg-sky-400/18 text-sky-300' : 'text-netease-muted hover:text-white'
                    }`}
                    aria-label={pureMode ? '退出纯净模式' : '开启纯净模式'}
                    aria-pressed={pureMode}
                  >
                    <Shield className="om-ico om-ico--shield h-4 w-4 shrink-0" />
                    <span className="hidden min-[1200px]:inline">{pureMode ? '纯净中' : '纯净模式'}</span>
                  </button>
                </Tooltip>
              )}

              {showImmersiveEntry ? (
                <Tooltip side="bottom" content={immersiveMode ? '退出沉浸模式' : '全屏视觉模式'}>
                  <button
                    type="button"
                    onClick={() => {
                      markGuideFeatureUsed('room-header');
                      handleImmersiveToggle();
                    }}
                    disabled={Boolean(immersiveTransition)}
                    className={`om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs disabled:pointer-events-none disabled:opacity-50 min-[1200px]:px-3 ${
                      immersiveMode
                        ? 'bg-violet-400/20 text-violet-200 hover:bg-violet-400/26'
                        : 'bg-white/[0.08] text-white/88 hover:bg-white/[0.14] hover:text-white'
                    }`}
                    aria-label={immersiveMode ? '退出沉浸模式' : '进入沉浸模式'}
                    aria-pressed={immersiveMode}
                  >
                    <Maximize2 className="om-ico om-ico--expand h-4 w-4 shrink-0" />
                    <span className="hidden min-[1200px]:inline">{immersiveMode ? '沉浸中' : '沉浸模式'}</span>
                  </button>
                </Tooltip>
              ) : null}

              <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-white/10 sm:block" />

              <Tooltip side="bottom" content="听歌卡" shouldShow={isCompactLabelHidden}>
                <button
                  type="button"
                  onClick={() => {
                    markGuideFeatureUsed('room-header');
                    setListeningCardOpen(true);
                  }}
                  className="om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs text-netease-muted hover:bg-white/[0.1] hover:text-white min-[1200px]:px-3"
                  aria-label="听歌卡"
                >
                  <BarChart3 className="h-4 w-4 shrink-0" />
                  <span data-compact-label="" className="hidden min-[1200px]:inline">听歌卡</span>
                </button>
              </Tooltip>

              <Tooltip side="bottom" content="分享房间" shouldShow={isCompactLabelHidden}>
                <button
                  type="button"
                  onClick={() => {
                    markGuideFeatureUsed('room-header');
                    handleOpenRoomShare();
                  }}
                  className="om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs text-netease-muted hover:bg-white/[0.1] hover:text-white min-[1200px]:px-3"
                  aria-label="分享房间"
                >
                  <Share2 className="om-ico om-ico--share h-4 w-4 shrink-0" />
                  <span data-compact-label="" className="hidden min-[1200px]:inline">分享房间</span>
                </button>
              </Tooltip>

              <div ref={roomSwitcherRef} className="relative shrink-0">
                <Tooltip side="bottom" content="切换房间" disabled={roomSwitcherOpen} shouldShow={isCompactLabelHidden}>
                  <button
                    type="button"
                    onClick={handleRoomSwitcherToggle}
                    className={`om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs hover:bg-white/[0.1] min-[1200px]:px-3 ${
                      roomSwitcherOpen ? 'bg-white/[0.14] text-white' : 'text-netease-muted hover:text-white'
                    }`}
                    aria-label="切换房间"
                    aria-haspopup="menu"
                    aria-expanded={roomSwitcherOpen}
                  >
                    <MoreHorizontal className="om-ico om-ico--dots h-4 w-4 shrink-0" />
                    <span data-compact-label="" className="hidden min-[1200px]:inline">更多房间</span>
                  </button>
                </Tooltip>

                {roomSwitcherOpen && roomSwitcherPos && createPortal(
                  <div
                    ref={roomSwitcherMenuRef}
                    className="room-switcher-menu om-glass-popover fixed z-[75] overflow-hidden rounded-2xl border"
                    style={{ top: roomSwitcherPos.top, left: roomSwitcherPos.left, width: roomSwitcherPos.width }}
                    role="menu"
                    aria-label="房间选项"
                  >
                    <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-white">快捷切换房间</p>
                        <p className="mt-0.5 text-[11px] text-white/40">选择后将自动离开当前房间并加入新房间</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void loadRoomSwitcherRooms()}
                        disabled={roomSwitcherLoading}
                        className="om-ico-btn rounded-lg p-1.5 text-white/45 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                        aria-label="刷新房间列表"
                      >
                        <RefreshCw className={`om-ico om-ico--spin h-3.5 w-3.5 ${roomSwitcherLoading ? 'animate-spin' : ''}`} />
                      </button>
                    </div>

                    {roomSwitcherLoading && roomSwitcherItems.length === 0 ? (
                      <MusicLoading label="正在加载房间" compact />
                    ) : roomSwitcherError ? (
                      <div className="flex items-center gap-3 px-4 py-5 text-xs text-white/50">
                        <span className="min-w-0 flex-1">{roomSwitcherError}</span>
                        <button type="button" onClick={() => void loadRoomSwitcherRooms()} className="shrink-0 text-netease-red hover:text-white">重试</button>
                      </div>
                    ) : roomSwitcherItems.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-white/40">当前没有可切换的其他房间</p>
                    ) : (
                      <div className="max-h-[min(22rem,55vh)] overflow-y-auto p-2">
                        {roomSwitcherItems.map((target) => {
                          const isCurrent = target.id.toUpperCase() === roomId?.toUpperCase();
                          return (
                            <button
                              key={target.id}
                              type="button"
                              role="menuitem"
                              onClick={() => handleRoomSwitch(target)}
                              className={`om-press-sm flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${isCurrent ? 'bg-netease-red/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}
                              aria-current={isCurrent ? 'page' : undefined}
                            >
                              <span className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isCurrent ? 'bg-netease-red/25 text-netease-red' : 'bg-white/8 text-white/45'}`}>
                                <Users className="h-4 w-4" />
                                {isCurrent && (
                                  <span className="om-pip-dot-breathe absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-black/60" aria-hidden="true" />
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-medium">{target.name || '未命名房间'}</span>
                                  {target.isOwner && <span className="shrink-0 text-[10px] text-amber-300">房主</span>}
                                  {!target.isOwner && target.isAdmin && <span className="shrink-0 text-[10px] text-sky-300">管理员</span>}
                                </span>
                                <span className="mt-0.5 flex items-center gap-2 text-[10px] text-white/35">
                                  <span>{target.id}</span>
                                  <span>{target.userCount} 人在线</span>
                                  {(target.hasPassword || target.isLocked) && <Lock className="h-3 w-3 text-amber-300/80" />}
                                </span>
                              </span>
                              {isCurrent && <Check className="h-4 w-4 shrink-0 text-netease-red" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>,
                  document.body,
                )}
              </div>

              <span aria-hidden="true" className="mx-0.5 hidden h-3.5 w-px shrink-0 bg-white/10 sm:block" />

              <Tooltip side="bottom" content="退出房间" shouldShow={isCompactLabelHidden}>
                <button
                  type="button"
                  onClick={() => setLeaveRoomConfirmOpen(true)}
                  className="om-liquid-btn om-ico-btn flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs text-netease-muted hover:bg-red-500/16 hover:text-red-300 min-[1200px]:px-3"
                  aria-label="退出房间"
                >
                  <LogOut className="om-ico om-ico--exit h-4 w-4 shrink-0" />
                  <span data-compact-label="" className="hidden min-[1200px]:inline">退出房间</span>
                </button>
              </Tooltip>

            </div>

            {room && isMdUp && (
              <RoomOnlineUsersBridge onNotice={showToast} />
            )}

          </div>

        </div>

      </header>

      <div className={`relative z-10 flex-1 min-h-0 mx-auto w-full px-3 sm:px-4 pt-3 sm:pt-4 pb-[calc(5.25rem+var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))] sm:pb-[calc(4.75rem+var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))] overflow-y-auto lg:overflow-hidden ${pureMode ? 'max-w-3xl' : 'max-w-[1680px]'}`}>

          <div className={`flex flex-col gap-3 lg:gap-4 lg:h-full lg:min-h-0 ${pureMode ? '' : 'lg:grid lg:grid-cols-[320px_minmax(0,1fr)_340px]'}`}>

          {/* 左侧：网易热榜 */}
          {isLgUp && !pureMode && (
            <div
              data-guide="room-hot"
              className="surface-panel room-main-panel room-main-panel--hot order-0 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl lg:h-full"
            >
              <HotSongPanel embedded addingId={addingId} onAdd={handleAdd} neteaseEnabled={hotNeteaseEnabled} />
            </div>
          )}

          {/* 中间：搜索 + 播放队列 */}
          <div className="room-middle-column order-1 flex min-h-0 min-w-0 flex-col rounded-2xl lg:h-full lg:overflow-hidden">
            {!isLgUp && !pureMode && (
              <div className="mb-3" data-guide="room-hot">
                <HotSongPanel compact addingId={addingId} onAdd={handleAdd} neteaseEnabled={hotNeteaseEnabled} />
              </div>
            )}

            <div className="flex-shrink-0" data-guide="room-search">
              <JumpRequestBanner />
              {searchBar}
              <div className="scrollbar-hide mb-2 flex items-center justify-between gap-2 overflow-x-auto px-0.5 py-1 sm:mb-2.5">
                <div className="flex flex-shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      markGuideFeatureUsed('room-search');
                      setSongHistoryOpen(true);
                    }}
                    className="om-liquid-pill om-quick-pill group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/82 hover:text-white sm:text-xs"
                  >
                    <History className="om-quick-icon om-quick-icon--history h-3.5 w-3.5 text-white/50 group-hover:text-white/90" aria-hidden="true" />
                    <span>播放历史</span>
                  </button>
                  <button
                    type="button"
                    onMouseEnter={warmRecommendPlaylistsModal}
                    onFocus={warmRecommendPlaylistsModal}
                    onClick={() => {
                      markGuideFeatureUsed('room-search');
                      setRecommendDrawerOpen(true);
                    }}
                    className="om-liquid-pill om-quick-pill group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/82 hover:text-white sm:text-xs"
                  >
                    <ListMusic className="om-quick-icon om-quick-icon--playlist h-3.5 w-3.5 text-white/50 group-hover:text-white/90" aria-hidden="true" />
                    <span>热榜歌单</span>
                  </button>
{neteaseEnabled && (
                  <button
                    type="button"
                    onMouseEnter={warmDjRadioModal}
                    onFocus={warmDjRadioModal}
                    onClick={() => {
                      markGuideFeatureUsed('room-search');
                      setDjRadioDrawerOpen(true);
                    }}
                    className="om-liquid-pill om-quick-pill group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/82 hover:text-white sm:text-xs"
                  >
                    <Radio className="om-quick-icon om-quick-icon--radio h-3.5 w-3.5 text-white/50 group-hover:text-white/90" aria-hidden="true" />
                    <span>音乐电台</span>
                  </button>
)}
                </div>
                {searchableCount > 0 && (
                  <div className="flex flex-shrink-0 items-center gap-1.5">
                    {showAccountLibraryEntry && (
                      <button
                        type="button"
                        onMouseEnter={warmAccountMusicLibraryModal}
                        onFocus={warmAccountMusicLibraryModal}
                        onClick={() => openAccountMusicLibrary()}
                        className="om-liquid-pill om-quick-pill group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/88 hover:text-white sm:text-xs"
                      >
                        <Library className="om-quick-icon om-quick-icon--library h-3.5 w-3.5 text-sky-300/90 group-hover:text-sky-200" aria-hidden="true" />
                        <span>个人歌单</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        markGuideFeatureUsed('room-search');
                        openFavorites();
                      }}
                      className="om-liquid-pill om-quick-pill group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/82 hover:text-white sm:text-xs"
                    >
                      <Heart className="om-quick-icon om-quick-icon--heart h-3.5 w-3.5 text-rose-300/85 group-hover:text-rose-200" aria-hidden="true" />
                      <span>我的收藏</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markGuideFeatureUsed('room-search');
                        setPlaylistImportOpen(true);
                      }}
                      className="om-liquid-pill om-quick-pill group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] text-white/82 hover:text-white sm:text-xs"
                    >
                      <Upload className="om-quick-icon om-quick-icon--upload h-3.5 w-3.5 text-white/50 group-hover:text-white/90" aria-hidden="true" />
                      <span>导入歌单</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {isLgUp && (
            <div className="flex-1 min-h-0 flex-col mt-1 flex">
              {renderQueueSection(true)}
            </div>
            )}

            {pureMode && !isLgUp && (
              <div className="mt-3 flex-shrink-0">
                {renderQueueSection()}
              </div>
            )}
          </div>

          {/* 右侧：聊天室（纯净模式桌面走滑入抽屉，手机内联展示） */}
          {(!pureMode || !isLgUp) && (
          <div className="order-2 flex min-h-0 min-w-0 flex-col gap-3 lg:h-full lg:min-h-0">
            {!pureMode && !isLgUp && (
            <div>
              {renderQueueSection()}
            </div>
            )}

            <div className="h-[min(55vh,480px)] sm:h-[min(60vh,520px)] lg:h-full lg:min-h-0 lg:flex-1" data-guide="room-chat">
              <ChatPanel className="room-main-panel room-main-panel--chat" />
            </div>
          </div>
          )}

        </div>

      </div>

      {/* 搜索结果弹层（移动端底部抽屉 / 桌面相对中栏左右各内缩 24px 居中悬浮，避免底部与播放队列同宽突兀） */}
      {showDesktopSearchOverlay && !immersiveMode && (
        <div className="fixed inset-0 z-50 flex items-end justify-center px-0 pt-0 pb-0 lg:block">
          <button
            type="button"
            className="absolute inset-0 z-0 room-feature-scrim"
            onClick={clearSearchResults}
            aria-label="关闭搜索结果"
          />
          <div
            className={`pointer-events-none relative z-10 flex w-full items-end justify-center lg:mx-auto lg:h-full lg:items-start lg:px-4 lg:pt-[5.125rem] lg:pb-[5.25rem] ${
              pureMode
                ? 'lg:max-w-3xl'
                : 'lg:pr-[36px] min-[1360px]:grid min-[1360px]:max-w-[1680px] min-[1360px]:grid-cols-[320px_minmax(0,1fr)_340px] min-[1360px]:gap-4 min-[1360px]:pr-4'
            }`}
          >
            <div
              className={`room-modal-panel om-scroll-dialog room-feature-dialog pointer-events-auto flex h-[min(85vh,680px)] w-full flex-col overflow-hidden rounded-t-2xl border border-b-0 border-white/10 pb-[var(--om-safe-bottom,env(safe-area-inset-bottom,0px))] shadow-2xl animate-fade-in lg:mx-auto lg:h-[min(76vh,720px)] lg:w-[calc(100%-3rem)] lg:rounded-2xl lg:border-b ${
                pureMode ? 'lg:max-w-none' : 'max-w-2xl min-[1360px]:col-start-2 min-[1360px]:max-w-none'
              }`}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-netease-border/50 flex-shrink-0">
              <div className="min-w-0 flex items-center gap-2">
                {canBackFromDetail && (
                  <button
                    type="button"
                    onClick={handleBackFromDetail}
                    className="flex flex-shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-netease-muted hover:bg-white/10 hover:text-white transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    {searchBackLabel}
                  </button>
                )}
                <div className="min-w-0">
                  <h2 className="text-sm font-medium text-white">{searchOverlayTitle}</h2>
                  <p className="text-xs text-netease-muted mt-0.5 truncate">
                    {renderResultsSummary()}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
                {showPlaylistSearch && (
                  <PlaylistChannelFilter value={playlistChannelFilter} onChange={handlePlaylistChannelChange} />
                )}
                {showAlbumSearch && (
                  <PlaylistChannelFilter value={albumChannelFilter} onChange={handleAlbumChannelChange} ariaLabel="专辑渠道筛选" />
                )}
                {!searching && searchableCount > 0 && !isCuratedDetailView && (
                  activeSearchMode === 'song' && (
                    <SearchFilterSelect
                      value={searchFilterMode}
                      onChange={handleSearchFilterChange}
                      searchableSourceIds={searchableSourceIds}
                    />
                  )
                )}
                {showSongListResults && renderBulkAddPageButton('px-2.5 py-1.5')}
                <button
                  type="button"
                  onClick={clearSearchResults}
                  className="om-modal-close flex-shrink-0 rounded-lg p-1.5 text-netease-muted hover:bg-white/10 hover:text-white"
                  aria-label="关闭"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            {!isCuratedDetailView && (
            <div className="flex-shrink-0 px-3 pt-3">
              {overlaySearchBar}
            </div>
            )}
            <div className={`flex min-h-0 flex-1 flex-col overflow-hidden p-3 ${isCuratedDetailView ? 'pt-3' : 'pt-2'}`}>
              {searching && searchedKeyword && !showPlaylistSearch && !showAlbumSearch && <SearchSkeleton fillHeight />}
              {showPlaylistSkeleton && (
                <SearchSkeleton fillHeight count={playlistSearchPageSize} showPaginationFooter={false} />
              )}
              {showAlbumSkeleton && (
                <SearchSkeleton fillHeight count={albumSearchPageSize} showPaginationFooter={false} />
              )}
              {!searching && !playlistSearchLoading && !albumSearchLoading && searchedKeyword && !isRadioResults && !hasPlaylistSearchResults && !hasAlbumSearchResults && results.length === 0 && (
                <div className="flex flex-1 items-center justify-center py-10 text-center text-sm text-netease-muted animate-fade-in">
                  <p>{showPlaylistEmpty ? '没有找到相关歌单' : showAlbumEmpty ? '没有找到相关专辑' : isAlbumResults ? '专辑为空或暂不可解析' : isPlaylistResults ? '歌单为空或链接无效' : '换个关键词试试'}</p>
                </div>
              )}
              {hasPlaylistSearchResults && renderPlaylistSearchList(true)}
              {hasAlbumSearchResults && renderAlbumSearchList(true)}
              {renderAlbumDetailBanner(false)}
              {!searching && searchedKeyword && (
                !showPlaylistSearch && !showAlbumSearch && (
                <SongResultList
                  results={results}
                  addingId={addingId}
                  onAdd={handleAdd}
                  onRemove={handleRemoveFromSearch}
                  onAddNext={canControlPlayback || room?.memberJumpEnabled ? handleAddNext : undefined}
                  onShare={handleShareSongToChat}
                  onArtistClick={handleArtistClick}
                  keyword={searchedKeyword}
                  alwaysShowActions
                  fillHeight
                  onPageResultsChange={handleListPageResultsChange}
                  pagination={radioProgramPagination}
                />
                )
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {playlistImportOpen &&
        createPortal(
          <Suspense fallback={null}>
            <PlaylistImportModal
              open={playlistImportOpen}
              loading={searching}
              qqImportEnabled={qqImportEnabled}
              immersive={immersiveMode}
              onClose={() => setPlaylistImportOpen(false)}
              onImport={handlePlaylistImport}
            />
          </Suspense>,
          document.body,
        )}

      {songHistoryOpen &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[calc(var(--om-safe-top,env(safe-area-inset-top,0px))+1.5rem)] pb-[calc(var(--om-safe-bottom,env(safe-area-inset-bottom,0px))+1.5rem)] sm:pt-24 sm:pb-8">
            <button
              type="button"
              className="absolute inset-0 room-feature-scrim"
              onClick={() => setSongHistoryOpen(false)}
              aria-label="关闭播放历史"
            />
            <div
              className={`room-modal-panel om-scroll-dialog room-feature-dialog relative z-10 flex max-h-[min(72vh,calc(100dvh-var(--om-safe-top,env(safe-area-inset-top,0px))-var(--om-safe-bottom,env(safe-area-inset-bottom,0px))-3rem))] sm:max-h-[min(72vh,680px)] w-full max-w-2xl animate-fade-in flex-col overflow-hidden rounded-[22px] shadow-2xl ${
                immersiveMode ? immersiveGlassModal : 'border border-white/10'
              }`}
            >
              <div
                className={`flex items-center justify-between px-4 py-3 ${
                  immersiveMode ? immersiveGlassSheetHeader : 'border-b border-netease-border/50'
                }`}
              >
                <div>
                  <h2 className="text-sm font-medium text-white">播放历史</h2>
                  <p className="mt-0.5 text-xs text-netease-muted">最近 {songHistoryItems.length} 首，可复播或收藏</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSongHistoryOpen(false)}
                  className="om-modal-close rounded-lg p-1.5 text-netease-muted hover:bg-white/10 hover:text-white"
                  aria-label="关闭"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div ref={songHistoryScrollRef} className="room-modal-scroll min-h-0 flex-1 overflow-y-auto p-3">
                {songHistoryLoading ? (
                  <MusicLoading label="正在加载播放历史" compact />
                ) : !songHistoryItems.length ? (
                  <div className="py-16 text-center text-sm text-netease-muted">
                    <History className="mx-auto mb-2 h-8 w-8 opacity-40" />
                    暂无播放历史
                  </div>
                ) : (
                  <div
                    className="space-y-2"
                    style={songHistoryVirtual.topSpacerPx > 0 || songHistoryVirtual.bottomSpacerPx > 0
                      ? { paddingTop: songHistoryVirtual.topSpacerPx, paddingBottom: songHistoryVirtual.bottomSpacerPx }
                      : undefined}
                  >
                  {visibleSongHistoryItems.map((song: SongHistoryItem, idx: number) => {
                    const index = songHistoryVirtual.startIndex + idx;
                    const key = songKey(song);
                    const isReplayed = queueKeys.has(key) || replayedHistoryKeys.has(key);
                    return (
                      <div
                        key={`${song.requestedAt}-${key}-${index}`}
                        className={`om-result-row group flex items-center gap-2 rounded-xl p-2.5 transition-colors sm:gap-3 sm:p-3 ${
                          immersiveMode ? immersiveGlassListRow : 'hover:bg-netease-card/80'
                        }`}
                      >
                        <SongCover song={song} lazy={index >= 16} className="h-12 w-12 flex-shrink-0 rounded-lg bg-netease-card object-cover" />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="truncate text-sm font-medium">{song.name}</p>
                            {song.source === 'netease' && song.isCloud === true && (
                              <span className="inline-flex flex-shrink-0 items-center gap-0.5 rounded-full bg-sky-400/20 px-1.5 py-0.5 text-[10px] font-medium leading-none text-sky-200 select-none">
                                <Cloud className="h-2.5 w-2.5" />
                                云盘
                              </span>
                            )}
                            <SourceBadge source={song.source} variant="muted" />
                          </div>
                          <p className="truncate text-xs text-netease-muted">{song.artist}{song.album ? ` · ${song.album}` : ''}</p>
                          <p className="truncate text-[11px] text-netease-muted/80">{song.requestedBy || '匿名'} 播放{formatHistoryTime(song.requestedAt) ? ` · ${formatHistoryTime(song.requestedAt)}` : ''}</p>
                        </div>
                        <FavoriteButton song={song} favorited={favoriteIds.has(key)} onToggle={toggleFavorite} className="h-8 w-8 text-netease-muted hover:text-rose-300" />
                        <button
                          type="button"
                          onClick={() => void handleReplayHistorySong(song)}
                          disabled={addingId === key || isReplayed}
                          className={`om-press-sm flex flex-shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-all ${
                            isReplayed
                              ? 'cursor-default bg-white/10 text-emerald-300/90'
                              : 'bg-netease-red/10 text-netease-red hover:bg-netease-red hover:text-white disabled:opacity-50'
                          }`}
                        >
                          {addingId === key ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : isReplayed ? (
                            <span className={replayedHistoryKeys.has(key) ? 'om-check-morph-in' : 'inline-flex'}>
                              <Check className="h-4 w-4" />
                            </span>
                          ) : (
                            <Plus className="h-4 w-4" />
                          )}
                          {isReplayed ? '已点播' : '复播'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body,
        )}

      {favoriteShareOpen && createPortal(
        <div className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-24 pb-8">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setFavoriteShareOpen(false)} aria-label="关闭收藏分享" />
          <div className="room-modal-panel om-scroll-dialog room-feature-dialog relative z-10 flex max-h-[min(72vh,680px)] w-full max-w-lg animate-fade-in flex-col overflow-hidden rounded-2xl border border-white/10 shadow-2xl">
            <div className="flex items-center justify-between border-b border-netease-border/50 px-4 py-3"><div><h2 className="text-sm font-medium">收藏分享</h2><p className="mt-0.5 text-xs text-netease-muted">分享出去或导入他人的收藏</p></div><button type="button" onClick={() => setFavoriteShareOpen(false)} className="om-modal-close rounded-lg p-1.5 text-netease-muted hover:bg-white/10 hover:text-white" aria-label="关闭"><X className="h-5 w-5" /></button></div>
            <div className="border-b border-netease-border/50 px-4 py-2.5">
              <div
                className="om-segmented"
                style={{ ['--seg-index' as string]: favoriteShareMode === 'import' ? 1 : 0 }}
              >
                <span aria-hidden="true" className="om-segmented-lens" />
                <button type="button" onClick={() => { setFavoriteShareMode('create'); setFavoriteShareSongs([]); }} className={`om-segmented-btn rounded-[10px] py-1.5 text-sm font-medium ${favoriteShareMode === 'create' ? 'text-white' : 'text-netease-muted hover:text-white'}`}>我的分享码</button>
                <button type="button" onClick={() => { setFavoriteShareMode('import'); setFavoriteShareSongs([]); }} className={`om-segmented-btn rounded-[10px] py-1.5 text-sm font-medium ${favoriteShareMode === 'import' ? 'text-white' : 'text-netease-muted hover:text-white'}`}>输入分享码</button>
              </div>
            </div>
            {favoriteShareMode === 'create' ? (
              <div className="p-5"><p className="text-sm text-netease-muted">当前收藏 {favorites.length} 首。分享码会固定本次收藏快照并自动失效；撤销后将立即无法访问。</p><button type="button" onClick={() => void createShareCode()} className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-netease-red py-2.5 text-sm disabled:opacity-50"><Share2 className="h-4 w-4" />创建收藏分享码</button>{favoriteShareCode && <div className="mt-4 rounded-lg border border-netease-border bg-netease-dark p-3 text-center"><p className="text-xs text-netease-muted">分享码（已自动复制，可手动复制）</p><p className="mt-1 select-all break-all text-sm font-semibold">{favoriteShareCode}</p><button type="button" onClick={() => void revokeShareCode()} className="mt-3 text-xs text-red-300 hover:text-red-200">撤销此分享码</button></div>}</div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col p-5"><div className="flex gap-2"><input value={favoriteShareCode} onChange={e => setFavoriteShareCode(e.target.value.trim())} placeholder="输入 8 位收藏分享码" maxLength={43} className="min-w-0 flex-1 rounded-lg border border-netease-border bg-netease-dark px-3 py-2 text-sm" /><button type="button" onClick={() => void previewShareCode()} disabled={favoriteShareLoading || !isFavoriteShareCode(favoriteShareCode)} className="rounded-lg bg-netease-red px-3 text-sm disabled:opacity-50">预览</button></div>{favoriteShareSongs.length > 0 && (() => { const totalPages = Math.max(1, Math.ceil(favoriteShareSongs.length / favoriteSharePageSize)); const pageSongs = favoriteShareSongs.slice((favoriteSharePage - 1) * favoriteSharePageSize, favoriteSharePage * favoriteSharePageSize); const pageKeys = pageSongs.map(songKey); const pageAll = pageKeys.every(key => favoriteShareSelected.has(key)); return <><div className="mt-4 flex items-center justify-between text-xs text-netease-muted"><span>已选 {favoriteShareSelected.size} / {favoriteShareSongs.length} 首</span><button type="button" onClick={() => setFavoriteShareSelected(prev => { const next = new Set(prev); pageKeys.forEach(key => pageAll ? next.delete(key) : next.add(key)); return next; })} className="text-netease-red">{pageAll ? '取消本页全选' : '全选本页'}</button></div><div className="room-modal-scroll mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto">{pageSongs.map(song => { const key = songKey(song); return <label key={key} className="om-result-row flex items-center gap-2 rounded-lg p-2 hover:bg-white/5"><input type="checkbox" checked={favoriteShareSelected.has(key)} onChange={() => setFavoriteShareSelected(prev => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next; })} /><span className="truncate text-sm">{song.name}<span className="text-xs text-netease-muted"> · {song.artist}</span></span></label>; })}</div><div className="mt-3 flex items-center justify-between"><button type="button" disabled={favoriteSharePage <= 1} onClick={() => setFavoriteSharePage(page => page - 1)} className="rounded px-2 py-1 text-xs text-netease-muted disabled:opacity-40">上一页</button><span className="text-xs text-netease-muted">第 {favoriteSharePage} / {totalPages} 页</span><button type="button" disabled={favoriteSharePage >= totalPages} onClick={() => setFavoriteSharePage(page => page + 1)} className="rounded px-2 py-1 text-xs text-netease-muted disabled:opacity-40">下一页</button></div><button type="button" onClick={() => void importShareFavorites()} disabled={!favoriteShareSelected.size} className="mt-3 w-full rounded-lg bg-netease-red py-2 text-sm disabled:opacity-50">导入选中收藏</button></> })()}</div>
            )}
          </div>
        </div>, document.body,
      )}

      {favoritesOpen &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-start justify-center px-2.5 pt-[calc(var(--om-safe-top,env(safe-area-inset-top,0px))+0.5rem)] pb-[calc(var(--om-safe-bottom,env(safe-area-inset-bottom,0px))+1rem)] sm:px-4 sm:pt-16 sm:pb-8">
          <button
            type="button"
            className="absolute inset-0 room-feature-scrim"
            onClick={() => setFavoritesOpen(false)}
            aria-label="关闭收藏"
          />
          <div
            className={`room-modal-panel om-scroll-dialog room-feature-dialog relative z-10 flex max-h-[calc(100dvh-var(--om-safe-top,env(safe-area-inset-top,0px))-var(--om-safe-bottom,env(safe-area-inset-bottom,0px))-1.5rem)] sm:max-h-[min(78vh,700px)] w-full max-w-2xl animate-fade-in flex-col overflow-hidden rounded-[22px] shadow-2xl ${
              immersiveMode ? immersiveGlassModal : 'border border-white/10'
            }`}
          >
            <div
              className={`relative flex flex-shrink-0 flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-4 sm:py-3 ${
                immersiveMode ? immersiveGlassSheetHeader : 'border-b border-netease-border/50'
              }`}
            >
              <div className="flex items-center gap-3 pr-9 sm:pr-0">
                <div
                  className="om-segmented flex-shrink-0"
                  style={{ ['--seg-index' as string]: favoritesTab === 'albums' ? 1 : 0 }}
                >
                  <span aria-hidden="true" className="om-segmented-lens" />
                  <button
                    type="button"
                    onClick={() => setFavoritesTab('songs')}
                    className={`om-segmented-btn rounded-[10px] px-2.5 py-1 text-xs font-medium ${
                      favoritesTab === 'songs' ? 'text-white' : 'text-white/55 hover:text-white/90'
                    }`}
                  >
                    收藏歌曲 ({favorites.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFavoritesTab('albums')}
                    className={`om-segmented-btn rounded-[10px] px-2.5 py-1 text-xs font-medium ${
                      favoritesTab === 'albums' ? 'text-white' : 'text-white/55 hover:text-white/90'
                    }`}
                  >
                    收藏专辑 ({favoriteAlbums.length})
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                {favoritesTab === 'songs' && (
                  <>
                <Tooltip content="分享收藏">
                  <button type="button" onClick={() => { setFavoriteShareMode('create'); setFavoriteShareOpen(true); setFavoriteShareSongs([]); }} className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-netease-muted hover:bg-white/10 hover:text-white sm:gap-1.5 sm:px-2 sm:py-1.5">
                    <Share2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> 分享收藏
                  </button>
                </Tooltip>
                <Tooltip content="导入歌单">
                  <button
                    type="button"
                    onClick={handleImportFavoritesJson}
                    disabled={importingFavorites}
                    className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-netease-muted hover:bg-white/10 hover:text-white disabled:opacity-50 sm:gap-1.5 sm:px-2 sm:py-1.5"
                  >
                    {importingFavorites ? <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-4 sm:w-4" /> : <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
                    {favoritesImportProgress || '导入歌单'}
                  </button>
                </Tooltip>
                <Tooltip content="导出歌单">
                  <button
                    type="button"
                    onClick={handleExportFavoritesJson}
                    disabled={favorites.length === 0 || importingFavorites}
                    className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-netease-muted hover:bg-white/10 hover:text-white disabled:opacity-50 sm:gap-1.5 sm:px-2 sm:py-1.5"
                  >
                    <Upload className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    导出歌单
                  </button>
                </Tooltip>
                {showBulkAddSong && (
                  <Tooltip content="当前页点歌">
                    <button
                      type="button"
                      onClick={() => void handleAddPageFavorites()}
                      disabled={pagedFavorites.length === 0 || addingAllFavorites || importingFavorites}
                      className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs text-netease-red hover:bg-netease-red/10 hover:text-netease-red disabled:opacity-50 sm:gap-1.5 sm:px-2 sm:py-1.5"
                    >
                      {addingAllFavorites ? <Loader2 className="h-3.5 w-3.5 animate-spin sm:h-4 sm:w-4" /> : <ListPlus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
                      一键点歌
                    </button>
                  </Tooltip>
                )}
                  </>
                )}
                <button type="button" onClick={() => setFavoritesOpen(false)} aria-label="关闭" className="om-modal-close absolute right-3 top-2.5 rounded-lg p-1.5 text-netease-muted hover:bg-white/10 hover:text-white sm:static"><X className="h-5 w-5" /></button>
              </div>
            </div>
            {favoritesTab === 'albums' ? (
              <>
                <div className="flex-shrink-0 border-b border-netease-border/50 px-3 py-2 sm:px-4 sm:py-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-netease-muted" />
                    <input
                      type="text"
                      value={favoriteAlbumQuery}
                      onChange={(event) => setFavoriteAlbumQuery(event.target.value)}
                      placeholder="搜索收藏专辑名、歌手..."
                      className="w-full rounded-xl border border-netease-border bg-netease-dark py-1.5 pl-9 pr-3 text-sm text-white placeholder:text-netease-muted/50 focus:border-netease-red/50 focus:outline-none sm:py-2"
                    />
                  </div>
                </div>
                <div ref={favoriteAlbumsScrollRef} className="room-modal-scroll min-h-0 min-w-0 flex-1 overflow-y-auto p-2 sm:p-3">
                  {favoritesLoading ? (
                    <MusicLoading label="正在加载收藏专辑" compact />
                  ) : filteredFavoriteAlbums.length === 0 ? (
                    <div className="py-16 text-center text-sm text-netease-muted">
                      <Disc3 className="mx-auto mb-2 h-8 w-8 opacity-40" />
                      {favoriteAlbums.length === 0
                        ? '暂无收藏专辑，可在搜索栏切换「专辑」搜索并收藏'
                        : '没有匹配的收藏专辑'}
                    </div>
                  ) : (
                    <div
                      className="space-y-1.5 sm:space-y-2"
                      style={favoriteAlbumsVirtual.topSpacerPx > 0 || favoriteAlbumsVirtual.bottomSpacerPx > 0
                        ? { paddingTop: favoriteAlbumsVirtual.topSpacerPx, paddingBottom: favoriteAlbumsVirtual.bottomSpacerPx }
                        : undefined}
                    >
                      {visibleFavoriteAlbums.map((album) => {
                        const cover = album.pic ? resizeCoverUrl(album.pic, 'thumb') : '';
                        const meta = [
                          album.artist,
                          album.publishTime?.slice(0, 10),
                          album.trackCount ? `${album.trackCount} 首` : '',
                        ].filter(Boolean).join(' · ');
                        return (
                          <div
                            key={albumKey(album)}
                            data-tip="双击查看专辑曲目"
                            data-tip-side="bottom"
                            className="om-result-row group flex h-[68px] cursor-pointer items-center gap-2.5 rounded-xl px-2.5 transition-colors hover:bg-white/[0.06] [contain:layout_style_paint] sm:h-[72px] sm:gap-3 sm:px-3"
                            onDoubleClick={() => handleOpenFavoriteAlbum(album)}
                          >
                            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.06]">
                              {cover ? (
                                <img src={cover} alt="" width={48} height={48} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                              ) : (
                                <Disc3 className="h-5 w-5 text-white/35" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="truncate text-sm font-medium text-white">{album.name}</p>
                              <p className="truncate text-xs text-netease-muted">{meta || '未知歌手'}</p>
                            </div>
                            <SourceBadge source={album.source} variant="muted" />
                            <button
                              type="button"
                              data-tip="取消收藏专辑"
                              aria-label={`取消收藏专辑 ${album.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleFavoriteAlbumItem(album);
                              }}
                              className="om-press-sm flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-400 transition-colors hover:bg-rose-500/25"
                            >
                              <Heart className="h-4 w-4 fill-current" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenFavoriteAlbum(album);
                              }}
                              className="om-press-sm flex flex-shrink-0 items-center gap-1 rounded-full bg-netease-red/10 px-2.5 py-1 text-xs font-medium text-netease-red transition-colors hover:bg-netease-red hover:text-white"
                            >
                              <Disc3 className="h-4 w-4" />
                              查看
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
            <>
            <div className="flex-shrink-0 border-b border-netease-border/50 px-3 py-2 sm:px-4 sm:py-2.5">
              <div className="mb-1.5 flex items-center gap-2 overflow-x-auto pb-0.5 sm:mb-2">
                {['全部收藏', '未分类', ...favoriteCategories].map((category) => (
                  <div key={category} className="flex flex-shrink-0 items-center rounded-lg bg-white/5">
                    <button
                      type="button"
                      onClick={() => { setActiveFavoriteCategory(category); setFavoritePage(1); }}
                      aria-pressed={activeFavoriteCategory === category}
                      className={`rounded-lg px-2.5 py-1 text-xs transition-colors ${activeFavoriteCategory === category ? 'bg-netease-red text-white' : 'text-netease-muted hover:bg-white/10 hover:text-white'}`}
                    >
                      {category}
                    </button>
                    {activeFavoriteCategory === category && favoriteCategories.includes(category) && (
                      <>
                        <Tooltip content="修改分类名称">
                          <button
                            type="button"
                            onClick={() => {
                              setRenameFavoriteCategoryTarget(category);
                              setRenameFavoriteCategoryName(category);
                            }}
                            className="px-1.5 py-1 text-netease-muted transition-colors hover:bg-white/10 hover:text-white"
                            aria-label={`修改分类 ${category} 名称`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </Tooltip>
                        <Tooltip content="删除分类">
                          <button
                            type="button"
                            onClick={() => setDeleteFavoriteCategoryTarget(category)}
                            className="rounded-r-lg px-1.5 py-1 text-netease-muted transition-colors hover:bg-rose-400/15 hover:text-rose-200"
                            aria-label={`删除分类 ${category}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </Tooltip>
                      </>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => setNewFavoriteCategoryOpen(true)} className="flex flex-shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-netease-muted hover:bg-white/10 hover:text-white">
                  <Plus className="h-3.5 w-3.5" /> 新建分类
                </button>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-netease-muted" />
                <input
                  type="text"
                  value={favoriteQuery}
                  onChange={(event) => setFavoriteQuery(event.target.value)}
                  placeholder="搜索收藏歌名、歌手..."
                  className="w-full rounded-xl border border-netease-border bg-netease-dark py-1.5 pl-9 pr-24 text-sm text-white placeholder:text-netease-muted/50 focus:border-netease-red/50 focus:outline-none sm:py-2 sm:pr-28"
                />
                <button
                  type="button"
                  onClick={() => setFavoriteDuplicatePickerOpen(true)}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs ${favoriteDuplicateMode === 'none' ? 'text-netease-muted hover:bg-white/10 hover:text-white' : 'bg-netease-red/15 text-netease-red'}`}
                >
                  {favoriteDuplicateMode === 'none' ? '重复筛选' : favoriteDuplicateMode === 'name' ? '同名跨平台' : '同名同歌手'}
                </button>
              </div>
            </div>
            <div ref={favoritesScrollRef} className="room-modal-scroll min-h-0 min-w-0 flex-1 overflow-y-auto p-2 sm:p-3">
              {favoritesLoading ? (
                <MusicLoading label="正在加载收藏歌曲" compact />
              ) : filteredFavorites.length === 0 ? (
                <div className="py-16 text-center text-sm text-netease-muted">
                  <Heart className="mx-auto mb-2 h-8 w-8 opacity-40" />
                  {favorites.length === 0 ? '暂无收藏歌曲' : favoriteDuplicateMode !== 'none' ? '没有符合当前条件的跨平台重复歌曲' : '没有匹配的收藏歌曲'}
                </div>
              ) : (
                <div
                  className="space-y-1.5 sm:space-y-2"
                  style={favoritesVirtual.topSpacerPx > 0 || favoritesVirtual.bottomSpacerPx > 0
                    ? { paddingTop: favoritesVirtual.topSpacerPx, paddingBottom: favoritesVirtual.bottomSpacerPx }
                    : undefined}
                >
                  {visiblePagedFavorites.map((song, idx) => {
                    const key = songKey(song);
                    return <SongResultRow
                      key={key}
                      song={song as SearchResult}
                      addingId={addingId}
                      alwaysShowActions
                      inQueue={queueKeys.has(key)}
                      played={playedKeys.has(key)}
                      favorited
                      glassRow={immersiveMode}
                      lazyCover={favoritesVirtual.startIndex + idx >= 16}
                      previewOwner="favorites"
                      onAdd={handleAdd}
                      onRemove={handleRemoveFromSearch}
                      cancelDisabledReason={queueKeys.has(key) && !cancelableQueueKeys.has(key)
                        ? currentSongKey === key ? '正在播放的歌曲不能取消' : '只能取消自己点的歌'
                        : undefined}
                      onAddNext={canControlPlayback || room?.memberJumpEnabled ? handleAddNext : undefined}
                      onShare={handleShareSongToChat}
                      onArtistClick={handleArtistClick}
                      onToggleFavorite={toggleFavorite}
                      onUnfavoriteSong={handleUnfavoriteSong}
                      favoriteCategory={String(song.category || '')}
                      favoriteCategories={favoriteCategories}
                      updatingFavoriteCategory={updatingFavoriteCategoryId === key}
                      onChangeFavoriteCategory={handleChangeFavoriteCategory}
                    />;
                  })}
                </div>
              )}
            </div>
            {!favoritesLoading && filteredFavorites.length > 0 && (
              <div
                className={`flex-shrink-0 px-4 py-2.5 ${
                  immersiveMode ? immersiveGlassListFooter : 'border-t border-white/[0.06]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PageSizeSelect
                      value={favoritePageSize}
                      options={FAVORITES_PAGE_SIZE_OPTIONS}
                      onChange={setFavoritePageSize}
                    />
                    <span className="text-[11px] tabular-nums text-white/42">
                      共 {filteredFavorites.length} 首
                    </span>
                  </div>
                  <PageNumberPagination
                    page={favoritePage}
                    totalPages={favoriteTotalPages}
                    scrollRef={favoritesScrollRef}
                    onPageChange={setFavoritePage}
                  />
                </div>
              </div>
            )}
            </>
            )}
          </div>
        </div>,
          document.body,
        )}

      {(room.current || room.randomLoading || room.randomError) && !(pureMode && purePlayerHidden) && !immersiveMode ? (
        <MiniPlayer onExpand={handleOpenPlayer} barClassName={ambientGlassClass} />
      ) : (
        !immersiveMode && !(pureMode && purePlayerHidden) && (
          <div
            data-guide="room-player"
            className="pointer-events-none fixed bottom-0 left-0 right-0 z-40 h-[4.75rem] opacity-0 pb-[var(--om-safe-bottom,env(safe-area-inset-bottom,0px))]"
            aria-hidden
          >
            <div
              data-guide="room-report"
              className="absolute bottom-[calc(0.75rem+var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))] right-3 h-9 w-9 sm:right-5"
            />
          </div>
        )
      )}

      {pureMode && isLgUp && (
        <Suspense fallback={null}>
          <PureModeChatDock />
        </Suspense>
      )}
      </div>

      {clearQueueConfirmOpen && (
        <ConfirmModal
          title="清空列表"
          message="确定清空播放队列中的待播歌曲吗？正在播放的曲目不会停止。"
          confirmLabel="清空"
          confirmVariant="danger"
          loading={clearingQueue}
          onConfirm={() => void handleClearQueue()}
          onCancel={() => setClearQueueConfirmOpen(false)}
        />
      )}

      {unfinishedSongsPrompt && unfinishedSongsPrompt.count > 0 && createPortal(
        <div className="pointer-events-auto fixed inset-0 z-[105] flex items-center justify-center p-4" {...modalEventBoundary}>
          <div className="pointer-events-auto absolute inset-0 room-feature-scrim" aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unfinished-songs-dialog-title"
            className="room-feature-dialog relative w-full max-w-md rounded-2xl border border-white/10 p-6 shadow-2xl animate-fade-in"
          >
            <h2 id="unfinished-songs-dialog-title" className="text-lg font-semibold text-white">
              恢复上次未播完歌曲
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-white/75">
              检测到上次销毁的房间
              {unfinishedSongsPrompt.roomName ? `「${unfinishedSongsPrompt.roomName}」` : ''}
              还有 <span className="font-semibold text-amber-300 tabular-nums">{unfinishedSongsPrompt.count}</span> 首未播完歌曲，是否重新加入当前播放队列？
            </p>
            {unfinishedSongsPrompt.preview.length > 0 && (
              <ul className="mt-4 max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs text-white/80">
                {unfinishedSongsPrompt.preview.map((song, idx) => (
                  <li key={`${song.source}:${song.id}:${idx}`} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-white/90">{song.name}</span>
                    {song.artist && (
                      <span className="max-w-[42%] flex-shrink-0 truncate text-white/50">{song.artist}</span>
                    )}
                  </li>
                ))}
                {unfinishedSongsPrompt.count > unfinishedSongsPrompt.preview.length && (
                  <li className="pt-0.5 text-[11px] text-white/45">
                    等共 {unfinishedSongsPrompt.count} 首歌曲
                  </li>
                )}
              </ul>
            )}
            <p className="mt-3 text-xs text-white/50">
              选择「不恢复并清除」将立即清除该缓存，之后不再提示。
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(unfinishedSongsBusy)}
                onClick={() => void handleClearUnfinishedSongs()}
                className="om-press-sm rounded-xl border border-white/10 px-4 py-2 text-sm text-white/75 transition-colors hover:bg-white/10 disabled:opacity-40"
              >
                {unfinishedSongsBusy === 'clear' ? '清除中…' : '不恢复并清除'}
              </button>
              <button
                type="button"
                disabled={Boolean(unfinishedSongsBusy)}
                onClick={() => void handleRestoreUnfinishedSongs()}
                className="om-press-sm rounded-xl bg-amber-500 px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-amber-400 disabled:opacity-40"
              >
                {unfinishedSongsBusy === 'restore' ? '恢复中…' : '恢复到队列'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {recommendDrawerOpen &&
        createPortal(
          <Suspense fallback={null}>
            <RecommendedPlaylistsDrawer
              open={recommendDrawerOpen}
              immersive={immersiveMode}
              onClose={() => setRecommendDrawerOpen(false)}
              onSelectPlaylist={handleRecommendPlaylistSelect}
            />
          </Suspense>,
          document.body,
        )}

      {neteaseEnabled && djRadioDrawerOpen &&
        createPortal(
          <Suspense fallback={null}>
            <DjRadioDrawer
              open={djRadioDrawerOpen}
              immersive={immersiveMode}
              onClose={() => setDjRadioDrawerOpen(false)}
              onSelectRadio={handleDjRadioSelect}
            />
          </Suspense>,
          document.body,
        )}

      {accountLibraryOpen &&
        createPortal(
          <Suspense fallback={null}>
            <AccountMusicLibraryDrawer
              open={accountLibraryOpen}
              immersive={immersiveMode}
              roomId={roomId}
              isOwner={isOwner}
              accounts={effectivePersonalMusicAccounts}
              enabledPlatforms={enabledFmSources}
              initialPlatform={accountLibraryInitialPlatform}
              addingId={addingId}
              addingPage={addingPage}
              queueKeys={queueKeys}
              cancelableQueueKeys={cancelableQueueKeys}
              currentSongKey={currentSongKey}
              playedKeys={playedKeys}
              favoriteKeys={favoriteIds}
              onClose={handleCloseAccountLibrary}
              onOpenBindSettings={enabledFmSources.length > 0 ? handleOpenBindAccountSettings : undefined}
              onAccountsInvalidated={handleAccountLibraryInvalidated}
              onAdd={handleAdd}
              onRemove={handleRemoveFromSearch}
              onAddNext={canControlPlayback || room?.memberJumpEnabled ? handleAddNext : undefined}
              onBulkAddSongs={handleAddMany}
              onShare={handleShareSongToChat}
              onArtistClick={handleArtistClick}
              onToggleFavorite={toggleFavorite}
            />
          </Suspense>,
          document.body,
        )}

      {downloadModalOpen &&
        createPortal(
          <Suspense fallback={null}>
            <ClientDownloadModal open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} />
          </Suspense>,
          document.body,
        )}

      {showPlayer && room.current && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-[#09090b]/92 backdrop-blur-md">
              <MusicLoading label="正在展开歌词页" compact />
              <button
                type="button"
                onClick={handleClosePlayer}
                className="rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs text-white/75 transition-colors hover:bg-white/10 hover:text-white"
              >
                返回房间
              </button>
            </div>
          }
        >
          <PlayerPage onClose={handleClosePlayer} />
        </Suspense>
      )}

      {renameOpen && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setRenameOpen(false)} aria-label="关闭" />
          <div className="room-feature-dialog relative w-full max-w-sm rounded-2xl border border-white/10 shadow-2xl p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">修改房间名</h2>
              <button type="button" onClick={() => setRenameOpen(false)} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
            </div>
            <input
              type="text"
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              maxLength={20}
              placeholder="房间名称"
              className="w-full bg-netease-dark border border-netease-border rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-netease-muted/50 focus:outline-none focus:border-netease-red/50 mb-5"
              onKeyDown={(e) => e.key === 'Enter' && void handleRenameRoom()}
            />
            <button
              type="button"
              onClick={() => void handleRenameRoom()}
              disabled={renameSaving || !renameDraft.trim()}
              className="w-full flex items-center justify-center gap-2 bg-netease-red hover:bg-netease-red/85 disabled:opacity-50 text-white font-medium py-3 rounded-xl transition-colors"
            >
              {renameSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
              保存
            </button>
          </div>
        </div>,
        document.body,
      )}

      {favoriteDuplicatePickerOpen && createPortal(
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setFavoriteDuplicatePickerOpen(false)} aria-label="关闭重复筛选" />
          <div role="dialog" aria-modal="true" aria-labelledby="favorite-duplicate-title" className="room-feature-dialog relative z-10 w-full max-w-sm rounded-2xl border border-white/15 p-5 text-white shadow-2xl">
            <div className="mb-2 flex items-center justify-between">
              <h2 id="favorite-duplicate-title" className="text-sm font-medium text-white">跨平台重复歌曲筛选</h2>
              <button type="button" onClick={() => setFavoriteDuplicatePickerOpen(false)} aria-label="关闭"><X className="h-5 w-5 text-netease-muted" /></button>
            </div>
            <p className="mb-4 text-xs leading-5 text-netease-muted">从全部收藏中找出至少存在于两个平台的歌曲，按组展示供你查看，不会自动取消收藏</p>
            <div className="space-y-2">
              {([
                { value: 'name', label: '歌曲名称', description: '名称相同即视为重复，可能包含不同歌手的翻唱' },
                { value: 'nameArtist', label: '歌曲 + 歌手', description: '歌曲名称与歌手都相同时才视为重复' },
                { value: 'none', label: '显示全部歌曲', description: '关闭重复筛选' },
              ] as const).map(option => (
                <button
                  key={option.value}
                  type="button"
                  autoFocus={favoriteDuplicateMode === option.value}
                  onClick={() => { setFavoriteDuplicateMode(option.value); setFavoritePage(1); setFavoriteDuplicatePickerOpen(false); }}
                  aria-pressed={favoriteDuplicateMode === option.value}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${favoriteDuplicateMode === option.value ? 'border-netease-red/50 bg-netease-red/10' : 'border-white/10 hover:bg-white/5'}`}
                >
                  <span className="block text-sm">{option.label}</span>
                  <span className="mt-1 block text-xs text-netease-muted">{option.description}</span>
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {deleteFavoriteCategoryTarget && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
          <button type="button" className="absolute inset-0 room-feature-scrim" disabled={Boolean(deletingFavoriteCategory)} onClick={() => setDeleteFavoriteCategoryTarget(null)} aria-label="关闭删除分类" />
          <div role="dialog" aria-modal="true" aria-labelledby="delete-favorite-category-title" className="room-feature-dialog relative w-full max-w-sm rounded-2xl border border-white/10 p-5 shadow-2xl">
            <h2 id="delete-favorite-category-title" className="text-sm font-medium text-white">删除分类「{deleteFavoriteCategoryTarget}」</h2>
            <p className="mt-2 text-xs leading-5 text-netease-muted">请选择如何处理分类中的歌曲，同时取消收藏后无法撤销</p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                autoFocus
                disabled={Boolean(deletingFavoriteCategory)}
                onClick={() => void handleDeleteFavoriteCategory(deleteFavoriteCategoryTarget, true)}
                className="w-full rounded-xl border border-white/10 px-3 py-3 text-sm hover:bg-white/5 disabled:opacity-50"
              >
                {deletingFavoriteCategory ? '正在处理…' : '保留歌曲并移入未分类'}
              </button>
              <button
                type="button"
                disabled={Boolean(deletingFavoriteCategory)}
                onClick={() => void handleDeleteFavoriteCategory(deleteFavoriteCategoryTarget, false)}
                className="w-full rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-3 text-sm text-rose-200 hover:bg-rose-400/20 disabled:opacity-50"
              >
                同时取消其中歌曲收藏
              </button>
              <button type="button" disabled={Boolean(deletingFavoriteCategory)} onClick={() => setDeleteFavoriteCategoryTarget(null)} className="w-full rounded-lg py-2 text-sm text-netease-muted hover:bg-white/5 disabled:opacity-50">取消</button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {renameFavoriteCategoryTarget && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center px-4">
          <button
            type="button"
            className="absolute inset-0 room-feature-scrim"
            disabled={renamingFavoriteCategory}
            onClick={() => {
              setRenameFavoriteCategoryTarget(null);
              setRenameFavoriteCategoryName('');
            }}
            aria-label="关闭修改分类名称"
          />
          <div role="dialog" aria-modal="true" aria-labelledby="rename-favorite-category-title" className="room-feature-dialog relative z-10 w-full max-w-sm rounded-2xl border border-white/10 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 id="rename-favorite-category-title" className="text-sm font-medium text-white">修改分类名称</h2>
              <button
                type="button"
                disabled={renamingFavoriteCategory}
                onClick={() => {
                  setRenameFavoriteCategoryTarget(null);
                  setRenameFavoriteCategoryName('');
                }}
                aria-label="关闭"
              >
                <X className="h-5 w-5 text-netease-muted" />
              </button>
            </div>
            <input
              autoFocus
              value={renameFavoriteCategoryName}
              disabled={renamingFavoriteCategory}
              aria-label="新的分类名称"
              onChange={(event) => setRenameFavoriteCategoryName(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleRenameFavoriteCategory();
                }
                if (event.key === 'Escape' && !renamingFavoriteCategory) {
                  setRenameFavoriteCategoryTarget(null);
                  setRenameFavoriteCategoryName('');
                }
              }}
              maxLength={30}
              placeholder="输入新的分类名称"
              className="w-full rounded-xl border border-netease-border bg-netease-dark px-3 py-2.5 text-sm text-white placeholder:text-netease-muted/50 focus:border-netease-red/50 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={renamingFavoriteCategory}
                onClick={() => {
                  setRenameFavoriteCategoryTarget(null);
                  setRenameFavoriteCategoryName('');
                }}
                className="rounded-lg px-3 py-2 text-sm text-netease-muted hover:bg-white/10 disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleRenameFavoriteCategory()}
                disabled={!renameFavoriteCategoryName.trim() || renamingFavoriteCategory}
                className="rounded-lg bg-netease-red px-3 py-2 text-sm text-white disabled:opacity-50"
              >
                {renamingFavoriteCategory ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {newFavoriteCategoryOpen && createPortal(
        <div className="fixed inset-0 z-[110] flex items-center justify-center px-4">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setNewFavoriteCategoryOpen(false)} aria-label="关闭新建分类" />
          <div className="room-feature-dialog relative z-10 w-full max-w-sm rounded-2xl border border-white/10 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-medium text-white">新建收藏分类</h2><button type="button" onClick={() => setNewFavoriteCategoryOpen(false)} aria-label="关闭"><X className="h-5 w-5 text-netease-muted" /></button></div>
            <input autoFocus value={newFavoriteCategoryName} onChange={(event) => setNewFavoriteCategoryName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void handleCreateFavoriteCategory(); }} maxLength={30} placeholder="输入分类名称" className="w-full rounded-xl border border-netease-border bg-netease-dark px-3 py-2.5 text-sm text-white placeholder:text-netease-muted/50 focus:border-netease-red/50 focus:outline-none" />
            <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setNewFavoriteCategoryOpen(false)} className="rounded-lg px-3 py-2 text-sm text-netease-muted hover:bg-white/10">取消</button><button type="button" onClick={() => void handleCreateFavoriteCategory()} disabled={!newFavoriteCategoryName.trim() || creatingFavoriteCategory} className="rounded-lg bg-netease-red px-3 py-2 text-sm text-white disabled:opacity-50">{creatingFavoriteCategory ? '创建中...' : '创建'}</button></div>
          </div>
        </div>,
        document.body,
      )}

      {coverOpen && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setCoverOpen(false)} aria-label="关闭" />
          <div className="room-feature-dialog relative w-full max-w-sm rounded-2xl border border-white/10 shadow-2xl p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">房间封面</h2>
              <button type="button" onClick={() => setCoverOpen(false)} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
            </div>
            <p className="mb-4 text-xs text-netease-muted">
              自定义后房间与首页封面将固定显示，不再跟随当前歌曲变更。取消自定义后恢复跟随歌曲封面。
            </p>
            <input
              ref={coverFileInputRef}
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              onChange={(event) => {
                void handleCoverFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <div className="flex items-center gap-4">
              <div className="flex h-20 w-20 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white/5">
                {coverDraft ? (
                  <img src={coverDraft} alt="封面预览" className="h-full w-full object-cover" />
                ) : headerCoverSong && !room?.customCoverUrl ? (
                  <SongCover
                    song={headerCoverSong}
                    size="thumb"
                    className="h-full w-full object-cover opacity-70"
                  />
                ) : (
                  <ImagePlus className="h-7 w-7 text-white/40" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => coverFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-netease-border/60 px-3 py-1.5 text-sm text-white hover:bg-white/10 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  选择图片
                </button>
                <p className="mt-2 text-[11px] text-netease-muted">支持 JPG / PNG，裁剪为正方形，几乎不压缩以保清晰</p>
              </div>
            </div>
            {coverError && <p className="mt-3 text-xs text-netease-red">{coverError}</p>}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              {room?.customCoverUrl ? (
                <button
                  type="button"
                  onClick={() => void handleClearCustomCover()}
                  disabled={coverSaving}
                  className="mr-auto rounded-lg px-3 py-2 text-sm text-netease-muted transition-colors hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50"
                >
                  取消自定义
                </button>
              ) : coverDraft ? (
                <button
                  type="button"
                  onClick={() => { setCoverDraft(''); setCoverError(''); }}
                  disabled={coverSaving}
                  className="mr-auto rounded-lg px-3 py-2 text-sm text-netease-muted transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                >
                  清除选择
                </button>
              ) : (
                <span className="mr-auto" />
              )}
              <button
                type="button"
                onClick={() => setCoverOpen(false)}
                className="rounded-lg px-4 py-2 text-sm text-netease-muted hover:bg-white/10 hover:text-white transition-colors"
              >
                关闭
              </button>
              <button
                type="button"
                onClick={() => void handleSaveCustomCover()}
                disabled={coverSaving || coverDraft.trim() === (room?.customCoverUrl || '').trim() || !coverDraft.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-netease-red px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-netease-red/85 disabled:opacity-40"
              >
                {coverSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                保存封面
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {leaveRoomConfirmOpen && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="leave-room-confirm-title">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setLeaveRoomConfirmOpen(false)} aria-label="取消退出房间" />
          <div className="room-feature-dialog relative w-full max-w-sm rounded-2xl border border-white/10 shadow-2xl p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
                  <LogOut className="w-4 h-4" />
                </div>
                <h2 id="leave-room-confirm-title" className="text-base font-semibold text-white">确认退出房间？</h2>
              </div>
              <button
                type="button"
                onClick={() => setLeaveRoomConfirmOpen(false)}
                className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="关闭"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm leading-relaxed text-white/65 mb-5">
              退出后将停止当前房间的同步播放并返回首页，未确认不会离开房间。
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLeaveRoomConfirmOpen(false)}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white transition-colors"
              >
                留在此房间
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeaveRoomConfirmOpen(false);
                  leaveRoom();
                  navigate('/');
                }}
                className="rounded-xl bg-netease-red px-4 py-2 text-sm font-medium text-white hover:bg-netease-red/85 transition-colors"
              >
                确认退出
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {lockOpen && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button type="button" className="absolute inset-0 room-feature-scrim" onClick={() => setLockOpen(false)} aria-label="关闭" />
          <div className="room-feature-dialog relative w-full max-w-sm rounded-2xl border border-white/10 shadow-2xl p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">房间上锁</h2>
              <button type="button" onClick={() => setLockOpen(false)} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10"><X className="w-5 h-5" /></button>
            </div>
            {room.isLocked ? (
              <div className="space-y-4">
                <p className="text-sm text-white/70">
                  房间当前已上锁{room.hasPassword ? '（他人需密码，创建者免密）' : '（他人无法进入，创建者免密）'}。
                </p>
                <button
                  type="button"
                  onClick={() => void handleUnlockRoom()}
                  disabled={lockSaving}
                  className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-medium py-3 rounded-xl transition-colors"
                >
                  {lockSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <LockOpen className="w-5 h-5" />}
                  解锁房间
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-white/70">上锁后其他人需密码（或无法进入）。你作为创建者始终可免密进入。</p>
                <label className="block text-xs text-white/50 mb-1.5">进入密码（可选，至少 4 位）</label>
                <input
                  type="text"
                  inputMode="text"
                  name="om-room-gate-lock"
                  value={lockPassword}
                  onChange={(e) => setLockPassword(e.target.value)}
                  maxLength={32}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  data-1p-ignore
                  data-lpignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  placeholder="留空则仅创建者可进入"
                  className="om-secret-input w-full bg-netease-dark border border-netease-border rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-netease-muted/50 focus:outline-none focus:border-netease-red/50"
                />
                <button
                  type="button"
                  onClick={() => void handleLockRoom()}
                  disabled={lockSaving}
                  className="w-full flex items-center justify-center gap-2 bg-netease-red hover:bg-netease-red/85 disabled:opacity-50 text-white font-medium py-3 rounded-xl transition-colors"
                >
                  {lockSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Lock className="w-5 h-5" />}
                  确认上锁
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}

      {!immersiveMode && (
        <UserGuideTour
          scope="room"
          paused={
            announcementPopupOpen
            || settingsOpen
            || qualityOpen
            || memberOpen
            || playlistImportOpen
            || recommendDrawerOpen
            || djRadioDrawerOpen
            || accountLibraryOpen
            || favoritesOpen
            || songHistoryOpen
            || listeningCardOpen
            || Boolean(immersiveTransition)
          }
          delayMs={900}
        />
      )}

    </div>
    </Suspense>
  );

}
