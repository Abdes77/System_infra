// @erp/records/rollup-maintenance: keeping stored totals (docs/design/part-32.md 2.9, track TS9B).
// This code reads every record of a type without a policy. The entry answers counts, never
// values: ids, states, positions and how many rows changed, no record value and no total. Only the
// maintenance code listed in tools/checks/rollup-importers.json may import it (the check
// `rollup-importers`); a request answers from stored totals through the record store.
export {
  applyRecords,
  buildBatch,
  contributionSql,
  insertRollup,
  isDataError,
  lockTotals,
  markUnneeded,
  purgeBatch,
  type StoredRollup,
  saveCheck,
  setRollupState,
  storedRollups,
  TOTALS_PURGE_BATCH,
  TOTALS_SAVING_FROM,
  TotalsBusy,
} from './maintain.ts';
