import { create } from 'zustand';
import { readRoomPureMode, writeRoomPureMode } from '../lib/roomPureMode';
import { useQueuePulseStore } from './queuePulseStore';

interface PureModeStore {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export const usePureModeStore = create<PureModeStore>((set) => ({
  enabled: readRoomPureMode(),
  setEnabled: (enabled) => {
    writeRoomPureMode(enabled);
    set({ enabled });
    if (enabled) useQueuePulseStore.getState().clear();
  },
}));
