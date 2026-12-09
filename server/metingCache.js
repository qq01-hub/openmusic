/**
 * 轻量进程内响应缓存：同一 key 的并发加载共享同一个 Promise。
 * 失败不写入缓存，避免上游短暂故障被放大成缓存故障。
 */
export function createMetingResponseCache({
  ttlMs = 30_000,
  maxEntries = 2048,
  shouldCache = () => true,
  resolveTtlMs = (_value, requestedTtlMs) => requestedTtlMs,
} = {}) {
  const values = new Map();
  const inflight = new Map();
  const keyEpochs = new Map();
  let globalEpoch = 0;
  let lastSweepAt = 0;
  const sweepIntervalMs = Math.max(5_000, Math.min(30_000, Math.floor(ttlMs / 2) || 5_000));

  function bumpKeyEpoch(cacheKey) {
    keyEpochs.set(cacheKey, (keyEpochs.get(cacheKey) || 0) + 1);
    if (keyEpochs.size > maxEntries * 2) {
      const oldest = keyEpochs.keys().next().value;
      if (oldest !== undefined) keyEpochs.delete(oldest);
    }
  }

  function prune(now = Date.now(), forceSweep = false) {
    if (forceSweep || (values.size >= maxEntries && now - lastSweepAt >= sweepIntervalMs)) {
      lastSweepAt = now;
      for (const [key, entry] of values) {
        if (entry.expiresAt <= now) values.delete(key);
      }
    }
    while (values.size > maxEntries) {
      const oldest = values.keys().next().value;
      if (oldest === undefined) break;
      values.delete(oldest);
    }
  }

  async function get(key, loader, requestedTtlMs = ttlMs) {
    const cacheKey = String(key);
    const now = Date.now();
    const cached = values.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      values.delete(cacheKey);
      values.set(cacheKey, cached);
      return cached.value;
    }
    if (cached) values.delete(cacheKey);

    const pending = inflight.get(cacheKey);
    if (pending) return pending;

    const startGlobalEpoch = globalEpoch;
    const startKeyEpoch = keyEpochs.get(cacheKey) || 0;
    const request = Promise.resolve()
      .then(loader)
      .then((value) => {
        const effectiveTtlMs = Math.max(0, Number(resolveTtlMs(value, requestedTtlMs)) || 0);
        const unchanged = globalEpoch === startGlobalEpoch && (keyEpochs.get(cacheKey) || 0) === startKeyEpoch;
        if (unchanged && effectiveTtlMs > 0 && shouldCache(value)) {
          values.delete(cacheKey);
          values.set(cacheKey, { value, expiresAt: Date.now() + effectiveTtlMs });
          prune();
        }
        return value;
      })
      .finally(() => {
        if (inflight.get(cacheKey) === request) {
          inflight.delete(cacheKey);
        }
      });
    inflight.set(cacheKey, request);
    return request;
  }

  return {
    get,
    set(key, value, requestedTtlMs = ttlMs) {
      const cacheKey = String(key);
      bumpKeyEpoch(cacheKey);
      inflight.delete(cacheKey);
      const effectiveTtlMs = Math.max(0, Number(resolveTtlMs(value, requestedTtlMs)) || 0);
      if (effectiveTtlMs <= 0 || !shouldCache(value)) {
        values.delete(cacheKey);
        return false;
      }
      values.delete(cacheKey);
      values.set(cacheKey, { value, expiresAt: Date.now() + effectiveTtlMs });
      prune();
      return true;
    },
    delete(key) {
      const cacheKey = String(key);
      bumpKeyEpoch(cacheKey);
      inflight.delete(cacheKey);
      return values.delete(cacheKey);
    },
    deleteWhere(predicate) {
      if (typeof predicate !== 'function') return 0;
      let removed = 0;
      for (const key of [...values.keys()]) {
        if (predicate(key)) {
          bumpKeyEpoch(key);
          values.delete(key);
          removed += 1;
        }
      }
      for (const key of [...inflight.keys()]) {
        if (predicate(key)) {
          bumpKeyEpoch(key);
          inflight.delete(key);
        }
      }
      return removed;
    },
    clear() {
      globalEpoch += 1;
      keyEpochs.clear();
      values.clear();
      inflight.clear();
      lastSweepAt = 0;
    },
    size() {
      prune(Date.now(), true);
      return values.size;
    },
  };
}
