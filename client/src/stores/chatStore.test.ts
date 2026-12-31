import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOptimisticChatId,
  getChatMessageRenderKey,
  isOptimisticChatMessage,
  useChatStore,
} from './chatStore';
import type { ChatMessage } from '../types';

function makeMsg(overrides: Partial<ChatMessage> & { id: string }): ChatMessage {
  return {
    userId: 'u-me',
    nickname: '我',
    text: '你好',
    timestamp: Date.now(),
    ...overrides,
  };
}

test('乐观发送先收 ACK 后收广播：原地切换服务端 ID、保持稳定渲染键且不重复', () => {
  const store = useChatStore.getState();
  store.reset('room-a', [makeMsg({ id: 'old-1', text: '旧消息', timestamp: Date.now() - 2000 })], false, null, 0);

  const tempId = createOptimisticChatId();
  const ts = Date.now();
  store.appendOptimistic('room-a', makeMsg({ id: tempId, clientTempId: tempId, text: '苹果风发送', timestamp: ts }));

  let list = useChatStore.getState().messages;
  assert.equal(list.length, 2);
  assert.equal(isOptimisticChatMessage(list[1]), true);
  assert.equal(getChatMessageRenderKey(list[1]), tempId);

  const serverMsg = makeMsg({ id: 'srv-100', text: '苹果风发送', timestamp: ts + 15 });
  store.reconcileOptimistic('room-a', tempId, serverMsg);
  list = useChatStore.getState().messages;
  assert.equal(list.length, 2);
  assert.equal(list[1].id, 'srv-100');
  assert.equal(getChatMessageRenderKey(list[1]), tempId, '确认后仍保留 clientTempId 作为稳定渲染键');
  assert.equal(isOptimisticChatMessage(list[1]), false);

  // 紧接着广播到达应去重且不丢失 clientTempId
  store.append(serverMsg);
  list = useChatStore.getState().messages;
  assert.equal(list.length, 2);
  assert.equal(getChatMessageRenderKey(list[1]), tempId);
});

test('广播早于 ACK 到达时：append 原地认领待确认乐观消息，后到 ACK 幂等无重复', () => {
  const store = useChatStore.getState();
  store.reset('room-b', [], false, null, 0);

  const tempId = createOptimisticChatId();
  const ts = Date.now();
  store.appendOptimistic('room-b', makeMsg({ id: tempId, clientTempId: tempId, text: '广播先到', timestamp: ts }));

  const serverMsg = makeMsg({ id: 'srv-200', text: '广播先到', timestamp: ts + 10 });
  store.append(serverMsg);

  let list = useChatStore.getState().messages;
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'srv-200');
  assert.equal(getChatMessageRenderKey(list[0]), tempId);
  assert.equal(isOptimisticChatMessage(list[0]), false);

  store.reconcileOptimistic('room-b', tempId, serverMsg);
  list = useChatStore.getState().messages;
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'srv-200');
  assert.equal(getChatMessageRenderKey(list[0]), tempId);
});

test('服务端改写文案且广播先到：reconcileOptimistic 合并去重并保留稳定渲染键', () => {
  const store = useChatStore.getState();
  store.reset('room-c', [], false, null, 0);

  const tempId = createOptimisticChatId();
  const ts = Date.now();
  store.appendOptimistic('room-c', makeMsg({ id: tempId, clientTempId: tempId, text: '原文本', timestamp: ts }));

  const normalized = makeMsg({ id: 'srv-300', text: '规范化后文本', timestamp: ts + 20 });
  store.append(normalized);
  assert.equal(useChatStore.getState().messages.length, 2);

  store.reconcileOptimistic('room-c', tempId, normalized);
  const list = useChatStore.getState().messages;
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'srv-300');
  assert.equal(getChatMessageRenderKey(list[0]), tempId);
});

test('发送失败回滚仅删除未确认乐观消息，且跨房隔离不误删', () => {
  const store = useChatStore.getState();
  store.reset('room-d', [], false, null, 0);

  const tempId = createOptimisticChatId();
  store.appendOptimistic('room-d', makeMsg({ id: tempId, clientTempId: tempId, text: '将失败' }));
  assert.equal(useChatStore.getState().messages.length, 1);

  // 错房名不误删
  store.removeOptimistic('other-room', tempId);
  assert.equal(useChatStore.getState().messages.length, 1);

  // 同房失败回滚
  store.removeOptimistic('room-d', tempId);
  assert.equal(useChatStore.getState().messages.length, 0);

  // 已确认消息不会被 removeOptimistic 误删
  const confirmedTempId = createOptimisticChatId();
  store.appendOptimistic('room-d', makeMsg({ id: confirmedTempId, clientTempId: confirmedTempId, text: '已确认' }));
  store.reconcileOptimistic('room-d', confirmedTempId, makeMsg({ id: 'srv-400', text: '已确认' }));
  store.removeOptimistic('room-d', confirmedTempId);
  assert.equal(useChatStore.getState().messages.length, 1);
  assert.equal(useChatStore.getState().messages[0].id, 'srv-400');
});
