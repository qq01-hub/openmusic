import dns from 'node:dns';
import { DeviceProofError, loginDeviceKey, normalizeDeviceKey } from './deviceProof.js';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // ignore
}
import { buildDeviceMismatchAuditDetail } from './deviceMismatch.js';
import { verifyAccountDeviceRequest, bindAccountDeviceKey } from './accountAuth.js';
import { createOAuthFailureReporter, oauthFailureDetails } from './oauthProvider.js';
import {
  OAUTH_CLIENT_SCHEME,
  buildClientOAuthCallbackUrl,
  consumeClientOAuthHandoff,
  consumeClientOAuthState,
  isNativeOAuthClient,
  isValidOpaqueOAuthToken,
  issueClientOAuthHandoff,
  normalizeOAuthClientType,
  renderClientOAuthHandoffPage,
  saveClientOAuthState,
} from './clientOAuthHandoff.js';
import {
  buildUnfinishedSongsOwnerKeys,
  clearUnfinishedSongsForOwner,
  clearUnfinishedSongsIfMatches,
  getUnfinishedSongsForOwner,
  migrateUnfinishedSongsForOwner,
  replaceUnfinishedSongsForOwner,
  summarizeUnfinishedSongs,
} from './roomUnfinishedSongs.js';
import { createRiskChallengeBus } from './riskChallengeBus.js';
import { createRedisMaintenance } from './redisMaintenance.js';
import { evalRedisScript } from './redisScripts.js';
import { createProxyTrust, observeProxyHeaders } from './trustedProxy.js';
import { createTurnstileVerifier } from './turnstile.js';
import { publicHumanChallengeState } from './riskHumanChallenge.js';
import './loadEnv.js';
import { resizeCoverForThumb, resizeNeteaseCoverForProxy, stripNeteaseParam } from './coverUrl.js';
import {
  isAllowedMediaHostname,
  isBlockedMediaHostname,
  serveUpstreamMedia,
  warmSharedUpstreamMedia,
} from './mediaProxy.js';
import { formatMetingFetchError } from './metingFetch.js';
import { fetchMeting } from './metingFetch.js';
import {
  fetchMetingApi,
  isMetingApiHostname,
  isMultiStepMetingQuality,
  isNonRetryableUpstreamError,
  resolveMetingRequestTimeoutMs,
  getMetingUpstreamBases,
  isConfiguredMetingUrl,
  getMetingUpstreamStatus,
  startMetingHealthProbe,
  runWithMetingRequestContext,
  registerMetingRoomResolver,
  buildMetingAuthHeaders,
} from './metingUpstream.js';
import { fetchCustomMusicApi, hasCustomMusicApi, getCustomMusicApiStatus } from './customMusicApi.js';
import { createMetingResponseCache } from './metingCache.js';
import { filterSongPayloadByArtist } from './songArtistFilter.js';
import {
  contributeMusicAccount,
  revokeMusicContribution,
  bindRoomMusicAccount,
  preparePersonalMusicAccount,
  fetchRoomMusicAccounts,
  fetchRoomMusicAccountCredentials,
  fetchMusicContributions,
  fetchMetingUserProfile,
  fetchMetingUserPlaylists,
  fetchMetingUserPlaylistTracks,
  fetchMetingUserCloud,
  syncMetingUserFavorite,
  normalizePersonalLibraryProfile,
  getMetingQualityCapabilities,
  hasMetingVipAccount,
  setRoomMusicAccountShared,
  unbindRoomMusicAccount,
} from './metingAdmin.js';
import {
  createManagedMusicQrSession,
  checkManagedMusicQrSession,
  completeManagedQishuiVerification,
  fetchManagedQishuiVerificationAsset,
  getManagedMusicQrCredential,
  releaseManagedMusicQrCredential,
  finalizeManagedMusicQrCredential,
  requestManagedQishuiVerification,
  startManagedQishuiVerification,
} from './musicQrSessions.js';
import { hasRoomCredentialEncryptionKey } from './roomCredentialCrypto.js';
import {
  claimWechatLoginProof,
  mountWechatFileHelperProxy,
  verifyWechatLoginProof,
  WECHAT_LOGIN_PROOF_COOKIE,
} from './wechatFileHelperProxy.js';
import {
  WECHAT_UIN_CONFLICT,
  createWechatUinStore,
} from './wechatUinAuth.js';
import { mountAdminApi, appendAdminAudit } from './adminApi.js';
import { initAdminCredentials } from './adminCredentials.js';
import { riskControl, RiskControlError } from './riskControl.js';
import { createAccountAccessMiddleware, isContinuationMediaRangeRequest, isMediaProxyCoverRequest } from './accountAccess.js';
import { createAnonymousAccess } from './anonymousAccess.js';
import { createAccountRequestGuard, createAccountSocketOriginGuard } from './accountRequest.js';
import { ACCOUNT_REFRESH_COOKIE, AccountTokenError, accountTokenSessionId } from './accountTokens.js';
import { createWechatAccountLogin, WechatAccountLoginError, WECHAT_ACCOUNT_LOGIN_COOKIE, WECHAT_ACCOUNT_LOGIN_TTL_SEC } from './wechatAccountLogin.js';
import { getAdminEntryPath } from './adminConfig.js';
import { isSetupRequired, mountSetupApi } from './setupApi.js';
import {
  buildHttpLinkHeader,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublicSiteSeo,
  buildRobotsTxt,
  buildSitemapXml,
  isIndexableSeoPath,
  resolveSiteOrigin,
  sanitizeIndexNowKey,
} from './seoFiles.js';
import { patchClientIndexHtml, readClientIndexHtml, syncClientSeoStaticFiles } from './seoIndexHtml.js';
import { getChangelogReleases } from './changelogService.js';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual, createCipheriv, createDecipheriv } from 'crypto';
import { normalizeClientIp, toIpBucket } from './clientIp.js';
import {
  GUEST_ACTIVE_BINDING_TTL_SEC,
  GUEST_INITIAL_BINDING_TTL_SEC,
  collectDeviceIdsForUser,
  getUserIdForDevice,
  isAccessBanned,
  linkDeviceToUser,
  sanitizeDeviceId,
  unlinkAllDevicesForUser,
  unlinkDevice,
} from './deviceIdentity.js';
import { GUEST_CLIENT_NETWORK_BINDING_TTL_SEC, resolveBoundClientNetwork } from './clientIpBinding.js';
import { shouldIssueGuestHandoff, shouldMigrateFavorites, shouldRefreshRoomIdentity } from './sessionIdentity.js';
import {
  createRoom,
  getRoomPublic,
  getRoomCustomCoverAsset,
  getRoom,
  listRooms,
  findRandomMatchRoom,
  listRoomsForAdmin,
  findIdleOwnedRoom,
  reuseIdleOwnedRoom,
  countOwnedRooms,
  listRoomIds,
  flushAllPendingRoomPersists,
  verifyRoomPassword,
  roomExists,
  initRooms,
  isRedisEnabled,
  addUser,
  removeUser,
  renameUser,
  setUserAvatar,
  renameRoom,
  setRoomLock,
  setRoomMemberTier,
  removeRoomMemberTier,
  setRoomMemberSettings,
  setRoomAdminSelfManageMemberTier,
  postMemberWelcomeMessage,
  setRoomJoinNotice,
  setRoomAiSettings,
  setRoomMaxAdmins,
  setRoomPlaybackRate,
  adjustRoomLyrics,
  postJoinNoticeMessage,
  shouldMuteJoinAnnouncements,
  wasKnownRoomUser,
  setRoomFmMode,
  setRoomPlayMode,
  setRoomArtistShuffle,
  setRoomMusicAccountsCache,
  patchRoomMusicAccountCache,
  mergeSharedMusicAccount,
  mergeRoomMusicAccountsWithUpstream,
  getRoomMusicAccountCookie,
  getRoomCloudTrackOwner,
  getRoomHistoryCloudTrackOwner,
  getRoomTrackCloudContext,
  markActiveRoomTrackAsCloud,
  setRoomAnnouncement,
  setRoomCustomCover,
  setChatHistoryVisibleOnJoin,
  setChatShowAvatars,
  setRoomHideIpLocation,
  setSongRequestEnabled,
  banRoomSong,
  unbanRoomSong,
  addRoomForbiddenWord,
  removeRoomForbiddenWord,
  setChatMute,
  clearChatHistory,
  addToQueue,
  removeFromQueue,
  clearQueue,
  skipSong,
  finishCurrentSong,
  ensurePlayback,
  retryStuckRandomLoading,
  markRandomLoading,
  setPlaying,
  seekTo,
  getRoomInternal,
  adminDestroyRoom,
  assertOwnerCanDestroyRoom,
  clearRoomUnfinishedSongsPrompt,
  appendRoomSystemMessage,
  buildPlaybackState,
  buildQueueSnapshot,
  setSharedPlaybackMedia,
  requestJump,
  reorderQueue,
  shuffleQueue,
  toggleQueueLike,
  toggleCurrentDislike,
  inspectRoomFavoriteInteraction,
  canUserAccessRoomHighlights,
  approveJump,
  rejectJump,
  requestSkip,
  approveSkip,
  rejectSkip,
  addChatMessage,
  shareSongToChat,
  postBotChatMessage,
  recallChatMessage,
  toggleChatReaction,
  getChatHistoryForUser,
  getSongHistory,
  INITIAL_CHAT_LIMIT,
  advancePlaybackIfEnded,
  getPlaybackTime,
  canUserMutate,
  kickUser,
  transferOwner,
  recoverRoomOwner,
  setRoomAdmin,
  reportTrackDuration,
  setOnRoomPrefetchReady,
  setOnRoomStructureChanged,
  setRoomPlaylistRoaming,
  serializeRoomForViewer,
  prepareRoomBroadcast,
  roomUpdateForViewer,
  setRoomOwnerAccountId,
  claimRoomsForAccountIdentity,
  prepareRoomPresence,
  roomPresenceForViewer,
  findUserRoomPresence,
  requestRoomPermanent,
  cancelRoomPermanentRequest,
  getRoomAiSnapshot,
  skipSongOnBehalfOfUser,
  requestSkipOnBehalfOfUser,
  registerCloudPlaybackCredentialResolver,
} from './roomManager.js';
import {
  listPendingPermanentNoticesForUser,
  ackPermanentDecisionNotice,
} from './permanentApplication.js';
import { importNeteasePlaylist, importQqPlaylist, importKugouPlaylist, importQishuiPlaylist, fetchNeteasePlaylistMetas } from './playlistImport.js';
import { searchAlbums, importAlbum, platformToMusicSource } from './albumService.js';
import { resolveSongShareLink } from './songShareLink.js';
import { fetchNeteaseHotToplist } from './neteaseToplist.js';
import { createNeteasePlaylistSearchHandler } from './neteasePlaylistSearch.js';
import { getHotSongs } from './songHotRank.js';
import { listRoomHighlights } from './roomHighlights.js';
import {
  clearSocketListening,
  flushListeningStats,
  getRoomListeningCardStats,
  recordListeningHeartbeat,
  recordUserSongRequest,
  sampleListeningTick,
} from './listeningStats.js';
import { fetchMusicSuggestions } from './musicSuggestions.js';
import { normalizeMetingFailure } from './metingError.js';
import { hasRedisEnvConfig, createFavoriteShare, revokeFavoriteShare, importFavoriteShare, importFavoriteSongs, importFavoriteCategories, importFavoriteAlbums, listFavoriteSongs, listFavoriteCategories, listFavoriteAlbums, createFavoriteCategory, renameFavoriteCategory, deleteFavoriteCategory, previewFavoriteShare, setFavoriteSong, setFavoriteCategory, setFavoriteAlbum, getRedisClient, addRoomToAccountIndex, listRoomIdsForAccount, retainMigratedFavoriteSource, rememberUserNeteaseCloudSongIds, hasUserNeteaseCloudSongId, markFavoriteSongAsCloud } from './roomStorage.js';
import { analyzeFavoritesMigration, filterFavoriteCategories } from './favoritesSync.js';
import { sanitizeFavoriteSongInput, sanitizeFavoriteAlbumInput } from './favoriteSongInput.js';
import {
  createChatImageUploadToken,
  isQiniuConfigured,
} from './qiniuOss.js';
import { enqueueRoomAiChat, isRoomAiReply, formatAiFastActionReply } from './roomAiAgent.js';
import { createDeskPetRequester } from './roomAiDeskPet.js';
import { getPublicRoomAiConfig, getAiModelConfig, hasHealthyAiTextPool, isRoomAiEnabledForRoom, isAiModelEnabled, resolveRoomAiBotName, shouldTriggerRoomAi, stripAiTriggerPrefix } from './aiModelService.js';
import { normalizeStructuredLyrics, readStructuredLyricResponse } from './structuredLyrics.js';
import { createLyricTranslator } from './lyricTranslation.js';
import {
  isApihzStickerConfigured,
  searchApihzStickers,
} from './apihzSticker.js';
import { getSiteAnnouncement, initSiteAnnouncement } from './siteAnnouncement.js';
import { initDonations, listDonations } from './donations.js';
import { initSiteBans, isSiteBanned } from './siteBan.js';
import {
  checkRoomCreateCooldown,
  recordRoomCreate,
} from './roomCreateGuard.js';
import {
  SOFT_BLOCK_CODES,
  softBlockMessage,
  softBlockPayload,
  setSoftBlockHeaders,
} from './softBlock.js';
import { kickConnectionsMatchingBan } from './kickSiteBan.js';
import { createErrorReport, listPendingSolutionsForUser, ackErrorReportSolution } from './errorReports.js';
import { getRuntimeConfig, getPublicSiteSeo, setRuntimeConfig } from './runtimeConfig.js';
import { isMusicSourceEnabled } from './musicSources.js';
import { socketPayload } from './socketPayload.js';
import { hardenSocketHandlers } from './socketHandlerGuard.js';
import {
  buildSocketRatePrincipal,
  createDistributedSocketRateLimiter,
  getSocketEventRatePolicy,
} from './socketRateLimiter.js';
import { createSocketSessionVerifier } from './socketSessionCache.js';
import { createLogger, incrementMetric } from './logger.js';
import {
  isLinuxdoConfigured,
  signLinuxdoState,
  verifyLinuxdoState,
  sanitizeReturnPath,
  buildLinuxdoAuthorizeUrl,
  exchangeLinuxdoCode,
  fetchLinuxdoProfile,
  bindLinuxdoToUser,
  getUserIdForLinuxdo,
  getLinuxdoProfileForUser,
  unbindLinuxdoForUser,
  clearLinuxdoBindingsForRoom,
} from './linuxdoAuth.js';
import {
  isGithubConfigured,
  signGithubState,
  verifyGithubState,
  sanitizeGithubReturnPath,
  buildGithubAuthorizeUrl,
  exchangeGithubCode,
  fetchGithubProfile,
  bindGithubToUser,
  getUserIdForGithub,
  getGithubProfileForUser,
  unbindGithubForUser,
  clearGithubBindingsForRoom,
} from './githubAuth.js';
import {
  ACCOUNT_SESSION_COOKIE,
  ACCOUNT_SESSION_TTL_SEC,
  EMAIL_CODE_TTL_SEC,
  EMAIL_CODE_RESEND_INTERVAL_SEC,
  requestEmailRegistrationCode,
  requestEmailBindCode,
  bindEmailWithPassword,
  requestPasswordResetCode,
  resetPasswordWithEmail,
  registerWithEmail,
  loginWithEmail,
  loginOrRegisterExternalIdentity,
  bindExternalIdentity,
  ensureRoomUserId,
  updateAccountNickname,
  getRoomIdentityOwnerAccountId,
  unbindExternalIdentity,
  createAccountSession,
  resolveAccountSession,
  inspectAccountSession,
  inspectExpiredAccountSession,
  inspectAccountRefreshSession,
  refreshAccountSession,
  revokeAccountSession,
  publicAccount,
  AccountAuthError,
  createEmailCodeQuotaLimiter,
  formatEmailCodeRateLimitMessage,
  normalizeEmail,
  verifyPassword,
} from './accountAuth.js';
import { createAccountMusicService } from './accountMusic.js';
import {
  createFavoritePlatformSyncCoordinator,
  createFavoriteSyncPrefsStore,
} from './favoritePlatformSync.js';
import { createAccountDeletionService, validateAccountDeletion } from './accountDeletion.js';
import { removeMemberAiContext } from './roomAiContext.js';
import { removeMemberAiUserState } from './roomAiUserState.js';

// 由 mountAdminApi() 返回赋值：房主 OAuth 回调路由与后台 OAuth 回调共用同一个
// 已在第三方平台注册的 redirect_uri，只能在这一个路由里按 state.purpose 分发，
// 详见下方 /api/auth/{provider}/callback 路由与 adminApi.js 内的处理函数。
let handleLinuxdoAdminCallback = null;
let handleGithubAdminCallback = null;

const wechatUinStore = createWechatUinStore();
const wechatAccountLogin = createWechatAccountLogin({ getStore: getRedisClient });
const favoriteSyncPrefs = createFavoriteSyncPrefsStore({ getStore: getRedisClient });
const favoritePlatformSync = createFavoritePlatformSyncCoordinator({
  getPrefs: (userId) => favoriteSyncPrefs.getPrefs(userId),
  isPlatformEnabled: (platform) => isMusicSourceEnabled(platform, getRuntimeConfig().musicSourcesEnabled),
  syncUpstream: ({ metingContext, ...payload }) => (
    metingContext
      ? runWithMetingRequestContext(metingContext, () => syncMetingUserFavorite(payload))
      : syncMetingUserFavorite(payload)
  ),
  onInvalidCredential: (entry, platform) => handlePersonalLibraryInvalidation(entry, platform),
  onError: (error, meta = {}) => {
    incrementMetric('favorite_platform_sync_total', {
      platform: meta.platform || 'unknown',
      outcome: 'error',
      stage: meta.stage || 'unknown',
    });
    console.warn('[Favorite Sync] 平台收藏同步内部异常:', {
      stage: meta.stage || 'unknown',
      platform: meta.platform || '',
      code: error?.code || '',
      message: error?.message || String(error || ''),
    });
  },
});
const accountMusic = createAccountMusicService({
  getStore: getRedisClient,
  getConfig: getRuntimeConfig,
  share: async ({ platform, cookie, metadata }) => {
    const result = await contributeMusicAccount(
      platform,
      cookie,
      metadata.providerName || '',
      metadata.revokeToken || '',
      metadata.kugouPlatform || '',
    );
    return result.ok ? { ...result, data: { ...(result.data || {}), ...metadata }, revokeToken: result.revokeToken } : result;
  },
  unshare: async (_accountId, _platform, _cookie, metadata) => {
    if (!metadata?.revokeToken) return { ok: true };
    return revokeMusicContribution(metadata.revokeToken);
  },
});

const accountDeletion = createAccountDeletionService({
  getStore: getRedisClient,
  beforeDelete: async (id) => {
    if (listRoomIds().some(roomId => getRoomInternal(roomId)?.ownerAccountId === id)) {
      throw new AccountAuthError('ACCOUNT_HAS_OWNED_ROOMS', '请先解散或转让自己创建的房间，再注销账户', 409);
    }
    await flushAllPendingRoomPersists();
  },
  onDisabled: (id) => {
    socketSessionVerifier.invalidateAccount(id);
    io.to(`account:${id}`).emit('account_session_invalidated', { reason: 'account_deleted', stopReconnect: true });
    io.in(`account:${id}`).disconnectSockets(true);
  },
  cleanup: async (id, roomUserId) => {
    await Promise.all(['netease', 'tencent', 'kugou', 'qishui'].map(platform => accountMusic.remove(id, platform)));
    await unlinkAllDevicesForUser(roomUserId);
    removeMemberAiContext(roomUserId);
    removeMemberAiUserState(roomUserId);
    await flushAllPendingRoomPersists();
  },
  onResult: outcome => incrementMetric('account_deletion_total', { outcome }),
});

async function restoreAccountMusicToRoom(accountId, room, { ownerUserId } = {}) {
  if (!accountId || !room) return room;
  try {
    // 使用服务端房间归属与凭证，公开快照不包含完整的账户归属字段
    const internal = getRoomInternal(room.id);
    const ownsRoom = (current) => ownerUserId
      ? current && !current.ownerAccountId && current.creatorId === ownerUserId
      : current?.ownerAccountId === accountId;
    const listedIds = ownerUserId ? listRoomIds() : await listRoomIdsForAccount(accountId);
    const ownedIds = new Set([room.id, ...(Array.isArray(listedIds) ? listedIds : [])]);
    for (const id of ownedIds) {
      const owned = getRoomInternal(id);
      if (ownsRoom(owned)) await accountMusic.rememberRoom(accountId, owned, { ownerUserId });
    }
    await accountMusic.restoreRoom(accountId, internal, (roomId, platform, metadata, options) => {
      const current = getRoomInternal(roomId);
      if (!ownsRoom(current)) {
        throw Object.assign(new Error('房间归属已变化，请重试'), { code: 'ROOM_ACCOUNT_CONFLICT' });
      }
      const result = patchRoomMusicAccountCache(roomId, platform, metadata, options);
      if (result.error) throw new Error('房间会员恢复失败');
    }, { ownerUserId });
    if (!ownsRoom(getRoomInternal(room.id))) {
      throw Object.assign(new Error('房间归属已变化，请重试'), { code: 'ROOM_ACCOUNT_CONFLICT' });
    }
    incrementMetric('account_music_restore_total', { outcome: 'success' });
    return getRoom(room.id);
  } catch (error) {
    incrementMetric('account_music_restore_total', { outcome: 'failed', code: error.code || 'storage' });
    console.error('[Account Music] 房间复用会员失败:', error.code || 'storage');
    throw error;
  }
}

async function clearRoomOwnerBindings(roomId) {
  await Promise.all([
    clearLinuxdoBindingsForRoom(roomId),
    clearGithubBindingsForRoom(roomId),
    wechatUinStore.clearBindingsForRoom(roomId),
  ]);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, '../client/dist');
// 大资源（desk-pet/qface/vendor）已外置到仓库根 static/（批 4），不再进 client/dist；
// URL 不变，仍按 /desk-pet/、/qface/、/vendor/ 托管，部署时可把 static/ 换成独立目录或 CDN 回源。
const clientStatic = path.join(__dirname, '../static');
const PORT = process.env.PORT || 4000;
const HOST = (process.env.HOST || '').trim();
const DISCONNECT_GRACE_MS = 60_000;
const AUTO_ADVANCE_INTERVAL_MS = 500;
const CLIENT_URL = (process.env.CLIENT_URL || '').replace(/\/$/, '');
const SITE_CANONICAL_URL = (process.env.SITE_CANONICAL_URL || '').trim().replace(/\/$/, '');
const ALLOWED_ORIGINS = CLIENT_URL
  ? new Set(CLIENT_URL.split(',').map((origin) => origin.trim().replace(/\/$/, '')).filter(Boolean))
  : null;
const CLIENT_ID_SECRET = process.env.CLIENT_ID_SECRET || randomBytes(32).toString('hex');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
const TRUSTED_PROXY_IPS = new Set(
  String(process.env.TRUSTED_PROXY_IPS || '127.0.0.1,::1')
    .split(',')
    .map((ip) => normalizeClientIp(ip))
    .filter(Boolean),
);
const ALLOW_INSECURE_COOKIES = process.env.ALLOW_INSECURE_COOKIES === '1'
  || process.env.ALLOW_INSECURE_COOKIES === 'true';
/** 会话 HMAC 有效期（秒），默认 90 天 */
const SESSION_TTL_SEC = Math.max(
  60 * 60 * 24,
  parseInt(process.env.SESSION_TTL_SEC || String(60 * 60 * 24 * 90), 10) || (60 * 60 * 24 * 90),
);
/** 剩余有效期低于此值时 bootstrap 静默续签 */
const SESSION_RENEW_WITHIN_SEC = Math.min(
  60 * 60 * 24 * 7,
  Math.max(60 * 60, Math.floor(SESSION_TTL_SEC / 3)),
);

if (IS_PRODUCTION && !ALLOWED_ORIGINS) {
  console.warn('安全告警: NODE_ENV=production 但未配置 CLIENT_URL，浏览器跨域请求将被拒绝');
}
if (IS_PRODUCTION && !(process.env.CLIENT_ID_SECRET || '').trim()) {
  console.warn('安全告警: NODE_ENV=production 但未配置 CLIENT_ID_SECRET，重启后所有会话将失效');
}

const app = express();
app.disable('x-powered-by');
// Forwarded IP headers are only trustworthy when the deployment explicitly
// declares that a reverse proxy is in front of this process.
const isTrustedProxyPeer = createProxyTrust({ enabled: TRUST_PROXY, trustedIps: TRUSTED_PROXY_IPS, normalizeIp: normalizeClientIp });
app.set('trust proxy', isTrustedProxyPeer);
const httpServer = createServer(app);
httpServer.keepAliveTimeout = 65_000;
httpServer.headersTimeout = 66_000;

/** 本地调试 Origin（Flutter Web / Vite 等任意端口） */
function isLocalDevOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    return hostname === 'localhost'
      || hostname === '127.0.0.1'
      || hostname === '[::1]'
      || hostname.endsWith('.localhost');
  } catch {
    return false;
  }
}

function corsOrigin(origin, callback) {
  if (!origin) {
    callback(null, true);
    return;
  }

  const normalized = origin.replace(/\/$/, '');

  // 首次部署尚无 CLIENT_URL：跨站来源只放行已配置的白名单（无白名单时仅非生产本地调试来源）。
  // 安装向导是同源页面、不依赖 CORS；安装 API 自身另有严格同 Host 校验与一次性令牌校验。
  if (isSetupRequired()) {
    callback(null, ALLOWED_ORIGINS
      ? ALLOWED_ORIGINS.has(normalized)
      : !IS_PRODUCTION && isLocalDevOrigin(normalized));
    return;
  }

  // 非生产：允许本机任意端口跨域（Flutter Web、Vite 等），即使 CLIENT_URL 指向正式域。
  if (!IS_PRODUCTION && isLocalDevOrigin(normalized)) {
    callback(null, true);
    return;
  }

  if (!ALLOWED_ORIGINS) {
    callback(null, !IS_PRODUCTION);
    return;
  }

  callback(null, ALLOWED_ORIGINS.has(normalized));
}

const io = new Server(httpServer, {
  allowRequest: createAccountSocketOriginGuard({ allowedOrigins: ALLOWED_ORIGINS, allowDevelopmentOrigin: (origin) => !IS_PRODUCTION && isLocalDevOrigin(origin) }),
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  // 表情 data URL 需 >1MB；4MB 兼顾防大包 DoS 与本地贴纸
  maxHttpBufferSize: 4 * 1024 * 1024,
  // base64 表情几乎压不动，抬高阈值避免人多时 CPU 被 deflate 打满
  perMessageDeflate: {
    threshold: 262144,
  },
  httpCompression: true,
  // 缩短心跳间隔，确保在 CDN/代理约 16 秒空闲超时前发出心跳，避免长轮询被掐断
  pingInterval: 10_000,
  // 人多时事件循环偶发阻塞，放宽 ping 超时减少误判断连
  pingTimeout: 60_000,
});

app.use(cors({
  origin: corsOrigin,
  credentials: true,
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Accept',
    'X-OpenMusic-Request',
    'X-OpenMusic-Device',
    'Authorization',
  ],
}));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (IS_PRODUCTION) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
}));
app.use((err, _req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400 && 'body' in err))) {
    return res.status(400).json({ error: '请求体 JSON 格式无效', code: 'INVALID_JSON' });
  }
  return next(err);
});

function isExemptFromSiteBan(reqPath = '') {
  const p = String(reqPath || '');
  if (p.startsWith('/api/admin')) return true;
  if (p.startsWith('/api/setup')) return true;
  if (p.startsWith('/socket.io')) return true;
  try {
    const entry = getAdminEntryPath();
    if (entry && (p === entry || p.startsWith(`${entry}/`))) return true;
  } catch {
    // ignore
  }
  return false;
}

function resolveSiteBanFromRequest(req) {
  const ip = getRequestIp(req);
  const deviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  const ban = isSiteBanned({ ip, deviceId });
  return { ban, ip, deviceId };
}

function sendSiteBannedResponse(req, res) {
  // 站点封禁拦截不写审计：被封用户会高频重试，日志无运维价值且易刷爆
  const code = SOFT_BLOCK_CODES.SITE_BAN;
  const message = softBlockMessage(code);
  const wantsHtml = String(req.headers.accept || '').includes('text/html')
    || !String(req.path || '').startsWith('/api/');
  // 禁止 CDN/浏览器缓存封禁页，否则一人被封可能污染公共缓存误伤全站
  res.setHeader('Cache-Control', 'no-store, no-cache, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-OpenMusic-Site-Blocked', '1');
  setSoftBlockHeaders(res, code);
  if (wantsHtml) {
    res.status(503).type('html').send(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>暂时无法访问</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,sans-serif;background:#0b0d12;color:#e8eaed;text-align:center;padding:24px}
p{opacity:.75;font-size:15px;margin:0 0 8px;line-height:1.6}
code{opacity:.55;font-size:13px}
</style></head><body>
<p>${message}</p>
</body></html>`);
    return;
  }
  res.status(503).json(softBlockPayload(code));
}

/** 全站封禁：首页 / API / SPA 一律拦截（管理后台入口除外） */
app.use((req, res, next) => {
  if (isExemptFromSiteBan(req.path)) return next();
  const { ban } = resolveSiteBanFromRequest(req);
  if (!ban) return next();
  sendSiteBannedResponse(req, res);
});

mountSetupApi(app);

app.use(createAccountRequestGuard({ allowedOrigins: ALLOWED_ORIGINS }));
app.use(createAccountAccessMiddleware({
  verifyDevice: req => verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { session: req.accountSession, ip: getRequestIp(req) }),
  resolveAccount: resolveAccountFromRequest,
  resolveIdentity: resolveIdentityFromRequest,
  ensureIdentity: ensureRoomUserId,
  risk: riskControl,
  getIp: getRequestIp,
  getNetworkContext: req => observeProxyHeaders(req.headers, req.socket?.remoteAddress || '', isTrustedProxyPeer, CLIENT_IP_HEADER),
  withContext: runWithMetingRequestContext,
  metric: incrementMetric,
  onHumanChallenge: suspendAccountSocketsForHumanChallenge,
  resolveAnonymous: resolveAnonymousAccount,
  hasRoomPresence: userId => Boolean(findUserRoomPresence(userId)),
}));

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeReportedClientIp(raw) {
  return normalizeClientIp(String(raw || '').slice(0, 64));
}

function getHeaderIp(headers, name) {
  const key = String(name || '').toLowerCase();
  if (!key) return '';
  const raw = headers[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return normalizeClientIp(value);
}

/**
 * CDN 回源真实客户端 IP 头（有 CDN 时必填）。
 * Cloudflare: CF-Connecting-IP；EdgeOne: EO-Connecting-IP
 */
const CLIENT_IP_HEADER = String(process.env.CLIENT_IP_HEADER || '').trim().toLowerCase();

function getClientIpFromHeaders(headers = {}, remoteAddress = '') {
  // 只有 TCP 对端在显式可信代理列表中时才接受转发头，避免直连客户端伪造 XFF/X-Real-IP 绕过限流。
  const normalizedRemoteAddress = normalizeClientIp(remoteAddress || '');
  const trustForwarded = isTrustedProxyPeer(normalizedRemoteAddress);
  if (!trustForwarded) {
    return normalizedRemoteAddress;
  }

  // CDN 配置头优先于 Nginx 写入的边缘节点 X-Real-IP
  if (CLIENT_IP_HEADER) {
    const customIp = getHeaderIp(headers, CLIENT_IP_HEADER);
    if (customIp) return customIp;
    // 兼容旧部署指引的 iqp；未配置 CDN 头时不自动信任客户端透传的头
    if (CLIENT_IP_HEADER === 'iqp') {
      const edgeOneIp = getHeaderIp(headers, 'eo-connecting-ip');
      if (edgeOneIp) return edgeOneIp;
    }
  }

  // Nginx 覆盖写入的 X-Real-IP 优先于可被伪造的 XFF 首段
  const realIp = getHeaderIp(headers, 'x-real-ip');
  if (realIp) return realIp;

  const forwarded = headers['x-forwarded-for'];
  const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (rawForwarded) {
    const parts = String(rawForwarded).split(',').map((part) => part.trim()).filter(Boolean);
    // 可信代理追加在末尾；取最后一段
    if (parts.length > 0) {
      const ip = normalizeClientIp(parts[parts.length - 1]);
      if (ip) return ip;
    }
  }

  return normalizeClientIp(remoteAddress || '');
}

function logIpDebug(scope, headers, remoteAddress, resolvedIp) {
  if (process.env.DEBUG_IP !== '1') return;
  console.log(`[ip-debug:${scope}]`, {
    clientIpHeader: CLIENT_IP_HEADER || '(unset)',
    customIp: CLIENT_IP_HEADER ? headers?.[CLIENT_IP_HEADER] : undefined,
    xff: headers?.['x-forwarded-for'],
    realIp: headers?.['x-real-ip'],
    remoteAddress,
    resolvedIp,
  });
}

function getRequestIp(req) {
  const ip = getClientIpFromHeaders(req.headers, req.socket?.remoteAddress || req.ip);
  logIpDebug('http', req.headers, req.socket?.remoteAddress || req.ip, ip);
  return ip;
}

function getIpRateBucket(ip) {
  return toIpBucket(ip) || String(ip || '');
}

function getRequestIpBucket(req) {
  return getIpRateBucket(getRequestIp(req));
}

function getClientIp(socket) {
  const headers = socket.request?.headers || socket.handshake.headers || {};
  const remoteAddress = socket.request?.socket?.remoteAddress || socket.handshake.address;
  const ip = getClientIpFromHeaders(headers, remoteAddress);
  logIpDebug('socket', headers, remoteAddress, ip);
  return ip;
}

function isPrivateIp(ip) {
  return (
    !ip
    || ip === '::'
    || ip === '::1'
    || ip.startsWith('127.')
    || ip === '0.0.0.0'
    || ip.startsWith('10.')
    || ip.startsWith('192.168.')
    || ip.startsWith('169.254.')
    || /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
    || /^f[cd][0-9a-f]{2}:/i.test(ip)
    || /^fe[89ab][0-9a-f]:/i.test(ip)
  );
}

function normalizeLocationName(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const parts = text
    .replace(/^(中国|中华人民共和国)\s*/u, '')
    .split(/[\s/|]+/u)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part
      .replace(/(省|市|特别行政区|壮族自治区|回族自治区|维吾尔自治区)$/u, '')
      .trim())
    .filter(Boolean)
    .slice(0, 2);

  const deduped = [];
  for (const part of parts) {
    if (deduped.length > 0 && deduped[deduped.length - 1] === part) continue;
    deduped.push(part);
  }
  if (deduped.length > 1 && deduped.every((part) => part === deduped[0])) {
    return deduped[0].slice(0, 12);
  }
  return deduped.join(' ').slice(0, 12);
}

function fallbackLocationForIp(ip) {
  if (!ip || isPrivateIp(ip)) return '本地';
  return '未知';
}

const VALID_SOURCES = new Set(['netease', 'tencent', 'kugou', 'qishui']);

function limitText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

function createRateLimiter({ windowMs, max, maxBuckets = 10_000 }) {
  const buckets = new Map();
  let lastSweepAt = 0;
  return (key) => {
    const now = Date.now();
    if (now - lastSweepAt >= windowMs) {
      lastSweepAt = now;
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(bucketKey);
      }
    }
    const bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (!bucket && buckets.size >= maxBuckets) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= max;
  };
}

const limitJoinAttempt = createRateLimiter({ windowMs: 60_000, max: 30 });
const limitJoinPasswordFail = createRateLimiter({ windowMs: 60_000, max: 8 });
const limitProxyRequest = createRateLimiter({ windowMs: 60_000, max: 120 });
// 联想一次会扇出多个音源请求；单独限额以保护上游，避免挤占常规搜索配额。
const limitMusicSuggestions = createRateLimiter({ windowMs: 60_000, max: 30 });
const limitSocketAction = createRateLimiter({ windowMs: 60_000, max: 90 });
const limitContributionQr = createRateLimiter({ windowMs: 60_000, max: 45 });
const limitContributionList = createRateLimiter({ windowMs: 60_000, max: 30 });
const limitContributionBind = createRateLimiter({ windowMs: 10 * 60_000, max: 8 });
const limitMyLibraryRequest = createRateLimiter({ windowMs: 60_000, max: 30 });
const limitSocketChat = createRateLimiter({ windowMs: 60_000, max: 30 });
const limitOwnerDestroyRoom = createRateLimiter({ windowMs: 60_000, max: 3 });
const limitErrorReport = createRateLimiter({ windowMs: 10 * 60_000, max: 5 });
const limitSessionBootstrap = createRateLimiter({ windowMs: 60_000, max: 90 });
const limitNewSessionBootstrap = createRateLimiter({ windowMs: 60_000, max: 45 });
const limitAccountEmailCodeIp = createEmailCodeQuotaLimiter({ windowMs: 10 * 60_000, max: 12 });
const limitAccountEmailCodeEmail = createEmailCodeQuotaLimiter({ windowMs: 10 * 60_000, max: 3 });
const limitPasswordResetProbe = createEmailCodeQuotaLimiter({ windowMs: 10 * 60_000, max: 6 });
const limitAccountLogin = createRateLimiter({ windowMs: 60_000, max: 10 });
const limitAccountDeletion = createRateLimiter({ windowMs: 60_000, max: 5 });
const limitAccountLoginEmail = createRateLimiter({ windowMs: 15 * 60_000, max: 12 });
const limitAccountLoginEmailIp = createRateLimiter({ windowMs: 5 * 60_000, max: 6 });
const limitAccountRefresh = createRateLimiter({ windowMs: 60_000, max: 60 });
const limitAccountNickname = createRateLimiter({ windowMs: 60_000, max: 20 });
const limitDeviceMismatchIp = createRateLimiter({ windowMs: 10 * 60_000, max: 12 });
const limitDeviceMismatchSession = createRateLimiter({ windowMs: 10 * 60_000, max: 2 });
const accountLoginFailures = new Map();
const ACCOUNT_LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;
const ACCOUNT_LOGIN_MAX_DELAY_MS = 2_000;

function accountLoginEmailKey(email) {
  const normalized = normalizeEmail(email);
  return normalized ? createHash('sha256').update(normalized).digest('hex') : '';
}

function getAccountLoginPenaltyMs(email) {
  const key = accountLoginEmailKey(email);
  if (!key) return 0;
  const entry = accountLoginFailures.get(key);
  const now = Date.now();
  if (!entry || entry.expiresAt <= now) {
    accountLoginFailures.delete(key);
    return 0;
  }
  return Math.max(0, entry.nextAllowedAt - now);
}

function recordAccountLoginFailure(email) {
  const key = accountLoginEmailKey(email);
  if (!key) return;
  const now = Date.now();
  const previous = accountLoginFailures.get(key);
  const failures = previous && previous.expiresAt > now ? previous.failures + 1 : 1;
  const delayMs = failures < 5 ? 0 : Math.min(ACCOUNT_LOGIN_MAX_DELAY_MS, 100 * (2 ** (failures - 5)));
  accountLoginFailures.set(key, {
    failures,
    nextAllowedAt: now + delayMs,
    expiresAt: now + ACCOUNT_LOGIN_FAILURE_WINDOW_MS,
  });
  if (accountLoginFailures.size > 10_000) accountLoginFailures.delete(accountLoginFailures.keys().next().value);
}

function clearAccountLoginFailures(email) {
  const key = accountLoginEmailKey(email);
  if (key) accountLoginFailures.delete(key);
}

async function applyAccountLoginPenalty(email) {
  const delayMs = getAccountLoginPenaltyMs(email);
  if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
}
const limitLinuxdoAuth = createRateLimiter({ windowMs: 60_000, max: 10 });
const limitGithubAuth = createRateLimiter({ windowMs: 60_000, max: 10 });
const limitWechatUinAuth = createRateLimiter({ windowMs: 10 * 60_000, max: 10 });
const WECHAT_ACCOUNT_AUTH_ENABLED = true;
const socketRateLog = createLogger('socket-rate-limit');
let lastSocketRateRedisErrorAt = 0;
const distributedSocketRateLimiter = createDistributedSocketRateLimiter({
  getRedisClient,
  allowMemoryFallback: !IS_PRODUCTION,
  onRedisError: (error) => {
    incrementMetric('socket_rate_limit_redis_error_total');
    const now = Date.now();
    if (now - lastSocketRateRedisErrorAt >= 60_000) {
      lastSocketRateRedisErrorAt = now;
      socketRateLog.warn('redis_rate_limiter_unavailable', { error });
    }
  },
});

function sanitizeClientSong(song) {
  if (!song || typeof song !== 'object') {
    return { error: '歌曲数据无效' };
  }

  const source = VALID_SOURCES.has(song.source) ? song.source : 'netease';
  const id = limitText(song.id, 128);
  const name = limitText(song.name, 100);
  const artist = limitText(song.artist, 100) || '未知歌手';

  if (!id || !name) {
    return { error: '歌曲数据缺少 id 或名称' };
  }

  const sanitized = {
    id,
    source,
    name,
    artist,
    album: limitText(song.album, 100) || undefined,
    pic: limitText(song.pic, 1000) || undefined,
    ...(source === 'netease' && song.isCloud === true ? { isCloud: true } : {}),
    // 不信任客户端上报的时长，避免伪造超短 duration 触发自动切歌
  };

  // 歌词/播放 URL 由客户端按需拉取，服务端不持久化。
  return { song: sanitized };
}

// buildMetingUrl / isMetingApiHostname 已迁移至 metingUpstream.js（多上游负载均衡）

function parseMetingMediaQuery(url) {
  try {
    const parsed = new URL(url);
    const type = parsed.searchParams.get('type');
    if (type !== 'pic' && type !== 'url') return null;
    const server = parsed.searchParams.get('server');
    const id = parsed.searchParams.get('id');
    if (!server || !id) return null;
    const quality = parsed.searchParams.get('quality') || undefined;
    return { server, id, type, quality };
  } catch {
    return null;
  }
}

function parseMetingPicQuery(url) {
  const query = parseMetingMediaQuery(url);
  return query?.type === 'pic' ? query : null;
}

function normalizeMetingResolvedUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  return text.startsWith('@') ? text.slice(1).trim() : text;
}

function isMetingNoUrlMessage(raw) {
  const text = String(raw || '').trim().toLowerCase();
  return text === 'no url' || text.includes('no url') || text.includes('空播放');
}

function extractMetingLyricText(raw) {
  const text = normalizeMetingResolvedUrl(raw);
  if (!text) return '';
  if (text.startsWith('{') || text.startsWith('"')) {
    const { lyric, translation } = normalizeStructuredLyrics(text);
    if (/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(lyric)) {
      return translation ? `${lyric}\n${translation}` : lyric;
    }
  }
  return text;
}

function normalizeMetingSongIds(data) {
  const list = Array.isArray(data)
    ? data
    : (data && Array.isArray(data.data) ? data.data : (data && Array.isArray(data.list) ? data.list : [data]));

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    // 在媒体链接改写为相对地址前补齐歌曲 ID，兼容按 url 提取 ID 的旧客户端。
    if (item.id == null || !String(item.id).trim()) {
      const media = typeof item.url === 'string' ? parseMetingMediaQuery(item.url) : null;
      if (media?.type === 'url') item.id = media.id;
    }
    for (const field of ['url', 'pic', 'lrc']) {
      if (typeof item[field] === 'string' && /^https?:\/\//i.test(item[field])) {
        item[field] = browserMetingMediaUrl(item[field]);
      }
    }
    if (item.id !== undefined && item.id !== null && String(item.id).trim() !== '') continue;

    const url = item.url;
    if (typeof url === 'number' || (typeof url === 'string' && /^\d{4,}$/.test(url.trim()))) {
      item.id = String(url).trim();
    }
  }

  return data;
}

function normalizeMetingLoudness(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result = {};
  for (const key of ['gain', 'peak', 'lra']) {
    const rawVal = raw[key];
    if (rawVal === null || rawVal === undefined || typeof rawVal === 'boolean' || Array.isArray(rawVal)) continue;
    if (typeof rawVal === 'string' && !rawVal.trim()) continue;
    const value = Number(rawVal);
    if (Number.isFinite(value)) result[key] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeMetingDuration(raw) {
  const duration = Number(raw);
  if (!Number.isFinite(duration) || duration <= 0) return undefined;
  return Math.round(duration < 10_000 ? duration * 1000 : duration);
}

/** 解析 type=url 响应：兼容 JSON {url,quality,loudness,duration} 与纯文本/重定向 URL */
function parseMetingUrlPayload(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;

  if (text.startsWith('{')) {
    try {
      const data = JSON.parse(text);
      const url = normalizeMetingResolvedUrl(data?.url);
      if (!url) return null;
      const quality = typeof data?.quality === 'string' ? data.quality.trim() : '';
      return {
        url,
        quality,
        loudness: normalizeMetingLoudness(data?.loudness),
        duration: normalizeMetingDuration(data?.duration),
      };
    } catch {
      return null;
    }
  }

  const url = normalizeMetingResolvedUrl(text);
  if (!url) return null;
  return { url, quality: '' };
}

/** 网易云 outer/url 假直链（实为 404），当作无音源 */
function isNeteaseOuterMediaUrl(url) {
  const text = String(url || '').trim();
  if (!text.startsWith('http')) return false;
  try {
    const parsed = new URL(text);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'music.163.com' && host !== 'www.music.163.com') return false;
    return /\/song\/media\/outer\/url/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isUnresolvedMetingMediaUrl(url) {
  const query = parseMetingMediaQuery(url);
  if (!query) return false;
  try {
    const parsed = new URL(url);
    return isMetingApiHostname(parsed.hostname) || isPrivateHostname(parsed.hostname);
  } catch {
    return false;
  }
}

async function resolveMetingMediaUrl(query, depth = 0) {
  if (depth > 5) throw new Error('Meting 媒体地址解析过深');

  const params = { server: query.server, type: query.type, id: query.id };
  if (query.quality) params.quality = query.quality;

  const response = await fetchMetingApi(
    params,
    { redirect: 'manual' },
    resolveMetingRequestTimeoutMs(params, params.type === 'url' ? undefined : 15000),
  );

  if (response.status >= 300 && response.status < 400) {
    const location = normalizeMetingResolvedUrl(response.headers.get('location'));
    if (!location) throw new Error('Meting 返回空重定向');
    if (isNeteaseOuterMediaUrl(location)) throw new Error('Meting 返回不可播外链');
    const nested = parseMetingMediaQuery(location);
    if (nested && isUnresolvedMetingMediaUrl(location)) {
      return resolveMetingMediaUrl(nested, depth + 1);
    }
    return location;
  }

  const text = await response.text();
  const payload = parseMetingUrlPayload(text);
  const resolved = payload?.url || normalizeMetingResolvedUrl(text);
  if (!resolved.startsWith('http')) {
    throw Object.assign(new Error('Meting 未返回有效媒体地址'), { status: response.status });
  }
  if (isNeteaseOuterMediaUrl(resolved)) throw new Error('Meting 返回不可播外链');

  const nested = parseMetingMediaQuery(resolved);
  if (nested && isUnresolvedMetingMediaUrl(resolved)) {
    return resolveMetingMediaUrl(nested, depth + 1);
  }

  return resolved;
}

const metingCoverCache = new Map();
const metingCoverInflight = new Map();
const METING_COVER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const METING_QISHUI_COVER_CACHE_TTL_MS = 10 * 60 * 1000;
const METING_COVER_MISS_TTL_MS = 30 * 60 * 1000;
const METING_COVER_CACHE_MAX = 2048;

function isCacheableMetingCoverMiss(err) {
  const status = Number(err?.status || err?.upstreamStatus || 0);
  if (status === 404 || status === 403) return true;
  const msg = String(err?.message || '');
  return /未返回有效媒体地址|未返回有效封面地址|HTTP 404|HTTP 403|no url/i.test(msg);
}

function setMetingCoverCacheEntry(key, entry) {
  metingCoverCache.set(key, entry);
  while (metingCoverCache.size > METING_COVER_CACHE_MAX) {
    const oldest = metingCoverCache.keys().next().value;
    if (!oldest) break;
    metingCoverCache.delete(oldest);
  }
}

async function resolveCachedMetingCover(query) {
  const server = String(query.server || 'netease').trim().toLowerCase();
  const key = `${server}:${String(query.id || '')}`;
  const now = Date.now();
  const cached = metingCoverCache.get(key);
  if (cached && cached.expiresAt > now) {
    if (cached.miss) {
      throw Object.assign(new Error(cached.reason || 'Meting 未返回有效封面地址'), { cachedMiss: true });
    }
    return cached.url;
  }
  if (cached) metingCoverCache.delete(key);

  const pending = metingCoverInflight.get(key);
  if (pending) return pending;

  const ttlMs = server === 'qishui' ? METING_QISHUI_COVER_CACHE_TTL_MS : METING_COVER_CACHE_TTL_MS;
  const request = resolveMetingMediaUrl(query)
    .then((url) => {
      const value = String(url || '').trim();
      if (!/^https?:\/\//i.test(value)) throw new Error('Meting 未返回有效封面地址');
      setMetingCoverCacheEntry(key, { url: value, miss: false, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .catch((err) => {
      if (isCacheableMetingCoverMiss(err)) {
        setMetingCoverCacheEntry(key, {
          url: '',
          miss: true,
          reason: String(err?.message || 'Meting 未返回有效封面地址'),
          expiresAt: Date.now() + METING_COVER_MISS_TTL_MS,
        });
      }
      throw err;
    })
    .finally(() => {
      metingCoverInflight.delete(key);
    });
  metingCoverInflight.set(key, request);
  return request;
}

function sanitizePublicHostHeader(rawHost) {
  const host = String(rawHost || '').split(',')[0].trim();
  if (!host || host.length > 255) return '';
  if (/[\s/\\@?#]/.test(host)) return '';
  try {
    const parsed = new URL(`http://${host}`);
    return parsed.host === host.toLowerCase() || parsed.hostname ? host : '';
  } catch {
    return '';
  }
}

function sanitizeForwardedPrefix(rawPrefix) {
  const trimmed = String(rawPrefix || '').split(',')[0].trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^\/(?!\/)[A-Za-z0-9._~/-]*$/.test(trimmed) ? trimmed : '';
}

function requestPublicOrigin(req) {
  const trustedProxy = isTrustedProxyPeer(req);
  const forwardedProto = trustedProxy
    ? String(req?.get?.('X-Forwarded-Proto') || '').split(',')[0].trim().toLowerCase()
    : '';
  const protocol = forwardedProto === 'https'
    ? 'https'
    : forwardedProto === 'http'
      ? 'http'
      : (req?.protocol === 'https' ? 'https' : 'http');
  const rawHost = (trustedProxy && req?.get?.('X-Forwarded-Host')) || req?.get?.('Host') || '';
  const host = sanitizePublicHostHeader(rawHost);
  if (!host) return '';
  const prefix = trustedProxy ? sanitizeForwardedPrefix(req?.get?.('X-Forwarded-Prefix')) : '';
  return `${protocol}://${host}${prefix}`;
}

// 与 Meting 汽水播放地址保持同级有效期，避免长时间暂停或慢速播放时失效。
const QISHUI_SOURCE_TOKEN_TTL_MS = 10 * 60 * 1000;
function isQishuiPlayUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.pathname.endsWith('/audio/qishui') && Boolean(url.searchParams.get('t'));
  } catch {
    return false;
  }
}

function getQishuiSourceSigningKey() {
  const material = String(getRuntimeConfig().roomCredentialEncryptionKey || process.env.ROOM_CREDENTIAL_ENCRYPTION_KEY || CLIENT_ID_SECRET).trim();
  return createHmac('sha256', 'openmusic:qishui-source').update(material).digest();
}

function createQishuiSourceToken(rawUrl, accountId = '', songId = '') {
  if (!accountId) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getQishuiSourceSigningKey(), iv);
  cipher.setAAD(Buffer.from('qishui-source:v4:shared'));
  const body = JSON.stringify({
    u: String(rawUrl),
    s: songId ? String(songId) : '',
    e: Date.now() + QISHUI_SOURCE_TOKEN_TTL_MS,
  });
  const encrypted = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()]);
  return `v4.${Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url')}`;
}

function verifySignedQishuiSourceToken(token, accountId = '') {
  if (!accountId || typeof token !== 'string' || token.length > 8192 || !/^v4\.[A-Za-z0-9_-]+$/u.test(token)) return '';
  const payload = Buffer.from(token.slice(3), 'base64url');
  if (payload.length < 29) return '';
  for (const aad of ['qishui-source:v4:shared', `qishui-source:v4:${accountId}`]) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', getQishuiSourceSigningKey(), payload.subarray(0, 12));
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(payload.subarray(12, 28));
      const parsed = JSON.parse(Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8'));
      if (typeof parsed.u === 'string' && Number.isSafeInteger(parsed.e) && parsed.e > Date.now()) {
        return parsed.u;
      }
    } catch {
      // 兼容共享与旧版绑定 AAD
    }
  }
  return '';
}

function shouldWarmReportedPlaybackMedia(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text, 'http://localhost');
    if (parsed.pathname === '/api/media-proxy') {
      const nested = String(parsed.searchParams.get('url') || '').trim();
      return /^https?:\/\//iu.test(nested) ? nested : '';
    }
    if (!/^https?:$/iu.test(parsed.protocol)) return '';
    if (parsed.protocol === 'http:' || /\.kugou\.(?:com|net)$/iu.test(parsed.hostname)) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

async function resolveQishuiSourceToken(token, accountId = '') {
  return verifySignedQishuiSourceToken(token, accountId);
}

function browserMetingMediaUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    if (isConfiguredMetingUrl(rawUrl)) {
      const query = new URLSearchParams();
      for (const name of ['server', 'id', 'type', 'quality', 'format', 'limit', 'page', 'offset', 'fm']) {
        if (url.searchParams.has(name)) query.set(name, url.searchParams.get(name));
      }
      if (!query.get('server') || !query.get('type') || !query.get('id')) return '';
      return `/api/meting?${query}`;
    }
    if (isBlockedMediaHostname(url.hostname) || !url.hostname.includes('.') && !url.hostname.includes(':')) {
      const query = parseMetingMediaQuery(rawUrl);
      return query ? `/api/meting?${new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined))}` : '';
    }
    return rawUrl;
  } catch {
    return '';
  }
}

async function localizeQishuiPayload(payload, metingQuery, req) {
  if (metingQuery?.server !== 'qishui' || metingQuery?.type !== 'url' || !isQishuiPlayUrl(payload?.url)) {
    return { ...payload, url: browserMetingMediaUrl(payload?.url) };
  }
  if (!isConfiguredMetingUrl(payload.url)) return { ...payload, url: '' };
  const token = createQishuiSourceToken(payload.url, req?.riskAccount?.id || req?.account?.id || '');
  const path = `/api/qishui-source?t=${encodeURIComponent(token)}`;
  const origin = requestPublicOrigin(req);
  return { ...payload, url: origin ? `${origin}${path}` : path };
}

/** media-proxy 误收到 Meting API 地址时，先解析为真实 CDN 地址 */
async function resolveMediaProxyFetchUrl(fetchUrl, thumbPx = 0) {
  const query = parseMetingMediaQuery(fetchUrl);
  if (!query) return fetchUrl;

  try {
    const resolved = query.type === 'pic'
      ? await resolveCachedMetingCover(query)
      : await resolveMetingMediaUrl(query);
    if (query.type === 'pic' && thumbPx > 0) {
      return resizeCoverForThumb(resolved, thumbPx);
    }
    return resolved;
  } catch (err) {
    if (!(query.type === 'pic' && (err?.cachedMiss || isCacheableMetingCoverMiss(err)))) {
      console.error(`Meting ${query.type} resolve error:`, err?.message || err);
    }
    return fetchUrl;
  }
}

function hydrateOrWarmMetingCovers(data, metingType) {
  const list = Array.isArray(data)
    ? data
    : (data && Array.isArray(data.data) ? data.data : (data && Array.isArray(data.list) ? data.list : null));
  if (!list) return data;

  const now = Date.now();
  const toWarm = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || typeof item.pic !== 'string') continue;
    if (!item.pic.startsWith('/api/meting?')) continue;
    try {
      const parsed = new URL(item.pic, 'http://localhost');
      if (parsed.searchParams.get('type') !== 'pic') continue;
      const server = String(parsed.searchParams.get('server') || '').trim().toLowerCase();
      const id = String(parsed.searchParams.get('id') || '').trim();
      if (!server || !id) continue;
      const cached = metingCoverCache.get(`${server}:${id}`);
      if (cached && cached.expiresAt > now) {
        item.pic = cached.url;
      } else if (metingType === 'search' && toWarm.length < 10) {
        toWarm.push({ server, type: 'pic', id });
      }
    } catch {
      // ignore malformed pic url
    }
  }

  if (toWarm.length > 0) {
    queueMicrotask(async () => {
      const concurrency = 3;
      let cursor = 0;
      const worker = async () => {
        while (cursor < toWarm.length) {
          const query = toWarm[cursor];
          cursor += 1;
          await resolveCachedMetingCover(query).catch(() => {});
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, toWarm.length) }, worker));
    });
  }

  return data;
}

async function finalizeMetingTextResponse(body, metingType) {
  if (metingType === 'lrc') {
    return { url: extractMetingLyricText(body), quality: '' };
  }

  if (metingType === 'url') {
    const payload = parseMetingUrlPayload(body);
    if (payload?.url) {
      const normalized = payload.url;
      if (isNeteaseOuterMediaUrl(normalized)) return { url: '', quality: '' };
      if (!isUnresolvedMetingMediaUrl(normalized)) {
        return { ...payload, url: normalized, quality: payload.quality || '' };
      }
      const nested = parseMetingMediaQuery(normalized);
      if (!nested || nested.type !== 'url') {
        return { ...payload, url: normalized, quality: payload.quality || '' };
      }
      const resolved = await resolveMetingMediaUrl(nested);
      return { ...payload, url: resolved, quality: payload.quality || '' };
    }

    // 纯文本 URL / @URL；JSON 无 url、{"error":"no url"} 等一律视为无链
    const textUrl = normalizeMetingResolvedUrl(body);
    if (textUrl.startsWith('http')) {
      if (isNeteaseOuterMediaUrl(textUrl)) return { url: '', quality: '' };
      if (!isUnresolvedMetingMediaUrl(textUrl)) {
        return { url: textUrl, quality: '' };
      }
      const nested = parseMetingMediaQuery(textUrl);
      if (nested?.type === 'url') {
        const resolved = await resolveMetingMediaUrl(nested);
        return { url: resolved, quality: '' };
      }
      return { url: textUrl, quality: '' };
    }
    return { url: '', quality: '' };
  }

  const normalized = normalizeMetingResolvedUrl(body);
  return { url: normalized, quality: '' };
}

async function proxyMetingResponse(metingQuery, res, thumbPx = 0, metingType = '', req = null, options = {}) {
  const allowNoUrlRetry = options?.allowNoUrlRetry === true && metingType === 'url';
  if (metingType === 'pic') {
    try {
      const resolved = await resolveCachedMetingCover(metingQuery);
      const isNeteaseCover = /music\.126\.net|126\.net/i.test(resolved);
      const coverTargetUrl = thumbPx > 0
        ? (isNeteaseCover ? resizeNeteaseCoverForProxy(resolved, thumbPx) : resizeCoverForThumb(resolved, thumbPx))
        : resolved;
      const fallbackUrl = isNeteaseCover ? stripNeteaseParam(resolved) : '';
      const server = String(metingQuery?.server || '').trim().toLowerCase();
      return serveUpstreamMedia(
        coverTargetUrl,
        res,
        fetchWithTimeout,
        {
          thumbPx: 0,
          requireAllowlist: true,
          imageOnly: true,
          fallbackUrl,
          publicCache: Boolean(req?.publicMetingCover),
          publicCacheMaxAgeSec: server === 'qishui' ? 3600 : 86400,
        },
      );
    } catch (err) {
      if (!err?.cachedMiss && !isCacheableMetingCoverMiss(err)) {
        console.error('Meting pic resolve error:', err?.message || err);
      }
      return res.status(404).json({ error: 'no cover' });
    }
  }

  const structuredLyrics = metingType === 'lrc' && metingQuery.format === 'json';
  const fetchOptions = { redirect: 'manual', ...(structuredLyrics ? { maxResponseBytes: 4 * 1024 * 1024 } : {}) };
  let response;
  try {
    response = await fetchMetingApi(metingQuery, fetchOptions, resolveMetingRequestTimeoutMs(metingQuery));
  } catch (err) {
    // 多档降级音质（如 jyeffect/dolby/lossless/exhigh/higher）在上游超时时，单档回退 standard，
    // 优先拿到可播降级流或明确的 403 no url（让前端立即跨源切平台），避免卡死在 502/504 超时重试死循环
    if (
      metingType === 'url'
      && isMultiStepMetingQuality(metingQuery.quality)
      && isNonRetryableUpstreamError(err)
      && err?.name !== 'AbortError'
    ) {
      response = await fetchMetingApi({ ...metingQuery, quality: 'standard' }, fetchOptions, 10_000);
    } else {
      throw err;
    }
  }
  for (const name of ['X-OpenMusic-Upstream-Count', 'X-OpenMusic-Upstream-Page']) {
    const value = response.headers.get(name);
    if (value) res.set(name, value);
  }

  if (response.status >= 300 && response.status < 400) {
    let location = response.headers.get('location');
    if (location && thumbPx > 0) {
      location = resizeCoverForThumb(location, thumbPx);
    }
    if (location) {
      // type=url/lrc 必须返回文本/JSON，不能把浏览器重定向到第三方 CDN（fetch 会触发 CORS）
      if (metingType === 'url') {
        const body = await localizeQishuiPayload(await finalizeMetingTextResponse(location, metingType), metingQuery, req);
        if (!body.url) {
          if (allowNoUrlRetry) return { retryableNoUrl: true, status: 403, payload: { error: 'no url' } };
          return res.status(403).json({ error: 'no url' });
        }
        if (String(metingQuery.server || '').toLowerCase() === 'kugou') {
          warmSharedUpstreamMedia(body.url);
        }
        return res.json(body);
      }
      if (metingType === 'lrc') {
        if (metingQuery.format === 'json') {
          incrementMetric('structured_lyrics_total', { result: 'redirect' });
          return res.status(502).json({ error: 'lyric redirect unsupported', code: 'LYRIC_UPSTREAM_REDIRECT' });
        }
        const body = await finalizeMetingTextResponse(location, metingType);
        return res.type('text').send(body.url);
      }
      if (metingType === 'pic' && /^https?:\/\//i.test(location)) {
        return serveUpstreamMedia(location, res, fetchWithTimeout, {
          thumbPx,
          requireAllowlist: true,
        });
      }
      try {
        const redirectTarget = new URL(location);
        if (
          !/^https?:$/iu.test(redirectTarget.protocol)
          || redirectTarget.username
          || redirectTarget.password
          || isBlockedMediaHostname(redirectTarget.hostname)
        ) {
          return res.status(502).json({ error: '上游重定向地址无效', code: 'METING_UPSTREAM_REDIRECT_BLOCKED' });
        }
      } catch {
        return res.status(502).json({ error: '上游重定向地址无效', code: 'METING_UPSTREAM_REDIRECT_BLOCKED' });
      }
      return res.redirect(response.status, location);
    }
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    if (structuredLyrics) incrementMetric('structured_lyrics_total', { result: 'upstream_error' });
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    const failure = normalizeMetingFailure(payload, response.status);
    const errorBody = { success: false, error: failure.error, code: failure.code };
    if (metingType === 'url' && failure.code === 'MUSIC_URL_UNAVAILABLE' && payload?.trialOnly === true) {
      errorBody.trialOnly = true;
    }
    if (
      allowNoUrlRetry
      && (failure.status === 403 || failure.status === 404 || /no\s*url|空播放|未返回有效媒体|不可播|无权|copyright|vip|付费/i.test(String(failure.error || '')))
    ) {
      return {
        retryableNoUrl: true,
        status: failure.status,
        payload: errorBody,
      };
    }
    return res.status(failure.status).json(errorBody);
  }
  if (metingType === 'lrc' && metingQuery.format === 'json') {
    try {
      const lyrics = normalizeStructuredLyrics(await readStructuredLyricResponse(response));
      incrementMetric('structured_lyrics_total', { result: 'success', format: lyrics.wordFormat || 'lrc' });
      return res.json(lyrics);
    } catch {
      incrementMetric('structured_lyrics_total', { result: 'invalid_response' });
      return res.status(502).json({ error: 'invalid lyric response', code: 'LYRIC_UPSTREAM_INVALID' });
    }
  }
  const text = await response.text();

  if (metingType === 'url') {
    const body = await localizeQishuiPayload(await finalizeMetingTextResponse(text, metingType), metingQuery, req);
    if (!body.url) {
      if (allowNoUrlRetry) return { retryableNoUrl: true, status: 403, payload: { error: 'no url' } };
      return res.status(403).json({ error: 'no url' });
    }
    if (String(metingQuery.server || '').toLowerCase() === 'kugou') {
      warmSharedUpstreamMedia(body.url);
    }
    return res.json(body);
  }

  if (metingType === 'lrc') {
    const body = await finalizeMetingTextResponse(text, metingType);
    return res.type('text').send(body.url);
  }

  if (contentType.includes('application/json') || text.startsWith('[') || text.startsWith('{')) {
    try {
      return res.json(hydrateOrWarmMetingCovers(normalizeMetingSongIds(JSON.parse(text)), metingType));
    } catch {
      return res.type('text').send(text);
    }
  }

  return res.type('text').send(text);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

/** 首页站点公告：管理后台设置（Redis 持久化）；no-store 防 CDN/浏览器缓存旧公告 */
app.get('/api/site-announcement', (_req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
  res.json(getSiteAnnouncement());
});

/** 首页捐赠名单：仅公开管理员录入的署名与日期，不处理支付信息。 */
app.get('/api/donations', (_req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
  res.json({ donations: listDonations() });
});

/** 站点 SEO：管理后台可覆盖标题/描述等；空字段回退内置默认 */
app.get('/api/site-seo', (_req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
  res.json(getPublicSiteSeo());
});

/** 前端更新检测：走 /api 绕过 EdgeOne 静态缓存；no-store 防中间层缓存 */
const APP_VERSION_STAT_TTL_MS = 2_000;
let appVersionCache = { checkedAt: 0, mtimeMs: -1, payload: null };

app.get('/api/app-version', async (_req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.set('Pragma', 'no-cache');
  const versionPath = path.join(clientDist, 'version.json');
  const now = Date.now();
  if (appVersionCache.payload && now - appVersionCache.checkedAt < APP_VERSION_STAT_TTL_MS) {
    return res.json(appVersionCache.payload);
  }
  try {
    const stat = await fs.promises.stat(versionPath);
    if (appVersionCache.payload && appVersionCache.mtimeMs === stat.mtimeMs) {
      appVersionCache.checkedAt = now;
      return res.json(appVersionCache.payload);
    }
    const raw = await fs.promises.readFile(versionPath, 'utf8');
    const data = JSON.parse(raw);
    const payload = {
      buildId: String(data.buildId || data.version || ''),
      version: String(data.version || data.buildId || ''),
      notes: Array.isArray(data.notes) ? data.notes : [],
      builtAt: data.builtAt || null,
      forcePrompt: data.forcePrompt === true,
    };
    appVersionCache = { checkedAt: now, mtimeMs: stat.mtimeMs, payload };
    return res.json(payload);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.error('app-version read error:', err?.message || err);
    }
  }
  return res.json({ buildId: 'dev', version: 'dev', notes: [], builtAt: null, forcePrompt: false });
});

app.post('/api/music-account-contribution/qr/create', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!getRuntimeConfig().sharedMembershipEnabled) {
    return res.status(403).json({ success: false, error: '共享会员功能当前已关闭' });
  }
  if (!limitContributionQr(`contribution-qr:${getRequestIpBucket(req)}:${identity.userId}`)) {
    return res.status(429).json({ success: false, error: '操作有点频繁，请稍等一会儿再试' });
  }
  const platform = ['netease', 'tencent', 'kugou', 'qishui'].includes(req.body?.platform) ? req.body.platform : '';
  if (!platform) return res.status(400).json({ success: false, error: '请选择音乐平台' });
  const kugouPlatform = platform === 'kugou'
    ? limitText(req.body?.kugouPlatform || req.body?.edition, 16)
    : '';
  const result = await createManagedMusicQrSession({
    ownerId: identity.userId,
    platform,
    purpose: 'contribution',
    kugouPlatform,
  });
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '二维码生成失败' });
  return res.json({ success: true, data: result.data });
});

app.post('/api/music-account-contribution/qr/check', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitContributionQr(`contribution-check:${getRequestIpBucket(req)}:${identity.userId}`)) {
    return res.status(429).json({ success: false, error: '查询有点频繁，请稍等一会儿再试' });
  }
  const result = await checkManagedMusicQrSession({
    sessionId: limitText(req.body?.sessionId, 128),
    ownerId: identity.userId,
    purpose: 'contribution',
  });
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '扫码状态查询失败' });
  return res.json({ success: true, data: result.data });
});

app.post('/api/music-account-contribution/qr/verify/start', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  const result = await startManagedQishuiVerification({
    sessionId: limitText(req.body?.sessionId || req.body?.key || req.body?.token, 128),
    ownerId: identity.userId,
    purpose: 'contribution',
  });
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '汽水验证初始化失败' });
  return res.json({ success: true, data: result.data });
});

app.post('/api/music-account-contribution/qr/verify/request', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  const result = await requestManagedQishuiVerification({
    sessionId: limitText(req.body?.sessionId || req.body?.key || req.body?.token, 128),
    ownerId: identity.userId,
    purpose: 'contribution',
  }, req.body?.request || {});
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '汽水验证请求失败' });
  return res.json({ success: true, ...result.data });
});

app.post('/api/music-account-contribution/qr/verify/complete', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  const result = await completeManagedQishuiVerification({
    sessionId: limitText(req.body?.sessionId || req.body?.key || req.body?.token, 128),
    ownerId: identity.userId,
    purpose: 'contribution',
  });
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '汽水验证完成失败' });
  return res.json({ success: true, data: result.data });
});

app.get('/api/music-account-contribution/qr/verify/:asset', async (req, res) => {
  // 二次验证页由 iframe 直接导航加载，页面内的 react.js / sdk-glue.js 等子资源请求
  // 不保证携带会话 Cookie（尤其在第三方 iframe 或受限上下文中），一旦 401 就会让
  // _SdkGlueInit 未定义、整段校验脚本中断。这里只暴露白名单静态资源，不涉及任何
  // 用户数据，因此与会话身份解耦；扫码/验证/绑定接口仍然强制校验身份。
  const asset = String(req.params.asset || '');
  if (!['security_host.html', 'react.js', 'react-dom.js', 'sdk-glue.js', 'bdms.js'].includes(asset)) return res.status(404).end();
  const result = await fetchManagedQishuiVerificationAsset(asset);
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '汽水验证资源获取失败' });
  res.set('Content-Type', result.contentType);
  res.set('Cache-Control', 'no-store');
  return res.send(Buffer.from(result.body));
});

app.post('/api/music-account-contribution/bind', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!getRuntimeConfig().sharedMembershipEnabled) {
    return res.status(403).json({ success: false, error: '共享会员功能当前已关闭' });
  }
  if (!limitContributionBind(`contribution-bind:${getRequestIpBucket(req)}:${identity.userId}`)) {
    return res.status(429).json({ success: false, error: '提交次数有点多，请稍后再试' });
  }
  const context = {
    sessionId: limitText(req.body?.sessionId, 128),
    ownerId: identity.userId,
    purpose: 'contribution',
  };
  const credential = await getManagedMusicQrCredential(context);
  if (!credential.ok) return res.status(400).json({ success: false, error: credential.error });
  const revokeToken = randomBytes(12).toString('base64url');
  const result = await contributeMusicAccount(
    credential.platform,
    credential.cookie,
    limitText(req.body?.providerName || req.body?.provider, 40),
    revokeToken,
    credential.kugouPlatform || '',
  );
  if (!result.ok) {
    if (result.alreadyShared) {
      await finalizeManagedMusicQrCredential(context);
    } else {
      await releaseManagedMusicQrCredential(context);
    }
    return res.status(result.status || 400).json({
      success: false,
      code: result.code,
      alreadyShared: Boolean(result.alreadyShared),
      existingSource: result.existingSource || undefined,
      error: result.error || '会员能力验证失败，请重新扫码',
    });
  }
  await finalizeManagedMusicQrCredential(context);
  return res.json({
    success: true,
    updated: result.updated,
    data: result.data,
    revokeToken: result.revokeToken || revokeToken,
    message: result.message,
  });
});

app.post('/api/music-account-contribution/revoke', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitContributionBind(`contribution-revoke:${getRequestIpBucket(req)}:${identity.userId}`)) {
    return res.status(429).json({ success: false, error: '操作频繁，请稍后再试' });
  }
  const result = await revokeMusicContribution(req.body?.revokeToken);
  if (!result.ok) return res.status(result.status || 400).json({ success: false, code: result.code, error: result.error || '取消共享失败' });
  return res.json({ success: true, message: result.message || '共享已取消' });
});

app.get('/api/music-account-contribution/shared', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitContributionList(proxyLimitKey('contribution-shared', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  if (!getRuntimeConfig().sharedMembershipEnabled) {
    return res.json({ success: true, data: [] });
  }
  const requestedLimit = Math.floor(Number(req.query.limit) || 200);
  const result = await fetchMusicContributions(Math.min(Math.max(1, requestedLimit), 500));
  if (!result.ok) return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '共享记录暂时不可用' });
  return res.json({ success: true, data: result.data });
});

app.get('/api/music/hot', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  const limit = parseInt(String(req.query.limit || ''), 10);
  try {
    const songs = await getHotSongs(Number.isFinite(limit) ? limit : 30);
    res.json(filterSongPayloadByArtist(songs, getRuntimeConfig().blockedArtistKeywords));
  } catch (err) {
    console.error('Hot songs error:', err.message);
    res.status(500).json({ error: '获取热榜失败' });
  }
});

app.get('/api/music/suggestions', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  if (!limitMusicSuggestions(proxyLimitKey('music-suggestions', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试', suggestions: [] });
  }
  const keyword = String(req.query.q || '').trim();

  if (!keyword || keyword.length < 1) {
    return res.json({ suggestions: [] });
  }

  try {
    const suggestions = await runWithMetingRequestContext(
      { musicSuggestions: true },
      () => fetchMusicSuggestions(keyword, getRuntimeConfig().musicSourcesEnabled),
    );
    res.json({ suggestions: filterSongPayloadByArtist(suggestions, getRuntimeConfig().blockedArtistKeywords) });
  } catch (err) {
    console.error('Music suggestions error:', err.message);
    res.status(500).json({ error: '获取搜索建议失败', suggestions: [] });
  }
});

app.get('/api/music/toplist/netease', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  if (!isMusicSourceEnabled('netease', getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ error: '网易音源已关闭' });
  }
  if (!limitProxyRequest(proxyLimitKey('toplist', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }
  const limit = parseInt(String(req.query.limit || ''), 10);
  try {
    const data = await fetchNeteaseHotToplist(Number.isFinite(limit) ? limit : 200);
    res.json(filterSongPayloadByArtist(data, getRuntimeConfig().blockedArtistKeywords));
  } catch (err) {
    console.error('Netease toplist error:', err.message);
    res.status(502).json({ error: err.message || '获取热榜失败' });
  }
});

app.get('/api/music/netease/playlists/meta', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  if (!isMusicSourceEnabled('netease', getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ error: '网易音源已关闭' });
  }
  if (!limitProxyRequest(proxyLimitKey('playlist-meta', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const ids = String(req.query.ids || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, 12);

  if (ids.length === 0) {
    return res.json({ playlists: [] });
  }

  try {
    const playlists = await fetchNeteasePlaylistMetas(ids);
    res.json({ playlists });
  } catch (err) {
    console.error('Netease playlist meta error:', err.message);
    res.status(502).json({ error: '获取歌单信息失败' });
  }
});

app.get('/api/music/netease/playlists/search', (req, res, next) => {
  if (!isMusicSourceEnabled('netease', getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ error: '网易音源已关闭' });
  }
  return next();
}, createNeteasePlaylistSearchHandler({
  requireIdentity: requireSessionIdentity,
  consumeLimit: (req) => limitProxyRequest(proxyLimitKey('playlist-search', req)),
  findPresence: findUserRoomPresence,
}));

app.get('/api/music/sources', async (_req, res) => {
  const enabled = getRuntimeConfig().musicSourcesEnabled;
  const sources = [
    {
      id: 'netease',
      name: '网易',
      shortName: '网易',
      color: '#ec4141',
      supportsSearch: true,
      supportsIdLookup: true,
    },
    {
      id: 'tencent',
      name: 'QQ',
      shortName: 'QQ',
      color: '#31c27c',
      supportsSearch: true,
      supportsIdLookup: false,
    },
  ].filter((source) => isMusicSourceEnabled(source.id, enabled));
  try {
    const metingQishui = await hasMetingVipAccount('qishui');
    if (isMusicSourceEnabled('qishui', enabled) && metingQishui.ok && metingQishui.hasVip) {
      sources.push({
        id: 'qishui',
        name: '汽水',
        shortName: '汽水',
        color: '#f5c542',
        supportsSearch: true,
        supportsIdLookup: true,
        description: '汽水音乐曲库与会员音源',
      });
    }
  } catch {
    // 汽水会员状态未知时保持关闭，避免展示无法使用的搜索入口。
  }
  if (isMusicSourceEnabled('kugou', enabled)) {
    sources.push({
      id: 'kugou',
      name: '酷狗',
      shortName: '酷狗',
      color: '#2688ee',
      supportsSearch: true,
      supportsIdLookup: true,
      description: '酷狗音乐曲库与会员音源',
    });
  }
  res.json(sources);
});

/** 本机音质能力：是否开放 SVIP 档（管理后台可开关） */
app.get('/api/music/quality-capabilities', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  const { svipQualityEnabled = {} } = getRuntimeConfig();
  let sharedSvip = false;
  let neteaseSvip = false;
  let tencentSvip = false;
  let qishuiVip = false;
  let qishuiSvip = false;
  try {
    const metingCapabilities = await getMetingQualityCapabilities();
    if (metingCapabilities.ok) {
      neteaseSvip = Boolean(metingCapabilities.neteaseSvip);
        tencentSvip = Boolean(metingCapabilities.tencentSvip);
        qishuiVip = Boolean(metingCapabilities.qishuiVip);
        qishuiSvip = Boolean(metingCapabilities.qishuiSvip);
    }
    if (!metingCapabilities.ok) {
      const contributions = await fetchMusicContributions(200);
      if (contributions.ok) {
        contributions.data.forEach((item) => {
          const platform = item?.platform || item?.account?.platform;
          const hasSvip = item?.tier === 'svip' || item?.account?.hasSvip === true;
          const hasVip = hasSvip || item?.account?.hasVip === true || item?.tier === 'vip';
          if (platform === 'netease' && hasSvip) neteaseSvip = true;
          if (platform === 'tencent' && hasSvip) tencentSvip = true;
          if (platform === 'qishui' && hasVip) qishuiVip = true;
          if (platform === 'qishui' && hasSvip) qishuiSvip = true;
        });
      }
    }
    sharedSvip = neteaseSvip || tencentSvip;
    // 能力探测只反映上游会员状态，是否对前端开放由后台按平台开关决定。
  } catch {
    // 共享池暂时不可用时保留管理后台开关状态。
  }
  res.json({
    svipQualityEnabled: Object.fromEntries(['netease', 'tencent', 'kugou', 'qishui'].map((platform) => [
      platform, Boolean(svipQualityEnabled?.[platform]),
    ])),
    sharedSvip,
    neteaseSvip,
    tencentSvip,
    qishuiVip,
    qishuiSvip,
  });
});

const translateLyrics = createLyricTranslator();

app.post('/api/music/lyrics/translate', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  const { source, id } = req.body || {};
  if (!VALID_SOURCES.has(source) || typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/u.test(id)) {
    return res.status(400).json({ error: '歌曲参数无效', code: 'LYRIC_TRANSLATION_BAD_REQUEST' });
  }
  if (!isMusicSourceEnabled(source, getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ error: '该音源已关闭', code: 'LYRIC_SOURCE_DISABLED' });
  }
  if (!isAiModelEnabled() || !hasHealthyAiTextPool()) return res.json({ translations: [], source: 'unavailable' });
  const rate = await distributedSocketRateLimiter.consume({
    scope: 'http:lyric-translation', principal: `account:${req.riskAccount.id}`, windowMs: 60_000, max: 6,
  });
  if (!rate.allowed) {
    incrementMetric('lyric_translation_total', { result: 'rate_limited' });
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))));
    return res.status(rate.unavailable ? 503 : 429).json({ error: '歌词翻译暂时繁忙', code: 'LYRIC_TRANSLATION_RATE_LIMITED' });
  }
  const started = performance.now();
  try {
    // 只根据服务端取回的歌词翻译，不接受客户端提交提示词或任意文本
    const lrcQuery = { server: source, id, type: 'lrc', format: 'json' };
    const response = await fetchMetingApi(
      lrcQuery,
      { redirect: 'manual', maxResponseBytes: 4 * 1024 * 1024 },
      resolveMetingRequestTimeoutMs(lrcQuery),
    );
    if (!response.ok) throw new Error('lyric upstream unavailable');
    const lyrics = normalizeStructuredLyrics(await readStructuredLyricResponse(response));
    const translations = await translateLyrics(lyrics, {
      riskAccountId: req.riskAccount.id,
      roomId: findUserRoomPresence(identity.userId)?.roomId || '',
    });
    incrementMetric('lyric_translation_total', { result: translations.length ? 'success' : 'empty' });
    return res.json({ translations, source: 'supplement' });
  } catch (error) {
    const isRiskRejected = String(error?.code || '').startsWith('RISK_');
    incrementMetric('lyric_translation_total', { result: isRiskRejected ? 'rejected' : 'failed' });
    if (isRiskRejected) {
      return res.status(Number(error?.status) || 429).json({ error: '歌词翻译暂时受限，继续显示原文', code: error.code });
    }
    // 歌词补充翻译属非阻断增强能力，上游或 AI 网关暂不可用时优雅降级返回空译文，避免污染用户错误记录
    return res.json({ translations: [], source: 'unavailable' });
  } finally {
    const elapsed = performance.now() - started;
    incrementMetric('lyric_translation_latency_total', { bucket: elapsed < 5000 ? 'under_5s' : elapsed < 15000 ? 'under_15s' : 'over_15s' });
  }
});

app.get('/api/meting', async (req, res) => {
  if (req.publicMetingCover) {
    const rate = await distributedSocketRateLimiter.consume({ scope: 'http:public-cover', principal: `ip:${getRequestIpBucket(req)}`, windowMs: 60_000, max: 240 });
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))));
      return res.status(rate.unavailable ? 503 : 429).json({ error: '封面请求暂时繁忙，请稍后重试', code: rate.unavailable ? 'COVER_UNAVAILABLE' : 'COVER_RATE_LIMITED' });
    }
    const { server, id } = req.query;
    if (!isMusicSourceEnabled(server, getRuntimeConfig().musicSourcesEnabled)) return res.status(503).json({ error: '该音源已关闭' });
    return proxyMetingResponse({ server, id, type: 'pic' }, res, Math.min(2048, Number(req.query.size) || 320), 'pic', req);
  }
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;

  const query = { ...(req.metingQueryOverride || req.query) };
  const source = String(query.server || '').trim().toLowerCase();
  if (!['netease', 'tencent', 'kugou', 'qishui'].includes(source)) {
    return res.status(400).json({ error: '不支持的音乐平台' });
  }
  query.server = source;
  query.type = String(query.type || '').trim().toLowerCase();
  if (query.format !== undefined) {
    query.format = String(query.format || '').trim().toLowerCase();
  }
  const enabled = getRuntimeConfig().musicSourcesEnabled;
  const presence = findUserRoomPresence(identity.userId);
  const hasSharedRoomCredential = Boolean(presence?.roomId && getRoomMusicAccountCookie(presence.roomId, source));
  if (!req.riskMetingFallback && !isMusicSourceEnabled(source, enabled) && !hasSharedRoomCredential) return res.status(503).json({ error: '该音源已关闭' });

  try {
    const thumbPx = req.riskMetingFallback ? 0 : parseInt(String(req.query.size || ''), 10) || 0;
    delete query.size;
    const requestPresence = req.riskMetingFallback ? null : presence;
    // 网易云云盘歌曲：仅该曲目的 type=url 借用一次云盘主人 Cookie，其余请求（lrc/pic/普通歌）全部继续走共用通道
    const isNeteaseUrlRequest = !req.riskMetingFallback && source === 'netease' && query.type === 'url' && Boolean(query.id);
    const targetSongId = isNeteaseUrlRequest ? String(query.id).trim() : '';
    const reqAccountId = String(req.account?.id || req.riskAccount?.id || '').trim();
    const buildCloudContextForEntry = (entry, scope = '') => ({
      cloudUrlCookie: entry.cookie,
      cloudUrlSongId: targetSongId,
      cloudUrlScope: scope,
      onCloudCookieInvalid: async (failedCookie) => {
        if (failedCookie === entry.cookie) {
          await handlePersonalLibraryInvalidation(entry, 'netease');
        }
      },
    });
    let cloudUrlContext = null;
    if (isNeteaseUrlRequest) {
      let cloudEntry = null;
      let cloudScope = '';
      if (requestPresence?.roomId) {
        const cloudOwner = getRoomCloudTrackOwner(requestPresence.roomId, targetSongId);
        if (cloudOwner) {
          cloudEntry = await resolveNeteaseCredentialForOwner({
            roomId: requestPresence.roomId,
            userId: cloudOwner.userId,
            accountId: cloudOwner.accountId,
          });
        }
      }
      if (!cloudEntry && await hasKnownUserCloudSongId({ userId: identity.userId, accountId: reqAccountId, songId: targetSongId })) {
        const callerEntries = await resolveCallerMusicLibraryEntries(req, identity, requestPresence?.roomId || '');
        if (callerEntries.netease?.cookie) {
          cloudEntry = callerEntries.netease;
          cloudScope = identity.userId;
        }
      }
      if (cloudEntry?.cookie) {
        cloudUrlContext = buildCloudContextForEntry(cloudEntry, cloudScope);
      }
    }

    const runMetingProxy = (extraCtx = null, proxyOptions = undefined) => runWithMetingRequestContext(
      {
        userId: identity.userId,
        userNickname: requestPresence?.userNickname || '',
        clientIp: getRequestIp(req),
        roomId: requestPresence?.roomId || '',
        roomName: requestPresence?.roomName || '',
        ...(extraCtx || {}),
      },
      () => proxyMetingResponse(query, res, thumbPx, String(query.type || ''), req, proxyOptions),
    );

    if (isNeteaseUrlRequest && !cloudUrlContext) {
      let retryResult = null;
      let initialErr = null;
      try {
        retryResult = await runMetingProxy(null, { allowNoUrlRetry: true });
      } catch (err) {
        const msg = formatMetingFetchError(err);
        if (/no\s*url|空播放|未返回有效媒体|不可播外链/i.test(msg)) {
          initialErr = err;
        } else {
          throw err;
        }
      }

      if (retryResult?.retryableNoUrl || initialErr) {
        const fallback = await resolveLegacyNeteaseCloudFallback({
          req,
          identity,
          reqAccountId,
          requestPresence,
          targetSongId,
        });
        if (fallback?.entry?.cookie) {
          if (requestPresence?.roomId) {
            markActiveRoomTrackAsCloud(requestPresence.roomId, targetSongId, {
              userId: fallback.owner.userId,
              accountId: fallback.owner.accountId || fallback.entry.accountId || '',
            });
          }
          if (fallback.owner.userId) {
            void markFavoriteSongAsCloud(fallback.owner.userId, targetSongId);
          }
          await runMetingProxy(buildCloudContextForEntry(fallback.entry, fallback.scope));
          return;
        }
        if (retryResult?.retryableNoUrl) {
          return res.status(retryResult.status).json(retryResult.payload);
        }
        throw initialErr;
      }
      return;
    }

    await runMetingProxy(cloudUrlContext);
  } catch (err) {
    const message = formatMetingFetchError(err);
    console.error('Meting proxy error:', message);
    if (err?.code && Number(err.status) >= 400 && Number(err.status) <= 599) {
      return res.status(err.status).json({ success: false, error: message, code: err.code });
    }
    // 仅明确无链才作为曲目业务失败，不能把任意上游 403 当作歌曲无源
    if (/no\s*url|空播放|未返回有效媒体|不可播外链/i.test(message)) {
      return res.status(403).json({ error: 'no url' });
    }
    if (/未配置 METING_API_URL/.test(message)) {
      return res.status(502).json({ error: '未配置 METING_API_URL' });
    }
    if (/未配置 Meting API Token/.test(message)) {
      return res.status(502).json({ error: message });
    }
    if (err?.code === 'METING_TIMEOUT') {
      return res.status(504).json({ error: 'Meting 请求超时，请稍后重试', code: 'METING_TIMEOUT' });
    }
    if (/均已禁用|均不可用/.test(message)) {
      return res.status(502).json({ error: '音源上游暂不可用，请稍后重试' });
    }
    res.status(502).json({ error: '无法连接 Meting API，请检查 METING_API_URL 配置' });
  }
});

const qishuiPlaybackSourceCache = createMetingResponseCache({
  ttlMs: 10 * 60 * 1000,
  maxEntries: 512,
});

/** 仅从 Meting 获取汽水 CDN 地址和本次音频密钥，解密始终在客户端完成。 */
async function resolveQishuiPlaybackSourceUncached(rawUrl, signal) {
  const sourceEndpoint = new URL(rawUrl);
  sourceEndpoint.searchParams.set('mode', 'source');
  const metadataResponse = await fetchMeting(sourceEndpoint.toString(), { signal, headers: buildMetingAuthHeaders(sourceEndpoint.toString()) }, 15_000);
  if (!metadataResponse.ok) {
    const body = await metadataResponse.text().catch(() => '');
    if (isMetingNoUrlMessage(body)) throw new Error('no url');
    const err = new Error(`汽水源信息请求失败 (${metadataResponse.status})`);
    err.status = metadataResponse.status;
    throw err;
  }

  const rawMetadata = await metadataResponse.text();
  if (isMetingNoUrlMessage(rawMetadata)) throw new Error('no url');
  let metadata;
  try {
    metadata = JSON.parse(rawMetadata);
  } catch {
    throw new Error('汽水源信息格式无效');
  }
  const sourceUrl = String(metadata?.url || '').trim();
  const auth = String(metadata?.auth || '').trim();
  if (isMetingNoUrlMessage(sourceUrl)) throw new Error('no url');
  let parsedSource;
  try {
    parsedSource = new URL(sourceUrl);
  } catch {
    throw new Error('汽水源地址无效');
  }
  if (parsedSource.protocol !== 'https:' || !isAllowedMediaHostname(parsedSource.hostname)) {
    throw new Error('汽水源地址不在允许范围');
  }
  if (!auth) throw new Error('汽水音频密钥缺失');
  return { sourceUrl, auth };
}

async function resolveQishuiPlaybackSource(rawUrl, signal) {
  return qishuiPlaybackSourceCache.get(
    String(rawUrl || '').trim(),
    () => resolveQishuiPlaybackSourceUncached(rawUrl, signal),
  );
}

/** 浏览器本地解密模式：只返回短时有效的汽水 CDN 地址和本次音频密钥。 */
app.get('/api/qishui-source', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!isMusicSourceEnabled('qishui', getRuntimeConfig().musicSourcesEnabled)) return res.status(503).json({ error: '汽水音源已关闭' });

  const token = String(req.query.t || '').trim();
  const rawUrl = token ? await resolveQishuiSourceToken(token, req.riskAccount?.id || req.account?.id || '') : '';
  if (!rawUrl || !isQishuiPlayUrl(rawUrl) || !isConfiguredMetingUrl(rawUrl)) {
    return res.status(400).json({ error: '汽水播放会话无效或已过期' });
  }

  try {
    const { sourceUrl, auth } = await resolveQishuiPlaybackSource(rawUrl);
    res.set('Cache-Control', 'no-store, private');
    return res.json({ url: sourceUrl, auth });
  } catch (error) {
    const message = String(error?.message || error);
    const status = Number(error?.status || 0);
    if (status === 403 || status === 404 || isMetingNoUrlMessage(message)) {
      qishuiPlaybackSourceCache.delete(String(rawUrl || '').trim());
    }
    if (isMetingNoUrlMessage(message)) {
      return res.status(403).json({ error: 'no url' });
    }
    console.error('OpenMusic 汽水本地解密取链失败:', message);
    return res.status(502).json({ error: '汽水本地解密取链失败' });
  }
});

app.get('/api/media-proxy', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!isContinuationMediaRangeRequest(req)) {
    const limitKind = isMediaProxyCoverRequest(req) ? 'media-cover' : 'media';
    if (!limitProxyRequest(proxyLimitKey(limitKind, req))) {
      return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
    }
  }

  const raw = String(req.query.url || '').trim();
  const thumbPx = Math.min(2048, Math.max(0, parseInt(String(req.query.size || ''), 10) || 0));
  const imageOnly = Boolean(req.mediaProxyImageOnly || isMediaProxyCoverRequest(req));
  let fetchUrl = raw;
  let parsed;
  try {
    parsed = new URL(fetchUrl);
  } catch {
    return res.status(400).json({ error: '无效地址' });
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return res.status(400).json({ error: '不支持的协议' });
  }

  // 汽水 /audio/qishui 是 Meting 服务端解密流，禁止经 OpenMusic 代理（解密只允许浏览器本地）
  if (/(?:^|\/)audio\/qishui\/?$/i.test(parsed.pathname)) {
    return res.status(403).json({ error: '汽水音频仅支持本地解密' });
  }

  if (isBlockedMediaHostname(parsed.hostname) && !isMetingApiHostname(parsed.hostname)) {
    return res.status(403).json({ error: '禁止访问内网地址' });
  }
  // 不再限制媒体域名白名单，仅拦截内网地址

  const presence = findUserRoomPresence(identity.userId);
  const metingCtx = {
    userId: identity.userId,
    userNickname: presence?.userNickname || '',
    clientIp: getRequestIp(req),
    roomId: presence?.roomId || '',
    roomName: presence?.roomName || '',
  };

  try {
    const metingQuery = isMetingApiHostname(parsed.hostname) ? parseMetingMediaQuery(raw) : null;
    if (metingQuery?.type === 'url') {
      return res.status(403).json({ error: '请通过歌曲播放接口获取音频地址', code: 'MEDIA_PROXY_METING_URL_DENIED' });
    }
    const enforceImageOnly = imageOnly || metingQuery?.type === 'pic';
    let mediaFallbackUrl = '';
    if (metingQuery?.type === 'pic') {
      const resolvedUrl = await runWithMetingRequestContext(
        metingCtx,
        () => resolveMediaProxyFetchUrl(raw, 0),
      );
      if (thumbPx > 0) {
        if (/music\.126\.net|126\.net/i.test(resolvedUrl)) {
          fetchUrl = resizeNeteaseCoverForProxy(resolvedUrl, thumbPx);
          mediaFallbackUrl = stripNeteaseParam(resolvedUrl);
        } else {
          fetchUrl = resizeCoverForThumb(resolvedUrl, thumbPx);
        }
      } else {
        fetchUrl = resolvedUrl;
      }
    } else if (thumbPx > 0) {
      if (/music\.126\.net|126\.net/i.test(raw)) {
        fetchUrl = resizeNeteaseCoverForProxy(raw, thumbPx);
        mediaFallbackUrl = stripNeteaseParam(raw);
      } else {
        fetchUrl = resizeCoverForThumb(raw, thumbPx);
      }
    } else {
      fetchUrl = raw;
    }

    // 解析后的最终 URL 必须落在音乐 CDN 白名单（不再允许任意公网 / 内网 Meting）
    let finalHost = '';
    try {
      const finalParsed = new URL(fetchUrl);
      finalHost = finalParsed.hostname;
      if (/(?:^|\/)audio\/qishui\/?$/i.test(finalParsed.pathname)) {
        return res.status(403).json({ error: '汽水音频仅支持本地解密' });
      }
    } catch {
      return res.status(400).json({ error: '无效地址' });
    }
    if (isBlockedMediaHostname(finalHost)) {
      return res.status(403).json({ error: '禁止访问内网地址' });
    }

    await serveUpstreamMedia(fetchUrl, res, fetchWithTimeout, {
      method: req.method,
      range: req.headers.range,
      ifRange: req.headers['if-range'],
      thumbPx,
      imageOnly: enforceImageOnly,
      requireAllowlist: true,
      fallbackUrl: mediaFallbackUrl,
    });
  } catch (err) {
    console.error('Media proxy error:', err.message);
    if (!res.headersSent) res.status(502).json({ error: '媒体代理失败' });
  }
});

/** 酷狗音乐搜索：走管理后台自定义接口 */
async function handleKugouSearch(req, res) {
  if (!requireSessionIdentity(req, res)) return;
  if (!isMusicSourceEnabled('kugou', getRuntimeConfig().musicSourcesEnabled)) return res.status(503).json({ error: '酷狗音源已关闭' });
  if (!limitProxyRequest(proxyLimitKey('kugou', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const keyword = String(req.query.q || '').trim();
  const num = Math.min(Math.max(parseInt(String(req.query.num || '15'), 10) || 15, 1), 30);

  if (!keyword) return res.json([]);

  try {
    const response = await fetchMetingApi({
      server: 'kugou',
      type: 'search',
      id: keyword,
      limit: num,
    });
    if (!response.ok) return res.status(response.status).json({ error: '酷狗音乐搜索失败' });
    return res.json(normalizeMetingSongIds(await response.json(), 'kugou'));
  } catch (err) {
    console.error('Kugou search error:', err.message);
    res.status(502).json({ error: '酷狗音乐搜索失败' });
  }
}

app.get('/api/music/kugou/search', handleKugouSearch);

app.post('/api/music/song-link', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  if (!limitProxyRequest(proxyLimitKey('song-link', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试', code: 'SONG_LINK_RATE_LIMITED' });
  }
  const enabled = getRuntimeConfig().musicSourcesEnabled;
  const result = await resolveSongShareLink(req.body?.url, (source) => isMusicSourceEnabled(source, enabled));
  if (result.error) return res.status(result.status).json({ error: result.error, code: result.code });
  return res.json(result);
});

/** 导入外部歌单（分享链接） */
app.post('/api/music/playlist/import', async (req, res) => {
  if (!requireSessionIdentity(req, res)) return;
  if (!limitProxyRequest(proxyLimitKey('playlist', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const platform = String(req.body?.platform || '').trim();
  const input = String(req.body?.input || '').trim();
  if (!input) return res.status(400).json({ error: '请粘贴歌单分享链接' });
  if (platform !== 'netease' && platform !== 'qq' && platform !== 'kugou' && platform !== 'qishui') {
    return res.status(400).json({ error: '不支持的平台' });
  }
  const source = platform === 'qq' ? 'tencent' : platform;
  if (!isMusicSourceEnabled(source, getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ error: `${platform === 'qq' ? 'QQ' : platform === 'kugou' ? '酷狗' : platform === 'qishui' ? '汽水' : '网易'}音源已关闭` });
  }

  try {
    const result = platform === 'netease'
      ? await importNeteasePlaylist(input)
      : platform === 'qq' ? await importQqPlaylist(input)
        : platform === 'kugou' ? await importKugouPlaylist(input)
          : await importQishuiPlaylist(input);
    res.json(result);
  } catch (err) {
    console.error('Playlist import error:', err.message);
    res.status(400).json({ error: err.message || '歌单导入失败' });
  }
});

/** 多平台专辑搜索 */
app.get('/api/music/albums/search', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitProxyRequest(proxyLimitKey('album-search', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }
  const keyword = String(req.query?.keyword || req.query?.s || '').trim().slice(0, 80);
  const channel = String(req.query?.channel || 'all').trim().toLowerCase();
  const page = Math.max(1, parseInt(String(req.query?.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query?.limit || '20'), 10) || 20));
  if (!keyword) {
    return res.json({ albums: [], total: 0, page, limit });
  }
  if (!['all', 'netease', 'qq', 'kugou', 'qishui'].includes(channel)) {
    return res.status(400).json({ error: '不支持的平台筛选' });
  }
  const runtime = getRuntimeConfig();
  if (channel !== 'all') {
    const source = platformToMusicSource(channel);
    if (!isMusicSourceEnabled(source, runtime.musicSourcesEnabled)) {
      return res.status(503).json({ error: '该音源已关闭' });
    }
  }
  const presence = findUserRoomPresence(identity.userId);
  const blocked = runtime.blockedArtistKeywords;
  try {
    const result = await searchAlbums({
      keyword,
      channel,
      page,
      limit,
      enabledSources: runtime.musicSourcesEnabled,
      filterAlbums: Array.isArray(blocked) && blocked.length > 0
        ? (list) => filterSongPayloadByArtist(list, blocked)
        : undefined,
      context: {
        userId: identity.userId,
        userNickname: presence?.userNickname || '',
        roomId: presence?.roomId || '',
        roomName: presence?.roomName || '',
      },
    });
    res.json(result);
  } catch (err) {
    console.error('Album search error:', err.message);
    res.status(502).json({ error: '专辑搜索失败，请稍后重试' });
  }
});

/** 解析专辑曲目（支持专辑 ID 或分享链接） */
app.post('/api/music/album/import', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitProxyRequest(proxyLimitKey('album', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }
  const platform = String(req.body?.platform || '').trim().toLowerCase();
  const input = String(req.body?.input || '').trim();
  if (!input) return res.status(400).json({ error: '请提供专辑链接或 ID' });
  if (!['netease', 'qq', 'kugou', 'qishui'].includes(platform)) {
    return res.status(400).json({ error: '不支持的平台' });
  }
  const source = platformToMusicSource(platform);
  const runtime = getRuntimeConfig();
  if (!isMusicSourceEnabled(source, runtime.musicSourcesEnabled)) {
    return res.status(503).json({ error: `${platform === 'qq' ? 'QQ' : platform === 'kugou' ? '酷狗' : platform === 'qishui' ? '汽水' : '网易'}音源已关闭` });
  }
  const presence = findUserRoomPresence(identity.userId);
  try {
    const result = await importAlbum({
      platform,
      input,
      hintAlbum: req.body?.hintAlbum && typeof req.body.hintAlbum === 'object' ? req.body.hintAlbum : null,
      context: {
        userId: identity.userId,
        userNickname: presence?.userNickname || '',
        roomId: presence?.roomId || '',
        roomName: presence?.roomName || '',
      },
    });
    const songs = filterSongPayloadByArtist(result.songs, runtime.blockedArtistKeywords);
    res.json({ ...result, songs, total: songs.length });
  } catch (err) {
    console.error('Album import error:', err.message);
    res.status(400).json({ error: err.message || '专辑加载失败' });
  }
});

/** 仅解析当前调用者本人绑定的音乐账号凭证：房主可读本房账号，任意用户可读自身账户保存的音乐账号，绝不跨用户透出他人凭证。 */
async function resolveCallerMusicLibraryEntries(req, identity, requestedRoomId = '') {
  const enabledSources = getRuntimeConfig().musicSourcesEnabled;
  const presence = findUserRoomPresence(identity.userId);
  const candidateRoomId = limitText(requestedRoomId, 64).toUpperCase() || presence?.roomId || '';
  const room = candidateRoomId ? getRoomInternal(candidateRoomId) : null;
  const isRoomOwner = Boolean(room && room.creatorId === identity.userId);

  let callerAccount = req.account || req.riskAccount || null;
  if (!callerAccount?.id) {
    try {
      callerAccount = await resolveAccountFromRequest(req) || await resolveAnonymousAccount(req);
    } catch {
      callerAccount = null;
    }
  }

  const entries = {};
  for (const plat of ['netease', 'tencent', 'kugou', 'qishui']) {
    if (!isMusicSourceEnabled(plat, enabledSources)) {
      entries[plat] = null;
      continue;
    }
    if (isRoomOwner) {
      const roomAccount = room.musicAccounts?.[plat] || null;
      const roomCookie = String(room.musicAccountSecrets?.[plat] || '').trim();
      if (roomAccount && roomCookie && roomAccount.isValid !== false) {
        entries[plat] = {
          source: 'room',
          roomId: room.id,
          accountId: callerAccount?.id || '',
          account: roomAccount,
          cookie: roomCookie,
        };
        continue;
      }
    }
    if (callerAccount?.id) {
      try {
        const saved = await accountMusic.getCredential(callerAccount.id, plat);
        if (saved?.cookie && saved.metadata && saved.metadata.isValid !== false) {
          entries[plat] = {
            source: 'account',
            roomId: '',
            accountId: callerAccount.id,
            account: saved.metadata,
            cookie: saved.cookie,
          };
          continue;
        }
      } catch {
        // Redis 暂不可用时降级跳过账户层兜底
      }
    }
    entries[plat] = null;
  }
  return entries;
}

async function handlePersonalLibraryInvalidation(entry, platform) {
  if (!entry) return;
  if (entry.source === 'room' && entry.roomId) {
    const liveRoom = getRoomInternal(entry.roomId);
    const current = liveRoom?.musicAccounts?.[platform];
    const currentCookie = String(liveRoom?.musicAccountSecrets?.[platform] || '').trim();
    // 仅当当前仍是触发 422 的同一份凭证时才失效，防止并发换绑被旧请求误清
    if (current && currentCookie && currentCookie === String(entry.cookie || '').trim()) {
      patchRoomMusicAccountCache(entry.roomId, platform, { ...current, isValid: false }, { localCookie: null });
      broadcastRoomUpdate(entry.roomId);
    }
  }
  if (entry.accountId) {
    try {
      await accountMusic.markInvalid(entry.accountId, platform, entry.cookie);
    } catch {
      // ignore
    }
  }
}

function attachRequestAbortSignal(req, res) {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => res.off('close', onClose),
  };
}

async function resolvePersonalMusicOwner(req, res) {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return null;
  let account = null;
  try {
    account = await resolveAccountFromRequest(req) || await resolveAnonymousAccount(req);
  } catch {
    account = null;
  }
  if (!account?.id) {
    res.status(401).json({ success: false, code: 'ACCOUNT_AUTH_REQUIRED', error: '请先登录账户' });
    return null;
  }
  try {
    await riskControl.assertAllowed(account.id);
  } catch (error) {
    res.status(error?.status || 403).json({
      success: false,
      code: error?.code || 'ACCOUNT_RESTRICTED',
      error: error?.message || '当前账户暂不可执行该操作',
    });
    return null;
  }
  return { identity, account };
}

app.get('/api/music/my-library/accounts', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitProxyRequest(proxyLimitKey('my-library-accounts', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  const includeInvalid = String(req.query.includeInvalid || '') === '1';
  const entries = await resolveCallerMusicLibraryEntries(req, identity, req.query.roomId);
  const accounts = {
    netease: entries.netease?.account || null,
    tencent: entries.tencent?.account || null,
    kugou: entries.kugou?.account || null,
    qishui: entries.qishui?.account || null,
  };
  if (includeInvalid) {
    try {
      const callerAccount = req.account || req.riskAccount
        || await resolveAccountFromRequest(req)
        || await resolveAnonymousAccount(req);
      if (callerAccount?.id) {
        const stored = await accountMusic.list(callerAccount.id);
        const enabledSources = getRuntimeConfig().musicSourcesEnabled;
        for (const plat of ['netease', 'tencent', 'kugou', 'qishui']) {
          if (!accounts[plat] && stored?.[plat] && isMusicSourceEnabled(plat, enabledSources)) {
            accounts[plat] = stored[plat];
          }
        }
      }
    } catch {
      // ignore fallback errors
    }
  }
  return res.json({ success: true, accounts });
});

app.post('/api/music/my-library/accounts/qr/create', async (req, res) => {
  const owner = await resolvePersonalMusicOwner(req, res);
  if (!owner) return;
  if (!limitContributionQr(`personal-music-qr:${getRequestIpBucket(req)}:${owner.identity.userId}`)) {
    return res.status(429).json({ success: false, error: '操作有点频繁，请稍等一会儿再试' });
  }
  const platform = ['netease', 'tencent', 'kugou', 'qishui'].includes(req.body?.platform) ? req.body.platform : '';
  if (!platform) return res.status(400).json({ success: false, error: '不支持的音源平台' });
  if (!isMusicSourceEnabled(platform, getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ success: false, code: 'MUSIC_SOURCE_DISABLED', error: '该音源当前已关闭' });
  }
  const kugouPlatform = platform === 'kugou'
    ? limitText(req.body?.kugouPlatform || req.body?.edition, 16)
    : '';
  const result = await createManagedMusicQrSession({
    ownerId: owner.identity.userId,
    platform,
    purpose: 'personal',
    kugouPlatform,
  });
  if (!result.ok) {
    return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '二维码生成失败' });
  }
  return res.json({ success: true, data: result.data });
});

app.post('/api/music/my-library/accounts/qr/check', async (req, res) => {
  const owner = await resolvePersonalMusicOwner(req, res);
  if (!owner) return;
  if (!limitContributionQr(`personal-music-check:${getRequestIpBucket(req)}:${owner.identity.userId}`)) {
    return res.status(429).json({ success: false, error: '查询有点频繁，请稍等一会儿再试' });
  }
  const context = {
    sessionId: limitText(req.body?.sessionId, 128),
    ownerId: owner.identity.userId,
    purpose: 'personal',
  };
  const result = await checkManagedMusicQrSession(context);
  if (!result.ok) {
    await releaseManagedMusicQrCredential(context);
    return res.status(result.status || 502).json({ success: false, code: result.code, error: result.error || '扫码状态查询失败' });
  }
  return res.json({ success: true, data: result.data });
});

app.post('/api/music/my-library/accounts/bind', async (req, res) => {
  const owner = await resolvePersonalMusicOwner(req, res);
  if (!owner) return;
  const wantShared = req.body?.shared === true;
  if (wantShared && !getRuntimeConfig().sharedMembershipEnabled) {
    return res.status(403).json({ success: false, error: '共享会员功能当前已关闭' });
  }
  if (!limitContributionBind(`personal-music-bind:${getRequestIpBucket(req)}:${owner.identity.userId}`)) {
    return res.status(429).json({ success: false, error: '提交次数有点多，请稍后再试' });
  }
  const context = {
    sessionId: limitText(req.body?.sessionId, 128),
    ownerId: owner.identity.userId,
    purpose: 'personal',
  };
  const credential = await getManagedMusicQrCredential(context);
  if (!credential.ok) {
    return res.status(400).json({ success: false, error: credential.error });
  }
  const plat = credential.platform;
  if (!isMusicSourceEnabled(plat, getRuntimeConfig().musicSourcesEnabled)) {
    await releaseManagedMusicQrCredential(context);
    return res.status(503).json({ success: false, code: 'MUSIC_SOURCE_DISABLED', error: '该音源当前已关闭' });
  }
  if (!hasRoomCredentialEncryptionKey()) {
    await releaseManagedMusicQrCredential(context);
    return res.status(503).json({ success: false, error: '服务端未配置 ROOM_CREDENTIAL_ENCRYPTION_KEY，暂不能保存账号' });
  }
  try {
    const presence = findUserRoomPresence(owner.identity.userId);
    const providerName = limitText(req.body?.providerName || presence?.userNickname || '', 40);
    const prepared = await preparePersonalMusicAccount({
      accountId: owner.account.id,
      platform: plat,
      cookie: credential.cookie,
      kugouPlatform: credential.kugouPlatform || '',
      providerName,
    });
    if (!prepared.ok) {
      await releaseManagedMusicQrCredential(context);
      return res.status(prepared.status || 400).json({ success: false, code: prepared.code, error: prepared.error || '账号验证失败' });
    }
    let savedAccount = await accountMusic.save(owner.account.id, plat, prepared.data, prepared.cookie);
    incrementMetric('account_music_save_total', { outcome: 'success' });

    let shareIntercepted = false;
    let code;
    let message = '';
    if (!savedAccount.hasVip) {
      message = '账号暂无 VIP，已保存为个人账号，可用于个人歌单与收藏同步（不支持共享）';
    } else if (wantShared) {
      try {
        savedAccount = await accountMusic.setShared(owner.account.id, plat, true);
      } catch (shareErr) {
        if (shareErr?.alreadyShared || shareErr?.code === 'ALREADY_SHARED' || shareErr?.code === 'MUSIC_ALREADY_SHARED') {
          shareIntercepted = true;
          code = shareErr.code;
          message = shareErr.message || '这个账号已经在全站共享啦，已保留个人歌单与收藏同步能力 ♪';
        } else {
          message = `账号已绑定为个人使用，但加入共享失败：${shareErr?.message || '请稍后重试'}`;
        }
      }
    }
    if (owner.account.anonymous) {
      message = [message, '已按设备 Cookie 身份加密保存，清除 Cookie 或换设备后需重新扫码'].filter(Boolean).join('；');
    }
    await finalizeManagedMusicQrCredential(context);
    const accounts = await accountMusic.list(owner.account.id);
    return res.json({
      success: true,
      account: savedAccount,
      accounts,
      shareIntercepted,
      code,
      message: message || undefined,
    });
  } catch (error) {
    await releaseManagedMusicQrCredential(context);
    incrementMetric('account_music_save_total', { outcome: 'failed', code: error?.code || 'storage' });
    return res.status(error?.status || 500).json({
      success: false,
      code: error?.code || 'ACCOUNT_MUSIC_SAVE_FAILED',
      error: error?.message || '个人音源账号绑定失败，请稍后重试',
    });
  }
});

app.post('/api/music/my-library/accounts/:platform/shared', async (req, res) => {
  const owner = await resolvePersonalMusicOwner(req, res);
  if (!owner) return;
  if (!limitContributionBind(`personal-music-share:${getRequestIpBucket(req)}:${owner.identity.userId}`)) {
    return res.status(429).json({ success: false, error: '操作频繁，请稍后再试' });
  }
  const plat = ['netease', 'tencent', 'kugou', 'qishui'].includes(req.params.platform) ? req.params.platform : '';
  if (!plat) return res.status(400).json({ success: false, error: '不支持的音源平台' });
  if (!isMusicSourceEnabled(plat, getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ success: false, code: 'MUSIC_SOURCE_DISABLED', error: '该音源当前已关闭' });
  }
  try {
    const shared = req.body?.shared === true;
    const account = await accountMusic.setShared(owner.account.id, plat, shared);
    const accounts = await accountMusic.list(owner.account.id);
    return res.json({ success: true, account, accounts });
  } catch (error) {
    return res.status(error?.status || 500).json({
      success: false,
      code: error?.code || 'ACCOUNT_MUSIC_SHARE_FAILED',
      alreadyShared: Boolean(error?.alreadyShared || error?.code === 'ALREADY_SHARED' || error?.code === 'MUSIC_ALREADY_SHARED'),
      error: error?.message || '更新共享状态失败',
    });
  }
});

app.delete('/api/music/my-library/accounts/:platform', async (req, res) => {
  const owner = await resolvePersonalMusicOwner(req, res);
  if (!owner) return;
  if (!limitContributionBind(`personal-music-unbind:${getRequestIpBucket(req)}:${owner.identity.userId}`)) {
    return res.status(429).json({ success: false, error: '操作频繁，请稍后再试' });
  }
  const plat = ['netease', 'tencent', 'kugou', 'qishui'].includes(req.params.platform) ? req.params.platform : '';
  if (!plat) return res.status(400).json({ success: false, error: '不支持的音源平台' });
  try {
    const accounts = await accountMusic.remove(owner.account.id, plat);
    return res.json({ success: true, accounts });
  } catch (error) {
    return res.status(error?.status || 500).json({
      success: false,
      code: error?.code || 'ACCOUNT_MUSIC_DELETE_FAILED',
      error: error?.message || '解绑失败，请稍后重试',
    });
  }
});

app.get('/api/music/my-library/overview', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitMyLibraryRequest(proxyLimitKey('my-library-overview', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  const platform = String(req.query.platform || '').trim().toLowerCase();
  if (!['netease', 'tencent', 'kugou', 'qishui'].includes(platform)) {
    return res.status(400).json({ success: false, code: 'INVALID_MUSIC_PLATFORM', error: '不支持的音源平台' });
  }
  if (!isMusicSourceEnabled(platform, getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ success: false, code: 'MUSIC_SOURCE_DISABLED', error: '该音源当前已关闭' });
  }
  const entries = await resolveCallerMusicLibraryEntries(req, identity, req.query.roomId);
  const entry = entries[platform];
  if (!entry?.cookie) {
    return res.status(404).json({
      success: false,
      code: 'MUSIC_ACCOUNT_NOT_BOUND',
      error: '尚未绑定该平台的音乐账号',
    });
  }
  const rawFilter = String(req.query.filter || 'all').trim().toLowerCase();
  const filter = ['all', 'liked', 'created', 'collected'].includes(rawFilter) ? rawFilter : 'all';

  const presence = findUserRoomPresence(identity.userId);
  const { signal, cleanup } = attachRequestAbortSignal(req, res);
  let profileRes;
  let playlistsRes;
  try {
    [profileRes, playlistsRes] = await runWithMetingRequestContext(
      {
        userId: identity.userId,
        userNickname: presence?.userNickname || '',
        clientIp: getRequestIp(req),
        roomId: entry.roomId || presence?.roomId || '',
        roomName: presence?.roomName || '',
      },
      () => Promise.all([
        fetchMetingUserProfile(platform, entry.cookie, { kugouPlatform: entry.account?.kugouPlatform || '', signal }),
        fetchMetingUserPlaylists(platform, entry.cookie, filter, { kugouPlatform: entry.account?.kugouPlatform || '', signal }),
      ]),
    );
  } finally {
    cleanup();
  }
  if (signal.aborted || res.writableEnded) return;

  if (!playlistsRes.ok) {
    if (playlistsRes.code === 'MUSIC_ACCOUNT_INVALID') {
      await handlePersonalLibraryInvalidation(entry, platform);
    }
    return res.status(playlistsRes.status || 502).json({
      success: false,
      code: playlistsRes.code,
      error: playlistsRes.error || '个人歌单加载失败',
    });
  }
  if (!profileRes.ok && profileRes.code === 'MUSIC_ACCOUNT_INVALID') {
    await handlePersonalLibraryInvalidation(entry, platform);
    return res.status(422).json({
      success: false,
      code: 'MUSIC_ACCOUNT_INVALID',
      error: profileRes.error || '该平台登录态已失效，请重新扫码绑定',
    });
  }

  const profile = normalizePersonalLibraryProfile(
    profileRes.ok ? profileRes.data : null,
    platform,
    entry.account,
  );
  return res.json({
    success: true,
    data: {
      platform,
      account: entry.account,
      profile,
      playlists: playlistsRes.data || [],
    },
  });
});

app.get('/api/music/my-library/playlist', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitMyLibraryRequest(proxyLimitKey('my-library-playlist', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  const platform = String(req.query.platform || '').trim().toLowerCase();
  const rawPlaylistId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  if (!['netease', 'tencent', 'kugou', 'qishui'].includes(platform)) {
    return res.status(400).json({ success: false, code: 'INVALID_MUSIC_PLATFORM', error: '不支持的音源平台' });
  }
  if (!rawPlaylistId || rawPlaylistId.length > 256 || /[\s?&#\r\n\u0000-\u001f\u007f]/.test(rawPlaylistId)) {
    return res.status(400).json({ success: false, code: 'INVALID_PLAYLIST_ID', error: '歌单 ID 无效' });
  }
  const playlistId = rawPlaylistId;
  if (!isMusicSourceEnabled(platform, getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ success: false, code: 'MUSIC_SOURCE_DISABLED', error: '该音源当前已关闭' });
  }
  const entries = await resolveCallerMusicLibraryEntries(req, identity, req.query.roomId);
  const entry = entries[platform];
  if (!entry?.cookie) {
    return res.status(404).json({
      success: false,
      code: 'MUSIC_ACCOUNT_NOT_BOUND',
      error: '尚未绑定该平台的音乐账号',
    });
  }

  const presence = findUserRoomPresence(identity.userId);
  const { signal, cleanup } = attachRequestAbortSignal(req, res);
  let tracksRes;
  try {
    tracksRes = await runWithMetingRequestContext(
      {
        userId: identity.userId,
        userNickname: presence?.userNickname || '',
        clientIp: getRequestIp(req),
        roomId: entry.roomId || presence?.roomId || '',
        roomName: presence?.roomName || '',
      },
      () => fetchMetingUserPlaylistTracks(platform, entry.cookie, playlistId, { kugouPlatform: entry.account?.kugouPlatform || '', signal }),
    );
  } finally {
    cleanup();
  }
  if (signal.aborted || res.writableEnded) return;

  if (!tracksRes.ok) {
    if (tracksRes.code === 'MUSIC_ACCOUNT_INVALID') {
      await handlePersonalLibraryInvalidation(entry, platform);
    }
    return res.status(tracksRes.status || 502).json({
      success: false,
      code: tracksRes.code,
      error: tracksRes.error || '歌单曲目加载失败',
    });
  }

  const songs = filterSongPayloadByArtist(
    tracksRes.data || [],
    getRuntimeConfig().blockedArtistKeywords,
  );
  return res.json({
    success: true,
    data: {
      platform,
      playlistId,
      songs,
      total: songs.length,
    },
  });
});

const USER_CLOUD_PREVIEW_TTL_MS = 30 * 60 * 1000;
const USER_CLOUD_PREVIEW_MAX_USERS = 1000;
const USER_CLOUD_PREVIEW_MAX_IDS_PER_USER = 20_000;
const USER_CLOUD_MAX_OFFSET = 100_000;
const USER_CLOUD_MAX_LIMIT = 5000;
const recentUserCloudSongIds = new Map();

function rememberUserCloudSongIds(userId, songs, { merge = false } = {}) {
  const uid = String(userId || '').trim();
  if (!uid || !Array.isArray(songs) || songs.length === 0) return;
  const existing = merge ? recentUserCloudSongIds.get(uid) : null;
  const ids = existing && Date.now() <= existing.expiresAt ? new Set(existing.ids) : new Set();
  for (const song of songs) {
    const id = String(song?.id || '').trim();
    if (!id) continue;
    ids.add(id);
    if (ids.size >= USER_CLOUD_PREVIEW_MAX_IDS_PER_USER) break;
  }
  if (!ids.size) return;
  recentUserCloudSongIds.delete(uid);
  recentUserCloudSongIds.set(uid, { ids, expiresAt: Date.now() + USER_CLOUD_PREVIEW_TTL_MS });
  while (recentUserCloudSongIds.size > USER_CLOUD_PREVIEW_MAX_USERS) {
    const oldest = recentUserCloudSongIds.keys().next().value;
    if (oldest === undefined) break;
    recentUserCloudSongIds.delete(oldest);
  }
}

function hasRecentUserCloudSongId(userId, songId) {
  const uid = String(userId || '').trim();
  const sid = String(songId || '').trim();
  if (!uid || !sid) return false;
  const entry = recentUserCloudSongIds.get(uid);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    recentUserCloudSongIds.delete(uid);
    return false;
  }
  return entry.ids.has(sid);
}

const USER_CLOUD_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const USER_CLOUD_SYNC_MAX_OWNERS = 500;
const userCloudIndexSyncedAt = new Map();
const userCloudIndexSyncInFlight = new Map();

function buildCloudOwnerKeys(userId = '', accountId = '') {
  const keys = [];
  const cleanAccountId = String(accountId || '').trim();
  const cleanUserId = String(userId || '').trim();
  if (cleanAccountId) keys.push(`acct:${cleanAccountId}`);
  if (cleanUserId) keys.push(`uid:${cleanUserId}`);
  return keys;
}

function rememberCloudSongIdsPersistent({ userId = '', accountId = '', songs = [], merge = false } = {}) {
  const ids = [];
  for (const item of (Array.isArray(songs) ? songs : [songs])) {
    const id = typeof item === 'string' ? item.trim() : String(item?.id || '').trim();
    if (id) ids.push(id);
  }
  if (ids.length === 0) return;
  if (userId) {
    rememberUserCloudSongIds(userId, ids.map((id) => ({ id })), { merge });
  }
  const keys = buildCloudOwnerKeys(userId, accountId);
  if (keys.length > 0) {
    void rememberUserNeteaseCloudSongIds(keys, ids);
  }
}

async function hasKnownUserCloudSongId({ userId = '', accountId = '', songId = '' } = {}) {
  const cleanSongId = String(songId || '').trim();
  if (!cleanSongId) return false;
  if (userId && hasRecentUserCloudSongId(userId, cleanSongId)) return true;
  const keys = buildCloudOwnerKeys(userId, accountId);
  if (keys.length === 0) return false;
  const found = await hasUserNeteaseCloudSongId(keys, cleanSongId);
  if (found && userId) {
    rememberUserCloudSongIds(userId, [{ id: cleanSongId }], { merge: true });
  }
  return found;
}

async function syncUserNeteaseCloudIndex({ owner, entry, targetSongId, requestPresence, clientIp }) {
  const syncKey = String(entry?.accountId || owner?.accountId || owner?.userId || '').trim();
  if (!syncKey || !entry?.cookie) return false;

  const lastSyncedAt = userCloudIndexSyncedAt.get(syncKey) || 0;
  if (Date.now() - lastSyncedAt < USER_CLOUD_SYNC_COOLDOWN_MS) {
    return hasKnownUserCloudSongId({
      userId: owner.userId,
      accountId: owner.accountId || entry.accountId || '',
      songId: targetSongId,
    });
  }

  let syncTask = userCloudIndexSyncInFlight.get(syncKey);
  if (!syncTask) {
    syncTask = (async () => {
      const collected = [];
      const collectedSet = new Set();
      let offset = 0;
      let syncedOk = false;
      for (let page = 0; page < 2; page += 1) {
        const cloudRes = await runWithMetingRequestContext(
          {
            userId: owner.userId || '',
            userNickname: requestPresence?.userNickname || '',
            clientIp: clientIp || '',
            roomId: entry.roomId || requestPresence?.roomId || '',
            roomName: requestPresence?.roomName || '',
          },
          () => fetchMetingUserCloud(entry.cookie, { offset, limit: USER_CLOUD_MAX_LIMIT }),
        );
        if (!cloudRes?.ok) {
          if (cloudRes?.code === 'MUSIC_ACCOUNT_INVALID') {
            await handlePersonalLibraryInvalidation(entry, 'netease');
          }
          break;
        }
        syncedOk = true;
        const pageSongs = Array.isArray(cloudRes.data?.songs) ? cloudRes.data.songs : [];
        for (const item of pageSongs) {
          const sid = String(item?.id || '').trim();
          if (sid && !collectedSet.has(sid)) {
            collectedSet.add(sid);
            collected.push(sid);
          }
        }
        if (!cloudRes.data?.hasMore || pageSongs.length === 0) break;
        const nextOffset = Number(cloudRes.data?.nextOffset ?? (offset + pageSongs.length));
        if (!Number.isFinite(nextOffset) || nextOffset <= offset) break;
        offset = nextOffset;
      }
      if (syncedOk) {
        if (collected.length > 0) {
          rememberCloudSongIdsPersistent({
            userId: owner.userId,
            accountId: owner.accountId || entry.accountId || '',
            songs: collected,
            merge: true,
          });
        }
        userCloudIndexSyncedAt.delete(syncKey);
        userCloudIndexSyncedAt.set(syncKey, Date.now());
        while (userCloudIndexSyncedAt.size > USER_CLOUD_SYNC_MAX_OWNERS) {
          const oldest = userCloudIndexSyncedAt.keys().next().value;
          if (oldest === undefined) break;
          userCloudIndexSyncedAt.delete(oldest);
        }
      }
      return collectedSet;
    })()
      .catch(() => new Set())
      .finally(() => {
        if (userCloudIndexSyncInFlight.get(syncKey) === syncTask) {
          userCloudIndexSyncInFlight.delete(syncKey);
        }
      });
    userCloudIndexSyncInFlight.set(syncKey, syncTask);
  }

  const syncedIds = await syncTask;
  if (syncedIds.has(targetSongId)) return true;
  return hasKnownUserCloudSongId({
    userId: owner.userId,
    accountId: owner.accountId || entry.accountId || '',
    songId: targetSongId,
  });
}

async function resolveLegacyNeteaseCloudFallback({ req, identity, reqAccountId, requestPresence, targetSongId }) {
  const candidates = [];
  const seenCandidates = new Set();
  const pushCandidate = (candidate) => {
    const uid = String(candidate?.userId || '').trim();
    const aid = String(candidate?.accountId || '').trim();
    const key = `${uid}:${aid}`;
    if ((!uid && !aid) || seenCandidates.has(key)) return;
    seenCandidates.add(key);
    candidates.push({
      userId: uid,
      accountId: aid,
      roomId: String(candidate?.roomId || '').trim().toUpperCase(),
      isCaller: Boolean(candidate?.isCaller),
    });
  };

  if (requestPresence?.roomId) {
    const roomCloudCtx = getRoomTrackCloudContext(requestPresence.roomId, targetSongId);
    if (roomCloudCtx?.activeRequesterOwner) {
      pushCandidate({ ...roomCloudCtx.activeRequesterOwner, roomId: requestPresence.roomId });
    }
    if (roomCloudCtx?.historyCloudOwner) {
      pushCandidate({ ...roomCloudCtx.historyCloudOwner, roomId: requestPresence.roomId });
    }
  }
  pushCandidate({
    userId: identity.userId,
    accountId: reqAccountId,
    roomId: requestPresence?.roomId || '',
    isCaller: true,
  });

  const clientIp = getRequestIp(req);
  for (const candidate of candidates) {
    let entry = await resolveNeteaseCredentialForOwner({
      roomId: candidate.roomId,
      userId: candidate.userId,
      accountId: candidate.accountId,
    });
    if (!entry?.cookie && candidate.isCaller) {
      const callerEntries = await resolveCallerMusicLibraryEntries(req, identity, candidate.roomId);
      entry = callerEntries.netease || null;
    }
    if (!entry?.cookie) continue;

    const ownerAccountId = candidate.accountId || entry.accountId || '';
    const verified = await hasKnownUserCloudSongId({
      userId: candidate.userId,
      accountId: ownerAccountId,
      songId: targetSongId,
    }) || await syncUserNeteaseCloudIndex({
      owner: { userId: candidate.userId, accountId: ownerAccountId },
      entry,
      targetSongId,
      requestPresence,
      clientIp,
    });

    if (verified) {
      return {
        owner: { userId: candidate.userId, accountId: ownerAccountId },
        entry,
        scope: candidate.isCaller && !requestPresence?.roomId ? identity.userId : '',
      };
    }
  }
  return null;
}

async function resolveVerifiedCloudOwnerForAdd({ roomId = '', userId = '', accountId = '', song = null, credCache = null } = {}) {
  if (!song || song.source !== 'netease') return null;
  const songId = String(song.id || '').trim();
  if (!songId) return null;

  const cleanUserId = String(userId || '').trim();
  const cleanAccountId = String(accountId || '').trim();
  const historyOwner = roomId ? getRoomHistoryCloudTrackOwner(roomId, songId) : null;
  const knownUserCloud = await hasKnownUserCloudSongId({
    userId: cleanUserId,
    accountId: cleanAccountId,
    songId,
  });
  const isCloudCandidate = song.isCloud === true || knownUserCloud || Boolean(historyOwner);
  if (!isCloudCandidate) return null;

  const resolveCredCached = async (targetRoomId, targetUserId, targetAccountId) => {
    const cacheKey = `${targetRoomId}:${targetUserId}:${targetAccountId}`;
    if (credCache && credCache.has(cacheKey)) return credCache.get(cacheKey);
    const cred = await resolveNeteaseCredentialForOwner({
      roomId: targetRoomId,
      userId: targetUserId,
      accountId: targetAccountId,
    });
    if (credCache) credCache.set(cacheKey, cred);
    return cred;
  };

  // 若曲目来自他人上传的房间历史，且不在当前操作者的云盘索引中，优先使用原上传者的凭证复播
  if (!knownUserCloud && historyOwner && historyOwner.userId && historyOwner.userId !== cleanUserId) {
    const ownerCred = await resolveCredCached(roomId, historyOwner.userId, historyOwner.accountId);
    if (ownerCred?.cookie) {
      return {
        userId: historyOwner.userId,
        accountId: historyOwner.accountId || ownerCred.accountId || '',
      };
    }
  }

  // 操作者本人的云盘/收藏/历史复播
  const callerMayOwn = knownUserCloud
    || song.isCloud === true
    || (historyOwner && historyOwner.userId === cleanUserId);
  if (callerMayOwn) {
    const callerCred = await resolveCredCached(roomId, cleanUserId, cleanAccountId);
    if (callerCred?.cookie) {
      if (!historyOwner || historyOwner.userId === cleanUserId) {
        rememberCloudSongIdsPersistent({
          userId: cleanUserId,
          accountId: cleanAccountId || callerCred.accountId || '',
          songs: [songId],
          merge: true,
        });
      }
      return {
        userId: cleanUserId,
        accountId: cleanAccountId || callerCred.accountId || '',
      };
    }
  }

  // 回退：原上传者仍在房内或为房主
  if (historyOwner) {
    const ownerCred = await resolveCredCached(roomId, historyOwner.userId, historyOwner.accountId);
    if (ownerCred?.cookie) {
      return {
        userId: historyOwner.userId,
        accountId: historyOwner.accountId || ownerCred.accountId || '',
      };
    }
  }

  return null;
}

async function resolveNeteaseCredentialForOwner({ roomId = '', userId = '', accountId = '' } = {}) {
  const normalizedRoomId = String(roomId || '').trim().toUpperCase();
  const cleanUserId = String(userId || '').trim();
  const cleanAccountId = String(accountId || '').trim();
  if (normalizedRoomId && cleanUserId) {
    const room = getRoomInternal(normalizedRoomId);
    if (room && room.creatorId === cleanUserId) {
      const roomAccount = room.musicAccounts?.netease || null;
      const roomCookie = String(room.musicAccountSecrets?.netease || '').trim();
      if (roomAccount && roomCookie && roomAccount.isValid !== false) {
        return {
          source: 'room',
          roomId: room.id,
          accountId: cleanAccountId,
          account: roomAccount,
          cookie: roomCookie,
        };
      }
    }
  }
  if (cleanAccountId) {
    try {
      const saved = await accountMusic.getCredential(cleanAccountId, 'netease');
      if (saved?.cookie && saved.metadata && saved.metadata.isValid !== false) {
        return {
          source: 'account',
          roomId: '',
          accountId: cleanAccountId,
          account: saved.metadata,
          cookie: saved.cookie,
        };
      }
    } catch {
      // Redis 暂不可用时静默回退，不影响公共取链
    }
  }
  return null;
}

app.get('/api/music/my-library/cloud', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitMyLibraryRequest(proxyLimitKey('my-library-cloud', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  if (!isMusicSourceEnabled('netease', getRuntimeConfig().musicSourcesEnabled)) {
    return res.status(503).json({ success: false, code: 'MUSIC_SOURCE_DISABLED', error: '网易云音源当前已关闭' });
  }
  const entries = await resolveCallerMusicLibraryEntries(req, identity, req.query.roomId);
  const entry = entries.netease;
  if (!entry?.cookie) {
    return res.status(404).json({
      success: false,
      code: 'MUSIC_ACCOUNT_NOT_BOUND',
      error: '尚未绑定网易云音乐账号',
    });
  }

  const rawOffset = req.query.offset;
  const rawLimit = req.query.limit;
  let offset = 0;
  let limit;
  if (rawOffset !== undefined && rawOffset !== '') {
    if (!/^\d+$/.test(String(rawOffset))) {
      return res.status(400).json({ success: false, code: 'INVALID_PAGINATION', error: '云盘分页 offset 参数无效' });
    }
    offset = Number(rawOffset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > USER_CLOUD_MAX_OFFSET) {
      return res.status(400).json({ success: false, code: 'INVALID_PAGINATION', error: '云盘分页 offset 超出范围' });
    }
  }
  if (rawLimit !== undefined && rawLimit !== '') {
    if (!/^\d+$/.test(String(rawLimit))) {
      return res.status(400).json({ success: false, code: 'INVALID_PAGINATION', error: '云盘分页 limit 参数无效' });
    }
    limit = Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > USER_CLOUD_MAX_LIMIT) {
      return res.status(400).json({ success: false, code: 'INVALID_PAGINATION', error: '云盘分页 limit 超出范围' });
    }
  }

  const presence = findUserRoomPresence(identity.userId);
  const { signal, cleanup } = attachRequestAbortSignal(req, res);
  let cloudRes;
  try {
    cloudRes = await runWithMetingRequestContext(
      {
        userId: identity.userId,
        userNickname: presence?.userNickname || '',
        clientIp: getRequestIp(req),
        roomId: entry.roomId || presence?.roomId || '',
        roomName: presence?.roomName || '',
      },
      () => fetchMetingUserCloud(entry.cookie, { offset, limit, signal }),
    );
  } finally {
    cleanup();
  }
  if (signal.aborted || res.writableEnded) return;

  if (!cloudRes.ok) {
    if (cloudRes.code === 'MUSIC_ACCOUNT_INVALID') {
      await handlePersonalLibraryInvalidation(entry, 'netease');
    }
    return res.status(cloudRes.status || 502).json({
      success: false,
      code: cloudRes.code,
      error: cloudRes.error || '网易云云盘加载失败',
    });
  }

  const songs = filterSongPayloadByArtist(
    cloudRes.data?.songs || [],
    getRuntimeConfig().blockedArtistKeywords,
  );
  rememberCloudSongIdsPersistent({
    userId: identity.userId,
    accountId: entry.accountId || '',
    songs,
    merge: offset > 0,
  });
  const nextOffset = Number(cloudRes.data?.nextOffset ?? (offset + songs.length)) || (offset + songs.length);
  return res.json({
    success: true,
    data: {
      platform: 'netease',
      songs,
      total: Number(cloudRes.data?.total ?? nextOffset) || nextOffset,
      size: Number(cloudRes.data?.size || 0) || 0,
      maxSize: Number(cloudRes.data?.maxSize || 0) || 0,
      offset,
      nextOffset,
      hasMore: Boolean(cloudRes.data?.hasMore),
    },
  });
});

/** 酷狗音乐详情兼容接口：默认走 Meting，自定义接口由 Meting 上游层兜底。 */
async function handleKugouSong(req, res) {
  if (!requireSessionIdentity(req, res)) return;
  if (!isMusicSourceEnabled('kugou', getRuntimeConfig().musicSourcesEnabled)) return res.status(503).json({ error: '酷狗音源已关闭' });
  if (!limitProxyRequest(proxyLimitKey('kugou-song', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const id = String(req.query.id || '').trim();
  if (!id) return res.status(400).json({ error: '缺少歌曲 id' });

  try {
    const response = await fetchMetingApi({ server: 'kugou', type: 'song', id });
    if (!response.ok) return res.status(response.status).json({ error: '歌曲不存在或接口未返回可用结果' });
    const data = await response.json();
    const detail = Array.isArray(data) ? data[0] : data;
    if (!detail || typeof detail !== 'object') {
      return res.status(404).json({ error: '歌曲不存在或接口未返回可用结果' });
    }
    return res.json(normalizeMetingSongIds({ id, source: 'kugou', ...detail }, 'kugou'));
  } catch (err) {
    console.error('Kugou song error:', err.message);
    res.status(502).json({ error: '酷狗音乐获取失败' });
  }
}

app.get('/api/music/kugou/song', handleKugouSong);

const IDENTITY_UID_COOKIE = 'openmusic_uid';
const IDENTITY_TOKEN_COOKIE = 'openmusic_token';
const DEVICE_ID_COOKIE = 'openmusic_did';
const GUEST_HANDOFF_COOKIE = 'openmusic_guest_handoff';
const GUEST_HANDOFF_TTL_SEC = 10 * 60;
const IDENTITY_COOKIE_MAX_AGE_SEC = SESSION_TTL_SEC;

function parseCookieHeader(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq);
    const value = trimmed.slice(eq + 1);
    try {
      out[decodeURIComponent(key)] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function sanitizeClientId(value) {
  const id = String(value || '').trim();
  return /^[a-zA-Z0-9_-]{8,64}$/.test(id) ? id : '';
}

/** 签名格式：`iat.hmac(userId.iat)`，带过期时间 */
function signClientId(clientId, iat = Math.floor(Date.now() / 1000)) {
  const issuedAt = Math.floor(Number(iat) || Date.now() / 1000);
  const payload = `${clientId}.${issuedAt}`;
  const sig = createHmac('sha256', CLIENT_ID_SECRET).update(payload).digest('base64url');
  return `${issuedAt}.${sig}`;
}

/**
 * @returns {{ userId: string, iat: number, expiresAt: number } | null}
 */
function verifyClientToken(clientId, token) {
  const id = sanitizeClientId(clientId);
  const rawToken = String(token || '').trim();
  if (!id || !rawToken) return null;

  const dot = rawToken.indexOf('.');
  if (dot <= 0) return null;

  const iat = Number(rawToken.slice(0, dot));
  const sig = rawToken.slice(dot + 1);
  if (!Number.isFinite(iat) || iat <= 0 || !sig) return null;

  try {
    const expected = Buffer.from(
      createHmac('sha256', CLIENT_ID_SECRET).update(`${id}.${iat}`).digest('base64url'),
    );
    const actual = Buffer.from(sig);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  } catch {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  if (iat > now + 60) return null;
  if (now - iat > SESSION_TTL_SEC) return null;

  return { userId: id, iat, expiresAt: iat + SESSION_TTL_SEC };
}

function createServerClientId() {
  return randomBytes(18).toString('base64url');
}

function setIdentityCookieHeaders(res, userId, token, deviceId = null) {
  // 生产环境默认强制 Secure，避免反代漏传 X-Forwarded-Proto 时静默降级。
  // 临时 HTTP 部署必须由管理员显式允许不安全 Cookie。
  const useSecureCookie = (IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure;
  const secure = useSecureCookie ? '; Secure' : '';
  const origin = res.req?.headers?.origin;
  // 同主机跨端口（Flutter :57920 → API :4000）仍是 same-site，Lax 即可。
  // SameSite=None 必须带 Secure；本地 HTTP 若写 None 无 Secure，Chrome 会直接丢弃 Cookie。
  const sameSite = (useSecureCookie && !IS_PRODUCTION && isLocalDevOrigin(origin))
    ? 'SameSite=None'
    : 'SameSite=Lax';
  const base = `Path=/; Max-Age=${IDENTITY_COOKIE_MAX_AGE_SEC}; HttpOnly; ${sameSite}${secure}`;
  const cookies = [
    `${IDENTITY_UID_COOKIE}=${encodeURIComponent(userId)}; ${base}`,
    `${IDENTITY_TOKEN_COOKIE}=${encodeURIComponent(token)}; ${base}`,
  ];
  const did = sanitizeDeviceId(deviceId);
  if (did) {
    cookies.push(`${DEVICE_ID_COOKIE}=${encodeURIComponent(did)}; ${base}`);
  }
  appendSetCookieHeaders(res, cookies);
}

function clearIdentityCookieHeaders(res) {
  const useSecureCookie = (IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure;
  const secure = useSecureCookie ? '; Secure' : '';
  appendSetCookieHeaders(res, [IDENTITY_UID_COOKIE, IDENTITY_TOKEN_COOKIE, DEVICE_ID_COOKIE].map(name =>
    `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`));
}

function appendSetCookieHeaders(res, cookies) {
  const existing = res.getHeader('Set-Cookie');
  const current = Array.isArray(existing)
    ? existing
    : existing
      ? [String(existing)]
      : [];
  res.setHeader('Set-Cookie', [...current, ...cookies]);
}

function accountCookieBase(res, maxAgeSec) {
  const useSecureCookie = (IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure;
  const secure = useSecureCookie ? '; Secure' : '';
  return `Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${secure}`;
}

function setAccountSessionCookie(res, session) {
  const accessAge = Math.max(0, Math.min(ACCOUNT_SESSION_TTL_SEC, Math.floor((session.expiresAt - Date.now()) / 1000)));
  const refreshAge = Math.max(0, Math.floor((session.refreshExpiresAt - Date.now()) / 1000));
  const secure = ((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : '';
  appendSetCookieHeaders(res, [
    `${ACCOUNT_SESSION_COOKIE}=${encodeURIComponent(session.accessToken)}; ${accountCookieBase(res, accessAge)}`,
    `${ACCOUNT_REFRESH_COOKIE}=${encodeURIComponent(session.refreshToken)}; Path=/api/auth; Max-Age=${refreshAge}; HttpOnly; SameSite=Strict${secure}`,
  ]);
}

function clearAccountSessionCookie(res, clearRefresh = false) {
  appendSetCookieHeaders(res, [
    `${ACCOUNT_SESSION_COOKIE}=; ${accountCookieBase(res, 0)}`,
  ]);
  if (clearRefresh) {
    const secure = ((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : '';
    appendSetCookieHeaders(res, [`${ACCOUNT_REFRESH_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Strict${secure}`]);
  }
}

function accountOAuthCookieName(provider) {
  return `openmusic_account_oauth_${provider}`;
}

function setAccountOAuthCookie(res, provider, token) {
  const secure = ((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : '';
  appendSetCookieHeaders(res, [`${accountOAuthCookieName(provider)}=${token}; Path=/api/auth/${provider}; Max-Age=${token ? 600 : 0}; HttpOnly; SameSite=Lax${secure}`]);
}

function accountOAuthChallengeKey(provider, token) {
  return `openmusic:account:oauth-challenge:${provider}:${createHash('sha256').update(token).digest('hex')}`;
}

async function issueAccountOAuthState(req, res, provider, signState, payload) {
  const store = getRedisClient();
  if (!isRedisEnabled() || !store) throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
  const token = randomBytes(32).toString('base64url');
  const client = normalizeOAuthClientType(payload.client);
  const nativeClient = isNativeOAuthClient(client);
  const deviceKey = payload.purpose === 'account-login'
    ? (req.headers?.['x-openmusic-device'] !== undefined ? loginDeviceKey(req) : readLoginDeviceCookie(req)) : undefined;
  const statePayload = { ...payload };
  if (nativeClient) statePayload.client = client;
  else delete statePayload.client;
  const state = signState({ ...statePayload, ...(deviceKey ? { deviceKey } : {}), nonce: randomBytes(24).toString('base64url') });
  try {
    if (nativeClient) {
      await saveClientOAuthState(store, {
        provider,
        state,
        challengeToken: token,
        client,
        purpose: payload.purpose,
        returnPath: payload.returnPath,
      });
    } else {
      const saved = await store.set(accountOAuthChallengeKey(provider, token), createHash('sha256').update(state).digest('hex'), { NX: true, EX: 600 });
      if (saved !== 'OK') throw new Error('challenge not saved');
    }
  } catch {
    throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
  }
  setAccountOAuthCookie(res, provider, token);
  return state;
}

function sendClientOAuthHandoffResponse(res, { provider, client, deepLinkUrl, outcome = 'ok' }) {
  const { html, csp } = renderClientOAuthHandoffPage({ provider, client, deepLinkUrl, outcome });
  res.setHeader('Cache-Control', 'no-store, no-cache, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Security-Policy', csp);
  return res.status(200).type('html').send(html);
}

async function completeClientOAuthCallback({
  res,
  provider,
  state,
  clientState,
  returnPath,
  outcome = 'ok',
  reason = '',
  profile = null,
}) {
  const store = getRedisClient();
  if (!isRedisEnabled() || !store) {
    throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
  }
  const ticket = await issueClientOAuthHandoff(store, {
    provider,
    challengeHash: clientState.challengeHash,
    client: state.client,
    purpose: state.purpose,
    returnPath,
    outcome,
    reason,
    profile,
    accountId: state.accountId || '',
    userId: state.userId || '',
    roomId: state.roomId || '',
    deviceKey: state.deviceKey || null,
  });
  const deepLinkUrl = buildClientOAuthCallbackUrl({
    provider,
    ticket,
    purpose: state.purpose,
  });
  return sendClientOAuthHandoffResponse(res, {
    provider,
    client: state.client,
    deepLinkUrl,
    outcome,
  });
}

function sameNormalizedDeviceKey(a, b) {
  if (!a || !b) return false;
  return a.kty === b.kty && a.crv === b.crv && a.x === b.x && a.y === b.y;
}

async function handleClientOAuthExchange(req, res, provider) {
  const isGithub = provider === 'github';
  const configured = isGithub ? isGithubConfigured() : isLinuxdoConfigured();
  if (!configured) {
    return res.status(400).json({ error: `${isGithub ? 'GitHub' : 'Linux.do'} 登录未配置`, code: 'OAUTH_NOT_CONFIGURED' });
  }
  const allowed = isGithub
    ? limitGithubAuth(`github-client-exchange:${getRequestIpBucket(req)}`)
    : limitLinuxdoAuth(`linuxdo-client-exchange:${getRequestIpBucket(req)}`);
  if (!allowed) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试', code: 'RATE_LIMITED' });
  }
  const store = getRedisClient();
  if (!isRedisEnabled() || !store) {
    return sendAccountAuthError(res, new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503));
  }
  const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : '';
  const challengeToken = parseCookieHeader(req.headers?.cookie || '')[accountOAuthCookieName(provider)] || '';
  if (!isValidOpaqueOAuthToken(ticket) || !isValidOpaqueOAuthToken(challengeToken)) {
    return res.status(400).json({ error: '授权已过期或会话已变化，请重新登录', code: 'OAUTH_HANDOFF_EXPIRED' });
  }

  let consumed;
  try {
    consumed = await consumeClientOAuthHandoff(store, { provider, ticket, challengeToken });
  } catch {
    return sendAccountAuthError(res, new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503));
  }
  if (consumed.status !== 'ok' || !consumed.handoff) {
    return res.status(400).json({ error: '授权已过期或会话已变化，请重新登录', code: 'OAUTH_HANDOFF_EXPIRED' });
  }

  const handoff = consumed.handoff;
  setAccountOAuthCookie(res, provider, '');
  const returnPath = isGithub ? sanitizeGithubReturnPath(handoff.returnPath) : sanitizeReturnPath(handoff.returnPath);

  if (handoff.outcome !== 'ok' || !handoff.profile?.id) {
    const reason = handoff.reason || 'error';
    const result = handoff.purpose === 'account-login' || handoff.purpose === 'account-bind'
      ? `${provider}_${reason}`
      : reason;
    return res.status(400).json({
      ok: false,
      purpose: handoff.purpose,
      result,
      returnPath,
      error: `${isGithub ? 'GitHub' : 'Linux.do'} 登录失败，请稍后重试`,
      code: 'OAUTH_FAILED',
    });
  }

  const profile = handoff.profile;
  if (handoff.purpose === 'account-login' || handoff.purpose === 'account-bind') {
    try {
      let account;
      let sessionToken = null;
      if (handoff.purpose === 'account-bind') {
        const current = await requireAccountSession(req, res);
        if (!current) return;
        await verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { ip: getRequestIp(req) });
        if (current.id !== handoff.accountId) {
          return res.status(409).json({
            ok: false,
            purpose: handoff.purpose,
            result: `${provider}_expired`,
            returnPath,
            error: '账户会话已变化，请重新绑定',
            code: 'ACCOUNT_SESSION_CHANGED',
          });
        }
        account = await bindExternalIdentity(current.id, {
          provider,
          subject: profile.id,
          profile,
        });
      } else {
        const exchangeDeviceKey = req.headers?.['x-openmusic-device'] !== undefined
          ? loginDeviceKey(req)
          : readLoginDeviceCookie(req);
        const startDeviceKey = handoff.deviceKey ? normalizeDeviceKey(handoff.deviceKey) : undefined;
        if (startDeviceKey && (!exchangeDeviceKey || !sameNormalizedDeviceKey(startDeviceKey, exchangeDeviceKey))) {
          throw new DeviceProofError();
        }
        const result = await loginOrRegisterExternalIdentity({
          provider,
          subject: profile.id,
          profile,
        });
        account = result.account;
        req.oauthDeviceKey = exchangeDeviceKey || startDeviceKey;
        sessionToken = await createTrackedAccountSession(req, account, provider, result.created);
        await syncAccountRoomIdentity(req, res, account);
        await replaceAccountSession(req, res, sessionToken);
      }
      recordAccountAuthMetric(handoff.purpose.replace('account-', `${provider}_`), 'success');
      return res.json({
        ok: true,
        purpose: handoff.purpose,
        result: handoff.purpose === 'account-bind' ? `${provider}_bound` : `${provider}_logged_in`,
        returnPath,
        account: publicAccount(account),
        ...(sessionToken ? { session: accountSessionMetadata(sessionToken) } : {}),
      });
    } catch (error) {
      reportOAuthFailure(provider, oauthFailureDetails(error, 'account_session'));
      if (error instanceof DeviceProofError) {
        return sendAccountAuthError(res, error);
      }
      const conflict = error instanceof AccountAuthError && ['IDENTITY_ALREADY_BOUND', 'PROVIDER_ALREADY_BOUND'].includes(error.code);
      recordAccountAuthMetric(handoff.purpose.replace('account-', `${provider}_`), error instanceof AccountAuthError ? error.code : 'error');
      return res.status(conflict ? 409 : (error instanceof AccountAuthError ? error.status : 500)).json({
        ok: false,
        purpose: handoff.purpose,
        result: conflict ? `${provider}_conflict` : `${provider}_error`,
        returnPath,
        error: conflict
          ? `这个 ${isGithub ? 'GitHub' : 'Linux.do'} 身份已被其他账户绑定`
          : (error instanceof AccountAuthError ? error.message : `${isGithub ? 'GitHub' : 'Linux.do'} 登录失败，请稍后重试`),
        code: error instanceof AccountAuthError ? error.code : 'OAUTH_FAILED',
      });
    }
  }

  if (handoff.purpose === 'bind') {
    const identity = resolveIdentityFromRequest(req);
    if (!identity?.userId || identity.userId !== handoff.userId) {
      return res.status(409).json({ ok: false, purpose: 'bind', result: 'expired', returnPath, error: '登录已过期或身份已变化，请重试' });
    }
    const room = getRoomInternal(handoff.roomId);
    if (!room || room.creatorId !== identity.userId) {
      return res.status(403).json({ ok: false, purpose: 'bind', result: 'denied', returnPath, error: '只有房主本人可以绑定该账号' });
    }
    try {
      if (isGithub) await bindGithubToUser(profile.id, identity.userId, profile, handoff.roomId);
      else await bindLinuxdoToUser(profile.id, identity.userId, profile, handoff.roomId);
      if (getRoomInternal(handoff.roomId)?.creatorId !== identity.userId) {
        if (isGithub) await unbindGithubForUser(identity.userId, handoff.roomId);
        else await unbindLinuxdoForUser(identity.userId, handoff.roomId);
        return res.status(403).json({ ok: false, purpose: 'bind', result: 'denied', returnPath, error: '该身份不能绑定此房间' });
      }
    } catch (err) {
      console.error(`${isGithub ? 'GitHub' : 'Linux.do'} 绑定写入失败:`, err?.message || err);
      return res.status(500).json({ ok: false, purpose: 'bind', result: 'error', returnPath, error: '绑定保存失败，请稍后重试' });
    }
    return res.json({ ok: true, purpose: 'bind', result: 'bound', returnPath });
  }

  const boundUserId = isGithub
    ? await getUserIdForGithub(profile.id, handoff.roomId)
    : await getUserIdForLinuxdo(profile.id, handoff.roomId);
  if (!boundUserId) {
    return res.status(404).json({ ok: false, purpose: 'recover', result: 'notfound', returnPath, error: '该账号还没有绑定过任何身份' });
  }
  const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  const deviceId = cookieDeviceId || createServerClientId();
  const recovery = recoverRoomOwner(handoff.roomId, boundUserId, deviceId);
  if (recovery.error) {
    const reason = recovery.error === '房间不存在' ? 'room-notfound' : 'denied';
    return res.status(reason === 'room-notfound' ? 404 : 403).json({ ok: false, purpose: 'recover', result: reason, returnPath, error: recovery.error });
  }
  const now = Math.floor(Date.now() / 1000);
  await linkDeviceToUser(deviceId, boundUserId);
  setIdentityCookieHeaders(res, boundUserId, signClientId(boundUserId, now), deviceId);
  broadcastRoomUpdate(handoff.roomId, { immediate: true });
  if (recovery.systemMessage) emitSystemChat(handoff.roomId, recovery.systemMessage);
  return res.json({ ok: true, purpose: 'recover', result: 'recovered', returnPath });
}

async function consumeAccountOAuthState(req, res, provider, state) {
  const token = parseCookieHeader(req.headers?.cookie || '')[accountOAuthCookieName(provider)];
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(token) || typeof state !== 'string' || state.length > 4096) return false;
  const store = getRedisClient();
  if (!isRedisEnabled() || !store) throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
  let consumed;
  try {
    consumed = await evalRedisScript(store, `if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end; return redis.call('DEL', KEYS[1])`, {
      keys: [accountOAuthChallengeKey(provider, token)],
      arguments: [createHash('sha256').update(state).digest('hex')],
    });
  } catch {
    throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
  }
  if (Number(consumed) !== 1) return false;
  setAccountOAuthCookie(res, provider, '');
  return true;
}

async function replaceAccountSession(req, res, session) {
  const previousToken = resolveAccountSessionToken(req);
  if (previousToken || resolveAccountRefreshToken(req)) {
    await revokeAccountSession(previousToken, resolveAccountRefreshToken(req));
    disconnectSocketsForAccountSession(previousToken, 'account_changed');
  }
  setAccountSessionCookie(res, session);
}

function resolveAccountSessionToken(req) {
  const cookies = parseCookieHeader(req.headers?.cookie || '');
  return String(cookies[ACCOUNT_SESSION_COOKIE] || '').trim();
}

function resolveAccountRefreshToken(req) {
  const cookies = parseCookieHeader(req.headers?.cookie || '');
  return String(cookies[ACCOUNT_REFRESH_COOKIE] || '').trim();
}

function accountSessionMetadata(session) {
  return { deviceMigrationRequired: session.deviceMigrationRequired === true, deviceKeyId: session.deviceKeyId, sessionId: session.sessionId, expiresAt: session.expiresAt, refreshExpiresAt: session.refreshExpiresAt, serverTime: Date.now() };
}

async function resolveAccountFromRequest(req) {
  if (req.account) return req.account;
  const token = resolveAccountSessionToken(req);
  if (!token) return null;
  const session = await inspectAccountSession(token);
  req.accountSession = session;
  return session?.account || null;
}

async function resolveAnonymousAccount(req) {
  return createAnonymousAccess({
    getConfig: getRuntimeConfig,
    resolveIdentity: resolveIdentityFromRequest,
    getIdentityOwner: getRoomIdentityOwnerAccountId,
  })(req);
}

async function createTrackedAccountSession(req, account, method, registration = false) {
  await riskControl.recordLogin(account, {
    ip: getRequestIp(req), method, registration,
    userAgent: req.headers['user-agent'] || '', humanVerifiedAt: req.humanVerifiedAt || 0,
  });
  return createAccountSession(account.id, req.oauthDeviceKey || req.loginDeviceKey || optionalLoginDeviceKey(req), { allowLegacy: true });
}

/** 将账户会话绑定到稳定的房间 userId，并把当前设备切换到该身份。 */
async function syncAccountRoomIdentity(req, res, account) {
  if (!account?.id) return null;
  const requestIdentity = resolveIdentityFromRequest(req);
  const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  let currentIdentity = requestIdentity;
  if (!currentIdentity && cookieDeviceId) {
    const userId = await getUserIdForDevice(cookieDeviceId, { authoritative: true });
    if (userId) currentIdentity = { userId };
  }
  const roomUserId = await ensureRoomUserId(account.id, currentIdentity?.userId || '');
  const previousAccount = await resolveAccountFromRequest(req);
  const sourceIdentityOwnerId = currentIdentity?.userId
    ? await getRoomIdentityOwnerAccountId(currentIdentity.userId)
    : null;
  const migrateGuest = shouldMigrateFavorites(
    currentIdentity,
    roomUserId,
    Boolean(previousAccount),
    Boolean(sourceIdentityOwnerId),
  );
  if (migrateGuest) {
    const guestFavorites = await listFavoriteSongs(currentIdentity.userId);
    const accountFavorites = await listFavoriteSongs(roomUserId);
    const guestCategories = await listFavoriteCategories(currentIdentity.userId);
    const accountCategories = await listFavoriteCategories(roomUserId);
    const guestFavoriteAlbums = await listFavoriteAlbums(currentIdentity.userId);
    const accountFavoriteAlbums = await listFavoriteAlbums(roomUserId);
    const migration = analyzeFavoritesMigration({
      accountFavorites,
      guestFavorites,
      accountCategories,
      guestCategories,
      accountFavoriteAlbums,
      guestFavoriteAlbums,
    });
    if (migration.droppedFavorites > 0 || migration.droppedCategories > 0 || migration.droppedFavoriteAlbums > 0) {
      incrementMetric('account_favorites_migration_total', { outcome: 'capacity_rejected' });
      throw new AccountAuthError(
        'FAVORITES_MIGRATION_CAPACITY',
        `账户与游客收藏合并后超过容量上限，请先导出并减少当前游客收藏后重试（歌曲超出 ${migration.droppedFavorites || 0} 首，分类超出 ${migration.droppedCategories || 0} 个，专辑超出 ${migration.droppedFavoriteAlbums || 0} 张）`,
        409,
      );
    }
    if (guestCategories.length > 0) {
      const migratedCategories = await importFavoriteCategories(roomUserId, guestCategories);
      if (migratedCategories.error) {
        throw new Error(`登录后收藏分类迁移失败: ${migratedCategories.error}`);
      }
    }
    if (guestFavorites.length > 0) {
      const categories = await listFavoriteCategories(roomUserId);
      const migratedFavorites = await importFavoriteSongs(
        roomUserId,
        filterFavoriteCategories(guestFavorites, categories),
        { preserveExistingOrder: true },
      );
      if (migratedFavorites.error || migratedFavorites.dropped > 0) {
        throw new Error(`登录后收藏迁移失败: ${migratedFavorites.error || `容量不足，仍有 ${migratedFavorites.dropped} 首未迁移`}`);
      }
    }
    if (guestFavoriteAlbums.length > 0) {
      const migratedAlbums = await importFavoriteAlbums(
        roomUserId,
        guestFavoriteAlbums,
        { preserveExistingOrder: true },
      );
      if (migratedAlbums.error || migratedAlbums.dropped > 0) {
        throw new Error(`登录后专辑收藏迁移失败: ${migratedAlbums.error || `容量不足，仍有 ${migratedAlbums.dropped} 张未迁移`}`);
      }
    }
    if (guestFavorites.length > 0 || guestCategories.length > 0 || guestFavoriteAlbums.length > 0) {
      await retainMigratedFavoriteSource(currentIdentity.userId);
      incrementMetric('account_favorites_migration_total', { outcome: 'redis_to_redis' });
    }
  }
  const roomMigration = currentIdentity?.userId && (currentIdentity.userId === roomUserId || migrateGuest)
    ? claimRoomsForAccountIdentity(currentIdentity.userId, roomUserId, account.id)
    : { claimedRoomIds: [], conflictedRoomIds: [] };
  if (currentIdentity?.userId && (!sourceIdentityOwnerId || sourceIdentityOwnerId === account.id)
    && (currentIdentity.userId === roomUserId || migrateGuest)) {
    await accountMusic.migrateAnonymous(account.id, currentIdentity.userId);
    await favoriteSyncPrefs.migratePrefs(currentIdentity.userId, roomUserId);
    await migrateUnfinishedSongsForOwner(currentIdentity.userId, account.id).catch(() => {});
  }
  if (roomMigration.claimedRoomIds.length > 0) {
    await Promise.all(roomMigration.claimedRoomIds.map((roomId) => addRoomToAccountIndex(account.id, roomId)));
    for (const roomId of roomMigration.claimedRoomIds) {
      await accountMusic.rememberRoom(account.id, getRoomInternal(roomId));
    }
    for (let index = 0; index < roomMigration.claimedRoomIds.length; index += 1) incrementMetric('account_room_migration_total', { outcome: 'claimed' });
  }
  if (roomMigration.conflictedRoomIds.length > 0) {
    for (let index = 0; index < roomMigration.conflictedRoomIds.length; index += 1) incrementMetric('account_room_migration_total', { outcome: 'conflict' });
  }
  if (shouldIssueGuestHandoff(
    currentIdentity,
    roomUserId,
    Boolean(previousAccount),
    Boolean(sourceIdentityOwnerId),
  )) {
    setGuestHandoffCookie(res, currentIdentity.userId, roomUserId);
  }
  const deviceId = cookieDeviceId || createServerClientId();
  const now = Math.floor(Date.now() / 1000);
  if (!await linkDeviceToUser(deviceId, roomUserId)) throw new AccountAuthError('SESSION_STORAGE_UNAVAILABLE', '身份存储暂不可用，请稍后重试', 503);
  if (!cookieDeviceId || shouldRefreshRoomIdentity(requestIdentity, roomUserId, { nowSec: now, renewWithinSec: SESSION_RENEW_WITHIN_SEC })) {
    setIdentityCookieHeaders(res, roomUserId, signClientId(roomUserId, now), deviceId);
  }
  account.roomUserId = roomUserId;
  return roomUserId;
}

function signGuestHandoff(sourceUserId, targetUserId, issuedAt = Math.floor(Date.now() / 1000)) {
  const source = sanitizeClientId(sourceUserId);
  const target = sanitizeClientId(targetUserId);
  if (!source || !target) return '';
  const payload = `${source}.${target}.${issuedAt}`;
  const signature = createHmac('sha256', CLIENT_ID_SECRET).update(`guest-handoff:${payload}`).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyGuestHandoff(rawValue, targetUserId) {
  const raw = String(rawValue || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const [source, target, issuedAtRaw, signature] = parts;
  const issuedAt = Number(issuedAtRaw);
  if (!sanitizeClientId(source) || !sanitizeClientId(target) || target !== sanitizeClientId(targetUserId)) return null;
  if (!Number.isFinite(issuedAt) || Math.abs(Math.floor(Date.now() / 1000) - issuedAt) > GUEST_HANDOFF_TTL_SEC) return null;
  const expected = createHmac('sha256', CLIENT_ID_SECRET).update(`guest-handoff:${source}.${target}.${issuedAt}`).digest('base64url');
  try {
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return { sourceUserId: source, targetUserId: target, issuedAt };
}

function setGuestHandoffCookie(res, sourceUserId, targetUserId) {
  const value = signGuestHandoff(sourceUserId, targetUserId);
  if (!value) return;
  const secure = ((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : '';
  appendSetCookieHeaders(res, [`${GUEST_HANDOFF_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${GUEST_HANDOFF_TTL_SEC}; HttpOnly; SameSite=Lax${secure}`]);
}

async function requireAccountSession(req, res) {
  const account = await resolveAccountFromRequest(req);
  if (account && !account.anonymous) {
    await riskControl.assertAllowed(account.id);
    return account;
  }
  res.status(401).json({ error: '请先登录账户', code: 'ACCOUNT_AUTH_REQUIRED' });
  return null;
}

async function requireRiskSession(req, res) {
  const account = await resolveAccountFromRequest(req) || await resolveAnonymousAccount(req);
  if (!account) {
    res.status(401).json({ error: '请先登录账户', code: 'ACCOUNT_AUTH_REQUIRED' });
    return null;
  }
  await riskControl.assertAllowed(account.id);
  if (!account.anonymous) await verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { ip: getRequestIp(req) });
  return account;
}

function appendAccountAuthResult(returnPath, result) {
  const path = sanitizeReturnPath(returnPath);
  return `${path}?account_auth=${encodeURIComponent(result)}`;
}

function clearWechatLoginProofCookie(res) {
  res.append(
    'Set-Cookie',
    `${WECHAT_LOGIN_PROOF_COOKIE}=; Max-Age=0; Path=/api/auth; HttpOnly; SameSite=Strict${res.req?.secure ? '; Secure' : ''}`,
  );
}

function readWechatAccountLoginCookie(req) {
  return parseCookieHeader(req.headers?.cookie || '')[WECHAT_ACCOUNT_LOGIN_COOKIE] || '';
}

function setWechatAccountLoginCookie(res, token) {
  const secure = ((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : '';
  res.append('Set-Cookie', `${WECHAT_ACCOUNT_LOGIN_COOKIE}=${encodeURIComponent(token)}; Path=/api/auth/wechat; Max-Age=${token ? WECHAT_ACCOUNT_LOGIN_TTL_SEC : 0}; HttpOnly; SameSite=Strict${secure}`);
}

async function consumeWechatLoginProof(req, res) {
  const cookies = parseCookieHeader(req.headers?.cookie || '');
  const proof = verifyWechatLoginProof(cookies[WECHAT_LOGIN_PROOF_COOKIE]);
  clearWechatLoginProofCookie(res);
  if (!proof) return null;
  const store = getRedisClient();
  if (!isRedisEnabled() || !store) {
    throw new AccountAuthError('REDIS_UNAVAILABLE', '账户服务暂不可用，请稍后重试', 503);
  }
  return claimWechatLoginProof(proof, store);
}

function sendPublicRegistrationError(res, error) {
  // 已注册邮箱与无效/过期验证码统一对外响应，避免注册接口成为账户枚举器。
  if (error instanceof AccountAuthError && ['EMAIL_ALREADY_REGISTERED', 'INVALID_EMAIL_CODE'].includes(error.code)) {
    return res.status(400).json({
      error: '无法完成注册，请检查信息或直接登录',
      code: 'REGISTRATION_UNAVAILABLE',
    });
  }
  return sendAccountAuthError(res, error);
}

function sendAccountAuthError(res, error) {
  if (error instanceof WechatAccountLoginError) {
    if (error.status === 429) res.setHeader('Retry-After', '60');
    return res.status(error.status).json({ error: error.message, code: error.code,
      ...(error instanceof WechatAccountLoginError && error.stage ? { stage: error.stage } : {}) });
  }
  if (error instanceof AccountTokenError || error instanceof DeviceProofError) {
    if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  if (error instanceof RiskControlError) return res.status(error.status).json({ error: error.message, code: error.code });
  if (error instanceof AccountAuthError) {
    if (error.retryAfterSec) res.setHeader('Retry-After', String(error.retryAfterSec));
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      ...(error.retryAfterSec ? { retryAfterSec: error.retryAfterSec } : {}),
    });
  }
  console.error('账户认证请求失败:', error?.message || error);
  return res.status(500).json({ error: '账户服务暂不可用，请稍后重试', code: 'ACCOUNT_SERVICE_ERROR' });
}

function logWechatAccountFailure(error, stage = 'request') {
  if (!(error instanceof WechatAccountLoginError)) return;
  console.error('微信账户官方验证失败', {
    stage: error.stage || stage,
    code: error.code,
    ...(Number.isSafeInteger(error.officialCode) ? { officialCode: error.officialCode } : {}),
    ...(Number.isInteger(error.upstreamStatus) ? { upstreamStatus: error.upstreamStatus } : {}),
  });
}

function recordAccountAuthMetric(action, outcome) {
  incrementMetric('account_auth_total', { action, outcome });
}

/** 仅读取 HttpOnly 设备 Cookie（不可用 body/localStorage 冒充恢复） */
function resolveDeviceIdFromCookieHeader(cookieHeader) {
  const cookies = parseCookieHeader(cookieHeader || '');
  return sanitizeDeviceId(cookies[DEVICE_ID_COOKIE]);
}

function resolveBodyDeviceId(req) {
  return sanitizeDeviceId(req.body?.deviceId);
}

function resolveIdentityFromCookies(cookieHeader) {
  const cookies = parseCookieHeader(cookieHeader);
  const userId = sanitizeClientId(cookies[IDENTITY_UID_COOKIE]);
  const token = String(cookies[IDENTITY_TOKEN_COOKIE] || '').trim();
  return verifyClientToken(userId, token);
}

function resolveIdentityFromRequest(req) {
  return resolveIdentityFromCookies(req.headers?.cookie || '');
}

function requireSessionIdentity(req, res) {
  const identity = req.apiIdentity || resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
    return null;
  }
  return identity;
}

function sendBootstrapResponse(res, userId, iat, token, deviceId = null) {
  res.setHeader('Cache-Control', 'no-store, private');
  const runtime = getRuntimeConfig();
  if (!res.req.account && !runtime.anonymousLoginEnabled) return res.json({ authenticated: false, loginRequired: true });
  setIdentityCookieHeaders(res, userId, token, deviceId);
  const payload = {
    clientId: userId,
    features: {
      svipQualityEnabled: runtime.svipQualityEnabled,
      sharedMembershipEnabled: Boolean(runtime.sharedMembershipEnabled),
      homeSnowThemeEnabled: Boolean(runtime.homeSnowThemeEnabled),
      qqGroupUrl: runtime.qqGroupUrl,
      musicSourcesEnabled: runtime.musicSourcesEnabled,
    },
  };
  return res.json(payload);
}

function proxyLimitKey(kind, req) {
  const identity = resolveIdentityFromRequest(req);
  return `${kind}:${getRequestIpBucket(req)}:${identity?.userId || 'anon'}`;
}

const SESSION_BLOCK_AUDIT_COOLDOWN_MS = 5 * 60 * 1000;
const sessionBlockAuditAt = new Map();
function appendThrottledSessionBlockAudit(detail, requestIp) {
  const nowMs = Date.now();
  const key = `${getIpRateBucket(requestIp) || 'unknown'}:${detail?.reason || 'unknown'}`;
  const lastAt = sessionBlockAuditAt.get(key) || 0;
  if (nowMs - lastAt < SESSION_BLOCK_AUDIT_COOLDOWN_MS) return false;
  if (sessionBlockAuditAt.size >= 4096) {
    for (const [entryKey, entryAt] of sessionBlockAuditAt) {
      if (nowMs - entryAt >= SESSION_BLOCK_AUDIT_COOLDOWN_MS) sessionBlockAuditAt.delete(entryKey);
    }
    if (sessionBlockAuditAt.size >= 4096) sessionBlockAuditAt.clear();
  }
  sessionBlockAuditAt.set(key, nowMs);
  appendAdminAudit('session_blocked', detail, requestIp);
  return true;
}

/** 建立 HttpOnly 会话：身份凭证仅通过 Cookie 传递，不经 WebSocket 明文下发 */
app.post('/api/session/bootstrap', async (req, res) => {
  const requestIp = getRequestIp(req);
  const requestIpBucket = getIpRateBucket(requestIp);
  if (!limitSessionBootstrap(`session:${requestIpBucket}`)) {
    const code = SOFT_BLOCK_CODES.SESSION_BOOTSTRAP_LIMIT;
    appendThrottledSessionBlockAudit({
      reason: 'bootstrap_rate_limit',
      code,
    }, requestIp);
    setSoftBlockHeaders(res, code);
    return res.status(500).json(softBlockPayload(code));
  }
  try {
    const account = await resolveAccountFromRequest(req);
    if (account) {
      await riskControl.sessionStatus(account.id);
      const roomUserId = account.roomUserId || await ensureRoomUserId(account.id);
      req.account = account;
      const deviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '') || createServerClientId();
      if (!await linkDeviceToUser(deviceId, roomUserId)) throw new Error('设备绑定未持久化');
      const existing = resolveIdentityFromRequest(req);
      const now = Math.floor(Date.now() / 1000);
      const issuedAt = existing?.userId === roomUserId && existing.expiresAt - now > SESSION_RENEW_WITHIN_SEC ? existing.iat : now;
      return sendBootstrapResponse(res, roomUserId, issuedAt, signClientId(roomUserId, issuedAt), deviceId);
    }
    if (!getRuntimeConfig().anonymousLoginEnabled) {
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({ authenticated: false, loginRequired: true });
    }
    const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
    const bodyDeviceId = resolveBodyDeviceId(req);
    const now = Math.floor(Date.now() / 1000);

    const existing = resolveIdentityFromRequest(req);
    if (existing && (!getRuntimeConfig().anonymousLoginEnabled || !await getRoomIdentityOwnerAccountId(existing.userId))) {
      // 已认证：可用 body deviceId 对齐绑定；恢复路径不依赖 body
      const deviceId = cookieDeviceId || bodyDeviceId || createServerClientId();
      if (!await linkDeviceToUser(deviceId, existing.userId, { ttlSec: GUEST_ACTIVE_BINDING_TTL_SEC })) throw new Error('设备绑定未持久化');
      const shouldRenew = existing.expiresAt - now <= SESSION_RENEW_WITHIN_SEC;
      const signIat = shouldRenew ? now : existing.iat;
      const token = signClientId(existing.userId, signIat);
      return sendBootstrapResponse(res, existing.userId, signIat, token, deviceId);
    }

    // 无身份 Cookie：仅允许 HttpOnly openmusic_did 恢复同一 userId
    if (cookieDeviceId) {
      const boundUserId = await getUserIdForDevice(cookieDeviceId, { authoritative: getRuntimeConfig().anonymousLoginEnabled });
      if (boundUserId && (!getRuntimeConfig().anonymousLoginEnabled || !await getRoomIdentityOwnerAccountId(boundUserId))) {
        if (!await linkDeviceToUser(cookieDeviceId, boundUserId, { ttlSec: GUEST_ACTIVE_BINDING_TTL_SEC })) throw new Error('设备绑定未持久化');
        const signIat = now;
        return sendBootstrapResponse(
          res,
          boundUserId,
          signIat,
          signClientId(boundUserId, signIat),
          cookieDeviceId,
        );
      }
    }

    if (!limitNewSessionBootstrap(`session-new:${requestIpBucket}`)) {
      const code = SOFT_BLOCK_CODES.SESSION_NEW_LIMIT;
      appendThrottledSessionBlockAudit({
        reason: 'new_session_rate_limit',
        code,
      }, requestIp);
      setSoftBlockHeaders(res, code);
      return res.status(500).json(softBlockPayload(code));
    }
    const userId = createServerClientId();
    const deviceId = cookieDeviceId || createServerClientId();
    if (!await linkDeviceToUser(deviceId, userId, { ttlSec: GUEST_INITIAL_BINDING_TTL_SEC })) throw new Error('设备绑定未持久化');
    const signIat = now;
    return sendBootstrapResponse(res, userId, signIat, signClientId(userId, signIat), deviceId);
  } catch (error) {
    if (['ACCOUNT_RISK_BLOCKED', 'RISK_STORAGE_UNAVAILABLE'].includes(error?.code)) return sendAccountAuthError(res, error);
    incrementMetric('session_bootstrap_storage_error_total');
    return res.status(503).json({
      error: '身份存储暂不可用，请稍后重试',
      code: 'SESSION_STORAGE_UNAVAILABLE',
    });
  }
});

// ---------- 普通用户账户：邮箱验证码注册 / 账号密码登录 ----------
// 账户会话与设备身份分离，匿名访问由后台运行配置裁决

const verifyTurnstile = createTurnstileVerifier({ getConfig: getRuntimeConfig });
const verifyRiskTurnstile = createTurnstileVerifier({ getConfig: getRuntimeConfig, action: 'risk_challenge' });

function readLoginDeviceCookie(req) {
  try {
    const raw = parseCookieHeader(req.headers?.cookie || '').openmusic_login_device || '';
    if (!raw) return undefined;
    const [payload, signature] = raw.split('.');
    const expected = createHmac('sha256', CLIENT_ID_SECRET).update(`login-device:${payload}`).digest('base64url');
    if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new Error();
    const data = JSON.parse(Buffer.from(payload, 'base64url'));
    if (!Number.isSafeInteger(data.at) || Math.abs(Date.now() - data.at) > 600000) throw new Error();
    return normalizeDeviceKey(data.key);
  } catch { throw new AccountAuthError('ACCOUNT_DEVICE_PROOF_REQUIRED', '请从登录页面重新开始授权', 401); }
}

function optionalLoginDeviceKey(req) {
  return req.headers?.['x-openmusic-device'] === undefined ? undefined : loginDeviceKey(req);
}

app.post('/api/auth/device-login', (req, res) => {
  if (!limitAccountRefresh(`device-login:${getRequestIpBucket(req)}`)) return res.status(429).json({ code: 'ACCOUNT_DEVICE_RATE_LIMITED', error: '设备验证过于频繁，请稍后重试' });
  try {
    const key = loginDeviceKey(req);
    const payload = Buffer.from(JSON.stringify({ key, at: Date.now() })).toString('base64url');
    const signature = createHmac('sha256', CLIENT_ID_SECRET).update(`login-device:${payload}`).digest('base64url');
    appendSetCookieHeaders(res, [`openmusic_login_device=${payload}.${signature}; Path=/api/auth; Max-Age=600; HttpOnly; SameSite=Lax${((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || req.secure) ? '; Secure' : ''}`]);
    return res.json({ ok: true });
  } catch (error) { return sendAccountAuthError(res, error); }
});

app.post('/api/auth/device-migrate', async (req, res) => {
  if (!limitAccountRefresh(`device-migrate:${getRequestIpBucket(req)}`)) return res.status(429).json({ code: 'ACCOUNT_DEVICE_RATE_LIMITED', error: '设备升级过于频繁，请稍后重试' });
  try {
    const token = resolveAccountSessionToken(req);
    const deviceKey = loginDeviceKey(req);
    const session = await bindAccountDeviceKey(token, deviceKey, { refreshToken: resolveAccountRefreshToken(req) });
    if (session.accessToken) setAccountSessionCookie(res, session);
    recordAccountAuthMetric('device_migrate', 'success');
    return res.json({ ok: true, session: accountSessionMetadata(session) });
  } catch (error) {
    recordAccountAuthMetric('device_migrate', error.code || 'error');
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/device-mismatch', async (req, res) => {
  const ip = getRequestIp(req);
  if (!limitDeviceMismatchIp(`device-mismatch-ip:${getIpRateBucket(ip)}`)) {
    res.setHeader('Retry-After', '600');
    return res.status(429).json({ code: 'ACCOUNT_DEVICE_RATE_LIMITED', error: '诊断上报过于频繁，请稍后重试' });
  }
  try {
    const accessToken = resolveAccountSessionToken(req);
    const refreshToken = resolveAccountRefreshToken(req);
    if (!accessToken && !refreshToken) return res.status(401).json({ code: 'ACCOUNT_AUTH_REQUIRED', error: '请先登录账户' });
    const session = (accessToken ? await inspectAccountSession(accessToken) : null)
      || (refreshToken ? await inspectAccountRefreshSession(refreshToken) : null);
    if (!session || !session.deviceKey) {
      return res.status(401).json({ code: 'ACCOUNT_SESSION_INVALID', error: '账户会话无效' });
    }
    if (!limitDeviceMismatchSession(`device-mismatch-sid:${session.sessionId}`)) {
      return res.json({ ok: true, deduplicated: true });
    }
    const detail = buildDeviceMismatchAuditDetail({
      session,
      body: req.body,
      userAgent: req.headers['user-agent'] || '',
    });
    recordAccountAuthMetric('device_mismatch', detail.likelyCause);
    appendAdminAudit('account_device_mismatch', detail, ip);
    return res.json({ ok: true });
  } catch (error) {
    return sendAccountAuthError(res, error);
  }
});

app.get('/api/auth/human-challenge', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Surrogate-Control', 'no-store');
  res.vary('Cookie');
  try {
    const account = await requireRiskSession(req, res);
    if (!account) return;
    const config = getRuntimeConfig();
    const state = await riskControl.humanChallengeStatus(account.id);
    return res.json(publicHumanChallengeState(state, config));
  } catch (error) { return sendAccountAuthError(res, error); }
});

app.post('/api/auth/human-challenge', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Surrogate-Control', 'no-store');
  res.vary('Cookie');
  try {
    const account = await requireRiskSession(req, res);
    if (!account) return;
    const config = getRuntimeConfig();
    if (!config.riskChallengeEnabled || !config.turnstileEnabled) return res.status(409).json({ code: 'HUMAN_CHECK_DISABLED', error: '异常访问验证当前未启用' });
    const ip = getRequestIp(req);
    const rate = await distributedSocketRateLimiter.consume({ scope: 'risk-human-check', principal: `account:${account.id}`, windowMs: 60000, max: 10 });
    if (!rate.allowed) return res.status(rate.unavailable ? 503 : 429).json({ code: 'HUMAN_CHECK_UNAVAILABLE', error: '验证暂不可用或过于频繁，请稍后重试' });
    const state = await riskControl.humanChallengeStatus(account.id);
    if (!state.pending || state.bypass || state.challengeId !== req.body?.challengeId) return res.status(409).json({ code: 'HUMAN_CHECK_CHANGED', error: '验证状态已变化，请重新加载' });
    const verifiedAt = await verifyRiskTurnstile(req.body?.turnstileToken, ip, state.challengeId);
    if (!verifiedAt) return res.status(503).json({ code: 'HUMAN_CHECK_UNAVAILABLE', error: '验证配置已变化，请重新加载' });
    const result = await riskControl.completeHumanChallenge(account.id, state.challengeId);
    incrementMetric('risk_human_check_total', { outcome: 'passed' });
    return res.json({ ok: true, ...publicHumanChallengeState(result, getRuntimeConfig()) });
  } catch (error) {
    incrementMetric('risk_human_check_total', { outcome: 'rejected' });
    if (['HUMAN_CHECK_REQUIRED', 'HUMAN_CHECK_FAILED', 'HUMAN_CHECK_UNAVAILABLE'].includes(error.code)) return res.status(error.status || 503).json({ code: error.code, error: error.message });
    return sendAccountAuthError(res, error);
  }
});

async function verifyAccountChallenge(req, res) {
  if (!getRuntimeConfig().turnstileEnabled) return true;
  try {
    const ip = getRequestIp(req);
    const rate = await distributedSocketRateLimiter.consume({ scope: 'human-check', principal: `ip:${getIpRateBucket(ip)}`, windowMs: 60000, max: 20 });
    if (!rate.allowed) {
      incrementMetric('human_check_total', { outcome: rate.unavailable ? 'unavailable' : 'rate_limited' });
      res.setHeader('Retry-After', '60');
      res.status(rate.unavailable ? 503 : 429).json({ error: '人机校验暂不可用或过于频繁，请稍后重试', code: rate.unavailable ? 'HUMAN_CHECK_UNAVAILABLE' : 'HUMAN_CHECK_RATE_LIMITED' });
      return false;
    }
    req.humanVerifiedAt = await verifyTurnstile(req.body?.turnstileToken, ip);
    incrementMetric('human_check_total', { outcome: 'verified' });
    return true;
  } catch (error) {
    incrementMetric('human_check_total', { outcome: error.code === 'HUMAN_CHECK_UNAVAILABLE' ? 'unavailable' : 'rejected' });
    res.status(error.status || 503).json({ error: error.code?.startsWith('HUMAN_CHECK_') ? error.message : '人机校验暂不可用', code: error.code?.startsWith('HUMAN_CHECK_') ? error.code : 'HUMAN_CHECK_UNAVAILABLE' });
    return false;
  }
}

function sendEmailCodeRateLimitError(res, retryAfterSec = 0) {
  const sec = Number.isFinite(Number(retryAfterSec)) && Number(retryAfterSec) > 0
    ? Math.ceil(Number(retryAfterSec))
    : 0;
  if (sec > 0) res.setHeader('Retry-After', String(sec));
  return res.status(429).json({
    error: formatEmailCodeRateLimitMessage(sec),
    code: 'EMAIL_CODE_RATE_LIMITED',
    ...(sec > 0 ? { retryAfterSec: sec } : {}),
  });
}

app.post('/api/auth/email/code', async (req, res) => {
  const ip = getRequestIp(req);
  const ipBucket = getIpRateBucket(ip);
  const email = normalizeEmail(req.body?.email);
  const ipQuota = limitAccountEmailCodeIp.consume(`account-email-code:ip:${ipBucket}`);
  if (!ipQuota.allowed) {
    recordAccountAuthMetric('email_code', 'rate_limited');
    return sendEmailCodeRateLimitError(res, ipQuota.retryAfterSec);
  }
  const emailQuotaKey = email ? `account-email-code:register:${email}` : '';
  if (emailQuotaKey) {
    const emailQuota = limitAccountEmailCodeEmail.check(emailQuotaKey);
    if (!emailQuota.allowed) {
      recordAccountAuthMetric('email_code', 'rate_limited');
      return sendEmailCodeRateLimitError(res, emailQuota.retryAfterSec);
    }
  }

  try {
    if (!await verifyAccountChallenge(req, res)) return;
    const result = await requestEmailRegistrationCode({ email: req.body?.email });
    if (emailQuotaKey) limitAccountEmailCodeEmail.consume(emailQuotaKey);
    appendAdminAudit('account_email_code_request', {
      outcome: 'accepted',
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('email_code', 'success');
    return res.json({ ok: true, ...result });
  } catch (error) {
    const outcome = error instanceof AccountAuthError ? error.code : 'error';
    appendAdminAudit('account_email_code_request', {
      outcome,
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('email_code', outcome);
    // 已注册账户不发送验证码，但保持一致配额计数与受理响应结构，避免泄露邮箱状态。
    if (error instanceof AccountAuthError && error.code === 'EMAIL_ALREADY_REGISTERED') {
      if (emailQuotaKey) limitAccountEmailCodeEmail.consume(emailQuotaKey);
      return res.json({ ok: true, expiresInSec: EMAIL_CODE_TTL_SEC, resendAfterSec: EMAIL_CODE_RESEND_INTERVAL_SEC });
    }
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/email/register', async (req, res) => {
  try {
    req.loginDeviceKey = optionalLoginDeviceKey(req);
    if (!await verifyAccountChallenge(req, res)) return;
    const account = await registerWithEmail({
      email: req.body?.email,
      password: req.body?.password,
      code: req.body?.code,
    });
    const token = await createTrackedAccountSession(req, account, 'email', true);
    await syncAccountRoomIdentity(req, res, account);
    await replaceAccountSession(req, res, token);
    recordAccountAuthMetric('email_register', 'success');
    return res.status(201).json({ ok: true, account: publicAccount(account), session: accountSessionMetadata(token) });
  } catch (error) {
    const outcome = error instanceof AccountAuthError ? error.code : 'error';
    appendAdminAudit('account_email_register_attempt', {
      outcome,
      emailHash: normalizeEmail(req.body?.email)
        ? createHash('sha256').update(normalizeEmail(req.body?.email)).digest('hex').slice(0, 16)
        : '',
    }, getRequestIp(req));
    recordAccountAuthMetric('email_register', outcome);
    return sendPublicRegistrationError(res, error);
  }
});

app.post('/api/auth/email/password-reset/code', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getRequestIp(req);
  const ipBucket = getIpRateBucket(ip);
  const email = normalizeEmail(req.body?.email);
  const ipQuota = limitAccountEmailCodeIp.consume(`account-email-code:ip:${ipBucket}`);
  if (!ipQuota.allowed) {
    recordAccountAuthMetric('password_reset_code', 'rate_limited');
    return sendEmailCodeRateLimitError(res, ipQuota.retryAfterSec);
  }
  if (email) {
    const probeQuota = limitPasswordResetProbe.consume(`account-email-code:reset-probe:${ipBucket}:${email}`);
    if (!probeQuota.allowed) {
      recordAccountAuthMetric('password_reset_code', 'rate_limited');
      return sendEmailCodeRateLimitError(res, probeQuota.retryAfterSec);
    }
  }
  const emailQuotaKey = email ? `account-email-code:password-reset:${email}` : '';
  if (emailQuotaKey) {
    const emailQuota = limitAccountEmailCodeEmail.check(emailQuotaKey);
    if (!emailQuota.allowed) {
      recordAccountAuthMetric('password_reset_code', 'rate_limited');
      return sendEmailCodeRateLimitError(res, emailQuota.retryAfterSec);
    }
  }
  try {
    if (!await verifyAccountChallenge(req, res)) return;
    const result = await requestPasswordResetCode({ email: req.body?.email });
    if (emailQuotaKey) limitAccountEmailCodeEmail.consume(emailQuotaKey);
    appendAdminAudit('account_password_reset_code_request', {
      outcome: result.deliveryOutcome,
      ...(result.deliveryReason ? { reason: result.deliveryReason } : {}),
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('password_reset_code', 'success');
    return res.json({ ok: true, expiresInSec: result.expiresInSec, resendAfterSec: result.resendAfterSec });
  } catch (error) {
    const outcome = error instanceof AccountAuthError ? error.code : 'error';
    recordAccountAuthMetric('password_reset_code', outcome);
    appendAdminAudit('account_password_reset_code_request', {
      outcome,
      ...(error.code === 'EMAIL_SEND_FAILED' ? {
        smtpCode: ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EENVELOPE', 'EMESSAGE', 'EDNS'].includes(error.cause?.code) ? error.cause.code : 'UNKNOWN',
        ...(Number.isInteger(error.cause?.responseCode) ? { smtpStatus: error.cause.responseCode } : {}),
      } : {}),
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/email/password-reset', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getRequestIp(req);
  const ipBucket = getIpRateBucket(ip);
  const email = normalizeEmail(req.body?.email);
  const emailKey = accountLoginEmailKey(email);
  if (!limitAccountLogin(`account-password-reset:${ipBucket}`)
    || (emailKey && !limitAccountLoginEmail(`account-password-reset-email:${emailKey}`))
    || (emailKey && !limitAccountLoginEmailIp(`account-password-reset-email-ip:${emailKey}:${ipBucket}`))) {
    recordAccountAuthMetric('password_reset', 'rate_limited');
    return res.status(429).json({ error: '重置尝试过于频繁，请稍后重试', code: 'LOGIN_RATE_LIMITED' });
  }
  try {
    if (!await verifyAccountChallenge(req, res)) return;
    await resetPasswordWithEmail({ email: req.body?.email, code: req.body?.code, password: req.body?.password });
    clearAccountLoginFailures(email);
    recordAccountAuthMetric('password_reset', 'success');
    appendAdminAudit('account_password_reset', {
      outcome: 'success', emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    return res.json({ ok: true });
  } catch (error) {
    const outcome = error instanceof AccountAuthError ? error.code : 'error';
    recordAccountAuthMetric('password_reset', outcome);
    appendAdminAudit('account_password_reset', {
      outcome, emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    if (error.code === 'INVALID_EMAIL_CODE') {
      void riskControl.recordAuthFailure({ ip, email, code: error.code })
        .catch(() => incrementMetric('risk_storage_error_total', { operation: 'auth_failure' }));
    }
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/email/login', async (req, res) => {
  const ip = getRequestIp(req);
  const ipBucket = getIpRateBucket(ip);
  const email = normalizeEmail(req.body?.email);
  const emailKey = accountLoginEmailKey(email);
  if (
    !limitAccountLogin(`account-login:${ipBucket}`)
    || (emailKey && !limitAccountLoginEmail(`account-login-email:${emailKey}`))
    || (emailKey && !limitAccountLoginEmailIp(`account-login-email-ip:${emailKey}:${ipBucket}`))
  ) {
    recordAccountAuthMetric('email_login', 'rate_limited');
    return res.status(429).json({ error: '登录尝试过于频繁，请稍后重试', code: 'LOGIN_RATE_LIMITED' });
  }

  await applyAccountLoginPenalty(email);
  try {
    req.loginDeviceKey = optionalLoginDeviceKey(req);
    if (!await verifyAccountChallenge(req, res)) return;
    const account = await loginWithEmail({
      email: req.body?.email,
      password: req.body?.password,
    });
    clearAccountLoginFailures(email);
    const token = await createTrackedAccountSession(req, account, 'email');
    await syncAccountRoomIdentity(req, res, account);
    await replaceAccountSession(req, res, token);
    recordAccountAuthMetric('email_login', 'success');
    return res.json({ ok: true, account: publicAccount(account), session: accountSessionMetadata(token) });
  } catch (error) {
    if (error instanceof AccountAuthError && error.code === 'AUTH_INVALID') {
      recordAccountLoginFailure(email);
    }
    recordAccountAuthMetric('email_login', error instanceof AccountAuthError ? error.code : 'error');
    void riskControl.recordAuthFailure({ ip, email, code: error.code || 'AUTH_ERROR' }).catch(() => incrementMetric('risk_storage_error_total', { operation: 'auth_failure' }));
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/email/bind/code', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getRequestIp(req);
  const ipBucket = getIpRateBucket(ip);
  const email = normalizeEmail(req.body?.email);
  try {
    const account = await requireAccountSession(req, res);
    if (!account) return;
    const ipQuota = limitAccountEmailCodeIp.consume(`account-email-code:ip:${ipBucket}`);
    if (!ipQuota.allowed) {
      recordAccountAuthMetric('email_bind_code', 'rate_limited');
      return sendEmailCodeRateLimitError(res, ipQuota.retryAfterSec);
    }
    const emailQuotaKey = email ? `account-email-code:bind:${email}` : '';
    if (emailQuotaKey) {
      const emailQuota = limitAccountEmailCodeEmail.check(emailQuotaKey);
      if (!emailQuota.allowed) {
        recordAccountAuthMetric('email_bind_code', 'rate_limited');
        return sendEmailCodeRateLimitError(res, emailQuota.retryAfterSec);
      }
    }
    if (!await verifyAccountChallenge(req, res)) return;
    const result = await requestEmailBindCode(account.id, { email: req.body?.email });
    if (emailQuotaKey) limitAccountEmailCodeEmail.consume(emailQuotaKey);
    appendAdminAudit('account_email_bind_code_request', {
      outcome: 'accepted',
      accountId: account.id,
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('email_bind_code', 'success');
    return res.json({ ok: true, ...result });
  } catch (error) {
    const outcome = error instanceof AccountAuthError ? error.code : 'error';
    appendAdminAudit('account_email_bind_code_request', {
      outcome,
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('email_bind_code', outcome);
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/email/bind', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getRequestIp(req);
  const ipBucket = getIpRateBucket(ip);
  const email = normalizeEmail(req.body?.email);
  const emailKey = accountLoginEmailKey(email);
  try {
    const account = await requireAccountSession(req, res);
    if (!account) return;
    if (!limitAccountLogin(`account-email-bind:${ipBucket}`)
      || (emailKey && !limitAccountLoginEmail(`account-email-bind-email:${emailKey}`))
      || (emailKey && !limitAccountLoginEmailIp(`account-email-bind-email-ip:${emailKey}:${ipBucket}`))) {
      recordAccountAuthMetric('email_bind', 'rate_limited');
      return res.status(429).json({ error: '绑定尝试过于频繁，请稍后重试', code: 'LOGIN_RATE_LIMITED' });
    }
    if (!await verifyAccountChallenge(req, res)) return;
    const updated = await bindEmailWithPassword(account.id, {
      email: req.body?.email,
      password: req.body?.password,
      code: req.body?.code,
    });
    appendAdminAudit('account_email_bind', {
      outcome: 'success',
      accountId: account.id,
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('email_bind', 'success');
    return res.json({ ok: true, account: publicAccount(updated) });
  } catch (error) {
    const outcome = error instanceof AccountAuthError ? error.code : 'error';
    appendAdminAudit('account_email_bind', {
      outcome,
      emailHash: email ? createHash('sha256').update(email).digest('hex').slice(0, 16) : '',
    }, ip);
    recordAccountAuthMetric('email_bind', outcome);
    if (error.code === 'INVALID_EMAIL_CODE') {
      void riskControl.recordAuthFailure({ ip, email, code: error.code })
        .catch(() => incrementMetric('risk_storage_error_total', { operation: 'auth_failure' }));
    }
    return sendAccountAuthError(res, error);
  }
});

app.get('/api/auth/session', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Surrogate-Control', 'no-store');
  res.vary('Cookie');
  const token = resolveAccountSessionToken(req);
  if (!token) {
    recordAccountAuthMetric('session', 'anonymous');
    return res.json({ authenticated: false, account: null, anonymousAllowed: getRuntimeConfig().anonymousLoginEnabled, deviceSessionId: resolveAccountRefreshToken(req).split('.')[0], refreshAvailable: Boolean(resolveAccountRefreshToken(req)), serverTime: Date.now() });
  }

  try {
    const session = await inspectAccountSession(token);
    if (!session) {
      recordAccountAuthMetric('session', 'expired');
      return res.json({ authenticated: false, account: null, anonymousAllowed: getRuntimeConfig().anonymousLoginEnabled, deviceSessionId: resolveAccountRefreshToken(req).split('.')[0], refreshAvailable: Boolean(resolveAccountRefreshToken(req)), serverTime: Date.now() });
    }
    const account = session.account;
    await riskControl.sessionStatus(account.id);
    await syncAccountRoomIdentity(req, res, account);
    recordAccountAuthMetric('session', session.deviceMigrationRequired ? 'legacy_compatible' : 'authenticated');
    return res.json({ authenticated: true, account: publicAccount(account), session: accountSessionMetadata(session) });
  } catch (error) {
    recordAccountAuthMetric('session', error instanceof AccountAuthError ? error.code : 'error');
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/refresh', async (req, res) => {
  const ip = getRequestIp(req);
  if (!limitAccountRefresh(`account-refresh:${getIpRateBucket(ip)}`)) {
    res.setHeader('Retry-After', '60');
    recordAccountAuthMetric('refresh', 'rate_limited');
    return res.status(429).json({ error: '续期过于频繁，请稍后重试', code: 'ACCOUNT_REFRESH_RATE_LIMITED' });
  }
  try {
    await verifyAccountDeviceRequest(resolveAccountRefreshToken(req), req, { refresh: true, ip });
    const session = await refreshAccountSession(resolveAccountRefreshToken(req), async (account) => {
      await riskControl.sessionStatus(account.id);
      const result = await riskControl.consume(account, { ip, kind: 'api', operation: 'refresh' });
      if (!result.allowed && (result.code !== 'ACCOUNT_RISK_BLOCKED' || result.limited)) {
        const status = result.limited ? 429 : result.status;
        const error = new AccountTokenError(result.limited ? 'ACCOUNT_RATE_LIMITED' : result.code, status === 403 ? '账户访问已受限，请联系管理员复核' : '请求额度已用尽，请稍后重试', status);
        error.retryAfter = status === 429 ? result.retryAfter : undefined;
        throw error;
      }
    });
    // 轮换落盘后立即下发新会话 Cookie，避免后续同步房间身份偶发异常时客户端残留旧续期凭证
    setAccountSessionCookie(res, session);
    const { account } = session;
    await syncAccountRoomIdentity(req, res, account);
    recordAccountAuthMetric('refresh', 'success');
    return res.json({ ok: true, account: publicAccount(account), session: accountSessionMetadata(session) });
  } catch (error) {
    recordAccountAuthMetric('refresh', error.code || 'error');
    if (error.status === 401 && !(error instanceof DeviceProofError)) {
      void riskControl.recordAuthFailure({ ip, code: error.code }).catch(() => incrementMetric('risk_storage_error_total', { operation: 'refresh_failure' }));
    }
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/logout', async (req, res) => {
  const accountSessionToken = resolveAccountSessionToken(req);
  const hadAccountSession = Boolean(accountSessionToken || resolveAccountRefreshToken(req));
  try {
    await revokeAccountSession(accountSessionToken, resolveAccountRefreshToken(req));
    disconnectSocketsForAccountSession(accountSessionToken, 'logout');
  } catch (error) {
    recordAccountAuthMetric('logout', error.code || 'error');
    return sendAccountAuthError(res, error);
  }
  clearAccountSessionCookie(res, true);
  appendSetCookieHeaders(res, [`${GUEST_HANDOFF_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : ''}`]);
  if (hadAccountSession) {
    const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
    if (!getRuntimeConfig().anonymousLoginEnabled) {
      if (cookieDeviceId) await unlinkDevice(cookieDeviceId);
      clearIdentityCookieHeaders(res);
    } else {
      const userId = createServerClientId();
      const deviceId = cookieDeviceId || createServerClientId();
      const now = Math.floor(Date.now() / 1000);
      await linkDeviceToUser(deviceId, userId, { ttlSec: GUEST_INITIAL_BINDING_TTL_SEC });
      setIdentityCookieHeaders(res, userId, signClientId(userId, now), deviceId);
    }
  }
  recordAccountAuthMetric('logout', 'success');
  return res.json({ ok: true });
});

app.post('/api/auth/delete', async (req, res) => {
  const ip = getRequestIp(req);
  let accountId = '';
  try {
    const account = await resolveAccountFromRequest(req);
    if (!account || account.anonymous) throw new AccountAuthError('ACCOUNT_AUTH_REQUIRED', '请先登录账户', 401);
    accountId = account.id;
    if (!limitAccountDeletion(`self:${account.id}:${getIpRateBucket(ip)}`)) {
      throw new AccountAuthError('ACCOUNT_DELETION_RATE_LIMITED', '注销尝试过于频繁，请稍后重试', 429);
    }
    validateAccountDeletion(req.body);
    if (req.body?.accountId !== account.id) throw new AccountAuthError('ACCOUNT_CHANGED', '账户已变化，请重新打开账户页后操作', 409);
    await verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { ip });
    if (account.password) {
      if (typeof req.body?.password !== 'string' || req.body.password.length > 256 || !await verifyPassword(req.body.password, account.password)) {
        throw new AccountAuthError('AUTH_INVALID', '当前账户密码不正确', 401);
      }
    } else {
      const session = await inspectAccountSession(resolveAccountSessionToken(req));
      if (!session?.createdAt || Date.now() - session.createdAt > 10 * 60_000) {
        throw new AccountAuthError('ACCOUNT_REAUTH_REQUIRED', '请退出并重新登录，在登录后 10 分钟内完成注销', 403);
      }
    }
    const result = await accountDeletion.remove(account.id);
    clearAccountSessionCookie(res, true);
    appendSetCookieHeaders(res, [`${GUEST_HANDOFF_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${((IS_PRODUCTION && !ALLOW_INSECURE_COOKIES) || res.req?.secure) ? '; Secure' : ''}`]);
    if (!getRuntimeConfig().anonymousLoginEnabled) {
      clearIdentityCookieHeaders(res);
    } else {
      const userId = createServerClientId();
      const deviceId = createServerClientId();
      let guestBound = false;
      try {
        guestBound = await linkDeviceToUser(deviceId, userId, { ttlSec: GUEST_INITIAL_BINDING_TTL_SEC });
      } catch {
        guestBound = false;
      }
      if (guestBound) {
        setIdentityCookieHeaders(res, userId, signClientId(userId, Math.floor(Date.now() / 1000)), deviceId);
      } else {
        incrementMetric('account_deletion_total', { outcome: 'guest_binding_failed' });
        clearIdentityCookieHeaders(res);
      }
    }
    appendAdminAudit('account_self_delete', { accountId: account.id, pending: result.pending }, ip);
    recordAccountAuthMetric('delete', result.pending ? 'pending' : 'success');
    return res.json(result);
  } catch (error) {
    appendAdminAudit('account_self_delete_failed', { accountId, code: error instanceof AccountAuthError ? error.code : 'service_error' }, ip);
    recordAccountAuthMetric('delete', error instanceof AccountAuthError ? error.code : 'error');
    return sendAccountAuthError(res, error);
  }
});

app.get('/api/auth/providers', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, private, max-age=0');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Cloudflare-CDN-Cache-Control', 'no-store');
  res.json({
    turnstile: { enabled: getRuntimeConfig().turnstileEnabled, siteKey: getRuntimeConfig().turnstileEnabled ? getRuntimeConfig().turnstileSiteKey : '' },
    linuxdo: isLinuxdoConfigured(),
    github: isGithubConfigured(),
    // 账户微信登录复用文件传输助手扫码；会话证明由服务端签发。
    wechat: WECHAT_ACCOUNT_AUTH_ENABLED,
    serverTime: Date.now(),
  });
});

app.post('/api/auth/nickname', async (req, res) => {
  try {
    const account = await requireAccountSession(req, res);
    if (!account) return;
    if (!limitAccountNickname(`nickname:${account.id}`)) {
      recordAccountAuthMetric('nickname', 'rate_limited');
      return res.status(429).json({ error: '修改昵称过于频繁，请稍后再试', code: 'NICKNAME_RATE_LIMITED' });
    }
    const updated = await updateAccountNickname(account.id, req.body?.nickname, { initializeOnly: req.body?.initializeOnly === true });
    void riskControl.recordNickname(account.id, updated.nickname)
      .catch(() => incrementMetric('risk_storage_error_total', { operation: 'nickname' }));
    recordAccountAuthMetric('nickname', 'success');
    return res.json({ ok: true, account: publicAccount(updated) });
  } catch (error) {
    recordAccountAuthMetric('nickname', error.code || 'error');
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/identities/:provider/unbind', async (req, res) => {
  try {
    const account = await requireAccountSession(req, res);
    if (!account) return;
    const updated = await unbindExternalIdentity(account.id, req.params.provider);
    recordAccountAuthMetric(`${req.params.provider}_unbind`, 'success');
    return res.json({ ok: true, account: publicAccount(updated) });
  } catch (error) {
    recordAccountAuthMetric(`${req.params.provider}_unbind`, error instanceof AccountAuthError ? error.code : 'error');
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/wechat/start', async (req, res) => {
  if (!WECHAT_ACCOUNT_AUTH_ENABLED) return res.status(503).json({ error: '微信账户登录暂未开放', code: 'WECHAT_ACCOUNT_AUTH_DISABLED' });
  try {
    const session = await wechatAccountLogin.start(getRequestIp(req), readWechatAccountLoginCookie(req));
    setWechatAccountLoginCookie(res, session.token);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ qrUrl: `/api/auth/wechat/qr?flow=${session.flowId}`, flowId: session.flowId, expiresAt: session.expiresAt });
  } catch (error) {
    recordAccountAuthMetric('wechat_start', error.code || 'error');
    logWechatAccountFailure(error, 'start');
    return sendAccountAuthError(res, error);
  }
});

app.get('/api/auth/wechat/qr', async (req, res) => {
  if (!WECHAT_ACCOUNT_AUTH_ENABLED) return res.status(503).json({ error: '微信账户登录暂未开放', code: 'WECHAT_ACCOUNT_AUTH_DISABLED' });
  try {
    res.setHeader('Cache-Control', 'no-store, private');
    const image = await wechatAccountLogin.qr(readWechatAccountLoginCookie(req), req.query.flow);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.type(image.contentType).send(image.buffer);
  } catch (error) {
    logWechatAccountFailure(error, 'qr');
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/wechat/poll', async (req, res) => {
  if (!WECHAT_ACCOUNT_AUTH_ENABLED) return res.status(503).json({ error: '微信账户登录暂未开放', code: 'WECHAT_ACCOUNT_AUTH_DISABLED' });
  try {
    return res.json(await wechatAccountLogin.poll(readWechatAccountLoginCookie(req), req.body?.flowId));
  } catch (error) {
    recordAccountAuthMetric('wechat_poll', error.code || 'error');
    logWechatAccountFailure(error, 'poll');
    return sendAccountAuthError(res, error);
  }
});

app.post('/api/auth/wechat/account', async (req, res) => {
  if (!WECHAT_ACCOUNT_AUTH_ENABLED) {
    return res.status(503).json({ error: '微信账户登录暂未开放', code: 'WECHAT_ACCOUNT_AUTH_DISABLED' });
  }
  if (!limitWechatUinAuth(`wechat-account:${getRequestIpBucket(req)}`)) {
    recordAccountAuthMetric('wechat', 'rate_limited');
    return res.status(429).json({ error: '微信登录请求过于频繁，请稍后再试', code: 'LOGIN_RATE_LIMITED' });
  }
  try {
    const action = req.body?.action === 'bind' ? 'bind' : 'login';
    if (action === 'login') req.loginDeviceKey = optionalLoginDeviceKey(req);
    const current = action === 'bind' ? await requireAccountSession(req, res) : null;
    if (action === 'bind' && !current) return;
    if (action === 'bind') await verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { ip: getRequestIp(req) });
    let sessionToken = null;
    const account = await wechatAccountLogin.complete(readWechatAccountLoginCookie(req), async ({ uin, nickname: wechatNickname }) => {
      const nickname = String(wechatNickname || '').trim();
      const profile = { username: nickname || `微信用户 ${uin.slice(-4)}` };
      let account;
      if (action === 'bind') {
        account = await bindExternalIdentity(current.id, {
          provider: 'wechat',
          subject: uin,
          profile,
        });
      } else {
        const result = await loginOrRegisterExternalIdentity({
          provider: 'wechat',
          subject: uin,
          profile,
        });
        account = result.account;
        const token = await createTrackedAccountSession(req, account, 'wechat', result.created);
        await syncAccountRoomIdentity(req, res, account);
        await replaceAccountSession(req, res, token);
        sessionToken = token;
      }
      return account;
    }, req.body?.flowId);
    setWechatAccountLoginCookie(res, '');
    recordAccountAuthMetric(`wechat_${action}`, 'success');
    return res.json({
      ok: true,
      account: publicAccount(account),
      ...(sessionToken ? { session: accountSessionMetadata(sessionToken) } : {}),
    });
  } catch (error) {
    recordAccountAuthMetric('wechat', error.code || 'error');
    logWechatAccountFailure(error, 'account');
    return sendAccountAuthError(res, error);
  }
});

// ---------- Linux.do OAuth：房主身份绑定 / 找回 ----------
// 只影响“把当前浏览器身份绑定到一个 Linux.do 账号”这件事，不改变匿名创建/加入房间的既有流程；
// 不登录 Linux.do 完全不受影响。持久化只写 Redis（server/linuxdoAuth.js）。

app.get('/api/auth/linuxdo/status', async (req, res) => {
  const enabled = isLinuxdoConfigured();
  if (!enabled) return res.json({ enabled: false, bound: null });

  const identity = resolveIdentityFromRequest(req);
  const roomId = String(req.query?.roomId || '').trim().toUpperCase();
  const bound = identity?.userId ? await getLinuxdoProfileForUser(identity.userId, roomId) : null;
  res.json({ enabled, bound });
});

app.get('/api/auth/linuxdo/start', async (req, res) => {
  if (!isLinuxdoConfigured()) return res.status(400).json({ error: 'Linux.do 登录未配置' });
  if (!limitLinuxdoAuth(`linuxdo-start:${getRequestIpBucket(req)}`)) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const requestedPurpose = String(req.query?.purpose || '');
  const purpose = ['recover', 'account-login', 'account-bind'].includes(requestedPurpose)
    ? requestedPurpose
    : 'bind';
  const returnPath = sanitizeReturnPath(req.query?.returnPath);
  const client = normalizeOAuthClientType(req.query?.client);
  const wantsJson = isNativeOAuthClient(client) || req.query?.responseMode === 'json' || req.headers['x-openmusic-device'] !== undefined;

  if (purpose === 'account-login') {
    try {
      const state = await issueAccountOAuthState(req, res, 'linuxdo', signLinuxdoState, { purpose, returnPath, client });
      if (wantsJson) return res.json({ url: buildLinuxdoAuthorizeUrl(state) });
      return res.redirect(buildLinuxdoAuthorizeUrl(state));
    } catch (error) {
      return sendAccountAuthError(res, error);
    }
  }

  if (purpose === 'account-bind') {
    try {
      const account = await requireAccountSession(req, res);
      if (!account) return;
      await verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { ip: getRequestIp(req) });
      const state = await issueAccountOAuthState(req, res, 'linuxdo', signLinuxdoState, { purpose, accountId: account.id, returnPath, client });
      if (!wantsJson) return res.redirect(buildLinuxdoAuthorizeUrl(state));
      return res.json({ url: buildLinuxdoAuthorizeUrl(state) });
    } catch (error) {
      return sendAccountAuthError(res, error);
    }
  }

  if (purpose === 'bind') {
    const identity = requireSessionIdentity(req, res);
    if (!identity) return;
    const roomId = String(req.query?.roomId || '').trim().toUpperCase();
    const room = roomId ? getRoomInternal(roomId) : null;
    if (!room || room.creatorId !== identity.userId) {
      return res.status(403).json({ error: '只有房主本人可以绑定 Linux.do 账号' });
    }
    try {
      const state = await issueAccountOAuthState(req, res, 'linuxdo', signLinuxdoState, { purpose: 'bind', userId: identity.userId, roomId, returnPath, client });
      if (wantsJson) return res.json({ url: buildLinuxdoAuthorizeUrl(state) });
      return res.redirect(buildLinuxdoAuthorizeUrl(state));
    } catch (error) {
      return sendAccountAuthError(res, error);
    }
  }

  // recover：此时大概率已不是原身份，不要求当前必须有身份
  const roomId = String(req.query?.roomId || '').trim().toUpperCase();
  if (!roomId) return res.status(400).json({ error: '房间号不能为空' });
  try {
    const state = await issueAccountOAuthState(req, res, 'linuxdo', signLinuxdoState, { purpose: 'recover', roomId, returnPath, client });
    if (wantsJson) return res.json({ url: buildLinuxdoAuthorizeUrl(state) });
    return res.redirect(buildLinuxdoAuthorizeUrl(state));
  } catch (error) {
    return sendAccountAuthError(res, error);
  }
});

const reportOAuthFailure = createOAuthFailureReporter({ audit: appendAdminAudit, metric: incrementMetric });

app.get('/api/auth/linuxdo/callback', async (req, res) => {
  const fail = (returnPath, reason) => res.redirect(`${sanitizeReturnPath(returnPath)}?linuxdo=${reason}`);

  if (!isLinuxdoConfigured()) { reportOAuthFailure('linuxdo', { stage: 'configuration', code: 'NOT_CONFIGURED' }); return fail('/', 'error'); }
  if (!limitLinuxdoAuth(`linuxdo-callback:${getRequestIpBucket(req)}`)) {
    return res.status(429).send('请求过于频繁，请稍后再试');
  }

  const state = verifyLinuxdoState(req.query?.state);
  if (!state) { reportOAuthFailure('linuxdo', { stage: 'state_signature', code: 'INVALID_OR_EXPIRED_STATE' }); return fail('/', 'error'); }
  const returnPath = sanitizeReturnPath(state.returnPath);
  const isClientOAuth = isNativeOAuthClient(state.client)
    && ['account-login', 'account-bind', 'bind', 'recover'].includes(state.purpose);
  const failForPurpose = (reason) => state.purpose === 'account-login' || state.purpose === 'account-bind'
    ? res.redirect(appendAccountAuthResult(returnPath, `linuxdo_${reason}`))
    : fail(returnPath, reason);

  let clientState = null;
  try {
    if (isClientOAuth) {
      const store = getRedisClient();
      if (!isRedisEnabled() || !store) throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
      clientState = await consumeClientOAuthState(store, { provider: 'linuxdo', state: req.query?.state });
      if (!clientState) {
        reportOAuthFailure('linuxdo', { stage: 'state_binding', code: 'MISSING_OR_USED_CHALLENGE' });
        return sendClientOAuthHandoffResponse(res, {
          provider: 'linuxdo',
          client: state.client,
          deepLinkUrl: `${OAUTH_CLIENT_SCHEME}://auth/open`,
          outcome: 'error',
        });
      }
    } else if (!await consumeAccountOAuthState(req, res, 'linuxdo', req.query?.state)) {
      reportOAuthFailure('linuxdo', { stage: 'state_binding', code: 'MISSING_OR_USED_CHALLENGE' });
      return failForPurpose('expired');
    }
  } catch (error) {
    reportOAuthFailure('linuxdo', oauthFailureDetails(error, 'state_binding'));
    return sendAccountAuthError(res, error);
  }

  let profile;
  let oauthStage = 'token';
  try {
    if (typeof req.query?.code !== 'string' || !req.query.code || req.query.code.length > 4096) throw Object.assign(new Error('OAuth code missing'), { code: 'access_denied' });
    const accessToken = await exchangeLinuxdoCode(req.query?.code);
    oauthStage = 'profile';
    profile = await fetchLinuxdoProfile(accessToken);
  } catch (err) {
    reportOAuthFailure('linuxdo', oauthFailureDetails(err, oauthStage));
    if (isClientOAuth && clientState) {
      try {
        return await completeClientOAuthCallback({
          res,
          provider: 'linuxdo',
          state,
          clientState,
          returnPath,
          outcome: 'error',
          reason: 'error',
        });
      } catch (handoffErr) {
        return sendAccountAuthError(res, handoffErr);
      }
    }
    return failForPurpose('error');
  }

  if (isClientOAuth && clientState) {
    try {
      return await completeClientOAuthCallback({
        res,
        provider: 'linuxdo',
        state,
        clientState,
        returnPath,
        outcome: 'ok',
        profile,
      });
    } catch (handoffErr) {
      reportOAuthFailure('linuxdo', oauthFailureDetails(handoffErr, 'account_session'));
      return sendAccountAuthError(res, handoffErr);
    }
  }

  if (state.purpose === 'admin-bind' || state.purpose === 'admin-login') {
    // 后台绑定 / 后台登录复用同一个已注册的 redirect_uri，只能在这里按 purpose 转发
    return handleLinuxdoAdminCallback(req, res, state, profile);
  }

  if (state.purpose === 'account-login' || state.purpose === 'account-bind') {
    try {
      let account;
      if (state.purpose === 'account-bind') {
        const current = await resolveAccountFromRequest(req);
        if (!current || current.id !== state.accountId) {
          return res.redirect(appendAccountAuthResult(returnPath, 'linuxdo_expired'));
        }
        account = await bindExternalIdentity(current.id, {
          provider: 'linuxdo',
          subject: profile.id,
          profile,
        });
      } else {
        const result = await loginOrRegisterExternalIdentity({
          provider: 'linuxdo',
          subject: profile.id,
          profile,
        });
        account = result.account;
      req.oauthDeviceKey = state.deviceKey === undefined ? undefined : normalizeDeviceKey(state.deviceKey);
        const token = await createTrackedAccountSession(req, account, 'linuxdo', result.created);
        await syncAccountRoomIdentity(req, res, account);
        await replaceAccountSession(req, res, token);
      }
      recordAccountAuthMetric(state.purpose.replace('account-', 'linuxdo_'), 'success');
      return res.redirect(appendAccountAuthResult(
        returnPath,
        state.purpose === 'account-bind' ? 'linuxdo_bound' : 'linuxdo_logged_in',
      ));
    } catch (error) {
      reportOAuthFailure('linuxdo', oauthFailureDetails(error, 'account_session'));
      const result = error instanceof AccountAuthError && ['IDENTITY_ALREADY_BOUND', 'PROVIDER_ALREADY_BOUND'].includes(error.code)
        ? 'linuxdo_conflict'
        : 'linuxdo_error';
      recordAccountAuthMetric(state.purpose.replace('account-', 'linuxdo_'), error instanceof AccountAuthError ? error.code : 'error');
      return res.redirect(appendAccountAuthResult(returnPath, result));
    }
  }

  if (state.purpose === 'bind') {
    // 二次核验：跳转期间房主可能已变化（转让 / 身份过期），不能只信 state
    const identity = resolveIdentityFromRequest(req);
    if (!identity?.userId || identity.userId !== state.userId) {
      return fail(returnPath, 'expired');
    }
    const room = getRoomInternal(state.roomId);
    if (!room || room.creatorId !== identity.userId) {
      return fail(returnPath, 'denied');
    }
    try {
      await bindLinuxdoToUser(profile.id, identity.userId, profile, state.roomId);
      // 授权跳转期间后台或现房主可能刚完成转让，避免把已清理的旧绑定重新写回。
      if (getRoomInternal(state.roomId)?.creatorId !== identity.userId) {
        await unbindLinuxdoForUser(identity.userId, state.roomId);
        return fail(returnPath, 'denied');
      }
    } catch (err) {
      console.error('Linux.do 绑定写入失败:', err?.message || err);
      return fail(returnPath, 'error');
    }
    return fail(returnPath, 'bound');
  }

  // recover：查已绑定的 userId，转移当前房间房主关系并重新签发身份 Cookie
  const boundUserId = await getUserIdForLinuxdo(profile.id, state.roomId);
  if (!boundUserId) return fail(returnPath, 'notfound');
  const recovery = recoverRoomOwner(state.roomId, boundUserId, resolveDeviceIdFromCookieHeader(req.headers?.cookie || '') || createServerClientId());
  if (recovery.error) return fail(returnPath, recovery.error === '房间不存在' ? 'room-notfound' : 'denied');

  const now = Math.floor(Date.now() / 1000);
  const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  const deviceId = cookieDeviceId || createServerClientId();
  await linkDeviceToUser(deviceId, boundUserId);
  setIdentityCookieHeaders(res, boundUserId, signClientId(boundUserId, now), deviceId);
  broadcastRoomUpdate(state.roomId, { immediate: true });
  if (recovery.systemMessage) emitSystemChat(state.roomId, recovery.systemMessage);
  return fail(returnPath, 'recovered');
});

app.post('/api/auth/linuxdo/client-exchange', async (req, res) => {
  return handleClientOAuthExchange(req, res, 'linuxdo');
});

app.post('/api/auth/linuxdo/unbind', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  await unbindLinuxdoForUser(identity.userId, String(req.body?.roomId || '').trim().toUpperCase());
  res.json({ success: true });
});

// ---------- GitHub OAuth：房主身份绑定 / 找回（与 Linux.do 完全对称的一套流程） ----------

app.get('/api/auth/github/status', async (req, res) => {
  const enabled = isGithubConfigured();
  if (!enabled) return res.json({ enabled: false, bound: null });

  const identity = resolveIdentityFromRequest(req);
  const roomId = String(req.query?.roomId || '').trim().toUpperCase();
  const bound = identity?.userId ? await getGithubProfileForUser(identity.userId, roomId) : null;
  res.json({ enabled: true, bound });
});

app.get('/api/auth/github/start', async (req, res) => {
  if (!isGithubConfigured()) return res.status(400).json({ error: 'GitHub 登录未配置' });
  if (!limitGithubAuth(`github-start:${getRequestIpBucket(req)}`)) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const requestedPurpose = String(req.query?.purpose || '');
  const purpose = ['recover', 'account-login', 'account-bind'].includes(requestedPurpose)
    ? requestedPurpose
    : 'bind';
  const returnPath = sanitizeGithubReturnPath(req.query?.returnPath);
  const client = normalizeOAuthClientType(req.query?.client);
  const wantsJson = isNativeOAuthClient(client) || req.query?.responseMode === 'json' || req.headers['x-openmusic-device'] !== undefined;

  if (purpose === 'account-login') {
    try {
      const state = await issueAccountOAuthState(req, res, 'github', signGithubState, { purpose, returnPath, client });
      if (wantsJson) return res.json({ url: buildGithubAuthorizeUrl(state) });
      return res.redirect(buildGithubAuthorizeUrl(state));
    } catch (error) {
      return sendAccountAuthError(res, error);
    }
  }

  if (purpose === 'account-bind') {
    try {
      const account = await requireAccountSession(req, res);
      if (!account) return;
      await verifyAccountDeviceRequest(resolveAccountSessionToken(req), req, { ip: getRequestIp(req) });
      const state = await issueAccountOAuthState(req, res, 'github', signGithubState, { purpose, accountId: account.id, returnPath, client });
      if (!wantsJson) return res.redirect(buildGithubAuthorizeUrl(state));
      return res.json({ url: buildGithubAuthorizeUrl(state) });
    } catch (error) {
      return sendAccountAuthError(res, error);
    }
  }

  if (purpose === 'bind') {
    const identity = requireSessionIdentity(req, res);
    if (!identity) return;
    const roomId = String(req.query?.roomId || '').trim().toUpperCase();
    const room = roomId ? getRoomInternal(roomId) : null;
    if (!room || room.creatorId !== identity.userId) {
      return res.status(403).json({ error: '只有房主本人可以绑定 GitHub 账号' });
    }
    try {
      const state = await issueAccountOAuthState(req, res, 'github', signGithubState, { purpose: 'bind', userId: identity.userId, roomId, returnPath, client });
      if (wantsJson) return res.json({ url: buildGithubAuthorizeUrl(state) });
      return res.redirect(buildGithubAuthorizeUrl(state));
    } catch (error) {
      return sendAccountAuthError(res, error);
    }
  }

  const roomId = String(req.query?.roomId || '').trim().toUpperCase();
  if (!roomId) return res.status(400).json({ error: '房间号不能为空' });
  try {
    const state = await issueAccountOAuthState(req, res, 'github', signGithubState, { purpose: 'recover', roomId, returnPath, client });
    if (wantsJson) return res.json({ url: buildGithubAuthorizeUrl(state) });
    return res.redirect(buildGithubAuthorizeUrl(state));
  } catch (error) {
    return sendAccountAuthError(res, error);
  }
});

app.get('/api/auth/github/callback', async (req, res) => {
  const fail = (returnPath, reason) => res.redirect(`${sanitizeGithubReturnPath(returnPath)}?github=${reason}`);

  if (!isGithubConfigured()) { reportOAuthFailure('github', { stage: 'configuration', code: 'NOT_CONFIGURED' }); return fail('/', 'error'); }
  if (!limitGithubAuth(`github-callback:${getRequestIpBucket(req)}`)) {
    return res.status(429).send('请求过于频繁，请稍后再试');
  }

  const state = verifyGithubState(req.query?.state);
  if (!state) { reportOAuthFailure('github', { stage: 'state_signature', code: 'INVALID_OR_EXPIRED_STATE' }); return fail('/', 'error'); }
  const returnPath = sanitizeGithubReturnPath(state.returnPath);
  const isClientOAuth = isNativeOAuthClient(state.client)
    && ['account-login', 'account-bind', 'bind', 'recover'].includes(state.purpose);
  const failForPurpose = (reason) => state.purpose === 'account-login' || state.purpose === 'account-bind'
    ? res.redirect(appendAccountAuthResult(returnPath, `github_${reason}`))
    : fail(returnPath, reason);

  let clientState = null;
  try {
    if (isClientOAuth) {
      const store = getRedisClient();
      if (!isRedisEnabled() || !store) throw new AccountAuthError('REDIS_UNAVAILABLE', '账户登录存储暂不可用，请稍后重试', 503);
      clientState = await consumeClientOAuthState(store, { provider: 'github', state: req.query?.state });
      if (!clientState) {
        reportOAuthFailure('github', { stage: 'state_binding', code: 'MISSING_OR_USED_CHALLENGE' });
        return sendClientOAuthHandoffResponse(res, {
          provider: 'github',
          client: state.client,
          deepLinkUrl: `${OAUTH_CLIENT_SCHEME}://auth/open`,
          outcome: 'error',
        });
      }
    } else if (!await consumeAccountOAuthState(req, res, 'github', req.query?.state)) {
      reportOAuthFailure('github', { stage: 'state_binding', code: 'MISSING_OR_USED_CHALLENGE' });
      return failForPurpose('expired');
    }
  } catch (error) {
    reportOAuthFailure('github', oauthFailureDetails(error, 'state_binding'));
    return sendAccountAuthError(res, error);
  }

  let profile;
  let oauthStage = 'token';
  try {
    if (typeof req.query?.code !== 'string' || !req.query.code || req.query.code.length > 4096) throw Object.assign(new Error('OAuth code missing'), { code: 'access_denied' });
    const accessToken = await exchangeGithubCode(req.query?.code);
    oauthStage = 'profile';
    profile = await fetchGithubProfile(accessToken);
  } catch (err) {
    reportOAuthFailure('github', oauthFailureDetails(err, oauthStage));
    if (isClientOAuth && clientState) {
      try {
        return await completeClientOAuthCallback({
          res,
          provider: 'github',
          state,
          clientState,
          returnPath,
          outcome: 'error',
          reason: 'error',
        });
      } catch (handoffErr) {
        return sendAccountAuthError(res, handoffErr);
      }
    }
    return failForPurpose('error');
  }

  if (isClientOAuth && clientState) {
    try {
      return await completeClientOAuthCallback({
        res,
        provider: 'github',
        state,
        clientState,
        returnPath,
        outcome: 'ok',
        profile,
      });
    } catch (handoffErr) {
      reportOAuthFailure('github', oauthFailureDetails(handoffErr, 'account_session'));
      return sendAccountAuthError(res, handoffErr);
    }
  }

  if (state.purpose === 'admin-bind' || state.purpose === 'admin-login') {
    // 后台绑定 / 后台登录复用同一个已注册的 redirect_uri，只能在这里按 purpose 转发
    return handleGithubAdminCallback(req, res, state, profile);
  }

  if (state.purpose === 'account-login' || state.purpose === 'account-bind') {
    try {
      let account;
      if (state.purpose === 'account-bind') {
        const current = await resolveAccountFromRequest(req);
        if (!current || current.id !== state.accountId) {
          return res.redirect(appendAccountAuthResult(returnPath, 'github_expired'));
        }
        account = await bindExternalIdentity(current.id, {
          provider: 'github',
          subject: profile.id,
          profile,
        });
      } else {
        const result = await loginOrRegisterExternalIdentity({
          provider: 'github',
          subject: profile.id,
          profile,
        });
        account = result.account;
      req.oauthDeviceKey = state.deviceKey === undefined ? undefined : normalizeDeviceKey(state.deviceKey);
        const token = await createTrackedAccountSession(req, account, 'github', result.created);
        await syncAccountRoomIdentity(req, res, account);
        await replaceAccountSession(req, res, token);
      }
      recordAccountAuthMetric(state.purpose.replace('account-', 'github_'), 'success');
      return res.redirect(appendAccountAuthResult(
        returnPath,
        state.purpose === 'account-bind' ? 'github_bound' : 'github_logged_in',
      ));
    } catch (error) {
      reportOAuthFailure('github', oauthFailureDetails(error, 'account_session'));
      const result = error instanceof AccountAuthError && ['IDENTITY_ALREADY_BOUND', 'PROVIDER_ALREADY_BOUND'].includes(error.code)
        ? 'github_conflict'
        : 'github_error';
      recordAccountAuthMetric(state.purpose.replace('account-', 'github_'), error instanceof AccountAuthError ? error.code : 'error');
      return res.redirect(appendAccountAuthResult(returnPath, result));
    }
  }

  if (state.purpose === 'bind') {
    const identity = resolveIdentityFromRequest(req);
    if (!identity?.userId || identity.userId !== state.userId) {
      return fail(returnPath, 'expired');
    }
    const room = getRoomInternal(state.roomId);
    if (!room || room.creatorId !== identity.userId) {
      return fail(returnPath, 'denied');
    }
    try {
      await bindGithubToUser(profile.id, identity.userId, profile, state.roomId);
      // 授权跳转期间后台或现房主可能刚完成转让，避免把已清理的旧绑定重新写回。
      if (getRoomInternal(state.roomId)?.creatorId !== identity.userId) {
        await unbindGithubForUser(identity.userId, state.roomId);
        return fail(returnPath, 'denied');
      }
    } catch (err) {
      console.error('GitHub 绑定写入失败:', err?.message || err);
      return fail(returnPath, 'error');
    }
    return fail(returnPath, 'bound');
  }

  const boundUserId = await getUserIdForGithub(profile.id, state.roomId);
  if (!boundUserId) return fail(returnPath, 'notfound');
  const recovery = recoverRoomOwner(state.roomId, boundUserId, resolveDeviceIdFromCookieHeader(req.headers?.cookie || '') || createServerClientId());
  if (recovery.error) return fail(returnPath, recovery.error === '房间不存在' ? 'room-notfound' : 'denied');

  const now = Math.floor(Date.now() / 1000);
  const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  const deviceId = cookieDeviceId || createServerClientId();
  await linkDeviceToUser(deviceId, boundUserId);
  setIdentityCookieHeaders(res, boundUserId, signClientId(boundUserId, now), deviceId);
  broadcastRoomUpdate(state.roomId, { immediate: true });
  if (recovery.systemMessage) emitSystemChat(state.roomId, recovery.systemMessage);
  return fail(returnPath, 'recovered');
});

app.post('/api/auth/github/client-exchange', async (req, res) => {
  return handleClientOAuthExchange(req, res, 'github');
});

app.post('/api/auth/github/unbind', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  await unbindGithubForUser(identity.userId, String(req.body?.roomId || '').trim().toUpperCase());
  res.json({ success: true });
});


// ---------- 文件传输助手 UIN：房主身份绑定 / 找回 ----------
// 绑定和找回只接收服务端签发的一次性微信登录证明；
// 不上传 sid / skey / pass_ticket，也不把它们写入 Redis。
app.get('/api/auth/wechat-uin/status', async (req, res) => {
  const identity = resolveIdentityFromRequest(req);
  const bound = identity?.userId
    ? await wechatUinStore.getProfileForUser(identity.userId, String(req.query?.roomId || '').trim().toUpperCase())
    : null;
  res.json({ enabled: wechatUinStore.isEnabled(), bound });
});

app.post('/api/auth/wechat-uin/bind', async (req, res) => {
  if (!limitWechatUinAuth(`wechat-uin-bind:${getRequestIpBucket(req)}`)) {
    return res.status(429).json({ error: '微信绑定请求过于频繁，请稍后再试' });
  }
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;

  const roomId = String(req.body?.roomId || '').trim().toUpperCase();
  const room = roomId ? getRoomInternal(roomId) : null;
  if (!room || room.creatorId !== identity.userId) {
    return res.status(403).json({ error: '只有房主本人可以绑定微信身份' });
  }

  try {
    const proof = await consumeWechatLoginProof(req, res);
    if (!proof) {
      return res.status(401).json({ error: '微信登录凭证无效或已过期，请重新扫码', code: 'WECHAT_PROOF_INVALID' });
    }
    const binding = await wechatUinStore.bindToUser(proof.uin, identity.userId, roomId);
    return res.json({ success: true, binding });
  } catch (err) {
    if (err?.code === WECHAT_UIN_CONFLICT) {
      return res.status(409).json({ error: err.message });
    }
    console.error('微信 UIN 绑定失败:', err?.message || err);
    return res.status(500).json({ error: err?.message || '微信绑定失败' });
  }
});

app.post('/api/auth/wechat-uin/recover', async (req, res) => {
  const roomId = String(req.body?.roomId || '').trim().toUpperCase();
  if (!roomId) return res.status(400).json({ error: '房间号不能为空' });
  if (!limitWechatUinAuth(`wechat-uin-recover:${getRequestIpBucket(req)}`)) {
    return res.status(429).json({ error: '微信找回请求过于频繁，请稍后再试' });
  }
  const proof = await consumeWechatLoginProof(req, res);
  if (!proof) return res.status(401).json({ error: '微信登录凭证无效或已过期，请重新扫码', code: 'WECHAT_PROOF_INVALID' });
  const userId = await wechatUinStore.getUserIdForUin(proof.uin, roomId);
  if (!userId) return res.status(404).json({ error: '这个微信账号还没有绑定过房主身份' });

  const cookieDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  const deviceId = cookieDeviceId || createServerClientId();
  const recovery = recoverRoomOwner(roomId, userId, deviceId);
  if (recovery.error) {
    const status = recovery.error === '房间不存在' ? 404 : 403;
    return res.status(status).json({ error: recovery.error });
  }

  const now = Math.floor(Date.now() / 1000);
  await linkDeviceToUser(deviceId, userId);
  setIdentityCookieHeaders(res, userId, signClientId(userId, now), deviceId);
  if (recovery.systemMessage) {
    broadcastRoomUpdate(roomId);
    emitSystemChat(roomId, recovery.systemMessage);
  }
  return res.json({ success: true, roomId, recoveredUserId: userId });
});

app.post('/api/auth/wechat-uin/unbind', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  const roomId = String(req.body?.roomId || '').trim().toUpperCase();
  await wechatUinStore.unbindForUser(identity.userId, roomId);
  res.json({ success: true });
});

app.post('/api/error-reports', async (req, res) => {
  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    return res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
  }
  const ip = getRequestIp(req);
  if (!limitErrorReport(`error-report:${getIpRateBucket(ip)}:${identity.userId}`)) {
    return res.status(429).json({ error: '上报过于频繁，请稍后再试' });
  }

  const result = await createErrorReport({
    type: req.body?.type,
    description: req.body?.description,
    snapshot: req.body?.snapshot,
    snapshots: req.body?.snapshots,
    events: req.body?.events,
    meta: req.body?.meta,
    ip,
    userId: identity.userId,
  });
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ success: true, report: result.report });
});

app.get('/api/error-reports/pending-solutions', async (req, res) => {
  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    return res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
  }
  const solutions = await listPendingSolutionsForUser(identity.userId);
  res.json({ solutions });
});

app.post('/api/error-reports/:id/ack-solution', async (req, res) => {
  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    return res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
  }
  const result = await ackErrorReportSolution(req.params.id, identity.userId);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ success: true });
});

app.get('/api/permanent-decisions/pending', async (req, res) => {
  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    return res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
  }
  const notices = await listPendingPermanentNoticesForUser(identity.userId);
  res.json({
    notices: notices.map((item) => ({
      id: item.id,
      roomId: item.roomId,
      roomName: item.roomName,
      approved: Boolean(item.approved),
      reason: item.reason || '',
      at: item.at,
    })),
  });
});

app.post('/api/permanent-decisions/:id/ack', async (req, res) => {
  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    return res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
  }
  const result = await ackPermanentDecisionNotice(req.params.id, identity.userId);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ success: true });
});

app.get('/api/rooms', async (req, res) => {
  if (req.publicLobbyPreview) {
    const rate = await distributedSocketRateLimiter.consume({ scope: 'http:public-lobby', principal: `ip:${getRequestIpBucket(req)}`, windowMs: 60_000, max: 60 });
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))));
      return res.status(rate.unavailable ? 503 : 429).json({ error: '大厅暂时繁忙，请稍后重试', code: rate.unavailable ? 'LOBBY_UNAVAILABLE' : 'LOBBY_RATE_LIMITED' });
    }
    return res.json(await listRooms(''));
  }
  const identity = req.apiIdentity || resolveIdentityFromRequest(req);
  res.json(await listRooms(identity?.userId || ''));
});

app.get('/api/rooms/random-match', async (req, res) => {
  const identity = req.apiIdentity || resolveIdentityFromRequest(req);
  const room = await findRandomMatchRoom(identity?.userId || '');
  if (!room) {
    return res.status(404).json({ error: '暂时没有可随机加入的公开房间' });
  }
  res.json(room);
});

app.post('/api/rooms', async (req, res) => {
  const createIp = getRequestIp(req);
  const createDeviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');

  if (isSiteBanned({ ip: createIp, deviceId: createDeviceId })) {
    // 不暴露封禁细节；拦截本身不写审计（高频重试无价值）
    const code = SOFT_BLOCK_CODES.SITE_BAN;
    res.setHeader('Cache-Control', 'no-store, no-cache, private, max-age=0');
    res.setHeader('X-OpenMusic-Site-Blocked', '1');
    setSoftBlockHeaders(res, code);
    return res.status(503).json(softBlockPayload(code));
  }

  const name = req.body?.name;
  const password = req.body?.password;
  const account = await resolveAccountFromRequest(req);
  const musicOwner = account || await resolveAnonymousAccount(req);
  if (!musicOwner) return res.status(401).json({ error: '请先登录账户', code: 'ACCOUNT_AUTH_REQUIRED' });
  const accountRoomUserId = account ? await syncAccountRoomIdentity(req, res, account) : null;
  const identity = resolveIdentityFromRequest(req);
  const creatorId = accountRoomUserId || identity?.userId;
  if (!creatorId) {
    return res.status(401).json({ error: '会话未就绪，请刷新页面后重试' });
  }

  // 先复用空闲自建房，避免冷却把「再建一次」误拦成失败
  const idleOwned = findIdleOwnedRoom({
    creatorId,
    creatorDeviceId: createDeviceId,
    ownerAccountId: account?.id || null,
  });
  if (idleOwned) {
    const reused = await reuseIdleOwnedRoom(idleOwned.id, { name, password });
    if (reused?.error) {
      return res.status(400).json({ error: reused.error });
    }
    let room = reused || idleOwned;
    if (account?.id) {
      const bound = setRoomOwnerAccountId(room.id, creatorId, account.id);
      if (!bound.error) await addRoomToAccountIndex(account.id, room.id);
      if (!bound.error) {
        try {
          room = await restoreAccountMusicToRoom(account.id, room);
        } catch {
          return res.status(503).json({ error: '房间已创建，但账户会员恢复失败，请稍后重新创建以重试', code: 'ACCOUNT_MUSIC_RESTORE_FAILED', roomId: room.id });
        }
      }
    } else {
      try {
        room = await restoreAccountMusicToRoom(musicOwner.id, room, { ownerUserId: creatorId });
      } catch {
        return res.status(503).json({ error: '房间已创建，但设备 Cookie 音乐缓存恢复失败，请稍后重新创建以重试', code: 'MUSIC_COOKIE_CACHE_RESTORE_FAILED', roomId: room.id });
      }
    }
    recordRoomCreate({
      ip: createIp,
      deviceId: createDeviceId,
      userId: creatorId,
    });
    return res.json(room);
  }

  const cooldown = checkRoomCreateCooldown({
    ip: createIp,
    deviceId: createDeviceId,
    userId: creatorId,
  });
  if (!cooldown.allowed) {
    const code = cooldown.code || SOFT_BLOCK_CODES.ROOM_CREATE_COOLDOWN;
    appendAdminAudit('room_create_blocked', {
      reason: 'cooldown',
      code,
      userId: creatorId,
      deviceId: createDeviceId || '',
      retryAfterSec: cooldown.retryAfterSec || 0,
    }, createIp);
    setSoftBlockHeaders(res, code);
    const retryAfterSec = cooldown.retryAfterSec || 0;
    const message = code === SOFT_BLOCK_CODES.ROOM_CREATE_COOLDOWN_IP
      ? `刚刚已经创建过房间啦，请 ${retryAfterSec} 秒后再试～`
      : `你创建房间有点频繁啦，请 ${retryAfterSec} 秒后再试～`;
    return res.status(429).json({
      error: message,
      code,
      retryAfterSec,
    });
  }

  // 每人最多同时保留 N 个自建房（runtimeConfig.roomCreateMaxOwned；0 = 不限制）
  const maxOwned = Number(getRuntimeConfig().roomCreateMaxOwned) || 0;
  const ownedCount = countOwnedRooms({
    creatorId,
    creatorDeviceId: createDeviceId,
  });
  if (maxOwned > 0 && ownedCount >= maxOwned) {
    appendAdminAudit('room_create_blocked', {
      reason: 'max_owned_rooms',
      userId: creatorId,
      deviceId: createDeviceId || '',
      ownedCount,
      maxOwnedRooms: maxOwned,
    }, createIp);
    return res.status(400).json({
      error: '你创建的房间有点多啦，先解散不用的房间，再回来开新的吧～',
    });
  }

  const room = await createRoom({
    name,
    password,
    creatorId,
    creatorDeviceId: createDeviceId,
    creatorIp: createIp,
    ownerAccountId: account?.id || null,
  });
  if (room?.error) {
    return res.status(400).json({ error: room.error });
  }

  recordRoomCreate({
    ip: createIp,
    deviceId: createDeviceId,
    userId: creatorId,
  });

  if (account?.id && room?.id) await addRoomToAccountIndex(account.id, room.id);
  if (account?.id && room?.id) {
    try {
      return res.json(await restoreAccountMusicToRoom(account.id, room));
    } catch {
      return res.status(503).json({ error: '房间已创建，但账户会员恢复失败，请稍后重新创建以重试', code: 'ACCOUNT_MUSIC_RESTORE_FAILED', roomId: room.id });
    }
  }
  if (room?.id) {
    try {
      return res.json(await restoreAccountMusicToRoom(musicOwner.id, room, { ownerUserId: creatorId }));
    } catch {
      return res.status(503).json({ error: '房间已创建，但设备 Cookie 音乐缓存恢复失败，请稍后重新创建以重试', code: 'MUSIC_COOKIE_CACHE_RESTORE_FAILED', roomId: room.id });
    }
  }

  res.json(room);
});

app.get('/api/account/rooms', async (req, res) => {
  const account = await requireAccountSession(req, res);
  if (!account) return;
  try {
    const ids = await listRoomIdsForAccount(account.id);
    if (!Array.isArray(ids)) {
      return res.status(503).json({ error: '房间列表暂不可用，请稍后重试', code: 'REDIS_UNAVAILABLE' });
    }
    const rooms = [];
    for (const id of ids) {
      const room = getRoomInternal(id);
      if (!room || room.ownerAccountId !== account.id) continue;
      rooms.push({
        id: room.id,
        name: room.name,
        isLocked: Boolean(room.isLocked || room.passwordHash),
        userCount: room.users?.size || 0,
        createdAt: Number(room.createdAt) || 0,
        ownerAccountId: room.ownerAccountId || null,
      });
    }
    rooms.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    return res.json({ rooms });
  } catch (error) {
    console.error('[Account Rooms] 获取房间列表失败:', error?.message || error);
    return res.status(503).json({ error: '房间列表暂不可用，请稍后重试', code: 'REDIS_UNAVAILABLE' });
  }
});

app.post('/api/account/rooms/:id/claim', async (req, res) => {
  const account = await requireAccountSession(req, res);
  if (!account) return;
  const accountRoomUserId = await syncAccountRoomIdentity(req, res, account);
  if (!accountRoomUserId) return res.status(401).json({ error: '账户身份未就绪', code: 'SESSION_REQUIRED' });
  const room = getRoomInternal(req.params.id);
  const identity = resolveIdentityFromRequest(req);
  const deviceId = resolveDeviceIdFromCookieHeader(req.headers?.cookie || '');
  if (!room) return res.status(404).json({ error: '房间不存在', code: 'ROOM_NOT_FOUND' });
  const hasCreatorProof = Boolean(
    identity?.userId && identity.userId === room.creatorId,
  ) || Boolean(deviceId && deviceId === room.creatorDeviceId);
  if (!hasCreatorProof) {
    return res.status(403).json({ error: '当前身份不具备房主认领凭证', code: 'ROOM_CLAIM_FORBIDDEN' });
  }
  const result = setRoomOwnerAccountId(room.id, room.creatorId, account.id, accountRoomUserId);
  if (result.error) {
    const status = result.error === '房间已绑定其他账户' ? 409 : 403;
    return res.status(status).json({ error: result.error, code: status === 409 ? 'ROOM_ACCOUNT_CONFLICT' : 'ROOM_CLAIM_FORBIDDEN' });
  }
  await addRoomToAccountIndex(account.id, room.id);
  await accountMusic.rememberRoom(account.id, getRoomInternal(room.id));
  return res.json({ success: true, changed: Boolean(result.changed) });
});

app.get('/api/account/music-accounts', async (req, res) => {
  const account = await requireAccountSession(req, res);
  if (!account) return;
  try {
    return res.json({ accounts: await accountMusic.list(account.id) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || '读取账户会员信息失败', code: error.code || 'ACCOUNT_MUSIC_READ_FAILED' });
  }
});

app.post('/api/account/music-accounts/:platform/shared', async (req, res) => {
  const account = await requireAccountSession(req, res);
  if (!account) return;
  try {
    const shared = req.body?.shared === true;
    const metadata = await accountMusic.setShared(account.id, req.params.platform, shared);
    return res.json({ success: true, account: metadata });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || '更新账户会员共享失败', code: error.code || 'ACCOUNT_MUSIC_SHARE_FAILED' });
  }
});

app.delete('/api/account/music-accounts/:platform', async (req, res) => {
  const account = await requireAccountSession(req, res);
  if (!account) return;
  try {
    return res.json({ success: true, accounts: await accountMusic.remove(account.id, req.params.platform) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || '删除账户会员信息失败', code: error.code || 'ACCOUNT_MUSIC_DELETE_FAILED' });
  }
});

app.get('/api/account/favorite-sync', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitProxyRequest(proxyLimitKey('favorite-sync-read', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  try {
    const prefs = await favoriteSyncPrefs.getPrefs(identity.userId);
    return res.json({ success: true, prefs });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, error: error.message || '读取收藏同步配置失败', code: error.code || 'FAVORITE_SYNC_READ_FAILED' });
  }
});

app.put('/api/account/favorite-sync', async (req, res) => {
  const identity = requireSessionIdentity(req, res);
  if (!identity) return;
  if (!limitProxyRequest(proxyLimitKey('favorite-sync-write', req))) {
    return res.status(429).json({ success: false, error: '请求过于频繁，请稍后再试' });
  }
  try {
    const prefs = await favoriteSyncPrefs.setPrefs(identity.userId, req.body);
    return res.json({ success: true, prefs });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, error: error.message || '保存收藏同步配置失败', code: error.code || 'FAVORITE_SYNC_WRITE_FAILED' });
  }
});

app.post('/api/account/favorites/sync', async (req, res) => {
  const account = await requireAccountSession(req, res);
  if (!account) return;
  if (req.body?.accountId !== undefined && req.body.accountId !== account.id) {
    return res.status(409).json({ error: '账户已变化，请重新登录后迁移收藏', code: 'ACCOUNT_CHANGED' });
  }
  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) return res.status(401).json({ error: '会话未就绪', code: 'SESSION_REQUIRED' });
  const cookies = parseCookieHeader(req.headers?.cookie || '');
  const handoff = verifyGuestHandoff(cookies[GUEST_HANDOFF_COOKIE], identity.userId);
  const rawLocalSongs = Array.isArray(req.body?.songs) ? req.body.songs.slice(0, 1000) : [];
  const localCategories = Array.isArray(req.body?.categories) ? req.body.categories.slice(0, 50) : [];
  if (Array.isArray(req.body?.categories) && req.body.categories.length > 50) {
    return res.status(400).json({ error: '收藏分类超过上限，本机缓存会保留，请整理后重试', code: 'FAVORITES_CATEGORY_LIMIT' });
  }
  const localSongs = rawLocalSongs.map(sanitizeFavoriteSongInput).filter(Boolean);
  const rejectedSongs = rawLocalSongs.length - localSongs.length;
  // 旧浏览器缓存仅作为导入内容写入当前已登录身份，不能用于查询或认领任意游客的 Redis 数据
  // handoff 只补充已验证的来源关系，不作为本地内容导入权限，最终读写权威仍是 Redis
  const categoryResult = await importFavoriteCategories(identity.userId, localCategories);
  if (categoryResult.error) return res.status(400).json({ error: categoryResult.error, code: 'FAVORITES_SYNC_FAILED' });
  const storedCategories = new Set((categoryResult.categories || []).map(value => String(value).trim().toLowerCase()));
  if (localCategories.some(value => String(value || '').trim() && !storedCategories.has(String(value).trim().toLowerCase()))) {
    return res.status(409).json({ error: '部分收藏分类未能保存，本机缓存会保留，请整理分类后重试', code: 'FAVORITES_CATEGORY_INCOMPLETE' });
  }
  const result = localSongs.length > 0
    ? await importFavoriteSongs(identity.userId, filterFavoriteCategories(localSongs, categoryResult.categories))
    : { favorites: await listFavoriteSongs(identity.userId), imported: 0, dropped: 0 };
  if (result.error) return res.status(400).json({ error: result.error, code: 'FAVORITES_SYNC_FAILED' });
  const rawAlbumsInput = Array.isArray(req.body?.albums) ? req.body.albums : [];
  const rawLocalAlbums = rawAlbumsInput.slice(0, 500);
  const overflowAlbums = Math.max(0, rawAlbumsInput.length - rawLocalAlbums.length);
  const localAlbums = rawLocalAlbums.map(sanitizeFavoriteAlbumInput).filter(Boolean);
  const rejectedAlbums = rawLocalAlbums.length - localAlbums.length;
  const albumResult = localAlbums.length > 0
    ? await importFavoriteAlbums(identity.userId, localAlbums)
    : { albums: await listFavoriteAlbums(identity.userId), imported: 0, dropped: 0, maxAlbums: 500 };
  if (albumResult.error) return res.status(400).json({ error: albumResult.error, code: 'FAVORITES_SYNC_FAILED' });
  const albumsDropped = (albumResult.dropped || 0) + rejectedAlbums + overflowAlbums;
  return res.json({
    success: true,
    status: handoff?.sourceUserId === identity.userId ? 'identity_same' : 'merged',
    identitySame: Boolean(handoff?.sourceUserId === identity.userId),
    favorites: result.favorites,
    albums: albumResult.albums,
    imported: result.imported,
    dropped: (result.dropped || 0) + rejectedSongs,
    albumsImported: albumResult.imported || 0,
    albumsDropped,
    maxFavorites: result.maxFavorites,
    maxFavoriteAlbums: albumResult.maxAlbums || 500,
    categories: categoryResult.categories,
  });
});

app.get('/api/rooms/:id/cover', async (req, res) => {
  const rate = await distributedSocketRateLimiter.consume({
    scope: 'http:public-cover',
    principal: `ip:${getRequestIpBucket(req)}`,
    windowMs: 60_000,
    max: 240,
  });
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rate.retryAfterMs / 1000))));
    return res.status(rate.unavailable ? 503 : 429).json({
      error: '封面请求暂时繁忙，请稍后重试',
      code: rate.unavailable ? 'COVER_UNAVAILABLE' : 'COVER_RATE_LIMITED',
    });
  }
  const roomId = String(req.params.id || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{4,64}$/u.test(roomId)) {
    return res.status(404).end();
  }
  const asset = getRoomCustomCoverAsset(roomId);
  if (!asset) {
    return res.status(404).end();
  }
  const etag = `"${asset.hash}"`;
  const existingVary = res.getHeader('Vary');
  if (existingVary) {
    const filteredVary = (Array.isArray(existingVary) ? existingVary.join(',') : String(existingVary))
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item && item.toLowerCase() !== 'cookie');
    if (filteredVary.length) res.setHeader('Vary', filteredVary.join(', '));
    else res.removeHeader('Vary');
  }
  const versionMatches = String(req.query.v || '').trim() === asset.hash;
  const maxAge = versionMatches ? 86400 : 300;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', versionMatches
    ? `public, max-age=${maxAge}, immutable, no-transform`
    : `public, max-age=${maxAge}, must-revalidate, no-transform`);
  res.setHeader('CDN-Cache-Control', `public, max-age=${maxAge}`);
  res.removeHeader('Surrogate-Control');
  res.removeHeader('Pragma');
  const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
  if (ifNoneMatch === etag || ifNoneMatch === `W/${etag}`) {
    return res.status(304).end();
  }
  res.setHeader('Content-Type', asset.contentType);
  return res.status(200).send(asset.buffer);
});

app.get('/api/rooms/:id/highlights', async (req, res) => {
  const identity = req.apiIdentity || resolveIdentityFromRequest(req);
  const access = canUserAccessRoomHighlights(req.params.id, identity?.userId || '');
  if (!access.exists) return res.status(404).json({ error: '房间不存在' });
  if (!access.allowed) {
    return res.status(403).json({ error: '请先加入房间后再查看本房精选', code: 'ROOM_HIGHLIGHTS_FORBIDDEN' });
  }
  const limit = Math.min(Math.max(1, Number(req.query.limit) || 30), 40);
  const highlights = await listRoomHighlights(access.roomId, limit);
  res.json(highlights);
});

app.get('/api/rooms/:id/listening-card', async (req, res) => {
  if (!limitProxyRequest(proxyLimitKey('listening-card', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试', code: 'RATE_LIMITED' });
  }
  const identity = req.apiIdentity || resolveIdentityFromRequest(req);
  const access = canUserAccessRoomHighlights(req.params.id, identity?.userId || '');
  if (!access.exists) return res.status(404).json({ error: '房间不存在' });
  if (!access.allowed) {
    return res.status(403).json({ error: '请先加入房间后再查看听歌卡', code: 'ROOM_LISTENING_CARD_FORBIDDEN' });
  }
  try {
    const internal = getRoomInternal(access.roomId);
    const stats = await getRoomListeningCardStats(access.roomId, identity?.userId || '');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...stats,
      roomName: internal?.name || access.roomId,
    });
  } catch (err) {
    console.warn('[listening-card] 获取听歌统计失败:', err?.message || err);
    res.status(500).json({ error: '听歌统计暂不可用，请稍后重试' });
  }
});

app.get('/api/rooms/:id', (req, res) => {
  const room = getRoomPublic(req.params.id);
  if (!room) return res.status(404).json({ error: '房间不存在' });
  res.json(room);
});

app.get('/api/chat/upload-config', (_req, res) => {
  res.json({ enabled: isQiniuConfigured() });
});

app.get('/api/chat/sticker-search-config', (_req, res) => {
  res.json({ enabled: isApihzStickerConfigured() });
});

app.get('/api/chat/ai-config', (_req, res) => {
  res.json(getPublicRoomAiConfig());
});

app.get('/api/chat/sticker-search', async (req, res) => {
  if (!isApihzStickerConfigured()) {
    return res.status(503).json({ error: '未配置表情包搜索' });
  }

  if (!requireSessionIdentity(req, res)) return;
  if (!limitProxyRequest(proxyLimitKey('sticker-search', req))) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const words = limitText(req.query.words, 32);
  const page = Math.max(1, Math.min(200, Number(req.query.page) || 1));
  const limit = Math.max(1, Math.min(20, Number(req.query.limit) || 15));
  if (!words) {
    return res.status(400).json({ error: '请输入搜索关键词' });
  }

  try {
    const result = await searchApihzStickers(words, page, limit);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || '搜索失败' });
  }
});

app.post('/api/chat/upload-token', (req, res) => {
  if (!isQiniuConfigured()) {
    return res.status(503).json({ error: '图片上传未配置' });
  }

  if (!limitProxyRequest(`chat-upload:${getRequestIpBucket(req)}`)) {
    return res.status(429).json({ error: '请求过于频繁，请稍后再试' });
  }

  const roomId = limitText(req.body?.roomId, 32);
  const ext = limitText(req.body?.ext, 8).toLowerCase();
  if (!roomId) {
    return res.status(400).json({ error: '房间无效' });
  }

  const identity = resolveIdentityFromRequest(req);
  if (!identity?.userId) {
    return res.status(401).json({ error: '未登录' });
  }

  const room = getRoomInternal(roomId);
  if (!room) {
    return res.status(404).json({ error: '房间不存在' });
  }

  if (!room.users.has(identity.userId)) {
    return res.status(403).json({ error: '未加入房间' });
  }

  if (room.muteAll || room.mutedUserIds?.has(identity.userId)) {
    return res.status(403).json({ error: room.muteAll ? '当前房间已全体禁言' : '你已被禁言' });
  }

  try {
    const tokenData = createChatImageUploadToken(roomId, ext);
    res.json(tokenData);
  } catch (err) {
    res.status(400).json({ error: err.message || '生成上传凭证失败' });
  }
});

function resolveAndroidApkPath() {
  const candidates = [
    path.join(__dirname, 'downloads/openmusic.apk'),
    path.join(clientDist, 'downloads/openmusic.apk'),
    path.join(clientDist, 'downloads/apk'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveWindowsDesktopClientPath() {
  const candidates = [
    path.join(__dirname, 'downloads/openmusic-desktop-setup.exe'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function sendAndroidApk(req, res) {
  const apkPath = resolveAndroidApkPath();
  if (!apkPath) {
    return res.status(404).type('text/plain; charset=utf-8').send(
      'APK 尚未部署。请将 GitHub Actions 构建的 app-debug.apk 上传到 server/downloads/openmusic.apk',
    );
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.download(apkPath, 'openmusic.apk');
}

function sendWindowsDesktopClient(req, res) {
  const clientPath = resolveWindowsDesktopClientPath();
  if (!clientPath) {
    return res.status(404).type('text/plain; charset=utf-8').send(
      'Windows 客户端尚未构建。请在项目根目录执行 npm run build。',
    );
  }
  res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
  res.download(clientPath, 'openmusic-desktop-setup.exe');
}

app.get('/downloads/openmusic.apk', sendAndroidApk);
app.get('/downloads/openmusic-desktop-setup.exe', sendWindowsDesktopClient);

mountWechatFileHelperProxy(app, fetchWithTimeout, {
  requireAuth: (req, res) => {
    const identity = requireSessionIdentity(req, res);
    if (!identity) return false;
    req.wxProxyTenantId = req.account?.id || identity.userId;
    return true;
  },
  secureCookies: IS_PRODUCTION,
});

const SEO_RELEASE_STAT_TTL_MS = 5_000;
let seoReleaseCache = {
  checkedAt: 0,
  mtimeMs: -1,
  latestTag: '',
  value: { appVersion: '', builtAt: '', lastmod: '', releaseNotes: [], changelogReleases: [] },
};

function isSemanticReleaseTag(value) {
  return /^v?\d+\.\d+\.\d+/i.test(String(value || '').trim());
}

function readSeoReleaseContext() {
  const now = Date.now();
  const changelogReleases = getChangelogReleases().slice(0, 8);
  const latestTag = String(changelogReleases[0]?.version || '').trim();
  const latestReleaseDate = String(changelogReleases[0]?.date || '').trim();
  if (now - seoReleaseCache.checkedAt < SEO_RELEASE_STAT_TTL_MS && seoReleaseCache.latestTag === latestTag) {
    return seoReleaseCache.value;
  }
  const versionPath = path.join(clientDist, 'version.json');
  try {
    const stat = fs.statSync(versionPath);
    if (seoReleaseCache.mtimeMs === stat.mtimeMs && seoReleaseCache.latestTag === latestTag) {
      seoReleaseCache.checkedAt = now;
      return seoReleaseCache.value;
    }
    const raw = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
    const builtAt = String(raw?.builtAt || latestReleaseDate || '').trim();
    const lastmodMatch = builtAt.match(/^(\d{4}-\d{2}-\d{2})/);
    const lastmod = lastmodMatch ? lastmodMatch[1] : (latestReleaseDate || new Date(stat.mtimeMs).toISOString().slice(0, 10));
    const rawVersion = String(raw?.version || raw?.buildId || '').trim();
    const preferredVersion = (isSemanticReleaseTag(rawVersion) ? rawVersion : (latestTag || rawVersion)).slice(0, 48);
    const value = {
      appVersion: preferredVersion,
      builtAt,
      lastmod,
      releaseNotes: Array.isArray(raw?.notes) ? raw.notes.map((n) => String(n || '').trim()).filter(Boolean).slice(0, 12) : [],
      changelogReleases,
    };
    seoReleaseCache = { checkedAt: now, mtimeMs: stat.mtimeMs, latestTag, value };
    return value;
  } catch {
    const value = {
      ...seoReleaseCache.value,
      appVersion: seoReleaseCache.value.appVersion || latestTag.slice(0, 48),
      builtAt: seoReleaseCache.value.builtAt || latestReleaseDate,
      lastmod: seoReleaseCache.value.lastmod || latestReleaseDate,
      changelogReleases,
    };
    seoReleaseCache = { checkedAt: now, mtimeMs: seoReleaseCache.mtimeMs, latestTag, value };
    return value;
  }
}

app.get('/robots.txt', (req, res) => {
  const runtime = getRuntimeConfig();
  const origin = resolveSiteOrigin(req, ALLOWED_ORIGINS, {
    canonicalEnv: runtime.seoCanonicalUrl || SITE_CANONICAL_URL,
  });
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(buildRobotsTxt(origin));
});

app.get('/sitemap.xml', (req, res) => {
  const runtime = getRuntimeConfig();
  const origin = resolveSiteOrigin(req, ALLOWED_ORIGINS, {
    canonicalEnv: runtime.seoCanonicalUrl || SITE_CANONICAL_URL,
  });
  const release = readSeoReleaseContext();
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('application/xml; charset=utf-8').send(buildSitemapXml(origin, {
    alternateOrigin: runtime.seoAlternateOrigin,
    localeRole: runtime.seoLocaleRole,
    lastmod: release.lastmod,
  }));
});

app.get(['/llms.txt', '/.well-known/llms.txt'], (req, res) => {
  const runtime = getRuntimeConfig();
  const origin = resolveSiteOrigin(req, ALLOWED_ORIGINS, {
    canonicalEnv: runtime.seoCanonicalUrl || SITE_CANONICAL_URL,
  });
  const release = readSeoReleaseContext();
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(buildLlmsTxt(origin, buildPublicSiteSeo(runtime), {
    appVersion: release.appVersion,
    builtAt: release.builtAt,
  }));
});

app.get('/llms-full.txt', (req, res) => {
  const runtime = getRuntimeConfig();
  const origin = resolveSiteOrigin(req, ALLOWED_ORIGINS, {
    canonicalEnv: runtime.seoCanonicalUrl || SITE_CANONICAL_URL,
  });
  const release = readSeoReleaseContext();
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(buildLlmsFullTxt(origin, buildPublicSiteSeo(runtime), {
    appVersion: release.appVersion,
    builtAt: release.builtAt,
    releaseNotes: release.releaseNotes,
    changelogReleases: release.changelogReleases,
  }));
});

app.get('/api/changelog', (_req, res) => {
  const releases = getChangelogReleases();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ releases });
});

function redirectPermanentWithQuery(req, res, targetPath) {
  const queryIndex = req.originalUrl.indexOf('?');
  const search = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  return res.redirect(301, `${targetPath}${search}`);
}

function sendSpaIndexHtml(req, res, next, opts = {}) {
  const runtime = getRuntimeConfig();
  const origin = resolveSiteOrigin(req, ALLOWED_ORIGINS, {
    canonicalEnv: runtime.seoCanonicalUrl || SITE_CANONICAL_URL,
  });
  const pathname = opts.pathname || req.path || '/';
  const noindex = Boolean(opts.noindex);
  const release = readSeoReleaseContext();
  const setupRequired = isSetupRequired();
  const html = readClientIndexHtml(clientDist, {
    runtime,
    baiduVerification: runtime.seoBaiduVerification,
    siteOrigin: origin,
    pathname,
    noindex,
    setupRequired,
    appVersion: release.appVersion,
    builtAt: release.builtAt,
    releaseNotes: release.releaseNotes,
    ...(pathname === '/changelog' ? { changelogReleases: getChangelogReleases() } : {}),
  });
  if (!html) return next();
  if (noindex) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  } else {
    const linkHeader = buildHttpLinkHeader(origin, buildPublicSiteSeo(runtime), pathname, false);
    if (linkHeader) {
      res.setHeader('Link', linkHeader);
    }
  }
  if (opts.status) {
    res.status(opts.status);
  }
  res.setHeader('Cache-Control', 'no-cache, must-revalidate, no-transform');
  res.type('html').send(html);
}

function isRoomOrTvPage(pathname) {
  return /^\/(?:room|tv)\/[^/]+\/?$/.test(pathname);
}

/** 启动时把后台已保存的 SEO 规范域与验证码写进 dist，兼容 Nginx 静态直出 */
try {
  const bootRuntime = getRuntimeConfig();
  const bootOrigin = bootRuntime.seoCanonicalUrl || SITE_CANONICAL_URL || '';
  const bootRelease = readSeoReleaseContext();
  const patched = patchClientIndexHtml(clientDist, {
    runtime: bootRuntime,
    baiduVerification: bootRuntime.seoBaiduVerification,
    siteOrigin: bootOrigin,
    setupRequired: isSetupRequired(),
    appVersion: bootRelease.appVersion,
    builtAt: bootRelease.builtAt,
    releaseNotes: bootRelease.releaseNotes,
  });
  syncClientSeoStaticFiles(clientDist, {
    runtime: bootRuntime,
    siteOrigin: bootOrigin,
    appVersion: bootRelease.appVersion,
    builtAt: bootRelease.builtAt,
    lastmod: bootRelease.lastmod,
    releaseNotes: bootRelease.releaseNotes,
    changelogReleases: bootRelease.changelogReleases,
  });
  if (patched.ok && !patched.unchanged && bootRuntime.seoBaiduVerification) {
    console.log('[seo] baidu-site-verification written into client/dist/index.html');
  }
} catch (err) {
  console.warn('[seo] patch index.html skipped:', err?.message || err);
}

/** 规范化 301 重定向：消除 /index.html 与尾部斜杠重复收录 */
app.get('/index.html', (req, res) => redirectPermanentWithQuery(req, res, '/'));
app.get(/^\/(together|compare|guide|download|changelog)\/+$/, (req, res) => redirectPermanentWithQuery(req, res, `/${req.params[0]}`));

app.get(['/', '/together', '/compare', '/guide', '/download', '/changelog'], (req, res, next) => {
  sendSpaIndexHtml(req, res, next, { pathname: req.path });
});

/** IndexNow 密钥文件校验（仅当后台配置了有效 seoIndexNowKey 时精确命中 /<key>.txt） */
app.get(/^\/([A-Za-z0-9-]{8,128})\.txt$/, (req, res, next) => {
  const runtime = getRuntimeConfig();
  const key = sanitizeIndexNowKey(runtime.seoIndexNowKey);
  if (!key || req.path !== `/${key}.txt`) return next();
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.type('text/plain; charset=utf-8').send(key);
});

const MAX_PRECOMPRESSED_CACHE_ENTRIES = 1024;
const PRECOMPRESSED_MISS_TTL_MS = 30_000;
const PRECOMPRESSED_MUTABLE_TTL_MS = 60_000;

function acceptsContentEncoding(acceptEncodingHeader, encoding) {
  const tokens = String(acceptEncodingHeader || '').toLowerCase().split(',');
  for (const rawToken of tokens) {
    const parts = rawToken.trim().split(';');
    if (parts[0]?.trim() !== encoding) continue;
    const qParam = parts.slice(1).find((part) => part.trim().startsWith('q='));
    if (!qParam) return true;
    const qValue = Number(qParam.trim().slice(2));
    return Number.isFinite(qValue) && qValue > 0;
  }
  return false;
}

function servePrecompressedStatic(baseDir, urlPattern, resolveCacheControl) {
  const statCache = new Map();
  const resolvedBaseDir = path.resolve(baseDir);
  async function resolvePrecompressedMeta(originalPath, immutable) {
    const cached = statCache.get(originalPath);
    const now = Date.now();
    if (cached && (!cached.expiresAt || cached.expiresAt > now)) {
      return cached;
    }
    const [origStat, brStat, gzStat] = await Promise.all([
      fs.promises.stat(originalPath).catch(() => null),
      fs.promises.stat(`${originalPath}.br`).catch(() => null),
      fs.promises.stat(`${originalPath}.gz`).catch(() => null),
    ]);
    const hasCompressed = Boolean(brStat?.isFile() || gzStat?.isFile());
    const meta = origStat?.isFile()
      ? {
          br: brStat?.isFile() ? { path: `${originalPath}.br`, size: brStat.size, etag: `W/"${brStat.size}-${Math.trunc(brStat.mtimeMs)}-br"` } : null,
          gz: gzStat?.isFile() ? { path: `${originalPath}.gz`, size: gzStat.size, etag: `W/"${gzStat.size}-${Math.trunc(gzStat.mtimeMs)}-gz"` } : null,
          expiresAt: !hasCompressed
            ? now + PRECOMPRESSED_MISS_TTL_MS
            : immutable
              ? 0
              : now + PRECOMPRESSED_MUTABLE_TTL_MS,
        }
      : { br: null, gz: null, expiresAt: now + PRECOMPRESSED_MISS_TTL_MS };
    if (statCache.size >= MAX_PRECOMPRESSED_CACHE_ENTRIES) {
      const oldest = statCache.keys().next().value;
      if (oldest !== undefined) statCache.delete(oldest);
    }
    statCache.set(originalPath, meta);
    return meta;
  }
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    let relative = '';
    try {
      relative = decodeURIComponent(req.path).replace(/^\/+/, '');
    } catch {
      next();
      return;
    }
    if (!relative || relative.includes('\0') || relative.includes('\\') || relative.includes('..') || !urlPattern.test(relative)) {
      next();
      return;
    }
    const originalPath = path.resolve(resolvedBaseDir, relative);
    const relativeToBase = path.relative(resolvedBaseDir, originalPath);
    if (!relativeToBase || relativeToBase.startsWith('..') || path.isAbsolute(relativeToBase)) {
      next();
      return;
    }
    const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
    const wantsBr = acceptsContentEncoding(acceptEncoding, 'br');
    const wantsGzip = acceptsContentEncoding(acceptEncoding, 'gzip');
    if (!wantsBr && !wantsGzip) {
      next();
      return;
    }
    const cacheControl = resolveCacheControl(relative);
    const immutable = typeof cacheControl === 'string' && /\bimmutable\b/i.test(cacheControl);
    const meta = await resolvePrecompressedMeta(originalPath, immutable);
    const selected = wantsBr && meta.br
      ? [meta.br, 'br']
      : wantsGzip && meta.gz
        ? [meta.gz, 'gzip']
        : null;
    if (!selected) {
      next();
      return;
    }
    const [fileMeta, encoding] = selected;
    const contentType = relative.endsWith('.css')
      ? 'text/css; charset=utf-8'
      : relative.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : relative.endsWith('.svg')
          ? 'image/svg+xml'
          : relative.endsWith('.html')
            ? 'text/html; charset=utf-8'
            : 'application/javascript; charset=utf-8';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Encoding', encoding);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', fileMeta.etag);
    res.setHeader('Content-Length', String(fileMeta.size));
    if (cacheControl) res.setHeader('Cache-Control', cacheControl);
    if (baseDir.endsWith('sonic-workshop')) {
      res.setHeader('Access-Control-Allow-Origin', 'null');
    }
    if (req.headers['if-none-match'] === fileMeta.etag) {
      res.status(304).end();
      return;
    }
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    const stream = fs.createReadStream(fileMeta.path);
    res.once('close', () => {
      if (!res.writableEnded) stream.destroy();
    });
    stream.on('error', (err) => {
      statCache.delete(originalPath);
      if (!res.headersSent) next(err);
      else res.destroy(err);
    });
    stream.pipe(res);
  };
}

// Node 直出时复用构建期预压缩文件（.br / .gz），避免未经过 Nginx 的部署退化为原始大包传输
app.use('/assets', servePrecompressedStatic(
  path.join(clientDist, 'assets'),
  /-[a-z0-9_-]{6,}\.(?:js|css|json|svg|map)$/i,
  () => 'public, max-age=31536000, immutable',
));
app.use('/vendor/folia/assets', servePrecompressedStatic(
  path.join(clientStatic, 'vendor', 'folia', 'assets'),
  /\.(?:js|css|json|svg|map)$/i,
  () => 'public, max-age=31536000, immutable',
));
app.use('/vendor/sonic-workshop', servePrecompressedStatic(
  path.join(clientStatic, 'vendor', 'sonic-workshop'),
  /\.(?:js|css|html|json|svg)$/i,
  () => 'public, max-age=2592000',
));

// 外置大资源托管（批 4）：static/ 顶层即 desk-pet/、qface/、vendor/，URL 与原 dist 内路径一致。
// 必须挂在 client/dist 之前，避免旧部署残留的 dist 同名目录抢先命中。
app.use(express.static(clientStatic, {
  index: false,
  setHeaders(res, filePath) {
    const rel = path.relative(clientStatic, filePath).replace(/\\/g, '/');
    if (rel.startsWith('vendor/sonic-workshop/')) {
      // sandboxed iframe 使用 opaque origin 加载 ES module，精确允许 Origin: null。
      res.setHeader('Access-Control-Allow-Origin', 'null');
    }
    if (['vendor/folia/stage.json', 'vendor/folia/index.html', 'vendor/folia/source.zip', 'vendor/folia/LICENSE.txt'].includes(rel)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return;
    }
    if (rel.startsWith('qface/') || rel.startsWith('vendor/') || rel.startsWith('desk-pet/')) {
      // 表情与桌宠资源几乎不变，浏览器长缓存 1 年
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
}));

app.use(express.static(clientDist, {
  index: false,
  setHeaders(res, filePath) {
    const rel = path.relative(clientDist, filePath).replace(/\\/g, '/');
    if (rel === 'index.html') {
      // 入口页不长期缓存，确保发版后能拉到新资源
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return;
    }
    if (rel.startsWith('assets/')) {
      // 构建文件名带 hash，版本更新会生成新 URL，可安全长期缓存。
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return;
    }
    if (rel.startsWith('vendor/sonic-workshop/')) {
      // sandboxed iframe 使用 opaque origin 加载 ES module，精确允许 Origin: null。
      res.setHeader('Access-Control-Allow-Origin', 'null');
    }
    if (['vendor/folia/stage.json', 'vendor/folia/index.html', 'vendor/folia/source.zip', 'vendor/folia/LICENSE.txt'].includes(rel)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return;
    }
    if (rel.startsWith('qface/') || rel.startsWith('vendor/') || rel.startsWith('desk-pet/')) {
      // QQ 表情几乎不变，浏览器长缓存 1 年
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
}));
app.get('/{*splat}', (req, res, next) => {
  if (
    req.path.startsWith('/api')
    || req.path.startsWith('/socket.io')
    || req.path.startsWith('/downloads/')
    || req.path.startsWith('/wx-proxy')
    || req.path.startsWith('/cgi-bin')
  ) {
    return next();
  }
  if (isIndexableSeoPath(req.path)) {
    return sendSpaIndexHtml(req, res, next, { pathname: req.path });
  }
  if (isRoomOrTvPage(req.path)) {
    return sendSpaIndexHtml(req, res, next, { noindex: true });
  }
  if (req.path === getAdminEntryPath()) {
    return sendSpaIndexHtml(req, res, next, { noindex: true });
  }
  sendSpaIndexHtml(req, res, next, { noindex: true, status: 404 });
});

const socketToRoom = new Map();
const socketToUserId = new Map();
const socketToAccountSessionKey = new Map();
const accountSessionSockets = new Map();
const restoringUnfinishedSongOwners = new Set();

function accountSessionSocketKey(token) {
  const value = accountTokenSessionId(token);
  return value ? createHash('sha256').update(value).digest('hex') : '';
}

function bindSocketAccountSession(socket) {
  const token = resolveAccountSessionToken({ headers: socket.handshake?.headers || {} });
  const key = accountSessionSocketKey(token);
  if (!key) return;
  socketToAccountSessionKey.set(socket.id, key);
  const sockets = accountSessionSockets.get(key) || new Set();
  sockets.add(socket.id);
  accountSessionSockets.set(key, sockets);
}

function unbindSocketAccountSession(socketId) {
  socketSessionVerifier.invalidateSocketId(socketId);
  const key = socketToAccountSessionKey.get(socketId);
  socketToAccountSessionKey.delete(socketId);
  if (!key) return;
  const sockets = accountSessionSockets.get(key);
  if (!sockets) return;
  sockets.delete(socketId);
  if (sockets.size === 0) accountSessionSockets.delete(key);
}

function disconnectSocketsForAccountSession(token, reason = 'session_invalidated') {
  const key = accountSessionSocketKey(token);
  if (!key) return;
  socketSessionVerifier.invalidateSessionKey(key);
  const socketIds = [...(accountSessionSockets.get(key) || [])];
  for (const socketId of socketIds) {
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) continue;
    socket.emit('account_session_invalidated', { reason, stopReconnect: false });
    socket.disconnect(true);
  }
}

let riskChallengeBus;

function suspendAccountSocketsForHumanChallenge(accountId) {
  socketSessionVerifier.invalidateAccount(accountId);
  const sockets = io.in(`account:${accountId}`);
  sockets.emit('account_human_check_required');
  sockets.disconnectSockets(true);
}

async function verifySocketAccountSession(socket, { skipRiskCheck = false } = {}) {
  try {
    if (socket.data.anonymous) {
      const account = await resolveAnonymousAccount({ headers: socket.handshake?.headers || {} });
      if (!account || account.id !== socket.data.accountId) return { valid: false };
      if (!skipRiskCheck) await riskControl.assertAllowed(account.id, { human: true });
      return { valid: true, account };
    }
    const key = socketToAccountSessionKey.get(socket.id);
    if (!key) return { valid: false };
    const token = resolveAccountSessionToken({ headers: socket.handshake?.headers || {} });
    if (!token || accountSessionSocketKey(token) !== key) return { valid: false };
    const account = await resolveAccountSession(token);
    if (!account || account.id !== socket.data.accountId) {
      if (Number.isFinite(socket.data.accountExpiresAt) && socket.data.accountExpiresAt <= Date.now()) {
        return { valid: false, expired: true };
      }
      return { valid: false };
    }
    if (!skipRiskCheck) await riskControl.assertAllowed(account.id, { human: true });
    return { valid: true, account };
  } catch (error) {
    if (error.code === 'ACCOUNT_HUMAN_CHECK_REQUIRED') return { valid: false, humanRequired: true };
    if (['REDIS_UNAVAILABLE', 'RISK_STORAGE_UNAVAILABLE', 'ACCOUNT_SESSION_UNAVAILABLE', 'ACCOUNT_KEY_UNAVAILABLE'].includes(error.code)
      || !(error instanceof AccountAuthError || error instanceof AccountTokenError || error instanceof DeviceProofError)) {
      return { valid: false, unavailable: true };
    }
    return { valid: false };
  }
}

// 包级核验走短 TTL 缓存（只缓存 valid 结果）；30 秒周期的 sweep 仍调用
// verifySocketAccountSession 本体做权威复核，不经过缓存。
const socketSessionVerifier = createSocketSessionVerifier({
  verify: (socket, options) => verifySocketAccountSession(socket, options),
  getSessionKey: (socket) => (socket.data.anonymous
    ? `anon:${socket.data.accountId || ''}`
    : socketToAccountSessionKey.get(socket.id) || ''),
  onHit: () => incrementMetric('socket_session_cache_total', { outcome: 'hit' }),
  onMiss: () => incrementMetric('socket_session_cache_total', { outcome: 'miss' }),
});

const SOCKET_SESSION_SWEEP_MS = 30_000;
const SOCKET_SESSION_VERIFY_TIMEOUT_MS = 5_000;
const SOCKET_SESSION_VERIFY_CONCURRENCY = 20;
const monitoredSocketSessions = new Map();
let socketSessionSweepTimer = null;
let socketSessionSweepRunning = false;

function socketSessionMonitorKey(socket) {
  if (socket.data.anonymous) return `anon:${socket.data.accountId || socket.id}`;
  return `sess:${socketToAccountSessionKey.get(socket.id) || socket.id}:${Number(socket.data.accountExpiresAt) || 0}`;
}

async function sweepMonitoredSocketSessions() {
  if (socketSessionSweepRunning || monitoredSocketSessions.size === 0) return;
  socketSessionSweepRunning = true;
  try {
    const groups = new Map();
    for (const entry of monitoredSocketSessions.values()) {
      if (entry.stopped) continue;
      const key = socketSessionMonitorKey(entry.socket);
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(entry);
    }
    const entries = [...groups.values()];
    let cursor = 0;
    const worker = async () => {
      while (cursor < entries.length) {
        const group = entries[cursor++];
        const sample = group.find((item) => !item.stopped);
        if (!sample) continue;
        let deadline;
        try {
          const session = await Promise.race([
            verifySocketAccountSession(sample.socket),
            new Promise((resolve) => {
              deadline = setTimeout(() => resolve({ valid: false, unavailable: true }), SOCKET_SESSION_VERIFY_TIMEOUT_MS);
            }),
          ]);
          if (session.humanRequired) {
            for (const item of group) item.stop();
            suspendAccountSocketsForHumanChallenge(sample.socket.data.accountId);
          } else if (!session.valid) {
            const reason = session.expired
              ? 'session_expired'
              : session.unavailable
                ? 'session_unavailable'
                : 'session_invalidated';
            for (const item of group) item.invalidate(reason);
          }
        } catch {
          for (const item of group) item.invalidate('session_unavailable');
        } finally {
          clearTimeout(deadline);
        }
      }
    };
    const workerCount = Math.min(SOCKET_SESSION_VERIFY_CONCURRENCY, entries.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  } finally {
    socketSessionSweepRunning = false;
    if (monitoredSocketSessions.size === 0 && socketSessionSweepTimer) {
      clearInterval(socketSessionSweepTimer);
      socketSessionSweepTimer = null;
    }
  }
}

function monitorSocketAccountSession(socket) {
  let expiry;
  const entry = {
    socket,
    stopped: false,
    stop() {
      entry.stopped = true;
      clearTimeout(expiry);
      socketSessionVerifier.invalidateSocketId(socket.id);
      monitoredSocketSessions.delete(socket.id);
      if (monitoredSocketSessions.size === 0 && socketSessionSweepTimer) {
        clearInterval(socketSessionSweepTimer);
        socketSessionSweepTimer = null;
      }
    },
    invalidate(reason) {
      if (entry.stopped) return;
      socketSessionVerifier.invalidateSocket(socket);
      entry.stop();
      incrementMetric('account_socket_rejected_total', { reason });
      socket.emit('account_session_invalidated', { reason, stopReconnect: false });
      socket.disconnect(true);
    },
  };
  socket.once('disconnect', entry.stop);
  const expiresAt = socket.data.accountExpiresAt;
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    entry.invalidate('session_expired');
    return;
  }
  expiry = setTimeout(() => entry.invalidate('session_expired'), expiresAt - Date.now());
  expiry.unref?.();
  monitoredSocketSessions.set(socket.id, entry);
  if (!socketSessionSweepTimer) {
    socketSessionSweepTimer = setInterval(() => {
      void sweepMonitoredSocketSessions();
    }, SOCKET_SESSION_SWEEP_MS);
    socketSessionSweepTimer.unref?.();
  }
}

({ handleLinuxdoAdminCallback, handleGithubAdminCallback } = mountAdminApi(app, {
  io,
  socketToRoom,
  socketToUserId,
  getClientIp: (req) => getClientIpFromHeaders(req.headers, req.socket?.remoteAddress || ''),
  allowedOrigins: ALLOWED_ORIGINS,
  broadcastRoomUpdate,
  clearRoomOwnerBindings,
  issueOAuthState: issueAccountOAuthState,
  deleteAccount: async (id, input, ip) => {
    validateAccountDeletion(input, { admin: true });
    if (!limitAccountDeletion(`admin:${getIpRateBucket(ip)}`)) throw new AccountAuthError('ACCOUNT_DELETION_RATE_LIMITED', '注销操作过于频繁，请稍后重试', 429);
    return accountDeletion.remove(id);
  },
  getSeoReleaseContext: readSeoReleaseContext,
  isSetupRequired,
}));

function isPrivateHostname(hostname) {
  return isBlockedMediaHostname(hostname);
}

function getSocketUserId(socket) {
  return socketToUserId.get(socket.id) || null;
}

function getSocketRatePrincipal(socket) {
  const roomId = socketToRoom.get(socket.id);
  const socketUserId = getSocketUserId(socket);
  const roomUser = roomId && socketUserId
    ? getRoomInternal(roomId)?.users?.get(socketUserId)
    : null;
  const identity = roomUser?.readOnly
    ? null
    : resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
  return buildSocketRatePrincipal({
    userId: identity?.userId || '',
    ip: getClientIp(socket),
  });
}

async function consumeDistributedSocketRate(socket, scope, policy) {
  return distributedSocketRateLimiter.consume({
    scope,
    principal: getSocketRatePrincipal(socket),
    windowMs: policy.windowMs,
    max: policy.max,
  });
}

function getMusicAccountProviderName(room, ownerId) {
  const onlineNickname = String(room?.users?.get(ownerId)?.nickname || '').trim();
  const savedNickname = String(room?.userNicknames?.get(ownerId) || '').trim();
  return (onlineNickname || savedNickname || '房主').slice(0, 40);
}

function sanitizeMusicNoteSegment(raw, maxLen) {
  return String(raw || '')
    .replace(/提供人[：:]/gu, '')
    .replace(/[（）()/\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function buildMusicAccountNote(room, ownerId) {
  const roomId = String(room?.id || '').trim().toUpperCase();
  const roomName = sanitizeMusicNoteSegment(room?.name, 60) || roomId;
  const provider = sanitizeMusicNoteSegment(getMusicAccountProviderName(room, ownerId), 40) || '房主';
  return `房间：${roomName}（${roomId}） / 提供人：${provider}`;
}

function rejectReadOnly(socket, callback) {
  const roomId = socketToRoom.get(socket.id);
  if (!roomId) {
    callback?.({ success: false, error: '未加入房间' });
    return true;
  }

  const userId = getSocketUserId(socket);
  if (!userId) {
    callback?.({ success: false, error: '会话无效，请刷新后重试' });
    return true;
  }

  if (!canUserMutate(roomId, userId)) {
    callback?.({ success: false, error: '只读端无法执行此操作' });
    return true;
  }

  return false;
}

function rejectRateLimited(socket, limiter, kind, callback) {
  if (!limiter(`${kind}:${socket.id}`)) {
    callback?.({ success: false, error: '操作过于频繁，请稍后再试' });
    return true;
  }
  return false;
}

function getViewerRoomPayload(socket, roomId) {
  return serializeRoomForViewer(roomId, getSocketUserId(socket));
}

function emitSystemChat(roomId, message) {
  if (!roomId || !message) return;
  io.to(roomId).emit('chat_message', message);
}

const FAVORITE_PULSE_COOLDOWN_MS = 60_000;
const MAX_FAVORITE_PULSE_COOLDOWNS = 4096;
const favoritePulseCooldowns = new Map();
let lastFavoritePulseSweepAt = 0;

function consumeFavoritePulseCooldown(roomId, userId, songKey) {
  const now = Date.now();
  const key = `${roomId}:${userId}:${songKey}`;
  const expiresAt = favoritePulseCooldowns.get(key) || 0;
  if (expiresAt > now) return false;
  favoritePulseCooldowns.delete(key);
  favoritePulseCooldowns.set(key, now + FAVORITE_PULSE_COOLDOWN_MS);
  if (favoritePulseCooldowns.size > 1000) {
    if (now - lastFavoritePulseSweepAt >= 10_000) {
      lastFavoritePulseSweepAt = now;
      for (const [k, exp] of favoritePulseCooldowns.entries()) {
        if (exp <= now) favoritePulseCooldowns.delete(k);
      }
    }
    while (favoritePulseCooldowns.size > MAX_FAVORITE_PULSE_COOLDOWNS) {
      const oldest = favoritePulseCooldowns.keys().next().value;
      if (oldest === undefined) break;
      favoritePulseCooldowns.delete(oldest);
    }
  }
  return true;
}

function emitRoomSongPulse(roomId, pulse) {
  if (!roomId || !pulse) return;
  io.to(roomId).emit('room_song_pulse', {
    id: randomUUID(),
    timestamp: Date.now(),
    ...pulse,
  });
}

function roomAiSocketHelpers(roomId) {
  return {
    emitChat: (message) => {
      if (message) io.to(roomId).emit('chat_message', message);
    },
    emitSystem: (message) => emitSystemChat(roomId, message),
    broadcastRoom: () => broadcastRoomUpdate(roomId, { immediate: true }),
  };
}

/** 合并同房短时间内的多次 room_update，减轻人多时 O(N) 风暴 */
const ROOM_BROADCAST_DEBOUNCE_MS = 80;
const ROOM_BROADCAST_MAX_WAIT_MS = 220;
const pendingRoomBroadcasts = new Map();

function clearPendingRoomBroadcast(normalized) {
  const pending = pendingRoomBroadcasts.get(normalized);
  if (!pending) return;
  if (pending.timer) clearTimeout(pending.timer);
  if (pending.maxTimer) clearTimeout(pending.maxTimer);
  pendingRoomBroadcasts.delete(normalized);
}

function flushRoomBroadcast(normalized) {
  const pending = pendingRoomBroadcasts.get(normalized);
  const excludeSocketIds = pending?.excludeSocketIds?.size
    ? [...pending.excludeSocketIds]
    : undefined;
  const presenceOnly = Boolean(pending?.presenceOnly);
  clearPendingRoomBroadcast(normalized);
  if (presenceOnly) {
    doBroadcastRoomPresence(normalized);
  } else {
    doBroadcastRoomUpdate(normalized, { excludeSocketIds });
  }
}

/**
 * @param {string} roomId
 * @param {{ immediate?: boolean }} [options]
 */
function broadcastRoomUpdate(roomId, options = {}) {
  const normalized = roomId?.toUpperCase();
  if (!normalized) return;

  if (options.immediate) {
    clearPendingRoomBroadcast(normalized);
    doBroadcastRoomUpdate(normalized, options);
    return;
  }

  let pending = pendingRoomBroadcasts.get(normalized);
  if (!pending) {
    pending = {
      timer: null,
      maxTimer: null,
      excludeSocketIds: new Set(),
      presenceOnly: Boolean(options.presenceOnly),
    };
    pendingRoomBroadcasts.set(normalized, pending);
    pending.maxTimer = setTimeout(() => flushRoomBroadcast(normalized), ROOM_BROADCAST_MAX_WAIT_MS);
  } else if (!options.presenceOnly) {
    // 同一合并窗口内只要出现一次完整更新，就升级为完整 room_update。
    pending.presenceOnly = false;
  }

  if (options.excludeSocketIds?.length) {
    for (const sid of options.excludeSocketIds) pending.excludeSocketIds.add(sid);
  }

  if (pending.timer) clearTimeout(pending.timer);
  pending.timer = setTimeout(() => flushRoomBroadcast(normalized), ROOM_BROADCAST_DEBOUNCE_MS);
}

function broadcastRoomPresence(roomId) {
  broadcastRoomUpdate(roomId, { presenceOnly: true });
}

function doBroadcastRoomPresence(roomId) {
  const normalized = roomId?.toUpperCase();
  if (!normalized) return;
  const sockets = io.sockets.adapter.rooms.get(normalized);
  if (!sockets?.size) return;

  const prepared = prepareRoomPresence(normalized);
  if (!prepared) return;

  const personalized = [];
  const legacy = [];
  for (const sid of sockets) {
    const viewerId = socketToUserId.get(sid);
    const clientSocket = io.sockets.sockets.get(sid);
    if (clientSocket?.handshake?.auth?.presenceUpdates !== true) {
      legacy.push({ sid, viewerId });
      continue;
    }
    const payload = roomPresenceForViewer(prepared, viewerId);
    if (!payload) continue;
    if (payload.userNicknames != null || payload.userLastOnlineAt != null) personalized.push({ sid, payload });
  }

  if (personalized.length + legacy.length < sockets.size) {
    let target = io.to(normalized);
    for (const entry of personalized) target = target.except(entry.sid);
    for (const entry of legacy) target = target.except(entry.sid);
    target.emit('presence_update', roomPresenceForViewer(prepared));
  }
  for (const entry of personalized) {
    io.to(entry.sid).emit('presence_update', entry.payload);
  }

  // 滚动发布或 CDN 缓存期间，旧客户端不认识 presence_update，继续给它完整快照。
  if (legacy.length > 0) {
    const full = prepareRoomBroadcast(normalized);
    for (const entry of legacy) {
      const payload = roomUpdateForViewer(full, entry.viewerId);
      if (payload) io.to(entry.sid).emit('room_update', payload);
    }
  }
}

function doBroadcastRoomUpdate(roomId, options = {}) {
  const normalized = roomId?.toUpperCase();
  if (!normalized) return;
  const sockets = io.sockets.adapter.rooms.get(normalized);
  if (!sockets?.size) return;

  const prepared = prepareRoomBroadcast(normalized);
  if (!prepared) return;

  const excludeSids = options.excludeSocketIds?.length
    ? new Set(options.excludeSocketIds)
    : null;

  const muteAll = Boolean(prepared.room.muteAll);
  const basePayload = {
    ...prepared.shared,
    chatMuted: muteAll,
  };

  const personalized = [];
  for (const sid of sockets) {
    if (excludeSids?.has(sid)) continue;
    const viewerId = socketToUserId.get(sid);
    const payload = roomUpdateForViewer(prepared, viewerId);
    if (!payload) continue;

    const needsPersonal = payload.chatMuted !== muteAll
      || payload.mutedUserIds != null
      || payload.userNicknames != null
      || payload.bannedSongs != null
      || payload.forbiddenWords != null
      || payload.protectedFromDestroy !== undefined
      || payload.permanentApplication !== undefined;

    if (needsPersonal) {
      personalized.push({ sid, payload });
    }
  }

  // 绝大多数成员载荷一致：整房一次 emit，仅房主/管理员/被禁言者补一次私信
  if (personalized.length === 0) {
    let target = io.to(normalized);
    if (excludeSids) {
      for (const sid of excludeSids) target = target.except(sid);
    }
    target.emit('room_update', basePayload);
    return;
  }

  if (personalized.length >= sockets.size - (excludeSids?.size || 0)) {
    for (const entry of personalized) {
      io.to(entry.sid).emit('room_update', entry.payload);
    }
    return;
  }

  const personalSids = new Set(personalized.map((entry) => entry.sid));
  let target = io.to(normalized);
  for (const sid of personalSids) {
    target = target.except(sid);
  }
  if (excludeSids) {
    for (const sid of excludeSids) target = target.except(sid);
  }
  target.emit('room_update', basePayload);

  for (const entry of personalized) {
    io.to(entry.sid).emit('room_update', entry.payload);
  }
}

function broadcastPlaybackState(roomId) {
  const internal = getRoomInternal(roomId);
  if (!internal) return;
  const state = buildPlaybackState(internal);
  if (state) io.to(roomId).emit('playback_state', state);
}

setOnRoomPrefetchReady((roomId) => {
  broadcastRoomUpdate(roomId);
});

setOnRoomStructureChanged((roomId) => {
  broadcastRoomUpdate(roomId, { immediate: true });
  broadcastPlaybackState(roomId);
});

function emitRoomAndPlayback(roomId, room) {
  // 切歌/队列结构变化：立即下发完整 room + playback
  broadcastRoomUpdate(roomId, { immediate: true });
  broadcastPlaybackState(roomId);

  if (room?.randomLoading && !room.current) {
    ensurePlayback(roomId).then((nextRoom) => {
      if (!nextRoom) return;
      if (nextRoom.current) {
        emitRoomAndPlayback(roomId, nextRoom);
        return;
      }
      broadcastRoomUpdate(roomId, { immediate: true });
      broadcastPlaybackState(roomId);
    }).catch((err) => {
      console.error('Ensure playback after loading state failed:', err.message);
    });
  }
}

/** 房间音源账号变更后，空房间需要立即重新尝试私人漫游。 */
function refreshRoomPlaybackAfterMusicAccountChange(roomId) {
  const internal = getRoomInternal(roomId);
  if (!internal || internal.current || internal.queue.length > 0) return;
  if (internal.neteaseFmMode === 'OFF') return;

  void ensurePlayback(roomId).then((nextRoom) => {
    if (nextRoom) emitRoomAndPlayback(roomId, nextRoom);
  }).catch((err) => {
    console.error('Ensure playback after music account change failed:', err?.message || err);
  });
}

/** 仅播放时钟变化（暂停/播放/seek）：只推 playback_state，避免全量 users+queue 风暴 */
function emitPlaybackOnly(roomId) {
  broadcastPlaybackState(roomId);
}

/**
 * 合并同房短时间内的多次 queue_snapshot（点赞/踩/拖动排序等高频操作），
 * 避免每次点击都对全房扇出完整队列。取最后一次快照即可（队列是幂等全量）。
 */
const QUEUE_SNAPSHOT_DEBOUNCE_MS = 60;
const pendingQueueSnapshots = new Map();

function emitQueueSnapshot(roomId) {
  const normalized = roomId?.toUpperCase();
  if (!normalized) return;
  if (pendingQueueSnapshots.has(normalized)) return;

  const timer = setTimeout(() => {
    pendingQueueSnapshots.delete(normalized);
    const internal = getRoomInternal(normalized);
    if (!internal) return;
    const sockets = io.sockets.adapter.rooms.get(normalized);
    if (!sockets?.size) return;
    const snapshot = buildQueueSnapshot(internal);
    if (snapshot) io.to(normalized).emit('queue_snapshot', snapshot);
  }, QUEUE_SNAPSHOT_DEBOUNCE_MS);

  pendingQueueSnapshots.set(normalized, timer);
}

async function advanceEndedRoomNow(roomId, expectedQueueId = '') {
  const internal = getRoomInternal(roomId);
  if (!internal?.current || !internal.isPlaying) return null;
  if (expectedQueueId && internal.current.queueId !== expectedQueueId) return null;

  const beforeQueueId = internal.current.queueId;
  const beforePosition = getPlaybackTime(internal);
  // 禁止客户端 force：否则任意成员可凭 queueId 跳过「是否播完」检查强制切歌
  const advanced = await advancePlaybackIfEnded(roomId, {
    force: false,
    expectedQueueId,
  });
  if (!advanced) return null;

  // 单曲循环重播时 queueId 不变，但仍需下发 playback_state（回到曲首）
  const sameTrackRestart = advanced.current?.queueId === beforeQueueId;
  if (sameTrackRestart) {
    const afterPosition = getPlaybackTime(getRoomInternal(roomId) || internal);
    if (afterPosition > 2) return null;
  }

  emitRoomAndPlayback(roomId, advanced);
  console.log(sameTrackRestart ? 'playback loop-one restarted' : 'playback auto advanced', {
    roomId,
    from: beforeQueueId,
    at: beforePosition.toFixed(2),
    to: advanced.current?.queueId || 'loading',
  });
  return advanced;
}

io.use(async (socket, next) => {
  try {
    if (!riskChallengeBus?.isReady()) {
      throw Object.assign(new Error('风控通知服务暂不可用'), { code: 'RISK_STORAGE_UNAVAILABLE' });
    }
    const accessToken = resolveAccountSessionToken({ headers: socket.handshake.headers });
    const session = await inspectAccountSession(accessToken);
    const account = session?.account;
    if (!account) {
      const anonymous = await resolveAnonymousAccount({ headers: socket.handshake.headers });
      if (anonymous) {
        await riskControl.assertAllowed(anonymous.id, { human: true });
        const identity = resolveIdentityFromCookies(socket.handshake.headers.cookie || '');
        socket.data.anonymous = true;
        socket.data.accountId = anonymous.id;
        socket.data.accountExpiresAt = Math.min(identity.expiresAt * 1000, Date.now() + 24 * 60 * 60 * 1000);
        return next();
      }
      const error = new Error('请先登录账户');
      const expired = accessToken && await inspectExpiredAccountSession(accessToken);
      error.data = { code: expired ? 'ACCOUNT_SESSION_EXPIRED' : 'ACCOUNT_AUTH_REQUIRED' };
      return next(error);
    }
    const verifiedDevice = await verifyAccountDeviceRequest(accessToken, { method: 'SOCKET', originalUrl: '/socket.io', headers: { 'x-openmusic-device': socket.handshake.auth?.deviceProof } }, { session, ip: getClientIp(socket) });
    await riskControl.assertAllowed(account.id, { human: true });
    const identity = resolveIdentityFromCookies(socket.handshake.headers.cookie || '');
    const roomUserId = account.roomUserId || await ensureRoomUserId(account.id);
    if (!identity || identity.userId !== roomUserId) throw new AccountAuthError('ACCOUNT_IDENTITY_MISMATCH', '请刷新账户会话', 401);
    socket.join(`account-session:${session.sessionId}`);
    socket.data.accountId = account.id;
    socket.data.accountExpiresAt = session.expiresAt;
    socket.data.deviceMigrationRequired = Boolean(session.deviceMigrationRequired);
    socket.data.sessionShared = Boolean(verifiedDevice?.sessionShared);
    next();
  } catch (cause) {
    incrementMetric('account_socket_rejected_total', { reason: cause.code || 'storage' });
    const error = new Error('账户会话不可用，请重新登录或联系管理员');
    error.data = { code: cause.code || 'ACCOUNT_SESSION_UNAVAILABLE' };
    next(error);
  }
});

io.on('connection', (socket) => {
  socket.join(`account:${socket.data.accountId}`);
  hardenSocketHandlers(socket);
  bindSocketAccountSession(socket);

  socket.use(async (packet, proceed) => {
    const next = () => runWithMetingRequestContext({ accountId: socket.data.accountId }, proceed);
    const session = await socketSessionVerifier.verifySocket(socket, { skipRiskCheck: true });
    if (!session.valid) {
      const callback = typeof packet?.[packet.length - 1] === 'function'
        ? packet[packet.length - 1]
        : null;
      callback?.({
        success: false,
        error: session.humanRequired ? '请先完成人机验证' : session.unavailable ? '账户会话暂不可验证，请稍后重试' : '账户会话已失效，请刷新页面后重试',
        code: session.humanRequired ? 'ACCOUNT_HUMAN_CHECK_REQUIRED' : session.unavailable ? 'ACCOUNT_SESSION_UNAVAILABLE' : session.expired ? 'ACCOUNT_SESSION_EXPIRED' : 'ACCOUNT_SESSION_INVALID',
      });
      if (session.humanRequired) suspendAccountSocketsForHumanChallenge(socket.data.accountId);
      else if (session.expired) {
        socket.emit('account_session_invalidated', { reason: 'session_expired', stopReconnect: false });
        socket.disconnect(true);
      } else if (!session.unavailable) socket.disconnect(true);
      return;
    }
    const event = String(packet?.[0] || '');
    try {
      const ip = getClientIpFromHeaders(socket.handshake.headers, socket.handshake.address);
      const music = ['add_song', 'add_songs', 'skip_song', 'music_account_qr_create', 'music_account_qr_check', 'music_account_bind', 'set_room_fm_mode', 'set_room_playlist_roaming'].includes(event);
      const operation = event.startsWith('music_account_qr') ? 'qr' : 'queue';
      const result = await riskControl.consume(session.account, {
        ip, kind: 'socket', operation: music ? operation : '', eventName: event, music,
        userAgent: socket.handshake.headers['user-agent'] || '',
        inRoom: Boolean(socketToRoom.get(socket.id)),
        legacyUnbound: Boolean(socket.data.deviceMigrationRequired),
        sessionShared: Boolean(socket.data.sessionShared),
      });
      incrementMetric('account_request_total', { kind: 'socket', outcome: result.allowed ? 'allowed' : result.code });
      if (!result.allowed) {
        const callback = typeof packet?.[packet.length - 1] === 'function' ? packet[packet.length - 1] : null;
        callback?.({ success: false, error: '账户访问受限或请求额度已用尽', code: result.code });
        if (result.code === 'ACCOUNT_HUMAN_CHECK_REQUIRED') suspendAccountSocketsForHumanChallenge(socket.data.accountId);
        else if (result.status === 403) socket.disconnect(true);
        return;
      }
    } catch {
      const callback = typeof packet?.[packet.length - 1] === 'function' ? packet[packet.length - 1] : null;
      callback?.({ success: false, error: '风控存储暂不可用', code: 'RISK_STORAGE_UNAVAILABLE' });
      return;
    }
    const policy = getSocketEventRatePolicy(event);
    if (!policy) {
      next();
      return;
    }
    try {
      const result = await consumeDistributedSocketRate(socket, `event:${event}`, policy);
      if (result.allowed) {
        next();
        return;
      }
      if (result.unavailable) incrementMetric('socket_rate_limit_unavailable_rejected_total', { event });
      else incrementMetric('socket_rate_limit_rejected_total', { event });
      const callback = typeof packet[packet.length - 1] === 'function'
        ? packet[packet.length - 1]
        : null;
      callback?.({
        success: false,
        error: result.unavailable ? '服务繁忙，请稍后重试' : '操作过于频繁，请稍后再试',
        code: result.unavailable ? 'RATE_LIMIT_UNAVAILABLE' : 'RATE_LIMITED',
      });
    } catch (error) {
      socketRateLog.error('middleware_failed', { event, error });
      if (IS_PRODUCTION) {
        const callback = typeof packet[packet.length - 1] === 'function'
          ? packet[packet.length - 1]
          : null;
        incrementMetric('socket_rate_limit_unavailable_rejected_total', { event });
        callback?.({ success: false, error: '服务繁忙，请稍后重试', code: 'RATE_LIMIT_UNAVAILABLE' });
        return;
      }
      next();
    }
  });

  // 建连即拦：避免被封用户反复 join_room 刷审计 / 占连接
  {
    const joinProbeIp = getClientIp(socket);
    const deviceId = resolveDeviceIdFromCookieHeader(socket.handshake?.headers?.cookie || '');
    const siteBan = isSiteBanned({ ip: joinProbeIp, deviceId });
    if (siteBan) {
      const code = SOFT_BLOCK_CODES.SITE_BAN;
      socket.emit('kicked', {
        message: softBlockMessage(code),
        code,
        stopReconnect: true,
      });
      unbindSocketAccountSession(socket.id);
      socket.disconnect(true);
      return;
    }
  }

  socket.on('join_room', async ({
    roomId,
    nickname,
    password,
    readOnly,
    rejoin,
    clientIp: reportedClientIp,
    clientLocation,
  } = {}, callback) => {
    const id = roomId?.toUpperCase();
    if (!roomExists(id)) {
      callback?.({ success: false, error: '房间不存在' });
      return;
    }

    const ip = getClientIp(socket);
    const ipBucket = getIpRateBucket(ip);
    if (!limitJoinAttempt(`join:${ipBucket}:${id}`)) {
      callback?.({ success: false, error: '尝试过于频繁，请稍后再试' });
      return;
    }

    const cookieIdentity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    const userId = Boolean(readOnly)
      ? createServerClientId()
      : (cookieIdentity?.userId || createServerClientId());

    if (!readOnly && !cookieIdentity) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试', needsSession: true });
      return;
    }

    const deviceId = resolveDeviceIdFromCookieHeader(socket.handshake?.headers?.cookie || '');

    // 站点封禁优先：踢出并断开，阻止客户端无限重连刷日志
    const joinProbeIp = getClientIp(socket);
    const siteBan = isSiteBanned({ ip: joinProbeIp, deviceId });
    if (siteBan) {
      const code = SOFT_BLOCK_CODES.SITE_BAN;
      const message = softBlockMessage(code);
      callback?.({ success: false, error: message, code });
      socket.emit('kicked', { message, code, stopReconnect: true });
      socket.disconnect(true);
      return;
    }

    // TV/只读进房使用临时 userId，不可走设备绑定恢复房主（否则会把 creatorId 偷给电视机）。
    const auth = await verifyRoomPassword(id, password, {
      clientId: userId,
      deviceId: readOnly ? null : deviceId,
      readOnly: Boolean(readOnly),
    });
    if (!auth.ok) {
      if (!limitJoinPasswordFail(`joinfail:${ipBucket}:${id}`)) {
        callback?.({ success: false, error: '尝试过于频繁，请稍后再试' });
        return;
      }
      callback?.({ success: false, error: auth.error, needsPassword: auth.needsPassword });
      return;
    }

    const joinRoomInternal = getRoomInternal(id);
    if (joinRoomInternal && isAccessBanned(joinRoomInternal, userId, deviceId)) {
      callback?.({ success: false, error: '你已被移出该房间，无法再次进入' });
      return;
    }

    const isAnonymousSocket = Boolean(socket.data.anonymous || !socket.data.accountId);
    if (deviceId && !Boolean(readOnly)) {
      void linkDeviceToUser(deviceId, userId, isAnonymousSocket ? { ttlSec: GUEST_ACTIVE_BINDING_TTL_SEC } : {});
    }

    const prevRoomId = socketToRoom.get(socket.id);
    const prevUserId = getSocketUserId(socket);
    if (prevRoomId && prevRoomId !== id && prevUserId) {
      clearSocketListening(socket.id);
      socket.leave(prevRoomId);
      const prevResult = removeUser(prevRoomId, prevUserId, socket.id);
      if (prevResult?.userRemoved && !prevResult.empty) {
        broadcastRoomPresence(prevRoomId);
      }
    } else if (prevRoomId && prevRoomId !== id) {
      socket.leave(prevRoomId);
    }

    // 同一连接再次加入同一房间，但解析出的用户身份不同（如身份令牌尚未持久化、
    // 快速重连或 StrictMode 重复挂载）：先移除旧的占位用户，避免一个浏览器出现多个用户。
    if (prevRoomId === id && prevUserId && prevUserId !== userId) {
      removeUser(id, prevUserId, socket.id);
    }

    const joinInternalBefore = getRoomInternal(id);
    const priorUser = joinInternalBefore?.users?.get(userId);
    const hadActiveSession = Boolean(
      priorUser && (
        (Array.isArray(priorUser.connectionIds) && priorUser.connectionIds.length > 0)
        || priorUser.connectionId
      ),
    );
    // addUser 会写入 knownUserIds，须在进房前判断「是否旧成员」
    const wasKnown = wasKnownRoomUser(joinInternalBefore, userId);
    const muteJoinAnnouncements = shouldMuteJoinAnnouncements(joinInternalBefore, userId, {
      hadActiveSession,
      rejoin: Boolean(rejoin),
      wasKnown,
    });

    // 展示网络信息使用前端公网查询结果；首次有效值按 userId + deviceId 固定，后续 payload 不可覆盖。
    const boundClientNetwork = await resolveBoundClientNetwork({ userId, deviceId }, {
      ip: reportedClientIp,
      location: clientLocation,
    }, isAnonymousSocket ? { ttlSec: GUEST_CLIENT_NETWORK_BINDING_TTL_SEC } : {});
    const clientIp = boundClientNetwork.ip || getClientIp(socket);
    const location = boundClientNetwork.location || fallbackLocationForIp(clientIp);
    let accountNickname = '';
    if (!readOnly && !socket.data.anonymous) {
      try {
        const saved = await updateAccountNickname(
          socket.data.accountId,
          priorUser?.nickname || joinInternalBefore?.userNicknames?.get(userId) || nickname || `听友${randomBytes(3).toString('hex')}`,
          { initializeOnly: true },
        );
        accountNickname = saved.nickname;
      } catch (error) {
        incrementMetric('account_nickname_error_total', { operation: 'join', reason: error.code || 'storage' });
        callback?.({ success: false, error: error instanceof AccountAuthError ? error.message : '昵称存储暂不可用，请稍后重试', code: error.code || 'NICKNAME_STORAGE_UNAVAILABLE' });
        return;
      }
    }
    if (!socket.connected) return;
    const myJoinSeq = (socket.data.joinSeq || 0) + 1;
    socket.data.joinSeq = myJoinSeq;
    const joinedRoom = addUser(id, userId, accountNickname || nickname, {
      readOnly: Boolean(readOnly),
      rejoin: Boolean(rejoin),
      connectionId: socket.id,
      location,
      // 只读会话不绑定设备，避免后续路径误用本机 deviceId 恢复/改写房主
      deviceId: readOnly ? undefined : (deviceId || undefined),
      clientIp: clientIp || undefined,
      accountId: String(socket.data?.accountId || '').trim() || undefined,
    });
    if (!joinedRoom) {
      callback?.({ success: false, error: '加入房间失败' });
      return;
    }
    if (joinedRoom.error) {
      callback?.({ success: false, error: joinedRoom.error });
      return;
    }
    if (!socket.connected) {
      removeUser(id, userId, socket.id);
      return;
    }

    socketToRoom.set(socket.id, id);
    socketToUserId.set(socket.id, userId);
    socket.join(id);

    try {
      await riskControl.recordRoomVisit(socket.data.accountId, {
        roomId: id,
        roomName: getRoomInternal(id)?.name || '',
        nickname: getRoomInternal(id)?.users.get(userId)?.nickname || '',
        ip,
        readOnly: Boolean(readOnly),
      });
      await riskControl.recordNickname(socket.data.accountId, getRoomInternal(id)?.users.get(userId)?.nickname || '');
    } catch {
      incrementMetric('risk_storage_error_total', { operation: 'room_visit' });
    }
    if (!socket.connected || socket.data.joinSeq !== myJoinSeq) {
      socketToRoom.delete(socket.id);
      socketToUserId.delete(socket.id);
      socket.leave(id);
      removeUser(id, userId, socket.id);
      return;
    }

    const welcomeMessage = muteJoinAnnouncements ? null : postMemberWelcomeMessage(id, userId);
    const joinNoticeMessage = muteJoinAnnouncements ? null : postJoinNoticeMessage(id, userId);

    // 无当前歌曲且队列为空时，加入后会异步拉取随机歌曲，先告知客户端"加载中"，
    // 避免播放条在随机歌曲到达前直接消失。
    const loadingRoom = markRandomLoading(id);
    const roomPayload = loadingRoom || joinedRoom;
    const chatHistory = getChatHistoryForUser(id, userId, { limit: INITIAL_CHAT_LIMIT });
    const joinInternal = getRoomInternal(id);
    const playbackState = joinInternal ? buildPlaybackState(joinInternal) : null;

    let unfinishedSongsPrompt = null;
    if (!readOnly && joinInternal && joinInternal.creatorId === userId && joinInternal.offerUnfinishedSongsPrompt) {
      try {
        const unfinishedRecord = await getUnfinishedSongsForOwner({
          ownerAccountId: socket.data.accountId || joinInternal.ownerAccountId || '',
          creatorId: userId,
        });
        if (unfinishedRecord?.songs?.length > 0) {
          unfinishedSongsPrompt = summarizeUnfinishedSongs(unfinishedRecord);
        } else {
          clearRoomUnfinishedSongsPrompt(id);
        }
      } catch {
        unfinishedSongsPrompt = null;
      }
      if (!socket.connected || socket.data.joinSeq !== myJoinSeq) {
        return;
      }
    }

    const joinUser = joinInternal?.users.get(userId);
    // 先 ACK 再广播：人数多时 O(N) 序列化/推送不应阻塞进房方超时
    callback?.({
      success: true,
      room: serializeRoomForViewer(id, userId) || roomPayload,
      messages: chatHistory.messages || [],
      chatHasMore: Boolean(chatHistory.hasMore),
      playbackState,
      roomAi: getPublicRoomAiConfig(getRuntimeConfig(), joinInternal),
      socketId: userId,
      connectionId: socket.id,
      accountNickname,
      nickname: joinUser?.nickname
        || roomPayload.users?.find((user) => user.id === userId)?.nickname
        || String(nickname || '').trim(),
      ...(unfinishedSongsPrompt ? { unfinishedSongsPrompt } : {}),
      // 不在 ACK 中下发 isOwner/isAdmin/canControl 等特权布尔值：
      // 角色仅由服务端鉴权 + 客户端用 room.creatorId/adminIds 与自身 socketId 比对展示 UI
    });

    setImmediate(() => {
      // 进房仅广播在线成员与角色，避免人数增长时重复推送 40KB+ 完整房间快照。
      broadcastRoomPresence(id);
      // presence_update 省略 location，需单独补发新成员的归属地给房内其他人，
      // 否则他们要等自己退出重进才能看到（进房 ACK 才带全量 location）
      if (location) {
        socket.to(id).emit('user_location', { userId, location });
      }
      if (welcomeMessage) {
        // 含进房者本人：全员都能收到迎宾，前端再放礼花
        io.to(id).emit('chat_message', welcomeMessage);
      }
      if (joinNoticeMessage) {
        socket.to(id).emit('chat_message', joinNoticeMessage);
      }
      // 若管理员已给出解决方案且用户尚未确认，进房时补推弹窗
      if (!readOnly && userId) {
        void listPendingSolutionsForUser(userId).then((solutions) => {
          for (const notice of solutions) {
            socket.emit('error_report_solution', notice);
          }
        }).catch(() => {});
        void listPendingPermanentNoticesForUser(userId).then((notices) => {
          for (const notice of notices) {
            socket.emit('room_permanent_decision', {
              id: notice.id,
              roomId: notice.roomId,
              roomName: notice.roomName,
              approved: Boolean(notice.approved),
              reason: notice.reason || '',
              at: notice.at,
            });
          }
        }).catch(() => {});
      }
    });

    ensurePlayback(id).then((room) => {
      if (room) emitRoomAndPlayback(id, room);
    }).catch((err) => {
      console.error('Ensure playback after join failed:', err.message);
    });
  });

  socket.on('rename_user', async ({ nickname }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'rename', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const userId = getSocketUserId(socket);
    if (!getRoomInternal(roomId)?.users.has(userId)) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    let account;
    try {
      if (!socket.data.anonymous) account = await updateAccountNickname(socket.data.accountId, nickname);
    } catch (error) {
      incrementMetric('account_nickname_error_total', { operation: 'rename', reason: error.code || 'storage' });
      callback?.({ success: false, error: error instanceof AccountAuthError ? error.message : '昵称保存失败，请稍后重试', code: error.code || 'NICKNAME_STORAGE_UNAVAILABLE' });
      return;
    }
    const result = renameUser(roomId, userId, account ? account.nickname : nickname);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    void riskControl.recordNickname(socket.data.accountId, getRoomInternal(roomId)?.users.get(userId)?.nickname || '')
      .catch(() => incrementMetric('risk_storage_error_total', { operation: 'nickname' }));
    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId), accountNickname: account?.nickname });
  });

  socket.on('set_user_avatar', ({ avatar_url }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'avatar', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const userId = getSocketUserId(socket);
    const result = setUserAvatar(roomId, userId, avatar_url);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId, { immediate: true });
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('ack_error_report_solution', async ({ id } = {}, callback) => {
    const userId = getSocketUserId(socket)
      || resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '')?.userId;
    if (!userId) {
      callback?.({ success: false, error: '会话无效' });
      return;
    }
    const result = await ackErrorReportSolution(id, userId);
    callback?.(result.success ? { success: true } : { success: false, error: result.error });
  });

  socket.on('rename_room', ({ name }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'rename_room', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = renameRoom(roomId, getSocketUserId(socket), name, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_lock', async ({ locked, password }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_lock', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await setRoomLock(roomId, getSocketUserId(socket), { locked, password }, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('apply_room_permanent', async ({ note } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'apply_room_permanent', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await requestRoomPermanent(
      roomId,
      getSocketUserId(socket),
      socket.id,
      note,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({
      success: true,
      room: getViewerRoomPayload(socket, roomId),
      application: result.application,
    });
  });

  socket.on('cancel_room_permanent', async (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'cancel_room_permanent', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await cancelRoomPermanentRequest(
      roomId,
      getSocketUserId(socket),
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('ack_room_permanent_decision', async ({ id } = {}, callback) => {
    const userId = getSocketUserId(socket);
    if (!userId) {
      callback?.({ success: false, error: '会话无效' });
      return;
    }
    const result = await ackPermanentDecisionNotice(id, userId);
    if (!result.success) {
      callback?.({ success: false, error: result.error });
      return;
    }
    callback?.({ success: true });
  });

  socket.on('set_room_playlist_roaming', async (payload = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_playlist_roaming', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) return callback?.({ success: false, error: '未加入房间' });
    const platform = String(payload?.platform || '').trim();
    if (payload?.playlistName != null && (typeof payload.playlistName !== 'string' || payload.playlistName.trim().length > 160)) {
      return callback?.({ success: false, error: '歌单名称无效' });
    }
    if (payload?.dedupeByName != null && typeof payload.dedupeByName !== 'boolean') {
      return callback?.({ success: false, error: '去重设置无效' });
    }
    if (!payload?.clear && typeof payload?.playlistEnabled !== 'boolean' && !['netease', 'qq', 'kugou', 'qishui'].includes(platform) && typeof payload?.dedupeByName !== 'boolean') {
      return callback?.({ success: false, error: '不支持的平台' });
    }
    const source = platform === 'qq' ? 'tencent' : platform;
    if (payload?.clear && payload?.playlistId != null) {
      const playlistId = String(payload.playlistId).trim();
      const playlistSource = String(payload?.playlistSource || '').trim();
      if (!playlistId || playlistId.length > 160 || !['netease', 'tencent', 'kugou', 'qishui'].includes(playlistSource)) {
        return callback?.({ success: false, error: '歌单标识无效' });
      }
    }
    if (!payload?.clear && platform && !isMusicSourceEnabled(source, getRuntimeConfig().musicSourcesEnabled)) {
      return callback?.({ success: false, error: '该音源已关闭' });
    }
    const result = await setRoomPlaylistRoaming(roomId, getSocketUserId(socket), payload, socket.id);
    if (result.error) return callback?.({ success: false, error: result.error });
    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_fm_mode', async ({ mode, source } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_fm_mode', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const fmSource = source === 'qq' ? 'tencent' : source;
    if (!isMusicSourceEnabled(fmSource, getRuntimeConfig().musicSourcesEnabled)) {
      callback?.({ success: false, error: '该音源已关闭' });
      return;
    }

    if (fmSource === 'qishui') {
      const room = getRoomInternal(roomId);
      const roomCookie = String(room?.musicAccountSecrets?.qishui || '').trim();
      if (!roomCookie) {
        const capability = await hasMetingVipAccount('qishui');
        if (!capability.ok || !capability.hasVip) {
          callback?.({ success: false, error: '当前没有可用的汽水账号，请先绑定房间汽水账号或等待服务器提供汽水会员账号' });
          return;
        }
      }
    }

    const result = setRoomFmMode(roomId, getSocketUserId(socket), mode, socket.id, fmSource);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_qishui_proxy', (_payload = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_qishui_proxy', callback)) return;
    callback?.({ success: false, error: '汽水同源代理开关已下线，请刷新页面' });
  });

  /** 房主：创建网易/QQ/酷狗/汽水 扫码会话（Cookie 最终写入 Meting 或本房私有保存） */
  socket.on('music_account_qr_create', async ({ platform, kugouPlatform, edition } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'music_account_qr_create', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    const room = getRoomInternal(roomId);
    if (!room || room.creatorId !== getSocketUserId(socket)) {
      callback?.({ success: false, error: '仅房主可绑定音源账号' });
      return;
    }
    const result = await createManagedMusicQrSession({
      ownerId: getSocketUserId(socket),
      roomId,
      platform,
      kugouPlatform: platform === 'kugou' ? limitText(kugouPlatform || edition, 16) : '',
      purpose: 'room',
    });
    if (!result.ok) {
      callback?.({ success: false, error: result.error, code: result.code });
      return;
    }
    callback?.({ success: true, data: result.data });
  });

  socket.on('music_account_qr_check', async (payload = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'music_account_qr_check', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    const room = getRoomInternal(roomId);
    if (!room || room.creatorId !== getSocketUserId(socket)) {
      callback?.({ success: false, error: '仅房主可绑定音源账号' });
      return;
    }
    const context = {
      sessionId: limitText(payload?.sessionId, 128),
      ownerId: getSocketUserId(socket),
      roomId,
      purpose: 'room',
    };
    const result = await checkManagedMusicQrSession(context);
    if (!result.ok) {
      await releaseManagedMusicQrCredential(context);
      callback?.({ success: false, error: result.error, code: result.code });
      return;
    }
    callback?.({ success: true, data: result.data });
  });

  /** 扫码成功后绑定：VIP→Meting；无 VIP 网易→仅本地漫游 */
  socket.on('music_account_bind', async ({ sessionId, shared } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'music_account_bind', callback)) return;
    if (shared && !getRuntimeConfig().sharedMembershipEnabled) {
      callback?.({ success: false, error: '共享会员功能当前已关闭' });
      return;
    }
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    const room = getRoomInternal(roomId);
    if (!room || room.creatorId !== getSocketUserId(socket)) {
      callback?.({ success: false, error: '仅房主可绑定音源账号' });
      return;
    }
    const ownerId = getSocketUserId(socket);
    const context = {
      sessionId: limitText(sessionId, 128),
      ownerId,
      roomId,
      purpose: 'room',
    };
    const credential = await getManagedMusicQrCredential(context);
    if (!credential.ok) {
      callback?.({ success: false, error: credential.error });
      return;
    }
    if (!hasRoomCredentialEncryptionKey()) {
      await releaseManagedMusicQrCredential(context);
      callback?.({ success: false, error: '服务端未配置 ROOM_CREDENTIAL_ENCRYPTION_KEY，暂不能保存房间账号' });
      return;
    }
    try {
      const result = await bindRoomMusicAccount({
        roomId,
        platform: credential.platform,
        cookie: credential.cookie,
        shared: Boolean(shared),
        note: buildMusicAccountNote(room, ownerId),
        providerName: getMusicAccountProviderName(room, ownerId),
        kugouPlatform: credential.kugouPlatform || '',
      });
      if (!result.ok) {
        await releaseManagedMusicQrCredential(context);
        callback?.({ success: false, error: result.error, code: result.code });
        return;
      }
      const plat = credential.platform;
      const stillOwner = () => getRoomInternal(roomId) === room
        && room.creatorId === ownerId && socketToRoom.get(socket.id) === roomId;
      if (!stillOwner()) {
        await releaseManagedMusicQrCredential(context);
        callback?.({ success: false, error: '房间归属或连接已变化，请重新扫码', code: 'ROOM_ACCOUNT_CONFLICT' });
        return;
      }
      if (socket.data.accountId) {
        try {
          await accountMusic.save(socket.data.accountId, plat, result.data, result.cookie || credential.cookie);
        } catch (error) {
          incrementMetric('account_music_save_total', { outcome: 'failed', code: error.code || 'storage' });
          console.error('[Account Music] 账户会员保存失败:', error.code || 'storage');
          await releaseManagedMusicQrCredential(context);
          callback?.({
            success: false,
            error: socket.data.anonymous ? '设备 Cookie 音乐缓存保存失败，请稍后重试' : '账户会员保存失败，请稍后重试，暂不能保证新建房间自动恢复',
            code: socket.data.anonymous ? 'MUSIC_COOKIE_CACHE_SAVE_FAILED' : 'ACCOUNT_MUSIC_SAVE_FAILED',
          });
          return;
        }
        incrementMetric('account_music_save_total', { outcome: 'success' });
      }
      if (!stillOwner()) {
        await releaseManagedMusicQrCredential(context);
        callback?.({ success: false, error: '房间归属或连接已变化，请重试', code: 'ROOM_ACCOUNT_CONFLICT' });
        return;
      }
      patchRoomMusicAccountCache(roomId, plat, result.data, {
        localCookie: result.cookie || credential.cookie,
      });
      broadcastRoomUpdate(roomId);
      refreshRoomPlaybackAfterMusicAccountChange(roomId);
      await finalizeManagedMusicQrCredential(context);
      callback?.({
        success: true,
        account: result.data,
        shareIntercepted: Boolean(result.shareIntercepted),
        code: result.code,
        message: socket.data.anonymous
          ? [result.message, '已按设备 Cookie 身份加密保存，同一身份新建房间可恢复，清除 Cookie 或换设备后不能自动找回'].filter(Boolean).join('；')
          : result.message,
        room: getViewerRoomPayload(socket, roomId),
      });
    } catch (err) {
      await releaseManagedMusicQrCredential(context);
      console.error('[Music Account] 房间账号绑定失败:', err?.message || err);
      callback?.({ success: false, error: err?.message || '房间账号绑定失败，请稍后重试' });
    }
  });

  socket.on('music_account_list', async (_payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'music_account_list', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    const room = getRoomInternal(roomId);
    if (!room || room.creatorId !== getSocketUserId(socket)) {
      callback?.({ success: false, error: '仅房主可查看音源账号' });
      return;
    }
    let localAccounts = room.musicAccounts || { netease: null, tencent: null, kugou: null, qishui: null };
    const credentials = await fetchRoomMusicAccountCredentials(roomId);
    if (credentials.ok) {
      for (const plat of ['netease', 'tencent', 'kugou', 'qishui']) {
        const migrated = credentials.data?.[plat];
        if (!migrated?.cookie) continue;
        patchRoomMusicAccountCache(
          roomId,
          plat,
          migrated.account || localAccounts[plat],
          { localCookie: migrated.cookie },
        );
      }
      localAccounts = getRoomInternal(roomId)?.musicAccounts || localAccounts;
    }
    if (socket.data.anonymous ? !room.ownerAccountId : room.ownerAccountId === socket.data.accountId) {
      try {
        await accountMusic.rememberRoom(socket.data.accountId, getRoomInternal(roomId), {
          ownerUserId: socket.data.anonymous ? getSocketUserId(socket) : undefined,
        });
      } catch (error) {
        incrementMetric('account_music_save_total', { outcome: 'failed', code: error.code || 'storage' });
        callback?.({
          success: false,
          error: socket.data.anonymous ? '设备 Cookie 音乐缓存保存失败，请稍后刷新重试' : '房间会员可用，但账户备份失败，请稍后刷新重试',
          code: socket.data.anonymous ? 'MUSIC_COOKIE_CACHE_SAVE_FAILED' : 'ACCOUNT_MUSIC_SAVE_FAILED',
        });
        return;
      }
    }
    const result = await fetchRoomMusicAccounts(roomId);
    if (!result.ok) {
      callback?.({ success: true, data: localAccounts });
      return;
    }
    // 重新读取最新缓存，避免本次请求开始后的共享切换被旧快照覆盖。
    const latestAccounts = getRoomInternal(roomId)?.musicAccounts || localAccounts;
    // Meting 只返回已共享账号；未共享账号以房间本地缓存为准。
    const merged = mergeRoomMusicAccountsWithUpstream(latestAccounts, result.data);
    setRoomMusicAccountsCache(roomId, merged);
    broadcastRoomUpdate(roomId);
    callback?.({ success: true, data: merged, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('music_account_set_shared', async ({ platform, shared } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'music_account_set_shared', callback)) return;
    if (shared && !getRuntimeConfig().sharedMembershipEnabled) {
      callback?.({ success: false, error: '共享会员功能当前已关闭' });
      return;
    }
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    const room = getRoomInternal(roomId);
    if (!room || room.creatorId !== getSocketUserId(socket)) {
      callback?.({ success: false, error: '仅房主可设置共享' });
      return;
    }
    const plat = ['netease', 'tencent', 'kugou', 'qishui'].includes(platform) ? platform : '';
    if (!plat) {
      callback?.({ success: false, error: '不支持的音源平台' });
      return;
    }
    if (!isMusicSourceEnabled(plat, getRuntimeConfig().musicSourcesEnabled)) {
      callback?.({ success: false, error: '该音源已关闭' });
      return;
    }
    const current = room.musicAccounts?.[plat];
    if (current && !current.hasVip) {
      callback?.({ success: false, error: '该账号暂无 VIP 权限，仅限本房个人使用，不支持加入共享池哦～' });
      return;
    }
    const credential = getRoomMusicAccountCookie(roomId, plat);
    if (shared && !credential) {
      callback?.({ success: false, error: '房间未保存该账号凭证，请重新扫码' });
      return;
    }
    const result = await setRoomMusicAccountShared(
      roomId,
      platform,
      Boolean(shared),
      credential || '',
      buildMusicAccountNote(room, getSocketUserId(socket)),
      getMusicAccountProviderName(room, getSocketUserId(socket)),
      current?.kugouPlatform || '',
    );
    if (!result.ok) {
      callback?.({
        success: false,
        error: result.error,
        code: result.code,
        alreadyShared: Boolean(result.alreadyShared),
      });
      return;
    }
    const nextAccount = shared
      ? mergeSharedMusicAccount(current, result.data)
      : current
        ? {
            ...current,
            cookieId: `local-${roomId}-${plat}`,
            shared: false,
            updatedAt: Date.now(),
          }
        : null;
    patchRoomMusicAccountCache(roomId, plat, nextAccount, {
      localCookie: credential || null,
    });
    broadcastRoomUpdate(roomId);
    refreshRoomPlaybackAfterMusicAccountChange(roomId);
    callback?.({
      success: true,
      account: nextAccount,
      room: getViewerRoomPayload(socket, roomId),
    });
  });

  socket.on('music_account_unbind', async ({ platform } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'music_account_unbind', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }
    const room = getRoomInternal(roomId);
    if (!room || room.creatorId !== getSocketUserId(socket)) {
      callback?.({ success: false, error: '仅房主可解绑音源账号' });
      return;
    }
    const plat = ['netease', 'tencent', 'kugou', 'qishui'].includes(platform) ? platform : '';
    if (!plat) {
      callback?.({ success: false, error: '不支持的音源平台' });
      return;
    }
    if (!isMusicSourceEnabled(plat, getRuntimeConfig().musicSourcesEnabled)) {
      callback?.({ success: false, error: '该音源已关闭' });
      return;
    }
    const current = room.musicAccounts?.[plat];
    if (current?.hasVip || plat === 'tencent' || plat === 'kugou' || plat === 'qishui') {
      const result = await unbindRoomMusicAccount(roomId, platform);
      if (!result.ok) {
        callback?.({ success: false, error: result.error });
        return;
      }
    }
    if (socket.data.anonymous) {
      try {
        await accountMusic.remove(socket.data.accountId, plat);
      } catch {
        callback?.({ success: false, error: '设备 Cookie 音乐缓存清理失败，请稍后重试', code: 'MUSIC_COOKIE_CACHE_SAVE_FAILED' });
        return;
      }
    }
    patchRoomMusicAccountCache(roomId, plat, null, { localCookie: null });
    broadcastRoomUpdate(roomId);
    refreshRoomPlaybackAfterMusicAccountChange(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_play_mode', async (payload, callback) => {
    const { mode, artistShuffle } = payload && typeof payload === 'object' ? payload : {};
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_play_mode', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = mode === 'artist-shuffle'
      ? await setRoomArtistShuffle(roomId, getSocketUserId(socket), artistShuffle, socket.id)
      : setRoomPlayMode(roomId, getSocketUserId(socket), mode, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error, code: result.code });
      return;
    }

    broadcastRoomUpdate(roomId);
    if (mode === 'room-blend') {
      const liveRoom = getRoomInternal(roomId);
      if (liveRoom && !liveRoom.current && liveRoom.queue.length === 0) {
        void ensurePlayback(roomId).then((nextRoom) => {
          if (nextRoom) broadcastRoomUpdate(roomId);
        }).catch(() => {});
      }
    }
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_announcement', ({ enabled, text }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_announcement', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomAnnouncement(roomId, getSocketUserId(socket), { enabled, text }, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_custom_cover', ({ coverUrl }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_custom_cover', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomCustomCover(roomId, getSocketUserId(socket), coverUrl, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_chat_history', ({ enabled }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_chat_history', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setChatHistoryVisibleOnJoin(
      roomId,
      getSocketUserId(socket),
      enabled,
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_chat_avatars', ({ enabled } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_chat_avatars', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setChatShowAvatars(
      roomId,
      getSocketUserId(socket),
      enabled,
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_hide_ip_location', ({ hidden } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_hide_ip_location', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomHideIpLocation(
      roomId,
      getSocketUserId(socket),
      hidden,
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_join_notice', ({ enabled, cooldownSec } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_join_notice', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomJoinNotice(
      roomId,
      getSocketUserId(socket),
      { enabled, cooldownSec },
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_ai_settings', ({ enabled, deskPetEnabled, botName, persona } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_ai_settings', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomAiSettings(
      roomId,
      getSocketUserId(socket),
      { enabled, deskPetEnabled, botName, persona },
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    const room = getRoomInternal(roomId);
    const roomAi = getPublicRoomAiConfig(getRuntimeConfig(), room);
    io.to(roomId).emit('room_ai_update', roomAi);
    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId), roomAi });
  });

  socket.on('adjust_room_lyrics', (payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'adjust_room_lyrics', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) { callback?.({ success: false, error: '未加入房间', code: 'ROOM_NOT_JOINED' }); return; }
    const result = adjustRoomLyrics(roomId, getSocketUserId(socket), payload, socket.id);
    incrementMetric('room_lyric_adjust_total', { outcome: result.error ? 'rejected' : 'success', code: result.code || 'ok' });
    if (result.error) { callback?.({ success: false, error: result.error, code: result.code }); return; }
    broadcastRoomUpdate(roomId, { immediate: true });
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_playback_rate', ({ playbackRate } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_playback_rate', callback)) return;
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) { callback?.({ success: false, error: '未加入房间' }); return; }
    const result = setRoomPlaybackRate(roomId, getSocketUserId(socket), playbackRate, socket.id);
    if (result.error) { callback?.({ success: false, error: result.error }); return; }
    emitPlaybackOnly(roomId);
    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId), playbackRate: result.playbackRate });
  });

  socket.on('set_room_max_admins', ({ maxAdmins } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_max_admins', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomMaxAdmins(roomId, getSocketUserId(socket), maxAdmins, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId), maxAdmins: result.maxAdmins });
  });

  socket.on('set_room_song_request', ({ enabled, queueLikeSortEnabled, minStaySec, maxPerUser, cooldownSec, queueMaxLength, memberJumpEnabled, memberSeekEnabled, memberPauseEnabled, systemMediaPlayBound, systemMediaSkipBound, dislikeSkipMode, dislikeSkipThreshold, dislikeSkipPercent, clearSongsOnLeaveEnabled, clearSongsOnLeaveDelaySec, deferOfflineRequesterSongs }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_song_request', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setSongRequestEnabled(roomId, getSocketUserId(socket), {
      enabled,
      queueLikeSortEnabled,
      minStaySec,
      maxPerUser,
      cooldownSec,
      queueMaxLength,
      memberJumpEnabled,
      memberSeekEnabled,
      memberPauseEnabled,
      systemMediaPlayBound,
      systemMediaSkipBound,
      dislikeSkipMode,
      dislikeSkipThreshold,
      dislikeSkipPercent,
      clearSongsOnLeaveEnabled,
      clearSongsOnLeaveDelaySec,
      deferOfflineRequesterSongs,
    }, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('ban_room_song', ({ song }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'ban_room_song', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = banRoomSong(roomId, getSocketUserId(socket), song, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('unban_room_song', ({ name }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'unban_room_song', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = unbanRoomSong(roomId, getSocketUserId(socket), name, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('add_room_forbidden_word', ({ word }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'add_room_forbidden_word', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = addRoomForbiddenWord(roomId, getSocketUserId(socket), word, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('remove_room_forbidden_word', ({ word }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'remove_room_forbidden_word', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = removeRoomForbiddenWord(roomId, getSocketUserId(socket), word, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_member_tier', ({ userId, tier }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_member_tier', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomMemberTier(roomId, getSocketUserId(socket), userId, tier, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('remove_room_member_tier', ({ userId }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'remove_room_member_tier', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = removeRoomMemberTier(roomId, getSocketUserId(socket), userId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_admin_self_manage_member_tier', ({ enabled }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_admin_self_manage_member_tier', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomAdminSelfManageMemberTier(roomId, getSocketUserId(socket), enabled, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_room_member_settings', (settings, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_member_settings', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setRoomMemberSettings(roomId, getSocketUserId(socket), settings, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('set_chat_mute', ({ muteAll, userId, muted }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_chat_mute', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setChatMute(roomId, getSocketUserId(socket), { muteAll, userId, muted }, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId) });
  });

  socket.on('kick_user', async ({ userId: targetUserId }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'kick_user', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const actorId = getSocketUserId(socket);
    const result = await kickUser(roomId, actorId, targetUserId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);

    for (const [sid, rid] of socketToRoom.entries()) {
      if (rid !== roomId || socketToUserId.get(sid) !== targetUserId) continue;
      const kickedSocket = io.sockets.sockets.get(sid);
      socketToRoom.delete(sid);
      socketToUserId.delete(sid);
      kickedSocket?.leave(roomId);
      kickedSocket?.emit('kicked', {
        message: '你已被房主移出房间，无法再次进入',
      });
    }

    callback?.({
      success: true,
      room: getViewerRoomPayload(socket, roomId),
      message: `已移出「${result.kickedNickname}」，该用户将无法再次进入本房间`,
    });
  });

  socket.on('transfer_owner', async ({ userId: targetUserId }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'transfer_owner', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const actorId = getSocketUserId(socket);
    const result = transferOwner(roomId, actorId, targetUserId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    try {
      await clearRoomOwnerBindings(roomId);
    } catch (err) {
      console.error('房主转让后清理 Linux.do 绑定失败:', err?.message || err);
    }
    broadcastRoomUpdate(roomId);
    emitSystemChat(roomId, result.systemMessage);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId), message: result.message });
  });

  socket.on('destroy_room', (_payload, callback) => {
    // 故意忽略客户端 payload（不可信）：房间仅以本连接已加入的 room 为准
    if (rejectReadOnly(socket, callback)) return;

    const roomId = socketToRoom.get(socket.id);
    const actorId = getSocketUserId(socket);
    const clientIp = getClientIp(socket);
    const deny = (error, detail = {}) => {
      appendAdminAudit('owner_destroy_room_denied', {
        roomId: roomId || '',
        userId: actorId || '',
        error,
        ...detail,
      }, clientIp);
      callback?.({ success: false, error });
    };

    // 三重限流：连接 / 用户 / IP，任一触顶即拒
    if (
      !limitOwnerDestroyRoom(`destroy:sid:${socket.id}`)
      || (actorId && !limitOwnerDestroyRoom(`destroy:uid:${actorId}`))
      || (clientIp && !limitOwnerDestroyRoom(`destroy:ip:${getIpRateBucket(clientIp)}`))
    ) {
      deny('操作过于频繁，请稍后再试', { reason: 'rate_limit' });
      return;
    }

    if (!roomId) {
      deny('未加入房间');
      return;
    }
    if (!actorId) {
      deny('会话无效，请刷新后重试', { reason: 'no_actor' });
      return;
    }

    // Cookie 会话必须与进房绑定的 userId 一致，防止仅污染 socket 映射提权
    const cookieIdentity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!cookieIdentity?.userId || cookieIdentity.userId !== actorId) {
      deny('会话无效，请刷新后重试', { reason: 'cookie_mismatch' });
      return;
    }

    // 房主身份 + 本连接属于房主（与转让房主等同级）
    const auth = assertOwnerCanDestroyRoom(roomId, actorId, socket.id);
    if (!auth.ok) {
      deny(auth.error || '仅房主可解散房间', { reason: 'not_owner' });
      return;
    }

    // 再读一次映射，防止鉴权与执行之间被换房
    if (socketToRoom.get(socket.id) !== auth.roomId || getSocketUserId(socket) !== actorId) {
      deny('会话已变更，请重试', { reason: 'session_race' });
      return;
    }

    const sidsToKick = [];
    for (const [sid, rid] of socketToRoom.entries()) {
      if (rid === auth.roomId) sidsToKick.push(sid);
    }

    const result = adminDestroyRoom(auth.roomId, { reason: 'owner_destroy' });
    if (!result.success) {
      deny(result.error || '解散失败', { reason: 'destroy_failed' });
      return;
    }

    callback?.({ success: true, message: '房间已解散' });

    for (const sid of sidsToKick) {
      const s = io.sockets.sockets.get(sid);
      socketToRoom.delete(sid);
      socketToUserId.delete(sid);
      s?.leave(auth.roomId);
      s?.emit('kicked', { message: '房主已解散房间' });
    }

    appendAdminAudit('owner_destroy_room', {
      roomId: auth.roomId,
      name: result.name || auth.name || '',
      userId: actorId,
      kicked: sidsToKick.length,
    }, clientIp);
  });

  socket.on('restore_unfinished_songs', async (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'restore_unfinished_songs', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    const actorId = getSocketUserId(socket);
    if (!roomId || !actorId) {
      callback?.({ success: false, error: '未加入房间', code: 'NOT_IN_ROOM' });
      return;
    }
    const cookieIdentity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!cookieIdentity?.userId || cookieIdentity.userId !== actorId) {
      callback?.({ success: false, error: '会话无效，请刷新后重试', code: 'SESSION_INVALID' });
      return;
    }
    const auth = assertOwnerCanDestroyRoom(roomId, actorId, socket.id);
    if (!auth.ok) {
      callback?.({ success: false, error: auth.error || '仅房主可恢复未播完歌曲', code: 'FORBIDDEN' });
      return;
    }
    const roomInternalForLock = getRoomInternal(auth.roomId);
    if (!roomInternalForLock) {
      callback?.({ success: false, error: '房间不存在', code: 'ROOM_NOT_FOUND' });
      return;
    }
    const ownerAccountId = String(socket.data?.accountId || roomInternalForLock.ownerAccountId || '').trim();
    const ownerLockKeys = buildUnfinishedSongsOwnerKeys({ ownerAccountId, creatorId: actorId });
    if (
      socket.data.restoringUnfinishedSongs
      || ownerLockKeys.some((lockKey) => restoringUnfinishedSongOwners.has(lockKey))
    ) {
      callback?.({ success: false, error: '正在恢复中，请稍候', code: 'RESTORE_IN_PROGRESS' });
      return;
    }
    socket.data.restoringUnfinishedSongs = true;
    for (const lockKey of ownerLockKeys) restoringUnfinishedSongOwners.add(lockKey);
    let restored = 0;
    let skipped = 0;
    let failed = 0;
    try {
      const record = await getUnfinishedSongsForOwner({ ownerAccountId, creatorId: actorId });
      if (!record || !record.songs.length) {
        clearRoomUnfinishedSongsPrompt(auth.roomId);
        callback?.({ success: false, error: '没有可恢复的未播完歌曲', code: 'UNFINISHED_SONGS_EMPTY' });
        return;
      }

      const cloudCredCache = new Map();

      let remainingSongs = [];
      for (let i = 0; i < record.songs.length; i += 1) {
        const song = record.songs[i];
        if (!socket.connected || socketToRoom.get(socket.id) !== auth.roomId) {
          remainingSongs = record.songs.slice(i);
          failed += remainingSongs.length;
          break;
        }
        const user = getRoomInternal(auth.roomId)?.users.get(actorId);
        if (!user) {
          remainingSongs = record.songs.slice(i);
          failed += remainingSongs.length;
          break;
        }
        const useCloudOwner = await resolveVerifiedCloudOwnerForAdd({
          roomId: auth.roomId,
          userId: actorId,
          accountId: ownerAccountId,
          song,
          credCache: cloudCredCache,
        });
        const addResult = await addToQueue(
          auth.roomId,
          useCloudOwner ? { ...song, isCloud: true } : { ...song, isCloud: undefined },
          { id: actorId, nickname: user.nickname || '房主' },
          {
            connectionId: socket.id,
            silentSystemMessage: true,
            ...(useCloudOwner ? { cloudOwner: useCloudOwner } : {}),
          },
        );
        if (addResult.error) {
          if (addResult.error.includes('已经在歌单') || addResult.error.includes('禁播') || addResult.code === 'ARTIST_FILTERED') {
            skipped += 1;
          } else {
            remainingSongs = record.songs.slice(i);
            failed += remainingSongs.length;
            break;
          }
        } else {
          restored += 1;
        }
      }

      let remainingPrompt = null;
      let effectiveRemaining = 0;
      if (remainingSongs.length === 0) {
        const clearRes = await clearUnfinishedSongsIfMatches(
          { ownerAccountId, creatorId: actorId },
          record,
        );
        if (!clearRes?.replacedByNewer) {
          clearRoomUnfinishedSongsPrompt(auth.roomId);
        }
      } else {
        const saved = await replaceUnfinishedSongsForOwner(
          { ownerAccountId, creatorId: actorId },
          record,
          remainingSongs,
          { requireMatch: true },
        );
        if (saved?.saved && saved.record) {
          remainingPrompt = summarizeUnfinishedSongs(saved.record);
          effectiveRemaining = saved.count;
          // 仍有未恢复曲目留在 Redis，保留房间提示标记，房主刷新重进后仍可继续恢复
        } else if (!saved?.replacedByNewer) {
          clearRoomUnfinishedSongsPrompt(auth.roomId);
        }
      }

      if (restored > 0) {
        const currentUser = getRoomInternal(auth.roomId)?.users.get(actorId);
        const actorName = currentUser?.nickname || '房主';
        const summaryMessage = appendRoomSystemMessage(auth.roomId, `${actorName} 恢复了上次未播完的 ${restored} 首歌曲`);
        if (summaryMessage) emitSystemChat(auth.roomId, summaryMessage);
        emitRoomAndPlayback(auth.roomId, getRoom(auth.roomId));
      }

      callback?.({
        success: true,
        restored,
        skipped,
        failed,
        remaining: effectiveRemaining,
        ...(remainingPrompt ? { unfinishedSongsPrompt: remainingPrompt } : {}),
        total: record.songs.length,
        room: getViewerRoomPayload(socket, auth.roomId),
      });
    } catch {
      callback?.({ success: false, error: '恢复未播完歌曲失败，请稍后重试', code: 'RESTORE_FAILED' });
    } finally {
      socket.data.restoringUnfinishedSongs = false;
      for (const lockKey of ownerLockKeys) restoringUnfinishedSongOwners.delete(lockKey);
    }
  });

  socket.on('clear_unfinished_songs', async (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'clear_unfinished_songs', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    const actorId = getSocketUserId(socket);
    if (!roomId || !actorId) {
      callback?.({ success: false, error: '未加入房间', code: 'NOT_IN_ROOM' });
      return;
    }
    const cookieIdentity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!cookieIdentity?.userId || cookieIdentity.userId !== actorId) {
      callback?.({ success: false, error: '会话无效，请刷新后重试', code: 'SESSION_INVALID' });
      return;
    }
    const auth = assertOwnerCanDestroyRoom(roomId, actorId, socket.id);
    if (!auth.ok) {
      callback?.({ success: false, error: auth.error || '仅房主可操作该缓存', code: 'FORBIDDEN' });
      return;
    }
    try {
      const roomInternal = getRoomInternal(auth.roomId);
      const ownerAccountId = String(socket.data?.accountId || roomInternal?.ownerAccountId || '').trim();
      await clearUnfinishedSongsForOwner({ ownerAccountId, creatorId: actorId });
      clearRoomUnfinishedSongsPrompt(auth.roomId);
      callback?.({ success: true });
    } catch {
      callback?.({ success: false, error: '清除未播完歌曲缓存失败，请稍后重试', code: 'CLEAR_FAILED' });
    }
  });

  socket.on('set_room_admin', ({ userId: targetUserId, admin }, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'set_room_admin', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const actorId = getSocketUserId(socket);
    const result = setRoomAdmin(roomId, actorId, targetUserId, Boolean(admin), socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true, room: getViewerRoomPayload(socket, roomId), message: result.message });
  });

  socket.on('leave_room', (_payload, callback) => {
    clearSocketListening(socket.id);
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: true });
      return;
    }

    socket.leave(roomId);
    socketToRoom.delete(socket.id);
    const userId = getSocketUserId(socket);
    socketToUserId.delete(socket.id);
    if (userId) {
      const result = removeUser(roomId, userId, socket.id, { reason: 'leave' });
      if (result?.userRemoved && !result.empty) {
        broadcastRoomPresence(roomId);
      }
    }
    callback?.({ success: true });
  });

  // 移动端前后台切换 / 后台播放期间轻量探活，识别半开僵尸 WebSocket 与状态滞后
  socket.on('client_ping', (payload, callback) => {
    if (typeof callback !== 'function') return;
    const rawRoomId = typeof payload?.roomId === 'string'
      ? payload.roomId.trim().toUpperCase().slice(0, 32)
      : '';
    const activeRoomId = socketToRoom.get(socket.id) || null;
    const userId = getSocketUserId(socket);
    const internal = activeRoomId ? getRoomInternal(activeRoomId) : null;
    const inRoom = Boolean(
      activeRoomId
      && (!rawRoomId || activeRoomId === rawRoomId)
      && userId
      && internal?.users?.has(userId),
    );
    callback({
      ok: true,
      serverNowMs: Date.now(),
      inRoom,
      trackId: inRoom ? (internal?.current?.queueId || null) : null,
      isPlaying: inRoom ? Boolean(internal?.isPlaying) : false,
      playbackVersion: inRoom ? Number(internal?.playbackVersion || 0) : 0,
    });
  });

  // 客户端真实播放态心跳（暂停/缓冲/单独试听均不计入），用于房间与个人听歌统计
  socket.on('listening_heartbeat', (payload) => {
    const roomId = socketToRoom.get(socket.id);
    const userId = getSocketUserId(socket);
    if (!roomId || !userId) {
      clearSocketListening(socket.id);
      return;
    }
    const { playing, queueId } = socketPayload(payload);
    const internal = getRoomInternal(roomId);
    if (!internal?.users?.has(userId)) {
      clearSocketListening(socket.id);
      return;
    }
    recordListeningHeartbeat({
      socketId: socket.id,
      roomId,
      userId,
      playing: playing === true,
      queueId: typeof queueId === 'string' ? queueId : '',
    });
  });

  socket.on('add_songs', async (payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    const { songs } = socketPayload(payload);
    if (!Array.isArray(songs) || !songs.length || songs.length > 100) {
      callback?.({ success: false, error: '每批点歌限 1 至 100 首', code: 'INVALID_PAYLOAD' });
      return;
    }
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) { callback?.({ success: false, error: '未加入房间' }); return; }
    if (socket.data.bulkAdding) { callback?.({ success: false, error: '上一批歌曲正在添加' }); return; }
    const cleaned = songs.map(sanitizeClientSong);
    if (cleaned.some(item => item.error)) { callback?.({ success: false, error: '歌曲参数无效', code: 'INVALID_PAYLOAD' }); return; }
    socket.data.bulkAdding = true;
    let added = 0;
    let skipped = 0;
    let failed = 0;
    try {
      const userId = getSocketUserId(socket);
      const socketAccountId = String(socket.data?.accountId || '').trim();
      const cloudCredCache = new Map();
      for (const item of cleaned) {
        if (!socket.connected || socketToRoom.get(socket.id) !== roomId) { failed += cleaned.length - added - skipped - failed; break; }
        const user = getRoomInternal(roomId)?.users.get(userId);
        if (!user) { failed += cleaned.length - added - skipped; break; }
        const useCloudOwner = await resolveVerifiedCloudOwnerForAdd({
          roomId,
          userId,
          accountId: socketAccountId,
          song: item.song,
          credCache: cloudCredCache,
        });
        const result = await addToQueue(
          roomId,
          useCloudOwner ? { ...item.song, isCloud: true } : { ...item.song, isCloud: undefined },
          { id: userId, nickname: user?.nickname || '匿名' },
          { connectionId: socket.id, ...(useCloudOwner ? { cloudOwner: useCloudOwner } : {}) },
        );
        if (result.error) {
          if (result.error.includes('已经在歌单')) skipped++;
          else { failed += cleaned.length - added - skipped; break; }
        } else { added++; emitSystemChat(roomId, result.systemMessage); }
      }
      callback?.({ success: failed === 0, added, skipped, failed });
    } catch {
      callback?.({ success: false, added, skipped, failed: cleaned.length - added - skipped, error: '批量点歌暂未完成，请稍后重试' });
    } finally {
      socket.data.bulkAdding = false;
      const room = getRoomInternal(roomId);
      if (added && room) {
        emitRoomAndPlayback(roomId, getRoom(roomId));
        const requesterId = getSocketUserId(socket);
        if (requesterId) {
          void recordUserSongRequest(roomId, requesterId, added).catch((err) => {
            console.warn('[listening-stats] 记录批量点歌失败:', err?.message || err);
          });
        }
      }
    }
  });

  socket.on('add_song', async (payload, callback) => {
    const { song, jump } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'add_song', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    if (jump !== undefined && typeof jump !== 'boolean') {
      callback?.({ success: false, error: '插队参数无效', code: 'INVALID_PAYLOAD' });
      return;
    }
    const clean = sanitizeClientSong(song);
    if (clean.error) {
      callback?.({ success: false, error: clean.error });
      return;
    }

    const room = getRoomInternal(roomId);
    const userId = getSocketUserId(socket);
    const user = room?.users.get(userId);
    const socketAccountId = String(socket.data?.accountId || '').trim();
    const verifiedCloudOwner = await resolveVerifiedCloudOwnerForAdd({
      roomId,
      userId,
      accountId: socketAccountId,
      song: clean.song,
    });
    const result = await addToQueue(
      roomId,
      verifiedCloudOwner ? { ...clean.song, isCloud: true } : { ...clean.song, isCloud: undefined },
      {
        id: userId,
        nickname: user?.nickname || '匿名',
      },
      { jump: jump === true, connectionId: socket.id, ...(verifiedCloudOwner ? { cloudOwner: verifiedCloudOwner } : {}) },
    );
    if (result.error) {
      callback?.({ success: false, error: result.error, ...(result.code ? { code: result.code } : {}) });
      return;
    }

    emitRoomAndPlayback(roomId, result.room);
    emitSystemChat(roomId, result.systemMessage);
    if (userId) {
      void recordUserSongRequest(roomId, userId, 1).catch((err) => {
        console.warn('[listening-stats] 记录点歌失败:', err?.message || err);
      });
    }
    callback?.({ success: true });

  });

  socket.on('remove_song', (payload, callback) => {
    const { queueId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'remove_song', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = removeFromQueue(roomId, getSocketUserId(socket), queueId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    emitSystemChat(roomId, result.systemMessage);
    callback?.({ success: true });
  });

  socket.on('clear_queue', (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'clear_queue', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = clearQueue(roomId, getSocketUserId(socket), socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true });
  });

  socket.on('report_playback_media', (payload, callback) => {
    const {
      trackId,
      url,
      qualityLabel,
      crossSource,
      crossSourceFrom,
      loudness,
      duration,
    } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'report_playback_media', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = setSharedPlaybackMedia(roomId, {
      trackId,
      url,
      qualityLabel,
      crossSource,
      crossSourceFrom,
      loudness,
      duration,
      reporterUserId: getSocketUserId(socket),
      reporterSocketId: socket.id,
    });
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    if (result.updated && result.media) {
      const warmTarget = shouldWarmReportedPlaybackMedia(result.media.url);
      if (warmTarget) warmSharedUpstreamMedia(warmTarget);
      io.to(roomId).emit('playback_media', result.media);
    }
    callback?.({ success: true, updated: Boolean(result.updated) });
  });

  socket.on('skip_song', async ({ reason, queueId } = {}, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'skip_song', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await skipSong(roomId, getSocketUserId(socket), socket.id, { reason, queueId });
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    emitRoomAndPlayback(roomId, result.room);
    emitSystemChat(roomId, result.systemMessage);
    callback?.({ success: true });
  });

  socket.on('finish_song', async (payload, callback) => {
    const { queueId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'finish_song', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const expectedQueueId = String(queueId || '');
    const advanced = await advanceEndedRoomNow(roomId, expectedQueueId);
    if (advanced) {
      emitRoomAndPlayback(roomId, advanced);
      callback?.({ success: true });
      return;
    }

    const result = await finishCurrentSong(roomId, getSocketUserId(socket), socket.id, expectedQueueId);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    emitRoomAndPlayback(roomId, result.room);
    callback?.({ success: true });
  });

  socket.on('request_jump', async (payload, callback) => {
    const { queueId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'request_jump', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await requestJump(roomId, getSocketUserId(socket), queueId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    emitSystemChat(roomId, result.systemMessage);
    callback?.({ success: true });
  });

  socket.on('reorder_queue', (payload, callback) => {
    const { orderedQueueIds, movedQueueId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'reorder_queue', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = reorderQueue(roomId, getSocketUserId(socket), orderedQueueIds, movedQueueId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    emitQueueSnapshot(roomId);
    callback?.({ success: true });
  });

  socket.on('shuffle_queue', (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'shuffle_queue', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = shuffleQueue(roomId, getSocketUserId(socket), socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    emitQueueSnapshot(roomId);
    callback?.({ success: true });
  });

  socket.on('toggle_queue_like', (payload, callback) => {
    const { queueId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'toggle_queue_like', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = toggleQueueLike(roomId, getSocketUserId(socket), queueId);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    // 待播点赞参与排序，当前曲点赞仅计数；只推 queue/current 并合并高频广播
    emitQueueSnapshot(roomId);
    if (result.liked && result.pulseInfo) {
      const { isCurrent, queueId: targetQueueId, songKey: targetSongKey, songName, actorId, actorNickname } = result.pulseInfo;
      const safeSongName = String(songName || '').trim().slice(0, 40) || '未知歌曲';
      emitRoomSongPulse(roomId, {
        kind: 'like',
        isCurrent,
        queueId: targetQueueId,
        songKey: targetSongKey,
        songName,
        actorId,
        actorNickname,
        toastText: `${actorNickname} 点赞了《${safeSongName}》`,
        bubbleText: `${actorNickname} 点赞`,
      });
    }
    emitSystemChat(roomId, result.systemMessage);
    callback?.({ success: true, liked: result.liked });
  });

  socket.on('toggle_current_dislike', async (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'toggle_current_dislike', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await toggleCurrentDislike(roomId, getSocketUserId(socket));
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    if (result.skipped) {
      emitRoomAndPlayback(roomId, result.room);
    } else {
      emitQueueSnapshot(roomId);
    }
    emitSystemChat(roomId, result.systemMessage);
    callback?.({
      success: true,
      disliked: result.disliked,
      skipped: result.skipped,
      dislikeCount: result.dislikeCount,
      threshold: result.threshold,
    });
  });

  socket.on('approve_jump', async (payload, callback) => {
    const { requestId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'approve_jump', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await approveJump(roomId, getSocketUserId(socket), requestId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true });
  });

  socket.on('reject_jump', (payload, callback) => {
    const { requestId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'reject_jump', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = rejectJump(roomId, getSocketUserId(socket), requestId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true });
  });

  socket.on('request_skip', (_payload, callback) => {
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'request_skip', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = requestSkip(roomId, getSocketUserId(socket));
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true });
  });

  socket.on('approve_skip', async (payload, callback) => {
    const { requestId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'approve_skip', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = await approveSkip(roomId, getSocketUserId(socket), requestId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    emitRoomAndPlayback(roomId, result.room);
    callback?.({ success: true });
  });

  socket.on('reject_skip', (payload, callback) => {
    const { requestId } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'reject_skip', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = rejectSkip(roomId, getSocketUserId(socket), requestId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    broadcastRoomUpdate(roomId);
    callback?.({ success: true });
  });

  socket.on('share_song_to_chat', async (payload, callback) => {
    const { songs, text } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketChat, 'send_chat', callback)) return;
    const shareRate = await consumeDistributedSocketRate(socket, 'chat-song-card', {
      windowMs: 60_000,
      max: 20,
    });
    if (!shareRate.allowed) {
      incrementMetric('socket_rate_limit_rejected_total', { event: 'chat_song_card' });
      callback?.({ success: false, error: '分享太快啦，稍等一下再试' });
      return;
    }

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = shareSongToChat(roomId, getSocketUserId(socket), songs, { text });
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    callback?.({ success: true, message: result.message });
    io.to(roomId).emit('chat_message', result.message);
  });

  socket.on('send_chat', async (payload, callback) => {
    const { text, mentions, replyTo, imageUrl, imageKey, asSticker } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketChat, 'send_chat', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = addChatMessage(roomId, getSocketUserId(socket), text, {
      mentions,
      replyTo,
      imageUrl,
      imageKey,
      asSticker,
    });
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    // 先 ACK 再广播，避免大图表情包推给全员时发送方超时
    callback?.({ success: true, message: result.message });

    const rawUrl = String(result.message?.imageUrl || '');
    const hugeDataUrl = rawUrl.startsWith('data:') && rawUrl.length > 12 * 1024;
    if (hugeDataUrl) {
      // 超大 data URL：其他人只收占位，发送者收完整图（socket.to 不含自己）
      socket.to(roomId).emit('chat_message', { ...result.message, imageUrl: null });
      socket.emit('chat_message', result.message);
    } else {
      io.to(roomId).emit('chat_message', result.message);
    }

    // 聊天室 AI：触发词 /小肥鱼、@小肥鱼 等；有图时先视觉识图再文本工具调用
    const userId = getSocketUserId(socket);
    const nickname = String(result.message?.nickname || '').trim() || '用户';
    const triggerText = String(result.message?.text || '').trim();
    const hasImage = Boolean(result.message?.imageUrl) && !result.message?.asSticker;
    setImmediate(() => {
      void (async () => {
        const chatRoom = getRoomInternal(roomId);
        if (!isRoomAiEnabledForRoom(chatRoom)) return;
        const botName = resolveRoomAiBotName(chatRoom);
        if (!shouldTriggerRoomAi(triggerText, botName, [], {
          hasImage, isReplyToAi: isRoomAiReply(roomId, result.message),
        })) return;
        const aiRate = await consumeDistributedSocketRate(socket, 'room-ai', {
          windowMs: 60_000,
          max: 8,
        });
        if (!aiRate.allowed) {
          incrementMetric('socket_rate_limit_rejected_total', { event: 'room_ai' });
          const rateLimitLines = [
            '慢点喊，我手还没停呢',
            '别急别急，上一句还没喘口气',
            '你连珠炮啊，等我两秒',
            '耳朵要忙不过来了，缓一下再叫',
            '一个个来，别催这么急嘛',
            '打字太快啦，让我歇半口气',
          ];
          const posted = postBotChatMessage(roomId, {
            text: rateLimitLines[Math.floor(Math.random() * rateLimitLines.length)],
            replyTo: result.message,
          });
          if (posted.message) io.to(roomId).emit('chat_message', posted.message);
          return;
        }
        if (!hasImage) {
          const commandText = stripAiTriggerPrefix(triggerText, botName)
            .replace(/[，,。.!！?？：:;；、\s]+$/g, '')
            .trim();
          const isDirectSkip = /^(?:切歌|下一首|下首|跳过(?:这首|当前歌曲)?|换一首|换首歌|skip)$/i.test(commandText);
          if (isDirectSkip) {
            const expectedQueueId = chatRoom?.current?.queueId || undefined;
            const direct = await skipSongOnBehalfOfUser(roomId, userId, {
              botName,
              reason: 'ai_direct_command',
              expectedQueueId,
            });
            const requested = Boolean(direct?.error && direct.canRequestSkip);
            const skipOutcome = requested ? requestSkipOnBehalfOfUser(roomId, userId) : direct;
            const replyText = formatAiFastActionReply(requested ? 'requested' : 'skipped', {
              roomPersona: chatRoom?.roomAiPersona || '',
              botName,
              nextSong: skipOutcome?.room?.current || null,
              error: skipOutcome?.error || '',
            });
            const posted = postBotChatMessage(roomId, { text: replyText, replyTo: result.message });
            if (posted.message) io.to(roomId).emit('chat_message', posted.message);
            if (!skipOutcome?.error) {
              emitRoomAndPlayback(roomId, skipOutcome.room);
            }
            return;
          }
        }
        const requestId = `${result.message.id}:ai`;
        enqueueRoomAiChat({
          requestId,
          roomId,
          riskAccountId: socket.data.accountId,
          triggerMessage: result.message,
          userId,
          userNickname: nickname,
          requestDeskPet: createDeskPetRequester({
            socket, roomId, userId,
            isAvailable: () => {
              const liveRoom = getRoomInternal(roomId);
              return socket.connected && socketToRoom.get(socket.id) === roomId
                && getSocketUserId(socket) === userId && liveRoom?.users.has(userId)
                && liveRoom.roomAiDeskPetEnabled === true && isRoomAiEnabledForRoom(liveRoom);
            },
          }),
          emitChat: (message) => {
            if (message) io.to(roomId).emit('chat_message', message);
          },
          emitSystem: (message) => emitSystemChat(roomId, message),
          broadcastRoom: () => emitRoomAndPlayback(roomId, getRoomInternal(roomId)),
          resolveCloudOwner: (song) => resolveVerifiedCloudOwnerForAdd({
            roomId,
            userId,
            accountId: String(socket.data?.accountId || '').trim(),
            song,
          }),
        }, ({ status, queuePosition, pendingCount, attempt, maxAttempts, error, stepText, thoughtSteps }) => io.to(roomId).emit('room_ai_processing', {
          status,
          requestId,
          sourceMessageId: result.message.id,
          userId,
          nickname,
          queuePosition,
          pendingCount,
          attempt,
          maxAttempts,
          error,
          stepText,
          thoughtSteps,
          startedAt: Date.now(),
        }));
      })().catch((err) => {
        console.error('room AI trigger error:', err?.message || err);
      });
    });
  });

  socket.on('recall_chat', ({ messageId }, callback) => {
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = recallChatMessage(roomId, getSocketUserId(socket), messageId, socket.id);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    callback?.({ success: true });
    if (result.recalledMessageId) {
      io.to(roomId).emit('chat_message_recall', { messageId: result.recalledMessageId });
    }
    if (result.recallMessage) {
      io.to(roomId).emit('chat_message', result.recallMessage);
    }
  });

  socket.on('toggle_chat_reaction', ({ messageId, emoji }, callback) => {
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = toggleChatReaction(roomId, getSocketUserId(socket), messageId, emoji);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    io.to(roomId).emit('chat_reaction_update', {
      messageId: result.messageId,
      reactions: result.reactions,
    });
    callback?.({ success: true, messageId: result.messageId, reactions: result.reactions });
  });

  socket.on('clear_chat_history', (payload, callback) => {
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间', code: 'CHAT_CLEAR_ROOM_REQUIRED' });
      return;
    }

    const { scope } = socketPayload(payload);
    const userId = getSocketUserId(socket);
    const result = clearChatHistory(roomId, userId, scope, socket.id);
    if (result.error) {
      callback?.({ success: false, ...result });
      return;
    }

    const event = { roomId, clearedAt: result.clearedAt };
    const target = scope === 'room' ? roomId : [...getRoomInternal(roomId).users.get(userId).connectionIds];
    io.to(target).emit('chat_history_cleared', event);
    callback?.({ success: true, ...event });
  });

  socket.on('load_chat_history', ({ before, beforeId, limit }, callback) => {
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = getChatHistoryForUser(roomId, getSocketUserId(socket), { before, beforeId, limit });
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    callback?.({
      success: true,
      messages: result.messages,
      hasMore: Boolean(result.hasMore),
    });
  });

  socket.on('load_song_history', ({ limit }, callback) => {
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = getSongHistory(roomId, { limit });
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }

    callback?.({ success: true, songs: result.songs });
  });

  socket.on('report_track_duration', async (payload, callback) => {
    const { queueId, durationMs } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'report_track_duration', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const result = reportTrackDuration(
      roomId,
      getSocketUserId(socket),
      queueId,
      durationMs,
      socket.id,
    );
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }
    callback?.({ success: true, skipped: Boolean(result.skipped) });

    // 补种/缩短时长后，若时钟已越过真实尽头则立刻切歌（不必等 500ms 轮询）
    if (!result.skipped) {
      await advanceEndedRoomNow(roomId, queueId || '');
    }
  });


  socket.on('list_favorites', async (_payload, callback) => {
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
      return;
    }
    const favorites = await listFavoriteSongs(identity.userId);
    callback?.({ success: true, favorites });
  });

  socket.on('list_favorite_albums', async (_payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'list_favorite_albums', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
      return;
    }
    try {
      const albums = await listFavoriteAlbums(identity.userId);
      callback?.({ success: true, albums });
    } catch (err) {
      callback?.({ success: false, error: err.message || '加载收藏专辑失败' });
    }
  });

  socket.on('set_favorite_album', async (payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'set_favorite_album', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
      return;
    }
    const { album, favorite } = socketPayload(payload);
    const clean = sanitizeFavoriteAlbumInput(album);
    if (!clean) {
      callback?.({ success: false, error: '收藏专辑数据无效' });
      return;
    }
    const result = await setFavoriteAlbum(identity.userId, clean, Boolean(favorite));
    if (result.error) {
      callback?.({ success: false, error: result.error, ...(result.code ? { code: result.code } : {}) });
      return;
    }
    callback?.({ success: true, albums: result.albums, favorite: result.favorite, maxAlbums: result.maxAlbums });
  });

  socket.on('list_favorite_categories', async (_payload, callback) => {
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
      return;
    }
    const categories = await listFavoriteCategories(identity.userId);
    callback?.({ success: true, categories });
  });

  socket.on('create_favorite_category', async (payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'create_favorite_category', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
    const { name } = socketPayload(payload);
    const result = await createFavoriteCategory(identity.userId, name);
    callback?.(result.error ? { success: false, error: result.error } : { success: true, ...result });
  });

  socket.on('set_favorite_category', async (payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'set_favorite_category', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
    const { song, category } = socketPayload(payload);
    const clean = sanitizeFavoriteSongInput(song);
    if (!clean) return callback?.({ success: false, error: '收藏歌曲数据无效' });
    const result = await setFavoriteCategory(identity.userId, clean, category);
    callback?.(result.error ? { success: false, error: result.error } : { success: true, ...result });
  });

  socket.on('rename_favorite_category', async (payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'rename_favorite_category', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      incrementMetric('favorite_category_rename_total', { outcome: 'auth_rejected' });
      return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试', code: 'AUTH_REQUIRED' });
    }
    const { oldName, newName } = socketPayload(payload);
    if (typeof oldName !== 'string' || typeof newName !== 'string') {
      incrementMetric('favorite_category_rename_total', { outcome: 'invalid_input' });
      return callback?.({ success: false, error: '收藏分类参数无效', code: 'INVALID_FAVORITE_CATEGORY' });
    }
    const result = await renameFavoriteCategory(identity.userId, oldName, newName);
    incrementMetric('favorite_category_rename_total', { outcome: result.error ? 'failed' : 'success' });
    callback?.(result.error ? { success: false, error: result.error, code: result.code } : { success: true, ...result });
  });

  socket.on('delete_favorite_category', async (payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'delete_favorite_category', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      incrementMetric('favorite_category_delete_total', { outcome: 'auth_rejected' });
      return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试', code: 'AUTH_REQUIRED' });
    }
    const { name, keepSongs } = socketPayload(payload);
    if (typeof name !== 'string' || typeof keepSongs !== 'boolean') {
      incrementMetric('favorite_category_delete_total', { outcome: 'invalid_input' });
      return callback?.({ success: false, error: '收藏分类参数无效', code: 'INVALID_FAVORITE_CATEGORY' });
    }
    const result = await deleteFavoriteCategory(identity.userId, name, keepSongs);
    incrementMetric('favorite_category_delete_total', { outcome: result.error ? 'failed' : 'success' });
    callback?.(result.error ? { success: false, error: result.error, code: result.code } : { success: true, ...result });
  });

  socket.on('set_favorite', async (payload, callback) => {
    const { song, favorite } = socketPayload(payload);
    if (rejectRateLimited(socket, limitSocketAction, 'set_favorite', callback)) return;

    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
      return;
    }

    const clean = sanitizeFavoriteSongInput(song);
    if (!clean) {
      callback?.({ success: false, error: '收藏歌曲数据无效' });
      return;
    }

    const activeRoomId = socketToRoom.get(socket.id) || '';
    const socketAccountId = String(socket.data?.accountId || '').trim();
    if (Boolean(favorite) && clean.source === 'netease') {
      const knownCloud = await hasKnownUserCloudSongId({
        userId: identity.userId,
        accountId: socketAccountId,
        songId: clean.id,
      });
      const roomCloudOwner = activeRoomId
        ? (getRoomCloudTrackOwner(activeRoomId, clean.id) || getRoomHistoryCloudTrackOwner(activeRoomId, clean.id))
        : null;
      const ownedByActor = Boolean(roomCloudOwner && roomCloudOwner.userId === identity.userId);
      if (knownCloud || ownedByActor) {
        clean.isCloud = true;
        rememberCloudSongIdsPersistent({
          userId: identity.userId,
          accountId: socketAccountId,
          songs: [clean.id],
          merge: true,
        });
      } else if (roomCloudOwner && roomCloudOwner.userId && roomCloudOwner.userId !== identity.userId) {
        // 他人在房间内播放的云盘曲目，收藏到自己列表时不误标为自己云盘
        delete clean.isCloud;
      } else if (clean.isCloud === true) {
        const hasCred = Boolean(await resolveNeteaseCredentialForOwner({
          roomId: activeRoomId,
          userId: identity.userId,
          accountId: socketAccountId,
        }));
        if (!hasCred) delete clean.isCloud;
      }
    }

    const result = await setFavoriteSong(identity.userId, clean, Boolean(favorite));
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }
    callback?.({ success: true, favorites: result.favorites, favorite: result.favorite });

    const syncPresence = findUserRoomPresence(identity.userId);
    const syncClientIp = getClientIp(socket);
    favoritePlatformSync.schedule({
      userId: identity.userId,
      song: clean,
      favorite: result.favorite,
      metingContext: {
        userId: identity.userId,
        accountId: socketAccountId,
        userNickname: syncPresence?.userNickname || '',
        clientIp: syncClientIp,
        roomId: activeRoomId || syncPresence?.roomId || '',
        roomName: syncPresence?.roomName || '',
      },
      resolveCredential: async (platform) => {
        if (activeRoomId) {
          const room = getRoomInternal(activeRoomId);
          // 严格隔离：仅当当前操作人本人是房主时才允许读取本房绑定的音乐账号凭证
          if (room && room.creatorId === identity.userId) {
            const roomAccount = room.musicAccounts?.[platform] || null;
            const roomCookie = String(room.musicAccountSecrets?.[platform] || '').trim();
            if (roomAccount && roomCookie && roomAccount.isValid !== false) {
              return {
                source: 'room',
                roomId: room.id,
                accountId: socketAccountId,
                account: roomAccount,
                cookie: roomCookie,
              };
            }
          }
        }
        if (socketAccountId) {
          try {
            const saved = await accountMusic.getCredential(socketAccountId, platform);
            if (saved?.cookie && saved.metadata && saved.metadata.isValid !== false) {
              return {
                source: 'account',
                roomId: '',
                accountId: socketAccountId,
                account: saved.metadata,
                cookie: saved.cookie,
              };
            }
          } catch {
            // Redis 暂不可用时静默跳过，不影响 OpenMusic 本地收藏
          }
        }
        return null;
      },
      onResult: (syncResult) => {
        if (!syncResult) return;
        incrementMetric('favorite_platform_sync_total', {
          platform: syncResult.platform || 'unknown',
          outcome: syncResult.ok ? 'ok' : 'failed',
          code: syncResult.ok ? 'OK' : (syncResult.code || 'FAILED'),
        });
        if (!syncResult.ok) {
          console.warn('[Favorite Sync] 平台收藏同步失败:', {
            platform: syncResult.platform,
            like: syncResult.like,
            code: syncResult.code || '',
            error: syncResult.error || '',
          });
        }
        socket.emit('favorite_platform_sync_result', syncResult);
      },
    });

    if (result.favorite) {
      if (activeRoomId) {
        void inspectRoomFavoriteInteraction(activeRoomId, getSocketUserId(socket), clean)
          .then((interaction) => {
            if (!interaction?.matched) return;
            if (!consumeFavoritePulseCooldown(activeRoomId, interaction.actorId, interaction.songKey)) return;
            const matchedNicknames = interaction.coincidences?.nicknames || [];
            const coincidenceCount = Number(interaction.coincidences?.count) || 0;
            if (coincidenceCount > 0 && matchedNicknames.length > 0) {
              const peerText = coincidenceCount === 1
                ? matchedNicknames[0]
                : `${matchedNicknames[0]} 等 ${coincidenceCount} 人`;
              emitRoomSongPulse(activeRoomId, {
                kind: 'coincidence',
                isCurrent: interaction.isCurrent,
                queueId: interaction.queueId,
                songKey: interaction.songKey,
                songName: interaction.songName,
                actorId: interaction.actorId,
                actorNickname: interaction.actorNickname,
                matchedNicknames,
                toastText: `${interaction.actorNickname} 收藏了《${interaction.songName}》，和 ${peerText} 同频了`,
                bubbleText: `与 ${matchedNicknames[0]} 同频`,
              });
            } else {
              emitRoomSongPulse(activeRoomId, {
                kind: 'favorite',
                isCurrent: interaction.isCurrent,
                queueId: interaction.queueId,
                songKey: interaction.songKey,
                songName: interaction.songName,
                actorId: interaction.actorId,
                actorNickname: interaction.actorNickname,
                toastText: `${interaction.actorNickname} 收藏了《${interaction.songName}》`,
                bubbleText: `${interaction.actorNickname} 收藏`,
              });
            }
          })
          .catch(() => {});
      }
    }
  });

  socket.on('create_favorite_share', async (_payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'create_favorite_share', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
    const result = await createFavoriteShare(identity.userId);
    callback?.(result.error ? { success: false, error: result.error } : { success: true, ...result });
  });

  socket.on('revoke_favorite_share', async (_payload, callback) => {
    if (rejectRateLimited(socket, limitSocketAction, 'revoke_favorite_share', callback)) return;
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
    const result = await revokeFavoriteShare(identity.userId);
    callback?.(result.error ? { success: false, error: result.error } : { success: true, ...result });
  });

  socket.on('preview_favorite_share', async (payload, callback) => {
    const { code } = socketPayload(payload);
    if (rejectRateLimited(socket, limitSocketAction, 'preview_favorite_share', callback)) return;
    const shareCodeDigest = createHash('sha256').update(String(code || '').trim()).digest('hex');
    const codeRate = await distributedSocketRateLimiter.consume({
      scope: 'favorite-share-preview',
      principal: `share:${shareCodeDigest}`,
      windowMs: 60_000,
      max: 20,
    });
    if (!codeRate.allowed) {
      incrementMetric(codeRate.unavailable ? 'favorite_share_rate_limit_unavailable_total' : 'favorite_share_rate_limit_rejected_total');
      callback?.({
        success: false,
        error: codeRate.unavailable ? '服务繁忙，请稍后重试' : '分享码访问过于频繁，请稍后重试',
        code: codeRate.unavailable ? 'RATE_LIMIT_UNAVAILABLE' : 'FAVORITE_SHARE_RATE_LIMITED',
      });
      return;
    }
    const result = await previewFavoriteShare(code);
    callback?.(result.error ? { success: false, error: result.error } : { success: true, songs: result.songs, code: result.code });
  });

  socket.on('import_favorite_share', async (payload, callback) => {
    const { code, selectedIds } = socketPayload(payload);
    if (rejectRateLimited(socket, limitSocketAction, 'import_favorite_share', callback)) return;
    const shareCodeDigest = createHash('sha256').update(String(code || '').trim()).digest('hex');
    const codeRate = await distributedSocketRateLimiter.consume({
      scope: 'favorite-share-preview',
      principal: `share:${shareCodeDigest}`,
      windowMs: 60_000,
      max: 20,
    });
    if (!codeRate.allowed) {
      incrementMetric(codeRate.unavailable ? 'favorite_share_rate_limit_unavailable_total' : 'favorite_share_rate_limit_rejected_total');
      callback?.({
        success: false,
        error: codeRate.unavailable ? '服务繁忙，请稍后重试' : '分享码访问过于频繁，请稍后重试',
        code: codeRate.unavailable ? 'RATE_LIMIT_UNAVAILABLE' : 'FAVORITE_SHARE_RATE_LIMITED',
      });
      return;
    }
    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) return callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
    const result = await importFavoriteShare(identity.userId, code, selectedIds);
    callback?.(result.error ? { success: false, error: result.error } : { success: true, favorites: result.favorites, imported: result.imported, dropped: result.dropped, maxFavorites: result.maxFavorites });
  });

  socket.on('import_favorites', async (payload, callback) => {
    const { songs, sourceUserId } = socketPayload(payload);
    if (rejectRateLimited(socket, limitSocketAction, 'import_favorites', callback)) return;

    const identity = resolveIdentityFromCookies(socket.handshake?.headers?.cookie || '');
    if (!identity?.userId) {
      callback?.({ success: false, error: '会话未就绪，请刷新页面后重试' });
      return;
    }

    if (!Array.isArray(songs) || songs.length === 0 || songs.length > 1000) {
      callback?.({ success: false, error: '收藏数据格式无效' });
      return;
    }

    const cleanSongs = [];
    for (const song of songs) {
      const clean = sanitizeFavoriteSongInput(song);
      if (clean) cleanSongs.push(clean);
    }

    if (cleanSongs.length === 0) return callback?.({ success: false, error: '收藏数据格式无效' });

    const result = await importFavoriteSongs(identity.userId, cleanSongs);
    if (result.error) {
      callback?.({ success: false, error: result.error });
      return;
    }
    callback?.({
      success: true,
      favorites: result.favorites,
      imported: result.imported,
      dropped: (result.dropped || 0) + (songs.length - cleanSongs.length),
      maxFavorites: result.maxFavorites,
      // 仅作为客户端展示状态；目标身份仍由当前已验证 Cookie 决定，绝不按该字段读取数据。
      identitySame: Boolean(sourceUserId && String(sourceUserId).trim() === identity.userId),
    });
  });
  socket.on('toggle_play', (payload, callback) => {
    const { isPlaying } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'toggle_play', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const updated = setPlaying(roomId, getSocketUserId(socket), isPlaying, socket.id);
    if (!updated) {
      callback?.({ success: false, error: '房间未允许成员暂停/播放' });
      return;
    }
    emitPlaybackOnly(roomId);
    emitSystemChat(roomId, updated.systemMessage);
    callback?.({ success: true });
  });

  socket.on('seek', (payload, callback) => {
    const { time } = socketPayload(payload);
    if (rejectReadOnly(socket, callback)) return;
    if (rejectRateLimited(socket, limitSocketAction, 'seek', callback)) return;

    const roomId = socketToRoom.get(socket.id);
    if (!roomId) {
      callback?.({ success: false, error: '未加入房间' });
      return;
    }

    const updated = seekTo(roomId, getSocketUserId(socket), time, socket.id);
    if (!updated) {
      callback?.({ success: false, error: '房间未允许成员调节进度' });
      return;
    }
    emitPlaybackOnly(roomId);
    callback?.({ success: true });
  });

  socket.on('disconnect', () => {
    clearSocketListening(socket.id);
    unbindSocketAccountSession(socket.id);
    const roomId = socketToRoom.get(socket.id);
    if (!roomId) return;

    const userId = getSocketUserId(socket);
    socketToRoom.delete(socket.id);
    socketToUserId.delete(socket.id);
    if (!userId) return;

    setTimeout(() => {
      const result = removeUser(roomId, userId, socket.id, { reason: 'disconnect' });
      // 多端同用户仍在线、或房间已空：不必全房推送
      if (!result?.userRemoved || result.empty) return;
      broadcastRoomPresence(roomId);
    }, DISCONNECT_GRACE_MS);
  });
  monitorSocketAccountSession(socket);
});

const AUTO_ADVANCE_CONCURRENCY = 8;
const autoAdvanceInFlight = new Set();

async function checkAutoAdvance() {
  const candidates = [];
  for (const roomId of listRoomIds()) {
    if (autoAdvanceInFlight.has(roomId)) continue;
    const internal = getRoomInternal(roomId);
    if (!internal || internal.users.size === 0) continue;
    const needsRetry = (internal.randomLoading || internal.randomError) && !internal.current;
    const needsAdvance = Boolean(internal.isPlaying && internal.current);
    if (needsRetry || needsAdvance) candidates.push(roomId);
  }
  if (candidates.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < candidates.length) {
      const roomId = candidates[cursor++];
      if (autoAdvanceInFlight.has(roomId)) continue;
      autoAdvanceInFlight.add(roomId);
      try {
        const internal = getRoomInternal(roomId);
        if (!internal || internal.users.size === 0) continue;
        if ((internal.randomLoading || internal.randomError) && !internal.current) {
          const retried = await retryStuckRandomLoading(roomId);
          if (retried) {
            emitRoomAndPlayback(roomId, retried);
          }
          continue;
        }
        if (!internal.isPlaying || !internal.current) continue;
        const advanced = await advancePlaybackIfEnded(roomId);
        if (advanced) {
          emitRoomAndPlayback(roomId, advanced);
        }
      } catch (err) {
        console.error(`自动切歌检查失败 (${roomId}):`, err?.message || err);
      } finally {
        autoAdvanceInFlight.delete(roomId);
      }
    }
  };
  const workerCount = Math.min(AUTO_ADVANCE_CONCURRENCY, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
}

setInterval(() => {
  void checkAutoAdvance();
}, AUTO_ADVANCE_INTERVAL_MS);

registerMetingRoomResolver(getRoomInternal, (roomId, platform, failedCookie) => {
  if (!failedCookie || getRoomMusicAccountCookie(roomId, platform) !== failedCookie) return;
  const account = getRoomInternal(roomId)?.musicAccounts?.[platform];
  if (!account) return;
  patchRoomMusicAccountCache(roomId, platform, { ...account, isValid: false }, { localCookie: null });
  broadcastRoomUpdate(roomId);
});
registerCloudPlaybackCredentialResolver(resolveNeteaseCredentialForOwner);
await initRooms();
const redisMaintenance = createRedisMaintenance({ getClient: getRedisClient, isRoomKnown: roomExists });

const setupRequired = isSetupRequired();
if (!isRedisEnabled()) {
  if (setupRequired && !hasRedisEnvConfig()) {
    console.warn('🛠️ OpenMusic 尚未初始化，请访问 /setup 完成首次部署（需配置 Redis）');
  } else {
    console.error('❌ Redis 为必需依赖：未连接时无法启动。请检查 REDIS_URL / REDIS_HOST 后重试。');
    process.exit(1);
  }
} else {
  riskChallengeBus = createRiskChallengeBus({
    client: getRedisClient(), onChallenge: id => {
      const config = getRuntimeConfig();
      if (config.riskChallengeEnabled && config.turnstileEnabled) suspendAccountSocketsForHumanChallenge(id);
    },
    onSessionRevoked: sid => {
      // 吊销通道到达即清本进程该会话的包级核验缓存（键与 bind 时一致，为 sid 的 sha256）
      socketSessionVerifier.invalidateSessionKey(createHash('sha256').update(sid).digest('hex'));
      io.local.to(`account-session:${sid}`).emit('account_session_invalidated', { reason: 'session_revoked', stopReconnect: true });
      io.local.in(`account-session:${sid}`).disconnectSockets(true);
    },
    onUnavailable: () => { io.local.disconnectSockets(true); },
    onRecovered: () => { io.local.disconnectSockets(true); },
    metric: incrementMetric,
  });
  await riskChallengeBus.start();
  redisMaintenance.start();
  await initSiteAnnouncement();
  await initDonations();
  await initSiteBans();
  if (!setupRequired) {
    await initAdminCredentials();
  } else {
    console.warn('🛠️ OpenMusic 尚未初始化，请访问 /setup 完成首次部署');
  }
}

const onServerListening = () => {
  const bindHost = HOST || 'localhost';
  console.log(`🎵 OpenMusic 服务运行在 http://${bindHost}:${PORT}`);
  console.log(`📡 Meting API: ${getMetingUpstreamBases().join(', ') || '未配置'}`);
  const customMusic = getCustomMusicApiStatus();
  console.log(`🔌 自定义音源接口: ${customMusic.configured ? `${customMusic.routes.length} 条路由` : '未配置'}`);
  console.log(`💾 持久化存储: ${isRedisEnabled() ? 'Redis' : '未连接（仅安装向导）'}`);
  startMetingHealthProbe();
  void accountDeletion.resumePending();
};
if (HOST) {
  httpServer.listen(PORT, HOST, onServerListening);
} else {
  httpServer.listen(PORT, onServerListening);
}

const accountDeletionRetryTimer = setInterval(() => { void accountDeletion.resumePending(); }, 60_000);
accountDeletionRetryTimer.unref();

const LISTENING_STATS_TICK_SEC = 5;
const listeningStatsTimer = setInterval(() => {
  void sampleListeningTick((rid) => getRoomInternal(rid), LISTENING_STATS_TICK_SEC).catch((err) => {
    console.warn('[listening-stats] 采样异常:', err?.message || err);
  });
}, LISTENING_STATS_TICK_SEC * 1000);
listeningStatsTimer.unref();

let shuttingDown = false;

async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(accountDeletionRetryTimer);
  clearInterval(listeningStatsTimer);
  riskChallengeBus?.stop();
  console.log(`${signal}: 正在优雅退出，通知客户端重连并刷写房间…`);

  const forceTimer = setTimeout(() => {
    console.error('优雅退出超时，强制结束进程');
    process.exit(1);
  }, 25_000);
  forceTimer.unref?.();

  try {
    await redisMaintenance.stop();
    // 先通知发布重启，再断开连接，旧客户端可忽略新增事件继续普通重连
    try {
      io.emit('server_restarting');
      io.close();
    } catch (err) {
      console.warn('关闭 Socket.IO 失败:', err?.message || err);
    }
    await new Promise((resolve) => {
      httpServer.close(() => resolve());
    });
  } catch (err) {
    console.warn('关闭 HTTP 服务失败:', err?.message || err);
  }

  try {
    await Promise.allSettled([flushAllPendingRoomPersists(), flushListeningStats()]);
  } catch (err) {
    console.warn('刷写房间状态失败:', err?.message || err);
  }

  clearTimeout(forceTimer);
  console.log('优雅退出完成');
  process.exit(0);
}

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT');
});
process.on('unhandledRejection', (reason) => {
  incrementMetric('process_unhandled_rejection_total');
  console.error('Unhandled Promise Rejection:', reason instanceof Error ? (reason.stack || reason.message) : reason);
});
