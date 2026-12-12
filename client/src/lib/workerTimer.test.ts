import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkerTimeout } from './workerTimer';

test('createWorkerTimeout 单次触发且支持提前取消', async () => {
  let fired = 0;
  const cancelFired = createWorkerTimeout(() => {
    fired += 1;
  }, 15);
  assert.equal(typeof cancelFired, 'function');

  let cancelled = 0;
  const cancelSkipped = createWorkerTimeout(() => {
    cancelled += 1;
  }, 15);
  cancelSkipped();

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fired, 1);
  assert.equal(cancelled, 0);
});
