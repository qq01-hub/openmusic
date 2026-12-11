import { getDeviceProbe, isWeakPlaybackDevice } from './weakPlaybackDevice';

const SOFTWARE_GPU_PATTERN = /SwiftShader|llvmpipe|Software|Microsoft Basic Render Driver|VirtualBox|VMware|ANGLE \(Google, Vulkan.*SwiftShader/i;

let cachedSoftwareGpu: boolean | null = null;
let cachedLowEndDevice: boolean | null = null;
let perfLiteEnabled = false;
const perfLiteListeners = new Set<(enabled: boolean) => void>();

/** 检测是否为软件光栅化 GPU（SwiftShader / llvmpipe / 微软基础显示驱动等） */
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
      // 策略禁用 WebGL 的硬件正常设备不应误判为软件光栅化 GPU，交由硬件指标与长任务守卫决定
      cachedSoftwareGpu = false;
      return false;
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

/** 检测明显低性能硬件或软件渲染环境（结果按会话缓存） */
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

let installed = false;

/**
 * 安装轻量自适应流畅度护航：
 * 1. 低配硬件 / 软件渲染器启动即开启 `om-perf-lite`，用高质感半透明底色替代重型大半径 backdrop-filter，
 *    同时保持完整视觉层次与可操作性；
 * 2. 其他设备通过浏览器零开销 PerformanceObserver('longtask') 被动监听严重卡顿（0 rAF 消耗），
 *    仅在短时间内持续发生多次重度长任务时平滑介入降级，绝不干扰高配机。
 */
export function installPerfGuard(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;

  if (isLowEndVisualDevice()) {
    setPerfLiteActive(true);
    return;
  }

  // 零 rAF 被动卡顿观测：仅依赖浏览器原生 LongTask 回调，平时 0 CPU 占用
  if (typeof PerformanceObserver === 'undefined') return;
  try {
    const heavyTaskTimes: number[] = [];
    const observer = new PerformanceObserver((list) => {
      if (perfLiteEnabled || document.hidden) return;
      const now = performance.now();
      for (const entry of list.getEntries()) {
        // 记录重度阻塞（>= 80ms），1x 正常设备全程为 0 不会误触发
        if (entry.duration >= 80) {
          heavyTaskTimes.push(now);
        }
      }
      // 保留近 6 秒窗口
      while (heavyTaskTimes.length > 0 && now - heavyTaskTimes[0] > 6000) {
        heavyTaskTimes.shift();
      }
      // 6 秒内连续发生 3 次以上 >= 80ms 重度主线程阻塞时自动切入流畅护航
      if (heavyTaskTimes.length >= 3) {
        setPerfLiteActive(true);
        observer.disconnect();
      }
    });
    observer.observe({ entryTypes: ['longtask'] });
  } catch {
    // 浏览器不支持 longtask observer 时静默跳过
  }
}
