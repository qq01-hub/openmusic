import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Download,
  Globe,
  Globe2,
  HelpCircle,
  History,
  MonitorDown,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { ANDROID_APK_URL } from '../lib/androidDownload';
import { WINDOWS_DESKTOP_CLIENT_URL } from '../lib/desktopDownload';
import {
  DOWNLOAD_FAQS,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  PLATFORM_COMPARISON,
  getSsrReleaseMeta,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

export default function DownloadPage() {
  const siteSeo = useSiteSeoConfig();
  const release = getSsrReleaseMeta();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'download',
    title: `客户端下载（网页 / Windows / Android）${nodeTag} - ${siteSeo.siteName}`,
    description: `免费下载 ${siteSeo.siteName} Windows 桌面客户端与 Android 客户端，或直接使用免安装网页版。支持桌面悬浮歌词、全局快捷收藏、锁屏媒体控制与跨设备实时同步一起听歌。`,
    keywords: `OpenMusic下载,一起听歌客户端,一起听歌桌面端,同步听歌App,桌面悬浮歌词,Android听歌房,${siteSeo.keywords}`,
    path: '/download',
    faqs: DOWNLOAD_FAQS,
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '客户端下载', path: '/download' },
    ],
  });

  const alternateLabel = siteSeo.localeRole === 'china'
    ? '海外国际线路'
    : siteSeo.localeRole === 'global'
      ? '国内高速站'
      : '镜像站点';

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-white/80 transition-colors hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            返回房间大厅
          </Link>
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/60">
            <Link
              to="/guide"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 transition-colors hover:border-white/20 hover:text-white"
            >
              <BookOpen className="h-3.5 w-3.5" />
              使用指南
            </Link>
            <Link
              to="/changelog"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 transition-colors hover:border-white/20 hover:text-white"
            >
              <History className="h-3.5 w-3.5" />
              更新日志
            </Link>
            {siteSeo.alternateOrigin && (
              <a
                href={`${siteSeo.alternateOrigin}/download`}
                rel="alternate"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 transition-colors hover:border-white/20 hover:text-white"
              >
                <Globe2 className="h-3.5 w-3.5" />
                {alternateLabel}
              </a>
            )}
          </div>
        </header>

        <main className="space-y-10">
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/60">
              <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 font-medium text-emerald-300">
                免费开源 · 多端同步
              </span>
              {release.appVersion && (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 font-mono text-white/70">
                  当前构建：{release.appVersion}
                </span>
              )}
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-4xl">
              {siteSeo.siteName} 客户端下载与多端同步说明
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-white/75 sm:text-base">
              无论你使用电脑浏览器、Windows 桌面端、Android 手机还是 iOS Safari，都能进入同一个房间实时同步收听、共同点歌并实时互动。
            </p>
          </section>

          <section aria-label="下载渠道" className="grid gap-4 sm:grid-cols-3">
            <article className="flex flex-col justify-between rounded-2xl border border-rose-500/25 bg-rose-500/[0.06] p-5">
              <div>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
                  <Globe className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-lg font-semibold text-white">网页版（免安装）</h2>
                <p className="mt-2 text-xs leading-relaxed text-white/70 sm:text-sm">
                  打开 Chrome、Edge 或 Safari 即可建房和分享链接，跨平台即点即听，无需下载安装，支持 PWA 添加到主屏幕。
                </p>
              </div>
              <Link
                to="/"
                className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-netease-red px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
              >
                <Sparkles className="h-4 w-4" />
                立即使用网页版
              </Link>
            </article>

            <article className="flex flex-col justify-between rounded-2xl border border-sky-500/25 bg-sky-500/[0.06] p-5">
              <div>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
                  <MonitorDown className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-lg font-semibold text-white">Windows 桌面客户端</h2>
                <p className="mt-2 text-xs leading-relaxed text-white/70 sm:text-sm">
                  支持系统级桌面悬浮歌词、全局快捷收藏（Alt+Shift+L）、房间点赞与同频动态轻闪提示及本机音频缓存加速。
                </p>
              </div>
              <a
                href={WINDOWS_DESKTOP_CLIENT_URL}
                download="openmusic-desktop-setup.exe"
                className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl border border-sky-400/35 bg-sky-500/20 px-4 py-2.5 text-sm font-semibold text-sky-200 transition-colors hover:bg-sky-500/30"
              >
                <Download className="h-4 w-4" />
                下载 Windows 安装版
              </a>
            </article>

            <article className="flex flex-col justify-between rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.06] p-5">
              <div>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                  <Smartphone className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-lg font-semibold text-white">Android 客户端</h2>
                <p className="mt-2 text-xs leading-relaxed text-white/70 sm:text-sm">
                  内置原生媒体通知栏与后台音频服务，支持锁屏切歌、耳机线控及熄屏持续同步收听，通勤与睡前听歌更稳定。
                </p>
              </div>
              <a
                href={ANDROID_APK_URL}
                download="openmusic.apk"
                className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/20 px-4 py-2.5 text-sm font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/30"
              >
                <Download className="h-4 w-4" />
                下载 Android APK
              </a>
            </article>
          </section>

          <section aria-labelledby="download-compare-heading" className="space-y-4">
            <h2 id="download-compare-heading" className="text-xl font-bold text-white">
              多端功能对比
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.025]">
              <table className="w-full min-w-[600px] text-left text-xs sm:text-sm">
                <thead className="border-b border-white/10 bg-white/[0.03] text-white/80">
                  <tr>
                    <th className="px-4 py-3 font-semibold">端侧平台</th>
                    <th className="px-4 py-3 font-semibold">安装方式</th>
                    <th className="px-4 py-3 font-semibold">同步能力</th>
                    <th className="px-4 py-3 font-semibold">核心优势</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 text-white/70">
                  {PLATFORM_COMPARISON.map((row) => (
                    <tr key={row.platform}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-white">{row.platform}</td>
                      <td className="whitespace-nowrap px-4 py-3">{row.install}</td>
                      <td className="whitespace-nowrap px-4 py-3">{row.sync}</td>
                      <td className="px-4 py-3 leading-relaxed">{row.highlight}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="download-faq-heading" className="space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-sky-400" />
              <h2 id="download-faq-heading" className="text-xl font-bold text-white">
                客户端下载常见问题
              </h2>
            </div>
            <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.025]">
              {DOWNLOAD_FAQS.map((faq) => (
                <div key={faq.q} className="p-5">
                  <h3 className="text-sm font-semibold text-white sm:text-base">{faq.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/70">{faq.a}</p>
                </div>
              ))}
            </div>
          </section>
        </main>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-white/50">
          <span>{siteSeo.siteName} · 跨设备实时同步听歌</span>
          <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-4">
            <Link to="/" className="hover:text-white">首页大厅</Link>
            <Link to="/guide" className="hover:text-white">使用指南</Link>
            <Link to="/changelog" className="hover:text-white">更新日志</Link>
            <a href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white">GitHub Releases</a>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white">GitHub 开源</a>
            {siteSeo.alternateOrigin && (
              <a href={`${siteSeo.alternateOrigin}/`} rel="alternate" className="hover:text-white">
                {alternateLabel}
              </a>
            )}
          </nav>
        </footer>
      </div>
    </div>
  );
}
