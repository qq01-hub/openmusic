import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeVividCoverFactor,
  extractCoverBackdropTuningFromPixels,
  tuneCoverBackdrop,
} from './coverBackdrop';

function makeSolidPixels(size: number, r: number, g: number, b: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return data;
}

test('高饱和电光蓝（如《泡沫》）与高饱和霓虹红封面自动收敛彩度、压低亮度并增强暗角', () => {
  const cobaltBlue = extractCoverBackdropTuningFromPixels(makeSolidPixels(16, 18, 62, 224), 16);
  assert.ok(cobaltBlue);
  assert.ok((cobaltBlue.imgSaturate ?? 1) <= 0.65, `电光蓝去饱和不足: ${cobaltBlue.imgSaturate}`);
  assert.ok(cobaltBlue.imgBrightness <= 0.72, `电光蓝亮度压低不足: ${cobaltBlue.imgBrightness}`);
  assert.ok(cobaltBlue.coverOpacity <= 0.6, `电光蓝底图不透明度偏高: ${cobaltBlue.coverOpacity}`);
  assert.ok(cobaltBlue.vignetteMiddle >= 0.36, `电光蓝中段暗角不足: ${cobaltBlue.vignetteMiddle}`);
  assert.ok((cobaltBlue.glowOpacity ?? 1) <= 0.45, `电光蓝光晕强度偏高: ${cobaltBlue.glowOpacity}`);

  const neonRed = extractCoverBackdropTuningFromPixels(makeSolidPixels(16, 230, 24, 34), 16);
  assert.ok(neonRed);
  assert.ok((neonRed.imgSaturate ?? 1) <= 0.68, `霓虹红去饱和不足: ${neonRed.imgSaturate}`);
  assert.ok(neonRed.imgBrightness <= 0.72, `霓虹红亮度压低不足: ${neonRed.imgBrightness}`);
  assert.ok(neonRed.vignetteMiddle >= 0.36, `霓虹红中段暗角不足: ${neonRed.vignetteMiddle}`);
});

test('柔和电影感暗青蓝（如《说爱你》）保留通透氛围不误伤，纯白封面维持压暗保护', () => {
  const mutedTeal = extractCoverBackdropTuningFromPixels(makeSolidPixels(16, 32, 68, 96), 16);
  assert.ok(mutedTeal);
  assert.ok((mutedTeal.imgSaturate ?? 0) >= 1.15, `柔和封面不应被过度去饱和: ${mutedTeal.imgSaturate}`);
  assert.ok(mutedTeal.imgBrightness >= 0.98, `柔和封面不应被过度压暗: ${mutedTeal.imgBrightness}`);
  assert.ok(mutedTeal.coverOpacity >= 0.75, `柔和封面底图不透明度过低: ${mutedTeal.coverOpacity}`);
  assert.ok((mutedTeal.glowOpacity ?? 0) >= 0.95, `柔和封面光晕不应被削弱: ${mutedTeal.glowOpacity}`);

  const pureWhite = extractCoverBackdropTuningFromPixels(makeSolidPixels(16, 246, 246, 246), 16);
  assert.ok(pureWhite);
  assert.ok(pureWhite.imgBrightness <= 0.62, `纯白封面压暗不足: ${pureWhite.imgBrightness}`);
  assert.ok(pureWhite.coverOpacity <= 0.55, `纯白封面不透明度偏高: ${pureWhite.coverOpacity}`);
  assert.ok(pureWhite.vignetteMiddle >= 0.38, `纯白封面中段暗角不足: ${pureWhite.vignetteMiddle}`);

  assert.equal(computeVividCoverFactor(0.06, 0.08), 0);
  assert.equal(computeVividCoverFactor(0.24, 0.26), 1);
  const lowLumHighVivid = tuneCoverBackdrop(0.22, 1);
  assert.ok((lowLumHighVivid.imgSaturate ?? 1) < 0.65);
});
