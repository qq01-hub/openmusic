import assert from 'node:assert/strict';
import test from 'node:test';
import { detectAlbumLink } from './albumLink';
import { normalizeDurationMs } from './duration';
import { mergeRoomState } from './mergeRoomState';
import { formatChatTime } from './chatPanelUtils';
import type { RoomState } from '../types';

test('detectAlbumLink 识别网易云、QQ、酷狗、汽水专辑分享链接', () => {
  assert.equal(detectAlbumLink('https://music.163.com/#/album?id=18911'), 'netease');
  assert.equal(detectAlbumLink('https://music.163.com/album?id=18911'), 'netease');
  assert.equal(detectAlbumLink('分享专辑 https://music.163.com/album/18911'), 'netease');
  assert.equal(detectAlbumLink('https://y.qq.com/n/ryqq/albumDetail/000MkMni19ClKG'), 'qq');
  assert.equal(detectAlbumLink('https://i.y.qq.com/n2/m/share/details/album.html?albummid=000MkMni19ClKG'), 'qq');
  assert.equal(detectAlbumLink('https://www.kugou.com/album/info/974587/'), 'kugou');
  assert.equal(detectAlbumLink('https://music.douyin.com/qishui/share/album?album_id=701234567890'), 'qishui');
});

test('detectAlbumLink 不误把普通关键词、歌曲链接或歌单链接识别为专辑链接', () => {
  assert.equal(detectAlbumLink('周杰伦 范特西'), null);
  assert.equal(detectAlbumLink('https://music.163.com/#/playlist?id=123456'), null);
  assert.equal(detectAlbumLink('https://music.163.com/#/song?id=186016'), null);
  assert.equal(detectAlbumLink('https://y.qq.com/n/ryqq/playlist/123456'), null);
});

test('normalizeDurationMs 保留短曲毫秒值且兼容历史秒级输入', () => {
  assert.equal(normalizeDurationMs(5000), 5000);
  assert.equal(normalizeDurationMs(8000), 8000);
  assert.equal(normalizeDurationMs(269), 269000);
  assert.equal(normalizeDurationMs(0), undefined);
});

test('mergeRoomState 在点歌人改昵称时更新队列项而不复用旧昵称引用', () => {
  const baseRoom = {
    id: 'R1',
    name: '测试房',
    hasPassword: false,
    users: [{ id: 'u1', nickname: '旧昵称', joinedAt: 1 }],
    current: null,
    queue: [
      { queueId: 'q1', id: 's1', source: 'netease', name: '晴天', artist: '周杰伦', requestedBy: '旧昵称', requestedById: 'u1', addedAt: 1, likedByIds: [] },
      { queueId: 'q2', id: 's2', source: 'netease', name: '七里香', artist: '周杰伦', requestedBy: '听友B', requestedById: 'u2', addedAt: 2, likedByIds: [] },
    ],
    isPlaying: false,
    currentTime: 0,
    playbackRate: 1,
    randomPlay: false,
    randomSource: 'netease',
    randomMode: 'fm',
    creatorId: 'u1',
    adminIds: [],
    mutedUserIds: [],
    jumpRequests: [],
    skipRequests: [],
    songRequestEnabled: true,
    roomChatEnabled: true,
    chatVisibleSince: 0,
    memberJumpEnabled: false,
    dislikeSkipThreshold: 0,
    likeOrderScope: 'queue',
    songRequestCooldownSec: 0,
    queueMaxLength: 500,
    bannedSongs: [],
    songHistory: [],
  } as unknown as RoomState;

  const incoming: RoomState = {
    ...baseRoom,
    users: [{ id: 'u1', nickname: '新昵称', joinedAt: 1 }],
    queue: [
      { ...baseRoom.queue[0], requestedBy: '新昵称' },
      { ...baseRoom.queue[1], likedByIds: ['u1'] },
    ],
  };

  const merged = mergeRoomState(incoming, baseRoom);
  assert.equal(merged.queue[0].requestedBy, '新昵称');
  assert.notEqual(merged.queue[0], baseRoom.queue[0]);
  assert.deepEqual(merged.queue[1].likedByIds, ['u1']);
});

test('formatChatTime 按本地历日区分今天、昨天与前天', () => {
  const now = new Date();
  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0).getTime();
  const yesterdayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0).getTime();
  const twoDaysAgoLate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2, 23, 30).getTime();

  assert.match(formatChatTime(todayNoon), /^12:00$/);
  assert.match(formatChatTime(yesterdayNoon), /^昨天 12:00$/);
  assert.doesNotMatch(formatChatTime(twoDaysAgoLate), /^昨天/);
});
