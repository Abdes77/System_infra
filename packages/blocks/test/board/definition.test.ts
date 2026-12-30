// The board block's definition: registered as a standard block, settings with defaults and labels
// for the generated form, the data it declares, and the pure helpers behind the drag rules.
import { describe, expect, it } from 'vitest';
import {
  createRegistry,
  defineBlock,
  migrateNode,
  registerStandardBlocks,
  settingsJsonSchema,
} from '../../src';
import { boardBlock } from '../../src/blocks/board/definition.ts';
import {
  boardColumns,
  columnDropId,
  columnField,
  dropTarget,
  NO_VALUE,
  nearestCentre,
  nextCentre,
  totalsOf,
} from '../../src/blocks/board/model.ts';
import { boardNeeds } from '../../src/blocks/board/needs.ts';
import { itemType, PRICE, QTY, row, STATUS, TITLE, TYPE } from './helpers.tsx';

const minimal = { typeId: TYPE, columnFieldId: STATUS, titleFieldId: TITLE };
const scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z' };
const parse = (s: object) => boardBlock.settings.parse(s);

describe('board block definition', () => {
  it('is a standard block of the feature core with the event cardClick', () => {
    const registry = createRegistry();
    registerStandardBlocks(registry);
    expect(registry.get('board')).toBe(boardBlock);
    expect(defineBlock(boardBlock)).toBe(boardBlock);
    expect(boardBlock.feature).toBe('core');
    expect(boardBlock.events).toEqual(['cardClick']);
  });

  it('fills defaults and refuses settings it cannot show', () => {
    expect(parse(minimal)).toEqual({ ...minimal, cardFieldIds: [], pageSize: 100 });
    const refused = [
      { ...minimal, typeId: 'x_item' },
      { ...minimal, columnFieldId: undefined },
      { ...minimal, titleFieldId: 'title' },
      { ...minimal, cardFieldIds: [QTY, PRICE, STATUS, TITLE] },
      { ...minimal, cardFieldIds: [QTY, QTY] },
      { ...minimal, pageSize: 201 },
      { ...minimal, sumFieldId: 'price' },
      { ...minimal, filter: { v: 1, root: { op: 'eq', left: { field: QTY } } } },
    ];
    for (const s of refused) expect(boardBlock.settings.safeParse(s).success).toBe(false);
    expect(boardBlock.settings.safeParse({ ...minimal, cardFieldIds: [QTY, PRICE] }).success).toBe(
      true,
    );
  });

  it('labels every setting for the generated form', () => {
    const schema = settingsJsonSchema(boardBlock) as {
      properties: Record<string, Record<string, unknown>>;
    };
    for (const [key, prop] of Object.entries(schema.properties)) {
      expect(prop['x-label'], key).toBe(`records:board.settings.${key}`);
      expect(typeof prop.title, key).toBe('string');
    }
    expect(schema.properties.typeId?.['x-widget']).toBe('recordType');
    expect(schema.properties.columnFieldId?.['x-widget']).toBe('field');
    expect(schema.properties.filter?.['x-widget']).toBe('expression');
  });

  it('QU05.40: is version 2 and opens what version 1 stored, unchanged', () => {
    expect(boardBlock.version).toBe(2);
    const settings = { ...minimal, cardFieldIds: [QTY], pageSize: 20 };
    const node = { id: TITLE, type: 'board', v: 1, settings };
    expect(migrateNode(boardBlock, node).settings).toEqual(settings);
    expect(migrateNode(boardBlock, { ...node, settings: minimal }).settings.pageSize).toBe(100);
  });

  it('declares the cards it reads and, with a money field, the sums per column', () => {
    const filter = {
      v: 1 as const,
      root: { op: 'eq' as const, left: { field: QTY }, right: { var: 'page.q' as const } },
    };
    const bound = { v: 1, root: { op: 'eq', left: { field: QTY }, right: { value: 4 } } };
    const withSum = parse({ ...minimal, filter, sumFieldId: PRICE, pageSize: 50 });
    expect(boardBlock.data?.(withSum, { ...scope, page: { q: 4 } })).toEqual([
      { source: 'records', kind: 'list', typeId: TYPE, filter: bound, limit: 50 },
      {
        source: 'records',
        kind: 'totals',
        typeId: TYPE,
        filter: bound,
        groupBy: { field: STATUS },
        measures: [{ fn: 'sum', field: PRICE }],
      },
    ]);
    expect(boardNeeds(parse(minimal), scope)).toEqual([
      { source: 'records', kind: 'list', typeId: TYPE, limit: 100 },
    ]);
  });
});

describe('board helpers', () => {
  const type = itemType();

  it('takes the columns from a single-choice field only', () => {
    expect(columnField(type, parse(minimal))?.id).toBe(STATUS);
    expect(columnField(type, parse({ ...minimal, columnFieldId: QTY }))).toBeUndefined();
    expect(columnField(type, parse({ ...minimal, columnFieldId: TYPE }))).toBeUndefined();
  });

  it('sums only a money field the user sees', () => {
    expect(totalsOf(type, parse(minimal), scope)).toBeUndefined();
    expect(totalsOf(type, parse({ ...minimal, sumFieldId: QTY }), scope)).toBeUndefined();
    expect(totalsOf(type, parse({ ...minimal, sumFieldId: PRICE }), scope)).toEqual({
      typeId: TYPE,
      groupBy: { field: STATUS },
      measures: [{ fn: 'sum', field: PRICE }],
    });
  });

  it('makes a column per option in order, and a last one for cards without a known value', () => {
    const field = columnField(type, parse(minimal));
    if (!field) throw new Error('no column field');
    const odd = { ...row(9), values: { ...row(9).values, [STATUS]: 'gone' } };
    const columns = boardColumns(field, [row(1), row(2), row(3), odd]);
    expect(columns.map((c) => [c.id, c.rows.length])).toEqual([
      ['open', 2],
      ['closed', 1],
      [NO_VALUE, 1],
    ]);
    expect(boardColumns(field, [row(1)]).map((c) => c.id)).toEqual(['open', 'closed']);
    expect(dropTarget('column:closed', field)).toBe('closed');
    expect(dropTarget('column:gone', field)).toBeUndefined();
    expect(dropTarget('card', field)).toBeUndefined();
    expect(dropTarget(undefined, field)).toBeUndefined();
  });

  it('a drop on a column whose option id has dots gives the whole id', () => {
    const field = columnField(type, parse(minimal));
    if (!field) throw new Error('no column field');
    const options = ['a', 'a.b', 'a.c'].map((id) => ({ id, label: { en: id } }));
    const dotted = { ...field, options };
    for (const { id } of options) expect(dropTarget(columnDropId(id), dotted)).toBe(id);
    expect(dropTarget(columnDropId('a.d'), dotted)).toBeUndefined();
    const card = { ...row(1), values: { ...row(1).values, [STATUS]: 'a.c' } };
    expect(boardColumns(dotted, [card]).map((c) => [c.id, c.rows.length])).toEqual([
      ['a', 0],
      ['a.b', 0],
      ['a.c', 1],
    ]);
  });

  it('sends an arrow key to the next column centre on that side', () => {
    const centres = [500, 100, 300];
    expect(nearestCentre(centres, 280)).toBe(2);
    expect(nearestCentre([], 0)).toBe(-1);
    expect(nextCentre(centres, 110, 1)).toBe(300);
    expect(nextCentre(centres, 310, 1)).toBe(500);
    expect(nextCentre(centres, 500, 1)).toBeUndefined();
    expect(nextCentre(centres, 300, -1)).toBe(100);
    expect(nextCentre(centres, 100, -1)).toBeUndefined();
    expect(nextCentre([], 0, 1)).toBeUndefined();
  });
});
