// @erp/db/storage: the storage state helpers of design part-02 2.15, for tests and tools. All of
// them work as the migrator, the only role that writes a state: a tenant's state through
// `commitChange` (tenancy.md §5.1: the one writable tenant transaction, with its audit row and
// event), the default of one tenant database by a plain statement (`storage.defaults` is not a
// tenant table). The product reads the state from `tx.storage` and `currentTenantStorage()`.
// Also the exclusive records lock of a tenant and the changes that run behind it (tenant-lock.ts).
import type { RecordStorage } from './contract.ts';
import type { Env } from './env.ts';
import { openTenantPool, tenantDbFor, tenantStatement } from './tenant-db.ts';
import { commitChange } from './write-path.ts';

export {
  type Commit,
  type CommitFencedOptions,
  type CommitRetryingOptions,
  commitFenced,
  commitRetrying,
  type Fenced,
  FenceNotGrantedError,
  lockTenantRecords,
  recordsLockKey,
} from './tenant-lock.ts';

const TENANT_STATES: readonly string[] = ['legacy', 'copying', 'split'] satisfies RecordStorage[];
/** A database default is never `copying`: that state belongs to one tenant being moved. */
export type RecordStorageDefault = Exclude<RecordStorage, 'copying'>;
const DEFAULT_STATES: readonly string[] = ['legacy', 'split'] satisfies RecordStorageDefault[];

const UPSERT_STATE = `insert into tenant.storage_state (tenant_id, key, value, updated_at)
  values ($1::uuid, 'records', $2, now())
  on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`;
const DELETE_STATE = `delete from tenant.storage_state
  where tenant_id = $1::uuid and key = 'records'`;

/**
 * Sets the records state of one tenant, or removes its row with `null` (the tenant then follows
 * the default of its database). One audit row `record_storage.set` and one event
 * `record_storage.changed` with payload `{ key: 'records', value }`.
 */
export async function setRecordStorage(
  tenantId: string,
  value: RecordStorage | null,
  env?: Env,
): Promise<void> {
  if (value !== null && !TENANT_STATES.includes(value)) {
    throw new TypeError(`setRecordStorage: "${String(value)}" is not a record storage state`);
  }
  const db = tenantDbFor(tenantId, 'migrator', env);
  await commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'record-storage' },
    action: 'record_storage.set',
    object: { kind: 'tenant_storage', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      if (value === null) await tx.query(DELETE_STATE, [tx.tenantId]);
      else await tx.query(UPSERT_STATE, [tx.tenantId, value]);
    },
    audit: () => ({ key: 'records', value }),
    events: () => [{ topic: 'record_storage.changed', payload: { key: 'records', value } }],
  });
}

/** The records default of one tenant database (`storage.defaults`, key `records`). */
export async function recordStorageDefault(
  databaseId: string,
  env?: Env,
): Promise<RecordStorageDefault> {
  const rows = await tenantStatement(
    await openTenantPool(databaseId, 'migrator', env),
    databaseId,
    'migrator',
    env,
    `select value from storage.defaults where key = 'records'`,
  );
  const value = rows[0]?.value;
  if (typeof value !== 'string' || !DEFAULT_STATES.includes(value)) {
    throw new Error(`unknown record storage default "${String(value)}"`);
  }
  return value as RecordStorageDefault;
}

/** Sets the records default of one tenant database; tenants without a row follow it. */
export async function setRecordStorageDefault(
  databaseId: string,
  value: RecordStorageDefault,
  env?: Env,
): Promise<void> {
  if (!DEFAULT_STATES.includes(value)) {
    throw new TypeError(`setRecordStorageDefault: "${String(value)}" is not a database default`);
  }
  await tenantStatement(
    await openTenantPool(databaseId, 'migrator', env),
    databaseId,
    'migrator',
    env,
    `insert into storage.defaults (key, value, updated_at) values ('records', $1, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [value],
  );
}
