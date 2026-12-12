import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEstimatedLineWords, computeWordSweepStates, fetchStructuredLyrics, parseStructuredLyrics, resolveLineWords } from './wordLyrics';
import { filterDisplayLyrics } from './lyricLookup';
import { mergeLyricTranslations, supplementLyricTranslations } from './immersiveLyricLines';

test('YRC 跳过元数据，正偏移同步平移行和词并钳制负值', () => {
  const [line] = parseStructuredLyrics({
    wordFormat: 'yrc', wordLyric: '{"t":0}\n[offset:500]\n[250,1750](250,500,0)你(750,1250,0)好',
  });
  assert.deepEqual(line, {
    time: 0, endTime: 1.5, text: '你好',
    words: [{ text: '你', start: 0, end: 0.25 }, { text: '好', start: 0.25, end: 1.5 }],
  });
});

test('QRC 解包 XML、实体、负偏移并兼容前置时间戳', () => {
  const [line] = parseStructuredLyrics({
    wordFormat: 'qrc', wordLyric: '<Lyric_1 LyricContent="[offset:-500]&#10;[1000,1000]A&amp;(1000,500)&#x4F60;(1500,500)"/>',
  });
  assert.equal(line.text, 'A&你');
  assert.equal(line.words?.[1].start, 2);
  assert.deepEqual(parseStructuredLyrics({ wordFormat: 'qrc', wordLyric: '[1500,1000](1500,500)A&(2000,500)你' })[0], line);
});

test('KRC 词偏移相对行首，文件偏移只应用一次', () => {
  const [line] = parseStructuredLyrics({ wordFormat: 'krc', wordLyric: '[offset:250]\n[3000,2000]<500,300,0>hey <1000,300,0>you' });
  assert.equal(line.text, 'hey you');
  assert.equal(line.words?.[0].start, 3.25);
  assert.equal(line.words?.[1].start, 3.75);
});

test('增强 LRC 支持两类行内标签和无文字的结束标记', () => {
  for (const row of ['[00:01]<00:01.25>我<00:02>们<00:02.50>', '[00:01][00:01.25]我[00:02]们[00:02.50]']) {
    const [line] = parseStructuredLyrics({ wordFormat: 'enhanced-lrc', wordLyric: `[offset:250]\n${row}` });
    assert.equal(line.time, 0.75);
    assert.deepEqual(line.words, [{ text: '我', start: 1, end: 1.75 }, { text: '们', start: 1.75, end: 2.25 }]);
  }
});

test('TTML 解析多种时间、词间空白和嵌套副轨', () => {
  const [line] = parseStructuredLyrics({
    wordFormat: 'ttml',
    wordLyric: `<tt><p begin="00:01:00.500" end="63s"><span begin="01:00.500" end="61.5">A</span> <span begin="61.5s" end="01:03">B</span>
      <span ttm:role="x-roman">ignored</span><span ttm:role="x-translation"><span>甲&amp;乙</span></span></p></tt>`,
  });
  assert.equal(line.text, 'A B');
  assert.equal(line.translation, '甲&乙');
  assert.equal(line.time, 60.5);
  assert.equal(line.words?.[1].end, 63);
});

test('无效逐字数据回退 LRC，按一秒内最近译文单次匹配，保留原始缓存', () => {
  const lyric = '[00:02]first\n[00:02.50]second\n[00:05]third\n[00:08]fourth';
  for (const wordFormat of ['ttml', 'qrc', 'krc', 'yrc', 'enhanced-lrc', 'unknown']) {
    const lines = parseStructuredLyrics({
      lyric, wordFormat, wordLyric: '<p begin="bad">broken</p>',
      translation: '[00:01.50]远\n[00:02.10]近\n[00:06]边界\n[00:09.01]超出',
    });
    assert.deepEqual(lines.map(line => line.translation), ['近', '远', '边界', undefined]);
  }
  assert.equal(parseStructuredLyrics({ lyric })[0].translation, undefined);
  assert.deepEqual(parseStructuredLyrics({}), []);
});

test('过滤和补充译文保留原始逐字时间', () => {
  const lines = parseStructuredLyrics({ wordFormat: 'yrc', wordLyric: '[1000,500](1000,500,0)hi' });
  const result = supplementLyricTranslations(filterDisplayLyrics(lines), [{ time: 1, text: 'hi', translation: '嗨' }]);
  const merged = mergeLyricTranslations([...lines, { time: 1, text: '嗨' }]);
  for (const [line] of [result, merged]) {
    assert.equal(line.words, lines[0].words);
    assert.equal(line.endTime, 1.5);
    assert.equal(line.translation, '嗨');
  }
});

test('自然估时保留英文词、空格、数字和 emoji 字素，标点轻读', () => {
  const words = buildEstimatedLineWords('你👩🏽‍🎤Hi 123 don’t!', 1, 30);
  assert.deepEqual(words.map(word => word.text), ['你', '👩🏽‍🎤', 'Hi ', '123 ', 'don’t', '!']);
  assert.ok(words[5].end - words[5].start < 0.1);
  assert.ok(words[5].end < 4);
  assert.deepEqual(buildEstimatedLineWords('', 0, 1), []);
});

test('估时预留尾音、尊重时长与短句边界，修正重叠和非法时间', () => {
  const line = { time: 1, text: '唱' };
  assert.equal(resolveLineWords(line, 2)[0].end, 1.93);
  assert.equal(resolveLineWords(line, 1.5)[0].end, 1.5);
  assert.equal(resolveLineWords(line, undefined, 1.6)[0].end, 1.6);
  assert.equal(resolveLineWords(line)[0].end, 2.8);
  const words = resolveLineWords({ ...line, words: [{ text: '唱', start: NaN, end: 2 }, { text: '呀', start: 1, end: -1 }] });
  assert.equal(words[0].start, 1);
  assert.equal(words[1].start, 2);
  assert.ok(words[1].end > 2);
});

test('扫光精确区分起止、词间停顿、回拖和无效时钟', () => {
  const words = [{ text: '甲', start: 1, end: 2 }, { text: '乙', start: 3, end: 4 }];
  assert.deepEqual(computeWordSweepStates(words, 1)[0], { status: 'active', progress: 0 });
  assert.deepEqual(computeWordSweepStates(words, 2), [{ status: 'sung', progress: 1 }, { status: 'unsung', progress: 0 }]);
  assert.equal(computeWordSweepStates(words, 4)[1].status, 'sung');
  assert.equal(computeWordSweepStates(words, 1.5)[0].progress, 0.5);
  assert.equal(computeWordSweepStates(words, NaN)[0].status, 'unsung');
});

test('内联歌词复用请求，取消单个订阅不影响其他调用者', async () => {
  const song = { id: 'inline', source: 'netease' as const, name: 'demo', lrc: '[00:01]custom' };
  const controller = new AbortController();
  const first = fetchStructuredLyrics(song, controller.signal);
  const second = fetchStructuredLyrics(song);
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  const result = await second;
  assert.equal(result.lyric, song.lrc);
  assert.equal(await fetchStructuredLyrics(song), result);
});
