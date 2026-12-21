import { Fragment, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Megaphone, X } from 'lucide-react';
import { sanitizeAnnouncementImageUrl } from '../lib/siteAnnouncement';

interface Props {
  open: boolean;
  title?: string;
  text: string;
  imageUrl?: string;
  onClose: () => void;
}

/** 纯 React 安全行内加粗解析（仅支持 **text**，不涉及 innerHTML） */
function renderInlineBold(line: string): ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length === 1) return line;
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

/** 轻量公告排版：兼容纯文本，同时优雅渲染 ### 分类标题、- 列表项与 **加粗** */
function renderAnnouncementBody(text: string): ReactNode {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const hasStructuredSyntax = lines.some((l) => /^\s*(#{1,3}\s+|-\s+|\*\*)/.test(l));
  if (!hasStructuredSyntax) {
    return (
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white/90">
        {text}
      </p>
    );
  }

  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: number) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={`ul-${keyBase}`} className="space-y-2 text-[13.5px] leading-relaxed text-white/84">
        {listItems.map((item, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300/80" aria-hidden="true" />
            <span className="min-w-0 break-words">{renderInlineBold(item)}</span>
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      flushList(idx);
      blocks.push(
        <h3
          key={`h-${idx}`}
          className={`flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-300 ${blocks.length > 0 ? 'pt-3' : ''}`}
        >
          <span className="h-3 w-0.5 rounded-full bg-amber-300/90" aria-hidden="true" />
          <span>{headingMatch[1].trim()}</span>
        </h3>,
      );
      return;
    }
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1].trim());
      return;
    }
    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} className="break-words text-[13.5px] leading-relaxed text-white/85">
        {renderInlineBold(line)}
      </p>,
    );
  });
  flushList(lines.length);

  return <div className="space-y-2">{blocks}</div>;
}

export default function SiteAnnouncementPopup({ open, title = '站点公告', text, imageUrl, onClose }: Props) {
  const safeImageUrl = sanitizeAnnouncementImageUrl(imageUrl);
  const hasText = Boolean(text.trim());
  if (!open || (!hasText && !safeImageUrl)) return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 pb-[calc(1rem+var(--om-safe-bottom,env(safe-area-inset-bottom,0px)))]">
      <button
        type="button"
        className="absolute inset-0 room-feature-scrim"
        onClick={onClose}
        aria-label="关闭"
      />
      <div
        className="room-feature-dialog relative w-full max-w-lg animate-fade-in rounded-2xl border border-amber-400/20 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-amber-300">
            <Megaphone className="h-5 w-5" />
            <h2 className="text-base font-semibold text-white">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="om-modal-close rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="max-h-[min(68vh,520px)] space-y-4 overflow-y-auto pr-1">
          {hasText && renderAnnouncementBody(text)}
          {safeImageUrl && (
            <div className="rounded-xl border border-white/10 bg-black/25 p-2.5 text-center">
              <img
                src={safeImageUrl}
                alt={`${title} 配图`}
                loading="eager"
                decoding="async"
                className="mx-auto max-h-[min(46vh,360px)] w-auto max-w-full rounded-lg object-contain shadow-lg"
              />
              <p className="mt-2 text-[11px] text-white/55">手机端可长按保存图片后扫码</p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="om-press-sm mt-4 w-full rounded-xl bg-netease-red py-2.5 text-sm font-medium text-white transition-colors hover:bg-netease-red/90"
        >
          我知道了
        </button>
      </div>
    </div>,
    document.body,
  );
}
