import { memo, useEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import { Heart, Loader2 } from 'lucide-react';
import type { Song } from '../types';
import { useFavorites } from '../hooks/useFavorites';
import { usePureModeStore } from '../stores/pureModeStore';
import Tooltip from './Tooltip';
import QueueTip from './queue/QueueTip';

const FAV_SPARKS: ReadonlyArray<{ deg: number; dist: number; color: string }> = [
  { deg: 0, dist: -13, color: '#fb7185' },
  { deg: 58, dist: -12, color: '#fda4af' },
  { deg: 122, dist: -14, color: '#ff4d55' },
  { deg: 180, dist: -12, color: '#fecdd3' },
  { deg: 238, dist: -13, color: '#fb7185' },
  { deg: 302, dist: -14, color: '#ff6b75' },
];

interface Props {
  song: Song | null;
  className?: string;
  iconClassName?: string;
  titlePrefix?: string;
  /** 列表项中悬停时才显示 */
  showOnHover?: boolean;
  /** 由父级传入时可避免列表行重复订阅收藏状态 */
  favorited?: boolean;
  /** 由父级传入时可完全跳过内部 useFavorites / useSocket 订阅，大幅降低虚拟列表行挂载开销 */
  onToggle?: (song: Song) => Promise<{ success: boolean; error?: string }>;
  /** 队列区域使用 QueueTip */
  useQueueTip?: boolean;
  /** 双击时执行分类收藏，提供后会延迟单击以区分双击 */
  onDoubleClick?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onToggleResult?: (favorited: boolean) => void;
  buttonRef?: Ref<HTMLButtonElement>;
  pulseSeq?: number;
}

interface ViewProps extends Omit<Props, 'favorited' | 'onToggle'> {
  favorited: boolean;
  onToggle: (song: Song) => Promise<{ success: boolean; error?: string }>;
}

const FavoriteButtonView = memo(function FavoriteButtonView({
  song,
  className = 'w-8 h-8 text-netease-muted hover:text-rose-300',
  iconClassName = 'w-4 h-4',
  titlePrefix = '',
  showOnHover = false,
  favorited,
  onToggle,
  useQueueTip = false,
  onDoubleClick,
  onToggleResult,
  buttonRef,
  pulseSeq,
}: ViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [burst, setBurst] = useState<{ seq: number; kind: 'add' | 'remove' } | null>(null);
  const clickTimer = useRef<number | null>(null);
  const burstTimer = useRef<number | null>(null);
  const burstSeqRef = useRef(0);

  const handleToggle = async (event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (!song || loading) return;
    setLoading(true);
    setError('');
    const nextFavorited = !favorited;
    const res = await onToggle(song);
    setLoading(false);
    if (res.success) {
      onToggleResult?.(nextFavorited);
      if (!usePureModeStore.getState().enabled) {
        const seq = ++burstSeqRef.current;
        setBurst({ seq, kind: nextFavorited ? 'add' : 'remove' });
        if (burstTimer.current !== null) window.clearTimeout(burstTimer.current);
        burstTimer.current = window.setTimeout(() => {
          burstTimer.current = null;
          setBurst((cur) => (cur?.seq === seq ? null : cur));
        }, nextFavorited ? 560 : 280);
      }
    }
    if (!res.success) {
      setError(res.error || '收藏失败');
    }
  };

  useEffect(() => () => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    if (burstTimer.current !== null) window.clearTimeout(burstTimer.current);
  }, []);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!onDoubleClick) {
      void handleToggle(event);
      return;
    }
    event.stopPropagation();
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      void handleToggle(event);
    }, 220);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!onDoubleClick) return;
    event.preventDefault();
    event.stopPropagation();
    if (clickTimer.current !== null) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    onDoubleClick(event);
  };

  const hoverClass = showOnHover && !favorited
    ? 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
    : '';

  const tip = error || `${titlePrefix}${favorited ? '取消收藏' : '收藏'}${onDoubleClick ? '（双击选分类）' : ''}`;
  const TipWrapper = useQueueTip ? QueueTip : Tooltip;
  const heartIcon = <Heart className={`om-ico om-ico--heart ${iconClassName} ${favorited ? 'fill-current text-rose-400' : ''}`} />;
  const showSparks = burst?.kind === 'add';
  const heartAnimKey = pulseSeq !== undefined
    ? `p-${pulseSeq}`
    : burst
      ? `${burst.kind}-${burst.seq}`
      : undefined;
  const heartAnimClass = pulseSeq !== undefined || burst?.kind === 'add'
    ? 'om-queue-like-icon'
    : burst?.kind === 'remove'
      ? 'om-fav-unheart'
      : '';

  return (
    <TipWrapper content={tip}>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        disabled={!song || loading}
        className={`om-press om-ico-btn relative flex flex-shrink-0 items-center justify-center overflow-visible rounded-full disabled:opacity-50 ${hoverClass} ${className} ${favorited ? '!text-rose-400' : ''}`}
        aria-label={favorited ? '取消收藏' : '收藏'}
      >
        {showSparks && (
          <span key={`burst-${burst.seq}`} className="pointer-events-none absolute inset-0" aria-hidden="true">
            <span className="om-fav-ring" />
            {FAV_SPARKS.map((spark) => (
              <span
                key={spark.deg}
                className="om-fav-spark"
                style={{
                  '--fav-deg': `${spark.deg}deg`,
                  '--fav-dist': `${spark.dist}px`,
                  '--fav-color': spark.color,
                } as CSSProperties}
              />
            ))}
          </span>
        )}
        {heartAnimKey !== undefined ? (
          <span key={heartAnimKey} className={`${heartAnimClass} relative inline-flex items-center justify-center`}>
            {heartIcon}
          </span>
        ) : loading ? (
          <Loader2 className={`${iconClassName} animate-spin`} />
        ) : heartIcon}
      </button>
    </TipWrapper>
  );
});

function ConnectedFavoriteButton(props: Props) {
  const { isFavorite, toggleFavorite } = useFavorites();
  const favorited = props.favorited ?? isFavorite(props.song);
  return (
    <FavoriteButtonView
      {...props}
      favorited={favorited}
      onToggle={props.onToggle ?? toggleFavorite}
    />
  );
}

export default memo(function FavoriteButton(props: Props) {
  if (props.favorited !== undefined && props.onToggle !== undefined) {
    return (
      <FavoriteButtonView
        {...props}
        favorited={props.favorited}
        onToggle={props.onToggle}
      />
    );
  }
  return <ConnectedFavoriteButton {...props} />;
});
