import { getDeviceProbe, isWeakPlaybackDevice } from './weakPlaybackDevice';

const SOFTWARE_GPU_PATTERN = /SwiftShader|llvmpipe|Software|Microsoft Basic Render Driver|VirtualBox|VMware|ANGLE \(Google, Vulkan.*SwiftShader/i;

const FRAME_SAMPLE_WINDOW_MS = 1200;
const FRAME_SAMPLE_INITIAL_DELAY_MS = 5000;
const FRAME_SAMPLE_RETRY_DELAY_MS = 3500;
const FRAME_SAMPLE_PERIODIC_MS = 25000;
const FRAME_SAMPLE_RECOVERY_DELAY_MS = 12000;
const FRAME_SAMPLE_MAX_ROUNDS = 4;
const FRAME_SAMPLE_IGNORE_GAP_MS = 500;
const FRAME_SAMPLE_SLOW_AVG_MS = 48; // < ~20.8 FPS
const FRAME_SAMPLE_HEALTHY_AVG_MS = 34; // > ~29.4 FPS
const FRAME_SAMPLE_SLOW_STRIKES = 2;
const FRAME_SAMPLE_RECOVERY_STRIKES = 2;
const LONGTASK_WARMUP_MS = 6000;
const LONGTASK_HEAVY_THRESHOLD_MS = 120;
const LONGTASK_WINDOW_MS = 6000;
const LONGTASK_TRIGGER_COUNT = 4;

let cachedSoftwareGpu: boolean | null = null;
let cachedLowEndDevice: boolean | null = null;
let perfLiteEnabled = false;
let perfLiteLockedByHardware = false;
const perfLiteListeners = new Set<(enabled: boolean) => void>();

export type FrameSampleAssessment = 'slow' | 'healthy' | 'inconclusive';

/** 判断是否处于冷启动预热期，避免首屏挂载/WebGL 编译偶发长任务把高配桌面端永久降级 */
export function shouldCountLongTask(nowMs: number, durationMs: number, hidden: boolean, focused: boolean): boolean {
  if (hidden || !focused) return false;
  if (!Number.isFinite(nowMs) || nowMs < LONGTASK_WARMUP_MS) return false;
  return Number.isFinite(durationMs) && durationMs >= LONGTASK_HEAVY_THRESHOLD_MS;
}

/** 仅在页面可见且处于前台聚焦态时，rAF 帧采样才有效（避免失焦/后台节流误判为卡顿） */
export function isForegroundSamplingActive(): boolean {
  if (typeof document === 'undefined') return false;
  if (document.hidden) return false;
  if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
  return true;
}

/**
 * 评估一次短时 rAF 帧间隔采样的流畅度：
 * - 自动过滤 >500ms 的休眠/切后台单帧跳变，避免切标签误触发；
 * - 仅在有效样本充足且平均帧耗时 >=48ms（<21fps）时判为 slow。
 */
export function evaluateFrameSampleDeltas(deltasMs: readonly number[]): FrameSampleAssessment {
  const valid = deltasMs.filter((d) => Number.isFinite(d) && d > 0 && d < FRAME_SAMPLE_IGNORE_GAP_MS);
  if (valid.length < 4) return 'inconclusive';
  const total = valid.reduce((sum, d) => sum + d, 0);
  const avg = total / valid.length;
  if (avg >= FRAME_SAMPLE_SLOW_AVG_MS) return 'slow';
  if (avg <= FRAME_SAMPLE_HEALTHY_AVG_MS) return 'healthy';
  return 'inconclusive';
}

/**
 * 检测是否为软件光栅化或无硬件加速 GPU（SwiftShader / llvmpipe / 微软基础显示驱动，
 * 以及浏览器 GPU 进程崩溃降级 `--use-gl=disabled` 或关闭图形加速导致 WebGL 完全不可用）。
 */
export function isSoftwareWebGlRenderer(): boolean {
  if (cachedSoftwareGpu !== null) return cachedSoftwareGpu;
  if (typeof document === 'undefined') {
    cachedSoftwareGpu = false;
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const gl = (
      canvas.getContext('webgl2', { powerPreference: 'low-power', failIfMajorPerformanceCaveat: false })
      || canvas.getContext('webgl', { powerPreference: 'low-power', failIfMajorPerformanceCaveat: false })
    ) as WebGLRenderingContext | WebGL2RenderingContext | null;
    if (!gl) {
      // Chromium/Edge 关闭图形加速或 GPU 连续崩溃回退 --use-gl=disabled 时 WebGL 为 null，
      // 此时整页 CSS backdrop-filter 也退化为纯 CPU 软件合成，必须开启流畅护航。
      cachedSoftwareGpu = true;
      return true;
    }
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    );
    const vendor = String(
      debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    );
    const loseCtx = gl.getExtension('WEBGL_lose_context');
    loseCtx?.loseContext();
    cachedSoftwareGpu = SOFTWARE_GPU_PATTERN.test(`${vendor} ${renderer}`);
    return cachedSoftwareGpu;
  } catch {
    cachedSoftwareGpu = false;
    return false;
  }
}

/** 测试用：重置设备能力缓存 */
export function resetPerfGuardCachesForTest(): void {
  cachedSoftwareGpu = null;
  cachedLowEndDevice = null;
}

/** 检测明显低性能硬件或无 GPU 硬件加速环境（结果按会话缓存） */
export function isLowEndVisualDevice(): boolean {
  if (cachedLowEndDevice !== null) return cachedLowEndDevice;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    cachedLowEndDevice = false;
    return false;
  }
  if (isWeakPlaybackDevice() || isSoftwareWebGlRenderer()) {
    cachedLowEndDevice = true;
    return true;
  }
  const probe = getDeviceProbe();
  const cores = probe.hardwareConcurrency || 0;
  const mem = probe.deviceMemoryGb;
  if (probe.isMobile && ((cores > 0 && cores <= 4) || (typeof mem === 'number' && mem <= 4))) {
    cachedLowEndDevice = true;
    return true;
  }
  if (!probe.isMobile && cores > 0 && cores <= 2) {
    cachedLowEndDevice = true;
    return true;
  }
  if (!probe.isMobile && cores > 0 && cores <= 4 && typeof mem === 'number' && mem <= 4) {
    cachedLowEndDevice = true;
    return true;
  }
  cachedLowEndDevice = false;
  return false;
}

export function isPerfLiteActive(): boolean {
  return perfLiteEnabled;
}

export function subscribePerfLite(listener: (enabled: boolean) => void): () => void {
  perfLiteListeners.add(listener);
  return () => {
    perfLiteListeners.delete(listener);
  };
}

export function setPerfLiteActive(enabled: boolean): void {
  if (perfLiteEnabled === enabled) return;
  perfLiteEnabled = enabled;
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('om-perf-lite', enabled);
  }
  perfLiteListeners.forEach((fn) => fn(enabled));
}

/**
 * 极轻量合成器帧率抽样守卫（弥补 LongTask 仅监测 JS 主线程、无法感知 GPU/Viz 合成线程掉帧的盲区）：
 * 仅在页面可见且前台聚焦时短暂抽样 1.2s，连续 2 轮低于 ~21 FPS 即切入流畅护航；
 * 若后续切回流畅（连续 2 轮 >= 29 FPS），自动恢复完整毛玻璃；正常设备抽样通过后自动休眠，平时 0 rAF 消耗。
 */
function installCompositorFrameRateProbe(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    return;
  }
  let slowStrikes = 0;
  let healthyStrikes = 0;
  let rounds = 0;
  let timerId = 0;
  let rafId = 0;
  let stopped = false;

  const stop = () => {
    stopped = true;
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    document.removeEventListener('visibilitychange', onForegroundChange);
    window.removeEventListener('focus', onForegroundChange);
  };

  const scheduleNext = (delayMs: number) => {
    if (stopped || perfLiteLockedByHardware) {
      stop();
      return;
    }
    if (timerId) window.clearTimeout(timerId);
    timerId = window.setTimeout(runSample, delayMs);
  };

  const runSample = () => {
    timerId = 0;
    if (stopped || perfLiteLockedByHardware) {
      stop();
      return;
    }
    if (!isForegroundSamplingActive()) return;

    rounds += 1;
    const deltas: number[] = [];
    let lastTs = 0;
    let startTs = 0;
    let invalidatedByBackground = false;

    const step = (ts: number) => {
      rafId = 0;
      if (stopped || perfLiteLockedByHardware) {
        stop();
        return;
      }
      if (!isForegroundSamplingActive()) {
        invalidatedByBackground = true;
        return;
      }
      if (!startTs) {
        startTs = ts;
        lastTs = ts;
        rafId = window.requestAnimationFrame(step);
        return;
      }
      deltas.push(ts - lastTs);
      lastTs = ts;
      if (ts - startTs < FRAME_SAMPLE_WINDOW_MS) {
        rafId = window.requestAnimationFrame(step);
        return;
      }
      if (invalidatedByBackground) return;
      const verdict = evaluateFrameSampleDeltas(deltas);
      if (perfLiteEnabled) {
        if (verdict === 'healthy') {
          healthyStrikes += 1;
          if (healthyStrikes >= FRAME_SAMPLE_RECOVERY_STRIKES) {
            healthyStrikes = 0;
            slowStrikes = 0;
            setPerfLiteActive(false);
            stop();
            return;
          }
          scheduleNext(FRAME_SAMPLE_RETRY_DELAY_MS);
          return;
        }
        healthyStrikes = 0;
        if (rounds >= FRAME_SAMPLE_MAX_ROUNDS + 2) {
          stop();
          return;
        }
        scheduleNext(FRAME_SAMPLE_RECOVERY_DELAY_MS);
        return;
      }
      if (verdict === 'slow') {
        slowStrikes += 1;
        healthyStrikes = 0;
        if (slowStrikes >= FRAME_SAMPLE_SLOW_STRIKES) {
          slowStrikes = 0;
          setPerfLiteActive(true);
          scheduleNext(FRAME_SAMPLE_RECOVERY_DELAY_MS);
          return;
        }
        scheduleNext(FRAME_SAMPLE_RETRY_DELAY_MS);
        return;
      }
      slowStrikes = 0;
      if (rounds >= FRAME_SAMPLE_MAX_ROUNDS || (verdict === 'healthy' && rounds >= 2)) {
        stop();
        return;
      }
      scheduleNext(FRAME_SAMPLE_PERIODIC_MS);
    };

    rafId = window.requestAnimationFrame(step);
  };

  const onForegroundChange = () => {
    if (stopped || perfLiteLockedByHardware) {
      stop();
      return;
    }
    if (isForegroundSamplingActive() && !timerId && !rafId && rounds < FRAME_SAMPLE_MAX_ROUNDS + 2) {
      scheduleNext(FRAME_SAMPLE_RETRY_DELAY_MS);
    }
  };

  document.addEventListener('visibilitychange', onForegroundChange);
  window.addEventListener('focus', onForegroundChange);
  scheduleNext(FRAME_SAMPLE_INITIAL_DELAY_MS);
}

let installed = false;

/**
 * 安装轻量自适应流畅度护航：
 * 1. 无 GPU 硬件加速（--use-gl=disabled / 软件光栅化）或低配硬件启动即开启 `om-perf-lite`，
 *    利用已离线预烘焙的柔光封面底图配合随封面联动的半透明高光渐变磨砂，兼顾高级通透层次与高帧率；
 * 2. 其他设备在跳过冷启动预热期后，通过零开销 PerformanceObserver('longtask') + 前台聚焦短窗低帧率抽样双重护航，
 *    避免首屏挂载或窗口失焦节流误伤桌面端，并支持帧率回稳后自动恢复。
 */
export function installPerfGuard(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;

  if (isLowEndVisualDevice()) {
    perfLiteLockedByHardware = true;
    setPerfLiteActive(true);
    return;
  }

  installCompositorFrameRateProbe();

  if (typeof PerformanceObserver === 'undefined') return;
  try {
    const heavyTaskTimes: number[] = [];
    const observer = new PerformanceObserver((list) => {
      if (perfLiteEnabled || document.hidden) return;
      const focused = typeof document.hasFocus !== 'function' || document.hasFocus();
      const now = performance.now();
      for (const entry of list.getEntries()) {
        if (shouldCountLongTask(now, entry.duration, document.hidden, focused)) {
          heavyTaskTimes.push(now);
        }
      }
      while (heavyTaskTimes.length > 0 && now - heavyTaskTimes[0] > LONGTASK_WINDOW_MS) {
        heavyTaskTimes.shift();
      }
      if (heavyTaskTimes.length >= LONGTASK_TRIGGER_COUNT) {
        setPerfLiteActive(true);
        observer.disconnect();
      }
    });
    observer.observe({ entryTypes: ['longtask'] });
  } catch {
    // 浏览器不支持 longtask observer 时静默跳过
  }
}
