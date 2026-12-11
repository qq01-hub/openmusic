import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Download, ExternalLink, Globe2, History, Sparkles } from 'lucide-react';
import {
  CHANGELOG_HIGHLIGHTS,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  getSsrReleaseMeta,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

export default function ChangelogPage() {
  const siteSeo = useSiteSeoConfig();
  const release = getSsrReleaseMeta();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'changelog',
    title: `更新日志与版本动态${nodeTag} - ${siteSeo.siteName}`,
    description: `查看 ${siteSeo.siteName} 免费在线一起听歌平台的最新功能更新、多端体验改进与同步播放优化记录，持续迭代网页版、Windows 桌面端与 Android 客户端。`,
    keywords: `OpenMusic更新日志,OpenMusic最新版本,一起听歌新功能,版本动态,${siteSeo.keywords}`,
    path: '/changelog',
    faqs: [],
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '更新日志', path: '/changelog' },
    ],
  });

  const alternateLabel = siteSeo.localeRole === 'china'
    ? '海外国际线路'
    : siteSeo.localeRole === 'global'
      ? '国内高速站'
      : '镜像站点';

  const builtDate = release.builtAt ? release.builtAt.slice(0, 10) : '';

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
              to="/download"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 transition-colors hover:border-white/20 hover:text-white"
            >
              <Download className="h-3.5 w-3.5" />
              客户端下载
            </Link>
            {siteSeo.alternateOrigin && (
              <a
                href={`${siteSeo.alternateOrigin}/changelog`}
                rel="alternate"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 transition-colors hover:border-white/20 hover:text-white"
              >
                <Globe2 className="h-3.5 w-3.5" />
                {alternateLabel}
              </a>
            )}
          </div>
        </header>

        <main className="space-y-8">
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-6 sm:p-8">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-500/25 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-300">
              <History className="h-3.5 w-3.5" />
              持续开源迭代
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
              {siteSeo.siteName} 更新日志与版本动态
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-white/75 sm:text-base">
              记录 OpenMusic 在线多人同步听歌平台的功能迭代、播放同步优化与多端客户端更新亮点。完整源码与历史发行版均公开托管在 GitHub。
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/"
                className="inline-flex items-center gap-2 rounded-full bg-netease-red px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
              >
                <Sparkles className="h-4 w-4" />
                立即体验最新版本
              </Link>
              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-5 py-2.5 text-sm font-medium text-white/90 transition-colors hover:bg-white/[0.1]"
              >
                <ExternalLink className="h-4 w-4" />
                查看 GitHub 全部发行版
              </a>
            </div>
          </section>

          {release.releaseNotes.length > 0 && (
            <section aria-labelledby="changelog-latest-heading" className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.05] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="changelog-latest-heading" className="text-lg font-bold text-white">
                  当前在线版本亮点
                </h2>
                <div className="flex items-center gap-2 text-xs text-white/60">
                  {release.appVersion && <span className="font-mono text-rose-300">{release.appVersion}</span>}
                  {builtDate && <span>更新于 {builtDate}</span>}
                </div>
              </div>
              <ul className="mt-4 space-y-2 text-sm leading-relaxed text-white/80">
                {release.releaseNotes.map((note) => (
                  <li key={note} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-rose-400" />
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="changelog-history-heading" className="space-y-4">
            <h2 id="changelog-history-heading" className="text-xl font-bold text-white">
              近期版本里程碑
            </h2>
            <div className="space-y-4">
              {CHANGELOG_HIGHLIGHTS.map((entry) => (
                <article key={entry.version} className="rounded-2xl border border-white/10 bg-white/[0.025] p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-white sm:text-lg">
                      {entry.version} · {entry.title}
                    </h3>
                    <span className="font-mono text-xs text-white/45">{entry.date}</span>
                  </div>
                  <ul className="mt-3 space-y-2 text-sm leading-relaxed text-white/70">
                    {entry.items.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-white/40" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </section>
        </main>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-white/50">
          <span>{siteSeo.siteName} · 免费开源的在线多人同步听歌平台</span>
          <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-4">
            <Link to="/" className="hover:text-white">首页大厅</Link>
            <Link to="/guide" className="hover:text-white">使用指南</Link>
            <Link to="/download" className="hover:text-white">客户端下载</Link>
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
