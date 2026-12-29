import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Sparkles } from 'lucide-react';
import {
  GITHUB_REPO_URL,
  TOGETHER_FAQS,
  TOGETHER_SCENARIOS,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

export default function TogetherPage() {
  const siteSeo = useSiteSeoConfig();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'together',
    title: `免费在线一起听歌网站：异地情侣、好友点歌与云自习场景${nodeTag} - ${siteSeo.siteName}`,
    description: `寻找免费的在线一起听歌网站？${siteSeo.siteName} 免下载打开浏览器即可建房，聚合网易云/QQ/汽水/酷狗四源曲库，满足异地情侣同步听歌、宿舍多人轮播点歌、云自习陪伴、办公纯净听歌、AI 识图点歌与客厅大屏聚会等 8 大场景。`,
    keywords: `一起听歌网站,异地恋一起听歌网站,在线同步听歌网页版,和朋友一起听歌,云自习听歌房,免费多人点歌房,AI点歌,${siteSeo.keywords}`,
    path: '/together',
    faqs: TOGETHER_FAQS,
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '一起听歌场景', path: '/together' },
    ],
  });

  const alternateLabel = siteSeo.localeRole === 'china'
    ? '海外国际站'
    : siteSeo.localeRole === 'global'
      ? '国内高速站'
      : '镜像站点';

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto max-w-4xl px-5 py-8 sm:px-6 sm:py-12">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4 text-sm">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            返回大厅
          </Link>
          <nav aria-label="页面导航" className="flex flex-wrap items-center gap-5 text-xs text-zinc-400">
            <Link to="/compare" className="transition-colors hover:text-white">方案对比</Link>
            <Link to="/guide" className="transition-colors hover:text-white">使用指南</Link>
            <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
            <Link to="/changelog" className="transition-colors hover:text-white">更新日志</Link>
            {siteSeo.alternateOrigin && (
              <a href={`${siteSeo.alternateOrigin}/together`} rel="alternate" className="transition-colors hover:text-white">
                {alternateLabel}
              </a>
            )}
          </nav>
        </header>

        <main className="space-y-12">
          <section className="flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-2xl">
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
                {siteSeo.siteName} 免费在线一起听歌场景指南
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400">
                不用下载同一款音乐 App，打开浏览器建房或输入 6 位房间号，就能和异地情侣、远方好友或自习同伴毫秒级同步听同一首歌。下面按 8 大高频使用场景整理了对应玩法与推荐播放模式。
              </p>
            </div>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-netease-red px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
            >
              <Sparkles className="h-4 w-4" />
              免费创建房间
            </Link>
          </section>

          <section aria-labelledby="together-scenarios-heading" className="space-y-4">
            <h2 id="together-scenarios-heading" className="text-base font-semibold text-white">
              八大高频一起听歌场景
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {TOGETHER_SCENARIOS.map((item) => (
                <article
                  key={item.id}
                  id={`scenario-${item.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-white">{item.title}</h3>
                      <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-zinc-300">
                        {item.audience}
                      </span>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                      <span className="font-medium text-zinc-300">常见痛点：</span>
                      {item.pain}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                      <span className="font-medium text-white">解决方案：</span>
                      {item.solution}
                    </p>
                  </div>
                  <p className="mt-4 border-t border-white/[0.06] pt-3 text-xs text-rose-300/90">
                    推荐播放模式：{item.recommendedMode}
                  </p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="together-faq-heading" className="space-y-4">
            <h2 id="together-faq-heading" className="text-base font-semibold text-white">
              常见问题解答
            </h2>
            <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.02]">
              {TOGETHER_FAQS.map((faq) => (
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
            <Link to="/compare" className="transition-colors hover:text-white">方案对比</Link>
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
