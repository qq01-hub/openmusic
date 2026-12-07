import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, AlertCircle } from 'lucide-react';

const EXIT_DURATION_MS = 210;

interface Props {
  message: string;
  type?: 'success' | 'error';
  onClose: () => void;
  duration?: number;
  offsetClassName?: string;
}

export default function Toast({
  message,
  type = 'success',
  onClose,
  duration = 3000,
  offsetClassName = 'top-[max(0.75rem,var(--om-safe-top,env(safe-area-inset-top,0px)))]',
}: Props) {
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const exitTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const onCloseRef = useRef(onClose);
  const remainingRef = useRef(duration);
  const startedAtRef = useRef(0);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const clearTimers = useCallback(() => {
    clearTimeout(timerRef.current);
    clearTimeout(exitTimerRef.current);
  }, []);

  const scheduleDismiss = useCallback((ms: number) => {
    clearTimers();
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const waitMs = reduced ? Math.max(0, ms) : Math.max(0, ms - EXIT_DURATION_MS);
    startedAtRef.current = Date.now();
    remainingRef.current = ms;
    timerRef.current = setTimeout(() => {
      if (reduced) {
        onCloseRef.current();
        return;
      }
      setExiting(true);
      exitTimerRef.current = setTimeout(() => onCloseRef.current(), EXIT_DURATION_MS);
    }, waitMs);
  }, [clearTimers]);

  useEffect(() => {
    setExiting(false);
    scheduleDismiss(duration);
    return clearTimers;
  }, [message, type, duration, scheduleDismiss, clearTimers]);

  const handlePointerEnter = () => {
    if (exiting) return;
    clearTimers();
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(400, remainingRef.current - elapsed);
  };

  const handlePointerLeave = () => {
    if (exiting) return;
    scheduleDismiss(remainingRef.current);
  };

  const isSuccess = type === 'success';

  return createPortal(
    <div
      className={`pointer-events-none fixed inset-x-0 z-[130] flex justify-center px-4 ${offsetClassName}`}
      role="status"
      aria-live="polite"
    >
      <div
        key={`${type}:${message}`}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        className={`om-glass-toast pointer-events-auto inline-flex max-w-[min(22rem,calc(100vw-2rem))] items-center gap-2 rounded-full border px-3.5 py-2 text-[13px] leading-snug text-white/95 ${
          isSuccess
            ? 'om-glass-toast-success'
            : 'om-glass-toast-error'
        } ${exiting ? 'om-toast-exit' : ''}`}
      >
        <span
          className={`inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full ${
            isSuccess
              ? 'bg-emerald-400/20 text-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.32)]'
              : 'bg-amber-400/20 text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.30)]'
          }`}
        >
          {isSuccess ? (
            <span className="om-check-morph-in">
              <Check className="h-3 w-3" strokeWidth={2.6} />
            </span>
          ) : (
            <AlertCircle className="h-3 w-3" strokeWidth={2.3} />
          )}
        </span>
        <span className="min-w-0 truncate font-medium tracking-tight">{message}</span>
      </div>
    </div>,
    document.body,
  );
}
