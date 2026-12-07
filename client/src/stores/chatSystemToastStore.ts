import { create } from 'zustand';

export type SystemToastTone = 'default' | 'like' | 'favorite' | 'coincidence' | 'blend';

interface ChatSystemToastStore {
  text: string | null;
  tone: SystemToastTone;
  seq: number;
  lastUpdatedAt: number;
  show: (text: string, tone?: SystemToastTone) => void;
  clear: () => void;
}

function normalizeToastCompare(text: string): string {
  return text.replace(/[\s《》「」]/gu, '').toLowerCase();
}

export const useChatSystemToastStore = create<ChatSystemToastStore>((set, get) => ({
  text: null,
  tone: 'default',
  seq: 0,
  lastUpdatedAt: 0,

  show: (text, tone = 'default') => {
    const content = String(text || '').trim();
    if (!content) return;
    const state = get();
    const now = Date.now();
    const sameRecentToast = Boolean(
      state.text
      && now - state.lastUpdatedAt < 1500
      && normalizeToastCompare(state.text) === normalizeToastCompare(content),
    );
    // 兼容旧协议：toggle_queue_like 同时广播 system chat 和 room_song_pulse，避免同条点赞双闪
    if (sameRecentToast && tone === 'default' && state.tone !== 'default') {
      return;
    }
    if (sameRecentToast && tone !== 'default' && state.tone === 'default') {
      set({
        text: content,
        tone,
        lastUpdatedAt: now,
      });
      return;
    }
    set({
      text: content,
      tone,
      seq: state.seq + 1,
      lastUpdatedAt: now,
    });
  },

  clear: () => set({ text: null, tone: 'default', lastUpdatedAt: 0 }),
}));
