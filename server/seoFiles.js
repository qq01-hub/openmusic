/**
 * OpenMusic 站点 SEO 文案、结构化数据、多引擎验证与 robots/sitemap 生成。
 * 客户端 / Vite / Node 共用，禁止引入 Node 专属 API。
 *
 * 原则：口语高频词自然呈现，标题简明不截断，前后端 SSR 与页面可见内容保持一致。
 */

export const SITE_NAME = 'OpenMusic';
export const GITHUB_REPO_URL = 'https://github.com/qq01-hub/openmusic';

/** 口语主词在前，场景清楚，品牌在后 */
export const DEFAULT_TITLE = '一起听歌 - 和喜欢的人 听同一首歌 | OpenMusic';

export const DEFAULT_DESCRIPTION =
  'OpenMusic 是一款免费的在线一起听歌平台，支持多人实时同步播放、共同点歌与边听边聊。无论情侣异地、室友宿舍还是远方好友，只需创建房间并分享链接，就能同步听同一首歌。支持全网曲库搜索与歌词实时滚动，打开浏览器即可使用，无需下载安装客户端。';

/** 真人会搜的词靠前；别塞生造词 */
export const DEFAULT_KEYWORDS =
  '一起听歌,多人听歌,和朋友一起听歌,在线一起听歌,情侣一起听歌,异地一起听歌,同步听歌,点歌房,OpenMusic';

export const DEFAULT_HERO_HEADLINE = '和喜欢的人';
export const DEFAULT_HERO_SUBLINE = '听同一首歌';
export const DEFAULT_ABOUT_TITLE = '关于 OpenMusic';
export const DEFAULT_ABOUT_TEXT =
  'OpenMusic 是免费的在线多人同步听歌平台。打开浏览器创建房间并分享链接，异地情侣、远方好友或宿舍室友即可实时同步进度、共同点歌、边看滚动歌词边聊天，支持网页即用及 Windows / Android 客户端。';

export const FEATURE_LIST = [
  '多人房间进度实时同步，异地远程同频听同一首歌',
  '支持多平台曲库搜索、轮流点歌、全房合拍与歌手随机',
  '实时滚动双语歌词、桌面悬浮歌词与房间聊天互动',
  '免费打开浏览器即用，同时提供 Windows 桌面端与 Android 客户端',
];

/** 高频口语问法（首页与 /guide 复用，同步输出 FAQPage 结构化数据） */
export const SEO_FAQS = [
  {
    q: '怎么和朋友在线一起听歌？',
    a: '打开 OpenMusic 点击「创建房间」，把 6 位房间号或链接发给朋友。对方在浏览器打开即可实时同步播放进度，一起搜索点歌、看滚动歌词和聊天。',
  },
  {
    q: '异地情侣怎么同步听同一首歌？',
    a: '双方进入同一个房间后，服务端会自动校准毫秒级播放进度，切歌、暂停、拖拽进度全房同步，还可为私密房间设置访问密码。',
  },
  {
    q: '需要下载客户端吗？手机和电脑能一起用吗？',
    a: '不需要下载，手机和电脑直接用浏览器打开即可一起听歌；如需桌面悬浮歌词或全局快捷收藏，也支持下载 Windows 桌面端与 Android 客户端。',
  },
  {
    q: '支持哪些点歌和播放模式？',
    a: '支持多平台曲库搜索、歌单导入、热歌榜与「本房精选」，并提供顺序播放、用户轮播、收藏随机、全房合拍与歌手随机等模式。',
  },
];

/** 可收录的公开静态路径（不含 /room /tv /admin） */
export const INDEXABLE_PATHS = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/guide', changefreq: 'weekly', priority: '0.8' },
  { path: '/download', changefreq: 'weekly', priority: '0.8' },
];

export const SEO_LOCALE_ROLES = ['default', 'china', 'global'];

const VERIFICATION_SPECS = [
  { field: 'seoBaiduVerification', publicKey: 'baiduVerification', metaName: 'baidu-site-verification' },
  { field: 'seoGoogleVerification', publicKey: 'googleVerification', metaName: 'google-site-verification' },
  { field: 'seoBingVerification', publicKey: 'bingVerification', metaName: 'msvalidate.01' },
  { field: 'seo360Verification', publicKey: 'so360Verification', metaName: '360-site-verification' },
  { field: 'seoSogouVerification', publicKey: 'sogouVerification', metaName: 'sogou_site_verification' },
  { field: 'seoShenmaVerification', publicKey: 'shenmaVerification', metaName: 'shenma-site-verification' },
  { field: 'seoBytedanceVerification', publicKey: 'bytedanceVerification', metaName: 'bytedance-verification-code' },
  { field: 'seoYandexVerification', publicKey: 'yandexVerification', metaName: 'yandex-verification' },
];

export function normalizeSeoLocaleRole(value) {
  const raw = String(value || '').trim().toLowerCase();
  return raw === 'china' || raw === 'global' ? raw : 'default';
}

export function normalizeSiteOrigin(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function normalizeSeoPathname(pathname) {
  const raw = String(pathname || '/').split('?')[0].split('#')[0].trim();
  if (!raw || raw === '/index.html') return '/';
  const cleaned = raw.replace(/\/+$/, '') || '/';
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function isIndexableSeoPath(pathname) {
  const norm = normalizeSeoPathname(pathname);
  return INDEXABLE_PATHS.some((item) => item.path === norm);
}

/** SEO 字段默认值（后台留空时回退） */
export function getSeoDefaults() {
  return {
    seoTitle: DEFAULT_TITLE,
    seoDescription: DEFAULT_DESCRIPTION,
    seoKeywords: DEFAULT_KEYWORDS,
    seoSiteName: SITE_NAME,
    seoCanonicalUrl: '',
    seoAlternateOrigin: '',
    seoLocaleRole: 'default',
    seoBaiduVerification: '',
    seoGoogleVerification: '',
    seoBingVerification: '',
    seo360Verification: '',
    seoSogouVerification: '',
    seoShenmaVerification: '',
    seoBytedanceVerification: '',
    seoYandexVerification: '',
    seoIndexNowKey: '',
    seoOgImage: '/og-cover.jpg',
    seoHeroHeadline: DEFAULT_HERO_HEADLINE,
    seoHeroSubline: DEFAULT_HERO_SUBLINE,
    seoAboutTitle: DEFAULT_ABOUT_TITLE,
    seoAboutText: DEFAULT_ABOUT_TEXT,
  };
}

/**
 * 通用站长验证码清理：支持直接粘贴整行 `<meta ... content="xxx" />` 或纯验证码值。
 * @param {string} [code]
 */
export function sanitizeVerificationCode(code) {
  const raw = String(code || '').trim();
  if (!raw) return '';
  const matched = raw.match(/content\s*=\s*["']([^"']+)["']/i);
  const value = (matched?.[1] || raw).trim();
  return /^[A-Za-z0-9_.:=-]{4,128}$/.test(value) ? value : '';
}

/** 百度站长要求标签字面量与平台一致（含自闭合 `/`） */
export function sanitizeBaiduVerificationCode(code) {
  const raw = String(code || '').trim();
  if (!raw) return '';
  const matched = raw.match(/content\s*=\s*["']([^"']+)["']/i);
  const value = (matched?.[1] || raw).trim();
  return /^[A-Za-z0-9_-]{4,128}$/.test(value) ? value : '';
}

/** IndexNow 规范：8-128 位字母、数字或连字符 */
export function sanitizeIndexNowKey(key) {
  const value = String(key || '').trim();
  return /^[A-Za-z0-9-]{8,128}$/.test(value) ? value : '';
}

/**
 * @param {Record<string, unknown>} [config]
 */
export function buildPublicSiteSeo(config = {}) {
  const d = getSeoDefaults();
  const pick = (key, maxLen) => {
    const raw = String(config[key] ?? '').trim();
    if (!raw) return d[key];
    return maxLen ? raw.slice(0, maxLen) : raw;
  };
  const ogImage = pick('seoOgImage', 500);
  const localeRole = normalizeSeoLocaleRole(config.seoLocaleRole);
  const canonicalUrl = normalizeSiteOrigin(config.seoCanonicalUrl) || String(config.seoCanonicalUrl || '').trim().replace(/\/$/, '');
  const alternateOrigin = normalizeSiteOrigin(config.seoAlternateOrigin);

  return {
    siteName: pick('seoSiteName', 80),
    title: pick('seoTitle', 120),
    description: pick('seoDescription', 300),
    keywords: pick('seoKeywords', 400),
    canonicalUrl,
    alternateOrigin,
    localeRole,
    baiduVerification: sanitizeBaiduVerificationCode(config.seoBaiduVerification),
    googleVerification: sanitizeVerificationCode(config.seoGoogleVerification),
    bingVerification: sanitizeVerificationCode(config.seoBingVerification),
    so360Verification: sanitizeVerificationCode(config.seo360Verification),
    sogouVerification: sanitizeVerificationCode(config.seoSogouVerification),
    shenmaVerification: sanitizeVerificationCode(config.seoShenmaVerification),
    bytedanceVerification: sanitizeVerificationCode(config.seoBytedanceVerification),
    yandexVerification: sanitizeVerificationCode(config.seoYandexVerification),
    ogImage: ogImage.startsWith('/') || /^https?:\/\//i.test(ogImage) ? ogImage : d.seoOgImage,
    heroHeadline: pick('seoHeroHeadline', 40),
    heroSubline: pick('seoHeroSubline', 80),
    aboutTitle: pick('seoAboutTitle', 80),
    aboutText: pick('seoAboutText', 800),
    homeSnowThemeEnabled: config.homeSnowThemeEnabled === true,
    featureList: FEATURE_LIST,
    faqs: SEO_FAQS,
  };
}

/**
 * 生成双站双向互指的 hreflang 集合（严格遵守 Google/Bing/Yandex 双向对称要求）。
 * 仅当 siteOrigin 与 alternateOrigin 均为有效且不同的源、且 localeRole 为 china 或 global 时输出。
 */
export function buildHreflangEntries(siteOrigin, alternateOrigin, localeRole, pathname = '/') {
  const selfOrigin = normalizeSiteOrigin(siteOrigin);
  const peerOrigin = normalizeSiteOrigin(alternateOrigin);
  const role = normalizeSeoLocaleRole(localeRole);
  if (!selfOrigin || !peerOrigin || selfOrigin === peerOrigin || role === 'default') {
    return [];
  }
  const pathSuffix = normalizeSeoPathname(pathname);
  const cnOrigin = role === 'china' ? selfOrigin : peerOrigin;
  const globalOrigin = role === 'global' ? selfOrigin : peerOrigin;
  return [
    { hreflang: 'zh-CN', href: `${cnOrigin}${pathSuffix}` },
    { hreflang: 'zh-HK', href: `${globalOrigin}${pathSuffix}` },
    { hreflang: 'zh-TW', href: `${globalOrigin}${pathSuffix}` },
    { hreflang: 'zh-SG', href: `${globalOrigin}${pathSuffix}` },
    { hreflang: 'x-default', href: `${globalOrigin}${pathSuffix}` },
  ];
}

/**
 * 为公开可收录页面提供差异化的标题、描述、面包屑与正文语义。
 */
export function buildRouteSeo(pathname, publicSeo) {
  const seo = publicSeo || buildPublicSiteSeo({});
  const norm = normalizeSeoPathname(pathname);
  if (norm === '/guide') {
    return {
      path: '/guide',
      title: `一起听歌使用指南与常见问题 - ${seo.siteName}`,
      description: `三步学会用 ${seo.siteName} 和异地情侣、宿舍好友在线一起听歌：如何建房分享、多平台搜索点歌、切换全房合拍与歌手随机、实时双语歌词同步及私密房间密码设置。`,
      keywords: `一起听歌教程,异地一起听歌怎么用,在线同步听歌指南,多人点歌房,${seo.keywords}`,
      h1: `${seo.siteName} 一起听歌使用指南与常见问题`,
      intro: '打开浏览器即可和喜欢的人同步听同一首歌，下面整理了快速上手步骤、核心玩法与常见疑问解答。',
      breadcrumbs: [
        { name: '首页', path: '/' },
        { name: '使用指南', path: '/guide' },
      ],
      includeFaqSchema: true,
    };
  }
  if (norm === '/download') {
    return {
      path: '/download',
      title: `客户端下载（网页 / Windows / Android）- ${seo.siteName}`,
      description: `下载 ${seo.siteName} Windows 桌面客户端与 Android 客户端，或直接使用免费网页版。支持桌面悬浮歌词、全局快捷收藏、锁屏媒体控制与跨设备实时同步听歌。`,
      keywords: `OpenMusic下载,一起听歌客户端,一起听歌桌面端,同步听歌App,桌面歌词,${seo.keywords}`,
      h1: `${seo.siteName} 客户端下载与多端同步说明`,
      intro: '支持网页免安装即开即用，同时提供 Windows 桌面端与 Android 客户端，所有设备均可进入同一房间毫秒级同步听歌。',
      breadcrumbs: [
        { name: '首页', path: '/' },
        { name: '客户端下载', path: '/download' },
      ],
      includeFaqSchema: false,
    };
  }
  return {
    path: norm,
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords,
    h1: `${seo.heroHeadline} ${seo.heroSubline} - ${seo.siteName}`,
    intro: seo.aboutText,
    breadcrumbs: [
      { name: '首页', path: '/' },
    ],
    includeFaqSchema: true,
  };
}

/**
 * @param {string | Iterable<string> | null | undefined} allowedOrigins
 * @param {string} [canonicalEnv]
 */
export function resolvePrimarySiteOrigin(allowedOrigins, canonicalEnv = '') {
  const fromEnv = String(canonicalEnv || '').trim().replace(/\/$/, '');
  if (fromEnv) return fromEnv;

  if (typeof allowedOrigins === 'string') {
    const first = allowedOrigins.split(',')[0]?.trim().replace(/\/$/, '');
    if (first) return first;
    return '';
  }

  if (allowedOrigins && typeof allowedOrigins[Symbol.iterator] === 'function') {
    const list = [...allowedOrigins];
    if (list.length > 0) return String(list[0]).replace(/\/$/, '');
  }

  return '';
}

/**
 * @param {import('express').Request} req
 * @param {Set<string> | string[] | null | undefined} allowedOrigins
 * @param {{ canonicalEnv?: string }} [opts]
 */
export function resolveSiteOrigin(req, allowedOrigins, opts = {}) {
  const primary = resolvePrimarySiteOrigin(allowedOrigins, opts.canonicalEnv);
  if (primary) return primary;

  const forwardedProto = req.get?.('x-forwarded-proto') || req.headers?.['x-forwarded-proto'];
  const proto = (
    (typeof forwardedProto === 'string' ? forwardedProto.split(',')[0].trim() : '')
    || req.protocol
    || 'http'
  );
  const forwardedHost = req.get?.('x-forwarded-host') || req.headers?.['x-forwarded-host'];
  const host = (
    (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0].trim() : '')
    || req.get?.('host')
    || req.headers?.host
    || 'localhost'
  );
  return `${proto}://${host}`.replace(/\/$/, '');
}

/** @param {import('http').IncomingMessage} req */
export function resolveDevSiteOrigin(req) {
  const host = req.headers.host || 'localhost:5173';
  return `http://${host}`.replace(/\/$/, '');
}

export function buildRobotsTxt(siteOrigin) {
  const origin = String(siteOrigin || '').replace(/\/$/, '');
  return [
    '# OpenMusic · 一起听歌',
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /socket.io/',
    'Disallow: /wx-proxy/',
    'Disallow: /cgi-bin/',
    '',
    '# 房间与电视页由服务端 X-Robots-Tag: noindex, nofollow 控制。',
    '# 保持可抓取，确保搜索引擎能读取该禁止收录指令。',
    '',
    origin ? `Sitemap: ${origin}/sitemap.xml` : 'Sitemap: /sitemap.xml',
    '',
  ].join('\n');
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * @param {string} siteOrigin
 * @param {{ lastmod?: string, alternateOrigin?: string, localeRole?: string }} [opts]
 */
export function buildSitemapXml(siteOrigin, opts = {}) {
  const origin = String(siteOrigin || '').replace(/\/$/, '');
  const lastmod = opts.lastmod || new Date().toISOString().slice(0, 10);
  const hasHreflang = buildHreflangEntries(origin, opts.alternateOrigin, opts.localeRole, '/').length > 0;
  const urls = INDEXABLE_PATHS.map((item) => {
    const loc = `${origin}${item.path === '/' ? '/' : item.path}`;
    const hreflangLines = hasHreflang
      ? buildHreflangEntries(origin, opts.alternateOrigin, opts.localeRole, item.path).map(
        (entry) => `    <xhtml:link rel="alternate" hreflang="${escapeXml(entry.hreflang)}" href="${escapeXml(entry.href)}" />`,
      )
      : [];
    return [
      '  <url>',
      `    <loc>${escapeXml(loc)}</loc>`,
      ...hreflangLines,
      `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
      `    <changefreq>${escapeXml(item.changefreq)}</changefreq>`,
      `    <priority>${escapeXml(item.priority)}</priority>`,
      '  </url>',
    ].join('\n');
  });

  const urlsetOpen = hasHreflang
    ? '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
    : '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    urlsetOpen,
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeJsonLd(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/**
 * @param {string} html
 * @param {string} siteOrigin
 */
export function applySiteOriginToHtml(html, siteOrigin) {
  const origin = String(siteOrigin || '').replace(/\/$/, '');
  if (!html) return html;
  return html.split('__SITE_ORIGIN__').join(origin);
}

/**
 * 严格按搜索资源平台示例输出，勿改格式。
 * @param {string} [code]
 */
export function buildBaiduVerificationMeta(code) {
  const value = sanitizeBaiduVerificationCode(code);
  if (!value) return '';
  return `<meta name="baidu-site-verification" content="${value}" />`;
}

function buildAllVerificationMetas(seo, explicitBaidu) {
  const lines = [];
  for (const spec of VERIFICATION_SPECS) {
    const raw = spec.publicKey === 'baiduVerification' && explicitBaidu !== undefined
      ? explicitBaidu
      : seo[spec.publicKey];
    const clean = spec.publicKey === 'baiduVerification'
      ? sanitizeBaiduVerificationCode(raw)
      : sanitizeVerificationCode(raw);
    if (clean) {
      lines.push(`<meta name="${spec.metaName}" content="${escapeHtmlAttr(clean)}" />`);
    }
  }
  return lines;
}

function resolveAbsoluteAssetUrl(origin, assetPath) {
  const raw = String(assetPath || '/og-cover.jpg').trim() || '/og-cover.jpg';
  if (/^https?:\/\//i.test(raw)) return raw;
  const suffix = raw.startsWith('/') ? raw : `/${raw}`;
  return origin ? `${origin}${suffix}` : suffix;
}

function replaceOrInsertHeadTag(html, regex, tag) {
  if (regex.test(html)) {
    return html.replace(regex, tag);
  }
  return html.replace(/<\/head>/i, `    ${tag}\n  </head>`);
}

function buildStructuredDataGraph(origin, seo, routeSeo) {
  const baseUrl = origin ? `${origin}/` : '/';
  const pageUrl = origin ? `${origin}${routeSeo.path}` : routeSeo.path;
  const ogImageUrl = resolveAbsoluteAssetUrl(origin, seo.ogImage);
  const logoUrl = resolveAbsoluteAssetUrl(origin, '/favicon-512.png');

  const graph = [
    {
      '@type': 'WebSite',
      '@id': `${baseUrl}#website`,
      name: seo.siteName,
      alternateName: ['一起听歌', 'OpenMusic 一起听歌', '在线多人同步听歌'],
      url: baseUrl,
      inLanguage: 'zh-CN',
      description: seo.description,
      publisher: { '@id': `${baseUrl}#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${baseUrl}#organization`,
      name: seo.siteName,
      url: baseUrl,
      logo: {
        '@type': 'ImageObject',
        url: logoUrl,
      },
      sameAs: [GITHUB_REPO_URL],
    },
    {
      '@type': 'WebApplication',
      '@id': `${baseUrl}#webapp`,
      name: seo.siteName,
      alternateName: ['一起听歌', '多人听歌', '和朋友一起听歌', '点歌房'],
      description: seo.description,
      url: baseUrl,
      image: ogImageUrl,
      applicationCategory: 'MusicApplication',
      operatingSystem: 'Web, Windows, Android, iOS',
      browserRequirements: 'Requires HTML5 & WebSocket support',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
      inLanguage: 'zh-CN',
      featureList: seo.featureList,
      sameAs: [GITHUB_REPO_URL],
      publisher: { '@id': `${baseUrl}#organization` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${pageUrl}#breadcrumb`,
      itemListElement: routeSeo.breadcrumbs.map((crumb, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: crumb.name,
        item: origin ? `${origin}${crumb.path}` : crumb.path,
      })),
    },
  ];

  if (routeSeo.includeFaqSchema && Array.isArray(seo.faqs) && seo.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      mainEntity: seo.faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

function buildBootstrapHtml(origin, seo, routeSeo) {
  const peer = normalizeSiteOrigin(seo.alternateOrigin);
  const peerLabel = seo.localeRole === 'china' ? '海外国际线路' : seo.localeRole === 'global' ? '中国大陆高速站' : '镜像站点';
  const featureItems = (seo.featureList || []).map((item) => `<li>${escapeHtmlText(item)}</li>`).join('');
  const faqItems = (seo.faqs || []).map((item) => `<dt>${escapeHtmlText(item.q)}</dt><dd>${escapeHtmlText(item.a)}</dd>`).join('');
  const peerLink = peer && peer !== origin
    ? ` <a href="${escapeHtmlAttr(`${peer}${routeSeo.path}`)}" rel="alternate">${escapeHtmlText(peerLabel)}</a>`
    : '';

  return [
    '<div id="seo-bootstrap" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;">',
    `      <main>`,
    `        <h1>${escapeHtmlText(routeSeo.h1)}</h1>`,
    `        <p>${escapeHtmlText(routeSeo.intro)}</p>`,
    `        <section><h2>${escapeHtmlText(seo.aboutTitle)}</h2><p>${escapeHtmlText(seo.aboutText)}</p><ul>${featureItems}</ul></section>`,
    `        <section><h2>常见问题</h2><dl>${faqItems}</dl></section>`,
    `        <nav aria-label="站点导航"><a href="/">首页大厅</a> <a href="/guide">使用指南</a> <a href="/download">客户端下载</a>${peerLink}</nav>`,
    `      </main>`,
    '    </div>',
  ].join('\n');
}

function buildNoscriptHtml(seo, routeSeo) {
  const featureItems = (seo.featureList || []).map((item) => `<li>${escapeHtmlText(item)}</li>`).join('');
  const faqItems = (seo.faqs || []).map((item) => `<dt style="font-weight:600;margin-top:0.75rem;">${escapeHtmlText(item.q)}</dt><dd style="margin:0.25rem 0 0;">${escapeHtmlText(item.a)}</dd>`).join('');
  return [
    '<noscript>',
    '      <div style="max-width:720px;margin:2rem auto;padding:0 1rem;font-family:system-ui,sans-serif;line-height:1.7;">',
    `        <h1>${escapeHtmlText(routeSeo.h1)}</h1>`,
    `        <p>${escapeHtmlText(routeSeo.description)}</p>`,
    `        <ul>${featureItems}</ul>`,
    `        <dl>${faqItems}</dl>`,
    '        <p>请启用 JavaScript 以加入房间并实时同步播放。</p>',
    '      </div>',
    '    </noscript>',
  ].join('\n');
}

const BAIDU_PLACEHOLDER = '<!-- __BAIDU_SITE_VERIFICATION__ -->';
const HREFLANG_START = '<!-- __SEO_HREFLANG_START__ -->';
const HREFLANG_END = '<!-- __SEO_HREFLANG_END__ -->';
const VERIFY_META_ALL_RE = /\s*<meta\s+name=["'](?:baidu-site-verification|google-site-verification|msvalidate\.01|360-site-verification|sogou_site_verification|shenma-site-verification|bytedance-verification-code|yandex-verification)["']\s+content=["'][^"']*["']\s*\/?\s*>/gi;
const HREFLANG_LINK_RE = /\s*<link\s+rel=["']alternate["']\s+hreflang=["'][^"']+["']\s+href=["'][^"']*["']\s*\/?\s*>/gi;

/**
 * 幂等注入完整服务端 SEO（标题、描述、绝对规范链、多引擎验证、双向 hreflang、JSON-LD、语义化兜底正文）。
 * @param {string} html
 * @param {{
 *   siteOrigin?: string,
 *   baiduVerification?: string,
 *   seo?: ReturnType<typeof buildPublicSiteSeo>,
 *   pathname?: string,
 *   noindex?: boolean,
 *   preservePlaceholderWhenEmpty?: boolean,
 * }} [opts]
 */
export function applySeoToHtml(html, opts = {}) {
  if (!html) return html;
  const rawOrigin = String(opts.siteOrigin || '').trim().replace(/\/$/, '');
  const origin = normalizeSiteOrigin(rawOrigin) || rawOrigin;

  // 构建期若未指定 SITE_CANONICAL_URL，保留 __SITE_ORIGIN__ 占位符交由服务端运行时按域注入
  if (!origin && opts.preservePlaceholderWhenEmpty) {
    const baiduOnly = buildBaiduVerificationMeta(opts.baiduVerification);
    if (!baiduOnly) return html;
    let out = html.replace(VERIFY_META_ALL_RE, '');
    if (out.includes(BAIDU_PLACEHOLDER)) {
      out = out.split(BAIDU_PLACEHOLDER).join(`${BAIDU_PLACEHOLDER}\n    ${baiduOnly}`);
    }
    return out;
  }

  const seo = opts.seo ? { ...buildPublicSiteSeo({}), ...opts.seo } : buildPublicSiteSeo({
    seoBaiduVerification: opts.baiduVerification || '',
  });
  const pathname = normalizeSeoPathname(opts.pathname || '/');
  const routeSeo = buildRouteSeo(pathname, seo);
  const canonicalUrl = origin ? `${origin}${routeSeo.path}` : routeSeo.path;
  const ogImageUrl = resolveAbsoluteAssetUrl(origin, seo.ogImage);
  const robotsValue = opts.noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large';

  let out = applySiteOriginToHtml(html, origin);

  // 1. 基础 Meta 与 Title（幂等替换）
  out = replaceOrInsertHeadTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(routeSeo.title)}</title>`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']description["'][^>]*>/i, `<meta name="description" content="${escapeHtmlAttr(routeSeo.description)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']keywords["'][^>]*>/i, `<meta name="keywords" content="${escapeHtmlAttr(routeSeo.keywords)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']robots["'][^>]*>/i, `<meta name="robots" content="${robotsValue}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']application-name["'][^>]*>/i, `<meta name="application-name" content="${escapeHtmlAttr(seo.siteName)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']apple-mobile-web-app-title["'][^>]*>/i, `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttr(seo.siteName)}" />`);
  out = replaceOrInsertHeadTag(out, /<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`);

  // 2. OpenGraph & Twitter Cards（始终使用绝对 URL）
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:site_name["'][^>]*>/i, `<meta property="og:site_name" content="${escapeHtmlAttr(seo.siteName)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:title["'][^>]*>/i, `<meta property="og:title" content="${escapeHtmlAttr(routeSeo.title)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:description["'][^>]*>/i, `<meta property="og:description" content="${escapeHtmlAttr(routeSeo.description)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:url["'][^>]*>/i, `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image["'][^>]*>/i, `<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image:alt["'][^>]*>/i, `<meta property="og:image:alt" content="${escapeHtmlAttr(`${seo.siteName} - ${seo.heroHeadline} ${seo.heroSubline}`)}" />`);

  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:title["'][^>]*>/i, `<meta name="twitter:title" content="${escapeHtmlAttr(routeSeo.title)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:description["'][^>]*>/i, `<meta name="twitter:description" content="${escapeHtmlAttr(routeSeo.description)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']twitter:image["'][^>]*>/i, `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);

  // 3. 多引擎站长验证标签（先清旧，再按顺序写入）
  const verificationMetas = buildAllVerificationMetas(seo, opts.baiduVerification);
  out = out.replace(VERIFY_META_ALL_RE, '');
  if (out.includes(BAIDU_PLACEHOLDER)) {
    const block = verificationMetas.length > 0
      ? `${BAIDU_PLACEHOLDER}\n    ${verificationMetas.join('\n    ')}`
      : BAIDU_PLACEHOLDER;
    out = out.split(BAIDU_PLACEHOLDER).join(block);
  } else if (verificationMetas.length > 0) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>\n    ${verificationMetas.join('\n    ')}`);
  }

  // 4. 双站双向 hreflang 标签（仅非 noindex 的公开可收录路径输出）
  const hreflangEntries = !opts.noindex && isIndexableSeoPath(routeSeo.path)
    ? buildHreflangEntries(origin, seo.alternateOrigin, seo.localeRole, routeSeo.path)
    : [];
  const hreflangBlock = hreflangEntries.length > 0
    ? `${HREFLANG_START}\n    ${hreflangEntries.map((e) => `<link rel="alternate" hreflang="${escapeHtmlAttr(e.hreflang)}" href="${escapeHtmlAttr(e.href)}" />`).join('\n    ')}\n    ${HREFLANG_END}`
    : `${HREFLANG_START}${HREFLANG_END}`;

  const hreflangRangeRe = new RegExp(`${HREFLANG_START}[\\s\\S]*?${HREFLANG_END}`, 'g');
  if (hreflangRangeRe.test(out)) {
    out = out.replace(hreflangRangeRe, hreflangBlock);
  } else {
    out = out.replace(HREFLANG_LINK_RE, '');
    if (hreflangEntries.length > 0) {
      out = out.replace(/(<link\s+rel=["']canonical["'][^>]*>)/i, `$1\n    ${hreflangBlock}`);
    }
  }

  // 5. 结构化数据 JSON-LD（合并为完整 @graph；移除旧独立 breadcrumb 脚本防止重复）
  const graphJson = safeJsonLd(buildStructuredDataGraph(origin, seo, routeSeo));
  const jsonLdTag = `<script type="application/ld+json" id="openmusic-json-ld">${graphJson}</script>`;
  out = out.replace(/\s*<script\s+type=["']application\/ld\+json["']\s+id=["']openmusic-breadcrumb-json-ld["'][^>]*>[\s\S]*?<\/script>/gi, '');
  out = replaceOrInsertHeadTag(
    out,
    /<script\s+type=["']application\/ld\+json["']\s+id=["']openmusic-json-ld["'][^>]*>[\s\S]*?<\/script>/i,
    jsonLdTag,
  );

  // 6. 首屏语义化兜底正文 & noscript（让百度/360/搜狗/字节等非 JS 爬虫直接读到完整语义）
  const bootstrapHtml = buildBootstrapHtml(origin, seo, routeSeo);
  out = out.replace(/<div\s+id=["']seo-bootstrap["'][^>]*>[\s\S]*?<\/div>/i, bootstrapHtml);

  const noscriptHtml = buildNoscriptHtml(seo, routeSeo);
  out = out.replace(/<noscript>[\s\S]*?<\/noscript>/i, noscriptHtml);

  return out;
}
