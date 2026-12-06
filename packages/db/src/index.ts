// @erp/db. This file holds the contract of docs/contracts/tenancy.md: functions still stubbed
// throw until the step named in their message replaces it (S011, S012). Keep the names and
// signatures; move an implementation into its own file and re-export it from here.
import type {
  Change,
  PreCommitCheck,
  ProcessOutboxOptions,
  ProcessOutboxResult,
  TenantDb,
} from './contract.ts';

export * from './contract.ts';

function notBuilt(name: string, step: string): never {
  throw new Error(`${name} is not built yet (step ${step})`);
}

export { setDbRole } from './db-role.ts';
export { platformApi } from './platform-api.ts';
export { resolveTenant } from './resolve-tenant.ts';
export { assertSafeDbRole } from './role-safety.ts';
export { getTenantDb } from './tenant-db.ts';

/** The one writable tenant transaction: authorize, checks, validate, apply, audit, outbox. */
export function commitChange<T>(_db: TenantDb, _change: Change<T>): Promise<T> {
  return notBuilt('commitChange', 'S011');
}

/** Adds a pre-commit check (none today); the returned function removes it again. */
export function registerPreCommitCheck(_check: PreCommitCheck): () => void {
  return notBuilt('registerPreCommitCheck', 'S011');
}

/** Delivers due outbox rows in batches; safe to run twice. */
export function processOutbox(_opts: ProcessOutboxOptions): Promise<ProcessOutboxResult> {
  return notBuilt('processOutbox', 'S012');
}
