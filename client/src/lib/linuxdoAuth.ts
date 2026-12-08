import { fetchWithTimeout } from '../api/http';
import { buildOAuthStartUrl, detectOAuthClientType, openExternalOAuthUrl } from './clientOAuth';

export interface LinuxdoBinding {
  linuxdoId: string;
  username: string;
  avatarUrl: string;
  boundAt: number;
}

export interface LinuxdoStatus {
  enabled: boolean;
  bound: LinuxdoBinding | null;
}

/** 当前浏览器身份是否已绑定 Linux.do（未配置该功能时 enabled 为 false） */
export async function fetchLinuxdoStatus(roomId?: string): Promise<LinuxdoStatus> {
  try {
    const res = await fetchWithTimeout(`/api/auth/linuxdo/status${roomId ? `?roomId=${encodeURIComponent(roomId)}` : ''}`, {}, 8000);
    if (!res.ok) return { enabled: false, bound: null };
    const data = await res.json().catch(() => ({}));
    return { enabled: Boolean(data.enabled), bound: data.bound ?? null };
  } catch {
    return { enabled: false, bound: null };
  }
}

async function startLinuxdoRoomOAuth(purpose: 'bind' | 'recover', roomId: string, returnPath: string): Promise<void> {
  const client = detectOAuthClientType();
  const target = buildOAuthStartUrl({ provider: 'linuxdo', purpose, roomId, returnPath, client });
  if (client === 'app' || client === 'desktop') {
    try {
      const res = await fetchWithTimeout(target, {}, 12000);
      const data = await res.json().catch(() => ({})) as { url?: string; error?: string };
      if (!res.ok || typeof data.url !== 'string') {
        throw new Error(data.error || 'Linux.do 授权准备失败');
      }
      const opened = await openExternalOAuthUrl(data.url, client);
      if (!opened) throw new Error('无法打开系统浏览器完成授权');
    } catch (error) {
      window.dispatchEvent(new CustomEvent('openmusic:visual-toast', {
        detail: { message: error instanceof Error ? error.message : 'Linux.do 授权准备失败', type: 'error' },
      }));
    }
    return;
  }
  window.location.href = target;
}

/** 跳转到 Linux.do 完成绑定（房主专用，需要 roomId 校验房主身份） */
export function startLinuxdoBind(roomId: string, returnPath: string): void {
  void startLinuxdoRoomOAuth('bind', roomId, returnPath);
}

/** 跳转到 Linux.do 完成身份找回（任何人都可发起，只有此前绑定过的账号才能找回成功） */
export function startLinuxdoRecover(roomId: string, returnPath: string): void {
  void startLinuxdoRoomOAuth('recover', roomId, returnPath);
}

export async function unbindLinuxdo(roomId?: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetchWithTimeout('/api/auth/linuxdo/unbind', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ roomId }) }, 10000);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { success: false, error: data.error || '解绑失败' };
    return { success: true };
  } catch {
    return { success: false, error: '网络错误，解绑失败' };
  }
}

const LINUXDO_RESULT_MESSAGES: Record<string, { message: string; type: 'success' | 'error' }> = {
  bound: { message: '已绑定 Linux.do 账号', type: 'success' },
  recovered: { message: '已通过 Linux.do 找回房间身份', type: 'success' },
  'room-notfound': { message: '房间不存在', type: 'error' },
  denied: { message: '该身份不能找回此房间', type: 'error' },
  notfound: { message: '这个 Linux.do 账号还没有绑定过任何身份', type: 'error' },
  expired: { message: '登录已过期或身份已变化，请重试', type: 'error' },
  error: { message: 'Linux.do 登录失败，请稍后再试', type: 'error' },
};

export function getLinuxdoResultMessage(result: string | undefined): { message: string; type: 'success' | 'error' } | null {
  if (!result) return null;
  return LINUXDO_RESULT_MESSAGES[result] || null;
}

/** 从当前地址栏读取 `?linuxdo=` 回跳结果并清理该参数，返回要展示的提示（没有则为 null） */
export function consumeLinuxdoReturnParam(): { message: string; type: 'success' | 'error' } | null {
  const url = new URL(window.location.href);
  const result = url.searchParams.get('linuxdo');
  if (!result) return null;

  url.searchParams.delete('linuxdo');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);

  return getLinuxdoResultMessage(result);
}
