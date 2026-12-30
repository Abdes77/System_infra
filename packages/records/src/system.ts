// @erp/records/system: the policy that allows everything and reads under it inside a given
// transaction (docs/contracts/records.md §3.5), and the writes of the system on documents, which ask
// no policy (docs/design/part-15.md D7), and the sums of the ledger over its balances and its posted
// lines (docs/design/part-18.md D10). Only the files listed in docs/contracts/permissions.md may
// import it.
export {
  insertSystemRows,
  lockDocument,
  readChildren,
  replaceSystemRows,
  type SystemCtx,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from './store/documents.ts';
export {
  type BalanceDifference,
  balanceDifferences,
  type PostedSum,
  type PostedSumsQuery,
  postedSums,
} from './store/ledger-sums.ts';
export { forCaller } from './store/system-fields.ts';
export { type SystemReadCtx, type SystemReads, systemReads } from './store/system-read.ts';
export { systemPolicy } from './system.mts';
