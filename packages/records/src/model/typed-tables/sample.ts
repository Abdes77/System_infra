// The table of the sample schema (docs/contracts/records.md §1.2): one column per column kind.
import type { TypedTableDef } from '../typed-tables.ts';

export const SAMPLE_TABLES: TypedTableDef[] = [
  {
    table: 'rt_sample',
    columns: {
      c_text: { kind: 'text' },
      c_numeric: { kind: 'numeric' },
      c_money: { kind: 'money' },
      c_date: { kind: 'date' },
      c_timestamptz: { kind: 'timestamptz' },
      c_boolean: { kind: 'boolean' },
      c_jsonb: { kind: 'jsonb' },
      c_uuid: { kind: 'uuid' },
    },
  },
];
