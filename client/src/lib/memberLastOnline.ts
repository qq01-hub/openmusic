const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

/** 超过该天数（或暂无历史记录）视为长期未在线，在贵宾管理中弱高亮提醒以便清理 */
export const STALE_MEMBER_THRESHOLD_MS = 14 * DAY_MS;

export interface MemberLastOnlineSummary {
  text: string;
  stale: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatMemberLastOnlineShort(
  timestamp?: number,
  now = Date.now(),
): MemberLastOnlineSummary {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) {
    return { text: '暂无记录', stale: true };
  }
  const diffMs = Math.max(0, now - timestamp);
  if (diffMs < MINUTE_MS) {
    return { text: '刚刚在线', stale: false };
  }
  if (diffMs < HOUR_MS) {
    return { text: `${Math.floor(diffMs / MINUTE_MS)} 分钟前`, stale: false };
  }
  if (diffMs < DAY_MS) {
    return { text: `${Math.floor(diffMs / HOUR_MS)} 小时前`, stale: false };
  }
  if (diffMs < MONTH_MS) {
    return {
      text: `${Math.floor(diffMs / DAY_MS)} 天前`,
      stale: diffMs >= STALE_MEMBER_THRESHOLD_MS,
    };
  }
  if (diffMs < YEAR_MS) {
    return { text: `${Math.floor(diffMs / MONTH_MS)} 个月前`, stale: true };
  }
  return { text: `${Math.floor(diffMs / YEAR_MS)} 年前`, stale: true };
}

export function formatMemberLastOnlineExact(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) {
    return '暂无记录';
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '暂无记录';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatMemberDateOnly(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) {
    return '';
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 离线贵宾按「最久未在线」优先排序（暂无记录最前，其次时间戳升序），便于房主快速清理长期离线成员 */
export function compareOfflineMembersByStaleness(
  a: { lastOnlineAt?: number; nickname: string },
  b: { lastOnlineAt?: number; nickname: string },
): number {
  const aTs = a.lastOnlineAt && Number.isFinite(a.lastOnlineAt) && a.lastOnlineAt > 0 ? a.lastOnlineAt : 0;
  const bTs = b.lastOnlineAt && Number.isFinite(b.lastOnlineAt) && b.lastOnlineAt > 0 ? b.lastOnlineAt : 0;
  if (aTs !== bTs) return aTs - bTs;
  return a.nickname.localeCompare(b.nickname, 'zh-CN');
}
