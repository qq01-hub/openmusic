import { fetchWithTimeout } from './http';
import type { RoomMusicAccount, RoomMusicAccounts, SearchResult } from '../types';
import type { KugouEdition, MusicAccountPlatform } from '../lib/musicAccountQr';

export type PersonalPlaylistFilter = 'all' | 'liked' | 'created' | 'collected';

export interface PersonalLibraryStats {
  level?: number;
  listenSongs?: number;
  createDays?: number;
  follows?: number;
  fans?: number;
  createdPlaylistCount?: number;
  collectedPlaylistCount?: number;
}

export interface PersonalLibraryProfile {
  platform: MusicAccountPlatform;
  kugouPlatform?: KugouEdition;
  userId: string;
  nickname: string;
  avatarUrl: string;
  signature: string;
  hasVip: boolean;
  hasSvip: boolean;
  stats: PersonalLibraryStats;
}

export interface PersonalLibraryPlaylist {
  id: string;
  source: MusicAccountPlatform;
  title: string;
  author: string;
  pic: string;
  trackCount: number;
  category: 'liked' | 'created' | 'collected';
  isLiked: boolean;
  isPrivate: boolean;
}

export interface PersonalLibraryOverview {
  platform: MusicAccountPlatform;
  account: RoomMusicAccount;
  profile: PersonalLibraryProfile;
  playlists: PersonalLibraryPlaylist[];
}

export interface PersonalLibraryPlaylistTracks {
  platform: MusicAccountPlatform;
  playlistId: string;
  songs: SearchResult[];
  total: number;
}

export interface PersonalLibraryCloudData {
  platform: 'netease';
  songs: SearchResult[];
  total: number;
  size: number;
  maxSize: number;
  offset?: number;
  nextOffset?: number;
  hasMore: boolean;
}

export class MyLibraryApiError extends Error {
  code?: string;
  status: number;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'MyLibraryApiError';
    this.status = status;
    this.code = code;
  }
}

async function parseJsonOrThrow<T>(response: Response, fallbackMessage: string): Promise<T> {
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || payload.success === false) {
    throw new MyLibraryApiError(
      typeof payload.error === 'string' && payload.error.trim() ? payload.error : fallbackMessage,
      response.status,
      typeof payload.code === 'string' ? payload.code : undefined,
    );
  }
  return payload as T;
}

export async function fetchMyLibraryAccounts(
  roomId?: string,
  options?: { includeInvalid?: boolean },
): Promise<RoomMusicAccounts> {
  const params = new URLSearchParams();
  if (roomId) params.set('roomId', roomId);
  if (options?.includeInvalid) params.set('includeInvalid', '1');
  const query = params.toString();
  const response = await fetchWithTimeout(
    `/api/music/my-library/accounts${query ? `?${query}` : ''}`,
    { cache: 'no-store' },
    10_000,
  );
  const data = await parseJsonOrThrow<{ accounts?: RoomMusicAccounts }>(response, '读取绑定账号失败');
  return data.accounts || { netease: null, tencent: null, kugou: null, qishui: null };
}

export async function fetchMyLibraryOverview(
  platform: MusicAccountPlatform,
  roomId?: string,
  filter: PersonalPlaylistFilter = 'all',
  signal?: AbortSignal,
): Promise<PersonalLibraryOverview> {
  const params = new URLSearchParams({ platform, filter });
  if (roomId) params.set('roomId', roomId);
  const response = await fetchWithTimeout(
    `/api/music/my-library/overview?${params.toString()}`,
    { cache: 'no-store', signal },
    30_000,
  );
  const payload = await parseJsonOrThrow<{ data?: PersonalLibraryOverview }>(response, '个人歌单加载失败');
  if (!payload.data) {
    throw new MyLibraryApiError('个人歌单响应为空', 502, 'EMPTY_RESPONSE');
  }
  return payload.data;
}

export async function fetchMyLibraryPlaylistTracks(
  platform: MusicAccountPlatform,
  playlistId: string,
  roomId?: string,
  signal?: AbortSignal,
): Promise<PersonalLibraryPlaylistTracks> {
  const params = new URLSearchParams({ platform, id: playlistId });
  if (roomId) params.set('roomId', roomId);
  const response = await fetchWithTimeout(
    `/api/music/my-library/playlist?${params.toString()}`,
    { cache: 'no-store', signal },
    50_000,
  );
  const payload = await parseJsonOrThrow<{ data?: PersonalLibraryPlaylistTracks }>(response, '歌单曲目加载失败');
  if (!payload.data) {
    throw new MyLibraryApiError('歌单曲目响应为空', 502, 'EMPTY_RESPONSE');
  }
  return payload.data;
}

export async function fetchMyLibraryCloud(
  roomId?: string,
  signal?: AbortSignal,
  options?: { offset?: number; limit?: number },
): Promise<PersonalLibraryCloudData> {
  const params = new URLSearchParams();
  if (roomId) params.set('roomId', roomId);
  if (options?.offset && options.offset > 0) params.set('offset', String(Math.floor(options.offset)));
  if (options?.limit && options.limit > 0) params.set('limit', String(Math.floor(options.limit)));
  const query = params.toString();
  const response = await fetchWithTimeout(
    `/api/music/my-library/cloud${query ? `?${query}` : ''}`,
    { cache: 'no-store', signal },
    55_000,
  );
  const payload = await parseJsonOrThrow<{ data?: PersonalLibraryCloudData }>(response, '网易云云盘加载失败');
  if (!payload.data) {
    throw new MyLibraryApiError('网易云云盘响应为空', 502, 'EMPTY_RESPONSE');
  }
  return payload.data;
}
