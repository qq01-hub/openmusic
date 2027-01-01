import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const dir = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(dir, '..', '..');

test('GradientText 不使用 max-w-fit，避免移动端浏览器在 inline-block 内把中文标题压成单字竖排', () => {
  const gradientSrc = readFileSync(path.join(dir, 'GradientText.tsx'), 'utf8');
  assert.doesNotMatch(
    gradientSrc,
    /\bmax-w-fit\b/,
    'GradientText 禁止使用 max-w-fit（旧版 Blink/U4/X5/WebKit 在缩排容器内会退化为 min-content 导致中文逐字换行）',
  );
  assert.match(
    gradientSrc,
    /inline-block max-w-full align-baseline/,
    'GradientText 默认无边框态应使用 inline-block max-w-full，避免 inline-flex + overflow-hidden 触发折行或行盒裁切',
  );
});

test('首页主标题具备确定宽度且副标语保留短语防逐字折行能力', () => {
  const homeSrc = readFileSync(path.join(srcRoot, 'pages', 'Home.tsx'), 'utf8');
  const titleMatch = homeSrc.match(/<h1[\s\S]*?data-home-hero-title[\s\S]*?<\/h1>/);
  assert.ok(titleMatch, '未找到首页 data-home-hero-title 主标题');
  const titleBlock = titleMatch[0];
  assert.match(titleBlock, /\bw-full\b/, '首页主标题 h1 应显式设置 w-full 提供确定布局宽度');
  assert.match(
    titleBlock,
    /data-home-hero-line[^>]*className="[^"]*\bbreak-keep\b[^"]*\bbreak-words\b[^"]*"[^>]*>\{siteSeo\.heroSubline\}/,
    '首页渐变副标语应同时设置 break-keep 与 break-words，防止中文逐字折行且兼容超长自定义文案',
  );
});
