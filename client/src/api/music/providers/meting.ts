import type { MusicProvider, SearchResult } from '../types';
import type { MusicSource } from '../../../types';
import { fetchWithTimeout } from '../../http';
import { isSourceUnavailableMessage, SourceUnavailableError } from '../../../lib/audioPlaybackError';
import { isExplicitAccountDenial } from '../../../lib/accountSessionRecovery';
import { normalizeDurationMs } from '../../../lib/duration';
import { parseFiniteLoudnessNumber } from '../../../lib/trackLoudness';

const API_BASE = '/api/meting';

function parseMetingMediaQuery(url: string): { server: MusicSource; id: string; type: 'url' | 'lrc' | 'pic' } | null {
  if (!url || !url.includes('type=')) return null;
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    const type = parsed.searchParams.get('type');
    if (type !== 'url' && type !== 'lrc' && type !== 'pic') return null;
    const server = parsed.searchParams.get('server');
    const id = parsed.searchParams.get('id');
    if (!server || !id) return null;
    if (server !== 'netease' && server !== 'tencent' && server !== 'kugou' && server !== 'qishui') return null;
    return { server, id, type };
  } catch {
    return null;
  }
}

/** Meting 搜索结果里常带 127.0.0.1/api?type=url，需经 /api/meting 二次解析 */
function isMetingResolverUrl(url?: string): boolean {
  if (!url?.startsWith('http')) return false;
  const query = parseMetingMediaQuery(url);
  if (!query) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost'
      || host === '127.0.0.1'
      || host.endsWith('.local')
      || parsed.pathname.includes('/api');
  } catch {
    return false;
  }
}

/**
 * 网易云「外链直连」假地址：上游拿不到真实 CDN 时常回落成
 * music.163.com/song/media/outer/url?id=xxx.mp3，实际访问 404，不可播。
 */
function isNeteaseOuterMediaUrl(url?: string): boolean {
  if (!url?.startsWith('http')) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'music.163.com' && host !== 'www.music.163.com') return false;
    return /\/song\/media\/outer\/url/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isDirectPlayableUrl(url?: string): boolean {
  return Boolean(url?.startsWith('http') && !isMetingResolverUrl(url) && !isNeteaseOuterMediaUrl(url));
}

function normalizeMetingTextUrl(raw: string): string {
  const text = raw.trim();
  return text.startsWith('@') ? text.slice(1).trim() : text;
}

function parseMetingErrorMessage(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed) as { error?: unknown };
      if (typeof data.error === 'string') return data.error.trim();
    } catch {
      // fall through
    }
  }
  return trimmed;
}

function parseMetingErrorInfo(text: string): { message: string; code: string; trialOnly?: boolean } {
  const trimmed = text.trim();
  if (!trimmed) return { message: '', code: '' };
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed) as { error?: unknown; code?: unknown; trialOnly?: unknown };
      return {
        message: typeof data.error === 'string' ? data.error.trim() : '',
        code: typeof data.code === 'string' ? data.code.trim() : '',
        trialOnly: data.trialOnly === true,
      };
    } catch {
      // fall through
    }
  }
  return { message: trimmed, code: '' };
}

function parseRetryAfterSec(res: Response): number {
  const raw = res.headers?.get?.('Retry-After') || res.headers?.get?.('retry-after') || '';
  if (!raw.trim()) return 0;
  const numeric = Number(raw.trim());
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(300, Math.ceil(numeric));
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    if (diffSec > 0) return Math.min(300, diffSec);
  }
  return 0;
}

async function createMetingHttpError(res: Response, bodyText?: string): Promise<Error> {
  const rawText = bodyText !== undefined ? bodyText : await res.text().catch(() => '');
  const info = parseMetingErrorInfo(rawText);
  if (res.status === 403 && info.code === 'MUSIC_URL_UNAVAILABLE' && info.trialOnly) {
    return new SourceUnavailableError('no url', true);
  }
  const retryAfterSec = res.status === 429 ? parseRetryAfterSec(res) : 0;
  const authDenied = isExplicitAccountDenial({ code: info.code, status: res.status }) || (res.status === 401 && info.code.startsWith('ACCOUNT_'));
  if (authDenied) {
    return Object.assign(new Error(info.message || '请先登录账户'), {
      code: info.code || 'ACCOUNT_AUTH_REQUIRED',
      status: res.status,
    });
  }
  return Object.assign(new Error(info.message || 'API 请求失败'), {
    ...(info.code ? { code: info.code } : {}),
    status: res.status,
    ...(retryAfterSec > 0 ? { retryAfterSec } : {}),
  });
}

function throwIfSourceUnavailable(message: string): void {
  if (isSourceUnavailableMessage(message)) {
    throw new SourceUnavailableError(message);
  }
}

async function metingFetch<T>(server: MusicSource, params: Record<string, string>, signal?: AbortSignal, onResponse?: (response: Response) => void): Promise<T> {
  const query = new URLSearchParams({ server, ...params });
  const res = await fetchWithTimeout(`${API_BASE}?${query}`, { signal });
  if (!res.ok) throw await createMetingHttpError(res);
  onResponse?.(res);
  return res.json();
}

async function metingText(server: MusicSource, params: Record<string, string>): Promise<string> {
  const query = new URLSearchParams({ server, ...params });
  const res = await fetchWithTimeout(`${API_BASE}?${query}`, { redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('Location') || res.headers.get('location') || '';
    if (location) return location;
  }
  if (!res.ok) throw await createMetingHttpError(res);
  return res.text();
}

function extractIdFromUrl(url: string): string {
  try {
    const match = url.match(/[?&]id=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  } catch {
    return '';
  }
}

function extractSongId(raw: Record<string, unknown>, url: string): string {
  const rawId = raw.id ?? raw.songId ?? raw.mid;
  if (rawId !== undefined && rawId !== null && String(rawId).trim()) {
    return String(rawId).trim();
  }
  // 服务端会将解析链接改写为 /api/meting，必须先取查询参数，不能把相对链接当 ID。
  const urlId = extractIdFromUrl(url).trim();
  if (urlId) return urlId;
  return /^[0-9A-Za-z_-]+$/.test(url) ? url : '';
}

function normalizeSong(raw: Record<string, unknown>, source: MusicSource): SearchResult {
  const artist = raw.artist ?? raw.author;
  const artistStr = Array.isArray(artist)
    ? (artist as Array<{ name?: string }>).map((a) => a.name).join(' / ')
    : String(artist || '未知歌手');

  const urlStr = raw.url ? String(raw.url) : '';
  const lrcStr = raw.lrc ? String(raw.lrc) : '';
  const id = extractSongId(raw, urlStr);
  const duration = normalizeDurationMs(raw.duration ?? raw.dt ?? raw.interval ?? raw.time);

  return {
    id,
    source,
    name: String(raw.name || raw.title || '未知歌曲'),
    artist: artistStr,
    album: String(raw.album || raw.album_name || ''),
    pic: String(raw.pic || raw.cover || raw.album_pic || ''),
    duration,
    url: isDirectPlayableUrl(urlStr) ? urlStr : undefined,
    lrc: lrcStr.startsWith('[') ? lrcStr : undefined,
  };
}

function createMetingProvider(
  source: Extract<MusicSource, 'netease' | 'tencent' | 'kugou' | 'qishui'>,
  meta: Omit<import('../types').MusicProviderMeta, 'id'>,
): MusicProvider {
  return {
    id: source,
    ...meta,
    async search(keyword, options = {}) {
      if (!meta.supportsSearch || !keyword.trim()) return [];
      const allPages = source === 'netease' && options.allPages === true;
      const results: SearchResult[] = [];
      const seen = new Set<string>();
      const seenPages = new Set<string>();
      let offset = 0;
      while (true) {
        options.signal?.throwIfAborted();
        let upstreamCount: number | undefined;
        let upstreamPage = '';
        const data = await metingFetch<Record<string, unknown>[]>(source, {
          type: 'search',
          id: keyword.trim(),
          ...(allPages ? { limit: '100', offset: String(offset) } : {}),
        }, options.signal, (response) => {
          const count = response.headers.get('X-OpenMusic-Upstream-Count');
          if (count !== null && /^\d+$/.test(count) && Number.isSafeInteger(Number(count))) {
            upstreamCount = Number(count);
          }
          upstreamPage = response.headers.get('X-OpenMusic-Upstream-Page') || '';
        });
        options.signal?.throwIfAborted();
        if (!Array.isArray(data)) return results;
        const songs = data.map((item) => normalizeSong(item, source)).filter((song) => song.id);
        if (!allPages) return songs;
        if (upstreamPage && seenPages.has(upstreamPage)) return results;
        if (upstreamPage) seenPages.add(upstreamPage);
        const previousCount = results.length;
        for (const song of songs) {
          if (seen.has(song.id)) continue;
          seen.add(song.id);
          results.push(song);
        }
        const consumed = Math.max(data.length, upstreamCount ?? data.length);
        if (consumed < 100 || (songs.length > 0 && results.length === previousCount)) return results;
        offset += consumed;
      }
    },
    async getSongById(id) {
      if (!id.trim()) return null;
      const data = await metingFetch<Record<string, unknown> | Record<string, unknown>[]>(source, {
        type: 'song',
        id: id.trim(),
      });
      const raw = Array.isArray(data) ? data[0] : data;
      if (!raw) return null;
      const song = normalizeSong(raw, source);
      return song.id ? song : null;
    },
    async getSongUrl(song, quality) {
      if (!song.id && isDirectPlayableUrl(song.url)) return { url: song.url!, duration: song.duration };
      const query = new URLSearchParams({ server: song.source, type: 'url', id: song.id });
      if (quality) query.set('quality', quality);
      const res = await fetchWithTimeout(`${API_BASE}?${query}`, { redirect: 'manual' });
      if (res.status >= 300 && res.status < 400) {
        const location = normalizeMetingTextUrl(res.headers.get('Location') || res.headers.get('location') || '');
        if (isDirectPlayableUrl(location)) return { url: location, duration: song.duration };
      }
      const text = (await res.text()).trim();
      if (!res.ok) {
        const httpError = await createMetingHttpError(res, text);
        if (httpError instanceof SourceUnavailableError || res.status === 401 || res.status === 429 || isExplicitAccountDenial(httpError)) throw httpError;
        const errMsg = parseMetingErrorMessage(text);
        throwIfSourceUnavailable(errMsg);
        throw httpError;
      }
      if (text.startsWith('{')) {
        try {
          const data = JSON.parse(text) as {
            url?: unknown; quality?: unknown; error?: unknown; duration?: unknown;
            loudness?: { gain?: unknown; peak?: unknown; lra?: unknown };
          };
          const errMsg = typeof data.error === 'string' ? data.error.trim() : '';
          throwIfSourceUnavailable(errMsg);
          const url = normalizeMetingTextUrl(String(data.url || ''));
          if (isDirectPlayableUrl(url)) {
            const qualityLabel = String(data.quality || '').trim() || undefined;
            const duration = Number(data.duration);
            const loudness = data.loudness && typeof data.loudness === 'object'
              ? Object.fromEntries(
                (['gain', 'peak', 'lra'] as const)
                  .map((key) => [key, parseFiniteLoudnessNumber(data.loudness?.[key])] as const)
                  .filter((entry): entry is [typeof entry[0], number] => entry[1] !== undefined),
              )
              : undefined;
            return {
              url,
              qualityLabel,
              duration: normalizeDurationMs(duration),
              loudness: loudness && Object.keys(loudness).length > 0 ? loudness as { gain?: number; peak?: number; lra?: number } : undefined,
            };
          }
        } catch (error) {
          if (error instanceof SourceUnavailableError) throw error;
          // fall through
        }
      }
      const url = normalizeMetingTextUrl(text);
      if (isDirectPlayableUrl(url)) return { url, duration: song.duration };
      throw new SourceUnavailableError('no url');
    },
    async getLyrics(song) {
      if (song.lrc?.startsWith('[')) return song.lrc;
      return metingText(song.source, { type: 'lrc', id: song.id });
    },
    getCoverUrl(song) {
      const pic = String(song.pic || '').trim();
      if (isDirectPlayableUrl(pic) || pic.startsWith('data:image/')) return pic;
      const parsedPic = parseMetingMediaQuery(pic);
      if (parsedPic?.type === 'pic') {
        return `${API_BASE}?server=${parsedPic.server}&type=pic&id=${encodeURIComponent(parsedPic.id)}`;
      }
      if (/^[A-Za-z0-9_-]{4,128}$/.test(pic)) {
        return `${API_BASE}?server=${song.source}&type=pic&id=${encodeURIComponent(pic)}`;
      }
      return `${API_BASE}?server=${song.source}&type=pic&id=${encodeURIComponent(song.id)}`;
    },
  };
}

export const neteaseProvider = createMetingProvider('netease', {
  name: '网易',
  shortName: '网易',
  color: '#ec4141',
  supportsSearch: true,
  supportsIdLookup: true,
});

export const tencentProvider = createMetingProvider('tencent', {
  name: 'QQ',
  shortName: 'QQ',
  color: '#31c27c',
  supportsSearch: true,
  supportsIdLookup: false,
});

export const kugouProvider = createMetingProvider('kugou', {
  name: '酷狗',
  shortName: '酷狗',
  color: '#2688ee',
  supportsSearch: true,
  supportsIdLookup: true,
  description: '酷狗音乐曲库与会员音源',
});

export const qishuiProvider = createMetingProvider('qishui', {
  name: '汽水',
  shortName: '汽水',
  color: '#ff5b73',
  supportsSearch: true,
  supportsIdLookup: true,
  description: '汽水音乐曲库与会员音源',
});

export async function metingSearchPlaylists(
  server: Extract<MusicSource, 'netease' | 'tencent' | 'kugou' | 'qishui'>,
  keyword: string,
): Promise<Record<string, unknown>[]> {
  if (!keyword.trim()) return [];
  const data = await metingFetch<Record<string, unknown>[]>(server, {
    type: 'search_playlist',
    id: keyword.trim(),
  });
  return Array.isArray(data) ? data : [];
}
