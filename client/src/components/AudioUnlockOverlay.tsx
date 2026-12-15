import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Volume2 } from 'lucide-react';
import { useAudioStore } from '../stores/audioStore';
import { useRoomStore } from '../stores/roomStore';
import {
  ensureIosPlaybackAudioSession,
  isWeChatBrowser,
  markAudioSessionUnlocked,
  shouldShowUnlockOverlay,
} from '../lib/audioUnlock';
import { primeBackgroundAudioBridge } from '../lib/backgroundAudioBridge';

interface Props {
  tvMode?: boolean;
}

export default function AudioUnlockOverlay({ tvMode = false }: Props) {
  const needsAudioUnlock = useAudioStore((s) => s.needsAudioUnlock);
  const retryPlayback = useAudioStore((s) => s.retryPlayback);
  const hasCurrentTrack = useRoomStore((s) => Boolean(s.room?.current));
  const handlingRef = useRef(false);
  const unlockTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
  }, []);

  if (!needsAudioUnlock || !hasCurrentTrack || !shouldShowUnlockOverlay()) return null;

  const handleUnlock = () => {
    if (handlingRef.current) return;
    handlingRef.current = true;
    ensureIosPlaybackAudioSession();
    markAudioSessionUnlocked();
    useAudioStore.getState().setNeedsAudioUnlock(false);
    if (retryPlayback) {
      void retryPlayback(true);
    } else {
      void primeBackgroundAudioBridge();
    }
    if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = window.setTimeout(() => {
      unlockTimerRef.current = null;
      handlingRef.current = false;
    }, 400);
  };

  const handlePointerUnlock = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    handleUnlock();
  };

  const hint = tvMode
    ? '浏览器限制自动播放，按遥控器任意键开启'
    : isWeChatBrowser()
      ? '微信内需点击授权后才能播放'
      : '浏览器限制自动播放，点击屏幕开启声音';

  // Android Chromium User Activation v2 下 touchstart 不属于有效媒体激活手势，且 preventDefault 会吞掉 click；
  // 统一使用 click + touch-manipulation，既消除 300ms 延迟又保证移动端/桌面端均稳定授予媒体播放权限。
  return createPortal(
    <button
      type="button"
      onClick={handlePointerUnlock}
      className="group room-feature-scrim fixed inset-0 z-[9999] flex items-center justify-center touch-manipulation cursor-pointer"
      style={{ WebkitTapHighlightColor: 'transparent' }}
      aria-label="开启声音"
    >
      <div className="room-modal-panel room-feature-dialog animate-fade-in flex flex-col items-center gap-3 px-6 py-5 rounded-2xl border border-netease-border/60 shadow-2xl pointer-events-none select-none transition-transform duration-300 group-hover:scale-[1.03] group-active:scale-[0.97]">
        <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-netease-red/20">
          <span className="om-unlock-wave" aria-hidden="true" />
          <span className="om-unlock-wave om-unlock-wave--delay" aria-hidden="true" />
          <Volume2 className="relative w-7 h-7 text-netease-red transition-transform duration-300 group-hover:scale-110" />
        </div>
        <p className="text-base font-medium text-white">
          {tvMode ? '按任意键开启声音' : '点击开启声音'}
        </p>
        <p className="text-xs text-netease-muted text-center max-w-[16rem]">{hint}</p>
      </div>
    </button>,
    document.body,
  );
}
