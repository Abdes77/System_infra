import { type BlockDefinition, createRegistry } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { PageView, RuntimeShell } from '../../src/index.ts';
import { fakeApi } from '../data/helpers.tsx';
import { config, h1, type MountedApp, mountApp, nav, node, page, settle } from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const settings = z.object({});
const component = vi.fn(async () => ({ default: () => <p>rows block</p> }));
/** A block that declares one list read and one record read. */
const rowsBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'rows',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  data: () => [
    { source: 'records', kind: 'list', typeId: 'task', sort: [], limit: 10 },
    { source: 'records', kind: 'record', typeId: 'task', id: 'a' },
  ],
  component,
};

const pages = [
  page('home', 'Home', node('rows')),
  page(
    'other',
    'Other',
    node(
      'rows',
      {},
      { visibleWhen: { v: 1, root: { op: 'eq', left: { value: 1 }, right: { value: 2 } } } },
    ),
  ),
];
const navigation = [nav('i-home', 'Home', 'home'), nav('i-other', 'Other', 'other')];

async function mount(api = fakeApi()) {
  const registry = createRegistry();
  registry.register(rowsBlock);
  app = await mountApp(config(pages, navigation), '/p/other', {
    api: api.api,
    registry,
    children: (
      <RuntimeShell
        user={{ name: 'Ada' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Mobile sidebar"
        closeLabel="Close"
      >
        <PageView />
      </RuntimeShell>
    ),
  });
  return api;
}

const link = (href: string) => document.querySelector(`[data-slot="sidebar"] a[href="${href}"]`);

describe('prefetch of a page from its navigation item', () => {
  it('loads the block chunk and reads the declared data when the link is hovered', async () => {
    const api = await mount();
    expect(h1()).toBe('Other');
    expect(component).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();

    await act(async () => {
      link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
    expect(component).toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledTimes(1);

    // A second hover finds fresh answers and asks for nothing again.
    await act(async () => {
      link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
    expect(api.list).toHaveBeenCalledTimes(1);

    // The click shows the page from the cache: the block's own read starts from the same key.
    await act(async () => (link('/p/home') as HTMLElement).click());
    await settle();
    expect(h1()).toBe('Home');
    expect(document.body.textContent).toContain('rows block');
  });

  it('also runs on focus', async () => {
    const api = await mount();
    await act(async () => {
      link('/p/home')?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      (link('/p/home') as HTMLElement).focus();
    });
    await settle();
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a block that is not visible', async () => {
    const api = await mount();
    await act(async () => {
      link('/p/other')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
    expect(api.list).not.toHaveBeenCalled();
  });
});
