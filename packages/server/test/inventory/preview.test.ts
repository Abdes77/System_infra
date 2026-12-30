// The preview of a stock move (`src/inventory/preview.ts`, docs/design/part-16.md 4.3 and 4.4) and
// the stock types it starts from (`context.ts`): the effect of each kind on quantity and value,
// every issue with its path and code, a rate of the entity's own type, more lines than a move may
// have, a posted move, and what a caller learns when a balance, a cost, a product or the move
// itself is hidden from them or not theirs to read. One workspace for the file; each case has
// products and drafts of its own, so no balance is shared between cases.
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { listOrgUnits, saveOrgUnit } from '@erp/permissions/server';
import { TYPED_TABLES } from '@erp/records/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  fallbackRateOf,
  fields,
  type InventoryCtx,
  InventoryNotFound,
  inventoryTypes,
  rateAsStored,
  STOCK_COLUMNS,
  STOCK_TABLES,
  type StockTypeName,
  sightOf,
} from '../../src/inventory/context.ts';
import { MOVE_LINES_MAX, type MovePreview, previewMove } from '../../src/inventory/preview.ts';
import { saveWarehouse, warehouseSettings } from '../../src/inventory/warehouses.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import { setRate } from '../../src/money/manual-rates.ts';
import {
  addBalance,
  addDraft,
  addEntity,
  addProduct,
  addWarehouse,
  DAY,
  type Draft,
  type InventoryWorkspace,
  inventoryWorkspace,
  plantPosted,
  type ReaderLimits,
  readerCtx,
  systemCtx,
} from './support.ts';

let w: InventoryWorkspace;
beforeAll(async () => {
  w = await inventoryWorkspace();
}, 180_000);

const eur = (amount: number) => ({ amount, currency: 'EUR' });
/** A line's unit cost, as its columns. */
const cost = (amount: number, currency = 'EUR'): JsonObject => ({
  unit_cost: amount,
  unit_cost_currency: currency,
});
const preview = (draft: Draft, ctx: InventoryCtx = systemCtx(w)): Promise<MovePreview> =>
  previewMove(ctx, draft.id);
/** What a person limited like this is answered. */
const seenBy = (draft: Draft, limits: ReaderLimits): Promise<MovePreview> =>
  preview(draft, readerCtx(w, limits));

/** A new product with 10 pieces worth 125.00 in `warehouse` (`north` without one). */
async function stocked(standardCost?: number, warehouse = w.north): Promise<string> {
  const product = await addProduct(w, standardCost === undefined ? {} : { standardCost });
  const of = { warehouse, product, entity: w.main };
  await addBalance(w, of, { onHand: '10', value: 12_500, rate: 1250 });
  return product;
}

/** The figures of a line without its id. */
const figures = (answer: MovePreview) => answer.lines.map(({ id: _id, ...line }) => line);
const line = (
  delta: string,
  onHand: string | null,
  after: string | null,
  value: number | null,
  issue: string | null = null,
) => ({ delta, onHand, after, value: value === null ? null : eur(value), issue });

describe('the stock types of a schema', () => {
  it('are found by their tables, and every registered column has its field', () => {
    const { types, f } = w;
    for (const name of Object.keys(STOCK_TABLES) as StockTypeName[]) {
      expect(types[name].table).toBe(STOCK_TABLES[name]);
      const registered = Object.keys(
        TYPED_TABLES.find((t) => t.table === STOCK_TABLES[name])?.columns ?? {},
      );
      expect([...STOCK_COLUMNS[name]].sort(), name).toEqual(registered.sort());
      for (const [column, id] of Object.entries(f[name])) {
        expect(types[name].fields.find((x) => x.id === id)?.column, `${name} ${column}`).toBe(
          column,
        );
      }
    }
    expect(types.product.key).toBe('product');
    expect(types.productKind?.key).toBe('kind');
    expect(types.productCost?.key).toBe('standard_cost');
  });

  it('take the field that maps a column, whatever its id and key', () => {
    const own = newId();
    const types = w.schema.types.map((type) =>
      type.table === STOCK_TABLES.line
        ? {
            ...type,
            fields: type.fields.map((x) =>
              x.column === 'quantity' ? { ...x, id: own, key: 'x_pieces' } : x,
            ),
          }
        : type,
    );
    const found = inventoryTypes({ types });
    if (!found) throw new Error('the types are there');
    expect(fields(found).line.quantity).toBe(own);
    expect(fields(found).line.unit_cost).toBe(w.f.line.unit_cost);
  });

  it('are null when one of them, or the type of the products, is missing', () => {
    for (const table of Object.values(STOCK_TABLES)) {
      const types = w.schema.types.filter((type) => type.table !== table);
      expect(inventoryTypes({ types }), table).toBeNull();
    }
    const types = w.schema.types.filter((type) => type.id !== w.types.product.id);
    expect(inventoryTypes({ types })).toBeNull();
    expect(inventoryTypes({ types: [] })).toBeNull();
  });

  it('do not need a product with a kind or a standard cost', async () => {
    const plain = w.schema.types.map((type) =>
      type.id === w.types.product.id
        ? { ...type, fields: type.fields.filter((x) => x.key === 'name') }
        : type,
    );
    const types = inventoryTypes({ types: plain });
    expect(types).toMatchObject({ productKind: null, productCost: null });
    if (!types) throw new Error('the types are there');
    const row = { values: {} } as Parameters<typeof fallbackRateOf>[1];
    expect(fallbackRateOf(types, row, 'EUR')).toBeNull();
  });

  it('a person without the policy of their store is a programming error', () => {
    const { schema, actor } = w;
    expect(() => sightOf({ schema, actor, person: true })).toThrow(/policy/);
    expect(sightOf({ schema, actor, person: false }).sees(w.types.move, w.f.move.kind)).toBe(true);
  });
});

describe('a rate as the move gives it back', () => {
  it.each([
    ['0.5', '0.5'],
    ['10.50', '10.5'],
    // As a number it is written 1e-7.
    ['0.0000001', '0.0000001'],
    ['0.123456789012', '0.123456789012'],
  ])('%s is %s', (rate, stored) => {
    expect(rateAsStored(rate)).toBe(stored);
  });
});

describe('what each kind does', () => {
  it('a receipt adds its lines at their cost, each on what the ones before it left', async () => {
    const product = await addProduct(w);
    const draft = await addDraft(w, {}, [
      { product_id: product, quantity: '2', ...cost(1250) },
      { product_id: product, quantity: '1.5', ...cost(333) },
    ]);
    const answer = await preview(draft);
    // 1.5 pieces at 3.33 are 4.995, rounded away from zero.
    expect(figures(answer)).toEqual([line('2', '0', '2', 2500), line('1.5', '2', '3.5', 500)]);
    expect(answer.lines.map((x) => x.id)).toEqual(draft.lines);
    expect(answer.totalValue).toEqual(eur(3000));
    expect(answer.issues).toEqual([]);
  });

  it('the lines go by position, those without one last', async () => {
    const product = await addProduct(w);
    const at = (position: number | null, quantity: string) => ({
      ...{ product_id: product, position, quantity },
      ...cost(100),
    });
    const draft = await addDraft(w, {}, [at(null, '4'), at(2, '2'), at(1, '1')]);
    expect(figures(await preview(draft))).toEqual([
      line('1', '0', '1', 100),
      line('2', '1', '3', 200),
      line('4', '3', '7', 400),
    ]);
  });

  it('an issue takes out at the average cost', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [
      { product_id: product, quantity: '4' },
      { product_id: product, quantity: '2' },
    ]);
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([line('-4', '10', '6', -5000), line('-2', '6', '4', -2500)]);
    expect(answer).toMatchObject({ totalValue: eur(-7500), issues: [] });
  });

  it('a transfer shows what leaves the source and changes no value as a whole', async () => {
    const product = await stocked();
    const header = { kind: 'transfer', to_warehouse_id: w.south };
    const draft = await addDraft(w, header, [{ product_id: product, quantity: '4' }]);
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([line('-4', '10', '6', -5000)]);
    expect(answer).toMatchObject({ totalValue: eur(0), issues: [] });
  });

  it('an adjustment goes both ways, at its own cost, the average or the standard cost', async () => {
    const [product, unused] = [await stocked(), await addProduct(w, { standardCost: 500 })];
    const draft = await addDraft(w, { kind: 'adjustment' }, [
      { product_id: product, quantity: '3', ...cost(1000) },
      { product_id: product, quantity: '-2' },
      { product_id: unused, quantity: '2' },
    ]);
    const answer = await preview(draft);
    // 13 pieces are worth 155.00 after the first line, so 2 of them 23.85.
    expect(figures(answer)).toEqual([
      line('3', '10', '13', 3000),
      line('-2', '13', '11', -2385),
      line('2', '0', '2', 1000),
    ]);
    expect(answer).toMatchObject({ totalValue: eur(1615), issues: [] });
  });

  it('a count shows the difference to what is on hand', async () => {
    const [less, same] = [await stocked(), await stocked()];
    const draft = await addDraft(w, { kind: 'count' }, [
      { product_id: less, counted_quantity: '8' },
      { product_id: same, counted_quantity: '10' },
    ]);
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([line('-2', '10', '8', -2500), line('0', '10', '10', 0)]);
    expect(answer).toMatchObject({ totalValue: eur(-2500), issues: [] });
  });

  it('a warehouse that allows it goes below zero, at the last known cost', async () => {
    const warehouse = await addWarehouse(w, w.main.id, true);
    const product = await stocked(undefined, warehouse);
    const header = { kind: 'issue', warehouse_id: warehouse };
    const draft = await addDraft(w, header, [{ product_id: product, quantity: '12' }]);
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([line('-12', '10', '-2', -15_000)]);
    expect(answer.issues).toEqual([]);
  });
});

describe('what stands in the way', () => {
  type Case = [
    code: string,
    field: string,
    kind: string,
    of: () => JsonObject | Promise<JsonObject>,
  ];
  const goods = async (over: JsonObject): Promise<JsonObject> => ({ product_id: w.goods, ...over });
  const cases: Case[] = [
    ['quantity_required', 'quantity', 'issue', () => goods({})],
    ['quantity_positive', 'quantity', 'receipt', () => goods({ quantity: '0', ...cost(1) })],
    ['quantity_nonzero', 'quantity', 'adjustment', () => goods({ quantity: '0' })],
    ['counted_required', 'counted_quantity', 'count', () => goods({ quantity: '1' })],
    ['insufficient_stock', 'quantity', 'issue', () => goods({ quantity: '1' })],
    ['cost_required', 'unit_cost', 'receipt', () => goods({ quantity: '1' })],
    ['no_cost', 'unit_cost', 'adjustment', () => goods({ quantity: '1' })],
    ['no_cost', 'unit_cost', 'count', () => goods({ counted_quantity: '1' })],
    ['currency_mix', 'unit_cost', 'receipt', () => goods({ quantity: '1', ...cost(100, 'SEK') })],
    ['out_of_range', 'unit_cost', 'receipt', () => goods({ quantity: '1', ...cost(-1) })],
    [
      'out_of_range',
      'quantity',
      'receipt',
      () => goods({ quantity: '999999999', ...cost(9_000_000_000_000) }),
    ],
    [
      'not_stock_item',
      'product',
      'receipt',
      async () => ({ product_id: w.service, quantity: '1', ...cost(1) }),
    ],
    [
      'unknown_product',
      'product',
      'receipt',
      async () => ({ product_id: newId(), quantity: '1', ...cost(1) }),
    ],
    ['unknown_product', 'product', 'issue', async () => ({ quantity: '1' })],
  ];

  it.each(cases)('%s at the %s of a line (%s)', async (code, field, kind, of) => {
    const draft = await addDraft(w, { kind }, [await of()]);
    const answer = await preview(draft);
    expect(answer.issues).toEqual([{ path: `lines.${draft.lines[0]}.${field}`, code }]);
    expect(answer.lines).toHaveLength(1);
    // The line changes nothing; what is on hand is told all the same.
    expect(answer.lines[0]).toMatchObject({ delta: '0', after: null, value: null, issue: code });
  });

  it('a line with an issue changes nothing for the lines after it', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [
      { product_id: product, quantity: '11' },
      { product_id: product, quantity: '10' },
      { product_id: product, quantity: '1' },
    ]);
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([
      line('0', '10', null, null, 'insufficient_stock'),
      line('-10', '10', '0', -12_500),
      line('0', '0', null, null, 'insufficient_stock'),
    ]);
    expect(answer.issues.map((x) => x.path)).toEqual([
      `lines.${draft.lines[0]}.quantity`,
      `lines.${draft.lines[2]}.quantity`,
    ]);
  });

  it('a draft without lines has the issue no_lines', async () => {
    expect(await preview(await addDraft(w, {}, []))).toEqual({
      lines: [],
      totalValue: null,
      issues: [{ path: 'lines', code: 'no_lines' }],
    });
  });

  it('the header has its issues first, and the lines are planned all the same', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue', move_date: null }, [
      { product_id: product, quantity: '4' },
      { product_id: product, quantity: '7' },
    ]);
    const answer = await preview(draft);
    expect(answer.issues).toEqual([
      { path: 'move_date', code: 'move_date_required' },
      { path: `lines.${draft.lines[1]}.quantity`, code: 'insufficient_stock' },
    ]);
    expect(answer.lines[0]).toMatchObject(line('-4', '10', '6', -5000));
  });

  it('a warehouse that is missing, not set up, archived or no warehouse is not_warehouse', async () => {
    const product = await addProduct(w);
    const gone = await addWarehouse(w, w.main.id);
    await archiveUnit(gone);
    for (const warehouse_id of [null, await addWarehouse(w, null), gone, newId()]) {
      const draft = await addDraft(w, { warehouse_id }, [
        { product_id: product, quantity: '1', ...cost(100) },
      ]);
      const answer = await preview(draft);
      expect(answer.issues, String(warehouse_id)).toEqual([
        { path: 'warehouse', code: 'not_warehouse' },
      ]);
      expect(answer.lines[0]?.delta).toBe('1');
    }
  });

  it('of a warehouse that is not set up the stock is no issue beside it', async () => {
    const header = { kind: 'issue', warehouse_id: await addWarehouse(w, null) };
    const draft = await addDraft(w, header, [{ product_id: w.goods, quantity: '1' }]);
    const codes = (await preview(draft)).issues.map((x) => x.code);
    expect(codes).toContain('not_warehouse');
    expect(codes).not.toContain('insufficient_stock');
  });

  it('a warehouse of an archived entity is archived_entity', async () => {
    const entity = await addEntity(w);
    const warehouse_id = await addWarehouse(w, entity.id);
    await setEntityArchived(w.money, { id: entity.id, archived: true });
    const draft = await addDraft(w, { warehouse_id }, [
      { product_id: w.goods, quantity: '1', ...cost(100) },
    ]);
    expect((await preview(draft)).issues).toEqual([{ path: 'warehouse', code: 'archived_entity' }]);
  });

  it('a transfer needs another warehouse of the same entity', async () => {
    const product = await stocked();
    const bare = await addWarehouse(w, null);
    for (const [to, code] of [
      [null, 'to_warehouse_required'],
      [w.north, 'same_warehouse'],
      [bare, 'not_warehouse'],
      [w.west, 'entity_mismatch'],
    ] as const) {
      const draft = await addDraft(w, { kind: 'transfer', to_warehouse_id: to }, [
        { product_id: product, quantity: '4' },
        { product_id: product, quantity: '7' },
      ]);
      const answer = await preview(draft);
      // The source is judged all the same; the total of half a transfer is not told.
      expect(answer.issues, code).toEqual([
        { path: 'to_warehouse', code },
        { path: `lines.${draft.lines[1]}.quantity`, code: 'insufficient_stock' },
      ]);
      expect(answer.totalValue, code).toBeNull();
    }
  });
});

/** Archives an org unit of the workspace. */
async function archiveUnit(id: string): Promise<void> {
  const unit = (await listOrgUnits(w.ws.db)).find((x) => x.id === id);
  if (!unit) throw new Error(`no unit ${id}`);
  await saveOrgUnit(w.ws.db, w.actor, { ...unit, archived: true });
}

describe('a receipt in another currency', () => {
  it('is converted with the rate of the type its entity uses, as a whole line', async () => {
    const entity = await addEntity(w, { rateType: 'average' });
    const warehouse_id = await addWarehouse(w, entity.id);
    const of = { base: 'USD', quote: 'EUR', day: DAY };
    await setRate(w.money, { ...of, rate: '0.9' });
    await setRate(w.money, { ...of, rateType: 'average', rate: '0.5' });
    const draft = await addDraft(w, { warehouse_id, currency: 'USD' }, [
      { product_id: w.goods, quantity: '2', ...cost(1250, 'USD') },
    ]);
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([line('2', '0', '2', 1250)]);
    expect(answer).toMatchObject({ totalValue: eur(1250), issues: [] });
  });

  it('is converted with the rate as the move will hold it, a number', async () => {
    const entity = await addEntity(w, { rateType: 'stored' });
    const warehouse_id = await addWarehouse(w, entity.id);
    // A number keeps 123456.123456789 of it, which gives one cent less.
    const rate = '123456.123456789012';
    await setRate(w.money, { base: 'USD', quote: 'EUR', day: DAY, rateType: 'stored', rate });
    const draft = await addDraft(w, { warehouse_id, currency: 'USD' }, [
      { product_id: w.goods, quantity: '1', ...cost(60_000_000_000, 'USD') },
    ]);
    expect((await preview(draft)).totalValue).toEqual(eur(7_407_367_407_407_340));
  });

  it('without a rate has the issue no_rate, no value, and its lines are checked', async () => {
    // Only a manual rate can be of this type, and there is none.
    const entity = await addEntity(w, { rateType: 'planned' });
    const warehouse_id = await addWarehouse(w, entity.id);
    const draft = await addDraft(w, { warehouse_id, currency: 'NOK' }, [
      { product_id: w.goods, quantity: '2', ...cost(1250, 'NOK') },
      { product_id: w.goods, quantity: '1', ...cost(1250) },
      { product_id: w.goods, quantity: '1' },
    ]);
    const answer = await preview(draft);
    expect(answer.issues).toEqual([
      { path: 'currency', code: 'no_rate' },
      { path: `lines.${draft.lines[1]}.unit_cost`, code: 'currency_mix' },
      { path: `lines.${draft.lines[2]}.unit_cost`, code: 'cost_required' },
    ]);
    expect(figures(answer)[0]).toEqual(line('2', '0', '2', null));
    expect(answer.totalValue).toBeNull();
  });
});

describe('the size of a move', () => {
  const many = async (count: number) => {
    const product = await addProduct(w);
    const row = { product_id: product, quantity: '1', ...cost(100) };
    return addDraft(
      w,
      {},
      Array.from({ length: count }, () => row),
    );
  };

  it('1,000 lines are previewed', async () => {
    const answer = await preview(await many(MOVE_LINES_MAX));
    expect(MOVE_LINES_MAX).toBe(1000);
    expect(answer.lines).toHaveLength(1000);
    expect(answer.lines.at(-1)).toMatchObject({ onHand: '999', after: '1000' });
    expect(answer).toMatchObject({ totalValue: eur(100_000), issues: [] });
  }, 60_000);

  it('a transfer of 250 products finds each product and both its balances', async () => {
    const { main, north, south } = w;
    const products = [];
    for (let i = 0; i < 250; i++) {
      const product = await addProduct(w);
      await addBalance(w, { warehouse: north, product, entity: main }, { onHand: `${i + 1}` });
      await addBalance(w, { warehouse: south, product, entity: main }, { onHand: '7' });
      products.push(product);
    }
    const header = { kind: 'transfer', to_warehouse_id: south };
    const rows = products.map((product_id) => ({ product_id, quantity: '1' }));
    const answer = await preview(await addDraft(w, header, rows));
    expect(answer).toMatchObject({ totalValue: eur(0), issues: [] });
    expect(answer.lines.map((x) => x.onHand)).toEqual(products.map((_, i) => `${i + 1}`));
  }, 60_000);

  it('1,001 lines are the one issue too_many', async () => {
    expect(await preview(await many(MOVE_LINES_MAX + 1))).toEqual({
      lines: [],
      totalValue: null,
      issues: [{ path: 'lines', code: 'too_many' }],
    });
  }, 60_000);
});

describe('a posted move', () => {
  it('answers what was stored, whatever is on hand now, and no issue', async () => {
    const product = await addProduct(w);
    const draft = await addDraft(w, { kind: 'issue' }, [
      { product_id: product, quantity: '4' },
      { product_id: product, quantity: '1.25' },
    ]);
    const lines = [
      { delta: '-4', value: -5000 },
      { delta: '-1.25', value: -1563 },
    ];
    await plantPosted(w, draft, { lines, total: -6563 });
    const answer = await preview(draft);
    expect(figures(answer)).toEqual([
      line('-4', null, null, -5000),
      line('-1.25', null, null, -1563),
    ]);
    expect(answer).toMatchObject({ totalValue: eur(-6563), issues: [] });
  });

  it('a count has what was on hand too', async () => {
    const product = await addProduct(w);
    const draft = await addDraft(w, { kind: 'count' }, [
      { product_id: product, counted_quantity: '8' },
    ]);
    const lines = [{ delta: '-2', value: -2500, expected: '10' }];
    await plantPosted(w, draft, { lines, total: -2500 });
    expect(figures(await preview(draft))).toEqual([line('-2', '10', '8', -2500)]);
  });

  it('shows a person no value that is hidden from them', async () => {
    const product = await addProduct(w);
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '4' }]);
    await plantPosted(w, draft, { lines: [{ delta: '-4', value: -5000 }], total: -5000 });
    const { f } = w;
    const answer = await seenBy(draft, {
      line: { hidden: [f.line.value] },
      move: { hidden: [f.move.total_value] },
    });
    expect(figures(answer)).toEqual([line('-4', null, null, null)]);
    expect(answer.totalValue).toBeNull();
    // As in a draft: the value of the lines hides the total, which hides nothing of the lines.
    const value = await seenBy(draft, { line: { hidden: [f.line.value] } });
    expect(value).toEqual(answer);
    const total = await seenBy(draft, { move: { hidden: [f.move.total_value] } });
    expect(figures(total)).toEqual([line('-4', null, null, -5000)]);
    expect(total.totalValue).toBeNull();
  });
});

describe('what a person may not see', () => {
  it('one who may read all of it gets the answer of the system', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [
      { product_id: product, quantity: '4' },
      { product_id: product, quantity: '7' },
    ]);
    expect(await seenBy(draft, {})).toEqual(await preview(draft));
  });

  it('a balance type they may not read, or a hidden quantity: no figure and no stock check', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '11' }]);
    expect((await preview(draft)).issues).toHaveLength(1);
    for (const balance of [{ read: false as const }, { hidden: [w.f.balance.on_hand] }]) {
      const answer = await seenBy(draft, { balance });
      expect(figures(answer)).toEqual([line('-11', null, null, null)]);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
    }
  });

  it('a count against a hidden quantity does not tell the difference', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'count' }, [
      { product_id: product, counted_quantity: '8' },
    ]);
    const answer = await seenBy(draft, { balance: { hidden: [w.f.balance.on_hand] } });
    expect(figures(answer)).toEqual([line('0', null, null, null)]);
    expect(answer).toMatchObject({ totalValue: null, issues: [] });
  });

  it('a balance of a warehouse that is not theirs is not told, nor whether there is one', async () => {
    const { f, north, south } = w;
    const [here, elsewhere, nowhere] = [
      await stocked(),
      await stocked(undefined, south),
      await addProduct(w),
    ];
    // They read the balances of `north` only, as a rule on their own unit is resolved.
    const read = {
      allow: true,
      when: {
        v: 1 as const,
        root: {
          op: 'in' as const,
          left: { field: f.balance.warehouse_id },
          right: [{ value: north }],
        },
      },
    };
    const from = (warehouse_id: string, product_id: string) =>
      addDraft(w, { kind: 'issue', warehouse_id }, [{ product_id, quantity: '11' }]);
    const issues = async (draft: Draft) =>
      (await seenBy(draft, { balance: { read } })).issues.map((x) => x.code);

    expect(await issues(await from(north, here))).toEqual(['insufficient_stock']);
    // Theirs, and there is none: nothing is on hand.
    expect(await issues(await from(north, nowhere))).toEqual(['insufficient_stock']);
    // Not theirs: one that is there and one that is not have the same answer.
    const [there, missing] = [await from(south, elsewhere), await from(south, nowhere)];
    for (const draft of [there, missing]) {
      const answer = await seenBy(draft, { balance: { read } });
      expect(figures(answer)).toEqual([line('-11', null, null, null)]);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
    }
  });

  it('a rule that names another field of a balance tells no empty one', async () => {
    const { f, north } = w;
    const read = {
      allow: true,
      when: {
        v: 1 as const,
        root: {
          op: 'eq' as const,
          left: { field: f.balance.below_minimum },
          right: { value: true },
        },
      },
    };
    const [hidden, nowhere] = [await stocked(), await addProduct(w)];
    const answers = [];
    for (const product_id of [hidden, nowhere]) {
      const draft = await addDraft(w, { kind: 'issue', warehouse_id: north }, [
        { product_id, quantity: '11' },
      ]);
      const answer = await seenBy(draft, { balance: { read } });
      answers.push({ ...answer, lines: figures(answer) });
    }
    expect(answers[0]).toEqual({
      lines: [line('-11', null, null, null)],
      totalValue: null,
      issues: [],
    });
    expect(answers[1]).toEqual(answers[0]);
  });

  it('nor does a rule that holds for a balance without that field', async () => {
    // It hides the balance of 10 pieces, and would hold for one that has no quantity.
    const root = {
      op: 'ne' as const,
      left: { field: w.f.balance.on_hand },
      right: { value: 10 },
    };
    const read = { allow: true, when: { v: 1 as const, root } };
    for (const product_id of [await stocked(), await addProduct(w)]) {
      const draft = await addDraft(w, { kind: 'issue' }, [{ product_id, quantity: '11' }]);
      const answer = await seenBy(draft, { balance: { read } });
      expect(figures(answer)).toEqual([line('-11', null, null, null)]);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
    }
  });

  it('a balance whose warehouse or product is hidden is not told', async () => {
    const { warehouse_id, product_id } = w.f.balance;
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '11' }]);
    for (const hidden of [warehouse_id, product_id]) {
      const answer = await seenBy(draft, { balance: { hidden: [hidden] } });
      expect(figures(answer)).toEqual([line('-11', null, null, null)]);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
    }
  });

  it('a transfer into a warehouse that is not theirs shows the source and no total', async () => {
    const { f, north, south } = w;
    const product = await stocked();
    const when = {
      v: 1 as const,
      root: {
        op: 'eq' as const,
        left: { field: f.balance.warehouse_id },
        right: { value: north },
      },
    };
    const header = { kind: 'transfer', to_warehouse_id: south };
    const draft = await addDraft(w, header, [{ product_id: product, quantity: '4' }]);
    const answer = await seenBy(draft, { balance: { read: { allow: true, when } } });
    expect(figures(answer)).toEqual([line('-4', '10', '6', -5000)]);
    expect(answer).toMatchObject({ totalValue: null, issues: [] });
  });

  it('a hidden value of the line hides the total too', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '4' }]);
    const answer = await seenBy(draft, { line: { hidden: [w.f.line.value] } });
    expect(figures(answer)).toEqual([line('-4', '10', '6', null)]);
    expect(answer.totalValue).toBeNull();

    const total = await seenBy(draft, { move: { hidden: [w.f.move.total_value] } });
    expect(figures(total)).toEqual([line('-4', '10', '6', -5000)]);
    expect(total.totalValue).toBeNull();
  });

  it('a hidden average cost shows neither as a value nor as no_cost', async () => {
    const { f } = w;
    // One balance has a cost, the other product has none: the two answers are the same.
    const [priced, unpriced] = [await stocked(), await addProduct(w)];
    await addBalance(
      w,
      { warehouse: w.north, product: unpriced, entity: w.main },
      { onHand: '10' },
    );
    for (const hidden of [f.balance.average_cost, f.balance.cost_rate, f.balance.value]) {
      for (const product_id of [priced, unpriced]) {
        const draft = await addDraft(w, { kind: 'adjustment' }, [{ product_id, quantity: '1' }]);
        const answer = await seenBy(draft, { balance: { hidden: [hidden] } });
        expect(figures(answer)).toEqual([line('1', '10', '11', null)]);
        expect(answer).toMatchObject({ totalValue: null, issues: [] });
      }
    }
    const draft = await addDraft(w, { kind: 'adjustment' }, [
      { product_id: unpriced, quantity: '1' },
    ]);
    expect((await preview(draft)).issues.map((x) => x.code)).toEqual(['no_cost']);
  });

  it('a hidden average cost leaves a receipt its own value, and no total', async () => {
    // From below zero to nothing on hand: the total holds a revaluation, which tells the balance.
    const { f, main, north } = w;
    const product = await addProduct(w);
    const of = { warehouse: north, product, entity: main };
    await addBalance(w, of, { onHand: '-2', value: -2500, rate: 1250 });
    const draft = await addDraft(w, {}, [{ product_id: product, quantity: '2', ...cost(1000) }]);
    expect((await preview(draft)).totalValue).toEqual(eur(2500));
    for (const hidden of [f.balance.average_cost, f.balance.cost_rate, f.balance.value]) {
      const answer = await seenBy(draft, { balance: { hidden: [hidden] } });
      expect(figures(answer)).toEqual([line('2', '-2', '0', 2000)]);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
    }
  });

  it('a negative unit cost they see is refused, whatever of the balance is hidden', async () => {
    const { f } = w;
    const product = await stocked();
    for (const [kind, column, hides] of [
      ['adjustment', 'quantity', { hidden: [f.balance.on_hand] }],
      ['adjustment', 'quantity', { hidden: [f.balance.average_cost] }],
      ['count', 'counted_quantity', { read: false as const }],
    ] as const) {
      const draft = await addDraft(w, { kind }, [
        { product_id: product, [column]: '1', ...cost(-1) },
      ]);
      const limits = { balance: 'read' in hides ? hides : { hidden: [...hides.hidden] } };
      const { issues } = await preview(draft);
      expect(issues.map((x) => x.code)).toEqual(['out_of_range']);
      expect((await seenBy(draft, limits)).issues).toEqual(issues);
      // Hidden as well, it is no issue.
      const both = { ...limits, line: { hidden: [f.line.unit_cost] } };
      expect((await seenBy(draft, both)).issues).toEqual([]);
    }
  });

  it('a hidden currency of the move gives no value, no no_rate and no currency_mix', async () => {
    const product = await addProduct(w);
    const draft = await addDraft(w, { currency: 'XTS' }, [
      { product_id: product, quantity: '1', ...cost(100) },
      { product_id: product, quantity: '1', ...cost(100, 'XTS') },
    ]);
    expect((await preview(draft)).issues.map((x) => x.code)).toEqual(['no_rate', 'currency_mix']);
    const answer = await seenBy(draft, { move: { hidden: [w.f.move.currency] } });
    expect(figures(answer)).toEqual([line('1', '0', '1', null), line('1', '1', '2', null)]);
    expect(answer).toMatchObject({ totalValue: null, issues: [] });
  });

  it('a hidden unit cost takes no value from an issue, which ignores it', async () => {
    const product = await stocked();
    const row = { product_id: product, quantity: '4', ...cost(100, 'SEK') };
    const draft = await addDraft(w, { kind: 'issue' }, [row]);
    const answer = await seenBy(draft, { line: { hidden: [w.f.line.unit_cost] } });
    expect(figures(answer)).toEqual([line('-4', '10', '6', -5000)]);
    expect(answer).toMatchObject({ totalValue: eur(-5000), issues: [] });
  });

  it('a hidden unit cost shows neither as a value nor as cost_required', async () => {
    const product = await addProduct(w);
    const draft = await addDraft(w, {}, [
      { product_id: product, quantity: '1', ...cost(100) },
      { product_id: product, quantity: '1', ...cost(100, 'SEK') },
      { product_id: product, quantity: '1' },
    ]);
    const answer = await seenBy(draft, { line: { hidden: [w.f.line.unit_cost] } });
    expect(figures(answer)).toEqual([
      line('1', '0', '1', null),
      line('1', '1', '2', null),
      line('1', '2', '3', null),
    ]);
    expect(answer).toMatchObject({ totalValue: null, issues: [] });
    expect((await preview(draft)).issues.map((x) => x.code)).toEqual([
      'currency_mix',
      'cost_required',
    ]);
  });

  it('a hidden standard cost gives neither no_cost nor a value, where it would be needed', async () => {
    const { productCost } = w.types;
    if (!productCost) throw new Error('the product has a standard cost');
    const known = await stocked();
    for (const product_id of [await addProduct(w), await addProduct(w, { standardCost: 500 })]) {
      const draft = await addDraft(w, { kind: 'adjustment' }, [
        { product_id, quantity: '1' },
        { product_id: known, quantity: '1' },
      ]);
      const answer = await seenBy(draft, { product: { hidden: [productCost.id] } });
      expect(figures(answer)).toEqual([line('1', '0', '1', null), line('1', '10', '11', 1250)]);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
    }
  });

  it('a product they may not read is unknown, as one that is not there', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '1' }]);
    const answer = await seenBy(draft, { product: { read: false } });
    expect(answer.issues).toEqual([
      { path: `lines.${draft.lines[0]}.product`, code: 'unknown_product' },
    ]);
  });

  it('a hidden product, quantity or kind of a line is no missing one', async () => {
    const { f } = w;
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '11' }]);
    const hide = async (limits: ReaderLimits) => {
      const answer = await seenBy(draft, limits);
      expect(answer).toMatchObject({ totalValue: null, issues: [] });
      return figures(answer);
    };
    expect(await hide({ line: { hidden: [f.line.product_id] } })).toEqual([
      line('-11', null, null, null),
    ]);
    expect(await hide({ line: { hidden: [f.line.quantity] } })).toEqual([
      line('0', null, null, null),
    ]);
    expect(await hide({ move: { hidden: [f.move.kind] } })).toEqual([line('0', null, null, null)]);
  });

  it('hidden fields of the header are no issues', async () => {
    const { f } = w;
    const draft = await addDraft(w, { kind: 'transfer', warehouse_id: null, move_date: null }, [
      { product_id: w.goods, quantity: '1' },
    ]);
    expect((await preview(draft)).issues.map((x) => x.path)).toEqual([
      'warehouse',
      'to_warehouse',
      'move_date',
    ]);
    const hidden = [f.move.warehouse_id, f.move.to_warehouse_id, f.move.move_date];
    expect((await seenBy(draft, { move: { hidden } })).issues).toEqual([]);
  });

  it('lines they may not read are not said to be missing', async () => {
    const draft = await addDraft(w, {}, [{ product_id: w.goods, quantity: '1' }]);
    for (const lines of [{ read: false as const }, { hidden: [w.f.line.move_id] }]) {
      expect(await seenBy(draft, { line: lines })).toEqual({
        lines: [],
        totalValue: null,
        issues: [],
      });
    }
  });

  it('a move that is not there, not theirs, or of a type they may not read has one answer', async () => {
    const draft = await addDraft(w, {}, [{ product_id: w.goods, quantity: '1' }]);
    const when = {
      v: 1 as const,
      root: {
        op: 'eq' as const,
        left: { field: w.f.move.warehouse_id },
        right: { value: w.south },
      },
    };
    const refusals = [
      preview({ id: newId(), lines: [] }),
      preview({ id: 'no uuid', lines: [] }),
      // The id of a line is not the id of a move.
      preview({ id: draft.lines[0] ?? '', lines: [] }),
      seenBy(draft, { move: { read: false } }),
      seenBy(draft, { move: { read: { allow: true, when } } }),
    ];
    for (const refused of await Promise.allSettled(refusals)) {
      expect(refused.status).toBe('rejected');
      const { reason } = refused as PromiseRejectedResult;
      expect(reason).toBeInstanceOf(InventoryNotFound);
      expect((reason as InventoryNotFound).reason).toBeUndefined();
    }
  });
});

describe('the surroundings', () => {
  it('without the stock types every move is inventory_not_installed', async () => {
    const draft = await addDraft(w, {}, []);
    await expect(preview(draft, { ...systemCtx(w), schema: { types: [] } })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      reason: 'inventory_not_installed',
    });
  });

  it('a preview writes nothing', async () => {
    const product = await stocked();
    const draft = await addDraft(w, { kind: 'issue' }, [{ product_id: product, quantity: '4' }]);
    const count = () =>
      inTenant('admin', 'tenant', w.ws.tenantId, (c) =>
        c.query(
          `select (select count(*) from tenant.audit_log)::int as audit,
                  (select count(*) from tenant.outbox)::int as events,
                  (select count(*) from tenant.rt_stock_entry)::int as entries,
                  (select on_hand::text from tenant.rt_stock_balance
                    where product_id = $1::uuid) as on_hand,
                  (select version from tenant.rt_stock_move where id = $2::uuid) as version`,
          [product, draft.id],
        ),
      );
    const before = await count();
    await preview(draft);
    expect(await count()).toEqual(before);
  });

  it('uses the settings of the warehouse as they are now', async () => {
    const orgUnitId = await addWarehouse(w, w.main.id);
    const product = await stocked(undefined, orgUnitId);
    const header = { kind: 'issue', warehouse_id: orgUnitId };
    const draft = await addDraft(w, header, [{ product_id: product, quantity: '11' }]);
    expect((await preview(draft)).issues.map((x) => x.code)).toEqual(['insufficient_stock']);
    const { db } = w.ws;
    await saveWarehouse(
      { db, actor: w.actor },
      { orgUnitId, legalEntityId: w.main.id, allowNegative: true, expectedVersion: 1 },
    );
    expect((await warehouseSettings(db, [orgUnitId])).get(orgUnitId)?.allowNegative).toBe(true);
    expect((await preview(draft)).issues).toEqual([]);
  });
});
