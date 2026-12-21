import { fetchWithTimeout } from '../api/http';

export type SiteAnnouncement = {
  enabled: boolean;
  id: string;
  title: string;
  text: string;
  imageUrl?: string;
};

const STORAGE_KEY = 'openmusic:site-announcement-seen-id';

export function sanitizeAnnouncementImageUrl(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 512) return '';
  if (/[\u0000-\u001F\u007F\s\\]/.test(trimmed)) return '';
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return '';
    const pathname = trimmed.split(/[?#]/, 1)[0];
    if (pathname.split('/').some((seg) => seg === '..')) return '';
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export async function fetchSiteAnnouncement(): Promise<SiteAnnouncement | null> {
  try {
    const res = await fetchWithTimeout('/api/site-announcement', { method: 'GET' }, 5000);
    if (!res.ok) return null;
    const data = await res.json() as Partial<SiteAnnouncement>;
    const id = String(data.id || '').trim();
    const text = String(data.text || '').trim();
    const imageUrl = sanitizeAnnouncementImageUrl(data.imageUrl);
    const enabled = Boolean(data.enabled) && Boolean(id) && Boolean(text || imageUrl);
    return {
      enabled,
      id: enabled ? id : '',
      title: String(data.title || '站点公告').trim() || '站点公告',
      text: enabled ? text : '',
      imageUrl: enabled ? imageUrl : '',
    };
  } catch {
    return null;
  }
}

export function hasSeenSiteAnnouncement(id: string): boolean {
  const revision = String(id || '').trim();
  if (!revision) return true;
  try {
    return localStorage.getItem(STORAGE_KEY) === revision;
  } catch {
    return false;
  }
}

export function markSiteAnnouncementSeen(id: string): void {
  const revision = String(id || '').trim();
  if (!revision) return;
  try {
    localStorage.setItem(STORAGE_KEY, revision);
  } catch {
    // localStorage may be unavailable.
  }
}

export function shouldAutoShowSiteAnnouncement(announcement: SiteAnnouncement | null | undefined): boolean {
  if (!announcement?.enabled || !announcement.id) return false;
  const hasContent = Boolean(announcement.text.trim() || sanitizeAnnouncementImageUrl(announcement.imageUrl));
  if (!hasContent) return false;
  return !hasSeenSiteAnnouncement(announcement.id);
}
