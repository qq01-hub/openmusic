import type { RoomState } from '../types';
import {
  isRoomStateEquivalent,
  memberTiersEqual,
  queueItemEqual,
  roomUsersEqual,
  stringArraysEqual,
} from './roomStateEquality';

/** room_update 合并：等价快照保留引用，子结构未变时复用引用减轻 React 重渲染。 */
export function mergeRoomState(incoming: RoomState, current: RoomState | null): RoomState {
  if (!current || current.id !== incoming.id) {
    return incoming;
  }
  if (isRoomStateEquivalent(incoming, current)) {
    current.currentTime = incoming.currentTime;
    return current;
  }

  const merged: RoomState = { ...incoming, currentTime: incoming.currentTime };

  // 后续 room_update 可能省略 chatVisibleSince，保留进房时的值
  if (incoming.chatVisibleSince == null && current.chatVisibleSince != null) {
    merged.chatVisibleSince = current.chatVisibleSince;
  }

  if (roomUsersEqual(incoming.users, current.users)) {
    merged.users = current.users;
  } else {
    // 广播可能省略 location，合并时按 userId 保留已有定位
    const prevById = new Map(current.users.map((user) => [user.id, user]));
    merged.users = incoming.users.map((user) => {
      const prev = prevById.get(user.id);
      if (!prev) return user;
      if (user.location) return user;
      if (!prev.location) return user;
      return { ...user, location: prev.location };
    });
  }
  if (incoming.queue === current.queue) {
    merged.queue = current.queue;
  } else if (current.queue.length === 0 || incoming.queue.length === 0) {
    merged.queue = incoming.queue.length === 0 && current.queue.length === 0 ? current.queue : incoming.queue;
  } else {
    // 单次扫描兼顾等价判定与未变更项引用复用：绝大多数点赞/微调不改变队列顺序，零 Map 分配
    let sameOrder = incoming.queue.length === current.queue.length;
    if (sameOrder) {
      let allEqual = true;
      for (let i = 0; i < incoming.queue.length; i += 1) {
        if (incoming.queue[i].queueId !== current.queue[i].queueId) {
          sameOrder = false;
          allEqual = false;
          break;
        }
        if (allEqual && !queueItemEqual(current.queue[i], incoming.queue[i])) {
          allEqual = false;
        }
      }
      if (allEqual) {
        merged.queue = current.queue;
      } else if (sameOrder) {
        merged.queue = incoming.queue.map((item, i) => (
          queueItemEqual(current.queue[i], item) ? current.queue[i] : item
        ));
      }
    }
    if (!sameOrder) {
      const prevByQueueId = new Map<string, RoomState['queue'][number]>();
      for (let i = 0; i < current.queue.length; i += 1) {
        prevByQueueId.set(current.queue[i].queueId, current.queue[i]);
      }
      merged.queue = incoming.queue.map((item) => {
        const prev = prevByQueueId.get(item.queueId);
        return prev && queueItemEqual(prev, item) ? prev : item;
      });
    }
  }
  if (incoming.current === current.current
    || (incoming.current && current.current && incoming.current.queueId === current.current.queueId
      && incoming.current.id === current.current.id
      && incoming.current.requestedBy === current.current.requestedBy
      && stringArraysEqual(incoming.current.currentLikedByIds, current.current.currentLikedByIds))) {
    merged.current = current.current;
  }
  if (memberTiersEqual(incoming.memberTiers, current.memberTiers)) {
    merged.memberTiers = current.memberTiers;
  }
  if (stringArraysEqual(incoming.adminIds, current.adminIds)) {
    merged.adminIds = current.adminIds;
  }
  if (stringArraysEqual(incoming.autoPromotedAdminIds, current.autoPromotedAdminIds)) {
    merged.autoPromotedAdminIds = current.autoPromotedAdminIds;
  }
  if (stringArraysEqual(incoming.mutedUserIds, current.mutedUserIds)) {
    merged.mutedUserIds = current.mutedUserIds;
  }

  if (!incoming.roomAi && current.roomAi) {
    const nextRoomEnabled = incoming.roomAiEnabled !== false;
    const nextDeskPetEnabled = incoming.roomAiDeskPetEnabled === true;
    const nextBotName = incoming.roomAiBotName?.trim()
      || current.roomAi.defaultBotName
      || current.roomAi.botName;
    const nextGlobalEnabled = current.roomAi.globalEnabled !== false;
    const nextEnabled = Boolean(nextGlobalEnabled && nextRoomEnabled);
    merged.roomAi = {
      ...current.roomAi,
      enabled: nextEnabled,
      roomAiEnabled: nextRoomEnabled,
      deskPetEnabled: nextDeskPetEnabled,
      roomAiDeskPetEnabled: nextDeskPetEnabled,
      botName: nextBotName,
      roomAiBotName: incoming.roomAiBotName || undefined,
      roomAiPersona: incoming.roomAiPersona || undefined,
      wakePrefixes: nextEnabled ? [`/${nextBotName}`, `@${nextBotName}`, '/ai', '@ai'] : [],
      commands: nextEnabled ? current.roomAi.commands : [],
    };
  }

  // 广播只带当前相关昵称子集，与已有 Map 合并而非整包替换
  if (incoming.userNicknames && current.userNicknames) {
    merged.userNicknames = { ...current.userNicknames, ...incoming.userNicknames };
  } else if (!incoming.userNicknames && current.userNicknames) {
    merged.userNicknames = current.userNicknames;
  }

  if (incoming.userLastOnlineAt && current.userLastOnlineAt) {
    const nextMap: Record<string, number> = { ...current.userLastOnlineAt };
    let changed = false;
    for (const [uid, rawAt] of Object.entries(incoming.userLastOnlineAt)) {
      const at = Number(rawAt) || 0;
      if (at <= 0) continue;
      const prev = Number(nextMap[uid]) || 0;
      const best = Math.max(prev, at);
      if (best !== prev) {
        nextMap[uid] = best;
        changed = true;
      }
    }
    merged.userLastOnlineAt = changed ? nextMap : current.userLastOnlineAt;
  } else if (!incoming.userLastOnlineAt && current.userLastOnlineAt) {
    merged.userLastOnlineAt = current.userLastOnlineAt;
  }

  return merged;
}
