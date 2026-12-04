import { isIP } from 'node:net';

function canonicalizeIpv6(rawIpv6) {
  if (!rawIpv6 || rawIpv6.includes('%')) return '';
  try {
    const normalized = new URL(`http://[${rawIpv6}]/`).hostname.slice(1, -1);
    const mapped = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u);
    if (!mapped) return normalized;
    const high = Number.parseInt(mapped[1], 16);
    const low = Number.parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
  } catch {
    return '';
  }
}

function expandCanonicalIpv6(canonicalIpv6) {
  const [headRaw, tailRaw] = canonicalIpv6.split('::');
  const head = headRaw ? headRaw.split(':') : [];
  if (tailRaw === undefined) return head;
  const tail = tailRaw ? tailRaw.split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return [];
  return [...head, ...Array(missing).fill('0'), ...tail];
}

function ipv6Prefix64(canonicalIpv6) {
  const hextets = expandCanonicalIpv6(canonicalIpv6);
  if (hextets.length !== 8) return '';
  const prefix = canonicalizeIpv6(`${hextets[0]}:${hextets[1]}:${hextets[2]}:${hextets[3]}:0:0:0:0`);
  return prefix ? `${prefix}/64` : '';
}

function stripOptionalPort(value) {
  const bracketed = value.match(/^\[([^\]]+)\](?::(\d{1,5}))?$/u);
  if (bracketed) {
    if ((bracketed[2] !== undefined && Number(bracketed[2]) > 65535) || isIP(bracketed[1]) !== 6) return '';
    return bracketed[1];
  }
  const v4WithPort = value.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/u);
  if (v4WithPort) {
    if (Number(v4WithPort[2]) > 65535) return '';
    return v4WithPort[1];
  }
  return value;
}

/**
 * 统一规范化客户端 IP：
 * - 兼容逗号分隔头取首段、IPv4:port、[IPv6]:port
 * - 大小写不敏感还原 IPv4-mapped IPv6（::ffff:... / 0:0:0:0:0:ffff:...）
 * - 按 RFC 5952 输出小写零压缩 IPv6，非法或带 zone id 的地址返回空串
 */
export function normalizeClientIp(raw) {
  let ip = String(raw || '').trim();
  if (!ip) return '';
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
    if (!ip) return '';
  }
  ip = stripOptionalPort(ip);
  if (!ip || ip.includes('%')) return '';
  const family = isIP(ip);
  if (family === 4) return ip;
  if (family === 6) return canonicalizeIpv6(ip);
  return '';
}

/**
 * 将客户端 IP 映射为限流与风控归并桶：
 * - IPv4 与 ::1 保持原值
 * - 其余 IPv6 统一归并到标准 /64 前缀，避免隐私临时地址轮换引发误报或绕过限流
 */
export function toIpBucket(raw) {
  const ip = normalizeClientIp(raw);
  if (!ip) return '';
  if (isIP(ip) === 4 || ip === '::1') return ip;
  return ipv6Prefix64(ip);
}

/**
 * 规范化封禁或检索目标：支持单个 IPv4/IPv6 或 IPv6 /64 网段
 */
export function normalizeIpTarget(raw) {
  const text = String(raw || '').trim();
  if (!text || text.includes(',')) return '';
  const subnetMatch = text.match(/^(.+)\/64$/u);
  if (subnetMatch) {
    const rawBase = subnetMatch[1].trim();
    if (!rawBase || rawBase.includes('%') || isIP(rawBase) !== 6) return '';
    const base = canonicalizeIpv6(rawBase);
    if (!base || isIP(base) !== 6) return '';
    return ipv6Prefix64(base);
  }
  return normalizeClientIp(text);
}

/**
 * 判断候选 IP 是否命中指定封禁目标（支持精确 IP 或 IPv6 /64 网段）
 */
export function matchesIpTarget(target, candidateRaw) {
  const normalizedTarget = normalizeIpTarget(target);
  const candidate = normalizeClientIp(candidateRaw);
  if (!normalizedTarget || !candidate) return false;
  if (normalizedTarget === candidate) return true;
  if (normalizedTarget.endsWith('/64') && isIP(candidate) === 6) {
    return ipv6Prefix64(candidate) === normalizedTarget;
  }
  return false;
}
