import { memo, useEffect, useRef } from 'react';
import type { QueueItem, Song } from '../../types';
import { readLocalPlaybackTime, useSmoothPlaybackTimeEffect } from '../../hooks/useSmoothPlaybackTime';
import { useTrackDuration, clampPlaybackTime } from '../../hooks/useTrackDuration';
import ProgressBar, { type ProgressBarHandle } from '../ProgressBar';

type TrackLike = Pick<QueueItem, 'duration' | 'id' | 'source' | 'queueId'> | Pick<Song, 'duration' | 'id' | 'source'> | null;

interface Props {
  song: TrackLike;
  onSeek: (time: number) => void;
  disabled?: boolean;
  className?: string;
  trackClassName?: string;
  fillClassName?: string;
  thumbClassName?: string;
  showThumb?: boolean;
  variant?: 'default' | 'mineradio';
}

function PlaybackProgressBar({
  song,
  onSeek,
  disabled = false,
  className,
  trackClassName,
  fillClassName,
  thumbClassName,
  showThumb,
  variant = 'default',
}: Props) {
  const duration = useTrackDuration(song);
  const barHandleRef = useRef<ProgressBarHandle>(null);

  const syncProgress = (currentTime: number) => {
    const displayTime = clampPlaybackTime(currentTime, duration);
    const progress = duration > 0 ? Math.min(100, (displayTime / duration) * 100) : 0;
    barHandleRef.current?.setLiveProgress(progress);
  };

  useSmoothPlaybackTimeEffect(syncProgress);

  // 暂停状态下时长若后补到位（歌词/媒体元数据），立即以当前播放位置重算进度
  useEffect(() => {
    syncProgress(readLocalPlaybackTime(song));
  }, [duration, song?.id, song?.source]);

  return (
    <ProgressBar
      ref={barHandleRef}
      progress={0}
      duration={duration}
      onSeek={onSeek}
      disabled={disabled}
      className={className}
      trackClassName={trackClassName}
      fillClassName={fillClassName}
      thumbClassName={thumbClassName}
      showThumb={showThumb}
      variant={variant}
    />
  );
}

export default memo(PlaybackProgressBar);
