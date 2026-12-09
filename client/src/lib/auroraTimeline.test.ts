import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceAuroraElapsedMs,
  computeAuroraRenderDpr,
  computeAuroraTimeUniform,
  sampleAuroraVerticalFade,
} from './auroraTimeline';

test('极光暂停后恢复不产生墙钟时间跳跃', () => {
  const pausedAt = advanceAuroraElapsedMs(12_000, 1000, 1033);
  assert.equal(pausedAt.elapsedMs, 12_033);
  assert.equal(pausedAt.frameTs, 1033);

  // 暂停 8 秒后恢复（prevFrameTs 置为 null），首帧必须无缝衔接在 12_033ms
  const resumed = advanceAuroraElapsedMs(pausedAt.elapsedMs, null, 9033);
  assert.equal(resumed.elapsedMs, 12_033);
  assert.equal(resumed.frameTs, 9033);

  const nextFrame = advanceAuroraElapsedMs(resumed.elapsedMs, resumed.frameTs, 9066);
  assert.equal(nextFrame.elapsedMs, 12_066);
});

test('极光单帧时间步长限幅且忽略倒退时间戳，杜绝长卡顿后画面闪跳', () => {
  const stalled = advanceAuroraElapsedMs(500, 1000, 6000, 50);
  assert.equal(stalled.elapsedMs, 550);
  assert.equal(stalled.frameTs, 6000);

  const reversed = advanceAuroraElapsedMs(550, 6000, 5980, 50);
  assert.equal(reversed.elapsedMs, 550);
});

test('极光着色器 uTime 与像素预算 DPR 计算稳定准确', () => {
  assert.ok(Math.abs(computeAuroraTimeUniform(10_000, 0.55) - 5.5) < 1e-9);
  assert.equal(computeAuroraRenderDpr(400, 300, 180_000), 1);
  const dpr4k = computeAuroraRenderDpr(1920, 1080, 180_000);
  assert.ok(dpr4k > 0.25 && dpr4k < 0.35);
  assert.ok(Math.round(1920 * dpr4k) * Math.round(1080 * dpr4k) <= 185_000);
});

test('极光垂直柔化曲线与原 CSS 渐变锚点一致且单调递减', () => {
  assert.equal(sampleAuroraVerticalFade(0), 1);
  assert.ok(Math.abs(sampleAuroraVerticalFade(0.34) - 0.82) < 1e-9);
  assert.ok(Math.abs(sampleAuroraVerticalFade(0.64) - 0.34) < 1e-9);
  assert.equal(sampleAuroraVerticalFade(0.94), 0);
  assert.equal(sampleAuroraVerticalFade(1), 0);
  assert.ok(sampleAuroraVerticalFade(0.2) > sampleAuroraVerticalFade(0.5));
  assert.ok(sampleAuroraVerticalFade(0.5) > sampleAuroraVerticalFade(0.8));
});
