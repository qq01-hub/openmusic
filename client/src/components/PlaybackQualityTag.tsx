/** 歌名旁实际音质标：网易红 / QQ 绿 / 汽水黄 / 酷狗蓝，简洁短标 */

import type { MusicSource } from '../types';
import { sanitizeQualityLabelForSource } from '../lib/playbackQualityLabel';
import Tooltip from './Tooltip';

interface Props {
  label?: string | null;
  source?: MusicSource | null;
  className?: string;
}

type QualityTier = 'standard' | 'high' | 'lossless' | 'hires' | 'vip';

function resolveTier(label: string): QualityTier {
  const t = label.toLowerCase();
  if (/母带|master|jymaster|杜比|dolby|全景|环绕|atmos|sky|空间|臻音|jyeffect/.test(t)) {
    return 'vip';
  }
  if (/高解析|hi-?res|hires/.test(t)) return 'hires';
  if (/无损|lossless|flac|sq/.test(t)) return 'lossless';
  if (/极高|较高|高品|hq|exhigh|higher|320/.test(t)) return 'high';
  return 'standard';
}

/** 按平台短标：SQ 是QQ术语，网易用「无损」 */
function shortenLabel(label: string, source?: MusicSource | null): string {
  if (source === 'tencent') {
    const tencentMap: Record<string, string> = {
      标准品质: '标准',
      HQ高品质: 'HQ',
      SQ无损品质: 'SQ',
      臻品全景声: '全景声',
      臻品母带: '母带',
    };
    return tencentMap[label] || label;
  }

  if (source === 'kugou') {
    return label;
  }

  if (source === 'qishui') {
    const qishuiMap: Record<string, string> = {
      standard: '标准',
      exhigh: '极高',
      studio: '录音室',
      atmos: '全景声',
      lossless: '无损',
      标准: '标准',
      高品: '极高',
      高品质: '极高',
      录音室音质: '录音室',
      全景声: '全景声',
      无损: '无损',
    };
    return qishuiMap[label.toLowerCase()] || qishuiMap[label] || label;
  }

  const neteaseMap: Record<string, string> = {
    标准: '标准',
    较高: '较高',
    极高: '极高',
    无损: '无损',
    高解析度无损: 'Hi-Res',
    高清臻音: '臻音',
    沉浸环绕声: '环绕声',
    超清母带: '母带',
    杜比全景声: '杜比全景声',
  };
  return neteaseMap[label] || label;
}

const NETEASE_TIER_CLASS: Record<QualityTier, string> = {
  standard: 'border-[#ec4141]/30 bg-[#ec4141]/[0.08] text-[#ff7a7a]/85',
  high: 'border-[#ec4141]/40 bg-[#ec4141]/[0.11] text-[#ff6b6b]/95',
  lossless: 'border-[#ec4141]/55 bg-[#ec4141]/[0.14] text-[#ff626a]',
  hires: 'border-[#ec4141]/65 bg-[#ec4141]/[0.16] text-[#ff5860]',
  vip: 'border-[#ec4141]/75 bg-[#ec4141]/[0.18] text-[#ff5860]',
};

const TENCENT_TIER_CLASS: Record<QualityTier, string> = {
  standard: 'border-[#31c27c]/30 bg-[#31c27c]/[0.08] text-[#4ad391]/85',
  high: 'border-[#31c27c]/40 bg-[#31c27c]/[0.11] text-[#3fd08a]/95',
  lossless: 'border-[#31c27c]/55 bg-[#31c27c]/[0.14] text-[#36cf85]',
  hires: 'border-[#31c27c]/65 bg-[#31c27c]/[0.16] text-[#36cf85]',
  vip: 'border-[#31c27c]/75 bg-[#31c27c]/[0.18] text-[#36cf85]',
};

/** 酷狗：统一蓝边；无音质返回时按标准档展示 */
const KUGOU_TIER_CLASS: Record<QualityTier, string> = {
  standard: 'border-[#2688ee]/35 bg-[#2688ee]/[0.09] text-[#66b0ff]/90',
  high: 'border-[#2688ee]/48 bg-[#2688ee]/[0.12] text-[#55a7ff]',
  lossless: 'border-[#2688ee]/60 bg-[#2688ee]/[0.15] text-[#4fa3ff]',
  hires: 'border-[#2688ee]/70 bg-[#2688ee]/[0.17] text-[#4fa3ff]',
  vip: 'border-[#2688ee]/80 bg-[#2688ee]/[0.2] text-[#4fa3ff]',
};

const QISHUI_TIER_CLASS: Record<QualityTier, string> = {
  standard: 'border-[#f5c542]/30 bg-[#f5c542]/[0.08] text-[#f7cf63]/85',
  high: 'border-[#f5c542]/42 bg-[#f5c542]/[0.11] text-[#f7cd59]/95',
  lossless: 'border-[#f5c542]/55 bg-[#f5c542]/[0.14] text-[#f5c542]',
  hires: 'border-[#f5c542]/68 bg-[#f5c542]/[0.16] text-[#f5c542]',
  vip: 'border-[#f5c542]/78 bg-[#f5c542]/[0.18] text-[#f5c542]',
};

function tierClassForSource(source: MusicSource | null | undefined, tier: QualityTier): string {
  if (source === 'tencent') return TENCENT_TIER_CLASS[tier];
  if (source === 'qishui') return QISHUI_TIER_CLASS[tier];
  if (source === 'kugou') return KUGOU_TIER_CLASS[tier];
  return NETEASE_TIER_CLASS[tier];
}

export default function PlaybackQualityTag({ label, source, className = '' }: Props) {
  // 酷狗上游不回传音质，默认按「标准」展示；过滤明显属于其他平台专属的音质名称
  const sanitized = sanitizeQualityLabelForSource(label, source);
  const raw = sanitized || (source === 'kugou' ? '标准' : '');
  if (!raw) return null;

  const short = shortenLabel(raw, source);
  const tier = source === 'kugou' && !sanitized ? 'standard' : resolveTier(raw);
  const tierClass = tierClassForSource(source, tier);

  return (
    <Tooltip content={`实际音质：${raw}`}>
      <span
        className={
          `inline-flex flex-shrink-0 items-center whitespace-nowrap rounded-full border px-1.5 py-[1px] ` +
          `text-[9px] font-medium leading-[1.25] tracking-wide ` +
          `${tierClass} ${className}`
        }
      >
        {short}
      </span>
    </Tooltip>
  );
}
