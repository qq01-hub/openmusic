/**
 * 统一歌曲时长单位为毫秒。
 * 兼容部分接口/历史数据以秒返回（< 1000 视为秒），同时保留 1s–9.99s 短曲的准确毫秒值。
 */
export function normalizeDurationMs(value: unknown): number | undefined {
  const duration = Number(value);
  if (!Number.isFinite(duration) || duration <= 0) return undefined;
  return Math.round(duration < 1_000 ? duration * 1000 : duration);
}
