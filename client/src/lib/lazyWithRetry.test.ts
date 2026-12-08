import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentType } from 'react';
import { lazyWithRetry, preloadLazyChunk } from './lazyWithRetry';

test('lazyWithRetry renders synchronously after preload without throwing a Suspense promise', async () => {
  let loadCalls = 0;
  const FakeComp: ComponentType<{ title: string }> = ({ title }) => createElement('div', null, title);
  const Lazy = lazyWithRetry(async () => {
    loadCalls += 1;
    return { default: FakeComp };
  }, 'TestSyncPreloadComp');

  assert.equal(Lazy.isLoaded(), false);
  await preloadLazyChunk('TestSyncPreloadComp');
  assert.equal(Lazy.isLoaded(), true);
  assert.equal(loadCalls, 1);

  // Calling Lazy directly must return a ReactElement synchronously rather than throwing a Promise.
  const element = (Lazy as (props: { title: string }) => unknown)({ title: 'ok' }) as {
    type: unknown;
    props: { title: string };
  };
  assert.equal(element.type, FakeComp);
  assert.equal(element.props.title, 'ok');
});

test('lazyWithRetry preload failure fails silently without throwing or locking future loads', async () => {
  let attempt = 0;
  const FakeComp: ComponentType = () => createElement('span');
  const Lazy = lazyWithRetry(async () => {
    attempt += 1;
    if (attempt === 1) throw new Error('transient network error');
    return { default: FakeComp };
  }, 'TestRetryRecoverComp');

  const first = await Lazy.preload();
  assert.equal(first, null);
  assert.equal(Lazy.isLoaded(), false);

  const second = await Lazy.preload();
  assert.equal(second, FakeComp);
  assert.equal(Lazy.isLoaded(), true);
});
