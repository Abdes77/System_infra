// The board, chart and figure blocks with a saved view (QU05.40 to .45): the view's filter on top of
// the block's own, the board's sort, the chart's grouping and measure, the figure's measure; and
// without the view a text and no query at all. The runtime records every query.
import type { BlockNode, ResolvedView } from '@erp/config';
import type { Expr, ExprNode } from '@erp/records/expr';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { boardBlock } from '../../src/blocks/board/definition.ts';
import { chartBlock } from '../../src/blocks/chart/definition.ts';
import { figureBlock } from '../../src/blocks/figure/definition.ts';
import { type BoardRuntime, boardRuntime } from '../board/helpers.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { PRICE, QTY, STATUS, TITLE, TYPE, wait } from '../list/helpers.tsx';

const NODE_ID = '0190a2c4-0000-7000-8000-0000000000b1';
const VIEW = '0190a2c4-0000-7000-8000-0000000000c1';
const OTHER = '0190a2c4-0000-7000-8000-000000000002';
const NOT_GIVEN = 'This view is not available to you';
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
const own = { v: 1, root: FEW };
const viewOf = (over: Partial<ResolvedView> = {}): ResolvedView => ({
  id: VIEW,
  key: 'open_items',
  name: { en: 'Open items' },
  typeId: TYPE,
  filter: { v: 1, root: OPEN },
  sort: [{ field: PRICE, dir: 'desc' }],
  columns: [TITLE, QTY],
  groupBy: { field: STATUS },
  measures: [
    { fn: 'sum', field: QTY },
    { fn: 'avg', field: PRICE },
  ],
  ...over,
});

interface Case {
  type: 'board' | 'chart' | 'figure';
  /** The text of a block whose view is of another record type. */
  none: string;
  settings: Record<string, unknown>;
  /** What it asks with no view: the records, the totals. */
  alone: [object[], object[]];
  /** What it asks with `viewOf()`. */
  viewed: [object[], object[]];
}

const boardSums = (filter: object) => ({
  typeId: TYPE,
  filter,
  groupBy: { field: STATUS },
  measures: [{ fn: 'sum', field: PRICE }],
});
const CASES: Case[] = [
  {
    type: 'board',
    none: 'This board is not available.',
    settings: {
      typeId: TYPE,
      columnFieldId: STATUS,
      titleFieldId: TITLE,
      filter: own,
      sumFieldId: PRICE,
      pageSize: 10,
    },
    alone: [[{ typeId: TYPE, filter: own, limit: 10 }], [boardSums(own)]],
    viewed: [
      [{ typeId: TYPE, filter: and(OPEN, FEW), sort: [{ field: PRICE, dir: 'desc' }], limit: 10 }],
      [boardSums(and(OPEN, FEW))],
    ],
  },
  {
    type: 'chart',
    none: 'This chart is not available.',
    settings: { typeId: TYPE, filter: own, groupBy: { field: TITLE }, measure: { fn: 'count' } },
    alone: [
      [],
      [{ typeId: TYPE, filter: own, groupBy: { field: TITLE }, measures: [{ fn: 'count' }] }],
    ],
    viewed: [
      [],
      [
        {
          typeId: TYPE,
          filter: and(OPEN, FEW),
          groupBy: { field: STATUS },
          measures: [{ fn: 'sum', field: QTY }],
        },
      ],
    ],
  },
  {
    type: 'figure',
    none: 'This figure is not available.',
    settings: { typeId: TYPE, filter: own, measure: { fn: 'count' } },
    alone: [[], [{ typeId: TYPE, filter: own, measures: [{ fn: 'count' }] }]],
    viewed: [[], [{ typeId: TYPE, filter: and(OPEN, FEW), measures: [{ fn: 'sum', field: QTY }] }]],
  },
];

let host: Mounted;
let registry: BlockRegistry;
let rt: BoardRuntime;

beforeAll(async () => {
  await Promise.all([boardBlock, chartBlock, figureBlock].map((b) => b.component()));
});
beforeEach(() => {
  host = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
});
afterEach(() => host.unmount());

const q = (sel: string) => host.host.querySelector(sel);
const nodeOf = (c: Case, settings: object, v = 2) =>
  ({ id: NODE_ID, type: c.type, v, settings }) as BlockNode;
async function draw(
  c: Case,
  runtime: BoardRuntime,
  settings: object,
  v = 2,
  node = nodeOf(c, settings, v),
) {
  await host.render(
    <BlockRuntimeContext.Provider value={runtime.runtime}>
      <BlockBoundary registry={registry} node={node} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q(`[data-slot="${c.type}-block"]`); i++) await wait(10);
}
async function show(c: Case, views: readonly ResolvedView[] | undefined, settings: object, v = 2) {
  rt = boardRuntime(views ? { views } : {});
  await draw(c, rt, settings, v);
}
/** The distinct queries, in the order they were first asked. */
const distinct = (queries: unknown[]) =>
  [...new Set(queries.map((x) => JSON.stringify(x)))].map((x) => JSON.parse(x));
const asked = () => [distinct(rt.records), distinct(rt.totals)];
/** The block says `text`, offers nothing, and has asked for nothing. */
const expectNothingAsked = (c: Case, text: string) => {
  expect(q(`[data-slot="${c.type}-block"]`)?.textContent).toBe(text);
  expect(host.host.querySelectorAll('table, button, input, select')).toHaveLength(0);
  expect(rt.records).toEqual([]);
  expect(rt.totals).toEqual([]);
};

describe.each(CASES)('a $type with a saved view', (c) => {
  const settings = { ...c.settings, viewId: VIEW };

  it('QU05.40: a stored version 1 block draws and asks as it did, whatever views there are', async () => {
    for (const views of [undefined, [viewOf()]]) {
      await show(c, views, c.settings, 1);
      expect(q(`[data-slot="${c.type}-block"]`)?.getAttribute('data-view-state')).toBeNull();
      expect(asked()).toEqual(c.alone);
    }
  });

  it('QU05.41: reads with the filter of the view and its own, and what the view brings', async () => {
    await show(c, [viewOf({ id: OTHER, typeId: OTHER }), viewOf()], settings);
    expect(asked()).toEqual(c.viewed);
  });

  it('QU05.42: says so when the reader is not given the view, and asks for nothing', async () => {
    for (const views of [undefined, [], [viewOf({ id: OTHER })]]) {
      await show(c, views, settings);
      expectNothingAsked(c, NOT_GIVEN);
      const section = q(`[data-slot="${c.type}-block"]`);
      expect(section?.getAttribute('data-view-state')).toBe('unavailable');
      expect(section?.getAttribute('role')).toBeNull();
    }
    // Also a reader who may not read the record type is told of the view.
    await show(c, [], { ...settings, typeId: OTHER });
    expectNothingAsked(c, NOT_GIVEN);
  });

  it('QU05.42: stops asking when the view is taken away, and never asks without its filter', async () => {
    await show(c, [viewOf()], settings);
    expect(rt.totals.length).toBeGreaterThan(0);
    rt = boardRuntime({ views: [] });
    await draw(c, rt, settings);
    expectNothingAsked(c, NOT_GIVEN);
  });

  it('QU05.44: follows a view that is changed while the block is open', async () => {
    // Only the view is new, as when a new configuration keeps what did not change.
    const node = nodeOf(c, settings);
    rt = boardRuntime({ views: [viewOf()] });
    await draw(c, rt, settings, 2, node);
    const DONE = eq(STATUS, 'done');
    rt = boardRuntime({ views: [viewOf({ filter: { v: 1, root: DONE } })] });
    await draw(c, rt, settings, 2, node);
    expect(rt.totals.length).toBeGreaterThan(0);
    for (const query of [...rt.records, ...rt.totals]) expect(query.filter).toEqual(and(DONE, FEW));
    // It became one of another record type, came back, and is taken away.
    for (const [views, text] of [
      [[viewOf({ typeId: OTHER })], c.none],
      [[viewOf()], null],
      [[], NOT_GIVEN],
    ] as const) {
      rt = boardRuntime({ views });
      await draw(c, rt, settings, 2, node);
      if (text === null) expect(asked()).toEqual(c.viewed);
      else expectNothingAsked(c, text);
    }
  });

  it('QU05.43: a view of another record type is the block that is not available, without a query', async () => {
    await show(c, [viewOf({ typeId: OTHER })], settings);
    expectNothingAsked(c, c.none);
  });

  it('QU05.45: two filters too large together are said, without a query', async () => {
    const large = { ...settings, filter: many(100) };
    await show(c, [viewOf({ filter: many(100) })], large);
    expectNothingAsked(c, TOO_LARGE);
    expect(q(`[data-slot="${c.type}-block"]`)?.getAttribute('data-view-state')).toBe('too-complex');
    // 60 and 60 are not: more than an `and` holds, joined as two.
    await show(c, [viewOf({ filter: many(60) })], { ...settings, filter: many(60) });
    expect(rt.totals.at(-1)?.filter).toEqual(and(many(60).root, many(60).root));
  });

  it('QU05.46: declares for prefetching the queries it makes, and none without the view', () => {
    const def = registry.get(c.type);
    const scope = { user: { id: 'u' }, now: '2030-01-01T00:00:00.000Z' };
    const needs = (s: object, views?: ResolvedView[]) =>
      def?.data?.(def.settings.parse(s) as never, scope, undefined, views) ?? [];
    const bare = ({ source: _s, kind: _k, ...query }: Record<string, unknown>) => query;
    const of = (kind: string, s: object, views?: ResolvedView[]) =>
      needs(s, views)
        .filter((n) => n.kind === kind)
        .map((n) => bare(n as unknown as Record<string, unknown>));
    expect([of('list', settings, [viewOf()]), of('totals', settings, [viewOf()])]).toEqual(
      c.viewed,
    );
    expect([of('list', c.settings), of('totals', c.settings)]).toEqual(c.alone);
    for (const views of [undefined, [], [viewOf({ id: OTHER })], [viewOf({ typeId: OTHER })]]) {
      expect(needs(settings, views)).toEqual([]);
    }
    expect(needs({ ...settings, filter: many(100) }, [viewOf({ filter: many(100) })])).toEqual([]);
  });
});

describe('what a view leaves open', () => {
  const [board, chart, figure] = CASES as [Case, Case, Case];
  const bare: ResolvedView = { id: VIEW, key: 'all', name: { en: 'All' }, typeId: TYPE };

  it.each([board, chart, figure])('QU05.41: a $type then keeps its own settings', async (c) => {
    await show(c, [bare], { ...c.settings, viewId: VIEW });
    expect(asked()).toEqual(c.alone);
  });

  it('QU05.41: a chart with neither its own nor a view grouping is not available, without a query', async () => {
    const settings = { typeId: TYPE, viewId: VIEW };
    await show(chart, [bare], settings);
    expectNothingAsked(chart, chart.none);
    const def = registry.get('chart');
    expect(
      def?.data?.(def.settings.parse(settings) as never, {} as never, undefined, [bare]),
    ).toEqual([]);
    // With the grouping of the view it draws, and counts when nobody names a measure.
    await show(chart, [{ ...bare, groupBy: { field: STATUS } }], settings);
    expect(rt.totals.at(-1)).toEqual({
      typeId: TYPE,
      groupBy: { field: STATUS },
      measures: [{ fn: 'count' }],
    });
  });

  it('QU05.44: a board leaves a field it does not know out of the sort of the view', async () => {
    const sort = [
      { field: 'created_at', dir: 'asc' as const },
      { field: QTY, dir: 'desc' as const },
    ];
    await show(board, [viewOf({ sort })], { ...board.settings, viewId: VIEW });
    expect(rt.records.at(-1)?.sort).toEqual([{ field: QTY, dir: 'desc' }]);
  });

  it('QU05.44: a board leaves a field computed on read out of the sort of the view', async () => {
    rt = boardRuntime({
      views: [
        viewOf({
          sort: [
            { field: PRICE, dir: 'asc' },
            { field: QTY, dir: 'desc' },
          ],
        }),
      ],
    });
    const plans = {
      computed: { [PRICE]: { plan: {}, mode: 'read' } },
      defaults: {},
      showWhen: {},
      rules: [],
    };
    rt.runtime.formulas = {
      usePlans: () => plans,
      useComputed: () => ({ values: {}, loading: false, error: null }),
    } as never;
    await draw(board, rt, { ...board.settings, viewId: VIEW });
    expect(rt.records.at(-1)?.sort).toEqual([{ field: QTY, dir: 'desc' }]);
  });

  it('QU05.44: the sums of a board are those of the filtered cards, and a move still saves', async () => {
    rt = boardRuntime({ views: [viewOf()] });
    rt.totalsState = {
      status: 'success',
      truncated: false,
      error: null,
      groups: [{ key: 'open', values: [[{ currency: 'EUR', amount: 123400 }]] }],
    };
    await draw(board, rt, { ...board.settings, viewId: VIEW });
    expect(q('[data-column-id="open"] [data-slot="board-column-total"]')?.textContent).toBe(
      '€1,234.00',
    );
    expect(q('[data-slot="board-card"]')?.getAttribute('data-draggable')).toBe('');
  });
});
