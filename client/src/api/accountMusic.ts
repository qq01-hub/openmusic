import { fetchWithTimeout } from './http';
import type { FavoritePlatformSyncPrefs, RoomMusicAccount, RoomMusicAccounts } from '../types';

type ResponseData = {
  success?: boolean;
  accounts?: RoomMusicAccounts;
  account?: RoomMusicAccount;
  prefs?: FavoritePlatformSyncPrefs;
  error?: string;
  code?: string;
};

export const DEFAULT_FAVORITE_SYNC_PREFS: FavoritePlatformSyncPrefs = {
  syncEnabled: false,
  syncUnfavorite: false,
};

async function read(response: Response): Promise<ResponseData> {
  const data = await response.json().catch(() => ({})) as ResponseData;
  if (!response.ok || data.success === false) throw Object.assign(new Error(data.error || '账户会员操作失败'), { code: data.code });
  return data;
}

export async function fetchAccountMusicAccounts(): Promise<RoomMusicAccounts> {
  const response = await fetchWithTimeout('/api/account/music-accounts', { cache: 'no-store' }, 8000);
  const data = await read(response);
  return data.accounts || { netease: null, tencent: null, kugou: null, qishui: null };
}

export async function setAccountMusicShared(platform: keyof RoomMusicAccounts, shared: boolean): Promise<RoomMusicAccount | null> {
  const response = await fetchWithTimeout(`/api/account/music-accounts/${encodeURIComponent(platform)}/shared`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shared }),
  }, 30_000);
  const data = await read(response);
  return data.account || null;
}

export async function deleteAccountMusicAccount(platform: keyof RoomMusicAccounts): Promise<RoomMusicAccounts> {
  const response = await fetchWithTimeout(`/api/account/music-accounts/${encodeURIComponent(platform)}`, { method: 'DELETE' }, 10000);
  const data = await read(response);
  return data.accounts || { netease: null, tencent: null, kugou: null, qishui: null };
}

export async function fetchFavoriteSyncPrefs(): Promise<FavoritePlatformSyncPrefs> {
  const response = await fetchWithTimeout('/api/account/favorite-sync', { cache: 'no-store' }, 8000);
  const data = await read(response);
  return {
    syncEnabled: data.prefs?.syncEnabled === true,
    syncUnfavorite: data.prefs?.syncUnfavorite === true,
  };
}

export async function updateFavoriteSyncPrefs(
  patch: Partial<FavoritePlatformSyncPrefs>,
): Promise<FavoritePlatformSyncPrefs> {
  const response = await fetchWithTimeout('/api/account/favorite-sync', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }, 10_000);
  const data = await read(response);
  return {
    syncEnabled: data.prefs?.syncEnabled === true,
    syncUnfavorite: data.prefs?.syncUnfavorite === true,
  };
}

type PersonalMusicPlatform = 'netease' | 'tencent' | 'kugou' | 'qishui';

async function readActionJson(response: Response, fallbackError: string): Promise<Record<string, unknown>> {
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || data.success === false) {
    return {
      success: false,
      error: typeof data.error === 'string' && data.error.trim() ? data.error : fallbackError,
      code: typeof data.code === 'string' ? data.code : undefined,
      alreadyShared: Boolean(data.alreadyShared),
    };
  }
  return { success: true, ...data };
}

export async function createPersonalMusicQr(
  platform: PersonalMusicPlatform,
  kugouPlatform?: 'lite' | 'standard',
): Promise<{ success: boolean; error?: string; code?: string; data?: Record<string, unknown> }> {
  try {
    const response = await fetchWithTimeout('/api/music/my-library/accounts/qr/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(kugouPlatform ? { platform, kugouPlatform } : { platform }),
    }, 15_000);
    return await readActionJson(response, '二维码生成失败') as {
      success: boolean;
      error?: string;
      code?: string;
      data?: Record<string, unknown>;
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : '二维码生成失败' };
  }
}

export async function checkPersonalMusicQr(
  payload: Record<string, unknown>,
): Promise<{ success: boolean; error?: string; code?: string; data?: Record<string, unknown> }> {
  try {
    const response = await fetchWithTimeout('/api/music/my-library/accounts/qr/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, 15_000);
    return await readActionJson(response, '扫码状态查询失败') as {
      success: boolean;
      error?: string;
      code?: string;
      data?: Record<string, unknown>;
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : '扫码状态查询失败' };
  }
}

export async function bindPersonalMusicAccount(payload: {
  sessionId: string;
  shared?: boolean;
}): Promise<{
  success: boolean;
  error?: string;
  code?: string;
  shareIntercepted?: boolean;
  message?: string;
  account?: RoomMusicAccount;
  accounts?: RoomMusicAccounts;
}> {
  try {
    const response = await fetchWithTimeout('/api/music/my-library/accounts/bind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, 30_000);
    return await readActionJson(response, '个人音源账号绑定失败') as {
      success: boolean;
      error?: string;
      code?: string;
      shareIntercepted?: boolean;
      message?: string;
      account?: RoomMusicAccount;
      accounts?: RoomMusicAccounts;
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : '个人音源账号绑定失败' };
  }
}

export async function setPersonalMusicShared(
  platform: PersonalMusicPlatform,
  shared: boolean,
): Promise<{
  success: boolean;
  error?: string;
  code?: string;
  alreadyShared?: boolean;
  account?: RoomMusicAccount;
  accounts?: RoomMusicAccounts;
}> {
  try {
    const response = await fetchWithTimeout(`/api/music/my-library/accounts/${encodeURIComponent(platform)}/shared`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shared }),
    }, 30_000);
    return await readActionJson(response, shared ? '加入共享失败' : '取消共享失败') as {
      success: boolean;
      error?: string;
      code?: string;
      alreadyShared?: boolean;
      account?: RoomMusicAccount;
      accounts?: RoomMusicAccounts;
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : '共享状态更新失败' };
  }
}

export async function unbindPersonalMusicAccount(
  platform: PersonalMusicPlatform,
): Promise<{ success: boolean; error?: string; accounts?: RoomMusicAccounts }> {
  try {
    const response = await fetchWithTimeout(`/api/music/my-library/accounts/${encodeURIComponent(platform)}`, {
      method: 'DELETE',
    }, 15_000);
    return await readActionJson(response, '解绑失败') as {
      success: boolean;
      error?: string;
      accounts?: RoomMusicAccounts;
    };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : '解绑失败' };
  }
}
