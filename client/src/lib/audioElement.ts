import { configureInlineAudio, isIOS } from './audioUnlock';
import { useAudioStore } from '../stores/audioStore';
import { getAudioController } from './audioController';
import { clearAudioQueueBinding } from './audioTrackBinding';
import { resetGalaxyAudioWireIfLoaded } from './galaxyAudioBridge';
import { isSameOriginMediaUrl } from './mediaProxyUrl';
import { releaseSongAudioSource } from './songAudioCache';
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
let outputContext: AudioContext | null = null;
let output: AudioOutputNode | null = null;
const independentOutputs = new WeakMap<HTMLAudioElement, AudioOutputNode>();
const independentLoudnessMultipliers = new WeakMap<HTMLAudioElement, number>();
const trackedIndependentAudios = new Set<HTMLAudioElement>();
let gestureListenersInstalled = false;
let audioRoutingEnabled = isIOS();

/** 通知 useAudioPlayer：共享 audio 已替换，需重新绑定事件 */
export let sharedAudioGeneration = 0;

function getAudioContextClass(): (typeof AudioContext) | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext
    || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function writeSharedEffectiveVolume(volume: number): void {
  const audio = sharedAudio;
  if (!audio) return;
  const userVolume = Math.min(1, Math.max(0, volume));
  const rawEffective = Math.max(0, userVolume * loudnessMultiplier * fadeMultiplier);
  if (!output && isIOS() && outputContext?.state === 'running') {
    getSharedAudioOutput();
  }
  if (output) {
    audio.muted = false;
    audio.volume = 1;
    // Web Audio GainNode 支持安全正增益（loudnessMultiplier 已受 1/peak 防削波限幅）
    const gainEffective = Math.min(MAX_LOUDNESS_MULTIPLIER, rawEffective);
    // iOS 静音时保持输出管线活跃，避免丢失耳机键焦点
    output.gain.gain.value = isIOS() && userVolume === 0 ? 0.00001 : gainEffective;
    if (!audio.paused && !audio.ended && outputContext?.state !== 'running') resumeSharedAudioOutput();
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
  if (output && outputContext) {
    try {
      output.gain.gain.cancelScheduledValues(outputContext.currentTime);
    } catch {
      // ignore
    }
  }
  fadeMultiplier = 1;
  if (restore) {
    writeSharedEffectiveVolume(useAudioStore.getState().volume);
  }
}

export function applyAudioVolume(volume: number): void {
  cancelAudioFade(false);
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
      output.gain.gain.linearRampToValueAtTime(targetEffective, now + clampedMs / 1000);
      fadeMultiplier = 1;
      return;
    } catch {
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
  if (!state.smoothTransition || state.volume <= 0) {
    if (fadeMultiplier !== 1 && !fadeInActive) cancelAudioFade(true);
    return;
  }
  if (fadeInActive) return;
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
  if (isIOS()) {
    trackedIndependentAudios.add(audio);
    installAudioOutputGestures();
    const node = ensureIndependentAudioOutput(audio);
    if (node) {
      audio.muted = false;
      audio.volume = 1;
      const gainEffective = Math.min(MAX_LOUDNESS_MULTIPLIER, rawEffective);
      node.gain.gain.value = userVolume === 0 ? 0.00001 : gainEffective;
      if (!audio.paused && !audio.ended && outputContext?.state !== 'running') resumeSharedAudioOutput();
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
}

/** 音量与频谱共用唯一媒体源，防止重复接管 audio */
export function getSharedAudioOutput(): typeof output {
  if (output) return output;
  if (!audioRoutingEnabled && !isIOS()) return null;
  if (isIOS() && outputContext?.state !== 'running') return null;
  const audio = getSharedAudio();
  if (!isIOS()) {
    const src = audio.currentSrc || audio.src;
    if (!src || !isSameOriginMediaUrl(src)) return null;
  }
  try {
    const AudioContextClass = getAudioContextClass();
    if (!AudioContextClass) return null;
    outputContext ??= new AudioContextClass();
    if (outputContext.state !== 'running') void outputContext.resume().catch(() => {});
    const gain = outputContext.createGain();
    gain.gain.value = Math.min(
      MAX_LOUDNESS_MULTIPLIER,
      Math.max(0.00001, useAudioStore.getState().volume * loudnessMultiplier),
    );
    gain.connect(outputContext.destination);
    if (!audio.src && !audio.crossOrigin) {
      audio.crossOrigin = 'anonymous';
    }
    const source = outputContext.createMediaElementSource(audio);
    source.connect(gain);
    output = { context: outputContext, source, gain };
    applyAudioVolume(useAudioStore.getState().volume);
    return output;
  } catch {
    return null;
  }
}

/** 设置当前曲目的 Web Audio 路由，切换时重建媒体元素避免复用旧 source */
export function setSharedAudioRouting(enabled: boolean): void {
  const next = isIOS() || Boolean(enabled);
  if (audioRoutingEnabled === next) return;
  audioRoutingEnabled = next;
  if (sharedAudio) resetSharedAudioElement();
}

let syncingOutputs = false;

function syncAllIosOutputs(): void {
  if (syncingOutputs || !isIOS() || outputContext?.state !== 'running') return;
  syncingOutputs = true;
  try {
    if (sharedAudio) {
      getSharedAudioOutput();
      applyAudioVolume(useAudioStore.getState().volume);
    }
    const currentVolume = useAudioStore.getState().volume;
    for (const audio of trackedIndependentAudios) {
      applyIndependentAudioVolume(audio, currentVolume);
    }
  } finally {
    syncingOutputs = false;
  }
}

export function resumeSharedAudioOutput(): void {
  if (!outputContext) {
    if (!isIOS()) return;
    const AudioContextClass = getAudioContextClass();
    if (!AudioContextClass) return;
    try {
      outputContext = new AudioContextClass();
    } catch {
      return;
    }
  }
  if (outputContext.state === 'running') {
    syncAllIosOutputs();
    return;
  }
  void outputContext.resume().then(() => {
    syncAllIosOutputs();
  }).catch(() => {});
}

function installAudioOutputGestures(): void {
  if (!isIOS() || gestureListenersInstalled || typeof document === 'undefined') return;
  gestureListenersInstalled = true;
  const unlockOutput = () => {
    try {
      const AudioContextClass = getAudioContextClass();
      if (!AudioContextClass) return;
      outputContext ??= new AudioContextClass();
      if (outputContext.state === 'running') {
        syncAllIosOutputs();
      } else {
        void outputContext.resume().then(() => {
          syncAllIosOutputs();
        }).catch(() => {});
      }
    } catch {
      // 保留原生输出，等待下一次手势重试
    }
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
    if (audioRoutingEnabled || isIOS()) sharedAudio.crossOrigin = 'anonymous';
    sharedAudio.addEventListener('play', resumeSharedAudioOutput);
    installAudioOutputGestures();
    if (isIOS() && outputContext?.state === 'running') getSharedAudioOutput();
    applyAudioVolume(useAudioStore.getState().volume);
  }
  return sharedAudio;
}

/**
 * 释放 Web Audio 劫持并重建共享 audio 元素。
 * 在离开房间或从频谱/代理模式切回直链播放时必须调用，否则可能永久无声。
 */
export function resetSharedAudioElement(): HTMLAudioElement {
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
  sharedAudio = new Audio();
  sharedAudioGeneration += 1;
  configureInlineAudio(sharedAudio);
  if (audioRoutingEnabled || isIOS()) sharedAudio.crossOrigin = 'anonymous';
  sharedAudio.addEventListener('play', resumeSharedAudioOutput);
  if (isIOS() && outputContext?.state === 'running') getSharedAudioOutput();
  applyAudioVolume(useAudioStore.getState().volume);
  return sharedAudio;
}

export function stopSharedAudio(): void {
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
}
