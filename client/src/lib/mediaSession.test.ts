import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

class MockMediaMetadata {
  title: string;
  artist: string;
  album: string;
  artwork: MediaImage[];
  constructor(init: MediaMetadataInit = {}) {
    this.title = init.title ?? '';
    this.artist = init.artist ?? '';
    this.album = init.album ?? '';
    this.artwork = init.artwork ?? [];
  }
}

const positionCalls: Array<MediaPositionState | undefined> = [];
let metadataAssignments = 0;

const mockMediaSession = {
  _metadata: null as MockMediaMetadata | null,
  get metadata() {
    return this._metadata;
  },
  set metadata(val: MockMediaMetadata | null) {
    metadataAssignments += 1;
    this._metadata = val;
  },
  playbackState: 'none' as MediaSessionPlaybackState,
  setPositionState(state?: MediaPositionState) {
    positionCalls.push(state);
  },
  setActionHandler() {},
};

const restoreGlobals: Array<() => void> = [];
let mediaSession: typeof import('./mediaSession');

before(async () => {
  for (const [name, value] of Object.entries({
    window: Object.assign(new EventTarget(), {
      location: new URL('https://music.qqovo.cn/room/TEST'),
    }),
    document: new EventTarget(),
    navigator: {
      mediaSession: mockMediaSession,
      userAgent: 'iPhone',
    },
    MediaMetadata: MockMediaMetadata,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
  })) {
    const desc = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    restoreGlobals.push(() => {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  mediaSession = await import('./mediaSession');
});

beforeEach(() => {
  mediaSession.clearMediaSession();
  positionCalls.length = 0;
  metadataAssignments = 0;
});

after(() => {
  mediaSession?.clearMediaSession();
  restoreGlobals.reverse().forEach((fn) => fn());
});

test('inferArtworkMimeType 准确识别扩展名，未知格式不强行伪造 image/jpeg', () => {
  assert.equal(mediaSession.inferArtworkMimeType('https://cdn.example/a.jpg'), 'image/jpeg');
  assert.equal(mediaSession.inferArtworkMimeType('https://cdn.example/a.png'), 'image/png');
  assert.equal(mediaSession.inferArtworkMimeType('https://cdn.example/a.webp?x=1'), 'image/webp');
  assert.equal(mediaSession.inferArtworkMimeType('https://music.qqovo.cn/api/meting?server=netease&type=pic&id=123'), undefined);
});

test('updateMediaSessionMetadata 同步写入歌名封面并支持 force 强制重刷', () => {
  const song = {
    queueId: 'q-1',
    id: '12345',
    source: 'netease' as const,
    name: '夜曲',
    artist: '周杰伦',
    album: '十一月的萧邦',
    pic: 'https://p1.music.126.net/cover.webp',
  };

  mediaSession.updateMediaSessionMetadata(song);
  assert.equal(metadataAssignments, 1);
  assert.equal(mockMediaSession.metadata?.title, '夜曲');
  assert.equal(mockMediaSession.metadata?.artist, '周杰伦');
  assert.equal(mockMediaSession.metadata?.album, '十一月的萧邦');
  assert.ok((mockMediaSession.metadata?.artwork.length ?? 0) >= 1);
  assert.equal(mockMediaSession.metadata?.artwork[0]?.sizes, '512x512', '同 URL 去重时应保留 512x512 高清声明避免系统卡片回退 favicon');
  assert.equal(mockMediaSession.metadata?.artwork[0]?.type, 'image/webp');

  // 重复同曲默认去重
  mediaSession.updateMediaSessionMetadata(song);
  assert.equal(metadataAssignments, 1);

  // force=true 用于后台切歌/playing 后重新钉牢灵动岛
  mediaSession.updateMediaSessionMetadata(song, { force: true });
  assert.equal(metadataAssignments, 2);
});

test('updateMediaSessionPositionState 校验边界值并支持 force 强制刷新', () => {
  mediaSession.updateMediaSessionPositionState({ duration: 0, position: 10, playbackRate: 1 });
  mediaSession.updateMediaSessionPositionState({ duration: 200, position: 10, playbackRate: 0 });
  assert.equal(positionCalls.length, 0);

  mediaSession.updateMediaSessionPositionState({ duration: 200, position: 260, playbackRate: 1.25 });
  assert.equal(positionCalls.length, 1);
  assert.deepEqual(positionCalls[0], { duration: 200, position: 200, playbackRate: 1.25 });

  mediaSession.updateMediaSessionPositionState({ duration: 200, position: 200, playbackRate: 1.25 });
  assert.equal(positionCalls.length, 1);

  mediaSession.updateMediaSessionPositionState({ duration: 200, position: 200, playbackRate: 1.25 }, { force: true });
  assert.equal(positionCalls.length, 2);
});
