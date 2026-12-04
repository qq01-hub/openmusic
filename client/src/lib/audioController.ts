import { getSharedAudio } from './audioElement';

type AudioTask = () => void | Promise<void>;

type QueuedAudioItem = {
  run: AudioTask;
  cancel: () => void;
};

/**
 * 全局单例音频执行队列：play / pause / seek / load 串行执行，
 * 避免并发操作打断 decode pipeline 导致无声或重播。
 */
class AudioController {
  private queue: QueuedAudioItem[] = [];
  private running = false;

  get audio(): HTMLAudioElement {
    return getSharedAudio();
  }

  get isRunning(): boolean {
    return this.running || this.queue.length > 0;
  }

  /** 入队并等待该任务完成 */
  exec(task: AudioTask): Promise<boolean> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const settleResolve = (executed: boolean) => {
        if (settled) return;
        settled = true;
        resolve(executed);
      };
      const settleReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      this.queue.push({
        run: async () => {
          try {
            await task();
            settleResolve(true);
          } catch (err) {
            settleReject(err);
          }
        },
        cancel: () => settleResolve(false),
      });
      void this.drain();
    });
  }

  /** 入队，不等待完成 */
  enqueue(task: AudioTask): void {
    void this.exec(task).catch(() => {});
  }

  clearQueue(): void {
    const dropped = this.queue.splice(0, this.queue.length);
    for (const item of dropped) {
      item.cancel();
    }
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      try {
        await item.run();
      } catch {
        // 继续执行后续任务
      }
    }
    this.running = false;
    if (this.queue.length > 0) {
      void this.drain();
    }
  }
}

let controller: AudioController | null = null;

export function getAudioController(): AudioController {
  if (!controller) {
    controller = new AudioController();
  }
  return controller;
}
