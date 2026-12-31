// The prefetch of a page whose list names a saved view (QU05.46), with the standard list block and
// the real runtime: what is read ahead has exactly the keys the drawn list then uses, and for a
// reader who is not given the view nothing is read, ahead or later.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedConfig, ResolvedRecordType, ResolvedView } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import type { Expr, ExprNode } from '@erp/records/expr';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AppRuntime,
  createRuntimeQueryClient,
  loadPage,
  openablePages,
  PageView,
} from '../../src/index.ts';
import { type FakeApi, fakeApi, meOf, row } from '../data/helpers.tsx';
import { config, i18n, nav, node, page, settle } from '../render/helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const OTHER = '0190a2c4-0000-7000-8000-000000000002';
const TITLE = '0190a2c4-0000-7000-8000-000000000011';
const QTY = '0190a2c4-0000-7000-8000-000000000012';
const VIEW = '0190a2c4-0000-7000-8000-0000000000c1';

const field = (id: string, type: string, name: string) => ({
  id,
  key: `x_${name}`,
  typeId: TYPE,
  type,
  name: { en: name },
  order: 10,
  readonly: false,
});
const item = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [field(TITLE, 'text', 'Title'), field(QTY, 'number', 'Quantity')],
  access: {
    read: { allow: true },
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
  },
} as unknown as ResolvedRecordType;

const and = (...args: ExprNode[]): Expr => ({ v: 1, root: { op: 'and', args } });
const FEW: ExprNode = { op: 'lt', left: { field: QTY }, right: { value: 9 } };
/** Follows a parameter of the page: it is bound in both places, or the keys differ. */
const NAMED: ExprNode = { op: 'eq', left: { field: TITLE }, right: { var: 'page.name' } };
const many = (count: number): Expr => and(...Array.from({ length: count }, () => FEW));

const view = (over: Partial<ResolvedView> = {}): ResolvedView => ({
  id: VIEW,
  key: 'few_items',
  name: { en: 'Few items' },
  typeId: TYPE,
  filter: { v: 1, root: NAMED },
  sort: [
    // Not a field of the type: neither the prefetch nor the list may ask with it.
    { field: 'created_at', dir: 'asc' },
    { field: QTY, dir: 'desc' },
  ],
  columns: [TITLE, QTY],
  measures: [{ fn: 'sum', field: QTY }],
  ...over,
});
const settings = {
  typeId: TYPE,
  columns: [{ field: TITLE, total: 'count' }],
  filter: { v: 1, root: FEW },
  sort: [{ field: TITLE, dir: 'asc' }],
  pageSize: 10,
  viewId: VIEW,
};
const HREF = '/p/home?name=Ada';

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(async () => {
  await registry.get('list')?.component();
});

function configOf(views: ResolvedView[] | undefined, own: object = settings): ResolvedConfig {
  const list = node('list', own as Record<string, unknown>, { v: 2 });
  const params = [{ name: 'name', type: 'text' as const }];
  return {
    ...config([page('home', 'Home', list, { params })], [nav('i-home', 'Home', 'home')]),
    recordTypes: [item],
    ...(views ? { views } : {}),
  };
}

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0)) await undo();
});
const client = () => {
  const c = createRuntimeQueryClient();
  cleanup.push(() => c.clear());
  return c;
};
const api = () => fakeApi([{ ...row('a', { [TITLE]: 'Ada', [QTY]: 3 }), typeId: TYPE }]);

/** The keys of the record reads in the cache, in one order. */
const keysOf = (c: QueryClient) =>
  c
    .getQueryCache()
    .getAll()
    .map((q) => q.queryKey)
    .filter((k) => k[0] === 'records')
    .map((k) => JSON.stringify(k))
    .sort();
const reads = (fake: FakeApi) => [fake.list, fake.totals].map((fn) => fn.mock.calls.length);

async function ahead(cfg: ResolvedConfig) {
  const fake = api();
  const c = client();
  const rt = { config: cfg, registry, api: fake.api, openable: openablePages(cfg) };
  await loadPage(rt, c, HREF, meOf());
  return { fake, c };
}

/** Draws the page and gives the list as the reader sees it. */
async function drawn(cfg: ResolvedConfig, fake: FakeApi, c: QueryClient) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  cleanup.push(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <AppRuntime
          config={cfg}
          registry={registry}
          api={fake.api}
          queryClient={c}
          location={HREF}
          navigate={vi.fn()}
          fallback={<p>loading</p>}
        >
          <PageView />
        </AppRuntime>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 50 && !host.querySelector('[data-slot="list-block"]'); i++) await settle();
  await settle();
  return host.querySelector('[data-slot="list-block"]');
}

describe('the prefetch of a page with a saved view', () => {
  it('QU05.46: reads ahead exactly the queries the list then makes', async () => {
    const cfg = configOf([view()]);
    const before = await ahead(cfg);
    const bound: ExprNode = { op: 'eq', left: { field: TITLE }, right: { value: 'Ada' } };
    expect(before.fake.list.mock.calls.map(([q]) => q)).toEqual([
      {
        typeId: TYPE,
        filter: and(bound, FEW),
        sort: [{ field: QTY, dir: 'desc' }],
        limit: 10,
      },
    ]);
    expect(before.fake.totals.mock.calls).toHaveLength(1);

    // The same page drawn without a prefetch asks under the same keys, and under no other.
    const fake = api();
    const alone = client();
    const list = await drawn(cfg, fake, alone);
    expect(list?.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(keysOf(before.c)).toHaveLength(2);
    expect(keysOf(alone)).toEqual(keysOf(before.c));
    expect(fake.list.mock.calls[0]?.[0]).toEqual(before.fake.list.mock.calls[0]?.[0]);

    // Drawn after the prefetch it adds no key.
    const keys = keysOf(before.c);
    await drawn(cfg, before.fake, before.c);
    expect(keysOf(before.c)).toEqual(keys);
  });

  it('QU05.46: the same keys when the view leaves the sort and the columns to the list', async () => {
    const { sort: _s, columns: _c, measures: _m, ...bare } = view();
    for (const own of [settings, { typeId: TYPE, viewId: VIEW }]) {
      const cfg = configOf([bare], own);
      const { c } = await ahead(cfg);
      const alone = client();
      await drawn(cfg, api(), alone);
      expect(keysOf(c).length).toBeGreaterThan(0);
      expect(keysOf(alone)).toEqual(keysOf(c));
    }
  });

  it.each([
    ['no views', undefined, 'This view is not available to you'],
    ['another view only', [view({ id: OTHER })], 'This view is not available to you'],
    ['the view of another type', [view({ typeId: OTHER })], 'This list is not available.'],
    [
      'a view with too large a filter',
      [view({ filter: many(100) })],
      'The filter of this view and the filter of this block are too large together.',
    ],
  ])(
    'QU05.46: reads nothing for a reader with %s, ahead or on the page',
    async (_, views, text) => {
      const cfg = configOf(views, { ...settings, filter: many(100) });
      const { fake, c } = await ahead(cfg);
      expect(reads(fake)).toEqual([0, 0]);
      expect(keysOf(c)).toEqual([]);
      const list = await drawn(cfg, fake, c);
      expect(list?.textContent).toBe(text);
      expect(reads(fake)).toEqual([0, 0]);
      expect(keysOf(c)).toEqual([]);
    },
  );
});

const CHOICE = '0190a2c4-0000-7000-8000-000000000013';
const boardItem = {
  ...item,
  fields: [
    ...item.fields,
    { ...field(CHOICE, 'choice', 'Status'), options: [{ id: 'open', label: { en: 'Open' } }] },
  ],
} as unknown as ResolvedRecordType;
const OTHERS = {
  board: { columnFieldId: CHOICE, titleFieldId: TITLE, pageSize: 10 },
  chart: { groupBy: { field: CHOICE }, measure: { fn: 'count' } },
  figure: { measure: { fn: 'count' } },
} as const;

describe.each(Object.entries(OTHERS))('the prefetch of a %s with a saved view', (type, own) => {
  const configWith = (views: ResolvedView[]): ResolvedConfig => {
    const block = node(
      type,
      { typeId: TYPE, viewId: VIEW, filter: settings.filter, ...own },
      { v: 2 },
    );
    const params = [{ name: 'name', type: 'text' as const }];
    return {
      ...config([page('home', 'Home', block, { params })], [nav('i-home', 'Home', 'home')]),
      recordTypes: [boardItem],
      views,
    };
  };
  const show = async (cfg: ResolvedConfig, fake: FakeApi, c: QueryClient) => {
    await registry.get(type)?.component();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    cleanup.push(async () => {
      await act(async () => root.unmount());
      host.remove();
    });
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <AppRuntime
            config={cfg}
            registry={registry}
            api={fake.api}
            queryClient={c}
            location={HREF}
            navigate={vi.fn()}
            fallback={<p>loading</p>}
          >
            <PageView />
          </AppRuntime>
        </I18nextProvider>,
      );
    });
    for (let i = 0; i < 50 && !host.querySelector(`[data-slot="${type}-block"]`); i++) {
      await settle();
    }
    await settle();
    return host.querySelector(`[data-slot="${type}-block"]`);
  };

  it('QU05.46: reads ahead exactly the queries the block then makes', async () => {
    const cfg = configWith([view()]);
    const before = await ahead(cfg);
    const alone = client();
    await show(cfg, api(), alone);
    // The chart's lookup of record names, without ids, holds a place in the cache and asks nothing.
    const read = keysOf(alone).filter((key) => !key.endsWith('"labels",[]]'));
    expect(keysOf(before.c).length).toBeGreaterThan(0);
    expect(read).toEqual(keysOf(before.c));
    expect(read.join()).toContain('Ada');
  });

  it('QU05.46: reads nothing for a reader who is not given the view, ahead or on the page', async () => {
    const cfg = configWith([view({ id: OTHER })]);
    const { fake, c } = await ahead(cfg);
    const shown = await show(cfg, fake, c);
    expect(shown?.textContent).toBe('This view is not available to you');
    expect(reads(fake)).toEqual([0, 0]);
    expect(keysOf(c)).toEqual([]);
  });
});
