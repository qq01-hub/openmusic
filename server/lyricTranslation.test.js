import test from 'node:test';
import assert from 'node:assert/strict';
import { createLyricTranslator } from './lyricTranslation.js';

function makeCompletion(content) {
  return {
    choices: [{ message: { content } }],
  };
}

test('中文歌附带 OP/SP/ISRC/Produced by 等版权与制作元数据行时不调用 AI 翻译', async () => {
  let called = 0;
  const translate = createLyricTranslator({
    complete: async () => {
      called += 1;
      return makeCompletion('[]');
    },
  });

  const lrc = [
    '[00:01.00]窗外的麻雀在电线杆上多嘴',
    '[04:08.00]OP: JVR Music Int\'l Ltd.',
    '[04:10.20]SP: Sony/ATV Music Publishing',
    '[04:12.40]ISRC TW-K97-10-016-09',
    '[04:14.00]Produced by Jay Chou',
    '[04:15.00]Mixed by Studio A',
  ].join('\n');

  const result = await translate({ lyric: lrc, translation: '' });
  assert.deepEqual(result, []);
  assert.equal(called, 0);
});

test('外语歌含拟声词/专有名词行被模型保留原样时仍正常返回其余中文译文，不再整首抛 503', async () => {
  const translate = createLyricTranslator({
    complete: async () => makeCompletion(JSON.stringify([
      'La la la',
      '我如此想念你',
      'Oh',
      '今晚留在我身边',
    ])),
  });

  const lrc = [
    '[00:05.00]La la la',
    '[00:10.00]I miss you so much',
    '[00:15.00]Oh',
    '[00:20.00]Stay with me tonight',
  ].join('\n');

  const result = await translate({ lyric: lrc, translation: '' });
  assert.equal(result.length, 4);
  assert.equal(result[0].translation, '');
  assert.equal(result[1].translation, '我如此想念你');
  assert.equal(result[2].translation, '');
  assert.equal(result[3].translation, '今晚留在我身边');
});

test('仅 1~3 句纯拟声/专名行且模型全部保留原样时优雅降级为空译文并缓存，长外语歌完全未译仍抛错', async () => {
  let shortCalls = 0;
  const translateShort = createLyricTranslator({
    complete: async () => {
      shortCalls += 1;
      return makeCompletion(JSON.stringify(['em~', 'oh yeah']));
    },
  });

  const shortLrc = [
    '[00:10.00]中文主歌第一句',
    '[01:37.89]em~',
    '[01:42.80]oh yeah',
  ].join('\n');
  const first = await translateShort({ lyric: shortLrc, translation: '' });
  const second = await translateShort({ lyric: shortLrc, translation: '' });
  assert.equal(shortCalls, 1);
  assert.equal(first.every((line) => line.translation === ''), true);
  assert.equal(second.length, 2);

  const translateBroken = createLyricTranslator({
    complete: async () => makeCompletion(JSON.stringify([
      'Line one',
      'Line two',
      'Line three',
      'Line four',
    ])),
  });
  const longLrc = [
    '[00:01.00]Line one',
    '[00:02.00]Line two',
    '[00:03.00]Line three',
    '[00:04.00]Line four',
  ].join('\n');
  await assert.rejects(
    translateBroken({ lyric: longLrc, translation: '' }),
    (err) => err?.code === 'LYRIC_TRANSLATION_INVALID',
  );
});
