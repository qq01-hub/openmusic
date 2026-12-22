import { resolveSignedApiUrl } from './signedApiUrl';
import { isExplicitAccountDenial } from './accountSessionRecovery';
import { ensureSessionBootstrap, isSessionBootstrapLoginRequired, resetSessionBootstrap } from './sessionBootstrap';
import { invalidateAccountAccess, refreshAccountAccess, setAnonymousAccess } from './accountAccessSession';
import {
  isProxiedMediaUrl,
  isSameOriginMediaUrl,
  toProxiedMediaUrl,
} from './mediaProxyUrl';

export type PlaybackErrorClass = 'temporary' | 'service' | 'auth';

export function isAuthPlaybackError(error: unknown): boolean {
  if (isExplicitAccountDenial(error)) return true;
  if (error && typeof error === 'object' && 'status' in error && (error as { status?: unknown }).status === 401) {
    return true;
  }
  return false;
}

const RATE_LIMIT_ERROR_CODES = new Set([
  'ACCOUNT_RATE_LIMITED',
  'ACCOUNT_DEVICE_RATE_LIMITED',
  'RATE_LIMITED',
]);

export function isRateLimitPlaybackError(error: unknown): boolean {
  if (error && typeof error === 'object') {
    const status = (error as { status?: unknown }).status;
    if (status === 429) return true;
    const code = typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code.trim()
      : '';
    if (RATE_LIMIT_ERROR_CODES.has(code)) return true;
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (
      message.includes('请求额度已用尽')
      || message.includes('过于频繁')
      || message.includes('rate limit')
      || message.includes('too many requests')
    ) {
      return true;
    }
  }
  return false;
}

export function getRateLimitRetryAfterSec(error: unknown): number {
  if (!error || typeof error !== 'object') return 0;
  const candidate = Number(
    (error as { retryAfterSec?: unknown; retryAfter?: unknown }).retryAfterSec
    ?? (error as { retryAfter?: unknown }).retryAfter,
  );
  return Number.isFinite(candidate) && candidate > 0 ? Math.min(300, Math.ceil(candidate)) : 0;
}

// 媒体 CDN 的 403 通常表示签名过期/鉴权失效，不能按网络抖动无限重试旧地址。
const SERVICE_HTTP_STATUSES = new Set([403, 404, 502]);
const URL_PROBE_TIMEOUT_MS = 5000;

export const MAX_TEMP_PLAYBACK_RETRIES = 3;

/** QQ 音乐偶发返回的占位直链域名（无媒体文件路径，仅裸域名） */
const QQ_PLACEHOLDER_HOST = 'aqqmusic.tc.qq.com';

/** pathname 末尾需带常见音频后缀，否则视为占位/无效直链 */
const MEDIA_FILE_EXT = /\.(mp3|m4a|flac|ogg|wav|aac|wma)$/i;

function isQqPlaceholderPlaybackUrl(parsed: URL): boolean {
  if (parsed.hostname !== QQ_PLACEHOLDER_HOST) return false;
  const pathname = parsed.pathname.replace(/\/+$/, '');
  if (!pathname || pathname === '/') return true;
  return !MEDIA_FILE_EXT.test(pathname);
}

export function isBlockedPlaybackUrl(url: string | undefined | null): boolean {
  if (!url?.trim()) return false;
  try {
    const parsed = new URL(url.trim(), typeof window !== 'undefined' ? window.location.href : 'https://localhost');
    return isQqPlaceholderPlaybackUrl(parsed);
  } catch {
    return false;
  }
}

/** Meting / 曲库上游明确表示无可用播放地址 */
export function isSourceUnavailableMessage(message: string | undefined | null): boolean {
  const normalized = String(message || '').trim().toLowerCase();
  if (!normalized) return false;
  return normalized === 'no url'
    || normalized === 'empty url'
    || normalized === 'blocked playback url'
    || normalized.includes('no url')
    || normalized.includes('音源异常')
    || normalized.includes('音源不可用');
}

export class SourceUnavailableError extends Error {
  readonly trialOnly: boolean;

  constructor(message = 'no url', trialOnly = false) {
    super(message);
    this.name = 'SourceUnavailableError';
    this.trialOnly = trialOnly;
  }
}

function isInvalidPlaybackUrl(url: string | undefined | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (isBlockedPlaybackUrl(trimmed)) return true;
  if (trimmed.startsWith('blob:')) return false;
  try {
    const parsed = new URL(trimmed, window.location.href);
    return !parsed.protocol.startsWith('http');
  } catch {
    return true;
  }
}

export function isServiceHttpStatus(status: number): boolean {
  return SERVICE_HTTP_STATUSES.has(status);
}

type MediaProbeResult = { status: number; contentType: string; sameOrigin: boolean; code?: string };

function isKnownNonAudioContentType(contentType: string): boolean {
  const type = contentType.split(';', 1)[0].trim().toLowerCase();
  if (!type) return false;
  // video/mp4 是本次问题中的典型坏链；HTML/JSON 通常是 CDN 错误页，也不能交给 audio。
  return type.startsWith('video/')
    || type.startsWith('text/')
    || type === 'application/json'
    || type === 'application/xml'
    || type === 'application/xhtml+xml'
    || type.startsWith('image/');
}

async function probeMediaUrl(url: string): Promise<MediaProbeResult | null> {
  const probe = async (candidate: string): Promise<MediaProbeResult | null> => {
    const sameOrigin = isSameOriginMediaUrl(candidate);
    let probeUrl = candidate;
    if (sameOrigin) {
      try {
        probeUrl = (await resolveSignedApiUrl(candidate)) || candidate;
      } catch (error) {
        if (isAuthPlaybackError(error)) {
          return { status: 401, contentType: 'application/json', sameOrigin, code: 'ACCOUNT_AUTH_REQUIRED' };
        }
        return null;
      }
    }
    const request = async (method: 'HEAD' | 'GET'): Promise<MediaProbeResult | null> => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), URL_PROBE_TIMEOUT_MS);
      try {
        const response = await fetch(probeUrl, {
          method,
          ...(method === 'GET' ? { headers: { Range: 'bytes=0-0' } } : {}),
          signal: controller.signal,
          cache: 'no-store',
          credentials: sameOrigin ? 'include' : 'omit',
        });
        const contentType = response.headers.get('content-type') || '';
        if (sameOrigin && response.status === 401 && method === 'GET' && contentType.includes('application/json')) {
          const body = await response.json().catch(() => null) as { code?: unknown } | null;
          return { status: response.status, contentType, sameOrigin, code: typeof body?.code === 'string' ? body.code : undefined };
        }
        await response.body?.cancel().catch(() => undefined);
        return { status: response.status, contentType, sameOrigin };
      } catch {
        return null;
      } finally {
        window.clearTimeout(timer);
      }
    };

    // 代理通过 GET 路由处理 HEAD，Range 探测可避免拉取整段音频。
    const head = isProxiedMediaUrl(probeUrl) ? null : await request('HEAD');
    if (head && !(sameOrigin && head.status === 401)) return head;
    return (await request('GET')) ?? head;
  };

  const primary = await probe(url);
  if (primary || isSameOriginMediaUrl(url) || isProxiedMediaUrl(url)) return primary;
  const proxied = toProxiedMediaUrl(url);
  return proxied && proxied !== url ? probe(proxied) : null;
}

/** 拉取播放地址失败（API / 空链） */
export function classifySongUrlFetchFailure(url: string | null | undefined): PlaybackErrorClass {
  if (isInvalidPlaybackUrl(url)) return 'service';
  return 'service';
}

export function classifySongUrlFetchError(error: unknown): PlaybackErrorClass {
  if (isAuthPlaybackError(error) || isSessionBootstrapLoginRequired()) return 'auth';
  if (isRateLimitPlaybackError(error)) return 'temporary';
  if (error instanceof SourceUnavailableError) return 'service';
  if (error instanceof Error && isSourceUnavailableMessage(error.message)) return 'service';
  if (error instanceof TypeError) return 'temporary';
  if (error instanceof DOMException) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') return 'temporary';
    if (error.name === 'NetworkError') return 'temporary';
  }
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    // 连通性 / 配置类：按临时故障本地重试，勿标成无源切歌
    if (
      message.includes('无法连接')
      || message.includes('暂不可用')
      || message.includes('未配置')
      || message.includes('api 请求失败')
      || message.includes('network')
      || message.includes('timeout')
      || message.includes('超时')
    ) {
      return 'temporary';
    }
  }
  return 'service';
}

/** `<audio>` 播放错误分类 */
export async function classifyMediaPlaybackError(audio: HTMLAudioElement): Promise<PlaybackErrorClass> {
  if (isSessionBootstrapLoginRequired()) return 'auth';
  const url = audio.currentSrc || audio.src;
  if (isInvalidPlaybackUrl(url)) return 'service';

  // 某些浏览器会把 video/mp4 先交给 media 元素再触发解码错误；若已暴露视频尺寸，
  // 可直接确认它不是纯音频流，无需再按网络抖动重试。
  const mediaDimensions = audio as HTMLAudioElement & { videoWidth?: number; videoHeight?: number };
  if ((mediaDimensions.videoWidth || 0) > 0 || (mediaDimensions.videoHeight || 0) > 0) return 'service';

  const mediaError = audio.error;
  if (mediaError?.code === MediaError.MEDIA_ERR_ABORTED) return 'temporary';
  if (mediaError?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) return 'service';

  if (
    mediaError?.code === MediaError.MEDIA_ERR_NETWORK
    || mediaError == null
    || mediaError?.code === MediaError.MEDIA_ERR_DECODE
  ) {
    const probe = await probeMediaUrl(url);
    if (probe?.status === 401) {
      if (!probe.sameOrigin || !probe.code?.startsWith('ACCOUNT_')) return 'service';
      try {
        if (await refreshAccountAccess()) {
          resetSessionBootstrap();
          await ensureSessionBootstrap(true);
          return 'temporary';
        }
      } catch {
        return 'temporary';
      }
      setAnonymousAccess(false);
      invalidateAccountAccess();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('openmusic:account-auth-required'));
      }
      return 'auth';
    }
    const hasNonAudioResponse = Boolean(
      probe
      && probe.status >= 200
      && probe.status < 300
      && isKnownNonAudioContentType(probe.contentType),
    );
    if (probe && (isServiceHttpStatus(probe.status) || hasNonAudioResponse)) {
      return 'service';
    }
    // 解码失败但探测不到跨域响应时仍按临时错误重试，避免误切正常音源。
    return 'temporary';
  }

  return 'temporary';
}
