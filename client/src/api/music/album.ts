import type { FavoriteAlbum, MusicSource, SearchResult } from '../../types';
import { fetchWithTimeout } from '../http';
import { resizeCoverUrl } from '../../lib/coverUrl';
import type { PlaylistChannelFilter, PlaylistPlatform } from './playlist';

export type AlbumPlatform = PlaylistPlatform;
export type AlbumChannelFilter = PlaylistChannelFilter;

export interface AlbumSearchItem {
  id: string;
  platform: AlbumPlatform;
  source: MusicSource;
  name: string;
  artist: string;
  pic?: string;
  coverImgUrl?: string;
  trackCount: number;
  publishTime?: string;
  company?: string;
}

export interface AlbumSearchResult {
  albums: AlbumSearchItem[];
  total: number;
  page: number;
  limit: number;
}

export interface AlbumImportResult {
  album: AlbumSearchItem;
  songs: SearchResult[];
  total: number;
}

export function albumSourceToPlatform(source: MusicSource | AlbumPlatform): AlbumPlatform {
  return source === 'tencent' ? 'qq' : source;
}

export function albumPlatformToSource(platform: AlbumPlatform | MusicSource): MusicSource {
  return platform === 'qq' ? 'tencent' : platform;
}

export function albumKey(album: { source?: MusicSource; platform?: AlbumPlatform; id: string }): string {
  const source = album.source || (album.platform ? albumPlatformToSource(album.platform) : 'netease');
  return `${source}:${album.id}`;
}

export function toFavoriteAlbumInput(album: AlbumSearchItem): FavoriteAlbum {
  return {
    id: album.id,
    source: album.source,
    name: album.name,
    artist: album.artist,
    ...(album.pic || album.coverImgUrl ? { pic: album.pic || album.coverImgUrl } : {}),
    ...(album.trackCount ? { trackCount: album.trackCount } : {}),
    ...(album.publishTime ? { publishTime: album.publishTime } : {}),
  };
}

function normalizeAlbumItem(raw: Record<string, unknown>): AlbumSearchItem | null {
  const id = String(raw.id || '').trim();
  const rawPlatform = String(raw.platform || '').trim().toLowerCase();
  const rawSource = String(raw.source || '').trim().toLowerCase();
  const source = (rawSource === 'qq' ? 'tencent' : rawSource) as MusicSource;
  const platform = (rawPlatform === 'tencent' ? 'qq' : rawPlatform || (source === 'tencent' ? 'qq' : source)) as AlbumPlatform;
  if (!id || !['netease', 'qq', 'kugou', 'qishui'].includes(platform)) return null;
  const resolvedSource = albumPlatformToSource(platform);
  const rawPic = String(raw.pic || raw.coverImgUrl || raw.cover || '').trim();
  const pic = rawPic ? resizeCoverUrl(rawPic, 'medium') : '';
  return {
    id,
    platform,
    source: resolvedSource,
    name: String(raw.name || raw.title || '未知专辑'),
    artist: String(raw.artist || raw.author || ''),
    pic,
    coverImgUrl: pic,
    trackCount: Number(raw.trackCount || 0) || 0,
    ...(raw.publishTime ? { publishTime: String(raw.publishTime) } : {}),
    ...(raw.company ? { company: String(raw.company) } : {}),
  };
}

function isAbortError(err: unknown): boolean {
  return (err instanceof DOMException || err instanceof Error) && err.name === 'AbortError';
}

async function readJsonWithDeadline(
  res: Response,
  deadlineAt: number,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if (signal?.aborted) {
    void res.body?.cancel?.().catch(() => {});
    throw new DOMException('Aborted', 'AbortError');
  }
  const remainingMs = Math.max(0, deadlineAt - Date.now());
  if (remainingMs === 0) {
    void res.body?.cancel?.().catch(() => {});
    throw new DOMException('Request timeout', 'AbortError');
  }
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const abortRead = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      void res.body?.cancel?.().catch(() => {});
      reject(new DOMException(message, 'AbortError'));
    };
    const onAbort = () => abortRead('Aborted');
    const timer = window.setTimeout(() => abortRead('Request timeout'), remainingMs);
    signal?.addEventListener('abort', onAbort, { once: true });

    res.json().then(
      (parsed) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve((parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (signal?.aborted || isAbortError(err)) {
          reject(err instanceof Error ? err : new DOMException('Aborted', 'AbortError'));
        } else {
          resolve({});
        }
      },
    );
  });
}

export async function searchAlbums(
  keyword: string,
  page = 1,
  limit = 20,
  channel: AlbumChannelFilter = 'all',
  signal?: AbortSignal,
): Promise<AlbumSearchResult> {
  const trimmed = keyword.trim();
  if (!trimmed) {
    return { albums: [], total: 0, page, limit };
  }
  const params = new URLSearchParams({
    keyword: trimmed,
    page: String(page),
    limit: String(limit),
    channel,
  });
  const timeoutMs = 20000;
  const deadlineAt = Date.now() + timeoutMs;
  const res = await fetchWithTimeout(`/api/music/albums/search?${params.toString()}`, { signal }, timeoutMs);
  const data = await readJsonWithDeadline(res, deadlineAt, signal);
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : '专辑搜索失败');
  }
  const list = Array.isArray(data.albums) ? data.albums : [];
  const albums = list
    .map((item: Record<string, unknown>) => normalizeAlbumItem(item))
    .filter((item: AlbumSearchItem | null): item is AlbumSearchItem => Boolean(item));
  return {
    albums,
    total: Number(data.total ?? albums.length) || albums.length,
    page: Number(data.page ?? page) || page,
    limit: Number(data.limit ?? limit) || limit,
  };
}

export async function importAlbum(
  platform: AlbumPlatform,
  input: string,
  hintAlbum?: Partial<AlbumSearchItem> | null,
  signal?: AbortSignal,
): Promise<AlbumImportResult> {
  const timeoutMs = 30000;
  const deadlineAt = Date.now() + timeoutMs;
  const res = await fetchWithTimeout(
    '/api/music/album/import',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        platform,
        input: input.trim(),
        ...(hintAlbum ? { hintAlbum } : {}),
      }),
    },
    timeoutMs,
  );
  const data = await readJsonWithDeadline(res, deadlineAt, signal);
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : '专辑加载失败');
  }
  const normalizedAlbum = normalizeAlbumItem((data.album || {}) as Record<string, unknown>) || {
    id: input.trim(),
    platform,
    source: albumPlatformToSource(platform),
    name: hintAlbum?.name || '未知专辑',
    artist: hintAlbum?.artist || '',
    pic: hintAlbum?.pic || hintAlbum?.coverImgUrl || '',
    coverImgUrl: hintAlbum?.pic || hintAlbum?.coverImgUrl || '',
    trackCount: Array.isArray(data.songs) ? data.songs.length : 0,
    publishTime: hintAlbum?.publishTime,
  };
  return {
    album: normalizedAlbum,
    songs: Array.isArray(data.songs) ? (data.songs as SearchResult[]) : [],
    total: Number(data.total ?? (Array.isArray(data.songs) ? data.songs.length : 0)) || 0,
  };
}
