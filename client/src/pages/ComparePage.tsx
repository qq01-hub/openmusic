import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Sparkles } from 'lucide-react';
import {
  COMPARE_FAQS,
  COMPARE_PLATFORMS,
  GITHUB_REPO_URL,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

export default function ComparePage() {
  const siteSeo = useSiteSeoConfig();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'compare',
    title: `一起听歌网站对比：OpenMusic 网页版 vs 音乐 App / Spotify Jam / Watch2Gether / Discord${nodeTag} - ${siteSeo.siteName}`,
    description: `客观对比 6 大主流在线一起听歌方案：${siteSeo.siteName} 免安装网页点歌房、网易云/QQ音乐一起听、Spotify Jam、Watch2Gether、Discord 音乐机器人与 Syncplay，从跨平台曲库、同步模式、逐字歌词与开源自部署维度帮你快速选择。`,
    keywords: `一起听歌网站推荐,一起听歌软件对比,在线同步听歌对比,Watch2Gether音乐替代,Spotify Jam替代,免费点歌房推荐,${siteSeo.keywords}`,
    path: '/compare',
    faqs: COMPARE_FAQS,
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '方案对比', path: '/compare' },
    ],
  });

  const alternateLabel = siteSeo.localeRole === 'china'
    ? '海外国际站'
    : siteSeo.localeRole === 'global'
      ? '国内高速站'
      : '镜像站点';

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-6 sm:py-12">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4 text-sm">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            返回大厅
          </Link>
          <nav aria-label="页面导航" className="flex flex-wrap items-center gap-5 text-xs text-zinc-400">
            <Link to="/together" className="transition-colors hover:text-white">一起听歌场景</Link>
            <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
            <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
            <Link to="/changelog" className="transition-colors hover:text-white">更新日志</Link>
            {siteSeo.alternateOrigin && (
              <a href={`${siteSeo.alternateOrigin}/compare`} rel="alternate" className="transition-colors hover:text-white">
                {alternateLabel}
              </a>
            )}
          </nav>
        </header>

        <main className="space-y-12">
          <section className="flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
                在线一起听歌网站与主流方案对比
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                和异地情侣或朋友一起听歌，到底选网页版同步听歌房、音乐 App 自带“一起听”、Spotify Jam 还是 Watch2Gether / Discord / Syncplay？下面从安装门槛、曲库、同步模式、歌词互动与隐私开源五个维度做客观对比。
              </p>
            </div>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-netease-red px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
            >
              <Sparkles className="h-4 w-4" />
              立即体验网页版
            </Link>
          </section>

          <section aria-labelledby="compare-table-heading" className="space-y-4">
            <h2 id="compare-table-heading" className="text-base font-semibold text-white">
              主流在线一起听歌方案客观对比
            </h2>

            {/* 桌面端完整对比表 */}
            <div className="hidden overflow-x-auto rounded-2xl border border-white/[0.08] bg-white/[0.02] md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-zinc-300">
                    <th className="px-4 py-3.5 font-semibold">方案</th>
                    <th className="px-4 py-3.5 font-semibold">安装门槛</th>
                    <th className="px-4 py-3.5 font-semibold">曲库来源</th>
                    <th className="px-4 py-3.5 font-semibold">同步与播放模式</th>
                    <th className="px-4 py-3.5 font-semibold">聊天与歌词互动</th>
                    <th className="px-4 py-3.5 font-semibold">隐私与开源</th>
                    <th className="px-4 py-3.5 font-semibold">最适合人群</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.07]">
                  {COMPARE_PLATFORMS.map((row, index) => (
                    <tr key={row.name} className={index === 0 ? 'bg-rose-500/[0.04]' : undefined}>
                      <td className="px-4 py-3.5 font-medium text-white align-top">{row.name}</td>
                      <td className="px-4 py-3.5 leading-relaxed text-zinc-300 align-top">{row.install}</td>
                      <td className="px-4 py-3.5 leading-relaxed text-zinc-300 align-top">{row.catalog}</td>
                      <td className="px-4 py-3.5 leading-relaxed text-zinc-300 align-top">{row.syncAndModes}</td>
                      <td className="px-4 py-3.5 leading-relaxed text-zinc-300 align-top">{row.chatAndLyrics}</td>
                      <td className="px-4 py-3.5 leading-relaxed text-zinc-300 align-top">{row.privacyAndOpenSource}</td>
                      <td className="px-4 py-3.5 leading-relaxed text-zinc-300 align-top">{row.bestFor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 窄屏卡片视图 */}
            <div className="space-y-4 md:hidden">
              {COMPARE_PLATFORMS.map((row, index) => (
                <article
                  key={row.name}
                  className={`rounded-2xl border p-4 space-y-2 text-xs ${
                    index === 0
                      ? 'border-rose-400/25 bg-rose-500/[0.05]'
                      : 'border-white/[0.08] bg-white/[0.02]'
                  }`}
                >
                  <h3 className="text-sm font-semibold text-white">{row.name}</h3>
                  <p className="leading-relaxed text-zinc-300"><span className="text-zinc-400">安装门槛：</span>{row.install}</p>
                  <p className="leading-relaxed text-zinc-300"><span className="text-zinc-400">曲库来源：</span>{row.catalog}</p>
                  <p className="leading-relaxed text-zinc-300"><span className="text-zinc-400">同步与模式：</span>{row.syncAndModes}</p>
                  <p className="leading-relaxed text-zinc-300"><span className="text-zinc-400">聊天与歌词：</span>{row.chatAndLyrics}</p>
                  <p className="leading-relaxed text-zinc-300"><span className="text-zinc-400">隐私与开源：</span>{row.privacyAndOpenSource}</p>
                  <p className="leading-relaxed text-rose-200/90"><span className="text-zinc-400">最适合人群：</span>{row.bestFor}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="compare-faq-heading" className="space-y-4">
            <h2 id="compare-faq-heading" className="text-base font-semibold text-white">
              选型常见问题
            </h2>
            <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.02]">
              {COMPARE_FAQS.map((faq) => (
                <details key={faq.q} open className="group px-5 py-3.5">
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
          <span>{siteSeo.siteName} · 免费在线多人同步听歌</span>
          <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-4">
            <Link to="/" className="transition-colors hover:text-white">首页</Link>
            <Link to="/together" className="transition-colors hover:text-white">一起听歌场景</Link>
            <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
            <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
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
