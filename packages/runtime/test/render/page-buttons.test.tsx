// The head of a page and its buttons (TUI01S05): `PageView` draws the title with the place for the
// buttons, a block of the page fills it, and a page in a drawer or a window keeps its own. The
// window gives the focus back to a button that stands in the title row.
import type { BlockDefinition } from '@erp/blocks';
import { AppShell, MainAction, PageAction } from '@erp/ui';
import { act, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { PageView } from '../../src/index.ts';
import {
  button,
  click,
  config,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
  testRegistry,
} from './helpers.tsx';

let app: MountedApp | undefined;
const wide = window.innerWidth;
const setWidth = (value: number) =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  setWidth(wide);
});

const settings = z.object({ name: z.string() });
/** A block with a main button and a further one; the main one fires `press`. */
const actionsBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'x_buttons',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  events: ['press'],
  component: async () => ({
    default: ({ id, settings: { name }, emit }) => (
      <div data-slot="x-buttons" data-block-id={id}>
        <MainAction onClick={() => emit('press')}>{`Save ${name}`}</MainAction>
        <PageAction>{`PDF ${name}`}</PageAction>
      </div>
    ),
  }),
};
const buttons = (name: string, press?: object) =>
  node('x_buttons', { name }, press ? ({ on: { press } } as never) : {});
const cfg = config(
  [
    page('deal', 'Deal', buttons('deal', { do: 'openModal', pageId: 'window' })),
    page('side', 'Side', buttons('side')),
    page('window', 'Window', buttons('window')),
    page(
      'links',
      'Links',
      node('button', { label: 'x' }, {
        on: { press: { do: 'openDrawer', pageId: 'side' } },
      } as never),
    ),
  ],
  [nav('i', 'Deal', 'deal'), nav('l', 'Links', 'links')],
);

const shell = (children: ReactNode) => (
  <AppShell
    nav={[]}
    user={{ name: 'Sam Lee' }}
    toggleLabel="Toggle"
    sidebarTitle="Sidebar"
    sidebarDescription="Sidebar"
    closeLabel="Close"
  >
    {children}
  </AppShell>
);

/** The app as the client draws it, or with the shell around the drawer and the window too. */
async function open(href: string, hostsInShell = false) {
  const registry = testRegistry();
  registry.register(actionsBlock);
  app = await mountApp(cfg, href, {
    registry,
    ...(hostsInShell ? { around: shell } : { children: shell(<PageView />) }),
  });
  return app;
}
const slotOf = (name: string) => button(name)?.parentElement?.getAttribute('data-slot');

describe('the head of a page', () => {
  it('has the title and the buttons its block gives; the next page has its own', async () => {
    await open('/p/deal');
    expect(h1()).toBe('Deal');
    const head = document.querySelector('[data-slot="page-header"]');
    expect(head?.closest('[data-slot="page"]')).not.toBeNull();
    expect(head?.contains(button('Save deal') ?? null)).toBe(true);
    expect([slotOf('Save deal'), slotOf('PDF deal')]).toEqual([
      'page-actions-main',
      'page-actions-page',
    ]);
    await app?.go('/p/side');
    expect(button('Save deal')).toBeUndefined();
    expect(slotOf('Save side')).toBe('page-actions-main');
    await app?.go('/p/links');
    expect(h1()).toBe('Links');
    expect(document.querySelectorAll('[data-action-place] button')).toHaveLength(0);
  });

  it('the main button is in the bar on a phone', async () => {
    setWidth(390);
    await open('/p/deal');
    expect([slotOf('Save deal'), slotOf('PDF deal')]).toEqual([
      'page-actions-bar',
      'page-actions-page',
    ]);
  });

  it('a page that is not there has the same head', async () => {
    await open('/p/gone');
    const head = document.querySelector('[data-slot="page-not-found"] [data-slot="page-header"]');
    expect(head?.textContent).toBe('Page not found');
  });
});

describe.each([
  ['a drawer', 'drawer', 'side', 'sheet-content'],
  ['a window', 'modal', 'window', 'dialog-content'],
])('%s over the page', (_, param, name, content) => {
  it.each([
    ['desktop', 1200, 'page-actions-main', false],
    ['phone', 390, 'page-actions-bar', false],
    ['desktop, drawn inside the shell', 1200, 'page-actions-main', true],
    ['phone, drawn inside the shell', 390, 'page-actions-bar', true],
  ])('keeps its buttons, and the page keeps its own (%s)', async (_, width, place, inShell) => {
    setWidth(width);
    await open(`/p/deal?${param}=${name}`, inShell);
    for (const label of [`Save ${name}`, `PDF ${name}`]) {
      expect(slotOf(label)).toBe('x-buttons');
      expect(button(label)?.closest(`[data-slot="${content}"]`)).not.toBeNull();
    }
    expect(slotOf('Save deal')).toBe(place);
  });
});

it('a window opened from the title row gives the focus back, also to a button drawn anew', async () => {
  await open('/p/deal');
  const dialog = () => document.querySelector('[data-slot="dialog-content"]');
  const close = async () => {
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    await settle();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(dialog()).toBeNull();
  };
  await act(async () => button('Save deal')?.focus());
  await click(button('Save deal'));
  expect(dialog()?.contains(document.activeElement)).toBe(true);
  await close();
  expect(document.activeElement).toBe(button('Save deal'));

  // The page is drawn anew while the window is open: the noted button is another one.
  await click(button('Save deal'));
  const before = button('Save deal');
  await app?.go('/p/side?modal=window');
  await app?.go('/p/deal?modal=window');
  expect(button('Save deal')).not.toBe(before);
  await close();
  expect(document.activeElement).toBe(button('Save deal'));
});
