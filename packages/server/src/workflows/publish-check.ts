// What a publish or a rollback checks of the workflows it makes live (docs/design/part-08.md
// 2.25, 2.26, 4.3; decision 012): a member cannot use a workflow to act beyond their own rights.
// A workflow that is new or changed, or whose service role changed, must run as a role the acting
// user holds all of (`coverIssues`, else `run_as_exceeds`), and its formulas may name only what
// that user can see (else `invalid_formula`); and no more workflows are enabled than the limit
// `workflows.active` (`too_many_active`). Template objects the tenant did not change are not
// checked, nor is staff's work: staff wrote them. Pure: no I/O; the stacks are not changed.
import { isDeepStrictEqual } from 'node:util';
import {
  type ConfigIssue,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  type LiveObject,
  rolesOf,
  toSchemaView,
  workflowFormulaIssues,
} from '@erp/config';
import {
  buildAccessPolicy,
  coverIssues,
  type Grants,
  grantsOf,
  type RoleDef,
} from '@erp/permissions';
import type { AccessPolicy } from '@erp/records/model';

/** The plan limit (or override) of the enabled workflows of a tenant. */
export const WORKFLOWS_ACTIVE_KEY = 'workflows.active';
/** The limit when the plan and the override name none. */
export const WORKFLOWS_ACTIVE_DEFAULT = 50;

/** `workflows.active` of the request's limits (`ctx.limits`) when a positive integer, else 50. */
export function workflowsActiveOf(limits: Readonly<Record<string, number>>): number {
  const v = Object.hasOwn(limits, WORKFLOWS_ACTIVE_KEY) ? limits[WORKFLOWS_ACTIVE_KEY] : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : WORKFLOWS_ACTIVE_DEFAULT;
}

/** The acting user's rights in the published configuration. */
export interface PublishHolder {
  policy: AccessPolicy;
  grants: Grants;
}

/**
 * The policy and grants `roleIds` give `userId` in the published configuration `before` (never a
 * draft or a preview): the same as the request path builds from the published version.
 */
export function publishedHolder(
  before: ConfigStack,
  roleIds: readonly string[],
  userId: string,
): PublishHolder {
  const roles = rolesOf(effectiveConfig(before), roleIds);
  return { policy: buildAccessPolicy(roles, { id: userId }), grants: grantsOf(roles) };
}

/**
 * The one predicate of the hidden-field rule (2.26): a field is hidden from the holder when its
 * record type has no entry in the policy (and the policy has no `all`), when that entry does not
 * allow reading, or when the field is in its `hidden`.
 */
export function hiddenFor(holder: {
  policy: AccessPolicy;
}): (typeId: string, fieldId: string) => boolean {
  const { types, all } = holder.policy;
  return (typeId, fieldId) => {
    const entry = Object.hasOwn(types, typeId) ? types[typeId] : all;
    if (entry === undefined) return true;
    if (entry.read?.allow !== true) return true;
    return Array.isArray(entry.hidden) && entry.hidden.includes(fieldId);
  };
}

type LiveWorkflow = LiveObject<'workflow'>;
type LiveRole = LiveObject<'role'>;

const workflowsOf = (effective: EffectiveConfig): LiveWorkflow[] =>
  effective.objects.filter((o): o is LiveWorkflow => o.kind === 'workflow');

const byId = <K extends LiveObject['kind']>(
  effective: EffectiveConfig,
  kind: K,
): Map<string, Extract<LiveObject, { kind: K }>> =>
  new Map(
    effective.objects
      .filter((o): o is Extract<LiveObject, { kind: K }> => o.kind === kind)
      .map((o) => [o.id, o]),
  );

/** The ids of the entries of a tenant document (whole bodies, patches and tombstones alike). */
function entryIds(doc: unknown): Set<string> {
  const objects = (doc as { objects?: unknown } | null)?.objects;
  const ids = new Set<string>();
  if (!Array.isArray(objects)) return ids;
  for (const entry of objects) {
    const id = (entry as { id?: unknown } | null)?.id;
    if (typeof id === 'string') ids.add(id);
  }
  return ids;
}

const roleDefOf = (role: LiveRole): RoleDef => ({
  id: role.id,
  grants: role.body.grants,
  rules: role.body.rules,
});

/** Whether a role's definition (its grants and rules) differs between two versions. */
const roleDiffers = (before: LiveRole | undefined, after: LiveRole | undefined): boolean =>
  before === undefined ||
  after === undefined ||
  !isDeepStrictEqual(before.body.grants, after.body.grants) ||
  !isDeepStrictEqual(before.body.rules, after.body.rules);

export interface WorkflowPublishInput {
  /** The acting user's published rights; not read when `staff`. */
  holder: PublishHolder;
  /** Staff (`actor.staffId` set): only the limit applies. */
  staff: boolean;
  /** `workflowsActiveOf(ctx.limits)`. */
  activeLimit: number;
  /** The published stack; null when nothing is published. */
  before: ConfigStack | null;
  /** The stack the write publishes. */
  after: ConfigStack;
}

/**
 * The issues of a publish or a rollback from `before` to `after` (design 2.25, 2.26, 4.3). Each
 * live, enabled workflow of `after` that the tenant document of `after` holds (it or its service
 * role) is checked when it is not live in `before`, its body differs, or it runs as a role whose
 * grants or rules differ: `run_as_exceeds` when the holder does not hold all of that role (the
 * message is the JSON of the `coverIssues`), `invalid_formula` when a formula names what the
 * holder cannot see. Staff skip both. Then, for everyone, `too_many_active` when more workflows
 * of `after` are live and enabled (templates included) than `activeLimit`.
 */
export function workflowPublishIssues(input: WorkflowPublishInput): ConfigIssue[] {
  const { holder, staff, activeLimit, before, after } = input;
  const next = effectiveConfig(after);
  const prev: EffectiveConfig = before === null ? { objects: [] } : effectiveConfig(before);
  const enabled = workflowsOf(next).filter((w) => w.body.enabled === true);
  const issues: ConfigIssue[] = [];

  if (!staff) {
    const own = entryIds(after.doc);
    const prevWorkflows = byId(prev, 'workflow');
    const prevRoles = byId(prev, 'role');
    const nextRoles = byId(next, 'role');
    const schema = toSchemaView(next);
    const hidden = hiddenFor(holder);
    for (const w of enabled) {
      const runAs = w.body.runAs;
      const roleId = runAs?.kind === 'role' ? runAs.roleId : undefined;
      // A template object the tenant did not change: staff wrote it (design 2.25).
      if (!own.has(w.id) && (roleId === undefined || !own.has(roleId))) continue;
      const was = prevWorkflows.get(w.id);
      const role = roleId === undefined ? undefined : nextRoles.get(roleId);
      const changed =
        was === undefined ||
        !isDeepStrictEqual(was.body, w.body) ||
        (roleId !== undefined && roleDiffers(prevRoles.get(roleId), role));
      if (!changed) continue;
      const path = `objects.${w.id}`;
      if (role !== undefined) {
        const cover = coverIssues(holder, roleDefOf(role));
        if (cover.length > 0) {
          issues.push({ path, code: 'run_as_exceeds', message: JSON.stringify(cover) });
        }
      }
      const formula = workflowFormulaIssues(schema, w.body, { hidden });
      if (formula.length > 0) {
        issues.push({
          path,
          code: 'invalid_formula',
          message: JSON.stringify(formula.map((i) => ({ path: i.path, code: i.code }))),
        });
      }
    }
  }

  if (enabled.length > activeLimit) {
    issues.push({ path: 'objects', code: 'too_many_active', message: WORKFLOWS_ACTIVE_KEY });
  }
  return issues;
}
