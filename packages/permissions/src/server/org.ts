// The org unit store (design part 12, 2.5 and 5.4): the tree of a tenant's units and its
// closure table, written only here, one `commitChange` per save. Server only.
//
// `tenant.org_unit_closure` holds one row per (ancestor, descendant) pair, the row of each unit
// with itself included (depth 0); `depth` counts edges. Every write takes the per-tenant org lock
// before it reads the tree, so two saves of one tenant never interleave: no cycle, no stale
// closure, no lost limit check.
import {
  type Actor,
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ORG_DEPTH_MAX,
  ORG_LIMIT_DEFAULTS,
  ORG_UNIT_KINDS,
  type OrgLimits,
  type OrgUnit,
  type OrgUnitInput,
} from '../org.ts';

/** An update whose `version` is not the stored one. */
export class OrgConflictError extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'stale_version';
  constructor(message = 'the org unit was changed by someone else') {
    super(message);
    this.name = 'OrgConflictError';
  }
}

type SqlRunner = Pick<TenantWriteTx, 'query' | 'tenantId'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LANGUAGE_KEY = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const CODE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;
const NAME_ENTRIES_MAX = 20;
const NAME_LENGTH_MAX = 200;

// ---------- validation helpers (T12BS03 reuses them) ----------

/** A lower-case UUID. */
export const isOrgId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

/** A language map of 1 to 20 entries, each value a trimmed non-empty text of at most 200. */
export function isOrgName(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > NAME_ENTRIES_MAX) return false;
  return entries.every(
    ([key, text]) =>
      LANGUAGE_KEY.test(key) &&
      typeof text === 'string' &&
      text.length > 0 &&
      text.length <= NAME_LENGTH_MAX &&
      text.trim() === text,
  );
}

/** A unit code (also the shape of a group key). */
export const isOrgCode = (value: unknown): value is string =>
  typeof value === 'string' && CODE.test(value);

export const isOrgUnitKind = (value: unknown): boolean =>
  typeof value === 'string' && (ORG_UNIT_KINDS as readonly string[]).includes(value);

/** The tenant's value of one limit, or its default. */
export function orgLimit(limits: OrgLimits | undefined, key: keyof typeof ORG_LIMIT_DEFAULTS) {
  const value = limits?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : ORG_LIMIT_DEFAULTS[key];
}

/** Throws a `ValidationError` when there is any issue. */
export function refuse(issues: ValidationIssue[]): void {
  if (issues.length > 0) throw new ValidationError(issues);
}

/** True when `error` is the unique-index refusal (SQLSTATE 23505) of `constraint`. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: unknown; constraint_name?: unknown; message?: unknown };
  if (e.code !== '23505') return false;
  return (
    e.constraint_name === constraint ||
    (typeof e.message === 'string' && e.message.includes(constraint))
  );
}

/**
 * The per-tenant org lock: every write of units, memberships and groups takes it inside its
 * `commitChange` transaction before it reads anything of the tree. Held until the end of the
 * transaction.
 */
export async function lockOrg(tx: SqlRunner): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('tenant.org_units:' || $1, 0))`, [
    tx.tenantId,
  ]);
}

// ---------- reads ----------

const UNIT_COLUMNS = `id::text as id, parent_id::text as parent_id, kind, code, name,
  archived_at is not null as archived, version`;

interface UnitRow {
  id: string;
  parent_id: string | null;
  kind: string;
  code: string | null;
  name: Record<string, string>;
  archived: boolean;
  version: number;
  [key: string]: unknown;
}

const unitOf = (row: UnitRow): OrgUnit => ({
  id: row.id,
  parentId: row.parent_id,
  kind: row.kind,
  code: row.code,
  name: row.name,
  archived: row.archived,
  version: Number(row.version),
});

const unitJson = (unit: OrgUnit): JsonObject => ({ ...unit, name: { ...unit.name } });

async function unitById(tx: SqlRunner, id: string): Promise<OrgUnit | null> {
  const rows = await tx.query<UnitRow>(
    `select ${UNIT_COLUMNS} from tenant.org_units where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  return rows[0] ? unitOf(rows[0]) : null;
}

/** Every unit of the tenant, archived ones included, in creation order. */
export async function listOrgUnits(db: TenantDb): Promise<OrgUnit[]> {
  const rows = await db.read((tx) =>
    tx.query<UnitRow>(
      `select ${UNIT_COLUMNS} from tenant.org_units where tenant_id = $1::uuid
       order by created_at, id`,
      [tx.tenantId],
    ),
  );
  return rows.map(unitOf);
}

/** The level of a unit: 1 for a root (the number of its ancestors, itself included). */
async function levelOf(tx: SqlRunner, id: string): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.org_unit_closure
     where tenant_id = $1::uuid and descendant_id = $2::uuid`,
    [tx.tenantId, id],
  );
  return rows[0]?.n ?? 0;
}

/** Edges from a unit down to the deepest unit of its subtree (0 for a leaf). */
async function heightOf(tx: SqlRunner, id: string): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `select coalesce(max(depth), 0)::int as n from tenant.org_unit_closure
     where tenant_id = $1::uuid and ancestor_id = $2::uuid`,
    [tx.tenantId, id],
  );
  return rows[0]?.n ?? 0;
}

async function isInSubtree(tx: SqlRunner, root: string, id: string): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.org_unit_closure
     where tenant_id = $1::uuid and ancestor_id = $2::uuid and descendant_id = $3::uuid`,
    [tx.tenantId, root, id],
  );
  return rows.length > 0;
}

// ---------- closure writes ----------

/** A new unit: the parent's ancestor rows plus one, and the self row. */
async function closureAdd(tx: SqlRunner, id: string, parentId: string | null): Promise<void> {
  await tx.query(
    `insert into tenant.org_unit_closure (tenant_id, ancestor_id, descendant_id, depth)
     select $1::uuid, $2::uuid, $2::uuid, 0
     union all
     select $1::uuid, c.ancestor_id, $2::uuid, c.depth + 1 from tenant.org_unit_closure c
      where $3::uuid is not null and c.tenant_id = $1::uuid and c.descendant_id = $3::uuid`,
    [tx.tenantId, id, parentId],
  );
}

/**
 * A move of the subtree of `id` under `parentId` (null: to the root). Deletes the rows that
 * link the subtree to its old ancestors, not the rows inside it, then inserts the cross product
 * of the new parent's ancestors (its self row included) and the subtree, with summed depths.
 */
async function closureMove(tx: SqlRunner, id: string, parentId: string | null): Promise<void> {
  await tx.query(
    `delete from tenant.org_unit_closure c
      where c.tenant_id = $1::uuid
        and c.descendant_id in (select s.descendant_id from tenant.org_unit_closure s
                                 where s.tenant_id = $1::uuid and s.ancestor_id = $2::uuid)
        and c.ancestor_id not in (select s.descendant_id from tenant.org_unit_closure s
                                   where s.tenant_id = $1::uuid and s.ancestor_id = $2::uuid)`,
    [tx.tenantId, id],
  );
  if (parentId === null) return;
  await tx.query(
    `insert into tenant.org_unit_closure (tenant_id, ancestor_id, descendant_id, depth)
     select $1::uuid, a.ancestor_id, d.descendant_id, a.depth + d.depth + 1
       from tenant.org_unit_closure a, tenant.org_unit_closure d
      where a.tenant_id = $1::uuid and a.descendant_id = $3::uuid
        and d.tenant_id = $1::uuid and d.ancestor_id = $2::uuid`,
    [tx.tenantId, id, parentId],
  );
}

// ---------- the save ----------

/** The checks that need no database. */
export function orgUnitInputIssues(input: OrgUnitInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (input.id !== undefined && !isOrgId(input.id)) issues.push({ path: 'id', code: 'invalid_id' });
  if (input.parentId !== null && !isOrgId(input.parentId)) {
    issues.push({ path: 'parentId', code: 'invalid_id' });
  }
  if (!isOrgUnitKind(input.kind)) issues.push({ path: 'kind', code: 'unknown_kind' });
  if (!isOrgName(input.name)) issues.push({ path: 'name', code: 'invalid_name' });
  if (input.code !== undefined && input.code !== null && !isOrgCode(input.code)) {
    issues.push({ path: 'code', code: 'invalid_code' });
  }
  if (
    input.id !== undefined &&
    (typeof input.version !== 'number' || !Number.isSafeInteger(input.version))
  ) {
    issues.push({ path: 'version', code: 'version_required' });
  }
  return issues;
}

interface Saved {
  before: OrgUnit | null;
  after: OrgUnit;
}

/**
 * Creates (no `id`) or updates (`id` and `version`) one unit. On an update, an omitted `code` or
 * `archived` keeps the stored value. Refusals are a `ValidationError`; a stale `version` is an
 * `OrgConflictError`.
 */
export async function saveOrgUnit(
  db: TenantDb,
  actor: Actor,
  input: OrgUnitInput,
  options: { limits?: OrgLimits } = {},
): Promise<OrgUnit> {
  const creating = input.id === undefined;
  const id = input.id ?? newId();
  let before: OrgUnit | null = null;
  const saved = await commitChange<Saved>(db, {
    actor,
    action: creating ? 'org_unit.create' : 'org_unit.update',
    object: { kind: 'org_unit', id },
    authorize: async () => {},
    validate: async (tx) => {
      refuse(orgUnitInputIssues(input));
      await lockOrg(tx);
      const issues: ValidationIssue[] = [];
      if (creating) {
        const rows = await tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.org_units where tenant_id = $1::uuid`,
          [tx.tenantId],
        );
        if ((rows[0]?.n ?? 0) >= orgLimit(options.limits, 'org.unitsMax')) {
          issues.push({ path: 'id', code: 'out_of_range' });
        }
      } else {
        before = await unitById(tx, id);
        if (before === null) refuse([{ path: 'id', code: 'unknown_org_unit' }]);
        else if (before.version !== input.version) throw new OrgConflictError();
      }
      const code = input.code === undefined ? (before?.code ?? null) : input.code;
      if (code !== null) {
        const rows = await tx.query(
          `select 1 from tenant.org_units
            where tenant_id = $1::uuid and code = $2 and id <> $3::uuid`,
          [tx.tenantId, code, id],
        );
        if (rows.length > 0) issues.push({ path: 'code', code: 'code_taken' });
      }
      const parentChanges = creating || before?.parentId !== input.parentId;
      if (parentChanges && input.parentId !== null) {
        const parent = await unitById(tx, input.parentId);
        if (parent === null) {
          issues.push({ path: 'parentId', code: 'unknown_org_unit' });
        } else if (!creating && (await isInSubtree(tx, id, parent.id))) {
          issues.push({ path: 'parentId', code: 'cycle' });
        } else {
          const height = creating ? 0 : await heightOf(tx, id);
          if ((await levelOf(tx, parent.id)) + 1 + height > ORG_DEPTH_MAX) {
            issues.push({ path: 'parentId', code: 'too_deep' });
          } else if (parent.archived) {
            issues.push({ path: 'parentId', code: 'archived_org_unit' });
          }
        }
      } else if (parentChanges && !creating && 1 + (await heightOf(tx, id)) > ORG_DEPTH_MAX) {
        issues.push({ path: 'parentId', code: 'too_deep' });
      }
      refuse(issues);
    },
    apply: async (tx) => {
      const code = input.code === undefined ? (before?.code ?? null) : input.code;
      const archived = input.archived ?? before?.archived ?? false;
      let rows: UnitRow[];
      try {
        rows = before
          ? await tx.query<UnitRow>(
              `update tenant.org_units
                  set parent_id = $3::uuid, kind = $4, code = $5, name = $6::jsonb,
                      archived_at = case when $7::boolean then coalesce(archived_at, now()) end,
                      version = version + 1, updated_at = now()
                where tenant_id = $1::uuid and id = $2::uuid
                returning ${UNIT_COLUMNS}`,
              [
                tx.tenantId,
                id,
                input.parentId,
                input.kind,
                code,
                JSON.stringify(input.name),
                archived,
              ],
            )
          : await tx.query<UnitRow>(
              `insert into tenant.org_units
                 (tenant_id, id, parent_id, kind, code, name, archived_at, version)
               values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::jsonb,
                       case when $7::boolean then now() end, 1)
               returning ${UNIT_COLUMNS}`,
              [
                tx.tenantId,
                id,
                input.parentId,
                input.kind,
                code,
                JSON.stringify(input.name),
                archived,
              ],
            );
      } catch (error) {
        if (isUniqueViolation(error, 'org_units_code_key')) {
          refuse([{ path: 'code', code: 'code_taken' }]);
        }
        throw error;
      }
      const row = rows[0];
      if (!row) throw new Error(`org unit ${id} was not written`);
      if (!before) await closureAdd(tx, id, input.parentId);
      else if (before.parentId !== input.parentId) await closureMove(tx, id, input.parentId);
      return { before, after: unitOf(row) };
    },
    audit: (r) => ({ before: r.before && unitJson(r.before), after: unitJson(r.after) }),
    events: () => [{ topic: 'org_unit.changed', payload: { orgUnitId: id } }],
  });
  return saved.after;
}
