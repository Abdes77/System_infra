// A block drawn first through its lazy component stays mounted when the page draws it again: it
// keeps its state, and what it does once per mount (a call to an outside system) is done once.
import type { BlockNode } from '@erp/config';
import { useEffect, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { BlockBoundary, BlockRuntimeContext, createRegistry, preloadBlock } from '../src';
import {
  fakeRuntime,
  type Greeting,
  greetingBlock,
  type Mounted,
  mount,
} from './contract/helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

it.each([false, true])('mounts a block once, preloaded: %s', async (preload) => {
  const mounted = vi.fn();
  function Counting({ settings }: { settings: Greeting }) {
    const [first] = useState(settings.greeting);
    useEffect(() => mounted(), []);
    return <p>{`${first} ${settings.greeting}`}</p>;
  }
  const def = greetingBlock({ component: async () => ({ default: Counting }) });
  const registry = createRegistry();
  registry.register(def);
  if (preload) preloadBlock(def);
  const runtime = fakeRuntime(['core']);
  view = mount();
  for (const greeting of ['one', 'two', 'three']) {
    const node = { id: 'n', type: 'greeting', v: 1, settings: { greeting } } as BlockNode;
    await view.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <BlockBoundary registry={registry} node={node} />
      </BlockRuntimeContext.Provider>,
    );
    expect(view.host.textContent).toBe(`one ${greeting}`);
  }
  expect(mounted).toHaveBeenCalledTimes(1);
});

it('replaces a component whose load failed when the block gets other settings', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const component = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({
      default: ({ settings }: { settings: Greeting }) => <p>{settings.greeting}</p>,
    });
  const registry = createRegistry();
  registry.register(greetingBlock({ component }));
  const runtime = fakeRuntime(['core']);
  view = mount();
  const show = async (greeting: string) => {
    const node = { id: 'n', type: 'greeting', v: 1, settings: { greeting } } as BlockNode;
    await view?.render(
      <BlockRuntimeContext.Provider value={runtime}>
        <BlockBoundary registry={registry} node={node} />
      </BlockRuntimeContext.Provider>,
    );
  };
  await show('one');
  expect(view.host.querySelector('[data-reason="chunk"]')).not.toBeNull();
  await show('two');
  expect(view.host.textContent).toBe('two');
  expect(component).toHaveBeenCalledTimes(2);
  logged.mockRestore();
});
