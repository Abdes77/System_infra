// A saved view turned into a block's ordinary settings (`…WithView`, blocks/view.ts) and the filters
// joined by `joinFilters`: what comes from the view, what stays the block's, and when there is
// nothing to read with.
import type { ResolvedRecordType, ResolvedView } from '@erp/config';
import { EXPR_MAX_NODES, type Expr, type ExprNode, parseExpr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { joinFilters } from '../../src';
import type { BoardSettings } from '../../src/blocks/board/settings.ts';
import type { ChartSettings } from '../../src/blocks/chart/settings.ts';
import type { FigureSettings } from '../../src/blocks/figure/settings.ts';
import { listNeeds } from '../../src/blocks/list/query.ts';
import { type ListSettings, listSettings } from '../../src/blocks/list/settings.ts';
import {
  boardWithView,
  chartWithView,
  figureWithView,
  listWithView,
} from '../../src/blocks/view.ts';
import { itemType, PRICE, QTY, STATUS, TITLE, TYPE } from '../list/helpers.tsx';

const VIEW = '0190a2c4-0000-7000-8000-0000000000c1';
const OTHER = '0190a2c4-0000-7000-8000-000000000002';
const eq = (field: string, value: string | number): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const expr = (root: ExprNode): Expr => ({ v: 1, root });
const and = (...args: ExprNode[]): Expr => expr({ op: 'and', args });
/** An `and` of `count` comparisons: the store takes up to 100. */
const many = (count: number, prefix: string): Expr =>
  and(...Array.from({ length: count }, (_, i) => eq(`${prefix}${i}`, 'x')));

const OPEN = expr(eq(STATUS, 'open'));
const FEW = expr(eq(QTY, 3));
const BOTH = and(OPEN.root, FEW.root);

const view = (over: Partial<ResolvedView> = {}): ResolvedView => ({
  id: VIEW,
  key: 'open_items',
  name: { en: 'Open items' },
  typeId: TYPE,
  ...over,
});

const list: ListSettings = {
  typeId: TYPE,
  columns: [{ field: TITLE, total: 'count' }],
  filter: FEW,
  sort: [{ field: TITLE, dir: 'asc' }],
  pageSize: 10,
  userFilter: true,
  viewId: VIEW,
};
const board: BoardSettings = {
  typeId: TYPE,
  columnFieldId: STATUS,
  titleFieldId: TITLE,
  cardFieldIds: [QTY],
  filter: FEW,
  sumFieldId: PRICE,
  pageSize: 50,
};
const chart: ChartSettings = {
  typeId: TYPE,
  filter: FEW,
  groupBy: { field: STATUS },
  measure: { fn: 'count' },
  kind: 'pie',
  label: { en: 'Items' },
};
const figure: FigureSettings = {
  typeId: TYPE,
  filter: FEW,
  measure: { fn: 'avg', field: QTY },
  format: 'compact',
};

/** Each function with the settings of its block, for the rules they share. */
const each = [
  ['list', (v: ResolvedView, more = {}) => listWithView({ ...list, ...more }, v)],
  ['board', (v: ResolvedView, more = {}) => boardWithView({ ...board, ...more }, v)],
  ['chart', (v: ResolvedView, more = {}) => chartWithView({ ...chart, ...more }, v)],
  ['figure', (v: ResolvedView, more = {}) => figureWithView({ ...figure, ...more }, v)],
] as const;
const own = { list, board, chart, figure };

describe('a view in the settings of a block', () => {
  it.each(each)('QU05.41: %s reads with the filter of the view and its own', (_, withView) => {
    const filterOf = (v: ResolvedView, more = {}) => {
      const out = withView(v, more);
      if ('problem' in out) throw new Error(out.problem);
      return out.settings;
    };
    expect(filterOf(view({ filter: OPEN })).filter).toEqual(BOTH);
    expect(filterOf(view()).filter).toEqual(FEW);
    expect(filterOf(view({ filter: OPEN }), { filter: undefined }).filter).toEqual(OPEN);
    const none = { ...view() };
    expect(filterOf(none, { filter: undefined }).filter).toBeUndefined();
  });

  it.each(each)('QU05.41: %s keeps its own settings where the view says nothing', (name, make) => {
    expect(make(view())).toEqual({ settings: own[name] });
  });

  it.each(each)('QU05.41: %s hands on a setting the view does not know', (_, withView) => {
    const more = { convertMoney: { currency: 'EUR' } };
    expect(withView(view({ filter: OPEN }), more)).toMatchObject({ settings: more });
  });

  it('QU05.41: a list takes the sort and the columns of the view', () => {
    const v = view({ sort: [{ field: QTY, dir: 'desc' }], columns: [QTY, TITLE, 'createdAt'] });
    expect(listWithView(list, v)).toEqual({
      settings: {
        ...list,
        sort: [{ field: QTY, dir: 'desc' }],
        columns: [{ field: QTY }, { field: TITLE }, { field: 'createdAt' }],
      },
    });
  });

  it('QU05.41: a list closes a column of the view with its first sum or average of the field', () => {
    const measures: ResolvedView['measures'] = [
      { fn: 'count' },
      { fn: 'avg', field: QTY },
      { fn: 'sum', field: QTY },
      { fn: 'sum', field: PRICE },
    ];
    const columns = [TITLE, QTY, PRICE];
    expect(listWithView(list, view({ columns, measures }))).toMatchObject({
      settings: {
        columns: [{ field: TITLE }, { field: QTY, total: 'avg' }, { field: PRICE, total: 'sum' }],
      },
    });
    // The measures of a view with a grouping are those of its groups.
    const grouped = listWithView(list, view({ columns, measures, groupBy: { field: STATUS } }));
    expect(grouped).toEqual({
      settings: { ...list, columns: columns.map((field) => ({ field })) },
    });
    // Without columns in the view the list's own stay, with their own totals.
    expect(listWithView(list, view({ measures }))).toEqual({ settings: list });
  });

  it('QU05.41: a list shows the first six fields of the type when nobody names a column', () => {
    const type = itemType();
    const bare = { ...list, columns: [] };
    const ids = type.fields.map((f) => f.id);
    expect(listWithView(bare, view(), type)).toMatchObject({
      settings: { columns: ids.map((field) => ({ field })) },
    });
    const [first] = type.fields;
    if (!first) throw new Error('no field');
    // One of a type this code does not know is shown like any other.
    const wide = Array.from({ length: 9 }, (_, i) => ({ ...first, id: `f${i}`, type: 'novel' }));
    const drawn = { ...type, fields: wide } as unknown as ResolvedRecordType;
    expect(listWithView(bare, view(), drawn)).toMatchObject({
      settings: { columns: ['f0', 'f1', 'f2', 'f3', 'f4', 'f5'].map((field) => ({ field })) },
    });
    expect(listWithView(bare, view({ columns: [QTY] }), type)).toMatchObject({
      settings: { columns: [{ field: QTY }] },
    });
  });

  it('QU05.41: a board takes the sort of the view and nothing else of it', () => {
    const v = view({
      sort: [{ field: QTY, dir: 'desc' }],
      columns: [PRICE],
      groupBy: { field: QTY },
      measures: [{ fn: 'sum', field: QTY }],
    });
    expect(boardWithView(board, v)).toEqual({
      settings: { ...board, sort: [{ field: QTY, dir: 'desc' }] },
    });
    expect(boardWithView(board, view())).not.toHaveProperty('settings.sort');
  });

  it('QU05.41: a chart takes the grouping and the first measure, a figure the first measure', () => {
    const v = view({
      sort: [{ field: QTY, dir: 'desc' }],
      groupBy: { field: 'createdAt', period: 'month' },
      thenBy: { field: STATUS },
      measures: [{ fn: 'sum', field: PRICE }, { fn: 'count' }],
    });
    const measure = { fn: 'sum', field: PRICE };
    expect(chartWithView(chart, v)).toEqual({
      settings: { ...chart, groupBy: { field: 'createdAt', period: 'month' }, measure },
    });
    expect(figureWithView(figure, v)).toEqual({ settings: { ...figure, measure } });
    // One without the other.
    expect(chartWithView(chart, view({ measures: [{ fn: 'sum', field: PRICE }] }))).toEqual({
      settings: { ...chart, measure },
    });
  });

  it.each(each)('QU05.43: %s refuses a view of another record type', (_, withView) => {
    expect(withView(view({ typeId: OTHER, filter: OPEN }))).toEqual({ problem: 'mismatch' });
    // Whatever else is wrong with it.
    const big = view({ typeId: OTHER, filter: many(100, 'a') });
    expect(withView(big, { filter: many(100, 'b') })).toEqual({ problem: 'mismatch' });
  });

  it.each(each)(
    'QU05.45: %s joins 60 and 60 conditions so that the store takes them',
    (_, make) => {
      const [a, b] = [many(60, 'a'), many(60, 'b')];
      const out = make(view({ filter: a }), { filter: b });
      if ('problem' in out) throw new Error(out.problem);
      expect(out.settings.filter).toEqual(and(a.root, b.root));
      expect(() => parseExpr(out.settings.filter)).not.toThrow();
    },
  );

  it.each(each)('QU05.45: %s says when the two filters are too large together', (_, make) => {
    const [a, b] = [many(100, 'a'), many(100, 'b')];
    for (const part of [a, b]) expect(() => parseExpr(part)).not.toThrow();
    expect(make(view({ filter: a }), { filter: b })).toEqual({ problem: 'too_complex' });
  });

  it('QU05.45: joinFilters gives what the store takes, or too_complex, at every size', () => {
    for (let a = 1; a <= 100; a += 9) {
      for (let b = 1; b <= 100; b += 9) {
        const out = joinFilters(many(a, 'a'), many(b, 'b'));
        // Flat: one `and`; joined as two: three of them.
        const fits = a + b <= 100 ? a + b + 1 : a + b + 3;
        if (fits > EXPR_MAX_NODES) expect(out, `${a} and ${b}`).toBe('too_complex');
        else expect(() => parseExpr(out), `${a} and ${b}`).not.toThrow();
      }
    }
    expect(joinFilters(undefined, undefined)).toBeUndefined();
    expect(joinFilters(OPEN, undefined)).toBe(OPEN);
    expect(joinFilters(undefined, FEW)).toBe(FEW);
    expect(joinFilters(OPEN, FEW)).toEqual(BOTH);
  });

  it.each(each)('QU05.41: %s changes neither the settings nor the view', (_, withView) => {
    const v = view({
      filter: OPEN,
      sort: [{ field: QTY, dir: 'desc' }],
      columns: [QTY],
      groupBy: { field: STATUS },
      measures: [{ fn: 'sum', field: QTY }],
    });
    const before = structuredClone({ v, own });
    const out = withView(v) as { settings: Record<string, unknown> };
    // Nor does a change of the result reach them.
    for (const part of ['sort', 'columns']) (out.settings[part] as unknown[] | undefined)?.pop();
    for (const part of ['groupBy', 'measure']) {
      if (out.settings[part]) Object.assign(out.settings[part], { field: 'changed' });
    }
    expect({ v, own }).toEqual(before);
  });
});

describe('what a list with a view declares it reads', () => {
  const scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z' };
  const settings = listSettings.parse(list);

  it('QU05.41: the queries of the view, with the page state bound', () => {
    const v = view({
      filter: expr({ op: 'eq', left: { field: STATUS }, right: { var: 'page.state' } }),
      sort: [{ field: QTY, dir: 'desc' }],
      columns: [TITLE, QTY],
      measures: [{ fn: 'sum', field: QTY }],
    });
    const needs = listNeeds(settings, { ...scope, page: { state: 'open' } }, undefined, [v]);
    expect(needs).toEqual([
      {
        source: 'records',
        kind: 'list',
        typeId: TYPE,
        filter: BOTH,
        sort: [{ field: QTY, dir: 'desc' }],
        limit: 10,
      },
      {
        source: 'records',
        kind: 'totals',
        typeId: TYPE,
        filter: BOTH,
        measures: [{ fn: 'sum', field: QTY }],
      },
    ]);
  });

  it('QU05.43, .45: nothing without the view, with one of another type or one too large', () => {
    const other = view({ id: OTHER });
    const cases: (readonly ResolvedView[] | undefined)[] = [
      undefined,
      [],
      [other],
      [other, view({ typeId: OTHER })],
    ];
    for (const views of cases) expect(listNeeds(settings, scope, undefined, views)).toEqual([]);
    const large = listSettings.parse({ ...list, filter: many(100, 'b') });
    expect(listNeeds(large, scope, undefined, [view({ filter: many(100, 'a') })])).toEqual([]);
  });
});
