type NativeHandler = (name: string, payload?: unknown) => Promise<unknown>;

export interface NativeOAuthCallbackPayload {
  provider: 'github' | 'linuxdo';
  ticket: string;
  purpose?: 'account-login' | 'account-bind' | 'bind' | 'recover';
}

declare global {
  interface Window {
    flutter_inappwebview?: { callHandler: NativeHandler };
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__?: string;
    __OPENMUSIC_NATIVE_OAUTH_CALLBACK__?: boolean;
    __OPENMUSIC_PENDING_OAUTH_CALLBACK__?: NativeOAuthCallbackPayload;
  }
}

function nativeBridge(): { callHandler: NativeHandler } | null {
  return window.flutter_inappwebview ?? null;
}

export function getNativeBridgeToken(): string | null {
  const token = window.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__;
  return typeof token === 'string' && token.length > 0 ? token : null;
}

export function hasNativeAppShell(): boolean {
  return Boolean(nativeBridge() && getNativeBridgeToken());
}

export function hasNativeOAuthCallbackCapability(): boolean {
  return hasNativeAppShell() && window.__OPENMUSIC_NATIVE_OAUTH_CALLBACK__ === true;
}

async function callNativeHandler(
  name: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const bridge = nativeBridge();
  const bridgeToken = getNativeBridgeToken();
  if (!bridge || !bridgeToken) return false;
  await bridge.callHandler(name, { ...payload, bridgeToken });
  return true;
}

export async function shareWithNative(text: string): Promise<boolean> {
  if (!text.trim()) return false;
  try {
    return await callNativeHandler('omNative', { action: 'share', text });
  } catch {
    return false;
  }
}

export async function vibrateWithNative(): Promise<boolean> {
  try {
    return await callNativeHandler('omNative', { action: 'vibrate' });
  } catch {
    return false;
  }
}

export async function openWithNativeBrowser(rawUrl: string): Promise<boolean> {
  try {
    const url = new URL(rawUrl, window.location.href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    return await callNativeHandler('omNative', {
      action: 'openExternal',
      url: url.toString(),
    });
  } catch {
    return false;
  }
}
