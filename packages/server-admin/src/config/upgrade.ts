// Template upgrades of tenants, staff only (docs/contracts/configuration.md §10.7, R17). Each
// tenant is planned with `planUpgrade` and written with `commitVersion` (one `commitChange`, which
// also rebases an open draft); a tenant that fails stops nobody. Staff's choices on merged patch
// overrides (design part 4, 3.4) are given per tenant, and each tenant is planned with its own
// only. Rolling an upgrade back is the ordinary `rollback` of `@erp/config/server` to the version
// before it (§7.15). Before `commitVersion` the plan's stack is checked against the published one
// by `workflowUpgradeIssues` (T08ES18b, F-21): a tenant-held workflow the upgrade changes runs as
// no more than it did, and no more workflows are live than the tenant's `workflows.active`.
// So is it by `reusedFieldIssues` (review G of chain F, G9): a template field that comes back under
// a removed field's id with another type is refused while the tenant's records hold old values.
// Beside the outcome, never among its issues, stand the `notices` (`roleConditionNotices`, TUI04S01e):
// a role whose own condition the write makes pick records by a value the role cannot see, and which
// workflow, API key or outgoing webhook acts as it (TUI04S01f).
// `rollbackUpgrade` undoes the newest upgrade of one tenant (shared by `upgrades.rollback` and the
// rollback of a rollout, T11ES02b).
// Both report the version they wrote to `platform.tenant_config_state` before they answer (T12HS06),
// so the staff pages show it without a worker.
import {
  ConfigConflictError,
  type ConfigConflictReason,
  type ConfigIssue,
  type ConfigLayer,
  effectiveConfig,
  ID_PATTERN,
  type Pin,
  planUpgrade,
  type UpgradeChoices,
  type UpgradeCurrent,
  type UpgradePlan,
} from '@erp/config';
import {
  commitVersion,
  getDraft,
  getPublished,
  getStoredDraft,
  listVersions,
  type PublishCheck,
  rollback,
  type VersionInfo,
} from '@erp/config/server';
import {
  type Actor,
  authDb,
  configStateMoment,
  configStateOf,
  getTenantDb,
  platformApi,
  reportConfigStates,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import {
  type ActingAsRole,
  actingAsRoles,
  reusedFieldIssues,
  workflowsActiveOf,
} from '@erp/server';
import { scrubError } from '@erp/server/adapters';
import {
  changedRoleConditions,
  type RoleConditionNotice,
  roleConditionNotices,
  type WorkflowUpgradeInput,
  workflowUpgradeIssues,
} from './upgrade-check.ts';

/** The result for one tenant; a failed tenant wrote nothing. `notices` only when there are some. */
export type UpgradeOutcome =
  | {
      tenantId: string;
      ok: true;
      version: number;
      plan: UpgradePlan;
      notices?: RoleConditionNotice[];
    }
  | { tenantId: string; ok: false; code: string; message: string; issues?: ConfigIssue[] };

/** Opens one tenant's database for `planTenantUpgrade`, `applyUpgrade` and `rollbackUpgrade`; a seam. */
export type TenantOpener = (tenantId: string) => TenantDb | Promise<TenantDb>;

/**
 * The default opener: for `tools/seed`, on the role of the process, and for the rollout tick and the staff tasks,
 * whose scope (`withTickReach`) opens by the reach of the database. No staff request calls any of the three: it
 * leaves the tenant to a one-off rollout or a staff task, which write the row in the tenant's own log first.
 */
const openTenant: TenantOpener = (tenantId) => getTenantDb(tenantId);

/** At most this many tenants per call (§10.7). */
export const UPGRADE_TENANTS_MAX = 100;

/** The error codes an outcome names as they are; anything else is `ERROR` (§10.7). */
export const KNOWN_CODES: ReadonlySet<string> = new Set([
  'VALIDATION',
  'CONFLICT',
  'CONFIG_FORMAT',
  'TENANT_NOT_FOUND',
]);

const invalid = (path: string, code: ConfigIssue['code']): ValidationError =>
  new ValidationError([{ path, code }]);

/** Published template versions never change (§9.1), so they are kept for the life of the process. */
const layerCache = new Map<string, ConfigLayer>();

/** The published template version a pin names, or null. */
export async function layerOf(pin: Pin): Promise<ConfigLayer | null> {
  if (typeof pin?.templateId !== 'string' || !ID_PATTERN.test(pin.templateId)) return null;
  if (!Number.isInteger(pin.version) || pin.version < 1) return null;
  const key = `${pin.templateId}:${pin.version}`;
  const cached = layerCache.get(key);
  if (cached) return cached;
  const found = await platformApi().template_version(pin.templateId, pin.version);
  if (!found) return null;
  const layer = { templateId: found.templateId, version: found.version, doc: found.doc };
  layerCache.set(key, layer);
  return layer;
}

/** What is said of an error without a known code, where a row of the platform or its reader sees it. */
export const UNFORESEEN =
  'The upgrade failed for a reason nobody foresaw; the error reports have it.';

/** The same of a workspace whose database takes no change for now: nothing is wrong, and nobody is told. */
export const BEING_MOVED = 'The workspace is being moved or restored; try again in a few minutes.';

/** A failed outcome. */
export type UpgradeFailure = Extract<UpgradeOutcome, { ok: false }>;

/** The error behind a failed outcome, for whoever reports it: the outcome goes to staff without it. */
const causes = new WeakMap<object, unknown>();
export const causeOf = (outcome: object): unknown => causes.get(outcome);

/**
 * A failure as a row of the platform may hold it: the words of an error nobody foresaw can be a
 * customer's, so one fixed sentence stands for them.
 */
export const foreseen = ({ code, message, issues }: Omit<UpgradeFailure, 'tenantId' | 'ok'>) =>
  KNOWN_CODES.has(code)
    ? { code, message, ...(issues ? { issues } : {}) }
    : { code: 'ERROR', message: UNFORESEEN };

/** The outcome of an error: its code when it is one §10.7 names, its message and its issues. */
export function failed(tenantId: string, error: unknown): UpgradeFailure {
  const { code, message, issues } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    issues?: unknown;
  };
  const outcome: UpgradeFailure = {
    tenantId,
    ok: false,
    code: typeof code === 'string' && KNOWN_CODES.has(code) ? code : 'ERROR',
    message: typeof message === 'string' && message !== '' ? message : String(error),
  };
  if (Array.isArray(issues)) outcome.issues = issues as ConfigIssue[];
  causes.set(outcome, error);
  return outcome;
}

/**
 * What `planUpgrade` takes for one tenant: its published version on its layers and, with an open
 * draft, the draft as the store holds it (`getStoredDraft`: its patch entries as patches, so the
 * plan's draft is the one the store will hold after the upgrade). Throws when the tenant has no
 * configuration or its draft is not based on the published version.
 */
export async function upgradeCurrentOf(
  db: TenantDb,
  layerOfPin: (pin: Pin) => Promise<ConfigLayer | null> = layerOf,
): Promise<{ current: UpgradeCurrent; version: number; hasDraft: boolean }> {
  const published = await getPublished(db);
  const draft = await getDraft(db);
  if (!published || !draft) throw new ConfigConflictError('not_provisioned');
  // §7.7: the base of an open draft is always the published version; otherwise a write came between
  if (draft.open && draft.baseVersion !== published.version) {
    throw new ConfigConflictError('stale_base');
  }
  const layers: ConfigLayer[] = [];
  for (const pin of published.pins) {
    const layer = await layerOfPin(pin);
    if (!layer) throw new Error(`template version ${pin.templateId}@${pin.version} is missing`);
    layers.push(layer);
  }
  const current: UpgradeCurrent = { layers, doc: published.doc };
  if (draft.open) {
    const stored = await getStoredDraft(db);
    if (!stored) throw new ConfigConflictError('stale_base');
    current.draft = stored;
  }
  return { current, version: published.version, hasDraft: draft.open };
}

/**
 * The limit `workflows.active` of a tenant, read as `tenantConfig.*` reads its limits
 * (`tenant_runtime(...).limits`; none when no row is found).
 */
export async function workflowsActiveOfTenant(tenantId: string): Promise<number> {
  const runtime = await platformApi('admin').tenant_runtime(tenantId);
  return workflowsActiveOf(runtime?.limits ?? {});
}

/**
 * Runs `write`, which publishes a version of the tenant in its own transaction, and reports that
 * version to the platform; one a tenant published and reported meanwhile stays. The version is
 * written whether or not the platform takes the report: a failure is logged, and the tenant's own
 * job and the next health refresh report it again.
 */
async function reported(tenantId: string, write: () => Promise<VersionInfo>): Promise<VersionInfo> {
  const platform = authDb('admin');
  const before = await configStateMoment(platform);
  const info = await write();
  try {
    await reportConfigStates(platform, [configStateOf(tenantId, info)], before);
  } catch (error) {
    console.error(`upgrade: reporting tenant ${tenantId} failed`, scrubError(error));
  }
  return info;
}

/** What `planTenantUpgrade` found for one tenant; nothing of it is written. */
export interface TenantUpgradePlan {
  /** The tenant's current stack (its published version on its layers, its stored draft). */
  current: UpgradeCurrent;
  /** The tenant's published version. */
  version: number;
  hasDraft: boolean;
  plan: UpgradePlan;
  /**
   * `workflowUpgradeIssues` of the plan's stack against the published one; checked only when the
   * plan has no issues of its own (as `applyUpgrade` checks them), else empty.
   */
  workflowIssues: ConfigIssue[];
  /**
   * `roleConditionNotices` of the same stacks (TUI04S01e): said, never a reason to refuse; empty
   * when the upgrade is refused.
   */
  notices: RoleConditionNotice[];
  /**
   * `reusedFieldIssues` of the same two stacks (`type_changed`), checked and empty as
   * `workflowIssues`. The published version cannot move before the write (`expectedVersion`), so
   * what is judged here is what is written.
   */
  fieldIssues: ConfigIssue[];
}

/** The member `notices` of a result: only when there are some, so any other stays as it was. */
export const withNotices = (notices: RoleConditionNotice[]): { notices?: RoleConditionNotice[] } =>
  notices.length > 0 ? { notices } : {};

/**
 * `roleConditionNotices` of a write nothing refuses. `read` gives the live API keys and webhooks
 * that act as the roles it is asked for (`actingAsRoles`, on the tenant's own database): asked
 * once, only for the roles whose condition changed its meaning, and not at all without one.
 */
async function noticesOf(
  input: WorkflowUpgradeInput,
  issues: readonly ConfigIssue[],
  read: (roleIds: string[]) => Promise<ActingAsRole[]>,
): Promise<RoleConditionNotice[]> {
  const changed = changedRoleConditions(input);
  if (changed.size === 0) return [];
  return roleConditionNotices(input, issues, await read([...changed.keys()]), changed);
}

/** What `planTenantUpgrade` may be given beside the tenant and the target. */
export interface PlanTenantUpgradeOptions {
  /** Staff's choices on merged patch overrides for this tenant (design part 4, 3.4). */
  choices?: UpgradeChoices;
  /** How a pin becomes its template layer; default the process cache of published versions. */
  layerOfPin?: (pin: Pin) => Promise<ConfigLayer | null>;
  /** Opens the tenant's database; default `openTenant`. */
  open?: TenantOpener;
}

/**
 * The read half of an upgrade of one tenant to `target`: its current stack, `planUpgrade`'s plan
 * and the checks of that plan's workflows and fields. Writes nothing to the tenant; throws what `applyUpgrade`
 * would fail the tenant with before writing (`not_provisioned`, `stale_base`, `not_pinned`,
 * `not_newer`, a refused choice). Shared by `applyUpgrade`, `upgrades.plan` and rollout planning,
 * each composing its own result.
 */
export async function planTenantUpgrade(
  tenantId: string,
  target: ConfigLayer,
  options: PlanTenantUpgradeOptions = {},
): Promise<TenantUpgradePlan> {
  const db = await (options.open ?? openTenant)(tenantId);
  const { current, version, hasDraft } = await upgradeCurrentOf(db, options.layerOfPin);
  const plan = planUpgrade(current, target, options.choices);
  if (plan.issues.length > 0) {
    return { current, version, hasDraft, plan, workflowIssues: [], fieldIssues: [], notices: [] };
  }
  const pinned = current.layers.findIndex((l) => l.templateId === target.templateId);
  const layers = current.layers.map((l, n) => (n === pinned ? target : l));
  const input: WorkflowUpgradeInput = {
    before: { layers: current.layers, doc: current.doc },
    after: { layers, doc: plan.doc },
    activeLimit: await workflowsActiveOfTenant(tenantId),
  };
  const workflowIssues = workflowUpgradeIssues(input);
  const fieldIssues = await db.read((tx) =>
    reusedFieldIssues(tx, effectiveConfig(input.before), effectiveConfig(input.after)),
  );
  // An upgrade the checks refuse is not made, so there is nothing to say of it.
  const notices =
    workflowIssues.length > 0 || fieldIssues.length > 0
      ? []
      : await noticesOf(input, workflowIssues, (ids) => db.read((tx) => actingAsRoles(tx, ids)));
  return { current, version, hasDraft, plan, workflowIssues, fieldIssues, notices };
}

/**
 * One tenant: read, plan, check and write the upgraded version. Throws when the tenant fails. The
 * check is pure; `commitVersion` refuses `stale_base` if the published version moved meanwhile.
 */
async function upgradeOne(
  tenantId: string,
  target: ConfigLayer,
  actor: Actor,
  choices: UpgradeChoices | undefined,
  open: TenantOpener,
): Promise<UpgradeOutcome> {
  // One database for the reads and the write.
  const db = await open(tenantId);
  const { version, plan, workflowIssues, fieldIssues, notices } = await planTenantUpgrade(
    tenantId,
    target,
    {
      choices,
      open: () => db,
    },
  );
  if (plan.issues.length > 0) {
    throw new ValidationError(plan.issues, 'the upgraded configuration has issues');
  }
  if (workflowIssues.length > 0) {
    throw new ValidationError(workflowIssues, 'the upgraded workflows have issues');
  }
  if (fieldIssues.length > 0) {
    throw new ValidationError(fieldIssues, 'fields of the upgrade have old values of another type');
  }
  const info = await reported(tenantId, () =>
    commitVersion(db, actor, {
      source: 'upgrade',
      expectedVersion: version,
      pins: plan.pins,
      doc: plan.doc,
    }),
  );
  return { tenantId, ok: true, version: info.version, plan, ...withNotices(notices) };
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * configuration.md §10.7: upgrades each tenant to `target` on its own; one outcome per different
 * tenant id, in the order of first occurrence. The whole call is refused only for a bad list of
 * tenants, `choices` that are no object or name a tenant that is not in the call, or a target
 * that is no published template version. Each tenant is planned with its own entry of `choices`
 * only; a choice `planUpgrade` refuses (an object that is no merged item of that tenant's plan, a
 * unit choice its status does not allow) fails that tenant alone, with nothing written for it.
 * `open` opens each tenant's database; the callers are `tools/seed` and the rollout tick, for a wave and for a
 * one-off upgrade (`upgrades.apply`), both with the default (`openTenant`). For a one-off the tick writes the
 * row in the tenant's own log before it calls; a tenant whose row cannot be written fails alone, unread.
 */
export async function applyUpgrade(
  tenantIds: readonly string[],
  target: Pin,
  actor: Actor,
  choices?: Record<string, UpgradeChoices>,
  open: TenantOpener = openTenant,
): Promise<UpgradeOutcome[]> {
  if (
    !Array.isArray(tenantIds) ||
    tenantIds.length === 0 ||
    tenantIds.length > UPGRADE_TENANTS_MAX
  ) {
    throw invalid('tenantIds', 'out_of_range');
  }
  if (choices !== undefined) {
    const called = new Set(tenantIds);
    if (!isPlainObject(choices) || Object.keys(choices).some((id) => !called.has(id))) {
      throw invalid('choices', 'invalid_shape');
    }
  }
  const layer = await layerOf(target);
  if (!layer) throw invalid('target', 'unknown_template_version');
  const outcomes: UpgradeOutcome[] = [];
  for (const tenantId of new Set(tenantIds)) {
    const mine = choices && Object.hasOwn(choices, tenantId) ? choices[tenantId] : undefined;
    try {
      outcomes.push(await upgradeOne(tenantId, layer, actor, mine, open));
    } catch (error) {
      outcomes.push(failed(tenantId, error));
    }
  }
  return outcomes;
}

/** The note of the version a rolled back upgrade writes. */
export const UPGRADE_ROLLBACK_NOTE = 'Rollback of the template upgrade';

/**
 * The refusal of `rollbackUpgrade`'s workflow check: a `ValidationError` (so `upgrades.rollback`
 * answers VALIDATION with its issues, as before) that a rollout's rollback tells apart as
 * `workflow_issues`.
 */
export class UpgradeRollbackIssuesError extends ValidationError {}

/**
 * The check `rollbackUpgrade` gives the store (§7.15, T08ES18b): `workflowUpgradeIssues` on the
 * published stack and the target version's, read under the store's lock; any issue refuses the
 * rollback, and nothing is written. `tell` gets the notices of a rollback nothing refuses.
 */
function upgradeRollbackCheck(
  activeLimit: number,
  tell: (notices: RoleConditionNotice[]) => void,
): PublishCheck {
  return async ({ before, after, inTransaction }) => {
    const input: WorkflowUpgradeInput = { before, after, activeLimit };
    const issues = workflowUpgradeIssues(input);
    if (issues.length > 0) throw new UpgradeRollbackIssuesError(issues);
    tell(await noticesOf(input, issues, (ids) => inTransaction((tx) => actingAsRoles(tx, ids))));
  };
}

/** What `rollbackUpgrade` may be given. */
export interface RollbackUpgradeOptions {
  /** The version the upgrade wrote; a newest version that is another one is `not_upgraded`. */
  expectVersion?: number;
  /** Opens the tenant's database; default `openTenant`. */
  open?: TenantOpener;
}

/**
 * Undoes the newest upgrade of one tenant with the ordinary `rollback` of the tenant store to the
 * version before it (§7.15), checked under the store's lock by `workflowUpgradeIssues`. Only while
 * nothing was written after it: a newest version that is no upgrade, or not `expectVersion` when
 * given, is refused `not_upgraded` (a later publish or rollback would be lost with it); a tenant
 * without configuration is `not_provisioned`. The answer has `notices` when the way back makes a
 * role's own condition reach what is hidden from it and something acts as that role
 * (`roleConditionNotices`). Shared by the staff tasks `upgrades.rollback` and `rollouts.rollback`.
 */
export async function rollbackUpgrade(
  tenantId: string,
  actor: Actor,
  opts: RollbackUpgradeOptions = {},
): Promise<VersionInfo & { notices?: RoleConditionNotice[] }> {
  const db = await (opts.open ?? openTenant)(tenantId);
  const versions = await listVersions(db);
  const newest = versions[0];
  if (!newest) throw new ConfigConflictError('not_provisioned');
  const notUpgraded = () =>
    new ConfigConflictError('not_upgraded' as unknown as ConfigConflictReason);
  if (
    newest.source !== 'upgrade' ||
    (opts.expectVersion !== undefined && newest.version !== opts.expectVersion)
  ) {
    throw notUpgraded();
  }
  let notices: RoleConditionNotice[] = [];
  const check = upgradeRollbackCheck(await workflowsActiveOfTenant(tenantId), (found) => {
    notices = found;
  });
  try {
    const info = await reported(tenantId, () =>
      rollback(
        db,
        actor,
        {
          toVersion: newest.version - 1,
          // Read before the lock: under it the store refuses when anything was written since.
          expectedVersion: newest.version,
          note: UPGRADE_ROLLBACK_NOTE,
        },
        check,
      ),
    );
    return { ...info, ...withNotices(notices) };
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'stale_base') throw notUpgraded();
    throw error;
  }
}
