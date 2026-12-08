import { memo, type ElementType } from 'react';
import TruncateTip from '../TruncateTip';
import type { TooltipSide } from '../Tooltip';

interface Props {
  text: string;
  className?: string;
  as?: ElementType;
  side?: TooltipSide;
}

/** 队列行内截断文本：复用统一液态玻璃 Tooltip（桌面悬停/触屏点击），杜绝原生 title 提示框 */
function QueueText({ text, className, as = 'span', side = 'top' }: Props) {
  return <TruncateTip text={text} className={className} as={as} side={side} />;
}

export default memo(QueueText);
