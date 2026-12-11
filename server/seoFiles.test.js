import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applySeoToHtml,
  buildHreflangEntries,
  buildPublicSiteSeo,
  buildRobotsTxt,
  buildSitemapXml,
  sanitizeBaiduVerificationCode,
  sanitizeIndexNowKey,
  sanitizeVerificationCode,
} from './seoFiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_HTML = fs.readFileSync(path.join(__dirname, '..', 'client', 'index.html'), 'utf8');

test('preservePlaceholderWhenEmpty 在构建期保留 __SITE_ORIGIN__，服务端运行时注入绝对规范链与 JSON-LD', () => {
  const built = applySeoToHtml(TEMPLATE_HTML, {
    siteOrigin: '',
    baiduVerification: '',
    preservePlaceholderWhenEmpty: true,
  });
  assert.match(built, /href="__SITE_ORIGIN__\/"/);
  assert.match(built, /content="__SITE_ORIGIN__\/og-cover\.jpg"/);

  const seo = buildPublicSiteSeo({
    seoTitle: '一起听歌 - 免费在线多人同步听歌房 | OpenMusic 国内站',
    seoDescription: '国内高速直连的多人在线同步听歌平台。',
    seoKeywords: '一起听歌,国内听歌房,OpenMusic',
    seoCanonicalUrl: 'https://music.qqovo.cn',
    seoAlternateOrigin: 'https://qqovo.top',
    seoLocaleRole: 'china',
    seoBaiduVerification: '<meta name="baidu-site-verification" content="codeva-dom123" />',
    seoGoogleVerification: 'google-abc_123',
    seoBingVerification: 'BINGKEY456',
    seo360Verification: 'so360_789',
    seoSogouVerification: 'sogou_111',
    seoShenmaVerification: 'sm_222',
    seoBytedanceVerification: 'tt_333',
    seoYandexVerification: 'yx_444',
  });

  const rendered = applySeoToHtml(built, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/',
  });

  assert.doesNotMatch(rendered, /__SITE_ORIGIN__/);
  assert.match(rendered, /<title>一起听歌 - 免费在线多人同步听歌房 \| OpenMusic 国内站<\/title>/);
  assert.match(rendered, /<link rel="canonical" href="https:\/\/music\.qqovo\.cn\/" \/>/);
  assert.match(rendered, /<meta property="og:url" content="https:\/\/music\.qqovo\.cn\/" \/>/);
  assert.match(rendered, /<meta property="og:image" content="https:\/\/music\.qqovo\.cn\/og-cover\.jpg" \/>/);
  assert.match(rendered, /<meta name="twitter:image" content="https:\/\/music\.qqovo\.cn\/og-cover\.jpg" \/>/);
  assert.match(rendered, /<meta name="baidu-site-verification" content="codeva-dom123" \/>/);
  assert.match(rendered, /<meta name="google-site-verification" content="google-abc_123" \/>/);
  assert.match(rendered, /<meta name="msvalidate\.01" content="BINGKEY456" \/>/);
  assert.match(rendered, /<meta name="360-site-verification" content="so360_789" \/>/);
  assert.match(rendered, /<meta name="sogou_site_verification" content="sogou_111" \/>/);
  assert.match(rendered, /<meta name="shenma-site-verification" content="sm_222" \/>/);
  assert.match(rendered, /<meta name="bytedance-verification-code" content="tt_333" \/>/);
  assert.match(rendered, /<meta name="yandex-verification" content="yx_444" \/>/);
  assert.match(rendered, /<link rel="alternate" hreflang="zh-CN" href="https:\/\/music\.qqovo\.cn\/" \/>/);
  assert.match(rendered, /<link rel="alternate" hreflang="x-default" href="https:\/\/qqovo\.top\/" \/>/);

  const ldMatch = rendered.match(/<script type="application\/ld\+json" id="openmusic-json-ld">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'JSON-LD script should exist');
  const parsed = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(parsed['@graph']));
  const types = new Set(parsed['@graph'].map((n) => n['@type']));
  assert.deepEqual([...types].sort(), ['BreadcrumbList', 'FAQPage', 'Organization', 'WebApplication', 'WebSite']);
  const webapp = parsed['@graph'].find((n) => n['@type'] === 'WebApplication');
  assert.equal(webapp.url, 'https://music.qqovo.cn/');
  assert.equal(webapp.image, 'https://music.qqovo.cn/og-cover.jpg');

  // 幂等性校验：对已渲染 HTML 再次切路由渲染 /guide 与 /room/ABC123 不会重复标签
  const guideHtml = applySeoToHtml(rendered, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/guide',
  });
  assert.match(guideHtml, /<link rel="canonical" href="https:\/\/music\.qqovo\.cn\/guide" \/>/);
  assert.match(guideHtml, /<link rel="alternate" hreflang="zh-CN" href="https:\/\/music\.qqovo\.cn\/guide" \/>/);
  assert.match(guideHtml, /<link rel="alternate" hreflang="x-default" href="https:\/\/qqovo\.top\/guide" \/>/);
  assert.equal((guideHtml.match(/name="baidu-site-verification"/g) || []).length, 1);

  const roomHtml = applySeoToHtml(rendered, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/room/ABC123',
    noindex: true,
  });
  assert.match(roomHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.equal((roomHtml.match(/hreflang=/g) || []).length, 0);
});

test('双站 hreflang 严格对称且单站模式不输出多余标签', () => {
  const cnLinks = buildHreflangEntries('https://music.qqovo.cn', 'https://qqovo.top', 'china', '/download');
  const globalLinks = buildHreflangEntries('https://qqovo.top', 'https://music.qqovo.cn', 'global', '/download');
  assert.deepEqual(cnLinks, globalLinks);
  assert.equal(cnLinks.find((x) => x.hreflang === 'zh-CN')?.href, 'https://music.qqovo.cn/download');
  assert.equal(cnLinks.find((x) => x.hreflang === 'x-default')?.href, 'https://qqovo.top/download');
  assert.deepEqual(buildHreflangEntries('https://music.qqovo.cn', '', 'china', '/'), []);
  assert.deepEqual(buildHreflangEntries('https://music.qqovo.cn', 'https://qqovo.top', 'default', '/'), []);
});

test('robots.txt 与 sitemap.xml 包含公开路由、接口屏蔽与双向 xhtml:link', () => {
  const robots = buildRobotsTxt('https://music.qqovo.cn');
  assert.match(robots, /Disallow: \/api\//);
  assert.match(robots, /Disallow: \/socket\.io\//);
  assert.match(robots, /Sitemap: https:\/\/music\.qqovo\.cn\/sitemap\.xml/);

  const sitemap = buildSitemapXml('https://music.qqovo.cn', {
    lastmod: '2026-12-11',
    alternateOrigin: 'https://qqovo.top',
    localeRole: 'china',
  });
  assert.match(sitemap, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(sitemap, /<loc>https:\/\/music\.qqovo\.cn\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/music\.qqovo\.cn\/guide<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/music\.qqovo\.cn\/download<\/loc>/);
  assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/qqovo\.top\/guide" \/>/);
});

test('站长验证码与 IndexNow Key 严格消毒防止注入', () => {
  assert.equal(sanitizeBaiduVerificationCode('codeva-cQGe5HNpDq'), 'codeva-cQGe5HNpDq');
  assert.equal(sanitizeBaiduVerificationCode('"><script>alert(1)</script>'), '');
  assert.equal(sanitizeVerificationCode('<meta name="msvalidate.01" content="ABCD1234EFGH" />'), 'ABCD1234EFGH');
  assert.equal(sanitizeVerificationCode('bad value with spaces'), '');
  assert.equal(sanitizeIndexNowKey('a1b2c3d4e5f6g7h8'), 'a1b2c3d4e5f6g7h8');
  assert.equal(sanitizeIndexNowKey('short'), '');
  assert.equal(sanitizeIndexNowKey('../etc/passwd'), '');

  const xssHtml = applySeoToHtml(TEMPLATE_HTML, {
    seo: buildPublicSiteSeo({ seoTitle: '</script><script>alert(1)</script>' }),
    siteOrigin: 'https://music.qqovo.cn',
  });
  assert.doesNotMatch(xssHtml, /<script>alert\(1\)<\/script>/);
});
