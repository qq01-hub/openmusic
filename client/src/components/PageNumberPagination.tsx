import { useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, CornerDownLeft } from 'lucide-react';
import { buildPageNumbers } from '../lib/pagination';
import { useScrollToTopOnPageChange } from '../hooks/useScrollToTopOnPageChange';
import Tooltip from './Tooltip';

interface Props {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  showFirst?: boolean;
  showPrevNext?: boolean;
  className?: string;
  scrollRef?: RefObject<HTMLElement | null>;
}

export default function PageNumberPagination({
  page,
  totalPages,
  onPageChange,
  disabled = false,
  showFirst = true,
  showPrevNext = true,
  className = '',
  scrollRef,
}: Props) {
  useScrollToTopOnPageChange(page, scrollRef);

  const [jumpValue, setJumpValue] = useState('');
  const prevPageRef = useRef(page);
  const didPageChangeRef = useRef(false);
  if (prevPageRef.current !== page) {
    didPageChangeRef.current = true;
    prevPageRef.current = page;
  }

  const handleJump = () => {
    const target = parseInt(jumpValue, 10);
    if (!Number.isNaN(target) && target >= 1 && target <= totalPages && target !== page) {
      onPageChange(target);
    }
    setJumpValue('');
  };

  const handleJumpKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleJump();
  };

  if (totalPages <= 1) return null;

  const items = buildPageNumbers(page, totalPages);

  return (
    <div className={`flex flex-nowrap items-center justify-center gap-1 ${className}`}>
      {showFirst && (
        <Tooltip content="首页">
          <button
            type="button"
            disabled={disabled || page <= 1}
            onClick={() => onPageChange(1)}
            aria-label="首页"
            className="om-press-sm om-page-prev flex h-7 w-7 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}
      {showPrevNext && (
        <Tooltip content="上一页">
          <button
            type="button"
            disabled={disabled || page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="上一页"
            className="om-press-sm om-page-prev flex h-7 w-7 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}

      <div className="flex items-center gap-0.5">
        {items.map((item, index) => (
          item === 'ellipsis' ? (
            <span key={`ellipsis-${index}`} className="select-none px-1 text-xs text-white/35" aria-hidden>
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              disabled={disabled}
              onClick={() => onPageChange(item)}
              aria-current={item === page ? 'page' : undefined}
              className={`om-press-sm h-7 min-w-[1.75rem] rounded-full px-2 text-xs tabular-nums transition-colors ${
                item === page
                  ? `${didPageChangeRef.current ? 'om-pill-select-pop ' : ''}bg-netease-red font-medium text-white shadow-[0_4px_12px_rgb(var(--om-accent-rgb)/0.3)]`
                  : 'text-white/55 hover:bg-white/[0.08] hover:text-white disabled:opacity-50'
              }`}
            >
              {item}
            </button>
          )
        ))}
      </div>

      {showPrevNext && (
        <Tooltip content="下一页">
          <button
            type="button"
            disabled={disabled || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="下一页"
            className="om-press-sm om-page-next flex h-7 w-7 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      )}

      <div className="ml-1 hidden items-center gap-1 sm:flex">
        <input
          type="text"
          inputMode="numeric"
          placeholder="页码"
          aria-label="输入页码回车跳转"
          value={jumpValue}
          onChange={(e) => setJumpValue(e.target.value.replace(/\D/g, ''))}
          onKeyDown={handleJumpKeyDown}
          disabled={disabled}
          className="h-7 w-11 rounded-full bg-white/[0.055] px-2 text-center text-[11px] tabular-nums text-white placeholder:text-white/32 outline-none ring-1 ring-white/[0.08] transition-all focus:bg-white/[0.09] focus:ring-netease-red/50 disabled:opacity-30"
        />
        <Tooltip content="跳转页码">
          <button
            type="button"
            disabled={disabled || !jumpValue}
            onClick={handleJump}
            aria-label="跳转页码"
            className="om-press-sm flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-white/75 hover:bg-netease-red hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <CornerDownLeft className="h-3 w-3" />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
