import { useShallow } from 'zustand/react/shallow';
import type { SearchResult } from '../types';
import { songKey } from '../api/music';
import { getSongKeyIndex } from '../lib/songKeyIndex';
import { useRoomStore } from '../stores/roomStore';
import { useSongHistoryStore } from '../stores/songHistoryStore';
import SourceBadge from './SourceBadge';

const BADGE_CLASS =
  'inline-flex h-[18px] flex-shrink-0 items-center justify-center rounded-full px-2 text-[10px] font-medium leading-none tracking-tight whitespace-nowrap select-none';

interface Props {
  song: Pick<SearchResult, 'source' | 'id'>;
  /** 列表场景由父级批量计算，避免每行订阅房间状态 */
  status?: { inQueue: boolean; played: boolean };
}

function SongRowBadgesContent({
  song,
  played,
}: {
  song: Pick<SearchResult, 'source' | 'id'>;
  played: boolean;
}) {
  return (
    <div className="flex flex-shrink-0 flex-row items-center gap-1.5">
      {played && (
        <span className={`${BADGE_CLASS} bg-white/[0.045] text-white/42`}>
          已播放
        </span>
      )}
      <SourceBadge
        source={song.source}
        variant="muted"
        className="hidden min-w-[3.125rem] justify-center sm:inline-flex"
      />
    </div>
  );
}

function SongRowBadgesConnected({ song }: Pick<Props, 'song'>) {
  const key = songKey(song);
  const { roomId, inQueue, inRoomHistory } = useRoomStore(useShallow((s) => {
    const currentRoom = s.room;
    if (!currentRoom) return { roomId: '', inQueue: false, inRoomHistory: false };
    const inQueueNow = Boolean(
      (currentRoom.current && songKey(currentRoom.current) === key)
      || getSongKeyIndex(currentRoom.queue).has(key),
    );
    return {
      roomId: currentRoom.id,
      inQueue: inQueueNow,
      inRoomHistory: !inQueueNow && Boolean(currentRoom.songHistory?.length && getSongKeyIndex(currentRoom.songHistory).has(key)),
    };
  }));
  const { hasClientHistory, inClientHistory } = useSongHistoryStore(useShallow((s) => {
    const matched = Boolean(roomId && s.roomId === roomId && s.songs.length > 0);
    return {
      hasClientHistory: matched,
      inClientHistory: matched && getSongKeyIndex(s.songs).has(key),
    };
  }));
  const played = !inQueue && (hasClientHistory ? inClientHistory : inRoomHistory);

  return <SongRowBadgesContent song={song} played={played} />;
}

/** 已播放 / 平台色点标签 — 同一行、同一高度 */
export default function SongRowBadges({ song, status }: Props) {
  if (status) {
    return <SongRowBadgesContent song={song} played={status.played} />;
  }
  return <SongRowBadgesConnected song={song} />;
}
