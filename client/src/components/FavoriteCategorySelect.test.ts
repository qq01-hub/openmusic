import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFavoriteCategoryMenuPosition,
  getFavoriteCategoryOptions,
} from './FavoriteCategorySelect';

test('getFavoriteCategoryOptions 保留未分类首位并去重当前分类', () => {
  const options = getFavoriteCategoryOptions(['华语', '夜听', '华语'], '夜听');
  assert.deepEqual(options, [
    { value: '', label: '未分类' },
    { value: '夜听', label: '夜听' },
    { value: '华语', label: '华语' },
  ]);
});

test('computeFavoriteCategoryMenuPosition 在空间充足时右对齐锚点下方展示', () => {
  const pos = computeFavoriteCategoryMenuPosition(
    { left: 700, right: 728, top: 200, bottom: 228, width: 28 },
    3,
    { width: 1280, height: 800 },
    { align: 'right', minWidth: 168, extraHeight: 42 },
  );
  assert.equal(pos.left, 728 - 168);
  assert.equal(pos.top, 234);
  assert.equal(pos.minWidth, 168);
});

test('computeFavoriteCategoryMenuPosition 靠近底边时自动上翻且不越界', () => {
  const pos = computeFavoriteCategoryMenuPosition(
    { left: 700, right: 728, top: 740, bottom: 768, width: 28 },
    4,
    { width: 1280, height: 800 },
    { align: 'right', minWidth: 168, extraHeight: 42 },
  );
  assert.ok(pos.top < 740, `expected top (${pos.top}) to flip above anchor (740)`);
  assert.ok(pos.top >= 8);
});

test('computeFavoriteCategoryMenuPosition 在窄屏左侧边缘自动夹紧不溢出视口', () => {
  const pos = computeFavoriteCategoryMenuPosition(
    { left: 20, right: 48, top: 120, bottom: 148, width: 28 },
    1,
    { width: 360, height: 640 },
    { align: 'right', minWidth: 168, extraHeight: 70 },
  );
  assert.equal(pos.left, 8);
  assert.equal(pos.top, 154);
});
