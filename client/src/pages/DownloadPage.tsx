import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  Globe,
  MonitorDown,
  Smartphone,
} from 'lucide-react';
import { ANDROID_APK_URL } from '../lib/androidDownload';
import { WINDOWS_DESKTOP_CLIENT_URL } from '../lib/desktopDownload';
import {
  DOWNLOAD_FAQS,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

const CLIENTS = [
  {
    name: '网页版',
    tag: '免安装',
    icon: Globe,
    accent: 'text-rose-300 bg-rose-500/10',
    points: ['打开浏览器即用', '支持 PWA 添加桌面', '多系统浏览器通用'],
    action: { label: '立即打开', to: '/', primary: true },
  },
  {
    name: 'Windows 客户端',
    tag: '安装包',
    icon: MonitorDown,
    accent: 'text-sky-300 bg-sky-500/10',
    points: ['纯净任务栏悬浮歌词', '全局快捷收藏热键', '本机音频缓存加速'],
    action: { label: '下载安装版', href: WINDOWS_DESKTOP_CLIENT_URL, download: 'openmusic-desktop-setup.exe' },
  },
  {
    name: 'Android 客户端',
    tag: 'APK',
    icon: Smartphone,
    accent: 'text-emerald-300 bg-emerald-500/10',
    points: ['原生媒体栏与息屏同步', '双行桌面悬浮歌词', '听歌卡原生存系统相册'],
    action: { label: '下载 APK', href: ANDROID_APK_URL, download: 'openmusic.apk' },
  },
];

export default function DownloadPage() {
  const siteSeo = useSiteSeoConfig();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'download',
    title: `客户端下载（网页 / Windows / Android）${nodeTag} - ${siteSeo.siteName}`,
    description: `免费下载 ${siteSeo.siteName} Windows 任务栏歌词桌面端与正式签名 Android 客户端，或直接使用免安装网页版（PWA）。支持纯净任务栏歌词、安卓双行悬浮歌词、听歌卡原生存相册与跨设备实时同步一起听歌。`,
    keywords: `OpenMusic下载,一起听歌客户端,一起听歌桌面端,同步听歌App,任务栏歌词,桌面悬浮歌词,Android听歌房,${siteSeo.keywords}`,
    path: '/download',
    faqs: DOWNLOAD_FAQS,
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '客户端下载', path: '/download' },
    ],
  });

  const alternateLabel = siteSeo.localeRole === 'china'
    ? '海外国际站'
    : siteSeo.localeRole === 'global'
      ? '国内高速站'
      : '镜像站点';

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto max-w-3xl px-5 py-8 sm:px-6 sm:py-12">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4 text-sm">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            返回大厅
          </Link>
          <nav aria-label="页面导航" className="flex flex-wrap items-center gap-5 text-xs text-zinc-400">
            <Link to="/together" className="transition-colors hover:text-white">一起听场景</Link>
            <Link to="/compare" className="transition-colors hover:text-white">方案对比</Link>
            <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
            <Link to="/changelog" className="transition-colors hover:text-white">更新日志</Link>
            {siteSeo.alternateOrigin && (
              <a href={`${siteSeo.alternateOrigin}/download`} rel="alternate" className="transition-colors hover:text-white">
                {alternateLabel}
              </a>
            )}
          </nav>
        </header>

        <main className="space-y-12">
          <section className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                客户端下载
              </h1>
              <p className="mt-2 text-sm text-zinc-400">
                网页、Windows、Android 与 iOS 互通，进入同一房间号即可同步。
              </p>
            </div>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-zinc-400 transition-colors hover:text-white"
            >
              GitHub 历史包
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </section>

          <section aria-label="下载渠道" className="grid gap-4 sm:grid-cols-3">
            {CLIENTS.map((client) => {
              const Icon = client.icon;
              return (
                <article
                  key={client.name}
                  className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${client.accent}`}>
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-xs text-zinc-500">{client.tag}</span>
                    </div>
                    <h2 className="mt-4 text-base font-semibold text-white">{client.name}</h2>
                    <ul className="mt-3 space-y-2 text-sm text-zinc-400">
                      {client.points.map((point) => (
                        <li key={point} className="flex items-center gap-2">
                          <Check className="h-3.5 w-3.5 flex-shrink-0 text-zinc-500" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {'to' in client.action && client.action.to ? (
                    <Link
                      to={client.action.to}
                      className="mt-6 inline-flex items-center justify-center rounded-xl bg-netease-red px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
                    >
                      {client.action.label}
                    </Link>
                  ) : (
                    <a
                      href={client.action.href}
                      download={client.action.download}
                      className="mt-6 inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.1]"
                    >
                      <Download className="h-4 w-4" />
                      {client.action.label}
                    </a>
                  )}
                </article>
              );
            })}
          </section>

          <section aria-labelledby="download-faq-heading" className="space-y-4">
            <h2 id="download-faq-heading" className="text-base font-semibold text-white">
              常见问题
            </h2>
            <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.02]">
              {DOWNLOAD_FAQS.map((faq) => (
                <details key={faq.q} className="group px-5 py-3.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-zinc-200 transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                    <span>{faq.q}</span>
                    <ChevronDown className="h-4 w-4 flex-shrink-0 text-zinc-500 transition-transform duration-200 group-open:rotate-180" />
                  </summary>
                  <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                    {faq.a}
                  </p>
                </details>
              ))}
            </div>
          </section>
        </main>

        <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-5 text-xs text-zinc-500">
          <span>{siteSeo.siteName}</span>
          <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-4">
            <Link to="/" className="transition-colors hover:text-white">首页</Link>
            <Link to="/together" className="transition-colors hover:text-white">一起听场景</Link>
            <Link to="/compare" className="transition-colors hover:text-white">方案对比</Link>
            <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
            <Link to="/changelog" className="transition-colors hover:text-white">更新日志</Link>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-white">
              GitHub
            </a>
          </nav>
        </footer>
      </div>
    </div>
  );
}
