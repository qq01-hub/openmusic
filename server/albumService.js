import { fetchMetingApi, isConfiguredMetingUrl, runWithMetingRequestContext } from './metingUpstream.js';
import { isMusicSourceEnabled } from './musicSources.js';
import { isBlockedMediaHostname } from './mediaProxy.js';

const NETEASE_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://music.163.com/',
};

const QQ_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Referer: 'https://y.qq.com/',
};

const VALID_PLATFORMS = ['netease', 'qq', 'kugou', 'qishui'];
const ALBUM_META_CACHE_TTL_MS = 30 * 60 * 1000;
const ALBUM_META_CACHE_MAX = 256;
const albumMetaCache = new Map();

function readAlbumMetaCache(key) {
  const entry = albumMetaCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    albumMetaCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeAlbumMetaCache(key, value) {
  if (!value) return;
  albumMetaCache.delete(key);
  albumMetaCache.set(key, { value, expiresAt: Date.now() + ALBUM_META_CACHE_TTL_MS });
  while (albumMetaCache.size > ALBUM_META_CACHE_MAX) {
    const oldest = albumMetaCache.keys().next().value;
    if (oldest === undefined) break;
    albumMetaCache.delete(oldest);
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function platformToMusicSource(platform) {
  const normalized = String(platform || '').trim().toLowerCase();
  if (normalized === 'qq' || normalized === 'tencent') return 'tencent';
  if (normalized === 'netease' || normalized === 'kugou' || normalized === 'qishui') return normalized;
  return '';
}

export function musicSourceToPlatform(source) {
  const normalized = String(source || '').trim().toLowerCase();
  if (normalized === 'tencent' || normalized === 'qq') return 'qq';
  if (normalized === 'netease' || normalized === 'kugou' || normalized === 'qishui') return normalized;
  return '';
}

function extractUrlFromText(input) {
  const text = String(input || '').trim();
  const match = text.match(/https?:\/\/[^\s\u4e00-\u9fff「」《》“”"'<>]+/i);
  return match ? match[0].replace(/[.,;，。；)）\]]+$/, '') : text;
}

export function formatAlbumPublishTime(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed === '0') return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    if (/^\d{4}\.\d{2}\.\d{2}/.test(trimmed)) return trimmed.slice(0, 10).replace(/\./g, '-');
    if (/^\d{10,13}$/.test(trimmed)) {
      const ms = trimmed.length === 10 ? Number(trimmed) * 1000 : Number(trimmed);
      if (Number.isFinite(ms) && ms > 0) return new Date(ms).toISOString().slice(0, 10);
    }
    return trimmed.slice(0, 32);
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const ms = value < 1e11 ? value * 1000 : value;
    return new Date(ms).toISOString().slice(0, 10);
  }
  return '';
}

export function parseAlbumInput(platform, input) {
  const text = String(input || '').trim();
  if (!text) return null;
  const normPlatform = musicSourceToPlatform(platform);

  if (normPlatform === 'netease') {
    if (/^\d{1,20}$/.test(text)) return text;
    const url = extractUrlFromText(text);
    if (!/music\.163\.com/i.test(url)) return null;
    try {
      const parsed = new URL(url);
      if (!/(?:^|\.)music\.163\.com$/i.test(parsed.hostname)) return null;
      const pathMatch = parsed.pathname.match(/\/album\/(\d{1,20})(?:\/|$)/i);
      if (pathMatch) return pathMatch[1];
      if (/\/album\/?$/i.test(parsed.pathname)) {
        const qid = String(parsed.searchParams.get('id') || '').trim();
        if (/^\d{1,20}$/.test(qid)) return qid;
      }
      if (parsed.hash) {
        const hashBody = parsed.hash.replace(/^#/, '');
        const hashUrl = new URL(hashBody.startsWith('/') ? hashBody : `/${hashBody}`, 'https://music.163.com');
        const hashPathMatch = hashUrl.pathname.match(/\/album\/(\d{1,20})(?:\/|$)/i);
        if (hashPathMatch) return hashPathMatch[1];
        if (/\/album\/?$/i.test(hashUrl.pathname)) {
          const hid = String(hashUrl.searchParams.get('id') || '').trim();
          if (/^\d{1,20}$/.test(hid)) return hid;
        }
      }
    } catch {
      // Fall back to regex below for malformed share strings.
    }
    const match = url.match(/album\/(\d{1,20})/i)
      || url.match(/album\?(?:[^#]*&)?id=(\d{1,20})/i)
      || url.match(/#\/(?:m\/)?album\?(?:[^#]*&)?id=(\d{1,20})/i);
    return match ? match[1] : null;
  }

  if (normPlatform === 'qq') {
    if (/^[A-Za-z0-9]{4,32}$/.test(text)) return text;
    const url = extractUrlFromText(text);
    if (!/\.qq\.com/i.test(url)) return null;
    const match = url.match(/\/albumDetail\/([A-Za-z0-9]{4,32})/i)
      || url.match(/\/album\/([A-Za-z0-9]{4,32})(?:\.html|[?#]|$)/i)
      || url.match(/[?&](?:albummid|albumMid|albumid|albumId)=([A-Za-z0-9]{4,32})/i);
    return match ? match[1] : null;
  }

  if (normPlatform === 'kugou') {
    if (/^\d{1,20}$/.test(text)) return text;
    const url = extractUrlFromText(text);
    if (!/kugou\.com/i.test(url)) return null;
    const match = url.match(/album\/(?:info\/)?(\d{1,20})/i)
      || url.match(/[?&](?:albumid|album_id|id)=(\d{1,20})/i);
    return match ? match[1] : null;
  }

  if (normPlatform === 'qishui') {
    if (/^[A-Za-z0-9_-]{3,64}$/.test(text)) return text;
    const url = extractUrlFromText(text);
    if (!/qishui\.|luna\.|douyin\./i.test(url)) return null;
    const match = url.match(/album[/_-]([A-Za-z0-9_-]{3,64})/i)
      || url.match(/[?&](?:album_id|id)=([A-Za-z0-9_-]{3,64})/i);
    return match ? match[1] : null;
  }

  return null;
}

function normalizeArtistNames(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item.trim() : String(item?.name || item?.singerName || '').trim()))
      .filter(Boolean)
      .join(' / ');
  }
  if (typeof raw === 'object') {
    return String(raw.name || raw.nickname || '').trim();
  }
  return '';
}

function safeImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/api/')) return raw;
  const candidate = raw.startsWith('//') ? `https:${raw}` : raw;
  if (!/^https?:\/\//i.test(candidate)) return '';
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
    if (isConfiguredMetingUrl(candidate)) {
      const query = new URLSearchParams();
      for (const name of ['server', 'id', 'type', 'quality', 'format', 'limit', 'page', 'offset', 'fm']) {
        if (parsed.searchParams.has(name)) query.set(name, parsed.searchParams.get(name));
      }
      const qs = query.toString();
      return qs ? `/api/meting?${qs}` : '';
    }
    if (isBlockedMediaHostname(parsed.hostname) || (!parsed.hostname.includes('.') && !parsed.hostname.includes(':'))) {
      return '';
    }
    return parsed.protocol === 'http:' ? `https://${parsed.host}${parsed.pathname}${parsed.search}` : parsed.toString();
  } catch {
    return '';
  }
}

function safeMetingAuxUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return undefined;
  if (raw.startsWith('/api/')) return raw;
  if (!/^https?:\/\//i.test(raw)) return undefined;
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return undefined;
    if (isConfiguredMetingUrl(raw)) {
      const query = new URLSearchParams();
      for (const name of ['server', 'id', 'type', 'quality', 'format', 'limit', 'page', 'offset', 'fm']) {
        if (parsed.searchParams.has(name)) query.set(name, parsed.searchParams.get(name));
      }
      const qs = query.toString();
      return qs ? `/api/meting?${qs}` : undefined;
    }
    if (isBlockedMediaHostname(parsed.hostname) || (!parsed.hostname.includes('.') && !parsed.hostname.includes(':'))) {
      return undefined;
    }
    return raw;
  } catch {
    return undefined;
  }
}

export function normalizeAlbumSearchItem(raw, platform) {
  if (!raw || typeof raw !== 'object') return null;
  const normPlatform = musicSourceToPlatform(platform || raw.source);
  const source = platformToMusicSource(normPlatform);
  if (!normPlatform || !source) return null;

  const id = String(
    raw.id || raw.albumMID || raw.albumMid || raw.albummid || raw.album_mid
    || raw.albumID || raw.albumId || raw.albumid || raw.album_id || '',
  ).trim();
  if (!id) return null;

  const name = String(raw.name || raw.title || raw.albumName || raw.albumname || '未知专辑').trim().slice(0, 200);
  const artist = (
    normalizeArtistNames(raw.artist)
    || normalizeArtistNames(raw.author)
    || normalizeArtistNames(raw.artists)
    || normalizeArtistNames(raw.singerName)
    || normalizeArtistNames(raw.singer)
    || normalizeArtistNames(raw.singer_list)
    || ''
  ).slice(0, 200);

  let pic = safeImageUrl(raw.pic || raw.cover || raw.coverImgUrl || raw.picUrl || raw.blurPicUrl || raw.albumPic || raw.img);
  if (!pic && source === 'tencent' && /[A-Za-z]/.test(id)) {
    pic = `https://y.gtimg.cn/music/photo_new/T002R300x300M000${id}.jpg`;
  }

  const rawCount = Number(raw.trackCount ?? raw.size ?? raw.song_count ?? raw.songcount ?? raw.track_count ?? raw.count_tracks ?? 0);
  const trackCount = Number.isFinite(rawCount) && rawCount >= 0 ? Math.min(10000, Math.floor(rawCount)) : 0;
  const publishTime = formatAlbumPublishTime(raw.publishTime ?? raw.publicTime ?? raw.publish_time ?? raw.release_date ?? raw.aDate);
  const company = String(raw.company || '').trim().slice(0, 100);

  return {
    id,
    platform: normPlatform,
    source,
    name,
    artist,
    pic,
    coverImgUrl: pic,
    trackCount,
    ...(publishTime ? { publishTime } : {}),
    ...(company ? { company } : {}),
  };
}

function extractIdFromApiUrl(url) {
  const match = String(url || '').match(/[?&]id=([^&]+)/i);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function normalizeAlbumSong(raw, source, fallbackAlbum = {}, options = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || raw.songmid || raw.mid || '').trim() || extractIdFromApiUrl(raw.url);
  if (!id) return null;
  const durationUnit = options.durationUnit || 'auto';
  const rawDuration = Number(raw.duration ?? raw.dt ?? raw.interval ?? raw.time);
  let duration;
  if (Number.isFinite(rawDuration) && rawDuration > 0) {
    if (durationUnit === 'ms') {
      duration = Math.round(rawDuration);
    } else if (durationUnit === 'sec') {
      duration = Math.round(rawDuration * 1000);
    } else {
      duration = Math.round(rawDuration < 10_000 ? rawDuration * 1000 : rawDuration);
    }
  }
  const artist = normalizeArtistNames(raw.artist ?? raw.author ?? raw.ar ?? raw.artists ?? raw.singer) || fallbackAlbum.artist || '未知歌手';
  const albumName = String(
    (typeof raw.album === 'object' ? raw.album?.name : raw.album)
    || raw.album_name || raw.albumname || raw.al?.name || fallbackAlbum.name || '',
  ).trim();
  const pic = safeImageUrl(
    raw.pic || raw.cover || raw.al?.picUrl
    || (source === 'tencent' && (raw.albummid || raw.album?.mid)
      ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${raw.albummid || raw.album?.mid}.jpg`
      : '')
    || fallbackAlbum.pic,
  );
  return {
    id,
    source,
    name: String(raw.name || raw.title || raw.songname || '未知歌曲').trim(),
    artist,
    album: albumName,
    pic,
    duration,
    lrc: safeMetingAuxUrl(raw.lrc),
  };
}

/** 网易云公开专辑搜索兜底（仅当上游 Meting-API 尚未升级支持 search_album 时启用） */
async function fallbackSearchNeteaseAlbums(keyword, fetchImpl = fetch) {
  try {
    const params = new URLSearchParams({ s: keyword, type: '10', limit: '30', offset: '0' });
    const res = await fetchWithTimeout(
      `https://music.163.com/api/search/get/web?${params.toString()}`,
      { method: 'POST', headers: NETEASE_HEADERS },
      8000,
      fetchImpl,
    );
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      return [];
    }
    const data = await res.json();
    const albums = Array.isArray(data?.result?.albums) ? data.result.albums : [];
    return albums.map((item) => normalizeAlbumSearchItem(item, 'netease')).filter(Boolean);
  } catch {
    return [];
  }
}

/** QQ 音乐公开专辑搜索兜底（仅当上游 Meting-API 尚未升级支持 search_album 时启用） */
async function fallbackSearchQqAlbums(keyword, fetchImpl = fetch) {
  try {
    const payload = {
      req: {
        method: 'DoSearchForQQMusicDesktop',
        module: 'music.search.SearchCgiService',
        param: { query: keyword, page_num: 1, num_per_page: 30, search_type: 2 },
      },
      comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
    };
    const res = await fetchWithTimeout(
      `https://u.y.qq.com/cgi-bin/musicu.fcg?data=${encodeURIComponent(JSON.stringify(payload))}`,
      { headers: QQ_HEADERS },
      8000,
      fetchImpl,
    );
    if (res.ok) {
      const json = await res.json();
      const list = json?.req?.data?.body?.album?.list;
      if (Array.isArray(list) && list.length > 0) {
        return list.map((item) => normalizeAlbumSearchItem(item, 'qq')).filter(Boolean);
      }
    } else {
      await res.body?.cancel?.().catch(() => {});
    }
  } catch {
    // 尝试旧版公开搜索兜底
  }
  try {
    const params = new URLSearchParams({ p: '1', n: '30', w: keyword, t: '8', format: 'json' });
    const res = await fetchWithTimeout(
      `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?${params.toString()}`,
      { headers: QQ_HEADERS },
      8000,
      fetchImpl,
    );
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      return [];
    }
    const json = await res.json();
    const list = json?.data?.album?.list;
    return Array.isArray(list) ? list.map((item) => normalizeAlbumSearchItem(item, 'qq')).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function fetchNeteaseAlbumPublic(albumId, fetchImpl = fetch) {
  const cacheKey = `netease:${albumId}`;
  const res = await fetchWithTimeout(
    `https://music.163.com/api/v1/album/${encodeURIComponent(albumId)}`,
    { headers: NETEASE_HEADERS },
    10000,
    fetchImpl,
  );
  if (!res.ok) {
    await res.body?.cancel?.().catch(() => {});
    return null;
  }
  const data = await res.json();
  if (Number(data?.code) !== 200 || !data?.album) return null;
  const meta = normalizeAlbumSearchItem(data.album, 'netease');
  if (meta) writeAlbumMetaCache(cacheKey, meta);
  const songs = (Array.isArray(data.songs) ? data.songs : [])
    .map((song) => normalizeAlbumSong(song, 'netease', meta || {}, { durationUnit: 'ms' }))
    .filter(Boolean);
  return { meta, songs };
}

async function fetchQqAlbumPublic(albumId, fetchImpl = fetch) {
  const cacheKey = `qq:${albumId}`;
  const isNumeric = /^\d+$/.test(albumId);
  try {
    const param = isNumeric
      ? { albumId: Number(albumId), begin: 0, num: 100, order: 2 }
      : { albumMid: albumId, begin: 0, num: 100, order: 2 };
    const payload = {
      req_1: {
        module: 'music.musichallAlbum.AlbumSongList',
        method: 'GetAlbumSongList',
        param,
      },
      req_2: {
        module: 'music.musichallAlbum.AlbumInfoServer',
        method: 'GetAlbumDetail',
        param: isNumeric ? { albumId: Number(albumId) } : { albumMid: albumId },
      },
      comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
    };
    const res = await fetchWithTimeout(
      `https://u.y.qq.com/cgi-bin/musicu.fcg?data=${encodeURIComponent(JSON.stringify(payload))}`,
      { headers: QQ_HEADERS },
      10000,
      fetchImpl,
    );
    if (res.ok) {
      const json = await res.json();
      const songEntries = json?.req_1?.data?.songList || [];
      const info = json?.req_2?.data?.basicInfo || {};
      const singerInfo = json?.req_2?.data?.singer?.singerList || [];
      if (Array.isArray(songEntries) && songEntries.length > 0) {
        const resolvedMid = info.albumMid || songEntries[0]?.songInfo?.album?.mid || albumId;
        const meta = normalizeAlbumSearchItem({
          id: resolvedMid,
          name: info.albumName || songEntries[0]?.songInfo?.album?.name || 'QQ专辑',
          artist: normalizeArtistNames(singerInfo) || normalizeArtistNames(songEntries[0]?.songInfo?.singer),
          pic: resolvedMid && /[A-Za-z]/.test(String(resolvedMid))
            ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${resolvedMid}.jpg`
            : '',
          trackCount: Number(json?.req_1?.data?.totalNum || songEntries.length),
          publishTime: info.publishDate || '',
        }, 'qq');
        if (meta) writeAlbumMetaCache(cacheKey, meta);
        const songs = songEntries
          .map((entry) => normalizeAlbumSong(entry?.songInfo || entry, 'tencent', meta || {}, { durationUnit: 'sec' }))
          .filter(Boolean);
        return { meta, songs };
      }
    } else {
      await res.body?.cancel?.().catch(() => {});
    }
  } catch {
    // 尝试旧版公开接口
  }
  try {
    const params = new URLSearchParams({
      ...(isNumeric ? { albumid: albumId } : { albummid: albumId }),
      format: 'json',
    });
    const res = await fetchWithTimeout(
      `https://c.y.qq.com/v8/fcg-bin/fcg_v8_album_info_cp.fcg?${params.toString()}`,
      { headers: QQ_HEADERS },
      10000,
      fetchImpl,
    );
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      return null;
    }
    const json = await res.json();
    const d = json?.data;
    if (!d) return null;
    const meta = normalizeAlbumSearchItem({
      id: d.mid || albumId,
      name: d.name || 'QQ专辑',
      artist: d.singername || '',
      trackCount: Number(d.total || d.list?.length || 0),
      publishTime: d.aDate || '',
      company: d.company || '',
    }, 'qq');
    if (meta) writeAlbumMetaCache(cacheKey, meta);
    const songs = (Array.isArray(d.list) ? d.list : [])
      .map((song) => normalizeAlbumSong(song, 'tencent', meta || {}, { durationUnit: 'sec' }))
      .filter(Boolean);
    return { meta, songs };
  } catch {
    return null;
  }
}

async function fetchAlbumMetaLightweight(platform, albumId, fetchImpl = fetch) {
  const cacheKey = `${platform}:${albumId}`;
  const cached = readAlbumMetaCache(cacheKey);
  if (cached) return cached;
  if (platform === 'netease') {
    const data = await fetchNeteaseAlbumPublic(albumId, fetchImpl).catch(() => null);
    return data?.meta || null;
  }
  if (platform === 'qq') {
    const data = await fetchQqAlbumPublic(albumId, fetchImpl).catch(() => null);
    return data?.meta || null;
  }
  return null;
}

function interleaveAlbums(...groups) {
  const merged = [];
  const seen = new Set();
  const max = Math.max(0, ...groups.map((g) => g.length));
  for (let i = 0; i < max; i += 1) {
    for (const group of groups) {
      if (i >= group.length) continue;
      const item = group[i];
      const key = `${item.platform}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

async function searchSinglePlatformAlbums({
  platform,
  keyword,
  fetchApi = fetchMetingApi,
  fallbackFetch = fetch,
}) {
  const source = platformToMusicSource(platform);
  if (!source) return [];

  let fallbackNeeded = false;
  try {
    const response = await fetchApi({ server: source, type: 'search_album', id: keyword }, {}, 10000);
    if (response.ok) {
      const raw = await response.json();
      const list = Array.isArray(raw) ? raw : [];
      const normalized = list.map((item) => normalizeAlbumSearchItem(item, platform)).filter(Boolean);
      if (normalized.length > 0) {
        for (const item of normalized) {
          writeAlbumMetaCache(`${item.platform}:${item.id}`, item);
        }
        return normalized;
      }
      fallbackNeeded = platform === 'netease' || platform === 'qq';
    } else {
      const status = response.status;
      await response.body?.cancel?.().catch(() => {});
      if (status === 400 || status === 404 || status === 501) {
        fallbackNeeded = true;
      } else {
        return [];
      }
    }
  } catch {
    fallbackNeeded = platform === 'netease' || platform === 'qq';
  }

  if (!fallbackNeeded) return [];
  if (platform === 'netease') {
    const items = await fallbackSearchNeteaseAlbums(keyword, fallbackFetch);
    for (const item of items) writeAlbumMetaCache(`netease:${item.id}`, item);
    return items;
  }
  if (platform === 'qq') {
    const items = await fallbackSearchQqAlbums(keyword, fallbackFetch);
    for (const item of items) writeAlbumMetaCache(`qq:${item.id}`, item);
    return items;
  }
  return [];
}

export async function searchAlbums({
  keyword,
  channel = 'all',
  page = 1,
  limit = 20,
  enabledSources,
  filterAlbums,
  context = {},
  fetchApi = fetchMetingApi,
  withContext = runWithMetingRequestContext,
  fallbackFetch = fetch,
}) {
  const trimmed = String(keyword || '').trim().slice(0, 80);
  const safePage = Math.max(1, parseInt(String(page || '1'), 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, parseInt(String(limit || '20'), 10) || 20));
  if (!trimmed) {
    return { albums: [], total: 0, page: safePage, limit: safeLimit };
  }

  const normalizedChannel = String(channel || 'all').trim().toLowerCase();
  const targetPlatforms = normalizedChannel === 'all'
    ? VALID_PLATFORMS
    : VALID_PLATFORMS.includes(normalizedChannel)
      ? [normalizedChannel]
      : VALID_PLATFORMS;

  const activePlatforms = targetPlatforms.filter((plat) => (
    !enabledSources || isMusicSourceEnabled(platformToMusicSource(plat), enabledSources)
  ));
  if (activePlatforms.length === 0) {
    return { albums: [], total: 0, page: safePage, limit: safeLimit };
  }

  const settled = await withContext(
    {
      userId: context.userId || '',
      userNickname: context.userNickname || '',
      roomId: context.roomId || '',
      roomName: context.roomName || '',
      songId: '',
    },
    () => Promise.allSettled(
      activePlatforms.map((platform) => searchSinglePlatformAlbums({
        platform,
        keyword: trimmed,
        fetchApi,
        fallbackFetch,
      })),
    ),
  );

  const groups = settled.map((item) => (item.status === 'fulfilled' ? item.value : []));
  const merged = interleaveAlbums(...groups);
  const filtered = typeof filterAlbums === 'function' ? filterAlbums(merged) : merged;
  const start = (safePage - 1) * safeLimit;

  return {
    albums: filtered.slice(start, start + safeLimit),
    total: filtered.length,
    page: safePage,
    limit: safeLimit,
  };
}

export async function importAlbum({
  platform,
  input,
  hintAlbum = null,
  context = {},
  fetchApi = fetchMetingApi,
  withContext = runWithMetingRequestContext,
  fallbackFetch = fetch,
}) {
  const normPlatform = musicSourceToPlatform(platform);
  const source = platformToMusicSource(normPlatform);
  if (!normPlatform || !source) {
    throw new Error('不支持的音乐平台');
  }
  const albumId = parseAlbumInput(normPlatform, input);
  if (!albumId) {
    throw new Error('无法识别专辑链接或 ID');
  }

  const cachedMeta = readAlbumMetaCache(`${normPlatform}:${albumId}`);
  const safeHint = hintAlbum && typeof hintAlbum === 'object'
    ? {
        name: String(hintAlbum.name || '').trim().slice(0, 200),
        artist: String(hintAlbum.artist || '').trim().slice(0, 200),
        pic: safeImageUrl(hintAlbum.pic || hintAlbum.coverImgUrl),
        publishTime: formatAlbumPublishTime(hintAlbum.publishTime),
      }
    : null;
  // Meting 网易/QQ 专辑曲目 duration 为毫秒，酷狗/汽水为秒，按契约精确换算避免短曲误放大 1000 倍
  const metingDurationUnit = (source === 'netease' || source === 'tencent') ? 'ms' : 'sec';

  let songs = [];
  let resolvedMeta = null;
  let metingUnsupported = false;

  try {
    const response = await withContext(
      {
        userId: context.userId || '',
        userNickname: context.userNickname || '',
        roomId: context.roomId || '',
        roomName: context.roomName || '',
        songId: '',
      },
      () => fetchApi({ server: source, type: 'album', id: albumId }, {}, 15000),
    );
    if (response.ok) {
      const raw = await response.json();
      const rawSongs = Array.isArray(raw) ? raw : (Array.isArray(raw?.songs) ? raw.songs : []);
      if (raw && !Array.isArray(raw) && raw.album) {
        resolvedMeta = normalizeAlbumSearchItem(raw.album, normPlatform);
      }
      songs = rawSongs
        .map((item) => normalizeAlbumSong(item, source, cachedMeta || {}, { durationUnit: metingDurationUnit }))
        .filter(Boolean);
    } else {
      const status = response.status;
      await response.body?.cancel?.().catch(() => {});
      if (status === 400 || status === 404 || status === 501) {
        metingUnsupported = true;
      } else {
        throw new Error(`专辑获取失败（HTTP ${status}）`);
      }
    }
  } catch (error) {
    if (normPlatform === 'netease' || normPlatform === 'qq') {
      metingUnsupported = true;
    } else {
      throw error;
    }
  }

  if (songs.length === 0 && metingUnsupported) {
    if (normPlatform === 'netease') {
      const fallback = await fetchNeteaseAlbumPublic(albumId, fallbackFetch);
      if (fallback) {
        resolvedMeta = fallback.meta;
        songs = fallback.songs;
      }
    } else if (normPlatform === 'qq') {
      const fallback = await fetchQqAlbumPublic(albumId, fallbackFetch);
      if (fallback) {
        resolvedMeta = fallback.meta;
        songs = fallback.songs;
      }
    } else {
      throw new Error('当前音源服务暂未支持该平台专辑解析，请升级 Meting-API 后重试');
    }
  }

  if (!resolvedMeta && !cachedMeta?.name && (normPlatform === 'netease' || normPlatform === 'qq')) {
    resolvedMeta = await fetchAlbumMetaLightweight(normPlatform, albumId, fallbackFetch);
  }

  const cleanRealAlbumName = (value) => {
    const text = String(value || '').trim();
    return text && text !== '未知专辑' ? text : '';
  };
  const firstSong = songs[0] || {};
  const upstreamName = cleanRealAlbumName(resolvedMeta?.name)
    || cleanRealAlbumName(firstSong.album)
    || cleanRealAlbumName(cachedMeta?.name)
    || '';
  const upstreamArtist = resolvedMeta?.artist || cachedMeta?.artist || firstSong.artist || '';
  const upstreamPic = resolvedMeta?.pic || cachedMeta?.pic || firstSong.pic || '';
  const upstreamPublishTime = resolvedMeta?.publishTime || cachedMeta?.publishTime || '';
  const upstreamCompany = resolvedMeta?.company || cachedMeta?.company || '';

  // 共享进程缓存仅写入上游搜索或详情确认的字段，严禁写入客户端 hintAlbum 或占位名「未知专辑」
  if (resolvedMeta || upstreamName || upstreamArtist || upstreamPic) {
    const cacheId = String(resolvedMeta?.id || albumId).trim();
    if (cacheId) {
      writeAlbumMetaCache(`${normPlatform}:${cacheId}`, {
        id: cacheId,
        platform: normPlatform,
        source,
        name: upstreamName,
        artist: upstreamArtist,
        pic: upstreamPic,
        coverImgUrl: upstreamPic,
        trackCount: songs.length || resolvedMeta?.trackCount || cachedMeta?.trackCount || 0,
        ...(upstreamPublishTime ? { publishTime: upstreamPublishTime } : {}),
        ...(upstreamCompany ? { company: upstreamCompany } : {}),
      });
    }
  }

  // 客户端提示仅作为当前响应缺少上游字段时的展示补全，曲目级同样优先采用上游已确认的专辑名与封面
  const effectiveAlbumName = upstreamName || safeHint?.name || '';
  const effectiveAlbumPic = upstreamPic || safeHint?.pic || '';
  const album = normalizeAlbumSearchItem({
    id: resolvedMeta?.id || albumId,
    name: effectiveAlbumName || '未知专辑',
    artist: upstreamArtist || safeHint?.artist || '',
    pic: effectiveAlbumPic,
    trackCount: songs.length || resolvedMeta?.trackCount || cachedMeta?.trackCount || 0,
    publishTime: upstreamPublishTime || safeHint?.publishTime || '',
    company: upstreamCompany,
  }, normPlatform);

  const responseSongs = (effectiveAlbumName || effectiveAlbumPic)
    ? songs.map((song) => ({
        ...song,
        album: song.album || effectiveAlbumName,
        pic: song.pic || effectiveAlbumPic,
      }))
    : songs;

  return {
    album: album || {
      id: albumId,
      platform: normPlatform,
      source,
      name: upstreamName || safeHint?.name || '未知专辑',
      artist: upstreamArtist || safeHint?.artist || '',
      pic: upstreamPic || safeHint?.pic || '',
      coverImgUrl: upstreamPic || safeHint?.pic || '',
      trackCount: songs.length,
    },
    songs: responseSongs,
    total: responseSongs.length,
  };
}
