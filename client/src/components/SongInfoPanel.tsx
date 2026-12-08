import { memo } from 'react';
import { getSourceShortLabel } from '../lib/sourceLabels';
import type { MusicSource } from '../types';
import PlaybackQualityTag from './PlaybackQualityTag';

interface Props {
  name: string;
  artist: string;
  source?: MusicSource;
  requestedBy?: string;
  blendLabel?: string;
  qualityLabel?: string | null;
  size?: 'default' | 'large';
  mobileCentered?: boolean;
}

function SongInfoPanel({
  name,
  artist,
  source = 'netease',
  requestedBy,
  blendLabel,
  qualityLabel,
  size = 'default',
  mobileCentered = false,
}: Props) {
  const large = size === 'large';
  const secondaryParts = [
    getSourceShortLabel(source),
    blendLabel || (requestedBy ? `${requestedBy} 点的歌` : ''),
  ].filter(Boolean);

  return (
    <div className={`flex-shrink-0 px-3 ${large ? 'pt-2 sm:pt-4 lg:pt-8 2xl:pt-12' : 'pt-4 lg:pt-8'} pb-2 sm:pb-3.5`}>
      <div className={`flex min-w-0 items-center gap-2.5 2xl:gap-3 ${mobileCentered ? 'justify-center lg:justify-start' : ''}`}>
        <h2
          className={`min-w-0 truncate font-semibold tracking-tight text-white/[0.96] ${
            large ? 'text-xl sm:text-2xl lg:text-[28px] 2xl:text-4xl 3xl:text-5xl' : 'text-xl lg:text-2xl 2xl:text-3xl'
          }`}
        >
          {name}
        </h2>
        <PlaybackQualityTag
          label={qualityLabel}
          source={source}
          className={large ? 'flex-shrink-0 px-2 py-0.5 text-[11px] 2xl:text-sm' : 'flex-shrink-0'}
        />
      </div>
      <div
        className={`mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ${
          mobileCentered ? 'justify-center lg:justify-start' : ''
        } ${large ? 'text-sm 2xl:text-xl 3xl:text-2xl' : 'text-sm 2xl:text-base'}`}
      >
        <span className="max-w-full truncate font-medium text-white/78">{artist}</span>
        {secondaryParts.length > 0 && (
          <>
            <span className="text-white/25" aria-hidden="true">·</span>
            <span className="truncate text-white/48">{secondaryParts.join(' · ')}</span>
          </>
        )}
      </div>
    </div>
  );
}

export default memo(SongInfoPanel);
