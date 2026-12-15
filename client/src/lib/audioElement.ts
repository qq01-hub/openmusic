import { configureInlineAudio, ensureIosPlaybackAudioSession, isIOS } from './audioUnlock';
import { useAudioStore } from '../stores/audioStore';
import { getAudioController } from './audioController';
import { clearAudioQueueBinding } from './audioTrackBinding';
import { resetGalaxyAudioWireIfLoaded } from './galaxyAudioBridge';
import { isWebAudioSafeMediaUrl } from './mediaProxyUrl';
import { hasUnsafeCachedAudioFallback, releaseSongAudioSource } from './songAudioCache';
import {
  computeTrackLoudnessMultiplier,
  DEFAULT_LOUDNESS_PREAMP_DB,
  MAX_LOUDNESS_MULTIPLIER,
  type TrackLoudnessInput,
} from './trackLoudness';

type AudioOutputNode = {
  context: AudioContext;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
};

let sharedAudio: HTMLAudioElement | null = null;
let loudnessMultiplier = 1;
let fadeMultiplier = 1;
let fadeIntervalTimer: number | null = null;
let fadeInActive = false;
let gainFadeEndsAt = 0;
let outputContext: AudioContext | null = null;
let output: AudioOutputNode | null = null;
let pendingOutputResume: Promise<void> | null = null;
const independentOutputs = new WeakMap<HTMLAudioElement, AudioOutputNode>();
const independentLoudnessMultipliers = new WeakMap<HTMLAudioElement, number>();
const trackedIndependentAudios = new Set<HTMLAudioElement>();
let gestureListenersInstalled = false;
// iOS 默认 100% 音量与普通背景走原生 <audio>，避免提前创建 AudioContext 或误劫持手势解锁静音流；
// 仅在降音量、开启着色器频谱或显式启用路由时才接入 Web Audio。
let audioRoutingEnabled = false;
const sharedAudioChangeListeners = new Set<() => void>();

/** 通知 useAudioPlayer：共享 audio 已替换，需重新绑定事件 */
export let sharedAudioGeneration = 0;

function notifySharedAudioChange(): void {
  sharedAudioChangeListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* ignore */
    }
  });
}

export function subscribeSharedAudioChange(listener: () => void): () => void {
  sharedAudioChangeListeners.add(listener);
  return () => {
    sharedAudioChangeListeners.delete(listener);
  };
}

function getAudioContextClass(): (typeof AudioContext) | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext
    || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function writeOutputGain(node: AudioOutputNode, target: number): void {
  const now = node.context.currentTime;
  const gain = node.gain.gain;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(target, now);
  gain.value = target;
}

function isGainFadeActive(): boolean {
  return Boolean(output && output.context.currentTime < gainFadeEndsAt);
}

function writeSharedEffectiveVolume(volume: number): void {
  const audio = sharedAudio;
  if (!audio) return;
  const userVolume = Math.min(1, Math.max(0, volume));
  const rawEffective = Math.max(0, userVolume * loudnessMultiplier * fadeMultiplier);
  if (output) {
    audio.muted = false;
    audio.volume = 1;
    // Web Audio GainNode 支持安全正增益（loudnessMultiplier 已受 1/peak 防削波限幅）
    const gainEffective = Math.min(MAX_LOUDNESS_MULTIPLIER, rawEffective);
    // iOS 静音时保持输出管线活跃，避免丢失耳机键焦点
    if (!isGainFadeActive()) {
      writeOutputGain(output, isIOS() && userVolume === 0 ? 0.00001 : gainEffective);
    }
    if (!audio.paused && !audio.ended && output.context.state !== 'running') {
      requestOutputResume(output.context);
    }
  } else {
    audio.muted = false;
    audio.volume = Math.min(1, rawEffective);
  }
}

export function cancelAudioFade(restore = true): void {
  if (fadeIntervalTimer !== null) {
    window.clearInterval(fadeIntervalTimer);
    fadeIntervalTimer = null;
  }
  fadeInActive = false;
  const hadGainFade = gainFadeEndsAt !== 0;
  gainFadeEndsAt = 0;
  fadeMultiplier = 1;
  if (restore) {
    writeSharedEffectiveVolume(useAudioStore.getState().volume);
  } else if (output && hadGainFade) {
    output.gain.gain.cancelScheduledValues(output.context.currentTime);
  }
}

export function applyAudioVolume(volume: number): void {
  cancelAudioFade(false);
  if (isIOS() && volume < 0.999) {
    audioRoutingEnabled = true;
  }
  writeSharedEffectiveVolume(volume);
}

/** 切歌起播时的柔和淡入（兼容直链 audio.volume 与 Web Audio GainNode，无 CORS 风险） */
export function fadeInSharedAudio(durationMs = 650): void {
  const audio = sharedAudio;
  const state = useAudioStore.getState();
  if (!audio || !state.smoothTransition || state.volume <= 0 || audio.paused) return;
  // iOS 原生 audio.volume 为只读，仅在 Web Audio 管线就绪时做渐变
  if (isIOS() && !output) return;

  cancelAudioFade(false);
  const clampedMs = Math.min(1500, Math.max(150, durationMs));
  const targetEffective = Math.min(
    output ? MAX_LOUDNESS_MULTIPLIER : 1,
    Math.max(0.00001, state.volume * loudnessMultiplier),
  );

  if (output && outputContext && outputContext.state === 'running') {
    const now = outputContext.currentTime;
    try {
      output.gain.gain.cancelScheduledValues(now);
      output.gain.gain.setValueAtTime(Math.max(0.00001, targetEffective * 0.08), now);
      gainFadeEndsAt = now + clampedMs / 1000;
      output.gain.gain.linearRampToValueAtTime(targetEffective, gainFadeEndsAt);
      fadeMultiplier = 1;
      return;
    } catch {
      gainFadeEndsAt = 0;
      // 回退到定时器渐变
    }
  }

  const startedAt = performance.now();
  fadeInActive = true;
  fadeMultiplier = 0.08;
  writeSharedEffectiveVolume(state.volume);

  fadeIntervalTimer = window.setInterval(() => {
    if (!sharedAudio || sharedAudio.paused || !useAudioStore.getState().smoothTransition) {
      cancelAudioFade(true);
      return;
    }
    const progress = Math.min(1, (performance.now() - startedAt) / clampedMs);
    const eased = 1 - ((1 - progress) ** 2);
    fadeMultiplier = 0.08 + 0.92 * eased;
    writeSharedEffectiveVolume(useAudioStore.getState().volume);
    if (progress >= 1) {
      cancelAudioFade(true);
    }
  }, 32);
}

const TAIL_FADE_WINDOW_SEC = 1.35;
const TAIL_FADE_MIN_GAIN = 0.16;

/** 歌曲自然播至尾声（最后 ~1.35s）时柔和淡出，避免硬切感 */
export function applyTailFadeForTime(currentTimeSec: number, durationSec: number): void {
  const state = useAudioStore.getState();
  if (fadeInActive || isGainFadeActive()) return;
  if (!state.smoothTransition || state.volume <= 0) {
    if (fadeMultiplier !== 1) cancelAudioFade(true);
    return;
  }
  if (isIOS() && !output) return;
  if (!Number.isFinite(currentTimeSec) || !Number.isFinite(durationSec) || durationSec < 15) {
    if (fadeMultiplier !== 1) cancelAudioFade(true);
    return;
  }

  const remaining = durationSec - currentTimeSec;
  if (remaining > 0 && remaining <= TAIL_FADE_WINDOW_SEC) {
    const ratio = Math.max(0, Math.min(1, remaining / TAIL_FADE_WINDOW_SEC));
    fadeMultiplier = TAIL_FADE_MIN_GAIN + (1 - TAIL_FADE_MIN_GAIN) * ratio;
    writeSharedEffectiveVolume(state.volume);
  } else if (fadeMultiplier !== 1) {
    fadeMultiplier = 1;
    writeSharedEffectiveVolume(state.volume);
  }
}

function ensureIndependentAudioOutput(audio: HTMLAudioElement): AudioOutputNode | null {
  const existing = independentOutputs.get(audio);
  if (existing) return existing;
  if (!isIOS() || outputContext?.state !== 'running') return null;
  const src = audio.src;
  if (!src || hasUnsafeCachedAudioFallback(audio)) return null;
  if (!isWebAudioSafeMediaUrl(src) && audio.crossOrigin !== 'anonymous') return null;
  try {
    const gain = outputContext.createGain();
    gain.gain.value = 1;
    gain.connect(outputContext.destination);
    const source = outputContext.createMediaElementSource(audio);
    source.connect(gain);
    const node: AudioOutputNode = { context: outputContext, source, gain };
    independentOutputs.set(audio, node);
    return node;
  } catch {
    return null;
  }
}

/** 独立试听与聊天卡片音频统一应用响度倍率，并在 iOS 下通过 Web Audio GainNode 调节音量 */
export function applyIndependentAudioVolume(audio: HTMLAudioElement, volume: number): void {
  const userVolume = Math.min(1, Math.max(0, volume));
  const trackMultiplier = independentLoudnessMultipliers.get(audio) ?? 1;
  const rawEffective = Math.max(0, userVolume * trackMultiplier);
  if (isIOS() && (userVolume < 0.999 || trackMultiplier > 1.001 || outputContext)) {
    trackedIndependentAudios.add(audio);
    installAudioOutputGestures();
    const node = ensureIndependentAudioOutput(audio);
    if (node) {
      audio.muted = false;
      audio.volume = 1;
      const gainEffective = Math.min(MAX_LOUDNESS_MULTIPLIER, rawEffective);
      writeOutputGain(node, userVolume === 0 ? 0.00001 : gainEffective);
      if (!audio.paused && !audio.ended && node.context.state !== 'running') requestOutputResume(node.context);
      return;
    }
  }
  audio.muted = false;
  audio.volume = Math.min(1, rawEffective);
}

export function applyIndependentAudioLoudness(
  audio: HTMLAudioElement,
  loudness?: TrackLoudnessInput | null,
  preampDb = DEFAULT_LOUDNESS_PREAMP_DB,
): void {
  independentLoudnessMultipliers.set(audio, computeTrackLoudnessMultiplier(loudness, preampDb));
  applyIndependentAudioVolume(audio, useAudioStore.getState().volume);
}

export function resetIndependentAudioLoudness(audio: HTMLAudioElement): void {
  independentLoudnessMultipliers.delete(audio);
  trackedIndependentAudios.delete(audio);
}

export function hasSharedAudioOutput(): boolean {
  return Boolean(output);
}

/**
 * iOS 默认音量（100%）且非频谱着色器背景时直接走原生 <audio> 输出，
 * 避免后台锁屏 AudioContext interrupted 无声及跨直链/代理切歌时重建 <audio> 丢失手势授权。
 */
export function shouldUseIosSharedWebAudioRouting(volume: number, visualProxy: boolean): boolean {
  if (!isIOS()) return false;
  return visualProxy || volume < 0.999;
}

/** 音量与频谱共用唯一媒体源，防止重复接管 audio */
export function getSharedAudioOutput(): typeof output {
  if (output) return output;
  if (!audioRoutingEnabled) return null;
  const audio = getSharedAudio();
  // 以待加载的 src 为准，并等旧媒体完成切换后再接管；data: 静音解锁 WAV 严禁接入 Web Audio 避免误劫持主 <audio>
  if (
    !audio.src
    || audio.src.startsWith('data:')
    || audio.currentSrc?.startsWith('data:')
    || !isWebAudioSafeMediaUrl(audio.src)
    || (audio.currentSrc && !isWebAudioSafeMediaUrl(audio.currentSrc))
  ) return null;
  const context = getOrCreateOutputContext();
  if (!context) return null;
  if (context.state !== 'running') {
    requestOutputResume(context);
    return null;
  }
  try {
    const gain = context.createGain();
    const source = context.createMediaElementSource(audio);
    gain.connect(context.destination);
    source.connect(gain);
    output = { context, source, gain };
    writeSharedEffectiveVolume(useAudioStore.getState().volume);
    return output;
  } catch {
    return null;
  }
}

/** 关闭时重建已接管的元素，保留当前音源的转场可延后到下一次换源 */
export function setSharedAudioRouting(
  enabled: boolean,
  { preserveCurrentOutput = false, preserveQueue = false } = {},
): boolean {
  audioRoutingEnabled = enabled;
  if (enabled || !output || preserveCurrentOutput) return false;
  // iOS 后台严禁销毁重建 <audio> 元素，否则新元素丢失用户手势授权导致后续曲目 NotAllowedError
  if (isIOS() && typeof document !== 'undefined' && document.hidden) return false;
  resetSharedAudioElement({ preserveQueue });
  return true;
}

let syncingOutputs = false;

function syncRunningOutputs(): void {
  if (syncingOutputs || outputContext?.state !== 'running') return;
  syncingOutputs = true;
  try {
    if (sharedAudio && !output) getSharedAudioOutput();
    if (!isIOS()) return;
    const currentVolume = useAudioStore.getState().volume;
    for (const audio of trackedIndependentAudios) {
      applyIndependentAudioVolume(audio, currentVolume);
    }
  } finally {
    syncingOutputs = false;
  }
}

function getOrCreateOutputContext(): AudioContext | null {
  if (outputContext) return outputContext;
  const AudioContextClass = getAudioContextClass();
  if (!AudioContextClass) return null;
  ensureIosPlaybackAudioSession();
  try {
    const context = new AudioContextClass();
    context.addEventListener('statechange', syncRunningOutputs);
    outputContext = context;
    return context;
  } catch {
    return null;
  }
}

function shouldPrepareOutputContextOnGesture(): boolean {
  if (outputContext) return true;
  if (!isIOS()) return false;
  if (audioRoutingEnabled) return true;
  return trackedIndependentAudios.size > 0 && useAudioStore.getState().volume < 0.999;
}

function requestOutputResume(context: AudioContext, fromGesture = false): void {
  if (context.state === 'running' || context.state === 'closed' || (pendingOutputResume && !fromGesture)) return;
  ensureIosPlaybackAudioSession();
  const resume = context.resume();
  pendingOutputResume = resume;
  const settle = () => {
    if (pendingOutputResume === resume) pendingOutputResume = null;
  };
  void resume.then(settle, settle);
}

export function resumeSharedAudioOutput(): void {
  const context = outputContext ?? (isIOS() && audioRoutingEnabled ? getOrCreateOutputContext() : null);
  if (context?.state === 'running') syncRunningOutputs();
  else if (context) requestOutputResume(context);
  else getSharedAudioOutput();
}

export function ensureSharedAudioOutputHealthy(): void {
  const audio = sharedAudio;
  if (!audio || audio.paused || audio.ended) return;
  if (output && output.context.state !== 'running') resumeSharedAudioOutput();
  const volume = useAudioStore.getState().volume;
  if (volume > 0 && audio.muted) writeSharedEffectiveVolume(volume);
}

function installAudioOutputGestures(): void {
  if (gestureListenersInstalled || typeof document === 'undefined') return;
  gestureListenersInstalled = true;
  const unlockOutput = () => {
    if (!shouldPrepareOutputContextOnGesture()) return;
    const context = outputContext ?? (isIOS() ? getOrCreateOutputContext() : null);
    if (context && context.state !== 'running') requestOutputResume(context, true);
  };
  for (const event of ['pointerdown', 'touchend', 'click', 'touchstart', 'keydown']) {
    document.addEventListener(event, unlockOutput, { capture: true, passive: true });
  }
}

installAudioOutputGestures();

function releaseAudioOutput(): void {
  output?.source.disconnect();
  output?.gain.disconnect();
  output = null;
}

export function applyTrackLoudness(
  loudness?: TrackLoudnessInput | null,
  preampDb = DEFAULT_LOUDNESS_PREAMP_DB,
): void {
  loudnessMultiplier = computeTrackLoudnessMultiplier(loudness, preampDb);
  applyAudioVolume(useAudioStore.getState().volume);
}

export function getSharedAudio(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    configureInlineAudio(sharedAudio);
    sharedAudio.addEventListener('play', getSharedAudioOutput);
    installAudioOutputGestures();
    applyAudioVolume(useAudioStore.getState().volume);
  }
  return sharedAudio;
}

/**
 * 释放 Web Audio 劫持并重建共享 audio 元素。
 * 在离开房间或从频谱/代理模式切回直链播放时必须调用，否则可能永久无声。
 */
export function resetSharedAudioElement({ preserveQueue = false } = {}): HTMLAudioElement {
  cancelAudioFade(false);
  if (!preserveQueue) getAudioController().clearQueue();
  if (sharedAudio) {
    sharedAudio.pause();
    releaseSongAudioSource(sharedAudio);
    sharedAudio.removeAttribute('src');
    try { sharedAudio.load(); } catch { /* ignore */ }
    clearAudioQueueBinding(sharedAudio);
  }
  resetGalaxyAudioWireIfLoaded();
  releaseAudioOutput();
  sharedAudio = null;
  sharedAudioGeneration += 1;
  const nextAudio = getSharedAudio();
  notifySharedAudioChange();
  return nextAudio;
}

export function stopSharedAudio(): void {
  cancelAudioFade(false);
  getAudioController().clearQueue();
  if (sharedAudio) {
    sharedAudio.pause();
    releaseSongAudioSource(sharedAudio);
    sharedAudio.removeAttribute('src');
    try { sharedAudio.load(); } catch { /* ignore */ }
    clearAudioQueueBinding(sharedAudio);
  }
  resetGalaxyAudioWireIfLoaded();
  releaseAudioOutput();
  loudnessMultiplier = 1;
  sharedAudio = null;
  sharedAudioGeneration += 1;
  notifySharedAudioChange();
}
