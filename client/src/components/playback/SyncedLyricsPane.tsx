import { memo, useMemo } from 'react';
import type { LyricLine } from '../../types';
import { filterDisplayLyrics } from '../../api/music';
import { useActiveLyricPosition } from '../../hooks/useSmoothPlaybackTime';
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
  const displayLines = useMemo(() => filterDisplayLyrics(lines), [lines]);
  const { activeIndex } = useActiveLyricPosition(displayLines);

  return (
    <Lyrics
      lines={displayLines}
      activeIndexOverride={activeIndex}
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
