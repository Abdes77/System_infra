// @erp/db. This file holds the contract of docs/contracts/tenancy.md: implementations live in
// their own files and are re-exported from here.

export * from './contract.ts';

export { currentDbRole, setDbRole } from './db-role.ts';
export { processOutbox } from './outbox.ts';
export { type AuthDb, authDb, platformApi } from './platform-api.ts';
export { resolveTenant } from './resolve-tenant.ts';
export { assertSafeDbRole } from './role-safety.ts';
export { getTenantDb, purgeTenantData, setTransactionLimitMs } from './tenant-db.ts';
export {
  commitChange,
  failEvent,
  markEventDone,
  recordEventDone,
  registerPreCommitCheck,
  settleEvents,
  writeEvent,
  writePointer,
} from './write-path.ts';
