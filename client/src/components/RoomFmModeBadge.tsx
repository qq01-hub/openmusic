import { getFmModeLabel, getFmSourceLabel, normalizeFmMode, type FmSource } from '../api/music/fmMode';
import Tooltip from './Tooltip';

interface Props {
  fmMode?: string | null;
  fmSource?: FmSource | null;
  playlistRoamingCount?: number;
  clickable?: boolean;
  borderless?: boolean;
  onClick?: () => void;
  className?: string;
}

export default function RoomFmModeBadge({
  fmMode,
  fmSource = 'netease',
  playlistRoamingCount = 0,
  clickable = false,
  borderless = false,
  onClick,
  className = '',
}: Props) {
  const mode = normalizeFmMode(fmMode);
  const label = getFmModeLabel(mode);
  const isPlaylistRoaming = playlistRoamingCount > 0;

  const surfaceClass = borderless
    ? `rounded-md px-1.5 py-0.5 ${clickable ? 'om-press-sm hover:bg-white/[0.08] hover:text-white' : 'cursor-default'}`
    : `h-5 rounded-full border border-white/[0.09] bg-white/[0.045] px-2.5 ${clickable ? 'om-press-sm hover:border-white/20 hover:bg-white/[0.09] hover:text-white' : 'cursor-default'}`;

  return (
    <Tooltip content={isPlaylistRoaming ? `指定歌单漫游：${playlistRoamingCount} 个歌单` : (clickable ? '点击切换漫游平台和模式' : `私人漫游：${label}`)}>
      <button
        type={clickable ? 'button' : undefined}
        onClick={clickable ? onClick : undefined}
        disabled={!clickable}
        className={`inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium leading-none text-white/60 disabled:opacity-100 ${surfaceClass} ${className}`}
      >
        <span className="shrink-0 font-medium text-netease-red/90">漫游</span>
        <span className="min-w-0 truncate text-white/75">{isPlaylistRoaming ? '指定歌单' : `${label} / ${getFmSourceLabel(fmSource)}`}</span>
      </button>
    </Tooltip>
  );
}
