import { fetchWithTimeout } from '../api/http';
import { isSourceUnavailableMessage } from './audioPlaybackError';
import { toProxiedMediaUrl } from './mediaProxyUrl';
import { signApiUrl } from './signedApiUrl';

type LocalSource = { url?: unknown; auth?: unknown };
type WorkerResult = { id: number; data?: ArrayBuffer; contentType?: string; error?: string };

export type QishuiLocalPlaybackResult =
  | { status: 'ok'; url: string }
  | { status: 'aborted' }
  | { status: 'source-unavailable' }
  | { status: 'failed' };

const LOCAL_DECRYPT_TIMEOUT_MS = 25_000;
const LOCAL_SOURCE_FETCH_TIMEOUT_MS = 5_000;
/** 当前曲与下一首各保留一个，避免预取完成时把正在播放的 blob 提前吊销 */
const MAX_LOCAL_AUDIO_CACHE = 2;
let activePlaybackUrl = '';

export function retainQishuiPlaybackUrl(url: string): void {
  activePlaybackUrl = url.startsWith('blob:') ? url : '';
}

export function isQishuiLocalPlaybackUrl(url: string | null | undefined): url is string {
  return Boolean(url && /\/api\/qishui-source(?:\?|$)/i.test(url));
}
const blobCache = new Map<string, string>();
const pending = new Map<string, Promise<QishuiLocalPlaybackResult>>();
/** 串行解密：并行 Worker 会同时持有多首「密文+明文」峰值 */
let decryptChain: Promise<void> = Promise.resolve();
let requestId = 0;
let sharedDecryptWorker: Worker | null = null;
let prefetchTimer: number | null = null;
let prefetchAbort: AbortController | null = null;
let prefetchToken = '';

function getDecryptWorker(): Worker {
  if (!sharedDecryptWorker) {
    sharedDecryptWorker = new Worker(new URL('../workers/qishuiDecryptWorker.ts', import.meta.url), { type: 'module' });
  }
  return sharedDecryptWorker;
}

function resetDecryptWorker(): void {
  if (!sharedDecryptWorker) return;
  sharedDecryptWorker.terminate();
  sharedDecryptWorker = null;
}

function sourceToken(wrappedUrl: string): string {
  try {
    return new URL(wrappedUrl, window.location.origin).searchParams.get('t')?.trim() || '';
  } catch {
    return '';
  }
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

const protectedPlaybackUrls = new Set<string>();

export function retainActivePlaybackUrl(url: string | null | undefined): void {
  if (url) protectedPlaybackUrls.add(url);
}

export function releaseActivePlaybackUrl(url: string | null | undefined): void {
  if (url) protectedPlaybackUrls.delete(url);
}

function isProtectedPlaybackUrl(url: string | undefined): boolean {
  if (!url) return false;
  return url === activePlaybackUrl || protectedPlaybackUrls.has(url);
}

function remember(key: string, url: string): string {
  const old = blobCache.get(key);
  if (old && old !== url && !isProtectedPlaybackUrl(old)) URL.revokeObjectURL(old);
  blobCache.delete(key);
  blobCache.set(key, url);
  while (blobCache.size > MAX_LOCAL_AUDIO_CACHE) {
    const oldest = [...blobCache.keys()].find(
      (candidate) => candidate !== key && !isProtectedPlaybackUrl(blobCache.get(candidate)),
    );
    if (!oldest) break;
    const oldUrl = blobCache.get(oldest);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    blobCache.delete(oldest);
  }
  return url;
}

function runWorker(sourceUrl: string, auth: string, signal?: AbortSignal, proxy = false): Promise<string> {
  const run = () => new Promise<string>((resolve, reject) => {
    const id = ++requestId;
    const worker = getDecryptWorker();
    const cleanup = () => {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.onmessage = null;
      worker.onerror = null;
    };
    const abort = () => {
      cleanup();
      resetDecryptWorker();
      reject(new DOMException('汽水本地解密已取消', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resetDecryptWorker();
      reject(new Error('汽水本地解密超时'));
    }, LOCAL_DECRYPT_TIMEOUT_MS);
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<WorkerResult>) => {
      if (event.data.id !== id) return;
      cleanup();
      if (!event.data.data) {
        reject(new Error(event.data.error || '汽水本地解密失败'));
        return;
      }
      resolve(URL.createObjectURL(new Blob([event.data.data], { type: event.data.contentType || 'audio/mp4' })));
    };
    worker.onerror = (event) => {
      cleanup();
      resetDecryptWorker();
      reject(new Error(event.message || '汽水本地解密 Worker 失败'));
    };
    worker.postMessage({ id, url: sourceUrl, auth, proxy });
  });

  const queued = decryptChain.then(run, run);
  // 无论成败都放行队列；错误留给调用方
  decryptChain = queued.then(() => undefined, () => undefined);
  return queued;
}

async function resolveLocalPlaybackUrl(
  wrappedUrl: string,
  signal?: AbortSignal,
  proxy = false,
): Promise<QishuiLocalPlaybackResult> {
  const token = sourceToken(wrappedUrl);
  if (!token || typeof Worker === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { status: 'failed' };
  }
  if (signal?.aborted) return { status: 'aborted' };

  const useProxy = proxy || new URL(wrappedUrl, window.location.origin).searchParams.get('proxy') === '1';
  // 代理只改变密文下载路径，解密后的明文 blob 可复用同一缓存键
  const cacheKey = token;
  const cached = blobCache.get(cacheKey);
  if (cached) {
    blobCache.delete(cacheKey);
    blobCache.set(cacheKey, cached);
    return { status: 'ok', url: cached };
  }

  const existing = pending.get(cacheKey);
  if (existing) {
    const shared = signal
      ? await new Promise<QishuiLocalPlaybackResult>((resolve) => {
          if (signal.aborted) {
            resolve({ status: 'aborted' });
            return;
          }
          const onAbort = () => resolve({ status: 'aborted' });
          signal.addEventListener('abort', onAbort, { once: true });
          void existing.then((res) => {
            signal.removeEventListener('abort', onAbort);
            resolve(res);
          });
        })
      : await existing;
    if (signal?.aborted) return { status: 'aborted' };
    if (shared.status === 'aborted') {
      return resolveLocalPlaybackUrl(wrappedUrl, signal, useProxy);
    }
    return shared;
  }

  const task = (async (): Promise<QishuiLocalPlaybackResult> => {
    if (signal?.aborted) return { status: 'aborted' };
    let blobUrl: string | null = null;
    try {
      const response = await fetchWithTimeout(
        `/api/qishui-source?t=${encodeURIComponent(token)}`,
        { cache: 'no-store', signal },
        LOCAL_SOURCE_FETCH_TIMEOUT_MS,
      );
      if (signal?.aborted) return { status: 'aborted' };
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        return isSourceUnavailableMessage(body) ? { status: 'source-unavailable' } : { status: 'failed' };
      }
      const payload = await response.json() as LocalSource;
      const sourceUrl = typeof payload.url === 'string' ? payload.url : '';
      const auth = typeof payload.auth === 'string' ? payload.auth : '';
      if (isSourceUnavailableMessage(sourceUrl)) return { status: 'source-unavailable' };
      if (!sourceUrl || !auth) return { status: 'failed' };
      const fetchUrl = useProxy
        ? await signApiUrl(toProxiedMediaUrl(sourceUrl))
        : sourceUrl;
      blobUrl = await runWorker(fetchUrl, auth, signal, useProxy);
      if (signal?.aborted) {
        URL.revokeObjectURL(blobUrl);
        return { status: 'aborted' };
      }
      return { status: 'ok', url: remember(cacheKey, blobUrl) };
    } catch (err) {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      if (signal?.aborted || isAbortError(err)) return { status: 'aborted' };
      return { status: 'failed' };
    }
  })().finally(() => {
    pending.delete(cacheKey);
  });

  pending.set(cacheKey, task);
  return task;
}

export async function resolveQishuiLocalPlaybackUrl(
  url: string,
  signal?: AbortSignal,
  options: { proxy?: boolean } | boolean = {},
): Promise<QishuiLocalPlaybackResult> {
  if (!isQishuiLocalPlaybackUrl(url)) {
    return { status: 'failed' };
  }
  const useProxy = typeof options === 'boolean' ? options : Boolean(options.proxy);
  const token = sourceToken(url);
  if (token && prefetchToken && prefetchToken !== token) {
    if (prefetchTimer !== null) {
      window.clearTimeout(prefetchTimer);
      prefetchTimer = null;
    }
    prefetchAbort?.abort();
    prefetchAbort = null;
    prefetchToken = '';
  }
  return resolveLocalPlaybackUrl(url, signal, useProxy);
}

/**
 * 仅预取下一首解密结果；同时只保留一个预取任务
 */
export function prefetchQishuiLocalPlayback(
  url: string | null | undefined,
  proxy = false,
  isLeader = false,
): void {
  if (!isQishuiLocalPlaybackUrl(url)) return;
  const token = sourceToken(url);
  if (!token) return;
  if (blobCache.has(token) || pending.has(token)) return;
  if (prefetchToken === token) return;

  if (prefetchTimer !== null) {
    window.clearTimeout(prefetchTimer);
    prefetchTimer = null;
  }
  prefetchAbort?.abort();
  const controller = new AbortController();
  prefetchAbort = controller;
  prefetchToken = token;
  const delayMs = proxy
    ? (isLeader ? 400 : 1000 + Math.floor(Math.random() * 1800))
    : 200;
  prefetchTimer = window.setTimeout(() => {
    prefetchTimer = null;
    if (controller.signal.aborted) return;
    void resolveLocalPlaybackUrl(url, controller.signal, proxy).finally(() => {
      if (prefetchAbort === controller) {
        prefetchAbort = null;
        prefetchToken = '';
      }
    });
  }, delayMs);
}
