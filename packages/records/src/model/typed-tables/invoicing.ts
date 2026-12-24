// The invoice tables (docs/design/part-15.md 3.2; migrations 1512, 1514 and 1516). The system and the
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
const parent = { table: 'rt_invoice', column: 'invoice_id' };

export const INVOICING_TABLES: TypedTableDef[] = [
  {
    table: 'rt_invoice',
    mapAll: true,
    document: { area: 'sales', dateColumn: 'issue_date', entityColumn: 'legal_entity_id' },
    columns: {
      kind: system('text'),
      status: operational('text'),
      number: system('text'),
      legal_entity_id: user('uuid'),
      customer_id: user('uuid'),
      credits_id: system('uuid'),
      issue_date: user('date'),
      delivery_date: user('date'),
      due_date: user('date'),
      currency: user('text'),
      buyer_reference: user('text'),
      order_reference: user('text'),
      note: user('text'),
      buyer_name: user('text'),
      buyer_vat_number: user('text'),
      buyer_registration_number: user('text'),
      buyer_country: user('text'),
      buyer_peppol_id: user('text'),
      buyer_address: user('text'),
      buyer_email: user('text'),
      seller_name: system('text'),
      seller_vat_number: system('text'),
      seller_registration_number: system('text'),
      seller_country: system('text'),
      seller_peppol_id: system('text'),
      payment_account: system('text'),
      payment_reference: system('text'),
      seller_address: system('text'),
      exchange_rate: system('numeric'),
      net_total: system('money'),
      tax_total: system('money'),
      total: system('money'),
      net_total_base: system('money'),
      tax_total_base: system('money'),
      total_base: system('money'),
      paid_amount: operational('money'),
      credited_amount: operational('money'),
      open_amount: operational('money'),
      payment_state: operational('text'),
      render_state: operational('text'),
      delivery_state: operational('text'),
      posted_at: system('timestamptz'),
      posted_by: system('uuid'),
    },
  },
  {
    table: 'rt_invoice_line',
    mapAll: true,
    parent,
    columns: {
      invoice_id: user('uuid'),
      position: user('numeric'),
      product_id: user('uuid'),
      description: user('text'),
      quantity: user('numeric'),
      unit: user('text'),
      unit_price: user('money'),
      discount_percent: user('numeric'),
      /** The code a person chose; `posted_tax_code` is the one the tax rules decided. */
      tax_code: user('text'),
      supply: user('text'),
      net_amount: system('money'),
      net_base: system('money'),
      tax_category: system('text'),
      tax_rate: system('numeric'),
      posted_tax_code: system('text'),
      /** Where a service is performed: `supplier` or `customer`. */
      service_place: { kind: 'text', optional: true, default: 'supplier' },
    },
  },
  {
    table: 'rt_invoice_tax',
    rows: 'system',
    mapAll: true,
    parent,
    columns: {
      invoice_id: system('uuid'),
      tax_code: system('text'),
      category: system('text'),
      rate: system('numeric'),
      taxable: system('money'),
      tax: system('money'),
      taxable_base: system('money'),
      tax_base: system('money'),
      exemption_code: system('text'),
      exemption_text: system('text'),
    },
  },
];
