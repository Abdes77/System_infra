import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { drawerHref, parseHref } from '../../src/index.ts';
import {
  click,
  config,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  scopeOf,
} from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const pages = [
  page(
    'list',
    'List',
    node(
      'stack',
      { testId: 'list' },
      {
        children: [
          node('scope', {}, { id: 'main' }),
          node(
            'button',
            { label: 'Open' },
            {
              on: {
                press: { do: 'openDrawer', pageId: 'detail', params: { rid: { field: 'id' } } },
              },
            },
          ),
        ],
      },
    ),
    { params: [{ name: 'tab', type: 'text' }] },
  ),
  page('detail', 'Detail', node('scope', {}, { id: 'drawer' }), {
    params: [
      { name: 'rid', type: 'text' },
      { name: 'tab', type: 'text' },
    ],
    vars: [{ name: 'step', type: 'number', initial: 1 }],
  }),
];
const cfg = config(pages, [nav('i', 'List', 'list')]);
const dialog = () => document.querySelector('[role="dialog"]');

describe('the drawer', () => {
  it('opens by the address with its own parameters and closes when the address drops it', async () => {
    app = await mountApp(cfg, '/p/list?tab=one&drawer=detail&drawer.rid=r1&drawer.tab=two');
    expect(h1()).toBe('List');
    expect(dialog()).not.toBeNull();
    expect(dialog()?.querySelector('[data-slot="sheet-title"]')?.textContent).toBe('Detail');
    // The drawer's page has its own parameters and variables; the page below keeps its own.
    expect(scopeOf('drawer')).toMatchObject({
      pageId: 'detail',
      page: { rid: 'r1', tab: 'two' },
      vars: { step: 1 },
    });
    expect(scopeOf('main')).toMatchObject({ pageId: 'list', page: { tab: 'one' } });

    await app.go('/p/list?tab=one');
    expect(dialog()).toBeNull();
    expect(h1()).toBe('List');
  });

  it('closes through its close button by removing the drawer from the address', async () => {
    app = await mountApp(cfg, '/p/list?tab=one&drawer=detail&drawer.rid=r1');
    expect(dialog()).not.toBeNull();
    const close = [...(dialog()?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent?.includes('Close'),
    );
    await click(close);
    expect(app.navigate).toHaveBeenLastCalledWith('/p/list?tab=one');
    expect(dialog()).toBeNull();
  });

  it('gives the focus back to the element that opened it', async () => {
    app = await mountApp(cfg, '/p/list?tab=one');
    const opener = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open');
    await act(async () => opener?.focus());
    await click(opener);
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await app.go('/p/list?tab=one');
    await expect.poll(() => document.activeElement === opener).toBe(true);
  });

  it('moves the focus nowhere when a press on what cannot take it opened it', async () => {
    app = await mountApp(cfg, '/p/list?tab=one');
    const earlier = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open');
    await act(async () => earlier?.focus());
    document.querySelector('h1')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await act(async () => earlier?.blur());
    await app.go('/p/list?tab=one&drawer=detail&drawer.rid=r1');
    expect(dialog()).not.toBeNull();
    await app.go('/p/list?tab=one');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(document.activeElement).toBe(document.body);
  });

  it('shows nothing for a page that does not open', async () => {
    app = await mountApp(
      config(
        [...pages, page('secret', 'Secret', node('text', { text: 'secret' }))],
        cfg.navigation,
      ),
      '/p/list?drawer=secret',
    );
    expect(h1()).toBe('List');
    expect(dialog()).toBeNull();
    expect(document.body.textContent).not.toContain('secret');
  });

  it('replaces only the drawer part of the address', () => {
    const at = parseHref('/p/list?tab=one&drawer=old&drawer.x=1');
    expect(drawerHref(at, 'detail', { rid: 'r2', none: null })).toBe(
      '/p/list?tab=one&drawer=detail&drawer.rid=r2',
    );
    expect(drawerHref(at, null)).toBe('/p/list?tab=one');
  });
});
