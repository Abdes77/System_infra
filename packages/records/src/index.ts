// @erp/records: the record store (docs/contracts/records.md §6). Server only.
import type { RecordStore, RecordStoreDeps } from './contract.ts';
import { notBuilt } from './pending.ts';

export { ForbiddenError, ValidationError } from '@erp/db';
export * from './contract.ts';

/** records.md §6.1. Built by S017 (read), S018 (totals) and S019 (write). */
export function createRecordStore(_deps: RecordStoreDeps): RecordStore {
  throw notBuilt('createRecordStore', 'S017');
}
