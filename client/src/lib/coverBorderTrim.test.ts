import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canUseAnonymousCorsForCover,
  detectWhiteCoverBorders,
  isListScrollActive,
  markListScrollActive,
  normalizeCoverTrimCacheKey,
} from './coverBorderTrim';

function makeImage(
  size: number,
  pixelAt: (x: number, y: number) => [number, number, number, number],
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixelAt(x, y);
      const idx = (y * size + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
    }
  }
  return buf;
}

test('检测《愿与愁》同类左右硬编码纯白竖条并生成对称方形裁切', () => {
  const size = 96;
  // 模拟 2000px 原图左右各 46px 纯白竖条（96px 下约左右各 2 列纯白，中间为暗金人物画面）
  const rgba = makeImage(size, (x) => (
    x < 2 || x >= size - 2
      ? [255, 255, 255, 255]
      : [72, 54, 42, 255]
  ));
  const trim = detectWhiteCoverBorders(rgba, size, size);
  assert.ok(trim, '应识别出左右白边');
  assert.equal(trim.axis, 'pillarbox');
  assert.ok(trim.insetRatio >= 0.03 && trim.insetRatio <= 0.05, `期望约 3.4% 裁切，实际 ${trim.insetRatio}`);
  assert.match(trim.objectViewBox, /^inset\(\d+(?:\.\d+)?%\)$/);
});

test('检测上下纯白横条（letterbox）封面', () => {
  const size = 96;
  const rgba = makeImage(size, (_x, y) => (
    y < 4 || y >= size - 4
      ? [252, 252, 252, 255]
      : [45, 82, 120, 255]
  ));
  const trim = detectWhiteCoverBorders(rgba, size, size);
  assert.ok(trim);
  assert.equal(trim.axis, 'letterbox');
  assert.ok(trim.insetRatio > 0.05 && trim.insetRatio < 0.07);
});

test('防误判：四边全白极简封面、白框拍立得、仅单侧白墙与柔和亮色雾气封面一律不裁切', () => {
  const size = 96;
  // 1. 四边全白极简专辑封面
  const allWhite = makeImage(size, (x, y) => (
    x > 25 && x < 70 && y > 25 && y < 70
      ? [40, 40, 40, 255]
      : [255, 255, 255, 255]
  ));
  assert.equal(detectWhiteCoverBorders(allWhite, size, size), null);

  // 2. 四边均匀 3px 拍立得白框
  const polaroid = makeImage(size, (x, y) => (
    x < 3 || x >= size - 3 || y < 3 || y >= size - 3
      ? [255, 255, 255, 255]
      : [90, 70, 60, 255]
  ));
  assert.equal(detectWhiteCoverBorders(polaroid, size, size), null);

  // 3. 仅左侧靠白墙，右侧暗色
  const leftOnly = makeImage(size, (x) => (
    x < 3 ? [255, 255, 255, 255] : [60, 65, 80, 255]
  ));
  assert.equal(detectWhiteCoverBorders(leftOnly, size, size), null);

  // 4. 柔和白雾渐变封面（无清晰边缘台阶）
  const softFog = makeImage(size, (x) => {
    const dist = Math.min(x, size - 1 - x);
    const v = Math.max(225, 252 - dist * 4);
    return [v, v, v, 255];
  });
  assert.equal(detectWhiteCoverBorders(softFog, size, size), null);
});

test('CORS 白名单仅放行同源及已知支持 ACAO 的网易云/酷狗域名，不误加到 QQ 音乐直链', () => {
  assert.equal(canUseAnonymousCorsForCover('/api/media-proxy?url=abc'), true);
  assert.equal(canUseAnonymousCorsForCover('https://p1.music.126.net/abc/123.jpg'), true);
  assert.equal(canUseAnonymousCorsForCover('https://imge.kugou.com/stdmusic/150/a.jpg'), true);
  assert.equal(canUseAnonymousCorsForCover('https://y.gtimg.cn/music/photo_new/T002R300x300M000abc.jpg'), false);
  assert.equal(canUseAnonymousCorsForCover('https://p3-luna.douyinpic.com/img/abc.jpg'), false);
  assert.equal(canUseAnonymousCorsForCover('data:image/svg+xml,abc'), false);

  assert.equal(
    normalizeCoverTrimCacheKey('/api/media-proxy?url=https%3A%2F%2Fa.jpg&sig=111&ts=222&nonce=333'),
    normalizeCoverTrimCacheKey('/api/media-proxy?url=https%3A%2F%2Fa.jpg&sig=999&ts=888&nonce=777'),
  );
});

test('滚动繁忙窗口标记在有效期内返回 true，过期后恢复 false', () => {
  const baseNow = performance.now();
  markListScrollActive(200);
  assert.equal(isListScrollActive(baseNow + 50), true);
  assert.equal(isListScrollActive(baseNow + 500), false);
});
