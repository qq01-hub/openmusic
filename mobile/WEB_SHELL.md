# WebView Shell

此移动端已是纯 WebView 容器，启动后直接加载 Web 页面：

网页音频缓存上限 2 GB、128 首、单曲 256 MB，保留 7 天，按平台、歌曲和音质复用；缓存失败继续在线播放，汽水仍在本地解密

聊天设置新增默认关闭的「所有消息提醒」，授权后仅在本机提醒新消息，关闭后保留 @ 提醒；依赖浏览器通知支持，桥接协议不变，发布或回退只需切换网页资源

首页及公开房间列表可在未登录时浏览，加入房间、点歌和播放默认要求先登录 OpenMusic 账户；后台开启「允许匿名登录」后，网页通过现有 HttpOnly 设备 Cookie 和 Redis 绑定建立游客身份，可使用房间、点歌、播放及 Redis 收藏，原生端不能自报身份或绕过服务端权限，账户受限时仅音乐 URL 取链返回指定替代曲，其他业务仍拒绝，桥接命令名和字段不变，升级后刷新网页资源，不要清除 Cookie、WebView 存储或应用数据

匿名开关默认关闭，`GET /api/auth/session` 在未登录响应中追加可选 `anonymousAllowed` 布尔值，`authenticated` 仍为 `false`；开启后 bootstrap 可返回当前游客 `clientId` 和公开音源能力，不返回账户凭据或登录私钥，旧网页可继续要求账户登录，原生壳无需新增命令

匿名身份仍受站点封禁、房间权限、风控额度和异常访问验证约束，关闭开关后服务端拒绝匿名请求并在下一次 Socket 操作或最长 30 秒的会话检查时断开；匿名昵称不写入账户记录，匿名收藏由 Redis 持久化，清除设备 Cookie 或换设备不自动找回，跨设备同步仍需账户登录

旧游客首次登录时，服务端通过仍有效的签名身份或 HttpOnly 设备 Cookie 对应的 Redis 绑定恢复可验证的归属，再迁移收藏与房间，本地收藏和分类在登录后补导入，成功前保留缓存，原生端不能用缓存 clientId/deviceId 作为身份恢复授权

网页登录改用服务端非对称签名的三天访问令牌，刷新凭证在首次登录 30 天内通过 HttpOnly Cookie 无感轮换，原生端不得获取、保存或通过桥接传递私钥和刷新凭证，续期后的 Socket 重新握手仍由网页完成，超过刷新期限必须重新登录

服务端会断开访问令牌过期的空闲 Socket，并周期复核会话撤销与账户限制，网页先静默恢复有效登录和房间连接，临时网络失败不清除原房间，原生端无需新增命令或自行重传凭据

微信通用代理同样要求账户登录，未登录微信首登仅允许专用 `/api/auth/wechat/start`、`/qr`、`/poll`、`/account` 链路，文件传输助手 UIN 由服务端向微信核验，不接受原生桥接或网页自报 UIN/openid，历史微信身份索引保持不变

新增接口盒子聚合扫码登录使用独立 `/api/auth/social/{wechat_scan|qq_scan}/{start|poll|complete}` POST 链路，请求体包含 `action: login|bind`，轮询与完成还须包含 `flowId`，凭据保存在服务端 Redis 与 HttpOnly Cookie，绑定请求复用现有设备签名校验，不接受客户端自报 openid

展示顺序为微信扫码登录、QQ扫码登录、微信文件传输助手登录，前两项由后台独立开关控制，新微信 `wechat_scan` 的 openid 与历史 `wechat` 的 UIN 独立，已有账户须在账户管理中显式绑定，原生桥接命令不变，二维码内嵌展示不依赖外部回调唤起

聚合微信与 QQ 二维码显示后不再定时查询，手机确认后由用户点击「我已完成扫码，检查登录」，检查期间禁用重复操作，普通检查间隔至少 7 秒，上游限流冷却 60 秒，恢复按钮与二维码到期提示仅使用本地计时，不自动发起网络请求，原生壳无需新增命令

首页封面通过受限的 `GET /api/meting?type=pic` 公开读取，普通歌曲信息、歌词、播放地址和通用媒体代理继续鉴权，原生端无需新增桥接命令
网页外语歌词先显示原文，再通过受账户身份、设备校验、站点风控和分布式限流保护的 `POST /api/music/lyrics/translate` 请求补全中文译文，请求仅含 `source / id`，服务端重新读取歌词并复用后台 AI 文字模型与额度，未开启 AI 或翻译失败时继续显示原文，原生媒体桥接字段与命令不变，旧网页可忽略新增接口
房间快照追加可选 `lyricOffsetSeconds`，正数表示歌词延后，旧快照缺省为 0；房主或正式管理员通过 `adjust_room_lyrics` 提交 `{ songId, source, queueId, delta, requestId }`，`delta` 仅允许 ±0.5 秒，总偏移限制 ±30 秒，服务端校验在线身份与连接、当前曲目及限流，重复请求不会重复调整，失败 ACK 提供 `error / code`，成功通过 `room_update` 向本房间同步当前歌曲偏移
歌词偏移按房间和歌曲 `source:id` 保存在现有 Redis 房间快照的 `lyricOffsets` 字段，每房间最多 1000 首非零偏移，调回 0 时释放记录，旧快照无需迁移；网页统一校正歌词时间戳，Android 通知栏与悬浮歌词继续接收已校正的 `lyric` 文本，无需新增原生命令，旧客户端可忽略新字段并保持原有歌词时序
发布时先升级服务端再升级网页，回退时恢复旧版本即可忽略新增字段，保留 Redis 快照可保留微调记录；Folia 宿主时钟追加可选 `lyricOffsetSeconds`，只修正歌词时钟与歌词点击定位，不改变音频或节拍时钟
微信扫码轮询遇到短暂网络故障由网页有限重试，完成登录的确认凭证仅在服务端写入成功后消费，过期或拒绝仍需重新扫码

```bash
flutter run --dart-define=OM_SERVER_URL=https://your-host
```

当前房间页通过 `flutter_inappwebview` bridge 自动报送 Android 通知栏媒体状态，并响应 `play`、`pause`、`seek`、`next`、`lyrics`、`toggleMode`、`toggleFavorite`。通知栏的按钮、进度拖动与模式切换都依赖网页同步的权限字段；网页和服务端仍负责最终权限校验。Android 13 及以上首次播放需允许通知权限；悬浮歌词还需要系统悬浮窗权限。

播放模式追加 `artist-shuffle`，房间快照追加可选 `artistShuffle: { artist, source, includeCollaborations, includeAccompaniment? }`，由网页的播放模式菜单填写歌手与音源，默认过滤合唱和标注为伴奏的版本，旧网页和旧房间快照省略 `includeAccompaniment` 时仍默认过滤伴奏，仅房主或正式管理员可提交 `set_room_play_mode` 的同名附加字段，未找到符合歌手、合唱及禁播规则的歌曲时返回 `INVALID_ARTIST` 并保留原模式，上游失败返回 `ARTIST_LOOKUP_FAILED`

歌手曲库通过现有音乐搜索分页获取，以音源可返回的结果为准，重复页停止，查询最多 40 秒、2000 条搜索结果，达到上限时拒绝切换，避免把截断结果当作完整曲库；已播歌曲权重为未播的十分之一，全部可选歌曲播过后重置，曲库和本轮记录仅保存在服务端现有 Redis 房间快照，不向客户端广播曲库

歌手随机保留普通队列，插队与优先歌曲继续生效，无可播放歌手歌曲时显示错误而不回退私人漫游；原生 `toggleMode` 沿用网页权限，未配置歌手时跳过该模式，已有配置时复用配置，桥接字段和命令名不变，先升级服务端再刷新网页，旧客户端忽略附加字段，回滚旧服务端会将该新模式恢复为顺序播放，无需迁移或修改环境变量

用户轮播的房间快照与 `room_update` 追加可选 `upcomingSong`，由服务端按现有插队、轮次、点赞与离线置后规则计算，只包含既有公开歌曲字段，不消费队列或推进轮次；网页在播放剩余 20 秒时于队列顶部用切歌同款黑色气泡预告下一首歌名、歌手和点歌人，持续显示 10 秒且不展示倒计时，暂停或没有预告歌曲时隐藏，原生桥接命令不变，旧网页忽略新字段，新网页连接旧服务端时不显示预告，先升级服务端再刷新网页资源

AI 桌宠调用新增服务端到网页的 Socket 事件 `room_ai_desk_pet`，仅发送到发起聊天的已认证连接，payload 为 `requestId / roomId / userId / expiresAt / command / args`，`command` 仅为 `get_state` 或 `control`；网页核对成员、房间、开关、过期时间与动作白名单并幂等执行，ack 返回同一 `requestId` 和 `success`，成功附状态或 `status: started|shown|unchanged`，失败附 `code / error`

桌宠动作由网页现有组件处理，原生无需新增命令，页面互动不会触发真实业务按钮；旧网页无监听时5秒超时，模型得到未确认结果，不影响房间播放，断线或换房不向新连接补发动作，发布顺序为先兼容服务端、再刷新网页资源

系统音频焦点中断只暂停本机跟播，不修改房间 `isPlaying`，也不由后台同步、回到前台或系统媒体 `stop` 自动抢回音频输出；浏览器后台收到的媒体 `pause` 无法可靠区分外部抢占与耳机暂停，因此仅中断本机，需点击网页开启声音或有权限的系统播放键主动恢复

iOS 网页配置音频时尝试将 `navigator.audioSession.type` 设为 `playback`，普通直链播放使用原生 audio；iOS 酷狗播放链使用现有同源媒体代理后，才在用户手势唤醒 `AudioContext` 后接入增益输出。房主开启汽水同源代理且浏览器本地解密得到 blob 后，同样接入增益输出；普通汽水本地解密、跨源兜底和其他直链不接入 Web Audio。现有沉浸频谱模式仍按同源代理接入，音量与频谱复用同一媒体源，加载前设置 `crossOrigin=anonymous`，仅接入同源或本地 blob 音频

iOS 增益输出下本机静音保持媒体元素未静音，以极小非零增益维持输出管线；关闭系统播放绑定或没有暂停权限时，网页系统媒体的 `play` 和 `pause` 只切换本机静音与恢复原音量，房间正在播放时刷新系统媒体播放状态，房间暂停时不因此续播或更改房间状态；切歌时已授权或已正常播放的音频跳过解锁探测，探测成功不再额外暂停，metadata 到达后立即刷新待处理进度快照，桥接字段和命令名不变

网页上报原生媒体状态的 `playing` 同时考虑房间状态与本机焦点中断，桥接字段和命令名不变，已有权限校验仍然生效

搜索点歌沿用 Socket `add_song`，可选布尔字段 `jump: true` 表示点歌并插队，省略时保持原行为；服务端一次校验点歌规则、连接归属及房间 `memberJumpEnabled`，默认仅房主和管理员可用，普通成员需在房间设置中开启「允许成员插队」；服务端生成可选队列标记 `jumpNext` 并持久化，消费时清除，使本次下一首请求优先于单曲循环或收藏随机但不切换原播放模式，旧队列缺省为无此请求，客户端不得自行提供该标记

创建密码房时同步 `hasPassword` 与 `isLocked`，复用空房及恢复旧快照时同样保持锁状态一致，原生桥接命令和 `join_room` 密码校验保持不变

当前曲点赞复用 `toggle_queue_like` 与 `queueId`，仅在房间成员身份下操作；新增可选快照字段 `currentLikedByIds` 单独计数，不影响待播 `likedByIds` 排序，循环回收时清空，旧快照缺省为空，旧客户端可忽略该字段

房间快照和 `set_room_song_request` 追加可选布尔字段 `queueLikeSortEnabled`，缺省为开启，仅房主或正式管理员可修改；关闭时待播点赞仍计数，服务端排序忽略点赞，插队和手动排序继续优先，原生桥接命令不变

漫游由服务端向音乐接口请求，网页经 Socket 接收结果；快照追加可选 `randomError` 提示，失败等待重试时 `randomLoading` 为 `false`，网页显示失败提示，服务端约 30 秒后自动重试，旧网页可忽略该字段，原生端无需自行请求或重试

正式版只接受 HTTPS `OM_SERVER_URL`，且 Android Manifest 禁止明文流量；debug/profile 使用 local flavor 时仍可连接本机或局域网 HTTP 服务。配置值必须是纯 Origin，不能包含账号、路径、查询参数或片段。

WebView 只把配置的站点 Origin 视为可信页面。普通外链交给系统浏览器，非 HTTP(S) 导航会被拒绝；Linux.do / GitHub OAuth 只能从本站既有 `/api/auth/*/start` 或后台授权起点进入短时 HTTPS 流程。任何非本站顶层页面都不能调用下列桥接，也不能接收原生通知栏发出的播放命令。原生端会在受信**顶层**页面文档开始时注入一次性 `window.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__`；所有桥接 payload 必须携带 `bridgeToken`。跨域 iframe 不会获得该令牌；本站的 Sonic Workshop iframe 额外以 `sandbox="allow-scripts"` 运行，形成 opaque origin，因而不能读取顶层页面令牌。新增同源 iframe 时也必须采用等效隔离，或改为独立 Origin。

汽水二次验证的完成消息只接受对应 iframe 的 `contentWindow`，不能仅按 Origin 信任；验证 iframe 保留既有 sandbox 权限（含 `allow-same-origin`），不能视为与 opaque 隔离等效，相关 Android 隔离风险需另行审计；Sonic Workshop 的 ES module 静态资源需精确返回 `Access-Control-Allow-Origin: null`（不允许凭据）

```js
window.flutter_inappwebview.callHandler('omPlayerState', {
  bridgeToken: window.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__,
  title: song.name,
  artist: song.artist,
  cover: song.pic,
  playing: player.playing,
  position: player.currentTime,
  duration: player.duration,
  canPause: permissions.canPause,
  canSkip: permissions.canSkip,
  canSeek: permissions.canSeek,
  lyric: currentLyric,
  lyricLine: currentLyricLine,
  lyricSub: currentLyricTranslationOrNext,
  playMode: room.playMode,
  playModeLabel: playModeLabel,
  canChangeMode: permissions.canChangeMode,
  favorited: isFavorite,
});

window.addEventListener('omNativePlayerCommand', ({ detail }) => {
  if (detail.action === 'play') player.play();
  if (detail.action === 'pause') player.pause();
  if (detail.action === 'seek') player.seek(detail.time);
  if (detail.action === 'next') nextTrack();
  if (detail.action === 'lyrics') openPlayerLyrics();
  if (detail.action === 'toggleMode') changePlayMode();
  if (detail.action === 'toggleFavorite') toggleFavorite();
});
```

`lyrics` / `lyric` 仅是当前可显示的歌词文本（兼容旧客户端）；新增可选字段 `lyricLine`（当前句原文）与 `lyricSub`（译文或下一句预览，无则空字符串），旧客户端自动忽略，新版 Android 桌面歌词在缺少新字段时自动兼容拆分旧 `lyric`。`toggleMode` 必须由网页先检查控播权限，`toggleFavorite` 只操作当前用户自己的收藏。原生端的「词」按钮在未授予悬浮窗权限时由通知栏直接打开应用并弹出说明对话框，经用户确认后再前往系统悬浮窗权限页（后台播放服务不再主动 `startActivity`），获准后在 Android 8.0 及以上使用 `TYPE_APPLICATION_OVERLAY` 显示轻薄半透明圆角底板双行桌面歌词浮窗（默认极光白无硬描边，柔和阴影通透耐看）；浮窗可拖动并记忆位置，轻触歌词呼出胶囊控制栏（支持「锁定/解锁」「底板开/关」「A-/A+ 字号」「极光白/墨韵黑/绯樱红/云霞紫/晴空青/暖阳金 6 套配色」与「关闭」，3.5 秒无操作自动淡出，所有偏好本地持久化），锁定后必须先解锁才能移动或关闭。通知权限仅在首次播放同步媒体通知时按需申请，不在冷启动瞬间强弹。

网页可调用的 Android 原生工具是受限白名单，避免把任意 Intent 暴露给不可信页面：

```js
const bridgeToken = window.__OPENMUSIC_NATIVE_BRIDGE_TOKEN__;
await window.flutter_inappwebview.callHandler('omNative', { action: 'vibrate', bridgeToken });
await window.flutter_inappwebview.callHandler('omNative', { action: 'share', text: '...', bridgeToken });
await window.flutter_inappwebview.callHandler('omNative', { action: 'openExternal', url: 'https://...', bridgeToken });
await window.flutter_inappwebview.callHandler('omNative', {
  action: 'saveImage',
  dataUrl: 'data:image/png;base64,...',
  filename: 'OpenMusic-房间听歌卡-今日-黑胶画报.png',
  bridgeToken,
});
```

`openExternal` 只允许 `http` 或 `https` URL；分享文本最长 2000 个字符；`saveImage` 仅接受 `image/png`、`image/jpeg`、`image/webp` 的 Base64 Data URL，解码上限 12 MB 并校验图片魔数与可解码尺寸，文件名经 basename 清洗并强制匹配 MIME 扩展名。

### 账户昵称兼容

账户昵称由服务端账户记录保存，登录和会话响应追加可选 `account.nickname`，`join_room` 和 `rename_user` 成功响应追加可选 `accountNickname`，原事件名、字段和桥接命令保持兼容

网页在首页编辑结束或房间内改名时保存昵称，重连与换设备以账户昵称恢复，房间内重名的数字后缀仅用于展示，WebView 不以本地昵称缓存作为账户权威数据，无需新增原生命令

音乐会员在已登录账户中加密保存，新建或复用房间时从账户恢复为私有账号，绑定保存失败返回 `ACCOUNT_MUSIC_SAVE_FAILED`，创建时恢复失败返回 HTTP 503 和 `ACCOUNT_MUSIC_RESTORE_FAILED`，不得视为创建成功后清空本机设置，重试创建可复用已创建的空房间；开启匿名登录时沿用原设备 Cookie 身份和房间扫码、绑定、列表、解绑接口，会员凭证仅在服务端加密缓存，同一身份重建房间可恢复，清除 Cookie 或换设备不能自动找回，匿名解绑会清理该平台缓存，关闭匿名登录后拒绝后续匿名操作；匿名保存失败返回 `MUSIC_COOKIE_CACHE_SAVE_FAILED`，恢复失败返回 HTTP 503 和 `MUSIC_COOKIE_CACHE_RESTORE_FAILED`，登录正式账户时可迁移已核验的旧设备缓存，不覆盖账户已有或主动删除的会员，旧房间补存不复活删除记录，无新增桥接命令或原生包迁移

### iOS 网页音量兼容

iPhone 和 iPad 的房间播放、试听和聊天音乐卡片统一使用 Web Audio 输出链路，共享音频在首次创建与重建时立即接入，不依赖曲目响度、主题或切歌钩子，用户音量与曲目响度补偿只相乘一次，音量为零时同步设置媒体静音，调高后解除静音，试听和聊天音乐卡片各自使用独立增益

iOS 普通音乐外链保留原生直链播放，酷狗和已启用的视觉代理按既有媒体代理规则取链，本站地址和 blob 保持原样；直链模式下音量调节受 iOS 系统限制，音量为零使用媒体元素静音；汽水继续在浏览器 Worker 本地解密为 blob，房主启用汽水同源代理时仅通过媒体代理转发密文并在解密后的本地播放链路接入 Web Audio，服务端不参与解密，代理鉴权、限流和目标限制保持不变

首次播放仍遵守用户手势授权，暂停待播时的用户点击也会恢复已创建的音频上下文，首次创建试听输出时在异步取链前发起恢复，兼容标准与 webkit 前缀的 AudioContext，iPad 桌面 UA 按触摸设备识别，Android 与桌面普通播放保留原有元素音量控制，无新增桥接字段或原生命令

发布需升级网页资源，服务端沿用现有代理接口与配置，注意 iOS 代理流量增加，iOS 27.2 Safari 真机的静音、切歌、锁屏与蓝牙输出仍需验收，回滚网页版本恢复原音量路径


### iOS 系统媒体

iOS 继续使用同一 WebView、可信顶层来源和桥接令牌校验，不新增网页事件、账户凭据或服务端字段，原有 Android 协议保持兼容

`com.openmusic.app/native` 在 iOS 隐式 Flutter 引擎初始化时注册，`requestNotificationPermission` 无操作返回，`updatePlaybackNotification` 只在本机播放状态由暂停或系统中断恢复为播放时激活 `AVAudioSession.playback`（并在系统音频中断或媒体服务重置时清除激活标记），不根据周期上报持续抢焦点，`clearPlaybackNotification` 释放原生会话，外部链接仍限定用户手势及 HTTPS

歌曲信息、封面、进度与锁屏／控制中心操作由现有网页 Media Session 提供，不在原生侧重复注册 MPRemoteCommandCenter 或播放远端音频，不额外请求封面或获取 Cookie，权限裁决继续由网页及服务端完成

保留 `UIBackgroundModes: audio`，补齐现有 SceneDelegate 的场景声明，最低系统版本仍为 iOS 15，后台音频能力不等于保证网页永不被系统挂起，不增加静音保活或自动抢音频焦点逻辑

iOS 系统媒体能力仍需在真机验收锁屏、控制中心、耳机、通话中断、权限拒绝、离房清理及后台切歌，Windows 检查不能替代此验收，无服务端或 Redis 迁移，回滚移动端包和对应网页资源即可

## 异常访问人机验证兼容性

待验证时服务端断开该账户的现有 Socket 并拒绝新握手，网页暂停自动重连与入房重试；验证通过后恢复连接，管理员放行后可点击刷新验证状态恢复，切回页面也会复核待验证状态，断线期间的修改请求不自动补发

站点开启异常访问验证后，受保护资源可能返回 `403 ACCOUNT_HUMAN_CHECK_REQUIRED`，Socket 操作可能收到同名错误码及 `account_human_check_required` 通知，网页使用 Turnstile `risk_challenge` 完成验证，原生桥接不获取令牌、不代替服务端判定，也不自动重放被拒的点歌或其他修改操作

原生桥接命令与播放状态字段不变，刷新凭证仅用于恢复网页会话，不清除待验证轮次，旧网页缺少验证界面时仍被服务端安全拒绝，更新网页后再完成验证，Android/iOS WebView 的 Cloudflare 可达性和交互仍需真机验收


### 设备持有证明

网页使用安全上下文中的 WebCrypto P-256 不可导出私钥，并由 IndexedDB 持久化，原生桥接不得导出或代传私钥
取链、歌曲信息、搜索、续期、风险验证码及 Socket 握手由网页签名，新协议错误为 ACCOUNT_DEVICE_PROOF_REQUIRED、ACCOUNT_DEVICE_PROOF_REPLAY、ACCOUNT_DEVICE_RATE_LIMITED
设备证明失败先复核会话，旧未绑定会话自动迁移；已绑定密钥失配或重放仍拒绝，限流错误等待后重试，已绑定会话不得降级为只携带 Cookie
旧有效会话未绑定公钥时自动迁移，同一公钥重复迁移幂等成功，已绑定公钥不得覆盖；清除 WebView 站点存储会失去设备密钥并需要重新登录
旧网页无设备证明能力时，未绑定会话仍可按原登录、续期和 Socket 协议使用，最长不超过首次登录后的 30 天绝对期限，刷新与重启不延长；新版网页自动绑定后强制设备证明，旧版本不能对已绑定会话降级
原生媒体播放和 /api/media-proxy 仍使用现有账户鉴权与额度，不携带设备签名，已取得的媒体地址不属于本轮可收回范围
Android / iOS WebView 的密钥持久化、后台恢复与第三方授权返回仍需真机验收，本轮浏览器测试不能替代真机结果

取 URL、汽水源信息和歌曲详情共用账户级取链额度，HTTP 429 / ACCOUNT_RATE_LIMITED 时按 Retry-After 等待，不清除会话，不立即循环重试；音频下载与桥接字段不变

GitHub / Linux.do 账户登录由网页签名请求授权入口后再跳转，不依赖临时设备 Cookie，仍必须保留 OAuth state Cookie；微信 WECHAT_OFFICIAL_INIT_UNAVAILABLE 表示确认后初始化重试耗尽，应重新获取二维码，不能自动重放旧扫码票据，原生桥接不变

微信 start 新增非凭据 flowId，网页在二维码图片、poll 与 account 完成请求中传递；WECHAT_LOGIN_REPLACED / 409 表示轮次被刷新或其他页面替换，停止旧轮次并提示重新获取二维码，不自动重试，不改变原生桥接

一键点歌使用 add_songs Socket 事件，payload 为 {songs: Song[]}，每批 1–100 首，ack 返回 success / added / skipped / failed，先发布服务端再更新网页，旧 add_song 保留；禁止超时后自动重放批次，重试前由当前队列去重，原生桥接不变
Socket 每次握手前恢复账户会话及身份 Cookie，服务重启或网络暂不可用时保留房间入口并退避重试，真实撤销、封禁和失效仍按服务端处理

设备密钥在 IndexedDB 中按当前 origin（协议、主机、端口）保存，升级时复用该 origin 下的旧 primary 密钥；登录方式列表独立于会话校验读取，昵称保存失败不改变已核验登录状态，桥接命令无变化
不同端口的设备密钥隔离不代表 Cookie 按端口隔离，同主机多套部署须使用不同域名并保留 host-only Cookie，不能共用一套 Redis 账户命名空间作为独立租户

### 客户端 OAuth 外部授权回跳与未播完歌曲恢复

- Android / iOS 移动端壳与 Electron 桌面端注册自定义协议 `openmusic://auth/callback`，移动端在可信顶层页面文档开始时额外注入非凭据能力标记 `window.__OPENMUSIC_NATIVE_OAUTH_CALLBACK__ = true`；Electron 通过 `electronAPI.openExternal`、`electronAPI.onOAuthCallback` 与 `electronAPI.consumePendingOAuthCallback` 提供同等能力。
- 支持回调能力的客户端在发起 GitHub / Linux.do OAuth（含 `account-login`、`account-bind`、房主 `bind` 与 `recover`）时向 `/api/auth/{github|linuxdo}/start` 携带 `client=app|desktop` 与 `responseMode=json`，由系统浏览器打开授权页；服务端回调页不向外部浏览器写入业务会话 Cookie，仅生成绑定原客户端 HttpOnly 挑战 Cookie 的一次性短时 Redis 票据（180 秒过期），通过 `openmusic://auth/callback?provider=...&purpose=...&ticket=...` 唤回客户端（URL 不携带任何会话令牌或私钥）。
- 客户端校验协议与票据格式后向可信顶层页面派发 `omNativeOAuthCallback`（或 Electron `onOAuthCallback`），网页携带本机 HttpOnly 挑战 Cookie 及既有 `X-OpenMusic-Device` 签名调用 `POST /api/auth/{github|linuxdo}/client-exchange` 原子核验并消费票据、签发客户端内 HttpOnly 会话 Cookie。旧版未注入回调能力标记的移动端壳自动回退至既有站内顶层跳转登录，普通网页浏览器保持原 `client=web` 流程不变。
- 房主房间销毁（空房自动销毁、房主手动解散、管理员后台销毁以及空闲自建房复用清理）时，服务端将未播完的用户点播歌曲（当前曲若非自动漫游曲 + 待播队列，按 `source:id` 去重，上限 200 首）写入 Redis 键 `openmusic:owner:unfinished_songs:v1:<ownerKey>`（保留上限 15 天）；该房主下次开新房并进入房间时，`join_room` 响应追加可选字段 `unfinishedSongsPrompt`，网页仅向房主展示恢复确认弹窗，选择恢复调用 Socket `restore_unfinished_songs` 将歌曲重新加入队列并清除缓存，选择不恢复调用 `clear_unfinished_songs` 直接清除缓存；旧客户端忽略可选字段，无新增原生桥接命令。

### 移动端底部安全区避让兼容

- 新版移动端壳将 `SafeArea` 设为 `top: true, bottom: true` 以物理避开 Android 三键导航栏与全面屏手势区，并在可信顶层页面注入非凭据只读布尔标记 `window.__OPENMUSIC_NATIVE_SAFE_BOTTOM__ = true`；网页检测到该标记后将 `--om-safe-bottom` 置为 `0px`，避免叠加双倍底部留白。
- 已安装的旧版 Android 壳（未注入 `__OPENMUSIC_NATIVE_SAFE_BOTTOM__`）在 WebView 返回 `env(safe-area-inset-bottom) = 0px` 时，由网页自动设置 `--om-safe-bottom: 48px` 兜底，使「我的收藏」分页条、个人歌单及底栏播放条无需重装 APK 即可避开底部三键导航栏；普通手机浏览器继续沿用系统 `env(safe-area-inset-bottom, 0px)`，原生桥接命令与协议无变化。

### 移动端听歌卡保存至系统相册兼容

- 新版移动端壳在可信顶层页面文档开始时额外注入非凭据只读布尔标记 `window.__OPENMUSIC_NATIVE_SAVE_IMAGE__ = true`，并在受信 `omNative` 白名单新增 `action: 'saveImage'`；仅允许带有效 `bridgeToken` 的可信顶层来源调用。
- Dart 桥接层校验 Data URL、白名单 MIME（`image/png` / `image/jpeg` / `image/webp`）、12 MB 解码体积上限、文件头魔数与文件名清洗后，将原始二进制字节传给原生层；Android 10+ 通过 `MediaStore.Images.Media`（`RELATIVE_PATH = Pictures/OpenMusic`、`IS_PENDING` 原子提交、`DATE_TAKEN` 排序时间戳）直接写入系统图库且无需存储权限，Android 9 及以下动态申请限 `maxSdkVersion="28"` 的 `WRITE_EXTERNAL_STORAGE` 并在写入后触发 `MediaScannerConnection` 索引；iOS 使用 `NSPhotoLibraryAddUsageDescription` 申请 `.addOnly` 权限并通过 `PHAssetCreationRequest` 无损写入系统相册。
- 网页端仅在原生返回 `{ ok: true }` 后提示已保存到系统相册；权限拒绝返回 `PERMISSION_DENIED`，格式或体积错误返回 `INVALID_IMAGE` / `IMAGE_TOO_LARGE`，尚未升级的旧版 App 壳（未注入 `__OPENMUSIC_NATIVE_SAVE_IMAGE__`）不再走失效的 `<a download>` 假成功提示，而是明确提示更新 App 或使用「纯图截图」；普通网页浏览器继续使用本地下载流程。
