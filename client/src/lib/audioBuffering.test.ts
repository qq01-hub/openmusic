import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attachAudioBufferingListeners,
  isAudioBuffering,
  resetAudioBufferingState,
} from './audioBuffering';

class FakeAudio extends EventTarget {
  paused = false;
  ended = false;
  readyState = 2; // HAVE_CURRENT_DATA
}

test('waiting 后进入 pause/ended 或切歌重置，isAudioBuffering 不可永久锁死', () => {
  const prevHtmlMedia = (globalThis as { HTMLMediaElement?: unknown }).HTMLMediaElement;
  Object.defineProperty(globalThis, 'HTMLMediaElement', {
    configurable: true,
    value: { HAVE_FUTURE_DATA: 3 },
  });
  try {
    const audio = new FakeAudio();
    attachAudioBufferingListeners(audio as unknown as HTMLAudioElement);

    audio.dispatchEvent(new Event('waiting'));
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), true);

    // 切歌 pause 后音频不再处于活动缓冲态，必须释放 waitingFlag
    audio.paused = true;
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), false);

    // 再次进入 waiting，并在 paused 状态下收到 canplay / emptied 均应释放
    audio.paused = false;
    audio.dispatchEvent(new Event('waiting'));
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), true);
    audio.paused = true;
    audio.readyState = 3;
    audio.dispatchEvent(new Event('canplay'));
    audio.paused = false;
    audio.readyState = 3;
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), false);

    // emptied 清空源时立即释放
    audio.readyState = 2;
    audio.dispatchEvent(new Event('waiting'));
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), true);
    audio.dispatchEvent(new Event('emptied'));
    audio.readyState = 3;
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), false);

    // 显式 resetAudioBufferingState 清理缓冲态
    audio.readyState = 2;
    audio.dispatchEvent(new Event('waiting'));
    resetAudioBufferingState();
    audio.readyState = 3;
    assert.equal(isAudioBuffering(audio as unknown as HTMLAudioElement), false);
  } finally {
    if (prevHtmlMedia === undefined) {
      Reflect.deleteProperty(globalThis, 'HTMLMediaElement');
    } else {
      Object.defineProperty(globalThis, 'HTMLMediaElement', {
        configurable: true,
        value: prevHtmlMedia,
      });
    }
  }
});
