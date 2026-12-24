// A layer in a chunk of its own: its hooks suspend until the chunk is there, its calls wait for it,
// and a chunk that could not be loaded is asked for again later.
import { act, Component, type ReactNode, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { later } from '../../src/data/live/later.ts';
import { deferred, tick } from '../data/helpers.tsx';

interface Layer {
  useCount(step: number): [number, () => void];
  add(a: number, b: number): Promise<number>;
}
const make = (module: { offset: number }): Layer => ({
  useCount(step) {
    const [n, setN] = useState(module.offset);
    return [n, () => setN(n + step)];
  },
  add: async (a, b) => a + b + module.offset,
});

class Caught extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? 'failed' : this.props.children;
  }
}

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const draw = (useCount: Layer['useCount']) => {
  let press = () => {};
  function Probe() {
    const [n, add] = useCount(2);
    press = add;
    return <p>{n}</p>;
  }
  const show = () =>
    act(async () =>
      root.render(
        <Caught key={Math.random()}>
          <Suspense fallback="loading">
            <Probe />
          </Suspense>
        </Caught>,
      ),
    );
  return { show, press: () => act(async () => press()) };
};

describe('later', () => {
  it('loads once, when a hook is first drawn, and never suspends again', async () => {
    const chunk = deferred<{ offset: number }>();
    const load = vi.fn(() => chunk.promise);
    const layer = later(load);
    const { hook, call } = layer(make);
    const probe = draw(hook('useCount'));
    expect(load).not.toHaveBeenCalled();
    await probe.show();
    expect(host.textContent).toBe('loading');
    const sum = call('add')(1, 2);
    await act(async () => chunk.resolve({ offset: 10 }));
    expect(host.textContent).toBe('10');
    await expect(sum).resolves.toBe(13);
    await probe.press();
    expect(host.textContent).toBe('12');
    // A layer built anew (another answer of `me`) is there at once.
    const again = draw(layer(make).hook('useCount'));
    await again.show();
    expect(host.textContent).toBe('10');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a failed load fails the block and the call, and is tried again after a while', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi
      .fn<() => Promise<{ offset: number }>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ offset: 1 });
    const { hook, call } = later(load)(make);
    const probe = draw(hook('useCount'));
    await probe.show();
    expect(host.textContent).toBe('failed');
    await expect(call('add')(1, 1)).rejects.toThrow('Failed to fetch');
    expect(load).toHaveBeenCalledTimes(1);
    await tick(6_000);
    await probe.show();
    expect(host.textContent).toBe('1');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
