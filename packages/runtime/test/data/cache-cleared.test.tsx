// `onRuntimeCacheCleared`: what is kept beside the query clients is emptied on sign-out, and only
// then: a new `permissionsVersion` empties a client's record data but not typed text.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache, onRuntimeCacheCleared } from '../../src/index.ts';
import { fakeApi, type Mounted, meOf, mountRuntime, Probe, tick } from './helpers.tsx';

let mounted: Mounted | undefined;
const taken: (() => void)[] = [];
const listen = (listener: () => void) => {
  const takeBack = onRuntimeCacheCleared(listener);
  taken.push(takeBack);
  return takeBack;
};
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  for (const takeBack of taken.splice(0)) takeBack();
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const clear = () =>
  act(async () => {
    clearRuntimeCache();
  });

describe('onRuntimeCacheCleared', () => {
  it('fires on every clearRuntimeCache(), also with no client mounted', async () => {
    const listener = vi.fn();
    listen(listener);
    await clear();
    await clear();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('fires after the record data of the mounted clients was dropped', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    const key = ['records', 't1', 'invoice', 'list', {}];
    mounted.client.setQueryData(key, { pages: [] });
    const found: unknown[] = [];
    listen(() => found.push(mounted?.client.getQueryData(key)));
    await clear();
    expect(found).toEqual([undefined]);
  });

  it('does not fire when a new permissionsVersion empties the cache', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    const key = ['records', 't1', 'invoice', 'list', {}];
    mounted.client.setQueryData(key, { pages: [] });
    const listener = vi.fn();
    listen(listener);
    fake.me.mockImplementation(async () => meOf({ version: 2 }));
    await tick(30_500);
    // The client was emptied.
    expect(mounted.client.getQueryData(key)).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
  });

  it('does not fire after it was taken back, and leaves the other listeners', async () => {
    const gone = vi.fn();
    const stays = vi.fn();
    const takeBack = listen(gone);
    listen(stays);
    takeBack();
    await clear();
    expect(gone).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it('keeps a function that was given twice until both are taken back', async () => {
    const shared = vi.fn();
    const first = listen(shared);
    const second = listen(shared);
    first();
    first();
    await clear();
    expect(shared).toHaveBeenCalledTimes(1);
    second();
    await clear();
    expect(shared).toHaveBeenCalledTimes(1);
  });

  it('does not call a listener that registers anew twice in one clear, nor one taken back in it', async () => {
    const gone = vi.fn();
    let takeBackGone = () => {};
    let calls = 0;
    let takeBack = () => {};
    const again = () => {
      // Without the bound a failure here would never end.
      if (++calls > 5) return;
      takeBack();
      takeBack = listen(again);
      takeBackGone();
    };
    takeBack = listen(again);
    takeBackGone = listen(gone);
    await clear();
    expect(calls).toBe(1);
    expect(gone).not.toHaveBeenCalled();
    await clear();
    expect(calls).toBe(2);
  });

  it('calls the others when one listener throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stays = vi.fn();
    listen(() => {
      throw new Error('broken');
    });
    listen(stays);
    await clear();
    expect(stays).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
