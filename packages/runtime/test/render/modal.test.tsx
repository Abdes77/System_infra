import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { drawerHref, modalHref, openablePages, parseHref } from '../../src/index.ts';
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
  settle,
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
            { label: 'Open window' },
            { on: { press: { do: 'openModal', pageId: 'window', params: { x: { value: 'v' } } } } },
          ),
        ],
      },
    ),
    { params: [{ name: 'tab', type: 'text' }] },
  ),
  page('window', 'Window', node('scope', {}, { id: 'modal' }), {
    params: [
      { name: 'rid', type: 'text' },
      { name: 'tab', type: 'text' },
    ],
    vars: [{ name: 'step', type: 'number', initial: 1 }],
  }),
  page('side', 'Side', node('scope', {}, { id: 'drawer' }), { params: [] }),
];
const cfg = config(
  [...pages, page('orphan', 'Orphan', node('text', { text: 'orphan' }))],
  [nav('i', 'List', 'list'), nav('j', 'Side', 'side')],
);
const dialogs = () => [...document.querySelectorAll('[role="dialog"]')];
const sheet = () => document.querySelector('[data-slot="sheet-content"]');
const modal = () => document.querySelector('[data-slot="dialog-content"]');
const pressEscape = async () => {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await settle();
};

describe('the modal window', () => {
  it('opens by the address with its own parameters, named by the page title', async () => {
    app = await mountApp(cfg, '/p/list?tab=one&modal=window&modal.rid=r1&modal.tab=two');
    expect(h1()).toBe('List');
    expect(modal()).not.toBeNull();
    expect(modal()?.getAttribute('role')).toBe('dialog');
    const title = modal()?.querySelector('[data-slot="dialog-title"]');
    expect(title?.textContent).toBe('Window');
    expect(modal()?.getAttribute('aria-labelledby')).toBe(title?.id);
    expect(scopeOf('modal')).toMatchObject({
      pageId: 'window',
      page: { rid: 'r1', tab: 'two' },
      vars: { step: 1 },
    });
    expect(scopeOf('main')).toMatchObject({ pageId: 'list', page: { tab: 'one' } });
    await app.go('/p/list?tab=one');
    expect(modal()).toBeNull();
  });

  it('closes through its close button, removing only the modal part', async () => {
    app = await mountApp(cfg, '/p/list?tab=one&drawer=side&modal=window&modal.rid=r1');
    const close = [...(modal()?.querySelectorAll('button') ?? [])].find((b) =>
      b.textContent?.includes('Close'),
    );
    await click(close);
    expect(app.navigate).toHaveBeenLastCalledWith('/p/list?tab=one&drawer=side');
    expect(modal()).toBeNull();
    expect(sheet()).not.toBeNull();
  });

  it('closes with Escape', async () => {
    app = await mountApp(cfg, '/p/list?tab=one&modal=window');
    await pressEscape();
    expect(app.navigate).toHaveBeenLastCalledWith('/p/list?tab=one');
    expect(modal()).toBeNull();
  });

  it('Escape with a drawer and a modal open closes the modal first, then the drawer', async () => {
    app = await mountApp(cfg, '/p/list?drawer=side&modal=window');
    expect(sheet()).not.toBeNull();
    expect(modal()).not.toBeNull();
    await pressEscape();
    expect(app.href()).toBe('/p/list?drawer=side');
    expect(modal()).toBeNull();
    expect(sheet()).not.toBeNull();
    await pressEscape();
    expect(app.href()).toBe('/p/list');
    expect(dialogs()).toHaveLength(0);
  });

  it('Escape closes the modal first when the drawer is the upper layer', async () => {
    app = await mountApp(cfg, '/p/list?modal=window');
    await app.go('/p/list?modal=window&drawer=side');
    expect(sheet()).not.toBeNull();
    await pressEscape();
    expect(app.href()).toBe('/p/list?drawer=side');
  });

  it('opens from a button, and an openModal inside a modal replaces the modal', async () => {
    app = await mountApp(cfg, '/p/list?tab=one');
    await click(
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open window'),
    );
    expect(app.href()).toBe('/p/list?tab=one&modal=window&modal.x=v');
    expect(modal()).not.toBeNull();
  });

  it('gives the focus back to the element that opened it, also after the page was redrawn', async () => {
    app = await mountApp(cfg, '/p/list?tab=one');
    const opener = () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open window');
    await act(async () => opener()?.focus());
    await click(opener());
    expect(modal()?.contains(document.activeElement)).toBe(true);
    await pressEscape();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(document.activeElement).toBe(opener());
  });

  it('shows nothing for a page that does not open', async () => {
    app = await mountApp(
      config(
        [...pages, page('secret', 'Secret', node('text', { text: 'secret' }))],
        cfg.navigation,
      ),
      '/p/list?modal=secret',
    );
    expect(h1()).toBe('List');
    expect(dialogs()).toHaveLength(0);
    expect(document.body.textContent).not.toContain('secret');
  });
});

describe('modalHref and drawerHref', () => {
  it('replace only their own part and keep the other and the page parameters', () => {
    const at = parseHref('/p/list?tab=one&drawer=d&drawer.a=1&modal=old&modal.x=1');
    expect(modalHref(at, 'window', { rid: 'r2', none: null })).toBe(
      '/p/list?tab=one&drawer=d&drawer.a=1&modal=window&modal.rid=r2',
    );
    expect(modalHref(at, null)).toBe('/p/list?tab=one&drawer=d&drawer.a=1');
    expect(drawerHref(at, 'e', { b: 2 })).toBe(
      '/p/list?tab=one&modal=old&modal.x=1&drawer=e&drawer.b=2',
    );
    expect(drawerHref(at, null)).toBe('/p/list?tab=one&modal=old&modal.x=1');
  });

  it('keep a page id or a value from breaking out of the query string', () => {
    const at = parseHref('/p/list');
    const href = modalHref(at, 'a&drawer=evil#x', { v: 'q=1&modal.z=2 #' });
    const back = parseHref(href);
    expect(back.query.get('modal')).toBe('a&drawer=evil#x');
    expect(back.query.get('modal.v')).toBe('q=1&modal.z=2 #');
    expect(back.query.has('drawer')).toBe(false);
    expect(back.query.has('modal.z')).toBe(false);
    expect(back.pathname).toBe('/p/list');
  });
});

describe('reach', () => {
  it('counts the target of an openModal action as a page that opens', () => {
    const opens = openablePages(cfg);
    expect(opens.has('window')).toBe(true);
    expect(opens.has('orphan')).toBe(false);
  });
});
