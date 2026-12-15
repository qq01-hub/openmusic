import type { QueueItem } from '../types';
import { getCoverUrl } from '../api/music';
import { readRoomPureMode } from './roomPureMode';
import { needsApiSign } from './apiSign';
import { signApiUrl } from './signedApiUrl';

export type MediaSessionPlaybackState = 'none' | 'paused' | 'playing';

export type MediaSessionActionHandlers = {
  play?: () => void;
  pause?: () => void;
  nexttrack?: () => void;
  previoustrack?: () => void;
  seekbackward?: (details: MediaSessionActionDetails) => void;
  seekforward?: (details: MediaSessionActionDetails) => void;
  seekto?: (details: MediaSessionActionDetails) => void;
  stop?: () => void;
};

const CLEAR_ACTIONS: MediaSessionAction[] = [
  'play',
  'pause',
  'nexttrack',
  'previoustrack',
  'seekbackward',
  'seekforward',
  'seekto',
  'stop',
];

// 必须按大尺寸优先遍历：网易云等原图去重时会保留首条，若先标 96x96 会被 Android/iOS 媒体卡片判定过小而回退成网站 favicon
const ARTWORK_SPECS: ReadonlyArray<{ size: 'full' | 'medium' | 'thumb'; dims: string }> = [
  { size: 'full', dims: '512x512' },
  { size: 'medium', dims: '320x320' },
  { size: 'thumb', dims: '96x96' },
];

let lastMetadataKey = '';
let lastSignedArtworkKey = '';
let lastSignedArtwork: MediaImage[] = [];
let lastPlaybackState: MediaSessionPlaybackState | '' = '';
let lastPositionKey = '';
let handlersBound = false;

function getMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined') return null;
  return navigator.mediaSession ?? null;
}

function toAbsoluteUrl(url: string): string {
  const value = String(url || '').trim();
  if (!value) return '';
  if (typeof window === 'undefined') return value;
  try {
    return new URL(value, window.location.origin).href;
  } catch {
    return value;
  }
}

/** 仅按明确扩展名推断 MIME，避免把 webp/png/代理图硬标成 image/jpeg 导致 iOS 灵动岛或锁屏拒载 */
export function inferArtworkMimeType(url: string): string | undefined {
  try {
    const pathname = new URL(url, 'https://example.invalid').pathname.toLowerCase();
    if (pathname.endsWith('.png')) return 'image/png';
    if (pathname.endsWith('.webp')) return 'image/webp';
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return 'image/jpeg';
  } catch {
    // ignore
  }
  return undefined;
}

function createMediaImage(src: string, dims: string): MediaImage {
  const type = inferArtworkMimeType(src);
  return type ? { src, sizes: dims, type } : { src, sizes: dims };
}

function metadataKey(song: Pick<QueueItem, 'queueId' | 'name' | 'artist' | 'pic' | 'id' | 'source'> | null): string {
  if (!song) return '';
  return `${song.queueId}|${song.name}|${song.artist}|${song.pic || ''}|${readRoomPureMode() ? '1' : '0'}`;
}

function collectArtworkCandidates(song: Pick<QueueItem, 'id' | 'source' | 'pic'>): {
  syncArtwork: MediaImage[];
  needsAsyncSign: boolean;
  rawEntries: Array<{ src: string; dims: string }>;
} {
  const seen = new Set<string>();
  const syncArtwork: MediaImage[] = [];
  const rawEntries: Array<{ src: string; dims: string }> = [];
  let needsAsyncSign = false;

  for (const entry of ARTWORK_SPECS) {
    const src = toAbsoluteUrl(getCoverUrl(song, entry.size));
    if (!src || seen.has(src)) continue;
    seen.add(src);
    rawEntries.push({ src, dims: entry.dims });
    if (needsApiSign(src)) {
      needsAsyncSign = true;
    } else {
      syncArtwork.push(createMediaImage(src, entry.dims));
    }
  }
  return { syncArtwork, needsAsyncSign, rawEntries };
}

async function resolveSignedArtwork(rawEntries: Array<{ src: string; dims: string }>): Promise<MediaImage[]> {
  const seen = new Set<string>();
  const artwork: MediaImage[] = [];
  for (const entry of rawEntries) {
    let src = entry.src;
    if (needsApiSign(src)) {
      const parsed = new URL(src);
      src = toAbsoluteUrl(await signApiUrl(`${parsed.pathname}${parsed.search}`));
    }
    if (!src || seen.has(src)) continue;
    seen.add(src);
    artwork.push(createMediaImage(src, entry.dims));
  }
  return artwork;
}

function writeMediaMetadata(
  session: MediaSession,
  song: Pick<QueueItem, 'name' | 'artist' | 'album'>,
  pure: boolean,
  artwork: MediaImage[],
): void {
  try {
    session.metadata = new MediaMetadata({
      title: pure ? '正在播放' : (song.name || '未知歌曲'),
      artist: pure ? '' : (song.artist || '未知歌手'),
      album: pure ? 'OpenMusic' : (song.album || 'OpenMusic'),
      artwork: pure ? [] : artwork,
    });
  } catch {
    // MediaMetadata / artwork may fail on some WebViews.
  }
}

/** 原生通知栏用单张封面（优先中等尺寸） */
export async function resolveMediaArtworkUrl(
  song: Pick<QueueItem, 'id' | 'source' | 'pic'> | null,
): Promise<string> {
  if (!song) return '';
  let src = toAbsoluteUrl(getCoverUrl(song, 'medium'));
  if (!src) src = toAbsoluteUrl(getCoverUrl(song, 'full'));
  if (src && needsApiSign(src)) {
    try {
      const parsed = new URL(src);
      src = toAbsoluteUrl(await signApiUrl(`${parsed.pathname}${parsed.search}`));
    } catch {
      // keep unsigned
    }
  }
  return src;
}

export function isMediaSessionSupported(): boolean {
  return Boolean(getMediaSession());
}

/**
 * 更新锁屏/通知栏/灵动岛曲目信息：
 * 优先同步写入标题、歌手和免签封面，避免切歌瞬间 iOS 灵动岛空白或显示旧曲；
 * 支持 force 强制重刷（用于后台切歌、音频 playing 恢复或静音保活轨释放后钉牢系统会话）。
 */
export function updateMediaSessionMetadata(
  song: Pick<QueueItem, 'queueId' | 'name' | 'artist' | 'album' | 'pic' | 'id' | 'source'> | null,
  options?: { force?: boolean },
): void {
  const session = getMediaSession();
  if (!session) return;

  const key = metadataKey(song);
  if (!options?.force && key === lastMetadataKey) return;
  lastMetadataKey = key;

  if (!song) {
    lastSignedArtworkKey = '';
    lastSignedArtwork = [];
    try {
      session.metadata = null;
    } catch {
      // Safari may throw when clearing metadata.
    }
    return;
  }

  const pure = readRoomPureMode();
  if (pure) {
    writeMediaMetadata(session, song, true, []);
    return;
  }

  const { syncArtwork, needsAsyncSign, rawEntries } = collectArtworkCandidates(song);
  const initialArtwork = needsAsyncSign && lastSignedArtworkKey === key && lastSignedArtwork.length > 0
    ? lastSignedArtwork
    : syncArtwork;
  writeMediaMetadata(session, song, false, initialArtwork);

  if (!needsAsyncSign) {
    lastSignedArtworkKey = '';
    lastSignedArtwork = [];
    return;
  }

  const metadataKeySnapshot = key;
  void resolveSignedArtwork(rawEntries).then((artwork) => {
    if (metadataKeySnapshot !== lastMetadataKey) return;
    if (artwork.length === 0) return;
    lastSignedArtworkKey = metadataKeySnapshot;
    lastSignedArtwork = artwork;
    writeMediaMetadata(session, song, false, artwork);
  }).catch(() => {
    // 保留同步阶段写入的文字与公共封面
  });
}

export function updateMediaSessionPlaybackState(
  state: MediaSessionPlaybackState,
  options?: { force?: boolean },
): void {
  const session = getMediaSession();
  if (!session) return;
  if (!options?.force && lastPlaybackState === state) return;
  lastPlaybackState = state;
  try {
    session.playbackState = state;
  } catch {
    // ignore unsupported assignment
  }
}

/** 同步进度到系统媒体控件（灵动岛 / 锁屏进度条） */
export function updateMediaSessionPositionState(
  options: {
    duration: number;
    position: number;
    playbackRate?: number;
  },
  config?: { force?: boolean },
): void {
  const session = getMediaSession();
  if (!session || typeof session.setPositionState !== 'function') return;

  const duration = Number(options.duration);
  const position = Number(options.position);
  const playbackRate = Number(options.playbackRate ?? 1);

  if (!Number.isFinite(duration) || duration <= 0) return;
  if (!Number.isFinite(position) || position < 0) return;
  if (!Number.isFinite(playbackRate) || playbackRate <= 0) return;

  const safePosition = Math.min(Math.max(0, position), duration);
  const key = `${duration.toFixed(1)}|${safePosition.toFixed(1)}|${playbackRate.toFixed(2)}`;
  if (!config?.force && key === lastPositionKey) return;
  lastPositionKey = key;

  try {
    session.setPositionState({
      duration,
      position: safePosition,
      playbackRate,
    });
  } catch {
    // Invalid state combinations throw on some browsers.
  }
}

export function bindMediaSessionActions(handlers: MediaSessionActionHandlers): void {
  const session = getMediaSession();
  if (!session) return;

  const bind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // Older browsers reject unsupported actions.
    }
  };

  bind('play', handlers.play ? (() => handlers.play?.()) : null);
  bind('pause', handlers.pause ? (() => handlers.pause?.()) : null);
  bind('nexttrack', handlers.nexttrack ? (() => handlers.nexttrack?.()) : null);
  bind('previoustrack', handlers.previoustrack ? (() => handlers.previoustrack?.()) : null);
  bind('stop', handlers.stop ? (() => handlers.stop?.()) : null);
  bind('seekbackward', handlers.seekbackward
    ? ((details) => handlers.seekbackward?.(details))
    : null);
  bind('seekforward', handlers.seekforward
    ? ((details) => handlers.seekforward?.(details))
    : null);
  bind('seekto', handlers.seekto
    ? ((details) => handlers.seekto?.(details))
    : null);

  handlersBound = true;
}

export function clearMediaSession(): void {
  const session = getMediaSession();
  if (!session) return;

  if (handlersBound) {
    for (const action of CLEAR_ACTIONS) {
      try {
        session.setActionHandler(action, null);
      } catch {
        // ignore
      }
    }
    handlersBound = false;
  }

  lastMetadataKey = '';
  lastSignedArtworkKey = '';
  lastSignedArtwork = [];
  lastPlaybackState = '';
  lastPositionKey = '';

  try {
    session.playbackState = 'none';
  } catch {
    // ignore
  }
  try {
    session.metadata = null;
  } catch {
    // ignore
  }
  try {
    session.setPositionState?.();
  } catch {
    // Clearing without args is supported in Chromium.
  }
}
