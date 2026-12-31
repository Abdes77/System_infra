// Offline use of the four reads (T21CS04a, docs/design/part-21.md 2.13, 2.14; Q21.39 to Q21.41):
// what answers when the server does not, the changes of the queue over every answer, and the
// polling of a client with offline use. The connection, the queue and the device's stores are
// fakes; the overlay, the local answers and TanStack Query are the real ones.
import type { RecordsQuery } from '@erp/blocks';
import { useDataSourceRows, useLabels, useRecord, useRecords, useTotals } from '@erp/blocks';
import type { RecordRow, RecordTypeDef } from '@erp/records/model';
import { hashKey, onlineManager, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { labelsKey, listKey, recordKey, totalsKey } from '../../src/data/keys.ts';
import {
  labelsOptions,
  listOptions,
  recordOptions,
  totalsOptions,
} from '../../src/data/queries.ts';
import {
  type Connection,
  type ConnectionState,
  createRuntimeQueryClient,
  DEVICE_LIST_MAX_ROWS,
  type DeviceStore,
  followConnection,
  importDeviceKey,
  OFFLINE_CODE,
  type OfflineError,
  type OfflineRuntime,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  POLL_MS,
  pendingView,
  persistQueries,
  type QueueItem,
  type RuntimeApi,
  RuntimeDataProvider,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { rawKey } from '../device/fake-idb.ts';
import { deferred, type FakeApi, FakeApiError, fakeApi, meOf, row, tick } from './helpers.tsx';

const LIST: RecordsQuery = { typeId: 'task', sort: [{ field: 'title', dir: 'asc' }] };
const TOTALS = { typeId: 'task', measures: [{ fn: 'count' as const }] };
const KEYS = {
  list: listKey('t1', LIST),
  record: recordKey('t1', 'task', 'a'),
  labels: labelsKey('t1', 'task', ['a', 'n']),
  totals: totalsKey('t1', TOTALS),
};
const TYPE: RecordTypeDef = {
  id: 'task',
  key: 'task',
  storage: 'json',
  labelFieldId: 'title',
  fields: [{ id: 'title', key: 'title', type: 'text' }],
};
const networkFailure = () => new TypeError('Failed to fetch');

// ---------- fakes ----------

class FakeConnection implements Connection {
  current: ConnectionState = 'online';
  readonly listeners = new Set<(state: ConnectionState) => void>();
  readonly failures: unknown[] = [];
  state = () => this.current;
  subscribe = (listener: (state: ConnectionState) => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  set = (next: ConnectionState) => {
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
  };
  reportFailure = (error: unknown) => {
    this.failures.push(error);
    this.set('offline');
  };
  reportAnswer = () => {};
  stop = () => {};
}

let seq = 0;
const change = (over: Partial<QueueItem>): QueueItem => {
  seq += 1;
  return {
    seq,
    commandId: `c${seq}`,
    kind: 'update',
    typeId: 'task',
    recordId: 'a',
    base: 1,
    after: null,
    values: null,
    madeAt: '2026-01-02T00:00:00.000Z',
    tenantId: 't1',
    userId: 'u1',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
    ...over,
  };
};

/** Offline use with nothing in its stores and its queue. */
function fakeOffline() {
  const connection = new FakeConnection();
  const listeners = new Set<() => void>();
  let view = pendingView([]);
  const entries = new Map<string, unknown>();
  const fake = {
    isOpen: true,
    rows: null as RecordRow[] | null,
    stored: vi.fn(async (key: readonly unknown[]) => entries.get(hashKey(key))),
    workingSet: vi.fn(async (_typeId: string) => fake.rows),
    connection,
    store: (key: QueryKey, value: unknown) => void entries.set(hashKey(key), value),
    queue(...items: QueueItem[]) {
      view = pendingView(items);
      for (const listener of [...listeners]) listener();
    },
    notify() {
      for (const listener of [...listeners]) listener();
    },
    runtime: {} as OfflineRuntime,
  };
  fake.runtime = {
    connection,
    pending: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    source: {
      open: () => fake.isOpen,
      stored: fake.stored,
      workingSet: fake.workingSet,
      labelFieldId: () => 'title',
      type: (typeId) => (typeId === 'task' ? TYPE : null),
      scope: () => ({ user: { id: 'u1' }, now: '2026-01-02T00:00:00.000Z' }),
    },
  };
  return fake;
}

// ---------- the screen ----------

const seen = {} as {
  list: ReturnType<typeof useRecords>;
  record: ReturnType<typeof useRecord>;
  labels: ReturnType<typeof useLabels>;
  totals: ReturnType<typeof useTotals>;
};
function ListProbe() {
  seen.list = useRecords(LIST);
  return null;
}
function RecordProbe({ id = 'a' }: { id?: string }) {
  seen.record = useRecord('task', id);
  return null;
}
function LabelsProbe({ ids = ['a', 'n'] }: { ids?: string[] }) {
  seen.labels = useLabels('task', ids);
  return null;
}
function TotalsProbe() {
  seen.totals = useTotals(TOTALS);
  return null;
}
const All = () => (
  <>
    <ListProbe />
    <RecordProbe />
    <LabelsProbe />
    <TotalsProbe />
  </>
);
const texts = () => seen.list.rows.map((r) => r.values.title);

const undo: (() => unknown)[] = [];

/** Does `what` and lets the queries and the screen follow. */
async function did(what: () => unknown): Promise<void> {
  await act(async () => {
    await what();
  });
  await tick(1);
}

/** Mounts `node` in the provider, whose `me` is known. */
async function mount(
  api: FakeApi,
  offline: OfflineRuntime | undefined,
  node: ReactNode,
  client: QueryClient = createRuntimeQueryClient(),
) {
  const root = createRoot(document.createElement('div'));
  /** Renders `children`, by default with the same offline use; `null` takes it away. */
  const render = (children: ReactNode, use: OfflineRuntime | null = offline ?? null) =>
    act(async () => {
      root.render(
        <RuntimeDataProvider api={api.api} queryClient={client} {...(use ? { offline: use } : {})}>
          {children}
        </RuntimeDataProvider>,
      );
    });
  undo.push(() => act(async () => root.unmount()));
  client.setQueryData(['me'], meOf());
  await render(node);
  await tick(1);
  return { client, render };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(async () => {
  for (const back of undo.splice(0).reverse()) await back();
  vi.useRealTimers();
});

/** An API whose every read ends without an answer. */
function deadApi() {
  const api = fakeApi();
  for (const fn of [api.list, api.get, api.labels, api.totals, api.me]) {
    fn.mockImplementation(async () => {
      throw networkFailure();
    });
  }
  return api;
}

/** One read: how each rung is filled, and what the screen shows of it. */
const READS = [
  {
    name: 'a list',
    key: KEYS.list as QueryKey,
    node: <ListProbe />,
    fn: 'list' as const,
    cached: {
      pages: [{ rows: [row('a', { title: 'cached' })], nextCursor: null }],
      pageParams: [undefined],
    },
    stored: {
      pages: [{ rows: [row('a', { title: 'stored' })], nextCursor: null }],
      pageParams: [null],
    },
    shows: () => texts()[0],
    state: () => seen.list,
  },
  {
    name: 'a record',
    key: KEYS.record as QueryKey,
    node: <RecordProbe />,
    fn: 'get' as const,
    cached: row('a', { title: 'cached' }),
    stored: row('a', { title: 'stored' }),
    shows: () => seen.record.row?.values.title,
    state: () => seen.record,
  },
  {
    name: 'labels',
    key: KEYS.labels as QueryKey,
    node: <LabelsProbe />,
    fn: 'labels' as const,
    cached: { a: 'cached' },
    stored: { a: 'stored' },
    shows: () => seen.labels.labels.a,
    state: () => seen.labels,
  },
];
const WORKING_SET = [
  row('b', { title: 'z' }),
  row('a', { title: 'kept' }),
  { ...row('x', { title: 'a' }), typeId: 'other' },
];

describe.each(READS)('without a connection, $name', (read) => {
  const offlineNow = () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    return offline;
  };

  it('is answered by the cache first', async () => {
    const offline = offlineNow();
    offline.store(read.key, read.stored);
    offline.rows = WORKING_SET;
    const api = fakeApi();
    const client = createRuntimeQueryClient();
    client.setQueryData(read.key, read.cached);
    await mount(api, offline.runtime, read.node, client);
    expect(read.shows()).toBe('cached');
    expect(read.state().status).toBe('success');
    expect(client.getQueryState(read.key)?.fetchStatus).toBe('idle');
    expect(api[read.fn]).not.toHaveBeenCalled();
    expect(offline.stored).not.toHaveBeenCalled();
  });

  it('then by the stored entry of its key', async () => {
    const offline = offlineNow();
    offline.store(read.key, read.stored);
    offline.rows = WORKING_SET;
    const api = fakeApi();
    await mount(api, offline.runtime, read.node);
    expect(read.shows()).toBe('stored');
    expect(read.state().status).toBe('success');
    expect(api[read.fn]).not.toHaveBeenCalled();
    expect(offline.workingSet).not.toHaveBeenCalled();
  });

  it('then by the working set of the type, also when the stored entry cannot be read', async () => {
    const offline = offlineNow();
    offline.stored.mockRejectedValue(new Error('IndexedDB'));
    offline.rows = WORKING_SET;
    await mount(fakeApi(), offline.runtime, read.node);
    expect(read.shows()).toBe('kept');
    expect(read.state().status).toBe('success');
  });

  it('else is the error OFFLINE', async () => {
    const offline = offlineNow();
    const api = fakeApi();
    const { client } = await mount(api, offline.runtime, read.node);
    expect(read.state().status).toBe('error');
    const error = client.getQueryState(read.key)?.error as unknown as OfflineError;
    expect(error).toMatchObject({ code: 'OFFLINE', textKey: 'offline:errors.unavailable' });
    expect(api[read.fn]).not.toHaveBeenCalled();
  });

  it('is never answered by the device while the window is closed', async () => {
    const offline = offlineNow();
    offline.isOpen = false;
    offline.store(read.key, read.stored);
    offline.rows = WORKING_SET;
    await mount(fakeApi(), offline.runtime, read.node);
    expect(read.state().status).toBe('error');
    expect(read.shows()).toBeUndefined();
    expect(offline.stored).not.toHaveBeenCalled();
    expect(offline.workingSet).not.toHaveBeenCalled();
  });

  it('is not answered when the window closes while the store is read', async () => {
    const offline = offlineNow();
    offline.stored.mockImplementation(async () => {
      offline.isOpen = false;
      return read.stored;
    });
    await mount(fakeApi(), offline.runtime, read.node);
    expect(read.state().status).toBe('error');
    expect(read.shows()).toBeUndefined();
  });

  it('stops showing what the device answered once the window has closed', async () => {
    const offline = offlineNow();
    offline.store(read.key, read.stored);
    const { client, render } = await mount(fakeApi(), offline.runtime, read.node);
    expect(read.shows()).toBe('stored');
    offline.isOpen = false;
    await did(() => offline.notify());
    expect(read.shows()).toBeUndefined();
    expect(read.state().status).toBe('error');
    // Nor is it the cache's answer to a later read.
    await render(null);
    await render(read.node);
    await tick(1);
    expect(read.shows()).toBeUndefined();
    expect(client.getQueryState(read.key)?.error).toMatchObject({ code: OFFLINE_CODE });
  });

  it('keeps showing what the server answered after the window has closed', async () => {
    const offline = fakeOffline();
    const api = fakeApi([row('a', { title: 'server' })]);
    api.labels.mockResolvedValue({ a: 'server' });
    const { client } = await mount(api, offline.runtime, read.node);
    offline.isOpen = false;
    await did(() => offline.connection.set('offline'));
    await did(() => client.refetchQueries({ queryKey: read.key }));
    expect(read.shows()).toBe('server');
    expect(read.state().status).toBe('success');
  });
});

describe.each(READS)('with a connection, $name', (read) => {
  const serving = () => {
    const api = fakeApi([row('a', { title: 'server' })]);
    api.labels.mockResolvedValue({ a: 'server' });
    return api;
  };

  it('is the answer of the server, whatever the device holds', async () => {
    const offline = fakeOffline();
    offline.store(read.key, read.stored);
    offline.rows = WORKING_SET;
    await mount(serving(), offline.runtime, read.node);
    expect(read.shows()).toBe('server');
    expect(offline.stored).not.toHaveBeenCalled();
  });

  it('falls back the same way when the network fails, and tells the connection', async () => {
    for (const rung of ['cached', 'stored', 'kept', 'none'] as const) {
      const offline = fakeOffline();
      const client = createRuntimeQueryClient();
      if (rung === 'cached') client.setQueryData(read.key, read.cached);
      if (rung === 'cached' || rung === 'stored') offline.store(read.key, read.stored);
      if (rung !== 'none') offline.rows = WORKING_SET;
      const api = deadApi();
      await mount(api, offline.runtime, read.node, client);
      expect(api[read.fn]).toHaveBeenCalledTimes(1);
      expect(read.shows()).toBe(rung === 'none' ? undefined : rung);
      expect(read.state().status).toBe(rung === 'none' ? 'error' : 'success');
      expect(offline.connection.state()).toBe('offline');
      expect(offline.connection.failures[0]).toBeInstanceOf(TypeError);
    }
  });

  it.each(['FORBIDDEN', 'NETWORK_NOT_ALLOWED'])(
    'shows the %s the server answered; what is kept does not stand in for a refusal',
    async (code) => {
      const offline = fakeOffline();
      offline.store(read.key, read.stored);
      offline.rows = WORKING_SET;
      const api = serving();
      const { client } = await mount(api, offline.runtime, read.node);
      api[read.fn].mockRejectedValue(new FakeApiError(code));
      await did(() => client.refetchQueries({ queryKey: read.key }));
      expect(read.state().status).toBe('error');
      expect(client.getQueryState(read.key)?.error).toMatchObject({ code });
      expect(offline.connection.failures).toEqual([]);
      await did(() => offline.connection.set('offline'));
      await did(() => client.refetchQueries({ queryKey: read.key }));
      expect(read.state().status).toBe('error');
      expect(read.shows()).toBeUndefined();
      expect(offline.stored).not.toHaveBeenCalled();
    },
  );

  it('replaces what the device answered when the connection returns', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    undo.push(followConnection(offline.connection));
    offline.store(read.key, read.stored);
    await mount(serving(), offline.runtime, read.node);
    expect(read.shows()).toBe('stored');
    await did(() => offline.connection.set('online'));
    await tick(1);
    expect(read.shows()).toBe('server');
    // From now on it is the server's: a closed window does not hide it.
    offline.isOpen = false;
    await did(() => offline.notify());
    expect(read.shows()).toBe('server');
  });
});

describe.each(READS)('when offline use ends, $name', (read) => {
  /** The screen shows the stored entry; its window may close; then offline use is taken away. */
  async function ended(api: FakeApi, closed: boolean) {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.store(read.key, read.stored);
    offline.rows = WORKING_SET;
    const { client, render } = await mount(api, offline.runtime, read.node);
    expect(read.shows()).toBe('stored');
    if (closed) {
      offline.isOpen = false;
      await did(() => offline.notify());
      expect(read.shows()).toBeUndefined();
    }
    offline.stored.mockClear();
    const shown: unknown[] = [];
    const Watch = () => {
      shown.push(read.shows());
      return null;
    };
    await render(
      <>
        {read.node}
        <Watch />
      </>,
      null,
    );
    shown.push(read.shows());
    await tick(1);
    return { offline, client, shown };
  }

  it.each([false, true])(
    'what the device answered is replaced by the server (window closed: %s)',
    async (closed) => {
      const api = fakeApi([row('a', { title: 'server' })]);
      api.labels.mockResolvedValue({ a: 'server' });
      const { offline, shown } = await ended(api, closed);
      expect(shown).not.toContain('stored');
      expect(read.shows()).toBe('server');
      expect(read.state().status).toBe('success');
      expect(api[read.fn]).toHaveBeenCalledTimes(1);
      expect(offline.stored).not.toHaveBeenCalled();
    },
  );

  it('nothing of the device is shown when the server does not answer', async () => {
    const { offline, client, shown } = await ended(deadApi(), false);
    expect(shown).not.toContain('stored');
    expect(read.shows()).toBeUndefined();
    expect(read.state().status).toBe('error');
    expect(client.getQueryData(read.key)).toBeUndefined();
    expect(offline.stored).not.toHaveBeenCalled();
  });

  it('a read of the store that is still running answers nothing any more', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    const reading = deferred<unknown>();
    offline.stored.mockReturnValue(reading.promise);
    const api = fakeApi([row('a', { title: 'server' })]);
    api.labels.mockResolvedValue({ a: 'server' });
    const { render } = await mount(api, offline.runtime, read.node);
    await render(read.node, null);
    await did(() => reading.resolve(read.stored));
    expect(read.shows()).toBe('server');
    expect(api[read.fn]).toHaveBeenCalledTimes(1);
  });

  it('a query that is not on screen keeps nothing of the device', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.store(read.key, read.stored);
    const { client, render } = await mount(fakeApi(), offline.runtime, read.node);
    await render(null);
    expect(client.getQueryData(read.key)).toBeDefined();
    await render(null, null);
    expect(client.getQueryData(read.key)).toBeUndefined();
  });
});

describe('what the reads do beside the order', () => {
  it('a list of the working set is filtered, sorted, cut and has no next page', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.rows = [
      row('1', { title: 'c' }),
      row('2', { title: 'b' }),
      row('3', { title: 'skip' }),
      row('4', { title: 'a' }),
    ];
    const query: RecordsQuery = {
      ...LIST,
      limit: 2,
      filter: {
        v: 1,
        root: { op: 'ne', left: { field: 'title' }, right: { value: 'skip' } },
      },
    };
    const client = createRuntimeQueryClient();
    const data = await client.fetchInfiniteQuery(
      listOptions(fakeApi().api, 't1', query, offline.runtime),
    );
    expect(data.pages).toHaveLength(1);
    expect(data.pages[0]?.rows.map((r) => r.id)).toEqual(['4', '2']);
    expect(data.pages[0]?.nextCursor).toBeNull();
  });

  it('keeps the pages read before; there is no next page without a connection', async () => {
    const offline = fakeOffline();
    const api = fakeApi();
    api.list.mockImplementation(async ({ cursor }: { cursor?: string }) =>
      cursor
        ? { rows: [row(cursor, { title: cursor })], nextCursor: cursor === 'k1' ? 'k2' : null }
        : { rows: [row('a', { title: 'A' })], nextCursor: 'k1' },
    );
    const { client } = await mount(api, offline.runtime, <ListProbe />);
    await did(() => seen.list.loadMore());
    expect(texts()).toEqual(['A', 'k1']);
    expect(seen.list.hasMore).toBe(true);

    // The connection fails on the third page: the two pages stay on screen, without an error.
    api.list.mockRejectedValue(networkFailure());
    await did(() => seen.list.loadMore());
    expect(seen.list).toMatchObject({ status: 'success', error: null, hasMore: false });
    expect(texts()).toEqual(['A', 'k1']);
    await did(() => client.refetchQueries({ queryKey: KEYS.list }));
    expect(texts()).toEqual(['A', 'k1']);
    await did(() => offline.connection.set('online'));
    expect(seen.list.hasMore).toBe(true);
  });

  it('totals come from the cache only', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.store(KEYS.totals, { groups: [{ key: null, values: [9] }], truncated: false });
    offline.rows = WORKING_SET;
    await mount(fakeApi(), offline.runtime, <TotalsProbe />);
    expect(seen.totals).toMatchObject({ status: 'error', groups: [] });
    expect(seen.totals.error).toMatchObject({
      code: 'OFFLINE',
      textKey: 'offline:errors.unavailable',
    });
    expect(offline.stored).not.toHaveBeenCalled();
    expect(offline.workingSet).not.toHaveBeenCalled();

    const client = createRuntimeQueryClient();
    client.setQueryData(KEYS.totals, { groups: [{ key: null, values: [3] }], truncated: false });
    const failing = fakeOffline();
    await mount(deadApi(), failing.runtime, <TotalsProbe />, client);
    expect(seen.totals).toMatchObject({ status: 'success', groups: [{ values: [3] }] });
    expect(failing.connection.state()).toBe('offline');
  });

  it('totals asked again without a connection stay as they were, and are read when it is back', async () => {
    const offline = fakeOffline();
    const api = fakeApi();
    api.totals.mockResolvedValue({ groups: [{ key: null, values: [3] }], truncated: false });
    await mount(api, offline.runtime, <TotalsProbe />);
    expect(seen.totals).toMatchObject({ status: 'success', groups: [{ values: [3] }] });
    api.totals.mockResolvedValue({ groups: [{ key: null, values: [4] }], truncated: false });
    const asked = api.totals.mock.calls.length;
    await did(() => offline.connection.set('offline'));
    await did(() => seen.totals.refetch?.());
    expect(seen.totals).toMatchObject({ status: 'success', groups: [{ values: [3] }] });
    expect(api.totals).toHaveBeenCalledTimes(asked);
    await did(() => offline.connection.set('online'));
    await did(() => seen.totals.refetch?.());
    expect(seen.totals).toMatchObject({ status: 'success', groups: [{ values: [4] }] });
  });

  // Stored totals (track TS9B, at its merge of main): an answer from them carries `computedAt`, a
  // live one in a preview `advice`. Neither outlives the groups they came with.
  it.each([
    ['computedAt', { computedAt: '2026-01-02T00:00:00.000Z' }],
    ['advice', { advice: { reason: 'group' } }],
  ] as const)(
    'a total the server refuses on a re-read shows nothing of the answer before, its %s included',
    async (member, extra) => {
      const offline = fakeOffline();
      const api = fakeApi();
      api.totals.mockResolvedValue({
        groups: [{ key: null, values: [3] }],
        truncated: false,
        ...extra,
      });
      const { client } = await mount(api, offline.runtime, <TotalsProbe />);
      expect(seen.totals).toMatchObject({ status: 'success', groups: [{ values: [3] }], ...extra });
      api.totals.mockRejectedValue(new FakeApiError('FORBIDDEN'));
      await did(() => client.refetchQueries({ queryKey: KEYS.totals }));
      // The answer left the cache with the refusal; the hook shows none of it.
      expect(client.getQueryData(KEYS.totals)).toBeUndefined();
      expect(seen.totals).toMatchObject({ status: 'error', groups: [], truncated: false });
      expect(seen.totals).not.toHaveProperty(member);
    },
  );

  it('what a related refusal left in doubt is answered by neither the cache nor the device', async () => {
    const offline = fakeOffline();
    offline.store(KEYS.list, {
      pages: [{ rows: [row('a')], nextCursor: null }],
      pageParams: [null],
    });
    offline.rows = WORKING_SET;
    const api = fakeApi();
    const { client } = await mount(api, offline.runtime, <All />);
    expect(seen.list.rows).not.toEqual([]);
    api.get.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    for (const read of [api.list, api.labels, api.totals]) read.mockRejectedValue(networkFailure());
    await did(() => client.refetchQueries({ queryKey: KEYS.record }));
    await tick(1);
    expect(seen.list).toMatchObject({ status: 'error', rows: [] });
    expect(seen.totals).toMatchObject({ status: 'error', groups: [] });
    expect(seen.labels.labels).toEqual({});
  });

  it('a cursor the server does not take refuses no row: the list starts over with them on screen', async () => {
    const offline = fakeOffline();
    const api = fakeApi();
    const page = (id: string, nextCursor: string | null) => ({ rows: [row(id)], nextCursor });
    api.list.mockResolvedValue(page('a', 'old'));
    await mount(api, offline.runtime, <ListProbe />);
    const first = deferred<ReturnType<typeof page>>();
    api.list.mockImplementation(async (input) => {
      if (input?.cursor === 'new') return page('b', null);
      if (input?.cursor === undefined) return first.promise;
      throw new FakeApiError('VALIDATION', {
        issues: [{ path: 'cursor', code: 'invalid_cursor' }],
      });
    });
    await did(() => seen.list.loadMore());
    expect(seen.list).toMatchObject({ status: 'success', error: null, rows: [{ id: 'a' }] });
    await did(() => first.resolve(page('a', 'new')));
    await tick(1);
    expect(seen.list).toMatchObject({ status: 'success', rows: [{ id: 'a' }, { id: 'b' }] });
  });

  it('a read refused before offline use began is not answered by the device after', async () => {
    const offline = fakeOffline();
    offline.store(KEYS.record, row('a', { title: 'stored' }));
    const api = fakeApi();
    const { client, render } = await mount(api, undefined, <RecordProbe />);
    api.get.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    await did(() => client.refetchQueries({ queryKey: KEYS.record }));
    await did(() => render(<RecordProbe />, offline.runtime));
    api.get.mockRejectedValue(networkFailure());
    await did(() => offline.connection.set('offline'));
    await did(() => client.refetchQueries({ queryKey: KEYS.record }));
    expect(seen.record).toMatchObject({ status: 'error', row: null });
  });

  it('a record the server no longer has is not brought back from the device', async () => {
    const offline = fakeOffline();
    offline.store(KEYS.record, row('a', { title: 'stored' }));
    offline.rows = WORKING_SET;
    const { client } = await mount(fakeApi([]), offline.runtime, <RecordProbe />);
    await did(() => offline.connection.set('offline'));
    await did(() => client.refetchQueries({ queryKey: KEYS.record }));
    expect(seen.record).toMatchObject({ status: 'success', row: null });
  });

  it('a row that reaches the cache while the store is read wins over the stored one', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    const reading = deferred<unknown>();
    offline.stored.mockReturnValue(reading.promise);
    const { client } = await mount(fakeApi(), offline.runtime, <RecordProbe />);
    await did(() => {
      client.setQueryData(KEYS.record, row('a', { title: 'sent' }, 2));
      reading.resolve(row('a', { title: 'stored' }));
    });
    await tick(1);
    expect(seen.record.row?.values.title).toBe('sent');
  });

  it('the server is asked when the connection returns while the store is read', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    undo.push(followConnection(offline.connection));
    const reading = deferred<unknown>();
    offline.stored.mockReturnValue(reading.promise);
    const api = fakeApi([row('a', { title: 'server' })]);
    await mount(api, offline.runtime, <RecordProbe />);
    await did(() => offline.connection.set('online'));
    await did(() => reading.resolve(row('a', { title: 'stored' })));
    expect(seen.record.row?.values.title).toBe('server');
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('a prefetch without the option reads through the offline use of its client', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.store(KEYS.record, row('a', { title: 'stored' }));
    const api = fakeApi();
    const { client } = await mount(api, offline.runtime, null);
    await client.prefetchQuery(recordOptions(api.api, 't1', 'task', 'a'));
    expect(client.getQueryData(KEYS.record)).toMatchObject({ values: { title: 'stored' } });
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('the changes waiting in the queue', () => {
  const created = () =>
    change({ kind: 'create', recordId: 'n', base: null, values: { title: 'New' } });

  const All2 = () => (
    <>
      <ListProbe />
      <RecordProbe />
      <LabelsProbe />
    </>
  );

  it.each(['online', 'offline'] as const)(
    'show over a list, a record and labels while %s; the cache keeps the answer',
    async (state) => {
      const offline = fakeOffline();
      const api: FakeApi = fakeApi([row('a', { title: 'A' }), row('b', { title: 'B' })]);
      api.labels.mockImplementation(async ({ ids }: { ids: string[] }) =>
        ids.includes('a') ? { a: 'A' } : {},
      );
      const { client, render } = await mount(api, offline.runtime, <All2 />);
      await did(() => offline.connection.set(state));
      const answers = () =>
        [KEYS.list, KEYS.record, KEYS.labels].map((k) => client.getQueryData(k));
      const before = structuredClone(answers());

      await did(() => offline.queue(created(), change({ values: { title: 'Mine' } })));
      expect(texts()).toEqual(['Mine', 'B', 'New']);
      expect(seen.record.row?.values.title).toBe('Mine');
      expect(seen.labels.labels).toEqual({ a: 'Mine', n: 'New' });
      expect(answers()).toEqual(before);

      // An answer read while they wait is shown under them too.
      await did(() => client.refetchQueries({ queryKey: ['records'] }));
      expect(texts()).toEqual(['Mine', 'B', 'New']);
      expect(answers()).toEqual(before);

      // The record made on the device, opened: the server has none.
      await render(<RecordProbe id="n" />);
      await tick(1);
      expect(seen.record).toMatchObject({ status: 'success', row: { values: { title: 'New' } } });
      expect(client.getQueryData(recordKey('t1', 'task', 'n'))).toBeNull();
      await render(<LabelsProbe ids={['n']} />);
      await tick(1);
      expect(seen.labels).toEqual({ status: 'success', labels: { n: 'New' } });

      await render(<All2 />);
      await did(() => offline.queue(change({ kind: 'remove' })));
      expect(texts()).toEqual(['B']);
      expect(seen.record.row).toBeNull();
      expect(seen.labels.labels).toEqual({});
      expect(answers()).toEqual(before);

      await did(() => offline.queue());
      expect(texts()).toEqual(['A', 'B']);
      expect(seen.record.row?.values.title).toBe('A');
    },
  );

  it('show over what the device answers', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.rows = [row('a', { title: 'A' })];
    offline.queue(created(), change({ values: { title: 'Mine' } }));
    await mount(fakeApi(), offline.runtime, <All2 />);
    expect(texts()).toEqual(['Mine', 'New']);
    expect(seen.record.row?.values.title).toBe('Mine');
    expect(seen.labels.labels).toEqual({ a: 'Mine', n: 'New' });
  });

  it('do not change what is laid over an unchanged answer until they change', async () => {
    const offline = fakeOffline();
    offline.queue(change({ values: { title: 'Mine' } }));
    const { render } = await mount(fakeApi(), offline.runtime, <All2 />);
    const { rows } = seen.list;
    const { labels } = seen.labels;
    const record = seen.record.row;
    await render(<All2 />);
    expect(seen.list.rows).toBe(rows);
    expect(seen.record.row).toBe(record);
    expect(seen.labels.labels).toBe(labels);
  });
});

describe('the queries of a client with offline use', () => {
  const optionsOf = (client: QueryClient, key: QueryKey) =>
    client.getQueryCache().get(hashKey(key))?.observers[0]?.options;

  it('run in every network state, and are read again when the connection returns', async () => {
    const offline = fakeOffline();
    const { client } = await mount(fakeApi(), offline.runtime, <All />);
    for (const key of [...Object.values(KEYS), ['me']]) {
      expect(optionsOf(client, key)).toMatchObject({
        networkMode: 'always',
        refetchOnReconnect: true,
      });
    }
  });

  it('do not poll while offline, and poll again after', async () => {
    const offline = fakeOffline();
    const api = fakeApi();
    await mount(api, offline.runtime, <All />);
    const calls = () =>
      [api.me, api.list, api.get, api.labels, api.totals].map((fn) => fn.mock.calls.length);
    const start = calls();
    await tick(POLL_MS);
    expect(calls()).toEqual(start.map((n) => n + 1));
    await did(() => offline.connection.set('offline'));
    await tick(3 * POLL_MS);
    expect(calls()).toEqual(start.map((n) => n + 1));
    expect(offline.stored).not.toHaveBeenCalled();
    await did(() => offline.connection.set('weak'));
    await tick(POLL_MS);
    expect(calls()).toEqual(start.map((n) => n + 2));
  });

  it('go back to what they were when offline use ends', async () => {
    const offline = fakeOffline();
    const client = createRuntimeQueryClient();
    const before = client.getDefaultOptions();
    await mount(fakeApi(), offline.runtime, null, client);
    expect(client.getDefaultOptions().queries?.networkMode).toBe('always');
    await mount(fakeApi(), undefined, null, client);
    expect(client.getDefaultOptions()).toEqual(before);
  });

  it('without the option are as they were: no select, no network mode', async () => {
    const { client } = await mount(fakeApi(), undefined, <All />);
    for (const key of Object.values(KEYS)) {
      const options = optionsOf(client, key);
      expect(options).toBeDefined();
      expect(options && 'select' in options).toBe(false);
      expect(options?.networkMode).toBeUndefined();
      expect(options?.refetchOnReconnect).toBe(true);
    }
    const { api } = fakeApi();
    const shapes = {
      list: listOptions(api, 't1', LIST),
      record: recordOptions(api, 't1', 'task', 'a'),
      labels: labelsOptions(api, 't1', 'task', ['a', 'n']),
      totals: totalsOptions(api, 't1', TOTALS),
    };
    expect(shapes).toMatchInlineSnapshot(`
      {
        "labels": {
          "queryFn": [Function],
          "queryKey": [
            "records",
            "t1",
            "task",
            "labels",
            [
              "a",
              "n",
            ],
          ],
        },
        "list": {
          "getNextPageParam": [Function],
          "initialPageParam": undefined,
          "queryFn": [Function],
          "queryKey": [
            "records",
            "t1",
            "task",
            "list",
            {
              "filter": null,
              "limit": null,
              "sort": [
                {
                  "dir": "asc",
                  "field": "title",
                },
              ],
            },
          ],
        },
        "record": {
          "queryFn": [Function],
          "queryKey": [
            "records",
            "t1",
            "task",
            "record",
            "a",
          ],
        },
        "totals": {
          "queryFn": [Function],
          "queryKey": [
            "records",
            "t1",
            "task",
            "totals",
            {
              "filter": null,
              "groupBy": null,
              "measures": [
                {
                  "fn": "count",
                },
              ],
            },
          ],
        },
      }
    `);
  });
});

describe('followConnection', () => {
  it("makes TanStack Query's onlineManager follow the connection, not the browser", () => {
    const connection = new FakeConnection();
    connection.current = 'offline';
    const back = followConnection(connection);
    expect(onlineManager.isOnline()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(onlineManager.isOnline()).toBe(false);
    connection.set('weak');
    expect(onlineManager.isOnline()).toBe(true);
    window.dispatchEvent(new Event('offline'));
    expect(onlineManager.isOnline()).toBe(true);
    connection.set('offline');
    expect(onlineManager.isOnline()).toBe(false);

    back();
    expect(connection.listeners.size).toBe(0);
    expect(onlineManager.isOnline()).toBe(true);
    window.dispatchEvent(new Event('offline'));
    expect(onlineManager.isOnline()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(onlineManager.isOnline()).toBe(true);
  });
});

describe('the device copy', () => {
  /** Follows `client` as T13A's boot does; `put` and `drop` say what would be written. */
  function follow(client: QueryClient) {
    const put = vi.fn(async (_key: readonly unknown[], ..._rest: unknown[]) => true);
    const drop = vi.fn(async (_keys: readonly (readonly unknown[])[]) => {});
    const none = async () => null;
    undo.push(
      persistQueries(
        client,
        { put, drop, touch: none, profile: none, evict: none, writeIndex: none } as never,
        {
          preview: false,
          enabled: () => true,
          versions: () => ({ permissionsVersion: 1, configVersion: 1 }),
          type: () => ({ digest: 'd', offDevice: [] }),
        },
      ),
    );
    const keys = () => put.mock.calls.map(([key]) => hashKey(key));
    return { put, drop, keys };
  }

  it('stores no answer of the device, and stores the answer of the server that follows', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    offline.rows = WORKING_SET;
    offline.store(KEYS.record, row('a', { title: 'stored' }));
    const client = createRuntimeQueryClient();
    const copy = follow(client);
    await mount(fakeApi(), offline.runtime, <All />, client);
    // Read again: now the cache answers.
    await did(() => client.refetchQueries({ queryKey: ['records'] }));
    await tick(PERSIST_INTERVAL_MS);
    expect(copy.keys().filter((k) => k.includes('records'))).toEqual([]);

    await did(() => offline.connection.set('online'));
    await did(() => client.refetchQueries({ queryKey: ['records'] }));
    await tick(PERSIST_INTERVAL_MS);
    expect(copy.keys()).toContain(hashKey(KEYS.list));
    expect(copy.keys()).toContain(hashKey(KEYS.record));
  });

  it('stores the answer, not the changes laid over it', async () => {
    const offline = fakeOffline();
    offline.queue(change({ values: { title: 'Mine' } }));
    const client = createRuntimeQueryClient();
    const copy = follow(client);
    await mount(fakeApi([row('a', { title: 'A' })]), offline.runtime, <RecordProbe />, client);
    expect(seen.record.row?.values.title).toBe('Mine');
    await tick(PERSIST_INTERVAL_MS);
    const written = copy.put.mock.calls.find(([key]) => hashKey(key) === hashKey(KEYS.record));
    expect(written?.[3]).toMatchObject({ values: { title: 'A' } });
  });

  it('drops the entry of a record the server no longer has', async () => {
    const client = createRuntimeQueryClient();
    const copy = follow(client);
    await mount(fakeApi([]), fakeOffline().runtime, <RecordProbe />, client);
    await tick(PERSIST_INTERVAL_MS);
    expect(copy.drop).toHaveBeenCalledWith([KEYS.record]);
  });

  it('drops the older entry of a list whose new answer is too long to store', async () => {
    const client = createRuntimeQueryClient();
    const copy = follow(client);
    const rows = Array.from({ length: DEVICE_LIST_MAX_ROWS + 1 }, (_, n) => row(`r${n}`, {}));
    await mount(fakeApi(rows), fakeOffline().runtime, <ListProbe />, client);
    await tick(PERSIST_INTERVAL_MS);
    expect(copy.keys()).not.toContain(hashKey(KEYS.list));
    expect(copy.drop).toHaveBeenCalledWith([KEYS.list]);
  });

  it('reads one entry by its query key', async () => {
    vi.useRealTimers();
    await wipeAllDeviceCopies();
    const key = await importDeviceKey(rawKey().raw);
    const open = async (): Promise<DeviceStore> => openDeviceStore('t1:u1', key);
    const store = await open();
    await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
    const versions = { permissionsVersion: 3, configVersion: 7, items: [], digest: 'd' };
    await store.put(KEYS.list, 'list', 'task', READS[0]?.stored, versions);
    await store.put(KEYS.record, 'record', 'task', row('a', { title: 'stored' }), versions);
    // A later start of the page: nothing is known of the entries yet.
    const later = await open();
    expect(await later.read(KEYS.record)).toMatchObject({
      queryKey: KEYS.record,
      value: { id: 'a', values: { title: 'stored' } },
      permissionsVersion: 3,
      configVersion: 7,
      digest: 'd',
    });
    expect(await later.read(recordKey('t1', 'task', 'b'))).toBeNull();
    await later.drop([KEYS.record]);
    expect(await later.read(KEYS.record)).toBeNull();
    await wipeAllDeviceCopies();
  });
});

// Main's data sources (T09F) in a start without a connection: no copy of their rows is kept.
describe('the rows of a data source without a connection', () => {
  it('fail at once and ask this device nothing; asked again, the server answers', async () => {
    const offline = fakeOffline();
    offline.connection.current = 'offline';
    undo.push(followConnection(offline.connection));
    const answer = {
      columns: [],
      rows: [['Antwerp']],
      truncated: false,
      fetchedAt: '2026-12-22T10:00:00.000Z',
      cached: false,
    };
    const rows = vi.fn<() => Promise<typeof answer>>(async () => {
      throw networkFailure();
    });
    const api = { ...deadApi().api, dataSources: { rows } } as unknown as RuntimeApi;
    const client = createRuntimeQueryClient();
    client.setQueryData(['me'], { ...meOf(), features: ['core', 'datasources.core'] });
    let shown = {} as ReturnType<typeof useDataSourceRows>;
    const Probe = () => {
      shown = useDataSourceRows('ds1', {});
      return null;
    };
    const root = createRoot(document.createElement('div'));
    undo.push(() => act(async () => root.unmount()));
    const sources = [{ id: 'ds1', key: 'sales', name: { en: 'Sales' }, params: [], columns: [] }];
    await did(() =>
      root.render(
        <RuntimeDataProvider
          api={api}
          queryClient={client}
          dataSources={sources}
          offline={offline.runtime}
        >
          <Probe />
        </RuntimeDataProvider>,
      ),
    );
    expect(rows).toHaveBeenCalledTimes(1);
    expect(shown).toMatchObject({ status: 'error', rows: [] });
    expect(offline.stored).not.toHaveBeenCalled();
    expect(offline.workingSet).not.toHaveBeenCalled();
    // Nothing repeats it: each new read may cost an outside call.
    await tick(3 * POLL_MS);
    expect(rows).toHaveBeenCalledTimes(1);
    rows.mockResolvedValue(answer);
    await did(() => offline.connection.set('online'));
    await did(() => shown.refetch());
    expect(shown).toMatchObject({ status: 'success', rows: [['Antwerp']] });
  });
});
