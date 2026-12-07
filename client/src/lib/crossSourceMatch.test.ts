import assert from 'node:assert/strict';
import test from 'node:test';
import type { SearchResult } from '../types';
import {
  TRAD_TO_SIMP_PAIRS,
  buildCrossSourceCacheKey,
  buildCrossSourceQueries,
  canAcceptVerifiedCandidate,
  compareLyricsFingerprint,
  evaluateCrossSourceCandidate,
  evaluateDurationMatch,
  extractLyricReference,
  toSimplifiedChinese,
  type CrossSourceSongLike,
} from './crossSourceMatch';

function makeSong(overrides: Partial<CrossSourceSongLike> = {}): CrossSourceSongLike {
  return {
    id: 'qq-1',
    source: 'tencent',
    name: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269_000,
    ...overrides,
  };
}

function makeCandidate(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    id: 'ne-1',
    source: 'netease',
    name: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    duration: 269_000,
    ...overrides,
  };
}

test('繁简映射表严格成对无重复且准确转换港台高频字', () => {
  const chars = [...TRAD_TO_SIMP_PAIRS];
  assert.equal(chars.length % 2, 0, '映射串长度必须为偶数');
  const seen = new Set<string>();
  for (let i = 0; i < chars.length; i += 2) {
    const trad = chars[i];
    const simp = chars[i + 1];
    assert.notEqual(trad, simp, `第 ${i / 2} 对繁简相同：${trad}`);
    assert.equal(seen.has(trad), false, `繁体字重复：${trad}`);
    seen.add(trad);
  }

  assert.equal(toSimplifiedChinese('後來的我們'), '后来的我们');
  assert.equal(toSimplifiedChinese('周杰倫'), '周杰伦');
  assert.equal(toSimplifiedChinese('鄧紫棋'), '邓紫棋');
  assert.equal(toSimplifiedChinese('陳奕迅'), '陈奕迅');
  assert.equal(toSimplifiedChinese('說好不哭'), '说好不哭');
});

test('核心场景：原唱跨源严格拦截伴奏/Live/翻唱/DJ/变速/纯音乐/片段与山寨合集专辑', () => {
  const song = makeSong();
  const badNames = [
    '晴天 (伴奏)',
    '晴天（纯伴奏）',
    '晴天 [Instrumental]',
    '晴天 (Off Vocal)',
    '晴天 (KTV版)',
    '晴天 - 伴奏',
    '晴天伴奏版',
    '晴天 (Live)',
    '晴天 (2023演唱会现场)',
    '晴天 - 现场版',
    '晴天 (翻唱)',
    '晴天 (女声版)',
    '晴天 (烟嗓版)',
    '晴天 (抖音热播版)',
    '晴天 (Remix)',
    '晴天 (DJ版)',
    '晴天 (0.8x)',
    '晴天 (加速版)',
    '晴天 (Sped Up)',
    '晴天 (钢琴版)',
    '晴天 (纯音乐)',
    '晴天 (片段)',
    '晴天 (高潮版)',
    '晴天 (铃声)',
  ];

  for (const name of badNames) {
    const ev = evaluateCrossSourceCandidate(song, makeCandidate({ name }));
    assert.equal(ev.accepted, false, `不应接受变体假歌：${name}`);
  }

  for (const album of ['抖音最火DJ', '热门翻唱合集', 'KTV金曲伴奏大全', '2024世界巡回演唱会Live']) {
    const ev = evaluateCrossSourceCandidate(song, makeCandidate({ album }));
    assert.equal(ev.accepted, false, `不应接受山寨/Live专辑：${album}`);
  }
});

test('版本守卫不误杀包含关键词的正常歌名，且支持同版本对齐', () => {
  const normalTitles = [
    '爱的伴奏',
    'KTV爱情故事',
    '夏天的风 (《爱的伴奏》主题曲)',
    "Live While We're Young",
    'Instant Crush',
  ];
  for (const name of normalTitles) {
    const ev = evaluateCrossSourceCandidate(
      makeSong({ name, artist: '测试歌手', album: '测试专辑' }),
      makeCandidate({ name, artist: '测试歌手', album: '测试专辑' }),
    );
    assert.equal(ev.accepted, true, `不应误杀正常歌名：${name}`);
  }

  // 原曲本身是伴奏时，不能错配到人声原唱，可以匹配到同曲伴奏
  const wantedInst = makeSong({ name: '晴天 (伴奏)' });
  assert.equal(evaluateCrossSourceCandidate(wantedInst, makeCandidate({ name: '晴天' })).accepted, false);
  assert.equal(evaluateCrossSourceCandidate(wantedInst, makeCandidate({ name: '晴天 (纯伴奏)' })).accepted, true);

  // 语种显式冲突拦截
  const cantonese = makeSong({ name: '红日 (粤语版)', artist: '李克勤' });
  assert.equal(
    evaluateCrossSourceCandidate(cantonese, makeCandidate({ name: '红日 (国语版)', artist: '李克勤' })).accepted,
    false,
  );
});

test('标题匹配剥离影视出处与 feat，拒绝宽泛子串误匹配', () => {
  const guYongZhe = makeSong({
    name: '孤勇者 (《英雄联盟：双城之战》动画剧集中文主题曲)',
    artist: '陈奕迅',
    album: '孤勇者',
    duration: 256_000,
  });
  const evGu = evaluateCrossSourceCandidate(guYongZhe, makeCandidate({
    name: '孤勇者',
    artist: '陳奕迅',
    album: '孤勇者',
    duration: 256_000,
  }));
  assert.equal(evGu.accepted, true);
  assert.equal(evGu.titleMatch, 'exact');
  assert.equal(evGu.artistMatch, 'exact');
  assert.equal(evGu.needsLyricVerify, false, '五维全中应走快速通道');

  // 跨平台 feat 位置差异：QQ 放标题，网易放歌手栏
  const roof = makeSong({ name: '屋顶 (feat. 温岚)', artist: '周杰伦', album: '叶惠美' });
  const evRoof = evaluateCrossSourceCandidate(roof, makeCandidate({ name: '屋顶', artist: '周杰伦 / 温岚', album: '叶惠美' }));
  assert.equal(evRoof.accepted, true);
  assert.equal(evRoof.artistMatch, 'exact');

  // 中英译名括号
  const nocturne = makeSong({ name: '夜曲 (Nocturne)', artist: '周杰伦' });
  assert.equal(evaluateCrossSourceCandidate(nocturne, makeCandidate({ name: '夜曲', artist: '周杰伦' })).accepted, true);

  // 彻底拒绝旧版宽泛子串错配
  assert.equal(
    evaluateCrossSourceCandidate(
      makeSong({ name: '我们的明天', artist: '鹿晗' }),
      makeCandidate({ name: '我们的明天在哪里', artist: '鹿晗' }),
    ).accepted,
    false,
  );
  assert.equal(
    evaluateCrossSourceCandidate(
      makeSong({ name: 'Love Story', artist: 'Taylor Swift' }),
      makeCandidate({ name: 'Love Story (Pt. 2)', artist: 'Taylor Swift' }),
    ).accepted,
    false,
  );
});

test('歌手集合匹配顺序无关且支持中英艺名，杜绝字符子串碰撞', () => {
  // 多歌手乱序完全匹配
  const duet = makeSong({ name: '珊瑚海', artist: '周杰伦 / 梁心颐', album: '十一月的萧邦' });
  const evDuet = evaluateCrossSourceCandidate(duet, makeCandidate({
    name: '珊瑚海',
    artist: '梁心颐 / 周杰伦',
    album: '十一月的萧邦',
  }));
  assert.equal(evDuet.accepted, true);
  assert.equal(evDuet.artistMatch, 'exact');

  // 中英艺名与括号别名
  const gem = makeSong({ name: '光年之外', artist: 'G.E.M. 邓紫棋' });
  const evGem = evaluateCrossSourceCandidate(gem, makeCandidate({ name: '光年之外', artist: '鄧紫棋' }));
  assert.equal(evGem.accepted, true);
  assert.equal(evGem.artistMatch, 'exact');

  const gemNoSpace = makeSong({ name: '泡沫', artist: 'G.E.M.邓紫棋' });
  assert.equal(evaluateCrossSourceCandidate(gemNoSpace, makeCandidate({ name: '泡沫', artist: '邓紫棋' })).artistMatch, 'exact');

  const jay = makeSong({ name: '晴天', artist: '周杰伦 (Jay Chou)' });
  assert.equal(evaluateCrossSourceCandidate(jay, makeCandidate({ name: '晴天', artist: 'Jay Chou' })).artistMatch, 'exact');

  // 杜绝短名子串碰撞与翻唱/DJ 借名
  for (const badArtist of ['林', 'DJ周杰伦', 'DJ 周杰伦', 'MC周杰伦', '周杰伦模仿秀', '翻唱小王 / 周杰伦']) {
    const targetSong = badArtist === '林'
      ? makeSong({ name: '江南', artist: '林俊杰' })
      : makeSong({ name: '晴天', artist: '周杰伦' });
    const cand = badArtist === '林'
      ? makeCandidate({ name: '江南', artist: badArtist })
      : makeCandidate({ name: '晴天', artist: badArtist });
    assert.equal(evaluateCrossSourceCandidate(targetSong, cand).accepted, false, `不应接受歌手：${badArtist}`);
  }

  // 未知歌手必须走严格复核，不能仅凭歌名放行
  const unknownEv = evaluateCrossSourceCandidate(
    makeSong({ name: '晴天', artist: '未知歌手', album: '' }),
    makeCandidate({ name: '晴天', artist: '周杰伦', album: '' }),
  );
  assert.equal(unknownEv.accepted, true);
  assert.equal(unknownEv.requiresStrictVerify, true);
  assert.equal(
    canAcceptVerifiedCandidate(
      unknownEv,
      { status: 'inconclusive', overlap: 0, dice: 0 },
      { compatible: true, status: 'exact' },
    ).accepted,
    false,
  );
});

test('时长校验拦截超差歌曲与 VIP 30s/60s 试听片段，并支持歌词末行时间下界', () => {
  // 秒/毫秒混用统一正常匹配
  const secVsMs = evaluateCrossSourceCandidate(
    makeSong({ duration: 269 }),
    makeCandidate({ duration: 269_000 }),
  );
  assert.equal(secVsMs.accepted, true);
  assert.equal(secVsMs.durationStatus, 'exact');

  // 差值 18 秒直接拒绝（旧逻辑允许到 30 秒会错放）
  const diff18 = evaluateCrossSourceCandidate(
    makeSong({ duration: 269_000 }),
    makeCandidate({ duration: 251_000 }),
  );
  assert.equal(diff18.accepted, false);
  assert.equal(diff18.durationStatus, 'mismatch');

  // 30 秒 / 60 秒 VIP 试听硬拦截
  const preview30 = evaluateDurationMatch(
    { exactSec: 269, lyricMinSec: null, lyricEstimatedSec: null },
    30,
  );
  assert.equal(preview30.compatible, false);
  assert.equal(preview30.status, 'preview');

  const preview60 = evaluateDurationMatch(
    { exactSec: 240, lyricMinSec: null, lyricEstimatedSec: null },
    60,
  );
  assert.equal(preview60.compatible, false);
  assert.equal(preview60.status, 'preview');

  // 原曲缺少 duration 时，通过原曲歌词末行时间下界拦截短试听与错歌
  const byLyricShort = evaluateDurationMatch(
    { exactSec: null, lyricMinSec: 215, lyricEstimatedSec: 235 },
    160,
  );
  assert.equal(byLyricShort.compatible, false);

  const byLyricOk = evaluateDurationMatch(
    { exactSec: null, lyricMinSec: 215, lyricEstimatedSec: 235 },
    238,
  );
  assert.equal(byLyricOk.compatible, true);
});

test('歌词指纹精准区分同名不同歌、国粤语版本、两首不同英文歌与隐藏伴奏', () => {
  const qingtianLrcA = [
    '[00:01.00]作词：周杰伦',
    '[00:02.00]作曲：周杰伦',
    '[00:28.00]故事的小黄花 从出生那年就飘着',
    '[00:35.00]童年的荡秋千 随记忆一直晃到现在',
    '[00:42.00]吹着前奏望着天空 我想起花瓣试着掉落',
    '[00:50.00]为你翘课的那一天 花落的那一天',
    '[00:58.00]教室的那一间 我怎么看不见',
    '[03:50.00]但故事的最后你好像还是说了拜拜',
  ].join('\n');

  const qingtianLrcTrad = [
    '[00:28.50]故事的小黃花 從出生那年就飄著',
    '[00:35.20]童年的盪秋千 隨記憶一直晃到現在',
    '[00:42.10]吹著前奏望著天空 我想起花瓣試著掉落',
    '[00:50.30]為你翹課的那一天 花落的那一天',
    '[00:58.10]教室的那一間 我怎麼看不見',
  ].join('\n');

  const otherChineseLrc = [
    '[00:20.00]如果那两个字没有颤抖 我不会发现我难受',
    '[00:28.00]怎么说出口 也不过是分手',
    '[00:36.00]如果对于明天没有要求 牵牵手就像旅游',
    '[00:44.00]成千上万个门口 总有一个人要先走',
    '[00:52.00]怀抱既然不能逗留 何不在离开的时候',
  ].join('\n');

  const instrumentalLrc = '[00:00.00]纯音乐，请欣赏';

  const refA = extractLyricReference(qingtianLrcA);
  const refTrad = extractLyricReference(qingtianLrcTrad);
  const refOther = extractLyricReference(otherChineseLrc);
  const refInst = extractLyricReference(instrumentalLrc);

  assert.ok(refA && refA.lastLineTimeSec && refA.lastLineTimeSec >= 229);
  assert.equal(compareLyricsFingerprint(refA, refTrad).status, 'match');
  assert.equal(compareLyricsFingerprint(refA, refOther).status, 'mismatch');
  assert.equal(compareLyricsFingerprint(refA, refInst).status, 'instrumental_mismatch');
  assert.equal(compareLyricsFingerprint(refInst, refInst).status, 'both_instrumental');

  // 英文歌：相同英文歌命中，两首完全不同的英文歌必须判 mismatch（防止 26 字母 2-gram 碰撞）
  const enSongA = extractLyricReference([
    '[00:10.00]We were both young when I first saw you',
    '[00:15.00]I close my eyes and the flashback starts',
    '[00:20.00]Standing there on a balcony in summer air',
    '[00:25.00]See the lights see the party the ball gowns',
    '[00:30.00]See you make your way through the crowd',
    '[00:35.00]Romeo take me somewhere we can be alone',
  ].join('\n'));
  const enSongASame = extractLyricReference([
    '[00:10.00]We were both young when I first saw you',
    '[00:10.00]初次见你时我们都还年少',
    '[00:15.00]I close my eyes and the flashback starts',
    '[00:20.00]Standing there on a balcony in summer air',
    '[00:25.00]See the lights see the party the ball gowns',
    '[00:35.00]Romeo take me somewhere we can be alone',
  ].join('\n'));
  const enSongB = extractLyricReference([
    '[00:10.00]Never gonna give you up never gonna let you down',
    '[00:15.00]Never gonna run around and desert you',
    '[00:20.00]Never gonna make you cry never gonna say goodbye',
    '[00:25.00]Never gonna tell a lie and hurt you',
    '[00:30.00]We have known each other for so long',
    '[00:35.00]Inside we both know what has been going on',
  ].join('\n'));

  assert.equal(compareLyricsFingerprint(enSongA, enSongASame).status, 'match');
  assert.equal(compareLyricsFingerprint(enSongA, enSongB).status, 'mismatch');
});

test('跨语种歌手译名候补仅在歌词或强专辑+精准时长双重核验后放行', () => {
  const song = makeSong({
    name: 'Love Story',
    artist: '泰勒斯威夫特',
    album: 'Fearless',
    duration: 235_000,
  });
  const candidate = makeCandidate({
    name: 'Love Story',
    artist: 'Taylor Swift',
    album: 'Fearless',
    duration: 235_000,
  });
  const ev = evaluateCrossSourceCandidate(song, candidate);
  assert.equal(ev.accepted, true);
  assert.equal(ev.requiresStrictVerify, true);

  // 专辑精确 + 时长精确可通过
  assert.equal(
    canAcceptVerifiedCandidate(
      ev,
      { status: 'inconclusive', overlap: 0, dice: 0 },
      { compatible: true, status: 'exact', diffSec: 0 },
    ).accepted,
    true,
  );
  // 若专辑不同且歌词也未能匹配，拒绝放行
  const evNoAlbum = evaluateCrossSourceCandidate(
    makeSong({ name: 'Love Story', artist: '泰勒斯威夫特', album: '', duration: 235_000 }),
    makeCandidate({ name: 'Love Story', artist: 'Taylor Swift', album: '', duration: 235_000 }),
  );
  assert.equal(
    canAcceptVerifiedCandidate(
      evNoAlbum,
      { status: 'inconclusive', overlap: 0, dice: 0 },
      { compatible: true, status: 'exact', diffSec: 0 },
    ).accepted,
    false,
  );
  // 但如果歌词明确匹配，则放行
  assert.equal(
    canAcceptVerifiedCandidate(
      evNoAlbum,
      { status: 'match', overlap: 0.82, dice: 0.78 },
      { compatible: true, status: 'exact', diffSec: 0 },
    ).accepted,
    true,
  );
});

test('搜索词优先携带主歌手且剥离影视括号，缓存键隔离不同版本与时长', () => {
  const q1 = buildCrossSourceQueries(makeSong({
    name: '孤勇者 (《英雄联盟：双城之战》动画剧集中文主题曲)',
    artist: '陈奕迅',
  }));
  assert.equal(q1.primaryQuery, '孤勇者 陈奕迅');
  assert.equal(q1.fallbackQuery, '孤勇者');

  const qLive = buildCrossSourceQueries(makeSong({ name: '晴天 (Live)', artist: '周杰伦' }));
  assert.equal(qLive.primaryQuery, '晴天 Live 周杰伦');
  assert.equal(qLive.fallbackQuery, '晴天 Live');

  const keyStudio = buildCrossSourceCacheKey(makeSong({ name: '晴天', duration: 269_000 }), ['netease', 'kugou']);
  const keyLive = buildCrossSourceCacheKey(makeSong({ name: '晴天 (Live)', duration: 269_000 }), ['netease', 'kugou']);
  const keyShort = buildCrossSourceCacheKey(makeSong({ name: '晴天', duration: 180_000 }), ['netease', 'kugou']);
  assert.notEqual(keyStudio, keyLive);
  assert.notEqual(keyStudio, keyShort);
});
