import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

class MockBridgeAudio {
  src = '';
  loop = false;
  muted = false;
  volume = 1;
  preload = '';
  paused = true;
  currentTime = 0;
  playCount = 0;
  pauseCount = 0;
  setAttribute() {}
  play() {
    this.playCount += 1;
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.pauseCount += 1;
    this.paused = true;
  }
}

let lastAudio: MockBridgeAudio | null = null;
const restoreGlobals: Array<() => void> = [];
const mockDocument = Object.assign(new EventTarget(), { hidden: true });
const mockNavigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1', maxTouchPoints: 5 };

let bridge: typeof import('./backgroundAudioBridge');
let audioUnlock: typeof import('./audioUnlock');

before(async () => {
  for (const [name, value] of Object.entries({
    window: Object.assign(new EventTarget(), {
      setTimeout,
      clearTimeout,
      location: { pathname: '/room/TEST' },
    }),
    document: mockDocument,
    navigator: mockNavigator,
    Audio: class extends MockBridgeAudio {
      constructor() {
        super();
        lastAudio = this;
      }
    },
    performance: {
      getEntriesByType: () => [],
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    __APP_VERSION_NOTES__: [],
  })) {
    const desc = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    restoreGlobals.push(() => {
      if (desc) Object.defineProperty(globalThis, name, desc);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  bridge = await import('./backgroundAudioBridge');
  audioUnlock = await import('./audioUnlock');
});

beforeEach(() => {
  lastAudio = null;
  mockDocument.hidden = true;
  mockNavigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1';
  bridge.resetBackgroundAudioBridgeForTests();
  audioUnlock.resetAudioSessionUnlocked();
});

after(() => {
  bridge?.resetBackgroundAudioBridgeForTests();
  restoreGlobals.reverse().forEach((fn) => fn());
});

test('buildSilentWavDataUrl 生成合法 16-bit 单声道全零静音 WAV', () => {
  const url = bridge.buildSilentWavDataUrl(0.5, 8000);
  assert.ok(url.startsWith('data:audio/wav;base64,'));
  const bytes = Buffer.from(url.slice('data:audio/wav;base64,'.length), 'base64');
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(bytes.readUInt16LE(20), 1); // PCM
  assert.equal(bytes.readUInt16LE(22), 1); // mono
  assert.equal(bytes.readUInt32LE(24), 8000);
  assert.equal(bytes.readUInt16LE(34), 16);
  const dataLen = bytes.readUInt32LE(40);
  assert.equal(dataLen, 8000); // 0.5s * 8000 * 2 bytes
  assert.equal(bytes.length, 44 + dataLen);
  for (let i = 44; i < bytes.length; i += 1) {
    assert.equal(bytes[i], 0);
  }
});

test('移动端预解锁后仅在后台且已解锁时接棒，释放时立即暂停并通知监听者', async () => {
  bridge.primeBackgroundAudioBridge();
  await Promise.resolve();
  assert.ok(lastAudio);
  assert.equal(lastAudio.paused, true, '预解锁后未接棒时应立刻暂停');
  assert.equal(lastAudio.muted, false);
  assert.equal(lastAudio.loop, true);

  // 未解锁音频会话前不接棒
  assert.equal(bridge.engageBackgroundAudioBridge('test'), false);
  assert.equal(bridge.isBackgroundAudioBridgeEngaged(), false);

  audioUnlock.markAudioSessionUnlocked();
  // 前台不接棒，避免干扰正常 MediaSession
  mockDocument.hidden = false;
  assert.equal(bridge.engageBackgroundAudioBridge('test'), false);

  // 后台接棒
  mockDocument.hidden = true;
  assert.equal(bridge.engageBackgroundAudioBridge('track_switch'), true);
  assert.equal(bridge.isBackgroundAudioBridgeEngaged(), true);
  assert.equal(lastAudio.paused, false);

  // 主音轨恢复后立即释放
  let released = 0;
  const unsub = bridge.subscribeBackgroundAudioBridgeRelease(() => { released += 1; });
  bridge.releaseBackgroundAudioBridge();
  unsub();
  assert.equal(bridge.isBackgroundAudioBridgeEngaged(), false);
  assert.equal(lastAudio.paused, true);
  assert.equal(released, 1);
});

test('桌面端在已解锁且页签位于后台时同样支持空窗静音桥接，前台不触发', async () => {
  mockNavigator.userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0';
  mockNavigator.maxTouchPoints = 0;
  bridge.primeBackgroundAudioBridge();
  await Promise.resolve();
  assert.ok(lastAudio);
  assert.equal(lastAudio.paused, true);

  audioUnlock.markAudioSessionUnlocked();
  mockDocument.hidden = false;
  assert.equal(bridge.engageBackgroundAudioBridge('desktop_foreground'), false);

  mockDocument.hidden = true;
  assert.equal(bridge.engageBackgroundAudioBridge('desktop_track_switch'), true);
  assert.equal(bridge.isBackgroundAudioBridgeEngaged(), true);
  assert.equal(lastAudio.paused, false);

  bridge.releaseBackgroundAudioBridge();
  assert.equal(bridge.isBackgroundAudioBridgeEngaged(), false);
  assert.equal(lastAudio.paused, true);
});

test('primeBackgroundAudioBridge 首次 play 被拒返回 false，待下次有效手势成功后再标记 primed=true', async () => {
  const firstResult = await (async () => {
    // 模拟 Android touchstart/pointerdown 非激活手势导致 play() 拒绝
    const OriginalAudio = globalThis.Audio;
    let shouldFail = true;
    Object.defineProperty(globalThis, 'Audio', {
      configurable: true,
      value: class extends MockBridgeAudio {
        constructor() {
          super();
          lastAudio = this;
        }
        override play() {
          this.playCount += 1;
          if (shouldFail) return Promise.reject(new Error('NotAllowedError'));
          this.paused = false;
          return Promise.resolve();
        }
      },
    });
    try {
      const denied = await bridge.primeBackgroundAudioBridge();
      assert.equal(denied, false);
      assert.equal(bridge.isBackgroundAudioBridgePrimed(), false);

      shouldFail = false;
      const succeeded = await bridge.primeBackgroundAudioBridge();
      assert.equal(succeeded, true);
      assert.equal(bridge.isBackgroundAudioBridgePrimed(), true);
      return true;
    } finally {
      Object.defineProperty(globalThis, 'Audio', { configurable: true, value: OriginalAudio });
    }
  })();
  assert.equal(firstResult, true);
});

test('unlockAudioElementInGesture 仅在主音轨无 src 时写入静音源预解锁并清理，不覆盖已有真实音频', async () => {
  const emptyAudio = {
    src: '',
    paused: true,
    playCalls: 0,
    pauseCalls: 0,
    loadCalls: 0,
    play() {
      this.playCalls += 1;
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.pauseCalls += 1;
      this.paused = true;
    },
    removeAttribute(name: string) {
      if (name === 'src') this.src = '';
    },
    load() {
      this.loadCalls += 1;
    },
  };
  const silentUrl = bridge.getSilentWavDataUrl();
  audioUnlock.unlockAudioElementInGesture(emptyAudio as unknown as HTMLAudioElement, silentUrl);
  await Promise.resolve();
  assert.equal(emptyAudio.playCalls, 1);
  assert.equal(emptyAudio.pauseCalls, 1);
  assert.equal(emptyAudio.src, '');

  const activeAudio = {
    ...emptyAudio,
    src: 'https://cdn.example/real-song.mp3',
    playCalls: 0,
    pauseCalls: 0,
    loadCalls: 0,
  };
  audioUnlock.unlockAudioElementInGesture(activeAudio as unknown as HTMLAudioElement, silentUrl);
  await Promise.resolve();
  assert.equal(activeAudio.playCalls, 0);
  assert.equal(activeAudio.src, 'https://cdn.example/real-song.mp3');
});
