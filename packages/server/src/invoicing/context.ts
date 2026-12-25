// The record types an invoice is made of, as the tenant's published schema has them (design part
// 15, D3 and 4.6). A type on a table is found by its table and a field on it by its column: a
// tenant may map a column with a field of its own, and labels and keys say nothing. `product` and
// the customer's type have no table; they are what the invoice's own fields point at. A tenant may
// point those two at a type of its own, so nothing here relies on what they are. Server only.
import type { AccessPolicy, RecordStore, RecordTypeDef, SchemaView } from '@erp/records';
import { documentTypeOf, fieldOfColumn, typedTable } from '@erp/records/model';
import type { MoneyCallContext } from '../money/entities.ts';
import { InvoicingNotFound } from './errors.ts';

/** Who reads the customer and the products of an invoice: a caller, or the system in a job. */
export interface InvoiceReader {
  store: Pick<RecordStore, 'getMany'>;
  /** The policy `store` was made with. */
  policy: AccessPolicy;
}

/** What a function of a member needs: their own store with the schema and the policy behind it. */
export interface InvoicingContext extends MoneyCallContext {
  schema: SchemaView;
  policy: AccessPolicy;
  store: RecordStore;
}

export interface InvoicingTypes {
  invoice: RecordTypeDef;
  line: RecordTypeDef;
  tax: RecordTypeDef;
  /**
   * The target of the line's product, whatever type that is; null when the field on that column is
   * no reference (a tenant may map it with a field of another kind) or its target is not there. Then
   * there is no product, and the value is no record id.
   */
  product: RecordTypeDef | null;
  /** The target of the invoice's customer, in the same way. */
  customer: RecordTypeDef | null;
}

/** The invoicing types of a schema, or null when it lacks one of the three on a table. */
export function invoicingTypes(schema: SchemaView): InvoicingTypes | null {
  const invoice = documentTypeOf(schema, 'rt_invoice');
  const line = documentTypeOf(schema, 'rt_invoice_line');
  const tax = documentTypeOf(schema, 'rt_invoice_tax');
  if (invoice === null || line === null || tax === null) return null;
  const target = (type: RecordTypeDef, column: string) => {
    const field = fieldOfColumn(type, column);
    if (field?.type !== 'reference') return null;
    return schema.types.find((t) => t.id === field.targetTypeId) ?? null;
  };
  return {
    invoice,
    line,
    tax,
    product: target(line, 'product_id'),
    customer: target(invoice, 'customer_id'),
  };
}

/** `invoicingTypes`, or the refusal `invoicing_not_installed`. */
export function requireInvoicingTypes(schema: SchemaView): InvoicingTypes {
  const types = invoicingTypes(schema);
  if (types === null) throw new InvoicingNotFound('invoicing_not_installed');
  return types;
}

/** The id of the field of each column; a column no field maps is absent. */
export type ColumnFields = Readonly<Record<string, string | undefined>>;
const known = new WeakMap<RecordTypeDef, ColumnFields>();

/** The field ids of a type on a table, by column; made once per type. */
export function columns(type: RecordTypeDef): ColumnFields {
  let fields = known.get(type);
  if (fields === undefined) {
    const names = Object.keys(typedTable(type.table ?? '')?.columns ?? {});
    fields = Object.fromEntries(names.map((name) => [name, fieldOfColumn(type, name)?.id]));
    known.set(type, fields);
  }
  return fields;
}
