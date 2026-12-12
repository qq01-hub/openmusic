import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, FolderHeart, Loader2 } from 'lucide-react';

export interface FavoriteCategoryOption {
  value: string;
  label: string;
}

export function getFavoriteCategoryOptions(categories: string[], currentCategory = ''): FavoriteCategoryOption[] {
  const values = [currentCategory, ...categories].filter(Boolean);
  const unique = [...new Set(values)];
  return [
    { value: '', label: '未分类' },
    ...unique.map((category) => ({ value: category, label: category })),
  ];
}

interface PopoverPosition {
  left: number;
  top: number;
  width?: number;
  minWidth: number;
}

export function computeFavoriteCategoryMenuPosition(
  rect: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>,
  optionsCount: number,
  viewport: { width: number; height: number },
  opts?: { align?: 'left' | 'right'; minWidth?: number; extraHeight?: number },
): PopoverPosition {
  const minWidth = Math.max(rect.width, opts?.minWidth ?? 148);
  const estimatedHeight = Math.min(optionsCount * 34 + (opts?.extraHeight ?? 12), 288);
  const gap = 6;
  const pad = 8;
  const preferredLeft = opts?.align === 'right' ? rect.right - minWidth : rect.left;
  const left = Math.max(pad, Math.min(preferredLeft, Math.max(pad, viewport.width - minWidth - pad)));
  const fitsBelow = rect.bottom + gap + estimatedHeight <= viewport.height - pad;
  const top = fitsBelow
    ? rect.bottom + gap
    : Math.max(pad, rect.top - estimatedHeight - gap);
  return { left, top, minWidth };
}

interface FavoriteCategoryPopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  value: string;
  categories: string[];
  songName: string;
  /** 当前歌曲是否已在收藏夹中；未收藏时不高亮默认分类，便于直观点击加入 */
  isFavorited?: boolean;
  disabled?: boolean;
  onSelect: (category: string) => void;
  onClose: () => void;
}

/**
 * 队列双击收藏专用直出式液态玻璃分类弹层：
 * 直接锚定在收藏爱心按钮上 via Portal 渲染，消除中间纯黑触发框、避免卡片裁切与滞留。
 */
export const FavoriteCategoryPopover = memo(function FavoriteCategoryPopover({
  open,
  anchorRef,
  value,
  categories,
  songName,
  isFavorited = false,
  disabled = false,
  onSelect,
  onClose,
}: FavoriteCategoryPopoverProps) {
  const [menuStyle, setMenuStyle] = useState<PopoverPosition | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const options = useMemo(
    () => getFavoriteCategoryOptions(categories, isFavorited ? value : ''),
    [categories, isFavorited, value],
  );
  const hasCustomCategories = options.length > 1;
  const extraHeight = hasCustomCategories ? 42 : 70;

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      onClose();
      return;
    }
    setMenuStyle(
      computeFavoriteCategoryMenuPosition(
        rect,
        options.length,
        { width: window.innerWidth || 1200, height: window.innerHeight || 800 },
        { align: 'right', minWidth: 168, extraHeight },
      ),
    );
  }, [anchorRef, extraHeight, onClose, options.length]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return;
    }
    updatePosition();
    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, updatePosition, onClose]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchorRef, onClose]);

  if (!open || !menuStyle) return null;

  return createPortal(
    <div
      ref={menuRef}
      id={listboxId}
      role="listbox"
      aria-label={`为 ${songName} 选择收藏分类`}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className="om-glass-popover fixed z-[140] w-[176px] overflow-hidden rounded-2xl border p-1.5"
      style={{ left: menuStyle.left, top: menuStyle.top, minWidth: menuStyle.minWidth }}
    >
      <div className="mb-1 flex items-center justify-between gap-1.5 border-b border-white/[0.08] px-2 pb-1.5 pt-0.5">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-white/65">
          <FolderHeart className="h-3.5 w-3.5 flex-shrink-0 text-rose-300/85" />
          <span className="truncate">{isFavorited ? '切换收藏分类' : '收藏到分类'}</span>
        </span>
        {disabled && <Loader2 className="h-3 w-3 flex-shrink-0 animate-spin text-white/55" />}
      </div>

      <div className="max-h-[210px] space-y-0.5 overflow-y-auto">
        {options.map((option) => {
          const selected = isFavorited && value === option.value;
          return (
            <button
              key={option.value || 'uncategorized'}
              type="button"
              role="option"
              disabled={disabled}
              aria-selected={selected}
              onClick={() => onSelect(option.value)}
              className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors disabled:opacity-50 ${
                selected
                  ? 'bg-netease-red/18 font-medium text-rose-200'
                  : 'text-white/85 hover:bg-white/[0.11] hover:text-white'
              }`}
            >
              <Check className={`h-3.5 w-3.5 flex-shrink-0 ${selected ? 'text-rose-300 opacity-100' : 'opacity-0'}`} />
              <span className="truncate">{option.label}</span>
            </button>
          );
        })}
      </div>

      {!hasCustomCategories && (
        <p className="mt-1 border-t border-white/[0.07] px-2 pt-1.5 pb-0.5 text-[10px] leading-relaxed text-white/45">
          可在「我的收藏」中新建自定义分类
        </p>
      )}
    </div>,
    document.body,
  );
});

interface Props {
  value: string;
  categories: string[];
  songName: string;
  disabled?: boolean;
  openOnMount?: boolean;
  onChange: (category: string) => void;
}

function FavoriteCategorySelect({
  value,
  categories,
  songName,
  disabled = false,
  openOnMount = false,
  onChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<PopoverPosition | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const options = useMemo(() => getFavoriteCategoryOptions(categories, value), [categories, value]);
  const selectedLabel = options.find((option) => option.value === value)?.label ?? '未分类';

  useEffect(() => {
    if (openOnMount) setOpen(true);
  }, [openOnMount]);

  const updateMenuPosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    setMenuStyle(
      computeFavoriteCategoryMenuPosition(
        button.getBoundingClientRect(),
        options.length,
        { width: window.innerWidth || 1200, height: window.innerHeight || 800 },
        { align: 'left', minWidth: 136, extraHeight: 12 },
      ),
    );
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const menu = open && menuStyle && createPortal(
    <div
      ref={menuRef}
      id={listboxId}
      role="listbox"
      aria-label={`为 ${songName} 选择收藏分类`}
      className="om-glass-popover fixed z-[130] overflow-hidden rounded-2xl border"
      style={{ left: menuStyle.left, top: menuStyle.top, minWidth: menuStyle.minWidth }}
    >
      <div className="max-h-[280px] space-y-0.5 overflow-y-auto p-1.5">
      {options.map((option) => (
        <button
          key={option.value || 'uncategorized'}
          type="button"
          role="option"
          aria-selected={value === option.value}
          onClick={() => {
            onChange(option.value);
            setOpen(false);
          }}
          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors duration-100 ${
            value === option.value
              ? 'bg-netease-red/18 font-medium text-rose-200'
              : 'text-white/85 hover:bg-white/[0.11] hover:text-white'
          }`}
        >
          <Check className={`h-3.5 w-3.5 flex-shrink-0 ${value === option.value ? 'text-rose-300 opacity-100' : 'opacity-0'}`} />
          <span className="truncate">{option.label}</span>
        </button>
      ))}
      </div>
    </div>,
    document.body,
  );

  return (
    <div ref={rootRef} className="relative max-w-[5.25rem] sm:max-w-[7.25rem]">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-label={`为 ${songName} 选择收藏分类`}
        className="flex w-full items-center justify-between gap-1 rounded-lg border border-white/[0.13] bg-white/[0.07] px-2 py-1 text-left text-[11px] text-white/80 transition-colors hover:border-white/[0.24] hover:bg-white/[0.12] hover:text-white focus:border-netease-red/60 focus:outline-none disabled:opacity-50"
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown className={`h-3 w-3 flex-shrink-0 text-white/55 transition-transform sm:h-3.5 sm:w-3.5 ${open ? 'rotate-180 text-white/85' : ''}`} />
      </button>
      {menu}
    </div>
  );
}

export default memo(FavoriteCategorySelect);
