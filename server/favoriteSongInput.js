import { sanitizeChatSongCard } from './chatSongCard.js';

const MAX_CATEGORY_LENGTH = 30;
const VALID_ALBUM_SOURCES = new Set(['netease', 'tencent', 'kugou', 'qishui']);

function sanitizeAlbumPicUrl(value) {
  const url = String(value || '').trim();
  if (!url || url.length > 1000) return '';
  if (url.startsWith('/api/')) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeFavoriteAlbumInput(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = String(raw.id || '').trim();
  const rawSource = String(raw.source || raw.platform || '').trim().toLowerCase();
  const source = rawSource === 'qq' ? 'tencent' : rawSource;
  const name = String(raw.name || raw.title || '').trim().slice(0, 200);
  if (!id || id.length > 128 || !/^[A-Za-z0-9_.:-]{1,128}$/u.test(id)) return null;
  if (!VALID_ALBUM_SOURCES.has(source)) return null;
  if (!name) return null;

  const artist = String(raw.artist || raw.author || '').trim().slice(0, 200);
  const pic = sanitizeAlbumPicUrl(raw.pic || raw.coverImgUrl || raw.cover || '');
  const rawTrackCount = Number(raw.trackCount);
  const trackCount = Number.isFinite(rawTrackCount) && rawTrackCount >= 0
    ? Math.min(10000, Math.floor(rawTrackCount))
    : undefined;
  const publishTime = String(raw.publishTime || '').trim().slice(0, 32);
  const savedAt = Number.isFinite(Number(raw.savedAt)) && Number(raw.savedAt) > 0
    ? Math.floor(Number(raw.savedAt))
    : Date.now();

  return {
    id,
    source,
    name,
    artist,
    ...(pic ? { pic } : {}),
    ...(trackCount !== undefined ? { trackCount } : {}),
    ...(publishTime ? { publishTime } : {}),
    savedAt,
  };
}

export function sanitizeFavoriteSongInput(raw) {
  const song = sanitizeChatSongCard(raw);
  if (!song) return null;
  const rawCategory = String(raw?.category || '').trim();
  const category = rawCategory.length <= MAX_CATEGORY_LENGTH ? rawCategory : '';
  const isCloud = song.source === 'netease' && raw?.isCloud === true;
  return {
    ...song,
    ...(isCloud ? { isCloud: true } : {}),
    ...(category ? { category } : {}),
  };
}
