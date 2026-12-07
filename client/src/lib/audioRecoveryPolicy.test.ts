import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPlaybackProgressWatchdog,
  createTrackRecoveryTracker,
  getLocalRecoveryDelayMs,
  MAX_AUTO_SOURCE_ERROR_SKIPS_PER_TRACK,
  MAX_LOCAL_RECOVERY_ATTEMPTS,
  PLAYBACK_STALL_HIDDEN_MS,
  PLAYBACK_STALL_RECOVERY_COOLDOWN_MS,
  PLAYBACK_STALL_VISIBLE_MS,
  planStalledPlaybackRecovery,
  shouldInvalidateUrlCacheOnRecovery,
  shouldPauseForAudioUnlock,
  shouldWatchdogTriggerReload,
  type PlaybackProgressSample,
} from './audioRecoveryPolicy';

test('普通播放失败按指数退避并在达到单曲上限后停止重试', () => {
  assert.equal(getLocalRecoveryDelayMs(1, 'load_track_failed'), 5000);
  assert.equal(getLocalRecoveryDelayMs(2, 'load_track_failed'), 15000);
  assert.equal(getLocalRecoveryDelayMs(3, 'load_track_failed'), 30000);
  assert.equal(getLocalRecoveryDelayMs(4, 'load_track_failed'), 60000);
  assert.equal(getLocalRecoveryDelayMs(MAX_LOCAL_RECOVERY_ATTEMPTS + 1, 'load_track_failed'), null);
});

test('音源异常恢复采用较短首跳并在达到上限后停止', () => {
  assert.equal(getLocalRecoveryDelayMs(1, 'source_unavailable'), 3000);
  assert.equal(getLocalRecoveryDelayMs(2, 'service_fallback_exhausted'), 10000);
  assert.equal(getLocalRecoveryDelayMs(3, 'service_no_fallback'), 30000);
  assert.equal(getLocalRecoveryDelayMs(4, 'source_unavailable'), 60000);
  assert.equal(getLocalRecoveryDelayMs(5, 'source_unavailable'), null);
});

test('普通缓冲超时不无脑清空 URL 缓存，仅二次超时刷新一次', () => {
  assert.equal(shouldInvalidateUrlCacheOnRecovery('load_track_failed', 1), false);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('load_track_failed', 2), true);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('load_track_failed', 3), false);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('source_error_rejected', 1), false);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('service_fallback_exhausted', 1), true);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('service_fallback_exhausted', 2), true);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('service_fallback_exhausted', 3), false);
});

test('受限自动播放环境未解锁且无音频错误时暂停缓冲失败判定', () => {
  assert.equal(shouldPauseForAudioUnlock({
    restrictedAutoplay: true,
    needsAudioUnlock: true,
    audioPaused: true,
    hasAudioError: false,
  }), true);
  assert.equal(shouldPauseForAudioUnlock({
    restrictedAutoplay: true,
    needsAudioUnlock: true,
    audioPaused: true,
    hasAudioError: true,
  }), false);
  assert.equal(shouldPauseForAudioUnlock({
    restrictedAutoplay: false,
    needsAudioUnlock: true,
    audioPaused: true,
    hasAudioError: false,
  }), false);
});

test('看门狗在待恢复、已达上限或等待解锁时不抢跑触发重载', () => {
  const baseState = {
    isPlaying: true,
    isTrackLoaded: false,
    hasLoadLock: false,
    trackLoading: false,
    hasPendingRecovery: false,
    recoveryExhausted: false,
    waitingForAudioUnlock: false,
  };
  assert.equal(shouldWatchdogTriggerReload(baseState), true);
  assert.equal(shouldWatchdogTriggerReload({ ...baseState, hasPendingRecovery: true }), false);
  assert.equal(shouldWatchdogTriggerReload({ ...baseState, recoveryExhausted: true }), false);
  assert.equal(shouldWatchdogTriggerReload({ ...baseState, waitingForAudioUnlock: true }), false);
  assert.equal(shouldWatchdogTriggerReload({ ...baseState, isTrackLoaded: true }), false);
});

test('单曲恢复追踪器在切歌或重置后清零，并限制后台回前台补试与自动切歌次数', () => {
  const tracker = createTrackRecoveryTracker();
  for (let step = 1; step <= MAX_LOCAL_RECOVERY_ATTEMPTS; step += 1) {
    const attempt = tracker.nextAttempt('q-1', 'load_track_failed', true);
    assert.equal(attempt.exhausted, false);
    assert.ok(attempt.delayMs && attempt.delayMs > 0);
  }
  const capped = tracker.nextAttempt('q-1', 'load_track_failed', true);
  assert.equal(capped.exhausted, true);
  assert.equal(capped.delayMs, null);
  assert.equal(tracker.isExhausted('q-1'), true);
  assert.equal(tracker.canRetryOnForeground('q-1'), true);

  tracker.markForegroundRetryUsed('q-1');
  assert.equal(tracker.isExhausted('q-1'), false);
  assert.equal(tracker.canRetryOnForeground('q-1'), false);

  for (let count = 0; count < MAX_AUTO_SOURCE_ERROR_SKIPS_PER_TRACK; count += 1) {
    assert.equal(tracker.consumeAutoSourceErrorSkip('q-1'), true);
  }
  assert.equal(tracker.consumeAutoSourceErrorSkip('q-1'), false);

  // 切歌后自动重置单曲状态
  assert.equal(tracker.isExhausted('q-2'), false);
  assert.equal(tracker.consumeAutoSourceErrorSkip('q-2'), true);
  assert.equal(tracker.getAttempts('q-2'), 0);
});

test('播放停滞自愈动作按直链/代理/可降档/汽水场景逐级升级', () => {
  // 直链且高音质（如 QQ 母带）：先切代理 → 再降档并重建 audio → 最终本地退避恢复
  assert.equal(planStalledPlaybackRecovery({
    stage: 1, isProxied: false, canProxy: true, canDowngradeQuality: true, isQishui: false,
  }), 'switch_proxy');
  assert.equal(planStalledPlaybackRecovery({
    stage: 2, isProxied: true, canProxy: false, canDowngradeQuality: true, isQishui: false,
  }), 'downgrade_quality');
  assert.equal(planStalledPlaybackRecovery({
    stage: 3, isProxied: true, canProxy: false, canDowngradeQuality: true, isQishui: false,
  }), 'local_recovery');

  // 已在代理链上且可降档：先重建 audio → 再降档 → 最后本地恢复
  assert.equal(planStalledPlaybackRecovery({
    stage: 1, isProxied: true, canProxy: false, canDowngradeQuality: true, isQishui: false,
  }), 'rebuild_audio');

  // 已最低音质无法降档：先切代理 → 再重建 audio → 最后本地恢复
  assert.equal(planStalledPlaybackRecovery({
    stage: 2, isProxied: true, canProxy: false, canDowngradeQuality: false, isQishui: false,
  }), 'rebuild_audio');

  // 汽水绝不走 media-proxy：首轮重载，次轮交本地恢复
  assert.equal(planStalledPlaybackRecovery({
    stage: 1, isProxied: false, canProxy: true, canDowngradeQuality: false, isQishui: true,
  }), 'reload_same');
  assert.equal(planStalledPlaybackRecovery({
    stage: 2, isProxied: false, canProxy: true, canDowngradeQuality: false, isQishui: true,
  }), 'local_recovery');

  // playback_stalled 前两次允许刷新 URL 缓存，避免持续命中失效/限速直链
  assert.equal(shouldInvalidateUrlCacheOnRecovery('playback_stalled', 1), true);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('playback_stalled', 2), true);
  assert.equal(shouldInvalidateUrlCacheOnRecovery('playback_stalled', 3), false);
});

test('播放进度看门狗：正常播放不误报，假播/卡 seek 达阈值触发分级恢复并在稳态后归零', () => {
  const watchdog = createPlaybackProgressWatchdog();
  const base = (overrides: Partial<PlaybackProgressSample> = {}): PlaybackProgressSample => ({
    nowMs: 1000,
    queueId: 'q-1',
    roomPlaying: true,
    audioBound: true,
    audioPaused: false,
    audioEnded: false,
    hasAudioError: false,
    audioSeeking: false,
    audioCurrentTime: 10,
    trackLoading: false,
    skipping: false,
    roomTakenOver: false,
    needsAudioUnlock: false,
    controllerRunning: false,
    hasPendingRecovery: false,
    recoveryExhausted: false,
    documentHidden: false,
    ...overrides,
  });

  // 正常递增播放不会误报
  assert.equal(watchdog.observe(base({ nowMs: 1000, audioCurrentTime: 10 })).stalled, false);
  assert.equal(watchdog.observe(base({ nowMs: 2500, audioCurrentTime: 11.5 })).stalled, false);
  assert.equal(watchdog.observe(base({ nowMs: 4000, audioCurrentTime: 13.0 })).stalled, false);

  // 从 t=4000 起 audioCurrentTime 冻住（即使 roomPlaying=true && !audioPaused）
  assert.equal(watchdog.observe(base({ nowMs: 4000 + PLAYBACK_STALL_VISIBLE_MS - 100, audioCurrentTime: 13.0 })).stalled, false);
  const first = watchdog.observe(base({ nowMs: 4000 + PLAYBACK_STALL_VISIBLE_MS, audioCurrentTime: 13.0 }));
  assert.equal(first.stalled, true);
  assert.equal(first.stage, 1);

  // 冷却期内不连发
  assert.equal(
    watchdog.observe(base({ nowMs: 4000 + PLAYBACK_STALL_VISIBLE_MS + PLAYBACK_STALL_RECOVERY_COOLDOWN_MS - 100, audioCurrentTime: 13.0 })).stalled,
    false,
  );

  // 卡在 seeking=true 持续不动同样能捕获并升级到 stage 2
  const secondAt = 4000 + PLAYBACK_STALL_VISIBLE_MS + PLAYBACK_STALL_RECOVERY_COOLDOWN_MS;
  const second = watchdog.observe(base({ nowMs: secondAt, audioCurrentTime: 13.0, audioSeeking: true }));
  assert.equal(second.stalled, true);
  assert.equal(second.stage, 2);

  // 恢复后稳定推进 >= 1.5s，stage 清零
  assert.equal(watchdog.observe(base({ nowMs: secondAt + 1000, audioCurrentTime: 13.6 })).stalled, false);
  assert.equal(watchdog.getStage('q-1'), 2);
  assert.equal(watchdog.observe(base({ nowMs: secondAt + 2200, audioCurrentTime: 14.8 })).stalled, false);
  assert.equal(watchdog.getStage('q-1'), 0);

  // 后台标签页使用更宽容的 8s 阈值，且暂停/加载/占用时不误报
  const hiddenStart = secondAt + 3000;
  assert.equal(watchdog.observe(base({ nowMs: hiddenStart, audioCurrentTime: 15.0, documentHidden: true })).stalled, false);
  assert.equal(
    watchdog.observe(base({ nowMs: hiddenStart + PLAYBACK_STALL_VISIBLE_MS, audioCurrentTime: 15.0, documentHidden: true })).stalled,
    false,
  );
  assert.equal(
    watchdog.observe(base({ nowMs: hiddenStart + PLAYBACK_STALL_HIDDEN_MS, audioCurrentTime: 15.0, documentHidden: true })).stalled,
    true,
  );
  assert.equal(
    watchdog.observe(base({ nowMs: hiddenStart + PLAYBACK_STALL_HIDDEN_MS + 10000, audioCurrentTime: 15.0, audioPaused: true })).stalled,
    false,
  );
  assert.equal(
    watchdog.observe(base({ nowMs: hiddenStart + PLAYBACK_STALL_HIDDEN_MS + 20000, audioCurrentTime: 15.0, roomTakenOver: true })).stalled,
    false,
  );

  // 切歌后自动归零
  assert.equal(watchdog.observe(base({ nowMs: hiddenStart + 40000, queueId: 'q-2', audioCurrentTime: 0 })).stalled, false);
  assert.equal(watchdog.getStage('q-2'), 0);
});
