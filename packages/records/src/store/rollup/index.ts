// @erp/records/rollup-maintenance: keeping stored totals (docs/design/part-32.md 2.9, track TS9B).
// This code reads every record of a type without a policy. The entry answers counts, never
// values: ids, states, positions and how many rows changed, no record value and no total. Only the
// maintenance code listed in tools/checks/rollup-importers.json may import it (the check
// `rollup-importers`); a request answers from stored totals through the record store.
export {
  ACTIVE,
  applyRecords,
  buildBatch,
  contributionSql,
  insertRollup,
  isActive,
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
  TotalsMismatch,
} from './maintain.ts';
export {
  checkMembers,
  checkRows,
  type Pass,
  type PassPosition,
  type RebuildReason,
  readPass,
  rebuildReasonOf,
  rebuildRollups,
  syncBatch,
  syncNeeded,
  TOTALS_CHECK_KEYS,
  TOTALS_CHECK_MEMBERS,
  TOTALS_IDLE_MINUTES,
} from './sync.ts';
