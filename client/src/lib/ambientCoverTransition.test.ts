import assert from 'node:assert/strict';
import test from 'node:test';
import type { CoverBackdropTuning } from './coverBackdrop';
import {
  commitReadyAmbientCover,
  createInitialAmbientCoverState,
  finishAmbientCoverEmptyFade,
  finishAmbientCoverTransition,
  revealIncomingAmbientCover,
  startAmbientCoverEmptyFade,
  type AmbientCoverLayerSnapshot,
} from './ambientCoverTransition';

function makeTuning(accentHex: string, primaryGlowRgb: string): CoverBackdropTuning {
  return {
    coverOpacity: 0.78,
    vignetteTop: 0.22,
    vignetteMiddle: 0.12,
    vignetteBottom: 0.4,
    imgBrightness: 1.05,
    accentHex,
    primaryGlowRgb,
    secondaryGlowRgb: '64 72 88',
    surfaceTintRgb: '20 22 28',
  };
}

function makeSnapshot(id: number, name: string, accentHex = '#ff4d55'): AmbientCoverLayerSnapshot {
  return {
    id,
    coverUrl: `https://cdn.example.com/${name}.jpg`,
    resourceUrl: `blob:https://openmusic.local/${name}`,
    tuning: makeTuning(accentHex, `${id * 20} 96 140`),
  };
}

test('首首封面渐入并晋升为托底 base 层，保留同一快照 id', () => {
  const s0 = createInitialAmbientCoverState();
  const coverA = makeSnapshot(1, 'song-a', '#e86f51');

  const s1 = commitReadyAmbientCover(s0, coverA);
  assert.equal(s1.base, null);
  assert.equal(s1.incoming?.id, 1);
  assert.equal(s1.incomingVisible, false);

  const s2 = revealIncomingAmbientCover(s1, 1);
  assert.equal(s2.incomingVisible, true);

  const s3 = finishAmbientCoverTransition(s2, 1);
  assert.equal(s3.base?.id, 1);
  assert.equal(s3.incoming, null);
  assert.equal(s3.incomingVisible, false);
});

test('切歌 A → B 全程保留 A 托底，杜绝出现无底图闪黑空档', () => {
  const coverA = makeSnapshot(1, 'song-a', '#e86f51');
  const coverB = makeSnapshot(2, 'song-b', '#38bdf8');

  let state = createInitialAmbientCoverState();
  state = finishAmbientCoverTransition(revealIncomingAmbientCover(commitReadyAmbientCover(state, coverA), 1), 1);

  const staged = commitReadyAmbientCover(state, coverB);
  assert.equal(staged.base?.id, 1, '新图就绪入场时旧图仍必须满不透明托底');
  assert.equal(staged.incoming?.id, 2);
  assert.equal(staged.incomingVisible, false);

  const fading = revealIncomingAmbientCover(staged, 2);
  assert.equal(fading.base?.id, 1, '淡入过程中旧图不可提前移除');
  assert.equal(fading.incoming?.id, 2);
  assert.equal(fading.incomingVisible, true);

  const settled = finishAmbientCoverTransition(fading, 2);
  assert.equal(settled.base?.id, 2);
  assert.equal(settled.incoming, null);
});

test('连续快速切歌 A → B → C：按 B 是否已显现选择最优托底层且忽略过期回调', () => {
  const coverA = makeSnapshot(1, 'song-a');
  const coverB = makeSnapshot(2, 'song-b');
  const coverC = makeSnapshot(3, 'song-c');

  const baseA = finishAmbientCoverTransition(
    revealIncomingAmbientCover(commitReadyAmbientCover(createInitialAmbientCoverState(), coverA), 1),
    1,
  );

  // 场景 1：B 尚未开始显现（incomingVisible === false），C 直接接替 incoming，仍保持 A 托底
  const bHidden = commitReadyAmbientCover(baseA, coverB);
  const cReplacedHidden = commitReadyAmbientCover(bHidden, coverC);
  assert.equal(cReplacedHidden.base?.id, 1);
  assert.equal(cReplacedHidden.incoming?.id, 3);
  assert.equal(cReplacedHidden.incomingVisible, false);

  // 过期 id=2 的 reveal/finish 不得影响当前 id=3 的过渡
  assert.equal(revealIncomingAmbientCover(cReplacedHidden, 2), cReplacedHidden);
  assert.equal(finishAmbientCoverTransition(cReplacedHidden, 2), cReplacedHidden);

  // 场景 2：B 已在屏幕淡入（incomingVisible === true），C 入场时晋升 B 为托底层
  const bVisible = revealIncomingAmbientCover(bHidden, 2);
  const cOverVisibleB = commitReadyAmbientCover(bVisible, coverC);
  assert.equal(cOverVisibleB.base?.id, 2);
  assert.equal(cOverVisibleB.incoming?.id, 3);
  assert.equal(cOverVisibleB.incomingVisible, false);
});

test('同封面晚到调色板仅就地更新 tuning，不触发重复淡入', () => {
  const coverA = makeSnapshot(1, 'song-a', '#ff4d55');
  const updatedA: AmbientCoverLayerSnapshot = {
    ...coverA,
    id: 99,
    tuning: makeTuning('#22c55e', '48 180 96'),
  };

  // incoming 阶段晚到调色板（即使预烘焙 resourceUrl 变化也必须原位更新，不得产生重复 id 或重置可见性）
  const updatedAWithNewPlate: AmbientCoverLayerSnapshot = {
    ...updatedA,
    id: 1,
    resourceUrl: 'data:image/jpeg;base64,baked-late-plate',
  };
  const incomingState = revealIncomingAmbientCover(commitReadyAmbientCover(createInitialAmbientCoverState(), coverA), 1);
  const updatedIncoming = commitReadyAmbientCover(incomingState, updatedAWithNewPlate);
  assert.equal(updatedIncoming.base, null, '不得把同封面旧层错误晋升为 base 产生重复 key');
  assert.equal(updatedIncoming.incoming?.id, 1, '保留原快照 id 避免 DOM 重建');
  assert.equal(updatedIncoming.incomingVisible, true);
  assert.equal(updatedIncoming.incoming?.resourceUrl, 'data:image/jpeg;base64,baked-late-plate');
  assert.equal(updatedIncoming.incoming?.tuning.accentHex, '#22c55e');

  // base 阶段晚到调色板
  const baseState = finishAmbientCoverTransition(incomingState, 1);
  const updatedBase = commitReadyAmbientCover(baseState, updatedAWithNewPlate);
  assert.equal(updatedBase.base?.id, 1);
  assert.equal(updatedBase.incoming, null);
  assert.equal(updatedBase.base?.resourceUrl, 'data:image/jpeg;base64,baked-late-plate');
  assert.equal(updatedBase.base?.tuning.accentHex, '#22c55e');
});

test('空队列柔隐收场可被新歌无缝打断，无新歌则完整清理', () => {
  const coverA = makeSnapshot(1, 'song-a');
  const coverB = makeSnapshot(2, 'song-b');

  const baseA = finishAmbientCoverTransition(
    revealIncomingAmbientCover(commitReadyAmbientCover(createInitialAmbientCoverState(), coverA), 1),
    1,
  );

  // 进入空队列柔隐阶段
  const fadingOut = startAmbientCoverEmptyFade(baseA);
  assert.equal(fadingOut.emptyFading, true);
  assert.equal(fadingOut.base?.id, 1);

  // 若期间切入新歌，立即取消空隐并从旧封面无缝过渡到新封面
  const resumed = commitReadyAmbientCover(fadingOut, coverB);
  assert.equal(resumed.emptyFading, false);
  assert.equal(resumed.base?.id, 1);
  assert.equal(resumed.incoming?.id, 2);

  // 若无新歌则收场清空
  const cleared = finishAmbientCoverEmptyFade(fadingOut);
  assert.deepEqual(cleared, createInitialAmbientCoverState());

  // 若仅存在尚未显现的 incoming，空隐直接归零不留悬空标志
  const hiddenIncomingOnly = commitReadyAmbientCover(createInitialAmbientCoverState(), coverA);
  assert.deepEqual(startAmbientCoverEmptyFade(hiddenIncomingOnly), createInitialAmbientCoverState());
});
