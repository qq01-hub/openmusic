import { memo, useState, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useMusicSuggestions } from '../hooks/useMusicSuggestions';
import { History, Loader2, Search, X } from 'lucide-react';
import { getMusicSuggestionSourceLabel } from '../lib/suggestionLabels';
import { buildSuggestionSearchText, preserveSearchFocusOnSuggestionPointerDown } from '../lib/suggestionInteraction';
import { shouldRequestMusicSuggestions } from '../lib/suggestionFocus';
import { detectSongLink } from '../lib/songLink';

interface MusicSuggestion {
  name: string;
  artist: string;
  source: string; // 单个优先平台
}

export type SelectedMusicSuggestion = Pick<MusicSuggestion, 'name' | 'artist'>;

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSearch: (keyword?: string, suggestion?: SelectedMusicSuggestion) => void;
  placeholder?: string;
  searching?: boolean;
  suggestionsEnabled?: boolean;
  searchHistory?: string[];
  clearable?: boolean;
  className?: string;
}

let nextOwnerId = 1;
let activeOwnerId: number | null = null;
const ownerListeners = new Set<() => void>();

function claimSuggestionOwner(ownerId: number) {
  if (activeOwnerId === ownerId) return;
  activeOwnerId = ownerId;
  ownerListeners.forEach((listener) => listener());
}

function SearchInputWithSuggestions({
  value,
  onChange,
  onSearch,
  placeholder = '搜索歌曲、歌手...',
  searching = false,
  suggestionsEnabled = true,
  searchHistory = [],
  clearable = false,
  className = '',
}: Props) {
  const [inputFocused, setInputFocused] = useState(false);
  const { suggestions, loading } = useMusicSuggestions(
    value,
    shouldRequestMusicSuggestions({ enabled: suggestionsEnabled && !detectSongLink(value), focused: inputFocused, searching }),
  );
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const linkPulseTimerRef = useRef<number | null>(null);
  const linkPulseRafRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (linkPulseTimerRef.current !== null) window.clearTimeout(linkPulseTimerRef.current);
    if (linkPulseRafRef.current !== null) window.cancelAnimationFrame(linkPulseRafRef.current);
  }, []);
  const [popoverRect, setPopoverRect] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const ownerIdRef = useRef<number | null>(null);
  if (ownerIdRef.current === null) ownerIdRef.current = nextOwnerId++;
  const ownerId = ownerIdRef.current;
  const [isActiveOwner, setIsActiveOwner] = useState(() => activeOwnerId === ownerId);

  useEffect(() => {
    const listener = () => setIsActiveOwner(activeOwnerId === ownerId);
    ownerListeners.add(listener);
    return () => {
      ownerListeners.delete(listener);
      if (activeOwnerId === ownerId) activeOwnerId = null;
    };
  }, [ownerId]);

  // 点击外部关闭建议框；点击当前输入框或浮层内时抢占联想层所有权
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inWrapper = wrapperRef.current?.contains(target) ?? false;
      const inPopover = popoverRef.current?.contains(target) ?? false;
      if (!inWrapper && !inPopover) {
        setShowSuggestions(false);
        setShowHistory(false);
      } else {
        claimSuggestionOwner(ownerId);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [ownerId]);

  const showHistoryDropdown = isActiveOwner && showHistory && !value.trim() && searchHistory.length > 0;
  const showSuggestionsDropdown = isActiveOwner && showSuggestions && suggestions.length > 0;
  const isDropdownOpen = showHistoryDropdown || showSuggestionsDropdown;

  // 通过 Portal 渲染到 body，避开 .om-command-bar 的 isolation: isolate 层叠上下文与 Backdrop Root 裁切/模糊阻断
  useLayoutEffect(() => {
    if (!isDropdownOpen || typeof window === 'undefined') {
      setPopoverRect(null);
      return;
    }

    const syncRect = () => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const rect = wrapper.getBoundingClientRect();
      const barRect = wrapper.closest<HTMLElement>('.om-command-bar, #search-box')?.getBoundingClientRect() ?? null;
      const anchorBottom = barRect ? barRect.bottom : rect.bottom;
      const anchorTop = barRect ? barRect.top : rect.top;
      if (rect.width < 1 || anchorBottom < 0 || anchorTop > window.innerHeight) {
        setPopoverRect(null);
        return;
      }
      const useFullBar = Boolean(barRect && rect.width < 220);
      const rawLeft = useFullBar && barRect ? barRect.left : rect.left;
      const rawWidth = useFullBar && barRect ? barRect.width : rect.width;
      const width = Math.max(180, Math.min(rawWidth, window.innerWidth - 16));
      const left = Math.max(8, Math.min(rawLeft, window.innerWidth - width - 8));
      const top = Math.round(anchorBottom + 8);
      const maxHeight = Math.max(140, Math.min(320, Math.floor(window.innerHeight - top - 16)));
      setPopoverRect((prev) => {
        if (
          prev &&
          Math.abs(prev.top - top) < 0.5 &&
          Math.abs(prev.left - left) < 0.5 &&
          Math.abs(prev.width - width) < 0.5 &&
          Math.abs(prev.maxHeight - maxHeight) < 1
        ) {
          return prev;
        }
        return { top, left, width, maxHeight };
      });
    };

    syncRect();
    window.addEventListener('resize', syncRect, { passive: true });
    window.addEventListener('scroll', syncRect, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', syncRect);
      window.removeEventListener('scroll', syncRect, true);
    };
  }, [isDropdownOpen]);

  // 输入时显示建议
  useEffect(() => {
    if (inputFocused && value.trim() && suggestions.length > 0) {
      setShowSuggestions(true);
      setShowHistory(false);
      setSelectedIndex(-1);
    } else {
      setShowSuggestions(false);
      if (!value.trim()) setShowHistory(inputFocused && searchHistory.length > 0);
    }
  }, [inputFocused, value, suggestions, searchHistory.length]);

  const handleHistoryClick = (keyword: string) => {
    claimSuggestionOwner(ownerId);
    onChange(keyword);
    setShowHistory(false);
    setSelectedIndex(-1);
    onSearch(keyword);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (isActiveOwner && showHistory && !value.trim() && searchHistory.length > 0) {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setSelectedIndex((prev) => Math.min(prev + 1, searchHistory.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(prev - 1, -1));
          break;
        case 'Enter':
          e.preventDefault();
          if (selectedIndex >= 0 && selectedIndex < searchHistory.length) {
            handleHistoryClick(searchHistory[selectedIndex]);
          }
          break;
        case 'Escape':
          setShowHistory(false);
          setSelectedIndex(-1);
          break;
      }
      return;
    }
    if (!showSuggestions || suggestions.length === 0) {
      if (e.key === 'Enter') {
        onSearch(value.trim());
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : prev));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : -1));
        break;
      case 'Enter':
        e.preventDefault();
        if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
          const selected = suggestions[selectedIndex];
          const nextValue = buildSuggestionSearchText(selected);
          onChange(nextValue);
          setShowSuggestions(false);
          onSearch(nextValue, selected);
        } else {
          onSearch(value.trim());
        }
        break;
      case 'Escape':
        setShowSuggestions(false);
        break;
    }
  };

  const handleSuggestionClick = (suggestion: MusicSuggestion) => {
    claimSuggestionOwner(ownerId);
    const nextValue = buildSuggestionSearchText(suggestion);
    onChange(nextValue);
    setShowSuggestions(false);
    inputRef.current?.focus();
    onSearch(nextValue, suggestion);
  };

  return (
    <div ref={wrapperRef} className="relative w-full">
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => {
          claimSuggestionOwner(ownerId);
          setSelectedIndex(-1);
          onChange(e.target.value);
        }}
        onKeyDown={handleKeyDown}
        onPaste={(event) => {
          const link = detectSongLink(event.clipboardData.getData('text'));
          if (!link) return;
          event.preventDefault();
          setShowSuggestions(false);
          setShowHistory(false);
          setSelectedIndex(-1);
          const bar = wrapperRef.current?.closest<HTMLElement>('.om-command-bar');
          if (bar) {
            bar.classList.remove('om-command-bar--link-pulse');
            if (linkPulseRafRef.current !== null) window.cancelAnimationFrame(linkPulseRafRef.current);
            if (linkPulseTimerRef.current !== null) window.clearTimeout(linkPulseTimerRef.current);
            linkPulseRafRef.current = window.requestAnimationFrame(() => {
              linkPulseRafRef.current = null;
              bar.classList.add('om-command-bar--link-pulse');
              linkPulseTimerRef.current = window.setTimeout(() => {
                linkPulseTimerRef.current = null;
                bar.classList.remove('om-command-bar--link-pulse');
              }, 640);
            });
          }
          onChange(link);
          onSearch(link);
        }}
        onFocus={() => {
          setInputFocused(true);
          setSelectedIndex(-1);
          claimSuggestionOwner(ownerId);
          if (inputFocused && value.trim() && suggestions.length > 0) {
            setShowSuggestions(true);
            setShowHistory(false);
          } else if (!value.trim() && searchHistory.length > 0) {
            setShowHistory(true);
          }
        }}
        onBlur={() => {
          setInputFocused(false);
          setShowSuggestions(false);
          setShowHistory(false);
        }}
        placeholder={placeholder}
        className={`${className}${clearable && value ? ' pr-7' : ''}`}
      />
      {clearable && value && (
        <span className="pointer-events-none absolute inset-y-0 right-1 flex items-center">
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange('');
              setSelectedIndex(-1);
              setShowSuggestions(false);
              if (searchHistory.length > 0) setShowHistory(true);
              inputRef.current?.focus();
            }}
            aria-label="清空搜索内容"
            className="pointer-events-auto om-press om-check-morph-in flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-white/60 transition-colors hover:bg-white/20 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      {/* 搜索历史与搜索建议浮层（Portal 到 body，确保层级高于快捷胶囊/队列卡片并保留真实液态玻璃模糊） */}
      {showHistoryDropdown && popoverRect && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          style={{
            top: popoverRect.top,
            left: popoverRect.left,
            width: popoverRect.width,
            maxHeight: popoverRect.maxHeight,
          }}
          className="om-glass-popover fixed z-[74] overflow-y-auto rounded-2xl border p-1.5 shadow-2xl"
        >
          <div
            onMouseDown={(event) => event.preventDefault()}
            className="flex items-center justify-between px-3 py-1.5 text-[11px] text-white/45"
          >
            <span>搜索历史</span>
            <span className="tabular-nums">最近 {searchHistory.length} 条</span>
          </div>
          {searchHistory.map((keyword, index) => (
            <button
              key={keyword}
              type="button"
              onPointerDown={preserveSearchFocusOnSuggestionPointerDown}
              onClick={() => handleHistoryClick(keyword)}
              className={`group/sug flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-[background-color,color] ${
                index === selectedIndex ? 'bg-netease-red/16 text-white' : 'text-white/88 hover:bg-white/[0.07]'
              }`}
            >
              <History className={`h-3.5 w-3.5 flex-shrink-0 transition-colors ${index === selectedIndex ? 'text-netease-red' : 'text-white/45 group-hover/sug:text-white/80'}`} />
              <span className={`min-w-0 flex-1 truncate transition-transform duration-150 ${index === selectedIndex ? 'translate-x-0.5' : 'group-hover/sug:translate-x-0.5'}`}>{keyword}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
      {showSuggestionsDropdown && popoverRect && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          style={{
            top: popoverRect.top,
            left: popoverRect.left,
            width: popoverRect.width,
            maxHeight: popoverRect.maxHeight,
          }}
          className="om-glass-popover fixed z-[74] overflow-y-auto rounded-2xl border p-1.5 shadow-2xl"
        >
          {loading && (
            <div className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs text-white/50">
              <Loader2 className="h-3 w-3 animate-spin" />
              加载中...
            </div>
          )}
          {suggestions.map((suggestion, index) => (
            <button
              key={`${suggestion.name}-${suggestion.artist}-${index}`}
              type="button"
              onPointerDown={preserveSearchFocusOnSuggestionPointerDown}
              onClick={() => handleSuggestionClick(suggestion)}
              className={`group/sug flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition-[background-color,color] ${
                index === selectedIndex
                  ? 'bg-netease-red/16 text-white'
                  : 'text-white/90 hover:bg-white/[0.07]'
              }`}
            >
              <Search className={`h-3.5 w-3.5 flex-shrink-0 transition-colors ${index === selectedIndex ? 'text-netease-red' : 'text-white/45 group-hover/sug:text-white/80'}`} />
              <div className={`min-w-0 flex-1 transition-transform duration-150 ${index === selectedIndex ? 'translate-x-0.5' : 'group-hover/sug:translate-x-0.5'}`}>
                <p className="truncate text-sm font-medium">{suggestion.name}</p>
                <p className="truncate text-xs text-netease-muted">{suggestion.artist}</p>
              </div>
              {getMusicSuggestionSourceLabel(suggestion.source) && (
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/55">
                  {getMusicSuggestionSourceLabel(suggestion.source)}
                </span>
              )}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

export default memo(SearchInputWithSuggestions);
