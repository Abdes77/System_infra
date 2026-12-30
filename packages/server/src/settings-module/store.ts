// The store of a tenant's module settings (track TSET, autobuild/SPEC.md Q37.122, Q37.125):
// reading a module's rows of `tenant.module_settings`, and setting or resetting one value. Ported
// from the owner's repository (THIRD_PARTY.md): `write` and `applySettingChanges` of
// packages/settings/src/server/store.ts and the row reading of `loadLayers` (rows.ts), adapted
// from the agency, segment and business scopes to the one tenant layer, from Drizzle and its
// history table to `TenantDb` and `commitChange` (the audit row is the history), from an
// advisory lock to the version rule below, and from a deleted row to a tombstone on reset.
//
// The version rule: `expectedVersion` null means "no row yet", a number the row's version (a
// tombstone's too). The database decides: a first value is an insert that does nothing when a
// row exists, and every later write is an update `where version = <expected>`; no row written is
// `SettingConflictError`. Two writes naming the same version: exactly one succeeds.
import {
  type Actor,
  commitChange,
  type Json,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  type SettingDeclaration,
  type StoredValue,
  sameValue,
  validateSetting,
} from '@erp/settings-registry';
import { PERSONAL_MODULE } from '../personal/settings.ts';
import { SettingConflictError, SettingNotEditableError, SettingNotFoundError } from './errors.ts';
import { moduleSettingsRegistry } from './registry.ts';

type SettingSqlRow = {
  key: string;
  value: unknown;
  version: number;
  updated_at: Date | string;
  cleared_at: Date | string | null;
};

const iso = (at: Date | string): string => (at instanceof Date ? at : new Date(at)).toISOString();

/**
 * The tenant's rows of one module, by key: key, value as stored, version, `updatedAt` (ISO) and
 * `cleared: true` for a tombstone. Nothing is checked here: the resolver checks every row.
 */
export async function readTenantValues(db: TenantDb, module: string): Promise<StoredValue[]> {
  const rows = await db.read((tx) =>
    tx.query<SettingSqlRow>(
      `select key, value, version, updated_at, cleared_at from tenant.module_settings
        where tenant_id = $1::uuid and module = $2
        order by key`,
      [tx.tenantId, module],
    ),
  );
  return rows.map((row) => ({
    key: row.key,
    value: row.cleared_at === null ? row.value : null,
    version: Number(row.version),
    updatedAt: iso(row.updated_at),
    ...(row.cleared_at === null ? {} : { cleared: true }),
  }));
}

/**
 * The declaration a tenant may change: unknown, or known to staff only → not found; not
 * `tenantEditable` → not editable.
 */
function editableDeclaration(module: string, key: string): SettingDeclaration {
  const declaration = moduleSettingsRegistry().find(module, key);
  if (declaration === undefined || declaration.staffOnly) throw new SettingNotFoundError();
  if (!declaration.tenantEditable) throw new SettingNotEditableError();
  return declaration;
}

/** A version no row can have is a conflict, never a database error. */
function assertVersion(expected: number | null): void {
  if (expected === null) return;
  if (!Number.isSafeInteger(expected) || expected < 1 || expected > 2_147_483_647) {
    throw new SettingConflictError();
  }
}

/** The row of one key, locked for the rest of the transaction; undefined when there is none. */
async function lockedRow(
  tx: TenantWriteTx,
  module: string,
  key: string,
): Promise<{ value: unknown; version: number; cleared: boolean } | undefined> {
  const [row] = await tx.query<{ value: unknown; version: number; cleared: boolean }>(
    `select value, version, cleared_at is not null as cleared from tenant.module_settings
      where tenant_id = $1::uuid and module = $2 and key = $3
      for update`,
    [tx.tenantId, module, key],
  );
  return row === undefined ? undefined : { ...row, version: Number(row.version) };
}

/** Thrown inside the change when nothing is to be written: rolls back, so no audit row. */
class NothingToWrite extends Error {
  constructor(readonly version: number | null) {
    super('nothing to write');
  }
}

const target = (module: string, key: string) => ({
  kind: 'module_setting',
  id: `${module}.${key}`,
});

/** The audit detail: what changed, and the values only when the setting is not sensitive. */
function auditDetail(
  declaration: SettingDeclaration,
  version: number,
  values: { before: unknown; after?: unknown },
): Json {
  const base = { module: declaration.module, key: declaration.key, version };
  if (declaration.sensitive) return { ...base, changed: true };
  return { ...base, ...values } as Json;
}

/**
 * The modules whose settings an open browser follows, each with the subject of the change feed that
 * tells every member of the tenant about a change (the shell listens to it).
 */
const FEED_SUBJECTS: ReadonlyMap<string, string> = new Map([[PERSONAL_MODULE, 'personal']]);

/** The event of a changed setting: which one and its version, never the value. */
function changedEvent(module: string, key: string, version: number): OutboxEvent {
  const subject = FEED_SUBJECTS.get(module);
  return {
    topic: 'settings.module.changed',
    payload: { module, key, version },
    ...(subject === undefined ? {} : { feed: { subject } }),
  };
}

export interface SetTenantValueInput {
  module: string;
  key: string;
  value: unknown;
  /** Null: no row yet. A number: the row's version, a tombstone's too. */
  expectedVersion: number | null;
}

/**
 * Sets the tenant's value of one setting. Refused: an unknown module or key
 * (`SettingNotFoundError`), a setting a tenant may not change (`SettingNotEditableError`), an
 * invalid value (`ValidationError`, one issue per problem, path `value.<path>`), a stale or
 * racing `expectedVersion` (`SettingConflictError`). The tidied value is stored. The same value
 * as the live row at the expected version writes nothing (`changed: false`); otherwise one
 * `commitChange`: the row at `version + 1`, audit `settings.module.set` on `<module>.<key>`,
 * event `settings.module.changed` with `{ module, key, version }`, for a module of `FEED_SUBJECTS`
 * with its feed subject.
 */
export async function setTenantValue(
  db: TenantDb,
  actor: Actor,
  input: SetTenantValueInput,
): Promise<{ version: number; changed: boolean }> {
  const declaration = editableDeclaration(input.module, input.key);
  const checked = validateSetting(declaration, input.value);
  if (!checked.ok) {
    throw new ValidationError(
      checked.problems.map((problem) => ({
        path: ['value', ...problem.path].join('.'),
        code: problem.code,
      })),
    );
  }
  assertVersion(input.expectedVersion);
  const { module, key } = declaration;
  const value = checked.value;
  const text = JSON.stringify(value);
  const expected = input.expectedVersion;
  let before: unknown = null;
  try {
    const version = await commitChange(db, {
      actor,
      action: 'settings.module.set',
      object: target(module, key),
      authorize: async () => {},
      validate: async (tx) => {
        const row = await lockedRow(tx, module, key);
        const live = row !== undefined && !row.cleared;
        before = live ? row.value : null;
        if (live && row.version === expected && sameValue(row.value, value)) {
          throw new NothingToWrite(row.version);
        }
      },
      apply: async (tx) => {
        if (expected === null) {
          const inserted = await tx.query<{ version: number }>(
            `insert into tenant.module_settings
               (tenant_id, module, key, value, cleared_at, version, updated_by, updated_at)
             values ($1::uuid, $2, $3, $4::jsonb, null, 1, $5::uuid, now())
             on conflict (tenant_id, module, key) do nothing
             returning version`,
            [tx.tenantId, module, key, text, actor.userId],
          );
          if (inserted.length === 0) throw new SettingConflictError();
          return 1;
        }
        const [updated] = await tx.query<{ version: number }>(
          `update tenant.module_settings
              set value = $4::jsonb, cleared_at = null, version = version + 1,
                  updated_by = $5::uuid, updated_at = now()
            where tenant_id = $1::uuid and module = $2 and key = $3 and version = $6
            returning version`,
          [tx.tenantId, module, key, text, actor.userId, expected],
        );
        if (updated === undefined) throw new SettingConflictError();
        return Number(updated.version);
      },
      audit: (version) => auditDetail(declaration, version, { before, after: value }),
      events: (version) => [changedEvent(module, key, version)],
    });
    return { version, changed: true };
  } catch (error) {
    if (error instanceof NothingToWrite) {
      return { version: error.version as number, changed: false };
    }
    throw error;
  }
}

export interface ResetTenantValueInput {
  module: string;
  key: string;
  /** The row's version, a tombstone's too. */
  expectedVersion: number;
}

/**
 * Resets the tenant's value of one setting to what applies without it. Same refusals and version
 * rule as `setTenantValue`. The row stays as a tombstone (`value` null, `cleared_at` now,
 * `version + 1`), so versions keep counting and an old `expectedVersion` cannot write after it;
 * an invalid stored row can be reset too. An absent or already cleared value writes nothing
 * (`removed: false`). Audit `settings.module.reset`, event `settings.module.changed`
 * as for a set.
 */
export async function resetTenantValue(
  db: TenantDb,
  actor: Actor,
  input: ResetTenantValueInput,
): Promise<{ removed: boolean }> {
  const declaration = editableDeclaration(input.module, input.key);
  assertVersion(input.expectedVersion);
  const { module, key } = declaration;
  const expected = input.expectedVersion;
  let before: unknown = null;
  try {
    await commitChange(db, {
      actor,
      action: 'settings.module.reset',
      object: target(module, key),
      authorize: async () => {},
      validate: async (tx) => {
        const row = await lockedRow(tx, module, key);
        if (row === undefined) throw new NothingToWrite(null);
        if (row.cleared) {
          if (row.version !== expected) throw new SettingConflictError();
          throw new NothingToWrite(row.version);
        }
        before = row.value;
      },
      apply: async (tx) => {
        const [updated] = await tx.query<{ version: number }>(
          `update tenant.module_settings
              set value = null, cleared_at = now(), version = version + 1,
                  updated_by = $4::uuid, updated_at = now()
            where tenant_id = $1::uuid and module = $2 and key = $3 and version = $5
              and cleared_at is null
            returning version`,
          [tx.tenantId, module, key, actor.userId, expected],
        );
        if (updated === undefined) throw new SettingConflictError();
        return Number(updated.version);
      },
      audit: (version) => auditDetail(declaration, version, { before }),
      events: (version) => [changedEvent(module, key, version)],
    });
    return { removed: true };
  } catch (error) {
    if (error instanceof NothingToWrite) return { removed: false };
    throw error;
  }
}
