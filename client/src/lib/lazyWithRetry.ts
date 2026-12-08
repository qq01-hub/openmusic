import { createElement, type ComponentProps, type ComponentType } from 'react';

const RELOAD_FLAG_PREFIX = 'om-chunk-reload:';
const preloadRegistry = new Map<string, () => Promise<unknown>>();

export type PreloadableLazyComponent<T extends ComponentType<any>> = ComponentType<ComponentProps<T>> & {
  preload: () => Promise<T | null>;
  isLoaded: () => boolean;
};

function readReloadFlag(flagKey: string): boolean {
  try {
    return Boolean(sessionStorage.getItem(flagKey));
  } catch {
    return false;
  }
}

function writeReloadFlag(flagKey: string): boolean {
  try {
    sessionStorage.setItem(flagKey, '1');
    return true;
  } catch {
    return false;
  }
}

function clearReloadFlag(flagKey: string): void {
  try {
    sessionStorage.removeItem(flagKey);
  } catch {}
}

/** 按注册键预热对应的 lazyWithRetry 包装器，使后续首次渲染同步命中、不触发多余 Suspense 挂载。 */
export function preloadLazyChunk(key: string): Promise<unknown> {
  const preloader = preloadRegistry.get(key);
  return preloader ? preloader() : Promise.resolve(null);
}

/**
 * 包一层支持同步预热与自动恢复的懒加载组件：
 * 1) 提前调用 `.preload()` 或 `preloadLazyChunk(key)` 成功后，组件首次渲染直接同步返回，
 *    不再像原生 React.lazy 那样仍需抛一次 pending Promise 触发全屏 Suspense 闪烁；
 * 2) chunk 加载失败（常见于刚发版、旧页面仍引用旧 hash 文件名）时，自动刷新一次页面，
 *    并用 sessionStorage 记一次性标记防止无限刷新循环；后台预热失败则静默回退，不触发刷新。
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  key: string,
): PreloadableLazyComponent<T> {
  let resolved: T | null = null;
  let loadError: unknown = null;
  let renderPending: Promise<void> | null = null;
  let preloadPending: Promise<T | null> | null = null;

  const preload = (): Promise<T | null> => {
    if (resolved) return Promise.resolve(resolved);
    if (preloadPending) return preloadPending;
    preloadPending = factory()
      .then((mod) => {
        clearReloadFlag(`${RELOAD_FLAG_PREFIX}${key}`);
        resolved = mod.default;
        loadError = null;
        return resolved;
      })
      .catch(() => null)
      .finally(() => {
        preloadPending = null;
      });
    return preloadPending;
  };

  const loadForRender = (): Promise<void> => {
    if (renderPending) return renderPending;
    const flagKey = `${RELOAD_FLAG_PREFIX}${key}`;
    const attempt = preloadPending
      ? preloadPending.then((comp) => (comp ? { default: comp } : factory()))
      : factory();
    renderPending = attempt.then(
      (mod) => {
        clearReloadFlag(flagKey);
        resolved = mod.default;
        loadError = null;
        renderPending = null;
      },
      (err) => {
        if (!readReloadFlag(flagKey) && writeReloadFlag(flagKey)) {
          window.location.reload();
          // 刷新是异步的，这里返回一个永远不 resolve 的 promise 撑住 Suspense，
          // 避免刷新完成前还渲染出错误边界或过期界面。
          return new Promise<never>(() => {});
        }
        loadError = err;
        renderPending = null;
      },
    );
    return renderPending;
  };

  const LazyWrapper = ((props: ComponentProps<T>) => {
    if (resolved) {
      return createElement(resolved, props);
    }
    if (loadError) {
      const err = loadError;
      loadError = null;
      throw err;
    }
    throw loadForRender();
  }) as PreloadableLazyComponent<T>;

  LazyWrapper.displayName = `LazyWithRetry(${key})`;
  LazyWrapper.preload = preload;
  LazyWrapper.isLoaded = () => resolved !== null;
  preloadRegistry.set(key, preload);

  return LazyWrapper;
}
