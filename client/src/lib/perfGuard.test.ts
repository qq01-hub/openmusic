import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateFrameSampleDeltas,
  isSoftwareWebGlRenderer,
  resetPerfGuardCachesForTest,
  shouldCountLongTask,
} from './perfGuard';

test('shouldCountLongTask: ignores warmup, background, unfocused, and mild tasks', () => {
  assert.equal(shouldCountLongTask(2500, 180, false, true), false);
  assert.equal(shouldCountLongTask(9000, 180, true, true), false);
  assert.equal(shouldCountLongTask(9000, 180, false, false), false);
  assert.equal(shouldCountLongTask(9000, 95, false, true), false);
  assert.equal(shouldCountLongTask(9000, 130, false, true), true);
});

test('evaluateFrameSampleDeltas: distinguishes smooth 60fps, slow <21fps, and ignores tab-sleep spikes', () => {
  assert.equal(evaluateFrameSampleDeltas([16.6, 16.7, 16.5, 16.8, 16.6, 16.7]), 'healthy');
  assert.equal(evaluateFrameSampleDeltas([145, 150, 140, 160, 130]), 'slow');
  assert.equal(evaluateFrameSampleDeltas([52, 55, 49, 51, 50]), 'slow');
  // 切后台导致的单次 2500ms 跳变会被过滤，不应把正常 60fps 误判为卡顿
  assert.equal(evaluateFrameSampleDeltas([16.6, 16.8, 2500, 16.5, 16.7, 16.6]), 'healthy');
  // 样本不足时判为 inconclusive
  assert.equal(evaluateFrameSampleDeltas([140, 150, 160]), 'inconclusive');
});

test('isSoftwareWebGlRenderer: returns true when WebGL context is unavailable (--use-gl=disabled)', () => {
  const origDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => null,
    }),
  };
  try {
    resetPerfGuardCachesForTest();
    assert.equal(isSoftwareWebGlRenderer(), true);
  } finally {
    resetPerfGuardCachesForTest();
    if (origDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = origDocument;
    }
  }
});

test('isSoftwareWebGlRenderer: returns false for hardware GPU and true for SwiftShader', () => {
  const origDocument = (globalThis as { document?: unknown }).document;
  const mockDocWithRenderer = (vendor: string, renderer: string) => ({
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        RENDERER: 0x1F01,
        VENDOR: 0x1F00,
        getExtension: (name: string) => {
          if (name === 'WEBGL_debug_renderer_info') {
            return { UNMASKED_RENDERER_WEBGL: 0x9246, UNMASKED_VENDOR_WEBGL: 0x9245 };
          }
          if (name === 'WEBGL_lose_context') {
            return { loseContext: () => {} };
          }
          return null;
        },
        getParameter: (param: number) => (param === 0x9245 ? vendor : renderer),
      }),
    }),
  });

  try {
    (globalThis as { document?: unknown }).document = mockDocWithRenderer(
      'Google Inc. (Intel)',
      'ANGLE (Intel, Intel(R) Arc(TM) 130T GPU Direct3D11 vs_5_0 ps_5_0)',
    );
    resetPerfGuardCachesForTest();
    assert.equal(isSoftwareWebGlRenderer(), false);

    (globalThis as { document?: unknown }).document = mockDocWithRenderer(
      'Google Inc. (Google)',
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
    );
    resetPerfGuardCachesForTest();
    assert.equal(isSoftwareWebGlRenderer(), true);
  } finally {
    resetPerfGuardCachesForTest();
    if (origDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = origDocument;
    }
  }
});
