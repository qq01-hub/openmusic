import { markBufferingEnd, markBufferingStart, resetSyncStateMachine } from './syncStateMachine';

let waitingFlag = false;
let listenersAttached = false;
let bufferingListenersTarget: HTMLAudioElement | null = null;
let bufferEndHandler: ((audio: HTMLAudioElement) => void) | null = null;

function onBufferStart(): void {
  waitingFlag = true;
  markBufferingStart();
}

function onBufferEnd(audio: HTMLAudioElement, notifyHandler = true): void {
  const wasWaiting = waitingFlag;
  waitingFlag = false;
  if (wasWaiting) {
    markBufferingEnd();
  }
  if (notifyHandler) {
    bufferEndHandler?.(audio);
  }
}

export function setAudioBufferEndHandler(handler: ((audio: HTMLAudioElement) => void) | null): void {
  bufferEndHandler = handler;
}

export function isAudioBuffering(audio: HTMLAudioElement): boolean {
  // 暂停或已播完的音频不处于活动缓冲态，必须清掉陈旧 waitingFlag，避免切歌/后台续播被永久拦截
  if (audio.paused || audio.ended) {
    if (waitingFlag) {
      waitingFlag = false;
      markBufferingEnd();
    }
    return false;
  }
  const activelyBuffering = audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
  if (waitingFlag) {
    if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      waitingFlag = false;
      markBufferingEnd();
      return false;
    }
    return true;
  }
  return activelyBuffering;
}

export function resetAudioBufferingState(): void {
  waitingFlag = false;
  resetSyncStateMachine();
}

export function attachAudioBufferingListeners(audio: HTMLAudioElement): void {
  if (listenersAttached && bufferingListenersTarget === audio) return;
  listenersAttached = true;
  bufferingListenersTarget = audio;
  waitingFlag = false;

  audio.addEventListener('waiting', onBufferStart);
  audio.addEventListener('stalled', () => {
    if (!audio.paused && !audio.ended && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      onBufferStart();
    }
  });
  audio.addEventListener('playing', () => onBufferEnd(audio, true));
  audio.addEventListener('canplay', () => {
    onBufferEnd(audio, !audio.paused);
  });
  audio.addEventListener('canplaythrough', () => {
    onBufferEnd(audio, !audio.paused);
  });
  audio.addEventListener('emptied', () => {
    waitingFlag = false;
    markBufferingEnd();
  });
}

export { resetAudioBufferingState as resetPostBufferLock };
