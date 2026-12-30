// The purchasing tables (docs/design/part-17.md 3.1; migrations 1701 and 1702). The system and the
// operational columns are those the guard triggers are given: packages/records/test/documents/
// triggers.test.ts compares both. A column added after a template maps a table is `optional`.
import type { ColumnKind } from '../../contract.ts';
import type { TypedColumnDef, TypedTableDef } from '../typed-tables.ts';

const user = (kind: ColumnKind): TypedColumnDef => ({ kind });
const system = (kind: ColumnKind): TypedColumnDef => ({ kind, system: true });
const operational = (kind: ColumnKind): TypedColumnDef => ({
  kind,
  system: true,
  operational: true,
});

export const PURCHASING_TABLES: TypedTableDef[] = [
  {
    table: 'rt_purchase_order',
    mapAll: true,
    document: {
      area: 'purchase_orders',
      dateColumn: 'order_date',
      entityColumn: 'legal_entity_id',
    },
    columns: {
      /** `posted` is a placed order, `reversed` a cancelled one. */
      status: operational('text'),
      number: system('text'),
      legal_entity_id: user('uuid'),
      supplier_id: user('uuid'),
      order_date: user('date'),
      expected_date: user('date'),
      warehouse_id: user('uuid'),
      currency: user('text'),
      supplier_reference: user('text'),
      note: user('text'),
      net_total: system('money'),
      receipt_state: operational('text'),
      invoice_state: operational('text'),
      closed_at: operational('timestamptz'),
      sent_at: operational('timestamptz'),
      posted_at: system('timestamptz'),
      posted_by: system('uuid'),
    },
  },
  {
    table: 'rt_purchase_order_line',
    mapAll: true,
    parent: { table: 'rt_purchase_order', column: 'order_id' },
    columns: {
      order_id: user('uuid'),
      position: user('numeric'),
      product_id: user('uuid'),
      description: user('text'),
      quantity: user('numeric'),
      unit: user('text'),
      unit_price: user('money'),
      discount_percent: user('numeric'),
      supply: { kind: 'text', default: 'goods' },
      expected_date: user('date'),
      net_amount: system('money'),
      /** The warehouse of the header, copied when the order is placed. */
      warehouse_id: system('uuid'),
      received_quantity: operational('numeric'),
      invoiced_quantity: operational('numeric'),
      cancelled_quantity: operational('numeric'),
      /** Null in a draft. */
      open_quantity: operational('numeric'),
      received_value_base: operational('money'),
      grni_cleared_base: operational('money'),
    },
  },
  {
    table: 'rt_purchase_receipt',
    mapAll: true,
    document: { area: 'purchases', dateColumn: 'receipt_date', entityColumn: 'legal_entity_id' },
    columns: {
      status: operational('text'),
      number: system('text'),
      /** The company and the supplier of the order, written when the receipt is posted. */
      legal_entity_id: system('uuid'),
      order_id: user('uuid'),
      supplier_id: system('uuid'),
      receipt_date: user('date'),
      warehouse_id: user('uuid'),
      delivery_note: user('text'),
      note: user('text'),
      /** The id of the stock move (track T17S). */
      stock_move_id: system('text'),
      reversed_at: operational('timestamptz'),
      reversed_by: operational('uuid'),
      posted_at: system('timestamptz'),
      posted_by: system('uuid'),
    },
  },
  {
    table: 'rt_purchase_receipt_line',
    mapAll: true,
    parent: { table: 'rt_purchase_receipt', column: 'receipt_id' },
    columns: {
      receipt_id: user('uuid'),
      position: user('numeric'),
      order_line_id: user('uuid'),
      quantity: user('numeric'),
      note: user('text'),
      /** The product, the description and the unit of the order line. */
      product_id: system('uuid'),
      description: system('text'),
      unit: system('text'),
      stock_value: system('money'),
    },
  },
];
