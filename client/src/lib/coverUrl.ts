export type CoverSize = 'tiny' | 'thumb' | 'medium' | 'full';

export const COVER_SIZE_PX: Record<Exclude<CoverSize, 'full'>, number> = {
  tiny: 48,
  thumb: 96,
  medium: 320,
};

const FULL_COVER_PX = 1024;

const FALLBACK_GRADIENT_PAIRS: ReadonlyArray<readonly [string, string, string]> = [
  ['#2a1c2e', '#141826', '#d88ca8'],
  ['#1b263b', '#0f1722', '#7da8e6'],
  ['#2b2118', '#151318', '#e0a46c'],
  ['#182b29', '#10181d', '#6cc9b4'],
  ['#231f38', '#121320', '#9e8df0'],
  ['#2c1d21', '#141318', '#e88388'],
];

const fallbackSvgCache = new Map<string, string>();

function buildGradientFallbackSvg(seed = ''): string {
  const cached = fallbackSvgCache.get(seed);
  if (cached) return cached;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const [c1, c2, noteColor] = FALLBACK_GRADIENT_PAIRS[(hash >>> 0) % FALLBACK_GRADIENT_PAIRS.length];
  const svg = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="32" r="18" fill="none" stroke="${noteColor}" stroke-opacity="0.16" stroke-width="1.2"/><text x="32" y="38" text-anchor="middle" fill="${noteColor}" fill-opacity="0.58" font-family="system-ui,sans-serif" font-size="18">♪</text></svg>`,
  )}`;
  if (fallbackSvgCache.size < 128) fallbackSvgCache.set(seed, svg);
  return svg;
}

function appendMetingThumbParam(url: string, px = 320): string {
  const idx = url.indexOf('?');
  const params = new URLSearchParams(idx >= 0 ? url.slice(idx + 1) : '');
  if (params.get('type') !== 'pic') return url;
  // 按尺寸分桶请求封面：列表缩略图统一走 96px，房间/播放器走 320px，全屏舞台走 1024px 高清图
  const bucket = px <= 96 ? 96 : px <= 320 ? 320 : FULL_COVER_PX;
  params.set('size', String(bucket));
  return `${url.split('?')[0]}?${params.toString()}`;
}

function resizeMediaProxyUrl(url: string, px: number): string {
  const queryStart = url.indexOf('?');
  if (queryStart < 0) return url;

  const params = new URLSearchParams(url.slice(queryStart + 1));
  const rawInner = params.get('url');
  if (!rawInner) return url;

  const resizedInner = resizeDirectCoverUrl(rawInner, px);
  params.set('url', resizedInner);
  params.set('size', String(px));
  return `${url.slice(0, queryStart)}?${params.toString()}`;
}

function stripNeteaseParam(url: string): string {
  if (!/param=\d+y\d+/i.test(url)) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete('param');
    return parsed.toString();
  } catch {
    return url
      .replace(/([?&])param=\d+y\d+/gi, '$1')
      .replace(/\?&/, '?')
      .replace(/[?&]$/, '')
      .replace(/\?$/, '');
  }
}

function resizeQqCover(url: string, px: number): string {
  if (!/\.gtimg\.(?:com|cn)\/music\/photo_new\//i.test(url) && !/y\.qq\.com\/music\/photo_new\//i.test(url)) {
    return url;
  }
  const target = px <= 150 ? 150 : px <= 320 ? 300 : 800;
  if (/T00[123](?:R\d+x\d+)?M000/i.test(url)) {
    return url.replace(/T00([123])(?:R\d+x\d+)?(M000)/i, (_, kind: string, m000: string) => {
      const prefix = kind === '1' ? 'T001' : 'T002';
      return `${prefix}R${target}x${target}${m000}`;
    });
  }
  if (/\d+x\d+/.test(url)) return url.replace(/\d+x\d+/g, `${target}x${target}`);
  return url;
}

const KUGOU_COVER_HOST_RE = /(?:^|\.|\/)(?:kugou\.com|kugou\.net|kgimg\.com|kgimg\.net|kgcdn\.com)(?:\/|:|$)/i;

function resizeKugouCover(url: string, px: number): string {
  if (!KUGOU_COVER_HOST_RE.test(url)) return url;
  const bucket = px <= 64 ? 64 : px <= 120 ? 120 : px <= 240 ? 240 : px <= 400 ? 400 : FULL_COVER_PX;
  const stdResized = url.replace(/(\/(?:stdmusic|softhead)\/)(\d+)(\/)/i, `$1${bucket}$3`);
  if (stdResized !== url) return stdResized;
  const resized = url.replace(/\/(\d+)\//, `/${bucket}/`);
  if (resized !== url) return resized;
  return url.replace(/\/(1024|1000|720|480|400|240|200|150|120|64)\//, `/${bucket}/`);
}

function resizeQishuiCover(url: string, px: number): string {
  if (!/douyinpic\.com/i.test(url)) return url;
  const target = px <= 120 ? 120 : px <= 320 ? 300 : 1080;
  const c5 = url.replace(/(~c5_)\d+x\d+(\.)/i, `$1${target}x${target}$2`);
  if (c5 !== url) return c5;
  return url.replace(/(~tplv-[^:?#]+?:)\d+:\d+(\.)/i, `$1${target}:${target}$2`);
}

function resizeDirectCoverUrl(url: string, px: number): string {
  if (!url) return url;

  if (/music\.126\.net|126\.net/i.test(url)) {
    return stripNeteaseParam(url);
  }

  let next = resizeQqCover(url, px);
  if (next !== url) return next;

  next = resizeKugouCover(url, px);
  if (next !== url) return next;

  next = resizeQishuiCover(url, px);
  if (next !== url) return next;

  if (/param=\d+y\d+/i.test(url)) {
    return stripNeteaseParam(url);
  }

  if (/thumbnail=\d+/i.test(url)) {
    return url.replace(/thumbnail=\d+/gi, `thumbnail=${px}`);
  }

  return url;
}

/**
 * HTTPS 页面上的 http 封面直链会被手机浏览器按混合内容拦截（桌面 Chrome 会自动升级图片协议，
 * 手机端多数浏览器不会，表现为热榜/队列封面整片空白）
 * 网易/QQ 等音乐 CDN 支持 https，直接升协议；酷狗部分节点 https 证书不可靠（与服务端
 * preferHttpsMediaUrl 保持一致），改走同源 media-proxy
 */
export function upgradeInsecureCoverUrl(url: string): string {
  if (!/^http:\/\//i.test(url)) return url;
  if (typeof window === 'undefined' || window.location.protocol !== 'https:') return url;
  if (KUGOU_COVER_HOST_RE.test(url)) {
    return `/api/media-proxy?url=${encodeURIComponent(url)}`;
  }
  return `https://${url.slice('http://'.length)}`;
}

const resizedCoverUrlCache = new Map<string, string>();

export function resizeCoverUrl(url: string, size: CoverSize = 'full'): string {
  if (!url) return url;
  const cacheKey = `${size}\0${url}`;
  const cached = resizedCoverUrlCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const px = size === 'full' ? FULL_COVER_PX : COVER_SIZE_PX[size];

  // 任意尺寸都先去掉 NetEase ?param=NyN，避免原图链自带缩略参数导致不显示
  let next = /music\.126\.net|126\.net|param=\d+y\d+/i.test(url) ? stripNeteaseParam(url) : url;
  let result: string;

  if (next.startsWith('/api/meting')) {
    try {
      const parsed = new URL(next, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
      if (parsed.searchParams.get('type') === 'pic') {
        const targetPx = size === 'full' ? FULL_COVER_PX : COVER_SIZE_PX[size] <= 96 ? 96 : 320;
        parsed.searchParams.set('size', String(targetPx));
        result = `${parsed.pathname}?${parsed.searchParams.toString()}`;
      } else {
        result = appendMetingThumbParam(next, px);
      }
    } catch {
      result = appendMetingThumbParam(next, px);
    }
  } else if (next.includes('/api/media-proxy')) {
    result = resizeMediaProxyUrl(next, px);
  } else {
    // 先在原始直链上完成目标分辨率升级，再做 http -> https / media-proxy 转换
    const resized = resizeDirectCoverUrl(next, px);
    const upgraded = upgradeInsecureCoverUrl(resized);
    result = upgraded.includes('/api/media-proxy')
      ? resizeMediaProxyUrl(upgraded, px)
      : upgraded;
  }

  if (resizedCoverUrlCache.size >= 512) {
    const oldest = resizedCoverUrlCache.keys().next().value;
    if (oldest !== undefined) resizedCoverUrlCache.delete(oldest);
  }
  resizedCoverUrlCache.set(cacheKey, result);
  return result;
}

export function getFallbackCoverUrl(seed = ''): string {
  return buildGradientFallbackSvg(seed);
}

export function getCoverPixelSize(size: CoverSize): number | undefined {
  if (size === 'full') return undefined;
  return COVER_SIZE_PX[size];
}
