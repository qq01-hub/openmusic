import type { MusicSource, RoomCheckResult, RoomSummary, SearchResult, Song } from '../../types';
import { getSourceShortLabel } from '../../lib/sourceLabels';
import type { MusicProviderMeta, MusicSearchOptions } from './types';
import { providers, getAllSources } from './sources';
import { filterSearchResultsByArtist, interleaveSearchResults } from './merge';
import { hasValidLrc } from './lrcFallback';
import { fetchWithTimeout } from '../http';
import { toProxiedMediaUrl, toLocalMetingPicUrl, shouldProxyPlaybackUrl } from '../../lib/mediaProxyUrl';
import { shouldProxySongPlaybackUrl } from '../../lib/roomVisualPreset';
import { isIOS } from '../../lib/audioUnlock';
import { getUserPlaybackQuality } from './quality';
import { resizeCoverUrl, type CoverSize } from '../../lib/coverUrl';
import { requireSessionBootstrap } from '../../lib/sessionBootstrap';
import { signApiUrl } from '../../lib/signedApiUrl';
import { isBlockedPlaybackUrl, SourceUnavailableError } from '../../lib/audioPlaybackError';
import { mergeLyricTranslations, supplementLyricTranslations } from '../../lib/immersiveLyricLines';
export {
  filterDisplayLyrics,
  getActiveLyricLine,
  getActiveLyricPair,
  LYRIC_SYNC_LEAD_SEC,
} from '../../lib/lyricLookup';
import { filterDisplayLyrics } from '../../lib/lyricLookup';

function getProvider(source: MusicSource) {
  return providers[source];
}

/**
 * 汽水带 auth 的 `/audio/qishui` 是 Meting 服务端解密端点，禁止拆成原始 CDN，
 * 也禁止套 media-proxy（否则会把整曲解密流量打回 OpenMusic/Meting）。
 * 没有 auth 的历史包装地址才允许还原为普通音频直链。
 */
export function unwrapQishuiAudioUrl(source: MusicSource, url: string): string {
  if (source !== 'qishui' || !url) return url;
  try {
    const wrapped = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    if (!/\/audio\/qishui\/?$/i.test(wrapped.pathname)) return url;
    const rawNested = wrapped.searchParams.get('url') || '';
    if (!rawNested) return url;
    if (wrapped.searchParams.get('auth') || wrapped.searchParams.get('t')) return url;
    const nested = new URL(rawNested);
    if (!['http:', 'https:'].includes(nested.protocol) || !nested.hostname.toLowerCase().includes('douyin')) {
      return url;
    }
    const mimeType = (nested.searchParams.get('mime_type') || wrapped.searchParams.get('mime_type') || '').trim();
    if (!/^audio_mp4$/i.test(mimeType)) return url;
    return nested.toString();
  } catch {
    return url;
  }
}

export async function searchSongs(source: MusicSource, keyword: string, options?: MusicSearchOptions): Promise<SearchResult[]> {
  return getProvider(source).search(keyword, options);
}

export type SearchFilterMode = 'smart' | MusicSource;

export interface SearchAllSongsOptions {
  filterMode?: SearchFilterMode;
  suggestion?: Pick<SearchResult, 'name' | 'artist'>;
  /** 歌手入口的严格筛选，不影响普通关键词搜索 */
  artist?: string;
  signal?: AbortSignal;
}

/** 并行搜索，多平台交替合并 */
export async function searchAllSongs(
  keyword: string,
  sourceList?: MusicProviderMeta[],
  options: SearchAllSongsOptions = {},
): Promise<SearchResult[]> {
  if (!keyword.trim()) return [];

  const filterMode = options.filterMode ?? 'smart';
  const artist = options.artist?.trim() || '';
  const allSources = (sourceList ?? getAllSources()).filter((s) => s.supportsSearch);

  if (filterMode !== 'smart') {
    const meta = allSources.find((s) => s.id === filterMode);
    if (!meta) return [];
    try {
      const songs = await searchSongs(filterMode, keyword, {
        allPages: filterMode === 'netease',
        signal: options.signal,
      });
      return interleaveSearchResults(
        { [filterMode]: artist ? filterSearchResultsByArtist(songs, artist) : songs },
        { sourceOnly: filterMode, keyword, suggestion: options.suggestion },
      );
    } catch {
      return [];
    }
  }

  const batches = await Promise.allSettled(
    allSources.map((meta) => searchSongs(meta.id, keyword, {
      allPages: Boolean(artist && meta.id === 'netease'),
      signal: options.signal,
    })),
  );

  const groups: Partial<Record<MusicSource, SearchResult[]>> = {};
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    if (batch.status === 'fulfilled') {
      groups[allSources[i].id] = artist
        ? filterSearchResultsByArtist(batch.value, artist)
        : batch.value;
    }
  }

  return interleaveSearchResults(groups, { dedupeCrossSource: true, keyword, suggestion: options.suggestion });
}

export {
  interleaveSearchResults,
  songKey,
  artistGroupKey,
  trackTitleKey,
  rankSearchResultsByKeyword,
  rankSearchResultsBySuggestion,
  scoreTitleRelevance,
} from './merge';
export type { InterleaveOptions } from './merge';

export async function getSongById(source: MusicSource, id: string): Promise<SearchResult | null> {
  return getProvider(source).getSongById(id);
}

export async function getSongByShareLink(url: string, signal?: AbortSignal): Promise<SearchResult> {
  const response = await fetchWithTimeout('/api/music/song-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
    signal,
  });
  const data = await response.json() as { source?: MusicSource; id?: string; error?: string };
  if (!response.ok || !data.source || !data.id) throw new Error(data.error || '单曲链接解析失败');
  signal?.throwIfAborted();
  const song = await getSongById(data.source, data.id);
  if (!song) throw new Error('该音源未返回此歌曲');
  return song;
}

export async function getSongUrlInfo(
  song: Pick<Song, 'id' | 'source' | 'url' | 'duration'>,
  qualityOverride?: string,
  options?: { proxy?: boolean },
): Promise<import('./types').SongUrlResult> {
  const source = song.source || 'netease';
  const quality = qualityOverride ?? getUserPlaybackQuality(source);
  const result = await getProvider(source).getSongUrl({ ...song, source }, quality);
  if (!result.url || isBlockedPlaybackUrl(result.url)) {
    throw new SourceUnavailableError('no url');
  }
  const playbackUrl = unwrapQishuiAudioUrl(source, result.url);
  // 汽水只允许浏览器本地解密：沉浸/Web Audio 也用解密后的 blob:（同源），
  // 严禁把 /audio/qishui 或 CDN 密文套进 media-proxy（会炸 OpenMusic 内存并变成服务端解密）。
  if (source === 'qishui') {
    let resolved = playbackUrl;
    if (resolved.startsWith('/api/')) {
      resolved = await signApiUrl(resolved);
    }
    return {
      url: resolved,
      qualityLabel: result.qualityLabel?.trim() || undefined,
      loudness: result.loudness,
      duration: result.duration,
    };
  }
  // 调用方可选择视觉代理，iOS 增益输出和 HTTPS 混合内容仍按平台规则处理
  const wantsProxy = shouldProxyPlaybackUrl(
    playbackUrl,
    options?.proxy ?? (shouldProxySongPlaybackUrl() || (isIOS() && source === 'kugou')),
  );
  let resolved = wantsProxy ? toProxiedMediaUrl(playbackUrl) : playbackUrl;
  if (resolved.startsWith('/api/')) {
    resolved = await signApiUrl(resolved);
  }
  return {
    url: resolved,
    qualityLabel: result.qualityLabel?.trim() || undefined,
    loudness: result.loudness,
    duration: result.duration,
  };
}

export async function getSongUrl(
  song: Pick<Song, 'id' | 'source' | 'url' | 'duration'>,
  qualityOverride?: string,
  options?: { proxy?: boolean },
): Promise<string> {
  return (await getSongUrlInfo(song, qualityOverride, options)).url;
}

export {
  getQualityLabel,
  normalizeRoomAudioQuality,
  DEFAULT_ROOM_AUDIO_QUALITY,
  NETEASE_QUALITY_OPTIONS,
  TENCENT_QUALITY_OPTIONS,
  KUGOU_QUALITY_OPTIONS,
  getDowngradedQuality,
  buildQualityFallbackChain,
  getQualityOptionsForSource,
} from './quality';
export type { NeteaseQuality, TencentQuality } from './quality';
export type { RoomAudioQuality } from '../../types';

const lyricsInflight = new Map<string, Promise<string>>();
const LYRICS_CACHE_TTL_MS = 5 * 60_000;
const MAX_LYRICS_CACHE_ENTRIES = 64;
const lyricsCache = new Map<string, { value: string; expires: number; parsed?: import('../../types').LyricLine[] }>();

function lyricsRequestKey(song: Pick<Song, 'id' | 'source' | 'lrc' | 'name'>) {
  const source = song.source || 'netease';
  return `${source}:${song.id}:${song.lrc ?? ''}:${song.name ?? ''}`;
}

type LyricsSong = Pick<Song, 'id' | 'source' | 'lrc' | 'name'> & Partial<Pick<Song, 'artist' | 'album'>>;

const LYRICS_ERROR_CACHE_TTL_MS = 20_000;

async function fetchLyrics(song: LyricsSong): Promise<{ lrc: string; failed: boolean }> {
  const source = song.source || 'netease';
  let lrc = '';
  let failed = false;

  try {
    lrc = await getProvider(source).getLyrics({ ...song, source });
  } catch {
    lrc = '';
    failed = true;
  }

  if (hasValidLrc(lrc)) return { lrc, failed: false };

  return { lrc, failed };
}

export async function getLyrics(song: LyricsSong): Promise<string> {
  const key = lyricsRequestKey(song);
  const now = Date.now();
  const cached = lyricsCache.get(key);
  if (cached && cached.expires > now) {
    lyricsCache.delete(key);
    lyricsCache.set(key, cached);
    return cached.value;
  }
  if (cached) lyricsCache.delete(key);

  const inflight = lyricsInflight.get(key);
  if (inflight) return inflight;

  const promise = fetchLyrics(song).then(({ lrc, failed }) => {
    const ttl = failed ? LYRICS_ERROR_CACHE_TTL_MS : LYRICS_CACHE_TTL_MS;
    lyricsCache.delete(key);
    lyricsCache.set(key, { value: lrc, expires: Date.now() + ttl });
    while (lyricsCache.size > MAX_LYRICS_CACHE_ENTRIES) {
      const oldest = lyricsCache.keys().next().value;
      if (!oldest) break;
      lyricsCache.delete(oldest);
    }
    return lrc;
  }).finally(() => {
    lyricsInflight.delete(key);
  });
  lyricsInflight.set(key, promise);
  return promise;
}

const translationRequests = new Map<string, { expires: number; promise: Promise<unknown> }>();

export function getLyricTranslations(song: Pick<Song, 'id' | 'source'>): Promise<unknown> {
  const source = song.source || 'netease';
  const key = `${source}:${song.id}`;
  const cached = translationRequests.get(key);
  if (cached && cached.expires > Date.now()) return cached.promise;
  const entry = {
    expires: Date.now() + LYRICS_CACHE_TTL_MS,
    promise: Promise.resolve<unknown>([]),
  };
  entry.promise = fetchWithTimeout('/api/music/lyrics/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, id: song.id }),
  }, 90000).then(async response => {
    if (!response.ok) throw new Error('translation unavailable');
    const data = await response.json() as { translations?: unknown };
    return data.translations;
  }).catch(() => {
    entry.expires = Date.now() + 30_000;
    return [];
  });
  translationRequests.delete(key);
  translationRequests.set(key, entry);
  while (translationRequests.size > MAX_LYRICS_CACHE_ENTRIES) {
    translationRequests.delete(translationRequests.keys().next().value!);
  }
  return entry.promise;
}

export async function getTranslatedLyricLines(song: Pick<Song, 'id' | 'source'>, lines: import('../../types').LyricLine[]) {
  if (!filterDisplayLyrics(lines).some(line => !line.translation
    && /[A-Za-z\u3040-\u30ff\uac00-\ud7af]/u.test(line.text) && !/[\u3400-\u9fff]/u.test(line.text))) return lines;
  return supplementLyricTranslations(lines, await getLyricTranslations(song));
}

export function getCoverUrl(
  song: Pick<Song, 'id' | 'source' | 'pic'>,
  size: CoverSize = 'full',
): string {
  // 房间自定义封面不是音乐平台歌曲，不能按网易云歌曲 ID 请求 Meting pic。
  // 该对象由 Room.tsx 以 id=room-custom-cover 构造，pic 本身就是最终图片地址。
  if (song.id === 'room-custom-cover' && song.pic) {
    return resizeCoverUrl(song.pic, size);
  }
  const source = song.source || 'netease';
  const raw = getProvider(source).getCoverUrl({ ...song, source });
  const normalized = toLocalMetingPicUrl(raw) ?? raw;
  return resizeCoverUrl(normalized, size);
}

export type { CoverSize } from '../../lib/coverUrl';

export function getSourceLabel(source?: MusicSource): string {
  return getSourceShortLabel(source);
}

const parsedLrcCache = new Map<string, import('../../types').LyricLine[]>();
const MAX_PARSED_LRC_CACHE = 32;

export function parseLrc(lrc: string): import('../../types').LyricLine[] {
  if (!lrc) return [];
  const cached = parsedLrcCache.get(lrc);
  if (cached) {
    parsedLrcCache.delete(lrc);
    parsedLrcCache.set(lrc, cached);
    return cached;
  }

  const lines: import('../../types').LyricLine[] = [];
  const regex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const offsetMs = Number(lrc.match(/^\s*\[offset\s*:\s*([+-]?\d+)\s*\]\s*$/im)?.[1] ?? 0);
  const offsetSec = Number.isSafeInteger(offsetMs) ? offsetMs / 1000 : 0;
  /** 部分音源常用 99:xx 存放页脚推广，非真实歌词时间 */
  const PHANTOM_LRC_MINUTES = 90;

  for (const line of lrc.split('\n')) {
    const matches = [...line.matchAll(regex)];
    if (matches.length === 0) continue;

    const text = line.slice((matches[matches.length - 1].index ?? 0) + matches[matches.length - 1][0].length).trim();
    if (!text) continue;

    for (const match of matches) {
      const minutes = parseInt(match[1], 10);
      if (minutes >= PHANTOM_LRC_MINUTES) continue;
      const seconds = parseInt(match[2], 10);
      const fraction = match[3] ? Number(`0.${match[3].padEnd(3, '0').slice(0, 3)}`) : 0;
      const time = minutes * 60 + seconds + fraction;
      if (Number.isFinite(time)) lines.push({ time, text });
    }
  }

  const result = mergeLyricTranslations(lines.sort((a, b) => a.time - b.time)).map((line) => ({
    ...line,
    time: Math.max(0, line.time - offsetSec),
  }));
  parsedLrcCache.set(lrc, result);
  while (parsedLrcCache.size > MAX_PARSED_LRC_CACHE) {
    const oldest = parsedLrcCache.keys().next().value;
    if (oldest === undefined) break;
    parsedLrcCache.delete(oldest);
  }
  return result;
}

/** 歌词结束后常见纯音乐尾奏预留（秒） */
const LRC_TAIL_PADDING_SEC = 20;

const INSTRUMENTAL_LINE_RE =
  /纯音乐|伴奏|instrumental|off\s*vocal|no\s*vocal|请欣赏|此歌曲为.*纯音乐/i;

/** 有效演唱歌词是否仅为纯音乐/伴奏提示（不可用于推算时长） */
export function isInstrumentalOnlyLyrics(lrc: string): boolean {
  const lines = filterDisplayLyrics(parseLrc(lrc));
  if (lines.length === 0) return true;
  return lines.every((line) => INSTRUMENTAL_LINE_RE.test(line.text.trim()));
}

/** 从 LRC 推算备选时长（毫秒）：有效歌词末行 + 20 秒尾奏；纯音乐/伴奏提示不推算 */
export function getLrcFallbackDurationMs(lrc: string): number | undefined {
  if (isInstrumentalOnlyLyrics(lrc)) return undefined;
  const lines = filterDisplayLyrics(parseLrc(lrc));
  if (lines.length === 0) return undefined;
  return Math.round((lines[lines.length - 1].time + LRC_TAIL_PADDING_SEC) * 1000);
}

/** 解析播放时长：元数据优先，无元数据时用歌词+20 秒 */
export function getDurationFromLrc(lrc: string, metadataMs?: number): number | undefined {
  if (metadataMs && metadataMs > 0) return metadataMs;
  return getLrcFallbackDurationMs(lrc);
}

export function getTrackKey(song: { queueId?: string; id: string; source?: MusicSource }): string {
  return `${song.queueId || song.id}-${song.source || 'netease'}`;
}

export async function resolveDurationFromLyrics(
  song: Pick<Song, 'id' | 'source' | 'name' | 'lrc' | 'duration'>,
): Promise<number | undefined> {
  const lrc = await getLyrics(song);
  return getDurationFromLrc(lrc, song.duration);
}

export async function createRoom(name?: string, password?: string): Promise<{ id: string; name: string }> {
  await requireSessionBootstrap();
  const payload: { name?: string; password?: string } = {};
  if (name?.trim()) payload.name = name.trim();
  if (password?.trim()) payload.password = password.trim();
  const res = await fetchWithTimeout('/api/rooms', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as {
      error?: unknown;
      code?: unknown;
      retryAfterSec?: unknown;
    } | null;
    const message = typeof data?.error === 'string' ? data.error.trim() : '';
    const code = typeof data?.code === 'string' ? data.code.trim() : '';
    if (code === 'OM-RCD1') {
      const retryAfterSec = Number(data?.retryAfterSec) || 0;
      throw new Error(retryAfterSec > 0
        ? `你创建房间有点频繁啦，请 ${retryAfterSec} 秒后再试～`
        : '你创建房间有点频繁啦，请稍后再试～');
    }
    if (code === 'OM-RCD2') {
      const retryAfterSec = Number(data?.retryAfterSec) || 0;
      throw new Error(retryAfterSec > 0
        ? `刚刚已经创建过房间啦，请 ${retryAfterSec} 秒后再试～`
        : '刚刚已经创建过房间啦，请稍后再试～');
    }
    if (message) throw new Error(message);
    if (code) throw new Error(`系统开小差了，请稍后再试。如有疑问请联系管理员（错误码 ${code}）`);
    throw new Error(`创建房间失败（${res.status}）`);
  }
  return res.json();
}

let inflightListRoomsPromise: Promise<RoomSummary[]> | null = null;
let prefetchedRoomsSnapshot: { data: RoomSummary[]; at: number } | null = null;
const PREFETCHED_ROOMS_TTL_MS = 2500;

export function consumePrefetchedRooms(): RoomSummary[] | null {
  if (!prefetchedRoomsSnapshot) return null;
  const { data, at } = prefetchedRoomsSnapshot;
  prefetchedRoomsSnapshot = null;
  if (Date.now() - at > PREFETCHED_ROOMS_TTL_MS) return null;
  return data;
}

export function prefetchRooms(): Promise<RoomSummary[]> {
  return listRooms().then((data) => {
    prefetchedRoomsSnapshot = { data, at: Date.now() };
    return data;
  });
}

export async function listRooms(): Promise<RoomSummary[]> {
  if (prefetchedRoomsSnapshot && Date.now() - prefetchedRoomsSnapshot.at <= PREFETCHED_ROOMS_TTL_MS) {
    const data = prefetchedRoomsSnapshot.data;
    prefetchedRoomsSnapshot = null;
    return data;
  }
  if (inflightListRoomsPromise) {
    return inflightListRoomsPromise;
  }
  inflightListRoomsPromise = (async () => {
    const res = await fetchWithTimeout('/api/rooms', {}, 12000);
    if (!res.ok) throw new Error('获取房间列表失败');
    return res.json() as Promise<RoomSummary[]>;
  })().finally(() => {
    inflightListRoomsPromise = null;
  });
  return inflightListRoomsPromise;
}

export async function randomMatchRoom(): Promise<RoomSummary> {
  const res = await fetchWithTimeout('/api/rooms/random-match', {}, 12000);
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
    const message = typeof data?.error === 'string' ? data.error.trim() : '';
    throw new Error(message || '随机匹配失败，请稍后再试');
  }
  return res.json();
}

export async function checkRoom(id: string): Promise<RoomCheckResult> {
  const res = await fetchWithTimeout(`/api/rooms/${id}`);
  if (!res.ok) return { exists: false, hasPassword: false };
  const data = await res.json();
  return {
    exists: true,
    hasPassword: Boolean(data.hasPassword),
    isLocked: Boolean(data.isLocked),
    name: data.name,
  };
}

export async function getAvailableSources(): Promise<MusicProviderMeta[]> {
  try {
    const res = await fetchWithTimeout('/api/music/sources');
    if (res.ok) return res.json();
  } catch {
    // fallback
  }
  // 服务端固定启用网易和 QQ；接口不可用时不要臆测酷狗/汽水已开启。
  return getAllSources().filter((source) => source.id === 'netease' || source.id === 'tencent');
}

export function formatDuration(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export { getAllSources, providers };
