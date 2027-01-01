// The org unit store (design part 12, 2.5 and 5.4): the tree of a tenant's units and its
// closure table, the members' places in it and the groups of members, written only here, one
// `commitChange` per save. Server only.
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
  ATTRIBUTE_CACHE_MAX_ENTRIES,
  ATTRIBUTE_CACHE_TTL_MS,
  type Membership,
  type MembershipUnit,
  type MembershipUnitInput,
  ORG_ATTRIBUTES_CAP,
  ORG_DEPTH_MAX,
  ORG_GROUP_MEMBERS_MAX,
  ORG_LIMIT_DEFAULTS,
  ORG_UNIT_KINDS,
  type OrgLimits,
  type OrgUnit,
  type OrgUnitInput,
  type UserAttributes,
  type UserGroup,
  type UserGroupInput,
} from '../org.ts';
import type { OrgChange } from '../vars.ts';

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

/**
 * True when a jsonb column can hold the text: PostgreSQL refuses U+0000 and half of a surrogate
 * pair, and such a text must be refused as invalid, not fail in the database.
 */
function isStorableText(text: string): boolean {
  for (const character of text) {
    const point = character.codePointAt(0) ?? 0;
    if (point === 0 || (point >= 0xd800 && point <= 0xdfff)) return false;
  }
  return true;
}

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
      text.trim() === text &&
      isStorableText(text),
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

// ---------- who may move whom (permissions.md §2.15) ----------

/** The members a write changes the same of. */
export interface MovedMembers {
  userIds: readonly string[];
  changes: ReadonlySet<OrgChange>;
}

/** What a write of units, memberships or groups changes, as it is judged before it is written. */
export interface OrgMove {
  tx: SqlRunner;
  /**
   * Whom the write moves; asked at most once, and only by who needs it: a tenant none of whose roles
   * names a role variable reads nothing. The members whose own units and groups change, and those
   * who have them as colleagues or hold a unit above.
   */
  moved(): Promise<MovedMembers[]>;
  /**
   * The unit or group whose code or archived state changes: which one the company's directory gives a
   * person first, or at all, may change with it.
   */
  resorted?: { kind: 'org_unit' | 'user_group'; id: string };
}

/**
 * How a write by a person is judged. `ahead` runs in the transaction before the org lock is taken
 * (the lock of role assignments always goes first, so two writes never wait for each other);
 * `judge` under it, once the write is known to be valid and before anything is written. What either
 * throws refuses the write whole.
 */
export interface OrgJudge {
  ahead(tx: SqlRunner): Promise<void>;
  judge(move: OrgMove): Promise<void>;
}

/**
 * Those who have a member of one of `unitIds` or `groupIds` as a colleague by it, `except` left out:
 * who holds the unit, or one above it with the units below, and who is in the group.
 */
async function colleaguesBy(
  tx: SqlRunner,
  unitIds: readonly string[],
  groupIds: readonly string[],
  except: string,
): Promise<string[]> {
  if (unitIds.length + groupIds.length === 0) return [];
  const rows = await tx.query<{ user_id: string }>(
    `select u.user_id::text as user_id from tenant.user_org_units u
      where u.tenant_id = $1::uuid and u.user_id <> $4::uuid
        and (u.org_unit_id = any($2::uuid[])
             or (u.include_below and u.org_unit_id = any(array(
                   select c.ancestor_id from tenant.org_unit_closure c
                    where c.tenant_id = $1::uuid and c.descendant_id = any($2::uuid[])))))
     union
     select g.user_id::text from tenant.user_group_members g
      where g.tenant_id = $1::uuid and g.user_id <> $4::uuid and g.group_id = any($3::uuid[])`,
    [tx.tenantId, unitIds, groupIds, except],
  );
  return rows.map((r) => r.user_id);
}

/** Whom a change of one member's units and groups moves. */
async function movedByMembership(
  tx: SqlRunner,
  userId: string,
  before: Membership,
  after: Membership,
): Promise<MovedMembers[]> {
  const idsOf = (m: Membership) => m.units.map((u) => u.orgUnitId);
  const belowOf = (m: Membership) => m.units.filter((u) => u.includeBelow).map((u) => u.orgUnitId);
  const primaryOf = (m: Membership) => m.units.filter((u) => u.isPrimary).map((u) => u.orgUnitId);
  const units = changedIds(idsOf(before), idsOf(after));
  const below = changedIds(belowOf(before), belowOf(after));
  const primary = changedIds(primaryOf(before), primaryOf(after));
  const groups = changedIds(before.groupIds, after.groupIds);
  const changes = new Set<OrgChange>();
  if (units.length > 0) changes.add('units');
  if (below.length > 0) changes.add('below');
  if (primary.length > 0) changes.add('primary');
  if (groups.length > 0) changes.add('groups');
  if (changes.size === 0) return [];
  const others = await colleaguesBy(tx, units, groups, userId);
  return [
    { userIds: [userId], changes },
    { userIds: others, changes: new Set(['colleagues']) },
  ];
}

/** Whom a new list of a group's members moves: who comes or goes, and who stays beside them. */
function movedByGroup(before: readonly string[], after: readonly string[]): MovedMembers[] {
  const changed = changedIds(before, after);
  if (changed.length === 0) return [];
  const stays = new Set(after);
  return [
    { userIds: changed, changes: new Set(['groups']) },
    { userIds: before.filter((id) => stays.has(id)), changes: new Set(['colleagues']) },
  ];
}

/**
 * Whom a new parent of the unit `id` moves: who holds, with the units below, a unit that was above it
 * and is not afterwards, or the other way round. A new unit moves nobody: nothing is in it yet.
 */
async function movedByParent(
  tx: SqlRunner,
  id: string,
  parentId: string | null,
): Promise<MovedMembers[]> {
  const rows = await tx.query<{ user_id: string }>(
    `with was as (
       select c.ancestor_id as id from tenant.org_unit_closure c
        where c.tenant_id = $1::uuid and c.descendant_id = $2::uuid and c.ancestor_id <> $2::uuid),
     is_now as (
       select c.ancestor_id as id from tenant.org_unit_closure c
        where c.tenant_id = $1::uuid and c.descendant_id = $3::uuid)
     select distinct u.user_id::text as user_id from tenant.user_org_units u
      where u.tenant_id = $1::uuid and u.include_below
        and u.org_unit_id = any(array(
              (select id from was except select id from is_now)
              union
              (select id from is_now except select id from was)))`,
    [tx.tenantId, id, parentId],
  );
  return [{ userIds: rows.map((r) => r.user_id), changes: new Set(['below']) }];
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

/** What the checks of a save need to know about the new parent, read in one statement. */
interface ParentFacts {
  /** Null when the tenant has no unit `parentId`. */
  archived: boolean | null;
  /** Whether `parentId` is in the subtree of `id` (itself included): the move makes a cycle. */
  in_subtree: boolean;
  /** Edges from `id` down to the deepest unit of its subtree (0 for a leaf or a new unit). */
  height: number;
  /** The level of the parent: 1 for a root (the number of its ancestors, itself included). */
  level: number;
  [key: string]: unknown;
}

/**
 * The facts of `parentId` for a save of `id`. Each sub-select is uncorrelated, so it runs once
 * whatever the planner estimates. Exported for its tests.
 */
export async function parentFactsOf(
  tx: SqlRunner,
  id: string,
  parentId: string,
): Promise<ParentFacts> {
  const rows = await tx.query<ParentFacts>(
    `select
       (select u.archived_at is not null from tenant.org_units u
         where u.tenant_id = $1::uuid and u.id = $3::uuid) as archived,
       exists (select 1 from tenant.org_unit_closure c
                where c.tenant_id = $1::uuid and c.ancestor_id = $2::uuid
                  and c.descendant_id = $3::uuid) as in_subtree,
       (select coalesce(max(c.depth), 0)::int from tenant.org_unit_closure c
         where c.tenant_id = $1::uuid and c.ancestor_id = $2::uuid) as height,
       (select count(*)::int from tenant.org_unit_closure c
         where c.tenant_id = $1::uuid and c.descendant_id = $3::uuid) as level`,
    [tx.tenantId, id, parentId],
  );
  const row = rows[0];
  if (!row) throw new Error(`no facts for org unit ${parentId}`);
  return row;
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

// ---------- closure writes ----------
//
// Every statement reads each set of closure rows it needs once: an uncorrelated `array(...)` or
// a materialized CTE, never a sub-select the planner may run again for every row of another
// scan. The planner's estimate of a tenant's rows comes from statistics of the whole table, so
// in a database of many small tenants it expects one row where a large tenant has thousands;
// a nested loop on that estimate made a move cost the square of the tenant's closure rows.

/** A new unit: the parent's ancestor rows plus one, and the self row. Exported for its tests. */
export async function closureAdd(
  tx: SqlRunner,
  id: string,
  parentId: string | null,
): Promise<void> {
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
 * Exported for its tests.
 */
export async function closureMove(
  tx: SqlRunner,
  id: string,
  parentId: string | null,
): Promise<void> {
  await tx.query(
    `delete from tenant.org_unit_closure c
      where c.tenant_id = $1::uuid
        and c.descendant_id = any (array(
              select s.descendant_id from tenant.org_unit_closure s
               where s.tenant_id = $1::uuid and s.ancestor_id = $2::uuid))
        and c.ancestor_id <> all (array(
              select s.descendant_id from tenant.org_unit_closure s
               where s.tenant_id = $1::uuid and s.ancestor_id = $2::uuid))`,
    [tx.tenantId, id],
  );
  if (parentId === null) return;
  await tx.query(
    `with a as materialized (
       select ancestor_id, depth from tenant.org_unit_closure
        where tenant_id = $1::uuid and descendant_id = $3::uuid),
     d as materialized (
       select descendant_id, depth from tenant.org_unit_closure
        where tenant_id = $1::uuid and ancestor_id = $2::uuid)
     insert into tenant.org_unit_closure (tenant_id, ancestor_id, descendant_id, depth)
     select $1::uuid, a.ancestor_id, d.descendant_id, a.depth + d.depth + 1 from a cross join d`,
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
 * `OrgConflictError`. `judge` is asked of another
 * parent, code or archived state.
 */
export async function saveOrgUnit(
  db: TenantDb,
  actor: Actor,
  input: OrgUnitInput,
  options: { limits?: OrgLimits; judge?: OrgJudge } = {},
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
      await options.judge?.ahead(tx);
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
        // A new unit has no closure rows yet: never a cycle, height 0.
        const parent = await parentFactsOf(tx, id, input.parentId);
        if (parent.archived === null) {
          issues.push({ path: 'parentId', code: 'unknown_org_unit' });
        } else if (!creating && parent.in_subtree) {
          issues.push({ path: 'parentId', code: 'cycle' });
        } else if (parent.level + 1 + (creating ? 0 : parent.height) > ORG_DEPTH_MAX) {
          issues.push({ path: 'parentId', code: 'too_deep' });
        } else if (parent.archived) {
          issues.push({ path: 'parentId', code: 'archived_org_unit' });
        }
      } else if (parentChanges && !creating && 1 + (await heightOf(tx, id)) > ORG_DEPTH_MAX) {
        issues.push({ path: 'parentId', code: 'too_deep' });
      }
      refuse(issues);
      const archived = input.archived ?? before?.archived;
      const resorted = code !== before?.code || archived !== before?.archived;
      if (!creating && (parentChanges || resorted)) {
        await options.judge?.judge({
          tx,
          moved: async () => (parentChanges ? movedByParent(tx, id, input.parentId) : []),
          ...(resorted ? { resorted: { kind: 'org_unit' as const, id } } : {}),
        });
      }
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

// ---------- memberships and groups (T12BS03) ----------
//
// Which units each member belongs to (`tenant.user_org_units`) and the named groups of members
// (`tenant.user_groups`, `tenant.user_group_members`). Whether a user id is a member of the
// tenant is checked by the procedures; the store checks what its own tables hold. Every write
// that adds a unit, a group or a member takes the org lock before it reads.

const GROUP_KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** A group key: a lower-case letter, then up to 39 lower-case letters, digits or `_`. */
export const isGroupKey = (value: unknown): value is string =>
  typeof value === 'string' && GROUP_KEY.test(value);

const EMPTY_MEMBERSHIP: Membership = { units: [], groupIds: [] };

/** Distinct ids, ascending. */
const ascendingIds = (ids: Iterable<string>): string[] => [...new Set(ids)].sort();

const byUnitId = (x: MembershipUnit, y: MembershipUnit): number =>
  x.orgUnitId < y.orgUnitId ? -1 : x.orgUnitId > y.orgUnitId ? 1 : 0;

const membershipJson = (m: Membership): JsonObject => ({
  units: m.units.map((u) => ({ ...u })),
  groupIds: [...m.groupIds],
});

/** The ids in exactly one of the two sets, ascending: the groups joined or left. */
const changedIds = (before: readonly string[], after: readonly string[]): string[] => {
  const was = new Set(before);
  const is = new Set(after);
  return ascendingIds([
    ...before.filter((id) => !is.has(id)),
    ...after.filter((id) => !was.has(id)),
  ]);
};

const groupEvents = (groupIds: readonly string[]) =>
  groupIds.map((groupId) => ({ topic: 'user_group.changed', payload: { groupId } }));

/** Thrown inside a change that has nothing to write, so that it rolls back; caught by the caller. */
class NothingToWrite extends Error {}

interface MembershipUnitRow {
  org_unit_id: string;
  is_primary: boolean;
  include_below: boolean;
  [key: string]: unknown;
}

const membershipOf = (
  units: readonly MembershipUnitRow[],
  groupIds: Iterable<string>,
): Membership => ({
  units: units
    .map((r) => ({
      orgUnitId: r.org_unit_id,
      isPrimary: r.is_primary === true,
      includeBelow: r.include_below === true,
    }))
    .sort(byUnitId),
  groupIds: ascendingIds(groupIds),
});

async function readMembership(tx: SqlRunner, userId: string): Promise<Membership> {
  const units = await tx.query<MembershipUnitRow>(
    `select org_unit_id::text as org_unit_id, is_primary, include_below from tenant.user_org_units
      where tenant_id = $1::uuid and user_id = $2::uuid`,
    [tx.tenantId, userId],
  );
  const groups = await tx.query<{ group_id: string }>(
    `select group_id::text as group_id from tenant.user_group_members
      where tenant_id = $1::uuid and user_id = $2::uuid`,
    [tx.tenantId, userId],
  );
  return membershipOf(
    units,
    groups.map((g) => g.group_id),
  );
}

/** The user's units (ascending by `orgUnitId`) and groups; none for an id that is no UUID. */
export async function getMembership(db: TenantDb, userId: string): Promise<Membership> {
  if (!isOrgId(userId)) return { units: [], groupIds: [] };
  return db.read((tx) => readMembership(tx, userId));
}

const isOptionalBoolean = (value: unknown): boolean =>
  value === undefined || typeof value === 'boolean';

/** The checks of `setMembership` that need no database. */
function membershipInputIssues(
  userId: string,
  units: readonly MembershipUnitInput[],
  groupIds: readonly string[] | undefined,
  limits: OrgLimits | undefined,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isOrgId(userId)) issues.push({ path: 'userId', code: 'invalid_id' });
  if (!Array.isArray(units)) {
    issues.push({ path: 'units', code: 'invalid_value' });
  } else {
    const seen = new Set<string>();
    let primaries = 0;
    units.forEach((unit, i) => {
      const at = `units.${i}`;
      const id: unknown = typeof unit === 'object' && unit !== null ? unit.orgUnitId : undefined;
      if (!isOrgId(id)) issues.push({ path: `${at}.orgUnitId`, code: 'invalid_id' });
      else if (seen.has(id)) issues.push({ path: `${at}.orgUnitId`, code: 'duplicate_org_unit' });
      else seen.add(id);
      if (typeof unit !== 'object' || unit === null) return;
      if (!isOptionalBoolean(unit.isPrimary)) {
        issues.push({ path: `${at}.isPrimary`, code: 'invalid_value' });
      }
      if (!isOptionalBoolean(unit.includeBelow)) {
        issues.push({ path: `${at}.includeBelow`, code: 'invalid_value' });
      }
      if (unit.isPrimary === true) primaries += 1;
    });
    if (primaries > 1) issues.push({ path: 'units', code: 'primary_not_unique' });
    if (units.length > orgLimit(limits, 'org.unitsPerUser')) {
      issues.push({ path: 'units', code: 'out_of_range' });
    }
  }
  if (groupIds !== undefined) {
    if (!Array.isArray(groupIds)) {
      issues.push({ path: 'groupIds', code: 'invalid_value' });
    } else {
      groupIds.forEach((id, i) => {
        if (!isOrgId(id)) issues.push({ path: `groupIds.${i}`, code: 'invalid_id' });
      });
      // No member can be in more groups than the tenant may have.
      if (new Set(groupIds).size > orgLimit(limits, 'org.groupsMax')) {
        issues.push({ path: 'groupIds', code: 'out_of_range' });
      }
    }
  }
  return issues;
}

interface Replaced<T> {
  before: T;
  after: T;
}

/**
 * Replaces the user's units and, when `options.groupIds` is given, the user's groups, in one
 * change. `isPrimary` defaults to false, `includeBelow` to true. A unit or group that is archived
 * may be kept but not newly added. Refusals are a `ValidationError`.
 */
export async function setMembership(
  db: TenantDb,
  actor: Actor,
  userId: string,
  units: MembershipUnitInput[],
  options: { limits?: OrgLimits; groupIds?: string[]; judge?: OrgJudge } = {},
): Promise<Membership> {
  const { groupIds } = options;
  let before: Membership = EMPTY_MEMBERSHIP;
  /** What the user has afterwards; `before` is read by then. */
  const wanted = (): Membership => ({
    units: units
      .map((u) => ({
        orgUnitId: u.orgUnitId,
        isPrimary: u.isPrimary ?? false,
        includeBelow: u.includeBelow ?? true,
      }))
      .sort(byUnitId),
    groupIds: groupIds === undefined ? before.groupIds : ascendingIds(groupIds),
  });
  const saved = await commitChange<Replaced<Membership>>(db, {
    actor,
    action: 'org_membership.set',
    object: { kind: 'user', id: userId },
    authorize: async () => {},
    validate: async (tx) => {
      refuse(membershipInputIssues(userId, units, groupIds, options.limits));
      await options.judge?.ahead(tx);
      // Always under the lock (not only when a unit or group is added): two replaces of one
      // user's rows never interleave, so neither meets the other's rows half-written.
      await lockOrg(tx);
      before = await readMembership(tx, userId);
      const issues: ValidationIssue[] = [];
      const unitRows = await tx.query<{ id: string; archived: boolean }>(
        `select id::text as id, archived_at is not null as archived from tenant.org_units
          where tenant_id = $1::uuid and id = any($2::uuid[])`,
        [tx.tenantId, units.map((u) => u.orgUnitId)],
      );
      const unitArchived = new Map(unitRows.map((r) => [r.id, r.archived === true]));
      const keptUnits = new Set(before.units.map((u) => u.orgUnitId));
      units.forEach((unit, i) => {
        const archived = unitArchived.get(unit.orgUnitId);
        if (archived === undefined) {
          issues.push({ path: `units.${i}.orgUnitId`, code: 'unknown_org_unit' });
        } else if (archived && !keptUnits.has(unit.orgUnitId)) {
          issues.push({ path: `units.${i}.orgUnitId`, code: 'archived_org_unit' });
        }
      });
      if (groupIds !== undefined) {
        // `for share` waits for a group update in flight (which takes no org lock), so a group
        // archived concurrently is seen as archived.
        const groupRows = await tx.query<{ id: string; archived: boolean }>(
          `select id::text as id, archived_at is not null as archived from tenant.user_groups
            where tenant_id = $1::uuid and id = any($2::uuid[]) for share`,
          [tx.tenantId, ascendingIds(groupIds)],
        );
        const groupArchived = new Map(groupRows.map((r) => [r.id, r.archived === true]));
        const keptGroups = new Set(before.groupIds);
        const reported = new Set<string>();
        groupIds.forEach((id, i) => {
          if (reported.has(id)) return;
          reported.add(id);
          const archived = groupArchived.get(id);
          if (archived === undefined) {
            issues.push({ path: `groupIds.${i}`, code: 'unknown_group' });
          } else if (archived && !keptGroups.has(id)) {
            issues.push({ path: `groupIds.${i}`, code: 'archived_group' });
          }
        });
      }
      refuse(issues);
      await options.judge?.judge({
        tx,
        moved: () => movedByMembership(tx, userId, before, wanted()),
      });
    },
    apply: async (tx) => {
      const after = wanted();
      await tx.query(
        `delete from tenant.user_org_units where tenant_id = $1::uuid and user_id = $2::uuid`,
        [tx.tenantId, userId],
      );
      if (after.units.length > 0) {
        try {
          await tx.query(
            `insert into tenant.user_org_units
               (tenant_id, user_id, org_unit_id, is_primary, include_below)
             select $1::uuid, $2::uuid, u.id, u.is_primary, u.include_below
               from unnest($3::uuid[], $4::boolean[], $5::boolean[])
                 as u(id, is_primary, include_below)`,
            [
              tx.tenantId,
              userId,
              after.units.map((u) => u.orgUnitId),
              after.units.map((u) => u.isPrimary),
              after.units.map((u) => u.includeBelow),
            ],
          );
        } catch (error) {
          if (isUniqueViolation(error, 'user_org_units_primary_key')) {
            refuse([{ path: 'units', code: 'primary_not_unique' }]);
          }
          throw error;
        }
      }
      if (groupIds !== undefined) {
        await tx.query(
          `delete from tenant.user_group_members
            where tenant_id = $1::uuid and user_id = $2::uuid and not (group_id = any($3::uuid[]))`,
          [tx.tenantId, userId, after.groupIds],
        );
        await tx.query(
          `insert into tenant.user_group_members (tenant_id, group_id, user_id)
           select $1::uuid, g, $2::uuid from unnest($3::uuid[]) as g
           on conflict do nothing`,
          [tx.tenantId, userId, after.groupIds],
        );
      }
      return { before, after };
    },
    audit: (r) => ({ before: membershipJson(r.before), after: membershipJson(r.after) }),
    events: (r) => [
      { topic: 'org_membership.changed', payload: { userId } },
      ...groupEvents(changedIds(r.before.groupIds, r.after.groupIds)),
    ],
  });
  return saved.after;
}

/**
 * Deletes the user's units and group memberships in one change; writes nothing (no audit row)
 * when the user has none. `members.remove` calls it.
 */
export async function removeOrgMember(db: TenantDb, actor: Actor, userId: string): Promise<void> {
  try {
    await commitChange<Membership>(db, {
      actor,
      action: 'org_member.remove',
      object: { kind: 'user', id: userId },
      authorize: async () => {},
      validate: async (tx) => {
        refuse(isOrgId(userId) ? [] : [{ path: 'userId', code: 'invalid_id' }]);
        // Under the lock, a `setMembership` in flight finishes first: its rows are then all seen
        // and all deleted, never half of them.
        await lockOrg(tx);
        const current = await readMembership(tx, userId);
        if (current.units.length === 0 && current.groupIds.length === 0) {
          throw new NothingToWrite();
        }
      },
      apply: async (tx) => {
        const units = await tx.query<MembershipUnitRow>(
          `delete from tenant.user_org_units where tenant_id = $1::uuid and user_id = $2::uuid
           returning org_unit_id::text as org_unit_id, is_primary, include_below`,
          [tx.tenantId, userId],
        );
        const groups = await tx.query<{ group_id: string }>(
          `delete from tenant.user_group_members where tenant_id = $1::uuid and user_id = $2::uuid
           returning group_id::text as group_id`,
          [tx.tenantId, userId],
        );
        return membershipOf(
          units,
          groups.map((g) => g.group_id),
        );
      },
      audit: (before) => ({
        before: membershipJson(before),
        after: membershipJson(EMPTY_MEMBERSHIP),
      }),
      events: (before) => [
        { topic: 'org_membership.changed', payload: { userId } },
        ...groupEvents(before.groupIds),
      ],
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return;
    throw error;
  }
}

// ---------- groups ----------

const GROUP_COLUMNS = `g.id::text as id, g.key, g.name, g.archived_at is not null as archived,
  g.version, (select count(*)::int from tenant.user_group_members m
               where m.tenant_id = g.tenant_id and m.group_id = g.id) as member_count`;

interface GroupRow {
  id: string;
  key: string;
  name: Record<string, string>;
  archived: boolean;
  version: number;
  member_count: number;
  member_ids?: string[] | null;
  [key: string]: unknown;
}

const groupOf = (row: GroupRow): UserGroup => ({
  id: row.id,
  key: row.key,
  name: row.name,
  archived: row.archived === true,
  version: Number(row.version),
  memberCount: Number(row.member_count),
  ...(row.member_ids === undefined ? {} : { memberIds: ascendingIds(row.member_ids ?? []) }),
});

const groupJson = (group: UserGroup): JsonObject => {
  const { memberIds: _omitted, ...rest } = group;
  return { ...rest, name: { ...group.name } };
};

/**
 * Every group of the tenant, archived ones included, ordered by `key`, each with its
 * `memberCount`; `memberIds` (ascending) only when `withMembers` is true.
 */
export async function listGroups(
  db: TenantDb,
  options: { withMembers?: boolean } = {},
): Promise<UserGroup[]> {
  const members =
    options.withMembers === true
      ? `, (select coalesce(json_agg(m.user_id::text order by m.user_id), '[]'::json)
            from tenant.user_group_members m
           where m.tenant_id = g.tenant_id and m.group_id = g.id) as member_ids`
      : '';
  const rows = await db.read((tx) =>
    tx.query<GroupRow>(
      `select ${GROUP_COLUMNS}${members} from tenant.user_groups g
        where g.tenant_id = $1::uuid order by g.key collate "C"`,
      [tx.tenantId],
    ),
  );
  return rows.map(groupOf);
}

/** The checks of `saveGroup` that need no database. */
function groupInputIssues(input: UserGroupInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (input.id !== undefined && !isOrgId(input.id)) issues.push({ path: 'id', code: 'invalid_id' });
  if (!isGroupKey(input.key)) issues.push({ path: 'key', code: 'invalid_key' });
  if (!isOrgName(input.name)) issues.push({ path: 'name', code: 'invalid_name' });
  if (!isOptionalBoolean(input.archived)) issues.push({ path: 'archived', code: 'invalid_value' });
  if (
    input.id !== undefined &&
    (typeof input.version !== 'number' || !Number.isSafeInteger(input.version))
  ) {
    issues.push({ path: 'version', code: 'version_required' });
  }
  return issues;
}

/**
 * Creates (no `id`) or updates (`id` and `version`) one group. On an update, an omitted
 * `archived` keeps the stored value; archiving keeps the members. Refusals are a
 * `ValidationError`; a stale `version` is an `OrgConflictError`.
 */
export async function saveGroup(
  db: TenantDb,
  actor: Actor,
  input: UserGroupInput,
  options: { limits?: OrgLimits; judge?: OrgJudge } = {},
): Promise<UserGroup> {
  const creating = input.id === undefined;
  const id = input.id ?? newId();
  let before: UserGroup | null = null;
  const saved = await commitChange<{ before: UserGroup | null; after: UserGroup }>(db, {
    actor,
    action: creating ? 'user_group.create' : 'user_group.update',
    object: { kind: 'user_group', id },
    authorize: async () => {},
    validate: async (tx) => {
      refuse(groupInputIssues(input));
      await options.judge?.ahead(tx);
      const issues: ValidationIssue[] = [];
      if (creating) {
        await lockOrg(tx);
        const rows = await tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.user_groups where tenant_id = $1::uuid`,
          [tx.tenantId],
        );
        if ((rows[0]?.n ?? 0) >= orgLimit(options.limits, 'org.groupsMax')) {
          issues.push({ path: 'id', code: 'out_of_range' });
        }
      } else {
        // The row lock orders two updates of one group: the second sees the first's version.
        const rows = await tx.query<GroupRow>(
          `select ${GROUP_COLUMNS} from tenant.user_groups g
            where g.tenant_id = $1::uuid and g.id = $2::uuid for update of g`,
          [tx.tenantId, id],
        );
        before = rows[0] ? groupOf(rows[0]) : null;
        if (before === null) refuse([{ path: 'id', code: 'unknown_group' }]);
        else if (before.version !== input.version) {
          throw new OrgConflictError('the group was changed by someone else');
        }
      }
      const taken = await tx.query(
        `select 1 from tenant.user_groups where tenant_id = $1::uuid and key = $2 and id <> $3::uuid`,
        [tx.tenantId, input.key, id],
      );
      if (taken.length > 0) issues.push({ path: 'key', code: 'key_taken' });
      refuse(issues);
      if (before !== null && (input.archived ?? before.archived) !== before.archived) {
        await options.judge?.judge({
          tx,
          moved: async () => [],
          resorted: { kind: 'user_group', id },
        });
      }
    },
    apply: async (tx) => {
      const archived = input.archived ?? before?.archived ?? false;
      let rows: GroupRow[];
      try {
        rows = before
          ? await tx.query<GroupRow>(
              `update tenant.user_groups g
                  set key = $3, name = $4::jsonb,
                      archived_at = case when $5::boolean then coalesce(g.archived_at, now()) end,
                      version = g.version + 1, updated_at = now()
                where g.tenant_id = $1::uuid and g.id = $2::uuid
                returning ${GROUP_COLUMNS}`,
              [tx.tenantId, id, input.key, JSON.stringify(input.name), archived],
            )
          : await tx.query<GroupRow>(
              `insert into tenant.user_groups as g (tenant_id, id, key, name, archived_at, version)
               values ($1::uuid, $2::uuid, $3, $4::jsonb, case when $5::boolean then now() end, 1)
               returning ${GROUP_COLUMNS}`,
              [tx.tenantId, id, input.key, JSON.stringify(input.name), archived],
            );
      } catch (error) {
        if (isUniqueViolation(error, 'user_groups_key')) {
          refuse([{ path: 'key', code: 'key_taken' }]);
        }
        throw error;
      }
      const row = rows[0];
      if (!row) throw new Error(`user group ${id} was not written`);
      return { before, after: groupOf(row) };
    },
    audit: (r) => ({ before: r.before && groupJson(r.before), after: groupJson(r.after) }),
    events: () => [{ topic: 'user_group.changed', payload: { groupId: id } }],
  });
  return saved.after;
}

/**
 * Replaces the members of a group; answers them ascending. An archived group may lose members
 * but gains none. Refusals are a `ValidationError`.
 */
export async function setGroupMembers(
  db: TenantDb,
  actor: Actor,
  groupId: string,
  userIds: string[],
  options: { judge?: OrgJudge } = {},
): Promise<string[]> {
  let before: string[] = [];
  const saved = await commitChange<Replaced<string[]>>(db, {
    actor,
    action: 'user_group.members_set',
    object: { kind: 'user_group', id: groupId },
    authorize: async () => {},
    validate: async (tx) => {
      const issues: ValidationIssue[] = [];
      if (!isOrgId(groupId)) issues.push({ path: 'groupId', code: 'invalid_id' });
      if (!Array.isArray(userIds)) {
        issues.push({ path: 'userIds', code: 'invalid_value' });
      } else {
        userIds.forEach((id, i) => {
          if (!isOrgId(id)) issues.push({ path: `userIds.${i}`, code: 'invalid_id' });
        });
        if (new Set(userIds).size > ORG_GROUP_MEMBERS_MAX) {
          issues.push({ path: 'userIds', code: 'out_of_range' });
        }
      }
      refuse(issues);
      await options.judge?.ahead(tx);
      await lockOrg(tx);
      // `for share`: see a concurrent archive of the group (an update takes no org lock).
      const groups = await tx.query<{ archived: boolean }>(
        `select archived_at is not null as archived from tenant.user_groups
          where tenant_id = $1::uuid and id = $2::uuid for share`,
        [tx.tenantId, groupId],
      );
      const group = groups[0];
      if (!group) refuse([{ path: 'groupId', code: 'unknown_group' }]);
      const rows = await tx.query<{ user_id: string }>(
        `select user_id::text as user_id from tenant.user_group_members
          where tenant_id = $1::uuid and group_id = $2::uuid`,
        [tx.tenantId, groupId],
      );
      before = ascendingIds(rows.map((r) => r.user_id));
      const current = new Set(before);
      if (group?.archived === true && userIds.some((id) => !current.has(id))) {
        refuse([{ path: 'userIds', code: 'archived_group' }]);
      }
      await options.judge?.judge({
        tx,
        moved: async () => movedByGroup(before, ascendingIds(userIds)),
      });
    },
    apply: async (tx) => {
      const after = ascendingIds(userIds);
      await tx.query(
        `delete from tenant.user_group_members
          where tenant_id = $1::uuid and group_id = $2::uuid and not (user_id = any($3::uuid[]))`,
        [tx.tenantId, groupId, after],
      );
      await tx.query(
        `insert into tenant.user_group_members (tenant_id, group_id, user_id)
         select $1::uuid, $2::uuid, u from unnest($3::uuid[]) as u
         on conflict do nothing`,
        [tx.tenantId, groupId, after],
      );
      return { before, after };
    },
    audit: (r) => ({ before: [...r.before], after: [...r.after] }),
    events: () => [{ topic: 'user_group.changed', payload: { groupId } }],
  });
  return saved.after;
}

// ---------- user attributes and their cache (T12BS04) ----------
//
// The values a role condition's `user.*` variables stand for (design part 12, 2.7), read in one
// transaction, and a cache in front of them that behaves like the role cache (2.8;
// permissions.md §7.4). Archiving a unit or a group stops new assignments only, so archived
// units, descendants and groups count here.

/** At most this many ids per list: one over the cap, so "over" differs from "at" the cap. */
const ATTRIBUTE_LIST_LIMIT = ORG_ATTRIBUTES_CAP + 1;

const noAttributes = (): UserAttributes => ({
  orgUnits: [],
  orgUnitsBelow: [],
  groups: [],
  colleagues: [],
  primaryOrgUnit: null,
});

const copyAttributes = (a: UserAttributes): UserAttributes => ({
  orgUnits: [...a.orgUnits],
  orgUnitsBelow: [...a.orgUnitsBelow],
  groups: [...a.groups],
  colleagues: [...a.colleagues],
  primaryOrgUnit: a.primaryOrgUnit,
});

/**
 * All five values in one statement, so they come from one snapshot: the read transaction runs
 * at `read committed`, where separate statements could each see a different membership (say
 * `orgUnits` before a concurrent `setMembership` and `colleagues` after it), a mix that neither
 * state allows. Each list is ordered and stops at `$3` ids; `below` and `mine` are not capped,
 * so `colleagues` follows the full definition.
 */
const ATTRIBUTES_SQL = `with below as (
    select u.org_unit_id as id from tenant.user_org_units u
      where u.tenant_id = $1::uuid and u.user_id = $2::uuid
    union
    select c.descendant_id from tenant.user_org_units u
      join tenant.org_unit_closure c on c.tenant_id = u.tenant_id and c.ancestor_id = u.org_unit_id
      where u.tenant_id = $1::uuid and u.user_id = $2::uuid and u.include_below
  ), mine as (
    select g.group_id from tenant.user_group_members g
      where g.tenant_id = $1::uuid and g.user_id = $2::uuid
  )
  (select 'orgUnits'::text as list, o.org_unit_id::text as id from tenant.user_org_units o
    where o.tenant_id = $1::uuid and o.user_id = $2::uuid
    order by o.org_unit_id limit $3::int)
  union all
  (select 'orgUnitsBelow'::text, b.id::text from below b order by b.id limit $3::int)
  union all
  (select 'groups'::text, g.group_id::text from mine g order by g.group_id limit $3::int)
  union all
  (select 'colleagues'::text, c.id::text from (
      select $2::uuid as id
      union
      select m.user_id from tenant.user_org_units m
        where m.tenant_id = $1::uuid and m.org_unit_id in (select id from below)
      union
      select m.user_id from tenant.user_group_members m
        where m.tenant_id = $1::uuid and m.group_id in (select group_id from mine)
    ) c order by c.id limit $3::int)
  union all
  (select 'primaryOrgUnit'::text, p.org_unit_id::text from tenant.user_org_units p
    where p.tenant_id = $1::uuid and p.user_id = $2::uuid and p.is_primary
    order by p.org_unit_id limit 1)`;

type AttributeList = 'orgUnits' | 'orgUnitsBelow' | 'groups' | 'colleagues' | 'primaryOrgUnit';

/** `getUserAttributes` in the transaction `tx`; of an id that is no lower-case UUID, none. */
export async function attributesIn(tx: SqlRunner, userId: string): Promise<UserAttributes> {
  return isOrgId(userId) ? readAttributes(tx, userId) : noAttributes();
}

async function readAttributes(tx: SqlRunner, userId: string): Promise<UserAttributes> {
  const rows = await tx.query<{ list: AttributeList; id: string }>(ATTRIBUTES_SQL, [
    tx.tenantId,
    userId,
    ATTRIBUTE_LIST_LIMIT,
  ]);
  const of = (list: AttributeList): string[] =>
    ascendingIds(rows.filter((r) => r.list === list).map((r) => r.id));
  return {
    orgUnits: of('orgUnits'),
    orgUnitsBelow: of('orgUnitsBelow'),
    groups: of('groups'),
    colleagues: of('colleagues'),
    primaryOrgUnit: of('primaryOrgUnit')[0] ?? null,
  };
}

/**
 * The user's org attributes in the tenant of `db` (design part 12, 2.7), read in one
 * transaction. A user id that is no lower-case UUID has none; any other user is always among
 * their own colleagues.
 */
export async function getUserAttributes(db: TenantDb, userId: string): Promise<UserAttributes> {
  if (!isOrgId(userId)) return noAttributes();
  return db.read((tx) => readAttributes(tx, userId));
}

export interface AttributeCacheOptions {
  ttlMs?: number;
  now?: () => number;
  maxEntries?: number;
}

export interface AttributeCache {
  /** What `getUserAttributes` answered when the entry of `(db.tenantId, userId)` was loaded. */
  get(db: TenantDb, userId: string): Promise<UserAttributes>;
  clear(): void;
}

/**
 * A cache of `getUserAttributes` that behaves like the role cache (permissions.md §7.4): an
 * entry is served while younger than `ttlMs`, a failed load is not kept, beyond `maxEntries` the
 * entries loaded longest ago are dropped, and each call returns its own copy.
 */
export function createAttributeCache(options: AttributeCacheOptions = {}): AttributeCache {
  const ttlMs = options.ttlMs ?? ATTRIBUTE_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  const maxEntries = options.maxEntries ?? ATTRIBUTE_CACHE_MAX_ENTRIES;
  const entries = new Map<string, { loadedAt: number; attributes: UserAttributes }>();
  return {
    async get(db, userId) {
      const key = `${db.tenantId}:${userId}`;
      const hit = entries.get(key);
      if (hit && now() - hit.loadedAt < ttlMs) return copyAttributes(hit.attributes);
      const attributes = copyAttributes(await getUserAttributes(db, userId));
      entries.delete(key);
      entries.set(key, { loadedAt: now(), attributes });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
      return copyAttributes(attributes);
    },
    clear() {
      entries.clear();
    },
  };
}
