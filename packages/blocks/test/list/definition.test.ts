// The list block's definition: registered as a standard block, settings with defaults and labels
// for the generated form, the data it declares, and the helpers that build its queries.
import { parseExpr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import {
  type BlockNode,
  createRegistry,
  defineBlock,
  migrateNode,
  registerStandardBlocks,
  settingsJsonSchema,
} from '../../src';
import { listBlock } from '../../src/blocks/list/definition.ts';
import {
  andExpr,
  bindScope,
  fieldOf,
  filterableFields,
  isSortable,
  knownSort,
  measureOf,
  nextSort,
  totalsQuery,
} from '../../src/blocks/list/query.ts';
import { itemType, PRICE, QTY, SECRET, STATUS, TITLE, TYPE } from './helpers.tsx';

const minimal = { typeId: TYPE, columns: [{ field: TITLE }] };
const scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z' };
const pageItem = {
  v: 1 as const,
  root: {
    op: 'or' as const,
    args: [
      { op: 'empty' as const, arg: { var: 'page.item' as const } },
      { op: 'eq' as const, left: { field: 'id' }, right: { var: 'page.item' as const } },
    ],
  },
};

describe('list block definition', () => {
  it('is a standard block of the feature core with the events rowClick and create', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('list')).toBe(listBlock);
    expect(defineBlock(listBlock)).toBe(listBlock);
    expect(listBlock.feature).toBe('core');
    expect(listBlock.events).toEqual(['rowClick', 'create']);
  });

  it('fills defaults and refuses settings it cannot show', () => {
    expect(listBlock.settings.parse(minimal)).toEqual({
      ...minimal,
      sort: [],
      pageSize: 25,
      userFilter: true,
    });
    const refused = [
      { ...minimal, typeId: 'x_item' },
      { ...minimal, columns: [] },
      { ...minimal, columns: [{ field: TITLE }, { field: TITLE }] },
      { ...minimal, columns: [{ field: QTY, total: 'max' }] },
      { ...minimal, pageSize: 201 },
      { ...minimal, sort: [{ field: QTY, dir: 'up' }] },
      { ...minimal, filter: { v: 1, root: { op: 'eq', left: { field: QTY } } } },
      { ...minimal, filter: 'quantity > 2' },
    ];
    for (const s of refused) expect(listBlock.settings.safeParse(s).success).toBe(false);
    expect(listBlock.settings.safeParse({ ...minimal, filter: pageItem }).success).toBe(true);
  });

  it('takes an optional text of the create button as a language map', () => {
    const named = { ...minimal, createLabel: { en: 'New quote' } };
    expect(listBlock.settings.parse(named).createLabel).toEqual({ en: 'New quote' });
    expect(listBlock.settings.parse(minimal)).not.toHaveProperty('createLabel');
    expect(listBlock.settings.safeParse({ ...minimal, createLabel: 'New quote' }).success).toBe(
      false,
    );
    expect(listBlock.version).toBe(2);
  });

  it('labels every setting for the generated form', () => {
    const schema = settingsJsonSchema(listBlock) as {
      properties: Record<string, Record<string, unknown>>;
    };
    for (const [key, prop] of Object.entries(schema.properties)) {
      expect(prop['x-label'], key).toBe(`records:list.settings.${key}`);
      expect(typeof prop.title, key).toBe('string');
    }
    expect(schema.properties.typeId?.['x-widget']).toBe('recordType');
    expect(schema.properties.filter?.['x-widget']).toBe('expression');
  });

  it('migrates a stored version 1 node by validating it', () => {
    const node = { id: TITLE, type: 'list', v: 1, settings: minimal };
    expect(migrateNode(listBlock, node).settings.pageSize).toBe(25);
  });

  it('is of version 2 and opens a full version 1 node with its settings as they are (QU05.40)', () => {
    expect(listBlock.version).toBe(2);
    const settings = {
      typeId: TYPE,
      columns: [{ field: TITLE, total: 'count' }, { field: QTY }],
      filter: pageItem,
      sort: [{ field: QTY, dir: 'desc' }],
      pageSize: 10,
      userFilter: false,
    };
    const node = (v: number) => ({ id: TITLE, type: 'list', v, settings }) as unknown as BlockNode;
    const opened = migrateNode(listBlock, node(1));
    expect(opened.settings).toEqual(settings);
    expect(opened.v).toBe(2);
    expect(() => migrateNode(listBlock, node(3))).toThrow();
  });

  it('takes a saved view in place of columns, and refuses a list with neither (QU05.40)', () => {
    const ok = (s: unknown) => listBlock.settings.safeParse(s).success;
    expect(ok({ typeId: TYPE, viewId: STATUS })).toBe(true);
    expect(ok({ typeId: TYPE, viewId: STATUS, columns: [] })).toBe(true);
    expect(ok({ ...minimal, viewId: STATUS })).toBe(true);
    expect(ok({ typeId: TYPE })).toBe(false);
    expect(ok({ ...minimal, viewId: 'open_items' })).toBe(false);
    expect(ok({ ...minimal, viewId: '' })).toBe(false);
    const issues = listBlock.settings.safeParse({ typeId: TYPE, columns: [] }).error?.issues;
    expect(issues?.map((i) => i.path)).toEqual([['columns']]);
  });

  it('names for the settings form what a view supplies, with the view as the last setting', () => {
    const { properties } = settingsJsonSchema(listBlock) as {
      properties: Record<string, Record<string, unknown>>;
    };
    const from = Object.entries(properties).flatMap(([key, prop]) =>
      prop['x-from-view'] === undefined ? [] : [[key, prop['x-from-view']]],
    );
    expect(from).toEqual([
      ['columns', 'columns'],
      ['sort', 'sort'],
    ]);
    expect(Object.keys(properties).at(-1)).toBe('viewId');
    expect(properties.viewId?.['x-widget']).toBe('view');
  });

  it('declares the page it reads and the totals, with the page state bound', () => {
    const settings = listBlock.settings.parse({
      typeId: TYPE,
      columns: [{ field: TITLE, total: 'count' }, { field: QTY, total: 'sum' }, { field: STATUS }],
      filter: pageItem,
      sort: [{ field: QTY, dir: 'desc' }],
      pageSize: 10,
    });
    const id = '0190a2c4-0000-7000-8000-000000000007';
    const needs = listBlock.data?.(settings, { ...scope, page: { item: id } }) ?? [];
    const bound = {
      v: 1,
      root: {
        op: 'or',
        args: [
          { op: 'empty', arg: { value: id } },
          { op: 'eq', left: { field: 'id' }, right: { value: id } },
        ],
      },
    };
    expect(needs).toEqual([
      {
        source: 'records',
        kind: 'list',
        typeId: TYPE,
        filter: bound,
        sort: [{ field: QTY, dir: 'desc' }],
        limit: 10,
      },
      {
        source: 'records',
        kind: 'totals',
        typeId: TYPE,
        filter: bound,
        measures: [{ fn: 'count' }, { fn: 'sum', field: QTY }],
      },
    ]);
    const plain = listBlock.data?.(listBlock.settings.parse(minimal), scope) ?? [];
    expect(plain).toEqual([{ source: 'records', kind: 'list', typeId: TYPE, sort: [], limit: 25 }]);
  });
});

describe('list block queries', () => {
  it('binds page and variable values and leaves missing ones as variables', () => {
    expect(bindScope(pageItem, scope)).toEqual(pageItem);
    const bound = bindScope(pageItem, { ...scope, page: { item: 'abc' } });
    expect(bound?.root).toEqual({
      op: 'or',
      args: [
        { op: 'empty', arg: { value: 'abc' } },
        { op: 'eq', left: { field: 'id' }, right: { value: 'abc' } },
      ],
    });
    const withVars = parseExpr({
      v: 1,
      root: { op: 'in', left: { field: QTY }, right: [{ var: 'vars.n' }, { value: 3 }] },
    });
    expect(bindScope(withVars, { ...scope, vars: { n: 2 } })?.root).toEqual({
      op: 'in',
      left: { field: QTY },
      right: [{ value: 2 }, { value: 3 }],
    });
    expect(bindScope(undefined, scope)).toBeUndefined();
  });

  it('joins the block filter and the user filter with one flat and', () => {
    const a = {
      v: 1 as const,
      root: { op: 'gt' as const, left: { field: QTY }, right: { value: 1 } },
    };
    const b = {
      v: 1 as const,
      root: { op: 'lt' as const, left: { field: QTY }, right: { value: 9 } },
    };
    expect(andExpr(a, undefined)).toBe(a);
    expect(andExpr(undefined, b)).toBe(b);
    const both = andExpr(andExpr(a, b), a);
    expect(both).toEqual({ v: 1, root: { op: 'and', args: [a.root, b.root, a.root] } });
    expect(() => parseExpr(both)).not.toThrow();
  });

  it('sorts ascending first and then flips the direction', () => {
    expect(nextSort([], QTY)).toEqual({ field: QTY, dir: 'asc' });
    expect(nextSort([{ field: QTY, dir: 'asc' }], QTY)).toEqual({ field: QTY, dir: 'desc' });
    expect(nextSort([{ field: QTY, dir: 'desc' }], QTY)).toEqual({ field: QTY, dir: 'asc' });
    expect(nextSort([{ field: QTY, dir: 'desc' }], TITLE)).toEqual({ field: TITLE, dir: 'asc' });
  });

  it('keeps of a stored sort only the fields the type has, in their order', () => {
    const type = itemType();
    expect(
      knownSort(type, [
        { field: 'created_at', dir: 'desc' },
        { field: QTY, dir: 'asc' },
        { field: SECRET, dir: 'asc' },
        { field: 'createdAt', dir: 'desc' },
      ]),
    ).toEqual([
      { field: QTY, dir: 'asc' },
      { field: 'createdAt', dir: 'desc' },
    ]);
    expect(knownSort(type, [])).toEqual([]);
  });

  it('offers no sort and no filter on a field only the draft has (a preview)', () => {
    const type = itemType();
    const fields = type.fields.map((f) =>
      f.id === QTY ? { ...f, readonly: true, unpublished: true as const } : f,
    );
    const drawn = { ...type, fields };
    const quantity = fieldOf(drawn, QTY);
    expect(quantity).toBeDefined();
    expect(quantity && isSortable(quantity)).toBe(false);
    expect(knownSort(drawn, [{ field: QTY, dir: 'asc' }])).toEqual([]);
    expect(filterableFields(drawn).map((f) => f.ref)).toEqual(
      filterableFields(type)
        .map((f) => f.ref)
        .filter((ref) => ref !== QTY),
    );
  });

  it('totals only what the store can total and skips hidden fields', () => {
    const type = itemType();
    const cols = [
      { field: TITLE, total: 'sum' as const },
      { field: QTY, total: 'avg' as const },
      { field: PRICE, total: 'sum' as const },
      { field: STATUS, total: 'count' as const },
      { field: TITLE },
    ].map((column) => ({ column, field: fieldOf(type, column.field) }));
    const totals = totalsQuery(TYPE, undefined, cols);
    expect(totals?.query.measures).toEqual([
      { fn: 'avg', field: QTY },
      { fn: 'sum', field: PRICE },
      { fn: 'count' },
    ]);
    expect([...(totals?.index ?? [])]).toEqual([
      [QTY, 0],
      [PRICE, 1],
      [STATUS, 2],
    ]);
    expect(totalsQuery(TYPE, undefined, [{ column: { field: TITLE } }])).toBeUndefined();
    expect(fieldOf(type, '0190a2c4-0000-7000-8000-000000000015')).toBeUndefined();
    expect(fieldOf(type, 'createdAt')?.field.type).toBe('dateTime');
  });

  it('leaves out, given the computed modes, what the store cannot sort, filter or total by', () => {
    const base = itemType();
    const computed = (id: string) =>
      base.fields.map((f) => (f.id === id ? { ...f, computed: { formula: '1' } } : f));
    const type = { ...base, fields: computed(QTY) };
    const quantity = fieldOf(type, QTY);
    if (!quantity) throw new Error('no quantity');
    const column = { field: QTY, total: 'sum' as const };
    const count = { field: QTY, total: 'count' as const };
    const stored = [{ field: QTY, dir: 'asc' as const }];
    const refs = (fields: { ref: string }[]) => fields.map((f) => f.ref);
    // Without modes, as before.
    expect(isSortable(quantity)).toBe(true);
    expect(knownSort(type, stored)).toEqual(stored);
    expect(refs(filterableFields(type))).toContain(QTY);
    expect(measureOf(column, quantity)).toEqual({ fn: 'sum', field: QTY });
    for (const modes of [{ [QTY]: 'save' as const }, { [QTY]: 'job' as const }]) {
      expect(isSortable(quantity, modes)).toBe(true);
      expect(knownSort(type, stored, modes)).toEqual(stored);
      expect(refs(filterableFields(type, modes))).toContain(QTY);
      expect(measureOf(column, quantity, modes)).toEqual({ fn: 'sum', field: QTY });
    }
    const read = { [QTY]: 'read' as const };
    expect(isSortable(quantity, read)).toBe(false);
    expect(knownSort(type, stored, read)).toEqual([]);
    expect(refs(filterableFields(type, read))).not.toContain(QTY);
    expect(measureOf(column, quantity, read)).toBeUndefined();
    expect(measureOf(count, quantity, read)).toBeUndefined();
    expect(totalsQuery(TYPE, undefined, [{ column, field: quantity }], read)).toBeUndefined();
    // A mode not known yet: not offered, but the stored sort stays (it may be a stored field).
    expect(isSortable(quantity, {})).toBe(false);
    expect(refs(filterableFields(type, {}))).not.toContain(QTY);
    expect(measureOf(column, quantity, {})).toBeUndefined();
    expect(knownSort(type, stored, {})).toEqual(stored);
  });
});
