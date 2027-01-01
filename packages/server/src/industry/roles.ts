// The roles of an install (docs/design/part-48.md D5, Q48.807). The hard rule: the roles of a module
// never give anybody more than the acting person may give. Two ways in, and no third:
// - the system gives a role `for: "admins"` to everybody who manages members, and only a role
//   `systemAdminRoles` lets through: it can show nothing but the module's own types. Who comes to
//   manage members later gets them with the role that does it (`withAdminRoles`), and where a person
//   gives that role, only what this person covers (`withCoveredAdminRoles`);
// - every other role is given in the name of the acting person and judged by `Delegation.uncovered`
//   (`../delegation.ts`), under the lock of role assignments, by the roles they hold at that moment.
// No second judgment is written here, and a doubt is a refusal.
// And one way out: what members still hold of a role that is not live is taken off before a version
// makes that role live again (`retireDeadAssignments`), so that nothing old wakes up.
import {
  adminsRoleFaults,
  type ComposedLayer,
  type EffectiveConfig,
  effectiveConfig,
  isMemberRole,
  type LiveObject,
  type Pin,
} from '@erp/config';
import {
  type LoadedConfig,
  layersOf,
  loadConfigInput,
  rolesOf,
  toSchemaView,
} from '@erp/config/server';
import {
  type Actor,
  currentDbRole,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { type Grants, grantsOf, rolesPerUserLimit } from '@erp/permissions';
import {
  getUserRoleIds,
  lockRoleAssignments,
  type RoleChange,
  setUserRoles,
} from '@erp/permissions/server';
import { type ClientAuth, isMember } from '../auth/index.ts';
import { type Delegation, withDelegation } from '../delegation.ts';
import type { TenantState } from '../middleware/context.ts';
import { decidedByDirectory } from '../scim/mapping.ts';
import {
  type Asked,
  type IndustryChange,
  isSettled,
  markDone,
  markGiven,
  type RefusedRole,
  type RoleSet,
  type RoleStep,
  unlessTaken,
} from './changes.ts';

/** The published stack of a company, with its layers as they are composed for it. */
export interface PublishedStack {
  version: number;
  pins: readonly Pin[];
  layers: readonly ComposedLayer[];
  doc: unknown;
  effective: EffectiveConfig;
}

/** Made once per version: `loadConfigInput` answers the same object as long as a version is published. */
const stacks = new WeakMap<LoadedConfig, PublishedStack>();

/** Throws `not_provisioned` for a company without a configuration. */
export const publishedStackOf = async (tenantId: string): Promise<PublishedStack> =>
  publishedOf(await loadConfigInput(tenantId));

/** `publishedStackOf` of a published stack that is loaded already: it asks the company nothing. */
export async function publishedOf(loaded: LoadedConfig): Promise<PublishedStack> {
  let stack = stacks.get(loaded);
  if (!stack) {
    const { version, pins, doc } = loaded;
    const layers = await layersOf(pins);
    stack = { version, pins, layers, doc, effective: effectiveConfig({ layers, doc }) };
    stacks.set(loaded, stack);
  }
  return stack;
}

/** The grants that roles give in a stack. */
export const grantsIn = (effective: EffectiveConfig, roleIds: readonly string[]): Grants =>
  grantsOf(rolesOf(effective, roleIds));

// ---------- the roles for admins ----------

export interface SystemAdminRoles {
  /** The roles for admins of all modules that may be given, in the order of the modules. */
  give: string[];
  /** Those that may not, since they no longer meet the rule of their manifest (`admins_rule`). */
  refused: { roleId: string; code: 'admins_rule' }[];
}

/**
 * The roles `for: "admins"` of the modules of a company that the system may give to whoever manages
 * members. A role is judged as it is **published and effective**: a company may have changed it in its
 * own document, given it a grant or a rule on its customers, and nobody may get that without being
 * asked. One that is not live, or that is a role of the portal now, is not given either. Every road on
 * which the system gives such a role asks this function, and no other code decides it.
 */
export function systemAdminRoles(
  published: Pick<PublishedStack, 'layers' | 'effective'>,
): SystemAdminRoles {
  const named = published.layers.flatMap(({ kind, manifest }) =>
    kind === 'module' && manifest !== null && 'roles' in manifest
      ? manifest.roles
          .filter((role) => role.for === 'admins')
          .map((role) => ({ roleId: role.id, types: Object.keys(manifest.types) }))
      : [],
  );
  const found: SystemAdminRoles = { give: [], refused: [] };
  if (named.length === 0) return found;
  const { effective } = published;
  const roles = new Map(
    effective.objects
      .filter((o): o is LiveObject<'role'> => o.kind === 'role')
      .map((o) => [o.id, o.body]),
  );
  const taggedTypes = new Map<string, Set<string>>();
  for (const type of toSchemaView(effective).types) {
    for (const tag of type.fields.flatMap((field) => field.tags ?? [])) {
      taggedTypes.set(tag, (taggedTypes.get(tag) ?? new Set()).add(type.id));
    }
  }
  for (const { roleId, types } of named) {
    const body = roles.get(roleId);
    const sound =
      body !== undefined &&
      isMemberRole(body) &&
      adminsRoleFaults(body, { ownTypeIds: types, taggedTypes }).length === 0;
    if (sound) found.give.push(roleId);
    else found.refused.push({ roleId, code: 'admins_rule' });
  }
  return found;
}

const adminRoles = new WeakMap<PublishedStack, SystemAdminRoles>();

/** `systemAdminRoles` of a published stack, worked out once. */
function adminRolesOf(published: PublishedStack): SystemAdminRoles {
  const known = adminRoles.get(published) ?? systemAdminRoles(published);
  adminRoles.set(published, known);
  return known;
}

/** Every role `for: "admins"` of the company's modules, also one the system no longer gives. */
export function adminRoleIds(published: PublishedStack): string[] {
  const { give, refused } = adminRolesOf(published);
  return [...give, ...refused.map(({ roleId }) => roleId)];
}

/** The versions whose refused roles were reported by this process. */
const reported = new WeakSet<PublishedStack>();

/** What the system gives who comes to manage members; a role it may not give is reported once. */
export function givenToAdmins(tenantId: string, published: PublishedStack): readonly string[] {
  const { give, refused } = adminRolesOf(published);
  if (refused.length > 0 && !reported.has(published)) {
    reported.add(published);
    const roleIds = refused.map(({ roleId }) => roleId);
    const { version } = published;
    console.error(JSON.stringify({ msg: 'industry.admins_rule', tenantId, version, roleIds }));
  }
  return give;
}

const manages = (roleIds: readonly string[], { managers }: Pick<Delegation, 'managers'>): boolean =>
  roleIds.some((id) => managers.includes(id));

/**
 * The roles somebody holds after a change: `after`, and for who manages members by it and did not
 * before, the roles for admins of all modules of the company. Whoever managed members before gets
 * nothing, so a role an admin took off themselves stays off. Nobody is asked here: where a person
 * makes the change, `withCoveredAdminRoles` leaves out what that person does not cover.
 * `delegation` and `published` are of one version.
 */
export function withAdminRoles(
  tenantId: string,
  { before, after }: { before: readonly string[]; after: readonly string[] },
  delegation: Pick<Delegation, 'managers'>,
  published: PublishedStack,
): string[] {
  if (!manages(after, delegation) || manages(before, delegation)) return [...after];
  return [...new Set([...after, ...givenToAdmins(tenantId, published)])];
}

// ---------- old assignments ----------

export const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The person's roles changed between the look and the lock: they are read again. */
export class RolesMoved extends Error {}
/** How often a person's roles are read again before the command gives up; it can be sent again. */
const TRIES = 5;

type Tx = SqlRunner & { readonly tenantId: string };

/** The members' assignments of these roles, one entry a person. */
async function assignmentsOf(tx: Tx, roleIds: readonly string[]): Promise<RoleSet[]> {
  const rows = await tx.query<{ user_id: string; role_ids: string[] }>(
    `select user_id::text as user_id, array_agg(role_id::text order by role_id) as role_ids
       from tenant.user_roles where tenant_id = $1::uuid and role_id = any($2::uuid[])
      group by user_id order by user_id`,
    [tx.tenantId, roleIds],
  );
  return rows.map((row) => ({ userId: row.user_id, roleIds: row.role_ids }));
}

/**
 * Takes the roles of `roleIds` that are not live now off everybody who still holds them, person by
 * person with an audit row each, and answers what it took. A rollback leaves such rows; they give
 * nothing, so taking them off needs nobody's rights, and left there they would wake up with the role.
 * For every change that makes roles live, before it writes its version; that version then asks
 * `noDeadAssignments` in its transaction. A role that is live is never touched, also when it became live
 * a moment ago. `alongside` runs in the transaction of each person.
 */
export async function retireDeadAssignments(
  db: TenantDb,
  actor: Actor,
  roleIds: readonly string[],
  alongside: (tx: TenantWriteTx, taken: RoleSet) => Promise<void> = async () => {},
): Promise<RoleSet[]> {
  const taken: RoleSet[] = [];
  if (roleIds.length === 0) return taken;
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    try {
      // Started again after a publish or a change of somebody's roles, it goes on with who is left.
      await withDelegation(db.tenantId, async (_delegation, stillPublished) => {
        const { effective } = await publishedStackOf(db.tenantId);
        const live = new Set(effective.objects.flatMap((o) => (o.kind === 'role' ? [o.id] : [])));
        const dead = roleIds.filter((id) => !live.has(id));
        for (const { userId } of await db.read((tx) => assignmentsOf(tx, dead))) {
          const held = await getUserRoleIds(db, userId);
          const set: RoleSet = { userId, roleIds: held.filter((id) => dead.includes(id)) };
          if (set.roleIds.length === 0) continue;
          const after = held.filter((id) => !dead.includes(id));
          await setUserRoles(db, actor, userId, after, {
            decide: async (roles) => {
              await stillPublished(roles);
              if (!sameIds(roles.before, held)) throw new RolesMoved();
              return { keepHeld: [], issues: [] };
            },
            alongside: (tx) => alongside(tx, set),
          });
          taken.push(set);
        }
      });
      return taken;
    } catch (error) {
      if (!(error instanceof RolesMoved)) throw error;
    }
  }
  throw new Error('the roles of a person kept changing while old ones were taken off');
}

/**
 * Whether no member holds any of `roleIds`, asked under the lock of role assignments
 * (`lockRoleAssignments`), which the caller has taken in `tx`, for the roles its version brings.
 */
export async function noDeadAssignments(tx: Tx, roleIds: readonly string[]): Promise<boolean> {
  return roleIds.length === 0 || (await assignmentsOf(tx, roleIds)).length === 0;
}

// ---------- giving ----------

/** The layers of the command are not pinned any more: somebody took its version back. */
export class LayersGone extends Error {}
/** Nothing is to be given to this person: nothing is written. */
export class NothingToGive extends Error {}

export interface GivingRoles {
  tenantId: string;
  db: TenantDb;
  /** The acting person; the system for the roles for admins. */
  actor: Actor;
  change: IndustryChange;
  state: Pick<TenantState, 'features' | 'limits'>;
  auth: ClientAuth | undefined;
  /** Runs before each person (tests). */
  before: () => Promise<void>;
}

/** Whether every layer the command added, raised or made active is among the pins. */
function stillPinned({ add, upgrade = [], activate }: Asked, pins: readonly Pin[]): boolean {
  const pinned = new Map(pins.map((pin) => [pin.templateId, pin.version]));
  return (
    add.every((pin) => pinned.has(pin.templateId)) &&
    // A layer that was raised stays pinned when it is lowered again.
    upgrade.every((pin) => (pinned.get(pin.templateId) ?? 0) >= pin.version) &&
    (!activate || pinned.has(activate))
  );
}

/** The version that decides: both of it. */
export interface Judge {
  delegation: Delegation;
  published: PublishedStack;
}

/**
 * `withAdminRoles` for a change the person `actingId` makes: `write` gets the roles with those roles
 * for admins that they cover, and awaits `settled` under the lock of role assignments, before it
 * decides. When the roles of one of the two changed since and that gives another set, nothing is
 * written and `write` runs again. Without a module, and for who will not manage members, it is
 * `write(after)` and asks nothing.
 */
export async function withCoveredAdminRoles<T>(
  who: {
    db: TenantDb;
    userId: string;
    actingId: string;
    after: readonly string[];
  },
  { delegation, published }: Judge,
  write: (roleIds: string[], settled: (change: RoleChange) => Promise<void>) => Promise<T>,
): Promise<T> {
  const { db, userId, actingId, after } = who;
  if (!manages(after, delegation) || adminRoleIds(published).length === 0) {
    return write([...after], async () => {});
  }
  const setOf = (before: readonly string[], acting: readonly string[]): string[] => {
    const all = withAdminRoles(db.tenantId, { before, after }, delegation, published);
    const uncovered = new Set(
      delegation.uncovered(acting, { before, after: all }).map(({ path }) => path),
    );
    return all.filter((id) => after.includes(id) || !uncovered.has(`roleIds.${id}`));
  };
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    const roleIds = setOf(await getUserRoleIds(db, userId), await getUserRoleIds(db, actingId));
    try {
      return await write(roleIds, async (change) => {
        const now = setOf(change.before, await change.roleIdsOf(actingId));
        if (!sameIds(now, roleIds)) throw new RolesMoved();
      });
    } catch (error) {
      if (!(error instanceof RolesMoved)) throw error;
    }
  }
  throw new Error('the roles of a person kept changing while roles were given');
}

/** Roles to add to what one person holds. */
export interface Adding {
  db: TenantDb;
  actor: Actor;
  userId: string;
  max?: number;
  /** The roles to add to those held, by the configuration of this try; refused with a throw. */
  wanted: (judge: Judge, held: readonly string[]) => Promise<readonly string[]> | readonly string[];
  /** Asked under the lock, on the version and the held roles `wanted` saw; the issues refuse it. */
  decide: (judge: Judge, change: RoleChange, after: string[]) => Promise<ValidationIssue[]>;
  /** Runs in the transaction that gives the roles. */
  alongside?: (tx: TenantWriteTx, adding: string[]) => Promise<void>;
}

/**
 * Adds roles to what one person holds, in one transaction under the lock of role assignments. There,
 * first: is the version still the one judged, and do they still hold what was looked at? If not, all
 * of it runs again. Then `decide`. Answers false when nothing was given.
 */
export async function addRolesTo(adding: Adding): Promise<boolean> {
  const { db, actor, userId, max, wanted, decide, alongside } = adding;
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    try {
      return await withDelegation(db.tenantId, async (delegation, stillPublished, stack) => {
        const judge = { delegation, published: await publishedOf(stack) };
        const held = await getUserRoleIds(db, userId);
        const more = (await wanted(judge, held)).filter((id) => !held.includes(id));
        if (more.length === 0) return false;
        const after = [...held, ...more];
        await setUserRoles(db, actor, userId, after, {
          ...(max === undefined ? {} : { max }),
          decide: async (roles) => {
            await stillPublished(roles);
            if (!sameIds(roles.before, held)) throw new RolesMoved();
            return { keepHeld: [], issues: await decide(judge, roles, after) };
          },
          ...(alongside ? { alongside: (tx) => alongside(tx, [...more].sort()) } : {}),
        });
        return true;
      });
    } catch (error) {
      if (error instanceof NothingToGive) return false;
      if (!(error instanceof RolesMoved)) throw error;
    }
  }
  throw new Error('the roles of a person kept changing while roles were given');
}

/**
 * `addRolesTo` for a step of a command, marked in its row in the same transaction. Before `decide`: are
 * the layers of the command still pinned (`LayersGone`)?
 */
async function addRoles(
  giving: GivingRoles,
  step: RoleStep,
  actor: Actor,
  userId: string,
  options: Pick<Adding, 'max' | 'wanted' | 'decide'>,
): Promise<boolean> {
  const { db, change } = giving;
  if (isSettled(change, step, userId)) return false;
  try {
    return await addRolesTo({
      ...{ db, actor, userId, ...options },
      decide: async (judge, roles, after) => {
        if (!stillPinned(change.asked, judge.published.pins)) throw new LayersGone();
        return options.decide(judge, roles, after);
      },
      alongside: (tx, roleIds) => markGiven(tx, change.commandId, step, { userId, roleIds }),
    });
  } catch (error) {
    unlessTaken(error);
    return false;
  }
}

/** The people who hold one of these roles, read before the lock; asked again under it. */
export async function holdersOf(db: TenantDb, roleIds: readonly string[]): Promise<string[]> {
  const rows = await db.read((tx) =>
    tx.query<{ user_id: string }>(
      `select distinct user_id::text as user_id from tenant.user_roles
        where tenant_id = $1::uuid and role_id = any($2::uuid[]) order by user_id`,
      [tx.tenantId, roleIds],
    ),
  );
  return rows.map((row) => row.user_id);
}

/**
 * The roles for admins the version of this command brought, given by the system to every member whose
 * published roles manage members: never to the person who pays because nobody else does. The limit of
 * roles per person does not stop them, and somebody whose roles the directory decides gets them too.
 */
async function giveToAdmins(giving: GivingRoles): Promise<RefusedRole[]> {
  const { tenantId, db, change, auth } = giving;
  const brought = new Set(change.roles.admins);
  if (brought.size === 0) return [];
  const system: Actor = { userId: null, staffId: null, requestId: giving.actor.requestId };
  const refused: RefusedRole[] = [];
  const { managers, faulty } = await withDelegation(tenantId, async (delegation) => ({
    managers: await holdersOf(db, delegation.managers),
    faulty: systemAdminRoles(await publishedStackOf(tenantId)).refused,
  }));
  for (const userId of managers) {
    await giving.before();
    if (!(await isMember(tenantId, userId, auth))) continue;
    // What is left out is named as it was judged for this person, and by the look above for somebody
    // an earlier run settled: what that run gave them is not named as refused.
    let left = faulty;
    const { given = [] } = change.answer ?? {};
    const has = new Set(given.find((g) => g.userId === userId)?.roleIds);
    await addRoles(giving, 'admins', system, userId, {
      wanted: ({ published }) => {
        const judged = systemAdminRoles(published);
        left = judged.refused;
        return judged.give.filter((id) => brought.has(id));
      },
      decide: async ({ delegation }, { before }) => {
        if (!manages(before, delegation) || !(await isMember(tenantId, userId, auth))) {
          left = [];
          throw new NothingToGive();
        }
        return [];
      },
    });
    for (const { roleId, code } of left) {
      if (brought.has(roleId) && !has.has(roleId)) refused.push({ userId, roleId, code });
    }
  }
  return refused;
}

/** Why no set may be given in this person's name now; null: it may. Asked under the lock. */
async function actingFault(
  { tenantId, change, auth }: GivingRoles,
  { published }: Judge,
  { roleIdsOf }: RoleChange,
): Promise<{ held: string[] | null } | 'forbidden'> {
  const { by } = change.asked;
  // Staff without a user are judged by their own right, which the staff API asked. No other process can
  // ask it, so one that ends their command (`./finish.ts`) gives nothing in their name.
  if ('staff' in by && currentDbRole() !== 'admin') return 'forbidden';
  if (!('user' in by)) return { held: null };
  const held = await roleIdsOf(by.user);
  const grants = grantsIn(published.effective, held);
  if (!grants.customize || !grants.manageMembers) return 'forbidden';
  return (await isMember(tenantId, by.user, auth)) ? { held } : 'forbidden';
}

/** One set somebody asked for: all of it is given, or nothing and each reason by the role's name. */
async function giveSet(giving: GivingRoles, { userId, roleIds }: RoleSet): Promise<RefusedRole[]> {
  const { tenantId, db, change, state, auth, actor } = giving;
  const whole = (code: string): RefusedRole[] =>
    roleIds.map((roleId) => ({ userId, roleId, code }));
  if (isSettled(change, 'asked', userId)) return [];
  // A signup has no person in whose name a role could be judged.
  if ('system' in change.asked.by) return whole('exceeds_own_rights');
  if (!(await isMember(tenantId, userId, auth))) return whole('not_member');
  if ((await decidedByDirectory({ db, features: state.features }, 'role', [userId])).length > 0) {
    return whole('directory_managed');
  }
  try {
    await addRoles(giving, 'asked', actor, userId, {
      max: rolesPerUserLimit(state.limits),
      wanted: ({ published, delegation }) => {
        const live = new Set(
          published.effective.objects.flatMap((o) =>
            o.kind === 'role' && isMemberRole(o.body) ? [o.id] : [],
          ),
        );
        const issues = roleIds
          .filter((id) => !live.has(id))
          .map((id) => ({
            path: `roleIds.${id}`,
            code: delegation.portalRoles.has(id) ? 'portal_role' : 'unknown_role',
          }));
        if (issues.length > 0) throw new ValidationError(issues);
        return roleIds;
      },
      decide: async (judge, roles, after) => {
        if (!(await isMember(tenantId, userId, auth))) {
          return [{ path: 'roleIds', code: 'not_member' }];
        }
        const acting = await actingFault(giving, judge, roles);
        if (acting === 'forbidden') return [{ path: 'roleIds', code: 'forbidden' }];
        if (acting.held === null) return [];
        return judge.delegation.uncovered(acting.held, { before: roles.before, after });
      },
    });
    return [];
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return error.issues.flatMap(({ path, code }) => {
      const roleId = path.startsWith('roleIds.') ? path.slice('roleIds.'.length) : null;
      return roleId === null ? whole(code) : [{ userId, roleId, code }];
    });
  }
}

/**
 * The roles of a command whose version is live, person by person, and then its end (`done`). It can stop
 * anywhere and be run again: who got their roles stands in the row. Throws `LayersGone` when the layers
 * were taken back meanwhile, which is asked under the lock for every person and once more at the end.
 */
export async function giveRoles(giving: GivingRoles): Promise<void> {
  const { tenantId, db, change, actor } = giving;
  const refused = await giveToAdmins(giving);
  for (const set of change.asked.roles) {
    await giving.before();
    refused.push(...(await giveSet(giving, set)));
  }
  await withDelegation(tenantId, async (_delegation, stillPublished) => {
    const { pins } = await publishedStackOf(tenantId);
    await markDone(db, actor, change, refused, async (tx) => {
      await lockRoleAssignments(tx);
      await stillPublished({ tx });
      if (!stillPinned(change.asked, pins)) throw new LayersGone();
    });
  }).catch(unlessTaken);
}
