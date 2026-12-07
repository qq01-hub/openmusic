import test from 'node:test';
import assert from 'node:assert/strict';

type StorageMap = Map<string, string>;

function installDomStub() {
  const storage: StorageMap = new Map();
  const classes = new Set<string>();
  const globalRecord = globalThis as Record<string, unknown>;
  const prev = {
    localStorage: globalRecord.localStorage,
    document: globalRecord.document,
    window: globalRecord.window,
  };

  globalRecord.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => { storage.clear(); },
  };
  globalRecord.document = {
    documentElement: {
      classList: {
        toggle: (name: string, force?: boolean) => {
          const next = force === undefined ? !classes.has(name) : Boolean(force);
          if (next) classes.add(name);
          else classes.delete(name);
          return next;
        },
        contains: (name: string) => classes.has(name),
        add: (name: string) => { classes.add(name); },
        remove: (name: string) => { classes.delete(name); },
      },
    },
    querySelectorAll: () => [],
  };
  globalRecord.window = {
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
  };

  return {
    storage,
    classes,
    restore: () => {
      for (const [key, value] of Object.entries(prev)) {
        if (value === undefined) delete globalRecord[key];
        else globalRecord[key] = value;
      }
    },
  };
}

test('减弱玻璃透明开关持久化并与纯净模式、系统偏好自动联动', async () => {
  const env = installDomStub();
  try {
    const {
      REDUCED_GLASS_STORAGE_KEY,
      isEffectiveReducedGlass,
      syncLiquidGlassRootClasses,
      useGlassSettingsStore,
    } = await import('./glassSettingsStore');
    const { usePureModeStore } = await import('./pureModeStore');

    useGlassSettingsStore.getState().setReducedGlass(false);
    useGlassSettingsStore.getState().setSystemReducedGlass(false);
    usePureModeStore.getState().setEnabled(false);

    assert.equal(isEffectiveReducedGlass(), false);
    assert.equal(env.classes.has('om-glass-reduced'), false);

    // 手动开启「减弱玻璃透明」并持久化
    useGlassSettingsStore.getState().setReducedGlass(true);
    assert.equal(env.storage.get(REDUCED_GLASS_STORAGE_KEY), '1');
    assert.equal(isEffectiveReducedGlass(), true);
    assert.equal(env.classes.has('om-glass-reduced'), true);

    // 关闭手动开关后恢复液态玻璃
    useGlassSettingsStore.getState().setReducedGlass(false);
    assert.equal(env.storage.has(REDUCED_GLASS_STORAGE_KEY), false);
    assert.equal(isEffectiveReducedGlass(), false);
    assert.equal(env.classes.has('om-glass-reduced'), false);

    // 开启纯净模式自动联动减弱玻璃透明，不覆写用户手动偏好
    usePureModeStore.getState().setEnabled(true);
    syncLiquidGlassRootClasses();
    assert.equal(useGlassSettingsStore.getState().reducedGlass, false);
    assert.equal(isEffectiveReducedGlass(), true);
    assert.equal(env.classes.has('om-glass-reduced'), true);
    assert.equal(env.classes.has('om-pure-mode'), true);

    // 退出纯净模式自动恢复
    usePureModeStore.getState().setEnabled(false);
    syncLiquidGlassRootClasses();
    assert.equal(isEffectiveReducedGlass(), false);
    assert.equal(env.classes.has('om-glass-reduced'), false);

    // 系统 prefers-reduced-transparency 联动
    useGlassSettingsStore.getState().setSystemReducedGlass(true);
    assert.equal(isEffectiveReducedGlass(), true);
    assert.equal(env.classes.has('om-glass-reduced'), true);
    useGlassSettingsStore.getState().setSystemReducedGlass(false);
  } finally {
    env.restore();
  }
});

test('边缘凸透镜法向图：中心内容区严格零位移，四边法向严格朝内避免边沿透空', async () => {
  const { sampleBevelNormalChannel } = await import('../lib/liquidGlass');

  const W = 192;
  const H = 192;
  const R = 22;
  const B = 14;

  // 中心及内部大部分区域严格保持 128（0 位移，保证文字锐利无畸变）
  assert.deepEqual(sampleBevelNormalChannel(96, 96, W, H, R, B), { r: 128, g: 128 });
  assert.deepEqual(sampleBevelNormalChannel(40, 40, W, H, R, B), { r: 128, g: 128 });
  assert.deepEqual(sampleBevelNormalChannel(150, 150, W, H, R, B), { r: 128, g: 128 });

  // 左边缘 r > 128（向内向右采样），右边缘 r < 128（向内向左采样）
  const leftEdge = sampleBevelNormalChannel(2, 96, W, H, R, B);
  const rightEdge = sampleBevelNormalChannel(W - 3, 96, W, H, R, B);
  assert.ok(leftEdge.r > 180, `expected leftEdge.r > 180, got ${leftEdge.r}`);
  assert.equal(leftEdge.g, 128);
  assert.ok(rightEdge.r < 76, `expected rightEdge.r < 76, got ${rightEdge.r}`);
  assert.equal(rightEdge.g, 128);

  // 上边缘 g > 128（向内向下采样），下边缘 g < 128（向内向上采样）
  const topEdge = sampleBevelNormalChannel(96, 2, W, H, R, B);
  const bottomEdge = sampleBevelNormalChannel(96, H - 3, W, H, R, B);
  assert.equal(topEdge.r, 128);
  assert.ok(topEdge.g > 180, `expected topEdge.g > 180, got ${topEdge.g}`);
  assert.equal(bottomEdge.r, 128);
  assert.ok(bottomEdge.g < 76, `expected bottomEdge.g < 76, got ${bottomEdge.g}`);
});

test('连续绕边流光角度展开：跨过 ±180° 接缝不反向跳变一整圈', async () => {
  const { computeContinuousAngle } = await import('../lib/liquidGlass');
  const rect = { left: 100, top: 100, width: 100, height: 100 }; // center (150, 150)

  // 从左侧偏下（rawAngle ≈ 264°）逆时针微移到左侧偏上（rawAngle ≈ -84°）
  const step1 = computeContinuousAngle(100, 155, rect, null, 0);
  const step2 = computeContinuousAngle(100, 145, rect, step1.rawAngle, step1.turns);
  assert.ok(Math.abs(step2.angleDeg - step1.angleDeg) < 25, `expected continuous delta < 25deg, got ${step2.angleDeg - step1.angleDeg}`);
  assert.equal(step2.turns, 1);

  // 再顺时针跨回接缝时回到 0 圈
  const step3 = computeContinuousAngle(100, 155, rect, step2.rawAngle, step2.turns);
  assert.equal(step3.turns, 0);
  assert.ok(Math.abs(step3.angleDeg - step1.angleDeg) < 0.01);
});

test('橡胶阻尼弹性拉扯：位移平滑收敛于安全上限，拉伸保持体积守恒', async () => {
  const { computeElasticPull } = await import('../lib/liquidGlass');

  const rest = computeElasticPull(0, 0, 5.5, 0.085);
  assert.deepEqual(rest, { shiftX: 0, shiftY: 0, stretchX: 1, stretchY: 1 });

  // 横向大幅拖动时：shiftX 不越过 5.5px，横向拉长、纵向轻微收窄
  const pulledRight = computeElasticPull(200, 0, 5.5, 0.085);
  assert.ok(pulledRight.shiftX > 4.5 && pulledRight.shiftX < 5.5);
  assert.equal(pulledRight.shiftY, 0);
  assert.ok(pulledRight.stretchX > 1.05 && pulledRight.stretchX <= 1.09);
  assert.ok(pulledRight.stretchY < 0.99 && pulledRight.stretchY > 0.94);

  // 对称性：反向拖动位移反号、形变对称
  const pulledLeft = computeElasticPull(-200, 0, 5.5, 0.085);
  assert.equal(pulledLeft.shiftX, -pulledRight.shiftX);
  assert.equal(pulledLeft.stretchX, pulledRight.stretchX);
});
