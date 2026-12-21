// The header rule that `records.importCsv`, `records.importStart` and the job `records.import`
// share since the T06C merge of main (`readHeader` of csv-import.ts; docs/design/part-07.md 2.21,
// 2.25 and section 6, attack 3): the column of a visible computed field (any mode) is dropped and
// named once in `notices`; a hidden field, computed or not, is an unknown column and is never
// named in a notice; a row read through the header never carries a computed field's value.
import type { FieldDef, RecordTypeDef, TypePolicy } from '@erp/records';
import { describe, expect, it } from 'vitest';
import { readHeader, readRow } from '../../src/procedures/csv-import.ts';

const ids = {
  name: '00000000-0000-4000-8000-000000000001',
  len: '00000000-0000-4000-8000-000000000002',
  total: '00000000-0000-4000-8000-000000000003',
  secret: '00000000-0000-4000-8000-000000000004',
  secretLen: '00000000-0000-4000-8000-000000000005',
};

const fields: FieldDef[] = [
  { id: ids.name, key: 'x_name', type: 'text' },
  { id: ids.len, key: 'x_len', type: 'number', computed: { formula: 'LEN({x_name})' } },
  {
    id: ids.total,
    key: 'x_total',
    type: 'money',
    computed: { formula: 'SUM(lines.amount)', stored: true },
  },
  { id: ids.secret, key: 'x_secret', type: 'text' },
  {
    id: ids.secretLen,
    key: 'x_secret_len',
    type: 'number',
    computed: { formula: 'LEN({x_secret})' },
  },
];
const type = { id: 'type-1', key: 'x_deal', storage: 'records', fields } as RecordTypeDef;

const allow = { allow: true } as TypePolicy['read'];
/** The importer's rule: both secret fields hidden. */
const rule: TypePolicy = {
  read: allow,
  create: allow,
  update: allow,
  delete: allow,
  hidden: [ids.secret, ids.secretLen],
  readonly: [],
};
const keyOf = new Map(fields.map((f) => [f.id, f.key] as const));

describe('readHeader and computed fields (T06C merge of main)', () => {
  it('drops every visible computed column, money parts included, and names each once', () => {
    const header = ['id', 'x_name', 'x_len', 'x_total', 'x_total_currency'];
    const { columns, errors, notices } = readHeader(type, rule, header);
    expect(errors).toEqual([]);
    expect(columns.map((c) => (c === null || c === 'id' ? c : c.field.key))).toEqual([
      'id',
      'x_name',
      null,
      null,
      null,
    ]);
    expect(notices).toEqual([
      { field: 'x_len', code: 'computed' },
      { field: 'x_total', code: 'computed' },
    ]);
    // A row read through this header holds the name only: never a computed value.
    const row = readRow(columns, ['', 'abc', '999', '5', 'EUR'], keyOf);
    expect(row.errors).toEqual([]);
    expect(row.values).toEqual({ [ids.name]: 'abc' });
  });

  it('a hidden computed column is an unknown column and no notice names a hidden field', () => {
    const { errors, notices } = readHeader(type, rule, ['x_name', 'x_secret_len', 'x_secret']);
    expect(errors).toEqual([
      { row: 1, field: 'x_secret_len', message: 'unknown_column' },
      { row: 1, field: 'x_secret', message: 'unknown_column' },
    ]);
    expect(notices).toEqual([]);
    expect(JSON.stringify(notices)).not.toContain('secret');
  });

  it('a computed column given twice is named once and refused as a duplicate', () => {
    const { errors, notices } = readHeader(type, rule, ['x_name', 'x_len', 'x_len']);
    expect(notices).toEqual([{ field: 'x_len', code: 'computed' }]);
    expect(errors).toEqual([{ row: 1, field: 'x_len', message: 'duplicate_column' }]);
  });
});
