import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { songKey } from '../api/music';
import { useRoomStore } from '../stores/roomStore';
import { useSongHistoryStore } from '../stores/songHistoryStore';
import { getSongKeyIndex } from '../lib/songKeyIndex';
import type { QueueItem } from '../types';

const EMPTY_SET = new Set<string>();
const cancelableQueueKeyCache = new WeakMap<readonly QueueItem[], Map<string, Set<string>>>();

function getCancelableQueueKeyIndex(
  queue: readonly QueueItem[] | undefined,
  canControlPlayback: boolean,
  mySocketId: string | null,
  nickname: string,
): Set<string> {
  if (!queue?.length) return EMPTY_SET;
  if (canControlPlayback) return getSongKeyIndex(queue);
  const scopeKey = `${mySocketId || ''}\u0000${nickname || ''}`;
  let byScope = cancelableQueueKeyCache.get(queue);
  if (!byScope) {
    byScope = new Map();
    cancelableQueueKeyCache.set(queue, byScope);
  }
  let keys = byScope.get(scopeKey);
  if (!keys) {
    keys = new Set<string>();
    for (const song of queue) {
      if (song.requestedById === mySocketId || (!song.requestedById && song.requestedBy === nickname)) {
        keys.add(songKey(song));
      }
    }
    byScope.set(scopeKey, keys);
  }
  return keys;
}

/** 仅在可取消歌曲键集合真正变化时重渲染，避免队列点赞/重排导致整页 Room 重渲染 */
export function useCancelableQueueKeys(
  isReadOnly: boolean,
  canControlPlayback: boolean,
  mySocketId: string | null,
  nickname: string,
): Set<string> {
  return useRoomStore(useShallow((s) => (
    isReadOnly
      ? EMPTY_SET
      : getCancelableQueueKeyIndex(s.room?.queue, canControlPlayback, mySocketId, nickname)
  )));
}

/** 仅订阅当前播放与待播队列的键集合，避免历史记录变动触发热榜等面板重渲染 */
export function useRoomQueueKeys() {
  const queuedKeys = useRoomStore(useShallow((s) => getSongKeyIndex(s.room?.queue)));
  const currentKey = useRoomStore((s) => s.room?.current ? songKey(s.room.current) : '');
  return useMemo(() => {
    if (!currentKey || queuedKeys.has(currentKey)) return queuedKeys;
    return new Set([...queuedKeys, currentKey]);
  }, [queuedKeys, currentKey]);
}

/** 队列 / 已播放键集合；仅在队列或历史变化时更新，不受播放进度影响 */
export function useRoomSongKeySets() {
  const roomId = useRoomStore((s) => s.room?.id ?? '');
  const queueKeys = useRoomQueueKeys();
  const roomHistoryKeys = useRoomStore(useShallow((s) => getSongKeyIndex(s.room?.songHistory)));
  const clientHistoryKeys = useSongHistoryStore(useShallow((s) => getSongKeyIndex(
    s.loaded && s.roomId === roomId ? s.songs : undefined,
  )));
  const historyKeys = clientHistoryKeys.size ? clientHistoryKeys : roomHistoryKeys;

  return useMemo(() => {
    if (!historyKeys.size) return { queueKeys, playedKeys: EMPTY_SET };
    const playedKeys = new Set<string>();
    for (const key of historyKeys) {
      if (!queueKeys.has(key)) playedKeys.add(key);
    }

    return { queueKeys, playedKeys };
  }, [queueKeys, historyKeys]);
}
