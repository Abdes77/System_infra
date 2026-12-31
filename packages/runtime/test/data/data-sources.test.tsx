// The rows of a data source in a block (docs/design/part-09.md 4.6, step T09FS04):
// `useDataSourceRows` asks `dataSources.rows` once per source and params, never on its own again,
// and only for a data source of the configuration.
import {
  BlockRuntimeContext,
  DATA_SOURCE_UNAVAILABLE,
  useDataSource,
  useDataSourceRows,
} from '@erp/blocks';
import type { ResolvedDataSource } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import { focusManager, onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFeedAnswers } from '../../src/data/feed.ts';
import {
  AppRuntime,
  createRuntimeQueryClient,
  type DeviceStore,
  PERSIST_INTERVAL_MS,
  POLL_MS,
  persistQueries,
  type RuntimeApi,
  RuntimeDataProvider,
} from '../../src/index.ts';
import { config, i18n, testRegistry } from '../render/helpers.tsx';
import { deferred, FakeApiError, fakeApi, meOf, row, tick } from './helpers.tsx';

const SALES: ResolvedDataSource = {
  id: 'ds1',
  key: 'sales',
  name: { en: 'Sales' },
  params: [],
  columns: [
    { key: 'city', name: { en: 'City' }, type: 'text' },
    { key: 'total', name: { en: 'Total' }, type: 'number' },
  ],
};

const answer = (total = 7) => ({
  columns: SALES.columns,
  rows: [['Antwerp', total]],
  truncated: true,
  fetchedAt: '2026-12-22T10:00:00.000Z',
  cached: false,
});

type Params = Record<string, string | number | boolean | null>;
type RowsInput = { dataSourceId: string; params: Params };

/** The fake API of a tenant with (or without) `datasources.core`, with `dataSources.rows`. */
function setup({ feature = true, procedure = true } = {}) {
  const fake = fakeApi();
  fake.me.mockImplementation(async () => ({
    ...meOf(),
    features: feature ? ['core', 'datasources.core'] : ['core'],
  }));
  const rows = vi.fn(async (_input: RowsInput) => answer());
  const api = (procedure ? { ...fake.api, dataSources: { rows } } : fake.api) as RuntimeApi;
  return { fake, rows, api };
}

const seen: Record<string, ReturnType<typeof useDataSourceRows>> = {};
let found: ReturnType<typeof useDataSource> | undefined;

function Probe({
  id = SALES.id,
  params = {},
  as = 'a',
}: {
  id?: string;
  params?: Params;
  as?: string;
}) {
  seen[as] = useDataSourceRows(id, params);
  return null;
}
function SourceProbe({ id }: { id: string }) {
  found = useDataSource(id);
  return null;
}

const state = (as = 'a') => {
  const value = seen[as];
  if (!value) throw new Error(`the probe ${as} has not rendered`);
  return value;
};

interface MountedSources {
  client: QueryClient;
  render(node: ReactNode): Promise<void>;
}

const unmounts: (() => Promise<void>)[] = [];

/** A root that is taken down after the test. */
function newRoot() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  unmounts.push(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  return root;
}

/** Mounts `node` inside the provider with `list` as the configuration's data sources. */
async function mount(
  api: RuntimeApi,
  node: ReactNode,
  {
    list = [SALES] as readonly ResolvedDataSource[],
    client = createRuntimeQueryClient(),
  }: { list?: readonly ResolvedDataSource[]; client?: QueryClient } = {},
): Promise<MountedSources> {
  const root = newRoot();
  const render = async (content: ReactNode) => {
    await act(async () => {
      root.render(
        <RuntimeDataProvider api={api} queryClient={client} dataSources={list}>
          {content}
        </RuntimeDataProvider>,
      );
    });
    await tick(1);
  };
  await render(node);
  return { client, render };
}

const sourceKeys = (client: QueryClient) =>
  client
    .getQueryCache()
    .getAll()
    .filter((q) => q.queryKey[0] === 'dataSources')
    .map((q) => q.queryKey);

/** The window loses and gets the focus, the connection drops and returns. */
async function awayAndBack(): Promise<void> {
  await act(async () => {
    focusManager.setFocused(false);
    onlineManager.setOnline(false);
  });
  await act(async () => {
    focusManager.setFocused(true);
    onlineManager.setOnline(true);
  });
  await tick(1);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  for (const unmount of unmounts.splice(0)) await unmount();
  for (const name of Object.keys(seen)) delete seen[name];
  found = undefined;
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

describe('useDataSourceRows', () => {
  it('F4-01 asks with the id and the params and gives columns, rows, truncated and fetchedAt', async () => {
    const { rows, api } = setup();
    const first = deferred<ReturnType<typeof answer>>();
    rows.mockImplementationOnce(() => first.promise);
    await mount(api, <Probe params={{ city: 'Antwerp', year: 2026 }} />);

    expect(rows).toHaveBeenCalledTimes(1);
    expect(rows).toHaveBeenCalledWith({
      dataSourceId: 'ds1',
      params: { city: 'Antwerp', year: 2026 },
    });
    expect(state()).toMatchObject({
      status: 'pending',
      columns: [],
      rows: [],
      truncated: false,
      fetchedAt: null,
      error: null,
    });

    await act(async () => first.resolve(answer()));
    await tick(1);
    expect(state()).toMatchObject({
      status: 'success',
      columns: SALES.columns,
      rows: [['Antwerp', 7]],
      truncated: true,
      fetchedAt: '2026-12-22T10:00:00.000Z',
      error: null,
    });
  });

  it('F4-02 turns a VALIDATION and a NOT_FOUND answer into the error state, without a retry', async () => {
    const { rows, api } = setup();
    const issues = [{ path: 'dataSource', code: 'upstream_status' }];
    rows.mockImplementation(async (input) => {
      throw input.params.kind === 'gone'
        ? new FakeApiError('NOT_FOUND')
        : new FakeApiError('VALIDATION', { issues });
    });
    await mount(
      api,
      <>
        <Probe as="refused" params={{ kind: 'refused' }} />
        <Probe as="gone" params={{ kind: 'gone' }} />
      </>,
    );
    await tick(POLL_MS * 3);

    expect(rows).toHaveBeenCalledTimes(2);
    expect(state('refused')).toMatchObject({ status: 'error', rows: [], columns: [] });
    expect(state('refused').error).toMatchObject({ code: 'VALIDATION', issues });
    expect(state('gone')).toMatchObject({ status: 'error', rows: [], fetchedAt: null });
    expect(state('gone').error).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('F4-03 asks again on refetch, once for a read on its way', async () => {
    const { rows, api } = setup();
    await mount(api, <Probe />);
    expect(rows).toHaveBeenCalledTimes(1);

    const next = deferred<ReturnType<typeof answer>>();
    rows.mockImplementationOnce(() => next.promise);
    await act(async () => {
      state().refetch();
      state().refetch();
    });
    await tick(1);
    expect(rows).toHaveBeenCalledTimes(2);

    await act(async () => next.resolve(answer(8)));
    await tick(1);
    expect(state().rows).toEqual([['Antwerp', 8]]);
  });

  it('F4-03 keeps one entry per params, whatever their order', async () => {
    const { rows, api } = setup();
    const mounted = await mount(api, <Probe params={{ city: 'Gent', year: 2026 }} />);
    const before = state();

    await mounted.render(<Probe params={{ year: 2026, city: 'Gent' }} />);
    expect(rows).toHaveBeenCalledTimes(1);
    expect(sourceKeys(mounted.client)).toHaveLength(1);
    // Nothing changed, so a block's effects do not run again.
    expect(state()).toBe(before);

    await mounted.render(<Probe params={{ city: 'Luik', year: 2026 }} />);
    expect(rows).toHaveBeenCalledTimes(2);
    expect(rows).toHaveBeenLastCalledWith({
      dataSourceId: 'ds1',
      params: { city: 'Luik', year: 2026 },
    });
    expect(sourceKeys(mounted.client)).toHaveLength(2);
  });

  it('F4-03 takes an undefined param as null', async () => {
    const { rows, api } = setup();
    const mounted = await mount(api, <Probe params={{ city: undefined as unknown as null }} />);
    await mounted.render(<Probe params={{ city: null }} />);
    expect(rows).toHaveBeenCalledTimes(1);
    expect(rows).toHaveBeenCalledWith({ dataSourceId: 'ds1', params: { city: null } });
    expect(sourceKeys(mounted.client)).toEqual([['dataSources', 't1', 'ds1', { city: null }]]);
  });

  it('F4-04 neither polls nor asks again on focus or reconnect, and keys by the tenant first', async () => {
    const { rows, api } = setup();
    const mounted = await mount(api, <Probe />);
    await tick(POLL_MS * 5);
    await awayAndBack();

    expect(rows).toHaveBeenCalledTimes(1);
    expect(sourceKeys(mounted.client)).toEqual([['dataSources', 't1', 'ds1', {}]]);
  });

  it('F4-04 is left alone when the change feed re-reads everything of the tenant', async () => {
    const { fake, rows, api } = setup();
    const mounted = await mount(api, <Probe />);
    await mounted.client.fetchQuery({
      queryKey: ['records', 't1', 'task', 'record', 'a'],
      queryFn: async () => row('a'),
    });
    const feed = createFeedAnswers({
      client: mounted.client,
      tenantId: 't1',
      onVersions: () => {},
    });
    await act(async () => {
      feed.handle({
        cursor: 'c',
        types: [],
        permissionsVersion: 1,
        configVersion: 1,
        all: true,
        reset: false,
        subjects: [],
        pollSeconds: 30,
      });
    });
    await tick(1);
    feed.stop();

    const [records, sources] = [['records'], ['dataSources']].map((queryKey) =>
      mounted.client.getQueryCache().find({ queryKey, exact: false }),
    );
    expect(records?.state.isInvalidated).toBe(true);
    expect(sources?.state.isInvalidated).toBe(false);
    expect(rows).toHaveBeenCalledTimes(1);
    expect(fake.list).not.toHaveBeenCalled();
  });

  it('F4-05 gives an id not in the configuration the error state and no call', async () => {
    const { rows, api } = setup();
    await mount(api, <Probe id="other" />);
    expect(state()).toMatchObject({ status: 'error', columns: [], rows: [], fetchedAt: null });
    expect(state().error).toMatchObject({ code: 'NOT_FOUND', reason: 'data_source_unavailable' });
    await act(async () => state().refetch());
    await tick(POLL_MS);
    await awayAndBack();
    expect(rows).not.toHaveBeenCalled();
  });

  it('F4-05 gives the error state and no call without the feature', async () => {
    const { rows, api } = setup({ feature: false });
    await mount(api, <Probe />);
    expect(state()).toBe(DATA_SOURCE_UNAVAILABLE);
    await act(async () => state().refetch());
    await tick(1);
    expect(rows).not.toHaveBeenCalled();
  });

  it('F4-05 gives the error state to a client without the procedure', async () => {
    const { rows, api } = setup({ procedure: false });
    await mount(api, <Probe />);
    expect(state()).toBe(DATA_SOURCE_UNAVAILABLE);
    expect(state().error).toMatchObject({ code: 'NOT_FOUND', reason: 'data_source_unavailable' });
    expect(rows).not.toHaveBeenCalled();
  });

  it('F4-05 gives the error state to a runtime that has no data sources at all', async () => {
    const root = newRoot();
    await act(async () => {
      root.render(
        <BlockRuntimeContext.Provider value={{ features: [] } as never}>
          <Probe />
          <SourceProbe id="ds1" />
        </BlockRuntimeContext.Provider>,
      );
    });
    expect(state()).toBe(DATA_SOURCE_UNAVAILABLE);
    expect(found).toBeNull();
  });

  it('F4-06 gets the data sources of the configuration from AppRuntime', async () => {
    const { rows, api } = setup();
    const root = newRoot();
    const show = async (id: string) => {
      await act(async () => {
        root.render(
          <I18nextProvider i18n={i18n}>
            <AppRuntime
              config={APP_CONFIG}
              registry={REGISTRY}
              api={api}
              location="/"
              navigate={() => {}}
            >
              <SourceProbe id={id} />
              <Probe id={id} />
            </AppRuntime>
          </I18nextProvider>,
        );
      });
      await tick(1);
    };

    await show('ds1');
    expect(found).toEqual(SALES);
    expect(state().rows).toEqual([['Antwerp', 7]]);

    await show('other');
    expect(found).toBeNull();
    expect(state().error).toMatchObject({ reason: 'data_source_unavailable' });
    expect(rows).toHaveBeenCalledTimes(1);
  });

  it('F4-07 writes nothing of the rows to the device copy', async () => {
    const { rows, api } = setup();
    const put = vi.fn(async () => true);
    const store = {
      put,
      drop: async () => {},
      touch: async () => {},
      profile: async () => null,
      evict: async () => {},
      writeIndex: async () => {},
    } as unknown as DeviceStore;
    const client = createRuntimeQueryClient();
    const stop = persistQueries(client, store, {
      versions: () => ({ permissionsVersion: 1, configVersion: 1 }),
      type: () => ({ digest: 'd', offDevice: [] }),
      preview: false,
      enabled: () => true,
    });
    await mount(api, <Probe />, { client });
    await tick(PERSIST_INTERVAL_MS * 2);
    stop();

    expect(rows).toHaveBeenCalledTimes(1);
    expect(state().status).toBe('success');
    const written = put.mock.calls.map((call) => (call as unknown[])[0]);
    // The writer did run: the `me` answer of the same page is in the copy.
    expect(written).toContainEqual(['me']);
    expect(written.filter((key) => (key as unknown[])[0] === 'dataSources')).toEqual([]);
  });
});

const APP_CONFIG = { ...config([], []), dataSources: [SALES] };
const REGISTRY = testRegistry();
