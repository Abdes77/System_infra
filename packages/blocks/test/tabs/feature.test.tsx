// A tab whose content needs a feature is offered only to a company that has it.
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { tabsBlock } from '../../src/blocks/tabs/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { listRuntime, wait } from '../list/helpers.tsx';

const FEATURE = 'records.comments';
const settings = {
  variable: 'tab',
  tabs: [
    { id: 'locked', label: { en: 'Locked' }, feature: FEATURE },
    { id: 'one', label: { en: 'First' } },
    { id: 'activity', label: { en: 'Activity' }, feature: FEATURE },
    { id: 'two', label: { en: 'Second' } },
  ],
};
const slots = {
  locked: <p>Panel locked</p>,
  one: <p>Panel one</p>,
  activity: <p>Panel activity</p>,
  two: <p>Panel two</p>,
};

let view: Mounted;
beforeAll(async () => {
  await tabsBlock.component();
});
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

async function show(
  options: { features?: string[]; vars?: Record<string, string>; tabs?: unknown[] } = {},
) {
  const rt = listRuntime();
  const set = vi.fn();
  const scope = rt.runtime.usePageScope();
  rt.runtime.features = options.features ?? ['core'];
  rt.runtime.usePageScope = () => ({
    ...scope,
    scope: { ...scope.scope, vars: options.vars ?? {} },
    setVariable: set,
  });
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const node = {
    id: '0190a2c4-0000-7000-8000-0000000000c2',
    type: 'tabs',
    v: 1,
    settings: options.tabs ? { ...settings, tabs: options.tabs } : settings,
  };
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node as BlockNode} slots={slots} />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
  return set;
}
const tabs = () => [...view.host.querySelectorAll<HTMLElement>('[role="tab"]')];
const names = () => tabs().map((t) => t.textContent);
const panel = () => view.host.querySelector('[role="tabpanel"]')?.textContent;

describe('tabs block: a tab that needs a feature', () => {
  it('does not offer it without the feature and opens the first shown one', async () => {
    await show({ vars: { tab: 'activity' } });
    expect(names()).toEqual(['First', 'Second']);
    expect(panel()).toBe('Panel one');
  });

  it('offers it with the feature', async () => {
    await show({ features: ['core', FEATURE], vars: { tab: 'activity' } });
    expect(names()).toEqual(['Locked', 'First', 'Activity', 'Second']);
    expect(panel()).toBe('Panel activity');
  });

  it('does not take a hidden tab from the address', async () => {
    window.history.replaceState(null, '', '/?tab=activity');
    const set = await show();
    expect(set).not.toHaveBeenCalled();
    expect(panel()).toBe('Panel one');
  });

  it('moves over the shown tabs only with the arrow keys', async () => {
    const set = await show();
    const press = (key: string) =>
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      );
    tabs()[0]?.focus();
    press('ArrowRight');
    expect(set).toHaveBeenLastCalledWith('tab', 'two');
    press('ArrowRight');
    expect(set).toHaveBeenLastCalledWith('tab', 'one');
    press('End');
    expect(set).toHaveBeenLastCalledWith('tab', 'two');
  });

  it('shows nothing when no tab is left', async () => {
    await show({ tabs: [{ id: 'locked', label: { en: 'Locked' }, feature: FEATURE }] });
    expect(view.host.querySelector('[data-slot="tabs-block"]')).toBeNull();
    expect(view.host.textContent).toBe('');
  });

  it('scrolls the chosen tab into view inside the row only', async () => {
    const box = (left: number, right: number) => ({ left, right }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return this.getAttribute('role') === 'tablist' ? box(0, 100) : box(120, 180);
    });
    await show({ vars: { tab: 'two' } });
    expect(view.host.querySelector('[role="tablist"]')?.scrollLeft).toBe(80);
  });
});
