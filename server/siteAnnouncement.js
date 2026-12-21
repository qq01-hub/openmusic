import { getRedisClient } from './roomStorage.js';

const REDIS_KEY = 'openmusic:site:announcement';
const MAX_TITLE_LENGTH = 40;
const MAX_TEXT_LENGTH = 4000;
const MAX_IMAGE_URL_LENGTH = 512;

/** 当前生效的公告（进程内缓存，持久化只写 Redis） */
let current = emptyPayload();

function isBlockedImageHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '0.0.0.0' || host === '::' || host === '::1') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)) return true;
  if (/^(fc|fd|fe[89ab])/i.test(host)) return true;
  return false;
}

/**
 * 校验公告图片地址：允许空字符串、站内相对路径（以 / 开头且非 //）或公开 HTTPS 链接。
 * @param {unknown} raw
 * @returns {{ ok: boolean, value: string, error?: string }}
 */
export function sanitizeSiteAnnouncementImageUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > MAX_IMAGE_URL_LENGTH) {
    return { ok: false, value: '', error: `公告图片地址长度不能超过 ${MAX_IMAGE_URL_LENGTH} 个字符` };
  }
  if (/[\u0000-\u001F\u007F\s\\]/.test(trimmed)) {
    return { ok: false, value: '', error: '公告图片地址包含非法字符' };
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      return { ok: false, value: '', error: '公告图片地址仅支持站内路径（以 / 开头）或 HTTPS 图片链接' };
    }
    const pathname = trimmed.split(/[?#]/, 1)[0];
    if (pathname.split('/').some((seg) => seg === '..')) {
      return { ok: false, value: '', error: '公告图片路径不允许包含上级目录跳转' };
    }
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isBlockedImageHost(parsed.hostname)) {
      return { ok: false, value: '', error: '公告图片地址仅支持站内路径（以 / 开头）或公开 HTTPS 图片链接' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, value: '', error: '公告图片地址格式无效' };
  }
}

function emptyPayload() {
  return {
    enabled: false,
    id: '',
    title: '站点公告',
    text: '',
    imageUrl: '',
  };
}

// 内部存储保留草稿（停用时也保留 title/text/imageUrl，便于后台再次启用）
function sanitize(raw = {}) {
  const id = String(raw.id || '').trim().slice(0, 64);
  const title = String(raw.title || '站点公告').trim().slice(0, MAX_TITLE_LENGTH) || '站点公告';
  const text = String(raw.text || '').trim().slice(0, MAX_TEXT_LENGTH);
  const checkedImage = sanitizeSiteAnnouncementImageUrl(raw.imageUrl);
  const imageUrl = checkedImage.ok ? checkedImage.value : '';
  return {
    enabled: Boolean(raw.enabled) && Boolean(id) && Boolean(text || imageUrl),
    id,
    title,
    text,
    imageUrl,
  };
}

/** 启动时从 Redis 加载；需在 Redis 就绪后调用。 */
export async function initSiteAnnouncement() {
  const client = getRedisClient();
  if (!client) {
    current = emptyPayload();
    console.error('site-announcement: Redis 不可用，公告为空');
    return;
  }
  try {
    const raw = await client.get(REDIS_KEY);
    if (raw) current = sanitize(JSON.parse(raw));
  } catch (err) {
    console.error('site-announcement Redis 读取失败:', err?.message || err);
  }
}

/** 公开接口视图：停用时不泄露草稿内容 */
export function getSiteAnnouncement() {
  if (!current.enabled) {
    return { enabled: false, id: '', title: current.title, text: '', imageUrl: '' };
  }
  return current;
}

/** 管理后台视图：含停用状态下保留的草稿 */
export function getSiteAnnouncementForAdmin() {
  return current;
}

/**
 * 管理后台保存公告。
 * @param {{ enabled?: boolean, title?: string, text?: string, imageUrl?: string, bumpId?: boolean }} raw
 * bumpId=true 或首次启用时生成新 id（已读用户会重新弹窗）
 */
export async function setSiteAnnouncement(raw = {}) {
  const enabled = Boolean(raw.enabled);
  const title = String(raw.title || '站点公告').trim().slice(0, MAX_TITLE_LENGTH) || '站点公告';
  const text = String(raw.text || '').trim().slice(0, MAX_TEXT_LENGTH);
  const imageCheck = sanitizeSiteAnnouncementImageUrl(raw.imageUrl);
  if (!imageCheck.ok) {
    return { success: false, error: imageCheck.error };
  }
  const imageUrl = imageCheck.value;

  if (enabled && !text && !imageUrl) {
    return { success: false, error: '公告内容或图片至少填写一项' };
  }

  let id = current.id;
  if (enabled && (raw.bumpId || !id)) {
    id = `a${Date.now().toString(36)}`;
  }

  const payload = sanitize({ enabled, id, title, text, imageUrl });
  const previous = current;
  current = payload;

  const client = getRedisClient();
  if (!client) {
    current = previous;
    return { success: false, error: 'Redis 不可用，公告无法保存' };
  }
  try {
    await client.set(REDIS_KEY, JSON.stringify(payload));
  } catch (err) {
    current = previous;
    console.error('site-announcement Redis 写入失败:', err?.message || err);
    return { success: false, error: '公告写入 Redis 失败' };
  }

  return { success: true, announcement: payload };
}
