// Schemas and rows made for the pure ledger tests; no database.
import { newId } from '@erp/db/id';
import type { FieldDef, RecordRow, RecordTypeDef, SchemaView, Values } from '@erp/records';
import { type LedgerTypes, requireLedgerTypes } from '../../src/ledger/context.ts';

export const REQUIRED = {
  ledger_account: ['number', 'name', 'kind', 'report_line', 'active', 'pack'],
  ledger_entry: (
    'kind status number legal_entity entry_date description source source_id source_ref ' +
    'reverses reversed_by currency total posted_at posted_by'
  ).split(' '),
  ledger_line: (
    'entry position account description debit credit cost_center project partner vat_number ' +
    'tax_code legal_entity entry_date entry_kind entry_number posted balance vat_role'
  ).split(' '),
} as const;

const field = (key: string): FieldDef => ({ id: newId(), key, type: 'text' });

function type(key: string, fields: readonly string[], table?: string): RecordTypeDef {
  return {
    id: newId(),
    key,
    storage: table ? 'table' : 'json',
    ...(table ? { table } : {}),
    fields: fields.map(field),
  };
}

export function ledgerSchema(): SchemaView {
  return {
    types: [
      type(
        'ledger_account',
        [...REQUIRED.ledger_account, 'sru_code', 'tax_code', 'note'],
        'rt_ledger_account',
      ),
      type('ledger_entry', [...REQUIRED.ledger_entry, 'reference'], 'rt_ledger_entry'),
      type('ledger_line', [...REQUIRED.ledger_line, 'amount_currency'], 'rt_ledger_line'),
      type('ledger_cost_center', ['name', 'code', 'active']),
      type('ledger_project', ['name', 'code', 'active']),
    ],
  };
}

export const ledgerFixture = (): LedgerTypes => requireLedgerTypes(ledgerSchema());

export function row(typeId: string, values: Values): RecordRow {
  return {
    id: newId(),
    typeId,
    ownerId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: null,
    version: 1,
    values,
  };
}
