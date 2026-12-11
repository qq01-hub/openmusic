export const CHAT_RECALL_WINDOW_MS = 2 * 60 * 1000;

export function canRecallChatMessage(
  msg: { userId: string; kind?: string; timestamp: number },
  myUserId: string,
  options: {
    canModerate?: boolean;
    isOwner?: boolean;
    creatorId?: string | null;
    adminIds?: string[];
    now?: number;
  } = {},
): boolean {
  if (!myUserId) return false;
  if (msg.kind && msg.kind !== 'chat') return false;
  const isSelf = msg.userId === myUserId;
  if (!isSelf && !options.canModerate) return false;
  if (!isSelf && options.canModerate) {
    if (options.creatorId && msg.userId === options.creatorId) return false;
    if (
      !options.isOwner
      && Array.isArray(options.adminIds)
      && options.adminIds.includes(msg.userId)
    ) {
      return false;
    }
  }
  if (isSelf && !options.canModerate) {
    const now = options.now ?? Date.now();
    return now - (msg.timestamp || 0) <= CHAT_RECALL_WINDOW_MS;
  }
  return true;
}

let hmFormatter: Intl.DateTimeFormat | null = null;
let mdFormatter: Intl.DateTimeFormat | null = null;
let fullFormatter: Intl.DateTimeFormat | null = null;
let fullWithSecFormatter: Intl.DateTimeFormat | null = null;

function getHmFormatter(): Intl.DateTimeFormat {
  if (!hmFormatter) {
    hmFormatter = new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return hmFormatter;
}

function getMdFormatter(): Intl.DateTimeFormat {
  if (!mdFormatter) {
    mdFormatter = new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
    });
  }
  return mdFormatter;
}

function getFullFormatter(): Intl.DateTimeFormat {
  if (!fullFormatter) {
    fullFormatter = new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return fullFormatter;
}

function getFullWithSecFormatter(): Intl.DateTimeFormat {
  if (!fullWithSecFormatter) {
    fullWithSecFormatter = new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  }
  return fullWithSecFormatter;
}

let cachedTodayStartMs = 0;
let cachedTomorrowStartMs = 0;
let cachedYesterdayStartMs = 0;
let cachedCurrentYear = 0;
let cachedDayKey = '';
const CHAT_TIME_CACHE_LIMIT = 512;
const chatTimeCache = new Map<number, string>();
const chatFullTimeCache = new Map<number, string>();

function ensureDayBounds() {
  const nowMs = Date.now();
  if (nowMs >= cachedTodayStartMs && nowMs < cachedTomorrowStartMs) return;
  const now = new Date(nowMs);
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  // 按本地日历计算昨日/今日/明日零点，准确跨越 23h/25h 夏令时切换日
  const startOfToday = new Date(year, month, day).getTime();
  const startOfTomorrow = new Date(year, month, day + 1).getTime();
  const startOfYesterday = new Date(year, month, day - 1).getTime();
  cachedTodayStartMs = startOfToday;
  cachedTomorrowStartMs = startOfTomorrow;
  cachedYesterdayStartMs = startOfYesterday;
  cachedCurrentYear = year;
  const nextDayKey = `${year}-${month}-${day}:${startOfToday}:${startOfYesterday}`;
  if (nextDayKey !== cachedDayKey) {
    cachedDayKey = nextDayKey;
    chatTimeCache.clear();
  }
}

export function formatChatTime(timestamp: number): string {
  if (!timestamp) return '';
  try {
    ensureDayBounds();
    const minuteKey = Math.floor(timestamp / 60_000);
    const cached = chatTimeCache.get(minuteKey);
    if (cached !== undefined) {
      chatTimeCache.delete(minuteKey);
      chatTimeCache.set(minuteKey, cached);
      return cached;
    }

    const date = new Date(timestamp);
    const time = getHmFormatter().format(date);
    let formatted: string;
    if (timestamp >= cachedTodayStartMs && timestamp < cachedTomorrowStartMs) {
      formatted = time;
    } else if (timestamp >= cachedYesterdayStartMs && timestamp < cachedTodayStartMs) {
      formatted = `昨天 ${time}`;
    } else if (date.getFullYear() === cachedCurrentYear) {
      formatted = `${getMdFormatter().format(date)} ${time}`;
    } else {
      formatted = getFullFormatter().format(date);
    }

    if (chatTimeCache.size >= CHAT_TIME_CACHE_LIMIT) {
      const oldest = chatTimeCache.keys().next().value;
      if (oldest !== undefined) chatTimeCache.delete(oldest);
    }
    chatTimeCache.set(minuteKey, formatted);
    return formatted;
  } catch {
    return '';
  }
}

export function formatChatFullTime(timestamp: number): string {
  if (!timestamp) return '';
  const secKey = Math.floor(timestamp / 1000);
  const cached = chatFullTimeCache.get(secKey);
  if (cached !== undefined) {
    chatFullTimeCache.delete(secKey);
    chatFullTimeCache.set(secKey, cached);
    return cached;
  }
  try {
    const formatted = getFullWithSecFormatter().format(new Date(timestamp));
    if (chatFullTimeCache.size >= CHAT_TIME_CACHE_LIMIT) {
      const oldest = chatFullTimeCache.keys().next().value;
      if (oldest !== undefined) chatFullTimeCache.delete(oldest);
    }
    chatFullTimeCache.set(secKey, formatted);
    return formatted;
  } catch {
    return '';
  }
}

export function isChatStickerMessage(
  imageUrl?: string | null,
  imageKey?: string | null,
  asSticker?: boolean | null,
) {
  if (asSticker) return true;
  if (imageKey && String(imageKey).startsWith('local-sticker:')) return true;
  if (!imageUrl) return false;
  if (!imageKey) return true;
  return false;
}

export function compactReplyText(
  text: string,
  imageUrl?: string | null,
  imageKey?: string | null,
  asSticker?: boolean | null,
) {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized) return normalized.slice(0, 48);
  if (imageUrl || imageKey || asSticker) {
    return isChatStickerMessage(imageUrl, imageKey, asSticker) ? '[表情包]' : '[图片]';
  }
  return '';
}

/** 聊天音乐卡片的可读文案（回复引用、通知、撤回提示都用它） */
function compactSongCardText(song?: { name?: string; artist?: string } | null): string {
  if (!song?.name) return '[音乐卡片]';
  const artist = String(song.artist || '').trim();
  return `[音乐] ${song.name}${artist ? ` - ${artist}` : ''}`.slice(0, 48);
}

/** 一条消息可能带多张卡片，取首张作为引用/通知文案 */
export function compactSongCardsText(
  songs?: Array<{ name?: string; artist?: string }> | null,
): string {
  if (!songs?.length) return '';
  const first = compactSongCardText(songs[0]);
  return songs.length > 1 ? `${first} 等 ${songs.length} 首`.slice(0, 48) : first;
}

export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const MENTION_ALL_LABEL = '全体成员';

export function buildMentionPrefix(nickname: string) {
  return `@${nickname} `;
}

export function collectMentionLabels(nicknames: string[]): string[] {
  const labels = [MENTION_ALL_LABEL, ...nicknames.filter(Boolean)];
  return [...new Set(labels)].sort((a, b) => b.length - a.length);
}

/** 从光标前文本提取 @ 后的查询串（允许昵称含空格） */
export function getMentionQueryFromTail(text: string): string | null {
  const atIndex = text.lastIndexOf('@');
  if (atIndex < 0) return null;
  return text.slice(atIndex + 1);
}

/** 文本开头是否为已知 @提及，返回剥离后的正文 */
export function stripLeadingMention(value: string, nicknames: string[] = []) {
  const labels = collectMentionLabels(nicknames);
  for (const label of labels) {
    const prefix = `@${label}`;
    if (!value.startsWith(prefix)) continue;
    const tail = value.slice(prefix.length);
    if (tail === '' || tail.startsWith(' ')) {
      return tail.trimStart();
    }
  }
  return value;
}

export function hasMentionInText(messageText: string, targetNickname: string) {
  const prefix = `@${targetNickname}`;
  let from = 0;
  while (from < messageText.length) {
    const at = messageText.indexOf(prefix, from);
    if (at < 0) return false;
    const tail = messageText.slice(at + prefix.length);
    if (tail === '' || tail.startsWith(' ')) return true;
    from = at + 1;
  }
  return false;
}

export function hasMentionAllInText(messageText: string) {
  return hasMentionInText(messageText, MENTION_ALL_LABEL);
}

export function matchesMentionAllQuery(query: string) {
  const normalized = query.trim().toLowerCase();
  return !normalized || MENTION_ALL_LABEL.toLowerCase().startsWith(normalized)
    || normalized.startsWith(MENTION_ALL_LABEL.toLowerCase());
}

export type MentionTextSegment =
  | { type: 'text'; value: string }
  | { type: 'mention'; value: string };

const mentionLabelsByNicknames = new WeakMap<string[], string[]>();

/** 按房间昵称最长匹配拆分 @ 提及（支持昵称含空格） */
export function tokenizeMentionSegments(text: string, nicknames: string[]): MentionTextSegment[] {
  if (!text.includes('@')) return [{ type: 'text', value: text }];
  let labels = mentionLabelsByNicknames.get(nicknames);
  if (!labels) {
    labels = collectMentionLabels(nicknames);
    mentionLabelsByNicknames.set(nicknames, labels);
  }
  const segments: MentionTextSegment[] = [];
  let i = 0;

  while (i < text.length) {
    const at = text.indexOf('@', i);
    if (at < 0) {
      if (i < text.length) segments.push({ type: 'text', value: text.slice(i) });
      break;
    }
    if (at > i) segments.push({ type: 'text', value: text.slice(i, at) });

    const after = text.slice(at + 1);
    let matched: string | null = null;
    for (const label of labels) {
      if (!after.startsWith(label)) continue;
      const tail = after.slice(label.length);
      if (tail === '' || tail.startsWith(' ')) {
        matched = label;
        break;
      }
    }

    if (matched) {
      segments.push({ type: 'mention', value: `@${matched}` });
      i = at + 1 + matched.length;
      continue;
    }

    const partial = after.match(/^([^\s@]+)/);
    if (partial) {
      segments.push({ type: 'mention', value: `@${partial[1]}` });
      i = at + 1 + partial[1].length;
    } else {
      segments.push({ type: 'text', value: '@' });
      i = at + 1;
    }
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: text }];
}

export function mentionQueryMatchesNickname(query: string, nickname: string): boolean {
  const q = query.trim().toLowerCase();
  const name = nickname.toLowerCase();
  if (!q) return true;
  return name.includes(q) || name.startsWith(q);
}

/**
 * 光标前 @ 后已是完整提及（`@昵称 `），不再弹出选择框。
 * 用于引用回复 / 点击名字插入后，避免只剩一人还挂着候选列表。
 */
export function isCompletedMentionQuery(query: string, nicknames: string[]): boolean {
  const labels = collectMentionLabels(nicknames);
  for (const label of labels) {
    if (query.startsWith(`${label} `)) return true;
  }
  return false;
}

export const CHAT_PHOTO_CLASS = 'max-h-40 max-w-[220px] object-contain';
export const CHAT_STICKER_CLASS = 'max-h-28 max-w-[8.5rem] rounded-xl object-contain';
