// The stock types the tests of the stock tables use (docs/design/part-16.md 3.1), in the form of
// `invoiceSchema` in support.ts: a small `product` json type and one type on each of the five
// tables, every column mapped. Only a template may bring these types (configuration.md §4.2). The
// raw rows of the same tables come from the tests of `@erp/db`.
import type { SchemaView } from '../../src/contract.ts';
import { choice, fieldId, fieldOf, plain, type Spec, tableType } from './support.ts';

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
