import { useEffect, useRef } from 'react';
import type { QueueItem } from '../../types';
import { getSharedAudio, subscribeSharedAudioChange } from '../../lib/audioElement';
import { isAudioBoundToQueue } from '../../lib/audioTrackBinding';
import { isProxiedMediaUrl, isSameOriginMediaUrl, toProxiedMediaUrl } from '../../lib/mediaProxyUrl';
import {
  bindBeatMapToSong,
  cancelBeatMapAnalysis,
  resetGalaxyBeatMapState,
} from './lib/galaxyBeatMap';
import { resetGalaxyAudioVisualStateForSongChange } from './lib/galaxyAudio';

interface Props {
  song: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'> | null | undefined;
  isPlaying: boolean;
}

function resolveAnalyzableAudioUrl(queueId: string, source: string | undefined): string | null {
  const audio = getSharedAudio();
  if (!isAudioBoundToQueue(audio, queueId)) return null;
  const src = audio.currentSrc || audio.src || '';
  if (!src) return null;
  if (src.startsWith('blob:') || isProxiedMediaUrl(src) || isSameOriginMediaUrl(src)) return src;
  if ((source || 'netease') === 'qishui') return null;
  if (/^https?:\/\//i.test(src)) {
    return toProxiedMediaUrl(src) || null;
  }
  return null;
}

/** 绑定当前曲目并后台分析离线 BeatMap */
export default function GalaxyBeatMapDriver({ song, isPlaying }: Props) {
  const lastQueueIdRef = useRef<string | null>(null);
  const attachedQueueIdRef = useRef<string | null>(null);
  const queueId = song?.queueId ?? null;
  const songId = song?.id ?? null;
  const songSource = song?.source ?? 'netease';

  useEffect(() => {
    if (!queueId || !songId) {
      lastQueueIdRef.current = null;
      attachedQueueIdRef.current = null;
      cancelBeatMapAnalysis();
      resetGalaxyBeatMapState();
      return;
    }

    if (lastQueueIdRef.current !== queueId) {
      lastQueueIdRef.current = queueId;
      attachedQueueIdRef.current = null;
      resetGalaxyAudioVisualStateForSongChange();
      resetGalaxyBeatMapState(true);
    }

    const songRef = { queueId, id: songId, source: songSource };

    const attach = () => {
      if (attachedQueueIdRef.current === queueId && isPlaying) return;
      const audioUrl = resolveAnalyzableAudioUrl(queueId, songSource);
      if (audioUrl && isPlaying) {
        attachedQueueIdRef.current = queueId;
      }
      bindBeatMapToSong(songRef, audioUrl, isPlaying);
    };

    attach();

    let currentAudio = getSharedAudio();
    const onAudioReady = () => {
      if (!isPlaying) return;
      attach();
    };
    const bindAudio = (audio: HTMLAudioElement) => {
      audio.addEventListener('loadeddata', onAudioReady);
      audio.addEventListener('canplay', onAudioReady);
      audio.addEventListener('playing', onAudioReady);
    };
    const unbindAudio = (audio: HTMLAudioElement) => {
      audio.removeEventListener('loadeddata', onAudioReady);
      audio.removeEventListener('canplay', onAudioReady);
      audio.removeEventListener('playing', onAudioReady);
    };
    bindAudio(currentAudio);
    const unsubscribeAudioSwap = subscribeSharedAudioChange(() => {
      const nextAudio = getSharedAudio();
      if (nextAudio === currentAudio) return;
      unbindAudio(currentAudio);
      currentAudio = nextAudio;
      bindAudio(currentAudio);
      if (isPlaying) attach();
    });

    return () => {
      unsubscribeAudioSwap();
      unbindAudio(currentAudio);
    };
  }, [queueId, songId, songSource, isPlaying]);

  useEffect(() => () => cancelBeatMapAnalysis(), []);

  return null;
}
