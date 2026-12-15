import { configureInlineAudio, ensureIosPlaybackAudioSession, isAudioSessionUnlocked } from './audioUnlock';
import { debugLine, debugLog } from './debugTools';
import { createWorkerTimeout } from './workerTimer';

/** 后台切歌/断联空窗保活最长兜底时长（防异常常驻耗电） */
const MAX_BRIDGE_HOLD_MS = 90_000;
/** 后台保活轨静音 WAV 时长：跨过 iOS WebKit 短音效门限（避免后台切歌瞬间灵动岛失效） */
const BRIDGE_SILENT_WAV_DURATION_SEC = 6;
/** 主音轨手势预授权静音 WAV 时长：仅用于瞬时解锁，保持极小体积 */
const UNLOCK_SILENT_WAV_DURATION_SEC = 0.5;

let cachedBridgeSilentWavUrl: string | null = null;
let cachedUnlockSilentWavUrl: string | null = null;
let bridgeAudio: HTMLAudioElement | null = null;
let bridgePrimed = false;
let primingPromise: Promise<boolean> | null = null;
let bridgeEngaged = false;
let clearHoldTimeout: (() => void) | null = null;
let onReleaseListeners = new Set<() => void>();
let onSettledListeners = new Set<() => void>();

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * 构造标准 16-bit 单声道 PCM 全零静音 WAV Data URL：
 * - 非 muted（避免被 iOS/Android 判定为无声忽略会话）
 * - 采样值全为 0x0000（绝对数字静音，无电流底噪）
 * - 内联零网络请求，永不过期
 */
export function buildSilentWavDataUrl(durationSec = 1, sampleRate = 8000): string {
  const safeDuration = Math.max(0.25, Math.min(10, Number(durationSec) || 1));
  const safeRate = Math.max(8000, Math.min(48000, Math.round(Number(sampleRate) || 8000)));
  const numSamples = Math.round(safeRate * safeDuration);
  const dataBytes = numSamples * 2; // 16-bit mono
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, safeRate, true);
  view.setUint32(28, safeRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  // 剩余 dataBytes 默认全 0（16-bit PCM 数字静音）

  return `data:audio/wav;base64,${encodeBase64(new Uint8Array(buffer))}`;
}

function getBridgeSilentWavUrl(): string {
  if (!cachedBridgeSilentWavUrl) {
    cachedBridgeSilentWavUrl = buildSilentWavDataUrl(BRIDGE_SILENT_WAV_DURATION_SEC, 8000);
  }
  return cachedBridgeSilentWavUrl;
}

export function getSilentWavDataUrl(): string {
  if (!cachedUnlockSilentWavUrl) {
    cachedUnlockSilentWavUrl = buildSilentWavDataUrl(UNLOCK_SILENT_WAV_DURATION_SEC, 8000);
  }
  return cachedUnlockSilentWavUrl;
}

export function isBackgroundAudioBridgePrimed(): boolean {
  return bridgePrimed;
}

function notifyBridgeSettled(): void {
  onSettledListeners.forEach((listener) => {
    try { listener(); } catch { /* ignore */ }
  });
}

function getOrCreateBridgeAudio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!bridgeAudio) {
    const audio = new Audio();
    configureInlineAudio(audio);
    audio.loop = true;
    audio.muted = false;
    audio.volume = 0.01;
    audio.src = getBridgeSilentWavUrl();
    bridgeAudio = audio;
  }
  return bridgeAudio;
}

function clearHoldTimer(): void {
  if (clearHoldTimeout !== null) {
    clearHoldTimeout();
    clearHoldTimeout = null;
  }
}

/**
 * 趁用户首次点播/解锁手势窗口静默预解锁保活轨，
 * 使桌面端与移动端浏览器在后台切歌/重连空窗期允许其接棒，避免标签页降为无声状态被深度节流或收回 AudioSession。
 * 返回是否真正拿到手势预解锁，便于调用方在尚未授权（如 Android 上 pointerdown/touchstart 非法激活）时继续监听下一次 click/touchend。
 */
export function primeBackgroundAudioBridge(): Promise<boolean> {
  if (bridgePrimed) return Promise.resolve(true);
  if (primingPromise) return primingPromise;
  const audio = getOrCreateBridgeAudio();
  if (!audio) return Promise.resolve(false);

  ensureIosPlaybackAudioSession();
  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      const pending = playPromise.then(() => {
        if (primingPromise === pending) primingPromise = null;
        bridgePrimed = true;
        if (!bridgeEngaged) {
          audio.pause();
          try { audio.currentTime = 0; } catch { /* ignore */ }
          notifyBridgeSettled();
        }
        return true;
      }).catch(() => {
        if (primingPromise === pending) primingPromise = null;
        // 尚无手势授权时静默忽略，待下一次有效手势再试
        return false;
      });
      primingPromise = pending;
      return pending;
    }
    bridgePrimed = true;
    if (!bridgeEngaged) {
      audio.pause();
      notifyBridgeSettled();
    }
    return Promise.resolve(true);
  } catch {
    primingPromise = null;
    return Promise.resolve(false);
  }
}

/**
 * 在后台切歌取链、曲末等服务端推进、或后台断联重连空窗期接棒托底：
 * - 移动端：避免系统收回 AVAudioSession / MediaService 导致灵动岛消失或标签页冻结；
 * - 桌面端：避免曲间无声瞬间触发 Chrome/Edge Intensive Wake Up Throttling（60s 定时器夹紧与媒体预加载挂起）。
 */
export function engageBackgroundAudioBridge(
  reason = 'background_gap',
  options?: { force?: boolean },
): boolean {
  if (!options?.force) {
    if (!isAudioSessionUnlocked()) return false;
    if (typeof document !== 'undefined' && !document.hidden) return false;
  }

  const audio = getOrCreateBridgeAudio();
  if (!audio) return false;

  ensureIosPlaybackAudioSession();
  const wasEngaged = bridgeEngaged;
  bridgeEngaged = true;

  clearHoldTimer();
  if (typeof window !== 'undefined') {
    clearHoldTimeout = createWorkerTimeout(() => {
      clearHoldTimeout = null;
      releaseBackgroundAudioBridge();
    }, MAX_BRIDGE_HOLD_MS);
  }

  if (!wasEngaged) {
    debugLog('bg_audio_bridge_engage', debugLine({ reason, primed: bridgePrimed }));
  }

  if (audio.paused) {
    try {
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => {
          // 后台无权限时自动撤回标记，不伪装在线
          if (audio.paused) {
            bridgeEngaged = false;
            clearHoldTimer();
          }
        });
      }
    } catch {
      bridgeEngaged = false;
      clearHoldTimer();
      return false;
    }
  }
  return true;
}

/** 主音轨恢复出声、房间暂停、清空曲目或离房时立即释放，避免占用 MediaSession */
export function releaseBackgroundAudioBridge(): void {
  const wasEngaged = bridgeEngaged;
  bridgeEngaged = false;
  clearHoldTimer();
  if (bridgeAudio && !bridgeAudio.paused) {
    try {
      bridgeAudio.pause();
      bridgeAudio.currentTime = 0;
    } catch {
      // ignore
    }
  }
  if (wasEngaged) {
    debugLog('bg_audio_bridge_release', '');
    onReleaseListeners.forEach((listener) => {
      try { listener(); } catch { /* ignore */ }
    });
    notifyBridgeSettled();
  }
}

export function isBackgroundAudioBridgeEngaged(): boolean {
  return bridgeEngaged;
}

export function subscribeBackgroundAudioBridgeRelease(listener: () => void): () => void {
  onReleaseListeners.add(listener);
  return () => {
    onReleaseListeners.delete(listener);
  };
}

/** 保活轨完成预解锁暂停或保活释放时通知调用方，便于重新钉牢主音轨播放与系统 MediaSession */
export function subscribeBackgroundAudioBridgeSettled(listener: () => void): () => void {
  onSettledListeners.add(listener);
  return () => {
    onSettledListeners.delete(listener);
  };
}

export function resetBackgroundAudioBridgeForTests(): void {
  releaseBackgroundAudioBridge();
  bridgeAudio = null;
  bridgePrimed = false;
  primingPromise = null;
  cachedBridgeSilentWavUrl = null;
  cachedUnlockSilentWavUrl = null;
  onReleaseListeners = new Set();
  onSettledListeners = new Set();
}
