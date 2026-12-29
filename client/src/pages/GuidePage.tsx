import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, Sparkles } from 'lucide-react';
import {
  GITHUB_REPO_URL,
  GUIDE_STEPS,
  PLAY_MODES_GUIDE,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

const SHORT_STEPS = [
  { step: '01', title: '建房或进房', desc: '输入昵称建房并分享链接，或填 6 位房间号直接加入。' },
  { step: '02', title: '搜索点歌', desc: '多平台曲库搜歌、导入歌单，或在热歌榜一键加入队列。' },
  { step: '03', title: '实时同频', desc: '进度、切歌、暂停与双语歌词毫秒级同步，边听边聊。' },
];

export default function GuidePage() {
  const siteSeo = useSiteSeoConfig();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'guide',
    title: `一起听歌使用指南与常见问题${nodeTag} - ${siteSeo.siteName}`,
    description: `三步学会用 ${siteSeo.siteName} 和异地情侣、宿舍好友在线一起听歌：建房分享、网易云/QQ/汽水/酷狗四源搜索点歌、5 种播放模式对比（用户轮播/全房合拍/歌手随机）、逐字双语歌词与 10 大常见问题解答。`,
    keywords: `一起听歌教程,异地恋一起听歌怎么用,在线同步听歌指南,全房合拍,用户轮播,多人点歌房,${siteSeo.keywords}`,
    path: '/guide',
    faqs: siteSeo.faqs,
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '使用指南', path: '/guide' },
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
            <Link to="/download" className="transition-colors hover:text-white">客户端下载</Link>
            <Link to="/changelog" className="transition-colors hover:text-white">更新日志</Link>
            {siteSeo.alternateOrigin && (
              <a href={`${siteSeo.alternateOrigin}/guide`} rel="alternate" className="transition-colors hover:text-white">
                {alternateLabel}
              </a>
            )}
          </nav>
        </header>

        <main className="space-y-12">
          <section className="flex flex-wrap items-end justify-between gap-5">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                使用指南
              </h1>
              <p className="mt-2 text-sm text-zinc-400">
                打开浏览器建房并分享链接，就能和朋友同步听同一首歌。
              </p>
            </div>
            <Link
              to="/"
              className="inline-flex items-center gap-2 rounded-full bg-netease-red px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
            >
              <Sparkles className="h-4 w-4" />
              打开大厅
            </Link>
          </section>

          <section aria-labelledby="guide-steps-heading" className="space-y-4">
            <h2 id="guide-steps-heading" className="text-base font-semibold text-white">
              三步开始
            </h2>
            <div className="grid gap-3.5 sm:grid-cols-3">
              {SHORT_STEPS.map((item, i) => (
                <article
                  key={item.step}
                  id={`step-${GUIDE_STEPS[i]?.step || item.step}`}
                  className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5"
                >
                  <span className="font-mono text-xs font-medium text-rose-400">{item.step}</span>
                  <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{item.desc}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="guide-modes-heading" className="space-y-4">
            <h2 id="guide-modes-heading" className="text-base font-semibold text-white">
              播放模式
            </h2>
            <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.02]">
              {PLAY_MODES_GUIDE.map((row) => (
                <div key={row.mode} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-baseline sm:gap-6">
                  <span className="w-24 flex-shrink-0 text-sm font-medium text-white">{row.mode}</span>
                  <p className="text-sm leading-relaxed text-zinc-400">{row.behavior}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="guide-faq-heading" className="space-y-4">
            <h2 id="guide-faq-heading" className="text-base font-semibold text-white">
              常见问题
            </h2>
            <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.02]">
              {siteSeo.faqs.map((faq) => (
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
