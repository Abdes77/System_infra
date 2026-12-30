// The tables of the ledger (docs/design/part-18.md 3.1; migrations 1800 and 1802). The system and
// the operational columns of an entry and its lines are those the guard triggers are given:
// packages/records/test/documents/triggers.test.ts compares both. A column added after a template
// maps a table is `optional`.
import type { ColumnKind } from '../../contract.ts';
import type { TypedColumnDef, TypedTableDef } from '../typed-tables.ts';

const user = (kind: ColumnKind): TypedColumnDef => ({ kind });
const system = (kind: ColumnKind): TypedColumnDef => ({ kind, system: true });
const operational = (kind: ColumnKind): TypedColumnDef => ({
  kind,
  system: true,
  operational: true,
});

export const LEDGER_TABLES: TypedTableDef[] = [
  {
    table: 'rt_ledger_account',
    mapAll: true,
    columns: {
      number: user('text'),
      name: user('text'),
      kind: user('text'),
      report_line: user('text'),
      sru_code: { kind: 'text', default: '' },
      tax_code: user('text'),
      active: { kind: 'boolean', default: true },
      note: user('text'),
      /**
       * The country pack whose chart the account belongs to. No trigger guards who sets it. On a
       * save of a person it follows from the legal entity named in the save.
       */
      pack_id: { ...system('text'), missing: { path: 'legalEntityId', code: 'pack_required' } },
    },
  },
  {
    table: 'rt_ledger_entry',
    mapAll: true,
    document: { area: 'ledger', dateColumn: 'entry_date', entityColumn: 'legal_entity_id' },
    columns: {
      kind: system('text'),
      status: operational('text'),
      number: system('text'),
      legal_entity_id: user('uuid'),
      entry_date: user('date'),
      description: user('text'),
      reference: user('text'),
      source: system('text'),
      source_id: system('text'),
      source_ref: system('text'),
      reverses_id: system('uuid'),
      reversed_by_id: operational('uuid'),
      currency: system('text'),
      total: system('money'),
      posted_at: system('timestamptz'),
      posted_by: system('uuid'),
    },
  },
  {
    table: 'rt_ledger_line',
    mapAll: true,
    parent: { table: 'rt_ledger_entry', column: 'entry_id' },
    columns: {
      entry_id: user('uuid'),
      position: user('numeric'),
      account_id: user('uuid'),
      description: user('text'),
      debit: user('money'),
      credit: user('money'),
      /** The amount in a foreign currency; its code is in `amount_currency_currency`. */
      amount_currency: user('money'),
      cost_center_id: user('uuid'),
      project_id: user('uuid'),
      partner_id: user('uuid'),
      vat_number: user('text'),
      tax_code: user('text'),
      /** Copies of the entry, written when it is posted. */
      legal_entity_id: system('uuid'),
      entry_date: system('date'),
      entry_kind: system('text'),
      entry_number: system('text'),
      posted: system('boolean'),
      balance: system('money'),
      vat_role: system('text'),
    },
  },
];
