// The stock tables (docs/design/part-16.md 3.1; migrations 1601 to 1603). The system and the
// operational columns of a move and its lines are those the guard triggers are given:
// packages/records/test/documents/triggers.test.ts compares both. The ledger (`rt_stock_entry`) and
// the balances kept from it have no trigger: every column is the system's, and the grants keep the
// rows. A column added after a template maps a table is `optional`.
import type { ColumnKind } from '../../contract.ts';
import type { TypedColumnDef, TypedTableDef } from '../typed-tables.ts';

const user = (kind: ColumnKind): TypedColumnDef => ({ kind });
const system = (kind: ColumnKind): TypedColumnDef => ({ kind, system: true });
const operational = (kind: ColumnKind): TypedColumnDef => ({
  kind,
  system: true,
  operational: true,
});
const required = (kind: ColumnKind): TypedColumnDef => ({ kind, system: true, required: true });

export const INVENTORY_TABLES: TypedTableDef[] = [
  {
    table: 'rt_stock_move',
    mapAll: true,
    document: { area: 'inventory', dateColumn: 'move_date', entityColumn: 'legal_entity_id' },
    columns: {
      /** Never empty: a kind that is taken away becomes the default of the table. */
      kind: { kind: 'text', default: 'receipt' },
      status: operational('text'),
      number: system('text'),
      /** The entity of the warehouse, written at posting. */
      legal_entity_id: system('uuid'),
      warehouse_id: user('uuid'),
      to_warehouse_id: user('uuid'),
      move_date: user('date'),
      reason: user('text'),
      reference: user('text'),
      note: user('text'),
      currency: user('text'),
      exchange_rate: system('numeric'),
      total_value: system('money'),
      reverses_id: system('uuid'),
      source_type_id: system('text'),
      source_id: system('text'),
      posted_at: system('timestamptz'),
      posted_by: system('uuid'),
    },
  },
  {
    table: 'rt_stock_move_line',
    mapAll: true,
    parent: { table: 'rt_stock_move', column: 'move_id' },
    columns: {
      move_id: user('uuid'),
      position: user('numeric'),
      product_id: user('uuid'),
      quantity: user('numeric'),
      counted_quantity: user('numeric'),
      unit_cost: user('money'),
      note: user('text'),
      unit: system('text'),
      expected_quantity: system('numeric'),
      quantity_delta: system('numeric'),
      value: system('money'),
      source_line_id: system('text'),
      /** The value a receipt line was given in place of a unit cost. */
      given_value: system('money'),
    },
  },
  {
    table: 'rt_stock_entry',
    rows: 'system',
    mapAll: true,
    history: false,
    keys: [],
    columns: {
      move_id: required('uuid'),
      line_id: system('uuid'),
      legal_entity_id: required('uuid'),
      warehouse_id: required('uuid'),
      product_id: required('uuid'),
      entry_date: required('date'),
      kind: required('text'),
      entry_type: system('text'),
      reason: system('text'),
      quantity: required('numeric'),
      value: required('money'),
      quantity_after: required('numeric'),
      value_after: required('money'),
      source_type_id: system('text'),
      source_id: system('text'),
    },
  },
  {
    table: 'rt_stock_balance',
    rows: 'system',
    mapAll: true,
    keys: [['warehouse_id', 'product_id']],
    columns: {
      warehouse_id: required('uuid'),
      legal_entity_id: required('uuid'),
      product_id: required('uuid'),
      on_hand: system('numeric'),
      /** The amount starts at 0; its currency has no default. */
      value: required('money'),
      average_cost: system('money'),
      cost_rate: system('text'),
      min_quantity: system('numeric'),
      below_minimum: system('boolean'),
      last_entry_at: system('timestamptz'),
    },
  },
  {
    table: 'rt_stock_reorder',
    mapAll: true,
    columns: {
      warehouse_id: user('uuid'),
      product_id: user('uuid'),
      min_quantity: user('numeric'),
      reorder_quantity: user('numeric'),
      note: user('text'),
    },
  },
];
