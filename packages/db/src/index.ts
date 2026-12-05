// @erp/db. This file holds the contract of docs/contracts/tenancy.md as stubs: every function
// throws until the step named in its message replaces it (S009 to S012). Keep the names and
// signatures; move an implementation into its own file and re-export it from here.
import type {
  Change,
  DbRole,
  PlatformApi,
  PreCommitCheck,
  ProcessOutboxOptions,
  ProcessOutboxResult,
  ResolveTenantOptions,
  TenantDb,
  TenantRef,
} from './contract.ts';

export * from './contract.ts';

function notBuilt(name: string, step: string): never {
  throw new Error(`${name} is not built yet (step ${step})`);
}

/** Sets the role this process connects as when a call names none; `client` until called. */
export function setDbRole(_role: DbRole): void {
  notBuilt('setDbRole', 'S010');
}

/** The only way to tenant data: routes by `tenants.database_id`, cached. */
export function getTenantDb(_tenantId: string, _role?: DbRole): TenantDb {
  return notBuilt('getTenantDb', 'S010');
}

/** Hostname to tenant through `platform_api.resolve_host`; null when there is none. */
export function resolveTenant(
  _hostname: string,
  _opts?: ResolveTenantOptions,
): Promise<TenantRef | null> {
  return notBuilt('resolveTenant', 'S010');
}

/** Typed wrappers of the functions of schema `platform_api`. */
export function platformApi(_role?: DbRole): PlatformApi {
  return notBuilt('platformApi', 'S009');
}

/** Rejects with UnsafeDbRoleError when the connected role could see across tenants. */
export function assertSafeDbRole(_kind: 'client' | 'admin'): Promise<void> {
  return notBuilt('assertSafeDbRole', 'S010');
}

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
