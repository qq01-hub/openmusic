import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

interface TooltipProps {
  content?: ReactNode;
  side?: TooltipSide;
  delay?: number;
  disabled?: boolean;
  /** 按需在触发时判定是否展示（如截断检测），避免挂载或滚动时强制测量布局 */
  shouldShow?: (anchor: HTMLElement) => boolean;
  /** 触屏设备点击切换显示（用于截断文本等） */
  tapToShow?: boolean;
  children: ReactElement;
}

function mergeRefs<T>(...refs: Array<((node: T | null) => void) | React.MutableRefObject<T | null> | null | undefined>) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') ref(node);
      else ref.current = node;
    }
  };
}

function hasTooltipContent(content: ReactNode): boolean {
  if (content == null || content === false) return false;
  if (typeof content === 'string') return content.trim().length > 0;
  return true;
}

function getTooltipStyle(rect: DOMRect, side: TooltipSide): CSSProperties {
  const gap = TOOLTIP_GAP;
  switch (side) {
    case 'top':
      return {
        position: 'fixed',
        top: rect.top - gap,
        left: rect.left + rect.width / 2,
        transform: 'translate(-50%, -100%)',
      };
    case 'bottom':
      return {
        position: 'fixed',
        top: rect.bottom + gap,
        left: rect.left + rect.width / 2,
        transform: 'translate(-50%, 0)',
      };
    case 'left':
      return {
        position: 'fixed',
        top: rect.top + rect.height / 2,
        left: rect.left - gap,
        transform: 'translate(-100%, -50%)',
      };
    case 'right':
      return {
        position: 'fixed',
        top: rect.top + rect.height / 2,
        left: rect.right + gap,
        transform: 'translate(0, -50%)',
      };
    default:
      return { position: 'fixed', top: rect.top, left: rect.left };
  }
}

const VIEWPORT_PAD = 12;
const TOOLTIP_GAP = 8;

/** 全局单例提示协调：同一时刻页面最多展示一个 Tooltip/QueueTip，杜绝嵌套或快速滑过导致的双重遮挡 */
let activeTipCloser: (() => void) | null = null;

export function claimActiveTooltip(closer: () => void): void {
  if (activeTipCloser && activeTipCloser !== closer) {
    const prev = activeTipCloser;
    activeTipCloser = null;
    prev();
  }
  activeTipCloser = closer;
}

export function releaseActiveTooltip(closer: () => void): void {
  if (activeTipCloser === closer) {
    activeTipCloser = null;
  }
}

function clampTooltipPosition(
  anchor: DOMRect,
  side: TooltipSide,
  tipWidth: number,
  tipHeight: number,
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampH = (left: number) => Math.min(Math.max(left, VIEWPORT_PAD), vw - tipWidth - VIEWPORT_PAD);
  const clampV = (top: number) => Math.min(Math.max(top, VIEWPORT_PAD), vh - tipHeight - VIEWPORT_PAD);
  const anchorCx = anchor.left + anchor.width / 2;
  const anchorCy = anchor.top + anchor.height / 2;

  switch (side) {
    case 'top': {
      let top = anchor.top - TOOLTIP_GAP - tipHeight;
      const left = anchorCx - tipWidth / 2;
      if (top < VIEWPORT_PAD) top = anchor.bottom + TOOLTIP_GAP;
      return { top: clampV(top), left: clampH(left) };
    }
    case 'bottom': {
      let top = anchor.bottom + TOOLTIP_GAP;
      const left = anchorCx - tipWidth / 2;
      if (top + tipHeight > vh - VIEWPORT_PAD) top = anchor.top - TOOLTIP_GAP - tipHeight;
      return { top: clampV(top), left: clampH(left) };
    }
    case 'left': {
      let left = anchor.left - TOOLTIP_GAP - tipWidth;
      const top = anchorCy - tipHeight / 2;
      if (left < VIEWPORT_PAD) left = anchor.right + TOOLTIP_GAP;
      return { top: clampV(top), left: clampH(left) };
    }
    case 'right': {
      let left = anchor.right + TOOLTIP_GAP;
      const top = anchorCy - tipHeight / 2;
      if (left + tipWidth > vw - VIEWPORT_PAD) left = anchor.left - TOOLTIP_GAP - tipWidth;
      return { top: clampV(top), left: clampH(left) };
    }
    default:
      return { top: anchor.top, left: anchor.left };
  }
}

function getClampedTooltipStyle(
  anchorRect: DOMRect,
  tipWidth: number,
  tipHeight: number,
  side: TooltipSide,
): CSSProperties {
  const pos = clampTooltipPosition(anchorRect, side, tipWidth, tipHeight);
  return {
    position: 'fixed',
    top: pos.top,
    left: pos.left,
  };
}

let hoverMediaQuery: MediaQueryList | null = null;
let cachedPrefersHover = true;

function getPrefersHover(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  if (!hoverMediaQuery) {
    hoverMediaQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
    cachedPrefersHover = hoverMediaQuery.matches;
    hoverMediaQuery.addEventListener?.('change', (event) => {
      cachedPrefersHover = event.matches;
    });
  }
  return cachedPrefersHover;
}

function TooltipOverlay({
  anchorRef,
  side,
  content,
  onClose,
}: {
  anchorRef: React.RefObject<HTMLElement | null>;
  side: TooltipSide;
  content: ReactNode;
  onClose: () => void;
}) {
  const tipId = useId();
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [style, setStyle] = useState<CSSProperties>(() => {
    const el = anchorRef.current;
    return el ? getTooltipStyle(el.getBoundingClientRect(), side) : { position: 'fixed', top: 0, left: 0 };
  });

  const updatePosition = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const anchorRect = el.getBoundingClientRect();
    const tipEl = tipRef.current;
    if (tipEl) {
      const tipRect = tipEl.getBoundingClientRect();
      setStyle(getClampedTooltipStyle(anchorRect, tipRect.width, tipRect.height, side));
      return;
    }
    setStyle(getTooltipStyle(anchorRect, side));
  }, [anchorRef, side]);

  useLayoutEffect(() => {
    updatePosition();
  }, [content, updatePosition]);

  useEffect(() => {
    const el = anchorRef.current;
    if (el) el.setAttribute('aria-describedby', tipId);
    const handleResize = () => updatePosition();
    const dismiss = (event: Event) => {
      const anchor = anchorRef.current;
      if (anchor && event.target instanceof Node && anchor.contains(event.target)) return;
      onClose();
    };
    const dismissOnScroll = () => onClose();

    window.addEventListener('resize', handleResize);
    document.addEventListener('touchstart', dismiss, { passive: true, capture: true });
    document.addEventListener('pointerdown', dismiss, { capture: true });
    document.addEventListener('scroll', dismissOnScroll, { passive: true, capture: true });
    return () => {
      if (el && el.getAttribute('aria-describedby') === tipId) {
        el.removeAttribute('aria-describedby');
      }
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('touchstart', dismiss, true);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('scroll', dismissOnScroll, true);
    };
  }, [anchorRef, onClose, tipId, updatePosition]);

  return createPortal(
    <div
      ref={tipRef}
      id={tipId}
      role="tooltip"
      style={style}
      className="om-glass-popover pointer-events-none z-[220] max-w-[min(220px,calc(100vw-24px))] rounded-lg border px-2.5 py-1 text-[11px] leading-4 text-white/92"
    >
      {content}
    </div>,
    document.body,
  );
}

export default function Tooltip({
  content,
  side = 'top',
  delay = 450,
  disabled = false,
  shouldShow,
  tapToShow = false,
  children,
}: TooltipProps) {
  const anchorRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const interactionRef = useRef(false);
  const shouldShowRef = useRef(shouldShow);
  shouldShowRef.current = shouldShow;
  const [open, setOpen] = useState(false);

  const enabled = !disabled && hasTooltipContent(content);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const setAnchorRef = useCallback((node: HTMLElement | null) => {
    anchorRef.current = node;
  }, []);

  const hide = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    interactionRef.current = false;
    setOpen((prev) => (prev ? false : prev));
  }, []);

  const hideRef = useRef(hide);
  hideRef.current = hide;

  const stableClose = useCallback(() => {
    hideRef.current();
  }, []);

  const openTip = useCallback(() => {
    claimActiveTooltip(stableClose);
    setOpen(true);
  }, [stableClose]);

  const show = useCallback((immediate = false) => {
    if (!enabled) return;
    const anchor = anchorRef.current;
    if (!anchor || !anchor.isConnected) return;
    clearTimeout(timerRef.current);
    interactionRef.current = true;
    if (immediate) {
      if (shouldShowRef.current && !shouldShowRef.current(anchor)) return;
      openTip();
      return;
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = undefined;
      if (!enabledRef.current || !interactionRef.current) return;
      const currentAnchor = anchorRef.current;
      if (!currentAnchor || !currentAnchor.isConnected) return;
      if (shouldShowRef.current && !shouldShowRef.current(currentAnchor)) return;
      openTip();
    }, delay);
  }, [delay, enabled, openTip]);

  useEffect(() => {
    if (!open) releaseActiveTooltip(stableClose);
  }, [open, stableClose]);

  useEffect(() => {
    if (!enabled) hide();
  }, [enabled, hide]);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    interactionRef.current = false;
    releaseActiveTooltip(stableClose);
  }, [stableClose]);

  if (!isValidElement(children)) return children;

  const child = children as ReactElement<Record<string, unknown>>;
  const childRef = (child as { ref?: React.Ref<HTMLElement> }).ref;

  const wrapped = cloneElement(child, {
    ref: childRef ? mergeRefs<HTMLElement>(setAnchorRef, childRef) : setAnchorRef,
    onMouseEnter: (event: MouseEvent<HTMLElement>) => {
      (child.props.onMouseEnter as ((e: MouseEvent<HTMLElement>) => void) | undefined)?.(event);
      if (getPrefersHover()) show();
    },
    onMouseLeave: (event: MouseEvent<HTMLElement>) => {
      (child.props.onMouseLeave as ((e: MouseEvent<HTMLElement>) => void) | undefined)?.(event);
      if (getPrefersHover()) hide();
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      (child.props.onFocus as ((e: FocusEvent<HTMLElement>) => void) | undefined)?.(event);
      if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) {
        show();
      }
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      (child.props.onBlur as ((e: FocusEvent<HTMLElement>) => void) | undefined)?.(event);
      hide();
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      (child.props.onClick as ((e: MouseEvent<HTMLElement>) => void) | undefined)?.(event);
      if (tapToShow && !getPrefersHover() && enabled) {
        if (open) hide();
        else show(true);
      }
    },
    title: undefined,
  });

  return (
    <>
      {wrapped}
      {open && enabled && (
        <TooltipOverlay
          anchorRef={anchorRef}
          side={side}
          content={content}
          onClose={hide}
        />
      )}
    </>
  );
}
