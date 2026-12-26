import test from 'node:test';
import assert from 'node:assert/strict';
import { imageDownloadPool } from '../src/api/imageDownloads.ts';

test('bounded image transfers skip cancelled waiters and release slots on errors', async () => {
  const acquire = imageDownloadPool(2);
  const controllers = Array.from({length: 6}, () => new AbortController());
  const first = await acquire(controllers[0].signal);
  const second = await acquire(controllers[1].signal);
  const started = [];
  const run = async i => {
    const release = await acquire(controllers[i].signal);
    started.push(i);
    try {
      if (i === 3) throw new Error('offline');
    } finally { release(); }
  };
  const queued = Promise.allSettled([2,3,4,5].map(run));
  controllers[2].abort();
  await Promise.resolve();
  assert.deepEqual(started, []);
  first();
  const results = await queued;
  assert.equal(results[0].reason.name, 'AbortError');
  assert.equal(results[1].reason.message, 'offline');
  assert.deepEqual(started, [3,4,5]);
  second();
  await assert.rejects(acquire(controllers[2].signal), {name:'AbortError'});
});

test('revoking a session cancels the whole queue without admitting another transfer', async () => {
  const acquire = imageDownloadPool(1);
  const controller = new AbortController();
  const release = await acquire(controller.signal);
  const waiting = [acquire(controller.signal), acquire(controller.signal)];
  controller.abort();
  release();
  for (const promise of waiting) await assert.rejects(promise, {name:'AbortError'});
  const next = await acquire(new AbortController().signal);
  next();
});
