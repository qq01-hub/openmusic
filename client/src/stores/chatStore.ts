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

let optimisticSeq = 0;

export function createOptimisticChatId(): string {
  optimisticSeq += 1;
  return `opt:${Date.now()}:${optimisticSeq}`;
}

/** 稳定渲染键：发送态无缝衔接服务端确认消息，不触发虚拟列表重建与动画重启 */
export function getChatMessageRenderKey(msg: Pick<ChatMessage, 'id' | 'clientTempId'>): string {
  return msg.clientTempId || msg.id;
}

export function isOptimisticChatMessage(msg: Pick<ChatMessage, 'id' | 'clientTempId'>): boolean {
  return Boolean(msg.clientTempId && msg.id === msg.clientTempId);
}

function matchesPendingOptimistic(pending: ChatMessage, incoming: ChatMessage): boolean {
  if (!isOptimisticChatMessage(pending)) return false;
  if (pending.userId !== incoming.userId) return false;
  if (Math.abs(incoming.timestamp - pending.timestamp) > 15_000) return false;
  if ((pending.text || '').trim() !== (incoming.text || '').trim()) return false;
  if (Boolean(pending.asSticker) !== Boolean(incoming.asSticker)) return false;
  if ((pending.imageKey || '') !== (incoming.imageKey || '')) return false;
  if (!pending.imageKey && (pending.imageUrl || '') !== (incoming.imageUrl || '')) return false;
  return true;
}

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
  appendOptimistic: (roomId: string, message: ChatMessage) => void;
  reconcileOptimistic: (roomId: string, tempId: string, confirmed: ChatMessage) => void;
  removeOptimistic: (roomId: string, tempId: string) => void;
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
      // 允许后到的完整图片补全此前占位消息，同时保留既有 clientTempId 防止闪烁
      if (!existing.imageUrl && safe.imageUrl) {
        const next = state.messages.slice();
        next[existingIndex] = {
          ...existing,
          ...safe,
          ...(existing.clientTempId ? { clientTempId: existing.clientTempId } : {}),
        };
        set({ messages: next });
      }
      return;
    }
    // 广播早于 send_chat ACK 到达时，原地认领最早一条匹配的待确认乐观消息，保持同一渲染键与运行中弹簧
    const pendingIndex = state.messages.findIndex((m) => matchesPendingOptimistic(m, safe));
    if (pendingIndex >= 0) {
      const pending = state.messages[pendingIndex];
      const next = state.messages.slice();
      next[pendingIndex] = {
        ...safe,
        clientTempId: pending.clientTempId,
      };
      set({ messages: next });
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

  appendOptimistic: (roomId, message) => {
    const state = get();
    if (state.roomId !== roomId) return;
    const tempId = message.clientTempId || message.id;
    if (state.messages.some((m) => m.id === tempId || m.clientTempId === tempId)) return;
    const safe = sanitizeIncomingChatMessage({
      ...message,
      id: tempId,
      clientTempId: tempId,
    });
    const nextMessages = [...state.messages, safe];
    const trimmed = nextMessages.length > 400
      ? nextMessages.slice(nextMessages.length - 400)
      : nextMessages;
    set({ messages: trimmed });
  },

  reconcileOptimistic: (roomId, tempId, confirmed) => {
    const state = get();
    if (state.roomId !== roomId) return;
    const safe = sanitizeIncomingChatMessage(confirmed);
    const confirmedIndex = state.messages.findIndex((m) => m.id === safe.id);
    const tempIndex = state.messages.findIndex((m) => m.id === tempId || m.clientTempId === tempId);
    if (confirmedIndex >= 0) {
      const existing = state.messages[confirmedIndex];
      const next = state.messages.slice();
      next[confirmedIndex] = {
        ...existing,
        ...safe,
        clientTempId: existing.clientTempId || tempId,
      };
      if (tempIndex >= 0 && tempIndex !== confirmedIndex && isOptimisticChatMessage(next[tempIndex])) {
        next.splice(tempIndex, 1);
      }
      set({ messages: next });
      return;
    }
    if (tempIndex >= 0) {
      const next = state.messages.slice();
      next[tempIndex] = {
        ...safe,
        clientTempId: tempId,
      };
      set({ messages: next });
    }
  },

  removeOptimistic: (roomId, tempId) => {
    const state = get();
    if (state.roomId !== roomId) return;
    if (!state.messages.some((m) => m.id === tempId && isOptimisticChatMessage(m))) return;
    set({
      messages: state.messages.filter((m) => !(m.id === tempId && isOptimisticChatMessage(m))),
    });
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
