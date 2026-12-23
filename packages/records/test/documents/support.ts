// The invoice types the tests of the document tables use (docs/design/part-15.md 3.2): a small
// `company` json type and one type on each invoice table, every column mapped. `invoiceSchema`
// gives them as the record store takes them, `invoiceDoc` as the objects of a configuration
// document. Only a template may bring these types (configuration.md §4.2): a test that publishes
// puts `invoiceDoc()` into a template layer, never into the tenant's own document.
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';

export interface InvoiceTypeIds {
  company: string;
  invoice: string;
  line: string;
  tax: string;
}
export const INVOICE_IDS: InvoiceTypeIds = {
  company: '0190a5e0-0000-7000-8000-0000000f0100',
  invoice: '0190a5e0-0000-7000-8000-0000000f0200',
  line: '0190a5e0-0000-7000-8000-0000000f0300',
  tax: '0190a5e0-0000-7000-8000-0000000f0400',
};

/** A field of a type on a table: its key, type and column, and what else it has. */
export type Spec = [key: string, type: FieldDef['type'], column: string, more?: Partial<FieldDef>];
export const choice = (...ids: string[]): Partial<FieldDef> => ({
  options: ids.map((id) => ({ id })),
});
export const plain = (type: FieldDef['type'], ...columns: string[]): Spec[] =>
  columns.map((c) => [c, type, c]);
const required = { required: true };
const indexed = { indexed: true };

const invoiceFields = (ids: InvoiceTypeIds): Spec[] => [
  ['kind', 'choice', 'kind', choice('invoice', 'credit_note')],
  ['status', 'choice', 'status', choice('draft', 'posted', 'reversed')],
  ['number', 'text', 'number'],
  // A `legalEntity` field once that type is there (T14F); T15DS06 changes this line.
  ['legal_entity', 'reference', 'legal_entity_id', required],
  ['customer', 'reference', 'customer_id', { ...indexed, targetTypeId: ids.company }],
  ['credits', 'reference', 'credits_id', { ...indexed, targetTypeId: ids.invoice }],
  ...plain('date', 'issue_date', 'delivery_date', 'due_date'),
  ...plain('text', 'currency', 'buyer_reference', 'order_reference'),
  ['note', 'longText', 'note'],
  ...plain('text', 'buyer_name', 'buyer_vat_number', 'buyer_registration_number'),
  ...plain('text', 'buyer_country', 'buyer_peppol_id'),
  ['buyer_address', 'longText', 'buyer_address'],
  ['buyer_email', 'email', 'buyer_email'],
  ...plain('text', 'seller_name', 'seller_vat_number', 'seller_registration_number'),
  ...plain('text', 'seller_country', 'seller_peppol_id', 'payment_account', 'payment_reference'),
  ['seller_address', 'longText', 'seller_address'],
  ['exchange_rate', 'number', 'exchange_rate'],
  ...plain('money', 'net_total', 'tax_total', 'total'),
  ...plain('money', 'net_total_base', 'tax_total_base', 'total_base'),
  ...plain('money', 'paid_amount', 'credited_amount', 'open_amount'),
  ['payment_state', 'choice', 'payment_state', choice('open', 'partial', 'paid')],
  ['render_state', 'choice', 'render_state', choice('pending', 'done', 'failed')],
  ['delivery_state', 'choice', 'delivery_state', choice('sending', 'sent', 'delivered', 'failed')],
  ['posted_at', 'dateTime', 'posted_at'],
  ['posted_by', 'user', 'posted_by'],
];

const parentField = (ids: InvoiceTypeIds, more: Partial<FieldDef> = {}): Spec => [
  'invoice',
  'reference',
  'invoice_id',
  { ...indexed, targetTypeId: ids.invoice, onDelete: 'cascade', ...more },
];

const lineFields = (ids: InvoiceTypeIds): Spec[] => [
  parentField(ids, required),
  ['position', 'number', 'position'],
  // The type `product` comes with the invoicing template (T15I).
  ['product', 'reference', 'product_id'],
  ['description', 'text', 'description', required],
  ['quantity', 'number', 'quantity', required],
  ['unit', 'choice', 'unit', choice('C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH')],
  ['unit_price', 'money', 'unit_price', required],
  ['discount_percent', 'number', 'discount_percent'],
  ['tax_code', 'text', 'tax_code'],
  ['supply', 'choice', 'supply', choice('goods', 'services')],
  ...plain('money', 'net_amount', 'net_base'),
  ['tax_category', 'text', 'tax_category'],
  ['tax_rate', 'number', 'tax_rate'],
  ['posted_tax_code', 'text', 'posted_tax_code'],
];

const taxFields = (ids: InvoiceTypeIds): Spec[] => [
  parentField(ids),
  ...plain('text', 'tax_code', 'category'),
  ['rate', 'number', 'rate'],
  ...plain('money', 'taxable', 'tax', 'taxable_base', 'tax_base'),
  ['exemption_code', 'text', 'exemption_code'],
  ['exemption_text', 'longText', 'exemption_text'],
];

/**
 * The id of the n-th field of a type: the type's id with `8` in the place of the version, so it is
 * never an id of `newId()`, and with the number behind it.
 */
const fieldId = (typeId: string, n: number): string =>
  `${typeId.slice(0, 14)}8${n.toString(16).padStart(3, '0')}${typeId.slice(18)}`;

/** A type on a table, its fields with ids of their own that stay the same. */
export function tableType(id: string, key: string, table: string, specs: Spec[]): RecordTypeDef {
  const fields = specs.map(
    ([fieldKey, type, column, more], i): FieldDef => ({
      id: fieldId(id, i + 1),
      key: fieldKey,
      type,
      column,
      ...more,
    }),
  );
  return { id, key, storage: 'table', table, fields };
}

/** A `json` type with a name alone, for references to point at. */
export function jsonType(id: string, key: string): RecordTypeDef {
  const name = fieldId(id, 1);
  return {
    id,
    key,
    storage: 'json',
    labelFieldId: name,
    fields: [{ id: name, key: 'name', type: 'text' }],
  };
}

/** A sound schema with the three invoice types and `company`. */
export function invoiceSchema(over: Partial<InvoiceTypeIds> = {}): SchemaView {
  const ids = { ...INVOICE_IDS, ...over };
  const invoice = tableType(ids.invoice, 'invoice', 'rt_invoice', invoiceFields(ids));
  return {
    types: [
      jsonType(ids.company, 'company'),
      { ...invoice, labelFieldId: fieldOf(invoice, 'number').id },
      tableType(ids.line, 'invoice_line', 'rt_invoice_line', lineFields(ids)),
      tableType(ids.tax, 'invoice_tax', 'rt_invoice_tax', taxFields(ids)),
    ],
  };
}

/** An object of a configuration document, as plain JSON. */
export interface DocObject {
  id: string;
  kind: 'record_type' | 'field';
  key: string;
  rev: number;
  body: Record<string, unknown>;
}

/** The types of `invoiceSchema` as the objects of a configuration document. */
export function invoiceDoc(ids: Partial<InvoiceTypeIds> = {}): DocObject[] {
  const name = (key: string) => ({ en: key.replaceAll('_', ' ') });
  return invoiceSchema(ids).types.flatMap(({ id, key, fields, ...type }): DocObject[] => [
    {
      id,
      kind: 'record_type',
      key,
      rev: 1,
      body: { name: name(key), pluralName: name(key), ...type },
    },
    ...fields.map(
      ({ id: field, key: fieldKey, options, ...rest }, i): DocObject => ({
        id: field,
        kind: 'field',
        key: fieldKey,
        rev: 1,
        body: {
          typeId: id,
          name: name(fieldKey),
          order: i + 1,
          ...rest,
          ...(options ? { options: options.map((o) => ({ id: o.id, label: name(o.id) })) } : {}),
        },
      }),
    ),
  ]);
}

/** The type with this key; throws when the schema has none. */
export function typeByKey(schema: SchemaView, key: string): RecordTypeDef {
  const type = schema.types.find((t) => t.key === key);
  if (!type) throw new Error(`no type ${key}`);
  return type;
}

/** The field with this key; throws when the type has none. */
export function fieldOf(type: RecordTypeDef, key: string): FieldDef {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key} on ${type.key}`);
  return field;
}
