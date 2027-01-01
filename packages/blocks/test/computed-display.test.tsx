// Calculated values in a list, and in a small detail made of the same parts (the real detail page
// comes later): values of `read` and `job` fields, their marks and notes, no call without need,
// "being calculated" for a sort, a filter or a total, and no sort, filter or total on a field
// computed on read. The page runtime is a fake whose formulas the test sets.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockDataError,
  type BlockRegistry,
  BlockRuntimeContext,
  ComputedNotes,
  type ComputedState,
  ComputedValue,
  createRegistry,
  modesOf,
  queryable,
  type RecordsQuery,
  registerStandardBlocks,
  type TotalsQuery,
  type TotalsState,
  type TypePlans,
  useFormulaPlans,
  useRowComputed,
} from '../src';
import { listBlock } from '../src/blocks/list/definition.ts';
import { FILTER_DELAY_MS } from '../src/blocks/list/FilterEditor.tsx';
import { fieldOf, filterableFields, isSortable } from '../src/blocks/list/query.ts';
import { type Mounted, mount } from './contract/helpers.tsx';
import {
  click,
  itemType,
  type ListRuntime,
  listRuntime,
  row,
  setValue,
  TITLE,
  TYPE,
  wait,
} from './list/helpers.tsx';

/** Computed on read, on write by a job, and on save. */
const AGE = '0190a2c4-0000-7000-8000-000000000021';
const SUM = '0190a2c4-0000-7000-8000-000000000022';
const TWICE = '0190a2c4-0000-7000-8000-000000000023';
const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b1';

function computedType(): ResolvedRecordType {
  const base = itemType();
  const field = (id: string, name: string, order: number) => ({
    id,
    key: name.toLowerCase(),
    typeId: TYPE,
    type: 'number' as const,
    name: { en: name },
    order,
    readonly: true,
    computed: { formula: 'quantity * 2' },
  });
  return {
    ...base,
    fields: [
      ...base.fields,
      field(AGE, 'Age', 50),
      field(SUM, 'Sum', 60),
      field(TWICE, 'Twice', 70),
    ],
  } as ResolvedRecordType;
}

const plans = (): TypePlans => ({
  computed: {
    [AGE]: { plan: {} as never, mode: 'read' },
    [SUM]: { plan: {} as never, mode: 'job' },
    [TWICE]: { plan: {} as never, mode: 'save' },
  },
  defaults: {},
  showWhen: {},
  rules: [],
});

const settings = {
  typeId: TYPE,
  columns: [
    { field: TITLE, total: 'count' },
    { field: AGE, total: 'sum' },
    { field: SUM, total: 'sum' },
    { field: TWICE },
  ],
  sort: [],
  pageSize: 10,
};

const rowsOf = (...ns: number[]): RecordRow[] =>
  ns.map((n) => {
    const r = row(n);
    return { ...r, values: { ...r.values, [SUM]: 100 + n, [TWICE]: 2 * n } };
  });

const refused = (path: string): BlockDataError => ({
  code: 'VALIDATION',
  message: 'field not ready',
  issues: [{ path, code: 'field_not_ready' }],
});

interface Formulas {
  plans: TypePlans | null;
  computed: ComputedState;
  /** The id sets `useComputed` was asked for. */
  asked: string[][];
}

let view: Mounted;
let registry: BlockRegistry;
let rt: ListRuntime;
let formulas: Formulas;
/** What `useRecords` and `useTotals` answer beside the rows. */
let listState: { error: BlockDataError | null; refetch: ReturnType<typeof vi.fn> };
let totalsState: TotalsState;

const entry = (
  value: number,
  more: { partial?: boolean; stale?: boolean; error?: string } = {},
) => ({
  value,
  partial: false,
  ...more,
});

beforeAll(async () => {
  await listBlock.component();
});

beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = listRuntime({ type: computedType() });
  rt.state.rows = rowsOf(1, 2);
  rt.state.hasMore = false;
  formulas = {
    plans: plans(),
    computed: {
      values: {
        [row(1).id]: { [AGE]: entry(11) },
        [row(2).id]: { [AGE]: entry(12), [SUM]: entry(7, { stale: true }) },
      },
      loading: false,
      error: null,
    },
    asked: [],
  };
  listState = { error: null, refetch: vi.fn() };
  totalsState = {
    status: 'success',
    truncated: false,
    error: null,
    groups: [{ key: null, values: [2, 203] }],
    refetch: vi.fn(),
  };
  rt.runtime.formulas = {
    usePlans: () => formulas.plans,
    useComputed(_typeId, ids) {
      formulas.asked.push([...ids]);
      return formulas.computed;
    },
  };
  rt.runtime.useRecords = (query) => {
    rt.records.push(query as RecordsQuery);
    return {
      status: listState.error && rt.state.rows.length === 0 ? 'error' : rt.state.status,
      rows: rt.state.rows,
      error: listState.error,
      hasMore: rt.state.hasMore,
      loadMore: rt.loadMore as () => void,
      refetch: listState.refetch as () => void,
    };
  };
  rt.runtime.useTotals = (query) => {
    rt.totals.push(query as TotalsQuery);
    return totalsState;
  };
});

afterEach(() => {
  view.unmount();
  vi.useRealTimers();
});

const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const cell = (field: string, n: number) =>
  all(`tbody tr td[data-column="${field}"]`)[n]?.textContent;
const total = (field: string) => q(`tfoot td[data-column="${field}"]`)?.textContent;
const lastRecords = () => rt.records.at(-1);

/** Only the five seconds of "being calculated" are faked; the page renders in real time. */
const fakeFiveSeconds = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function show(s: Record<string, unknown> = settings) {
  const node = { id: NODE_ID, type: 'list', v: 1, settings: s } as BlockNode;
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="list-block"]'); i++) await wait(10);
}

/** A detail page made of the shared parts, as the detail block will use them. */
function SmallDetail({ record }: { record: RecordRow }) {
  const type = computedType();
  const published = useFormulaPlans(type.id);
  const computed = useRowComputed(
    type.id,
    [record.id],
    type.fields.map((f) => f.id),
    published,
  );
  return (
    <div data-slot="small-detail">
      <dl>
        {type.fields.map((field) => (
          <dd key={field.id} data-field={field.id}>
            <ComputedValue
              field={field}
              value={record.values[field.id]}
              entry={computed.entry(record.id, field.id)}
              loading={computed.loading && modesOf(published)[field.id] === 'read'}
            />
          </dd>
        ))}
      </dl>
      <ComputedNotes entries={type.fields.map((f) => computed.entry(record.id, f.id))} />
    </div>
  );
}

async function showDetail(record: RecordRow) {
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <SmallDetail record={record} />
    </BlockRuntimeContext.Provider>,
  );
}
const dd = (field: string) => q(`dd[data-field="${field}"]`)?.textContent;

describe('calculated values', () => {
  it('QU05.10: a list shows read and unready job fields as computed, the rest from the row', async () => {
    await show();
    expect([cell(AGE, 0), cell(SUM, 0), cell(TWICE, 0)]).toEqual(['11', '101', '2']);
    expect(cell(SUM, 1)).toContain('7');
    expect(cell(SUM, 1)).not.toContain('102');
    expect(formulas.asked.at(-1)).toEqual([row(1).id, row(2).id]);
  });

  it('QU05.10: a detail shows them the same way', async () => {
    await showDetail(rowsOf(2)[0] as RecordRow);
    expect(dd(AGE)).toBe('12');
    expect(dd(SUM)).toContain('7');
    expect(dd(TWICE)).toBe('4');
    expect(q('[data-slot="computed-notes"]')?.textContent).toBe(
      '… Being calculated again; the last value is shown.',
    );
  });

  it('QU05.11: marks with a text for screen readers, and one note for each kind', async () => {
    formulas.computed.values = {
      [row(1).id]: { [AGE]: entry(11, { partial: true }), [SUM]: entry(5, { stale: true }) },
      [row(2).id]: {
        [AGE]: entry(12, { partial: true }),
        [SUM]: { value: null, partial: false, error: 'division_by_zero' },
      },
    };
    await show();
    const marks = all('[data-slot="computed-mark"]');
    expect(marks.map((m) => m.getAttribute('data-kind'))).toEqual([
      'partial',
      'stale',
      'partial',
      'error',
    ]);
    expect(marks.map((m) => m.querySelector('.sr-only')?.textContent)).toEqual([
      'Based only on the records you may see',
      'Being calculated again',
      'Based only on the records you may see',
      'This value could not be calculated.',
    ]);
    expect(all('[data-slot="computed-notes"]')).toHaveLength(1);
    expect(all('[data-slot="computed-notes"] span').map((s) => s.textContent)).toEqual([
      '* Based only on the records you may see.',
      '… Being calculated again; the last value is shown.',
    ]);
  });

  it('QU05.11: without a partial or old value there is no note', async () => {
    formulas.computed.values = { [row(1).id]: { [AGE]: entry(11) } };
    await show();
    expect(q('[data-slot="computed-mark"]')).toBeNull();
    expect(q('[data-slot="computed-notes"]')).toBeNull();
  });

  it('QU05.10: reads the rows again when a job field is ready, once for each field', async () => {
    const stale = { [SUM]: entry(7, { stale: true }), [TWICE]: entry(1, { stale: true }) };
    (formulas.plans as TypePlans).computed[TWICE] = { plan: {} as never, mode: 'job' };
    formulas.computed = { values: { [row(1).id]: stale }, loading: false, error: null };
    await show();
    // A further page is read: the kept value is still marked, nothing is ready.
    formulas.computed = { values: {}, loading: true, error: null };
    await show({ ...settings, pageSize: 11 });
    expect(cell(SUM, 0)).toContain('…');
    expect(listState.refetch).toHaveBeenCalledTimes(0);
    formulas.computed = {
      values: { [row(1).id]: { [TWICE]: stale[TWICE] }, [row(2).id]: {} },
      loading: false,
      error: null,
    };
    await show({ ...settings, pageSize: 12 });
    // The rows in memory are from before the calculation; the list asks for them again.
    expect(cell(SUM, 0)).toBe('101');
    expect(listState.refetch).toHaveBeenCalledTimes(1);
    formulas.computed = { ...formulas.computed, values: { [row(1).id]: {}, [row(2).id]: {} } };
    await show({ ...settings, pageSize: 13 });
    expect(listState.refetch).toHaveBeenCalledTimes(2);
    await show({ ...settings, pageSize: 14 });
    expect(listState.refetch).toHaveBeenCalledTimes(2);
  });

  it('QU05.12: asks nothing when no shown field has mode read or job', async () => {
    await show({ ...settings, columns: [{ field: TITLE }, { field: TWICE }] });
    expect(formulas.asked.length).toBeGreaterThan(0);
    expect(formulas.asked.flat()).toEqual([]);
    expect(cell(TWICE, 1)).toBe('4');
  });

  it('QU05.12: keeps the values shown while a further page is read', async () => {
    await show();
    // The new set of ids has no answer yet.
    formulas.computed = { values: {}, loading: true, error: null };
    rt.state.rows = rowsOf(1, 2, 3);
    await show({ ...settings, pageSize: 11 });
    expect(cell(AGE, 0)).toBe('11');
    expect(cell(AGE, 1)).toBe('12');
    expect(cell(SUM, 1)).toContain('7');
    expect(cell(AGE, 2)).toBe('…Loading…');
    // A job field of a new row has its stored value.
    expect(cell(SUM, 2)).toBe('103');
    // The next answer replaces what was kept: the job field of row 2 is ready now.
    formulas.computed = {
      values: {
        [row(1).id]: { [AGE]: entry(21) },
        [row(2).id]: { [AGE]: entry(22) },
        [row(3).id]: { [AGE]: entry(23) },
      },
      loading: false,
      error: null,
    };
    await show({ ...settings, pageSize: 12 });
    expect([cell(AGE, 0), cell(AGE, 2), cell(SUM, 1)]).toEqual(['21', '23', '102']);
  });

  it('QU05.12: a failed read shows the error mark and keeps the rows', async () => {
    formulas.computed = {
      values: {},
      loading: false,
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'x' },
    };
    await show();
    expect(all('tbody tr')).toHaveLength(2);
    expect(cell(AGE, 0)).toBe('—!This value could not be calculated.');
    expect(cell(TWICE, 0)).toBe('2');
  });

  it('QU05.13: says "being calculated", asks again every 5 seconds and shows the rows', async () => {
    fakeFiveSeconds();
    rt.state.rows = [];
    listState.error = refused('filter');
    await show();
    const filling = () => q('[data-slot="list-filling"]');
    expect(filling()?.getAttribute('role')).toBe('status');
    expect(filling()?.textContent).toBe(
      'This field is being calculated. The records appear here as soon as it is ready.',
    );
    expect(q('[role="alert"]')).toBeNull();
    // The person chose nothing: nothing to take away.
    expect(button('Show without sorting')).toBeUndefined();
    expect(button('Show without the filter')).toBeUndefined();
    await pass(4_900);
    expect(listState.refetch).toHaveBeenCalledTimes(0);
    await pass(200);
    expect(listState.refetch).toHaveBeenCalledTimes(1);
    // While it is asked again the query has no answer and is pending: the message stays.
    listState.error = null;
    rt.state.status = 'pending';
    await show({ ...settings });
    expect(filling()).not.toBeNull();
    await pass(5_000);
    expect(listState.refetch).toHaveBeenCalledTimes(2);
    rt.state.status = 'success';
    rt.state.rows = rowsOf(1, 2);
    await show({ ...settings });
    expect(filling()).toBeNull();
    expect(all('tbody tr')).toHaveLength(2);
    await pass(20_000);
    expect(listState.refetch).toHaveBeenCalledTimes(2);
  });

  it('QU05.13: a button takes the chosen sort or filter away', async () => {
    await show();
    await click(q(`th[data-column="${TITLE}"] button`));
    await click(button('Filter'));
    await click(button('Add condition'));
    await setValue(q('.rule-fields'), SUM);
    await setValue(q('.rule-value'), '5');
    await wait(FILTER_DELAY_MS + 50);
    expect(lastRecords()?.filter).toBeDefined();
    rt.state.rows = [];
    listState.error = refused('filter');
    await show({ ...settings, pageSize: 11 });
    await click(button('Show without the filter'));
    expect(lastRecords()?.filter).toBeUndefined();
    expect(all('.rule-fields')).toHaveLength(0);
    await click(button('Show without sorting'));
    expect(lastRecords()?.sort).toEqual([]);
    expect(button('Show without sorting')).toBeUndefined();
    await wait(FILTER_DELAY_MS + 50);
    expect(lastRecords()?.filter).toBeUndefined();
  });

  it('QU05.14: no sort, filter or total on a field computed on read', async () => {
    await show({ ...settings, sort: [{ field: AGE, dir: 'asc' }] });
    expect(lastRecords()?.sort).toEqual([]);
    expect(q(`th[data-column="${AGE}"] button`)).toBeNull();
    expect(q(`th[data-column="${SUM}"] button`)).not.toBeNull();
    expect(q(`th[data-column="${TWICE}"] button`)).not.toBeNull();
    expect(rt.totals.at(-1)?.measures).toEqual([{ fn: 'count' }, { fn: 'sum', field: SUM }]);
    expect(total(AGE)).toBe('Total');
    expect(total(SUM)).toBe('203');
    await click(button('Filter'));
    await click(button('Add condition'));
    const offered = all('.rule-fields option').map((o) => (o as HTMLOptionElement).value);
    expect(offered).toContain(SUM);
    expect(offered).toContain(TWICE);
    expect(offered).not.toContain(AGE);
  });

  it('QU05.14: a computed field of a mode not known yet is treated the same', async () => {
    formulas.plans = null;
    await show();
    expect(all('thead button')).toHaveLength(1);
    expect(rt.totals.at(-1)?.measures).toEqual([{ fn: 'count' }]);
    expect(formulas.asked.flat()).toEqual([]);
    expect(queryable({ id: AGE, computed: {} }, {})).toBe(false);
    expect(queryable({ id: TITLE }, {})).toBe(true);
  });

  it('QU05.15: a total on a field not ready says so and follows by itself', async () => {
    fakeFiveSeconds();
    totalsState = {
      ...totalsState,
      status: 'error',
      groups: [],
      error: refused('measures.1.field'),
    };
    await show();
    expect(total(TITLE)).toBe('Being calculated');
    expect(total(SUM)).toBe('Being calculated');
    await pass(5_000);
    expect(totalsState.refetch).toHaveBeenCalledTimes(1);
    const refetch = totalsState.refetch;
    totalsState = { status: 'pending', truncated: false, error: null, groups: [], refetch };
    await show({ ...settings });
    expect(total(SUM)).toBe('Being calculated');
    totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [{ key: null, values: [2, 203] }],
      refetch,
    };
    await show({ ...settings });
    expect([total(TITLE), total(SUM)]).toEqual(['2', '203']);
    await pass(10_000);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows a field of a type it does not know, and only asks whether it is empty', async () => {
    const type = computedType();
    const NEW = '0190a2c4-0000-7000-8000-000000000031';
    const unknown = {
      id: NEW,
      key: 'new',
      typeId: TYPE,
      type: 'somethingNew',
      name: { en: 'New' },
      order: 80,
      readonly: false,
    } as unknown as ResolvedRecordType['fields'][number];
    const drawn = { ...type, fields: [...type.fields, unknown] };
    rt.runtime.usePageScope = () => ({
      pageId: NODE_ID,
      scope: { user: { id: null }, now: '2030-01-01T00:00:00.000Z', page: {}, vars: {} },
      recordTypes: [drawn],
      setVariable: () => {},
    });
    const [first, second] = rowsOf(1, 2) as [RecordRow, RecordRow];
    rt.state.rows = [
      { ...first, values: { ...first.values, [NEW]: 'something' } },
      { ...second, values: { ...second.values, [NEW]: { amount: 150, currency: 'EUR' } } },
    ];
    const field = fieldOf(drawn, NEW);
    expect(field && isSortable(field)).toBe(false);
    expect(filterableFields(drawn).map((f) => f.ref)).toContain(NEW);
    await show({ ...settings, columns: [{ field: TITLE }, { field: NEW, total: 'sum' }] });
    expect(all('tbody tr')).toHaveLength(2);
    expect([cell(NEW, 0), cell(NEW, 1)]).toEqual(['something', '€1.50']);
    expect(q(`th[data-column="${NEW}"] button`)).toBeNull();
    expect(q('tfoot')).toBeNull();
    await click(button('Filter'));
    await click(button('Add condition'));
    await setValue(q('.rule-fields'), NEW);
    const operators = all('.rule-operators option').map((o) => (o as HTMLOptionElement).value);
    expect(operators).toEqual(['empty', 'notEmpty']);
  });
});
