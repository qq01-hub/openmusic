import { useCallback, useRef, useEffect, type MouseEventHandler, type MutableRefObject, type ReactNode } from 'react';

export interface SpotlightCardProps {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
  surfaceRef?: MutableRefObject<HTMLDivElement | null>;
  isScrolling?: () => boolean;
}

/** React Bits SpotlightCard — RAF 平滑跟随的聚光卡片。 */
export default function SpotlightCard({
  children,
  className = '',
  spotlightColor = 'rgba(255, 77, 85, 0.18)',
  surfaceRef,
  isScrolling,
}: SpotlightCardProps) {
  const divRef = useRef<HTMLDivElement>(null);
  const assignRef = useCallback((node: HTMLDivElement | null) => {
    (divRef as MutableRefObject<HTMLDivElement | null>).current = node;
    if (surfaceRef) surfaceRef.current = node;
  }, [surfaceRef]);
  const spotRef = useRef<HTMLDivElement>(null);
  const borderRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const rectRef = useRef<DOMRect | null>(null);
  const posRef = useRef({ x: 0, y: 0, opacity: 0 });
  const invalidateCleanupRef = useRef<(() => void) | null>(null);

  const clearRectCache = () => {
    rectRef.current = null;
    invalidateCleanupRef.current?.();
    invalidateCleanupRef.current = null;
  };

  const ensureRectInvalidation = () => {
    if (invalidateCleanupRef.current) return;
    const invalidate = () => {
      rectRef.current = null;
    };
    window.addEventListener('scroll', invalidate, { passive: true, capture: true });
    window.addEventListener('resize', invalidate, { passive: true });
    invalidateCleanupRef.current = () => {
      window.removeEventListener('scroll', invalidate, true);
      window.removeEventListener('resize', invalidate);
    };
  };

  const paint = () => {
    const spot = spotRef.current;
    const border = borderRef.current;
    if (!spot) return;
    const { x, y, opacity } = posRef.current;
    spot.style.opacity = String(opacity);
    spot.style.background = `radial-gradient(520px circle at ${x}px ${y}px, ${spotlightColor}, transparent 55%)`;
    if (border) {
      border.style.opacity = String(opacity * 0.9);
      border.style.background = `radial-gradient(420px circle at ${x}px ${y}px, rgba(255,255,255,0.55), transparent 55%) border-box`;
    }
  };

  const handleMouseMove: MouseEventHandler<HTMLDivElement> = (e) => {
    if (!divRef.current || isScrolling?.()) return;
    ensureRectInvalidation();
    const rect = rectRef.current ?? divRef.current.getBoundingClientRect();
    rectRef.current = rect;
    posRef.current.x = e.clientX - rect.left;
    posRef.current.y = e.clientY - rect.top;
    if (posRef.current.opacity === 0) posRef.current.opacity = 1;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      paint();
    });
  };

  useEffect(() => () => {
    clearRectCache();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <div
      ref={assignRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => {
        if (isScrolling?.()) return;
        ensureRectInvalidation();
        rectRef.current = divRef.current?.getBoundingClientRect() ?? null;
        posRef.current.opacity = 1;
        paint();
      }}
      onMouseLeave={() => {
        clearRectCache();
        posRef.current.opacity = 0;
        paint();
      }}
      className={`relative border border-white/10 ${className}`.trim()}
    >
      <div
        ref={spotRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-[inherit] transition-opacity duration-500 ease-out"
        style={{ opacity: 0 }}
      />
      {/* 边框跟随高光：1px border + mask，避免 padding 圆角厚薄不均 */}
      <div
        ref={borderRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] rounded-[inherit] transition-opacity duration-500 ease-out"
        style={{
          opacity: 0,
          boxSizing: 'border-box',
          border: '1px solid transparent',
          background:
            'radial-gradient(420px circle at 50% 50%, rgba(255,255,255,0.55), transparent 55%) border-box',
          WebkitMask:
            'linear-gradient(#000 0 0) padding-box, linear-gradient(#000 0 0)',
          WebkitMaskComposite: 'xor',
          mask: 'linear-gradient(#000 0 0) padding-box, linear-gradient(#000 0 0)',
          maskComposite: 'exclude',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-8 top-0 z-[1] h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
      />
      <div className="relative z-[2]">{children}</div>
    </div>
  );
}
