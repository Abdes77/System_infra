// The stock types the tests of the stock tables use (docs/design/part-16.md 3.1), in the form of
// `invoiceSchema` in support.ts: a small `product` json type and one type on each of the five
// tables, every column mapped. Only a template may bring these types (configuration.md §4.2). The
// raw rows of the same tables come from the tests of `@erp/db`. Below them `stockWorld`, a tenant
// with these types, as `documentWorld` is one with the invoice types.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { inTenant } from '../../../db/test/contract/support.ts';
import type { RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { createRecordStore } from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf } from '../../src/testing.ts';
import {
  actor,
  choice,
  fieldId,
  fieldOf,
  plain,
  type Sent,
  type Spec,
  tableType,
  typeByKey,
} from './support.ts';

export {
  closedMove,
  draftMove,
  draftMoveLine,
  type MoveIds,
  postMoveOutcome,
  stockRow,
} from '../../../db/test/documents/stock-support.ts';

export interface StockTypeIds {
  product: string;
  move: string;
  line: string;
  entry: string;
  balance: string;
  reorder: string;
}
export const STOCK_IDS: StockTypeIds = {
  product: '0190a5e0-0000-7000-8000-0000001f0100',
  move: '0190a5e0-0000-7000-8000-0000001f0200',
  line: '0190a5e0-0000-7000-8000-0000001f0300',
  entry: '0190a5e0-0000-7000-8000-0000001f0400',
  balance: '0190a5e0-0000-7000-8000-0000001f0500',
  reorder: '0190a5e0-0000-7000-8000-0000001f0600',
};

const required = { required: true };
const indexed = { indexed: true };
const KIND: Spec = [
  'kind',
  'choice',
  'kind',
  choice('receipt', 'issue', 'transfer', 'adjustment', 'count'),
];
const REASON: Spec = [
  'reason',
  'choice',
  'reason',
  choice(
    ...['purchase', 'sale', 'return', 'production', 'scrap', 'internal_use'],
    ...['correction', 'count', 'other'],
  ),
];
const SOURCE: Spec[] = [
  ['source_type', 'text', 'source_type_id'],
  ['source', 'text', 'source_id'],
];
const product = (ids: StockTypeIds, onDelete: 'block' | 'cascade'): Spec => [
  'product',
  'reference',
  'product_id',
  { ...required, ...indexed, targetTypeId: ids.product, onDelete },
];
const WAREHOUSE: Spec = ['warehouse', 'orgUnit', 'warehouse_id', { ...required, ...indexed }];

const moveFields = (ids: StockTypeIds): Spec[] => [
  [KIND[0], KIND[1], KIND[2], { ...KIND[3], ...required }],
  ['status', 'choice', 'status', choice('draft', 'posted', 'reversed')],
  ['number', 'text', 'number'],
  ['legal_entity', 'legalEntity', 'legal_entity_id'],
  WAREHOUSE,
  ['to_warehouse', 'orgUnit', 'to_warehouse_id'],
  ['move_date', 'date', 'move_date', { defaultValue: { formula: 'TODAY()' } }],
  REASON,
  ['reference', 'text', 'reference'],
  ['note', 'longText', 'note'],
  ['currency', 'text', 'currency'],
  ['exchange_rate', 'number', 'exchange_rate'],
  ['total_value', 'money', 'total_value'],
  [
    'reverses',
    'reference',
    'reverses_id',
    { ...indexed, targetTypeId: ids.move, onDelete: 'block' },
  ],
  ...SOURCE,
  ['posted_at', 'dateTime', 'posted_at'],
  ['posted_by', 'user', 'posted_by'],
];

const lineFields = (ids: StockTypeIds): Spec[] => [
  [
    'move',
    'reference',
    'move_id',
    { ...required, ...indexed, targetTypeId: ids.move, onDelete: 'cascade' },
  ],
  ['position', 'number', 'position'],
  product(ids, 'block'),
  ...plain('number', 'quantity', 'counted_quantity'),
  ['unit_cost', 'money', 'unit_cost'],
  ...plain('text', 'note', 'unit'),
  ...plain('number', 'expected_quantity', 'quantity_delta'),
  ['value', 'money', 'value'],
  ['source_line', 'text', 'source_line_id'],
  ['given_value', 'money', 'given_value'],
];

const entryFields = (ids: StockTypeIds): Spec[] => [
  ['move', 'reference', 'move_id', { ...indexed, targetTypeId: ids.move, onDelete: 'block' }],
  ['line', 'reference', 'line_id', { targetTypeId: ids.line, onDelete: 'block' }],
  ['legal_entity', 'legalEntity', 'legal_entity_id'],
  WAREHOUSE,
  product(ids, 'block'),
  ['entry_date', 'date', 'entry_date', indexed],
  KIND,
  ['entry_type', 'choice', 'entry_type', choice('move', 'revaluation')],
  REASON,
  ['quantity', 'number', 'quantity'],
  ['value', 'money', 'value'],
  ['quantity_after', 'number', 'quantity_after'],
  ['value_after', 'money', 'value_after'],
  ...SOURCE,
];

const balanceFields = (ids: StockTypeIds): Spec[] => [
  WAREHOUSE,
  ['legal_entity', 'legalEntity', 'legal_entity_id'],
  product(ids, 'block'),
  ['on_hand', 'number', 'on_hand'],
  ...plain('money', 'value', 'average_cost'),
  ['cost_rate', 'text', 'cost_rate'],
  ['min_quantity', 'number', 'min_quantity'],
  ['below_minimum', 'boolean', 'below_minimum'],
  ['last_entry_at', 'dateTime', 'last_entry_at'],
];

const reorderFields = (ids: StockTypeIds): Spec[] => [
  WAREHOUSE,
  product(ids, 'cascade'),
  ['min_quantity', 'number', 'min_quantity', required],
  ['reorder_quantity', 'number', 'reorder_quantity'],
  ['note', 'text', 'note'],
];

/** A sound schema with the five stock types and `product`. */
export function stockSchema(over: Partial<StockTypeIds> = {}): SchemaView {
  const ids = { ...STOCK_IDS, ...over };
  const move = tableType(ids.move, 'stock_move', 'rt_stock_move', moveFields(ids));
  return {
    types: [
      {
        id: ids.product,
        key: 'product',
        storage: 'json',
        labelFieldId: fieldId(ids.product, 1),
        fields: [{ id: fieldId(ids.product, 1), key: 'name', type: 'text' }],
      },
      { ...move, labelFieldId: fieldOf(move, 'number').id },
      tableType(ids.line, 'stock_move_line', 'rt_stock_move_line', lineFields(ids)),
      tableType(ids.entry, 'stock_entry', 'rt_stock_entry', entryFields(ids)),
      tableType(ids.balance, 'stock_balance', 'rt_stock_balance', balanceFields(ids)),
      tableType(ids.reorder, 'stock_reorder', 'rt_stock_reorder', reorderFields(ids)),
    ],
  };
}

/** The day of the entries of `stockWorld`. */
export const ENTRY_DAY = '2026-03-15';

/**
 * A new tenant, noted in `tenants` for the caller to purge, with the stock types, `change` applied to
 * their schema. Its first product is made, so its row in `hosting.tenants` is there and two open
 * writes do not wait for each other on it.
 */
export async function stockWorld(
  tenants: TestTenant[],
  change: (schema: SchemaView) => void = () => {},
) {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  const db = getTenantDb(tenant.tenantId);
  const schema = stockSchema();
  change(schema);
  const [product, move, entry, balance, reorder] = [
    'product',
    'stock_move',
    'stock_entry',
    'stock_balance',
    'stock_reorder',
  ].map((k) => typeByKey(schema, k)) as [
    RecordTypeDef,
    RecordTypeDef,
    RecordTypeDef,
    RecordTypeDef,
    RecordTypeDef,
  ];
  /** As the role of the staff: a second connection, committed. */
  const owner = <T>(fn: Parameters<typeof inTenant<T>>[3]) =>
    inTenant('admin', tenant.target, tenant.tenantId, fn, true);
  const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
  const newProduct = async () => (await store.create(product.id, { values: {} })).id;
  await newProduct();
  const { index } = await recordTablesOf(db);
  return {
    tenant,
    db,
    schema,
    product,
    move,
    entry,
    balance,
    reorder,
    owner,
    store,
    newProduct,
    /** What the database holds of a record: its row, its history and every copy of it. */
    traces: (type: RecordTypeDef, id: string) =>
      owner(async (c) => ({
        row: (
          await c.query<{ row: Sent }>(
            `select to_jsonb(r) as row from tenant.${type.table} r where id = $1`,
            [id],
          )
        )[0]?.row,
        history: await c.query<{ version: number; action: string; changes: Sent; actor: string }>(
          `select version, action, changes, actor_user_id::text as actor
             from tenant.record_versions where record_id = $1 order by version`,
          [id],
        ),
        links: await c.query<{ field: string; target: string }>(
          `select field_id::text as field, to_record_id::text as target from tenant.record_links
            where from_record_id = $1 order by 1`,
          [id],
        ),
        search: await c.query(
          'select type_id::text, tsv::text from tenant.search_index where record_id = $1',
          [id],
        ),
        index: await c.query(
          `select field_id::text as field, v_num, v_date, v_time, v_text, v_id::text from ${index}
            where record_id = $1 order by 1`,
          [id],
        ),
      })),
    /** The ids of the rows of a table the tenant has, deleted ones too, in id order. */
    idsIn: async (type: RecordTypeDef) =>
      (
        await owner((c) =>
          c.query<{ id: string }>(`select id::text from tenant.${type.table} order by id`),
        )
      ).map((r) => r.id),
  };
}
export type StockWorld = Awaited<ReturnType<typeof stockWorld>>;

/** The values of an entry by field key: five pieces of `product` received, `over` on top. */
export const entryOf = (product: string, over: Sent = {}): Sent => ({
  move: newId(),
  legal_entity: newId(),
  warehouse: newId(),
  product,
  entry_date: ENTRY_DAY,
  kind: 'receipt',
  quantity: 5,
  value: { amount: 500, currency: 'EUR' },
  quantity_after: 5,
  value_after: { amount: 500, currency: 'EUR' },
  ...over,
});

/**
 * `count` entries of one product, put in with one statement and without their copies: the start of a
 * case about many rows. Every `deletedEach`-th of them is deleted. Answers the ids of the live and of
 * the deleted ones, each in id order.
 */
export async function plantEntries(
  w: StockWorld,
  product: string,
  count: number,
  deletedEach = count + 1,
): Promise<{ live: string[]; deleted: string[] }> {
  const ids = Array.from({ length: count }, () => newId());
  const gone = ids.map((_, i) => (i + 1) % deletedEach === 0);
  await w.owner((c) =>
    c.query(
      `insert into tenant.rt_stock_entry (tenant_id, id, type_id, move_id, legal_entity_id,
              warehouse_id, product_id, entry_date, kind, quantity, value, value_currency,
              quantity_after, value_after, value_after_currency, deleted_at)
       select $1::uuid, e.id, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::date, 'receipt',
              1, 100, 'EUR', 1, 100, 'EUR', case when e.gone then now() end
         from jsonb_to_recordset($8::jsonb) as e(id uuid, gone boolean)`,
      [
        ...[w.tenant.tenantId, w.entry.id, newId(), newId(), newId(), product, ENTRY_DAY],
        JSON.stringify(ids.map((id, i) => ({ id, gone: gone[i] }))),
      ],
    ),
  );
  return {
    live: ids.filter((_, i) => !gone[i]).sort(),
    deleted: ids.filter((_, i) => gone[i]).sort(),
  };
}
