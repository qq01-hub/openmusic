import { getAvailableSources, getLyrics, getSongUrlInfo, getTrackKey, searchSongs, unwrapQishuiAudioUrl } from '../api/music';
import {
  buildCrossSourceCacheKey,
  buildCrossSourceQueries,
  canAcceptVerifiedCandidate,
  compareLyricsFingerprint,
  durationToSeconds,
  evaluateCrossSourceCandidate,
  evaluateDurationMatch,
  extractLyricReference,
  parseTrackTitle,
  type CandidateEvaluation,
  type LyricCompareResult,
  type LyricReference,
  type ReferenceDurationInfo,
} from './crossSourceMatch';
import { prefetchQishuiLocalPlayback } from './qishuiLocalPlayback';
import { parseFiniteLoudnessNumber } from './trackLoudness';
import { shouldPrefetchCurrentSong } from './playbackPrefetchPolicy';
import { isHttpsPageContext, isProxiedMediaUrl, shouldProxyPlaybackUrl, toProxiedMediaUrl } from './mediaProxyUrl';
import { isIOS } from './audioUnlock';
import { shouldProxySongPlaybackUrl } from './roomVisualPreset';
import { stripApiSignParams } from './signedApiUrl';
import {
  getDowngradedQuality,
  getLowestQuality,
  getQualityLabel,
  getUserPlaybackQuality,
} from '../api/music/quality';
import { sanitizeQualityLabelForSource } from './playbackQualityLabel';
import {
  classifySongUrlFetchError,
  classifySongUrlFetchFailure,
  getRateLimitRetryAfterSec,
  isAuthPlaybackError,
  isBlockedPlaybackUrl,
  isRateLimitPlaybackError,
  SourceUnavailableError,
  type PlaybackErrorClass,
} from './audioPlaybackError';
import {
  isPlaybackQualityLockedToLowest,
  lockPlaybackQualityToLowest,
  resetPlaybackQualityLock,
} from './playbackQualityLock';
import { useAudioStore } from '../stores/audioStore';
import { useRoomStore } from '../stores/roomStore';
import type { MusicSource, QueueItem, RoomState, SearchResult } from '../types';
import { isMobileDevice } from './audioUnlock';
import { normalizeDurationMs } from './duration';
import { isHumanCheckPending } from './humanCheckState';
import { isSessionBootstrapLoginRequired } from './sessionBootstrap';

const MAX_URL_CACHE = 24;
const DEFAULT_PREFETCH_COUNT = 2;
// v6: 淘汰升级响度归一化前的旧播放链缓存，避免复用缺少 loudness 的历史地址。
const URL_CACHE_STORAGE_KEY = 'openmusic:song-url-cache:v6';

export type TrackLoudness = { gain?: number; peak?: number; lra?: number };

type CachedUrlEntry = {
  url: string;
  expiresAt?: number;
  qualityLabel?: string;
  crossSource?: boolean;
  crossSourceFrom?: MusicSource;
  loudness?: TrackLoudness;
  duration?: number;
};

type FetchUrlResult =
  | { ok: true; url: string; qualityLabel?: string; crossSource?: boolean; crossSourceFrom?: MusicSource; loudness?: TrackLoudness; duration?: number }
  | { ok: false; errorClass: PlaybackErrorClass; trialOnly?: boolean };

const urlCache = loadUrlCacheFromStorage();
const pendingFetches = new Map<string, Promise<FetchUrlResult>>();
// queueId 会在歌曲重新入队时变化，但同一平台歌曲 ID 的短期播放链仍可复用。
// 只放内存，不持久化，避免把签名地址长期写入 sessionStorage。
const identityUrlCache = new Map<string, { expiresAt: number; entry: CachedUrlEntry }>();
const IDENTITY_URL_CACHE_TTL_MS = 8 * 60_000;
const URL_CACHE_TTL_MS = IDENTITY_URL_CACHE_TTL_MS;

function isUrlCacheEntryExpired(entry: CachedUrlEntry | undefined, now = Date.now()): boolean {
  if (!entry) return true;
  if (!Number.isFinite(entry.expiresAt)) return true;
  return Number(entry.expiresAt) <= now;
}
const sourceErrors = new Map<string, 'unavailable' | 'trial'>();
/** 原平台无链、已用其它平台 URL 兜底成功 */
const crossSourceKeys = new Set<string>();
/** 实际取到音源的平台（网易/QQ/酷狗） */
const crossSourceFromByKey = new Map<string, MusicSource>();
type ScoredCrossSourceCandidate = {
  candidate: SearchResult;
  evaluation: CandidateEvaluation;
};

const sourceErrorListeners = new Set<() => void>();
const pendingCrossSourceFallbacks = new Map<string, Promise<CachedUrlEntry | null>>();
const crossSourceCandidateCache = new Map<string, { expiresAt: number; candidates: ScoredCrossSourceCandidate[] }>();
const CROSS_SOURCE_CACHE_TTL_MS = 10 * 60_000;
const CROSS_SOURCE_EMPTY_CACHE_TTL_MS = 60_000;
const MAX_CROSS_SOURCE_CACHE_ENTRIES = 128;
const CROSS_SOURCE_LYRIC_TIMEOUT_MS = 2200;
const CROSS_SOURCE_AUDIO_PROBE_TIMEOUT_MS = 2200;
const CROSS_SOURCE_TOTAL_BUDGET_MS = 10_500;
const MAX_CROSS_SOURCE_CANDIDATES = 5;
const MIN_URL_RATE_LIMIT_COOLDOWN_MS = 5_000;
const DEFAULT_URL_RATE_LIMIT_COOLDOWN_MS = 15_000;
const MAX_URL_RATE_LIMIT_COOLDOWN_MS = 60_000;
// 收到 429 / ACCOUNT_RATE_LIMITED 后暂停取链、降级、跨源搜索与队列预取，防止触发连环自动切歌与风控雪崩。
let urlRateLimitedUntilMs = 0;

function isUrlRateLimited(now = Date.now()): boolean {
  return now < urlRateLimitedUntilMs;
}

function noteUrlRateLimitCooldown(error: unknown): boolean {
  if (!isRateLimitPlaybackError(error)) return false;
  const retryAfterSec = getRateLimitRetryAfterSec(error);
  const cooldownMs = retryAfterSec > 0
    ? Math.min(MAX_URL_RATE_LIMIT_COOLDOWN_MS, Math.max(MIN_URL_RATE_LIMIT_COOLDOWN_MS, retryAfterSec * 1000))
    : DEFAULT_URL_RATE_LIMIT_COOLDOWN_MS;
  urlRateLimitedUntilMs = Math.max(urlRateLimitedUntilMs, Date.now() + cooldownMs);
  return true;
}

export function resetUrlRateLimitCooldown(): void {
  urlRateLimitedUntilMs = 0;
}

// 跨源只在可用于兜底的其它平台中搜索，不把汽水再次作为候选源。
const ALL_MUSIC_SOURCES: MusicSource[] = ['netease', 'tencent', 'kugou'];

function notifySourceErrors() {
  sourceErrorListeners.forEach((listener) => listener());
}

export function subscribeSourceErrors(listener: () => void) {
  sourceErrorListeners.add(listener);
  return () => {
    sourceErrorListeners.delete(listener);
  };
}

export function isTrackSourceError(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>): boolean {
  return sourceErrors.has(trackKeyOf(song));
}

export function isTrackTrialOnly(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>): boolean {
  return sourceErrors.get(trackKeyOf(song)) === 'trial';
}

export function isTrackCrossSource(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>): boolean {
  return crossSourceKeys.has(trackKeyOf(song));
}

/** 跨源取到音源的平台（网易/QQ/酷狗） */
export function getTrackCrossSourceFrom(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source'>,
): MusicSource | undefined {
  return crossSourceFromByKey.get(trackKeyOf(song));
}

function normalizeMusicSource(value: unknown): MusicSource | undefined {
  if (value === 'netease' || value === 'tencent' || value === 'kugou' || value === 'qishui') return value;
  return undefined;
}

function normalizeLoudness(value: unknown): TrackLoudness | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const result: TrackLoudness = {};
  for (const key of ['gain', 'peak', 'lra'] as const) {
    const number = parseFiniteLoudnessNumber((value as Record<string, unknown>)[key]);
    if (number !== undefined) result[key] = number;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeDuration(value: unknown): number | undefined {
  return normalizeDurationMs(value);
}

function markTrackSourceError(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>, trialOnly = false) {
  const key = trackKeyOf(song);
  const clearedCross = crossSourceKeys.delete(key);
  const clearedFrom = crossSourceFromByKey.delete(key);
  const reason = trialOnly ? 'trial' : 'unavailable';
  if (sourceErrors.get(key) === reason && !clearedCross && !clearedFrom) return;
  sourceErrors.set(key, reason);
  notifySourceErrors();
}

/** 跨源取链成功后打标（含下一曲预取；取链中途不打，一旦成功常显到离队） */
export function markTrackCrossSource(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source'>,
  from?: MusicSource,
) {
  const key = trackKeyOf(song);
  const clearedError = sourceErrors.delete(key);
  const nextFrom = normalizeMusicSource(from);
  const had = crossSourceKeys.has(key);
  const prevFrom = crossSourceFromByKey.get(key);
  if (nextFrom && prevFrom !== nextFrom) {
    crossSourceFromByKey.set(key, nextFrom);
  }
  if (had && !clearedError && (!nextFrom || prevFrom === nextFrom)) return;
  crossSourceKeys.add(key);
  notifySourceErrors();
}

/** 仅清除源异常标，不清除跨源标（跨源一旦确认应保持到曲目离队） */
export function clearTrackSourceError(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>) {
  const key = trackKeyOf(song);
  if (!sourceErrors.delete(key)) return;
  notifySourceErrors();
}

/** 原平台重新取链成功时清除旧的跨源标记，避免队列标「跨源取链」但底栏显示原平台音质 */
export function clearTrackCrossSource(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>) {
  const key = trackKeyOf(song);
  const removedCross = crossSourceKeys.delete(key);
  const removedFrom = crossSourceFromByKey.delete(key);
  if (!removedCross && !removedFrom) return;
  notifySourceErrors();
}

/** 移除已不在播放列表中的源错误/跨源标记，避免 Set 无限增长 */
export function pruneSourceErrors(activeSongs: Array<Pick<QueueItem, 'queueId' | 'id' | 'source'>>) {
  const activeKeys = new Set(activeSongs.map(trackKeyOf));
  let changed = false;
  for (const key of sourceErrors.keys()) {
    if (!activeKeys.has(key)) {
      sourceErrors.delete(key);
      changed = true;
    }
  }
  for (const key of crossSourceKeys) {
    if (!activeKeys.has(key)) {
      crossSourceKeys.delete(key);
      crossSourceFromByKey.delete(key);
      changed = true;
    }
  }
  for (const key of crossSourceFromByKey.keys()) {
    if (!activeKeys.has(key)) {
      crossSourceFromByKey.delete(key);
      changed = true;
    }
  }
  if (changed) notifySourceErrors();
}

function loadUrlCacheFromStorage(): Map<string, CachedUrlEntry> {
  try {
    const raw = sessionStorage.getItem(URL_CACHE_STORAGE_KEY);
    if (!raw) return new Map();
    const obj = JSON.parse(raw) as Record<string, CachedUrlEntry | string>;
    const map = new Map<string, CachedUrlEntry>();
    const now = Date.now();
    for (const [key, value] of Object.entries(obj)) {
      if (value && typeof value === 'object' && typeof value.url === 'string') {
        if (!Number.isFinite(value.expiresAt) || Number(value.expiresAt) <= now) continue;
        map.set(key, {
          url: value.url,
          expiresAt: Number(value.expiresAt),
          qualityLabel: typeof value.qualityLabel === 'string' ? value.qualityLabel : undefined,
          crossSource: Boolean(value.crossSource),
          crossSourceFrom: normalizeMusicSource(value.crossSourceFrom),
          loudness: normalizeLoudness(value.loudness),
          duration: normalizeDuration(value.duration),
        });
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function persistUrlCacheToStorage() {
  try {
    const now = Date.now();
    const entries = [...urlCache.entries()]
      .filter(([, entry]) => !isUrlCacheEntryExpired(entry, now))
      .slice(-MAX_URL_CACHE);
    sessionStorage.setItem(URL_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // sessionStorage may be unavailable.
  }
}

function publishActualQuality(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source'>,
  qualityLabel?: string,
  actualSource?: MusicSource,
) {
  const source = normalizeMusicSource(actualSource);
  const label = sanitizeQualityLabelForSource(qualityLabel, source);
  // 无音质时仍允许写入实际平台：跨源取链可能没有 quality，但底栏来源必须跟真实取链平台一致。
  if (!label && !source) return;
  useAudioStore.getState().setActualMedia(trackKeyOf(song), { qualityLabel: label, source });
}

function trackKeyOf(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>) {
  return getTrackKey(song);
}

function songSourceOf(song: Pick<QueueItem, 'source'>): MusicSource {
  return song.source || 'netease';
}

function withSoftTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      timer = null;
      resolve(fallback);
    }, timeoutMs);
    promise.then(
      (value) => {
        if (timer !== null) clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (timer !== null) clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

async function fetchLyricReferenceWithTimeout(
  song: Pick<QueueItem, 'id' | 'source' | 'name'> & Partial<Pick<QueueItem, 'artist' | 'album' | 'lrc'>>,
  timeoutMs = CROSS_SOURCE_LYRIC_TIMEOUT_MS,
): Promise<LyricReference | null> {
  const lrc = await withSoftTimeout(
    getLyrics({
      id: song.id,
      source: song.source || 'netease',
      name: song.name,
      artist: song.artist,
      album: song.album,
      lrc: song.lrc,
    }),
    timeoutMs,
    '',
  );
  return extractLyricReference(lrc);
}

/**
 * 仅拉取音频文件头元数据以确认真实时长（拦截接口未返回时长或返回 30s/60s 试听的误匹配）。
 * 探测超时或网络异常返回 null，不因慢网误杀合法候选；探测结束后立即释放媒体句柄。
 */
function probeAudioDurationSec(url: string, timeoutMs = CROSS_SOURCE_AUDIO_PROBE_TIMEOUT_MS): Promise<number | null> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined' || !url) {
    return Promise.resolve(null);
  }
  return new Promise<number | null>((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.muted = true;
    let settled = false;

    const cleanup = (result: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeEventListener('loadedmetadata', onMetadata);
      audio.removeEventListener('durationchange', onMetadata);
      audio.removeEventListener('error', onError);
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // ignore cleanup error
      }
      resolve(result);
    };

    const onMetadata = () => {
      const duration = Number(audio.duration);
      if (Number.isFinite(duration) && duration > 0) {
        cleanup(duration);
      }
    };

    const onError = () => cleanup(null);

    const timer = window.setTimeout(() => cleanup(null), timeoutMs);
    audio.addEventListener('loadedmetadata', onMetadata);
    audio.addEventListener('durationchange', onMetadata);
    audio.addEventListener('error', onError);
    try {
      audio.src = url;
      audio.load();
    } catch {
      cleanup(null);
    }
  });
}

function rankCrossSourceCandidates(
  song: QueueItem,
  rawCandidates: SearchResult[],
  referenceOverride?: Partial<ReferenceDurationInfo>,
): ScoredCrossSourceCandidate[] {
  const bestByKey = new Map<string, ScoredCrossSourceCandidate>();
  for (const candidate of rawCandidates) {
    const evaluation = evaluateCrossSourceCandidate(song, candidate, referenceOverride);
    if (!evaluation.accepted) continue;
    const candidateKey = `${candidate.source}:${candidate.id}`;
    const prev = bestByKey.get(candidateKey);
    if (!prev || evaluation.score > prev.evaluation.score) {
      bestByKey.set(candidateKey, { candidate, evaluation });
    }
  }
  return [...bestByKey.values()]
    .sort((a, b) => (
      Number(a.evaluation.requiresStrictVerify) - Number(b.evaluation.requiresStrictVerify)
      || b.evaluation.score - a.evaluation.score
    ))
    .slice(0, MAX_CROSS_SOURCE_CANDIDATES);
}

async function findCrossSourceCandidates(song: QueueItem): Promise<ScoredCrossSourceCandidate[]> {
  const enabledSources = await getEnabledCrossSourceIds();
  const sources = ALL_MUSIC_SOURCES.filter((source) => source !== songSourceOf(song) && enabledSources.has(source));
  if (sources.length === 0) return [];

  const cacheKey = buildCrossSourceCacheKey(song, enabledSources);
  const cached = crossSourceCandidateCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.candidates;
  if (cached) crossSourceCandidateCache.delete(cacheKey);

  const queries = buildCrossSourceQueries(song);
  // 第一轮：用「干净歌名 + 主歌手」精准召回，防止热门同名翻唱/伴奏淹没原唱
  const firstBatches = await Promise.allSettled(
    sources.map((source) => searchSongs(source, queries.primaryQuery)),
  );
  const collected: SearchResult[] = [];
  const sourcesNeedingFallback: MusicSource[] = [];

  for (let i = 0; i < sources.length; i += 1) {
    const source = sources[i];
    const batch = firstBatches[i];
    if (batch.status === 'rejected' && noteUrlRateLimitCooldown(batch.reason)) {
      return [];
    }
    const list = batch.status === 'fulfilled' ? batch.value : [];
    collected.push(...list);
    const hasReliableHit = list.some((candidate) => {
      const ev = evaluateCrossSourceCandidate(song, candidate);
      return ev.accepted && !ev.requiresStrictVerify;
    });
    if (!hasReliableHit && queries.fallbackQuery) {
      sourcesNeedingFallback.push(source);
    }
  }

  // 第二轮：仅对第一轮未命中可靠候选的平台补搜干净歌名（兼容中英文歌手译名差异）
  if (sourcesNeedingFallback.length > 0 && queries.fallbackQuery) {
    const secondBatches = await Promise.allSettled(
      sourcesNeedingFallback.map((source) => searchSongs(source, queries.fallbackQuery!)),
    );
    for (const batch of secondBatches) {
      if (batch.status === 'fulfilled') {
        collected.push(...batch.value);
      }
    }
  }

  const candidates = rankCrossSourceCandidates(song, collected);
  const ttlMs = candidates.length > 0 ? CROSS_SOURCE_CACHE_TTL_MS : CROSS_SOURCE_EMPTY_CACHE_TTL_MS;
  crossSourceCandidateCache.set(cacheKey, {
    expiresAt: Date.now() + ttlMs,
    candidates,
  });
  while (crossSourceCandidateCache.size > MAX_CROSS_SOURCE_CACHE_ENTRIES) {
    const oldest = crossSourceCandidateCache.keys().next().value;
    if (!oldest) break;
    crossSourceCandidateCache.delete(oldest);
  }
  return candidates;
}

async function getEnabledCrossSourceIds(): Promise<Set<MusicSource>> {
  try {
    const sources = await getAvailableSources();
    const enabled = new Set<MusicSource>(
      sources
        .filter((source) => source.supportsSearch)
        .map((source) => source.id)
        .filter((source): source is MusicSource => ALL_MUSIC_SOURCES.includes(source)),
    );
    // 网易和 QQ 是服务端始终启用的平台；接口异常时仍保留这两个安全候选，
    // 不把未启用的酷狗或汽水加入跨源搜索。
    if (enabled.size > 0) return enabled;
  } catch {
    // fall through to the built-in always-on sources
  }
  return new Set<MusicSource>(['netease', 'tencent']);
}

async function fetchCrossSourceFallback(song: QueueItem): Promise<CachedUrlEntry | null> {
  if (isHumanCheckPending() || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return null;
  const key = trackKeyOf(song);
  const pending = pendingCrossSourceFallbacks.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const deadlineAt = Date.now() + CROSS_SOURCE_TOTAL_BUDGET_MS;
    const exactWantedDurationSec = durationToSeconds(song.duration);
    const isWantedLive = parseTrackTitle(song.name, song.album).variantFlags.has('live');

    // 原曲缺少时长时提前与搜索并发拉取原曲歌词，以歌词末行时间作为音频时长下界；
    // 原曲有时长时按需懒加载，避免五维全中的快速通道多发一次歌词请求。
    let origLyricPromise: Promise<LyricReference | null> | null = exactWantedDurationSec
      ? null
      : fetchLyricReferenceWithTimeout(song);
    const getOrigLyricRef = (): Promise<LyricReference | null> => {
      if (!origLyricPromise) {
        origLyricPromise = fetchLyricReferenceWithTimeout(song);
      }
      return origLyricPromise;
    };

    const scoredCandidates = await findCrossSourceCandidates(song);
    if (scoredCandidates.length === 0) return null;

    let cachedOrigLyricRef: LyricReference | null | undefined;
    if (!exactWantedDurationSec) {
      cachedOrigLyricRef = await getOrigLyricRef();
    }

    const buildRefDuration = (lyricRef: LyricReference | null | undefined): ReferenceDurationInfo => ({
      exactSec: exactWantedDurationSec,
      lyricMinSec: lyricRef?.lastLineTimeSec ?? null,
      lyricEstimatedSec: lyricRef?.estimatedDurationSec ?? null,
    });

    const seen = new Set<string>();
    for (const { candidate, evaluation } of scoredCandidates) {
      if (isHumanCheckPending() || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return null;
      if (Date.now() >= deadlineAt) break;

      const candidateKey = `${candidate.source}:${candidate.id}`;
      if (seen.has(candidateKey)) continue;
      seen.add(candidateKey);

      try {
        let refDuration = buildRefDuration(cachedOrigLyricRef);
        const searchDurationSec = durationToSeconds(candidate.duration);

        // 若原曲元数据无时长但原曲歌词提供了末行下界，先用下界二次过滤搜索时长
        if (!exactWantedDurationSec && refDuration.lyricMinSec && searchDurationSec) {
          const preCheck = evaluateDurationMatch(refDuration, searchDurationSec, { isLive: isWantedLive });
          if (!preCheck.compatible) continue;
        }

        // Step A：非快速通道候选在取链前做歌词指纹交叉核验，直接拦截同名不同歌 / 异语种 / 隐藏伴奏
        let lyricCompare: LyricCompareResult = { status: 'inconclusive', overlap: 0, dice: 0 };
        if (evaluation.needsLyricVerify || evaluation.requiresStrictVerify) {
          const remainingMs = Math.max(800, Math.min(CROSS_SOURCE_LYRIC_TIMEOUT_MS, deadlineAt - Date.now()));
          const [origRef, candRef] = await Promise.all([
            cachedOrigLyricRef !== undefined ? Promise.resolve(cachedOrigLyricRef) : getOrigLyricRef(),
            fetchLyricReferenceWithTimeout(candidate, remainingMs),
          ]);
          cachedOrigLyricRef = origRef;
          refDuration = buildRefDuration(origRef);
          lyricCompare = compareLyricsFingerprint(origRef, candRef);
          if (lyricCompare.status === 'mismatch' || lyricCompare.status === 'instrumental_mismatch') {
            continue;
          }
          if (evaluation.requiresStrictVerify && lyricCompare.status !== 'match' && evaluation.albumMatch !== 'exact') {
            continue;
          }
          // 拿到原曲歌词后，若原曲原本无时长且候选有搜索时长，补做一次时长下界核验
          if (!exactWantedDurationSec && refDuration.lyricMinSec && searchDurationSec) {
            const lyricDurationCheck = evaluateDurationMatch(refDuration, searchDurationSec, { isLive: isWantedLive });
            if (!lyricDurationCheck.compatible) continue;
          }
        }

        // Step B：取播放链（不传 candidate.duration，避免纯文本/302 响应把搜索时长伪装成实测音频时长）
        const quality = getLowestQuality(candidate.source) ?? getUserPlaybackQuality(candidate.source);
        const info = await getSongUrlInfo({
          id: candidate.id,
          source: candidate.source,
          url: candidate.url,
        }, quality);
        if (!info.url || isBlockedPlaybackUrl(info.url)) continue;

        // Step C：取链后二次时长与试听截断硬核验；若取链接口未返回时长且原曲有参考时长，探测音频文件头真实时长
        const urlDurationSec = durationToSeconds(info.duration);
        let probedDurationSec: number | null = null;
        let finalDurationSec = urlDurationSec;

        if (!finalDurationSec && (refDuration.exactSec || (refDuration.lyricMinSec && refDuration.lyricMinSec >= 25))) {
          const probeBudget = Math.min(CROSS_SOURCE_AUDIO_PROBE_TIMEOUT_MS, deadlineAt - Date.now());
          if (probeBudget >= 600) {
            probedDurationSec = await probeAudioDurationSec(info.url, probeBudget);
            if (probedDurationSec) finalDurationSec = probedDurationSec;
          }
        }

        const effectiveDurationSec = finalDurationSec ?? searchDurationSec;
        const finalDurationCheck = evaluateDurationMatch(refDuration, effectiveDurationSec, {
          isLive: isWantedLive,
        });
        const decision = canAcceptVerifiedCandidate(evaluation, lyricCompare, finalDurationCheck);
        if (!decision.accepted) continue;

        const resolvedDurationMs = normalizeDuration(info.duration)
          ?? (probedDurationSec ? Math.round(probedDurationSec * 1000) : undefined)
          ?? normalizeDuration(candidate.duration);

        const from = normalizeMusicSource(candidate.source);
        const resolvedQualityLabel = sanitizeQualityLabelForSource(info.qualityLabel, from)
          || (quality && from ? getQualityLabel(quality, from) : undefined);
        const entry: CachedUrlEntry = {
          url: info.url,
          expiresAt: Date.now() + URL_CACHE_TTL_MS,
          qualityLabel: resolvedQualityLabel,
          crossSource: true,
          crossSourceFrom: from,
          loudness: info.loudness,
          duration: resolvedDurationMs,
        };
        const effectiveQuality = getEffectivePlaybackQuality(song);
        const identityPrefix = `${songSourceOf(song)}:${song.id}:`;
        for (const cachedIdentityKey of [...identityUrlCache.keys()]) {
          if (cachedIdentityKey.startsWith(identityPrefix)) {
            identityUrlCache.delete(cachedIdentityKey);
          }
        }
        urlCache.set(urlCacheKey(song, effectiveQuality), entry);
        urlCache.set(trackKeyOf(song), entry);
        identityUrlCache.set(identityUrlCacheKey(song, effectiveQuality), {
          expiresAt: Date.now() + IDENTITY_URL_CACHE_TTL_MS,
          entry,
        });
        trimUrlCache();
        // 取链成功即打标（含下一曲预取）；中途未拿到 URL 前不会走到这里
        markTrackCrossSource(song, from);
        publishActualQuality(song, resolvedQualityLabel, from);
        return entry;
      } catch (error) {
        if (noteUrlRateLimitCooldown(error)) return null;
        if (isAuthPlaybackError(error) || isSessionBootstrapLoginRequired()) return null;
        // 当前候选不可播放时继续尝试下一平台/版本
      }
    }
    return null;
  })().finally(() => pendingCrossSourceFallbacks.delete(key));

  pendingCrossSourceFallbacks.set(key, promise);
  return promise;
}

function getEffectivePlaybackQuality(song: Pick<QueueItem, 'id' | 'source'>): string | undefined {
  const source = songSourceOf(song);
  if (isPlaybackQualityLockedToLowest()) {
    return getLowestQuality(source) ?? getUserPlaybackQuality(source);
  }
  return getUserPlaybackQuality(source);
}

function songLikelyNeedsPlaybackProxy(song: Pick<QueueItem, 'source' | 'url'>): boolean {
  // 汽水始终本地解密，缓存键不要跟沉浸模式 proxy 标签绑在一起
  if (songSourceOf(song) === 'qishui') return false;
  if (shouldProxySongPlaybackUrl()) return true;
  if (isIOS() && songSourceOf(song) === 'kugou') return true;
  if (!isHttpsPageContext()) return false;
  // 酷狗播放链多为 http://，HTTPS 站点必须走 media-proxy（不可升 https）
  if (songSourceOf(song) === 'kugou') return true;
  return Boolean(song.url?.trim().startsWith('http://'));
}

function urlCacheKey(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
  quality?: string,
) {
  const effective = quality ?? getEffectivePlaybackQuality(song);
  const proxyTag = songLikelyNeedsPlaybackProxy(song) ? 'proxy' : 'direct';
  return `${trackKeyOf(song)}:${effective || 'default'}:${proxyTag}`;
}

function identityUrlCacheKey(
  song: Pick<QueueItem, 'id' | 'source' | 'url'>,
  quality?: string,
) {
  const effective = quality ?? getEffectivePlaybackQuality(song);
  const proxyTag = songLikelyNeedsPlaybackProxy(song) ? 'proxy' : 'direct';
  return `${songSourceOf(song)}:${song.id}:${effective || 'default'}:${proxyTag}`;
}

export function clearSongUrlCache() {
  urlCache.clear();
  identityUrlCache.clear();
  pendingFetches.clear();
  urlRateLimitedUntilMs = 0;
  resetPlaybackQualityLock();
  try {
    sessionStorage.removeItem(URL_CACHE_STORAGE_KEY);
  } catch {
    // sessionStorage may be unavailable.
  }
}

/** 清除指定曲目的全部 URL 缓存（含 proxy/direct、各音质档） */
export function invalidateTrackUrlCache(song: Pick<QueueItem, 'queueId' | 'id' | 'source'>) {
  const prefix = trackKeyOf(song);
  const identityPrefix = `${songSourceOf(song)}:${song.id}:`;
  let changed = false;

  for (const key of [...urlCache.keys()]) {
    if (key === prefix || key.startsWith(`${prefix}:`)) {
      urlCache.delete(key);
      changed = true;
    }
  }

  for (const key of [...identityUrlCache.keys()]) {
    if (key.startsWith(identityPrefix)) identityUrlCache.delete(key);
  }
  for (const key of [...pendingFetches.keys()]) {
    if (key === prefix || key.startsWith(`${prefix}:`) || key.startsWith(identityPrefix)) {
      pendingFetches.delete(key);
    }
  }
  if (changed) {
    persistUrlCacheToStorage();
  }
}

/** 切换音质时保留当前已加载曲目，仅让未加载歌曲按新音质重新取链 */
export function invalidateUnloadedSongUrlCache(keepTrackKey?: string | null) {
  const keepKey = keepTrackKey?.trim() || null;

  for (const key of [...urlCache.keys()]) {
    if (keepKey && (key === keepKey || key.startsWith(`${keepKey}:`))) continue;
    urlCache.delete(key);
  }

  pendingFetches.clear();
  identityUrlCache.clear();
  resetPlaybackQualityLock();
  persistUrlCacheToStorage();
}

function trimUrlCache() {
  const now = Date.now();
  for (const [key, entry] of urlCache.entries()) {
    if (isUrlCacheEntryExpired(entry, now)) urlCache.delete(key);
  }
  while (urlCache.size > MAX_URL_CACHE) {
    const oldest = urlCache.keys().next().value;
    if (!oldest) break;
    urlCache.delete(oldest);
  }
  persistUrlCacheToStorage();
}

async function fetchSongUrlOnce(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
  quality: string | undefined,
  options: { refresh?: boolean } = {},
): Promise<FetchUrlResult> {
  if (isHumanCheckPending()) return { ok: false, errorClass: 'auth' };
  if (isSessionBootstrapLoginRequired()) return { ok: false, errorClass: 'auth' };
  if (isUrlRateLimited()) return { ok: false, errorClass: 'temporary' };
  const key = urlCacheKey(song, quality);
  const identityKey = identityUrlCacheKey(song, quality);
  if (options.refresh) {
    urlCache.delete(key);
  } else {
    const shared = identityUrlCache.get(identityKey);
    if (shared) {
      if (shared.expiresAt > Date.now() && !isBlockedPlaybackUrl(shared.entry.url)) {
        return {
          ok: true,
          url: shared.entry.url,
          qualityLabel: shared.entry.qualityLabel,
          crossSource: Boolean(shared.entry.crossSource),
          crossSourceFrom: normalizeMusicSource(shared.entry.crossSourceFrom),
          loudness: shared.entry.loudness,
          duration: shared.entry.duration,
        };
      }
      identityUrlCache.delete(identityKey);
    }
    const cached = urlCache.get(key);
    if (cached) {
      if (isUrlCacheEntryExpired(cached)) {
        urlCache.delete(key);
        persistUrlCacheToStorage();
      } else {
        // 旧缓存可能仍是汽水的 /audio/qishui 包装地址；带 auth 的地址必须保留，
        // 由 Meting 解密后再交给浏览器播放。
        const unwrappedCachedUrl = songSourceOf(song) === 'qishui'
          ? unwrapQishuiAudioUrl('qishui', cached.url)
          : cached.url;
        if (unwrappedCachedUrl !== cached.url) {
          cached.url = unwrappedCachedUrl;
          urlCache.set(key, cached);
          persistUrlCacheToStorage();
        }
        // 历史缓存里的网易 outer/url 假直链不可播，丢弃后重新取链
        if (/music\.163\.com\/song\/media\/outer\/url/i.test(cached.url)) {
          urlCache.delete(key);
          persistUrlCacheToStorage();
        } else if (isBlockedPlaybackUrl(cached.url)) {
          urlCache.delete(key);
          persistUrlCacheToStorage();
        } else {
          return {
            ok: true,
            url: cached.url,
            qualityLabel: cached.qualityLabel,
            crossSource: Boolean(cached.crossSource),
            crossSourceFrom: normalizeMusicSource(cached.crossSourceFrom),
            loudness: cached.loudness,
            duration: cached.duration,
          };
        }
      }
    }
  }

  const pendingKey = options.refresh ? `${key}:refresh` : identityKey;
  const pending = pendingFetches.get(pendingKey);
  if (pending) return pending;

  const promise = (async (): Promise<FetchUrlResult> => {
    try {
      let url: string | null = null;
      let qualityLabel: string | undefined;
      let loudness: TrackLoudness | undefined;
      let duration: number | undefined;
      try {
        const info = await getSongUrlInfo({
          id: song.id,
          source: songSourceOf(song),
          url: options.refresh ? undefined : song.url,
        }, quality);
        url = info.url;
        qualityLabel = info.qualityLabel;
        loudness = info.loudness;
        duration = info.duration;
      } catch (error) {
        noteUrlRateLimitCooldown(error);
        return {
          ok: false,
          errorClass: classifySongUrlFetchError(error),
          trialOnly: error instanceof SourceUnavailableError && error.trialOnly,
        };
      }

      if (!url || isBlockedPlaybackUrl(url)) {
        return { ok: false, errorClass: classifySongUrlFetchFailure(url) };
      }

      const entry: CachedUrlEntry = { url, expiresAt: Date.now() + URL_CACHE_TTL_MS, qualityLabel, loudness, duration };
      urlCache.set(key, entry);
      identityUrlCache.set(identityKey, {
        expiresAt: Date.now() + IDENTITY_URL_CACHE_TTL_MS,
        entry,
      });
      while (identityUrlCache.size > MAX_URL_CACHE) {
        const oldest = identityUrlCache.keys().next().value;
        if (!oldest) break;
        identityUrlCache.delete(oldest);
      }
      trimUrlCache();
      return { ok: true, url, qualityLabel, loudness, duration };
    } finally {
      pendingFetches.delete(pendingKey);
    }
  })();

  pendingFetches.set(pendingKey, promise);
  return promise;
}

async function tryLowestQualityFetch(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
): Promise<FetchUrlResult> {
  const source = songSourceOf(song);
  const lowest = getLowestQuality(source);
  if (!lowest) return { ok: false, errorClass: 'service' };

  lockPlaybackQualityToLowest();
  return fetchSongUrlOnce(song, lowest, { refresh: true });
}

async function fetchSongUrl(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
  options: { refresh?: boolean; allowQualityDowngrade?: boolean } = {},
): Promise<CachedUrlEntry | null> {
  if (isHumanCheckPending() || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return null;
  const source = songSourceOf(song);
  const quality = getEffectivePlaybackQuality(song);
  const lowest = getLowestQuality(source);
  const alreadyAtLowest = Boolean(lowest && quality === lowest);
  const allowQualityDowngrade = options.allowQualityDowngrade !== false;

  // 汽水一旦成功切到其它已启用平台，就锁定跨源链，避免后续刷新再次请求汽水。
  const cachedEntry = getValidCachedUrlEntry(song, quality);
  const qishuiLockedToCrossSource = source === 'qishui'
    && (isTrackCrossSource(song) || Boolean(cachedEntry?.crossSource));
  if (qishuiLockedToCrossSource) {
    if (cachedEntry && !isBlockedPlaybackUrl(cachedEntry.url)) {
      return cachedEntry;
    }
    const crossSourceEntry = await fetchCrossSourceFallback(song as QueueItem);
    if (crossSourceEntry) return crossSourceEntry;
    markTrackSourceError(song);
    return null;
  }

  const first = await fetchSongUrlOnce(song, quality, options);
  if (first.ok) {
    clearTrackSourceError(song);
    // 命中跨源缓存时补打标，原平台取链成功时清除旧跨源标，确保队列与底栏来源一致
    if (first.crossSource) markTrackCrossSource(song, first.crossSourceFrom);
    else clearTrackCrossSource(song);
    publishActualQuality(song, first.qualityLabel, first.crossSource ? first.crossSourceFrom : songSourceOf(song));
    return {
      url: first.url,
      qualityLabel: first.qualityLabel,
      crossSource: Boolean(first.crossSource),
      crossSourceFrom: first.crossSourceFrom,
      loudness: first.loudness,
      duration: first.duration,
    };
  }

  if (first.errorClass === 'auth' || first.errorClass === 'temporary') {
    return null;
  }

  // 播放取链可降档；预取不做降档（避免 lockPlaybackQualityToLowest 影响全屋）
  let trialOnly = first.trialOnly;
  if (allowQualityDowngrade && source !== 'qishui' && !alreadyAtLowest) {
    // 单曲试听可能只需更低的会员档位，不应锁定后续曲目的音质
    const fallback = trialOnly && lowest
      ? await fetchSongUrlOnce(song, lowest, { refresh: true })
      : await tryLowestQualityFetch(song);
    if (!fallback.ok && fallback.trialOnly) trialOnly = true;
    if (!fallback.ok && (fallback.errorClass === 'auth' || fallback.errorClass === 'temporary')) return null;
    if (fallback.ok) {
      clearTrackSourceError(song);
      if (fallback.crossSource) markTrackCrossSource(song, fallback.crossSourceFrom);
      else clearTrackCrossSource(song);
      publishActualQuality(song, fallback.qualityLabel, fallback.crossSource ? fallback.crossSourceFrom : songSourceOf(song));
      return {
        url: fallback.url,
        qualityLabel: fallback.qualityLabel,
        crossSource: Boolean(fallback.crossSource),
        crossSourceFrom: fallback.crossSourceFrom,
        loudness: fallback.loudness,
        duration: fallback.duration,
      };
    }
  }

  if (isHumanCheckPending() || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return null;
  const crossSourceEntry = await fetchCrossSourceFallback(song as QueueItem);
  if (crossSourceEntry) return crossSourceEntry;
  if (isHumanCheckPending() || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return null;

  // 跨源也失败：打「将跳过」异常标；轮到播放时主控直接 source_error 切歌
  markTrackSourceError(song, trialOnly);
  return null;
}

/** B 类服务错误：按音质阶梯逐级向下尝试（如 hires → lossless → exhigh → standard），仅针对当前单曲，不锁死全局 standard */
export async function fetchServiceFallbackEntry(
  song: QueueItem,
  options: { lockGlobalLowest?: boolean } = {},
): Promise<CachedUrlEntry | null> {
  if (isHumanCheckPending() || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return null;
  const source = songSourceOf(song);
  const quality = getEffectivePlaybackQuality(song);
  const lowest = getLowestQuality(source);

  // 汽水只提供 PC 完整流，当前地址播放失败后直接走跨源，
  // 不再重复请求汽水的低音质或试听地址。
  if (source === 'qishui') {
    return await fetchCrossSourceFallback(song);
  }

  if (lowest && quality === lowest) {
    // 当前平台最低音质仍触发播放错误时，刷新同一地址意义不大，直接切换平台。
    return await fetchCrossSourceFallback(song);
  }

  if (options.lockGlobalLowest) {
    const fallback = await tryLowestQualityFetch(song);
    if (!fallback.ok && (fallback.errorClass === 'auth' || fallback.errorClass === 'temporary')) return null;
    if (fallback.ok) {
      if (fallback.crossSource) markTrackCrossSource(song, fallback.crossSourceFrom);
      else clearTrackCrossSource(song);
      publishActualQuality(song, fallback.qualityLabel, fallback.crossSource ? fallback.crossSourceFrom : songSourceOf(song));
      return {
        url: fallback.url,
        qualityLabel: fallback.qualityLabel,
        crossSource: Boolean(fallback.crossSource),
        crossSourceFrom: fallback.crossSourceFrom,
        loudness: fallback.loudness,
        duration: fallback.duration,
      };
    }
    return await fetchCrossSourceFallback(song);
  }

  let candidateQuality = quality ? getDowngradedQuality(source, quality) : lowest;
  while (candidateQuality) {
    const step = await fetchSongUrlOnce(song, candidateQuality, { refresh: true });
    if (!step.ok && (step.errorClass === 'auth' || step.errorClass === 'temporary')) return null;
    if (step.ok && step.url) {
      const entry: CachedUrlEntry = {
        url: step.url,
        expiresAt: Date.now() + URL_CACHE_TTL_MS,
        qualityLabel: step.qualityLabel,
        loudness: step.loudness,
        duration: step.duration,
      };
      urlCache.set(urlCacheKey(song, quality), entry);
      urlCache.set(trackKeyOf(song), entry);
      trimUrlCache();
      clearTrackCrossSource(song);
      publishActualQuality(song, step.qualityLabel, songSourceOf(song));
      return entry;
    }
    candidateQuality = getDowngradedQuality(source, candidateQuality);
  }

  return await fetchCrossSourceFallback(song);
}

export async function fetchServiceFallbackUrl(
  song: QueueItem,
  options: { lockGlobalLowest?: boolean } = {},
): Promise<string | null> {
  return (await fetchServiceFallbackEntry(song, options))?.url || null;
}

export function rememberSongUrl(
  trackKey: string,
  url: string,
  qualityLabel?: string,
  crossSource?: boolean,
  crossSourceFrom?: MusicSource,
  loudness?: TrackLoudness,
  duration?: number,
) {
  const existing = urlCache.get(trackKey);
  const nextCrossSource = crossSource !== undefined ? Boolean(crossSource) : Boolean(existing?.crossSource);
  const nextFrom = nextCrossSource
    ? (normalizeMusicSource(crossSourceFrom) || existing?.crossSourceFrom)
    : undefined;
  const platformChanged = Boolean(
    existing
    && (Boolean(existing.crossSource) !== nextCrossSource || existing.crossSourceFrom !== nextFrom),
  );
  const nextQuality = sanitizeQualityLabelForSource(qualityLabel, nextFrom)
    || (platformChanged ? undefined : sanitizeQualityLabelForSource(existing?.qualityLabel, nextFrom) || undefined);
  const nextEntry: CachedUrlEntry = {
    url,
    expiresAt: Date.now() + URL_CACHE_TTL_MS,
    qualityLabel: nextQuality,
    crossSource: nextCrossSource || undefined,
    crossSourceFrom: nextFrom,
    loudness: loudness || existing?.loudness,
    duration: normalizeDuration(duration) || existing?.duration,
  };
  for (const cachedKey of [...urlCache.keys()]) {
    if (cachedKey.startsWith(`${trackKey}:`)) {
      urlCache.set(cachedKey, nextEntry);
    }
  }
  urlCache.set(trackKey, nextEntry);
  trimUrlCache();
}

/** 统一读取并校验未过期的播放地址缓存（优先匹配指定音质键，过期顺带清理后再回退曲目主键） */
function getValidCachedUrlEntry(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
  quality: ReturnType<typeof getEffectivePlaybackQuality> = getEffectivePlaybackQuality(song),
): CachedUrlEntry | undefined {
  const qualityKey = urlCacheKey(song, quality);
  const byQuality = urlCache.get(qualityKey);
  if (byQuality) {
    if (!isUrlCacheEntryExpired(byQuality)) return byQuality;
    urlCache.delete(qualityKey);
  }
  const baseKey = trackKeyOf(song);
  const byTrack = urlCache.get(baseKey);
  if (byTrack) {
    if (!isUrlCacheEntryExpired(byTrack)) return byTrack;
    urlCache.delete(baseKey);
  }
  return undefined;
}

/** 缓存中该曲是否为跨源链 */
export function isCachedUrlCrossSource(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
): boolean {
  const cached = getValidCachedUrlEntry(song);
  return Boolean(cached?.crossSource);
}

export function getCachedUrlCrossSourceFrom(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
): MusicSource | undefined {
  const cached = getValidCachedUrlEntry(song);
  return normalizeMusicSource(cached?.crossSourceFrom) || getTrackCrossSourceFrom(song);
}

/**
 * 注入房间分享的当前曲播放地址，避免新进房成员重复打上游取链。
 * url 应已去掉本机 API 签名参数；播放前仍会 refreshSignedApiUrl。
 */
export function seedSharedSongUrl(
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>,
  entry: { url: string; qualityLabel?: string; crossSource?: boolean; crossSourceFrom?: MusicSource; loudness?: TrackLoudness; duration?: number },
) {
  const raw = unwrapQishuiAudioUrl(songSourceOf(song), String(entry.url || '').trim());
  if (!raw || isBlockedPlaybackUrl(raw)) return false;

  const stripped = stripApiSignParams(raw);
  if (!stripped) return false;

  const effectiveQuality = getEffectivePlaybackQuality(song);
  const crossSource = Boolean(entry.crossSource);
  const crossSourceFrom = crossSource ? normalizeMusicSource(entry.crossSourceFrom) : undefined;
  // 本机已经完成跨源兜底，或已拥有本曲有效本地播放链时，禁止被房间周期性 playback_state / 其他成员共享链回写覆盖
  if (isTrackCrossSource(song) && !crossSource) {
    return false;
  }
  const existing = getValidCachedUrlEntry(song, effectiveQuality);
  if (existing && !isBlockedPlaybackUrl(existing.url)) {
    return false;
  }

  const effectiveSource = crossSource ? (crossSourceFrom || songSourceOf(song)) : songSourceOf(song);
  const qualityLabel = sanitizeQualityLabelForSource(entry.qualityLabel, crossSource ? crossSourceFrom : songSourceOf(song)) || undefined;
  const key = urlCacheKey(song, effectiveQuality);
  const url = effectiveSource !== 'qishui' && shouldProxyPlaybackUrl(
    stripped,
    shouldProxySongPlaybackUrl() || (isIOS() && effectiveSource === 'kugou'),
  )
    ? toProxiedMediaUrl(stripped)
    : stripped;
  const cached: CachedUrlEntry = {
    url,
    qualityLabel,
    crossSource: crossSource || undefined,
    crossSourceFrom,
    loudness: normalizeLoudness(entry.loudness),
    duration: normalizeDuration(entry.duration),
    expiresAt: Date.now() + URL_CACHE_TTL_MS,
  };
  urlCache.set(key, cached);
  urlCache.set(trackKeyOf(song), cached);
  identityUrlCache.set(identityUrlCacheKey(song, effectiveQuality), {
    expiresAt: Date.now() + IDENTITY_URL_CACHE_TTL_MS,
    entry: cached,
  });
  trimUrlCache();

  if (crossSource) {
    markTrackCrossSource(song, crossSourceFrom);
  } else {
    clearTrackCrossSource(song);
    if (sourceErrors.delete(trackKeyOf(song))) {
      notifySourceErrors();
    }
  }
  publishActualQuality(song, qualityLabel, crossSource ? crossSourceFrom : songSourceOf(song));
  return true;
}

/** 若分享的 media 对应当前曲，写入本机 URL 缓存 */
export function applySharedPlaybackMedia(
  room: Pick<RoomState, 'current'> | null | undefined,
  media: {
    trackId?: string;
    url?: string;
    qualityLabel?: string;
    crossSource?: boolean;
    crossSourceFrom?: MusicSource;
    loudness?: TrackLoudness;
    duration?: number;
  } | null | undefined,
) {
  if (!room?.current || !media?.url || !media.trackId) return false;
  if (room.current.queueId !== media.trackId) return false;
  return seedSharedSongUrl(room.current, {
    url: media.url,
    qualityLabel: media.qualityLabel,
    crossSource: Boolean(media?.crossSource),
    crossSourceFrom: media?.crossSourceFrom,
    loudness: media.loudness,
    duration: media.duration,
  });
}

/** 从 playback_state 注入共享媒体链 */
export function applySharedPlaybackMediaFromState(
  room: Pick<RoomState, 'current'> | null | undefined,
  state: {
    trackId?: string;
    mediaUrl?: string;
    mediaQuality?: string;
    mediaCrossSource?: boolean;
    mediaCrossSourceFrom?: MusicSource;
    mediaLoudness?: TrackLoudness;
    mediaDuration?: number;
  } | null | undefined,
) {
  if (!state?.mediaUrl) return false;
  return applySharedPlaybackMedia(room, {
    trackId: state.trackId,
    url: state.mediaUrl,
    qualityLabel: state.mediaQuality,
    crossSource: state.mediaCrossSource,
    crossSourceFrom: state.mediaCrossSourceFrom,
    loudness: state.mediaLoudness,
    duration: state.mediaDuration,
  });
}

/** 从缓存恢复当前曲实际音质与跨源状态（跳过重新加载时用） */
export function syncActualQualityFromCache(song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>) {
  const cached = getValidCachedUrlEntry(song);
  if (!cached) return;
  const actualSource = cached.crossSource
    ? normalizeMusicSource(cached.crossSourceFrom)
    : songSourceOf(song);
  if (cached.crossSource) {
    markTrackCrossSource(song, actualSource);
  } else {
    clearTrackCrossSource(song);
  }
  if (cached.qualityLabel || actualSource) {
    publishActualQuality(song, cached.qualityLabel, actualSource);
  }
}

export async function resolveSongUrl(
  song: QueueItem,
  options: { refresh?: boolean } = {},
): Promise<CachedUrlEntry> {
  if (isSessionBootstrapLoginRequired()) {
    throw Object.assign(new Error('请先登录账户'), { code: 'ACCOUNT_AUTH_REQUIRED', status: 401 });
  }
  const result = await fetchSongUrl(song, options);
  if (result?.url) return result;
  if (isSessionBootstrapLoginRequired()) {
    throw Object.assign(new Error('请先登录账户'), { code: 'ACCOUNT_AUTH_REQUIRED', status: 401 });
  }
  // service 失败会 markTrackSourceError；temporary 不会
  if (isTrackSourceError(song)) {
    throw new SourceUnavailableError('no url', isTrackTrialOnly(song));
  }
  throw new TypeError('取链失败，请稍后重试');
}

/** 加入房间后立即预取当前歌曲 URL，缩短刷新后的加载等待 */
export function prefetchCurrentSong(song: QueueItem | null | undefined) {
  if (!song || isSessionBootstrapLoginRequired() || isUrlRateLimited()) return;
  // 汽水整曲解密占内存大：当前曲交给播放路径解密，这里只预取签名 URL
  void fetchSongUrl(song, { allowQualityDowngrade: false });
}

type UrlPrefetchSong = Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'>;

/** 预取即将播放的曲目：队列下一首，或私人漫游 nextRandom */
export function prefetchUpcomingFromRoom(
  room: Pick<RoomState, 'current' | 'queue' | 'nextRandom' | 'isPlaying'> | null | undefined,
  options: { count?: number; includeCurrent?: boolean } = {},
) {
  if (!room || isSessionBootstrapLoginRequired()) return;
  // 切换音质时勿重拉当前曲：否则会按新音质取链并覆盖「实际音质」标签，尽管仍在播旧档
  if (options.includeCurrent !== false && room.current && shouldPrefetchCurrentSong(room)) {
    prefetchCurrentSong(room.current);
  }
  prefetchQueueSongs(room.queue ?? [], {
    current: room.current,
    nextRandom: room.nextRandom,
    count: options.count,
  });
}

export function prefetchQueueSongs(
  queue: QueueItem[],
  options: {
    count?: number;
    current?: QueueItem | null;
    nextRandom?: QueueItem | null;
  } = {},
) {
  const count = options.count ?? DEFAULT_PREFETCH_COUNT;
  const maxAhead = Math.max(1, isMobileDevice() ? 1 : count);
  const targets: UrlPrefetchSong[] = [];

  if (queue.length > 0) {
    targets.push(...queue.slice(0, maxAhead));
  } else if (options.nextRandom?.id) {
    targets.push(options.nextRandom);
  }

  if (targets.length === 0) {
    // 无预取目标时仍按整队裁剪标记，避免旧标记残留
    const retain: UrlPrefetchSong[] = [];
    if (options.current) retain.push(options.current);
    if (queue.length) retain.push(...queue);
    if (options.nextRandom?.id) retain.push(options.nextRandom);
    if (retain.length) pruneSourceErrors(retain);
    return;
  }

  // 保留整队 + 当前曲的源异常标记，避免只保留预取窗口导致角标被清掉
  const retain: UrlPrefetchSong[] = [];
  if (options.current) retain.push(options.current);
  if (queue.length) retain.push(...queue);
  else if (options.nextRandom?.id) retain.push(options.nextRandom);
  pruneSourceErrors(retain);

  // 仅预取即将播放的第一首歌曲音频数据（汽水或同源代理），避免多首并发预取占用服务器带宽
  if (isSessionBootstrapLoginRequired() || isUrlRateLimited()) return;
  const nextUp = targets[0] || null;
  for (const song of targets) {
    void fetchSongUrl(song, { allowQualityDowngrade: false }).then((result) => {
      if (!result?.url || !nextUp || song.queueId !== nextUp.queueId) return;
      if (songSourceOf(song) === 'qishui') {
        prefetchQishuiLocalPlayback(result.url);
        return;
      }
      if (isProxiedMediaUrl(result.url)) {
        prefetchProxiedAudioPlayback(result.url);
      }
    });
  }
}


let proxiedPrefetchTimer: number | null = null;
let proxiedPrefetchAbort: AbortController | null = null;
let proxiedPrefetchUrl = '';
const proxiedPrefetchedSet = new Set<string>();

/** 预取下一首同源代理音频首包（256KB），带随机错峰抖动，避免同房多人同时切歌时突发请求洪峰 */
export function prefetchProxiedAudioPlayback(url: string | null | undefined): void {
  if (!url || !isProxiedMediaUrl(url) || typeof window === 'undefined' || isSessionBootstrapLoginRequired()) return;
  const canonical = stripApiSignParams(url);
  if (!canonical || proxiedPrefetchedSet.has(canonical) || proxiedPrefetchUrl === canonical) return;

  if (proxiedPrefetchTimer !== null) {
    window.clearTimeout(proxiedPrefetchTimer);
    proxiedPrefetchTimer = null;
  }
  proxiedPrefetchAbort?.abort();
  const controller = new AbortController();
  proxiedPrefetchAbort = controller;
  proxiedPrefetchUrl = canonical;

  const isLeader = useRoomStore.getState().isPlaybackLeader;
  const delayMs = isLeader ? 600 : 1200 + Math.floor(Math.random() * 1600);

  proxiedPrefetchTimer = window.setTimeout(() => {
    proxiedPrefetchTimer = null;
    if (controller.signal.aborted) return;
    void fetch(canonical, {
      method: 'GET',
      headers: { Range: 'bytes=0-262143' },
      credentials: 'include',
      signal: controller.signal,
    }).then(async (res) => {
      if (res.ok || res.status === 206) {
        await res.arrayBuffer().catch(() => {});
        proxiedPrefetchedSet.add(canonical);
        while (proxiedPrefetchedSet.size > MAX_URL_CACHE) {
          const oldest = proxiedPrefetchedSet.keys().next().value;
          if (!oldest) break;
          proxiedPrefetchedSet.delete(oldest);
        }
      }
    }).catch(() => {}).finally(() => {
      if (proxiedPrefetchAbort === controller) {
        proxiedPrefetchAbort = null;
        proxiedPrefetchUrl = '';
      }
    });
  }, delayMs);
}
