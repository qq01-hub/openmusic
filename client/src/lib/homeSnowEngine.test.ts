import assert from 'node:assert/strict';
import test from 'node:test';
import { applySiteFeatures, useSiteFeaturesStore } from '../stores/siteFeaturesStore';
import {
  AGY_DARK_FROST_PALETTE,
  AGY_DARK_SNOW_PALETTE,
  computeAgySnowLayout,
  computeFlakeAlpha,
  createAgySnowSimulation,
  renderAgyFrostOverlay,
} from './homeSnowEngine';

function createMockCanvasContext() {
  const calls: {
    arcs: Array<{ x: number; y: number; r: number; alpha: number }>;
    fillRects: number;
    strokes: number;
    fills: number;
    clears: number;
  } = {
    arcs: [],
    fillRects: 0,
    strokes: 0,
    fills: 0,
    clears: 0,
  };

  let lastArc: { x: number; y: number; r: number } | null = null;
  const grad = { addColorStop: () => {} } as unknown as CanvasGradient;

  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    clearRect: () => {
      calls.clears += 1;
    },
    beginPath: () => {
      lastArc = null;
    },
    arc: (x: number, y: number, r: number) => {
      lastArc = { x, y, r };
    },
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    fill: () => {
      calls.fills += 1;
      if (lastArc) {
        calls.arcs.push({ ...lastArc, alpha: ctx.globalAlpha });
        lastArc = null;
      }
    },
    stroke: () => {
      calls.strokes += 1;
    },
    fillRect: () => {
      calls.fillRects += 1;
    },
    save: () => {},
    restore: () => {},
    translate: () => {},
    scale: () => {},
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
  } as unknown as CanvasRenderingContext2D;

  return { ctx, calls };
}

test('computeAgySnowLayout 对齐 AGY 控制台 96px 飘雪区与顶栏实际留白', () => {
  const consoleLayout = computeAgySnowLayout(768, 38, 'console');
  assert.equal(consoleLayout.overhangX, 16);
  assert.equal(consoleLayout.canvasWidth, 800);
  assert.equal(consoleLayout.fallHeight, 96);
  assert.equal(consoleLayout.canvasHeight, 124);
  assert.equal(consoleLayout.offsetLeft, -16);
  assert.equal(consoleLayout.offsetTop, -96);
  assert.equal(consoleLayout.surface.x, 16);
  assert.equal(consoleLayout.surface.y, 96);
  assert.equal(consoleLayout.surface.w, 768);
  assert.equal(consoleLayout.topFade, 22);

  const headerLayout = computeAgySnowLayout(1232, 32, 'header', 24);
  assert.equal(headerLayout.fallHeight, 24);
  assert.equal(headerLayout.canvasHeight, 52);
  assert.equal(headerLayout.offsetTop, -24);
  assert.ok(headerLayout.topFade <= 8, `顶栏留白较矮时 topFade 应同步缩短，实际 ${headerLayout.topFade}`);
});

test('computeFlakeAlpha 与 stepAndDraw 保证整个容器宽度内飘雪全部清晰可见', () => {
  const sim = createAgySnowSimulation('console', 5);
  sim.resize(768, 38, { flakeCount: 34 });

  // 回归验证：容器左、中、右各处雪点都必须正常可见，不得被错误淡出归零
  for (const x of [60, 220, 400, 580, 740]) {
    const a = computeFlakeAlpha({ a: 0.7, y: 50 }, sim.layout, 1);
    assert.ok(a > 0.65, `x=${x} 处的雪点透明度应接近原始值，实际 ${a}`);
  }
  // 越过顶沿下方 22px 后平滑淡出归零
  assert.equal(computeFlakeAlpha({ a: 0.7, y: sim.layout.surface.y + 24 }, sim.layout, 1), 0);

  const { ctx, calls } = createMockCanvasContext();
  sim.stepAndDraw(ctx, 0, 0, AGY_DARK_SNOW_PALETTE, 1);

  assert.ok(calls.arcs.length >= 20, `首帧应立刻绘出大量可见飘雪点，实际仅绘出 ${calls.arcs.length} 个`);
  const leftFlakes = calls.arcs.filter((p) => p.x < 300);
  const midFlakes = calls.arcs.filter((p) => p.x >= 300 && p.x <= 500);
  const rightFlakes = calls.arcs.filter((p) => p.x > 500);
  assert.ok(leftFlakes.length > 0 && midFlakes.length > 0 && rightFlakes.length > 0, '飘雪应均匀分布在输入框正上方左中右全宽');
});

test('AGY 飘雪落到顶沿积雪线时触发高斯增厚且不超过上限，并支持吹雪粒子', () => {
  const sim = createAgySnowSimulation('console', 7);
  sim.resize(720, 36, { flakeCount: 1 });

  const midCol = 360;
  const initialH = sim.heights[midCol];
  assert.ok(initialH > 0.2 && initialH < 4, `初始波浪积雪应在合理范围，实际 ${initialH}`);
  assert.equal(sim.heights[0], 0, '最左侧端头积雪应归零贴合圆角');

  const flake = sim.flakes[0];
  const surfaceY = sim.layout.surface.y + sim.arcDrops[midCol] - initialH;
  flake.x = sim.layout.surface.x + midCol;
  flake.y = surfaceY - 1;
  flake.vy = 100;
  flake.r = 1.5;

  const { ctx } = createMockCanvasContext();
  sim.stepAndDraw(ctx, 0.1, 0.04, AGY_DARK_SNOW_PALETTE, 1);

  assert.ok(sim.heights[midCol] > initialH, '雪点触及积雪线后应平滑增厚');
  assert.ok(sim.heights[midCol] <= sim.layout.maxHeight + 0.001, '积雪不得突破 AGY 5.5px 上限');
  assert.ok(flake.y < 0, '雪点沉积后应从顶部重生');

  sim.puff(8, 0.75);
  assert.equal(sim.hasActivePuffs(), true);
  assert.equal(sim.puffs.length, 8);
  assert.ok(sim.heights[midCol] < initialH + 0.5, '吹雪后积雪应按比例轻柔回落');

  for (let i = 0; i < 40; i += 1) {
    sim.stepAndDraw(ctx, 0.2 + i * 0.04, 0.04, AGY_DARK_SNOW_PALETTE, 1);
  }
  assert.equal(sim.hasActivePuffs(), false, '吹雪粒子生命周期结束后应全部清空');
});

test('renderAgyFrostOverlay 正常绘制右上与左下角冰霜霜粉、冰晶蕨枝与边线', () => {
  const { ctx, calls } = createMockCanvasContext();
  renderAgyFrostOverlay({
    ctx,
    width: 768,
    height: 76,
    grow: 1,
    topRightRadius: 38,
    bottomLeftRadius: 38,
    variant: 'console',
    palette: AGY_DARK_FROST_PALETTE,
  });

  assert.equal(calls.clears, 1);
  assert.ok(calls.fillRects > 200, `应绘制细腻霜粉点阵，实际 fillRects=${calls.fillRects}`);
  assert.ok(calls.strokes > 40, `应绘制递归冰晶蕨枝与高光边线，实际 strokes=${calls.strokes}`);
});

test('首页下雪开关默认关闭，仅在服务端下发开启后才启用', () => {
  assert.equal(useSiteFeaturesStore.getState().homeSnowThemeEnabled, false);

  applySiteFeatures({ homeSnowThemeEnabled: true });
  assert.equal(useSiteFeaturesStore.getState().homeSnowThemeEnabled, true);

  applySiteFeatures({ homeSnowThemeEnabled: false });
  assert.equal(useSiteFeaturesStore.getState().homeSnowThemeEnabled, false);
});

test('disturbAt 复刻 AGY 鼠标触碰反馈：轻托附近飘雪并在积雪触碰处局部扬起雪尘', () => {
  const sim = createAgySnowSimulation('console', 11);
  sim.resize(720, 36, { flakeCount: 6 });

  // 1. 飘雪区轻拂：附近雪点获得向上托举与水平微风，远离的雪点不受影响
  const nearFlake = sim.flakes[0];
  nearFlake.x = 260;
  nearFlake.y = 44;
  nearFlake.vx = 0;
  nearFlake.vyOffset = 0;

  const farFlake = sim.flakes[1];
  farFlake.x = 620;
  farFlake.y = 44;
  farFlake.vx = 0;
  farFlake.vyOffset = 0;

  sim.disturbAt(250, 46, 18, -4, { allowRidgePuff: false });
  assert.ok(nearFlake.vyOffset < 0, `附近雪点应受鼠标轻托微微飘起，实际 vyOffset=${nearFlake.vyOffset}`);
  assert.ok(nearFlake.vx > 0, `附近雪点应顺鼠标滑动方向偏飘，实际 vx=${nearFlake.vx}`);
  assert.equal(farFlake.vx, 0, '远离鼠标的雪点不应受扰动');
  assert.equal(sim.hasActiveMotion(), true);

  // 2. 触碰顶沿积雪线：在触碰处局部扬起 AGY 雪尘粒子并柔和抹浅，保留底雪且不影响远处积雪
  const touchCol = 360;
  const farCol = 140;
  const beforeTouchH = sim.heights[touchCol];
  const beforeFarH = sim.heights[farCol];
  const surfaceY = sim.layout.surface.y + sim.arcDrops[touchCol] - beforeTouchH;

  const puffed = sim.disturbAt(sim.layout.surface.x + touchCol, surfaceY, 16, -2, { allowRidgePuff: true });
  assert.equal(puffed, true);
  assert.ok(sim.puffs.length >= 2, '触碰积雪线应扬起 AGY 雪尘粒子');
  assert.ok(sim.puffs.every((p) => p.vy < 0 && Math.abs(p.x - (sim.layout.surface.x + touchCol)) <= 16));
  assert.ok(sim.heights[touchCol] < beforeTouchH && sim.heights[touchCol] > 0, '触碰处积雪应局部轻微抹浅但保留底雪');
  assert.equal(sim.heights[farCol], beforeFarH, '远处积雪应保持不变');

  // 3. 高频连续滑动受粒子上限保护，随后在步进中自然消散并恢复平稳
  for (let i = 0; i < 40; i += 1) {
    sim.disturbAt(sim.layout.surface.x + touchCol, surfaceY, 20, 0, { allowRidgePuff: true });
  }
  assert.ok(sim.puffs.length <= 56, `活跃雪尘粒子不得超出上限，实际 ${sim.puffs.length}`);

  const { ctx } = createMockCanvasContext();
  for (let i = 0; i < 45; i += 1) {
    sim.stepAndDraw(ctx, i * 0.04, 0.04, AGY_DARK_SNOW_PALETTE, 1);
  }
  assert.equal(sim.hasActivePuffs(), false);
  assert.equal(sim.hasActiveMotion(), false);
});
