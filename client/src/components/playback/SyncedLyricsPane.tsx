import { memo, useMemo } from 'react';
import type { LyricLine } from '../../types';
import { filterDisplayLyrics } from '../../api/music';
import { useActiveLyricPosition } from '../../hooks/useSmoothPlaybackTime';
import { useTrackDuration } from '../../hooks/useTrackDuration';
import { useRoomStore } from '../../stores/roomStore';
import Lyrics from '../Lyrics';

interface Props {
  lines: LyricLine[];
  onSeek?: (time: number) => void;
  variant?: 'center' | 'side';
  size?: 'default' | 'large';
  scrollable?: boolean;
  /** TV 大屏降低滚动动画成本 */
  instantScroll?: boolean;
  mobileCentered?: boolean;
}

function SyncedLyricsPane({
  lines,
  onSeek,
  variant = 'center',
  size = 'default',
  scrollable = false,
  instantScroll = false,
  mobileCentered = false,
}: Props) {
  const current = useRoomStore((s) => s.room?.current);
  const isPlaying = useRoomStore((s) => s.room?.isPlaying ?? false);
  const duration = useTrackDuration(current);
  const displayLines = useMemo(() => filterDisplayLyrics(lines), [lines]);
  const { activeIndex } = useActiveLyricPosition(displayLines, duration);

  return (
    <Lyrics
      lines={displayLines}
      activeIndexOverride={activeIndex}
      trackDuration={duration}
      isPlaying={isPlaying}
      onSeek={onSeek}
      variant={variant}
      size={size}
      scrollable={scrollable}
      instantScroll={instantScroll}
      mobileCentered={mobileCentered}
    />
  );
}

export default memo(SyncedLyricsPane);
