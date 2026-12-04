import { getRedisClient } from './roomStorage.js';
import { sanitizeDeviceId } from './deviceIdentity.js';
import { normalizeClientIp } from './clientIp.js';

const KEY_PREFIX = 'openmusic:client_network_binding:';
export const CLIENT_NETWORK_BINDING_TTL_SEC = 30 * 24 * 60 * 60;
export const GUEST_CLIENT_NETWORK_BINDING_TTL_SEC = 3 * 24 * 60 * 60;

function normalizeLocation(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 12);
}

function bindingKey({ userId, deviceId } = {}) {
  const uid = sanitizeDeviceId(userId);
  const did = sanitizeDeviceId(deviceId);
  return uid && did ? `${KEY_PREFIX}${uid}:${did}` : '';
}

function parseBinding(raw) {
  try {
    const value = JSON.parse(String(raw || ''));
    const ip = normalizeClientIp(value?.ip);
    if (!ip) return null;
    return { ip, location: normalizeLocation(value.location) };
  } catch {
    return null;
  }
}

export function createClientNetworkBindingStore({ getRedisClient: getClient = getRedisClient } = {}) {
  return {
    async resolve(identity, reported = {}, options = {}) {
      const candidate = {
        ip: normalizeClientIp(reported.ip),
        location: normalizeLocation(reported.location),
      };
      const key = bindingKey(identity);
      if (!key) return candidate;

      const client = getClient();
      if (!client) return candidate;
      const rawTtl = options && typeof options === 'object' ? Number(options.ttlSec) : NaN;
      const ttlSec = Number.isFinite(rawTtl) && rawTtl > 0
        ? Math.max(60, Math.min(CLIENT_NETWORK_BINDING_TTL_SEC, Math.floor(rawTtl)))
        : CLIENT_NETWORK_BINDING_TTL_SEC;

      try {
        const existing = parseBinding(await client.get(key));
        if (existing) return existing;
        if (!candidate.ip) return { ip: '', location: '' };

        await client.set(key, JSON.stringify(candidate), { NX: true, EX: ttlSec });
        return parseBinding(await client.get(key)) || candidate;
      } catch (err) {
        console.error('客户端展示网络信息绑定读写失败:', err?.message || err);
        return candidate;
      }
    },
  };
}

const defaultStore = createClientNetworkBindingStore();
export const resolveBoundClientNetwork = defaultStore.resolve;
