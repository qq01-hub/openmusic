import { fetchWithTimeout } from '../api/http';
import { openWithNativeBrowser } from './nativeWebView';

export type OAuthClientType = 'web' | 'app' | 'desktop';
export type OAuthProviderName = 'github' | 'linuxdo';
export type OAuthPurpose = 'account-login' | 'account-bind' | 'bind' | 'recover';

export interface ClientOAuthCallbackPayload {
  provider: OAuthProviderName;
  ticket: string;
  purpose?: OAuthPurpose;
}

export interface ClientOAuthExchangeResponse {
  ok: boolean;
  purpose?: OAuthPurpose;
  result?: string;
  returnPath?: string;
  account?: unknown;
  session?: unknown;
  error?: string;
  code?: string;
}

const VALID_PROVIDERS = new Set<string>(['github', 'linuxdo']);
const VALID_PURPOSES = new Set<string>(['account-login', 'account-bind', 'bind', 'recover']);
const TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

type ClientWindowLike = {
  flutter_inappwebview?: { callHandler?: unknown };
  __OPENMUSIC_NATIVE_BRIDGE_TOKEN__?: unknown;
  __OPENMUSIC_NATIVE_OAUTH_CALLBACK__?: unknown;
  electronAPI?: {
    openExternal?: unknown;
    onOAuthCallback?: unknown;
  };
};

export function detectOAuthClientType(win: ClientWindowLike | undefined = typeof window !== 'undefined' ? window : undefined): OAuthClientType {
  if (!win || typeof win !== 'object') return 'web';
  const hasNativeBridge = Boolean(
    win.flutter_inappwebview
    && typeof win.flutter_inappwebview.callHandler === 'function'
    && typeof win.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__ === 'string'
    && win.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__.length > 0,
  );
  if (hasNativeBridge && win.__OPENMUSIC_NATIVE_OAUTH_CALLBACK__ === true) {
    return 'app';
  }
  const hasElectronCallback = Boolean(
    win.electronAPI
    && typeof win.electronAPI.openExternal === 'function'
    && typeof win.electronAPI.onOAuthCallback === 'function',
  );
  if (hasElectronCallback) {
    return 'desktop';
  }
  return 'web';
}

export function isLegacyNativeAppShell(win: ClientWindowLike | undefined = typeof window !== 'undefined' ? window : undefined): boolean {
  if (!win || typeof win !== 'object') return false;
  const hasNativeBridge = Boolean(
    win.flutter_inappwebview
    && typeof win.flutter_inappwebview.callHandler === 'function'
    && typeof win.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__ === 'string'
    && win.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__.length > 0,
  );
  return hasNativeBridge && win.__OPENMUSIC_NATIVE_OAUTH_CALLBACK__ !== true;
}

export function buildOAuthStartUrl({
  provider,
  purpose,
  returnPath,
  roomId,
  client = 'web',
}: {
  provider: OAuthProviderName;
  purpose: OAuthPurpose;
  returnPath: string;
  roomId?: string;
  client?: OAuthClientType;
}): string {
  const params = new URLSearchParams({ purpose, returnPath: returnPath || '/' });
  if (roomId) params.set('roomId', roomId);
  if (client === 'app' || client === 'desktop') {
    params.set('client', client);
    params.set('responseMode', 'json');
  }
  return `/api/auth/${provider}/start?${params.toString()}`;
}

export function parseClientOAuthCallbackPayload(raw: unknown): ClientOAuthCallbackPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const provider = String(record.provider || '').trim().toLowerCase();
  const ticket = String(record.ticket || '').trim();
  const purpose = String(record.purpose || '').trim();
  if (!VALID_PROVIDERS.has(provider) || !TICKET_PATTERN.test(ticket)) return null;
  return {
    provider: provider as OAuthProviderName,
    ticket,
    ...(VALID_PURPOSES.has(purpose) ? { purpose: purpose as OAuthPurpose } : {}),
  };
}

export async function openExternalOAuthUrl(url: string, client: OAuthClientType): Promise<boolean> {
  if (client === 'app') {
    return openWithNativeBrowser(url);
  }
  if (client === 'desktop') {
    try {
      const opened = await window.electronAPI?.openExternal?.(url);
      return Boolean(opened);
    } catch {
      return false;
    }
  }
  return false;
}

export async function exchangeClientOAuthCallback(payload: ClientOAuthCallbackPayload): Promise<ClientOAuthExchangeResponse> {
  const response = await fetchWithTimeout(`/api/auth/${payload.provider}/client-exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ticket: payload.ticket,
      ...(payload.purpose ? { purpose: payload.purpose } : {}),
    }),
  }, 15000);
  const data = await response.json().catch(() => ({})) as Partial<ClientOAuthExchangeResponse>;
  return {
    ok: response.ok && data.ok === true,
    purpose: data.purpose || payload.purpose,
    result: data.result,
    returnPath: typeof data.returnPath === 'string' && data.returnPath.startsWith('/') ? data.returnPath : '/',
    account: data.account,
    session: data.session,
    error: data.error || (!response.ok ? '客户端授权回传失败，请重试' : undefined),
    code: data.code,
  };
}
