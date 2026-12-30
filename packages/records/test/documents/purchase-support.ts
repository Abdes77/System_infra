// The purchasing types the tests of the purchasing tables use (docs/design/part-17.md 3.1), beside
// the invoice types of support.ts: a small supplier (`company`) and a small `product`, both `json`,
// and one type on each purchasing table, every column mapped. `purchaseSchema` gives them as the
// record store takes them, `purchaseDoc` as the objects of a configuration document. Only a template
// may bring the four (configuration.md §4.2). `purchaseWorld` is a tenant with these types beside
// those of `documentWorld`, so `hold`, `untilBlockedBy` and `asSystem` take it.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { isSystemField } from '../../src/model/index.ts';
import { lockDocument, writeSystemColumns } from '../../src/system.ts';
import {
  actor,
  asSystem,
  byId,
  choice,
  type DocObject,
  documentWorld,
  fieldId,
  fieldOf,
  INVOICE_IDS,
  ISSUED,
  indexed,
  invoiceDoc,
  plain,
  required,
  type Sent,
  type Spec,
  tableType,
  typeByKey,
} from './support.ts';

export interface PurchaseTypeIds {
  company: string;
  product: string;
  order: string;
  orderLine: string;
  receipt: string;
  receiptLine: string;
}
export const PURCHASE_IDS: PurchaseTypeIds = {
  company: '0190a5e0-0000-7000-8000-0000000f1100',
  product: '0190a5e0-0000-7000-8000-0000000f1200',
  order: '0190a5e0-0000-7000-8000-0000000f1300',
  orderLine: '0190a5e0-0000-7000-8000-0000000f1400',
  receipt: '0190a5e0-0000-7000-8000-0000000f1500',
  receiptLine: '0190a5e0-0000-7000-8000-0000000f1600',
};

const status: Spec = ['status', 'choice', 'status', choice('draft', 'posted', 'reversed')];
const unit: Spec = [
  'unit',
  'choice',
  'unit',
  choice('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH'),
];
const posted: Spec[] = [
  ['posted_at', 'dateTime', 'posted_at'],
  ['posted_by', 'user', 'posted_by'],
];

const orderFields = (ids: PurchaseTypeIds): Spec[] => [
  status,
  ['number', 'text', 'number'],
  ['legal_entity', 'legalEntity', 'legal_entity_id', required],
  ['supplier', 'reference', 'supplier_id', { ...required, ...indexed, targetTypeId: ids.company }],
  ...plain('date', 'order_date', 'expected_date'),
  ['deliver_to', 'orgUnit', 'warehouse_id'],
  ...plain('text', 'currency', 'supplier_reference'),
  ['note', 'longText', 'note'],
  ['net_total', 'money', 'net_total'],
  ['receipt_state', 'choice', 'receipt_state', choice('none', 'partial', 'full')],
  ['invoice_state', 'choice', 'invoice_state', choice('none', 'partial', 'full')],
  ...plain('dateTime', 'closed_at', 'sent_at'),
  ...posted,
];

const orderLineFields = (ids: PurchaseTypeIds): Spec[] => [
  [
    'order',
    'reference',
    'order_id',
    { ...required, ...indexed, targetTypeId: ids.order, onDelete: 'cascade' },
  ],
  ['position', 'number', 'position'],
  ['product', 'reference', 'product_id', { ...indexed, targetTypeId: ids.product }],
  ['description', 'text', 'description', required],
  ['quantity', 'number', 'quantity', required],
  unit,
  ['unit_price', 'money', 'unit_price', required],
  ['discount_percent', 'number', 'discount_percent'],
  ['supply', 'choice', 'supply', choice('goods', 'services')],
  ['expected_date', 'date', 'expected_date'],
  ['net_amount', 'money', 'net_amount'],
  ['warehouse', 'orgUnit', 'warehouse_id'],
  ...plain('number', 'received_quantity', 'invoiced_quantity', 'cancelled_quantity'),
  ['open_quantity', 'number', 'open_quantity'],
  ...plain('money', 'received_value_base', 'grni_cleared_base'),
];

const receiptFields = (ids: PurchaseTypeIds): Spec[] => [
  status,
  ['number', 'text', 'number'],
  ['legal_entity', 'legalEntity', 'legal_entity_id'],
  ['order', 'reference', 'order_id', { ...required, ...indexed, targetTypeId: ids.order }],
  ['supplier', 'reference', 'supplier_id', { ...indexed, targetTypeId: ids.company }],
  ['receipt_date', 'date', 'receipt_date'],
  ['warehouse', 'orgUnit', 'warehouse_id'],
  ['delivery_note', 'text', 'delivery_note'],
  ['note', 'longText', 'note'],
  ['stock_move', 'text', 'stock_move_id'],
  ['reversed_at', 'dateTime', 'reversed_at'],
  ['reversed_by', 'user', 'reversed_by'],
  ...posted,
];

const receiptLineFields = (ids: PurchaseTypeIds): Spec[] => [
  [
    'receipt',
    'reference',
    'receipt_id',
    { ...required, ...indexed, targetTypeId: ids.receipt, onDelete: 'cascade' },
  ],
  ['position', 'number', 'position'],
  [
    'order_line',
    'reference',
    'order_line_id',
    { ...required, ...indexed, targetTypeId: ids.orderLine },
  ],
  ['quantity', 'number', 'quantity', required],
  ['note', 'text', 'note'],
  ['product', 'reference', 'product_id', { targetTypeId: ids.product }],
  ['description', 'text', 'description'],
  unit,
  ['stock_value', 'money', 'stock_value'],
];

/** A `json` type with a name. */
const named = (id: string, key: string): RecordTypeDef => ({
  id,
  key,
  storage: 'json',
  labelFieldId: fieldId(id, 1),
  fields: [{ id: fieldId(id, 1), key: 'name', type: 'text' }],
});
/** A document type is shown by its number. */
const byNumber = (type: RecordTypeDef): RecordTypeDef => ({
  ...type,
  labelFieldId: fieldOf(type, 'number').id,
});

/** A sound schema with the four purchasing types, `company` and `product`. */
export function purchaseSchema(over: Partial<PurchaseTypeIds> = {}): SchemaView {
  const ids = { ...PURCHASE_IDS, ...over };
  return {
    types: [
      named(ids.company, 'company'),
      named(ids.product, 'product'),
      byNumber(tableType(ids.order, 'purchase_order', 'rt_purchase_order', orderFields(ids))),
      tableType(
        ids.orderLine,
        'purchase_order_line',
        'rt_purchase_order_line',
        orderLineFields(ids),
      ),
      byNumber(
        tableType(ids.receipt, 'purchase_receipt', 'rt_purchase_receipt', receiptFields(ids)),
      ),
      tableType(
        ids.receiptLine,
        'purchase_receipt_line',
        'rt_purchase_receipt_line',
        receiptLineFields(ids),
      ),
    ],
  };
}

/** The types of `purchaseSchema` as the objects of a configuration document. */
export const purchaseDoc = (ids: Partial<PurchaseTypeIds> = {}): DocObject[] =>
  invoiceDoc({}, purchaseSchema(ids));

/**
 * A tenant of `documentWorld` that has the purchasing types too, with the same `company`; `change`
 * is applied to the schema of both. The makers write through the record store as the system.
 */
export async function purchaseWorld(
  tenants: TestTenant[],
  change: (schema: SchemaView) => void = () => {},
) {
  const w = await documentWorld(tenants, (schema) => {
    const { types } = purchaseSchema({ company: INVOICE_IDS.company });
    schema.types.push(...types.filter((t) => t.id !== INVOICE_IDS.company));
    change(schema);
  });
  const [order, orderLine, receipt, receiptLine] = [
    'purchase_order',
    'purchase_order_line',
    'purchase_receipt',
    'purchase_receipt_line',
  ].map((k) => typeByKey(w.schema, k)) as [
    RecordTypeDef,
    RecordTypeDef,
    RecordTypeDef,
    RecordTypeDef,
  ];
  const supplier = await w.newCompany();
  const make = async (type: RecordTypeDef, values: Sent) =>
    (await w.store.create(type.id, { values: byId(type, values) })).id;
  /** System columns of the document written in a change that locks it first. */
  const move = (type: RecordTypeDef, id: string, values: Sent) =>
    asSystem(w, async (c) => {
      if ((await lockDocument(c, type.id, id)) === null) throw new Error('no such document');
      await writeSystemColumns(c, type.id, id, byId(type, values));
    });
  return {
    ...w,
    order,
    orderLine,
    receipt,
    receiptLine,
    newOrder: (values: Sent = {}) =>
      make(order, { legal_entity: w.entity, supplier, order_date: ISSUED, ...values }),
    addOrderLine: (orderId: string, values: Sent = {}) =>
      make(orderLine, {
        order: orderId,
        description: 'Timber',
        quantity: 10,
        unit_price: { amount: 100, currency: 'EUR' },
        ...values,
      }),
    newReceipt: (orderId: string, values: Sent = {}) =>
      make(receipt, { order: orderId, receipt_date: ISSUED, ...values }),
    addReceiptLine: (receiptId: string, orderLineId: string, values: Sent = {}) =>
      make(receiptLine, { receipt: receiptId, order_line: orderLineId, quantity: 1, ...values }),
    /** Places an order or posts a receipt; the company of a receipt is written then. */
    place: (type: RecordTypeDef, id: string) =>
      move(type, id, {
        status: 'posted',
        number: `P-${newId()}`,
        posted_at: `${ISSUED}T10:00:00.000Z`,
        posted_by: actor.userId,
        ...(isSystemField(type, fieldOf(type, 'legal_entity')) ? { legal_entity: w.entity } : {}),
      }),
    /** Cancels a placed order or reverses a posted receipt. */
    reverse: (type: RecordTypeDef, id: string) => move(type, id, { status: 'reversed' }),
  };
}
export type PurchaseWorld = Awaited<ReturnType<typeof purchaseWorld>>;
