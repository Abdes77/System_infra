// The ledger types the tests of the ledger tables use (docs/design/part-18.md 3.1): one type on
// each ledger table, every column mapped, and small `json` types for what they point at.
// `ledgerSchema` gives them as the record store takes them. Only a template may bring these types.
import type { FieldDef, SchemaView } from '../../src/contract.ts';
import { choice, fieldOf, jsonType, plain, type Spec, tableType } from '../documents/support.ts';

export const LEDGER_IDS = {
  company: '0190a5e0-0000-7000-8000-0000000f1000',
  account: '0190a5e0-0000-7000-8000-0000000f1100',
  entry: '0190a5e0-0000-7000-8000-0000000f1200',
  line: '0190a5e0-0000-7000-8000-0000000f1300',
  costCenter: '0190a5e0-0000-7000-8000-0000000f1400',
  project: '0190a5e0-0000-7000-8000-0000000f1500',
};
export type LedgerTypeIds = typeof LEDGER_IDS;

const required = { required: true };
const to = (targetTypeId: string, more: Partial<FieldDef> = {}): Partial<FieldDef> => ({
  indexed: true,
  targetTypeId,
  ...more,
});

const accountFields: Spec[] = [
  ['number', 'text', 'number', required],
  ['name', 'text', 'name', required],
  [
    'kind',
    'choice',
    'kind',
    { ...required, ...choice('asset', 'liability', 'equity', 'income', 'expense') },
  ],
  // A few of the report lines; the template offers them all.
  [
    'report_line',
    'choice',
    'report_line',
    { ...required, ...choice('bs.assets.cash', 'bs.vat.output', 'pl.revenue', 'pl.goods') },
  ],
  ...plain('text', 'sru_code', 'tax_code'),
  ['active', 'boolean', 'active'],
  ['note', 'longText', 'note'],
  ['pack', 'text', 'pack_id'],
];

const entryFields = (ids: LedgerTypeIds): Spec[] => [
  [
    'kind',
    'choice',
    'kind',
    choice('manual', 'opening', 'reversal', 'invoice', 'credit_note', 'payment', 'payment_void'),
  ],
  ['status', 'choice', 'status', choice('draft', 'posted', 'reversed')],
  ['number', 'text', 'number'],
  ['legal_entity', 'legalEntity', 'legal_entity_id', required],
  ['entry_date', 'date', 'entry_date', required],
  ['description', 'text', 'description', required],
  ...plain('text', 'reference', 'source', 'source_id', 'source_ref'),
  ['reverses', 'reference', 'reverses_id', to(ids.entry)],
  ['reversed_by', 'reference', 'reversed_by_id', to(ids.entry)],
  ['currency', 'text', 'currency'],
  ['total', 'money', 'total'],
  ['posted_at', 'dateTime', 'posted_at'],
  ['posted_by', 'user', 'posted_by'],
];

const lineFields = (ids: LedgerTypeIds): Spec[] => [
  ['entry', 'reference', 'entry_id', to(ids.entry, { ...required, onDelete: 'cascade' })],
  ['position', 'number', 'position'],
  ['account', 'reference', 'account_id', to(ids.account, required)],
  ['description', 'text', 'description'],
  ...plain('money', 'debit', 'credit', 'amount_currency'),
  ['cost_center', 'reference', 'cost_center_id', to(ids.costCenter)],
  ['project', 'reference', 'project_id', to(ids.project)],
  ['partner', 'reference', 'partner_id', to(ids.company)],
  ...plain('text', 'vat_number', 'tax_code'),
  ['legal_entity', 'legalEntity', 'legal_entity_id'],
  ['entry_date', 'date', 'entry_date'],
  ...plain('text', 'entry_kind', 'entry_number'),
  ['posted', 'boolean', 'posted'],
  ['balance', 'money', 'balance'],
  [
    'vat_role',
    'choice',
    'vat_role',
    choice('sales_base', 'sales_tax', 'purchase_base', 'purchase_tax'),
  ],
];

/** A sound schema with the three ledger types and what they point at. */
export function ledgerSchema(over: Partial<LedgerTypeIds> = {}): SchemaView {
  const ids = { ...LEDGER_IDS, ...over };
  const account = tableType(ids.account, 'ledger_account', 'rt_ledger_account', accountFields);
  const entry = tableType(ids.entry, 'ledger_entry', 'rt_ledger_entry', entryFields(ids));
  return {
    types: [
      jsonType(ids.company, 'company'),
      jsonType(ids.costCenter, 'ledger_cost_center'),
      jsonType(ids.project, 'ledger_project'),
      { ...account, labelFieldId: fieldOf(account, 'name').id },
      { ...entry, labelFieldId: fieldOf(entry, 'number').id },
      tableType(ids.line, 'ledger_line', 'rt_ledger_line', lineFields(ids)),
    ],
  };
}
