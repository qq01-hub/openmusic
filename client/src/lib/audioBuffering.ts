import { markBufferingEnd, markBufferingStart, resetSyncStateMachine } from './syncStateMachine';

let waitingFlag = false;
let listenersAttached = false;
let bufferingListenersTarget: HTMLAudioElement | null = null;
let bufferEndHandler: ((audio: HTMLAudioElement) => void) | null = null;

function onBufferStart(): void {
  waitingFlag = true;
  markBufferingStart();
}

function onBufferEnd(audio: HTMLAudioElement): void {
  waitingFlag = false;
  markBufferingEnd();
  bufferEndHandler?.(audio);
}

export function setAudioBufferEndHandler(handler: ((audio: HTMLAudioElement) => void) | null): void {
  bufferEndHandler = handler;
}

export function isAudioBuffering(audio: HTMLAudioElement): boolean {
  const activelyBuffering = !audio.paused
    && !audio.ended
    && audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
  if (waitingFlag) {
    if (!audio.paused && !audio.ended && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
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
  audio.addEventListener('playing', () => onBufferEnd(audio));
  audio.addEventListener('canplay', () => {
    if (!audio.paused) onBufferEnd(audio);
  });
}

export { resetAudioBufferingState as resetPostBufferLock };
