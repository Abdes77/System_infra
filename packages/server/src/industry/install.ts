// Installing layers with roles (docs/design/part-48.md D5, D6 and 4.2, Q48.807): `installLayers` adds
// modules and packs to a company, or makes a pack it has the active one, and gives the roles. It is the
// only way in for people, staff, a signup and the repair, which puts back what a rollback took away
// though it had data. One command is four steps, each written down in its row (`./changes.ts`): asked
// (`planned`), one version for all layers (`written`), the roles person by person (`./roles.ts`),
// `done`. The same `commandId` goes on where it stopped or answers what it answered, so a caller that is
// not sure sends it again. What nobody sends again the job `industry.finish` ends (`./finish.ts`).
//
// Before the version, what members still hold of a role that comes back is taken off, so that no old
// assignment wakes up; a repair keeps it, since it was right when the layer left.
//
// Locks, always in this order: the state row of the configuration (the version alone), the role
// assignments, the row of the command.

import type { LayerRef, LayersPlan, LayerTarget, Pin } from '@erp/config';
import {
  ConfigConflictError,
  ConfigFormatError,
  effectiveConfig,
  pinsAfter,
  planLayers,
} from '@erp/config';
import { commitVersion, layerRefsOf, layersOf, MissingLayerError } from '@erp/config/server';
import {
  type Actor,
  currentDbRole,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { MODULES_BY_CONSENT } from '@erp/industry-packs';
import { enqueueJob, jobEvent } from '@erp/jobs';
import { getUserRoleIds, lockRoleAssignments } from '@erp/permissions/server';
import { type ClientAuth, isMember } from '../auth/index.ts';
import { type Delegation, delegationIn, memberRoleIdsIn } from '../delegation.ts';
import type { TenantState } from '../middleware/context.ts';
import { runtimeReader } from '../middleware/tenant-state.ts';
import { reusedFieldIssues } from '../reused-fields.ts';
import { workflowsActiveOf } from '../workflows/publish-check.ts';
import { workflowUpgradeIssues } from '../workflows/upgrade-check.ts';
import {
  type Asked,
  type ChangeKind,
  changeByCommand,
  type IndustryChange,
  type InstallAnswer,
  type InstallBy,
  InstallConflictError,
  isRepair,
  markRevoked,
  markUndone,
  markWritten,
  type RoleSet,
  refusalOf,
  StepTaken,
  takeCommand,
} from './changes.ts';
import {
  type AssignedRole,
  assignedRolesOf,
  broughtRoles,
  type HeldRoles,
  heldRoles,
} from './holders.ts';
import {
  giveRoles,
  grantsIn,
  LayersGone,
  noDeadAssignments,
  type PublishedStack,
  publishedStackOf,
  retireDeadAssignments,
  systemAdminRoles,
} from './roles.ts';

export interface InstallInput {
  tenantId: string;
  /** An API key is no acting person: it is refused. */
  by: InstallBy;
  /** Modules and packs the company does not have. */
  add: readonly Pin[];
  /** Layers to raise to a newer version; only the repair may (people upgrade by `upgrades.*`). */
  upgrade?: readonly Pin[];
  /**
   * The template of the pack that is active afterwards: one it has, or one of `add`. A repair that
   * names none, or that saw an older version than the one published now, leaves the active pack active.
   */
  activate?: string;
  /** Roles to give beside those for admins, added to what each person holds. */
  roles: readonly { userId: string; roleIds: readonly string[] }[];
  /** The published version the caller saw; a repair is planned on the one that is published. */
  expectedVersion: number;
  /** 1 to 100 characters; a person's is a UUID, that of a repair `repair:<version>`. */
  commandId: string;
}

export interface InstallOptions {
  /** The sign-in instance; default: the shared one. */
  auth?: ClientAuth;
  /** Ends the call before the next person's roles; the command can be taken up again. */
  signal?: AbortSignal;
}

/** The job that ends what a stop left of a command (`./finish.ts`), and when it looks. */
export const INDUSTRY_FINISH_JOB = 'industry.finish';
export const FINISH_AFTER_MS = 60_000;
const finishAt = () => ({ runAt: new Date(Date.now() + FINISH_AFTER_MS) });

/**
 * Where a test may stop a command: after a step is written, before each person, and (`looked`) in the
 * transaction of the version, after the last look at who holds a role.
 */
export type InstallSeamPoint = 'planned' | 'checked' | 'looked' | 'written' | 'person' | 'done';
type Seam = (point: InstallSeamPoint) => Promise<void>;
let seam: Seam | null = null;
/** Tests only: runs `fn` at each point; what it throws stops the command there. Null removes it. */
export function setInstallSeam(fn: Seam | null): void {
  seam = fn;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
const invalid = (path: string, code = 'invalid_shape'): ValidationError =>
  new ValidationError([{ path, code }]);

// ---------- what is asked ----------

/** The id of a repair names the version that took the layers away. */
const REPAIR = /^repair:[1-9]\d*$/;

/**
 * Who asks, when it is one of the four that may; anybody else is refused, a key too. A repair is one
 * only under the id of a repair, which no other command can have: neither can stand for the other.
 */
function actingOf(by: unknown, commandId: unknown): InstallBy {
  if (typeof by === 'object' && by !== null) {
    const { user, staff, system, restored } = by as Record<string, unknown>;
    const members = Object.keys(by).length;
    if (members === 1) {
      if (isId(user)) return { user };
      if (isId(staff)) return { staff };
      if (system === 'signup') return { system };
    }
    if (system === 'repair' && REPAIR.test(String(commandId))) {
      if (members === 1) return { system };
      if (members === 2 && restored === true) return { system, restored };
    }
  }
  throw new ForbiddenError();
}

function pinsOf(pins: unknown, path: string): Pin[] {
  if (!Array.isArray(pins)) throw invalid(path);
  return pins.map((pin: Pin, i): Pin => {
    if (!isId(pin?.templateId) || !Number.isInteger(pin.version)) throw invalid(`${path}[${i}]`);
    return { templateId: pin.templateId, version: pin.version };
  });
}

/** The sets one per person, without what is named twice, so that equal content is equal. */
function setsOf(roles: InstallInput['roles']): RoleSet[] {
  if (!Array.isArray(roles)) throw invalid('roles');
  const sets = new Map<string, Set<string>>();
  roles.forEach((set: InstallInput['roles'][number], i) => {
    if (!isId(set?.userId)) throw invalid(`roles[${i}].userId`, 'invalid_id');
    if (!Array.isArray(set.roleIds) || !set.roleIds.every(isId)) {
      throw invalid(`roles[${i}].roleIds`, 'invalid_id');
    }
    const ids = sets.get(set.userId) ?? new Set<string>();
    for (const id of set.roleIds) ids.add(id);
    if (ids.size > 0) sets.set(set.userId, ids);
  });
  return [...sets].map(([userId, ids]) => ({ userId, roleIds: [...ids].sort() }));
}

/** The input in one form; throws for one that says nothing or is not of its shape. */
function askedOf(input: InstallInput): Asked {
  const { activate = null, expectedVersion, commandId } = input;
  const by = actingOf(input.by, commandId);
  if (typeof commandId !== 'string' || commandId.length < 1 || commandId.length > 100) {
    throw invalid('commandId');
  }
  if (!isRepair(by) && REPAIR.test(commandId)) throw invalid('commandId');
  if (input.upgrade !== undefined && !isRepair(by)) throw invalid('upgrade');
  const add = pinsOf(input.add, 'add');
  const upgrade = pinsOf(input.upgrade ?? [], 'upgrade');
  if (add.length + upgrade.length === 0 && activate === null) throw invalid('add');
  if (activate !== null && !isId(activate)) throw invalid('activate', 'invalid_id');
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) throw invalid('expectedVersion');
  return {
    ...{ by, add, activate, roles: setsOf(input.roles), expectedVersion },
    ...(isRepair(by) ? { upgrade } : {}),
  };
}

const actorOf = (by: InstallBy, requestId: string): Actor => ({
  userId: 'user' in by ? by.user : null,
  staffId: 'staff' in by ? by.staff : null,
  requestId,
});

// ---------- who may ----------

/** The refs of the layers named; null when one is no published version, which the plan refuses. */
async function refsOf(pins: readonly Pin[]): Promise<LayerRef[] | null> {
  try {
    return await layerRefsOf(pins);
  } catch (error) {
    if (error instanceof MissingLayerError) return null;
    throw error;
  }
}

/** The grants an acting member needs in the published configuration. */
function requireGrants(published: PublishedStack, held: readonly string[], asked: Asked): void {
  const grants = grantsIn(published.effective, held);
  if (!grants.customize) throw new ForbiddenError();
  if (asked.roles.length > 0 && !grants.manageMembers) throw new ForbiddenError();
}

/**
 * Asked before anything is written, and again whenever the command is sent again. A member needs
 * `customize`, and to give roles `manageMembers` too, which `customize` does not imply. Staff come only
 * from the staff API, whose door asks their rights: no other process installs in their name.
 */
async function guard(
  tenantId: string,
  db: TenantDb,
  asked: Asked,
  auth: ClientAuth | undefined,
): Promise<PublishedStack> {
  const { by } = asked;
  if ('user' in by && !(await isMember(tenantId, by.user, auth))) throw new ForbiddenError();
  if ('staff' in by && currentDbRole() !== 'admin') throw new ForbiddenError();
  const published = await publishedStackOf(tenantId);
  if ('user' in by) requireGrants(published, await getUserRoleIds(db, by.user), asked);
  for (const [i, pin] of asked.add.entries()) {
    const ref = (await refsOf([pin]))?.[0];
    if (ref?.kind === 'module' && (MODULES_BY_CONSENT as readonly string[]).includes(ref.key)) {
      throw invalid(`add[${i}]`, 'by_consent');
    }
  }
  return published;
}

// ---------- the plan ----------

const activePack = (layers: readonly LayerRef[] | PublishedStack['layers']): string | null =>
  layers.findLast((layer) => layer.kind === 'pack')?.templateId ?? null;

/** What the command does to the company's industry, as far as the pins and the input say. */
function kindOf(before: string | null, after: string | null): ChangeKind {
  if (after === before) return 'add_modules';
  return before === null ? 'apply' : 'change';
}

interface InstallPlan {
  plan: LayersPlan;
  /** The roles that are live with this version and not before it. */
  brought: ReadonlySet<string>;
  /** What the version does to the roles in somebody's hands; `held`: those of the acting person. */
  judge: (assigned: readonly AssignedRole[], held: readonly string[] | null) => HeldRoles;
  packAfter: string | null;
  modulesAdded: string[];
  /** The roles for admins that come with this version. */
  admins: string[];
}

/** The issues of a list as the refusal of the whole command. */
function refuseWith(issues: readonly ValidationIssue[], message?: string): void {
  if (issues.length > 0) throw new ValidationError([...issues], message);
}

/**
 * The plan of the command against the published stack, with every check an upgrade has
 * (`planTenantUpgrade` of `@erp/server-admin`) and that of the roles in somebody's hands. Nothing is
 * written; a `ValidationError` ends the command.
 *
 * A role that comes back is judged by the configuration with the new layers, by what the acting person
 * holds and the roles for admins this command gives them; what they still hold of a role that comes
 * back itself never counts.
 */
async function planInstall(
  db: TenantDb,
  before: PublishedStack,
  asked: Asked,
  limits: TenantState['limits'],
): Promise<InstallPlan> {
  const adding = await refsOf(asked.add);
  if (!adding) throw invalid('add', 'unknown_template_version');
  const raising = await refsOf(asked.upgrade ?? []);
  if (!raising) throw invalid('upgrade', 'unknown_template_version');
  const targets: LayerTarget[] = [
    ...adding.map((layer): LayerTarget => ({ do: 'add', layer })),
    ...raising.map((layer): LayerTarget => ({ do: 'upgrade', layer })),
    ...(asked.activate ? [{ do: 'activate' as const, templateId: asked.activate }] : []),
  ];
  const pins = pinsAfter(await layerRefsOf(before.pins), targets);
  const layers = await layersOf(pins);
  const plan = planLayers({ layers: before.layers, doc: before.doc }, layers, targets);
  // A missing module comes first: the issues beside it are what its absence leaves open.
  const missing = (issue: ValidationIssue): number => (issue.code === 'requires' ? 0 : 1);
  refuseWith(
    plan.issues.toSorted((a, b) => missing(a) - missing(b)),
    'the configuration with these layers has issues',
  );

  const stacks = {
    before: { layers: before.layers, doc: before.doc },
    after: { layers, doc: plan.doc },
  };
  refuseWith(
    workflowUpgradeIssues({ ...stacks, activeLimit: workflowsActiveOf(limits) }),
    'the workflows with these layers have issues',
  );
  const [was, now] = [before.effective, effectiveConfig(stacks.after)];
  refuseWith(await db.read((tx) => reusedFieldIssues(tx, was, now)));

  const brought = broughtRoles(was, now);
  const { give, refused } = systemAdminRoles({ layers, effective: now });
  let next: Delegation | undefined;
  const coveredBy = (held: readonly string[]) => {
    const own = held.filter((id) => !brought.has(id));
    return (roleId: string): boolean => {
      next ??= delegationIn({ version: before.version, layers, doc: plan.doc });
      const { managers, portalRoles } = next;
      const manages = own.some((id) => managers.includes(id));
      const roles = manages ? [...own, ...give.filter((id) => brought.has(id))] : own;
      const audience = portalRoles.has(roleId) ? 'portal' : 'members';
      return next.uncovered(roles, { before: [], after: [roleId] }, audience).length === 0;
    };
  };
  const { by } = asked;
  const signup = 'system' in by && by.system === 'signup';
  const judge: InstallPlan['judge'] = (assigned, held) =>
    heldRoles({
      ...{ before: was, after: now, assigned, brought },
      heldRoleIds: held,
      // A signup has no person who could cover a role: a doubt is a refusal.
      covers: held ? coveredBy(held) : signup ? () => false : null,
    });
  const held = 'user' in by ? await getUserRoleIds(db, by.user) : null;
  refuseWith(judge(await db.read((tx) => assignedRolesOf(tx, was)), held).issues);
  return {
    ...{ plan, brought, judge },
    packAfter: activePack(layers),
    modulesAdded: plan.added.filter(({ kind }) => kind === 'module').map(({ key }) => key),
    admins: [...give, ...refused.map(({ roleId }) => roleId)].filter((id) =>
      // One that no longer meets its rule is named when the roles are given.
      brought.has(id),
    ),
  };
}

// ---------- the version ----------

/** A member holds a role again that the version would wake up: it is taken off and asked anew. */
class DeadAssignment extends Error {}
/** How often old assignments are taken off again, or a repair starts again, before it gives up. */
const TRIES = 5;

/**
 * What a repair does now. The version it saw is not compared: when another one is published meanwhile,
 * the layers still have to come back, but which pack is active is what the company chose since.
 */
function repairNow(asked: Asked, before: PublishedStack): Asked {
  const active = activePack(before.layers);
  const fresh = before.version === asked.expectedVersion;
  const activate = fresh ? (asked.activate ?? active) : (active ?? asked.activate);
  return { ...asked, activate, expectedVersion: before.version };
}

/**
 * Step 2: one version with all layers, and the row says `written` in the same transaction. Under the
 * lock of the role assignments the acting person and the roles in somebody's hands are asked again: a
 * role write that waits for the lock is judged by the new version afterwards (`withDelegation`), one
 * that came first is seen here. Answers the row as it stands then.
 *
 * Once the plan is judged, the old assignments of the roles it brings are taken off; one that is there
 * again under the lock starts all of this anew.
 */
async function writeVersion(run: Running, change: IndustryChange): Promise<IndustryChange> {
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    try {
      return await tryVersion(run, change);
    } catch (error) {
      if (!(error instanceof DeadAssignment)) throw error;
    }
  }
  throw new Error('old assignments kept coming back while layers were installed');
}

async function tryVersion(
  { tenantId, db, actor, state, auth }: Running,
  change: IndustryChange,
): Promise<IndustryChange> {
  const { commandId } = change;
  const before = await publishedStackOf(tenantId);
  const repair = isRepair(change.asked.by);
  const asked = repair ? repairNow(change.asked, before) : change.asked;
  if (before.version !== asked.expectedVersion) throw new ConfigConflictError('stale_base');
  const install = await planInstall(db, before, asked, state.limits);
  const brought = [...install.brought];
  // What members held when the layer left was right then, but not what an older copy says they held.
  const retires = !isRepair(asked.by) || asked.by.restored === true;
  if (retires) {
    await retireDeadAssignments(db, actor, brought, (tx, set) => markRevoked(tx, commandId, set));
  }
  await seam?.('checked');
  const alongside = async (tx: TenantWriteTx, { version }: { version: number }) => {
    await lockRoleAssignments(tx);
    const { by } = asked;
    let own: string[] | null = null;
    if ('user' in by) {
      if (!(await isMember(tenantId, by.user, auth))) throw new ForbiddenError();
      own = await memberRoleIdsIn(tx, by.user);
      // `before` is the version the new one takes the place of: the store compared it under its lock.
      requireGrants(before, own, asked);
    }
    const held = install.judge(await assignedRolesOf(tx, before.effective), own);
    refuseWith(held.issues);
    if (retires && !(await noDeadAssignments(tx, brought))) throw new DeadAssignment();
    const packBefore = activePack(before.layers);
    await markWritten(tx, commandId, {
      asked,
      kind: repair ? 'repair' : kindOf(packBefore, install.packAfter),
      ...{ fromVersion: before.version, version, packBefore, packAfter: install.packAfter },
      ...{ modulesAdded: install.modulesAdded, admins: install.admins },
      ...{ widened: held.widened, stillAssigned: held.stillAssigned },
    });
    // A look of its own: the one asked for with the row may be over by now, a repair's always.
    await enqueueJob(tx, INDUSTRY_FINISH_JOB, {}, finishAt());
    await seam?.('looked');
  };
  const { pins, doc } = install.plan;
  await commitVersion(
    db,
    actor,
    { source: 'upgrade', expectedVersion: before.version, pins, doc },
    { alongside },
  );
  return reread(db, change);
}

const reread = async (db: TenantDb, change: IndustryChange): Promise<IndustryChange> =>
  (await changeByCommand(db, change.commandId)) ?? change;

// ---------- the command ----------

/** What every step of one call needs. */
interface Running extends InstallOptions {
  tenantId: string;
  db: TenantDb;
  actor: Actor;
  state: Pick<TenantState, 'features' | 'limits'>;
  auth: ClientAuth | undefined;
}

/** A call of the command `commandId`, in the name of whoever asked for it. */
export async function runningOf(
  tenantId: string,
  commandId: string,
  { by }: Asked,
  { auth, signal }: InstallOptions = {},
): Promise<Running> {
  // Read now, not from the request path's cache.
  const state = await runtimeReader().get(tenantId);
  return {
    ...{ tenantId, db: getTenantDb(tenantId), actor: actorOf(by, `industry:${commandId}`) },
    ...{ auth, signal },
    state: { features: state?.features ?? [], limits: state?.limits ?? {} },
  };
}

/** Why a try to write the version ends the command for good; null: it may be sent again. */
export function refusedFor(error: unknown): { reason: string; issues: ValidationIssue[] } | null {
  if (error instanceof ForbiddenError) return { reason: 'forbidden', issues: [] };
  if (!(error instanceof ValidationError)) return null;
  return { reason: error.issues[0]?.code ?? 'validation', issues: [...error.issues] };
}

/**
 * Step 2 with its refusals: a refused command is `undone` and answers the same from now on. When two
 * calls with one id run at once, the later one finds the version of the other: it meets `stale_base`,
 * or roles that are given already, and goes on from what the row says.
 */
async function writeOrRefuse(run: Running, change: IndustryChange): Promise<IndustryChange> {
  try {
    return await writeVersion(run, change);
  } catch (thrown) {
    const error =
      thrown instanceof ConfigFormatError ? new ValidationError([...thrown.issues]) : thrown;
    const refused = refusedFor(error);
    if (refused) {
      const { reason, issues } = refused;
      if (await markUndone(run.db, run.actor, change, 'planned', reason, issues)) throw error;
    }
    const stale = error instanceof ConfigConflictError && error.reason === 'stale_base';
    if (refused || stale || error instanceof StepTaken) {
      const now = await reread(run.db, change);
      if (now.state !== 'planned') return now;
    }
    throw error;
  }
}

/**
 * Carries a command on from where its row says it stands, to its end. It asks nobody at the door: of a
 * version that is live only the roles are left, and each of them is judged when it is given.
 */
export async function carryOn(run: Running, taken: IndustryChange): Promise<InstallAnswer> {
  let change = taken;
  if (change.state === 'planned') {
    await seam?.('planned');
    change = await writeOrRefuse(run, change);
  }
  if (change.state === 'written') {
    await seam?.('written');
    try {
      const before = async () => {
        run.signal?.throwIfAborted();
        await seam?.('person');
      };
      await giveRoles({ ...run, change, before });
    } catch (error) {
      if (!(error instanceof LayersGone)) throw error;
      if (await markUndone(run.db, run.actor, change, 'written', 'rolled_back')) {
        throw new InstallConflictError('rolled_back');
      }
    }
    change = await reread(run.db, change);
    await seam?.('done');
  }
  if (change.state !== 'done' || !change.answer) throw refusalOf(change);
  return change.answer;
}

/**
 * Adds modules and packs to a company, or makes a pack the active one, in one version, and gives the
 * roles: the roles for admins of what it brings to everybody who manages members, and the sets of
 * `roles` in the name of the acting person, who must cover each of them. What is not given is named in
 * the answer (`refused`).
 *
 * Refused: `ForbiddenError` for whoever may not, before anything is written; `ValidationError` for a
 * plan with issues and, for a member, for a role in somebody's hands that the version makes give more
 * than the member may give (`exceeds_own_rights`) or that comes back while a key, an address or the like
 * still names it and the member does not cover it (`role_still_assigned`); `ConfigConflictError`
 * `stale_base` when another version was published, after which the same command may be sent with the
 * newer `expectedVersion` until the job ends it, 60 seconds after it was first sent: from then on it
 * answers a `ValidationError` with that code and a new `commandId` is needed; `InstallConflictError`.
 * What members still held of a role that comes back is taken off (`revoked`), and given again only when
 * `roles` names it.
 *
 * A repair adds, raises and activates in one version, keeps what members held, and can always be sent
 * again: until its version is live it is planned anew with what is given now, and no other version that
 * is published meanwhile and no earlier refusal ends it.
 */
export async function installLayers(
  input: InstallInput,
  options: InstallOptions = {},
): Promise<InstallAnswer> {
  const asked = askedOf(input);
  if (!isRepair(asked.by)) return runCommand(input, asked, options);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await runCommand(input, asked, options);
    } catch (error) {
      if (!movedAway(error)) throw error;
      if (attempt === TRIES) {
        throw new Error('the configuration kept changing during a repair', { cause: error });
      }
    }
  }
}

/** Whether a repair is to start again: another version was published, or took its layers back. */
const movedAway = (error: unknown): boolean =>
  (error instanceof ConfigConflictError && error.reason === 'stale_base') ||
  (error instanceof InstallConflictError && error.reason === 'rolled_back');

async function runCommand(
  { tenantId, commandId }: InstallInput,
  asked: Asked,
  options: InstallOptions,
): Promise<InstallAnswer> {
  const db = getTenantDb(tenantId);
  const published = await guard(tenantId, db, asked, options.auth);
  const packBefore = activePack(published.layers);
  const added = activePack((await refsOf(asked.add)) ?? []);
  const run = await runningOf(tenantId, commandId, asked, options);
  const change = await takeCommand(db, run.actor, commandId, asked, {
    kind: isRepair(asked.by) ? 'repair' : kindOf(packBefore, asked.activate ?? added ?? packBefore),
    packBefore,
    events: [jobEvent(INDUSTRY_FINISH_JOB, {}, finishAt())],
  });
  return carryOn(run, change);
}
