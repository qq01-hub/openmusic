import type { MusicSource } from '../types';

const EXCLUSIVE_LABELS_BY_SOURCE: Record<MusicSource, ReadonlySet<string>> = {
  netease: new Set([
    '高清臻音',
    '臻音',
    '沉浸环绕声',
    '环绕声',
    '超清母带',
    '杜比全景声',
    '高解析度无损',
    '较高',
    'jyeffect',
    'jymaster',
    'sky',
    'dolby',
    'higher',
  ]),
  tencent: new Set([
    '标准品质',
    'hq高品质',
    'sq无损品质',
    'sq',
    '臻品全景声',
    '臻品母带',
  ]),
  kugou: new Set([
    '蝰蛇全景声 2.0',
    '蝰蛇母带音质',
    '蝰蛇超清音质',
    '蝰蛇 hifi 音质',
    '人声伴奏',
    '多轨音质',
    'viper_atmos',
    'viper_tape',
    'viper_clear',
    'viper_hifi',
    'acappella',
    'multitrack',
  ]),
  qishui: new Set([
    '录音室',
    '录音室音质',
    'studio',
  ]),
};

/**
 * 过滤掉明显属于其他平台专属的音质名称，避免跨源切到 QQ/酷狗/汽水时错误沿用网易「高清臻音」等文案。
 */
export function sanitizeQualityLabelForSource(
  label: string | null | undefined,
  source: MusicSource | null | undefined,
): string {
  const trimmed = String(label || '').trim();
  if (!trimmed) return '';
  if (!source) return trimmed;
  const normalized = trimmed.toLowerCase();
  for (const [owner, exclusives] of Object.entries(EXCLUSIVE_LABELS_BY_SOURCE) as Array<[MusicSource, ReadonlySet<string>]>) {
    if (owner === source) continue;
    if (exclusives.has(normalized)) return '';
  }
  return trimmed;
}
