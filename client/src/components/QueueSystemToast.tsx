import { useEffect, useState } from 'react';
import { Heart, Loader2, Sparkles, ThumbsUp } from 'lucide-react';
import { useChatSystemToastStore, type SystemToastTone } from '../stores/chatSystemToastStore';
import { useRoomStore } from '../stores/roomStore';
import QueueTip from './queue/QueueTip';

const VISIBLE_MS = 2800;
const FADE_MS = 320;

function ToneIcon({ tone }: { tone: SystemToastTone }) {
  if (tone === 'like') return <ThumbsUp className="h-3 w-3 flex-shrink-0 text-white/70" />;
  if (tone === 'favorite' || tone === 'coincidence') return <Heart className="h-3 w-3 flex-shrink-0 fill-current text-netease-red" />;
  if (tone === 'blend') return <Sparkles className="h-3 w-3 flex-shrink-0 text-white/70" />;
  return null;
}

export function UpcomingSongNotice() {
  const next = useRoomStore((s) => s.room?.upcomingSong);
  const playMode = useRoomStore((s) => s.room?.playMode);

  if (playMode !== 'user-round-robin' || !next) return null;

  const details = `${next.name} · ${next.artist} · 点歌人：${next.requestedBy}`;
  return (
    <div className="min-w-0 flex-1 border-l border-white/15 pl-2.5 text-xs leading-5 [&>span]:min-w-0 [&>span]:max-w-full">
      <QueueTip content={`下一首：${details}`}>
        <span className="flex min-w-0 items-baseline gap-1.5" role="status" aria-live="polite">
          <span className="shrink-0 text-netease-muted">下一首</span>
          <span className="truncate font-medium text-white/85">{details}</span>
        </span>
      </QueueTip>
    </div>
  );
}

/** 队列操作提示与重连状态，居中覆盖在播放队列标题栏 */
export default function QueueSystemToast() {
  const text = useChatSystemToastStore((s) => s.text);
  const tone = useChatSystemToastStore((s) => s.tone);
  const seq = useChatSystemToastStore((s) => s.seq);
  const clear = useChatSystemToastStore((s) => s.clear);
  const isReconnecting = useRoomStore((s) => s.isReconnecting);
  const [phase, setPhase] = useState<'hidden' | 'visible' | 'exit'>('hidden');

  useEffect(() => {
    if (!text) {
      setPhase('hidden');
      return;
    }

    setPhase('visible');
    const exitTimer = window.setTimeout(() => setPhase('exit'), VISIBLE_MS);
    const clearTimer = window.setTimeout(() => clear(), VISIBLE_MS + FADE_MS);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(clearTimer);
    };
  }, [text, seq, clear]);

  const showOperation = Boolean(text && phase !== 'hidden');

  return (
    <>
      {isReconnecting ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-3">
          <p
            className="om-glass-popover flex max-w-full items-center gap-1.5 truncate rounded-full border px-3 py-1 text-center text-[11px] leading-4 text-white"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="h-3 w-3 flex-shrink-0 animate-spin text-white/70" />
            <span className="truncate">连接已断开，正在自动重新加入房间…</span>
          </p>
        </div>
      ) : showOperation ? (
        <div
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-3"
        >
          <p
            key={seq}
            className={`om-glass-popover inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-3 py-1 text-center text-[11px] leading-4 text-white/90 ${
              phase === 'exit' ? 'om-toast-exit' : ''
            }`}
            role="status"
            aria-live="polite"
          >
            <span className="om-check-morph-in flex-shrink-0">
              <ToneIcon tone={tone} />
            </span>
            <span className="truncate">{text}</span>
          </p>
        </div>
      ) : null}
    </>
  );
}
