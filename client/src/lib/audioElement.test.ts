import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

class TestAudio extends EventTarget {
  src = '';
  currentSrc = '';
  crossOrigin: string | null = null;
  volume = 1;
  currentTime = 0;
  muted = false;
  paused = true;
  ended = false;
  dataset = {};

  setAttribute() {}
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }
  load() {}
  pause() { this.paused = true; }
}

class TestGainParam {
  value = 1;
  scheduled: number[] = [];
  cancelScheduledValues() { this.scheduled = []; }
  setValueAtTime(value: number) { this.scheduled.push(value); }
  linearRampToValueAtTime(value: number) { this.scheduled.push(value); }
}

class TestContext extends EventTarget {
  static instance: TestContext;
  state = 'suspended';
  currentTime = 10;
  sourceCount = 0;
  resumeCount = 0;
  destination = {};
  gain = new TestGainParam();

  constructor() {
    super();
    TestContext.instance = this;
  }

  async resume() { this.resumeCount += 1; }
  createGain() { return { gain: this.gain, connect() {}, disconnect() {} }; }
  createMediaElementSource() {
    this.sourceCount += 1;
    return { connect() {}, disconnect() {} };
  }
  setState(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

const documentTarget = Object.assign(new EventTarget(), { baseURI: 'https://room.example/' });
const testNavigator: { userAgent: string; audioSession?: { type: string } } = {
  userAgent: 'Desktop',
  audioSession: { type: 'auto' },
};
const proxyUrl = '/api/media-proxy?url=https%3A%2F%2Fcdn.example%2Fsong.mp3';
const restoreGlobals: Array<() => void> = [];
let audioElement: typeof import('./audioElement');
let useAudioStore: typeof import('../stores/audioStore').useAudioStore;

before(async () => {
  for (const [name, value] of Object.entries({
    window: Object.assign(new EventTarget(), {
      AudioContext: TestContext,
      location: new URL(documentTarget.baseURI),
      setInterval,
      clearInterval,
    }),
    document: documentTarget,
    navigator: testNavigator,
    Audio: TestAudio,
    __APP_VERSION_NOTES__: [],
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    restoreGlobals.push(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  audioElement = await import('./audioElement');
  ({ useAudioStore } = await import('../stores/audioStore'));
});

beforeEach(() => {
  audioElement.stopSharedAudio();
  audioElement.setSharedAudioRouting(true);
  useAudioStore.setState({ volume: 0.5, smoothTransition: true });
  if (TestContext.instance) TestContext.instance.setState('running');
});

after(() => {
  audioElement?.stopSharedAudio();
  restoreGlobals.reverse().forEach((restore) => restore());
});

test('iOS 默认满音量且未开启 Web Audio 路由时，普通页面点击不会提前创建 AudioContext', () => {
  testNavigator.userAgent = 'iPhone';
  testNavigator.audioSession = { type: 'auto' };
  audioElement.setSharedAudioRouting(false);
  useAudioStore.setState({ volume: 1, smoothTransition: true });
  try {
    const audio = audioElement.getSharedAudio();
    assert.equal(testNavigator.audioSession.type, 'playback');
    assert.equal(TestContext.instance, undefined);
    documentTarget.dispatchEvent(new Event('touchstart'));
    documentTarget.dispatchEvent(new Event('click'));
    assert.equal(TestContext.instance, undefined, '未启用 Web Audio 时不应在 iOS 点击后创建 AudioContext');
    audioElement.resumeSharedAudioOutput();
    assert.equal(TestContext.instance, undefined, '未启用 Web Audio 时 resumeSharedAudioOutput 不应创建 AudioContext');
    assert.ok(audio);
  } finally {
    testNavigator.userAgent = 'Desktop';
  }
});

test('桌面端初始化挂起时可用手势恢复，状态变化后接管实时音频', async () => {
  const audio = audioElement.getSharedAudio();
  audio.src = proxyUrl;
  const output = audioElement.getSharedAudioOutput();
  const context = TestContext.instance;
  assert.equal(output, null);
  assert.equal(context.sourceCount, 0);
  assert.equal(audio.volume, 0.5);
  await Promise.resolve();

  const resumeCount = context.resumeCount;
  documentTarget.dispatchEvent(new Event('pointerdown'));
  assert.equal(context.resumeCount, resumeCount + 1);
  assert.equal(context.sourceCount, 0);

  context.setState('running');
  assert.equal(context.sourceCount, 1);
  assert.equal(audio.volume, 1);
  documentTarget.dispatchEvent(new Event('keydown'));
  assert.equal(context.resumeCount, resumeCount + 1);
});

test('桌面端和 iOS 仅接管可确定为安全的音频 URL', () => {
  const context = TestContext.instance;
  context.setState('running');
  const audio = audioElement.getSharedAudio();
  audio.crossOrigin = null;
  const sourceCount = context.sourceCount;
  for (const userAgent of ['Desktop', 'iPhone']) {
    testNavigator.userAgent = userAgent;
    try {
      for (const url of [
        'https://room.example/api/meting?type=url&id=1',
        'https://cdn.example/song.mp3',
        'https://cdn.example/api/media-proxy?url=test',
      ]) {
        audio.src = url;
        assert.equal(audioElement.getSharedAudioOutput(), null, url);
      }
    } finally {
      testNavigator.userAgent = 'Desktop';
    }
  }
  assert.equal(context.sourceCount, sourceCount);
});

test('退出频谱背景时保留当前安全流，切到直链前更换已接管的元素', () => {
  const audio = audioElement.getSharedAudio();
  audio.src = proxyUrl;
  TestContext.instance.setState('running');
  assert.ok(audioElement.getSharedAudioOutput());

  assert.equal(audioElement.setSharedAudioRouting(false, { preserveCurrentOutput: true }), false);
  assert.equal(audioElement.getSharedAudio(), audio);

  assert.equal(audioElement.setSharedAudioRouting(false), true);
  const replacement = audioElement.getSharedAudio();
  assert.notEqual(replacement, audio);
  replacement.src = 'https://cdn.example/song.mp3';
  assert.equal(replacement.crossOrigin, null);
  assert.equal(audioElement.getSharedAudioOutput(), null);
});

test('运行中的淡入不会被尾部更新覆盖，取消和调音量时立即重写增益', () => {
  const audio = audioElement.getSharedAudio() as unknown as TestAudio;
  audio.src = proxyUrl;
  audio.paused = false;
  TestContext.instance.setState('running');
  assert.ok(audioElement.getSharedAudioOutput());
  const gain = TestContext.instance.gain;

  audioElement.fadeInSharedAudio();
  assert.deepEqual(gain.scheduled, [0.04, 0.5]);
  audioElement.applyTailFadeForTime(29.9, 30);
  assert.deepEqual(gain.scheduled, [0.04, 0.5]);

  audioElement.cancelAudioFade();
  assert.deepEqual(gain.scheduled, [0.5]);
  assert.equal(gain.value, 0.5);
  audioElement.fadeInSharedAudio();
  audioElement.applyAudioVolume(0.7);
  assert.deepEqual(gain.scheduled, [0.7]);
  assert.equal(gain.value, 0.7);
});

test('iOS 独立音频调音量时更新有效增益和自动化值', () => {
  const audio = new TestAudio() as unknown as HTMLAudioElement;
  audio.src = proxyUrl;
  testNavigator.userAgent = 'iPhone';
  try {
    const context = TestContext.instance;
    audioElement.applyIndependentAudioVolume(audio, 0.35);
    assert.equal(audio.volume, 1);
    assert.deepEqual(context.gain.scheduled, [0.35]);
    assert.equal(context.gain.value, 0.35);
  } finally {
    audioElement.resetIndependentAudioLoudness(audio);
    testNavigator.userAgent = 'Desktop';
  }
});

test('播放中的巡检恢复被挂起的输出和残留静音', () => {
  const audio = audioElement.getSharedAudio() as unknown as TestAudio;
  audio.src = proxyUrl;
  audio.paused = false;
  const context = TestContext.instance;
  context.setState('running');
  assert.ok(audioElement.getSharedAudioOutput());
  context.setState('suspended');
  audio.muted = true;
  const resumeCount = context.resumeCount;

  audioElement.ensureSharedAudioOutputHealthy();
  assert.ok(context.resumeCount > resumeCount);
  assert.equal(audio.muted, false);
  assert.deepEqual(context.gain.scheduled, [0.5]);
});

test('巡检保留零音量设置', () => {
  const audio = audioElement.getSharedAudio() as unknown as TestAudio;
  audio.src = proxyUrl;
  audio.paused = false;
  TestContext.instance.setState('running');
  useAudioStore.setState({ volume: 0 });
  audioElement.applyAudioVolume(0);
  audio.muted = true;

  audioElement.ensureSharedAudioOutputHealthy();
  assert.equal(audio.muted, true);
  assert.equal(TestContext.instance.gain.value, 0);
});

test('损坏的缓存可以在替换后的原生元素续播 Meting 地址', async () => {
  const { setSongAudioSource } = await import('./songAudioCache');
  const audio = audioElement.getSharedAudio() as unknown as TestAudio;
  audio.currentTime = 24;
  const directUrl = '/api/meting?type=url&id=1';
  let replacement: HTMLAudioElement | undefined;
  let resumeAt: number | undefined;
  setSongAudioSource(audio as unknown as HTMLAudioElement, directUrl, new Blob(['broken']), 'cached-song',
    undefined, async (url, time) => {
      audioElement.setSharedAudioRouting(false);
      replacement = audioElement.getSharedAudio();
      replacement.src = url;
      resumeAt = time;
    });
  const objectUrl = audio.src;
  TestContext.instance.setState('running');
  assert.ok(audioElement.getSharedAudioOutput());

  audio.dispatchEvent(new Event('error'));
  await Promise.resolve();
  assert.ok(replacement);
  assert.notEqual(replacement, audio);
  assert.notEqual(audio.src, new URL(directUrl, documentTarget.baseURI).href);
  assert.equal(replacement.src, new URL(directUrl, documentTarget.baseURI).href);
  assert.equal(resumeAt, 24);
  assert.notEqual(replacement.src, objectUrl);
  assert.equal(audioElement.getSharedAudioOutput(), null);
});

test('iOS 手势解锁静音 data: WAV 不会被误接入 Web Audio，且重置共享音频会通知监听者', () => {
  const context = TestContext.instance;
  context.setState('running');
  testNavigator.userAgent = 'iPhone';
  testNavigator.audioSession = { type: 'auto' };
  let changeEvents = 0;
  const unsub = audioElement.subscribeSharedAudioChange(() => { changeEvents += 1; });
  try {
    const audio = audioElement.getSharedAudio();
    const beforeSources = context.sourceCount;
    audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
    assert.equal(audioElement.getSharedAudioOutput(), null, 'data: 静音解锁音频不得被 createMediaElementSource 劫持');
    assert.equal(context.sourceCount, beforeSources);

    // 因为没有被误接管，切回直链关闭路由时不应重建 <audio> 丢失手势授权
    assert.equal(audioElement.setSharedAudioRouting(false, { preserveQueue: true }), false);
    assert.equal(audioElement.getSharedAudio(), audio);

    audioElement.resetSharedAudioElement({ preserveQueue: true });
    assert.equal(changeEvents, 1);
  } finally {
    unsub();
    testNavigator.userAgent = 'Desktop';
  }
});

test('缓存回退等待在线地址时换歌会取消旧回退任务', async () => {
  const { setSongAudioSource } = await import('./songAudioCache');
  const audio = audioElement.getSharedAudio();
  let finishResolve!: (url: string) => void;
  const resolving = new Promise<string>((resolve) => { finishResolve = resolve; });
  let usedFallback = false;
  setSongAudioSource(audio, proxyUrl, new Blob(['broken']), 'old-cache', () => resolving,
    async () => { usedFallback = true; });
  audio.dispatchEvent(new Event('error'));
  await Promise.resolve();
  setSongAudioSource(audio, 'blob:next-song', null, 'next-song');
  finishResolve(proxyUrl);
  await resolving;
  assert.equal(usedFallback, false);
  assert.equal(audio.src, 'blob:next-song');
});
