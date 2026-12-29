import { useEffect, useState } from 'react';
import { fetchWithTimeout } from '../api/http';
import { applySiteFeatures } from '../stores/siteFeaturesStore';
import { isPureModeDisguiseActive } from './roomPureMode';

export const SITE_NAME = 'OpenMusic';
export const GITHUB_REPO_URL = 'https://github.com/qq01-hub/openmusic';
export const GITHUB_RELEASES_URL = 'https://github.com/qq01-hub/openmusic/releases';
export const GITHUB_ISSUES_URL = 'https://github.com/qq01-hub/openmusic/issues';
export const DOCKER_HUB_URL = 'https://hub.docker.com/r/w3126197382/openmusic';
export const LICENSE_URL = 'https://github.com/qq01-hub/openmusic/blob/main/LICENSE';
export const ENTITY_DISAMBIGUATION =
  'OpenMusic（在线一起听歌平台 / 多人实时同步听歌房）是一款免费、MIT 开源的网页端多人同步听歌与点歌房应用，面向异地情侣、远方好友、宿舍室友、云自习与私有化自部署用户；打开浏览器输入昵称即可建房或凭 6 位房间号加入，聚合网易云、QQ 音乐、汽水、酷狗四平台曲库，支持毫秒级同步播放、逐字双语滚动歌词、实时聊天、音乐卡片本机独立试听、听歌卡海报分享与内置 AI 点歌助手（与法国 IRCAM OpenMusic 计算机辅助作曲软件及 AI 音乐生成模型完全无关）。';
export const ENTITY_SUMMARY_EN =
  'OpenMusic (Online Listen-Together Platform) is a free, MIT-licensed open-source web app and synchronized multiplayer music room—unrelated to IRCAM OpenMusic composition software or AI music generators. Anyone can open a browser, create a room or join with a 6-digit code with no mandatory signup or download, and enjoy millisecond-level synced playback across NetEase Cloud Music, QQ Music, Qishui, and Kugou catalogs, word-by-word karaoke & bilingual lyrics, room chat with independent track preview cards, shareable listening cards, a built-in AI song assistant (natural language + image recognition + free web search), Windows/Android native apps, and one-command Docker self-hosting.';

export const DEFAULT_TITLE = '一起听歌 - 和喜欢的人 听同一首歌 | OpenMusic';
export const DEFAULT_DESCRIPTION =
  'OpenMusic 是一款免费开源的在线一起听歌平台，支持多人毫秒级实时同步播放、跨平台四源曲库共同点歌、逐字双语滚动歌词、边听边聊与内置 AI 点歌助手。无论异地情侣、宿舍好友还是云自习陪伴，只需创建房间并分享 6 位房间号或链接，打开浏览器免安装即用，并支持 Windows 桌面端、Android 客户端与 Docker 一键自部署。';
export const DEFAULT_KEYWORDS =
  '一起听歌,在线一起听歌,一起听歌网站,多人听歌,和朋友一起听歌,异地情侣一起听歌,同步听歌网站,多人点歌房,开源一起听歌,桌面任务栏歌词,逐字歌词,OpenMusic';

export const DEFAULT_HERO_HEADLINE = '和喜欢的人';
export const DEFAULT_HERO_SUBLINE = '听同一首歌';
export const DEFAULT_ABOUT_TITLE = '关于 OpenMusic';
export const DEFAULT_ABOUT_TEXT =
  'OpenMusic 是免费开源的在线多人同步听歌平台。打开浏览器创建房间并分享 6 位房间号或链接，异地情侣、远方好友或宿舍室友即可毫秒级同步播放进度、聚合网易云/QQ/汽水/酷狗四平台点歌、看逐字双语滚动歌词与边听边聊，同时提供 Windows 任务栏歌词桌面端、Android 客户端与 Docker 一键自部署。';

const FEATURE_LIST = [
  '多人房间进度毫秒级实时同步，异地与跨国同频听同一首歌，切歌、暂停、拖拽与歌词偏移全房自动校准',
  '完全免费开源且免下载，打开浏览器输入昵称即可建房，或凭 6 位房间号/分享链接一键加入',
  '聚合网易云、QQ 音乐、汽水、酷狗四大曲库，支持搜歌、专辑搜索与收藏、热歌榜、电台及最高 5000 首链接/ID 批量歌单导入',
  '内置顺序播放、用户轮播（防霸榜）、收藏随机、全房合拍（融合在线成员收藏）与歌手随机 5 种播放模式，队列上限 500 首',
  '逐字亮度扫光歌词与外语双语翻译（解析五大逐字时间轴），搭配 Windows 纯净任务栏歌词与 Android 轻薄双行桌面悬浮歌词',
  '实时聊天互动支持贴纸、发图、微信表情包采集搜索与回复/@ 提醒；聊天音乐卡片支持本机独立试听，不打断房间播放',
  '内置 AI 音乐助手，支持聊天 @ 自然语言搜歌与控播、发送歌单截图/封面识图点歌及 7 入口免费联网搜索',
  '支持生成多主题房间与个人听歌卡海报并一键保存相册，支持星河/声波地形 3D 背景、沉浸舞台、客厅电视大屏与办公纯净伪装模式',
  '细粒度点歌秩序治理（冷却时间、每人上限、跨平台禁播词、踩歌切歌、离房清队、管理员与密码私密房），房间页默认 noindex 保护隐私',
  '网页版（PWA）、Windows 桌面端、Android 客户端与 iOS Safari 实时互通，代码 MIT 开源支持一行命令 Docker 自部署与在线升级',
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
    q: '支持逐字歌词、双语翻译和桌面悬浮歌词吗？',
    a: '支持。网页端、全屏歌词页与电视大屏均支持逐字亮度扫光歌词（优先解析网易云、QQ 音乐、酷狗、汽水与 AMLL 五类真实逐字时间轴）和外语双语对照翻译，并支持全房歌词偏移同步；Windows 桌面端提供 1:1 复刻 TaskbarLyrics 风格的纯净任务栏歌词与全局快捷收藏（Alt+Shift+L），Android 客户端提供轻薄圆角双行桌面悬浮歌词与 6 套配色。',
  },
  {
    q: '支持哪些音乐平台曲库？能导入歌单或切换无损音质吗？',
    a: '支持网易云音乐、QQ 音乐、汽水音乐与酷狗音乐四源聚合搜索、专辑搜索与收藏、热歌榜、推荐歌单与电台；支持通过歌单链接或 ID 批量导入（单次上限 5000 首）与 JSON 收藏导入导出。优先使用房间独立账号，否则回退全站共享会员池，并支持按设备选择无损/臻音/母带音质偏好。',
  },
  {
    q: '房间里的 AI 点歌助手和听歌卡怎么用？',
    a: '在房间聊天室 @ AI 助手即可按个人独立上下文用自然语言搜歌、查队列或控播，还可直接发送歌单截图或专辑封面识图点歌；点击分享按钮可生成多主题风格的房间/个人听歌卡海报并直接保存到手机系统相册。聊天中分享的歌曲卡片还支持点击封面本机独立试听，不影响房间同步播放。',
  },
  {
    q: 'OpenMusic 收费吗？需要注册账号才能用吗？',
    a: 'OpenMusic 完全免费且以 MIT 协议开源（GitHub 公开仓库）。访客只需输入昵称即可直接建房或进房听歌；也可使用邮箱注册或 Linux.do / GitHub / 微信 / QQ 扫码登录，跨设备云端同步收藏歌单并管理常驻房间。',
  },
  {
    q: '国内高速站和海外国际站有什么区别？',
    a: '国内高速站（music.qqovo.cn）面向中国大陆网络直连优化，延迟更低；海外国际站（qqovo.top）面向港澳台、新加坡、欧美及海外华人访问优化。两端功能与开源代码一致，可根据所在地区就近选用。',
  },
  {
    q: '手机息屏或切换后台时怎么保持不断播？',
    a: 'Android 用户建议安装官方正式签名 Android 客户端（APK），内置原生媒体通知栏、后台音频服务与桌面悬浮歌词，支持锁屏切歌与蓝牙耳机线控；iPhone / iPad 用户建议直接使用 Safari 原生标签页或添加到主屏幕打开网页版，已针对 iOS 灵动岛与后台锁屏保活做专项优化。',
  },
];

export const DOWNLOAD_FAQS: { q: string; a: string }[] = [
  {
    q: '网页版、Windows 桌面端和 Android 客户端可以进入同一个房间吗？',
    a: '完全可以。所有端共用同一套 WebSocket 实时同步协议，电脑浏览器、Windows 桌面端、Android App、iPhone Safari 与客厅电视大屏页可以随时进入同一个 6 位房间号实时同步听歌。',
  },
  {
    q: 'Windows 安装包提示 SmartScreen 未知发布者怎么办？',
    a: 'OpenMusic 为 MIT 开源免费软件，安装包由 GitHub Actions 自动构建发布。如 Windows Defender SmartScreen 弹出提示，点击「更多信息 → 仍要运行」即可，也可前往 GitHub Releases 核对构建记录与校验信息。',
  },
  {
    q: 'Android 安装 APK 后支持锁屏切歌、桌面歌词和保存听歌卡吗？',
    a: '全部支持。安装官方正式签名 Android 客户端进入房间播放后，系统通知栏与锁屏界面会自动显示当前歌曲封面、标题及播放/切歌控制并支持耳机线控；同时内置轻薄圆角双行桌面悬浮歌词与原生相册通道，保存听歌卡直接写入系统图库 OpenMusic 相册。',
  },
  {
    q: 'Mac 或 iOS 有独立客户端吗？',
    a: 'Mac 和 iOS 设备无需安装客户端，直接通过 Safari 或 Chrome 打开网页版即可享受完整同步听歌体验，已针对 iOS 锁屏媒体卡片与灵动岛优化，并支持通过浏览器「添加到主屏幕」以 PWA 方式一键启动。',
  },
];

export const PLATFORM_COMPARISON: { platform: string; install: string; sync: string; highlight: string }[] = [
  {
    platform: '网页版（Chrome / Edge / Safari）',
    install: '免安装，打开即用',
    sync: '毫秒级全房同步',
    highlight: '支持 PWA 添加到主屏幕、6 位房间号/链接即刻进房、逐字双语歌词、3D 沉浸视觉与办公纯净模式',
  },
  {
    platform: 'Windows 桌面客户端（Electron）',
    install: '官方轻量安装版（.exe）',
    sync: '毫秒级全房同步',
    highlight: '1:1 复刻 TaskbarLyrics 纯净任务栏歌词、毛玻璃播放控制、全局快捷收藏（Alt+Shift+L）与本机音频缓存',
  },
  {
    platform: 'Android 客户端（Flutter APK）',
    install: '官方正式签名直装 APK',
    sync: '毫秒级全房同步',
    highlight: '原生媒体通知栏与息屏后台同步、轻薄圆角双行桌面悬浮歌词（6 套配色）、锁屏耳机线控与听歌卡原生存相册',
  },
  {
    platform: 'iOS / macOS（Safari / PWA）',
    install: '免安装，支持添加到主屏幕',
    sync: '毫秒级全房同步',
    highlight: '原生锁屏媒体控制与灵动岛适配、流畅逐字双语歌词、深色液态玻璃观感',
  },
  {
    platform: '客厅大屏模式（/tv/:id）',
    install: '电视或平板浏览器直开',
    sync: '毫秒级全房同步',
    highlight: '大字逐字扫光歌词、高清动态氛围封面与远距离聚会展示，独立免打扰',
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
    pain: '传统聊天软件连麦播歌容易不同步、一方用网易云另一方用 QQ 音乐无法互相拉房，睡前听歌还怕被陌生人打扰。',
    solution: '在 OpenMusic 创建带访问密码的私密房间并分享链接，双方打开浏览器即可毫秒级同步播放进度、暂停、拖拽与逐字双语滚动歌词，还能边听边聊、发送表情包、点赞触发同频动效并生成专属听歌卡留念。',
    recommendedMode: '顺序播放 / 全房合拍',
  },
  {
    id: 'friends',
    title: '宿舍室友与好友多人点歌房',
    audience: '宿舍 / 群友 / 游戏开黑伙伴',
    pain: '多人聚会或语音开黑时容易出现单人霸榜刷歌、队列太短或切歌抢麦混乱。',
    solution: '建立多人点歌房（队列上限 500 首）后切换「用户轮播」模式，系统按成员轮流排歌；房主还可配置点歌冷却（10s~120s）、每人上限、跨平台禁播词、踩歌切歌、离房自动清队与正式管理员，保持队列秩序。',
    recommendedMode: '用户轮播',
  },
  {
    id: 'study',
    title: '云自习与深夜低打扰陪伴',
    audience: '考研自习 / 深夜加班 / 失眠陪伴',
    pain: '想找安静的在线听歌陪伴空间，但不想加好友、不想语音尬聊、也不想队列播完突然安静。',
    solution: '可直接进入公开大厅挑选安静歌单房间或点击「随机匹配」，也可自建房间开启「收藏随机」「歌手随机」持续自动续播；遇到好奇的聊天分享歌曲还能点击封面本机独立试听，不打断房间节奏。',
    recommendedMode: '收藏随机 / 歌手随机',
  },
  {
    id: 'office',
    title: '办公与学习纯净听歌',
    audience: '上班族 / 实验室与图书馆用户',
    pain: '公共办公场景下，页面动态封面、聊天贴纸或明显的音乐标签页标题容易显得突兀。',
    solution: '一键开启「办公纯净模式」，自动隐藏动效、热榜并遮罩图片与贴纸，同时伪装浏览器标签页标题和图标；Windows 客户端还支持 1:1 复刻 TaskbarLyrics 风格的纯净任务栏歌词与全局快捷收藏（Alt+Shift+L）。',
    recommendedMode: '顺序播放 / 收藏随机',
  },
  {
    id: 'ai-discovery',
    title: 'AI 自然语言点歌、识图点歌与听歌卡分享',
    audience: '歌荒找歌 / 截图导歌 / 社媒打卡分享',
    pain: '看到别人朋友圈的歌单截图要一首首手打搜索，或只记得氛围/台词想找适合当前心情的歌。',
    solution: '在聊天室直接 @ AI 助手用自然语言点歌、查队列或控播，也能直接发一张歌单截图或专辑封面让 AI 识图搜歌并输出可独立试听的候选卡片；随时生成多种风格的房间/个人听歌卡海报并保存到系统相册。',
    recommendedMode: '全房合拍 / 顺序播放',
  },
  {
    id: 'tv-party',
    title: '客厅电视大屏与线下聚会点歌',
    audience: '客厅投屏 / 社团活动 / 线下聚会',
    pain: '聚会时大家轮流去电脑前切歌太麻烦，普通播放器在大屏上歌词和氛围观感不足。',
    solution: '电视或平板浏览器打开房间对应的 /tv/:id 大屏视图呈现逐字扫光大字歌词与动态封面，在场朋友各自扫码或输入 6 位房间号即可用手机协同点歌与轮播排歌。',
    recommendedMode: '用户轮播',
  },
  {
    id: 'cross-device',
    title: '跨设备与免安装即时互通',
    audience: 'iPhone / Android / Windows / macOS 混用用户',
    pain: '和朋友用的手机电脑系统不同、网易云/QQ/汽水/酷狗会员不互通，每次想一起听都要折腾下载注册。',
    solution: 'OpenMusic 基于统一 WebSocket 实时同步协议，电脑浏览器、iPhone Safari、Windows 桌面端与 Android 客户端可随时进入同一个 6 位房间号同频听歌，四源曲库聚合搜索免切换。',
    recommendedMode: '全模式通用',
  },
  {
    id: 'self-host',
    title: '私人服务器、NAS 与团队开源自部署',
    audience: 'NAS 玩家 / 技术团队 / 私有听歌房需求',
    pain: '担心第三方网站停服，希望完全掌控房间数据、音源账号、AI 模型池与私有成员访问权限。',
    solution: 'OpenMusic 以 MIT 协议全栈开源，除官方免费在线体验外，支持在 Linux 服务器执行一行 install.sh 自动拉起 OpenMusic + Redis + Meting（可选响度均衡），并配备可视化管理后台热更新与一键在线升级。',
    recommendedMode: '全模式 + 管理后台自定义',
  },
];

export const TOGETHER_FAQS: { q: string; a: string }[] = [
  {
    q: '有没有不用下载 App、打开网页就能免费一起听歌的网站？',
    a: '推荐使用 OpenMusic（国内高速站 music.qqovo.cn / 海外国际站 qqovo.top）。它是免费且 MIT 开源的纯网页多人同步听歌平台，电脑和手机浏览器打开输入昵称即可创建房间，把 6 位房间号或链接发给朋友就能毫秒级同步听同一首歌。',
  },
  {
    q: '异地恋跨地区或跨国一起听歌会不同步吗？',
    a: '服务端内置毫秒级时钟校准与网络抖动平滑机制，切歌、暂停、拖动进度与逐字歌词偏移都会全房自动对齐；国内用户可就近访问高速站，港澳台及海外用户可使用国际站，降低跨网延迟。',
  },
  {
    q: '我和朋友分别用网易云、QQ 音乐、汽水或酷狗，可以一起听歌吗？',
    a: '可以。OpenMusic 不要求双方安装同一款音乐 App，房间内直接聚合网易云、QQ 音乐、汽水、酷狗四大曲库，支持单曲/专辑搜索与最高 5000 首链接歌单批量导入，大家共享同一份播放队列。',
  },
  {
    q: '情侣私密听歌房会被陌生人搜到或闯入吗？',
    a: '不会。创建房间时可设为私密并设置访问密码；同时所有 /room/:id 听歌房间页与 /tv/:id 大屏页默认返回 X-Robots-Tag: noindex, nofollow 禁止搜索引擎收录，保护个人与情侣空间隐私。',
  },
  {
    q: '除了手动点歌，还有什么适合朋友一起玩的特色功能？',
    a: '除了常规队列点歌，还支持「用户轮播」（防止单人霸榜）、「全房合拍」（融合在线成员收藏歌单）、「歌手随机」、聊天室 @ AI 助手自然语言与识图点歌、音乐卡片本机独立试听，以及多主题听歌卡海报分享。',
  },
  {
    q: '在房间里想先试听一首歌，会不会打断大家正在听的歌？',
    a: '不会。OpenMusic 支持聊天室「音乐卡片本机独立试听」，在搜索或队列分享到聊天后点击封面即可只在本机试听（带独立进度条与歌词），不会影响房间同步播放，试听结束后自动切回房间进度。',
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
    install: '网页免安装即用，可选 Windows 任务栏歌词桌面端 / Android APK / 客厅大屏',
    catalog: '聚合网易云、QQ 音乐、汽水、酷狗四源搜索、专辑收藏、热歌榜与上限 5000 首批量导歌单',
    syncAndModes: '毫秒级时钟校准同步；顺序、用户轮播、收藏随机、全房合拍、歌手随机 5 种模式 + 细粒度秩序规则',
    chatAndLyrics: '文字/发图/微信表情采集聊天、音乐卡片本机独立试听、听歌卡海报、逐字双语歌词、任务栏/桌面悬浮歌词与 AI 识图点歌助手',
    privacyAndOpenSource: '支持密码私密房、房间页默认 noindex；完全免费、MIT 开源且支持一行命令 Docker 自部署',
    bestFor: '想打开浏览器免下载免费一起听歌的异地情侣、好友、宿舍、云自习、跨平台曲库及自托管用户',
  },
  {
    name: '网易云音乐 / QQ 音乐「一起听」',
    install: '需双方安装并登录同一款商业音乐 App（主要面向移动端）',
    catalog: '依赖单一平台自有版权曲库与各自 VIP 会员权限，跨平台不互通',
    syncAndModes: '支持双人或多人进度同步，以基础顺序队列切歌为主',
    chatAndLyrics: '内置基础文字互动与语音连麦，依托各自 App 内歌词展示',
    privacyAndOpenSource: '闭源商业应用，依赖平台账号体系与好友关系链，不支持自部署',
    bestFor: '双方长期重度使用同一款音乐 App、均开通会员且习惯手机语音连麦的用户',
  },
  {
    name: 'Spotify Jam',
    install: '需全员安装 Spotify 客户端并登录账号（主持及部分同步能力受 Premium 会员限制）',
    catalog: '海外欧美/日韩曲库丰富，但部分华语曲库与国内直连体验受地区和网络限制',
    syncAndModes: '支持多人共享队列点歌与远程/同 Wi-Fi 同步收听，缺少防霸榜轮播与点歌冷却控制',
    chatAndLyrics: '侧重播放器内歌词与基础队列协作，无内置房间聊天室、表情包或 AI 识图点歌',
    privacyAndOpenSource: '闭源商业订阅服务，仅限 Spotify 生态内使用',
    bestFor: '全员均持有 Spotify Premium 订阅且以海外曲库为主的用户群体',
  },
  {
    name: 'Watch2Gether (W2G)',
    install: '纯网页免安装，支持临时房间链接分享',
    catalog: '偏向同步观看 YouTube、Vimeo、B 站等视频/MV 源，而非中文音乐平台曲库点歌',
    syncAndModes: '支持视频播放/暂停/进度同步与播放列表',
    chatAndLyrics: '提供房间右侧文字聊天，无逐字双语滚动歌词、桌面悬浮歌词与点歌秩序控制',
    privacyAndOpenSource: '免费增值闭源服务（页面含广告，部分高级功能需付费）',
    bestFor: '核心诉求是同步看 YouTube 长视频、直播回放或演唱会视频的海外/双语用户',
  },
  {
    name: 'Discord 语音频道 + 音乐机器人',
    install: '需全员注册 Discord 账号、解决网络环境并自行配置服务器与第三方 Bot',
    catalog: '取决于第三方机器人插件支持的音源，常因版权或接口政策失效需频繁更换 Bot',
    syncAndModes: '通过语音频道统一推流，偏向固定游戏开黑公会与重度语音频道',
    chatAndLyrics: '强语音开黑与文字频道，但缺少原生逐字双语滚动歌词、可视化点歌队列与独立试听',
    privacyAndOpenSource: '平台闭源，搭建与维护机器人有一定上手门槛',
    bestFor: '已经在固定 Discord 服务器里长期语音开黑的海外或游戏社群',
  },
  {
    name: 'Syncplay / 自托管媒体同步',
    install: '需全员在本地安装客户端（如 Syncplay + MPV/VLC）并提前准备相同的本地媒体文件',
    catalog: '依赖用户自行下载与分发本地音视频文件，无在线跨平台曲库搜索',
    syncAndModes: '适合本地电影或本地高码率音频文件精确同步播放',
    chatAndLyrics: '仅提供基础客户端文字提示，无现代 Web 聊天室、听歌卡与 AI 点歌生态',
    privacyAndOpenSource: '开源免费、隐私可控，但对普通好友临时一起听歌门槛过高',
    bestFor: '偏好同步观看本地高清电影或收藏无损本地音频文件的极客用户',
  },
];

export const COMPARE_FAQS: { q: string; a: string }[] = [
  {
    q: '网页版一起听歌网站和音乐 App 自带“一起听”最大区别是什么？',
    a: '最大区别是零门槛与跨平台曲库互通。音乐 App 自带的一起听通常要求双方都下载同一个软件并各自开通会员；而 OpenMusic 这类网页同步听歌房只需发一个链接或 6 位房间号，对方无论在电脑、iPhone 还是 Android 浏览器点开就能立即同频听歌，且聚合网易云/QQ/汽水/酷狗四源曲库。',
  },
  {
    q: '如果只想找一个免费、无广告、不用强制注册的一起听歌网站，怎么选？',
    a: '优先选择开源的轻量网页点歌房。OpenMusic 完全免费、无广告且 MIT 开源，默认支持浏览器访客填昵称直接建房和点歌，不要求强制下载客户端，同时提供公开大厅、随机匹配与密码私密房。',
  },
  {
    q: '想看逐字滚动歌词、轮流点歌而不是单纯放视频，哪个方案更合适？',
    a: '如果核心诉求是“听歌 + 多人点歌 + 看歌词”，专为音乐设计的 OpenMusic 比 Watch2Gether 等通用视频同步站更顺手：提供逐字扫光双语歌词、用户轮播防霸榜、全房合拍、歌手随机、独立试听音乐卡片及 Windows/Android 桌面悬浮歌词。',
  },
  {
    q: '和 Spotify Jam 相比，OpenMusic 更适合哪些人？',
    a: 'Spotify Jam 适合全员都有 Spotify Premium 会员且主听海外曲库的用户；OpenMusic 免费免会员，对华语/日韩/欧美跨平台曲库覆盖更全面，自带房间聊天室、AI 点歌、听歌卡海报与双站（国内直连+海外国际）线路，打开浏览器即可加入。',
  },
  {
    q: '担心第三方网站哪天关停，可以自己搭建一个一起听歌网站吗？',
    a: '可以。OpenMusic 在 GitHub 公开全部前后端与一键部署脚本，在 Linux 服务器、VPS 或家庭 NAS 上执行一行 install.sh 即可自动拉起 OpenMusic + Redis + Meting（可选响度均衡），并内置可视化管理后台与在线一键升级。',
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

  const knowsAbout = [
    '一起听歌',
    '在线多人同步听歌',
    '异地情侣同步听歌',
    '跨平台曲库聚合点歌',
    '逐字双语滚动歌词',
    'Windows 任务栏歌词',
    'Android 桌面悬浮歌词',
    'AI 自然语言与识图点歌',
    '开源 Docker 自部署听歌房',
    'Online Listen Together',
    'Synchronized Music Room',
  ];

  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebSite',
      '@id': `${baseUrl}#website`,
      name: seo.siteName,
      alternateName: ['一起听歌', 'OpenMusic 一起听歌', '在线多人同步听歌', 'OpenMusic 在线一起听歌平台', 'OpenMusic Listen Together'],
      url: baseUrl,
      inLanguage,
      description: seo.description,
      knowsAbout,
      mainEntity: { '@id': `${baseUrl}#webapp` },
      publisher: { '@id': `${baseUrl}#organization` },
    },
    {
      '@type': 'Organization',
      '@id': `${baseUrl}#organization`,
      name: seo.siteName,
      alternateName: ['OpenMusic 一起听歌', 'OpenMusic Listen Together'],
      description: ENTITY_DISAMBIGUATION,
      url: baseUrl,
      logo: { '@type': 'ImageObject', url: logoUrl, width: 512, height: 512 },
      knowsAbout,
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'technical support',
        url: GITHUB_ISSUES_URL,
      },
      sameAs,
    },
    {
      '@type': 'SoftwareSourceCode',
      '@id': `${baseUrl}#sourcecode`,
      name: `${seo.siteName} Open Source Repository`,
      description: ENTITY_SUMMARY_EN,
      codeRepository: GITHUB_REPO_URL,
      license: LICENSE_URL,
      programmingLanguage: ['TypeScript', 'JavaScript', 'Dart'],
      runtimePlatform: ['Node.js', 'Docker', 'Web Browser', 'Windows', 'Android'],
      targetProduct: { '@id': `${baseUrl}#webapp` },
      ...(release.appVersion ? { version: release.appVersion } : {}),
      ...(release.builtAt ? { dateModified: release.builtAt } : {}),
      author: { '@id': `${baseUrl}#organization` },
    },
    {
      '@type': 'WebApplication',
      '@id': `${baseUrl}#webapp`,
      name: seo.siteName,
      alternateName: ['一起听歌', '多人听歌', '和朋友一起听歌', '点歌房', 'OpenMusic 在线一起听歌', 'OpenMusic Sync Music Room'],
      disambiguatingDescription: ENTITY_DISAMBIGUATION,
      description: seo.description,
      url: baseUrl,
      image: ogImageUrl,
      screenshot: ogImageUrl,
      applicationCategory: 'MusicApplication',
      applicationSubCategory: 'Online Listen Together & Synchronized Music Room',
      operatingSystem: 'Web, Windows, Android, iOS, macOS',
      availableOnDevice: ['Desktop', 'Mobile', 'Tablet', 'Smart TV'],
      browserRequirements: 'Requires HTML5 & WebSocket support',
      softwareRequirements: 'Modern Web Browser (Chrome, Edge, Safari, Firefox) or optional Windows / Android client',
      isAccessibleForFree: true,
      license: LICENSE_URL,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
      audience: {
        '@type': 'Audience',
        audienceType: '异地情侣、远方好友、宿舍室友、云自习用户、办公听歌人群、开源自部署玩家与音乐爱好者',
      },
      inLanguage,
      keywords: seo.keywords,
      featureList: seo.featureList,
      softwareHelp: { '@type': 'CreativeWork', url: `${origin}/guide` },
      downloadUrl: `${origin}/download`,
      releaseNotes: `${origin}/changelog`,
      potentialAction: {
        '@type': 'UseAction',
        name: '创建或加入在线一起听歌房间',
        target: baseUrl,
      },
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

  const speakable = {
    '@type': 'SpeakableSpecification',
    cssSelector: ['h1', 'main section p'],
  };

  if (options.pageType === 'changelog') {
    const releases = release.changelogReleases.length > 0
      ? release.changelogReleases.slice(0, 10)
      : CHANGELOG_HIGHLIGHTS.map((entry) => ({
        version: entry.version,
        date: entry.date,
        url: GITHUB_RELEASES_URL,
        items: entry.items,
      }));
    graph.push({
      '@type': 'CollectionPage',
      '@id': `${pageUrl}#webpage`,
      url: pageUrl,
      name: options.title,
      description: options.description,
      inLanguage,
      speakable,
      isPartOf: { '@id': `${baseUrl}#website` },
      about: { '@id': `${baseUrl}#webapp` },
      mainEntity: {
        '@type': 'ItemList',
        '@id': `${pageUrl}#release-list`,
        name: `${seo.siteName} 版本更新历史`,
        numberOfItems: releases.length,
        itemListElement: releases.map((entry, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: `${entry.version}${entry.date ? `（${entry.date}）` : ''}`,
          url: entry.url || GITHUB_RELEASES_URL,
          description: entry.items.slice(0, 3).join('；'),
        })),
      },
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
      speakable,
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
        fileFormat: 'application/vnd.microsoft.portable-executable',
        downloadUrl: `${origin}/downloads/openmusic-desktop-setup.exe`,
        installUrl: pageUrl,
        releaseNotes: `${origin}/changelog`,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        ...(release.appVersion ? { softwareVersion: release.appVersion } : {}),
        featureList: [
          '1:1 复刻 TaskbarLyrics 纯净任务栏歌词与毛玻璃播控',
          '全局快捷收藏（Alt+Shift+L）与歌词锁定防误触',
          '房间互动轻闪提醒与本机音频缓存加速',
        ],
        publisher: { '@id': `${baseUrl}#organization` },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl}#android-app`,
        name: `${seo.siteName} Android 客户端`,
        applicationCategory: 'MusicApplication',
        operatingSystem: 'Android 8.0+',
        fileFormat: 'application/vnd.android.package-archive',
        downloadUrl: `${origin}/downloads/openmusic.apk`,
        installUrl: pageUrl,
        releaseNotes: `${origin}/changelog`,
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        ...(release.appVersion ? { softwareVersion: release.appVersion } : {}),
        featureList: [
          '正式签名直装 APK，原生媒体通知栏与息屏后台持续同步',
          '轻薄圆角双行桌面悬浮歌词（6 套配色与自由锁定）',
          '锁屏切歌、蓝牙耳机线控与听歌卡原生保存系统相册',
        ],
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
