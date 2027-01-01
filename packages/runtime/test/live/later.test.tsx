// A layer in a chunk of its own: its hooks suspend until the chunk is there, its calls wait for it,
// and a chunk that could not be loaded is asked for again later.
import {
  BlockBoundary,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  defineBlock,
} from '@erp/blocks';
import { act, Component, type ReactNode, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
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

function Count({ use }: { use: Layer['useCount'] }) {
  return <p>{use(2)[0]}</p>;
}

describe('later', () => {
  it('loads once, when a hook is first drawn, and never suspends again', async () => {
    // React says so once per module when a component that suspended with `use()` ends without it.
    const complaints = vi.spyOn(console, 'error');
    const chunk = deferred<{ offset: number }>();
    const load = vi.fn(() => chunk.promise);
    const layer = later(load);
    const { hook, call } = layer(make, () => true);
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
    const again = draw(layer(make, () => true).hook('useCount'));
    await again.show();
    expect(host.textContent).toBe('10');
    expect(load).toHaveBeenCalledTimes(1);
    expect(complaints).not.toHaveBeenCalled();
  });

  it('loaded by a call first, a hook drawn after it does not suspend', async () => {
    const { hook, call } = later(async () => ({ offset: 5 }))(make, () => true);
    await expect(call('add')(1, 1)).resolves.toBe(7);
    // Drawn at once, not in a later turn: a suspended block would show its loading state.
    act(() =>
      root.render(<Suspense fallback="loading">{<Count use={hook('useCount')} />}</Suspense>),
    );
    expect(host.textContent).toBe('5');
  });

  it('a call pressed before the layer was there is not made once somebody else is signed in', async () => {
    const chunk = deferred<{ offset: number }>();
    const made = vi.fn(make);
    let isTheirs = true;
    const { call } = later(() => chunk.promise)(made, () => isTheirs);
    const sum = call('add')(1, 2);
    const told = call('add', ({ noAnswer }) => (noAnswer ? 1 : 0))(1, 2);
    isTheirs = false;
    chunk.resolve({ offset: 10 });
    await expect(sum).rejects.toMatchObject({ noAnswer: false });
    await expect(told).resolves.toBe(0);
    expect(made).not.toHaveBeenCalled();
  });

  it('a failed load fails the block and the call, and is tried again after a while', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi
      .fn<() => Promise<{ offset: number }>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ offset: 1 });
    const { hook, call } = later(load)(make, () => true);
    const probe = draw(hook('useCount'));
    await probe.show();
    expect(host.textContent).toBe('failed');
    // Nothing was asked of the server, and that is known.
    const error = { message: 'Failed to fetch', refusal: 'UNKNOWN', noAnswer: false };
    await expect(call('add')(1, 1)).rejects.toMatchObject(error);
    await expect(call('add', ({ noAnswer }) => (noAnswer ? 1 : 0))(1, 1)).resolves.toBe(0);
    expect(load).toHaveBeenCalledTimes(1);
    await tick(6_000);
    await probe.show();
    expect(host.textContent).toBe('1');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a block whose layer could not be loaded says so, and is drawn when it is opened again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi
      .fn<() => Promise<{ offset: number }>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ offset: 1 });
    const useCount = later(load)(make, () => true).hook('useCount');
    const registry = createRegistry();
    registry.register(
      defineBlock({
        type: 'probe',
        version: 1,
        feature: 'core',
        settings: z.object({}),
        migrate: (settings: unknown) => settings,
        component: async () => ({ default: () => <Count use={useCount} /> }),
      } as unknown as Parameters<typeof defineBlock>[0]),
    );
    const open = (id: string) =>
      act(async () => {
        root.render(
          <BlockRuntimeContext.Provider value={{ features: ['core'] } as unknown as BlockRuntime}>
            <BlockBoundary
              key={id}
              registry={registry}
              node={{ id, type: 'probe', v: 1, settings: {} }}
            />
          </BlockRuntimeContext.Provider>,
        );
      });
    await open('a');
    // The text of a part that could not be loaded (it tells to reload), not of a block that broke.
    expect(host.querySelector('[data-reason]')?.getAttribute('data-reason')).toBe('chunk');
    await tick(6_000);
    await open('b');
    expect(host.textContent).toBe('1');
    expect(load).toHaveBeenCalledTimes(2);
  });
});
