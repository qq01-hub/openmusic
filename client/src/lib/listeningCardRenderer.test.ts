import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LISTENING_CARD_THEMES,
  buildCardFilename,
  formatCount,
  formatDurationClock,
  formatDurationHeadline,
  truncateCardRoomName,
} from './listeningCardRenderer';

test('listeningCardRenderer: preserves five approved themes and formatting helpers', () => {
  assert.equal(LISTENING_CARD_THEMES.length, 5);
  assert.deepEqual(
    LISTENING_CARD_THEMES.map((t) => t.name),
    ['暮色列车', '月下海岸', '黑胶画报', '山水留声', '泡泡磁带'],
  );

  assert.equal(formatDurationClock(0), '0:00');
  assert.equal(formatDurationClock(3665), '1:01');
  assert.equal(formatDurationClock(723 * 3600 + 45 * 60), '723:45');
  assert.equal(formatDurationHeadline(0), '0分');
  assert.equal(formatDurationHeadline(40), '不足 1 分');
  assert.equal(formatDurationHeadline(2 * 3600 + 5 * 60), '2小时05分');
  assert.equal(formatCount(12238), '12,238');
  assert.equal(truncateCardRoomName('下班后一起听歌的好朋友们', 10), '下班后一起听歌的好…');
  assert.equal(buildCardFilename(false, '近 7 天', '黑胶画报'), 'OpenMusic-房间听歌卡-近7天-黑胶画报.png');
});
