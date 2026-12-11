import { memo, useEffect, useRef, useState } from 'react';

interface Props {
  value: number;
  className?: string;
  /** 虚拟列表槽位复用时绑定实体 ID：ID 变化直接静默更新数字，不触发假翻滚 */
  resetKey?: string;
}

/** 轻量滚动数字：值变化时触发 190ms 垂直阻尼弹簧翻滚，首次挂载与槽位复用静止 */
const RollingNumber = memo(function RollingNumber({ value, className = '', resetKey }: Props) {
  const prevRef = useRef({ value, resetKey });
  const [roll, setRoll] = useState<{ seq: number; dir: 'up' | 'down' }>({ seq: 0, dir: 'up' });

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { value, resetKey };
    if (prev.resetKey !== resetKey) {
      setRoll((cur) => (cur.seq === 0 ? cur : { seq: 0, dir: 'up' }));
      return;
    }
    if (prev.value === value) return;
    setRoll((cur) => ({
      seq: cur.seq + 1,
      dir: value > prev.value ? 'up' : 'down',
    }));
  }, [value, resetKey]);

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
