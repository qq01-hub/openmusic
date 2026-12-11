/**
 * 将运行时 SEO（规范域、标题描述、多引擎验证、hreflang、结构化数据与首屏水合状态）
 * 注入 client/dist/index.html，供 Node 动态直出与 Nginx 静态直出场景使用。
 */
import fs from 'fs';
import path from 'path';
import { applySeoToHtml, buildPublicSiteSeo, normalizeSeoPathname } from './seoFiles.js';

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
