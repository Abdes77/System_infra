// The tenant's offline settings (docs/design/part-21.md 2.4, 2.5, 2.7, 4.2; track T21B): the
// consent, the window and the roles (`tenant.offline_settings`, no row means "not allowed") and
// the working sets (`tenant.offline_working_sets`, one row per record type). Read through the
// request's tenant database; every write is one `commitChange` with its audit row and its event
// `offline.settings_changed`, which no job handles (Q21.28).
//
// A removed working set keeps its row with the filter `false` (`REMOVED`): migration 2100 gives
// `erp_client` no `delete` on the table (the client app never deletes offline rows), and `false`
// is no expression document, so no reader can take it for a filter. Every read of working sets
// goes through `listWorkingSets` or `LIVE`, which leave such rows out.
import { type ConfigStack, effectiveConfig, toSchemaView } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import {
  commitChange,
  type Json,
  type SqlRunner,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { filterIssue } from '@erp/records';
import { type Expr, parseExpr } from '@erp/records/expr';
import { effectivePolicy, type SchemaView } from '@erp/records/model';
import type { TenantContext } from '../middleware/context.ts';
import { knownRoles } from '../procedures/members.ts';
import { publishedHolder } from '../workflows/publish-check.ts';

/** The window when the tenant never set one (design 2.5). */
export const OFFLINE_MAX_DAYS_DEFAULT = 3;
/** The window's bounds in days: 13 is the change feed's cursor life (design 2.5). */
export const OFFLINE_MAX_DAYS_MIN = 1;
export const OFFLINE_MAX_DAYS_MAX = 13;
/** The most role ids the setting may name (the table's check). */
export const OFFLINE_ROLE_IDS_MAX = 100;
/** The bounds of a working set and of all of them together (design 2.7). */
export const OFFLINE_ROWS_MIN = 1;
export const OFFLINE_ROWS_MAX = 2000;
export const OFFLINE_TYPES_MAX = 20;
export const OFFLINE_ROWS_TOTAL_MAX = 5000;

/** The filter of a removed working set (see the head of this file). */
const REMOVED = 'false';
/** The condition that keeps the working sets that were not removed. */
export const LIVE = `filter is distinct from '${REMOVED}'::jsonb`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Text PostgreSQL does not store as given: a NUL character, or half of a surrogate pair (`text`
 * refuses the first and silently replaces the second, `jsonb` refuses both). A label or a filter
 * holding it is an issue of the input, never a failed statement (T21BS05).
 */
export function unstorableText(text: string): boolean {
  return text.includes('\u0000') || /\p{Cs}/u.test(text);
}

/** Whether a JSON value holds unstorable text anywhere, in a value or in a member name. */
function holdsUnstorable(value: unknown): boolean {
  if (typeof value === 'string') return unstorableText(value);
  if (Array.isArray(value)) return value.some(holdsUnstorable);
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([name, v]) => unstorableText(name) || holdsUnstorable(v));
}

export interface OfflineWorkingSet {
  typeId: string;
  /** Null: every record the user may read. */
  filter: Expr | null;
  maxRows: number;
}

export interface OfflineSettings {
  allowed: boolean;
  maxDays: number;
  /** Null: every member; `[]`: nobody. */
  roleIds: string[] | null;
  /** ISO, UTC; null while offline use is not allowed. */
  consentAt: string | null;
  workingSets: OfflineWorkingSet[];
}

export interface OfflineSettingsInput {
  allowed: boolean;
  maxDays: number;
  roleIds: string[] | null;
}

export interface WorkingSetInput {
  typeId: string;
  filter: unknown;
  maxRows: number;
}

/** What the audit row names of the settings, before and after a write. */
interface SettingsState {
  allowed: boolean;
  maxDays: number;
  roleIds: string[] | null;
}

type Tx = SqlRunner & { readonly tenantId: string };
type Ctx = Pick<TenantContext, 'db' | 'actor' | 'user' | 'config' | 'schema'>;

const DEFAULTS: SettingsState = {
  allowed: false,
  maxDays: OFFLINE_MAX_DAYS_DEFAULT,
  roleIds: null,
};

const iso = (v: unknown): string | null =>
  v === null || v === undefined
    ? null
    : (v instanceof Date ? v : new Date(String(v))).toISOString();

const outside = (n: number, min: number, max: number): boolean => n < min || n > max;

/** The tenant's working sets that were not removed, by type id. */
export async function listWorkingSets(tx: Tx): Promise<OfflineWorkingSet[]> {
  const rows = await tx.query<{ type_id: string; filter: unknown; max_rows: number }>(
    `select type_id::text as type_id, filter, max_rows from tenant.offline_working_sets
      where tenant_id = $1 and ${LIVE}
      order by type_id`,
    [tx.tenantId],
  );
  return rows.map((r) => ({
    typeId: r.type_id,
    filter: (r.filter ?? null) as Expr | null,
    maxRows: r.max_rows,
  }));
}

async function selectSettings(tx: Tx): Promise<OfflineSettings> {
  const [row] = await tx.query<{
    allowed: boolean;
    max_days: number;
    role_ids: string[] | null;
    consent_at: unknown;
  }>(
    `select allowed, max_days, role_ids::text[] as role_ids, consent_at
       from tenant.offline_settings where tenant_id = $1`,
    [tx.tenantId],
  );
  const workingSets = await listWorkingSets(tx);
  if (!row) return { ...DEFAULTS, consentAt: null, workingSets };
  return {
    allowed: row.allowed,
    maxDays: row.max_days,
    roleIds: row.role_ids === null ? null : [...row.role_ids].sort(),
    consentAt: iso(row.consent_at),
    workingSets,
  };
}

/** The tenant's settings; no row reads as not allowed, 3 days, every member, no consent. */
export function readSettings(ctx: Pick<TenantContext, 'db'>): Promise<OfflineSettings> {
  return ctx.db.read((tx) => selectSettings(tx));
}

/** The input of `writeSettings` checked: every issue at once, or the distinct sorted role ids. */
function checkSettings(ctx: Ctx, input: OfflineSettingsInput): string[] | null {
  const issues: ValidationIssue[] = [];
  if (outside(input.maxDays, OFFLINE_MAX_DAYS_MIN, OFFLINE_MAX_DAYS_MAX)) {
    issues.push({ path: 'maxDays', code: 'out_of_range' });
  }
  let roleIds: string[] | null = null;
  if (input.roleIds !== null) {
    const known = knownRoles(ctx, input.roleIds);
    roleIds = known.roleIds;
    if (roleIds.length > OFFLINE_ROLE_IDS_MAX) {
      issues.push({ path: 'roleIds', code: 'out_of_range' });
    }
    issues.push(...known.issues);
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return roleIds;
}

/**
 * Stores the consent, the window and the roles in one `commitChange`. `consent_at` and
 * `consent_by` are set when `allowed` turns true, kept while it stays true and cleared when it is
 * false; while `allowed` is false every active device of the tenant is revoked (reason
 * `settings`, `revoked_by` null) in the same transaction.
 */
export async function writeSettings(
  ctx: Ctx,
  input: OfflineSettingsInput,
): Promise<OfflineSettings> {
  const roleIds = checkSettings(ctx, input);
  const after: SettingsState = { allowed: input.allowed, maxDays: input.maxDays, roleIds };
  const userId = ctx.user.id;
  const result = await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'offline.settings_set',
    object: { kind: 'offline_settings', id: ctx.db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // The insert comes first, as in `device.settingsSet`: of two first writes that arrive
      // together, the second waits here until the first has committed and then takes the update,
      // so `before` is always what was stored when this write was applied.
      const inserted = await tx.query(
        `insert into tenant.offline_settings
           (tenant_id, allowed, max_days, role_ids, consent_at, consent_by, updated_at, updated_by)
         values ($1, $2::boolean, $3, $4::uuid[],
                 case when $2::boolean then now() end, case when $2::boolean then $5::uuid end,
                 now(), $5::uuid)
         on conflict (tenant_id) do nothing
         returning tenant_id`,
        [tx.tenantId, after.allowed, after.maxDays, after.roleIds, userId],
      );
      let before = DEFAULTS;
      if (inserted.length === 0) {
        const [row] = await tx.query<{
          allowed: boolean;
          max_days: number;
          role_ids: string[] | null;
        }>(
          `select allowed, max_days, role_ids::text[] as role_ids
             from tenant.offline_settings where tenant_id = $1 for update`,
          [tx.tenantId],
        );
        if (row) {
          before = {
            allowed: row.allowed,
            maxDays: row.max_days,
            roleIds: row.role_ids === null ? null : [...row.role_ids].sort(),
          };
        }
        // `allowed` on the right of `set` is the stored value before this update.
        await tx.query(
          `update tenant.offline_settings
              set allowed = $2::boolean, max_days = $3, role_ids = $4::uuid[],
                  consent_at = case when not $2::boolean then null
                                    when allowed then consent_at else now() end,
                  consent_by = case when not $2::boolean then null
                                    when allowed then consent_by else $5::uuid end,
                  updated_at = now(), updated_by = $5::uuid
            where tenant_id = $1`,
          [tx.tenantId, after.allowed, after.maxDays, after.roleIds, userId],
        );
      }
      let revoked = 0;
      if (!after.allowed) {
        const [row] = await tx.query<{ n: number }>(
          `with revoked as (
             update tenant.offline_devices
                set revoked_at = now(), revoked_by = null, revoked_reason = 'settings'
              where tenant_id = $1 and revoked_at is null
             returning 1)
           select count(*)::int as n from revoked`,
          [tx.tenantId],
        );
        revoked = row?.n ?? 0;
      }
      return { before, after, revoked, settings: await selectSettings(tx) };
    },
    audit: (r) => ({ before: { ...r.before }, after: { ...r.after } }),
    events: (r) => [
      {
        topic: 'offline.settings_changed',
        payload: { allowed: r.after.allowed, maxDays: r.after.maxDays, revoked: r.revoked },
      },
    ],
  });
  return result.settings;
}

/**
 * The fields of the type hidden from some reader: a field counts when any role of the published
 * configuration that may read the type lists it in its `hidden` (each role's policy as
 * `publishedHolder` builds it, made effective on the published schema as the record store
 * applies it: a computed field over a field hidden from the role, and a number dated by or counted
 * per one, are hidden too; T07D merge of main). A device of any member downloads the working set
 * through `records.list`, so the filter must name only fields every reader sees. The roles, the
 * policies and the schema all come from the one published stack read here, never partly from the
 * request's (a publish in between would mix two versions); the schema is answered with them so
 * the filter is checked against the same version.
 */
async function hiddenFromSomeReader(
  ctx: Ctx,
  typeId: string,
): Promise<{ hidden: Set<string>; schema: SchemaView }> {
  const published = await loadConfigInput(ctx.db.tenantId);
  const stack: ConfigStack = { layers: published.layers, doc: published.doc };
  const effective = effectiveConfig(stack);
  const schema = toSchemaView(effective);
  const hidden = new Set<string>();
  for (const role of effective.objects.filter((o) => o.kind === 'role')) {
    const built = publishedHolder(stack, [role.id], ctx.user.id, null).policy;
    const policy = effectivePolicy(built, schema);
    const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
    if (entry?.read?.allow !== true) continue;
    for (const id of Array.isArray(entry.hidden) ? entry.hidden : []) hidden.add(id);
  }
  return { hidden, schema };
}

/** The issues of a working set that do not depend on the other working sets. */
async function workingSetIssues(ctx: Ctx, input: WorkingSetInput): Promise<ValidationIssue[]> {
  const issues: ValidationIssue[] = [];
  const type = ctx.schema.types.find((t) => t.id === input.typeId);
  if (!type) {
    issues.push({ path: 'typeId', code: 'unknown_type' });
  } else if (input.filter !== null && holdsUnstorable(input.filter)) {
    // No expression document `jsonb` can hold, so none `parseExpr` is asked about.
    issues.push({ path: 'filter', code: 'invalid_shape' });
  } else if (input.filter !== null) {
    const { hidden, schema } = await hiddenFromSomeReader(ctx, type.id);
    // The type as published now: gone after a publish in between, it is unknown.
    const now = schema.types.find((t) => t.id === type.id);
    if (!now) {
      issues.push({ path: 'typeId', code: 'unknown_type' });
    } else {
      const reason = filterIssue(schema, now, input.filter, hidden);
      if (reason !== null) issues.push({ path: 'filter', code: reason });
    }
  }
  if (outside(input.maxRows, OFFLINE_ROWS_MIN, OFFLINE_ROWS_MAX)) {
    issues.push({ path: 'maxRows', code: 'out_of_range' });
  }
  return issues;
}

/** The working sets are counted and written under this lock (the pattern of `lockOrg`). */
async function lockWorkingSets(tx: Tx): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended('tenant.offline_working_sets:' || $1, 0))`,
    [tx.tenantId],
  );
}

async function workingSetOf(
  tx: Tx,
  typeId: string,
): Promise<{ filter: Expr | null; maxRows: number } | null> {
  const [row] = await tx.query<{ filter: unknown; max_rows: number }>(
    `select filter, max_rows from tenant.offline_working_sets
      where tenant_id = $1 and type_id = $2::uuid and ${LIVE}`,
    [tx.tenantId, typeId],
  );
  return row ? { filter: (row.filter ?? null) as Expr | null, maxRows: row.max_rows } : null;
}

/**
 * Stores the working set of a type in one `commitChange`: a type of the published schema, a
 * filter `records.list` would accept for every reader of the type (stored as `parseExpr` returned
 * it), 1 to 2,000 rows, and after the write at most 20 types and 5,000 rows in all. One
 * `VALIDATION` names every issue; nothing is written then.
 */
export async function setWorkingSet(
  ctx: Ctx,
  input: WorkingSetInput,
): Promise<OfflineWorkingSet[]> {
  const issues = await workingSetIssues(ctx, input);
  const filter = issues.length === 0 && input.filter !== null ? parseExpr(input.filter) : null;
  const after = { filter, maxRows: input.maxRows };
  const result = await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'offline.working_set_set',
    object: {
      kind: 'offline_working_set',
      id: UUID.test(input.typeId) ? input.typeId : ctx.db.tenantId,
    },
    authorize: async () => {},
    validate: async (tx) => {
      await lockWorkingSets(tx);
      const [others] = await tx.query<{ types: number; rows: number }>(
        `select count(*)::int as types, coalesce(sum(max_rows), 0)::int as rows
           from tenant.offline_working_sets
          where tenant_id = $1 and type_id::text <> $2 and ${LIVE}`,
        [tx.tenantId, input.typeId],
      );
      const all = [...issues];
      if ((others?.types ?? 0) + 1 > OFFLINE_TYPES_MAX) {
        all.push({ path: 'typeId', code: 'too_many_types' });
      }
      if ((others?.rows ?? 0) + input.maxRows > OFFLINE_ROWS_TOTAL_MAX) {
        all.push({ path: 'maxRows', code: 'too_many_rows' });
      }
      if (all.length > 0) throw new ValidationError(all);
    },
    apply: async (tx) => {
      const before = await workingSetOf(tx, input.typeId);
      await tx.query(
        `insert into tenant.offline_working_sets
           (tenant_id, type_id, filter, max_rows, updated_at, updated_by)
         values ($1, $2::uuid, $3::jsonb, $4, now(), $5::uuid)
         on conflict (tenant_id, type_id) do update
           set filter = excluded.filter, max_rows = excluded.max_rows,
               updated_at = now(), updated_by = excluded.updated_by`,
        [
          tx.tenantId,
          input.typeId,
          after.filter === null ? null : JSON.stringify(after.filter),
          after.maxRows,
          ctx.user.id,
        ],
      );
      return { before, workingSets: await listWorkingSets(tx) };
    },
    audit: (r) => ({ typeId: input.typeId, before: r.before, after }) as unknown as Json,
    events: () => [{ topic: 'offline.settings_changed', payload: { typeId: input.typeId } }],
  });
  return result.workingSets;
}

/** Raised inside the change when the type has no working set: the transaction writes nothing. */
class NoWorkingSet extends Error {}

/**
 * Removes the working set of a type in one `commitChange`. A type without one answers the list
 * and writes nothing (no audit row, no event).
 */
export async function removeWorkingSet(ctx: Ctx, typeId: string): Promise<OfflineWorkingSet[]> {
  if (!UUID.test(typeId)) return ctx.db.read((tx) => listWorkingSets(tx));
  try {
    const result = await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'offline.working_set_remove',
      object: { kind: 'offline_working_set', id: typeId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await lockWorkingSets(tx);
        const before = await workingSetOf(tx, typeId);
        if (!before) throw new NoWorkingSet();
        await tx.query(
          `update tenant.offline_working_sets
              set filter = '${REMOVED}'::jsonb, updated_at = now(), updated_by = $3::uuid
            where tenant_id = $1 and type_id = $2::uuid`,
          [tx.tenantId, typeId, ctx.user.id],
        );
        return { before, workingSets: await listWorkingSets(tx) };
      },
      audit: (r) => ({ typeId, before: r.before }) as unknown as Json,
      events: () => [{ topic: 'offline.settings_changed', payload: { typeId } }],
    });
    return result.workingSets;
  } catch (error) {
    if (error instanceof NoWorkingSet) return ctx.db.read((tx) => listWorkingSets(tx));
    throw error;
  }
}
