import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bindRoomMusicAccount,
  preparePersonalMusicAccount,
  buildAlreadySharedNotice,
  buildSharedContributionsFromCookies,
  fetchMetingUserCloud,
  findExistingSharedCookie,
  normalizeKugouPlatform,
  normalizePersonalLibraryPic,
  normalizePersonalLibraryPlaylist,
  normalizePersonalLibraryProfile,
  normalizePersonalLibrarySong,
  resolveKugouPlatform,
  resolveNormalizedAccountUid,
  toPublicMusicAccount,
} from './metingAdmin.js';
import {
  addToQueue,
  addUser,
  adminDestroyRoom,
  createRoom,
  finishCurrentSong,
  getRoom,
  getRoomCloudTrackOwner,
  getRoomHistoryCloudTrackOwner,
  getRoomTrackCloudContext,
  getSongHistory,
  markActiveRoomTrackAsCloud,
  mergeSharedMusicAccount,
  removeFromQueue,
  removeUser,
} from './roomManager.js';

test('合并首页共享与房间共享有效 VIP/SVIP，过滤免费兜底号与失效号', () => {
  const cookies = [
    // 站长免费兜底号：应过滤
    {
      id: 'c-free',
      source: 'admin',
      platform: 'netease',
      isActive: true,
      isValid: true,
      providerName: '3126197382',
      note: '网易云扫码登录',
      userInfo: { userId: 1001, isVip: false, nickname: '站长' },
      updatedAt: 1000,
    },
    // 失效房间号：应过滤
    {
      id: 'c-invalid',
      source: 'admin',
      platform: 'netease',
      isActive: true,
      isValid: false,
      note: '房间：测试（ABC123） / 提供人：失效用户',
      userInfo: { userId: 1002, isVip: true },
      updatedAt: 2000,
    },
    // 首页共享网易 VIP
    {
      id: 'c-home-ne',
      source: 'contribution',
      platform: 'netease',
      isActive: true,
      isValid: true,
      providerName: 'Gresio',
      note: '首页共享 · Gresio',
      userInfo: { userId: 2001, isVip: true },
      createdAt: 3000,
      updatedAt: 3000,
    },
    // 房间共享 QQ SVIP（忽略 admin token 的 providerName，从 note 提取真实提供人）
    {
      id: 'c-room-qq',
      source: 'admin',
      platform: 'tencent',
      isActive: true,
      isValid: true,
      providerName: '3126197382',
      note: '房间：秘密基地（WFHGN8） / 提供人：夜听网抑云',
      userInfo: { uin: 'o619687971', isVip: true, isSvip: true, nickname: 'QQ用户' },
      createdAt: 4000,
      updatedAt: 4000,
    },
    // 房间共享且提供人为空/未知时回退到非泛型 nickname
    {
      id: 'c-room-fallback',
      source: 'admin',
      platform: 'netease',
      isActive: true,
      isValid: true,
      providerName: 'admin',
      note: '房间（ZZZZZZ） / 提供人：未知',
      userInfo: { userId: 2002, isVip: true, nickname: '云村老友' },
      createdAt: 2500,
      updatedAt: 2500,
    },
    // 汽水 VIP（严守 PC svipType 判断，普通 VIP 不误判为 SVIP）
    {
      id: 'c-room-qs',
      source: 'admin',
      platform: 'qishui',
      isActive: true,
      isValid: true,
      hasSvip: true, // 汽水不能仅凭 cookie.hasSvip 升格 SVIP
      note: '房间：汽水房（Q12345） / 提供人：汽水听友',
      userInfo: { userId: 'qs-1', isVip: true, isSvip: false },
      createdAt: 3500,
      updatedAt: 3500,
    },
  ];

  const list = buildSharedContributionsFromCookies(cookies, 200);
  assert.equal(list.length, 4);
  // SVIP 排前
  assert.deepEqual(list[0], {
    providerName: '夜听网抑云',
    platform: 'tencent',
    tier: 'svip',
    source: 'room',
    updatedAt: 4000,
  });
  // 不泄露任何私密字段（note、cookie、uid、id 等）
  assert.deepEqual(Object.keys(list[0]).sort(), ['platform', 'providerName', 'source', 'tier', 'updatedAt']);

  const qishui = list.find((item) => item.platform === 'qishui');
  assert.equal(qishui?.tier, 'vip');
  assert.equal(qishui?.providerName, '汽水听友');

  const fallback = list.find((item) => item.providerName === '云村老友');
  assert.equal(fallback?.source, 'room');
});

test('按平台 + UID 去重：多房共享同一号只计 1 位，首页与房间同号优先首页署名，跨平台分别保留', () => {
  const cookies = [
    // 同一网易号在 3 个房间共享，其中一个后来升格 SVIP
    {
      id: 'r1',
      source: 'admin',
      platform: 'netease',
      note: '房间：A（R1） / 提供人：小西八无糖',
      userInfo: { userId: 1736885084, isVip: true },
      updatedAt: 1000,
    },
    {
      id: 'r2',
      source: 'admin',
      platform: 'netease',
      note: '房间：B（R2） / 提供人：无糖SatouNashi',
      userInfo: { userId: 1736885084, isVip: true, isSvip: true },
      updatedAt: 2000,
    },
    // 同一网易号同时在首页和房间共享，应优先保留首页署名 Jimmy
    {
      id: 'r3',
      source: 'admin',
      platform: 'netease',
      note: '房间：C（R3） / 提供人：等前奏一辈子',
      userInfo: { userId: 8807175717, isVip: true },
      updatedAt: 3500,
    },
    {
      id: 'h1',
      source: 'contribution',
      platform: 'netease',
      providerName: 'Jimmy',
      note: '首页共享 · Jimmy',
      userInfo: { userId: 8807175717, isVip: true },
      updatedAt: 3000,
    },
    // 同一用户在不同平台（网易 + QQ）共享，两个平台均保留
    {
      id: 'r-ne',
      source: 'admin',
      platform: 'netease',
      note: '房间：D（R4） / 提供人：蛋黄',
      userInfo: { userId: 3860425989, isVip: true },
      updatedAt: 4000,
    },
    {
      id: 'r-qq',
      source: 'admin',
      platform: 'tencent',
      note: '房间：D（R4） / 提供人：蛋黄',
      userInfo: { uin: 'o1776299529', isSvip: true },
      updatedAt: 4100,
    },
  ];

  const list = buildSharedContributionsFromCookies(cookies, 200);
  assert.equal(list.length, 4);

  const sugar = list.find((item) => item.providerName === '无糖SatouNashi');
  assert.ok(sugar);
  assert.equal(sugar.tier, 'svip');
  assert.equal(sugar.source, 'room');

  const jimmy = list.find((item) => item.providerName === 'Jimmy');
  assert.ok(jimmy);
  assert.equal(jimmy.source, 'homepage');
  assert.equal(list.some((item) => item.providerName === '等前奏一辈子'), false);

  const danh = list.filter((item) => item.providerName === '蛋黄');
  assert.equal(danh.length, 2);
});

test('支持返回超过 50 条的共享名单而不被旧上限截断', () => {
  const cookies = Array.from({ length: 65 }, (_, i) => ({
    id: `c-${i}`,
    source: i % 2 === 0 ? 'contribution' : 'admin',
    platform: 'netease',
    providerName: i % 2 === 0 ? `首页用户${i}` : 'admin',
    note: i % 2 === 0 ? `首页共享 · 首页用户${i}` : `房间：R${i}（RM${i}） / 提供人：房间用户${i}`,
    userInfo: { userId: 10000 + i, isVip: true },
    updatedAt: 1000 + i,
  }));

  const list = buildSharedContributionsFromCookies(cookies, 200);
  assert.equal(list.length, 65);
});

test('findExistingSharedCookie 正确拦截同号重复共享与首页/房间互斥，并放行同房重扫与失效旧号', () => {
  const pool = [
    // 首页共享网易 VIP
    {
      id: 'home-ne',
      source: 'contribution',
      platform: 'netease',
      isActive: true,
      isValid: true,
      providerName: '云村热心人',
      note: '首页共享 · 云村热心人',
      userInfo: { userId: 50001, isVip: true },
    },
    // 房间 ROOM1 共享 QQ SVIP（带 o 前缀 uin，且房名里带括号）
    {
      id: 'room-qq',
      source: 'admin',
      platform: 'tencent',
      isActive: true,
      isValid: true,
      note: '房间：小（屋）点歌台（ROOM1） / 提供人：小明',
      userInfo: { uin: 'o619687971', isVip: true, isSvip: true },
    },
    // 已失效的首页酷狗记录：不应拦截重新共享
    {
      id: 'expired-kg',
      source: 'contribution',
      platform: 'kugou',
      isActive: true,
      isValid: false,
      note: '首页共享 · 旧酷狗',
      userInfo: { userId: '88001', isVip: true, kugouPlatform: 'lite' },
    },
    // 已禁用的房间网易记录：不应拦截重新共享
    {
      id: 'disabled-ne',
      source: 'admin',
      platform: 'netease',
      isActive: false,
      isValid: true,
      note: '房间：旧房（OLD1） / 提供人：A',
      userInfo: { userId: 50002, isVip: true },
    },
    // 免费兜底号（非 VIP）：不应拦截后续升级会员后的共享
    {
      id: 'free-base',
      source: 'admin',
      platform: 'netease',
      isActive: true,
      isValid: true,
      note: '网易云兜底号',
      userInfo: { userId: 50003, isVip: false },
    },
    // 后台手工添加的有效 VIP 酷狗概念版账号（pool 来源）
    {
      id: 'pool-kg',
      source: 'admin',
      platform: 'kugou',
      isActive: true,
      isValid: true,
      note: '站长酷狗概念版',
      kugouPlatform: 'lite',
      userInfo: { userId: '88002', isVip: true, kugouPlatform: 'lite' },
    },
  ];

  // 1. 首页再共享同一网易号 -> 拦截 homepage
  assert.deepEqual(
    findExistingSharedCookie(pool, { platform: 'netease', userInfo: { userId: '50001' } }),
    { source: 'homepage', cookieId: 'home-ne', platform: 'netease', kugouPlatform: '' },
  );

  // 2. 房间共享首页已共享的网易号 -> 拦截 homepage（首页与房间互斥）
  assert.equal(
    findExistingSharedCookie(pool, { platform: 'netease', userInfo: { userId: 50001 }, excludeRoomId: 'ROOM9' })?.source,
    'homepage',
  );

  // 3. 首页共享已在 ROOM1 共享的 QQ 号（不带 o 前缀也能归一化命中） -> 拦截 room
  assert.equal(
    findExistingSharedCookie(pool, { platform: 'tencent', userInfo: { uin: '619687971' } })?.source,
    'room',
  );

  // 4. 另一个房间 ROOM2 共享同一 QQ 号 -> 拦截 room
  assert.equal(
    findExistingSharedCookie(pool, { platform: 'tencent', userInfo: { userId: '619687971' }, excludeRoomId: 'ROOM2' })?.source,
    'room',
  );

  // 5. 同一房间 ROOM1 重扫/刷新该 QQ 号 -> 放行（返回 null，不误伤本房更新）
  assert.equal(
    findExistingSharedCookie(pool, { platform: 'tencent', userInfo: { userId: '619687971' }, excludeRoomId: 'ROOM1' }),
    null,
  );

  // 6. 已失效 / 已禁用 / 免费兜底号 -> 放行
  assert.equal(findExistingSharedCookie(pool, { platform: 'kugou', userInfo: { userId: '88001' } }), null);
  assert.equal(findExistingSharedCookie(pool, { platform: 'netease', userInfo: { userId: 50002 } }), null);
  assert.equal(findExistingSharedCookie(pool, { platform: 'netease', userInfo: { userId: 50003 } }), null);

  // 7. 后台池内已有酷狗概念版 VIP（支持通过 raw cookie 中 userid 兜底匹配） -> 拦截 pool
  assert.deepEqual(
    findExistingSharedCookie(pool, { platform: 'kugou', cookie: 'token=abc; userid=88002; KUGOU_API_PLATFORM=standard' }),
    { source: 'pool', cookieId: 'pool-kg', platform: 'kugou', kugouPlatform: 'lite' },
  );

  // 8. 非数字 QQ openId 保持原样不误去 o 前缀
  assert.equal(resolveNormalizedAccountUid('tencent', { openId: 'oAbc123' }), 'oAbc123');
  assert.equal(resolveNormalizedAccountUid('tencent', { uin: 'o123456' }), '123456');
});

test('buildAlreadySharedNotice 按首页与房间互斥场景返回稳定错误码与暖心文案', () => {
  const homeDup = buildAlreadySharedNotice('homepage', 'homepage');
  assert.equal(homeDup.code, 'MUSIC_ACCOUNT_ALREADY_SHARED');
  assert.match(homeDup.message, /首页.*共享/);

  const homeConflictRoom = buildAlreadySharedNotice('room', 'homepage');
  assert.equal(homeConflictRoom.code, 'MUSIC_ACCOUNT_ALREADY_SHARED_IN_ROOM');
  assert.match(homeConflictRoom.message, /互斥/);

  const roomConflictHome = buildAlreadySharedNotice('homepage', 'room');
  assert.equal(roomConflictHome.code, 'MUSIC_ACCOUNT_ALREADY_SHARED_ON_HOMEPAGE');
  assert.match(roomConflictHome.message, /互斥/);

  const roomConflictOther = buildAlreadySharedNotice('room', 'room');
  assert.equal(roomConflictOther.code, 'MUSIC_ACCOUNT_ALREADY_SHARED_IN_ROOM');
  assert.match(roomConflictOther.message, /其他房间/);
});

test('酷狗概念版 (lite) 与酷狗正版 (standard) 合并在 kugou 下并清晰透出版本区分', () => {
  assert.equal(normalizeKugouPlatform('lite'), 'lite');
  assert.equal(normalizeKugouPlatform('concept'), 'lite');
  assert.equal(normalizeKugouPlatform('standard'), 'standard');
  assert.equal(normalizeKugouPlatform('official'), 'standard');
  assert.equal(normalizeKugouPlatform('unknown'), '');

  assert.equal(
    resolveKugouPlatform(null, null, 'token=t1; userid=100; KUGOU_API_PLATFORM=standard'),
    'standard',
  );
  assert.equal(
    resolveKugouPlatform(null, { kugouPlatform: 'lite' }, 'token=t1; userid=100; KUGOU_API_PLATFORM=standard'),
    'lite',
  );

  const liteAccount = toPublicMusicAccount(
    {
      id: 'kg-1',
      platform: 'kugou',
      userInfo: { userId: '100', nickname: '概念听友', isVip: true, kugouPlatform: 'lite' },
    },
    { shared: true },
  );
  assert.equal(liteAccount?.platform, 'kugou');
  assert.equal(liteAccount?.kugouPlatform, 'lite');

  const stdAccount = toPublicMusicAccount(
    {
      id: 'kg-2',
      platform: 'kugou',
      userInfo: { userId: '200', nickname: '正版听友', isVip: true, isSvip: true },
    },
    { cookie: 'token=t2; userid=200; KUGOU_API_PLATFORM=standard', shared: false },
  );
  assert.equal(stdAccount?.kugouPlatform, 'standard');
  assert.equal(stdAccount?.hasSvip, true);

  // 非酷狗平台不透出 kugouPlatform 字段
  const neteaseAccount = toPublicMusicAccount({
    id: 'ne-1',
    platform: 'netease',
    userInfo: { userId: '300', isVip: true },
  });
  assert.equal('kugouPlatform' in neteaseAccount, false);

  // mergeSharedMusicAccount 保留本地 kugouPlatform（即使上游刷新未带该字段）
  const merged = mergeSharedMusicAccount(
    { ...liteAccount, shared: false },
    { cookieId: 'remote-kg-1', platform: 'kugou', hasVip: true },
  );
  assert.equal(merged?.kugouPlatform, 'lite');
  assert.equal(merged?.shared, true);

  // 公开致谢墙透出酷狗版本区分
  const wall = buildSharedContributionsFromCookies([
    {
      id: 'w-lite',
      source: 'contribution',
      platform: 'kugou',
      kugouPlatform: 'lite',
      providerName: '概念分享者',
      userInfo: { userId: '100', isVip: true, kugouPlatform: 'lite' },
      updatedAt: 2000,
    },
    {
      id: 'w-std',
      source: 'admin',
      platform: 'kugou',
      note: '房间：HiFi 房（HIFI01） / 提供人：正版分享者',
      userInfo: { userId: '200', isVip: true, isSvip: true, kugouPlatform: 'standard' },
      updatedAt: 3000,
    },
  ], 200);
  assert.equal(wall.length, 2);
  assert.equal(wall[0].providerName, '正版分享者');
  assert.equal(wall[0].kugouPlatform, 'standard');
  assert.equal(wall[0].tier, 'svip');
  assert.equal(wall[1].providerName, '概念分享者');
  assert.equal(wall[1].kugouPlatform, 'lite');
});

test('个人歌单与曲目规范化覆盖四平台原始字段、私密/我喜欢标识及封面安全改写', () => {
  // 1. 封面地址安全处理：放行公网 HTTPS（自动升 HTTPS），拦截内网/私网/单标签主机名，改写纯 ID 与 /api/meting 代理
  assert.equal(normalizePersonalLibraryPic('http://p1.music.126.net/a.jpg', 'netease'), 'https://p1.music.126.net/a.jpg');
  assert.equal(normalizePersonalLibraryPic('109951168888', 'netease'), '/api/meting?server=netease&type=pic&id=109951168888');
  assert.equal(normalizePersonalLibraryPic('/api/meting?server=netease&type=pic&id=109951168888', 'netease'), '/api/meting?server=netease&type=pic&id=109951168888');
  assert.equal(normalizePersonalLibraryPic('/api/meting?server=netease&type=url&id=109951168888', 'netease'), '');
  assert.equal(normalizePersonalLibraryPic('http://127.0.0.1:3000/secret.jpg', 'netease'), '');
  assert.equal(normalizePersonalLibraryPic('http://redis:6379/secret.jpg', 'netease'), '');
  assert.equal(normalizePersonalLibraryPic('http://169.254.169.254/latest/meta-data', 'netease'), '');
  assert.equal(normalizePersonalLibraryPic('https://user:pass@cdn.example.com/a.jpg', 'netease'), '');

  // 2. 个人资料规范化（含酷狗概念版/正版与统计清洗）
  const profile = normalizePersonalLibraryProfile(
    {
      platform: 'kugou',
      kugouPlatform: 'lite',
      userId: '88001',
      nickname: '概念版听友',
      avatarUrl: 'http://imge.kugou.com/avatar.jpg',
      isVip: true,
      stats: { listenSongs: 987, fans: 12, invalidField: 'drop-me', level: -5 },
    },
    'kugou',
    { hasVip: true, hasSvip: false },
  );
  assert.equal(profile.platform, 'kugou');
  assert.equal(profile.kugouPlatform, 'lite');
  assert.equal(profile.avatarUrl, 'https://imge.kugou.com/avatar.jpg');
  assert.deepEqual(profile.stats, { listenSongs: 987, fans: 12, level: 0 });

  // 3. 个人歌单分类映射（含 QQ fav:201、私密歌单、收藏歌单）
  const qqLiked = normalizePersonalLibraryPlaylist(
    { id: 'fav:201', title: '我喜欢', trackCount: 48, category: 'liked', isLiked: true, isPrivate: false, pic: 'http://y.gtimg.cn/l.jpg' },
    'tencent',
  );
  assert.deepEqual(qqLiked, {
    id: 'fav:201',
    source: 'tencent',
    title: '我喜欢',
    author: '',
    pic: 'https://y.gtimg.cn/l.jpg',
    trackCount: 48,
    category: 'liked',
    isLiked: true,
    isPrivate: false,
  });
  const privateCreated = normalizePersonalLibraryPlaylist(
    { id: '102', name: '深夜私藏', trackCount: 9, category: 'created', isPrivate: true },
    'netease',
  );
  assert.equal(privateCreated?.isPrivate, true);
  assert.equal(privateCreated?.category, 'created');

  // 4. 四平台原始曲目提取（兼容网易纯数字 url/pic、QQ songmid、酷狗 hash 与汽水毫秒时长）
  const neSong = normalizePersonalLibrarySong(
    { title: '晴天', author: '周杰伦', album: '叶惠美', url: 186016, pic: 186016, duration: 269000 },
    'netease',
  );
  assert.deepEqual(neSong, {
    id: '186016',
    source: 'netease',
    name: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    pic: '/api/meting?server=netease&type=pic&id=186016',
    duration: 269000,
  });

  const qqSong = normalizePersonalLibrarySong(
    { title: '若梦', author: '周深', album: '专辑', songmid: '001mid', url: '001mid', pic: 'https://y.gtimg.cn/a.jpg', duration: 220 },
    'tencent',
  );
  assert.equal(qqSong?.id, '001mid');
  assert.equal(qqSong?.source, 'tencent');
  assert.equal(qqSong?.duration, 220_000);

  const kgSong = normalizePersonalLibrarySong(
    { id: 'abcdef123456', title: '富士山下', author: [{ name: '陈奕迅' }], duration: 259 },
    'kugou',
  );
  assert.equal(kgSong?.id, 'abcdef123456');
  assert.equal(kgSong?.artist, '陈奕迅');
  assert.equal(kgSong?.duration, 259_000);

  const qsSong = normalizePersonalLibrarySong(
    { id: 'qs-999', title: '蓝莲花', author: '许巍', pic: 'https://p3.douyinpic.com/c.jpg', duration: 270000 },
    'qishui',
  );
  assert.equal(qsSong?.id, 'qs-999');
  assert.equal(qsSong?.duration, 270000);
});

test('房名注入防护：房名含提供人关键字或其它房间号时不泄露房间号、不绕过跨房互斥', () => {
  const cookies = [
    {
      id: 'c-inj-1',
      platform: 'NETEASE',
      source: 'room',
      isActive: true,
      isValid: true,
      hasVip: true,
      note: '房间：提供人：假冒（ROOMA）真实名（ROOMB） / 提供人：正牌提供者',
      userInfo: { userId: '', uid: '555001', isVip: true },
      updatedAt: 5000,
    },
  ];
  const wall = buildSharedContributionsFromCookies(cookies, 50);
  assert.equal(wall.length, 1);
  assert.equal(wall[0].providerName, '正牌提供者');
  assert.equal(wall[0].platform, 'netease');
  assert.equal(wall[0].providerName.includes('ROOMA'), false);
  assert.equal(wall[0].providerName.includes('ROOMB'), false);

  // excludeRoomId 为 ROOMA 不应误跳过属于 ROOMB 的记录
  const dupForRoomA = findExistingSharedCookie(cookies, {
    platform: 'netease',
    userInfo: { userId: '555001' },
    excludeRoomId: 'ROOMA',
  });
  assert.equal(dupForRoomA?.source, 'room');

  // excludeRoomId 为 ROOMB 正确忽略本房自身
  const dupForRoomB = findExistingSharedCookie(cookies, {
    platform: 'netease',
    userInfo: { userId: '555001' },
    excludeRoomId: 'ROOMB',
  });
  assert.equal(dupForRoomB, null);

  // QQ p_uin 前导零归一化
  assert.equal(resolveNormalizedAccountUid('tencent', { userId: '', uid: 0 }, 'p_uin=o000123456; skey=xx'), '123456');
});

test('房间绑定非 VIP 账号：QQ/网易/酷狗/汽水四平台均允许本房私有绑定并禁止共享', async () => {
  const unbindCalls = [];
  for (const platform of ['tencent', 'netease', 'kugou', 'qishui']) {
    const result = await bindRoomMusicAccount(
      {
        roomId: 'RM9999',
        platform,
        cookie: platform === 'kugou' ? 'token=t1; userid=90001; KUGOU_API_PLATFORM=lite' : 'uin=o123456; qqmusic_key=k1',
        shared: true,
      },
      {
        validate: async (plat) => ({
          ok: true,
          data: {
            valid: true,
            hasVip: false,
            hasSvip: false,
            kugouPlatform: plat === 'kugou' ? 'lite' : '',
            userInfo: {
              userId: plat === 'tencent' ? 'o123456' : '90001',
              nickname: `${plat}普通用户`,
              isVip: false,
              canPlayVip: false,
              vipType: 0,
            },
          },
        }),
        unbind: async (roomId, plat) => {
          unbindCalls.push(`${roomId}:${plat}`);
          return { ok: true };
        },
      },
    );
    assert.equal(result.ok, true, `${platform} 非 VIP 应允许本房绑定`);
    assert.equal(result.localOnly, true);
    assert.equal(result.data?.hasVip, false);
    assert.equal(result.data?.shared, false);
    assert.match(String(result.message || ''), /不支持共享/);
    if (platform === 'tencent') {
      assert.match(String(result.message || ''), /个人歌单/);
    }
  }
  assert.deepEqual(unbindCalls, ['RM9999:tencent', 'RM9999:netease', 'RM9999:kugou', 'RM9999:qishui']);
});

test('fetchMetingUserCloud 正确归一化云盘歌曲与错误分类', async () => {
  const okRes = await fetchMetingUserCloud('MUSIC_U=cloud-secret', {}, {
    requestAdmin: async (path, options) => {
      assert.equal(path, '/admin/openmusic?server=netease&type=user_cloud');
      assert.equal(options.extraHeaders['X-OpenMusic-Cookie'], 'MUSIC_U=cloud-secret');
      return {
        ok: true,
        data: {
          songs: [
            {
              id: '186016',
              title: '晴天',
              author: '周杰伦',
              album: '叶惠美',
              pic: 'http://p1.music.126.net/a.jpg',
              duration: 269000,
              fileSize: 31457280,
              bitrate: 999,
            },
          ],
          total: 1,
          size: 31457280,
          maxSize: 107374182400,
          hasMore: false,
        },
      };
    },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.data.total, 1);
  assert.equal(okRes.data.songs[0].isCloud, true);
  assert.equal(okRes.data.songs[0].source, 'netease');
  assert.equal(okRes.data.songs[0].pic, 'https://p1.music.126.net/a.jpg');

  const unsupported = await fetchMetingUserCloud('MUSIC_U=cloud-secret', {}, {
    requestAdmin: async () => ({ ok: false, status: 400, code: 'INVALID_MUSIC_REQUEST', error: '房间私有接口参数无效' }),
  });
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.status, 501);
  assert.equal(unsupported.code, 'METING_USER_LIBRARY_UNSUPPORTED');

  const expired = await fetchMetingUserCloud('MUSIC_U=expired', {}, {
    requestAdmin: async () => ({ ok: false, status: 422, code: 'MUSIC_ACCOUNT_INVALID', error: '登录态失效' }),
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.code, 'MUSIC_ACCOUNT_INVALID');

  const pagedRes = await fetchMetingUserCloud('MUSIC_U=cloud-secret', { offset: 5000, limit: 1000 }, {
    requestAdmin: async (path) => {
      assert.equal(path, '/admin/openmusic?server=netease&type=user_cloud&offset=5000&limit=1000');
      return {
        ok: true,
        data: {
          songs: [
            {
              id: '500001',
              title: '云盘第5001首',
              author: '歌手',
            },
          ],
          total: 6200,
          size: 16213501542,
          maxSize: 107374182400,
          offset: 5000,
          nextOffset: 5001,
          hasMore: true,
        },
      };
    },
  });
  assert.equal(pagedRes.ok, true);
  assert.equal(pagedRes.data.offset, 5000);
  assert.equal(pagedRes.data.nextOffset, 5001);
  assert.equal(pagedRes.data.total, 6200);
  assert.equal(pagedRes.data.hasMore, true);
});

test('房间云盘归属仅在服务端保存且绝不广播给前端，移出队列后立即回收借用权限', async () => {
  const createdRoom = await createRoom({
    name: '云盘测试房',
    creatorId: 'owner-u1',
    ownerAccountId: 'acct_owner_123456789012',
  });
  const roomId = createdRoom.id;
  try {
    addUser(roomId, 'owner-u1', '房主', { connectionId: 'sock-owner-1' });

    // 先放一首普通歌占住 current，使云盘歌留在 queue 便于验证移出回收
    await addToQueue(
      roomId,
      { id: '10001', source: 'netease', name: '占位歌', artist: '歌手A' },
      { id: 'owner-u1', nickname: '房主' },
      { connectionId: 'sock-owner-1' },
    );

    // 未经服务端校验 cloudOwner 时，客户端传来的 isCloud 必须被剥离且不登记归属
    const forged = await addToQueue(
      roomId,
      { id: '20002', source: 'netease', name: '伪造云盘', artist: '歌手B', isCloud: true },
      { id: 'owner-u1', nickname: '房主' },
      { connectionId: 'sock-owner-1' },
    );
    assert.equal(forged.error, undefined);
    assert.equal(getRoomCloudTrackOwner(roomId, '20002'), null);
    assert.equal(forged.room.queue.find((s) => s.id === '20002')?.isCloud, undefined);

    // 经服务端校验后登记 cloudOwner：公开快照绝不暴露 cloudTrackOwners 或 accountId
    const added = await addToQueue(
      roomId,
      { id: '30003', source: 'netease', name: '云盘私有曲', artist: '歌手C', isCloud: true },
      { id: 'owner-u1', nickname: '房主' },
      { connectionId: 'sock-owner-1', cloudOwner: { userId: 'guest-u2', accountId: 'acct_guest_123456789012' } },
    );
    assert.equal(added.error, undefined);
    assert.equal('cloudTrackOwners' in added.room, false);
    const publicEntry = added.room.queue.find((s) => s.id === '30003');
    assert.equal(publicEntry?.isCloud, true);
    assert.equal('accountId' in (publicEntry || {}), false);

    assert.deepEqual(
      {
        userId: getRoomCloudTrackOwner(roomId, '30003')?.userId,
        accountId: getRoomCloudTrackOwner(roomId, '30003')?.accountId,
      },
      { userId: 'guest-u2', accountId: 'acct_guest_123456789012' },
    );

    // 移出队列后立刻不可再借用云盘上传者凭证
    const removed = removeFromQueue(roomId, 'owner-u1', publicEntry.queueId, 'sock-owner-1');
    assert.equal(removed.error, undefined);
    assert.equal(getRoomCloudTrackOwner(roomId, '30003'), null);
  } finally {
    adminDestroyRoom(roomId);
  }
});

test('云盘歌曲播完进入播放历史后保留 isCloud 与原上传者复播授权，离开房间的普通成员自动回收', async () => {
  const createdRoom = await createRoom({
    name: '云盘历史复播测试房',
    creatorId: 'owner-u1',
    ownerAccountId: 'acct_owner_123456789012',
  });
  const roomId = createdRoom.id;
  try {
    addUser(roomId, 'owner-u1', '房主', { connectionId: 'sock-owner-1', accountId: 'acct_owner_123456789012' });
    addUser(roomId, 'member-u2', '成员B', { connectionId: 'sock-member-2', accountId: 'acct_member_123456789012' });

    // 成员 B 点播自己的云盘歌曲，直接开始播放进入 current 与 songHistory
    const added = await addToQueue(
      roomId,
      { id: '40004', source: 'netease', name: '成员云盘曲', artist: '歌手D', isCloud: true },
      { id: 'member-u2', nickname: '成员B' },
      { connectionId: 'sock-member-2', cloudOwner: { userId: 'member-u2', accountId: 'acct_member_123456789012' } },
    );
    assert.equal(added.error, undefined);
    assert.equal('historyCloudTrackOwners' in added.room, false);
    assert.equal(added.room.current?.isCloud, true);

    // 再点一首普通歌并切掉当前云盘歌，模拟云盘歌听完
    await addToQueue(
      roomId,
      { id: '40005', source: 'netease', name: '普通下一首', artist: '歌手E' },
      { id: 'owner-u1', nickname: '房主' },
      { connectionId: 'sock-owner-1' },
    );
    const finished = await finishCurrentSong(roomId, 'owner-u1', 'sock-owner-1', added.room.current.queueId);
    assert.equal(finished.error, undefined);

    // 活跃队列归属立即回收（维持既有最小权限契约）
    assert.equal(getRoomCloudTrackOwner(roomId, '40004'), null);

    // 播放历史对客户端保留 isCloud=true，且绝不泄露 accountId / historyCloudTrackOwners
    const historyRes = getSongHistory(roomId, { limit: 10 });
    const historyItem = historyRes.songs.find((s) => s.id === '40004');
    assert.equal(historyItem?.isCloud, true);
    assert.equal('accountId' in (historyItem || {}), false);
    const publicRoom = getRoom(roomId);
    assert.equal('historyCloudTrackOwners' in publicRoom, false);
    assert.equal('accountId' in (publicRoom.users.find((u) => u.id === 'member-u2') || {}), false);

    // 成员 B 仍在房内时，历史复播可解析原上传者
    const historyOwnerOnline = getRoomHistoryCloudTrackOwner(roomId, '40004');
    assert.deepEqual(
      { userId: historyOwnerOnline?.userId, accountId: historyOwnerOnline?.accountId },
      { userId: 'member-u2', accountId: 'acct_member_123456789012' },
    );

    // 成员 B 离开房间后，历史复播权限立即失效
    removeUser(roomId, 'member-u2', 'sock-member-2', { reason: 'leave' });
    assert.equal(getRoomHistoryCloudTrackOwner(roomId, '40004'), null);

    // 旧数据自愈：未标记 isCloud 的在播曲被实时识别为云盘曲后，自动回补房间标记与归属
    const trackCtx = getRoomTrackCloudContext(roomId, '40005');
    assert.equal(trackCtx?.isMarkedCloud, false);
    assert.equal(trackCtx?.activeRequesterOwner?.userId, 'owner-u1');
    assert.equal(trackCtx?.activeRequesterOwner?.accountId, 'acct_owner_123456789012');

    const upgraded = markActiveRoomTrackAsCloud(roomId, '40005', {
      userId: 'owner-u1',
      accountId: 'acct_owner_123456789012',
    });
    assert.equal(upgraded, true);
    assert.equal(getRoom(roomId).current?.isCloud, true);
    assert.equal(getRoomCloudTrackOwner(roomId, '40005')?.userId, 'owner-u1');
    assert.equal(getRoomHistoryCloudTrackOwner(roomId, '40005')?.userId, 'owner-u1');
  } finally {
    adminDestroyRoom(roomId);
  }
});

test('preparePersonalMusicAccount 校验并标准化普通成员四平台个人账号且不修改房间状态', async () => {
  const invalidPlat = await preparePersonalMusicAccount({
    accountId: 'acct_member_123456789012',
    platform: 'invalid',
    cookie: 'token=1',
  });
  assert.equal(invalidPlat.ok, false);

  const nonVip = await preparePersonalMusicAccount({
    accountId: 'acct_member_123456789012',
    platform: 'netease',
    cookie: 'MUSIC_U=member-cookie-1',
    providerName: '普通成员A',
  }, {
    validate: async () => ({
      ok: true,
      data: {
        valid: true,
        hasVip: false,
        hasSvip: false,
        userInfo: { userId: 10086, nickname: '小听友', avatarUrl: 'https://p1.music.126.net/u.jpg' },
      },
    }),
  });
  assert.equal(nonVip.ok, true);
  assert.equal(nonVip.cookie, 'MUSIC_U=member-cookie-1');
  assert.equal(nonVip.data.cookieId, 'personal-acct_member_123456789012-netease');
  assert.equal(nonVip.data.hasVip, false);
  assert.equal(nonVip.data.shared, false);
  assert.equal(nonVip.data.nickname, '小听友');

  const kugouStd = await preparePersonalMusicAccount({
    accountId: 'acct_member_123456789012',
    platform: 'kugou',
    cookie: 'token=kg123',
    kugouPlatform: 'standard',
  }, {
    validate: async () => ({
      ok: true,
      data: {
        valid: true,
        hasVip: true,
        hasSvip: true,
        kugouPlatform: 'standard',
        userInfo: { userId: '9988', nickname: '酷狗会员', isSvip: true },
      },
    }),
  });
  assert.equal(kugouStd.ok, true);
  assert.equal(kugouStd.data.kugouPlatform, 'standard');
  assert.equal(kugouStd.data.hasSvip, true);
  assert.match(kugouStd.cookie, /KUGOU_API_PLATFORM=standard/);
});
