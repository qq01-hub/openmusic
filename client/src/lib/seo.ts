import { useEffect, useState } from 'react';
import { fetchWithTimeout } from '../api/http';
import { applySiteFeatures } from '../stores/siteFeaturesStore';
import { isPureModeDisguiseActive } from './roomPureMode';

export const SITE_NAME = 'OpenMusic';
export const GITHUB_REPO_URL = 'https://github.com/qq01-hub/openmusic';
export const GITHUB_RELEASES_URL = 'https://github.com/qq01-hub/openmusic/releases';
export const DOCKER_HUB_URL = 'https://hub.docker.com/r/w3126197382/openmusic';
export const LICENSE_URL = 'https://github.com/qq01-hub/openmusic/blob/main/LICENSE';
export const ENTITY_DISAMBIGUATION =
  'OpenMusic（在线一起听歌平台）是一款免费开源的网页端多人实时同步听歌与在线点歌房工具，面向异地情侣、远方好友与宿舍室友，打开浏览器即可共享播放进度、跨平台搜索点歌与边听边聊（与 IRCAM OpenMusic 作曲软件及 AI 音乐生成模型无关）。';

export const DEFAULT_TITLE = '一起听歌 - 和喜欢的人 听同一首歌 | OpenMusic';
export const DEFAULT_DESCRIPTION =
  'OpenMusic 是一款免费的在线一起听歌平台，支持多人实时同步播放、共同点歌与边听边聊。无论情侣异地、室友宿舍还是远方好友，只需创建房间并分享链接，就能同步听同一首歌。支持全网曲库搜索与歌词实时滚动，打开浏览器即可使用，无需下载安装客户端。';
export const DEFAULT_KEYWORDS =
  '一起听歌,在线一起听歌,一起听歌网站,多人听歌,和朋友一起听歌,异地情侣一起听歌,同步听歌网站,多人点歌房,桌面悬浮歌词,OpenMusic';

export const DEFAULT_HERO_HEADLINE = '和喜欢的人';
export const DEFAULT_HERO_SUBLINE = '听同一首歌';
export const DEFAULT_ABOUT_TITLE = '关于 OpenMusic';
export const DEFAULT_ABOUT_TEXT =
  'OpenMusic 是免费的在线多人同步听歌平台。打开浏览器创建房间并分享链接，异地情侣、远方好友或宿舍室友即可实时同步进度、共同点歌、边看滚动歌词边聊天，支持网页即用及 Windows / Android 客户端。';

const FEATURE_LIST = [
  '多人房间进度毫秒级实时同步，异地远程同频听同一首歌',
  '免费免下载，打开浏览器建房或输入 6 位房间号即可加入',
  '支持多平台曲库搜索、歌单导入、用户轮播、全房合拍与歌手随机',
  '实时滚动双语歌词、房间实时聊天互动与内置 AI 自然语言点歌助手',
  '提供沉浸舞台视觉、办公纯净伪装模式与 Windows 桌面悬浮歌词',
  '网页版、Windows 桌面端、Android 客户端互通，且代码开源支持 Docker 自部署',
];

export const GUIDE_STEPS: { step: string; title: string; desc: string }[] = [
  {
    step: '01',
    title: '创建或加入一起听歌房间',
    desc: '在首页输入昵称后点击「创建房间」，可自定义房间名称与可选访问密码；或输入 6 位房间号、直接点击好友分享的链接加入。',
  },
  {
    step: '02',
    title: '多平台曲库搜索与共同点歌',
    desc: '进入房间后在顶部搜索栏查找歌曲、歌手或导入歌单，也可在左侧热歌榜与「本房精选」一键点歌，播放队列实时同步给全房成员。',
  },
  {
    step: '03',
    title: '毫秒级同步播放与实时互动',
    desc: '播放进度、切歌、暂停、拖拽与双语歌词偏移全房自动校准；右侧聊天室支持文字、表情包、图片与 @ 提醒，点赞和同频收藏触发实时动效。',
  },
];

export const PLAY_MODES_GUIDE: { mode: string; scene: string; behavior: string }[] = [
  {
    mode: '顺序播放',
    scene: '适合双人听歌、按序听专辑或精心排好歌单顺序的房间。',
    behavior: '严格按队列先后顺序播放，新点歌曲排在队尾，房主与管理员支持拖拽调序和置顶。',
  },
  {
    mode: '用户轮播',
    scene: '适合宿舍、群聊、多人聚会点歌房，防止单人刷屏霸榜。',
    behavior: '按点歌成员轮流穿插出歌，确保房间里每位成员点的歌都能公平轮到。',
  },
  {
    mode: '收藏随机',
    scene: '适合长期挂房或不知道点什么歌时的轻松漫游。',
    behavior: '队列播完后自动从成员收藏曲库中随机补歌，避免房间冷场断播。',
  },
  {
    mode: '全房合拍',
    scene: '适合情侣或好友寻找共同品味与惊喜歌单。',
    behavior: '自动融合当前在线成员的收藏曲库，优先挑选多人都收藏或风格接近的歌曲播放。',
  },
  {
    mode: '歌手随机',
    scene: '适合某位歌手的专场歌单或循环重温。',
    behavior: '按指定歌手与平台自动筛选曲目连续播放，默认过滤伴奏、纯音乐与无关合唱版本。',
  },
];

export const HOME_SEO_FAQS: { q: string; a: string }[] = [
  {
    q: '怎么和朋友在线一起听歌？',
    a: '打开 OpenMusic 点击「创建房间」，把 6 位房间号或链接发给朋友。对方在浏览器打开即可实时同步播放进度，一起搜索点歌、看滚动歌词和聊天。',
  },
  {
    q: '异地情侣怎么同步听同一首歌？',
    a: '双方进入同一个房间后，服务端会自动校准毫秒级播放进度，切歌、暂停、拖拽进度全房同步，还可为私密房间设置访问密码。',
  },
  {
    q: '需要下载客户端吗？手机和电脑能一起用吗？',
    a: '不需要下载，手机和电脑直接用浏览器打开即可一起听歌；如需桌面悬浮歌词或全局快捷收藏，也支持下载 Windows 桌面端与 Android 客户端。',
  },
  {
    q: '支持哪些点歌和播放模式？',
    a: '支持多平台曲库搜索、歌单导入、热歌榜与「本房精选」，并提供顺序播放、用户轮播、收藏随机、全房合拍与歌手随机等模式。',
  },
];

export const SEO_FAQS: { q: string; a: string }[] = [
  ...HOME_SEO_FAQS,
  {
    q: '支持实时双语歌词和桌面悬浮歌词吗？',
    a: '支持。网页端与移动端内置实时滚动歌词和外语歌双语对照翻译，可手动微调歌词偏移；安装 Windows 桌面客户端后还可开启系统级桌面悬浮歌词与全局快捷收藏（Alt+Shift+L）。',
  },
  {
    q: 'OpenMusic 收费吗？需要注册账号才能用吗？',
    a: 'OpenMusic 完全免费且代码开源（GitHub 公开仓库）。访客只需输入昵称即可直接建房或进房听歌；注册或第三方登录后可云端同步收藏歌单并管理自己创建的房间。',
  },
  {
    q: '国内高速站和海外国际站有什么区别？',
    a: '国内高速站（music.qqovo.cn）面向中国大陆网络直连优化，延迟更低；海外国际站（qqovo.top）面向港澳台、新加坡及海外华人访问优化。两端功能一致，可根据所在地区就近选用。',
  },
  {
    q: '手机息屏或切换后台时怎么保持不断播？',
    a: 'Android 用户建议安装官方 Android 客户端，内置原生媒体通知栏与后台音频服务，支持锁屏切歌与耳机线控；iPhone / iPad 用户建议直接使用 Safari 原生标签页打开网页版，可获得最稳定的锁屏音频焦点控制。',
  },
];

export const DOWNLOAD_FAQS: { q: string; a: string }[] = [
  {
    q: '网页版、Windows 桌面端和 Android 客户端可以进入同一个房间吗？',
    a: '完全可以。所有端共用同一套实时同步协议，电脑浏览器、Windows 客户端、Android App 与 iPhone Safari 可以随时进入同一个 6 位房间号实时同步听歌。',
  },
  {
    q: 'Windows 安装包提示 SmartScreen 未知发布者怎么办？',
    a: 'OpenMusic 为开源免费软件，安装包由 GitHub Actions 自动构建发布。如 Windows Defender SmartScreen 弹出提示，点击「更多信息 → 仍要运行」即可，也可前往 GitHub Releases 核对构建记录。',
  },
  {
    q: 'Android 安装 APK 后如何在锁屏界面切歌？',
    a: '安装并打开 Android 客户端进入房间播放歌曲后，系统通知栏与锁屏界面会自动显示当前歌曲封面、标题及播放/切歌控制，并支持蓝牙耳机按键控制。',
  },
  {
    q: 'Mac 或 iOS 有独立客户端吗？',
    a: 'Mac 和 iOS 设备无需安装客户端，直接通过 Safari 或 Chrome 打开网页版即可享受完整同步听歌体验，并支持通过浏览器「添加到主屏幕」像 App 一样一键启动。',
  },
];

export const PLATFORM_COMPARISON: { platform: string; install: string; sync: string; highlight: string }[] = [
  {
    platform: '网页版（Chrome / Edge / Safari）',
    install: '免安装，打开即用',
    sync: '毫秒级全房同步',
    highlight: '支持 PWA 添加到主屏幕、分享链接即刻进房、全平台通用',
  },
  {
    platform: 'Windows 桌面客户端',
    install: '约 10MB 轻量安装包',
    sync: '毫秒级全房同步',
    highlight: '系统级桌面悬浮歌词、全局快捷收藏（Alt+Shift+L）、房间互动轻闪与本机音频缓存',
  },
  {
    platform: 'Android 客户端（APK）',
    install: '官方直装 APK',
    sync: '毫秒级全房同步',
    highlight: '原生媒体通知栏、息屏后台持续同步播放、锁屏切歌与耳机线控',
  },
  {
    platform: 'iOS / macOS（Safari 网页版）',
    install: '免安装，支持添加到主屏幕',
    sync: '毫秒级全房同步',
    highlight: '原生锁屏媒体卡片控制、流畅滚动双语歌词与深色液态玻璃观感',
  },
];

export const CHANGELOG_HIGHLIGHTS: { version: string; date: string; title: string; items: string[] }[] = [
  {
    version: 'v3.7.x',
    date: '2026-12',
    title: '多端指南、歌词翻译容错与同步听歌体验升级',
    items: [
      '新增公开「使用指南与常见问题」「客户端下载与多端同步说明」与「更新日志」页面，便于新用户快速上手',
      '优化歌词翻译过滤规则与多平台音源超时降级策略，外语歌与热门曲目播放更稳定',
      '完善双语歌词显示、桌面端液态玻璃工具栏与播放队列交互细节',
    ],
  },
  {
    version: 'v3.6.x',
    date: '2026-11',
    title: '全房合拍、歌手随机与房内互动动效',
    items: [
      '推出「全房合拍」播放模式，自动融合在线成员收藏歌单并优先播放同频曲目',
      '新增「歌手随机」选歌模式，默认过滤伴奏与无关合唱，支持按音源精准点歌',
      '支持房间点赞与同频收藏实时动效、Windows 桌面悬浮歌词与全局快捷收藏（Alt+Shift+L）',
    ],
  },
  {
    version: 'v3.5.x',
    date: '2026-10',
    title: '毫秒级时钟校准、Android 原生媒体栏与歌单导入',
    items: [
      '重构多人房间播放同步与网络抖动平滑校准机制，降低异地跨网延迟感知',
      '发布 Android 客户端原生媒体通知栏与后台音频服务，支持锁屏切歌与耳机线控',
      '支持多平台曲库搜索、歌单批量导入、热歌榜一键点歌及私密房间访问密码保护',
    ],
  },
];

export const TOGETHER_SCENARIOS: {
  id: string;
  title: string;
  audience: string;
  pain: string;
  solution: string;
  recommendedMode: string;
}[] = [
  {
    id: 'couple',
    title: '异地情侣同步听歌',
    audience: '异地恋 / 跨国情侣',
    pain: '传统聊天软件连麦播歌容易不同步、一方用网易云另一方用 QQ 音乐无法互相拉房。',
    solution: '在 OpenMusic 创建带访问密码的私密房间并分享链接，双方打开浏览器即可毫秒级同步播放进度、暂停、拖拽与双语滚动歌词，还可以边听边聊、点赞触发同频动效。',
    recommendedMode: '顺序播放 / 全房合拍',
  },
  {
    id: 'friends',
    title: '宿舍室友与好友多人点歌房',
    audience: '宿舍 / 群友 / 游戏开黑伙伴',
    pain: '多人聚会或语音开黑时容易出现单人霸榜刷歌，或者切歌抢麦混乱。',
    solution: '建立多人点歌房后切换「用户轮播」模式，系统按成员轮流排歌；房主还可配置每人点歌上限、点歌冷却时间、禁播词与投票切歌，保持队列秩序。',
    recommendedMode: '用户轮播',
  },
  {
    id: 'study',
    title: '云自习与深夜低打扰陪伴',
    audience: '考研自习 / 深夜加班 / 失眠陪伴',
    pain: '想找安静的在线听歌陪伴空间，但不想加好友、不想语音尬聊、也不想队列播完突然安静。',
    solution: '可直接进入公开大厅挑选安静歌单房间，或自建房间开启「收藏随机」「歌手随机」自动续播；配合深色沉浸界面，做到低压力长时间背景音乐陪伴。',
    recommendedMode: '收藏随机 / 歌手随机',
  },
  {
    id: 'office',
    title: '办公与学习纯净听歌',
    audience: '上班族 / 实验室与图书馆用户',
    pain: '公共办公场景下，页面动态封面、聊天表情或明显的音乐标签页标题容易显得突兀。',
    solution: '一键开启「办公纯净模式」，自动隐藏动效、热榜与聊天贴纸，并伪装浏览器标签页标题和图标；Windows 客户端还支持系统级桌面悬浮歌词与快捷键收藏。',
    recommendedMode: '顺序播放 / 收藏随机',
  },
  {
    id: 'cross-device',
    title: '跨设备与免安装即时互通',
    audience: 'iPhone / Android / Windows / macOS 混用用户',
    pain: '和朋友用的手机电脑系统不同、音乐 App 会员不互通，每次想一起听都要折腾下载注册。',
    solution: 'OpenMusic 基于统一 Web 实时同步协议，电脑浏览器、iPhone Safari、Windows 桌面端与 Android 客户端可随时进入同一个 6 位房间号同频听歌。',
    recommendedMode: '全模式通用',
  },
  {
    id: 'self-host',
    title: '私人服务器与团队开源自部署',
    audience: 'NAS 玩家 / 技术团队 / 私有听歌房需求',
    pain: '希望完全掌控自己的房间数据、曲库服务与私有成员权限，不依赖第三方托管服务。',
    solution: 'OpenMusic 代码基于 MIT 协议在 GitHub 开源，提供官方免费在线站点体验的同时，也支持通过 Docker 一行命令在 Linux 服务器或 NAS 上部署专属听歌房。',
    recommendedMode: '全模式 + 管理后台自定义',
  },
];

export const TOGETHER_FAQS: { q: string; a: string }[] = [
  {
    q: '有没有不用下载 App、打开网页就能免费一起听歌的网站？',
    a: '可以使用 OpenMusic。它是免费开源的纯网页多人同步听歌平台，电脑和手机浏览器打开即可创建房间，把 6 位房间号或链接发给朋友就能实时同步听同一首歌。',
  },
  {
    q: '异地恋跨地区或跨国一起听歌会不同步吗？',
    a: '服务端内置毫秒级时钟校准与网络抖动平滑机制，切歌、暂停与拖动进度都会全房自动对齐；国内用户可就近访问高速站，港澳台及海外用户可使用国际站，降低跨网延迟。',
  },
  {
    q: '我和朋友分别用网易云和 QQ 音乐，可以一起听歌吗？',
    a: '可以。OpenMusic 不要求双方安装同一款音乐 App，也不强制下载客户端，房间内直接支持多平台曲库聚合搜索、歌单导入与共享队列点歌。',
  },
  {
    q: '情侣私密听歌房会被陌生人搜到或闯入吗？',
    a: '不会。创建房间时可设为私密并设置访问密码；同时所有 /room/:id 听歌房间页默认返回 noindex 禁止搜索引擎收录，保护个人与情侣空间隐私。',
  },
  {
    q: '除了手动点歌，还有什么适合朋友一起玩的特色功能？',
    a: '除了常规队列点歌，还支持「用户轮播」（防止单人霸榜）、「全房合拍」（融合在线成员收藏歌单）、「歌手随机」以及聊天室 @ AI 助手自然语言点歌与识图点歌。',
  },
];

export const COMPARE_PLATFORMS: {
  name: string;
  install: string;
  catalog: string;
  syncAndModes: string;
  chatAndLyrics: string;
  privacyAndOpenSource: string;
  bestFor: string;
}[] = [
  {
    name: 'OpenMusic（在线一起听歌平台）',
    install: '网页免安装即用，可选 Windows / Android 客户端',
    catalog: '多平台曲库聚合搜索、热歌榜、歌单导入与收藏漫游',
    syncAndModes: '毫秒级同步；支持顺序、用户轮播、收藏随机、全房合拍、歌手随机 5 种模式',
    chatAndLyrics: '实时文字/图片/表情包聊天、音乐卡片独立试听、双语滚动歌词、桌面悬浮歌词与 AI 点歌助手',
    privacyAndOpenSource: '支持密码私密房、房间页默认 noindex；免费开源且支持 Docker 一键自部署',
    bestFor: '想打开浏览器免下载免费一起听歌的情侣、好友、宿舍、云自习及跨平台听歌人群',
  },
  {
    name: '网易云音乐 / QQ 音乐「一起听」',
    install: '需双方安装并登录同一款音乐 App（主要面向手机端）',
    catalog: '依赖单一平台自有版权曲库与各自会员权限',
    syncAndModes: '支持双人或多人进度同步，以基础队列切歌为主',
    chatAndLyrics: '内置基础文字互动与语音连麦，依托各自 App 内歌词展示',
    privacyAndOpenSource: '闭源商业应用，依赖账号体系与好友关系链',
    bestFor: '双方长期重度使用同一款音乐 App 且各自拥有会员的用户',
  },
  {
    name: 'Watch2Gether (W2G)',
    install: '纯网页免安装，支持临时房间链接分享',
    catalog: '偏向同步观看 YouTube、B 站等视频/MV 源，而非中文音乐曲库点歌',
    syncAndModes: '支持视频播放/暂停/进度同步与播放列表',
    chatAndLyrics: '提供房间右侧文字聊天，无音乐专属双语滚动歌词与点歌秩序控制',
    privacyAndOpenSource: '免费增值闭源服务（含广告，部分高级功能付费）',
    bestFor: '主要想同步看视频、演唱会或 YouTube MV 的海外/双语用户',
  },
  {
    name: 'Discord 语音频道 + 音乐机器人',
    install: '需全员注册 Discord 账号并配置客户端/网络环境与频道 Bot',
    catalog: '取决于第三方音乐机器人插件支持的音源，稳定性受机器人政策影响',
    syncAndModes: '通过语音频道统一推流，偏向固定社群或游戏开黑公会',
    chatAndLyrics: '强语音开黑与文字频道，但缺少原生逐行双语滚动歌词与点歌可视化界面',
    privacyAndOpenSource: '平台闭源，搭建与维护机器人有一定上手门槛',
    bestFor: '已经在固定 Discord 语音服务器里长期开黑的海外或游戏社群',
  },
];

export const COMPARE_FAQS: { q: string; a: string }[] = [
  {
    q: '网页版一起听歌网站和音乐 App 自带“一起听”最大区别是什么？',
    a: '最大区别是零门槛与跨平台互通。音乐 App 自带的一起听通常要求双方都下载同一个软件并登录对应账号；而 OpenMusic 这类网页同步听歌房只需发一个链接或 6 位房间号，对方无论在电脑、iPhone 还是 Android 浏览器点开就能立即同频听歌。',
  },
  {
    q: '如果只想找一个免费、无广告、不用强制注册的一起听歌网站，怎么选？',
    a: '优先选择开源或轻量网页点歌房。OpenMusic 完全免费开源，默认支持浏览器访客直接建房和点歌，不要求强制下载客户端，同时提供公开大厅、随机匹配与密码私密房。',
  },
  {
    q: '想看滚动歌词、轮流点歌而不是单纯放视频，哪个方案更合适？',
    a: '如果核心诉求是“听歌+点歌+看歌词”，专为音乐设计的 OpenMusic 比通用视频同步站更顺手：提供逐行双语滚动歌词、用户轮播防霸榜、全房合拍、歌手随机及 Windows 桌面悬浮歌词。',
  },
  {
    q: '担心第三方网站哪天关停，可以自己搭建一个一起听歌网站吗？',
    a: '可以。OpenMusic 在 GitHub 公开全部前后端与部署脚本，支持在 Linux 服务器、VPS 或家庭 NAS 上通过 Docker Compose 一键部署专属听歌房，并内置可视化管理后台。',
  },
];

export type SeoLocaleRole = 'default' | 'china' | 'global';
export type SeoPageType = 'home' | 'together' | 'compare' | 'guide' | 'download' | 'changelog';

export type SiteSeoConfig = {
  siteName: string;
  title: string;
  description: string;
  keywords: string;
  canonicalUrl: string;
  alternateOrigin: string;
  localeRole: SeoLocaleRole;
  baiduVerification: string;
  googleVerification: string;
  bingVerification: string;
  so360Verification: string;
  sogouVerification: string;
  shenmaVerification: string;
  bytedanceVerification: string;
  yandexVerification: string;
  ogImage: string;
  sameAs: string[];
  heroHeadline: string;
  heroSubline: string;
  aboutTitle: string;
  aboutText: string;
  homeSnowThemeEnabled: boolean;
  featureList: string[];
  homeFaqs: { q: string; a: string }[];
  faqs: { q: string; a: string }[];
};

export type ChangelogReleaseEntry = {
  version: string;
  date: string;
  url: string;
  items: string[];
};

export type SsrReleaseMeta = {
  appVersion: string;
  builtAt: string;
  releaseNotes: string[];
  changelogReleases: ChangelogReleaseEntry[];
};

let remoteSeo: SiteSeoConfig | null = null;
let remoteSeoPromise: Promise<SiteSeoConfig | null> | null = null;
let ssrHydrated = false;
let ssrSetupRequired: boolean | null = null;
let ssrReleaseMeta: SsrReleaseMeta = { appVersion: '', builtAt: '', releaseNotes: [], changelogReleases: [] };

function normalizeLocaleRole(raw: unknown): SeoLocaleRole {
  const value = String(raw || '').trim().toLowerCase();
  return value === 'china' || value === 'global' ? value : 'default';
}

function builtinSeo(): SiteSeoConfig {
  return {
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    keywords: DEFAULT_KEYWORDS,
    canonicalUrl: '',
    alternateOrigin: '',
    localeRole: 'default',
    baiduVerification: '',
    googleVerification: '',
    bingVerification: '',
    so360Verification: '',
    sogouVerification: '',
    shenmaVerification: '',
    bytedanceVerification: '',
    yandexVerification: '',
    ogImage: '/og-cover.jpg',
    sameAs: [],
    heroHeadline: DEFAULT_HERO_HEADLINE,
    heroSubline: DEFAULT_HERO_SUBLINE,
    aboutTitle: DEFAULT_ABOUT_TITLE,
    aboutText: DEFAULT_ABOUT_TEXT,
    homeSnowThemeEnabled: false,
    featureList: FEATURE_LIST,
    homeFaqs: HOME_SEO_FAQS,
    faqs: SEO_FAQS,
  };
}

function normalizeRemoteSeoPayload(data: Partial<SiteSeoConfig>): SiteSeoConfig {
  const parseFaqs = (raw: unknown, fallback: { q: string; a: string }[]) => (
    Array.isArray(raw) && raw.length
      ? raw.map((item) => ({
        q: String((item as { q?: string }).q || '').trim(),
        a: String((item as { a?: string }).a || '').trim(),
      })).filter((item) => item.q && item.a)
      : fallback
  );

  return {
    ...builtinSeo(),
    siteName: String(data.siteName || '').trim() || SITE_NAME,
    title: String(data.title || '').trim() || DEFAULT_TITLE,
    description: String(data.description || '').trim() || DEFAULT_DESCRIPTION,
    keywords: String(data.keywords || '').trim() || DEFAULT_KEYWORDS,
    canonicalUrl: String(data.canonicalUrl || '').trim().replace(/\/$/, ''),
    alternateOrigin: String(data.alternateOrigin || '').trim().replace(/\/$/, ''),
    localeRole: normalizeLocaleRole(data.localeRole),
    baiduVerification: String(data.baiduVerification || '').trim(),
    googleVerification: String(data.googleVerification || '').trim(),
    bingVerification: String(data.bingVerification || '').trim(),
    so360Verification: String(data.so360Verification || '').trim(),
    sogouVerification: String(data.sogouVerification || '').trim(),
    shenmaVerification: String(data.shenmaVerification || '').trim(),
    bytedanceVerification: String(data.bytedanceVerification || '').trim(),
    yandexVerification: String(data.yandexVerification || '').trim(),
    ogImage: String(data.ogImage || '').trim() || '/og-cover.jpg',
    sameAs: Array.isArray(data.sameAs)
      ? data.sameAs.map((item) => String(item || '').trim()).filter((item) => /^https:\/\//i.test(item)).slice(0, 12)
      : [],
    heroHeadline: String(data.heroHeadline || '').trim() || DEFAULT_HERO_HEADLINE,
    heroSubline: String(data.heroSubline || '').trim() || DEFAULT_HERO_SUBLINE,
    aboutTitle: String(data.aboutTitle || '').trim() || DEFAULT_ABOUT_TITLE,
    aboutText: String(data.aboutText || '').trim() || DEFAULT_ABOUT_TEXT,
    homeSnowThemeEnabled: data.homeSnowThemeEnabled === true,
    featureList: Array.isArray(data.featureList) && data.featureList.length
      ? data.featureList.map(String)
      : FEATURE_LIST,
    homeFaqs: parseFaqs(data.homeFaqs, HOME_SEO_FAQS),
    faqs: parseFaqs(data.faqs, SEO_FAQS),
  };
}

/**
 * 首帧同步从服务端内联的 #openmusic-ssr-state 水合公开 SEO、setupRequired 与构建版本信息，
 * 确保即使 robots.txt 拦截 /api/ 或网络慢，前端也绝不会覆盖服务端注入的标题/描述/hreflang/JSON-LD。
 */
export function hydrateSeoFromSsrState(): boolean {
  if (ssrHydrated) return Boolean(remoteSeo);
  ssrHydrated = true;
  if (typeof document === 'undefined') return false;
  const el = document.getElementById('openmusic-ssr-state');
  if (!el?.textContent) return false;
  try {
    const parsed = JSON.parse(el.textContent) as {
      seo?: Partial<SiteSeoConfig>;
      setupRequired?: boolean;
      appVersion?: string;
      builtAt?: string;
      releaseNotes?: string[];
      changelogReleases?: ChangelogReleaseEntry[];
    };
    if (parsed?.seo && typeof parsed.seo === 'object') {
      remoteSeo = normalizeRemoteSeoPayload(parsed.seo);
      applySiteFeatures({ homeSnowThemeEnabled: remoteSeo.homeSnowThemeEnabled });
    }
    if (typeof parsed?.setupRequired === 'boolean') {
      ssrSetupRequired = parsed.setupRequired;
    }
    ssrReleaseMeta = {
      appVersion: String(parsed?.appVersion || '').trim(),
      builtAt: String(parsed?.builtAt || '').trim(),
      releaseNotes: Array.isArray(parsed?.releaseNotes)
        ? parsed.releaseNotes.map((item) => String(item || '').trim()).filter(Boolean)
        : [],
      changelogReleases: Array.isArray(parsed?.changelogReleases)
        ? parsed.changelogReleases
          .filter((entry) => entry && typeof entry.version === 'string' && entry.version.trim())
          .map((entry) => ({
            version: String(entry.version).trim(),
            date: String(entry.date || '').slice(0, 10),
            url: String(entry.url || '').trim(),
            items: Array.isArray(entry.items)
              ? entry.items.map((x) => String(x || '').trim()).filter(Boolean)
              : [],
          }))
        : [],
    };
    return Boolean(remoteSeo);
  } catch {
    return false;
  }
}

export function getSsrSetupRequired(): boolean | null {
  hydrateSeoFromSsrState();
  return ssrSetupRequired;
}

export function getSsrReleaseMeta(): SsrReleaseMeta {
  hydrateSeoFromSsrState();
  return ssrReleaseMeta;
}

export function getActiveSeo(): SiteSeoConfig {
  hydrateSeoFromSsrState();
  return remoteSeo || builtinSeo();
}

export async function fetchSiteSeo(force = false): Promise<SiteSeoConfig> {
  hydrateSeoFromSsrState();
  if (!force && remoteSeo) return remoteSeo;
  if (!force && remoteSeoPromise) {
    const cached = await remoteSeoPromise;
    return cached || getActiveSeo();
  }

  remoteSeoPromise = (async () => {
    try {
      const res = await fetchWithTimeout('/api/site-seo', { method: 'GET' }, 5000);
      if (!res.ok) return null;
      const data = await res.json() as Partial<SiteSeoConfig>;
      const next = normalizeRemoteSeoPayload(data);
      remoteSeo = next;
      applySiteFeatures({ homeSnowThemeEnabled: next.homeSnowThemeEnabled });
      return next;
    } catch {
      return null;
    } finally {
      remoteSeoPromise = null;
    }
  })();

  const loaded = await remoteSeoPromise;
  return loaded || getActiveSeo();
}

export interface PageSeoOptions {
  pageType?: SeoPageType;
  title?: string;
  description?: string;
  keywords?: string;
  path?: string;
  image?: string;
  noindex?: boolean;
  faqs?: { q: string; a: string }[];
  breadcrumbs?: { name: string; path: string }[];
}

/** 优先后台规范域，否则当前访问域 */
export function getSiteOrigin(): string {
  const canonical = getActiveSeo().canonicalUrl;
  if (canonical) return canonical;
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin;
  }
  return '';
}

function upsertMeta(name: string, content: string, attribute: 'name' | 'property' = 'name') {
  let el = document.head.querySelector(`meta[${attribute}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attribute, name);
    document.head.appendChild(el);
  }
  el.content = content;
}

function syncVerificationMeta(name: string, content: string) {
  if (!remoteSeo) return;
  if (!content) {
    document.head.querySelector(`meta[name="${name}"]`)?.remove();
    return;
  }
  upsertMeta(name, content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
}

function isIndexablePath(path: string) {
  return path === '/' || path === '/together' || path === '/compare' || path === '/guide' || path === '/download' || path === '/changelog';
}

function resolveOgImageMime(ogImage: string) {
  const clean = String(ogImage || '').split('?')[0].split('#')[0].trim().toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function syncLlmsLinks(origin: string, path: string, noindex: boolean) {
  document.head.querySelectorAll('link[rel="alternate"][type="text/plain"]').forEach((el) => el.remove());
  if (noindex || !origin || !isIndexablePath(path)) return;
  for (const [title, href] of [
    ['LLMs Summary', `${origin}/llms.txt`],
    ['LLMs Full Context', `${origin}/llms-full.txt`],
  ] as const) {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.type = 'text/plain';
    link.title = title;
    link.href = href;
    document.head.appendChild(link);
  }
}

function syncHreflangLinks(origin: string, path: string, seo: SiteSeoConfig, noindex: boolean) {
  // 若尚未完成远端/SSR 配置水合，保留服务端已输出的 hreflang，禁止误删
  if (!remoteSeo && !noindex) return;
  document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
  if (noindex || !origin || !seo.alternateOrigin || seo.alternateOrigin === origin || seo.localeRole === 'default') {
    return;
  }
  if (!isIndexablePath(path)) return;
  const cnOrigin = seo.localeRole === 'china' ? origin : seo.alternateOrigin;
  const globalOrigin = seo.localeRole === 'global' ? origin : seo.alternateOrigin;
  const entries = [
    ['zh-CN', `${cnOrigin}${path}`],
    ['zh-HK', `${globalOrigin}${path}`],
    ['zh-TW', `${globalOrigin}${path}`],
    ['zh-SG', `${globalOrigin}${path}`],
    ['x-default', `${globalOrigin}${path}`],
  ] as const;
  for (const [hreflang, href] of entries) {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.hreflang = hreflang;
    link.href = href;
    document.head.appendChild(link);
  }
}

function resolveOgImage(origin: string, ogImage: string) {
  if (/^https?:\/\//i.test(ogImage)) return ogImage;
  const path = ogImage.startsWith('/') ? ogImage : `/${ogImage}`;
  return origin ? `${origin}${path}` : path;
}

function upsertJsonLd(
  origin: string,
  path: string,
  seo: SiteSeoConfig,
  options: {
    pageType: SeoPageType;
    title: string;
    description: string;
    faqs: { q: string; a: string }[];
    breadcrumbs: { name: string; path: string }[];
  },
) {
  const baseUrl = `${origin}/`;
  const pageUrl = `${origin}${path}`;
  const ogImageUrl = resolveOgImage(origin, seo.ogImage);
  const logoUrl = resolveOgImage(origin, '/favicon-512.png');
  const inLanguage = seo.localeRole === 'global' ? ['zh-Hans', 'zh-HK', 'zh-TW', 'zh-SG'] : 'zh-CN';
  const release = getSsrReleaseMeta();
  const sameAs = [...new Set([
    GITHUB_REPO_URL,
    GITHUB_RELEASES_URL,
    DOCKER_HUB_URL,
    ...(seo.alternateOrigin && seo.alternateOrigin !== origin ? [seo.alternateOrigin] : []),
    ...(seo.sameAs || []),
  ])];

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebSite',
      '@id': `${baseUrl}#website`,
      name: seo.siteName,
      alternateName: ['一起听歌', 'OpenMusic 一起听歌', '在线多人同步听歌', 'OpenMusic 在线一起听歌平台'],
      url: baseUrl,
      inLanguage,
      description: seo.description,
      publisher: { '@id': `${baseUrl}#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${baseUrl}#organization`,
      name: seo.siteName,
      alternateName: ['OpenMusic 一起听歌'],
      description: ENTITY_DISAMBIGUATION,
      url: baseUrl,
      logo: { '@type': 'ImageObject', url: logoUrl, width: 512, height: 512 },
      sameAs,
    },
    {
      '@type': 'WebApplication',
      '@id': `${baseUrl}#webapp`,
      name: seo.siteName,
      alternateName: ['一起听歌', '多人听歌', '和朋友一起听歌', '点歌房', 'OpenMusic 在线一起听歌'],
      disambiguatingDescription: ENTITY_DISAMBIGUATION,
      description: seo.description,
      url: baseUrl,
      image: ogImageUrl,
      screenshot: ogImageUrl,
      applicationCategory: 'MusicApplication',
      applicationSubCategory: 'Online Listen Together & Synchronized Music Room',
      operatingSystem: 'Web, Windows, Android, iOS, macOS',
      browserRequirements: 'Requires HTML5 & WebSocket support',
      isAccessibleForFree: true,
      license: LICENSE_URL,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
      audience: {
        '@type': 'Audience',
        audienceType: '异地情侣、远方好友、宿舍室友、云自习用户、音乐爱好者',
      },
      inLanguage,
      keywords: seo.keywords,
      featureList: seo.featureList,
      softwareHelp: { '@type': 'CreativeWork', url: `${origin}/guide` },
      downloadUrl: `${origin}/download`,
      ...(release.appVersion ? { softwareVersion: release.appVersion } : {}),
      ...(release.builtAt ? { dateModified: release.builtAt } : {}),
      sameAs,
      publisher: { '@id': `${baseUrl}#organization` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${pageUrl}#breadcrumb`,
      itemListElement: options.breadcrumbs.map((crumb, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.name,
        item: `${origin}${crumb.path}`,
      })),
    },
  ];

  if (options.pageType === 'changelog') {
    graph.push({
      '@type': 'CollectionPage',
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      name: options.title,
      description: options.description,
      inLanguage,
      isPartOf: { '@id': `${baseUrl}#website` },
      about: { '@id': `${baseUrl}#webapp` },
      breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
      ...(release.builtAt ? { dateModified: release.builtAt } : {}),
    });
  } else {
    graph.push({
      '@type': 'WebPage',
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      name: options.title,
      description: options.description,
      inLanguage,
      isPartOf: { '@id': `${baseUrl}#website` },
      about: { '@id': `${baseUrl}#webapp` },
      mainEntity: { '@id': `${baseUrl}#webapp` },
      breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
      ...(release.builtAt ? { dateModified: release.builtAt } : {}),
    });
  }

  if (options.pageType === 'guide' || options.pageType === 'together') {
    graph.push({
      '@type': 'HowTo',
      '@id': `${pageUrl}#howto`,
      name: `如何使用 ${seo.siteName} 和朋友在线一起听歌`,
      description: options.description,
      inLanguage,
      totalTime: 'PT1M',
      estimatedCost: { '@type': 'MonetaryAmount', currency: 'CNY', value: '0' },
      step: GUIDE_STEPS.map((item, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: item.title,
        text: item.desc,
        url: `${origin}/guide#step-${item.step}`,
      })),
    });
  }

  if (options.pageType === 'compare') {
    graph.push({
      '@type': 'ItemList',
      '@id': `${pageUrl}#comparison-list`,
      name: '主流在线一起听歌方案对比列表',
      numberOfItems: COMPARE_PLATFORMS.length,
      itemListElement: COMPARE_PLATFORMS.map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: item.name,
        description: `${item.install}；${item.syncAndModes}；最适合：${item.bestFor}`,
      })),
    });
  }

  if (options.pageType === 'download') {
    graph.push(
      {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl}#windows-app`,
        name: `${seo.siteName} Windows 桌面客户端`,
        applicationCategory: 'MusicApplication',
        operatingSystem: 'Windows 10, Windows 11',
        downloadUrl: `${origin}/downloads/openmusic-desktop-setup.exe`,
        installUrl: pageUrl,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        ...(release.appVersion ? { softwareVersion: release.appVersion } : {}),
        featureList: ['系统级桌面悬浮歌词', '全局快捷收藏（Alt+Shift+L）', '房间互动轻闪提醒', '本机音频缓存加速'],
        publisher: { '@id': `${baseUrl}#organization` },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl}#android-app`,
        name: `${seo.siteName} Android 客户端`,
        applicationCategory: 'MusicApplication',
        operatingSystem: 'Android 8.0+',
        downloadUrl: `${origin}/downloads/openmusic.apk`,
        installUrl: pageUrl,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        ...(release.appVersion ? { softwareVersion: release.appVersion } : {}),
        featureList: ['原生媒体通知栏', '息屏后台持续同步听歌', '锁屏切歌与耳机线控'],
        publisher: { '@id': `${baseUrl}#organization` },
      },
    );
  }

  if (options.faqs.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      mainEntity: options.faqs.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
  }

  document.getElementById('openmusic-breadcrumb-json-ld')?.remove();

  const appId = 'openmusic-json-ld';
  let appEl = document.getElementById(appId) as HTMLScriptElement | null;
  if (!appEl) {
    appEl = document.createElement('script');
    appEl.id = appId;
    appEl.type = 'application/ld+json';
    document.head.appendChild(appEl);
  }
  appEl.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}

export function buildPageTitle(pageTitle?: string) {
  const seo = getActiveSeo();
  if (!pageTitle) return seo.title;
  if (pageTitle.includes(seo.siteName) || pageTitle.includes(SITE_NAME)) return pageTitle;
  return `${pageTitle} - ${seo.siteName}`;
}

export function applyPageSeo(options: PageSeoOptions = {}) {
  if (typeof document === 'undefined') return;

  const seo = getActiveSeo();
  const title = buildPageTitle(options.title);
  const description = options.description || seo.description;
  const keywords = options.keywords || seo.keywords;
  const origin = getSiteOrigin();
  const path = options.path ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const pageType: SeoPageType = options.pageType
    || (path === '/together'
      ? 'together'
      : path === '/compare'
        ? 'compare'
        : path === '/guide'
          ? 'guide'
          : path === '/download'
            ? 'download'
            : path === '/changelog'
              ? 'changelog'
              : 'home');
  const url = origin ? `${origin}${path}` : path;
  const image = options.image || resolveOgImage(origin, seo.ogImage);
  const noindex = Boolean(options.noindex);
  const robots = noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1';
  const faqs = options.faqs !== undefined
    ? options.faqs
    : (pageType === 'home'
      ? seo.homeFaqs
      : pageType === 'together'
        ? TOGETHER_FAQS
        : pageType === 'compare'
          ? COMPARE_FAQS
          : pageType === 'guide'
            ? seo.faqs
            : pageType === 'download'
              ? DOWNLOAD_FAQS
              : []);

  if (!isPureModeDisguiseActive()) {
    document.title = title;
  }
  upsertMeta('description', description);
  upsertMeta('keywords', keywords);
  upsertMeta('robots', robots);
  upsertMeta('application-name', seo.siteName);
  upsertMeta('apple-mobile-web-app-title', seo.siteName);

  syncVerificationMeta('baidu-site-verification', seo.baiduVerification);
  syncVerificationMeta('google-site-verification', seo.googleVerification);
  syncVerificationMeta('msvalidate.01', seo.bingVerification);
  syncVerificationMeta('360-site-verification', seo.so360Verification);
  syncVerificationMeta('sogou_site_verification', seo.sogouVerification);
  syncVerificationMeta('shenma-site-verification', seo.shenmaVerification);
  syncVerificationMeta('bytedance-verification-code', seo.bytedanceVerification);
  syncVerificationMeta('yandex-verification', seo.yandexVerification);

  if (origin) {
    upsertLink('canonical', url);
    syncHreflangLinks(origin, path, seo, noindex);
    syncLlmsLinks(origin, path, noindex);
    upsertJsonLd(origin, path, seo, {
      pageType,
      title,
      description,
      faqs: noindex ? [] : faqs,
      breadcrumbs: options.breadcrumbs || [{ name: '首页', path: '/' }],
    });
  }

  upsertMeta('og:title', title, 'property');
  upsertMeta('og:description', description, 'property');
  if (origin) upsertMeta('og:url', url, 'property');
  upsertMeta('og:image', image, 'property');
  upsertMeta('og:image:type', resolveOgImageMime(image), 'property');
  upsertMeta('og:image:width', '1200', 'property');
  upsertMeta('og:image:height', '636', 'property');
  upsertMeta('og:image:alt', `${seo.siteName} - ${seo.heroHeadline} ${seo.heroSubline}`, 'property');
  upsertMeta('og:type', 'website', 'property');
  upsertMeta('og:locale', seo.localeRole === 'global' ? 'zh_HK' : 'zh_CN', 'property');
  upsertMeta('og:site_name', seo.siteName, 'property');

  upsertMeta('twitter:card', 'summary_large_image');
  upsertMeta('twitter:title', title);
  upsertMeta('twitter:description', description);
  upsertMeta('twitter:image', image);
}

/** React 页面真实挂载后移除服务端静态兜底 DOM，保证全程有且仅有一个可见 H1 */
export function removeSeoBootstrap() {
  if (typeof document === 'undefined') return;
  document.getElementById('seo-bootstrap')?.remove();
}

export function usePageSeo(options: PageSeoOptions) {
  const { pageType, title, description, keywords, path, image, noindex, faqs, breadcrumbs } = options;
  const breadcrumbsKey = breadcrumbs ? JSON.stringify(breadcrumbs) : '';
  const faqsKey = faqs ? JSON.stringify(faqs) : '';

  useEffect(() => {
    let cancelled = false;
    hydrateSeoFromSsrState();
    const parsedBreadcrumbs = breadcrumbsKey ? (JSON.parse(breadcrumbsKey) as { name: string; path: string }[]) : undefined;
    const parsedFaqs = faqsKey ? (JSON.parse(faqsKey) as { q: string; a: string }[]) : undefined;
    const nextOptions: PageSeoOptions = {
      pageType,
      title,
      description,
      keywords,
      path,
      image,
      noindex,
      faqs: parsedFaqs,
      breadcrumbs: parsedBreadcrumbs,
    };

    applyPageSeo(nextOptions);
    removeSeoBootstrap();

    if (!remoteSeo) {
      void fetchSiteSeo().then(() => {
        if (!cancelled) applyPageSeo(nextOptions);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [pageType, title, description, keywords, path, image, noindex, faqsKey, breadcrumbsKey]);
}

/** 首页等需要展示后台 SEO 与展示配置的组件 */
export function useSiteSeoConfig(options?: { refreshOnMount?: boolean }): SiteSeoConfig {
  const [seo, setSeo] = useState<SiteSeoConfig>(() => getActiveSeo());
  const refreshOnMount = options?.refreshOnMount === true;

  useEffect(() => {
    let cancelled = false;
    const shouldFetch = !remoteSeo || refreshOnMount;
    if (!shouldFetch) return undefined;
    void fetchSiteSeo(refreshOnMount).then((next) => {
      if (!cancelled) setSeo(next);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshOnMount]);
  return seo;
}
