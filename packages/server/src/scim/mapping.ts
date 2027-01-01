// What the tenant's directory decides about its people (docs/design/part-12.md 2.22; SPEC Q12.62;
// step T12ES13). `tenant.directory_group_map` gives a directory group a role, an org unit or a user
// group. While the map names a kind of target, the directory decides that kind for the members it
// manages: each has exactly the targets of the groups they are in (`recomputeMembers`), and a change
// by hand is refused (`decidedByDirectory`, asked by `members.setRoles`, `org.membershipSet` and
// `org.groupMembersSet`). A kind the map does not name, and a member the directory does not manage,
// are never touched. All of it counts only while the tenant holds `signin.scim`.
//
// A directory-managed member is one with an active row in `tenant.directory_users`.
//
// The directory's rows, the roles, and the units and groups are written in transactions of their own.
// So nothing is taken as done when it was written: a recomputation reads again until it finds what
// the directory says, and whichever of two at once writes last sees the other's work.
import { limitOr } from '@erp/config';
import { type LoadedConfig, loadConfigInput } from '@erp/config/server';
import {
  type Actor,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { ORG_LIMIT_DEFAULTS, rolesPerUserLimit } from '@erp/permissions';
import {
  type RoleChange,
  removeOrgMember,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { type ClientAuth, clearLeftRoles, isMember, NoMember } from '../auth/index.ts';
import { ruleOf, withDelegation } from '../delegation.ts';
// A cycle (../industry/roles.ts asks `decidedByDirectory` of this file): used inside functions only.
import { adminRoleIds, publishedOf, withAdminRoles } from '../industry/roles.ts';
import { runtimeReader } from '../middleware/tenant-state.ts';
import { FEATURE_SCIM } from '../sso/features.ts';

export type TargetKind = 'role' | 'org_unit' | 'user_group';

/** One line of the map: who is in the directory group has the target. */
export interface MapEntry {
  groupId: string;
  targetKind: TargetKind;
  targetId: string;
}

/** The most entries of a tenant's map. */
export const MAX_MAP_ENTRIES = 500;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** A row of `tenant.directory_users`, as `du`, that makes its person a managed member. */
const MANAGED = 'du.tenant_id = $1::uuid and du.active and du.deleted_at is null';

// ---------- who is managed ----------

/** The people (user ids) the directory manages, of all or of `userIds`. */
async function managedPeople(tx: TenantReadTx, userIds: readonly string[] | null) {
  const rows = await tx.query<{ user_id: string }>(
    `select du.user_id::text as user_id from tenant.directory_users du
      where ${MANAGED} and ($2::uuid[] is null or du.user_id = any($2::uuid[]))`,
    [tx.tenantId, userIds],
  );
  return rows.map((r) => r.user_id);
}

/** Every person the directory manages; none for a tenant without `signin.scim`. */
export async function directoryManaged(
  db: TenantDb,
  features: readonly string[],
): Promise<ReadonlySet<string>> {
  if (!features.includes(FEATURE_SCIM)) return new Set();
  return new Set(await db.read((tx) => managedPeople(tx, null)));
}

/** The kinds the tenant's map names. */
async function mappedKinds(tx: TenantReadTx): Promise<ReadonlySet<TargetKind>> {
  const rows = await tx.query<{ kind: TargetKind }>(
    `select distinct target_kind as kind from tenant.directory_group_map
      where tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  return new Set(rows.map((r) => r.kind));
}

interface Tenant {
  db: TenantDb;
  features: readonly string[];
}

/** Whether the directory decides the kind for the members it manages. */
export async function directoryDecides(
  { db, features }: Tenant,
  kind: TargetKind,
): Promise<boolean> {
  return features.includes(FEATURE_SCIM) && (await db.read(mappedKinds)).has(kind);
}

/** Those of `userIds` for whom the directory, not an administrator, decides the kind. */
export async function decidedByDirectory(
  t: Tenant,
  kind: TargetKind,
  userIds: readonly string[],
): Promise<string[]> {
  if (!(await directoryDecides(t, kind))) return [];
  const ids = userIds.filter((id) => UUID.test(id));
  return t.db.read((tx) => managedPeople(tx, ids));
}

/**
 * Those whose groups the directory decides and whom the list `userIds` would add to the user group or
 * take out of it.
 */
export async function managedMoves(
  t: Tenant,
  groupId: string,
  userIds: readonly string[],
): Promise<string[]> {
  if (!UUID.test(groupId) || !(await directoryDecides(t, 'user_group'))) return [];
  const listed = new Set(userIds);
  return t.db.read(async (tx) => {
    const rows = await tx.query<{ user_id: string }>(
      `select user_id::text as user_id from tenant.user_group_members
        where tenant_id = $1::uuid and group_id = $2::uuid`,
      [tx.tenantId, groupId],
    );
    const held = new Set(rows.map((r) => r.user_id));
    const moved = [
      ...[...listed].filter((id) => UUID.test(id) && !held.has(id)),
      ...[...held].filter((id) => !listed.has(id)),
    ];
    return managedPeople(tx, moved);
  });
}

// ---------- the recomputation ----------

/**
 * Takes the roles, units and groups of somebody who is no member (any more); a member keeps theirs.
 * Writes nothing when there are none. The roles go under the lock of role assignments
 * (../auth/left-roles.ts), so a write by hand that still saw the member is not missed.
 */
export async function removeAccess(
  tenantId: string,
  userId: string,
  actor: Actor,
  auth?: ClientAuth,
): Promise<void> {
  const db = getTenantDb(tenantId);
  const isMemberNow = () => isMember(tenantId, userId, auth);
  await clearLeftRoles(db, actor, userId, isMemberNow);
  if (!(await isMemberNow())) await removeOrgMember(db, actor, userId);
}

interface Unit {
  orgUnitId: string;
  isPrimary: boolean;
  includeBelow: boolean;
}
/** What one person has. */
interface Held {
  roles: string[];
  units: Unit[];
  groups: string[];
}
/** What the directory decides one person has; undefined: a kind it does not decide. */
type Wanted = { [Kind in keyof Held]: Held[Kind] | undefined };

/** A unit or group the map may give, by id. */
interface Targets {
  units: ReadonlyMap<string, { archived: boolean; code: string | null }>;
  groups: ReadonlyMap<string, { archived: boolean }>;
}
interface Limits {
  roles: number;
  units: number;
  groups: number;
}

function limitsOf(limits: Readonly<Record<string, number>>): Limits {
  return {
    roles: rolesPerUserLimit(limits),
    units: limitOr(limits['org.unitsPerUser'], ORG_LIMIT_DEFAULTS['org.unitsPerUser']),
    groups: limitOr(limits['org.groupsMax'], ORG_LIMIT_DEFAULTS['org.groupsMax']),
  };
}

/** What a person's roles are worked out with: of one published version. */
interface Rules {
  version: number;
  /**
   * The roles that version defines for members. A portal role is none of them, also when a stored map
   * names one: no member is given one (design part 20, 2.10).
   */
  roles: ReadonlySet<string>;
  limits: Limits;
  /** The roles for admins of the company's modules; null: it has none. */
  admins: {
    ids: ReadonlySet<string>;
    /** What the map gives somebody, with the roles for admins when they manage members by it. */
    with(given: readonly string[], held: readonly string[]): string[];
  } | null;
}

async function rulesOf(tenantId: string, stack: LoadedConfig, limits: Limits): Promise<Rules> {
  const delegation = ruleOf(stack);
  const published = await publishedOf(stack);
  const ids = new Set(adminRoleIds(published));
  const { version } = stack;
  const roles = delegation.memberRoles;
  if (ids.size === 0) return { version, roles, limits, admins: null };
  return {
    ...{ version, roles, limits },
    admins: {
      ids,
      with(given, held) {
        // The whole set is worked out at every run, so what they held before is nothing to go by.
        const change = { before: [], after: given };
        const all = new Set(withAdminRoles(tenantId, change, delegation, published));
        // One that the system no longer gives stays with who has it, as with every other admin.
        if (given.some((id) => delegation.managers.includes(id))) {
          for (const id of held) if (ids.has(id) && roles.has(id)) all.add(id);
        }
        return [...all];
      },
    },
  };
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * What a person has by the targets of their directory groups. A role the configuration no longer
 * defines is left out. So is an archived unit or group, unless the person has it already: archiving
 * stops new assignments only (T12B). Above a limit the first ones stay: units by code, the rest by id.
 * The roles for admins of the modules come after that cut and count to no limit: they can never push
 * out the role that manages members, by which they are given.
 */
function wantedOf(
  kinds: ReadonlySet<TargetKind>,
  given: Readonly<Record<TargetKind, readonly string[]>>,
  held: Held,
  targets: Targets,
  { roles, limits, admins }: Rules,
): Wanted {
  const heldUnits = new Set(held.units.map((u) => u.orgUnitId));
  const usable = (known: { archived: boolean } | undefined, has: boolean) =>
    known !== undefined && (!known.archived || has);
  const codeOf = (id: string) => targets.units.get(id)?.code ?? null;
  // A unit without a code comes after those with one.
  const byCode = (a: string, b: string) => {
    const [x, y] = [codeOf(a), codeOf(b)];
    if (x === y) return compare(a, b);
    return x === null ? 1 : y === null ? -1 : compare(x, y);
  };
  const byMap = given.role
    .filter((id) => roles.has(id))
    .sort(compare)
    .slice(0, limits.roles);
  return {
    roles: kinds.has('role') ? (admins?.with(byMap, held.roles) ?? byMap) : undefined,
    units: kinds.has('org_unit')
      ? given.org_unit
          .filter((id) => usable(targets.units.get(id), heldUnits.has(id)))
          .sort(byCode)
          .slice(0, limits.units)
          .map((orgUnitId, i) => ({ orgUnitId, isPrimary: i === 0, includeBelow: true }))
      : undefined,
    groups: kinds.has('user_group')
      ? given.user_group
          .filter((id) => usable(targets.groups.get(id), held.groups.includes(id)))
          .sort(compare)
          .slice(0, limits.groups)
      : undefined,
  };
}

const keyOf = (item: string | Unit): string =>
  typeof item === 'string' ? item : `${item.orgUnitId} ${item.isPrimary} ${item.includeBelow}`;
/** Whether the directory decides the kind and the person does not have exactly that. */
const differs = (
  wanted: readonly (string | Unit)[] | undefined,
  held: readonly (string | Unit)[],
) => wanted !== undefined && wanted.map(keyOf).sort().join() !== held.map(keyOf).sort().join();

/**
 * The managed people of `userIds` with what they have and what the directory says they have. The map
 * is read by one statement and nothing here asks for it again: each statement sees what was saved by
 * then, so a kind taken out of the map between two of them would look like one that gives nothing,
 * and would be taken from everyone. `version`: the published one, read with the roles they hold.
 */
async function readPeople(
  db: TenantDb,
  userIds: readonly string[],
  rules: Rules,
): Promise<{ version: number; people: Map<string, { wanted: Wanted; held: Held }> }> {
  return db.read(async (tx) => {
    const ask = <T extends Record<string, unknown>>(text: string) =>
      tx.query<T>(text, [tx.tenantId, userIds]);
    const map = await readMap(tx);
    const kinds = new Set(map.map((e) => e.targetKind));
    const managed = await managedPeople(tx, userIds);
    const inGroups = await ask<{ user_id: string; group_id: string }>(
      `select du.user_id::text as user_id, gm.group_id::text as group_id
         from tenant.directory_users du
         join tenant.directory_group_members gm
           on gm.tenant_id = du.tenant_id and gm.directory_user_id = du.id
        where ${MANAGED} and du.user_id = any($2::uuid[])`,
    );
    // At least one row, without a person when nobody holds a role.
    const heldRoles = await ask<{ version: number; user_id: string; id: string }>(
      `select s.published_version as version, r.user_id::text as user_id, r.role_id::text as id
         from tenant.config_state s
         left join tenant.user_roles r
           on r.tenant_id = s.tenant_id and r.user_id = any($2::uuid[])
        where s.tenant_id = $1::uuid`,
    );
    const heldUnits = await ask<{ user_id: string; id: string; primary: boolean; below: boolean }>(
      `select user_id::text as user_id, org_unit_id::text as id, is_primary as primary,
              include_below as below
         from tenant.user_org_units where tenant_id = $1::uuid and user_id = any($2::uuid[])`,
    );
    const heldGroups = await ask<{ user_id: string; id: string }>(
      `select user_id::text as user_id, group_id::text as id from tenant.user_group_members
        where tenant_id = $1::uuid and user_id = any($2::uuid[])`,
    );
    const mappedTo = (table: 'org_units' | 'user_groups', columns: string, kind: TargetKind) =>
      tx.query<{ id: string; code: string | null; archived: boolean }>(
        `select t.id::text as id, ${columns}, t.archived_at is not null as archived
           from tenant.${table} t
          where t.tenant_id = $1::uuid and t.id = any($2::uuid[])`,
        [tx.tenantId, map.filter((e) => e.targetKind === kind).map((e) => e.targetId)],
      );
    const units = await mappedTo('org_units', 't.code', 'org_unit');
    const groups = await mappedTo('user_groups', 'null as code', 'user_group');
    const targets: Targets = {
      units: new Map(units.map((u) => [u.id, u])),
      groups: new Map(groups.map((g) => [g.id, g])),
    };
    const people = managed.map((userId) => {
      const own = <T extends { user_id: string }>(rows: readonly T[]) =>
        rows.filter((r) => r.user_id === userId);
      const held: Held = {
        roles: own(heldRoles).map((r) => r.id),
        units: own(heldUnits).map((u) => ({
          orgUnitId: u.id,
          isPrimary: u.primary,
          includeBelow: u.below,
        })),
        groups: own(heldGroups).map((g) => g.id),
      };
      const groupIds = new Set(own(inGroups).map((g) => g.group_id));
      const given = map.filter((e) => groupIds.has(e.groupId));
      // Two groups may give the same target.
      const targetsOf = (kind: TargetKind) => [
        ...new Set(given.filter((e) => e.targetKind === kind).map((e) => e.targetId)),
      ];
      const mine = {
        role: targetsOf('role'),
        org_unit: targetsOf('org_unit'),
        user_group: targetsOf('user_group'),
      };
      return [userId, { held, wanted: wantedOf(kinds, mine, held, targets, rules) }] as const;
    });
    return { version: Number(heldRoles[0]?.version), people: new Map(people) };
  });
}

/** Whether a write lost to one beside it (a target archived, the same rows written): read again. */
const lostRace = (error: unknown): boolean =>
  error instanceof ValidationError || (error as { code?: unknown } | null)?.code === '23505';

/**
 * Writes what differs; the kinds the directory does not decide keep what they have. Throws `NoMember`
 * when `isMemberNow`, asked under the lock of role assignments, says so: a role is written to nobody
 * else (../auth/left-roles.ts). `judged` throws there when `rules` are of a version that is not
 * published any more.
 */
async function writePerson(
  db: TenantDb,
  actor: Actor,
  userId: string,
  { wanted, held }: { wanted: Wanted; held: Held },
  { limits, admins }: Rules,
  isMemberNow: () => Promise<boolean>,
  judged: (change: RoleChange) => Promise<void>,
): Promise<void> {
  if (wanted.roles && differs(wanted.roles, held.roles)) {
    await setUserRoles(db, actor, userId, wanted.roles, {
      max: limits.roles + wanted.roles.filter((id) => admins?.ids.has(id)).length,
      // Neither the delegation rule nor `last_admin` is asked: the directory decides, and who saved the
      // map was asked (`signin.directoryMapSet`). The roles for admins are the system's to give.
      decide: async (change) => {
        if (!(await isMemberNow())) throw new NoMember();
        await judged(change);
        return { keepHeld: [], issues: [] };
      },
    });
  }
  if (!differs(wanted.units, held.units) && !differs(wanted.groups, held.groups)) return;
  // One write for both. Units the directory does not decide are given back as they were read, and
  // are allowed to be more than a limit lowered since; groups it does not decide are not named.
  const units = wanted.units ?? held.units;
  await setMembership(db, actor, userId, units, {
    limits: {
      'org.unitsPerUser': Math.max(limits.units, units.length),
      'org.groupsMax': limits.groups,
    },
    ...(wanted.groups ? { groupIds: wanted.groups } : {}),
  });
}

/** How often a person is read again after a write before the recomputation gives up. */
const ROUNDS = 6;
/** How many people are read at once. */
const SLICE = 200;

/** Brings the people of one slice to what the directory says, and reads them again until it holds. */
async function settle(
  db: TenantDb,
  actor: Actor,
  slice: readonly string[],
  first: Rules,
  { auth, joining = false }: RecomputeOptions,
): Promise<Rules> {
  let rules = first;
  /** Those this call wrote something for: read again until nothing differs. */
  let open = slice;
  const written = new Set<string>();
  // Whoever joins is no member yet: the membership follows (../sso/membership.ts).
  const isMemberNow = async (userId: string) =>
    joining || (await isMember(db.tenantId, userId, auth));
  /** Reads people by the version that is published then. */
  const look = async (userIds: readonly string[]) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const { version, people } = await readPeople(db, userIds, rules);
      if (version === rules.version) return people;
      rules = await rulesOf(db.tenantId, await loadConfigInput(db.tenantId), rules.limits);
    }
    throw new Error('scim: the configuration kept changing while access was computed');
  };
  /** Reads somebody again and writes what differs. */
  const write = async (
    userId: string,
    judged: (change: RoleChange) => Promise<void>,
  ): Promise<void> => {
    const now = (await look([userId])).get(userId);
    if (!now) return;
    written.add(userId);
    await writePerson(db, actor, userId, now, rules, () => isMemberNow(userId), judged);
  };
  for (let round = 0; round < ROUNDS; round += 1) {
    const people = await look(open);
    const again: string[] = [];
    for (const userId of open) {
      const person = people.get(userId);
      const wrong =
        person !== undefined &&
        (['roles', 'units', 'groups'] as const).some((k) =>
          differs(person.wanted[k], person.held[k]),
        );
      if (!wrong && !written.has(userId)) continue;
      // Asked only of those who get something. A person an administrator removed keeps their row in
      // the directory and gets nothing; what was written while they were being removed goes again.
      if (!(await isMemberNow(userId))) {
        if (written.has(userId)) await removeAccess(db.tenantId, userId, actor, auth);
        continue;
      }
      if (!wrong) continue;
      again.push(userId);
      // Read again: the writes for those before them in the slice took time, in which the map or, of
      // a kind it does not name, what they have may have been changed by hand. With modules the
      // version that decides is asked for under the lock too; without, nothing of it is given.
      const writing = rules.admins
        ? withDelegation(db.tenantId, async (_delegation, stillPublished, stack) => {
            rules = await rulesOf(db.tenantId, stack, rules.limits);
            await write(userId, stillPublished);
          })
        : write(userId, async () => {});
      await writing.catch((error: unknown) => {
        // Removed meanwhile: the next round finds no member.
        if (error instanceof NoMember) return;
        if (!lostRace(error) || round === ROUNDS - 1) throw error;
      });
    }
    if (again.length === 0) return rules;
    open = again;
  }
  throw new Error('scim: the groups kept changing while the access of their members was computed');
}

/** The people a change concerns: by the directory's id or their own, or everyone it manages. */
export type Concerned = 'all' | { by: 'id' | 'user_id'; ids: readonly string[] };

export interface RecomputeOptions {
  auth?: ClientAuth | undefined;
  /** The people become members right after this: they are not asked for as members. */
  joining?: boolean;
}

/**
 * Gives every directory-managed member among `who` exactly what their directory groups give, for each
 * kind the map names. Writes only what differs, so doing it again costs reads and finishes what a
 * failure left. Does nothing for a tenant without a map or without `signin.scim`.
 */
export async function recomputeMembers(
  db: TenantDb,
  actor: Actor,
  who: Concerned,
  options: RecomputeOptions = {},
): Promise<void> {
  if (who !== 'all' && who.ids.length === 0) return;
  const userIds = await db.read(async (tx) => {
    if ((await mappedKinds(tx)).size === 0) return [];
    const rows = await tx.query<{ user_id: string }>(
      `select du.user_id::text as user_id from tenant.directory_users du
        where ${MANAGED}
          and ($2::uuid[] is null or du.${who === 'all' ? 'id' : who.by} = any($2::uuid[]))
        order by du.user_id`,
      [tx.tenantId, who === 'all' ? null : who.ids],
    );
    return rows.map((r) => r.user_id);
  });
  if (userIds.length === 0) return;
  // Read now, not from the request path's cache.
  const state = await runtimeReader().get(db.tenantId);
  if (!state?.features.includes(FEATURE_SCIM)) return;
  // Every role, whatever the map names now: a map saved beside this may name other ones by the time
  // the people are read.
  const stack = await loadConfigInput(db.tenantId);
  let rules = await rulesOf(db.tenantId, stack, limitsOf(state.limits));
  for (let at = 0; at < userIds.length; at += SLICE) {
    rules = await settle(db, actor, userIds.slice(at, at + SLICE), rules, options);
  }
}

/**
 * The roles an invitation or a sign-on gives a person who joins: `roleIds`, or none when the directory
 * decides their roles, which `recomputeMembers` then gives.
 */
export async function rolesOfJoining(
  db: TenantDb,
  userId: string,
  roleIds: readonly string[],
): Promise<readonly string[]> {
  // The key is read last: hardly any tenant has a map.
  const decided = await decidedByDirectory({ db, features: [FEATURE_SCIM] }, 'role', [userId]);
  if (decided.length === 0) return roleIds;
  const state = await runtimeReader().get(db.tenantId);
  return state?.features.includes(FEATURE_SCIM) ? [] : roleIds;
}

// ---------- the map ----------

/** The directory's groups with the number of their members, by name. */
export function listDirectoryGroups(
  db: TenantDb,
): Promise<{ id: string; displayName: string; externalId: string | null; members: number }[]> {
  return db.read((tx) =>
    tx.query(
      `select g.id::text as id, g.display_name as "displayName", g.external_id as "externalId",
              (select count(*)::int from tenant.directory_group_members m
                where m.tenant_id = g.tenant_id and m.group_id = g.id) as members
         from tenant.directory_groups g
        where g.tenant_id = $1::uuid order by g.display_name, g.id`,
      [tx.tenantId],
    ),
  );
}

/** The tenant's map as the transaction sees it. */
export const readMap = (tx: TenantReadTx): Promise<MapEntry[]> =>
  tx.query<MapEntry & Record<string, unknown>>(
    `select group_id::text as "groupId", target_kind as "targetKind", target_id::text as "targetId"
       from tenant.directory_group_map
      where tenant_id = $1::uuid order by group_id, target_kind, target_id`,
    [tx.tenantId],
  );

/** The tenant's map. An entry stays when the directory deletes its group (`deleteGroup`). */
export const readDirectoryMap = (db: TenantDb): Promise<MapEntry[]> => db.read(readMap);

/** Whether the map names the group, also one that was deleted. */
export async function isMapped(db: TenantDb, groupId: string): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.directory_group_map
        where tenant_id = $1::uuid and group_id = $2::uuid limit 1`,
      [tx.tenantId, groupId],
    ),
  );
  return rows.length > 0;
}

/** Rolls a change back that found the map already as wanted: nothing is written. */
class Unchanged extends Error {}

const entryKey = (e: MapEntry): string => `${e.groupId} ${e.targetKind} ${e.targetId}`;
const jsonOf = ({ groupId, targetKind, targetId }: MapEntry) => ({ groupId, targetKind, targetId });

/** An issue for every entry whose group the tenant does not have, or whose unit or user group is not live. */
async function targetIssues(
  tx: TenantReadTx,
  entries: readonly MapEntry[],
): Promise<ValidationIssue[]> {
  // `for share`: one archived or deleted beside this change is seen as it then is.
  const known = async (
    table: 'directory_groups' | 'org_units' | 'user_groups',
    condition: string,
    ids: string[],
  ) => {
    const rows = await tx.query<{ id: string }>(
      `select id::text as id from tenant.${table}
        where tenant_id = $1::uuid and id = any($2::uuid[]) and ${condition}
        order by id for share`,
      [tx.tenantId, ids.filter((id) => UUID.test(id))],
    );
    return new Set(rows.map((r) => r.id));
  };
  const idsOf = (kind: TargetKind) =>
    entries.filter((e) => e.targetKind === kind).map((e) => e.targetId);
  const live = 'archived_at is null';
  const groups = await known(
    'directory_groups',
    'true',
    entries.map((e) => e.groupId),
  );
  const units = await known('org_units', live, idsOf('org_unit'));
  const userGroups = await known('user_groups', live, idsOf('user_group'));
  return entries.flatMap(({ groupId, targetKind, targetId }, i) => [
    ...(groups.has(groupId) ? [] : [{ path: `entries.${i}.groupId`, code: 'unknown_group' }]),
    // A role is checked before, by `checkRoleTargets`.
    ...(targetKind === 'role' || (targetKind === 'org_unit' ? units : userGroups).has(targetId)
      ? []
      : [{ path: `entries.${i}.targetId`, code: 'unknown_target' }]),
  ]);
}

/** What a saved map changes of who holds which role. */
export interface RoleMapChange {
  /** The roles of the entries that are new. */
  given: string[];
  /**
   * The roles of the entries that go. When the map names roles for the first time, every role anybody
   * of the tenant holds: from then on whoever the directory manages, now or later, holds what the map
   * gives and nothing else.
   */
  taken: string[];
}

/**
 * Every role somebody of the tenant holds now, managed by the directory or not. Whoever holds a token
 * of the directory feed can take each of them: by deactivating its holder, or by naming them as a
 * user of the directory while the map decides roles (`signin.scimTokenCreate`).
 */
export async function rolesHeld(tx: TenantReadTx): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `select distinct role_id::text as id from tenant.user_roles
      where tenant_id = $1::uuid order by 1`,
    [tx.tenantId],
  );
  return rows.map((r) => r.id);
}

/**
 * Replaces the whole map and answers it as stored; one that is stored already writes nothing.
 * `checkRoleTargets` throws for a role that may not be given, `checkChange` for a change of roles the
 * caller may not make; it is asked in the transaction, under the lock of the map, of what is stored
 * then. Throws `ValidationError`: `too_many`
 * (path `entries`), `unknown_group` (`entries.<i>.groupId`), `unknown_target`
 * (`entries.<i>.targetId`). The caller recomputes the members (`recomputeMembers`).
 */
export async function saveDirectoryMap(
  db: TenantDb,
  actor: Actor,
  input: readonly MapEntry[],
  checkRoleTargets: (entries: readonly MapEntry[]) => void,
  checkChange: (change: RoleMapChange, tx: TenantWriteTx) => void | Promise<void>,
): Promise<MapEntry[]> {
  if (input.length > MAX_MAP_ENTRIES) {
    throw new ValidationError([{ path: 'entries', code: 'too_many' }]);
  }
  const entries = input.map((e) => ({
    groupId: e.groupId.toLowerCase(),
    targetKind: e.targetKind,
    targetId: e.targetId.toLowerCase(),
  }));
  checkRoleTargets(entries);
  const wanted = new Map(entries.map((e) => [entryKey(e), e]));
  try {
    await commitChange(db, {
      actor,
      action: 'directory.map_set',
      object: { kind: 'directory_group_map', id: db.tenantId },
      authorize: async () => {},
      validate: async (tx) => {
        const issues = await targetIssues(tx, entries);
        if (issues.length > 0) throw new ValidationError(issues);
      },
      apply: async (tx) => {
        // One writer of the map at a time per tenant.
        await tx.query(
          `select pg_advisory_xact_lock(hashtextextended('directory_group_map:' || $1::text, 0))`,
          [tx.tenantId],
        );
        const stored = await readMap(tx);
        const held = new Set(stored.map(entryKey));
        const added = [...wanted.values()].filter((e) => !held.has(entryKey(e)));
        const removed = stored.filter((e) => !wanted.has(entryKey(e)));
        if (added.length + removed.length === 0) throw new Unchanged();
        const rolesOf = (list: readonly MapEntry[]) => [
          ...new Set(list.filter((e) => e.targetKind === 'role').map((e) => e.targetId)),
        ];
        const given = rolesOf(added);
        const first = given.length > 0 && rolesOf(stored).length === 0;
        // Not only what the managed members hold now: the directory names others later (its next
        // run, a domain verified since), and they then lose what the map does not give them.
        await checkChange({ given, taken: first ? await rolesHeld(tx) : rolesOf(removed) }, tx);
        await tx.query('delete from tenant.directory_group_map where tenant_id = $1::uuid', [
          tx.tenantId,
        ]);
        const all = [...wanted.values()];
        await tx.query(
          `insert into tenant.directory_group_map (tenant_id, group_id, target_kind, target_id)
           select $1::uuid, e.group_id, e.kind, e.target_id
             from unnest($2::uuid[], $3::text[], $4::uuid[]) as e(group_id, kind, target_id)`,
          [
            tx.tenantId,
            all.map((e) => e.groupId),
            all.map((e) => e.targetKind),
            all.map((e) => e.targetId),
          ],
        );
        return { added: added.map(jsonOf), removed: removed.map(jsonOf) };
      },
      audit: (change) => change,
      events: () => [{ topic: 'directory.map_set', payload: { entries: wanted.size } }],
    });
  } catch (error) {
    if (!(error instanceof Unchanged)) throw error;
  }
  return readDirectoryMap(db);
}
