import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compactAiToolResultForModel,
  compactAssistantToolTurn,
  compactReplyContextForPrompt,
  buildQuoteRelationSummary,
  sanitizeOutgoingAiText,
  formatAiFastActionReply,
} from './roomAiAgent.js';
import {
  extractEmotionCandidate,
  transitionRoomEmotion,
  validatePreferredCallName,
  recordAiUserInteraction,
  recordAiUserViolation,
  forgiveAiUserAfterApology,
  isApologyText,
  getAiUserProfile,
  getRoomAiEmotionSummary,
  getSocialTierToneHint,
  clearRoomAiUserState,
} from './roomAiUserState.js';
import {
  appendRoomAiTurn,
  getRoomAiContextMessages,
  clearRoomAiContext,
} from './roomAiContext.js';
import { AI_PERSONA_PRESETS, MAX_CUSTOM_ROOM_AI_PERSONA_LENGTH, isRoomAiPersonaAllowed } from './aiPersonaPresets.js';
import { resolvePersonaStickerRole } from './builtinStickers.js';
import {
  buildOpenMusicAiSystemPrompt,
  buildRoomAiUserTurn,
  buildRoomAiTools,
  DEFAULT_ROOM_AI_PERSONA,
  AI_FORBIDDEN_ROOM_TOOL_NAMES,
} from './aiModelService.js';
import { resolveAiThinking } from './aiThinking.js';
import {
  createRoom,
  addUser,
  getRoomInternal,
  getAiActorPermissions,
  setPlayingOnBehalfOfUser,
  seekToOnBehalfOfUser,
  setRoomPlaybackRateOnBehalfOfUser,
  adjustRoomLyricsOnBehalfOfUser,
  shuffleQueueOnBehalfOfUser,
  handleRoomRequestOnBehalfOfUser,
  renameRoomOnBehalfOfUser,
  setRoomAnnouncementOnBehalfOfUser,
  requestSkipOnBehalfOfUser,
  adminDestroyRoom,
} from './roomManager.js';

test('工具结果发给模型前只保留可决策字段', () => {
  const result = compactAiToolResultForModel('search_songs', {
    success: true,
    keyword: '晴天',
    songs: [{
      id: '1',
      server: 'netease',
      name: '晴天',
      artist: '周杰伦',
      pic: 'https://example.com/cover.jpg',
      url: 'https://example.com/play.mp3',
      lrc: '超长歌词'.repeat(1000),
    }],
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.songs, [{ index: 1, id: '1', server: 'netease', name: '晴天', artist: '周杰伦' }]);
  assert.equal('url' in result.songs[0], false);
  assert.equal('lrc' in result.songs[0], false);

  const status = compactAiToolResultForModel('get_room_status', {
    success: true,
    queuePreview: [{ id: '2', source: 'tencent', name: '稻香', artist: '周杰伦', pic: 'large' }],
    playbackRate: 1,
    playMode: 'order',
  });
  assert.deepEqual(status.queue, [{ index: 1, id: '2', server: 'tencent', name: '稻香', artist: '周杰伦' }]);
});

test('模型回复在上下文中保留原文，不用固定话术替换', () => {
  const text = '我会调用 `search_songs` 帮你找歌';
  assert.equal(compactAssistantToolTurn({ content: text }).content, text);
});

test('引用图片上下文不把原始图片地址重复注入文本模型', () => {
  const compact = compactReplyContextForPrompt({
    available: true,
    id: 'm1',
    userId: 'u1',
    nickname: '小明',
    text: '这是什么歌',
    imageUrl: 'https://example.com/very-long-image.jpg',
    asSticker: false,
    songs: [{ id: '1', server: 'netease', name: '晴天', artist: '周杰伦' }],
    thread: [{ messageId: 'm1', text: '这是什么歌', hasImage: true }],
  });

  assert.equal(compact.hasImage, true);
  assert.equal('imageUrl' in compact, false);
  assert.equal(compact.songs[0].id, '1');
});

test('带工具调用的助手轮次不重复携带长自然语言内容', () => {
  const message = compactAssistantToolTurn({
    content: '这是一段不需要在工具结果后重复发送给模型的长说明'.repeat(100),
    tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'search_songs', arguments: '{}' } }],
  });
  assert.equal(message.role, 'assistant');
  assert.equal(message.content, null);
  assert.equal(message.tool_calls.length, 1);
});

test('工具结果存在异常长提示时仍有硬上限', () => {
  const result = compactAiToolResultForModel('get_qq_faces', {
    success: true,
    faces: Array.from({ length: 20 }, (_, index) => ({ id: String(index), name: '表情'.repeat(500) })),
  });
  assert.ok(JSON.stringify(result).length <= 2400);
});

test('四层静态系统提示包含人格并命中 KV 缓存前缀，动态表情迁至 userTurn', () => {
  assert.equal(AI_PERSONA_PRESETS.length, 4);
  for (const preset of AI_PERSONA_PRESETS) {
    assert.equal(isRoomAiPersonaAllowed(preset.value), true);
    assert.ok(preset.value.length > 100 && preset.value.length <= MAX_CUSTOM_ROOM_AI_PERSONA_LENGTH);
    // 全部 4 套预设都必须精准命中各自角色表情包，不回落到 dafeiyu
    assert.equal(resolvePersonaStickerRole({ roomPersona: preset.value }), preset.id);
  }
  assert.ok(DEFAULT_ROOM_AI_PERSONA.length < 2000, '默认人格卡应保持精炼高密');

  const sysA = buildOpenMusicAiSystemPrompt({ botName: '小肥鱼' });
  const sysB = buildOpenMusicAiSystemPrompt({ botName: '小肥鱼', recentQqFaceIds: ['179', '180'] });
  assert.equal(sysA, sysB, 'recentQqFaceIds 变动不得破坏 system 静态前缀');
  assert.ok(sysA.includes('<persona>'));
  assert.ok(sysA.includes(DEFAULT_ROOM_AI_PERSONA));

  const customSys = buildOpenMusicAiSystemPrompt({ botName: '测试AI', roomPersona: '你是冷幽默电台主播' });
  assert.ok(customSys.includes('<custom_persona>'));
  assert.ok(customSys.includes('你是冷幽默电台主播'));

  const userTurn = buildRoomAiUserTurn({
    botName: '测试AI',
    recentQqFaceIds: ['179'],
    emotionSummary: { emotion: 'happy', label: '开心', intensity: 2, hint: '此刻心里挺开心' },
    actorRapport: { rapportStage: 'normal', socialTier: '熟人', violationCount: 0 },
    socialToneHint: getSocialTierToneHint('熟人'),
  });
  const parsed = JSON.parse(userTurn.content);
  assert.equal('roomPersona' in parsed.context, false);
  assert.ok(parsed.context.bannedQqFaces);
  assert.equal(parsed.context.emotionState.hint, '此刻心里挺开心');
  assert.ok(parsed.context.rapport.toneHint.includes('混熟'));
});

test('按权限与桌宠开关动态裁剪工具集，并锁死高危红线工具', () => {
  const defaultTools = buildRoomAiTools();
  const defaultNames = new Set(defaultTools.map((t) => t.function.name));
  assert.equal(defaultNames.has('get_qq_faces'), true);
  assert.equal(defaultNames.has('get_room_status'), true);
  assert.equal(defaultNames.has('control_playback'), true);
  assert.equal(defaultNames.has('manage_queue'), true);
  assert.equal(defaultNames.has('favorite_song'), true);
  assert.equal(defaultNames.has('update_room_info'), true);

  const playModeEnum = defaultTools.find((t) => t.function.name === 'control_playback')
    .function.parameters.properties.playMode.enum;
  assert.equal(playModeEnum.length, 9);
  assert.ok(playModeEnum.includes('room-blend') && playModeEnum.includes('artist-shuffle'));

  const readonlyTools = buildRoomAiTools({
    permissions: { role: 'readonly', inRoom: true, canSearch: true, canRecommend: true },
    deskPetEnabled: false,
  });
  const readonlyNames = new Set(readonlyTools.map((t) => t.function.name));
  assert.equal(readonlyNames.has('control_playback'), false);
  assert.equal(readonlyNames.has('manage_queue'), false);
  assert.equal(readonlyNames.has('request_song'), false);
  assert.equal(readonlyNames.has('control_desk_pet'), false);

  const memberTools = buildRoomAiTools({
    permissions: {
      role: 'member', inRoom: true, canSearch: true, canRecommend: true,
      canRequestSong: true, canRequestSkip: true, canSkipDirectly: false,
      canPause: false, canSeek: false, canSetPlaybackRate: false, canAdjustLyrics: false,
      canControlPlayMode: false, canControlFmMode: false, canShuffleQueue: false,
      canApproveRequests: false, canLikeQueue: true, canFavorite: true,
      canRenameRoom: false, canEditAnnouncement: false, canUseEmoji: true, canUseSticker: true,
    },
    deskPetEnabled: false,
  });
  const memberNames = new Set(memberTools.map((t) => t.function.name));
  assert.equal(memberNames.has('update_room_info'), false);
  assert.equal(memberNames.has('control_desk_pet'), false);
  const memberPlaybackActions = memberTools.find((t) => t.function.name === 'control_playback')
    .function.parameters.properties.action.enum;
  assert.deepEqual(memberPlaybackActions, ['request_skip']);

  assert.equal(AI_FORBIDDEN_ROOM_TOOL_NAMES.has('destroy_room'), true);
  assert.equal(AI_FORBIDDEN_ROOM_TOOL_NAMES.has('transfer_owner'), true);
  assert.equal(AI_FORBIDDEN_ROOM_TOOL_NAMES.has('set_room_ai_settings'), true);
  assert.equal(AI_FORBIDDEN_ROOM_TOOL_NAMES.has('set_room_lock'), true);
});

test('出口仅做最小安全协议清洗，保留模型原文与表情选择', () => {
  assert.equal(
    sanitizeOutgoingAiText('表情包给你了呐 [贴纸:装萌] /doge'),
    '表情包给你了呐 [qqface:179]',
  );
  assert.equal(
    sanitizeOutgoingAiText('LLM 响应错误: All chat models failed: APIStatusError 402 traceId'),
    '',
  );
});

test('引用关系按userId精确区分引用AI本人、引用自己或引用其他群友', () => {
  const selfQuote = buildQuoteRelationSummary('R1', 'u1', '小明', '小肥鱼', {
    available: true,
    userId: '__openmusic_ai__',
    nickname: '小肥鱼',
    text: '你想听哪一版',
  });
  assert.equal(selfQuote.quotedIsBotSelf, true);
  assert.ok(selfQuote.summary.includes('你自己'));

  const thirdQuote = buildQuoteRelationSummary('R1', 'u1', '小明', '小肥鱼', {
    available: true,
    userId: 'u2',
    nickname: '小肥鱼',
    text: '这首真好听',
  });
  assert.equal(thirdQuote.quotedIsBotSelf, false);
  assert.ok(thirdQuote.summary.includes('不是你说的'));
});

test('个人情感按成员严格隔离，排除歌评/笑哭/客套误伤并支持真诚道歉恢复', () => {
  assert.equal(extractEmotionCandidate('我的余额还有120多', true), null);
  assert.equal(extractEmotionCandidate('太棒了谢谢你', true).emotion, 'happy');
  assert.equal(extractEmotionCandidate('笑哭了哈哈', true).emotion, 'happy');
  assert.equal(extractEmotionCandidate('这首歌太垃圾了切了吧', true), null);
  assert.equal(isApologyText('不好意思点首歌晴天'), false);
  assert.equal(isApologyText('对不起刚才我说错了'), true);

  const nextState = transitionRoomEmotion(null, extractEmotionCandidate('太棒了谢谢你', true), 1000, true);
  assert.equal(nextState.emotion, 'happy');
  assert.equal(validatePreferredCallName('主人').ok, false);
  assert.equal(validatePreferredCallName('阿杰').ok, true);

  clearRoomAiUserState('TESTROOM_ISO');
  recordAiUserInteraction('TESTROOM_ISO', 'u100', { text: '在干嘛呢', nickname: '阿杰', now: 1000 });
  assert.equal(getAiUserProfile('TESTROOM_ISO', 'u100').interactionCount, 1);

  // u100 违规触发不爽，绝不污染无辜群友 u200
  recordAiUserViolation('TESTROOM_ISO', 'u100', '无理辱骂');
  assert.equal(getRoomAiEmotionSummary('TESTROOM_ISO', 'u100', 2000).emotion, 'angry');
  assert.equal(getRoomAiEmotionSummary('TESTROOM_ISO', 'u200', 2000).emotion, 'calm');

  // u200 倾诉低落 -> AI 产生温柔陪伴情感 caring
  recordAiUserInteraction('TESTROOM_ISO', 'u200', { text: '今晚好累好难过', nickname: '小美', now: 3000 });
  assert.equal(getRoomAiEmotionSummary('TESTROOM_ISO', 'u200', 3500).emotion, 'caring');

  // u100 道歉后恢复平稳
  assert.equal(forgiveAiUserAfterApology('TESTROOM_ISO', 'u100'), true);
  assert.equal(getRoomAiEmotionSummary('TESTROOM_ISO', 'u100', 4000).emotion, 'calm');
  clearRoomAiUserState('TESTROOM_ISO');
});

test('多轮历史还原真实 user/assistant 交替并剥离【工具执行记录】', () => {
  const rid = 'TEST_CTX_MT';
  clearRoomAiContext(rid);
  appendRoomAiTurn(rid, 'u1', 'user', '来首晴天', { nickname: '阿杰', messageId: 'm1', timestamp: 1000 });
  appendRoomAiTurn(rid, 'u1', 'assistant', '【工具执行记录】request_song：成功\n排上啦，前奏一响就稳了', {
    nickname: '小肥鱼', messageId: 'm2', replyToId: 'm1', timestamp: 2000,
  });
  const history = getRoomAiContextMessages(rid, 'u1', { currentMessageId: 'm3', beforeTimestamp: 3000 });
  assert.equal(history.length, 2);
  assert.equal(history[0].role, 'user');
  assert.equal(history[1].role, 'assistant');
  assert.equal(history[1].content.includes('【工具执行记录】'), false);
  assert.ok(history[1].content.includes('排上啦'));
  clearRoomAiContext(rid);
});

test('快路径切歌回执按角色输出自然口语，无硬编码客服味', () => {
  const catReply = formatAiFastActionReply('skipped', {
    roomPersona: AI_PERSONA_PRESETS.find((p) => p.id === 'tsundere-cat').value,
    nextSong: { name: '晴天' },
  });
  assert.ok(catReply.includes('晴天'));
  assert.equal(catReply.includes('已处理切歌请求'), false);
});

test('DeepSeek 思考适配器兼容 deepseek-v4.1-flash 与无 v 别名', () => {
  for (const model of ['deepseek-v4.1-flash', 'deepseek-4.1-flash', 'deepseek4.1flash']) {
    const res = resolveAiThinking({
      apiBaseUrl: 'https://api.deepseek.com/v1',
      protocol: 'chat_completions',
      model,
      enabled: true,
      thinkingEffort: 'low',
    });
    assert.equal(res.adapter, 'deepseek');
    assert.equal(res.active, true);
    assert.equal(res.effectiveEffort, 'low');
  }
});

test('新增房控代操严格执行角色权限与 queueId 并发防漂移', async () => {
  const ownerId = 'owner_user_1';
  const memberId = 'member_user_1';
  const created = await createRoom({ name: '测试听歌房', creatorId: ownerId });
  const roomId = created.id;
  addUser(roomId, ownerId, '房主', { connectionId: 'conn_owner' });
  addUser(roomId, memberId, '听友', { connectionId: 'conn_member' });
  const room = getRoomInternal(roomId);
  room.current = {
    queueId: 'q_curr_1',
    id: '1001',
    source: 'netease',
    name: '晴天',
    artist: '周杰伦',
    duration: 269,
    requestedBy: '房主',
    requestedById: ownerId,
  };
  room.isPlaying = true;
  room.startedAt = Date.now() - 10_000;
  room.queue = [
    { queueId: 'q_2', id: '1002', source: 'netease', name: '七里香', artist: '周杰伦', requestedBy: '房主', requestedById: ownerId },
    { queueId: 'q_3', id: '1003', source: 'netease', name: '稻香', artist: '周杰伦', requestedBy: '听友', requestedById: memberId },
  ];

  const ownerPerms = getAiActorPermissions(roomId, ownerId);
  const memberPerms = getAiActorPermissions(roomId, memberId);
  assert.equal(ownerPerms.canPause, true);
  assert.equal(ownerPerms.canSetPlaybackRate, true);
  assert.equal(ownerPerms.canRenameRoom, true);
  assert.equal(memberPerms.canPause, false);
  assert.equal(memberPerms.canSetPlaybackRate, false);
  assert.equal(memberPerms.canRenameRoom, false);

  // 普通成员越权被严格拦截
  assert.ok(setPlayingOnBehalfOfUser(roomId, memberId, false, 'q_curr_1').error);
  assert.ok(seekToOnBehalfOfUser(roomId, memberId, 30, 'q_curr_1').error);
  assert.ok(setRoomPlaybackRateOnBehalfOfUser(roomId, memberId, 1.25).error);
  assert.ok(adjustRoomLyricsOnBehalfOfUser(roomId, memberId, 0.5).error);
  assert.ok(shuffleQueueOnBehalfOfUser(roomId, memberId).error);
  assert.ok(renameRoomOnBehalfOfUser(roomId, memberId, '篡改名').error);
  assert.ok(setRoomAnnouncementOnBehalfOfUser(roomId, memberId, { enabled: true, text: '篡改' }).error);

  // queueId 不匹配时拒绝暂停/跳转（防切歌瞬间误停下一首）
  assert.equal(setPlayingOnBehalfOfUser(roomId, ownerId, false, 'q_stale').code, 'TRACK_CHANGED');
  assert.equal(seekToOnBehalfOfUser(roomId, ownerId, 60, 'q_stale').code, 'TRACK_CHANGED');

  // 房主正常执行暂停、恢复、跳转、倍速、歌词微调、打乱队列、改名、改公告
  assert.equal(setPlayingOnBehalfOfUser(roomId, ownerId, false, 'q_curr_1').isPlaying, false);
  assert.equal(setPlayingOnBehalfOfUser(roomId, ownerId, true, 'q_curr_1').isPlaying, true);
  assert.equal(seekToOnBehalfOfUser(roomId, ownerId, 60, 'q_curr_1').timeSec, 60);
  assert.equal(setRoomPlaybackRateOnBehalfOfUser(roomId, ownerId, 1.25).playbackRate, 1.25);
  assert.equal(adjustRoomLyricsOnBehalfOfUser(roomId, ownerId, 0.5).offsetSec, 0.5);
  assert.equal(Boolean(shuffleQueueOnBehalfOfUser(roomId, ownerId).error), false);
  assert.equal(renameRoomOnBehalfOfUser(roomId, ownerId, '深夜音乐厅').roomName, '深夜音乐厅');
  assert.equal(setRoomAnnouncementOnBehalfOfUser(roomId, ownerId, { enabled: true, text: '欢迎点歌' }).text, '欢迎点歌');

  // 普通成员提交切歌申请，房主拒绝申请
  const reqSkip = requestSkipOnBehalfOfUser(roomId, memberId);
  assert.equal(Boolean(reqSkip.error), false);
  const rejected = await handleRoomRequestOnBehalfOfUser(roomId, ownerId, { type: 'skip', decision: 'reject' });
  assert.equal(Boolean(rejected.error), false);
  assert.equal(rejected.decision, 'reject');

  adminDestroyRoom(roomId);
});
