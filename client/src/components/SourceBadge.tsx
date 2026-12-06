import type { MusicSource } from '../types';
import { getSourceShortLabel } from '../lib/sourceLabels';

interface Props {
  source?: MusicSource;
  className?: string;
  /** colored / muted 统一使用与音质栏一致的平台色圆点与轻量胶囊 */
  variant?: 'colored' | 'muted';
}

const SOURCE_DOT_STYLES: Record<MusicSource, string> = {
  netease: 'bg-[#ff4d55]',
  tencent: 'bg-[#31c27c]',
  kugou: 'bg-[#3b96f5]',
  qishui: 'bg-[#f5c542]',
};

const SOURCE_TEXT_STYLES: Record<MusicSource, string> = {
  netease: 'text-white/70',
  tencent: 'text-white/70',
  kugou: 'text-white/70',
  qishui: 'text-white/70',
};

export default function SourceBadge({ source = 'netease', className = '' }: Props) {
  const dotStyle = SOURCE_DOT_STYLES[source] || SOURCE_DOT_STYLES.netease;
  const textStyle = SOURCE_TEXT_STYLES[source] || SOURCE_TEXT_STYLES.netease;

  return (
    <span
      className={`inline-flex h-[18px] flex-shrink-0 select-none items-center gap-1 whitespace-nowrap rounded-full bg-white/[0.05] px-2 text-[10px] font-medium leading-none tracking-tight ${textStyle} ${className}`}
    >
      <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${dotStyle}`} aria-hidden="true" />
      <span>{getSourceShortLabel(source)}</span>
    </span>
  );
}
