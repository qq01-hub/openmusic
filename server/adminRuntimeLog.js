/**
 * 管理后台脱敏运行告警环形缓冲区（内存常驻，上限 80 条）。
 * 仅用于在线诊断可观测性，严禁记录或透出任何密钥、Cookie、Token、密码或完整授权头。
 */

const MAX_RUNTIME_EVENTS = 80;
const ALLOWED_LEVELS = new Set(['error', 'warn', 'info']);
const ALLOWED_SCOPES = new Set(['ai', 'meting', 'redis', 'auth', 'music_api', 'system']);

/** @type {Array<{ id: string, at: number, level: 'error'|'warn'|'info', scope: string, code: string, message: string, detail: string }>} */
const runtimeEvents = [];
let eventSeq = 0;

/** 严格脱敏，防止第三方 SDK / 上游报错消息里夹带密钥、Cookie、Token 或带凭据 URL */
export function redactRuntimeText(input, maxLength = 240) {
  let text = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  text = text
    // URL 中携带的 user:pass@
    .replace(/(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, '$1***:***@')
    // Bearer / Basic 授权凭据
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [REDACTED]')
    // 常见 sk-/rk-/pk-/ghp_/gho_ 等前缀密钥
    .replace(/\b(?:sk|rk|pk|ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/gi, '[REDACTED]')
    // key=value / key: value 形态敏感字段
    .replace(
      /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token|secret|password|passwd|cookie|set-cookie|authorization|x-api-key|auth)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}]+)/gi,
      '$1$2[REDACTED]',
    );
  if (text.length > maxLength) {
    text = `${text.slice(0, Math.max(0, maxLength - 1))}…`;
  }
  return text;
}

export function recordRuntimeEvent({
  level = 'warn',
  scope = 'system',
  message = '',
  detail = '',
  code = '',
} = {}) {
  const safeMessage = redactRuntimeText(message, 240);
  if (!safeMessage) return null;
  const safeLevel = ALLOWED_LEVELS.has(level) ? level : 'warn';
  const safeScope = ALLOWED_SCOPES.has(scope) ? scope : 'system';
  const safeDetail = redactRuntimeText(detail, 240);
  const safeCode = String(code || '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 48);
  eventSeq += 1;
  const entry = {
    id: `rt-${Date.now().toString(36)}-${eventSeq.toString(36)}`,
    at: Date.now(),
    level: safeLevel,
    scope: safeScope,
    code: safeCode,
    message: safeMessage,
    detail: safeDetail,
  };
  runtimeEvents.unshift(entry);
  if (runtimeEvents.length > MAX_RUNTIME_EVENTS) {
    runtimeEvents.length = MAX_RUNTIME_EVENTS;
  }
  return entry;
}

export function listRuntimeEvents({ scope = '', level = '', limit = MAX_RUNTIME_EVENTS } = {}) {
  const normalizedScope = String(scope || '').trim().toLowerCase();
  const normalizedLevel = String(level || '').trim().toLowerCase();
  const maxItems = Math.max(1, Math.min(Number(limit) || MAX_RUNTIME_EVENTS, MAX_RUNTIME_EVENTS));
  const filtered = runtimeEvents.filter((item) => {
    if (normalizedScope && item.scope !== normalizedScope) return false;
    if (normalizedLevel && item.level !== normalizedLevel) return false;
    return true;
  });
  return filtered.slice(0, maxItems);
}

export function getRuntimeEventStats() {
  let errorCount = 0;
  let warnCount = 0;
  for (const item of runtimeEvents) {
    if (item.level === 'error') errorCount += 1;
    else if (item.level === 'warn') warnCount += 1;
  }
  return {
    total: runtimeEvents.length,
    errorCount,
    warnCount,
    lastEventAt: runtimeEvents[0]?.at || 0,
  };
}

export function clearRuntimeEvents() {
  const cleared = runtimeEvents.length;
  runtimeEvents.length = 0;
  return cleared;
}
