/**
 * OpenMusic 站点 SEO 文案、结构化数据、多引擎验证、HTTP Link、robots/sitemap/llms.txt 生成。
 * 客户端 / Vite / Node 共用，禁止引入 Node 专属 API。
 *
 * 原则：
 * 1. 前后端 SSR 与 React 渲染正文、标题、FAQ、步骤、下载信息 100% 一致，杜绝任何隐藏堆词或水合覆盖。
 * 2. 所有公开可收录页面具备独立 Title / Description / H1 / 面包屑 / 精准 Schema.org 结构化数据。
 * 3. 双站采用双向严格对称 hreflang + 差异化文案，避免重复收录和权重内耗。
 */

export const SITE_NAME = 'OpenMusic';
export const GITHUB_REPO_URL = 'https://github.com/qq01-hub/openmusic';
export const GITHUB_RELEASES_URL = 'https://github.com/qq01-hub/openmusic/releases';

/** 口语主词在前，场景清楚，品牌在后 */
export const DEFAULT_TITLE = '一起听歌 - 和喜欢的人 听同一首歌 | OpenMusic';

export const DEFAULT_DESCRIPTION =
  'OpenMusic 是一款免费的在线一起听歌平台，支持多人实时同步播放、共同点歌与边听边聊。无论情侣异地、室友宿舍还是远方好友，只需创建房间并分享链接，就能同步听同一首歌。支持全网曲库搜索与歌词实时滚动，打开浏览器即可使用，无需下载安装客户端。';

/** 真人会搜的词靠前；保持自然，不堆砌生造词 */
export const DEFAULT_KEYWORDS =
  '一起听歌,在线一起听歌,多人听歌,和朋友一起听歌,异地情侣一起听歌,同步听歌网站,多人点歌房,桌面悬浮歌词,OpenMusic';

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

/** 快速上手三步（同步用于 /guide 正文与 HowTo 结构化数据） */
export const GUIDE_STEPS = [
  {
    step: '01',
    title: '创建或加入一起听歌房间',
    desc: '在首页输入昵称后点击「创建房间」，可自定义房间名称与可选访问密码；或输入 6 位房间号、直接点击好友分享的链接加入。',
  },
  {
    step: '02',
    title: '多平台曲库搜索与共同点歌',
    desc: '进入房间后在顶部搜索栏查找歌曲、歌手或导入歌单，也可在左侧热歌榜与「本房精选」一键点歌，播放队列实时同步给全房成员。',
  },
  {
    step: '03',
    title: '毫秒级同步播放与实时互动',
    desc: '播放进度、切歌、暂停、拖拽与双语歌词偏移全房自动校准；右侧聊天室支持文字、表情包、图片与 @ 提醒，点赞和同频收藏触发实时动效。',
  },
];

/** 核心适用场景 */
export const GUIDE_SCENARIOS = [
  {
    title: '异地情侣同步听歌',
    desc: '创建带访问密码的私密房间，告别“倒数三二一同时按播放”。切歌、暂停、进度拖拽与双语歌词毫秒级自动同步，睡前与异地陪伴更自然。',
  },
  {
    title: '宿舍室友与好友点歌房',
    desc: '切换「用户轮播」保证每人公平轮流播一首，或开启「全房合拍」自动融合在线成员收藏歌单，优先播放大家共同喜欢或同频的曲目。',
  },
  {
    title: '歌手随机与沉浸大屏听歌',
    desc: '支持「歌手随机」按指定歌手与音源持续选歌（默认过滤伴奏与无关合唱），还可开启纯净视觉模式或电视大屏模式专注沉浸听歌。',
  },
  {
    title: '跨设备互通与隐私保护',
    desc: '电脑、手机、平板无需安装同一款音乐 App，打开网页即可进入同一房间；所有房间页与电视页默认设置 noindex 禁止搜索引擎收录，保护私密空间。',
  },
];

/** 5 种播放模式对比（用于 /guide 正文与 SSR 语义表） */
export const PLAY_MODES_GUIDE = [
  {
    mode: '顺序播放',
    scene: '适合双人听歌、按序听专辑或精心排好歌单顺序的房间。',
    behavior: '严格按队列先后顺序播放，新点歌曲排在队尾，房主与管理员支持拖拽调序和置顶。',
  },
  {
    mode: '用户轮播',
    scene: '适合宿舍、群聊、多人聚会点歌房，防止单人刷屏霸榜。',
    behavior: '按点歌成员轮流穿插出歌，确保房间里每位成员点的歌都能公平轮到。',
  },
  {
    mode: '收藏随机',
    scene: '适合长期挂房或不知道点什么歌时的轻松漫游。',
    behavior: '队列播完后自动从成员收藏曲库中随机补歌，避免房间冷场断播。',
  },
  {
    mode: '全房合拍',
    scene: '适合情侣或好友寻找共同品味与惊喜歌单。',
    behavior: '自动融合当前在线成员的收藏曲库，优先挑选多人都收藏或风格接近的歌曲播放。',
  },
  {
    mode: '歌手随机',
    scene: '适合某位歌手的专场歌单或循环重温。',
    behavior: '按指定歌手与平台自动筛选曲目连续播放，默认过滤伴奏、纯音乐与无关合唱版本。',
  },
];

/** 首页展示的核心 4 题 FAQ（与首页 FAQPage JSON-LD 100% 对应） */
export const HOME_SEO_FAQS = [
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

/** 完整 8 题高频 FAQ（用于 /guide 正文与 /guide FAQPage JSON-LD 100% 对应） */
export const SEO_FAQS = [
  ...HOME_SEO_FAQS,
  {
    q: '支持实时双语歌词和桌面悬浮歌词吗？',
    a: '支持。网页端与移动端内置实时滚动歌词和外语歌双语对照翻译，可手动微调歌词偏移；安装 Windows 桌面客户端后还可开启系统级桌面悬浮歌词与全局快捷收藏（Alt+Shift+L）。',
  },
  {
    q: 'OpenMusic 收费吗？需要注册账号才能用吗？',
    a: 'OpenMusic 完全免费且代码开源（GitHub 公开仓库）。访客只需输入昵称即可直接建房或进房听歌；注册或第三方登录后可云端同步收藏歌单并管理自己创建的房间。',
  },
  {
    q: '国内高速站和海外国际站有什么区别？',
    a: '国内高速站（music.qqovo.cn）面向中国大陆网络直连优化，延迟更低；海外国际站（qqovo.top）面向港澳台、新加坡及海外华人访问优化。两端功能一致，可根据所在地区就近选用。',
  },
  {
    q: '手机息屏或切换后台时怎么保持不断播？',
    a: 'Android 用户建议安装官方 Android 客户端，内置原生媒体通知栏与后台音频服务，支持锁屏切歌与耳机线控；iPhone / iPad 用户建议直接使用 Safari 原生标签页打开网页版，可获得最稳定的锁屏音频焦点控制。',
  },
];

/** 客户端下载页专属 FAQ（与 /download FAQPage JSON-LD 100% 对应） */
export const DOWNLOAD_FAQS = [
  {
    q: '网页版、Windows 桌面端和 Android 客户端可以进入同一个房间吗？',
    a: '完全可以。所有端共用同一套实时同步协议，电脑浏览器、Windows 客户端、Android App 与 iPhone Safari 可以随时进入同一个 6 位房间号实时同步听歌。',
  },
  {
    q: 'Windows 安装包提示 SmartScreen 未知发布者怎么办？',
    a: 'OpenMusic 为开源免费软件，安装包由 GitHub Actions 自动构建发布。如 Windows Defender SmartScreen 弹出提示，点击「更多信息 → 仍要运行」即可，也可前往 GitHub Releases 核对构建记录。',
  },
  {
    q: 'Android 安装 APK 后如何在锁屏界面切歌？',
    a: '安装并打开 Android 客户端进入房间播放歌曲后，系统通知栏与锁屏界面会自动显示当前歌曲封面、标题及播放/切歌控制，并支持蓝牙耳机按键控制。',
  },
  {
    q: 'Mac 或 iOS 有独立客户端吗？',
    a: 'Mac 和 iOS 设备无需安装客户端，直接通过 Safari 或 Chrome 打开网页版即可享受完整同步听歌体验，并支持通过浏览器「添加到主屏幕」像 App 一样一键启动。',
  },
];

/** 多端能力对比表（用于 /download 正文与 SSR 语义表） */
export const PLATFORM_COMPARISON = [
  {
    platform: '网页版（Chrome / Edge / Safari）',
    install: '免安装，打开即用',
    sync: '毫秒级全房同步',
    highlight: '支持 PWA 添加到主屏幕、分享链接即刻进房、全平台通用',
  },
  {
    platform: 'Windows 桌面客户端',
    install: '约 10MB 轻量安装包',
    sync: '毫秒级全房同步',
    highlight: '系统级桌面悬浮歌词、全局快捷收藏（Alt+Shift+L）、房间互动轻闪与本机音频缓存',
  },
  {
    platform: 'Android 客户端（APK）',
    install: '官方直装 APK',
    sync: '毫秒级全房同步',
    highlight: '原生媒体通知栏、息屏后台持续同步播放、锁屏切歌与耳机线控',
  },
  {
    platform: 'iOS / macOS（Safari 网页版）',
    install: '免安装，支持添加到主屏幕',
    sync: '毫秒级全房同步',
    highlight: '原生锁屏媒体卡片控制、流畅滚动双语歌词与深色液态玻璃观感',
  },
];

/** 精选里程碑更新日志（供 /changelog 兜底与持续展示，避免版本页内容单薄） */
export const CHANGELOG_HIGHLIGHTS = [
  {
    version: 'v3.7.x',
    date: '2026-12',
    title: '多端指南、歌词翻译容错与同步听歌体验升级',
    items: [
      '新增公开「使用指南与常见问题」「客户端下载与多端同步说明」与「更新日志」页面，便于新用户快速上手',
      '优化歌词翻译过滤规则与多平台音源超时降级策略，外语歌与热门曲目播放更稳定',
      '完善双语歌词显示、桌面端液态玻璃工具栏与播放队列交互细节',
    ],
  },
  {
    version: 'v3.6.x',
    date: '2026-11',
    title: '全房合拍、歌手随机与房内互动动效',
    items: [
      '推出「全房合拍」播放模式，自动融合在线成员收藏歌单并优先播放同频曲目',
      '新增「歌手随机」选歌模式，默认过滤伴奏与无关合唱，支持按音源精准点歌',
      '支持房间点赞与同频收藏实时动效、Windows 桌面悬浮歌词与全局快捷收藏（Alt+Shift+L）',
    ],
  },
  {
    version: 'v3.5.x',
    date: '2026-10',
    title: '毫秒级时钟校准、Android 原生媒体栏与歌单导入',
    items: [
      '重构多人房间播放同步与网络抖动平滑校准机制，降低异地跨网延迟感知',
      '发布 Android 客户端原生媒体通知栏与后台音频服务，支持锁屏切歌与耳机线控',
      '支持多平台曲库搜索、歌单批量导入、热歌榜一键点歌及私密房间访问密码保护',
    ],
  },
];

/** 可收录的公开静态路径（不含 /room /tv /admin） */
export const INDEXABLE_PATHS = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/guide', changefreq: 'weekly', priority: '0.85' },
  { path: '/download', changefreq: 'weekly', priority: '0.85' },
  { path: '/changelog', changefreq: 'weekly', priority: '0.7' },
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
    seoBaiduPushToken: '',
    seoOgImage: '/og-cover.jpg',
    seoHeroHeadline: DEFAULT_HERO_HEADLINE,
    seoHeroSubline: DEFAULT_HERO_SUBLINE,
    seoAboutTitle: DEFAULT_ABOUT_TITLE,
    seoAboutText: DEFAULT_ABOUT_TEXT,
  };
}

/**
 * 通用站长验证码清理：支持直接粘贴整行 `<meta ... content="xxx" />` 或纯验证码值（含 Base64 + / =）。
 * @param {string} [code]
 */
export function sanitizeVerificationCode(code) {
  const raw = String(code || '').trim();
  if (!raw) return '';
  const matched = raw.match(/content\s*=\s*["']([^"']+)["']/i);
  const value = (matched?.[1] || raw).trim();
  return /^[A-Za-z0-9_.:+/=-]{4,128}$/.test(value) ? value : '';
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

/** 百度普通收录 API 推送 token：6-128 位字母、数字、下划线或连字符 */
export function sanitizeBaiduPushToken(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  // 允许用户直接粘贴整条推送接口 URL，自动抽取 token=...
  const matched = raw.match(/[?&]token=([A-Za-z0-9_-]{6,128})/i);
  const value = (matched?.[1] || raw).trim();
  return /^[A-Za-z0-9_-]{6,128}$/.test(value) ? value : '';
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
    homeFaqs: HOME_SEO_FAQS,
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
 * 生成标准 RFC 8288 HTTP Link 响应头（canonical + 双向 hreflang），便于搜索引擎在解析 HTML 前即识别规范归属。
 */
export function buildHttpLinkHeader(siteOrigin, seo, pathname = '/', noindex = false) {
  if (noindex) return '';
  const origin = normalizeSiteOrigin(siteOrigin);
  if (!origin) return '';
  const norm = normalizeSeoPathname(pathname);
  if (!isIndexableSeoPath(norm)) return '';
  const canonicalUrl = `${origin}${norm}`;
  const parts = [`<${canonicalUrl}>; rel="canonical"`];
  const entries = buildHreflangEntries(origin, seo?.alternateOrigin, seo?.localeRole, norm);
  for (const entry of entries) {
    parts.push(`<${entry.href}>; rel="alternate"; hreflang="${entry.hreflang}"`);
  }
  return parts.join(', ');
}

/**
 * 为公开可收录页面提供差异化的标题、描述、面包屑与正文语义。
 */
export function buildRouteSeo(pathname, publicSeo) {
  const seo = publicSeo || buildPublicSiteSeo({});
  const norm = normalizeSeoPathname(pathname);
  const nodeTag = seo.localeRole === 'china' ? '（国内站）' : seo.localeRole === 'global' ? '（国际站）' : '';

  if (norm === '/guide') {
    return {
      pageType: 'guide',
      path: '/guide',
      title: `一起听歌使用指南与常见问题${nodeTag} - ${seo.siteName}`,
      description: `三步学会用 ${seo.siteName} 和异地情侣、宿舍好友在线一起听歌：建房分享、多平台搜索点歌、5 种播放模式对比（用户轮播/全房合拍/歌手随机）、双语歌词同步与 8 大常见问题解答。`,
      keywords: `一起听歌教程,异地恋一起听歌怎么用,在线同步听歌指南,全房合拍,用户轮播,多人点歌房,${seo.keywords}`,
      h1: `${seo.siteName} 一起听歌使用指南与常见问题`,
      intro: '打开浏览器即可和喜欢的人同步听同一首歌，无需下载同一款音乐 App。下面整理了三步上手教程、适用场景、5 种播放模式对比与常见问题解答。',
      breadcrumbs: [
        { name: '首页', path: '/' },
        { name: '使用指南', path: '/guide' },
      ],
      faqsForSchema: Array.isArray(seo.faqs) && seo.faqs.length ? seo.faqs : SEO_FAQS,
    };
  }
  if (norm === '/download') {
    return {
      pageType: 'download',
      path: '/download',
      title: `客户端下载（网页 / Windows / Android）${nodeTag} - ${seo.siteName}`,
      description: `免费下载 ${seo.siteName} Windows 桌面客户端与 Android 客户端，或直接使用免安装网页版。支持桌面悬浮歌词、全局快捷收藏、锁屏媒体控制与跨设备实时同步一起听歌。`,
      keywords: `OpenMusic下载,一起听歌客户端,一起听歌桌面端,同步听歌App,桌面悬浮歌词,Android听歌房,${seo.keywords}`,
      h1: `${seo.siteName} 客户端下载与多端同步说明`,
      intro: '支持电脑与手机浏览器免安装即开即用，同时提供 Windows 桌面端与 Android 客户端，所有设备均可进入同一房间毫秒级同步听歌。',
      breadcrumbs: [
        { name: '首页', path: '/' },
        { name: '客户端下载', path: '/download' },
      ],
      faqsForSchema: DOWNLOAD_FAQS,
    };
  }
  if (norm === '/changelog') {
    return {
      pageType: 'changelog',
      path: '/changelog',
      title: `更新日志与版本动态${nodeTag} - ${seo.siteName}`,
      description: `查看 ${seo.siteName} 免费在线一起听歌平台的最新功能更新、多端体验改进与同步播放优化记录，持续迭代网页版、Windows 桌面端与 Android 客户端。`,
      keywords: `OpenMusic更新日志,OpenMusic最新版本,一起听歌新功能,版本动态,${seo.keywords}`,
      h1: `${seo.siteName} 更新日志与版本动态`,
      intro: '记录 OpenMusic 在线多人同步听歌平台的功能迭代、播放同步优化与多端客户端更新亮点。',
      breadcrumbs: [
        { name: '首页', path: '/' },
        { name: '更新日志', path: '/changelog' },
      ],
      faqsForSchema: [],
    };
  }
  return {
    pageType: 'home',
    path: norm,
    title: seo.title,
    description: seo.description,
    keywords: seo.keywords,
    h1: `${seo.heroHeadline} ${seo.heroSubline} - ${seo.siteName}`,
    intro: seo.aboutText,
    breadcrumbs: [
      { name: '首页', path: '/' },
    ],
    faqsForSchema: Array.isArray(seo.homeFaqs) && seo.homeFaqs.length ? seo.homeFaqs : HOME_SEO_FAQS,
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

/**
 * 生成符合 llms.txt 规范的站点概要（供 ChatGPT Search / Perplexity / Claude / Brave 等 AI 搜索引用）。
 */
export function buildLlmsTxt(siteOrigin, publicSeo, opts = {}) {
  const origin = String(siteOrigin || '').replace(/\/$/, '');
  const seo = publicSeo || buildPublicSiteSeo({});
  const peer = normalizeSiteOrigin(seo.alternateOrigin);
  const versionText = opts.appVersion ? `（当前构建：${opts.appVersion}）` : '';
  const nodeLine = seo.localeRole === 'china'
    ? `- 节点定位：中国大陆高速直连节点（${origin}）${peer ? `；海外国际节点：${peer}` : ''}`
    : seo.localeRole === 'global'
      ? `- 节点定位：海外及港澳台国际节点（${origin}）${peer ? `；中国大陆高速节点：${peer}` : ''}`
      : `- 站点地址：${origin || 'https://music.qqovo.cn'}`;

  const lines = [
    `# ${seo.siteName} — 免费在线多人同步听歌平台`,
    '',
    `> ${seo.description}`,
    '',
    '## 产品定位与核心特性',
    nodeLine,
    `- 开源仓库：${GITHUB_REPO_URL}${versionText}`,
    '- 费用与门槛：免费开源，无需强制下载客户端，打开浏览器输入昵称即可建房或进房一起听歌。',
    ...FEATURE_LIST.map((item) => `- ${item}`),
    '',
    '## 公开文档与核心入口',
    `- [首页大厅](${origin}/): 浏览公开听歌房间、一键创建私密或公开房间、输入 6 位房间号加入。`,
    `- [使用指南与常见问题](${origin}/guide): 三步上手教程、异地情侣/宿舍点歌场景、5 种播放模式对比（顺序播放、用户轮播、收藏随机、全房合拍、歌手随机）及 8 项常见问题解答。`,
    `- [客户端下载与多端同步](${origin}/download): 网页版（支持 PWA）、Windows 桌面端（桌面悬浮歌词与全局快捷收藏）、Android 客户端（原生媒体通知栏与息屏同步）及 iOS Safari 说明。`,
    `- [更新日志](${origin}/changelog): 最新版本动态与历史里程碑更新记录。`,
    `- [Sitemap](${origin}/sitemap.xml): 全站公开页面索引与多地区 hreflang 映射。`,
    '',
    '## 客户端直链与技术特性',
    `- Windows 桌面客户端：${origin}/downloads/openmusic-desktop-setup.exe`,
    `- Android 客户端 APK：${origin}/downloads/openmusic.apk`,
    '- 隐私策略：所有 /room/:id 听歌房间页与 /tv/:id 电视大屏页默认返回 X-Robots-Tag: noindex, nofollow，不被搜索引擎收录。',
    '',
  ];
  return lines.join('\n');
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
  const rawLastmod = String(opts.lastmod || '').trim();
  const lastmod = /^\d{4}-\d{2}-\d{2}$/.test(rawLastmod) ? rawLastmod : '';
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
      ...(lastmod ? [`    <lastmod>${escapeXml(lastmod)}</lastmod>`] : []),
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

function safeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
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

function resolveInLanguage(localeRole) {
  return localeRole === 'global' ? ['zh-Hans', 'zh-HK', 'zh-TW', 'zh-SG'] : 'zh-CN';
}

function buildStructuredDataGraph(origin, seo, routeSeo, opts = {}) {
  const baseUrl = origin ? `${origin}/` : '/';
  const pageUrl = origin ? `${origin}${routeSeo.path}` : routeSeo.path;
  const ogImageUrl = resolveAbsoluteAssetUrl(origin, seo.ogImage);
  const logoUrl = resolveAbsoluteAssetUrl(origin, '/favicon-512.png');
  const inLanguage = resolveInLanguage(seo.localeRole);
  const appVersion = String(opts.appVersion || '').trim();
  const builtAt = String(opts.builtAt || '').trim();

  const graph = [
    {
      '@type': 'WebSite',
      '@id': `${baseUrl}#website`,
      name: seo.siteName,
      alternateName: ['一起听歌', 'OpenMusic 一起听歌', '在线多人同步听歌'],
      url: baseUrl,
      inLanguage,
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
        width: 512,
        height: 512,
      },
      sameAs: [GITHUB_REPO_URL, GITHUB_RELEASES_URL],
    },
    {
      '@type': 'WebApplication',
      '@id': `${baseUrl}#webapp`,
      name: seo.siteName,
      alternateName: ['一起听歌', '多人听歌', '和朋友一起听歌', '点歌房'],
      description: seo.description,
      url: baseUrl,
      image: ogImageUrl,
      screenshot: ogImageUrl,
      applicationCategory: 'MusicApplication',
      operatingSystem: 'Web, Windows, Android, iOS, macOS',
      browserRequirements: 'Requires HTML5 & WebSocket support',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
      inLanguage,
      keywords: seo.keywords,
      featureList: seo.featureList,
      softwareHelp: { '@type': 'CreativeWork', url: origin ? `${origin}/guide` : '/guide' },
      downloadUrl: origin ? `${origin}/download` : '/download',
      ...(appVersion ? { softwareVersion: appVersion } : {}),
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

  if (routeSeo.pageType === 'guide') {
    graph.push({
      '@type': 'HowTo',
      '@id': `${pageUrl}#howto`,
      name: `如何使用 ${seo.siteName} 和朋友在线一起听歌`,
      description: routeSeo.description,
      inLanguage,
      totalTime: 'PT1M',
      estimatedCost: { '@type': 'MonetaryAmount', currency: 'CNY', value: '0' },
      step: GUIDE_STEPS.map((item, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: item.title,
        text: item.desc,
        url: `${pageUrl}#step-${item.step}`,
      })),
    });
  }

  if (routeSeo.pageType === 'download') {
    graph.push(
      {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl}#windows-app`,
        name: `${seo.siteName} Windows 桌面客户端`,
        applicationCategory: 'MusicApplication',
        operatingSystem: 'Windows 10, Windows 11',
        downloadUrl: origin ? `${origin}/downloads/openmusic-desktop-setup.exe` : '/downloads/openmusic-desktop-setup.exe',
        installUrl: pageUrl,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        ...(appVersion ? { softwareVersion: appVersion } : {}),
        featureList: ['系统级桌面悬浮歌词', '全局快捷收藏（Alt+Shift+L）', '房间互动轻闪提醒', '本机音频缓存加速'],
        publisher: { '@id': `${baseUrl}#organization` },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl}#android-app`,
        name: `${seo.siteName} Android 客户端`,
        applicationCategory: 'MusicApplication',
        operatingSystem: 'Android 8.0+',
        downloadUrl: origin ? `${origin}/downloads/openmusic.apk` : '/downloads/openmusic.apk',
        installUrl: pageUrl,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        ...(appVersion ? { softwareVersion: appVersion } : {}),
        featureList: ['原生媒体通知栏', '息屏后台持续同步听歌', '锁屏切歌与耳机线控'],
        publisher: { '@id': `${baseUrl}#organization` },
      },
    );
  }

  if (routeSeo.pageType === 'changelog') {
    graph.push({
      '@type': 'CollectionPage',
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      name: routeSeo.title,
      description: routeSeo.description,
      inLanguage,
      isPartOf: { '@id': `${baseUrl}#website` },
      ...(builtAt ? { dateModified: builtAt } : {}),
    });
  }

  if (Array.isArray(routeSeo.faqsForSchema) && routeSeo.faqsForSchema.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      mainEntity: routeSeo.faqsForSchema.map((item) => ({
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

function buildRouteSpecificSsrBody(origin, seo, routeSeo, opts = {}) {
  const peer = normalizeSiteOrigin(seo.alternateOrigin);
  const peerLabel = seo.localeRole === 'china' ? '海外国际线路' : seo.localeRole === 'global' ? '中国大陆高速站' : '镜像站点';
  const peerLink = peer && peer !== origin
    ? ` <a href="${escapeHtmlAttr(`${peer}${routeSeo.path}`)}" rel="alternate">${escapeHtmlText(peerLabel)}</a>`
    : '';
  const navHtml = `<nav aria-label="站点导航"><a href="/">首页大厅</a> <a href="/guide">使用指南与常见问题</a> <a href="/download">客户端下载</a> <a href="/changelog">更新日志</a> <a href="${escapeHtmlAttr(GITHUB_REPO_URL)}">GitHub 开源</a>${peerLink}</nav>`;

  if (routeSeo.pageType === 'guide') {
    const stepsHtml = GUIDE_STEPS.map(
      (s) => `<li id="step-${escapeHtmlAttr(s.step)}"><h3>${escapeHtmlText(s.title)}</h3><p>${escapeHtmlText(s.desc)}</p></li>`,
    ).join('');
    const scenariosHtml = GUIDE_SCENARIOS.map(
      (s) => `<article><h3>${escapeHtmlText(s.title)}</h3><p>${escapeHtmlText(s.desc)}</p></article>`,
    ).join('');
    const modesHtml = PLAY_MODES_GUIDE.map(
      (m) => `<tr><td>${escapeHtmlText(m.mode)}</td><td>${escapeHtmlText(m.scene)}</td><td>${escapeHtmlText(m.behavior)}</td></tr>`,
    ).join('');
    const faqHtml = routeSeo.faqsForSchema.map(
      (item) => `<dt>${escapeHtmlText(item.q)}</dt><dd>${escapeHtmlText(item.a)}</dd>`,
    ).join('');
    return [
      `<h1>${escapeHtmlText(routeSeo.h1)}</h1>`,
      `<p>${escapeHtmlText(routeSeo.intro)}</p>`,
      `<section><h2>三步开始多人实时同步听歌</h2><ol>${stepsHtml}</ol></section>`,
      `<section><h2>核心玩法与适用场景</h2>${scenariosHtml}</section>`,
      `<section><h2>五种房间播放模式对比</h2><table><thead><tr><th>播放模式</th><th>适用场景</th><th>排歌逻辑</th></tr></thead><tbody>${modesHtml}</tbody></table></section>`,
      `<section><h2>常见问题解答（FAQ）</h2><dl>${faqHtml}</dl></section>`,
      navHtml,
    ].join('\n        ');
  }

  if (routeSeo.pageType === 'download') {
    const tableHtml = PLATFORM_COMPARISON.map(
      (row) => `<tr><td>${escapeHtmlText(row.platform)}</td><td>${escapeHtmlText(row.install)}</td><td>${escapeHtmlText(row.sync)}</td><td>${escapeHtmlText(row.highlight)}</td></tr>`,
    ).join('');
    const faqHtml = routeSeo.faqsForSchema.map(
      (item) => `<dt>${escapeHtmlText(item.q)}</dt><dd>${escapeHtmlText(item.a)}</dd>`,
    ).join('');
    return [
      `<h1>${escapeHtmlText(routeSeo.h1)}</h1>`,
      `<p>${escapeHtmlText(routeSeo.intro)}</p>`,
      `<section><h2>官方下载渠道</h2><ul><li><a href="/">网页版（免安装即开即用）</a>：打开 Chrome、Edge 或 Safari 即可建房和分享链接，支持 PWA 添加到主屏幕。</li><li><a href="/downloads/openmusic-desktop-setup.exe">Windows 桌面客户端下载</a>：支持系统级桌面悬浮歌词、全局快捷收藏（Alt+Shift+L）与本机音频缓存。</li><li><a href="/downloads/openmusic.apk">Android 客户端 APK 下载</a>：内置原生媒体通知栏与后台音频服务，支持锁屏切歌与耳机线控。</li></ul></section>`,
      `<section><h2>多端功能对比</h2><table><thead><tr><th>端侧平台</th><th>安装方式</th><th>同步能力</th><th>核心优势</th></tr></thead><tbody>${tableHtml}</tbody></table></section>`,
      `<section><h2>客户端下载常见问题</h2><dl>${faqHtml}</dl></section>`,
      navHtml,
    ].join('\n        ');
  }

  if (routeSeo.pageType === 'changelog') {
    const releases = Array.isArray(opts.changelogReleases) && opts.changelogReleases.length > 0
      ? opts.changelogReleases
      : CHANGELOG_HIGHLIGHTS.map((entry) => ({
          version: entry.version,
          date: entry.date,
          url: GITHUB_RELEASES_URL,
          items: entry.items,
        }));
    const historyBlocks = releases.slice(0, 15).map(
      (entry) => `<article><h3>${escapeHtmlText(entry.version)}${entry.date ? `（${escapeHtmlText(entry.date)}）` : ''}</h3><ul>${(entry.items || []).map((item) => `<li>${escapeHtmlText(item)}</li>`).join('')}</ul></article>`,
    ).join('');
    return [
      `<h1>${escapeHtmlText(routeSeo.h1)}</h1>`,
      `<p>${escapeHtmlText(routeSeo.intro)}</p>`,
      `<section><h2>版本更新记录</h2>${historyBlocks}</section>`,
      navHtml,
    ].filter(Boolean).join('\n        ');
  }

  const featureItems = (seo.featureList || []).map((item) => `<li>${escapeHtmlText(item)}</li>`).join('');
  const faqItems = (routeSeo.faqsForSchema || []).map(
    (item) => `<dt>${escapeHtmlText(item.q)}</dt><dd>${escapeHtmlText(item.a)}</dd>`,
  ).join('');
  return [
    `<h1>${escapeHtmlText(routeSeo.h1)}</h1>`,
    `<p>${escapeHtmlText(routeSeo.intro)}</p>`,
    `<section><h2>${escapeHtmlText(seo.aboutTitle)}</h2><p>${escapeHtmlText(seo.aboutText)}</p><ul>${featureItems}</ul></section>`,
    `<section><h2>常见问题</h2><dl>${faqItems}</dl></section>`,
    navHtml,
  ].join('\n        ');
}

function buildBootstrapHtml(origin, seo, routeSeo, opts = {}) {
  const inner = buildRouteSpecificSsrBody(origin, seo, routeSeo, opts);
  return [
    '<div id="seo-bootstrap" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;">',
    '      <main>',
    `        ${inner}`,
    '      </main>',
    '    </div>',
  ].join('\n');
}

function buildNoscriptHtml(origin, seo, routeSeo, opts = {}) {
  const inner = buildRouteSpecificSsrBody(origin, seo, routeSeo, opts);
  return [
    '<noscript>',
    '      <div style="max-width:760px;margin:2rem auto;padding:0 1rem;font-family:system-ui,sans-serif;line-height:1.7;">',
    `        ${inner}`,
    '        <p>请启用 JavaScript 以加入房间并实时同步播放音乐。</p>',
    '      </div>',
    '    </noscript>',
  ].join('\n');
}

const BAIDU_PLACEHOLDER = '<!-- __BAIDU_SITE_VERIFICATION__ -->';
const HREFLANG_START = '<!-- __SEO_HREFLANG_START__ -->';
const HREFLANG_END = '<!-- __SEO_HREFLANG_END__ -->';
const SSR_STATE_PLACEHOLDER = '<!-- __SEO_SSR_STATE__ -->';
const VERIFY_META_ALL_RE = /\s*<meta\s+name=["'](?:baidu-site-verification|google-site-verification|msvalidate\.01|360-site-verification|sogou_site_verification|shenma-site-verification|bytedance-verification-code|yandex-verification)["']\s+content=["'][^"']*["']\s*\/?\s*>/gi;
const HREFLANG_LINK_RE = /\s*<link\s+rel=["']alternate["']\s+hreflang=["'][^"']+["']\s+href=["'][^"']*["']\s*\/?\s*>/gi;
const SSR_STATE_SCRIPT_RE = /\s*<script\s+type=["']application\/json["']\s+id=["']openmusic-ssr-state["'][^>]*>[\s\S]*?<\/script>/gi;

/**
 * 幂等注入完整服务端 SEO（标题、描述、绝对规范链、多引擎验证、双向 hreflang、JSON-LD、
 * 内联首屏水合状态及路由级语义化 SSR 正文）。
 * @param {string} html
 * @param {{
 *   siteOrigin?: string,
 *   baiduVerification?: string,
 *   seo?: ReturnType<typeof buildPublicSiteSeo>,
 *   pathname?: string,
 *   noindex?: boolean,
 *   preservePlaceholderWhenEmpty?: boolean,
 *   setupRequired?: boolean,
 *   appVersion?: string,
 *   builtAt?: string,
 *   releaseNotes?: string[],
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
  const robotsValue = opts.noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1';
  const htmlLang = seo.localeRole === 'global' ? 'zh-Hans' : 'zh-CN';
  const ogLocale = seo.localeRole === 'global' ? 'zh_HK' : 'zh_CN';

  let out = applySiteOriginToHtml(html, origin);

  // 0. <html lang> 精准匹配地区角色
  out = out.replace(/<html\s+lang=["'][^"']*["']/i, `<html lang="${htmlLang}"`);

  // 1. 基础 Meta 与 Title（幂等替换）
  out = replaceOrInsertHeadTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlText(routeSeo.title)}</title>`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']description["'][^>]*>/i, `<meta name="description" content="${escapeHtmlAttr(routeSeo.description)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']keywords["'][^>]*>/i, `<meta name="keywords" content="${escapeHtmlAttr(routeSeo.keywords)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']robots["'][^>]*>/i, `<meta name="robots" content="${robotsValue}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']application-name["'][^>]*>/i, `<meta name="application-name" content="${escapeHtmlAttr(seo.siteName)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']apple-mobile-web-app-title["'][^>]*>/i, `<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttr(seo.siteName)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']applicable-device["'][^>]*>/i, '<meta name="applicable-device" content="pc,mobile" />');
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']MobileOptimized["'][^>]*>/i, '<meta name="MobileOptimized" content="width" />');
  out = replaceOrInsertHeadTag(out, /<meta\s+name=["']HandheldFriendly["'][^>]*>/i, '<meta name="HandheldFriendly" content="true" />');
  out = replaceOrInsertHeadTag(out, /<meta\s+http-equiv=["']Cache-Control["']\s+content=["']no-transform["'][^>]*>/i, '<meta http-equiv="Cache-Control" content="no-transform" />');
  out = replaceOrInsertHeadTag(out, /<meta\s+http-equiv=["']Cache-Control["']\s+content=["']no-siteapp["'][^>]*>/i, '<meta http-equiv="Cache-Control" content="no-siteapp" />');
  out = replaceOrInsertHeadTag(out, /<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`);

  // 2. OpenGraph & Twitter Cards（始终使用绝对 URL 与真实图片尺寸）
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:locale["'][^>]*>/i, `<meta property="og:locale" content="${ogLocale}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:site_name["'][^>]*>/i, `<meta property="og:site_name" content="${escapeHtmlAttr(seo.siteName)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:title["'][^>]*>/i, `<meta property="og:title" content="${escapeHtmlAttr(routeSeo.title)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:description["'][^>]*>/i, `<meta property="og:description" content="${escapeHtmlAttr(routeSeo.description)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:url["'][^>]*>/i, `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image["'][^>]*>/i, `<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image:type["'][^>]*>/i, '<meta property="og:image:type" content="image/jpeg" />');
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image:width["'][^>]*>/i, '<meta property="og:image:width" content="1200" />');
  out = replaceOrInsertHeadTag(out, /<meta\s+property=["']og:image:height["'][^>]*>/i, '<meta property="og:image:height" content="636" />');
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

  // 5. 结构化数据 JSON-LD（按路由组装完整 @graph；移除旧独立 breadcrumb 脚本防止重复）
  const graphJson = safeJsonForScript(buildStructuredDataGraph(origin, seo, routeSeo, opts));
  const jsonLdTag = `<script type="application/ld+json" id="openmusic-json-ld">${graphJson}</script>`;
  out = out.replace(/\s*<script\s+type=["']application\/ld\+json["']\s+id=["']openmusic-breadcrumb-json-ld["'][^>]*>[\s\S]*?<\/script>/gi, '');
  out = replaceOrInsertHeadTag(
    out,
    /<script\s+type=["']application\/ld\+json["']\s+id=["']openmusic-json-ld["'][^>]*>[\s\S]*?<\/script>/i,
    jsonLdTag,
  );

  // 6. 内联首屏公开状态（让前端首帧零请求同步水合站点 SEO、双站 hreflang 与 setupRequired，避免爬虫水合覆盖）
  const ssrStatePayload = {
    seo,
    ...(typeof opts.setupRequired === 'boolean' ? { setupRequired: opts.setupRequired } : {}),
    ...(opts.appVersion ? { appVersion: String(opts.appVersion).trim() } : {}),
    ...(opts.builtAt ? { builtAt: String(opts.builtAt).trim() } : {}),
    ...(Array.isArray(opts.releaseNotes) ? { releaseNotes: opts.releaseNotes.slice(0, 12).map(String) } : {}),
    ...(routeSeo.pageType === 'changelog' && Array.isArray(opts.changelogReleases) && opts.changelogReleases.length > 0
      ? {
          changelogReleases: opts.changelogReleases.slice(0, 30).map((entry) => ({
            version: String(entry.version || ''),
            date: String(entry.date || ''),
            url: String(entry.url || ''),
            items: Array.isArray(entry.items) ? entry.items.slice(0, 6).map(String) : [],
          })),
        }
      : {}),
  };
  const ssrStateTag = `<script type="application/json" id="openmusic-ssr-state">${safeJsonForScript(ssrStatePayload)}</script>`;
  out = out.replace(SSR_STATE_SCRIPT_RE, '');
  if (out.includes(SSR_STATE_PLACEHOLDER)) {
    out = out.split(SSR_STATE_PLACEHOLDER).join(`${SSR_STATE_PLACEHOLDER}\n    ${ssrStateTag}`);
  } else {
    out = out.replace(/<\/head>/i, `    ${ssrStateTag}\n  </head>`);
  }

  // 7. 路由级语义化兜底正文 & noscript（让百度/360/搜狗/字节/AI 非 JS 爬虫读到与前端 100% 一致的完整正文）
  const bootstrapHtml = buildBootstrapHtml(origin, seo, routeSeo, opts);
  out = out.replace(/<div\s+id=["']seo-bootstrap["'][^>]*>[\s\S]*?<\/div>/i, bootstrapHtml);

  const noscriptHtml = buildNoscriptHtml(origin, seo, routeSeo, opts);
  out = out.replace(/<noscript>[\s\S]*?<\/noscript>/i, noscriptHtml);

  return out;
}
