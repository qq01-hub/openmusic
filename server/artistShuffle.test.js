import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isAccompanimentSong,
  matchesArtistShuffleSong,
  normalizeArtistShuffleOptions,
  selectArtistShuffleSong,
} from './artistShuffle.js';

const song = (name, artist = '周杰伦') => ({ id: name, source: 'netease', name, artist });

test('artist-shuffle 默认关闭伴奏并兼容旧配置', () => {
  assert.equal(normalizeArtistShuffleOptions({ artist: '周杰伦', source: 'netease' }).includeAccompaniment, false);
  assert.equal(normalizeArtistShuffleOptions({ artist: '周杰伦', source: 'netease', includeAccompaniment: true }).includeAccompaniment, true);
  assert.equal(normalizeArtistShuffleOptions({ artist: '周杰伦', source: 'netease', includeAccompaniment: 'yes' }), null);
});

test('artist-shuffle 识别高置信伴奏标记', () => {
  for (const name of [
    '晴天 (伴奏)', '晴天（纯伴奏）', '晴天 [Instrumental]', '晴天 (Off Vocal)',
    '晴天 (KTV版)', '晴天 - 伴奏', '晴天 - Instrumental', '晴天 - 伴奏 (完整版)',
    'A - B - Instrumental', '晴天伴奏版', '晴天KTV伴奏', '晴天 (Live / 伴奏)', '晴天 (周杰伦 伴奏)',
  ]) assert.equal(isAccompanimentSong(song(name)), true, name);
});

test('artist-shuffle 不误杀正常歌名和器乐版本', () => {
  for (const name of [
    '爱的伴奏', '雨的伴奏', '为你伴奏', '没有伴奏的歌', '夏天的风 (《爱的伴奏》主题曲)',
    '原曲 (含伴奏)', '天空之城 (钢琴版)', '菊次郎的夏天 (纯音乐)', 'Instant Crush',
    'Instagram', 'Instinct', 'The Instrument', 'Instrumental Love', 'Midnight Karaoke',
    'KTV爱情故事', 'Mr. Lonely', 'Summer (Live)', 'Acoustic Demo', 'Remix',
  ]) assert.equal(isAccompanimentSong(song(name)), false, name);
});

test('artist-shuffle 选歌按开关过滤伴奏并按有效池重置已播记录', () => {
  const songs = [song('晴天'), song('晴天 (伴奏)'), song('夜曲')];
  assert.equal(matchesArtistShuffleSong(songs[1], { artist: '周杰伦', includeAccompaniment: false }), false);
  assert.equal(matchesArtistShuffleSong(songs[1], { artist: '周杰伦', includeAccompaniment: true }), true);
  const played = new Set(['netease:晴天', 'netease:夜曲']);
  const selected = selectArtistShuffleSong(songs, { artist: '周杰伦', includeAccompaniment: false }, null, played, () => 0);
  assert.equal(selected?.name, '晴天');
  assert.equal(played.has('netease:晴天'), false);
});

test('fetchArtistShuffleSongs 保留全集且 roomManager 对全伴奏提示并防御性过滤残留预取', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const { fetchArtistShuffleSongs } = await import('./artistShuffle.js');

  const catalog = await fetchArtistShuffleSongs(
    { artist: '周杰伦', source: 'netease', includeCollaborations: false, includeAccompaniment: false },
    async () => ({
      ok: true,
      headers: new Headers(),
      async json() {
        return [
          { id: '1', name: '晴天 (伴奏)', artist: '周杰伦' },
          { id: '2', name: '珊瑚海', artist: '周杰伦 / 梁心颐' },
        ];
      },
    }),
  );
  assert.equal(catalog.length, 2);

  const roomSource = readFileSync(new URL('./roomManager.js', import.meta.url), 'utf8');
  const room = {
    id: 'r1',
    name: '测试房',
    playMode: 'order',
    queue: [],
    current: null,
    nextRandom: null,
    artistShuffle: null,
    artistShuffleSongs: [],
    artistShufflePlayedKeys: new Set(),
    playModeRequestVersion: 0,
  };
  let nextRandomCleared = 0;
  const context = vm.createContext({
    Set,
    rooms: new Map([['r1', room]]),
    isControllerConnection: () => true,
    normalizeArtistShuffleOptions,
    getRuntimeConfig: () => ({ musicSourcesEnabled: { netease: true }, blockedArtistKeywords: [] }),
    isMusicSourceEnabled: () => true,
    runWithMetingRequestContext: (_ctx, fn) => fn(),
    fetchArtistShuffleSongs: async () => [song('晴天 (伴奏)')],
    filterSongPayloadByArtist: (songs) => songs,
    isSongBanned: () => false,
    matchesShuffleArtist: (item, opts) => item?.artist === opts?.artist,
    matchesArtistShuffleSong,
    incrementMetric() {},
    songIdentity: (source, id) => `${source}:${id}`,
    setRoomPlayMode: (_id, _actor, mode) => { room.playMode = mode; nextRandomCleared += 1; return { room }; },
    normalizePlayMode: (value) => value,
    takeNextFromQueue: () => null,
    selectNextUserRoundRobinSong: () => null,
    isSongArtistBlocked: () => false,
    recordSongPlay() {},
    recycleFinishedSongToQueue() {},
    clearNextRandom() {},
    ensureNextRandom() {},
    restartCurrentSong: () => false,
    serializeQueueItemForRoom: (item) => ({ ...item }),
    buildPendingRandomItem: (item) => ({ ...item }),
    setCurrentSong: (target, item) => { target.current = item; },
    fetchRandomForRoom: async () => song('夜曲'),
  });

  vm.runInContext(
    roomSource.slice(roomSource.indexOf('export async function setRoomArtistShuffle('), roomSource.indexOf('function releaseFavoriteShuffle(')).replace(/^export /, ''),
    context,
  );
  vm.runInContext(
    roomSource.slice(roomSource.indexOf('async function playNextUnlocked('), roomSource.indexOf('async function playNext(room,')),
    context,
  );

  const rejected = await context.setRoomArtistShuffle('r1', 'u1', { artist: '周杰伦', source: 'netease' });
  assert.equal(rejected.code, 'INVALID_ARTIST');
  assert.match(rejected.error, /包含伴奏/);
  assert.equal(room.playMode, 'order');

  const enabled = await context.setRoomArtistShuffle('r1', 'u1', { artist: '周杰伦', source: 'netease', includeAccompaniment: true });
  assert.equal(Boolean(enabled.room), true);
  assert.equal(room.playMode, 'artist-shuffle');
  room.artistShufflePlayedKeys.add('netease:晴天 (伴奏)');

  context.fetchArtistShuffleSongs = async () => [song('晴天 (伴奏)'), song('夜曲')];
  const toggled = await context.setRoomArtistShuffle('r1', 'u1', { artist: '周杰伦', source: 'netease', includeAccompaniment: false });
  assert.equal(Boolean(toggled.room), true);
  assert.equal(room.artistShufflePlayedKeys.has('netease:晴天 (伴奏)'), true);
  assert.equal(nextRandomCleared, 2);

  room.nextRandom = song('晴天 (伴奏)');
  await context.playNextUnlocked(room);
  assert.equal(room.current?.name, '夜曲');
});
