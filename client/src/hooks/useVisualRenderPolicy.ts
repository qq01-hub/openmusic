import { useEffect, useState } from 'react';
import { isPerfLiteActive, subscribePerfLite } from '../lib/perfGuard';

export type VisualBackgroundPolicy = 'keep' | 'pause' | 'release';
export type VisualForegroundFpsMode = 'vsync' | 'adaptive' | '45' | '60' | '75' | '90' | '120';

const VISIBLE_POLICY = {
  mounted: true,
  frameloop: 'always' as const,
  targetFps: 0,
  maxDpr: 1.5,
  antialias: true,
};

const LITE_PLAYING_POLICY = {
  mounted: true,
  frameloop: 'demand' as const,
  targetFps: 30,
  maxDpr: 1,
  antialias: false,
};

const LITE_PAUSED_POLICY = {
  mounted: true,
  frameloop: 'demand' as const,
  targetFps: 12,
  maxDpr: 1,
  antialias: false,
};

const HIDDEN_POLICY_AA = {
  mounted: true,
  frameloop: 'never' as const,
  targetFps: 0,
  maxDpr: 1,
  antialias: true,
};

const HIDDEN_POLICY_LITE = {
  mounted: true,
  frameloop: 'never' as const,
  targetFps: 0,
  maxDpr: 1,
  antialias: false,
};

let electronWindowHidden = false;
const hostVisibilityListeners = new Set<() => void>();
let hostVisibilityWired = false;

function notifyHostVisibility() {
  hostVisibilityListeners.forEach((listener) => listener());
}

function ensureHostVisibilityListeners() {
  if (hostVisibilityWired || typeof window === 'undefined') return;
  hostVisibilityWired = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', notifyHostVisibility);
  }
  window.electronAPI?.onWindowVisibilityChange?.((visible) => {
    const nextHidden = !visible;
    if (electronWindowHidden === nextHidden) return;
    electronWindowHidden = nextHidden;
    notifyHostVisibility();
  });
}

export function isHostPageHidden(): boolean {
  ensureHostVisibilityListeners();
  if (typeof document !== 'undefined' && document.hidden) return true;
  return electronWindowHidden;
}

export function subscribeHostVisibility(listener: () => void): () => void {
  ensureHostVisibilityListeners();
  hostVisibilityListeners.add(listener);
  return () => {
    hostVisibilityListeners.delete(listener);
  };
}

export function useVisualRenderPolicy(isPlaying: boolean, occluded = false) {
  const [hidden, setHidden] = useState(() => isHostPageHidden());
  const [perfLite, setPerfLite] = useState(() => isPerfLiteActive());

  useEffect(() => {
    setHidden(isHostPageHidden());
    return subscribeHostVisibility(() => {
      setHidden(isHostPageHidden());
    });
  }, []);

  useEffect(() => {
    setPerfLite(isPerfLiteActive());
    return subscribePerfLite(setPerfLite);
  }, []);

  if (hidden || occluded) return perfLite ? HIDDEN_POLICY_LITE : HIDDEN_POLICY_AA;
  if (perfLite) return isPlaying ? LITE_PLAYING_POLICY : LITE_PAUSED_POLICY;
  return VISIBLE_POLICY;
}
