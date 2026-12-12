import { useEffect, useMemo, useState } from 'react';
import { useRoomLyricOffset } from './useRoomLyricOffset';
import { filterDisplayLyrics, getTranslatedLyricLines, getLrcFallbackDurationMs, getTrackKey } from '../api/music';
import { fetchStructuredLyrics, parseStructuredLyrics } from '../lib/wordLyrics';
import { useAudioStore } from '../stores/audioStore';
import type { LyricLine, Song } from '../types';

const INSTRUMENTAL_ONLY_RE =
  /纯音乐|伴奏|instrumental|off\s*vocal|no\s*vocal|请欣赏|此歌曲为.*纯音乐/i;

function resolveStructuredFallbackDurationMs(rawLrc: string | undefined, lines: LyricLine[]): number | undefined {
  const fromLrc = getLrcFallbackDurationMs(rawLrc || '');
  if (fromLrc) return fromLrc;
  const visible = filterDisplayLyrics(lines);
  if (visible.length === 0 || visible.every((line) => INSTRUMENTAL_ONLY_RE.test(line.text.trim()))) {
    return undefined;
  }
  const last = visible[visible.length - 1];
  const tailSec = Math.max(last.time, last.endTime ?? last.time);
  return Math.round((tailSec + 20) * 1000);
}

export function useTrackLyrics(song: (Pick<Song, 'id' | 'source' | 'name' | 'lrc' | 'duration'> & Partial<Pick<Song, 'artist' | 'album'>> & { queueId?: string }) | null | undefined) {
  const setLrcDuration = useAudioStore((s) => s.setLrcDuration);
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const offset = useRoomLyricOffset(song);

  useEffect(() => {
    if (!song) {
      setLyrics([]);
      return;
    }

    const controller = new AbortController();
    const trackKey = getTrackKey(song);
    setLyrics([]);
    fetchStructuredLyrics(song, controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) return;
        const lines = parseStructuredLyrics(payload);
        setLyrics(lines);
        if (!song.duration) {
          const ms = resolveStructuredFallbackDurationMs(payload.lyric, lines);
          if (ms) setLrcDuration(trackKey, ms);
        }
        void getTranslatedLyricLines(song, lines)
          .then(translated => {
            if (!controller.signal.aborted) setLyrics(translated);
          })
          .catch(() => {});
      })
      .catch(() => {
        if (!controller.signal.aborted) setLyrics([]);
      });
    return () => {
      controller.abort();
    };
  }, [song?.id, song?.source, song?.queueId, song?.name, song?.artist, song?.lrc, song?.duration, setLrcDuration]);

  return useMemo(() => {
    if (!offset) return lyrics;
    const shift = (time: number) => Math.max(0, time + offset);
    return lyrics.map(line => ({
      ...line,
      time: shift(line.time),
      endTime: line.endTime === undefined ? undefined : shift(line.endTime),
      words: line.words?.map(word => ({ ...word, start: shift(word.start), end: shift(word.end) })),
    }));
  }, [lyrics, offset]);
}
