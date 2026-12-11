import { useEffect, useState } from 'react';
import { fetchWithTimeout } from '../api/http';
import { applySiteFeatures } from '../stores/siteFeaturesStore';
import { isPureModeDisguiseActive } from './roomPureMode';

export const SITE_NAME = 'OpenMusic';
export const GITHUB_REPO_URL = 'https://github.com/qq01-hub/openmusic';

export const DEFAULT_TITLE = '一起听歌 - 和喜欢的人 听同一首歌 | OpenMusic';
export const DEFAULT_DESCRIPTION =
  'OpenMusic 是一款免费的在线一起听歌平台，支持多人实时同步播放、共同点歌与边听边聊。无论情侣异地、室友宿舍还是远方好友，只需创建房间并分享链接，就能同步听同一首歌。支持全网曲库搜索与歌词实时滚动，打开浏览器即可使用，无需下载安装客户端。';
export const DEFAULT_KEYWORDS =
  '一起听歌,多人听歌,和朋友一起听歌,在线一起听歌,情侣一起听歌,异地一起听歌,同步听歌,点歌房,OpenMusic';

export const DEFAULT_HERO_HEADLINE = '和喜欢的人';
export const DEFAULT_HERO_SUBLINE = '听同一首歌';
export const DEFAULT_ABOUT_TITLE = '关于 OpenMusic';
export const DEFAULT_ABOUT_TEXT =
  'OpenMusic 是免费的在线多人同步听歌平台。打开浏览器创建房间并分享链接，异地情侣、远方好友或宿舍室友即可实时同步进度、共同点歌、边看滚动歌词边聊天，支持网页即用及 Windows / Android 客户端。';

const FEATURE_LIST = [
  '多人房间进度实时同步，异地远程同频听同一首歌',
  '支持多平台曲库搜索、轮流点歌、全房合拍与歌手随机',
  '实时滚动双语歌词、桌面悬浮歌词与房间聊天互动',
  '免费打开浏览器即用，同时提供 Windows 桌面端与 Android 客户端',
];

export const SEO_FAQS: { q: string; a: string }[] = [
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

export type SeoLocaleRole = 'default' | 'china' | 'global';

export type SiteSeoConfig = {
  siteName: string;
  title: string;
  description: string;
  keywords: string;
  canonicalUrl: string;
  alternateOrigin: string;
  localeRole: SeoLocaleRole;
  baiduVerification: string;
  googleVerification: string;
  bingVerification: string;
  so360Verification: string;
  sogouVerification: string;
  shenmaVerification: string;
  bytedanceVerification: string;
  yandexVerification: string;
  ogImage: string;
  heroHeadline: string;
  heroSubline: string;
  aboutTitle: string;
  aboutText: string;
  homeSnowThemeEnabled: boolean;
  featureList: string[];
  faqs: { q: string; a: string }[];
};

let remoteSeo: SiteSeoConfig | null = null;
let remoteSeoPromise: Promise<SiteSeoConfig | null> | null = null;

function normalizeLocaleRole(raw: unknown): SeoLocaleRole {
  const value = String(raw || '').trim().toLowerCase();
  return value === 'china' || value === 'global' ? value : 'default';
}

function builtinSeo(): SiteSeoConfig {
  return {
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    keywords: DEFAULT_KEYWORDS,
    canonicalUrl: '',
    alternateOrigin: '',
    localeRole: 'default',
    baiduVerification: '',
    googleVerification: '',
    bingVerification: '',
    so360Verification: '',
    sogouVerification: '',
    shenmaVerification: '',
    bytedanceVerification: '',
    yandexVerification: '',
    ogImage: '/og-cover.jpg',
    heroHeadline: DEFAULT_HERO_HEADLINE,
    heroSubline: DEFAULT_HERO_SUBLINE,
    aboutTitle: DEFAULT_ABOUT_TITLE,
    aboutText: DEFAULT_ABOUT_TEXT,
    homeSnowThemeEnabled: false,
    featureList: FEATURE_LIST,
    faqs: SEO_FAQS,
  };
}

export function getActiveSeo(): SiteSeoConfig {
  return remoteSeo || builtinSeo();
}

export async function fetchSiteSeo(force = false): Promise<SiteSeoConfig> {
  if (!force && remoteSeo) return remoteSeo;
  if (!force && remoteSeoPromise) {
    const cached = await remoteSeoPromise;
    return cached || getActiveSeo();
  }

  remoteSeoPromise = (async () => {
    try {
      const res = await fetchWithTimeout('/api/site-seo', { method: 'GET' }, 5000);
      if (!res.ok) return null;
      const data = await res.json() as Partial<SiteSeoConfig>;
      const next: SiteSeoConfig = {
        ...builtinSeo(),
        siteName: String(data.siteName || '').trim() || SITE_NAME,
        title: String(data.title || '').trim() || DEFAULT_TITLE,
        description: String(data.description || '').trim() || DEFAULT_DESCRIPTION,
        keywords: String(data.keywords || '').trim() || DEFAULT_KEYWORDS,
        canonicalUrl: String(data.canonicalUrl || '').trim().replace(/\/$/, ''),
        alternateOrigin: String(data.alternateOrigin || '').trim().replace(/\/$/, ''),
        localeRole: normalizeLocaleRole(data.localeRole),
        baiduVerification: String(data.baiduVerification || '').trim(),
        googleVerification: String(data.googleVerification || '').trim(),
        bingVerification: String(data.bingVerification || '').trim(),
        so360Verification: String(data.so360Verification || '').trim(),
        sogouVerification: String(data.sogouVerification || '').trim(),
        shenmaVerification: String(data.shenmaVerification || '').trim(),
        bytedanceVerification: String(data.bytedanceVerification || '').trim(),
        yandexVerification: String(data.yandexVerification || '').trim(),
        ogImage: String(data.ogImage || '').trim() || '/og-cover.jpg',
        heroHeadline: String(data.heroHeadline || '').trim() || DEFAULT_HERO_HEADLINE,
        heroSubline: String(data.heroSubline || '').trim() || DEFAULT_HERO_SUBLINE,
        aboutTitle: String(data.aboutTitle || '').trim() || DEFAULT_ABOUT_TITLE,
        aboutText: String(data.aboutText || '').trim() || DEFAULT_ABOUT_TEXT,
        homeSnowThemeEnabled: data.homeSnowThemeEnabled === true,
        featureList: Array.isArray(data.featureList) && data.featureList.length
          ? data.featureList.map(String)
          : FEATURE_LIST,
        faqs: Array.isArray(data.faqs) && data.faqs.length
          ? data.faqs.map((item) => ({
            q: String((item as { q?: string }).q || '').trim(),
            a: String((item as { a?: string }).a || '').trim(),
          })).filter((item) => item.q && item.a)
          : SEO_FAQS,
      };
      remoteSeo = next;
      applySiteFeatures({ homeSnowThemeEnabled: next.homeSnowThemeEnabled });
      return next;
    } catch {
      return null;
    } finally {
      remoteSeoPromise = null;
    }
  })();

  const loaded = await remoteSeoPromise;
  return loaded || getActiveSeo();
}

export interface PageSeoOptions {
  title?: string;
  description?: string;
  keywords?: string;
  path?: string;
  image?: string;
  noindex?: boolean;
  includeFaqSchema?: boolean;
  breadcrumbs?: { name: string; path: string }[];
}

/** 优先后台规范域，否则当前访问域 */
export function getSiteOrigin(): string {
  const canonical = getActiveSeo().canonicalUrl;
  if (canonical) return canonical;
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin;
  }
  return '';
}

function upsertMeta(name: string, content: string, attribute: 'name' | 'property' = 'name') {
  let el = document.head.querySelector(`meta[${attribute}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attribute, name);
    document.head.appendChild(el);
  }
  el.content = content;
}

function syncVerificationMeta(name: string, content: string) {
  if (!remoteSeo) return;
  if (!content) {
    document.head.querySelector(`meta[name="${name}"]`)?.remove();
    return;
  }
  upsertMeta(name, content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
}

function syncHreflangLinks(origin: string, path: string, seo: SiteSeoConfig, noindex: boolean) {
  document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
  if (noindex || !origin || !seo.alternateOrigin || seo.alternateOrigin === origin || seo.localeRole === 'default') {
    return;
  }
  if (path !== '/' && path !== '/guide' && path !== '/download') return;
  const cnOrigin = seo.localeRole === 'china' ? origin : seo.alternateOrigin;
  const globalOrigin = seo.localeRole === 'global' ? origin : seo.alternateOrigin;
  const entries = [
    ['zh-CN', `${cnOrigin}${path}`],
    ['zh-HK', `${globalOrigin}${path}`],
    ['zh-TW', `${globalOrigin}${path}`],
    ['zh-SG', `${globalOrigin}${path}`],
    ['x-default', `${globalOrigin}${path}`],
  ] as const;
  for (const [hreflang, href] of entries) {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.hreflang = hreflang;
    link.href = href;
    document.head.appendChild(link);
  }
}

function resolveOgImage(origin: string, ogImage: string) {
  if (/^https?:\/\//i.test(ogImage)) return ogImage;
  const path = ogImage.startsWith('/') ? ogImage : `/${ogImage}`;
  return origin ? `${origin}${path}` : path;
}

function upsertJsonLd(
  origin: string,
  path: string,
  seo: SiteSeoConfig,
  options: { includeFaqSchema: boolean; breadcrumbs: { name: string; path: string }[] },
) {
  const baseUrl = `${origin}/`;
  const pageUrl = `${origin}${path}`;
  const ogImageUrl = resolveOgImage(origin, seo.ogImage);
  const logoUrl = resolveOgImage(origin, '/favicon-512.png');

  const graph: Record<string, unknown>[] = [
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
      logo: { '@type': 'ImageObject', url: logoUrl },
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
      itemListElement: options.breadcrumbs.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.name,
        item: `${origin}${crumb.path}`,
      })),
    },
  ];

  if (options.includeFaqSchema && seo.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      mainEntity: seo.faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
  }

  document.getElementById('openmusic-breadcrumb-json-ld')?.remove();

  const appId = 'openmusic-json-ld';
  let appEl = document.getElementById(appId) as HTMLScriptElement | null;
  if (!appEl) {
    appEl = document.createElement('script');
    appEl.id = appId;
    appEl.type = 'application/ld+json';
    document.head.appendChild(appEl);
  }
  appEl.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}

export function buildPageTitle(pageTitle?: string) {
  const seo = getActiveSeo();
  if (!pageTitle) return seo.title;
  if (pageTitle.includes(seo.siteName) || pageTitle.includes(SITE_NAME)) return pageTitle;
  return `${pageTitle} - ${seo.siteName}`;
}

export function applyPageSeo(options: PageSeoOptions = {}) {
  if (typeof document === 'undefined') return;

  const seo = getActiveSeo();
  const title = buildPageTitle(options.title);
  const description = options.description || seo.description;
  const keywords = options.keywords || seo.keywords;
  const origin = getSiteOrigin();
  const path = options.path ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const url = origin ? `${origin}${path}` : path;
  const image = options.image || resolveOgImage(origin, seo.ogImage);
  const noindex = Boolean(options.noindex);
  const robots = noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large';

  if (!isPureModeDisguiseActive()) {
    document.title = title;
  }
  upsertMeta('description', description);
  upsertMeta('keywords', keywords);
  upsertMeta('robots', robots);
  upsertMeta('application-name', seo.siteName);
  upsertMeta('apple-mobile-web-app-title', seo.siteName);

  syncVerificationMeta('baidu-site-verification', seo.baiduVerification);
  syncVerificationMeta('google-site-verification', seo.googleVerification);
  syncVerificationMeta('msvalidate.01', seo.bingVerification);
  syncVerificationMeta('360-site-verification', seo.so360Verification);
  syncVerificationMeta('sogou_site_verification', seo.sogouVerification);
  syncVerificationMeta('shenma-site-verification', seo.shenmaVerification);
  syncVerificationMeta('bytedance-verification-code', seo.bytedanceVerification);
  syncVerificationMeta('yandex-verification', seo.yandexVerification);

  if (origin) {
    upsertLink('canonical', url);
    syncHreflangLinks(origin, path, seo, noindex);
    upsertJsonLd(origin, path, seo, {
      includeFaqSchema: options.includeFaqSchema ?? (path === '/' || path === '/guide'),
      breadcrumbs: options.breadcrumbs || [{ name: '首页', path: '/' }],
    });
  }

  upsertMeta('og:title', title, 'property');
  upsertMeta('og:description', description, 'property');
  if (origin) upsertMeta('og:url', url, 'property');
  upsertMeta('og:image', image, 'property');
  upsertMeta('og:image:alt', `${seo.siteName} - ${seo.heroHeadline} ${seo.heroSubline}`, 'property');
  upsertMeta('og:type', 'website', 'property');
  upsertMeta('og:locale', 'zh_CN', 'property');
  upsertMeta('og:site_name', seo.siteName, 'property');

  upsertMeta('twitter:card', 'summary_large_image');
  upsertMeta('twitter:title', title);
  upsertMeta('twitter:description', description);
  upsertMeta('twitter:image', image);
}

export function usePageSeo(options: PageSeoOptions) {
  const { title, description, keywords, path, image, noindex, includeFaqSchema, breadcrumbs } = options;
  const breadcrumbsKey = breadcrumbs ? JSON.stringify(breadcrumbs) : '';

  useEffect(() => {
    let cancelled = false;
    const parsedBreadcrumbs = breadcrumbsKey ? (JSON.parse(breadcrumbsKey) as { name: string; path: string }[]) : undefined;
    const nextOptions: PageSeoOptions = {
      title,
      description,
      keywords,
      path,
      image,
      noindex,
      includeFaqSchema,
      breadcrumbs: parsedBreadcrumbs,
    };
    void fetchSiteSeo().then(() => {
      if (!cancelled) applyPageSeo(nextOptions);
    });
    applyPageSeo(nextOptions);
    return () => {
      cancelled = true;
      applyPageSeo();
    };
  }, [title, description, keywords, path, image, noindex, includeFaqSchema, breadcrumbsKey]);
}

/** 首页等需要展示后台 SEO 与展示配置的组件 */
export function useSiteSeoConfig(options?: { refreshOnMount?: boolean }): SiteSeoConfig {
  const refreshOnMount = options?.refreshOnMount === true;
  const [seo, setSeo] = useState<SiteSeoConfig>(() => getActiveSeo());
  useEffect(() => {
    let cancelled = false;
    void fetchSiteSeo(refreshOnMount).then((next) => {
      if (!cancelled) setSeo(next);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshOnMount]);
  return seo;
}

/** React 成功启动后交由各页面输出可见标题，避免与静态兜底 h1 重复。 */
export function removeSeoBootstrap() {
  const el = document.getElementById('seo-bootstrap');
  el?.remove();
}
