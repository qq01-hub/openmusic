import { fetchWithTimeout } from '../api/http';
import { isAccountSessionRevisionEvent } from './accountSessionSignal';
import { rememberClientId } from './clientId';
import { getDeviceId } from './deviceId';
import { applySiteFeatures } from '../stores/siteFeaturesStore';
import { detectSiteAccessBlockResponse, isSiteAccessBlocked, markSiteAccessBlocked } from './siteAccessGate';
import {
  extractSoftBlockCode,
  readSoftBlockCodeFromResponse,
  softBlockMessage,
  SOFT_BLOCK_CODES,
} from './softBlock';

let bootstrapPromise: Promise<string | null> | null = null;
let bootstrapReadyGeneration = -1;
let bootstrapLoginRequiredGeneration = -1;
let lastBootstrapError = '';
let bootstrapGeneration = 0;
let bootstrapConsecutiveFailures = 0;
let bootstrapBackoffUntilMs = 0;

const BOOTSTRAP_FAILURE_BACKOFF_MS = [2000, 5000, 15000, 30000, 60000] as const;

export function getLastBootstrapError(): string {
  return lastBootstrapError;
}

export function hasSessionBootstrapReady(): boolean {
  return bootstrapReadyGeneration === bootstrapGeneration && !isSiteAccessBlocked();
}

export function isSessionBootstrapLoginRequired(): boolean {
  return bootstrapLoginRequiredGeneration === bootstrapGeneration && !isSiteAccessBlocked();
}

export function isSessionBootstrapBackingOff(now = Date.now()): boolean {
  return bootstrapBackoffUntilMs > now;
}

function recordBootstrapFailure(): void {
  const idx = Math.min(bootstrapConsecutiveFailures, BOOTSTRAP_FAILURE_BACKOFF_MS.length - 1);
  bootstrapConsecutiveFailures += 1;
  bootstrapBackoffUntilMs = Date.now() + BOOTSTRAP_FAILURE_BACKOFF_MS[idx];
}

function clearBootstrapFailureBackoff(): void {
  bootstrapConsecutiveFailures = 0;
  bootstrapBackoffUntilMs = 0;
}

function createAuthRequiredError(): Error & { code: string; status: number } {
  return Object.assign(new Error('请先登录账户'), {
    code: 'ACCOUNT_AUTH_REQUIRED',
    status: 401,
  });
}

async function requestSessionBootstrap(generation: number): Promise<string | null> {
  if (isSiteAccessBlocked()) return null;
  const res = await fetchWithTimeout(
    '/api/session/bootstrap',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: getDeviceId() }),
    },
    8000,
  );
  if (generation !== bootstrapGeneration) return null;
  if (detectSiteAccessBlockResponse(res)) {
    markSiteAccessBlocked(readSoftBlockCodeFromResponse(res) || SOFT_BLOCK_CODES.SITE_BAN);
    lastBootstrapError = softBlockMessage(SOFT_BLOCK_CODES.SITE_BAN);
    return null;
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
    const code = readSoftBlockCodeFromResponse(res)
      || extractSoftBlockCode(data)
      || extractSoftBlockCode(typeof data?.error === 'string' ? data.error : '');
    if (code) {
      lastBootstrapError = softBlockMessage(code);
    } else if (typeof data?.error === 'string' && data.error.trim()) {
      lastBootstrapError = data.error.trim();
    } else {
      lastBootstrapError = '会话未就绪，请刷新页面后重试';
    }
    return null;
  }
  const data = (await res.json()) as {
    clientId?: string;
    authenticated?: boolean;
    loginRequired?: boolean;
    features?: {
      svipQualityEnabled?: boolean;
      neteaseSvip?: boolean;
      tencentSvip?: boolean;
      qishuiVip?: boolean;
      sharedMembershipEnabled?: boolean;
      homeSnowThemeEnabled?: boolean;
      qqGroupUrl?: string;
      musicSourcesEnabled?: Partial<Record<'netease' | 'tencent' | 'kugou' | 'qishui', boolean>>;
    };
  };
  if (generation !== bootstrapGeneration) return null;
  applySiteFeatures(data.features);
  if (data.loginRequired === true || (data.authenticated === false && !data.clientId)) {
    bootstrapLoginRequiredGeneration = generation;
    clearBootstrapFailureBackoff();
    lastBootstrapError = '请先登录账户';
    return null;
  }
  if (data.clientId) {
    rememberClientId(data.clientId);
    bootstrapReadyGeneration = generation;
    bootstrapLoginRequiredGeneration = -1;
    clearBootstrapFailureBackoff();
  }
  lastBootstrapError = '';
  return data.clientId || null;
}

/** 通过 HttpOnly Cookie 建立会话，不在 WebSocket 中传递身份令牌 */
export function ensureSessionBootstrap(force = false): Promise<string | null> {
  if (isSiteAccessBlocked()) return Promise.resolve(null);
  if (!bootstrapPromise && isSessionBootstrapBackingOff()) {
    return Promise.resolve(null);
  }
  if (force) {
    bootstrapPromise = null;
    bootstrapReadyGeneration = -1;
    bootstrapLoginRequiredGeneration = -1;
  }
  if (!bootstrapPromise) {
    const generation = bootstrapGeneration;
    const pending = (async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (generation !== bootstrapGeneration) return null;
        if (isSiteAccessBlocked()) return null;
        try {
          const clientId = await requestSessionBootstrap(generation);
          if (clientId) return clientId;
          if (isSiteAccessBlocked() || bootstrapLoginRequiredGeneration === generation) return null;
        } catch {
          // 网络断连或 WAF 444 时最多短重试 1 次，避免雪崩
        }
        if (attempt < 1) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }
      if (generation === bootstrapGeneration && !isSiteAccessBlocked() && bootstrapLoginRequiredGeneration !== generation) {
        recordBootstrapFailure();
      }
      return null;
    })();
    bootstrapPromise = pending;
    void pending.then((clientId) => {
      if (!clientId && bootstrapPromise === pending && !isSessionBootstrapLoginRequired() && !isSiteAccessBlocked()) {
        bootstrapPromise = null;
      }
    });
  }
  return bootstrapPromise;
}

/** bootstrap 必须成功，否则抛出错误 */
export async function requireSessionBootstrap(force = false): Promise<string> {
  if (isSiteAccessBlocked()) {
    throw new Error(softBlockMessage(SOFT_BLOCK_CODES.SITE_BAN));
  }
  const clientId = await ensureSessionBootstrap(force);
  if (!clientId) {
    if (isSiteAccessBlocked()) {
      throw new Error(softBlockMessage(SOFT_BLOCK_CODES.SITE_BAN));
    }
    if (isSessionBootstrapLoginRequired()) {
      throw createAuthRequiredError();
    }
    throw new Error(
      lastBootstrapError
        || (isSiteAccessBlocked()
          ? softBlockMessage(SOFT_BLOCK_CODES.SITE_BAN)
          : '会话未就绪，请刷新页面后重试'),
    );
  }
  return clientId;
}

export function resetSessionBootstrap(options?: { clearBackoff?: boolean }): void {
  if (isSiteAccessBlocked()) return;
  bootstrapGeneration += 1;
  bootstrapReadyGeneration = -1;
  bootstrapLoginRequiredGeneration = -1;
  bootstrapPromise = null;
  if (options?.clearBackoff) {
    clearBootstrapFailureBackoff();
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('openmusic:account-session-changed', () => resetSessionBootstrap({ clearBackoff: true }));
  window.addEventListener('openmusic:account-token-refreshed', () => {
    if (isSessionBootstrapLoginRequired()) resetSessionBootstrap({ clearBackoff: true });
  });
  window.addEventListener('storage', (event) => {
    if (isAccountSessionRevisionEvent(event)) resetSessionBootstrap({ clearBackoff: true });
  });
}
