import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applySeoToHtml,
  buildHreflangEntries,
  buildHttpLinkHeader,
  buildLlmsTxt,
  buildPublicSiteSeo,
  buildRobotsTxt,
  buildSitemapXml,
  sanitizeBaiduPushToken,
  sanitizeBaiduVerificationCode,
  sanitizeIndexNowKey,
  sanitizeVerificationCode,
} from './seoFiles.js';
import { getSnapshotChangelogReleases, parseGithubReleaseBody } from './changelogService.js';
import { isAccountPublicPath } from './accountAccess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_HTML = fs.readFileSync(path.join(__dirname, '..', 'client', 'index.html'), 'utf8');

test('preservePlaceholderWhenEmpty 在构建期保留 __SITE_ORIGIN__ 与 SSR 状态占位符，运行时全量注入', () => {
  const built = applySeoToHtml(TEMPLATE_HTML, {
    siteOrigin: '',
    baiduVerification: '',
    preservePlaceholderWhenEmpty: true,
  });
  assert.match(built, /href="__SITE_ORIGIN__\/"/);
  assert.match(built, /content="__SITE_ORIGIN__\/og-cover\.jpg"/);
  assert.match(built, /<!-- __SEO_SSR_STATE__ -->/);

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
    seoBytedanceVerification: '714J9ekaIyNCYbz/ERq/',
    seoYandexVerification: 'yx_444',
    seoBaiduPushToken: 'secret-token-must-never-leak',
  });

  const rendered = applySeoToHtml(built, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/',
    setupRequired: false,
    appVersion: 'v3.7.60',
    builtAt: '2026-12-11T12:00:00.000Z',
    releaseNotes: ['新功能｜新增更新日志页'],
  });

  assert.doesNotMatch(rendered, /__SITE_ORIGIN__/);
  assert.doesNotMatch(rendered, /secret-token-must-never-leak/);
  assert.match(rendered, /<html lang="zh-CN">/);
  assert.match(rendered, /<title>一起听歌 - 免费在线多人同步听歌房 \| OpenMusic 国内站<\/title>/);
  assert.match(rendered, /<link rel="canonical" href="https:\/\/music\.qqovo\.cn\/" \/>/);
  assert.match(rendered, /<meta property="og:url" content="https:\/\/music\.qqovo\.cn\/" \/>/);
  assert.match(rendered, /<meta property="og:image" content="https:\/\/music\.qqovo\.cn\/og-cover\.jpg" \/>/);
  assert.match(rendered, /<meta property="og:image:height" content="636" \/>/);
  assert.match(rendered, /<meta name="twitter:image" content="https:\/\/music\.qqovo\.cn\/og-cover\.jpg" \/>/);
  assert.match(rendered, /<meta name="applicable-device" content="pc,mobile" \/>/);
  assert.match(rendered, /<meta name="baidu-site-verification" content="codeva-dom123" \/>/);
  assert.match(rendered, /<meta name="google-site-verification" content="google-abc_123" \/>/);
  assert.match(rendered, /<meta name="msvalidate\.01" content="BINGKEY456" \/>/);
  assert.match(rendered, /<meta name="360-site-verification" content="so360_789" \/>/);
  assert.match(rendered, /<meta name="sogou_site_verification" content="sogou_111" \/>/);
  assert.match(rendered, /<meta name="shenma-site-verification" content="sm_222" \/>/);
  assert.match(rendered, /<meta name="bytedance-verification-code" content="714J9ekaIyNCYbz\/ERq\/" \/>/);
  assert.match(rendered, /<meta name="yandex-verification" content="yx_444" \/>/);
  assert.match(rendered, /<link rel="alternate" hreflang="zh-CN" href="https:\/\/music\.qqovo\.cn\/" \/>/);
  assert.match(rendered, /<link rel="alternate" hreflang="x-default" href="https:\/\/qqovo\.top\/" \/>/);

  // SSR 状态安全内嵌
  const ssrMatch = rendered.match(/<script type="application\/json" id="openmusic-ssr-state">([\s\S]*?)<\/script>/);
  assert.ok(ssrMatch, 'SSR state script should exist');
  const ssrState = JSON.parse(ssrMatch[1]);
  assert.equal(ssrState.setupRequired, false);
  assert.equal(ssrState.appVersion, 'v3.7.60');
  assert.equal(ssrState.seo.localeRole, 'china');
  assert.equal(ssrState.seo.alternateOrigin, 'https://qqovo.top');
  assert.equal(ssrState.seo.seoBaiduPushToken, undefined);

  // 首页 JSON-LD 完整图谱（4 条首页可见 FAQ 严格一致）
  const ldMatch = rendered.match(/<script type="application\/ld\+json" id="openmusic-json-ld">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'JSON-LD script should exist');
  const parsed = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(parsed['@graph']));
  const types = new Set(parsed['@graph'].map((n) => n['@type']));
  assert.deepEqual([...types].sort(), ['BreadcrumbList', 'FAQPage', 'Organization', 'WebApplication', 'WebSite']);
  const webapp = parsed['@graph'].find((n) => n['@type'] === 'WebApplication');
  assert.equal(webapp.url, 'https://music.qqovo.cn/');
  assert.equal(webapp.image, 'https://music.qqovo.cn/og-cover.jpg');
  assert.equal(webapp.softwareVersion, 'v3.7.60');
  assert.equal(webapp.isAccessibleForFree, true);
  const homeFaq = parsed['@graph'].find((n) => n['@type'] === 'FAQPage');
  assert.equal(homeFaq.mainEntity.length, 4);

  // 路由分流：/guide 输出 HowTo + 8 FAQ + 专属正文
  const guideHtml = applySeoToHtml(rendered, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/guide',
    appVersion: 'v3.7.60',
  });
  assert.match(guideHtml, /<link rel="canonical" href="https:\/\/music\.qqovo\.cn\/guide" \/>/);
  assert.match(guideHtml, /<link rel="alternate" hreflang="zh-CN" href="https:\/\/music\.qqovo\.cn\/guide" \/>/);
  assert.match(guideHtml, /<link rel="alternate" hreflang="x-default" href="https:\/\/qqovo\.top\/guide" \/>/);
  assert.equal((guideHtml.match(/name="baidu-site-verification"/g) || []).length, 1);
  assert.match(guideHtml, /OpenMusic 一起听歌使用指南与常见问题/);
  const guideLd = JSON.parse(guideHtml.match(/<script type="application\/ld\+json" id="openmusic-json-ld">([\s\S]*?)<\/script>/)[1]);
  const guideTypes = new Set(guideLd['@graph'].map((n) => n['@type']));
  assert.ok(guideTypes.has('HowTo'));
  assert.equal(guideLd['@graph'].find((n) => n['@type'] === 'FAQPage').mainEntity.length, 8);

  // 路由分流：/download 输出双端 SoftwareApplication + 4 FAQ + 对比表
  const downloadHtml = applySeoToHtml(rendered, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/download',
    appVersion: 'v3.7.60',
  });
  assert.match(downloadHtml, /OpenMusic 客户端下载与多端同步说明/);
  const downloadLd = JSON.parse(downloadHtml.match(/<script type="application\/ld\+json" id="openmusic-json-ld">([\s\S]*?)<\/script>/)[1]);
  const softwareApps = downloadLd['@graph'].filter((n) => n['@type'] === 'SoftwareApplication');
  assert.equal(softwareApps.length, 2);
  assert.equal(downloadLd['@graph'].find((n) => n['@type'] === 'FAQPage').mainEntity.length, 4);

  // 路由分流：/changelog 输出 CollectionPage + 真实 GitHub 版本记录
  const changelogHtml = applySeoToHtml(rendered, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/changelog',
    appVersion: 'v3.7.60',
    builtAt: '2026-12-11T12:00:00.000Z',
    changelogReleases: [
      { version: 'v3.7.60', date: '2026-12-11', url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.60', items: ['新增更新日志页'] },
    ],
  });
  assert.match(changelogHtml, /<link rel="canonical" href="https:\/\/music\.qqovo\.cn\/changelog" \/>/);
  assert.match(changelogHtml, /OpenMusic 更新日志与版本动态/);
  assert.match(changelogHtml, /v3\.7\.60/);
  const changelogSsr = JSON.parse(changelogHtml.match(/<script type="application\/json" id="openmusic-ssr-state">([\s\S]*?)<\/script>/)[1]);
  assert.equal(changelogSsr.changelogReleases.length, 1);
  assert.equal(changelogSsr.changelogReleases[0].version, 'v3.7.60');
  const changelogLd = JSON.parse(changelogHtml.match(/<script type="application\/ld\+json" id="openmusic-json-ld">([\s\S]*?)<\/script>/)[1]);
  assert.ok(changelogLd['@graph'].some((n) => n['@type'] === 'CollectionPage'));

  // 房间页 noindex 且零 hreflang
  const roomHtml = applySeoToHtml(rendered, {
    seo,
    siteOrigin: 'https://music.qqovo.cn',
    pathname: '/room/ABC123',
    noindex: true,
  });
  assert.match(roomHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.equal((roomHtml.match(/hreflang=/g) || []).length, 0);
});

test('海外国际站输出 html lang="zh-Hans" 与对称 hreflang 及 HTTP Link 头', () => {
  const globalSeo = buildPublicSiteSeo({
    seoCanonicalUrl: 'https://qqovo.top',
    seoAlternateOrigin: 'https://music.qqovo.cn',
    seoLocaleRole: 'global',
  });
  const html = applySeoToHtml(TEMPLATE_HTML, {
    seo: globalSeo,
    siteOrigin: 'https://qqovo.top',
    pathname: '/guide',
  });
  assert.match(html, /<html lang="zh-Hans">/);
  assert.match(html, /<meta property="og:locale" content="zh_HK" \/>/);

  const cnLinks = buildHreflangEntries('https://music.qqovo.cn', 'https://qqovo.top', 'china', '/download');
  const globalLinks = buildHreflangEntries('https://qqovo.top', 'https://music.qqovo.cn', 'global', '/download');
  assert.deepEqual(cnLinks, globalLinks);
  assert.equal(cnLinks.find((x) => x.hreflang === 'zh-CN')?.href, 'https://music.qqovo.cn/download');
  assert.equal(cnLinks.find((x) => x.hreflang === 'x-default')?.href, 'https://qqovo.top/download');
  assert.deepEqual(buildHreflangEntries('https://music.qqovo.cn', '', 'china', '/'), []);
  assert.deepEqual(buildHreflangEntries('https://music.qqovo.cn', 'https://qqovo.top', 'default', '/'), []);

  const linkHeader = buildHttpLinkHeader('https://music.qqovo.cn', {
    alternateOrigin: 'https://qqovo.top',
    localeRole: 'china',
  }, '/guide', false);
  assert.match(linkHeader, /<https:\/\/music\.qqovo\.cn\/guide>; rel="canonical"/);
  assert.match(linkHeader, /<https:\/\/music\.qqovo\.cn\/guide>; rel="alternate"; hreflang="zh-CN"/);
  assert.match(linkHeader, /<https:\/\/qqovo\.top\/guide>; rel="alternate"; hreflang="x-default"/);
  assert.equal(buildHttpLinkHeader('https://music.qqovo.cn', {}, '/room/ABC123', true), '');
});

test('robots.txt、sitemap.xml 与 llms.txt 完整输出 4 个公开路由与真实 lastmod', () => {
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
  assert.match(sitemap, /<loc>https:\/\/music\.qqovo\.cn\/changelog<\/loc>/);
  assert.match(sitemap, /<lastmod>2026-12-11<\/lastmod>/);
  assert.match(sitemap, /<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/qqovo\.top\/changelog" \/>/);

  const llms = buildLlmsTxt(
    'https://music.qqovo.cn',
    buildPublicSiteSeo({
      seoCanonicalUrl: 'https://music.qqovo.cn',
      seoAlternateOrigin: 'https://qqovo.top',
      seoLocaleRole: 'china',
    }),
    { appVersion: 'v3.7.60' },
  );
  assert.match(llms, /# OpenMusic/);
  assert.match(llms, /https:\/\/music\.qqovo\.cn\/guide/);
  assert.match(llms, /https:\/\/music\.qqovo\.cn\/download/);
  assert.match(llms, /https:\/\/music\.qqovo\.cn\/changelog/);
  assert.match(llms, /https:\/\/qqovo\.top/);
  assert.match(llms, /v3\.7\.60/);
});

test('站长验证码、IndexNow Key 与百度推送 Token 严格消毒防止注入', () => {
  assert.equal(sanitizeBaiduVerificationCode('codeva-cQGe5HNpDq'), 'codeva-cQGe5HNpDq');
  assert.equal(sanitizeBaiduVerificationCode('"><script>alert(1)</script>'), '');
  assert.equal(sanitizeVerificationCode('<meta name="msvalidate.01" content="ABCD1234EFGH" />'), 'ABCD1234EFGH');
  assert.equal(sanitizeVerificationCode('<meta name="bytedance-verification-code" content="714J9ekaIyNCYbz/ERq+" />'), '714J9ekaIyNCYbz/ERq+');
  assert.equal(sanitizeVerificationCode('bad value with spaces'), '');
  assert.equal(sanitizeIndexNowKey('a1b2c3d4e5f6g7h8'), 'a1b2c3d4e5f6g7h8');
  assert.equal(sanitizeIndexNowKey('short'), '');
  assert.equal(sanitizeIndexNowKey('../etc/passwd'), '');
  assert.equal(sanitizeBaiduPushToken('AbCdEf1234567890'), 'AbCdEf1234567890');
  assert.equal(sanitizeBaiduPushToken('short'), '');
  assert.equal(sanitizeBaiduPushToken('bad token\nnewline'), '');

  const xssHtml = applySeoToHtml(TEMPLATE_HTML, {
    seo: buildPublicSiteSeo({ seoTitle: '</script><script>alert(1)</script>' }),
    siteOrigin: 'https://music.qqovo.cn',
  });
  assert.doesNotMatch(xssHtml, /<script>alert\(1\)<\/script>/);
});

test('GitHub Release 更新日志解析与内置历史快照完整有效', () => {
  const parsed = parseGithubReleaseBody('### 新功能\n- **新增** `时间轴`\n- 修复问题\n\n**Full Changelog**: https://github.com/a/b');
  assert.deepEqual(parsed, ['新增 时间轴', '修复问题']);
  assert.deepEqual(parseGithubReleaseBody('**Full Changelog**: https://github.com/a/b'), []);

  const snapshot = getSnapshotChangelogReleases();
  assert.ok(snapshot.length >= 20);
  assert.ok(snapshot.every((entry) => entry.version && entry.url && entry.items.length > 0));
  assert.equal(isAccountPublicPath('/api/changelog', 'GET'), true);
  assert.equal(isAccountPublicPath('/api/changelog', 'POST'), false);
});
