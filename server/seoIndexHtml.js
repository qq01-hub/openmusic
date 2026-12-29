/**
 * 将运行时 SEO（规范域、标题描述、多引擎验证、hreflang、结构化数据与首屏水合状态）
 * 注入 client/dist/index.html，供 Node 动态直出与 Nginx 静态直出场景使用。
 */
import fs from 'fs';
import path from 'path';
import {
  applySeoToHtml,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublicSiteSeo,
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSeoPathname,
  normalizeSiteOrigin,
} from './seoFiles.js';

const STAT_CHECK_INTERVAL_MS = 1000;
const MAX_HTML_CACHE_PATHS = 8;
const MAX_RENDERED_VARIANTS = 64;

const htmlCache = new Map();

function storeHtmlEntry(htmlPath, html, stat) {
  htmlCache.delete(htmlPath);
  const entry = {
    html,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    checkedAt: Date.now(),
    rendered: new Map(),
  };
  htmlCache.set(htmlPath, entry);
  while (htmlCache.size > MAX_HTML_CACHE_PATHS) {
    const oldestPath = htmlCache.keys().next().value;
    if (oldestPath === undefined) break;
    htmlCache.delete(oldestPath);
  }
  return entry;
}

function loadHtmlEntry(htmlPath) {
  const now = Date.now();
  const cached = htmlCache.get(htmlPath);
  if (cached && now - cached.checkedAt < STAT_CHECK_INTERVAL_MS) {
    return cached;
  }
  let stat;
  try {
    stat = fs.statSync(htmlPath);
  } catch {
    htmlCache.delete(htmlPath);
    return null;
  }
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    cached.checkedAt = now;
    return cached;
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  return storeHtmlEntry(htmlPath, html, stat);
}

function resolvePublicSeo(opts = {}) {
  if (opts.seo && typeof opts.seo === 'object') return opts.seo;
  if (opts.runtime && typeof opts.runtime === 'object') return buildPublicSiteSeo(opts.runtime);
  return buildPublicSiteSeo({
    seoBaiduVerification: opts.baiduVerification || '',
    seoCanonicalUrl: opts.siteOrigin || '',
  });
}

function seoCacheKey(seo, siteOrigin, pathname, noindex, extra = {}) {
  return JSON.stringify([
    siteOrigin || '',
    normalizeSeoPathname(pathname || '/'),
    Boolean(noindex),
    typeof extra.setupRequired === 'boolean' ? extra.setupRequired : null,
    extra.appVersion || '',
    extra.builtAt || '',
    Array.isArray(extra.releaseNotes) ? extra.releaseNotes.join('|') : '',
    Array.isArray(extra.changelogReleases)
      ? `${extra.changelogReleases.length}:${extra.changelogReleases[0]?.version || ''}`
      : '',
    seo.siteName,
    seo.title,
    seo.description,
    seo.keywords,
    seo.ogImage,
    Array.isArray(seo.sameAs) ? seo.sameAs.join('|') : '',
    seo.heroHeadline,
    seo.heroSubline,
    seo.aboutTitle,
    seo.aboutText,
    seo.alternateOrigin,
    seo.localeRole,
    seo.homeSnowThemeEnabled === true,
    seo.baiduVerification,
    seo.googleVerification,
    seo.bingVerification,
    seo.so360Verification,
    seo.sogouVerification,
    seo.shenmaVerification,
    seo.bytedanceVerification,
    seo.yandexVerification,
  ]);
}

/**
 * @param {string} clientDist
 * @param {{
 *   baiduVerification?: string,
 *   siteOrigin?: string,
 *   seo?: Record<string, unknown>,
 *   runtime?: Record<string, unknown>,
 *   setupRequired?: boolean,
 *   appVersion?: string,
 *   builtAt?: string,
 *   releaseNotes?: string[],
 * }} opts
 */
export function patchClientIndexHtml(clientDist, opts = {}) {
  const htmlPath = path.join(clientDist, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    htmlCache.delete(htmlPath);
    return { ok: false, error: 'index.html 不存在' };
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  const seo = resolvePublicSeo(opts);
  const next = applySeoToHtml(html, {
    seo,
    baiduVerification: opts.baiduVerification !== undefined ? opts.baiduVerification : seo.baiduVerification,
    siteOrigin: opts.siteOrigin || seo.canonicalUrl || '',
    pathname: '/',
    ...(typeof opts.setupRequired === 'boolean' ? { setupRequired: opts.setupRequired } : {}),
    ...(opts.appVersion ? { appVersion: opts.appVersion } : {}),
    ...(opts.builtAt ? { builtAt: opts.builtAt } : {}),
    ...(Array.isArray(opts.releaseNotes) ? { releaseNotes: opts.releaseNotes } : {}),
  });
  if (next === html) {
    try {
      storeHtmlEntry(htmlPath, html, fs.statSync(htmlPath));
    } catch {
      htmlCache.delete(htmlPath);
    }
    return { ok: true, unchanged: true };
  }
  fs.writeFileSync(htmlPath, next, 'utf8');
  try {
    storeHtmlEntry(htmlPath, next, fs.statSync(htmlPath));
  } catch {
    htmlCache.delete(htmlPath);
  }
  return { ok: true };
}

function writeTextIfChanged(filePath, content) {
  try {
    if (fs.existsSync(filePath) && fs.readFileSync(filePath, 'utf8') === content) {
      return false;
    }
  } catch {
    // 读取失败时直接覆盖写入
  }
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
}

/**
 * 同步生成 client/dist 下的静态 SEO / AI 索引文件（robots.txt、sitemap.xml、llms.txt、llms-full.txt），
 * 确保源码 + Nginx 静态直出或兜底回落时也能拿到最新域名与后台配置。
 * @param {string} clientDist
 * @param {{
 *   siteOrigin?: string,
 *   seo?: Record<string, unknown>,
 *   runtime?: Record<string, unknown>,
 *   appVersion?: string,
 *   builtAt?: string,
 *   lastmod?: string,
 *   releaseNotes?: string[],
 * }} opts
 */
export function syncClientSeoStaticFiles(clientDist, opts = {}) {
  if (!clientDist || !fs.existsSync(clientDist)) {
    return { ok: false, skipped: true };
  }
  const seo = resolvePublicSeo(opts);
  const origin = normalizeSiteOrigin(opts.siteOrigin || seo.canonicalUrl || '');
  if (!origin) {
    return { ok: true, skipped: true };
  }
  const lastmod = String(opts.lastmod || '').trim()
    || (typeof opts.builtAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(opts.builtAt) ? opts.builtAt.slice(0, 10) : '');
  const files = {
    'robots.txt': buildRobotsTxt(origin),
    'sitemap.xml': buildSitemapXml(origin, {
      alternateOrigin: seo.alternateOrigin,
      localeRole: seo.localeRole,
      lastmod,
    }),
    'llms.txt': buildLlmsTxt(origin, seo, {
      appVersion: opts.appVersion,
      builtAt: opts.builtAt,
    }),
    'llms-full.txt': buildLlmsFullTxt(origin, seo, {
      appVersion: opts.appVersion,
      builtAt: opts.builtAt,
      releaseNotes: opts.releaseNotes,
      changelogReleases: opts.changelogReleases,
    }),
  };
  let changed = 0;
  for (const [name, content] of Object.entries(files)) {
    if (writeTextIfChanged(path.join(clientDist, name), content)) {
      changed += 1;
    }
  }
  return { ok: true, changed, files: Object.keys(files) };
}

/**
 * @param {string} clientDist
 * @param {{
 *   baiduVerification?: string,
 *   siteOrigin?: string,
 *   seo?: Record<string, unknown>,
 *   runtime?: Record<string, unknown>,
 *   pathname?: string,
 *   noindex?: boolean,
 *   setupRequired?: boolean,
 *   appVersion?: string,
 *   builtAt?: string,
 *   releaseNotes?: string[],
 * }} opts
 * @returns {string | null}
 */
export function readClientIndexHtml(clientDist, opts = {}) {
  const htmlPath = path.join(clientDist, 'index.html');
  const entry = loadHtmlEntry(htmlPath);
  if (!entry) return null;
  const seo = resolvePublicSeo(opts);
  const siteOrigin = opts.siteOrigin || seo.canonicalUrl || '';
  const pathname = normalizeSeoPathname(opts.pathname || '/');
  const noindex = Boolean(opts.noindex);
  const extra = {
    setupRequired: typeof opts.setupRequired === 'boolean' ? opts.setupRequired : undefined,
    appVersion: opts.appVersion,
    builtAt: opts.builtAt,
    releaseNotes: opts.releaseNotes,
    changelogReleases: opts.changelogReleases,
  };
  const variantKey = seoCacheKey(seo, siteOrigin, pathname, noindex, extra);
  const cachedVariant = entry.rendered.get(variantKey);
  if (cachedVariant !== undefined) return cachedVariant;
  const rendered = applySeoToHtml(entry.html, {
    seo,
    baiduVerification: opts.baiduVerification !== undefined ? opts.baiduVerification : seo.baiduVerification,
    siteOrigin,
    pathname,
    noindex,
    ...extra,
  });
  entry.rendered.set(variantKey, rendered);
  while (entry.rendered.size > MAX_RENDERED_VARIANTS) {
    const oldestVariant = entry.rendered.keys().next().value;
    if (oldestVariant === undefined) break;
    entry.rendered.delete(oldestVariant);
  }
  return rendered;
}
