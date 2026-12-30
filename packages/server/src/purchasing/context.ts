// The record types of purchasing as the tenant's published schema has them (design part 17, 4.3), in
// the shape of `../invoicing/context.ts`. A type on a table is found by its table and a field on it
// by its column: a tenant may rename both, so no key and no id is looked for. The supplier's and the
// product's type have no table; they are what the order and its line point at. Server only.
import type { RecordRow, RecordTypeDef, SchemaView } from '@erp/records';
import { documentTypeOf, fieldOfColumn, typedTableOf } from '@erp/records/model';
import { columns, type InvoicingContext } from '../invoicing/context.ts';
import { InvoicingNotFound } from '../invoicing/errors.ts';
import { cellsOf } from '../invoicing/load.ts';
import type { TenantContext } from '../middleware/context.ts';
import type { OrderHeader, OrderLine, ReceiptLine } from './rules.ts';

/**
 * What the functions of purchasing need of a member: what those of invoicing need, and the features
 * the tenant has, which the stock hooks ask for (`PurchasingChangeCtx`).
 */
export interface PurchasingContext extends InvoicingContext {
  features: ReadonlySet<string>;
}

/** That context from the one of a procedure (`tenantContext`), and nothing else of it. */
export function purchasingContext(
  t: Pick<TenantContext, 'db' | 'actor' | 'limits' | 'schema' | 'policy' | 'store' | 'features'> & {
    tenant: PurchasingContext['tenant'];
  },
): PurchasingContext {
  const { db, actor, tenant, limits, schema, policy, store } = t;
  return {
    db,
    actor,
    tenant: { id: tenant.id, name: tenant.name },
    limits,
    schema,
    policy,
    store,
    features: new Set(t.features),
  };
}

export interface PurchasingTypes {
  order: RecordTypeDef;
  orderLine: RecordTypeDef;
  receipt: RecordTypeDef;
  receiptLine: RecordTypeDef;
  /** The target of the order's supplier, whatever type that is. */
  supplier: RecordTypeDef;
  /** The target of the line's product, in the same way. */
  product: RecordTypeDef;
  /** The three types of a supplier's invoice; null until they exist (track T17I). */
  invoice: RecordTypeDef | null;
  invoiceLine: RecordTypeDef | null;
  invoiceTax: RecordTypeDef | null;
}

/**
 * The purchasing types of a schema, or null when one of the first six is not there. Invoicing goes
 * on without a customer's or a product's type (a person is invoiced by name); purchasing does not:
 * an order is placed only with a supplier that is marked as one, and received goods are counted per
 * product. So a schema whose supplier or product field is no reference has no purchasing.
 */
export function purchasingTypes(schema: SchemaView): PurchasingTypes | null {
  const order = documentTypeOf(schema, 'rt_purchase_order');
  const orderLine = documentTypeOf(schema, 'rt_purchase_order_line');
  const receipt = documentTypeOf(schema, 'rt_purchase_receipt');
  const receiptLine = documentTypeOf(schema, 'rt_purchase_receipt_line');
  if (order === null || orderLine === null || receipt === null || receiptLine === null) return null;
  const target = (type: RecordTypeDef, column: string) => {
    const field = fieldOfColumn(type, column);
    if (field?.type !== 'reference') return undefined;
    return schema.types.find((t) => t.id === field.targetTypeId);
  };
  const supplier = target(order, 'supplier_id');
  const product = target(orderLine, 'product_id');
  if (supplier === undefined || product === undefined) return null;
  return {
    order,
    orderLine,
    receipt,
    receiptLine,
    supplier,
    product,
    invoice: null,
    invoiceLine: null,
    invoiceTax: null,
  };
}

/** `purchasingTypes`, or the refusal `purchasing_not_installed` (`NOT_FOUND`). */
export function requirePurchasingTypes(schema: SchemaView): PurchasingTypes {
  const types = purchasingTypes(schema);
  if (types === null) throw new InvoicingNotFound('purchasing_not_installed');
  return types;
}

/** The id of the field of each column. */
export type ColumnIds = Readonly<Record<string, string>>;
export type PurchasingFields = Readonly<
  Record<'order' | 'orderLine' | 'receipt' | 'receiptLine', ColumnIds>
>;

/**
 * `columns` of a type, whole. All columns of the purchasing tables are mapped (`mapAll`), so one
 * without a live field is a fault of the configuration and is thrown; only a column the registry
 * calls `optional` may be absent.
 */
function idsOf(type: RecordTypeDef): ColumnIds {
  const ids = columns(type);
  const declared = typedTableOf(type)?.columns ?? {};
  return Object.fromEntries(
    Object.entries(declared).flatMap(([column, { optional }]) => {
      const id = ids[column];
      if (id !== undefined) return [[column, id]];
      if (optional === true) return [];
      throw new Error(`no field of ${type.key} is on ${type.table}.${column}`);
    }),
  );
}

/** The field ids of the four types on a table, by column. */
export const fields = (types: PurchasingTypes): PurchasingFields => ({
  order: idsOf(types.order),
  orderLine: idsOf(types.orderLine),
  receipt: idsOf(types.receipt),
  receiptLine: idsOf(types.receiptLine),
});

/**
 * Whether the record `row` of the supplier's type is marked as a supplier. The mark has no table: it
 * is the field with the key `is_supplier`, as the template names it. A type without such a yes-or-no
 * field, and a caller who may not see it, have no suppliers.
 */
export function isSupplier(row: RecordRow, types: PurchasingTypes): boolean {
  const field = types.supplier.fields.find((f) => f.key === 'is_supplier' && f.type === 'boolean');
  return field !== undefined && row.values[field.id] === true;
}

// ---------- stored rows as the plain values of `rules.ts` ----------
// The one place that does this mapping. An empty value is null, and so is one the row was read
// without: who computes from these reads the row whole, or asks `hiddenOf` first.

export function orderHeaderOf(row: RecordRow, types: PurchasingTypes): OrderHeader {
  const cells = cellsOf(types.order, row);
  return { currency: cells.text('currency'), orderDate: cells.text('order_date') };
}

export function orderLineOf(row: RecordRow, types: PurchasingTypes): OrderLine {
  const cells = cellsOf(types.orderLine, row);
  return {
    id: row.id,
    description: cells.text('description'),
    quantity: cells.number('quantity'),
    unitPrice: cells.money('unit_price'),
    discountPercent: cells.number('discount_percent'),
    received: cells.number('received_quantity'),
    invoiced: cells.number('invoiced_quantity'),
    cancelled: cells.number('cancelled_quantity'),
  };
}

export function receiptLineOf(row: RecordRow, types: PurchasingTypes): ReceiptLine {
  const cells = cellsOf(types.receiptLine, row);
  return {
    id: row.id,
    orderLineId: cells.text('order_line_id'),
    quantity: cells.number('quantity'),
  };
}
