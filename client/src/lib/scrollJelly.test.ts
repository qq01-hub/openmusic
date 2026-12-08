import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createScrollMotionState,
  isEnteringFromBottom,
  isFlingActive,
  planVirtualBottomReveal,
  SCROLL_JELLY_FLING_COOLDOWN_MS,
  SCROLL_JELLY_MAX_BATCH,
  SCROLL_JELLY_MAX_CONCURRENT,
  SCROLL_JELLY_MAX_STAGGER_MS,
  updateScrollMotionState,
} from './scrollJelly';

test('虚拟列表仅在向下滚动且新项从底部露头时生成阶梯延迟', () => {
  const initial = planVirtualBottomReveal({
    prevStopIndex: -1,
    nextStopIndex: 7,
    activeCount: 0,
    isFlinging: false,
  });
  assert.equal(initial.skippedReason, 'initial');
  assert.deepEqual(initial.indices, []);

  const up = planVirtualBottomReveal({
    prevStopIndex: 10,
    nextStopIndex: 8,
    activeCount: 0,
    isFlinging: false,
  });
  assert.equal(up.skippedReason, 'not_down');
  assert.deepEqual(up.indices, []);

  const notScrolling = planVirtualBottomReveal({
    prevStopIndex: 5,
    nextStopIndex: 7,
    activeCount: 0,
    isFlinging: false,
    isScrollingDown: false,
  });
  assert.equal(notScrolling.skippedReason, 'not_down');
  assert.deepEqual(notScrolling.indices, []);

  const down = planVirtualBottomReveal({
    prevStopIndex: 7,
    nextStopIndex: 11,
    activeCount: 0,
    isFlinging: false,
  });
  assert.equal(down.skippedReason, 'none');
  assert.deepEqual(down.indices, [8, 9, 10, 11]);
  assert.deepEqual(down.delaysMs, [0, 28, 56, SCROLL_JELLY_MAX_STAGGER_MS]);
});

test('高速甩屏、单批越界跳页和并发预算满载时自动熔断防掉帧', () => {
  const flinging = planVirtualBottomReveal({
    prevStopIndex: 7,
    nextStopIndex: 9,
    activeCount: 0,
    isFlinging: true,
  });
  assert.equal(flinging.skippedReason, 'fling');
  assert.deepEqual(flinging.indices, []);

  const overflow = planVirtualBottomReveal({
    prevStopIndex: 5,
    nextStopIndex: 5 + SCROLL_JELLY_MAX_BATCH + 1,
    activeCount: 0,
    isFlinging: false,
  });
  assert.equal(overflow.skippedReason, 'batch_overflow');
  assert.deepEqual(overflow.indices, []);

  const partial = planVirtualBottomReveal({
    prevStopIndex: 5,
    nextStopIndex: 9,
    activeCount: SCROLL_JELLY_MAX_CONCURRENT - 2,
    isFlinging: false,
  });
  assert.equal(partial.skippedReason, 'none');
  assert.deepEqual(partial.indices, [6, 7]);

  const full = planVirtualBottomReveal({
    prevStopIndex: 5,
    nextStopIndex: 7,
    activeCount: SCROLL_JELLY_MAX_CONCURRENT,
    isFlinging: false,
  });
  assert.equal(full.skippedReason, 'budget_full');
  assert.deepEqual(full.indices, []);
});

test('滚动速度监测区分单格滚轮、正常下滑与高速甩屏并在冷却或回滚后恢复', () => {
  let state = createScrollMotionState(0, 1000);
  // 标准鼠标滚轮单格 100px 脉冲不误触甩屏熔断（100px / 48ms ≈ 2083 px/s < 3600）
  state = updateScrollMotionState(state, 100, 1016);
  assert.equal(state.scrollingDown, true);
  assert.equal(isFlingActive(state, 1016), false);

  // 高速连续甩屏：再过 16ms 累计下滑 220px（4583 px/s >= 3600）-> 触发甩屏熔断
  state = updateScrollMotionState(state, 220, 1032);
  assert.equal(state.scrollingDown, true);
  assert.equal(isFlingActive(state, 1032), true);
  assert.equal(isFlingActive(state, 1032 + SCROLL_JELLY_FLING_COOLDOWN_MS - 1), true);
  assert.equal(isFlingActive(state, 1032 + SCROLL_JELLY_FLING_COOLDOWN_MS + 1), false);

  // 向上回滚切换方向并解除甩屏锁，保证回顶后再次下滑立即生效
  state = updateScrollMotionState(state, 0, 1048);
  assert.equal(state.scrollingDown, false);
  assert.equal(isFlingActive(state, 1048), false);
});

test('长距离连续快速下滑及慢帧间隔下甩屏熔断保持连续不闪烁失效', () => {
  let state = createScrollMotionState(0, 1000);
  // 连续快速下滑进入甩屏保护
  state = updateScrollMotionState(state, 80, 1025);
  state = updateScrollMotionState(state, 160, 1050);
  assert.equal(isFlingActive(state, 1050), true);

  // 即使后续出现 140ms 慢帧，只要仍在持续向下滚动，甩屏保护应顺延不中断
  let y = 160;
  let ts = 1050;
  for (let i = 0; i < 6; i += 1) {
    ts += 140;
    y += 80;
    state = updateScrollMotionState(state, y, ts);
    assert.equal(isFlingActive(state, ts), true);
  }
});

test('IntersectionObserver 底部入场判定仅命中视口下半区条目', () => {
  const root = { top: 100, bottom: 600, height: 500 };
  // 视口顶部进入（向上滚回）不触发
  assert.equal(isEnteringFromBottom({ top: 120, bottom: 180, height: 60 }, root), false);
  // 视口底部进入（向下滚出新条目）触发
  assert.equal(isEnteringFromBottom({ top: 530, bottom: 590, height: 60 }, root), true);
  // 异常空容器安全兜底
  assert.equal(isEnteringFromBottom({ top: 530, bottom: 590, height: 60 }, null), false);
});
