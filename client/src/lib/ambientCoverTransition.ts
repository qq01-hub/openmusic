import type { CoverBackdropTuning } from './coverBackdrop';

export interface AmbientCoverLayerSnapshot {
  id: number;
  coverUrl: string;
  resourceUrl: string;
  tuning: CoverBackdropTuning;
}

export interface AmbientCoverTransitionState {
  base: AmbientCoverLayerSnapshot | null;
  incoming: AmbientCoverLayerSnapshot | null;
  incomingVisible: boolean;
  emptyFading: boolean;
}

export const AMBIENT_COVER_FADE_MS = 900;
export const AMBIENT_COVER_EMPTY_GRACE_MS = 1500;

export function createInitialAmbientCoverState(): AmbientCoverTransitionState {
  return {
    base: null,
    incoming: null,
    incomingVisible: false,
    emptyFading: false,
  };
}

/**
 * 新封面已完成预解码与主色采样后推入状态：
 * - 始终保持旧封面（base）满不透明托底，绝不出现双层同时变透明导致的“闪黑/透黑”；
 * - 若新封面与当前展示封面一致，仅就地刷新调色参数，不触发重新淡入；
 * - 若连续快速切歌且上一张 incoming 正在淡入，先平滑提升当前可视层，绝不清空底图。
 */
export function commitReadyAmbientCover(
  prev: AmbientCoverTransitionState,
  next: AmbientCoverLayerSnapshot,
): AmbientCoverTransitionState {
  // 若目标封面已是当前顶层/底层（按逻辑 coverUrl 匹配），就地同步最新预烘焙资源与调色板，
  // 保留原快照 id 与正在进行的淡入状态，杜绝晚到调色板生成重复 React key
  if (prev.incoming && prev.incoming.coverUrl === next.coverUrl) {
    return {
      ...prev,
      incoming: {
        ...prev.incoming,
        resourceUrl: next.resourceUrl,
        tuning: next.tuning,
      },
      emptyFading: false,
    };
  }
  if ((!prev.incoming || !prev.incomingVisible) && prev.base && prev.base.coverUrl === next.coverUrl) {
    return {
      base: {
        ...prev.base,
        resourceUrl: next.resourceUrl,
        tuning: next.tuning,
      },
      incoming: null,
      incomingVisible: false,
      emptyFading: false,
    };
  }

  // 连续快速切歌：若上一张 incoming 已经处于可见淡入态，将其晋升为底图继续托底；否则保留原 base 托底
  const nextBase = prev.incoming && prev.incomingVisible ? prev.incoming : prev.base;
  return {
    base: nextBase,
    incoming: next,
    incomingVisible: false,
    emptyFading: false,
  };
}

export function revealIncomingAmbientCover(
  prev: AmbientCoverTransitionState,
  incomingId: number,
): AmbientCoverTransitionState {
  if (!prev.incoming || prev.incoming.id !== incomingId || prev.incomingVisible) {
    return prev;
  }
  return {
    ...prev,
    incomingVisible: true,
  };
}

export function finishAmbientCoverTransition(
  prev: AmbientCoverTransitionState,
  incomingId: number,
): AmbientCoverTransitionState {
  if (!prev.incoming || prev.incoming.id !== incomingId) {
    return prev;
  }
  return {
    base: prev.incoming,
    incoming: null,
    incomingVisible: false,
    emptyFading: false,
  };
}

/** 仅当队列真正清空并度过宽限期后，才进入柔隐收场；若期间新歌抵达则被 commitReadyAmbientCover 取消 */
export function startAmbientCoverEmptyFade(
  prev: AmbientCoverTransitionState,
): AmbientCoverTransitionState {
  const visibleBase = prev.incoming && prev.incomingVisible ? prev.incoming : prev.base;
  if (!visibleBase) return createInitialAmbientCoverState();
  return {
    base: visibleBase,
    incoming: null,
    incomingVisible: false,
    emptyFading: true,
  };
}

export function finishAmbientCoverEmptyFade(
  prev: AmbientCoverTransitionState,
): AmbientCoverTransitionState {
  if (!prev.emptyFading) return prev;
  return createInitialAmbientCoverState();
}
