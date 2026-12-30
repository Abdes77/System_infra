// @erp/records/system: the policy that allows everything (docs/contracts/records.md §3.5), what
// server code asks inside a change of its own, and the writes of the system on documents, which ask
// no policy (docs/design/part-15.md D7). Only the files listed in docs/contracts/permissions.md may
// import it.
export { allowsInChange } from './store/actions.ts';
export {
  insertSystemRows,
  lockDocument,
  lockSystemRowByKey,
  lockSystemRowsByKey,
  readChildren,
  readSystemRows,
  replaceSystemRows,
  type SystemCtx,
  takePostingNumber,
  writeSystemColumns,
  writeSystemRows,
} from './store/documents.ts';
export { forCaller } from './store/system-fields.ts';
export { systemPolicy } from './system.mts';
