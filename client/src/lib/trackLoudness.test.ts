import assert from 'node:assert/strict';
import test from 'node:test';
import { computeTrackLoudnessMultiplier } from './trackLoudness';

test('统一 -18 LUFS 公式：酷狗/汽水/QQ/网易云按同一物理量纲衰减与抬升', () => {
  // 酷狗响度高流行歌（-10.4 LUFS, -0.1 dBFS -> gain: -7.6, peak: 0.9886）
  const loudPop = computeTrackLoudnessMultiplier({ gain: -7.6, peak: 0.9886 });
  assert.ok(Math.abs(loudPop - 10 ** (-7.6 / 20)) < 1e-6);

  // 酷狗安静钢琴曲（-20.3 LUFS, -5.4 dBFS -> gain: +2.3, peak: 0.537）允许正增益抬升
  const quietPiano = computeTrackLoudnessMultiplier({ gain: 2.3, peak: 0.537 });
  assert.ok(Math.abs(quietPiano - 10 ** (2.3 / 20)) < 1e-6);
  assert.ok(quietPiano > 1);

  // 汽水 video_model 换算结果（-11.1 LUFS -> gain: -6.9, peak: 0.90157）
  const qishuiTrack = computeTrackLoudnessMultiplier({ gain: -6.9, peak: 0.90157 });
  assert.ok(Math.abs(qishuiTrack - 10 ** (-6.9 / 20)) < 1e-6);

  // QQ 音乐（gain: -8.2, peak: 0.98, lra: 5.4）
  const qqTrack = computeTrackLoudnessMultiplier({ gain: -8.2, peak: 0.98, lra: 5.4 });
  assert.ok(Math.abs(qqTrack - 10 ** (-8.2 / 20)) < 1e-6);
});

test('峰值防削波：正增益或高前级增益不得超过 1 / peak', () => {
  // linear = 10^(2/20) ≈ 1.2589, 1 / peak = 1 / 0.95 ≈ 1.0526
  const cappedByPeak = computeTrackLoudnessMultiplier({ gain: 2.0, peak: 0.95 });
  assert.ok(Math.abs(cappedByPeak - (1 / 0.95)) < 1e-6);

  // 支持统一 preampDb（例如 +4 dB 对齐 -14 LUFS）且仍受 1 / peak 限制
  const withPreamp = computeTrackLoudnessMultiplier({ gain: -7.6, peak: 0.9886 }, 4);
  assert.ok(Math.abs(withPreamp - 10 ** (-3.6 / 20)) < 1e-6);

  const preampCapped = computeTrackLoudnessMultiplier({ gain: -2.0, peak: 0.98 }, 4);
  assert.ok(Math.abs(preampCapped - (1 / 0.98)) < 1e-6);
});

test('边界保护：网易云 peak=0 老歌与非 VIP 30 秒试听占位 { gain: 2, peak: 0 } 不除零不削波', () => {
  // 老歌 peak=0 但 gain 为负：仍正常衰减
  const oldTrack = computeTrackLoudnessMultiplier({ gain: -6.5, peak: 0 });
  assert.ok(Math.abs(oldTrack - 10 ** (-6.5 / 20)) < 1e-6);

  // 非 VIP 30s 试听占位 { gain: 2, peak: 0 }：无有效 peak 校验时不向上放大，防止削波
  const trialPlaceholder = computeTrackLoudnessMultiplier({ gain: 2, peak: 0 });
  assert.equal(trialPlaceholder, 1);

  // 无响度、空白字符串或数组字段不误当 0 dB
  assert.equal(computeTrackLoudnessMultiplier(null), 1);
  assert.equal(computeTrackLoudnessMultiplier(undefined), 1);
  assert.equal(computeTrackLoudnessMultiplier({ gain: null, peak: 0.95 }), 1);
  assert.equal(computeTrackLoudnessMultiplier({ gain: '   ' as unknown as number, peak: 0.95 }), 1);
  assert.equal(computeTrackLoudnessMultiplier({ gain: [] as unknown as number, peak: 0.95 }), 1);

  // 仅有超 0 dBFS peak 时仍做防削波
  const peakOnly = computeTrackLoudnessMultiplier({ peak: 1.05 });
  assert.ok(Math.abs(peakOnly - (1 / 1.05)) < 1e-6);
});
