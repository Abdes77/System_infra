// The views of the modules in the browser (design part 60, 4.3; autobuild/SPEC.md Q60.28), through the
// provider, against the server of `stand-in.ts`: what a view is and for whom, the pages, how answers
// stay fresh, what a failure leaves on screen, and whose answers they are. `cost.test.tsx` says what a
// page without a view costs.
import {
  type BlockRuntime,
  type ModuleOneState,
  type ModuleRowQuery,
  type ModuleRowsQuery,
  type ModuleRowsState,
  type ModulesAccess,
  useBlockRuntime,
  useModuleRow,
  useModuleRows,
  useModuleSettings,
  type ViewInfo,
} from '@erp/blocks';
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { focusManager, type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedAnswer } from '../../src/data/feed.ts';
import { moduleQueryKey, modulesKey, moduleViewKey } from '../../src/data/keys.ts';
import { createModulesAccess, MODULE_ROW_MATCHES_CONTRACT } from '../../src/data/modules.ts';
import {
  createRuntimeQueryClient,
  ownCache,
  POLL_MS,
  type RuntimeApi,
  RuntimeDataProvider,
} from '../../src/index.ts';
import { fakeApi, meOf, tick } from '../data/helpers.tsx';
import { refusal, type ViewServer, viewEntry, viewRow, viewServer } from './stand-in.ts';

const catalogue = vi.hoisted(() => ({ entries: [] as unknown[], loads: 0, code: 0 }));
vi.mock('../../../module-registry/src/catalogue.json', () => {
  catalogue.loads += 1;
  return { default: catalogue.entries };
});
// The code over it, a chunk of its own beside the catalogue (`chunk.test.tsx`).
vi.mock('../../src/data/modules/access.ts', (original) => {
  catalogue.code += 1;
  return original();
});
const code = () => import('../../src/data/modules/access.ts');

const VIEWS = [
  viewEntry('people.list', {
    params: {
      state: {
        field: { kind: 'nullable', inner: { kind: 'boolean' }, nullLabelKey: 'test:any' },
        labelKey: 'test:state',
      },
    },
  }),
  viewEntry('people.other'),
  viewEntry('people.managed', { grant: 'manageMembers' }),
  viewEntry('people.either', { grant: ['customize', 'manageMembers'] }),
  viewEntry('people.nobody', { grant: [] }),
  viewEntry('people.sold', { feature: 'people.extra' }),
  viewEntry('people.old', { retired: true }),
  viewEntry('people.seats', { kind: 'one' }),
];
const REMOVE: CatalogueEntry = {
  name: 'people.remove',
  kind: 'operation',
  procedure: 'people.remove',
  labelKey: 'test:remove',
  feature: 'core',
  effect: 'change',
  args: {},
  refresh: [],
  doneKey: 'test:done',
};
catalogue.entries.push(...VIEWS, REMOVE);

// ---------- the page ----------

type Me = ReturnType<typeof meOf> & { grants: Record<string, boolean> };
const me = (over: Partial<Me> = {}, who: Parameters<typeof meOf>[0] = {}): Me => ({
  ...meOf(who),
  grants: { manageMembers: true, customize: false },
  ...over,
});

let server: ViewServer;
let signedIn: Me;
let client: QueryClient;
let host: HTMLElement;
let root: Root;
/** Every state a probe drew, by its name. */
let drawn: Record<string, (ModuleRowsState | ModuleOneState)[]>;
let runtimes: BlockRuntime[];

function Rows({ query, as = 'rows' }: { query: ModuleRowsQuery | null; as?: string }) {
  const state = useModuleRows(query);
  drawn[as] = [...(drawn[as] ?? []), state];
  return (
    <ul>
      {state.rows.map((r) => (
        <li key={r.id}>{String(r.values.name)}</li>
      ))}
    </ul>
  );
}
function One({ query, as = 'one' }: { query: ModuleRowQuery | null; as?: string }) {
  const state = useModuleRow(query);
  drawn[as] = [...(drawn[as] ?? []), state];
  return null;
}
function Runtime() {
  runtimes.push(useBlockRuntime('Runtime'));
  return null;
}

const rows = (as = 'rows') => drawn[as]?.at(-1) as ModuleRowsState;
const one = (as = 'one') => drawn[as]?.at(-1) as ModuleOneState;
const ids = (as = 'rows') =>
  rows(as)
    .rows.map((r) => r.id)
    .join('');
const list = (...of: string[]) => of.map((id) => viewRow(id));
const LIST: ModuleRowsQuery = { view: 'people.list' };

const apiOf = (over: Partial<RuntimeApi> = {}): RuntimeApi => ({
  ...fakeApi().api,
  me: { get: async () => signedIn } as unknown as RuntimeApi['me'],
  call: server.call,
  ...over,
});

async function show(node: ReactNode, api: RuntimeApi = apiOf()): Promise<void> {
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={client} fallback={<p>loading me</p>}>
        <Runtime />
        {node}
      </RuntimeDataProvider>,
    );
  });
  // `me`, the catalogue, the first answers: each comes in a turn of its own.
  await tick(1);
  await act(async () => vi.dynamicImportSettled());
  for (let i = 0; i < 4; i += 1) await tick(1);
}
const rereadMe = async () => {
  await act(async () => void client.refetchQueries({ queryKey: ['me'] }));
  await tick(1);
  await tick(1);
};
const more = async (as?: string) => {
  await act(async () => rows(as).loadMore());
  await tick(1);
  await tick(1);
};
const visible = async (on: boolean) => {
  await act(async () => focusManager.setFocused(on));
  await tick(1);
};
const modules = (): ModulesAccess => {
  const found = runtimes.at(-1)?.modules;
  if (!found) throw new Error('the runtime has no modules');
  return found;
};

beforeEach(() => {
  vi.useFakeTimers();
  server = viewServer(VIEWS, { 'people.list': list('a', 'b', 'c') });
  signedIn = me();
  client = createRuntimeQueryClient();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  drawn = {};
  runtimes = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

// ---------- the catalogue ----------

describe('the catalogue', () => {
  // First in this file: a module that was loaded stays loaded.
  it('is loaded with the first use of a view, never before', async () => {
    await show(null);
    expect(runtimes.at(-1)?.modules).toBeDefined();
    await tick(POLL_MS * 2);
    await show(<Rows query={null} />);
    expect(rows()).toMatchObject({ status: 'success', rows: [], error: null, hasMore: false });
    expect(catalogue.loads).toBe(0);
    expect(catalogue.code).toBe(0);
    await show(<Rows query={LIST} />);
    expect(catalogue.loads).toBe(1);
    expect(catalogue.code).toBe(1);
    expect(ids()).toBe('abc');
  });

  it('is waited for: `view` is null and the rows are pending; then the runtime is new once', async () => {
    const views: (ViewInfo | null)[] = [];
    function Named() {
      views.push(useBlockRuntime('Named').modules?.view('people.list') ?? null);
      return null;
    }
    await show([
      <Named key="n" />,
      <Rows key="r" query={LIST} />,
      <Rows key="u" as="u" query={{ view: 'no.such' }} />,
    ]);
    expect(views[0]).toBeNull();
    expect(rows('u').status).toBe('unavailable');
    expect(drawn.u?.[0]?.status).toBe('pending');
    expect(drawn.rows?.[0]?.status).toBe('pending');
    expect(views.at(-1)).toMatchObject({ name: 'people.list', kind: 'rows', title: 'name' });
    expect(new Set(runtimes.map((r) => r.modules)).size).toBe(2);
    expect(new Set(runtimes).size).toBe(2);
    await tick(POLL_MS * 3);
    expect(new Set(runtimes).size).toBe(2);
  });

  it('a page that only asks `view` loads it as well', async () => {
    const views: (ViewInfo | null)[] = [];
    function Named() {
      views.push(useBlockRuntime('Named').modules?.view('people.seats') ?? null);
      return null;
    }
    await show(<Named />);
    expect(views[0]).toBeNull();
    expect(views.at(-1)?.kind).toBe('one');
    expect(server.requests).toEqual([]);
  });

  it('that cannot be loaded is an error, tried again by `refetch`', async () => {
    const load = vi.fn();
    const access = (failed: boolean) =>
      createModulesAccess({
        call: server.call,
        tenantId: 't1',
        userId: 'u1',
        features: ['core'],
        grants: {},
        client,
        cache: ownCache(client),
        catalogue: failed
          ? { failed: new Error('no chunk', { cause: new TypeError('Failed to fetch') }), load }
          : { load },
      });
    let state: ModuleRowsState | undefined;
    let single: ModuleOneState | undefined;
    function Probe({ of }: { of: ModulesAccess }) {
      state = of.useRows(LIST);
      single = of.useOne({ view: 'people.seats' });
      return null;
    }
    const draw = (of: ModulesAccess) =>
      act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <Probe of={of} />
          </QueryClientProvider>,
        ),
      );
    await draw(access(false));
    expect(state?.status).toBe('pending');
    await draw(access(true));
    const error = { code: 'UNKNOWN', message: 'Failed to fetch' };
    expect(state).toMatchObject({ status: 'error', rows: [], error });
    expect(single).toMatchObject({ status: 'error', row: null, error });
    load.mockClear();
    state?.refetch();
    expect(load).toHaveBeenCalledTimes(1);
    expect(server.requests).toEqual([]);
  });
});

// ---------- who gets a view ----------

describe('a view', () => {
  it('is there for a runtime whose client has `call` of its own, for as long as it lives', async () => {
    const { call: _none, ...bare } = apiOf();
    // As an oRPC client: every name exists on it.
    const any = new Proxy(bare as RuntimeApi, {
      get: (from, key) => Reflect.get(from, key) ?? (key === 'call' ? server.call : undefined),
    });
    expect(any.call).toBeDefined();
    await show(<Rows query={LIST} />, any);
    expect(runtimes.at(-1)?.modules).toBeUndefined();
    expect(rows().status).toBe('unavailable');
    // Another client of the same page does not change what is there.
    await show(<Rows query={LIST} />, apiOf());
    expect(runtimes.at(-1)?.modules).toBeUndefined();
    expect(server.requests).toEqual([]);
  });

  it.each([
    ['unknown', 'people.nothing'],
    ['of the staff', 'tenants.all'],
    ['named as a member of every object', '__proto__'],
    ['named as another one', 'constructor'],
    ['without a name', ''],
    ['an operation', 'people.remove'],
    ['retired', 'people.old'],
    ['without its feature', 'people.sold'],
    ['for nobody', 'people.nobody'],
  ])('%s is `unavailable` and asks nothing', async (_what, view) => {
    await show([<Rows key="r" query={{ view }} />, <One key="o" query={{ view }} />]);
    expect(modules().view(view)).toBeNull();
    expect(rows()).toMatchObject({ status: 'unavailable', rows: [], error: null, hasMore: false });
    expect(one()).toMatchObject({ status: 'unavailable', row: null, error: null });
    rows().loadMore();
    rows().refetch();
    one().refetch();
    await tick(POLL_MS * 2);
    expect(server.requests).toEqual([]);
  });

  it('of one kind is `unavailable` to the hook of the other', async () => {
    await show([
      <Rows key="r" query={{ view: 'people.seats' }} />,
      <One key="o" query={{ view: 'people.list' }} />,
    ]);
    expect(rows().status).toBe('unavailable');
    expect(one().status).toBe('unavailable');
    expect(server.requests).toEqual([]);
  });

  it('asked by the hook of the other kind too leaves the block beside it its rows', async () => {
    const mixed = [
      <Rows key="r" query={LIST} />,
      <One key="o" query={LIST} />,
      <One key="s" as="seats" query={{ view: 'people.seats' }} />,
      <Rows key="t" as="wrong" query={{ view: 'people.seats' }} />,
    ];
    server.setRows('people.seats', [viewRow('seats', { name: '3' })]);
    await show(mixed);
    server.forget();
    // As the feed does with `all`, and a refresh after an operation.
    await act(async () => void client.invalidateQueries({ queryKey: modulesKey('t1') }));
    for (let i = 0; i < 3; i += 1) await tick(1);
    expect(server.requests.map((r) => r.view).toSorted()).toEqual(['people.list', 'people.seats']);
    expect(rows()).toMatchObject({ status: 'success', error: null });
    expect(ids()).toBe('abc');
    expect(one('seats')).toMatchObject({ status: 'success', row: { id: 'seats' } });
    expect(one().status).toBe('unavailable');
    expect(rows('wrong').status).toBe('unavailable');
  });

  it('needs its grant, or any of several', async () => {
    signedIn = me({ grants: { customize: true, manageMembers: false } });
    await show(<Rows query={{ view: 'people.managed' }} />);
    expect(rows().status).toBe('unavailable');
    expect(modules().view('people.either')?.name).toBe('people.either');
    expect(server.requests).toEqual([]);
  });

  it('of the real catalogue is there for who has every right, and none of the staff is', async () => {
    type File = { default: CatalogueEntry[] };
    const { default: ours } = await vi.importActual<File>(
      '../../../module-registry/src/catalogue.json',
    );
    const { default: staff } = await vi.importActual<File>(
      '../../../api-contract-admin/src/modules/catalogue.json',
    );
    const rightsOf = (e: CatalogueEntry) => (e.kind === 'settings' ? [e.read, e.write] : [e]);
    const rights = ours.flatMap(rightsOf);
    const access = createModulesAccess({
      call: server.call,
      tenantId: 't1',
      userId: 'u1',
      features: [...rights, ...staff.flatMap(rightsOf)].map((e) => e.feature ?? ''),
      grants: Object.fromEntries(
        rights.flatMap((e) => [e.grant ?? []].flat().map((g) => [g, true])),
      ),
      client,
      cache: ownCache(client),
      catalogue: {
        names: new Map(ours.map((e) => [e.name, e])),
        views: await code(),
        load() {},
      },
    });
    const settings = ours.filter((e) => e.kind === 'settings');
    const views = ours.filter((e) => e.kind !== 'operation' && e.kind !== 'settings' && !e.retired);
    expect(views.map((e) => e.name)).toContain('members.all');
    for (const { name } of views) expect(access.view(name)?.name, name).toBe(name);
    expect(settings.map((e) => e.name)).toContain('shell');
    for (const { name } of settings) expect(access.view(name), name).toBeNull();
    expect(staff.map((e) => e.name)).toContain('tenants.all');
    for (const { name } of staff) expect(access.view(name), name).toBeNull();
  });

  it('is the same object while the rights are the same, and names no procedure or right', async () => {
    await show(<Rows query={LIST} />);
    const [access, view] = [modules(), modules().view('people.list')];
    expect(view).toEqual({
      name: 'people.list',
      kind: 'rows',
      labelKey: 'test:people.list',
      title: 'name',
      columns: VIEWS[0]?.columns,
      params: VIEWS[0]?.params,
    });
    await rereadMe();
    expect(modules()).toBe(access);
    expect(modules().view('people.list')).toBe(view);
    signedIn = me({ features: ['core', 'people.extra'] });
    await rereadMe();
    expect(modules()).not.toBe(access);
    expect(modules().view('people.sold')).not.toBeNull();
  });

  it('operations answer that there are none, and so do settings without the right', async () => {
    // The client has them, so it is the right that is missing: nothing is asked.
    const get = vi.fn(async () => ({ module: 'people', hash: 'h', settings: [], issues: [] }));
    const api = apiOf({ settings: { module: { get } } as unknown as RuntimeApi['settings'] });
    const settings: string[] = [];
    function Settings() {
      settings.push(useModuleSettings('people').status);
      return null;
    }
    await show(
      <>
        <Rows query={LIST} />
        <Suspense>
          <Settings />
        </Suspense>
      </>,
      api,
    );
    expect(modules().operation('people.remove')).toBeNull();
    expect(await modules().run('people.remove', {})).toEqual({ status: 'unavailable' });
    await vi.waitFor(() => expect(settings.at(-1)).toBe('unavailable'));
    expect(modules().settingsHref('people')).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(server.count()).toBe(1);
    signedIn = me({ features: ['core', 'settings.module'], grants: { customize: true } });
    await rereadMe();
    await vi.waitFor(() => expect(settings.at(-1)).toBe('ready'));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('has the row of the contract', () => {
    // Held by `pnpm typecheck`.
    expect(MODULE_ROW_MATCHES_CONTRACT).toBe(true);
  });
});

// ---------- what is asked ----------

const byName = (name: string): NonNullable<ModuleRowsQuery['filter']> => ({
  v: 1,
  root: { op: 'eq', left: { field: 'name' }, right: { value: name } },
});

describe('a question', () => {
  it('is sent as it is asked, and its rows are drawn', async () => {
    server.setRows('people.list', ({ state }) => (state === true ? list('a', 'b') : []));
    await show(
      <Rows
        query={{
          view: 'people.list',
          params: { state: true },
          filter: byName('Name b'),
          sort: [{ column: 'name', dir: 'desc' }],
          pageSize: 10,
        }}
      />,
    );
    expect(server.requests).toEqual([
      {
        view: 'people.list',
        input: {
          params: { state: true },
          filter: byName('Name b'),
          sort: [{ column: 'name', dir: 'desc' }],
          limit: 10,
        },
      },
    ]);
    expect(host.textContent).toBe('Name b');
  });

  it('asked by two blocks is one request, however it is written', async () => {
    const sort = [{ column: 'name', dir: 'asc' }] as const;
    await show([
      <Rows key="1" as="1" query={{ view: 'people.list', params: { a: 1, b: 2 }, sort }} />,
      <Rows
        key="2"
        as="2"
        query={{ sort, params: { b: 2, a: 1, c: null }, view: 'people.list' }}
      />,
      <Rows key="3" as="3" query={LIST} />,
      <Rows key="4" as="4" query={{ ...LIST, params: {}, sort: [] }} />,
    ]);
    expect(server.count()).toBe(2);
    for (const as of ['1', '2', '3', '4']) expect(ids(as)).toBe('abc');
    server.forget();
    await tick(POLL_MS);
    expect(server.count()).toBe(2);
  });

  it('that differs in one part is another one', async () => {
    const queries: ModuleRowsQuery[] = [
      LIST,
      { view: 'people.other' },
      { ...LIST, params: { state: false } },
      { ...LIST, filter: byName('Name a') },
      { ...LIST, sort: [{ column: 'name', dir: 'asc' }] },
      { ...LIST, sort: [{ column: 'name', dir: 'desc' }] },
      { ...LIST, pageSize: 2 },
    ];
    await show(queries.map((query, i) => <Rows key={`${i + 1}`} as={`${i}`} query={query} />));
    expect(server.count()).toBe(queries.length);
    expect(queries.map((_, i) => ids(`${i}`))).toEqual(['abc', '', 'abc', 'a', 'abc', 'cba', 'ab']);
  });

  it('has a key under its tenant and its view', () => {
    const key = moduleQueryKey('t1', { ...LIST, params: { state: true }, pageSize: 5 });
    expect(key).toEqual(['modules', 't1', 'people.list', { state: true }, null, null, 5]);
    expect(key.slice(0, 3)).toEqual(moduleViewKey('t1', 'people.list'));
  });

  it('that changes shows no row of the one before', async () => {
    await show(<Rows query={LIST} />);
    server.delay('people.other', 1_000);
    server.setRows('people.other', list('z'));
    await show(<Rows query={{ view: 'people.other' }} />);
    expect(rows()).toMatchObject({ status: 'pending', rows: [] });
    await tick(1_000);
    expect(ids()).toBe('z');
    await show(<Rows query={null} />);
    expect(rows()).toMatchObject({ status: 'success', rows: [] });
  });

  it('a hidden column is absent and named, a value that there is none of is null', async () => {
    server.setRows('people.list', [
      viewRow('a', undefined, { version: 3, can: ['people.remove'] }),
    ]);
    server.hide('people.list', ['name']);
    await show(<Rows query={LIST} />);
    expect(rows().hidden).toEqual(['name']);
    expect(rows().rows).toEqual([
      { id: 'a', version: 3, values: { note: null }, can: ['people.remove'] },
    ]);
  });

  it('gives a block the same state while nothing changed', async () => {
    await show([<Rows key="r" query={LIST} />, <One key="o" query={{ view: 'people.seats' }} />]);
    const [list, single] = [rows(), one()];
    await tick(POLL_MS);
    await show([
      <Rows key="r" query={{ ...LIST }} />,
      <One key="o" query={{ view: 'people.seats' }} />,
    ]);
    expect(server.count('people.list')).toBe(2);
    expect(rows()).toBe(list);
    expect(one()).toBe(single);
  });
});

// ---------- pages ----------

describe('the pages', () => {
  beforeEach(() => server.setRows('people.list', list(...'abcde')));

  it('come one after the other', async () => {
    await show(<Rows query={{ ...LIST, pageSize: 2 }} />);
    expect(ids()).toBe('ab');
    expect(rows().hasMore).toBe(true);
    await more();
    expect(ids()).toBe('abcd');
    await more();
    expect(ids()).toBe('abcde');
    expect(rows().hasMore).toBe(false);
    expect(server.requests.map((r) => r.input.cursor)).toEqual([undefined, '1:2', '1:4']);
    await more();
    expect(server.count()).toBe(3);
  });

  it('are all read again, so that no row is there twice', async () => {
    await show(<Rows query={{ ...LIST, pageSize: 2 }} />);
    await more();
    server.setRows('people.list', list(...'zabcde'));
    server.forget();
    await tick(POLL_MS + 10);
    expect(ids()).toBe('zabc');
    expect(server.count()).toBe(2);
  });

  it('of a list that is too long go on, with `truncated` beside the cursor', async () => {
    server.setRows(
      'people.list',
      Array.from({ length: 501 }, (_, i) => viewRow(`r${i}`)),
    );
    expect(await server.call('views.people.list', { limit: 100 })).toMatchObject({
      truncated: true,
      nextCursor: '1:100',
    });
    await show(<Rows query={{ ...LIST, pageSize: 100 }} />);
    for (let i = 0; i < 6; i += 1) await more();
    expect(rows()).toMatchObject({ status: 'success', hasMore: false });
    expect(rows().rows).toHaveLength(500);
  });

  it('start over once when the server takes the cursor no more', async () => {
    await show(<Rows query={{ ...LIST, pageSize: 2 }} />);
    server.expireCursors();
    server.setRows('people.list', list(...'zabcde'));
    server.forget();
    const before = drawn.rows?.length;
    await more();
    await tick(1);
    expect(server.requests.map((r) => r.input.cursor)).toEqual(['1:2', undefined, '2:2']);
    expect(ids()).toBe('zabc');
    expect(rows().error).toBeNull();
    expect(new Set(drawn.rows?.slice(before).map((s) => s.status))).toEqual(new Set(['success']));
  });

  it('do not start over again and again', async () => {
    const call = vi.fn(async (_procedure: string, input: unknown) => {
      if ((input as { cursor?: string }).cursor) {
        throw refusal('VALIDATION', { issues: [{ path: 'cursor', code: 'invalid_cursor' }] });
      }
      return { rows: list('a'), nextCursor: 'n', hidden: [] };
    });
    await show(<Rows query={LIST} />, apiOf({ call }));
    call.mockClear();
    await more();
    await tick(1_000);
    expect(call).toHaveBeenCalledTimes(3);
    expect(rows()).toMatchObject({ status: 'error', error: { code: 'VALIDATION' } });
    expect(ids()).toBe('a');
  });
});

// ---------- fresh ----------

const FEED = 'changes.feed';
const feed = (over: Partial<FeedAnswer> = {}): FeedAnswer => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects: [],
  permissionsVersion: 1,
  configVersion: 1,
  pollSeconds: 15,
  ...over,
});

describe('the answers stay fresh', () => {
  const both = [<Rows key="r" query={LIST} />, <One key="o" query={{ view: 'people.seats' }} />];

  it('are read every 30 s while the page is visible, and on its return', async () => {
    server.setRows('people.seats', [viewRow('seats', { name: '3' })]);
    await show(both);
    server.forget();
    server.setRows('people.list', list('b'));
    server.setRows('people.seats', [viewRow('seats', { name: '4' })]);
    await tick(POLL_MS - 1_000);
    expect(server.count()).toBe(0);
    await tick(1_100);
    expect(server.count('people.list')).toBe(1);
    expect(server.count('people.seats')).toBe(1);
    expect(ids()).toBe('b');
    expect(one().row?.values).toEqual({ name: '4' });

    await visible(false);
    server.forget();
    await tick(POLL_MS * 10);
    expect(server.count()).toBe(0);
    await visible(true);
    expect(server.count('people.list')).toBe(1);
    expect(server.count('people.seats')).toBe(1);
  });

  it('with the feed every 60 s, at once when it reads everything again, and on its return', async () => {
    signedIn = me({ features: ['core', FEED] });
    const queue: FeedAnswer[] = [];
    const since = vi.fn(async () => queue.shift() ?? feed());
    await show(
      both,
      apiOf({ changes: { since } as unknown as NonNullable<RuntimeApi['changes']> }),
    );
    server.forget();
    await tick(59_000);
    expect(server.count()).toBe(0);
    await tick(1_500);
    expect(server.count()).toBe(2);
    // Read by hand, so that the next poll of the feed (60 s after its last) comes before theirs.
    await tick(20_000);
    await act(async () => {
      rows().refetch();
      one().refetch();
    });
    await tick(1);
    server.forget();
    queue.push(feed({ all: true }));
    await tick(45_000);
    expect(queue).toEqual([]);
    expect(server.count('people.list')).toBe(1);
    expect(server.count('people.seats')).toBe(1);
    await visible(false);
    server.forget();
    await tick(300_000);
    expect(server.count()).toBe(0);
    await visible(true);
    expect(server.count('people.list')).toBe(1);
  });

  it('`refetch` reads again now', async () => {
    await show(both);
    server.forget();
    await act(async () => {
      rows().refetch();
      one().refetch();
    });
    await tick(1);
    expect(server.count()).toBe(2);
  });

  it('nothing is asked once no block shows them', async () => {
    await show(both);
    await show(null);
    server.forget();
    await tick(POLL_MS * 3);
    expect(server.count()).toBe(0);
  });
});

// ---------- failures ----------

describe('a read that fails', () => {
  const seats = { view: 'people.seats' };
  const both = [<Rows key="r" query={LIST} />, <One key="o" query={seats} />];
  beforeEach(() => server.setRows('people.seats', [viewRow('seats', { name: '3' })]));

  it('for want of a network keeps what was read, and goes on', async () => {
    await show(both);
    for (const view of ['people.list', 'people.seats']) {
      server.refuse(view, new TypeError('Failed to fetch'));
    }
    await tick(POLL_MS + 10);
    const error = { code: 'UNKNOWN', message: 'Failed to fetch' };
    expect(rows()).toMatchObject({ status: 'error', error });
    expect(ids()).toBe('abc');
    expect(one()).toMatchObject({ status: 'error', error, row: { id: 'seats' } });
    for (const view of ['people.list', 'people.seats']) server.refuse(view, null);
    await tick(POLL_MS + 10);
    expect(rows()).toMatchObject({ status: 'success', error: null });
    expect(one()).toMatchObject({ status: 'success', error: null });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a text', '<html>'],
    ['no rows', { nextCursor: null, hidden: [] }],
    ['a row without an id', { rows: [{ values: {} }], row: { values: {} }, hidden: [] }],
    ['a row without values', { rows: [{ id: 'a' }], row: { id: 'a' }, hidden: [] }],
    ['no word on what is hidden', { rows: [], row: null, nextCursor: null }],
  ])('with a wrong answer (%s) is an error that breaks nothing', async (_what, wrong) => {
    await show(both);
    const call = vi.fn(async () => wrong);
    await show(both, apiOf({ call }));
    await tick(POLL_MS + 10);
    expect(call).toHaveBeenCalled();
    expect(rows()).toMatchObject({ status: 'error', error: { code: 'UNKNOWN' } });
    expect(ids()).toBe('abc');
    expect(one()).toMatchObject({ status: 'error', row: { id: 'seats' } });
  });

  it('because it is not paid for (402) keeps what was read and is not asked again and again', async () => {
    await show(both);
    server.refuse('people.list', refusal('QUOTA_EXCEEDED'));
    server.refuse('people.seats', refusal('QUOTA_EXCEEDED'));
    server.forget();
    await tick(POLL_MS + 10);
    expect(rows()).toMatchObject({ status: 'error', error: { code: 'QUOTA_EXCEEDED' } });
    expect(ids()).toBe('abc');
    expect(server.count()).toBe(2);
    await tick(POLL_MS * 10);
    expect(server.count()).toBe(2);
    // By hand it is, and what is answered is polled again.
    server.refuse('people.list', null);
    await act(async () => rows().refetch());
    await tick(1);
    expect(rows()).toMatchObject({ status: 'success', error: null });
    server.forget();
    await tick(POLL_MS + 10);
    expect(server.count('people.list')).toBe(1);
  });

  it.each(['FORBIDDEN', 'NOT_FOUND', 'TENANT_LOCKED', 'VALIDATION'])(
    'with %s takes the rows away, as of records, and is not asked again and again',
    async (code) => {
      await show(both);
      server.refuse('people.list', refusal(code));
      server.refuse('people.seats', refusal(code));
      server.forget();
      await tick(POLL_MS + 10);
      expect(rows()).toMatchObject({ status: 'error', rows: [], error: { code } });
      expect(one()).toMatchObject({ status: 'error', row: null, error: { code } });
      await tick(POLL_MS * 10);
      expect(server.count()).toBe(2);
    },
  );

  it('at once with a refusal is asked once', async () => {
    server.refuse('people.list', refusal('FORBIDDEN'));
    await show(<Rows query={LIST} />);
    await tick(POLL_MS * 10);
    expect(server.count()).toBe(1);
    expect(rows()).toMatchObject({ status: 'error', error: { code: 'FORBIDDEN' } });
  });

  it('of the next page keeps the ones before it', async () => {
    await show(<Rows query={{ ...LIST, pageSize: 2 }} />);
    server.refuse('people.list', new TypeError('Failed to fetch'));
    await more();
    expect(rows()).toMatchObject({ status: 'error', hasMore: true });
    expect(ids()).toBe('ab');
    server.refuse('people.list', null);
    await more();
    expect(rows().status).toBe('success');
    expect(ids()).toBe('abc');
  });
});

// ---------- a view of kind `one` ----------

describe('a view of kind `one`', () => {
  it('gives its row, or null for what is not there', async () => {
    server.hide('people.seats', ['note']);
    server.setRows('people.seats', ({ id }) => (id === 's1' ? [viewRow('s1')] : []));
    await show([
      <One key="1" query={{ view: 'people.seats', params: { id: 's1' } }} />,
      <One key="2" as="none" query={{ view: 'people.seats', params: { id: 's2' } }} />,
      <One key="3" as="off" query={null} />,
    ]);
    expect(one()).toMatchObject({ status: 'success', row: { id: 's1' }, hidden: ['note'] });
    expect(one('none')).toMatchObject({ status: 'success', row: null, error: null });
    expect(one('off')).toMatchObject({ status: 'success', row: null, error: null });
    expect(server.requests.map((r) => r.input)).toEqual([
      { params: { id: 's1' } },
      { params: { id: 's2' } },
    ]);
  });
});

// ---------- whose answers they are ----------

describe('another person or other rights', () => {
  const held = () =>
    JSON.stringify(
      client
        .getQueryCache()
        .findAll({ queryKey: ['modules'] })
        .map((q) => q.state.data ?? null),
    );

  it('somebody else signs in: nothing of the first is held or drawn, nor what comes late', async () => {
    await show([
      <Rows key="1" query={{ ...LIST, pageSize: 2 }} />,
      <Rows key="2" as="late" query={{ view: 'people.other' }} />,
    ]);
    expect(host.textContent).toContain('Name a');
    // Two reads are on their way when the second is known.
    server.setRows('people.other', list('q'));
    for (const view of ['people.list', 'people.other']) server.delay(view, 5_000);
    const first = rows();
    await act(async () => {
      first.loadMore();
      rows('late').refetch();
    });
    server.setRows('people.list', list('x'));
    server.setRows('people.other', []);
    signedIn = me({}, { user: 'u2' });
    drawn = {};
    await act(async () => void client.setQueryData(['me'], signedIn));
    expect(held()).not.toContain('Name');
    expect(host.textContent).not.toContain('Name');
    await tick(20_000);
    expect(ids()).toBe('x');
    expect(host.textContent).toBe('Name x');
    for (const state of [...(drawn.rows ?? []), ...(drawn.late ?? [])]) {
      expect((state as ModuleRowsState).rows.filter((r) => r.id !== 'x')).toEqual([]);
    }
    // A block of the first that is held on to asks nothing in the name of the second.
    server.forget();
    await act(async () => first.loadMore());
    await tick(10);
    expect(server.requests.filter((r) => r.input.cursor)).toEqual([]);
  });

  it('a call of the first that waits is not sent as the second', async () => {
    const cache = ownCache(client);
    client.setQueryData(['me'], me());
    client.setQueryData(['me'], me({}, { user: 'u2' }));
    let state: ModuleRowsState | undefined;
    const access = createModulesAccess({
      call: server.call,
      tenantId: 't1',
      userId: 'u1',
      features: ['core'],
      grants: {},
      client,
      cache,
      catalogue: {
        names: new Map(VIEWS.map((v) => [v.name, v])),
        views: await code(),
        load() {},
      },
    });
    function Probe() {
      state = access.useRows(LIST);
      return null;
    }
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    await tick(1);
    expect(state).toMatchObject({ status: 'error', error: { code: 'UNAUTHENTICATED' } });
    expect(server.requests).toEqual([]);
  });

  it('another tenant has its own answers', async () => {
    await show(<Rows query={LIST} />);
    server.setRows('people.list', list('t'));
    signedIn = me({}, { tenant: 't2' });
    await rereadMe();
    await tick(1);
    expect(ids()).toBe('t');
    const keys = client.getQueryCache().findAll({ queryKey: ['modules'] });
    expect(keys.map((q) => q.queryKey[1])).toEqual(['t2']);
  });

  it('a right taken away while the page is open takes the rows with it and asks nothing more', async () => {
    const query = { view: 'people.managed' };
    server.setRows('people.managed', list('a'));
    await show(<Rows query={query} />);
    const before = modules();
    expect(ids()).toBe('a');
    signedIn = me({ grants: { manageMembers: false } }, { version: 2 });
    server.forget();
    await rereadMe();
    expect(rows()).toMatchObject({ status: 'unavailable', rows: [] });
    expect(host.textContent).toBe('');
    expect(modules()).not.toBe(before);
    expect(modules().view('people.managed')).toBeNull();
    expect(held()).not.toContain('Name');
    await tick(POLL_MS * 3);
    expect(server.requests).toEqual([]);
    // And given back: read anew.
    signedIn = me({}, { version: 3 });
    await rereadMe();
    await tick(1);
    expect(ids()).toBe('a');
  });

  it('the server that refuses first is believed, until `me` says the same', async () => {
    server.setRows('people.managed', list('a'));
    await show(<Rows query={{ view: 'people.managed' }} />);
    server.refuse('people.managed', refusal('FORBIDDEN'));
    await act(async () => rows().refetch());
    await tick(1);
    expect(rows()).toMatchObject({ status: 'error', rows: [], error: { code: 'FORBIDDEN' } });
    signedIn = me({ grants: {} }, { version: 2 });
    await rereadMe();
    expect(rows()).toMatchObject({ status: 'unavailable', error: null });
  });

  it('other rights on the rows empty the cache: a column that is hidden now is gone', async () => {
    await show(<Rows query={LIST} />);
    expect(host.textContent).toContain('Name a');
    server.hide('people.list', ['name']);
    server.delay('people.list', 1_000);
    signedIn = me({}, { version: 2 });
    await rereadMe();
    expect(rows()).toMatchObject({ status: 'pending', rows: [] });
    expect(held()).not.toContain('Name');
    await tick(1_000);
    expect(rows().hidden).toEqual(['name']);
    expect(JSON.stringify(rows().rows)).not.toContain('Name');
  });

  it('the feature switched off closes the view at the next `me`', async () => {
    signedIn = me({ features: ['core', 'people.extra'] });
    server.setRows('people.sold', list('a'));
    await show(<Rows query={{ view: 'people.sold' }} />);
    expect(ids()).toBe('a');
    signedIn = me();
    server.forget();
    await rereadMe();
    expect(rows()).toMatchObject({ status: 'unavailable', rows: [] });
    await tick(POLL_MS * 3);
    expect(server.requests).toEqual([]);
  });
});
