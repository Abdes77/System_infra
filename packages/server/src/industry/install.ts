// Installing layers with roles (docs/design/part-48.md D5, D6 and 4.2, Q48.807): `installLayers` adds
// modules and packs to a company, or makes a pack it has the active one, and gives the roles. It is the
// only way in for people, staff and a signup. One command is four steps, each written down in its row
// (`./changes.ts`): asked (`planned`), one version for all layers (`written`), the roles person by
// person (`./roles.ts`), `done`. The same `commandId` goes on where it stopped or answers what it
// answered, so a caller that is not sure sends it again.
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
import { getUserRoleIds, lockRoleAssignments } from '@erp/permissions/server';
import { type ClientAuth, isMember } from '../auth/index.ts';
import { memberRoleIdsIn } from '../delegation.ts';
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
  markUndone,
  markWritten,
  type RoleSet,
  refusalOf,
  StepTaken,
  takeCommand,
} from './changes.ts';
import { assignedRolesOf, heldRoles, type TouchedRoles, touchedRoles } from './holders.ts';
import {
  giveRoles,
  grantsIn,
  LayersGone,
  type PublishedStack,
  publishedStackOf,
  systemAdminRoles,
} from './roles.ts';

export interface InstallInput {
  tenantId: string;
  /** An API key is no acting person: it is refused. */
  by: InstallBy;
  /** Modules and packs the company does not have. */
  add: readonly Pin[];
  /** The template of the pack that is active afterwards: one it has, or one of `add`. */
  activate?: string;
  /** Roles to give beside those for admins, added to what each person holds. */
  roles: readonly { userId: string; roleIds: readonly string[] }[];
  /** The published version the caller saw. */
  expectedVersion: number;
  /** 1 to 100 characters; a person's is a UUID. */
  commandId: string;
}

export interface InstallOptions {
  /** The sign-in instance; default: the shared one. */
  auth?: ClientAuth;
}

/** Where a test may stop a command: after a step is written, and before each person. */
export type InstallSeamPoint = 'planned' | 'checked' | 'written' | 'person' | 'done';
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

/** Who asks, when it is one of the three that may; anybody else is refused, a key too. */
function actingOf(by: unknown): InstallBy {
  if (typeof by === 'object' && by !== null && Object.keys(by).length === 1) {
    const { user, staff, system } = by as { user?: unknown; staff?: unknown; system?: unknown };
    if (isId(user)) return { user };
    if (isId(staff)) return { staff };
    if (system === 'signup') return { system };
  }
  throw new ForbiddenError();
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
  const by = actingOf(input.by);
  const { add, activate = null, expectedVersion, commandId } = input;
  if (typeof commandId !== 'string' || commandId.length < 1 || commandId.length > 100) {
    throw invalid('commandId');
  }
  if (!Array.isArray(add) || (add.length === 0 && activate === null)) throw invalid('add');
  if (activate !== null && !isId(activate)) throw invalid('activate', 'invalid_id');
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) throw invalid('expectedVersion');
  const pins = add.map((pin: Pin, i): Pin => {
    if (!isId(pin?.templateId) || !Number.isInteger(pin.version)) throw invalid(`add[${i}]`);
    return { templateId: pin.templateId, version: pin.version };
  });
  return { by, add: pins, activate, roles: setsOf(input.roles), expectedVersion };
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
  touched: TouchedRoles;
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
 */
async function planInstall(
  db: TenantDb,
  before: PublishedStack,
  asked: Asked,
  limits: TenantState['limits'],
): Promise<InstallPlan> {
  const adding = await refsOf(asked.add);
  if (!adding) throw invalid('add', 'unknown_template_version');
  const targets: LayerTarget[] = [
    ...adding.map((layer): LayerTarget => ({ do: 'add', layer })),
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

  const touched = touchedRoles(was, now, plan.widened);
  const assigned = await db.read((tx) => assignedRolesOf(tx, was));
  refuseWith(heldRoles(assigned, touched, 'user' in asked.by).issues);
  const { give, refused } = systemAdminRoles({ layers, effective: now });
  return {
    ...{ plan, touched },
    packAfter: activePack(layers),
    modulesAdded: plan.added.filter(({ kind }) => kind === 'module').map(({ key }) => key),
    admins: [...give, ...refused.map(({ roleId }) => roleId)].filter((id) =>
      // One that no longer meets its rule is named when the roles are given.
      touched.brought.has(id),
    ),
  };
}

// ---------- the version ----------

/**
 * Step 2: one version with all layers, and the row says `written` in the same transaction. Under the
 * lock of the role assignments the acting person and the roles in somebody's hands are asked again: a
 * role write that waits for the lock is judged by the new version afterwards (`withDelegation`), one
 * that came first is seen here. Answers the row as it stands then.
 */
async function writeVersion(
  { tenantId, db, actor, state, auth }: Running,
  change: IndustryChange,
): Promise<IndustryChange> {
  const { asked, commandId } = change;
  const before = await publishedStackOf(tenantId);
  if (before.version !== asked.expectedVersion) throw new ConfigConflictError('stale_base');
  const install = await planInstall(db, before, asked, state.limits);
  await seam?.('checked');
  const alongside = async (tx: TenantWriteTx, { version }: { version: number }) => {
    await lockRoleAssignments(tx);
    const { by } = asked;
    if ('user' in by) {
      if (!(await isMember(tenantId, by.user, auth))) throw new ForbiddenError();
      // `before` is the version the new one takes the place of: the store compared it under its lock.
      requireGrants(before, await memberRoleIdsIn(tx, by.user), asked);
    }
    const held = heldRoles(
      await assignedRolesOf(tx, before.effective),
      install.touched,
      'user' in by,
    );
    refuseWith(held.issues);
    const packBefore = activePack(before.layers);
    await markWritten(tx, commandId, {
      kind: kindOf(packBefore, install.packAfter),
      ...{ fromVersion: before.version, version, packBefore, packAfter: install.packAfter },
      ...{ modulesAdded: install.modulesAdded, admins: install.admins, widened: held.widened },
    });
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
interface Running {
  tenantId: string;
  db: TenantDb;
  actor: Actor;
  state: Pick<TenantState, 'features' | 'limits'>;
  auth: ClientAuth | undefined;
}

/** Why a try to write the version ends the command for good; null: it may be sent again. */
function refusedFor(error: unknown): { reason: string; issues: ValidationIssue[] } | null {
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

/** Carries a command on from where its row says it stands, to its end. */
async function carryOn(run: Running, taken: IndustryChange): Promise<InstallAnswer> {
  let change = taken;
  if (change.state === 'planned') {
    await seam?.('planned');
    change = await writeOrRefuse(run, change);
  }
  if (change.state === 'written') {
    await seam?.('written');
    try {
      await giveRoles({ ...run, change, before: async () => seam?.('person') });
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
 * plan with issues, for a role that comes back while it is still assigned (`role_still_assigned`) and,
 * for a member, for a role in somebody's hands that the version changes (`exceeds_own_rights`);
 * `ConfigConflictError` `stale_base` when another version was published, after which the same command
 * may be sent with the newer `expectedVersion`; `InstallConflictError`.
 */
export async function installLayers(
  input: InstallInput,
  { auth }: InstallOptions = {},
): Promise<InstallAnswer> {
  const asked = askedOf(input);
  const { tenantId, commandId } = input;
  const db = getTenantDb(tenantId);
  const published = await guard(tenantId, db, asked, auth);
  const packBefore = activePack(published.layers);
  const added = activePack((await refsOf(asked.add)) ?? []);
  const actor = actorOf(asked.by, `industry:${commandId}`);
  const change = await takeCommand(db, actor, commandId, asked, {
    kind: kindOf(packBefore, asked.activate ?? added ?? packBefore),
    packBefore,
  });
  // Read now, not from the request path's cache.
  const state = await runtimeReader().get(tenantId);
  const run: Running = {
    ...{ tenantId, db, actor, auth },
    state: { features: state?.features ?? [], limits: state?.limits ?? {} },
  };
  return carryOn(run, change);
}
