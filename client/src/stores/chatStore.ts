import { create } from 'zustand';
import type { ChatMessage } from '../types';
import { sanitizeIncomingChatMessage } from '../lib/chatAi';
import { useRoomStore } from './roomStore';
import { useChatNotificationStore } from './chatNotificationStore';
import { notifyChatMessage } from '../lib/chatNotifications';
import { getClientId } from '../lib/clientId';
import {
  DEFAULT_MEMBER_SETTINGS,
  normalizeWelcomeCooldownSec,
  resolveMemberWelcomeSettings,
} from '../lib/memberTierPresets';

function getWelcomeCooldownMs(targetUserId: string): number {
  const room = useRoomStore.getState().room;
  const tier = room?.memberTiers?.[targetUserId];
  const sec = normalizeWelcomeCooldownSec(
    resolveMemberWelcomeSettings(tier, room?.memberSettings).welcomeCooldownSec
      ?? DEFAULT_MEMBER_SETTINGS.welcomeCooldownSec,
  );
  return sec * 1000;
}

function hasRecentWelcomeForUser(messages: ChatMessage[], targetUserId: string) {
  const cooldownMs = getWelcomeCooldownMs(targetUserId);
  if (!(cooldownMs > 0)) return false;
  const now = Date.now();
  return messages.some(
    (message) => message.kind === 'welcome'
      && message.targetUserId === targetUserId
      && now - message.timestamp < cooldownMs,
  );
}

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return existing;
  const ids = new Set(existing.map((m) => m.id));
  const merged = [...existing];
  for (const message of incoming) {
    if (message.kind === 'system') continue;
    if (!ids.has(message.id)) {
      merged.push(message);
      ids.add(message.id);
    }
  }
  merged.sort((a, b) => a.timestamp - b.timestamp);
  return merged;
}

function prependMessages(existing: ChatMessage[], older: ChatMessage[]): ChatMessage[] {
  if (older.length === 0) return existing;
  const ids = new Set(existing.map((m) => m.id));
  const merged: ChatMessage[] = [];
  for (const message of older) {
    if (message.kind === 'system') continue;
    const safe = sanitizeIncomingChatMessage(message);
    if (!ids.has(safe.id)) {
      merged.push(safe);
      ids.add(safe.id);
    }
  }
  merged.push(...existing);
  merged.sort((a, b) => a.timestamp - b.timestamp);
  return merged;
}

export interface AiProcessingTask {
  requestId: string;
  sourceMessageId: string;
  userId: string;
  nickname: string;
  startedAt: number;
  status: 'queued' | 'processing' | 'error';
  queuePosition: number;
  pendingCount: number;
  attempt: number;
  maxAttempts: number;
  error?: string;
  stepText?: string;
  thoughtSteps?: string[];
}

interface ChatStore {
  roomId: string | null;
  messages: ChatMessage[];
  aiProcessing: AiProcessingTask[];
  startAiProcessing: (task: AiProcessingTask) => void;
  endAiProcessing: (requestId: string) => void;
  chatVisibleSince: number | null;
  chatClearedAt: number;
  clearHistory: (roomId: string, clearedAt: number) => void;
  hasMoreOlder: boolean;
  loadingOlder: boolean;
  reset: (
    roomId: string,
    messages: ChatMessage[],
    hasMoreOlder: boolean,
    chatVisibleSince?: number | null,
    chatClearedAt?: number,
  ) => void;
  append: (message: ChatMessage) => void;
  prependOlder: (messages: ChatMessage[], hasMoreOlder: boolean) => void;
  setLoadingOlder: (loading: boolean) => void;
  /** 房间开启历史可见后，放开本地截断并允许上滑加载 */
  unlockChatHistory: () => void;
  updateReactions: (messageId: string, reactions: ChatMessage['reactions']) => void;
  remove: (messageId: string) => void;
  clear: () => void;
}

export const useChatStore = create<ChatStore>((set, get) => ({
  roomId: null,
  messages: [],
  aiProcessing: [],
  chatVisibleSince: null,
  chatClearedAt: 0,
  hasMoreOlder: false,
  loadingOlder: false,

  startAiProcessing: (task) => {
    set((state) => {
      const index = state.aiProcessing.findIndex((item) => item.requestId === task.requestId);
      if (index < 0) return { aiProcessing: [...state.aiProcessing, task] };
      const aiProcessing = state.aiProcessing.slice();
      aiProcessing[index] = { ...aiProcessing[index], ...task };
      return { aiProcessing };
    });
  },

  endAiProcessing: (requestId) => {
    if (!requestId) return;
    set((state) => ({
      aiProcessing: state.aiProcessing.filter((task) => task.requestId !== requestId),
    }));
  },

  reset: (roomId, messages, hasMoreOlder, chatVisibleSince = null, chatClearedAt = 0) => {
    const sorted = [...messages].sort((a, b) => a.timestamp - b.timestamp);
    const deduped: ChatMessage[] = [];
    for (const message of sorted) {
      if (message.kind === 'system') continue;
      if (
        message.kind === 'welcome'
        && message.targetUserId
        && hasRecentWelcomeForUser(deduped, message.targetUserId)
      ) {
        continue;
      }
      deduped.push(sanitizeIncomingChatMessage(message));
    }
    set({
      roomId,
      messages: deduped,
      aiProcessing: [],
      hasMoreOlder,
      chatVisibleSince,
      chatClearedAt,
      loadingOlder: false,
    });
  },

  clearHistory: (roomId, clearedAt) => set((state) => {
    if (state.roomId !== roomId || clearedAt <= state.chatClearedAt) return state;
    return {
      messages: state.messages.filter((message) => message.timestamp >= clearedAt),
      aiProcessing: [],
      chatClearedAt: clearedAt,
      hasMoreOlder: false,
      loadingOlder: false,
    };
  }),

  append: (message) => {
    const safe = sanitizeIncomingChatMessage(message);
    if (safe.kind === 'system') return;
    const state = get();
    if (safe.timestamp < Math.max(state.chatVisibleSince ?? 0, state.chatClearedAt)) return;
    const existingIndex = state.messages.findIndex((m) => m.id === safe.id);
    if (existingIndex >= 0) {
      const existing = state.messages[existingIndex];
      // 允许后到的完整图片补全此前占位消息
      if (!existing.imageUrl && safe.imageUrl) {
        const next = state.messages.slice();
        next[existingIndex] = { ...existing, ...safe };
        set({ messages: next });
      }
      return;
    }
    if (
      safe.kind === 'welcome'
      && safe.targetUserId
      && hasRecentWelcomeForUser(state.messages, safe.targetUserId)
    ) {
      return;
    }
    const nextMessages = [...state.messages, safe];
    // 人多刷屏时限制内存与虚拟列表高度计算压力
    const trimmed = nextMessages.length > 400
      ? nextMessages.slice(nextMessages.length - 400)
      : nextMessages;
    set({ messages: trimmed });
    const live = useRoomStore.getState();
    if (live.room && live.room.id === state.roomId) {
      const roomId = live.room.id;
      void notifyChatMessage(safe, {
        roomId,
        roomName: live.room.name,
        userIds: [getClientId(), ...(live.mySocketId ? [live.mySocketId] : [])],
        nickname: live.nickname,
        allMessages: useChatNotificationStore.getState().allMessages,
        isCurrent: () => useRoomStore.getState().room?.id === roomId && get().roomId === roomId,
      });
    }
  },

  prependOlder: (messages, hasMoreOlder) => {
    set((state) => {
      const merged = prependMessages(state.messages, messages.filter((message) => message.timestamp >= state.chatClearedAt));
      const capped = merged.length > 800 ? merged.slice(merged.length - 800) : merged;
      return {
        messages: capped,
        hasMoreOlder: merged.length > 800 ? false : hasMoreOlder,
        loadingOlder: false,
      };
    });
  },

  setLoadingOlder: (loadingOlder) => set({ loadingOlder }),

  unlockChatHistory: () => {
    set((state) => {
      if (state.chatVisibleSince == null || state.chatVisibleSince <= 0) {
        return state.hasMoreOlder ? {} : { hasMoreOlder: true };
      }
      return {
        chatVisibleSince: null,
        hasMoreOlder: true,
      };
    });
  },

  updateReactions: (messageId, reactions) => {
    set((state) => ({
      messages: state.messages.map((message) => (
        message.id === messageId ? { ...message, reactions } : message
      )),
    }));
  },

  remove: (messageId) => {
    set((state) => ({
      messages: state.messages.filter((message) => message.id !== messageId),
    }));
  },

  clear: () => set({
    roomId: null,
    messages: [],
    aiProcessing: [],
    chatVisibleSince: null,
    chatClearedAt: 0,
    hasMoreOlder: false,
    loadingOlder: false,
  }),
}));

export { mergeMessages };
