// Calculated values on the board: card values of `read` and `job` fields with their marks and
// notes, "empty" judged on the shown value, "being calculated" for the cards or the sums, and no
// sum of a field computed on read. The page runtime is a fake whose formulas the test sets.
import type * as dnd from '@dnd-kit/core';
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockDataError,
  type BlockRegistry,
  BlockRuntimeContext,
  type ComputedState,
  createRegistry,
  type RecordsQuery,
  registerStandardBlocks,
  type TotalsState,
  type TypePlans,
} from '../src';
import { boardBlock } from '../src/blocks/board/definition.ts';
import { formatSum } from '../src/blocks/board/model.ts';
import {
  type BoardRuntime,
  boardRuntime,
  itemType,
  PRICE,
  QTY,
  row,
  STATUS,
  TITLE,
  TYPE,
  wait,
} from './board/helpers.tsx';
import { type Mounted, mount } from './contract/helpers.tsx';

const captured: { current: dnd.DndContextProps | null } = { current: null };
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@dnd-kit/core')>();
  const { createElement } = await import('react');
  return {
    ...real,
    DndContext: (props: dnd.DndContextProps) => {
      captured.current = props;
      return createElement(real.DndContext, props);
    },
  };
});

/** Computed on read, on write by a job, on save; a computed name and a computed money amount. */
const AGE = '0190a2c4-0000-7000-8000-000000000021';
const SUM = '0190a2c4-0000-7000-8000-000000000022';
const TWICE = '0190a2c4-0000-7000-8000-000000000023';
const NAME = '0190a2c4-0000-7000-8000-000000000024';
const COST = '0190a2c4-0000-7000-8000-000000000025';
const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b2';

function computedType(): ResolvedRecordType {
  const base = itemType();
  const field = (id: string, name: string, type: string, order: number) => ({
    id,
    key: name.toLowerCase(),
    typeId: TYPE,
    type,
    name: { en: name },
    order,
    readonly: true,
    computed: { formula: 'quantity * 2' },
  });
  return {
    ...base,
    fields: [
      ...base.fields,
      field(AGE, 'Age', 'number', 50),
      field(SUM, 'Sum', 'number', 60),
      field(TWICE, 'Twice', 'number', 70),
      field(NAME, 'Name', 'text', 80),
      field(COST, 'Cost', 'money', 90),
    ],
  } as ResolvedRecordType;
}

const modes = { [AGE]: 'read', [SUM]: 'job', [TWICE]: 'save', [NAME]: 'read', [COST]: 'job' };
const plans = (more: Record<string, string> = {}): TypePlans => ({
  computed: Object.fromEntries(
    Object.entries({ ...modes, ...more }).map(([id, mode]) => [
      id,
      { plan: {} as never, mode: mode as 'read' },
    ]),
  ),
  defaults: {},
  showWhen: {},
  rules: [],
});

const settings = {
  typeId: TYPE,
  columnFieldId: STATUS,
  titleFieldId: TITLE,
  cardFieldIds: [AGE, SUM, TWICE],
};

// Item 1 is open, item 2 closed.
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

const entry = (
  value: number | string | null,
  more: { partial?: boolean; stale?: boolean; error?: string } = {},
) => ({ value, partial: false, ...more });

let view: Mounted;
let registry: BlockRegistry;
let rt: BoardRuntime;
let formulas: { plans: TypePlans | null; computed: ComputedState; asked: string[][] };
let listState: { error: BlockDataError | null; refetch: ReturnType<typeof vi.fn> };
let totalsState: TotalsState;

beforeAll(async () => {
  await boardBlock.component();
});

beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  rt = boardRuntime({ type: computedType() });
  rt.state.rows = rowsOf(1, 2);
  rt.state.hasMore = false;
  captured.current = null;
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
    groups: [{ key: 'open', values: [[{ currency: 'EUR', amount: 1000 }]] }],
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
    rt.totals.push(query as never);
    return totalsState;
  };
});

afterEach(() => {
  view.unmount();
  vi.useRealTimers();
});

const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];
const card = (n: number) => q(`[data-card-id="${row(n).id}"]`);
const title = (n: number) => card(n)?.querySelector('[data-slot="board-card-title"]')?.textContent;
/** The value of a card's field, or `undefined` when the card leaves the field out. */
const value = (n: number, field: string) =>
  card(n)?.querySelector(`[data-field-id="${field}"] > span:last-child`)?.textContent;
const sum = (column: string) =>
  q(`[data-column-id="${column}"] [data-slot="board-column-total"]`)?.textContent;

const fakeFiveSeconds = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function show(s: Record<string, unknown> = settings) {
  const node = { id: NODE_ID, type: 'board', v: 1, settings: s } as BlockNode;
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="board-block"]'); i++) await wait(10);
}

describe('calculated values on the board', () => {
  it('QU05.10: cards show read and unready job fields as computed, the rest from the row', async () => {
    await show();
    expect([value(1, AGE), value(1, SUM), value(1, TWICE)]).toEqual(['11', '101', '2']);
    expect(value(2, SUM)).toContain('7');
    expect(value(2, SUM)).not.toContain('102');
    expect(formulas.asked.at(-1)).toEqual([row(1).id, row(2).id]);
  });

  it('QU05.10: a computed title is shown and is the name of the card in a drag', async () => {
    formulas.computed.values = { [row(1).id]: { [NAME]: entry('First') } };
    await show({ ...settings, titleFieldId: NAME, cardFieldIds: [] });
    expect(title(1)).toBe('First');
    const announced = captured.current?.accessibility?.announcements?.onDragStart({
      active: { id: row(1).id },
    } as never);
    expect(announced).toContain('First');
  });

  it('QU05.10: reads the cards again when a job field is ready', async () => {
    await show();
    expect(listState.refetch).toHaveBeenCalledTimes(0);
    formulas.computed = { values: { [row(2).id]: {} }, loading: false, error: null };
    await show({ ...settings, pageSize: 11 });
    expect(value(2, SUM)).toBe('102');
    expect(listState.refetch).toHaveBeenCalledTimes(1);
  });

  it('QU05.10: no value from before is shown once the rows were read anew', async () => {
    // As after a change of the person's rights: the runtime drops every answer and reads again.
    await show();
    expect(value(1, AGE)).toBe('11');
    rt.state.rows = [];
    formulas.computed = { values: {}, loading: false, error: null };
    await show({ ...settings, pageSize: 11 });
    rt.state.rows = rowsOf(1, 2);
    formulas.computed = { values: {}, loading: true, error: null };
    await show({ ...settings, pageSize: 12 });
    expect(value(1, AGE)).toBe('…Loading…');
    // The job field of item 2 was being calculated before; nothing says yet that it is ready.
    expect(listState.refetch).toHaveBeenCalledTimes(0);
    formulas.computed = { values: {}, loading: false, error: { code: 'FORBIDDEN', message: 'x' } };
    await show({ ...settings, pageSize: 13 });
    expect(value(1, AGE)).toBe('—!This value could not be calculated.');
  });

  it('QU05.11: marks with a text for screen readers, and one note for each kind', async () => {
    formulas.computed.values = {
      [row(1).id]: { [AGE]: entry(11, { partial: true }), [SUM]: entry(5, { stale: true }) },
      [row(2).id]: {
        [AGE]: entry(12, { partial: true }),
        [SUM]: entry(null, { error: 'division_by_zero' }),
      },
    };
    await show();
    const marks = all('[data-slot="computed-mark"]');
    expect(marks.map((m) => m.getAttribute('data-kind')).sort()).toEqual([
      'error',
      'partial',
      'partial',
      'stale',
    ]);
    expect(value(2, SUM)).toBe('—!This value could not be calculated.');
    // The hidden texts stay inside the scrolling columns: else a phone scrolls the whole page.
    for (const text of all('[data-slot="board-card"] .sr-only')) {
      expect(text.parentElement?.className).toContain('relative');
    }
    expect(all('[data-slot="computed-notes"]')).toHaveLength(1);
    expect(all('[data-slot="computed-notes"] span').map((s) => s.textContent)).toEqual([
      '* Based only on the records you may see.',
      '… Being calculated again; the last value is shown.',
    ]);
  });

  it('judges "empty" on the shown value', async () => {
    const [first, second] = rowsOf(1, 2) as [RecordRow, RecordRow];
    const { [SUM]: _, ...values } = second.values;
    rt.state.rows = [first, { ...second, values }];
    formulas.computed.values = {
      // The stored value of the row does not count when the answer is empty.
      [row(1).id]: { [AGE]: entry(null), [SUM]: entry(null) },
      // And a value only the answer has is shown.
      [row(2).id]: { [AGE]: entry(0), [SUM]: entry(9) },
    };
    await show();
    expect([value(1, AGE), value(1, SUM)]).toEqual([undefined, undefined]);
    expect([value(2, AGE), value(2, SUM)]).toEqual(['0', '9']);
    expect(q('[data-slot="computed-notes"]')).toBeNull();
    // An empty value with something to say about it stays, with its mark.
    formulas.computed.values = {
      [row(1).id]: { [AGE]: entry(null, { partial: true }), [SUM]: entry(null, { stale: true }) },
    };
    await show({ ...settings, pageSize: 11 });
    expect(value(1, AGE)).toBe('—*Based only on the records you may see');
    expect(value(1, SUM)).toBe('—…Being calculated again');
  });

  it('QU05.10: a read field without an answer yet shows that it is loading', async () => {
    formulas.computed = { values: {}, loading: true, error: null };
    await show();
    expect(value(1, AGE)).toBe('…Loading…');
    expect(card(1)?.querySelector('.sr-only')?.parentElement?.className).toBe('relative');
    expect(value(1, SUM)).toBe('101');
  });

  it('QU05.13: says "being calculated", asks again every 5 seconds and shows the cards', async () => {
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
    expect(q('[data-slot="board-empty"]')).toBeNull();
    await pass(4_900);
    expect(listState.refetch).toHaveBeenCalledTimes(0);
    await pass(200);
    expect(listState.refetch).toHaveBeenCalledTimes(1);
    // A page in the background asks nothing, and asks again when it is back in front.
    const front = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await pass(60_000);
    expect(listState.refetch).toHaveBeenCalledTimes(1);
    front.mockRestore();
    await pass(5_000);
    expect(listState.refetch).toHaveBeenCalledTimes(2);
    listState.error = null;
    rt.state.status = 'pending';
    await show({ ...settings });
    expect(filling()).not.toBeNull();
    rt.state.status = 'success';
    rt.state.rows = rowsOf(1, 2);
    await show({ ...settings });
    expect(filling()).toBeNull();
    expect(all('[data-slot="board-card"]')).toHaveLength(2);
    await pass(20_000);
    expect(listState.refetch).toHaveBeenCalledTimes(2);
  });

  it('QU05.14: no sum of a field computed on read or of a mode not known', async () => {
    formulas.plans = plans({ [COST]: 'read' });
    await show({ ...settings, sumFieldId: COST });
    expect(rt.totals).toEqual([]);
    expect(q('[data-slot="board-column-total"]')).toBeNull();
    formulas.plans = null;
    await show({ ...settings, sumFieldId: COST, pageSize: 11 });
    expect(rt.totals).toEqual([]);
    expect(q('[data-slot="board-column-total"]')).toBeNull();
    // A field the store can total is summed, computed or not.
    formulas.plans = plans();
    await show({ ...settings, sumFieldId: COST, pageSize: 12 });
    expect(rt.totals.at(-1)?.measures).toEqual([{ fn: 'sum', field: COST }]);
    expect([sum('open'), sum('closed')]).toEqual(['€10.00', '—']);
  });

  it('QU05.14: the cards and the focus stay when the plans say later that there is a sum', async () => {
    formulas.plans = null;
    await show({ ...settings, sumFieldId: COST });
    const first = card(1) as HTMLElement;
    first.focus();
    formulas.plans = plans();
    await show({ ...settings, sumFieldId: COST });
    expect(sum('open')).toBe('€10.00');
    expect(card(1)).toBe(first);
    expect(document.activeElement).toBe(first);
  });

  it('QU05.14: a stored field is summed while the plans are not loaded', async () => {
    formulas.plans = null;
    await show({ ...settings, sumFieldId: PRICE });
    expect(rt.totals.at(-1)?.measures).toEqual([{ fn: 'sum', field: PRICE }]);
    expect(sum('open')).toBe('€10.00');
  });

  it('QU05.15: a sum of a field not ready says so and follows by itself', async () => {
    fakeFiveSeconds();
    const groups = totalsState.groups;
    const refetch = totalsState.refetch;
    totalsState = {
      ...totalsState,
      status: 'error',
      groups: [],
      error: refused('measures.0.field'),
    };
    await show({ ...settings, sumFieldId: COST });
    expect([sum('open'), sum('closed')]).toEqual(['Being calculated', 'Being calculated']);
    expect(all('[data-slot="board-card"]')).toHaveLength(2);
    // One timer for the board, not one for each column.
    await pass(5_000);
    expect(refetch).toHaveBeenCalledTimes(1);
    totalsState = { status: 'pending', truncated: false, error: null, groups: [], refetch };
    await show({ ...settings, sumFieldId: COST });
    expect(sum('open')).toBe('Being calculated');
    totalsState = { status: 'success', truncated: false, error: null, groups, refetch };
    await show({ ...settings, sumFieldId: COST });
    expect([sum('open'), sum('closed')]).toEqual(['€10.00', '—']);
    await pass(10_000);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('writes a sum with every currency, and a dash for none', () => {
    const money = [
      { currency: 'EUR', amount: 1000 },
      { currency: 'USD', amount: 250 },
    ];
    expect(formatSum(money, 'en')).toBe('€10.00, $2.50');
    expect(formatSum([], 'en')).toBe('—');
  });

  it('shows a field of a type it does not know and sums nothing by it', async () => {
    const type = computedType();
    const NEW = '0190a2c4-0000-7000-8000-000000000031';
    const unknown = {
      id: NEW,
      key: 'new',
      typeId: TYPE,
      type: 'somethingNew',
      name: { en: 'New' },
      order: 100,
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
    rt.state.rows = [{ ...first, values: { ...first.values, [NEW]: 'something' } }, second];
    await show({ ...settings, cardFieldIds: [NEW, QTY], sumFieldId: NEW });
    expect([value(1, NEW), value(2, NEW), value(2, QTY)]).toEqual(['something', undefined, '2']);
    expect(rt.totals).toEqual([]);
    expect(q('[data-slot="board-column-total"]')).toBeNull();
  });
});
