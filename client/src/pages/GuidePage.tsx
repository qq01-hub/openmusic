import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  Globe2,
  HelpCircle,
  Headphones,
  History,
  Lock,
  Music2,
  Radio,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  GITHUB_REPO_URL,
  GUIDE_STEPS,
  PLAY_MODES_GUIDE,
  usePageSeo,
  useSiteSeoConfig,
} from '../lib/seo';

const SCENARIOS = [
  {
    icon: Headphones,
    title: '异地情侣同步听歌',
    desc: '创建带访问密码的私密房间，告别“倒数三二一同时按播放”。切歌、暂停、进度拖拽与双语歌词毫秒级自动同步，睡前与异地陪伴更自然。',
  },
  {
    icon: Users,
    title: '宿舍室友与好友点歌房',
    desc: '切换「用户轮播」保证每人公平轮流播一首，或开启「全房合拍」自动融合在线成员收藏歌单，优先播放大家共同喜欢或同频的曲目。',
  },
  {
    icon: Radio,
    title: '歌手随机与沉浸大屏听歌',
    desc: '支持「歌手随机」按指定歌手与音源持续选歌（默认过滤伴奏与无关合唱），还可开启纯净视觉模式或电视大屏模式专注沉浸听歌。',
  },
  {
    icon: Lock,
    title: '跨设备互通与隐私保护',
    desc: '电脑、手机、平板无需安装同一款音乐 App，打开网页即可进入同一房间；所有房间页与电视页默认设置 noindex 禁止搜索引擎收录，保护私密空间。',
  },
];

export default function GuidePage() {
  const siteSeo = useSiteSeoConfig();
  const nodeTag = siteSeo.localeRole === 'china' ? '（国内站）' : siteSeo.localeRole === 'global' ? '（国际站）' : '';

  usePageSeo({
    pageType: 'guide',
    title: `一起听歌使用指南与常见问题${nodeTag} - ${siteSeo.siteName}`,
    description: `三步学会用 ${siteSeo.siteName} 和异地情侣、宿舍好友在线一起听歌：建房分享、多平台搜索点歌、5 种播放模式对比（用户轮播/全房合拍/歌手随机）、双语歌词同步与 8 大常见问题解答。`,
    keywords: `一起听歌教程,异地恋一起听歌怎么用,在线同步听歌指南,全房合拍,用户轮播,多人点歌房,${siteSeo.keywords}`,
    path: '/guide',
    faqs: siteSeo.faqs,
    breadcrumbs: [
      { name: '首页', path: '/' },
      { name: '使用指南', path: '/guide' },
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
              to="/download"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 transition-colors hover:border-white/20 hover:text-white"
            >
              <Download className="h-3.5 w-3.5" />
              客户端下载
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
                href={`${siteSeo.alternateOrigin}/guide`}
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
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-rose-500/25 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300">
              <Music2 className="h-3.5 w-3.5" />
              {siteSeo.siteName} 使用指南
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-4xl">
              {siteSeo.siteName} 一起听歌使用指南与常见问题
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-white/75 sm:text-base">
              {siteSeo.aboutText}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/"
                className="inline-flex items-center gap-2 rounded-full bg-netease-red px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-netease-red/90"
              >
                <Sparkles className="h-4 w-4" />
                立即打开大厅一起听歌
              </Link>
              <Link
                to="/download"
                className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-5 py-2.5 text-sm font-medium text-white/90 transition-colors hover:bg-white/[0.1]"
              >
                <Download className="h-4 w-4" />
                下载 Windows / Android 客户端
              </Link>
            </div>
          </section>

          <section aria-labelledby="guide-steps-heading" className="space-y-4">
            <h2 id="guide-steps-heading" className="text-xl font-bold text-white">
              三步开始多人实时同步听歌
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {GUIDE_STEPS.map((item) => (
                <article
                  key={item.step}
                  id={`step-${item.step}`}
                  className="rounded-2xl border border-white/10 bg-white/[0.025] p-5"
                >
                  <span className="font-mono text-xs font-semibold text-rose-400">STEP {item.step}</span>
                  <h3 className="mt-2 text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-white/65 sm:text-sm">{item.desc}</p>
                </article>
              ))}
            </div>
          </section>

          <section aria-labelledby="guide-scenarios-heading" className="space-y-4">
            <h2 id="guide-scenarios-heading" className="text-xl font-bold text-white">
              核心玩法与适用场景
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {SCENARIOS.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.title}
                    className="rounded-2xl border border-white/10 bg-white/[0.025] p-5"
                  >
                    <div className="flex items-center gap-2.5 text-white">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.07] text-rose-300">
                        <Icon className="h-4 w-4" />
                      </span>
                      <h3 className="text-base font-semibold">{item.title}</h3>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-white/65">{item.desc}</p>
                  </article>
                );
              })}
            </div>
          </section>

          <section aria-labelledby="guide-modes-heading" className="space-y-4">
            <h2 id="guide-modes-heading" className="text-xl font-bold text-white">
              五种房间播放模式对比
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.025]">
              <table className="w-full min-w-[560px] text-left text-xs sm:text-sm">
                <thead className="border-b border-white/10 bg-white/[0.03] text-white/80">
                  <tr>
                    <th className="px-4 py-3 font-semibold">播放模式</th>
                    <th className="px-4 py-3 font-semibold">适用场景</th>
                    <th className="px-4 py-3 font-semibold">排歌逻辑</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10 text-white/70">
                  {PLAY_MODES_GUIDE.map((row) => (
                    <tr key={row.mode}>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-white">{row.mode}</td>
                      <td className="px-4 py-3 leading-relaxed">{row.scene}</td>
                      <td className="px-4 py-3 leading-relaxed">{row.behavior}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="guide-faq-heading" className="space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-rose-400" />
              <h2 id="guide-faq-heading" className="text-xl font-bold text-white">
                常见问题解答（FAQ）
              </h2>
            </div>
            <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.025]">
              {siteSeo.faqs.map((faq) => (
                <div key={faq.q} className="p-5">
                  <h3 className="text-sm font-semibold text-white sm:text-base">{faq.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/70">{faq.a}</p>
                </div>
              ))}
            </div>
          </section>
        </main>

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-white/50">
          <span>{siteSeo.siteName} · 免费开源的在线多人同步听歌平台</span>
          <nav aria-label="页脚链接" className="flex flex-wrap items-center gap-4">
            <Link to="/" className="hover:text-white">首页大厅</Link>
            <Link to="/download" className="hover:text-white">客户端下载</Link>
            <Link to="/changelog" className="hover:text-white">更新日志</Link>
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
