import { createElement, memo, type ElementType } from 'react';
import type { TooltipSide } from './Tooltip';

interface Props {
  text: string;
  className?: string;
  as?: ElementType;
  side?: TooltipSide;
}

/**
 * 截断文本极轻量提示：复用全局委托液态玻璃 Tooltip（悬停/触屏点击时按需检测截断），
 * 零 Hook / 零 Effect / 零 cloneElement，杜绝列表滚动时批量挂载 Tooltip 状态机。
 */
function TruncateTip({
  text,
  className,
  as: Tag = 'span',
  side = 'bottom',
}: Props) {
  return createElement(
    Tag,
    {
      className,
      'data-trunc-tip': text || undefined,
      'data-trunc-side': side,
    },
    text,
  );
}

export default memo(TruncateTip);
