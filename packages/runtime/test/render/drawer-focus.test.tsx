// Where the focus is once the drawer is closed: on what opened it, also when the page under it was
// drawn anew meanwhile, and also with the modal window under the drawer or over it.
import type { BlockDefinition } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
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
  testRegistry,
} from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const settings = z.object({ label: z.string() });
/** As the blocks of the platform are: an element that names the block, with what opens in it. */
const openBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'x_open',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  events: ['press'],
  component: async () => ({
    default: ({ id, settings: { label }, emit }) => (
      <div data-block-id={id}>
        <button type="button">{`Before ${label}`}</button>
        <button type="button" onClick={() => emit('press')}>
          {label}
        </button>
      </div>
    ),
  }),
};
const opens = (label: string, what: 'openDrawer' | 'openModal', pageId: string): BlockNode =>
  node('x_open', { label }, { on: { press: { do: what, pageId } } } as Partial<BlockNode>);
const cfg = config(
  [
    page('list', 'List', opens('Open drawer', 'openDrawer', 'side')),
    page('start', 'Start', opens('Open window', 'openModal', 'window')),
    page('side', 'Side', opens('Window over it', 'openModal', 'window')),
    page('window', 'Window', opens('Drawer over it', 'openDrawer', 'side')),
    page('other', 'Other', node('text', { text: 'other' })),
  ],
  [nav('i', 'List', 'list'), nav('j', 'Start', 'start'), nav('k', 'Other', 'other')],
);
const registry = testRegistry();
registry.register(openBlock);
const mount = async (href: string) => {
  app = await mountApp(cfg, href, { registry });
  return app;
};

const drawer = () => document.querySelector('[data-slot="sheet-content"]');
const modal = () => document.querySelector('[data-modal-host]');
const focused = () => document.activeElement;
/** Focuses a button and presses it, as a pointer and the keyboard do; gives the button. */
const press = async (label: string) => {
  const el = button(label);
  await act(async () => el?.focus());
  await click(el);
  return el;
};
/** The focus is given back a task after the closing. */
const quiet = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
const pressEscape = async () => {
  await act(async () => {
    focused()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await quiet();
};
/** A press on what cannot take the focus: a browser takes the focus away from where it was. */
const pressEmpty = (layer: Element | null) =>
  act(async () => {
    layer?.querySelector('h2')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    (focused() as HTMLElement | null)?.blur();
  });
const closeOf = (layer: Element | null) =>
  click([...(layer?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Close'));

describe('the focus after the drawer', () => {
  it('Escape gives it back to what opened the drawer', async () => {
    await mount('/p/list');
    const opener = await press('Open drawer');
    expect(drawer()?.contains(focused())).toBe(true);
    await pressEscape();
    expect(drawer()).toBeNull();
    expect(focused()).toBe(opener);
  });

  it('the close button gives it back to what opened the drawer', async () => {
    await mount('/p/list');
    const opener = await press('Open drawer');
    await closeOf(drawer());
    await quiet();
    expect(drawer()).toBeNull();
    expect(focused()).toBe(opener);
  });

  it('the page under the drawer was drawn anew: its new button has it', async () => {
    const at = await mount('/p/list');
    const opener = await press('Open drawer');
    await at.go('/p/other?drawer=side');
    await at.go('/p/list?drawer=side');
    expect(drawer()).not.toBeNull();
    expect(opener?.isConnected).toBe(false);
    await pressEscape();
    expect(button('Open drawer')).not.toBe(opener);
    expect(focused()).toBe(button('Open drawer'));
  });

  it('a window opened in the drawer gives it back into the drawer, then the drawer to the page', async () => {
    const at = await mount('/p/list');
    const opener = await press('Open drawer');
    const inside = await press('Window over it');
    expect(modal()?.contains(focused())).toBe(true);
    await pressEscape();
    expect(at.href()).toBe('/p/list?drawer=side');
    expect(drawer()?.contains(inside ?? null)).toBe(true);
    expect(focused()).toBe(inside);
    await pressEscape();
    expect(at.href()).toBe('/p/list');
    expect(focused()).toBe(opener);
  });

  it('a drawer opened in the window gives it back into the window', async () => {
    const at = await mount('/p/start');
    await press('Open window');
    const inside = await press('Drawer over it');
    expect(drawer()?.contains(focused())).toBe(true);
    await closeOf(drawer());
    await quiet();
    expect(at.href()).toBe('/p/start?modal=window');
    expect(modal()?.contains(inside ?? null)).toBe(true);
    expect(focused()).toBe(inside);
  });

  it('Escape closes the window under the drawer first: the drawer gives it to the page', async () => {
    const at = await mount('/p/start');
    const opener = await press('Open window');
    await press('Drawer over it');
    await pressEscape();
    expect(at.href()).toBe('/p/start?drawer=side');
    expect(drawer()?.contains(focused())).toBe(true);
    await pressEscape();
    expect(at.href()).toBe('/p/start');
    expect(focused()).toBe(opener);
  });

  it('a press on an empty place in the window keeps what opened the window', async () => {
    const at = await mount('/p/start');
    const opener = await press('Open window');
    await pressEmpty(modal());
    await press('Drawer over it');
    await pressEscape();
    expect(at.href()).toBe('/p/start?drawer=side');
    await pressEscape();
    expect(at.href()).toBe('/p/start');
    expect(focused()).toBe(opener);
  });

  it('a drawer closed over the window gives nothing to the page under the window', async () => {
    const at = await mount('/p/start');
    const opener = await press('Open window');
    await pressEmpty(modal());
    // What cannot take the focus opens the drawer, as a press on it would.
    await at.go('/p/start?modal=window&drawer=side');
    const given: EventTarget[] = [];
    opener?.addEventListener('focus', () => given.push(opener));
    await closeOf(drawer());
    await quiet();
    expect(at.href()).toBe('/p/start?modal=window');
    expect(given).toEqual([]);
    // The window still knows its own opener.
    await closeOf(modal());
    await quiet();
    expect(focused()).toBe(opener);
  });

  it('a second drawer over the same window still leaves the focus to what opened the window', async () => {
    const at = await mount('/p/start');
    const opener = await press('Open window');
    await press('Drawer over it');
    await closeOf(drawer());
    await quiet();
    await press('Drawer over it');
    await pressEscape();
    expect(at.href()).toBe('/p/start?drawer=side');
    await pressEscape();
    expect(at.href()).toBe('/p/start');
    expect(focused()).toBe(opener);
  });

  it('what opened the drawer is gone: no error, and it is in no removed element', async () => {
    const at = await mount('/p/list');
    const opener = await press('Open drawer');
    await at.go('/p/other?drawer=side');
    await pressEscape();
    expect(at.href()).toBe('/p/other');
    expect(h1()).toBe('Other');
    expect(opener?.isConnected).toBe(false);
    expect(focused()).toBe(document.body);
  });

  it('a page opened with the drawer in its address: it closes without an opener', async () => {
    const at = await mount('/p/list?drawer=side');
    expect(drawer()?.contains(focused())).toBe(true);
    await pressEscape();
    expect(at.href()).toBe('/p/list');
    expect(focused()).toBe(document.body);
    // The next one opened by a button is given back as ever.
    const opener = await press('Open drawer');
    await pressEscape();
    expect(focused()).toBe(opener);
  });
});
