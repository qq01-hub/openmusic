import { createDeviceProof, reloadDeviceKeysIfChanged, setDeviceSession, syncDeviceClockFromServer, syncDeviceSessionFromServer } from '../lib/deviceProof';
import { isPublicCoverUrl, isPublicRoomCoverPath, needsApiSign } from '../lib/apiSign';
import { createAccountSessionSupersededError } from '../lib/accountSessionRecovery';
import { ensureSessionBootstrap, isSessionBootstrapLoginRequired, resetSessionBootstrap } from '../lib/sessionBootstrap';
import { ensureFreshAccountAccess, forgetAccountAccess, getAccountSessionGeneration, hasAnonymousAccess, invalidateAccountAccess, refreshAccountAccess, runAccountSessionTask, setAnonymousAccess, updateAccountAccess, waitForAccountRefresh } from '../lib/accountAccessSession';
import { detectSiteAccessBlockResponse, isSiteAccessBlocked, markSiteAccessBlocked, getSiteAccessBlockCode } from '../lib/siteAccessGate';
import { readSoftBlockCodeFromResponse, softBlockMessage, SOFT_BLOCK_CODES } from '../lib/softBlock';
import { markHumanCheckPending } from '../lib/humanCheckState';

const DEFAULT_TIMEOUT_MS = 10000;
const PUBLIC_GET_PATHS = new Set(['/api/health', '/api/app-version', '/api/site-seo', '/api/rooms', '/api/site-announcement', '/api/donations']);

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function isSameOriginApiUrl(url: string): boolean {
  try {
    const parsed = new URL(url, window.location.origin);
    if (!parsed.pathname.startsWith('/api/')) return false;
    return parsed.origin === window.location.origin;
  } catch {
    return false;
  }
}

function isWechatAccountBindRequest(pathname: string, body: BodyInit | null | undefined): boolean {
  if (pathname !== '/api/auth/wechat/account' || typeof body !== 'string') return false;
  try {
    const parsed = JSON.parse(body) as { action?: unknown } | null;
    return Boolean(parsed && typeof parsed === 'object' && parsed.action === 'bind');
  } catch {
    return false;
  }
}

function readClientOAuthExchangePurpose(pathname: string, body: BodyInit | null | undefined): string {
  if (!['/api/auth/github/client-exchange', '/api/auth/linuxdo/client-exchange'].includes(pathname) || typeof body !== 'string') {
    return '';
  }
  try {
    const parsed = JSON.parse(body) as { purpose?: unknown } | null;
    return typeof parsed?.purpose === 'string' ? parsed.purpose : '';
  } catch {
    return '';
  }
}

function blockedSyntheticResponse(): Response {
  const code = getSiteAccessBlockCode() || SOFT_BLOCK_CODES.SITE_BAN;
  // 本地短路：不发网络请求。DevTools 里看起来像接口返回，实为前端冻结后的假响应。
  return new Response(
    JSON.stringify({
      error: softBlockMessage(code),
      code,
      local: true,
    }),
    {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        'X-OpenMusic-Site-Blocked': '1',
        'X-OpenMusic-Block-Code': code,
        'X-OpenMusic-Block-Local': '1',
      },
    },
  );
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  if (isSiteAccessBlocked()) {
    return blockedSyntheticResponse();
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const externalSignal = init.signal;
  const abortFromCaller = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });

  const url = resolveRequestUrl(input);
  const sameOriginApi = isSameOriginApiUrl(url);

  // 仅同源 /api 默认带 Cookie；外链（如七牛上传）绝不能 credentials:include，否则 CORS 直接 Failed to fetch
  const initFinal: RequestInit = { ...init };
  if (sameOriginApi && initFinal.credentials === undefined) {
    initFinal.credentials = 'include';
  }

  const method = (init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (sameOriginApi && !['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const headers = new Headers(initFinal.headers || (input instanceof Request ? input.headers : undefined));
    headers.set('X-OpenMusic-Request', '1');
    initFinal.headers = headers;
  }

  try {
    const pathname = sameOriginApi ? new URL(url, window.location.origin).pathname.toLowerCase() : '';
    const wechatBinding = isWechatAccountBindRequest(pathname, initFinal.body);
    const clientOAuthExchangePurpose = readClientOAuthExchangePurpose(pathname, initFinal.body);
    const clientOAuthLogin = clientOAuthExchangePurpose === 'account-login' && method === 'POST';
    const clientOAuthBind = clientOAuthExchangePurpose === 'account-bind' && method === 'POST';
    if (
      (
        ['/api/auth/email/login', '/api/auth/email/register', '/api/auth/wechat/account'].includes(pathname)
        && method === 'POST'
        && !wechatBinding
      )
      || clientOAuthLogin
    ) {
      forgetAccountAccess();
      setDeviceSession('');
    }
    const generation = getAccountSessionGeneration();
    const assertCurrent = () => {
      if (generation !== getAccountSessionGeneration()) throw createAccountSessionSupersededError('账户已变化，请重新操作');
      controller.signal.throwIfAborted();
    };
    if (pathname.startsWith('/api/auth/') && pathname !== '/api/auth/refresh' && !['GET', 'HEAD', 'OPTIONS'].includes(method)) await waitForAccountRefresh();
    const sessionBoundAuthPath = pathname.startsWith('/api/auth/') && pathname !== '/api/auth/providers';
    const businessRequest = sameOriginApi && !pathname.startsWith('/api/auth/') && !pathname.startsWith('/api/admin/') && !pathname.startsWith('/api/setup/') && pathname !== '/api/session/bootstrap' && !(method === 'GET' && PUBLIC_GET_PATHS.has(pathname)) && !isPublicRoomCoverPath(pathname, method) && !isPublicCoverUrl(url, method);
    if (businessRequest) {
      if (isSessionBootstrapLoginRequired()) {
        window.dispatchEvent(new Event('openmusic:account-auth-required'));
        return new Response(JSON.stringify({ code: 'ACCOUNT_AUTH_REQUIRED', error: '请先登录账户' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      }
      let fresh = false;
      try {
        fresh = await ensureFreshAccountAccess();
      } catch (err) {
        const errObj = err as { status?: number; code?: string };
        if (errObj?.status === 401 || ['ACCOUNT_AUTH_REQUIRED', 'ACCOUNT_DEVICE_PROOF_REQUIRED', 'ACCOUNT_DEVICE_REVOKED', 'ACCOUNT_DISABLED'].includes(errObj?.code || '')) {
          setAnonymousAccess(false);
          invalidateAccountAccess();
          window.dispatchEvent(new Event('openmusic:account-auth-required'));
          return new Response(JSON.stringify({ code: errObj?.code || 'ACCOUNT_AUTH_REQUIRED', error: '请先登录账户' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
        }
        throw err;
      }
      assertCurrent();
      if (!fresh) {
        window.dispatchEvent(new Event('openmusic:account-auth-required'));
        return new Response(JSON.stringify({ code: 'ACCOUNT_AUTH_REQUIRED', error: '请先登录账户' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      }
    }
    if (needsApiSign(url, method) && sameOriginApi) {
      await ensureSessionBootstrap();
      if (isSessionBootstrapLoginRequired()) {
        setAnonymousAccess(false);
        invalidateAccountAccess();
        window.dispatchEvent(new Event('openmusic:account-auth-required'));
        return new Response(JSON.stringify({ code: 'ACCOUNT_AUTH_REQUIRED', error: '请先登录账户' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      }
    }
    if (isSiteAccessBlocked()) return blockedSyntheticResponse();
    controller.signal.throwIfAborted();
    if (businessRequest || pathname === '/api/auth/session') assertCurrent();
    const retryInput = input instanceof Request ? input.clone() : input;
    const signedHeaders = async () => {
      const headers = new Headers(initFinal.headers || (input instanceof Request ? input.headers : undefined));
      const oauthLogin = ['/api/auth/github/start', '/api/auth/linuxdo/start'].includes(pathname)
        && new URL(url, window.location.origin).searchParams.get('purpose') === 'account-login';
      const login = oauthLogin || clientOAuthLogin || (['/api/auth/email/login', '/api/auth/email/register', '/api/auth/wechat/account', '/api/auth/device-login', '/api/auth/device-migrate'].includes(pathname) && !wechatBinding);
      const authenticatedAuth = pathname === '/api/auth/human-challenge' || pathname === '/api/auth/delete' || wechatBinding || clientOAuthBind || pathname === '/api/auth/nickname' || pathname.startsWith('/api/auth/email/bind') || pathname.includes('/unbind') || pathname.startsWith('/api/auth/wechat-uin/') && method === 'POST' || (pathname.endsWith('/start') && new URL(url, window.location.origin).searchParams.get('purpose') === 'account-bind');
      if ((!hasAnonymousAccess() && ((businessRequest && pathname !== '/api/media-proxy') || authenticatedAuth)) || login) {
        const body = typeof initFinal.body === 'string' ? initFinal.body : input instanceof Request ? await input.clone().text() : '';
        const target = new URL(url, window.location.origin);
        headers.set('X-OpenMusic-Device', await createDeviceProof(method, target.pathname + target.search, body, login, controller.signal));
      }
      return headers;
    };
    const send = async () => {
      if (businessRequest || sessionBoundAuthPath) assertCurrent();
      const headers = await signedHeaders();
      if (businessRequest || sessionBoundAuthPath) assertCurrent();
      return fetch(input, { ...initFinal, headers, signal: controller.signal });
    };
    const serializedAuth = pathname === '/api/auth/session' || (pathname.startsWith('/api/auth/') && pathname !== '/api/auth/refresh' && !['GET', 'HEAD', 'OPTIONS'].includes(method));
    let res = await (serializedAuth ? runAccountSessionTask(send) : send());
    if (businessRequest || sessionBoundAuthPath) assertCurrent();
    if (businessRequest && res.status === 401) {
      const data = await res.clone().json().catch(() => ({})) as { code?: string };
      assertCurrent();
      if (data.code === 'ACCOUNT_AUTH_REQUIRED') setAnonymousAccess(false);
      const retryDeviceProof = data.code === 'ACCOUNT_DEVICE_PROOF_REPLAY'
        || (data.code === 'ACCOUNT_DEVICE_CLOCK_SKEW' && await syncDeviceClockFromServer(controller.signal))
        || (data.code === 'ACCOUNT_DEVICE_SESSION_MISMATCH' && await syncDeviceSessionFromServer(controller.signal))
        || (data.code === 'ACCOUNT_DEVICE_PROOF_REQUIRED' && await reloadDeviceKeysIfChanged());
      if (retryDeviceProof) {
        assertCurrent();
        res = await fetch(retryInput, { ...initFinal, headers: await signedHeaders(), signal: controller.signal });
        assertCurrent();
      } else if (['ACCOUNT_AUTH_REQUIRED', 'ACCOUNT_SESSION_INVALID', 'ACCOUNT_IDENTITY_MISMATCH'].includes(data.code || '')) {
        let refreshed = false;
        try {
          refreshed = await refreshAccountAccess();
        } catch (err) {
          const errObj = err as { status?: number; code?: string };
          if (errObj?.status === 401 || ['ACCOUNT_AUTH_REQUIRED', 'ACCOUNT_DEVICE_PROOF_REQUIRED', 'ACCOUNT_DEVICE_REVOKED', 'ACCOUNT_DISABLED'].includes(errObj?.code || '')) {
            setAnonymousAccess(false);
            invalidateAccountAccess();
            window.dispatchEvent(new Event('openmusic:account-auth-required'));
            return res;
          }
          throw err;
        }
        if (refreshed) {
          resetSessionBootstrap();
          await ensureSessionBootstrap();
          assertCurrent();
          res = await fetch(retryInput, { ...initFinal, headers: await signedHeaders(), signal: controller.signal });
          assertCurrent();
        }
      }
    }
    if (businessRequest && (res.status === 401 || res.status === 403)) {
      const data = await res.clone().json().catch(() => ({})) as { code?: string };
      if (['ACCOUNT_AUTH_REQUIRED', 'ACCOUNT_SESSION_INVALID', 'ACCOUNT_IDENTITY_MISMATCH', 'ACCOUNT_RISK_BLOCKED', 'ACCOUNT_DEVICE_PROOF_REQUIRED', 'ACCOUNT_DEVICE_PROOF_REPLAY', 'ACCOUNT_DEVICE_SESSION_MISMATCH'].includes(data.code || '')) {
        setAnonymousAccess(false);
        if (data.code === 'ACCOUNT_RISK_BLOCKED') {
          updateAccountAccess(null);
        } else {
          invalidateAccountAccess();
        }
        window.dispatchEvent(new Event('openmusic:account-auth-required'));
      }
    }
    if (sameOriginApi && res.status === 403) {
      const data = await res.clone().json().catch(() => ({})) as { code?: string };
      if (data.code === 'ACCOUNT_HUMAN_CHECK_REQUIRED') {
        markHumanCheckPending();
        window.dispatchEvent(new Event('openmusic:human-check-required'));
      }
    }
    if (sameOriginApi && detectSiteAccessBlockResponse(res)) {
      markSiteAccessBlocked(readSoftBlockCodeFromResponse(res) || SOFT_BLOCK_CODES.SITE_BAN);
    }
    return res;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', abortFromCaller);
  }
}
