/**
 * GitHub Releases 真实历史版本快照（最近 30 个版本），作为 /changelog 与 /api/changelog 的零延迟内置兜底。
 * 使用 .js 模块而非 .json，确保 release ZIP 打包脚本与在线升级器（deploy/updater）自动纳入托管与哈希校验。
 */
export const CHANGELOG_HISTORY = [
  {
    version: 'v3.7.62',
    date: '2026-12-12',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.62',
    items: [
      '新增网易云、QQ音乐、酷狗、汽水四平台专辑搜索、专辑分享链接解析、专辑详情查看、专辑收藏及一键收藏专辑全部曲目',
      '播放队列默认上限提升至 500 首，同步扩展未播完曲目归档至 501 首并支持超限时分段保留与安全恢复',
      '全项目深度流畅度与性能优化：自适应低配/弱显卡轻量视觉模式、零重排锚定环形虚拟队列与聊天列表、预烘焙封面氛围层、零重渲染播放进度与歌词滚动、全屏遮挡暂停背景渲染',
      '新增在线一起听（/together）与功能对比（/compare）公开介绍页及 /llms-full.txt 检索文档',
      '修复多标签页并发恢复未播歌曲冲突、快速切换搜索/歌单/专辑/电台结果串页、短曲时长异常与窗口缩窄后聊天文本裁切等问题',
    ],
  },
  {
    version: 'v3.7.61',
    date: '2026-12-11',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.61',
    items: [
      '首页底部重构为 53px 极简单行页脚，默认不展开，仅点击「关于」后按需展开简介与常见问题',
      '更新日志（/changelog）接入 GitHub Releases 真实历史版本时间轴，支持服务端定期同步与内置快照零延迟兜底',
      '全面精简使用指南（/guide）与客户端下载（/download）排版，减少冗长说明小字并将常见问题改为默认折叠',
    ],
  },
  {
    version: 'v3.7.60',
    date: '2026-12-11',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.60',
    items: [
      '新增公开「更新日志」（/changelog）页面，实时展示最新上线版本动态与历史里程碑，并完善首页底部与文档页间双向内链',
      '深度扩充「使用指南」（/guide）与「客户端下载」（/download）内容：新增五种播放模式对比表、8 项完整常见问题、四端功能对比矩阵与客户端安装 FAQ',
      '新增 AI 搜索标准概要接口 /llms.txt，便于 ChatGPT Search、Perplexity、Brave 等 AI 搜索引擎准确引用站点与功能信息',
      '管理后台「站点展示 → 搜索引擎优化」新增百度普通收录 API 推送（加密保存 Token、一键推送公开页并回报剩余配额）',
      '修复致命客户端水合覆盖：服务端首屏内联公开状态 #openmusic-ssr-state，前端零请求同步水合 seo、hreflang 与 setupRequired，彻底解决子页水合后被覆写为首页元数据及 hreflang 丢失问题',
      '首屏性能优化：移除手动业务分桶导致的 Rollup 反向合包，首页与文档页首屏 modulepreload 请求由 8 项减至 4 项，原始传输体积净减 228.88 KB，并消除 /api/setup/status 串行白屏阻塞',
    ],
  },
  {
    version: 'v3.7.59',
    date: '2026-12-11',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.59',
    items: [
      '新增「使用指南与常见问题」（/guide）与「客户端下载与多端同步说明」（/download）公开页面，并在首页底部提供简介、常见问题折叠面板与站点导航',
      '管理后台新增双站区域协同（双向 hreflang）、主流搜索引擎（百度 / Google / Bing / 360 / 搜狗 / 神马 / 头条 / Yandex）站长验证字段与 IndexNow 一键推送能力',
      '修复构建产物中 canonical、og:url、og:image 与 JSON-LD 链接退化为相对路径的问题，支持服务端按当前规范主域实时渲染完整 SEO 元数据与结构化数据',
      '优化 robots.txt（屏蔽 /api/ 与 /socket.io/ 节省抓取预算）与 sitemap.xml（包含公开页与双向 xhtml:link）',
      '修复首页开场动画重复 <h1> 及对搜索引擎爬虫渲染器的遮挡问题',
    ],
  },
  {
    version: 'v3.7.58',
    date: '2026-12-11',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.58',
    items: [
      '优化汽水二次验证弹窗样式并移除鸿蒙工程及无用文件',
    ],
  },
  {
    version: 'v3.7.57',
    date: '2026-12-11',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.57',
    items: [
      '修复外发钉扎请求复用失效长连接触发 ECONNRESET 未重试的问题',
    ],
  },
  {
    version: 'v3.7.56',
    date: '2026-12-10',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.56',
    items: [
      '修复歌词翻译元数据误判引发 503 并优化 Meting 多档超时降级预算',
    ],
  },
  {
    version: 'v3.7.55',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.55',
    items: [
      '修复高音质 Meting 解析超时引发 502 与二次重试放大问题',
    ],
  },
  {
    version: 'v3.7.54',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.54',
    items: [
      '修复首页滚动卡顿、滚动暂停动效与停滚后顶部极光闪烁问题',
    ],
  },
  {
    version: 'v3.7.53',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.53',
    items: [
      '修复跨源取链切换平台后底部播放器与桌面歌词仍显示原平台音质及来源的问题',
    ],
  },
  {
    version: 'v3.7.52',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.52',
    items: [
      '修复 GitHub Security 全部 68 项 Dependabot 安全告警：升级服务端、前端与桌面构建依赖至安全版本',
    ],
  },
  {
    version: 'v3.7.51',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.51',
    items: [
      '修复网易云云盘歌曲听完后从播放历史与我的收藏复播、试听及收藏随机/全房合拍/AI点歌无法播放的问题',
    ],
  },
  {
    version: 'v3.7.50',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.50',
    items: [
      '全面升级账户风险画像与风控列表可视化：暗色档案头、ECharts 14天趋势图、可视化规则/IP/房间/会话卡片与垂直审计时间轴',
    ],
  },
  {
    version: 'v3.7.49',
    date: '2026-12-09',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.49',
    items: [
      '修复 AI 并发上限估算过严导致 50k TPM 仅并发 1 的问题，并取消管理后台对已封禁账户/封禁记录的异常告警计数',
    ],
  },
  {
    version: 'v3.7.48',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.48',
    items: [
      '重构管理后台视觉架构与运维能力：新增音源与AI调度台、全站运维诊断与脱敏告警流，合并风控封禁及内容运营并修复孤儿常驻申请与窄屏导航',
    ],
  },
  {
    version: 'v3.7.47',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.47',
    items: [
      '重构房间 AI 提示词与情感人格体系并扩展安全控房能力',
    ],
  },
  {
    version: 'v3.7.46',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.46',
    items: [
      'Android App（v1.0.12）与 Windows 桌面端（EXE）均已同步更新，新增 openmusic:// 协议注册与外部浏览器授权回跳能力，建议客户端用户前往首页下载入口重新安装最新版。',
      '房主房间销毁（空房自动销毁、房主手动解散、管理员后台销毁及空闲自建房复用清理）时自动保存未播完歌曲（最多保留 15 天，按 source:id 去重），房主下次开新房时弹窗提示未播完数量，支持一键恢复到播放队列或清除缓存',
      'Android / iOS App 与 Electron 桌面端发起 GitHub / Linux.do OAuth 授权时携带客户端标识，外部浏览器完成授权后通过一次性短时票据安全唤回客户端并完成端内会话签发（URL 不携带凭据）；旧版 App 自动兼容站内顶层跳转登录',
      '修复移动端 App 内使用 GitHub 登录后网页授权完成无法跳回 App、停留在浏览器页面的问题',
    ],
  },
  {
    version: 'v3.7.45',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.45',
    items: [
      '大幅增强手机浏览器（Android / iOS）切后台与锁屏播放稳定性，优化后台自动切歌衔接、音频会话保活与回到前台时的秒级探活重连恢复',
      '全面升级锁屏媒体卡片、通知栏与 iOS 灵动岛 / 安卓实况胶囊兼容体验，支持同步展示高清专辑封面、实时真实进度、房间倍速及后台锁屏快捷切歌与暂停控制',
      '修复手机浏览器挂后台后出现半开僵尸连接断联、单人房短暂断线被永久冻结暂停、歌曲播完停住或回到前台后当前歌曲消失的问题',
      '修复部分专辑封面在系统媒体通知卡片被判定尺寸过小而回退显示网站图标的问题',
      '修复 iOS 手机浏览器默认音量下不必要的 Web Audio 接管及后台切歌重建音频元素导致停播的问题',
    ],
  },
  {
    version: 'v3.7.44',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.44',
    items: [
      '贵宾管理新增成员「上次在线时间」记录与「已离房」筛选视图，按久未上线优先排序并高亮长期未在线成员，方便房主与管理员清理贵宾列表',
      '优化进房路由与懒加载过渡，消除重复加载屏闪烁及冷启动进房时的白光瞬闪，保持连接加载动画连贯过渡',
      '修复 iOS 手机端及 Safari 浏览器下小肥鱼桌宠因 WebM 透明通道不兼容出现黑底的问题，自动切换为透明 PNG 轻呼吸动效',
    ],
  },
  {
    version: 'v3.7.43',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.43',
    items: [
      '全屏歌词页新增双语翻译「译」一键切换、手动浏览歌词「回到当前」定位按钮、按 Esc\\ 快捷收起及同频人数状态展示',
      '重做音乐空间连接加载页黑胶质感视觉（全 GPU 动画、兼容精简模式与减弱动态效果）',
      '全面升级全屏歌词页唱盘唱臂布局（转轴外置、唱头沿黑胶纹路落针、静止环境光反射）与无重排跟滚流畅度',
      '系统优化「我的收藏」、播放队列、搜索结果、热歌榜、个人歌单、音乐电台、播放历史及成员/在线列表快速滚动性能，消除滚屏掉帧',
      '优化高饱和专辑封面的背景取色收敛，避免深蓝等高彩度封面导致全屏背景过曝刺眼',
      '修复搜索框、电台搜索右侧清空按钮与首页「已保存」徽章垂直错位的问题',
    ],
  },
  {
    version: 'v3.7.42',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.42',
    items: [
      '解除网易云个人音乐云盘 500 首展示限制（配合 Meting-API v3.4.10，单次并发有序拉取上限提升至 5000 首）',
      '超大容量云盘（5000 首以上）或遇上游临时限流截断时，展示真实总数并提供「加载更多」增量续拉',
    ],
  },
  {
    version: 'v3.7.41',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.41',
    items: [
      '房间「个人歌单」新增网易云音乐云盘入口，支持直接试听与点歌（配合 Meting-API v3.4.9）',
      '向普通成员与房间管理员开放房间设置「账号」绑定与「个人歌单」同步',
      '大幅优化首页与热歌榜（网易 / 平台 / 本房精选）快速滚动流畅度，热榜切栏保活图片不再卸载重载',
      '隐藏圆角弹框及内部滚层溢出视觉滚动条',
      '更新 README 首页大厅与房间点歌主界面预览图',
      '修复播放队列歌曲名悬停或触碰仍弹出浏览器原生提示框的问题，统一为液态玻璃提示框',
    ],
  },
  {
    version: 'v3.7.40',
    date: '2026-12-08',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.40',
    items: [
      '修复四平台收藏同步未读取任务凭证解析器导致的静默失效并补齐告警观测与回归测试',
    ],
  },
  {
    version: 'v3.7.39',
    date: '2026-12-07',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.39',
    items: [
      '新增四平台收藏同步、房间微互动与果冻滚动，修复播放偶发无声、封面白边与热榜误跳平台',
    ],
  },
  {
    version: 'v3.7.38',
    date: '2026-12-07',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.38',
    items: [
      '改进：房间扫码绑定支持四平台非 VIP 账号本地登录并查看个人歌单，仅关闭全站共享',
      '改进：首页点击「共享会员」先引导登录，「赞赏」保持免登录直接打开',
      '改进：优化手机端房间页面顶部留白与「我的收藏」分类选择布局，歌名展示更完整',
      '错误修复：修复试听、聊天音乐卡片及异常降质/跨源切流时响度未同步对齐的问题',
    ],
  },
  {
    version: 'v3.7.37',
    date: '2026-12-07',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.37',
    items: [
      '房间「个人歌单」与「我喜欢」直达：绑定网易云、QQ 音乐、酷狗或汽水账号后，可在房间页与设置中一键打开「个人歌单」，直接浏览「我喜欢」、自建及收藏（含私密）歌单，支持曲目检索、分页试听与单曲/一键点歌本页。',
      '酷狗概念版 / 正版双版本适配：扫码绑定与全站共享会员页全面支持酷狗概念版与酷狗正版双版本切换识别与版本徽标展示。',
      '共享会员星墙合并与互斥拦截：致谢星墙合并展示首页与房间共享的有效会员，同一账号重复共享时给出暖心拦截提示，自动保持首页共享与房间共享互斥，避免重复提交。',
      '四平台统一 -18 LUFS 响度适配：接入 Meting 四平台统一响度标准与峰值防削波公式，网易云、QQ、酷狗、汽水切歌音量听感更均衡，同步移除已无需手动微调的酷狗倍率、汽水音量基准与汽水同源代理开关。',
      '安全与性能加固：房主转让时自动清空原房主房间音乐凭证；新增共享会员墙短时缓存与并发合并（singleflight）、个人歌单限流与请求取消传递、酷狗版本凭证透传及房名备注防注入校验。',
      '大肥鱼桌宠漫游朝向修复：补全 螃蟹走路 原生朝左判定并同步起跑首帧朝向，彻底解决角色向左移动却向右奔跑的问题。',
    ],
  },
  {
    version: 'v3.7.36',
    date: '2026-12-07',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.36',
    items: [
      '全站液态玻璃外观：界面焕新为通透液态玻璃风格，手机端房间底栏升级为悬浮药丸；主题色面板新增「减弱玻璃透明」一键开关，自动联动纯净模式与系统设置。',
      '全新沉浸式赞赏与共享会员页：升级为全屏动态页面，支持 3D 翻面赞赏卡、保存二维码与致谢星墙切换；共享会员新增撤销 ID 一键复制与继续共享入口。',
      '播放与歌词快捷交互：新增进度条悬停时间预览、侧栏歌词悬停时间戳跳转、全屏双击黑胶快捷收藏，以及歌词微调、滚轮调音量实时提示。',
      '点歌与聊天实用增强：热歌榜实时标注「已在队列」、搜索框支持一键清空、踩歌临近自动切歌预警；聊天室新增未读新消息计数胶囊、大图双击缩放与顶部轻提示悬停暂停消失。',
      '可读性与流畅度：浅色专辑封面自动压暗背景保证文字清晰；优化搜索列表、房间长表单滚动流畅度及高刷屏播放性能。',
      '全站交互质感升级：统一升级滑移分段控件与平滑滚动数字，完善队列拖拽发光落点、试听封面音柱、收藏绽放、桌面歌词呼吸灯及聊天歌曲卡片反馈。',
    ],
  },
  {
    version: 'v3.7.35',
    date: '2026-12-06',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.35',
    items: [
      '新增「全房合拍」播放模式，融合在线成员收藏，优先播放共同收藏与共鸣歌手',
      '大厅公开房间新增口味匹配标签（并同步用于随机匹配加权），热歌榜新增「本房精选」可回听房内高光曲目',
      '点赞、收藏与同频收藏新增队列果冻弹动与顶部实时提示',
      '音量面板新增切歌平滑淡入淡出开关',
      '房间主题色支持默认跟随专辑封面自动变化或手动锁定，支持点击房间号一键复制',
      'Electron 桌面端新增 Alt+Shift+L 全局快捷收藏与桌面歌词轻闪脉冲提示',
    ],
  },
  {
    version: 'v3.7.34',
    date: '2026-12-04',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.34',
    items: [
      'fix: 全量深度审查加固前后端并发同步、会话安全、代理缓存及音量滚轮交互',
    ],
  },
  {
    version: 'v3.7.33',
    date: '2026-12-04',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.33',
    items: [
      '鼠标悬停在音量图标上即可直接滚动滚轮调节音量（每次 ±1%），无需先点击展开滑条；同步更新按钮提示与新人指引文案。',
    ],
  },
  {
    version: 'v3.7.32',
    date: '2026-12-04',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.32',
    items: [
      '修复弱网切网、并发 401、多标签续期与 Cookie 落盘延迟下，客户端误清续期资格、复用旧代际刷新任务或误返未登录把用户踢回登录页的问题',
      '修复第三方音源直链 401、同源媒体代理透传上游 401（MEDIA_UPSTREAM_HTTP_ERROR）及无业务码裸 401 被误判为账户掉登录的问题，改为按音源异常走换链兜底；同源明确账户 401 自动续期恢复',
      '修复服务端慢响应并发调用 clearAccountSessionCookie 乱序覆盖刚续期新 Cookie 的竞态，将刷新轮换宽限期由 60 秒提升至 180 秒，并区分合法私钥陈旧 sid（ACCOUNT_DEVICE_SESSION_MISMATCH）与真实密钥失配',
      '修复 Socket 重连携带陈旧握手 Cookie、30 秒巡检跨代误踢已续期新连接、Redis 瞬时抖动误发 session_invalidated 与长期会话 openmusic_token 永不续签的问题',
      '增强设备密钥读取稳定性：assertDeviceSession 改为只读复核（不再因短暂读空覆写磁盘密钥），补齐 IndexedDB 超时保护与旧版 WebView 超时信号兼容',
      '歌手随机（artist-shuffle）默认自动过滤括号及尾部高置信伴奏版本，保护正常歌名与纯音乐/器乐曲目不被误杀',
    ],
  },
  {
    version: 'v3.7.31',
    date: '2026-12-04',
    url: 'https://github.com/qq01-hub/openmusic/releases/tag/v3.7.31',
    items: [
      '统一 IPv6 地址格式，按 RFC 5952 规范化，并将 IPv4 映射地址还原为 IPv4。',
      '会话共享识别、风控计数、媒体续传、访问限流和审计节流按 IPv6 /64 网段归并，减少隐私地址轮换导致的误判。',
      '兼容读取旧 /128 风控索引。历史会话首次升级或窗口过期时重新开始计数，避免累加旧窗口造成误报。',
      '全站封禁和在线踢人支持单个 IPv6 地址和 IPv6 /64 网段。服务启动时会规范化历史 IPv6 封禁记录。',
      '管理后台支持长 IPv6 地址换行，更新了封禁输入示例。歌曲播放地址和歌词响应按同一 IPv6 /64 网段识别配对。',
      '本次发布涉及 Web 和服务端，Redis 无需离线迁移。已接入在线升级的站点可在「管理后台 → 系统设置 → 系统升级」升级。',
    ],
  },
];
