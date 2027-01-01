// After the server refused a read, nothing on screen comes from its last answer (keeper's repairs
// 7, order 528): with offline use off as with it on (`offline-reads.test.tsx`), in every hook that
// reads through the runtime's cache. A read that merely failed keeps its last answer.
import {
  type ComputedState,
  type DataSourceRowsState,
  type HistoryState,
  type LabelsState,
  type PeopleState,
  type RecordsState,
  type TimelineState,
  useComputed,
  useDataSourceRows,
  useLabels,
  usePeople,
  usePeopleNames,
  useRecord,
  useRecordHistory,
  useRecords,
  useTimeline,
  useTotals,
} from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { QueryClient, QueryObserver, useQuery } from '@tanstack/react-query';
import { act, memo, type ReactNode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listKey, personKey, printPreviewKey, recordKey } from '../../src/data/keys.ts';
import {
  clearRuntimeCache,
  createRuntimeQueryClient,
  type RuntimeApi,
  RuntimeDataProvider,
} from '../../src/index.ts';
import {
  actions,
  comment,
  deferred,
  FakeApiError,
  fakeApi,
  fakeComments,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  Probe,
  seen as probed,
  row,
  tick,
} from './helpers.tsx';

const POLL = 30_000;
const SOURCE = {
  id: 'ds1',
  key: 'sales',
  name: { en: 'Sales' },
  kind: 'http',
  params: [],
} as never;

/** What the server says of each procedure; a test changes it between two reads. */
type Say = () => unknown;
const says: Record<string, Say> = {};
const fail = (error: unknown) => () => {
  throw error;
};
const refuse = (code: string) => fail(new FakeApiError(code));
const ask = (name: string) => vi.fn(async () => (says[name] as Say)());

let calls: Record<string, ReturnType<typeof ask>>;
let mounted: Mounted | undefined;

function makeApi(): RuntimeApi {
  calls = Object.fromEntries(Object.keys(says).map((name) => [name, ask(name)]));
  const fake = fakeApi();
  return {
    ...fake.api,
    me: {
      get: vi.fn(async () => ({
        ...meOf(),
        features: ['core', 'records.comments', 'records.history', 'datasources.core'],
      })),
    },
    records: {
      ...fake.api.records,
      list: calls.list,
      get: calls.get,
      totals: calls.totals,
      labels: calls.labels,
      computed: calls.computed,
      search: calls.search,
      history: calls.history,
    },
    formulas: { plans: vi.fn(async () => ({ types: {} })) },
    people: { list: calls.people },
    comments: { ...fakeComments([]).comments, list: calls.timeline },
    dataSources: { rows: calls.source },
  } as unknown as RuntimeApi;
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(says, {
    list: () => ({ rows: [row('a', { title: 'Secret' })], nextCursor: null }),
    get: () => row('a', { title: 'Secret' }),
    totals: () => ({ groups: [{ key: null, values: [7] }], truncated: false }),
    labels: () => ({ a: 'Secret' }),
    computed: () => ({ a: { total: { value: 7, partial: false } } }),
    people: () => ({ people: [{ id: 'u2', name: 'Secret' }] }),
    timeline: () => ({
      entries: [comment('c1', '2026-01-01T00:00:00.000Z')],
      nextCursor: null,
    }),
    history: () => ({
      entries: [
        {
          version: 1,
          at: '2026-01-01T00:00:00.000Z',
          action: 'update',
          actor: { userId: 'u2', staff: false, system: false },
          changes: { title: ['Secret', 'Other'] },
        },
      ],
    }),
    source: () => ({
      columns: [{ key: 'x', type: 'text' }],
      rows: [{ x: 'Secret' }],
      truncated: false,
      fetchedAt: '2026-01-01T00:00:00.000Z',
    }),
    search: () => ({ rows: [row('a', { title: 'Secret' })] }),
  } satisfies Record<string, Say>);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

/** One reader of the cache: what it shows, and how it is read again. */
interface Reader {
  name: string;
  /** The procedure it asks. */
  asks: string;
  use(): { shows: boolean; status: unknown; code: string | undefined; refetch?: () => void };
}
const codeOf = (error: { code: string } | null) => error?.code;
const READERS: Reader[] = [
  {
    name: 'useRecords',
    asks: 'list',
    use: () => {
      const s: RecordsState = useRecords({ typeId: 'task' });
      return { shows: s.rows.length > 0, status: s.status, code: codeOf(s.error) };
    },
  },
  {
    name: 'useRecord',
    asks: 'get',
    use: () => {
      const s = useRecord('task', 'a');
      return { shows: s.row !== null, status: s.status, code: codeOf(s.error) };
    },
  },
  {
    name: 'useTotals',
    asks: 'totals',
    use: () => {
      const s = useTotals({ typeId: 'task', measures: [{ fn: 'count' }] });
      return { shows: s.groups.length > 0, status: s.status, code: codeOf(s.error) };
    },
  },
  {
    name: 'useLabels',
    asks: 'labels',
    use: () => {
      const s: LabelsState = useLabels('task', ['a']);
      return { shows: Object.keys(s.labels).length > 0, status: s.status, code: undefined };
    },
  },
  {
    name: 'usePeople',
    asks: 'people',
    use: () => {
      const s: PeopleState = usePeople('sec');
      return { shows: s.people.length > 0, status: s.status, code: undefined };
    },
  },
  {
    name: 'useComputed',
    asks: 'computed',
    use: () => {
      const s: ComputedState = useComputed('task', ['a']);
      return {
        shows: Object.keys(s.values).length > 0,
        status: s.error ? 'error' : s.loading ? 'pending' : 'success',
        code: codeOf(s.error),
      };
    },
  },
  {
    name: 'useTimeline',
    asks: 'timeline',
    use: () => {
      const s: TimelineState = useTimeline('task', 'a');
      return { shows: s.entries.length > 0, status: s.status, code: codeOf(s.error) };
    },
  },
  {
    name: 'useRecordHistory',
    asks: 'history',
    use: () => {
      const s = useRecordHistory('task', 'a') as HistoryState;
      return {
        shows: s.entries.length > 0,
        status: s.error ? 'error' : s.isLoading ? 'pending' : 'success',
        code: codeOf(s.error),
      };
    },
  },
  {
    name: 'useDataSourceRows',
    asks: 'source',
    use: () => {
      const s: DataSourceRowsState = useDataSourceRows('ds1', {});
      const { refetch } = s;
      return { shows: s.rows.length > 0, status: s.status, code: codeOf(s.error), refetch };
    },
  },
  {
    // What `apps/client/src/views/search.tsx` does with the runtime's client.
    name: 'a query of a view',
    asks: 'search',
    use: () => {
      const s = useQuery({
        queryKey: ['records.search', 'sec'],
        queryFn: () => (calls.search as () => Promise<{ rows: RecordRow[] }>)(),
      });
      return {
        shows: (s.data?.rows.length ?? 0) > 0,
        status: s.status,
        code: (s.error as { code?: string } | null)?.code,
      };
    },
  },
];

let shown: ReturnType<Reader['use']>;
/** Every state drawn since the last `again`: nothing may flash up between two of them. */
let drawn: boolean[];
function Reading({ reader }: { reader: Reader }) {
  shown = reader.use();
  drawn.push(shown.shows);
  return null;
}

async function mount(node: ReactNode): Promise<Mounted> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = createRuntimeQueryClient();
  drawn = [];
  await act(async () =>
    root.render(
      <RuntimeDataProvider api={makeApi()} queryClient={client} dataSources={[SOURCE]}>
        {node}
      </RuntimeDataProvider>,
    ),
  );
  await flush();
  mounted = {
    client,
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
  return mounted;
}

/** Reads again: by the poll, or by hand where a reader has none. */
async function again(): Promise<void> {
  if (shown.refetch) {
    await act(async () => shown.refetch?.());
    await flush();
  } else await tick(POLL);
}

describe.each(READERS)('$name after a refusal', (reader) => {
  const start = async () => {
    await mount(<Reading reader={reader} />);
    expect(shown).toMatchObject({ shows: true, status: 'success' });
  };
  const code = (of: string) => (shown.code === undefined ? {} : { code: of });

  it.each(['FORBIDDEN', 'NOT_FOUND', 'UNAUTHENTICATED', 'NETWORK_NOT_ALLOWED', 'TENANT_LOCKED'])(
    '%s: the last answer is gone, and stays gone when the next reads fail',
    async (refusal) => {
      await start();
      says[reader.asks] = refuse(refusal);
      await again();
      expect(shown).toMatchObject({ shows: false, status: 'error', ...code(refusal) });
      drawn = [];
      says[reader.asks] = refuse('INTERNAL_SERVER_ERROR');
      await again();
      expect(shown).toMatchObject({ shows: false, status: 'error' });
      says[reader.asks] = fail(new TypeError('Failed to fetch'));
      await again();
      expect(shown).toMatchObject({ shows: false, status: 'error' });
      expect(drawn).not.toContain(true);
    },
  );

  it('stays an error while it is read again, however long the server takes', async () => {
    await start();
    says[reader.asks] = refuse('FORBIDDEN');
    await again();
    const slow = deferred<unknown>();
    says[reader.asks] = () => slow.promise;
    await again();
    expect(shown).toMatchObject({ shows: false, status: 'error', ...code('FORBIDDEN') });
    slow.reject(new FakeApiError('FORBIDDEN'));
    await flush();
    expect(shown).toMatchObject({ shows: false, status: 'error' });
  });

  it('shows the answer again once the server gives one', async () => {
    const answer = says[reader.asks] as Say;
    await start();
    says[reader.asks] = refuse('FORBIDDEN');
    await again();
    says[reader.asks] = answer;
    await again();
    expect(shown).toMatchObject({ shows: true, status: 'success' });
  });

  it.each([
    ['a network fault', () => new TypeError('Failed to fetch')],
    ['a fault of the server', () => new FakeApiError('INTERNAL_SERVER_ERROR')],
    ['a server that is busy', () => new FakeApiError('RATE_LIMITED')],
  ])('%s without a refusal keeps the last answer beside the error', async (_name, error) => {
    await start();
    drawn = [];
    says[reader.asks] = fail(error());
    await again();
    await again();
    expect(shown).toMatchObject({ shows: true, status: 'error' });
    expect(drawn).not.toContain(false);
  });
});

describe('what was read about the same thing', () => {
  const LIST = listKey('t1', { typeId: 'task' });
  const holds = (client: QueryClient, text: string) =>
    client
      .getQueryCache()
      .getAll()
      .filter((q) => JSON.stringify(q.state.data ?? null).includes(text))
      .map((q) => q.queryKey);

  function Readers({ names }: { names: string[] }) {
    return READERS.filter((r) => names.includes(r.name)).map((r) => (
      <Reading key={r.name} reader={r} />
    ));
  }

  it('a refused record leaves nothing of its type that is off screen, search hits included', async () => {
    let names = [
      'useRecords',
      'useLabels',
      'useComputed',
      'useTimeline',
      'useRecordHistory',
      'a query of a view',
    ];
    const host = document.createElement('div');
    const root = createRoot(host);
    const client = createRuntimeQueryClient();
    const api = makeApi();
    drawn = [];
    const draw = () =>
      act(async () =>
        root.render(
          <RuntimeDataProvider api={api} queryClient={client}>
            <Readers names={names} />
          </RuntimeDataProvider>,
        ),
      );
    await draw();
    await flush();
    expect(holds(client, 'Secret').length).toBe(4);
    names = ['useRecord'];
    says.get = refuse('NOT_FOUND');
    await draw();
    await flush();
    expect(holds(client, 'Secret')).toEqual([]);
    expect(holds(client, 'c1')).toEqual([]);
    expect(holds(client, '"total"')).toEqual([]);
    await act(async () => root.unmount());
  });

  it('what is on screen of the type is read again at once, once, and stays meanwhile', async () => {
    await mount(<Readers names={['useRecords', 'useRecord']} />);
    const { client } = mounted as Mounted;
    const slow = deferred<unknown>();
    says.get = refuse('NOT_FOUND');
    // The list's own poll of the same moment is answered from before; then the record is refused.
    await act(async () => {
      says.list = () => slow.promise;
      await client.refetchQueries({ queryKey: recordKey('t1', 'task', 'a') });
    });
    const asked = calls.list?.mock.calls.length;
    expect(asked).toBe(2);
    expect(client.getQueryData(LIST)).toBeDefined();
    slow.resolve({ rows: [], nextCursor: null });
    await flush();
    expect(client.getQueryData(LIST)).toMatchObject({ pages: [{ rows: [] }] });
    // Refused at every poll from here: the list follows its own clock only.
    await tick(POLL * 3);
    expect((calls.list?.mock.calls.length ?? 0) - (asked ?? 0)).toBe(3);
  });

  it('names go from a component nothing else draws anew, also while they are asked again', async () => {
    let names: Record<string, string> = {};
    const Names = memo(() => {
      names = usePeopleNames(['u2']);
      return null;
    });
    let search: (query: string) => void = () => {};
    function Search() {
      const [query, set] = useState('');
      search = set;
      usePeople(query);
      return null;
    }
    await mount(
      <>
        <Names />
        <Search />
      </>,
    );
    expect(names).toEqual({ u2: 'Secret' });
    const slow = deferred<unknown>();
    let asked = 0;
    says.people = () => {
      asked += 1;
      if (asked > 1) return slow.promise;
      throw new FakeApiError('FORBIDDEN');
    };
    await act(async () => search('sec'));
    await flush();
    expect(asked).toBe(2);
    expect(names).toEqual({});
  });

  it('a refused read of people takes the names already known along', async () => {
    let names: Record<string, string> = {};
    let query = '';
    function People() {
      names = usePeopleNames(['u2']);
      usePeople(query);
      return null;
    }
    const api = makeApi();
    const host = document.createElement('div');
    const root = createRoot(host);
    const client = createRuntimeQueryClient();
    const draw = () =>
      act(async () =>
        root.render(
          <RuntimeDataProvider api={api} queryClient={client}>
            <People />
          </RuntimeDataProvider>,
        ),
      );
    await draw();
    await flush();
    expect(names).toEqual({ u2: 'Secret' });
    says.people = refuse('FORBIDDEN');
    query = 'sec';
    await draw();
    await flush();
    expect(names).toEqual({});
    expect(client.getQueryData(personKey('t1', 'u2'))).toBeUndefined();
    says.people = refuse('INTERNAL_SERVER_ERROR');
    await tick(POLL * 2);
    expect(names).toEqual({});
    await act(async () => root.unmount());
  });

  const refetchRecord = (client: QueryClient) =>
    act(async () => {
      await client.refetchQueries({ queryKey: recordKey('t1', 'task', 'a') });
    });
  const ROWS = { pages: [{ rows: [row('a', { title: 'Secret' })], nextCursor: null }] };

  it('what is on screen of the type goes when its new read fails', async () => {
    const { client } = await mount(<Readers names={['useRecords', 'useLabels', 'useRecord']} />);
    says.get = refuse('FORBIDDEN');
    says.list = fail(new TypeError('Failed to fetch'));
    says.labels = refuse('INTERNAL_SERVER_ERROR');
    await refetchRecord(client);
    await flush();
    expect(holds(client, 'Secret')).toEqual([]);
  });

  it('once the server answered since, a read that merely fails keeps its answer again', async () => {
    const { client } = await mount(<Readers names={['useRecords', 'useRecord']} />);
    const get = says.get as Say;
    says.get = refuse('FORBIDDEN');
    await refetchRecord(client);
    await flush();
    says.get = get;
    await refetchRecord(client);
    await flush();
    // Both answered: the one that was refused, and the one that was in doubt.
    says.get = refuse('INTERNAL_SERVER_ERROR');
    says.list = fail(new TypeError('Failed to fetch'));
    await refetchRecord(client);
    await act(async () => void client.refetchQueries({ queryKey: LIST }));
    await flush();
    expect(client.getQueryData(recordKey('t1', 'task', 'a'))).toMatchObject({ id: 'a' });
    expect(client.getQueryData(LIST)).toMatchObject({ pages: [{ rows: [{ id: 'a' }] }] });
  });

  it('a cache that is emptied forgets the refusal: the next read is loading, not an error', async () => {
    const { client } = await mount(<Readers names={['useRecord']} />);
    says.get = refuse('FORBIDDEN');
    await refetchRecord(client);
    const slow = deferred<unknown>();
    says.get = () => slow.promise;
    await act(async () => clearRuntimeCache());
    await flush();
    expect(client.getQueryState(recordKey('t1', 'task', 'a'))).toMatchObject({ status: 'pending' });
    slow.resolve(row('a'));
    await flush();
  });

  it('an answer under way at the refusal does not stay when its list left the screen meanwhile', async () => {
    const { client } = await mount(<Readers names={['useRecord']} />);
    const observer = new QueryObserver(client, {
      queryKey: LIST,
      queryFn: () => (calls.list as () => Promise<unknown>)(),
    });
    const leave = observer.subscribe(() => undefined);
    await flush();
    const early = deferred<unknown>();
    says.list = () => early.promise;
    await act(async () => void client.refetchQueries({ queryKey: LIST }));
    says.get = refuse('FORBIDDEN');
    await refetchRecord(client);
    leave();
    early.resolve(ROWS);
    await flush();
    await flush();
    expect(client.getQueryData(LIST)).toBeUndefined();
  });

  it('an answer that was under way at the refusal is asked for once more', async () => {
    const { client } = await mount(<Readers names={['useRecords', 'useRecord']} />);
    const early = deferred<unknown>();
    says.list = () => early.promise;
    await act(async () => void client.refetchQueries({ queryKey: LIST }));
    says.get = refuse('FORBIDDEN');
    await refetchRecord(client);
    expect(calls.list).toHaveBeenCalledTimes(2);
    says.list = () => ({ rows: [], nextCursor: null });
    early.resolve({ rows: [row('a', { title: 'Secret' })], nextCursor: null });
    await flush();
    await flush();
    expect(calls.list).toHaveBeenCalledTimes(3);
    expect(client.getQueryData(LIST)).toMatchObject({ pages: [{ rows: [] }] });
  });

  it('follows up again when a read is refused after an answer in between', async () => {
    const { client } = await mount(<Readers names={['useRecord']} />);
    const other = listKey('t1', { typeId: 'task', limit: 5 });
    const answer = says.get as Say;
    for (let round = 0; round < 2; round += 1) {
      client.setQueryData(other, { ...ROWS, pageParams: [undefined] });
      says.get = refuse('FORBIDDEN');
      await refetchRecord(client);
      expect(client.getQueryData(other)).toBeUndefined();
      // Refused again and again, it leaves alone what was read since.
      client.setQueryData(other, { ...ROWS, pageParams: [undefined] });
      await refetchRecord(client);
      expect(client.getQueryData(other)).toBeDefined();
      says.get = answer;
      await refetchRecord(client);
    }
  });

  it('a record answered with null takes its rows off screen along, and its printed view', async () => {
    const { client } = await mount(<Readers names={['useRecord']} />);
    const other = listKey('t1', { typeId: 'task', limit: 5 });
    const printed = (recordId: string) =>
      printPreviewKey('t1', { pageId: 'p', recordId, lang: null, timeZone: 'UTC' });
    client.setQueryData(other, { ...ROWS, pageParams: [undefined] });
    client.setQueryData(printed('a'), { doc: 'a' });
    client.setQueryData(printed('b'), { doc: 'b' });
    says.get = () => null;
    await refetchRecord(client);
    expect(client.getQueryData(other)).toBeUndefined();
    expect(client.getQueryData(printed('a'))).toBeUndefined();
    expect(client.getQueryData(printed('b'))).toBeDefined();
  });

  it('several reads refused one after the other repeat none of each other', async () => {
    const all = ['useRecords', 'useRecord', 'useLabels', 'useTotals'];
    const { client } = await mount(<Readers names={all} />);
    const names = ['list', 'get', 'labels', 'totals'];
    names.forEach((name, i) => {
      says[name] = () =>
        new Promise((_, reject) => {
          setTimeout(() => reject(new FakeApiError('FORBIDDEN')), 10 * (i + 1));
        });
    });
    await act(async () => void client.refetchQueries({ queryKey: ['records'] }));
    await tick(200);
    for (const name of names) expect(calls[name], name).toHaveBeenCalledTimes(2);
  });

  it('works in a client that was given to the provider, and leaves its `me` alone', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const api = makeApi();
    const root = createRoot(document.createElement('div'));
    drawn = [];
    await act(async () =>
      root.render(
        <RuntimeDataProvider api={api} queryClient={client}>
          <Readers names={['useRecords']} />
        </RuntimeDataProvider>,
      ),
    );
    await flush();
    says.list = refuse('FORBIDDEN');
    vi.mocked(api.me.get).mockRejectedValue(new FakeApiError('FORBIDDEN'));
    await act(async () => {
      await client.refetchQueries();
    });
    expect(client.getQueryData(LIST)).toBeUndefined();
    expect(client.getQueryData(['me'])).toBeDefined();
    await act(async () => root.unmount());
  });

  it('a refused filter (VALIDATION) says nothing of the other reads of the type', async () => {
    const { client } = await mount(<Readers names={['useRecords']} />);
    const other = listKey('t1', { typeId: 'task', limit: 5 });
    client.setQueryData(other, { pages: [], pageParams: [] });
    says.list = refuse('VALIDATION');
    await tick(POLL);
    expect(shown.shows).toBe(false);
    expect(client.getQueryData(other)).toBeDefined();
  });
});

describe('a change that is taken back', () => {
  it('does not bring back the answer that was refused meanwhile', async () => {
    const fake = fakeApi([row('a', { title: 'Secret' })]);
    mounted = await mountRuntime(fake.api, <Probe recordId="a" />);
    const { client } = mounted;
    const saving = deferred<RecordRow>();
    fake.update.mockImplementation(() => saving.promise as never);
    const save = actions()
      .updateRecord('task', 'a', 1, { title: 'New' })
      .catch(() => undefined);
    await flush();
    fake.get.mockRejectedValue(new FakeApiError('NOT_FOUND'));
    fake.list.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    await act(async () => {
      await client.refetchQueries({ queryKey: ['records'] });
    });
    await flush();
    expect(probed.record?.row).toBeNull();
    fake.get.mockRejectedValue(new FakeApiError('INTERNAL_SERVER_ERROR'));
    fake.list.mockRejectedValue(new FakeApiError('INTERNAL_SERVER_ERROR'));
    saving.reject(new FakeApiError('FORBIDDEN'));
    await act(async () => {
      await save;
    });
    await flush();
    expect(probed.record?.row).toBeNull();
    expect(probed.records?.rows).toEqual([]);
  });
});
