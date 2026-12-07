import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  getQualityOptionsForSource,
  normalizeRoomAudioQuality,
  refreshQualityCapabilities,
  clampQualityToCapabilities,
} from '../api/music/quality';
import { useSiteFeaturesStore } from '../stores/siteFeaturesStore';
import type { RoomAudioQuality } from '../types';

interface Props {
  open: boolean;
  value: RoomAudioQuality;
  saving?: boolean;
  onClose: () => void;
  onSave: (quality: RoomAudioQuality) => void;
}

export default function RoomQualityModal({ open, value, saving = false, onClose, onSave }: Props) {
  const neteaseSvip = useSiteFeaturesStore((s) => s.neteaseSvip);
  const tencentSvip = useSiteFeaturesStore((s) => s.tencentSvip);
  const kugouSvip = useSiteFeaturesStore((s) => s.svipQualityEnabled.kugou);
  const qishuiVip = useSiteFeaturesStore((s) => s.qishuiVip);
  const qishuiSvip = useSiteFeaturesStore((s) => s.qishuiSvip);
  const [draft, setDraft] = useState(() => normalizeRoomAudioQuality(value));

  useEffect(() => {
    if (!open) return;
    void refreshQualityCapabilities();
    const next = normalizeRoomAudioQuality(value);
    setDraft({
      netease: clampQualityToCapabilities('netease', next.netease),
      tencent: clampQualityToCapabilities('tencent', next.tencent),
      kugou: clampQualityToCapabilities('kugou', next.kugou || 'exhigh'),
      qishui: clampQualityToCapabilities('qishui', next.qishui || 'exhigh'),
    });
  }, [open, value, neteaseSvip, tencentSvip, kugouSvip, qishuiVip, qishuiSvip]);

  const neteaseOptions = useMemo(() => getQualityOptionsForSource('netease'), [neteaseSvip]);
  const tencentOptions = useMemo(() => getQualityOptionsForSource('tencent'), [tencentSvip]);
  const kugouOptions = useMemo(() => getQualityOptionsForSource('kugou'), [kugouSvip]);
  const qishuiOptions = useMemo(() => getQualityOptionsForSource('qishui'), [qishuiVip, qishuiSvip]);

  if (!open) return null;

  const current = draft;
  const baseline = normalizeRoomAudioQuality(value);
  const dirty = current.netease !== clampQualityToCapabilities('netease', baseline.netease)
    || current.tencent !== clampQualityToCapabilities('tencent', baseline.tencent)
    || current.kugou !== clampQualityToCapabilities('kugou', baseline.kugou || 'exhigh')
    || current.qishui !== clampQualityToCapabilities('qishui', baseline.qishui || 'exhigh');

  const handleNeteaseChange = (netease: string) => {
    setDraft((prev) => ({ ...prev, netease }));
  };

  const handleTencentChange = (tencent: string) => {
    setDraft((prev) => ({ ...prev, tencent }));
  };

  const handleApply = () => {
    if (!dirty || saving) return;
    onSave(current);
    onClose();
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 room-feature-scrim"
        onClick={onClose}
        aria-label="关闭"
      />
      <div
        className="room-feature-dialog relative w-full max-w-md animate-fade-in rounded-2xl border border-white/10 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">我的音质</h2>
          <button
            type="button"
            onClick={onClose}
            className="om-modal-close rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-4 text-xs leading-5 text-netease-muted">
          仅影响你本机的播放，网络较慢时可选择较低音质以减少卡顿
        </p>

        <div className="space-y-4">
          <section>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-medium text-[#ec4141]/90">网易</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {neteaseOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={saving}
                  onClick={() => handleNeteaseChange(opt.value)}
                  className={`om-press-sm rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    current.netease === opt.value
                      ? 'om-pill-select-pop border-[#ec4141]/45 bg-[#ec4141]/18 text-white shadow-[0_0_14px_rgba(236,65,65,0.22)]'
                      : 'border-white/[0.12] bg-white/[0.07] text-white/75 hover:border-white/22 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-medium text-[#31c27c]/90">QQ</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {tencentOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={saving}
                  onClick={() => handleTencentChange(opt.value)}
                  className={`om-press-sm rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    current.tencent === opt.value
                      ? 'om-pill-select-pop border-[#31c27c]/45 bg-[#31c27c]/18 text-white shadow-[0_0_14px_rgba(49,194,124,0.22)]'
                      : 'border-white/[0.12] bg-white/[0.07] text-white/75 hover:border-white/22 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-medium text-[#2688ee]/90">酷狗</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {kugouOptions.map((opt) => (
                <button key={opt.value} type="button" disabled={saving}
                  onClick={() => setDraft((prev) => ({ ...prev, kugou: opt.value }))}
                  className={`om-press-sm rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${current.kugou === opt.value ? 'om-pill-select-pop border-[#2688ee]/45 bg-[#2688ee]/18 text-white shadow-[0_0_14px_rgba(38,136,238,0.22)]' : 'border-white/[0.12] bg-white/[0.07] text-white/75 hover:border-white/22 hover:bg-white/[0.12] hover:text-white'}`}>
                  {opt.label}
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-medium text-[#f5c542]/90">汽水音乐</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {qishuiOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={saving}
                  onClick={() => setDraft((prev) => ({ ...prev, qishui: opt.value }))}
                  className={`om-press-sm rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                    current.qishui === opt.value
                      ? 'om-pill-select-pop border-[#f5c542]/45 bg-[#f5c542]/18 text-white shadow-[0_0_14px_rgba(245,197,66,0.22)]'
                      : 'border-white/[0.12] bg-white/[0.07] text-white/75 hover:border-white/22 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="om-press-sm rounded-lg border border-white/10 px-4 py-2 text-sm text-netease-muted transition-colors hover:border-white/20 hover:text-white"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={handleApply}
            className="om-press-sm rounded-lg bg-netease-red px-4 py-2 text-sm font-medium text-white transition-opacity disabled:opacity-40"
          >
            {saving ? '保存中…' : '应用'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
