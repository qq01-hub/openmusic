import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPLE_CHAT_SPRINGS,
  computeSendBubbleOriginOffset,
  createAppleStreamLiftController,
  evaluateAppleSpring,
} from './appleChatMotion';

test('临界阻尼弹簧（dampingRatio=1.0）从正偏移单调收敛至 0 且无过冲', () => {
  let prev = 80;
  for (let ms = 16; ms <= 600; ms += 16) {
    const sample = evaluateAppleSpring(80, 0, ms / 1000, APPLE_CHAT_SPRINGS.streamLift);
    assert.ok(sample.value >= 0, `t=${ms}ms 不应过冲到负值，实际 ${sample.value}`);
    assert.ok(sample.value <= prev + 1e-6, `t=${ms}ms 应单调递减，prev=${prev} cur=${sample.value}`);
    prev = sample.value;
  }
  const end = evaluateAppleSpring(80, 0, 0.8, APPLE_CHAT_SPRINGS.streamLift);
  assert.equal(end.settled, true);
  assert.equal(end.value, 0);
});

test('动量发消息弹簧（dampingRatio=0.86 + 向上初速度）先快速升起再平滑稳定到 0', () => {
  const early = evaluateAppleSpring(20, -185, 0.05, APPLE_CHAT_SPRINGS.sendBubbleY);
  assert.ok(early.value < 20, '带向上初速度时 50ms 内应明显向上移动');
  const mid = evaluateAppleSpring(20, -185, 0.2, APPLE_CHAT_SPRINGS.sendBubbleY);
  assert.ok(Math.abs(mid.value) < 6, `200ms 时应已接近落位，实际 ${mid.value}`);
  const end = evaluateAppleSpring(20, -185, 0.7, APPLE_CHAT_SPRINGS.sendBubbleY);
  assert.equal(end.settled, true);
  assert.equal(end.value, 0);
});

test('消息流上托控制器支持连发无缝叠加与用户打断', () => {
  let currentMs = 0;
  let nextFrameId = 1;
  const queuedFrames = new Map<number, FrameRequestCallback>();
  const fakeEl = {
    style: { transform: '', willChange: '' },
  } as unknown as HTMLElement;

  const ctrl = createAppleStreamLiftController(() => fakeEl, {
    now: () => currentMs,
    scheduleFrame: (cb) => {
      const id = nextFrameId++;
      queuedFrames.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      queuedFrames.delete(id);
    },
  });

  ctrl.push(72);
  assert.match(fakeEl.style.transform, /translate3d\(0, 72\.00px, 0\)/);
  assert.equal(queuedFrames.size, 1);

  // 80ms 后连发第二条：应从当前屏幕实时偏移继续叠加，而非清零重置
  currentMs = 80;
  const midOffset = ctrl.getCurrentOffset();
  assert.ok(midOffset > 10 && midOffset < 72, `80ms 时实时偏移应在 (10, 72)，实际 ${midOffset}`);
  ctrl.push(72);
  const stackedOffset = ctrl.getCurrentOffset();
  assert.ok(Math.abs(stackedOffset - (midOffset + 72)) < 0.5, '连发应精准叠加实时位置');

  // 用户手动滚动立即打断
  ctrl.interrupt();
  assert.equal(ctrl.getCurrentOffset(), 0);
  assert.equal(fakeEl.style.transform, '');
  assert.equal(fakeEl.style.willChange, '');
  assert.equal(queuedFrames.size, 0);
});

test('computeSendBubbleOriginOffset 扣除列表流位移并限制在克制起飞区间内', () => {
  const now = Date.now();
  const origin = { top: 460, left: 20, right: 380, width: 360, height: 40, capturedAt: now };
  const rowAtBottom = { top: 380, bottom: 452, left: 12, right: 372, width: 360, height: 72 };
  const withScroll = computeSendBubbleOriginOffset(rowAtBottom, origin, 72);
  assert.ok(withScroll.fromY >= 12 && withScroll.fromY <= 52);
  assert.ok(withScroll.fromX <= -6 && withScroll.fromX >= -28);

  const rowNearTop = { top: 20, bottom: 92, left: 12, right: 372, width: 360, height: 72 };
  const withoutScroll = computeSendBubbleOriginOffset(rowNearTop, origin, 0);
  assert.equal(withoutScroll.fromY, 52, '空房/顶部行应夹紧最大飞跃距离，避免跨屏飞入');
});
