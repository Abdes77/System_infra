// The history of a record in the data layer (step TUI09S06): the runtime's `useRecordHistory`
// exists with the feature `records.history` and `records.history` in the client; it pages the
// procedure under the record type's key, so a save or the change feed refreshes it, and the
// device copy never stores it.
import {
  type BlockRuntime,
  type HistoryEntry,
  useAction,
  useBlockRuntime,
  useRecordHistory,
} from '@erp/blocks';
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFeedAnswers } from '../src/data/feed.ts';
import { historyKey, recordKey, typeKey } from '../src/data/keys.ts';
import {
  type DeviceStore,
  importDeviceKey,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  type PersistRules,
  persistQueries,
  type RuntimeApi,
  wipeAllDeviceCopies,
} from '../src/index.ts';
import {
  deferred,
  FakeApiError,
  fakeApi,
  fakeHistory,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  row,
  tick,
  version,
} from './data/helpers.tsx';
import { rawKey } from './device/fake-idb.ts';

const TYPE = 'task';
const RECORD = 'rec-1';
const FEATURES = ['core', 'records.history'];

type Seen = ReturnType<typeof useRecordHistory>;
let mounted: Mounted | undefined;
let runtime: BlockRuntime | undefined;
let action: ReturnType<typeof useAction> | undefined;
/** What every render saw, the last one at the end. */
let renders: Seen[] = [];

function Probe({ id = RECORD }: { id?: string | null }) {
  runtime = useBlockRuntime();
  action = useAction();
  renders.push(useRecordHistory(TYPE, id));
  return null;
}

/**
 * The probe in a component of its own per presence of the history, as a block must do that stays on
 * screen when the tenant gains or loses the key: the hooks behind the member come and go with it.
 */
function KeyedProbe() {
  return <Probe key={String(useBlockRuntime().useRecordHistory !== undefined)} />;
}

function hist(): NonNullable<Seen> {
  const last = renders.at(-1);
  if (!last) throw new Error('the runtime offers no history');
  return last;
}
const versions = () => hist().entries.map((e) => e.version);

/** Versions `n` to 1, newest first. */
const entries = (n: number): HistoryEntry[] => Array.from({ length: n }, (_, k) => version(n - k));
const down = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, k) => from - k);

function withHistory(list: HistoryEntry[] = entries(3), features: string[] = FEATURES) {
  const fake = fakeApi([row(RECORD, { title: 'A' })]);
  fake.me.mockImplementation(async () => ({ ...meOf(), features }));
  const history = fakeHistory(list);
  const api = { ...fake.api, records: { ...fake.api.records, history } } as unknown as RuntimeApi;
  return { ...fake, api, history };
}

describe('useRecordHistory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    renders = [];
    runtime = undefined;
    action = undefined;
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });

  it('is null without the feature records.history, and nothing is asked', async () => {
    const { api, history } = withHistory(entries(3), ['core']);
    mounted = await mountRuntime(api, <Probe />);
    await tick(31_000);
    expect(runtime).toBeDefined();
    expect(runtime?.useRecordHistory).toBeUndefined();
    expect(renders.at(-1)).toBeNull();
    expect(history).not.toHaveBeenCalled();
  });

  it('is null without records.history in the client, even with the feature', async () => {
    const fake = fakeApi();
    fake.me.mockImplementation(async () => ({ ...meOf(), features: FEATURES }));
    mounted = await mountRuntime(fake.api, <Probe />);
    await flush();
    expect(runtime?.features).toContain('records.history');
    expect(runtime?.useRecordHistory).toBeUndefined();
    expect(renders.at(-1)).toBeNull();
  });

  it('follows the feature: gone when the tenant loses it, back when it returns', async () => {
    const { api, me, history } = withHistory();
    mounted = await mountRuntime(api, <KeyedProbe />);
    await flush();
    expect(versions()).toEqual([3, 2, 1]);
    me.mockImplementation(async () => ({ ...meOf({ version: 2 }), features: ['core'] }));
    await tick(30_000);
    expect(renders.at(-1)).toBeNull();
    const calls = history.mock.calls.length;
    await tick(31_000);
    expect(history).toHaveBeenCalledTimes(calls);
    me.mockImplementation(async () => ({ ...meOf({ version: 3 }), features: FEATURES }));
    await tick(31_000);
    expect(versions()).toEqual([3, 2, 1]);
  });

  it('reads the first page of 25, loading until it is there', async () => {
    const { api, history } = withHistory(entries(3));
    const answer = deferred<{ entries: HistoryEntry[] }>();
    history.mockImplementationOnce(() => answer.promise);
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(hist()).toMatchObject({ entries: [], isLoading: true, error: null, hasMore: false });
    await act(async () => answer.resolve({ entries: entries(3) }));
    await flush();
    expect(history).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledWith({ typeId: TYPE, id: RECORD, limit: 25 });
    expect(hist()).toMatchObject({
      entries: entries(3),
      isLoading: false,
      error: null,
      hasMore: false,
    });
  });

  it('loads page after page with loadMore, and nothing after the last one', async () => {
    const { api, history } = withHistory(entries(60));
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(versions()).toEqual(down(60, 36));
    expect(hist().hasMore).toBe(true);

    await act(async () => hist().loadMore());
    await flush();
    expect(history).toHaveBeenLastCalledWith({
      typeId: TYPE,
      id: RECORD,
      limit: 25,
      cursor: '25',
    });
    expect(versions()).toEqual(down(60, 11));
    expect(hist()).toMatchObject({ hasMore: true, isLoading: false });

    await act(async () => hist().loadMore());
    await flush();
    expect(versions()).toEqual(down(60, 1));
    expect(hist().hasMore).toBe(false);
    const calls = history.mock.calls.length;
    await act(async () => hist().loadMore());
    await flush();
    expect(history).toHaveBeenCalledTimes(calls);
  });

  it('gives a refusal as error, and the entries after a refetch', async () => {
    const { api, history } = withHistory();
    history.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(hist()).toMatchObject({ entries: [], isLoading: false, hasMore: false });
    expect(hist().error).toMatchObject({ code: 'NOT_FOUND' });
    expect(history).toHaveBeenCalledTimes(1);

    await act(async () => hist().refetch());
    await flush();
    expect(history).toHaveBeenCalledTimes(2);
    expect(hist().error).toBeNull();
    expect(versions()).toEqual([3, 2, 1]);
  });

  it('keeps the loaded pages when a further one is refused, and loadMore asks for it again', async () => {
    const { api, history } = withHistory(entries(30));
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    history.mockRejectedValueOnce(new FakeApiError('INTERNAL'));
    await act(async () => hist().loadMore());
    await flush();
    expect(hist().error).toMatchObject({ code: 'INTERNAL' });
    expect(versions()).toEqual(down(30, 6));
    expect(hist()).toMatchObject({ hasMore: true, isLoading: false });
    await act(async () => hist().loadMore());
    await flush();
    expect(hist().error).toBeNull();
    expect(versions()).toEqual(down(30, 1));
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    'shows nothing of a record the user may not read any more (%s), and all of it when they may again',
    async (code) => {
      const { api, history } = withHistory(entries(30));
      mounted = await mountRuntime(api, <Probe />);
      await flush();
      expect(versions()).toEqual(down(30, 6));

      // The refresh every 30 seconds is refused.
      history.mockRejectedValueOnce(new FakeApiError(code));
      await tick(30_000);
      expect(hist()).toMatchObject({ entries: [], isLoading: false, hasMore: false });
      expect(hist().error).toMatchObject({ code });
      const calls = history.mock.calls.length;
      await act(async () => hist().loadMore());
      expect(history).toHaveBeenCalledTimes(calls);

      await act(async () => hist().refetch());
      await flush();
      expect(hist().error).toBeNull();
      expect(versions()).toEqual(down(30, 6));
    },
  );

  it('keeps a refused record hidden when the next reads fail otherwise', async () => {
    const { api, history } = withHistory();
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(versions()).toEqual([3, 2, 1]);
    history.mockRejectedValueOnce(new FakeApiError('FORBIDDEN'));
    await tick(30_000);
    expect(versions()).toEqual([]);
    // The server is away for a moment: that does not say the record may be read again.
    history.mockRejectedValueOnce(new FakeApiError('INTERNAL'));
    const calls = history.mock.calls.length;
    await act(async () => hist().refetch());
    await flush();
    expect(history).toHaveBeenCalledTimes(calls + 1);
    expect(hist()).toMatchObject({ entries: [], hasMore: false });
    expect(hist().error).toMatchObject({ code: 'FORBIDDEN' });

    await act(async () => hist().refetch());
    await flush();
    expect(hist().error).toBeNull();
    expect(versions()).toEqual([3, 2, 1]);
  });

  it('shows nothing when a further page is refused because the record cannot be read', async () => {
    const { api, history } = withHistory(entries(30));
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    history.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    await act(async () => hist().loadMore());
    await flush();
    expect(hist()).toMatchObject({ entries: [], hasMore: false });
    expect(hist().error).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('asks nothing for a null id, not even by refetch or loadMore', async () => {
    const { api, history } = withHistory();
    mounted = await mountRuntime(api, <Probe id={null} />);
    await flush();
    expect(hist()).toMatchObject({ entries: [], isLoading: false, error: null, hasMore: false });
    await act(async () => {
      hist().refetch();
      hist().loadMore();
    });
    await tick(31_000);
    expect(history).not.toHaveBeenCalled();
  });

  it("never shows another tenant the first one's entries", async () => {
    const { api, me, history } = withHistory();
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(versions()).toEqual([3, 2, 1]);

    // The same type and record id in the second tenant, whose answer is still under way.
    const answer = deferred<{ entries: HistoryEntry[] }>();
    history.mockImplementation(() => answer.promise);
    me.mockImplementation(async () => ({ ...meOf({ tenant: 't2' }), features: FEATURES }));
    renders = [];
    await tick(30_500);
    // Not in one render: the first ones under the new tenant come before its cache is emptied.
    expect(renders.length).toBeGreaterThan(0);
    expect(renders.map((s) => s?.entries.length)).toEqual(renders.map(() => 0));
    expect(hist()).toMatchObject({ entries: [], isLoading: true });
    expect(mounted.client.getQueryData(historyKey('t1', TYPE, RECORD))).toBeUndefined();

    await act(async () => answer.resolve({ entries: [version(7)] }));
    await flush();
    expect(versions()).toEqual([7]);
  });

  it('is refreshed by updateRecord of the type', async () => {
    const list = entries(2);
    const { api, update, history } = withHistory(list);
    update.mockImplementationOnce(async () => {
      list.unshift(version(3));
      return row(RECORD, { title: 'Title 3' }, 3);
    });
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    expect(versions()).toEqual([2, 1]);
    await act(async () => {
      await action?.updateRecord(TYPE, RECORD, 2, { title: 'Title 3' });
    });
    await flush();
    expect(history).toHaveBeenCalledTimes(2);
    expect(versions()).toEqual([3, 2, 1]);
  });

  it('is kept by a refused updateRecord', async () => {
    const { api, update } = withHistory(entries(30));
    update.mockRejectedValueOnce(new FakeApiError('CONFLICT'));
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    await act(async () => hist().loadMore());
    await flush();
    await act(async () => {
      await expect(action?.updateRecord(TYPE, RECORD, 1, { title: 'X' })).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    });
    await flush();
    expect(versions()).toEqual(down(30, 1));
    expect(hist().error).toBeNull();
  });

  it('is refreshed by a change of its type in the feed, not of another type', async () => {
    const list = entries(2);
    const { api, history } = withHistory(list);
    mounted = await mountRuntime(api, <Probe />);
    await flush();
    const feed = createFeedAnswers({
      client: mounted.client,
      tenantId: 't1',
      onVersions: () => {},
      focus: { isFocused: () => true, subscribe: () => () => {} },
    });
    const answer = (typeId: string) => ({
      cursor: 'c1',
      permissionsVersion: 1,
      configVersion: 1,
      types: [{ typeId, ids: [RECORD], partial: false }],
      subjects: [],
      all: false,
      reset: false,
      pollSeconds: 15,
    });
    list.unshift(version(3));
    await act(async () => feed.handle(answer('invoice')));
    await flush();
    expect(history).toHaveBeenCalledTimes(1);
    await act(async () => feed.handle(answer(TYPE)));
    await flush();
    expect(versions()).toEqual([3, 2, 1]);
    feed.stop();
  });
});

describe('the device copy', () => {
  const TENANT = '0190f400-0000-7000-8000-00000000000a';
  let store: DeviceStore;
  let client: QueryClient;
  let stop: () => void = () => {};

  beforeEach(async () => {
    await wipeAllDeviceCopies();
    const key = await importDeviceKey(rawKey().raw);
    store = await openDeviceStore(`${TENANT}:0190f400-0000-7000-8000-00000000000b`, key);
    await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(async () => {
    stop();
    vi.useRealTimers();
    client.clear();
  });

  it('never stores the history, while the record beside it is stored', async () => {
    const rules: PersistRules = {
      versions: () => ({ permissionsVersion: 1, configVersion: 1 }),
      type: () => ({ digest: 'd-task-0000000001', offDevice: [] }),
      preview: false,
      enabled: () => true,
    };
    const key = historyKey(TENANT, TYPE, RECORD);
    expect(key).toHaveLength(6);
    expect(key.slice(0, 3)).toEqual([...typeKey(TENANT, TYPE)]);
    stop = persistQueries(client, store, rules);
    // The history first: were it stored, it would be written no later than the record.
    await client.fetchInfiniteQuery({
      queryKey: key,
      initialPageParam: undefined as string | undefined,
      queryFn: async () => ({ entries: entries(3) }),
      getNextPageParam: () => undefined,
    });
    await client.fetchQuery({
      queryKey: recordKey(TENANT, TYPE, RECORD),
      queryFn: async () => row(RECORD),
    });
    await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS);
    // The store seals on Node's thread pool: wait in real turns until it has written.
    const until = performance.now() + 10_000;
    let keys: string[] = [];
    while (performance.now() < until) {
      keys = (await store.load()).map((e) => JSON.stringify(e.queryKey));
      if (keys.length > 0) break;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    expect(keys).toEqual([JSON.stringify(recordKey(TENANT, TYPE, RECORD))]);
  });
});
