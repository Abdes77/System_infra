// @erp/db. This file holds the contract of docs/contracts/tenancy.md: implementations live in
// their own files and are re-exported from here.

export * from './contract.ts';

export { setDbRole } from './db-role.ts';
export {
  type IsolationDefect,
  type IsolationDefectCode,
  type IsolationProbeOptions,
  type IsolationReport,
  probeIsolation,
} from './isolation-probe.ts';
export { processOutbox } from './outbox.ts';
export { type AuthDb, authDb, pingDb, platformApi } from './platform-api.ts';
export { resolveTenant } from './resolve-tenant.ts';
export { assertSafeDbRole } from './role-safety.ts';
export { getTenantDb, purgeTenantData } from './tenant-db.ts';
export { commitChange, registerPreCommitCheck } from './write-path.ts';
