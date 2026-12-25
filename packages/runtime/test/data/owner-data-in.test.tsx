// Two people of one workspace in one browser (as `owner.test.tsx`), for what TUI06 added to the
// runtime's client: the money context and its rates, converted totals, the records an amount stands
// in, the rows of a data source and an import. None of it names a user in its key but the import.
import {
  type CsvTransfer,
  type DataSourceRowsState,
  type MoneyState,
  type TotalsState,
  useCsv,
  useDataSourceRows,
  useMoney,
  useRecord,
  useRecords,
  useTotals,
} from '@erp/blocks';
import type { ResolvedDataSource } from '@erp/config';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadImportJobs } from '../../src/data/use-import-jobs.ts';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { deferred, fakeApi, meOf, row, tick } from './helpers.tsx';

const SALES = {
  id: 'ds1',
  key: 'sales',
  name: { en: 'Sales' },
  params: [],
  columns: [{ key: 'city', name: { en: 'City' }, type: 'text' }],
} as ResolvedDataSource;

/** What everything the server says is marked with: who asked for it. */
const FIRST = 'OF-THE-FIRST';
const SECOND = 'OF-THE-SECOND';

const me = (user: string) => ({
  ...meOf({ user }),
  features: ['core', 'money.currencies', 'datasources.core', 'records.csv'],
});

function setup() {
  let who = FIRST;
  const fake = fakeApi();
  fake.me.mockImplementation(async () => me(who === FIRST ? 'u1' : 'u2'));
  const context = vi.fn(async () => ({
    entities: [],
    defaultEntityId: who,
    baseCurrency: 'SEK',
    currencies: ['SEK', 'EUR'],
  }));
  const table = vi.fn(async () => ({
    base: 'SEK',
    day: '2026-12-24',
    rateType: 'spot',
    rates: {},
    missing: [who],
  }));
  const rows = vi.fn(async () => ({
    columns: SALES.columns,
    rows: [[who]],
    truncated: false,
    fetchedAt: '2026-12-24T10:00:00.000Z',
    cached: false,
  }));
  const records = {
    ...fake.api.records,
    list: async () => ({ rows: [row('a', { title: who })], nextCursor: null }),
    get: async () => row('a', { title: who }),
    totals: async () => ({ groups: [{ key: who, values: [1] }], truncated: false }),
    importStart: async () => ({ importId: who, rows: 1000 }),
    importStatus: async () => ({
      status: 'running',
      rows: 1000,
      done: 1,
      created: 0,
      updated: 0,
      failed: 1,
      errors: [{ row: 2, field: 'title', message: who }],
      finishedAt: null,
    }),
    importCancel: async () => ({ status: 'cancelled' }),
  };
  const api = {
    ...fake.api,
    records,
    money: { context, rates: { table } },
    dataSources: { rows },
  } as unknown as RuntimeApi;
  return { api, rows, context, secondSignsIn: () => (who = SECOND) };
}

interface Seen {
  money: MoneyState;
  totals: TotalsState;
  source: DataSourceRowsState;
  records: unknown;
  job: unknown;
}
/** Every state any render has seen, so that one shown for one render only is caught too. */
let shown: Seen[] = [];
let csv: CsvTransfer | null = null;
function Page() {
  csv = useCsv();
  const seen: Seen = {
    money: useMoney({ rates: true }),
    totals: useTotals({
      typeId: 'task',
      measures: [{ fn: 'sum', field: 'price' }],
      convert: { currency: 'SEK' },
    }),
    source: useDataSourceRows(SALES.id, {}),
    records: [useRecords({ typeId: 'task' }).rows, useRecord('task', 'a').row],
    job: csv?.jobs?.current('task') ?? null,
  };
  shown.push(seen);
  return null;
}
const last = () => shown.at(-1) as Seen;

let host: HTMLElement;
let root: Root;
let client: QueryClient;
beforeEach(async () => {
  await loadImportJobs();
  vi.useFakeTimers();
  shown = [];
  csv = null;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

async function mount(api: RuntimeApi): Promise<void> {
  await act(async () => {
    root.render(
      <RuntimeDataProvider api={api} queryClient={client} dataSources={[SALES]}>
        <Page />
      </RuntimeDataProvider>,
    );
  });
  await tick(1);
}
const learn = () =>
  act(async () => {
    client.setQueryData(['me'], me('u2'));
  });
/** The entries of the client beside `me` that hold `word`, by the start of their key. */
const holding = (word: string) =>
  client
    .getQueryCache()
    .getAll()
    .filter((q) => q.queryKey[0] !== 'me' && JSON.stringify(q.state.data ?? null).includes(word))
    .map((q) => (q.queryKey[0] === 'records' ? q.queryKey.slice(0, 4).join() : q.queryKey[0]))
    .sort();
const ENTRIES = [
  'dataSources',
  'money',
  'money',
  'records,t1,task,list',
  'records,t1,task,record',
  'records,t1,task,totals',
];

it('nothing of the first is held or drawn for the second, who gets their own', async () => {
  const fake = setup();
  await mount(fake.api);
  await act(async () => csv?.jobs?.start({ typeId: 'task', mode: 'create', csv: 'x' }));
  // Everything is there, or its going would prove nothing.
  expect(holding(FIRST)).toEqual([...ENTRIES, 'importJobs'].sort());
  fake.secondSignsIn();
  shown = [];
  await act(async () => {
    client.setQueryData(['me'], me('u2'));
    expect(holding(FIRST)).toEqual([]);
  });
  await tick(1);
  expect(shown.length).toBeGreaterThan(0);
  expect(JSON.stringify(shown)).not.toContain(FIRST);
  expect(holding(FIRST)).toEqual([]);
  expect(holding(SECOND)).toEqual(ENTRIES);
  expect(last().source.rows).toEqual([[SECOND]]);
  expect(last().money.context?.defaultEntityId).toBe(SECOND);
  expect(last().job).toBeNull();
});

it('an answer to the first that comes late is dropped', async () => {
  const fake = setup();
  const rows = deferred<Awaited<ReturnType<typeof fake.rows>>>();
  const context = deferred<Awaited<ReturnType<typeof fake.context>>>();
  const late = { rows: await fake.rows(), context: await fake.context() };
  fake.rows.mockImplementationOnce(() => rows.promise);
  fake.context.mockImplementationOnce(() => context.promise);
  await mount(fake.api);
  fake.secondSignsIn();
  await learn();
  await act(async () => {
    rows.resolve(late.rows);
    context.resolve(late.context);
  });
  await tick(1);
  expect(holding(FIRST)).toEqual([]);
  expect(last().source.rows).toEqual([[SECOND]]);
  expect(last().money.context?.defaultEntityId).toBe(SECOND);
});
