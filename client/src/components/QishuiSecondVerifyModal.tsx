import { useEffect, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { Lock, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { MUSIC_VERIFICATION_SANDBOX } from '../lib/musicAccountQr';
import { modalEventBoundary } from './Modal';
import Tooltip from './Tooltip';

interface Props {
  url: string;
  frameRef: MutableRefObject<HTMLIFrameElement | null>;
  onClose: () => void;
}

const SLOW_LOAD_HINT_MS = 10_000;

export default function QishuiSecondVerifyModal({ url, frameRef, onClose }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setLoaded(false);
    setSlowLoad(false);
  }, [url, reloadNonce]);

  useEffect(() => {
    if (!url || loaded) return undefined;
    const timer = window.setTimeout(() => {
      setSlowLoad(true);
    }, SLOW_LOAD_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [url, loaded, reloadNonce]);

  useEffect(() => {
    if (!url) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [url, onClose]);

  if (!url || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center p-3 sm:p-5"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qishui-second-verify-title"
      {...modalEventBoundary}
    >
      {/* 深色柔光遮罩（不响应误触关闭，避免滑块验证拖拽出界时中断） */}
      <div
        className="pointer-events-auto absolute inset-0 bg-black/72 backdrop-blur-md transition-opacity duration-200"
        aria-hidden="true"
      />

      {/* 深色磨砂玻璃外框 + 汽水琥珀暖金微光 */}
      <div
        className="relative z-10 flex h-[min(600px,88dvh)] w-full max-w-[440px] flex-col overflow-hidden rounded-[22px] border border-white/[0.12] bg-[#14151b]/95 text-white shadow-[0_28px_80px_rgba(0,0,0,0.68),0_0_0_1px_rgba(245,197,66,0.08)] backdrop-blur-2xl"
        style={{ animation: 'om-liquid-pop-in 220ms cubic-bezier(0.16, 1, 0.3, 1) both' }}
      >
        {/* 顶部暖金光晕细线 */}
        <div
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/60 to-transparent"
          aria-hidden="true"
        />

        {/* 顶栏 */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300/25 bg-gradient-to-br from-amber-300/20 via-amber-400/12 to-orange-400/15 text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
              <ShieldCheck className="h-[18px] w-[18px]" />
            </div>
            <div className="min-w-0">
              <h3
                id="qishui-second-verify-title"
                className="truncate text-[14px] font-semibold tracking-tight text-white/95"
              >
                汽水安全验证
              </h3>
              <p className="mt-0.5 truncate text-[11px] text-white/50">
                完成下方官方校验后将自动继续绑定
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Tooltip content="重新加载验证页" side="bottom">
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.05] text-white/65 transition-colors hover:border-white/20 hover:bg-white/[0.11] hover:text-white active:scale-95"
                aria-label="重新加载验证页"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${!loaded ? 'animate-spin' : ''}`} />
              </button>
            </Tooltip>
            <Tooltip content="关闭验证窗口" side="bottom">
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.05] text-white/65 transition-colors hover:border-white/20 hover:bg-white/[0.11] hover:text-white active:scale-95"
                aria-label="关闭验证窗口"
              >
                <X className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
        </header>

        {/* 柔和留边装裱的官方浅色验证视口 */}
        <div className="flex min-h-0 flex-1 flex-col p-2.5 sm:p-3">
          <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-2xl bg-[#f7f8fa] ring-1 ring-white/10 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)]">
            <iframe
              key={`${url}#${reloadNonce}`}
              ref={frameRef}
              title="汽水安全验证"
              src={url}
              sandbox={MUSIC_VERIFICATION_SANDBOX}
              onLoad={() => setLoaded(true)}
              className={`h-full w-full border-0 bg-[#f7f8fa] transition-opacity duration-300 ${
                loaded ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* 平滑加载态覆盖层 */}
            <div
              className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#f7f8fa] px-6 text-center transition-opacity duration-300 ${
                loaded ? 'opacity-0' : 'opacity-100'
              }`}
              aria-hidden={loaded}
            >
              <div className="relative flex h-11 w-11 items-center justify-center">
                <span className="absolute inset-0 rounded-full border-2 border-amber-500/20" />
                <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-amber-500" />
                <ShieldCheck className="h-4 w-4 text-amber-600" />
              </div>
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-neutral-800">正在加载汽水安全验证…</p>
                <p className="text-[11px] text-neutral-500">
                  {slowLoad ? '加载时间较长，可点击右上角刷新按钮重试' : '首次加载需要几秒钟，请稍候'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 底部低干扰安全说明 */}
        <footer className="flex shrink-0 items-center justify-center gap-1.5 border-t border-white/[0.06] bg-white/[0.02] px-4 py-2.5 text-[11px] text-white/45">
          <Lock className="h-3 w-3 shrink-0 text-amber-300/70" />
          <span className="truncate">官方安全校验在独立沙箱内完成，OpenMusic 不会保存验证码</span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
