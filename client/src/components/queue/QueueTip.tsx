import { memo, type ReactNode } from 'react';

interface Props {
  content: string;
  children: ReactNode;
}

const WRAP_STYLE = { display: 'inline-flex', verticalAlign: 'middle' } as const;

/**
 * 队列区极轻量悬浮提示：由全局委托单例展示统一液态玻璃 Tooltip，
 * 零 Hook / 零 Effect / 零局部 Portal，保障 500 首队列高速滚动 0 挂载抖动。
 */
function QueueTip({ content, children }: Props) {
  const tip = content.trim();
  if (!tip) return <>{children}</>;
  return (
    <span data-qtip={tip} style={WRAP_STYLE}>
      {children}
    </span>
  );
}

export default memo(QueueTip);
