// `expandView` (docs/design/part-09.md 2.35): a view query becomes the ordinary `records.list` or
// `records.totals` query of the view, with the block's own filter joined by `and`.
import type {
  RecordGroupBy,
  RecordMeasure,
  RecordSort,
  RecordsQuery,
  TotalsQuery,
} from '@erp/blocks';
import type { ResolvedView, ViewGroupBy, ViewMeasure, ViewSort } from '@erp/config';
import type { Expr, ExprNode, Scope } from '@erp/records/expr';
import { EXPR_MAX_NODES, parseExpr } from '@erp/records/expr';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { expandView } from '../src/index.ts';

const eq = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const expr = (root: ExprNode): Expr => ({ v: 1, root });

const VIEW_FILTER = expr(eq('status', 'open'));
const OWN_FILTER = expr(eq('owner', 'u1'));

const view = (over: Partial<ResolvedView> = {}): ResolvedView => ({
  id: 'v1',
  key: 'open_tasks',
  name: { en: 'Open tasks' },
  typeId: 'task',
  ...over,
});

const scope: Scope = {
  user: { id: 'u1' },
  now: '2026-12-17T10:00:00.000Z',
  page: { company: 'c1', empty: null },
  vars: { tab: 'b' },
};

describe('expandView', () => {
  it('turns a list view into its records.list query', () => {
    const v = view({
      filter: VIEW_FILTER,
      sort: [{ field: 'title', dir: 'asc' }],
      columns: ['title'],
      groupBy: { field: 'status' },
      measures: [{ fn: 'count' }],
    });
    expect(expandView({ views: [v] }, { viewId: 'v1', limit: 20 }, 'list')).toEqual({
      typeId: 'task',
      filter: VIEW_FILTER,
      sort: [{ field: 'title', dir: 'asc' }],
      limit: 20,
    });
  });

  it('turns a totals view into its records.totals query, with both groupings', () => {
    const v = view({
      filter: VIEW_FILTER,
      sort: [{ field: 'title', dir: 'asc' }],
      groupBy: { field: 'due', period: 'month' },
      thenBy: { field: 'status' },
      measures: [{ fn: 'sum', field: 'amount' }, { fn: 'count' }],
    });
    const out = expandView({ views: [v] }, { viewId: 'v1' }, 'totals');
    expect(out).toEqual({
      typeId: 'task',
      filter: VIEW_FILTER,
      groupBy: { field: 'due', period: 'month' },
      thenBy: { field: 'status' },
      measures: [{ fn: 'sum', field: 'amount' }, { fn: 'count' }],
    });
  });

  it('sends thenBy only beside groupBy, and never in a list', () => {
    const one = view({ groupBy: { field: 'status' }, measures: [{ fn: 'count' }] });
    expect(expandView({ views: [one] }, { viewId: 'v1' }, 'totals')).toEqual({
      typeId: 'task',
      groupBy: { field: 'status' },
      measures: [{ fn: 'count' }],
    });
    // The store refuses a second grouping without a first; the format does not take such a view.
    const alone = view({ thenBy: { field: 'status' }, measures: [{ fn: 'count' }] });
    expect(expandView({ views: [alone] }, { viewId: 'v1' }, 'totals')).toEqual({
      typeId: 'task',
      measures: [{ fn: 'count' }],
    });
    const both = view({
      groupBy: { field: 'status' },
      thenBy: { field: 'owner' },
      measures: [{ fn: 'count' }],
    });
    expect(expandView({ views: [both] }, { viewId: 'v1' }, 'list')).toEqual({ typeId: 'task' });
  });

  it('counts when the view has no measures', () => {
    expect(expandView({ views: [view()] }, { viewId: 'v1' }, 'totals')).toEqual({
      typeId: 'task',
      measures: [{ fn: 'count' }],
    });
  });

  it('joins both filters by and', () => {
    const v = view({ filter: VIEW_FILTER });
    const want = expr({ op: 'and', args: [VIEW_FILTER.root, OWN_FILTER.root] });
    expect(expandView({ views: [v] }, { viewId: 'v1', filter: OWN_FILTER }, 'list')).toEqual({
      typeId: 'task',
      filter: want,
    });
    expect(expandView({ views: [v] }, { viewId: 'v1', filter: OWN_FILTER }, 'totals')).toEqual({
      typeId: 'task',
      filter: want,
      measures: [{ fn: 'count' }],
    });
  });

  it('sends no filter when neither has one, and the one there is when only one has', () => {
    const none = expandView({ views: [view()] }, { viewId: 'v1' }, 'list');
    expect(none).toEqual({ typeId: 'task' });
    for (const key of ['filter', 'sort', 'limit']) expect(none).not.toHaveProperty(key);
    const totals = expandView({ views: [view()] }, { viewId: 'v1' }, 'totals');
    for (const key of ['filter', 'groupBy']) expect(totals).not.toHaveProperty(key);

    expect(
      expandView({ views: [view({ filter: VIEW_FILTER })] }, { viewId: 'v1' }, 'list'),
    ).toEqual({ typeId: 'task', filter: VIEW_FILTER });
    expect(expandView({ views: [view()] }, { viewId: 'v1', filter: OWN_FILTER }, 'list')).toEqual({
      typeId: 'task',
      filter: OWN_FILTER,
    });
  });

  it('joins and lists flat', () => {
    const a = expr({ op: 'and', args: [eq('a', '1'), eq('b', '2')] });
    const b = expr({ op: 'and', args: [eq('c', '3'), eq('d', '4')] });
    const out = expandView({ views: [view({ filter: a })] }, { viewId: 'v1', filter: b }, 'list');
    expect(out).toEqual({
      typeId: 'task',
      filter: expr({ op: 'and', args: [eq('a', '1'), eq('b', '2'), eq('c', '3'), eq('d', '4')] }),
    });
  });

  it('binds a page parameter and a variable of the scope in the view filter', () => {
    const filter = expr({
      op: 'and',
      args: [
        { op: 'eq', left: { field: 'company' }, right: { var: 'page.company' } },
        { op: 'eq', left: { field: 'tab' }, right: { var: 'vars.tab' } },
        { op: 'eq', left: { field: 'other' }, right: { var: 'page.empty' } },
      ],
    });
    const v = view({ filter });
    expect(expandView({ views: [v] }, { viewId: 'v1' }, 'list', scope)).toEqual({
      typeId: 'task',
      filter: expr({
        op: 'and',
        args: [
          { op: 'eq', left: { field: 'company' }, right: { value: 'c1' } },
          { op: 'eq', left: { field: 'tab' }, right: { value: 'b' } },
          // A parameter without a value stays a variable (null on the server).
          { op: 'eq', left: { field: 'other' }, right: { var: 'page.empty' } },
        ],
      }),
    });
    // Without a scope every variable stays a variable.
    expect(expandView({ views: [v] }, { viewId: 'v1' }, 'list')).toEqual({
      typeId: 'task',
      filter,
    });
  });

  it('leaves today and user.id as variables for the server', () => {
    const filter = expr({
      op: 'and',
      args: [
        { op: 'eq', left: { field: 'owner' }, right: { var: 'user.id' } },
        { op: 'lte', left: { field: 'due' }, right: { var: 'today' } },
      ],
    });
    expect(
      expandView({ views: [view({ filter })] }, { viewId: 'v1' }, 'totals', scope),
    ).toMatchObject({ filter });
  });

  it('refuses a view id that is not in the configuration, or no views at all', () => {
    expect(expandView({ views: [view()] }, { viewId: 'v2' }, 'list')).toEqual({
      error: 'view_unavailable',
    });
    expect(expandView({ views: [] }, { viewId: 'v1' }, 'totals')).toEqual({
      error: 'view_unavailable',
    });
    expect(expandView({}, { viewId: 'v1' }, 'list')).toEqual({ error: 'view_unavailable' });
    expect(expandView({}, { viewId: 'v1' }, 'totals', scope)).toEqual({
      error: 'view_unavailable',
    });
  });

  it('refuses a joined filter over the store limit as too_complex', () => {
    // Each half fits (an `and` of two `and`s of 60, 123 nodes, each `and` within its 100
    // arguments); joined flat they pass EXPR_MAX_NODES (200) nodes. (T09BS04: the halves were
    // `and`s of 120 arguments, which the store refuses on their own, so "each half fits" was not
    // so; the store's own check now proves it.)
    const half = (prefix: string) =>
      expr({
        op: 'and',
        args: [0, 1].map((part) => ({
          op: 'and' as const,
          args: Array.from({ length: 60 }, (_, i) => eq(`${prefix}${part}_${i}`, 'x')),
        })),
      });
    for (const prefix of ['a', 'b']) expect(() => parseExpr(half(prefix))).not.toThrow();
    const v = view({ filter: half('a') });
    expect(expandView({ views: [v] }, { viewId: 'v1' }, 'list')).toMatchObject({
      typeId: 'task',
    });
    expect(1 + 4 + 4 * 60).toBeGreaterThan(EXPR_MAX_NODES);
    expect(expandView({ views: [v] }, { viewId: 'v1', filter: half('b') }, 'list')).toEqual({
      error: 'too_complex',
    });
    expect(expandView({ views: [v] }, { viewId: 'v1', filter: half('b') }, 'totals')).toEqual({
      error: 'too_complex',
    });
  });

  it('never makes one filter the store refuses of two it takes (T09BS04)', () => {
    // An `and` holds at most 100 arguments (records.md §4.1): two `and`s of 60, each taken by the
    // store, joined flat would be an `and` of 120, which it refuses. They are joined as the two
    // arguments of one `and` instead.
    const sixty = (prefix: string) =>
      expr({ op: 'and', args: Array.from({ length: 60 }, (_, i) => eq(`${prefix}${i}`, 'x')) });
    const [a, b] = [sixty('a'), sixty('b')];
    for (const part of [a, b]) expect(() => parseExpr(part)).not.toThrow();
    const v = view({ filter: a, sort: [{ field: 'title', dir: 'asc' }] });
    const list = expandView({ views: [v] }, { viewId: 'v1', filter: b }, 'list');
    expect(list).toEqual({
      typeId: 'task',
      filter: expr({ op: 'and', args: [a.root, b.root] }),
      sort: [{ field: 'title', dir: 'asc' }],
    });
    const totals = expandView({ views: [v] }, { viewId: 'v1', filter: b }, 'totals');
    for (const out of [list, totals]) {
      if ('error' in out) throw new Error(out.error);
      expect(() => parseExpr(out.filter)).not.toThrow();
    }
    // A short list is still joined flat, and a join too deep for the store is too_complex.
    expect(
      expandView(
        { views: [view({ filter: sixty('c') })] },
        { viewId: 'v1', filter: OWN_FILTER },
        'list',
      ),
    ).toMatchObject({ filter: { root: { op: 'and', args: { length: 61 } } } });
    let deep: ExprNode = {
      op: 'and',
      args: Array.from({ length: 60 }, (_, i) => eq(`d${i}`, 'x')),
    };
    // At the store's depth limit (10): the outer `and`, seven `not`s, this `and`, its operands.
    for (let i = 0; i < 7; i += 1) deep = { op: 'not', arg: deep };
    deep = { op: 'and', args: [deep, ...Array.from({ length: 50 }, (_, i) => eq(`e${i}`, 'x'))] };
    expect(() => parseExpr(expr(deep))).not.toThrow();
    expect(
      expandView({ views: [view({ filter: expr(deep) })] }, { viewId: 'v1', filter: b }, 'list'),
    ).toEqual({ error: 'too_complex' });
  });

  it('changes none of its arguments', () => {
    const v = view({
      filter: expr({ op: 'eq', left: { field: 'company' }, right: { var: 'page.company' } }),
      sort: [{ field: 'title', dir: 'desc' }],
      groupBy: { field: 'status' },
      thenBy: { field: 'owner' },
      measures: [{ fn: 'count' }],
    });
    const config = { views: [v] };
    const listQuery = { viewId: 'v1', filter: OWN_FILTER, limit: 5 };
    const totalsQuery = { viewId: 'v1', filter: OWN_FILTER };
    const before = structuredClone({ config, listQuery, totalsQuery, scope });
    const list = expandView(config, listQuery, 'list', scope) as RecordsQuery;
    const totals = expandView(config, totalsQuery, 'totals', scope) as TotalsQuery;
    // Changing the answers leaves the view alone too.
    list.sort?.push({ field: 'x', dir: 'asc' });
    totals.measures.push({ fn: 'count' });
    if (totals.thenBy) totals.thenBy.field = 'x';
    expect({ config, listQuery, totalsQuery, scope }).toEqual(before);
  });
});

describe('the view parts are the query parts', () => {
  it('types a view as a records.list and records.totals query', () => {
    expectTypeOf<ViewSort>().toExtend<RecordSort>();
    expectTypeOf<ViewGroupBy>().toExtend<RecordGroupBy>();
    expectTypeOf<ViewMeasure>().toExtend<RecordMeasure>();
    expectTypeOf<NonNullable<ResolvedView['sort']>>().toExtend<NonNullable<RecordsQuery['sort']>>();
    expectTypeOf<NonNullable<ResolvedView['filter']>>().toExtend<
      NonNullable<RecordsQuery['filter']>
    >();
    expectTypeOf<ResolvedView['typeId']>().toExtend<RecordsQuery['typeId']>();
    expectTypeOf<NonNullable<ResolvedView['groupBy']>>().toExtend<
      NonNullable<TotalsQuery['groupBy']>
    >();
    expectTypeOf<NonNullable<ResolvedView['thenBy']>>().toExtend<
      NonNullable<TotalsQuery['thenBy']>
    >();
    expectTypeOf<NonNullable<ResolvedView['measures']>>().toExtend<TotalsQuery['measures']>();
    expectTypeOf<NonNullable<ResolvedView['filter']>>().toExtend<
      NonNullable<TotalsQuery['filter']>
    >();
  });
});
