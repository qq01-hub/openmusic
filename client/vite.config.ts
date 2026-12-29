import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { compression } from 'vite-plugin-compression2';
import { constants as zlibConstants } from 'node:zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  applySeoToHtml,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublicSiteSeo,
  buildRobotsTxt,
  buildSitemapXml,
  resolveDevSiteOrigin,
  resolvePrimarySiteOrigin,
} from '../server/seoFiles.js';
import { CHANGELOG_HISTORY } from '../server/changelogHistory.js';
import { buildAppVersionMeta, writeVersionJson } from '../scripts/app-version.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appVersionMeta = buildAppVersionMeta();
const seoSemanticVersion = CHANGELOG_HISTORY[0]?.version || appVersionMeta.version;
const seoChangelogReleases = CHANGELOG_HISTORY.slice(0, 8);
// 生产静态资源默认生成 Brotli/Gzip，Node 直出时也能复用，部署到 Nginx 时可直接忽略。
const shouldPrecompress = process.env.OPENMUSIC_PRECOMPRESS !== 'false';

/** 构建期规范主域：优先 SITE_CANONICAL_URL，否则 CLIENT_URL 首项 */
const BUILD_SITE_ORIGIN = resolvePrimarySiteOrigin(
  process.env.CLIENT_URL || '',
  process.env.SITE_CANONICAL_URL || '',
);

function seoDevMiddleware() {
  return {
    name: 'openmusic-seo-dev',
    enforce: 'pre' as const,
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0];
        if (pathname !== '/sitemap.xml' && pathname !== '/robots.txt' && pathname !== '/llms.txt' && pathname !== '/.well-known/llms.txt' && pathname !== '/llms-full.txt') {
          next();
          return;
        }

        const origin = resolveDevSiteOrigin(req);
        const body = pathname === '/robots.txt'
          ? buildRobotsTxt(origin)
          : (pathname === '/llms.txt' || pathname === '/.well-known/llms.txt')
            ? buildLlmsTxt(origin, buildPublicSiteSeo({}), { appVersion: seoSemanticVersion, builtAt: appVersionMeta.builtAt })
            : pathname === '/llms-full.txt'
              ? buildLlmsFullTxt(origin, buildPublicSiteSeo({}), {
                  appVersion: seoSemanticVersion,
                  builtAt: appVersionMeta.builtAt,
                  releaseNotes: appVersionMeta.notes,
                  changelogReleases: seoChangelogReleases,
                })
              : buildSitemapXml(origin, { lastmod: appVersionMeta.builtAt.slice(0, 10) });
        res.setHeader('Content-Type', pathname === '/sitemap.xml' ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8');
        res.end(body);
      });
    },
    transformIndexHtml: {
      order: 'pre' as const,
      handler(html: string, ctx: { server?: unknown }) {
        // 仅开发服务器替换；生产构建交给 seoBuildPlugin，避免写成 localhost
        if (!ctx.server) return html;
        return applySeoToHtml(html, {
          siteOrigin: resolveDevSiteOrigin({ headers: { host: 'localhost:5173' } }),
          baiduVerification: process.env.SITE_BAIDU_VERIFICATION || '',
        });
      },
    },
  };
}

/** 构建产物写入 version.json，供 /api/app-version 与更新检测使用 */
function appVersionPlugin(): Plugin {
  return {
    name: 'openmusic-app-version',
    apply: 'build',
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir || path.join(__dirname, 'dist');
      const filePath = writeVersionJson(outDir, appVersionMeta);
      console.log(`[app-version] ${appVersionMeta.buildId} → ${filePath}`);
      console.log(`  forcePrompt: ${appVersionMeta.forcePrompt ? 'yes' : 'no'}`);
      if (appVersionMeta.notes.length) {
        for (const note of appVersionMeta.notes) {
          console.log(`  - ${note}`);
        }
      }
    },
  };
}

/** 生产构建：绝对 URL 注入 + 静态 robots/sitemap 托底 */
function seoBuildPlugin(): Plugin {
  return {
    name: 'openmusic-seo-build',
    apply: 'build',
    transformIndexHtml(html) {
      console.log(BUILD_SITE_ORIGIN
        ? `[seo] site origin → ${BUILD_SITE_ORIGIN}`
        : '[seo] SITE_CANONICAL_URL 未配置；保留占位符交由服务端按当前站点规范域注入。');
      const withSeo = applySeoToHtml(html, {
        siteOrigin: BUILD_SITE_ORIGIN,
        baiduVerification: process.env.SITE_BAIDU_VERIFICATION || '',
        preservePlaceholderWhenEmpty: true,
      });
      return withSeo;
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir || path.join(__dirname, 'dist');
      if (!BUILD_SITE_ORIGIN) return;
      fs.writeFileSync(path.join(outDir, 'robots.txt'), buildRobotsTxt(BUILD_SITE_ORIGIN), 'utf8');
      fs.writeFileSync(
        path.join(outDir, 'sitemap.xml'),
        buildSitemapXml(BUILD_SITE_ORIGIN, { lastmod: appVersionMeta.builtAt.slice(0, 10) }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(outDir, 'llms.txt'),
        buildLlmsTxt(BUILD_SITE_ORIGIN, buildPublicSiteSeo({}), {
          appVersion: seoSemanticVersion,
          builtAt: appVersionMeta.builtAt,
        }),
        'utf8',
      );
      fs.writeFileSync(
        path.join(outDir, 'llms-full.txt'),
        buildLlmsFullTxt(BUILD_SITE_ORIGIN, buildPublicSiteSeo({}), {
          appVersion: seoSemanticVersion,
          builtAt: appVersionMeta.builtAt,
          releaseNotes: appVersionMeta.notes,
          changelogReleases: seoChangelogReleases,
        }),
        'utf8',
      );
      console.log(`[seo] wrote robots.txt, sitemap.xml, llms.txt & llms-full.txt → ${BUILD_SITE_ORIGIN}`);
    },
  };
}

function qfaceDevCachePlugin(): Plugin {
  return {
    name: 'openmusic-qface-dev-cache',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0] || '';
        if (pathname.startsWith('/qface/') || pathname.startsWith('/desk-pet/')) {
          // 开发态也给长缓存，避免刷新表情弹框反复拉 APNG
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
        next();
      });
    },
  };
}

/** 开发态托管已外置到仓库根 static/ 的大资源（desk-pet/qface/vendor），URL 与生产一致 */
function staticAssetsDevPlugin(): Plugin {
  const staticRoot = path.join(__dirname, '..', 'static');
  const mime: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.apng': 'image/apng',
    '.svg': 'image/svg+xml',
    '.webm': 'video/webm',
    '.woff2': 'font/woff2',
    '.zip': 'application/zip',
    '.txt': 'text/plain; charset=utf-8',
  };
  return {
    name: 'openmusic-static-assets-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = decodeURIComponent(req.url?.split('?')[0] || '');
        if (!/^\/(desk-pet|qface|vendor)\//.test(pathname)) {
          next();
          return;
        }
        const filePath = path.join(staticRoot, pathname);
        if (!filePath.startsWith(staticRoot + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          next();
          return;
        }
        res.setHeader('Content-Type', mime[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify(appVersionMeta.buildId),
    __APP_VERSION_NOTES__: JSON.stringify(appVersionMeta.notes),
  },
  plugins: [
    react(),
    seoDevMiddleware(),
    qfaceDevCachePlugin(),
    staticAssetsDevPlugin(),
    seoBuildPlugin(),
    appVersionPlugin(),
    ...(shouldPrecompress
      ? [compression({
          threshold: 1024,
          algorithms: [
            ['gzip', { level: 6 }],
            ['brotliCompress', { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5, [zlibConstants.BROTLI_PARAM_LGWIN]: 20 } }],
          ],
          scheduler: { limit: 1, isHighMemory: () => true },
          skipIfLargerOrEqual: true,
        })]
      : []),
  ],
  build: {
    target: 'es2020',
    minify: 'esbuild',
    cssMinify: true,
    reportCompressedSize: false,
    // AntD 仅由后台路由懒加载；稳定 vendor 约 937KB minified / 301KB gzip。
    chunkSizeWarningLimit: 950,
    modulePreload: {
      polyfill: false,
    },
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        manualChunks(id) {
          if (id.includes('node_modules') && id.includes('@babel/runtime')) {
            // @babel/runtime 的 helper 是跨包共享的底层模块（react-window、antd 生态等都在用）。
            // 若不单独成桶，Rollup 会把被多方共享的 helper 并进 antd-vendor，
            // 于是所有用到 helper 的 chunk 都被迫静态 import antd-vendor，
            // 再经 hoistTransitiveImports 摊进首屏 modulepreload（实测 antd 占首屏 gzip 的 56%）。
            // 单独成桶后，非后台 chunk 只依赖这个几 KB 的小桶，antd 回到仅 Admin/Setup 懒加载。
            return 'shared-vendor';
          }
          if (!id.includes('node_modules')) {
            // 业务组件交由 Rollup 按 React.lazy 路由自然分包（ChatPanel / QueuePanel 已在 Room 内懒加载），
            // 避免手动业务 chunk 与入口共享 store/lib 时被 Rollup 反向合并，导致 400KB+ 聊天/队列代码混入首屏 modulepreload。
            return;
          }
          if (id.includes('/echarts/') || id.includes('/zrender/')) {
            return 'admin-charts';
          }
          if (id.includes('/framer-motion/') || id.includes('/motion-dom/') || id.includes('/motion-utils/')) {
            return 'admin-motion';
          }
          if (id.includes('@ant-design/icons')) {
            return 'antd-icons';
          }
          if (id.includes('antd/locale')) {
            return 'antd-locale';
          }
          if (id.includes('/antd/es/')) {
            // AntD 内部组件互相引用，按组件名拆桶会形成循环 chunk；保持单一稳定 vendor。
            return 'antd-vendor';
          }
          if (id.includes('@react-three')) {
            return 'react-three-vendor';
          }
          if (id.includes('/three/')) {
            return 'three-vendor';
          }
          if (id.includes('@mediapipe')) {
            return 'mediapipe-vendor';
          }
          if (id.includes('socket.io-client')) {
            return 'socket-vendor';
          }
          if (id.includes('lucide-react')) {
            return 'icons-vendor';
          }
          if (id.includes('zustand')) {
            return 'zustand-vendor';
          }
          if (id.includes('react-window')) {
            return 'window-vendor';
          }
          if (
            id.includes('react-dom')
            || id.includes('react-router')
            || /[/\\]react[/\\]/.test(id)
          ) {
            return 'react-vendor';
          }
        },
      },
    },
  },
  esbuild: {
    drop: ['debugger'],
    legalComments: 'none',
  },
  optimizeDeps: {
    // 仅以应用入口 index.html 作为扫描起点：默认的 **/*.html 会连带扫描
    // public/vendor 下由 Wallpaper Engine 预打包的成品 JS（内部含可选
    // require('@emotion/is-prop-valid')），冷启动预构建时会直接报依赖缺失。
    entries: ['index.html'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: false },
      '/wx-proxy': { target: 'http://localhost:4000', changeOrigin: false },
      '/cgi-bin': { target: 'http://localhost:4000', changeOrigin: false },
      '/socket.io': {
        target: 'http://localhost:4000',
        ws: true,
        changeOrigin: false,
      },
    },
  },
});
