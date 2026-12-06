import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, flush, type Mounted, mountRuntime, Probe, tick } from './helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

describe('refreshing visible data', () => {
  it('refetches a visible query and me.get every 30 seconds', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(fake.list).toHaveBeenCalledTimes(1);
    expect(fake.me).toHaveBeenCalledTimes(1);
    await tick(29_000);
    expect(fake.list).toHaveBeenCalledTimes(1);
    await tick(1_500);
    expect(fake.list).toHaveBeenCalledTimes(2);
    expect(fake.me).toHaveBeenCalledTimes(2);
    await tick(30_000);
    expect(fake.list).toHaveBeenCalledTimes(3);
    expect(fake.me).toHaveBeenCalledTimes(3);
  });

  it('refetches on window focus', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(fake.list).toHaveBeenCalledTimes(1);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await flush();
    expect(fake.list).toHaveBeenCalledTimes(2);
    expect(fake.me).toHaveBeenCalledTimes(2);
  });

  it('stops polling a query that has no observers', async () => {
    const fake = fakeApi();
    mounted = await mountRuntime(fake.api, <Probe />);
    await mounted.unmount();
    // The provider is gone, and with it every observer.
    const before = fake.list.mock.calls.length;
    await tick(120_000);
    expect(fake.list).toHaveBeenCalledTimes(before);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(fake.list).toHaveBeenCalledTimes(before);
    mounted = undefined;
  });
});
