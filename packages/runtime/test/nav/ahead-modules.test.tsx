// A view of a module that a page declares (`DataNeed` with `source: 'module'`; design part 60, Q60.29)
// is read when the page is about to open: under the key its hook reads, once, after the catalogue is
// there. Through the menu of a mounted app, and through `loadPage` and `prefetchPage` alone.
import {
  type BlockDefinition,
  createRegistry,
  type DataNeed,
  type RowsState,
  useModuleRow,
  useRows,
} from '@erp/blocks';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { clearClient } from '../../src/data/cache.ts';
import { ME_KEY, moduleQueryKey, moduleViewKey } from '../../src/data/keys.ts';
import {
  createRuntimeQueryClient,
  loadPage,
  openablePages,
  type PageSource,
  PageView,
  PREFETCH_STALE_MS,
  prefetchPage,
  type RuntimeApi,
  RuntimeShell,
} from '../../src/index.ts';
import { deferred, fakeApi, meOf } from '../data/helpers.tsx';
import { refusal, type ViewServer, viewEntry, viewRow, viewServer } from '../modules/stand-in.ts';
import {
  config,
  h1,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
} from '../render/helpers.tsx';

const catalogue = vi.hoisted(() => ({
  entries: [] as unknown[],
  loads: 0,
  /** Loads of the code over it, a chunk of its own. */
  code: 0,
  /** A load that has not come yet. */
  waits: undefined as Promise<void> | undefined,
}));
vi.mock('../../../module-registry/src/catalogue.json', async () => {
  catalogue.loads += 1;
  await catalogue.waits;
  return { default: catalogue.entries };
});
vi.mock('../../src/data/modules/access.ts', (original) => {
  catalogue.code += 1;
  return original();
});

const VIEWS = [
  viewEntry('people.list'),
  viewEntry('people.managed', { grant: 'manageMembers' }),
  viewEntry('people.sold', { feature: 'people.extra' }),
  viewEntry('people.old', { retired: true }),
  viewEntry('people.seats', { kind: 'one' }),
];
catalogue.entries.push(...VIEWS);

// ---------- a block over a view, and one over records ----------

type Query = Omit<Extract<DataNeed, { source: 'module' }>, 'source' | 'kind'>;
const settings = z.object({ need: z.custom<Query>() });
/** Every state the block over a view drew. */
let drawn: RowsState[] = [];
const peopleBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'people',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  data: ({ need }) => [{ source: 'module', kind: 'list', ...need }],
  component: async () => ({
    default: ({ settings: { need } }) => {
      const { view, params, filter, sort, limit } = need;
      const state = useRows({ view, ...(params && { params }) }, { filter, sort, pageSize: limit });
      drawn.push(state);
      return <p>{state.rows.map((r) => String(r.values.name)).join(', ')}</p>;
    },
  }),
};
const seatsBlock: BlockDefinition<z.infer<typeof settings>> = {
  ...peopleBlock,
  type: 'seats',
  data: ({ need }) => [{ source: 'module', kind: 'one', ...need }],
  component: async () => ({
    default: ({ settings: { need } }) => (
      <p>{String(useModuleRow({ view: need.view }).row?.values.name)}</p>
    ),
  }),
};
const recordsBlock: BlockDefinition<z.infer<typeof settings>> = {
  ...peopleBlock,
  type: 'records',
  data: () => [
    { source: 'records', kind: 'list', typeId: 'task', sort: [], limit: 10 },
    { source: 'records', kind: 'totals', typeId: 'task', measures: [{ fn: 'count' }] },
  ],
  component: async () => ({ default: () => <p>records</p> }),
};
const registry = createRegistry();
for (const def of [peopleBlock, seatsBlock, recordsBlock]) registry.register(def);

const LIST: Query = {
  view: 'people.list',
  filter: {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'ne', left: { field: 'name' }, right: { value: 'Name z' } },
        { op: 'eq', left: { field: 'gone' }, right: { value: 'x' } },
      ],
    },
  },
  sort: [
    { field: 'gone', dir: 'asc' },
    { field: 'name', dir: 'desc' },
  ],
  limit: 2,
};
const over = (type: string, need: Query) => node(type, { need });
const pages = [
  page('home', 'Home', over('records', { view: '' })),
  page('people', 'People', over('people', LIST)),
  page('seats', 'Seats', over('seats', { view: 'people.seats' })),
  page('both', 'Both', over('people', { view: 'people.list' })),
  ...['managed', 'sold', 'old', 'seats', 'nothing'].map((name) =>
    page(`no-${name}`, name, over('people', { view: `people.${name}` })),
  ),
];
const cfg = config(
  pages,
  pages.map(({ id }) => nav(`i-${id}`, id, id)),
);

let server: ViewServer;
let records: ReturnType<typeof fakeApi>;
let app: MountedApp | undefined;
const clients: QueryClient[] = [];
const newClient = (): QueryClient => {
  const client = createRuntimeQueryClient();
  clients.push(client);
  return client;
};
const api = (over: Partial<RuntimeApi> = {}): RuntimeApi => ({
  ...records.api,
  call: server.call,
  ...over,
});
const source = (of: RuntimeApi = api()): PageSource => ({
  config: cfg,
  registry,
  api: of,
  openable: openablePages(cfg),
});
const quiet = async () => {
  await act(async () => vi.dynamicImportSettled());
  await settle();
};

beforeEach(() => {
  server = viewServer(VIEWS, {
    'people.list': ['a', 'b', 'c'].map((id) => viewRow(id)),
    'people.seats': [viewRow('seats', { name: '3 of 5' })],
  });
  records = fakeApi();
  drawn = [];
});
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  for (const client of clients.splice(0)) client.clear();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

const open = async (href: string, of?: RuntimeApi) => {
  app = await mountApp(cfg, href, {
    api: of ?? api(),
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
  await quiet();
};
const link = (id: string) =>
  document.querySelector<HTMLElement>(`[data-slot="sidebar"] a[href="/p/${id}"]`);
const hover = async (id: string) => {
  await act(async () => {
    link(id)?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
  });
  await quiet();
};
const click = async (id: string) => {
  await act(async () => link(id)?.click());
  await quiet();
};
/** What the block asks: the part of its question the view can answer. */
const ASKED = {
  params: {},
  filter: {
    v: 1,
    root: { op: 'and', args: [{ op: 'ne', left: { field: 'name' }, right: { value: 'Name z' } }] },
  },
  sort: [{ column: 'name', dir: 'desc' }],
  limit: 2,
};

describe('a page over a view', () => {
  // First in this file: a module that was loaded stays loaded.
  it('a page without one asks what it asked before, and loads no catalogue', async () => {
    const without = records;
    await loadPage(source(without.api), newClient(), '/p/home', meOf());
    const before = [without.list.mock.calls, without.totals.mock.calls];
    records = fakeApi();
    await loadPage(source(), newClient(), '/p/home', meOf());
    expect([records.list.mock.calls, records.totals.mock.calls]).toEqual(before);
    expect(records.list).toHaveBeenCalledTimes(1);
    await open('/p/home');
    await hover('home');
    expect(server.count()).toBe(0);
    expect(catalogue.loads).toBe(0);
    expect(catalogue.code).toBe(0);
  });

  it('is read after the catalogue came, and a client given to somebody else meanwhile is left', async () => {
    const coming = deferred<void>();
    catalogue.waits = coming.promise;
    const [client, left] = [newClient(), newClient()];
    left.setQueryData(ME_KEY, meOf());
    const loading = loadPage(source(), client, '/p/people', meOf());
    const other = loadPage(source(), left, '/p/people');
    await vi.waitFor(() => expect(catalogue.loads).toBe(1));
    await settle();
    expect(server.count()).toBe(0);
    clearClient(left, false);
    left.setQueryData(ME_KEY, meOf({ user: 'u2' }));
    coming.resolve();
    await Promise.all([loading, other]);
    expect(server.count()).toBe(1);
    expect(client.getQueriesData({ queryKey: moduleViewKey('t1', 'people.list') })).toHaveLength(1);
    expect(left.getQueriesData({ queryKey: moduleViewKey('t1', 'people.list') })).toEqual([]);
  });

  it('hover and click make one request, and the click finds the answer', async () => {
    await open('/p/home');
    await hover('people');
    expect(server.requests).toEqual([{ view: 'people.list', input: ASKED }]);
    await hover('people');
    expect(drawn).toEqual([]);
    await click('people');
    expect(h1()).toBe('People');
    // From its first drawing on, with the columns.
    expect(drawn[0]).toMatchObject({ status: 'success', hasMore: true });
    expect(drawn[0]?.rows.map((r) => r.id)).toEqual(['c', 'b']);
    expect(drawn[0]?.columns.map((c) => c.name)).toEqual(['name', 'note']);
    expect(server.count()).toBe(1);
  });

  it('a click while the hover still reads joins it', async () => {
    await open('/p/home');
    server.delay('people.list', 30);
    await act(async () => {
      link('people')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await click('people');
    await vi.waitFor(() => expect(document.body.textContent).toContain('Name c, Name b'));
    expect(server.count()).toBe(1);
  });

  it('of one thing is read under the key of its hook', async () => {
    await open('/p/home');
    await hover('seats');
    await click('seats');
    expect(document.body.textContent).toContain('3 of 5');
    expect(server.requests).toEqual([{ view: 'people.seats', input: { params: {} } }]);
  });

  it('is drawn from what the first load of the app read', async () => {
    const client = newClient();
    await loadPage(source(), client, '/p/both', meOf());
    const [key] = client
      .getQueryCache()
      .getAll()
      .map((q) => q.queryKey);
    expect(key).toEqual(moduleQueryKey('t1', { view: 'people.list' }));
    expect(client.getQueryState(moduleQueryKey('t1', { view: 'people.list' }))?.status).toBe(
      'success',
    );
  });
});

describe('an answer that is there', () => {
  it('is refreshed when it is stale, without being waited for', async () => {
    const client = newClient();
    const load = () => loadPage(source(), client, '/p/people', meOf());
    await load();
    await load();
    expect(server.count()).toBe(1);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now + PREFETCH_STALE_MS + 1);
    server.delay('people.list', 50);
    await load();
    expect(server.count()).toBe(2);
    expect(client.isFetching()).toBe(1);
    await vi.waitFor(() => expect(client.isFetching()).toBe(0));
  });

  it('that is stale is asked again by the block that is drawn', async () => {
    await open('/p/home');
    await hover('people');
    const now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now + PREFETCH_STALE_MS + 1);
    await act(async () => app?.go('/p/people'));
    await quiet();
    expect(drawn[0]?.rows.map((r) => r.id)).toEqual(['c', 'b']);
    expect(server.count()).toBe(2);
  });
});

describe('what asks nothing', () => {
  it.each([
    ['without its grant', 'no-managed'],
    ['without its feature', 'no-sold'],
    ['retired', 'no-old'],
    ['of the other kind', 'no-seats'],
    ['unknown', 'no-nothing'],
  ])('a view %s, and nothing is kept under its key', async (_what, id) => {
    const client = newClient();
    await loadPage(source(), client, `/p/${id}`, { ...meOf(), grants: { manageMembers: false } });
    expect(server.count()).toBe(0);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('a client whose `call` is not its own, as every name is on an oRPC client', async () => {
    const any = new Proxy(records.api, {
      get: (from, key) => Reflect.get(from, key) ?? (key === 'call' ? server.call : undefined),
    });
    await loadPage(source(any), newClient(), '/p/people', meOf());
    expect(server.count()).toBe(0);
  });

  it('but one with its grant is read', async () => {
    const me = { ...meOf(), grants: { manageMembers: true } };
    await loadPage(source(), newClient(), '/p/no-managed', me);
    expect(server.count('people.managed')).toBe(1);
  });
});

describe('a failure', () => {
  it('is silent, and one that refuses is not asked again at every hover', async () => {
    const said = vi.spyOn(console, 'error');
    const client = newClient();
    client.setQueryData(ME_KEY, meOf());
    server.refuse('people.list', refusal('FORBIDDEN'));
    await expect(loadPage(source(), client, '/p/people')).resolves.toBeUndefined();
    prefetchPage(source(), client, '/p/people');
    await quiet();
    expect(server.count()).toBe(1);
    server.refuse('people.list', new TypeError('Failed to fetch'));
    await expect(loadPage(source(), newClient(), '/p/people', meOf())).resolves.toBeUndefined();
    expect(said).not.toHaveBeenCalled();
  });

  it('without a connection ends at once, and the click with it', async () => {
    onlineManager.setOnline(false);
    server.refuse('people.list', new TypeError('Failed to fetch'));
    server.refuse('people.seats', new TypeError('Failed to fetch'));
    await loadPage(source(), newClient(), '/p/people', meOf());
    await loadPage(source(), newClient(), '/p/seats', meOf());
    expect(server.count()).toBe(2);
  });

  it('leaves the block to ask again', async () => {
    await open('/p/home');
    server.refuse('people.list', new TypeError('Failed to fetch'));
    await hover('people');
    server.refuse('people.list', null);
    await click('people');
    expect(document.body.textContent).toContain('Name c, Name b');
  });
});

it('the warm-up of every page reads it as it reads records', async () => {
  const client = newClient();
  client.setQueryData(ME_KEY, meOf());
  prefetchPage(source(), client, '/p/people', true);
  await quiet();
  expect(server.count()).toBe(1);
});
