import assert from 'node:assert/strict';
import test, { after, afterEach } from 'node:test';
import type { ElectronLyricsPulsePayload } from '../lib/electronLyrics';
import type { RoomSongPulse } from '../types';
import { useChatSystemToastStore } from './chatSystemToastStore';
import { usePureModeStore } from './pureModeStore';
import { useQueuePulseStore } from './queuePulseStore';

// Socket 入口间接读取由 Vite 注入的版本说明；Node 20 无全局 navigator
Object.defineProperty(globalThis, '__APP_VERSION_NOTES__', { configurable: true, value: [] });
const stubbedNavigator = typeof globalThis.navigator === 'undefined';
if (stubbedNavigator) {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: '', maxTouchPoints: 0 },
  });
}
const { onRoomSongPulse } = await import('../hooks/useSocket');
Reflect.deleteProperty(globalThis, '__APP_VERSION_NOTES__');
if (stubbedNavigator) {
  Reflect.deleteProperty(globalThis, 'navigator');
}

Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis });
after(() => Reflect.deleteProperty(globalThis, 'window'));
afterEach(() => {
  usePureModeStore.getState().setEnabled(false);
  useChatSystemToastStore.getState().clear();
  useQueuePulseStore.getState().clear();
});

const state = useQueuePulseStore.getState;

function createPulse(kind: RoomSongPulse['kind'], queueId?: string, isCurrent = false, songKey = 'netease:42'): RoomSongPulse {
  return {
    id: `${kind}-${state().seq + 1}`,
    kind,
    queueId,
    isCurrent,
    songKey,
    songName: '歌曲',
    actorId: 'member-1',
    actorNickname: '房友',
    toastText: '',
    bubbleText: '',
    timestamp: Date.now(),
  };
}

function trigger(kind: RoomSongPulse['kind'], queueId?: string, isCurrent = false, songKey?: string) {
  return state().trigger(createPulse(kind, queueId, isCurrent, songKey));
}

test('有队列 ID 的点赞仅更新对应行，同曲的其他行和唱片不接收点赞脉冲', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const otherRow = trigger('like', 'other-row');
  const target = trigger('like', 'target-row', true);

  assert.equal(state().byQueueId['target-row'], target);
  assert.equal(state().byQueueId['other-row'], otherRow);
  assert.deepEqual(state().bySongKey, {});
  assert.equal(state().latestCurrentPulse, null);
});

test('有队列 ID 的收藏和同频只命中服务端指定的队列行', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const favorite = trigger('favorite', 'queued-row');
  const coincidence = trigger('coincidence', 'current-row', true);

  assert.equal(state().byQueueId['queued-row'], favorite);
  assert.equal(state().byQueueId['current-row'], coincidence);
  assert.deepEqual(state().bySongKey, {});
  assert.equal(state().latestCurrentPulse, coincidence);
});

test('无队列 ID 的脉冲仍可按照歌曲索引回退', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const like = trigger('like', undefined, true);
  assert.equal(state().bySongKey[like.songKey], like);
  assert.equal(state().latestCurrentPulse, null);

  const favorite = trigger('favorite', undefined, true);
  assert.equal(state().bySongKey[favorite.songKey], favorite);
  assert.equal(state().latestCurrentPulse, favorite);
});

test('同一行的新点赞覆盖旧波纹，并从最后一次点赞起保留 1420ms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  trigger('like', 'target-row');
  t.mock.timers.tick(300);
  const second = trigger('like', 'target-row');

  t.mock.timers.tick(1419);
  assert.equal(state().byQueueId['target-row'], second);
  t.mock.timers.tick(1);
  assert.deepEqual(state().byQueueId, {});
});

test('点赞、收藏和同频均保留 1420ms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const like = trigger('like', 'like-row');
  const favorite = trigger('favorite', undefined);
  const coincidence = trigger('coincidence', 'coincidence-row', true, 'netease:43');

  t.mock.timers.tick(1419);
  assert.equal(state().byQueueId['like-row'], like);
  assert.equal(state().byQueueId['coincidence-row'], coincidence);
  assert.equal(state().bySongKey[favorite.songKey], favorite);
  assert.equal(state().latestCurrentPulse, coincidence);

  t.mock.timers.tick(1);
  assert.deepEqual(state().byQueueId, {});
  assert.deepEqual(state().bySongKey, {});
  assert.equal(state().latestCurrentPulse, null);
});

test('离房清理同频波纹，旧脉冲到期时不影响重新入房后的波纹', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = trigger('coincidence', 'target-row', true);
  assert.equal(state().latestCurrentPulse, first);
  t.mock.timers.tick(500);
  state().clear();
  assert.deepEqual(state().byQueueId, {});
  assert.deepEqual(state().bySongKey, {});
  assert.equal(state().latestCurrentPulse, null);

  const second = trigger('coincidence', 'target-row', true);
  t.mock.timers.tick(1419);
  assert.equal(state().byQueueId['target-row'], second);
  assert.equal(state().latestCurrentPulse, second);

  t.mock.timers.tick(1);
  assert.deepEqual(state().byQueueId, {});
  assert.deepEqual(state().bySongKey, {});
  assert.equal(state().latestCurrentPulse, null);
});

test('开启纯净模式会清理未到期的队列和唱片脉冲，退出时不会补播', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const like = trigger('like', 'target-row');
  const favorite = trigger('favorite', 'current-row', true);
  assert.equal(state().byQueueId['target-row'], like);
  assert.equal(state().latestCurrentPulse, favorite);
  t.mock.timers.tick(100);

  usePureModeStore.getState().setEnabled(true);
  assert.deepEqual(state().byQueueId, {});
  assert.deepEqual(state().bySongKey, {});
  assert.equal(state().latestCurrentPulse, null);

  usePureModeStore.getState().setEnabled(false);
  assert.equal(state().byQueueId['target-row'], undefined);
});

test('Socket 收藏和同频将原始文案和图标类型送到队列顶部', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const favorite = { ...createPulse('favorite', 'queued-row'), toastText: '房友 收藏了《歌曲》' };
  onRoomSongPulse(favorite);
  assert.equal(useChatSystemToastStore.getState().text, favorite.toastText);
  assert.equal(useChatSystemToastStore.getState().tone, 'favorite');
  assert.equal(state().byQueueId['queued-row'].id, favorite.id);
  assert.equal(state().latestCurrentPulse, null);

  const coincidence = {
    ...createPulse('coincidence', 'current-row', true),
    toastText: '房友 收藏了《歌曲》，和 另一位房友 同频了',
  };
  onRoomSongPulse(coincidence);
  assert.equal(useChatSystemToastStore.getState().text, coincidence.toastText);
  assert.equal(useChatSystemToastStore.getState().tone, 'coincidence');
  assert.equal(state().byQueueId['current-row'].id, coincidence.id);
  assert.equal(state().latestCurrentPulse?.id, coincidence.id);
});

test('纯净模式下 Socket 点赞仍发送顶部和桌面歌词提示，退出后只播放新点赞', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const lyricsPulses: ElectronLyricsPulsePayload[] = [];
  window.electronAPI = {
    openLyrics: async () => {},
    closeLyrics: async () => {},
    updateLyrics: () => {},
    sendLyricsPulse: (pulse) => lyricsPulses.push(pulse),
  };
  t.after(() => { delete window.electronAPI; });
  const pulse = { ...createPulse('like', 'target-row', true), toastText: '房友点赞了歌曲' };
  usePureModeStore.getState().setEnabled(true);
  const previousSeq = state().seq;
  onRoomSongPulse(pulse);

  assert.equal(useChatSystemToastStore.getState().text, '房友点赞了歌曲');
  assert.deepEqual(lyricsPulses, [{ kind: 'like', text: '房友 点赞了这首' }]);
  assert.equal(state().seq, previousSeq);

  t.mock.timers.tick(100);
  usePureModeStore.getState().setEnabled(false);
  assert.equal(state().byQueueId['target-row'], undefined);

  const freshPulse = { ...pulse, id: 'like-after-pure-mode' };
  onRoomSongPulse(freshPulse);
  assert.equal(state().byQueueId['target-row'].id, freshPulse.id);
  assert.equal(state().byQueueId['target-row'].seq, previousSeq + 1);
});

test('点赞同时收到 room_song_pulse 与 system chat 时无论顺序都不重复触发提示', () => {
  const toastStore = useChatSystemToastStore.getState;

  // 正常顺序：room_song_pulse 先到，system chat 后到 -> 忽略 default，seq 不递增
  toastStore().show('房友 点赞了《罗生门》', 'like');
  const seqAfterLike = toastStore().seq;
  toastStore().show('房友 点赞了 《罗生门》');
  assert.equal(toastStore().seq, seqAfterLike);
  assert.equal(toastStore().tone, 'like');

  toastStore().clear();

  // 乱序/旧服务端：system chat 先到，room_song_pulse 后到 -> 原地升级为 like，seq 不重复递增
  toastStore().show('房友 点赞了 《罗生门》');
  const seqAfterDefault = toastStore().seq;
  toastStore().show('房友 点赞了《罗生门》', 'like');
  assert.equal(toastStore().seq, seqAfterDefault);
  assert.equal(toastStore().tone, 'like');
  assert.equal(toastStore().text, '房友 点赞了《罗生门》');
});
