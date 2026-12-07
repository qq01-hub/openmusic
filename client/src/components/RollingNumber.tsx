import { memo, useEffect, useRef, useState } from 'react';

interface Props {
  value: number;
  className?: string;
}

/** 轻量滚动数字：值变化时触发 190ms 垂直阻尼弹簧翻滚，首次挂载静止以兼容虚拟列表回收 */
const RollingNumber = memo(function RollingNumber({ value, className = '' }: Props) {
  const prevRef = useRef(value);
  const [roll, setRoll] = useState<{ seq: number; dir: 'up' | 'down' }>({ seq: 0, dir: 'up' });

  useEffect(() => {
    const prev = prevRef.current;
    if (prev === value) return;
    prevRef.current = value;
    setRoll((cur) => ({
      seq: cur.seq + 1,
      dir: value > prev ? 'up' : 'down',
    }));
  }, [value]);

  return (
    <span className={`inline-flex overflow-hidden align-baseline tabular-nums leading-none ${className}`}>
      <span
        key={roll.seq}
        className={roll.seq > 0 ? (roll.dir === 'up' ? 'om-num-roll-up' : 'om-num-roll-down') : undefined}
      >
        {value}
      </span>
    </span>
  );
});

export default RollingNumber;
