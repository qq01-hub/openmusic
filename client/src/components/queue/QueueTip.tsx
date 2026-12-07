import { memo, useState, useRef, useCallback, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { claimActiveTooltip, releaseActiveTooltip } from '../Tooltip';

interface Props {
  content: string;
  children: ReactNode;
}

const TIP_CLASS = 'om-glass-popover pointer-events-none z-[220] max-w-[min(220px,calc(100vw-24px))] rounded-md border px-2 py-1 text-[11px] leading-4 text-white/90';

function QueueTip({ content, children }: Props) {
  const [show, setShow] = useState(false);
  const posRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  const close = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    setShow(false);
  }, []);

  useEffect(() => {
    if (!show) {
      releaseActiveTooltip(close);
      return;
    }
    const dismiss = () => close();
    document.addEventListener('scroll', dismiss, { passive: true, capture: true });
    document.addEventListener('pointerdown', dismiss, { capture: true });
    return () => {
      document.removeEventListener('scroll', dismiss, true);
      document.removeEventListener('pointerdown', dismiss, true);
    };
  }, [show, close]);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    releaseActiveTooltip(close);
  }, [close]);

  const handleEnter = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || !content.trim()) return;
    clearTimeout(timerRef.current);
    posRef.current = { x: e.clientX, y: e.clientY };
    timerRef.current = setTimeout(() => {
      timerRef.current = undefined;
      claimActiveTooltip(close);
      setPos(posRef.current);
      setShow(true);
    }, 450);
  }, [close, content]);

  const handleMove = useCallback((e: React.PointerEvent) => {
    posRef.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleLeave = useCallback(() => {
    close();
  }, [close]);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const clampedX = Math.min(Math.max(pos.x, 76), Math.max(76, vw - 76));
  const clampedY = Math.max(12, pos.y - 30);

  return (
    <span
      onPointerEnter={handleEnter}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      style={{ display: 'inline-flex', verticalAlign: 'middle' }}
    >
      {children}
      {show && createPortal(
        <div
          role="tooltip"
          className={TIP_CLASS}
          style={{ position: 'fixed', left: clampedX, top: clampedY, transform: 'translateX(-50%)' }}
        >
          {content}
        </div>,
        document.body,
      )}
    </span>
  );
}

export default memo(QueueTip);
