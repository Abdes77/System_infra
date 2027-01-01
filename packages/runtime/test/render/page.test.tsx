import { type BlockDefinition, createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { Expr } from '@erp/records/expr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openablePages, pageHref, parseHref, readParams } from '../../src/index.ts';
import { meOf } from '../data/helpers.tsx';
import {
  button,
  click,
  config,
  fakeApi,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  scopeOf,
  testRegistry,
} from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  vi.restoreAllMocks();
});

const ID = '0190f200-0000-7000-8000-000000000101';

describe('pages', () => {
  it('reads the declared parameters from the query string by their types', async () => {
    const params = [
      { name: 'q', type: 'text' as const },
      { name: 'n', type: 'number' as const },
      { name: 'flag', type: 'boolean' as const },
      { name: 'd', type: 'date' as const },
      { name: 'bad', type: 'date' as const },
      { name: 'rid', type: 'id' as const },
      { name: 'missing', type: 'text' as const, required: true },
    ];
    const p = page('search', 'Search', node('scope', {}, { id: 's' }), { params });
    app = await mountApp(
      config([p], [nav('i', 'Search', 'search')]),
      `/p/search?q=hello%20world&n=42&flag=true&d=2026-02-28&bad=2026-02-30&rid=${ID}&other=1`,
    );
    expect(h1()).toBe('Search');
    expect(scopeOf('s')).toEqual({
      pageId: 'search',
      page: {
        q: 'hello world',
        n: 42,
        flag: true,
        d: '2026-02-28',
        bad: null,
        rid: ID,
        missing: null,
      },
      vars: {},
      user: { id: 'u1' },
    });
    // A changed address gives the page its new parameters.
    await app.go('/p/search?n=x&flag=no&rid=NOT-AN-ID');
    expect(scopeOf('s').page).toMatchObject({ n: null, flag: null, rid: null, q: null });
  });

  it('sets a block under another block apart from it, whatever gap the upper one has', async () => {
    const root = node('stack', {}, { id: 'root', children: [node('scope', {}, { id: 's' })] });
    app = await mountApp(config([page('p', 'P', root)], [nav('i', 'P', 'p')]), '/p/p');
    expect(document.querySelector('[data-slot="page"]')?.className).toContain(
      '[&_[data-block-id]>[data-block-id]]:mt-4',
    );
  });

  it('seeds variables from their defaults; setVariable changes what visibleWhen shows', async () => {
    const tabIsB: Expr = {
      v: 1,
      root: { op: 'eq', left: { var: 'vars.tab' }, right: { value: 'b' } },
    };
    const root = node(
      'stack',
      { testId: 'root' },
      {
        id: 'root',
        children: [
          node('scope', {}, { id: 's' }),
          node(
            'button',
            { label: 'Show B' },
            {
              on: { press: { do: 'setVariable', name: 'tab', value: { value: 'b' } } },
            },
          ),
          node(
            'button',
            { label: 'Pick' },
            {
              id: 'pick',
              on: { press: { do: 'setVariable', name: 'count', value: { field: 'n' } } },
              settings: { label: 'Pick', payload: { n: 7 } },
            },
          ),
          node('text', { text: 'Tab B' }, { id: 'b', visibleWhen: tabIsB }),
        ],
      },
    );
    const p = page('tabs', 'Tabs', root, {
      vars: [
        { name: 'tab', type: 'text', initial: 'a' },
        { name: 'count', type: 'number' },
      ],
    });
    app = await mountApp(config([p], [nav('i', 'Tabs', 'tabs')]), '/p/tabs');
    expect(scopeOf('s').vars).toEqual({ tab: 'a', count: null });
    expect(document.querySelector('[data-testid="text-b"]')).toBeNull();

    await click(button('Show B'));
    expect(scopeOf('s').vars).toEqual({ tab: 'b', count: null });
    expect(document.querySelector('[data-testid="text-b"]')?.textContent).toBe('Tab B');

    await click(button('Pick'));
    expect(scopeOf('s').vars).toEqual({ tab: 'b', count: 7 });
  });

  it('"Reset" of a parameter bar that is drawn again after a publish puts back the start', async () => {
    const isOpen: Expr = {
      v: 1,
      root: { op: 'eq', left: { var: 'vars.tab' }, right: { value: 'bar' } },
    };
    const go = (tab: string) =>
      node(
        'button',
        { label: tab },
        { on: { press: { do: 'setVariable', name: 'tab', value: { value: tab } } } },
      );
    /** The same page in another configuration: a new object, as after a publish. */
    const conf = () => {
      const bar = node(
        'report.params',
        { items: [{ kind: 'text', var: 'word', label: { en: 'Word' } }] },
        { visibleWhen: isOpen },
      );
      const write = node(
        'button',
        { label: 'write' },
        { on: { press: { do: 'setVariable', name: 'word', value: { value: 'mine' } } } },
      );
      const children = [bar, write, go('bar'), go('other'), node('scope', {}, { id: 's' })];
      const p = page('report', 'Report', node('stack', { testId: 'root' }, { children }), {
        vars: [
          { name: 'tab', type: 'text', initial: 'bar' },
          { name: 'word', type: 'text', initial: 'start' },
        ],
      });
      return config([p], [nav('i', 'Report', 'report')]);
    };
    const standard = createRegistry();
    registerStandardBlocks(standard);
    const registry = testRegistry();
    registry.register(standard.get('report.params') as BlockDefinition<unknown>);
    const { api: client, me } = fakeApi();
    me.mockImplementation(async () => ({ ...meOf(), features: ['core', 'reports.pages'] }));
    app = await mountApp(conf(), '/p/report', { registry, api: client });
    await vi.waitFor(() => expect(document.querySelector('search')).not.toBeNull());
    await click(button('write'));
    await click(button('other'));
    await app.configure(conf());
    await click(button('bar'));
    expect(scopeOf('s').vars).toMatchObject({ word: 'mine' });
    await click(button('Reset'));
    expect(scopeOf('s').vars).toMatchObject({ word: 'start' });
  });

  it('renders children and named slots, and a placeholder for an unknown block type', async () => {
    const root = node(
      'stack',
      { testId: 'root' },
      {
        children: [
          node('no.such-block', { anything: true }, { id: 'unknown' }),
          node(
            'columns',
            {},
            {
              slots: {
                start: [node('text', { text: 'left side' }, { id: 'l' })],
                end: [node('text', { text: 'right side' }, { id: 'r' })],
              },
            },
          ),
        ],
      },
    );
    app = await mountApp(config([page('p', 'Page', root)], [nav('i', 'P', 'p')]), '/p/p');
    const placeholder = document.querySelector('[data-slot="block-placeholder"]');
    expect(placeholder?.getAttribute('data-reason')).toBe('unknown');
    expect(placeholder?.getAttribute('data-block-type')).toBe('no.such-block');
    expect(placeholder?.textContent).toContain('no.such-block');
    // The rest of the page keeps working.
    expect(document.querySelector('[data-testid="slot-start"]')?.textContent).toBe('left side');
    expect(document.querySelector('[data-testid="slot-end"]')?.textContent).toBe('right side');
  });

  it('hides a block whose condition cannot be evaluated without a record', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const byField: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'title' }, right: { value: 'x' } },
    };
    const root = node(
      'stack',
      { testId: 'root' },
      {
        children: [
          node('text', { text: 'hidden' }, { id: 'h', visibleWhen: byField }),
          node('text', { text: 'shown' }, { id: 'v' }),
        ],
      },
    );
    app = await mountApp(config([page('p', 'Page', root)], [nav('i', 'P', 'p')]), '/p/p');
    expect(document.querySelector('[data-testid="text-h"]')).toBeNull();
    expect(document.querySelector('[data-testid="text-v"]')?.textContent).toBe('shown');
    expect(warn).toHaveBeenCalled();
  });

  it('opens a page linked by the navigation or named by an action of a page that opens', async () => {
    const pages = [
      page(
        'home',
        'Home',
        node(
          'button',
          { label: 'Go' },
          {
            on: { press: { do: 'openPage', pageId: 'detail' } },
          },
        ),
      ),
      page(
        'detail',
        'Detail',
        node(
          'button',
          { label: 'More' },
          {
            on: { press: { do: 'openDrawer', pageId: 'more' } },
          },
        ),
      ),
      page('more', 'More', node('text', { text: 'more' })),
      page('hidden', 'Hidden', node('text', { text: 'secret' })),
      page(
        'orphan',
        'Orphan',
        node(
          'button',
          { label: 'X' },
          {
            on: { press: { do: 'openPage', pageId: 'hidden' } },
          },
        ),
      ),
    ];
    const cfg = config(pages, [nav('i', 'Home', 'home')]);
    expect([...openablePages(cfg)].sort()).toEqual(['detail', 'home', 'more']);

    app = await mountApp(cfg, '/p/detail');
    expect(h1()).toBe('Detail');
    await app.go('/p/more');
    expect(h1()).toBe('More');
    for (const id of ['hidden', 'orphan', 'nope']) {
      await app.go(`/p/${id}`);
      expect(h1()).toBe('Page not found');
      expect(document.body.textContent).not.toContain('secret');
    }
  });

  it('opens the home page of the configuration although no navigation item links to it', async () => {
    const pages = [
      page('dash', 'Dashboard', node('text', { text: 'dash' })),
      page(
        'home',
        'Home',
        node('button', { label: 'Go' }, { on: { press: { do: 'openPage', pageId: 'deep' } } }),
      ),
      page('deep', 'Deep', node('text', { text: 'deep' })),
      page('hidden', 'Hidden', node('text', { text: 'secret' })),
    ];
    const without = config(pages, [nav('i', 'Dashboard', 'dash')]);
    expect([...openablePages(without)].sort()).toEqual(['dash']);
    const cfg = { ...without, homePageId: 'home' };
    // The home page opens, and so does what its actions name; nothing else changes.
    expect([...openablePages(cfg)].sort()).toEqual(['dash', 'deep', 'home']);
    // A home page the configuration does not hold opens nothing.
    expect([...openablePages({ ...without, homePageId: 'nope' })].sort()).toEqual(['dash']);

    app = await mountApp(cfg, '/p/home');
    expect(h1()).toBe('Home');
    await app.go('/p/hidden');
    expect(h1()).toBe('Page not found');
    await app.go('/p/home');
    expect(h1()).toBe('Home');
  });

  it('builds and reads addresses', () => {
    expect(pageHref('p', { a: 'x y', n: 3, b: false, none: null })).toBe('/p/p?a=x+y&n=3&b=false');
    const { pathname, query } = parseHref('/p/p?a=x+y&n=3');
    expect(pathname).toBe('/p/p');
    expect(
      readParams(
        [
          { name: 'a', type: 'text' },
          { name: 'n', type: 'number' },
        ],
        query,
      ),
    ).toEqual({
      a: 'x y',
      n: 3,
    });
  });
});
