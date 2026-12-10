import test from 'node:test';
import assert from 'node:assert/strict';
import { filterDisplayLyrics } from './lyricLookup';

test('filterDisplayLyrics 过滤 ISRC、OP/SP 与英文制作署名行并保留正文歌词', () => {
  const lines = [
    { time: 1, text: '窗外的麻雀在电线杆上多嘴' },
    { time: 15, text: 'ISRC TW-K97-12-01104' },
    { time: 248, text: "OP: JVR Music Int'l Ltd." },
    { time: 250, text: 'SP: Sony/ATV Music Publishing' },
    { time: 252, text: 'Produced by Jay Chou' },
    { time: 254, text: 'I miss you so much' },
  ];

  const filtered = filterDisplayLyrics(lines);
  assert.deepEqual(
    filtered.map((item) => item.text),
    ['窗外的麻雀在电线杆上多嘴', 'I miss you so much'],
  );
});
