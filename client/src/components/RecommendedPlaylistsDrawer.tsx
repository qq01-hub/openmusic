import { useEffect, useRef } from 'react';
import { X, Sparkles } from 'lucide-react';
import type { PlaylistSearchItem } from '../api/music/playlist';
import RecommendedPlaylistsPanel from './RecommendedPlaylistsPanel';
import { immersiveGlassModal, immersiveGlassSheetHeader } from '../lib/immersiveGlass';
import { useScrollJelly } from '../hooks/useScrollJelly';

interface Props {
  open: boolean;
  immersive?: boolean;
  onClose: () => void;
  onSelectPlaylist: (playlist: PlaylistSearchItem) => Promise<void>;
}

export default function RecommendedPlaylistsDrawer({ open, immersive = false, onClose, onSelectPlaylist }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useScrollJelly(scrollRef, {
    enabled: open,
    itemSelector: '.modal-card-grid-item',
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSelect = async (playlist: PlaylistSearchItem) => {
    await onSelectPlaylist(playlist);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 room-feature-scrim"
        onClick={onClose}
        aria-label="关闭热榜歌单"
      />
      <div
        className={`room-modal-panel om-scroll-dialog room-feature-dialog relative z-10 flex min-h-0 max-h-[min(80vh,720px)] w-full max-w-2xl flex-col overflow-hidden shadow-2xl animate-fade-in ${
          immersive
            ? immersiveGlassModal
            : 'rounded-2xl border border-white/10'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex flex-shrink-0 items-center justify-between gap-2 px-4 py-3 ${immersive ? immersiveGlassSheetHeader : 'border-b border-netease-border/40'}`}>
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles className="h-4 w-4 flex-shrink-0 text-sky-400" />
            <h2 className="text-sm font-medium text-white">热榜歌单</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="om-modal-close rounded-full p-1.5 text-netease-muted hover:bg-white/10 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div ref={scrollRef} className="room-modal-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <RecommendedPlaylistsPanel hideHeader immersive={immersive} onSelectPlaylist={handleSelect} />
        </div>
      </div>
    </div>
  );
}
