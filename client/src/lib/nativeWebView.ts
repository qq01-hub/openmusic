type NativeHandler = (name: string, payload?: unknown) => Promise<unknown>;

export interface NativeOAuthCallbackPayload {
  provider: 'github' | 'linuxdo';
  ticket: string;
  purpose?: 'account-login' | 'account-bind' | 'bind' | 'recover';
}

export type NativeSaveImageErrorCode =
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'INVALID_IMAGE'
  | 'IMAGE_TOO_LARGE'
  | 'SAVE_IN_PROGRESS'
  | 'SAVE_FAILED'
  | 'BRIDGE_ERROR';

export interface NativeSaveImageResult {
  ok: boolean;
  album?: string;
  error?: NativeSaveImageErrorCode;
  message?: string;
}

export interface NativeWebViewWindowLike {
  flutter_inappwebview?: { callHandler?: NativeHandler };
  __OPENMUSIC_NATIVE_BRIDGE_TOKEN__?: unknown;
  __OPENMUSIC_NATIVE_OAUTH_CALLBACK__?: unknown;
  __OPENMUSIC_NATIVE_SAVE_IMAGE__?: unknown;
}

declare global {
  interface Window {
    flutter_inappwebview?: { callHandler: NativeHandler };
    __OPENMUSIC_NATIVE_BRIDGE_TOKEN__?: string;
    __OPENMUSIC_NATIVE_OAUTH_CALLBACK__?: boolean;
    __OPENMUSIC_NATIVE_SAVE_IMAGE__?: boolean;
    __OPENMUSIC_PENDING_OAUTH_CALLBACK__?: NativeOAuthCallbackPayload;
  }
}

const VALID_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/i;

function resolveWindow(win?: NativeWebViewWindowLike): NativeWebViewWindowLike | null {
  if (win !== undefined) return win;
  return typeof window !== 'undefined' ? window : null;
}

function nativeBridge(win?: NativeWebViewWindowLike): { callHandler: NativeHandler } | null {
  const target = resolveWindow(win);
  const bridge = target?.flutter_inappwebview;
  return bridge && typeof bridge.callHandler === 'function'
    ? (bridge as { callHandler: NativeHandler })
    : null;
}

export function getNativeBridgeToken(win?: NativeWebViewWindowLike): string | null {
  const token = resolveWindow(win)?.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__;
  return typeof token === 'string' && token.length > 0 ? token : null;
}

export function isNativeAppWebView(win?: NativeWebViewWindowLike): boolean {
  const target = resolveWindow(win);
  if (!target) return false;
  return Boolean(target.flutter_inappwebview) || Boolean(getNativeBridgeToken(target));
}

export function hasNativeAppShell(win?: NativeWebViewWindowLike): boolean {
  return Boolean(nativeBridge(win) && getNativeBridgeToken(win));
}

export function hasNativeOAuthCallbackCapability(win?: NativeWebViewWindowLike): boolean {
  const target = resolveWindow(win);
  return hasNativeAppShell(target ?? undefined) && target?.__OPENMUSIC_NATIVE_OAUTH_CALLBACK__ === true;
}

export function hasNativeSaveImageCapability(win?: NativeWebViewWindowLike): boolean {
  const target = resolveWindow(win);
  return hasNativeAppShell(target ?? undefined) && target?.__OPENMUSIC_NATIVE_SAVE_IMAGE__ === true;
}

function normalizeSaveImageError(raw: unknown): NativeSaveImageErrorCode {
  const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  switch (code) {
    case 'UNSUPPORTED':
    case 'UNSUPPORTED_ACTION':
      return 'UNSUPPORTED';
    case 'PERMISSION_DENIED':
      return 'PERMISSION_DENIED';
    case 'INVALID_IMAGE':
      return 'INVALID_IMAGE';
    case 'IMAGE_TOO_LARGE':
      return 'IMAGE_TOO_LARGE';
    case 'SAVE_IN_PROGRESS':
      return 'SAVE_IN_PROGRESS';
    case 'UNTRUSTED_ORIGIN':
      return 'BRIDGE_ERROR';
    default:
      return 'SAVE_FAILED';
  }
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

export async function saveImageWithNative(
  params: { dataUrl: string; filename: string },
  win?: NativeWebViewWindowLike,
): Promise<NativeSaveImageResult> {
  const dataUrl = String(params?.dataUrl || '').trim();
  const filename = String(params?.filename || '').trim() || 'OpenMusic-card.png';
  if (!VALID_IMAGE_DATA_URL.test(dataUrl)) {
    return { ok: false, error: 'INVALID_IMAGE', message: '图片格式无效' };
  }
  if (!hasNativeSaveImageCapability(win)) {
    return { ok: false, error: 'UNSUPPORTED' };
  }
  const bridge = nativeBridge(win);
  const bridgeToken = getNativeBridgeToken(win);
  if (!bridge || !bridgeToken) {
    return { ok: false, error: 'UNSUPPORTED' };
  }
  try {
    const response = await bridge.callHandler('omNative', {
      action: 'saveImage',
      dataUrl,
      filename,
      bridgeToken,
    });
    if (response && typeof response === 'object') {
      const record = response as Record<string, unknown>;
      if (record.ok === true) {
        const album = typeof record.album === 'string' && record.album.trim()
          ? record.album.trim()
          : undefined;
        return { ok: true, album };
      }
      const message = typeof record.message === 'string' && record.message.trim()
        ? record.message.trim()
        : undefined;
      return {
        ok: false,
        error: normalizeSaveImageError(record.error),
        message,
      };
    }
    return { ok: false, error: 'SAVE_FAILED' };
  } catch {
    return { ok: false, error: 'BRIDGE_ERROR' };
  }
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
