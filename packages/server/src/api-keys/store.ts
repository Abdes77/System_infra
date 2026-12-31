// The rows of `tenant.api_keys` (docs/design/part-09.md 2.10, 3.1, 4.2): reading them, the three
// writes, each one `commitChange`, and the move of `audited_until` inside the hourly summary's
// writes. Neither a key nor its hash is in an audit entry, an event or an
// error; `createApiKey` returns the key, the one time it exists outside the caller's hands.
import { API_KEYS_LIST_MAX } from '@erp/api-contract';
import { effectiveConfig, toSchemaView } from '@erp/config';
import {
  holderAttributes,
  type LoadedConfig,
  loadConfigInput,
  roleIdsIn,
  rolesOf,
} from '@erp/config/server';
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { type CoverIssue, coverIssues, type RoleDef } from '@erp/permissions';
import { createAttributeCache } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { effectivePolicy, type SchemaView } from '@erp/records/model';
import {
  conditionIssues,
  type PublishHolder,
  publishedHolder,
} from '../workflows/publish-check.ts';
import { mintApiKey } from './format.ts';

/** A key without anything of its secret but the last four characters. */
export interface ApiKeyInfo {
  id: string;
  name: string;
  roleId: string;
  last4: string;
  status: 'active' | 'revoked';
  expiresAt: Date | null;
  version: number;
  createdAt: Date;
  createdBy: string;
}

/** A key as the server reads it. `secretHash` never leaves the server. */
export interface ApiKeyRow extends ApiKeyInfo {
  /** Lower-case hex SHA-256 of the secret's text. */
  secretHash: string;
}

/** A write found another state than the one the caller read: `version` of the key, or `config`. */
export class ApiKeyConflictError extends Error {
  constructor(readonly reason: 'version' | 'config') {
    super(`the ${reason} changed meanwhile`);
    this.name = 'ApiKeyConflictError';
  }
}

const INFO = `id::text as id, name, role_id::text as role_id, last4, status, expires_at, version,
              created_at, created_by::text as created_by`;

type InfoColumns = {
  id: string;
  name: string;
  role_id: string;
  last4: string;
  status: 'active' | 'revoked';
  expires_at: Date | null;
  version: number;
  created_at: Date;
  created_by: string;
};

const infoOf = (row: InfoColumns): ApiKeyInfo => ({
  id: row.id,
  name: row.name,
  roleId: row.role_id,
  last4: row.last4,
  status: row.status,
  expiresAt: row.expires_at,
  version: row.version,
  createdAt: row.created_at,
  createdBy: row.created_by,
});

/**
 * One key of this tenant by its primary key, or null. Read on every request and never cached
 * (design 2.11): a revoked key stops at once.
 */
export async function readApiKey(db: TenantDb, keyId: string): Promise<ApiKeyRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<InfoColumns & { secret_hash: string }>(
      `select ${INFO}, secret_hash
         from tenant.api_keys
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, keyId],
    ),
  );
  return row ? { ...infoOf(row), secretHash: row.secret_hash } : null;
}

/** A key that still opens `/api/v1`: active and not past its end. */
export const USABLE = `status = 'active' and (expires_at is null or expires_at > now())`;

/**
 * The tenant's keys without their hashes, at most `API_KEYS_LIST_MAX`: those that still work first,
 * so keys past their end never push a working one off the list, then the other active ones, then
 * the revoked ones; each group newest first.
 */
export async function listApiKeys(db: TenantDb): Promise<ApiKeyInfo[]> {
  const rows = await db.read((tx) =>
    tx.query<InfoColumns>(
      `select ${INFO}
         from tenant.api_keys
        where tenant_id = $1::uuid
        order by (${USABLE}) desc, status = 'active' desc, created_at desc, id desc
        limit ${API_KEYS_LIST_MAX}`,
      [tx.tenantId],
    ),
  );
  return rows.map(infoOf);
}

/** The roles the tenant's keys that still work act with, each once. */
export async function rolesOfWorkingKeys(db: TenantDb): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ role_id: string }>(
      `select distinct role_id::text as role_id
         from tenant.api_keys where tenant_id = $1::uuid and ${USABLE}`,
      [tx.tenantId],
    ),
  );
  return rows.map((row) => row.role_id);
}

/** What the audit entry of each write holds. */
const auditOf = (key: ApiKeyInfo) => ({
  name: key.name,
  roleId: key.roleId,
  expiresAt: key.expiresAt?.toISOString() ?? null,
  last4: key.last4,
});

const eventOf = (topic: string, keyId: string) => [{ topic, payload: { keyId } }];

/** The checks stand in `apply`, or were made by the caller. */
const noCheck = async (): Promise<void> => {};

/**
 * Serialises the creates of one tenant for the rest of the transaction: two that each counted the
 * keys before the other's insert would together pass the limit.
 */
async function lockCreates(tx: SqlRunner, tenantId: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `api_keys.create:${tenantId}`,
  ]);
}

/**
 * The published configuration a create is judged with, read before its transaction: reading it
 * inside would take a second connection while the transaction holds one and waits for the lock.
 */
interface Judged {
  stack: LoadedConfig;
  schema: SchemaView;
  /** The role the key would act as; undefined when no live role has the id. */
  role: RoleDef | undefined;
}

async function judgedFor(tenantId: string, roleId: string): Promise<Judged> {
  const stack = await loadConfigInput(tenantId);
  const effective = effectiveConfig(stack);
  const schema = toSchemaView(effective);
  const [role] = rolesOf(effective, [roleId], () => schema);
  return { stack, schema, role };
}

/**
 * The rights the user holds now, in `stack`: the roles and the org attributes are read in the
 * transaction, never through the caches of the request path, which are up to 30 s old.
 */
async function holderNow(
  tx: TenantWriteTx,
  stack: LoadedConfig,
  userId: string,
): Promise<PublishHolder> {
  const inside: TenantDb = { tenantId: tx.tenantId, read: (fn) => fn(tx) };
  const attributes = await holderAttributes(stack, inside, userId, createAttributeCache());
  return publishedHolder(stack, await roleIdsIn(tx)(userId), userId, attributes);
}

/**
 * What of `role` the holder does not hold, as `workflowPublishIssues` judges a service role: the
 * cover with the policy as built (an effective one makes every computed field read-only, so even
 * a full administrator would not cover a writing role), the conditions with the policy as the
 * record store applies it (a computed field over a hidden one is hidden too).
 */
const missingOf = (holder: PublishHolder, role: RoleDef, schema: SchemaView): CoverIssue[] => [
  ...coverIssues(holder, role),
  ...conditionIssues({ ...holder, policy: effectivePolicy(holder.policy, schema) }, role),
];

/** The kinds, actions and grants of the issues, each once: never a type or field the caller may not see. */
function exceedsMessage(issues: readonly CoverIssue[]): string {
  const shown = issues.map(({ kind, action, grant }) => JSON.stringify({ kind, action, grant }));
  return `[${[...new Set(shown)].join(',')}]`;
}

export interface CreateApiKeyInput {
  id: string;
  name: string;
  roleId: string;
  expiresInDays?: number | undefined;
  /** How many active, unexpired keys the tenant may have (`api.keys_max`). */
  limit: number;
}

/**
 * Makes a key for the user of `actor` and returns it. Refused with `ForbiddenError` when that user
 * does not hold `manageMembers` now, and with `ValidationError` `role_not_found`,
 * `run_as_exceeds`, `too_many_keys` or `key_taken`. Everything is judged in the write's
 * transaction with the published configuration; when a publish moved it since it was read, the
 * whole call starts again once, then `ApiKeyConflictError` `config`. The support session, the
 * preview, the age of the sign-in and the name are the caller's checks.
 */
export async function createApiKey(
  db: TenantDb,
  actor: Actor,
  input: CreateApiKeyInput,
): Promise<{ id: string; key: string }> {
  try {
    return await createOnce(db, actor, input);
  } catch (error) {
    if (!(error instanceof ApiKeyConflictError)) throw error;
    return createOnce(db, actor, input);
  }
}

async function createOnce(
  db: TenantDb,
  actor: Actor,
  { id, name, roleId, expiresInDays, limit }: CreateApiKeyInput,
): Promise<{ id: string; key: string }> {
  const { userId } = actor;
  if (userId === null) throw new ForbiddenError();
  const { stack, schema, role } = await judgedFor(db.tenantId, roleId);
  const { key, secretHash, last4 } = mintApiKey(db.tenantId, id);
  let holder: PublishHolder;
  await commitChange(db, {
    actor,
    action: 'api_key.create',
    object: { kind: 'api_key', id },
    async authorize(tx) {
      await lockCreates(tx, tx.tenantId);
      // `for share`: a publish that comes now waits until this key is written.
      const [state] = await tx.query<{ published_version: number }>(
        `select published_version from tenant.config_state where tenant_id = $1::uuid for share`,
        [tx.tenantId],
      );
      if (Number(state?.published_version) !== stack.version) {
        throw new ApiKeyConflictError('config');
      }
      holder = await holderNow(tx, stack, userId);
      if (holder.grants.manageMembers !== true) throw new ForbiddenError();
    },
    async validate(tx) {
      if (!role) throw new ValidationError([{ path: 'roleId', code: 'role_not_found' }]);
      const missing = missingOf(holder, role, schema);
      if (missing.length > 0) {
        throw new ValidationError([
          { path: 'roleId', code: 'run_as_exceeds', message: exceedsMessage(missing) },
        ]);
      }
      const [count] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.api_keys
          where tenant_id = $1::uuid and ${USABLE}`,
        [tx.tenantId],
      );
      if (Number(count?.n) >= limit) {
        throw new ValidationError([{ path: '', code: 'too_many_keys' }]);
      }
    },
    async apply(tx) {
      const [row] = await tx.query<InfoColumns>(
        `insert into tenant.api_keys
           (tenant_id, id, name, role_id, secret_hash, last4, expires_at, created_by)
         values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6,
                 now() + $7::int * interval '24 hours', $8::uuid)
         on conflict do nothing
         returning ${INFO}`,
        [tx.tenantId, id, name, roleId, secretHash, last4, expiresInDays ?? null, userId],
      );
      if (!row) throw new ValidationError([{ path: 'id', code: 'key_taken' }]);
      return infoOf(row);
    },
    audit: auditOf,
    events: () => eventOf('api_key.create', id),
  });
  return { id, key };
}

/** The key's row, locked for the rest of the transaction; `NotFoundError` when the tenant has none. */
async function lockedKey(tx: TenantWriteTx, id: string): Promise<ApiKeyInfo> {
  const [row] = await tx.query<InfoColumns>(
    `select ${INFO} from tenant.api_keys
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, id],
  );
  if (!row) throw new NotFoundError('unknown API key');
  return infoOf(row);
}

/**
 * Renames a key that is not revoked and returns its new version. `NotFoundError` for an unknown or
 * revoked key, `ApiKeyConflictError` `version` when `expectedVersion` is not the stored one.
 */
export async function renameApiKey(
  db: TenantDb,
  actor: Actor,
  { id, name, expectedVersion }: { id: string; name: string; expectedVersion: number },
): Promise<{ version: number }> {
  const { version } = await commitChange(db, {
    actor,
    action: 'api_key.rename',
    object: { kind: 'api_key', id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const before = await lockedKey(tx, id);
      if (before.status === 'revoked') throw new NotFoundError('unknown API key');
      if (before.version !== expectedVersion) throw new ApiKeyConflictError('version');
      await tx.query(
        `update tenant.api_keys set name = $3, version = version + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id, name],
      );
      return { ...before, name, version: before.version + 1 };
    },
    audit: auditOf,
    events: () => eventOf('api_key.rename', id),
  });
  return { version };
}

/** Thrown to roll back when the key is revoked already, so nothing is written. */
class AlreadyRevoked extends Error {}

/**
 * Revokes a key: its next request is refused, as every request reads the row. A key that is revoked
 * already stays as it is and nothing is written; `NotFoundError` for an unknown one.
 */
export async function revokeApiKey(db: TenantDb, actor: Actor, id: string): Promise<void> {
  try {
    await commitChange(db, {
      actor,
      action: 'api_key.revoke',
      object: { kind: 'api_key', id },
      authorize: noCheck,
      validate: noCheck,
      async apply(tx) {
        const before = await lockedKey(tx, id);
        if (before.status === 'revoked') throw new AlreadyRevoked();
        await tx.query(
          `update tenant.api_keys
              set status = 'revoked', revoked_at = now(), revoked_by = $3::uuid,
                  version = version + 1
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, actor.userId],
        );
        return before;
      },
      audit: auditOf,
      events: () => eventOf('api_key.revoke', id),
    });
  } catch (error) {
    if (!(error instanceof AlreadyRevoked)) throw error;
  }
}

/** Every key of the tenant, whatever its status and without a limit, for the hourly summary. */
export async function keysToAudit(db: TenantDb): Promise<{ id: string; auditedUntil: Date }[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string; audited_until: Date }>(
      `select id::text as id, audited_until
         from tenant.api_keys
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return rows.map((row) => ({ id: row.id, auditedUntil: row.audited_until }));
}

/**
 * Moves the key's `audited_until` to the hour after `hour`, only while it is still at or before it;
 * false when the hour was already done. The row lock makes a second transaction wait and then see
 * the move. `version` stays: nothing a manager edits changes.
 */
export async function advanceAudited(
  tx: TenantWriteTx,
  keyId: string,
  hour: Date,
): Promise<boolean> {
  const rows = await tx.query(
    `update tenant.api_keys
        set audited_until = $3::timestamptz + interval '1 hour'
      where tenant_id = $1::uuid and id = $2::uuid and audited_until <= $3::timestamptz
      returning 1`,
    [tx.tenantId, keyId, hour.toISOString()],
  );
  return rows.length > 0;
}
