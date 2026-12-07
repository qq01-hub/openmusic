import { create } from 'zustand';
import type { RoomSongPulse } from '../types';

export interface ActiveQueuePulse {
  id: string;
  seq: number;
  kind: RoomSongPulse['kind'];
  isCurrent: boolean;
  queueId?: string;
  songKey: string;
  songName: string;
  actorNickname: string;
  bubbleText: string;
  toastText: string;
  expiresAt: number;
}

const PULSE_DURATION_MS = 1420;
const timers = new Set<number>();

interface QueuePulseStore {
  seq: number;
  byQueueId: Record<string, ActiveQueuePulse>;
  bySongKey: Record<string, ActiveQueuePulse>;
  latestCurrentPulse: ActiveQueuePulse | null;
  trigger: (pulse: RoomSongPulse) => ActiveQueuePulse;
  clear: () => void;
}

function clearAllTimers() {
  for (const timer of timers) {
    window.clearTimeout(timer);
  }
  timers.clear();
}

export const useQueuePulseStore = create<QueuePulseStore>((set, get) => ({
  seq: 0,
  byQueueId: {},
  bySongKey: {},
  latestCurrentPulse: null,

  trigger: (pulse) => {
    const nextSeq = get().seq + 1;
    const active: ActiveQueuePulse = {
      id: pulse.id || `pulse-${nextSeq}`,
      seq: nextSeq,
      kind: pulse.kind,
      isCurrent: Boolean(pulse.isCurrent),
      queueId: pulse.queueId || undefined,
      songKey: String(pulse.songKey || '').trim(),
      songName: String(pulse.songName || '').trim(),
      actorNickname: String(pulse.actorNickname || '').trim(),
      bubbleText: String(pulse.bubbleText || '').trim(),
      toastText: String(pulse.toastText || '').trim(),
      expiresAt: Date.now() + PULSE_DURATION_MS,
    };
    const queueId = active.queueId;
    const indexedSongKey = queueId ? '' : active.songKey;

    // 每个脉冲独立到期，避免覆盖某个索引时取消另一个索引的清理
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      set((state) => {
        const clearQueueId = queueId && state.byQueueId[queueId]?.seq === nextSeq;
        const clearSongKey = indexedSongKey && state.bySongKey[indexedSongKey]?.seq === nextSeq;
        const clearCurrent = state.latestCurrentPulse?.seq === nextSeq;
        if (!clearQueueId && !clearSongKey && !clearCurrent) return state;

        const byQueueId = clearQueueId ? { ...state.byQueueId } : state.byQueueId;
        const bySongKey = clearSongKey ? { ...state.bySongKey } : state.bySongKey;
        if (clearQueueId) delete byQueueId[queueId];
        if (clearSongKey) delete bySongKey[indexedSongKey];
        return { byQueueId, bySongKey, latestCurrentPulse: clearCurrent ? null : state.latestCurrentPulse };
      });
    }, PULSE_DURATION_MS);
    timers.add(timer);

    set((state) => ({
      seq: nextSeq,
      byQueueId: queueId ? { ...state.byQueueId, [queueId]: active } : state.byQueueId,
      bySongKey: indexedSongKey ? { ...state.bySongKey, [indexedSongKey]: active } : state.bySongKey,
      latestCurrentPulse: active.isCurrent && active.kind !== 'like' ? active : state.latestCurrentPulse,
    }));
    return active;
  },

  clear: () => {
    clearAllTimers();
    set({ byQueueId: {}, bySongKey: {}, latestCurrentPulse: null });
  },
}));
