export interface TrackLoudnessInput {
  gain?: number | null;
  peak?: number | null;
  lra?: number | null;
}

/** 统一相对 -18 LUFS 基准的默认前级增益（0 dB = -18 LUFS，对齐 Meting 四平台统一标准） */
export const DEFAULT_LOUDNESS_PREAMP_DB = 0;

const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 12;
const MIN_MULTIPLIER = 0.05;
export const MAX_LOUDNESS_MULTIPLIER = 4;

export function parseFiniteLoudnessNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || typeof value === 'boolean' || Array.isArray(value)) {
    return undefined;
  }
  if (typeof value === 'string' && !value.trim()) {
    return undefined;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * 统一四平台响度换算（Meting-API 已将网易云 / QQ / 酷狗 / 汽水统一对齐至 -18 LUFS）：
 *   targetDb = loudness.gain + preampDb
 *   linear   = 10^(targetDb / 20)
 *   applied  = peak > 0 ? min(linear, 1 / peak) : min(linear, 1)
 */
export function computeTrackLoudnessMultiplier(
  loudness?: TrackLoudnessInput | null,
  preampDb = DEFAULT_LOUDNESS_PREAMP_DB,
): number {
  const rawGain = parseFiniteLoudnessNumber(loudness?.gain);
  const rawPeak = parseFiniteLoudnessNumber(loudness?.peak);
  const safePreampDb = parseFiniteLoudnessNumber(preampDb) ?? DEFAULT_LOUDNESS_PREAMP_DB;

  if (rawGain === undefined) {
    if (rawPeak !== undefined && rawPeak > 1) {
      return Math.min(MAX_LOUDNESS_MULTIPLIER, Math.max(MIN_MULTIPLIER, 1 / rawPeak));
    }
    return 1;
  }

  const clampedGainDb = Math.min(MAX_GAIN_DB, Math.max(MIN_GAIN_DB, rawGain));
  const targetDb = clampedGainDb + safePreampDb;
  const linear = 10 ** (targetDb / 20);
  // peak > 0 时按 1 / peak 防削波；peak 缺失或为 0（如网易云非 VIP 试听占位 { gain: 2, peak: 0 }）时不向上放大以防削波
  const applied = rawPeak !== undefined && rawPeak > 0
    ? Math.min(linear, 1 / rawPeak)
    : Math.min(linear, 1);

  return Math.min(MAX_LOUDNESS_MULTIPLIER, Math.max(MIN_MULTIPLIER, applied));
}
