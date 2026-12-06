// @erp/records/testing: helpers for tests and tools (docs/contracts/records.md §7). Built by S015.
import type { TenantDb } from '@erp/db';
import type { RawRecordOptions, RecordRow, SchemaView, Values } from './contract.ts';
import { notBuilt } from './pending.ts';

/** records.md §7.1: one `json` type and one `table` type on `rt_sample`, fourteen fields each. */
export function sampleSchema(): SchemaView {
  throw notBuilt('sampleSchema', 'S015');
}

/** records.md §7.2: writes one row as it is given, without the store. */
export function insertRawRecord(
  _db: TenantDb,
  _typeId: string,
  _values: Values,
  _opts: RawRecordOptions = {},
): Promise<RecordRow> {
  throw notBuilt('insertRawRecord', 'S015');
}
