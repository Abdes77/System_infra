// The list block with a saved view (QU05.40, .42 to .45): the view's filter, sort and columns, on top
// of which the reader sorts, filters, totals and exports; and without the view a text and no query
// at all. The runtime is the fake of the list's tests, which records every query.
import type { BlockNode, ResolvedView } from '@erp/config';
import type { Expr, ExprNode } from '@erp/records/expr';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  type CsvTransfer,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { listBlock } from '../../src/blocks/list/definition.ts';
import { FILTER_DELAY_MS } from '../../src/blocks/list/FilterEditor.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  click,
  itemType,
  type ListRuntime,
  listRuntime,
  PRICE,
  QTY,
  STATUS,
  setValue,
  TITLE,
  TYPE,
  wait,
} from '../list/helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b1';
const VIEW = '0190a2c4-0000-7000-8000-0000000000c1';
const OTHER = '0190a2c4-0000-7000-8000-000000000002';
const NOT_GIVEN = 'This view is not available to you';
const NO_LIST = 'This list is not available.';
const TOO_LARGE = 'The filter of this view and the filter of this block are too large together.';

const eq = (field: string, value: string | number): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const and = (...args: ExprNode[]): Expr => ({ v: 1, root: { op: 'and', args } });
const many = (count: number): Expr =>
  and(...Array.from({ length: count }, (_, i) => eq(TITLE, `x${i}`)));

const OPEN = eq(STATUS, 'open');
const FEW = eq(QTY, 3);
const viewOf = (over: Partial<ResolvedView> = {}): ResolvedView => ({
  id: VIEW,
  key: 'open_items',
  name: { en: 'Open items' },
  typeId: TYPE,
  filter: { v: 1, root: OPEN },
  sort: [{ field: PRICE, dir: 'desc' }],
  columns: [TITLE, QTY],
  measures: [{ fn: 'sum', field: QTY }],
  ...over,
});
const settings = {
  typeId: TYPE,
  columns: [{ field: STATUS, total: 'count' }],
  filter: { v: 1, root: FEW },
  sort: [{ field: TITLE, dir: 'asc' }],
  pageSize: 10,
  viewId: VIEW,
};
const withoutView = Object.fromEntries(
  Object.entries(settings).filter(([key]) => key !== 'viewId'),
);

let host: Mounted;
let registry: BlockRegistry;
let rt: ListRuntime;
const exported = vi.fn<CsvTransfer['exportCsv']>();
const csv = { exportCsv: exported, importCsv: vi.fn() } as unknown as CsvTransfer;

beforeAll(async () => {
  await listBlock.component();
});
beforeEach(() => {
  host = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  exported.mockReset();
  exported.mockResolvedValue({ csv: '', rows: 0, truncated: false });
});
afterEach(() => {
  host.unmount();
  vi.restoreAllMocks();
});

const nodeOf = (s: Record<string, unknown>, v = 2) =>
  ({ id: NODE_ID, type: 'list', v, settings: s }) as BlockNode;
async function draw(runtime: ListRuntime, s: Record<string, unknown>, v = 2, node = nodeOf(s, v)) {
  await host.render(
    <BlockRuntimeContext.Provider value={runtime.runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="list-block"]'); i++) await wait(10);
}
async function show(
  views: readonly ResolvedView[] | undefined,
  s: Record<string, unknown> = settings,
  v = 2,
) {
  rt = listRuntime(views ? { views } : {});
  rt.runtime.csv = csv;
  await draw(rt, s, v);
}
const q = (sel: string) => host.host.querySelector(sel);
const all = (sel: string) => [...host.host.querySelectorAll(sel)];
const heads = () => all('thead th').map((e) => e.textContent?.trim());
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
/** The list says `text`, offers nothing, and has asked for nothing. */
const expectNothingAsked = (text: string) => {
  expect(q('[data-slot="list-block"]')?.textContent).toBe(text);
  expect(all('table, button, input, select')).toHaveLength(0);
  expect(rt.records).toEqual([]);
  expect(rt.totals).toEqual([]);
  expect(exported).not.toHaveBeenCalled();
};

async function filterBy(value: string) {
  await click(button('Filter'));
  await click(button('Add condition'));
  await setValue(q('.rule-fields'), QTY);
  await setValue(q('.rule-operators'), 'gt');
  await setValue(q('.rule-value'), value);
  await wait(FILTER_DELAY_MS + 50);
}

describe('a list with a saved view', () => {
  it('QU05.40: a stored version 1 list draws and asks as it did, whatever views there are', async () => {
    const asked = {
      typeId: TYPE,
      filter: { v: 1, root: FEW },
      sort: [{ field: TITLE, dir: 'asc' }],
      limit: 10,
    };
    for (const views of [undefined, [viewOf()]]) {
      await show(views, withoutView, 1);
      expect(heads()).toEqual(['Status']);
      expect(rt.records.at(-1)).toEqual(asked);
      expect(rt.totals.at(-1)).toEqual({
        typeId: TYPE,
        filter: { v: 1, root: FEW },
        measures: [{ fn: 'count' }],
      });
    }
  });

  it('QU05.40: takes the filter, sort and columns of its view', async () => {
    await show([viewOf({ id: OTHER, columns: [PRICE] }), viewOf()]);
    expect(heads()).toEqual(['Title', 'Quantity']);
    expect(all('tbody tr')).toHaveLength(3);
    for (const query of rt.records) {
      expect(query).toEqual({
        typeId: TYPE,
        filter: and(OPEN, FEW),
        sort: [{ field: PRICE, dir: 'desc' }],
        limit: 10,
      });
    }
  });

  it('QU05.40: shows the first fields of the type when neither it nor its view names a column', async () => {
    const { columns: _columns, ...bare } = viewOf();
    await show([bare], { typeId: TYPE, viewId: VIEW });
    expect(heads()).toEqual(['Title', 'Quantity', 'Price↓', 'Status']);
  });

  it('QU05.42: says so when the reader is not given the view, and asks for nothing', async () => {
    for (const views of [undefined, [], [viewOf({ id: OTHER })]]) {
      await show(views);
      expectNothingAsked(NOT_GIVEN);
      const section = q('[data-slot="list-block"]');
      expect(section?.getAttribute('data-view-state')).toBe('unavailable');
      expect(section?.getAttribute('role')).toBeNull();
    }
    // Also a reader who may not read the record type is told of the view.
    rt = listRuntime({ views: [] });
    await draw(rt, { ...settings, typeId: OTHER });
    expectNothingAsked(NOT_GIVEN);
  });

  it('QU05.42: stops asking when the view is taken away, and never asks without its filter', async () => {
    await show([viewOf()]);
    expect(rt.records.length).toBeGreaterThan(0);
    const later = listRuntime({ views: [] });
    await draw(later, settings);
    rt = later;
    expectNothingAsked(NOT_GIVEN);
  });

  it('QU05.44: follows a view that is changed while the list is open, with the choices of the reader', async () => {
    const DONE = eq(STATUS, 'done');
    const more: ExprNode = { op: 'gt', left: { field: QTY }, right: { value: 25 } };
    const changed = { filter: { v: 1 as const, root: DONE }, columns: [PRICE, TITLE] };
    // Only the view is new, as when a new configuration keeps what did not change.
    const type = itemType();
    const node = nodeOf(settings);
    // The same block with its view changed, then the block pointed at another view.
    for (const [views, next] of [
      [[viewOf(changed)], node],
      [[viewOf(), viewOf({ ...changed, id: OTHER })], nodeOf({ ...settings, viewId: OTHER })],
    ] as const) {
      rt = listRuntime({ type, views: [viewOf()] });
      await draw(rt, settings, 2, node);
      expect(heads()).toEqual(['Title', 'Quantity']);
      await click(button('Title'));
      await filterBy('25');
      rt = listRuntime({ type, views });
      await draw(rt, settings, 2, next);
      expect(heads()).toEqual(['Price', 'Title↑']);
      expect(rt.records.length).toBeGreaterThan(0);
      for (const asked of rt.records) {
        expect(asked).toEqual({
          typeId: TYPE,
          filter: and(DONE, FEW, more),
          sort: [{ field: TITLE, dir: 'asc' }],
          limit: 10,
        });
      }
      // The view changed into one of another record type: nothing more is asked.
      rt = listRuntime({ type, views: views.map((v) => ({ ...v, typeId: OTHER })) });
      await draw(rt, settings, 2, next);
      expectNothingAsked(NO_LIST);
    }
  });

  it('QU05.43: a view of another record type is the list that is not available, without a query', async () => {
    await show([viewOf({ typeId: OTHER })]);
    expectNothingAsked(NO_LIST);
  });

  it('QU05.45: two filters too large together are said, without a query', async () => {
    const own = { ...settings, filter: many(100) };
    await show([viewOf({ filter: many(100) })], own);
    expectNothingAsked(TOO_LARGE);
    // 60 and 60 are not: more than an `and` holds, joined as two.
    await show([viewOf({ filter: many(60) })], { ...settings, filter: many(60) });
    expect(rt.records.at(-1)?.filter).toEqual(and(many(60).root, many(60).root));
    expect(rt.totals.at(-1)?.filter).toEqual(and(many(60).root, many(60).root));
  });

  it('QU05.44: column totals work on the filter of the view', async () => {
    await show([viewOf()]);
    expect(q('[data-slot="list-totals"]')).not.toBeNull();
    for (const query of rt.totals) {
      expect(query).toEqual({
        typeId: TYPE,
        filter: and(OPEN, FEW),
        measures: [{ fn: 'sum', field: QTY }],
      });
    }
  });

  it('QU05.44: the sort of the reader, "Load more" and the export keep the filter of the view', async () => {
    await show([viewOf()]);
    await click(button('Title'));
    const sort = [{ field: TITLE, dir: 'asc' }];
    expect(rt.records.at(-1)).toEqual({ typeId: TYPE, filter: and(OPEN, FEW), sort, limit: 10 });
    await click(button('Load more'));
    expect(rt.loadMore).toHaveBeenCalledTimes(1);
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
    await click(q('[data-slot="csv-export"]'));
    await wait(10);
    expect(exported.mock.calls).toEqual([[{ typeId: TYPE, filter: and(OPEN, FEW), sort }]]);
  });

  it('QU05.44: the filter of the reader comes on top of the two', async () => {
    await show([viewOf()]);
    await filterBy('25');
    const more: ExprNode = { op: 'gt', left: { field: QTY }, right: { value: 25 } };
    expect(rt.records.at(-1)?.filter).toEqual(and(OPEN, FEW, more));
    expect(rt.totals.at(-1)?.filter).toEqual(and(OPEN, FEW, more));
    for (const query of [...rt.records, ...rt.totals]) {
      expect(JSON.stringify(query.filter)).toContain(JSON.stringify(OPEN));
    }
  });

  it('QU05.45: a filter of the reader that is too large with the others is said and never sent', async () => {
    // The two alone are of the most nodes the store takes.
    const both = [many(99).root, many(98).root];
    await show([viewOf({ filter: many(99) })], { ...settings, filter: many(98) });
    expect(rt.records.at(-1)?.filter).toEqual(and(...both));
    await filterBy('25');
    expect(q('[role="alert"]')?.textContent).toContain(
      'This filter is too large together with the filter of the list.',
    );
    expect(q('table')).toBeNull();
    const asked = [...rt.records, ...rt.totals];
    for (const query of asked) expect(query.filter).toEqual(and(...both));
    await click(button('Show without the filter'));
    expect(all('tbody tr')).toHaveLength(3);
    expect(rt.records.length + rt.totals.length).toBeGreaterThan(asked.length);
    expect(rt.records.at(-1)?.filter).toEqual(and(...both));
  });
});
