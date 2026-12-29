import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ChevronDown } from 'lucide-react';
import {
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  getSsrReleaseMeta,
  usePageSeo,
  useSiteSeoConfig,
  type ChangelogReleaseEntry,
} from '../lib/seo';

const INITIAL_VISIBLE = 12;

export default function ChangelogPage() {
  const siteSeo = useSiteSeoConfig();
  const ssrMeta = getSsrReleaseMeta();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  const [releases, setReleases] = useState<ChangelogReleaseEntry[]>(() => ssrMeta.changelogReleases);
  const [loading, setLoading] = useState(() => ssrMeta.changelogReleases.length === 0);
  const [showAll, setShowAll] = useState(false);

  usePageSeo({
    pageType: 'changelog',
    title: `更新日志与版本动态${nodeTag} - ${siteSeo.siteName}`,
    description: `查看 ${siteSeo.siteName} 同步自 GitHub Releases 的最新功能更新、体验改进与问题修复记录。`,
    keywords: `OpenMusic更新日志,OpenMusic最新版本,一起听歌新功能,版本动态,${siteSeo.keywords}`,
    path: '/changelog',
    faqs: [],
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '更新日志', path: '/changelog' },
    ],
  });

  useEffect(() => {
    let cancelled = false;
    fetch('/api/changelog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { releases?: ChangelogReleaseEntry[] } | null) => {
        if (cancelled) return;
        if (Array.isArray(data?.releases) && data.releases.length > 0) {
          setReleases(data.releases);
        }
      })
      .catch(() => {
        /* 失败时保留 SSR 数据 */
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const alternateLabel = siteSeo.localeRole === 'china'
    ? '海外国际站'
    : siteSeo.localeRole === 'global'
      ? '国内高速站'
      : '镜像站点';

  const visibleReleases = showAll ? releases : releases.slice(0, INITIAL_VISIBLE);
  const hasMore = !showAll && releases.length > INITIAL_VISIBLE;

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
            <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
            {siteSeo.alternateOrigin && (
              <a href={`${siteSeo.alternateOrigin}/changelog`} rel="alternate" className="transition-colors hover:text-white">
                {alternateLabel}
              </a>
            )}
          </nav>
        </header>

        <main>
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                更新日志
              </h1>
              <p className="mt-2 text-sm text-zinc-400">
                同步自 GitHub Releases 的真实版本记录。
              </p>
            </div>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-zinc-400 transition-colors hover:text-white"
            >
              GitHub 全部发行版
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          {loading ? (
            <div className="space-y-6">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-white/[0.03]" />
              ))}
            </div>
          ) : releases.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-8 text-center text-sm text-zinc-400">
              暂未读取到版本记录，请前往{' '}
              <a href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer" className="text-white underline underline-offset-4">
                GitHub Releases
              </a>{' '}
              查看完整历史。
            </div>
          ) : (
            <div className="relative border-l border-white/[0.08] pl-6 sm:pl-8">
              <div className="space-y-9">
                {visibleReleases.map((entry, idx) => (
                  <article key={entry.version} className="relative">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-[#09090b] sm:-left-[37px] ${
                        idx === 0 ? 'bg-netease-red' : 'bg-zinc-600'
                      }`}
                    />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <a
                        href={entry.url || `${GITHUB_RELEASES_URL}/tag/${encodeURIComponent(entry.version)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group inline-flex items-center gap-1.5 font-mono text-lg font-semibold text-white transition-colors hover:text-rose-300"
                      >
                        {entry.version}
                        <ArrowUpRight className="h-3.5 w-3.5 text-zinc-500 transition-colors group-hover:text-rose-300" />
                      </a>
                      {idx === 0 && (
                        <span className="rounded-full bg-netease-red/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                          最新
                        </span>
                      )}
                      {entry.date && (
                        <time dateTime={entry.date} className="font-mono text-xs text-zinc-500">
                          {entry.date}
                        </time>
                      )}
                    </div>

                    {entry.items.length > 0 && (
                      <ul className="mt-3 space-y-2 text-sm leading-relaxed text-zinc-300">
                        {entry.items.map((item) => (
                          <li key={item} className="flex items-start gap-2.5">
                            <span aria-hidden="true" className="mt-2 h-1 w-1 flex-shrink-0 rounded-full bg-zinc-500" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>

              {hasMore && (
                <div className="mt-10">
                  <button
                    type="button"
                    onClick={() => setShowAll(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
                  >
                    展开更早版本（共 {releases.length} 版）
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </main>

        <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-5 text-xs text-zinc-500">
          <span>{siteSeo.siteName}</span>
          <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-4">
            <Link to="/" className="transition-colors hover:text-white">首页</Link>
            <Link to="/together" className="transition-colors hover:text-white">一起听场景</Link>
            <Link to="/compare" className="transition-colors hover:text-white">方案对比</Link>
            <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
            <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-white">
              GitHub
            </a>
          </nav>
        </footer>
      </div>
    </div>
  );
}
